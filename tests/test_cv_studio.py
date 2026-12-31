"""Tests integrales del Constructor de CV (persistencia, versiones, PDF vectorial A4, DOCX y .apexvault)."""

from __future__ import annotations

import json
import sys
import zipfile
from pathlib import Path

from PySide6.QtWidgets import QApplication

from core.bridge import AegisBridge
from core.cv_export import (
    build_cv_print_html,
    export_cv_docx_file,
    export_cv_pdf_file,
    resolve_cv_version_data,
)
from core.paths import AppPaths
from core.storage import LocalJsonBackend


def _sample_cv_studio() -> dict:
    return {
        "active_version_id": "cv-tech",
        "master_profile": {
            "full_name": "Martín Echeverría",
            "headline": "Ingeniero de Datos & Backend Python",
            "email": "martin.echeverria@example.com",
            "phone": "+54 9 11 4567-8901",
            "location": "Buenos Aires, Argentina",
            "links": [{"id": "lk1", "label": "GitHub", "url": "github.com/mecheverria"}],
            "photo_b64": "",
            "summary": "Diseñé pipelines analíticos y APIs resilientes reduciendo latencias un 42% en producción.",
            "education": [
                {
                    "id": "edu-1",
                    "institution": "Universidad de Buenos Aires",
                    "degree": "Licenciatura en Ciencias de Datos",
                    "start_date": "2020",
                    "end_date": "2025",
                    "location": "CABA",
                    "details": "Promedio 8.9/10",
                }
            ],
            "experience": [
                {
                    "id": "exp-1",
                    "company": "Nube Sur SRL",
                    "role": "Backend Python Developer",
                    "start_date": "2023-04",
                    "end_date": "Actualidad",
                    "location": "Remoto",
                    "bullets": "Optimicé procesos ETL reduciendo costos de cómputo en 35%.\nImplementé cifrado AES-256-GCM en respaldos offline.",
                },
                {
                    "id": "exp-2",
                    "company": "Comercio Local",
                    "role": "Soporte IT",
                    "start_date": "2021-01",
                    "end_date": "2022-12",
                    "location": "CABA",
                    "bullets": "Administré redes internas y estaciones de trabajo.",
                },
            ],
            "projects": [
                {
                    "id": "prj-1",
                    "name": "Apex Personal OS",
                    "role": "Creador",
                    "date": "2026",
                    "url": "apex.local",
                    "description": "Plataforma offline-first de finanzas, productividad y estudio.",
                }
            ],
            "certifications": [
                {"id": "crt-1", "name": "AWS Cloud Practitioner", "issuer": "Amazon", "date": "2025", "credential": "AWS-991"}
            ],
            "skills": [
                {"id": "sk-1", "category": "Lenguajes", "items": "Python, SQL, JavaScript"},
            ],
            "languages": [
                {"id": "lg-1", "name": "Español", "level": "Nativo"},
                {"id": "lg-2", "name": "Inglés", "level": "C1 Avanzado"},
            ],
        },
        "versions": [
            {
                "id": "cv-tech",
                "name": "CV Sistemas / Datos",
                "template": "ats_harvard",
                "accent_color": "#1E3A5F",
                "show_photo": False,
                "show_location": True,
                "section_order": ["summary", "experience", "projects", "education", "skills", "certifications", "languages"],
                "selected_ids": {
                    "education": ["edu-1"],
                    "experience": ["exp-1"],  # excluye exp-2 intencionalmente!
                    "projects": ["prj-1"],
                    "certifications": ["crt-1"],
                    "skills": ["sk-1"],
                    "languages": ["lg-1", "lg-2"],
                },
                "custom_headline": "Senior Data & Python Engineer",
                "custom_summary": "",
                "updated_at": "2026-11-23T15:00:00Z",
            },
            {
                "id": "cv-exec",
                "name": "CV Ejecutivo 2 Col",
                "template": "executive_two_col",
                "accent_color": "#0F766E",
                "show_photo": False,
                "show_location": False,
                "section_order": ["education", "experience", "summary", "skills", "languages", "projects", "certifications"],
                "selected_ids": {
                    "education": ["edu-1"],
                    "experience": ["exp-1", "exp-2"],
                    "projects": [],
                    "certifications": [],
                    "skills": ["sk-1"],
                    "languages": ["lg-1"],
                },
                "custom_headline": "",
                "custom_summary": "Resumen ejecutivo dedicado para esta versión.",
                "updated_at": "2026-11-23T15:05:00Z",
            },
        ],
    }


def test_cv_studio_persistence_versions_filtering_and_order(tmp_path: Path) -> None:
    paths = AppPaths.create(override=tmp_path / "apex_cv")
    storage = LocalJsonBackend(paths, clean_seed=True)
    storage.initialize()
    bridge = AegisBridge(storage)

    cv_data = _sample_cv_studio()
    res = json.loads(bridge.dispatch("cv.save", json.dumps({"cv_studio": cv_data})))
    assert res["ok"] is True

    reloaded = storage.load_command_state()["cv_studio"]
    assert len(reloaded["versions"]) == 2
    assert reloaded["master_profile"]["full_name"] == "Martín Echeverría"

    # Versión 1 filtra exp-2 y aplica custom_headline + orden custom (projects antes de education)
    v1 = resolve_cv_version_data(reloaded, version_id="cv-tech")
    assert v1["headline"] == "Senior Data & Python Engineer"
    assert [e["id"] for e in v1["experience"]] == ["exp-1"]
    html_v1 = build_cv_print_html(v1)
    assert "Nube Sur SRL" in html_v1
    assert "Comercio Local" not in html_v1
    assert html_v1.index("Proyectos") < html_v1.index("Educación")

    # Versión 2 incluye ambas experiencias, oculta ubicación y usa plantilla executive_two_col
    v2 = resolve_cv_version_data(reloaded, version_id="cv-exec")
    assert v2["location"] == ""
    assert len(v2["experience"]) == 2
    assert v2["summary"] == "Resumen ejecutivo dedicado para esta versión."
    html_v2 = build_cv_print_html(v2)
    assert "tpl-executive_two_col" in html_v2
    assert "Comercio Local" in html_v2
    assert "Buenos Aires, Argentina" not in html_v2


def test_cv_export_real_pdf_docx_and_apexvault_roundtrip(tmp_path: Path) -> None:
    _app = QApplication.instance() or QApplication(sys.argv)
    paths = AppPaths.create(override=tmp_path / "apex_cv_exp")
    storage = LocalJsonBackend(paths, clean_seed=True)
    storage.initialize()
    bridge = AegisBridge(storage)

    cv_data = _sample_cv_studio()
    assert json.loads(bridge.dispatch("cv.save", json.dumps({"cv_studio": cv_data})))["ok"] is True

    # 1. Exportar PDF vectorial real vía printToPdf en tmp_path
    pdf_path = tmp_path / "cv_test_a4.pdf"
    res_pdf = json.loads(
        bridge.dispatch(
            "cv.export.pdf",
            json.dumps({"version_id": "cv-tech", "dest_path": str(pdf_path)}),
        )
    )
    assert res_pdf["ok"] is True
    assert pdf_path.is_file()
    pdf_bytes = pdf_path.read_bytes()
    assert pdf_bytes.startswith(b"%PDF-")
    assert len(pdf_bytes) > 2000

    # 2. Exportar DOCX editable real en tmp_path
    docx_path = tmp_path / "cv_test_editable.docx"
    res_docx = json.loads(
        bridge.dispatch(
            "cv.export.docx",
            json.dumps({"version_id": "cv-tech", "dest_path": str(docx_path)}),
        )
    )
    assert res_docx["ok"] is True
    assert docx_path.is_file()
    with zipfile.ZipFile(docx_path, "r") as zf:
        assert "word/document.xml" in zf.namelist()
        xml_txt = zf.read("word/document.xml").decode("utf-8")
        assert "Martín Echeverría" in xml_txt
        assert "Nube Sur SRL" in xml_txt
        assert "Comercio Local" not in xml_txt

    # 3. Roundtrip en bóveda cifrada .apexvault
    vault_path = tmp_path / "cv_backup.apexvault"
    storage.export_apexvault(vault_path, "VaultCvSecret!2026")
    st_wiped = storage.load_command_state()
    st_wiped["cv_studio"]["master_profile"]["full_name"] = "Borrado"
    storage.save_command_state(st_wiped)

    restored = storage.restore_apexvault(vault_path, "VaultCvSecret!2026")
    assert restored["command_state"]["cv_studio"]["master_profile"]["full_name"] == "Martín Echeverría"
    assert len(restored["command_state"]["cv_studio"]["versions"]) == 2


def test_cv_editorial_reordering_date_layout_empty_filter_and_xss(tmp_path: Path) -> None:
    _app = QApplication.instance() or QApplication(sys.argv)
    paths = AppPaths.create(override=tmp_path / "apex_cv_ed")
    storage = LocalJsonBackend(paths, clean_seed=True)
    storage.initialize()
    bridge = AegisBridge(storage)

    cv_data = {
        "active_version_id": "cv-ed",
        "master_profile": {
            "full_name": "Lucía <script>alert(1)</script> Fernández",
            "headline": "Líder de Operaciones",
            "email": "lucia@example.com",
            "phone": "+54 9 11 5555-0000",
            "location": "CABA, Argentina",
            "links": [{"id": "lk1", "label": "LinkedIn", "url": "linkedin.com/in/lfernandez"}],
            "photo_b64": "",
            "summary": "Lideré equipos multidisciplinarios optimizando entregas un 28%.",
            "education": [
                {"id": "edu-empty", "institution": "", "degree": "", "start_date": "", "end_date": "", "is_current": True},
                {"id": "edu-1", "institution": "UBA", "degree": "Lic. Administración", "start_date": "2018", "end_date": "2022"},
            ],
            "experience": [
                {"id": "exp-empty", "company": "", "role": "", "start_date": "", "end_date": "", "is_current": True, "bullets": ""},
                {"id": "exp-b", "company": "Beta Logística", "role": "Coordinadora", "start_date": "2022-01", "end_date": "", "is_current": True, "location": "CABA", "bullets": "Reduje demoras un 22%."},
                {"id": "exp-a", "company": "Alfa Retail", "role": "Analista Jr", "start_date": "2019-05", "end_date": "2021-12", "location": "Remoto", "bullets": "Reportes semanales."},
            ],
            "projects": [],
            "certifications": [],
            "skills": [{"id": "sk-1", "category": "Gestión", "items": "OKRs, Lean, Negociación"}],
            "languages": [{"id": "lg-1", "name": "Español", "level": "Nativo"}],
        },
        "versions": [
            {
                "id": "cv-ed",
                "name": "CV Editorial Moderno",
                "template": "modern_editorial",
                "accent_color": "#111827",
                "show_photo": False,
                "photo_grayscale": True,
                "show_location": True,
                "date_layout": "inline",
                "column_map": {
                    "summary": "left",
                    "experience": "left",
                    "projects": "left",
                    "certifications": "left",
                    "education": "right",
                    "skills": "right",
                    "languages": "right",
                },
                "section_order": ["summary", "experience", "education", "projects", "certifications", "skills", "languages"],
                "selected_ids": {
                    "education": ["edu-empty", "edu-1"],
                    "experience": ["exp-empty", "exp-b", "exp-a"],
                    "projects": [],
                    "certifications": [],
                    "skills": ["sk-1"],
                    "languages": ["lg-1"],
                },
                "custom_headline": "",
                "custom_summary": "",
                "updated_at": "2026-11-23T18:00:00Z",
            }
        ],
    }

    assert json.loads(bridge.dispatch("cv.save", json.dumps({"cv_studio": cv_data})))["ok"] is True

    # 1. Tarjetas vacías filtradas + is_current imprime Actualidad solo en ítem real + escape XSS
    resolved_inline = resolve_cv_version_data(cv_data, "cv-ed")
    assert [e["id"] for e in resolved_inline["experience"]] == ["exp-b", "exp-a"]
    assert [e["id"] for e in resolved_inline["education"]] == ["edu-1"]
    html_inline = build_cv_print_html(resolved_inline)
    assert "tpl-modern_editorial" in html_inline
    assert "cv-ed-header" in html_inline and "cv-ed-grid" in html_inline
    assert "Beta Logística | 2022-01 – Actualidad" in html_inline
    assert "<script>" not in html_inline
    assert "Puesto" not in html_inline

    # 2. Cambiar date_layout a 'stacked' y pasar education a columna izquierda
    cv_data["versions"][0]["date_layout"] = "stacked"
    cv_data["versions"][0]["column_map"]["education"] = "left"
    resolved_stacked = resolve_cv_version_data(cv_data, "cv-ed")
    html_stacked = build_cv_print_html(resolved_stacked)
    assert "<div class='cv-item-org'>Beta Logística</div>" in html_stacked
    left_block = html_stacked.split("<main class='cv-ed-left'>", 1)[1].split("</main>", 1)[0]
    assert "Lic. Administración" in left_block

    # 3. Exportar PDF vectorial real con la plantilla Editorial Moderno
    pdf_path = tmp_path / "cv_editorial.pdf"
    res_pdf = json.loads(bridge.dispatch("cv.export.pdf", json.dumps({"version_id": "cv-ed", "dest_path": str(pdf_path)})))
    assert res_pdf["ok"] is True
    assert pdf_path.read_bytes().startswith(b"%PDF-")

    # 4. DOCX también omite tarjetas vacías
    docx_path = tmp_path / "cv_editorial.docx"
    export_cv_docx_file(resolved_inline, docx_path)
    with zipfile.ZipFile(docx_path, "r") as zf:
        xml_txt = zf.read("word/document.xml").decode("utf-8")
        assert "Beta Logística" in xml_txt
        assert "Puesto" not in xml_txt

    # 5. Pulidos finales Editorial Moderno (barra lateral hoja, nombre en 2 líneas, iconos izquierda, skills/idiomas en viñetas, divisores e iframe aislado)
    assert "cv-ed-edge-bar" in html_inline
    assert "<span class='cv-ed-first'>LUCÍA</span><strong class='cv-ed-last'>" in html_inline
    pos_svg = html_inline.find("<svg class='cv-ico'")
    pos_mail = html_inline.find("<span class='cv-ed-contact-val'>lucia@example.com</span>")
    assert pos_svg != -1 and pos_mail != -1 and pos_svg < pos_mail
    assert "cv-ed-skill-group" in html_inline
    assert "<div class='cv-ed-skill-cat'>Gestión</div>" in html_inline
    assert "<li>OKRs</li><li>Lean</li><li>Negociación</li>" in html_inline
    assert "<ul class='cv-bullets cv-skill-bullets'><li><strong>Español</strong>" in html_inline
    assert ".tpl-modern_editorial .cv-ed-right .cv-sec h2::after" in html_inline
    assert "border-radius: 0px;" in html_inline
    assert "border-left: 1.5px solid #9CA3AF;" in html_inline

    cv_js = Path("ui/js/modules/growth/cv-builder.js").read_text(encoding="utf-8")
    assert "export function buildIsolatedCvHtml(" in cv_js
    assert "sandbox: 'allow-same-origin'" in cv_js
    assert "srcdoc: htmlDoc" in cv_js

