"""Pruebas de regresión de la Oleada 3 (Onboarding del Cuaderno + Tour Modular + Previews + Bloque A)."""

from __future__ import annotations

import re
from pathlib import Path

from core.bridge import _normalize_ui_prefs
from core.schemas import validate_config

ROOT = Path(__file__).resolve().parents[1]


def test_wave3_onboarding_and_tour_schema_persistence(tmp_path: Path) -> None:
    from core.paths import AppPaths
    from core.storage import LocalJsonBackend

    paths = AppPaths.create(tmp_path)
    storage = LocalJsonBackend(paths, clean_seed=True)
    cfg = storage.load_config()

    prefs = _normalize_ui_prefs(
        {
            "ui_layout": "director",
            "onboarding_completed": True,
            "onboarding_step": 4,
            "onboarding_profile": {
                "name": "Alex",
                "isStudent": True,
                "activities": ["work", "freelance"],
                "currency": "ARS",
            },
            "tour_progress": {
                "core_done": True,
                "core_step": 0,
                "modules_done": {"finance": True, "growth": True},
            },
        },
        base=cfg.get("ui_prefs"),
    )
    cfg["ui_prefs"] = prefs
    validate_config(cfg)
    storage.save_config(cfg)

    reloaded = storage.load_config()
    u = reloaded["ui_prefs"]
    assert u["onboarding_completed"] is True
    assert u["onboarding_step"] == 4
    assert u["onboarding_profile"]["isStudent"] is True
    assert u["tour_progress"]["core_done"] is True
    assert u["tour_progress"]["modules_done"]["finance"] is True


def test_wave3_structure_previews_and_assets_exist() -> None:
    prev_dir = ROOT / "ui" / "assets" / "previews"
    for name in (
        "bento-night.jpg",
        "bento-paper.jpg",
        "director-night.jpg",
        "director-paper.jpg",
        "standard-night.jpg",
        "standard-paper.jpg",
    ):
        fp = prev_dir / name
        assert fp.is_file(), f"Falta miniatura de estructura: {name}"
        assert fp.stat().st_size > 8000, f"Miniatura demasiado pequeña o vacía: {name}"


def test_wave3_security_zero_blur_and_bloque_a_guards() -> None:
    css = re.sub(r"/\*[\s\S]*?\*/", "", (ROOT / "ui" / "vnext.css").read_text(encoding="utf-8"))
    assert "backdrop-filter" not in css
    assert not re.search(r"filter\s*:\s*blur", css)

    for rel in (
        "ui/js/modules/onboarding.js",
        "ui/js/modules/tour.js",
        "ui/js/modules/hub-director.js",
        "ui/js/modules/finances/vnext-overview.js",
    ):
        js = (ROOT / rel).read_text(encoding="utf-8")
        assert ".innerHTML" not in js, f".innerHTML detectado en {rel}"

    # Bloque 1: pulso viajero con precisión matemática usando sampleSmoothSpline compartido en eje X continuo
    ech_js = (ROOT / "ui" / "js" / "modules" / "finances" / "echarts-bridge.js").read_text(encoding="utf-8")
    vnext_js = (ROOT / "ui" / "js" / "modules" / "finances" / "vnext-overview.js").read_text(encoding="utf-8")
    assert "export function sampleSmoothSpline(" in ech_js
    assert "sampleSmoothSpline(" in vnext_js
    assert "smooth: false" in vnext_js

    # Hub Solar 3D universal con lunas interactivas y shader orbital de degradado
    dir_js = (ROOT / "ui" / "js" / "modules" / "hub-director.js").read_text(encoding="utf-8")
    assert "function getModuleMoons(" in dir_js
    assert "uPlanetAngle" in dir_js
    assert "dir-moon-btn" in dir_js

    # Ajustes incluye botón "Repetir onboarding"
    settings_js = (ROOT / "ui" / "js" / "modules" / "settings.js").read_text(encoding="utf-8")
    assert "Repetir onboarding" in settings_js
    assert "settings-replay-onboarding-btn" in settings_js
