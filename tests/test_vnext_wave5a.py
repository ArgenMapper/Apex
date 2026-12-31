"""Pruebas automatizadas — Cierre 5A Apex vNext.

Verifica:
1. Profesionalización total (Pro único sin selector Pro|RPG, 1 solo botón Privacidad, cero badges RPG).
2. Dos estructuras internas (Bento y Sidebar Clásica), migración silenciosa de director/dock -> bento,
   rail lateral oculto en Hub Solar y avatar circular persistente en barra superior.
3. Hub Solar 3D pulido: lunas 3D rocosas (moon.jpg + bumpMap) con radio 1.35x-1.75x, cámara elevada,
   módulo desactivado 100% estático y anillo de progreso al activar.
4. Animación de trazado progresivo ("dibujar línea") al abrir y al pasar el cursor (pointerenter + cooldown)
   en todos los KPI sparklines (incluido Patrimonio total) y gráficos ECharts (Finanzas y BI Personal).
5. Instalador C# fiel al cuaderno + sincronización limpia via initial_modules.json sin sobrescribir perfiles existentes.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

from core.paths import AppPaths
from core.storage import LocalJsonBackend

ROOT = Path(__file__).resolve().parent.parent


def test_wave5a_clean_install_initial_modules_and_existing_profile_safety(tmp_path: Path) -> None:
    """initial_modules.json se aplica una sola vez en instalación limpia y jamás pisa perfiles existentes."""
    data_dir = tmp_path / "clean_install"
    data_dir.mkdir(parents=True, exist_ok=True)
    seed_file = data_dir / "initial_modules.json"
    seed_file.write_text(
        json.dumps(
            {
                "finance": True,
                "growth": True,
                "entertainment": False,
                "wiki": False,
                "strata": False,
                "source": "installer",
            }
        ),
        encoding="utf-8",
    )

    storage = LocalJsonBackend(AppPaths.create(data_dir), clean_seed=True)
    cfg, state, _codex = storage.initialize()

    # 1) Respetó los módulos elegidos en el instalador y consumió el archivo semilla
    assert not seed_file.exists()
    mods = cfg.get("ui_prefs", {}).get("module_states", {})
    assert mods == {
        "finance": True,
        "growth": True,
        "entertainment": False,
        "wiki": False,
        "strata": False,
    }
    assert cfg["ui_prefs"]["ui_layout"] == "bento"
    assert cfg["ui_prefs"]["onboarding_completed"] is False
    # 2) Nuevo perfil arranca en modo profesional
    assert state["operator"]["app_mode"] == "pro"

    # 3) Si ya existe config.json (perfil previo), otro initial_modules.json jamás lo sobrescribe
    seed_file.write_text(
        json.dumps(
            {
                "finance": False,
                "growth": False,
                "entertainment": True,
                "wiki": True,
                "strata": True,
            }
        ),
        encoding="utf-8",
    )
    reloaded = storage.load_config()
    assert reloaded["ui_prefs"]["module_states"]["finance"] is True
    assert reloaded["ui_prefs"]["module_states"]["entertainment"] is False

    # 4) Guardia >= 1 módulo activo si el JSON trajera todos en false
    empty_dir = tmp_path / "all_false_install"
    empty_dir.mkdir(parents=True, exist_ok=True)
    (empty_dir / "initial_modules.json").write_text(
        json.dumps(
            {
                "finance": False,
                "growth": False,
                "entertainment": False,
                "wiki": False,
                "strata": False,
            }
        ),
        encoding="utf-8",
    )
    st2 = LocalJsonBackend(AppPaths.create(empty_dir), clean_seed=True)
    cfg2 = st2.load_config()
    assert cfg2["ui_prefs"]["module_states"]["finance"] is True


def test_wave5a_professionalization_two_layouts_and_hub_solar_polish() -> None:
    app_js = (ROOT / "ui" / "js" / "app.js").read_text(encoding="utf-8")
    state_js = (ROOT / "ui" / "js" / "state.js").read_text(encoding="utf-8")
    settings_js = (ROOT / "ui" / "js" / "modules" / "settings.js").read_text(encoding="utf-8")
    onb_js = (ROOT / "ui" / "js" / "modules" / "onboarding.js").read_text(encoding="utf-8")
    hub_js = (ROOT / "ui" / "js" / "modules" / "hub-director.js").read_text(encoding="utf-8")
    overview_js = (ROOT / "ui" / "js" / "modules" / "finances" / "vnext-overview.js").read_text(encoding="utf-8")
    echart_js = (ROOT / "ui" / "js" / "modules" / "finances" / "echarts-bridge.js").read_text(encoding="utf-8")
    vnext_css = (ROOT / "ui" / "vnext.css").read_text(encoding="utf-8")

    # 1. Adiós Modo RPG y duplicado de Privacidad en Hub
    assert "id: 'app-mode-switch'" not in app_js
    assert "export function isProMode() {\n  return true;\n}" in state_js
    assert "data-director-privacy" not in hub_js
    assert "data-topbar-privacy-btn" in app_js

    # 2. Solo 2 estructuras (Bento y Sidebar Clásica) + Avatar circular persistente en Topbar
    assert "makeLayoutBtn('director'" not in app_js
    assert "makeLayoutBtn('dock'" not in app_js
    assert "data-topbar-profile-avatar" in app_js
    assert "app-bento-profile-chip" not in app_js
    assert "{ id: 'dock'" not in settings_js
    assert "id: 'dock'" not in onb_js
    assert "id: 'bento'" in onb_js and "id: 'standard'" in onb_js

    # 3. Hub Solar 3D pulido: lunas rocosas compactas + anillo de activación + estático si disabled
    assert "bumpMap: moonBumpTex" in hub_js
    assert "node.slot.r * 1.74" in hub_js and "node.slot.r * 1.35" in hub_js
    assert "dir-activate-progress-svg" in hub_js
    assert "if (isLive && pm.enabled)" in hub_js

    # 4. Animación de trazado progresivo al abrir y al hover con cooldown en sparklines y ECharts
    assert "onPointerenter" in overview_js
    assert "REPLAY_COOLDOWN_MS = 1350" in overview_js
    assert "data-spark-replay-count" in overview_js
    assert "HOVER_REPLAY_COOLDOWN_MS = 1350" in echart_js
    assert "chartHoverReplayCount" in echart_js

    # 5. Cero blur en vnext.css (ignorando comentarios)
    vnext_no_comments = re.sub(r"/\*.*?\*/", "", vnext_css, flags=re.S).lower()
    assert "backdrop-filter: blur" not in vnext_no_comments


def test_wave5a_installer_notebook_modules_and_clean_seed() -> None:
    inst_py = (ROOT / "installer" / "build_installer.py").read_text(encoding="utf-8")

    assert "_cardFinance" in inst_py
    assert "_cardMediaWiki" in inst_py
    assert "_cardGrowth" in inst_py
    assert "_cardStrata" in inst_py
    assert "Finanzas y Patrimonio" in inst_py
    assert "Entretenimiento y Códice" in inst_py
    assert "Personalizar ubicación y accesos" in inst_py
    assert "initial_modules.json" in inst_py
    assert "!File.Exists(existingCfg) && !File.Exists(existingState)" in inst_py


def test_wave5a_legacy_aegis_to_apex_migration_preserves_original(tmp_path: Path) -> None:
    """Si Apex está vacío/default y legacy AEGIS tiene datos reales, migra íntegramente sin borrar el original."""
    from core.paths import migrate_legacy_aegis_data_if_needed

    legacy = tmp_path / "AEGIS"
    apex = tmp_path / "Apex"
    legacy.mkdir(parents=True)
    (legacy / "command_state.json").write_text(
        json.dumps(
            {
                "operator": {"name": "Kaiden", "app_mode": "pro"},
                "treasury": {"transactions": [{"id": "tx1", "amount_cents": 50000}]},
                "tasks": [{"id": "t1", "title": "Revisar balance"}],
            }
        ),
        encoding="utf-8",
    )
    (legacy / "config.json").write_text(json.dumps({"theme": "theme-night"}), encoding="utf-8")
    (legacy / "codexes").mkdir()
    (legacy / "codexes" / "main.codex.json").write_text(json.dumps({"entities": [{"id": "e1"}]}), encoding="utf-8")

    # 1) Migra cuando Apex no existe todavía y escribe marcador .migrated_from_aegis
    migrated = migrate_legacy_aegis_data_if_needed(apex, legacy)
    assert migrated is True
    assert (apex / "command_state.json").is_file()
    assert (apex / ".migrated_from_aegis").is_file()
    assert json.loads((apex / "command_state.json").read_text(encoding="utf-8"))["operator"]["name"] == "Kaiden"
    assert (apex / "codexes" / "main.codex.json").is_file()
    # Original AEGIS intacto
    assert (legacy / "command_state.json").is_file()

    # 2) No sobrescribe si Apex ya tiene datos reales
    (apex / "command_state.json").write_text(
        json.dumps({"operator": {"name": "KaidenActualizado"}, "treasury": {"transactions": [{"id": "tx2"}]}}),
        encoding="utf-8",
    )
    migrated_again = migrate_legacy_aegis_data_if_needed(apex, legacy)
    assert migrated_again is False
    assert json.loads((apex / "command_state.json").read_text(encoding="utf-8"))["operator"]["name"] == "KaidenActualizado"

    # 3) Instalación limpia en PC sin AEGIS: no crea marcador ni falla
    clean_apex = tmp_path / "CleanPC" / "Apex"
    clean_legacy = tmp_path / "CleanPC" / "AEGIS"
    assert migrate_legacy_aegis_data_if_needed(clean_apex, clean_legacy) is False
    assert not (clean_apex / ".migrated_from_aegis").exists()


def test_final_close_anti_clip_path_tour_and_modular_strip() -> None:
    """Verifica barrido anti clip-path, tutorial continuo Finanzas (4+ pasos BI) y clasificador modular del instalador."""
    styles_css = (ROOT / "ui" / "styles.css").read_text(encoding="utf-8")
    vnext_css = (ROOT / "ui" / "vnext.css").read_text(encoding="utf-8")
    tour_js = (ROOT / "ui" / "js" / "modules" / "tour.js").read_text(encoding="utf-8")
    inst_py = (ROOT / "installer" / "build_installer.py").read_text(encoding="utf-8")

    # Cero clip-path: polygon en estilos
    assert "clip-path: polygon" not in styles_css
    assert "clip-path: polygon" not in vnext_css

    # Tutorial continuo Finanzas con >= 4 pasos de BI Personal + Inflación + Movimientos
    for step_id in (
        "finance.kpis",
        "finance.bi.diagnosis",
        "finance.bi.burnrate",
        "finance.bi.trend6m",
        "finance.bi.fixed",
        "finance.movements",
        "finance.inflation",
        "finance.church",
    ):
        assert step_id in tour_js, f"Falta paso {step_id} en tour.js"
    assert "onBeforeStep" in tour_js

    # Instalador modular real que clasifica y omite archivos por módulo
    assert "ClassifyOptionalModule" in inst_py
    assert "no_finance.flag" in inst_py
    assert "no_growth.flag" in inst_py
    assert "no_entertainment.flag" in inst_py
    assert "/NOFINANCE" in inst_py


def test_msg_b_entertainment_roulette_and_keyboard_tours() -> None:
    """Verifica rediseño ancho completo de Entretenimiento, Ruleta offline y tutoriales con Flecha Izq/Der + waitForTourTarget."""
    state_js = (ROOT / "ui" / "js" / "state.js").read_text(encoding="utf-8")
    atlas_js = (ROOT / "ui" / "js" / "modules" / "atlas.js").read_text(encoding="utf-8")
    roulette_js = (ROOT / "ui" / "js" / "modules" / "media-roulette.js").read_text(encoding="utf-8")
    tour_js = (ROOT / "ui" / "js" / "modules" / "tour.js").read_text(encoding="utf-8")

    # 4 vistas limpias de Entretenimiento
    assert "Vistas y favoritas" in state_js
    assert "entertainment-roulette" in state_js
    assert "media-fullwidth-catalog" in atlas_js
    assert "renderMediaRouletteView" in atlas_js
    assert "boardgame" in atlas_js

    # Ruleta 100% offline con 2 modos, eliminación y guardado de listas
    assert "data-roulette-spin-btn" in roulette_js
    assert "data-roulette-eliminate-chk" in roulette_js
    assert "data-roulette-save-list" in roulette_js
    assert "innerHTML" not in roulette_js

    # Tutoriales con ArrowRight, ArrowLeft, Escape y waitForTourTarget (MutationObserver + rAF)
    assert "export function waitForTourTarget" in tour_js
    assert "MutationObserver" in tour_js
    assert "ev.key === 'ArrowRight'" in tour_js
    assert "ev.key === 'ArrowLeft'" in tour_js
    assert "entertainment.roulette" in tour_js
    assert "settings.account" in tour_js


def test_msg1_offline_libs_orbit_svgloader_lottie_and_clean_settings() -> None:
    """Compuerta 1 (Mensaje 1): OrbitControls + SVGLoader + lottie_light + 25 JSONs offline, cero SAO/#AEGIS-, topbar limpia y Ajustes honestos."""
    import json

    assert (ROOT / "ui" / "vendor" / "three" / "OrbitControls.js").is_file()
    assert (ROOT / "ui" / "vendor" / "three" / "SVGLoader.js").is_file()
    assert (ROOT / "ui" / "vendor" / "lottie" / "lottie_light.min.js").is_file()
    assert (ROOT / "ui" / "assets" / "lottie" / "lottie-registry.js").is_file()
    lottie_jsons = list((ROOT / "ui" / "assets" / "lottie").glob("*.json"))
    assert len(lottie_jsons) >= 15

    versions = json.loads((ROOT / "ui" / "vendor" / "VERSIONS.json").read_text(encoding="utf-8"))
    vfiles = {e["file"] for e in versions["files"]}
    assert "ui/vendor/three/OrbitControls.js" in vfiles
    assert "ui/vendor/three/SVGLoader.js" in vfiles
    assert "ui/vendor/lottie/lottie_light.min.js" in vfiles
    assert "ui/assets/lottie/fire.json" in vfiles

    hub_js = (ROOT / "ui" / "js" / "modules" / "hub-director.js").read_text(encoding="utf-8")
    assert "OrbitControls" in hub_js
    assert "createSpaceLitPlanetEmblemTexture" in hub_js
    assert "antiConjBoost" in hub_js
    assert "buildPlanet3DEmblem" in hub_js

    lottie_comp = (ROOT / "ui" / "js" / "components" / "lottie-icon.js").read_text(encoding="utf-8")
    assert ".innerHTML" not in lottie_comp
    assert "mountLottieIcons" in lottie_comp

    settings_js = (ROOT / "ui" / "js" / "modules" / "settings.js").read_text(encoding="utf-8")
    assert "Selector Flotante SAO" not in settings_js
    assert "Abrir Menú de Temas SAO" not in settings_js
    assert "Ocultar del Hub" in settings_js
    assert "Desinstalar módulo" in settings_js

    vnext_css = (ROOT / "ui" / "vnext.css").read_text(encoding="utf-8")
    assert "padding: 10px 38px 10px 14px !important;" in vnext_css


def test_msg2_driverjs_spinwheel_and_entertainment_persistence(tmp_path: Path) -> None:
    """Mensaje 2: Driver.js + spin-wheel offline y persistencia real en disco de Entretenimiento al reiniciar."""
    import json
    from core.bridge import AegisBridge
    from core.paths import AppPaths
    from core.storage import LocalJsonBackend

    # 1. Librerías vendoreadas 100% offline y registradas en VERSIONS.json
    assert (ROOT / "ui" / "vendor" / "driver" / "driver.js.iife.js").is_file()
    assert (ROOT / "ui" / "vendor" / "driver" / "driver.css").is_file()
    assert (ROOT / "ui" / "vendor" / "spin-wheel" / "spin-wheel-esm.js").is_file()

    versions = json.loads((ROOT / "ui" / "vendor" / "VERSIONS.json").read_text(encoding="utf-8"))
    vfiles = {e["file"] for e in versions["files"]}
    assert "ui/vendor/driver/driver.js.iife.js" in vfiles
    assert "ui/vendor/driver/driver.css" in vfiles
    assert "ui/vendor/spin-wheel/spin-wheel-esm.js" in vfiles

    # 2. Motor Driver.js en tour.js y spin-wheel en media-roulette.js (cero innerHTML)
    tour_js = (ROOT / "ui" / "js" / "modules" / "tour.js").read_text(encoding="utf-8")
    roulette_js = (ROOT / "ui" / "js" / "modules" / "media-roulette.js").read_text(encoding="utf-8")
    assert "window.driver?.js?.driver" in tour_js
    assert "prepareAndWaitTarget" in tour_js
    assert "allowKeyboardControl: true" in tour_js
    assert ".innerHTML" not in tour_js
    assert "spin-wheel-esm.js" in roulette_js
    assert "new Wheel(" in roulette_js
    assert ".innerHTML" not in roulette_js

    # 3. Persistencia real en disco sobreviviendo reinicio completo de LocalJsonBackend
    data_dir = tmp_path / "ApexPersistTest"
    paths1 = AppPaths.create(data_dir)
    storage1 = LocalJsonBackend(paths=paths1, clean_seed=True)
    storage1.initialize()
    bridge1 = AegisBridge(storage1)

    payload = {
        "media_tracker": {
            "initialized": True,
            "items": [
                {
                    "id": "med-paraver-1",
                    "title": "Dune: Parte Dos",
                    "kind": "movie",
                    "status": "pending",
                    "platform": "Cine",
                    "genre": "Ciencia Ficción",
                    "durationMin": 166,
                    "rating": 9.2,
                    "favorite": False,
                },
                {
                    "id": "med-bg-1",
                    "title": "Catan",
                    "kind": "boardgame",
                    "status": "completed",
                    "platform": "Mesa física",
                    "genre": "Estrategia",
                    "minPlayers": 3,
                    "maxPlayers": 4,
                    "avgMinutes": 75,
                    "playsCount": 7,
                    "complexity": "Estratégico",
                    "expansions": "Navegantes, Ciudades y Caballeros",
                    "rating": 9.0,
                    "favorite": True,
                },
            ],
            "platforms": ["Netflix", "Cine", "Mesa física"],
            "genres": ["Ciencia Ficción", "Estrategia"],
            "custom_kinds": {
                "custom_kdrama": {
                    "label": "K-Drama",
                    "color": "#EC4899",
                    "trackingType": "episodes",
                },
                "custom_rol": {
                    "label": "Rol de Mesa",
                    "color": "#F97316",
                    "trackingType": "boardgame",
                },
            },
            "roulette_lists": [
                {
                    "id": "lst_mesa_noche",
                    "name": "Noche de Juegos",
                    "options": ["Catan", "Azul", "Ticket to Ride", "Dixit"],
                }
            ],
            "roulette_history": [
                {"label": "Catan", "mode": "custom", "at": "21:30"}
            ],
        }
    }
    res = json.loads(bridge1.dispatch("media.sync", json.dumps(payload)))
    assert res["ok"] is True

    # Simular reinicio completo creando una nueva instancia limpia de LocalJsonBackend
    paths2 = AppPaths.create(data_dir)
    storage2 = LocalJsonBackend(paths=paths2, clean_seed=False)
    reloaded = storage2.load_command_state()
    mt = reloaded.get("media_tracker") or {}
    assert mt.get("initialized") is True
    by_id = {x["id"]: x for x in mt.get("items") or []}
    assert by_id["med-paraver-1"]["status"] == "pending"
    assert by_id["med-bg-1"]["kind"] == "boardgame"
    assert by_id["med-bg-1"]["minPlayers"] == 3
    assert by_id["med-bg-1"]["maxPlayers"] == 4
    assert by_id["med-bg-1"]["avgMinutes"] == 75
    assert by_id["med-bg-1"]["playsCount"] == 7
    assert by_id["med-bg-1"]["complexity"] == "Estratégico"
    assert by_id["med-bg-1"]["expansions"] == "Navegantes, Ciudades y Caballeros"
    assert mt["custom_kinds"]["custom_kdrama"]["trackingType"] == "episodes"
    assert mt["custom_kinds"]["custom_rol"]["trackingType"] == "boardgame"
    assert mt["roulette_lists"][0]["name"] == "Noche de Juegos"
    assert len(mt["roulette_lists"][0]["options"]) == 4
    assert mt["roulette_history"][0]["label"] == "Catan"


def test_polish_8_points_fluent3d_noto_tour_games_shared_service(tmp_path: Path) -> None:
    """Verifica emblemas Fluent 3D, Noto Lottie multicolor, tour de Finanzas->movements, Juegos de mesa y digitales, y servicio compartido (Vaquita)."""
    import json
    from core.bridge import AegisBridge
    from core.paths import AppPaths
    from core.storage import LocalJsonBackend

    # 1. Los 5 emblemas Microsoft Fluent 3D existen 100% offline y están registrados en VERSIONS.json
    versions = json.loads((ROOT / "ui" / "vendor" / "VERSIONS.json").read_text(encoding="utf-8"))
    vfiles = {e["file"] for e in versions["files"]}
    for mod in ("finance", "growth", "entertainment", "wiki", "strata"):
        rel = f"ui/assets/planets/emblems/{mod}.png"
        assert (ROOT / rel).is_file()
        assert rel in vfiles

    # 2. Motor Lottie multicolor tiene los 28 íconos Noto en MULTICOLOR_ICONS
    lottie_js = (ROOT / "ui" / "js" / "components" / "lottie-icon.js").read_text(encoding="utf-8")
    for icon_name in ("money_bag", "rocket", "clapper", "game_die", "book_color", "palette_color", "gear_color", "eyes_color", "lock_color"):
        assert f"'{icon_name}'" in lottie_js

    # 3. Tutorial de Finanzas navega a 'movements' (no 'ledger') y protege contra spotlight de pantalla completa
    tour_js = (ROOT / "ui" / "js" / "modules" / "tour.js").read_text(encoding="utf-8")
    assert "ensureFinanceSubView('movements')" in tour_js
    assert "ensureFinanceSubView('ledger')" not in tour_js
    assert "isTooBigFullViewport" in tour_js

    # 4. Entretenimiento: Juegos de mesa separados de videojuegos + módulo dedicado boardgames.js
    state_js = (ROOT / "ui" / "js" / "state.js").read_text(encoding="utf-8")
    atlas_js = (ROOT / "ui" / "js" / "modules" / "atlas.js").read_text(encoding="utf-8")
    bg_js = (ROOT / "ui" / "js" / "modules" / "boardgames.js").read_text(encoding="utf-8")
    assert "proLabel: 'Juegos de mesa'" in state_js
    assert "renderBoardGamesView" in atlas_js
    assert "data-boardgame-modal" in bg_js

    # 5. Finanzas: Servicio compartido tipo Vaquita persiste en disco y descuenta 1/N cuando es split_only_mine
    data_dir = tmp_path / "apex_shared_obl"
    paths = AppPaths.create(data_dir)
    storage = LocalJsonBackend(paths=paths, clean_seed=True)
    bridge = AegisBridge(storage=storage)
    ob_payload = {
        "name": "Internet Fibra Compartida",
        "category": "servicios",
        "amount_cents": 4000000,  # $40.000
        "due_day": 10,
        "status": "paid",
        "paid_ym": "2026-11",
        "is_shared": True,
        "shared_people": 4,
        "shared_payer_mode": "split_only_mine",
        "shared_participants": [
            {"name": "Nico", "paid": True},
            {"name": "Sofi", "paid": False},
            {"name": "Lucas", "paid": False},
        ],
    }
    res = json.loads(bridge.dispatch("treasury.obligation.save", json.dumps(ob_payload)))
    assert res["ok"] is True
    saved_ob = res["data"]["obligation"]
    assert saved_ob["is_shared"] is True
    assert saved_ob["shared_people"] == 4
    assert saved_ob["shared_payer_mode"] == "split_only_mine"
    assert len(saved_ob["shared_participants"]) == 3
    assert saved_ob["shared_participants"][0] == {"name": "Nico", "paid": True}

    # Verificar que la transacción descontada en la cuenta fue exactamente 1/4 ($10.000 = 1.000.000 centavos)
    reloaded = LocalJsonBackend(paths=AppPaths.create(data_dir), clean_seed=False).load_command_state()["treasury"]
    linked_txs = [t for t in reloaded.get("transactions", []) if t.get("obligation_id") == saved_ob["id"] and t.get("deleted_at") is None]
    assert len(linked_txs) == 1
    assert linked_txs[0]["amount_cents"] == 1000000
    assert "1/4" in linked_txs[0]["concept"]

    # 6. Servicio compartido en modo "Yo pago el total y me transfieren" (i_pay_collect_others) guarda completo sin crashear
    ob_collect = {
        "name": "Netflix Familiar",
        "category": "suscripciones",
        "amount_cents": 2000000,  # $20.000
        "due_day": 15,
        "status": "paid",
        "paid_ym": "2026-11",
        "is_shared": True,
        "shared_people": 4,
        "shared_payer_mode": "i_pay_collect_others",
        "shared_participants": [
            {"name": "Nico", "paid": False},
            {"name": "Sofi", "paid": True},
        ],
    }
    res2 = json.loads(bridge.dispatch("treasury.obligation.save", json.dumps(ob_collect)))
    assert res2["ok"] is True
    saved2 = res2["data"]["obligation"]
    assert saved2["shared_payer_mode"] == "i_pay_collect_others"
    reloaded2 = LocalJsonBackend(paths=AppPaths.create(data_dir), clean_seed=False).load_command_state()["treasury"]
    tx2 = [t for t in reloaded2.get("transactions", []) if t.get("obligation_id") == saved2["id"] and t.get("deleted_at") is None]
    assert len(tx2) == 1
    assert tx2[0]["amount_cents"] == 2000000

    # 7. Anti-crash QtWebEngine en main.py + safe-select DOM global (cero popups OS nativos) + DCompPresenter desactivado
    main_py = (ROOT / "main.py").read_text(encoding="utf-8")
    assert "_flush_motion_visibility" in main_py
    assert "activePopupWidget" in main_py
    assert "_on_render_process_terminated" in main_py
    display_prefs_py = (ROOT / "core" / "display_prefs.py").read_text(encoding="utf-8")
    assert "DCompPresenter" in display_prefs_py
    safe_select_js = (ROOT / "ui" / "js" / "components" / "safe-select.js").read_text(encoding="utf-8")
    assert ".innerHTML" not in safe_select_js
    assert "installSafeSelectEngine" in safe_select_js
    app_js = (ROOT / "ui" / "js" / "app.js").read_text(encoding="utf-8")
    assert "installSafeSelectEngine()" in app_js
    assert "data-theme-label" not in app_js
    treasury_js = (ROOT / "ui" / "js" / "modules" / "treasury.js").read_text(encoding="utf-8")
    assert "ob-shared-mode-seg" in treasury_js
    assert "data-obl-shared-mode-opt" in treasury_js

    # 8. Watchdog de recuperación GPU (v5: restaura standard_stable y nunca degrada silenciosamente a software_safe)
    assert "_auto_protect_gpu_mode" in main_py
    assert ".gpu_watchdog_v5" in main_py
    assert "--disable-zero-copy" in display_prefs_py
    assert "gpu_session.lock" in main_py
    assert "_directorCleanup()" in app_js
    hub_src = (ROOT / "ui" / "js" / "modules" / "hub-director.js").read_text(encoding="utf-8")
    assert "forceContextLoss" in hub_src
    motion_js = (ROOT / "ui" / "js" / "core" / "motion.js").read_text(encoding="utf-8")
    assert "this._gpuMode === 'software_safe'" not in motion_js


def test_gpu_watchdog_v5_restores_standard_stable_and_never_auto_downgrades(tmp_path: Path, monkeypatch) -> None:
    import main as app_main

    monkeypatch.setenv("AEGIS_DATA_DIR", str(tmp_path))
    (tmp_path / "gpu_session.lock").write_text("99999", encoding="utf-8")
    (tmp_path / ".gpu_crash_count").write_text("2", encoding="utf-8")
    (tmp_path / ".gpu_watchdog_v4").write_text("1", encoding="utf-8")

    # Primera ejecución tras actualizar: limpia locks y restaura standard_stable
    prefs, switched = app_main._auto_protect_gpu_mode({"version": 1, "gpu_mode": "software_safe"})
    assert switched is True
    assert prefs["gpu_mode"] == "standard_stable"
    assert (tmp_path / ".gpu_watchdog_v5").is_file()
    assert not (tmp_path / "gpu_session.lock").exists()
    assert not (tmp_path / ".gpu_crash_count").exists()

    # Ejecuciones posteriores: jamás degrada standard_stable a software_safe automáticamente
    for _ in range(3):
        prefs2, switched2 = app_main._auto_protect_gpu_mode({"version": 1, "gpu_mode": "standard_stable"})
        assert switched2 is False
        assert prefs2["gpu_mode"] == "standard_stable"





