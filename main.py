"""AEGIS // TERMINAL v1.0 — Punto de entrada Desktop (PySide6 + QtWebEngine + QWebChannel)."""

from __future__ import annotations

import argparse
import json
import os
import shutil
import sys
import tempfile
import threading
import time
from pathlib import Path
from typing import Any

# Garantizar streams válidos bajo pythonw.exe (ejecución GUI sin consola en Windows)
if sys.stdout is None:
    sys.stdout = open(os.devnull, "w", encoding="utf-8")
if sys.stderr is None:
    sys.stderr = open(os.devnull, "w", encoding="utf-8")

_APP_ROOT = Path(__file__).resolve().parent
if str(_APP_ROOT) not in sys.path:
    sys.path.insert(0, str(_APP_ROOT))

# Desactivar inspección remota de Chromium salvo modo explícito AEGIS_DEBUG=1
if os.environ.get("AEGIS_DEBUG") != "1":
    os.environ.pop("QTWEBENGINE_REMOTE_DEBUGGING", None)

from PySide6.QtCore import QByteArray, QEvent, QEventLoop, QFile, QIODevice, QLockFile, QProcess, QRect, QTimer, Qt, QUrl
from PySide6.QtGui import (
    QAction,
    QColor,
    QCloseEvent,
    QGuiApplication,
    QIcon,
    QKeySequence,
    QPalette,
    QPainter,
    QPaintEvent,
    QResizeEvent,
    QShortcut,
    QShowEvent,
    QWindowStateChangeEvent,
)
from PySide6.QtNetwork import QLocalServer, QLocalSocket
from PySide6.QtWebChannel import QWebChannel
from PySide6.QtWebEngineCore import (
    QWebEngineDownloadRequest,
    QWebEnginePage,
    QWebEngineProfile,
    QWebEngineSettings,
)
from PySide6.QtWebEngineWidgets import QWebEngineView
from PySide6.QtWidgets import (
    QApplication,
    QMainWindow,
    QMenu,
    QStackedWidget,
    QSystemTrayIcon,
    QVBoxLayout,
    QWidget,
)

from core.bridge import AegisBridge
from core.display_prefs import build_chromium_flags, load_display_prefs, save_display_prefs
from core.features import configure_features
from core.icon_gen import APP_USER_MODEL_ID, ensure_app_icon, set_windows_app_user_model_id
from core.licensing import FreeLicenseProvider, LicenseProvider
from core.logger import setup_logger
from core.paths import UI_DIR, AppPaths
from core.quick_capture import QuickCaptureOverlay
from core.security import LocalOnlyUrlInterceptor, LockedWebEnginePage
from core.storage import LocalJsonBackend
from core.win_integration import (
    HOTKEY_ID_QUICK_CAPTURE,
    WinGlobalHotkeyManager,
    normalize_desktop_prefs,
)

IPC_SERVER_NAME = "aegis_terminal_single_instance_v1"
STRATA_OPEN_EXTENSIONS = {".strata", ".json", ".docx", ".doc", ".rtf", ".md", ".txt"}


def _resolve_startup_file(file_path: str | Path | None) -> str | None:
    """Valida y resuelve una ruta de archivo .strata/documento pasada al iniciar AEGIS."""
    if not file_path:
        return None
    raw = str(file_path).strip().strip('"')
    if not raw:
        return None
    try:
        cand = Path(raw).expanduser().resolve()
    except Exception:
        return None
    if not cand.is_file():
        return None
    if cand.suffix.lower() not in STRATA_OPEN_EXTENSIONS:
        return None
    return str(cand)


def register_strata_file_association(icon_path: Path | None = None) -> bool:
    """Registra la asociación .strata (Strata.Project) para el usuario actual en Windows."""
    if sys.platform != "win32":
        return False
    try:
        import ctypes
        import winreg

        if getattr(sys, "frozen", False):
            open_cmd = f'"{Path(sys.executable).resolve()}" "%1"'
        else:
            primary_exe = (
                Path(os.environ.get("LOCALAPPDATA", ""))
                / "Programs"
                / "Apex"
                / "AEGIS_Terminal.exe"
            )
            installed_exe = (
                Path(os.environ.get("LOCALAPPDATA", ""))
                / "Programs"
                / "AEGIS_Terminal"
                / "AEGIS_Terminal.exe"
            )
            dist_exe = _APP_ROOT / "dist" / "AEGIS_Terminal" / "AEGIS_Terminal.exe"
            if primary_exe.is_file():
                open_cmd = f'"{primary_exe.resolve()}" "%1"'
            elif installed_exe.is_file():
                open_cmd = f'"{installed_exe.resolve()}" "%1"'
            elif dist_exe.is_file():
                open_cmd = f'"{dist_exe.resolve()}" "%1"'
            else:
                open_cmd = f'"{Path(sys.executable).resolve()}" "{Path(__file__).resolve()}" "%1"'

        with winreg.CreateKey(winreg.HKEY_CURRENT_USER, r"Software\Classes\.strata") as k:
            winreg.SetValueEx(k, "", 0, winreg.REG_SZ, "Strata.Project")
            winreg.SetValueEx(k, "Content Type", 0, winreg.REG_SZ, "application/x-strata-project")
        with winreg.CreateKey(winreg.HKEY_CURRENT_USER, r"Software\Classes\.strata\OpenWithProgids") as k:
            winreg.SetValueEx(k, "Strata.Project", 0, winreg.REG_SZ, "")
        with winreg.CreateKey(winreg.HKEY_CURRENT_USER, r"Software\Classes\Strata.Project") as k:
            winreg.SetValueEx(k, "", 0, winreg.REG_SZ, "Proyecto de AEGIS Strata")
        if icon_path is not None and Path(icon_path).is_file():
            with winreg.CreateKey(winreg.HKEY_CURRENT_USER, r"Software\Classes\Strata.Project\DefaultIcon") as k:
                winreg.SetValueEx(k, "", 0, winreg.REG_SZ, f'"{Path(icon_path).resolve()}",0')
        with winreg.CreateKey(winreg.HKEY_CURRENT_USER, r"Software\Classes\Strata.Project\shell\open\command") as k:
            winreg.SetValueEx(k, "", 0, winreg.REG_SZ, open_cmd)
        with winreg.CreateKey(
            winreg.HKEY_CURRENT_USER, r"Software\Classes\Applications\AEGIS_Terminal.exe\shell\open\command"
        ) as k:
            winreg.SetValueEx(k, "", 0, winreg.REG_SZ, open_cmd)

        try:
            ctypes.windll.shell32.SHChangeNotify(0x08000000, 0x0000, None, None)
        except Exception:
            pass
        return True
    except Exception:
        return False

THEME_CANVAS_COLORS: dict[str, str] = {
    "theme-obsidian": "#0C0C0E",
    "theme-dusk": "#14161D",
    "theme-daylight": "#C6BEB0",
    "theme-sepia": "#CBBC9F",
    "theme-victorian": "#1A1412",
    "theme-synthwave": "#120B1F",
    "theme-linen": "#111215",
    "theme-aurora": "#0F060A",
    "theme-frosted": "#090D16",
    "theme-midnight-cyan": "#07131E",
    "theme-slate-hybrid": "#7D97B6",
    "theme-slate-hybrid-dark": "#152030",
    "theme-arctic-frost": "#B4C8DE",
    "theme-obsidian-gold": "#121212",
    "theme-sand-mauve": "#C9BDB2",
    "theme-mint-sage": "#BACFC2",
    "theme-noir-violet": "#0D0A14",
    "theme-forest-dark": "#091611",
    "theme-toolnova": "#050811",
    "theme-nexora": "#070B14",
    "theme-sao-aincrad": "#0B1320",
}


def configure_chromium_flags(display_prefs: dict[str, Any] | None = None) -> str:
    """Configura flags anti-oclusión y estabilidad de composición según display_prefs.json."""
    prefs = load_display_prefs() if display_prefs is None else display_prefs
    raw = os.environ.get("QTWEBENGINE_CHROMIUM_FLAGS", "").strip()
    result = build_chromium_flags(existing_raw=raw, display_prefs=prefs)
    os.environ["QTWEBENGINE_CHROMIUM_FLAGS"] = result
    return result


def ensure_local_qwebchannel_js(ui_dir: Path) -> None:
    """Extrae qwebchannel.js oficial de Qt en ui/js/ para cumplir CSP script-src 'self'."""
    dest = ui_dir / "js" / "qwebchannel.js"
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.exists() and dest.stat().st_size > 1000:
        return
    qfile = QFile(":/qtwebchannel/qwebchannel.js")
    if qfile.open(QIODevice.OpenModeFlag.ReadOnly):
        data = bytes(qfile.readAll())
        qfile.close()
        dest.write_bytes(data)


def _win32_force_show_and_focus(hwnd: int, maximized: bool = False) -> None:
    """Garantiza ventana visible y en primer plano en Windows incluso bajo STARTUPINFO heredado."""
    if sys.platform != "win32" or not hwnd:
        return
    try:
        import ctypes
        from ctypes import wintypes

        user32 = ctypes.windll.user32
        user32.IsIconic.argtypes = [wintypes.HWND]
        user32.IsIconic.restype = wintypes.BOOL
        user32.ShowWindow.argtypes = [wintypes.HWND, ctypes.c_int]
        user32.ShowWindow.restype = wintypes.BOOL
        user32.BringWindowToTop.argtypes = [wintypes.HWND]
        user32.BringWindowToTop.restype = wintypes.BOOL
        user32.SetForegroundWindow.argtypes = [wintypes.HWND]
        user32.SetForegroundWindow.restype = wintypes.BOOL

        sw_restore = 9
        sw_shownormal = 1
        sw_showmaximized = 3
        wh = wintypes.HWND(hwnd)
        if user32.IsIconic(wh):
            user32.ShowWindow(wh, sw_restore)
        elif maximized:
            user32.ShowWindow(wh, sw_showmaximized)
        user32.BringWindowToTop(wh)
        user32.SetForegroundWindow(wh)
    except Exception:
        return


def get_win32_desktop_name() -> str:
    """Obtiene el nombre del escritorio Win32 del hilo actual (p. ej. 'Default' vs sandboxes)."""
    if sys.platform != "win32":
        return "default"
    try:
        import ctypes

        u32 = ctypes.windll.user32
        k32 = ctypes.windll.kernel32
        hdesk = u32.GetThreadDesktop(k32.GetCurrentThreadId())
        if not hdesk:
            return "default"
        buf = ctypes.create_unicode_buffer(256)
        uoi_name = 2
        if u32.GetUserObjectInformationW(hdesk, uoi_name, buf, ctypes.sizeof(buf), None):
            return buf.value.strip() or "default"
    except Exception:
        return "default"
    return "default"


def handle_ipc_activation_payload(raw_payload: bytes, server_desktop: str) -> str:
    """Decide si enfocar la ventana actual ('FOCUS') o ceder el lock a otro escritorio ('YIELD')."""
    text = raw_payload.decode("utf-8", errors="ignore").strip()
    caller_desktop = ""
    if ":" in text:
        _, rest = text.split(":", 1)
        caller_desktop = rest.split("|FILE:", 1)[0].strip()
    if (
        caller_desktop
        and server_desktop
        and caller_desktop.lower() != server_desktop.lower()
    ):
        return "YIELD"
    return "FOCUS"


def parse_ipc_open_file(raw_payload: bytes) -> str | None:
    """Extrae la ruta de archivo enviada por IPC ('ACTIVATE:...|FILE:<ruta>')."""
    text = raw_payload.decode("utf-8", errors="ignore").strip()
    if "|FILE:" not in text:
        return None
    _, file_part = text.split("|FILE:", 1)
    cleaned = file_part.strip().strip('"')
    return cleaned or None


def notify_existing_instance(
    caller_desktop: str | None = None,
    server_name: str = IPC_SERVER_NAME,
    open_file_path: str | None = None,
) -> str:
    """Notifica a una instancia en ejecución; devuelve 'FOCUSED', 'YIELDING' o 'UNREACHABLE'."""
    if sys.platform == "win32":
        try:
            import ctypes
            from ctypes import wintypes

            user32 = ctypes.windll.user32
            user32.AllowSetForegroundWindow.argtypes = [wintypes.DWORD]
            user32.AllowSetForegroundWindow.restype = wintypes.BOOL
            user32.AllowSetForegroundWindow(wintypes.DWORD(0xFFFFFFFF))
        except Exception:
            user32 = None  # type: ignore[assignment]

    desk = caller_desktop if caller_desktop is not None else get_win32_desktop_name()
    sock = QLocalSocket()
    sock.connectToServer(server_name)
    if not sock.waitForConnected(500):
        return "UNREACHABLE"

    file_suffix = f"|FILE:{open_file_path}" if open_file_path else ""
    payload = f"ACTIVATE:{desk}{file_suffix}\n".encode("utf-8")
    sock.write(QByteArray(payload))
    sock.flush()
    sock.waitForBytesWritten(300)

    reply = ""
    if sock.waitForReadyRead(800):
        reply = bytes(sock.readAll()).decode("utf-8", errors="ignore").strip().upper()
    sock.disconnectFromServer()

    if "YIELDING" in reply:
        return "YIELDING"
    return "FOCUSED"


class AegisMainWindow(QMainWindow):
    """Ventana nativa Frameless con soporte High-DPI, Aero Snap y apagado atómico seguro."""

    def __init__(
        self,
        storage: LocalJsonBackend,
        logger: Any,
        *,
        echo_js_console: bool = False,
        fresh_test_mode: bool = False,
    ) -> None:
        super().__init__()
        self._storage = storage
        self._logger = logger
        self._echo_js_console = echo_js_console
        self._fresh_test_mode = bool(fresh_test_mode)
        self.js_errors: list[str] = []
        self._was_maximized_before_fullscreen: bool = False
        self._edge_resize_blocked: bool = False
        self._page_loaded: bool = False

        self.setWindowTitle("Apex · Beta 1 Core Ag-47")
        self.setWindowFlags(
            Qt.WindowType.Window
            | Qt.WindowType.FramelessWindowHint
            | Qt.WindowType.WindowSystemMenuHint
            | Qt.WindowType.WindowMinMaxButtonsHint
        )
        self.setMinimumSize(1024, 640)
        self.setContentsMargins(0, 0, 0, 0)
        self.setAttribute(Qt.WidgetAttribute.WA_StyledBackground, True)
        self.setAttribute(Qt.WidgetAttribute.WA_NoSystemBackground, False)
        cfg = self._storage.load_config()
        initial_theme = str(cfg.get("theme", "theme-obsidian"))
        initial_bg = THEME_CANVAS_COLORS.get(initial_theme, "#0C0C0E")
        self._current_theme_id: str = initial_theme
        self._canvas_bg: str = initial_bg
        self._strata_widget: Any = None
        self._strata_close_confirmed: bool = False
        self._restart_release_callback: Any = None
        self._desktop_prefs: dict[str, Any] = normalize_desktop_prefs(cfg.get("desktop_prefs"))
        self._tray_icon: QSystemTrayIcon | None = None
        self._quick_capture: QuickCaptureOverlay | None = None
        self._hotkey_mgr: WinGlobalHotkeyManager | None = None
        self._force_quit: bool = False
        self._tray_hint_shown: bool = False
        self.setStyleSheet(f"background-color: {initial_bg};")

        central = QWidget(self)
        central.setContentsMargins(0, 0, 0, 0)
        central.setStyleSheet(f"background-color: {initial_bg};")
        layout = QVBoxLayout(central)
        layout.setContentsMargins(0, 0, 0, 0)
        layout.setSpacing(0)
        self._stack = QStackedWidget(central)
        self._stack.setContentsMargins(0, 0, 0, 0)
        layout.addWidget(self._stack)
        self.setCentralWidget(central)

        # Perfil WebEngine con almacenamiento persistente aislado para localStorage/IndexedDB (sin caché HTTP ni cookies persistentes)
        base_dir = self._storage.paths.base_dir
        web_storage_dir = base_dir / "web_storage"
        web_storage_dir.mkdir(parents=True, exist_ok=True)
        self._profile = QWebEngineProfile(f"aegis_{base_dir.name}", self)
        self._profile.setPersistentStoragePath(str(web_storage_dir))
        self._profile.setCachePath(str(web_storage_dir / "cache"))
        self._profile.setHttpCacheType(QWebEngineProfile.HttpCacheType.NoCache)
        self._profile.setPersistentCookiesPolicy(
            QWebEngineProfile.PersistentCookiesPolicy.NoPersistentCookies
        )
        root_dir = base_dir.parent.parent if base_dir.parent.name in {"accounts", "cloud_profiles"} else base_dir
        self._interceptor = LocalOnlyUrlInterceptor(
            UI_DIR,
            self._profile,
            extra_allowed_dirs=[
                self._storage.paths.media_dir,
                self._storage.paths.posters_dir,
                root_dir / "data" / "media",
                root_dir / "posters",
                root_dir / "accounts",
                root_dir / "cloud_profiles",
            ],
        )
        self._profile.setUrlRequestInterceptor(self._interceptor)
        self._profile.downloadRequested.connect(self._on_download_requested)

        # Página endurecida
        self._page = _DiagnosticLockedPage(
            self._profile,
            UI_DIR,
            logger=self._logger,
            echo_console=self._echo_js_console,
            error_sink=self.js_errors,
            parent=self,
        )
        self._page.setBackgroundColor(QColor(initial_bg))
        self._harden_web_settings(self._page.settings())

        # Canal único JS <-> Python
        self._channel = QWebChannel(self._page)
        self._bridge = AegisBridge(
            storage=self._storage,
            window=self,
            logger=self._logger,
            parent=self,
            fresh_test_mode=self._fresh_test_mode,
        )
        self._channel.registerObject("bridge", self._bridge)
        self._page.setWebChannel(self._channel)

        # Vista WebEngine con fondo sincronizado sin parpadeos al restaurar/minimizar
        self._view = QWebEngineView(self._stack)
        self._view.setContentsMargins(0, 0, 0, 0)
        self._view.setAutoFillBackground(True)
        self._view.setStyleSheet(f"background-color: {initial_bg}; border: none;")
        self._view.setContextMenuPolicy(Qt.ContextMenuPolicy.NoContextMenu)
        self._view.setPage(self._page)
        self._view.loadFinished.connect(self._on_view_load_finished)
        if hasattr(self._page, "renderProcessTerminated"):
            self._page.renderProcessTerminated.connect(self._on_render_process_terminated)
        self._motion_vis_timer = QTimer(self)
        self._motion_vis_timer.setSingleShot(True)
        self._motion_vis_timer.timeout.connect(self._flush_motion_visibility)
        self._motion_vis_pending_hidden: bool | None = None
        self._stack.addWidget(self._view)

        self.setAttribute(Qt.WidgetAttribute.WA_NoSystemBackground, True)
        self.setAutoFillBackground(False)
        self._stack.setAutoFillBackground(True)
        central.setAutoFillBackground(True)

        self.apply_theme_background(initial_theme)
        self._restore_window_geometry()
        self._sync_window_state_constraints()

        self._fullscreen_shortcut = QShortcut(QKeySequence("F11"), self)
        self._fullscreen_shortcut.setContext(Qt.ShortcutContext.ApplicationShortcut)
        self._fullscreen_shortcut.activated.connect(self.toggle_fullscreen)

        self._strata_shortcuts: list[QShortcut] = []
        for seq in ("Ctrl+Tab", "Ctrl+Shift+Tab", "Alt+`", "Ctrl+Alt+Tab", "Ctrl+Alt+S"):
            sc = QShortcut(QKeySequence(seq), self)
            sc.setContext(Qt.ShortcutContext.ApplicationShortcut)
            sc.activated.connect(self.quick_toggle_strata)
            self._strata_shortcuts.append(sc)

        self._last_toggle_ts: float = 0.0
        self._ctrl_alt_chord_armed: bool = False
        qapp = QApplication.instance()
        if qapp is not None:
            qapp.installEventFilter(self)

        index_path = (UI_DIR / "index.html").resolve()
        self._view.load(QUrl.fromLocalFile(str(index_path)))

    def apply_theme_background(self, theme_id: str) -> str:
        """Actualiza el fondo nativo de la ventana, centralWidget, WebEngineView y página al canvas del tema."""
        clean_id = str(theme_id or "").strip() or "theme-obsidian"
        bg = THEME_CANVAS_COLORS.get(clean_id, "#0C0C0E")
        fp = (clean_id, bg)
        if getattr(self, "_applied_native_theme_fp", None) == fp:
            return bg
        self._applied_native_theme_fp = fp
        self._current_theme_id = clean_id
        self._canvas_bg = bg
        qbg = QColor(bg)
        pal = self.palette()
        pal.setColor(QPalette.ColorRole.Window, qbg)
        pal.setColor(QPalette.ColorRole.Base, qbg)
        self.setPalette(pal)
        self.setStyleSheet(f"background-color: {bg};")
        central = self.centralWidget()
        if central is not None:
            central.setPalette(pal)
            central.setStyleSheet(f"background-color: {bg};")
        if hasattr(self, "_stack") and self._stack is not None:
            self._stack.setPalette(pal)
        if hasattr(self, "_page") and self._page is not None:
            self._page.setBackgroundColor(qbg)
        if hasattr(self, "_view") and self._view is not None:
            self._view.setPalette(pal)
            self._view.setStyleSheet(f"background-color: {bg}; border: none;")
        if getattr(self, "_strata_widget", None) is not None:
            is_light = self._current_theme_id in (
                "theme-paper",
                "theme-daylight",
                "theme-sepia",
                "theme-linen",
                "theme-slate-hybrid",
                "theme-arctic-frost",
                "theme-sand-mauve",
                "theme-mint-sage",
            )
            self._last_strata_theme_fp = (self._current_theme_id, bg, is_light)
            self._strata_widget.apply_theme(bg, is_light=is_light, theme_id=self._current_theme_id)
        if getattr(self, "_quick_capture", None) is not None:
            try:
                self._quick_capture.apply_theme(self._current_theme_id)
            except Exception:
                pass
        return bg

    def restore_web_focus(self) -> None:
        """Devuelve el foco nativo y del documento tras login/cierre de modales para mantener atajos globales."""
        target = self._view
        if self._strata_widget is not None and self._stack.currentWidget() is self._strata_widget:
            target = getattr(self._strata_widget, "webview", self._view)
        if target is not None:
            target.setFocus(Qt.FocusReason.ShortcutFocusReason)
            if target is self._view and getattr(self, "_page_loaded", False) and self._page is not None:
                self._page.runJavaScript(
                    "(function(){"
                    "  var ae = document.activeElement;"
                    "  if (!ae || ae === document.body || !ae.isConnected) {"
                    "    if (document.body) { document.body.tabIndex = -1; document.body.focus({preventScroll:true}); }"
                    "  }"
                    "})();"
                )

    def apply_strata_preferences(self, prefs: dict[str, Any] | None) -> None:
        """Sincroniza preferencias de Strata Studio configuradas desde Ajustes unificados de AEGIS."""
        if not isinstance(prefs, dict):
            return
        widget = getattr(self, "_strata_widget", None)
        if widget is not None:
            if hasattr(widget, "apply_host_prefs"):
                widget.apply_host_prefs(prefs)
            elif getattr(widget, "_loaded", False) and hasattr(widget, "webview"):
                widget.webview.page().runJavaScript(
                    f"if (window.__aegisApplyStrataPrefs) window.__aegisApplyStrataPrefs({json.dumps(prefs)});"
                )

    def sync_strata_cloud_session(self, *, fast_only: bool = False) -> dict[str, Any]:
        """Propaga la sesión autenticada actual de AEGIS (user, access_token, plan_tier) al WebView de Strata."""
        payload: dict[str, Any] = {"authenticated": False, "user": None, "access_token": "", "plan_tier": "free"}
        if hasattr(self, "_bridge") and hasattr(self._bridge, "_cloud"):
            try:
                payload = self._bridge._cloud.get_strata_session_payload(fast_only=fast_only)
            except Exception:
                pass
        widget = getattr(self, "_strata_widget", None)
        if widget is not None and hasattr(widget, "inject_cloud_session"):
            widget.inject_cloud_session(payload)
        return payload

    def _is_strata_installed(self) -> bool:
        app_root = Path(sys.executable).resolve().parent if getattr(sys, "frozen", False) else Path(__file__).resolve().parent
        repo_root = Path(__file__).resolve().parent
        if (app_root / "no_strata.flag").is_file():
            return False
        for base in (repo_root, app_root, app_root / "_internal"):
            if (base / "apps" / "strata" / "ui" / "index.html").is_file() or (base / "apps" / "strata" / "embed.py").is_file():
                return True
        return False

    def open_sub_app(
        self,
        app_id: str,
        activate_view: bool = True,
        initial_file: str | Path | None = None,
    ) -> dict[str, Any]:
        """Pre-carga o abre una sub-aplicación nativa embebida dentro del QStackedWidget de AEGIS."""
        clean = str(app_id or "").strip().lower()
        if clean != "strata":
            return {"ok": False, "error": f"Sub-aplicación no soportada: {clean}"}
        if not self._is_strata_installed():
            return {"ok": False, "not_installed": True, "error": "Strata Studio no está instalado en este equipo."}
        if self._strata_widget is None:
            try:
                from apps.strata.embed import StrataEmbeddedWidget
            except ModuleNotFoundError:
                return {"ok": False, "not_installed": True, "error": "Strata Studio no fue incluido en esta instalación."}

            self._strata_widget = StrataEmbeddedWidget(
                self,
                logger=self._logger,
                initial_theme_id=self._current_theme_id,
                initial_bg=self._canvas_bg,
                parent=self._stack,
                initial_file=initial_file,
            )
            self._strata_widget.back_to_hub_requested.connect(self.return_to_hub)
            if hasattr(self._strata_widget, "open_aegis_settings_requested"):
                self._strata_widget.open_aegis_settings_requested.connect(self.open_aegis_settings_from_sub_app)
            if hasattr(self._strata_widget, "switch_app_requested"):
                self._strata_widget.switch_app_requested.connect(self.switch_from_sub_app)
            self._stack.addWidget(self._strata_widget)
        elif initial_file:
            self._strata_widget.open_project_file(initial_file)
        was_loaded = bool(getattr(self._strata_widget, "_loaded", False))
        is_light = self._current_theme_id in (
            "theme-daylight",
            "theme-sepia",
            "theme-slate-hybrid",
            "theme-arctic-frost",
            "theme-sand-mauve",
            "theme-mint-sage",
        )
        theme_fp = (self._current_theme_id, self._canvas_bg, is_light)
        if getattr(self, "_last_strata_theme_fp", None) != theme_fp:
            self._last_strata_theme_fp = theme_fp
            self._strata_widget.apply_theme(self._canvas_bg, is_light=is_light, theme_id=self._current_theme_id)
        if not was_loaded:
            self.sync_strata_cloud_session(fast_only=True)
        if activate_view:
            qbg = QColor(self._canvas_bg)
            if getattr(self._strata_widget, "_page", None) is not None:
                self._strata_widget._page.setBackgroundColor(qbg)
            if hasattr(self, "_stack") and self._stack is not None:
                self._stack.setUpdatesEnabled(False)
            try:
                self._strata_widget.set_active(True)
                self._stack.setCurrentWidget(self._strata_widget)
                self._strata_widget.webview.setFocus()
                self._sync_js_sub_app_sessions()
            finally:
                if hasattr(self, "_stack") and self._stack is not None:
                    self._stack.setUpdatesEnabled(True)
                    self._stack.update()
            if not getattr(self, "_strata_prefs_applied_once", False):
                self._strata_prefs_applied_once = True
                try:
                    cfg = self._storage.load_config()
                    strata_p = dict(cfg.get("strata_prefs") or {})
                    ui_p = cfg.get("ui_prefs") or {}
                    if ui_p.get("language") in {"es", "en"}:
                        strata_p["language"] = ui_p["language"]
                    if ui_p.get("icon_style") in {"vivid", "translucent"}:
                        strata_p["icon_style"] = ui_p["icon_style"]
                    if strata_p:
                        self.apply_strata_preferences(strata_p)
                except Exception:
                    pass
        else:
            self._strata_widget.hide()
            self._strata_widget.set_active(False)
            self._sync_js_sub_app_sessions()
        return {"ok": True, "app": "strata", "loaded": was_loaded, "already_loaded": was_loaded}

    def open_strata_file(self, file_path: str | Path) -> dict[str, Any]:
        """Abre un archivo .strata o documento soportado directamente dentro de AEGIS Strata."""
        resolved = _resolve_startup_file(file_path)
        if not resolved:
            return {"ok": False, "error": f"Archivo no compatible o inexistente: {file_path}"}
        res = self.open_sub_app("strata", activate_view=True, initial_file=resolved)
        self.bring_to_front()
        return res

    def run_strata_tutorial(self, start_step: int = 0) -> dict[str, Any]:
        """Abre Strata Studio embebido y dispara su recorrido interactivo Spotlight."""
        res = self.open_sub_app("strata", activate_view=True)
        widget = getattr(self, "_strata_widget", None)
        if widget is None or not hasattr(widget, "webview"):
            return {"ok": False, "error": "Strata no está disponible."}
        step_idx = max(0, min(20, int(start_step or 0)))

        def _fire() -> None:
            w = getattr(self, "_strata_widget", None)
            if w is None or not hasattr(w, "webview"):
                return
            if getattr(w, "_loaded", False):
                w.webview.page().runJavaScript(
                    f"if (window.__aegisRunStrataTutorial) window.__aegisRunStrataTutorial({step_idx});"
                )
            else:
                QTimer.singleShot(140, _fire)

        QTimer.singleShot(80, _fire)
        return {**res, "tutorial_started": True, "step": step_idx}

    def get_sub_app_sessions(self) -> dict[str, Any]:
        """Devuelve el estado vivo de sub-aplicaciones ejecutándose en segundo plano dentro del shell."""
        widget = getattr(self, "_strata_widget", None)
        if widget is None:
            return {"strata": {"loaded": False, "active": False, "dirty": False, "file_name": "", "doc_title": ""}}
        if hasattr(widget, "get_session_info"):
            return {"strata": widget.get_session_info()}
        return {
            "strata": {
                "loaded": bool(getattr(widget, "_loaded", False)),
                "active": bool(getattr(widget, "_active", False)),
                "dirty": bool(getattr(widget, "_dirty", False)),
                "file_name": "",
                "doc_title": "Strata Studio",
            }
        }

    def _sync_js_sub_app_sessions(self) -> None:
        if getattr(self, "_page_loaded", False) and hasattr(self, "_page") and self._page is not None:
            payload_js = json.dumps(self.get_sub_app_sessions(), ensure_ascii=False)
            self._page.runJavaScript(
                f"if (window.__aegisSyncSubAppSessions) window.__aegisSyncSubAppSessions({payload_js});"
            )

    def _switch_back_from_sub_app(self, js_command: str) -> None:
        """Regresa al shell de AEGIS preparando la transición antes de mostrar la vista host sin cerrar Strata."""
        qbg = QColor(self._canvas_bg)
        if hasattr(self, "_page") and self._page is not None:
            self._page.setBackgroundColor(qbg)
        if hasattr(self, "_stack") and self._stack is not None:
            self._stack.setUpdatesEnabled(False)
        try:
            if getattr(self, "_strata_widget", None) is not None:
                self._strata_widget.set_active(False)
            if self._page_loaded:
                sessions_js = json.dumps(self.get_sub_app_sessions(), ensure_ascii=False)
                self._page.runJavaScript(
                    f"if (window.__aegisSyncSubAppSessions) window.__aegisSyncSubAppSessions({sessions_js});"
                    + js_command
                )
            self._stack.setCurrentWidget(self._view)
            self._view.setFocus()
        finally:
            if hasattr(self, "_stack") and self._stack is not None:
                self._stack.setUpdatesEnabled(True)
                self._stack.update()

    def return_to_hub(self) -> None:
        """Regresa desde una sub-aplicación embebida al Hub de AEGIS manteniendo la sesión viva."""
        self._switch_back_from_sub_app("if (window.__aegisNavigateHub) window.__aegisNavigateHub();")

    def switch_from_sub_app(self, app_id: str, view_id: str = "") -> None:
        """Cambia desde Strata hacia cualquier módulo de AEGIS sin cerrar el documento abierto."""
        clean_app = str(app_id or "hub").strip().lower() or "hub"
        clean_view = str(view_id or "").strip()
        extra_params: dict[str, Any] = {}
        if clean_app == "wiki":
            clean_app = "strata"
            clean_view = clean_view or "strata-wiki"
        if clean_app == "strata" and self._strata_widget is not None:
            try:
                sinfo = self._strata_widget.get_session_info()
                if sinfo.get("file_path"):
                    extra_params["filePath"] = str(sinfo["file_path"])
            except Exception:
                pass
        self._switch_back_from_sub_app(
            f"if (window.__aegisNavigateToApp) window.__aegisNavigateToApp({json.dumps(clean_app)}, {json.dumps(clean_view)}, {json.dumps(extra_params)});"
            "else if (window.__aegisNavigateHub) window.__aegisNavigateHub();"
        )

    def open_aegis_settings_from_sub_app(self) -> None:
        """Regresa desde una sub-aplicación embebida directamente a la vista de Ajustes de AEGIS."""
        self._switch_back_from_sub_app(
            "if (window.__aegisOpenSettings) window.__aegisOpenSettings({ fromSubApp: 'strata', section: 'strata' });"
            "else if (window.__aegisNavigateHub) window.__aegisNavigateHub();"
        )

    def quick_toggle_strata(self) -> dict[str, Any]:
        """Alterna al instante (estilo Alt+Tab, sin pestañas) entre Strata y la vista actual de AEGIS."""
        if not self._is_strata_installed():
            return {"ok": False, "not_installed": True, "active": "aegis"}
        now = time.monotonic()
        if (now - self._last_toggle_ts) < 0.14:
            return {"ok": True, "debounced": True, "active": "strata" if self._stack.currentWidget() is self._strata_widget else "aegis"}
        self._last_toggle_ts = now

        if self._strata_widget is not None and self._stack.currentWidget() is self._strata_widget:
            # Regresar a la vista exacta de AEGIS (scroll, ficha o pestaña intactos) sin recargar ni ir al Hub
            self._switch_back_from_sub_app("")
            return {"ok": True, "active": "aegis"}

        res = self.open_sub_app("strata", activate_view=True)
        res["active"] = "strata"
        return res

    @staticmethod
    def _is_strata_toggle_key(event: QEvent) -> bool:
        key = getattr(event, "key", lambda: 0)()
        mods = getattr(event, "modifiers", lambda: Qt.KeyboardModifier.NoModifier)()
        ctrl = bool(mods & Qt.KeyboardModifier.ControlModifier)
        alt = bool(mods & Qt.KeyboardModifier.AltModifier)
        meta = bool(mods & Qt.KeyboardModifier.MetaModifier)
        # Ctrl+Tab / Ctrl+Shift+Tab (Alt+Tab interno sin pestañas) o Alt+Q como alternativa directa
        if ctrl and not alt and not meta and key in (Qt.Key.Key_Tab, Qt.Key.Key_Backtab):
            return True
        if alt and not ctrl and not meta and key == Qt.Key.Key_QuoteLeft:
            return True
        if ctrl and alt and not meta and key in (Qt.Key.Key_Tab, Qt.Key.Key_Backtab, Qt.Key.Key_S):
            return True
        return False

    def eventFilter(self, watched: Any, event: QEvent) -> bool:
        etype = event.type()
        qapp_inst = QApplication.instance()
        app_focused = self.isActiveWindow() or (
            self.isVisible() and qapp_inst is not None and qapp_inst.focusWindow() is not None
        )
        if etype in (QEvent.Type.ShortcutOverride, QEvent.Type.KeyPress, QEvent.Type.KeyRelease) and app_focused and self._is_strata_installed():
            key = getattr(event, "key", lambda: 0)()
            mods = getattr(event, "modifiers", lambda: Qt.KeyboardModifier.NoModifier)()
            ctrl = bool(mods & Qt.KeyboardModifier.ControlModifier)
            alt = bool(mods & Qt.KeyboardModifier.AltModifier)
            meta = bool(mods & Qt.KeyboardModifier.MetaModifier)
            is_alt_gr = bool(mods & Qt.KeyboardModifier.GroupSwitchModifier) or key == Qt.Key.Key_AltGr

            # Detectar acorde puro Ctrl+Alt (sin AltGr ni teclas imprimibles como '@')
            if etype == QEvent.Type.KeyPress:
                if key in (Qt.Key.Key_Control, Qt.Key.Key_Alt) and ctrl and alt and not meta and not is_alt_gr:
                    vk = getattr(event, "nativeVirtualKey", lambda: 0)()
                    qc_active = bool(getattr(self, "_quick_capture", None) and self._quick_capture.isVisible())
                    if vk != 0xA5 and not qc_active:  # 0xA5 = VK_RMENU (AltGr en teclados ES)
                        self._ctrl_alt_chord_armed = True
                elif key not in (Qt.Key.Key_Control, Qt.Key.Key_Alt, Qt.Key.Key_Shift):
                    self._ctrl_alt_chord_armed = False
            elif etype == QEvent.Type.KeyRelease and key in (Qt.Key.Key_Control, Qt.Key.Key_Alt):
                qc_active = bool(getattr(self, "_quick_capture", None) and self._quick_capture.isVisible())
                if not qc_active and getattr(self, "_ctrl_alt_chord_armed", False) and not meta and not is_alt_gr:
                    self._ctrl_alt_chord_armed = False
                    QTimer.singleShot(0, self.quick_toggle_strata)
                    event.accept()
                    return True
                self._ctrl_alt_chord_armed = False

            if etype in (QEvent.Type.ShortcutOverride, QEvent.Type.KeyPress) and self._is_strata_toggle_key(event):
                if getattr(event, "isAutoRepeat", lambda: False)():
                    event.accept()
                    return True
                if etype == QEvent.Type.KeyPress:
                    self._ctrl_alt_chord_armed = False
                    QTimer.singleShot(0, self.quick_toggle_strata)
                event.accept()
                return True
        return super().eventFilter(watched, event)

    def _on_view_load_finished(self, ok: bool) -> None:
        if ok:
            self._page_loaded = True
            self._sync_js_window_classes()
            # Strata se carga estrictamente bajo demanda al abrirlo (evita ~300 MB extra de RAM y pico de arranque)

    def is_edge_resize_blocked(self) -> bool:
        """Indica si el redimensionado por bordes está bloqueado (maximizado o pantalla completa)."""
        return self.isMaximized() or self.isFullScreen()

    def _sync_window_state_constraints(self) -> None:
        """Fuerza márgenes 0px, bloqueo de resize por bordes y cursor normal en maximizado/fullscreen."""
        locked = self.isMaximized() or self.isFullScreen()
        if getattr(self, "_last_locked_state", None) == locked:
            return
        self._last_locked_state = locked
        self._edge_resize_blocked = locked
        self.setContentsMargins(0, 0, 0, 0)
        central = self.centralWidget()
        if central is not None:
            central.setContentsMargins(0, 0, 0, 0)
            if central.layout() is not None:
                central.layout().setContentsMargins(0, 0, 0, 0)
        if hasattr(self, "_view") and self._view is not None:
            self._view.setContentsMargins(0, 0, 0, 0)
            if locked:
                self._view.setCursor(Qt.ArrowCursor)
            else:
                self._view.unsetCursor()
        if locked:
            self.setCursor(Qt.ArrowCursor)
        else:
            self.unsetCursor()

    def _sync_js_window_classes(self) -> None:
        if not self._page_loaded or not hasattr(self, "_page") or self._page is None:
            return
        state_fp = (self.isMaximized(), self.isFullScreen())
        if getattr(self, "_last_js_win_state", None) == state_fp:
            return
        self._last_js_win_state = state_fp
        is_max_js = "true" if state_fp[0] else "false"
        is_fs_js = "true" if state_fp[1] else "false"
        self._page.runJavaScript(
            "if(document&&document.documentElement){"
            f"document.documentElement.classList.toggle('is-maximized',{is_max_js});"
            f"document.documentElement.classList.toggle('is-fullscreen',{is_fs_js});"
            "}"
        )

    def paintEvent(self, event: QPaintEvent) -> None:
        painter = QPainter(self)
        painter.fillRect(event.rect(), QColor(getattr(self, "_canvas_bg", "#0C0C0E")))
        painter.end()

    def _keep_web_compositor_alive(self) -> None:
        if hasattr(self, "_page") and self._page is not None:
            try:
                if hasattr(QWebEnginePage, "LifecycleState"):
                    self._page.setLifecycleState(QWebEnginePage.LifecycleState.Active)
            except Exception:
                pass

    def _finish_restore_paint(self) -> None:
        if not self.isMinimized() and hasattr(self, "_view") and self._view is not None:
            self._keep_web_compositor_alive()
            self._view.update()

    def _on_render_process_terminated(self, status: Any, exit_code: int) -> None:
        if self._logger:
            self._logger.error(
                "Proceso de render WebEngine finalizado inesperadamente (status=%s, code=%s). Recargando vista…",
                status,
                exit_code,
            )
        if hasattr(self, "_view") and self._view is not None and not self.isHidden():
            QTimer.singleShot(250, self._view.reload)

    def _notify_js_motion_visibility(self, *, hidden: bool | None = None) -> None:
        """Programa de forma asíncrona (debounced) la notificación de visibilidad al JS.
        Evita llamadas reentrantes a runJavaScript() dentro de ActivationChange cuando
        Chromium abre o cierra un popup nativo (<select>) sobre ventana frameless."""
        if not hasattr(self, "_view") or self._view is None or not getattr(self, "_page_loaded", False):
            return
        self._motion_vis_pending_hidden = hidden
        timer = getattr(self, "_motion_vis_timer", None)
        if timer is not None:
            timer.start(85)
        else:
            QTimer.singleShot(85, self._flush_motion_visibility)

    def _flush_motion_visibility(self) -> None:
        if not hasattr(self, "_view") or self._view is None or not getattr(self, "_page_loaded", False):
            return
        try:
            qapp_inst = QApplication.instance()
            if qapp_inst is not None and qapp_inst.activePopupWidget() is not None:
                return
            hidden = getattr(self, "_motion_vis_pending_hidden", None)
            is_min = bool(self.isMinimized())
            is_hid = bool(hidden) if hidden is not None else (not self.isVisible())
            has_app_focus = bool(self.isActiveWindow()) or (
                qapp_inst is not None and qapp_inst.focusWindow() is not None and self.isVisible()
            )
            is_foc = has_app_focus and not is_min and not is_hid
            js = (
                "window.__aegisMotionHostVisibility && "
                f"window.__aegisMotionHostVisibility({{"
                f"hidden:{'true' if is_hid else 'false'},"
                f"minimized:{'true' if is_min else 'false'},"
                f"focused:{'true' if is_foc else 'false'}"
                f"}});"
            )
            self._view.page().runJavaScript(js)
        except Exception:
            pass

    def changeEvent(self, event: QEvent) -> None:
        if event.type() == QEvent.Type.WindowStateChange:
            self._sync_window_state_constraints()
            self._sync_js_window_classes()
            self._notify_js_motion_visibility()
            if self.isMinimized():
                # Mantener superficie/compositor activo para evitar pantalla negra al restaurar
                self._keep_web_compositor_alive()
            elif isinstance(event, QWindowStateChangeEvent) and bool(
                event.oldState() & Qt.WindowState.WindowMinimized
            ):
                self._keep_web_compositor_alive()
                QTimer.singleShot(45, self._finish_restore_paint)
        elif event.type() == QEvent.Type.ActivationChange:
            # No suspender/reanudar RAF 3D en micro-cambios de foco (evita pantallazos y micro-lag al interactuar con menús o widget)
            pass
        super().changeEvent(event)

    def hideEvent(self, event: QEvent) -> None:
        super().hideEvent(event)
        self._notify_js_motion_visibility(hidden=True)

    def showEvent(self, event: QShowEvent) -> None:
        super().showEvent(event)
        self._sync_window_state_constraints()
        self._notify_js_motion_visibility(hidden=False)

    def resizeEvent(self, event: QResizeEvent) -> None:
        super().resizeEvent(event)
        self._sync_window_state_constraints()

    @staticmethod
    def _on_download_requested(download: QWebEngineDownloadRequest) -> None:
        download.cancel()

    @staticmethod
    def _harden_web_settings(settings: QWebEngineSettings) -> None:
        WA = QWebEngineSettings.WebAttribute
        settings.setAttribute(WA.LocalContentCanAccessFileUrls, True)
        settings.setAttribute(WA.LocalContentCanAccessRemoteUrls, False)
        settings.setAttribute(WA.JavascriptCanOpenWindows, False)
        settings.setAttribute(WA.AllowRunningInsecureContent, False)
        settings.setAttribute(WA.PluginsEnabled, False)
        settings.setAttribute(WA.PdfViewerEnabled, False)
        settings.setAttribute(WA.AutoLoadIconsForPage, False)
        settings.setAttribute(WA.HyperlinkAuditingEnabled, False)
        settings.setAttribute(WA.ErrorPageEnabled, False)
        if hasattr(WA, "WebRTCPublicInterfacesOnly"):
            settings.setAttribute(WA.WebRTCPublicInterfacesOnly, True)

    def _restore_window_geometry(self) -> None:
        cfg = self._storage.load_config()
        win_cfg = cfg.get("window", {})
        w = max(1024, min(3840, int(win_cfg.get("width", 1440))))
        h = max(640, min(2160, int(win_cfg.get("height", 860))))
        self.resize(w, h)

        x = win_cfg.get("x")
        y = win_cfg.get("y")
        placed = False
        if isinstance(x, int) and isinstance(y, int):
            candidate = QRect(x, y, w, h)
            for scr in QGuiApplication.screens():
                inter = candidate.intersected(scr.availableGeometry())
                if inter.width() >= 120 and inter.height() >= 80:
                    self.move(x, y)
                    placed = True
                    break

        if not placed:
            screen = QGuiApplication.primaryScreen()
            if screen is not None:
                avail = screen.availableGeometry()
                cx = avail.x() + max(0, (avail.width() - w) // 2)
                cy = avail.y() + max(0, (avail.height() - h) // 2)
                self.move(cx, cy)

    def show_with_saved_state(self) -> None:
        # Iniciar siempre maximizado y ajustado al área disponible del monitor
        self.showMaximized()
        self._sync_window_state_constraints()
        self.raise_()
        self.activateWindow()
        _win32_force_show_and_focus(int(self.winId()), maximized=True)

    def toggle_fullscreen(self) -> bool:
        """Alterna entre pantalla completa nativa y el estado previo (maximizado o normal)."""
        if self.isFullScreen():
            self.setWindowState(self.windowState() & ~Qt.WindowState.WindowFullScreen)
            if self._was_maximized_before_fullscreen:
                self.showMaximized()
            else:
                self.showNormal()
            self._sync_window_state_constraints()
            self._sync_js_window_classes()
            return False
        self._was_maximized_before_fullscreen = self.isMaximized()
        self.showFullScreen()
        self._sync_window_state_constraints()
        self._sync_js_window_classes()
        return True

    def bring_to_front(self) -> None:
        was_max = bool(self.windowState() & Qt.WindowState.WindowMaximized)
        self.setWindowState(
            (self.windowState() & ~Qt.WindowState.WindowMinimized) | Qt.WindowState.WindowActive
        )
        if not self.isVisible():
            self.showMaximized() if was_max else self.showNormal()
        self._sync_window_state_constraints()
        self.raise_()
        self.activateWindow()
        _win32_force_show_and_focus(int(self.winId()), maximized=was_max)
        if self._page_loaded:
            try:
                self._page.runJavaScript(
                    "if (window.__aegisSetMotionHidden) window.__aegisSetMotionHidden(false);"
                )
            except Exception:
                pass

    def set_restart_release_callback(self, callback: Any) -> None:
        """Registra liberación de lock e IPC antes de reiniciar el proceso."""
        self._restart_release_callback = callback

    def restart_application(self) -> bool:
        """Libera el lock de instancia única, relanza el proceso y cierra la instancia actual."""
        if callable(self._restart_release_callback):
            try:
                self._restart_release_callback()
            except Exception:
                pass
        program = sys.executable
        args = list(sys.argv[1:]) if getattr(sys, "frozen", False) else list(sys.argv)
        started_res = QProcess.startDetached(program, args)
        started = bool(started_res[0]) if isinstance(started_res, tuple) else bool(started_res)
        if started:
            self._force_quit = True
            self._strata_close_confirmed = True
            self._teardown_desktop_extras()
            qapp = QApplication.instance()
            if qapp is not None:
                QTimer.singleShot(40, qapp.quit)
        return started

    def setup_desktop_integration(self, app_icon: QIcon) -> None:
        """Inicializa la bandeja del sistema, Captura Rápida Global y atajos Win32."""
        if QSystemTrayIcon.isSystemTrayAvailable() and self._tray_icon is None:
            tray = QSystemTrayIcon(app_icon, self)
            tray.setToolTip("Apex — Clic para abrir Apex · Clic derecho para opciones")
            menu = QMenu(self)

            qc_hotkey = str(self._desktop_prefs.get("quick_capture_hotkey") or "Ctrl+Alt+Space")
            act_qc = menu.addAction(f"Captura rápida ({qc_hotkey})")
            act_qc.triggered.connect(lambda: self.open_quick_capture(prefill=""))

            menu.addSeparator()

            act_open = menu.addAction("Abrir Apex")
            act_open.triggered.connect(self.bring_to_front)

            act_fin = menu.addAction("Abrir Finanzas")
            act_fin.triggered.connect(lambda: self.open_finance_from_desktop(open_new_tx=False))

            act_today = menu.addAction("Abrir Hoy & Enfoque")
            act_today.triggered.connect(self.open_today_from_desktop)

            menu.addSeparator()

            act_quit = menu.addAction("Salir completamente de Apex")
            act_quit.triggered.connect(self.request_real_quit)

            tray.setContextMenu(menu)
            tray.activated.connect(self._on_tray_activated)
            tray.show()
            self._tray_icon = tray

        if self._hotkey_mgr is None:
            qapp = QApplication.instance()
            if qapp is not None:
                self._hotkey_mgr = WinGlobalHotkeyManager()
                qapp.installNativeEventFilter(self._hotkey_mgr)

        self.apply_desktop_prefs(self._desktop_prefs)

    def _on_tray_activated(self, reason: QSystemTrayIcon.ActivationReason) -> None:
        if reason in (
            QSystemTrayIcon.ActivationReason.Trigger,
            QSystemTrayIcon.ActivationReason.DoubleClick,
        ):
            self.bring_to_front()

    def _ensure_quick_capture(self) -> QuickCaptureOverlay:
        if self._quick_capture is None:
            cfg = self._storage.load_config()
            curr = str((cfg.get("regional") or {}).get("currency") or "ARS").upper()
            qc = QuickCaptureOverlay(
                theme_id=self._current_theme_id,
                currency=curr,
                hotkey_label=str(self._desktop_prefs.get("quick_capture_hotkey") or "Ctrl+Alt+Space"),
            )
            qc.entry_submitted.connect(self._on_quick_capture_submitted)
            self._quick_capture = qc
        return self._quick_capture

    def _notify_webview_external_state_sync(self) -> None:
        if self._page_loaded:
            try:
                self._page.runJavaScript(
                    "if (window.__aegisSyncExternalState) window.__aegisSyncExternalState();"
                )
            except Exception:
                pass

    def _on_quick_capture_submitted(self, parsed: dict[str, Any]) -> None:
        try:
            action = str(parsed.get("action") or "")
            payload = parsed.get("payload") if isinstance(parsed.get("payload"), dict) else {}
            raw_res = self._bridge.dispatch(action, json.dumps(payload, ensure_ascii=False))
            res = json.loads(raw_res) if isinstance(raw_res, str) else {}
            if res.get("ok"):
                if self._quick_capture is not None:
                    self._quick_capture.show_saved_feedback(f"✓ Guardado: {parsed.get('preview', '')}", ok=True)
                self._notify_webview_external_state_sync()
            else:
                err_msg = (res.get("error") or {}).get("message") or "No se pudo guardar."
                if self._quick_capture is not None:
                    self._quick_capture.show_saved_feedback(f"⚠ {err_msg}", ok=False)
        except Exception as exc:
            if self._quick_capture is not None:
                self._quick_capture.show_saved_feedback(f"⚠ Error: {type(exc).__name__}", ok=False)

    def open_quick_capture(self, *, prefill: str = "") -> None:
        """Abre la mini-barra nativa de Captura Rápida Global sin levantar ni enfocar el WebView principal."""
        qc = self._ensure_quick_capture()
        try:
            cfg = self._storage.load_config()
            st = self._storage.load_command_state()
            curr = str((cfg.get("regional") or {}).get("currency") or "ARS").upper()
            accounts = (st.get("treasury") or {}).get("accounts") or (st.get("treasury") or {}).get("sub_accounts") or []
            def_acc = next(
                (str(a.get("id")) for a in accounts if isinstance(a, dict) and a.get("deleted_at") is None and a.get("id")),
                None,
            )
            qc.configure(
                theme_id=str(cfg.get("theme") or self._current_theme_id),
                currency=curr,
                hotkey_label=str(self._desktop_prefs.get("quick_capture_hotkey") or "Ctrl+Alt+Space"),
                default_account_id=def_acc,
            )
        except Exception:
            pass
        qc.open_overlay(prefill=prefill)

    def show_native_notification(
        self,
        title: str,
        body: str,
        *,
        level: str = "info",
        duration_ms: int = 4500,
    ) -> bool:
        """Muestra una notificación nativa Toast de Windows mediante QSystemTrayIcon.showMessage."""
        if not bool(self._desktop_prefs.get("native_notifications_enabled", True)):
            return False
        if self._tray_icon is None or not self._tray_icon.isVisible():
            return False
        icon_map = {
            "warning": QSystemTrayIcon.MessageIcon.Warning,
            "error": QSystemTrayIcon.MessageIcon.Critical,
            "critical": QSystemTrayIcon.MessageIcon.Critical,
        }
        icon = icon_map.get(str(level or "info").lower(), QSystemTrayIcon.MessageIcon.Information)
        try:
            self._tray_icon.showMessage(str(title or "Apex"), str(body or ""), icon, int(duration_ms))
            return True
        except Exception:
            return False

    def apply_desktop_prefs(self, prefs: dict[str, Any]) -> None:
        """Sincroniza en vivo segundo plano, notificaciones nativas y atajo global de Captura Rápida."""
        dp = normalize_desktop_prefs(prefs)
        self._desktop_prefs = dp
        if self._hotkey_mgr is not None:
            if dp.get("quick_capture_enabled", True) and dp.get("quick_capture_hotkey"):
                self._hotkey_mgr.register_hotkey(
                    HOTKEY_ID_QUICK_CAPTURE,
                    str(dp["quick_capture_hotkey"]),
                    lambda: self.open_quick_capture(prefill=""),
                )
            else:
                self._hotkey_mgr.unregister_hotkey(HOTKEY_ID_QUICK_CAPTURE)

        if self._quick_capture is not None:
            self._quick_capture.configure(
                hotkey_label=str(dp.get("quick_capture_hotkey") or "Ctrl+Alt+Space")
            )

    def open_finance_from_desktop(self, *, open_new_tx: bool = False) -> None:
        """Restaura Apex desde bandeja y abre Finanzas (opcionalmente con modal de movimiento)."""
        self.bring_to_front()
        if self._page_loaded:
            flag = "true" if open_new_tx else "false"
            self._page.runJavaScript(
                f"if (window.__aegisOpenFinanceFromDesktop) window.__aegisOpenFinanceFromDesktop({{ openNewTx: {flag} }});"
                "else if (window.__aegisNavigateToApp) window.__aegisNavigateToApp('finance', 'wallet');"
            )

    def open_today_from_desktop(self) -> None:
        """Restaura Apex desde bandeja y abre Desarrollo Personal -> Hoy & Enfoque."""
        self.bring_to_front()
        if self._page_loaded:
            self._page.runJavaScript(
                "if (window.__aegisOpenTodayFromDesktop) window.__aegisOpenTodayFromDesktop();"
                "else if (window.__aegisNavigateToApp) window.__aegisNavigateToApp('growth', 'today');"
            )

    def _teardown_desktop_extras(self) -> None:
        try:
            if hasattr(self._storage, "flush_pending_writes"):
                self._storage.flush_pending_writes()
        except Exception:
            pass
        try:
            if self._hotkey_mgr is not None:
                self._hotkey_mgr.unregister_all()
                qapp = QApplication.instance()
                if qapp is not None:
                    qapp.removeNativeEventFilter(self._hotkey_mgr)
                self._hotkey_mgr = None
        except Exception:
            pass
        try:
            if self._quick_capture is not None:
                self._quick_capture.hide_overlay()
                self._quick_capture.close()
                self._quick_capture.deleteLater()
                self._quick_capture = None
        except Exception:
            pass
        try:
            if self._tray_icon is not None:
                self._tray_icon.hide()
                self._tray_icon.deleteLater()
                self._tray_icon = None
        except Exception:
            pass

    def request_real_quit(self) -> None:
        """Cierra completamente Apex (usado desde el menú de la bandeja o salida explícita)."""
        self._force_quit = True
        self.close()

    def closeEvent(self, event: QCloseEvent) -> None:
        """Minimiza a la bandeja si está habilitado; si es cierre definitivo, persiste y sale limpio."""
        should_hide_to_tray = (
            not self._force_quit
            and not self._fresh_test_mode
            and bool(self._desktop_prefs.get("minimize_to_tray_on_close", True))
            and self._tray_icon is not None
            and self._tray_icon.isVisible()
        )
        if should_hide_to_tray:
            try:
                if hasattr(self._storage, "flush_pending_writes"):
                    self._storage.flush_pending_writes()
            except Exception:
                pass
            self._notify_js_motion_visibility(hidden=True)
            if self._page_loaded:
                try:
                    self._page.runJavaScript(
                        "if (window.__aegisSetMotionHidden) window.__aegisSetMotionHidden(true);"
                    )
                except Exception:
                    pass
            self.hide()
            if not self._tray_hint_shown:
                self._tray_hint_shown = True
                self.show_native_notification(
                    "Apex sigue en segundo plano",
                    "Hacé clic en el ícono junto al reloj para abrir Apex o usá Ctrl+Alt+Space para Captura rápida.",
                    level="info",
                    duration_ms=3200,
                )
            event.ignore()
            return

        if getattr(self, "_strata_widget", None) is not None and not self._strata_close_confirmed:
            def _on_strata_done(accepted: bool) -> None:
                if accepted:
                    self._strata_close_confirmed = True
                    self._force_quit = True
                    QTimer.singleShot(0, self.close)

            if self._strata_widget.request_safe_close(_on_strata_done):
                event.ignore()
                return

        try:
            cfg = self._storage.load_config()
            is_full = self.isFullScreen()
            is_max = self._was_maximized_before_fullscreen if is_full else self.isMaximized()
            norm_geo = self.normalGeometry() if (is_max or is_full) else self.geometry()
            cfg["window"] = {
                "x": int(norm_geo.x()),
                "y": int(norm_geo.y()),
                "width": max(1024, int(norm_geo.width())),
                "height": max(640, int(norm_geo.height())),
                "maximized": bool(is_max),
            }
            self._storage.save_config(cfg)

            # Flush síncrono garantizado del estado pendiente antes de terminar el proceso
            if hasattr(self._storage, "flush_pending_writes"):
                self._storage.flush_pending_writes()
            if self._logger:
                self._logger.info("Apagado seguro completado.")
        except Exception as exc:
            if self._logger:
                self._logger.error("Advertencia al cerrar aplicación: %s", type(exc).__name__)
        self._teardown_desktop_extras()
        try:
            gpu_lock = self._storage.paths.base_dir / "gpu_session.lock"
            if gpu_lock.is_file():
                gpu_lock.unlink(missing_ok=True)
            crash_cnt = self._storage.paths.base_dir / ".gpu_crash_count"
            if crash_cnt.is_file():
                crash_cnt.unlink(missing_ok=True)
        except Exception:
            pass
        try:
            qapp = QApplication.instance()
            if qapp is not None:
                qapp.removeEventFilter(self)
                if not qapp.quitOnLastWindowClosed():
                    QTimer.singleShot(0, qapp.quit)
        except Exception:
            pass
        super().closeEvent(event)


class _DiagnosticLockedPage(LockedWebEnginePage):
    """Extiende LockedWebEnginePage con captura opcional de consola para verificación limpia."""

    def __init__(
        self,
        profile: Any,
        ui_dir: Path,
        logger: Any = None,
        echo_console: bool = False,
        error_sink: list[str] | None = None,
        parent: Any = None,
    ) -> None:
        super().__init__(profile, ui_dir, logger=logger, parent=parent)
        self._echo = echo_console
        self._sink = error_sink

    def javaScriptConsoleMessage(
        self,
        level: LockedWebEnginePage.JavaScriptConsoleMessageLevel,
        message: str,
        line_number: int,
        source_id: str,
    ) -> None:
        super().javaScriptConsoleMessage(level, message, line_number, source_id)
        src_name = Path(source_id).name if source_id else "inline"
        formatted = f"JS[{level.name}] {src_name}:{line_number} -> {message}"
        if level in (
            LockedWebEnginePage.JavaScriptConsoleMessageLevel.ErrorMessageLevel,
            LockedWebEnginePage.JavaScriptConsoleMessageLevel.WarningMessageLevel,
        ):
            if self._sink is not None:
                self._sink.append(formatted)
        if self._echo or os.environ.get("AEGIS_DEBUG") == "1":
            print(formatted, flush=True)


def _auto_protect_gpu_mode(
    display_prefs: dict[str, Any],
    base_dir_override: Path | None = None,
) -> tuple[dict[str, Any], bool]:
    """Recupera sesiones degradadas previamente a 'software_safe' o 'angle_d3d11on12' y limpia locks obsoletos.
    Nunca degrada automáticamente a 'software_safe' (evita falsos positivos que apagan WebGL, texturas 3D y lunas);
    el modo software queda disponible solo por selección manual en Ajustes."""
    from core.paths import resolve_user_data_dir

    base_dir = base_dir_override if base_dir_override is not None else resolve_user_data_dir()
    gpu_lock = base_dir / "gpu_session.lock"
    crash_count_file = base_dir / ".gpu_crash_count"
    cur_mode = str(display_prefs.get("gpu_mode") or "standard_stable")

    # Limpieza permanente de locks/contadores heredados (evita falsos positivos en cuentas múltiples o reinicios)
    for stale_file in (gpu_lock, crash_count_file):
        try:
            stale_file.unlink(missing_ok=True)
        except Exception:
            pass

    # Migración única v5: restaurar 'standard_stable' (WebGL 3D 60 FPS con texturas y lunas) si un watchdog previo bajó a software_safe
    v5_marker = base_dir / ".gpu_watchdog_v5"
    if not v5_marker.is_file():
        try:
            v5_marker.write_text("1", encoding="utf-8")
        except Exception:
            pass
        for old_name in (".gpu_log_checked_v1", ".gpu_watchdog_v2", ".gpu_watchdog_v3", ".gpu_watchdog_v4"):
            try:
                (base_dir / old_name).unlink(missing_ok=True)
            except Exception:
                pass
        if cur_mode in ("software_safe", "angle_d3d11on12"):
            restored = save_display_prefs({"version": 1, "gpu_mode": "standard_stable"}, base_dir)
            return restored, True

    if cur_mode == "angle_d3d11on12":
        restored = save_display_prefs({"version": 1, "gpu_mode": "standard_stable"}, base_dir)
        return restored, True

    return display_prefs, False


def run_app(
    license_provider: LicenseProvider | None = None,
    smoke_test_ms: int | None = None,
    startup_file: str | Path | None = None,
    fresh_test: bool = False,
    start_minimized: bool = False,
) -> int:
    fresh_dir: Path | None = None
    if fresh_test:
        fresh_dir = Path(tempfile.gettempdir()) / f"Apex_Fresh_Test_{os.getpid()}"
        shutil.rmtree(fresh_dir, ignore_errors=True)
        fresh_dir.mkdir(parents=True, exist_ok=True)

    try:
        display_prefs = load_display_prefs(fresh_dir)
        display_prefs, auto_switched_safe = _auto_protect_gpu_mode(display_prefs, base_dir_override=fresh_dir)
        configure_chromium_flags(display_prefs)
        set_windows_app_user_model_id(APP_USER_MODEL_ID)
        QApplication.setAttribute(Qt.ApplicationAttribute.AA_ShareOpenGLContexts, True)
        QApplication.setAttribute(Qt.ApplicationAttribute.AA_DontCreateNativeWidgetSiblings, True)
        if display_prefs.get("gpu_mode") == "software_safe":
            QApplication.setAttribute(Qt.ApplicationAttribute.AA_UseSoftwareOpenGL, True)
        QApplication.setHighDpiScaleFactorRoundingPolicy(
            Qt.HighDpiScaleFactorRoundingPolicy.PassThrough
        )

        app = QApplication(sys.argv)
        app.setApplicationName("Apex")
        app.setApplicationVersion("1.0.0")

        paths = AppPaths.create(
            override=fresh_dir,
            skip_legacy_migration=bool(fresh_test),
        )
        logger = setup_logger(paths.logs_dir)
        if fresh_test:
            logger.info("MODO PRUEBA LIMPIA activo en directorio aislado: %s", paths.base_dir)
        if auto_switched_safe:
            logger.warning(
                "Perfil gráfico restaurado automáticamente a '%s' para recuperar WebGL 3D, texturas y fluidez.",
                display_prefs.get("gpu_mode", "standard_stable"),
            )
        current_desktop = get_win32_desktop_name()
        resolved_startup_file = _resolve_startup_file(startup_file)
        active_ipc_name = f"{IPC_SERVER_NAME}-fresh-{os.getpid()}" if fresh_test else IPC_SERVER_NAME

        # Single-instance lock con soporte de cesión entre escritorios Win32 aislados
        lock_file = QLockFile(str(paths.lock_file))
        lock_file.setStaleLockTime(0)
        if not lock_file.tryLock(150):
            if fresh_test:
                lock_file.removeStaleLockFile()
                if not lock_file.tryLock(300):
                    return 1
            else:
                ipc_state = notify_existing_instance(current_desktop, open_file_path=resolved_startup_file)
                if ipc_state == "FOCUSED":
                    logger.info("Instancia existente enfocada en escritorio '%s'; saliendo.", current_desktop)
                    return 0

                if ipc_state == "YIELDING":
                    logger.info("Instancia previa en otro escritorio está cediendo el control; esperando liberación...")
                    acquired = False
                    deadline = time.monotonic() + 4.0
                    while time.monotonic() < deadline:
                        if lock_file.tryLock(150):
                            acquired = True
                            break
                        time.sleep(0.05)
                    if not acquired:
                        lock_file.removeStaleLockFile()
                        if not lock_file.tryLock(300):
                            logger.error("No se pudo adquirir el bloqueo tras cesión de instancia previa.")
                            return 1
                else:
                    # Si el servidor IPC no responde (proceso previo colgado o cerrándose), reintentar y limpiar lock huérfano
                    time.sleep(0.25)
                    ipc_retry = notify_existing_instance(current_desktop, open_file_path=resolved_startup_file)
                    if ipc_retry == "FOCUSED":
                        logger.info("Instancia existente enfocada tras reintento; saliendo.")
                        return 0
                    lock_file.removeStaleLockFile()
                    if not lock_file.tryLock(400):
                        logger.error("Archivo de bloqueo ocupado por proceso sin canal IPC activo.")
                        return 1

        ensure_local_qwebchannel_js(UI_DIR)
        app_icon = ensure_app_icon(paths.icon_file)
        app.setWindowIcon(app_icon)

        if not fresh_test:
            def _register_assoc_bg() -> None:
                try:
                    from core.strata_icon import ensure_strata_doc_icon
                    strata_icon_path = ensure_strata_doc_icon(paths.icon_file.with_name("strata_doc.ico"))
                except Exception:
                    strata_icon_path = paths.icon_file
                register_strata_file_association(strata_icon_path)

            threading.Thread(target=_register_assoc_bg, daemon=True, name="aegis-assoc-reg").start()

        storage = LocalJsonBackend(
            paths=paths,
            logger=logger,
            clean_seed=(True if fresh_test else None),
        )
        cfg, _, _ = storage.initialize()

        provider = license_provider or FreeLicenseProvider()
        configure_features(provider, dev_flags_override=cfg.get("dev_flags_override"))

        window = AegisMainWindow(
            storage=storage,
            logger=logger,
            echo_js_console=(smoke_test_ms is not None),
            fresh_test_mode=bool(fresh_test),
        )
        window.setWindowIcon(app_icon)

        # Servidor IPC local para recibir señales de activación desde segundas instancias
        QLocalServer.removeServer(active_ipc_name)
        ipc_server = QLocalServer(window)
        if ipc_server.listen(active_ipc_name):
            def _on_ipc_connection() -> None:
                conn = ipc_server.nextPendingConnection()
                if conn is None:
                    return
                conn.waitForReadyRead(250)
                raw_msg = bytes(conn.readAll())
                decision = handle_ipc_activation_payload(raw_msg, current_desktop)
                if decision == "YIELD":
                    logger.info("Cediendo instancia desde escritorio '%s' a escritorio interactivo.", current_desktop)
                    conn.write(QByteArray(b"YIELDING\n"))
                    conn.flush()
                    conn.waitForBytesWritten(250)
                    conn.close()
                    ipc_server.close()
                    window.request_real_quit()
                    lock_file.unlock()
                    app.quit()
                else:
                    conn.write(QByteArray(b"FOCUSED\n"))
                    conn.flush()
                    conn.waitForBytesWritten(250)
                    conn.close()
                    window.bring_to_front()
                    ipc_file = _resolve_startup_file(parse_ipc_open_file(raw_msg))
                    if ipc_file:
                        QTimer.singleShot(0, lambda p=ipc_file: window.open_strata_file(p))

            ipc_server.newConnection.connect(_on_ipc_connection)

        def _release_instance_locks() -> None:
            try:
                ipc_server.close()
            except Exception:
                pass
            try:
                QLocalServer.removeServer(active_ipc_name)
            except Exception:
                pass
            try:
                lock_file.unlock()
            except Exception:
                pass

        window.set_restart_release_callback(_release_instance_locks)
        app.aboutToQuit.connect(storage.flush_pending_writes)

        if smoke_test_ms is None and not fresh_test:
            if QSystemTrayIcon.isSystemTrayAvailable():
                app.setQuitOnLastWindowClosed(False)
            window.setup_desktop_integration(app_icon)

        if start_minimized and not resolved_startup_file and smoke_test_ms is None and not fresh_test and QSystemTrayIcon.isSystemTrayAvailable():
            window.hide()
        else:
            window.show_with_saved_state()
        if resolved_startup_file:
            QTimer.singleShot(0, lambda p=resolved_startup_file: window.open_strata_file(p))
        logger.info("AEGIS // TERMINAL v1.0 iniciada correctamente.")

        if smoke_test_ms is not None and smoke_test_ms > 0:
            QTimer.singleShot(smoke_test_ms, window.request_real_quit)

        exit_code = app.exec()
        ipc_server.close()
        lock_file.unlock()
        if fresh_test:
            try:
                window.deleteLater()
                app.processEvents()
            except Exception:
                pass
        if smoke_test_ms is not None and window.js_errors:
            return 2
        return exit_code
    finally:
        if fresh_dir is not None and fresh_dir.exists():
            shutil.rmtree(fresh_dir, ignore_errors=True)


def main() -> None:
    parser = argparse.ArgumentParser(description="AEGIS // TERMINAL v1.0")
    parser.add_argument(
        "file",
        nargs="?",
        default=None,
        help="Archivo .strata o documento compatible para abrir directamente en AEGIS Strata.",
    )
    parser.add_argument(
        "--smoke-test-ms",
        type=int,
        default=None,
        help="Ejecuta la ventana durante N milisegundos y verifica consola limpia.",
    )
    parser.add_argument(
        "--fresh-test",
        action="store_true",
        help="Ejecuta Apex como usuario nuevo en un perfil temporal aislado sin tocar AppData\\Roaming\\Apex.",
    )
    parser.add_argument(
        "--minimized",
        action="store_true",
        help="Inicia Apex minimizado en la bandeja del sistema de Windows.",
    )
    args, _ = parser.parse_known_args()
    sys.exit(
        run_app(
            smoke_test_ms=args.smoke_test_ms,
            startup_file=args.file,
            fresh_test=bool(args.fresh_test),
            start_minimized=bool(args.minimized),
        )
    )


if __name__ == "__main__":
    main()
