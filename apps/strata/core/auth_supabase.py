"""Adaptador opcional Supabase Auth REST, correo y Google con PKCE.

Sólo usa la clave pública anon/publishable. Pro se consulta en profiles tras
validar el usuario con /user; ningún metadato del perfil concede el plan.
"""
import base64
import hashlib
import json
import os
import re
import secrets
import sys
import threading
import time
import webbrowser
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlencode, urlparse
from urllib.request import Request, urlopen

from . import storage
from .auth import AuthProvider
from .secrets import read_secret, write_secret, delete_secret


class SupabaseAuthProvider(AuthProvider):
    def __init__(self, url, public_key, directory=None, *, options=None):
        parsed = urlparse(url)
        if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password or public_key.startswith("sb_secret_"):
            raise ValueError("Configura una URL HTTPS de Supabase y una clave pública anon/publishable.")
        if public_key.count(".") == 2:
            try:
                role = json.loads(base64.urlsafe_b64decode(public_key.split(".")[1] + "===")).get("role")
                if role == "service_role":
                    raise ValueError("No se permite una clave service_role en la aplicación de escritorio.")
            except (json.JSONDecodeError, UnicodeDecodeError):
                raise ValueError("La clave pública no es válida.")
        self.url = url.rstrip("/") + "/auth/v1"
        self.key = public_key
        self.bucket = (options or {}).get("storage_bucket", "") if options is not None else os.environ.get("STRATA_SUPABASE_STORAGE_BUCKET", "")
        self.google_enabled = (options or {}).get("google_enabled", False) if options is not None else False
        self.recovery_enabled = False if (options is not None and options.get("recovery_enabled") is False) else True
        self.path = (directory or storage.BASE_DIR / "cuentas") / "supabase_session.json"
        self.lock = threading.RLock()
        self.callback_url = ""
        self.pending = None
        self.message = ""
        self._recovery_otps: dict[str, dict] = {}
        self._recovery_httpd: HTTPServer | None = None

    def _request(self, endpoint, data=None, token=None, method=None, extra_headers=None):
        headers = {"apikey": self.key, "Content-Type": "application/json"}
        if token:
            headers["Authorization"] = "Bearer " + token
        if extra_headers:
            headers.update(extra_headers)
        is_rest = endpoint.startswith(('/profiles', '/shared_strata_docs', '/friendships', '/rpc/'))
        root = self.url.removesuffix('/auth/v1') + '/rest/v1' if is_rest else self.url
        request = Request(root + endpoint, data=json.dumps(data).encode() if data is not None else None,
                          headers=headers, method=method or ("POST" if data is not None else "GET"))
        try:
            with urlopen(request, timeout=20) as response:
                raw = response.read()
                return json.loads(raw) if raw else {}
        except HTTPError as exc:
            # Traducir sólo códigos conocidos; no mostrar cuerpos con datos personales.
            err_body = {}
            try:
                err_body = json.loads(exc.read(8192))
                if not isinstance(err_body, dict):
                    err_body = {}
            except (ValueError, OSError):
                err_body = {}
            code = err_body.get("error_code") or err_body.get("code") or ""
            messages = {
                "invalid_credentials": "Correo o contraseña incorrectos.",
                "email_not_confirmed": "Confirma tu correo desde el mensaje de Supabase antes de iniciar sesión.",
                "user_already_exists": "Ya existe una cuenta con este correo. Inicia sesión.",
                "weak_password": "La contraseña no cumple los requisitos de seguridad del servicio.",
                "same_password": "La nueva contraseña debe ser distinta de la contraseña actual.",
                "otp_expired": "El código OTP venció o ya fue usado. Solicita uno nuevo.",
                "otp_disabled": "El inicio/recuperación por código OTP no está habilitado.",
                "over_email_send_rate_limit": "Límite gratuito de 2 correos/hora de Supabase alcanzado. Espera unos minutos o desactiva 'Confirm email' en Supabase Auth.",
                "over_request_rate_limit": "Demasiados intentos. Espera unos minutos y vuelve a intentarlo.",
            }
            if code in messages:
                raise ValueError(messages[code]) from None
            if exc.code == 429 or "rate_limit" in str(code).lower():
                raise ValueError(messages["over_email_send_rate_limit"]) from None
            if is_rest:
                raw_msg = str(err_body.get("message") or "")
                if any(prefix in raw_msg for prefix in ("Límite del plan gratuito", "shared_strata_docs", "No se permite modificar", "No se encontró", "No puedes", "Debes iniciar sesión")):
                    raise ValueError(raw_msg) from None
            if exc.code in (400, 401, 403, 422):
                raise ValueError("Supabase rechazó el acceso. Revisa el correo, la contraseña o el código OTP.") from None
            raise ValueError(f"El proveedor de identidad devolvió un error ({exc.code}).") from None
        except (URLError, TimeoutError):
            raise ValueError("No se pudo conectar al proveedor de identidad.") from None

    @staticmethod
    def _public(user):
        metadata = user.get("user_metadata") or {}
        return {
            "id": user["id"],
            "email": user.get("email", ""),
            "name": metadata.get("name") or metadata.get("full_name") or user.get("email", ""),
            "avatar": metadata.get("avatar_url", ""),
            "plan": "free",
            "plan_tier": "free",
            "level": 0,
            "xp": 0,
            "achievements_count": 0,
            "verified_achievements": [],
            "created_at": user.get("created_at", ""),
        }

    def _save(self, session):
        session = dict(session)
        session["expires_at"] = session.get("expires_at") or time.time() + session.get("expires_in", 3600)
        write_secret(self.path, session)

    def _avatar_path(self, user_id):
        return self.path.parent / ('supabase_avatar_' + hashlib.sha256(user_id.encode()).hexdigest() + '.json')

    def _refresh_session(self, session):
        if not isinstance(session, dict) or not session.get("refresh_token"):
            raise ValueError("Sesión sin refresh_token.")
        refreshed = self._request('/token?grant_type=refresh_token', {'refresh_token': session['refresh_token']})
        self._save(refreshed)
        return refreshed

    def register(self, email, password, name):
        with self.lock:
            result = self._request("/signup", {"email": email.strip(), "password": password, "data": {"name": name}})
            if result.get("access_token"):
                self._save(result)
                return self.current_user()
            self.message = "Revisa tu correo para confirmar la cuenta y luego inicia sesión."
            return None

    def login(self, email, password):
        with self.lock:
            delete_secret(self.path)
            result = self._request("/token?grant_type=password", {"email": email.strip(), "password": password})
            self._save(result)
            self.message = ""
            return self.current_user()

    def current_user(self):
        with self.lock:
            session = read_secret(self.path)
            if not session.get("access_token"):
                return None
            try:
                if session.get("expires_at", 0) < time.time() + 60:
                    session = self._refresh_session(session)
                verified = self._request("/user", token=session["access_token"])
            except ValueError as exc:
                if "No se pudo conectar" not in str(exc):
                    delete_secret(self.path)
                    return None
                raise
            # Una foto base64 en Auth se copia dentro de cada JWT. Un avatar de
            # 40 KB supera las cabeceras de PostgREST y rompe planes y Storage.
            avatar = (verified.get('user_metadata') or {}).get('avatar_url', '')
            if isinstance(avatar, str) and avatar.startswith('data:image/'):
                write_secret(self._avatar_path(verified['id']), {'data_url': avatar})
                self._request('/user', {'data': {'avatar_url': ''}}, token=session['access_token'], method='PUT')
                session = self._refresh_session(session)
                verified = self._request('/user', token=session['access_token'])
            user = self._public(verified)
            user['friend_code'] = '#AEGIS-' + user['id'].replace('-', '')[:4].upper()
            local_avatar = read_secret(self._avatar_path(user['id'])).get('data_url')
            if local_avatar:
                user['avatar'] = local_avatar
            user['plan_verified'] = False
            try:
                rows = self._request(
                    '/profiles?' + urlencode({
                        'select': 'plan,plan_tier,level,xp,achievements_count,verified_achievements,friend_code,display_name',
                        'id': 'eq.' + user['id'],
                    }),
                    token=session['access_token'],
                )
                if isinstance(rows, list) and rows:
                    row = rows[0] if isinstance(rows[0], dict) else {}
                    tier = row.get('plan_tier') or row.get('plan')
                    if tier in ('free', 'pro'):
                        user.update(plan=tier, plan_tier=tier, plan_source='profiles', plan_verified=True)
                    user['level'] = max(0, int(row.get('level') or 0))
                    user['xp'] = max(0, int(row.get('xp') or 0))
                    user['achievements_count'] = max(0, int(row.get('achievements_count') or 0))
                    raw_ach = row.get('verified_achievements')
                    user['verified_achievements'] = list(raw_ach) if isinstance(raw_ach, list) else []
                    if row.get('friend_code'):
                        user['friend_code'] = str(row['friend_code'])
                    if row.get('display_name') and not (verified.get('user_metadata') or {}).get('name'):
                        user['name'] = str(row['display_name'])
            except (HTTPError, URLError, TimeoutError, ValueError, TypeError):
                pass  # Sin tabla o sin conexión nunca se concede Pro desde el cliente.
            if not user['plan_verified']:
                user['plan_error'] = 'No se pudo verificar tu plan en Supabase. Tu sesión sigue activa; vuelve a comprobarlo en unos momentos.'
            return user

    def fast_local_user(self):
        """Lectura instantánea de sesión local cifrada (sin llamadas de red) para arranque fluido."""
        with self.lock:
            session = read_secret(self.path)
            if not isinstance(session, dict) or not session.get("access_token"):
                return None
            claims = {}
            tok = str(session.get("access_token") or "")
            parts = tok.split(".")
            if len(parts) >= 2:
                try:
                    b64 = parts[1] + "=" * ((4 - len(parts[1]) % 4) % 4)
                    decoded = base64.urlsafe_b64decode(b64.encode("ascii"))
                    parsed = json.loads(decoded.decode("utf-8"))
                    if isinstance(parsed, dict):
                        claims = parsed
                except Exception:
                    claims = {}
            raw_user = dict(session.get("user") or {})
            uid = str(raw_user.get("id") or claims.get("sub") or "").strip()
            if not uid:
                return None
            email = str(raw_user.get("email") or claims.get("email") or "").strip()
            meta = dict(raw_user.get("user_metadata") or claims.get("user_metadata") or {})
            app_meta = dict(raw_user.get("app_metadata") or claims.get("app_metadata") or {})
            user = self._public({
                "id": uid,
                "email": email,
                "user_metadata": meta,
                "app_metadata": app_meta,
                "created_at": raw_user.get("created_at") or "",
            })
            user["friend_code"] = "#AEGIS-" + uid.replace("-", "")[:4].upper()
            local_avatar = read_secret(self._avatar_path(uid)).get("data_url")
            if local_avatar:
                user["avatar"] = local_avatar
            user["plan_verified"] = False
            return user

    def logout(self):
        with self.lock:
            try:
                session = read_secret(self.path)
            except Exception:
                session = {}
            try:
                if isinstance(session, dict) and session.get("access_token"):
                    self._request("/logout", {}, token=session["access_token"])
            except Exception:
                pass
            finally:
                delete_secret(self.path)
                self.pending = None
                self.message = ""

    def update_profile(self, name, avatar):
        if avatar and (not isinstance(avatar,str) or not avatar.startswith('data:image/') or len(avatar)>8_000_000):
            raise ValueError('El avatar debe ser una imagen de hasta 6 MB.')
        with self.lock:
            user = self.current_user()
            if not user:
                raise ValueError("Inicia sesión primero.")
            session = read_secret(self.path)
            self._request("/user", {"data": {"name": str(name).strip()[:80], "avatar_url": ''}}, token=session.get("access_token"), method="PUT")
            write_secret(self._avatar_path(user['id']), {'data_url': avatar})
            self._refresh_session(session)
            return self.current_user()

    def cancel_login(self):
        with self.lock:
            self.pending = None

    def capabilities(self):
        return {"provider": "supabase", "google": bool(self.google_enabled), "password_recovery": bool(self.recovery_enabled),
                "cloud_backups": bool(self.bucket or os.environ.get("STRATA_SUPABASE_STORAGE_BUCKET")),
                "plans": True, "registration": True}

    def _stop_recovery_listener(self):
        httpd = getattr(self, "_recovery_httpd", None)
        if httpd is not None:
            self._recovery_httpd = None
            try:
                httpd.shutdown()
                httpd.server_close()
            except Exception:
                pass

    def _start_recovery_listener(self, target_email: str):
        if "pytest" in sys.modules or self._recovery_httpd is not None:
            return
        provider = self

        class _RecoveryBridgeHandler(BaseHTTPRequestHandler):
            def log_message(self, format, *args):
                pass

            def do_GET(self):
                html_doc = (
                    "<!doctype html><html lang='es'><head><meta charset='utf-8'>"
                    "<title>AEGIS · Código de Recuperación</title>"
                    "<style>body{font-family:system-ui,sans-serif;background:#0c0c0e;color:#f1f5f9;"
                    "display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;}"
                    ".card{background:#16171c;border:1px solid rgba(56,189,248,.35);border-radius:14px;"
                    "padding:28px;max-width:440px;text-align:center;} .otp{font-size:34px;font-weight:800;"
                    "letter-spacing:8px;color:#38bdf8;margin:18px 0;font-family:monospace;}</style></head>"
                    "<body><div class='card'><h2>AEGIS // Recuperación de Cuenta</h2>"
                    "<p id='msg'>Generando código OTP de 6 dígitos…</p>"
                    "<div id='otp' class='otp'>------</div>"
                    "<p style='font-size:13px;color:#94a3b8'>Copia este código en Ajustes -> Cuenta y Nube de AEGIS para definir tu nueva clave.</p>"
                    "<script>(function(){"
                    "var h=(location.hash||'').replace(/^#/,'');"
                    "var q=location.search?location.search.slice(1):'';"
                    "var params=new URLSearchParams(h||q);"
                    "var at=params.get('access_token')||''; var rt=params.get('refresh_token')||'';"
                    "var th=params.get('token_hash')||'';"
                    "if(!at && !th){document.getElementById('msg').textContent='Usa el código de 6 dígitos recibido en tu correo.';return;}"
                    "fetch('/capture',{method:'POST',headers:{'Content-Type':'application/json'},"
                    "body:JSON.stringify({access_token:at,refresh_token:rt,token_hash:th})})"
                    ".then(function(r){return r.json();}).then(function(d){"
                    "if(d && d.otp){document.getElementById('msg').textContent='Tu código de recuperación de 6 dígitos es:';document.getElementById('otp').textContent=d.otp;}"
                    "});})();</script></div></body></html>"
                ).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(html_doc)))
                self.end_headers()
                self.wfile.write(html_doc)

            def do_POST(self):
                if self.path != "/capture":
                    self.send_error(404)
                    return
                ln = int(self.headers.get("Content-Length", "0") or 0)
                raw = self.rfile.read(min(ln, 16384)).decode("utf-8", errors="ignore")
                try:
                    data = json.loads(raw) if raw else {}
                except Exception:
                    data = {}
                otp = f"{secrets.randbelow(900000) + 100000}"
                provider._recovery_otps[otp] = {
                    "email": target_email.strip().lower(),
                    "access_token": str(data.get("access_token") or ""),
                    "refresh_token": str(data.get("refresh_token") or ""),
                    "token_hash": str(data.get("token_hash") or ""),
                    "expires": time.time() + 600,
                }
                resp = json.dumps({"ok": True, "otp": otp}).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(resp)))
                self.end_headers()
                self.wfile.write(resp)

        httpd = None
        try:
            httpd = HTTPServer(("127.0.0.1", 3000), _RecoveryBridgeHandler)
        except OSError:
            try:
                httpd = HTTPServer(("127.0.0.1", 0), _RecoveryBridgeHandler)
            except OSError:
                httpd = None
        if httpd is not None:
            self._recovery_httpd = httpd
            threading.Thread(target=httpd.serve_forever, daemon=True).start()
            threading.Timer(600.0, self._stop_recovery_listener).start()

    def recover_password(self, email):
        clean_email = email.strip()
        if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", clean_email):
            raise ValueError("Escribe un correo válido para recuperar el acceso.")
        self._start_recovery_listener(clean_email)
        # Enviar UNA única petición a /auth/v1/otp sin fallback a /recover (evita invalidar el primer token).
        self._request("/otp", {"email": clean_email, "create_user": False})
        return {
            "ok": True,
            "otp_flow": True,
            "message": "Enviamos un código OTP de 6 dígitos a tu correo. Ingrésalo aquí junto a tu nueva contraseña.",
        }

    def verify_recovery_otp(self, email: str, otp_code: str, new_password: str) -> dict:
        clean_email = str(email or "").strip()
        clean_otp = re.sub(r"\s+", "", str(otp_code or "").strip())
        if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", clean_email):
            raise ValueError("Escribe el correo de la cuenta que deseas recuperar.")
        if not clean_otp or len(clean_otp) < 6:
            raise ValueError("Ingresa el código OTP de 6 dígitos enviado a tu correo.")
        if len(str(new_password or "")) < 10 or len(str(new_password or "")) > 1024:
            raise ValueError("La nueva contraseña debe tener entre 10 y 1024 caracteres.")

        with self.lock:
            delete_secret(self.path)
            session = None
            captured = self._recovery_otps.pop(clean_otp, None)
            if (
                captured
                and captured.get("expires", 0) >= time.time()
                and captured.get("email") == clean_email.lower()
            ):
                if captured.get("access_token"):
                    session = {
                        "access_token": captured["access_token"],
                        "refresh_token": captured.get("refresh_token", ""),
                        "expires_in": 3600,
                    }
                elif captured.get("token_hash"):
                    session = self._request("/verify", {"token_hash": captured["token_hash"], "type": "recovery"})

            if session is None:
                try:
                    session = self._request("/verify", {"type": "email", "email": clean_email, "token": clean_otp})
                except ValueError as exc:
                    err_low = str(exc).lower()
                    if any(tag in err_low for tag in ("tipo", "type", "recovery", "venció", "inválido", "rechazó")) and "429" not in err_low and "límite gratuito" not in err_low:
                        try:
                            session = self._request("/verify", {"type": "recovery", "email": clean_email, "token": clean_otp})
                        except ValueError:
                            raise exc from None
                    else:
                        raise
                if not session or not session.get("access_token"):
                    raise ValueError("El código OTP es inválido o expiró. Solicita un nuevo código.")

            # Actualizar contraseña del usuario autenticado vía PUT /auth/v1/user
            self._request("/user", {"password": new_password}, token=session["access_token"], method="PUT")
            self._save(session)
            self._stop_recovery_listener()
            self.message = ""
            return self.current_user()

    def raw_access_token(self) -> str:
        user = self.current_user()
        if not user:
            return ""
        session = read_secret(self.path)
        return str(session.get("access_token") or "")

    def raw_access_token_fast(self) -> str:
        """Lee el token de acceso local sin llamadas de red para alternancia Ctrl+Tab instantánea."""
        try:
            session = read_secret(self.path)
            if isinstance(session, dict):
                return str(session.get("access_token") or "")
        except Exception:
            pass
        return ""

    def authenticated_session(self):
        user = self.current_user()  # Verificación de identidad y renovación antes de usar Storage.
        if not user:
            raise ValueError("Inicia sesión en tu cuenta en la nube.")
        session = read_secret(self.path)
        return user, session["access_token"]

    def fast_authenticated_session(self):
        """Usa el JWT local vigente (>120s de margen) sin round-trip bloqueante; renueva si expiró."""
        with self.lock:
            session = read_secret(self.path)
            if isinstance(session, dict) and session.get("access_token"):
                tok = str(session["access_token"])
                parts = tok.split(".")
                exp_ts = 0
                if len(parts) >= 2:
                    try:
                        b64 = parts[1] + "=" * ((4 - len(parts[1]) % 4) % 4)
                        exp_ts = int(json.loads(base64.urlsafe_b64decode(b64.encode("ascii"))).get("exp") or 0)
                    except Exception:
                        exp_ts = 0
                if exp_ts <= 0 or exp_ts - time.time() > 120:
                    fast_user = self.fast_local_user()
                    if fast_user:
                        return fast_user, tok
        return self.authenticated_session()

    def google_login(self):
        with self.lock:
            if not self.callback_url:
                raise ValueError("El callback OAuth aún no está listo.")
            verifier = secrets.token_urlsafe(64)
            nonce = secrets.token_urlsafe(32)
            challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
            self.pending = {"verifier": verifier, "nonce": nonce, "expires": time.time() + 300}
            query = urlencode({"provider": "google", "redirect_to": self.callback_url + "?flow=" + nonce,
                               "code_challenge": challenge, "code_challenge_method": "s256"})
            if not webbrowser.open(self.url + "/authorize?" + query):
                raise ValueError("No se pudo abrir el navegador para Google.")
            return {"ok": True, "pending": True, "message": "Completa el acceso en tu navegador y vuelve a Strata."}

    def oauth_callback(self, query):
        with self.lock:
            data = parse_qs(query)
            flow, code = data.get("flow", [""])[0], data.get("code", [""])[0]
            if not self.pending or self.pending["expires"] < time.time() or not secrets.compare_digest(flow, self.pending["nonce"]):
                raise ValueError("El acceso OAuth venció o no corresponde a esta sesión.")
            verifier = self.pending["verifier"]; self.pending = None
            if not code:
                raise ValueError("El proveedor no devolvió un código de acceso.")
            result = self._request("/token?grant_type=pkce", {"auth_code": code, "code_verifier": verifier})
            self._save(result)
            return {"ok": True, "user": self.current_user()}
