"""Importador 100% offline de resúmenes bancarios y billeteras (CSV / XLSX / PDF).

Características:
- Lectura local sin red de CSV (autodetección de delimitador y codificación), XLSX (`openpyxl`)
  y tablas simples de PDF (extractor puro Python FlateDecode/Tj/TJ + soporte opcional pdfplumber/pypdf).
- Mapeador de columnas reutilizable (Fecha, Descripción, Monto único o Débito/Crédito) compatible
  con plantillas guardadas por banco/billetera.
- Motor de reglas de categorización automáticas editables (`contains`, `startswith`, `regex`).
- Detección automática de duplicados contra movimientos ya cargados por fecha y monto.
"""

from __future__ import annotations

import csv
import datetime as _dt
import io
import math
import re
import unicodedata
import zlib
from pathlib import Path
from typing import Any

from core.schemas import TX_CATEGORIES_ENUM
from core.security import SecurityViolationError

MAX_STATEMENT_BYTES: int = 25 * 1024 * 1024  # 25 MB
MAX_IMPORT_ROWS: int = 2500

_VALID_TX_CATS: frozenset[str] = frozenset(TX_CATEGORIES_ENUM)

_SPANISH_MONTHS: dict[str, int] = {
    "ene": 1,
    "enero": 1,
    "feb": 2,
    "febrero": 2,
    "mar": 3,
    "marzo": 3,
    "abr": 4,
    "abril": 4,
    "may": 5,
    "mayo": 5,
    "jun": 6,
    "junio": 6,
    "jul": 7,
    "julio": 7,
    "ago": 8,
    "agosto": 8,
    "sep": 9,
    "sept": 9,
    "septiembre": 9,
    "set": 9,
    "oct": 10,
    "octubre": 10,
    "nov": 11,
    "noviembre": 11,
    "dic": 12,
    "diciembre": 12,
}

_DATE_ISO_RE = re.compile(r"^(\d{4})[/-](\d{1,2})[/-](\d{1,2})")
_DATE_DMY_RE = re.compile(r"^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})")
_DATE_DM_RE = re.compile(r"^(\d{1,2})[/-](\d{1,2})$")
_DATE_TEXT_RE = re.compile(r"^(\d{1,2})\s*(?:de\s+)?([a-zA-Z]{3,12})[.,]?\s*(?:de\s+)?(\d{2,4})?", re.IGNORECASE)

_PDF_DATE_TOKEN_RE = re.compile(r"\b(\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?|\d{4}-\d{2}-\d{2})\b")
_PDF_MONEY_TOKEN_RE = re.compile(r"(?<!\d)[+-]?\s*\$?\s*\(?\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{2})\)?(?!\d)")

# Sugerencias heurísticas de respaldo cuando ninguna regla del usuario matchea
_BUILTIN_CATEGORY_HINTS: tuple[tuple[tuple[str, ...], str, str | None], ...] = (
    (("sueldo", "haberes", "salario", "acreditacion de haberes", "nomina"), "salary", "income"),
    (("freelance", "honorarios", "uber driver", "rappi", "pedidosya reparto"), "variable_work", "income"),
    (("reintegro", "cashback", "devolucion", "aguinaldo"), "extraordinary_inc", "income"),
    (("plazo fijo", "cedear", "fci", "rendimiento", "inversion", "binance", "balanz", "iol", "bull market"), "investment", None),
    (("netflix", "spotify", "disney", "hbo", "max", "prime video", "youtube", "steam", "playstation", "xbox", "cine", "teatro", "recital"), "leisure", "expense"),
    (("facultad", "universidad", "curso", "udemy", "coursera", "platzi", "libreria", "libros", "cuota colegio"), "study", "expense"),
    (("ypf", "shell", "axion", "puma energy", "sube", "peaje", "uber", "cabify", "didi", "supermercado", "carrefour", "coto", "dia%", "jumbo", "disco", "vea", "changomas", "farmacia", "farmacity", "edesur", "edenor", "metrogas", "aysa", "personal", "movistar", "claro", "fibertel", "flow", "alquiler", "expensas", "obra social", "osde", "swiss medical"), "survival", "expense"),
)


def _strip_accents(text: str) -> str:
    nfkd = unicodedata.normalize("NFKD", str(text or ""))
    return "".join(ch for ch in nfkd if not unicodedata.combining(ch)).lower().strip()


def parse_date_to_iso(raw: Any, *, default_year: int | None = None) -> str | None:
    """Convierte distintos formatos de fecha bancaria/Excel a `YYYY-MM-DD`."""
    if raw is None:
        return None
    if isinstance(raw, _dt.datetime):
        return raw.date().isoformat()
    if isinstance(raw, _dt.date):
        return raw.isoformat()

    text = str(raw).strip()
    if not text:
        return None
    # Quitar hora si viene "2026-03-14 10:22:00" o "14/03/2026 10:22"
    first_part = text.split("T", 1)[0].strip()

    m_iso = _DATE_ISO_RE.match(first_part)
    if m_iso:
        y, mo, d = int(m_iso.group(1)), int(m_iso.group(2)), int(m_iso.group(3))
        try:
            return _dt.date(y, mo, d).isoformat()
        except ValueError:
            return None

    m_dmy = _DATE_DMY_RE.match(first_part)
    if m_dmy:
        d, mo, y = int(m_dmy.group(1)), int(m_dmy.group(2)), int(m_dmy.group(3))
        if y < 100:
            y += 2000 if y < 70 else 1900
        # Si el mes > 12 y día <= 12, asumir formato MM/DD/YYYY
        if mo > 12 and d <= 12:
            d, mo = mo, d
        try:
            return _dt.date(y, mo, d).isoformat()
        except ValueError:
            return None

    m_dm = _DATE_DM_RE.match(first_part.split(" ", 1)[0])
    if m_dm:
        d, mo = int(m_dm.group(1)), int(m_dm.group(2))
        y = default_year or _dt.date.today().year
        try:
            return _dt.date(y, mo, d).isoformat()
        except ValueError:
            return None

    m_txt = _DATE_TEXT_RE.match(_strip_accents(first_part))
    if m_txt:
        d = int(m_txt.group(1))
        mo = _SPANISH_MONTHS.get(m_txt.group(2).lower())
        y_raw = m_txt.group(3)
        if mo:
            y = int(y_raw) if y_raw else (default_year or _dt.date.today().year)
            if y < 100:
                y += 2000
            try:
                return _dt.date(y, mo, d).isoformat()
            except ValueError:
                return None

    return None


def parse_amount_to_cents(raw: Any) -> int | None:
    """Parsea un importe monetario (ARS/EU/US/paréntesis) a centavos enteros con signo.

    Ejemplos:
      "-1.234,56" -> -123456
      "$ 12.500,00" -> 1250000
      "(450.25)" -> -45025
      1500.5 -> 150050
    """
    if raw is None or isinstance(raw, bool):
        return None
    if isinstance(raw, (int, float)):
        if not math.isfinite(float(raw)):
            return None
        return int(round(float(raw) * 100))

    s = str(raw).strip()
    if not s:
        return None

    neg = False
    if s.startswith("(") and s.endswith(")"):
        neg = True
        s = s[1:-1].strip()
    # Quitar moneda y espacios
    s = re.sub(r"(?i)\b(?:ars|usd|u\$s|us\$|\$)\b", "", s)
    s = s.replace("$", "").replace("\u00a0", "").replace(" ", "").strip()
    if not s or s in {"-", "--", "—", "n/a", "null"}:
        return None

    if s.startswith("-"):
        neg = True
        s = s[1:]
    elif s.startswith("+"):
        s = s[1:]
    elif s.endswith("-"):
        neg = True
        s = s[:-1]

    # Filtrar solo dígitos, punto y coma
    s = re.sub(r"[^0-9.,]", "", s)
    if not s or not any(ch.isdigit() for ch in s):
        return None

    if "," in s and "." in s:
        if s.rfind(",") > s.rfind("."):
            # Formato 1.234,56
            normalized = s.replace(".", "").replace(",", ".")
        else:
            # Formato 1,234.56
            normalized = s.replace(",", "")
    elif "," in s:
        parts = s.split(",")
        if len(parts) == 2 and len(parts[1]) <= 2:
            normalized = s.replace(",", ".")
        else:
            normalized = s.replace(",", "")
    elif "." in s:
        parts = s.split(".")
        if len(parts) == 2 and len(parts[1]) <= 2:
            normalized = s
        elif len(parts) > 2 and len(parts[-1]) <= 2:
            normalized = "".join(parts[:-1]) + "." + parts[-1]
        else:
            normalized = s.replace(".", "")
    else:
        normalized = s

    try:
        val = float(normalized)
    except ValueError:
        return None
    if not math.isfinite(val):
        return None
    cents = int(round(abs(val) * 100))
    return -cents if neg else cents


def _decode_text_bytes(raw: bytes) -> str:
    for enc in ("utf-8-sig", "utf-8", "cp1252", "latin-1"):
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            continue
    return raw.decode("latin-1", errors="replace")


def _parse_csv_bytes(raw: bytes, delimiter: str | None = None) -> tuple[list[str], list[list[str]], str]:
    text = _decode_text_bytes(raw)
    lines = [ln for ln in text.splitlines() if ln.strip()]
    if not lines:
        return ([], [], delimiter or ",")

    chosen_delim = delimiter if delimiter in {",", ";", "\t", "|"} else ""
    if not chosen_delim:
        sample = "\n".join(lines[:25])
        counts = {d: sample.count(d) for d in (";", ",", "\t", "|")}
        best_d, best_c = max(counts.items(), key=lambda kv: kv[1])
        chosen_delim = best_d if best_c > 0 else ","

    reader = csv.reader(io.StringIO(text), delimiter=chosen_delim)
    all_rows: list[list[str]] = []
    for row in reader:
        cleaned = [str(cell).strip() for cell in row]
        if any(cleaned):
            all_rows.append(cleaned)
        if len(all_rows) >= MAX_IMPORT_ROWS + 50:
            break

    if not all_rows:
        return ([], [], chosen_delim)

    # Buscar la primera fila que parezca encabezado real (>=2 celdas no vacías y palabras de cabecera o mayor ancho)
    header_idx = _find_header_row_index(all_rows)
    headers = _normalize_headers(all_rows[header_idx])
    data_rows = all_rows[header_idx + 1 :]
    return (headers, data_rows, chosen_delim)


def _parse_xlsx_bytes(raw: bytes) -> tuple[list[str], list[list[Any]], str]:
    try:
        import openpyxl  # type: ignore[import-untyped]
    except ImportError as exc:
        raise SecurityViolationError(
            "MISSING_XLSX_SUPPORT",
            "Soporte XLSX (openpyxl) no disponible en esta instalación.",
        ) from exc

    wb = openpyxl.load_workbook(io.BytesIO(raw), read_only=True, data_only=True)
    try:
        all_rows: list[list[Any]] = []
        for sheet in wb.worksheets:
            sheet_rows: list[list[Any]] = []
            for row in sheet.iter_rows(values_only=True):
                vals = ["" if v is None else v for v in row]
                if any(str(v).strip() for v in vals):
                    sheet_rows.append(vals)
                if len(sheet_rows) >= MAX_IMPORT_ROWS + 50:
                    break
            if sheet_rows:
                all_rows = sheet_rows
                break
    finally:
        wb.close()

    if not all_rows:
        return ([], [], "")

    str_rows = [[str(c).strip() if not isinstance(c, (_dt.date, _dt.datetime)) else c.isoformat()[:10] for c in r] for r in all_rows]
    header_idx = _find_header_row_index(str_rows)
    headers = _normalize_headers(str_rows[header_idx])
    data_rows = all_rows[header_idx + 1 :]
    return (headers, data_rows, "")


def _decode_pdf_literal(token: bytes) -> str:
    out = bytearray()
    i = 0
    n = len(token)
    while i < n:
        ch = token[i]
        if ch == 92 and i + 1 < n:  # backslash
            nxt = token[i + 1]
            esc_map = {ord("n"): 10, ord("r"): 13, ord("t"): 9, ord("b"): 8, ord("f"): 12, ord("("): 40, ord(")"): 41, ord("\\"): 92}
            if nxt in esc_map:
                out.append(esc_map[nxt])
                i += 2
                continue
            # Octal \ddd
            if 48 <= nxt <= 55:
                oct_digits = token[i + 1 : i + 4]
                m_oct = re.match(rb"^[0-7]{1,3}", oct_digits)
                if m_oct:
                    out.append(int(m_oct.group(0), 8) & 0xFF)
                    i += 1 + len(m_oct.group(0))
                    continue
            out.append(nxt)
            i += 2
        else:
            out.append(ch)
            i += 1
    try:
        return out.decode("utf-8")
    except UnicodeDecodeError:
        return out.decode("cp1252", errors="replace")


def _decode_pdf_hex(hex_bytes: bytes) -> str:
    cleaned = re.sub(rb"[^0-9A-Fa-f]", b"", hex_bytes)
    if len(cleaned) % 2 == 1:
        cleaned += b"0"
    try:
        raw = bytes.fromhex(cleaned.decode("ascii"))
    except ValueError:
        return ""
    if raw.startswith(b"\xfe\xff"):
        return raw[2:].decode("utf-16-be", errors="replace")
    if len(raw) >= 2 and raw[0] == 0 and all(raw[k] == 0 for k in range(0, min(len(raw), 8), 2)):
        return raw.decode("utf-16-be", errors="replace")
    try:
        return raw.decode("utf-8")
    except UnicodeDecodeError:
        return raw.decode("cp1252", errors="replace")


def _extract_pdf_text_lines_pure_python(raw: bytes) -> list[str]:
    """Extractor 100% offline en Python puro para PDFs de resúmenes bancarios simples."""
    if not raw.startswith(b"%PDF-"):
        raise SecurityViolationError("INVALID_PDF", "El archivo no tiene una cabecera PDF válida (%PDF-).")

    streams: list[bytes] = []
    pos = 0
    while True:
        s_idx = raw.find(b"stream", pos)
        if s_idx < 0:
            break
        start = s_idx + 6
        if raw[start : start + 2] == b"\r\n":
            start += 2
        elif raw[start : start + 1] in (b"\n", b"\r"):
            start += 1
        e_idx = raw.find(b"endstream", start)
        if e_idx < 0:
            break
        chunk = raw[start:e_idx].strip(b"\r\n")
        pos = e_idx + 9
        if not chunk:
            continue
        # Intentar descomprimir FlateDecode si corresponde
        decompressed: bytes | None = None
        max_decomp = 16 * 1024 * 1024
        for wbits in (zlib.MAX_WBITS, -zlib.MAX_WBITS):
            try:
                dobj = zlib.decompressobj(wbits)
                out = dobj.decompress(chunk, max_decomp)
                if len(out) <= max_decomp and not dobj.unconsumed_tail:
                    decompressed = out
                else:
                    decompressed = b""
                break
            except Exception:
                continue
        streams.append(decompressed if decompressed is not None else chunk)

    lines: list[str] = []
    # Parsear bloques BT...ET y operadores Tj / TJ / T* / Td / TD
    op_re = re.compile(rb"(\((?:\\.|[^\\()])*\)\s*Tj|\[(?:[^\[\]]*)\]\s*TJ|T\*|\bTd\b|\bTD\b|\bTm\b)")
    lit_or_hex_re = re.compile(rb"\((?:\\.|[^\\()])*\)|<[0-9A-Fa-f\s]+>")

    for st in streams:
        if b"Tj" not in st and b"TJ" not in st:
            continue
        buf: list[str] = []
        for m in op_re.finditer(st):
            tok = m.group(0)
            if tok.endswith(b"Tj"):
                inner = tok[1 : tok.rfind(b")")]
                piece = _decode_pdf_literal(inner)
                if piece:
                    buf.append(piece)
            elif tok.endswith(b"TJ"):
                parts: list[str] = []
                for sub in lit_or_hex_re.finditer(tok):
                    st_tok = sub.group(0)
                    if st_tok.startswith(b"("):
                        parts.append(_decode_pdf_literal(st_tok[1:-1]))
                    elif st_tok.startswith(b"<"):
                        parts.append(_decode_pdf_hex(st_tok[1:-1]))
                joined = "".join(parts)
                if joined:
                    buf.append(joined)
            else:
                if buf:
                    line = re.sub(r"\s+", " ", " ".join(buf)).strip()
                    if line:
                        lines.append(line)
                    buf = []
        if buf:
            line = re.sub(r"\s+", " ", " ".join(buf)).strip()
            if line:
                lines.append(line)

    return lines


def _parse_pdf_bytes(raw: bytes) -> tuple[list[str], list[list[str]], str]:
    lines: list[str] = []
    # 1) Si existe pdfplumber/pypdf/fitz instalado en el entorno, aprovecharlo; si no, extractor puro Python
    try:
        import pdfplumber  # type: ignore[import-not-found]

        with pdfplumber.open(io.BytesIO(raw)) as pdf:
            for page in pdf.pages[:50]:
                txt = page.extract_text() or ""
                lines.extend([ln.strip() for ln in txt.splitlines() if ln.strip()])
    except Exception:
        try:
            import pypdf  # type: ignore[import-not-found]

            reader = pypdf.PdfReader(io.BytesIO(raw))
            for page in reader.pages[:50]:
                txt = page.extract_text() or ""
                lines.extend([ln.strip() for ln in txt.splitlines() if ln.strip()])
        except Exception:
            lines = _extract_pdf_text_lines_pure_python(raw)

    # Extraer filas tipo tabla: fecha + descripción + importe (y opcional saldo)
    parsed_rows: list[list[str]] = []
    pending_date: str | None = None
    pending_desc: list[str] = []

    for ln in lines:
        m_date = _PDF_DATE_TOKEN_RE.search(ln)
        money_matches = list(_PDF_MONEY_TOKEN_RE.finditer(ln))
        if m_date and money_matches:
            date_tok = m_date.group(1)
            amt_tok = money_matches[0].group(0).strip()
            # Descripción: texto entre fecha y primer monto
            desc_raw = ln[m_date.end() : money_matches[0].start()].strip(" -|:\t")
            if not desc_raw:
                desc_raw = ln[: m_date.start()].strip(" -|:\t") or "Movimiento bancario"
            parsed_rows.append([date_tok, desc_raw, amt_tok])
            pending_date = None
            pending_desc = []
        elif m_date and not money_matches:
            pending_date = m_date.group(1)
            rest = ln[m_date.end() :].strip(" -|:\t")
            pending_desc = [rest] if rest else []
        elif pending_date and money_matches:
            amt_tok = money_matches[0].group(0).strip()
            before_amt = ln[: money_matches[0].start()].strip(" -|:\t")
            if before_amt:
                pending_desc.append(before_amt)
            desc_raw = " ".join(pending_desc).strip() or "Movimiento bancario"
            parsed_rows.append([pending_date, desc_raw, amt_tok])
            pending_date = None
            pending_desc = []
        elif pending_date and len(pending_desc) < 2 and len(ln) <= 90:
            pending_desc.append(ln)

        if len(parsed_rows) >= MAX_IMPORT_ROWS:
            break

    headers = ["Fecha", "Descripción", "Monto"]
    return (headers, parsed_rows, "")


def _find_header_row_index(rows: list[list[str]]) -> int:
    header_keywords = {
        "fecha",
        "date",
        "descripcion",
        "concepto",
        "detalle",
        "movimiento",
        "referencia",
        "monto",
        "importe",
        "valor",
        "amount",
        "debito",
        "credito",
        "egreso",
        "ingreso",
        "saldo",
    }
    best_idx = 0
    best_score = -1
    for idx, row in enumerate(rows[:20]):
        non_empty = [c for c in row if str(c).strip()]
        if len(non_empty) < 2:
            continue
        score = 0
        for cell in non_empty:
            norm = _strip_accents(cell)
            if any(kw in norm for kw in header_keywords):
                score += 3
        if score > best_score:
            best_score = score
            best_idx = idx
        if score >= 6:
            return idx
    return best_idx if best_score > 0 else 0


def _normalize_headers(raw_headers: list[str]) -> list[str]:
    seen: dict[str, int] = {}
    out: list[str] = []
    for idx, h in enumerate(raw_headers):
        base = str(h or "").strip() or f"Columna {idx + 1}"
        count = seen.get(base, 0) + 1
        seen[base] = count
        out.append(base if count == 1 else f"{base} ({count})")
    return out


def detect_columns(headers: list[str], sample_rows: list[list[Any]] | None = None) -> dict[str, Any]:
    """Autodetecta el mapeo de columnas (Fecha, Descripción, Monto o Débito/Crédito)."""
    date_col = ""
    desc_col = ""
    amount_col = ""
    debit_col = ""
    credit_col = ""

    for h in headers:
        norm = _strip_accents(h)
        if not date_col and any(k in norm for k in ("fecha", "date", "dia", "fec")):
            date_col = h
        elif not desc_col and any(
            k in norm for k in ("descripcion", "concepto", "detalle", "movimiento", "referencia", "comercio", "motivo", "desc")
        ):
            desc_col = h
        elif not debit_col and any(k in norm for k in ("debito", "egreso", "salida", "cargo", "gasto", "debit")):
            debit_col = h
        elif not credit_col and any(k in norm for k in ("credito", "ingreso", "entrada", "abono", "haber", "credit")):
            credit_col = h
        elif not amount_col and any(k in norm for k in ("monto", "importe", "valor", "amount", "total", "neto")):
            if "saldo" not in norm and "balance" not in norm:
                amount_col = h

    # Fallback por contenido de muestra si los encabezados son genéricos
    if sample_rows and (not date_col or (not amount_col and not (debit_col or credit_col))):
        for col_idx, h in enumerate(headers):
            vals = [r[col_idx] for r in sample_rows[:15] if col_idx < len(r) and str(r[col_idx]).strip()]
            if not vals:
                continue
            if not date_col:
                date_hits = sum(1 for v in vals if parse_date_to_iso(v) is not None)
                if date_hits >= max(1, len(vals) // 2):
                    date_col = h
                    continue
            if not amount_col and h != date_col:
                amt_hits = sum(1 for v in vals if parse_amount_to_cents(v) is not None)
                if amt_hits >= max(1, len(vals) // 2):
                    amount_col = h

    if not desc_col:
        for h in headers:
            if h not in {date_col, amount_col, debit_col, credit_col}:
                desc_col = h
                break

    amount_mode = "debit_credit" if (debit_col or credit_col) and not amount_col else "single"
    return {
        "date_col": date_col or (headers[0] if headers else ""),
        "desc_col": desc_col or (headers[1] if len(headers) > 1 else ""),
        "amount_col": amount_col or (headers[2] if len(headers) > 2 else ""),
        "debit_col": debit_col,
        "credit_col": credit_col,
        "amount_mode": amount_mode,
        "skip_rows": 0,
    }


def parse_bank_file(
    file_path: Path | str,
    *,
    delimiter: str | None = None,
) -> dict[str, Any]:
    """Lee un archivo local CSV, XLSX o PDF y devuelve encabezados, filas crudas y mapeo sugerido."""
    path = Path(file_path)
    if not path.is_file():
        raise SecurityViolationError("NOT_FOUND", "El archivo de resumen no existe.")
    size = path.stat().st_size
    if size <= 0 or size > MAX_STATEMENT_BYTES:
        raise SecurityViolationError("INVALID_FILE", "El resumen debe pesar entre 1 byte y 25 MB.")

    ext = path.suffix.lower()
    raw = path.read_bytes()
    if ext == ".csv" or ext == ".txt":
        headers, rows, detected_delim = _parse_csv_bytes(raw, delimiter=delimiter)
        file_type = "csv"
    elif ext == ".xlsx":
        headers, rows, detected_delim = _parse_xlsx_bytes(raw)
        file_type = "xlsx"
    elif ext == ".pdf":
        headers, rows, detected_delim = _parse_pdf_bytes(raw)
        file_type = "pdf"
    else:
        raise SecurityViolationError(
            "UNSUPPORTED_FORMAT",
            "Formato no soportado. Seleccioná un archivo CSV, XLSX o PDF.",
        )

    detected_mapping = detect_columns(headers, rows[:20])
    # Serializar filas de forma segura para JSON
    safe_rows: list[list[str]] = []
    for r in rows[:MAX_IMPORT_ROWS]:
        safe_row: list[str] = []
        for idx in range(len(headers)):
            val = r[idx] if idx < len(r) else ""
            if isinstance(val, (_dt.datetime, _dt.date)):
                safe_row.append(val.isoformat()[:10])
            else:
                safe_row.append(str(val).strip() if val is not None else "")
        if any(safe_row):
            safe_rows.append(safe_row)

    return {
        "file_name": path.name[:160],
        "file_type": file_type,
        "delimiter": detected_delim,
        "headers": headers,
        "raw_rows": safe_rows,
        "total_raw_rows": len(safe_rows),
        "suggested_mapping": detected_mapping,
    }


def apply_categorization_rules(
    description: str,
    kind: str,
    rules: list[dict[str, Any]] | None = None,
) -> tuple[str, str | None]:
    """Aplica reglas automáticas editables (primero usuario, luego heurística de respaldo).

    Devuelve `(category, matched_rule_id)`.
    """
    desc_raw = str(description or "").strip()
    desc_norm = _strip_accents(desc_raw)

    for rule in rules or []:
        if not isinstance(rule, dict) or rule.get("active") is False:
            continue
        pat = str(rule.get("pattern") or "").strip()
        cat = str(rule.get("category") or "").strip()
        if not pat or cat not in _VALID_TX_CATS:
            continue
        r_kind = rule.get("kind")
        if r_kind in {"income", "expense"} and r_kind != kind:
            continue
        mtype = str(rule.get("match_type") or "contains").strip().lower()
        matched = False
        if mtype == "regex":
            try:
                matched = bool(re.search(pat, desc_raw, re.IGNORECASE))
            except re.error:
                matched = False
        elif mtype == "startswith":
            matched = desc_norm.startswith(_strip_accents(pat))
        else:
            matched = _strip_accents(pat) in desc_norm
        if matched:
            return (cat, str(rule.get("id") or "rule"))

    for keywords, cat, hint_kind in _BUILTIN_CATEGORY_HINTS:
        if hint_kind and hint_kind != kind:
            continue
        if any(kw in desc_norm for kw in keywords):
            return (cat, None)

    return ("general", None)


def build_import_preview(
    headers: list[str],
    raw_rows: list[list[Any]],
    *,
    mapping: dict[str, Any] | None = None,
    existing_transactions: list[dict[str, Any]] | None = None,
    rules: list[dict[str, Any]] | None = None,
    default_account_id: str | None = None,
) -> dict[str, Any]:
    """Genera la vista previa normalizada con detección de duplicados y categorización automática."""
    eff_map = dict(detect_columns(headers, raw_rows[:20]))
    if isinstance(mapping, dict):
        for k in ("date_col", "desc_col", "amount_col", "debit_col", "credit_col", "amount_mode", "skip_rows"):
            if mapping.get(k) not in (None, ""):
                eff_map[k] = mapping[k]

    col_index = {h: idx for idx, h in enumerate(headers)}
    date_idx = col_index.get(str(eff_map.get("date_col") or ""), -1)
    desc_idx = col_index.get(str(eff_map.get("desc_col") or ""), -1)
    amt_idx = col_index.get(str(eff_map.get("amount_col") or ""), -1)
    deb_idx = col_index.get(str(eff_map.get("debit_col") or ""), -1)
    cred_idx = col_index.get(str(eff_map.get("credit_col") or ""), -1)
    amount_mode = str(eff_map.get("amount_mode") or "single")
    try:
        skip_rows = max(0, min(50, int(eff_map.get("skip_rows") or 0)))
    except (TypeError, ValueError):
        skip_rows = 0

    # Índice de transacciones existentes por (date, amount_cents) y (date, amount_cents, kind)
    existing_exact: dict[tuple[str, int, str], str] = {}
    existing_date_amt: dict[tuple[str, int], str] = {}
    for tx in existing_transactions or []:
        if not isinstance(tx, dict) or tx.get("deleted_at"):
            continue
        d_s = str(tx.get("date") or "")[:10]
        a_c = abs(int(tx.get("amount_cents") or 0))
        k_s = str(tx.get("kind") or "expense")
        if d_s and a_c > 0:
            tid = str(tx.get("id") or "")
            existing_exact.setdefault((d_s, a_c, k_s), tid)
            existing_date_amt.setdefault((d_s, a_c), tid)

    rows_out: list[dict[str, Any]] = []
    skipped_invalid = 0
    duplicates_count = 0
    rules_matched_count = 0
    seen_in_file: set[tuple[str, int, str, str]] = set()

    for r_i, row in enumerate(raw_rows[skip_rows:]):
        if not isinstance(row, list):
            skipped_invalid += 1
            continue
        raw_date = row[date_idx] if 0 <= date_idx < len(row) else ""
        iso_date = parse_date_to_iso(raw_date)
        if not iso_date:
            skipped_invalid += 1
            continue

        raw_desc = str(row[desc_idx] if 0 <= desc_idx < len(row) else "").strip()
        concept = re.sub(r"\s+", " ", raw_desc)[:160] or "Movimiento importado"

        signed_cents: int | None = None
        if amount_mode == "debit_credit":
            deb_val = parse_amount_to_cents(row[deb_idx]) if 0 <= deb_idx < len(row) else None
            cred_val = parse_amount_to_cents(row[cred_idx]) if 0 <= cred_idx < len(row) else None
            if deb_val and abs(deb_val) > 0:
                signed_cents = -abs(deb_val)
            elif cred_val and abs(cred_val) > 0:
                signed_cents = abs(cred_val)
        else:
            signed_cents = parse_amount_to_cents(row[amt_idx]) if 0 <= amt_idx < len(row) else None

        if signed_cents is None or signed_cents == 0:
            skipped_invalid += 1
            continue

        kind = "income" if signed_cents > 0 else "expense"
        amount_cents = abs(signed_cents)

        category, matched_rule_id = apply_categorization_rules(concept, kind, rules)
        if matched_rule_id:
            rules_matched_count += 1

        dup_tx_id = existing_exact.get((iso_date, amount_cents, kind)) or existing_date_amt.get((iso_date, amount_cents))
        file_key = (iso_date, amount_cents, kind, _strip_accents(concept)[:40])
        is_dup = bool(dup_tx_id) or (file_key in seen_in_file)
        seen_in_file.add(file_key)
        if is_dup:
            duplicates_count += 1

        rows_out.append(
            {
                "row_id": f"imp-{r_i + 1}",
                "date": iso_date,
                "concept": concept,
                "kind": kind,
                "amount_cents": amount_cents,
                "category": category,
                "account_id": default_account_id,
                "matched_rule_id": matched_rule_id,
                "is_duplicate": is_dup,
                "duplicate_tx_id": dup_tx_id,
                "selected": not is_dup,
            }
        )

    total_income_cents = sum(r["amount_cents"] for r in rows_out if r["kind"] == "income" and r["selected"])
    total_expense_cents = sum(r["amount_cents"] for r in rows_out if r["kind"] == "expense" and r["selected"])

    return {
        "mapping": eff_map,
        "rows": rows_out,
        "summary": {
            "total_parsed": len(rows_out),
            "selected_count": sum(1 for r in rows_out if r["selected"]),
            "duplicates_count": duplicates_count,
            "skipped_invalid": skipped_invalid,
            "rules_matched_count": rules_matched_count,
            "total_income_cents": total_income_cents,
            "total_expense_cents": total_expense_cents,
        },
    }
