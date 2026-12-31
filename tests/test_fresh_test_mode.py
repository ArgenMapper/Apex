"""Tests para modo prueba limpia (--fresh-test) y protección de backups en scripts/clean_workspace.py."""

from __future__ import annotations

import json
import os
import sys
import time
from pathlib import Path

from PySide6.QtWidgets import QApplication

from core.bridge import AegisBridge
from core.paths import AppPaths, resolve_user_data_dir
from core.storage import LocalJsonBackend
from scripts.clean_workspace import build_protected_roots, scan_old_backups


def test_skip_legacy_migration_and_clean_fresh_bootstrap(tmp_path: Path, monkeypatch) -> None:
    _app = QApplication.instance() or QApplication(sys.argv)
    roaming = tmp_path / "roaming"
    legacy = roaming / "AEGIS"
    legacy.mkdir(parents=True)
    (legacy / "command_state.json").write_text('{"operator":{"display_name":"LegacyUser"}}', encoding="utf-8")
    monkeypatch.setenv("APPDATA", str(roaming))

    # skip_legacy_migration=True evita copiar %APPDATA%\AEGIS aunque no exista override
    apex_dir = resolve_user_data_dir(skip_legacy_migration=True)
    assert apex_dir == (roaming / "Apex").resolve()
    assert not (apex_dir / "command_state.json").exists()

    # Override aislado + clean_seed + fresh_test_mode=True en bridge
    isolated = tmp_path / "fresh_isolated"
    paths = AppPaths.create(override=isolated, skip_legacy_migration=True)
    storage = LocalJsonBackend(paths, clean_seed=True)
    cfg, _, _ = storage.initialize()

    st = storage.load_command_state()
    assert st["operator"]["name"] == "Operador"
    assert st["tasks"] == []

    bridge_fresh = AegisBridge(storage, fresh_test_mode=True)
    boot_fresh = json.loads(bridge_fresh.bootstrap())
    assert boot_fresh["ok"] is True
    assert boot_fresh["data"]["fresh_test_mode"] is True
    assert boot_fresh["data"]["config"]["ui_prefs"]["tutorial_completed"] is False

    bridge_normal = AegisBridge(storage, fresh_test_mode=False)
    boot_normal = json.loads(bridge_normal.bootstrap())
    assert boot_normal["data"]["fresh_test_mode"] is False


def test_clean_workspace_protects_newest_user_backup_and_vault(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.setenv("APPDATA", str(tmp_path / "roaming"))
    backups = tmp_path / "AEGIS_Backups"
    snaps = backups / "snapshots"
    snaps.mkdir(parents=True)
    (snaps / "apex_code_20261123.zip").write_bytes(b"zip")

    old_bk = backups / "backup_older"
    old_bk.mkdir()
    (old_bk / "state.json").write_text("{}", encoding="utf-8")
    old_ts = time.time() - 3600
    os.utime(old_bk, (old_ts, old_ts))
    os.utime(old_bk / "state.json", (old_ts, old_ts))

    newest_bk = backups / "backup_usuario_reciente"
    newest_bk.mkdir()
    (newest_bk / "state.json").write_text('{"fresh":true}', encoding="utf-8")

    vault_dir = backups / "folder_with_vault"
    vault_dir.mkdir()
    vault_file = vault_dir / "mi_respaldo.apexvault"
    vault_file.write_bytes(b"AEGISVAULT")
    mid_ts = time.time() - 600
    os.utime(vault_dir, (mid_ts, mid_ts))
    os.utime(vault_file, (mid_ts, mid_ts))

    newest_ts = time.time() + 60
    os.utime(newest_bk, (newest_ts, newest_ts))
    os.utime(newest_bk / "state.json", (newest_ts, newest_ts))

    protected, newest = build_protected_roots(backups)
    assert newest is not None and newest.resolve() == newest_bk.resolve()

    deletable = scan_old_backups(backups, protected)
    deletable_names = {p.name for p in deletable}
    assert "backup_usuario_reciente" not in deletable_names
    assert "snapshots" not in deletable_names
    assert "folder_with_vault" not in deletable_names
    assert "backup_older" in deletable_names
