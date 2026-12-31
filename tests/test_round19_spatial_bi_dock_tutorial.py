"""Pruebas de regresión Ronda 19:
- Universo espacial a pantalla completa en Hub Bento y tema Órbita Estelar.
- Restauración del Hub Clásico Opción B completo.
- Rediseño minimalista y redondeado del Hub de Dock.
- Gráficos ECharts 3D con animación continua en toda la app y renovación de BI Personal.
- Tutorial dinámico adaptado a la estructura activa (bento / dock / standard).
- Actualización del instalador (v1.8.0) con ui/vendor/echarts.min.js incluido.
"""

from pathlib import Path


def test_round19_fullscreen_spatial_hub_and_theme_backdrop():
    root = Path(__file__).resolve().parent.parent
    app_js = (root / "ui" / "js" / "app.js").read_text(encoding="utf-8")
    css = (root / "ui" / "styles.css").read_text(encoding="utf-8")

    # Canvas espacial anclado a pantalla completa (position: fixed; 100vw x 100vh)
    assert "position: fixed;" in css and "width: 100vw;" in css and "height: 100vh;" in css
    assert "body.theme-sao-aincrad #app-theme-Backdrop" in css

    # Detalles espaciales avanzados en startHubOrbitalCanvas y renderThemeBackdrop
    assert "constellationLines" in app_js
    assert "asteroids" in app_js
    assert "stellarNebulaA" in app_js and "stellarNebulaB" in app_js
    assert 'querySelector(\'.hub-orbital-core\')' in app_js or "querySelector('.hub-orbital-core')" in app_js
    assert "getBoundingClientRect()" in app_js


def test_round19_classic_hub_restored_and_dock_minimal_rounded():
    root = Path(__file__).resolve().parent.parent
    app_js = (root / "ui" / "js" / "app.js").read_text(encoding="utf-8")
    css = (root / "ui" / "styles.css").read_text(encoding="utf-8")

    # Hub Clásico completo restaurado (Estación de Foco 92x92 + Pulso Financiero + 3 widgets)
    assert "hub-classic-op-row" in app_js
    assert "hub-classic-focus-strip" in app_js
    assert "Estación de Foco" in app_js
    assert "Pulso Financiero" in app_js
    assert "Racha & Hábitos" in app_js
    assert "Códice & Cultura" in app_js
    assert "Ritmo Semanal" in app_js

    # Dock Hub minimalista y redondeado
    assert "hub-dock-workspace is-minimal-rounded" in app_js
    assert ".hub-dock-workspace.is-minimal-rounded" in css
    assert "border-radius: 30px !important;" in css


def test_round19_bi_echarts_continuous_motion_and_tutorial_structures():
    root = Path(__file__).resolve().parent.parent
    bridge_js = (root / "ui" / "js" / "modules" / "finances" / "echarts-bridge.js").read_text(encoding="utf-8")
    bi_js = (root / "ui" / "js" / "modules" / "finances" / "bi-charts.js").read_text(encoding="utf-8")
    treasury_js = (root / "ui" / "js" / "modules" / "treasury.js").read_text(encoding="utf-8")
    inf_js = (root / "ui" / "js" / "modules" / "finances" / "inflation-charts.js").read_text(encoding="utf-8")
    cmd_js = (root / "ui" / "js" / "modules" / "command.js").read_text(encoding="utf-8")
    atlas_js = (root / "ui" / "js" / "modules" / "atlas.js").read_text(encoding="utf-8")
    tut_js = (root / "ui" / "js" / "modules" / "tutorial.js").read_text(encoding="utf-8")

    # ECharts con buildEChartGauge y movimiento continuo en barras
    assert "export function buildEChartGauge" in bridge_js
    assert "waveTick" in bridge_js

    # BI Personal + Inflación + Growth + Entretenimiento usan ECharts animados
    assert "buildEChartBars" in bi_js and "buildEChartLineArea" in bi_js and "buildBiExpandBtn" in bi_js
    assert "buildEChartGauge" in treasury_js
    assert "buildEChartLineArea" in inf_js
    assert "buildEChartBars" in cmd_js and "buildEChartGauge" in cmd_js
    assert "buildEChartBars" in atlas_js and "buildEChartDonut" in atlas_js

    # Tutorial dinámico por estructura (sin menciones residuales de la palabra prohibida)
    assert "uiLayout === 'dock'" in tut_js
    assert "uiLayout === 'standard'" in tut_js
    assert "data-tutorial-layout-badge" in tut_js
    assert "SAO" not in tut_js


def test_round19_installer_version_and_echarts_bundle():
    root = Path(__file__).resolve().parent.parent
    py_inst = (root / "installer" / "build_installer.py").read_text(encoding="utf-8")
    iss = (root / "installer" / "aegis_setup.iss").read_text(encoding="utf-8")

    assert 'APP_VERSION = "1.8.0"' in py_inst
    assert '#define MyAppVersion "1.8.0"' in iss
    assert (root / "ui" / "vendor" / "echarts.min.js").is_file()
