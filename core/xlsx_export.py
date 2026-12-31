"""Generador nativo ligero de libros Excel (.xlsx OOXML) con múltiples hojas y fórmulas reales.

No depende de librerías externas (usa únicamente stdlib zipfile + xml.sax.saxutils),
por lo que funciona de forma idéntica en desarrollo y en binarios empaquetados PyInstaller.
"""

from __future__ import annotations

import io
import zipfile
from typing import Any
from xml.sax.saxutils import escape


def _col_letter(col_idx: int) -> str:
    """Convierte índice 1-based de columna en letra Excel (1->A, 27->AA)."""
    out = ""
    n = int(col_idx)
    while n > 0:
        n, rem = divmod(n - 1, 26)
        out = chr(65 + rem) + out
    return out or "A"


def _cell_ref(row_idx: int, col_idx: int) -> str:
    return f"{_col_letter(col_idx)}{int(row_idx)}"


def _xml_str(val: Any) -> str:
    s = str(val if val is not None else "")
    # Eliminar caracteres de control no válidos en XML 1.0
    cleaned = "".join(ch for ch in s if ch in ("\t", "\n", "\r") or ord(ch) >= 0x20)
    return escape(cleaned)


class _SharedStringsTable:
    """Tabla estándar xl/sharedStrings.xml para compatibilidad 100% con Excel, Calc y Sheets."""

    def __init__(self) -> None:
        self._items: list[str] = []
        self._index: dict[str, int] = {}

    def add(self, text: str) -> int:
        s = str(text)
        existing = self._index.get(s)
        if existing is not None:
            return existing
        idx = len(self._items)
        self._items.append(s)
        self._index[s] = idx
        return idx

    def to_xml(self) -> str:
        count = len(self._items)
        si_parts = [f'<si><t xml:space="preserve">{_xml_str(s)}</t></si>' for s in self._items]
        return (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            f'<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="{count}" uniqueCount="{count}">'
            f"{''.join(si_parts)}"
            "</sst>"
        )


def _build_cell_xml(row_idx: int, col_idx: int, spec: Any, sst: _SharedStringsTable | None = None) -> str:
    ref = _cell_ref(row_idx, col_idx)
    style_idx = 0
    val = spec
    formula: str | None = None

    if isinstance(spec, dict):
        style_idx = int(spec.get("s", 0) or 0)
        formula = spec.get("f")
        val = spec.get("v")

    style_attr = f' s="{style_idx}"' if style_idx else ""

    if formula:
        clean_f = str(formula).lstrip("=")
        cached = ""
        if isinstance(val, (int, float)) and not isinstance(val, bool):
            cached = f"<v>{val}</v>"
        return f'<c r="{ref}"{style_attr}><f>{_xml_str(clean_f)}</f>{cached}</c>'

    if val is None or val == "":
        return f'<c r="{ref}"{style_attr}/>'

    if isinstance(val, bool):
        return f'<c r="{ref}" t="b"{style_attr}><v>{1 if val else 0}</v></c>'

    if isinstance(val, (int, float)):
        return f'<c r="{ref}"{style_attr}><v>{val}</v></c>'

    if sst is not None:
        s_idx = sst.add(str(val))
        return f'<c r="{ref}" t="s"{style_attr}><v>{s_idx}</v></c>'

    return f'<c r="{ref}" t="inlineStr"{style_attr}><is><t xml:space="preserve">{_xml_str(val)}</t></is></c>'


def _build_sheet_xml(
    rows: list[list[Any]],
    col_widths: list[float] | None = None,
    sst: _SharedStringsTable | None = None,
) -> str:
    max_rows = max(1, len(rows))
    max_cols = max((len(r) for r in rows), default=1)
    dim_ref = f"A1:{_cell_ref(max_rows, max(1, max_cols))}"

    cols_xml = ""
    if col_widths:
        parts = [
            f'<col min="{idx}" max="{idx}" width="{w:.1f}" customWidth="1"/>'
            for idx, w in enumerate(col_widths, start=1)
        ]
        cols_xml = f"<cols>{''.join(parts)}</cols>"

    rows_xml_parts: list[str] = []
    for r_idx, row in enumerate(rows, start=1):
        span_attr = f' spans="1:{len(row)}"' if row else ""
        cells = "".join(_build_cell_xml(r_idx, c_idx, cell, sst) for c_idx, cell in enumerate(row, start=1))
        rows_xml_parts.append(f'<row r="{r_idx}"{span_attr}>{cells}</row>')

    return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        f'<dimension ref="{dim_ref}"/>'
        f"{cols_xml}"
        f"<sheetData>{''.join(rows_xml_parts)}</sheetData>"
        "</worksheet>"
    )


def _build_styles_xml() -> str:
    """Estilos OOXML:
    0: Normal
    1: Encabezado tabla (negrita blanco sobre fondo azul oscuro)
    2: Moneda ARS (#,##0.00)
    3: Porcentaje (0.0%)
    4: Fila Totales texto (negrita + relleno gris suave + borde superior)
    5: Fila Totales moneda (negrita + moneda + relleno gris suave + borde superior)
    6: Título de sección (negrita grande)
    7: Porcentaje 2 decimales (0.00%)
    8: Entero con separador (#,##0)
    9: Decimal 2 cifras (#,##0.00)
    10: Subtítulo suave (negrita sobre relleno claro)
    """
    return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        '<numFmts count="5">'
        '<numFmt numFmtId="164" formatCode="$ #,##0.00;-$ #,##0.00;$ 0.00"/>'
        '<numFmt numFmtId="165" formatCode="0.0%"/>'
        '<numFmt numFmtId="166" formatCode="0.00%"/>'
        '<numFmt numFmtId="167" formatCode="#,##0"/>'
        '<numFmt numFmtId="168" formatCode="#,##0.00"/>'
        "</numFmts>"
        '<fonts count="4">'
        '<font><sz val="11"/><name val="Calibri"/><color rgb="FF111827"/></font>'
        '<font><b/><sz val="11"/><name val="Calibri"/><color rgb="FFFFFFFF"/></font>'
        '<font><b/><sz val="11"/><name val="Calibri"/><color rgb="FF0F172A"/></font>'
        '<font><b/><sz val="13"/><name val="Calibri"/><color rgb="FF0F172A"/></font>'
        "</fonts>"
        '<fills count="5">'
        '<fill><patternFill patternType="none"/></fill>'
        '<fill><patternFill patternType="gray125"/></fill>'
        '<fill><patternFill patternType="solid"><fgColor rgb="FF1E293B"/><bgColor indexed="64"/></patternFill></fill>'
        '<fill><patternFill patternType="solid"><fgColor rgb="FFE2E8F0"/><bgColor indexed="64"/></patternFill></fill>'
        '<fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/><bgColor indexed="64"/></patternFill></fill>'
        "</fills>"
        '<borders count="3">'
        "<border><left/><right/><top/><bottom/><diagonal/></border>"
        '<border><left/><right/><top style="thin"><color rgb="FFCBD5E1"/></top><bottom style="thin"><color rgb="FFCBD5E1"/></bottom><diagonal/></border>'
        '<border><left/><right/><top style="medium"><color rgb="FF0F172A"/></top><bottom style="double"><color rgb="FF0F172A"/></bottom><diagonal/></border>'
        "</borders>"
        '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
        '<cellXfs count="11">'
        '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
        '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>'
        '<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>'
        '<xf numFmtId="165" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>'
        '<xf numFmtId="0" fontId="2" fillId="3" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>'
        '<xf numFmtId="164" fontId="2" fillId="3" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>'
        '<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>'
        '<xf numFmtId="166" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>'
        '<xf numFmtId="167" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>'
        '<xf numFmtId="168" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>'
        '<xf numFmtId="0" fontId="2" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>'
        "</cellXfs>"
        "</styleSheet>"
    )


def build_xlsx_bytes(sheets: list[dict[str, Any]]) -> bytes:
    """Construye un archivo .xlsx válido a partir de una lista de hojas:
    [{"name": "Planilla del Mes", "rows": [...], "col_widths": [...]}, ...]
    """
    if not sheets:
        sheets = [{"name": "Resumen", "rows": [["Sin datos"]], "col_widths": [24.0]}]

    safe_sheets: list[dict[str, Any]] = []
    seen_names: set[str] = set()
    for idx, sh in enumerate(sheets, start=1):
        raw_name = str(sh.get("name") or f"Hoja {idx}").strip()
        for bad in (":", "\\", "/", "?", "*", "[", "]"):
            raw_name = raw_name.replace(bad, " ")
        name = raw_name[:31].strip() or f"Hoja {idx}"
        if name in seen_names:
            name = f"{name[:27]}_{idx}"
        seen_names.add(name)
        safe_sheets.append(
            {
                "name": name,
                "rows": sh.get("rows") if isinstance(sh.get("rows"), list) else [],
                "col_widths": sh.get("col_widths") if isinstance(sh.get("col_widths"), list) else None,
            }
        )

    sst = _SharedStringsTable()
    sheet_xmls = [_build_sheet_xml(sh["rows"], sh["col_widths"], sst) for sh in safe_sheets]

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        override_sheets = "".join(
            f'<Override PartName="/xl/worksheets/sheet{i}.xml" '
            'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
            for i in range(1, len(safe_sheets) + 1)
        )
        zf.writestr(
            "[Content_Types].xml",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/>'
            '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
            '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
            '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>'
            f"{override_sheets}"
            "</Types>",
        )
        zf.writestr(
            "_rels/.rels",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
            "</Relationships>",
        )

        sheets_xml = "".join(
            f'<sheet name="{_xml_str(sh["name"])}" sheetId="{i}" r:id="rId{i}"/>'
            for i, sh in enumerate(safe_sheets, start=1)
        )
        zf.writestr(
            "xl/workbook.xml",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
            'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
            f"<sheets>{sheets_xml}</sheets>"
            '<calcPr calcId="191029" fullCalcOnLoad="1"/>'
            "</workbook>",
        )

        rels_sheets = "".join(
            f'<Relationship Id="rId{i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet{i}.xml"/>'
            for i in range(1, len(safe_sheets) + 1)
        )
        style_rid = len(safe_sheets) + 1
        sst_rid = len(safe_sheets) + 2
        zf.writestr(
            "xl/_rels/workbook.xml.rels",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            f"{rels_sheets}"
            f'<Relationship Id="rId{style_rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
            f'<Relationship Id="rId{sst_rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>'
            "</Relationships>",
        )
        zf.writestr("xl/styles.xml", _build_styles_xml())
        zf.writestr("xl/sharedStrings.xml", sst.to_xml())

        for i, xml_body in enumerate(sheet_xmls, start=1):
            zf.writestr(f"xl/worksheets/sheet{i}.xml", xml_body)

    return buf.getvalue()


def build_finance_workbook_bytes(payload: dict[str, Any]) -> bytes:
    """Construye el Excel financiero de 3 hojas con fórmulas reales (=SUM, =F-E, referencias entre hojas)."""
    ym = str(payload.get("ym") or "").strip() or "Mes actual"
    plan_items = payload.get("plan_rows") if isinstance(payload.get("plan_rows"), list) else []
    tx_items = payload.get("transactions") if isinstance(payload.get("transactions"), list) else []
    summary = payload.get("summary") if isinstance(payload.get("summary"), dict) else {}

    # ------------------------------------------------------------------
    # Hoja 1: Planilla del Mes
    # ------------------------------------------------------------------
    sheet1_rows: list[list[Any]] = [
        [
            {"v": "Concepto", "s": 1},
            {"v": "Rubro", "s": 1},
            {"v": "Vence", "s": 1},
            {"v": "Cuota", "s": 1},
            {"v": "Estimado / Mes Ant.", "s": 1},
            {"v": "Real ($)", "s": 1},
            {"v": "Dif. vs. Ant. ($)", "s": 1},
            {"v": "Estado", "s": 1},
            {"v": "Pagado ($)", "s": 1},
            {"v": "Falta Pagar ($)", "s": 1},
        ]
    ]

    for idx, item in enumerate(plan_items, start=2):
        est = round(float(item.get("estimated_cents", 0) or 0) / 100.0, 2)
        real = round(float(item.get("real_cents", 0) or 0) / 100.0, 2)
        is_paid = bool(item.get("is_paid", False))
        paid_val = real if is_paid else 0.0
        pend_val = 0.0 if is_paid else real
        sheet1_rows.append(
            [
                str(item.get("name") or ""),
                str(item.get("category_label") or ""),
                str(item.get("due_label") or ""),
                str(item.get("installment_label") or "—"),
                {"v": est, "s": 2},
                {"v": real, "s": 2},
                {"f": f"F{idx}-E{idx}", "v": round(real - est, 2), "s": 2},
                "Pagado" if is_paid else "Pendiente",
                {"f": f'IF(H{idx}="Pagado",F{idx},0)', "v": paid_val, "s": 2},
                {"f": f'IF(H{idx}="Pagado",0,F{idx})', "v": pend_val, "s": 2},
            ]
        )

    last_plan_row = max(2, len(sheet1_rows))
    if not plan_items:
        sheet1_rows.append(
            [
                "Sin conceptos cargados en este mes",
                "",
                "",
                "—",
                {"v": 0.0, "s": 2},
                {"v": 0.0, "s": 2},
                {"f": "F2-E2", "v": 0.0, "s": 2},
                "Pendiente",
                {"f": 'IF(H2="Pagado",F2,0)', "v": 0.0, "s": 2},
                {"f": 'IF(H2="Pagado",0,F2)', "v": 0.0, "s": 2},
            ]
        )
        last_plan_row = 2

    total_est = round(sum(float(it.get("estimated_cents", 0) or 0) for it in plan_items) / 100.0, 2)
    total_real = round(sum(float(it.get("real_cents", 0) or 0) for it in plan_items) / 100.0, 2)
    total_paid = round(sum(float(it.get("real_cents", 0) or 0) for it in plan_items if it.get("is_paid")) / 100.0, 2)
    total_pend = round(total_real - total_paid, 2)
    tot_row_idx = last_plan_row + 1
    sheet1_rows.append(
        [
            {"v": "TOTALES", "s": 4},
            {"v": f"{len(plan_items)} ítems", "s": 4},
            {"v": ym, "s": 4},
            {"v": "", "s": 4},
            {"f": f"SUM(E2:E{last_plan_row})", "v": total_est, "s": 5},
            {"f": f"SUM(F2:F{last_plan_row})", "v": total_real, "s": 5},
            {"f": f"SUM(G2:G{last_plan_row})", "v": round(total_real - total_est, 2), "s": 5},
            {"v": "", "s": 4},
            {"f": f"SUM(I2:I{last_plan_row})", "v": total_paid, "s": 5},
            {"f": f"SUM(J2:J{last_plan_row})", "v": total_pend, "s": 5},
        ]
    )

    # ------------------------------------------------------------------
    # Hoja 2: Movimientos
    # ------------------------------------------------------------------
    sheet2_rows: list[list[Any]] = [
        [
            {"v": "Fecha", "s": 1},
            {"v": "Tipo", "s": 1},
            {"v": "Clasificación Ingreso", "s": 1},
            {"v": "Concepto", "s": 1},
            {"v": "Categoría", "s": 1},
            {"v": "Cuenta", "s": 1},
            {"v": "Monto ($)", "s": 1},
        ]
    ]
    tx_sum_in = 0.0
    tx_sum_out = 0.0
    for tx in tx_items:
        kind = str(tx.get("kind") or "expense")
        amt = round(float(tx.get("amount_cents", 0) or 0) / 100.0, 2)
        signed = amt if kind == "income" else (-amt if kind == "expense" else 0.0)
        if kind == "income":
            tx_sum_in += amt
        elif kind == "expense":
            tx_sum_out += amt
        sheet2_rows.append(
            [
                str(tx.get("date") or ""),
                {"income": "Ingreso", "expense": "Gasto", "transfer": "Transferencia"}.get(kind, kind),
                str(tx.get("income_class_label") or "—"),
                str(tx.get("concept") or ""),
                str(tx.get("category_label") or ""),
                str(tx.get("account_label") or ""),
                {"v": signed, "s": 2},
            ]
        )

    last_tx_row = max(2, len(sheet2_rows))
    if not tx_items:
        sheet2_rows.append(["", "", "—", "Sin movimientos en el período", "", "", {"v": 0.0, "s": 2}])
        last_tx_row = 2

    sheet2_rows.append(
        [
            {"v": "TOTAL NETO", "s": 4},
            {"v": f"{len(tx_items)} mov.", "s": 4},
            {"v": "", "s": 4},
            {"v": "", "s": 4},
            {"v": "", "s": 4},
            {"v": "", "s": 4},
            {"f": f"SUM(G2:G{last_tx_row})", "v": round(tx_sum_in - tx_sum_out, 2), "s": 5},
        ]
    )

    # ------------------------------------------------------------------
    # Hoja 3: Resumen y Totales (Fórmula del Mes + Saldo Libre Real Hoy)
    # ------------------------------------------------------------------
    inc_comp = round(float(summary.get("computable_income_cents", 0) or 0) / 100.0, 2)
    paid_month = round(float(summary.get("already_paid_cents", 0) or 0) / 100.0, 2)
    pending_month = round(float(summary.get("pending_to_pay_cents", 0) or 0) / 100.0, 2)
    wallets_bal = round(float(summary.get("wallets_balance_cents", 0) or 0) / 100.0, 2)
    fixed_inc = round(float(summary.get("fixed_salary_cents", 0) or 0) / 100.0, 2)
    var_inc = round(float(summary.get("variable_activity_cents", 0) or 0) / 100.0, 2)
    ext_inc = round(float(summary.get("extraordinary_cents", 0) or 0) / 100.0, 2)

    sheet3_rows: list[list[Any]] = [
        [{"v": f"AEGIS Finanzas — Resumen Ejecutivo ({ym})", "s": 6}, "", ""],
        [{"v": "Indicador / Fórmula", "s": 1}, {"v": "Monto ($)", "s": 1}, {"v": "Detalle / Origen", "s": 1}],
        ["Ingresos Computables del Mes", {"v": inc_comp, "s": 2}, "Sueldo Fijo + Actividad Variable marcada como computable"],
        ["(-) Ya Pagado en el Mes", {"v": paid_month, "s": 2}, "Gastos y boletas ya abonadas del período"],
        ["(-) Falta Pagar este Mes", {"f": f"'Planilla del Mes'!J{tot_row_idx}", "v": pending_month, "s": 2}, "Boletas, servicios y fijos aún pendientes"],
        [{"v": "= Resultado del Mes (Ahorro / Déficit)", "s": 4}, {"f": "B3-B4-B5", "v": round(inc_comp - paid_month - pending_month, 2), "s": 5}, {"v": "Ingresos Computables − Ya Pagado − Falta Pagar", "s": 4}],
        ["", "", ""],
        ["Saldo Actual en Billeteras (Hoy)", {"v": wallets_bal, "s": 2}, "Liquidez real consolidada en tus cuentas"],
        ["(-) Falta Pagar este Mes", {"f": "B5", "v": pending_month, "s": 2}, "Compromisos aún no abonados"],
        [{"v": "= Saldo Libre Real Hoy", "s": 4}, {"f": "B8-B9", "v": round(wallets_bal - pending_month, 2), "s": 5}, {"v": "Plata realmente disponible tras reservar pendientes", "s": 4}],
        ["", "", ""],
        [{"v": "Desglose de Ingresos del Mes", "s": 1}, {"v": "Monto ($)", "s": 1}, {"v": "Categorización", "s": 1}],
        ["Sueldo / Ingreso Fijo", {"v": fixed_inc, "s": 2}, "Ingreso laboral fijo"],
        ["Ingresos Variables (Uber / Kiosco / Indep.)", {"v": var_inc, "s": 2}, "Actividad independiente / variable"],
        ["Extraordinarios / No laborales (SAC / Reintegros)", {"v": ext_inc, "s": 2}, "No distorsiona el mes común"],
        [{"v": "Total Ingresos Brutos Recibidos", "s": 4}, {"f": "SUM(B13:B15)", "v": round(fixed_inc + var_inc + ext_inc, 2), "s": 5}, {"v": "Excluye transferencias internas", "s": 4}],
    ]

    return build_xlsx_bytes(
        [
            {
                "name": "Planilla del Mes",
                "rows": sheet1_rows,
                "col_widths": [28, 18, 13, 12, 18, 16, 16, 13, 15, 16],
            },
            {
                "name": "Movimientos",
                "rows": sheet2_rows,
                "col_widths": [13, 14, 24, 34, 20, 18, 16],
            },
            {
                "name": "Resumen y Totales",
                "rows": sheet3_rows,
                "col_widths": [40, 18, 46],
            },
        ]
    )
