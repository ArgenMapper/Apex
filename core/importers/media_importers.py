"""Importadores endurecidos para Entretenimiento (MyAnimeList, AniList, Letterboxd, Goodreads, BoardGameGeek).

Seguridad:
- Parser XML estrictamente inmune a XXE y Billion Laughs (rechaza cualquier <!DOCTYPE / <!ENTITY / entidades externas).
- Protegido contra bombas de descompresión .xml.gz (tope 20 MB descomprimidos).
- Sanitización XSS (<script>, on*=, javascript:, etiquetas HTML) y neutralización de CSV Formula Injection (=, +, -, @).
- Descarga de portadas anti-SSRF (solo HTTPS hacia hosts públicos resueltos, compresión local QImage JPEG max 260x380px).
- Modo offline por defecto; consulta pública a AniList GraphQL SOLO a pedido explícito desde backend Python (timeout 10s).
"""

from __future__ import annotations

import base64
import csv
import gzip
import io
import ipaddress
import json
import os
import re
import socket
import threading
import urllib.error
import urllib.parse
import urllib.request
import xml.parsers.expat as expat
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Any, Callable

from PySide6.QtCore import Qt
from PySide6.QtGui import QImage

from core.schemas import ensure_unified_state_defaults, new_uuid, now_local_iso
from core.security import SecurityViolationError, parse_safe_json

MAX_IMPORT_FILE_BYTES: int = 12 * 1024 * 1024
MAX_XML_UNCOMPRESSED_BYTES: int = 20 * 1024 * 1024
MAX_IMPORT_ITEMS: int = 5000
MAX_POSTER_DOWNLOAD_BYTES: int = 5 * 1024 * 1024

_DTD_OR_ENTITY_RE = re.compile(rb"<!\s*(doctype|entity|element|attlist)\b", re.IGNORECASE)
_SCRIPT_STYLE_RE = re.compile(r"<\s*(script|style|iframe|object|embed)\b[^>]*>.*?<\s*/\s*\1\s*>", re.IGNORECASE | re.DOTALL)
_HTML_TAG_RE = re.compile(r"<[^>]+>")
_EVENT_HANDLER_RE = re.compile(r"\bon[a-z]+\s*=", re.IGNORECASE)
_JS_SCHEME_RE = re.compile(r"javascript\s*:", re.IGNORECASE)
_FORMULA_PREFIX_CHARS = ("=", "+", "-", "@", "\t", "\r")
_NORM_KEY_RE = re.compile(r"[^a-z0-9]+")
_SOURCE_PLATFORM_NAMES = {"anilist", "myanimelist", "mal"}


def default_legal_platform(source: str, kind: str) -> str:
    """Mapea la fuente de importación a una plataforma legal de visualización real (nunca AniList/MAL)."""
    src = str(source or "").strip().lower()
    k = str(kind or "").strip().lower()
    if src in {"anilist", "anilist_user", "mal", "myanimelist"}:
        if k in {"book", "manga"}:
            return "Manga Plus / Físico"
        return "Crunchyroll"
    if src == "letterboxd":
        return "Cine / Streaming"
    if src == "goodreads":
        return "Libro físico / Kindle"
    if src == "bgg":
        return "Mesa física"
    return "Streaming / Físico"


def _normalize_completed_progress(status: str, current: int, total: int) -> int:
    """Regla obligatoria: si la obra está Completada y tiene total > 0, asigna watched == total cuando era 0 o menor."""
    if str(status or "").strip().lower() == "completed" and total > 0 and (current <= 0 or current < total):
        return total
    return max(0, current)


def _is_safe_public_poster_url(url: str) -> bool:
    """Bloquea cualquier URL no-HTTPS o dirigida a localhost/redes privadas (protección SSRF)."""
    raw = str(url or "").strip()
    if not raw or len(raw) > 512:
        return False
    try:
        parsed = urllib.parse.urlparse(raw)
    except Exception:
        return False
    if parsed.scheme.lower() != "https" or not parsed.hostname:
        return False
    host = parsed.hostname.strip().lower()
    if host in {"localhost", "localhost.localdomain"} or host.endswith(".local"):
        return False
    try:
        ip_obj = ipaddress.ip_address(host)
        return bool(ip_obj.is_global)
    except ValueError:
        pass
    try:
        infos = socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)
    except Exception:
        return False
    if not infos:
        return False
    for info in infos:
        addr_str = info[4][0].split("%")[0]
        try:
            ip_obj = ipaddress.ip_address(addr_str)
            if not ip_obj.is_global:
                return False
        except ValueError:
            return False
    return True


def save_poster_bytes_compressed(
    raw_bytes: bytes,
    dest_path: Path,
    *,
    max_w: int = 260,
    max_h: int = 380,
    quality: int = 80,
) -> bool:
    """Decodifica imagen en memoria, escala a max 260x380px y guarda JPEG compacto (~15-25 KB)."""
    if not raw_bytes or len(raw_bytes) > MAX_POSTER_DOWNLOAD_BYTES:
        return False
    img = QImage()
    if not img.loadFromData(raw_bytes):
        return False
    if img.width() > max_w or img.height() > max_h:
        img = img.scaled(
            max_w,
            max_h,
            Qt.AspectRatioMode.KeepAspectRatio,
            Qt.TransformationMode.SmoothTransformation,
        )
    dest_path.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest_path.with_suffix(".jpg.tmp")
    if not img.save(str(tmp), "JPG", int(quality)):
        try:
            if tmp.exists():
                tmp.unlink()
        except Exception:
            pass
        return False
    os.replace(tmp, dest_path)
    return dest_path.is_file() and dest_path.stat().st_size > 0


def _download_single_poster(url: str, dest_path: Path, *, timeout: float = 8.0) -> bool:
    if not _is_safe_public_poster_url(url):
        return False

    class _SafePosterRedirectHandler(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, req, fp, code, msg, headers_r, newurl):
            if not _is_safe_public_poster_url(newurl):
                raise urllib.error.URLError("Unsafe poster redirect blocked")
            return super().redirect_request(req, fp, code, msg, headers_r, newurl)

    req = urllib.request.Request(
        url,
        method="GET",
        headers={
            "Accept": "image/jpeg,image/png,image/webp,*/*;q=0.5",
            "User-Agent": "Apex-Desktop/2.0",
        },
    )
    try:
        opener = urllib.request.build_opener(_SafePosterRedirectHandler())
        with opener.open(req, timeout=float(timeout)) as resp:
            if resp.status and resp.status >= 400:
                return False
            raw = resp.read(MAX_POSTER_DOWNLOAD_BYTES + 1)
            if len(raw) > MAX_POSTER_DOWNLOAD_BYTES:
                return False
    except Exception:
        return False
    return save_poster_bytes_compressed(raw, dest_path)


def download_and_cache_posters(
    items: list[dict[str, Any]],
    posters_dir: Path,
    *,
    max_workers: int = 6,
    timeout: float = 8.0,
    progress_cb: Callable[[int, int, str], None] | None = None,
) -> dict[str, Any]:
    """Descarga y comprime portadas en paralelo (ThreadPoolExecutor) dentro de `posters_dir/<id>.jpg`."""
    posters_dir.mkdir(parents=True, exist_ok=True)
    jobs: list[tuple[dict[str, Any], str, Path]] = []
    for it in items:
        if not isinstance(it, dict):
            continue
        item_id = str(it.get("id") or "").strip()
        if not item_id:
            continue
        safe_id = re.sub(r"[^a-zA-Z0-9_-]", "_", item_id)[:64]
        expected_name = f"{safe_id}.jpg"
        dest = posters_dir / expected_name
        if dest.is_file() and dest.stat().st_size > 0:
            it["poster_file"] = expected_name
            it.pop("posterDataUrl", None)
            continue
        url = str(it.get("poster_url") or it.get("posterUrl") or "").strip()
        if url.startswith("https://"):
            jobs.append((it, url, dest))

    total = len(jobs)
    if total == 0:
        return {"downloaded": 0, "failed": 0, "total_jobs": 0}

    downloaded = 0
    failed = 0
    done = 0
    lock = threading.Lock()
    if progress_cb:
        progress_cb(0, total, f"Descargando portadas 0 / {total}")

    with ThreadPoolExecutor(max_workers=max(1, min(8, int(max_workers))), thread_name_prefix="apex-posters") as pool:
        fut_map = {pool.submit(_download_single_poster, url, dest, timeout=timeout): (it, dest) for it, url, dest in jobs}
        for fut in as_completed(fut_map):
            it, dest = fut_map[fut]
            ok = False
            try:
                ok = bool(fut.result())
            except Exception:
                ok = False
            with lock:
                done += 1
                if ok:
                    it["poster_file"] = dest.name
                    it.pop("posterDataUrl", None)
                    downloaded += 1
                else:
                    failed += 1
                if progress_cb:
                    progress_cb(done, total, f"Descargando portadas {done} / {total}")

    return {"downloaded": downloaded, "failed": failed, "total_jobs": total}


def sanitize_csv_export_cell(raw: Any) -> str:
    """Neutraliza CSV Formula Injection (=CMD|..., +..., -..., @...) al importar o re-exportar celdas."""
    text = str(raw if raw is not None else "").replace("\x00", "")
    stripped_l = text.lstrip(" ")
    if stripped_l and stripped_l[0] in _FORMULA_PREFIX_CHARS:
        return "'" + text
    return text


def sanitize_imported_text(raw: Any, *, max_len: int = 240, neutralize_formula: bool = True) -> str:
    """Limpia payloads XSS (<script>, on*=, tags HTML) y opcionalmente fórmulas CSV peligrosas."""
    text = str(raw if raw is not None else "").replace("\x00", "").strip()
    if not text:
        return ""
    text = _SCRIPT_STYLE_RE.sub("", text)
    text = _HTML_TAG_RE.sub("", text)
    text = _EVENT_HANDLER_RE.sub("", text)
    text = _JS_SCHEME_RE.sub("", text)
    text = text.replace("<", "").replace(">", "").strip()
    if neutralize_formula and text and text[0] in _FORMULA_PREFIX_CHARS:
        text = text.lstrip("=+-@\t\r ").strip()
    if len(text) > max_len:
        text = text[:max_len].strip()
    return text


def _normalize_match_key(title: str, kind: str) -> str:
    base = _NORM_KEY_RE.sub("", str(title or "").lower())
    return f"{kind}:{base}"


def _safe_float(raw: Any, default: float = 0.0, *, lo: float = 0.0, hi: float = 10.0) -> float:
    try:
        v = float(str(raw or "").strip().replace(",", "."))
    except Exception:
        return default
    return round(max(lo, min(hi, v)), 1)


def _safe_int(raw: Any, default: int = 0, *, lo: int = 0, hi: int = 100_000) -> int:
    try:
        v = int(float(str(raw or "").strip()))
    except Exception:
        return default
    return max(lo, min(hi, v))


def _sanitize_poster_url(raw: Any) -> str:
    s = str(raw or "").strip()
    if s.startswith("https://") and len(s) <= 512 and "<" not in s and ">" not in s:
        return s
    return ""


def _decompress_if_gzip(raw_bytes: bytes) -> bytes:
    if len(raw_bytes) > MAX_IMPORT_FILE_BYTES:
        raise SecurityViolationError("IMPORT_TOO_LARGE", "El archivo excede el tamaño máximo permitido (12 MB).")
    if len(raw_bytes) >= 2 and raw_bytes[0] == 0x1F and raw_bytes[1] == 0x8B:
        chunks: list[bytes] = []
        total = 0
        try:
            with gzip.GzipFile(fileobj=io.BytesIO(raw_bytes), mode="rb") as gz:
                while True:
                    chunk = gz.read(65536)
                    if not chunk:
                        break
                    total += len(chunk)
                    if total > MAX_XML_UNCOMPRESSED_BYTES:
                        raise SecurityViolationError("XML_BOMB_BLOCKED", "Archivo comprimido excede el límite seguro (posible bomba de descompresión).")
                    chunks.append(chunk)
        except SecurityViolationError:
            raise
        except Exception as exc:
            raise SecurityViolationError("INVALID_ARCHIVE", "No se pudo descomprimir el archivo .xml.gz.") from exc
        return b"".join(chunks)
    return raw_bytes


def _parse_mal_xml_hardened(xml_bytes: bytes) -> list[dict[str, Any]]:
    """Parser SAX/Expat endurecido para MyAnimeList XML: bloquea XXE y Billion Laughs al instante."""
    if len(xml_bytes) > MAX_XML_UNCOMPRESSED_BYTES:
        raise SecurityViolationError("XML_BOMB_BLOCKED", "El archivo XML supera el límite máximo permitido.")
    if _DTD_OR_ENTITY_RE.search(xml_bytes):
        raise SecurityViolationError(
            "XXE_BLOCKED",
            "XML rechazado por seguridad: se detectaron declaraciones DTD/ENTITY (protección XXE y Billion Laughs).",
        )

    parser = expat.ParserCreate("utf-8")

    def _reject_dtd(*_args: Any) -> None:
        raise SecurityViolationError("XXE_BLOCKED", "Declaración DTD bloqueada (protección XXE).")

    def _reject_entity(*_args: Any) -> None:
        raise SecurityViolationError("XXE_BLOCKED", "Declaración de entidad XML bloqueada (protección Billion Laughs/XXE).")

    def _reject_ext_ref(*_args: Any) -> int:
        raise SecurityViolationError("XXE_BLOCKED", "Referencia a entidad externa bloqueada (protección XXE).")

    parser.StartDoctypeDeclHandler = _reject_dtd
    parser.EntityDeclHandler = _reject_entity
    parser.UnparsedEntityDeclHandler = _reject_entity
    parser.ExternalEntityRefHandler = _reject_ext_ref

    records: list[dict[str, Any]] = []
    current_record: dict[str, str] | None = None
    current_record_type: str = ""
    current_tag: str = ""
    char_buf: list[str] = []

    def _start(name: str, _attrs: dict[str, str]) -> None:
        nonlocal current_record, current_record_type, current_tag, char_buf
        lname = name.lower()
        if lname in {"anime", "manga"} and current_record is None:
            current_record = {}
            current_record_type = lname
            current_tag = ""
            char_buf = []
        elif current_record is not None:
            current_tag = lname
            char_buf = []

    def _data(data: str) -> None:
        if current_record is not None and current_tag:
            char_buf.append(data)

    def _end(name: str) -> None:
        nonlocal current_record, current_record_type, current_tag, char_buf
        lname = name.lower()
        if current_record is not None and lname == current_tag:
            current_record[current_tag] = "".join(char_buf).strip()
            current_tag = ""
            char_buf = []
        elif current_record is not None and lname == current_record_type:
            current_record["_record_type"] = current_record_type
            records.append(current_record)
            current_record = None
            current_record_type = ""
            if len(records) > MAX_IMPORT_ITEMS:
                raise SecurityViolationError("IMPORT_LIMIT", f"El archivo supera el límite de {MAX_IMPORT_ITEMS} obras.")

    parser.StartElementHandler = _start
    parser.CharacterDataHandler = _data
    parser.EndElementHandler = _end

    try:
        parser.Parse(xml_bytes, True)
    except SecurityViolationError:
        raise
    except expat.ExpatError as exc:
        raise SecurityViolationError("INVALID_XML", f"XML inválido o malformado: {exc}") from exc

    return records


def _map_mal_status(raw: str) -> str:
    low = str(raw or "").strip().lower()
    if low in {"watching", "reading", "1"}:
        return "watching"
    if low in {"completed", "2"}:
        return "completed"
    return "pending"


def parse_mal_xml_bytes(raw_bytes: bytes) -> list[dict[str, Any]]:
    """Parsea exportaciones oficiales de MyAnimeList (.xml o .xml.gz) de forma segura contra XXE."""
    xml_bytes = _decompress_if_gzip(raw_bytes)
    raw_records = _parse_mal_xml_hardened(xml_bytes)
    out: list[dict[str, Any]] = []
    for rec in raw_records:
        is_manga = rec.get("_record_type") == "manga"
        title = sanitize_imported_text(rec.get("series_title") or rec.get("manga_title") or "", max_len=160)
        if not title:
            continue
        kind = "book" if is_manga else "anime"
        status = _map_mal_status(rec.get("my_status") or "")
        total = _safe_int(rec.get("series_episodes") if not is_manga else rec.get("manga_chapters"), 0)
        current_raw = _safe_int(rec.get("my_watched_episodes") if not is_manga else rec.get("my_read_chapters"), 0)
        current = _normalize_completed_progress(status, current_raw, total)
        rating = _safe_float(rec.get("my_score"), 0.0, lo=0.0, hi=10.0)
        out.append({
            "target_collection": "media_tracker",
            "title": title,
            "kind": kind,
            "status": status,
            "current": current,
            "total": total,
            "episode": current,
            "totalEpisodes": total,
            "rating": rating,
            "platform": default_legal_platform("mal", kind),
            "import_source": "mal",
            "poster_url": _sanitize_poster_url(rec.get("series_image") or rec.get("poster_url") or ""),
            "genre": sanitize_imported_text(rec.get("series_type") or ("Manga" if is_manga else "Anime"), max_len=60),
            "notes": sanitize_imported_text(rec.get("my_comments") or "", max_len=400),
            "source": "mal",
        })
    return out


def _map_anilist_status(raw: str) -> str:
    up = str(raw or "").strip().upper()
    if up in {"CURRENT", "REPEATING"}:
        return "watching"
    if up == "COMPLETED":
        return "completed"
    return "pending"


def _normalize_anilist_score(raw_score: Any) -> float:
    val = _safe_float(raw_score, 0.0, lo=0.0, hi=100.0)
    if val > 10.0:
        return round(val / 10.0, 1)
    return round(val, 1)


def parse_anilist_json_bytes(raw_bytes: bytes) -> list[dict[str, Any]]:
    """Parsea exportaciones JSON de AniList (listas de Anime y Manga, incluyendo coverImage y episodios)."""
    if len(raw_bytes) > MAX_IMPORT_FILE_BYTES:
        raise SecurityViolationError("IMPORT_TOO_LARGE", "El archivo JSON supera el límite máximo (12 MB).")
    data = parse_safe_json(raw_bytes, max_bytes=MAX_IMPORT_FILE_BYTES)

    entries: list[dict[str, Any]] = []
    if isinstance(data, list):
        entries = [e for e in data if isinstance(e, dict)]
    elif isinstance(data, dict):
        mlc = data.get("data", {}).get("MediaListCollection") if isinstance(data.get("data"), dict) else data.get("MediaListCollection")
        root = mlc if isinstance(mlc, dict) else data
        if isinstance(root.get("lists"), list):
            for lst in root["lists"]:
                if isinstance(lst, dict) and isinstance(lst.get("entries"), list):
                    entries.extend(e for e in lst["entries"] if isinstance(e, dict))
        elif isinstance(root.get("entries"), list):
            entries.extend(e for e in root["entries"] if isinstance(e, dict))
        elif isinstance(root.get("anime"), list) or isinstance(root.get("manga"), list):
            for k in ("anime", "manga"):
                if isinstance(root.get(k), list):
                    for e in root[k]:
                        if isinstance(e, dict):
                            e_copy = dict(e)
                            e_copy.setdefault("_media_type", k.upper())
                            entries.append(e_copy)

    out: list[dict[str, Any]] = []
    for ent in entries[:MAX_IMPORT_ITEMS]:
        media = ent.get("media") if isinstance(ent.get("media"), dict) else ent
        title_node = media.get("title")
        alt_titles: list[str] = []
        if isinstance(title_node, dict):
            raw_title = title_node.get("userPreferred") or title_node.get("romaji") or title_node.get("english") or title_node.get("native") or ""
            for tk in ("userPreferred", "romaji", "english", "native"):
                cv = sanitize_imported_text(title_node.get(tk) or "", max_len=160)
                if cv and cv not in alt_titles:
                    alt_titles.append(cv)
        else:
            raw_title = title_node or ent.get("name") or ""
        title = sanitize_imported_text(raw_title, max_len=160)
        if not title:
            continue
        mtype = str(media.get("type") or ent.get("_media_type") or "ANIME").upper()
        is_manga = mtype == "MANGA"
        kind = "book" if is_manga else "anime"
        status = _map_anilist_status(ent.get("status") or media.get("status") or "PLANNING")
        total = _safe_int(media.get("chapters") if is_manga else media.get("episodes"), 0)
        current_raw = _safe_int(ent.get("progress"), 0)
        current = _normalize_completed_progress(status, current_raw, total)
        rating = _normalize_anilist_score(ent.get("score"))
        genres_list = media.get("genres") if isinstance(media.get("genres"), list) else []
        genre = sanitize_imported_text(genres_list[0] if genres_list else ("Manga" if is_manga else "Anime"), max_len=60)
        cover_obj = media.get("coverImage") if isinstance(media.get("coverImage"), dict) else {}
        poster_url = _sanitize_poster_url(
            cover_obj.get("large")
            or cover_obj.get("medium")
            or ent.get("poster_url")
            or ent.get("cover_url")
            or media.get("poster_url")
            or ""
        )
        out.append({
            "target_collection": "media_tracker",
            "title": title,
            "alt_titles": alt_titles,
            "kind": kind,
            "status": status,
            "current": current,
            "total": total,
            "episode": current,
            "totalEpisodes": total,
            "rating": rating,
            "platform": default_legal_platform("anilist", kind),
            "import_source": "anilist",
            "poster_url": poster_url,
            "genre": genre,
            "notes": sanitize_imported_text(ent.get("notes") or "", max_len=400),
            "source": "anilist",
        })
    return out


def fetch_anilist_public_lists(username: str, *, timeout: float = 10.0) -> list[dict[str, Any]]:
    """Consulta pública a AniList GraphQL por nombre de usuario (solo a pedido desde backend Python, timeout 10s)."""
    clean_user = re.sub(r"[^a-zA-Z0-9_-]", "", str(username or "").strip())[:60]
    if not clean_user:
        raise SecurityViolationError("INVALID_USERNAME", "Ingresá un nombre de usuario público de AniList válido.")

    query = """
    query ($userName: String, $type: MediaType) {
      MediaListCollection(userName: $userName, type: $type) {
        lists {
          name
          entries {
            status
            score(format: POINT_10_DECIMAL)
            progress
            notes
            media {
              type
              episodes
              chapters
              genres
              coverImage { large medium }
              title { userPreferred romaji english }
            }
          }
        }
      }
    }
    """
    collected: list[dict[str, Any]] = []
    for media_type in ("ANIME", "MANGA"):
        req_body = json.dumps({"query": query, "variables": {"userName": clean_user, "type": media_type}}).encode("utf-8")
        req = urllib.request.Request(
            "https://graphql.anilist.co",
            data=req_body,
            method="POST",
            headers={
                "Content-Type": "application/json",
                "Accept": "application/json",
                "User-Agent": "Apex-Desktop/2.0",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=float(timeout)) as resp:
                raw = resp.read(MAX_IMPORT_FILE_BYTES)
        except urllib.error.HTTPError as exc:
            if exc.code == 404:
                raise SecurityViolationError("ANILIST_NOT_FOUND", f"No se encontró el usuario público '{clean_user}' en AniList.") from exc
            raise SecurityViolationError("ANILIST_HTTP_ERROR", f"AniList devolvió error HTTP {exc.code}.") from exc
        except Exception as exc:
            raise SecurityViolationError(
                "OFFLINE_OR_TIMEOUT",
                "No se pudo conectar con AniList (verificá tu conexión a internet o usá la importación offline por archivo).",
            ) from exc
        collected.extend(parse_anilist_json_bytes(raw))
    return collected


def _read_csv_rows(raw_bytes: bytes) -> list[dict[str, str]]:
    if len(raw_bytes) > MAX_IMPORT_FILE_BYTES:
        raise SecurityViolationError("IMPORT_TOO_LARGE", "El archivo CSV supera el tamaño máximo permitido (12 MB).")
    try:
        text = raw_bytes.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = raw_bytes.decode("latin-1", errors="replace")
    reader = csv.DictReader(io.StringIO(text))
    rows: list[dict[str, str]] = []
    for row in reader:
        if not isinstance(row, dict):
            continue
        cleaned_row = {str(k or "").strip().lower(): str(v or "").strip() for k, v in row.items() if k is not None}
        rows.append(cleaned_row)
        if len(rows) >= MAX_IMPORT_ITEMS:
            break
    return rows


def parse_letterboxd_csv_bytes(raw_bytes: bytes, *, filename_hint: str = "") -> list[dict[str, Any]]:
    """Parsea CSVs de Letterboxd (watched.csv, ratings.csv, watchlist.csv)."""
    rows = _read_csv_rows(raw_bytes)
    is_watchlist_file = "watchlist" in str(filename_hint or "").lower()
    out: list[dict[str, Any]] = []
    for row in rows:
        title = sanitize_imported_text(row.get("name") or row.get("title") or "", max_len=160)
        if not title:
            continue
        raw_rating = row.get("rating") or ""
        rating_5 = _safe_float(raw_rating, 0.0, lo=0.0, hi=5.0)
        rating_10 = round(rating_5 * 2.0, 1) if rating_5 > 0 else 0.0
        has_watched = bool(row.get("watched date") or row.get("rating") or (not is_watchlist_file and "letterboxd uri" in row and "watchlist" not in filename_hint.lower()))
        status = "pending" if is_watchlist_file else ("completed" if has_watched else "pending")
        year = sanitize_imported_text(row.get("year") or "", max_len=12)
        notes = sanitize_imported_text(row.get("review") or (f"Año {year}" if year else ""), max_len=400)
        cur = 1 if status == "completed" else 0
        out.append({
            "target_collection": "media_tracker",
            "title": title,
            "kind": "movie",
            "status": status,
            "current": cur,
            "total": 1,
            "episode": cur,
            "totalEpisodes": 1,
            "rating": rating_10,
            "platform": default_legal_platform("letterboxd", "movie"),
            "import_source": "letterboxd",
            "poster_url": _sanitize_poster_url(row.get("poster_url") or row.get("image") or ""),
            "genre": "Cine",
            "notes": notes,
            "source": "letterboxd",
        })
    return out


def parse_goodreads_csv_bytes(raw_bytes: bytes) -> list[dict[str, Any]]:
    """Parsea exportaciones CSV de Goodreads (libros leídos, leyendo y por leer)."""
    rows = _read_csv_rows(raw_bytes)
    out: list[dict[str, Any]] = []
    for row in rows:
        title = sanitize_imported_text(row.get("title") or "", max_len=160)
        if not title:
            continue
        shelf = str(row.get("exclusive shelf") or row.get("bookshelves") or "").strip().lower()
        if "currently-reading" in shelf:
            status = "watching"
        elif shelf == "read" or "read" == shelf.split(",")[0].strip():
            status = "completed"
        else:
            status = "pending"
        stars = _safe_float(row.get("my rating"), 0.0, lo=0.0, hi=5.0)
        rating_10 = round(stars * 2.0, 1) if stars > 0 else 0.0
        author = sanitize_imported_text(row.get("author") or "", max_len=100)
        pages = _safe_int(row.get("number of pages"), 0)
        cur = _normalize_completed_progress(status, pages if status == "completed" else 0, pages)
        review = sanitize_imported_text(row.get("my review") or "", max_len=320)
        notes = " · ".join(p for p in [f"Autor: {author}" if author else "", review] if p)
        out.append({
            "target_collection": "media_tracker",
            "title": title,
            "kind": "book",
            "status": status,
            "current": cur,
            "total": pages,
            "episode": cur,
            "totalEpisodes": pages,
            "rating": rating_10,
            "platform": default_legal_platform("goodreads", "book"),
            "import_source": "goodreads",
            "poster_url": _sanitize_poster_url(row.get("poster_url") or row.get("image") or ""),
            "genre": "Libro",
            "notes": notes[:400],
            "source": "goodreads",
        })
    return out


def parse_bgg_csv_bytes(raw_bytes: bytes) -> list[dict[str, Any]]:
    """Parsea exportaciones CSV de BoardGameGeek directamente para la sección Juegos de mesa."""
    rows = _read_csv_rows(raw_bytes)
    out: list[dict[str, Any]] = []
    for row in rows:
        name = sanitize_imported_text(row.get("objectname") or row.get("name") or row.get("title") or "", max_len=120)
        if not name:
            continue
        plays = _safe_int(row.get("numplays") or row.get("plays"), 0)
        rating = _safe_float(row.get("rating") or row.get("my rating"), 0.0, lo=0.0, hi=10.0)
        own = str(row.get("own") or "1").strip().lower() in {"1", "true", "yes"}
        wishlist = str(row.get("wishlist") or "0").strip().lower() in {"1", "true", "yes"}
        if wishlist and not own:
            bg_status = "wishlist"
        elif plays > 0:
            bg_status = "active"
        elif own:
            bg_status = "unplayed"
        else:
            bg_status = "in_collection"
        min_p = _safe_int(row.get("minplayers") or row.get("min players"), 2, lo=1, hi=20)
        max_p = max(min_p, _safe_int(row.get("maxplayers") or row.get("max players"), 4, lo=1, hi=50))
        dur = _safe_int(row.get("playingtime") or row.get("playing time"), 45, lo=5, hi=600)
        weight = _safe_float(row.get("avgweight"), 2.5, lo=0.0, hi=5.0)
        if weight < 1.8:
            comp = "Ligero"
        elif weight < 2.4:
            comp = "Medio-Ligero"
        elif weight < 3.2:
            comp = "Medio"
        elif weight < 3.9:
            comp = "Medio-Pesado"
        else:
            comp = "Pesado"
        notes = sanitize_imported_text(row.get("comment") or row.get("notes") or "", max_len=400)
        out.append({
            "target_collection": "board_games",
            "title": name,
            "name": name,
            "kind": "boardgame",
            "status": bg_status,
            "plays_count": plays,
            "current": plays,
            "total": plays,
            "rating": rating,
            "min_players": min_p,
            "max_players": max_p,
            "duration_min": dur,
            "complexity": comp,
            "platform": default_legal_platform("bgg", "boardgame"),
            "import_source": "bgg",
            "genre": "Juego de mesa",
            "notes": notes,
            "source": "bgg",
        })
    return out


def parse_media_import_file(source: str, raw_bytes: bytes, *, filename_hint: str = "") -> list[dict[str, Any]]:
    """Despacha al importador correcto según fuente declarada o extensión del archivo."""
    src = str(source or "auto").strip().lower()
    fname_low = str(filename_hint or "").lower()
    if src == "auto":
        if fname_low.endswith((".xml", ".xml.gz", ".gz")):
            src = "mal"
        elif fname_low.endswith(".json"):
            src = "anilist"
        elif "goodreads" in fname_low:
            src = "goodreads"
        elif "bgg" in fname_low or "boardgame" in fname_low or "collection" in fname_low:
            src = "bgg"
        else:
            src = "letterboxd"

    if src == "mal":
        return parse_mal_xml_bytes(raw_bytes)
    if src == "anilist":
        return parse_anilist_json_bytes(raw_bytes)
    if src == "letterboxd":
        return parse_letterboxd_csv_bytes(raw_bytes, filename_hint=filename_hint)
    if src == "goodreads":
        return parse_goodreads_csv_bytes(raw_bytes)
    if src == "bgg":
        return parse_bgg_csv_bytes(raw_bytes)
    raise SecurityViolationError("UNSUPPORTED_SOURCE", f"Fuente de importación no soportada: {source}")


def build_import_preview(state: dict[str, Any], parsed_items: list[dict[str, Any]], *, source: str = "") -> dict[str, Any]:
    """Compara las obras parseadas contra el catálogo actual y genera la vista previa de duplicados y plataforma default."""
    ensure_unified_state_defaults(state)
    mt_items = (state.get("media_tracker") or {}).get("items") or []
    bg_items = (state.get("board_games") or {}).get("items") or []

    existing_media_keys: dict[str, dict[str, Any]] = {}
    for it in mt_items:
        if isinstance(it, dict) and it.get("title"):
            k = _normalize_match_key(str(it["title"]), str(it.get("kind") or "anime"))
            existing_media_keys[k] = it

    existing_bg_keys: dict[str, dict[str, Any]] = {}
    for bg in bg_items:
        if isinstance(bg, dict) and bg.get("name"):
            k = _normalize_match_key(str(bg["name"]), "boardgame")
            existing_bg_keys[k] = bg

    new_items: list[dict[str, Any]] = []
    duplicate_items: list[dict[str, Any]] = []
    seen_batch: set[str] = set()

    for item in parsed_items:
        target = item.get("target_collection") or "media_tracker"
        key = _normalize_match_key(str(item.get("title") or item.get("name") or ""), str(item.get("kind") or "anime"))
        if key in seen_batch:
            continue
        seen_batch.add(key)
        is_dup = key in existing_bg_keys if target == "board_games" else key in existing_media_keys
        enriched = {**item, "is_duplicate": is_dup}
        if is_dup:
            duplicate_items.append(enriched)
        else:
            new_items.append(enriched)

    first_kind = str((new_items or duplicate_items or [{}])[0].get("kind") or "anime")
    return {
        "source": source,
        "default_platform": default_legal_platform(source, first_kind),
        "total_parsed": len(new_items) + len(duplicate_items),
        "new_count": len(new_items),
        "duplicate_count": len(duplicate_items),
        "posters_available": sum(1 for x in (new_items + duplicate_items) if x.get("poster_url")),
        "summary": f"{len(new_items)} obras nuevas · {len(duplicate_items)} ya existen en tu catálogo",
        "items": new_items + duplicate_items,
        "preview_sample": (new_items + duplicate_items)[:40],
    }


def _resolve_legal_platform(raw_plat: str, import_src: str, kind: str, override: str = "") -> str:
    ov = sanitize_imported_text(override, max_len=60)
    if ov and ov.lower() != "auto":
        return ov
    clean = sanitize_imported_text(raw_plat, max_len=60)
    if not clean or clean.lower() in _SOURCE_PLATFORM_NAMES:
        return default_legal_platform(import_src or clean, kind)
    return clean


def apply_media_import(
    state: dict[str, Any],
    items: list[dict[str, Any]],
    *,
    duplicate_mode: str = "skip",
    platform_override: str = "",
    posters_dir: Path | None = None,
    download_posters: bool = False,
    progress_cb: Callable[[int, int, str], None] | None = None,
) -> dict[str, Any]:
    """Aplica la importación al estado de Entretenimiento respetando plataforma legal, episodios completos y caché local de portadas."""
    ensure_unified_state_defaults(state)
    mode = "update_progress" if str(duplicate_mode or "skip").strip().lower() == "update_progress" else "skip"
    now_ts = now_local_iso()

    mt = state.setdefault(
        "media_tracker",
        {"initialized": True, "items": [], "platforms": [], "genres": [], "custom_kinds": {}, "roulette_lists": [], "roulette_history": []},
    )
    mt_items: list[dict[str, Any]] = mt.setdefault("items", [])
    bg_items: list[dict[str, Any]] = state.setdefault("board_games", {"items": [], "matches": []}).setdefault("items", [])

    media_by_key = {
        _normalize_match_key(str(it.get("title") or ""), str(it.get("kind") or "anime")): it
        for it in mt_items
        if isinstance(it, dict) and it.get("title")
    }
    bg_by_key = {
        _normalize_match_key(str(bg.get("name") or ""), "boardgame"): bg
        for bg in bg_items
        if isinstance(bg, dict) and bg.get("name")
    }

    added_media = 0
    added_bg = 0
    updated_count = 0
    skipped_count = 0
    poster_targets: list[dict[str, Any]] = []

    for raw in (items or [])[:MAX_IMPORT_ITEMS]:
        if not isinstance(raw, dict):
            continue
        target = str(raw.get("target_collection") or ("board_games" if raw.get("kind") == "boardgame" else "media_tracker"))
        title = sanitize_imported_text(raw.get("title") or raw.get("name") or "", max_len=160)
        if not title:
            continue

        if target == "board_games":
            key = _normalize_match_key(title, "boardgame")
            existing = bg_by_key.get(key)
            if existing is not None:
                if mode == "update_progress":
                    existing["plays_count"] = max(int(existing.get("plays_count") or 0), _safe_int(raw.get("plays_count") or raw.get("current"), 0))
                    if _safe_float(raw.get("rating"), 0.0) > 0:
                        existing["rating"] = _safe_float(raw.get("rating"), 0.0)
                    existing["updated_at"] = now_ts
                    updated_count += 1
                else:
                    skipped_count += 1
                continue
            bg_entry = {
                "id": f"bg-{new_uuid()[:10]}",
                "name": title[:120],
                "status": str(raw.get("status") or "in_collection") if raw.get("status") in {"in_collection", "unplayed", "active", "wishlist", "lent"} else "in_collection",
                "min_players": _safe_int(raw.get("min_players"), 2, lo=1, hi=20),
                "max_players": _safe_int(raw.get("max_players"), 4, lo=1, hi=50),
                "duration_min": _safe_int(raw.get("duration_min"), 45, lo=5, hi=600),
                "complexity": str(raw.get("complexity") or "Medio") if raw.get("complexity") in {"Ligero", "Medio-Ligero", "Medio", "Medio-Pesado", "Pesado"} else "Medio",
                "mechanic": "",
                "expansions": "",
                "box_image": "",
                "rating": _safe_float(raw.get("rating"), 0.0, lo=0.0, hi=10.0),
                "house_rules": sanitize_imported_text(raw.get("notes") or "", max_len=400),
                "lent_to_contact_id": None,
                "lent_to": None,
                "lent_at": None,
                "linked_stock_id": None,
                "paid_price": 0.0,
                "plays_count": _safe_int(raw.get("plays_count") or raw.get("current"), 0),
                "created_at": now_ts,
                "updated_at": now_ts,
            }
            bg_items.append(bg_entry)
            bg_by_key[key] = bg_entry
            added_bg += 1
        else:
            kind = str(raw.get("kind") or "anime").strip().lower()
            if kind not in {"movie", "series", "anime", "book", "game"}:
                kind = "anime"
            imp_src = sanitize_imported_text(raw.get("import_source") or raw.get("source") or "", max_len=40).lower()
            raw_status = str(raw.get("status") or "pending").strip().lower()
            if raw_status == "planned":
                raw_status = "pending"
            norm_status = raw_status if raw_status in {"watching", "completed", "pending"} else "pending"

            total_eps = _safe_int(raw.get("totalEpisodes") if raw.get("totalEpisodes") is not None else raw.get("total"), 0)
            cur_eps_raw = _safe_int(raw.get("episode") if raw.get("episode") is not None else raw.get("current"), 0)
            cur_eps = _normalize_completed_progress(norm_status, cur_eps_raw, total_eps)
            poster_url = _sanitize_poster_url(raw.get("poster_url") or raw.get("posterUrl") or "")
            legal_plat = _resolve_legal_platform(str(raw.get("platform") or ""), imp_src, kind, platform_override)

            key = _normalize_match_key(title, kind)
            existing = media_by_key.get(key)
            if existing is not None:
                if mode == "update_progress":
                    eff_total = max(_safe_int(existing.get("totalEpisodes") or existing.get("total"), 0), total_eps)
                    eff_status = norm_status if norm_status in {"watching", "completed", "pending"} else str(existing.get("status") or "pending")
                    eff_cur = max(_safe_int(existing.get("episode") or existing.get("current"), 0), cur_eps)
                    eff_cur = _normalize_completed_progress(eff_status, eff_cur, eff_total)
                    existing["total"] = eff_total
                    existing["totalEpisodes"] = eff_total
                    existing["current"] = eff_cur
                    existing["episode"] = eff_cur
                    existing["status"] = eff_status
                    if _safe_float(raw.get("rating"), 0.0) > 0:
                        existing["rating"] = _safe_float(raw.get("rating"), 0.0)
                    if str(existing.get("platform") or "").strip().lower() in _SOURCE_PLATFORM_NAMES or not existing.get("platform"):
                        existing["platform"] = legal_plat
                    if imp_src and not existing.get("import_source"):
                        existing["import_source"] = imp_src
                    if poster_url and not existing.get("poster_file"):
                        existing["poster_url"] = poster_url
                        poster_targets.append(existing)
                    existing["updatedAt"] = now_ts
                    updated_count += 1
                else:
                    skipped_count += 1
                continue

            ent_entry: dict[str, Any] = {
                "id": f"ent-{new_uuid()[:10]}",
                "title": title,
                "kind": kind,
                "status": norm_status,
                "rating": _safe_float(raw.get("rating"), 0.0, lo=0.0, hi=10.0),
                "current": cur_eps,
                "total": total_eps,
                "episode": cur_eps,
                "totalEpisodes": total_eps,
                "platform": legal_plat,
                "import_source": imp_src or "manual",
                "genre": sanitize_imported_text(raw.get("genre") or "", max_len=60),
                "notes": sanitize_imported_text(raw.get("notes") or "", max_len=400),
                "favorite": False,
                "poster_file": "",
                "createdAt": now_ts,
                "updatedAt": now_ts,
            }
            if poster_url:
                ent_entry["poster_url"] = poster_url
                poster_targets.append(ent_entry)
            mt_items.append(ent_entry)
            media_by_key[key] = ent_entry
            added_media += 1

    poster_stats = {"downloaded": 0, "failed": 0, "total_jobs": 0}
    if download_posters and posters_dir is not None and poster_targets:
        poster_stats = download_and_cache_posters(poster_targets, posters_dir, max_workers=6, progress_cb=progress_cb)

    mt["initialized"] = True
    return {
        "added_media": added_media,
        "added_boardgames": added_bg,
        "added_total": added_media + added_bg,
        "updated_count": updated_count,
        "skipped_count": skipped_count,
        "posters_downloaded": poster_stats["downloaded"],
        "posters_failed": poster_stats["failed"],
    }


def repair_existing_media_local(
    state: dict[str, Any],
    *,
    posters_dir: Path | None = None,
) -> dict[str, Any]:
    """Reparación instantánea 100% offline: plataforma legal + episodios completos + migración de base64 a posters/."""
    ensure_unified_state_defaults(state)
    mt = state.setdefault("media_tracker", {})
    mt_items = mt.get("items") if isinstance(mt.get("items"), list) else []

    platforms_fixed = 0
    episodes_fixed = 0
    posters_migrated = 0
    now_ts = now_local_iso()

    for it in mt_items:
        if not isinstance(it, dict):
            continue
        changed_here = False
        kind = str(it.get("kind") or "anime").strip().lower()
        plat_raw = str(it.get("platform") or "").strip()
        if plat_raw.lower() in _SOURCE_PLATFORM_NAMES:
            it.setdefault("import_source", plat_raw.lower())
            it["platform"] = default_legal_platform(plat_raw, kind)
            platforms_fixed += 1
            changed_here = True

        st = str(it.get("status") or "").strip().lower()
        if st == "planned":
            it["status"] = "pending"
            st = "pending"
            changed_here = True

        total = max(_safe_int(it.get("totalEpisodes"), 0), _safe_int(it.get("total"), 0))
        cur = max(_safe_int(it.get("episode"), 0), _safe_int(it.get("current"), 0))
        norm_cur = _normalize_completed_progress(st, cur, total)
        if total > 0 and (norm_cur != cur or _safe_int(it.get("episode"), -1) != norm_cur or _safe_int(it.get("totalEpisodes"), -1) != total):
            it["total"] = total
            it["totalEpisodes"] = total
            it["current"] = norm_cur
            it["episode"] = norm_cur
            episodes_fixed += 1
            changed_here = True

        # Migrar posterDataUrl inline base64 a archivo local comprimido
        if posters_dir is not None:
            data_url = str(it.get("posterDataUrl") or "").strip()
            if data_url.startswith("data:image/") and ";base64," in data_url and len(data_url) < 4_500_000:
                try:
                    b64_part = data_url.split(";base64,", 1)[1]
                    raw_bytes = base64.b64decode(b64_part)
                    safe_id = re.sub(r"[^a-zA-Z0-9_-]", "_", str(it.get("id") or new_uuid()[:10]))[:64]
                    dest = posters_dir / f"{safe_id}.jpg"
                    if save_poster_bytes_compressed(raw_bytes, dest):
                        it["poster_file"] = dest.name
                        it.pop("posterDataUrl", None)
                        posters_migrated += 1
                        changed_here = True
                except Exception:
                    pass

        if changed_here:
            it["updatedAt"] = now_ts

    state["updated_at"] = now_ts
    return {
        "platforms_fixed": platforms_fixed,
        "episodes_fixed": episodes_fixed,
        "posters_migrated": posters_migrated,
        "total_checked": len(mt_items),
    }


def repair_existing_media_anilist(
    state: dict[str, Any],
    username: str,
    posters_dir: Path,
    *,
    max_workers: int = 6,
    timeout: float = 10.0,
    progress_cb: Callable[[int, int, str], None] | None = None,
) -> dict[str, Any]:
    """Re-sincroniza contra AniList SIN crear duplicados para completar episodios y descargar portadas faltantes."""
    local_res = repair_existing_media_local(state, posters_dir=posters_dir)
    fetched = fetch_anilist_public_lists(username, timeout=timeout)

    mt_items = (state.get("media_tracker") or {}).get("items") or []
    by_key: dict[str, dict[str, Any]] = {}
    by_title_norm: dict[str, list[dict[str, Any]]] = {}
    for it in mt_items:
        if not isinstance(it, dict) or not it.get("title"):
            continue
        t_str = str(it["title"])
        k_str = str(it.get("kind") or "anime")
        by_key[_normalize_match_key(t_str, k_str)] = it
        t_norm = _NORM_KEY_RE.sub("", t_str.lower())
        if t_norm:
            by_title_norm.setdefault(t_norm, []).append(it)

    matched_count = 0
    episodes_enriched = 0
    poster_targets: list[dict[str, Any]] = []
    seen_target_ids: set[str] = set()
    now_ts = now_local_iso()

    for remote in fetched:
        cand_titles = [str(remote.get("title") or ""), *[str(a) for a in (remote.get("alt_titles") or [])]]
        existing = None
        for ct in cand_titles:
            if not ct:
                continue
            existing = by_key.get(_normalize_match_key(ct, str(remote.get("kind") or "anime")))
            if existing is not None:
                break
        if existing is None:
            for ct in cand_titles:
                t_norm = _NORM_KEY_RE.sub("", ct.lower())
                cands = by_title_norm.get(t_norm) or []
                if cands:
                    existing = cands[0]
                    break
        if existing is None:
            continue
        matched_count += 1
        r_total = _safe_int(remote.get("total"), 0)
        r_cur = _safe_int(remote.get("current"), 0)
        cur_total = max(_safe_int(existing.get("totalEpisodes") or existing.get("total"), 0), r_total)
        cur_ep = max(_safe_int(existing.get("episode") or existing.get("current"), 0), r_cur)
        st = str(existing.get("status") or remote.get("status") or "pending").lower()
        norm_ep = _normalize_completed_progress(st, cur_ep, cur_total)
        if cur_total > 0 and (norm_ep != _safe_int(existing.get("episode"), 0) or cur_total != _safe_int(existing.get("totalEpisodes"), 0)):
            existing["total"] = cur_total
            existing["totalEpisodes"] = cur_total
            existing["current"] = norm_ep
            existing["episode"] = norm_ep
            episodes_enriched += 1
        if str(existing.get("platform") or "").strip().lower() in _SOURCE_PLATFORM_NAMES or not existing.get("platform"):
            existing["platform"] = default_legal_platform("anilist", str(existing.get("kind") or "anime"))
        if remote.get("poster_url"):
            existing["poster_url"] = remote["poster_url"]
            poster_file = str(existing.get("poster_file") or "").strip()
            if not poster_file or not (posters_dir / poster_file).is_file():
                eid = str(existing.get("id") or "")
                if eid not in seen_target_ids:
                    seen_target_ids.add(eid)
                    poster_targets.append(existing)
        existing["updatedAt"] = now_ts

    # También intentar descargar cualquier obra existente que tenga poster_url pendiente sin archivo local
    for it in mt_items:
        if not isinstance(it, dict):
            continue
        eid = str(it.get("id") or "")
        pf = str(it.get("poster_file") or "").strip()
        pu = str(it.get("poster_url") or it.get("posterUrl") or "").strip()
        if eid and eid not in seen_target_ids and pu.startswith("https://") and (not pf or not (posters_dir / pf).is_file()):
            seen_target_ids.add(eid)
            poster_targets.append(it)

    poster_stats = download_and_cache_posters(
        poster_targets,
        posters_dir,
        max_workers=max_workers,
        progress_cb=progress_cb,
    )
    state["updated_at"] = now_ts
    return {
        **local_res,
        "matched_count": matched_count,
        "episodes_enriched": episodes_enriched,
        "posters_downloaded": poster_stats["downloaded"],
        "posters_failed": poster_stats["failed"],
    }
