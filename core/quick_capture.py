"""Captura Rápida Global nativa (PySide6 puro) para Windows — carga gastos, ingresos o tareas en 2 segundos sin abrir el WebView."""

from __future__ import annotations

from datetime import date, timedelta
import re
from typing import Any

from PySide6.QtCore import QEvent, QPoint, Qt, QTimer, Signal
from PySide6.QtGui import QColor, QCursor, QGuiApplication, QKeyEvent, QPainter
from PySide6.QtWidgets import (
    QFrame,
    QHBoxLayout,
    QLabel,
    QLineEdit,
    QPushButton,
    QVBoxLayout,
    QWidget,
)

from core.win_integration import apply_win11_rounded_corners

_CURR_SYMBOLS: dict[str, str] = {
    "ARS": "$",
    "USD": "US$",
    "EUR": "€",
    "MXN": "$",
    "CLP": "$",
    "COP": "$",
    "UYU": "$U",
    "BRL": "R$",
}

_LIGHT_THEMES = {
    "theme-paper",
    "theme-daylight",
    "theme-sepia",
    "theme-linen",
    "theme-arctic-frost",
    "theme-sand-mauve",
    "theme-mint-sage",
    "theme-slate-hybrid",
}

_THEME_PALETTES: dict[str, dict[str, str]] = {
    "theme-night": {
        "bg": "#101219",
        "card": "#181B26",
        "card_alt": "#1E2230",
        "text": "#F4F6FB",
        "muted": "#94A3B8",
        "accent": "#7C5CFF",
        "accent_hover": "#6D4BF5",
        "accent_soft": "#241E40",
        "income": "#34D399",
        "expense": "#FB7185",
        "warn": "#FBBF24",
        "pill_bg": "#222638",
    },
    "theme-paper": {
        "bg": "#F4F5F8",
        "card": "#FFFFFF",
        "card_alt": "#ECEFF5",
        "text": "#111827",
        "muted": "#5F6B7C",
        "accent": "#5B4CE6",
        "accent_hover": "#4B3CD6",
        "accent_soft": "#E9E6FD",
        "income": "#059669",
        "expense": "#DC2626",
        "warn": "#D97706",
        "pill_bg": "#E7EAF2",
    },
    "theme-sepia": {
        "bg": "#F3ECE1",
        "card": "#FBF7F0",
        "card_alt": "#EAE0D0",
        "text": "#2A2118",
        "muted": "#6F6152",
        "accent": "#9A5B2F",
        "accent_hover": "#814A24",
        "accent_soft": "#E9DAC8",
        "income": "#15803D",
        "expense": "#B91C1C",
        "warn": "#B45309",
        "pill_bg": "#E6DBCA",
    },
    "theme-obsidian": {
        "bg": "#0D0F14",
        "card": "#151922",
        "card_alt": "#1C2230",
        "text": "#F1F5F9",
        "muted": "#94A3B8",
        "accent": "#38BDF8",
        "accent_hover": "#0EA5E9",
        "accent_soft": "#162A3A",
        "income": "#34D399",
        "expense": "#FB7185",
        "warn": "#FBBF24",
        "pill_bg": "#1F2636",
    },
    "theme-obsidian-gold": {
        "bg": "#121212",
        "card": "#1B1A17",
        "card_alt": "#24221D",
        "text": "#F5EFE6",
        "muted": "#A89F91",
        "accent": "#D4AF37",
        "accent_hover": "#C19B26",
        "accent_soft": "#2E2818",
        "income": "#34D399",
        "expense": "#F87171",
        "warn": "#FBBF24",
        "pill_bg": "#29261F",
    },
    "theme-forest-dark": {
        "bg": "#0C1511",
        "card": "#13211B",
        "card_alt": "#1A2C24",
        "text": "#ECFDF5",
        "muted": "#8FB3A2",
        "accent": "#10B981",
        "accent_hover": "#059669",
        "accent_soft": "#153227",
        "income": "#34D399",
        "expense": "#FB7185",
        "warn": "#FBBF24",
        "pill_bg": "#1C3027",
    },
    "theme-noir-violet": {
        "bg": "#0E0B16",
        "card": "#171224",
        "card_alt": "#201933",
        "text": "#F5F3FF",
        "muted": "#A599C4",
        "accent": "#9333EA",
        "accent_hover": "#7E22CE",
        "accent_soft": "#2B1945",
        "income": "#34D399",
        "expense": "#FB7185",
        "warn": "#FBBF24",
        "pill_bg": "#241C3A",
    },
}


def resolve_apex_theme_palette(theme_id: str | None) -> dict[str, str]:
    """Devuelve una paleta 100% opaca coherente con el tema activo de Apex."""
    tid = str(theme_id or "theme-night").strip().lower()
    if tid in _THEME_PALETTES:
        return dict(_THEME_PALETTES[tid])
    if tid in _LIGHT_THEMES:
        return dict(_THEME_PALETTES["theme-paper"])
    return dict(_THEME_PALETTES["theme-night"])


def format_currency_cents(cents: int, currency: str = "ARS", *, masked: bool = False) -> str:
    sym = _CURR_SYMBOLS.get(str(currency or "ARS").upper(), "$")
    if masked:
        return f"{sym} ••••••"
    sign = "-" if cents < 0 else ""
    abs_val = abs(int(cents)) / 100.0
    int_part, dec_part = f"{abs_val:,.2f}".split(".")
    int_es = int_part.replace(",", ".")
    return f"{sign}{sym} {int_es},{dec_part}"

_FIN_ENTRY_RE = re.compile(r"^([+-])?\s*\$?\s*(\d+(?:[.,]\d{1,3})*)\s+(.+)$")
_TASK_ENTRY_RE = re.compile(r"^(?:tarea|t:)\s+(.+)$", re.IGNORECASE)
_TOMORROW_RE = re.compile(r"\b(?:mañana|manana|tomorrow)\b", re.IGNORECASE)
_TODAY_RE = re.compile(r"\b(?:hoy|today)\b", re.IGNORECASE)
_FIN_ATTR_RE = re.compile(r"finanz|pago|sueldo|banco|tarjet|gasto|alquiler|impuesto|factura", re.IGNORECASE)

_CAT_MAP: dict[str, tuple[str, str]] = {
    "comida": ("survival", "Comida"),
    "super": ("survival", "Supermercado"),
    "supermercado": ("survival", "Supermercado"),
    "almuerzo": ("survival", "Comida"),
    "cena": ("survival", "Comida"),
    "desayuno": ("survival", "Comida"),
    "merienda": ("survival", "Comida"),
    "cafe": ("survival", "Café / Comida"),
    "café": ("survival", "Café / Comida"),
    "kiosco": ("survival", "Comida"),
    "transporte": ("survival", "Transporte"),
    "nafta": ("survival", "Transporte"),
    "uber": ("survival", "Transporte"),
    "colectivo": ("survival", "Transporte"),
    "ocio": ("leisure", "Ocio"),
    "cine": ("leisure", "Ocio"),
    "juego": ("leisure", "Ocio"),
    "salida": ("leisure", "Ocio"),
    "estudio": ("study", "Estudio"),
    "libro": ("study", "Estudio"),
    "curso": ("study", "Estudio"),
    "salud": ("survival", "Salud"),
    "farmacia": ("survival", "Salud"),
    "medico": ("survival", "Salud"),
    "médico": ("survival", "Salud"),
    "sueldo": ("salary", "Sueldo"),
    "salario": ("salary", "Sueldo"),
    "cobro": ("salary", "Ingreso"),
    "aguinaldo": ("salary", "Aguinaldo"),
    "freelance": ("extraordinary_inc", "Freelance"),
    "venta": ("extraordinary_inc", "Venta"),
}


def _parse_amount_to_cents(raw_num: str) -> int:
    """Convierte montos como '4500', '4500.50', '4500,50' o '150.000' a centavos exactos."""
    s = str(raw_num or "").strip()
    if not s:
        return 0
    # Caso miles con punto estilo es-AR: "150.000" o "1.250.000"
    if re.fullmatch(r"\d{1,3}(?:\.\d{3})+", s):
        s = s.replace(".", "")
    elif "," in s and "." in s:
        # Ej. 1.250,50 -> 1250.50
        s = s.replace(".", "").replace(",", ".")
    elif "," in s:
        parts = s.split(",")
        if len(parts) == 2 and len(parts[1]) <= 2:
            s = f"{parts[0]}.{parts[1]}"
        else:
            s = s.replace(",", "")
    try:
        val = float(s)
    except ValueError:
        return 0
    if val <= 0 or val > 999_999_999:
        return 0
    return int(round(val * 100))


def parse_natural_quick_entry(
    raw: str,
    *,
    today: date | None = None,
    currency: str = "ARS",
    default_account_id: str | None = None,
) -> dict[str, Any] | None:
    """Replica el parser natural de Ctrl+K para gastos ('$4500 café'), ingresos ('+150000 sueldo') y tareas ('t: repasar')."""
    trimmed = str(raw or "").strip()
    if not trimmed:
        return None
    ref_day = today or date.today()
    today_iso = ref_day.isoformat()

    # 1. Entrada financiera: "$4500 café" | "-4500 comida kiosco" | "+150000 sueldo"
    if trimmed[0] in "$+-":
        m = _FIN_ENTRY_RE.match(trimmed)
        if m:
            sign = m.group(1) or "-"
            amount_cents = _parse_amount_to_cents(m.group(2))
            rest = str(m.group(3) or "").strip()
            if amount_cents > 0 and rest:
                is_income = sign == "+"
                tokens = rest.split()
                first_low = tokens[0].lower()
                if first_low in _CAT_MAP:
                    cat_id, cat_label = _CAT_MAP[first_low]
                    concept = (" ".join(tokens[1:]) if len(tokens) > 1 else rest)[:120]
                else:
                    cat_id = "salary" if is_income else "general"
                    cat_label = "Ingreso" if is_income else "General"
                    concept = rest[:120]

                payload: dict[str, Any] = {
                    "kind": "income" if is_income else "expense",
                    "amount_cents": amount_cents,
                    "category": cat_id,
                    "concept": concept,
                    "date": today_iso,
                }
                if default_account_id:
                    payload["account_id"] = default_account_id

                fmt_amt = format_currency_cents(amount_cents, currency)
                badge = "Ingreso" if is_income else "Gasto"
                preview = f"{badge} · {fmt_amt} · {cat_label} · {concept}"
                return {
                    "kind": "income" if is_income else "expense",
                    "action": "treasury.save_tx",
                    "payload": payload,
                    "badge": badge,
                    "preview": preview,
                }

    # 2. Entrada de tarea: "t: repasar parcial" | "tarea repasar finanzas mañana"
    tm = _TASK_ENTRY_RE.match(trimmed)
    if tm:
        body = str(tm.group(1) or "").strip()
        if body:
            is_tomorrow = bool(_TOMORROW_RE.search(body))
            clean_body = _TOMORROW_RE.sub("", body)
            clean_body = _TODAY_RE.sub("", clean_body)
            clean_body = re.sub(r"\s{2,}", " ", clean_body).strip()
            title = (clean_body or body)[:120]
            due_dt = ref_day + timedelta(days=1) if is_tomorrow else ref_day
            due_iso = due_dt.isoformat()
            attr = "finance" if _FIN_ATTR_RE.search(title) else "discipline"
            badge = "Mañana" if is_tomorrow else "Hoy"
            return {
                "kind": "task",
                "action": "task.create",
                "payload": {
                    "title": title,
                    "category": "weekly" if is_tomorrow else "daily",
                    "difficulty": "medium",
                    "attribute": attr,
                    "due_date": due_iso,
                },
                "badge": badge,
                "preview": f'Tarea ({badge}) · "{title}"',
            }

    return None


class QuickCaptureOverlay(QWidget):
    """Mini-barra nativa ultraliviana (PySide6 puro) invocada con Ctrl+Alt+Space desde cualquier app en Windows."""

    entry_submitted = Signal(dict)

    def __init__(
        self,
        *,
        theme_id: str = "theme-night",
        currency: str = "ARS",
        hotkey_label: str = "Ctrl+Alt+Space",
        parent: QWidget | None = None,
    ) -> None:
        super().__init__(parent)
        self._theme_id = str(theme_id or "theme-night")
        self._palette = resolve_apex_theme_palette(self._theme_id)
        self._currency = str(currency or "ARS").upper()
        self._hotkey_label = str(hotkey_label or "Ctrl+Alt+Space")
        self._default_account_id: str | None = None
        self._current_parsed: dict[str, Any] | None = None
        self._auto_close_timer = QTimer(self)
        self._auto_close_timer.setSingleShot(True)
        self._auto_close_timer.timeout.connect(self.hide_overlay)

        self.setObjectName("ApexQuickCaptureBar")
        self.setFixedSize(560, 114)
        self.setWindowFlags(
            Qt.WindowType.FramelessWindowHint
            | Qt.WindowType.Tool
            | Qt.WindowType.WindowStaysOnTopHint
        )
        self._build_ui()
        self.apply_theme(self._theme_id)

    def configure(
        self,
        *,
        theme_id: str | None = None,
        currency: str | None = None,
        hotkey_label: str | None = None,
        default_account_id: str | None = None,
    ) -> None:
        if currency:
            self._currency = str(currency).upper()
        if hotkey_label is not None:
            self._hotkey_label = str(hotkey_label or "Ctrl+Alt+Space")
            self._lbl_hotkey.setText(self._hotkey_label)
        if default_account_id is not None:
            self._default_account_id = str(default_account_id) or None
        if theme_id and theme_id != self._theme_id:
            self.apply_theme(theme_id)
        self._update_preview()

    def _build_ui(self) -> None:
        root = QVBoxLayout(self)
        root.setContentsMargins(16, 14, 16, 12)
        root.setSpacing(8)

        # Fila principal: Input + botón Enter
        input_row = QHBoxLayout()
        input_row.setSpacing(8)

        self._lbl_badge = QLabel("APEX")
        self._lbl_badge.setFixedHeight(30)
        self._lbl_badge.setAlignment(Qt.AlignmentFlag.AlignCenter)

        self._input = QLineEdit()
        self._input.setPlaceholderText('Ej: "$4500 café"  ·  "+150000 sueldo"  ·  "t: repasar parcial"')
        self._input.setFixedHeight(38)
        self._input.textChanged.connect(self._update_preview)
        self._input.returnPressed.connect(self._on_submit)

        self._btn_submit = QPushButton("Guardar ↵")
        self._btn_submit.setFixedHeight(38)
        self._btn_submit.setCursor(QCursor(Qt.CursorShape.PointingHandCursor))
        self._btn_submit.clicked.connect(self._on_submit)

        input_row.addWidget(self._lbl_badge)
        input_row.addWidget(self._input, 1)
        input_row.addWidget(self._btn_submit)
        root.addLayout(input_row)

        # Fila inferior: vista previa en vivo + hint de atajo
        foot = QHBoxLayout()
        foot.setSpacing(8)
        self._lbl_preview = QLabel("Escribí un gasto ($), ingreso (+) o tarea (t:) y presioná Enter.")
        self._lbl_hotkey = QLabel(self._hotkey_label)
        foot.addWidget(self._lbl_preview, 1)
        foot.addWidget(self._lbl_hotkey)
        root.addLayout(foot)

    def apply_theme(self, theme_id: str | None) -> None:
        self._theme_id = str(theme_id or "theme-night")
        p = resolve_apex_theme_palette(self._theme_id)
        self._palette = p

        self.setStyleSheet(
            f"#ApexQuickCaptureBar {{ background-color: {p['bg']}; }}"
            f"QLabel {{ background: transparent; font-family: 'Segoe UI'; }}"
        )
        self._lbl_badge.setStyleSheet(
            f"background-color: {p['accent_soft']}; color: {p['accent']}; border-radius: 8px; padding: 0 10px; font-size: 10.5px; font-weight: 800; letter-spacing: 0.8px;"
        )
        self._input.setStyleSheet(
            f"QLineEdit {{ background-color: {p['card']}; color: {p['text']}; border: none; border-radius: 10px; padding: 0 12px; font-family: 'Segoe UI'; font-size: 13.5px; font-weight: 600; }}"
            f"QLineEdit::placeholder {{ color: {p['muted']}; }}"
        )
        self._btn_submit.setStyleSheet(
            f"QPushButton {{ background-color: {p['accent']}; color: #FFFFFF; border: none; border-radius: 10px; padding: 0 14px; font-family: 'Segoe UI'; font-size: 12px; font-weight: 700; }}"
            f"QPushButton:hover {{ background-color: {p['accent_hover']}; }}"
            f"QPushButton:disabled {{ background-color: {p['card_alt']}; color: {p['muted']}; }}"
        )
        self._lbl_hotkey.setStyleSheet(
            f"background-color: {p['card']}; color: {p['muted']}; border-radius: 6px; padding: 2px 7px; font-size: 10px; font-weight: 600;"
        )
        self._update_preview()
        self.update()

    def _update_preview(self) -> None:
        p = self._palette
        parsed = parse_natural_quick_entry(
            self._input.text(),
            currency=self._currency,
            default_account_id=self._default_account_id,
        )
        self._current_parsed = parsed
        self._btn_submit.setEnabled(parsed is not None)
        if parsed is None:
            raw = self._input.text().strip()
            if raw:
                self._lbl_preview.setText('Formato: "$4500 café" · "+150000 sueldo" · "t: repasar parcial"')
                self._lbl_preview.setStyleSheet(f"color: {p['warn']}; font-size: 11.5px; font-weight: 600;")
            else:
                self._lbl_preview.setText("Escribí un gasto ($), ingreso (+) o tarea (t:) · Esc para cerrar")
                self._lbl_preview.setStyleSheet(f"color: {p['muted']}; font-size: 11px;")
            return

        kind = parsed["kind"]
        tone = p["income"] if kind == "income" else p["expense"] if kind == "expense" else p["accent"]
        self._lbl_preview.setText(f"↵  {parsed['preview']}")
        self._lbl_preview.setStyleSheet(f"color: {tone}; font-size: 11.5px; font-weight: 700;")

    def _on_submit(self) -> None:
        if self._current_parsed is None:
            return
        parsed = dict(self._current_parsed)
        self.entry_submitted.emit(parsed)

    def show_saved_feedback(self, message: str, *, ok: bool = True) -> None:
        p = self._palette
        self._lbl_preview.setText(message)
        self._lbl_preview.setStyleSheet(
            f"color: {p['income'] if ok else p['expense']}; font-size: 12px; font-weight: 700;"
        )
        if ok:
            self._input.setEnabled(False)
            self._btn_submit.setEnabled(False)
            self._auto_close_timer.start(520)

    def open_overlay(self, *, prefill: str = "") -> None:
        self._auto_close_timer.stop()
        self._input.setEnabled(True)
        self._input.setText(prefill)
        self._input.setCursorPosition(len(prefill))
        self._update_preview()

        screen = QGuiApplication.screenAt(QCursor.pos()) or QGuiApplication.primaryScreen()
        if screen is not None:
            avail = screen.availableGeometry()
            x = avail.left() + max(12, (avail.width() - self.width()) // 2)
            y = avail.top() + max(24, int(avail.height() * 0.22))
            self.move(QPoint(x, y))

        self.show()
        apply_win11_rounded_corners(int(self.winId()))
        self.raise_()
        self.activateWindow()
        self._input.setFocus(Qt.FocusReason.ActiveWindowFocusReason)

    def hide_overlay(self) -> None:
        self._auto_close_timer.stop()
        self._input.setEnabled(True)
        if self.isVisible():
            self.hide()

    def event(self, ev: QEvent) -> bool:
        if ev.type() == QEvent.Type.WindowDeactivate and self.isVisible():
            self.hide_overlay()
        return super().event(ev)

    def keyPressEvent(self, ev: QKeyEvent) -> None:
        if ev.key() == Qt.Key.Key_Escape:
            self.hide_overlay()
            ev.accept()
            return
        super().keyPressEvent(ev)

    def paintEvent(self, _event: Any) -> None:
        painter = QPainter(self)
        painter.setRenderHint(QPainter.RenderHint.Antialiasing, True)
        painter.fillRect(self.rect(), QColor(self._palette["bg"]))
        painter.end()
