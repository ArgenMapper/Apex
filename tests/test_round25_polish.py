from __future__ import annotations

import json
import shutil
import subprocess
from datetime import datetime
from pathlib import Path

from core.bridge import AegisBridge
from core.paths import AppPaths, DEFAULTS_DIR
from core.schemas import ensure_treasury_v7_defaults, validate_command_state
from core.storage import LocalJsonBackend


def _make_bridge(tmp_path: Path) -> tuple[LocalJsonBackend, AegisBridge]:
    paths = AppPaths.create(tmp_path)
    storage = LocalJsonBackend(paths=paths, defaults_dir=DEFAULTS_DIR)
    storage.initialize()
    return storage, AegisBridge(storage=storage, window=None, logger=None)


def test_r25_anti_flicker_touchpad_scroll_and_no_box_in_box_contracts() -> None:
    root = Path(__file__).resolve().parents[1]
    main_py = (root / "main.py").read_text(encoding="utf-8")
    styles_css = (root / "ui" / "styles.css").read_text(encoding="utf-8")
    treasury_js = (root / "ui" / "js" / "modules" / "treasury.js").read_text(encoding="utf-8")
    atlas_js = (root / "ui" / "js" / "modules" / "atlas.js").read_text(encoding="utf-8")
    tutorial_js = (root / "ui" / "js" / "modules" / "tutorial.js").read_text(encoding="utf-8")

    # 1. Estabilidad GPU Windows / display_prefs.json y restauración tras minimizar
    display_prefs_py = (root / "core" / "display_prefs.py").read_text(encoding="utf-8")
    assert "DirectCompositionVideoOverlays" in display_prefs_py
    assert "--disable-direct-composition" in display_prefs_py
    assert "build_chromium_flags" in main_py
    assert "AA_DontCreateNativeWidgetSiblings" in main_py
    assert "QWindowStateChangeEvent" in main_py
    assert "_keep_web_compositor_alive" in main_py
    assert "_finish_restore_paint" in main_py
    assert "def paintEvent(" in main_py

    # 2. Scroll horizontal touchpad en Movimientos del Mes + sin will-change: transform masivo
    assert ".treasury-table-wrap {\n  width: 100%;\n  max-width: 100%;\n  overflow-x: auto;" in styles_css.replace("\r\n", "\n")
    assert "overscroll-behavior-x: contain;" in styles_css
    assert ".fin-ledger-cat-body {\n  border-top: 1px solid var(--border-hairline);\n  padding: 4px 8px 8px;\n  max-width: 100%;\n  overflow-x: auto;" in styles_css.replace("\r\n", "\n")
    assert "will-change: transform;" not in styles_css[styles_css.find(".hub-3d-svg g"): styles_css.find(".hub-3d-svg g") + 320]

    # 3. Variación de Boletas sin cuadro dentro de cuadro ni doble título
    assert "buildObligationsComparisonSvg" in treasury_js
    assert "{ class: 'fin-chart-card', 'data-obl-comparison-chart': '1' }" in treasury_js
    assert "Variación de Boletas vs. Mes Anterior (" in treasury_js
    assert "Variación de Boletas: Mes Anterior vs. Actual" not in treasury_js

    # 4. Entretenimiento 4 vistas diferenciadas (Catálogo, En Curso, Vistas y favoritas, Ruleta) + Tutorial actualizado
    assert "data-media-view=\"catalog\"" not in atlas_js  # usa single quotes
    assert "'data-media-fullwidth-grid': '1'" in atlas_js
    assert "'data-media-watched-filter': '1'" in atlas_js
    assert "data-media-watching-queue" in atlas_js
    assert "renderMediaRouletteView" in atlas_js

    # 5. Modal de Categorías declara `const tr` antes de buildIncomeRulesConfigPanel (evita ReferenceError)
    open_cat_idx = treasury_js.find("export function openCustomCategoriesModal")
    cat_slice = treasury_js[open_cat_idx: open_cat_idx + 1200]
    assert "const tr = store.commandState?.treasury || {};" in cat_slice

    # 6. BI: Colchón de liquidez desacoplado de projectedMonthExp + Proyección fin de mes neta + KPI Proyección de gasto del mes
    assert "key: 'projected_spend'" in treasury_js
    assert "Proyección de gasto del mes" in treasury_js
    assert "projectedClosingBalanceCents" in treasury_js
    assert "const runwayMonthlyBurn = Math.max(\n    100,\n    avgHistMonthlyExpCents" in treasury_js.replace("\r\n", "\n")

    assert "ent-watching" in tutorial_js
    assert "Sin Cuotas (Libre)" in tutorial_js
    assert "Bruto vs. Neto" in tutorial_js


def test_r25_backend_flexible_loans_and_gross_tithe_schema(tmp_path: Path) -> None:
    storage, bridge = _make_bridge(tmp_path)

    # 1. Guardar préstamo flexible SIN cuotas fijas (total_installments = 0, monthly_payment_cents = 0)
    resp_flex = json.loads(
        bridge.dispatch(
            "treasury.config",
            json.dumps(
                {
                    "loans": [
                        {
                            "id": "loan_flex_banco",
                            "entity": "Banco Galicia Línea Abierta",
                            "principal_cents": 500_000_00,
                            "annual_rate_pct": 0,
                            "monthly_payment_cents": 0,
                            "remaining_balance_cents": 350_000_00,
                            "total_installments": 0,
                            "remaining_installments": 0,
                            "flexible_no_installments": True,
                            "amortization_system": "flexible",
                            "account_id": "Banco",
                        }
                    ]
                }
            ),
        )
    )
    assert resp_flex["ok"] is True
    saved_loan = storage.load_command_state()["treasury"]["loans"][0]
    assert saved_loan["flexible_no_installments"] is True
    assert saved_loan["total_installments"] == 0
    assert saved_loan["remaining_balance_cents"] == 350_000_00

    # 2. Reglas de ingreso con tithe_basis gross vs net y gross_amount_cents en tx y fijos
    resp_rules = json.loads(
        bridge.dispatch(
            "treasury.config",
            json.dumps(
                {
                    "income_rules": {
                        "fixed_salary": {"labor_salary": True, "base_budget": True, "fixed_coverage": True, "tithe": True, "tithe_basis": "gross"},
                        "other_fixed_income": {"labor_salary": False, "base_budget": True, "fixed_coverage": True, "tithe": True, "tithe_basis": "gross"},
                        "variable_activity": {"labor_salary": True, "base_budget": True, "fixed_coverage": True, "tithe": True, "tithe_basis": "net"},
                        "extraordinary": {"labor_salary": False, "base_budget": False, "fixed_coverage": False, "tithe": False, "tithe_basis": "net"},
                        "category_overrides": {},
                    },
                    "recurring_items": [
                        {
                            "id": "rec_rent",
                            "title": "Alquiler Cochera",
                            "kind": "income",
                            "amount_cents": 90_000_00,
                            "gross_amount_cents": 100_000_00,
                            "category": "general",
                            "income_class": "other_fixed_income",
                            "account_id": "Banco",
                            "day_of_month": 5,
                            "schedule_type": "day_of_month",
                            "business_day_ordinal": 1,
                            "weekday": 0,
                            "week_ordinal": 1,
                            "weekend_adjust": "none",
                            "auto_apply": False,
                        }
                    ],
                }
            ),
        )
    )
    assert resp_rules["ok"] is True

    resp_tx = json.loads(
        bridge.dispatch(
            "treasury.transaction.add",
            json.dumps(
                {
                    "kind": "income",
                    "amount_cents": 800_000_00,
                    "gross_amount_cents": 1_000_000_00,
                    "category": "salary",
                    "income_class": "fixed_salary",
                    "account_id": "Banco",
                    "concept": "Sueldo mensual",
                    "date": "2026-11-05",
                }
            ),
        )
    )
    assert resp_tx["ok"] is True
    st = storage.load_command_state()
    salary_tx = next(t for t in st["treasury"]["transactions"] if t.get("concept") == "Sueldo mensual")
    assert salary_tx["gross_amount_cents"] == 1_000_000_00
    ensure_treasury_v7_defaults(st["treasury"])
    validate_command_state(st)


def test_r25_js_math_tithe_gross_net_net_worth_and_biweekly_safe_cap() -> None:
    root = Path(__file__).resolve().parents[1]
    node_exe = shutil.which("node.exe") or r"C:\Program Files\nodejs\node.exe"
    assert Path(node_exe).exists()

    js_script = """
import fs from 'node:fs';
import { registerHooks } from 'node:module';
registerHooks({
  load(url, ctx, next) {
    if (url.startsWith('file:') && url.endsWith('.js')) {
      return { format: 'module', shortCircuit: true, source: fs.readFileSync(new URL(url), 'utf8') };
    }
    return next(url, ctx);
  },
});
globalThis.HTMLElement = class {};
globalThis.customElements = { get: () => true, define() {} };
globalThis.document = { body: { classList: { contains: () => false } }, createElement: () => ({}), createElementNS: () => ({}), documentElement: {} };

const { computeClassifiedMonthIncomes } = await import('./ui/js/modules/finances/income-rules.js');
const { computeNetWorthSummary } = await import('./ui/js/modules/finances/obligations-hub.js');
const { computeCycleSafeCapWindow, computeTotalPendingMonthCommitmentsCents } = await import('./ui/js/modules/finances/daily-tools.js');

const txs = [
  { id: 't1', kind: 'income', amount_cents: 80000000, gross_amount_cents: 100000000, category: 'salary', income_class: 'fixed_salary', date: '2026-11-05' },
  { id: 't2', kind: 'income', amount_cents: 9000000, gross_amount_cents: 10000000, category: 'general', income_class: 'other_fixed_income', date: '2026-11-06' },
  { id: 't3', kind: 'income', amount_cents: 7000000, category: 'variable_work', income_class: 'variable_activity', cashflow_log_id: 'cf1', date: '2026-11-07' },
];
const baseTr = {
  daily_cashflow_logs: [{ id: 'cf1', date: '2026-11-07', activity: 'Uber', gross_cents: 10000000, costs_cents: 3000000, net_cents: 7000000 }],
  income_rules: {
    fixed_salary: { labor_salary: true, base_budget: true, fixed_coverage: true, tithe: true, tithe_basis: 'net' },
    other_fixed_income: { labor_salary: false, base_budget: true, fixed_coverage: true, tithe: true, tithe_basis: 'net' },
    variable_activity: { labor_salary: true, base_budget: true, fixed_coverage: true, tithe: true, tithe_basis: 'net' },
    extraordinary: { labor_salary: false, base_budget: false, fixed_coverage: false, tithe: false, tithe_basis: 'net' },
  },
  migrations: { income_rules_v2: true },
};
const netCls = computeClassifiedMonthIncomes(txs, baseTr, '2026-11');

const grossTr = {
  ...baseTr,
  income_rules: {
    fixed_salary: { ...baseTr.income_rules.fixed_salary, tithe_basis: 'gross' },
    other_fixed_income: { ...baseTr.income_rules.other_fixed_income, tithe_basis: 'gross' },
    variable_activity: { ...baseTr.income_rules.variable_activity, tithe_basis: 'gross' },
    extraordinary: baseTr.income_rules.extraordinary,
  },
};
const grossCls = computeClassifiedMonthIncomes(txs, grossTr, '2026-11');

// Patrimonio Neto Real = Activos - Pasivos (incluyendo deuda flexible sin cuotas + cuotas + shared i_owe)
const nw = computeNetWorthSummary({
  liquidCents: 10000000,
  portfolioCents: 5000000,
  loans: [
    { id: 'l1', remaining_balance_cents: 4000000, total_installments: 0, remaining_installments: 0, flexible_no_installments: true, amortization_system: 'flexible' },
  ],
  installments: [{ id: 'i1', total_cuotas: 6, paid_cuotas: 2, cuota_cents: 500000 }],
  sharedDebts: [{ id: 'sd1', direction: 'i_owe', status: 'pending', amount_cents: 1000000 }],
  obligations: [{ id: 'o1', amount_cents: 1500000, status: 'pending', due_day: 25 }],
});

// Tope diario seguro: incluye ingresos fijos del ciclo (2026-11-10 -> quincenal termina 2026-11-15, semanal termina 2026-11-15)
const mockNow = new Date(2026, 10, 4); // Wed Nov 4 2026 -> semanal hasta Dom 08/11 (5 dias), quincenal hasta 15/11 (12 dias)
const cycleTr = {
  recurring_items: [
    { id: 'inc_wk1', kind: 'income', amount_cents: 20000000, schedule_type: 'day_of_month', day_of_month: 10, weekend_adjust: 'none' },
  ],
  obligations: [
    { id: 'ob_late', amount_cents: 5000000, status: 'pending', due_day: 28 },
  ],
  installments: [],
  loans: [{ id: 'l_q', monthly_payment_cents: 1000000, remaining_installments: 3, total_installments: 6 }],
  transactions: [],
};
const weeklyWin = computeCycleSafeCapWindow({ tr: cycleTr, cycleMode: 'weekly', liquidCents: 3000000, now: mockNow });
const biweeklyWithInc = computeCycleSafeCapWindow({ tr: cycleTr, cycleMode: 'biweekly', liquidCents: 3000000, includeFixedIncome: true, now: mockNow });
const biweeklyNoInc = computeCycleSafeCapWindow({ tr: cycleTr, cycleMode: 'biweekly', liquidCents: 3000000, includeFixedIncome: false, now: mockNow });
const pendingCommit = computeTotalPendingMonthCommitmentsCents({
  ym: '2026-11',
  obligations: cycleTr.obligations,
  loans: [
    ...cycleTr.loans,
    { id: 'l_flex', remaining_balance_cents: 9000000, total_installments: 0, flexible_no_installments: true, amortization_system: 'flexible' },
  ],
  transactions: [],
});

console.log(JSON.stringify({
  netTitheBase: netCls.titheBaseIncomeCents,
  grossTitheBase: grossCls.titheBaseIncomeCents,
  nw,
  weeklyDaily: weeklyWin.dailyCapCents,
  biweeklyWithIncDaily: biweeklyWithInc.dailyCapCents,
  biweeklyUpcomingInc: biweeklyWithInc.upcomingFixedIncomeCents,
  biweeklyNoIncDaily: biweeklyNoInc.dailyCapCents,
  pendingLoansMonthly: pendingCommit.pendingLoansCents,
}));
"""
    cp = subprocess.run([node_exe, "--input-type=module"], input=js_script, cwd=str(root), capture_output=True, text=True, check=True)
    res = json.loads(cp.stdout.strip().splitlines()[-1])

    # 1. Diezmo neto vs bruto en las 3 fuentes
    assert res["netTitheBase"] == 80000000 + 9000000 + 7000000
    assert res["grossTitheBase"] == 100000000 + 10000000 + 10000000

    # 2. Patrimonio Neto = Activos (15M) - Pasivos (4M flex + 2M cuotas + 1M debo = 7M) = 8M
    assert res["nw"]["assetsCents"] == 15000000
    assert res["nw"]["liabilitiesCents"] == 7000000
    assert res["nw"]["netWorthCents"] == 8000000
    assert res["nw"]["pendingBillsCents"] == 1500000

    # 3. Tope diario seguro quincenal incluye ingreso fijo programado el dia 10 (> semanal!)
    assert res["biweeklyUpcomingInc"] == 20000000
    assert res["biweeklyWithIncDaily"] > res["weeklyDaily"]
    assert res["biweeklyWithIncDaily"] > res["biweeklyNoIncDaily"]

    # 4. computeTotalPendingMonthCommitmentsCents toma monthly_payment_cents de prestamos c/cuota y excluye flexibles
    assert res["pendingLoansMonthly"] == 1000000


def test_step0_display_prefs_profiles_restart_and_idle_contracts(tmp_path: Path, monkeypatch) -> None:
    import json
    import sys
    from unittest.mock import patch
    from PySide6.QtWidgets import QApplication
    from core.display_prefs import build_chromium_flags, load_display_prefs, save_display_prefs
    from core.storage import LocalJsonBackend
    from core.paths import AppPaths
    from core.bridge import AegisBridge
    import logging
    import main as main_mod

    # 1. Fallback seguro ante display_prefs.json ausente o corrupto
    assert load_display_prefs(tmp_path) == {"version": 1, "gpu_mode": "standard_stable"}
    (tmp_path / "display_prefs.json").write_text("{CORRUPT JSON!!", encoding="utf-8")
    assert load_display_prefs(tmp_path) == {"version": 1, "gpu_mode": "standard_stable"}
    (tmp_path / "display_prefs.json").write_text(json.dumps({"gpu_mode": "unknown_xyz"}), encoding="utf-8")
    assert load_display_prefs(tmp_path) == {"version": 1, "gpu_mode": "standard_stable"}

    # 2. Tres perfiles Chromium y remoción de flags riesgosos
    std_flags = build_chromium_flags("--enable-gpu-rasterization --use-angle=gl", {"gpu_mode": "standard_stable"})
    assert "--enable-gpu-rasterization" not in std_flags
    assert "--disable-gpu-rasterization" in std_flags
    assert "--disable-accelerated-2d-canvas" in std_flags
    assert "--disable-gpu-shader-disk-cache" in std_flags
    assert "--disable-direct-composition" in std_flags
    assert "--use-angle=" not in std_flags

    d3d_flags = build_chromium_flags("", {"gpu_mode": "angle_d3d11"})
    assert "--use-angle=d3d11" in d3d_flags
    assert "--disable-direct-composition" in d3d_flags
    assert "--enable-gpu-rasterization" not in d3d_flags

    sw_flags = build_chromium_flags("", {"gpu_mode": "software_safe"})
    assert "--disable-gpu" in sw_flags
    assert "--disable-gpu-compositing" in sw_flags
    assert "--disable-direct-composition" in sw_flags

    # 3. Persistencia local en AegisBridge (nunca sync nube) + rechazo de modo inválido
    paths = AppPaths.create(tmp_path)
    storage = LocalJsonBackend(paths=paths, logger=logging.getLogger("test_step0"))
    storage.initialize()
    bridge = AegisBridge(storage=storage, window=None, logger=logging.getLogger("test_step0"))
    boot = json.loads(bridge.bootstrap())
    assert boot["ok"] is True
    assert boot["data"]["display_prefs"]["gpu_mode"] == "standard_stable"

    bad = json.loads(bridge.save_display_prefs(json.dumps({"gpu_mode": "bogus"})))
    assert bad["ok"] is False

    saved_res = json.loads(bridge.save_display_prefs(json.dumps({"gpu_mode": "angle_d3d11"})))
    assert saved_res["ok"] is True
    assert saved_res["data"]["display_prefs"]["gpu_mode"] == "angle_d3d11"
    assert load_display_prefs(tmp_path)["gpu_mode"] == "angle_d3d11"

    # 4. Reinicio seguro PyInstaller vs script + liberación de locks antes de startDetached
    _ = QApplication.instance() or QApplication(sys.argv)
    win = main_mod.AegisMainWindow(storage=storage, logger=logging.getLogger("test_step0"))
    try:
        events: list[str] = []
        win.set_restart_release_callback(lambda: events.append("released"))
        spawned: list[tuple[str, list[str]]] = []

        def _fake_detached(program: str, args: list[str]):
            events.append("spawned")
            spawned.append((program, list(args)))
            return (True, 4242)

        with patch.object(main_mod.QProcess, "startDetached", side_effect=_fake_detached), \
             patch.object(sys, "argv", ["main.py", "--smoke-flag"]), \
             patch.object(sys, "frozen", True, create=True), \
             patch.object(main_mod.QTimer, "singleShot", lambda _ms, _fn: events.append("quit_scheduled")):
            assert win.restart_application() is True
            assert events[:3] == ["released", "spawned", "quit_scheduled"]
            assert spawned[0][1] == ["--smoke-flag"]

        events.clear()
        spawned.clear()
        with patch.object(main_mod.QProcess, "startDetached", side_effect=_fake_detached), \
             patch.object(sys, "argv", ["main.py", "--dev"]), \
             patch.object(sys, "frozen", False, create=True), \
             patch.object(main_mod.QTimer, "singleShot", lambda _ms, _fn: events.append("quit_scheduled")):
            assert win.restart_application() is True
            assert spawned[0][1] == ["main.py", "--dev"]
    finally:
        win.close()

