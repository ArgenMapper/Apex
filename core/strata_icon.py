"""Generador de ícono dedicado para archivos de proyecto .strata (multi-tamaño RGBA .ico)."""

from __future__ import annotations

import math
import struct
import zlib
from pathlib import Path

_ICON_SIZES = (256, 128, 64, 48, 32, 16)
_ICON_VERSION_TAG = b"STRATA_DOC_ICO_V3"


def _png_chunk(tag: bytes, data: bytes) -> bytes:
    crc = zlib.crc32(tag + data) & 0xFFFFFFFF
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)


def _encode_rgba_png(size: int, rgba: bytes) -> bytes:
    stride = size * 4
    raw_rows = bytearray((stride + 1) * size)
    for y in range(size):
        src_off = y * stride
        dst_off = y * (stride + 1)
        raw_rows[dst_off] = 0
        raw_rows[dst_off + 1 : dst_off + 1 + stride] = rgba[src_off : src_off + stride]
    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    idat = zlib.compress(bytes(raw_rows), level=6)
    return (
        b"\x89PNG\r\n\x1a\n"
        + _png_chunk(b"IHDR", ihdr)
        + _png_chunk(b"IDAT", idat)
        + _png_chunk(b"IEND", b"")
    )


def _pack_ico(frames: list[tuple[int, bytes]]) -> bytes:
    count = len(frames)
    header = struct.pack("<HHH", 0, 1, count)
    offset = 6 + 16 * count
    entries: list[bytes] = []
    blobs: list[bytes] = []
    for size, png_bytes in frames:
        dim_byte = 0 if size >= 256 else size
        entry = struct.pack(
            "<BBBBHHII",
            dim_byte,
            dim_byte,
            0,
            0,
            1,
            32,
            len(png_bytes),
            offset,
        )
        entries.append(entry)
        blobs.append(png_bytes)
        offset += len(png_bytes)
    return header + b"".join(entries) + b"".join(blobs)


def _blend(dst: list[float], r: float, g: float, b: float, a: float) -> None:
    if a <= 0.0:
        return
    if a >= 1.0:
        dst[0], dst[1], dst[2], dst[3] = r, g, b, 1.0
        return
    inv = 1.0 - a
    out_a = a + dst[3] * inv
    if out_a <= 1e-6:
        return
    dst[0] = (r * a + dst[0] * dst[3] * inv) / out_a
    dst[1] = (g * a + dst[1] * dst[3] * inv) / out_a
    dst[2] = (b * a + dst[2] * dst[3] * inv) / out_a
    dst[3] = out_a


def _sd_round_rect(x: float, y: float, cx: float, cy: float, hw: float, hh: float, r: float) -> float:
    dx = abs(x - cx) - (hw - r)
    dy = abs(y - cy) - (hh - r)
    return math.hypot(max(dx, 0.0), max(dy, 0.0)) + min(max(dx, dy), 0.0) - r


def _render_master_256() -> bytes:
    size = 256
    buf = bytearray(size * size * 4)

    # Capas 3D apiladas en perspectiva + hoja frontal metálica con esquina doblada y sello prismático Strata
    doc_left, doc_top, doc_right, doc_bottom = 46.0, 22.0, 210.0, 232.0
    fold = 50.0
    cx = (doc_left + doc_right) * 0.5
    cy = (doc_top + doc_bottom) * 0.5
    hw = (doc_right - doc_left) * 0.5
    hh = (doc_bottom - doc_top) * 0.5

    for py in range(size):
        y = py + 0.5
        t_y = max(0.0, min(1.0, (y - doc_top) / (doc_bottom - doc_top)))
        for px in range(size):
            x = px + 0.5
            col = [0.0, 0.0, 0.0, 0.0]

            # Sombra proyectada profunda 3D
            sd_shadow = _sd_round_rect(x - 4.0, y - 9.0, cx, cy, hw + 5.0, hh + 3.0, 22.0)
            in_fold_cut = (x + y) > (doc_right + doc_top + fold - 46.0)
            if not in_fold_cut and sd_shadow < 12.0:
                sh_alpha = max(0.0, min(1.0, (12.0 - sd_shadow) / 16.0)) * 0.42
                _blend(col, 4.0, 10.0, 24.0, sh_alpha)

            # Capa trasera 3D (índigo profundo desplazada abajo-izquierda)
            sd_back2 = _sd_round_rect(x + 12.0, y - 10.0, cx, cy, hw - 4.0, hh - 4.0, 15.0)
            if sd_back2 < 1.2:
                _blend(col, 30.0, 41.0, 95.0, max(0.0, min(1.0, 0.6 - sd_back2)) * 0.92)

            # Capa media 3D (cian cristal desplazada)
            sd_back1 = _sd_round_rect(x + 6.0, y - 5.0, cx, cy, hw - 2.0, hh - 2.0, 15.0)
            if sd_back1 < 1.2:
                _blend(col, 14.0, 116.0, 198.0, max(0.0, min(1.0, 0.6 - sd_back1)) * 0.96)

            # Cuerpo de la hoja frontal 3D (esquina superior derecha recortada)
            sd_doc = _sd_round_rect(x, y, cx, cy, hw, hh, 16.0)
            fold_line = (x - (doc_right - fold)) - (y - doc_top)
            sd_cut = max(sd_doc, fold_line * 0.7071)

            if sd_cut < 1.2:
                aa = max(0.0, min(1.0, 0.6 - sd_cut))
                r = 246.0 - t_y * 22.0
                g = 250.0 - t_y * 18.0
                b = 255.0 - t_y * 10.0
                _blend(col, r, g, b, aa)

                # Bisel luminoso izquierdo/superior + borde azul 3D
                if sd_cut > -4.0:
                    border_a = max(0.0, min(1.0, (sd_cut + 4.0) / 4.0)) * aa * 0.72
                    _blend(col, 56.0, 189.0, 248.0, border_a)

            # Solapa azul Strata modernizada en esquina superior derecha
            in_flap_x = (doc_right - fold) <= x <= doc_right + 1.0
            in_flap_y = doc_top - 1.0 <= y <= (doc_top + fold)
            if in_flap_x and in_flap_y:
                u = x - (doc_right - fold)
                v = y - doc_top
                sd_flap = (u - v) * 0.7071
                sd_outer = max(doc_right - fold - x, y - (doc_top + fold))
                sd_f = max(sd_flap, sd_outer)
                if sd_f < 1.2:
                    aa = max(0.0, min(1.0, 0.6 - sd_f))
                    _blend(col, 56.0, 189.0, 248.0, aa)

            # Lomo lateral izquierdo en degradado índigo-cian Strata
            sd_spine = _sd_round_rect(x, y, doc_left + 13.0, cy, 13.0, hh, 13.0)
            if sd_spine < 1.2 and sd_doc < 0.8:
                aa = max(0.0, min(1.0, 0.6 - max(sd_spine, sd_doc)))
                _blend(col, 30.0 + t_y * 34.0, 64.0 + t_y * 56.0, 175.0 + t_y * 55.0, aa)

            # Franjas de contenido editorial modernas (acento cian en título + pizarra limpio)
            if doc_left + 40.0 <= x <= doc_right - 30.0:
                for line_idx, (ly, lw) in enumerate(
                    ((68.0, 88.0), (96.0, 128.0), (118.0, 118.0), (140.0, 132.0), (162.0, 86.0))
                ):
                    if x <= doc_left + 40.0 + lw and abs(y - ly) <= 4.2:
                        la = max(0.0, min(1.0, 4.2 - abs(y - ly)))
                        if line_idx == 0:
                            _blend(col, 14.0, 116.0, 198.0, la * 0.94)
                        else:
                            _blend(col, 100.0, 116.0, 139.0, la * 0.50)

            # Sello circular moderno azul noche + aro cian brillante en esquina inferior derecha
            badge_cx, badge_cy, badge_r = 186.0, 198.0, 42.0
            dist_b = math.hypot(x - badge_cx, y - badge_cy) - badge_r
            if dist_b < 1.2:
                aa = max(0.0, min(1.0, 0.6 - dist_b))
                grad = max(0.0, min(1.0, (y - (badge_cy - badge_r)) / (2.0 * badge_r)))
                _blend(col, 11.0 + grad * 18.0, 23.0 + grad * 38.0, 48.0 + grad * 72.0, aa)
                if dist_b > -4.2:
                    rim_a = max(0.0, min(1.0, (dist_b + 4.2) / 4.2)) * aa * 0.95
                    _blend(col, 56.0, 189.0, 248.0, rim_a)

                # Icono geométrico de capas Strata ("estrato" en diamante triple) dentro del sello
                nx = x - badge_cx
                ny = y - badge_cy
                d_top = abs(nx) * 0.72 + abs(ny + 8.0)
                if d_top < 15.0:
                    _blend(col, 125.0, 211.0, 252.0, aa * 0.95)
                elif abs(ny - 5.0 + abs(nx) * 0.55) < 2.3 and abs(nx) < 17.0:
                    _blend(col, 248.0, 250.0, 252.0, aa * 0.92)
                elif abs(ny - 13.0 + abs(nx) * 0.55) < 2.2 and abs(nx) < 15.0:
                    _blend(col, 165.0, 180.0, 252.0, aa * 0.88)

            out_off = (py * size + px) * 4
            buf[out_off] = max(0, min(255, round(col[0])))
            buf[out_off + 1] = max(0, min(255, round(col[1])))
            buf[out_off + 2] = max(0, min(255, round(col[2])))
            buf[out_off + 3] = max(0, min(255, round(col[3] * 255.0)))

    return bytes(buf)


def _downsample_rgba(src: bytes, src_size: int, dst_size: int) -> bytes:
    if dst_size == src_size:
        return src
    factor = src_size // dst_size
    out = bytearray(dst_size * dst_size * 4)
    area = float(factor * factor)
    for dy in range(dst_size):
        sy0 = dy * factor
        for dx in range(dst_size):
            sx0 = dx * factor
            sr = sg = sb = sa = 0.0
            for oy in range(factor):
                row_off = (sy0 + oy) * src_size * 4
                for ox in range(factor):
                    idx = row_off + (sx0 + ox) * 4
                    a = src[idx + 3] / 255.0
                    sr += src[idx] * a
                    sg += src[idx + 1] * a
                    sb += src[idx + 2] * a
                    sa += a
            avg_a = sa / area
            out_idx = (dy * dst_size + dx) * 4
            if avg_a > 1e-6:
                inv = 1.0 / sa
                out[out_idx] = max(0, min(255, round(sr * inv)))
                out[out_idx + 1] = max(0, min(255, round(sg * inv)))
                out[out_idx + 2] = max(0, min(255, round(sb * inv)))
                out[out_idx + 3] = max(0, min(255, round(avg_a * 255.0)))
    return bytes(out)


def build_strata_doc_ico_bytes() -> bytes:
    """Construye los bytes binarios del ícono .ico multi-resolución para archivos .strata."""
    master = _render_master_256()
    frames = [
        (size, _encode_rgba_png(size, _downsample_rgba(master, 256, size)))
        for size in _ICON_SIZES
    ]
    return _pack_ico(frames)


def ensure_strata_doc_icon(icon_path: Path, force: bool = False) -> Path:
    """Garantiza que exista el ícono dedicado para documentos .strata en la ruta indicada."""
    icon_path = Path(icon_path)
    icon_path.parent.mkdir(parents=True, exist_ok=True)
    marker_path = icon_path.with_suffix(".ico.ver")
    needs_write = force or not icon_path.exists()
    if not needs_write:
        try:
            needs_write = marker_path.read_bytes() != _ICON_VERSION_TAG
        except OSError:
            needs_write = True
    if needs_write:
        icon_path.write_bytes(build_strata_doc_ico_bytes())
        marker_path.write_bytes(_ICON_VERSION_TAG)
    return icon_path
