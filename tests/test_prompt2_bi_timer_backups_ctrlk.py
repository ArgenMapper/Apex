"""Tests de Prompt 2:
- 3 KPIs nuevos de BI Personal (Patrimonio Financiero Neto Real, Patrimonio Total Real, Carga de Pasivos y semáforo)
- Acumulación de minutos reales del Temporizador de Enfoque en tarea y objetivo/campaña
- Backups automáticos rotativos (máx. 7 días) + restauración segura con punto pre_restore
- Calibración p95 (>32ms + gracia 2.5s), Ctrl+K cruzado y fixes visuales.
"""

from __future__ import annotations

import json
from pathlib import Path

from core.bridge import AegisBridge, compute_bi_solvency_metrics
from core.paths import AppPaths
from core.storage import LocalJsonBackend

ROOT = Path(__file__).resolve().parents[1]


def _dispatch(bridge: AegisBridge, action: str, payload: dict | None = None) -> dict:
    raw = bridge.dispatch(action, json.dumps(payload or {}))
    res = json.loads(raw)
    assert res["ok"] is True, f"Action {action} failed: {res}"
    return res["data"]


def test_bi_solvency_3_kpis_exact_formulas_and_semaphores() -> None:
    """Verifica fórmulas exactas de Patrimonio Financiero Neto Real, Patrimonio Total Real y Carga de Pasivos."""
    treasury = {
        "accounts": [
            {"id": "acc-1", "name": "Banco", "initial_balance_cents": 10_000_000, "archived": False},  # $100.000
        ],
        "transactions": [
            {"id": "t1", "kind": "income", "amount_cents": 5_000_000, "account_id": "acc-1", "date": "2026-11-05", "deleted_at": None},  # +$50.000 -> Liquidez $150.000
        ],
        "investments": [
            {"id": "inv-1", "name": "CEDEAR", "current_value_cents": 5_000_000},  # $50.000
        ],
        "loans": [
            {"id": "ln-1", "remaining_cents": 2_000_000},  # $20.000 deuda activa
        ],
        "installments": [
            {"id": "ins-1", "total_cuotas": 6, "paid_cuotas": 4, "cuota_cents": 500_000},  # 2x$5.000 = $10.000 deuda activa
        ],
        "shared_debts": [
            {"id": "sd-1", "direction": "i_owe", "status": "pending", "amount_cents": 500_000},  # $5.000
        ],
        "obligations": [
            {"id": "ob-1", "name": "Luz", "status": "pending", "amount_cents": 1_000_000},  # $10.000 servicio adeudado
            {"id": "ob-2", "name": "Internet", "status": "paid", "paid_ym": "2026-11", "amount_cents": 800_000},  # pagado -> no suma
        ],
        "recurring_items": [
            {"id": "rec-1", "title": "Alquiler", "kind": "expense", "amount_cents": 500_000},  # $5.000 fijo no registrado
        ],
        "stock_inventory": {
            "items": [
                {"id": "s1", "name": "Yerba", "kind": "consumable", "mode": "units", "initial_qty": 2, "remaining_qty": 2, "total_cost": 10_000, "status": "active"},  # $10.000
                {"id": "s2", "name": "Catan", "kind": "collection", "mode": "units", "initial_qty": 1, "remaining_qty": 1, "total_cost": 40_000, "estimated_value": 45_000, "status": "active"},  # $45.000
                {"id": "s3", "name": "Notebook", "kind": "durable", "mode": "units", "initial_qty": 1, "remaining_qty": 1, "total_cost": 800_000, "valuation_mode": "usd", "valuation_usd_amount": 1000, "valuation_usd_source": "blue", "valuation_condition_mult": 0.8, "status": "active"},  # 1000 * 1200 * 0.8 = $960.000
            ],
            "consumption_log": [],
        },
    }

    m = compute_bi_solvency_metrics(treasury, anchor_ym="2026-11", usd_rates={"blue": 1200.0, "mep": 1200.0, "oficial": 1000.0})
    # Liquidez = $150.000 (15_000_000), Portafolio = $50.000 (5_000_000)
    assert m["liquidity_cents"] == 15_000_000
    assert m["portfolio_cents"] == 5_000_000
    # Deudas activas = $20.000 + $10.000 + $5.000 = $35.000 (3_500_000)
    assert m["active_debts_cents"] == 3_500_000
    # Servicios/fijos adeudados = $10.000 (Luz) + $5.000 (Alquiler) = $15.000 (1_500_000)
    assert m["pending_obligations_cents"] == 1_500_000
    assert m["total_liabilities_cents"] == 5_000_000

    # KPI 1: Patrimonio Financiero Neto Real = 150k + 50k - 50k = 150k (15_000_000)
    assert m["net_real_financial_worth_cents"] == 15_000_000

    # Bienes físicos = 10k + 45k + 960k = 1.015k (101_500_000)
    assert m["consumables_cents"] == 1_000_000
    assert m["collection_cents"] == 4_500_000
    assert m["durables_cents"] == 96_000_000
    # KPI 2: Patrimonio Total Real = 150k + 1.015k = 1.165k (116_500_000)
    assert m["total_real_worth_cents"] == 116_500_000

    # KPI 3: Carga de Pasivos = 50k / 150k = 33.3% -> Holgado (<= 35%)
    assert m["liability_pct_of_liquidity"] == 33.3
    assert m["liability_per_100_liquid"] == 33.3
    assert m["solvency_status"] == "holgado"

    # Subir deudas a 60% -> Atención
    treasury["loans"][0]["remaining_cents"] = 6_000_000  # Pasivos = $90.000 / $150.000 = 60%
    m_warn = compute_bi_solvency_metrics(treasury, anchor_ym="2026-11")
    assert m_warn["liability_pct_of_liquidity"] == 60.0
    assert m_warn["solvency_status"] == "atencion"

    # Subir deudas a >75% -> Exigido
    treasury["loans"][0]["remaining_cents"] = 10_000_000  # Pasivos = $130.000 / $150.000 = 86.7%
    m_bad = compute_bi_solvency_metrics(treasury, anchor_ym="2026-11")
    assert m_bad["solvency_status"] == "exigido"


def test_focus_timer_accumulates_minutes_on_task_and_linked_objective(tmp_path: Path) -> None:
    """Completar/detener el temporizador suma minutos reales en la tarea y en el objetivo/campaña asociada."""
    paths = AppPaths.create(tmp_path / "focus_timer")
    storage = LocalJsonBackend(paths, clean_seed=True)
    storage.initialize()
    bridge = AegisBridge(storage)

    state0 = storage.load_command_state()
    camp_id = state0["campaigns"]["items"][0]["id"]

    # Crear tarea vinculada a la campaña activa
    created = _dispatch(
        bridge,
        "task.create",
        {
            "title": "Estudiar Modelos de Solvencia",
            "category": "daily",
            "difficulty": "medium",
            "attribute": "intellect",
            "campaign_id": camp_id,
        },
    )["task"]

    r1 = _dispatch(bridge, "task.add_focus_minutes", {"task_id": created["id"], "minutes": 25})
    assert r1["total_focus_minutes"] == 25
    assert r1["campaign"]["focus_minutes"] == 25

    r2 = _dispatch(bridge, "task.add_focus_minutes", {"task_id": created["id"], "minutes": 25})
    assert r2["total_focus_minutes"] == 50

    reloaded = LocalJsonBackend(paths).load_command_state()
    reloaded_task = next(t for t in reloaded["tasks"] if t["id"] == created["id"])
    reloaded_camp = next(c for c in reloaded["campaigns"]["items"] if c["id"] == camp_id)
    assert reloaded_task["focus_minutes"] == 50
    assert reloaded_camp["focus_minutes"] == 50


def test_daily_rotating_backups_max_7_and_safe_restore_with_pre_restore(tmp_path: Path) -> None:
    """Rotación diaria conserva máximo 7 días y restaurar crea pre_restore sin perder datos."""
    paths = AppPaths.create(tmp_path / "daily_backups")
    storage = LocalJsonBackend(paths, clean_seed=True)
    storage.initialize()
    bridge = AegisBridge(storage)

    # Crear una tarea inicial y guardar respaldo del día 2026-11-10
    _dispatch(bridge, "task.create", {"title": "Tarea del día 10", "category": "daily", "difficulty": "low", "attribute": "discipline"})
    for day in range(1, 11):
        dkey = f"2026-11-{day:02d}"
        storage.ensure_daily_rotating_backup(date_key=dkey, force=True, max_days=7)

    # Verificar que solo quedan 7 carpetas YYYY-MM-DD más recientes (incluye el backup automático de hoy)
    daily_folders = sorted(
        p.name for p in paths.backups_dir.iterdir()
        if p.is_dir() and storage._DAILY_FOLDER_RE.match(p.name)
    )
    assert len(daily_folders) == 7
    assert "2026-11-10" in daily_folders
    assert "2026-11-01" not in daily_folders
    assert "2026-11-02" not in daily_folders

    # Agregar una tarea NUEVA después del día 10
    _dispatch(bridge, "task.create", {"title": "Tarea posterior", "category": "daily", "difficulty": "low", "attribute": "finance"})
    titles_before = {t["title"] for t in storage.load_command_state()["tasks"]}
    assert "Tarea posterior" in titles_before

    # Restaurar el respaldo del día 2026-11-10 vía bridge
    res = _dispatch(bridge, "backups.daily.restore", {"folder_name": "2026-11-10"})
    assert res["restored_from"] == "2026-11-10"
    pre_folder = res["pre_restore_folder"]
    assert pre_folder.startswith("pre_restore_")
    assert (paths.backups_dir / pre_folder / "command_state.json").exists()

    # El estado restaurado vuelve a tener exactamente lo del día 10
    titles_after = {t["title"] for t in storage.load_command_state()["tasks"]}
    assert "Tarea del día 10" in titles_after
    assert "Tarea posterior" not in titles_after

    # Y el punto pre_restore conserva la tarea posterior (0 pérdida de datos)
    pre_state = json.loads((paths.backups_dir / pre_folder / "command_state.json").read_text(encoding="utf-8"))
    assert "Tarea posterior" in {t["title"] for t in pre_state["tasks"]}


def test_prompt2_ui_contracts_p95_ctrlk_and_no_duplicate_privacy() -> None:
    """Valida calibración p95 (>32ms + gracia 2.5s), Ctrl+K cruzado y fixes visuales."""
    motion_js = (ROOT / "ui" / "js" / "core" / "motion.js").read_text(encoding="utf-8")
    assert "this._currentP95 > 32" in motion_js
    assert "notifyRouteChange" in motion_js
    assert "2500" in motion_js

    overview_js = (ROOT / "ui" / "js" / "modules" / "finances" / "vnext-overview.js").read_text(encoding="utf-8")
    assert "data-fin-privacy-toggle" not in overview_js
    assert "openMonthlyClosingModal" in overview_js
    assert "data-fin-monthly-closing-btn" in overview_js

    app_js = (ROOT / "ui" / "js" / "app.js").read_text(encoding="utf-8")
    assert "data-sidebar-module-subtitle" in app_js
    assert "Anotador de Truco" in app_js
    assert "Anotador de Generala" in app_js
    assert "Abrir Cierre del mes" in app_js
    assert "Dividir cuenta (Vaquita)" in app_js
    assert "openFriendProfileModal" in app_js
