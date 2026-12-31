"""Tests exhaustivos para Prompt 3: Importador Bancario Offline, Bóveda Documental, Sinergias y Retrocompatibilidad."""

from __future__ import annotations

import json
import zlib
from pathlib import Path

import openpyxl
import pytest

from core.bridge import AegisBridge
from core.importers.bank_importers import (
    apply_categorization_rules,
    build_import_preview,
    parse_amount_to_cents,
    parse_bank_file,
    parse_date_to_iso,
)
from core.paths import AppPaths
from core.security import SecurityViolationError, detect_vault_doc_mime_by_magic
from core.storage import LocalJsonBackend


def _make_bridge(tmp_path: Path) -> tuple[AegisBridge, LocalJsonBackend, AppPaths]:
    paths = AppPaths.create(tmp_path, skip_legacy_migration=True)
    storage = LocalJsonBackend(paths, clean_seed=True)
    storage.initialize()
    bridge = AegisBridge(storage=storage, window=None, fresh_test_mode=True)
    return bridge, storage, paths


def _dispatch(bridge: AegisBridge, action: str, payload: dict) -> dict:
    raw = bridge.dispatch(action, json.dumps(payload, ensure_ascii=False))
    parsed = json.loads(raw)
    return parsed


def _make_minimal_pdf(lines: list[str]) -> bytes:
    """Genera un PDF mínimo válido 100% offline con flujo FlateDecode y operadores Tj."""
    ops = ["BT", "/F1 10 Tf"]
    for ln in lines:
        esc = ln.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
        ops.append(f"({esc}) Tj T*")
    ops.append("ET")
    stream_raw = zlib.compress("\n".join(ops).encode("latin-1"))
    return (
        b"%PDF-1.4\n1 0 obj\n<< /Length "
        + str(len(stream_raw)).encode("ascii")
        + b" /Filter /FlateDecode >>\nstream\n"
        + stream_raw
        + b"\nendstream\nendobj\n%%EOF\n"
    )


class TestBankImporters:
    def test_parsers_dates_and_amounts(self) -> None:
        assert parse_date_to_iso("14/03/2026") == "2026-03-14"
        assert parse_date_to_iso("2026-03-14 09:30:00") == "2026-03-14"
        assert parse_date_to_iso("5 mar 2026") == "2026-03-05"
        assert parse_amount_to_cents("-1.234,56") == -123456
        assert parse_amount_to_cents("$ 12.500,00") == 1250000
        assert parse_amount_to_cents("(450.25)") == -45025

    def test_csv_xlsx_and_pdf_parsing_with_duplicates_and_rules(self, tmp_path: Path) -> None:
        # 1) CSV con separador ;
        csv_path = tmp_path / "resumen_mp.csv"
        csv_path.write_text(
            "Fecha;Descripción;Monto\n"
            "10/11/2026;YPF Estación Centro;-18.500,00\n"
            "11/11/2026;Transferencia Sueldo;450.000,00\n"
            "12/11/2026;Netflix Argentina;-12.000,50\n",
            encoding="utf-8",
        )
        parsed_csv = parse_bank_file(csv_path)
        assert parsed_csv["file_type"] == "csv"
        assert parsed_csv["delimiter"] == ";"
        assert len(parsed_csv["raw_rows"]) == 3

        existing_txs = [
            {"id": "tx-old-1", "date": "2026-11-12", "kind": "expense", "amount_cents": 1200050, "deleted_at": None}
        ]
        user_rules = [
            {"id": "r-ypf", "pattern": "YPF", "match_type": "contains", "category": "survival", "kind": "any", "active": True}
        ]
        pv = build_import_preview(
            parsed_csv["headers"],
            parsed_csv["raw_rows"],
            mapping=parsed_csv["suggested_mapping"],
            existing_transactions=existing_txs,
            rules=user_rules,
        )
        assert pv["summary"]["total_parsed"] == 3
        assert pv["summary"]["duplicates_count"] == 1
        assert pv["summary"]["selected_count"] == 2
        assert pv["rows"][0]["category"] == "survival"
        assert pv["rows"][0]["matched_rule_id"] == "r-ypf"
        assert pv["rows"][2]["is_duplicate"] is True
        assert pv["rows"][2]["selected"] is False

        # 2) XLSX con openpyxl
        xlsx_path = tmp_path / "banco.xlsx"
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.append(["Fecha", "Concepto", "Débito", "Crédito"])
        ws.append(["2026-11-15", "Compra Supermercado", 25000.0, None])
        ws.append(["2026-11-16", "Cobro Freelance", None, 120000.0])
        wb.save(xlsx_path)
        parsed_xlsx = parse_bank_file(xlsx_path)
        assert parsed_xlsx["file_type"] == "xlsx"
        pv_xlsx = build_import_preview(
            parsed_xlsx["headers"],
            parsed_xlsx["raw_rows"],
            mapping=parsed_xlsx["suggested_mapping"],
        )
        assert len(pv_xlsx["rows"]) == 2
        assert pv_xlsx["rows"][0]["kind"] == "expense"
        assert pv_xlsx["rows"][0]["amount_cents"] == 2500000
        assert pv_xlsx["rows"][1]["kind"] == "income"
        assert pv_xlsx["rows"][1]["amount_cents"] == 12000000

        # 3) PDF simple offline
        pdf_path = tmp_path / "resumen.pdf"
        pdf_path.write_bytes(
            _make_minimal_pdf([
                "RESUMEN DE CUENTA",
                "18/11/2026 YPF RUTA 9 -22.300,00",
                "19/11/2026 ACREDITACION HABERES 300.000,00",
            ])
        )
        parsed_pdf = parse_bank_file(pdf_path)
        assert parsed_pdf["file_type"] == "pdf"
        pv_pdf = build_import_preview(parsed_pdf["headers"], parsed_pdf["raw_rows"], rules=user_rules)
        assert len(pv_pdf["rows"]) == 2
        assert pv_pdf["rows"][0]["amount_cents"] == 2230000
        assert pv_pdf["rows"][0]["category"] == "survival"

    def test_bridge_bank_rules_templates_and_apply(self, tmp_path: Path) -> None:
        bridge, storage, _ = _make_bridge(tmp_path)
        r_rule = _dispatch(bridge, "treasury.bank_rule.save", {"pattern": "YPF", "category": "survival"})
        assert r_rule["ok"] is True
        r_tpl = _dispatch(
            bridge,
            "treasury.bank_template.save",
            {"name": "Mercado Pago", "delimiter": ";", "date_col": "Fecha", "desc_col": "Descripción", "amount_col": "Monto"},
        )
        assert r_tpl["ok"] is True

        rows = [
            {"date": "2026-11-20", "concept": "YPF Nafta", "kind": "expense", "amount_cents": 1500000, "category": "survival", "selected": True},
            {"date": "2026-11-21", "concept": "Sueldo", "kind": "income", "amount_cents": 50000000, "category": "salary", "selected": True},
        ]
        res1 = _dispatch(bridge, "treasury.bank_import.apply", {"rows": rows})
        assert res1["ok"] is True
        assert res1["data"]["imported_count"] == 2
        # Segunda aplicación idempotente omite duplicados
        res2 = _dispatch(bridge, "treasury.bank_import.apply", {"rows": rows})
        assert res2["ok"] is True
        assert res2["data"]["imported_count"] == 0
        assert res2["data"]["skipped_duplicates"] == 2


class TestVaultDocsAndBackups:
    def test_magic_byte_validation(self) -> None:
        assert detect_vault_doc_mime_by_magic(b"%PDF-1.7\n1 0 obj\n") == ("application/pdf", ".pdf")
        assert detect_vault_doc_mime_by_magic(b"\x89PNG\r\n\x1a\n" + b"\x00" * 16) == ("image/png", ".png")
        assert detect_vault_doc_mime_by_magic(b"\xff\xd8\xff\xe0" + b"\x00" * 16) == ("image/jpeg", ".jpg")
        with pytest.raises(SecurityViolationError):
            detect_vault_doc_mime_by_magic(b"<svg xmlns='http://www.w3.org/2000/svg'></svg>")
        with pytest.raises(SecurityViolationError):
            detect_vault_doc_mime_by_magic(b"MZ\x90\x00not a pdf executable")

    def test_vault_docs_crud_backup_apexvault_mirror_and_orphan_cleanup(self, tmp_path: Path) -> None:
        bridge, storage, paths = _make_bridge(tmp_path)
        ref_file = paths.vault_docs_dir / "vdoc-keep01.pdf"
        ref_file.write_bytes(b"%PDF-1.4\nkeep\n%%EOF\n")
        orphan_file = paths.vault_docs_dir / "vdoc-orphan99.pdf"
        orphan_file.write_bytes(b"%PDF-1.4\norphan\n%%EOF\n")

        saved = _dispatch(
            bridge,
            "vault.doc.save",
            {
                "title": "Garantía Notebook",
                "category": "Garantía / Factura",
                "doc_number": "FAC-0001-9988",
                "expires_at": "2026-12-15",
                "attachment_rel": "vault_docs/vdoc-keep01.pdf",
                "attachment_name": "factura.pdf",
                "attachment_mime": "application/pdf",
            },
        )
        assert saved["ok"] is True
        doc_id = saved["data"]["document"]["id"]

        # Auditoría detecta solo el huérfano y conserva el referenciado
        scan = _dispatch(bridge, "data.audit.scan", {})
        assert scan["ok"] is True
        orphan_rels = [o["rel_path"] for o in scan["data"]["audit"]["orphan_attachments"]]
        assert "vault_docs/vdoc-orphan99.pdf" in orphan_rels
        assert "vault_docs/vdoc-keep01.pdf" not in orphan_rels

        clean = _dispatch(bridge, "data.audit.cleanup_orphans", {})
        assert clean["ok"] is True
        assert clean["data"]["cleaned"]["removed_count"] == 1
        assert not orphan_file.exists()
        assert ref_file.exists()

        # Backup diario incluye vault_docs/
        daily = storage.ensure_daily_rotating_backup(date_key="2026-12-01", force=True)
        assert (paths.backups_dir / "2026-12-01" / "vault_docs" / "vdoc-keep01.pdf").is_file()

        # .apexvault incluye y restaura vault_docs/
        vault_out = tmp_path / "export.apexvault"
        storage.export_apexvault(vault_out, "clave-segura-123")
        ref_file.unlink()
        assert not ref_file.exists()
        storage.restore_apexvault(vault_out, "clave-segura-123")
        assert ref_file.is_file()

        # Borrado del registro documental
        del_res = _dispatch(bridge, "vault.doc.delete", {"id": doc_id})
        assert del_res["ok"] is True


class TestSynergiesAndCompatibility:
    def test_auto_fed_habits_and_linked_platform(self, tmp_path: Path) -> None:
        bridge, storage, _ = _make_bridge(tmp_path)
        t_res = _dispatch(
            bridge,
            "task.create",
            {
                "title": "Leer o ver anime diario",
                "category": "habit",
                "difficulty": "low",
                "attribute": "intellect",
                "auto_trigger": {"enabled": True, "source": "entertainment", "category": "anime", "threshold": 1},
            },
        )
        assert t_res["ok"] is True
        hid = t_res["data"]["task"]["id"]

        # Categoría distinta no dispara
        ev_miss = _dispatch(bridge, "habits.trigger.evaluate", {"source": "entertainment", "category": "movie", "value": 1})
        assert ev_miss["ok"] is True
        assert ev_miss["data"]["triggered_habits"] == []

        # Categoría coincidente sí dispara y tilda el hábito hoy
        ev_hit = _dispatch(bridge, "habits.trigger.evaluate", {"source": "entertainment", "category": "anime", "value": 1})
        assert ev_hit["ok"] is True
        assert len(ev_hit["data"]["triggered_habits"]) == 1
        assert ev_hit["data"]["triggered_habits"][0]["id"] == hid

        # Segunda evaluación el mismo día es idempotente
        ev_again = _dispatch(bridge, "habits.trigger.evaluate", {"source": "entertainment", "category": "anime", "value": 1})
        assert ev_again["data"]["triggered_habits"] == []

        # Suscripción con linked_platform persiste correctamente
        ob_res = _dispatch(
            bridge,
            "treasury.obligation.save",
            {
                "name": "Crunchyroll Mega Fan",
                "category": "suscripcion",
                "due_day": 10,
                "amount_cents": 920949,
                "linked_platform": "Crunchyroll",
            },
        )
        assert ob_res["ok"] is True
        assert ob_res["data"]["obligation"]["linked_platform"] == "Crunchyroll"

    def test_forward_and_backward_compatibility_never_quarantines_extra_fields(self, tmp_path: Path) -> None:
        bridge, storage, paths = _make_bridge(tmp_path)
        # Al guardar sin documentos/plantillas/reglas, no se inyectan claves nuevas vacías
        raw_disk = json.loads(paths.command_state_file.read_text(encoding="utf-8"))
        assert "vault_documents" not in raw_disk
        assert "bank_import_templates" not in (raw_disk.get("treasury") or {})
        assert "categorization_rules" not in (raw_disk.get("treasury") or {})

        # Simular un archivo escrito por una versión futura con clave desconocida:
        # load_command_state NO debe aislarlo ni perder transacciones del usuario!
        _dispatch(
            bridge,
            "treasury.save_tx",
            {"kind": "expense", "amount_cents": 50000, "category": "general", "concept": "Compra prueba", "date": "2026-12-01"},
        )
        disk_with_future_key = json.loads(paths.command_state_file.read_text(encoding="utf-8"))
        disk_with_future_key["future_v99_feature"] = {"enabled": True}
        paths.command_state_file.write_text(json.dumps(disk_with_future_key, ensure_ascii=False), encoding="utf-8")

        storage2 = LocalJsonBackend(paths, clean_seed=True)
        loaded = storage2.load_command_state()
        assert len(loaded["treasury"]["transactions"]) == 1
        assert loaded["treasury"]["transactions"][0]["concept"] == "Compra prueba"
        assert list(paths.base_dir.glob("*.corrupt-*")) == []

    def test_ui_regression_guards(self) -> None:
        root = Path(__file__).resolve().parent.parent
        treasury_js = (root / "ui" / "js" / "modules" / "treasury.js").read_text(encoding="utf-8")
        assert "_ledgerGroupByCategory" not in treasury_js
        command_js = (root / "ui" / "js" / "modules" / "command.js").read_text(encoding="utf-8")
        assert "!isTaskDone(" not in command_js
        import re as _re
        vnext_css = (root / "ui" / "vnext.css").read_text(encoding="utf-8")
        vnext_no_comments = _re.sub(r"/\*.*?\*/", "", vnext_css, flags=_re.DOTALL)
        assert "backdrop-filter: blur" not in vnext_no_comments
