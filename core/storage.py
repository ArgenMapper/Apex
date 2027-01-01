"""Capa de persistencia atómica, backups rotativos, recuperación de corrupción e import/export."""

from __future__ import annotations

import contextlib
import copy
import hashlib
import json
import os
import re
import secrets
import shutil
import sys
import threading
import time
from abc import ABC, abstractmethod
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any, Callable

from core.features import Feature, event_bus, is_enabled
from core.paths import DEFAULTS_DIR, AppPaths
from core.schemas import (
    CODEX_SCHEMA,
    COMMAND_STATE_SCHEMA,
    CONFIG_SCHEMA,
    SCHEMA_VERSION,
    SchemaMigrationError,
    SchemaValidationError,
    ensure_treasury_v7_defaults,
    ensure_unified_state_defaults,
    is_valid_uuid,
    make_encryption_header,
    make_sync_fields,
    migrate,
    new_uuid,
    now_local_iso,
    prune_unknown_fields,
    strip_empty_optional_fields,
    today_local_str,
    validate_codex,
    validate_command_state,
    validate_config,
)
from core.security import (
    APEXVAULT_MAGIC,
    MAX_CODEX_ENTITIES,
    SecurityViolationError,
    create_master_key_bundle,
    decrypt_with_raw_key,
    encrypt_with_raw_key,
    ensure_path_within,
    pack_apexvault_bytes,
    parse_safe_json,
    rewrap_master_key_with_new_pin,
    safe_codex_file_path,
    sanitize_codex_slug,
    unpack_apexvault_bytes,
    unwrap_master_key_with_pin,
    unwrap_master_key_with_recovery,
    validate_portrait_data_uri,
    validate_zip_member_safe,
)


class EncryptedVaultUnavailableError(Exception):
    """El archivo requiere cifrado activo, pero la feature ENCRYPTED_VAULT no está habilitada."""


class StorageError(Exception):
    """Error general de almacenamiento."""


def atomic_write_json(
    target_path: Path,
    payload: dict[str, Any],
    *,
    before_replace_hook: Callable[[Path], None] | None = None,
) -> None:
    """Escribe JSON de forma estrictamente atómica: *.tmp -> flush -> os.fsync -> os.replace."""
    target_path.parent.mkdir(parents=True, exist_ok=True)
    serialized = json.dumps(payload, ensure_ascii=False, indent=2)
    tmp_path = target_path.with_name(f".{target_path.name}.{os.getpid()}.{threading.get_ident()}.tmp")

    try:
        with open(tmp_path, "w", encoding="utf-8", newline="\n") as fh:
            fh.write(serialized)
            fh.flush()
            os.fsync(fh.fileno())

        if before_replace_hook is not None:
            before_replace_hook(tmp_path)

        os.replace(tmp_path, target_path)
    except Exception:
        if tmp_path.exists():
            with contextlib.suppress(OSError):
                tmp_path.unlink()
        raise


def _check_encryption_gate(raw_obj: Any, label: str) -> None:
    if isinstance(raw_obj, dict):
        enc = raw_obj.get("encryption")
        if isinstance(enc, dict) and enc.get("enabled") is True:
            if not is_enabled(Feature.ENCRYPTED_VAULT):
                raise EncryptedVaultUnavailableError(
                    f"El archivo '{label}' tiene cifrado activado, pero ENCRYPTED_VAULT no está disponible en v1.0."
                )


class StorageBackend(ABC):
    """Interfaz abstracta de almacenamiento (preparada para futuro backend de sync o bóveda cifrada)."""

    @abstractmethod
    def load_config(self) -> dict[str, Any]:
        """Carga o inicializa la configuración local."""

    @abstractmethod
    def save_config(self, config: dict[str, Any]) -> None:
        """Persiste la configuración local atómicamente."""

    @abstractmethod
    def load_command_state(self) -> dict[str, Any]:
        """Carga el estado principal de comando."""

    @abstractmethod
    def save_command_state(self, state: dict[str, Any], *, major: bool = False) -> None:
        """Valida y persiste el estado principal atómicamente."""

    @abstractmethod
    def list_codexes(self) -> list[dict[str, Any]]:
        """Lista los códices disponibles (no eliminados lógicamente)."""

    @abstractmethod
    def load_codex(self, slug: str) -> dict[str, Any]:
        """Carga un códice específico por su slug."""

    @abstractmethod
    def save_codex(self, slug: str, codex: dict[str, Any], *, major: bool = False) -> None:
        """Valida y persiste un códice específico."""

    @abstractmethod
    def delete_codex(self, slug: str) -> None:
        """Elimina un códice (respaldando antes)."""

    @abstractmethod
    def create_backup(self, reason: str = "manual", name: str = "") -> str:
        """Crea un snapshot de respaldo y aplica política de retención."""

    @abstractmethod
    def list_backups(self) -> list[dict[str, Any]]:
        """Lista los backups disponibles ordenados del más reciente al más antiguo."""

    @abstractmethod
    def restore_backup(self, filename: str) -> dict[str, Any]:
        """Restaura un backup validado por nombre de archivo."""


class LocalJsonBackend(StorageBackend):
    """Implementación local v1.0 con JSON atómico, backups rotativos y auto-recuperación."""

    def __init__(
        self,
        paths: AppPaths,
        logger: Any = None,
        defaults_dir: Path = DEFAULTS_DIR,
        *,
        clean_seed: bool | None = None,
    ) -> None:
        self.paths = paths
        self._root_paths = paths
        self._active_account_id: str | None = None
        self.logger = logger
        self.defaults_dir = defaults_dir
        self.clean_seed = bool(getattr(sys, "frozen", False)) if clean_seed is None else bool(clean_seed)
        self._lock = threading.RLock()
        self._recovery_notices: list[str] = []
        self._seq = 0
        self._active_master_key: bytes | None = None
        # Caché en memoria + cola de escritura atómica en segundo plano (debounce no bloqueante)
        self._cached_cmd_state: dict[str, Any] | None = None
        self._cached_cmd_path: Path | None = None
        self._cached_cmd_mtime_ns: int = -1
        self._pending_cmd_state: dict[str, Any] | None = None
        self._pending_cmd_path: Path | None = None
        self._pending_write_timer: threading.Timer | None = None
        self._write_debounce_sec: float = 0.35

    def _invalidate_cmd_cache(self) -> None:
        with self._lock:
            self._cached_cmd_state = None
            self._cached_cmd_path = None
            self._cached_cmd_mtime_ns = -1

    def _cancel_pending_timer_locked(self) -> None:
        timer = self._pending_write_timer
        self._pending_write_timer = None
        if timer is not None:
            try:
                timer.cancel()
            except Exception:
                pass

    def _write_command_state_to_disk_locked(
        self,
        out: dict[str, Any],
        target_path: Path,
        before_replace_hook: Callable[[Path], None] | None = None,
    ) -> None:
        atomic_write_json(
            target_path,
            out,
            before_replace_hook=before_replace_hook,
        )
        try:
            mtime_ns = target_path.stat().st_mtime_ns
        except OSError:
            mtime_ns = -1
        self._cached_cmd_state = out
        self._cached_cmd_path = target_path
        self._cached_cmd_mtime_ns = mtime_ns
        if self._active_master_key is not None:
            try:
                self.seal_protected_local_vault(self._active_master_key)
            except Exception:
                pass

    def _flush_pending_command_state_bg(self) -> None:
        try:
            self.flush_pending_writes()
        except Exception as exc:
            if self.logger:
                self.logger.warning("Error en flush en segundo plano de command_state: %s", exc)

    def flush_pending_writes(self) -> bool:
        """Persiste sincrónicamente cualquier estado pendiente en la cola debounced."""
        with self._lock:
            self._cancel_pending_timer_locked()
            pending = self._pending_cmd_state
            target = self._pending_cmd_path
            if pending is None or target is None:
                return False
            self._pending_cmd_state = None
            self._pending_cmd_path = None
            self._write_command_state_to_disk_locked(pending, target)
            return True

    def has_pending_writes(self) -> bool:
        with self._lock:
            return self._pending_cmd_state is not None

    @property
    def root_paths(self) -> AppPaths:
        return self._root_paths

    @property
    def active_account_id(self) -> str | None:
        return self._active_account_id

    def switch_account_workspace(
        self,
        user_id: str | None,
        *,
        clean_profile: bool = True,
        profile_name: str | None = None,
    ) -> dict[str, Any]:
        """Aísla el workspace (command_state, codexes, backups) para la cuenta indicada o vuelve al espacio local."""
        with self._lock:
            self.flush_pending_writes()
            self._invalidate_cmd_cache()
            clean_uid = str(user_id or "").strip()
            if not clean_uid:
                self._active_account_id = None
                self.paths = self._root_paths
                cfg, cmd_state, codex = self.initialize()
                return {"account_id": None, "config": cfg, "command_state": cmd_state, "codex": codex}

            account_slug = hashlib.sha256(clean_uid.encode("utf-8")).hexdigest()[:16]
            profile_dir = self._root_paths.base_dir / "cloud_profiles" / account_slug
            first_init = not (profile_dir / "command_state.json").exists()

            # Conservar preferencias básicas globales (idioma, tema, modo) al inicializar perfil nuevo
            root_prefs: dict[str, Any] = {}
            try:
                if self._root_paths.config_file.exists():
                    root_prefs = parse_safe_json(self._root_paths.config_file.read_bytes())
            except Exception:
                root_prefs = {}

            self._active_account_id = clean_uid
            self.paths = AppPaths.create(profile_dir)
            prev_clean_seed = self.clean_seed
            if clean_profile and first_init:
                self.clean_seed = True
            try:
                cfg, cmd_state, codex = self.initialize()
            finally:
                self.clean_seed = prev_clean_seed

            if first_init:
                # Heredar idioma/tema/nivel UX desde la config raíz sin heredar datos ni XP
                if isinstance(root_prefs, dict):
                    cfg_changed = False
                    for pref_key in ("theme", "app_mode", "finance_level"):
                        if pref_key in root_prefs and cfg.get(pref_key) != root_prefs[pref_key]:
                            cfg[pref_key] = root_prefs[pref_key]
                            cfg_changed = True
                    root_ui = root_prefs.get("ui_prefs") if isinstance(root_prefs.get("ui_prefs"), dict) else {}
                    target_ui = dict(cfg.get("ui_prefs") or {})
                    ui_changed = False
                    for ui_key in ("language", "onboarding_completed", "tutorial_completed"):
                        val = root_ui.get(ui_key) if ui_key in root_ui else root_prefs.get(ui_key)
                        if val is not None and target_ui.get(ui_key) != val:
                            target_ui[ui_key] = val
                            ui_changed = True
                    if ui_changed:
                        cfg["ui_prefs"] = target_ui
                        cfg_changed = True
                    if cfg.get("active_cloud_user_id") != clean_uid:
                        cfg["active_cloud_user_id"] = clean_uid
                        cfg_changed = True
                    if cfg_changed:
                        self.save_config(cfg)
                if profile_name and isinstance(cmd_state, dict) and isinstance(cmd_state.get("operator"), dict):
                    clean_name = str(profile_name).strip()[:60]
                    if clean_name:
                        cmd_state["operator"]["name"] = clean_name
                        initials = "".join(part[0] for part in clean_name.split() if part)[:2].upper() or "OP"
                        cmd_state["operator"]["avatar_code"] = initials
                        cmd_state["operator"]["rank"] = "Nivel 0 · Inicio"
                        cmd_state["operator"]["equipped_title_id"] = None
                        self.save_command_state(cmd_state)

            return {
                "account_id": clean_uid,
                "first_init": first_init,
                "config": cfg,
                "command_state": cmd_state,
                "codex": codex,
            }

    def _guest_migration_marker_path(self) -> Path:
        return self._root_paths.base_dir / ".guest_progress_migrated.json"

    def _iter_local_guest_strata_files(self) -> list[Path]:
        """Localiza documentos .strata guardados en el espacio local invitado (excluyendo cloud_profiles/backups)."""
        root = self._root_paths.base_dir
        found: list[Path] = []
        skip_dirs = {"cloud_profiles", "backups", "web_storage", "accounts", "logs"}
        if not root.exists():
            return found
        for item in root.iterdir():
            if item.is_file() and item.suffix.lower() == ".strata":
                found.append(item)
            elif item.is_dir() and item.name.lower() not in skip_dirs:
                try:
                    for sub in item.rglob("*.strata"):
                        if sub.is_file():
                            found.append(sub)
                except Exception:
                    continue
        return found

    def get_local_guest_progress_summary(self) -> dict[str, Any]:
        """Inspecciona si el espacio local sin sesión contiene progreso real pendiente de migrar."""
        with self._lock:
            marker_path = self._guest_migration_marker_path()
            guest_cs_path = self._root_paths.command_state_file
            if not guest_cs_path.exists():
                return {"has_data": False, "tx_count": 0, "obligations_count": 0, "tasks_count": 0, "codex_count": 0, "strata_count": 0}

            # Si ya fue migrado y el archivo local no fue modificado después, no volver a mostrar banner
            if marker_path.exists():
                try:
                    marker = parse_safe_json(marker_path.read_bytes())
                    migrated_mtime = float(marker.get("guest_cs_mtime", 0.0) or 0.0)
                    current_mtime = float(guest_cs_path.stat().st_mtime)
                    if migrated_mtime > 0 and current_mtime <= migrated_mtime + 1.5:
                        return {
                            "has_data": False,
                            "already_migrated": True,
                            "migrated_to": marker.get("target_account_id"),
                            "tx_count": 0,
                            "obligations_count": 0,
                            "tasks_count": 0,
                            "codex_count": 0,
                            "strata_count": 0,
                        }
                except Exception:
                    pass

            try:
                guest_cs = parse_safe_json(guest_cs_path.read_bytes())
            except Exception:
                return {"has_data": False, "tx_count": 0, "obligations_count": 0, "tasks_count": 0, "codex_count": 0, "strata_count": 0}

            tr = guest_cs.get("treasury") if isinstance(guest_cs.get("treasury"), dict) else {}
            txs = [t for t in (tr.get("transactions") or []) if isinstance(t, dict) and not t.get("deleted_at")]
            obls = [o for o in (tr.get("obligations") or []) if isinstance(o, dict)]
            loans = [l for l in (tr.get("loans") or []) if isinstance(l, dict)]
            invs = [i for i in (tr.get("investments") or []) if isinstance(i, dict)]
            cashflows = [d for d in (tr.get("daily_cashflow_logs") or []) if isinstance(d, dict)]
            tasks = [t for t in (guest_cs.get("tasks") or []) if isinstance(t, dict) and not t.get("deleted_at")]
            campaigns = [m for m in (guest_cs.get("campaigns") or []) if isinstance(m, dict) and not m.get("deleted_at")]
            missions = [m for m in (guest_cs.get("missions") or []) if isinstance(m, dict) and not m.get("deleted_at")]
            media_items = [m for m in ((guest_cs.get("media_tracker") or {}).get("items") or []) if isinstance(m, dict) and not m.get("deleted_at")]
            sub_accs = [a for a in (tr.get("sub_accounts") or []) if isinstance(a, dict)]
            non_zero_open = any(int(a.get("initial_cents", 0) or 0) != 0 for a in sub_accs)
            codex_files = list(self._root_paths.codexes_dir.glob("*.codex.json")) if self._root_paths.codexes_dir.exists() else []
            non_default_codex_nodes = 0
            for cf in codex_files:
                try:
                    cobj = parse_safe_json(cf.read_bytes(), max_bytes=100 * 1024 * 1024)
                    nodes = cobj.get("entities") if isinstance(cobj.get("entities"), list) else (cobj.get("nodes") if isinstance(cobj.get("nodes"), list) else [])
                    non_default_codex_nodes += len([n for n in nodes if isinstance(n, dict) and not n.get("deleted_at")])
                except Exception:
                    continue
            strata_files = self._iter_local_guest_strata_files()
            ledger_xp = sum(
                int(entry.get("xp_delta", entry.get("xp", 0)) or 0)
                for entry in (guest_cs.get("ledger") or [])
                if isinstance(entry, dict)
            )
            xp = ledger_xp or int((guest_cs.get("operator") or {}).get("xp", 0) or 0)

            has_data = bool(
                len(txs) > 0
                or len(obls) > 0
                or len(loans) > 0
                or len(invs) > 0
                or len(cashflows) > 0
                or non_zero_open
                or len(tasks) > 0
                or len(campaigns) > 0
                or len(missions) > 0
                or len(media_items) > 0
                or len(strata_files) > 0
                or xp > 0
                or non_default_codex_nodes > 0
            )
            return {
                "has_data": has_data,
                "tx_count": len(txs),
                "obligations_count": len(obls),
                "loans_count": len(loans),
                "investments_count": len(invs),
                "tasks_count": len(tasks),
                "codex_count": len(codex_files),
                "codex_nodes_count": non_default_codex_nodes,
                "strata_count": len(strata_files),
                "xp": xp,
            }

    def has_meaningful_local_guest_progress(self) -> bool:
        return bool(self.get_local_guest_progress_summary().get("has_data"))

    def dismiss_local_guest_progress_banner(self) -> dict[str, Any]:
        """Marca el aviso de progreso local invitado como descartado para que no vuelva a aparecer."""
        with self._lock:
            guest_cs_path = self._root_paths.command_state_file
            mtime = float(guest_cs_path.stat().st_mtime) if guest_cs_path.exists() else 0.0
            marker_payload = {
                "dismissed_by_user": True,
                "dismissed_at": now_local_iso(),
                "target_account_id": self._active_account_id,
                "guest_cs_mtime": mtime,
            }
            atomic_write_json(self._guest_migration_marker_path(), marker_payload)
            return {"dismissed": True}

    def adopt_local_guest_progress_into_active_account(self) -> dict[str, Any]:
        """Rescata y fusiona de forma segura el progreso local (sin sesión) hacia la cuenta activa.

        - Crea backups con timestamp de ambos command_state.json antes de modificar nada.
        - Nunca sobrescribe billeteras/categorías con saldo o movimientos reales con registros vacíos.
        - Copia códices Wiki, archivos media y documentos Strata del espacio invitado.
        - Marca/archiva el espacio invitado como migrado para que el banner no reaparezca en otras cuentas.
        """
        with self._lock:
            if not self._active_account_id or self.paths.base_dir == self._root_paths.base_dir:
                raise RuntimeError("No hay una cuenta de sesión activa para recibir el progreso local.")

            guest_cs_path = self._root_paths.command_state_file
            if not guest_cs_path.exists():
                return {"migrated": False, "reason": "no_guest_data"}

            ts = datetime.now().strftime("%Y%m%d_%H%M%S")
            self.paths.backups_dir.mkdir(parents=True, exist_ok=True)
            self._root_paths.backups_dir.mkdir(parents=True, exist_ok=True)

            # 1. Backups con timestamp de AMBOS command_state.json antes de fusionar
            guest_backup = self._root_paths.backups_dir / f"pre_guest_rescue_{ts}.command_state.json"
            shutil.copy2(guest_cs_path, guest_backup)
            target_backup: Path | None = None
            if self.paths.command_state_file.exists():
                target_backup = self.paths.backups_dir / f"pre_account_merge_{ts}.command_state.json"
                shutil.copy2(self.paths.command_state_file, target_backup)

            guest_cs = parse_safe_json(guest_cs_path.read_bytes())
            target_cs = self.load_command_state()
            ensure_treasury_v7_defaults(guest_cs.setdefault("treasury", {}))
            ensure_treasury_v7_defaults(target_cs.setdefault("treasury", {}))

            g_tr = guest_cs.get("treasury") or {}
            t_tr = target_cs.get("treasury") or {}

            def _merge_by_id(target_list: Any, guest_list: Any, id_key: str = "id") -> list[Any]:
                t_arr = list(target_list) if isinstance(target_list, list) else []
                g_arr = list(guest_list) if isinstance(guest_list, list) else []
                seen = {str(x.get(id_key)) for x in t_arr if isinstance(x, dict) and x.get(id_key)}
                out = list(t_arr)
                for item in g_arr:
                    if not isinstance(item, dict):
                        continue
                    iid = str(item.get(id_key) or "")
                    if iid and iid in seen:
                        continue
                    out.append(copy.deepcopy(item))
                    if iid:
                        seen.add(iid)
                return out

            # Verificar si la cuenta destino tiene billeteras/movimientos reales propios
            target_active_txs = [x for x in (t_tr.get("transactions") or []) if isinstance(x, dict) and not x.get("deleted_at")]
            target_has_real_wallet_activity = len(target_active_txs) > 0 or any(
                int(a.get("initial_cents", 0) or 0) != 0 for a in (t_tr.get("sub_accounts") or []) if isinstance(a, dict)
            )
            guest_sub_accs = [a for a in (g_tr.get("sub_accounts") or []) if isinstance(a, dict)]
            target_sub_accs = [a for a in (t_tr.get("sub_accounts") or []) if isinstance(a, dict)]

            if not target_has_real_wallet_activity and guest_sub_accs:
                # El perfil destino estaba vacío/default: adoptar las billeteras reales del invitado
                t_tr["sub_accounts"] = copy.deepcopy(guest_sub_accs)
                t_tr["opening_balance_cents"] = int(g_tr.get("opening_balance_cents", 0) or 0)
            else:
                # Ambos tienen datos: conservar billeteras existentes con saldo/movimientos reales y sumar las faltantes
                by_id = {str(a.get("id")): copy.deepcopy(a) for a in target_sub_accs if a.get("id")}
                for ga in guest_sub_accs:
                    gid = str(ga.get("id") or "")
                    if not gid:
                        continue
                    if gid not in by_id:
                        by_id[gid] = copy.deepcopy(ga)
                    elif int(by_id[gid].get("initial_cents", 0) or 0) == 0 and int(ga.get("initial_cents", 0) or 0) != 0:
                        by_id[gid]["initial_cents"] = int(ga["initial_cents"])
                t_tr["sub_accounts"] = list(by_id.values())
                t_tr["opening_balance_cents"] = sum(int(a.get("initial_cents", 0) or 0) for a in t_tr["sub_accounts"])

            # Categorías custom: nunca pisar categorías con uso real por arrays vacíos
            t_tr["custom_categories"] = _merge_by_id(t_tr.get("custom_categories"), g_tr.get("custom_categories"))

            # Fusionar listas financieras por id
            for list_key in (
                "transactions",
                "obligations",
                "recurring_items",
                "installments",
                "loans",
                "investments",
                "savings_goals",
                "contacts",
                "daily_cashflow_logs",
                "annual_provisions",
                "tithe_reserves",
            ):
                t_tr[list_key] = _merge_by_id(t_tr.get(list_key), g_tr.get(list_key))

            # Fusionar diccionarios financieros (budgets, payslip_history, income_rules) sin sobrescribir valores no vacíos
            if isinstance(g_tr.get("budgets"), dict):
                t_budgets = dict(t_tr.get("budgets") or {})
                for bk, bv in g_tr["budgets"].items():
                    if bk not in t_budgets or int(t_budgets.get(bk, 0) or 0) == 0:
                        t_budgets[bk] = bv
                t_tr["budgets"] = t_budgets

            if isinstance(g_tr.get("payslip_history"), dict):
                t_ph = dict(t_tr.get("payslip_history") or {})
                for ym_k, rec in g_tr["payslip_history"].items():
                    if ym_k not in t_ph:
                        t_ph[ym_k] = copy.deepcopy(rec)
                t_tr["payslip_history"] = t_ph

            if g_tr.get("payslip_template") and not t_tr.get("payslip_template"):
                t_tr["payslip_template"] = copy.deepcopy(g_tr["payslip_template"])
            if g_tr.get("sac_planning") and not t_tr.get("sac_planning"):
                t_tr["sac_planning"] = copy.deepcopy(g_tr["sac_planning"])
            if not target_has_real_wallet_activity and isinstance(g_tr.get("income_rules"), dict):
                t_tr["income_rules"] = copy.deepcopy(g_tr["income_rules"])

            # Fusionar colecciones reales de command_state
            for top_list in ("tasks", "campaigns", "contacts", "vault_documents", "ledger"):
                if isinstance(guest_cs.get(top_list), list):
                    target_cs[top_list] = _merge_by_id(target_cs.get(top_list), guest_cs.get(top_list))
            if isinstance(guest_cs.get("media_tracker"), dict) and isinstance(guest_cs["media_tracker"].get("items"), list):
                t_mt = target_cs.setdefault("media_tracker", {"initialized": True, "items": []})
                t_mt["items"] = _merge_by_id(t_mt.get("items"), guest_cs["media_tracker"].get("items"))
            if isinstance(guest_cs.get("board_games"), dict):
                t_bg = target_cs.setdefault("board_games", {"items": [], "matches": []})
                if isinstance(guest_cs["board_games"].get("items"), list):
                    t_bg["items"] = _merge_by_id(t_bg.get("items"), guest_cs["board_games"].get("items"))
                if isinstance(guest_cs["board_games"].get("matches"), list):
                    t_bg["matches"] = _merge_by_id(t_bg.get("matches"), guest_cs["board_games"].get("matches"))
            if isinstance(guest_cs.get("cv_studio"), dict):
                t_cv = target_cs.get("cv_studio")
                if not isinstance(t_cv, dict) or not (t_cv.get("versions") or t_cv.get("master_profile")):
                    target_cs["cv_studio"] = copy.deepcopy(guest_cs["cv_studio"])

            # Conservar identidad/nombre de la cuenta logueada, pero heredar racha si el perfil nuevo estaba en 0
            g_op = guest_cs.get("operator") if isinstance(guest_cs.get("operator"), dict) else {}
            t_op = target_cs.get("operator") if isinstance(target_cs.get("operator"), dict) else {}
            if int(t_op.get("streak_days", 0) or 0) == 0 and int(g_op.get("streak_days", 0) or 0) > 0:
                t_op["streak_days"] = int(g_op["streak_days"])
            if g_op.get("is_religious") and not t_op.get("is_religious"):
                t_op["is_religious"] = True

            ensure_treasury_v7_defaults(t_tr)
            self.save_command_state(target_cs)

            # 2. Copiar / fusionar códices Wiki (.codex.json)
            codex_copied = 0
            if self._root_paths.codexes_dir.exists():
                self.paths.codexes_dir.mkdir(parents=True, exist_ok=True)
                for src_codex in self._root_paths.codexes_dir.glob("*.codex.json"):
                    dst_codex = self.paths.codexes_dir / src_codex.name
                    if not dst_codex.exists():
                        shutil.copy2(src_codex, dst_codex)
                        codex_copied += 1
                    else:
                        try:
                            g_c = parse_safe_json(src_codex.read_bytes(), max_bytes=100 * 1024 * 1024)
                            t_c = parse_safe_json(dst_codex.read_bytes(), max_bytes=100 * 1024 * 1024)
                            ent_key = "entities" if isinstance(t_c.get("entities"), list) or isinstance(g_c.get("entities"), list) else "nodes"
                            merged_entities = _merge_by_id(t_c.get(ent_key), g_c.get(ent_key))
                            if len(merged_entities) > len(t_c.get(ent_key) or []):
                                t_c[ent_key] = merged_entities
                                t_c["updated_at"] = now_local_iso()
                                atomic_write_json(dst_codex, t_c)
                                codex_copied += 1
                        except Exception:
                            continue

            # 3. Copiar archivos media locales faltantes
            media_copied = 0
            if self._root_paths.media_dir.exists():
                self.paths.media_dir.mkdir(parents=True, exist_ok=True)
                for mf in self._root_paths.media_dir.rglob("*"):
                    if mf.is_file():
                        rel = mf.relative_to(self._root_paths.media_dir)
                        dst_m = self.paths.media_dir / rel
                        if not dst_m.exists():
                            dst_m.parent.mkdir(parents=True, exist_ok=True)
                            shutil.copy2(mf, dst_m)
                            media_copied += 1

            # 4. Copiar documentos de Strata guardados en el espacio local invitado
            strata_copied = 0
            for sf in self._iter_local_guest_strata_files():
                try:
                    rel = sf.relative_to(self._root_paths.base_dir)
                    dst_s = self.paths.base_dir / rel
                    if not dst_s.exists():
                        dst_s.parent.mkdir(parents=True, exist_ok=True)
                        shutil.copy2(sf, dst_s)
                        strata_copied += 1
                except Exception:
                    continue

            # 5. Marcar el espacio invitado como migrado para que el banner no reaparezca en otras cuentas
            marker_payload = {
                "migrated_at": now_local_iso(),
                "target_account_id": self._active_account_id,
                "guest_cs_mtime": float(guest_cs_path.stat().st_mtime),
                "guest_backup": str(guest_backup),
                "target_backup": str(target_backup) if target_backup else None,
            }
            atomic_write_json(
                self._guest_migration_marker_path(),
                marker_payload,
            )

            return {
                "migrated": True,
                "guest_backup": str(guest_backup),
                "target_backup": str(target_backup) if target_backup else None,
                "tx_merged": len(t_tr.get("transactions") or []),
                "obligations_merged": len(t_tr.get("obligations") or []),
                "codex_merged": codex_copied,
                "media_copied": media_copied,
                "strata_copied": strata_copied,
            }

    def pop_recovery_notices(self) -> list[str]:
        with self._lock:
            notices = list(self._recovery_notices)
            self._recovery_notices.clear()
            return notices

    def initialize(self) -> tuple[dict[str, Any], dict[str, Any], dict[str, Any]]:
        """Inicializa config, semillas en primera ejecución, ciclos de fecha y backup de arranque."""
        with self._lock:
            cfg = self.load_config()
            device_id = cfg["origin_device_id"]

            if not self.paths.command_state_file.exists():
                self._seed_command_state(device_id)

            existing_codexes = list(self.paths.codexes_dir.glob("*.codex.json"))
            if not existing_codexes:
                seeded_slug = self._seed_default_codex(device_id)
                cfg["active_codex_slug"] = seeded_slug
                self.save_config(cfg)

            state = self.load_command_state()
            if (
                isinstance(state, dict)
                and not state.get("tasks")
                and not (state.get("treasury") or {}).get("transactions")
            ):
                for cand in sorted(
                    self.paths.base_dir.glob("command_state.json.corrupt-*"),
                    key=lambda p: p.stat().st_mtime if p.exists() else 0,
                    reverse=True,
                ):
                    try:
                        raw_cand = parse_safe_json(cand.read_bytes())
                        validate_command_state(raw_cand)
                        if raw_cand.get("tasks") or (raw_cand.get("treasury") or {}).get("transactions"):
                            atomic_write_json(self.paths.command_state_file, raw_cand)
                            cand.rename(cand.with_name(cand.name + ".recovered"))
                            state = self.load_command_state()
                            self._recovery_notices.append(
                                "Se restauró automáticamente tu historial local previo tras la actualización."
                            )
                            break
                    except Exception:
                        continue
            codex_list = self.list_codexes()
            if not codex_list:
                seeded_slug = self._seed_default_codex(device_id)
                cfg["active_codex_slug"] = seeded_slug
                self.save_config(cfg)
            else:
                valid_slugs = {c["slug"] for c in codex_list}
                if cfg["active_codex_slug"] not in valid_slugs:
                    cfg["active_codex_slug"] = codex_list[0]["slug"]
                    self.save_config(cfg)

            active_codex = self.load_codex(cfg["active_codex_slug"])
            self.create_backup(reason="startup")
            self.ensure_daily_rotating_backup(max_days=7)
            return cfg, state, active_codex

    def _default_config(self) -> dict[str, Any]:
        return {
            "schema_version": SCHEMA_VERSION,
            "origin_device_id": new_uuid(),
            "theme": "theme-obsidian",
            "animations": "full",
            "active_codex_slug": "aegis_prime",
            "window": {
                "x": None,
                "y": None,
                "width": 1440,
                "height": 860,
                "maximized": False,
            },
            "encryption": make_encryption_header(),
            "updated_at": now_local_iso(),
        }

    def _consume_installer_initial_modules(self) -> dict[str, bool] | None:
        """Lee y consume initial_modules.json en instalaciones limpias sin sobrescribir perfiles existentes."""
        candidates = [self.paths.base_dir / "initial_modules.json"]
        if self._root_paths.base_dir != self.paths.base_dir:
            candidates.append(self._root_paths.base_dir / "initial_modules.json")
        for seed_path in candidates:
            if not seed_path.exists():
                continue
            try:
                raw = parse_safe_json(seed_path.read_bytes())
                if isinstance(raw, dict):
                    mods = {
                        k: bool(raw.get(k, True))
                        for k in ("finance", "growth", "entertainment", "wiki", "strata")
                    }
                    if not any(mods.values()):
                        mods["finance"] = True
                    try:
                        seed_path.unlink(missing_ok=True)
                    except Exception:
                        pass
                    return mods
            except Exception:
                try:
                    seed_path.unlink(missing_ok=True)
                except Exception:
                    pass
        return None

    def load_config(self) -> dict[str, Any]:
        with self._lock:
            cfg_path = self.paths.config_file
            if not cfg_path.exists():
                cfg = self._default_config()
                seeded_mods = self._consume_installer_initial_modules()
                if seeded_mods is not None:
                    cfg["ui_prefs"] = {
                        "ui_layout": "bento",
                        "onboarding_completed": False,
                        "onboarding_step": 0,
                        "module_states": seeded_mods,
                    }
                atomic_write_json(cfg_path, cfg)
                return cfg

            try:
                raw_bytes = cfg_path.read_bytes()
                parsed = parse_safe_json(raw_bytes)
                _check_encryption_gate(parsed, "config.json")
                if isinstance(parsed, dict) and parsed.get("schema_version", 1) < SCHEMA_VERSION:
                    parsed = migrate(parsed, kind="config")
                if isinstance(parsed, dict):
                    parsed.setdefault("animations", "full")
                # Preservar dev_flags_override si existe y es válido
                validate_config(parsed)
                return parsed
            except EncryptedVaultUnavailableError:
                raise
            except Exception as exc:
                self._quarantine_corrupt_file(cfg_path, str(exc))
                cfg = self._default_config()
                atomic_write_json(cfg_path, cfg)
                self._recovery_notices.append(
                    "Se detectó corrupción en config.json; se restauró la configuración predeterminada."
                )
                return cfg

    def save_config(self, config: dict[str, Any]) -> None:
        with self._lock:
            out = copy.deepcopy(config)
            out["schema_version"] = SCHEMA_VERSION
            out["updated_at"] = now_local_iso()
            out.setdefault("encryption", make_encryption_header())
            out.setdefault("animations", "full")
            validate_config(out)
            atomic_write_json(self.paths.config_file, out)

    def _realign_seed_dates(self, state: dict[str, Any], device_id: str) -> dict[str, Any]:
        """Alinea fechas de la plantilla semilla al calendario local actual en primera ejecución."""
        out = copy.deepcopy(state)
        now_dt = datetime.now().astimezone()
        today = now_dt.date()
        today_s = today.strftime("%Y-%m-%d")
        monday = today - timedelta(days=today.weekday())
        monday_s = monday.strftime("%Y-%m-%d")
        stamp = now_dt.isoformat(timespec="seconds")

        out["origin_device_id"] = device_id
        out["created_at"] = stamp
        out["updated_at"] = stamp

        # Historial de racha de los últimos 7 días con 3 días consecutivos cumplidos y 1 escudo
        history: dict[str, str] = {}
        offsets = [
            (-6, "done"),
            (-5, "missed"),
            (-4, "shield"),
            (-3, "done"),
            (-2, "done"),
            (-1, "done"),
            (0, "pending"),
        ]
        for delta, status in offsets:
            d_str = (today + timedelta(days=delta)).strftime("%Y-%m-%d")
            history[d_str] = status

        op = out["operator"]
        op["origin_device_id"] = device_id
        op["streak"]["count"] = 3
        op["streak"]["shields"] = 1
        op["streak"]["shield_progress"] = 0
        op["streak"]["last_evaluated_date"] = today_s
        op["streak"]["history"] = history

        out["energy"]["last_daily_reset"] = today_s
        out["energy"]["last_weekly_reset"] = monday_s

        # Alinear el primer encargo completado de ejemplo a hoy
        for idx, t in enumerate(out["tasks"]):
            t["origin_device_id"] = device_id
            if idx == 0:
                t["completed_cycle"] = today_s
            else:
                t["completed_cycle"] = None

        # Alinear movimientos al mes actual y al mes anterior reales
        first_this_month = today.replace(day=1)
        last_prev_month = first_this_month - timedelta(days=1)
        prev_ym = last_prev_month.strftime("%Y-%m")
        curr_ym = today.strftime("%Y-%m")

        txs = out["treasury"]["transactions"]
        for i, tx in enumerate(txs):
            tx["origin_device_id"] = device_id
            orig_day = int(tx["date"].split("-")[2])
            if i < 9:
                safe_day = min(orig_day, last_prev_month.day)
                tx["date"] = f"{prev_ym}-{safe_day:02d}"
            else:
                safe_day = min(orig_day, max(1, today.day))
                tx["date"] = f"{curr_ym}-{safe_day:02d}"

        for item in out["treasury"]["shop_items"]:
            item["origin_device_id"] = device_id
        for red in out["treasury"]["redemptions"]:
            red["origin_device_id"] = device_id
        for camp in out["campaigns"]["items"]:
            camp["origin_device_id"] = device_id
            for node in camp["nodes"]:
                node["origin_device_id"] = device_id

        # Alinear entradas del ledger asociadas a hoy
        for entry in out["ledger"]:
            entry["origin_device_id"] = device_id
            if entry["id"].endswith("0006") or entry["id"].endswith("0007"):
                entry["cycleKey"] = today_s
                entry["ts"] = stamp

        return out

    def _build_clean_command_state(self, device_id: str) -> dict[str, Any]:
        """Construye un estado inicial limpio (perfil vacío sin progreso ni datos personales)."""
        today_s = today_local_str()
        stamp = now_local_iso()
        camp_id = new_uuid()
        root_node_id = new_uuid()
        out: dict[str, Any] = {
            "schema_version": SCHEMA_VERSION,
            "encryption": make_encryption_header(),
            "origin_device_id": device_id,
            "created_at": stamp,
            "updated_at": stamp,
            "revision": 1,
            "operator": {
                "id": new_uuid(),
                "name": "Operador",
                "rank": "Nivel 0 · Inicio",
                "avatar_code": "OP",
                "app_mode": "pro",
                "equipped_title_id": None,
                "avatar_crop": {"x": 50.0, "y": 50.0, "zoom": 1.0},
                "banner_crop": {"x": 50.0, "y": 50.0, "zoom": 1.0},
                "streak": {
                    "count": 0,
                    "shields": 0,
                    "shield_progress": 0,
                    "daily_goal": 2,
                    "last_evaluated_date": today_s,
                    "history": {},
                },
                **make_sync_fields(device_id, stamp),
            },
            "energy": {
                "current": 100,
                "max": 100,
                "sprint_cost": 15,
                "rest_recovery": 25,
                "daily_reset_amount": 100,
                "last_daily_reset": today_s,
                "last_weekly_reset": today_s,
            },
            "sprint": {
                "duration_minutes": 25,
                "attribute": "intellect",
                "xp_reward": 25,
                "credits_reward": 10,
                "running": False,
                "paused_remaining_ms": 0,
                "ends_at_ms": None,
                "started_id": None,
            },
            "tasks": [],
            "campaigns": {
                "active_campaign_id": camp_id,
                "items": [
                    {
                        "id": camp_id,
                        "name": "Mapa Inicial",
                        "description": "Árbol de objetivos personal listo para configurar.",
                        "pan_x": 60,
                        "pan_y": 50,
                        "zoom": 1.0,
                        "bg_style": "aurora",
                        "bg_image_path": "",
                        "bg_opacity": 0.22,
                        "tree_orientation": "vertical",
                        "branches": [
                            {"id": "strategy", "name": "Rama Principal", "color": "#38BDF8", "icon": "compass"},
                            {"id": "intellect", "name": "Conocimiento", "color": "#A78BFA", "icon": "target"},
                        ],
                        "nodes": [
                            {
                                "id": root_node_id,
                                "title": "Primer Objetivo",
                                "description": "Define tu primer hito o meta principal.",
                                "x": 240,
                                "y": 140,
                                "checklist": [],
                                "requires": [],
                                "reward_xp": 100,
                                "reward_credits": 100,
                                "attribute": "strategy",
                                "branch_id": "strategy",
                                "completed": False,
                                "completed_at": None,
                                **make_sync_fields(device_id, stamp),
                            }
                        ],
                        **make_sync_fields(device_id, stamp),
                    }
                ],
            },
            "treasury": {
                "opening_balance_cents": 0,
                "monthly_budget_cents": 0,
                "finance_daily_xp_cap": 50,
                "transactions": [],
                "shop_items": [],
                "redemptions": [],
            },
            "ledger": [],
        }
        ensure_treasury_v7_defaults(out["treasury"])
        ensure_unified_state_defaults(out)
        return out

    def _build_clean_codex(self, device_id: str) -> dict[str, Any]:
        """Construye un códice inicial vacío para nuevas instalaciones."""
        stamp = now_local_iso()
        return {
            "schema_version": SCHEMA_VERSION,
            "encryption": make_encryption_header(),
            "id": new_uuid(),
            "slug": "aegis_prime",
            "title": "Mi Enciclopedia",
            "description": "Espacio vacío listo para tus notas, personajes, lugares y conocimiento.",
            "eras": ["Etapa I"],
            "entities": [],
            **make_sync_fields(device_id, stamp),
        }

    def _seed_command_state(self, device_id: str) -> dict[str, Any]:
        if self.clean_seed:
            aligned = self._build_clean_command_state(device_id)
        else:
            seed_path = self.defaults_dir / "command_state.default.json"
            raw = parse_safe_json(seed_path.read_bytes())
            aligned = self._realign_seed_dates(raw, device_id)
            if isinstance(aligned.get("treasury"), dict):
                ensure_treasury_v7_defaults(aligned["treasury"])
            ensure_unified_state_defaults(aligned)
        validate_command_state(aligned)
        atomic_write_json(self.paths.command_state_file, aligned)
        return aligned

    def _seed_default_codex(self, device_id: str) -> str:
        if self.clean_seed:
            raw = self._build_clean_codex(device_id)
        else:
            seed_path = self.defaults_dir / "codex_default.json"
            raw = parse_safe_json(seed_path.read_bytes())
            raw["origin_device_id"] = device_id
            for ent in raw.get("entities", []):
                ent["origin_device_id"] = device_id
        slug = sanitize_codex_slug(raw.get("slug", "aegis_prime"))
        raw["slug"] = slug
        validate_codex(raw)
        dest = safe_codex_file_path(self.paths.codexes_dir, slug)
        atomic_write_json(dest, raw)
        return slug

    def _quarantine_corrupt_file(self, file_path: Path, error_detail: str) -> Path:
        stamp = datetime.now().strftime("%Y%m%d_%H%M%S_%f")
        corrupt_path = file_path.with_name(f"{file_path.name}.corrupt-{stamp}")
        if file_path.exists():
            os.replace(file_path, corrupt_path)
        if self.logger:
            self.logger.error("Archivo corrupto aislado en %s (%s)", corrupt_path.name, error_detail)
        return corrupt_path

    @staticmethod
    def _validate_or_normalize_command_state(cmd: dict[str, Any]) -> dict[str, Any]:
        """Valida `command_state` con retro/pro-compatibilidad: aplica defaults y poda campos desconocidos si hace falta."""
        if not isinstance(cmd, dict):
            raise SchemaValidationError("CommandState inválido: se esperaba un objeto JSON.")
        if isinstance(cmd.get("treasury"), dict):
            ensure_treasury_v7_defaults(cmd["treasury"])
        ensure_unified_state_defaults(cmd)
        try:
            validate_command_state(cmd)
            return cmd
        except SchemaValidationError:
            pruned = prune_unknown_fields(cmd, COMMAND_STATE_SCHEMA)
            if isinstance(pruned, dict):
                if isinstance(pruned.get("treasury"), dict):
                    ensure_treasury_v7_defaults(pruned["treasury"])
                ensure_unified_state_defaults(pruned)
                validate_command_state(pruned)
                return pruned
            raise

    def _find_latest_valid_backup_payload(self) -> dict[str, Any] | None:
        backup_files = sorted(
            self.paths.backups_dir.glob("aegis_*.json"),
            key=lambda p: p.stat().st_mtime,
            reverse=True,
        )
        for bf in backup_files:
            try:
                data = parse_safe_json(bf.read_bytes(), max_bytes=25 * 1024 * 1024)
                if not isinstance(data, dict):
                    continue
                cmd = data.get("command_state")
                codexes = data.get("codexes")
                if isinstance(cmd, dict) and isinstance(codexes, dict):
                    data["command_state"] = self._validate_or_normalize_command_state(cmd)
                    for c_obj in codexes.values():
                        validate_codex(c_obj)
                    return data
            except Exception:
                continue
        return None

    def load_command_state(self) -> dict[str, Any]:
        with self._lock:
            path = self.paths.command_state_file
            if self._pending_cmd_state is not None and self._pending_cmd_path == path:
                return copy.deepcopy(self._pending_cmd_state)

            if self._cached_cmd_state is not None and self._cached_cmd_path == path and path.exists():
                try:
                    if path.stat().st_mtime_ns == self._cached_cmd_mtime_ns:
                        return copy.deepcopy(self._cached_cmd_state)
                except OSError:
                    pass

            cfg = self.load_config()
            device_id = cfg["origin_device_id"]

            if not path.exists():
                seeded = self._seed_command_state(device_id)
                self._cached_cmd_state = copy.deepcopy(seeded)
                self._cached_cmd_path = path
                try:
                    self._cached_cmd_mtime_ns = path.stat().st_mtime_ns
                except OSError:
                    self._cached_cmd_mtime_ns = -1
                return seeded

            try:
                parsed = parse_safe_json(path.read_bytes(), max_bytes=100 * 1024 * 1024)
                _check_encryption_gate(parsed, path.name)
                if isinstance(parsed, dict) and parsed.get("schema_version", 1) < SCHEMA_VERSION:
                    parsed = migrate(parsed, kind="command_state", device_id=device_id)
                    validate_command_state(parsed)
                    atomic_write_json(path, parsed)
                else:
                    try:
                        validate_command_state(parsed)
                    except SchemaValidationError:
                        # Compatibilidad con backups de versiones anteriores/posteriores: podar campos desconocidos antes de aislar
                        if isinstance(parsed, dict):
                            if isinstance(parsed.get("treasury"), dict):
                                ensure_treasury_v7_defaults(parsed["treasury"])
                            ensure_unified_state_defaults(parsed)
                            parsed = prune_unknown_fields(parsed, COMMAND_STATE_SCHEMA)
                            validate_command_state(parsed)
                        else:
                            raise
                if isinstance(parsed, dict) and isinstance(parsed.get("operator"), dict):
                    parsed["operator"].setdefault("app_mode", "pro")
                    parsed["operator"].setdefault("equipped_title_id", None)
                if isinstance(parsed, dict) and isinstance(parsed.get("treasury"), dict):
                    parsed["treasury"].setdefault("account_view_mode", "cards")
                    parsed["treasury"].setdefault("category_view_mode", "visual")
                    ensure_treasury_v7_defaults(parsed["treasury"])
                if isinstance(parsed, dict):
                    ensure_unified_state_defaults(parsed)
                self._cached_cmd_state = copy.deepcopy(parsed)
                self._cached_cmd_path = path
                try:
                    self._cached_cmd_mtime_ns = path.stat().st_mtime_ns
                except OSError:
                    self._cached_cmd_mtime_ns = -1
                return parsed
            except EncryptedVaultUnavailableError:
                raise
            except Exception as exc:
                self._invalidate_cmd_cache()
                self._quarantine_corrupt_file(path, str(exc))
                backup = self._find_latest_valid_backup_payload()
                if backup and "command_state" in backup:
                    restored = backup["command_state"]
                    atomic_write_json(path, restored)
                    self._recovery_notices.append(
                        "Estado de comando corrupto detectado. Se restauró automáticamente el último backup válido."
                    )
                    return restored

                seeded = self._seed_command_state(device_id)
                self._recovery_notices.append(
                    "Estado de comando corrupto y sin backups previos. Se restauraron datos limpios."
                )
                return seeded

    def save_command_state(
        self,
        state: dict[str, Any],
        *,
        major: bool = False,
        before_replace_hook: Callable[[Path], None] | None = None,
        deferred: bool = False,
    ) -> dict[str, Any]:
        with self._lock:
            out = copy.deepcopy(state)
            out["schema_version"] = SCHEMA_VERSION
            out["updated_at"] = now_local_iso()
            out["revision"] = int(out.get("revision", 0)) + 1
            out.setdefault("encryption", make_encryption_header())
            if isinstance(out.get("treasury"), dict):
                ensure_treasury_v7_defaults(out["treasury"])
            ensure_unified_state_defaults(out)
            strip_empty_optional_fields(out)
            validate_command_state(out)
            target_path = self.paths.command_state_file

            if deferred and not major and before_replace_hook is None:
                self._cached_cmd_state = out
                self._cached_cmd_path = target_path
                self._pending_cmd_state = out
                self._pending_cmd_path = target_path
                self._cancel_pending_timer_locked()
                timer = threading.Timer(self._write_debounce_sec, self._flush_pending_command_state_bg)
                timer.daemon = True
                self._pending_write_timer = timer
                timer.start()
                return copy.deepcopy(out)

            # Escritura síncrona garantizada (major, hook explícito o flush inmediato)
            if major:
                self.flush_pending_writes()
                if target_path.exists():
                    self.create_backup(reason="pre_major_write")
            else:
                self._cancel_pending_timer_locked()
                pending_rev = int((self._pending_cmd_state or {}).get("revision", 0) or 0) if self._pending_cmd_path == target_path else 0
                if pending_rev > int(out.get("revision", 0) or 0):
                    out["revision"] = pending_rev + 1
                self._pending_cmd_state = None
                self._pending_cmd_path = None

            self._write_command_state_to_disk_locked(
                out,
                target_path,
                before_replace_hook=before_replace_hook,
            )
            return copy.deepcopy(out)

    def list_codexes(self) -> list[dict[str, Any]]:
        with self._lock:
            items: list[dict[str, Any]] = []
            for path in sorted(self.paths.codexes_dir.glob("*.codex.json")):
                stem = path.name[: -len(".codex.json")]
                try:
                    slug = sanitize_codex_slug(stem)
                    codex = self.load_codex(slug)
                    if codex.get("deleted_at") is not None:
                        continue
                    active_entities = [
                        e for e in codex.get("entities", []) if e.get("deleted_at") is None
                    ]
                    items.append(
                        {
                            "id": codex["id"],
                            "slug": codex["slug"],
                            "title": codex["title"],
                            "description": codex["description"],
                            "entity_count": len(active_entities),
                            "updated_at": codex["updated_at"],
                        }
                    )
                except EncryptedVaultUnavailableError:
                    raise
                except Exception as exc:
                    if self.logger:
                        self.logger.warning("Omitiendo códice inválido %s: %s", path.name, exc)
            return items

    def load_codex(self, slug: str) -> dict[str, Any]:
        with self._lock:
            clean_slug = sanitize_codex_slug(slug)
            path = safe_codex_file_path(self.paths.codexes_dir, clean_slug)
            cfg = self.load_config()
            device_id = cfg["origin_device_id"]

            if not path.exists():
                raise StorageError(f"El códice '{clean_slug}' no existe.")

            try:
                parsed = parse_safe_json(path.read_bytes(), max_bytes=100 * 1024 * 1024)
                _check_encryption_gate(parsed, path.name)
                if isinstance(parsed, dict) and parsed.get("schema_version", 1) < SCHEMA_VERSION:
                    parsed = migrate(parsed, kind="codex", device_id=device_id)
                    parsed["slug"] = clean_slug
                    validate_codex(parsed)
                    atomic_write_json(path, parsed)
                else:
                    parsed["slug"] = clean_slug
                    validate_codex(parsed)
                return parsed
            except EncryptedVaultUnavailableError:
                raise
            except Exception as exc:
                self._quarantine_corrupt_file(path, str(exc))
                backup = self._find_latest_valid_backup_payload()
                if backup and clean_slug in backup.get("codexes", {}):
                    restored = backup["codexes"][clean_slug]
                    atomic_write_json(path, restored)
                    self._recovery_notices.append(
                        f"El códice '{clean_slug}' estaba corrupto y fue restaurado desde el último backup válido."
                    )
                    return restored

                if clean_slug == "aegis_prime":
                    self._seed_default_codex(device_id)
                    self._recovery_notices.append(
                        "El códice principal estaba corrupto y fue regenerado desde la plantilla base."
                    )
                    return parse_safe_json(path.read_bytes())

                raise StorageError(f"El códice '{clean_slug}' estaba corrupto y fue aislado.") from exc

    def save_codex(
        self,
        slug: str,
        codex: dict[str, Any],
        *,
        major: bool = False,
        before_replace_hook: Callable[[Path], None] | None = None,
    ) -> None:
        with self._lock:
            clean_slug = sanitize_codex_slug(slug)
            path = safe_codex_file_path(self.paths.codexes_dir, clean_slug)
            if major and path.exists():
                self.create_backup(reason=f"codex_{clean_slug}")

            out = copy.deepcopy(codex)
            out["slug"] = clean_slug
            out["schema_version"] = SCHEMA_VERSION
            out["updated_at"] = now_local_iso()
            out["revision"] = int(out.get("revision", 0)) + 1
            out.setdefault("encryption", make_encryption_header())
            validate_codex(out)
            atomic_write_json(path, out, before_replace_hook=before_replace_hook)

    def delete_codex(self, slug: str) -> None:
        with self._lock:
            clean_slug = sanitize_codex_slug(slug)
            all_codexes = self.list_codexes()
            if len(all_codexes) <= 1:
                raise SecurityViolationError(
                    "LAST_CODEX_PROTECTED",
                    "Debe permanecer al menos un códice activo en la base local.",
                )
            path = safe_codex_file_path(self.paths.codexes_dir, clean_slug)
            if path.exists():
                self.create_backup(reason=f"pre_delete_{clean_slug}")
                path.unlink()

    def _auto_backup_files(self) -> list[Path]:
        """Retorna todas las copias automáticas (excluye copias con nombre protegidas) de más reciente a más antigua."""
        candidates = [
            *self.paths.backups_dir.glob("aegis_rolling_*.json"),
            *self.paths.backups_dir.glob("aegis_daily_*.json"),
        ]
        return sorted(candidates, key=self._backup_sort_key, reverse=True)

    @staticmethod
    def _backup_sort_key(path: Path) -> tuple[str, int, str]:
        name = path.name
        ts_key = ""
        m_rolling = re.match(r"^aegis_(?:rolling|named)_(\d{8})_(\d{6})_(\d+)", name)
        if m_rolling:
            ts_key = f"{m_rolling.group(1)}{m_rolling.group(2)}_{int(m_rolling.group(3)):06d}"
        else:
            m_daily = re.match(r"^aegis_daily_(\d{4})-(\d{2})-(\d{2})", name)
            if m_daily:
                ts_key = f"{m_daily.group(1)}{m_daily.group(2)}{m_daily.group(3)}000000_000000"
        mtime_ns = 0
        with contextlib.suppress(OSError):
            mtime_ns = int(path.stat().st_mtime_ns)
        return (ts_key, mtime_ns, name)

    def create_backup(self, reason: str = "manual", name: str = "") -> str:
        """Crea backup instantáneo: máx. 5 automáticos rotativos; copias con nombre se conservan intactas."""
        with self._lock:
            self.flush_pending_writes()
            if not self.paths.command_state_file.exists():
                return ""
            try:
                cmd_data = parse_safe_json(self.paths.command_state_file.read_bytes(), max_bytes=100 * 1024 * 1024)
                validate_command_state(cmd_data)
            except Exception:
                return ""

            codexes_map: dict[str, Any] = {}
            for c_path in sorted(self.paths.codexes_dir.glob("*.codex.json")):
                stem = c_path.name[: -len(".codex.json")]
                try:
                    c_slug = sanitize_codex_slug(stem)
                    c_obj = parse_safe_json(c_path.read_bytes(), max_bytes=100 * 1024 * 1024)
                    validate_codex(c_obj)
                    codexes_map[c_slug] = c_obj
                except Exception:
                    continue

            now_dt = datetime.now().astimezone()
            self._seq += 1
            clean_label = " ".join(str(name or "").split())[:64]
            if clean_label:
                safe_reason = "named"
                slug = re.sub(r"[^a-zA-Z0-9_-]+", "_", clean_label.lower()).strip("_-")[:32] or "copia"
                backup_name = f"aegis_named_{now_dt.strftime('%Y%m%d_%H%M%S')}_{self._seq:03d}_{slug}.json"
                kind = "named"
            else:
                safe_reason = "".join(ch for ch in reason if ch.isalnum() or ch == "_")[:24] or "auto"
                backup_name = f"aegis_rolling_{now_dt.strftime('%Y%m%d_%H%M%S')}_{self._seq:03d}_{safe_reason}.json"
                kind = "auto"

            snapshot = {
                "backup_version": 1,
                "schema_version": SCHEMA_VERSION,
                "created_at": now_dt.isoformat(timespec="seconds"),
                "reason": safe_reason,
                "kind": kind,
                "label": clean_label,
                "command_state": cmd_data,
                "codexes": codexes_map,
            }

            backup_path = self.paths.backups_dir / backup_name
            atomic_write_json(backup_path, snapshot)

            if not clean_label:
                self._prune_backups(today=now_dt.date(), max_rolling=5)
            return backup_name

    def _prune_backups(self, today: date | None = None, max_rolling: int = 5) -> int:
        keep_n = max(0, min(5, int(max_rolling)) if max_rolling > 5 else int(max_rolling))
        removed = 0
        auto_files = self._auto_backup_files()
        for old_file in auto_files[keep_n:]:
            with contextlib.suppress(OSError):
                old_file.unlink()
                removed += 1
        return removed

    def _resolve_backup_target(self, filename: str) -> Path:
        if (
            not isinstance(filename, str)
            or "/" in filename
            or "\\" in filename
            or ".." in filename
            or "\x00" in filename
            or not filename.startswith("aegis_")
            or not filename.endswith(".json")
        ):
            raise SecurityViolationError("INVALID_FILENAME", "Nombre de backup no permitido.")
        return ensure_path_within(self.paths.backups_dir / filename, self.paths.backups_dir)

    def delete_backup(self, filename: str) -> None:
        with self._lock:
            target = self._resolve_backup_target(filename)
            if not target.exists():
                raise StorageError("El archivo de backup solicitado no existe.")
            try:
                target.unlink()
            except OSError as exc:
                raise StorageError("No se pudo eliminar el archivo de backup.") from exc

    def delete_backups_batch(self, filenames: list[str]) -> int:
        with self._lock:
            if not isinstance(filenames, list) or len(filenames) > 500:
                raise SecurityViolationError("INVALID_FILENAMES", "Lista de backups inválida.")
            targets: list[Path] = []
            seen: set[str] = set()
            for fname in filenames:
                target = self._resolve_backup_target(fname)
                if fname not in seen:
                    seen.add(fname)
                    targets.append(target)

            removed = 0
            for target in targets:
                if target.exists() and target.is_file():
                    try:
                        target.unlink()
                        removed += 1
                    except OSError as exc:
                        raise StorageError("No se pudo eliminar uno o más archivos de backup.") from exc
            return removed

    def prune_backups(self, keep_latest: int = 5) -> int:
        with self._lock:
            keep_n = max(0, min(5, int(keep_latest)))
            return self._prune_backups(max_rolling=keep_n)

    def list_backups(self) -> list[dict[str, Any]]:
        with self._lock:
            result: list[dict[str, Any]] = []
            files = sorted(
                self.paths.backups_dir.glob("aegis_*.json"),
                key=self._backup_sort_key,
                reverse=True,
            )
            for f in files:
                if f.name.startswith("aegis_named_"):
                    kind = "named"
                elif f.name.startswith("aegis_daily_"):
                    kind = "daily"
                else:
                    kind = "rolling"
                label = ""
                if kind == "named":
                    with contextlib.suppress(Exception):
                        meta = parse_safe_json(f.read_bytes(), max_bytes=25 * 1024 * 1024)
                        if isinstance(meta, dict):
                            label = str(meta.get("label", "")).strip()
                    if not label:
                        parts = f.stem.split("_", 5)
                        label = parts[5].replace("_", " ") if len(parts) >= 6 else f.stem
                size_kb = round(f.stat().st_size / 1024, 1)
                mtime_iso = datetime.fromtimestamp(f.stat().st_mtime).astimezone().isoformat(timespec="seconds")
                result.append(
                    {
                        "filename": f.name,
                        "kind": kind,
                        "protected": kind == "named",
                        "label": label,
                        "size_kb": size_kb,
                        "created_at": mtime_iso,
                    }
                )
            return result

    def restore_backup(self, filename: str) -> dict[str, Any]:
        with self._lock:
            if not isinstance(filename, str) or "/" in filename or "\\" in filename or ".." in filename:
                raise SecurityViolationError("INVALID_FILENAME", "Nombre de backup no permitido.")
            target = ensure_path_within(self.paths.backups_dir / filename, self.paths.backups_dir)
            if not target.exists():
                raise StorageError("El archivo de backup solicitado no existe.")

            data = parse_safe_json(target.read_bytes(), max_bytes=25 * 1024 * 1024)
            if not isinstance(data, dict):
                raise SecurityViolationError("INVALID_BACKUP", "Estructura de backup inválida.")

            cmd = data.get("command_state")
            codexes = data.get("codexes")
            if not isinstance(cmd, dict) or not isinstance(codexes, dict) or not codexes:
                raise SecurityViolationError("INVALID_BACKUP", "Backup incompleto.")

            cmd = self._validate_or_normalize_command_state(cmd)
            for slug, c_obj in codexes.items():
                sanitize_codex_slug(slug)
                validate_codex(c_obj)

            # Guardar estado actual antes de restaurar
            self.flush_pending_writes()
            self.create_backup(reason="pre_restore")

            atomic_write_json(self.paths.command_state_file, cmd)
            self._invalidate_cmd_cache()
            for slug, c_obj in codexes.items():
                c_path = safe_codex_file_path(self.paths.codexes_dir, slug)
                atomic_write_json(c_path, c_obj)

            cfg = self.load_config()
            if cfg["active_codex_slug"] not in codexes:
                cfg["active_codex_slug"] = next(iter(codexes.keys()))
                self.save_config(cfg)

            event_bus.emit("storage.backup.restored", {"filename": filename})
            return {
                "command_state": cmd,
                "active_codex": codexes[cfg["active_codex_slug"]],
                "config": cfg,
            }

    def import_codex_bytes(
        self,
        raw_bytes: bytes,
        *,
        mode: str = "replace",
        target_slug: str | None = None,
    ) -> dict[str, Any]:
        """Importa y sanitiza un archivo `.codex.json` externo (modo 'replace' o 'merge')."""
        with self._lock:
            if mode not in {"replace", "merge"}:
                raise SecurityViolationError("INVALID_MODE", "El modo debe ser 'replace' o 'merge'.")

            parsed = parse_safe_json(raw_bytes, max_bytes=100 * 1024 * 1024)
            if not isinstance(parsed, dict):
                raise SecurityViolationError("INVALID_CODEX", "El códice debe ser un objeto JSON.")

            _check_encryption_gate(parsed, "import.codex.json")

            cfg = self.load_config()
            device_id = cfg["origin_device_id"]

            try:
                migrated = migrate(parsed, kind="codex", device_id=device_id)
            except SchemaMigrationError as exc:
                raise SecurityViolationError("SCHEMA_MIGRATION_ERROR", str(exc)) from exc

            # Ignorar campos desconocidos según sección 7.3
            cleaned = prune_unknown_fields(migrated, CODEX_SCHEMA)

            # Sanitizar slug
            raw_slug = target_slug or cleaned.get("slug") or "imported_codex"
            safe_slug = sanitize_codex_slug(raw_slug)
            cleaned["slug"] = safe_slug

            # Revalidar retratos por magic bytes y límite de entidades
            entities = cleaned.get("entities", [])
            if not isinstance(entities, list) or len(entities) > MAX_CODEX_ENTITIES:
                raise SecurityViolationError(
                    "ENTITY_LIMIT_EXCEEDED",
                    f"El códice supera el límite de {MAX_CODEX_ENTITIES} fichas.",
                )

            for ent in entities:
                if isinstance(ent, dict):
                    portrait = ent.get("portrait", "")
                    ent["portrait"] = validate_portrait_data_uri(portrait) if portrait else ""

            try:
                validate_codex(cleaned)
            except SchemaValidationError as exc:
                raise SecurityViolationError("SCHEMA_INVALID", str(exc)) from exc

            self.create_backup(reason=f"pre_import_{mode}")

            if mode == "replace":
                if not is_valid_uuid(cleaned.get("id")):
                    cleaned["id"] = new_uuid()
                self.save_codex(safe_slug, cleaned, major=False)
                cfg["active_codex_slug"] = safe_slug
                self.save_config(cfg)
                loaded = self.load_codex(safe_slug)
                event_bus.emit("codex.imported", {"slug": safe_slug, "mode": "replace"})
                return loaded

            # Modo MERGE sobre el códice activo (o target_slug si existe)
            dest_slug = sanitize_codex_slug(target_slug or cfg["active_codex_slug"])
            current = self.load_codex(dest_slug)

            existing_ids = {e["id"] for e in current["entities"]}
            existing_codes = {e["code"].upper() for e in current["entities"]}

            id_remap: dict[str, str] = {}
            incoming_entities = copy.deepcopy(cleaned["entities"])

            for ent in incoming_entities:
                old_id = ent["id"]
                if old_id in existing_ids:
                    fresh_id = new_uuid()
                    id_remap[old_id] = fresh_id
                    ent["id"] = fresh_id
                    existing_ids.add(fresh_id)
                else:
                    existing_ids.add(old_id)

                base_code = ent["code"].strip()[:26] or "IMP"
                candidate_code = base_code
                suffix = 2
                while candidate_code.upper() in existing_codes:
                    candidate_code = f"{base_code}-{suffix}"
                    suffix += 1
                ent["code"] = candidate_code
                existing_codes.add(candidate_code.upper())

            # Actualizar referencias relacionales y facciones remapeadas
            for ent in incoming_entities:
                if ent.get("faction_id") in id_remap:
                    ent["faction_id"] = id_remap[ent["faction_id"]]
                for rel in ent.get("relations", []):
                    if rel["target_id"] in id_remap:
                        rel["target_id"] = id_remap[rel["target_id"]]

            merged_entities = current["entities"] + incoming_entities
            if len(merged_entities) > MAX_CODEX_ENTITIES:
                raise SecurityViolationError(
                    "ENTITY_LIMIT_EXCEEDED",
                    f"La fusión superaría las {MAX_CODEX_ENTITIES} fichas máximas por códice.",
                )

            current["entities"] = merged_entities
            for era in cleaned.get("eras", []):
                if era not in current["eras"] and len(current["eras"]) < 50:
                    current["eras"].append(era)

            self.save_codex(dest_slug, current, major=False)
            loaded = self.load_codex(dest_slug)
            event_bus.emit("codex.imported", {"slug": dest_slug, "mode": "merge"})
            return loaded

    # ------------------------------------------------------------------
    # Backups Automáticos Rotativos Diarios (7 días) + Restaurar en 1 clic
    # ------------------------------------------------------------------
    _DAILY_FOLDER_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
    _PRERESTORE_FOLDER_RE = re.compile(r"^pre_restore_\d{8}_\d{6}$")

    def _write_backup_folder(self, target_dir: Path, *, date_key: str, kind: str = "daily") -> dict[str, Any]:
        self.flush_pending_writes()
        target_dir.mkdir(parents=True, exist_ok=True)
        files_copied = 0
        total_bytes = 0

        for src_file, dest_name in (
            (self.paths.command_state_file, "command_state.json"),
            (self.paths.config_file, "config.json"),
        ):
            if src_file.exists() and src_file.is_file():
                raw = src_file.read_bytes()
                (target_dir / dest_name).write_bytes(raw)
                files_copied += 1
                total_bytes += len(raw)

        codex_dst = target_dir / "codexes"
        codex_dst.mkdir(parents=True, exist_ok=True)
        for cf in sorted(self.paths.codexes_dir.glob("*.codex.json")):
            if cf.is_file():
                raw = cf.read_bytes()
                (codex_dst / cf.name).write_bytes(raw)
                files_copied += 1
                total_bytes += len(raw)

        if self.paths.vault_docs_dir.is_dir():
            vdocs_dst = target_dir / "vault_docs"
            vdocs_files = [vf for vf in sorted(self.paths.vault_docs_dir.iterdir()) if vf.is_file()]
            if vdocs_files:
                vdocs_dst.mkdir(parents=True, exist_ok=True)
                for vf in vdocs_files:
                    raw = vf.read_bytes()
                    (vdocs_dst / vf.name).write_bytes(raw)
                    files_copied += 1
                    total_bytes += len(raw)

        stamp = now_local_iso()
        manifest = {
            "folder_name": target_dir.name,
            "date_key": date_key,
            "kind": kind,
            "created_at": stamp,
            "size_bytes": total_bytes,
            "files_count": files_copied,
        }
        atomic_write_json(target_dir / "manifest.json", manifest)
        return manifest

    def ensure_daily_rotating_backup(
        self,
        *,
        date_key: str | None = None,
        force: bool = False,
        max_days: int = 7,
    ) -> dict[str, Any]:
        """Crea silenciosamente una copia diaria en `%APPDATA%\\Apex\\backups\\YYYY-MM-DD\\` (1 vez por día)
        y conserva automáticamente los últimos `max_days` (7) respaldos diarios rotando los más antiguos.
        """
        with self._lock:
            dkey = str(date_key or today_local_str()).strip()[:10]
            if not self._DAILY_FOLDER_RE.match(dkey):
                raise SecurityViolationError("INVALID_DATE", "Fecha de respaldo inválida (se espera YYYY-MM-DD).")
            self.paths.backups_dir.mkdir(parents=True, exist_ok=True)
            folder = ensure_path_within(self.paths.backups_dir / dkey, self.paths.backups_dir)

            created_now = False
            manifest_path = folder / "manifest.json"
            if force or not folder.exists() or not (folder / "command_state.json").exists():
                manifest = self._write_backup_folder(folder, date_key=dkey, kind="daily")
                created_now = True
            else:
                try:
                    manifest = parse_safe_json(manifest_path.read_bytes()) if manifest_path.exists() else {}
                except Exception:
                    manifest = self._write_backup_folder(folder, date_key=dkey, kind="daily")
                    created_now = True

            # Rotar carpetas YYYY-MM-DD conservando únicamente las últimas `max_days`
            daily_dirs = sorted(
                [p for p in self.paths.backups_dir.iterdir() if p.is_dir() and self._DAILY_FOLDER_RE.match(p.name)],
                key=lambda p: p.name,
                reverse=True,
            )
            limit = max(1, int(max_days))
            pruned: list[str] = []
            for stale in daily_dirs[limit:]:
                try:
                    shutil.rmtree(stale, ignore_errors=True)
                    pruned.append(stale.name)
                except Exception:
                    pass

            # Sincronización silenciosa con carpeta espejo externa si está configurada
            mirror_result: dict[str, Any] | None = None
            try:
                sec_meta = self._load_security_meta()
                if str(sec_meta.get("mirror_folder") or "").strip():
                    mirror_result = self.sync_external_mirror(date_key=dkey, max_files=limit)
            except Exception as exc:
                if self.logger:
                    self.logger.warning("No se pudo sincronizar carpeta espejo externa: %s", exc)
                mirror_result = {"ok": False, "error": str(exc)}

            return {
                "created": created_now,
                "backup": manifest,
                "pruned": pruned,
                "kept_count": min(len(daily_dirs), limit),
                "mirror": mirror_result,
            }

    def list_daily_backups(self) -> list[dict[str, Any]]:
        """Lista los respaldos diarios rotativos (`YYYY-MM-DD`) y puntos `pre_restore_*` más recientes primero."""
        with self._lock:
            if not self.paths.backups_dir.exists():
                return []
            out: list[dict[str, Any]] = []
            for entry in self.paths.backups_dir.iterdir():
                if not entry.is_dir():
                    continue
                is_daily = bool(self._DAILY_FOLDER_RE.match(entry.name))
                is_pre = bool(self._PRERESTORE_FOLDER_RE.match(entry.name))
                if not is_daily and not is_pre:
                    continue
                if not (entry / "command_state.json").exists():
                    continue
                manifest: dict[str, Any] = {}
                mpath = entry / "manifest.json"
                if mpath.exists():
                    try:
                        parsed = parse_safe_json(mpath.read_bytes())
                        if isinstance(parsed, dict):
                            manifest = parsed
                    except Exception:
                        manifest = {}
                size_bytes = int(manifest.get("size_bytes") or 0)
                files_count = int(manifest.get("files_count") or 0)
                if size_bytes <= 0:
                    for sub in entry.rglob("*.json"):
                        if sub.name != "manifest.json" and sub.is_file():
                            size_bytes += sub.stat().st_size
                            files_count += 1
                created_at = str(manifest.get("created_at") or datetime.fromtimestamp(entry.stat().st_mtime).astimezone().isoformat())
                out.append({
                    "folder_name": entry.name,
                    "date_key": str(manifest.get("date_key") or entry.name[:10]),
                    "created_at": created_at,
                    "size_bytes": size_bytes,
                    "files_count": files_count,
                    "is_pre_restore": is_pre,
                })
            out.sort(key=lambda x: str(x.get("created_at") or x.get("folder_name")), reverse=True)
            return out

    def restore_daily_backup(self, folder_name: str) -> dict[str, Any]:
        """Restaura un respaldo diario (`YYYY-MM-DD` o `pre_restore_*`) creando primero un punto `pre_restore` seguro."""
        with self._lock:
            clean_name = str(folder_name or "").strip()
            if not (self._DAILY_FOLDER_RE.match(clean_name) or self._PRERESTORE_FOLDER_RE.match(clean_name)):
                raise SecurityViolationError("INVALID_BACKUP_FOLDER", "Nombre de respaldo diario inválido.")
            target_dir = ensure_path_within(self.paths.backups_dir / clean_name, self.paths.backups_dir)
            cs_file = target_dir / "command_state.json"
            if not target_dir.is_dir() or not cs_file.exists():
                raise SecurityViolationError("NOT_FOUND", "Respaldo diario no encontrado o incompleto.")

            # Validar integridad completa antes de tocar datos activos
            restored_state = parse_safe_json(cs_file.read_bytes(), max_bytes=100 * 1024 * 1024)
            try:
                restored_state = self._validate_or_normalize_command_state(restored_state)
            except SchemaValidationError as exc:
                raise SecurityViolationError("BACKUP_CORRUPT", f"El respaldo está dañado: {exc}") from exc

            cfg_file = target_dir / "config.json"
            restored_cfg: dict[str, Any] | None = None
            if cfg_file.exists():
                cand_cfg = parse_safe_json(cfg_file.read_bytes())
                try:
                    validate_config(cand_cfg)
                    restored_cfg = cand_cfg
                except SchemaValidationError:
                    restored_cfg = None

            # Crear punto de seguridad `pre_restore` antes de sobrescribir
            pre_stamp = datetime.now().astimezone().strftime("%Y%m%d_%H%M%S")
            pre_folder = ensure_path_within(self.paths.backups_dir / f"pre_restore_{pre_stamp}", self.paths.backups_dir)
            self._write_backup_folder(pre_folder, date_key=today_local_str(), kind="pre_restore")

            # Conservar a lo sumo los últimos 5 puntos pre_restore
            pre_dirs = sorted(
                [p for p in self.paths.backups_dir.iterdir() if p.is_dir() and self._PRERESTORE_FOLDER_RE.match(p.name)],
                key=lambda p: p.name,
                reverse=True,
            )
            for stale_pre in pre_dirs[5:]:
                shutil.rmtree(stale_pre, ignore_errors=True)

            # Restaurar atómicamente
            self.flush_pending_writes()
            atomic_write_json(self.paths.command_state_file, restored_state)
            self._invalidate_cmd_cache()
            if restored_cfg is not None:
                atomic_write_json(self.paths.config_file, restored_cfg)
            codex_src = target_dir / "codexes"
            if codex_src.is_dir():
                self.paths.codexes_dir.mkdir(parents=True, exist_ok=True)
                for cf in codex_src.glob("*.codex.json"):
                    if cf.is_file():
                        (self.paths.codexes_dir / cf.name).write_bytes(cf.read_bytes())
            vdocs_src = target_dir / "vault_docs"
            if vdocs_src.is_dir():
                self.paths.vault_docs_dir.mkdir(parents=True, exist_ok=True)
                for vf in vdocs_src.iterdir():
                    if vf.is_file():
                        safe_vf = ensure_path_within(self.paths.vault_docs_dir / vf.name, self.paths.vault_docs_dir)
                        safe_vf.write_bytes(vf.read_bytes())

            loaded_state = self.load_command_state()
            loaded_cfg = self.load_config()
            event_bus.emit("backup.daily.restored", {"folder": clean_name, "pre_restore": pre_folder.name})
            return {
                "restored_from": clean_name,
                "pre_restore_folder": pre_folder.name,
                "command_state": loaded_state,
                "config": loaded_cfg,
                "daily_backups": self.list_daily_backups(),
            }

    # =========================================================================
    # Seguridad E2EE local, PIN + Anti-fuerza bruta, Bitácora, .apexvault y Espejo
    # =========================================================================

    _VALID_AUTO_LOCK_MODES = frozenset({"never", "5m", "15m", "minimize"})
    _MIRROR_FILE_RE = re.compile(r"^apex_backup_\d{4}-\d{2}-\d{2}\.apexvault$")
    _AUDIT_MAX_ENTRIES = 100

    def _security_meta_path(self) -> Path:
        return self.paths.base_dir / "vault_security.json"

    def _security_audit_path(self) -> Path:
        return self.paths.base_dir / "security_audit.json"

    def _protected_vault_path(self) -> Path:
        return self.paths.base_dir / "vault_protected.bin"

    def _default_security_meta(self) -> dict[str, Any]:
        return {
            "version": 1,
            "pin_enabled": False,
            "auto_lock": "never",
            "key_bundle": None,
            "failed_attempts": 0,
            "locked_until_ts": 0.0,
            "mirror_folder": "",
            "mirror_secret": "",
            "mirror_last_sync_at": "",
            "mirror_last_file": "",
        }

    def _load_security_meta(self) -> dict[str, Any]:
        path = self._security_meta_path()
        base = self._default_security_meta()
        if not path.exists():
            return base
        try:
            parsed = parse_safe_json(path.read_bytes())
            if isinstance(parsed, dict):
                base.update(parsed)
        except Exception:
            pass
        if base.get("auto_lock") not in self._VALID_AUTO_LOCK_MODES:
            base["auto_lock"] = "never"
        return base

    def _save_security_meta(self, meta: dict[str, Any]) -> None:
        self.paths.base_dir.mkdir(parents=True, exist_ok=True)
        atomic_write_json(self._security_meta_path(), meta)

    def append_security_audit(self, event: str, detail: str = "", *, status: str = "ok") -> dict[str, Any]:
        """Registra un evento de seguridad en security_audit.json (máximo 100 entradas recientes)."""
        with self._lock:
            entry = {
                "id": new_uuid(),
                "ts": now_local_iso(),
                "event": str(event or "unknown")[:64],
                "status": str(status or "ok")[:24],
                "detail": str(detail or "")[:240],
            }
            entries = self.get_security_audit_log()
            entries.insert(0, entry)
            trimmed = entries[: self._AUDIT_MAX_ENTRIES]
            self.paths.base_dir.mkdir(parents=True, exist_ok=True)
            atomic_write_json(self._security_audit_path(), trimmed)
            return entry

    def get_security_audit_log(self) -> list[dict[str, Any]]:
        """Devuelve la bitácora local de seguridad (más recientes primero, máx. 100)."""
        with self._lock:
            path = self._security_audit_path()
            if not path.exists():
                return []
            try:
                parsed = parse_safe_json(path.read_bytes())
                if isinstance(parsed, list):
                    return [e for e in parsed if isinstance(e, dict)][: self._AUDIT_MAX_ENTRIES]
            except Exception:
                pass
            return []

    def get_suggested_mirror_folder(self) -> str:
        """Carpeta espejo sugerida fuera de %APPDATA% (Documentos\\Apex_Respaldos)."""
        docs = Path.home() / "Documents"
        return str((docs / "Apex_Respaldos").resolve())

    def get_security_status(self, *, now_ts: float | None = None) -> dict[str, Any]:
        """Devuelve el estado actual de seguridad E2EE, bloqueo, bóveda protegida y carpeta espejo."""
        with self._lock:
            meta = self._load_security_meta()
            now = float(time.time() if now_ts is None else now_ts)
            locked_until = float(meta.get("locked_until_ts") or 0.0)
            wait_sec = max(0, int(round(locked_until - now))) if locked_until > now else 0
            pin_enabled = bool(meta.get("pin_enabled") and isinstance(meta.get("key_bundle"), dict))
            return {
                "pin_enabled": pin_enabled,
                "unlocked": (not pin_enabled) or (self._active_master_key is not None),
                "auto_lock": str(meta.get("auto_lock") or "never"),
                "failed_attempts": int(meta.get("failed_attempts") or 0),
                "locked_out": wait_sec > 0,
                "wait_seconds": wait_sec,
                "vault_protected_exists": self._protected_vault_path().is_file(),
                "mirror_folder": str(meta.get("mirror_folder") or ""),
                "suggested_mirror_folder": self.get_suggested_mirror_folder(),
                "mirror_last_sync_at": str(meta.get("mirror_last_sync_at") or ""),
                "mirror_last_file": str(meta.get("mirror_last_file") or ""),
                "audit_count": len(self.get_security_audit_log()),
            }

    def seal_protected_local_vault(self, master_key: bytes | None = None) -> bool:
        """Cifra los datos sensibles locales (contactos, tesorería) en vault_protected.bin con AES-256-GCM."""
        with self._lock:
            mk = master_key or self._active_master_key
            if not mk or len(mk) != 32:
                return False
            state = self.load_command_state()
            sensitive_blob = {
                "schema": "apex.protected_vault.v1",
                "sealed_at": now_local_iso(),
                "contacts": state.get("contacts") or [],
                "treasury": state.get("treasury") or {},
            }
            raw_json = json.dumps(sensitive_blob, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
            envelope = encrypt_with_raw_key(raw_json, mk, aad=b"apex.local.vault.v1")
            payload = APEXVAULT_MAGIC + json.dumps(envelope, ensure_ascii=True, separators=(",", ":")).encode("utf-8")
            target = self._protected_vault_path()
            tmp = target.with_suffix(".bin.tmp")
            tmp.write_bytes(payload)
            os.replace(tmp, target)
            return True

    def read_protected_local_vault(self, master_key: bytes | None = None) -> dict[str, Any]:
        """Descifra y devuelve el contenido de vault_protected.bin usando la Master Key activa."""
        with self._lock:
            mk = master_key or self._active_master_key
            if not mk or len(mk) != 32:
                raise SecurityViolationError("VAULT_LOCKED", "La bóveda protegida está bloqueada.")
            target = self._protected_vault_path()
            if not target.is_file():
                raise SecurityViolationError("NOT_FOUND", "No existe bóveda protegida en disco.")
            raw = target.read_bytes()
            if not raw.startswith(APEXVAULT_MAGIC):
                raise SecurityViolationError("DECRYPT_FAILED", "Bóveda protegida corrupta.")
            envelope = parse_safe_json(raw[len(APEXVAULT_MAGIC) :])
            plain = decrypt_with_raw_key(envelope, mk, expected_aad=b"apex.local.vault.v1")
            return parse_safe_json(plain, max_bytes=100 * 1024 * 1024)

    def enable_pin_protection(self, pin: str, *, auto_lock: str = "15m") -> dict[str, Any]:
        """Activa protección con PIN/clave maestra, genera Recovery Key única y sella la bóveda local."""
        with self._lock:
            mode = str(auto_lock or "15m").strip()
            if mode not in self._VALID_AUTO_LOCK_MODES:
                mode = "15m"
            bundle, recovery_key, master_key = create_master_key_bundle(pin)
            meta = self._load_security_meta()
            meta["pin_enabled"] = True
            meta["auto_lock"] = mode
            meta["key_bundle"] = bundle
            meta["failed_attempts"] = 0
            meta["locked_until_ts"] = 0.0
            self._save_security_meta(meta)
            self._active_master_key = master_key
            self.seal_protected_local_vault(master_key)
            self.append_security_audit("pin.enabled", f"Protección activada (auto-bloqueo: {mode}).")
            return {
                "recovery_key": recovery_key,
                "status": self.get_security_status(),
            }

    def lock_session(self) -> dict[str, Any]:
        """Bloquea la sesión activa en memoria limpiando la Master Key."""
        with self._lock:
            self._active_master_key = None
            self.append_security_audit("session.locked", "Sesión bloqueada manualmente o por inactividad.")
            return self.get_security_status()

    def verify_pin(self, pin: str, *, now_ts: float | None = None) -> dict[str, Any]:
        """Verifica el PIN con protección anti-fuerza bruta progresiva (5s / 15s / 60s tras 5 fallos)."""
        with self._lock:
            meta = self._load_security_meta()
            if not meta.get("pin_enabled") or not isinstance(meta.get("key_bundle"), dict):
                return {
                    "ok": True,
                    "unlocked": True,
                    "locked_out": False,
                    "wait_seconds": 0,
                    "failed_attempts": 0,
                }
            now = float(time.time() if now_ts is None else now_ts)
            locked_until = float(meta.get("locked_until_ts") or 0.0)
            if locked_until > now:
                wait_sec = max(1, int(round(locked_until - now)))
                self.append_security_audit(
                    "pin.lockout",
                    f"Intento rechazado por bloqueo temporal ({wait_sec}s restantes).",
                    status="blocked",
                )
                return {
                    "ok": False,
                    "unlocked": False,
                    "locked_out": True,
                    "wait_seconds": wait_sec,
                    "failed_attempts": int(meta.get("failed_attempts") or 0),
                    "error": f"Bloqueo temporal activo. Esperá {wait_sec} segundos antes de reintentar.",
                }
            try:
                mk = unwrap_master_key_with_pin(meta["key_bundle"], pin)
            except SecurityViolationError:
                fails = int(meta.get("failed_attempts") or 0) + 1
                meta["failed_attempts"] = fails
                delay = 0
                if fails == 5:
                    delay = 5
                elif fails == 6:
                    delay = 15
                elif fails >= 7:
                    delay = 60
                if delay > 0:
                    meta["locked_until_ts"] = now + delay
                    self._save_security_meta(meta)
                    self.append_security_audit(
                        "pin.lockout",
                        f"{fails} intentos fallidos consecutivos; bloqueo progresivo de {delay}s.",
                        status="blocked",
                    )
                    return {
                        "ok": False,
                        "unlocked": False,
                        "locked_out": True,
                        "wait_seconds": delay,
                        "failed_attempts": fails,
                        "error": f"PIN incorrecto ({fails} fallos). Bloqueo temporal de {delay} segundos.",
                    }
                self._save_security_meta(meta)
                self.append_security_audit(
                    "pin.failed",
                    f"Intento fallido de PIN ({fails}/5 antes de bloqueo).",
                    status="warn",
                )
                return {
                    "ok": False,
                    "unlocked": False,
                    "locked_out": False,
                    "wait_seconds": 0,
                    "failed_attempts": fails,
                    "error": f"PIN incorrecto (intento {fails} de 5).",
                }

            meta["failed_attempts"] = 0
            meta["locked_until_ts"] = 0.0
            self._save_security_meta(meta)
            self._active_master_key = mk
            self.seal_protected_local_vault(mk)
            self.append_security_audit("pin.unlock", "Bóveda desbloqueada con PIN.")
            return {
                "ok": True,
                "unlocked": True,
                "locked_out": False,
                "wait_seconds": 0,
                "failed_attempts": 0,
            }

    def recover_pin_with_recovery_key(self, recovery_key: str, new_pin: str) -> dict[str, Any]:
        """Recupera acceso usando la Clave de Recuperación única y establece un nuevo PIN."""
        with self._lock:
            meta = self._load_security_meta()
            if not meta.get("pin_enabled") or not isinstance(meta.get("key_bundle"), dict):
                raise SecurityViolationError("PIN_NOT_ENABLED", "La protección por PIN no está activa.")
            mk = unwrap_master_key_with_recovery(meta["key_bundle"], recovery_key)
            updated_bundle = rewrap_master_key_with_new_pin(meta["key_bundle"], mk, new_pin)
            meta["key_bundle"] = updated_bundle
            meta["failed_attempts"] = 0
            meta["locked_until_ts"] = 0.0
            self._save_security_meta(meta)
            self._active_master_key = mk
            self.seal_protected_local_vault(mk)
            self.append_security_audit("pin.recovered", "PIN restablecido mediante Clave de Recuperación.")
            return {"ok": True, "status": self.get_security_status()}

    def disable_pin_protection(self, secret: str) -> dict[str, Any]:
        """Desactiva el PIN verificando primero el PIN actual o la Clave de Recuperación."""
        with self._lock:
            meta = self._load_security_meta()
            if not meta.get("pin_enabled") or not isinstance(meta.get("key_bundle"), dict):
                return {"ok": True, "status": self.get_security_status()}
            verified = False
            try:
                unwrap_master_key_with_pin(meta["key_bundle"], secret)
                verified = True
            except SecurityViolationError:
                try:
                    unwrap_master_key_with_recovery(meta["key_bundle"], secret)
                    verified = True
                except SecurityViolationError:
                    verified = False
            if not verified:
                self.append_security_audit("pin.disable_denied", "Clave incorrecta al intentar desactivar PIN.", status="warn")
                raise SecurityViolationError("DECRYPT_FAILED", "PIN o Clave de Recuperación incorrectos.")
            meta["pin_enabled"] = False
            meta["key_bundle"] = None
            meta["failed_attempts"] = 0
            meta["locked_until_ts"] = 0.0
            self._save_security_meta(meta)
            self._active_master_key = None
            pv = self._protected_vault_path()
            if pv.exists():
                try:
                    pv.unlink()
                except Exception:
                    pass
            self.append_security_audit("pin.disabled", "Protección por PIN desactivada por el usuario.")
            return {"ok": True, "status": self.get_security_status()}

    def set_auto_lock_mode(self, mode: str) -> dict[str, Any]:
        """Configura el tiempo de auto-bloqueo: never | 5m | 15m | minimize."""
        with self._lock:
            clean = str(mode or "never").strip()
            if clean not in self._VALID_AUTO_LOCK_MODES:
                raise SecurityViolationError("INVALID_MODE", "Modo de auto-bloqueo inválido.")
            meta = self._load_security_meta()
            meta["auto_lock"] = clean
            self._save_security_meta(meta)
            self.append_security_audit("security.autolock", f"Auto-bloqueo configurado en: {clean}.")
            return self.get_security_status()

    def _collect_vault_files_map(self) -> dict[str, bytes]:
        """Recopila todos los archivos de Apex (Finanzas, Despensa, Contactos, Desarrollo, Entretenimiento, Wiki, Ajustes y Strata)."""
        files_map: dict[str, bytes] = {}
        if self.paths.command_state_file.is_file():
            files_map["command_state.json"] = self.paths.command_state_file.read_bytes()
        if self.paths.config_file.is_file():
            files_map["config.json"] = self.paths.config_file.read_bytes()
        if self.paths.codexes_dir.is_dir():
            for cf in sorted(self.paths.codexes_dir.glob("*.codex.json")):
                if cf.is_file():
                    files_map[f"codexes/{cf.name}"] = cf.read_bytes()
        strata_dir = self.paths.base_dir / "strata"
        if strata_dir.is_dir():
            for sf in sorted(strata_dir.rglob("*.json")):
                if sf.is_file():
                    rel = sf.relative_to(self.paths.base_dir).as_posix()
                    files_map[rel] = sf.read_bytes()
        if self.paths.vault_docs_dir.is_dir():
            for vf in sorted(self.paths.vault_docs_dir.iterdir()):
                if vf.is_file() and vf.suffix.lower() in {".pdf", ".png", ".jpg", ".jpeg"}:
                    files_map[f"vault_docs/{vf.name}"] = vf.read_bytes()
        return files_map

    def export_apexvault(self, dest_path: Path | str, passphrase: str) -> dict[str, Any]:
        """Exporta una bóveda portable .apexvault cifrada con AES-256-GCM y manifiesto SHA-256."""
        with self._lock:
            self.flush_pending_writes()
            if not str(passphrase or "").strip() or len(str(passphrase).strip()) < 4:
                raise SecurityViolationError("WEAK_SECRET", "Elegí una contraseña de al menos 4 caracteres para la bóveda.")
            target = Path(dest_path).resolve()
            if target.suffix.lower() != ".apexvault":
                target = target.with_suffix(".apexvault")
            target.parent.mkdir(parents=True, exist_ok=True)
            files_map = self._collect_vault_files_map()
            vault_bytes = pack_apexvault_bytes(
                files_map,
                passphrase,
                metadata={
                    "app": "Apex",
                    "schema_version": SCHEMA_VERSION,
                    "exported_at": now_local_iso(),
                },
            )
            tmp = target.with_suffix(".apexvault.tmp")
            tmp.write_bytes(vault_bytes)
            os.replace(tmp, target)
            self.append_security_audit("vault.export", f"Bóveda exportada ({len(files_map)} archivos, {len(vault_bytes)} bytes).")
            return {
                "path": str(target),
                "size_bytes": len(vault_bytes),
                "files_count": len(files_map),
                "created_at": now_local_iso(),
            }

    def restore_apexvault(self, src_path: Path | str, passphrase: str) -> dict[str, Any]:
        """Restaura una bóveda .apexvault verificando integridad AES-GCM, SHA-256 y protección anti-Zip-Slip."""
        with self._lock:
            source = Path(src_path).resolve()
            if not source.is_file():
                raise SecurityViolationError("NOT_FOUND", "Archivo .apexvault no encontrado.")
            raw = source.read_bytes()
            files_map, manifest = unpack_apexvault_bytes(raw, passphrase)

            if "command_state.json" not in files_map:
                raise SecurityViolationError("BACKUP_CORRUPT", "La bóveda no contiene command_state.json.")

            # Validar estrictamente todos los destinos y esquemas antes de escribir un solo byte en disco
            validated_targets: dict[str, tuple[Path, bytes]] = {}
            for rel_name, content in files_map.items():
                dest = validate_zip_member_safe(rel_name, self.paths.base_dir)
                validated_targets[rel_name] = (dest, content)

            restored_state = parse_safe_json(files_map["command_state.json"], max_bytes=100 * 1024 * 1024)
            try:
                restored_state = self._validate_or_normalize_command_state(restored_state)
            except SchemaValidationError as exc:
                raise SecurityViolationError("BACKUP_CORRUPT", f"Estado inválido dentro de la bóveda: {exc}") from exc

            restored_cfg: dict[str, Any] | None = None
            if "config.json" in files_map:
                cand_cfg = parse_safe_json(files_map["config.json"])
                try:
                    validate_config(cand_cfg)
                    restored_cfg = cand_cfg
                except SchemaValidationError:
                    restored_cfg = None

            # Crear punto de seguridad pre_restore antes de sobrescribir
            pre_stamp = datetime.now().astimezone().strftime("%Y%m%d_%H%M%S")
            self.paths.backups_dir.mkdir(parents=True, exist_ok=True)
            pre_folder = ensure_path_within(self.paths.backups_dir / f"pre_restore_{pre_stamp}", self.paths.backups_dir)
            self._write_backup_folder(pre_folder, date_key=today_local_str(), kind="pre_restore")

            # Aplicar restauración atómica
            self.flush_pending_writes()
            atomic_write_json(self.paths.command_state_file, restored_state)
            self._invalidate_cmd_cache()
            if restored_cfg is not None:
                atomic_write_json(self.paths.config_file, restored_cfg)
            for rel_name, (dest, content) in validated_targets.items():
                if rel_name in {"command_state.json", "config.json"}:
                    continue
                if rel_name.startswith("codexes/") and rel_name.endswith(".codex.json"):
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    dest.write_bytes(content)
                elif rel_name.startswith("strata/") and rel_name.endswith(".json"):
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    dest.write_bytes(content)
                elif rel_name.startswith("vault_docs/") and Path(rel_name).suffix.lower() in {".pdf", ".png", ".jpg", ".jpeg"}:
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    dest.write_bytes(content)

            loaded_state = self.load_command_state()
            loaded_cfg = self.load_config()
            if self._active_master_key:
                self.seal_protected_local_vault(self._active_master_key)
            self.append_security_audit(
                "vault.restore",
                f"Bóveda restaurada desde {source.name} ({len(files_map)} archivos). Pre-backup: {pre_folder.name}.",
            )
            return {
                "restored_from": source.name,
                "restored_files": sorted(files_map.keys()),
                "pre_restore_folder": pre_folder.name,
                "manifest": manifest,
                "command_state": loaded_state,
                "config": loaded_cfg,
                "daily_backups": self.list_daily_backups(),
            }

    def set_mirror_folder(self, folder_path: str, *, passphrase: str | None = None) -> dict[str, Any]:
        """Configura (o limpia) la carpeta espejo externa donde se guardan respaldos cifrados .apexvault."""
        with self._lock:
            clean = str(folder_path or "").strip()
            meta = self._load_security_meta()
            if not clean:
                meta["mirror_folder"] = ""
                self._save_security_meta(meta)
                self.append_security_audit("mirror.disabled", "Carpeta espejo externa desactivada.")
                return self.get_security_status()
            target = Path(clean).expanduser().resolve()
            target.mkdir(parents=True, exist_ok=True)
            meta["mirror_folder"] = str(target)
            if passphrase and len(str(passphrase).strip()) >= 4:
                meta["mirror_secret"] = str(passphrase).strip()
            elif not meta.get("mirror_secret"):
                meta["mirror_secret"] = "APEX-MIRROR-" + secrets.token_hex(12)
            self._save_security_meta(meta)
            self.append_security_audit("mirror.configured", f"Carpeta espejo configurada: {target}")
            return self.get_security_status()

    def sync_external_mirror(
        self,
        *,
        passphrase: str | None = None,
        date_key: str | None = None,
        max_files: int = 7,
    ) -> dict[str, Any]:
        """Guarda una copia cifrada .apexvault del día en la carpeta espejo externa y rota los últimos 7."""
        with self._lock:
            meta = self._load_security_meta()
            folder_raw = str(meta.get("mirror_folder") or "").strip()
            if not folder_raw:
                raise SecurityViolationError("MIRROR_NOT_CONFIGURED", "No hay una carpeta espejo externa configurada.")
            folder = Path(folder_raw).resolve()
            folder.mkdir(parents=True, exist_ok=True)

            dkey = str(date_key or today_local_str()).strip()[:10]
            if not self._DAILY_FOLDER_RE.match(dkey):
                raise SecurityViolationError("INVALID_DATE", "Fecha inválida para respaldo espejo.")

            secret = str(passphrase or "").strip() or str(meta.get("mirror_secret") or "").strip()
            if len(secret) < 4:
                secret = "APEX-MIRROR-" + secrets.token_hex(12)
                meta["mirror_secret"] = secret

            dest = folder / f"apex_backup_{dkey}.apexvault"
            files_map = self._collect_vault_files_map()
            vault_bytes = pack_apexvault_bytes(
                files_map,
                secret,
                metadata={
                    "app": "Apex",
                    "kind": "external_mirror",
                    "date_key": dkey,
                    "synced_at": now_local_iso(),
                },
            )
            tmp = dest.with_suffix(".apexvault.tmp")
            tmp.write_bytes(vault_bytes)
            os.replace(tmp, dest)

            # Rotar conservando únicamente los últimos `max_files` (7) archivos
            existing = sorted(
                [p for p in folder.iterdir() if p.is_file() and self._MIRROR_FILE_RE.match(p.name)],
                key=lambda p: p.name,
                reverse=True,
            )
            limit = max(1, int(max_files))
            pruned: list[str] = []
            for stale in existing[limit:]:
                try:
                    stale.unlink()
                    pruned.append(stale.name)
                except Exception:
                    pass

            meta["mirror_last_sync_at"] = now_local_iso()
            meta["mirror_last_file"] = dest.name
            self._save_security_meta(meta)
            self.append_security_audit("mirror.synced", f"Espejo actualizado: {dest.name} ({len(vault_bytes)} bytes).")
            return {
                "ok": True,
                "path": str(dest),
                "file_name": dest.name,
                "size_bytes": len(vault_bytes),
                "kept_count": min(len(existing), limit),
                "pruned": pruned,
                "status": self.get_security_status(),
            }
