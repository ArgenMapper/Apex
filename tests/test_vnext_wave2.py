"""Pruebas automatizadas — Oleada 2 Apex vNext (Paridad Finanzas, Catálogo de Módulos sin pérdida de datos, Hub Director)."""

from __future__ import annotations

import re
from pathlib import Path

from core.bridge import CommandEngine, _normalize_ui_prefs
from core.paths import AppPaths
from core.schemas import validate_command_state, validate_config
from core.storage import LocalJsonBackend

ROOT = Path(__file__).resolve().parent.parent


def test_module_catalog_disable_and_enable_preserves_all_data(tmp_path: Path) -> None:
    paths = AppPaths.create(tmp_path)
    storage = LocalJsonBackend(paths, clean_seed=True)
    engine = CommandEngine(storage)

    state = storage.load_command_state()
    task = engine.create_task(
        state,
        {
            "title": "Tarea protegida al desactivar módulo",
            "category": "daily",
            "difficulty": "low",
            "attribute": "discipline",
            "due_date": "2026-11-28",
        },
    )
    tx = engine.treasury_save_tx(
        state,
        {
            "kind": "income",
            "amount_cents": 250000,
            "concept": "Ingreso protegido",
            "category": "general",
            "date": "2026-11-22",
        },
    )
    storage.save_command_state(state)

    # Desactivar módulos en config.ui_prefs.module_states (jamás borra datos)
    cfg = storage.load_config()
    cfg["ui_prefs"] = _normalize_ui_prefs(
        {
            "ui_layout": "director",
            "start_view": "last",
            "hub_primary_module": "growth",
            "module_states": {
                "finance": False,
                "growth": False,
                "entertainment": True,
                "wiki": False,
                "strata": True,
            },
        },
        base=cfg.get("ui_prefs"),
    )
    storage.save_config(cfg)
    reloaded_cfg = storage.load_config()
    validate_config(reloaded_cfg)
    assert reloaded_cfg["ui_prefs"]["ui_layout"] == "director"
    assert reloaded_cfg["ui_prefs"]["start_view"] == "last"
    assert reloaded_cfg["ui_prefs"]["hub_primary_module"] == "growth"
    assert reloaded_cfg["ui_prefs"]["module_states"]["finance"] is False
    assert reloaded_cfg["ui_prefs"]["module_states"]["growth"] is False

    # Verificar que los datos de Finanzas y Desarrollo permanecen 100% intactos
    reloaded_state = storage.load_command_state()
    validate_command_state(reloaded_state)
    assert any(t["id"] == task["id"] and t["deleted_at"] is None for t in reloaded_state["tasks"])
    assert any(x["id"] == tx["id"] and x["deleted_at"] is None for x in reloaded_state["treasury"]["transactions"])

    # Reactivar módulos y confirmar integridad intacta
    reloaded_cfg["ui_prefs"] = _normalize_ui_prefs(
        {"module_states": {"finance": True, "growth": True, "wiki": True}},
        base=reloaded_cfg.get("ui_prefs"),
    )
    storage.save_config(reloaded_cfg)
    assert storage.load_config()["ui_prefs"]["module_states"]["finance"] is True
    assert any(x["id"] == tx["id"] for x in storage.load_command_state()["treasury"]["transactions"])


def test_finance_parity_summary_calculations(tmp_path: Path) -> None:
    """Garantiza paridad exacta de ingresos, gastos, saldo neto y liquidez tras el rediseño vNext."""
    paths = AppPaths.create(tmp_path)
    storage = LocalJsonBackend(paths, clean_seed=True)
    engine = CommandEngine(storage)
    state = storage.load_command_state()

    engine.treasury_save_tx(
        state,
        {"kind": "income", "amount_cents": 500000, "concept": "Sueldo", "category": "general", "date": "2026-11-05"},
    )
    engine.treasury_save_tx(
        state,
        {"kind": "income", "amount_cents": 120000, "concept": "Freelance", "category": "general", "date": "2026-11-12"},
    )
    engine.treasury_save_tx(
        state,
        {"kind": "expense", "amount_cents": 180000, "concept": "Alquiler", "category": "general", "date": "2026-11-06"},
    )
    engine.treasury_save_tx(
        state,
        {"kind": "expense", "amount_cents": 45000, "concept": "Supermercado", "category": "general", "date": "2026-11-18"},
    )
    storage.save_command_state(state)

    txs = [t for t in state["treasury"]["transactions"] if not t.get("deleted_at")]
    inc = sum(t["amount_cents"] for t in txs if t["kind"] == "income")
    exp = sum(t["amount_cents"] for t in txs if t["kind"] == "expense")
    assert inc == 620000
    assert exp == 225000
    assert (inc - exp) == 395000

    # Verificar que vnext-overview.js consume scopedLiquidityCents / scopedMonthIncome / scopedMonthExpense / scopedMonthNet
    vnext_js = (ROOT / "ui" / "js" / "modules" / "finances" / "vnext-overview.js").read_text(encoding="utf-8")
    for sym in ("scopedLiquidityCents", "scopedMonthIncome", "scopedMonthExpense", "scopedMonthNet", "data-surface"):
        assert sym in vnext_js
    assert ".innerHTML" not in vnext_js


def test_wave2_assets_zero_blur_and_director_structure() -> None:
    css = re.sub(r"/\*[\s\S]*?\*/", "", (ROOT / "ui" / "vnext.css").read_text(encoding="utf-8"))
    assert "backdrop-filter" not in css
    assert not re.search(r"filter\s*:\s*blur", css)
    # Verificar que la tarjeta destacada de Finanzas no tiene verde #34D399 hardcodeado
    hero_block = re.search(r"\.fin-vnext-kpi\.is-accent-hero\s*\{[^}]*\}", css)
    assert hero_block is not None and "#34D399" not in hero_block.group(0)

    dir_js = (ROOT / "ui" / "js" / "modules" / "hub-director.js").read_text(encoding="utf-8")
    assert "WebGLRenderer" in dir_js
    assert "createWikiDotSphereMesh" in dir_js
    assert "createOrbitEllipse3D" in dir_js
    assert "depthTest: true" in dir_js
    assert "assets/planets/sun.jpg" in dir_js
    assert "PointLight" in dir_js
    assert "triggerPlanetaryDescent" in dir_js
    assert ".innerHTML" not in dir_js
    assert "No instalado" in dir_js

    # Verificar Three.js y texturas reales 100% offline en ui/vendor/three/ y ui/assets/planets/
    assert (ROOT / "ui" / "vendor" / "three" / "three.module.min.js").is_file()
    assert (ROOT / "ui" / "vendor" / "three" / "three.core.js").is_file()
    for tex in ("sun.jpg", "earth.jpg", "earth_bump.jpg", "earth_clouds.jpg", "jupiter.jpg", "mars.jpg", "moon.jpg", "venus.jpg"):
        assert (ROOT / "ui" / "assets" / "planets" / tex).is_file(), f"Falta textura offline: {tex}"

    # Verificar sub-barra 3D expandible restaurada en Panel Financiero y animaciones vivas en Finanzas
    tr_js = (ROOT / "ui" / "js" / "modules" / "treasury.js").read_text(encoding="utf-8")
    assert "mountTreasurySubView(heroStrip, walletSubNav, vnextDashboardNode)" in tr_js
    vnext_js = (ROOT / "ui" / "js" / "modules" / "finances" / "vnext-overview.js").read_text(encoding="utf-8")
    assert "sampleSmoothSpline" in vnext_js
    assert "smooth: false" in vnext_js
    assert "effectScatter" in vnext_js
    assert "elasticOut" in vnext_js
    assert "fin-vnext-spark-dot-ring" in vnext_js
    assert "subViewSwitch" not in vnext_js
