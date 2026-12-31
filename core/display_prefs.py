"""Preferencias locales de motor gráfico y estabilidad de pantalla (estrictamente por equipo)."""

from __future__ import annotations

import json
import os
import tempfile
from pathlib import Path
from typing import Any

from core.paths import resolve_user_data_dir

VALID_GPU_MODES: tuple[str, ...] = ("standard_stable", "angle_d3d11", "software_safe")
DEFAULT_GPU_MODE: str = "standard_stable"
DISPLAY_PREFS_FILENAME: str = "display_prefs.json"

_COMMON_STABLE_FLAGS: tuple[str, ...] = (
    "--disable-gpu-rasterization",
    "--disable-accelerated-2d-canvas",
    "--disable-gpu-shader-disk-cache",
    "--force-gpu-mem-discardable-limit-mb=128",
    "--js-flags=--max-old-space-size=192",
    "--disk-cache-size=1",
    "--media-cache-size=1",
    "--disable-extensions",
    "--disable-default-apps",
    "--disable-sync",
    "--disable-translate",
    "--disable-backgrounding-occluded-windows",
    "--disable-renderer-backgrounding",
    "--disable-background-timer-throttling",
    "--disable-ipc-flooding-protection",
    "--disable-direct-composition",
    "--disable-zero-copy",
    "--disable-gpu-memory-buffer-compositor-resources",
)

_DISABLED_CHROME_FEATURES: tuple[str, ...] = (
    "CalculateNativeWinOcclusion",
    "Vulkan",
    "DCompPresenter",
    "DirectCompositionVideoOverlays",
    "DirectCompositionNonrootOverlays",
)


def default_display_prefs() -> dict[str, Any]:
    """Devuelve la configuración segura por defecto para este equipo."""
    return {
        "version": 1,
        "gpu_mode": DEFAULT_GPU_MODE,
    }


def normalize_display_prefs(raw: Any) -> dict[str, Any]:
    """Normaliza preferencias de pantalla aplicando fallback seguro ante valores inválidos."""
    prefs = default_display_prefs()
    if isinstance(raw, dict):
        mode = str(raw.get("gpu_mode", "") or "").strip().lower()
        if mode in VALID_GPU_MODES:
            prefs["gpu_mode"] = mode
    return prefs


def get_display_prefs_path(base_dir: Path | str | None = None) -> Path:
    """Ruta local estricta por equipo para display_prefs.json (fuera de cloud sync)."""
    return resolve_user_data_dir(base_dir) / DISPLAY_PREFS_FILENAME


def load_display_prefs(base_dir: Path | str | None = None) -> dict[str, Any]:
    """Carga display_prefs.json con fallback seguro si no existe o está corrupto."""
    path = get_display_prefs_path(base_dir)
    try:
        if not path.is_file():
            return default_display_prefs()
        raw_text = path.read_text(encoding="utf-8")
        if not raw_text.strip():
            return default_display_prefs()
        parsed = json.loads(raw_text)
        return normalize_display_prefs(parsed)
    except Exception:
        return default_display_prefs()


def save_display_prefs(prefs: Any, base_dir: Path | str | None = None) -> dict[str, Any]:
    """Persiste display_prefs.json de forma atómica sin sincronizarlo con la nube."""
    normalized = normalize_display_prefs(prefs)
    path = get_display_prefs_path(base_dir)
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = json.dumps(normalized, ensure_ascii=False, indent=2) + "\n"
    fd, tmp_name = tempfile.mkstemp(prefix=".display_prefs_", suffix=".tmp", dir=str(path.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            handle.write(payload)
            handle.flush()
            try:
                os.fsync(handle.fileno())
            except OSError:
                pass
        os.replace(tmp_name, path)
    finally:
        if os.path.exists(tmp_name):
            try:
                os.unlink(tmp_name)
            except OSError:
                pass
    return normalized


def build_chromium_flags(
    existing_raw: str = "",
    display_prefs: dict[str, Any] | None = None,
) -> str:
    """Construye QTWEBENGINE_CHROMIUM_FLAGS según el perfil local de estabilidad gráfica."""
    prefs = normalize_display_prefs(display_prefs)
    mode = prefs["gpu_mode"]

    stripped_exact = {
        "--enable-gpu-rasterization",
        "--disable-gpu-vsync",
        "--disable-gpu",
        "--disable-gpu-compositing",
    }
    tokens: list[str] = []
    for tok in (existing_raw.split() if existing_raw else []):
        if tok in stripped_exact or tok.startswith("--use-angle=") or tok.startswith("--use-gl="):
            continue
        if tok not in tokens:
            tokens.append(tok)

    for stable_flag in _COMMON_STABLE_FLAGS:
        if stable_flag not in tokens:
            tokens.append(stable_flag)

    if mode == "angle_d3d11":
        tokens.append("--use-angle=d3d11")
    elif mode == "software_safe":
        for sw_flag in ("--disable-gpu", "--disable-gpu-compositing"):
            if sw_flag not in tokens:
                tokens.append(sw_flag)

    feat_prefix = "--disable-features="
    feat_idx = next((i for i, tok in enumerate(tokens) if tok.startswith(feat_prefix)), None)
    if feat_idx is None:
        tokens.append(f"{feat_prefix}{','.join(_DISABLED_CHROME_FEATURES)}")
    else:
        existing_feats = [f.strip() for f in tokens[feat_idx][len(feat_prefix):].split(",") if f.strip()]
        for feat in _DISABLED_CHROME_FEATURES:
            if feat not in existing_feats:
                existing_feats.append(feat)
        tokens[feat_idx] = f"{feat_prefix}{','.join(existing_feats)}"

    return " ".join(tokens)
