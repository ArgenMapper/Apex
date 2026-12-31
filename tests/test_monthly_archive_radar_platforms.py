"""Tests para Archivo Mensual (rollover de saldo inicial + retrocompatibilidad),
separación del Radar 30d (Desarrollo vs Finanzas), cruce de plataformas Finanzas<->Entretenimiento
y limpieza de marcas de agua en capturas PNG."""

from __future__ import annotations

import json
from pathlib import Path

from core.bridge import AegisBridge
from core.paths import AppPaths
from core.schemas import strip_empty_optional_fields
from core.storage import LocalJsonBackend

PROJECT_ROOT = Path(__file__).resolve().parents[1]


def _make_bridge(tmp_path: Path) -> AegisBridge:
    paths = AppPaths.create(tmp_path / "apex_archive_test")
    storage = LocalJsonBackend(paths=paths, clean_seed=True)
    storage.initialize()
    return AegisBridge(storage=storage)


def test_monthly_archive_rollover_preserves_history_and_carries_opening_balance(tmp_path: Path) -> None:
    bridge = _make_bridge(tmp_path)

    # Configurar cuenta con saldo base 100.000 centavos ($1.000)
    res_acc = json.loads(bridge.dispatch("account.save", json.dumps({
        "id": "Banco",
        "name": "Banco Principal",
        "initial_cents": 100_000,
    })))
    assert res_acc["ok"] is True

    # Cargar movimientos en octubre y noviembre 2026
    txs = [
        {"kind": "income", "amount_cents": 500_000, "category": "general", "concept": "Sueldo Oct", "date": "2026-10-05", "account_id": "Banco"},
        {"kind": "expense", "amount_cents": 200_000, "category": "general", "concept": "Super Oct", "date": "2026-10-12", "account_id": "Banco"},
        {"kind": "income", "amount_cents": 600_000, "category": "general", "concept": "Sueldo Nov", "date": "2026-11-05", "account_id": "Banco"},
        {"kind": "expense", "amount_cents": 250_000, "category": "general", "concept": "Alquiler Nov", "date": "2026-11-10", "account_id": "Banco"},
        {"kind": "expense", "amount_cents": 50_000, "category": "general", "concept": "Compra Dic", "date": "2026-12-01", "account_id": "Banco"},
    ]
    for tx in txs:
        r = json.loads(bridge.dispatch("treasury.save_tx", json.dumps(tx)))
        assert r["ok"] is True, r

    # Rollover al ingresar a 2026-12
    roll = json.loads(bridge.dispatch("treasury.month.rollover", json.dumps({"target_ym": "2026-12"})))
    assert roll["ok"] is True, roll
    roll_data = roll["data"]
    assert roll_data["active_month"] == "2026-12"
    assert set(roll_data["archived_months"]) == {"2026-10", "2026-11"}
    # Arrastre esperado al 1° de Dic: 100k + (500k - 200k) + (600k - 250k) = 750.000 centavos
    assert roll_data["opening_balance_cents"] == 750_000
    assert roll_data["account_opening"]["Banco"] == 750_000

    # Ningún movimiento histórico fue borrado
    state = bridge._storage.load_command_state()
    non_deleted = [t for t in state["treasury"]["transactions"] if not t.get("deleted_at")]
    assert len(non_deleted) == 5

    # Verificar snapshots individuales guardados
    by_ym = {a["ym"]: a for a in state["treasury"]["monthly_archives"]}
    assert by_ym["2026-10"]["opening_balance_cents"] == 100_000
    assert by_ym["2026-10"]["closing_balance_cents"] == 400_000
    assert by_ym["2026-11"]["opening_balance_cents"] == 400_000
    assert by_ym["2026-11"]["closing_balance_cents"] == 750_000

    # Actualizar nota en noviembre preserva cifras y guarda nota
    note_res = json.loads(bridge.dispatch("treasury.month.update_note", json.dumps({
        "ym": "2026-11",
        "notes": "Buen control de gastos antes de diciembre.",
    })))
    assert note_res["ok"] is True
    assert note_res["data"]["archive"]["notes"] == "Buen control de gastos antes de diciembre."
    assert note_res["data"]["archive"]["closing_balance_cents"] == 750_000


def test_strip_empty_optional_fields_keeps_archive_retrocompatible() -> None:
    st = {
        "treasury": {
            "monthly_archives": [],
            "active_month": None,
        }
    }
    strip_empty_optional_fields(st)
    assert "monthly_archives" not in st["treasury"]
    assert "active_month" not in st["treasury"]


def test_ui_archive_moon_radar_separation_platform_bridge_and_no_watermarks() -> None:
    lottie_js = (PROJECT_ROOT / "ui" / "js" / "components" / "lottie-icon.js").read_text(encoding="utf-8")
    state_js = (PROJECT_ROOT / "ui" / "js" / "state.js").read_text(encoding="utf-8")
    hub_js = (PROJECT_ROOT / "ui" / "js" / "modules" / "hub-director.js").read_text(encoding="utf-8")
    vnext_css = (PROJECT_ROOT / "ui" / "vnext.css").read_text(encoding="utf-8")
    radar_js = (PROJECT_ROOT / "ui" / "js" / "modules" / "radar.js").read_text(encoding="utf-8")
    command_js = (PROJECT_ROOT / "ui" / "js" / "modules" / "command.js").read_text(encoding="utf-8")
    overview_js = (PROJECT_ROOT / "ui" / "js" / "modules" / "finances" / "vnext-overview.js").read_text(encoding="utf-8")
    atlas_js = (PROJECT_ROOT / "ui" / "js" / "modules" / "atlas.js").read_text(encoding="utf-8")
    treasury_js = (PROJECT_ROOT / "ui" / "js" / "modules" / "treasury.js").read_text(encoding="utf-8")

    # 1. Archivo Mensual + Lottie animado + Luna en la Tierra + Animación CSS
    assert "ARCHIVE_FOLDER_LOTTIE" in lottie_js and "archive_folder" in lottie_js
    assert "id: 'archive'" in state_js and "subTab: 'archive'" in state_js
    assert "id: 'fin-archive'" in hub_js and "subTab: 'archive'" in hub_js
    assert "@keyframes apexFolderPeek" in vnext_css

    # 2. Separación estricta Radar 30d (Desarrollo = growth, Finanzas = finance)
    assert "domain: 'finance'" in radar_js and "domain: 'growth'" in radar_js
    assert "scope: 'growth'" in command_js
    assert "scope: 'finance'" in overview_js and "buildCollapsibleRadarWidget" in overview_js

    # 3. Cruce plataformas Servicios de Finanzas <-> Entretenimiento
    assert "extractFinanceEntertainmentSubscriptions" in atlas_js
    assert "data-media-finance-subs" in atlas_js
    assert "data-obl-ent-bridge" in treasury_js
    assert "detectPlatformFromServiceName" in treasury_js

    # 4. Sin marcas de agua intrusivas en capturas PNG
    assert "Generado 100% offline con Apex" not in overview_js
    assert "Apex Wrapped · 100% Offline & Local-First" not in overview_js
