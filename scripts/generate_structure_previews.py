"""Genera miniaturas reales y nítidas (640x360) para el Onboarding en una sola ventana QtWebEngine:
- `director-{night,paper}.jpg`: Hub Solar 3D Universal (espacio profundo, órbitas degradadas, emblemas y lunas).
- `bento-{night,paper}.jpg`: Módulo Finanzas con estructura Bento Superior (barra flotante 3D sin sidebar duplicado).
- `standard-{night,paper}.jpg`: Módulo Finanzas con Sidebar Clásica (menú lateral sin barra superior duplicada).
"""

from __future__ import annotations

import json
import sys
import tempfile
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from PySide6.QtCore import QEventLoop, Qt, QTimer
from PySide6.QtGui import QImage
from PySide6.QtWidgets import QApplication

from core.bridge import CommandEngine, _normalize_ui_prefs
from core.paths import AppPaths
from core.schemas import new_uuid
from core.storage import LocalJsonBackend
from main import AegisMainWindow, configure_chromium_flags, setup_logger

OUT_DIR = ROOT / "ui" / "assets" / "previews"


def wait_ms(ms: int) -> None:
    loop = QEventLoop()
    QTimer.singleShot(ms, loop.quit)
    loop.exec()


def eval_js(win: AegisMainWindow, script: str, timeout_ms: int = 8000):
    box = {"done": False, "val": None}
    loop = QEventLoop()

    def _cb(res):
        box["val"] = res
        box["done"] = True
        loop.quit()

    wrapped = f"JSON.stringify((function(){{ return ({script}); }})())"
    win._view.page().runJavaScript(wrapped, _cb)
    QTimer.singleShot(timeout_ms, loop.quit)
    if not box["done"]:
        loop.exec()
    raw = box["val"]
    if isinstance(raw, str) and raw:
        try:
            return json.loads(raw)
        except Exception:
            return raw
    return raw


def seed_preview_workspace(storage: LocalJsonBackend) -> None:
    engine = CommandEngine(storage)
    state = storage.load_command_state()
    state["operator"]["name"] = "Alex"
    today = date.today()
    engine.treasury_config(
        state,
        {
            "opening_balance_cents": 42000000,
            "monthly_budget_cents": 50000000,
            "monthly_savings_goal_cents": 80000000,
            "sub_accounts": [
                {"id": "main", "name": "Banco Principal", "type": "bank", "currency": "ARS", "opening_cents": 42000000, "color": "#8B5CF6"},
                {"id": "mp", "name": "Billetera Digital", "type": "wallet", "currency": "ARS", "opening_cents": 18500000, "color": "#38BDF8"},
            ],
            "savings_goals": [
                {"id": new_uuid(), "title": "Fondo de Reserva", "target_cents": 96000000, "saved_cents": 24000000, "account_id": "main"}
            ],
        },
    )
    for kind, amt, desc, offset, acc_id in [
        ("income", 85000000, "Ingreso principal", 14, "main"),
        ("expense", 24000000, "Vivienda y servicios", 10, "main"),
        ("expense", 8200000, "Compras del mes", 3, "mp"),
    ]:
        d = (today - timedelta(days=min(offset, max(0, today.day - 1)))).isoformat()
        engine.treasury_save_tx(
            state,
            {"kind": kind, "amount_cents": amt, "concept": desc, "category": "general", "date": d, "account_id": acc_id},
        )
    storage.save_command_state(state)


def wait_until_shell_ready(win: AegisMainWindow) -> None:
    for _ in range(40):
        ready = eval_js(
            win,
            "(() => !document.querySelector('#boot-loading-overlay, .boot-loading-overlay') && !!document.querySelector('[data-director-hub]'))()",
        )
        if ready is True:
            return
        wait_ms(200)


def save_thumb(win: AegisMainWindow, dest: Path) -> None:
    pix = win.grab()
    img: QImage = pix.toImage()
    thumb = img.scaled(640, 360, Qt.AspectRatioMode.IgnoreAspectRatio, Qt.TransformationMode.SmoothTransformation)
    dest.parent.mkdir(parents=True, exist_ok=True)
    if not thumb.save(str(dest), "JPG", 88):
        raise RuntimeError(f"No se pudo guardar {dest}")
    print(f"PREVIEW_OK {dest.relative_to(ROOT)} ({dest.stat().st_size} bytes)")


def main() -> None:
    configure_chromium_flags({"version": 1, "gpu_mode": "standard_stable"})
    QApplication.setAttribute(Qt.ApplicationAttribute.AA_ShareOpenGLContexts, True)
    app = QApplication(sys.argv)

    with tempfile.TemporaryDirectory(prefix="aegis_previews_v4_", ignore_cleanup_errors=True) as tmp:
        paths = AppPaths.create(Path(tmp))
        storage = LocalJsonBackend(paths, clean_seed=True)
        cfg = storage.load_config()
        cfg["theme"] = "theme-night"
        cfg["animations"] = "full"
        cfg["ui_prefs"] = _normalize_ui_prefs(
            {
                "start_view": "hub",
                "ui_layout": "bento",
                "tutorial_completed": True,
                "onboarding_completed": True,
                "hub_primary_module": "finance",
                "module_states": {"finance": True, "growth": True, "entertainment": True, "wiki": True, "strata": True},
            },
            base=cfg.get("ui_prefs"),
        )
        storage.save_config(cfg)
        seed_preview_workspace(storage)

        logger = setup_logger(paths.logs_dir)
        win = AegisMainWindow(storage=storage, logger=logger, echo_js_console=False)
        win.resize(1366, 768)
        win.show()
        win.raise_()
        win.activateWindow()
        wait_until_shell_ready(win)
        wait_ms(1900)

        # 1. Hub Solar 3D (Night & Paper)
        save_thumb(win, OUT_DIR / "director-night.jpg")

        eval_js(
            win,
            """(() => {
              document.body.className = document.body.className.replace(/theme-[a-z0-9-]+/g, '').trim() + ' theme-paper';
              document.documentElement.dataset.theme = 'theme-paper';
              const b = document.querySelector('[data-ui-layout="dock"]');
              if (b) b.click();
              return true;
            })()""",
        )
        wait_ms(1600)
        save_thumb(win, OUT_DIR / "director-paper.jpg")

        # 2. Entrar a Finanzas para capturar estructuras in-module (Bento Superior vs Sidebar Clásica) en Night y Paper
        eval_js(win, "document.querySelector('[data-director-planet=\"finance\"]').click()")
        wait_ms(400)
        eval_js(win, "document.querySelector('[data-director-enter-btn=\"finance\"]').click()")
        wait_ms(3400)

        # Bento Paper
        eval_js(win, "document.querySelector('[data-ui-layout=\"bento\"]')?.click()")
        wait_ms(1400)
        save_thumb(win, OUT_DIR / "bento-paper.jpg")

        # Standard Paper
        eval_js(win, "document.querySelector('[data-ui-layout=\"standard\"]')?.click()")
        wait_ms(1100)
        save_thumb(win, OUT_DIR / "standard-paper.jpg")

        # Switch back to Night
        eval_js(
            win,
            """(() => {
              document.body.className = document.body.className.replace(/theme-[a-z0-9-]+/g, '').trim() + ' theme-night';
              document.documentElement.dataset.theme = 'theme-night';
              document.querySelector('[data-ui-layout="standard"]')?.click();
              return true;
            })()""",
        )
        wait_ms(1100)
        save_thumb(win, OUT_DIR / "standard-night.jpg")

        eval_js(win, "document.querySelector('[data-ui-layout=\"bento\"]')?.click()")
        wait_ms(1100)
        save_thumb(win, OUT_DIR / "bento-night.jpg")

        win.close()

    print("ALL_WAVE4_PREVIEWS_GENERATED")
    app.quit()


if __name__ == "__main__":
    main()
