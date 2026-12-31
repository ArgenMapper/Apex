"""Tests de integración Windows: autoarranque HKCU, cierre en segundo plano (bandeja), notificaciones nativas y Captura Rápida Global."""

from __future__ import annotations

from datetime import date
import json
import sys
from pathlib import Path
from unittest.mock import MagicMock, patch

from PySide6.QtWidgets import QApplication

from core.bridge import AegisBridge
from core.paths import AppPaths
from core.quick_capture import (
    QuickCaptureOverlay,
    format_currency_cents,
    parse_natural_quick_entry,
    resolve_apex_theme_palette,
)
from core.storage import LocalJsonBackend
from core.win_integration import (
    DEFAULT_DESKTOP_PREFS,
    canonicalize_hotkey_spec,
    normalize_desktop_prefs,
    parse_hotkey_spec,
    resolve_autostart_command,
    set_windows_autostart,
)


def test_desktop_prefs_normalization_and_autostart_command() -> None:
    norm = normalize_desktop_prefs(
        {
            "launch_on_startup": True,
            "startup_mode": "minimized",
            "minimize_to_tray_on_close": False,
            "quick_capture_enabled": True,
            "quick_capture_hotkey": "ctrl+alt+q",
        }
    )
    assert norm["launch_on_startup"] is True
    assert norm["startup_mode"] == "minimized"
    assert norm["minimize_to_tray_on_close"] is False
    assert norm["quick_capture_enabled"] is True
    assert norm["quick_capture_hotkey"] == "Ctrl+Alt+Q"

    bad = normalize_desktop_prefs({"startup_mode": "invalid", "finance_widget_pos": {"x": "bad", "y": 10}})
    assert bad["startup_mode"] == DEFAULT_DESKTOP_PREFS["startup_mode"]
    assert bad["finance_widget_pos"] is None

    cmd_vis = resolve_autostart_command(start_minimized=False)
    cmd_min = resolve_autostart_command(start_minimized=True)
    assert "--minimized" not in cmd_vis
    assert cmd_min.endswith("--minimized")


def test_set_windows_autostart_mocked_registry() -> None:
    fake_key = MagicMock()
    fake_ctx = MagicMock()
    fake_ctx.__enter__.return_value = fake_key
    fake_ctx.__exit__.return_value = False

    with patch("winreg.CreateKey", return_value=fake_ctx), patch("winreg.SetValueEx") as m_set, patch(
        "winreg.DeleteValue"
    ) as m_del:
        res_on = set_windows_autostart(True, start_minimized=True)
        assert res_on["enabled"] is True
        assert res_on["start_minimized"] is True
        assert m_set.called

        res_off = set_windows_autostart(False)
        assert res_off["enabled"] is False
        assert m_del.called


def test_bridge_desktop_prefs_and_no_external_widget(tmp_path: Path) -> None:
    _app = QApplication.instance() or QApplication(sys.argv)
    paths = AppPaths.create(override=tmp_path / "apex_desktop", skip_legacy_migration=True)
    storage = LocalJsonBackend(paths, clean_seed=True)
    storage.initialize()

    fake_win = MagicMock()
    bridge = AegisBridge(storage, window=fake_win, fresh_test_mode=True)

    res = json.loads(
        bridge.dispatch(
            "settings.update",
            json.dumps(
                {
                    "desktop_prefs": {
                        "launch_on_startup": True,
                        "startup_mode": "minimized",
                        "minimize_to_tray_on_close": True,
                        "quick_capture_enabled": True,
                    }
                }
            ),
        )
    )
    assert res["ok"] is True
    dp = res["data"]["config"]["desktop_prefs"]
    assert dp["launch_on_startup"] is True
    assert dp["startup_mode"] == "minimized"
    assert fake_win.apply_desktop_prefs.called

    # Verificar que el widget externo fue retirado definitivamente
    assert not (Path(__file__).resolve().parents[1] / "core" / "finance_widget.py").exists()
    assert not (Path(__file__).resolve().parents[1] / "ui" / "js" / "modules" / "hub-director.js").exists()


def test_quick_capture_parser_palette_and_overlay() -> None:
    _app = QApplication.instance() or QApplication(sys.argv)
    ref = date(2026, 12, 10)

    assert format_currency_cents(125000, "ARS") == "$ 1.250,00"
    assert format_currency_cents(125000, "ARS", masked=True) == "$ ••••••"
    assert resolve_apex_theme_palette("theme-paper")["bg"] == "#F4F5F8"
    assert resolve_apex_theme_palette("theme-night")["bg"] == "#101219"

    exp = parse_natural_quick_entry("$4500 café", today=ref)
    assert exp is not None
    assert exp["action"] == "treasury.save_tx"
    assert exp["payload"]["kind"] == "expense"
    assert exp["payload"]["amount_cents"] == 450000

    inc = parse_natural_quick_entry("+150.000 sueldo", today=ref)
    assert inc is not None
    assert inc["payload"]["kind"] == "income"
    assert inc["payload"]["amount_cents"] == 15000000
    assert inc["payload"]["category"] == "salary"

    task_today = parse_natural_quick_entry("t: repasar parcial", today=ref)
    assert task_today is not None
    assert task_today["action"] == "task.create"
    assert task_today["payload"]["title"] == "repasar parcial"
    assert task_today["payload"]["due_date"] == "2026-12-10"

    task_tmrw = parse_natural_quick_entry("tarea pagar factura mañana", today=ref)
    assert task_tmrw is not None
    assert task_tmrw["payload"]["due_date"] == "2026-12-11"
    assert task_tmrw["payload"]["attribute"] == "finance"

    assert parse_hotkey_spec("Ctrl+Alt+Space") is not None
    assert parse_hotkey_spec("InvalidKeyOnly") is None
    assert canonicalize_hotkey_spec("ctrl+alt+space") == "Ctrl+Alt+Space"

    qc = QuickCaptureOverlay(theme_id="theme-night", currency="ARS")
    qc._input.setText("$4500 café")
    assert qc._current_parsed is not None
    assert qc._btn_submit.isEnabled()
    qc.close()
    qc.deleteLater()


def test_deferred_storage_persistence_and_native_notify_bridge(tmp_path: Path) -> None:
    _app = QApplication.instance() or QApplication(sys.argv)
    paths = AppPaths.create(override=tmp_path / "apex_deferred", skip_legacy_migration=True)
    storage = LocalJsonBackend(paths, clean_seed=True)
    storage.initialize()

    st = storage.load_command_state()
    prev_rev = int(st.get("revision", 0))
    st["operator"]["name"] = "Prueba Rápida"
    saved = storage.save_command_state(st, deferred=True)
    assert saved["revision"] == prev_rev + 1
    assert storage.has_pending_writes() is True
    fresh = storage.load_command_state()
    assert fresh["operator"]["name"] == "Prueba Rápida"

    flushed = storage.flush_pending_writes()
    assert flushed is True
    assert storage.has_pending_writes() is False
    raw_disk = json.loads(paths.command_state_file.read_text(encoding="utf-8"))
    assert raw_disk["operator"]["name"] == "Prueba Rápida"

    fake_win = MagicMock()
    fake_win.show_native_notification.return_value = True
    bridge = AegisBridge(storage, window=fake_win, fresh_test_mode=True)
    r_not = json.loads(bridge.dispatch("desktop.notify", json.dumps({"title": "Pomodoro", "body": "25m listos"})))
    assert r_not["ok"] is True
    assert r_not["data"]["notified"] is True
    fake_win.show_native_notification.assert_called_once()
