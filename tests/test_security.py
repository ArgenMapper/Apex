"""Tests exhaustivos de seguridad (Sección 7.6): traversal, reservados, __proto__, límites, imágenes, centavos, ciclos e idempotencia."""

from __future__ import annotations

import json
import sys
from datetime import datetime, timedelta
from pathlib import Path
import pytest

from PySide6.QtCore import QBuffer, QIODevice
from PySide6.QtGui import QColor, QGuiApplication, QImage
from PySide6.QtWidgets import QApplication

from core.bridge import AegisBridge, CommandEngine, compute_economy
from core.paths import AppPaths
from core.security import (
    MAX_IMAGE_BYTES,
    MAX_JSON_BYTES,
    SecurityViolationError,
    ensure_path_within,
    has_dependency_cycle,
    parse_safe_json,
    safe_codex_file_path,
    sanitize_codex_slug,
    validate_and_normalize_image,
    validate_cents,
)
from core.storage import LocalJsonBackend


@pytest.fixture(scope="module")
def qt_gui_app() -> QGuiApplication:
    app = QApplication.instance()
    if app is None:
        app = QApplication(sys.argv)
    return app


@pytest.fixture()
def engine_env(tmp_path: Path, qt_gui_app: QGuiApplication) -> tuple[LocalJsonBackend, CommandEngine, AegisBridge]:
    _ = qt_gui_app
    paths = AppPaths.create(tmp_path / "AEGIS_SEC")
    storage = LocalJsonBackend(paths=paths)
    storage.initialize()
    bridge = AegisBridge(storage=storage)
    return storage, bridge.engine, bridge


@pytest.mark.parametrize(
    "malicious_name",
    [
        "../secret",
        "..\\secret",
        "../../Windows/System32/cmd",
        "folder/nested",
        "folder\\nested",
        "C:\\Windows\\win.ini",
        "/etc/passwd",
        "..codex",
        "null\x00byte",
        "   ",
    ],
)
def test_path_traversal_blocked(tmp_path: Path, malicious_name: str) -> None:
    with pytest.raises(SecurityViolationError):
        sanitize_codex_slug(malicious_name)

    with pytest.raises(SecurityViolationError):
        safe_codex_file_path(tmp_path, malicious_name)


def test_ensure_path_within_blocks_outside_resolution(tmp_path: Path) -> None:
    allowed = tmp_path / "sandbox"
    allowed.mkdir()
    outside = tmp_path / "outside.json"
    outside.write_text("{}", encoding="utf-8")

    with pytest.raises(SecurityViolationError) as exc_info:
        ensure_path_within(allowed / ".." / "outside.json", allowed)
    assert exc_info.value.code == "PATH_OUTSIDE_SANDBOX"


@pytest.mark.parametrize(
    "reserved",
    [
        "CON",
        "con",
        "PRN",
        "AUX",
        "NUL",
        "COM1",
        "com9",
        "LPT1",
        "lpt9",
        "CON.codex.json",
        "nul.json",
    ],
)
def test_windows_reserved_names_rejected(reserved: str) -> None:
    with pytest.raises(SecurityViolationError) as exc_info:
        sanitize_codex_slug(reserved)
    assert exc_info.value.code == "RESERVED_WINDOWS_NAME"


@pytest.mark.parametrize(
    "bad_json",
    [
        '{"__proto__": {"polluted": true}}',
        '{"nested": {"constructor": {"prototype": 1}}}',
        '{"items": [{"prototype": "attack"}]}',
    ],
)
def test_prototype_pollution_keys_rejected_in_json_and_import(
    engine_env: tuple[LocalJsonBackend, CommandEngine, AegisBridge],
    bad_json: str,
) -> None:
    storage, _, _ = engine_env
    with pytest.raises(SecurityViolationError) as exc_info:
        parse_safe_json(bad_json)
    assert exc_info.value.code == "FORBIDDEN_KEY"

    with pytest.raises(SecurityViolationError) as imp_exc:
        storage.import_codex_bytes(bad_json.encode("utf-8"), mode="replace")
    assert imp_exc.value.code == "FORBIDDEN_KEY"


def test_oversized_payload_and_deep_nesting_rejected() -> None:
    oversized = b'{"a":"' + (b"x" * (MAX_JSON_BYTES + 100)) + b'"}'
    with pytest.raises(SecurityViolationError) as exc_size:
        parse_safe_json(oversized)
    assert exc_size.value.code == "PAYLOAD_TOO_LARGE"

    deep: dict = {"leaf": 1}
    for _ in range(25):
        deep = {"child": deep}
    with pytest.raises(SecurityViolationError) as exc_depth:
        parse_safe_json(json.dumps(deep))
    assert exc_depth.value.code == "JSON_DEPTH_EXCEEDED"


def test_fake_magic_bytes_svg_and_oversized_images_rejected_and_valid_resized(
    qt_gui_app: QGuiApplication,
) -> None:
    _ = qt_gui_app
    # 1) HTML / texto renombrado como PNG
    fake_png = b"<html><script>alert(1)</script></html>"
    with pytest.raises(SecurityViolationError) as e1:
        validate_and_normalize_image(fake_png)
    assert e1.value.code == "INVALID_IMAGE_MAGIC"

    # 2) SVG explícitamente prohibido
    svg_payload = b'<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>'
    with pytest.raises(SecurityViolationError) as e2:
        validate_and_normalize_image(svg_payload)
    assert e2.value.code == "SVG_FORBIDDEN"

    # 3) Magic bytes PNG falsificados pero sin datos raster válidos
    spoofed_header = b"\x89PNG\r\n\x1a\nNOT_A_REAL_PNG_BODY_1234567890"
    with pytest.raises(SecurityViolationError) as e3:
        validate_and_normalize_image(spoofed_header)
    assert e3.value.code == "CORRUPT_IMAGE"

    # 4) Archivo > 2 MB rechazado
    with pytest.raises(SecurityViolationError) as e4:
        validate_and_normalize_image(b"\x89PNG\r\n\x1a\n" + b"0" * (MAX_IMAGE_BYTES + 50))
    assert e4.value.code == "IMAGE_TOO_LARGE"

    # 5) Imagen PNG real de 800x600 se acepta y redimensiona a <= 512x512
    big_img = QImage(800, 600, QImage.Format.Format_RGB32)
    big_img.fill(QColor("#10B981"))
    buf = QBuffer()
    buf.open(QIODevice.OpenModeFlag.WriteOnly)
    big_img.save(buf, "PNG")
    uri = validate_and_normalize_image(bytes(buf.data()))
    assert uri.startswith("data:image/png;base64,")

    import base64

    decoded_bytes = base64.b64decode(uri.split(",", 1)[1])
    out_img = QImage.fromData(decoded_bytes)
    assert out_img.width() == 512
    assert out_img.height() == 384


@pytest.mark.parametrize(
    "invalid_money",
    [-1, -50000, 0, 19.99, True, False, "1000", None, 100_000_000_000],
)
def test_money_cents_rejects_negative_zero_float_bool_and_overflow(invalid_money: object) -> None:
    with pytest.raises(SecurityViolationError):
        validate_cents(invalid_money, allow_zero=False, allow_negative=False)


def test_nan_and_infinity_rejected_in_json() -> None:
    with pytest.raises(SecurityViolationError) as e_nan:
        parse_safe_json('{"amount_cents": NaN}')
    assert e_nan.value.code == "INVALID_NUMBER"

    with pytest.raises(SecurityViolationError) as e_inf:
        parse_safe_json('{"amount_cents": Infinity}')
    assert e_inf.value.code == "INVALID_NUMBER"


def test_mission_cycles_and_locked_completion_blocked(
    engine_env: tuple[LocalJsonBackend, CommandEngine, AegisBridge],
) -> None:
    storage, engine, _ = engine_env
    state = storage.load_command_state()
    camp = state["campaigns"]["items"][0]
    nodes = camp["nodes"]

    # Detección directa en grafo: A -> B -> C -> A
    assert has_dependency_cycle(
        [
            {"id": "1", "requires": ["3"], "deleted_at": None},
            {"id": "2", "requires": ["1"], "deleted_at": None},
            {"id": "3", "requires": ["2"], "deleted_at": None},
        ]
    )

    # Intentar crear ciclo real en backend: hacer que N1 (raíz) requiera N6 (hoja descendiente)
    n1 = nodes[0]
    n6 = nodes[5]
    # Primero desmarcamos N2 y N1 para poder editar requisitos de N1
    res_unc = engine.mission_uncomplete(
        state, {"campaign_id": camp["id"], "id": n1["id"], "confirm_cascade": False}
    )
    assert res_unc["requires_confirmation"] is True
    engine.mission_uncomplete(
        state, {"campaign_id": camp["id"], "id": n1["id"], "confirm_cascade": True}
    )

    with pytest.raises(SecurityViolationError) as cyc_exc:
        engine.mission_save_node(
            state,
            {"campaign_id": camp["id"], "id": n1["id"], "requires": [n6["id"]]},
        )
    assert cyc_exc.value.code == "CYCLE_DETECTED"

    # Intentar reclamar nodo LOCKED (N6 requiere N5 incompleto) -> bloqueado
    with pytest.raises(SecurityViolationError) as lock_exc:
        engine.mission_complete(state, {"campaign_id": camp["id"], "id": n6["id"]})
    assert lock_exc.value.code == "MISSION_LOCKED"


def test_idempotency_anti_exploit_and_shop_insufficient_balance(
    engine_env: tuple[LocalJsonBackend, CommandEngine, AegisBridge],
) -> None:
    storage, engine, bridge = engine_env
    state = storage.load_command_state()

    # Elegir encargo diario sin completar (índice 1: dificultad 'low' = +15 XP / +10 CR)
    target_task = state["tasks"][1]
    assert target_task["completed_cycle"] is None
    econ_before = compute_economy(state)

    # 1) Completar primera vez -> +15 XP, +10 CR
    engine.toggle_task(state, {"id": target_task["id"], "completed": True})
    econ_mid = compute_economy(state)
    assert econ_mid["total_xp"] == econ_before["total_xp"] + 15
    assert econ_mid["credits"] == econ_before["credits"] + 10

    # 2) Doble reclamo en el mismo ciclo -> rechazado con ALREADY_CLAIMED
    with pytest.raises(SecurityViolationError) as dup_exc:
        engine.toggle_task(state, {"id": target_task["id"], "completed": True})
    assert dup_exc.value.code == "ALREADY_CLAIMED"
    assert compute_economy(state)["credits"] == econ_mid["credits"]

    # 3) Desmarcar y volver a marcar 5 veces seguidas -> neto exacto de 1 sola recompensa (cero farmeo)
    for _ in range(5):
        engine.toggle_task(state, {"id": target_task["id"], "completed": False})
        assert compute_economy(state)["credits"] == econ_before["credits"]
        engine.toggle_task(state, {"id": target_task["id"], "completed": True})
        assert compute_economy(state)["credits"] == econ_before["credits"] + 10

    # 4) Bloqueo de canje con saldo insuficiente en Tienda
    expensive = engine.shop_save_item(
        state,
        {"title": " Ítem Inalcanzable", "description": "Test", "cost_credits": 999999},
    )
    with pytest.raises(SecurityViolationError) as shop_exc:
        engine.shop_redeem(state, {"id": expensive["id"]})
    assert shop_exc.value.code == "INSUFFICIENT_CREDITS"

    # 5) Verificar formato uniforme de error en el bridge (sin trazas ni rutas)
    raw_resp = bridge.dispatch("shop.redeem", json.dumps({"id": "non-existent"}))
    parsed_resp = json.loads(raw_resp)
    assert parsed_resp["ok"] is False
    assert "Traceback" not in parsed_resp["error"]["message"]
    assert ":\\" not in parsed_resp["error"]["message"]


def test_streak_shield_auto_consumed_when_day_missed(
    engine_env: tuple[LocalJsonBackend, CommandEngine, AegisBridge],
) -> None:
    storage, engine, _ = engine_env
    state = storage.load_command_state()
    streak = state["operator"]["streak"]
    assert streak["count"] == 3
    assert streak["shields"] == 1

    # Simular que pasaron 24h sin cumplir la meta de hoy -> el escudo protege la racha automáticamente
    tomorrow_dt = datetime.now().astimezone() + timedelta(days=1)
    engine.evaluate_cycles(state, now_dt=tomorrow_dt)
    assert streak["count"] == 3
    assert streak["shields"] == 0


def test_frontend_source_has_zero_innerhtml_eval_or_remote_urls() -> None:
    import re
    from core.paths import UI_DIR

    forbidden_tokens = [
        ".innerHTML",
        "insertAdjacentHTML",
        "eval(",
        "new Function",
        "https://",
        "http://",
    ]
    for js_file in (UI_DIR / "js").rglob("*.js"):
        if js_file.name == "qwebchannel.js":
            continue
        raw_src = js_file.read_text(encoding="utf-8")
        # Eliminar comentarios de bloque y de línea antes de auditar código ejecutable
        no_block = re.sub(r"/\*[\s\S]*?\*/", "", raw_src)
        code_only = "\n".join(
            line for line in no_block.splitlines() if not line.lstrip().startswith("//")
        )
        for tok in forbidden_tokens:
            if tok == "http://":
                cleaned = code_only.replace("http://www.w3.org/2000/svg", "")
                assert "http://" not in cleaned, f"URL remota detectada en {js_file.name}"
            else:
                assert tok not in code_only, f"Patrón inseguro '{tok}' detectado en {js_file.name}"


def test_webengine_interceptor_and_locked_page_block_remote_and_outside_files() -> None:
    from PySide6.QtCore import QUrl
    from PySide6.QtWebEngineCore import QWebEnginePage, QWebEngineProfile
    from core.paths import PROJECT_ROOT, UI_DIR
    from core.security import LocalOnlyUrlInterceptor, LockedWebEnginePage

    class DummyRequestInfo:
        def __init__(self, url_str: str) -> None:
            self._url = QUrl(url_str)
            self.blocked = False

        def requestUrl(self) -> QUrl:
            return self._url

        def block(self, flag: bool) -> None:
            self.blocked = flag

    interceptor = LocalOnlyUrlInterceptor(UI_DIR)

    for blocked_url in [
        "https://fonts.googleapis.com/css",
        "http://example.com/script.js",
        "ws://127.0.0.1:9000",
        "ftp://files.example.org/a.zip",
        QUrl.fromLocalFile(str(PROJECT_ROOT / "main.py")).toString(),
    ]:
        req = DummyRequestInfo(blocked_url)
        interceptor.interceptRequest(req)  # type: ignore[arg-type]
        assert req.blocked is True, f"Debió bloquearse: {blocked_url}"

    allowed_req = DummyRequestInfo(QUrl.fromLocalFile(str(UI_DIR / "index.html")).toString())
    interceptor.interceptRequest(allowed_req)  # type: ignore[arg-type]
    assert allowed_req.blocked is False

    profile = QWebEngineProfile()
    page = LockedWebEnginePage(profile, UI_DIR)
    try:
        assert (
            page.acceptNavigationRequest(
                QUrl("https://example.com"),
                QWebEnginePage.NavigationType.NavigationTypeLinkClicked,
                True,
            )
            is False
        )
        assert (
            page.acceptNavigationRequest(
                QUrl.fromLocalFile(str(PROJECT_ROOT / "requirements.txt")),
                QWebEnginePage.NavigationType.NavigationTypeLinkClicked,
                True,
            )
            is False
        )
        assert (
            page.acceptNavigationRequest(
                QUrl.fromLocalFile(str(UI_DIR / "index.html")),
                QWebEnginePage.NavigationType.NavigationTypeTyped,
                True,
            )
            is True
        )
    finally:
        import gc
        from PySide6.QtWidgets import QApplication

        page.deleteLater()
        profile.deleteLater()
        del page, profile
        QApplication.processEvents()
        gc.collect()
        QApplication.processEvents()


def test_operator_images_vitality_tree_and_treasury_pro_via_bridge(
    engine_env: tuple[LocalJsonBackend, CommandEngine, AegisBridge],
) -> None:
    import base64
    from PySide6.QtWidgets import QApplication
    from main import AegisMainWindow

    storage, engine, bridge = engine_env
    state = storage.load_command_state()

    # 1) 6to atributo vitality en economy, sprint, task y node
    econ = compute_economy(state)
    assert "vitality" in econ["attributes"]
    assert econ["attributes"]["vitality"] == 0

    t_vit = engine.create_task(
        state,
        {"title": "Entrenamiento 30m", "category": "daily", "difficulty": "medium", "attribute": "vitality"},
    )
    engine.toggle_task(state, {"id": t_vit["id"], "completed": True})
    assert compute_economy(state)["attributes"]["vitality"] == 35

    # 2) Avatar/Banner Base64 offline válido y rechazo de HTTP/HTTPS/SVG/oversized
    png_b64 = base64.b64encode(b"\x89PNG\r\n\x1a\nfake_png_payload").decode("ascii")
    gif_b64 = base64.b64encode(b"GIF89a\x01\x00\x01\x00\x00\x00\x00;").decode("ascii")
    engine.update_operator(
        state,
        {
            "avatar_data_url": f"data:image/png;base64,{png_b64}",
            "banner_data_url": f"data:image/gif;base64,{gif_b64}",
        },
    )
    assert state["operator"]["avatar_data_url"].startswith("data:image/png;base64,")
    assert state["operator"]["banner_data_url"].startswith("data:image/gif;base64,")

    # settings_update también acepta avatar/banner y limpieza con ""
    engine.settings_update(state, {"banner_data_url": ""})
    assert state["operator"]["banner_data_url"] == ""

    for bad_uri in [
        "https://example.com/avatar.png",
        "http://example.com/avatar.png",
        "data:image/svg+xml;base64,PHN2Zy8+",
        "data:image/png;base64," + base64.b64encode(b"<svg onload=alert(1)></svg>").decode("ascii"),
        "data:image/png;base64," + ("A" * 750_010),
    ]:
        with pytest.raises(SecurityViolationError):
            engine.update_operator(state, {"avatar_data_url": bad_uri})

    # 3) Árbol EU5: zoom 0.4, linked_wiki_*, auto_goal con ref_id / savings_goal / codex_entity
    camp = state["campaigns"]["items"][0]
    updated_camp = engine.campaign_action(state, {"op": "viewport", "id": camp["id"], "zoom": 0.4})
    assert updated_camp["zoom"] == 0.4

    saved_node = engine.mission_save_node(
        state,
        {
            "campaign_id": camp["id"],
            "title": "Hito Vitality",
            "attribute": "vitality",
            "linked_wiki_db_id": "aegis_prime",
            "linked_wiki_entity_id": "ent-123",
            "auto_goal": {"kind": "codex_entity", "target": 1, "label": "Ficha clave", "ref_id": "ent-123"},
        },
    )
    assert saved_node["linked_wiki_db_id"] == "aegis_prime"
    assert saved_node["linked_wiki_entity_id"] == "ent-123"
    assert saved_node["auto_goal"]["ref_id"] == "ent-123"

    # 4) Finanzas Pro: inversiones con name-only, title-only, 3 modalidades, bimonetario, cuotas, metas
    engine.treasury_config(
        state,
        {
            "usd_rate": 1200.0,
            "bimonetary_enabled": True,
            "savings_goals": [
                {"id": "g1", "title": "Viaje", "target_cents": 200000, "saved_cents": 50000, "account_id": None}
            ],
            "installments": [
                {
                    "id": "i1",
                    "title": "Silla Ergonómica",
                    "total_cuotas": 3,
                    "paid_cuotas": 1,
                    "cuota_cents": 30000,
                    "account_id": None,
                    "start_ym": "2026-11",
                }
            ],
            "investments": [
                {
                    "id": "inv-name-only",
                    "name": "FCI Mercado",
                    "mode": "remunerada",
                    "capital_cents": 50000,
                    "rate_pct": 35.0,
                    "rate_period": "tna",
                    "term_days": 30,
                    "start_date": "2026-11-01",
                    "redeemed": False,
                    "credited": False,
                },
                {
                    "id": "inv-assets",
                    "title": "CEDEAR AAPL",
                    "mode": "activos",
                    "quantity": 5,
                    "buy_price_cents": 10000,
                    "current_price_cents": 12000,
                    "credited": False,
                },
            ],
        },
    )
    assert state["treasury"]["usd_rate"] == 1200.0
    assert state["treasury"]["bimonetary_enabled"] is True
    assert state["treasury"]["investments"][0]["title"] == "FCI Mercado"
    assert state["treasury"]["investments"][0]["name"] == "FCI Mercado"
    assert state["treasury"]["investments"][1]["name"] == "CEDEAR AAPL"
    assert state["treasury"]["investments"][1]["capital_cents"] == 50000

    # Si falta tanto title como name, debe fallar
    with pytest.raises(SecurityViolationError):
        engine.treasury_config(state, {"investments": [{"id": "bad", "capital_cents": 100}]})

    # 5) treasury_save_tx preserva created_at ISO preciso y monotónico para orden y detección retroactiva
    tx1 = engine.treasury_save_tx(
        state,
        {"kind": "expense", "amount_cents": 1000, "category": "survival", "concept": "Primero", "date": "2026-11-10"},
    )
    tx2 = engine.treasury_save_tx(
        state,
        {"kind": "expense", "amount_cents": 2000, "category": "survival", "concept": "Segundo", "date": "2026-11-10"},
    )
    assert tx2["created_at"] > tx1["created_at"]
    orig_created_1 = tx1["created_at"]
    tx1_updated = engine.treasury_save_tx(
        state,
        {
            "id": tx1["id"],
            "kind": "expense",
            "amount_cents": 1500,
            "category": "survival",
            "concept": "Primero editado",
            "date": "2026-11-10",
        },
    )
    assert tx1_updated["created_at"] == orig_created_1

    # 6) Bridge slots: delete_backups_batch, dispatch("backup.delete_batch") y toggle_fullscreen / window_action("fullscreen")
    storage.save_command_state(state)
    b1 = storage.create_backup(reason="t1")
    b2 = storage.create_backup(reason="t2")
    bad_batch = json.loads(bridge.dispatch("backup.delete_batch", json.dumps({"filenames": [b1, "../evil.json"]})))
    assert bad_batch["ok"] is False
    assert (storage.paths.backups_dir / b1).exists()

    batch_res = json.loads(bridge.delete_backups_batch(json.dumps({"filenames": [b1, b2]})))
    assert batch_res["ok"] is True
    assert batch_res["data"]["deleted"] == 2

    b3 = storage.create_backup(reason="t3")
    disp_batch = json.loads(bridge.dispatch("backup.delete_batch", json.dumps({"filenames": [b3]})))
    assert disp_batch["ok"] is True
    assert disp_batch["data"]["deleted"] == 1

    # Fullscreen sin ventana devuelve NO_WINDOW; con ventana alterna estado y restaura maximizado
    no_win = json.loads(bridge.toggle_fullscreen())
    assert no_win["ok"] is False

    import logging
    _ = QApplication.instance() or QApplication(sys.argv)
    win = AegisMainWindow(storage=storage, logger=logging.getLogger("test_aegis"))
    try:
        assert win._fullscreen_shortcut.key().toString() == "F11"
        win_bridge = AegisBridge(storage=storage, window=win)
        fs1 = json.loads(win_bridge.toggle_fullscreen())
        assert fs1["ok"] is True
        assert fs1["fullscreen"] is True
        assert fs1["data"]["fullscreen"] is True
        fs2 = json.loads(win_bridge.window_action("fullscreen"))
        assert fs2["ok"] is True
        assert fs2["data"]["fullscreen"] is False

        win.showMaximized()
        assert win.toggle_fullscreen() is True
        assert win.isFullScreen() is True
        assert win.toggle_fullscreen() is False
        assert win.isFullScreen() is False
        assert win._was_maximized_before_fullscreen is True
    finally:
        import gc

        win.close()
        win.deleteLater()
        del win
        QApplication.processEvents()
        gc.collect()
        QApplication.processEvents()

