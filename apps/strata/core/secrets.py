"""DPAPI + Administrador de Credenciales en Windows; cifrado con clave del llavero en macOS/Linux.

Si no existe un llavero desbloqueado, la sesión vive solo en memoria. Nunca se
guardan contraseñas o tokens en texto plano como alternativa al llavero.
"""
import base64
import ctypes
import hashlib
import json
import secrets
import sys
from pathlib import Path

from .storage import _atomic_write_json

_volatile = {}
_SERVICE = "StrataStudio.sessions.v1"
_WINCRED_PREFIX = "AEGIS.SupabaseSession."
_WINCRED_MAX_BYTES = 2400


def _keyring():
    import keyring

    backend = keyring.get_keyring()
    if backend.priority <= 0:
        raise RuntimeError("No hay un llavero del sistema disponible.")
    return keyring


def wincred_target_for_path(path: Path) -> str:
    digest = hashlib.sha256(str(path.resolve()).encode("utf-8")).hexdigest()[:16]
    return f"{_WINCRED_PREFIX}{digest}"


def _crypt(payload: bytes, decrypt: bool = False) -> bytes:
    from ctypes import wintypes

    class Blob(ctypes.Structure):
        _fields_ = [("size", wintypes.DWORD), ("data", ctypes.POINTER(ctypes.c_ubyte))]

    buffer = ctypes.create_string_buffer(payload)
    source = Blob(len(payload), ctypes.cast(buffer, ctypes.POINTER(ctypes.c_ubyte)))
    target = Blob()
    library = ctypes.WinDLL("crypt32", use_last_error=True)
    function = library.CryptUnprotectData if decrypt else library.CryptProtectData
    function.argtypes = [
        ctypes.POINTER(Blob),
        ctypes.c_void_p,
        ctypes.c_void_p,
        ctypes.c_void_p,
        ctypes.c_void_p,
        wintypes.DWORD,
        ctypes.POINTER(Blob),
    ]
    function.restype = wintypes.BOOL
    if not function(ctypes.byref(source), None, None, None, None, 1, ctypes.byref(target)):
        raise OSError("No se pudo proteger la sesión de usuario.")
    try:
        return ctypes.string_at(target.data, target.size)
    finally:
        ctypes.windll.kernel32.LocalFree.argtypes = [ctypes.c_void_p]
        ctypes.windll.kernel32.LocalFree(ctypes.cast(target.data, ctypes.c_void_p))


def _wincred_structures():
    from ctypes import wintypes

    class FILETIME(ctypes.Structure):
        _fields_ = [("dwLowDateTime", wintypes.DWORD), ("dwHighDateTime", wintypes.DWORD)]

    class CREDENTIALW(ctypes.Structure):
        _fields_ = [
            ("Flags", wintypes.DWORD),
            ("Type", wintypes.DWORD),
            ("TargetName", wintypes.LPWSTR),
            ("Comment", wintypes.LPWSTR),
            ("LastWritten", FILETIME),
            ("CredentialBlobSize", wintypes.DWORD),
            ("CredentialBlob", ctypes.POINTER(ctypes.c_ubyte)),
            ("Persist", wintypes.DWORD),
            ("AttributeCount", wintypes.DWORD),
            ("Attributes", ctypes.c_void_p),
            ("TargetAlias", wintypes.LPWSTR),
            ("UserName", wintypes.LPWSTR),
        ]

    advapi32 = ctypes.WinDLL("advapi32", use_last_error=True)
    advapi32.CredWriteW.argtypes = [ctypes.POINTER(CREDENTIALW), wintypes.DWORD]
    advapi32.CredWriteW.restype = wintypes.BOOL
    advapi32.CredReadW.argtypes = [
        wintypes.LPWSTR,
        wintypes.DWORD,
        wintypes.DWORD,
        ctypes.POINTER(ctypes.POINTER(CREDENTIALW)),
    ]
    advapi32.CredReadW.restype = wintypes.BOOL
    advapi32.CredDeleteW.argtypes = [wintypes.LPWSTR, wintypes.DWORD, wintypes.DWORD]
    advapi32.CredDeleteW.restype = wintypes.BOOL
    advapi32.CredFree.argtypes = [ctypes.c_void_p]
    advapi32.CredFree.restype = None
    return advapi32, CREDENTIALW


def _wincred_write(target: str, blob: bytes, username: str = "aegis") -> bool:
    if sys.platform != "win32":
        return False
    if not blob or len(blob) > 2560:
        return False
    try:
        advapi32, CREDENTIALW = _wincred_structures()
        buf = (ctypes.c_ubyte * len(blob)).from_buffer_copy(blob)
        cred = CREDENTIALW()
        cred.Type = 1  # CRED_TYPE_GENERIC
        cred.TargetName = target
        cred.Comment = "AEGIS + Strata Cloud Session (DPAPI)"
        cred.CredentialBlobSize = len(blob)
        cred.CredentialBlob = ctypes.cast(buf, ctypes.POINTER(ctypes.c_ubyte))
        cred.Persist = 2  # CRED_PERSIST_LOCAL_MACHINE (session across reboots for current user)
        cred.UserName = (username or "aegis")[:128]
        return bool(advapi32.CredWriteW(ctypes.byref(cred), 0))
    except Exception:
        return False


def _wincred_read(target: str) -> bytes | None:
    if sys.platform != "win32" or not target:
        return None
    try:
        advapi32, CREDENTIALW = _wincred_structures()
        pcred = ctypes.POINTER(CREDENTIALW)()
        if not advapi32.CredReadW(target, 1, 0, ctypes.byref(pcred)):
            return None
        try:
            size = int(pcred.contents.CredentialBlobSize or 0)
            if size <= 0 or not pcred.contents.CredentialBlob:
                return None
            return ctypes.string_at(pcred.contents.CredentialBlob, size)
        finally:
            advapi32.CredFree(pcred)
    except Exception:
        return None


def _wincred_delete(target: str) -> bool:
    if sys.platform != "win32" or not target:
        return False
    try:
        advapi32, _ = _wincred_structures()
        return bool(advapi32.CredDeleteW(target, 1, 0))
    except Exception:
        return False


def read_wincred_secret(path: Path) -> dict:
    """Lee y descifra el registro almacenado en el Administrador de Credenciales de Windows para `path`."""
    if sys.platform != "win32":
        return {}
    target = wincred_target_for_path(path)
    if path.exists():
        try:
            disk = json.loads(path.read_text(encoding="utf-8"))
            if isinstance(disk, dict) and disk.get("wincred_target"):
                target = str(disk["wincred_target"])
        except Exception:
            pass
    raw_blob = _wincred_read(target)
    if not raw_blob:
        return {}
    try:
        return json.loads(_crypt(raw_blob, decrypt=True).decode("utf-8"))
    except Exception:
        return {}


def _build_wincred_blob(value: dict, full_dpapi: bytes) -> bytes:
    if len(full_dpapi) <= _WINCRED_MAX_BYTES:
        return full_dpapi
    compact = {}
    for key in ("access_token", "refresh_token", "expires_at", "token_type", "token"):
        if key in value and value[key] is not None:
            compact[key] = value[key]
    user_obj = value.get("user") if isinstance(value.get("user"), dict) else {}
    if user_obj.get("id"):
        compact["user_id"] = user_obj["id"]
    if user_obj.get("email"):
        compact["email"] = user_obj["email"]
    compact["dpapi_sha256"] = hashlib.sha256(full_dpapi).hexdigest()
    compact_dpapi = _crypt(json.dumps(compact).encode("utf-8"))
    if len(compact_dpapi) <= _WINCRED_MAX_BYTES:
        return compact_dpapi
    digest_only = {"dpapi_sha256": compact["dpapi_sha256"]}
    return _crypt(json.dumps(digest_only).encode("utf-8"))


def write_secret(path: Path, value: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    if sys.platform == "win32":
        raw_bytes = json.dumps(value).encode("utf-8")
        encrypted = _crypt(raw_bytes)
        target = wincred_target_for_path(path)
        username = (
            (value.get("user") or {}).get("email")
            if isinstance(value.get("user"), dict)
            else None
        ) or "aegis"
        wincred_blob = _build_wincred_blob(value, encrypted)
        wincred_ok = _wincred_write(target, wincred_blob, username=str(username))
        try:
            vault = _keyring()
            vault.set_password(_SERVICE, target, base64.b64encode(wincred_blob).decode("ascii"))
            wincred_ok = True
        except Exception:
            pass
        envelope = {
            "dpapi": base64.b64encode(encrypted).decode("ascii"),
            "wincred_target": target,
            "storage": "wincred+dpapi" if wincred_ok else "dpapi",
        }
        _atomic_write_json(path, envelope)
    else:
        from cryptography.fernet import Fernet

        account = hashlib.sha256(str(path.resolve()).encode()).hexdigest()
        try:
            vault = _keyring()
            key = vault.get_password(_SERVICE, account)
            if not key:
                key = Fernet.generate_key().decode("ascii")
                vault.set_password(_SERVICE, account, key)
            encrypted = Fernet(key.encode("ascii")).encrypt(json.dumps(value).encode()).decode("ascii")
            _atomic_write_json(path, {"vault": account, "encrypted": encrypted})
            _volatile.pop(str(path.resolve()), None)
        except Exception:
            nonce = secrets.token_hex(16)
            _volatile[str(path.resolve())] = (nonce, dict(value))
            _atomic_write_json(path, {"volatile": nonce})
        path.chmod(0o600)


def read_secret(path: Path) -> dict:
    if not path.exists():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError, json.JSONDecodeError):
        delete_secret(path)
        return {}
    if not isinstance(data, dict):
        return {}
    if "dpapi" in data:
        if sys.platform != "win32":
            raise ValueError("Esta sesión pertenece a Windows. Inicia sesión de nuevo en este equipo.")
        try:
            return json.loads(_crypt(base64.b64decode(data["dpapi"]), decrypt=True))
        except (OSError, ValueError, json.JSONDecodeError):
            delete_secret(path)
            return {}
    if "volatile" in data:
        nonce, value = _volatile.get(str(path.resolve()), (None, {}))
        return dict(value) if nonce == data["volatile"] else {}
    if "vault" in data:
        try:
            from cryptography.fernet import Fernet

            key = _keyring().get_password(_SERVICE, data["vault"])
            return json.loads(Fernet(key.encode("ascii")).decrypt(data["encrypted"].encode("ascii"))) if key else {}
        except Exception:
            return {}
    # Migrar sesiones antiguas en texto plano de inmediato a almacenamiento cifrado.
    write_secret(path, data)
    return data


def delete_secret(path: Path) -> None:
    computed_target = wincred_target_for_path(path)
    targets = {computed_target}
    if path.exists():
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                if data.get("wincred_target"):
                    targets.add(str(data["wincred_target"]))
                if sys.platform != "win32" and "vault" in data:
                    _keyring().delete_password(_SERVICE, data["vault"])
        except Exception:
            pass
    if sys.platform == "win32":
        for target in targets:
            _wincred_delete(target)
            try:
                _keyring().delete_password(_SERVICE, target)
            except Exception:
                pass
    _volatile.pop(str(path.resolve()), None)
    path.unlink(missing_ok=True)


def session_is_persistent(path: Path) -> bool:
    if not path.is_file():
        return False
    try:
        return "volatile" not in json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return False
