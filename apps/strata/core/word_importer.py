"""Importador nativo de documentos Word (.docx), RTF (.rtf), Markdown (.md), texto (.txt) y HTML (.doc) a proyectos Strata."""

from __future__ import annotations

import base64
import html
import posixpath
import re
import uuid
import zipfile
from datetime import datetime
from html.parser import HTMLParser
from pathlib import Path
from xml.etree import ElementTree as ET

from .storage import upgrade_project
from .templates import make_default_sheet_layers

IMPORTABLE_EXTENSIONS = (".docx", ".doc", ".rtf", ".md", ".txt")

W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
R_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
REL_NS = "http://schemas.openxmlformats.org/package/2006/relationships"
A_NS = "http://schemas.openxmlformats.org/drawingml/2006/main"
V_NS = "urn:schemas-microsoft-com:vml"
DC_NS = "http://purl.org/dc/elements/1.1/"

MAX_ARCHIVE_ENTRIES = 4000
MAX_ARCHIVE_UNCOMPRESSED = 150 * 1024 * 1024
MAX_IMAGE_BYTES = 15 * 1024 * 1024

_SCENE_BREAK_RE = re.compile(r"^(?:\*\s*\*\s*\*[\s\*]*|-\s*-\s*-[\s\-]*|—\s*❖\s*—|•\s*•\s*•)$")
_CHAPTER_HEADING_RE = re.compile(
    r"^(?:pr[oó]logo|ep[ií]logo|prefacio|preludio|introducci[oó]n|"
    r"cap[ií]tulo\s+(?:\d+|[ivxlcdm]+|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce)|"
    r"chapter\s+(?:\d+|[ivxlcdm]+)|"
    r"parte\s+(?:\d+|[ivxlcdm]+|primera|segunda|tercera|cuarta))(?:[\s:—–.\-].*)?$",
    re.IGNORECASE,
)
_MIME_BY_EXT = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
}


class WordImportError(ValueError):
    """Error descriptivo al importar un documento externo."""


def _pid() -> str:
    return f"p_{uuid.uuid4().hex[:8]}"


def _safe_fromstring(xml_bytes: bytes) -> ET.Element:
    head = xml_bytes[:4096].upper()
    if b"<!ENTITY" in head or b"<!DOCTYPE" in head:
        raise WordImportError("El documento XML contiene declaraciones de entidad no permitidas.")
    try:
        return ET.fromstring(xml_bytes)
    except ET.ParseError as exc:
        raise WordImportError(f"No se pudo leer la estructura XML del documento: {exc}") from exc


def _w_attr(elem: ET.Element, name: str, default: str = "") -> str:
    return elem.attrib.get(f"{{{W_NS}}}{name}", elem.attrib.get(name, default))


def _toggle_on(elem: ET.Element | None) -> bool | None:
    if elem is None:
        return None
    val = _w_attr(elem, "val", "true").strip().lower()
    return val not in ("0", "false", "off", "none")


def _strip_tags(raw_html: str) -> str:
    return html.unescape(re.sub(r"<[^>]+>", "", raw_html or "")).strip()


# =============================================================================
# 1. Lector OOXML (.docx)
# =============================================================================
def _parse_docx_styles(archive: zipfile.ZipFile) -> dict[str, dict]:
    styles_map: dict[str, dict] = {}
    if "word/styles.xml" not in archive.namelist():
        return styles_map
    root = _safe_fromstring(archive.read("word/styles.xml"))
    raw_styles: dict[str, ET.Element] = {}
    for st in root.findall(f"{{{W_NS}}}style"):
        sid = _w_attr(st, "styleId")
        if sid:
            raw_styles[sid] = st

    def classify_name(style_id: str, style_name: str, outline_lvl: int | None) -> tuple[str | None, bool]:
        sid_low = style_id.strip().lower()
        sname_low = style_name.strip().lower()
        key = f"{sid_low} {sname_low}"
        if sid_low in ("title", "titulo", "título", "ttulo", "puesto") or sname_low in ("title", "titulo", "título"):
            return "h1", True
        if any(k in key for k in ("heading 1", "heading1", "titulo 1", "título 1", "ttulo1", "ttulo 1", "chapter", "capitulo", "capítulo")) and "subtitle" not in key and "subt" not in key:
            return "h1", False
        if any(k in key for k in ("heading 2", "heading2", "titulo 2", "título 2", "ttulo2", "ttulo 2", "subtitle", "subtitulo", "subtítulo")):
            return "h2", False
        if any(k in key for k in ("heading 3", "heading3", "heading 4", "heading4", "titulo 3", "título 3", "ttulo3", "ttulo 3")):
            return "h3", False
        if any(k in key for k in ("quote", "cita", "blockquote", "epigraph", "epígrafe", "epigrafe")):
            return "blockquote", False
        if any(k in key for k in ("code", "preformatted", "código", "codigo", "macro")):
            return "pre", False
        if outline_lvl is not None:
            if outline_lvl <= 0:
                return "h1", False
            if outline_lvl == 1:
                return "h2", False
            if outline_lvl >= 2:
                return "h3", False
        return None, False

    def resolve(sid: str, seen: set[str]) -> dict:
        if sid in styles_map:
            return styles_map[sid]
        st = raw_styles.get(sid)
        if st is None or sid in seen:
            return {"tag": None, "is_doc_title": False, "b": False, "i": False, "u": False, "strike": False}
        seen.add(sid)
        based_el = st.find(f"{{{W_NS}}}basedOn")
        parent = resolve(_w_attr(based_el, "val"), seen) if based_el is not None else {"tag": None, "is_doc_title": False, "b": False, "i": False, "u": False, "strike": False}
        info = dict(parent)
        name_el = st.find(f"{{{W_NS}}}name")
        style_name = _w_attr(name_el, "val") if name_el is not None else ""
        ppr = st.find(f"{{{W_NS}}}pPr")
        outline_lvl = None
        if ppr is not None:
            ol = ppr.find(f"{{{W_NS}}}outlineLvl")
            if ol is not None:
                try:
                    outline_lvl = int(_w_attr(ol, "val"))
                except ValueError:
                    outline_lvl = None
        own_tag, is_doc_title = classify_name(sid, style_name, outline_lvl)
        if own_tag:
            info["tag"] = own_tag
            info["is_doc_title"] = is_doc_title

        rpr = st.find(f"{{{W_NS}}}rPr")
        if rpr is not None:
            for prop, key in (("b", "b"), ("i", "i"), ("strike", "strike"), ("dstrike", "strike")):
                val = _toggle_on(rpr.find(f"{{{W_NS}}}{prop}"))
                if val is not None:
                    info[key] = val
            u_el = rpr.find(f"{{{W_NS}}}u")
            if u_el is not None:
                u_val = _w_attr(u_el, "val", "single").lower()
                info["u"] = u_val not in ("none", "0", "false")
        styles_map[sid] = info
        return info

    for sid in raw_styles:
        resolve(sid, set())
    return styles_map


def _parse_docx_numbering(archive: zipfile.ZipFile) -> dict[tuple[str, str], str]:
    num_map: dict[tuple[str, str], str] = {}
    if "word/numbering.xml" not in archive.namelist():
        return num_map
    root = _safe_fromstring(archive.read("word/numbering.xml"))
    abstract_lvls: dict[tuple[str, str], str] = {}
    for abs_num in root.findall(f"{{{W_NS}}}abstractNum"):
        abs_id = _w_attr(abs_num, "abstractNumId")
        for lvl in abs_num.findall(f"{{{W_NS}}}lvl"):
            ilvl = _w_attr(lvl, "ilvl", "0")
            fmt_el = lvl.find(f"{{{W_NS}}}numFmt")
            fmt = _w_attr(fmt_el, "val", "bullet").lower() if fmt_el is not None else "bullet"
            abstract_lvls[(abs_id, ilvl)] = "ul" if fmt in ("bullet", "none") else "ol"
    for num in root.findall(f"{{{W_NS}}}num"):
        num_id = _w_attr(num, "numId")
        abs_el = num.find(f"{{{W_NS}}}abstractNumId")
        abs_id = _w_attr(abs_el, "val") if abs_el is not None else ""
        for ilvl in range(10):
            s_lvl = str(ilvl)
            if (abs_id, s_lvl) in abstract_lvls:
                num_map[(num_id, s_lvl)] = abstract_lvls[(abs_id, s_lvl)]
    return num_map


def _parse_docx_rels(archive: zipfile.ZipFile, rels_path: str = "word/_rels/document.xml.rels") -> dict[str, tuple[str, str]]:
    rels: dict[str, tuple[str, str]] = {}
    if rels_path not in archive.namelist():
        return rels
    root = _safe_fromstring(archive.read(rels_path))
    for rel in root.findall(f"{{{REL_NS}}}Relationship"):
        rid = rel.attrib.get("Id", "")
        target = rel.attrib.get("Target", "")
        mode = rel.attrib.get("TargetMode", "")
        if rid and target:
            rels[rid] = (target, mode)
    return rels


def _parse_docx_core_title(archive: zipfile.ZipFile) -> str:
    if "docProps/core.xml" not in archive.namelist():
        return ""
    try:
        root = _safe_fromstring(archive.read("docProps/core.xml"))
        title_el = root.find(f".//{{{DC_NS}}}title")
        if title_el is not None and title_el.text:
            return title_el.text.strip()
    except WordImportError:
        pass
    return ""


def _wrap_inline_html(text_html: str, fmt: dict) -> str:
    if not text_html:
        return ""
    out = text_html
    if fmt.get("sup"):
        out = f"<sup>{out}</sup>"
    elif fmt.get("sub"):
        out = f"<sub>{out}</sub>"
    if fmt.get("strike"):
        out = f"<s>{out}</s>"
    if fmt.get("u"):
        out = f"<u>{out}</u>"
    if fmt.get("i"):
        out = f"<em>{out}</em>"
    if fmt.get("b"):
        out = f"<strong>{out}</strong>"
    return out


def _parse_docx_blocks(path: Path) -> tuple[str, list[dict]]:
    try:
        archive = zipfile.ZipFile(path, "r")
    except zipfile.BadZipFile as exc:
        raise WordImportError("El archivo .docx no es un paquete OOXML válido o está dañado.") from exc

    with archive:
        infos = archive.infolist()
        if len(infos) > MAX_ARCHIVE_ENTRIES:
            raise WordImportError("El archivo .docx contiene demasiados elementos internos.")
        total_size = sum(max(0, info.file_size) for info in infos)
        if total_size > MAX_ARCHIVE_UNCOMPRESSED:
            raise WordImportError("El documento .docx supera el tamaño máximo permitido (150 MB).")
        if "word/document.xml" not in archive.namelist():
            raise WordImportError("El archivo .docx no contiene word/document.xml.")

        styles_map = _parse_docx_styles(archive)
        num_map = _parse_docx_numbering(archive)
        rels = _parse_docx_rels(archive)
        doc_title = _parse_docx_core_title(archive)
        names_set = set(archive.namelist())

        media_cache: dict[str, str] = {}

        def resolve_image_data_url(rid: str) -> str:
            if rid in media_cache:
                return media_cache[rid]
            target, mode = rels.get(rid, ("", ""))
            if not target or mode == "External":
                return ""
            norm = posixpath.normpath(posixpath.join("word", target.lstrip("/")))
            if target.startswith("word/"):
                norm = posixpath.normpath(target)
            if norm not in names_set:
                return ""
            ext = Path(norm).suffix.lower()
            mime = _MIME_BY_EXT.get(ext)
            if not mime:
                return ""
            raw = archive.read(norm)
            if not raw or len(raw) > MAX_IMAGE_BYTES:
                return ""
            url = f"data:{mime};base64,{base64.b64encode(raw).decode('ascii')}"
            media_cache[rid] = url
            return url

        def parse_notes_xml(xml_name: str) -> dict[str, str]:
            notes: dict[str, str] = {}
            if xml_name not in names_set:
                return notes
            n_root = _safe_fromstring(archive.read(xml_name))
            for note in n_root:
                nid = _w_attr(note, "id")
                ntype = _w_attr(note, "type").lower()
                if not nid or ntype in ("separator", "continuationseparator"):
                    continue
                try:
                    if int(nid) <= 0:
                        continue
                except ValueError:
                    pass
                parts: list[str] = []
                for p in note.findall(f".//{{{W_NS}}}p"):
                    p_html, _ = render_paragraph_runs(p, {"b": False, "i": False, "u": False, "strike": False}, allow_notes=False)
                    if p_html.strip():
                        parts.append(p_html.strip())
                if parts:
                    notes[nid] = " ".join(parts)
            return notes

        def extract_run_fmt(rpr: ET.Element | None, base_fmt: dict) -> dict:
            fmt = dict(base_fmt)
            if rpr is None:
                return fmt
            rstyle = rpr.find(f"{{{W_NS}}}rStyle")
            if rstyle is not None:
                st_info = styles_map.get(_w_attr(rstyle, "val"))
                if st_info:
                    for k in ("b", "i", "u", "strike"):
                        if st_info.get(k):
                            fmt[k] = True
            for prop, key in (("b", "b"), ("i", "i"), ("strike", "strike"), ("dstrike", "strike")):
                val = _toggle_on(rpr.find(f"{{{W_NS}}}{prop}"))
                if val is not None:
                    fmt[key] = val
            u_el = rpr.find(f"{{{W_NS}}}u")
            if u_el is not None:
                u_val = _w_attr(u_el, "val", "single").lower()
                fmt["u"] = u_val not in ("none", "0", "false")
            va_el = rpr.find(f"{{{W_NS}}}vertAlign")
            if va_el is not None:
                va = _w_attr(va_el, "val").lower()
                fmt["sup"] = va == "superscript"
                fmt["sub"] = va == "subscript"
            return fmt

        footnotes_raw: dict[str, str] = {}
        endnotes_raw: dict[str, str] = {}

        def render_run(run_el: ET.Element, base_fmt: dict, allow_notes: bool, note_refs: list[tuple[str, str]]) -> tuple[str, bool]:
            rpr = run_el.find(f"{{{W_NS}}}rPr")
            if rpr is not None and _toggle_on(rpr.find(f"{{{W_NS}}}vanish")):
                return "", False
            fmt = extract_run_fmt(rpr, base_fmt)
            chunks: list[str] = []
            page_break = False

            for child in run_el:
                local = child.tag.split("}")[-1]
                if local == "t" and child.text:
                    chunks.append(_wrap_inline_html(html.escape(child.text), fmt))
                elif local == "tab":
                    chunks.append("&emsp;")
                elif local in ("br", "cr"):
                    btype = _w_attr(child, "type").lower()
                    if btype == "page":
                        page_break = True
                    else:
                        chunks.append("<br>")
                elif local == "noBreakHyphen":
                    chunks.append("&#8209;")
                elif local == "softHyphen":
                    pass
                elif local in ("drawing", "pict"):
                    rid = ""
                    for blip in child.findall(f".//{{{A_NS}}}blip"):
                        rid = blip.attrib.get(f"{{{R_NS}}}embed", "")
                        if rid:
                            break
                    if not rid:
                        for vimg in child.findall(f".//{{{V_NS}}}imagedata"):
                            rid = vimg.attrib.get(f"{{{R_NS}}}id", "")
                            if rid:
                                break
                    if rid:
                        data_url = resolve_image_data_url(rid)
                        if data_url:
                            chunks.append(f'<img src="{data_url}" alt="Imagen importada">')
                elif allow_notes and local in ("footnoteReference", "endnoteReference"):
                    nid = _w_attr(child, "id")
                    kind = "fn" if local == "footnoteReference" else "en"
                    source = footnotes_raw if kind == "fn" else endnotes_raw
                    if nid and nid in source:
                        note_refs.append((kind, nid))
                        chunks.append(f"__STRATA_NOTE_{len(note_refs) - 1}__")

            return "".join(chunks), page_break

        def render_paragraph_runs(p_el: ET.Element, base_fmt: dict, allow_notes: bool = True) -> tuple[str, list[tuple[str, str]], bool]:
            out_parts: list[str] = []
            note_refs: list[tuple[str, str]] = []
            has_page_break = False

            def walk_inline_container(container: ET.Element) -> None:
                nonlocal has_page_break
                for ch in container:
                    local = ch.tag.split("}")[-1]
                    if local in ("pPr", "del", "moveFrom", "proofErr", "bookmarkStart", "bookmarkEnd", "commentRangeStart", "commentRangeEnd"):
                        continue
                    if local == "r":
                        seg, pb = render_run(ch, base_fmt, allow_notes, note_refs)
                        if seg:
                            out_parts.append(seg)
                        if pb:
                            has_page_break = True
                    elif local == "hyperlink":
                        rid = ch.attrib.get(f"{{{R_NS}}}id", "")
                        href, mode = rels.get(rid, ("", ""))
                        sub_parts: list[str] = []
                        for sub in ch.findall(f".//{{{W_NS}}}r"):
                            seg, pb = render_run(sub, base_fmt, allow_notes, note_refs)
                            if seg:
                                sub_parts.append(seg)
                            if pb:
                                has_page_break = True
                        inner = "".join(sub_parts)
                        if inner and mode == "External" and re.match(r"^(?:https?://|mailto:)", href, re.I):
                            out_parts.append(f'<a href="{html.escape(href, quote=True)}">{inner}</a>')
                        elif inner:
                            out_parts.append(inner)
                    elif local in ("ins", "smartTag", "MoveTo", "moveTo", "customXml"):
                        walk_inline_container(ch)
                    elif local == "sdt":
                        sdt_content = ch.find(f"{{{W_NS}}}sdtContent")
                        if sdt_content is not None:
                            walk_inline_container(sdt_content)

            walk_inline_container(p_el)
            if not allow_notes:
                return "".join(out_parts), False  # type: ignore[return-value]
            return "".join(out_parts), note_refs, has_page_break

        footnotes_raw = parse_notes_xml("word/footnotes.xml")
        endnotes_raw = parse_notes_xml("word/endnotes.xml")

        doc_root = _safe_fromstring(archive.read("word/document.xml"))
        body = doc_root.find(f"{{{W_NS}}}body")
        if body is None:
            raise WordImportError("El documento .docx no contiene un cuerpo de texto (w:body).")

        blocks: list[dict] = []

        def parse_paragraph_element(p_el: ET.Element) -> dict | None:
            nonlocal doc_title
            ppr = p_el.find(f"{{{W_NS}}}pPr")
            tag = "p"
            is_doc_title = False
            align = ""
            list_type = ""
            base_fmt = {"b": False, "i": False, "u": False, "strike": False}
            page_break_before = False

            if ppr is not None:
                if _toggle_on(ppr.find(f"{{{W_NS}}}pageBreakBefore")):
                    page_break_before = True
                pstyle = ppr.find(f"{{{W_NS}}}pStyle")
                if pstyle is not None:
                    sid = _w_attr(pstyle, "val")
                    st_info = styles_map.get(sid)
                    if st_info:
                        if st_info.get("tag"):
                            tag = st_info["tag"]
                            is_doc_title = bool(st_info.get("is_doc_title"))
                        if tag == "p":
                            for k in ("b", "i", "u", "strike"):
                                if st_info.get(k):
                                    base_fmt[k] = True
                ol = ppr.find(f"{{{W_NS}}}outlineLvl")
                if ol is not None and tag == "p":
                    try:
                        lvl = int(_w_attr(ol, "val"))
                        tag = "h1" if lvl <= 0 else "h2" if lvl == 1 else "h3"
                    except ValueError:
                        pass
                jc = ppr.find(f"{{{W_NS}}}jc")
                if jc is not None:
                    jc_val = _w_attr(jc, "val").lower()
                    if jc_val in ("center", "right"):
                        align = jc_val
                    elif jc_val in ("both", "distribute"):
                        align = "justify"
                num_pr = ppr.find(f"{{{W_NS}}}numPr")
                if num_pr is not None:
                    nid_el = num_pr.find(f"{{{W_NS}}}numId")
                    ilvl_el = num_pr.find(f"{{{W_NS}}}ilvl")
                    nid = _w_attr(nid_el, "val") if nid_el is not None else ""
                    ilvl = _w_attr(ilvl_el, "val", "0") if ilvl_el is not None else "0"
                    if nid and nid != "0":
                        list_type = num_map.get((nid, ilvl), "ul")

            # Si es un encabezado h1/h2/h3, evitamos envolver todo el título en <strong> redundante
            if tag in ("h1", "h2", "h3"):
                base_fmt["b"] = False

            inner_html, note_refs, run_pb = render_paragraph_runs(p_el, base_fmt, allow_notes=True)
            if tag in ("h1", "h2", "h3"):
                # Limpiar <strong> exterior completo en títulos de Word
                m_strong = re.fullmatch(r"\s*<strong>([\s\S]*)</strong>\s*", inner_html)
                if m_strong and "<strong>" not in m_strong.group(1):
                    inner_html = m_strong.group(1)

            plain = _strip_tags(inner_html)
            has_img = "<img " in inner_html

            if not plain and not has_img:
                if page_break_before or run_pb:
                    return {"type": "page_break"}
                return None

            if _SCENE_BREAK_RE.match(plain) and not has_img:
                return {"type": "hr", "page_break_before": page_break_before}

            resolved_notes = []
            for kind, nid in note_refs:
                source = footnotes_raw if kind == "fn" else endnotes_raw
                resolved_notes.append(source.get(nid, ""))

            if is_doc_title and plain and not doc_title:
                doc_title = plain[:120]

            return {
                "type": "list_item" if list_type else "block",
                "tag": "li" if list_type else tag,
                "is_doc_title": is_doc_title,
                "list_type": list_type,
                "align": align,
                "html": inner_html.strip(),
                "text": plain,
                "notes": resolved_notes,
                "page_break_before": page_break_before,
                "page_break_after": run_pb,
            }

        def parse_table_element(tbl_el: ET.Element) -> dict | None:
            rows_html: list[str] = []
            for r_idx, tr_el in enumerate(tbl_el.findall(f"{{{W_NS}}}tr")):
                tr_pr = tr_el.find(f"{{{W_NS}}}trPr")
                is_header = tr_pr is not None and tr_pr.find(f"{{{W_NS}}}tblHeader") is not None
                cell_tag = "th" if (is_header or r_idx == 0) else "td"
                cells_html: list[str] = []
                for tc_el in tr_el.findall(f"{{{W_NS}}}tc"):
                    cell_parts: list[str] = []
                    for p_el in tc_el.findall(f"{{{W_NS}}}p"):
                        p_res = parse_paragraph_element(p_el)
                        if p_res and p_res.get("html"):
                            cleaned = re.sub(r"__STRATA_NOTE_\d+__", "", p_res["html"])
                            cell_parts.append(cleaned)
                    cells_html.append(f"<{cell_tag}>{'<br>'.join(cell_parts) if cell_parts else ''}</{cell_tag}>")
                if cells_html:
                    rows_html.append(f"<tr>{''.join(cells_html)}</tr>")
            if not rows_html:
                return None
            if rows_html[0].startswith("<tr><th>") and len(rows_html) > 1:
                tbl_html = f'<table class="strata-table"><thead>{rows_html[0]}</thead><tbody>{"".join(rows_html[1:])}</tbody></table>'
            else:
                tbl_html = f'<table class="strata-table"><tbody>{"".join(rows_html)}</tbody></table>'
            return {"type": "raw", "html": tbl_html, "text": _strip_tags(tbl_html)}

        def walk_body(container: ET.Element) -> None:
            for ch in container:
                local = ch.tag.split("}")[-1]
                if local == "p":
                    item = parse_paragraph_element(ch)
                    if item:
                        blocks.append(item)
                elif local == "tbl":
                    tbl_item = parse_table_element(ch)
                    if tbl_item:
                        blocks.append(tbl_item)
                elif local == "sdt":
                    sdt_c = ch.find(f"{{{W_NS}}}sdtContent")
                    if sdt_c is not None:
                        walk_body(sdt_c)

        walk_body(body)
        return doc_title, blocks


# =============================================================================
# 2. Lectores de Markdown (.md), Texto plano (.txt), RTF (.rtf) y HTML (.doc)
# =============================================================================
def _format_markdown_inline(text: str) -> str:
    esc = html.escape(text)
    esc = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", esc)
    esc = re.sub(r"__(.+?)__", r"<strong>\1</strong>", esc)
    esc = re.sub(r"(?<!\*)\*(?!\s)(.+?)(?<!\s)\*(?!\*)", r"<em>\1</em>", esc)
    esc = re.sub(r"(?<!_)_(?!\s)(.+?)(?<!\s)_(?!_)", r"<em>\1</em>", esc)
    esc = re.sub(r"~~(.+?)~~", r"<s>\1</s>", esc)
    return esc


def _parse_markdown_or_text_blocks(raw_text: str, is_markdown: bool) -> list[dict]:
    lines = raw_text.replace("\r\n", "\n").replace("\r", "\n").split("\n")
    blocks: list[dict] = []
    para_buf: list[str] = []

    def flush_para() -> None:
        if not para_buf:
            return
        joined = " ".join(s.strip() for s in para_buf if s.strip())
        para_buf.clear()
        if not joined:
            return
        if _SCENE_BREAK_RE.match(joined):
            blocks.append({"type": "hr"})
            return
        inline = _format_markdown_inline(joined) if is_markdown else html.escape(joined)
        blocks.append({"type": "block", "tag": "p", "html": inline, "text": _strip_tags(inline), "notes": []})

    has_blank_lines = any(not ln.strip() for ln in lines[1:-1]) if len(lines) > 2 else True

    for ln in lines:
        stripped = ln.strip()
        if not stripped:
            flush_para()
            continue
        if _SCENE_BREAK_RE.match(stripped):
            flush_para()
            blocks.append({"type": "hr"})
            continue
        if is_markdown:
            m_head = re.match(r"^(#{1,3})\s+(.+)$", stripped)
            if m_head:
                flush_para()
                lvl = len(m_head.group(1))
                txt = m_head.group(2).strip()
                inline = _format_markdown_inline(txt)
                blocks.append({"type": "block", "tag": f"h{lvl}", "html": inline, "text": _strip_tags(inline), "notes": []})
                continue
            m_quote = re.match(r"^>\s*(.+)$", stripped)
            if m_quote:
                flush_para()
                inline = _format_markdown_inline(m_quote.group(1))
                blocks.append({"type": "block", "tag": "blockquote", "html": inline, "text": _strip_tags(inline), "notes": []})
                continue
            m_ul = re.match(r"^[-*•]\s+(.+)$", stripped)
            if m_ul:
                flush_para()
                inline = _format_markdown_inline(m_ul.group(1))
                blocks.append({"type": "list_item", "tag": "li", "list_type": "ul", "html": inline, "text": _strip_tags(inline), "notes": []})
                continue
            m_ol = re.match(r"^\d+[.)]\s+(.+)$", stripped)
            if m_ol:
                flush_para()
                inline = _format_markdown_inline(m_ol.group(1))
                blocks.append({"type": "list_item", "tag": "li", "list_type": "ol", "html": inline, "text": _strip_tags(inline), "notes": []})
                continue

        para_buf.append(stripped)
        if not has_blank_lines:
            flush_para()

    flush_para()
    return blocks


def _rtf_to_plain_text(rtf: str) -> str:
    """Convierte RTF básico a texto estructurado por párrafos sin dependencias externas."""
    out: list[str] = []
    stack: list[bool] = []
    ignorable = False
    skip_destinations = {
        "fonttbl", "colortbl", "stylesheet", "info", "pict", "object",
        "header", "footer", "headerl", "headerr", "footerl", "footerr",
        "footnote", "xmlnstbl", "listtable", "listoverridetable", "rsidtbl", "generator",
    }
    i = 0
    n = len(rtf)
    uc_skip = 1

    while i < n:
        ch = rtf[i]
        if ch == "{":
            stack.append(ignorable)
            # Revisar si abre un grupo {\* o un destino de metadatos
            m_dest = re.match(r"^\{\\(?:(\*)|([a-zA-Z]+))", rtf[i:i + 32])
            if m_dest and (m_dest.group(1) == "*" or (m_dest.group(2) or "").lower() in skip_destinations):
                ignorable = True
            i += 1
        elif ch == "}":
            if stack:
                ignorable = stack.pop()
            i += 1
        elif ch == "\\":
            i += 1
            if i >= n:
                break
            nxt = rtf[i]
            if nxt in ("\\", "{", "}"):
                if not ignorable:
                    out.append(nxt)
                i += 1
            elif nxt == "'":
                hex_code = rtf[i + 1:i + 3]
                if len(hex_code) == 2 and all(c in "0123456789abcdefABCDEF" for c in hex_code):
                    if not ignorable:
                        out.append(bytes([int(hex_code, 16)]).decode("cp1252", errors="replace"))
                    i += 3
                else:
                    i += 1
            elif nxt == "~":
                if not ignorable:
                    out.append(" ")
                i += 1
            elif nxt in ("\n", "\r"):
                if not ignorable:
                    out.append("\n\n")
                i += 1
            else:
                m_ctrl = re.match(r"^([a-zA-Z]+)(-?\d+)?(?:\s)?", rtf[i:i + 40])
                if not m_ctrl:
                    i += 1
                    continue
                word = m_ctrl.group(1).lower()
                arg = m_ctrl.group(2)
                i += m_ctrl.end()
                if word in skip_destinations:
                    ignorable = True
                elif word == "uc" and arg is not None:
                    uc_skip = max(0, int(arg))
                elif word == "u" and arg is not None:
                    code = int(arg)
                    if code < 0:
                        code += 65536
                    if not ignorable:
                        out.append(chr(code))
                    # Saltar caracteres sustitutos ANSI tras \uN
                    skipped = 0
                    while skipped < uc_skip and i < n:
                        if rtf[i:i + 2] == "\\'":
                            i += 4
                        else:
                            i += 1
                        skipped += 1
                elif not ignorable:
                    if word in ("par", "sect", "page"):
                        out.append("\n\n")
                    elif word == "line":
                        out.append("\n")
                    elif word == "tab":
                        out.append("    ")
                    elif word == "emdash":
                        out.append("—")
                    elif word == "endash":
                        out.append("–")
                    elif word in ("lquote", "rquote"):
                        out.append("’" if word == "rquote" else "‘")
                    elif word in ("ldblquote", "rdblquote"):
                        out.append("”" if word == "rdblquote" else "“")
        elif ch in ("\r", "\n"):
            i += 1
        else:
            if not ignorable:
                out.append(ch)
            i += 1
    return "".join(out)


class _SimpleHtmlDocImporter(HTMLParser):
    """Importador limpio para archivos .doc guardados como HTML."""

    _BLOCKS = {"p", "h1", "h2", "h3", "h4", "blockquote", "li", "div"}
    _SKIP = {"style", "script", "head", "title", "meta", "xml"}

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.blocks: list[dict] = []
        self._skip_depth = 0
        self._cur_tag = ""
        self._cur_parts: list[str] = []
        self._inline_stack: list[tuple[str, list[str]]] = []

    def _flush(self) -> None:
        if not self._cur_parts:
            self._cur_tag = ""
            return
        raw = "".join(self._cur_parts).strip()
        self._cur_parts.clear()
        tag = self._cur_tag or "p"
        self._cur_tag = ""
        if tag in ("div", "h4"):
            tag = "h3" if tag == "h4" else "p"
        plain = _strip_tags(raw)
        if not plain:
            return
        if _SCENE_BREAK_RE.match(plain):
            self.blocks.append({"type": "hr"})
        elif tag == "li":
            self.blocks.append({"type": "list_item", "tag": "li", "list_type": "ul", "html": raw, "text": plain, "notes": []})
        else:
            self.blocks.append({"type": "block", "tag": tag, "html": raw, "text": plain, "notes": []})

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        t = tag.lower()
        if t in self._SKIP:
            self._skip_depth += 1
            return
        if self._skip_depth:
            return
        attr_map = {k.lower(): (v or "") for k, v in attrs}
        style = attr_map.get("style", "").lower()
        if t in self._BLOCKS:
            self._flush()
            cls = attr_map.get("class", "").lower()
            if t == "p" and "msoheading1" in cls:
                self._cur_tag = "h1"
            elif t == "p" and "msoheading2" in cls:
                self._cur_tag = "h2"
            elif t == "p" and "msoheading3" in cls:
                self._cur_tag = "h3"
            else:
                self._cur_tag = t
        elif t in ("strong", "b", "em", "i", "u", "span"):
            opened: list[str] = []
            if t in ("strong", "b"):
                if not re.search(r"font-weight\s*:\s*(?:normal|400|300)\b", style) and not attr_map.get("id", "").startswith("docs-internal-guid"):
                    opened.append("strong")
            elif t in ("em", "i"):
                if not re.search(r"font-style\s*:\s*normal\b", style):
                    opened.append("em")
            elif t == "u":
                opened.append("u")
            elif t == "span":
                if re.search(r"font-weight\s*:\s*(?:bold|[6-9]00)\b", style):
                    opened.append("strong")
                if re.search(r"font-style\s*:\s*(?:italic|oblique)\b", style):
                    opened.append("em")
                if re.search(r"text-decoration[^;]*underline", style):
                    opened.append("u")
            for otag in opened:
                self._cur_parts.append(f"<{otag}>")
            self._inline_stack.append((t, opened))
        elif t == "br":
            self._cur_parts.append("<br>")
        elif t == "hr":
            self._flush()
            self.blocks.append({"type": "hr"})

    def handle_endtag(self, tag: str) -> None:
        t = tag.lower()
        if t in self._SKIP:
            self._skip_depth = max(0, self._skip_depth - 1)
            return
        if self._skip_depth:
            return
        if t in self._BLOCKS:
            self._flush()
        elif t in ("strong", "b", "em", "i", "u", "span"):
            for idx in range(len(self._inline_stack) - 1, -1, -1):
                if self._inline_stack[idx][0] == t:
                    _, opened = self._inline_stack.pop(idx)
                    for otag in reversed(opened):
                        self._cur_parts.append(f"</{otag}>")
                    break

    def handle_data(self, data: str) -> None:
        if self._skip_depth or not data:
            return
        self._cur_parts.append(html.escape(data))


# =============================================================================
# 3. Construcción de capítulos y páginas limpias de Strata
# =============================================================================
def _promote_implicit_chapter_headings(blocks: list[dict]) -> None:
    """Si el documento no usa estilos H1 pero tiene encabezados tipo 'Prólogo' / 'Capítulo 1', los promueve a h1."""
    has_explicit_h1 = any(b.get("type") == "block" and b.get("tag") == "h1" and not b.get("is_doc_title") for b in blocks)
    if has_explicit_h1:
        return
    candidates = [
        b for b in blocks
        if b.get("type") == "block"
        and b.get("tag") in ("p", "h2")
        and 2 <= len(b.get("text", "")) <= 72
        and not b.get("text", "").endswith(".")
        and _CHAPTER_HEADING_RE.match(b.get("text", ""))
    ]
    if len(candidates) >= 2:
        for b in candidates:
            b["tag"] = "h1"
            b["is_doc_title"] = False
            m_strong = re.fullmatch(r"\s*<strong>([\s\S]*)</strong>\s*", b.get("html", ""))
            if m_strong and "<strong>" not in m_strong.group(1):
                b["html"] = m_strong.group(1)


def _group_blocks_by_mode(blocks: list[dict], fallback_title: str, split_mode: str = "single") -> list[tuple[str, list[dict]]]:
    mode = (split_mode or "single").strip().lower()
    base_name = (fallback_title or "Documento").strip()[:60] or "Documento"

    if mode == "single":
        return [(base_name, blocks)]

    work = [dict(b) for b in blocks]
    _promote_implicit_chapter_headings(work)

    if mode == "sections":
        split_indices = [
            i for i, b in enumerate(work)
            if b.get("type") == "block" and b.get("tag") in ("h1", "h2") and not b.get("is_doc_title")
        ]
        if not split_indices:
            split_indices = [i for i, b in enumerate(work) if b.get("type") == "block" and b.get("tag") in ("h1", "h2")]
    else:
        non_title_h1 = [
            i for i, b in enumerate(work)
            if b.get("type") == "block" and b.get("tag") == "h1" and not b.get("is_doc_title")
        ]
        split_indices = non_title_h1 if non_title_h1 else [
            i for i, b in enumerate(work) if b.get("type") == "block" and b.get("tag") == "h1"
        ]

    should_split = len(split_indices) >= 2 or (len(split_indices) == 1 and split_indices[0] >= 3)
    if not should_split:
        ch_title = (work[split_indices[0]].get("text") or base_name).strip()[:60] if split_indices else base_name
        return [(ch_title or base_name, work)]

    chapter_groups: list[tuple[str, list[dict]]] = []
    first_idx = split_indices[0]
    attach_header_to_first = False
    if first_idx > 0:
        pre_blocks = [b for b in work[:first_idx] if b.get("type") != "page_break"]
        if pre_blocks:
            # Si antes del primer capítulo solo está el Título/Subtítulo de portada, unirlo al inicio de la primera hoja
            only_cover_headings = len(pre_blocks) <= 2 and all(
                b.get("is_doc_title") or b.get("tag") in ("h1", "h2") for b in pre_blocks
            )
            if only_cover_headings:
                attach_header_to_first = True
            else:
                chapter_groups.append(("Preliminar", work[:first_idx]))

    for idx_pos, start_idx in enumerate(split_indices):
        end_idx = split_indices[idx_pos + 1] if idx_pos + 1 < len(split_indices) else len(work)
        actual_start = 0 if (idx_pos == 0 and attach_header_to_first) else start_idx
        title_txt = (work[start_idx].get("text") or f"Sección {idx_pos + 1}").strip()[:60]
        chapter_groups.append((title_txt or f"Sección {idx_pos + 1}", work[actual_start:end_idx]))

    return chapter_groups


def _blocks_to_sheets(blocks: list[dict], fallback_title: str, split_mode: str = "single") -> list[dict]:
    mode = (split_mode or "single").strip().lower()
    respect_page_breaks = mode != "single"
    chapter_groups = _group_blocks_by_mode(blocks, fallback_title, mode)

    sheets: list[dict] = []
    for s_idx, (ch_title, ch_blocks) in enumerate(chapter_groups):
        sid = f"sheet_{s_idx + 1}"
        pages: list[str] = []
        cur_html_parts: list[str] = []
        cur_list_type = ""
        cur_list_items: list[str] = []
        chapter_notes: list[str] = []

        def flush_list() -> None:
            nonlocal cur_list_type
            if cur_list_items and cur_list_type:
                cur_html_parts.append(f"<{cur_list_type}>{''.join(cur_list_items)}</{cur_list_type}>")
                cur_list_items.clear()
                cur_list_type = ""

        def flush_page(include_footnotes: bool = False) -> None:
            flush_list()
            if include_footnotes and chapter_notes:
                fn_items = "".join(
                    f'<div class="footnote-item"><span class="footnote-num">[{idx}]</span>'
                    f'<span class="footnote-body">{body_html}</span></div>'
                    for idx, body_html in enumerate(chapter_notes, 1)
                )
                cur_html_parts.append(f'<div class="footnotes-section"><hr class="footnotes-divider">{fn_items}</div>')
                chapter_notes.clear()
            if cur_html_parts:
                pages.append("\n".join(cur_html_parts))
                cur_html_parts.clear()

        for b_idx, blk in enumerate(ch_blocks):
            btype = blk.get("type")
            if respect_page_breaks and blk.get("page_break_before") and b_idx > 0 and cur_html_parts:
                flush_page(include_footnotes=False)

            if btype == "page_break":
                if respect_page_breaks and cur_html_parts:
                    flush_page(include_footnotes=False)
                continue

            if btype == "hr":
                flush_list()
                cur_html_parts.append('<hr class="scene-divider">')
                continue

            if btype == "raw":
                flush_list()
                cur_html_parts.append(blk["html"])
                continue

            # Resolver referencias de notas al pie dentro del bloque
            raw_html = blk.get("html", "")
            for note_html in blk.get("notes") or []:
                chapter_notes.append(note_html)
                fn_num = len(chapter_notes)
                raw_html = re.sub(
                    r"__STRATA_NOTE_\d+__",
                    f'<sup class="footnote-ref" data-fn="{fn_num}">[{fn_num}]</sup>',
                    raw_html,
                    count=1,
                )
            raw_html = re.sub(r"__STRATA_NOTE_\d+__", "", raw_html)

            if btype == "list_item":
                ltype = blk.get("list_type") or "ul"
                if cur_list_type and cur_list_type != ltype:
                    flush_list()
                cur_list_type = ltype
                cur_list_items.append(f'<li data-pid="{_pid()}">{raw_html}</li>')
            else:
                flush_list()
                tag = blk.get("tag") or "p"
                align = blk.get("align") or ""
                style_attr = f' style="text-align: {align}"' if align in ("center", "right", "justify") else ""
                pid_attr = f' data-pid="{_pid()}"' if tag in ("p", "h1", "h2", "h3", "blockquote") else ""
                cur_html_parts.append(f"<{tag}{pid_attr}{style_attr}>{raw_html}</{tag}>")

            if respect_page_breaks and blk.get("page_break_after"):
                flush_page(include_footnotes=False)

        flush_page(include_footnotes=True)
        if not pages:
            pages = [f'<p data-pid="{_pid()}"><br></p>']

        layers = make_default_sheet_layers(sid, include_sample_notes=False)
        base_layer = next((l["id"] for l in layers if l.get("is_base")), layers[0]["id"])
        sheets.append({
            "id": sid,
            "title": ch_title,
            "active_layer_id": base_layer,
            "pages": pages,
            "layers": layers,
            "snapshots": [],
        })

    return sheets


def _load_raw_document_blocks(file_path: Path) -> tuple[Path, str, list[dict]]:
    path = Path(file_path).resolve()
    if not path.exists() or not path.is_file():
        raise WordImportError("El archivo seleccionado no existe.")

    suffix = path.suffix.lower()
    fallback_title = path.stem.replace("_", " ").strip() or "Documento importado"
    doc_title = ""
    blocks: list[dict] = []

    if suffix == ".docx":
        doc_title, blocks = _parse_docx_blocks(path)
    elif suffix == ".doc":
        raw = path.read_bytes()
        if raw.startswith(b"PK\x03\x04"):
            doc_title, blocks = _parse_docx_blocks(path)
        elif raw.lstrip().startswith(b"{\\rtf"):
            text = _rtf_to_plain_text(raw.decode("latin-1", errors="replace"))
            blocks = _parse_markdown_or_text_blocks(text, is_markdown=False)
        elif raw.startswith(b"\xd0\xcf\x11\xe0"):
            raise WordImportError(
                "Este archivo .doc usa el formato binario antiguo (Word 97-2003). "
                "Ábrelo en Word o Google Docs y guárdalo como .docx para importarlo con todo su formato."
            )
        else:
            decoded = raw.decode("utf-8", errors="replace")
            if "<html" in decoded.lower() or "<body" in decoded.lower() or "<p" in decoded.lower():
                parser = _SimpleHtmlDocImporter()
                parser.feed(decoded)
                parser._flush()
                blocks = parser.blocks
            else:
                blocks = _parse_markdown_or_text_blocks(decoded, is_markdown=False)
    elif suffix == ".rtf":
        raw_rtf = path.read_bytes().decode("latin-1", errors="replace")
        text = _rtf_to_plain_text(raw_rtf)
        blocks = _parse_markdown_or_text_blocks(text, is_markdown=False)
    elif suffix in (".md", ".txt"):
        raw_bytes = path.read_bytes()
        try:
            decoded = raw_bytes.decode("utf-8-sig")
        except UnicodeDecodeError:
            decoded = raw_bytes.decode("cp1252", errors="replace")
        blocks = _parse_markdown_or_text_blocks(decoded, is_markdown=(suffix == ".md"))
    else:
        raise WordImportError(f"Formato de archivo no compatible para importar: {suffix}")

    final_title = (doc_title or fallback_title).strip()[:120] or "Documento importado"
    return path, final_title, blocks


def preview_import_document(file_path: Path) -> dict:
    """Inspecciona el archivo externo y devuelve títulos y divisiones posibles para elegir cómo importarlo."""
    path, detected_title, blocks = _load_raw_document_blocks(file_path)
    words_count = sum(len((b.get("text") or "").split()) for b in blocks if b.get("text"))
    chapter_groups = _group_blocks_by_mode(blocks, detected_title, "chapters")
    section_groups = _group_blocks_by_mode(blocks, detected_title, "sections")
    chapter_titles = [t for t, _ in chapter_groups]
    section_titles = [t for t, _ in section_groups]
    return {
        "source_path": str(path),
        "source_name": path.name,
        "detected_title": detected_title,
        "words_count": words_count,
        "chapters_count": len(chapter_titles),
        "chapter_titles": chapter_titles[:12],
        "sections_count": len(section_titles),
        "section_titles": section_titles[:12],
    }


def import_document_to_project(file_path: Path, split_mode: str = "single", custom_title: str = "") -> dict:
    """Lee un archivo .docx, .doc, .rtf, .md o .txt y devuelve un proyecto Strata normalizado."""
    _path, detected_title, blocks = _load_raw_document_blocks(file_path)
    final_title = (custom_title.strip() or detected_title).strip()[:120] or "Documento importado"
    sheets = _blocks_to_sheets(blocks, final_title, split_mode=split_mode)

    project = {
        "document": {
            "title": final_title,
            "active_sheet_id": sheets[0]["id"],
            "sheets": sheets,
            "layout": {},
            "updated_at": datetime.now().isoformat(),
        },
        "fichas": [],
        "scraps": [],
        "categories": [],
        "research": {"citations": [], "style": "apa"},
        "planning": {"nodes": [], "edges": [], "events": [], "time_mode": "free"},
        "canvases": [],
    }
    return upgrade_project(project)
