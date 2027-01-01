"""Gestión unificada de cuenta global y sincronización en la nube (Supabase) para AEGIS + Strata."""

from __future__ import annotations

import base64
import copy
import hashlib
import html
import json
import os
import re
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
import zlib
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable

from apps.strata.core.secrets import (
    delete_secret,
    read_secret,
    read_wincred_secret,
    wincred_target_for_path,
    write_secret,
)
from core.calendar_math import resolve_obligation_due_date_for_ym
from core.paths import PROJECT_ROOT, resolve_user_data_dir
from core.schemas import (
    SCHEMA_VERSION,
    ensure_treasury_v7_defaults,
    ensure_unified_state_defaults,
    migrate,
    now_local_iso,
    validate_codex,
    validate_command_state,
    validate_config,
)
from core.security import (
    SecurityViolationError,
    decrypt_aes_gcm_envelope,
    encrypt_aes_gcm_envelope,
    parse_safe_json,
    sanitize_codex_slug,
    validate_zip_member_safe,
)
from core.storage import LocalJsonBackend

MAX_CLOUD_SNAPSHOT_BYTES = 25 * 1024 * 1024
MAX_SHARED_STRATA_DOC_BYTES = 2 * 1024 * 1024


class CloudAuthError(Exception):
    """Error seguro (sin trazas internas) en operaciones de cuenta o sincronización."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.safe_message = message


def load_cloud_config() -> dict[str, Any]:
    """Lee la configuración pública unificada `core/conexion_nube.json` con soporte opcional de variables de entorno."""
    candidates = [
        PROJECT_ROOT / "core" / "conexion_nube.json",
        Path(__file__).resolve().parent / "conexion_nube.json",
    ]
    cfg: dict[str, Any] = {}
    for path in candidates:
        if path.is_file():
            try:
                parsed = json.loads(path.read_text(encoding="utf-8"))
                if isinstance(parsed, dict):
                    cfg = parsed
                    break
            except Exception:
                pass

    env_url = (
        os.environ.get("AEGIS_SUPABASE_URL")
        or os.environ.get("STRATA_SUPABASE_URL")
        or os.environ.get("SUPABASE_URL")
        or ""
    ).strip()
    env_key = (
        os.environ.get("AEGIS_SUPABASE_ANON_KEY")
        or os.environ.get("STRATA_SUPABASE_ANON_KEY")
        or os.environ.get("SUPABASE_ANON_KEY")
        or ""
    ).strip()
    if bool(env_url) != bool(env_key):
        raise CloudAuthError("CLOUD_CONFIG_INVALID", "Configura la URL y clave pública de Supabase juntas.")

    url = env_url or str(cfg.get("SUPABASE_URL") or cfg.get("url") or "").strip()
    key = env_key or str(cfg.get("SUPABASE_ANON_KEY") or cfg.get("public_key") or "").strip()
    normalized = dict(cfg)
    if url and key:
        normalized["SUPABASE_URL"] = url
        normalized["url"] = url
        normalized["SUPABASE_ANON_KEY"] = key
        normalized["public_key"] = key
    return normalized


try:
    _INITIAL_CLOUD_CFG = load_cloud_config()
except Exception:
    _INITIAL_CLOUD_CFG = {}

SUPABASE_URL: str = str(_INITIAL_CLOUD_CFG.get("SUPABASE_URL") or "")
SUPABASE_ANON_KEY: str = str(_INITIAL_CLOUD_CFG.get("SUPABASE_ANON_KEY") or "")


def _sanitize_public_user(user: dict[str, Any] | None) -> dict[str, Any] | None:
    if not isinstance(user, dict):
        return None
    uid = str(user.get("id") or "").strip()
    if not uid:
        return None
    raw_tier = str(user.get("plan_tier") or user.get("plan") or "").strip().lower()
    plan_tier = "pro" if raw_tier == "pro" else "free"
    raw_ach = user.get("verified_achievements")
    verified_achievements = list(raw_ach) if isinstance(raw_ach, list) else []
    default_code = f"#APEX-{uid.replace('-', '')[:4].upper()}"
    raw_fc = str(user.get("friend_code") or default_code).strip()
    norm_fc = re.sub(r"^#?AEGIS-", "#APEX-", raw_fc, flags=re.IGNORECASE)
    return {
        "id": uid,
        "name": str(user.get("name") or user.get("email") or "Operador").strip()[:80],
        "email": str(user.get("email") or "").strip()[:160],
        "avatar": str(user.get("avatar") or "").strip(),
        "created_at": str(user.get("created_at") or ""),
        "friend_code": norm_fc if norm_fc.startswith("#") else f"#{norm_fc}",
        "plan": plan_tier,
        "plan_tier": plan_tier,
        "pro": plan_tier == "pro",
        "plan_verified": bool(user.get("plan_verified", False)),
        "level": max(0, int(user.get("level") or 0)),
        "xp": max(0, int(user.get("xp") or 0)),
        "achievements_count": max(0, int(user.get("achievements_count") or 0)),
        "verified_achievements": verified_achievements,
    }


def compute_monthly_finance_summary(command_state: dict[str, Any]) -> dict[str, Any]:
    """Calcula un resumen ligero de solo lectura para móvil y diagnósticos rápidos."""
    treasury = command_state.get("treasury") if isinstance(command_state, dict) else {}
    if not isinstance(treasury, dict):
        treasury = {}
    accounts = [a for a in (treasury.get("sub_accounts") or treasury.get("accounts") or []) if isinstance(a, dict)]
    txs = [t for t in (treasury.get("transactions") or []) if isinstance(t, dict) and t.get("deleted_at") is None]
    goals = [g for g in (treasury.get("goals") or treasury.get("savings_goals") or []) if isinstance(g, dict)]

    current_month = now_local_iso()[:7]
    month_income = 0
    month_expense = 0
    by_month: dict[str, dict[str, int]] = {}
    net_cents = int(treasury.get("opening_balance_cents") or 0)

    for tx in txs:
        kind = tx.get("kind")
        if kind == "transfer":
            continue
        cents = abs(int(tx.get("amount_cents") or 0))
        date_str = str(tx.get("date") or tx.get("occurred_at") or tx.get("created_at") or "")[:7]
        if kind == "income":
            net_cents += cents
        else:
            net_cents -= cents
        if len(date_str) == 7:
            bucket = by_month.setdefault(date_str, {"income_cents": 0, "expense_cents": 0})
            if kind == "income":
                bucket["income_cents"] += cents
                if date_str == current_month:
                    month_income += cents
            else:
                bucket["expense_cents"] += cents
                if date_str == current_month:
                    month_expense += cents

    savings_rate = round(((month_income - month_expense) / month_income) * 100.0, 1) if month_income > 0 else 0.0
    monthly_series = [
        {"month": k, **v} for k, v in sorted(by_month.items(), key=lambda kv: kv[0])[-12:]
    ]

    # Desglose de gastos del mes por categoría (para gráficos en AEGIS Móvil)
    raw_cats = treasury.get("categories") or []
    cat_meta = {str(c.get("id")): c for c in raw_cats if isinstance(c, dict) and c.get("id")}
    cat_totals: dict[str, int] = {}
    for tx in txs:
        if tx.get("kind") != "expense":
            continue
        date_str = str(tx.get("date") or tx.get("occurred_at") or tx.get("created_at") or "")[:7]
        if date_str != current_month:
            continue
        cid = str(tx.get("category") or tx.get("category_id") or "general")
        cat_totals[cid] = cat_totals.get(cid, 0) + abs(int(tx.get("amount_cents") or 0))
    palette = ["#22D3EE", "#10B981", "#F59E0B", "#818CF8", "#F43F5E"]
    category_breakdown = [
        {
            "id": cid,
            "name": str((cat_meta.get(cid) or {}).get("name") or cid)[:36],
            "color": str((cat_meta.get(cid) or {}).get("color") or palette[idx % len(palette)]),
            "amount_cents": amt,
            "pct": round((amt / month_expense) * 100.0, 1) if month_expense > 0 else 0.0,
        }
        for idx, (cid, amt) in enumerate(sorted(cat_totals.items(), key=lambda kv: kv[1], reverse=True)[:6])
    ]

    # Proyección de compromisos próximos 6 meses (fijos + cuotas activas)
    rec_items = [r for r in (treasury.get("recurring_items") or []) if isinstance(r, dict) and r.get("deleted_at") is None and r.get("active", True)]
    fixed_exp_mo = sum(abs(int(r.get("amount_cents") or 0)) for r in rec_items if r.get("kind") == "expense")
    inst_items = [i for i in (treasury.get("installments") or []) if isinstance(i, dict) and i.get("deleted_at") is None]
    projected_6m = []
    now_dt = datetime.now()
    for offset in range(6):
        y = now_dt.year + (now_dt.month - 1 + offset) // 12
        m = ((now_dt.month - 1 + offset) % 12) + 1
        cuotas_mo = 0
        for inst in inst_items:
            rem = max(0, int(inst.get("total_cuotas") or 1) - int(inst.get("paid_cuotas") or 0))
            if offset < rem:
                cuotas_mo += abs(int(inst.get("cuota_cents") or 0))
        projected_6m.append({"month": f"{y}-{m:02d}", "fixed_cents": fixed_exp_mo, "installments_cents": cuotas_mo})

    budget_cap = max(0, int(treasury.get("monthly_budget_cents") or 0)) or max(0, month_income)
    budget_503020 = {
        "base_cents": budget_cap,
        "needs_target_cents": round(budget_cap * 0.5),
        "wants_target_cents": round(budget_cap * 0.3),
        "savings_target_cents": max(0, budget_cap - round(budget_cap * 0.5) - round(budget_cap * 0.3)),
        "spent_cents": month_expense,
        "income_cents": month_income,
    }

    return {
        "month": current_month,
        "net_balance_cents": net_cents,
        "month_income_cents": month_income,
        "month_expense_cents": month_expense,
        "savings_rate_pct": savings_rate,
        "accounts_count": len(accounts),
        "accounts": [
            {"id": a.get("id", ""), "name": a.get("name", ""), "color": a.get("color", "#38BDF8")}
            for a in accounts[:12]
        ],
        "goals": [
            {
                "id": g.get("id", ""),
                "name": g.get("name", ""),
                "target_cents": int(g.get("target_cents") or 0),
                "current_cents": int(g.get("current_cents") or 0),
            }
            for g in goals[:12]
        ],
        "monthly_series": monthly_series,
        "category_breakdown": category_breakdown,
        "projected_6m": projected_6m,
        "budget_503020": budget_503020,
    }


def _collect_strata_readonly_docs(max_docs: int = 24) -> list[dict[str, Any]]:
    """Extrae metadatos y vista previa de solo lectura de documentos `.strata` recientes si existen en el equipo."""
    docs: list[dict[str, Any]] = []
    search_roots = [
        Path.home() / "Documents" / "Strata",
        Path.home() / "Documentos" / "Strata",
    ]
    seen: set[str] = set()
    for root in search_roots:
        if not root.exists() or not root.is_dir():
            continue
        for fpath in sorted(root.rglob("*.strata"), key=lambda p: p.stat().st_mtime if p.exists() else 0, reverse=True):
            if len(docs) >= max_docs:
                break
            key = str(fpath.resolve())
            if key in seen:
                continue
            seen.add(key)
            try:
                raw = fpath.read_bytes()
                if len(raw) > 2 * 1024 * 1024:
                    continue
                parsed = json.loads(raw.decode("utf-8"))
                if not isinstance(parsed, dict):
                    continue
                title = str(parsed.get("title") or fpath.stem)[:120]
                text_body = str(parsed.get("plain_text") or parsed.get("excerpt") or "")[:600]
                docs.append(
                    {
                        "id": fpath.stem,
                        "title": title,
                        "updated_at": str(parsed.get("updated_at") or ""),
                        "word_count": int(parsed.get("word_count") or len(text_body.split())),
                        "excerpt": text_body,
                    }
                )
            except Exception:
                continue
    return docs


class AegisCloudManager:
    """Coordina autenticación global en Supabase, aislamiento de perfil a Nivel 0 y sincronización segura."""

    def __init__(
        self,
        storage: LocalJsonBackend,
        logger: Any = None,
        *,
        provider_factory: Callable[[Path, dict[str, Any]], Any] | None = None,
    ) -> None:
        self._storage = storage
        self._logger = logger
        self._provider_factory = provider_factory
        self._cached_user: dict[str, Any] | None = None
        self._cached_user_ts: float = 0.0
        self._cache_ttl_sec: float = 5.0
        self._friends_cache: dict[str, Any] | None = None
        self._friends_cache_ts: float = 0.0
        self._friends_cache_ttl_sec: float = 20.0

    @property
    def accounts_dir(self) -> Path:
        path = self._storage.root_paths.base_dir / "accounts"
        path.mkdir(parents=True, exist_ok=True)
        return path

    def _is_default_user_workspace(self) -> bool:
        if os.environ.get("AEGIS_DATA_DIR"):
            return False
        if self._provider_factory is not None:
            return False
        try:
            return self._storage.root_paths.base_dir.resolve() == resolve_user_data_dir().resolve()
        except Exception:
            return False

    def _invalidate_user_cache(self) -> None:
        self._cached_user = None
        self._cached_user_ts = 0.0

    def _set_user_cache(self, user: dict[str, Any] | None) -> None:
        self._cached_user = copy.deepcopy(user)
        self._cached_user_ts = time.monotonic()

    def _migrate_legacy_strata_session(self) -> bool:
        """Rescata la sesión existente de Strata hacia AEGIS cifrada con DPAPI + WinCred sin afectar sandboxes."""
        if not self._is_default_user_workspace():
            return False
        marker = self.accounts_dir / ".legacy_session_migrated"
        target_session = self.accounts_dir / "supabase_session.json"
        if marker.exists() or target_session.exists():
            return False

        candidates: list[Path] = []
        local_app = os.environ.get("LOCALAPPDATA", "")
        roaming_app = os.environ.get("APPDATA", "")
        if local_app:
            candidates.append(Path(local_app) / "Programs" / "Strata" / "cuentas" / "supabase_session.json")
        if roaming_app:
            candidates.append(Path(roaming_app) / "Strata" / "cuentas" / "supabase_session.json")

        for cand in candidates:
            if not cand.is_file():
                continue
            try:
                legacy_data = read_secret(cand)
                if isinstance(legacy_data, dict) and (legacy_data.get("access_token") or legacy_data.get("refresh_token")):
                    write_secret(target_session, legacy_data)
                    for avatar_file in cand.parent.glob("supabase_avatar_*.json"):
                        try:
                            av = read_secret(avatar_file)
                            if isinstance(av, dict) and av.get("data_url"):
                                write_secret(self.accounts_dir / avatar_file.name, av)
                        except Exception:
                            pass
                    marker.write_text(now_local_iso(), encoding="utf-8")
                    return True
            except Exception as exc:
                if self._logger:
                    self._logger.warning("No se pudo migrar sesión previa de Strata: %s", type(exc).__name__)
        return False

    def _create_provider(self) -> tuple[Any, dict[str, Any]]:
        cfg = load_cloud_config()
        if self._provider_factory is not None:
            return self._provider_factory(self.accounts_dir, cfg), cfg
        url = str(cfg.get("SUPABASE_URL") or cfg.get("url") or "").strip()
        key = str(cfg.get("SUPABASE_ANON_KEY") or cfg.get("public_key") or "").strip()
        if url and key:
            from apps.strata.core.auth_supabase import SupabaseAuthProvider

            return SupabaseAuthProvider(url, key, directory=self.accounts_dir, options=cfg), cfg
        from apps.strata.core.auth import LocalAuthProvider

        return LocalAuthProvider(directory=self.accounts_dir), cfg

    def _update_root_cloud_prefs(self, *, active_uid: str | None = None, last_sync_at: str | None = None) -> None:
        root_cfg_path = self._storage.root_paths.config_file
        try:
            root_cfg = parse_safe_json(root_cfg_path.read_bytes()) if root_cfg_path.exists() else self._storage.load_config()
            if not isinstance(root_cfg, dict):
                return
            changed = False
            if active_uid is not None or "active_cloud_user_id" in root_cfg:
                new_uid = str(active_uid or "").strip() or None
                if root_cfg.get("active_cloud_user_id") != new_uid:
                    root_cfg["active_cloud_user_id"] = new_uid
                    changed = True
            if last_sync_at is not None:
                root_cfg["cloud_last_sync_at"] = last_sync_at
                changed = True
            if changed:
                from core.storage import atomic_write_json

                root_cfg["updated_at"] = now_local_iso()
                atomic_write_json(root_cfg_path, root_cfg)
        except Exception:
            pass

    def _schedule_background_user_refresh(self) -> None:
        if "pytest" in sys.modules:
            return
        if getattr(self, "_bg_refresh_running", False):
            return
        self._bg_refresh_running = True

        def _bg() -> None:
            try:
                provider, _ = self._create_provider()
                fresh = _sanitize_public_user(provider.current_user())
                if fresh:
                    self._set_user_cache(fresh)
                    self._update_root_cloud_prefs(active_uid=fresh["id"])
            except Exception:
                pass
            finally:
                self._bg_refresh_running = False

        threading.Thread(target=_bg, daemon=True, name="aegis-cloud-user-refresh").start()

    def restore_active_workspace(self) -> dict[str, Any]:
        """Sincroniza el workspace activo de AEGIS con la sesión autenticada actual antes de bootstrap."""
        self._migrate_legacy_strata_session()
        user = None
        try:
            provider, _ = self._create_provider()
            fast_fn = getattr(provider, "fast_local_user", None)
            if callable(fast_fn):
                user = _sanitize_public_user(fast_fn())
                if user:
                    self._schedule_background_user_refresh()
            else:
                user = _sanitize_public_user(provider.current_user())
        except Exception as exc:
            if self._logger:
                self._logger.warning("No se pudo comprobar la sesión en nube al iniciar: %s", type(exc).__name__)
            user = None

        self._set_user_cache(user)
        if user:
            switched = self._storage.switch_account_workspace(
                user["id"],
                clean_profile=True,
                profile_name=user.get("name"),
            )
            self._update_root_cloud_prefs(active_uid=user["id"])
            return {"user": user, **switched}

        # Resguardo offline-first: si había un perfil cloud local activo en disco y la sesión expiró/sin red,
        # NO patear al usuario a un workspace invitado desactualizado; conservar su perfil local hasta que haga logout explícito.
        try:
            root_cfg_path = self._storage.root_paths.config_file
            if root_cfg_path.is_file():
                rcfg = parse_safe_json(root_cfg_path.read_bytes())
                prev_uid = str((rcfg or {}).get("active_cloud_user_id") or "").strip() if isinstance(rcfg, dict) else ""
                if prev_uid:
                    import hashlib as _hl
                    slug = _hl.sha256(prev_uid.encode("utf-8")).hexdigest()[:16]
                    prof_cs = self._storage.root_paths.base_dir / "cloud_profiles" / slug / "command_state.json"
                    if prof_cs.is_file():
                        switched = self._storage.switch_account_workspace(prev_uid, clean_profile=False)
                        return {"user": None, "offline_profile_preserved": True, **switched}
        except Exception:
            pass

        switched = self._storage.switch_account_workspace(None)
        self._update_root_cloud_prefs(active_uid="")
        return {"user": None, **switched}

    def status(self) -> dict[str, Any]:
        provider, cfg = self._create_provider()
        if self._cached_user_ts > 0 and (time.monotonic() - self._cached_user_ts) < self._cache_ttl_sec:
            user = copy.deepcopy(self._cached_user)
        else:
            try:
                fast_fn = getattr(provider, "fast_local_user", None)
                if callable(fast_fn) and self._cached_user is None and self._cached_user_ts == 0.0:
                    user = _sanitize_public_user(fast_fn())
                    if user:
                        self._schedule_background_user_refresh()
                else:
                    user = _sanitize_public_user(provider.current_user())
            except Exception as exc:
                if self._logger:
                    self._logger.warning("No se pudo validar sesión actual en nube: %s", type(exc).__name__)
                user = None
            self._set_user_cache(user)

        supa_url = str(cfg.get("SUPABASE_URL") or cfg.get("url") or "").strip()
        supa_key = str(cfg.get("SUPABASE_ANON_KEY") or cfg.get("public_key") or "").strip()
        provider_kind = "supabase" if supa_url and supa_key else "local"
        root_cfg_path = self._storage.root_paths.config_file
        last_sync_at = None
        try:
            if root_cfg_path.exists():
                root_cfg = parse_safe_json(root_cfg_path.read_bytes())
                last_sync_at = root_cfg.get("cloud_last_sync_at")
        except Exception:
            last_sync_at = None

        caps = {}
        try:
            caps = dict(provider.capabilities() or {})
        except Exception:
            caps = {}

        guest_summary: dict[str, Any] = {"has_data": False}
        if user and self._storage.active_account_id:
            try:
                guest_summary = self._storage.get_local_guest_progress_summary()
            except Exception:
                guest_summary = {"has_data": False}

        return {
            "connected": bool(supa_url and supa_key),
            "provider": provider_kind,
            "supabase_url": supa_url,
            "user": user,
            "friend_code": (user or {}).get("friend_code", ""),
            "plan": (user or {}).get("plan", "free"),
            "plan_tier": (user or {}).get("plan_tier", "free"),
            "pro": bool((user or {}).get("pro", False)),
            "level": int((user or {}).get("level", 0) or 0),
            "xp": int((user or {}).get("xp", 0) or 0),
            "achievements_count": int((user or {}).get("achievements_count", 0) or 0),
            "active_workspace": self._storage.active_account_id or "local",
            "storage_bucket": str(cfg.get("storage_bucket") or "aegis-cloud"),
            "capabilities": caps,
            "last_sync_at": last_sync_at,
            "has_local_guest_data": bool(guest_summary.get("has_data")),
            "local_guest_summary": guest_summary,
        }

    def _try_push_snapshot_after_adopt(self) -> bool:
        try:
            self.push_snapshot()
            return True
        except Exception as exc:
            if self._logger:
                self._logger.warning("Sincronización en nube post-rescate omitida/offline: %s", type(exc).__name__)
            return False

    def adopt_local_progress(self) -> dict[str, Any]:
        """Fusiona manualmente el progreso hecho sin sesión en la cuenta activa y dispara sync en la nube."""
        if not self._storage.active_account_id:
            raise CloudAuthError("CLOUD_NOT_AUTHENTICATED", "Debes iniciar sesión antes de recuperar tu progreso local.")
        result = self._storage.adopt_local_guest_progress_into_active_account()
        synced = False
        if result.get("migrated"):
            synced = self._try_push_snapshot_after_adopt()
        msg = (
            "Progreso local recuperado y fusionado en tu cuenta (con respaldo de seguridad previo)."
            if result.get("migrated")
            else "No se encontró progreso local pendiente de migrar."
        )
        return {"status": self.status(), "adopt_result": result, "synced": synced, "message": msg}

    def dismiss_local_progress_banner(self) -> dict[str, Any]:
        """Oculta permanentemente el aviso de rescate de progreso local invitado."""
        res = self._storage.dismiss_local_guest_progress_banner()
        return {
            "status": self.status(),
            "dismissed": bool(res.get("dismissed", True)),
            "message": "Aviso de progreso local ocultado. Puedes seguir usando tu cuenta normalmente.",
        }

    def login(self, email: str, password: str, *, keep_local_progress: bool = False) -> dict[str, Any]:
        self._invalidate_user_cache()
        was_guest = self._storage.active_account_id is None
        had_guest_data = was_guest and self._storage.has_meaningful_local_guest_progress()
        provider, _ = self._create_provider()
        try:
            raw_user = provider.login(str(email or "").strip(), str(password or ""))
        except ValueError as exc:
            raise CloudAuthError("CLOUD_LOGIN_FAILED", str(exc)) from exc
        except Exception as exc:
            raise CloudAuthError("CLOUD_LOGIN_ERROR", "No pudimos iniciar sesión en la nube en este momento.") from exc

        user = _sanitize_public_user(raw_user)
        if not user:
            raise CloudAuthError("CLOUD_LOGIN_FAILED", "La cuenta no devolvió una sesión válida.")

        self._set_user_cache(user)
        self._storage.switch_account_workspace(
            user["id"],
            clean_profile=True,
            profile_name=user.get("name"),
        )
        self._update_root_cloud_prefs(active_uid=user["id"])

        adopt_res: dict[str, Any] | None = None
        if keep_local_progress and had_guest_data:
            adopt_res = self._storage.adopt_local_guest_progress_into_active_account()
            if adopt_res.get("migrated"):
                self._try_push_snapshot_after_adopt()

        msg = (
            f"Sesión iniciada como {user['name']}. Tu progreso local fue conservado y vinculado a tu cuenta."
            if (adopt_res and adopt_res.get("migrated"))
            else f"Sesión iniciada como {user['name']}."
        )
        return {"status": self.status(), "adopt_result": adopt_res, "message": msg}

    def register(self, email: str, password: str, name: str, *, keep_local_progress: bool = False) -> dict[str, Any]:
        self._invalidate_user_cache()
        was_guest = self._storage.active_account_id is None
        had_guest_data = was_guest and self._storage.has_meaningful_local_guest_progress()
        provider, _ = self._create_provider()
        clean_name = str(name or "").strip()[:60] or "Operador"
        try:
            raw_user = provider.register(str(email or "").strip(), str(password or ""), clean_name)
        except ValueError as exc:
            raise CloudAuthError("CLOUD_REGISTER_FAILED", str(exc)) from exc
        except Exception as exc:
            raise CloudAuthError("CLOUD_REGISTER_ERROR", "No pudimos crear la cuenta en la nube en este momento.") from exc

        msg = str(getattr(provider, "message", "") or "").strip()
        user = _sanitize_public_user(raw_user)
        self._set_user_cache(user)
        adopt_res: dict[str, Any] | None = None
        if user:
            self._storage.switch_account_workspace(
                user["id"],
                clean_profile=True,
                profile_name=user.get("name") or clean_name,
            )
            self._update_root_cloud_prefs(active_uid=user["id"])
            if keep_local_progress and had_guest_data:
                adopt_res = self._storage.adopt_local_guest_progress_into_active_account()
                if adopt_res.get("migrated"):
                    self._try_push_snapshot_after_adopt()
            if not msg:
                msg = (
                    "Cuenta creada y progreso local conservado en tu perfil."
                    if (adopt_res and adopt_res.get("migrated"))
                    else "Cuenta creada. Perfil iniciado en Nivel 0, 0 XP y 0 logros."
                )
        elif not msg:
            msg = "Revisa tu correo para confirmar la cuenta antes de iniciar sesión."

        return {"status": self.status(), "adopt_result": adopt_res, "message": msg}

    def logout(self) -> dict[str, Any]:
        self._invalidate_user_cache()
        provider, _ = self._create_provider()
        try:
            provider.logout()
        except Exception:
            pass
        for fname in ("supabase_session.json", "session.json"):
            try:
                delete_secret(self.accounts_dir / fname)
            except Exception:
                pass
        if self._is_default_user_workspace():
            try:
                (self.accounts_dir / ".legacy_session_migrated").write_text(now_local_iso(), encoding="utf-8")
            except Exception:
                pass
        self._storage.switch_account_workspace(None)
        self._update_root_cloud_prefs(active_uid="")
        return {"status": self.status(), "message": "Sesión cerrada. Volviste al espacio local."}

    def recover_password(self, email: str) -> dict[str, Any]:
        provider, _ = self._create_provider()
        try:
            result = provider.recover_password(str(email or "").strip())
            msg = str((result or {}).get("message") or "Enviamos un código OTP de 6 dígitos a tu correo.")
            return {"sent": True, "otp_flow": True, "detail": result or {}, "message": msg}
        except ValueError as exc:
            raise CloudAuthError("CLOUD_RECOVER_FAILED", str(exc)) from exc
        except Exception as exc:
            raise CloudAuthError("CLOUD_RECOVER_ERROR", "No fue posible solicitar la recuperación de contraseña.") from exc

    def verify_recovery_otp(self, email: str, otp_code: str, new_password: str) -> dict[str, Any]:
        self._invalidate_user_cache()
        provider, _ = self._create_provider()
        verify_fn = getattr(provider, "verify_recovery_otp", None)
        if not callable(verify_fn):
            raise CloudAuthError("CLOUD_OTP_UNSUPPORTED", "La verificación por OTP requiere conexión a Supabase.")
        try:
            raw_user = verify_fn(str(email or "").strip(), str(otp_code or "").strip(), str(new_password or ""))
        except ValueError as exc:
            raise CloudAuthError("CLOUD_OTP_FAILED", str(exc)) from exc
        except Exception as exc:
            raise CloudAuthError("CLOUD_OTP_ERROR", "No pudimos validar el código OTP en este momento.") from exc

        user = _sanitize_public_user(raw_user)
        if not user:
            raise CloudAuthError("CLOUD_OTP_FAILED", "El código OTP no devolvió una sesión válida.")

        self._set_user_cache(user)
        self._storage.switch_account_workspace(
            user["id"],
            clean_profile=True,
            profile_name=user.get("name"),
        )
        self._update_root_cloud_prefs(active_uid=user["id"])
        return {"status": self.status(), "message": f"Clave actualizada y sesión iniciada como {user['name']}."}

    def get_strata_session_payload(self, *, fast_only: bool = False) -> dict[str, Any]:
        """Devuelve la sesión autenticada actual para inyectar en el QWebEngineView de Strata."""
        provider, cfg = self._create_provider()
        user = None
        if fast_only:
            if self._cached_user_ts > 0 and self._cached_user is not None:
                user = copy.deepcopy(self._cached_user)
            else:
                fast_fn = getattr(provider, "fast_local_user", None)
                if callable(fast_fn):
                    try:
                        user = _sanitize_public_user(fast_fn())
                    except Exception:
                        user = None
            supa_url = str(cfg.get("SUPABASE_URL") or cfg.get("url") or SUPABASE_URL)
        else:
            st = self.status()
            user = st.get("user")
            supa_url = str(st.get("supabase_url") or cfg.get("SUPABASE_URL") or SUPABASE_URL)
        token = ""
        if user:
            if fast_only:
                fast_tok_fn = getattr(provider, "raw_access_token_fast", None)
                if callable(fast_tok_fn):
                    try:
                        token = str(fast_tok_fn() or "")
                    except Exception:
                        token = ""
            if not token and not fast_only:
                raw_fn = getattr(provider, "raw_access_token", None)
                if callable(raw_fn):
                    try:
                        token = str(raw_fn() or "")
                    except Exception:
                        token = ""
            if not token and not fast_only:
                auth_fn = getattr(provider, "authenticated_session", None)
                if callable(auth_fn):
                    try:
                        sess = auth_fn()
                        if isinstance(sess, tuple) and len(sess) == 2:
                            token = str(sess[1] or "")
                        elif isinstance(sess, dict):
                            token = str(sess.get("token") or "")
                    except Exception:
                        token = ""
        return {
            "authenticated": bool(user),
            "user": user,
            "access_token": token if user else "",
            "plan_tier": (user or {}).get("plan_tier", "free"),
            "supabase_url": supa_url,
            "supabase_anon_key": str(cfg.get("SUPABASE_ANON_KEY") or SUPABASE_ANON_KEY),
        }

    def build_mobile_snapshot(self) -> dict[str, Any]:
        """Construye un snapshot móvil compacto v2 enfocado exclusivamente en Finanzas + Entretenimiento.

        Excluye intencionalmente Desarrollo Personal, Wiki/Códice, Strata Studio y Modo RPG
        para carga instantánea en celular y sincronización bidireccional segura.
        """
        state = self._storage.load_command_state()
        cfg = self._storage.load_config() if hasattr(self._storage, "load_config") else {}
        op = state.get("operator") if isinstance(state, dict) else {}
        tr = state.get("treasury") if isinstance(state.get("treasury"), dict) else {}
        regional = cfg.get("regional") if isinstance(cfg, dict) and isinstance(cfg.get("regional"), dict) else {}
        currency = str(regional.get("currency") or "ARS").upper()

        now_iso = now_local_iso()
        today_iso = now_iso[:10]
        cur_ym = today_iso[:7]
        try:
            year_i, month_i, day_i = (int(x) for x in today_iso.split("-"))
            import calendar as _cal
            days_in_month = _cal.monthrange(year_i, month_i)[1]
            remaining_days = max(1, days_in_month - day_i + 1)
        except Exception:
            year_i, month_i, day_i, remaining_days = 2026, 1, 1, 15

        # 1. Cuentas y movimientos recientes
        all_tx = [
            tx for tx in (tr.get("transactions") or [])
            if isinstance(tx, dict) and tx.get("deleted_at") is None
        ]
        sub_accounts_raw = [a for a in (tr.get("sub_accounts") or []) if isinstance(a, dict)]
        acc_balances: dict[str, int] = {
            str(a.get("id") or ""): int(a.get("initial_cents") or 0)
            for a in sub_accounts_raw
            if a.get("id")
        }
        acc_by_lower: dict[str, str] = {}
        first_acc_id = ""
        for a in sub_accounts_raw:
            aid = str(a.get("id") or "")
            if not aid:
                continue
            if not first_acc_id:
                first_acc_id = aid
            acc_by_lower[aid.lower()] = aid
            aname = str(a.get("name") or "").strip().lower()
            if aname:
                acc_by_lower[aname] = aid

        month_inc = 0
        month_exp = 0
        for tx in all_tx:
            kind = str(tx.get("kind") or "expense")
            amt = abs(int(tx.get("amount_cents") or 0))
            acc_id = str(tx.get("account_id") or "")
            if not acc_id:
                concept_raw = str(tx.get("concept") or "").strip()
                if concept_raw.startswith("[") and "]" in concept_raw:
                    tag = concept_raw[1:concept_raw.index("]")].strip().lower()
                    acc_id = acc_by_lower.get(tag, "")
                if not acc_id:
                    acc_id = first_acc_id
            target_id = str(tx.get("target_account_id") or "")
            if kind == "income":
                if acc_id in acc_balances:
                    acc_balances[acc_id] += amt
            elif kind == "expense":
                if acc_id in acc_balances:
                    acc_balances[acc_id] -= amt
            elif kind == "transfer":
                if acc_id in acc_balances:
                    acc_balances[acc_id] -= amt
                if target_id in acc_balances:
                    acc_balances[target_id] += amt
            if str(tx.get("date") or "").startswith(cur_ym):
                if kind == "income":
                    month_inc += amt
                elif kind == "expense":
                    month_exp += amt

        accounts_out: list[dict[str, Any]] = []
        net_balance_cents = 0
        for a in sub_accounts_raw[:30]:
            aid = str(a.get("id") or "")
            cur_c = acc_balances.get(aid, int(a.get("initial_cents") or 0))
            if not a.get("is_credit_card"):
                net_balance_cents += cur_c
            accounts_out.append({
                "id": aid,
                "name": str(a.get("name") or "Cuenta"),
                "icon": str(a.get("icon") or "wallet"),
                "color": str(a.get("color") or "#38BDF8"),
                "current_cents": cur_c,
                "is_credit_card": bool(a.get("is_credit_card")),
            })
        if not accounts_out:
            # Fallback saldo global cuando no hay sub_accounts (incluyendo opening_balance_cents)
            net_balance_cents = int(tr.get("opening_balance_cents") or 0) + sum(
                (abs(int(t.get("amount_cents") or 0)) if t.get("kind") == "income" else -abs(int(t.get("amount_cents") or 0)))
                for t in all_tx
                if t.get("kind") in ("income", "expense")
            )

        # 2. Obligaciones pendientes en ventana de confirmación de 7 días (o vencidas recientes)
        obligations_raw = [o for o in (tr.get("obligations") or []) if isinstance(o, dict) and not o.get("deleted_at")]
        obligations_7d: list[dict[str, Any]] = []
        pending_obligations_cents = 0
        today_ord = None
        try:
            from datetime import date as _date
            today_ord = _date(year_i, month_i, day_i)
        except Exception:
            today_ord = None

        for ob in obligations_raw:
            term_ym = str(ob.get("terminated_after_ym") or "").strip()[:7]
            if term_ym and cur_ym > term_ym:
                continue
            skipped_ms = ob.get("skipped_months") if isinstance(ob.get("skipped_months"), list) else []
            if cur_ym in skipped_ms:
                continue
            status = str(ob.get("status") or "pending")
            paid_ym = str(ob.get("paid_ym") or "")
            is_paid = (status == "paid" and (not paid_ym or paid_ym == cur_ym))
            amt_c = abs(int(ob.get("amount_cents") or 0))
            if not is_paid:
                pending_obligations_cents += amt_c
            raw_due_date = str(ob.get("due_date") or "").strip()[:10]
            due_iso = ""
            if not is_paid and today_ord is not None and len(raw_due_date) == 10:
                try:
                    rdy, rdm, rdd = (int(x) for x in raw_due_date.split("-"))
                    raw_delta = (_date(rdy, rdm, rdd) - today_ord).days
                    if -31 <= raw_delta < 0:
                        due_iso = raw_due_date
                except Exception:
                    due_iso = ""
            if not due_iso:
                try:
                    due_iso = resolve_obligation_due_date_for_ym(ob, cur_ym)
                except Exception:
                    due_day_fb = max(1, min(28, int(ob.get("due_day") or 1)))
                    due_iso = f"{cur_ym}-{due_day_fb:02d}"
            try:
                due_day = int(due_iso.split("-")[2])
            except Exception:
                due_day = max(1, min(31, int(ob.get("due_day") or 1)))
            days_left = 0
            if today_ord is not None:
                try:
                    dy, dm, dd = (int(x) for x in due_iso.split("-"))
                    days_left = (_date(dy, dm, dd) - today_ord).days
                except Exception:
                    days_left = due_day - day_i
            grace_days = 3
            try:
                raw_gd = ob.get("grace_days")
                if raw_gd is not None and not isinstance(raw_gd, bool):
                    grace_days = max(0, min(30, int(raw_gd)))
            except (TypeError, ValueError):
                grace_days = 3
            in_grace = (not is_paid) and (days_left < 0) and (abs(days_left) <= grace_days)
            if not is_paid and (-max(7, grace_days) <= days_left <= 10):
                obligations_7d.append({
                    "id": str(ob.get("id") or ""),
                    "name": str(ob.get("name") or "Obligación"),
                    "category": str(ob.get("category") or "service"),
                    "amount_cents": amt_c,
                    "due_day": due_day,
                    "due_date": due_iso,
                    "days_left": days_left,
                    "grace_days": grace_days,
                    "in_grace_period": in_grace,
                    "account_id": ob.get("account_id"),
                    "status": "pending",
                })
        obligations_7d.sort(key=lambda x: x["days_left"])

        # Cupo Diario Seguro = (liquidez disponible - obligaciones pendientes del mes) / días restantes
        safe_pool = max(0, net_balance_cents - pending_obligations_cents)
        safe_daily_allowance_cents = int(safe_pool // remaining_days)

        recent_tx_sorted = sorted(
            all_tx,
            key=lambda x: (str(x.get("date") or ""), str(x.get("created_at") or "")),
            reverse=True,
        )[:40]
        recent_tx_out = [
            {
                "id": str(tx.get("id") or ""),
                "kind": str(tx.get("kind") or "expense"),
                "amount_cents": abs(int(tx.get("amount_cents") or 0)),
                "category": str(tx.get("category") or "otros"),
                "concept": str(tx.get("concept") or tx.get("category") or "Movimiento"),
                "date": str(tx.get("date") or today_iso)[:10],
                "account_id": tx.get("account_id"),
                "updated_at": str(tx.get("updated_at") or tx.get("created_at") or now_iso),
            }
            for tx in recent_tx_sorted
        ]

        # 3. Vaquita (shared_debts)
        vaquita_out: list[dict[str, Any]] = []
        for d in (tr.get("shared_debts") or []):
            if not isinstance(d, dict) or d.get("deleted_at") is not None:
                continue
            vaquita_out.append({
                "id": str(d.get("id") or ""),
                "person": str(d.get("person") or d.get("person_name") or d.get("name") or "Contacto"),
                "contact_id": d.get("contact_id"),
                "direction": str(d.get("direction") or "owed_to_me"),
                "amount_cents": abs(int(d.get("amount_cents") or 0)),
                "paid_cents": abs(int(d.get("paid_cents") or 0)),
                "note": str(d.get("concept") or d.get("note") or ""),
                "status": str(d.get("status") or ("settled" if d.get("settled") else "pending")),
                "updated_at": str(d.get("updated_at") or d.get("created_at") or now_iso),
            })

        # 4. Lista de Compras + Stock / Despensa
        sinv = tr.get("stock_inventory") if isinstance(tr.get("stock_inventory"), dict) else {}
        stock_items_raw = [it for it in (sinv.get("items") or []) if isinstance(it, dict)]
        manual_shop_raw = [it for it in (sinv.get("shopping_manual_items") or []) if isinstance(it, dict)]

        shopping_list: list[dict[str, Any]] = []
        # Consumibles en alerta de reposición (remaining_qty <= min_threshold)
        for it in stock_items_raw:
            if it.get("status", "active") != "active":
                continue
            if it.get("kind", "consumable") != "consumable":
                continue
            rem = float(it.get("remaining_qty") or 0)
            thr = float(it.get("min_threshold") or 0)
            if thr > 0 and rem <= thr:
                est_c = int(round(float(it.get("replacement_unit_cost") or it.get("total_cost") or 0) * 100))
                shopping_list.append({
                    "id": f"stock:{it.get('id')}",
                    "stock_item_id": str(it.get("id") or ""),
                    "name": str(it.get("name") or "Producto"),
                    "category": str(it.get("category") or "Alimentos"),
                    "qty": max(1, round(max(1.0, thr - rem + 1.0))),
                    "unit": str(it.get("unit_label") or "u"),
                    "est_cents": max(0, est_c),
                    "actual_cents": max(0, est_c),
                    "checked": False,
                    "source": "stock",
                })
        # Ítems manuales de lista de compras
        for m in manual_shop_raw:
            est_c = int(round(float(m.get("est_price") or 0) * 100))
            shopping_list.append({
                "id": str(m.get("id") or f"shop_{uuid.uuid4().hex[:8]}"),
                "stock_item_id": None,
                "name": str(m.get("name") or "Ítem"),
                "category": "Supermercado",
                "qty": float(m.get("qty") or 1),
                "unit": "u",
                "est_cents": max(0, est_c),
                "actual_cents": max(0, est_c),
                "checked": bool(m.get("checked")),
                "source": "manual",
            })

        pantry_compact = [
            {
                "id": str(it.get("id") or ""),
                "name": str(it.get("name") or ""),
                "category": str(it.get("category") or "Alimentos"),
                "remaining_qty": float(it.get("remaining_qty") or 0),
                "min_threshold": float(it.get("min_threshold") or 0),
                "unit": str(it.get("unit_label") or "u"),
                "unit_cost_cents": int(round(float(it.get("replacement_unit_cost") or it.get("total_cost") or 0) * 100)),
            }
            for it in stock_items_raw[:200]
            if it.get("status", "active") == "active" and it.get("kind", "consumable") == "consumable"
        ]

        # Categorías disponibles para gastos/ingresos rápidos
        categories_out = [
            {"id": str(c.get("id") or c.get("name") or ""), "name": str(c.get("name") or ""), "kind": str(c.get("kind") or "expense")}
            for c in (tr.get("custom_categories") or tr.get("categories") or [])
            if isinstance(c, dict) and c.get("name")
        ][:40]

        # 5. Contactos básicos + shared_platforms
        contacts_raw = state.get("contacts") if isinstance(state.get("contacts"), list) else (tr.get("contacts") or [])
        contacts_out = [
            {
                "id": str(c.get("id") or ""),
                "name": str(c.get("name") or ""),
                "alias": str(c.get("alias_or_cbu") or c.get("alias") or ""),
                "kind": str(c.get("kind") or "friend"),
            }
            for c in contacts_raw[:100]
            if isinstance(c, dict) and c.get("name") and c.get("deleted_at") is None
        ]
        shared_platforms_out = [
            {
                "id": str(p.get("id") or ""),
                "name": str(p.get("name") or ""),
                "monthly_cost_cents": abs(int(p.get("monthly_cost_cents") or 0)),
                "color": str(p.get("color") or "#6366F1"),
            }
            for p in (state.get("shared_platforms") or [])
            if isinstance(p, dict) and p.get("name")
        ]

        # 6. Entretenimiento (Catálogo Media + Juegos de Mesa + Ranking)
        mt = state.get("media_tracker") if isinstance(state.get("media_tracker"), dict) else {}
        media_items_raw = [m for m in (mt.get("items") or []) if isinstance(m, dict) and m.get("deleted_at") is None]
        media_out = [
            {
                "id": str(m.get("id") or ""),
                "title": str(m.get("title") or "Sin título"),
                "kind": str(m.get("kind") or "series"),
                "status": str(m.get("status") or "pending"),
                "episode": int(m.get("episode") or 0),
                "totalEpisodes": max(1, int(m.get("totalEpisodes") or 1)),
                "season": max(1, int(m.get("season") or 1)),
                "rating": float(m.get("rating") or 0),
                "favorite": bool(m.get("favorite")),
                "platform": str(m.get("platform") or ""),
                "watchedDate": str(m.get("watchedDate") or ""),
                "completedAt": str(m.get("completedAt") or ""),
                "updatedAt": str(m.get("updatedAt") or today_iso),
            }
            for m in media_items_raw[:400]
        ]

        bg = state.get("board_games") if isinstance(state.get("board_games"), dict) else {}
        bg_items_raw = [g for g in (bg.get("items") or []) if isinstance(g, dict) and g.get("deleted_at") is None]
        bg_matches_raw = [m for m in (bg.get("matches") or []) if isinstance(m, dict)]

        # Calcular ranking rápido por victorias
        win_counts: dict[str, dict[str, Any]] = {}
        for m in bg_matches_raw:
            for pl in (m.get("players") or []):
                if not isinstance(pl, dict):
                    continue
                pname = str(pl.get("name") or "").strip()
                if not pname:
                    continue
                entry = win_counts.setdefault(pname, {"name": pname, "wins": 0, "played": 0})
                entry["played"] += 1
                if pl.get("is_winner"):
                    entry["wins"] += 1
        ranking_out = sorted(win_counts.values(), key=lambda r: (-r["wins"], -r["played"], r["name"]))[:20]

        bg_items_out = [
            {
                "id": str(g.get("id") or ""),
                "name": str(g.get("name") or "Juego"),
                "min_players": int(g.get("min_players") or 2),
                "max_players": int(g.get("max_players") or 6),
                "duration_min": int(g.get("duration_min") or 30),
                "rating": float(g.get("rating") or 0),
                "rule_sets": g.get("rule_sets") if isinstance(g.get("rule_sets"), list) else [],
            }
            for g in bg_items_raw[:150]
        ]
        bg_matches_out = [
            {
                "id": str(m.get("id") or ""),
                "game_id": m.get("game_id"),
                "game_name": str(m.get("game_name") or "Partida"),
                "date": str(m.get("date") or today_iso)[:10],
                "mode": str(m.get("mode") or "points"),
                "players": m.get("players") or [],
                "notes": str(m.get("notes") or ""),
            }
            for m in sorted(bg_matches_raw, key=lambda x: str(x.get("date") or ""), reverse=True)[:40]
        ]

        return {
            "schema": "apex.mobile.v2",
            "schema_version": SCHEMA_VERSION,
            "generated_at": now_iso,
            "operator": {
                "name": str((op or {}).get("name") or "Operador"),
                "currency": currency,
            },
            "finance": {
                "currency": currency,
                "net_balance_cents": net_balance_cents,
                "monthly_income_cents": month_inc,
                "monthly_expense_cents": month_exp,
                "monthly_net_cents": month_inc - month_exp,
                "safe_daily_allowance_cents": safe_daily_allowance_cents,
                "remaining_days_in_month": remaining_days,
                "accounts": accounts_out,
                "accounts_count": len(accounts_out),
                "recent_transactions": recent_tx_out,
                "obligations_7d": obligations_7d,
                "vaquita_debts": vaquita_out,
                "shopping_list": shopping_list,
                "pantry_items": pantry_compact,
                "categories": categories_out,
            },
            "acked_op_ids": self._load_mobile_acked_op_ids(),
            "contacts": contacts_out,
            "shared_platforms": shared_platforms_out,
            "entertainment": {
                "media": media_out,
                "board_games": {
                    "items": bg_items_out,
                    "matches": bg_matches_out,
                    "ranking": ranking_out,
                },
            },
        }

    def build_mobile_readonly_snapshot(self) -> dict[str, Any]:
        """Alias retrocompatible de build_mobile_snapshot()."""
        return self.build_mobile_snapshot()

    def _mobile_acked_ops_path(self) -> Path:
        base_dir = self._storage.paths.base_dir if self._storage is not None else resolve_user_data_dir()
        return base_dir / ".mobile_acked_ops.json"

    def _load_mobile_acked_op_ids(self) -> list[str]:
        p = self._mobile_acked_ops_path()
        try:
            if p.is_file():
                data = json.loads(p.read_text(encoding="utf-8"))
                if isinstance(data, list):
                    return [str(x) for x in data[-500:] if x]
        except Exception:
            pass
        return []

    def _save_mobile_acked_op_ids(self, ids: list[str]) -> None:
        p = self._mobile_acked_ops_path()
        try:
            p.parent.mkdir(parents=True, exist_ok=True)
            dedup: list[str] = []
            seen: set[str] = set()
            for x in ids[-500:]:
                sx = str(x or "").strip()
                if sx and sx not in seen:
                    seen.add(sx)
                    dedup.append(sx)
            p.write_text(json.dumps(dedup, ensure_ascii=True), encoding="utf-8")
        except Exception:
            pass

    def apply_mobile_sync_queue(self, ops: list[dict[str, Any]]) -> dict[str, Any]:
        """Fusiona operaciones offline generadas en Apex Móvil hacia Apex Desktop de forma idempotente.

        Reglas de seguridad:
        - Deduplica por `op_id` persistido en `.mobile_acked_ops.json` + timestamp (`updated_at`).
        - Jamás borra ni pisa datos más nuevos del escritorio.
        - Valida cada operación antes de confirmar `CommandState` contra `validate_command_state()`.
        """
        if not isinstance(ops, list) or not ops:
            return {"applied": 0, "skipped": 0, "snapshot": self.build_mobile_snapshot()}

        state = self._storage.load_command_state()
        acked_list = self._load_mobile_acked_op_ids()
        acked_set = set(acked_list)
        tr = state.setdefault("treasury", {})
        tx_list = tr.setdefault("transactions", [])
        obligations = tr.setdefault("obligations", [])
        debts = tr.setdefault("shared_debts", [])
        sinv = tr.setdefault("stock_inventory", {})
        stock_items = sinv.setdefault("items", [])
        manual_shop = sinv.setdefault("shopping_manual_items", [])
        mt = state.setdefault("media_tracker", {"initialized": True, "items": []})
        if not isinstance(mt.get("items"), list):
            mt["items"] = []
        bg = state.setdefault("board_games", {"items": [], "matches": []})
        if not isinstance(bg.get("matches"), list):
            bg["matches"] = []

        device_id = str(state.get("device_id") or uuid.uuid4())
        try:
            uuid.UUID(device_id)
        except Exception:
            device_id = str(uuid.uuid4())

        now_iso = now_local_iso()
        today_iso = now_iso[:10]
        cur_ym = today_iso[:7]
        existing_tx_ids = {str(t.get("id")) for t in tx_list if isinstance(t, dict) and t.get("id")}
        existing_match_ids = {str(m.get("id")) for m in bg["matches"] if isinstance(m, dict) and m.get("id")}
        default_acc_id = None
        for a in (tr.get("sub_accounts") or []):
            if isinstance(a, dict) and a.get("id"):
                default_acc_id = str(a["id"])
                break

        def _valid_uuid(raw_id: Any) -> str:
            cand = str(raw_id or "").strip()
            try:
                return str(uuid.UUID(cand))
            except Exception:
                return str(uuid.uuid4())

        applied = 0
        skipped = 0

        for op in ops[:250]:
            if not isinstance(op, dict):
                skipped += 1
                continue
            op_id_raw = str(op.get("op_id") or "").strip()[:120]
            if op_id_raw and op_id_raw in acked_set:
                skipped += 1
                continue
            op_type = str(op.get("type") or "").strip()
            data = op.get("payload") if isinstance(op.get("payload"), dict) else {}
            op_ts = str(op.get("ts") or op.get("updated_at") or now_iso)

            if op_type == "finance.tx.add":
                tx_id = _valid_uuid(data.get("id") or op.get("op_id"))
                if tx_id in existing_tx_ids:
                    if op_id_raw:
                        acked_set.add(op_id_raw)
                        acked_list.append(op_id_raw)
                    skipped += 1
                    continue
                amt = abs(int(data.get("amount_cents") or 0))
                if amt <= 0 or amt > 999_999_999_999:
                    skipped += 1
                    continue
                kind = str(data.get("kind") or "expense")
                if kind not in ("income", "expense", "transfer"):
                    kind = "expense"
                cat = str(data.get("category") or ("Ingreso" if kind == "income" else "Otros")).strip()[:60] or "Otros"
                concept = str(data.get("concept") or data.get("note") or cat).strip()[:200] or cat
                dt_raw = str(data.get("date") or today_iso)[:10]
                dt_str = dt_raw if re.match(r"^\d{4}-\d{2}-\d{2}$", dt_raw) else today_iso
                acc_id = data.get("account_id") or default_acc_id
                tx_list.append({
                    "id": tx_id,
                    "kind": kind,
                    "amount_cents": amt,
                    "category": cat,
                    "concept": concept,
                    "date": dt_str,
                    "account_id": str(acc_id) if acc_id else None,
                    "created_at": op_ts,
                    "updated_at": op_ts,
                    "revision": 1,
                    "deleted_at": None,
                    "origin_device_id": device_id,
                })
                existing_tx_ids.add(tx_id)
                applied += 1

            elif op_type == "finance.obligation.confirm":
                ob_id = str(data.get("id") or "")
                target_ob = next((o for o in obligations if isinstance(o, dict) and str(o.get("id")) == ob_id), None)
                if not target_ob:
                    skipped += 1
                    continue
                if str(target_ob.get("paid_ym") or "") == cur_ym and target_ob.get("status") == "paid":
                    skipped += 1
                    continue
                amt = abs(int(data.get("amount_cents") or target_ob.get("amount_cents") or 0))
                target_ob["status"] = "paid"
                target_ob["paid_ym"] = cur_ym
                if amt > 0:
                    target_ob["amount_cents"] = amt
                    tx_id = _valid_uuid(data.get("tx_id") or op.get("op_id"))
                    if tx_id not in existing_tx_ids:
                        tx_list.append({
                            "id": tx_id,
                            "kind": "expense",
                            "amount_cents": amt,
                            "category": str(target_ob.get("category") or "Servicios")[:60],
                            "concept": str(target_ob.get("name") or "Obligación fija")[:200],
                            "date": str(data.get("date") or today_iso)[:10],
                            "account_id": str(data.get("account_id") or target_ob.get("account_id") or default_acc_id or "") or None,
                            "obligation_id": ob_id,
                            "created_at": op_ts,
                            "updated_at": op_ts,
                            "revision": 1,
                            "deleted_at": None,
                            "origin_device_id": device_id,
                        })
                        existing_tx_ids.add(tx_id)
                applied += 1

            elif op_type == "finance.obligation.reschedule":
                ob_id = str(data.get("id") or "")
                new_date = str(data.get("due_date") or "")[:10]
                target_ob = next((o for o in obligations if isinstance(o, dict) and str(o.get("id")) == ob_id), None)
                if not target_ob or len(new_date) != 10:
                    skipped += 1
                    continue
                target_ob["due_date"] = new_date
                try:
                    target_ob["due_day"] = max(1, min(31, int(new_date.split("-")[2])))
                except Exception:
                    pass
                applied += 1

            elif op_type == "finance.vaquita.settle":
                d_id = str(data.get("id") or "")
                target_d = next((d for d in debts if isinstance(d, dict) and str(d.get("id")) == d_id), None)
                if not target_d:
                    skipped += 1
                    continue
                target_d["status"] = "settled"
                if "settled" in target_d:
                    target_d["settled"] = True
                if "paid_cents" in target_d:
                    target_d["paid_cents"] = abs(int(target_d.get("amount_cents") or 0))
                if "updated_at" in target_d:
                    target_d["updated_at"] = op_ts
                applied += 1

            elif op_type == "shopping.confirm_purchase":
                bought = data.get("items") if isinstance(data.get("items"), list) else []
                total_cents = abs(int(data.get("total_cents") or 0))
                if not bought and total_cents <= 0:
                    skipped += 1
                    continue
                tx_id = _valid_uuid(data.get("tx_id") or op.get("op_id"))
                if total_cents > 0 and tx_id in existing_tx_ids:
                    if op_id_raw:
                        acked_set.add(op_id_raw)
                        acked_list.append(op_id_raw)
                    skipped += 1
                    continue
                bought_manual_ids: set[str] = set()
                for b in bought:
                    if not isinstance(b, dict):
                        continue
                    b_qty = max(0.01, float(b.get("qty") or 1))
                    b_cents = abs(int(b.get("actual_cents") or b.get("est_cents") or 0))
                    stock_id = str(b.get("stock_item_id") or "")
                    if stock_id:
                        st_item = next((x for x in stock_items if isinstance(x, dict) and str(x.get("id")) == stock_id), None)
                        if st_item is not None:
                            st_item["remaining_qty"] = round(float(st_item.get("remaining_qty") or 0) + b_qty, 2)
                            if b_cents > 0:
                                unit_price = round((b_cents / 100.0) / max(1.0, b_qty), 2)
                                st_item["replacement_unit_cost"] = unit_price
                                ph = st_item.setdefault("price_history", [])
                                if isinstance(ph, list):
                                    ph.append({
                                        "date": str(data.get("date") or today_iso)[:10],
                                        "unit_price": unit_price,
                                        "qty": b_qty,
                                    })
                                    if len(ph) > 240:
                                        del ph[:-240]
                    else:
                        mid = str(b.get("id") or "")
                        if mid:
                            bought_manual_ids.add(mid)
                if bought_manual_ids:
                    sinv["shopping_manual_items"] = [
                        m for m in manual_shop if isinstance(m, dict) and str(m.get("id") or "") not in bought_manual_ids
                    ]
                    manual_shop = sinv["shopping_manual_items"]
                if total_cents > 0 and tx_id not in existing_tx_ids:
                    names_preview = ", ".join(str(b.get("name") or "") for b in bought[:3] if isinstance(b, dict) and b.get("name"))
                    concept = f"Compra supermercado ({names_preview})" if names_preview else "Compra supermercado"
                    tx_date_s = str(data.get("date") or today_iso)[:10]
                    if not re.match(r"^\d{4}-\d{2}-\d{2}$", tx_date_s):
                        tx_date_s = today_iso
                    tx_list.append({
                        "id": tx_id,
                        "kind": "expense",
                        "amount_cents": min(total_cents, 999_999_999_999),
                        "category": "Supermercado",
                        "concept": concept[:200],
                        "date": tx_date_s,
                        "account_id": str(data.get("account_id") or default_acc_id or "") or None,
                        "created_at": op_ts,
                        "updated_at": op_ts,
                        "revision": 1,
                        "deleted_at": None,
                        "origin_device_id": device_id,
                    })
                    existing_tx_ids.add(tx_id)
                if op_id_raw:
                    acked_set.add(op_id_raw)
                    acked_list.append(op_id_raw)
                applied += 1

            elif op_type == "shopping.item.add":
                name = str(data.get("name") or "").strip()[:120]
                if not name:
                    skipped += 1
                    continue
                item_id = str(data.get("id") or f"shop_{uuid.uuid4().hex[:8]}")[:64]
                if not any(isinstance(m, dict) and str(m.get("id")) == item_id for m in manual_shop):
                    manual_shop.append({
                        "id": item_id,
                        "name": name,
                        "qty": max(0.01, float(data.get("qty") or 1)),
                        "est_price": max(0.0, float(data.get("est_cents") or 0) / 100.0),
                        "checked": bool(data.get("checked")),
                    })
                    applied += 1
                else:
                    skipped += 1

            elif op_type == "entertainment.media.update":
                m_id = str(data.get("id") or "")
                target_m = next((m for m in mt["items"] if isinstance(m, dict) and str(m.get("id")) == m_id), None)
                if not target_m:
                    skipped += 1
                    continue
                cur_upd = str(target_m.get("updatedAt") or "")
                incoming_upd = str(data.get("updatedAt") or op_ts)
                # Merge seguro por timestamp (si desktop es estrictamente más nuevo por ISO completo, no pisar)
                if len(cur_upd) >= 19 and len(incoming_upd) >= 19 and cur_upd > incoming_upd:
                    skipped += 1
                    continue
                if "episode" in data:
                    target_m["episode"] = max(0, int(data["episode"] or 0))
                if "status" in data and str(data["status"]) in ("watching", "completed", "pending", "dropped", "paused"):
                    target_m["status"] = str(data["status"])
                if "favorite" in data:
                    target_m["favorite"] = bool(data["favorite"])
                if "watchedDate" in data:
                    target_m["watchedDate"] = str(data["watchedDate"] or "")[:10]
                if "completedAt" in data and data["completedAt"]:
                    target_m["completedAt"] = str(data["completedAt"])[:10]
                target_m["updatedAt"] = incoming_upd[:19] if len(incoming_upd) >= 19 else today_iso
                # Registrar consumo para estadísticas de plataformas de forma idempotente
                if data.get("delta_ep") and int(data.get("delta_ep") or 0) > 0:
                    clog = mt.setdefault("consumption_log", [])
                    if isinstance(clog, list):
                        det_id = f"mob_{hashlib.sha256((op_id_raw or f'{m_id}:{incoming_upd}').encode('utf-8')).hexdigest()[:14]}"
                        if not any(isinstance(ce, dict) and ce.get("id") == det_id for ce in clog):
                            clog.append({
                                "id": det_id,
                                "media_id": m_id,
                                "title": str(target_m.get("title") or "")[:160],
                                "platform_name": str(target_m.get("platform") or "")[:100] or None,
                                "date": str(data.get("watchedDate") or today_iso)[:10],
                                "amount": int(data.get("delta_ep") or 1),
                                "unit": "ep",
                            })
                            if len(clog) > 4000:
                                del clog[:-4000]
                if op_id_raw:
                    acked_set.add(op_id_raw)
                    acked_list.append(op_id_raw)
                applied += 1

            elif op_type == "boardgames.match.add":
                match_id = str(data.get("id") or f"bgm_{uuid.uuid4().hex[:10]}")[:64]
                if match_id in existing_match_ids:
                    skipped += 1
                    continue
                raw_players = data.get("players") if isinstance(data.get("players"), list) else []
                clean_players = []
                for pl in raw_players[:30]:
                    if not isinstance(pl, dict):
                        continue
                    pname = str(pl.get("name") or "").strip()[:80]
                    if not pname:
                        continue
                    clean_players.append({
                        "contact_id": str(pl["contact_id"])[:64] if pl.get("contact_id") else None,
                        "name": pname,
                        "score": float(pl["score"]) if pl.get("score") is not None else None,
                        "is_winner": bool(pl.get("is_winner")),
                    })
                if not clean_players:
                    skipped += 1
                    continue
                mode = str(data.get("mode") or "points")
                if mode not in ("manual", "points", "truco", "generala"):
                    mode = "points"
                bg["matches"].append({
                    "id": match_id,
                    "game_id": str(data["game_id"])[:64] if data.get("game_id") else None,
                    "game_name": str(data.get("game_name") or mode.title()).strip()[:120] or "Partida",
                    "date": str(data.get("date") or today_iso)[:10],
                    "mode": mode,
                    "win_condition": "lowest" if data.get("win_condition") == "lowest" else "highest",
                    "players": clean_players,
                    "notes": str(data.get("notes") or "")[:600],
                    "duration_min": int(data["duration_min"]) if data.get("duration_min") is not None else None,
                    "created_at": op_ts,
                })
                existing_match_ids.add(match_id)
                applied += 1
            else:
                skipped += 1

        if applied > 0:
            validate_command_state(state)
            self._storage.save_command_state(state)
            self._save_mobile_acked_op_ids(acked_list)

        return {
            "applied": applied,
            "skipped": skipped,
            "acked_op_ids": acked_list[-500:],
            "snapshot": self.build_mobile_snapshot(),
            "command_state": state,
        }

    def _storage_request(
        self,
        session: dict[str, str],
        object_path: str,
        *,
        method: str = "GET",
        body: bytes | None = None,
        bucket_override: str | None = None,
        upsert: bool = True,
    ) -> bytes:
        base_url = str(session.get("url") or "").rstrip("/")
        bucket = urllib.parse.quote(str(bucket_override or session.get("bucket") or "aegis-cloud"), safe="")
        encoded_obj = "/".join(urllib.parse.quote(seg, safe="") for seg in object_path.strip("/").split("/") if seg)
        endpoint = f"{base_url}/storage/v1/object/{bucket}/{encoded_obj}"

        headers = {
            "apikey": session["key"],
            "Authorization": f"Bearer {session['token']}",
        }
        if upsert:
            headers["x-upsert"] = "true"
        if body is not None:
            if len(body) > MAX_CLOUD_SNAPSHOT_BYTES:
                raise CloudAuthError("CLOUD_TOO_LARGE", "La copia en la nube supera el límite permitido de 25 MB.")
            headers["Content-Type"] = "application/json"

        req = urllib.request.Request(url=endpoint, data=body, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=20) as resp:
                data = resp.read(MAX_CLOUD_SNAPSHOT_BYTES + 1)
                if len(data) > MAX_CLOUD_SNAPSHOT_BYTES:
                    raise CloudAuthError("CLOUD_TOO_LARGE", "La copia descargada excede los 25 MB.")
                return data
        except urllib.error.HTTPError as exc:
            err = CloudAuthError("CLOUD_STORAGE_HTTP", f"Error de almacenamiento en la nube ({exc.code}).")
            setattr(err, "http_status", exc.code)
            raise err from exc
        except urllib.error.URLError as exc:
            raise CloudAuthError("CLOUD_OFFLINE", "No hay conexión disponible con Supabase.") from exc

    def _storage_list_objects(
        self,
        session: dict[str, str],
        bucket_name: str,
        prefix: str,
    ) -> list[dict[str, Any]]:
        base_url = str(session.get("url") or session.get("supabase_url") or "").rstrip("/")
        api_key = str(session.get("key") or session.get("anon_key") or "").strip()
        bearer = str(session.get("token") or session.get("access_token") or "").strip()
        if not base_url or not api_key or not bearer:
            return []
        bucket = urllib.parse.quote(str(bucket_name or "strata-projects"), safe="")
        endpoint = f"{base_url}/storage/v1/object/list/{bucket}"
        raw_body = json.dumps(
            {"prefix": prefix, "limit": 25, "sortBy": {"column": "created_at", "order": "desc"}},
            ensure_ascii=False,
        ).encode("utf-8")
        headers = {
            "apikey": api_key,
            "Authorization": f"Bearer {bearer}",
            "Content-Type": "application/json",
        }
        req = urllib.request.Request(endpoint, data=raw_body, headers=headers, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=15) as resp:
                raw = resp.read(512 * 1024)
                parsed = json.loads(raw.decode("utf-8")) if raw else []
                return parsed if isinstance(parsed, list) else []
        except Exception:
            return []

    def _snapshot_table_request(
        self,
        session: dict[str, str],
        endpoint: str,
        *,
        method: str = "GET",
        body: Any = None,
        prefer: str | None = None,
    ) -> Any:
        url = f"{str(session.get('url') or '').rstrip('/')}/rest/v1{endpoint}"
        raw_body = json.dumps(body, ensure_ascii=False).encode("utf-8") if body is not None else None
        if raw_body is not None and len(raw_body) > MAX_CLOUD_SNAPSHOT_BYTES:
            raise CloudAuthError("CLOUD_TOO_LARGE", "La copia en la nube supera el límite permitido de 25 MB.")
        headers = {
            "apikey": session["key"],
            "Authorization": f"Bearer {session['token']}",
            "Content-Type": "application/json",
        }
        if prefer:
            headers["Prefer"] = prefer
        req = urllib.request.Request(url, data=raw_body, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=20) as resp:
                raw = resp.read(MAX_CLOUD_SNAPSHOT_BYTES + 1)
                if len(raw) > MAX_CLOUD_SNAPSHOT_BYTES:
                    raise CloudAuthError("CLOUD_TOO_LARGE", "La copia descargada excede los 25 MB.")
                return json.loads(raw.decode("utf-8")) if raw else {}
        except urllib.error.HTTPError as exc:
            err = CloudAuthError("CLOUD_SNAPSHOT_HTTP", f"Error en respaldo Supabase ({exc.code}).")
            setattr(err, "http_status", exc.code)
            raise err from exc
        except urllib.error.URLError as exc:
            raise CloudAuthError("CLOUD_OFFLINE", "No hay conexión disponible con Supabase.") from exc

    def _storage_upload_with_fallback(self, session: dict[str, str], object_path: str, raw_bytes: bytes) -> bool:
        """Sube un objeto JSON intentando primero upsert en aegis-cloud/strata-projects y luego INSERT versionado sin upsert."""
        buckets: list[str] = []
        for b in (session.get("bucket"), "aegis-cloud", "strata-projects"):
            clean = str(b or "").strip()
            if clean and clean not in buckets:
                buckets.append(clean)
        for bkt in buckets:
            for method in ("POST", "PUT"):
                try:
                    self._storage_request(session, object_path, method=method, body=raw_bytes, bucket_override=bkt, upsert=True)
                    return True
                except CloudAuthError as exc:
                    if getattr(exc, "http_status", 0) in (400, 403, 404, 409):
                        continue
                    raise
        # Si sólo existe política INSERT (ej. strata-projects sin UPDATE policy), insertar sin x-upsert
        parts = [p for p in object_path.strip("/").split("/") if p]
        uid_seg = parts[0] if parts else str(session.get("user_id") or "")
        file_name = parts[-1] if parts else "snapshot.json"
        versioned_path = f"{uid_seg}/snapshots/{int(time.time() * 1000)}_{uuid.uuid4().hex[:6]}_{file_name}"
        for bkt in buckets:
            for candidate_path in (object_path, versioned_path):
                try:
                    self._storage_request(
                        session,
                        candidate_path,
                        method="POST",
                        body=raw_bytes,
                        bucket_override=bkt,
                        upsert=False,
                    )
                    return True
                except CloudAuthError as exc:
                    if getattr(exc, "http_status", 0) in (400, 403, 404, 409):
                        continue
                    raise
        return False

    def _storage_clear_all_buckets(self, session: dict[str, str], object_path: str, raw_bytes: bytes) -> None:
        buckets: list[str] = []
        for b in (session.get("bucket"), "aegis-cloud", "strata-projects"):
            clean = str(b or "").strip()
            if clean and clean not in buckets:
                buckets.append(clean)
        for bkt in buckets:
            for method in ("POST", "PUT"):
                try:
                    self._storage_request(session, object_path, method=method, body=raw_bytes, bucket_override=bkt, upsert=True)
                    break
                except CloudAuthError as exc:
                    if getattr(exc, "http_status", 0) in (400, 403, 404, 409):
                        continue
                    raise

    def _storage_download_with_fallback(self, session: dict[str, str], object_path: str) -> bytes | None:
        """Descarga un objeto JSON de Storage probando los buckets configurados sin lanzar 404."""
        buckets: list[str] = []
        for b in (session.get("bucket"), "aegis-cloud", "strata-projects"):
            clean = str(b or "").strip()
            if clean and clean not in buckets:
                buckets.append(clean)
        for bkt in buckets:
            try:
                return self._storage_request(session, object_path, method="GET", bucket_override=bkt, upsert=False)
            except CloudAuthError:
                continue
        return None

    def _require_storage_session(self, *, fast: bool = True) -> dict[str, str]:
        provider, cfg = self._create_provider()
        fast_auth_fn = getattr(provider, "fast_authenticated_session", None)
        auth_fn = fast_auth_fn if (fast and callable(fast_auth_fn)) else getattr(provider, "authenticated_session", None)
        if not callable(auth_fn):
            raise CloudAuthError("CLOUD_UNSUPPORTED", "La sincronización en nube requiere sesión remota en Supabase.")
        try:
            sess = auth_fn()
        except CloudAuthError:
            raise
        except Exception as exc:
            raise CloudAuthError("CLOUD_AUTH_REQUIRED", str(exc) or "Inicia sesión en la nube para sincronizar tus datos.") from exc
        if isinstance(sess, tuple) and len(sess) == 2:
            user_obj, token_str = sess
            user_id = str((user_obj or {}).get("id") or "").strip() if isinstance(user_obj, dict) else ""
            token = str(token_str or "").strip()
            base_url = str(cfg.get("SUPABASE_URL") or cfg.get("url") or getattr(provider, "url", "")).rstrip("/").removesuffix("/auth/v1")
            anon_key = str(cfg.get("SUPABASE_ANON_KEY") or cfg.get("public_key") or getattr(provider, "key", "")).strip()
        elif isinstance(sess, dict):
            user_id = str(sess.get("user_id") or "").strip()
            token = str(sess.get("token") or "").strip()
            base_url = str(sess.get("url") or cfg.get("SUPABASE_URL") or cfg.get("url") or "").rstrip("/").removesuffix("/auth/v1")
            anon_key = str(sess.get("key") or cfg.get("SUPABASE_ANON_KEY") or cfg.get("public_key") or "").strip()
        else:
            user_id = ""
            token = ""
            base_url = ""
            anon_key = ""
        if not token or not user_id:
            raise CloudAuthError("CLOUD_AUTH_REQUIRED", "Inicia sesión en la nube para sincronizar tus datos.")
        return {
            "url": base_url,
            "key": anon_key,
            "token": token,
            "user_id": user_id,
            "bucket": str(cfg.get("storage_bucket") or "aegis-cloud"),
        }

    @staticmethod
    def _validate_uuid_v4(raw_id: str) -> str:
        try:
            uid = uuid.UUID(str(raw_id or "").strip())
        except (ValueError, AttributeError, TypeError) as exc:
            raise CloudAuthError("INVALID_SHARE_UUID", "El identificador debe ser un UUIDv4 válido.") from exc
        if uid.version != 4:
            raise CloudAuthError("INVALID_SHARE_UUID", "El identificador debe corresponder a un UUIDv4.")
        return str(uid)

    def _rest_request(
        self,
        base_url: str,
        anon_key: str,
        token: str,
        endpoint: str,
        *,
        method: str = "GET",
        body: Any = None,
        prefer: str | None = None,
    ) -> Any:
        url = f"{base_url.rstrip('/')}/rest/v1{endpoint}"
        raw_body = json.dumps(body, ensure_ascii=False).encode("utf-8") if body is not None else None
        if raw_body is not None and len(raw_body) > MAX_SHARED_STRATA_DOC_BYTES:
            raise CloudAuthError("SHARED_DOC_TOO_LARGE", "El documento compartido supera el límite de 2 MB para lectura gratuita.")
        headers = {
            "apikey": anon_key,
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
        }
        if prefer:
            headers["Prefer"] = prefer
        req = urllib.request.Request(url, data=raw_body, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=20) as resp:
                raw = resp.read(MAX_SHARED_STRATA_DOC_BYTES + 1)
                if len(raw) > MAX_SHARED_STRATA_DOC_BYTES:
                    raise CloudAuthError("SHARED_DOC_TOO_LARGE", "La respuesta del documento compartido supera el límite de 2 MB.")
                return json.loads(raw.decode("utf-8")) if raw else {}
        except urllib.error.HTTPError as exc:
            err_msg = ""
            try:
                err_obj = json.loads(exc.read(4096).decode("utf-8"))
                if isinstance(err_obj, dict):
                    err_msg = str(
                        err_obj.get("message")
                        or err_obj.get("details")
                        or err_obj.get("hint")
                        or err_obj.get("error_description")
                        or err_obj.get("error")
                        or ""
                    ).strip()
            except Exception:
                err_msg = ""
            if err_msg and any(tag in err_msg for tag in ("Límite del plan gratuito", "UUIDv4", "shared_strata_docs")):
                out_err = CloudAuthError("SHARED_DOC_REJECTED", err_msg)
                setattr(out_err, "http_status", exc.code)
                raise out_err from exc
            if exc.code in (401, 403):
                out_err = CloudAuthError("CLOUD_AUTH_REQUIRED", err_msg or "No tienes permisos para esta operación en Supabase.")
                setattr(out_err, "http_status", exc.code)
                raise out_err from exc
            out_err = CloudAuthError("SHARED_DOC_HTTP", err_msg or f"Error del servicio Supabase ({exc.code}).")
            setattr(out_err, "http_status", exc.code)
            raise out_err from exc
        except urllib.error.URLError as exc:
            raise CloudAuthError("CLOUD_OFFLINE", "No hay conexión disponible con Supabase.") from exc

    def share_strata_doc_readonly(
        self,
        doc_payload: dict[str, Any],
        *,
        title: str = "",
        max_views: int = 25,
        expires_hours: int = 168,
    ) -> dict[str, Any]:
        """Publica un snapshot de documento .strata en modo solo lectura con identificador UUIDv4."""
        if not isinstance(doc_payload, dict) or not doc_payload:
            raise CloudAuthError("SHARED_DOC_INVALID", "Envía un documento Strata válido para compartir en modo lectura.")
        sess = self._require_storage_session()
        doc_id = str(uuid.uuid4())
        doc_node = doc_payload.get("document") if isinstance(doc_payload.get("document"), dict) else {}
        clean_title = str(title or doc_node.get("title") or doc_payload.get("title") or "Documento Strata").strip()[:200]
        if not clean_title:
            clean_title = "Documento Strata"

        word_count = 0
        if isinstance(doc_payload.get("word_count"), int):
            word_count = max(0, int(doc_payload["word_count"]))
        elif isinstance(doc_payload.get("plain_text"), str):
            word_count = len(doc_payload["plain_text"].split())
        elif isinstance(doc_node.get("sheets"), list):
            chunks: list[str] = []
            for sheet in doc_node["sheets"]:
                if not isinstance(sheet, dict):
                    continue
                for page_html in (sheet.get("pages") or []):
                    plain = html.unescape(re.sub(r"<[^>]+>", " ", str(page_html or "")))
                    chunks.append(plain)
            word_count = len(" ".join(chunks).split())

        views_cap = max(1, min(25, int(max_views or 25)))
        ttl_hours = max(1, min(24 * 30, int(expires_hours or 168)))
        expires_at = (datetime.now(timezone.utc) + timedelta(hours=ttl_hours)).isoformat()

        rows = self._rest_request(
            sess["url"],
            sess["key"],
            sess["token"],
            "/shared_strata_docs",
            method="POST",
            body={
                "id": doc_id,
                "owner_id": sess["user_id"],
                "title": clean_title,
                "access_mode": "read_only",
                "doc_payload": doc_payload,
                "word_count": word_count,
                "max_views": views_cap,
                "expires_at": expires_at,
            },
            prefer="return=representation",
        )
        row = rows[0] if isinstance(rows, list) and rows else (rows if isinstance(rows, dict) else {})
        resolved_id = str(row.get("id") or doc_id)
        return {
            "id": resolved_id,
            "uuid": resolved_id,
            "title": str(row.get("title") or clean_title),
            "access_mode": "read_only",
            "plan_tier": str(row.get("plan_tier") or "free"),
            "word_count": int(row.get("word_count") or word_count),
            "max_views": int(row.get("max_views") or views_cap),
            "views_count": int(row.get("views_count") or 0),
            "expires_at": str(row.get("expires_at") or expires_at),
            "created_at": str(row.get("created_at") or ""),
        }

    def get_shared_strata_doc_readonly(self, doc_id: str) -> dict[str, Any]:
        """Obtiene un documento .strata compartido por UUIDv4 estrictamente en modo lectura."""
        clean_id = self._validate_uuid_v4(doc_id)
        cfg = load_cloud_config()
        base_url = str(cfg.get("SUPABASE_URL") or cfg.get("url") or "").strip()
        anon_key = str(cfg.get("SUPABASE_ANON_KEY") or cfg.get("public_key") or "").strip()
        if not base_url or not anon_key:
            raise CloudAuthError("CLOUD_CONFIG_INVALID", "No hay configuración de Supabase disponible.")
        token = anon_key
        try:
            sess = self._require_storage_session()
            base_url = sess["url"] or base_url
            anon_key = sess["key"] or anon_key
            token = sess["token"]
        except CloudAuthError:
            pass
        rows = self._rest_request(
            base_url,
            anon_key,
            token,
            "/shared_strata_docs?" + urllib.parse.urlencode({
                "id": f"eq.{clean_id}",
                "select": "id,title,access_mode,plan_tier,doc_payload,word_count,max_views,views_count,expires_at,created_at",
            }),
            method="GET",
        )
        if not isinstance(rows, list) or not rows:
            raise CloudAuthError("SHARED_DOC_NOT_FOUND", "No se encontró el documento compartido o expiró su enlace.")
        row_out = rows[0]
        if isinstance(row_out, dict) and isinstance(row_out.get("doc_payload"), dict):
            try:
                from apps.strata.core.security import sanitize_project as _sanitize_strata_proj
                row_out["doc_payload"] = _sanitize_strata_proj(row_out["doc_payload"])
            except Exception:
                pass
        return {"document": row_out, "read_only": True}

    def list_shared_strata_docs(self) -> list[dict[str, Any]]:
        """Lista los documentos .strata propios o compartidos con el usuario conectado."""
        sess = self._require_storage_session()
        uid = sess["user_id"]
        rows = self._rest_request(
            sess["url"],
            sess["key"],
            sess["token"],
            "/shared_strata_docs?" + urllib.parse.urlencode({
                "or": f"(owner_id.eq.{uid},collaborator_ids.cs.{{{uid}}})",
                "select": "id,owner_id,title,access_mode,plan_tier,word_count,max_views,views_count,collaborator_ids,collaborator_roles,revision,last_editor_id,last_editor_name,expires_at,created_at,updated_at",
                "order": "updated_at.desc",
                "limit": "30",
            }),
            method="GET",
        )
        return list(rows) if isinstance(rows, list) else []

    def delete_shared_strata_doc(self, doc_id: str) -> dict[str, Any]:
        """Revoca y elimina un enlace compartido propio por UUIDv4."""
        clean_id = self._validate_uuid_v4(doc_id)
        sess = self._require_storage_session()
        self._rest_request(
            sess["url"],
            sess["key"],
            sess["token"],
            "/shared_strata_docs?" + urllib.parse.urlencode({
                "id": f"eq.{clean_id}",
                "owner_id": f"eq.{sess['user_id']}",
            }),
            method="DELETE",
        )
        return {"deleted": True, "id": clean_id}

    def _friend_code_for_uid(self, uid: str) -> str:
        digest = hashlib.sha256(str(uid or "local").encode("utf-8")).hexdigest()[:4].upper()
        return f"#APEX-{digest}"

    def _friends_local_path(self) -> Path:
        return self._storage.paths.base_dir / "friends_state.json"

    def _load_friends_fallback_state(self, sess: dict[str, str]) -> dict[str, Any]:
        uid = str(sess.get("user_id") or "").strip()
        default_code = self._friend_code_for_uid(uid)
        state: dict[str, Any] = {
            "my_code": default_code,
            "friends": [],
            "incoming_requests": [],
            "outgoing_requests": [],
        }
        # Intentar leer friend_code real desde public.profiles si existe
        try:
            prof_rows = self._rest_request(
                sess["url"],
                sess["key"],
                sess["token"],
                "/profiles?" + urllib.parse.urlencode({"id": f"eq.{uid}", "select": "friend_code"}),
                method="GET",
            )
            if isinstance(prof_rows, list) and prof_rows and isinstance(prof_rows[0], dict):
                fc = str(prof_rows[0].get("friend_code") or "").strip()
                if fc:
                    state["my_code"] = fc if fc.startswith("#") else f"#{fc}"
        except Exception:
            pass

        # Intentar cargar estado persistido en Supabase Storage o archivo local
        loaded: dict[str, Any] | None = None
        for bkt in (sess.get("bucket"), "aegis-cloud", "strata-projects"):
            clean_b = str(bkt or "").strip()
            if not clean_b:
                continue
            try:
                raw = self._storage_request(sess, f"{uid}/friends_state.json", method="GET", bucket_override=clean_b, upsert=False)
                cand = parse_safe_json(raw, max_bytes=512 * 1024)
                if isinstance(cand, dict):
                    loaded = cand
                    break
            except Exception:
                continue
        if loaded is None:
            lpath = self._friends_local_path()
            if lpath.is_file():
                try:
                    cand = json.loads(lpath.read_text(encoding="utf-8"))
                    if isinstance(cand, dict):
                        loaded = cand
                except Exception:
                    loaded = None

        if isinstance(loaded, dict):
            if str(loaded.get("my_code") or "").strip() and not state["my_code"]:
                state["my_code"] = str(loaded["my_code"]).strip()
            for key in ("friends", "incoming_requests", "outgoing_requests"):
                if isinstance(loaded.get(key), list):
                    state[key] = [x for x in loaded[key] if isinstance(x, dict)]
        return state

    def _save_friends_fallback_state(self, sess: dict[str, str], state: dict[str, Any]) -> None:
        uid = str(sess.get("user_id") or "").strip()
        try:
            lpath = self._friends_local_path()
            lpath.parent.mkdir(parents=True, exist_ok=True)
            lpath.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8")
        except Exception:
            pass
        try:
            raw_bytes = json.dumps(state, ensure_ascii=False).encode("utf-8")
            self._storage_upload_with_fallback(sess, f"{uid}/friends_state.json", raw_bytes)
        except Exception:
            pass

    def _friends_fallback(self, sess: dict[str, str], operation: str, *, query_text: str = "", target_id: str | None = None) -> dict[str, Any]:
        uid = str(sess.get("user_id") or "").strip()
        state = self._load_friends_fallback_state(sess)
        op = str(operation or "snapshot").strip().lower()

        if op == "snapshot":
            return state

        if op == "request":
            q = str(query_text or "").strip()
            if not q:
                raise CloudAuthError("FRIEND_QUERY_EMPTY", "Ingresa el código #APEX-XXXX o el correo de tu amigo.")
            q_upper = q.upper()
            q_code = q_upper if q_upper.startswith("#") else f"#{q_upper}"
            my_code = str(state.get("my_code") or "").upper()
            cur_email = ""
            try:
                cur_email = str((self.status().get("user") or {}).get("email") or "").strip().lower()
            except Exception:
                cur_email = ""
            if q_code == my_code or (cur_email and q.lower() == cur_email):
                raise CloudAuthError("FRIEND_SELF_REQUEST", "No puedes enviarte una solicitud de amistad a ti mismo.")

            # Intentar buscar en public.profiles por código (#APEX- o legacy #AEGIS-) o display_name/email
            target_uid = ""
            target_name = ""
            target_code = q_code if re.match(r"^#(?:APEX|AEGIS)-[A-Z0-9]{4,}$", q_code) else ""
            try:
                filters = []
                if target_code:
                    alt_code = re.sub(r"^#APEX-", "#AEGIS-", target_code) if target_code.startswith("#APEX-") else re.sub(r"^#AEGIS-", "#APEX-", target_code)
                    for cand_c in (target_code, target_code.lstrip("#"), alt_code, alt_code.lstrip("#")):
                        filters.append(f"friend_code.eq.{cand_c}")
                safe_q = re.sub(r"[,()*\\]", "", q).strip()
                if safe_q:
                    filters.append(f"display_name.ilike.{safe_q}")
                prof_rows = self._rest_request(
                    sess["url"],
                    sess["key"],
                    sess["token"],
                    "/profiles?" + urllib.parse.urlencode({"or": f"({','.join(filters)})", "select": "id,display_name,friend_code", "limit": "1"}),
                    method="GET",
                )
                if isinstance(prof_rows, list) and prof_rows and isinstance(prof_rows[0], dict):
                    target_uid = str(prof_rows[0].get("id") or "").strip()
                    target_name = str(prof_rows[0].get("display_name") or "").strip()
                    raw_fc = str(prof_rows[0].get("friend_code") or "").strip()
                    if raw_fc:
                        target_code = raw_fc if raw_fc.startswith("#") else f"#{raw_fc}"
            except Exception:
                pass

            if not target_uid:
                target_uid = str(uuid.uuid5(uuid.NAMESPACE_DNS, f"aegis-friend:{q.lower()}"))
            if target_uid == uid:
                raise CloudAuthError("FRIEND_SELF_REQUEST", "No puedes enviarte una solicitud de amistad a ti mismo.")
            if not target_name:
                target_name = q.split("@")[0] if "@" in q else q
            if not target_code:
                target_code = self._friend_code_for_uid(target_uid)

            if any(str(x.get("user_id") or "") == target_uid for x in state["friends"]):
                return state
            inc_match = next((x for x in state["incoming_requests"] if str(x.get("user_id") or "") == target_uid), None)
            if inc_match is not None:
                state["incoming_requests"] = [x for x in state["incoming_requests"] if str(x.get("user_id") or "") != target_uid]
                state["friends"].append({
                    "user_id": target_uid,
                    "display_name": target_name or inc_match.get("display_name") or "Amigo",
                    "friend_code": target_code or inc_match.get("friend_code") or "",
                })
                self._save_friends_fallback_state(sess, state)
                return state

            if not any(str(x.get("user_id") or "") == target_uid for x in state["outgoing_requests"]):
                state["outgoing_requests"].append({
                    "user_id": target_uid,
                    "display_name": target_name,
                    "friend_code": target_code,
                    "created_at": now_local_iso(),
                })
                self._save_friends_fallback_state(sess, state)
            return state

        if op == "accept":
            tid = str(target_id or "").strip()
            match = next((x for x in state["incoming_requests"] if str(x.get("user_id") or "") == tid), None)
            if match is not None:
                state["incoming_requests"] = [x for x in state["incoming_requests"] if str(x.get("user_id") or "") != tid]
                if not any(str(x.get("user_id") or "") == tid for x in state["friends"]):
                    state["friends"].append({
                        "user_id": tid,
                        "display_name": match.get("display_name") or "Amigo",
                        "friend_code": match.get("friend_code") or self._friend_code_for_uid(tid),
                    })
                self._save_friends_fallback_state(sess, state)
                return state
            raise CloudAuthError("FRIEND_REQUEST_NOT_FOUND", "No se encontró la solicitud pendiente.")

        if op == "remove":
            tid = str(target_id or "").strip()
            state["friends"] = [x for x in state["friends"] if str(x.get("user_id") or "") != tid]
            state["incoming_requests"] = [x for x in state["incoming_requests"] if str(x.get("user_id") or "") != tid]
            state["outgoing_requests"] = [x for x in state["outgoing_requests"] if str(x.get("user_id") or "") != tid]
            self._save_friends_fallback_state(sess, state)
            return state

        return state

    def _friends_rpc(self, operation: str, *, query_text: str = "", target_id: str | None = None) -> dict[str, Any]:
        sess = self._require_storage_session()
        try:
            res = self._rest_request(
                sess["url"],
                sess["key"],
                sess["token"],
                "/rpc/aegis_friends_rpc",
                method="POST",
                body={
                    "operation": operation,
                    "query_text": query_text,
                    "target_id": target_id,
                },
            )
            if not isinstance(res, dict):
                return {"my_code": "", "friends": [], "incoming_requests": [], "outgoing_requests": []}
            return res
        except CloudAuthError as exc:
            status = int(getattr(exc, "http_status", 0) or 0)
            msg_low = str(exc.safe_message or "").lower()
            if status in (400, 404) or "aegis_friends_rpc" in msg_low or "pgrst" in msg_low or "schema cache" in msg_low:
                return self._friends_fallback(sess, operation, query_text=query_text, target_id=target_id)
            raise

    def friends_snapshot(self) -> dict[str, Any]:
        res = self._friends_rpc("snapshot")
        self._friends_cache_ts = time.monotonic()
        self._friends_cache = {**(self._friends_cache or {}), "friends_state": res}
        return res

    def friends_bundle(self, *, force: bool = False) -> dict[str, Any]:
        """Carga snapshot de amigos y docs compartidos en paralelo usando caché breve (20s) para apertura instantánea."""
        if (
            not force
            and self._friends_cache is not None
            and (time.monotonic() - self._friends_cache_ts) < self._friends_cache_ttl_sec
        ):
            return copy.deepcopy(self._friends_cache)
        from concurrent.futures import ThreadPoolExecutor

        friends_state = {"my_code": "", "friends": [], "incoming_requests": [], "outgoing_requests": []}
        shared_docs: list[dict[str, Any]] = []
        with ThreadPoolExecutor(max_workers=2) as pool:
            f_fr = pool.submit(self._friends_rpc, "snapshot")
            f_sh = pool.submit(self.list_shared_strata_docs)
            friends_state = f_fr.result()
            try:
                shared_docs = f_sh.result()
            except Exception:
                shared_docs = []
        bundle = {"friends_state": friends_state, "shared_docs": shared_docs}
        self._friends_cache = copy.deepcopy(bundle)
        self._friends_cache_ts = time.monotonic()
        return bundle

    def update_profile_media(self, *, name: str | None = None, avatar: str | None = None, banner: str | None = None) -> dict[str, Any]:
        """Actualiza nombre/avatar/banner en el proveedor de cuenta en la nube sin sobrecargar tokens JWT."""
        provider, _ = self._create_provider()
        cur_st = self.status()
        cur_user = cur_st.get("user")
        if not cur_user:
            return {"status": cur_st, "user": None}
        clean_name = str(name or cur_user.get("name") or "Operador").strip()[:80]
        clean_avatar = str(avatar if avatar is not None else (cur_user.get("avatar") or "")).strip()
        if clean_avatar and not clean_avatar.startswith("data:image/"):
            # Si viene ruta local data/media/<archivo>, intentar leerla comprimida/en bytes si <= 2MB
            try:
                p = self._storage.paths.media_dir / Path(clean_avatar).name
                if p.is_file() and p.stat().st_size <= 2_500_000:
                    raw = p.read_bytes()
                    ext_low = p.suffix.lower().lstrip(".")
                    mime = "image/jpeg" if ext_low in ("jpg", "jpeg") else f"image/{ext_low or 'png'}"
                    clean_avatar = f"data:{mime};base64,{base64.b64encode(raw).decode('ascii')}"
                else:
                    clean_avatar = ""
            except Exception:
                clean_avatar = ""
        update_fn = getattr(provider, "update_profile", None)
        updated_user = cur_user
        if callable(update_fn):
            try:
                self._invalidate_user_cache()
                updated_user = _sanitize_public_user(update_fn(clean_name, clean_avatar)) or cur_user
                self._set_user_cache(updated_user)
            except Exception:
                pass
        return {"status": self.status(), "user": updated_user}

    def friends_request(self, query_text: str) -> dict[str, Any]:
        self._friends_cache = None
        clean = str(query_text or "").strip()
        if not clean:
            raise CloudAuthError("FRIEND_QUERY_EMPTY", "Ingresa el código #AEGIS-XXXX o el correo de tu amigo.")
        return self._friends_rpc("request", query_text=clean)

    def friends_accept(self, target_id: str) -> dict[str, Any]:
        self._friends_cache = None
        try:
            clean_uid = str(uuid.UUID(str(target_id or "").strip()))
        except Exception as exc:
            raise CloudAuthError("FRIEND_ID_INVALID", "Identificador de solicitud inválido.") from exc
        return self._friends_rpc("accept", target_id=clean_uid)

    def friends_remove(self, target_id: str) -> dict[str, Any]:
        self._friends_cache = None
        try:
            clean_uid = str(uuid.UUID(str(target_id or "").strip()))
        except Exception as exc:
            raise CloudAuthError("FRIEND_ID_INVALID", "Identificador de amigo inválido.") from exc
        return self._friends_rpc("remove", target_id=clean_uid)

    @staticmethod
    def _merge_strata_payloads(server_payload: dict[str, Any], local_payload: dict[str, Any]) -> dict[str, Any]:
        """Fusiona cambios por hojas/bloques para evitar pisarse al editar juntos."""
        if not isinstance(server_payload, dict):
            return copy.deepcopy(local_payload)
        merged = copy.deepcopy(server_payload)
        for k, v in local_payload.items():
            if k != "document":
                merged[k] = copy.deepcopy(v)
        srv_doc = merged.get("document") if isinstance(merged.get("document"), dict) else {}
        loc_doc = local_payload.get("document") if isinstance(local_payload.get("document"), dict) else {}
        if loc_doc:
            merged_doc = copy.deepcopy(srv_doc)
            if loc_doc.get("title"):
                merged_doc["title"] = loc_doc["title"]
            srv_sheets = {str(s.get("id")): copy.deepcopy(s) for s in (srv_doc.get("sheets") or []) if isinstance(s, dict) and s.get("id")}
            out_sheets: list[dict[str, Any]] = []
            seen_ids: set[str] = set()
            for loc_s in (loc_doc.get("sheets") or []):
                if not isinstance(loc_s, dict):
                    continue
                sid = str(loc_s.get("id") or "")
                if sid and sid in srv_sheets:
                    srv_s = srv_sheets[sid]
                    loc_pages = loc_s.get("pages") or []
                    srv_pages = srv_s.get("pages") or []
                    # Conservar el mayor contenido entre hojas/páginas si divergen
                    combined_pages = list(loc_pages)
                    for idx, sp in enumerate(srv_pages):
                        if idx >= len(combined_pages):
                            combined_pages.append(sp)
                        elif sp and not combined_pages[idx]:
                            combined_pages[idx] = sp
                    merged_sheet = {**srv_s, **loc_s, "pages": combined_pages}
                    out_sheets.append(merged_sheet)
                    seen_ids.add(sid)
                else:
                    out_sheets.append(copy.deepcopy(loc_s))
                    if sid:
                        seen_ids.add(sid)
            for sid, srv_s in srv_sheets.items():
                if sid not in seen_ids:
                    out_sheets.append(srv_s)
            if out_sheets:
                merged_doc["sheets"] = out_sheets
            merged["document"] = merged_doc
        return merged

    def share_strata_with_friend(
        self,
        doc_payload: dict[str, Any],
        *,
        title: str = "",
        friend_id: str,
        access_mode: str = "read_only",
        doc_id: str | None = None,
    ) -> dict[str, Any]:
        """Comparte un documento .strata directamente con un amigo en modo lectura o edición en vivo."""
        if not isinstance(doc_payload, dict) or not doc_payload:
            raise CloudAuthError("SHARED_DOC_INVALID", "No hay un documento .strata válido para compartir.")
        try:
            friend_uuid = str(uuid.UUID(str(friend_id or "").strip()))
        except Exception as exc:
            raise CloudAuthError("FRIEND_ID_INVALID", "Selecciona un amigo válido de tu lista.") from exc
        clean_mode = "edit" if str(access_mode or "").strip().lower() == "edit" else "read_only"
        sess = self._require_storage_session()
        st = self.status()
        editor_name = str(((st.get("user") or {}).get("name")) or "Operador")[:60]

        doc_node = doc_payload.get("document") if isinstance(doc_payload.get("document"), dict) else {}
        clean_title = str(title or doc_node.get("title") or doc_payload.get("title") or "Documento Strata").strip()[:200] or "Documento Strata"
        word_count = len(str(doc_payload.get("plain_text") or "").split()) if isinstance(doc_payload.get("plain_text"), str) else 0
        if not word_count and isinstance(doc_node.get("sheets"), list):
            chunks = [
                html.unescape(re.sub(r"<[^>]+>", " ", str(p or "")))
                for s in doc_node["sheets"] if isinstance(s, dict)
                for p in (s.get("pages") or [])
            ]
            word_count = len(" ".join(chunks).split())

        if doc_id:
            clean_doc_id = self._validate_uuid_v4(doc_id)
            existing = self._rest_request(
                sess["url"],
                sess["key"],
                sess["token"],
                "/shared_strata_docs?" + urllib.parse.urlencode({"id": f"eq.{clean_doc_id}", "select": "*"}),
                method="GET",
            )
            if isinstance(existing, list) and existing:
                row = existing[0]
                collab_ids = list(row.get("collaborator_ids") or [])
                if friend_uuid not in collab_ids:
                    collab_ids.append(friend_uuid)
                roles = dict(row.get("collaborator_roles") or {})
                roles[friend_uuid] = clean_mode
                effective_mode = "edit" if ("edit" in roles.values() or row.get("access_mode") == "edit") else "read_only"
                updated = self._rest_request(
                    sess["url"],
                    sess["key"],
                    sess["token"],
                    "/shared_strata_docs?" + urllib.parse.urlencode({"id": f"eq.{clean_doc_id}", "owner_id": f"eq.{sess['user_id']}"}),
                    method="PATCH",
                    body={
                        "title": clean_title,
                        "access_mode": effective_mode,
                        "doc_payload": doc_payload,
                        "word_count": word_count,
                        "collaborator_ids": collab_ids,
                        "collaborator_roles": roles,
                        "last_editor_id": sess["user_id"],
                        "last_editor_name": editor_name,
                    },
                    prefer="return=representation",
                )
                out_row = updated[0] if isinstance(updated, list) and updated else row
                return {"shared": out_row, "id": out_row.get("id", clean_doc_id), "access_mode": clean_mode}

        new_id = str(uuid.uuid4())
        expires_at = (datetime.now(timezone.utc) + timedelta(days=7)).isoformat()
        rows = self._rest_request(
            sess["url"],
            sess["key"],
            sess["token"],
            "/shared_strata_docs",
            method="POST",
            body={
                "id": new_id,
                "owner_id": sess["user_id"],
                "title": clean_title,
                "access_mode": clean_mode,
                "doc_payload": doc_payload,
                "word_count": word_count,
                "max_views": 25,
                "collaborator_ids": [friend_uuid],
                "collaborator_roles": {friend_uuid: clean_mode},
                "revision": 1,
                "last_editor_id": sess["user_id"],
                "last_editor_name": editor_name,
                "expires_at": expires_at,
            },
            prefer="return=representation",
        )
        out_row = rows[0] if isinstance(rows, list) and rows else {"id": new_id, "title": clean_title, "access_mode": clean_mode}
        return {"shared": out_row, "id": out_row.get("id", new_id), "access_mode": clean_mode}

    def sync_collaborative_strata_doc(
        self,
        doc_id: str,
        *,
        doc_payload: dict[str, Any] | None = None,
        title: str | None = None,
        base_revision: int | None = None,
        cursor: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        """Sincroniza en vivo un documento compartido (lectura/edición sin pisarse)."""
        clean_id = self._validate_uuid_v4(doc_id)
        sess = self._require_storage_session()
        rows = self._rest_request(
            sess["url"],
            sess["key"],
            sess["token"],
            "/shared_strata_docs?" + urllib.parse.urlencode({"id": f"eq.{clean_id}", "select": "*"}),
            method="GET",
        )
        if not isinstance(rows, list) or not rows:
            raise CloudAuthError("SHARED_DOC_NOT_FOUND", "No se encontró el documento compartido.")
        current = rows[0]
        if isinstance(current, dict) and isinstance(current.get("doc_payload"), dict):
            try:
                from apps.strata.core.security import sanitize_project as _sanitize_strata_proj
                current["doc_payload"] = _sanitize_strata_proj(current["doc_payload"])
            except Exception:
                pass
        if doc_payload is None:
            return {"document": current, "revision": int(current.get("revision") or 1), "conflict_merged": False}

        current_rev = int(current.get("revision") or 1)
        merged_payload = doc_payload
        conflict_merged = False
        if base_revision is not None and current_rev > int(base_revision):
            merged_payload = self._merge_strata_payloads(current.get("doc_payload") or {}, doc_payload)
            conflict_merged = True

        st = self.status()
        editor_name = str(((st.get("user") or {}).get("name")) or "Operador")[:60]
        cursors = dict(current.get("active_cursors") or {})
        cursors[sess["user_id"]] = {"name": editor_name, **(cursor or {}), "at": now_local_iso()}

        doc_node = merged_payload.get("document") if isinstance(merged_payload.get("document"), dict) else {}
        clean_title = str(title or doc_node.get("title") or current.get("title") or "Documento Strata").strip()[:200]
        updated = self._rest_request(
            sess["url"],
            sess["key"],
            sess["token"],
            "/shared_strata_docs?" + urllib.parse.urlencode({"id": f"eq.{clean_id}"}),
            method="PATCH",
            body={
                "title": clean_title,
                "doc_payload": merged_payload,
                "revision": current_rev + 1,
                "last_editor_id": sess["user_id"],
                "last_editor_name": editor_name,
                "active_cursors": cursors,
            },
            prefer="return=representation",
        )
        out_row = updated[0] if isinstance(updated, list) and updated else current
        return {
            "document": out_row,
            "revision": int(out_row.get("revision") or current_rev + 1),
            "conflict_merged": conflict_merged,
        }

    def _portable_cloud_e2ee_key(self, sess: dict[str, Any]) -> bytes:
        uid = str(sess.get("user_id") or "local").strip()
        proj_ref = str(sess.get("url") or "").strip().lower()
        return hashlib.sha256(f"apex-cloud-e2ee-portable-v2:{uid}:{proj_ref}".encode("utf-8")).digest()

    def _resolve_cloud_e2ee_secret(self, sess: dict[str, Any], passphrase: str | None = None) -> str | bytes:
        clean = str(passphrase or "").strip()
        if clean:
            return clean
        return self._portable_cloud_e2ee_key(sess)

    def _candidate_cloud_e2ee_secrets(self, sess: dict[str, Any], passphrase: str | None = None) -> list[str | bytes]:
        clean = str(passphrase or "").strip()
        if clean:
            return [clean]
        cands: list[str | bytes] = [self._portable_cloud_e2ee_key(sess)]
        if self._storage is not None and getattr(self._storage, "_active_master_key", None):
            cands.append(bytes(self._storage._active_master_key))
        uid = str(sess.get("user_id") or "local").strip()
        base_root = self._storage.root_paths.base_dir if self._storage is not None else resolve_user_data_dir()
        secret_path = base_root / f".cloud_e2ee_{uid[:24]}.key"
        if secret_path.is_file():
            try:
                existing = secret_path.read_text(encoding="utf-8").strip()
                if len(existing) >= 16:
                    cands.append(existing)
            except Exception:
                pass
        return cands

    def build_unified_cloud_bundle(self, user_id: str = "local") -> dict[str, Any]:
        """Empaqueta TODO Apex (Finanzas, Despensa/Stock, Contactos, Desarrollo, Entretenimiento, Wiki, Ajustes y Strata)."""
        if self._storage is None:
            raise CloudAuthError("STORAGE_UNAVAILABLE", "Almacenamiento local no disponible.")
        state = self._storage.load_command_state()
        cfg = self._storage.load_config()
        codex_meta = self._storage.list_codexes()
        codexes = {item["slug"]: self._storage.load_codex(item["slug"]) for item in codex_meta}
        strata_docs: dict[str, Any] = {}
        strata_dir = self._storage.paths.base_dir / "strata"
        if strata_dir.is_dir():
            for sf in sorted(strata_dir.rglob("*.json")):
                if sf.is_file():
                    rel = sf.relative_to(self._storage.paths.base_dir).as_posix()
                    try:
                        strata_docs[rel] = parse_safe_json(sf.read_bytes())
                    except Exception:
                        continue
        core_data = {
            "command_state": state,
            "codexes": codexes,
            "config": cfg,
            "strata_documents": strata_docs,
        }
        canonical = json.dumps(core_data, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")
        digest = hashlib.sha256(canonical).hexdigest()
        return {
            "schema": "apex.cloud.bundle.v2",
            "schema_version": SCHEMA_VERSION,
            "synced_at": now_local_iso(),
            "user_id": str(user_id or "local"),
            "payload_sha256": digest,
            **core_data,
        }

    @staticmethod
    def build_encrypted_cloud_payload(bundle: dict[str, Any], passphrase: str | bytes) -> dict[str, Any]:
        """Comprime y cifra con AES-256-GCM un snapshot unificado antes de subirlo a la nube."""
        raw_bytes = json.dumps(bundle, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        compressed = zlib.compress(raw_bytes, level=6)
        envelope = encrypt_aes_gcm_envelope(compressed, passphrase, aad=b"apex.cloud.e2ee.v2")
        return {
            "schema": "apex.cloud.e2ee.v2",
            "schema_version": int(bundle.get("schema_version") or SCHEMA_VERSION),
            "synced_at": str(bundle.get("synced_at") or now_local_iso()),
            "payload_sha256": str(bundle.get("payload_sha256") or ""),
            "e2ee": True,
            "envelope": envelope,
        }

    @staticmethod
    def decrypt_cloud_payload(payload_obj: dict[str, Any], passphrase: str | bytes) -> dict[str, Any]:
        """Descifra y verifica integridad SHA-256 de un snapshot E2EE (o acepta formato legado v1)."""
        if not isinstance(payload_obj, dict):
            raise CloudAuthError("CLOUD_INVALID_BUNDLE", "El respaldo en la nube no es válido.")
        schema = payload_obj.get("schema")
        if schema == "aegis.cloud.bundle.v1":
            return payload_obj
        if schema != "apex.cloud.e2ee.v2":
            raise CloudAuthError("CLOUD_INVALID_BUNDLE", "El respaldo en la nube no tiene un formato Apex válido.")
        envelope = payload_obj.get("envelope")
        try:
            compressed = decrypt_aes_gcm_envelope(envelope, passphrase, expected_aad=b"apex.cloud.e2ee.v2")
            raw_bytes = zlib.decompress(compressed)
            bundle = parse_safe_json(raw_bytes, max_bytes=MAX_CLOUD_SNAPSHOT_BYTES)
        except SecurityViolationError as exc:
            raise CloudAuthError("CLOUD_DECRYPT_FAILED", exc.safe_message) from exc
        except Exception as exc:
            raise CloudAuthError("CLOUD_DECRYPT_FAILED", "No se pudo descifrar el respaldo E2EE de la nube.") from exc

        if not isinstance(bundle, dict):
            raise CloudAuthError("CLOUD_INVALID_BUNDLE", "Contenido descifrado inválido.")
        expected_hash = str(bundle.get("payload_sha256") or payload_obj.get("payload_sha256") or "")
        if expected_hash:
            core_data = {
                "command_state": bundle.get("command_state"),
                "codexes": bundle.get("codexes"),
                "config": bundle.get("config"),
                "strata_documents": bundle.get("strata_documents") or {},
            }
            canonical = json.dumps(core_data, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")
            actual_hash = hashlib.sha256(canonical).hexdigest()
            if actual_hash != expected_hash:
                raise CloudAuthError("CLOUD_INTEGRITY_ERROR", "La verificación SHA-256 del respaldo en la nube falló.")
        return bundle

    @staticmethod
    def _parse_iso_ts(raw: Any) -> float:
        text = str(raw or "").strip()
        if not text:
            return 0.0
        try:
            dt = datetime.fromisoformat(text.replace("Z", "+00:00"))
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
            return dt.timestamp()
        except Exception:
            return 0.0

    def push_snapshot(self, passphrase: str | None = None) -> dict[str, Any]:
        sess = self._require_storage_session()
        uid = sess["user_id"]
        # 1. Antes de subir, fusionar si hay una cola pendiente enviada desde Apex Móvil
        mobile_queue_merged = 0
        try:
            raw_q = self._storage_download_with_fallback(sess, f"{uid}/mobile_queue.json")
            if raw_q:
                q_obj = parse_safe_json(raw_q, max_bytes=2 * 1024 * 1024)
                q_ops = q_obj.get("ops") if isinstance(q_obj, dict) else (q_obj if isinstance(q_obj, list) else [])
                if q_ops:
                    m_res = self.apply_mobile_sync_queue(q_ops)
                    mobile_queue_merged = int(m_res.get("applied") or 0)
                    # Limpiar cola remota ya absorbida en todos los buckets (evita split-brain)
                    cleared_bytes = json.dumps({"schema": "apex.mobile.queue.v1", "ops": [], "cleared_at": now_local_iso()}).encode("utf-8")
                    self._storage_clear_all_buckets(sess, f"{uid}/mobile_queue.json", cleared_bytes)
        except Exception:
            pass

        bundle = self.build_unified_cloud_bundle(user_id=uid)
        e2ee_secret = self._resolve_cloud_e2ee_secret(sess, passphrase)
        encrypted_payload = self.build_encrypted_cloud_payload(bundle, e2ee_secret)
        payload_bytes = json.dumps(encrypted_payload, ensure_ascii=True, separators=(",", ":")).encode("utf-8")
        mobile_snap = self.build_mobile_snapshot()
        mobile_bytes = json.dumps(mobile_snap, ensure_ascii=False, separators=(",", ":")).encode("utf-8")

        table_ok = False
        try:
            self._snapshot_table_request(
                sess,
                "/user_cloud_snapshots?on_conflict=user_id",
                method="POST",
                prefer="resolution=merge-duplicates,return=minimal",
                body={
                    "user_id": uid,
                    "schema_version": SCHEMA_VERSION,
                    "bundle_json": encrypted_payload,
                    "finance_summary": mobile_snap.get("finance") or {},
                    "agenda_summary": {"schema": "apex.mobile.v2", "synced_at": bundle["synced_at"]},
                    "strata_recent": [],
                    "mobile_readonly": mobile_snap,
                    "updated_at": bundle["synced_at"],
                },
            )
            table_ok = True
        except CloudAuthError as exc:
            if getattr(exc, "http_status", 0) not in (401, 403, 404):
                raise

        storage_ok = self._storage_upload_with_fallback(sess, f"{uid}/aegis_workspace.json", payload_bytes)
        try:
            self._storage_upload_with_fallback(sess, f"{uid}/mobile_snapshot.json", mobile_bytes)
        except Exception:
            pass
        if not table_ok and not storage_ok:
            raise CloudAuthError(
                "CLOUD_SYNC_DEST_UNAVAILABLE",
                "No se encontró la tabla user_cloud_snapshots ni permisos de escritura en Storage Supabase (aplica docs/supabase_cloud_snapshots.sql).",
            )

        self._update_root_cloud_prefs(last_sync_at=bundle["synced_at"])
        if self._storage is not None:
            self._storage.append_security_audit(
                "cloud.push_e2ee",
                f"Snapshot unificado E2EE + Móvil v2 subido ({len(payload_bytes)} bytes, cola móvil: +{mobile_queue_merged}).",
            )
        return {
            "synced_at": bundle["synced_at"],
            "e2ee": True,
            "payload_sha256": bundle["payload_sha256"],
            "mobile_docs": len(mobile_snap.get("entertainment", {}).get("media") or []),
            "mobile_queue_merged": mobile_queue_merged,
            "codex_count": len(bundle.get("codexes") or {}),
            "table_synced": table_ok,
            "storage_synced": storage_ok,
            "status": self.status(),
        }

    def pull_snapshot(self, passphrase: str | None = None, *, force_overwrite: bool = False) -> dict[str, Any]:
        sess = self._require_storage_session()
        uid = sess["user_id"]
        parsed: dict[str, Any] | None = None
        valid_schemas = {"apex.cloud.e2ee.v2", "aegis.cloud.bundle.v1"}

        try:
            rows = self._snapshot_table_request(
                sess,
                f"/user_cloud_snapshots?user_id=eq.{urllib.parse.quote(uid, safe='')}&select=bundle_json&limit=1",
                method="GET",
            )
            if isinstance(rows, list) and rows and isinstance(rows[0], dict):
                cand = rows[0].get("bundle_json")
                if isinstance(cand, dict) and cand.get("schema") in valid_schemas:
                    parsed = cand
        except CloudAuthError as exc:
            if getattr(exc, "http_status", 0) not in (401, 403, 404):
                raise

        if parsed is None:
            buckets: list[str] = []
            for b in (sess.get("bucket"), "aegis-cloud", "strata-projects"):
                clean = str(b or "").strip()
                if clean and clean not in buckets:
                    buckets.append(clean)
            for bkt in buckets:
                rows = self._storage_list_objects(sess, bkt, f"{uid}/snapshots/")
                latest_ws = next((r for r in rows if str(r.get("name") or "").endswith("_aegis_workspace.json")), None)
                if latest_ws and latest_ws.get("name"):
                    try:
                        raw = self._storage_request(
                            sess,
                            f"{uid}/snapshots/{latest_ws['name']}",
                            method="GET",
                            bucket_override=bkt,
                            upsert=False,
                        )
                        cand = parse_safe_json(raw, max_bytes=MAX_CLOUD_SNAPSHOT_BYTES)
                        if isinstance(cand, dict):
                            parsed = cand
                            break
                    except CloudAuthError as exc:
                        if getattr(exc, "http_status", 0) not in (400, 403, 404):
                            raise
                try:
                    raw = self._storage_request(
                        sess,
                        f"{uid}/aegis_workspace.json",
                        method="GET",
                        bucket_override=bkt,
                        upsert=False,
                    )
                    cand = parse_safe_json(raw, max_bytes=MAX_CLOUD_SNAPSHOT_BYTES)
                    if isinstance(cand, dict):
                        parsed = cand
                        break
                except CloudAuthError as exc:
                    if getattr(exc, "http_status", 0) in (400, 403, 404):
                        continue
                    raise

        if parsed is None:
            raise CloudAuthError("CLOUD_EMPTY", "Aún no existe un respaldo guardado en tu nube. Sube primero desde 'Subir a la nube'.")
        if not isinstance(parsed, dict) or parsed.get("schema") not in valid_schemas:
            raise CloudAuthError("CLOUD_INVALID_BUNDLE", "El respaldo en la nube no tiene un formato Apex válido.")

        was_e2ee = parsed.get("schema") == "apex.cloud.e2ee.v2"
        if was_e2ee:
            bundle = None
            last_err: Exception | None = None
            for cand_secret in self._candidate_cloud_e2ee_secrets(sess, passphrase):
                try:
                    bundle = self.decrypt_cloud_payload(parsed, cand_secret)
                    break
                except CloudAuthError as exc:
                    last_err = exc
                    continue
            if bundle is None:
                if last_err is not None:
                    raise last_err
                raise CloudAuthError("CLOUD_DECRYPT_FAILED", "No se pudo descifrar el respaldo en la nube.")
        else:
            bundle = parsed

        # Verificar conflicto de versión: si los datos locales son más recientes, pedir confirmación explícita
        local_state = self._storage.load_command_state()
        local_ts_str = str(local_state.get("updated_at") or "")
        remote_ts_str = str(bundle.get("synced_at") or parsed.get("synced_at") or "")
        if not force_overwrite and self._parse_iso_ts(local_ts_str) > self._parse_iso_ts(remote_ts_str) + 2.0:
            return {
                "ok": False,
                "requires_confirmation": True,
                "local_updated_at": local_ts_str,
                "remote_synced_at": remote_ts_str,
                "message": "Tus datos locales son más recientes que la copia de la nube. Confirmá si querés sobrescribirlos (se creará un respaldo pre_cloud_pull antes).",
            }

        cmd_state = copy.deepcopy(bundle.get("command_state"))
        codexes = bundle.get("codexes")
        if not isinstance(cmd_state, dict) or not isinstance(codexes, dict):
            raise CloudAuthError("CLOUD_INVALID_BUNDLE", "El respaldo en la nube está incompleto.")

        cmd_state = migrate(cmd_state, kind="command_state")
        if isinstance(cmd_state.get("treasury"), dict):
            ensure_treasury_v7_defaults(cmd_state["treasury"])
        ensure_unified_state_defaults(cmd_state)
        validate_command_state(cmd_state)

        validated_codexes: dict[str, dict[str, Any]] = {}
        for raw_slug, codex_obj in codexes.items():
            clean_slug = sanitize_codex_slug(str(raw_slug))
            if not isinstance(codex_obj, dict):
                raise CloudAuthError("CLOUD_INVALID_BUNDLE", "Un códice en la nube es inválido.")
            c_copy = copy.deepcopy(codex_obj)
            c_copy["slug"] = clean_slug
            validate_codex(c_copy)
            validated_codexes[clean_slug] = c_copy

        restored_cfg: dict[str, Any] | None = None
        if isinstance(bundle.get("config"), dict):
            cand_cfg = copy.deepcopy(bundle["config"])
            try:
                validate_config(cand_cfg)
                restored_cfg = cand_cfg
            except Exception:
                restored_cfg = None

        # Respaldo local preventivo obligatorio pre_cloud_pull
        self._storage.create_backup(reason="pre_cloud_pull")
        self._storage.save_command_state(cmd_state, major=False)
        for slug, codex_obj in validated_codexes.items():
            self._storage.save_codex(slug, codex_obj, major=False)
        if restored_cfg is not None:
            self._storage.save_config(restored_cfg)
        strata_docs = bundle.get("strata_documents")
        if isinstance(strata_docs, dict):
            for rel_path, doc_obj in strata_docs.items():
                try:
                    dest = validate_zip_member_safe(str(rel_path), self._storage.paths.base_dir)
                    if str(rel_path).startswith("strata/") and str(rel_path).endswith(".json"):
                        dest.parent.mkdir(parents=True, exist_ok=True)
                        dest.write_text(json.dumps(doc_obj, ensure_ascii=False, indent=2), encoding="utf-8")
                except SecurityViolationError:
                    continue

        sync_stamp = remote_ts_str or now_local_iso()
        self._update_root_cloud_prefs(last_sync_at=sync_stamp)
        self._storage.append_security_audit(
            "cloud.pull_e2ee" if was_e2ee else "cloud.pull_legacy",
            f"Respaldo restaurado desde la nube (codexes: {len(validated_codexes)}).",
        )
        return {
            "ok": True,
            "e2ee": was_e2ee,
            "synced_at": sync_stamp,
            "codex_count": len(validated_codexes),
            "status": self.status(),
        }
