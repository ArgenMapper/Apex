"""Tests unitarios e integración backend para mejoras de Strata (.ico, settings, Pro en nube y docx)."""

from __future__ import annotations

import json
import struct
import sys
import zipfile
from pathlib import Path
from typing import Any

import pytest

from core.bridge import AegisBridge, DEFAULT_STRATA_PREFS
from core.icon_gen import build_ico_bytes
from core.paths import AppPaths, DEFAULTS_DIR
from core.schemas import SchemaValidationError, validate_config
from core.storage import LocalJsonBackend
from core.strata_icon import build_strata_doc_ico_bytes, ensure_strata_doc_icon

STRATA_ROOT = Path(__file__).resolve().parent.parent / "apps" / "strata"
if str(STRATA_ROOT.parent.parent) not in sys.path:
    sys.path.insert(0, str(STRATA_ROOT.parent.parent))

from apps.strata.core import auth as strata_auth
from apps.strata.core import licenses as strata_licenses
from apps.strata.core.cloud import CloudBackups
from apps.strata.core.docx_export import write_docx


def _make_storage(tmp_path: Path) -> LocalJsonBackend:
    paths = AppPaths.create(tmp_path)
    storage = LocalJsonBackend(paths=paths, defaults_dir=DEFAULTS_DIR)
    storage.initialize()
    return storage


def test_strata_doc_icon_generates_six_png_resolutions_distinct_from_aegis(tmp_path: Path) -> None:
    strata_ico = ensure_strata_doc_icon(tmp_path / "strata_doc.ico")

    assert strata_ico.exists()
    raw = strata_ico.read_bytes()
    assert raw != build_ico_bytes()

    reserved, ico_type, count = struct.unpack_from("<HHH", raw, 0)
    assert reserved == 0
    assert ico_type == 1
    assert count == 6

    dims = []
    for idx in range(count):
        w_byte, h_byte, _colors, _res, planes, bpp, size_bytes, offset = struct.unpack_from(
            "<BBBBHHII", raw, 6 + idx * 16
        )
        dim = 256 if w_byte == 0 else w_byte
        dims.append(dim)
        assert planes == 1
        assert bpp == 32
        payload = raw[offset : offset + size_bytes]
        assert payload.startswith(b"\x89PNG\r\n\x1a\n")

    assert dims == [256, 128, 64, 48, 32, 16]

    # Verifica marcador de versión y regeneración con force=True
    marker = strata_ico.with_suffix(".ico.ver")
    assert marker.read_bytes() == b"STRATA_DOC_ICO_V3"
    strata_ico.write_bytes(b"corrupt")
    ensure_strata_doc_icon(strata_ico, force=False)
    assert strata_ico.read_bytes() == b"corrupt"  # marcador vigente no reescribe
    ensure_strata_doc_icon(strata_ico, force=True)
    assert strata_ico.read_bytes() == build_strata_doc_ico_bytes()


def test_strata_prefs_schema_and_bridge_roundtrip(tmp_path: Path) -> None:
    storage = _make_storage(tmp_path)
    bridge = AegisBridge(storage=storage)

    custom_prefs = {
        **DEFAULT_STRATA_PREFS,
        "uiMode": "bento",
        "paperMode": "light",
        "liveSpell": False,
        "paperFont": "Palatino Linotype",
        "lineHeight": "1.65",
        "language": "en",
        "defaultPaper": "letter",
        "defaultMargin": "apa",
        "autoPagination": False,
        "defaultViewMode": "continuous",
        "fontSize": 19,
        "defaultZoom": 110,
        "showHomeOnStartup": True,
        "sanitizePaste": False,
        "emDash": False,
        "sceneDivider": False,
        "autosaveEnabled": False,
        "streakGoalWords": 600,
    }

    resp = json.loads(
        bridge.dispatch(
            "settings.update",
            json.dumps({"strata_prefs": custom_prefs}),
        )
    )
    assert resp["ok"] is True
    cfg = storage.load_config()
    saved_prefs = cfg["strata_prefs"]
    for key, val in custom_prefs.items():
        assert saved_prefs[key] == val

    validate_config(cfg)
    assert cfg["strata_prefs"]["streakGoalWords"] == 600
    assert cfg["strata_prefs"]["defaultPaper"] == "letter"

    bad_cfg = json.loads(json.dumps(cfg))
    bad_cfg["strata_prefs"]["streakGoalWords"] = 99999
    with pytest.raises(SchemaValidationError):
        validate_config(bad_cfg)

    bad_cfg2 = json.loads(json.dumps(cfg))
    bad_cfg2["strata_prefs"]["defaultPaper"] = "tabloid"
    with pytest.raises(SchemaValidationError):
        validate_config(bad_cfg2)


def test_local_pro_activation_disabled_and_cloud_share_requires_cloud_pro(tmp_path: Path) -> None:
    with pytest.raises(ValueError, match="nube"):
        strata_licenses.activate_license(tmp_path, {"email": "a@example.com"}, "STRATA-PRO-abc.def")

    sanitized = strata_licenses.apply_license(
        tmp_path,
        {"id": "u1", "email": "a@example.com", "plan": "pro", "plan_source": "license"},
    )
    assert sanitized is not None
    assert sanitized["plan"] == "free"
    assert "plan_source" not in sanitized

    provider = strata_auth.LocalAuthProvider(directory=tmp_path / "accounts")
    service = strata_auth.AuthService(provider=provider)
    reg = service.dispatch(
        "register",
        {"email": "writer@example.com", "password": "SuperSecretPassword123", "name": "Autora"},
    )
    assert reg["ok"] is True
    assert reg["user"]["plan"] == "free"
    assert reg["entitlements"]["pro"] is False

    act = service.dispatch(
        "activate-license",
        {"serial": "STRATA-PRO-anything.sig"},
    )
    assert act["ok"] is False

    # Compartir en la nube rechazado en cuenta local/free
    cloud = CloudBackups(provider)
    status = cloud.share_status()
    assert status["cloud_pro"] is False
    assert status["max_recipients"] == 5

    sample_project = {
        "document": {
            "id": "p1",
            "title": "Novela de Prueba",
            "sheets": [{"id": "s1", "title": "Cap 1", "pages": ["<p>Texto</p>"]}],
        }
    }
    with pytest.raises(PermissionError):
        cloud.share_create(sample_project, role="viewer")
    with pytest.raises(PermissionError):
        cloud.share_list()


def test_cloud_share_validates_payload_only_with_server_pro(monkeypatch: pytest.MonkeyPatch) -> None:
    class _FakeCloudProvider:
        url = "https://example.supabase.co/auth/v1"
        key = "anon-key"

        def capabilities(self) -> dict[str, Any]:
            return {"cloud_backups": True, "plans": True}

        def current_user(self) -> dict[str, Any]:
            return {"id": "usr_123", "email": "pro@example.com", "plan": "pro"}

        def authenticated_session(self) -> tuple[dict[str, Any], str]:
            return self.current_user(), "jwt-token"

    cloud = CloudBackups(_FakeCloudProvider())
    captured: dict[str, Any] = {}

    def _fake_rpc(op: str, payload: dict[str, Any], token: str) -> dict[str, Any]:
        captured["op"] = op
        captured["payload"] = payload
        captured["token"] = token
        return {"ok": True, "mode": "cloud", "share_id": "shr_01"}

    monkeypatch.setattr(cloud, "_share_rpc", _fake_rpc)

    proj = {
        "document": {
            "id": "p2",
            "title": "Manuscrito Compartido",
            "sheets": [{"id": "s1", "title": "Cap 1", "pages": ["<p>Hola mundo</p>"]}],
        }
    }
    with pytest.raises(ValueError, match="Rol inválido"):
        cloud.share_create(proj, role="admin")

    res = cloud.share_create(proj, role="commenter", max_uses=99, expires_hours=24)
    assert res["ok"] is True
    assert captured["op"] == "create"
    assert captured["payload"]["role"] == "commenter"
    # Tope estricto de pequeña escala = 5 destinatarios
    assert captured["payload"]["max_uses"] == 5
    assert isinstance(captured["payload"]["payload_gz_b64"], str) and len(captured["payload"]["payload_gz_b64"]) > 10


def test_docx_export_preserves_page_breaks_and_strips_internal_manual_marker(tmp_path: Path) -> None:
    html_pages = (
        '<p>Primer bloque de página uno.</p>'
        '<div class="page-break"></div>'
        '<div class="strata-manual-break" data-manual-break="true" contenteditable="false"></div>'
        '<p>Segundo bloque en página dos.</p>'
    )
    out = tmp_path / "manuscrito.docx"
    write_docx(str(out), html_pages, page_layout={"size": "a4", "margins": "normal"})
    assert out.exists()

    with zipfile.ZipFile(out, "r") as zf:
        doc_xml = zf.read("word/document.xml").decode("utf-8")
    assert 'w:type="page"' in doc_xml
    assert "Primer bloque de página uno." in doc_xml
    assert "Segundo bloque en página dos." in doc_xml
