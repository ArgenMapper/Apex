from __future__ import annotations

import base64
import io
import json
import logging
import os
import struct
import sys
import urllib.error
import zlib
from pathlib import Path
from typing import Any
from unittest.mock import patch

from PySide6.QtCore import QMargins, Qt, QUrl
from PySide6.QtGui import QColor
from PySide6.QtWebEngineCore import QWebEnginePage, QWebEngineProfile, QWebEngineUrlRequestInfo
from PySide6.QtWidgets import QApplication

from core.bridge import AegisBridge, VALID_THEMES
from core.paths import AppPaths, DEFAULTS_DIR, UI_DIR
from core.schemas import ANIMATIONS_ENUM, THEMES_ENUM, migrate, validate_codex, validate_command_state, validate_config
from core.security import LocalOnlyUrlInterceptor
from core.storage import LocalJsonBackend
from main import THEME_CANVAS_COLORS, AegisMainWindow, configure_chromium_flags


def _make_png_bytes(width: int = 2, height: int = 2, extra_pad: int = 0) -> bytes:
    """Genera un PNG válido mínimo con padding opcional dentro de un chunk tEXt."""

    def _chunk(ctype: bytes, data: bytes) -> bytes:
        crc = zlib.crc32(ctype + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + ctype + data + struct.pack(">I", crc)

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    raw_rows = b"\x00" + (b"\x10\x80\xff" * width)
    idat = zlib.compress(raw_rows * height)
    chunks = [b"\x89PNG\r\n\x1a\n", _chunk(b"IHDR", ihdr)]
    if extra_pad > 0:
        chunks.append(_chunk(b"tEXt", b"pad\x00" + (b"A" * extra_pad)))
    chunks.append(_chunk(b"IDAT", idat))
    chunks.append(_chunk(b"IEND", b""))
    return b"".join(chunks)


def _make_gif_bytes(extra_pad: int = 0) -> bytes:
    """Genera un GIF89a válido mínimo con padding opcional en Comment Extension."""
    base = bytearray(
        b"GIF89a\x01\x00\x01\x00\x80\x00\x00\x00\x00\x00\xff\xff\xff"
        b"\x2c\x00\x00\x00\x00\x01\x00\x01\x00\x00\x02\x02\x44\x01\x00"
    )
    if extra_pad > 0:
        base.extend(b"\x21\xfe")
        rem = extra_pad
        while rem > 0:
            blk = min(255, rem)
            base.append(blk)
            base.extend(b"B" * blk)
            rem -= blk
        base.append(0)
    base.append(0x3B)
    return bytes(base)


class _DummyRequest:
    def __init__(self, url: QUrl, nav_type: Any = None) -> None:
        self._url = url
        self._nav_type = nav_type
        self.blocked = False

    def requestUrl(self) -> QUrl:
        return self._url

    def navigationType(self) -> Any:
        return self._nav_type

    def block(self, should_block: bool) -> None:
        self.blocked = bool(should_block)


class _FakeHttpResponse:
    def __init__(self, payload: bytes) -> None:
        self._buf = io.BytesIO(payload)

    def read(self, n: int = -1) -> bytes:
        return self._buf.read(n)

    def __enter__(self) -> "_FakeHttpResponse":
        return self

    def __exit__(self, exc_type: Any, exc: Any, tb: Any) -> bool:
        return False


def _make_storage(tmp_path: Path) -> LocalJsonBackend:
    paths = AppPaths.create(tmp_path)
    storage = LocalJsonBackend(paths=paths, defaults_dir=DEFAULTS_DIR)
    storage.initialize()
    return storage


def test_app_paths_creates_media_dir_and_market_cache_location(tmp_path: Path) -> None:
    paths = AppPaths.create(tmp_path)
    assert paths.media_dir == (tmp_path / "data" / "media").resolve()
    assert paths.media_dir.is_dir()
    assert paths.market_cache_file == (tmp_path / "data" / "market_cache.json").resolve()


def test_interceptor_allows_media_dir_and_preserves_two_arg_api(tmp_path: Path) -> None:
    _ = QApplication.instance() or QApplication(sys.argv)
    profile = QWebEngineProfile()
    # Compatibilidad exacta de 2 argumentos (sin extra_allowed_dirs)
    legacy_interceptor = LocalOnlyUrlInterceptor(UI_DIR, profile)
    assert legacy_interceptor is not None

    paths = AppPaths.create(tmp_path)
    media_file = paths.media_dir / "sample.png"
    media_file.write_bytes(_make_png_bytes())
    state_file = paths.command_state_file
    state_file.write_text("{}", encoding="utf-8")

    interceptor = LocalOnlyUrlInterceptor(UI_DIR, profile, extra_allowed_dirs=[paths.media_dir])

    req_ui = _DummyRequest(QUrl.fromLocalFile(str(UI_DIR / "index.html")))
    interceptor.interceptRequest(req_ui)
    assert req_ui.blocked is False

    req_media = _DummyRequest(QUrl.fromLocalFile(str(media_file)))
    interceptor.interceptRequest(req_media)
    assert req_media.blocked is False

    # Otras rutas dentro de data/ pero fuera de data/media/ deben seguir bloqueadas
    req_state = _DummyRequest(QUrl.fromLocalFile(str(state_file)))
    interceptor.interceptRequest(req_state)
    assert req_state.blocked is True

    req_outside = _DummyRequest(QUrl.fromLocalFile(str(UI_DIR.parent / "main.py")))
    interceptor.interceptRequest(req_outside)
    assert req_outside.blocked is True

    req_remote = _DummyRequest(QUrl("https://example.com/a.png"))
    interceptor.interceptRequest(req_remote)
    assert req_remote.blocked is True

    # Locked page navigation check con media_dir permitida
    page = QWebEnginePage(profile)
    # Solo verificamos limpieza del profile
    page.deleteLater()


def test_media_slots_support_large_gifs_and_qfiledialog_without_6mb_limit(tmp_path: Path) -> None:
    _ = QApplication.instance() or QApplication(sys.argv)
    storage = _make_storage(tmp_path)
    bridge = AegisBridge(storage=storage)

    # 1) save_media_file con GIF > 1.2 MB (b64 > 1.6M chars, muy por encima del límite viejo de 750k)
    big_gif = _make_gif_bytes(extra_pad=1_250_000)
    b64_gif = base64.b64encode(big_gif).decode("ascii")
    assert len(b64_gif) > 750_000
    saved = json.loads(
        bridge.save_media_file(
            json.dumps({"kind": "avatar", "data_url": f"data:image/gif;base64,{b64_gif}"})
        )
    )
    assert saved["ok"] is True
    rel_path = saved["data"]["rel_path"]
    assert rel_path.startswith("data/media/") and rel_path.endswith(".gif")
    assert (storage.paths.base_dir / rel_path).is_file()
    assert saved["data"]["file_url"].startswith("file:///")

    # SVG sigue bloqueado
    svg_res = json.loads(
        bridge.save_media_file(
            json.dumps({"kind": "avatar", "data_url": "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4="})
        )
    )
    assert svg_res["ok"] is False

    # 2) pick_and_save_media copia archivo sin pasarlo en Base64 por JSON
    src_png = tmp_path / "picked_banner.png"
    src_png.write_bytes(_make_png_bytes(extra_pad=900_000))
    with patch("core.bridge.QFileDialog.getOpenFileName", return_value=(str(src_png), "PNG")):
        picked = json.loads(bridge.pick_and_save_media("banner"))
    assert picked["ok"] is True
    assert picked["data"]["cancelled"] is False
    banner_rel = picked["data"]["rel_path"]
    assert banner_rel.startswith("data/media/") and banner_rel.endswith(".png")
    assert (storage.paths.base_dir / banner_rel).stat().st_size == src_png.stat().st_size

    with patch("core.bridge.QFileDialog.getOpenFileName", return_value=("", "")):
        cancelled = json.loads(bridge.pick_and_save_media("banner"))
    assert cancelled["ok"] is True
    assert cancelled["data"]["cancelled"] is True

    # 3) Guardar rutas relativas y GIF grande en operador + codex + app_mode
    op_upd = json.loads(
        bridge.dispatch(
            "operator.update",
            json.dumps(
                {
                    "avatar_data_url": rel_path,
                    "banner_data_url": banner_rel,
                    "app_mode": "pro",
                    "equipped_title_id": "title-architect",
                }
            ),
        )
    )
    assert op_upd["ok"] is True
    op_out = op_upd["data"]["command_state"]["operator"]
    assert op_out["avatar_data_url"] == rel_path
    assert op_out["banner_data_url"] == banner_rel
    assert op_out["app_mode"] == "pro"
    assert op_out["equipped_title_id"] == "title-architect"

    codex_entity = json.loads(
        bridge.dispatch(
            "codex.entity.save",
            json.dumps(
                {
                    "entity": {
                        "name": "Ada Lovelace",
                        "type": "character",
                        "tabs": {"summary": "Primera programadora."},
                        "portrait": f"data:image/gif;base64,{b64_gif}",
                    }
                }
            ),
        )
    )
    assert codex_entity["ok"] is True
    assert codex_entity["data"]["entity"]["portrait"].startswith("data:image/gif;base64,")

    boot = json.loads(bridge.bootstrap())
    assert boot["ok"] is True
    assert boot["data"]["paths"]["media_base_url"].startswith("file:///")


def test_market_engine_live_cache_offline_fallback_and_wikipedia_media(tmp_path: Path) -> None:
    storage = _make_storage(tmp_path)
    bridge = AegisBridge(storage=storage)

    # 1) Fallback semilla cuando aún no existe market_cache.json y no hay red
    with patch("urllib.request.urlopen", side_effect=urllib.error.URLError("offline")):
        dollars_seed = json.loads(bridge.fetch_market_data(json.dumps({"kind": "dollars"})))
        assert dollars_seed["ok"] is True
        assert dollars_seed["data"]["cached"] is True
        assert "blue" in dollars_seed["data"]["quotes"]
        assert "oficial" in dollars_seed["data"]["quotes"]

        inf_seed = json.loads(bridge.fetch_market_data(json.dumps({"kind": "inflation"})))
        assert inf_seed["ok"] is True
        assert inf_seed["data"]["cached"] is True
        assert inf_seed["data"]["latest"]["valor"] > 0

    # 2) Live mocked responses + persistencia en data/market_cache.json
    png_bytes = _make_png_bytes()

    def _fake_urlopen(req: Any, timeout: float = 5.0) -> _FakeHttpResponse:
        assert timeout <= 6.0
        assert req.get_header("User-agent") == "Mozilla/5.0"
        url = req.full_url
        if "dolarapi.com" in url:
            body = json.dumps(
                [
                    {"casa": "oficial", "nombre": "Oficial", "compra": 1000, "venta": 1040},
                    {"casa": "blue", "nombre": "Blue", "compra": 1150, "venta": 1180},
                    {"casa": "bolsa", "nombre": "Bolsa", "compra": 1100, "venta": 1110},
                ]
            ).encode("utf-8")
            return _FakeHttpResponse(body)
        if "query1.finance.yahoo.com" in url:
            body = json.dumps(
                {
                    "chart": {
                        "result": [
                            {
                                "meta": {
                                    "regularMarketPrice": 230.5,
                                    "chartPreviousClose": 225.0,
                                    "currency": "USD",
                                },
                                "indicators": {"quote": [{"close": [220.0, 224.0, 225.0, 230.5]}]},
                            }
                        ]
                    }
                }
            ).encode("utf-8")
            return _FakeHttpResponse(body)
        if "api.coingecko.com" in url:
            body = json.dumps({"bitcoin": {"usd": 95000.0, "usd_24h_change": 3.2}}).encode("utf-8")
            return _FakeHttpResponse(body)
        if "data912.com" in url:
            body = json.dumps(
                [{"symbol": "AAPL", "c": 29100.0, "pct_change": 1.4, "px_bid": 29050, "px_ask": 29150, "v": 500}]
            ).encode("utf-8")
            return _FakeHttpResponse(body)
        if "es.wikipedia.org/api/rest_v1/page/summary" in url:
            body = json.dumps(
                {
                    "title": "Nikola Tesla",
                    "extract": "Inventor e ingeniero eléctrico.",
                    "thumbnail": {"source": "https://upload.wikimedia.org/tesla.png"},
                }
            ).encode("utf-8")
            return _FakeHttpResponse(body)
        if "upload.wikimedia.org/tesla.png" in url:
            return _FakeHttpResponse(png_bytes)
        raise urllib.error.URLError(f"Unexpected URL: {url}")

    with patch("urllib.request.urlopen", side_effect=_fake_urlopen):
        d_live = json.loads(bridge.fetch_market_data(json.dumps({"kind": "dollars"})))
        assert d_live["ok"] is True
        assert d_live["data"]["cached"] is False
        assert d_live["data"]["quotes"]["blue"]["venta"] == 1180.0
        assert d_live["data"]["quotes"]["mep"]["venta"] == 1110.0

        y_live = json.loads(bridge.fetch_market_data(json.dumps({"kind": "yahoo", "ticker": "AAPL"})))
        assert y_live["ok"] is True
        assert y_live["data"]["price"] == 230.5
        assert y_live["data"]["sparkline"] == [220.0, 224.0, 225.0, 230.5]
        assert y_live["data"]["currency"] == "USD"

        c_live = json.loads(bridge.fetch_market_data(json.dumps({"kind": "crypto", "ids": "bitcoin", "vs": "usd"})))
        assert c_live["ok"] is True
        assert c_live["data"]["prices"]["bitcoin"]["usd"] == 95000.0

        ced_live = json.loads(bridge.fetch_market_data(json.dumps({"kind": "arg_cedears"})))
        assert ced_live["ok"] is True
        assert ced_live["data"]["by_symbol"]["AAPL"]["price"] == 29100.0

        wiki_live = json.loads(
            bridge.fetch_market_data(json.dumps({"kind": "wikipedia", "term": "Nikola Tesla"}))
        )
        assert wiki_live["ok"] is True
        assert wiki_live["data"]["title"] == "Nikola Tesla"
        rel_img = wiki_live["data"]["image_rel_path"]
        assert rel_img == "data/media/wiki_nikola_tesla.png"
        assert (storage.paths.base_dir / rel_img).is_file()
        assert wiki_live["data"]["image_url"].startswith("file:///")

    assert storage.paths.market_cache_file.is_file()

    # 3) Ahora sin internet recupera desde market_cache.json los valores reales previos (blue == 1180)
    with patch("urllib.request.urlopen", side_effect=urllib.error.URLError("offline")):
        d_cached = json.loads(bridge.fetch_market_data(json.dumps({"kind": "dollars"})))
        assert d_cached["ok"] is True
        assert d_cached["data"]["cached"] is True
        assert d_cached["data"]["quotes"]["blue"]["venta"] == 1180.0

        w_cached = json.loads(
            bridge.fetch_market_data(json.dumps({"kind": "wikipedia", "term": "Nikola Tesla"}))
        )
        assert w_cached["ok"] is True
        assert w_cached["data"]["cached"] is True
        assert w_cached["data"]["image_rel_path"] == "data/media/wiki_nikola_tesla.png"


def test_v3_schemas_investments_accounts_and_campaign_duplicate(tmp_path: Path) -> None:
    storage = _make_storage(tmp_path)
    bridge = AegisBridge(storage=storage)

    # Crear subcuenta + inversión con campos v3 + recurring & installment ligados a account_id
    cfg = json.loads(
        bridge.dispatch(
            "treasury.config",
            json.dumps(
                {
                    "sub_accounts": [
                        {
                            "id": "acc-broker",
                            "name": "Broker",
                            "icon": "📈",
                            "color": "#60A5FA",
                            "initial_cents": 100000,
                        }
                    ],
                    "investments": [
                        {
                            "id": "inv-aapl",
                            "title": "Apple CEDEAR",
                            "asset_type": "cedear",
                            "ticker": "AAPL",
                            "units": 10,
                            "avg_buy_price": 25000.0,
                            "last_price": 28500.0,
                            "change_pct": 1.25,
                            "sparkline": [24000.0, 26000.0, 28500.0],
                            "account_id": "acc-broker",
                            "rate_pct": 0.0,
                        }
                    ],
                    "recurring_items": [
                        {
                            "id": "rec-1",
                            "title": "Internet",
                            "amount_cents": 3500000,
                            "kind": "expense",
                            "category": "survival",
                            "account_id": "acc-broker",
                            "day_of_month": 10,
                        }
                    ],
                    "installments": [
                        {
                            "id": "inst-1",
                            "title": "Monitor",
                            "total_cuotas": 6,
                            "paid_cuotas": 2,
                            "cuota_cents": 10000000,
                            "account_id": "acc-broker",
                            "start_ym": "2026-10",
                        }
                    ],
                }
            ),
        )
    )
    assert cfg["ok"] is True
    tr_out = cfg["data"]["command_state"]["treasury"]
    inv = tr_out["investments"][0]
    assert inv["ticker"] == "AAPL"
    assert inv["units"] == 10
    assert inv["capital_cents"] == 25000000
    assert inv["sparkline"] == [24000.0, 26000.0, 28500.0]
    assert tr_out["recurring_items"][0]["account_id"] == "acc-broker"
    assert tr_out["installments"][0]["account_id"] == "acc-broker"

    # Validar contra COMMAND_STATE_SCHEMA directamente
    state = storage.load_command_state()
    validate_command_state(state)

    # campaign.action duplicate preserva phases y branches
    active_cid = state["campaigns"]["active_campaign_id"]
    upd_c = json.loads(
        bridge.dispatch(
            "campaign.action",
            json.dumps(
                {
                    "op": "rename",
                    "id": active_cid,
                    "phases": ["Fase 1", "Fase 2"],
                    "branches": [{"id": "br-1", "name": "Rama A", "color": "#34D399", "icon": "🌿"}],
                }
            ),
        )
    )
    assert upd_c["ok"] is True

    dup = json.loads(
        bridge.dispatch("campaign.action", json.dumps({"op": "duplicate", "id": active_cid}))
    )
    assert dup["ok"] is True
    dup_camp = dup["data"]["campaign"]
    assert dup_camp["id"] != active_cid
    assert dup_camp.get("phases") == ["Fase 1", "Fase 2"]
    assert dup_camp.get("branches") == [{"id": "br-1", "name": "Rama A", "color": "#34D399", "icon": "🌿"}]


def test_mainwindow_maximized_and_fullscreen_block_resize_zero_margins_and_arrow_cursor(tmp_path: Path) -> None:
    _ = QApplication.instance() or QApplication(sys.argv)
    storage = _make_storage(tmp_path)
    win = AegisMainWindow(storage=storage, logger=logging.getLogger("test_aegis_v3"))
    try:
        bridge = AegisBridge(storage=storage, window=win)
        win.showNormal()
        assert win.is_edge_resize_blocked() is False

        win.showMaximized()
        QApplication.processEvents()
        assert win.isMaximized() is True
        assert win.is_edge_resize_blocked() is True
        assert win.contentsMargins() == QMargins(0, 0, 0, 0)
        assert win.centralWidget().contentsMargins() == QMargins(0, 0, 0, 0)
        assert win.centralWidget().layout().contentsMargins() == QMargins(0, 0, 0, 0)
        assert win.cursor().shape() == Qt.ArrowCursor

        blocked_res = json.loads(bridge.window_action("start_resize:right"))
        assert blocked_res["ok"] is True
        assert blocked_res["data"]["blocked"] is True
        assert blocked_res["data"]["resizing"] is None

        win.showFullScreen()
        QApplication.processEvents()
        assert win.isFullScreen() is True
        assert win.is_edge_resize_blocked() is True
        assert win.contentsMargins() == QMargins(0, 0, 0, 0)
        assert win.cursor().shape() == Qt.ArrowCursor

        # Pantalla completa fija: mover o alternar maximizado desde barra no quita fullscreen
        move_fs = json.loads(bridge.window_action("start_move"))
        assert move_fs["ok"] is True
        assert move_fs["data"].get("blocked") is True
        max_fs = json.loads(bridge.window_action("toggle_maximize"))
        assert max_fs["ok"] is True
        assert max_fs["data"].get("fullscreen") is True
        assert win.isFullScreen() is True
    finally:
        win.close()


def test_v4_operator_crop_and_campaign_bg_theme(tmp_path: Path) -> None:
    storage = _make_storage(tmp_path)
    bridge = AegisBridge(storage=storage)

    boot = json.loads(bridge.bootstrap())
    assert boot["ok"] is True
    op0 = boot["data"]["command_state"]["operator"]
    assert op0["avatar_crop"] == {"x": 50, "y": 50, "zoom": 1}
    assert op0["banner_crop"] == {"x": 50, "y": 50, "zoom": 1}

    # Normalización de rangos fuera de límite y valores válidos
    upd = json.loads(
        bridge.dispatch(
            "operator.update",
            json.dumps(
                {
                    "avatar_crop": {"x": -15, "y": 140, "zoom": 0.4},
                    "banner_crop": {"x": 32.5, "y": 78.25, "zoom": 4.5},
                }
            ),
        )
    )
    assert upd["ok"] is True
    op1 = upd["data"]["command_state"]["operator"]
    assert op1["avatar_crop"] == {"x": 0.0, "y": 100.0, "zoom": 1.0}
    assert op1["banner_crop"] == {"x": 32.5, "y": 78.25, "zoom": 3.0}

    bad_crop = json.loads(
        bridge.dispatch("operator.update", json.dumps({"avatar_crop": {"x": True, "y": 50, "zoom": 1}}))
    )
    assert bad_crop["ok"] is False

    # Fondo de árbol vía campaign.action (set_theme + duplicate + validación de rutas)
    cid = boot["data"]["command_state"]["campaigns"]["active_campaign_id"]
    theme_res = json.loads(
        bridge.dispatch(
            "campaign.action",
            json.dumps(
                {
                    "op": "set_theme",
                    "id": cid,
                    "bg_style": "custom_image",
                    "bg_image_path": "data/media/forest_bg.png",
                    "bg_opacity": 0.95,
                }
            ),
        )
    )
    assert theme_res["ok"] is True
    camp = theme_res["data"]["campaign"]
    assert camp["bg_style"] == "custom_image"
    assert camp["bg_image_path"] == "data/media/forest_bg.png"
    assert camp["bg_opacity"] == 0.5

    dup = json.loads(bridge.dispatch("campaign.action", json.dumps({"op": "duplicate", "id": cid})))
    assert dup["ok"] is True
    assert dup["data"]["campaign"]["bg_style"] == "custom_image"
    assert dup["data"]["campaign"]["bg_image_path"] == "data/media/forest_bg.png"

    bad_bg_path = json.loads(
        bridge.dispatch(
            "campaign.action",
            json.dumps({"op": "update_bg", "id": cid, "bg_image_path": "https://evil.com/x.png"}),
        )
    )
    assert bad_bg_path["ok"] is False

    bad_bg_style = json.loads(
        bridge.dispatch("campaign.action", json.dumps({"op": "set_theme", "id": cid, "bg_style": "matrix"}))
    )
    assert bad_bg_style["ok"] is False

    validate_command_state(storage.load_command_state())


def test_v4_treasury_experience_tc_and_account_category_crud(tmp_path: Path) -> None:
    storage = _make_storage(tmp_path)
    bridge = AegisBridge(storage=storage)

    # 1) experience_level & tc_source
    cfg_res = json.loads(
        bridge.dispatch(
            "treasury.config",
            json.dumps({"experience_level": "low", "tc_source": "mep"}),
        )
    )
    assert cfg_res["ok"] is True
    assert cfg_res["data"]["command_state"]["treasury"]["experience_level"] == "low"
    assert cfg_res["data"]["command_state"]["treasury"]["tc_source"] == "mep"

    bad_lvl = json.loads(bridge.dispatch("treasury.config", json.dumps({"experience_level": "ultra"})))
    assert bad_lvl["ok"] is False
    bad_tc = json.loads(bridge.dispatch("treasury.config", json.dumps({"tc_source": "ccl"})))
    assert bad_tc["ok"] is False

    # 2) account.save: crear, renombrar preservando id y movimientos, y eliminar reasignando huérfanos
    acc_create = json.loads(
        bridge.dispatch(
            "account.save",
            json.dumps(
                {
                    "id": "acc-galicia",
                    "name": "Banco Galicia",
                    "icon": "bank",
                    "color": "#FB923C",
                    "initial_cents": 50000,
                }
            ),
        )
    )
    assert acc_create["ok"] is True
    assert acc_create["data"]["account"]["id"] == "acc-galicia"

    tx_galicia = json.loads(
        bridge.dispatch(
            "treasury.save_tx",
            json.dumps(
                {
                    "kind": "expense",
                    "amount_cents": 12000,
                    "category": "survival",
                    "concept": "Supermercado Galicia",
                    "date": "2026-11-12",
                    "account_id": "acc-galicia",
                }
            ),
        )
    )
    assert tx_galicia["ok"] is True
    tx_galicia_id = tx_galicia["data"]["transaction"]["id"]

    # Agregar inversión, cuota y meta ligadas a acc-galicia
    json.loads(
        bridge.dispatch(
            "treasury.config",
            json.dumps(
                {
                    "investments": [
                        {"id": "inv-g", "title": "PF Galicia", "account_id": "acc-galicia", "capital_cents": 100000}
                    ],
                    "installments": [
                        {
                            "id": "inst-g",
                            "title": "Notebook",
                            "total_cuotas": 3,
                            "paid_cuotas": 1,
                            "cuota_cents": 20000,
                            "account_id": "acc-galicia",
                            "start_ym": "2026-11",
                        }
                    ],
                    "savings_goals": [
                        {
                            "id": "sg-g",
                            "title": "Reserva",
                            "target_cents": 500000,
                            "saved_cents": 50000,
                            "account_id": "acc-galicia",
                        }
                    ],
                }
            ),
        )
    )

    # Renombrar Banco Galicia -> Banco Nación preservando id y movimientos
    acc_rename = json.loads(
        bridge.dispatch(
            "account.save",
            json.dumps({"id": "acc-galicia", "name": "Banco Nación"}),
        )
    )
    assert acc_rename["ok"] is True
    assert acc_rename["data"]["account"]["id"] == "acc-galicia"
    assert acc_rename["data"]["account"]["name"] == "Banco Nación"
    tr_after_rename = acc_rename["data"]["command_state"]["treasury"]
    kept_tx = next(t for t in tr_after_rename["transactions"] if t["id"] == tx_galicia_id)
    assert kept_tx["account_id"] == "acc-galicia"

    # Eliminar acc-galicia -> reasigna tx, inversiones, cuotas y metas a fallback ("Banco")
    acc_del = json.loads(
        bridge.dispatch("account.delete", json.dumps({"id": "acc-galicia", "reassign_to": "Banco"}))
    )
    assert acc_del["ok"] is True
    assert acc_del["data"]["reassigned_to"] == "Banco"
    tr_after_del = acc_del["data"]["command_state"]["treasury"]
    assert all(a["id"] != "acc-galicia" for a in tr_after_del["sub_accounts"])
    reassigned_tx = next(t for t in tr_after_del["transactions"] if t["id"] == tx_galicia_id)
    assert reassigned_tx["account_id"] == "Banco"
    assert tr_after_del["investments"][0]["account_id"] == "Banco"
    assert tr_after_del["installments"][0]["account_id"] == "Banco"
    assert tr_after_del["savings_goals"][0]["account_id"] == "Banco"

    # No se puede eliminar la última cuenta
    for a_id in [a["id"] for a in tr_after_del["sub_accounts"][1:]]:
        res = json.loads(bridge.dispatch("account.delete", json.dumps({"id": a_id})))
        assert res["ok"] is True
    last_id = storage.load_command_state()["treasury"]["sub_accounts"][0]["id"]
    last_del = json.loads(bridge.dispatch("account.delete", json.dumps({"id": last_id})))
    assert last_del["ok"] is False
    assert last_del["error"]["code"] == "LAST_ACCOUNT_PROTECTED"

    # 3) category.save & category.delete (base y custom)
    # Renombrar categoría base "survival" -> "Casa y Servicios"
    cat_base_ren = json.loads(
        bridge.dispatch("category.save", json.dumps({"id": "survival", "name": "Casa y Servicios"}))
    )
    assert cat_base_ren["ok"] is True
    assert cat_base_ren["data"]["category"]["id"] == "survival"
    assert cat_base_ren["data"]["category"]["name"] == "Casa y Servicios"

    # Crear categoría custom y registrar tx + presupuesto
    cat_new = json.loads(
        bridge.dispatch(
            "category.save",
            json.dumps({"name": "Mascotas", "icon": "heart", "color": "#FBBF24", "kind": "expense"}),
        )
    )
    assert cat_new["ok"] is True
    custom_id = cat_new["data"]["category"]["id"]

    tx_cat = json.loads(
        bridge.dispatch(
            "treasury.save_tx",
            json.dumps(
                {
                    "kind": "expense",
                    "amount_cents": 8500,
                    "category": custom_id,
                    "custom_category": "Mascotas",
                    "concept": "Alimento perro",
                    "date": "2026-11-12",
                    "account_id": last_id,
                }
            ),
        )
    )
    assert tx_cat["ok"] is True
    tx_cat_id = tx_cat["data"]["transaction"]["id"]

    json.loads(
        bridge.dispatch(
            "treasury.config",
            json.dumps({"category_budgets": {"survival": 50000, custom_id: 25000}}),
        )
    )

    # Renombrar custom category -> propaga custom_category en transacciones
    cat_custom_ren = json.loads(
        bridge.dispatch("category.save", json.dumps({"id": custom_id, "name": "Veterinaria"}))
    )
    assert cat_custom_ren["ok"] is True
    tx_renamed_check = next(
        t for t in cat_custom_ren["data"]["command_state"]["treasury"]["transactions"] if t["id"] == tx_cat_id
    )
    assert tx_renamed_check["custom_category"] == "Veterinaria"

    # Eliminar categoría custom -> reasigna a 'general' y consolida presupuesto
    cat_del_custom = json.loads(bridge.dispatch("category.delete", json.dumps({"id": custom_id})))
    assert cat_del_custom["ok"] is True
    assert cat_del_custom["data"]["reassigned_to"] == "general"
    tr_cat_del = cat_del_custom["data"]["command_state"]["treasury"]
    tx_general = next(t for t in tr_cat_del["transactions"] if t["id"] == tx_cat_id)
    assert tx_general["category"] == "general"
    assert tx_general["custom_category"] is None
    assert tr_cat_del["category_budgets"]["general"] == 25000

    # Eliminar categoría base "survival" -> reasigna movimientos y presupuesto a "general"
    cat_del_base = json.loads(bridge.dispatch("category.delete", json.dumps({"id": "survival"})))
    assert cat_del_base["ok"] is True
    tr_base_del = cat_del_base["data"]["command_state"]["treasury"]
    assert all(c["id"] != "survival" for c in tr_base_del["categories"])
    assert tr_base_del["category_budgets"]["general"] == 75000
    assert all(t["category"] != "survival" for t in tr_base_del["transactions"])

    validate_command_state(storage.load_command_state())


def test_v5_themes_animations_and_compatibility(tmp_path: Path) -> None:
    _ = QApplication.instance() or QApplication(sys.argv)
    storage = _make_storage(tmp_path)
    bridge = AegisBridge(storage=storage)

    expected_v5_themes = (
        "theme-obsidian",
        "theme-dusk",
        "theme-daylight",
        "theme-sepia",
        "theme-victorian",
        "theme-synthwave",
    )
    expected_legacy_themes = (
        "theme-rhodes",
        "theme-endfield",
        "theme-cyber",
        "theme-imperial",
    )
    for t in (*expected_v5_themes, *expected_legacy_themes):
        assert t in VALID_THEMES
        assert t in THEMES_ENUM
    assert ANIMATIONS_ENUM == ["full", "subtle", "reduced"]

    # Bootstrap inicial trae animations='full' y tema válido por defecto
    boot = json.loads(bridge.bootstrap())
    assert boot["ok"] is True
    assert boot["data"]["config"]["theme"] in VALID_THEMES
    assert boot["data"]["config"]["animations"] == "full"

    # Todos los 6 temas nuevos + 4 legacy son aceptados y persisten vía settings.update
    for theme_id in (*expected_v5_themes, *expected_legacy_themes):
        res = json.loads(bridge.dispatch("settings.update", json.dumps({"theme": theme_id})))
        assert res["ok"] is True
        assert res["data"]["config"]["theme"] == theme_id
        assert storage.load_config()["theme"] == theme_id

    # Tema inválido o no string rechazado sin corromper config
    for bad_theme in ("theme-unknown", "", 123):
        bad_res = json.loads(bridge.dispatch("settings.update", json.dumps({"theme": bad_theme})))
        assert bad_res["ok"] is False
        assert bad_res["error"]["code"] == "INVALID_THEME"

    # Preferencia settings.animations: full | subtle | reduced
    for anim_mode in ("subtle", "reduced", "full"):
        res = json.loads(bridge.dispatch("settings.update", json.dumps({"animations": anim_mode})))
        assert res["ok"] is True
        assert res["data"]["config"]["animations"] == anim_mode
        assert storage.load_config()["animations"] == anim_mode

    for bad_anim in ("turbo", "none", True, 0):
        bad_res = json.loads(bridge.dispatch("settings.update", json.dumps({"animations": bad_anim})))
        assert bad_res["ok"] is False
        assert bad_res["error"]["code"] == "INVALID_ANIMATIONS"

    # Compatibilidad con config.json previo (sin clave 'animations' y con tema legacy 'theme-rhodes')
    legacy_cfg = storage.load_config()
    legacy_cfg["theme"] = "theme-rhodes"
    legacy_cfg.pop("animations", None)
    storage.paths.config_file.write_text(json.dumps(legacy_cfg, indent=2), encoding="utf-8")

    reloaded_cfg = storage.load_config()
    assert reloaded_cfg["theme"] == "theme-rhodes"
    assert reloaded_cfg["animations"] == "full"
    validate_config(reloaded_cfg)

    boot_after = json.loads(bridge.bootstrap())
    assert boot_after["ok"] is True
    assert boot_after["data"]["config"]["theme"] == "theme-rhodes"
    assert boot_after["data"]["config"]["animations"] == "full"

    # Compatibilidad con command_state, codex y LocalOnlyUrlInterceptor
    validate_command_state(boot_after["data"]["command_state"])
    validate_codex(boot_after["data"]["active_codex"])

    profile = QWebEngineProfile()
    interceptor = LocalOnlyUrlInterceptor(UI_DIR, profile, extra_allowed_dirs=[storage.paths.media_dir])
    media_file = storage.paths.media_dir / "v5_check.png"
    media_file.write_bytes(_make_png_bytes())

    req_media = _DummyRequest(QUrl.fromLocalFile(str(media_file)))
    interceptor.interceptRequest(req_media)
    assert req_media.blocked is False

    req_cfg = _DummyRequest(QUrl.fromLocalFile(str(storage.paths.config_file)))
    interceptor.interceptRequest(req_cfg)
    assert req_cfg.blocked is True

    req_https = _DummyRequest(QUrl("https://cdn.example.com/theme.css"))
    interceptor.interceptRequest(req_https)
    assert req_https.blocked is True


def test_v6_campaign_reorder_view_modes_and_investment_wizard(tmp_path: Path) -> None:
    storage = _make_storage(tmp_path)
    bridge = AegisBridge(storage=storage)

    boot = json.loads(bridge.bootstrap())
    assert boot["ok"] is True
    tr0 = boot["data"]["command_state"]["treasury"]
    assert tr0["account_view_mode"] == "cards"
    assert tr0["category_view_mode"] == "visual"

    # 1) campaign.action op='reorder': actualización atómica + snapshot Undo
    state_before = boot["data"]["command_state"]
    camp = state_before["campaigns"]["items"][0]
    cid = camp["id"]
    nodes = [n for n in camp["nodes"] if n.get("deleted_at") is None]
    assert len(nodes) >= 3
    n0, n1, n2 = nodes[0], nodes[1], nodes[2]

    backups_before = len(list(storage.paths.backups_dir.glob("aegis_rolling_*.json")))
    reorder_res = json.loads(
        bridge.dispatch(
            "campaign.action",
            json.dumps(
                {
                    "op": "reorder",
                    "id": cid,
                    "phases": ["Fase I", "Fase II", "Fase III", "Fase IV"],
                    "pan_x": 0,
                    "pan_y": 0,
                    "zoom": 1.0,
                    "updates": [
                        {"id": n2["id"], "phase_index": 0, "branch_id": "strategy", "order": 0},
                        {"id": n0["id"], "phase_index": 1, "branch_id": "intellect", "order": 1},
                        {"id": n1["id"], "phase_index": 1, "branch_id": "finance", "order": 0},
                    ],
                }
            ),
        )
    )
    assert reorder_res["ok"] is True
    reordered_camp = reorder_res["data"]["campaign"]
    assert reordered_camp["phases"] == ["Fase I", "Fase II", "Fase III", "Fase IV"]
    by_id = {n["id"]: n for n in reordered_camp["nodes"]}
    assert by_id[n2["id"]]["phase_index"] == 0
    assert by_id[n2["id"]]["branch_id"] == "strategy"
    assert by_id[n2["id"]]["order"] == 0
    assert by_id[n0["id"]]["phase_index"] == 1
    assert by_id[n0["id"]]["branch_id"] == "intellect"
    assert by_id[n0["id"]]["order"] == 1
    assert by_id[n1["id"]]["phase_index"] == 1
    assert by_id[n1["id"]]["branch_id"] == "finance"
    assert by_id[n1["id"]]["order"] == 0
    # Orden físico de camp['nodes'] consistente con (phase_index, order)
    ordered_ids = [n["id"] for n in reordered_camp["nodes"]]
    assert ordered_ids.index(n2["id"]) < ordered_ids.index(n1["id"]) < ordered_ids.index(n0["id"])
    assert len(list(storage.paths.backups_dir.glob("aegis_rolling_*.json"))) >= backups_before

    # Atomicidad: si un update tiene id inexistente o order negativo, nada cambia
    bad_reorder = json.loads(
        bridge.dispatch(
            "campaign.action",
            json.dumps(
                {
                    "op": "reorder",
                    "id": cid,
                    "updates": [
                        {"id": n2["id"], "phase_index": 5, "order": 9},
                        {"id": "non-existent-node", "phase_index": 0, "order": 0},
                    ],
                }
            ),
        )
    )
    assert bad_reorder["ok"] is False
    persisted_after_bad = storage.load_command_state()
    persisted_n2 = next(n for n in persisted_after_bad["campaigns"]["items"][0]["nodes"] if n["id"] == n2["id"])
    assert persisted_n2["phase_index"] == 0
    assert persisted_n2["order"] == 0

    # Undo con state.restore_snapshot restaura estado previo limpio
    undo_res = json.loads(
        bridge.dispatch("state.restore_snapshot", json.dumps({"command_state": state_before}))
    )
    assert undo_res["ok"] is True
    restored_n2 = next(
        n for n in undo_res["data"]["command_state"]["campaigns"]["items"][0]["nodes"] if n["id"] == n2["id"]
    )
    assert restored_n2.get("order") is None

    # 2) treasury.config: account_view_mode y category_view_mode
    view_res = json.loads(
        bridge.dispatch(
            "treasury.config",
            json.dumps(
                {
                    "experience_level": "high",
                    "tc_source": "mep",
                    "account_view_mode": "pills",
                    "category_view_mode": "compact",
                }
            ),
        )
    )
    assert view_res["ok"] is True
    tr_view = view_res["data"]["command_state"]["treasury"]
    assert tr_view["account_view_mode"] == "pills"
    assert tr_view["category_view_mode"] == "compact"
    assert tr_view["experience_level"] == "high"
    assert tr_view["tc_source"] == "mep"

    bad_avm = json.loads(bridge.dispatch("treasury.config", json.dumps({"account_view_mode": "table"})))
    assert bad_avm["ok"] is False
    assert bad_avm["error"]["code"] == "INVALID_ACCOUNT_VIEW_MODE"
    bad_cvm = json.loads(bridge.dispatch("treasury.config", json.dumps({"category_view_mode": "grid"})))
    assert bad_cvm["ok"] is False
    assert bad_cvm["error"]["code"] == "INVALID_CATEGORY_VIEW_MODE"

    # 3) Wizard de inversiones (treasury.invest.save & treasury.config): USD, Plazo Fijo y 8 asset_type
    inv_usd = json.loads(
        bridge.dispatch(
            "treasury.invest.save",
            json.dumps(
                {
                    "asset_type": "usd",
                    "name": "Dólar MEP",
                    "ticker": "USD",
                    "currency": "USD",
                    "units": 400.0,
                    "avg_buy_price": 1150.0,
                    "last_price": 1200.0,
                    "capital_cents": 46000000,
                    "term_days": 0,
                    "account_id": "Banco",
                    "change_pct": 4.35,
                    "sparkline": [1140.0, 1175.0, 1200.0],
                }
            ),
        )
    )
    assert inv_usd["ok"] is True
    usd_item = inv_usd["data"]["investment"]
    assert usd_item["asset_type"] == "usd"
    assert usd_item["currency"] == "USD"
    assert usd_item["term_days"] == 0
    assert usd_item["units"] == 400.0
    assert usd_item["last_price"] == 1200.0
    assert usd_item["mode"] == "activos"

    inv_pf = json.loads(
        bridge.dispatch(
            "treasury.invest.save",
            json.dumps(
                {
                    "asset_type": "plazo_fijo",
                    "name": "Plazo Fijo 30d",
                    "currency": "ARS",
                    "capital_cents": 10000000,
                    "tna": 38.5,
                    "term_days": 30,
                    "start_date": "2026-11-01",
                    "account_id": "Banco",
                }
            ),
        )
    )
    assert inv_pf["ok"] is True
    pf_item = inv_pf["data"]["investment"]
    assert pf_item["asset_type"] == "plazo_fijo"
    assert pf_item["mode"] == "plazo_fijo"
    assert pf_item["tna"] == 38.5
    assert pf_item["rate_pct"] == 38.5
    assert pf_item["term_days"] == 30
    assert pf_item["maturity_date"] == "2026-12-01"
    assert pf_item["currency"] == "ARS"

    # Actualizar por id y probar todos los asset_type requeridos vía treasury.config
    upd_pf = json.loads(
        bridge.dispatch(
            "treasury.invest.save",
            json.dumps({"id": pf_item["id"], "tna": 41.0, "maturity_date": "2026-12-05"}),
        )
    )
    assert upd_pf["ok"] is True
    assert upd_pf["data"]["investment"]["tna"] == 41.0
    assert upd_pf["data"]["investment"]["maturity_date"] == "2026-12-05"

    all_types_payload = [
        {"id": f"inv-{atype}", "asset_type": atype, "name": f"Asset {atype}", "tna": 10.5, "term_days": 0, "currency": "USD" if atype in {"usd", "stock_usa", "crypto"} else "ARS"}
        for atype in ("usd", "plazo_fijo", "cedear", "stock_arg", "stock_usa", "crypto", "bond", "remunerada")
    ]
    batch_res = json.loads(bridge.dispatch("treasury.config", json.dumps({"investments": all_types_payload})))
    assert batch_res["ok"] is True
    saved_types = [x["asset_type"] for x in batch_res["data"]["command_state"]["treasury"]["investments"]]
    assert saved_types == ["usd", "plazo_fijo", "cedear", "stock_arg", "stock_usa", "crypto", "bond", "remunerada"]

    del_res = json.loads(bridge.dispatch("treasury.invest.delete", json.dumps({"id": "inv-usd"})))
    assert del_res["ok"] is True
    assert del_res["data"]["deleted_id"] == "inv-usd"

    # Rechazos de validación de inversión
    assert json.loads(bridge.dispatch("treasury.invest.save", json.dumps({"name": "Bad", "currency": "EUR"})))["ok"] is False
    assert json.loads(bridge.dispatch("treasury.invest.save", json.dumps({"name": "Bad", "tna": -5})))["ok"] is False
    assert json.loads(bridge.dispatch("treasury.invest.save", json.dumps({"name": "Bad", "term_days": -1})))["ok"] is False

    validate_command_state(storage.load_command_state())


def test_v7_installments_interest_and_migration_defaults(tmp_path: Path) -> None:
    storage = _make_storage(tmp_path)
    bridge = AegisBridge(storage=storage)

    # 1) Cuotas sin interés (default/explícito) + cuotas con interés
    res = json.loads(
        bridge.dispatch(
            "treasury.config",
            json.dumps(
                {
                    "installments": [
                        {
                            "id": "inst-free",
                            "title": "Auriculares 6 CSI",
                            "total_cuotas": 6,
                            "paid_cuotas": 1,
                            "cuota_cents": 2500000,
                            "account_id": "Banco",
                            "start_ym": "2026-11",
                            "interest_free": True,
                            "category": "leisure",
                            "day_of_month": 12,
                        },
                        {
                            "id": "inst-int",
                            "title": "Notebook Financiada",
                            "total_cuotas": 12,
                            "paid_cuotas": 0,
                            "base_price_cents": 100000000,
                            "interest_free": False,
                            "interest_rate_pct": 36.0,
                            "account_id": "Banco",
                            "start_ym": "2026-11",
                            "category": "survival",
                            "day_of_month": 20,
                        },
                    ]
                }
            ),
        )
    )
    assert res["ok"] is True
    insts = res["data"]["command_state"]["treasury"]["installments"]
    assert len(insts) == 2

    free_item = insts[0]
    assert free_item["interest_free"] is True
    assert free_item["interest_rate_pct"] == 0.0
    assert free_item["base_price_cents"] == 15000000
    assert free_item["total_financed_cents"] == 15000000
    assert free_item["category"] == "leisure"
    assert free_item["day_of_month"] == 12

    int_item = insts[1]
    assert int_item["interest_free"] is False
    assert int_item["interest_rate_pct"] == 36.0
    assert int_item["base_price_cents"] == 100000000
    assert int_item["total_financed_cents"] == 136000000
    assert int_item["cuota_cents"] == round(136000000 / 12)
    assert int_item["category"] == "survival"
    assert int_item["day_of_month"] == 20

    # 2) Validaciones estrictas
    bad_rate = json.loads(
        bridge.dispatch(
            "treasury.config",
            json.dumps(
                {
                    "installments": [
                        {
                            "id": "inst-bad",
                            "title": "Bad",
                            "total_cuotas": 3,
                            "paid_cuotas": 0,
                            "cuota_cents": 1000,
                            "account_id": "Banco",
                            "start_ym": "2026-11",
                            "interest_free": False,
                            "interest_rate_pct": 1200,
                        }
                    ]
                }
            ),
        )
    )
    assert bad_rate["ok"] is False
    assert bad_rate["error"]["code"] == "INVALID_INTEREST_RATE"

    bad_bool = json.loads(
        bridge.dispatch(
            "treasury.config",
            json.dumps(
                {
                    "installments": [
                        {
                            "id": "inst-bad2",
                            "title": "Bad2",
                            "total_cuotas": 3,
                            "paid_cuotas": 0,
                            "cuota_cents": 1000,
                            "account_id": "Banco",
                            "start_ym": "2026-11",
                            "interest_free": "yes",
                        }
                    ]
                }
            ),
        )
    )
    assert bad_bool["ok"] is False

    # 3) Migración / load_command_state rellena defaults v7 en cuotas heredadas sin campos nuevos
    legacy_state = storage.load_command_state()
    legacy_state["treasury"].pop("contacts", None)
    legacy_state["treasury"]["installments"] = [
        {
            "id": "inst-legacy",
            "title": "Silla",
            "total_cuotas": 3,
            "paid_cuotas": 1,
            "cuota_cents": 50000,
            "account_id": "Banco",
            "start_ym": "2026-10",
        }
    ]
    storage.paths.command_state_file.write_text(json.dumps(legacy_state, indent=2), encoding="utf-8")
    reloaded = storage.load_command_state()
    assert reloaded["treasury"]["contacts"] == []
    leg_inst = reloaded["treasury"]["installments"][0]
    assert leg_inst["interest_free"] is True
    assert leg_inst["interest_rate_pct"] == 0.0
    assert leg_inst["base_price_cents"] == 150000
    assert leg_inst["total_financed_cents"] == 150000
    assert leg_inst["category"] == "general"
    assert leg_inst["day_of_month"] == 10
    validate_command_state(reloaded)

    # migrate() v1 -> v2 también completa defaults v7
    v1_state = json.loads(json.dumps(legacy_state))
    v1_state["schema_version"] = 1
    migrated = migrate(v1_state, kind="command_state", device_id=reloaded["origin_device_id"])
    assert migrated["treasury"]["contacts"] == []
    assert migrated["treasury"]["installments"][0]["day_of_month"] == 10
    validate_command_state(migrated)


def test_v7_treasury_contacts_crud_and_tx_tracking(tmp_path: Path) -> None:
    storage = _make_storage(tmp_path)
    bridge = AegisBridge(storage=storage)

    # 1) Guardar nuevo contacto
    c_save = json.loads(
        bridge.dispatch(
            "treasury.contact.save",
            json.dumps(
                {
                    "name": "María Gómez",
                    "alias_or_cbu": "maria.gomez.mp",
                    "bank": "MercadoPago",
                    "tag": "Alquiler",
                    "notes": "Pago mensual del 1 al 5",
                    "color": "#34D399",
                }
            ),
        )
    )
    assert c_save["ok"] is True
    contact = c_save["data"]["contact"]
    cid = contact["id"]
    assert contact["name"] == "María Gómez"
    assert contact["alias_or_cbu"] == "maria.gomez.mp"
    assert contact["bank"] == "MercadoPago"
    assert contact["tag"] == "Alquiler"
    assert contact["notes"] == "Pago mensual del 1 al 5"
    assert contact["color"] == "#34D399"
    assert contact["total_sent_cents"] == 0
    assert contact["send_count"] == 0
    assert contact["last_sent_at"] is None

    # 2) Enviar dinero vía treasury.transaction.add (expense) y treasury.save_tx (transfer)
    tx_exp = json.loads(
        bridge.dispatch(
            "treasury.transaction.add",
            json.dumps(
                {
                    "kind": "expense",
                    "amount_cents": 8500000,
                    "category": "survival",
                    "concept": "Alquiler noviembre",
                    "date": "2026-11-13",
                    "account_id": "Banco",
                    "contact_id": cid,
                }
            ),
        )
    )
    assert tx_exp["ok"] is True
    assert tx_exp["data"]["transaction"]["contact_id"] == cid
    c_after_exp = next(c for c in tx_exp["data"]["command_state"]["treasury"]["contacts"] if c["id"] == cid)
    assert c_after_exp["total_sent_cents"] == 8500000
    assert c_after_exp["send_count"] == 1
    assert isinstance(c_after_exp["last_sent_at"], str) and len(c_after_exp["last_sent_at"]) >= 10

    tx_trf = json.loads(
        bridge.dispatch(
            "treasury.save_tx",
            json.dumps(
                {
                    "kind": "transfer",
                    "amount_cents": 1500000,
                    "category": "general",
                    "concept": "Reintegro compartido",
                    "date": "2026-11-13",
                    "account_id": "Banco",
                    "target_account_id": "Efectivo",
                    "contact_id": cid,
                }
            ),
        )
    )
    assert tx_trf["ok"] is True
    c_after_trf = next(c for c in tx_trf["data"]["command_state"]["treasury"]["contacts"] if c["id"] == cid)
    assert c_after_trf["total_sent_cents"] == 10000000
    assert c_after_trf["send_count"] == 2

    # Un income con contact_id NO debe incrementar total_sent_cents ni send_count
    tx_inc = json.loads(
        bridge.dispatch(
            "treasury.transaction.add",
            json.dumps(
                {
                    "kind": "income",
                    "amount_cents": 500000,
                    "category": "general",
                    "concept": "Devolución",
                    "date": "2026-11-13",
                    "account_id": "Banco",
                    "contact_id": cid,
                }
            ),
        )
    )
    assert tx_inc["ok"] is True
    c_after_inc = next(c for c in tx_inc["data"]["command_state"]["treasury"]["contacts"] if c["id"] == cid)
    assert c_after_inc["total_sent_cents"] == 10000000
    assert c_after_inc["send_count"] == 2

    # 3) Editar contacto preserva contadores acumulados
    c_upd = json.loads(
        bridge.dispatch(
            "treasury.contact.save",
            json.dumps({"id": cid, "name": "María E. Gómez", "tag": "Vivienda"}),
        )
    )
    assert c_upd["ok"] is True
    assert c_upd["data"]["contact"]["name"] == "María E. Gómez"
    assert c_upd["data"]["contact"]["tag"] == "Vivienda"
    assert c_upd["data"]["contact"]["total_sent_cents"] == 10000000
    assert c_upd["data"]["contact"]["send_count"] == 2

    # 4) Soporte opcional de contacts en treasury.config + eliminar contacto
    cfg_contacts = json.loads(
        bridge.dispatch(
            "treasury.config",
            json.dumps(
                {
                    "contacts": [
                        {"id": cid, "name": "María E. Gómez", "bank": "Brubank"},
                        {"id": "cnt-extra", "name": "Juan Pérez", "alias_or_cbu": "juan.perez"},
                    ]
                }
            ),
        )
    )
    assert cfg_contacts["ok"] is True
    contacts_list = cfg_contacts["data"]["command_state"]["treasury"]["contacts"]
    assert len(contacts_list) == 2
    assert contacts_list[0]["total_sent_cents"] == 10000000
    assert contacts_list[1]["name"] == "Juan Pérez"

    c_del = json.loads(bridge.dispatch("treasury.contact.delete", json.dumps({"id": "cnt-extra"})))
    assert c_del["ok"] is True
    assert c_del["data"]["deleted_id"] == "cnt-extra"
    assert [c["id"] for c in c_del["data"]["command_state"]["treasury"]["contacts"]] == [cid]

    c_del_missing = json.loads(bridge.dispatch("treasury.contact.delete", json.dumps({"id": "cnt-missing"})))
    assert c_del_missing["ok"] is False
    assert c_del_missing["error"]["code"] == "NOT_FOUND"

    validate_command_state(storage.load_command_state())


def test_v7_chromium_flags_and_window_theme_background(tmp_path: Path) -> None:
    _ = QApplication.instance() or QApplication(sys.argv)

    # 1) configure_chromium_flags sanea flags riesgosos, añade anti-oclusión y desactiva GPU rasterization en standard_stable
    with patch.dict(
        os.environ,
        {"QTWEBENGINE_CHROMIUM_FLAGS": "--enable-gpu-rasterization --disable-features=AudioServiceOutOfProcess"},
        clear=False,
    ):
        flags = configure_chromium_flags({"gpu_mode": "standard_stable"})
        assert "--enable-gpu-rasterization" not in flags
        assert "--disable-direct-composition" in flags
        assert "--disable-backgrounding-occluded-windows" in flags
        assert "AudioServiceOutOfProcess" in flags
        assert "CalculateNativeWinOcclusion" in flags
        flags_second = configure_chromium_flags({"gpu_mode": "standard_stable"})
        assert flags_second.count("--disable-backgrounding-occluded-windows") == 1
        assert flags_second.count("CalculateNativeWinOcclusion") == 1

    # 2) Al iniciar con tema claro (theme-daylight), AegisMainWindow arranca con #C6BEB0 (sin flash #0C0C0E)
    storage = _make_storage(tmp_path)
    cfg = storage.load_config()
    cfg["theme"] = "theme-daylight"
    storage.save_config(cfg)

    win = AegisMainWindow(storage=storage, logger=logging.getLogger("test_aegis_v7"))
    try:
        assert win._page.backgroundColor() == QColor("#C6BEB0")
        assert "#C6BEB0" in win.styleSheet()
        assert "#C6BEB0" in win.centralWidget().styleSheet()
        assert "#C6BEB0" in win._view.styleSheet()

        bridge = AegisBridge(storage=storage, window=win)
        for theme_id, expected_hex in THEME_CANVAS_COLORS.items():
            res = json.loads(bridge.set_window_theme(theme_id))
            assert res["ok"] is True
            assert res["data"]["theme"] == theme_id
            assert res["data"]["background"] == expected_hex
            assert win._page.backgroundColor() == QColor(expected_hex)
            assert expected_hex in win.styleSheet()
            assert expected_hex in win.centralWidget().styleSheet()
            assert expected_hex in win._view.styleSheet()

        bad_res = json.loads(bridge.set_window_theme("theme-nonexistent"))
        assert bad_res["ok"] is False
        assert bad_res["error"]["code"] == "INVALID_THEME"

        headless_bridge = AegisBridge(storage=storage, window=None)
        no_win_res = json.loads(headless_bridge.set_window_theme("theme-sepia"))
        assert no_win_res["ok"] is False
        assert no_win_res["error"]["code"] == "NO_WINDOW"
    finally:
        win.close()


def test_v8_recurring_schedule_rules_and_defaults(tmp_path: Path) -> None:
    """Verifica reglas exactas de fecha en movimientos fijos (ej. 1er lunes, último hábil, ajuste fin de semana)."""
    from core.bridge import AegisBridge, resolve_recurring_date_for_ym
    from core.schemas import ensure_treasury_v7_defaults

    # 1) Resolución exacta por mes
    first_mon = {"schedule_type": "nth_weekday", "weekday": 0, "week_ordinal": 1}
    assert resolve_recurring_date_for_ym(first_mon, "2026-11") == "2026-11-02"
    assert resolve_recurring_date_for_ym(first_mon, "2026-12") == "2026-12-07"
    assert resolve_recurring_date_for_ym(first_mon, "2027-01") == "2027-01-04"

    last_fri = {"schedule_type": "nth_weekday", "weekday": 4, "week_ordinal": -1}
    assert resolve_recurring_date_for_ym(last_fri, "2026-11") == "2026-11-27"

    last_biz = {"schedule_type": "last_business_day"}
    assert resolve_recurring_date_for_ym(last_biz, "2026-10") == "2026-10-30"  # 31 Oct 2026 = sábado
    assert resolve_recurring_date_for_ym(last_biz, "2026-11") == "2026-11-30"  # 30 Nov 2026 = lunes

    sat_prev = {"schedule_type": "day_of_month", "day_of_month": 14, "weekend_adjust": "prev_business"}
    sat_next = {"schedule_type": "day_of_month", "day_of_month": 14, "weekend_adjust": "next_business"}
    assert resolve_recurring_date_for_ym(sat_prev, "2026-11") == "2026-11-13"
    assert resolve_recurring_date_for_ym(sat_next, "2026-11") == "2026-11-16"

    # 2) Backwards compat defaults
    legacy_tr = {"recurring_items": [{"id": "r1", "title": "Alquiler", "kind": "expense", "amount_cents": 10000, "category": "survival", "account_id": "Banco", "day_of_month": 5}]}
    assert ensure_treasury_v7_defaults(legacy_tr) is True
    assert legacy_tr["recurring_items"][0]["schedule_type"] == "day_of_month"
    assert legacy_tr["recurring_items"][0]["weekend_adjust"] == "none"

    # 3) Persistencia y validación en treasury.config
    storage = _make_storage(tmp_path)
    bridge = AegisBridge(storage=storage)
    ok_res = json.loads(
        bridge.dispatch(
            "treasury.config",
            json.dumps(
                {
                    "recurring_items": [
                        {
                            "id": "rec-sueldo-lun",
                            "title": "Sueldo 1er Lunes",
                            "kind": "income",
                            "amount_cents": 150000000,
                            "category": "general",
                            "account_id": "Banco",
                            "day_of_month": 1,
                            "schedule_type": "nth_weekday",
                            "weekday": 0,
                            "week_ordinal": 1,
                            "weekend_adjust": "none",
                        }
                    ]
                }
            ),
        )
    )
    assert ok_res["ok"] is True
    saved = ok_res["data"]["command_state"]["treasury"]["recurring_items"][0]
    assert saved["schedule_type"] == "nth_weekday"
    assert saved["weekday"] == 0
    assert saved["week_ordinal"] == 1

    bad_res = json.loads(
        bridge.dispatch(
            "treasury.config",
            json.dumps(
                {
                    "recurring_items": [
                        {
                            "id": "rec-bad",
                            "title": "Bad",
                            "kind": "expense",
                            "amount_cents": 500,
                            "category": "general",
                            "account_id": "Banco",
                            "day_of_month": 5,
                            "schedule_type": "nth_weekday",
                            "weekday": 99,
                            "week_ordinal": 1,
                        }
                    ]
                }
            ),
        )
    )
    assert bad_res["ok"] is False
    assert bad_res["error"]["code"] == "INVALID_RECURRING_WEEKDAY"


def test_v8_setup_exe_compiler_and_silent_extract(tmp_path: Path) -> None:
    """Verifica compilación del Setup.exe nativo, extracción silenciosa aislada y resolución _MEIPASS."""
    import importlib
    import subprocess
    import zipfile
    from unittest.mock import patch

    import core.paths as paths_mod
    from installer.build_installer import compile_windows_setup_exe, generate_icon

    # 1) Frozen _MEIPASS resolution
    fake_bundle = tmp_path / "frozen_bundle"
    (fake_bundle / "ui").mkdir(parents=True)
    (fake_bundle / "data_defaults").mkdir(parents=True)
    with patch.object(sys, "_MEIPASS", str(fake_bundle), create=True):
        importlib.reload(paths_mod)
        assert paths_mod.PROJECT_ROOT == fake_bundle.resolve()
        assert paths_mod.UI_DIR == (fake_bundle / "ui").resolve()
        assert paths_mod.DEFAULTS_DIR == (fake_bundle / "data_defaults").resolve()
    importlib.reload(paths_mod)

    # 2) Compilar un Setup.exe liviano de prueba y verificar /SILENT /NOREGISTRY
    payload_src = tmp_path / "mini_payload"
    payload_src.mkdir()
    (payload_src / "hello.txt").write_text("AEGIS_OK", encoding="utf-8")
    (payload_src / "AEGIS_Terminal.exe").write_bytes(b"MZ-DUMMY")

    payload_zip = tmp_path / "payload.zip"
    with zipfile.ZipFile(payload_zip, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for p in payload_src.iterdir():
            zf.write(p, arcname=p.name)

    ico_path = generate_icon(tmp_path / "aegis_test.ico")
    setup_exe = compile_windows_setup_exe(payload_zip, ico_path, tmp_path / "AEGIS_Test_Setup.exe")
    assert setup_exe.exists() and setup_exe.stat().st_size > 8192

    install_dest = tmp_path / "installed_app"
    res = subprocess.run(
        [
            str(setup_exe),
            "/SILENT",
            "/NODESKTOP",
            "/NOSTARTMENU",
            "/NOSTART",
            "/NOREGISTRY",
            f"/DIR={install_dest}",
        ],
        stdin=subprocess.DEVNULL,
        capture_output=True,
        text=True,
        timeout=30,
        check=False,
    )
    assert res.returncode == 0
    assert (install_dest / "hello.txt").read_text(encoding="utf-8") == "AEGIS_OK"
    assert (install_dest / "AEGIS_Terminal.exe").exists()
    assert (install_dest / "Uninstall_Apex.exe").exists()


def test_v8_strata_embedded_paths_and_bridge(tmp_path: Path) -> None:
    """Verifica integración de rutas de Strata (EditorCapas / fallback) y bridge.open_sub_app."""
    from unittest.mock import patch

    from apps.strata.core.platforms import data_directory
    from apps.strata.core.storage import resource_path as strata_resource_path

    # 1) Recursos propios de Strata nunca apuntan al ui/ principal de AEGIS
    strata_ui = strata_resource_path("ui")
    assert strata_ui.is_dir()
    assert strata_ui.parent.name == "strata"
    assert (strata_ui / "index.html").is_file()
    assert (strata_ui / "aegis-adapter.css").is_file()
    assert (strata_ui / "aegis-adapter.js").is_file()
    assert (strata_ui / "home128.css").is_file()

    # 2) Aislamiento STRATA_DATA_DIR / AEGIS_DATA_DIR y compatibilidad Windows Programs/Strata + Documents/EditorCapas
    assert data_directory(environment={"STRATA_DATA_DIR": str(tmp_path / "custom_strata")}) == (tmp_path / "custom_strata").resolve()
    assert data_directory(environment={"AEGIS_DATA_DIR": str(tmp_path / "aegis_box")}) == (tmp_path / "aegis_box").resolve() / "strata"

    fake_home = tmp_path / "home"
    (fake_home / "Documents" / "EditorCapas" / "Proyectos").mkdir(parents=True)
    assert (
        data_directory(platform_name="win32", home=fake_home, environment={})
        == fake_home / "Documents" / "EditorCapas"
    )
    (fake_home / "AppData" / "Local" / "Programs" / "Strata" / "Proyectos").mkdir(parents=True)
    assert (
        data_directory(platform_name="win32", home=fake_home, environment={})
        == fake_home / "AppData" / "Local" / "Programs" / "Strata"
    )
    fresh_home = tmp_path / "fresh_home"
    fresh_home.mkdir()
    assert (
        data_directory(platform_name="win32", home=fresh_home, environment={})
        == fresh_home / "Documents" / "Strata"
    )

    # 3) Bridge open_sub_app valida nombre y delega a la ventana host
    class _FakeWindow:
        def __init__(self) -> None:
            self.opened: list[str] = []

        def open_sub_app(self, app_id: str) -> dict[str, Any]:
            self.opened.append(app_id)
            return {"ok": True, "app": app_id}

    paths = AppPaths.create(tmp_path / "AEGIS_SUBAPP")
    storage = LocalJsonBackend(paths=paths)
    storage.initialize()
    win = _FakeWindow()
    bridge = AegisBridge(storage=storage, window=win)

    bad = json.loads(bridge.open_sub_app("malware"))
    assert bad["ok"] is False
    assert bad["error"]["code"] == "UNKNOWN_SUB_APP"

    ok = json.loads(bridge.open_sub_app("strata"))
    assert ok["ok"] is True
    assert ok["data"]["app"] == "strata"
    assert win.opened == ["strata"]

    # Verifica resolución _MEIPASS de Strata empaquetada
    fake_meipass = tmp_path / "meipass"
    (fake_meipass / "apps" / "strata" / "ui").mkdir(parents=True)
    with patch.object(sys, "frozen", True, create=True), patch.object(sys, "_MEIPASS", str(fake_meipass), create=True):
        assert strata_resource_path("ui") == (fake_meipass / "apps" / "strata" / "ui").resolve()


def test_v8_treasury_obligations_lifecycle_and_variation(tmp_path: Path) -> None:
    storage = _make_storage(tmp_path)
    bridge = AegisBridge(storage=storage)

    # 1) Crear boleta de servicio inicial con monto anterior explícito
    save1 = json.loads(
        bridge.dispatch(
            "treasury.obligation.save",
            json.dumps(
                {
                    "id": "obl-luz",
                    "name": "Luz Edenor",
                    "category": "servicio",
                    "due_day": 15,
                    "amount_cents": 3600000,
                    "prev_amount_cents": 3000000,
                    "status": "pending",
                    "account_id": "Banco",
                    "notes": "Cliente 1234",
                }
            ),
        )
    )
    assert save1["ok"] is True
    obls = save1["data"]["command_state"]["treasury"]["obligations"]
    assert len(obls) == 1
    assert obls[0]["name"] == "Luz Edenor"
    assert obls[0]["amount_cents"] == 3600000
    assert obls[0]["prev_amount_cents"] == 3000000
    assert obls[0]["status"] == "pending"
    assert len(obls[0]["history"]) >= 1

    # 2) Toggle a Pagado y luego volver a Pendiente
    tog1 = json.loads(bridge.dispatch("treasury.obligation.toggle", json.dumps({"id": "obl-luz"})))
    assert tog1["ok"] is True
    item = tog1["data"]["command_state"]["treasury"]["obligations"][0]
    assert item["status"] == "paid"
    assert len(item["paid_ym"]) == 7

    # 3) Actualizar monto sin enviar prev_amount_cents -> debe preservar 3600000 como prev_amount_cents
    save2 = json.loads(
        bridge.dispatch(
            "treasury.obligation.save",
            json.dumps(
                {
                    "id": "obl-luz",
                    "name": "Luz Edenor",
                    "category": "servicio",
                    "due_day": 15,
                    "amount_cents": 4140000,
                    "status": "pending",
                    "account_id": "Banco",
                }
            ),
        )
    )
    assert save2["ok"] is True
    updated = save2["data"]["command_state"]["treasury"]["obligations"][0]
    assert updated["amount_cents"] == 4140000
    assert updated["prev_amount_cents"] == 3600000

    # 4) Eliminar obligación y validar schema completo
    dele = json.loads(bridge.dispatch("treasury.obligation.delete", json.dumps({"id": "obl-luz"})))
    assert dele["ok"] is True
    assert dele["data"]["command_state"]["treasury"]["obligations"] == []
    validate_command_state(storage.load_command_state())


def test_v8_mission_node_accent_color_and_inflation_sectors(tmp_path: Path) -> None:
    storage = _make_storage(tmp_path)
    bridge = AegisBridge(storage=storage)

    boot = json.loads(bridge.bootstrap())
    assert boot["ok"] is True
    camp = boot["data"]["command_state"]["campaigns"]["items"][0]
    first_node = [n for n in camp["nodes"] if n.get("deleted_at") is None][0]

    # Guardar color de sub-rama en un nodo existente y luego limpiarlo
    save_col = json.loads(
        bridge.dispatch(
            "mission.save_node",
            json.dumps(
                {
                    "campaign_id": camp["id"],
                    "id": first_node["id"],
                    "title": first_node["title"],
                    "accent_color": "#38BDF8",
                }
            ),
        )
    )
    assert save_col["ok"] is True
    updated_camp = next(c for c in save_col["data"]["command_state"]["campaigns"]["items"] if c["id"] == camp["id"])
    updated_node = next(n for n in updated_camp["nodes"] if n["id"] == first_node["id"])
    assert updated_node["accent_color"] == "#38BDF8"
    validate_command_state(storage.load_command_state())

    clear_col = json.loads(
        bridge.dispatch(
            "mission.save_node",
            json.dumps(
                {
                    "campaign_id": camp["id"],
                    "id": first_node["id"],
                    "title": first_node["title"],
                    "accent_color": "",
                }
            ),
        )
    )
    assert clear_col["ok"] is True
    cleared_camp = next(c for c in clear_col["data"]["command_state"]["campaigns"]["items"] if c["id"] == camp["id"])
    cleared_node = next(n for n in cleared_camp["nodes"] if n["id"] == first_node["id"])
    assert cleared_node["accent_color"] is None

    # Fallback de inflación incluye IPC general y sectores INDEC estructurados
    from core.bridge import MarketDataService

    inf_fb = MarketDataService._seed_fallback("inflation", {}, "2026-11-14")
    assert isinstance(inf_fb.get("latest"), dict)
    assert isinstance(inf_fb.get("sectors"), list) and len(inf_fb["sectors"]) >= 8
    assert any(s.get("id") == "general" for s in inf_fb["sectors"])


def test_v9_frosted_theme_ui_prefs_and_mediawiki_wikipedia_importer(tmp_path: Path) -> None:
    """Verifica theme-frosted, ui_prefs (language/icon_style + mirror a Strata) e importador MediaWiki."""
    storage = _make_storage(tmp_path)

    class _WindowSpy:
        def __init__(self) -> None:
            self.themes: list[str] = []
            self.strata_prefs: list[dict[str, Any]] = []

        def apply_theme_background(self, theme_id: str) -> str:
            self.themes.append(theme_id)
            return THEME_CANVAS_COLORS.get(theme_id, "#0C0C0E")

        def apply_strata_preferences(self, prefs: dict[str, Any]) -> None:
            self.strata_prefs.append(dict(prefs))

    win_spy = _WindowSpy()
    bridge = AegisBridge(storage=storage, window=win_spy)

    # 1) Registro de 'theme-frosted' en schemas, bridge y main
    assert "theme-frosted" in THEMES_ENUM
    assert "theme-frosted" in VALID_THEMES
    assert THEME_CANVAS_COLORS.get("theme-frosted") == "#090D16"

    res_theme = json.loads(bridge.dispatch("settings.update", json.dumps({"theme": "theme-frosted"})))
    assert res_theme["ok"] is True
    assert res_theme["data"]["config"]["theme"] == "theme-frosted"
    assert storage.load_config()["theme"] == "theme-frosted"
    assert win_spy.themes[-1] == "theme-frosted"
    validate_config(storage.load_config())

    # 2) Defaults y actualización de ui_prefs.language y ui_prefs.icon_style + mirror a Strata
    boot = json.loads(bridge.bootstrap())
    assert boot["ok"] is True
    assert boot["data"]["config"]["ui_prefs"]["language"] == "es"
    assert boot["data"]["config"]["ui_prefs"]["icon_style"] == "vivid"

    upd_en = json.loads(
        bridge.dispatch(
            "settings.update",
            json.dumps({"ui_prefs": {"language": "en", "icon_style": "translucent"}}),
        )
    )
    assert upd_en["ok"] is True
    cfg_en = upd_en["data"]["config"]
    assert cfg_en["ui_prefs"]["language"] == "en"
    assert cfg_en["ui_prefs"]["icon_style"] == "translucent"
    assert cfg_en["strata_prefs"]["language"] == "en"
    assert win_spy.strata_prefs[-1]["language"] == "en"
    assert win_spy.strata_prefs[-1]["icon_style"] == "translucent"
    validate_config(storage.load_config())

    # Valores inválidos se ignoran sin corromper los vigentes
    upd_bad = json.loads(
        bridge.dispatch(
            "settings.update",
            json.dumps({"ui_prefs": {"language": "fr", "icon_style": "neon"}}),
        )
    )
    assert upd_bad["ok"] is True
    assert upd_bad["data"]["config"]["ui_prefs"]["language"] == "en"
    assert upd_bad["data"]["config"]["ui_prefs"]["icon_style"] == "translucent"

    # Volver a español + vivid
    upd_es = json.loads(
        bridge.dispatch(
            "settings.update",
            json.dumps({"ui_prefs": {"language": "es", "icon_style": "vivid"}}),
        )
    )
    assert upd_es["ok"] is True
    assert upd_es["data"]["config"]["ui_prefs"]["language"] == "es"
    assert upd_es["data"]["config"]["ui_prefs"]["icon_style"] == "vivid"
    assert upd_es["data"]["config"]["strata_prefs"]["language"] == "es"

    # 3) Importador MediaWiki Action API completo (extracto + secciones + Infobox/Ficha)
    png_bytes = _make_png_bytes()
    requested_urls: list[str] = []

    sample_wikitext_es = (
        "{{Descripción corta|Inventor e ingeniero eléctrico serbio-estadounidense}}\n"
        "{{Ficha de científico\n"
        "| nombre = Nikola Tesla\n"
        "| imagen = Tesla_circa_1890.jpeg\n"
        "| pie = Tesla hacia 1890.\n"
        "| fecha_de_nacimiento = {{fecha|10|7|1856}}<ref name=\"bio\">{{cite web|title=Bio|url=https://example.com}}</ref>\n"
        "| lugar_de_nacimiento = [[Smiljan]], [[Imperio austríaco]]\n"
        "| fallecimiento = {{fecha|7|1|1943}}\n"
        "| nacionalidad = {{bandera|Imperio austríaco}} Austriaca<br/>{{bandera|Estados Unidos}} Estadounidense\n"
        "| campo = {{ubl|[[Ingeniería eléctrica]]|[[Ingeniería mecánica]]|[[Física]]}}\n"
        "| conocido_por = [[Corriente alterna|Corriente alterna (CA)]], [[Bobina de Tesla]]\n"
        "| premios = [[Medalla Edison IEEE|Medalla Edison]] (1916)<ref>Nota</ref>\n"
        "| alma_mater = [[Universidad Técnica de Graz]]\n"
        "| firma = Tesla_sig.svg\n"
        "}}"
    )
    sample_extract_es = (
        "Nikola Tesla fue un inventor, ingeniero eléctrico y mecánico de origen serbio.\n\n"
        "== Biografía ==\n"
        "Nació en Smiljan en 1856.\n\n"
        "=== Primeros años ===\n"
        "Estudió ingeniería en Graz y Praga.\n\n"
        "== Invenciones ==\n"
        "Desarrolló el sistema de corriente alterna y el motor de inducción.\n\n"
        "== Referencias ==\n"
        "1. Archivo histórico.\n\n"
        "== Enlaces externos ==\n"
        "* Wikimedia Commons"
    )

    sample_wikitext_en = (
        "{{Short description|English mathematician and computer scientist}}\n"
        "{{Infobox scientist\n"
        "| name = Alan Turing\n"
        "| image = Alan_Turing.jpg\n"
        "| birth_date = {{birth date|1912|6|23}}\n"
        "| birth_place = [[Maida Vale]], London, England\n"
        "| fields = {{plainlist|\n* [[Computer science]]\n* [[Mathematics]]\n}}\n"
        "| known_for = [[Turing machine]], [[Cryptanalysis of the Enigma|Enigma]]\n"
        "}}"
    )

    def _fake_mediawiki_urlopen(req: Any, timeout: float = 5.0) -> _FakeHttpResponse:
        url = req.full_url
        requested_urls.append(url)
        if "es.wikipedia.org/w/api.php" in url:
            assert "action=query" in url
            assert "prop=extracts%7Crevisions%7Cpageimages%7Cinfo" in url or "prop=extracts|revisions|pageimages|info" in url
            assert "explaintext=1" in url
            assert "exsectionformat=wiki" in url
            assert "rvslots=main" in url
            assert "piprop=original%7Cthumbnail" in url or "piprop=original|thumbnail" in url
            assert "pithumbsize=1400" in url
            body = json.dumps(
                {
                    "query": {
                        "pages": {
                            "12345": {
                                "pageid": 12345,
                                "title": "Nikola Tesla",
                                "fullurl": "https://es.wikipedia.org/wiki/Nikola_Tesla",
                                "extract": sample_extract_es,
                                "original": {"source": "https://upload.wikimedia.org/tesla_original.png"},
                                "thumbnail": {"source": "https://upload.wikimedia.org/tesla_1400.png"},
                                "revisions": [{"slots": {"main": {"*": sample_wikitext_es}}}],
                            }
                        }
                    }
                }
            ).encode("utf-8")
            return _FakeHttpResponse(body)
        if "en.wikipedia.org/w/api.php" in url:
            body = json.dumps(
                {
                    "query": {
                        "pages": {
                            "999": {
                                "pageid": 999,
                                "title": "Alan Turing",
                                "fullurl": "https://en.wikipedia.org/wiki/Alan_Turing",
                                "extract": "Alan Mathison Turing was an English mathematician.\n\n== Early life ==\nBorn in London.",
                                "original": {"source": "https://upload.wikimedia.org/turing_full.png"},
                                "revisions": [{"slots": {"main": {"*": sample_wikitext_en}}}],
                            }
                        }
                    }
                }
            ).encode("utf-8")
            return _FakeHttpResponse(body)
        if "upload.wikimedia.org/" in url:
            return _FakeHttpResponse(png_bytes)
        raise urllib.error.URLError(f"Unexpected URL: {url}")

    with patch("urllib.request.urlopen", side_effect=_fake_mediawiki_urlopen):
        wiki_es = json.loads(
            bridge.fetch_market_data(json.dumps({"kind": "wikipedia", "term": "Nikola Tesla"}))
        )
        assert wiki_es["ok"] is True
        d = wiki_es["data"]
        assert d["title"] == "Nikola Tesla"
        assert d["lang"] == "es"
        assert d["url"] == "https://es.wikipedia.org/wiki/Nikola_Tesla"
        assert d["description"] == "Inventor e ingeniero eléctrico serbio-estadounidense"
        assert d["extract"].startswith("Nikola Tesla fue un inventor")
        assert "==" not in d["extract"]
        assert d["originalimage"] == "https://upload.wikimedia.org/tesla_original.png"
        assert d["thumbnail"] == "https://upload.wikimedia.org/tesla_1400.png"
        assert d["image_url"].startswith("file:///")
        assert d["image_rel_path"] == "data/media/wiki_nikola_tesla.png"

        sec_titles = [s["title"] for s in d["sections"]]
        assert sec_titles == ["Biografía", "Invenciones"]
        assert "### Primeros años" in d["sections"][0]["content"]
        assert "Estudió ingeniería en Graz y Praga." in d["sections"][0]["content"]

        attr_map = {a["key"]: a["value"] for a in d["attributes"]}
        assert "Imagen" not in attr_map and "Pie" not in attr_map and "Firma" not in attr_map and "Nombre" not in attr_map
        assert attr_map["Fecha de nacimiento"] == "10/7/1856"
        assert attr_map["Lugar de nacimiento"] == "Smiljan, Imperio austríaco"
        assert "Ingeniería eléctrica, Ingeniería mecánica, Física" in attr_map["Campo"]
        assert attr_map["Conocido por"] == "Corriente alterna (CA), Bobina de Tesla"
        assert "<ref" not in json.dumps(d["attributes"]) and "[[" not in json.dumps(d["attributes"])

        # Consulta en inglés (por ui_prefs.language='en' o payload.lang='en')
        wiki_en = json.loads(
            bridge.fetch_market_data(json.dumps({"kind": "wikipedia", "term": "Alan Turing", "lang": "en"}))
        )
        assert wiki_en["ok"] is True
        d_en = wiki_en["data"]
        assert d_en["lang"] == "en"
        assert d_en["title"] == "Alan Turing"
        assert d_en["sections"] == [{"title": "Early life", "content": "Born in London."}]
        attr_en = {a["key"]: a["value"] for a in d_en["attributes"]}
        assert attr_en["Birth date"] == "1912-06-23"
        assert attr_en["Birth place"] == "Maida Vale, London, England"
        assert "Computer science" in attr_en["Fields"]
        assert "Turing machine, Enigma" == attr_en["Known for"]

    # Offline fallback conserva estructura completa sin excepciones
    with patch("urllib.request.urlopen", side_effect=urllib.error.URLError("offline")):
        wiki_off = json.loads(
            bridge.fetch_market_data(json.dumps({"kind": "wikipedia", "term": "Ada Lovelace", "lang": "en"}))
        )
        assert wiki_off["ok"] is True
        assert wiki_off["data"]["seeded"] is True
        assert wiki_off["data"]["lang"] == "en"
        assert wiki_off["data"]["sections"] == []
        assert wiki_off["data"]["attributes"] == []


def test_v10_wiki_over_20k_chars_and_strata_quick_toggle(tmp_path: Path) -> None:
    _ = QApplication.instance() or QApplication(sys.argv)

    # 1) Flags de Chromium en standard_stable: compositor activo con --disable-direct-composition + anti-oclusión para OBS
    with patch.dict(os.environ, {"QTWEBENGINE_CHROMIUM_FLAGS": "--enable-gpu-rasterization"}, clear=False):
        flags = configure_chromium_flags({"gpu_mode": "standard_stable"})
        assert "--disable-gpu-compositing" not in flags
        assert "--disable-direct-composition" in flags
        assert "--enable-gpu-rasterization" not in flags
        assert "--disable-backgrounding-occluded-windows" in flags
        assert "CalculateNativeWinOcclusion" in flags

    # 2) Wiki soporta fichas > 20.000 caracteres y más de 12 secciones de Wikipedia
    storage = _make_storage(tmp_path)
    bridge = AegisBridge(storage=storage)
    long_summary = ("Historia detallada de la civilización y ciencia moderna. " * 460).strip()
    assert len(long_summary) > 25000

    res = json.loads(
        bridge.dispatch(
            "codex.entity.save",
            json.dumps(
                {
                    "entity": {
                        "name": "Enciclopedia Extensa",
                        "code": "ENC-25K",
                        "type": "lore",
                        "tabs": {"summary": long_summary, "history": "Nota histórica.", "classified": ""},
                    }
                }
            ),
        )
    )
    assert res["ok"] is True
    saved_ent = next(e for e in res["data"]["codex"]["entities"] if e["code"] == "ENC-25K")
    assert len(saved_ent["tabs"]["summary"]) == len(long_summary)

    big_extract = "\n\n".join([f"== Sección {i} ==\nContenido de la sección número {i}." for i in range(1, 23)])
    _, parsed_sections = bridge._market._parse_wiki_extract_sections(big_extract)
    assert len(parsed_sections) == 22

    # 3) Alternancia instantánea estilo Alt+Tab (sin pestañas) entre AEGIS y Strata
    win = AegisMainWindow(storage=storage, logger=logging.getLogger("test_aegis_v10"))
    try:
        win_bridge = AegisBridge(storage=storage, window=win)
        assert win._stack.currentWidget() is win._view

        t1 = json.loads(win_bridge.toggle_sub_app("strata"))
        assert t1["ok"] is True
        assert t1["data"]["active"] == "strata"
        assert win._strata_widget is not None
        assert win._stack.currentWidget() is win._strata_widget

        # Esperar mínimo > debounce (140ms) para simular pulsación real de Ctrl+Tab de vuelta
        win._last_toggle_ts = 0.0
        t2 = json.loads(win_bridge.toggle_sub_app("strata"))
        assert t2["ok"] is True
        assert t2["data"]["active"] == "aegis"
        assert win._stack.currentWidget() is win._view
    finally:
        import gc

        strata_w = getattr(win, "_strata_widget", None)
        if strata_w is not None:
            win._strata_close_confirmed = True
            strata_w.deleteLater()
            win._strata_widget = None
        win.close()
        win.deleteLater()
        del win_bridge, win
        QApplication.processEvents()
        gc.collect()
        QApplication.processEvents()


def test_v11_clean_seed_privacy_and_strata_blank_install(tmp_path: Path) -> None:
    # 1) Instalador / modo congelado arranca limpio sin datos personales de ejemplo
    paths = AppPaths.create(tmp_path / "fresh_user")
    clean_storage = LocalJsonBackend(paths=paths, defaults_dir=DEFAULTS_DIR, clean_seed=True)
    clean_storage.initialize()

    state = clean_storage.load_command_state()
    validate_command_state(state)
    assert state["tasks"] == []
    assert state["treasury"]["transactions"] == []
    assert state["treasury"]["obligations"] == []
    assert state["treasury"].get("recurring_items", []) == []
    assert len(state["campaigns"]["items"]) == 1
    assert state["campaigns"]["items"][0]["name"] == "Mapa Inicial"
    assert len(state["campaigns"]["items"][0]["nodes"]) == 1

    slug = clean_storage.load_config()["active_codex_slug"]
    codex = clean_storage.load_codex(slug)
    validate_codex(codex)
    assert codex["entities"] == []

    # 2) Strata Studio en modo congelado genera proyecto vacío en lugar de texto de ejemplo
    from apps.strata.core.storage import ProjectStore

    strata_file = tmp_path / "strata_fresh" / "Inicial.strata"
    strata_file.parent.mkdir(parents=True, exist_ok=True)
    with patch("sys.frozen", True, create=True):
        pstore = ProjectStore()
        loaded = pstore.load(strata_file)
    assert strata_file.exists()
    assert loaded.get("document", {}).get("title") == "Nuevo manuscrito"
    sheets = loaded.get("document", {}).get("sheets", [])
    assert len(sheets) == 1
    assert sheets[0].get("title") == "Capítulo 1"


def test_v11_fx_arq_weekly_recurring_obligations_and_tree_orientation(tmp_path: Path) -> None:
    storage = _make_storage(tmp_path)
    bridge = AegisBridge(storage=storage)

    # 1) Transacción en USD convertida a ARS con impuestos personalizados (ej. Arq 0%)
    fx_res = json.loads(
        bridge.dispatch(
            "treasury.save_tx",
            json.dumps(
                {
                    "kind": "expense",
                    "amount_cents": 2360000,
                    "category": "general",
                    "concept": "Google Gemini AI Pro (Arq)",
                    "date": "2026-11-14",
                    "account_id": "Banco",
                    "fx_usd_cents": 2000,
                    "fx_rate": 1180.0,
                    "fx_tax_pct": 0.0,
                    "fx_payment_mode": "arq_0tax",
                }
            ),
        )
    )
    assert fx_res["ok"] is True
    saved_tx = fx_res["data"]["transaction"]
    assert saved_tx["fx_usd_cents"] == 2000
    assert saved_tx["fx_rate"] == 1180.0
    assert saved_tx["fx_tax_pct"] == 0.0
    assert saved_tx["fx_payment_mode"] == "arq_0tax"

    # 2) Ingreso semanal automático + catch-up idempotente con treasury.recurring_sync
    rec_res = json.loads(
        bridge.dispatch(
            "treasury.config",
            json.dumps(
                {
                    "recurring_items": [
                        {
                            "id": "rec-semanal-1",
                            "kind": "income",
                            "title": "Cobro Freelance Semanal",
                            "amount_cents": 12000000,
                            "category": "general",
                            "account_id": "Banco",
                            "schedule_type": "weekly",
                            "weekday": 4,
                            "auto_apply": True,
                            "start_date": "2026-11-06",
                        }
                    ]
                }
            ),
        )
    )
    assert rec_res["ok"] is True

    sync_1 = json.loads(bridge.dispatch("treasury.recurring_sync", json.dumps({"today": "2026-11-15"})))
    assert sync_1["ok"] is True
    assert sync_1["data"]["created_count"] == 2
    dates_created = sorted(t["date"] for t in sync_1["data"]["transactions"])
    assert dates_created == ["2026-11-06", "2026-11-13"]

    sync_2 = json.loads(bridge.dispatch("treasury.recurring_sync", json.dumps({"today": "2026-11-15"})))
    assert sync_2["ok"] is True
    assert sync_2["data"]["created_count"] == 0

    # 3) Impuestos y servicios: categoría 'luz', calculadora impositiva, incluir en fijos y 'Dar por terminado'
    obl_res = json.loads(
        bridge.dispatch(
            "treasury.obligation.save",
            json.dumps(
                {
                    "id": "obl-luz-test",
                    "name": "Luz Edenor",
                    "category": "luz",
                    "base_amount_cents": 100000,
                    "apply_taxes": True,
                    "tax_lines": [{"name": "IVA", "rate_pct": 21.0}, {"name": "IIBB", "rate_pct": 3.5}],
                    "amount_cents": 124500,
                    "account_id": "Banco",
                    "due_day": 10,
                    "status": "pending",
                    "include_in_fixed": True,
                    "terminated_after_ym": "2026-11",
                }
            ),
        )
    )
    assert obl_res["ok"] is True
    obl = next(
        o
        for o in obl_res["data"]["command_state"]["treasury"]["obligations"]
        if o["id"] == "obl-luz-test"
    )
    assert obl["category"] == "luz"
    assert obl["base_amount_cents"] == 100000
    assert obl["apply_taxes"] is True
    assert obl["tax_pct"] == 24.5
    assert len(obl["tax_lines"]) == 2
    assert obl["include_in_fixed"] is True
    assert obl["terminated_after_ym"] == "2026-11"

    # 4) Árbol de Objetivos: orientación horizontal / vertical
    camp_id = storage.load_command_state()["campaigns"]["items"][0]["id"]
    ori_res = json.loads(
        bridge.dispatch(
            "campaign.action",
            json.dumps({"op": "set_theme", "id": camp_id, "tree_orientation": "horizontal"}),
        )
    )
    assert ori_res["ok"] is True
    assert ori_res["data"]["campaign"]["tree_orientation"] == "horizontal"

    bad_ori = json.loads(
        bridge.dispatch(
            "campaign.action",
            json.dumps({"op": "set_theme", "id": camp_id, "tree_orientation": "circular"}),
        )
    )
    assert bad_ori["ok"] is False
    assert bad_ori["error"]["code"] == "INVALID_TREE_ORIENTATION"

    validate_command_state(storage.load_command_state())


def test_v11_tutorial_skip_once_and_obligation_arq_outflow(tmp_path: Path) -> None:
    storage = _make_storage(tmp_path)
    bridge = AegisBridge(storage=storage)

    boot = json.loads(bridge.bootstrap())
    assert boot["ok"] is True
    assert boot["data"]["config"]["ui_prefs"]["tutorial_completed"] is False

    upd_tut = json.loads(
        bridge.dispatch(
            "settings.update",
            json.dumps({"ui_prefs": {"tutorial_completed": True}}),
        )
    )
    assert upd_tut["ok"] is True
    assert upd_tut["data"]["config"]["ui_prefs"]["tutorial_completed"] is True

    # 1) Regla fija semanal + Omitir esta vez ('treasury.recurring.skip_once')
    rec_cfg = json.loads(
        bridge.dispatch(
            "treasury.config",
            json.dumps(
                {
                    "recurring_items": [
                        {
                            "id": "rec-weekly-skip",
                            "title": "Pago Semanal",
                            "kind": "income",
                            "amount_cents": 250000,
                            "schedule_type": "weekly",
                            "start_date": "2026-11-01",
                            "last_applied_date": "2026-11-01",
                            "auto_apply": True,
                            "account_id": "Banco",
                            "category": "general",
                        }
                    ]
                }
            ),
        )
    )
    assert rec_cfg["ok"] is True

    skip_res = json.loads(
        bridge.dispatch(
            "treasury.recurring.skip_once",
            json.dumps({"id": "rec-weekly-skip", "date": "2026-11-08", "skip": True}),
        )
    )
    assert skip_res["ok"] is True
    assert "2026-11-08" in skip_res["data"]["recurring_item"]["skipped_dates"]

    # Al sincronizar exactamente el día omitido no crea movimiento, pero sí el 2026-11-15 siguiente
    sync_skipped = json.loads(
        bridge.dispatch("treasury.recurring_sync", json.dumps({"today": "2026-11-08"}))
    )
    assert sync_skipped["ok"] is True
    assert sync_skipped["data"]["created_count"] == 0

    sync_next = json.loads(
        bridge.dispatch("treasury.recurring_sync", json.dumps({"today": "2026-11-15"}))
    )
    assert sync_next["ok"] is True
    assert sync_next["data"]["created_count"] == 1
    txs_after_sync = [
        t
        for t in sync_next["data"]["command_state"]["treasury"]["transactions"]
        if not t.get("deleted_at") and t.get("recurring_id") == "rec-weekly-skip"
    ]
    assert len(txs_after_sync) == 1
    assert txs_after_sync[0]["date"] == "2026-11-15"

    # 2) Impuestos y Servicios con Arq 0% FX + egreso automático en el mes al marcar 'paid'
    obl_arq = json.loads(
        bridge.dispatch(
            "treasury.obligation.save",
            json.dumps(
                {
                    "id": "obl-gemini-arq",
                    "name": "Google Gemini (Arq)",
                    "category": "internet",
                    "amount_cents": 2400000,
                    "due_day": 12,
                    "account_id": "Arq",
                    "status": "pending",
                    "include_in_fixed": True,
                    "fx_usd_cents": 2000,
                    "fx_rate": 1200.0,
                    "fx_tax_pct": 0.0,
                    "fx_payment_mode": "arq_0pct",
                }
            ),
        )
    )
    assert obl_arq["ok"] is True
    saved_obl = next(
        o for o in obl_arq["data"]["command_state"]["treasury"]["obligations"] if o["id"] == "obl-gemini-arq"
    )
    assert saved_obl["fx_payment_mode"] == "arq_0pct"
    assert saved_obl["fx_usd_cents"] == 2000
    assert saved_obl.get("tx_id") is None

    paid_res = json.loads(
        bridge.dispatch("treasury.obligation.toggle", json.dumps({"id": "obl-gemini-arq", "status": "paid"}))
    )
    assert paid_res["ok"] is True
    paid_obl = next(
        o for o in paid_res["data"]["command_state"]["treasury"]["obligations"] if o["id"] == "obl-gemini-arq"
    )
    assert paid_obl["tx_id"]
    linked_tx = next(
        t
        for t in paid_res["data"]["command_state"]["treasury"]["transactions"]
        if t["id"] == paid_obl["tx_id"]
    )
    assert linked_tx["kind"] == "expense"
    assert linked_tx["amount_cents"] == 2400000
    assert linked_tx["obligation_id"] == "obl-gemini-arq"
    assert linked_tx["deleted_at"] is None

    unpaid_res = json.loads(
        bridge.dispatch("treasury.obligation.toggle", json.dumps({"id": "obl-gemini-arq", "status": "pending"}))
    )
    assert unpaid_res["ok"] is True
    unpaid_obl = next(
        o for o in unpaid_res["data"]["command_state"]["treasury"]["obligations"] if o["id"] == "obl-gemini-arq"
    )
    assert unpaid_obl.get("tx_id") is None
    void_tx = next(
        t
        for t in unpaid_res["data"]["command_state"]["treasury"]["transactions"]
        if t["id"] == linked_tx["id"]
    )
    assert void_tx["deleted_at"] is not None

    validate_command_state(storage.load_command_state())



