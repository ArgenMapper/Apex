"""Pruebas automatizadas — Oleada 1 Apex vNext (Vendor offline, Night/Paper, Timeline schema & bridge)."""

from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path

from core.bridge import CommandEngine
from core.paths import AppPaths
from core.schemas import THEMES_ENUM, validate_command_state
from core.storage import LocalJsonBackend

ROOT = Path(__file__).resolve().parent.parent


def test_vendor_offline_manifest_and_sha256() -> None:
    versions_path = ROOT / "ui" / "vendor" / "VERSIONS.json"
    assert versions_path.is_file(), "Falta ui/vendor/VERSIONS.json"
    manifest = json.loads(versions_path.read_text(encoding="utf-8"))
    assert manifest.get("offline_only") is True
    files = manifest.get("files", [])
    assert len(files) >= 8

    expected_paths = {
        "ui/vendor/gsap/gsap.min.js",
        "ui/vendor/gsap/ScrollTrigger.min.js",
        "ui/vendor/fonts/manrope-latin-wght-normal.woff2",
        "ui/vendor/fonts/manrope-latin-ext-wght-normal.woff2",
        "ui/vendor/fonts/jetbrains-mono-latin-wght-normal.woff2",
        "ui/vendor/fonts/jetbrains-mono-latin-ext-wght-normal.woff2",
        "ui/vendor/lucide/sprite.svg",
        "ui/vendor/lucide/sprite-loader.js",
    }
    manifest_paths = {entry["file"] for entry in files}
    assert expected_paths.issubset(manifest_paths)

    for entry in files:
        fp = ROOT / entry["file"]
        assert fp.is_file(), f"Archivo vendor faltante: {entry['file']}"
        actual_sha = hashlib.sha256(fp.read_bytes()).hexdigest()
        assert actual_sha == entry["sha256"], f"SHA-256 inválido en {entry['file']}"


def test_index_html_and_vnext_css_offline_and_zero_blur() -> None:
    html = (ROOT / "ui" / "index.html").read_text(encoding="utf-8")
    assert not re.search(r"https?://", html), "index.html no debe referenciar CDNs ni URLs externas"
    assert 'vendor/gsap/gsap.min.js' in html
    assert 'vendor/gsap/ScrollTrigger.min.js' in html
    assert 'vendor/lucide/sprite-loader.js' in html
    assert 'vnext.css' in html

    css_raw = (ROOT / "ui" / "vnext.css").read_text(encoding="utf-8")
    css = re.sub(r"/\*[\s\S]*?\*/", "", css_raw)
    assert "backdrop-filter" not in css, "vnext.css no debe usar backdrop-filter"
    assert not re.search(r"filter\s*:\s*blur", css), "vnext.css no debe usar filter: blur"
    assert "theme-night" in css and "theme-paper" in css


def test_themes_enum_includes_night_and_paper() -> None:
    assert "theme-night" in THEMES_ENUM
    assert "theme-paper" in THEMES_ENUM


def test_timeline_task_optional_fields_create_update_and_validate(tmp_path: Path) -> None:
    paths = AppPaths.create(tmp_path)
    storage = LocalJsonBackend(paths, clean_seed=True)
    logic = CommandEngine(storage)
    state = storage.load_command_state()

    t1 = logic.create_task(
        state,
        {
            "title": "Arquitectura vNext",
            "category": "daily",
            "difficulty": "medium",
            "attribute": "intellect",
            "start_date": "2026-11-25",
            "due_date": "2026-11-20",  # invertido a propósito: debe normalizar
            "progress": 140,  # debe acotar a 100
            "campaign_id": "camp-alpha",
            "is_milestone": False,
            "blocked": False,
            "notes": "Fase 1 del roadmap",
        },
    )
    assert t1["start_date"] == "2026-11-20"
    assert t1["due_date"] == "2026-11-25"
    assert t1["progress"] == 100
    assert t1["campaign_id"] == "camp-alpha"

    t2 = logic.create_task(
        state,
        {
            "title": "Hito Compuerta 1",
            "category": "weekly",
            "difficulty": "low",
            "attribute": "discipline",
            "start_date": "2026-11-26",
            "due_date": "2026-11-26",
            "is_milestone": True,
            "depends_on": [t1["id"]],
        },
    )
    assert t2["is_milestone"] is True
    assert t2["depends_on"] == [t1["id"]]

    updated = logic.update_task(
        state,
        {
            "id": t2["id"],
            "progress": 45,
            "blocked": True,
            "depends_on": [t1["id"], t2["id"]],  # auto-dependencia filtrada
            "start_date": "2026-11-27",
            "due_date": "2026-11-30",
        },
    )
    assert updated["progress"] == 45
    assert updated["blocked"] is True
    assert updated["depends_on"] == [t1["id"]]
    assert updated["start_date"] == "2026-11-27"
    assert updated["due_date"] == "2026-11-30"

    # Validar contra JSON Schema completo de CommandState
    validate_command_state(state)
