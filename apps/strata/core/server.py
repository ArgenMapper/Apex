"""Servidor HTTP local: sirve la carpeta ui/ y expone la segunda vía (/api/...) hacia el backend."""

import hmac
import json
import mimetypes
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Callable
from urllib.parse import unquote, urlparse
from .auth import AuthService, configured_provider
from .spellcheck import spell_engine

from .storage import (
    UI_DIR,
    delete_recent_project_from_disk,
    delete_recent_projects_from_disk_batch,
    duplicate_recent_project,
    get_recent_projects,
    get_templates_catalog,
    load_config,
    remove_recent_project,
    remove_recent_projects_batch,
    rename_recent_project,
    save_config,
    store,
    toggle_pin_recent_project,
)

# Rutas que requieren el hilo principal de Qt (diálogos nativos, ventana, PDF)
ACTION_ROUTES = {
    '/api/security/protect': 'protect_project',
    '/api/share/export': 'share_export',
    '/api/language': 'language',
    '/api/window/brand':'window_brand',
    "/api/update": "quick_update",
    "/api/speech": "speech",
    "/api/confirm-unsaved": "confirm_unsaved",
    "/api/file/reveal": "reveal_project",
    "/api/file/new": "file_new",
    "/api/file/new-template": "file_new_template",
    "/api/file/open": "file_open",
    "/api/file/import-word": "file_import_word",
    "/api/file/open-recent": "file_open_path",
    "/api/file/save-as": "file_save_as",
    "/api/file/backup": "file_backup",
    "/api/file/export": "file_export",
    "/api/file/pick-image": "pick_image",
    "/api/window/minimize": "window_minimize",
    "/api/window/maximize": "window_maximize_toggle",
    "/api/window/close": "window_close",
    "/api/window/drag": "window_drag",
    "/api/window/state": "window_state",
    "/api/window/fullscreen": "window_fullscreen",
    "/api/aegis/hub": "aegis_hub",
    "/api/aegis/settings": "aegis_settings",
    "/api/aegis/theme": "aegis_theme",
    "/api/aegis/quit": "aegis_quit",
}

mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("text/css", ".css")

MAX_BODY_BYTES = 50 * 1024 * 1024


def make_handler(
    dispatch: Callable[[str, dict], dict],
    auth_provider=None,
    cloud_manager=None,
    auth_token: str = "",
):
    auth = AuthService(auth_provider or configured_provider())
    from .cloud import CloudBackups
    cloud = CloudBackups(auth.provider)
    from .social import SocialService
    social = SocialService(auth.provider)

    _fallback_cloud = None

    def _get_cloud_manager():
        nonlocal _fallback_cloud
        resolved = cloud_manager() if callable(cloud_manager) else cloud_manager
        if resolved is not None:
            return resolved
        if _fallback_cloud is None:
            from core.cloud_auth import AegisCloudManager
            from core.storage import LocalJsonBackend
            backend = LocalJsonBackend()
            backend.initialize()
            _fallback_cloud = AegisCloudManager(backend)
        return _fallback_cloud
    class LocalAPIHandler(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args) -> None:  # silencio en consola
            pass

        def _valid_host(self) -> bool:
            return self.headers.get("Host") in {f"127.0.0.1:{self.server.server_port}", f"localhost:{self.server.server_port}"}

        def _send_json(self, code: int, data: dict) -> None:
            raw = json.dumps(data, ensure_ascii=False).encode("utf-8")
            try:
                self.send_response(code)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Content-Length", str(len(raw)))
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                self.wfile.write(raw)
            except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                pass

        def _valid_token(self) -> bool:
            if not auth_token:
                return True
            provided = self.headers.get("X-Strata-Token") or ""
            return hmac.compare_digest(provided, auth_token)

        def _body(self) -> dict:
            raw_len = self.headers.get("Content-Length", "0") or "0"
            try:
                length = int(raw_len)
            except ValueError as exc:
                raise ValueError("Content-Length inválido.") from exc
            if length < 0 or length > MAX_BODY_BYTES:
                raise ValueError(f"El cuerpo supera el límite permitido ({MAX_BODY_BYTES // (1024 * 1024)} MB).")
            if length == 0:
                return {}
            raw = self.rfile.read(length).decode("utf-8")
            return json.loads(raw) if raw else {}

        def do_GET(self) -> None:
            if not self._valid_host():
                self.send_error(403)
                return
            path = unquote(self.path.split("?", 1)[0])
            if path.startswith("/api/") and not self._valid_token():
                self._send_json(403, {"ok": False, "error": "Token de sesión inválido."})
                return
            if path == "/auth/callback":
                try:
                    callback = getattr(auth.provider, "oauth_callback", None)
                    if callback is None:
                        raise ValueError("No hay un proveedor OAuth configurado.")
                    callback(urlparse(self.path).query)
                    message = "Acceso completado. Puedes volver a Strata y cerrar esta pestaña."
                except (ValueError, OSError) as exc:
                    message = str(exc)
                self._send_json(200, {"message": message})
                return
            if path == "/api/state":
                self._send_json(200, store.state_with_meta(store.load()))
                return
            if path == "/api/config":
                self._send_json(200, load_config())
                return
            if path == "/api/cloud/session":
                try:
                    mgr = _get_cloud_manager()
                    self._send_json(200, {"ok": True, **mgr.get_strata_session_payload()})
                except Exception as exc:
                    self._send_json(200, {"ok": False, "authenticated": False, "error": str(exc)})
                return
            if path == "/api/cloud/shared-list":
                try:
                    mgr = _get_cloud_manager()
                    self._send_json(200, {"ok": True, "documents": mgr.list_shared_strata_docs()})
                except Exception as exc:
                    self._send_json(200, {"ok": False, "documents": [], "error": str(exc)})
                return
            if path == "/api/projects":
                self._send_json(
                    200,
                    {
                        "ok": True,
                        "recent": get_recent_projects(),
                        "templates": get_templates_catalog(),
                        "current_path": str(store.current_path),
                    },
                )
                return

            if path in ("/", "/index.html"):
                target = UI_DIR / "index.html"
            else:
                rel = path[len("/ui/"):] if path.startswith("/ui/") else path.lstrip("/")
                ui_root = UI_DIR.resolve()
                target = (ui_root / rel).resolve()
                if not target.is_relative_to(ui_root):
                    self.send_error(403)
                    return
            if not target.is_file():
                self.send_error(404)
                return

            ctype = mimetypes.guess_type(str(target))[0] or "application/octet-stream"
            if ctype.startswith("text/") or ctype == "application/javascript":
                ctype += "; charset=utf-8"
            raw = target.read_bytes()
            try:
                self.send_response(200)
                self.send_header("Content-Type", ctype)
                self.send_header("Content-Length", str(len(raw)))
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                self.wfile.write(raw)
            except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                pass

        def do_POST(self) -> None:
            path = self.path.split("?", 1)[0]
            origin = self.headers.get("Origin")
            if not self._valid_host() or (origin and origin != f"http://{self.headers.get('Host')}"):
                self._send_json(403, {"ok": False, "error": "Origen no permitido."})
                return
            if not self._valid_token():
                self._send_json(403, {"ok": False, "error": "Token de sesión inválido."})
                return
            try:
                body = self._body()
            except Exception as exc:
                self._send_json(400, {"ok": False, "error": f"JSON inválido: {exc}"})
                return

            if path.startswith("/api/cloud/"):
                try:
                    action = path.rsplit("/", 1)[-1]
                    if action == "upload":
                        result = cloud.upload(body.get("project"))
                    elif action == "list":
                        result = cloud.list()
                    elif action == "restore":
                        copy = cloud.download(body.get("name", ""))
                        result = dispatch("restore_cloud", {"project": copy["project"]})
                    elif action == "share-status":
                        result = cloud.share_status()
                    elif action == "share-create":
                        result = cloud.share_create(
                            body.get("project"),
                            role=body.get("role", "viewer"),
                            max_uses=body.get("max_uses", 5),
                            expires_hours=body.get("expires_hours", 72),
                        )
                    elif action == "share-list":
                        result = cloud.share_list()
                    elif action == "share-revoke":
                        result = cloud.share_revoke(body.get("code", ""))
                    elif action == "share-import":
                        shared = cloud.share_import(body.get("code", ""))
                        result = dispatch("restore_cloud", {"project": shared["project"]})
                    elif action == "session":
                        mgr = _get_cloud_manager()
                        result = {"ok": True, **mgr.get_strata_session_payload()}
                    elif action == "friends":
                        mgr = _get_cloud_manager()
                        op = str(body.get("op") or body.get("operation") or "snapshot").strip().lower()
                        if op == "request":
                            result = {"ok": True, **mgr.friends_request(str(body.get("query") or body.get("query_text") or ""))}
                        elif op == "accept":
                            result = {"ok": True, **mgr.friends_accept(str(body.get("target_id") or body.get("friend_id") or ""))}
                        elif op == "remove":
                            result = {"ok": True, **mgr.friends_remove(str(body.get("target_id") or body.get("friend_id") or ""))}
                        else:
                            result = {"ok": True, **mgr.friends_snapshot()}
                    elif action == "share-friend":
                        mgr = _get_cloud_manager()
                        doc_payload = body.get("doc_payload") or body.get("project") or store.load()
                        result = {
                            "ok": True,
                            **mgr.share_strata_with_friend(
                                doc_payload,
                                title=str(body.get("title") or ""),
                                friend_id=str(body.get("friend_id") or ""),
                                access_mode=str(body.get("access_mode") or "read_only"),
                                doc_id=(str(body.get("doc_id")).strip() if body.get("doc_id") else None),
                            ),
                        }
                    elif action == "shared-list":
                        mgr = _get_cloud_manager()
                        result = {"ok": True, "documents": mgr.list_shared_strata_docs()}
                    elif action == "shared-get":
                        mgr = _get_cloud_manager()
                        doc_id = str(body.get("id") or body.get("doc_id") or "")
                        try:
                            res = mgr.sync_collaborative_strata_doc(doc_id)
                        except Exception:
                            res = mgr.get_shared_strata_doc_readonly(doc_id)
                        result = {"ok": True, **res}
                    elif action == "collab-sync":
                        mgr = _get_cloud_manager()
                        doc_id = str(body.get("id") or body.get("doc_id") or "")
                        raw_rev = body.get("base_revision")
                        base_rev = int(raw_rev) if raw_rev is not None else None
                        result = {
                            "ok": True,
                            **mgr.sync_collaborative_strata_doc(
                                doc_id,
                                doc_payload=body.get("doc_payload"),
                                title=body.get("title"),
                                base_revision=base_rev,
                                cursor=body.get("cursor") if isinstance(body.get("cursor"), dict) else None,
                            ),
                        }
                    else:
                        result = {"ok": False, "error": "Operación de nube desconocida."}
                    self._send_json(200, result)
                except Exception as exc:
                    code = getattr(exc, "code", None)
                    msg = getattr(exc, "message", None) or str(exc)
                    payload = {"ok": False, "error": msg}
                    if code:
                        payload["code"] = code
                    self._send_json(200, payload)
                return

            if path.startswith("/api/auth/"):
                if hasattr(auth.provider, "callback_url"):
                    auth.provider.callback_url = f"http://127.0.0.1:{self.server.server_port}/auth/callback"
                self._send_json(200, auth.dispatch(path.rsplit("/", 1)[-1], body))
                return

            if path == "/api/save":
                try:
                    saved = store.save(body)
                    self._send_json(200, {"ok": True, "file_path": str(saved), "file_name": saved.name})
                except Exception as exc:
                    self._send_json(500, {"ok": False, "error": str(exc)})
                return

            if path == "/api/config":
                try:
                    self._send_json(200, {"ok": True, "config": save_config(body)})
                except Exception as exc:
                    self._send_json(500, {"ok": False, "error": str(exc)})
                return

            if path.startswith('/api/social/'):
                try:
                    result = social.call(path.rsplit('/', 1)[-1], body)
                    self._send_json(200, result)
                except (ValueError, OSError) as exc:
                    self._send_json(400, {'ok': False, 'error': str(exc)})
                return

            if path == "/api/file/remove-recent":
                try:
                    updated = remove_recent_project(body.get("path", ""))
                    self._send_json(200, {"ok": True, "recent": updated})
                except Exception as exc:
                    self._send_json(500, {"ok": False, "error": str(exc)})
                return

            if path == "/api/file/pin-recent":
                try:
                    updated = toggle_pin_recent_project(body.get("path", ""))
                    self._send_json(200, {"ok": True, "recent": updated})
                except Exception as exc:
                    self._send_json(500, {"ok": False, "error": str(exc)})
                return

            if path == "/api/file/rename-recent":
                try:
                    updated = rename_recent_project(body.get("path", ""), body.get("title", ""))
                    self._send_json(200, {"ok": True, "recent": updated})
                except Exception as exc:
                    self._send_json(500, {"ok": False, "error": str(exc)})
                return

            if path == "/api/file/duplicate-recent":
                try:
                    updated = duplicate_recent_project(body.get("path", ""))
                    self._send_json(200, {"ok": True, "recent": updated})
                except Exception as exc:
                    self._send_json(500, {"ok": False, "error": str(exc)})
                return

            if path == "/api/file/delete-recent":
                try:
                    updated = delete_recent_project_from_disk(body.get("path", ""))
                    self._send_json(200, {"ok": True, "recent": updated})
                except Exception as exc:
                    self._send_json(500, {"ok": False, "error": str(exc)})
                return

            if path == "/api/file/remove-recent-batch":
                try:
                    paths = body.get("paths") or []
                    updated = remove_recent_projects_batch(paths)
                    self._send_json(200, {"ok": True, "recent": updated, "removed_count": len(paths)})
                except Exception as exc:
                    self._send_json(500, {"ok": False, "error": str(exc)})
                return

            if path == "/api/file/delete-recent-batch":
                try:
                    paths = body.get("paths") or []
                    res = delete_recent_projects_from_disk_batch(paths, str(store.current_path) if store.current_path else None)
                    self._send_json(200, {"ok": True, **res})
                except Exception as exc:
                    self._send_json(500, {"ok": False, "error": str(exc)})
                return

            if path == "/api/spellcheck":
                try:
                    words = body.get("words") or []
                    lang = str(body.get("lang") or "es")
                    ignored = body.get("ignored") or []
                    if body.get("wait", False):
                        spell_engine.ensure_ready(6.0)
                    result = spell_engine.check_words(words, lang=lang, ignored=ignored)
                    self._send_json(200, result)
                except Exception as exc:
                    self._send_json(500, {"ok": False, "error": str(exc)})
                return

            action = ACTION_ROUTES.get(path)
            if not action:
                self.send_error(404)
                return
            if path == "/api/file/save-as":
                body = {"payload": body.get("payload", body), "test_path": body.get("_test_path")}
            elif path == "/api/file/backup":
                body = {"payload": body.get("payload", body)}
            self._send_json(200, dispatch(action, body))

    return LocalAPIHandler


def start_local_server_with_handle(
    dispatch: Callable[[str, dict], dict],
    auth_provider=None,
    cloud_manager=None,
    auth_token: str = "",
) -> tuple[ThreadingHTTPServer, int]:
    """Inicia el servidor local HTTP en un puerto efímero y devuelve (server, port)."""
    # El diccionario ortográfico (700k+ formas) se carga bajo demanda en el primer /api/spellcheck para ahorrar RAM.
    server = ThreadingHTTPServer(
        ("127.0.0.1", 0),
        make_handler(dispatch, auth_provider, cloud_manager=cloud_manager, auth_token=auth_token),
    )
    port = int(server.server_address[1])
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server, port


def start_local_server(
    dispatch: Callable[[str, dict], dict],
    auth_provider=None,
    cloud_manager=None,
    auth_token: str = "",
) -> int:
    _server, port = start_local_server_with_handle(
        dispatch,
        auth_provider=auth_provider,
        cloud_manager=cloud_manager,
        auth_token=auth_token,
    )
    return port
