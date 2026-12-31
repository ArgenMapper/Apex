"""Tests de los 4 pilares: Layout/Modales vNext, Confirmación 7d + Mini-Calendario, PNG Clipboard/Wrapped y Lista de Compras + IPC Personal."""

from __future__ import annotations

import base64
import json
import re
import sys
from pathlib import Path

from PySide6.QtCore import QBuffer, QIODevice
from PySide6.QtGui import QColor, QImage
from PySide6.QtWidgets import QApplication

from core.bridge import AegisBridge
from core.calendar_math import resolve_obligation_due_date_for_ym
from core.paths import AppPaths
from core.storage import LocalJsonBackend

ROOT = Path(__file__).resolve().parent.parent


def _make_sample_png_data_url(w: int = 32, h: int = 24) -> str:
    img = QImage(w, h, QImage.Format.Format_RGBA8888)
    img.fill(QColor("#7C5CFF"))
    buf = QBuffer()
    buf.open(QIODevice.OpenModeFlag.WriteOnly)
    img.save(buf, "PNG")
    raw = bytes(buf.data())
    return "data:image/png;base64," + base64.b64encode(raw).decode("ascii")


def test_layout_standards_uniform_cards_and_progressive_disclosure() -> None:
    vnext_css = (ROOT / "ui" / "vnext.css").read_text(encoding="utf-8")
    vnext_no_comments = re.sub(r"/\*.*?\*/", "", vnext_css, flags=re.S).lower()
    assert "backdrop-filter: blur" not in vnext_no_comments
    assert ".modal-dialog.modal-panel > .modal-header" in vnext_css
    assert ".modal-dialog.modal-panel > .modal-footer" in vnext_css
    assert ".stock-control-zone" in vnext_css
    assert ".apex-advanced-accordion" in vnext_css
    assert ".apex-minical-grid" in vnext_css

    stock_js = (ROOT / "ui" / "js" / "modules" / "finances" / "stock.js").read_text(encoding="utf-8")
    # Eliminada la fila redundante de 5 botones debajo del slider
    assert "stock-quick-marks" not in stock_js
    assert "stock-control-zone" in stock_js
    assert "data-stock-advanced-accordion" in stock_js
    assert "data-stock-open-shopping-list" in stock_js
    assert "data-shop-copy-whatsapp" in stock_js

    treasury_js = (ROOT / "ui" / "js" / "modules" / "treasury.js").read_text(encoding="utf-8")
    assert "data-obl-advanced-accordion" in treasury_js
    assert "buildPersonalIpcChartCard" in treasury_js
    assert "buildPendingConfirmationStrip" in treasury_js


def test_7day_confirmation_reschedule_month_only_vs_permanent(tmp_path: Path) -> None:
    _app = QApplication.instance() or QApplication(sys.argv)
    paths = AppPaths.create(override=tmp_path / "apex_resched", skip_legacy_migration=True)
    storage = LocalJsonBackend(paths, clean_seed=True)
    storage.initialize()
    bridge = AegisBridge(storage)

    # Crear obligación con día habitual 10
    r_ob = json.loads(
        bridge.dispatch(
            "treasury.obligation.save",
            json.dumps(
                {
                    "name": "Internet Fibra",
                    "category": "servicios",
                    "amount_cents": 3500000,
                    "due_day": 10,
                    "status": "pending",
                }
            ),
        )
    )
    assert r_ob["ok"] is True
    ob = r_ob["data"]["obligation"]
    ob_id = ob["id"]

    # 1. Reprogramar SOLO ESTE MES (2026-12 -> 2026-12-18) sin tocar 2027-01
    r_mv = json.loads(
        bridge.dispatch(
            "treasury.recurring.reschedule",
            json.dumps(
                {
                    "id": ob_id,
                    "item_type": "obligation",
                    "ym": "2026-12",
                    "new_date": "2026-12-18",
                    "scope": "month_only",
                }
            ),
        )
    )
    assert r_mv["ok"] is True
    updated_ob = r_mv["data"]["item"]
    assert updated_ob["due_day"] == 10
    assert resolve_obligation_due_date_for_ym(updated_ob, "2026-12") == "2026-12-18"
    assert resolve_obligation_due_date_for_ym(updated_ob, "2027-01") == "2027-01-10"

    # 2. Confirmar con monto real ajustado ($38.500) -> registra movimiento y marca pagada
    r_cf = json.loads(
        bridge.dispatch(
            "treasury.recurring.confirm",
            json.dumps(
                {
                    "id": ob_id,
                    "item_type": "obligation",
                    "date": "2026-12-18",
                    "amount_cents": 3850000,
                }
            ),
        )
    )
    assert r_cf["ok"] is True
    assert r_cf["data"]["item"]["status"] == "paid"
    assert r_cf["data"]["item"]["paid_ym"] == "2026-12"
    assert r_cf["data"]["transaction"]["amount_cents"] == 3850000

    # 3. Reprogramar de forma permanente al día 15 y probar skip_once en obligación
    r_perm = json.loads(
        bridge.dispatch(
            "treasury.recurring.reschedule",
            json.dumps(
                {
                    "id": ob_id,
                    "item_type": "obligation",
                    "ym": "2027-01",
                    "new_date": "2027-01-15",
                    "scope": "permanent",
                }
            ),
        )
    )
    assert r_perm["ok"] is True
    assert r_perm["data"]["item"]["due_day"] == 15

    r_skip = json.loads(
        bridge.dispatch(
            "treasury.recurring.skip_once",
            json.dumps({"id": ob_id, "item_type": "obligation", "date": "2027-02-15", "skip": True}),
        )
    )
    assert r_skip["ok"] is True
    assert "2027-02" in r_skip["data"]["obligation"]["skipped_months"]


def test_copy_image_to_clipboard_png_offline(tmp_path: Path) -> None:
    app = QApplication.instance() or QApplication(sys.argv)
    paths = AppPaths.create(override=tmp_path / "apex_img_cb", skip_legacy_migration=True)
    storage = LocalJsonBackend(paths, clean_seed=True)
    storage.initialize()
    bridge = AegisBridge(storage)

    # Rechaza data URLs que no sean PNG válidos
    bad = json.loads(bridge.copy_image_to_clipboard("data:text/plain;base64,SG9sYQ=="))
    assert bad["ok"] is False

    # Acepta PNG válido 2x y lo copia a QApplication.clipboard()
    data_url = _make_sample_png_data_url(48, 32)
    res = json.loads(bridge.copy_image_to_clipboard(data_url))
    assert res["ok"] is True
    assert res["data"]["copied"] is True
    assert res["data"]["width"] == 48
    assert res["data"]["height"] == 32
    cb_img = app.clipboard().image()
    assert not cb_img.isNull()
    assert cb_img.width() == 48


def test_shopping_list_atomic_checkout_and_price_history(tmp_path: Path) -> None:
    _app = QApplication.instance() or QApplication(sys.argv)
    paths = AppPaths.create(override=tmp_path / "apex_shop", skip_legacy_migration=True)
    storage = LocalJsonBackend(paths, clean_seed=True)
    storage.initialize()
    bridge = AegisBridge(storage)

    # 1. Crear consumible con stock bajo
    r_item = json.loads(
        bridge.dispatch(
            "treasury.stock.save",
            json.dumps(
                {
                    "name": "Café Molido",
                    "kind": "consumable",
                    "category": "Bebidas / Infusiones",
                    "mode": "percent",
                    "remaining_pct": 15,
                    "min_threshold": 20,
                    "total_cost": 8000,
                }
            ),
        )
    )
    assert r_item["ok"] is True
    iid = r_item["data"]["item"]["id"]

    # 2. Guardar ítem manual en Lista de Compras
    r_man = json.loads(
        bridge.dispatch(
            "treasury.stock.shopping_manual.save",
            json.dumps({"items": [{"id": "m-pan", "name": "Pan lactal", "qty": 1, "est_price": 3200, "checked": True}]}),
        )
    )
    assert r_man["ok"] is True
    assert len(r_man["data"]["shopping_manual_items"]) == 1

    # 3. Confirmar compra atómica (Mes 1: Café $9.200 + Pan $3.200 = $12.400)
    r_buy1 = json.loads(
        bridge.dispatch(
            "treasury.stock.confirm_shopping",
            json.dumps(
                {
                    "date": "2026-11-10",
                    "register_expense": True,
                    "stock_items": [{"id": iid, "restock_action": "refill", "cost": 9200}],
                    "manual_items": [{"id": "m-pan", "name": "Pan lactal", "cost": 3200}],
                }
            ),
        )
    )
    assert r_buy1["ok"] is True
    assert r_buy1["data"]["total_paid"] == 12400.0
    assert r_buy1["data"]["linked_tx"]["amount_cents"] == 1240000
    assert r_buy1["data"]["restocked_items"][0]["remaining_pct"] == 100.0
    assert len(r_buy1["data"]["restocked_items"][0]["price_history"]) == 1
    assert r_buy1["data"]["restocked_items"][0]["price_history"][0]["unit_price"] == 9200.0

    # 4. Segunda compra en Mes 2 ($10.120 = +10% real) -> acumula 2 puntos en price_history para IPC Personal Real
    r_buy2 = json.loads(
        bridge.dispatch(
            "treasury.stock.confirm_shopping",
            json.dumps(
                {
                    "date": "2026-12-10",
                    "register_expense": True,
                    "stock_items": [{"id": iid, "restock_action": "refill", "cost": 10120}],
                    "manual_items": [],
                }
            ),
        )
    )
    assert r_buy2["ok"] is True
    ph = r_buy2["data"]["restocked_items"][0]["price_history"]
    assert len(ph) == 2
    assert ph[1]["date"] == "2026-12-10"
    assert ph[1]["unit_price"] == 10120.0
    # Ítem manual comprado fue limpiado de la lista pendiente
    st = storage.load_command_state()
    assert st["treasury"]["stock_inventory"]["shopping_manual_items"] == []
