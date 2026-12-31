"""Generador de icono vectorial táctico (.ico) y AppUserModelID en Windows."""

from __future__ import annotations

import ctypes
import math
import struct
import sys
from pathlib import Path
from PySide6.QtCore import QBuffer, QIODevice, QPointF, QRectF, Qt
from PySide6.QtGui import QColor, QIcon, QImage, QLinearGradient, QPainter, QPainterPath, QPen, QPolygonF, QPixmap, QRadialGradient

APP_USER_MODEL_ID = "aegis.terminal.1"


def set_windows_app_user_model_id(app_id: str = APP_USER_MODEL_ID) -> bool:
    """Registra el AppUserModelID explícito del proceso en Windows."""
    if sys.platform != "win32":
        return False
    try:
        ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID(app_id)
        return True
    except Exception:
        return False


def _render_icon_frame(size: int) -> QImage:
    """Dibuja el nuevo logo minimalista de Apex: squircle profundo + cumbre geométrica 'A' + barra Strata."""
    img = QImage(size, size, QImage.Format.Format_ARGB32_Premultiplied)
    img.fill(Qt.GlobalColor.transparent)

    p = QPainter(img)
    p.setRenderHint(QPainter.RenderHint.Antialiasing, True)

    s = float(size)
    cx = s * 0.50

    # Fondo squircle redondeado con degradado índigo/carbón elegante
    pad = s * 0.06
    rect = QRectF(pad, pad, s - pad * 2.0, s - pad * 2.0)
    radius = s * 0.24
    bg_path = QPainterPath()
    bg_path.addRoundedRect(rect, radius, radius)

    bg_grad = QLinearGradient(QPointF(pad, pad), QPointF(s - pad, s - pad))
    bg_grad.setColorAt(0.0, QColor("#181D32"))
    bg_grad.setColorAt(0.55, QColor("#101322"))
    bg_grad.setColorAt(1.0, QColor("#090B14"))
    p.setPen(Qt.PenStyle.NoPen)
    p.setBrush(bg_grad)
    p.drawPath(bg_path)

    # Halo superior sutil índigo-violeta
    glow = QRadialGradient(QPointF(cx, s * 0.24), s * 0.55)
    glow.setColorAt(0.0, QColor(129, 140, 248, 85))
    glow.setColorAt(0.6, QColor(99, 102, 241, 24))
    glow.setColorAt(1.0, QColor(99, 102, 241, 0))
    p.setBrush(glow)
    p.drawPath(bg_path)

    # Borde biselado fino luminoso
    rim_grad = QLinearGradient(QPointF(pad, pad), QPointF(s - pad, s - pad))
    rim_grad.setColorAt(0.0, QColor(199, 210, 254, 150))
    rim_grad.setColorAt(0.5, QColor(99, 102, 241, 95))
    rim_grad.setColorAt(1.0, QColor(56, 189, 248, 70))
    p.setBrush(Qt.BrushStyle.NoBrush)
    p.setPen(QPen(rim_grad, max(1.0, s * 0.028)))
    p.drawPath(bg_path)

    # Ala izquierda de la cumbre 'A' (blanco platino limpio)
    left_wing = QPolygonF([
        QPointF(cx, s * 0.21),
        QPointF(s * 0.23, s * 0.76),
        QPointF(s * 0.37, s * 0.76),
        QPointF(cx, s * 0.44),
    ])
    lw_grad = QLinearGradient(QPointF(cx, s * 0.21), QPointF(s * 0.24, s * 0.76))
    lw_grad.setColorAt(0.0, QColor("#FFFFFF"))
    lw_grad.setColorAt(1.0, QColor("#CBD5E1"))
    p.setPen(Qt.PenStyle.NoPen)
    p.setBrush(lw_grad)
    p.drawPolygon(left_wing)

    # Ala derecha de la cumbre 'A' (faceta índigo-violeta Apex)
    right_wing = QPolygonF([
        QPointF(cx, s * 0.21),
        QPointF(s * 0.77, s * 0.76),
        QPointF(s * 0.63, s * 0.76),
        QPointF(cx, s * 0.44),
    ])
    rw_grad = QLinearGradient(QPointF(cx, s * 0.21), QPointF(s * 0.77, s * 0.76))
    rw_grad.setColorAt(0.0, QColor("#A5B4FC"))
    rw_grad.setColorAt(0.55, QColor("#6366F1"))
    rw_grad.setColorAt(1.0, QColor("#4338CA"))
    p.setBrush(rw_grad)
    p.drawPolygon(right_wing)

    # Barra transversal Strata (capa de horizonte cian-índigo)
    bar_poly = QPolygonF([
        QPointF(s * 0.39, s * 0.635),
        QPointF(s * 0.61, s * 0.635),
        QPointF(s * 0.65, s * 0.725),
        QPointF(s * 0.35, s * 0.725),
    ])
    bar_grad = QLinearGradient(QPointF(s * 0.35, s * 0.68), QPointF(s * 0.65, s * 0.68))
    bar_grad.setColorAt(0.0, QColor("#38BDF8"))
    bar_grad.setColorAt(1.0, QColor("#818CF8"))
    p.setBrush(bar_grad)
    p.drawPolygon(bar_poly)

    # Destello geométrico en la cima (rombo Apex)
    diamond = QPolygonF([
        QPointF(cx, s * 0.14),
        QPointF(cx + s * 0.045, s * 0.205),
        QPointF(cx, s * 0.27),
        QPointF(cx - s * 0.045, s * 0.205),
    ])
    p.setBrush(QColor("#E0F2FE"))
    p.drawPolygon(diamond)

    p.end()
    return img


def _qimage_to_png_bytes(img: QImage) -> bytes:
    buf = QBuffer()
    buf.open(QIODevice.OpenModeFlag.WriteOnly)
    img.save(buf, "PNG")
    return bytes(buf.data())


def build_ico_bytes(sizes: tuple[int, ...] = (16, 32, 48, 64, 256)) -> bytes:
    """Construye un archivo .ico válido multi-resolución con frames PNG."""
    png_frames: list[tuple[int, bytes]] = []
    for sz in sizes:
        img = _render_icon_frame(sz)
        png_frames.append((sz, _qimage_to_png_bytes(img)))

    header = struct.pack("<HHH", 0, 1, len(png_frames))
    offset = 6 + 16 * len(png_frames)
    entries = bytearray()
    payload = bytearray()

    for sz, data in png_frames:
        w_byte = 0 if sz >= 256 else sz
        h_byte = 0 if sz >= 256 else sz
        entries.extend(
            struct.pack(
                "<BBBBHHII",
                w_byte,
                h_byte,
                0,
                0,
                1,
                32,
                len(data),
                offset,
            )
        )
        payload.extend(data)
        offset += len(data)

    return bytes(header) + bytes(entries) + bytes(payload)


def ensure_app_icon(ico_path: Path) -> QIcon:
    """Genera el archivo .ico en disco si no existe (o lo actualiza) y devuelve un QIcon."""
    ico_path.parent.mkdir(parents=True, exist_ok=True)
    ico_bytes = build_ico_bytes()
    ico_path.write_bytes(ico_bytes)

    icon = QIcon()
    for sz in (16, 24, 32, 48, 64, 128, 256):
        frame = _render_icon_frame(sz)
        icon.addPixmap(QPixmap.fromImage(frame))
    return icon
