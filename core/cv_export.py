"""Exportación 100% offline de CV a PDF vectorial A4 (QWebEnginePage.printToPdf) y DOCX editable.

Seguridad:
- Todo texto del CV pasa por sanitización y escape HTML estricto (`html.escape`) antes de construir
  el documento A4 enviado a `printToPdf` o a la vista previa.
- Valida `photo_b64` estrictamente como `data:image/(png|jpeg|webp);base64,...` (jamás URLs remotas ni SVG).
- Jamás realiza peticiones externas (0 fuentes CDN, 0 imágenes externas); usa fuentes locales de `ui/vendor/fonts/`.
"""

from __future__ import annotations

import io
import os
import re
import sys
import zipfile
from pathlib import Path
from typing import Any
from xml.sax.saxutils import escape as xml_escape

from PySide6.QtCore import QEventLoop, QMarginsF, QTimer, QUrl
from PySide6.QtGui import QPageLayout, QPageSize
from PySide6.QtWebEngineCore import QWebEnginePage, QWebEngineProfile, QWebEngineSettings

from core.schemas import (
    CV_DATE_LAYOUTS_ENUM,
    CV_SECTIONS_ENUM,
    CV_TEMPLATES_ENUM,
    DEFAULT_CV_COLUMN_MAP,
    DEFAULT_CV_SECTION_ORDER,
)
from core.security import LocalOnlyUrlInterceptor, SecurityViolationError, sanitize_html_text

_SAFE_PHOTO_RE = re.compile(r"^data:image/(?:png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=\s]+$", re.IGNORECASE)
_SAFE_HEX_COLOR_RE = re.compile(r"^#[0-9A-Fa-f]{6}$")


def _resolve_ui_dir() -> Path:
    candidates = [
        Path(__file__).resolve().parent.parent / "ui",
        Path(getattr(sys, "_MEIPASS", "")) / "ui" if getattr(sys, "_MEIPASS", None) else None,
        Path.cwd() / "ui",
    ]
    for cand in candidates:
        if cand and cand.is_dir():
            return cand.resolve()
    return (Path(__file__).resolve().parent.parent / "ui").resolve()


def _esc(raw: Any, max_len: int = 2500) -> str:
    """Escapa de forma segura cualquier cadena del CV eliminando scripts/event handlers y escapando HTML."""
    return sanitize_html_text(raw, max_len=max_len)


def _plain_clean(raw: Any, max_len: int = 2500) -> str:
    """Devuelve texto plano limpio (sin etiquetas HTML ni scripts) para DOCX y texto plano."""
    txt = str(raw if raw is not None else "").replace("\x00", "")
    txt = re.sub(r"<\s*(script|style|iframe|object|embed)\b[^>]*>.*?<\s*/\s*\1\s*>", "", txt, flags=re.IGNORECASE | re.DOTALL)
    txt = re.sub(r"<[^>]+>", "", txt)
    txt = re.sub(r"\bon[a-z]+\s*=", "", txt, flags=re.IGNORECASE)
    txt = re.sub(r"javascript\s*:", "", txt, flags=re.IGNORECASE)
    return txt.strip()[:max_len]


def _safe_accent(raw: Any) -> str:
    s = str(raw or "").strip()
    return s if _SAFE_HEX_COLOR_RE.match(s) else "#111827"


def _safe_photo(raw: Any) -> str:
    s = str(raw or "").strip()
    if s and len(s) <= 1_200_000 and _SAFE_PHOTO_RE.match(s):
        return s
    return ""


def is_cv_item_renderable(sec_key: str, item: dict[str, Any]) -> bool:
    """Filtra tarjetas vacías para que nunca se impriman 'Puesto' ni 'Actualidad' fantasmas."""
    if not isinstance(item, dict):
        return False
    if sec_key == "experience":
        return bool(str(item.get("role") or "").strip() or str(item.get("company") or "").strip())
    if sec_key == "education":
        return bool(str(item.get("degree") or "").strip() or str(item.get("institution") or "").strip())
    if sec_key in ("projects", "certifications"):
        return bool(str(item.get("name") or "").strip())
    if sec_key == "skills":
        return bool(str(item.get("items") or "").strip())
    if sec_key == "languages":
        return bool(str(item.get("name") or "").strip())
    return True


def _format_dates_plain(item: dict[str, Any]) -> str:
    start = _plain_clean(item.get("start_date"), 32)
    is_cur = bool(item.get("is_current"))
    end = "Actualidad" if is_cur else _plain_clean(item.get("end_date"), 32)
    return " – ".join(p for p in (start, end) if p)


def _format_dates_esc(item: dict[str, Any]) -> str:
    start = _esc(item.get("start_date"), 32)
    is_cur = bool(item.get("is_current"))
    end = "Actualidad" if is_cur else _esc(item.get("end_date"), 32)
    return " – ".join(p for p in (start, end) if p)


def resolve_cv_version_data(cv_studio: dict[str, Any], version_id: str | None = None) -> dict[str, Any]:
    """Combina `master_profile` con la versión activa aplicando `selected_ids`, `section_order` y diseño."""
    mp = cv_studio.get("master_profile") if isinstance(cv_studio.get("master_profile"), dict) else {}
    versions = cv_studio.get("versions") if isinstance(cv_studio.get("versions"), list) else []
    target_vid = version_id or cv_studio.get("active_version_id")
    ver = next((v for v in versions if isinstance(v, dict) and v.get("id") == target_vid), None)
    if ver is None and versions:
        ver = versions[0] if isinstance(versions[0], dict) else {}
    if ver is None:
        ver = {}

    sel_map = ver.get("selected_ids") if isinstance(ver.get("selected_ids"), dict) else {}

    def _filter_list(key: str) -> list[dict[str, Any]]:
        raw_list = mp.get(key) if isinstance(mp.get(key), list) else []
        valid = [it for it in raw_list if isinstance(it, dict) and is_cv_item_renderable(key, it)]
        sel_ids = sel_map.get(key)
        if key in sel_map and isinstance(sel_ids, list):
            allowed = set(str(x) for x in sel_ids)
            return [it for it in valid if str(it.get("id") or "") in allowed]
        return valid

    raw_order = ver.get("section_order") if isinstance(ver.get("section_order"), list) else list(DEFAULT_CV_SECTION_ORDER)
    section_order = [s for s in raw_order if s in CV_SECTIONS_ENUM]
    for s in DEFAULT_CV_SECTION_ORDER:
        if s not in section_order:
            section_order.append(s)

    template = str(ver.get("template") or "modern_editorial")
    if template not in CV_TEMPLATES_ENUM:
        template = "modern_editorial"

    date_layout = str(ver.get("date_layout") or "inline")
    if date_layout not in CV_DATE_LAYOUTS_ENUM:
        date_layout = "inline"

    raw_cmap = ver.get("column_map") if isinstance(ver.get("column_map"), dict) else {}
    column_map: dict[str, str] = {}
    for s_key in CV_SECTIONS_ENUM:
        col_v = raw_cmap.get(s_key, DEFAULT_CV_COLUMN_MAP.get(s_key, "left"))
        column_map[s_key] = col_v if col_v in ("left", "right") else DEFAULT_CV_COLUMN_MAP.get(s_key, "left")

    return {
        "version_id": str(ver.get("id") or "cv-main"),
        "version_name": _plain_clean(ver.get("name") or "CV Principal", 120),
        "template": template,
        "accent_color": _safe_accent(ver.get("accent_color")),
        "show_photo": bool(ver.get("show_photo", False)),
        "photo_grayscale": bool(ver.get("photo_grayscale", True)),
        "show_location": bool(ver.get("show_location", True)),
        "date_layout": date_layout,
        "column_map": column_map,
        "section_order": section_order,
        "full_name": str(mp.get("full_name") or ""),
        "headline": str(ver.get("custom_headline") or mp.get("headline") or ""),
        "email": str(mp.get("email") or ""),
        "phone": str(mp.get("phone") or ""),
        "location": str(mp.get("location") or "") if bool(ver.get("show_location", True)) else "",
        "links": [lk for lk in (mp.get("links") or []) if isinstance(lk, dict) and (lk.get("url") or lk.get("label"))],
        "photo_b64": _safe_photo(mp.get("photo_b64")) if bool(ver.get("show_photo", False)) else "",
        "summary": str(ver.get("custom_summary") or mp.get("summary") or ""),
        "education": _filter_list("education"),
        "experience": _filter_list("experience"),
        "projects": _filter_list("projects"),
        "certifications": _filter_list("certifications"),
        "skills": _filter_list("skills"),
        "languages": _filter_list("languages"),
    }


def _bullets_html(raw: Any) -> str:
    lines = [ln.strip().lstrip("•-* ").strip() for ln in str(raw or "").splitlines() if ln.strip()]
    if not lines:
        return ""
    lis = "".join(f"<li>{_esc(ln, 600)}</li>" for ln in lines)
    return f"<ul class='cv-bullets'>{lis}</ul>"


def _render_entry_header(title_esc: str, org_esc: str, dates_esc: str, loc_esc: str, date_layout: str) -> str:
    """Renderiza título, empresa/institución, fecha y ubicación respetando `date_layout`."""
    meta_tail = " · ".join(p for p in [dates_esc, loc_esc] if p)
    if date_layout == "right":
        return (
            f"<div class='cv-item-head'><strong>{title_esc}</strong>"
            f"<span class='cv-date'>{dates_esc}</span></div>"
            + (
                f"<div class='cv-item-sub'>{' · '.join(p for p in [org_esc, loc_esc] if p)}</div>"
                if (org_esc or loc_esc)
                else ""
            )
        )
    if date_layout == "stacked":
        return (
            f"<div class='cv-item-head'><strong>{title_esc}</strong></div>"
            + (f"<div class='cv-item-org'>{org_esc}</div>" if org_esc else "")
            + (f"<div class='cv-item-sub'>{meta_tail}</div>" if meta_tail else "")
        )
    # Default "inline": Puesto arriba, y debajo "Empresa | Fecha · Ubicación"
    inline_sub = " | ".join(p for p in [org_esc, meta_tail] if p)
    return (
        f"<div class='cv-item-head'><strong>{title_esc}</strong></div>"
        + (f"<div class='cv-item-sub'>{inline_sub}</div>" if inline_sub else "")
    )


def _render_section_html(sec_id: str, data: dict[str, Any]) -> str:
    template = data.get("template") or "modern_editorial"
    date_layout = data.get("date_layout") or "inline"
    is_ed = template == "modern_editorial"

    if sec_id == "summary":
        summary = str(data.get("summary") or "").strip()
        if not summary:
            return ""
        heading = "RESUMEN" if is_ed else "Perfil Profesional"
        return f"<section class='cv-sec cv-sec-summary'><h2>{heading}</h2><p class='cv-summary'>{_esc(summary, 2000)}</p></section>"

    if sec_id == "experience":
        items = [it for it in (data.get("experience") or []) if is_cv_item_renderable("experience", it)]
        if not items:
            return ""
        blocks = []
        for it in items:
            title_s = _esc(it.get("role") or it.get("company") or "", 160)
            org_s = _esc(it.get("company") or "", 140) if it.get("role") else ""
            dates = _format_dates_esc(it)
            loc = _esc(it.get("location"), 100)
            head_html = _render_entry_header(title_s, org_s, dates, loc, date_layout)
            blocks.append(f"<div class='cv-item'>{head_html}{_bullets_html(it.get('bullets'))}</div>")
        heading = "EXPERIENCIA LABORAL" if is_ed else "Experiencia"
        return f"<section class='cv-sec'><h2>{heading}</h2>{''.join(blocks)}</section>"

    if sec_id == "education":
        items = [it for it in (data.get("education") or []) if is_cv_item_renderable("education", it)]
        if not items:
            return ""
        blocks = []
        for it in items:
            title_s = _esc(it.get("degree") or it.get("institution") or "", 160)
            org_s = _esc(it.get("institution") or "", 140) if it.get("degree") else ""
            dates = _format_dates_esc(it)
            loc = _esc(it.get("location"), 100)
            head_html = _render_entry_header(title_s, org_s, dates, loc, date_layout)
            det = f"<p class='cv-detail'>{_esc(it.get('details'), 1200)}</p>" if str(it.get("details") or "").strip() else ""
            blocks.append(f"<div class='cv-item'>{head_html}{det}</div>")
        heading = "EDUCACIÓN" if is_ed else "Educación"
        return f"<section class='cv-sec'><h2>{heading}</h2>{''.join(blocks)}</section>"

    if sec_id == "projects":
        items = [it for it in (data.get("projects") or []) if is_cv_item_renderable("projects", it)]
        if not items:
            return ""
        blocks = []
        for it in items:
            title_s = _esc(it.get("name") or "", 160)
            sub_org = " · ".join(p for p in [_esc(it.get("role"), 120), _esc(it.get("url"), 300)] if p)
            dates = "Actualidad" if it.get("is_current") and not str(it.get("date") or "").strip() else _esc(it.get("date"), 40)
            head_html = _render_entry_header(title_s, sub_org, dates, "", date_layout)
            blocks.append(f"<div class='cv-item'>{head_html}{_bullets_html(it.get('description'))}</div>")
        heading = "PROYECTOS" if is_ed else "Proyectos"
        return f"<section class='cv-sec'><h2>{heading}</h2>{''.join(blocks)}</section>"

    if sec_id == "certifications":
        items = [it for it in (data.get("certifications") or []) if is_cv_item_renderable("certifications", it)]
        if not items:
            return ""
        blocks = []
        for it in items:
            title_s = _esc(it.get("name") or "", 160)
            sub_org = " · ".join(p for p in [_esc(it.get("issuer"), 120), _esc(it.get("credential"), 200)] if p)
            dates = _esc(it.get("date"), 40)
            head_html = _render_entry_header(title_s, sub_org, dates, "", date_layout)
            blocks.append(f"<div class='cv-item cv-item-compact'>{head_html}</div>")
        heading = "CURSOS Y CERTIFICACIONES" if is_ed else "Cursos y Certificaciones"
        return f"<section class='cv-sec'><h2>{heading}</h2>{''.join(blocks)}</section>"

    if sec_id == "skills":
        items = [it for it in (data.get("skills") or []) if is_cv_item_renderable("skills", it)]
        if not items:
            return ""
        rows = []
        for it in items:
            cat = _esc(it.get("category") or "General", 80)
            raw_vals = str(it.get("items") or "")
            if is_ed:
                tokens = [t.strip(" \t•-") for t in re.split(r"[,;\n•]+", raw_vals) if t.strip(" \t•-")]
                if tokens:
                    lis = "".join(f"<li>{_esc(tok, 120)}</li>" for tok in tokens)
                    rows.append(
                        f"<div class='cv-ed-skill-group'><div class='cv-ed-skill-cat'>{cat}</div>"
                        f"<ul class='cv-bullets cv-skill-bullets'>{lis}</ul></div>"
                    )
            else:
                vals = _esc(raw_vals, 600)
                if vals:
                    rows.append(f"<div class='cv-skill-row'><strong>{cat}:</strong> {vals}</div>")
        heading = "HABILIDADES" if is_ed else "Habilidades"
        return f"<section class='cv-sec'><h2>{heading}</h2>{''.join(rows)}</section>" if rows else ""

    if sec_id == "languages":
        items = [it for it in (data.get("languages") or []) if is_cv_item_renderable("languages", it)]
        if not items:
            return ""
        heading = "IDIOMAS" if is_ed else "Idiomas"
        if is_ed:
            lis = "".join(
                f"<li><strong>{_esc(it.get('name'), 60)}</strong>"
                + (f": <span class='cv-lang-lvl'>{_esc(it.get('level'), 60)}</span>" if str(it.get("level") or "").strip() else "")
                + "</li>"
                for it in items
            )
            return f"<section class='cv-sec'><h2>{heading}</h2><ul class='cv-bullets cv-skill-bullets'>{lis}</ul></section>"
        chips = "".join(
            f"<div class='cv-lang-row'><strong>{_esc(it.get('name'), 60)}</strong>"
            + (f" <span class='cv-lang-lvl'>· {_esc(it.get('level'), 60)}</span>" if str(it.get("level") or "").strip() else "")
            + "</div>"
            for it in items
        )
        return f"<section class='cv-sec'><h2>{heading}</h2><div class='cv-lang-list'>{chips}</div></section>"

    return ""


def _contact_icon_svg(kind: str) -> str:
    if kind == "phone":
        return "<svg class='cv-ico' viewBox='0 0 16 16' aria-hidden='true'><path fill='currentColor' d='M3.2 1.5h2.5l1.1 3-1.4 1.2a9.8 9.8 0 0 0 4.9 4.9l1.2-1.4 3 1.1v2.5a1.5 1.5 0 0 1-1.6 1.5C6.8 14 2 9.2 1.7 3.1A1.5 1.5 0 0 1 3.2 1.5Z'/></svg>"
    if kind == "mail":
        return "<svg class='cv-ico' viewBox='0 0 16 16' aria-hidden='true'><path fill='currentColor' d='M2 3.2h12a1 1 0 0 1 1 1v7.6a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1V4.2a1 1 0 0 1 1-1Zm6 5.3L13.5 5H2.5L8 8.5Z'/></svg>"
    if kind == "loc":
        return "<svg class='cv-ico' viewBox='0 0 16 16' aria-hidden='true'><path fill='currentColor' d='M8 1.5A4.5 4.5 0 0 1 12.5 6c0 3.3-4.5 8.5-4.5 8.5S3.5 9.3 3.5 6A4.5 4.5 0 0 1 8 1.5Zm0 2.7a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6Z'/></svg>"
    return "<svg class='cv-ico' viewBox='0 0 16 16' aria-hidden='true'><circle cx='8' cy='8' r='6.2' fill='none' stroke='currentColor' stroke-width='1.4'/><path d='M2 8h12M8 2a9 9 0 0 1 0 12M8 2a9 9 0 0 0 0 12' fill='none' stroke='currentColor' stroke-width='1.1'/></svg>"


def _split_editorial_name(raw_name: str) -> tuple[str, str]:
    clean = str(raw_name or "").strip() or "TU NOMBRE"
    parts = clean.split()
    if len(parts) <= 1:
        return ("", _esc(clean.upper(), 120))
    return (_esc(parts[0].upper(), 60), _esc(" ".join(parts[1:]).upper(), 100))


def build_cv_print_html(cv_data: dict[str, Any]) -> str:
    """Construye HTML A4 limpio, 100% escapado anti-XSS y 100% offline para las 3 plantillas."""
    template = str(cv_data.get("template") or "modern_editorial")
    if template not in CV_TEMPLATES_ENUM:
        template = "modern_editorial"
    accent = _safe_accent(cv_data.get("accent_color"))
    full_name = _esc(cv_data.get("full_name") or "Tu Nombre", 120)
    headline = _esc(cv_data.get("headline") or "", 180)
    photo_src = _safe_photo(cv_data.get("photo_b64")) if cv_data.get("show_photo") else ""
    photo_bw = bool(cv_data.get("photo_grayscale", True))
    cmap = cv_data.get("column_map") if isinstance(cv_data.get("column_map"), dict) else DEFAULT_CV_COLUMN_MAP

    contact_rows: list[tuple[str, str]] = []
    if str(cv_data.get("phone") or "").strip():
        contact_rows.append(("phone", _esc(cv_data.get("phone"), 60)))
    if str(cv_data.get("email") or "").strip():
        contact_rows.append(("mail", _esc(cv_data.get("email"), 140)))
    for lk in cv_data.get("links") or []:
        if isinstance(lk, dict):
            url = _esc(lk.get("url") or "", 300)
            lbl = _esc(lk.get("label") or "", 80)
            val = url or lbl
            if val:
                contact_rows.append(("web", f"{lbl}: {val}" if (lbl and url and lbl != url) else val))
    if str(cv_data.get("location") or "").strip():
        contact_rows.append(("loc", _esc(cv_data.get("location"), 120)))

    contact_line = "  |  ".join(val for _, val in contact_rows)
    order = [s for s in (cv_data.get("section_order") or DEFAULT_CV_SECTION_ORDER) if s in CV_SECTIONS_ENUM]
    photo_cls = "cv-photo is-bw" if photo_bw else "cv-photo"
    photo_html = f"<img class='{photo_cls}' src='{photo_src}' alt='Foto' />" if photo_src else ""

    if template == "modern_editorial":
        first_n, last_n = _split_editorial_name(str(cv_data.get("full_name") or "Tu Nombre"))
        name_html = (
            f"<span class='cv-ed-first'>{first_n}</span><strong class='cv-ed-last'>{last_n}</strong>"
            if first_n
            else f"<strong class='cv-ed-last'>{last_n}</strong>"
        )
        contact_block = "".join(
            f"<div class='cv-ed-contact-row'>{_contact_icon_svg(ico)}<span class='cv-ed-contact-val'>{val}</span></div>"
            for ico, val in contact_rows
        )
        left_sections = "".join(
            _render_section_html(s, cv_data) for s in order if cmap.get(s, DEFAULT_CV_COLUMN_MAP.get(s, "left")) == "left"
        )
        right_sections = "".join(
            _render_section_html(s, cv_data) for s in order if cmap.get(s, DEFAULT_CV_COLUMN_MAP.get(s, "left")) == "right"
        )
        body_inner = (
            "<div class='cv-ed-edge-bar' aria-hidden='true'></div>"
            "<header class='cv-ed-header'>"
            "<div class='cv-ed-title-box'>"
            f"<h1>{name_html}</h1>"
            + (f"<div class='cv-ed-role'>{headline.upper()}</div>" if headline else "")
            + "</div>"
            + f"<div class='cv-ed-contacts'>{contact_block}</div>"
            + "</header>"
            + "<div class='cv-ed-grid'>"
            + f"<main class='cv-ed-left'>{left_sections}</main>"
            + f"<aside class='cv-ed-right'>{photo_html}{right_sections}</aside>"
            + "</div>"
        )
    elif template == "executive_two_col":
        left_sections = "".join(
            _render_section_html(s, cv_data) for s in order if cmap.get(s, DEFAULT_CV_COLUMN_MAP.get(s, "left")) == "left"
        )
        right_sections = "".join(
            _render_section_html(s, cv_data) for s in order if cmap.get(s, DEFAULT_CV_COLUMN_MAP.get(s, "left")) == "right"
        )
        body_inner = (
            "<div class='cv-exec-grid'>"
            f"<aside class='cv-exec-side'>{photo_html}<div class='cv-side-contact'><h2>Contacto</h2>"
            + "".join(f"<div class='cv-side-line'>{val}</div>" for _, val in contact_rows)
            + f"</div>{right_sections}</aside>"
            f"<main class='cv-exec-main'><header class='cv-head'><h1>{full_name}</h1>"
            + (f"<div class='cv-headline'>{headline}</div>" if headline else "")
            + f"</header>{left_sections}</main></div>"
        )
    else:
        # ats_harvard pulido: 1 columna limpia con tipografía Manrope
        sections_html = "".join(_render_section_html(s, cv_data) for s in order)
        body_inner = (
            f"<header class='cv-head {'has-photo' if photo_html else ''}'>"
            "<div class='cv-head-copy'>"
            f"<h1>{full_name}</h1>"
            + (f"<div class='cv-headline'>{headline}</div>" if headline else "")
            + (f"<div class='cv-contact'>{contact_line}</div>" if contact_line else "")
            + f"</div>{photo_html}</header>{sections_html}"
        )

    css = f"""
@font-face {{
  font-family: "Manrope";
  src: url("vendor/fonts/manrope-latin-wght-normal.woff2") format("woff2");
  font-weight: 200 800;
  font-style: normal;
  font-display: swap;
}}
@page {{ size: A4; margin: 0; }}
* {{ box-sizing: border-box; }}
html, body {{
  margin: 0; padding: 0; background: #FFFFFF; color: #1F2937;
  font-family: "Manrope", "Segoe UI", "Calibri", Arial, sans-serif;
  font-size: 11px; line-height: 1.5;
  -webkit-print-color-adjust: exact; print-color-adjust: exact;
}}
.cv-sheet {{
  position: relative;
  width: 794px;
  min-height: 1123px;
  margin: 0 auto;
  padding: 42px 46px;
  background: #FFFFFF;
}}
.cv-photo {{ width: 88px; height: 88px; border-radius: 6px; object-fit: cover; flex-shrink: 0; }}
.cv-photo.is-bw {{ filter: grayscale(100%); }}

/* Plantilla Editorial Moderno (fidelidad pixel-a-pixel a referencia) */
.cv-ed-edge-bar {{
  position: absolute;
  left: 0;
  top: 44px;
  width: 11px;
  height: 92px;
  background: {accent};
}}
.cv-ed-header {{
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 4%;
  margin-bottom: 6px;
}}
.cv-ed-title-box {{
  width: 60%;
  flex: 0 0 60%;
  padding-top: 4px;
}}
.cv-ed-title-box h1 {{
  margin: 0;
  color: {accent};
}}
.cv-ed-first {{
  display: block;
  font-weight: 400;
  font-size: 28px;
  line-height: 1.12;
  letter-spacing: 0.06em;
  color: #111111;
}}
.cv-ed-last {{
  display: block;
  font-weight: 800;
  font-size: 32px;
  line-height: 1.08;
  letter-spacing: 0.04em;
  color: {accent};
}}
.cv-ed-role {{
  margin-top: 8px;
  font-size: 11.5px;
  font-weight: 600;
  letter-spacing: 0.28em;
  color: #222222;
}}
.cv-ed-contacts {{
  width: 36%;
  flex: 0 0 36%;
  display: flex;
  flex-direction: column;
  padding-top: 4px;
}}
.cv-ed-contact-row {{
  display: flex;
  justify-content: flex-start;
  align-items: center;
  gap: 12px;
  padding: 5px 0;
  font-size: 11px;
  color: #333333;
  text-align: left;
}}
.cv-ed-contact-val {{
  flex: 1 1 auto;
  padding-bottom: 5px;
  border-bottom: 1px solid #444444;
  word-break: break-word;
}}
.cv-ed-contact-row:last-child .cv-ed-contact-val {{
  border-bottom: none;
  padding-bottom: 0;
}}
.cv-ico {{ width: 14px; height: 14px; color: #111111; flex-shrink: 0; margin-bottom: 4px; }}
.cv-ed-contact-row:last-child .cv-ico {{ margin-bottom: 0; }}
.cv-ed-grid {{
  display: grid;
  grid-template-columns: 62% 33%;
  gap: 5%;
  margin-top: 26px;
  align-items: start;
}}
.cv-ed-right .cv-photo {{
  display: block;
  width: 100%;
  max-width: 165px;
  aspect-ratio: 4 / 4.4;
  height: auto;
  object-fit: cover;
  margin: 0 auto 20px;
  border-radius: 0px;
}}
.tpl-modern_editorial .cv-sec {{ margin-bottom: 20px; }}
.tpl-modern_editorial .cv-ed-left .cv-sec h2 {{
  margin: 0 0 12px;
  font-size: 12.5px;
  font-weight: 800;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: #111111;
  border-bottom: 1px solid #111111;
  padding-bottom: 5px;
}}
.tpl-modern_editorial .cv-ed-left .cv-sec-summary h2 {{
  border-bottom: none;
  padding-bottom: 0;
  margin-bottom: 10px;
}}
.tpl-modern_editorial .cv-ed-right .cv-sec h2 {{
  margin: 0 0 10px;
  font-size: 12.5px;
  font-weight: 800;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: #111111;
  border-bottom: none;
  padding-bottom: 0;
  display: flex;
  align-items: center;
  gap: 10px;
}}
.tpl-modern_editorial .cv-ed-right .cv-sec h2::after {{
  content: "";
  flex: 1 1 auto;
  height: 1px;
  background: #444444;
}}
.tpl-modern_editorial .cv-sec-summary .cv-summary {{
  border-left: 1.5px solid #9CA3AF;
  padding-left: 14px;
  color: #4B5563;
  font-size: 11px;
  line-height: 1.58;
  margin: 0;
}}
.tpl-modern_editorial .cv-item {{ margin-bottom: 14px; }}
.tpl-modern_editorial .cv-item-head strong {{
  text-transform: uppercase;
  font-size: 11.5px;
  font-weight: 800;
  letter-spacing: 0.03em;
  color: #111111;
}}
.tpl-modern_editorial .cv-item-sub,
.tpl-modern_editorial .cv-item-org {{
  font-style: normal;
  font-size: 11px;
  font-weight: 600;
  color: #222222;
  margin: 2px 0 5px;
}}
.tpl-modern_editorial .cv-bullets {{
  margin: 5px 0 0 16px;
  padding: 0;
}}
.tpl-modern_editorial .cv-bullets li {{
  margin-bottom: 3px;
  font-size: 10.5px;
  line-height: 1.52;
  color: #4B5563;
}}
.cv-ed-skill-group {{ margin-bottom: 11px; page-break-inside: avoid; }}
.cv-ed-skill-cat {{ font-size: 11px; font-weight: 700; color: #111111; margin-bottom: 4px; }}
.cv-skill-bullets {{ margin-top: 2px; }}

/* Estilos compartidos + ATS Harvard + Ejecutivo */
.cv-head {{
  display: flex; justify-content: space-between; align-items: center; gap: 14px;
  padding-bottom: 10px; margin-bottom: 13px;
  border-bottom: 2px solid {accent};
}}
.cv-head h1 {{ margin: 0; font-size: 20pt; letter-spacing: -0.02em; color: {accent}; font-weight: 800; }}
.cv-headline {{ margin-top: 3px; font-size: 10pt; color: #374151; font-weight: 600; }}
.cv-contact {{ margin-top: 5px; font-size: 8.6pt; color: #4B5563; }}
.cv-sec {{ margin-bottom: 14px; page-break-inside: avoid; }}
.cv-sec h2 {{
  margin: 0 0 7px; font-size: 9.8pt; text-transform: uppercase; letter-spacing: 0.11em;
  color: {accent}; border-bottom: 1px solid #E5E7EB; padding-bottom: 3px; font-weight: 800;
}}
.cv-summary, .cv-detail {{ margin: 0 0 4px; color: #374151; }}
.cv-item {{ margin-bottom: 10px; page-break-inside: avoid; }}
.cv-item-compact {{ margin-bottom: 6px; }}
.cv-item-head {{ display: flex; justify-content: space-between; align-items: baseline; gap: 10px; }}
.cv-item-head strong {{ font-size: 9.6pt; color: #111827; }}
.cv-item-org {{ font-size: 9pt; font-weight: 600; color: #374151; margin-top: 1px; }}
.cv-date {{ font-size: 8.4pt; color: #4B5563; white-space: nowrap; }}
.cv-item-sub {{ font-size: 8.8pt; color: #4B5563; margin-top: 1.5px; }}
.cv-bullets {{ margin: 4px 0 0 15px; padding: 0; }}
.cv-bullets li {{ margin-bottom: 2.5px; color: #374151; }}
.cv-skill-row, .cv-lang-row {{ margin-bottom: 3.5px; font-size: 9pt; color: #374151; }}
.cv-lang-lvl {{ color: #6B7280; }}
.cv-exec-grid {{ display: grid; grid-template-columns: 32% 1fr; gap: 18px; align-items: start; }}
.cv-exec-side {{ background: #F8FAFC; padding: 14px 12px; border-radius: 6px; border-left: 3.5px solid {accent}; }}
.cv-exec-side .cv-photo {{ display: block; margin: 0 auto 12px; width: 92px; height: 92px; border-radius: 50%; }}
.cv-side-contact {{ margin-bottom: 12px; }}
.cv-side-contact h2 {{ margin: 0 0 5px; font-size: 9.3pt; text-transform: uppercase; color: {accent}; letter-spacing: 0.08em; }}
.cv-side-line {{ font-size: 8.4pt; color: #374151; margin-bottom: 3px; word-break: break-word; }}
.cv-exec-main .cv-head {{ flex-direction: column; align-items: flex-start; gap: 2px; border-bottom: 2px solid {accent}; padding-bottom: 8px; margin-bottom: 10px; }}
"""
    return (
        "<!DOCTYPE html><html lang='es'><head><meta charset='utf-8'/>"
        f"<title>{full_name} - CV</title><style>{css}</style></head>"
        f"<body><div class='cv-sheet tpl-{template}'>{body_inner}</div></body></html>"
    )


def sanitize_raw_cv_html(raw_html: str) -> str:
    """Garantiza que ningún HTML enviado a printToPdf contenga <script>, handlers on* o recursos externos."""
    txt = str(raw_html or "")
    txt = re.sub(r"<\s*script\b[^>]*>.*?<\s*/\s*script\s*>", "", txt, flags=re.IGNORECASE | re.DOTALL)
    txt = re.sub(r"\bon[a-z]+\s*=\s*(['\"]).*?\1", "", txt, flags=re.IGNORECASE | re.DOTALL)
    txt = re.sub(r"<(iframe|object|embed|link|meta|base)[^>]*>.*?</\1>", "", txt, flags=re.IGNORECASE | re.DOTALL)
    txt = re.sub(r"<(iframe|object|embed|link|meta|base)[^>]*/?>", "", txt, flags=re.IGNORECASE)
    txt = re.sub(r"@import\b[^;]*;", "", txt, flags=re.IGNORECASE)
    txt = re.sub(r"\b(src|href)\s*=\s*(['\"])?\s*(?:https?:|file:|javascript:)[^'\"\s>]*\2?", "", txt, flags=re.IGNORECASE)
    txt = re.sub(r"\bon[a-z]+\s*=\s*(?:\"[^\"]*\"|'[^']*'|[^\s>]+)", "", txt, flags=re.IGNORECASE)
    txt = re.sub(r"javascript\s*:", "", txt, flags=re.IGNORECASE)
    return txt


def export_cv_pdf_file(html_content: str, dest_path: Path | str, *, timeout_ms: int = 15000) -> dict[str, Any]:
    """Renderiza HTML limpio en un QWebEnginePage offscreen aislado y exporta PDF vectorial A4 vía printToPdf."""
    target = Path(dest_path).resolve()
    if target.suffix.lower() != ".pdf":
        target = target.with_suffix(".pdf")
    target.parent.mkdir(parents=True, exist_ok=True)
    safe_html = sanitize_raw_cv_html(html_content)

    ui_dir = _resolve_ui_dir()
    profile = QWebEngineProfile()
    interceptor = LocalOnlyUrlInterceptor(ui_dir, profile)
    profile.setUrlRequestInterceptor(interceptor)
    page = QWebEnginePage(profile)
    page.settings().setAttribute(QWebEngineSettings.WebAttribute.JavascriptEnabled, False)
    page.settings().setAttribute(QWebEngineSettings.WebAttribute.LocalContentCanAccessRemoteUrls, False)
    result: dict[str, Any] = {"ok": False, "error": "Timeout exportando PDF."}
    loop = QEventLoop()

    def _on_pdf_done(path_str: str, success: bool) -> None:
        result["ok"] = bool(success)
        result["path"] = path_str
        if not success:
            result["error"] = "Chromium printToPdf no pudo generar el archivo PDF."
        if loop.isRunning():
            loop.quit()

    def _on_load_finished(ok: bool) -> None:
        if not ok:
            result["error"] = "No se pudo cargar el documento HTML del CV."
            if loop.isRunning():
                loop.quit()
            return
        layout = QPageLayout(
            QPageSize(QPageSize.PageSizeId.A4),
            QPageLayout.Orientation.Portrait,
            QMarginsF(0, 0, 0, 0),
            QPageLayout.Unit.Millimeter,
        )
        page.printToPdf(str(target), layout)

    page.pdfPrintingFinished.connect(_on_pdf_done)
    page.loadFinished.connect(_on_load_finished)
    ui_base_url = QUrl.fromLocalFile(str(ui_dir) + "/")
    page.setHtml(safe_html, ui_base_url)
    QTimer.singleShot(timeout_ms, loop.quit)
    loop.exec()

    page.destroyed.connect(profile.deleteLater)
    page.deleteLater()

    if not result.get("ok") or not target.is_file() or target.stat().st_size < 100:
        raise SecurityViolationError("PDF_EXPORT_FAILED", str(result.get("error") or "Error generando PDF."))
    header = target.read_bytes()[:5]
    if header != b"%PDF-":
        raise SecurityViolationError("PDF_EXPORT_FAILED", "El archivo generado no tiene cabecera PDF válida.")
    return {"path": str(target), "size_bytes": target.stat().st_size}


def _docx_p(text: str, *, bold: bool = False, italic: bool = False, size_half_pt: int = 20, color_hex: str = "111827", space_after: int = 80, border_bottom: bool = False) -> str:
    clean_txt = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", str(text or ""))
    esc = xml_escape(clean_txt)
    ppr_parts = [f"<w:spacing w:after='{space_after}' w:line='260' w:lineRule='auto'/>"]
    if border_bottom:
        ppr_parts.append(f"<w:pBdr><w:bottom w:val='single' w:sz='6' w:space='2' w:color='{color_hex}'/></w:pBdr>")
    rpr_parts = [
        f"<w:sz w:val='{size_half_pt}'/>",
        f"<w:szCs w:val='{size_half_pt}'/>",
        f"<w:color w:val='{color_hex}'/>",
        "<w:rFonts w:ascii='Calibri' w:hAnsi='Calibri'/>",
    ]
    if bold:
        rpr_parts.append("<w:b/>")
    if italic:
        rpr_parts.append("<w:i/>")
    return f"<w:p><w:pPr>{''.join(ppr_parts)}</w:pPr><w:r><w:rPr>{''.join(rpr_parts)}</w:rPr><w:t xml:space='preserve'>{esc}</w:t></w:r></w:p>"


def export_cv_docx_file(cv_data: dict[str, Any], dest_path: Path | str) -> dict[str, Any]:
    """Exporta un archivo .docx limpio y editable (generador OOXML nativo sin ítems vacíos)."""
    target = Path(dest_path).resolve()
    if target.suffix.lower() != ".docx":
        target = target.with_suffix(".docx")
    target.parent.mkdir(parents=True, exist_ok=True)

    accent_hex = _safe_accent(cv_data.get("accent_color")).lstrip("#")
    full_name = _plain_clean(cv_data.get("full_name") or "Tu Nombre", 120)
    headline = _plain_clean(cv_data.get("headline") or "", 180)
    contact_parts = [
        _plain_clean(cv_data.get("email"), 140),
        _plain_clean(cv_data.get("phone"), 60),
        _plain_clean(cv_data.get("location"), 120),
        *[
            _plain_clean(f"{lk.get('label')}: {lk.get('url')}" if lk.get("label") and lk.get("url") else (lk.get("url") or lk.get("label") or ""), 200)
            for lk in (cv_data.get("links") or [])
            if isinstance(lk, dict)
        ],
    ]
    contact_line = "  |  ".join(p for p in contact_parts if p)
    order = [s for s in (cv_data.get("section_order") or DEFAULT_CV_SECTION_ORDER) if s in CV_SECTIONS_ENUM]

    paras: list[str] = [
        _docx_p(full_name, bold=True, size_half_pt=36, color_hex=accent_hex, space_after=40),
    ]
    if headline:
        paras.append(_docx_p(headline, bold=True, size_half_pt=22, color_hex="374151", space_after=40))
    if contact_line:
        paras.append(_docx_p(contact_line, size_half_pt=18, color_hex="4B5563", space_after=140, border_bottom=True))

    for sec_id in order:
        if sec_id == "summary" and _plain_clean(cv_data.get("summary")):
            paras.append(_docx_p("RESUMEN PROFESIONAL", bold=True, size_half_pt=21, color_hex=accent_hex, space_after=60, border_bottom=True))
            paras.append(_docx_p(_plain_clean(cv_data.get("summary"), 2000), space_after=120))
        elif sec_id == "experience":
            exps = [it for it in (cv_data.get("experience") or []) if is_cv_item_renderable("experience", it)]
            if exps:
                paras.append(_docx_p("EXPERIENCIA LABORAL", bold=True, size_half_pt=21, color_hex=accent_hex, space_after=60, border_bottom=True))
                for it in exps:
                    dates = _format_dates_plain(it)
                    loc = _plain_clean(it.get("location"), 100)
                    head_txt = " — ".join(p for p in [_plain_clean(it.get("role"), 160), _plain_clean(it.get("company"), 140)] if p)
                    meta = " · ".join(p for p in [dates, loc] if p)
                    paras.append(_docx_p(f"{head_txt} ({meta})" if meta else head_txt, bold=True, space_after=30))
                    for ln in str(it.get("bullets") or "").splitlines():
                        clean_ln = _plain_clean(ln.strip().lstrip("•-* "), 600)
                        if clean_ln:
                            paras.append(_docx_p(f"• {clean_ln}", size_half_pt=19, space_after=30))
        elif sec_id == "education":
            edus = [it for it in (cv_data.get("education") or []) if is_cv_item_renderable("education", it)]
            if edus:
                paras.append(_docx_p("EDUCACIÓN", bold=True, size_half_pt=21, color_hex=accent_hex, space_after=60, border_bottom=True))
                for it in edus:
                    dates = _format_dates_plain(it)
                    head_txt = " — ".join(p for p in [_plain_clean(it.get("degree"), 160), _plain_clean(it.get("institution"), 140)] if p)
                    paras.append(_docx_p(f"{head_txt} ({dates})" if dates else head_txt, bold=True, space_after=30))
                    if _plain_clean(it.get("details")):
                        paras.append(_docx_p(_plain_clean(it.get("details"), 1200), italic=True, size_half_pt=19, space_after=60))
        elif sec_id == "projects":
            prjs = [it for it in (cv_data.get("projects") or []) if is_cv_item_renderable("projects", it)]
            if prjs:
                paras.append(_docx_p("PROYECTOS", bold=True, size_half_pt=21, color_hex=accent_hex, space_after=60, border_bottom=True))
                for it in prjs:
                    dt = "Actualidad" if it.get("is_current") and not _plain_clean(it.get("date")) else _plain_clean(it.get("date"), 40)
                    paras.append(_docx_p(f"{_plain_clean(it.get('name'), 160)}" + (f" ({dt})" if dt else ""), bold=True, space_after=30))
                    for ln in str(it.get("description") or "").splitlines():
                        clean_ln = _plain_clean(ln.strip().lstrip("•-* "), 600)
                        if clean_ln:
                            paras.append(_docx_p(f"• {clean_ln}", size_half_pt=19, space_after=30))
        elif sec_id == "certifications":
            certs = [it for it in (cv_data.get("certifications") or []) if is_cv_item_renderable("certifications", it)]
            if certs:
                paras.append(_docx_p("CURSOS Y CERTIFICACIONES", bold=True, size_half_pt=21, color_hex=accent_hex, space_after=60, border_bottom=True))
                for it in certs:
                    dt = _plain_clean(it.get("date"), 40)
                    head_txt = " — ".join(p for p in [_plain_clean(it.get("name"), 160), _plain_clean(it.get("issuer"), 120)] if p)
                    paras.append(_docx_p(f"{head_txt} ({dt})" if dt else head_txt, space_after=40))
        elif sec_id == "skills":
            sks = [it for it in (cv_data.get("skills") or []) if is_cv_item_renderable("skills", it)]
            if sks:
                paras.append(_docx_p("HABILIDADES", bold=True, size_half_pt=21, color_hex=accent_hex, space_after=60, border_bottom=True))
                for it in sks:
                    paras.append(_docx_p(f"{_plain_clean(it.get('category') or 'General', 80)}: {_plain_clean(it.get('items'), 600)}", space_after=40))
        elif sec_id == "languages":
            langs_raw = [it for it in (cv_data.get("languages") or []) if is_cv_item_renderable("languages", it)]
            if langs_raw:
                paras.append(_docx_p("IDIOMAS", bold=True, size_half_pt=21, color_hex=accent_hex, space_after=60, border_bottom=True))
                langs = " · ".join(
                    f"{_plain_clean(it.get('name'), 60)} ({_plain_clean(it.get('level'), 60)})" if _plain_clean(it.get("level")) else _plain_clean(it.get("name"), 60)
                    for it in langs_raw
                )
                if langs:
                    paras.append(_docx_p(langs, space_after=60))

    doc_xml = (
        "<?xml version='1.0' encoding='UTF-8' standalone='yes'?>"
        "<w:document xmlns:w='http://schemas.openxmlformats.org/wordprocessingml/2006/main'>"
        "<w:body>"
        + "".join(paras)
        + "<w:sectPr><w:pgSz w:w='11906' w:h='16838'/><w:pgMar w:top='800' w:right='900' w:bottom='800' w:left='900'/></w:sectPr>"
        "</w:body></w:document>"
    )
    content_types = (
        "<?xml version='1.0' encoding='UTF-8' standalone='yes'?>"
        "<Types xmlns='http://schemas.openxmlformats.org/package/2006/content-types'>"
        "<Default Extension='rels' ContentType='application/vnd.openxmlformats-package.relationships+xml'/>"
        "<Default Extension='xml' ContentType='application/xml'/>"
        "<Override PartName='/word/document.xml' ContentType='application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml'/>"
        "</Types>"
    )
    rels_xml = (
        "<?xml version='1.0' encoding='UTF-8' standalone='yes'?>"
        "<Relationships xmlns='http://schemas.openxmlformats.org/package/2006/relationships'>"
        "<Relationship Id='rId1' Type='http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument' Target='word/document.xml'/>"
        "</Relationships>"
    )

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types.encode("utf-8"))
        zf.writestr("_rels/.rels", rels_xml.encode("utf-8"))
        zf.writestr("word/document.xml", doc_xml.encode("utf-8"))

    tmp = target.with_suffix(".docx.tmp")
    tmp.write_bytes(buf.getvalue())
    os.replace(tmp, target)
    return {"path": str(target), "size_bytes": target.stat().st_size}
