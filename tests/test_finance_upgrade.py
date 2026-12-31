from __future__ import annotations

import json
import urllib.error
from pathlib import Path
from typing import Any
from unittest.mock import patch

from core.bridge import AegisBridge, MarketDataService
from core.paths import AppPaths, DEFAULTS_DIR
from core.schemas import validate_command_state, validate_config
from core.storage import LocalJsonBackend


def _make_storage(tmp_path: Path) -> LocalJsonBackend:
    paths = AppPaths.create(tmp_path)
    storage = LocalJsonBackend(paths=paths, defaults_dir=DEFAULTS_DIR)
    storage.initialize()
    return storage


def test_chart_motion_ui_pref_defaults_and_persistence(tmp_path: Path) -> None:
    storage = _make_storage(tmp_path)
    bridge = AegisBridge(storage=storage)

    boot = json.loads(bridge.bootstrap())
    assert boot["ok"] is True
    assert boot["data"]["config"]["ui_prefs"]["chart_motion"] is True

    upd_off = json.loads(bridge.dispatch("settings.update", json.dumps({"ui_prefs": {"chart_motion": False}})))
    assert upd_off["ok"] is True
    assert upd_off["data"]["config"]["ui_prefs"]["chart_motion"] is False

    upd = json.loads(bridge.dispatch("settings.update", json.dumps({"ui_prefs": {"chart_motion": True}})))
    assert upd["ok"] is True
    assert upd["data"]["config"]["ui_prefs"]["chart_motion"] is True

    reloaded_cfg = storage.load_config()
    validate_config(reloaded_cfg)
    assert reloaded_cfg["ui_prefs"]["chart_motion"] is True


def test_finance_profiles_create_switch_isolate_and_delete(tmp_path: Path) -> None:
    storage = _make_storage(tmp_path)
    bridge = AegisBridge(storage=storage)

    # Registrar un movimiento inicial en el perfil base
    base_tx = json.loads(
        bridge.dispatch(
            "treasury.save_tx",
            json.dumps(
                {
                    "kind": "income",
                    "amount_cents": 250_000,
                    "category": "general",
                    "concept": "Sueldo Nico",
                    "date": "2026-11-10",
                }
            ),
        )
    )
    assert base_tx["ok"] is True
    nico_base_count = len(base_tx["data"]["command_state"]["treasury"]["transactions"])

    # Crear perfil secundario "Finanzas Felipe" (limpio y activado)
    create_felipe = json.loads(
        bridge.dispatch(
            "treasury.profile.save",
            json.dumps(
                {
                    "name": "Finanzas Felipe",
                    "icon": "user",
                    "color": "#38BDF8",
                    "clone_current": False,
                    "switch_to": True,
                }
            ),
        )
    )
    assert create_felipe["ok"] is True
    felipe_id = create_felipe["data"]["profile_result"]["saved_id"]
    cs = create_felipe["data"]["command_state"]
    assert cs["treasury_profiles"]["active_id"] == felipe_id
    assert len(cs["treasury"]["transactions"]) == 0
    validate_command_state(cs)

    # Agregar contacto y gasto únicamente dentro de Finanzas Felipe
    save_contact = json.loads(
        bridge.dispatch(
            "treasury.contact.save",
            json.dumps({"name": "Proveedor Felipe", "bank": "Galicia", "alias_or_cbu": "felipe.ali"}),
        )
    )
    assert save_contact["ok"] is True
    felipe_tx = json.loads(
        bridge.dispatch(
            "treasury.save_tx",
            json.dumps(
                {
                    "kind": "expense",
                    "amount_cents": 45_000,
                    "category": "general",
                    "concept": "Factura Felipe",
                    "date": "2026-11-12",
                }
            ),
        )
    )
    assert felipe_tx["ok"] is True
    assert len(felipe_tx["data"]["command_state"]["treasury"]["transactions"]) == 1
    assert len(felipe_tx["data"]["command_state"]["treasury"]["contacts"]) == 1

    # Volver al perfil default: sus movimientos originales permanecen intactos sin mezclarse
    switch_default = json.loads(bridge.dispatch("treasury.profile.switch", json.dumps({"id": "default"})))
    assert switch_default["ok"] is True
    cs_def = switch_default["data"]["command_state"]
    assert cs_def["treasury_profiles"]["active_id"] == "default"
    assert len(cs_def["treasury"]["transactions"]) == nico_base_count
    assert all(c.get("name") != "Proveedor Felipe" for c in cs_def["treasury"].get("contacts", []))
    validate_command_state(cs_def)

    # Renombrar perfil default a "Finanzas Nico"
    rename_def = json.loads(
        bridge.dispatch(
            "treasury.profile.save",
            json.dumps({"id": "default", "name": "Finanzas Nico", "icon": "wallet", "color": "#34D399"}),
        )
    )
    assert rename_def["ok"] is True
    def_entry = next(p for p in rename_def["data"]["command_state"]["treasury_profiles"]["items"] if p["id"] == "default")
    assert def_entry["name"] == "Finanzas Nico"

    # Eliminar perfil Felipe
    del_felipe = json.loads(bridge.dispatch("treasury.profile.delete", json.dumps({"id": felipe_id})))
    assert del_felipe["ok"] is True
    assert len(del_felipe["data"]["command_state"]["treasury_profiles"]["items"]) == 1

    # No se puede eliminar el último perfil restante
    del_last = json.loads(bridge.dispatch("treasury.profile.delete", json.dumps({"id": "default"})))
    assert del_last["ok"] is False
    assert del_last["error"]["code"] == "MIN_REQUIRED"


def test_inflation_multiyear_history_and_sector_series_online_and_offline(tmp_path: Path) -> None:
    storage = _make_storage(tmp_path)
    bridge = AegisBridge(storage=storage)

    # 1) Offline fallback incluye >= 18 meses históricos y series mensuales en cada sector
    with patch("urllib.request.urlopen", side_effect=urllib.error.URLError("offline")):
        inf_off = json.loads(bridge.fetch_market_data(json.dumps({"kind": "inflation", "force": True})))
    assert inf_off["ok"] is True
    d_off = inf_off["data"]
    assert len(d_off["history"]) >= 18
    assert len(d_off["sectors"]) >= 6
    assert all(len(s.get("series", [])) >= 18 for s in d_off["sectors"])

    # 2) Respuesta online simulada con 30 meses de historia general + sectores INDEC (limit=37)
    mock_general = [{"fecha": f"202{4 + (i // 12)}-{(i % 12) + 1:02d}-28", "valor": 3.0 + ((i % 4) * 0.2)} for i in range(30)]
    mock_indec_rows = []
    idx_val = 100.0
    for i in range(28):
        dt = f"202{4 + (i // 12)}-{(i % 12) + 1:02d}-01"
        idx_val *= 1.032
        row: list[Any] = [dt] + [round(idx_val * (1.0 + col * 0.01), 2) for col in range(12)]
        mock_indec_rows.append(row)
    mock_indec = {"data": list(reversed(mock_indec_rows))}

    def fake_http_get(self: MarketDataService, url: str) -> Any:
        if "argentinadatos" in url:
            return mock_general
        if "datos.gob.ar" in url:
            return mock_indec
        return {}

    with patch.object(MarketDataService, "_http_get_json", fake_http_get):
        inf_on = json.loads(bridge.fetch_market_data(json.dumps({"kind": "inflation", "force": True})))

    assert inf_on["ok"] is True
    d_on = inf_on["data"]
    assert len(d_on["history"]) == 30
    assert len(d_on["items"]) == 12
    assert len(d_on["sectors"]) == 12
    assert len(d_on["sectors"][0]["series"]) >= 25
