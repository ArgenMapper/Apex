"""Seguridad defensiva: validadores, sanitización, magic bytes, anti-ciclos e interceptor WebEngine."""

from __future__ import annotations

import base64
import hashlib
import html as _html
import io
import json
import math
import os
import re
import secrets
import time
import zipfile
import zlib
from collections import deque
from collections.abc import Sequence
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC
from PySide6.QtCore import QBuffer, QIODevice, Qt, QUrl
from PySide6.QtGui import QImage
from PySide6.QtWebEngineCore import QWebEnginePage, QWebEngineUrlRequestInfo, QWebEngineUrlRequestInterceptor

MAX_JSON_BYTES: int = 5 * 1024 * 1024  # 5 MB
MAX_JSON_DEPTH: int = 20
MAX_SHORT_TEXT: int = 200
MAX_LONG_TEXT: int = 20_000
MAX_CODEX_ENTITIES: int = 5000
MAX_CAMPAIGN_NODES: int = 1000
MAX_IMAGE_BYTES: int = 2 * 1024 * 1024  # 2 MB (usado por validate_and_normalize_image)
MAX_MEDIA_FILE_BYTES: int = 50 * 1024 * 1024  # 50 MB para archivos en data/media/
MAX_VAULT_DOC_BYTES: int = 25 * 1024 * 1024  # 25 MB para documentos en vault_docs/
MAX_IMAGE_DIMENSION: int = 512
MAX_MONEY_CENTS: int = 99_999_999_99  # 999.999.999,99

FORBIDDEN_KEYS: frozenset[str] = frozenset({"__proto__", "constructor", "prototype"})

WINDOWS_RESERVED_NAMES: frozenset[str] = frozenset(
    {
        "CON",
        "PRN",
        "AUX",
        "NUL",
        *(f"COM{i}" for i in range(1, 10)),
        *(f"LPT{i}" for i in range(1, 10)),
    }
)

_SAFE_SLUG_RE = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$")
_DATA_IMAGE_PREFIX_RE = re.compile(r"^data:(image/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=\s]+)$", re.IGNORECASE)
_MEDIA_REL_PATH_RE = re.compile(r"^data/media/[a-zA-Z0-9][a-zA-Z0-9._-]{0,120}\.(?:png|jpe?g|webp|gif)$", re.IGNORECASE)


class SecurityViolationError(Exception):
    """Excepción de seguridad con código seguro apto para retornar por el bridge."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.safe_message = message


def _reject_non_finite_constant(token: str) -> None:
    raise SecurityViolationError("INVALID_NUMBER", f"Valor numérico no permitido en JSON: {token}")


def inspect_object_safety(obj: Any, *, max_depth: int = MAX_JSON_DEPTH, _depth: int = 0) -> None:
    """Verifica recursivamente profundidad máxima, claves prohibidas y números finitos."""
    if _depth > max_depth:
        raise SecurityViolationError(
            "JSON_DEPTH_EXCEEDED",
            f"La profundidad del documento supera el límite máximo ({max_depth}).",
        )

    if isinstance(obj, dict):
        for k, v in obj.items():
            if not isinstance(k, str):
                raise SecurityViolationError("INVALID_KEY", "Todas las claves JSON deben ser strings.")
            if k in FORBIDDEN_KEYS:
                raise SecurityViolationError(
                    "FORBIDDEN_KEY",
                    f"Clave potencialmente peligrosa rechazada: {k}",
                )
            inspect_object_safety(v, max_depth=max_depth, _depth=_depth + 1)
    elif isinstance(obj, list):
        for item in obj:
            inspect_object_safety(item, max_depth=max_depth, _depth=_depth + 1)
    elif isinstance(obj, float):
        if math.isnan(obj) or math.isinf(obj):
            raise SecurityViolationError("INVALID_NUMBER", "No se permiten valores NaN o Infinity.")


def parse_safe_json(raw: str | bytes, *, max_bytes: int = MAX_JSON_BYTES) -> Any:
    """Parsea JSON aplicando límites estrictos de tamaño, profundidad, constantes y claves."""
    if isinstance(raw, str):
        encoded = raw.encode("utf-8", errors="strict")
    elif isinstance(raw, (bytes, bytearray)):
        encoded = bytes(raw)
    else:
        raise SecurityViolationError("INVALID_PAYLOAD", "El payload JSON debe ser texto o bytes UTF-8.")

    if len(encoded) > max_bytes:
        raise SecurityViolationError(
            "PAYLOAD_TOO_LARGE",
            f"El payload excede el tamaño máximo permitido ({max_bytes} bytes).",
        )

    def _pairs_hook(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
        result: dict[str, Any] = {}
        for k, v in pairs:
            if k in FORBIDDEN_KEYS:
                raise SecurityViolationError(
                    "FORBIDDEN_KEY",
                    f"Clave prohibida detectada en JSON: {k}",
                )
            result[k] = v
        return result

    try:
        text = encoded.decode("utf-8")
        parsed = json.loads(
            text,
            parse_constant=_reject_non_finite_constant,
            object_pairs_hook=_pairs_hook,
        )
    except SecurityViolationError:
        raise
    except UnicodeDecodeError as exc:
        raise SecurityViolationError("INVALID_ENCODING", "Codificación UTF-8 inválida.") from exc
    except RecursionError as exc:
        raise SecurityViolationError("JSON_DEPTH_EXCEEDED", "Profundidad excesiva en JSON.") from exc
    except json.JSONDecodeError as exc:
        raise SecurityViolationError("MALFORMED_JSON", "Formato JSON inválido o corrupto.") from exc

    inspect_object_safety(parsed, max_depth=MAX_JSON_DEPTH)
    return parsed


def validate_short_text(value: Any, field_name: str, *, allow_empty: bool = False, max_len: int = MAX_SHORT_TEXT) -> str:
    if not isinstance(value, str):
        raise SecurityViolationError("INVALID_STRING", f"El campo '{field_name}' debe ser texto.")
    cleaned = value.replace("\x00", "").strip()
    if not allow_empty and not cleaned:
        raise SecurityViolationError("EMPTY_STRING", f"El campo '{field_name}' no puede estar vacío.")
    if len(cleaned) > max_len:
        raise SecurityViolationError(
            "STRING_TOO_LONG",
            f"El campo '{field_name}' supera los {max_len} caracteres permitidos.",
        )
    return cleaned


def validate_long_text(value: Any, field_name: str, *, max_len: int = MAX_LONG_TEXT) -> str:
    if not isinstance(value, str):
        raise SecurityViolationError("INVALID_STRING", f"El campo '{field_name}' debe ser texto.")
    cleaned = value.replace("\x00", "")
    if len(cleaned) > max_len:
        raise SecurityViolationError(
            "STRING_TOO_LONG",
            f"El campo '{field_name}' supera los {max_len} caracteres permitidos.",
        )
    return cleaned


def validate_cents(value: Any, *, allow_zero: bool = False, allow_negative: bool = False) -> int:
    """Valida montos monetarios expresados exclusivamente en centavos enteros."""
    if isinstance(value, bool) or not isinstance(value, int):
        raise SecurityViolationError(
            "INVALID_AMOUNT",
            "El monto debe ser un entero exacto en centavos (sin decimales flotantes).",
        )
    if not allow_negative and value < 0:
        raise SecurityViolationError("NEGATIVE_AMOUNT", "El monto no puede ser negativo.")
    if not allow_zero and value == 0:
        raise SecurityViolationError("ZERO_AMOUNT", "El monto debe ser mayor que cero.")
    if abs(value) > MAX_MONEY_CENTS:
        raise SecurityViolationError(
            "AMOUNT_OUT_OF_RANGE",
            "El monto supera el límite máximo permitido (999.999.999,99).",
        )
    return value


def sanitize_codex_slug(raw_name: Any) -> str:
    """Valida y normaliza un nombre de archivo de códice sin separadores ni nombres reservados."""
    if not isinstance(raw_name, str):
        raise SecurityViolationError("INVALID_FILENAME", "Nombre de códice inválido.")

    candidate = raw_name.strip()
    if candidate.lower().endswith(".codex.json"):
        candidate = candidate[: -len(".codex.json")]
    elif candidate.lower().endswith(".json"):
        candidate = candidate[: -len(".json")]

    if not candidate or "." in candidate or "/" in candidate or "\\" in candidate or ":" in candidate or "\x00" in candidate:
        raise SecurityViolationError(
            "PATH_TRAVERSAL_BLOCKED",
            "El identificador de archivo contiene caracteres o secuencias de ruta prohibidos.",
        )

    stem_upper = candidate.split(".")[0].upper()
    if stem_upper in WINDOWS_RESERVED_NAMES:
        raise SecurityViolationError(
            "RESERVED_WINDOWS_NAME",
            f"El nombre '{candidate}' está reservado por el sistema operativo.",
        )

    if not _SAFE_SLUG_RE.match(candidate):
        raise SecurityViolationError(
            "INVALID_FILENAME",
            "Use únicamente letras, números, guiones y guiones bajos (máx. 64 caracteres).",
        )

    return candidate.lower()


def ensure_path_within(target: Path, allowed_root: Path) -> Path:
    """Resuelve ambas rutas y garantiza que `target` esté estrictamente dentro de `allowed_root`."""
    resolved_root = allowed_root.resolve()
    resolved_target = target.resolve()
    if resolved_target == resolved_root or not resolved_target.is_relative_to(resolved_root):
        raise SecurityViolationError(
            "PATH_OUTSIDE_SANDBOX",
            "Operación bloqueada fuera del directorio autorizado.",
        )
    return resolved_target


def safe_codex_file_path(codexes_dir: Path, slug_or_filename: str) -> Path:
    """Construye una ruta segura `*.codex.json` confinada a `codexes_dir`."""
    slug = sanitize_codex_slug(slug_or_filename)
    candidate = codexes_dir / f"{slug}.codex.json"
    return ensure_path_within(candidate, codexes_dir)


def detect_image_mime_by_magic(data: bytes) -> str:
    """Detecta MIME permitido exclusivamente mediante magic bytes (prohíbe SVG y otros formatos)."""
    if len(data) < 12:
        raise SecurityViolationError("INVALID_IMAGE", "Archivo de imagen demasiado pequeño o vacío.")

    head_lower = data[:256].lstrip().lower()
    if head_lower.startswith(b"<svg") or head_lower.startswith(b"<?xml") or b"<svg" in head_lower:
        raise SecurityViolationError("SVG_FORBIDDEN", "Las imágenes SVG de usuario están prohibidas por seguridad.")

    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"

    raise SecurityViolationError(
        "INVALID_IMAGE_MAGIC",
        "Formato de imagen no permitido. Solo se aceptan PNG, JPEG o WebP auténticos.",
    )


def detect_vault_doc_mime_by_magic(data: bytes) -> tuple[str, str]:
    """Valida por magic bytes archivos de Bóveda Documental (únicamente PDF, PNG o JPG auténticos)."""
    if not isinstance(data, (bytes, bytearray)):
        raise SecurityViolationError("INVALID_VAULT_DOC", "Contenido de documento inválido.")
    raw = bytes(data)
    if len(raw) < 8:
        raise SecurityViolationError("INVALID_VAULT_DOC", "Archivo demasiado pequeño o vacío.")
    if len(raw) > MAX_VAULT_DOC_BYTES:
        raise SecurityViolationError("VAULT_DOC_TOO_LARGE", "El documento supera el límite máximo de 25 MB.")

    head_lower = raw[:256].lstrip().lower()
    if head_lower.startswith(b"<svg") or head_lower.startswith(b"<html") or head_lower.startswith(b"<!doctype"):
        raise SecurityViolationError("FORBIDDEN_VAULT_DOC", "Formato HTML/SVG prohibido en la Bóveda Documental.")

    if raw.startswith(b"%PDF-"):
        return ("application/pdf", ".pdf")
    if raw.startswith(b"\x89PNG\r\n\x1a\n"):
        return ("image/png", ".png")
    if raw.startswith(b"\xff\xd8\xff"):
        return ("image/jpeg", ".jpg")

    raise SecurityViolationError(
        "INVALID_VAULT_DOC_MAGIC",
        "Formato no permitido por cabecera binaria (magic bytes). Solo se aceptan PDF, PNG o JPG auténticos.",
    )


def validate_and_normalize_image(raw_bytes: bytes) -> str:
    """Verifica magic bytes, tamaño <= 2 MB, decodifica raster real, escala a máx 512x512 y re-codifica."""
    if not isinstance(raw_bytes, (bytes, bytearray)):
        raise SecurityViolationError("INVALID_IMAGE", "Datos binarios de imagen inválidos.")
    raw = bytes(raw_bytes)
    if len(raw) > MAX_IMAGE_BYTES:
        raise SecurityViolationError("IMAGE_TOO_LARGE", "La imagen supera el límite máximo de 2 MB.")

    mime = detect_image_mime_by_magic(raw)

    img = QImage.fromData(raw)
    if img.isNull() or img.width() <= 0 or img.height() <= 0:
        raise SecurityViolationError("CORRUPT_IMAGE", "No se pudo decodificar la imagen raster.")

    if img.width() > MAX_IMAGE_DIMENSION or img.height() > MAX_IMAGE_DIMENSION:
        img = img.scaled(
            MAX_IMAGE_DIMENSION,
            MAX_IMAGE_DIMENSION,
            Qt.AspectRatioMode.KeepAspectRatio,
            Qt.TransformationMode.SmoothTransformation,
        )

    buf = QBuffer()
    buf.open(QIODevice.OpenModeFlag.WriteOnly)
    # Re-codificamos siempre desde el buffer de píxeles limpios para eliminar metadatos/payloads ocultos
    if mime == "image/jpeg":
        ok = img.save(buf, "JPEG", 88)
        out_mime = "image/jpeg"
    elif mime == "image/webp":
        ok = img.save(buf, "WEBP", 88)
        if not ok:
            buf.buffer().clear()
            buf.seek(0)
            ok = img.save(buf, "PNG")
            out_mime = "image/png"
        else:
            out_mime = "image/webp"
    else:
        ok = img.save(buf, "PNG")
        out_mime = "image/png"

    if not ok:
        raise SecurityViolationError("IMAGE_ENCODE_ERROR", "Error al procesar la imagen.")

    b64 = base64.b64encode(bytes(buf.data())).decode("ascii")
    return f"data:{out_mime};base64,{b64}"


def detect_media_ext_by_magic(data: bytes) -> tuple[str, str]:
    """Detecta MIME y extensión permitidos por magic bytes (PNG, JPEG, WebP, GIF; prohíbe SVG)."""
    if len(data) < 6:
        raise SecurityViolationError("INVALID_IMAGE", "Archivo de media demasiado pequeño o vacío.")

    head_lower = data[:256].lstrip().lower()
    if head_lower.startswith(b"<svg") or head_lower.startswith(b"<?xml") or b"<svg" in head_lower:
        raise SecurityViolationError("SVG_FORBIDDEN", "Las imágenes SVG de usuario están prohibidas por seguridad.")

    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png", "png"
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg", "jpg"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp", "webp"
    if data[:6] in (b"GIF87a", b"GIF89a"):
        return "image/gif", "gif"

    raise SecurityViolationError(
        "INVALID_IMAGE_MAGIC",
        "Formato de imagen no permitido. Solo se aceptan PNG, JPEG, WebP o GIF auténticos.",
    )


def validate_media_rel_path(value: Any) -> str:
    """Valida una ruta relativa segura del tipo 'data/media/<archivo>.<ext>'."""
    if not isinstance(value, str):
        raise SecurityViolationError("INVALID_MEDIA_PATH", "Ruta de media inválida.")
    cleaned = value.strip().replace("\\", "/")
    if ".." in cleaned or ":" in cleaned or "\x00" in cleaned:
        raise SecurityViolationError("PATH_TRAVERSAL_BLOCKED", "Ruta de media fuera de sandbox.")
    if not _MEDIA_REL_PATH_RE.match(cleaned):
        raise SecurityViolationError(
            "INVALID_MEDIA_PATH",
            "La ruta de media debe tener formato 'data/media/<nombre>.(png|jpg|jpeg|webp|gif)'.",
        )
    return cleaned


def validate_portrait_data_uri(portrait: str) -> str:
    """Valida una ruta 'data/media/...' o cadena data:image/* (incluye GIF, sin límite artificial de 750k/6MB)."""
    if portrait == "":
        return ""
    if not isinstance(portrait, str):
        raise SecurityViolationError("INVALID_PORTRAIT", "Retrato inválido.")
    cleaned = portrait.strip()
    if not cleaned:
        return ""
    if cleaned.startswith("data/media/") or cleaned.startswith("data\\media\\"):
        return validate_media_rel_path(cleaned)
    lowered = cleaned.lower()
    if "http://" in lowered or "https://" in lowered or "image/svg" in lowered:
        raise SecurityViolationError(
            "UNSAFE_PORTRAIT_URI",
            "Solo se permiten retratos locales en data/media/ o data:image/(png|jpeg|webp|gif);base64.",
        )
    match = _DATA_IMAGE_PREFIX_RE.match(cleaned)
    if not match:
        raise SecurityViolationError(
            "UNSAFE_PORTRAIT_URI",
            "Solo se permiten retratos locales en data/media/ o data:image/(png|jpeg|webp|gif);base64.",
        )
    b64_clean = re.sub(r"\s+", "", match.group(2))
    if not b64_clean:
        raise SecurityViolationError("INVALID_PORTRAIT", "Base64 vacío en retrato.")
    try:
        raw = base64.b64decode(b64_clean, validate=True)
    except Exception as exc:
        raise SecurityViolationError("INVALID_PORTRAIT", "Codificación Base64 de retrato inválida.") from exc
    if len(raw) > MAX_MEDIA_FILE_BYTES:
        raise SecurityViolationError("IMAGE_TOO_LARGE", "La imagen supera el límite máximo permitido (50 MB).")
    mime, _ = detect_media_ext_by_magic(raw)
    return f"data:{mime};base64,{b64_clean}"


def has_dependency_cycle(nodes: list[dict[str, Any]]) -> bool:
    """Detecta cualquier ciclo dirigido (incluyendo auto-dependencia) en los nodos de una campaña."""
    active_nodes = [n for n in nodes if isinstance(n, dict) and n.get("deleted_at") is None]
    adj: dict[str, list[str]] = {}
    valid_ids = {str(n["id"]) for n in active_nodes if "id" in n}

    for node in active_nodes:
        nid = str(node["id"])
        reqs = [str(r) for r in node.get("requires", [])]
        # Si un nodo se apunta a sí mismo o a un requisito inexistente dentro del grafo
        for r in reqs:
            if r == nid:
                return True
        adj[nid] = [r for r in reqs if r in valid_ids]

    # DFS con 3 colores: 0 = no visitado, 1 = en pila actual, 2 = completado
    state: dict[str, int] = {nid: 0 for nid in valid_ids}

    def _visit(u: str) -> bool:
        state[u] = 1
        for v in adj.get(u, ()):
            st = state.get(v, 0)
            if st == 1:
                return True
            if st == 0 and _visit(v):
                return True
        state[u] = 2
        return False

    for nid in valid_ids:
        if state[nid] == 0 and _visit(nid):
            return True
    return False


class WriteRateLimiter:
    """Limitador simple por ventana deslizante para proteger slots de escritura."""

    def __init__(self, max_calls: int = 80, window_seconds: float = 2.0) -> None:
        self._max_calls = max_calls
        self._window = window_seconds
        self._timestamps: deque[float] = deque()

    def check(self) -> None:
        now = time.monotonic()
        cutoff = now - self._window
        while self._timestamps and self._timestamps[0] < cutoff:
            self._timestamps.popleft()
        if len(self._timestamps) >= self._max_calls:
            raise SecurityViolationError(
                "RATE_LIMITED",
                "Demasiadas operaciones de escritura seguidas. Espere un instante.",
            )
        self._timestamps.append(now)


class LocalOnlyUrlInterceptor(QWebEngineUrlRequestInterceptor):
    """Bloquea toda petición http/https/ftp/ws/wss y restringe file:// al directorio UI y extras permitidos."""

    BLOCKED_SCHEMES = frozenset({"http", "https", "ftp", "ws", "wss", "qrc", "javascript", "vbscript"})

    def __init__(
        self,
        ui_dir: Path,
        parent: Any = None,
        extra_allowed_dirs: Sequence[Path | str] | None = None,
    ) -> None:
        super().__init__(parent)
        self._ui_root = ui_dir.resolve()
        self._extra_roots: tuple[Path, ...] = tuple(
            Path(d).resolve() for d in (extra_allowed_dirs or ()) if d is not None
        )

    def interceptRequest(self, info: QWebEngineUrlRequestInfo) -> None:
        url: QUrl = info.requestUrl()
        scheme = url.scheme().lower()

        if scheme in self.BLOCKED_SCHEMES:
            info.block(True)
            return

        if scheme in {"data", "blob"}:
            return

        if scheme == "file":
            local_file = url.toLocalFile()
            if not local_file:
                info.block(True)
                return
            try:
                resolved = Path(local_file).resolve()
                allowed_roots = (self._ui_root, *self._extra_roots)
                if not any(resolved == root or resolved.is_relative_to(root) for root in allowed_roots):
                    info.block(True)
            except Exception:
                info.block(True)
            return

        # Cualquier otro esquema desconocido queda bloqueado por defecto
        info.block(True)


class LockedWebEnginePage(QWebEnginePage):
    """QWebEnginePage endurecida que bloquea navegaciones externas y ventanas emergentes."""

    def __init__(self, profile: Any, ui_dir: Path, logger: Any = None, parent: Any = None) -> None:
        super().__init__(profile, parent)
        self._ui_root = ui_dir.resolve()
        self._logger = logger

    def acceptNavigationRequest(self, url: QUrl, nav_type: QWebEnginePage.NavigationType, is_main_frame: bool) -> bool:
        _ = (nav_type, is_main_frame)
        if url.scheme().lower() != "file":
            if self._logger:
                self._logger.warning("Navegación bloqueada a esquema no local: %s", url.scheme())
            return False
        local_path = url.toLocalFile()
        if not local_path:
            return False
        try:
            resolved = Path(local_path).resolve()
            allowed = resolved == self._ui_root or resolved.is_relative_to(self._ui_root)
            if not allowed and self._logger:
                self._logger.warning("Navegación bloqueada fuera de UI_DIR.")
            return allowed
        except Exception:
            return False

    def createWindow(self, _type: QWebEnginePage.WebWindowType) -> QWebEnginePage | None:
        return None

    def javaScriptConsoleMessage(
        self,
        level: QWebEnginePage.JavaScriptConsoleMessageLevel,
        message: str,
        line_number: int,
        source_id: str,
    ) -> None:
        if self._logger:
            src_name = Path(source_id).name if source_id else "inline"
            if level == QWebEnginePage.JavaScriptConsoleMessageLevel.ErrorMessageLevel:
                self._logger.error("JS Error [%s:%d]: %s", src_name, line_number, message)
            elif level == QWebEnginePage.JavaScriptConsoleMessageLevel.WarningMessageLevel:
                self._logger.warning("JS Warn [%s:%d]: %s", src_name, line_number, message)
            else:
                self._logger.debug("JS Info [%s:%d]: %s", src_name, line_number, message)


# =============================================================================
# Motor Criptográfico E2EE Offline (AES-256-GCM + PBKDF2-HMAC-SHA256 >= 310k)
# + Bóveda portable .apexvault (anti-Zip-Slip) + Sanitización XSS
# =============================================================================

E2EE_KDF_ITERATIONS: int = 310_000
E2EE_SALT_BYTES: int = 16
E2EE_NONCE_BYTES: int = 12
E2EE_KEY_BYTES: int = 32
APEXVAULT_MAGIC: bytes = b"APXVLT01"
APEXVAULT_MAX_BYTES: int = 64 * 1024 * 1024
APEXVAULT_MAX_FILES: int = 512
APEXVAULT_MAX_UNCOMPRESSED_BYTES: int = 128 * 1024 * 1024

_RECOVERY_ALPHABET: str = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
_WINDOWS_DRIVE_RE = re.compile(r"^[a-zA-Z]:")
_SCRIPT_BLOCK_RE = re.compile(r"<\s*(script|style|iframe|object|embed)\b[^>]*>.*?<\s*/\s*\1\s*>", re.IGNORECASE | re.DOTALL)
_EVENT_ATTR_RE = re.compile(r"\bon[a-z]+\s*=", re.IGNORECASE)
_JS_URI_RE = re.compile(r"javascript\s*:", re.IGNORECASE)


def _secret_to_bytes(secret: str | bytes) -> bytes:
    if isinstance(secret, bytes):
        raw = secret
    elif isinstance(secret, str):
        raw = secret.encode("utf-8")
    else:
        raise SecurityViolationError("INVALID_SECRET", "La clave secreta debe ser texto o bytes.")
    if not raw:
        raise SecurityViolationError("EMPTY_SECRET", "La clave secreta no puede estar vacía.")
    return raw


def derive_key_pbkdf2(
    secret: str | bytes,
    salt: bytes,
    *,
    iterations: int = E2EE_KDF_ITERATIONS,
) -> bytes:
    """Deriva una clave de 256 bits con PBKDF2-HMAC-SHA256 (>= 310.000 iteraciones)."""
    if not isinstance(salt, (bytes, bytearray)) or len(salt) < E2EE_SALT_BYTES:
        raise SecurityViolationError("INVALID_SALT", "Salt criptográfico inválido o demasiado corto.")
    if not isinstance(iterations, int) or iterations < E2EE_KDF_ITERATIONS:
        raise SecurityViolationError(
            "WEAK_KDF",
            f"Iteraciones PBKDF2 insuficientes (mínimo {E2EE_KDF_ITERATIONS}).",
        )
    kdf = PBKDF2HMAC(
        algorithm=hashes.SHA256(),
        length=E2EE_KEY_BYTES,
        salt=bytes(salt),
        iterations=iterations,
    )
    return kdf.derive(_secret_to_bytes(secret))


def generate_recovery_key() -> str:
    """Genera una Clave de Recuperación única en bloques legibles (~100 bits de entropía)."""
    blocks = [
        "".join(secrets.choice(_RECOVERY_ALPHABET) for _ in range(4))
        for _ in range(5)
    ]
    return "APEX-" + "-".join(blocks)


def normalize_recovery_key(raw: str) -> str:
    """Normaliza una Clave de Recuperación ingresada por el usuario."""
    cleaned = re.sub(r"[^A-Za-z0-9]", "", str(raw or "")).upper()
    if cleaned.startswith("APEX"):
        cleaned = cleaned[4:]
    if len(cleaned) != 20:
        raise SecurityViolationError(
            "INVALID_RECOVERY_KEY",
            "Formato de Clave de Recuperación inválido.",
        )
    blocks = [cleaned[i : i + 4] for i in range(0, 20, 4)]
    return "APEX-" + "-".join(blocks)


def encrypt_with_raw_key(
    plaintext: bytes,
    key: bytes,
    *,
    aad: bytes = b"apex.e2ee.v1",
) -> dict[str, Any]:
    """Cifra bytes usando una clave cruda de 32 bytes con AES-256-GCM y nonce único de 12 bytes."""
    if not isinstance(key, (bytes, bytearray)) or len(key) != E2EE_KEY_BYTES:
        raise SecurityViolationError("INVALID_KEY", "La clave AES-256 debe tener exactamente 32 bytes.")
    if not isinstance(plaintext, (bytes, bytearray)):
        raise SecurityViolationError("INVALID_PLAINTEXT", "El contenido a cifrar debe ser bytes.")
    nonce = os.urandom(E2EE_NONCE_BYTES)
    aad_bytes = bytes(aad) if aad is not None else b""
    ct = AESGCM(bytes(key)).encrypt(nonce, bytes(plaintext), aad_bytes)
    return {
        "v": 1,
        "alg": "AES-256-GCM",
        "nonce_b64": base64.b64encode(nonce).decode("ascii"),
        "aad_b64": base64.b64encode(aad_bytes).decode("ascii"),
        "ciphertext_b64": base64.b64encode(ct).decode("ascii"),
    }


def decrypt_with_raw_key(
    envelope: dict[str, Any],
    key: bytes,
    *,
    expected_aad: bytes | None = None,
) -> bytes:
    """Descifra un sobre AES-256-GCM con clave cruda de 32 bytes; rechaza cualquier alteración."""
    if not isinstance(envelope, dict):
        raise SecurityViolationError("DECRYPT_FAILED", "Sobre cifrado inválido.")
    if envelope.get("alg") != "AES-256-GCM":
        raise SecurityViolationError("DECRYPT_FAILED", "Algoritmo de cifrado no soportado.")
    if not isinstance(key, (bytes, bytearray)) or len(key) != E2EE_KEY_BYTES:
        raise SecurityViolationError("INVALID_KEY", "La clave AES-256 debe tener exactamente 32 bytes.")
    try:
        nonce = base64.b64decode(str(envelope["nonce_b64"]), validate=True)
        aad_bytes = base64.b64decode(str(envelope.get("aad_b64", "")), validate=True)
        ct = base64.b64decode(str(envelope["ciphertext_b64"]), validate=True)
    except Exception as exc:
        raise SecurityViolationError("DECRYPT_FAILED", "Sobre cifrado corrupto o malformado.") from exc
    if len(nonce) != E2EE_NONCE_BYTES or len(ct) < 16:
        raise SecurityViolationError("DECRYPT_FAILED", "Parámetros AES-GCM inválidos.")
    if expected_aad is not None and aad_bytes != expected_aad:
        raise SecurityViolationError("DECRYPT_FAILED", "Contexto autenticado (AAD) inconsistente.")
    try:
        return AESGCM(bytes(key)).decrypt(nonce, ct, aad_bytes)
    except InvalidTag as exc:
        raise SecurityViolationError("DECRYPT_FAILED", "Clave incorrecta o datos alterados (falló verificación GCM).") from exc
    except Exception as exc:
        raise SecurityViolationError("DECRYPT_FAILED", "No se pudo descifrar el contenido.") from exc


def encrypt_aes_gcm_envelope(
    plaintext: bytes,
    secret: str | bytes,
    *,
    aad: bytes = b"apex.e2ee.v1",
    iterations: int = E2EE_KDF_ITERATIONS,
) -> dict[str, Any]:
    """Cifra bytes con PBKDF2-HMAC-SHA256 (salt 16B) + AES-256-GCM (nonce 12B)."""
    salt = os.urandom(E2EE_SALT_BYTES)
    key = derive_key_pbkdf2(secret, salt, iterations=iterations)
    env = encrypt_with_raw_key(plaintext, key, aad=aad)
    env["kdf"] = "PBKDF2-HMAC-SHA256"
    env["iterations"] = int(iterations)
    env["salt_b64"] = base64.b64encode(salt).decode("ascii")
    return env


def decrypt_aes_gcm_envelope(
    envelope: dict[str, Any],
    secret: str | bytes,
    *,
    expected_aad: bytes | None = None,
) -> bytes:
    """Descifra un sobre PBKDF2 + AES-256-GCM validando KDF, iteraciones y tag GCM."""
    if not isinstance(envelope, dict):
        raise SecurityViolationError("DECRYPT_FAILED", "Sobre cifrado inválido.")
    if envelope.get("kdf") != "PBKDF2-HMAC-SHA256":
        raise SecurityViolationError("DECRYPT_FAILED", "KDF no soportado.")
    iterations = envelope.get("iterations")
    if not isinstance(iterations, int) or iterations < E2EE_KDF_ITERATIONS:
        raise SecurityViolationError("DECRYPT_FAILED", "Parámetros KDF inválidos o degradados.")
    try:
        salt = base64.b64decode(str(envelope["salt_b64"]), validate=True)
    except Exception as exc:
        raise SecurityViolationError("DECRYPT_FAILED", "Salt cifrado inválido.") from exc
    key = derive_key_pbkdf2(secret, salt, iterations=iterations)
    return decrypt_with_raw_key(envelope, key, expected_aad=expected_aad)


def _master_key_fingerprint(master_key: bytes) -> str:
    return hashlib.sha256(b"apex.mk.fp:" + master_key).hexdigest()[:24]


def create_master_key_bundle(pin: str) -> tuple[dict[str, Any], str, bytes]:
    """Genera una Master Key de 32 bytes y la envuelve doblemente: con PIN y con Clave de Recuperación."""
    pin_str = str(pin or "").strip()
    if len(pin_str) < 4:
        raise SecurityViolationError("WEAK_PIN", "El PIN o clave maestra debe tener al menos 4 caracteres.")
    master_key = os.urandom(E2EE_KEY_BYTES)
    recovery_key = generate_recovery_key()
    pin_wrap = encrypt_aes_gcm_envelope(master_key, pin_str, aad=b"apex.mk.pin.v1")
    recovery_wrap = encrypt_aes_gcm_envelope(master_key, recovery_key, aad=b"apex.mk.recovery.v1")
    bundle = {
        "version": 1,
        "kdf": "PBKDF2-HMAC-SHA256",
        "iterations": E2EE_KDF_ITERATIONS,
        "key_fingerprint": _master_key_fingerprint(master_key),
        "pin_wrap": pin_wrap,
        "recovery_wrap": recovery_wrap,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    return bundle, recovery_key, master_key


def unwrap_master_key_with_pin(bundle: dict[str, Any], pin: str) -> bytes:
    """Desenvuelve la Master Key usando el PIN del usuario."""
    if not isinstance(bundle, dict) or not isinstance(bundle.get("pin_wrap"), dict):
        raise SecurityViolationError("DECRYPT_FAILED", "Configuración de clave maestra inválida.")
    mk = decrypt_aes_gcm_envelope(bundle["pin_wrap"], str(pin or "").strip(), expected_aad=b"apex.mk.pin.v1")
    if len(mk) != E2EE_KEY_BYTES or _master_key_fingerprint(mk) != bundle.get("key_fingerprint"):
        raise SecurityViolationError("DECRYPT_FAILED", "PIN incorrecto o huella de clave inconsistente.")
    return mk


def unwrap_master_key_with_recovery(bundle: dict[str, Any], recovery_key: str) -> bytes:
    """Desenvuelve la Master Key usando la Clave de Recuperación única."""
    if not isinstance(bundle, dict) or not isinstance(bundle.get("recovery_wrap"), dict):
        raise SecurityViolationError("DECRYPT_FAILED", "Configuración de recuperación inválida.")
    normalized = normalize_recovery_key(recovery_key)
    mk = decrypt_aes_gcm_envelope(bundle["recovery_wrap"], normalized, expected_aad=b"apex.mk.recovery.v1")
    if len(mk) != E2EE_KEY_BYTES or _master_key_fingerprint(mk) != bundle.get("key_fingerprint"):
        raise SecurityViolationError("DECRYPT_FAILED", "Clave de Recuperación incorrecta.")
    return mk


def rewrap_master_key_with_new_pin(bundle: dict[str, Any], master_key: bytes, new_pin: str) -> dict[str, Any]:
    """Re-envuelve la misma Master Key con un nuevo PIN manteniendo intacta la Clave de Recuperación."""
    pin_str = str(new_pin or "").strip()
    if len(pin_str) < 4:
        raise SecurityViolationError("WEAK_PIN", "El nuevo PIN debe tener al menos 4 caracteres.")
    if len(master_key) != E2EE_KEY_BYTES or _master_key_fingerprint(master_key) != bundle.get("key_fingerprint"):
        raise SecurityViolationError("INVALID_KEY", "Master Key inválida para re-envoltura.")
    updated = dict(bundle)
    updated["pin_wrap"] = encrypt_aes_gcm_envelope(master_key, pin_str, aad=b"apex.mk.pin.v1")
    updated["updated_at"] = datetime.now(timezone.utc).isoformat()
    return updated


def validate_zip_member_safe(member_name: str, target_root: Path) -> Path:
    """Bloquea Path Traversal / Zip Slip (../, rutas absolutas, unidades Windows, nombres reservados)."""
    if not isinstance(member_name, str) or not member_name.strip():
        raise SecurityViolationError("ZIP_SLIP_BLOCKED", "Entrada de archivo vacía rechazada.")
    if "\x00" in member_name:
        raise SecurityViolationError("ZIP_SLIP_BLOCKED", "Byte nulo detectado en ruta de archivo.")
    raw = member_name.strip()
    if raw.startswith(("/", "\\")) or _WINDOWS_DRIVE_RE.match(raw) or raw.startswith("//") or raw.startswith("\\\\"):
        raise SecurityViolationError("ZIP_SLIP_BLOCKED", f"Ruta absoluta bloqueada en bóveda: {raw}")
    normalized = raw.replace("\\", "/")
    parts = [p for p in normalized.split("/") if p != ""]
    if not parts:
        raise SecurityViolationError("ZIP_SLIP_BLOCKED", "Ruta de archivo inválida en bóveda.")
    for part in parts:
        if part in {".", ".."}:
            raise SecurityViolationError("ZIP_SLIP_BLOCKED", f"Secuencia Path Traversal bloqueada: {raw}")
        if ":" in part:
            raise SecurityViolationError("ZIP_SLIP_BLOCKED", f"Carácter de unidad/stream bloqueado: {raw}")
        stem = part.split(".")[0].upper()
        if stem in WINDOWS_RESERVED_NAMES:
            raise SecurityViolationError("ZIP_SLIP_BLOCKED", f"Nombre reservado de Windows bloqueado: {raw}")
    root_resolved = target_root.resolve()
    candidate = (root_resolved.joinpath(*parts)).resolve()
    if candidate == root_resolved or not candidate.is_relative_to(root_resolved):
        raise SecurityViolationError("ZIP_SLIP_BLOCKED", f"Escape de directorio bloqueado: {raw}")
    return candidate


def pack_apexvault_bytes(
    files_map: dict[str, bytes],
    passphrase: str | bytes,
    *,
    metadata: dict[str, Any] | None = None,
    aad: bytes = b"apex.vault.v1",
) -> bytes:
    """Empaqueta archivos en un ZIP comprimido con manifiesto SHA-256 y lo cifra en formato .apexvault (AES-256-GCM)."""
    if not isinstance(files_map, dict) or not files_map:
        raise SecurityViolationError("EMPTY_VAULT", "No hay archivos para empaquetar en la bóveda.")
    if len(files_map) > APEXVAULT_MAX_FILES:
        raise SecurityViolationError("VAULT_TOO_MANY_FILES", "Demasiados archivos para empaquetar en la bóveda.")

    dummy_root = Path("C:/apex_vault_virtual_root") if os.name == "nt" else Path("/apex_vault_virtual_root")
    manifest_files: dict[str, dict[str, Any]] = {}
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, mode="w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
        for rel_name, raw_bytes in sorted(files_map.items()):
            norm_name = str(rel_name).replace("\\", "/")
            if norm_name == "manifest.json":
                continue
            validate_zip_member_safe(norm_name, dummy_root)
            data = bytes(raw_bytes)
            manifest_files[norm_name] = {
                "size": len(data),
                "sha256": hashlib.sha256(data).hexdigest(),
            }
            zf.writestr(norm_name, data)
        manifest = {
            "schema": "apex.vault.v1",
            "created_at": datetime.now(timezone.utc).isoformat(),
            "metadata": dict(metadata or {}),
            "files": manifest_files,
        }
        zf.writestr("manifest.json", json.dumps(manifest, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))

    zip_payload = buf.getvalue()
    compressed = zlib.compress(zip_payload, level=6)
    envelope = encrypt_aes_gcm_envelope(compressed, passphrase, aad=aad)
    header_json = json.dumps(envelope, ensure_ascii=True, separators=(",", ":")).encode("utf-8")
    return APEXVAULT_MAGIC + header_json


def unpack_apexvault_bytes(
    vault_bytes: bytes,
    passphrase: str | bytes,
    *,
    expected_aad: bytes = b"apex.vault.v1",
) -> tuple[dict[str, bytes], dict[str, Any]]:
    """Valida, descifra y extrae en memoria un archivo .apexvault con protección estricta contra tampering y Zip Slip."""
    if not isinstance(vault_bytes, (bytes, bytearray)):
        raise SecurityViolationError("DECRYPT_FAILED", "Archivo .apexvault inválido.")
    raw = bytes(vault_bytes)
    if len(raw) > APEXVAULT_MAX_BYTES:
        raise SecurityViolationError("VAULT_TOO_LARGE", "El archivo .apexvault excede el tamaño máximo permitido.")
    if not raw.startswith(APEXVAULT_MAGIC):
        raise SecurityViolationError("DECRYPT_FAILED", "Encabezado .apexvault inválido o corrupto.")

    envelope_raw = raw[len(APEXVAULT_MAGIC) :]
    try:
        envelope = parse_safe_json(envelope_raw, max_bytes=APEXVAULT_MAX_BYTES)
    except Exception as exc:
        raise SecurityViolationError("DECRYPT_FAILED", "Metadatos cifrados .apexvault corruptos.") from exc

    compressed = decrypt_aes_gcm_envelope(envelope, passphrase, expected_aad=expected_aad)
    try:
        zip_payload = zlib.decompress(compressed)
    except Exception as exc:
        raise SecurityViolationError("DECRYPT_FAILED", "Flujo comprimido .apexvault corrupto.") from exc

    return _extract_safe_zip_in_memory(zip_payload)


def _extract_safe_zip_in_memory(zip_payload: bytes) -> tuple[dict[str, bytes], dict[str, Any]]:
    """Extrae un ZIP en memoria rechazando Zip Slip, symlinks, bombas de descompresión y hashes inválidos."""
    dummy_root = Path("C:/apex_vault_virtual_root") if os.name == "nt" else Path("/apex_vault_virtual_root")
    files_map: dict[str, bytes] = {}
    total_bytes = 0
    try:
        zf_ctx = zipfile.ZipFile(io.BytesIO(zip_payload), mode="r")
    except Exception as exc:
        raise SecurityViolationError("INVALID_ARCHIVE", "Archivo ZIP interno inválido o dañado.") from exc

    with zf_ctx as zf:
        infos = zf.infolist()
        if len(infos) > APEXVAULT_MAX_FILES + 2:
            raise SecurityViolationError("VAULT_TOO_MANY_FILES", "La bóveda excede el límite de archivos permitido.")
        for info in infos:
            # Rechazar enlaces simbólicos Unix (0o120000)
            unix_mode = (info.external_attr >> 16) & 0o170000
            if unix_mode == 0o120000:
                raise SecurityViolationError("ZIP_SLIP_BLOCKED", f"Symlink bloqueado en bóveda: {info.filename}")
            if info.is_dir():
                validate_zip_member_safe(info.filename.rstrip("/"), dummy_root)
                continue
            validate_zip_member_safe(info.filename, dummy_root)
            if info.file_size > APEXVAULT_MAX_UNCOMPRESSED_BYTES:
                raise SecurityViolationError("VAULT_TOO_LARGE", "Entrada de bóveda excede tamaño seguro.")
            data = zf.read(info.filename)
            total_bytes += len(data)
            if total_bytes > APEXVAULT_MAX_UNCOMPRESSED_BYTES:
                raise SecurityViolationError("VAULT_TOO_LARGE", "Tamaño descomprimido excede el límite de seguridad.")
            norm = info.filename.replace("\\", "/")
            files_map[norm] = data

    manifest_raw = files_map.pop("manifest.json", None)
    if manifest_raw is None:
        raise SecurityViolationError("INVALID_ARCHIVE", "Falta manifest.json en la bóveda.")
    manifest = parse_safe_json(manifest_raw)
    if not isinstance(manifest, dict) or manifest.get("schema") != "apex.vault.v1":
        raise SecurityViolationError("INVALID_ARCHIVE", "Esquema de manifiesto inválido.")
    manifest_files = manifest.get("files")
    if not isinstance(manifest_files, dict):
        raise SecurityViolationError("INVALID_ARCHIVE", "Lista de archivos faltante en manifest.json.")

    for rel_name, entry in manifest_files.items():
        validate_zip_member_safe(str(rel_name), dummy_root)
        if rel_name not in files_map:
            raise SecurityViolationError("INTEGRITY_ERROR", f"Falta archivo declarado en manifiesto: {rel_name}")
        expected_hash = str((entry or {}).get("sha256", ""))
        actual_hash = hashlib.sha256(files_map[rel_name]).hexdigest()
        if not expected_hash or not secrets.compare_digest(expected_hash, actual_hash):
            raise SecurityViolationError("INTEGRITY_ERROR", f"Checksum SHA-256 inválido para {rel_name}.")

    return files_map, manifest


def sanitize_html_text(raw: Any, *, max_len: int = MAX_LONG_TEXT) -> str:
    """Neutraliza etiquetas peligrosas (<script>, on*=, javascript:) y escapa HTML para texto seguro."""
    text = str(raw if raw is not None else "")
    text = text.replace("\x00", "")
    text = _SCRIPT_BLOCK_RE.sub("", text)
    text = _EVENT_ATTR_RE.sub("", text)
    text = _JS_URI_RE.sub("", text)
    escaped = _html.escape(text, quote=True)
    if len(escaped) > max_len:
        return escaped[:max_len]
    return escaped
