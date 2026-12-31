"""Tests de contratos y estabilidad para los 3 fixes del motor de tutoriales Driver.js."""

from __future__ import annotations

from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def test_hub_tour_forces_navigation_to_solar_hub_and_closes_settings() -> None:
    tour_js = (ROOT / "ui" / "js" / "modules" / "tour.js").read_text(encoding="utf-8")
    assert "async function ensureHubSolarView()" in tour_js
    assert "await ensureHubSolarView();" in tour_js
    assert "window.__aegisNavigateHub()" in tour_js
    assert "prepare: () => ensureHubSolarView()" in tour_js


def test_last_tour_step_finalizes_without_looping_back_to_step_one() -> None:
    tour_js = (ROOT / "ui" / "js" / "modules" / "tour.js").read_text(encoding="utf-8")
    assert "allowKeyboardControl: false" in tour_js
    assert "const finalizeAndCloseTour = () => {" in tour_js
    assert "if (!driverObj.hasNextStep() || currentIdx >= steps.length - 1)" in tour_js
    assert "onDestroyStarted:" in tour_js
    assert "tour_completed: true" in tour_js


def test_growth_tour_freezes_global_rerenders_to_prevent_flicker() -> None:
    tour_js = (ROOT / "ui" / "js" / "modules" / "tour.js").read_text(encoding="utf-8")
    app_js = (ROOT / "ui" / "js" / "app.js").read_text(encoding="utf-8")
    cmd_js = (ROOT / "ui" / "js" / "modules" / "command.js").read_text(encoding="utf-8")

    assert "window.__apexTourActive = true" in tour_js
    assert "window.__apexTourActive = false" in tour_js
    assert "window.__apexTourNavigating = true" in tour_js
    assert "if (window.__apexTourActive) return;" in app_js
    assert "if (window.__apexTourActive) {" in app_js
    assert ".driver-overlay, [data-tour-popover=\"1\"]" in app_js
    assert cmd_js.count("window.__apexTourActive && !window.__apexTourNavigating") >= 3
