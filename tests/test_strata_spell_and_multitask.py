from __future__ import annotations

import json
import sys
import urllib.request
from pathlib import Path

import pytest

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from apps.strata.core.server import start_local_server  # noqa: E402
from apps.strata.core.spellcheck import StrataSpellEngine, spell_engine  # noqa: E402
from core.icon_gen import ensure_app_icon  # noqa: E402


def test_strata_spell_engine_bdic_vocab_and_suggestions() -> None:
    engine = StrataSpellEngine()
    assert engine.ensure_ready(15.0) is True
    stats = engine.stats()
    assert stats["ready"] is True
    assert stats["es_words"] >= 600_000
    assert stats["en_words"] >= 100_000

    res_es = engine.check_words(
        ["desarollo", "proyeto", "murcielago", "computasora", "escribieron", "narrativa", "ignorarEsto"],
        lang="es",
        ignored=["ignoraresto"],
    )
    assert res_es["ok"] is True
    assert res_es["ready"] is True
    issues = res_es["issues"]
    assert "desarrollo" in issues["desarollo"]["suggestions"]
    assert "proyecto" in issues["proyeto"]["suggestions"]
    assert "murciélago" in issues["murcielago"]["suggestions"]
    assert "computadora" in issues["computasora"]["suggestions"]
    assert "escribieron" not in issues
    assert "narrativa" not in issues
    assert "ignorarEsto" not in issues

    res_en = engine.check_words(["necesary", "helpp", "symmetrical"], lang="en")
    assert "necessary" in res_en["issues"]["necesary"]["suggestions"]
    assert "help" in res_en["issues"]["helpp"]["suggestions"]
    assert "symmetrical" not in res_en["issues"]


def test_strata_server_spellcheck_http_endpoint() -> None:
    assert spell_engine.ensure_ready(15.0) is True
    port = start_local_server(lambda _a, _p: {"ok": True})
    req = urllib.request.Request(
        f"http://127.0.0.1:{port}/api/spellcheck",
        data=json.dumps({"words": ["proyeto", "desarollo", "arbol", "manuscrito"], "lang": "es", "wait": True}).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=5) as resp:
        assert resp.status == 200
        payload = json.loads(resp.read().decode("utf-8"))

    assert payload["ok"] is True
    assert payload["ready"] is True
    assert payload["stats"]["es_words"] >= 600_000
    assert "proyecto" in payload["issues"]["proyeto"]["suggestions"]
    assert "desarrollo" in payload["issues"]["desarollo"]["suggestions"]
    assert "árbol" in payload["issues"]["arbol"]["suggestions"]
    assert "manuscrito" not in payload["issues"]


def test_icon_gen_produces_valid_multi_res_ico(tmp_path: Path) -> None:
    from PySide6.QtGui import QIcon
    from PySide6.QtWidgets import QApplication

    _ = QApplication.instance() or QApplication(sys.argv)
    out_ico = tmp_path / "aegis.ico"
    icon = ensure_app_icon(out_ico)
    assert isinstance(icon, QIcon)
    assert not icon.isNull()
    assert len(icon.availableSizes()) >= 5
    assert out_ico.exists()
    raw = out_ico.read_bytes()
    assert raw[:4] == b"\x00\x00\x01\x00"
    assert len(raw) > 5000


def test_strata_ui_profiles_trash_and_multitask_contracts() -> None:
    v95 = (ROOT_DIR / "apps/strata/ui/v95.js").read_text(encoding="utf-8")
    assert "DOC_PROFILES" in v95
    for profile_id in ("normal", "cuento", "novela", "paper"):
        assert f"{profile_id}:" in v95
    assert "doc-profile-select" in v95
    # "Color y textura" removed from "Párrafo y fondo" group
    assert '"Color y textura"' not in v95

    v11 = (ROOT_DIR / "apps/strata/ui/v11.js").read_text(encoding="utf-8")
    assert "emptyTrash" in v11
    assert "Vaciar papelera" in v11
    assert "purge(" in v11

    adapter_js = (ROOT_DIR / "apps/strata/ui/aegis-adapter.js").read_text(encoding="utf-8")
    assert "window.__aegisSwitchApp" in adapter_js
    assert "queueBackendSpellScan" in adapter_js
    assert "prepareBackgroundPause" in adapter_js
    # Leaving Strata to Hub must pause in background, not show exit save confirmation modal
    ret_idx = adapter_js.index("window.__aegisReturnToHub")
    ret_block = adapter_js[ret_idx:ret_idx + 350]
    assert "confirmAegisExitWithSave" not in ret_block

    main_py = (ROOT_DIR / "main.py").read_text(encoding="utf-8")
    assert "switch_from_sub_app" in main_py
    assert "get_sub_app_sessions" in main_py
