"""Sub-aplicación integrada Strata Studio embebida dentro de AEGIS // TERMINAL."""

from __future__ import annotations

import base64
import json
import mimetypes
import os
import re
import secrets
import subprocess
import sys
import threading
import unicodedata
from datetime import datetime
from pathlib import Path
from typing import Any, Callable

from PySide6.QtCore import (
    QEvent,
    QEventLoop,
    QFile,
    QIODevice,
    QLocale,
    QMarginsF,
    QObject,
    QSizeF,
    Qt,
    QTimer,
    QUrl,
    Signal,
    Slot,
)
from PySide6.QtGui import QColor, QIcon, QPageLayout, QPageSize, QPalette
from PySide6.QtWebChannel import QWebChannel
from PySide6.QtWebEngineCore import (
    QWebEngineDownloadRequest,
    QWebEnginePage,
    QWebEngineProfile,
    QWebEngineScript,
    QWebEngineSettings,
    QWebEngineUrlRequestInfo,
    QWebEngineUrlRequestInterceptor,
)
from PySide6.QtWebEngineWidgets import QWebEngineView
from PySide6.QtWidgets import (
    QFileDialog,
    QHBoxLayout,
    QInputDialog,
    QLabel,
    QLineEdit,
    QMainWindow,
    QMessageBox,
    QPushButton,
    QVBoxLayout,
    QWidget,
)

from apps.strata.core import APP_VERSION
from apps.strata.core.auth import AuthService, configured_provider
from apps.strata.core.clean_export import clean_export_html
from apps.strata.core.docx_export import write_docx
from apps.strata.core.exporter import build_export_html_doc, html_to_plain_and_markdown
from apps.strata.core.icon import generate_app_icon
from apps.strata.core.layout import normalize_layout
from apps.strata.core.platforms import reveal_command
from apps.strata.core.security import PasswordRequired, ProjectSecurityError, protection, read_project, require_pro, share_package
from apps.strata.core.server import start_local_server_with_handle
from apps.strata.core.storage import (
    BACKUPS_DIR,
    BASE_DIR,
    BUNDLED_ICON_FILE,
    ICON_FILE,
    PROJECTS_DIR,
    load_config,
    resource_path as strata_resource_path,
    save_config,
    set_last_file,
    store,
    upgrade_project,
)
from apps.strata.core.word_importer import IMPORTABLE_EXTENSIONS, WordImportError, import_document_to_project

PROJECT_FILTER = "Proyecto Strata (*.strata);;Archivo JSON (*.json)"
OPEN_FILTER = (
    "Proyectos y Documentos (*.strata *.json *.docx *.doc *.rtf *.md *.txt);;"
    "Proyectos Strata (*.strata *.json);;"
    "Documentos Word (*.docx *.doc *.rtf);;"
    "Texto y Markdown (*.md *.txt);;"
    "Todos los archivos (*.*)"
)
IMPORT_WORD_FILTER = (
    "Documentos Word y Texto (*.docx *.doc *.rtf *.md *.txt);;"
    "Documento Word (*.docx);;"
    "Todos los archivos (*.*)"
)
EXPORT_FILTERS = {
    "pdf": "Documento PDF (*.pdf)",
    "docx": "Documento Word (*.docx)",
    "doc": "Word antiguo (*.doc)",
    "html": "Página HTML (*.html)",
    "md": "Markdown (*.md)",
    "txt": "Texto plano (*.txt)",
}


def _slug(text: str, fallback: str) -> str:
    norm = unicodedata.normalize("NFKD", text or "").encode("ascii", "ignore").decode("ascii")
    return re.sub(r"[^\w\-]+", "_", norm).strip("_") or fallback


def _start_dir() -> Path:
    cur = store.current_path
    if cur and cur.parent.exists():
        return cur.parent
    if PROJECTS_DIR.exists():
        return PROJECTS_DIR
    return BASE_DIR


class _StrataLoopbackInterceptor(QWebEngineUrlRequestInterceptor):
    """Restringe peticiones web de Strata al servidor loopback local y Supabase Realtime."""

    def __init__(self, port: int, parent: QObject | None = None, *, realtime_host: str = "") -> None:
        super().__init__(parent)
        self._port = int(port)
        self._realtime_host = str(realtime_host or "").strip().lower()

    def interceptRequest(self, info: QWebEngineUrlRequestInfo) -> None:
        url: QUrl = info.requestUrl()
        scheme = url.scheme().lower()
        if scheme in {"data", "blob", "qrc"}:
            return
        if scheme == "http" and url.host().lower() in {"127.0.0.1", "localhost"} and url.port() == self._port:
            return
        if self._realtime_host and url.host().lower() == self._realtime_host:
            if scheme == "wss" and url.path().startswith("/realtime/v1"):
                return
            if scheme == "https" and (url.path().startswith("/rest/v1/") or url.path().startswith("/realtime/v1")):
                return
        info.block(True)


class _PdfLocalOnlyInterceptor(QWebEngineUrlRequestInterceptor):
    """Permite únicamente recursos embebidos (data/blob/qrc) y fuentes locales de Strata al renderizar PDF."""

    def __init__(self, fonts_dir: Path, parent: QObject | None = None) -> None:
        super().__init__(parent)
        self._fonts_dir = fonts_dir.resolve()

    def interceptRequest(self, info: QWebEngineUrlRequestInfo) -> None:
        url: QUrl = info.requestUrl()
        scheme = url.scheme().lower()
        if scheme in {"data", "blob", "qrc"}:
            return
        if scheme == "file":
            try:
                local_path = Path(url.toLocalFile()).resolve()
                if local_path.is_relative_to(self._fonts_dir):
                    return
            except Exception:
                pass
        info.block(True)


class _StrataLockedPage(QWebEnginePage):
    """QWebEnginePage aislada al origen loopback de Strata Studio."""

    def __init__(self, profile: QWebEngineProfile, port: int, logger: Any = None, parent: QObject | None = None) -> None:
        super().__init__(profile, parent)
        self._port = int(port)
        self._logger = logger

    def acceptNavigationRequest(self, url: QUrl, nav_type: QWebEnginePage.NavigationType, is_main_frame: bool) -> bool:
        _ = (nav_type, is_main_frame)
        if url.scheme().lower() == "http" and url.host().lower() in {"127.0.0.1", "localhost"} and url.port() == self._port:
            return True
        if self._logger:
            self._logger.warning("Strata bloqueó navegación externa: %s", url.toString())
        return False

    def createWindow(self, _type: QWebEnginePage.WebWindowType) -> QWebEnginePage | None:
        return None


class StrataMainThreadDispatcher(QObject):
    """Ejecuta acciones nativas de Strata en el hilo GUI de Qt aunque lleguen desde HTTP."""

    _dispatch = Signal(int)

    def __init__(self, container: "StrataEmbeddedWidget") -> None:
        super().__init__(container)
        self.container = container
        self.window: QMainWindow = container.host_window
        self._lock = threading.Lock()
        self._seq = 0
        self._requests: dict[int, dict[str, Any]] = {}
        self._dispatch.connect(self._handle_id, Qt.ConnectionType.BlockingQueuedConnection)

    def call(self, action: str, data: dict[str, Any] | None = None) -> dict[str, Any]:
        holder: dict[str, Any] = {"action": action, "data": data or {}, "result": {"ok": False}}
        if threading.current_thread() is threading.main_thread():
            self._execute(holder)
            return holder["result"]
        with self._lock:
            self._seq += 1
            req_id = self._seq
            self._requests[req_id] = holder
        try:
            self._dispatch.emit(req_id)
            return holder["result"]
        finally:
            with self._lock:
                self._requests.pop(req_id, None)

    call_from_any_thread = call

    def _bring_front(self) -> None:
        self.window.activateWindow()
        self.window.raise_()

    def _set_current(self, path: Path) -> None:
        store.current_path = path
        set_last_file(path)
        self.container.update_title()

    @Slot(int)
    def _handle_id(self, req_id: int) -> None:
        with self._lock:
            holder = self._requests.get(req_id)
        if holder is not None:
            self._execute(holder)

    def _execute(self, holder: dict[str, Any]) -> None:
        action, data = holder["action"], holder["data"]
        handler = getattr(self, f"_do_{action}", None)
        if handler is None:
            holder["result"] = {"ok": False, "error": f"Acción desconocida: {action}"}
            return
        try:
            holder["result"] = handler(data)
        except Exception as exc:  # noqa: BLE001
            holder["result"] = {"ok": False, "error": str(exc)}

    def _tr(self, spanish: str, english: str) -> str:
        language = getattr(self.container, "_language", load_config().get("language", "es"))
        return english if language == "en" else spanish

    def _do_window_brand(self, data: dict[str, Any]) -> dict[str, Any]:
        self.container._studio_name = str(data.get("name", "Strata Studio")).strip()[:80] or "Strata Studio"
        self.container.update_title()
        return {"ok": True}

    def _do_quick_update(self, _data: dict[str, Any]) -> dict[str, Any]:
        return {
            "ok": False,
            "error": "Strata funciona embebida dentro de AEGIS // TERMINAL. Actualiza desde el repositorio o instalador de AEGIS.",
        }

    def _do_speech(self, data: dict[str, Any]) -> dict[str, Any]:
        from PySide6.QtTextToSpeech import QTextToSpeech

        if not hasattr(self, "speech"):
            self.speech = QTextToSpeech(self.container)
        if data.get("stop"):
            self.speech.stop()
            return {"ok": True}
        if self.speech.state() == QTextToSpeech.State.Error:
            return {"ok": False, "error": "No hay una voz instalada. Instala una voz española en Windows."}
        self.speech.setLocale(QLocale("es_ES"))
        self.speech.say(str(data.get("text", ""))[:100000])
        return {"ok": True}

    def _do_window_minimize(self, _d: dict[str, Any]) -> dict[str, Any]:
        self.window.showMinimized()
        return {"ok": True}

    def _do_window_maximize_toggle(self, _d: dict[str, Any]) -> dict[str, Any]:
        if self.window.isFullScreen():
            return {"ok": True, "fullscreen": True, "blocked": True}
        self.window.showNormal() if self.window.isMaximized() else self.window.showMaximized()
        return {"ok": True, "maximized": self.window.isMaximized()}

    def _do_window_close(self, _d: dict[str, Any]) -> dict[str, Any]:
        QTimer.singleShot(0, self.container.request_return_to_hub)
        return {"ok": True}

    def _do_window_fullscreen(self, data: dict[str, Any]) -> dict[str, Any]:
        enabled = data.get("enabled", not self.window.isFullScreen())
        if enabled:
            if not self.window.isFullScreen():
                self._before_fullscreen_maximized = self.window.isMaximized()
            self.window.showFullScreen()
        elif getattr(self, "_before_fullscreen_maximized", False):
            self.window.showMaximized()
        else:
            self.window.showNormal()
        return {"ok": True, "fullscreen": self.window.isFullScreen()}

    def _do_window_drag(self, _d: dict[str, Any]) -> dict[str, Any]:
        handle = self.window.windowHandle()
        if handle and not self.window.isMaximized() and not self.window.isFullScreen():
            handle.startSystemMove()
        return {"ok": True}

    def _do_window_state(self, _d: dict[str, Any]) -> dict[str, Any]:
        return {"ok": True, "maximized": self.window.isMaximized()}

    def _do_aegis_hub(self, _d: dict[str, Any]) -> dict[str, Any]:
        QTimer.singleShot(0, self.container.request_return_to_hub)
        return {"ok": True}

    def _do_aegis_switch_app(self, data: dict[str, Any]) -> dict[str, Any]:
        app_id = str(data.get("appId") or "hub").strip().lower() or "hub"
        view_id = str(data.get("viewId") or "").strip()
        QTimer.singleShot(0, lambda: self.container.request_switch_app(app_id, view_id))
        return {"ok": True, "appId": app_id, "viewId": view_id}

    def _do_aegis_settings(self, _d: dict[str, Any]) -> dict[str, Any]:
        QTimer.singleShot(0, self.container.request_open_aegis_settings)
        return {"ok": True}

    def _do_aegis_theme(self, data: dict[str, Any]) -> dict[str, Any]:
        theme_id = str(data.get("theme") or "theme-obsidian").strip() or "theme-obsidian"
        self.window.apply_theme_background(theme_id)
        if getattr(self.window, "_page", None) is not None and getattr(self.window, "_page_loaded", False):
            self.window._page.runJavaScript(
                f"if (window.__aegisSetThemeFromSubApp) window.__aegisSetThemeFromSubApp({json.dumps(theme_id)});"
            )
        return {"ok": True, "theme": theme_id}

    def _do_aegis_quit(self, _d: dict[str, Any]) -> dict[str, Any]:
        QTimer.singleShot(0, self.window.close)
        return {"ok": True}

    def _do_confirm_unsaved(self, _d: dict[str, Any]) -> dict[str, Any]:
        dialog = QMessageBox(self.window)
        dialog.setWindowTitle("Strata Studio")
        dialog.setText(self._tr("¿Guardar cambios antes de salir?", "Save changes before leaving?"))
        save = dialog.addButton(self._tr("Guardar", "Save"), QMessageBox.ButtonRole.AcceptRole)
        discard = dialog.addButton(self._tr("No guardar", "Don't save"), QMessageBox.ButtonRole.DestructiveRole)
        cancel = dialog.addButton(self._tr("Cancelar", "Cancel"), QMessageBox.ButtonRole.RejectRole)
        dialog.setDefaultButton(save)
        dialog.setEscapeButton(cancel)
        dialog.exec()
        choice = "save" if dialog.clickedButton() == save else "discard" if dialog.clickedButton() == discard else "cancel"
        return {"ok": True, "choice": choice}

    def _do_reveal_project(self, data: dict[str, Any]) -> dict[str, Any]:
        path = Path(data.get("path", "")).expanduser().resolve()
        if not path.is_file():
            return {"ok": False, "error": "No se encontró el archivo del proyecto."}
        subprocess.Popen(reveal_command(path))
        return {"ok": True}

    def _do_file_new(self, _d: dict[str, Any]) -> dict[str, Any]:
        PROJECTS_DIR.mkdir(parents=True, exist_ok=True)
        path = PROJECTS_DIR / f"Sin_titulo_{datetime.now():%Y%m%d_%H%M%S}.strata"
        state = store.empty_project()
        store.save(state, path)
        self._set_current(path)
        return {"ok": True, "state": store.state_with_meta(state)}

    def _do_restore_cloud(self, data: dict[str, Any]) -> dict[str, Any]:
        project = {k: v for k, v in data["project"].items() if not k.startswith("_")}
        project = upgrade_project(project)
        PROJECTS_DIR.mkdir(parents=True, exist_ok=True)
        path = PROJECTS_DIR / f"{_slug(project['document'].get('title', 'Manuscrito'), 'Manuscrito')}_nube_{datetime.now():%Y%m%d_%H%M%S_%f}.strata"
        store.save(project, path)
        self._set_current(path)
        return {"ok": True, "state": store.state_with_meta(project)}

    def _do_file_new_template(self, data: dict[str, Any]) -> dict[str, Any]:
        PROJECTS_DIR.mkdir(parents=True, exist_ok=True)
        template_id = (data.get("template_id") or "blanco").strip().lower()
        custom_title = (data.get("title") or "").strip()
        state = store.project_from_template(template_id, custom_title)
        doc_title = (state.get("document") or {}).get("title") or "Proyecto"
        slug_name = _slug(doc_title, f"Proyecto_{template_id}")
        path = PROJECTS_DIR / f"{slug_name}_{datetime.now():%Y%m%d_%H%M%S_%f}.strata"
        store.save(state, path)
        self._set_current(path)
        return {"ok": True, "state": store.state_with_meta(state)}

    def _import_external_path(self, source_path: Path) -> dict[str, Any]:
        try:
            state = import_document_to_project(source_path)
        except (WordImportError, OSError) as exc:
            return {"ok": False, "error": str(exc)}
        PROJECTS_DIR.mkdir(parents=True, exist_ok=True)
        doc_title = (state.get("document") or {}).get("title") or source_path.stem
        base_slug = _slug(doc_title, "Documento_importado")
        target = PROJECTS_DIR / f"{base_slug}.strata"
        counter = 2
        while target.exists():
            target = PROJECTS_DIR / f"{base_slug}_{counter}.strata"
            counter += 1
        store.save(state, target)
        self._set_current(target)
        return {
            "ok": True,
            "imported": True,
            "source_name": source_path.name,
            "state": store.state_with_meta(state),
        }

    def _open_path(self, path: Path) -> dict[str, Any]:
        if not path.exists():
            return {"ok": False, "error": f"No existe el archivo: {path}"}
        if path.suffix.lower() in IMPORTABLE_EXTENSIONS:
            return self._import_external_path(path)
        try:
            state = store.load(path)
        except PasswordRequired:
            password, accepted = QInputDialog.getText(
                self.window,
                self._tr("Strata · Proyecto protegido", "Strata · Protected project"),
                "Contraseña / Password:",
                QLineEdit.EchoMode.Password,
            )
            if not accepted:
                return {"ok": False, "cancelled": True}
            try:
                decoded, context = read_project(path, password=password)
                state = upgrade_project(decoded)
                store.protections[str(path.resolve())] = context
            except ProjectSecurityError as exc:
                return {"ok": False, "error": str(exc)}
        except (ProjectSecurityError, OSError) as exc:
            return {"ok": False, "error": str(exc)}
        self._set_current(path)
        return {"ok": True, "state": store.state_with_meta(state)}

    def _allow_test_path(self) -> bool:
        return os.environ.get("STRATA_ALLOW_TEST_PATHS") == "1" or self.window is None

    def _do_file_open(self, data: dict[str, Any]) -> dict[str, Any]:
        self._bring_front()
        raw_test = data.get("test_path") if self._allow_test_path() else None
        file_path = raw_test or QFileDialog.getOpenFileName(
            self.window,
            self._tr("Abrir proyecto o documento (.strata / .docx)", "Open project or document (.strata / .docx)"),
            str(_start_dir()),
            OPEN_FILTER,
        )[0]
        if not file_path:
            return {"ok": False, "cancelled": True}
        return self._open_path(Path(file_path))

    def _do_file_import_word(self, data: dict[str, Any]) -> dict[str, Any]:
        self._bring_front()
        raw_test = data.get("test_path") if self._allow_test_path() else None
        file_path = raw_test or QFileDialog.getOpenFileName(
            self.window,
            self._tr("Importar documento Word o texto (.docx / .md / .txt)", "Import Word or text document (.docx / .md / .txt)"),
            str(_start_dir()),
            IMPORT_WORD_FILTER,
        )[0]
        if not file_path:
            return {"ok": False, "cancelled": True}
        return self._open_path(Path(file_path))

    def _do_file_open_path(self, data: dict[str, Any]) -> dict[str, Any]:
        return self._open_path(Path(data.get("path", "")))

    def _do_file_save_as(self, data: dict[str, Any]) -> dict[str, Any]:
        self._bring_front()
        payload = data.get("payload") or {}
        title = (payload.get("document") or {}).get("title", "proyecto")
        raw_test = data.get("test_path") if self._allow_test_path() else None
        file_path = raw_test or QFileDialog.getSaveFileName(
            self.window,
            self._tr("Guardar proyecto como...", "Save project as..."),
            str(_start_dir() / f"{_slug(title, 'proyecto')}.strata"),
            PROJECT_FILTER,
        )[0]
        if not file_path:
            return {"ok": False, "cancelled": True}
        path = Path(file_path)
        if path.suffix.lower() not in (".strata", ".json"):
            path = path.with_suffix(".strata")
        context = store.protections.get(str(store.current_path.resolve()))
        if context:
            store.protections[str(path.resolve())] = context
        store.save(payload, path)
        self._set_current(path)
        return {"ok": True, "file_path": str(path), "file_name": path.name}

    def _do_file_backup(self, data: dict[str, Any]) -> dict[str, Any]:
        BACKUPS_DIR.mkdir(parents=True, exist_ok=True)
        path = BACKUPS_DIR / f"{store.current_path.stem}_{datetime.now():%Y%m%d_%H%M%S}.strata"
        context = store.protections.get(str(store.current_path.resolve()))
        if context:
            store.protections[str(path.resolve())] = context
        store.save(data.get("payload") or {}, path)
        return {"ok": True, "file_path": str(path), "file_name": path.name}

    def _do_language(self, data: dict[str, Any]) -> dict[str, Any]:
        language = "en" if data.get("language") == "en" else "es"
        self.container._language = language
        self.container.webview.page().profile().setSpellCheckLanguages(["en-US"] if language == "en" else ["es-ES", "es"])
        return {"ok": True}

    def _do_protect_project(self, data: dict[str, Any]) -> dict[str, Any]:
        path = str(store.current_path.resolve())
        previous = store.protections.get(path)
        if not data.get("remove"):
            require_pro(AuthService(configured_provider()))
            password, accepted = QInputDialog.getText(
                self.window,
                "Strata Pro",
                self._tr("Nueva contraseña (mínimo 8 caracteres). No es recuperable:", "New password (at least 8 characters). It cannot be recovered:"),
                QLineEdit.EchoMode.Password,
            )
            if not accepted:
                return {"ok": False, "cancelled": True}
            confirm, accepted = QInputDialog.getText(
                self.window,
                "Strata Pro",
                self._tr("Repite la contraseña:", "Repeat password:"),
                QLineEdit.EchoMode.Password,
            )
            if not accepted:
                return {"ok": False, "cancelled": True}
            if password != confirm:
                return {"ok": False, "error": "Las contraseñas no coinciden."}
            context = protection(password)
        else:
            context = None
        with store.lock:
            project = store.load()
            if context:
                store.protections[path] = context
            else:
                store.protections.pop(path, None)
            try:
                store.save(project)
            except Exception:
                if previous:
                    store.protections[path] = previous
                else:
                    store.protections.pop(path, None)
                raise
        return {"ok": True, "protected": bool(context)}

    def _do_share_export(self, data: dict[str, Any]) -> dict[str, Any]:
        payload = data.get("project") or store.load()
        path = QFileDialog.getSaveFileName(
            self.window,
            self._tr("Compartir copia para lector beta", "Share beta reader copy"),
            str(_start_dir() / "Proyecto_lector_beta.strata"),
            PROJECT_FILTER,
        )[0]
        if not path:
            return {"ok": False, "cancelled": True}
        target = Path(path).with_suffix(".strata").resolve()
        if target == store.current_path.resolve():
            return {"ok": False, "error": "Elige otro archivo para conservar el proyecto original."}
        packed = share_package(payload)
        temporary = target.with_name(target.name + ".tmp")
        temporary.write_bytes(packed)
        os.replace(temporary, target)
        return {"ok": True, "bytes": len(packed), "file_path": str(target)}

    def _do_pick_image(self, _d: dict[str, Any]) -> dict[str, Any]:
        self._bring_front()
        file_path, _ = QFileDialog.getOpenFileName(
            self.window,
            "Insertar imagen",
            str(_start_dir()),
            "Imágenes (*.png *.jpg *.jpeg *.webp *.gif *.bmp *.svg)",
        )
        if not file_path:
            return {"ok": False, "cancelled": True}
        p = Path(file_path)
        mime = mimetypes.guess_type(str(p))[0] or "image/png"
        b64 = base64.b64encode(p.read_bytes()).decode("ascii")
        return {"ok": True, "data_url": f"data:{mime};base64,{b64}", "name": p.name}

    def _do_file_export(self, data: dict[str, Any]) -> dict[str, Any]:
        self._bring_front()
        fmt = (data.get("format") or "pdf").lower()
        title = data.get("title") or "Documento"
        base_html = clean_export_html(data.get("base_html", ""))
        font_family = data.get("font_family", "Georgia")
        font_size = float(data.get("font_size", 16))
        line_height = float(data.get("line_height", 1.75))

        first = EXPORT_FILTERS.get(fmt, EXPORT_FILTERS["pdf"])
        others = ";;".join(v for v in EXPORT_FILTERS.values() if v != first)
        ext = {"pdf": ".pdf", "doc": ".doc", "docx": ".docx", "html": ".html", "md": ".md", "txt": ".txt"}.get(fmt, ".pdf")
        raw_test = data.get("test_path") if self._allow_test_path() else None
        file_path = raw_test or QFileDialog.getSaveFileName(
            self.window,
            "Exportar texto final (Capa Base)",
            str(_start_dir() / f"{_slug(title, 'Texto_Final')}{ext}"),
            f"{first};;{others}",
        )[0]
        if not file_path:
            return {"ok": False, "cancelled": True}

        out = Path(file_path)
        suffix = out.suffix.lower() or ext
        if not out.suffix:
            out = out.with_suffix(ext)
        page_layout = data.get("page_layout") or {}
        doc_html = build_export_html_doc(base_html, title, font_family, font_size, line_height, page_layout)

        if suffix == ".docx":
            write_docx(out, base_html, font_family, font_size, line_height, page_layout)
            return {"ok": True, "file_path": str(out), "file_name": out.name}
        if suffix == ".pdf":
            ok = self._render_pdf(doc_html, out, page_layout)
            return {"ok": ok, "file_path": str(out), "file_name": out.name, **({} if ok else {"error": "Chromium no pudo generar el PDF"})}

        txt, md = html_to_plain_and_markdown(base_html, title)
        if suffix == ".md":
            out.write_text(md, encoding="utf-8")
        elif suffix in (".html", ".htm", ".doc"):
            out.write_text(doc_html, encoding="utf-8")
        else:
            out.write_text(txt, encoding="utf-8")
        return {"ok": True, "file_path": str(out), "file_name": out.name}

    def _render_pdf(self, html_doc: str, out: Path, page_layout: dict[str, Any] | None = None) -> bool:
        profile = QWebEngineProfile()
        interceptor = _PdfLocalOnlyInterceptor(strata_resource_path("ui/fonts"), profile)
        profile.setUrlRequestInterceptor(interceptor)
        page = QWebEnginePage(profile)
        pdf_settings = page.settings()
        pdf_settings.setAttribute(QWebEngineSettings.WebAttribute.JavascriptEnabled, False)
        pdf_settings.setAttribute(QWebEngineSettings.WebAttribute.LocalContentCanAccessRemoteUrls, False)
        load_loop, pdf_loop = QEventLoop(), QEventLoop()
        result = {"ok": False}
        font_css_path = strata_resource_path("ui/fonts12.css")
        if font_css_path.is_file():
            font_css = re.sub(
                r'url\("/ui/fonts/([^"/]+)"\)',
                lambda m: "url(" + json.dumps((strata_resource_path("ui/fonts") / m[1]).as_uri()) + ")",
                font_css_path.read_text(encoding="utf-8"),
            )
            html_doc = html_doc.replace("</head>", "<style>" + font_css + "</style></head>")

        def on_pdf(_path: str, success: bool) -> None:
            result["ok"] = bool(success)
            pdf_loop.quit()

        page.loadFinished.connect(lambda _ok: load_loop.quit())
        page.pdfPrintingFinished.connect(on_pdf)
        page.setHtml(html_doc, QUrl.fromLocalFile(str(BASE_DIR) + "/"))
        load_loop.exec()
        font_loop = QEventLoop()
        font_poll = QTimer()
        font_poll.timeout.connect(
            lambda: page.runJavaScript(
                "document.fonts.status === 'loaded'",
                QWebEngineScript.ScriptWorldId.ApplicationWorld,
                lambda ready: font_loop.quit() if ready else None,
            )
        )
        font_poll.start(50)
        QTimer.singleShot(3000, font_loop.quit)
        font_loop.exec()
        font_poll.stop()
        normalized = normalize_layout(page_layout)
        margins = normalized["margins"]
        layout = QPageLayout(
            QPageSize(QSizeF(normalized["width_mm"], normalized["height_mm"]), QPageSize.Unit.Millimeter),
            QPageLayout.Orientation.Portrait,
            QMarginsF(margins["left"] * 10, margins["top"] * 10, margins["right"] * 10, margins["bottom"] * 10),
            QPageLayout.Unit.Millimeter,
        )
        page.printToPdf(str(out), layout)
        pdf_loop.exec()
        page.destroyed.connect(profile.deleteLater)
        page.deleteLater()
        return result["ok"] and out.exists()


class StrataBackendBridge(QObject):
    """Puente QWebChannel compatible con window.pyBridge de Strata Studio."""

    def __init__(self, dispatcher: StrataMainThreadDispatcher) -> None:
        super().__init__(dispatcher.container)
        self.d = dispatcher

    def _json(self, action: str, data: dict[str, Any] | None = None) -> str:
        return json.dumps(self.d.call(action, data), ensure_ascii=False)

    @Slot(result=str)
    def getInitialState(self) -> str:
        return json.dumps(store.state_with_meta(store.load()), ensure_ascii=False)

    @Slot(result=str)
    def getConfig(self) -> str:
        return json.dumps(load_config(), ensure_ascii=False)

    @Slot(str, result=str)
    def saveConfig(self, cfg_json: str) -> str:
        return json.dumps({"ok": True, "config": save_config(json.loads(cfg_json))}, ensure_ascii=False)

    @Slot(str, result=str)
    def saveState(self, payload_json: str) -> str:
        try:
            p = store.save(json.loads(payload_json))
            return json.dumps({"ok": True, "file_path": str(p), "file_name": p.name}, ensure_ascii=False)
        except Exception as exc:
            return json.dumps({"ok": False, "error": str(exc)})

    @Slot(result=str)
    def newProject(self) -> str:
        return self._json("file_new")

    @Slot(result=str)
    def openProject(self) -> str:
        return self._json("file_open")

    @Slot(result=str)
    def importWordDocument(self) -> str:
        return self._json("file_import_word")

    @Slot(str, result=str)
    def saveProjectAs(self, payload_json: str) -> str:
        return self._json("file_save_as", {"payload": json.loads(payload_json)})

    @Slot(str, result=str)
    def backupProject(self, payload_json: str) -> str:
        return self._json("file_backup", {"payload": json.loads(payload_json)})

    @Slot(str, str, result=str)
    def exportDocument(self, fmt: str, payload_json: str) -> str:
        data = json.loads(payload_json)
        data["format"] = fmt
        return self._json("file_export", data)

    @Slot(result=str)
    def pickImageFile(self) -> str:
        return self._json("pick_image")

    @Slot()
    def minimizeWindow(self) -> None:
        self.d.call("window_minimize")

    @Slot(result=str)
    def toggleMaximizeWindow(self) -> str:
        return self._json("window_maximize_toggle")

    @Slot()
    def closeWindow(self) -> None:
        self.d.call("window_close")

    @Slot()
    def startWindowDrag(self) -> None:
        self.d.call("window_drag")

    @Slot(str, result=str)
    def revealProject(self, path: str) -> str:
        return self._json("reveal_project", {"path": path})

    @Slot(bool)
    def setDirty(self, dirty: bool) -> None:
        self.d.container.set_dirty(bool(dirty))

    @Slot(str)
    def setDocTitle(self, title: str) -> None:
        self.d.container.set_doc_title(str(title or ""))

    @Slot(bool)
    def finishClose(self, accepted: bool) -> None:
        self.d.container.on_finish_close(bool(accepted))

    @Slot(result=str)
    def returnToHub(self) -> str:
        return self._json("aegis_hub")

    @Slot(result=str)
    def quickToggleAegis(self) -> str:
        host = getattr(self.d.container, "host_window", None)
        if host is not None and hasattr(host, "quick_toggle_strata"):
            try:
                res = host.quick_toggle_strata()
                return json.dumps({"ok": True, **res}, ensure_ascii=False)
            except Exception as exc:
                return json.dumps({"ok": False, "error": str(exc)}, ensure_ascii=False)
        return self._json("aegis_hub")

    @Slot(str, str, result=str)
    def switchAegisApp(self, app_id: str, view_id: str = "") -> str:
        return self._json("aegis_switch_app", {"appId": app_id, "viewId": view_id})

    @Slot(result=str)
    def openAegisSettings(self) -> str:
        return self._json("aegis_settings")

    @Slot(str, result=str)
    def setAegisTheme(self, theme_id: str) -> str:
        return self._json("aegis_theme", {"theme": theme_id})

    @Slot(result=str)
    def quitApp(self) -> str:
        return self._json("aegis_quit")


class _HeaderDragBar(QWidget):
    """Barra superior con arrastre nativo para la ventana sin marco de AEGIS."""

    def __init__(self, host_window: QMainWindow, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self._host_window = host_window

    def mousePressEvent(self, event) -> None:
        if event.button() == Qt.MouseButton.LeftButton:
            handle = self._host_window.windowHandle()
            if handle and not self._host_window.isMaximized() and not self._host_window.isFullScreen():
                handle.startSystemMove()
        super().mousePressEvent(event)

    def mouseDoubleClickEvent(self, event) -> None:
        if event.button() == Qt.MouseButton.LeftButton:
            if self._host_window.isFullScreen():
                super().mouseDoubleClickEvent(event)
                return
            if self._host_window.isMaximized():
                self._host_window.showNormal()
            else:
                self._host_window.showMaximized()
        super().mouseDoubleClickEvent(event)


class StrataEmbeddedWidget(QWidget):
    """Contenedor integrado de Strata Studio dentro del QStackedWidget de AEGIS."""

    back_to_hub_requested = Signal()
    open_aegis_settings_requested = Signal()
    switch_app_requested = Signal(str, str)

    def __init__(
        self,
        host_window: QMainWindow,
        logger: Any = None,
        initial_theme_id: str = "theme-obsidian",
        initial_bg: str = "#0C0C0E",
        parent: QWidget | None = None,
        initial_file: str | Path | None = None,
    ) -> None:
        super().__init__(parent)
        self.host_window = host_window
        self._logger = logger
        self._dirty = False
        self._doc_title = ""
        self._theme_id = str(initial_theme_id or "theme-obsidian")
        self._canvas_bg = str(initial_bg or "#0C0C0E")
        self._active = True
        self._studio_name = load_config().get("studio_name") or "Strata Studio"
        self._language = load_config().get("language", "es")
        self._icon_style = "vivid"
        self._host_strata_prefs: dict[str, Any] = {}
        self._sync_host_prefs_from_storage()
        self._close_callback: Callable[[bool], None] | None = None
        self._loaded = False
        self._pending_open_path: Path | None = None
        self.setAttribute(Qt.WidgetAttribute.WA_StyledBackground, True)

        if initial_file:
            try:
                cand = Path(initial_file).expanduser().resolve()
                if cand.is_file():
                    store.opened_from_cli = True
                    if cand.suffix.lower() in IMPORTABLE_EXTENSIONS:
                        self._pending_open_path = cand
                    else:
                        store.current_path = cand
                        set_last_file(cand)
            except Exception as exc:  # noqa: BLE001
                if self._logger:
                    self._logger.warning("No se pudo preparar archivo inicial '%s': %s", initial_file, exc)

        dict_dir = strata_resource_path("qtwebengine_dictionaries")
        if dict_dir.is_dir():
            os.environ.setdefault("QTWEBENGINE_DICTIONARIES_PATH", str(dict_dir))

        self._initialize_store()

        root_layout = QVBoxLayout(self)
        root_layout.setContentsMargins(0, 0, 0, 0)
        root_layout.setSpacing(0)

        self._top_bar = _HeaderDragBar(host_window, self)
        self._top_bar.setObjectName("strataEmbedTopBar")
        self._top_bar.setFixedHeight(40)
        bar_layout = QHBoxLayout(self._top_bar)
        bar_layout.setContentsMargins(12, 0, 0, 0)
        bar_layout.setSpacing(8)

        self._btn_hub = QPushButton("← Hub Apex", self._top_bar)
        self._btn_hub.setObjectName("strataHubBackBtn")
        self._btn_hub.setCursor(Qt.CursorShape.PointingHandCursor)
        self._btn_hub.clicked.connect(self.request_return_to_hub)
        bar_layout.addWidget(self._btn_hub)

        self._brand_badge = QLabel("STRATA STUDIO", self._top_bar)
        self._brand_badge.setObjectName("strataBrandBadge")
        bar_layout.addWidget(self._brand_badge)

        self._title_label = QLabel("Manuscrito", self._top_bar)
        self._title_label.setObjectName("strataEmbedTitle")
        bar_layout.addWidget(self._title_label)

        bar_layout.addStretch(1)

        self._btn_min = QPushButton("—", self._top_bar)
        self._btn_max = QPushButton("□", self._top_bar)
        self._btn_close = QPushButton("×", self._top_bar)
        self._btn_min.setObjectName("strataWinBtn")
        self._btn_max.setObjectName("strataWinBtn")
        self._btn_close.setObjectName("strataWinCloseBtn")
        for btn in (self._btn_min, self._btn_max, self._btn_close):
            btn.setFixedSize(38, 40)
            btn.setCursor(Qt.CursorShape.PointingHandCursor)
        self._btn_min.clicked.connect(self.host_window.showMinimized)
        self._btn_max.clicked.connect(
            lambda: self.host_window.showNormal() if self.host_window.isMaximized() else self.host_window.showMaximized()
        )
        self._btn_close.clicked.connect(self.host_window.close)
        bar_layout.addWidget(self._btn_min)
        bar_layout.addWidget(self._btn_max)
        bar_layout.addWidget(self._btn_close)

        self._top_bar.setVisible(False)
        root_layout.addWidget(self._top_bar)

        self.dispatcher = StrataMainThreadDispatcher(self)
        self._api_token = secrets.token_urlsafe(24)
        self._httpd, self._port = start_local_server_with_handle(
            lambda action, data: self.dispatcher.call(action, data),
            cloud_manager=lambda: getattr(getattr(self.host_window, "_bridge", None), "_cloud", None),
            auth_token=self._api_token,
        )
        self.destroyed.connect(self._shutdown_server)
        self._server_url = f"http://127.0.0.1:{self._port}/"
        self._cloud_session: dict[str, Any] = self._resolve_host_cloud_session()

        realtime_host = ""
        try:
            from urllib.parse import urlparse

            supa_url = str(self._cloud_session.get("supabase_url") or "")
            if supa_url:
                realtime_host = (urlparse(supa_url).hostname or "").lower()
        except Exception:
            realtime_host = ""

        self._profile = QWebEngineProfile("StrataEmbeddedProfile", self)
        self._interceptor = _StrataLoopbackInterceptor(self._port, self._profile, realtime_host=realtime_host)
        self._profile.setUrlRequestInterceptor(self._interceptor)
        self._profile.setSpellCheckEnabled(True)
        self._profile.setSpellCheckLanguages(["es-ES", "es"] if self._language != "en" else ["en-US"])
        self._profile.downloadRequested.connect(self._on_download_requested)

        self._page = _StrataLockedPage(self._profile, self._port, logger=self._logger, parent=self)
        self._page.setBackgroundColor(QColor(self._canvas_bg))
        settings = self._page.settings()
        settings.setAttribute(QWebEngineSettings.WebAttribute.JavascriptCanAccessClipboard, True)
        settings.setAttribute(QWebEngineSettings.WebAttribute.JavascriptCanPaste, True)
        settings.setAttribute(QWebEngineSettings.WebAttribute.ShowScrollBars, True)

        self.dispatcher_bridge = StrataBackendBridge(self.dispatcher)
        self.channel = QWebChannel(self._page)
        self.channel.registerObject("pyBridge", self.dispatcher_bridge)
        self._page.setWebChannel(self.channel)

        channel_source = QFile(":/qtwebchannel/qwebchannel.js")
        if channel_source.open(QIODevice.OpenModeFlag.ReadOnly):
            channel_script = QWebEngineScript()
            channel_script.setName("strata-webchannel")
            channel_script.setInjectionPoint(QWebEngineScript.InjectionPoint.DocumentCreation)
            channel_script.setWorldId(QWebEngineScript.ScriptWorldId.MainWorld)
            channel_script.setSourceCode(bytes(channel_source.readAll()).decode("utf-8"))
            channel_source.close()
            self._page.scripts().insert(channel_script)

        platform_script = QWebEngineScript()
        platform_script.setName("strata-platform")
        platform_script.setInjectionPoint(QWebEngineScript.InjectionPoint.DocumentCreation)
        platform_script.setWorldId(QWebEngineScript.ScriptWorldId.MainWorld)
        desktop_payload = {
            "platform": sys.platform,
            "nativeFrame": True,
            "embeddedInAegis": True,
            "apiToken": self._api_token,
            "aegisTheme": self._theme_id,
            "aegisLanguage": self._language,
            "aegisIconStyle": self._icon_style,
            "aegisCanvasBg": self._canvas_bg,
            "aegisStrataPrefs": self._build_host_state_payload(),
            "aegisCloudSession": self._cloud_session,
        }
        platform_script.setSourceCode(
            "window.strataDesktop = "
            + json.dumps(desktop_payload)
            + ";window.__aegisCloudSession = window.strataDesktop.aegisCloudSession || null;"
            + ";(function(d){"
            + "function applyEarly(root){"
            + "if(!root)return;"
            + "root.dataset.aegisTheme=d.aegisTheme;"
            + "root.classList.toggle('aegis-theme-frosted',d.aegisTheme==='theme-frosted');"
            + "root.lang=d.aegisLanguage==='en'?'en':'es';"
            + "if(d.aegisCanvasBg)root.style.backgroundColor=d.aegisCanvasBg;"
            + "}"
            + "applyEarly(document.documentElement);"
            + "document.addEventListener('readystatechange',function(){applyEarly(document.documentElement);});"
            + "document.addEventListener('DOMContentLoaded',function(){"
            + "applyEarly(document.documentElement);"
            + "if(!document.body)return;"
            + "document.body.dataset.platform=d.platform;"
            + "document.body.dataset.nativeFrame='true';"
            + "document.body.dataset.aegisTheme=d.aegisTheme;"
            + "document.body.dataset.iconStyle=d.aegisIconStyle;"
            + "document.body.classList.toggle('aegis-theme-frosted',d.aegisTheme==='theme-frosted');"
            + "document.body.classList.toggle('icons-translucent',d.aegisIconStyle==='translucent');"
            + "document.body.classList.toggle('icons-vivid',d.aegisIconStyle!=='translucent');"
            + "if(window.__strataApplyHostState)window.__strataApplyHostState(d.aegisStrataPrefs||{});"
            + "});"
            + "})(window.strataDesktop);"
        )
        self._page.scripts().insert(platform_script)

        self.webview = QWebEngineView(self)
        self.webview.setAttribute(Qt.WidgetAttribute.WA_AcceptTouchEvents, False)
        self.webview.setAutoFillBackground(True)
        self.webview.setContextMenuPolicy(Qt.ContextMenuPolicy.NoContextMenu)
        self.webview.setStyleSheet(f"background-color: {self._canvas_bg}; border: none;")
        self.webview.setPage(self._page)
        self.webview.loadFinished.connect(self._on_load_finished)
        root_layout.addWidget(self.webview, 1)
        self._last_injected_cloud_fp: tuple[bool, str, str, str] | None = None

        if not ICON_FILE.exists() and not BUNDLED_ICON_FILE.exists():
            try:
                generate_app_icon(ICON_FILE)
            except Exception:
                pass

        self.apply_theme(
            self._canvas_bg,
            is_light=self._theme_id in (
                "theme-daylight",
                "theme-sepia",
                "theme-slate-hybrid",
                "theme-arctic-frost",
                "theme-sand-mauve",
                "theme-mint-sage",
            ),
            theme_id=self._theme_id,
        )
        self.update_title()
        self.webview.load(QUrl(self._server_url))

    def _initialize_store(self) -> None:
        if not store.opened_from_cli:
            last = load_config().get("last_file")
            if last and Path(last).exists():
                store.current_path = Path(last)
        elif self._pending_open_path is not None and self._pending_open_path.suffix.lower() in IMPORTABLE_EXTENSIONS:
            return
        try:
            store.load()
        except PasswordRequired:
            while True:
                password, accepted = QInputDialog.getText(
                    self.host_window,
                    "Strata · Proyecto protegido",
                    "Contraseña / Password:",
                    QLineEdit.EchoMode.Password,
                )
                if not accepted:
                    break
                try:
                    _, context = read_project(store.current_path, password=password)
                    store.protections[str(store.current_path.resolve())] = context
                    break
                except ProjectSecurityError as exc:
                    QMessageBox.warning(self.host_window, "Strata Studio", str(exc))
        except Exception as exc:
            if self._logger:
                self._logger.warning("No se pudo abrir proyecto inicial de Strata: %s", exc)

    def _trigger_js_open_path(self, target: Path) -> None:
        if not hasattr(self, "_page") or self._page is None:
            return
        target_js = json.dumps(str(target))
        js = (
            "(function(targetPath){"
            "  var attempts = 0;"
            "  function tryOpen(){"
            "    if (typeof openRecentProject === 'function' && !document.body.classList.contains('booting')) {"
            "      Promise.resolve(openRecentProject(targetPath)).finally(function(){"
            "        if (typeof closeHomeScreen === 'function') closeHomeScreen();"
            "        document.body.classList.remove('home-open', 'aegis-on-home');"
            "      });"
            "      return;"
            "    }"
            "    if (++attempts < 60) setTimeout(tryOpen, 100);"
            "  }"
            "  tryOpen();"
            f"}})({target_js});"
        )
        self._page.runJavaScript(js)

    def open_project_file(self, file_path: str | Path) -> dict[str, Any]:
        """Abre directamente un proyecto .strata o documento soportado dentro de Strata Studio."""
        try:
            target = Path(file_path).expanduser().resolve()
        except Exception as exc:  # noqa: BLE001
            return {"ok": False, "error": str(exc)}
        if not target.is_file():
            return {"ok": False, "error": f"No existe el archivo: {target}"}
        store.opened_from_cli = True
        if self._loaded:
            self._pending_open_path = None
            self._trigger_js_open_path(target)
            return {"ok": True, "path": str(target), "deferred": False}
        self._pending_open_path = target
        if target.suffix.lower() not in IMPORTABLE_EXTENSIONS:
            store.current_path = target
            set_last_file(target)
            self.update_title()
        return {"ok": True, "path": str(target), "deferred": True}

    def _sync_host_prefs_from_storage(self) -> None:
        """Sincroniza idioma, estilo de iconos y preferencias Strata desde la configuración del host AEGIS."""
        storage = getattr(self.host_window, "_storage", None)
        if storage is None or not hasattr(storage, "load_config"):
            return
        try:
            cfg = storage.load_config() or {}
        except Exception:
            return
        if not isinstance(cfg, dict):
            return
        ui_prefs = cfg.get("ui_prefs") or {}
        try:
            from core.bridge import DEFAULT_STRATA_PREFS

            base_prefs: dict[str, Any] = dict(DEFAULT_STRATA_PREFS)
        except Exception:
            base_prefs = {}
        raw_strata = cfg.get("strata_prefs")
        strata_prefs = {**base_prefs, **(raw_strata if isinstance(raw_strata, dict) else {})}
        lang = ui_prefs.get("language") or strata_prefs.get("language")
        if lang in ("es", "en"):
            self._language = lang
            strata_prefs["language"] = lang
        icon_style = ui_prefs.get("icon_style")
        if icon_style in ("vivid", "translucent"):
            self._icon_style = icon_style
        self._host_strata_prefs = strata_prefs

    def _build_host_state_payload(self) -> dict[str, Any]:
        payload = dict(self._host_strata_prefs)
        payload["theme"] = self._theme_id
        payload["icon_style"] = self._icon_style
        payload["language"] = "en" if self._language == "en" else "es"
        payload["canvas_bg"] = self._canvas_bg
        return payload

    def _push_host_state_to_js(self) -> None:
        if not self._loaded or not hasattr(self, "_page") or self._page is None:
            return
        payload = self._build_host_state_payload()
        payload_js = json.dumps(payload)
        theme_js = json.dumps(self._theme_id)
        self._page.runJavaScript(
            f"if (window.strataDesktop) Object.assign(window.strataDesktop, {{aegisTheme: {theme_js}, aegisLanguage: {json.dumps(payload['language'])}, aegisIconStyle: {json.dumps(payload['icon_style'])}, aegisCanvasBg: {json.dumps(self._canvas_bg)}, aegisStrataPrefs: {payload_js}}});"
            f"if (window.__aegisSyncTheme) window.__aegisSyncTheme({theme_js});"
            f"if (window.__aegisApplyStrataPrefs) window.__aegisApplyStrataPrefs({payload_js});"
            f"if (window.__strataApplyHostState) window.__strataApplyHostState({payload_js});"
        )

    def apply_host_prefs(self, prefs: dict[str, Any] | None) -> None:
        """Actualiza preferencias del host AEGIS (idioma, estilo de iconos, preferencias Strata) y las aplica en vivo."""
        if not isinstance(prefs, dict):
            return
        if prefs.get("language") in ("es", "en"):
            self._language = str(prefs["language"])
            self._host_strata_prefs["language"] = self._language
            if hasattr(self, "_profile") and self._profile is not None:
                self._profile.setSpellCheckLanguages(["en-US"] if self._language == "en" else ["es-ES", "es"])
        if prefs.get("icon_style") in ("vivid", "translucent"):
            self._icon_style = str(prefs["icon_style"])
        for key in (
            "animations",
            "uiMode",
            "paperMode",
            "liveSpell",
            "paperFont",
            "lineHeight",
            "defaultPaper",
            "defaultMargin",
            "autoPagination",
            "defaultViewMode",
            "fontSize",
            "defaultZoom",
            "showHomeOnStartup",
            "sanitizePaste",
            "emDash",
            "sceneDivider",
            "autosaveEnabled",
            "streakGoalWords",
        ):
            if key in prefs:
                self._host_strata_prefs[key] = prefs[key]
        if hasattr(self, "_profile") and self._profile is not None:
            self._profile.setSpellCheckEnabled(bool(self._host_strata_prefs.get("liveSpell", True)))
        self._push_host_state_to_js()

    def _resolve_host_cloud_session(self) -> dict[str, Any]:
        bridge = getattr(self.host_window, "_bridge", None)
        cloud_mgr = getattr(bridge, "_cloud", None)
        if cloud_mgr is not None and hasattr(cloud_mgr, "get_strata_session_payload"):
            try:
                return cloud_mgr.get_strata_session_payload(fast_only=True)
            except Exception:
                pass
        return {"authenticated": False, "user": None, "access_token": "", "plan_tier": "free"}

    def inject_cloud_session(self, session_payload: dict[str, Any] | None = None, *, force: bool = False) -> None:
        """Inyecta la sesión autenticada en Strata únicamente cuando cambia el estado real de autenticación."""
        payload = session_payload if isinstance(session_payload, dict) else self._resolve_host_cloud_session()
        fp = (
            bool(payload.get("authenticated")),
            str((payload.get("user") or {}).get("id") or ""),
            str(payload.get("access_token") or ""),
            str(payload.get("plan_tier") or "free"),
        )
        self._cloud_session = payload
        if not self._loaded or not hasattr(self, "_page") or self._page is None:
            return
        if not force and getattr(self, "_last_injected_cloud_fp", None) == fp:
            return
        self._last_injected_cloud_fp = fp
        payload_js = json.dumps(payload, ensure_ascii=False)
        self._page.runJavaScript(
            f"window.__aegisCloudSession = {payload_js};"
            f"if (window.strataDesktop) window.strataDesktop.aegisCloudSession = {payload_js};"
            f"if (window.__aegisInjectCloudSession) window.__aegisInjectCloudSession({payload_js});"
        )

    def _on_load_finished(self, ok: bool) -> None:
        self._loaded = bool(ok)
        if self._loaded:
            self._sync_host_prefs_from_storage()
            if hasattr(self, "_profile") and self._profile is not None:
                self._profile.setSpellCheckLanguages(["en-US"] if self._language == "en" else ["es-ES", "es"])
                self._profile.setSpellCheckEnabled(bool(self._host_strata_prefs.get("liveSpell", True)))
            self._push_host_state_to_js()
            self.inject_cloud_session(self._resolve_host_cloud_session(), force=True)
            self._page.runJavaScript(
                f"if (window.__aegisSetEmbeddedActive) window.__aegisSetEmbeddedActive({json.dumps(self._active)});"
            )
            if self._pending_open_path is not None:
                pending = self._pending_open_path
                self._pending_open_path = None
                self._trigger_js_open_path(pending)
            elif store.opened_from_cli:
                self._page.runJavaScript(
                    "(function(){"
                    "  var tries = 0;"
                    "  function ensureEditor(){"
                    "    if (!document.body.classList.contains('booting')) {"
                    "      if (typeof closeHomeScreen === 'function') closeHomeScreen();"
                    "      document.body.classList.remove('home-open', 'aegis-on-home');"
                    "      return;"
                    "    }"
                    "    if (++tries < 50) setTimeout(ensureEditor, 80);"
                    "  }"
                    "  ensureEditor();"
                    "})();"
                )

    def set_active(self, active: bool) -> None:
        self._active = bool(active)
        if self._loaded:
            if self._active:
                self.inject_cloud_session(self._resolve_host_cloud_session())
            self._page.runJavaScript(
                f"if (window.__aegisSetEmbeddedActive) window.__aegisSetEmbeddedActive({json.dumps(self._active)});"
            )

    def set_dirty(self, dirty: bool) -> None:
        self._dirty = bool(dirty)
        self.host_window.setWindowModified(self._dirty)
        self.update_title()

    def set_doc_title(self, title: str) -> None:
        clean = str(title or "").strip()[:120]
        if clean:
            self._doc_title = clean
            self.update_title()

    def update_title(self) -> None:
        marker = " •" if self._dirty else ""
        fname = self._doc_title or (store.current_path.name if store.current_path else "Manuscrito")
        self._title_label.setText(f"{fname}{marker}")

    def get_session_info(self) -> dict[str, Any]:
        fname = store.current_path.name if store.current_path else ""
        fpath = str(store.current_path.resolve()) if store.current_path else ""
        return {
            "loaded": bool(self._loaded),
            "active": bool(self._active),
            "dirty": bool(self._dirty),
            "file_name": fname,
            "file_path": fpath,
            "doc_title": self._doc_title or fname or "Manuscrito",
        }

    def apply_theme(self, canvas_bg: str, is_light: bool = False, theme_id: str | None = None) -> None:
        if theme_id:
            self._theme_id = str(theme_id)
        bg = str(canvas_bg or self._canvas_bg or "#0C0C0E")
        self._canvas_bg = bg
        qbg = QColor(bg)
        pal = self.palette()
        pal.setColor(QPalette.ColorRole.Window, qbg)
        pal.setColor(QPalette.ColorRole.Base, qbg)
        self.setAutoFillBackground(True)
        self.setPalette(pal)
        self.setStyleSheet(f"background-color: {bg};")
        if hasattr(self, "_page") and self._page is not None:
            self._page.setBackgroundColor(qbg)
        if hasattr(self, "webview") and self.webview is not None:
            self.webview.setPalette(pal)
            self.webview.setStyleSheet(f"background-color: {bg}; border: none;")

        theme_bars = {
            "theme-obsidian": ("#0B0C0F", "#F4F6F9", "#8E98A8", "rgba(255,255,255,0.08)", "rgba(56,189,248,0.14)", "rgba(56,189,248,0.24)"),
            "theme-dusk": ("#21252E", "#EDF2F7", "#98A5B8", "rgba(237,242,247,0.10)", "rgba(96,165,250,0.16)", "rgba(96,165,250,0.26)"),
            "theme-daylight": ("#E3DFD6", "#1C232D", "#4C5563", "rgba(28,35,45,0.12)", "rgba(15,118,110,0.10)", "rgba(15,118,110,0.20)"),
            "theme-sepia": ("#E6DEC9", "#2A211B", "#5C4B3E", "rgba(42,33,27,0.14)", "rgba(139,69,19,0.12)", "rgba(139,69,19,0.22)"),
            "theme-victorian": ("#16100D", "#F5EBD6", "#A49173", "rgba(212,175,55,0.20)", "rgba(212,175,55,0.15)", "rgba(212,175,55,0.28)"),
            "theme-synthwave": ("#0D051C", "#F4F0FF", "#9384BF", "rgba(0,240,255,0.20)", "rgba(0,240,255,0.14)", "rgba(255,46,147,0.26)"),
            "theme-linen": ("#0D0E11", "#ECEFF4", "#A6B0C0", "rgba(236,239,244,0.10)", "rgba(212,85,98,0.16)", "rgba(212,85,98,0.28)"),
            "theme-aurora": ("#13070D", "#FFF1F4", "#D49AA8", "rgba(251,55,88,0.24)", "rgba(251,55,88,0.16)", "rgba(255,107,107,0.28)"),
            "theme-frosted": ("#080C15", "#F1F5F9", "#94A3B8", "rgba(186,230,253,0.18)", "rgba(56,189,248,0.16)", "rgba(56,189,248,0.28)"),
            "theme-midnight-cyan": ("#050E17", "#F0F9FF", "#7AA6C4", "rgba(34,211,238,0.22)", "rgba(34,211,238,0.16)", "rgba(34,211,238,0.30)"),
            "theme-slate-hybrid": ("#16243B", "#F8FAFC", "#BAE6FD", "rgba(56,189,248,0.28)", "rgba(14,165,233,0.18)", "rgba(14,165,233,0.32)"),
            "theme-slate-hybrid-dark": ("#152030", "#EDF4FC", "#93C5FD", "rgba(125,211,252,0.26)", "rgba(56,189,248,0.18)", "rgba(56,189,248,0.30)"),
            "theme-arctic-frost": ("#DCE6F0", "#0F172A", "#475569", "rgba(15,41,66,0.14)", "rgba(6,182,212,0.14)", "rgba(6,182,212,0.24)"),
            "theme-obsidian-gold": ("#0D0C0A", "#F5EFE6", "#A89B86", "rgba(229,184,105,0.22)", "rgba(229,184,105,0.16)", "rgba(229,184,105,0.30)"),
            "theme-sand-mauve": ("#E5DFDC", "#2E252D", "#6F626E", "rgba(142,122,142,0.22)", "rgba(142,122,142,0.15)", "rgba(142,122,142,0.28)"),
            "theme-mint-sage": ("#BACFC2", "#122920", "#527765", "rgba(16,185,129,0.22)", "rgba(16,185,129,0.14)", "rgba(16,185,129,0.26)"),
            "theme-noir-violet": ("#09060F", "#F5F0FF", "#A78BFA", "rgba(168,85,247,0.26)", "rgba(168,85,247,0.18)", "rgba(168,85,247,0.30)"),
            "theme-forest-dark": ("#07120D", "#ECFDF5", "#6EE7B7", "rgba(52,211,153,0.24)", "rgba(52,211,153,0.16)", "rgba(52,211,153,0.28)"),
            "theme-toolnova": ("#050811", "#F0F6FF", "#60A5FA", "rgba(29,78,216,0.34)", "rgba(37,99,235,0.18)", "rgba(56,189,248,0.32)"),
            "theme-nexora": ("#070B14", "#EFF6FF", "#7DD3FC", "rgba(56,189,248,0.30)", "rgba(14,165,233,0.16)", "rgba(56,189,248,0.28)"),
        }
        if self._theme_id in theme_bars:
            bar_bg, fg, sub, border, btn_bg, btn_hover = theme_bars[self._theme_id]
        elif is_light:
            bar_bg, fg, sub, border, btn_bg, btn_hover = "#E5E0D5", "#1D1E22", "#5A5D66", "rgba(0,0,0,0.12)", "rgba(0,0,0,0.06)", "rgba(0,0,0,0.12)"
        else:
            bar_bg, fg, sub, border, btn_bg, btn_hover = bg, "#ECEEF2", "#8B93A4", "rgba(255,255,255,0.09)", "rgba(255,255,255,0.07)", "rgba(255,255,255,0.15)"

        self._top_bar.setStyleSheet(
            f"""
            QWidget#strataEmbedTopBar {{
                background-color: {bar_bg};
                border-bottom: 1px solid {border};
            }}
            QLabel#strataBrandBadge {{
                color: {sub};
                font-size: 10px;
                font-weight: 700;
                letter-spacing: 1.2px;
                padding: 3px 8px;
                border: 1px solid {border};
                border-radius: 5px;
                background-color: transparent;
            }}
            QLabel#strataEmbedTitle {{
                color: {fg};
                font-weight: 600;
                font-size: 12px;
            }}
            QPushButton#strataHubBackBtn {{
                background-color: {btn_bg};
                color: {fg};
                border: 1px solid {border};
                border-radius: 7px;
                padding: 4px 11px;
                font-size: 12px;
                font-weight: 600;
            }}
            QPushButton#strataHubBackBtn:hover {{
                background-color: {btn_hover};
            }}
            QPushButton#strataWinBtn {{
                background: transparent;
                color: {sub};
                border: none;
                border-radius: 0px;
                font-size: 13px;
            }}
            QPushButton#strataWinBtn:hover {{
                background-color: {btn_hover};
                color: {fg};
            }}
            QPushButton#strataWinCloseBtn {{
                background: transparent;
                color: {sub};
                border: none;
                border-radius: 0px;
                font-size: 15px;
            }}
            QPushButton#strataWinCloseBtn:hover {{
                background-color: #DC2626;
                color: #FFFFFF;
            }}
            """
        )
        if self._loaded and hasattr(self, "_page") and self._page is not None:
            self._push_host_state_to_js()

    def request_return_to_hub(self) -> None:
        self.back_to_hub_requested.emit()

    def request_switch_app(self, app_id: str, view_id: str = "") -> None:
        self.switch_app_requested.emit(str(app_id or "hub"), str(view_id or ""))

    def request_open_aegis_settings(self) -> None:
        self.open_aegis_settings_requested.emit()

    def request_safe_close(self, on_finished: Callable[[bool], None]) -> bool:
        """Pide a Strata validar/guardar cambios pendientes antes de cerrar AEGIS."""
        if not self._loaded or self._close_callback is not None:
            return False
        self._close_callback = on_finished

        def _on_js(started: Any) -> None:
            if not started:
                cb = self._close_callback
                self._close_callback = None
                if cb:
                    cb(True)

        self.webview.page().runJavaScript(
            "Boolean(window.__strataRequestClose && window.__strataRequestClose())",
            0,
            _on_js,
        )
        return True

    def on_finish_close(self, accepted: bool) -> None:
        cb = self._close_callback
        self._close_callback = None
        if cb:
            cb(bool(accepted))

    @Slot(QWebEngineDownloadRequest)
    def _on_download_requested(self, download: QWebEngineDownloadRequest) -> None:
        suggested = download.downloadFileName() or "documento.strata"
        file_path, _ = QFileDialog.getSaveFileName(
            self.host_window,
            "Guardar archivo en tu PC",
            str(_start_dir() / suggested),
            "Todos los archivos (*.*)",
        )
        if not file_path:
            download.cancel()
            return
        target = Path(file_path)
        download.setDownloadDirectory(str(target.parent))
        download.setDownloadFileName(target.name)
        download.accept()

    def _shutdown_server(self) -> None:
        httpd = getattr(self, "_httpd", None)
        if httpd is None:
            return
        self._httpd = None
        try:
            httpd.shutdown()
            httpd.server_close()
        except Exception:
            pass

    def cleanup(self) -> None:
        self._shutdown_server()
