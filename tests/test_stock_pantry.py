"""Pruebas automatizadas — Finanzas: Stock y Despensa (7ª sección + 7ª luna + Driver.js).

Cubre:
1. Retrocompatibilidad de perfiles existentes sin `stock_inventory` (cero pérdida de datos).
2. Creación de ítem por unidades y por porcentaje, verificando que Liquidez NO se modifica sin gasto vinculado.
3. Vinculación opcional a Movimientos (`register_expense=True`) creando egreso real en cuentas.
4. Descuento de unidades (`-1`), movimiento de slider `%`, recálculo exacto de valor remanente,
   `consumption_log`, deshacer (`is_undo`), y persistencia real en disco.
5. Lista `Por reponer`, costo de reposición, ahorro frente a inflación (`replacement_unit_cost`),
   y botón `Reponer` (individual y en lote con promedio ponderado).
6. Integración UI: 7ª pestaña, 7ª luna en Hub Solar 3D, ícono animado `pantry_box`,
   píldora sutil en Panel Financiero y pasos de Driver.js en `tour.js`.
"""

from __future__ import annotations

import json
from pathlib import Path

from core.bridge import AegisBridge, compute_stock_item_value, compute_stock_metrics, is_stock_item_low
from core.paths import AppPaths
from core.storage import LocalJsonBackend

ROOT = Path(__file__).resolve().parent.parent


def _dispatch(bridge: AegisBridge, action: str, payload: dict) -> dict:
    res = json.loads(bridge.dispatch(action, json.dumps(payload)))
    assert res["ok"], f"{action} failed: {res}"
    return res["data"]


def test_stock_retrocompatibility_existing_profile(tmp_path: Path) -> None:
    """Un perfil guardado previamente sin `stock_inventory` carga y migra limpio sin perder movimientos."""
    paths = AppPaths.create(tmp_path / "legacy_profile")
    storage = LocalJsonBackend(paths, clean_seed=True)
    storage.initialize()
    bridge = AegisBridge(storage)

    # Cargar un ingreso real para tener liquidez previa
    _dispatch(
        bridge,
        "treasury.save_tx",
        {"kind": "income", "amount_cents": 500_000, "category": "salary", "concept": "Sueldo base", "date": "2026-11-01"},
    )

    # Simular archivo heredado en disco eliminando `stock_inventory` directamente
    state_path = paths.command_state_file
    raw = json.loads(state_path.read_text(encoding="utf-8"))
    raw["treasury"].pop("stock_inventory", None)
    for prof in raw.get("treasury_profiles", {}).get("items", []):
        if isinstance(prof.get("data"), dict):
            prof["data"].pop("stock_inventory", None)
    state_path.write_text(json.dumps(raw), encoding="utf-8")

    # Recargar desde disco
    reloaded_storage = LocalJsonBackend(paths)
    reloaded_state = reloaded_storage.load_command_state()
    inv = reloaded_state["treasury"].get("stock_inventory")
    assert isinstance(inv, dict)
    assert inv["items"] == []
    assert inv["consumption_log"] == []
    assert "Comida / Despensa" in inv["categories"]
    # Verificar que el movimiento previo sigue intacto
    assert len(reloaded_state["treasury"]["transactions"]) == 1
    assert reloaded_state["treasury"]["transactions"][0]["amount_cents"] == 500_000


def test_stock_units_percent_consume_undo_and_liquidity_isolation(tmp_path: Path) -> None:
    """Crear ítems en ambos modos, consumir, deshacer, persistir en disco y jamás alterar Liquidez."""
    paths = AppPaths.create(tmp_path / "stock_iso")
    storage = LocalJsonBackend(paths, clean_seed=True)
    storage.initialize()
    bridge = AegisBridge(storage)

    # Saldo inicial líquido = $100.000 (10_000_000 cents)
    tx_res = _dispatch(
        bridge,
        "treasury.save_tx",
        {"kind": "income", "amount_cents": 10_000_000, "category": "salary", "concept": "Ingreso", "date": "2026-11-01"},
    )
    initial_liquidity = tx_res["economy"]["treasury_summary"]["balance_cents"]
    assert initial_liquidity == 10_000_000

    # 1) Crear ítem por Unidades (Ramen: 6 paquetes a $6000, reposición $1300/u, mínimo 2) SIN gasto vinculado
    ramen_res = _dispatch(
        bridge,
        "treasury.stock.save",
        {
            "name": "Ramen",
            "category": "Comida / Despensa",
            "mode": "units",
            "unit_label": "paquetes",
            "initial_qty": 6,
            "remaining_qty": 6,
            "total_cost": 6000,
            "replacement_unit_cost": 1300,
            "min_threshold": 2,
        },
    )
    ramen_id = ramen_res["item"]["id"]
    assert ramen_res["linked_tx"] is None
    assert ramen_res["economy"]["treasury_summary"]["balance_cents"] == initial_liquidity

    # 2) Crear ítem por Porcentaje (Sal: 100% a $2000, reposición $2500, mínimo 20%) SIN gasto vinculado
    sal_res = _dispatch(
        bridge,
        "treasury.stock.save",
        {
            "name": "Sal fina",
            "category": "Comida / Despensa",
            "mode": "percent",
            "total_cost": 2000,
            "replacement_unit_cost": 2500,
            "remaining_pct": 100,
            "min_threshold": 20,
        },
    )
    sal_id = sal_res["item"]["id"]
    assert sal_res["linked_tx"] is None
    assert sal_res["economy"]["treasury_summary"]["balance_cents"] == initial_liquidity
    assert sal_res["economy"]["stock_summary"]["stock_valuated_total"] == 8000.0
    # Ahorro por stockeo: Ramen (1300-1000)*6 = 1800 + Sal (2500-2000)*1.0 = 500 => 2300
    assert sal_res["economy"]["stock_summary"]["stock_inflation_savings"] == 2300.0

    # 3) Descontar 1 unidad de Ramen -> queda 5 ($5000), consumo $1000
    adj1 = _dispatch(bridge, "treasury.stock.adjust", {"id": ramen_id, "delta_qty": -1})
    assert adj1["item"]["remaining_qty"] == 5.0
    assert compute_stock_item_value(adj1["item"]) == 5000.0
    assert adj1["delta_value"] == -1000.0
    assert adj1["economy"]["stock_summary"]["stock_monthly_consumed"] == 1000.0

    # 4) Mover slider de Sal de 100% a 60% -> queda $1200, consumo adicional $800 (total $1800)
    adj2 = _dispatch(bridge, "treasury.stock.adjust", {"id": sal_id, "remaining_pct": 60})
    assert adj2["item"]["remaining_pct"] == 60.0
    assert compute_stock_item_value(adj2["item"]) == 1200.0
    assert adj2["delta_value"] == -800.0
    assert adj2["economy"]["stock_summary"]["stock_valuated_total"] == 6200.0
    assert adj2["economy"]["stock_summary"]["stock_monthly_consumed"] == 1800.0
    assert adj2["economy"]["stock_summary"]["stock_autonomy_days"] > 0.0

    # 5) Deshacer último descuento en Ramen (ej. Deshacer 5s)
    adj_undo = _dispatch(bridge, "treasury.stock.adjust", {"id": ramen_id, "delta_qty": 1, "is_undo": True})
    assert adj_undo["item"]["remaining_qty"] == 6.0
    assert adj_undo["economy"]["stock_summary"]["stock_monthly_consumed"] == 800.0

    # 6) Persistencia real en disco: nueva instancia lee exactamente lo mismo y Liquidez sigue intacta
    fresh_storage = LocalJsonBackend(paths)
    persisted = fresh_storage.load_command_state()
    items = persisted["treasury"]["stock_inventory"]["items"]
    logs = persisted["treasury"]["stock_inventory"]["consumption_log"]
    assert len(items) == 2
    assert any(e["type"] == "purchase" and e["item_id"] == ramen_id for e in logs)
    assert any(e["type"] == "consume" and e["item_id"] == sal_id and e["delta_value"] == 800.0 for e in logs)
    metrics_reloaded = compute_stock_metrics(persisted["treasury"])
    assert metrics_reloaded["stock_valuated_total"] == 7200.0
    assert adj_undo["economy"]["treasury_summary"]["balance_cents"] == initial_liquidity


def test_stock_low_list_restock_weighted_avg_and_optional_expense_link(tmp_path: Path) -> None:
    """Verifica lista Por reponer, reposición con costo promedio ponderado y toggle opcional a Movimientos."""
    paths = AppPaths.create(tmp_path / "stock_restock")
    storage = LocalJsonBackend(paths, clean_seed=True)
    storage.initialize()
    bridge = AegisBridge(storage)

    _dispatch(
        bridge,
        "treasury.save_tx",
        {"kind": "income", "amount_cents": 5_000_000, "category": "salary", "concept": "Ingreso", "date": "2026-11-01"},
    )

    # Crear aceite (percent) en 15% (debajo del mínimo 20%) y café (units) en 1/5 (en mínimo 1)
    aceite = _dispatch(
        bridge,
        "treasury.stock.save",
        {
            "name": "Aceite de oliva",
            "category": "Comida / Despensa",
            "mode": "percent",
            "total_cost": 4000,
            "remaining_pct": 15,
            "min_threshold": 20,
        },
    )["item"]
    cafe = _dispatch(
        bridge,
        "treasury.stock.save",
        {
            "name": "Café molido",
            "category": "Bebidas / Infusiones",
            "mode": "units",
            "unit_label": "paquetes",
            "initial_qty": 5,
            "remaining_qty": 1,
            "total_cost": 5000,
            "min_threshold": 1,
        },
    )["item"]

    assert is_stock_item_low(aceite) is True
    assert is_stock_item_low(cafe) is True

    # Verificar métricas Por reponer: aceite $4000 + cafe (4 paquetes * $1000) $4000 = $8000
    state_now = storage.load_command_state()
    m_before = compute_stock_metrics(state_now["treasury"])
    assert m_before["low_stock_count"] == 2
    assert m_before["stock_restock_cost"] == 8000.0

    # Reponer ambos EN LOTE con costo nuevo (aceite $4500, café +4 paquetes a $4800) Y con register_expense=True
    restock_res = _dispatch(
        bridge,
        "treasury.stock.restock",
        {
            "items": [
                {"id": aceite["id"], "cost": 4500},
                {"id": cafe["id"], "add_qty": 4, "cost": 4800},
            ],
            "register_expense": True,
            "expense_category": "survival",
        },
    )
    assert restock_res["total_restock_cost"] == 9300.0
    assert restock_res["linked_tx"] is not None
    assert restock_res["linked_tx"]["amount_cents"] == 930_000
    # Liquidez bajó exactamente $9.300 porque el usuario activó el toggle
    assert restock_res["economy"]["treasury_summary"]["balance_cents"] == 5_000_000 - 930_000

    # Promedio ponderado:
    # - Café tenía 1 u. ($1000) + 4 u. ($4800) => 5 u. valuadas en $5800 exactos
    # - Aceite tenía 15% de $4000 ($600) + recarga $4500 => 100% valuado en $5100
    updated_map = {it["id"]: it for it in restock_res["items"]}
    assert updated_map[cafe["id"]]["remaining_qty"] == 5.0
    assert compute_stock_item_value(updated_map[cafe["id"]]) == 5800.0
    assert updated_map[aceite["id"]]["remaining_pct"] == 100.0
    assert compute_stock_item_value(updated_map[aceite["id"]]) == 5100.0
    assert restock_res["economy"]["stock_summary"]["low_stock_count"] == 0


def test_stock_ui_moon_lottie_and_driver_tour_integration() -> None:
    """Comprueba integración completa en UI: 7ª pestaña, 7ª luna, ícono pantry_box, Panel y Driver.js."""
    stock_js = (ROOT / "ui" / "js" / "modules" / "finances" / "stock.js").read_text(encoding="utf-8")
    overview_js = (ROOT / "ui" / "js" / "modules" / "finances" / "vnext-overview.js").read_text(encoding="utf-8")
    state_js = (ROOT / "ui" / "js" / "state.js").read_text(encoding="utf-8")
    hub_js = (ROOT / "ui" / "js" / "modules" / "hub-director.js").read_text(encoding="utf-8")
    tour_js = (ROOT / "ui" / "js" / "modules" / "tour.js").read_text(encoding="utf-8")
    lottie_js = (ROOT / "ui" / "js" / "components" / "lottie-icon.js").read_text(encoding="utf-8")
    lottie_reg = (ROOT / "ui" / "assets" / "lottie" / "lottie-registry.js").read_text(encoding="utf-8")

    # Cero <select> nativo, cero clip-path, cero innerHTML en el código de stock.js
    assert "h('select'" not in stock_js
    assert 'createElement("select")' not in stock_js
    assert "createElement('select')" not in stock_js
    assert ".innerHTML" not in stock_js
    assert "clipPath" not in stock_js
    assert "confine: true" in stock_js

    # 7ª pestaña en state.js y píldora discreta en Panel Financiero
    assert "id: 'stock'" in state_js
    assert "data-fin-overview-stock-pill" in overview_js

    # 7ª luna en Hub Solar 3D
    assert "id: 'fin-stock'" in hub_js
    assert "subTab: 'stock'" in hub_js

    # Ícono Lottie único y pausado en software_safe
    assert "PANTRY_BOX_LOTTIE" in lottie_js
    assert "pantry: 'pantry_box'" in lottie_js
    assert "gpu-software-safe" in lottie_js

    # Los 6 pasos nuevos de Despensa y Stock en Driver.js en el nuevo orden
    for step_id in (
        "finance.stock.nav",
        "finance.stock.kpis",
        "finance.stock.modes",
        "finance.stock.restock",
        "finance.stock.collection",
        "finance.stock.durable",
    ):
        assert f"id: '{step_id}'" in tour_js

    # Nuevo orden exacto de las 7 pestañas en state.js y lunas en hub-director.js
    expected_view_ids = ["wallet", "movements", "obligations", "stock", "church", "budget", "inflation"]
    positions = [state_js.index(f"id: '{vid}'") for vid in expected_view_ids]
    assert positions == sorted(positions), f"Orden incorrecto en state.js: {positions}"

    expected_moons = ["fin-panel", "fin-movements", "fin-obligations", "fin-stock", "fin-tithe", "fin-budgets", "fin-inflation"]
    moon_positions = [hub_js.index(f"id: '{mid}'") for mid in expected_moons]
    assert moon_positions == sorted(moon_positions), f"Orden incorrecto de lunas en hub-director.js: {moon_positions}"

    # Orden del tutorial Driver.js: obligaciones -> stock -> iglesia -> presupuesto -> inflacion
    tour_order = [
        tour_js.index("id: 'finance.obligations.bills'"),
        tour_js.index("id: 'finance.stock.nav'"),
        tour_js.index("id: 'finance.church'"),
        tour_js.index("id: 'finance.budget.limits'"),
        tour_js.index("id: 'finance.inflation'"),
    ]
    assert tour_order == sorted(tour_order), f"Orden incorrecto en tour.js: {tour_order}"


def test_stock_v2_migration_percent_restock_entertainment_durables_and_networth(tmp_path: Path) -> None:
    """Valida migración retrocompatible v2, reposición %, vínculo Entretenimiento, bienes durables y patrimonio."""
    paths = AppPaths.create(tmp_path / "stock_v2_full")
    storage = LocalJsonBackend(paths, clean_seed=True)
    storage.initialize()
    bridge = AegisBridge(storage)

    # 1) Migración retrocompatible: inyectar ítems heredados sin `kind` (Kaguya Sama Vol 1 + Juego de mesa + CIF 15%)
    raw = json.loads(paths.command_state_file.read_text(encoding="utf-8"))
    raw["treasury"]["stock_inventory"] = {
        "categories": ["Comida / Despensa", "Limpieza", "Libros"],
        "items": [
            {
                "id": "legacy-manga-1",
                "name": "Kaguya Sama - Vol 1",
                "category": "Libros",
                "mode": "units",
                "unit_label": "unidades",
                "initial_qty": 1,
                "remaining_qty": 1,
                "remaining_pct": 100,
                "total_cost": 12500,
                "min_threshold": 1,
            },
            {
                "id": "legacy-bg-1",
                "name": "Catan",
                "category": "Juegos de mesa",
                "mode": "units",
                "unit_label": "unidades",
                "initial_qty": 1,
                "remaining_qty": 1,
                "remaining_pct": 100,
                "total_cost": 45000,
                "min_threshold": 0,
            },
            {
                "id": "legacy-cif-1",
                "name": "CIF Crema",
                "category": "Limpieza",
                "mode": "percent",
                "unit_label": "%",
                "initial_qty": 100,
                "remaining_qty": 15,
                "remaining_pct": 15,
                "total_cost": 3000,
                "min_threshold": 20,
            },
        ],
        "consumption_log": [],
    }
    paths.command_state_file.write_text(json.dumps(raw), encoding="utf-8")

    migrated = LocalJsonBackend(paths).load_command_state()
    by_id = {it["id"]: it for it in migrated["treasury"]["stock_inventory"]["items"]}
    assert by_id["legacy-manga-1"]["kind"] == "collection"
    assert by_id["legacy-bg-1"]["kind"] == "collection"
    assert by_id["legacy-cif-1"]["kind"] == "consumable"
    assert by_id["legacy-manga-1"]["total_cost"] == 12500
    assert is_stock_item_low(by_id["legacy-cif-1"]) is True
    assert is_stock_item_low(by_id["legacy-manga-1"]) is False

    # 2) Reposición en ítems con nivel %: (a) sumar envase cerrado +1 y (b) recargar al 100% persistiendo en disco
    bridge2 = AegisBridge(LocalJsonBackend(paths))
    r_spare = _dispatch(
        bridge2,
        "treasury.stock.restock",
        {"id": "legacy-cif-1", "restock_action": "add_spare", "cost": 3500},
    )
    assert r_spare["items"][0]["sealed_spares"] == 1
    assert r_spare["items"][0]["remaining_pct"] == 15.0
    r_open = _dispatch(bridge2, "treasury.stock.open_spare", {"id": "legacy-cif-1"})
    assert r_open["item"]["sealed_spares"] == 0
    assert r_open["item"]["remaining_pct"] == 100.0
    # Bajar de nuevo a 10% y recargar directo al 100% con nuevo precio
    _dispatch(bridge2, "treasury.stock.adjust", {"id": "legacy-cif-1", "remaining_pct": 10})
    r_refill = _dispatch(bridge2, "treasury.stock.restock", {"id": "legacy-cif-1", "restock_action": "refill", "cost": 4000})
    assert r_refill["items"][0]["remaining_pct"] == 100.0
    assert compute_stock_item_value(r_refill["items"][0]) >= 4000.0

    # 3) Conexión bidireccional Colección y Ocio <-> Entretenimiento
    r_col_new = _dispatch(
        bridge2,
        "treasury.stock.save",
        {
            "name": "Dune Edición Coleccionista",
            "kind": "collection",
            "category": "Libros",
            "total_cost": 28000,
            "estimated_value": 32000,
            "condition": "sealed",
            "add_to_entertainment": True,
        },
    )
    ent_id = r_col_new["item"]["linked_entertainment_id"]
    assert ent_id is not None
    # Importar otra obra creada en Entretenimiento hacia Colección y Ocio
    _dispatch(
        bridge2,
        "media.sync",
        {
            "media_tracker": {
                "initialized": True,
                "items": [
                    {"id": ent_id, "title": "Dune Edición Coleccionista", "kind": "book"},
                    {"id": "ent-bg-99", "title": "Wingspan", "kind": "boardgame", "notes": "Edición base"},
                ],
            }
        },
    )
    r_imp = _dispatch(
        bridge2,
        "treasury.stock.import_entertainment",
        {"entries": [{"entertainment_id": "ent-bg-99", "total_cost": 65000, "estimated_value": 70000}]},
    )
    assert len(r_imp["imported_items"]) == 1
    assert r_imp["imported_items"][0]["linked_entertainment_id"] == "ent-bg-99"
    assert r_imp["imported_items"][0]["category"] == "Juegos de mesa"

    # 4) Bienes Durables: valor estimado editable sin amortización forzada, seguro, mantenimiento y Dar de baja
    r_dur = _dispatch(
        bridge2,
        "treasury.stock.save",
        {
            "name": "MacBook Air M3",
            "kind": "durable",
            "category": "Tecnología / PC",
            "total_cost": 1_500_000,
            "estimated_value": 1_450_000,
            "purchase_date": "2025-06-15",
            "condition": "excellent",
            "valuation_mode": "manual",
            "insurance": {"enabled": True, "insurer": "Sura", "cost": 18000, "period": "monthly", "expires_at": "2026-12-10"},
        },
    )
    dur_id = r_dur["item"]["id"]
    r_mnt = _dispatch(
        bridge2,
        "treasury.stock.maintenance.add",
        {"id": dur_id, "kind": "service", "concept": "Limpieza técnica", "cost": 24000, "register_expense": False},
    )
    sm = r_mnt["economy"]["stock_summary"]
    assert sm["insured_count"] == 1
    assert sm["monthly_insurance_cost"] == 18000.0
    assert sm["annual_maintenance_cost"] == 24000.0
    assert sm["monthly_ownership_cost"] == 20000.0
    # Liquidez sigue en 0 (nunca contaminada por stock ni bienes)
    assert r_mnt["economy"]["treasury_summary"]["balance_cents"] == 0
    assert sm["durables_total"] == 1_450_000.0
    assert sm["collection_total"] == 12500 + 45000 + 32000 + 70000

    # Dar de baja por venta con registro de ingreso en Movimientos
    r_ret = _dispatch(
        bridge2,
        "treasury.stock.retire",
        {"id": dur_id, "reason": "sold", "sold_amount": 1_400_000, "register_income": True},
    )
    assert r_ret["item"]["status"] == "sold"
    assert r_ret["economy"]["stock_summary"]["durables_total"] == 0.0
    assert r_ret["economy"]["treasury_summary"]["balance_cents"] == 140_000_000

