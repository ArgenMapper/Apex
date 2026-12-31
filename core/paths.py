"""Rutas de aplicación y datos de usuario para Apex (con migración segura desde %APPDATA%\\AEGIS)."""

from __future__ import annotations

import json
import os
import shutil
import sys
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from PySide6.QtCore import QStandardPaths

_DEFAULT_ROOT: Path = Path(__file__).resolve().parent.parent
PROJECT_ROOT: Path = Path(getattr(sys, "_MEIPASS", _DEFAULT_ROOT)).resolve()
UI_DIR: Path = PROJECT_ROOT / "ui"
DEFAULTS_DIR: Path = PROJECT_ROOT / "data_defaults"

_DEFAULT_OPERATOR_NAMES = {"", "operador", "operator", "usuario", "user"}
_MIGRATION_SKIP_NAMES = {"qtwebengine", "aegis.instance.lock", "apex.instance.lock"}


def _has_real_user_data(base_dir: Path) -> bool:
    """Devuelve True si base_dir contiene datos reales del usuario (no un perfil vacío/default)."""
    if not base_dir.exists() or not base_dir.is_dir():
        return False
    cs_path = base_dir / "command_state.json"
    if cs_path.is_file() and cs_path.stat().st_size > 200:
        try:
            raw = json.loads(cs_path.read_text(encoding="utf-8", errors="ignore"))
            if isinstance(raw, dict):
                op_name = str((raw.get("operator") or {}).get("name", "") or "").strip().lower()
                if op_name and op_name not in _DEFAULT_OPERATOR_NAMES:
                    return True
                tr = raw.get("treasury") or {}
                if any(not t.get("deleted_at") for t in (tr.get("transactions") or []) if isinstance(t, dict)):
                    return True
                if any(not t.get("deleted_at") for t in (raw.get("tasks") or []) if isinstance(t, dict)):
                    return True
                if len(tr.get("sub_accounts") or []) > 1:
                    return True
        except Exception:
            pass
    for sub_name in ("cloud_profiles", "accounts"):
        sub = base_dir / sub_name
        if sub.is_dir() and any(sub.iterdir()):
            return True
    codex_dir = base_dir / "codexes"
    if codex_dir.is_dir():
        for cf in codex_dir.glob("*.codex.json"):
            try:
                cdata = json.loads(cf.read_text(encoding="utf-8", errors="ignore"))
                ents = cdata.get("entities") or cdata.get("nodes") or []
                if isinstance(ents, list) and len(ents) > 0:
                    return True
                if isinstance(ents, dict) and len(ents) > 0:
                    return True
            except Exception:
                continue
    return False


def migrate_legacy_aegis_data_if_needed(target_dir: Path, legacy_dir: Path | None = None) -> bool:
    """Copia íntegramente datos reales desde %APPDATA%\\AEGIS hacia %APPDATA%\\Apex sin borrar el original.

    Solo corre cuando `target_dir` no existe o está vacío/default y `legacy_dir` contiene datos reales.
    """
    src = (legacy_dir if legacy_dir is not None else (target_dir.parent / "AEGIS")).resolve()
    dst = target_dir.resolve()
    if src == dst or not src.exists() or not src.is_dir():
        return False
    marker_file = dst / ".migrated_from_aegis"
    if _has_real_user_data(dst):
        return False
    if marker_file.is_file() and (dst / "command_state.json").is_file():
        return False
    if not _has_real_user_data(src):
        return False

    dst.mkdir(parents=True, exist_ok=True)
    copied_entries: list[str] = []
    for item in src.iterdir():
        low = item.name.lower()
        if low in _MIGRATION_SKIP_NAMES or low.endswith(".lock"):
            continue
        dest_item = dst / item.name
        try:
            if item.is_dir():
                shutil.copytree(item, dest_item, dirs_exist_ok=True)
                copied_entries.append(item.name)
            elif item.is_file():
                shutil.copy2(item, dest_item)
                copied_entries.append(item.name)
        except Exception:
            # No interrumpir migración por un archivo bloqueado o temporal
            continue
    try:
        marker_payload = {
            "source": str(src),
            "target": str(dst),
            "migrated_at": datetime.now(timezone.utc).isoformat(),
            "entries": sorted(copied_entries),
        }
        marker_file.write_text(json.dumps(marker_payload, ensure_ascii=False, indent=2), encoding="utf-8")
    except Exception:
        pass
    return True


def _resolve_roaming_root() -> Path:
    """Devuelve %APPDATA% (Roaming) en Windows o el directorio padre equivalente multiplataforma."""
    appdata = os.environ.get("APPDATA")
    if appdata:
        return Path(appdata).resolve()
    raw = QStandardPaths.writableLocation(QStandardPaths.StandardLocation.AppDataLocation)
    if raw:
        cand = Path(raw).resolve()
        if cand.name.upper() in {"AEGIS", "APEX"}:
            return cand.parent
        return cand
    return (Path.home() / "AppData" / "Roaming").resolve()


def resolve_user_data_dir(
    override: Path | str | None = None,
    *,
    skip_legacy_migration: bool = False,
) -> Path:
    """Resuelve el directorio de datos de Apex (%APPDATA%\\Apex) migrando desde %APPDATA%\\AEGIS si aplica."""
    if override is not None:
        return Path(override).resolve()
    if os.environ.get("AEGIS_DATA_DIR"):
        return Path(os.environ["AEGIS_DATA_DIR"]).resolve()

    roaming_root = _resolve_roaming_root()
    apex_dir = (roaming_root / "Apex").resolve()
    legacy_dir = (roaming_root / "AEGIS").resolve()
    if not skip_legacy_migration:
        migrate_legacy_aegis_data_if_needed(apex_dir, legacy_dir)
    return apex_dir


@dataclass(frozen=True)
class AppPaths:
    """Contenedor inmutable de rutas del sistema de datos del usuario."""

    base_dir: Path
    command_state_file: Path
    config_file: Path
    codexes_dir: Path
    backups_dir: Path
    logs_dir: Path
    lock_file: Path
    icon_file: Path
    media_dir: Path
    posters_dir: Path
    market_cache_file: Path
    vault_docs_dir: Path

    @classmethod
    def create(
        cls,
        override: Path | str | None = None,
        *,
        skip_legacy_migration: bool = False,
    ) -> "AppPaths":
        base = resolve_user_data_dir(override, skip_legacy_migration=skip_legacy_migration)
        codexes = base / "codexes"
        backups = base / "backups"
        logs = base / "logs"
        media = base / "data" / "media"
        posters = base / "posters"
        vault_docs = base / "vault_docs"
        base.mkdir(parents=True, exist_ok=True)
        codexes.mkdir(parents=True, exist_ok=True)
        backups.mkdir(parents=True, exist_ok=True)
        logs.mkdir(parents=True, exist_ok=True)
        media.mkdir(parents=True, exist_ok=True)
        posters.mkdir(parents=True, exist_ok=True)
        vault_docs.mkdir(parents=True, exist_ok=True)
        return cls(
            base_dir=base,
            command_state_file=base / "command_state.json",
            config_file=base / "config.json",
            codexes_dir=codexes,
            backups_dir=backups,
            logs_dir=logs,
            lock_file=base / "aegis.instance.lock",
            icon_file=base / "aegis_terminal.ico",
            media_dir=media,
            posters_dir=posters,
            market_cache_file=base / "data" / "market_cache.json",
            vault_docs_dir=vault_docs,
        )
