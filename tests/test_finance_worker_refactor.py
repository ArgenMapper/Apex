from __future__ import annotations

import base64
import io
import json
import zipfile
from pathlib import Path

from core.bridge import AegisBridge, is_business_day_ar, resolve_recurring_date_for_ym
from core.paths import AppPaths, DEFAULTS_DIR
from core.schemas import validate_command_state
from core.storage import LocalJsonBackend
from core.xlsx_export import build_finance_workbook_bytes


def _make_bridge(tmp_path: Path) -> tuple[LocalJsonBackend, AegisBridge]:
    paths = AppPaths.create(tmp_path)
    storage = LocalJsonBackend(paths=paths, defaults_dir=DEFAULTS_DIR)
    storage.initialize()
    return storage, AegisBridge(storage=storage)


def test_modular_finance_architecture_and_3d_nav_contract() -> None:
    root = Path(__file__).resolve().parents[1]
    fin_dir = root / "ui" / "js" / "modules" / "finances"
    for fname in (
        "income-rules.js",
        "payslip-modal.js",
        "daily-cashflow.js",
        "loans-breakdown.js",
        "quick-sheet.js",
        "worker-tools.js",
        "calendar-math.js",
    ):
        assert (fin_dir / fname).is_file(), f"Missing finance submodule: {fname}"

    treasury_js = (root / "ui" / "js" / "modules" / "treasury.js").read_text(encoding="utf-8")
    for mod in (
        "./finances/income-rules.js",
        "./finances/payslip-modal.js",
        "./finances/daily-cashflow.js",
        "./finances/loans-breakdown.js",
        "./finances/quick-sheet.js",
        "./finances/worker-tools.js",
    ):
        assert mod in treasury_js

    state_js = (root / "ui" / "js" / "state.js").read_text(encoding="utf-8")
    for icon_key in ("icon: 'bank'", "icon: 'wallet'", "icon: 'target'", "icon: 'receipt'", "icon: 'percent'", "icon: 'landmark'"):
        assert icon_key in state_js
    assert "icon: 'bar-chart'" in treasury_js
    assert "icon: 'calendar'" in treasury_js

    app_js = (root / "ui" / "js" / "app.js").read_text(encoding="utf-8")
    assert "fin-expandable-3d-tabs" in app_js
    assert "fin-nav-3d-pill" in app_js
    assert "data-nav-sig" in app_js

    styles_css = (root / "ui" / "styles.css").read_text(encoding="utf-8")
    assert ".fin-expandable-3d-tabs" in styles_css
    assert ".fin-excel-formula-banner" in styles_css
    assert ".fin-qs-sticky-tfoot" in styles_css
    assert '[data-fin-layout-mode="terminal"] .fin-budgets-grid.fin-budgets-grid-compact' in styles_css


def test_business_days_skip_weekends_and_argentina_holidays() -> None:
    # 2026-01-01 (Thu) is Año Nuevo (AR holiday) -> 1st business day is Fri 2026-01-02, 2nd is Mon 2026-01-05
    assert is_business_day_ar("2026-01-01") is False
    assert is_business_day_ar("2026-01-02") is True
    assert resolve_recurring_date_for_ym({"schedule_type": "nth_business_day", "business_day_ordinal": 1}, "2026-01") == "2026-01-02"
    assert resolve_recurring_date_for_ym({"schedule_type": "nth_business_day", "business_day_ordinal": 2}, "2026-01") == "2026-01-05"
    assert resolve_recurring_date_for_ym({"schedule_type": "nth_business_day", "business_day_ordinal": 5}, "2026-01") == "2026-01-08"

    # 2026-05-01 (Fri) is Día del Trabajador -> 1st business day is Mon 2026-05-04
    assert resolve_recurring_date_for_ym({"schedule_type": "nth_business_day", "business_day_ordinal": 1}, "2026-05") == "2026-05-04"

    # Custom holiday override: if 2026-05-04 is custom holiday -> 1st business day becomes 2026-05-05
    assert (
        resolve_recurring_date_for_ym(
            {"schedule_type": "nth_business_day", "business_day_ordinal": 1},
            "2026-05",
            custom_holidays=["2026-05-04"],
        )
        == "2026-05-05"
    )

    # Last business day of Feb 2026 (28 is Saturday) -> Fri 2026-02-27
    assert resolve_recurring_date_for_ym({"schedule_type": "last_business_day"}, "2026-02") == "2026-02-27"


def test_income_classification_and_church_tithe_flow(tmp_path: Path) -> None:
    storage, bridge = _make_bridge(tmp_path)

    # 1. Fixed salary, variable Uber income, extraordinary reimbursement
    r1 = json.loads(
        bridge.dispatch(
            "treasury.transaction.add",
            json.dumps(
                {
                    "kind": "income",
                    "amount_cents": 1_200_000_00,
                    "category": "salary",
                    "income_class": "fixed_salary",
                    "concept": "Sueldo mensual neto",
                    "date": "2026-11-04",
                }
            ),
        )
    )
    assert r1["ok"] is True

    r2 = json.loads(
        bridge.dispatch(
            "treasury.transaction.add",
            json.dumps(
                {
                    "kind": "income",
                    "amount_cents": 180_000_00,
                    "category": "variable_work",
                    "income_class": "variable_activity",
                    "concept": "Jornada Uber sábado",
                    "date": "2026-11-08",
                }
            ),
        )
    )
    assert r2["ok"] is True

    r3 = json.loads(
        bridge.dispatch(
            "treasury.transaction.add",
            json.dumps(
                {
                    "kind": "income",
                    "amount_cents": 50_000_00,
                    "category": "extraordinary_inc",
                    "income_class": "extraordinary",
                    "is_reimbursement": True,
                    "concept": "Devolución préstamo amigo",
                    "date": "2026-11-09",
                }
            ),
        )
    )
    assert r3["ok"] is True

    # 2. Save Tithe via both standard action and legacy alias (treasury.tx.create + note/account fallbacks)
    r_tithe = json.loads(
        bridge.dispatch(
            "treasury.transaction.add",
            json.dumps(
                {
                    "kind": "expense",
                    "amount_cents": 120_000_00,
                    "category": "diezmo",
                    "concept": "Diezmo (10%) — Noviembre",
                    "date": "2026-11-10",
                }
            ),
        )
    )
    assert r_tithe["ok"] is True

    r_offering_legacy = json.loads(
        bridge.dispatch(
            "treasury.tx.create",
            json.dumps(
                {
                    "kind": "expense",
                    "amount_cents": 15_000_00,
                    "category": "ofrendas",
                    "note": "Ofrenda misiones",
                    "account": "cash",
                    "date": "2026-11-12",
                }
            ),
        )
    )
    assert r_offering_legacy["ok"] is True

    # 3. Update income_rules via treasury.config
    cfg_res = json.loads(
        bridge.dispatch(
            "treasury.config",
            json.dumps(
                {
                    "income_rules": {
                        "fixed_salary": {"salary": True, "budget": True, "fixed_coverage": True, "tithe": True},
                        "variable_activity": {"salary": False, "budget": True, "fixed_coverage": True, "tithe": True},
                        "extraordinary": {"salary": False, "budget": False, "fixed_coverage": False, "tithe": False},
                    }
                }
            ),
        )
    )
    assert cfg_res["ok"] is True

    cs = storage.load_command_state()
    validate_command_state(cs)
    txs = cs["treasury"]["transactions"]
    assert any(t["category"] == "diezmo" and t["concept"].startswith("Diezmo") for t in txs)
    assert any(t["category"] == "ofrendas" and t["concept"] == "Ofrenda misiones" for t in txs)
    assert any(t.get("income_class") == "fixed_salary" for t in txs)
    assert any(t.get("is_reimbursement") is True for t in txs)
    assert cs["treasury"]["income_rules"]["variable_activity"]["tithe"] is True


def test_obligations_new_categories_and_installment_auto_increment(tmp_path: Path) -> None:
    storage, bridge = _make_bridge(tmp_path)

    save_res = json.loads(
        bridge.dispatch(
            "treasury.obligation.save",
            json.dumps(
                {
                    "name": "Colegio Instituto San Martín",
                    "category": "educacion",
                    "education_subtype": "primaria",
                    "amount_cents": 145_000_00,
                    "due_day": 10,
                    "due_schedule_type": "nth_business_day",
                    "business_day_ordinal": 4,
                    "current_installment": 3,
                    "total_installments": 10,
                }
            ),
        )
    )
    assert save_res["ok"] is True
    obl = save_res["data"]["command_state"]["treasury"]["obligations"][-1]
    obl_id = obl["id"]
    assert obl["category"] == "educacion"
    assert obl["education_subtype"] == "primaria"
    assert obl["current_installment"] == 3
    assert obl["total_installments"] == 10

    # Mark paid -> installment increments 3 -> 4
    t_paid = json.loads(
        bridge.dispatch(
            "treasury.obligation.toggle",
            json.dumps({"id": obl_id, "status": "paid"}),
        )
    )
    assert t_paid["ok"] is True
    obl_after = [o for o in t_paid["data"]["command_state"]["treasury"]["obligations"] if o["id"] == obl_id][0]
    assert obl_after["current_installment"] == 4
    assert obl_after["status"] == "paid"

    # Unmark paid -> installment decrements back 4 -> 3
    t_unpaid = json.loads(
        bridge.dispatch(
            "treasury.obligation.toggle",
            json.dumps({"id": obl_id, "status": "pending"}),
        )
    )
    assert t_unpaid["ok"] is True
    obl_back = [o for o in t_unpaid["data"]["command_state"]["treasury"]["obligations"] if o["id"] == obl_id][0]
    assert obl_back["current_installment"] == 3
    assert obl_back["status"] == "pending"

    validate_command_state(storage.load_command_state())


def test_loans_auto_plan_payslip_history_daily_cashflow_and_provisions(tmp_path: Path) -> None:
    storage, bridge = _make_bridge(tmp_path)

    payload = {
        "loans": [
            {
                "id": "loan_auto_1",
                "title": "Plan Auto Cronos 80/20",
                "entity": "Fiat Plan",
                "amortization_system": "plan_ahorro",
                "principal_cents": 24_000_000_00,
                "vehicle_mobile_value_cents": 25_200_000_00,
                "installment_cents": 385_000_00,
                "total_installments": 84,
                "paid_installments": 12,
                "advanced_pure_installments": 4,
                "due_day": 10,
                "breakdown": {
                    "pure_installment_cents": 300_000_00,
                    "admin_fee_cents": 28_000_00,
                    "life_insurance_cents": 9_500_00,
                    "vehicle_insurance_cents": 32_000_00,
                    "iva_cents": 8_200_00,
                    "ley_25413_cents": 4_300_00,
                    "stamps_cents": 3_000_00,
                    "custom_items": [{"label": "Derecho admisión", "amount_cents": 12_000_00}],
                },
            }
        ],
        "payslip_template": {
            "employer": "Empresa Demo SA",
            "basic_salary_cents": 1_100_000_00,
            "remunerative_items": [{"label": "Antigüedad", "amount_cents": 120_000_00}],
            "non_remunerative_items": [{"label": "Viáticos", "amount_cents": 80_000_00}],
            "legal_deductions": [
                {"label": "Jubilación", "pct": 11.0, "amount_cents": 134_200_00},
                {"label": "Ley 19.032", "pct": 3.0, "amount_cents": 36_600_00},
                {"label": "Obra Social", "pct": 3.0, "amount_cents": 36_600_00},
            ],
            "custom_deductions": [{"label": "Sindicato", "amount_cents": 24_400_00}],
            "gross_cents": 1_300_000_00,
            "net_cents": 1_068_200_00,
            "pay_schedule_type": "nth_business_day",
            "pay_business_day_ordinal": 4,
            "save_as_recurring": True,
        },
        "payslip_history": {
            "2026-10": {"ym": "2026-10", "employer": "Empresa Demo SA", "gross_cents": 1_240_000_00, "net_cents": 1_020_000_00},
            "2026-11": {"ym": "2026-11", "employer": "Empresa Demo SA", "gross_cents": 1_300_000_00, "net_cents": 1_068_200_00},
        },
        "daily_cashflow_logs": [
            {
                "id": "dcf_1",
                "date": "2026-11-15",
                "activity": "Uber",
                "gross_cents": 85_000_00,
                "costs_cents": 22_000_00,
                "net_cents": 63_000_00,
                "posting_mode": "net_only",
                "notes": "Turno noche",
            }
        ],
        "annual_provisions": [
            {"id": "prov_1", "title": "Patente Anual", "annual_cents": 240_000_00, "saved_cents": 60_000_00, "due_month": 3}
        ],
        "sac_planning": {
            "best_remuneration_cents": 1_220_000_00,
            "months_worked": 6,
            "allocations": {"debt_pct": 30, "savings_pct": 40, "provisions_pct": 20, "free_pct": 10},
        },
    }

    res = json.loads(bridge.dispatch("treasury.config", json.dumps(payload)))
    assert res["ok"] is True

    cs = storage.load_command_state()
    validate_command_state(cs)
    tr = cs["treasury"]
    assert tr["loans"][0]["vehicle_mobile_value_cents"] == 25_200_000_00
    assert tr["loans"][0]["advanced_pure_installments"] == 4
    assert tr["loans"][0]["breakdown"]["ley_25413_cents"] == 4_300_00
    assert tr["payslip_history"]["2026-11"]["net_cents"] == 1_068_200_00
    assert tr["daily_cashflow_logs"][0]["posting_mode"] == "net_only"
    assert tr["annual_provisions"][0]["annual_cents"] == 240_000_00
    assert tr["sac_planning"]["best_remuneration_cents"] == 1_220_000_00


def test_real_excel_xlsx_export_three_sheets_and_formulas(tmp_path: Path) -> None:
    _storage, bridge = _make_bridge(tmp_path)

    # Seed an obligation + transaction
    bridge.dispatch(
        "treasury.obligation.save",
        json.dumps({"name": "Edesur Luz", "category": "luz", "amount_cents": 45_000_00, "due_day": 12}),
    )
    bridge.dispatch(
        "treasury.transaction.add",
        json.dumps({"kind": "income", "amount_cents": 950_000_00, "category": "salary", "income_class": "fixed_salary", "concept": "Sueldo", "date": "2026-11-03"}),
    )

    exp_res = json.loads(
        bridge.dispatch(
            "treasury.export_xlsx",
            json.dumps(
                {
                    "ym": "2026-11",
                    "plan_rows": [
                        {
                            "concept": "Edesur Luz",
                            "category": "Luz",
                            "due": "12/11",
                            "installment": "—",
                            "estimated_cents": 4500000,
                            "actual_cents": 4850000,
                            "paid": True,
                        },
                        {
                            "concept": "Personal Fibra",
                            "category": "Internet",
                            "due": "18/11",
                            "installment": "—",
                            "estimated_cents": 3200000,
                            "actual_cents": 3200000,
                            "paid": False,
                        },
                    ],
                    "summary": {
                        "computable_income_cents": 95000000,
                        "wallets_balance_cents": 62000000,
                    },
                }
            ),
        )
    )
    assert exp_res["ok"] is True
    raw_bytes = base64.b64decode(exp_res["data"]["data_base64"])
    assert raw_bytes[:2] == b"PK"

    with zipfile.ZipFile(io.BytesIO(raw_bytes), "r") as zf:
        names = set(zf.namelist())
        assert "[Content_Types].xml" in names
        assert "xl/workbook.xml" in names
        assert "xl/worksheets/sheet1.xml" in names
        assert "xl/worksheets/sheet2.xml" in names
        assert "xl/worksheets/sheet3.xml" in names

        wb_xml = zf.read("xl/workbook.xml").decode("utf-8")
        assert "Planilla del Mes" in wb_xml
        assert "Movimientos" in wb_xml
        assert "Resumen y Totales" in wb_xml

        sheet1 = zf.read("xl/worksheets/sheet1.xml").decode("utf-8")
        assert "<f>F2-E2</f>" in sheet1
        assert "<f>SUM(F2:F3)</f>" in sheet1

        sheet3 = zf.read("xl/worksheets/sheet3.xml").decode("utf-8")
        assert "'Planilla del Mes'!J4" in sheet3
        assert "<f>B3-B4-B5</f>" in sheet3
        assert "<f>B8-B9</f>" in sheet3
        assert "<f>SUM(B13:B15)</f>" in sheet3

    # Also test direct builder fallback
    direct = build_finance_workbook_bytes({"ym": "2026-11", "plan_rows": [], "transactions": [], "summary": {}})
    assert direct[:2] == b"PK"


def test_preceptor_guest_progress_rescue_backups_strata_and_marker(tmp_path: Path) -> None:
    """Verifica el rescate seguro del progreso hecho sin sesión (Caso Preceptor)."""
    from core.cloud_auth import AegisCloudManager

    class _StubProvider:
        def __init__(self) -> None:
            self.message = ""
            self._user: dict | None = None

        def get_current_user(self):
            return self._user

        def login(self, email: str, _password: str):
            uid = "22222222-2222-4222-8222-222222222222" if "preceptor" in email else "33333333-3333-4333-8333-333333333333"
            self._user = {"id": uid, "email": email, "name": "Preceptor" if "preceptor" in email else "Otro"}
            return self._user

        def register(self, email: str, password: str, name: str):
            return self.login(email, password)

        def logout(self):
            self._user = None

    paths = AppPaths.create(tmp_path / "AEGIS_PRECEPTOR")
    storage = LocalJsonBackend(paths=paths, clean_seed=True)
    storage.initialize()
    bridge = AegisBridge(storage)

    # 1. El preceptor trabaja SIN loguearse: carga sueldo, gasto y documento Strata
    res_inc = json.loads(
        bridge.dispatch(
            "treasury.transaction.add",
            json.dumps({
                "kind": "income",
                "amount_cents": 850_000_00,
                "category": "salary",
                "income_class": "fixed_salary",
                "concept": "Sueldo Preceptor",
                "date": "2026-11-05",
            }),
        )
    )
    assert res_inc["ok"] is True

    strata_dir = paths.base_dir / "strata_docs"
    strata_dir.mkdir(parents=True, exist_ok=True)
    (strata_dir / "planificacion.strata").write_text('{"title":"Plan"}', encoding="utf-8")

    stub = _StubProvider()
    cloud = AegisCloudManager(storage, provider_factory=lambda _d, _c: stub)
    assert storage.has_meaningful_local_guest_progress() is True

    # 2a. Si se loguea sin adoptar primero, el banner de rescate 1-clic aparece (has_local_guest_data=True)
    cloud.login("preceptor@escuela.edu.ar", "Clave1234", keep_local_progress=False)
    assert cloud.status()["has_local_guest_data"] is True
    cloud.logout()

    # 2b. Al loguearse con keep_local_progress=True, rescata todo y crea backups de ambos archivos
    login_res = cloud.login("preceptor@escuela.edu.ar", "Clave1234", keep_local_progress=True)
    adopt = login_res["adopt_result"]
    assert adopt is not None and adopt["migrated"] is True
    assert Path(adopt["guest_backup"]).exists()
    assert adopt["strata_copied"] == 1

    # Datos presentes en la cuenta activa
    acc_cs = storage.load_command_state()
    concepts = [t.get("concept") for t in acc_cs["treasury"]["transactions"] if not t.get("deleted_at")]
    assert "Sueldo Preceptor" in concepts
    assert (storage.paths.base_dir / "strata_docs" / "planificacion.strata").exists()

    # 3. Al cerrar sesión y entrar con OTRA cuenta, el marcador evita que el banner reaparezca
    cloud.logout()
    cloud.login("otro@escuela.edu.ar", "Clave1234", keep_local_progress=False)
    assert cloud.status()["has_local_guest_data"] is False


def test_legacy_income_class_migration_and_other_fixed_income(tmp_path: Path) -> None:
    """Ingresos históricos sin income_class se migran retrocompatibles sin perder base de Diezmo."""
    from core.schemas import ensure_treasury_v7_defaults

    tr = {
        "transactions": [
            {"id": "tx_sal", "kind": "income", "category": "salary", "amount_cents": 700_000_00},
            {"id": "tx_rent", "kind": "income", "category": "other_income", "amount_cents": 200_000_00},
            {"id": "tx_exp", "kind": "expense", "category": "food", "amount_cents": 15_000_00},
        ]
    }
    ensure_treasury_v7_defaults(tr)

    by_id = {t["id"]: t for t in tr["transactions"]}
    assert by_id["tx_sal"]["income_class"] == "fixed_salary"
    assert by_id["tx_rent"]["income_class"] == "other_fixed_income"
    assert "income_class" not in by_id["tx_exp"]
    assert tr["income_rules"]["other_fixed_income"]["tithe"] is True
    assert tr["income_rules"]["other_fixed_income"]["base_budget"] is True
    assert tr["income_rules"]["other_fixed_income"]["fixed_coverage"] is True


def test_tithe_apartado_vs_entregado_accounting(tmp_path: Path) -> None:
    """Apartar un diezmo NO descuenta billetera; solo Entregarlo crea el gasto real."""
    storage, bridge = _make_bridge(tmp_path)

    # Sembrar saldo inicial de $1.000.000 en primera billetera
    cs0 = storage.load_command_state()
    wallet_id = cs0["treasury"]["sub_accounts"][0]["id"]
    bridge.dispatch(
        "treasury.transaction.add",
        json.dumps({
            "kind": "income",
            "amount_cents": 1_000_000_00,
            "category": "salary",
            "income_class": "fixed_salary",
            "concept": "Sueldo Noviembre",
            "account_id": wallet_id,
            "date": "2026-11-05",
        }),
    )

    tx_count_before = len(storage.load_command_state()["treasury"]["transactions"])

    # 1. Guardar Diezmo Apartado (Reservado) de $100.000
    r_res = json.loads(
        bridge.dispatch(
            "treasury.tithe_reserve.save",
            json.dumps({
                "ym": "2026-11",
                "amount_cents": 100_000_00,
                "category": "diezmo",
                "concept": "Diezmo Noviembre",
                "account_id": wallet_id,
            }),
        )
    )
    assert r_res["ok"] is True
    reserve_id = r_res["data"]["tithe_reserve"]["id"]

    # Saldo físico de billetera y cantidad de transacciones NO cambian todavía
    cs_after_reserve = storage.load_command_state()
    assert len(cs_after_reserve["treasury"]["transactions"]) == tx_count_before
    assert len(cs_after_reserve["treasury"]["tithe_reserves"]) == 1
    assert cs_after_reserve["treasury"]["tithe_reserves"][0]["status"] == "reserved"

    # 2. Marcar como Entregado -> ahora sí crea el gasto real y libera la reserva
    r_del = json.loads(
        bridge.dispatch(
            "treasury.tithe_reserve.deliver",
            json.dumps({"id": reserve_id, "account_id": wallet_id}),
        )
    )
    assert r_del["ok"] is True
    cs_after_deliver = storage.load_command_state()
    assert len(cs_after_deliver["treasury"]["transactions"]) == tx_count_before + 1
    new_tx = cs_after_deliver["treasury"]["transactions"][-1]
    assert new_tx["kind"] == "expense"
    assert new_tx["category"] == "diezmo"
    assert new_tx["amount_cents"] == 100_000_00
    assert cs_after_deliver["treasury"]["tithe_reserves"][0]["status"] == "delivered"
    validate_command_state(cs_after_deliver)


def test_hipotecario_uva_loan_and_native_csv_export(tmp_path: Path) -> None:
    """Persistencia de Hipotecario UVA + exportación CSV compatible con Excel Argentina."""
    storage, bridge = _make_bridge(tmp_path)

    res_uva = json.loads(
        bridge.dispatch(
            "treasury.config",
            json.dumps({
                "loans": [
                    {
                        "id": "loan_uva_1",
                        "title": "Hipotecario Casa UVA",
                        "entity": "Banco Nación",
                        "amortization_system": "hipotecario_uva",
                        "principal_cents": 60_000_000_00,
                        "installment_cents": 450_000_00,
                        "total_installments": 240,
                        "paid_installments": 6,
                        "uva_initial_value_cents": 1200_00,
                        "uva_current_value_cents": 1350_50,
                        "principal_uvas": 50000.0,
                        "installment_uvas": 333.21,
                        "tna_pct": 4.5,
                        "due_day": 10,
                    }
                ]
            }),
        )
    )
    assert res_uva["ok"] is True
    cs = storage.load_command_state()
    validate_command_state(cs)
    loan = cs["treasury"]["loans"][0]
    assert loan["amortization_system"] == "hipotecario_uva"
    assert loan["uva_current_value_cents"] == 1350_50
    assert loan["installment_uvas"] == 333.21
    assert loan["tna_pct"] == 4.5

    # Exportación CSV con BOM UTF-8 y par regional real de Windows (sList + sDecimal)
    csv_res = json.loads(
        bridge.dispatch(
            "treasury.export_csv",
            json.dumps({
                "filename": "finanzas_test.csv",
                "csv_content": "Fecha;Concepto;Monto\n2026-11-19;Sueldo;1050000,50\n",
            }),
        )
    )
    assert csv_res["ok"] is True
    assert csv_res["data"]["cancelled"] is False
    raw = base64.b64decode(csv_res["data"]["data_base64"])
    assert raw.startswith(b"\xef\xbb\xbf")
    text = raw.decode("utf-8-sig")
    delim = csv_res["data"]["delimiter"]
    expected_num = "1050000.50" if csv_res["data"]["decimal"] == "." else "1050000,50"
    assert expected_num in text and delim in text


def test_round20_visual_stability_3d_subbar_and_tutorial_contracts() -> None:
    """Verifica contratos críticos: sin setOption en rAF, sub-barra 3D, calendario stack y cero SAO en tutorial."""
    root = Path(__file__).resolve().parents[1]
    eb = (root / "ui" / "js" / "modules" / "finances" / "echarts-bridge.js").read_text(encoding="utf-8")
    css = (root / "ui" / "styles.css").read_text(encoding="utf-8")
    tut = (root / "ui" / "js" / "modules" / "tutorial.js").read_text(encoding="utf-8")
    obl = (root / "ui" / "js" / "modules" / "finances" / "obligations-hub.js").read_text(encoding="utf-8")
    tr = (root / "ui" / "js" / "modules" / "treasury.js").read_text(encoding="utf-8")

    # ECharts: interpolación Catmull-Rom con índice X numérico y sin setOption dentro de bucles rAF
    assert "interpolateSmoothLineCoords" in eb
    assert "spinTick" not in eb
    assert "radarPulse" not in eb

    # CSS: estabilidad sin animaciones de filtro en .aegis-echart-host y sub-barra 3D
    assert ".fin-subnav-3d-wrap" in css
    assert ".fin-cascade-box.is-emerald" in css
    assert "animation: none !important;" in css

    # Sub-barra 3D en Pagos, Deudas e Inv. y sin duplicación en Movimientos
    assert "buildObligations3dSubNavBar" in obl
    assert "data-obligations-3d-subnav" in obl
    assert "disposeAllEChartsIn(container)" in tr
    assert "scheduleTreasuryRender" in tr

    # Tutorial actualizado con deep links a obligationsTab y sin referencias a SAO
    assert "obligationsTab: 'debts'" in tut
    assert "obligationsTab: 'investments'" in tut
    assert "SAO" not in tut


def test_round21_income_rules_v2_one_time_migration_fixes_zero_computable_income() -> None:
    """Corrige el bug 'Ingresos Comp. $0,00' exactamente una vez sin pisar cambios manuales futuros."""
    from core.schemas import ensure_treasury_v7_defaults

    tr = {
        "income_rules": {
            "fixed_salary": {"labor_salary": True, "base_budget": True, "fixed_coverage": True, "tithe": True},
            "other_fixed_income": {"labor_salary": False, "base_budget": False, "fixed_coverage": False, "tithe": True},
            "variable_activity": {"labor_salary": True, "base_budget": True, "fixed_coverage": True, "tithe": True},
            "extraordinary": {"labor_salary": False, "base_budget": False, "fixed_coverage": False, "tithe": False},
            "category_overrides": {},
        },
        "transactions": [
            {"id": "inc1", "kind": "income", "category": "general", "concept": "Semanalidad", "amount_cents": 35_000_00, "income_class": "other_fixed_income"},
            {"id": "inc2", "kind": "income", "category": "general", "concept": "Paco promo", "amount_cents": 12_500_00, "income_class": "other_fixed_income"},
            {"id": "inc3", "kind": "income", "category": "general", "concept": "Ingreso Papa", "amount_cents": 15_000_00, "income_class": "other_fixed_income"},
        ],
    }

    # 1. Primera ejecución: aplica migración única v2 -> other_fixed_income computa los $62.500,00
    changed_first = ensure_treasury_v7_defaults(tr)
    assert changed_first is True
    assert tr["migrations"]["income_rules_v2"] is True
    assert tr["income_rules"]["other_fixed_income"]["base_budget"] is True
    assert tr["income_rules"]["other_fixed_income"]["fixed_coverage"] is True
    total_computable = sum(
        t["amount_cents"]
        for t in tr["transactions"]
        if tr["income_rules"][t["income_class"]]["base_budget"]
    )
    assert total_computable == 62_500_00

    # 2. Si el usuario luego cambia manualmente base_budget a False, NO se vuelve a sobrescribir
    tr["income_rules"]["other_fixed_income"]["base_budget"] = False
    ensure_treasury_v7_defaults(tr)
    assert tr["income_rules"]["other_fixed_income"]["base_budget"] is False


def test_round21_excel_xlsx_shared_strings_calcpr_and_regional_csv_multicolumn(tmp_path: Path) -> None:
    """Verifica que .xlsx genera celdas separadas A1..H1 + sharedStrings + calcPr y .csv nunca amontona en A1."""
    import csv
    import xml.etree.ElementTree as ET

    _storage, bridge = _make_bridge(tmp_path)

    # 1. Libro binario .xlsx real con 3 hojas, sharedStrings.xml y <calcPr fullCalcOnLoad="1"/>
    xlsx_bytes = build_finance_workbook_bytes(
        {
            "ym": "2026-11",
            "plan_rows": [
                {
                    "name": "Edesur Luz",
                    "category_label": "Luz",
                    "due_label": "Día 12",
                    "installment_label": "—",
                    "estimated_cents": 45_000_00,
                    "real_cents": 48_500_00,
                    "is_paid": True,
                }
            ],
            "transactions": [
                {
                    "date": "2026-11-16",
                    "kind": "income",
                    "income_class_label": "Sueldo",
                    "concept": "Sueldo Noviembre",
                    "category_label": "Salario",
                    "account_label": "Galicia",
                    "amount_cents": 1_250_000_00,
                }
            ],
            "summary": {
                "computable_income_cents": 1_250_000_00,
                "already_paid_cents": 48_500_00,
                "pending_to_pay_cents": 0,
                "wallets_balance_cents": 1_201_500_00,
            },
        }
    )
    with zipfile.ZipFile(io.BytesIO(xlsx_bytes), "r") as zf:
        names = set(zf.namelist())
        assert "xl/sharedStrings.xml" in names
        wb_xml = zf.read("xl/workbook.xml").decode("utf-8")
        assert 'fullCalcOnLoad="1"' in wb_xml

        # Parsear XML de hoja 1 y verificar múltiples columnas reales (A1, B1, C1, D1, E1, F1, G1, H1)
        ns = {"s": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
        root1 = ET.fromstring(zf.read("xl/worksheets/sheet1.xml"))
        rows1 = root1.findall(".//s:sheetData/s:row", ns)
        assert len(rows1) >= 3
        header_refs = [c.attrib["r"] for c in rows1[0].findall("s:c", ns)]
        assert header_refs[:8] == ["A1", "B1", "C1", "D1", "E1", "F1", "G1", "H1"]

        # Verificar tipos numéricos nativos y fórmulas reales en fila 2 y totales
        data_cells = {c.attrib["r"]: c for c in rows1[1].findall("s:c", ns)}
        assert data_cells["E2"].find("s:v", ns).text == "45000.0"
        assert data_cells["F2"].find("s:v", ns).text == "48500.0"
        assert data_cells["G2"].find("s:f", ns).text == "F2-E2"

    # 2. CSV con par regional coma/punto (sList="," + sDecimal=".")
    sample_rows = [
        ["Fecha", "Concepto", "Categoria", "Monto"],
        ["2026-11-16", "Supermercado, oferta", "Comida", 45123.50],
    ]
    res_comma = json.loads(
        bridge.dispatch(
            "treasury.export_csv",
            json.dumps({"filename": "test_comma.csv", "rows": sample_rows, "force_delimiter": ","}),
        )
    )
    assert res_comma["ok"] is True
    raw_c = base64.b64decode(res_comma["data"]["data_base64"])
    assert raw_c.startswith(b"\xef\xbb\xbf")
    parsed_c = list(csv.reader(io.StringIO(raw_c.decode("utf-8-sig")), delimiter=","))
    assert len(parsed_c[0]) == 4
    assert parsed_c[1] == ["2026-11-16", "Supermercado, oferta", "Comida", "45123.50"]

    # 3. CSV con par regional punto y coma / coma decimal (sList=";" + sDecimal=",")
    res_semi = json.loads(
        bridge.dispatch(
            "treasury.export_csv",
            json.dumps({"filename": "test_semi.csv", "rows": sample_rows, "force_delimiter": ";"}),
        )
    )
    assert res_semi["ok"] is True
    raw_s = base64.b64decode(res_semi["data"]["data_base64"])
    assert raw_s.startswith(b"\xef\xbb\xbf")
    parsed_s = list(csv.reader(io.StringIO(raw_s.decode("utf-8-sig")), delimiter=";"))
    assert len(parsed_s[0]) == 4
    assert parsed_s[1] == ["2026-11-16", "Supermercado, oferta", "Comida", "45123,50"]


def test_round21_profile_modes_dismiss_banner_and_ui_contracts(tmp_path: Path) -> None:
    """Verifica flags de Perfil (is_religious, variable_income_enabled), descarte de rescate local y contratos UI R21."""
    from core.cloud_auth import AegisCloudManager

    storage, bridge = _make_bridge(tmp_path)

    # 1. Flags de Perfil persistidos y validados
    r_op = json.loads(
        bridge.dispatch(
            "operator.update",
            json.dumps({"is_religious": False, "variable_income_enabled": True}),
        )
    )
    assert r_op["ok"] is True
    cs = storage.load_command_state()
    validate_command_state(cs)
    assert cs["operator"]["is_religious"] is False
    assert cs["operator"]["variable_income_enabled"] is True

    # 2. Configuración de Personalizar vista + Jornada Laboral
    r_cfg = json.loads(
        bridge.dispatch(
            "treasury.config",
            json.dumps({
                "working_hours_config": {"hours_per_day": 8, "days_per_week": 5, "monthly_hours_override": 0},
                "dashboard_blocks_visibility": {"show_month_formula": True, "show_quick_sheet": False},
            }),
        )
    )
    assert r_cfg["ok"] is True
    cs2 = storage.load_command_state()
    validate_command_state(cs2)
    assert cs2["treasury"]["dashboard_blocks_visibility"]["show_quick_sheet"] is False
    assert cs2["treasury"]["working_hours_config"]["hours_per_day"] == 8.0

    # 3. Descartar aviso de progreso local invitado -> has_local_guest_data pasa a False
    bridge.dispatch(
        "treasury.transaction.add",
        json.dumps({"kind": "income", "amount_cents": 100_000_00, "category": "salary", "concept": "Prueba", "date": "2026-11-19"}),
    )
    assert storage.has_meaningful_local_guest_progress() is True
    storage.dismiss_local_guest_progress_banner()
    assert storage.has_meaningful_local_guest_progress() is False

    # 4. Contratos arquitectónicos de Ronda 21
    root = Path(__file__).resolve().parents[1]
    assert (root / "ui" / "js" / "modules" / "finances" / "salary-income-hub.js").exists()
    assert (root / "ui" / "js" / "modules" / "finances" / "dollar-hub.js").exists()
    app_js = (root / "ui" / "js" / "app.js").read_text(encoding="utf-8")
    tut_js = (root / "ui" / "js" / "modules" / "tutorial.js").read_text(encoding="utf-8")
    tr_js = (root / "ui" / "js" / "modules" / "treasury.js").read_text(encoding="utf-8")
    css = (root / "ui" / "styles.css").read_text(encoding="utf-8")

    assert "data-app-mode-tutorial-btn" in app_js
    assert "onlyTrackId" in tut_js and "SAO" not in tut_js
    assert "data-bi-3-sentences" in tr_js
    assert "data-customize-fin-view-btn" in tr_js
    assert "border-left: 3px" not in css[css.find(".fin-cascade-box"):css.find(".fin-cal-right")]


def test_round22_ledger_fix_shared_debts_vaquita_undo_and_profiles(tmp_path: Path) -> None:
    """Ronda 22: fix allTx en Movimientos, is_reimbursement en Vaquita/Me deben, Deshacer 5s real, Colchón de Fijos exacto, Estudiante/Profesional sin pérdida y 1 solo Tutorial en Hub."""
    from core.schemas import validate_command_state

    paths = AppPaths.create(tmp_path)
    storage = LocalJsonBackend(paths=paths, clean_seed=False)
    storage.initialize()
    bridge = AegisBridge(storage=storage)

    # 1. Perfil financiero Estudiante <-> Profesional sin perder préstamos ni sueldo
    r_loan = json.loads(
        bridge.dispatch(
            "treasury.config",
            json.dumps({
                "loans": [
                    {
                        "id": "loan-test-1",
                        "entity": "Préstamo Banco",
                        "principal_cents": 500_000_00,
                        "monthly_payment_cents": 45_000_00,
                        "total_installments": 12,
                        "remaining_installments": 12,
                    }
                ]
            }),
        )
    )
    assert r_loan["ok"] is True

    r_stu = json.loads(bridge.dispatch("operator.update", json.dumps({"finance_profile": "student"})))
    assert r_stu["ok"] is True
    cs_stu = storage.load_command_state()
    validate_command_state(cs_stu)
    assert cs_stu["operator"]["finance_profile"] == "student"
    assert len(cs_stu["treasury"]["loans"]) == 1  # Cero pérdida de datos

    # 2. last_used_account_id + delete_tx + restore_tx (Deshacer 5s real)
    acc_id = cs_stu["treasury"]["sub_accounts"][0]["id"]
    r_tx = json.loads(
        bridge.dispatch(
            "treasury.transaction.add",
            json.dumps({
                "kind": "expense",
                "amount_cents": 12_500_00,
                "category": "survival",
                "account_id": acc_id,
                "concept": "Almuerzo",
                "date": "2026-11-20",
            }),
        )
    )
    assert r_tx["ok"] is True
    tx_id = r_tx["data"]["transaction"]["id"]
    assert storage.load_command_state()["treasury"]["last_used_account_id"] == acc_id

    r_del = json.loads(bridge.dispatch("treasury.delete_tx", json.dumps({"id": tx_id})))
    assert r_del["ok"] is True
    tx_after_del = next(t for t in storage.load_command_state()["treasury"]["transactions"] if t["id"] == tx_id)
    assert tx_after_del["deleted_at"] is not None

    r_rest = json.loads(bridge.dispatch("treasury.restore_tx", json.dumps({"id": tx_id})))
    assert r_rest["ok"] is True
    tx_after_rest = next(t for t in storage.load_command_state()["treasury"]["transactions"] if t["id"] == tx_id)
    assert tx_after_rest["deleted_at"] is None

    # 3. Propuesta #1: Vaquita / Dividir cuenta -> gasto propio normal + partes ajenas con is_reimbursement=True + pending owed_to_me
    r_vaq = json.loads(
        bridge.dispatch(
            "treasury.shared_debt.add",
            json.dumps({
                "split_mode": True,
                "concept": "Pizza con amigos",
                "own_share_cents": 8_000_00,
                "category": "leisure",
                "account_id": acc_id,
                "participants": [
                    {"person": "Lucas", "amount_cents": 8_000_00},
                    {"person": "Sofi", "amount_cents": 8_000_00},
                ],
                "date": "2026-11-20",
            }),
        )
    )
    assert r_vaq["ok"] is True
    cs_vaq = storage.load_command_state()
    validate_command_state(cs_vaq)
    debts = cs_vaq["treasury"]["shared_debts"]
    assert len(debts) == 2
    assert all(d["direction"] == "owed_to_me" and d["status"] == "pending" for d in debts)

    vaq_txs = [t for t in cs_vaq["treasury"]["transactions"] if "Pizza con amigos" in t.get("concept", "")]
    own_txs = [t for t in vaq_txs if not t.get("is_reimbursement")]
    reimb_txs = [t for t in vaq_txs if t.get("is_reimbursement") is True]
    assert len(own_txs) == 1 and own_txs[0]["amount_cents"] == 8_000_00
    assert len(reimb_txs) == 2 and sum(t["amount_cents"] for t in reimb_txs) == 16_000_00

    # 4. Saldar "Me deben" acredita con extraordinary + is_reimbursement=True, y Deshacer (unsettle) revierte exacto
    lucas_id = debts[0]["id"]
    r_settle = json.loads(bridge.dispatch("treasury.shared_debt.settle", json.dumps({"id": lucas_id, "account_id": acc_id})))
    assert r_settle["ok"] is True
    cs_set = storage.load_command_state()
    settled_item = next(d for d in cs_set["treasury"]["shared_debts"] if d["id"] == lucas_id)
    settled_tx_id = settled_item["settled_tx_id"]
    assert settled_tx_id
    set_tx = next(t for t in cs_set["treasury"]["transactions"] if t["id"] == settled_tx_id)
    assert set_tx["kind"] == "income"
    assert set_tx["income_class"] == "extraordinary"
    assert set_tx["is_reimbursement"] is True

    r_unsettle = json.loads(bridge.dispatch("treasury.shared_debt.unsettle", json.dumps({"id": lucas_id})))
    assert r_unsettle["ok"] is True
    cs_unset = storage.load_command_state()
    reverted_item = next(d for d in cs_unset["treasury"]["shared_debts"] if d["id"] == lucas_id)
    assert reverted_item["status"] == "pending"
    assert reverted_item["settled_tx_id"] is None
    unset_tx = next(t for t in cs_unset["treasury"]["transactions"] if t["id"] == settled_tx_id)
    assert unset_tx["deleted_at"] is not None

    # 5. Contratos de frontend Ronda 22
    root = Path(__file__).resolve().parents[1]
    tr_js = (root / "ui" / "js" / "modules" / "treasury.js").read_text(encoding="utf-8")
    daily_js = (root / "ui" / "js" / "modules" / "finances" / "daily-tools.js").read_text(encoding="utf-8")
    inc_rules_js = (root / "ui" / "js" / "modules" / "finances" / "income-rules.js").read_text(encoding="utf-8")
    echarts_js = (root / "ui" / "js" / "modules" / "finances" / "echarts-bridge.js").read_text(encoding="utf-8")
    profile_js = (root / "ui" / "js" / "components" / "profile-modal.js").read_text(encoding="utf-8")
    app_js = (root / "ui" / "js" / "app.js").read_text(encoding="utf-8")
    tut_js = (root / "ui" / "js" / "modules" / "tutorial.js").read_text(encoding="utf-8")
    css = (root / "ui" / "styles.css").read_text(encoding="utf-8")

    # Fix allTx bug en Movimientos
    assert "resolveReferenceAnchorMonth(allTx)" not in tr_js
    assert "computeClassifiedMonthIncomes(allTx," not in tr_js
    # Exclusión estricta de is_reimbursement en consumo + Colchón de Fijos excluyendo tarjeta de crédito
    assert "isRealConsumptionExpense" in tr_js
    assert "computeRealFixedRunway" in tr_js and "is_credit_card === true" in tr_js
    # Cero Plegar / cero Diseño A/B/C en cabecera
    assert "fin-layout-switch" not in tr_js
    assert "fin-foldable-bar" not in tr_js
    assert "data-movements-view-selector" in tr_js and "data-debts-view-selector" in tr_js
    # Utilidades diarias + Vaquita + Alerta vencimiento antes de cobro + botón ? en Diezmo
    assert "buildDailySafeCapCard" in daily_js and "buildSharedDebtsCard" in daily_js and "buildPaydayMismatchAlert" in daily_js
    assert "data-income-rules-help" in inc_rules_js
    assert "data-profile-finance-persona" in profile_js
    # Estabilidad QtWebEngine + 1 solo botón Tutorial en Hub
    assert "Math.abs(nextW - lastResizeW) < 4" in echarts_js
    assert "scrollbar-gutter: stable;" in css
    assert "hub-bottom-tutorial-btn" not in app_js
    assert "SAO" not in tut_js


def test_round23_all_fixes_vaquita_other_mp_yields_and_entertainment_module(tmp_path: Path) -> None:
    """Ronda 23: ciclo Tope Diario persistente, Vaquita pagó otro (Debo), rendimientos Mercado Pago ARS/USD, Movimientos 2do/3er ícono, agrupado por categoría, Ingresos Fijos aparte + modal, Préstamos sin null y módulo Entretenimiento."""
    from core.schemas import validate_command_state

    paths = AppPaths.create(tmp_path)
    storage = LocalJsonBackend(paths=paths, clean_seed=False)
    storage.initialize()
    bridge = AegisBridge(storage=storage)

    # 1. Tope Diario Seguro cambia y persiste entre ciclos (tanto nombres canónicos como alias)
    for mode_in, expected in [
        ({"cycle_mode": "weekly"}, "weekly"),
        ({"cycle_mode": "biweekly"}, "biweekly"),
        ({"cycle_mode": "custom_day", "custom_pay_day": 15}, "custom_day"),
        ({"cycle": "month_end"}, "end_of_month"),
    ]:
        r_dc = json.loads(bridge.dispatch("treasury.config", json.dumps({"daily_cap_config": mode_in})))
        assert r_dc["ok"] is True
        cs_dc = storage.load_command_state()
        validate_command_state(cs_dc)
        assert cs_dc["treasury"]["daily_cap_config"]["cycle_mode"] == expected

    # 2. Vaquita: 'Pagó otra persona' crea registro en Debo (i_owe) y al saldar descuenta en su categoría
    acc_id = storage.load_command_state()["treasury"]["sub_accounts"][0]["id"]
    r_other = json.loads(
        bridge.dispatch(
            "treasury.shared_debt.add",
            json.dumps({
                "split_mode": True,
                "paid_by_other": True,
                "payer_name": "Marcos",
                "own_share_cents": 9_500_00,
                "category": "leisure",
                "concept": "Asado viernes",
                "account_id": acc_id,
                "date": "2026-11-20",
            }),
        )
    )
    assert r_other["ok"] is True
    cs_oth = storage.load_command_state()
    validate_command_state(cs_oth)
    owe_item = next(d for d in cs_oth["treasury"]["shared_debts"] if d["person"] == "Marcos")
    assert owe_item["direction"] == "i_owe"
    assert owe_item["amount_cents"] == 9_500_00
    assert owe_item["category"] == "leisure"

    r_pay = json.loads(bridge.dispatch("treasury.shared_debt.settle", json.dumps({"id": owe_item["id"], "account_id": acc_id})))
    assert r_pay["ok"] is True
    cs_paid = storage.load_command_state()
    settled_owe = next(d for d in cs_paid["treasury"]["shared_debts"] if d["id"] == owe_item["id"])
    paid_tx = next(t for t in cs_paid["treasury"]["transactions"] if t["id"] == settled_owe["settled_tx_id"])
    assert paid_tx["kind"] == "expense" and paid_tx["category"] == "leisure" and paid_tx["amount_cents"] == 9_500_00

    # 3. Cuenta Mercado Pago con rendimientos activos (yield_enabled + yield_tna)
    cur_accs = list(storage.load_command_state()["treasury"]["sub_accounts"])
    cur_accs.append({
        "id": "acc-mp",
        "name": "Mercado Pago",
        "icon": "wallet",
        "color": "#38BDF8",
        "initial_cents": 150_000_00,
        "yield_enabled": True,
        "yield_tna": 34.5,
    })
    r_mp = json.loads(
        bridge.dispatch(
            "treasury.config",
            json.dumps({"sub_accounts": cur_accs}),
        )
    )
    assert r_mp["ok"] is True
    cs_mp = storage.load_command_state()
    validate_command_state(cs_mp)
    mp_acc = next(a for a in cs_mp["treasury"]["sub_accounts"] if a["id"] == "acc-mp")
    assert mp_acc["yield_enabled"] is True and mp_acc["yield_tna"] == 34.5

    # 4. Contratos Frontend Ronda 23
    root = Path(__file__).resolve().parents[1]
    tr_js = (root / "ui" / "js" / "modules" / "treasury.js").read_text(encoding="utf-8")
    daily_js = (root / "ui" / "js" / "modules" / "finances" / "daily-tools.js").read_text(encoding="utf-8")
    loans_js = (root / "ui" / "js" / "modules" / "finances" / "loans-breakdown.js").read_text(encoding="utf-8")
    inc_js = (root / "ui" / "js" / "modules" / "finances" / "income-rules.js").read_text(encoding="utf-8")
    state_js = (root / "ui" / "js" / "state.js").read_text(encoding="utf-8")
    app_js = (root / "ui" / "js" / "app.js").read_text(encoding="utf-8")
    tut_js = (root / "ui" / "js" / "modules" / "tutorial.js").read_text(encoding="utf-8")

    # Movimientos 2do ícono arreglado (sin renderCalendarSubView inexistente) + agrupado por categoría + Ingresos fijos aparte + Dólar MP
    assert "renderCalendarSubView(" not in tr_js
    assert "renderFinanceCalendarView(" in tr_js
    assert "data-ledger-grouped" in tr_js and "data-ledger-view-toggle" in tr_js
    assert "data-fixed-income-separate-card" in tr_js and "openEditRecurringModal" in tr_js
    assert "'mp_usd'" in tr_js and "Dólar Mercado Pago" in tr_js
    assert "data-wallet-yield-badge" in tr_js
    # Daily Cap usa cycle_mode + Vaquita soporta paid_by_other + botones ? unificados (EU5 hover)
    assert "cycle_mode: cleanMode" in daily_js and "paid_by_other: true" in daily_js
    assert "buildHelpQBtn(" in daily_js and "buildHelpQBtn(" in inc_js
    # Préstamos: sin null en Directo/Familiar + ? Amortización + ? Ley 25.413
    assert ".filter(Boolean)" in loans_js
    assert "data-loan-amort-help" in loans_js and "data-loan-ley25413-help" in loans_js
    # Módulo superior Entretenimiento + 5 planetas Bento + Tutorial actualizado
    assert "id: 'entertainment'" in state_js
    assert "is-five-planets" in app_js and "hub-orbital-center-satellite" in app_js
    assert "id: 'entertainment'" in tut_js and "SAO" not in tut_js


def test_round24_phase1_stability_calendar_salary_movements_and_daily_cap():
    """Ronda 24 Fase 1: Calendario con objeto nombrado sin Plazo Fijo fantasma, reposo ECharts, Sueldo limpio,
    reordenamiento de Movimientos y deduplicación de Falta Pagar por clave card_id + período."""
    import shutil
    import subprocess

    root = Path(__file__).resolve().parents[1]
    tr_js = (root / "ui" / "js" / "modules" / "treasury.js").read_text(encoding="utf-8")
    ech_js = (root / "ui" / "js" / "modules" / "finances" / "echarts-bridge.js").read_text(encoding="utf-8")
    sal_js = (root / "ui" / "js" / "modules" / "finances" / "salary-income-hub.js").read_text(encoding="utf-8")
    inc_js = (root / "ui" / "js" / "modules" / "finances" / "income-rules.js").read_text(encoding="utf-8")
    daily_js = (root / "ui" / "js" / "modules" / "finances" / "daily-tools.js").read_text(encoding="utf-8")
    app_js = (root / "ui" / "js" / "app.js").read_text(encoding="utf-8")

    # 1. Calendario refactorizado a objeto nombrado y sin default a plazo_fijo
    assert "function renderFinanceCalendarView({" in tr_js
    assert "isRealPlazoFijoInvestment(" in tr_js
    assert "(inv.mode || 'plazo_fijo') !== 'plazo_fijo'" not in tr_js
    # Todas las llamadas a renderFinanceCalendarView deben pasar un objeto nombrado con onRefresh función
    import re

    calls = re.findall(r"renderFinanceCalendarView\(\s*\{([\s\S]{0,520}?)\}\s*\)", tr_js)
    invocations = [c for c in calls if "onRefresh:" in c]
    assert len(invocations) >= 2
    for inv in invocations:
        assert "allTx" in inv and "scopedTx:" in inv and "onRefresh: () =>" in inv

    # 2. Movimiento ECharts en Finanzas controlado por chart-motion-on y pausado en staticIdle / software_safe / anim-reduced
    assert "gpu-software-safe" in ech_js
    assert "staticIdle" in ech_js
    assert "chart-motion-on" in ech_js

    # 3. Sueldo sin fallback a baseBudgetIncomeCents
    assert "classifiedIncome?.baseBudgetIncomeCents" not in sal_js
    assert "cls.baseBudgetIncomeCents" not in sal_js

    # 4. Clasificación de ingresos en lenguaje cotidiano + ? por columna + silent: true (scrollTop delta = 0)
    assert "¿Es Sueldo / Trabajo?" in inc_js
    assert "¿Suma a tu mes?" in inc_js
    assert "¿Paga tus fijos?" in inc_js
    assert "¿Aplica Diezmo 10%?" in inc_js
    assert "data-income-rule-col-help" in inc_js
    assert "silent: true" in inc_js

    # 5. Reordenamiento Movimientos: columnas balanceadas con Tarjetas en columna derecha, Fijos en izquierda y Contactos ancho completo
    assert "leftIds: ['wallet_wallets', 'wallet_recurring']" in tr_js
    assert "rightIds: ['wallet_ledger', 'wallet_credit_cards', 'wallet_shared_debts']" in tr_js
    assert "id: 'wallet_contacts', fullWidth: true" in tr_js
    assert "silent: true" in daily_js
    assert "nonTextTypes = new Set(['checkbox'" in app_js

    # 6. Test en Node sobre computeTotalPendingMonthCommitmentsCents:
    # deduplicación por card_id + período (NUNCA por monto)
    node_exe = shutil.which("node.exe") or r"C:\Program Files\nodejs\node.exe"
    if Path(node_exe).exists():
        js_probe = r"""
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
globalThis.window = { location: { href: '' }, addEventListener() {}, localStorage: { getItem: () => null, setItem() {} } };
globalThis.document = { body: { classList: { contains: () => false } }, createElement: () => ({}), createElementNS: () => ({}), documentElement: {} };

const { computeTotalPendingMonthCommitmentsCents } = await import('./ui/js/modules/finances/daily-tools.js');

const res = computeTotalPendingMonthCommitmentsCents({
  ym: '2026-11',
  subAccounts: [
    { id: 'card_visa', name: 'Visa', is_credit_card: true },
    { id: 'card_master', name: 'Master', is_credit_card: true },
    { id: 'w_mp', name: 'Mercado Pago', is_credit_card: false },
  ],
  obligations: [
    // Resumen Visa con card_id=card_visa por $50.000
    { id: 'ob_visa', name: 'Resumen Visa', category: 'tarjeta', account_id: 'card_visa', card_id: 'card_visa', amount_cents: 5000000, status: 'pending' },
    // Boleta de Luz normal por $12.000
    { id: 'ob_luz', name: 'Luz', category: 'servicio', account_id: 'w_mp', amount_cents: 1200000, status: 'pending' },
    // Boleta adeudada de mes anterior por $8.000
    { id: 'ob_old', name: 'Gas Oct', category: 'servicio', account_id: 'w_mp', amount_cents: 800000, status: 'pending', is_overdue_once: true, overdue_period_ym: '2026-10' },
  ],
  recurring: [
    // Gasto fijo mensual no pagado por $35.000
    { id: 'rec_rent', title: 'Alquiler', kind: 'expense', amount_cents: 3500000, day_of_month: 5, schedule_type: 'fixed_day' },
    // Ingreso fijo NO debe sumarse a Falta Pagar
    { id: 'rec_inc', title: 'Semanalidad', kind: 'income', amount_cents: 5000000, day_of_month: 1, schedule_type: 'fixed_day' },
  ],
  installments: [
    // Cuota en Visa (MISMA card_id + período que ob_visa) -> DEBE deduplicarse aunque tenga distinto monto
    { id: 'i_visa', title: 'Notebook', account_id: 'card_visa', card_id: 'card_visa', cuota_cents: 2000000, total_cuotas: 6, paid_cuotas: 1, start_ym: '2026-10' },
    // Cuota en Master por EXACTAMENTE $50.000 (mismo monto que ob_visa, DISTINTA card_id) -> NO debe deduplicarse
    { id: 'i_master', title: 'Monitor', account_id: 'card_master', card_id: 'card_master', cuota_cents: 5000000, total_cuotas: 3, paid_cuotas: 0, start_ym: '2026-11' },
  ],
  transactions: [],
});
console.log(JSON.stringify(res));
"""
        cp = subprocess.run([node_exe, "--input-type=module"], input=js_probe, cwd=str(root), capture_output=True, text=True, check=True)
        data = json.loads(cp.stdout.strip().splitlines()[-1])
        assert data["deduplicatedCardInstallmentsCount"] == 1
        assert data["pendingOblCents"] == 62_000_00
        assert data["pendingOverdueOblCents"] == 8_000_00
        assert data["pendingRecurringCents"] == 35_000_00
        assert data["pendingInstallmentsCents"] == 50_000_00
        assert data["totalPendingCents"] == 155_000_00


def test_round24_phase2_parity_overdue_mp_api_3d_nav_and_ag47_rebrand(tmp_path):
    """Ronda 24 Fase 2: Paridad JS/Python >=30 casos con JSON compartido de feriados AR, migración de fixture congelado,
    boletas Adeudadas (pago único + exclusión de fijos), TNA Mercado Pago con rangos plausibles y rebranding Core Ag-47 (Silver)."""
    import re
    import shutil
    import subprocess
    from datetime import datetime

    from core.bridge import AegisBridge, parse_mercadopago_tna_payload
    from core.calendar_math import HOLIDAYS_JSON_PATH, load_ar_holidays, resolve_obligation_due_date_for_ym
    from core.paths import AppPaths, DEFAULTS_DIR
    from core.schemas import SchemaValidationError, ensure_treasury_v7_defaults, validate_command_state
    from core.storage import LocalJsonBackend

    root = Path(__file__).resolve().parents[1]

    # 1. Tabla única compartida de feriados AR
    assert HOLIDAYS_JSON_PATH.exists()
    ar_hols = load_ar_holidays()
    assert "2026-03-24" in ar_hols and "2026-05-01" in ar_hols and "2028-02-29" in ar_hols

    # 2. Test cruzado de paridad JS vs Python (>= 32 casos)
    parity_cases = [
        # Días hábiles 1..22 (incluye feriados y mes corto de Febrero)
        ({"due_rule": "nth_business_day", "due_business_ordinal": 1}, "2026-01"),  # 2026-01-01 feriado -> 02
        ({"due_rule": "nth_business_day", "due_business_ordinal": 5}, "2026-01"),
        ({"due_rule": "nth_business_day", "due_business_ordinal": 10}, "2026-01"),
        ({"due_rule": "nth_business_day", "due_business_ordinal": 15}, "2026-01"),
        ({"due_rule": "nth_business_day", "due_business_ordinal": 21}, "2026-01"),
        ({"due_rule": "nth_business_day", "due_business_ordinal": 22}, "2026-01"),  # clamp al último hábil
        ({"due_rule": "nth_business_day", "due_business_ordinal": 1}, "2026-02"),
        ({"due_rule": "nth_business_day", "due_business_ordinal": 11}, "2026-02"),  # salta Carnaval 16 y 17
        ({"due_rule": "nth_business_day", "due_business_ordinal": 18}, "2026-02"),
        ({"due_rule": "nth_business_day", "due_business_ordinal": 22}, "2026-02"),  # febrero no bisiesto clamp
        ({"due_rule": "nth_business_day", "due_business_ordinal": 17}, "2026-03"),  # salta 24/03
        ({"due_rule": "nth_business_day", "due_business_ordinal": 2}, "2026-04"),   # salta 02 y 03/04
        ({"due_rule": "nth_business_day", "due_business_ordinal": 1}, "2026-05"),   # 01/05 feriado -> 04/05
        ({"due_rule": "nth_business_day", "due_business_ordinal": 15}, "2026-05"),  # salta 25/05
        ({"due_rule": "nth_business_day", "due_business_ordinal": 16}, "2026-11"),  # salta 23/11
        ({"due_rule": "nth_business_day", "due_business_ordinal": 20}, "2028-02"),  # febrero bisiesto 2028 (28-29 Carnaval)
        # N días hábiles antes de fin de mes
        ({"due_rule": "business_days_before_eom", "due_business_ordinal": 1}, "2026-01"),
        ({"due_rule": "business_days_before_eom", "due_business_ordinal": 3}, "2026-02"),
        ({"due_rule": "business_days_before_eom", "due_business_ordinal": 5}, "2026-03"),
        ({"due_rule": "business_days_before_eom", "due_business_ordinal": 10}, "2026-07"),
        ({"due_rule": "business_days_before_eom", "due_business_ordinal": 15}, "2026-12"),
        # Último día hábil
        ({"due_rule": "last_business_day"}, "2026-01"),  # 31/01 sábado -> 30/01
        ({"due_rule": "last_business_day"}, "2026-02"),  # 28/02 sábado -> 27/02
        ({"due_rule": "last_business_day"}, "2026-05"),  # 31/05 domingo -> 29/05
        ({"due_rule": "last_business_day"}, "2028-02"),  # 28 y 29 feriados Carnaval -> 25/02
        # Día fijo + ajuste de fin de semana / feriado
        ({"due_rule": "fixed_day", "due_day": 1, "weekend_adjust": "next_business_day"}, "2026-05"),   # 01/05 feriado -> 04/05
        ({"due_rule": "fixed_day", "due_day": 24, "weekend_adjust": "prev_business_day"}, "2026-03"),  # 24/03 feriado -> 23/03
        ({"due_rule": "fixed_day", "due_day": 25, "weekend_adjust": "next_business_day"}, "2026-12"),  # 25/12 feriado -> 28/12
        ({"due_rule": "fixed_day", "due_day": 31, "weekend_adjust": "none"}, "2026-02"),               # clamp 31 -> 28
        ({"due_rule": "fixed_day", "due_day": 31, "weekend_adjust": "none"}, "2028-02"),               # bisiesto -> 29
        # Fecha exacta única
        ({"due_rule": "exact_date", "due_date": "2026-11-19"}, "2026-11"),
        # Reglas heredadas (legacy)
        ({"due_schedule_type": "business_day_1"}, "2026-01"),
        ({"due_schedule_type": "business_day_5"}, "2026-04"),
        ({"due_schedule_type": "last_day", "weekend_adjust": "prev_business"}, "2026-05"),
    ]
    assert len(parity_cases) >= 32
    py_outputs = [resolve_obligation_due_date_for_ym(item, ym) for item, ym in parity_cases]

    node_exe = shutil.which("node.exe") or r"C:\Program Files\nodejs\node.exe"
    assert Path(node_exe).exists(), "Node.js requerido para test cruzado de paridad JS/Python"
    cases_json = json.dumps(parity_cases)
    js_parity_script = f"""
import fs from 'node:fs';
import {{ registerHooks }} from 'node:module';
registerHooks({{
  load(url, ctx, next) {{
    if (url.startsWith('file:') && url.endsWith('.js')) {{
      return {{ format: 'module', shortCircuit: true, source: fs.readFileSync(new URL(url), 'utf8') }};
    }}
    return next(url, ctx);
  }},
}});
globalThis.HTMLElement = class {{}};
globalThis.customElements = {{ get: () => true, define() {{}} }};
globalThis.document = {{ body: {{ classList: {{ contains: () => false }} }}, createElement: () => ({{}}), createElementNS: () => ({{}}), documentElement: {{}} }};
const {{ resolveObligationDueDateForYm, isObligationActiveForYm, isObligationIncludedInFixed }} = await import('./ui/js/modules/finances/calendar-math.js');
const cases = {cases_json};
const out = cases.map(([item, ym]) => resolveObligationDueDateForYm(item, ym));
const overduePaidCheck = {{
  activeInPaidYm: isObligationActiveForYm({{ is_overdue_once: true, overdue_period_ym: '2026-09', status: 'paid', paid_ym: '2026-11' }}, '2026-11'),
  activeInNextYm: isObligationActiveForYm({{ is_overdue_once: true, overdue_period_ym: '2026-09', status: 'paid', paid_ym: '2026-11' }}, '2026-12'),
  includedInFixed: isObligationIncludedInFixed({{ is_overdue_once: true, overdue_period_ym: '2026-09', status: 'pending', include_in_fixed: true }}, '2026-11'),
}};
console.log(JSON.stringify({{ out, overduePaidCheck }}));
"""
    cp = subprocess.run([node_exe, "--input-type=module"], input=js_parity_script, cwd=str(root), capture_output=True, text=True, check=True)
    parsed_js = json.loads(cp.stdout.strip().splitlines()[-1])
    js_outputs = parsed_js["out"]
    assert js_outputs == py_outputs, f"Discrepancia JS vs Python:\nJS={js_outputs}\nPY={py_outputs}"
    assert parsed_js["overduePaidCheck"] == {"activeInPaidYm": True, "activeInNextYm": False, "includedInFixed": False}

    # 3. Fixture congelado antiguo (sin tocar %APPDATA%\AEGIS) — migración retrocompatible de reglas heredadas
    paths = AppPaths.create(tmp_path / "r24_legacy_fixture")
    storage = LocalJsonBackend(paths=paths, defaults_dir=DEFAULTS_DIR)
    storage.initialize()
    legacy_cs = storage.load_command_state()
    legacy_cs["treasury"]["obligations"] = [
        {
            "id": "ob_leg_1", "name": "Expensas Legacy", "category": "servicio",
            "due_schedule_type": "business_day_3", "due_day": 5, "due_date": None,
            "amount_cents": 40_000_00, "prev_amount_cents": 38_000_00, "status": "pending",
            "paid_ym": None, "account_id": "acc-main", "notes": "", "history": [],
        },
        {
            "id": "ob_leg_2", "name": "Alquiler Legacy", "category": "alquiler",
            "due_schedule_type": "last_day", "due_day": 31, "due_date": None,
            "amount_cents": 200_000_00, "prev_amount_cents": 200_000_00, "status": "pending",
            "paid_ym": None, "account_id": "acc-main", "notes": "", "history": [],
        },
    ]
    ensure_treasury_v7_defaults(legacy_cs["treasury"])
    validate_command_state(legacy_cs)
    assert resolve_obligation_due_date_for_ym(legacy_cs["treasury"]["obligations"][0], "2026-01") == "2026-01-06"
    assert resolve_obligation_due_date_for_ym(legacy_cs["treasury"]["obligations"][1], "2026-02") == "2026-02-28"

    # 4. Boletas Adeudadas: validación estricta en bridge.py y schemas.py + pago único sin regenerarse
    bridge = AegisBridge(storage=storage, window=None, logger=None)
    curr_ym = datetime.now().astimezone().strftime("%Y-%m")
    # Rechaza período actual o futuro
    r_bad = json.loads(bridge.dispatch("treasury.obligation.save", json.dumps({
        "name": "Luz Atrasada Invalida", "category": "servicio", "amount_cents": 15_000_00,
        "due_day": 10, "is_overdue_once": True, "overdue_period_ym": curr_ym,
    })))
    assert r_bad["ok"] is False

    # Rechaza también a nivel schemas.validate_command_state
    bad_cs = storage.load_command_state()
    bad_cs["treasury"]["obligations"].append({
        "id": "ob_bad_schema", "name": "Bad", "category": "servicio", "due_day": 10, "due_date": None,
        "amount_cents": 1000, "prev_amount_cents": 0, "status": "pending", "paid_ym": None,
        "account_id": None, "notes": "", "history": [], "is_overdue_once": True, "overdue_period_ym": curr_ym,
    })
    try:
        validate_command_state(bad_cs)
        assert False, "Debió fallar SchemaValidationError por overdue_period_ym >= curr_ym"
    except SchemaValidationError:
        pass

    # Acepta período estrictamente anterior y fuerza include_in_fixed=False
    r_good = json.loads(bridge.dispatch("treasury.obligation.save", json.dumps({
        "name": "Gas Septiembre Adeudado", "category": "servicio", "amount_cents": 22_000_00,
        "due_day": 15, "is_overdue_once": True, "overdue_period_ym": "2025-09", "include_in_fixed": True,
    })))
    assert r_good["ok"] is True
    ob_saved = r_good["data"]["obligation"]
    assert ob_saved["is_overdue_once"] is True
    assert ob_saved["overdue_period_ym"] == "2025-09"
    assert ob_saved["include_in_fixed"] is False

    # 5. Parser TNA Mercado Pago: normalización 0<val<1, rangos plausibles y no pisa prev_valid
    p_dec = parse_mercadopago_tna_payload(
        [{"entidad": "mercadopago", "rendimientos": [{"moneda": "ARS", "tna": 0.335, "fecha": "2026-11-18"}, {"moneda": "USD", "tna": 0.024}]}],
        currency="ARS", prev_valid=30.0,
    )
    assert p_dec["accepted"] is True and p_dec["tna"] == 33.5 and p_dec["updated_label"] == "TNA actualizada el 18/11"
    p_usd = parse_mercadopago_tna_payload(
        [{"entidad": "mercadopago", "rendimientos": [{"moneda": "USD", "tna": 0.024, "fecha": "2026-11-18"}]}],
        currency="USD", prev_valid=2.0,
    )
    assert p_usd["accepted"] is True and p_usd["tna"] == 2.4
    # Fuera de rango ARS (<5% o >300%) -> descartado sin pisar prev_valid
    p_low = parse_mercadopago_tna_payload([{"entidad": "mercadopago", "tna": 0.02}], currency="ARS", prev_valid=31.2)
    assert p_low["accepted"] is False and p_low["tna"] == 31.2
    p_high = parse_mercadopago_tna_payload([{"entidad": "mercadopago", "tna": 450.0}], currency="ARS", prev_valid=31.2)
    assert p_high["accepted"] is False and p_high["tna"] == 31.2
    # Fuera de rango USD (<0.5% o >15%) -> descartado sin pisar prev_valid
    p_usd_bad = parse_mercadopago_tna_payload([{"entidad": "mercadopago", "moneda": "USD", "tna": 25.0}], currency="USD", prev_valid=2.5)
    assert p_usd_bad["accepted"] is False and p_usd_bad["tna"] == 2.5
    # Fallback FCI mercadoDinero
    p_fci = parse_mercadopago_tna_payload([{"fondo": "Mercado Fondo - Clase A", "tna": 0.318, "fecha": "2026-11-19"}], currency="ARS", prev_valid=30.0)
    assert p_fci["accepted"] is True and p_fci["tna"] == 31.8

    # 6. Anti-duplicación billetera remunerada vinculada + 3D nav en Growth/Wiki/Entertainment (no Strata)
    tr_js = (root / "ui" / "js" / "modules" / "treasury.js").read_text(encoding="utf-8")
    app_js = (root / "ui" / "js" / "app.js").read_text(encoding="utf-8")
    assert "isLinkedWalletInvestment(" in tr_js
    assert "Sincronizada en vivo con tu billetera" in tr_js
    assert "const isExpandable3dNav = appId !== 'strata';" in app_js

    # 7. Verificación automatizada de rebranding Core Ag-47 (Silver):
    # (a) Título en launcher_build.py coincide exactamente con main.py
    main_py = (root / "main.py").read_text(encoding="utf-8")
    launcher_py = (root / "launcher_build.py").read_text(encoding="utf-8")
    m_title = re.search(r'setWindowTitle\("([^"]+)"\)', main_py)
    l_title = re.search(r'AssemblyTitle\("([^"]+)"\)', launcher_py)
    assert m_title and l_title and m_title.group(1) == l_title.group(1) == "Apex · Beta 1 Core Ag-47"

    # (b) Cero rastros visibles residuales de O-8 u Oxygen en ui/ y core/ (excluyendo comentarios/docstrings)
    residual_hits = []
    for folder in (root / "ui", root / "core"):
        for fpath in folder.rglob("*"):
            if fpath.suffix not in {".js", ".html", ".py"}:
                continue
            for idx, line in enumerate(fpath.read_text(encoding="utf-8", errors="ignore").splitlines(), start=1):
                stripped = line.strip()
                if stripped.startswith(("//", "/*", "*", "#", '"""', "'''")):
                    continue
                if re.search(r"\bO-8\b|\bOxygen\b|\bOXYGEN\b", stripped):
                    residual_hits.append(f"{fpath.relative_to(root)}:{idx}: {stripped[:100]}")
    assert not residual_hits, f"Rastros visibles residuales de O-8/Oxygen encontrados:\n" + "\n".join(residual_hits)






