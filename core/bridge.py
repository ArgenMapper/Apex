"""Puente QWebChannel único (JS <-> Python) y motor de reglas de negocio revalidadas en backend."""

from __future__ import annotations

import base64
import calendar
import copy
import hashlib
import html
import ipaddress
import json
import math
import os
import re
import socket
import subprocess
import sys
import threading
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any

from PySide6.QtCore import QObject, QStandardPaths, Qt, QTimer, QUrl, Signal, Slot
from PySide6.QtGui import QImage
from PySide6.QtWidgets import QApplication, QFileDialog, QWidget

from core.calendar_math import load_ar_holidays, resolve_obligation_due_date_for_ym
from core.cloud_auth import AegisCloudManager, CloudAuthError
from core.cv_export import (
    build_cv_print_html,
    export_cv_docx_file,
    export_cv_pdf_file,
    resolve_cv_version_data,
)
from core.display_prefs import VALID_GPU_MODES, load_display_prefs, save_display_prefs
from core.win_integration import (
    get_windows_autostart_state,
    normalize_desktop_prefs,
    set_windows_autostart,
)
from core.importers.bank_importers import (
    build_import_preview as build_bank_import_preview,
    parse_bank_file,
)
from core.importers.media_importers import (
    apply_media_import,
    build_import_preview,
    fetch_anilist_public_lists,
    parse_media_import_file,
    repair_existing_media_anilist,
    repair_existing_media_local,
    sanitize_csv_export_cell,
)

_MP_PLAUSIBLE_TNA_BOUNDS: dict[str, tuple[float, float]] = {
    "ARS": (5.0, 300.0),
    "USD": (0.5, 15.0),
}


def parse_mercadopago_tna_payload(
    payload: Any,
    currency: str = "ARS",
    prev_valid: float | None = None,
    updated_at: str | None = None,
) -> dict[str, Any]:
    """Extrae y valida la TNA de Mercado Pago desde ArgentinaDatos (rendimientos o fallback FCI mercadoDinero).

    Reglas estrictas:
    - Normaliza a porcentaje (%) SOLO si ``0 < val < 1`` (``val * 100``).
    - Valida rangos plausibles por moneda: ARS ``5%–300%``, USD ``0.5%–15%``.
    - Descarta valores fuera de rango sin pisar ``prev_valid``.
    - Devuelve etiqueta de fecha ``"TNA actualizada el DD/MM"``.
    """
    cur = str(currency or "ARS").strip().upper()
    if cur not in _MP_PLAUSIBLE_TNA_BOUNDS:
        cur = "ARS"
    min_tna, max_tna = _MP_PLAUSIBLE_TNA_BOUNDS[cur]

    def _normalize_candidate(raw_val: Any) -> float | None:
        if isinstance(raw_val, bool) or raw_val is None:
            return None
        try:
            v = float(raw_val)
        except (TypeError, ValueError):
            return None
        if not math.isfinite(v) or v <= 0:
            return None
        if 0.0 < v < 1.0:
            v = v * 100.0
        v = round(v, 2)
        if min_tna <= v <= max_tna:
            return v
        return None

    candidate: float | None = None
    detected_date: str | None = updated_at

    if isinstance(payload, list):
        for row in payload:
            if not isinstance(row, dict):
                continue
            ent = str(row.get("entidad") or row.get("fondo") or row.get("nombre") or "").strip().lower()
            is_mp = ("mercado" in ent and ("pago" in ent or "fondo" in ent)) or ent in {"mercadopago", "mp"}
            if not is_mp:
                continue
            # Formato 1: /v1/finanzas/rendimientos -> { entidad, rendimientos: [{ moneda, apy, tna, ... }] }
            rend_list = row.get("rendimientos")
            if isinstance(rend_list, list):
                for item in rend_list:
                    if not isinstance(item, dict):
                        continue
                    mon = str(item.get("moneda") or "ARS").strip().upper()
                    if mon != cur:
                        continue
                    for key in ("tna", "apy", "tasa"):
                        val = _normalize_candidate(item.get(key))
                        if val is not None:
                            candidate = val
                            if item.get("fecha"):
                                detected_date = str(item.get("fecha"))
                            break
                    if candidate is not None:
                        break
            # Formato 2: fila plana o fallback /v1/finanzas/fci/mercadoDinero/ultimo
            if candidate is None:
                row_mon = str(row.get("moneda") or "ARS").strip().upper()
                if row_mon == cur or ("moneda" not in row and cur == "ARS"):
                    for key in ("tna", "apy", "tasa", "rendimiento"):
                        val = _normalize_candidate(row.get(key))
                        if val is not None:
                            candidate = val
                            if row.get("fecha"):
                                detected_date = str(row.get("fecha"))
                            break
            if candidate is not None:
                break

    accepted = candidate is not None
    final_tna = candidate if accepted else prev_valid
    now_dt = datetime.now().astimezone()
    date_iso = now_dt.strftime("%Y-%m-%d")
    if isinstance(detected_date, str) and len(detected_date.strip()) >= 10:
        cand_iso = detected_date.strip()[:10]
        if re.match(r"^\d{4}-\d{2}-\d{2}$", cand_iso):
            date_iso = cand_iso
    dd_mm = f"{date_iso[8:10]}/{date_iso[5:7]}"
    return {
        "currency": cur,
        "tna": final_tna,
        "accepted": accepted,
        "updated_date": date_iso if accepted else (updated_at[:10] if isinstance(updated_at, str) and len(updated_at) >= 10 else date_iso),
        "updated_label": f"TNA actualizada el {dd_mm}",
    }
from core.features import event_bus, get_feature_snapshot
from core.schemas import (
    ACCOUNT_VIEW_MODES_ENUM,
    ANIMATIONS_ENUM,
    ATTRIBUTES_ENUM,
    CATEGORY_VIEW_MODES_ENUM,
    CODEX_ENTITY_TYPES_ENUM,
    DEFAULT_INCOME_RULES,
    DEFAULT_STOCK_CATEGORIES,
    DEFAULT_STOCK_CATEGORIES_BY_KIND,
    DIFFICULTIES_ENUM,
    EDUCATION_SUBTYPES_ENUM,
    EXPERIENCE_LEVELS_ENUM,
    FINANCE_LAYOUT_MODES_ENUM,
    INCOME_CLASSES_ENUM,
    LOAN_AMORTIZATION_ENUM,
    OBLIGATION_CATEGORIES_ENUM,
    SCHEMA_VERSION,
    STOCK_CONDITIONS_ENUM,
    BOARDGAME_COMPLEXITY_ENUM,
    BOARDGAME_MATCH_MODES_ENUM,
    BOARDGAME_STATUS_ENUM,
    CONTACT_KINDS_ENUM,
    STOCK_KINDS_ENUM,
    STOCK_LOG_TYPES_ENUM,
    STOCK_MODES_ENUM,
    STOCK_STATUS_ENUM,
    STOCK_VALUATION_MODES_ENUM,
    TASK_CATEGORIES_ENUM,
    TC_SOURCES_ENUM,
    THEMES_ENUM,
    TREE_BG_STYLES_ENUM,
    TX_CATEGORIES_ENUM,
    TX_KINDS_ENUM,
    VAULT_DOC_CATEGORIES_ENUM,
    VALID_ANIMATIONS,
    VALID_THEMES,
    SchemaValidationError,
    ensure_treasury_v7_defaults,
    ensure_unified_state_defaults,
    is_valid_uuid,
    make_sync_fields,
    new_uuid,
    now_local_iso,
    today_local_str,
    validate_codex,
    validate_command_state,
)
from core.xlsx_export import build_finance_workbook_bytes
from core.security import (
    MAX_CAMPAIGN_NODES,
    MAX_CODEX_ENTITIES,
    MAX_MEDIA_FILE_BYTES,
    MAX_MONEY_CENTS,
    SecurityViolationError,
    WriteRateLimiter,
    detect_media_ext_by_magic,
    detect_vault_doc_mime_by_magic,
    ensure_path_within,
    has_dependency_cycle,
    parse_safe_json,
    sanitize_codex_slug,
    validate_and_normalize_image,
    validate_cents,
    validate_long_text,
    validate_media_rel_path,
    validate_portrait_data_uri,
    validate_short_text,
)
from core.storage import EncryptedVaultUnavailableError, LocalJsonBackend, StorageError, atomic_write_json

DIFFICULTY_REWARDS: dict[str, tuple[int, int]] = {
    "low": (15, 10),
    "medium": (35, 25),
    "high": (75, 50),
}

FINANCE_TX_XP: int = 10
_OPERATOR_DATA_IMAGE_RE = re.compile(
    r"^data:image/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/=\s]+)$",
    re.IGNORECASE,
)

DEFAULT_SUB_ACCOUNTS: list[dict[str, Any]] = [
    {"id": "Banco", "name": "Banco / MercadoPago", "icon": "bank", "color": "#38BDF8", "initial_cents": 0},
    {"id": "Efectivo", "name": "Efectivo", "icon": "cash", "color": "#34D399", "initial_cents": 0},
    {"id": "Ahorro", "name": "Ahorro / Inversión", "icon": "piggy", "color": "#A78BFA", "initial_cents": 0},
]

DEFAULT_BASE_CATEGORIES: list[dict[str, Any]] = [
    {"id": "survival", "name": "Fijos y Hogar", "icon": "home", "color": "#38BDF8", "kind": "expense"},
    {"id": "study", "name": "Formación", "icon": "book", "color": "#A78BFA", "kind": "expense"},
    {"id": "leisure", "name": "Ocio y Vida", "icon": "coffee", "color": "#FBBF24", "kind": "expense"},
    {"id": "investment", "name": "Ahorro e Inversión", "icon": "piggy", "color": "#34D399", "kind": "both"},
]

_BASE_CATEGORY_IDS: set[str] = {c["id"] for c in DEFAULT_BASE_CATEGORIES}

DEFAULT_STRATA_PREFS: dict[str, Any] = {
    "uiMode": "atelier",
    "paperMode": "theme",
    "liveSpell": True,
    "paperFont": "Georgia",
    "lineHeight": "1.6",
    "language": "es",
    "defaultPaper": "a4",
    "defaultMargin": "normal",
    "autoPagination": True,
    "defaultViewMode": "pages",
    "fontSize": 16,
    "defaultZoom": 100,
    "showHomeOnStartup": True,
    "sanitizePaste": True,
    "emDash": True,
    "sceneDivider": True,
    "autosaveEnabled": True,
    "streakGoalWords": 250,
}


def _normalize_strata_prefs(raw: Any, base: Any = None) -> dict[str, Any]:
    """Normaliza preferencias ampliadas de Strata aplicando límites seguros."""
    curr = dict(DEFAULT_STRATA_PREFS)
    for src in (base, raw):
        if not isinstance(src, dict):
            continue
        if src.get("uiMode") in {"atelier", "bento", "ribbon"}:
            curr["uiMode"] = src["uiMode"]
        if src.get("paperMode") in {"theme", "light"}:
            curr["paperMode"] = src["paperMode"]
        if isinstance(src.get("paperFont"), str) and 1 <= len(src["paperFont"].strip()) <= 64:
            curr["paperFont"] = src["paperFont"].strip()
        if isinstance(src.get("lineHeight"), (str, int, float)):
            curr["lineHeight"] = str(src["lineHeight"])[:16]
        if src.get("language") in {"es", "en"}:
            curr["language"] = src["language"]
        if src.get("defaultPaper") in {"a4", "letter", "oficio", "book"}:
            curr["defaultPaper"] = src["defaultPaper"]
        if src.get("defaultMargin") in {"narrow", "normal", "apa", "wide"}:
            curr["defaultMargin"] = src["defaultMargin"]
        if src.get("defaultViewMode") in {"pages", "continuous"}:
            curr["defaultViewMode"] = src["defaultViewMode"]
        for bkey in ("liveSpell", "autoPagination", "showHomeOnStartup", "sanitizePaste", "emDash", "sceneDivider", "autosaveEnabled"):
            if isinstance(src.get(bkey), bool):
                curr[bkey] = src[bkey]
        if "fontSize" in src and not isinstance(src["fontSize"], bool):
            try:
                curr["fontSize"] = max(12, min(24, int(round(float(src["fontSize"])))))
            except (TypeError, ValueError):
                pass
        if "defaultZoom" in src and not isinstance(src["defaultZoom"], bool):
            try:
                z = int(round(float(src["defaultZoom"])))
                if z in {80, 90, 100, 110, 125}:
                    curr["defaultZoom"] = z
            except (TypeError, ValueError):
                pass
        if "streakGoalWords" in src and not isinstance(src["streakGoalWords"], bool):
            try:
                curr["streakGoalWords"] = max(50, min(5000, int(round(float(src["streakGoalWords"])))))
            except (TypeError, ValueError):
                pass
    return curr

DEFAULT_UI_PREFS: dict[str, Any] = {
    "ui_scale": 100,
    "ui_density": "balanced",
    "corner_style": "rounded",
    "bg_effects": True,
    "card_fx": True,
    "splash_speed": "fast",
    "start_view": "hub",
    "confirm_deletes": True,
    "language": "es",
    "icon_style": "vivid",
    "tutorial_completed": False,
    "onboarding_completed": False,
    "onboarding_step": 0,
    "onboarding_profile": {},
    "tour_progress": {},
    "chart_motion": True,
    "ui_layout": "bento",
    "week_start": "monday",
    "due_day_mode": "day_of_month",
    "hub_primary_module": "finance",
    "module_states": {
        "finance": True,
        "growth": True,
        "entertainment": True,
        "wiki": True,
        "strata": True,
    },
}


def _normalize_ui_prefs(raw: Any, base: Any = None) -> dict[str, Any]:
    """Normaliza y valida preferencias de UI aplicando defaults seguros."""
    curr = {
        **DEFAULT_UI_PREFS,
        "module_states": dict(DEFAULT_UI_PREFS["module_states"]),
        "onboarding_profile": {},
        "tour_progress": {},
    }
    for src in (base, raw):
        if not isinstance(src, dict):
            continue
        if "ui_scale" in src and not isinstance(src["ui_scale"], bool):
            raw_scale = src["ui_scale"]
            parsed_scale: int | None = None
            if isinstance(raw_scale, int):
                parsed_scale = raw_scale
            elif isinstance(raw_scale, float) and raw_scale.is_integer():
                parsed_scale = int(raw_scale)
            elif isinstance(raw_scale, str) and raw_scale.strip().isdigit():
                parsed_scale = int(raw_scale.strip())
            if parsed_scale in {90, 100, 110}:
                curr["ui_scale"] = parsed_scale
        if src.get("ui_density") in {"compact", "balanced", "comfortable"}:
            curr["ui_density"] = src["ui_density"]
        if src.get("corner_style") in {"sharp", "rounded", "soft"}:
            curr["corner_style"] = src["corner_style"]
        if isinstance(src.get("bg_effects"), bool):
            curr["bg_effects"] = src["bg_effects"]
        if isinstance(src.get("card_fx"), bool):
            curr["card_fx"] = src["card_fx"]
        if src.get("splash_speed") in {"fast", "normal", "off"}:
            curr["splash_speed"] = src["splash_speed"]
        if src.get("start_view") in {"hub", "today", "missions", "treasury", "codex-index", "last"}:
            curr["start_view"] = src["start_view"]
        if isinstance(src.get("confirm_deletes"), bool):
            curr["confirm_deletes"] = src["confirm_deletes"]
        if src.get("language") in {"es", "en"}:
            curr["language"] = src["language"]
        if src.get("icon_style") in {"vivid", "translucent"}:
            curr["icon_style"] = src["icon_style"]
        if isinstance(src.get("tutorial_completed"), bool):
            curr["tutorial_completed"] = src["tutorial_completed"]
        if isinstance(src.get("onboarding_completed"), bool):
            curr["onboarding_completed"] = src["onboarding_completed"]
        if "onboarding_step" in src and not isinstance(src["onboarding_step"], bool):
            try:
                st_val = int(src["onboarding_step"])
                if 0 <= st_val <= 5:
                    curr["onboarding_step"] = st_val
            except Exception:
                pass
        if isinstance(src.get("onboarding_profile"), dict):
            curr["onboarding_profile"] = dict(src["onboarding_profile"])
        if isinstance(src.get("tour_progress"), dict):
            curr["tour_progress"] = dict(src["tour_progress"])
        if isinstance(src.get("chart_motion"), bool):
            curr["chart_motion"] = src["chart_motion"]
        if src.get("ui_layout") in {"standard", "bento", "dock", "director"}:
            curr["ui_layout"] = src["ui_layout"]
        if src.get("week_start") in {"monday", "sunday"}:
            curr["week_start"] = src["week_start"]
        if src.get("due_day_mode") in {"day_of_month", "weekday"}:
            curr["due_day_mode"] = src["due_day_mode"]
        if src.get("hub_primary_module") in {"finance", "growth", "entertainment", "wiki", "strata"}:
            curr["hub_primary_module"] = src["hub_primary_module"]
        raw_mods = src.get("module_states")
        if isinstance(raw_mods, dict):
            for mod_key in ("finance", "growth", "entertainment", "wiki", "strata"):
                if isinstance(raw_mods.get(mod_key), bool):
                    curr["module_states"][mod_key] = raw_mods[mod_key]
    return curr


def _build_client_config(
    cfg: dict[str, Any],
    *,
    media_base_url: str | None = None,
    posters_base_url: str | None = None,
) -> dict[str, Any]:
    """Construye la vista de configuración segura enviada al frontend."""
    out: dict[str, Any] = {
        "theme": cfg["theme"],
        "animations": cfg.get("animations", "full"),
        "active_codex_slug": cfg["active_codex_slug"],
        "encryption": cfg["encryption"],
        "regional": cfg.get("regional", {"currency": "ARS", "salary_day": 1, "daily_streak_goal": 2}),
        "strata_prefs": _normalize_strata_prefs(cfg.get("strata_prefs")),
        "ui_prefs": _normalize_ui_prefs(cfg.get("ui_prefs")),
        "desktop_prefs": normalize_desktop_prefs(cfg.get("desktop_prefs")),
    }
    if media_base_url is not None:
        out["media_base_url"] = media_base_url
    if posters_base_url is not None:
        out["posters_base_url"] = posters_base_url
    return out


def _normalize_fx_payment_fields(raw: dict[str, Any]) -> dict[str, Any]:
    """Normaliza metadatos opcionales de pago en USD convertido a moneda local (ej. Arq 0% imp.)."""
    out: dict[str, Any] = {}
    if "fx_usd_cents" in raw:
        val = raw.get("fx_usd_cents")
        out["fx_usd_cents"] = None if val is None else validate_cents(val, allow_zero=True, allow_negative=False)
    if "fx_rate" in raw:
        val = raw.get("fx_rate")
        if val is None:
            out["fx_rate"] = None
        elif isinstance(val, bool) or not isinstance(val, (int, float)) or not math.isfinite(float(val)) or float(val) < 0 or float(val) > 1_000_000:
            raise SecurityViolationError("INVALID_RATE", "Cotización USD inválida.")
        else:
            out["fx_rate"] = round(float(val), 4)
    if "fx_tax_pct" in raw:
        val = raw.get("fx_tax_pct")
        if val is None:
            out["fx_tax_pct"] = None
        elif isinstance(val, bool) or not isinstance(val, (int, float)) or not math.isfinite(float(val)) or float(val) < 0 or float(val) > 500:
            raise SecurityViolationError("INVALID_TAX_PCT", "Porcentaje de impuesto inválido (0-500%).")
        else:
            out["fx_tax_pct"] = round(float(val), 4)
    if "fx_payment_mode" in raw:
        val = raw.get("fx_payment_mode")
        if val is None or val == "":
            out["fx_payment_mode"] = None
        else:
            out["fx_payment_mode"] = validate_short_text(val, "fx_payment_mode", max_len=40)
    return out


ARGENTINA_HOLIDAYS_2026_2027: frozenset[str] = frozenset(
    {
        # Feriados Nacionales Argentina 2026
        "2026-01-01",
        "2026-02-16",
        "2026-02-17",
        "2026-03-24",
        "2026-04-02",
        "2026-04-03",
        "2026-05-01",
        "2026-05-25",
        "2026-06-15",
        "2026-06-20",
        "2026-07-09",
        "2026-08-17",
        "2026-10-12",
        "2026-11-23",
        "2026-12-08",
        "2026-12-25",
        # Feriados Nacionales Argentina 2027
        "2027-01-01",
        "2027-02-08",
        "2027-02-09",
        "2027-03-24",
        "2027-03-26",
        "2027-04-02",
        "2027-05-01",
        "2027-05-25",
        "2027-06-20",
        "2027-06-21",
        "2027-07-09",
        "2027-08-16",
        "2027-10-11",
        "2027-11-22",
        "2027-12-08",
        "2027-12-25",
    }
)


def is_business_day_ar(d_obj: date | str, custom_holidays: set[str] | frozenset[str] | None = None) -> bool:
    """Retorna True si la fecha es día hábil bancario (Lunes a Viernes excluyendo feriados AR)."""
    if isinstance(d_obj, str):
        d_obj = date.fromisoformat(d_obj[:10])
    if d_obj.weekday() >= 5:
        return False
    iso = d_obj.isoformat()
    shared_holidays = load_ar_holidays()
    if iso in shared_holidays or iso in ARGENTINA_HOLIDAYS_2026_2027:
        return False
    if custom_holidays and iso in custom_holidays:
        return False
    return True


def resolve_recurring_date_for_ym(
    item: dict[str, Any],
    ym: str,
    custom_holidays: set[str] | frozenset[str] | None = None,
) -> str:
    """Resuelve la fecha calendario exacta (YYYY-MM-DD) de un movimiento fijo en el mes dado."""
    try:
        year_s, month_s = str(ym).split("-", 1)
        year, month = int(year_s), int(month_s)
        if not (1 <= month <= 12):
            raise ValueError("Invalid month")
        last_day = calendar.monthrange(year, month)[1]
    except Exception:
        year, month, last_day = 2026, 1, 31

    ym_key = f"{year:04d}-{month:02d}"
    overrides = item.get("month_overrides") if isinstance(item, dict) else None
    if isinstance(overrides, dict):
        ov = str(overrides.get(ym_key) or "").strip()
        if re.match(r"^\d{4}-\d{2}-\d{2}$", ov):
            return ov

    sched = item.get("schedule_type") or item.get("due_schedule_type")
    if sched not in {"day_of_month", "nth_weekday", "nth_business_day", "last_day", "last_business_day"}:
        sched = "day_of_month"
    wk_adj = item.get("weekend_adjust")
    if wk_adj not in {"none", "prev_business", "next_business"}:
        wk_adj = "none"

    if sched == "nth_business_day":
        try:
            biz_ord = max(1, min(22, int(item.get("business_day_ordinal", 1) or 1)))
        except (TypeError, ValueError):
            biz_ord = 1
        biz_days = [
            d for d in range(1, last_day + 1) if is_business_day_ar(date(year, month, d), custom_holidays)
        ]
        resolved_day = biz_days[min(biz_ord - 1, len(biz_days) - 1)] if biz_days else 1
        return f"{year:04d}-{month:02d}-{resolved_day:02d}"

    if sched == "nth_weekday":
        try:
            weekday = max(0, min(6, int(item.get("weekday", 0))))
        except (TypeError, ValueError):
            weekday = 0
        try:
            ordinal = int(item.get("week_ordinal", 1))
        except (TypeError, ValueError):
            ordinal = 1
        if ordinal not in {1, 2, 3, 4, -1}:
            ordinal = 1
        matches = [d for d in range(1, last_day + 1) if date(year, month, d).weekday() == weekday]
        resolved_day = matches[-1] if ordinal == -1 else matches[min(ordinal - 1, len(matches) - 1)]
        return f"{year:04d}-{month:02d}-{resolved_day:02d}"

    if sched == "last_business_day":
        d = last_day
        while d > 1 and not is_business_day_ar(date(year, month, d), custom_holidays):
            d -= 1
        return f"{year:04d}-{month:02d}-{d:02d}"

    try:
        dom = max(1, min(last_day, int(item.get("day_of_month", item.get("due_day", 1)))))
    except (TypeError, ValueError):
        dom = 1
    d = last_day if sched == "last_day" else dom

    if wk_adj != "none":
        cur = d
        if not is_business_day_ar(date(year, month, cur), custom_holidays):
            if wk_adj == "prev_business":
                while cur > 1 and not is_business_day_ar(date(year, month, cur), custom_holidays):
                    cur -= 1
                if not is_business_day_ar(date(year, month, cur), custom_holidays):
                    cur = d
                    while cur < last_day and not is_business_day_ar(date(year, month, cur), custom_holidays):
                        cur += 1
            else:
                while cur < last_day and not is_business_day_ar(date(year, month, cur), custom_holidays):
                    cur += 1
                if not is_business_day_ar(date(year, month, cur), custom_holidays):
                    cur = d
                    while cur > 1 and not is_business_day_ar(date(year, month, cur), custom_holidays):
                        cur -= 1
        d = cur
    return f"{year:04d}-{month:02d}-{d:02d}"


def _normalize_crop(raw: Any, field_name: str) -> dict[str, float]:
    """Normaliza coordenadas de encuadre {x: 0..100, y: 0..100, zoom: 1.0..3.0}."""
    if not isinstance(raw, dict):
        raise SecurityViolationError(
            "INVALID_CROP",
            f"El encuadre '{field_name}' debe ser un objeto {{x, y, zoom}}.",
        )
    rx = raw.get("x", 50.0)
    ry = raw.get("y", 50.0)
    rz = raw.get("zoom", 1.0)
    for lbl, val in (("x", rx), ("y", ry), ("zoom", rz)):
        if isinstance(val, bool) or not isinstance(val, (int, float)) or not math.isfinite(float(val)):
            raise SecurityViolationError("INVALID_CROP", f"Valor numérico inválido en '{field_name}.{lbl}'.")
    return {
        "x": round(max(0.0, min(100.0, float(rx))), 2),
        "y": round(max(0.0, min(100.0, float(ry))), 2),
        "zoom": round(max(1.0, min(3.0, float(rz))), 2),
    }


def validate_operator_image_data_url(value: Any, field_name: str) -> str:
    """Valida avatar/banner offline: vacío, ruta 'data/media/...' o data:image/(png|jpeg|webp|gif);base64,..."""
    if value is None or value == "":
        return ""
    if not isinstance(value, str):
        raise SecurityViolationError("INVALID_IMAGE", f"El campo '{field_name}' debe ser texto.")
    cleaned = value.strip()
    if not cleaned:
        return ""
    if cleaned.startswith("data/media/") or cleaned.startswith("data\\media\\"):
        return validate_media_rel_path(cleaned)
    lowered = cleaned.lower()
    if "http://" in lowered or "https://" in lowered or "image/svg" in lowered:
        raise SecurityViolationError(
            "UNSAFE_IMAGE_URI",
            f"El campo '{field_name}' solo permite imágenes locales en data/media/ o Base64.",
        )
    match = _OPERATOR_DATA_IMAGE_RE.match(cleaned)
    if not match:
        raise SecurityViolationError(
            "UNSAFE_IMAGE_URI",
            f"El campo '{field_name}' requiere 'data/media/...' o data:image/(png|jpeg|webp|gif);base64,...",
        )
    b64_clean = re.sub(r"\s+", "", match.group(2))
    if not b64_clean:
        raise SecurityViolationError("INVALID_IMAGE", f"Base64 vacío en '{field_name}'.")
    try:
        raw = base64.b64decode(b64_clean, validate=True)
    except Exception as exc:
        raise SecurityViolationError("INVALID_IMAGE", f"Codificación Base64 inválida en '{field_name}'.") from exc
    if not raw:
        raise SecurityViolationError("INVALID_IMAGE", f"Datos de imagen vacíos en '{field_name}'.")
    if len(raw) > MAX_MEDIA_FILE_BYTES:
        raise SecurityViolationError("IMAGE_TOO_LARGE", f"El campo '{field_name}' supera los 50 MB.")
    mime, _ = detect_media_ext_by_magic(raw)
    return f"data:{mime};base64,{b64_clean}"


def _iso_week_key(d: date) -> str:
    iso_y, iso_w, _ = d.isocalendar()
    return f"{iso_y}-W{iso_w:02d}"


def _parse_iso_date(value: Any, field_name: str = "date") -> date:
    if not isinstance(value, str) or len(value) != 10:
        raise SecurityViolationError("INVALID_DATE", f"Fecha inválida en '{field_name}' (use YYYY-MM-DD).")
    try:
        return datetime.strptime(value, "%Y-%m-%d").date()
    except ValueError as exc:
        raise SecurityViolationError("INVALID_DATE", f"Fecha fuera de calendario en '{field_name}'.") from exc


def compute_economy(state: dict[str, Any], now_dt: datetime | None = None) -> dict[str, Any]:
    """Calcula XP total, XP por atributo, nivel, créditos y métricas de tesorería desde el ledger."""
    now = now_dt or datetime.now().astimezone()
    curr_ym = now.strftime("%Y-%m")

    attr_xp: dict[str, int] = {a: 0 for a in ATTRIBUTES_ENUM}
    total_xp = 0
    credits = 0

    for entry in state.get("ledger", []):
        if entry.get("deleted_at") is not None:
            continue
        xp_val = int(entry.get("xp", 0))
        cr_val = int(entry.get("credits", 0))
        total_xp += xp_val
        credits += cr_val
        attr = entry.get("attribute")
        if attr in attr_xp:
            attr_xp[attr] += xp_val

    for a in ATTRIBUTES_ENUM:
        attr_xp[a] = max(0, attr_xp[a])
    total_xp = max(0, total_xp)

    level = 1 + (total_xp // 1000)
    level_xp = total_xp % 1000

    treasury = state.get("treasury", {})
    balance_cents = int(treasury.get("opening_balance_cents", 0))
    month_income_cents = 0
    month_expense_cents = 0

    for tx in treasury.get("transactions", []):
        if tx.get("deleted_at") is not None:
            continue
        amt = int(tx["amount_cents"])
        is_curr_month = str(tx.get("date", "")).startswith(curr_ym)
        if tx["kind"] == "transfer":
            # Transferencias internas no alteran saldo consolidado ni cuentan como gasto/ingreso mensual
            continue
        if tx["kind"] == "income":
            balance_cents += amt
            if is_curr_month:
                month_income_cents += amt
        else:
            balance_cents -= amt
            if is_curr_month:
                month_expense_cents += amt

    savings_rate = 0.0
    if month_income_cents > 0:
        savings_rate = round(((month_income_cents - month_expense_cents) / month_income_cents) * 100.0, 1)

    # Conteo de misiones completadas en campaña activa
    completed_missions = 0
    total_missions = 0
    active_camp_id = state.get("campaigns", {}).get("active_campaign_id", "")
    for camp in state.get("campaigns", {}).get("items", []):
        if camp.get("deleted_at") is None and camp["id"] == active_camp_id:
            for n in camp.get("nodes", []):
                if n.get("deleted_at") is None:
                    total_missions += 1
                    if n.get("completed"):
                        completed_missions += 1

    return {
        "total_xp": total_xp,
        "level": level,
        "level_xp": level_xp,
        "xp_per_level": 1000,
        "credits": credits,
        "attributes": attr_xp,
        "treasury_summary": {
            "balance_cents": balance_cents,
            "month_income_cents": month_income_cents,
            "month_expense_cents": month_expense_cents,
            "savings_rate": savings_rate,
            "monthly_budget_cents": int(treasury.get("monthly_budget_cents", 0)),
        },
        "stock_summary": compute_stock_metrics(treasury, curr_ym=curr_ym, today_str=today_local_str()),
        "missions_summary": {
            "completed": completed_missions,
            "total": total_missions,
        },
    }


def compute_stock_item_value(
    item: dict[str, Any],
    *,
    usd_rates: dict[str, float] | None = None,
    ipc_factor: float | None = None,
) -> float:
    """Calcula el valor remanente/estimado actual de un ítem (Consumible, Colección o Bien Durable). Jamás suma a Liquidez."""
    if not isinstance(item, dict):
        return 0.0
    if str(item.get("status") or "active") != "active":
        return 0.0

    kind = str(item.get("kind") or "consumable")
    total_cost = max(0.0, float(item.get("total_cost") or 0.0))

    if kind in {"collection", "durable", "clothing"}:
        val_mode = str(item.get("valuation_mode") or "manual")
        mult = max(0.05, min(3.0, float(item.get("valuation_condition_mult") if item.get("valuation_condition_mult") is not None else 1.0)))
        if val_mode == "usd":
            usd_amt = item.get("valuation_usd_amount")
            src = str(item.get("valuation_usd_source") or "blue")
            rate = float((usd_rates or {}).get(src) or (usd_rates or {}).get("blue") or 0.0)
            if usd_amt is not None and float(usd_amt) > 0.0 and rate > 0.0:
                return round(float(usd_amt) * rate * mult, 2)
        elif val_mode == "ipc" and ipc_factor is not None and ipc_factor > 0.0 and total_cost > 0.0:
            return round(total_cost * ipc_factor * mult, 2)
        est = item.get("estimated_value")
        base_val = float(est) if est is not None else total_cost
        return round(max(0.0, base_val), 2)

    mode = str(item.get("mode") or "units")
    if mode == "percent":
        pct = max(0.0, min(100.0, float(item.get("remaining_pct") or 0.0)))
        spares = max(0, int(item.get("sealed_spares") or 0))
        rep_raw = item.get("replacement_unit_cost")
        spare_unit_val = float(rep_raw) if (rep_raw is not None and float(rep_raw) > 0.0) else total_cost
        return round(total_cost * (pct / 100.0) + spares * spare_unit_val, 2)
    init_qty = max(0.0, float(item.get("initial_qty") or 0.0))
    rem_qty = max(0.0, float(item.get("remaining_qty") or 0.0))
    if init_qty <= 0.0:
        return 0.0
    return round((total_cost / init_qty) * rem_qty, 2)


def is_stock_item_low(item: dict[str, Any]) -> bool:
    """Determina si un ítem CONSUMIBLE activo está por debajo o en su umbral mínimo de reposición."""
    if not isinstance(item, dict):
        return False
    if str(item.get("status") or "active") != "active":
        return False
    if str(item.get("kind") or "consumable") != "consumable":
        return False
    mode = str(item.get("mode") or "units")
    if mode == "percent":
        pct = max(0.0, min(100.0, float(item.get("remaining_pct") or 0.0)))
        thr = float(item.get("min_threshold") if item.get("min_threshold") is not None else 20.0)
        return pct <= 0.0 or pct <= thr
    rem_qty = max(0.0, float(item.get("remaining_qty") or 0.0))
    thr = float(item.get("min_threshold") if item.get("min_threshold") is not None else 1.0)
    return rem_qty <= 0.0 or rem_qty <= thr


def compute_stock_item_restock_cost(item: dict[str, Any]) -> float:
    """Estima el costo de reposición de un ítem consumible (priorizando replacement_unit_cost si fue cargado)."""
    if not isinstance(item, dict) or str(item.get("kind") or "consumable") != "consumable":
        return 0.0
    mode = str(item.get("mode") or "units")
    rep_raw = item.get("replacement_unit_cost")
    rep_cost = float(rep_raw) if (rep_raw is not None and float(rep_raw) > 0.0) else None
    total_cost = max(0.0, float(item.get("total_cost") or 0.0))
    if mode == "percent":
        return round(rep_cost if rep_cost is not None else total_cost, 2)
    init_qty = max(1.0, float(item.get("initial_qty") or 1.0))
    rem_qty = max(0.0, float(item.get("remaining_qty") or 0.0))
    needed = max(1.0, init_qty - rem_qty)
    unit_cost = rep_cost if rep_cost is not None else (total_cost / init_qty)
    return round(max(0.0, needed * unit_cost), 2)


def compute_stock_metrics(
    treasury: dict[str, Any],
    *,
    curr_ym: str | None = None,
    today_str: str | None = None,
    usd_rates: dict[str, float] | None = None,
) -> dict[str, Any]:
    """Calcula métricas financieras independientes de Despensa y Stock (Consumibles, Colección y Bienes Durables)."""
    today_iso = str(today_str or today_local_str())[:10]
    ym = str(curr_ym or today_iso[:7])[:7]
    inv = treasury.get("stock_inventory") if isinstance(treasury, dict) else None
    items = inv.get("items") if isinstance(inv, dict) and isinstance(inv.get("items"), list) else []
    log = inv.get("consumption_log") if isinstance(inv, dict) and isinstance(inv.get("consumption_log"), list) else []

    try:
        today_dt = date.fromisoformat(today_iso)
    except ValueError:
        today_dt = date.today()
    cutoff_30 = today_dt - timedelta(days=29)
    cutoff_365 = today_dt - timedelta(days=364)

    consumables_total = 0.0
    collection_total = 0.0
    durables_total = 0.0
    clothing_total = 0.0
    restock_cost = 0.0
    inflation_savings = 0.0
    low_count = 0
    active_items_count = 0
    consumables_count = 0
    collection_count = 0
    durables_count = 0
    clothing_count = 0
    clothing_donate_count = 0
    insured_count = 0
    expiring_insurance_count = 0
    expiring_warranty_count = 0
    upcoming_maintenance_count = 0
    lent_count = 0
    linked_entertainment_count = 0
    monthly_insurance_cost = 0.0
    annual_maintenance_cost = 0.0

    for it in items:
        if not isinstance(it, dict):
            continue
        if str(it.get("status") or "active") != "active":
            continue
        active_items_count += 1
        kind = str(it.get("kind") or "consumable")
        val = compute_stock_item_value(it, usd_rates=usd_rates)

        if it.get("lent_to"):
            lent_count += 1

        if kind == "collection":
            collection_count += 1
            collection_total += val
            if it.get("linked_entertainment_id"):
                linked_entertainment_count += 1
        elif kind == "clothing":
            clothing_count += 1
            clothing_total += val
            if str(it.get("condition") or "") in {"donate_sell", "worn"}:
                clothing_donate_count += 1
        elif kind == "durable":
            durables_count += 1
            durables_total += val
            ins = it.get("insurance")
            if isinstance(ins, dict) and ins.get("enabled"):
                insured_count += 1
                icost = max(0.0, float(ins.get("cost") or 0.0))
                monthly_insurance_cost += icost / 12.0 if ins.get("period") == "annual" else icost
                exp_s = str(ins.get("expires_at") or "")[:10]
                if exp_s:
                    try:
                        diff_d = (date.fromisoformat(exp_s) - today_dt).days
                        if diff_d <= 30:
                            expiring_insurance_count += 1
                    except ValueError:
                        pass
            war_s = str(it.get("warranty_until") or "")[:10]
            if war_s:
                try:
                    diff_w = (date.fromisoformat(war_s) - today_dt).days
                    if 0 <= diff_w <= 30:
                        expiring_warranty_count += 1
                except ValueError:
                    pass
            nm_s = str(it.get("next_maintenance_at") or "")[:10]
            if nm_s:
                try:
                    diff_m = (date.fromisoformat(nm_s) - today_dt).days
                    if diff_m <= 30:
                        upcoming_maintenance_count += 1
                except ValueError:
                    pass
            for m_ev in it.get("maintenance_log") or []:
                if not isinstance(m_ev, dict):
                    continue
                md_s = str(m_ev.get("date") or "")[:10]
                m_cost = max(0.0, float(m_ev.get("cost") or 0.0))
                try:
                    if cutoff_365 <= date.fromisoformat(md_s) <= today_dt:
                        annual_maintenance_cost += m_cost
                except ValueError:
                    pass
        else:
            consumables_count += 1
            consumables_total += val
            if is_stock_item_low(it):
                low_count += 1
                restock_cost += compute_stock_item_restock_cost(it)
            rep_raw = it.get("replacement_unit_cost")
            if rep_raw is not None and float(rep_raw) > 0.0:
                rep = float(rep_raw)
                t_cost = max(0.0, float(it.get("total_cost") or 0.0))
                if str(it.get("mode") or "units") == "percent":
                    pct = max(0.0, min(100.0, float(it.get("remaining_pct") or 0.0)))
                    inflation_savings += max(0.0, (rep - t_cost) * (pct / 100.0))
                else:
                    init_q = max(0.0, float(it.get("initial_qty") or 0.0))
                    rem_q = max(0.0, float(it.get("remaining_qty") or 0.0))
                    if init_q > 0.0:
                        unit_c = t_cost / init_q
                        inflation_savings += max(0.0, (rep - unit_c) * rem_q)

    monthly_consumed = 0.0
    recent_consumed = 0.0
    recent_dates: list[date] = []

    for ev in log:
        if not isinstance(ev, dict):
            continue
        ev_type = str(ev.get("type") or "")
        if ev_type not in {"consume", "discard"}:
            continue
        d_str = str(ev.get("date") or "")[:10]
        val = max(0.0, float(ev.get("delta_value") or 0.0))
        if d_str.startswith(ym):
            monthly_consumed += val
        try:
            ev_dt = date.fromisoformat(d_str)
            if cutoff_30 <= ev_dt <= today_dt:
                recent_consumed += val
                recent_dates.append(ev_dt)
        except ValueError:
            continue

    autonomy_days = 0.0
    if recent_consumed > 0.0 and consumables_total > 0.0 and recent_dates:
        earliest_dt = min(recent_dates)
        span_days = max(1, min(30, (today_dt - earliest_dt).days + 1))
        daily_burn = recent_consumed / span_days
        if daily_burn > 0.0:
            autonomy_days = round(consumables_total / daily_burn, 1)

    valuated_total = consumables_total + collection_total + durables_total + clothing_total
    monthly_ownership_cost = monthly_insurance_cost + (annual_maintenance_cost / 12.0)

    return {
        "stock_valuated_total": round(valuated_total, 2),
        "consumables_total": round(consumables_total, 2),
        "collection_total": round(collection_total, 2),
        "durables_total": round(durables_total, 2),
        "clothing_total": round(clothing_total, 2),
        "stock_monthly_consumed": round(monthly_consumed, 2),
        "stock_restock_cost": round(restock_cost, 2),
        "stock_inflation_savings": round(inflation_savings, 2),
        "stock_autonomy_days": autonomy_days,
        "low_stock_count": low_count,
        "total_items": active_items_count,
        "consumables_count": consumables_count,
        "collection_count": collection_count,
        "durables_count": durables_count,
        "clothing_count": clothing_count,
        "clothing_donate_count": clothing_donate_count,
        "insured_count": insured_count,
        "expiring_insurance_count": expiring_insurance_count,
        "expiring_warranty_count": expiring_warranty_count,
        "upcoming_maintenance_count": upcoming_maintenance_count,
        "lent_count": lent_count,
        "linked_entertainment_count": linked_entertainment_count,
        "monthly_insurance_cost": round(monthly_insurance_cost, 2),
        "annual_maintenance_cost": round(annual_maintenance_cost, 2),
        "monthly_ownership_cost": round(monthly_ownership_cost, 2),
    }


def compute_bi_solvency_metrics(
    treasury: dict[str, Any] | None,
    *,
    anchor_ym: str | None = None,
    usd_rates: dict[str, float] | None = None,
) -> dict[str, Any]:
    """Calcula los 3 KPIs de Solvencia y Patrimonio Real para BI Personal:
    1) Patrimonio Financiero Neto Real = Liquidez + Portafolio - Deudas activas - Servicios/Fijos adeudados del mes.
    2) Patrimonio Total Real = Patrimonio Financiero Neto Real + Consumibles + Colección y Ocio + Bienes Durables (USD/IPC).
    3) Carga de Pasivos y Cobertura = (Deudas + Servicios adeudados) vs Liquidez y Patrimonio Financiero Neto.
    """
    tr = treasury if isinstance(treasury, dict) else {}
    ym = str(anchor_ym or datetime.now().astimezone().strftime("%Y-%m"))[:7]

    # 1. Liquidez disponible (cuentas activas no tarjeta: saldo inicial + ingresos - gastos)
    raw_accounts = tr.get("sub_accounts") if isinstance(tr.get("sub_accounts"), list) and tr.get("sub_accounts") else (tr.get("accounts") or [])
    accounts = [
        a for a in raw_accounts
        if isinstance(a, dict)
        and not a.get("archived")
        and not a.get("is_credit_card")
        and str(a.get("type") or "").lower() != "credit_card"
    ]
    active_acc_ids = {str(a.get("id")) for a in accounts if a.get("id")}
    usd_ref = float((usd_rates or {}).get("mep") or (usd_rates or {}).get("blue") or (usd_rates or {}).get("oficial") or tr.get("usd_rate") or 1000.0)
    if usd_ref <= 0:
        usd_ref = 1000.0

    def _to_ars_cents(amt_c: int, cur_code: str) -> int:
        if str(cur_code or "ARS").upper() == "USD":
            return int(round(amt_c * usd_ref))
        return amt_c

    if accounts:
        init_cents = sum(
            _to_ars_cents(
                int(a.get("initial_cents") if a.get("initial_cents") is not None else (a.get("initial_balance_cents") or 0)),
                str(a.get("currency") or "ARS"),
            )
            for a in accounts
        )
    else:
        init_cents = int(tr.get("opening_balance_cents") or 0)
    acc_currency = {str(a.get("id")): str(a.get("currency") or "ARS").upper() for a in accounts if a.get("id")}
    tx_net = 0
    txs = [t for t in (tr.get("transactions") or []) if isinstance(t, dict) and t.get("deleted_at") is None]
    for tx in txs:
        acc_id = tx.get("account_id")
        if active_acc_ids and acc_id and str(acc_id) not in active_acc_ids:
            continue
        amt = _to_ars_cents(int(tx.get("amount_cents") or 0), acc_currency.get(str(acc_id or ""), "ARS"))
        if tx.get("kind") == "income":
            tx_net += amt
        elif tx.get("kind") == "expense":
            tx_net -= amt
    liquidity_cents = init_cents + tx_net

    # 2. Portafolio / Inversiones activas
    portfolio_cents = 0
    for inv in (tr.get("investments") or []):
        if not isinstance(inv, dict) or inv.get("redeemed") or inv.get("archived"):
            continue
        inv_cur = str(inv.get("currency") or ("USD" if "usd" in str(inv.get("asset_type") or "").lower() else "ARS")).upper()
        cur_val = inv.get("current_value_cents")
        cap_val = inv.get("capital_cents")
        if cur_val is not None:
            portfolio_cents += max(0, _to_ars_cents(int(cur_val or 0), inv_cur))
        elif cap_val is not None and str(inv.get("mode") or "").lower() in {"plazo_fijo", "remunerada", ""}:
            portfolio_cents += max(0, _to_ars_cents(int(cap_val or 0), inv_cur))
        elif inv.get("units") is not None and (inv.get("last_price") is not None or inv.get("avg_price") is not None):
            u_qty = float(inv.get("units") or 0)
            u_price = float(inv.get("last_price") if inv.get("last_price") is not None else (inv.get("avg_price") or 0))
            portfolio_cents += max(0, _to_ars_cents(int(round(u_qty * u_price * 100.0)), inv_cur))
        else:
            qty = float(inv.get("quantity") or 0)
            price = float(inv.get("current_price_cents") or inv.get("avg_buy_price_cents") or 0)
            portfolio_cents += max(0, _to_ars_cents(int(round(qty * price)), inv_cur))

    # 3. Deudas activas (préstamos vigentes + cuotas pendientes + "Debo" pendientes)
    active_debts_cents = 0
    for ln in (tr.get("loans") or []):
        if not isinstance(ln, dict) or ln.get("archived") or ln.get("deleted_at"):
            continue
        if ln.get("paid_off") or str(ln.get("status") or "").lower() in {"paid", "paid_off"}:
            continue
        rem_bal = ln.get("remaining_balance_cents")
        rem_legacy = ln.get("remaining_cents")
        if rem_bal is not None:
            active_debts_cents += max(0, int(rem_bal or 0))
        elif rem_legacy is not None:
            active_debts_cents += max(0, int(rem_legacy or 0))
        elif ln.get("remaining_installments") is not None and ln.get("monthly_payment_cents") is not None:
            active_debts_cents += max(0, int(ln.get("remaining_installments") or 0)) * max(0, int(ln.get("monthly_payment_cents") or 0))
        else:
            total_p = max(0, int(ln.get("total_cents") or ln.get("principal_cents") or 0))
            paid_p = max(0, int(ln.get("paid_cents") or 0))
            active_debts_cents += max(0, total_p - paid_p)
    for inst in (tr.get("installments") or []):
        if not isinstance(inst, dict) or inst.get("archived") or inst.get("deleted_at"):
            continue
        total_c = max(0, int(inst.get("total_cuotas") or 0))
        paid_c = max(0, int(inst.get("paid_cuotas") or 0))
        cuota_amt = max(0, int(inst.get("cuota_cents") or 0))
        rem_c = max(0, total_c - paid_c)
        active_debts_cents += rem_c * cuota_amt
    for sd in (tr.get("shared_debts") or []):
        if not isinstance(sd, dict) or sd.get("deleted_at"):
            continue
        if sd.get("direction") == "i_owe" and sd.get("status") != "settled":
            active_debts_cents += max(0, int(sd.get("amount_cents") or 0))

    # 4. Servicios / Fijos adeudados del mes (obligations no pagadas del período + fijos del mes no registrados)
    pending_obligations_cents = 0
    paid_obl_names: set[str] = set()
    for ob in (tr.get("obligations") or []):
        if not isinstance(ob, dict) or ob.get("deleted_at"):
            continue
        term_ym = str(ob.get("terminated_after_ym") or "").strip()[:7]
        if term_ym and ym > term_ym:
            continue
        skipped_ms = ob.get("skipped_months") if isinstance(ob.get("skipped_months"), list) else []
        if ym in skipped_ms:
            continue
        st = str(ob.get("status") or "pending").lower()
        paid_ym = str(ob.get("paid_ym") or "")
        is_paid_this_ym = (st == "paid" and (not paid_ym or paid_ym == ym))
        if is_paid_this_ym:
            paid_obl_names.add(str(ob.get("name") or "").strip().lower())
            continue
        pending_obligations_cents += max(0, int(ob.get("amount_cents") or 0))
    for rec in (tr.get("recurring_items") or []):
        if not isinstance(rec, dict) or rec.get("kind") != "expense" or rec.get("deleted_at") or rec.get("active") is False:
            continue
        rtitle = str(rec.get("title") or "").strip().lower()
        if rtitle and rtitle in paid_obl_names:
            continue
        already_logged = any(
            str(t.get("date") or "").startswith(ym)
            and rtitle
            and rtitle in str(t.get("concept") or "").lower()
            for t in txs
        )
        if not already_logged:
            pending_obligations_cents += max(0, int(rec.get("amount_cents") or 0))

    total_liabilities_cents = active_debts_cents + pending_obligations_cents
    net_real_financial_worth_cents = liquidity_cents + portfolio_cents - total_liabilities_cents

    # 5. Bienes físicos (Consumibles + Colección + Durables USD/IPC)
    sm = compute_stock_metrics(tr, usd_rates=usd_rates)
    consumables_cents = int(round(float(sm.get("consumables_total") or 0.0) * 100))
    collection_cents = int(round(float(sm.get("collection_total") or 0.0) * 100))
    durables_cents = int(round(float(sm.get("durables_total") or 0.0) * 100))
    physical_total_cents = consumables_cents + collection_cents + durables_cents
    total_real_worth_cents = net_real_financial_worth_cents + physical_total_cents

    # 6. Carga de Pasivos y Cobertura
    if total_liabilities_cents <= 0:
        pct_of_liquidity: float | None = 0.0
        per_100_liquid: float | None = 0.0
        status = "holgado"
    elif liquidity_cents <= 0:
        pct_of_liquidity = None
        per_100_liquid = None
        status = "exigido"
    else:
        ratio = (total_liabilities_cents / liquidity_cents) * 100.0
        pct_of_liquidity = round(ratio, 1)
        per_100_liquid = round(ratio, 1)
        if ratio <= 35.0:
            status = "holgado"
        elif ratio <= 75.0:
            status = "atencion"
        else:
            status = "exigido"

    pct_of_net_financial: float | None = (
        round((total_liabilities_cents / net_real_financial_worth_cents) * 100.0, 1)
        if net_real_financial_worth_cents > 0
        else (0.0 if total_liabilities_cents == 0 else None)
    )

    return {
        "anchor_ym": ym,
        "liquidity_cents": liquidity_cents,
        "portfolio_cents": portfolio_cents,
        "active_debts_cents": active_debts_cents,
        "pending_obligations_cents": pending_obligations_cents,
        "total_liabilities_cents": total_liabilities_cents,
        "net_real_financial_worth_cents": net_real_financial_worth_cents,
        "consumables_cents": consumables_cents,
        "collection_cents": collection_cents,
        "durables_cents": durables_cents,
        "physical_total_cents": physical_total_cents,
        "total_real_worth_cents": total_real_worth_cents,
        "liability_pct_of_liquidity": pct_of_liquidity,
        "liability_per_100_liquid": per_100_liquid,
        "liability_pct_of_net_financial": pct_of_net_financial,
        "solvency_status": status,
    }


class CommandEngine:
    """Motor determinista de negocio: revalida recompensas, idempotencia, rachas, ciclos y saldos."""

    def __init__(self, storage: LocalJsonBackend, logger: Any = None) -> None:
        self.storage = storage
        self.logger = logger

    def _device_id(self) -> str:
        return self.storage.load_config()["origin_device_id"]

    @staticmethod
    def _touch(entity: dict[str, Any], ts: str | None = None) -> None:
        entity["updated_at"] = ts or now_local_iso()
        entity["revision"] = int(entity.get("revision", 0)) + 1

    @staticmethod
    def _get_net_claim(ledger: list[dict[str, Any]], ref_id: str, cycle_key: str) -> tuple[int, int, str | None]:
        net_xp = 0
        net_cr = 0
        last_attr: str | None = None
        for entry in ledger:
            if entry.get("deleted_at") is not None:
                continue
            if entry.get("refId") == ref_id and entry.get("cycleKey") == cycle_key:
                net_xp += int(entry.get("xp", 0))
                net_cr += int(entry.get("credits", 0))
                if entry.get("attribute") in ATTRIBUTES_ENUM:
                    last_attr = entry["attribute"]
        return net_xp, net_cr, last_attr

    def _append_ledger(
        self,
        state: dict[str, Any],
        *,
        event_type: str,
        ref_id: str,
        cycle_key: str,
        xp: int,
        credits: int,
        energy: int = 0,
        attribute: str | None = None,
        now_iso: str | None = None,
    ) -> dict[str, Any]:
        stamp = now_iso or now_local_iso()
        dev_id = state["origin_device_id"]
        entry = {
            "id": new_uuid(),
            "ts": stamp,
            "type": event_type,
            "refId": ref_id,
            "cycleKey": cycle_key,
            "xp": int(xp),
            "credits": int(credits),
            "energy": int(energy),
            "attribute": attribute,
            **make_sync_fields(dev_id, stamp),
        }
        state["ledger"].append(entry)
        return entry

    def evaluate_cycles(self, state: dict[str, Any], now_dt: datetime | None = None) -> bool:
        """Evalúa reinicio diario/semanal (lunes) y protección automática de racha con escudos."""
        now = now_dt or datetime.now().astimezone()
        today = now.date()
        today_s = today.strftime("%Y-%m-%d")
        monday = today - timedelta(days=today.weekday())
        monday_s = monday.strftime("%Y-%m-%d")
        week_key = _iso_week_key(today)

        changed = False
        streak = state["operator"]["streak"]
        history: dict[str, str] = streak["history"]

        last_eval = _parse_iso_date(streak["last_evaluated_date"], "last_evaluated_date")
        if today > last_eval:
            cursor = last_eval
            while cursor < today:
                c_str = cursor.strftime("%Y-%m-%d")
                status = history.get(c_str, "pending")
                if status != "done" and status != "shield":
                    if int(streak["shields"]) > 0:
                        streak["shields"] = int(streak["shields"]) - 1
                        history[c_str] = "shield"
                    else:
                        history[c_str] = "missed"
                        streak["count"] = 0
                        streak["shield_progress"] = 0
                cursor += timedelta(days=1)

            history.setdefault(today_s, "pending")
            # Conservar últimos 30 días de historial para evitar crecimiento indefinido
            cutoff_s = (today - timedelta(days=30)).strftime("%Y-%m-%d")
            for k in [k for k in history.keys() if k < cutoff_s]:
                del history[k]
            streak["last_evaluated_date"] = today_s
            changed = True

        if today_s not in history:
            history[today_s] = "pending"
            changed = True

        energy = state["energy"]
        if today_s > energy["last_daily_reset"]:
            energy["current"] = min(int(energy["max"]), int(energy["daily_reset_amount"]))
            energy["last_daily_reset"] = today_s
            for t in state["tasks"]:
                if t.get("deleted_at") is None and t["category"] == "daily":
                    if t["completed_cycle"] != today_s:
                        t["completed_cycle"] = None
            changed = True

        if monday_s > energy["last_weekly_reset"]:
            energy["last_weekly_reset"] = monday_s
            for t in state["tasks"]:
                if t.get("deleted_at") is None and t["category"] == "weekly":
                    if t["completed_cycle"] != week_key:
                        t["completed_cycle"] = None
            changed = True

        return changed

    def _refresh_today_streak(self, state: dict[str, Any], today_s: str) -> None:
        streak = state["operator"]["streak"]
        goal = int(streak.get("daily_goal", 2))
        done_today = sum(
            1
            for t in state["tasks"]
            if t.get("deleted_at") is None
            and t["category"] == "daily"
            and t.get("completed_cycle") == today_s
        )
        prev_status = streak["history"].get(today_s, "pending")
        if done_today >= goal and prev_status != "done":
            streak["history"][today_s] = "done"
            streak["count"] = int(streak["count"]) + 1
            prog = int(streak["shield_progress"]) + 1
            if prog >= 3:
                streak["shields"] = min(99, int(streak["shields"]) + 1)
                prog = 0
            streak["shield_progress"] = prog
        elif done_today < goal and prev_status == "done":
            streak["history"][today_s] = "pending"
            streak["count"] = max(0, int(streak["count"]) - 1)
            if int(streak["shield_progress"]) == 0 and int(streak["shields"]) > 0:
                streak["shields"] = int(streak["shields"]) - 1
                streak["shield_progress"] = 2
            else:
                streak["shield_progress"] = max(0, int(streak["shield_progress"]) - 1)

    # --- Acciones de Operador, Sprint y Energía ---

    def update_operator(self, state: dict[str, Any], payload: dict[str, Any]) -> None:
        op = state["operator"]
        if "name" in payload:
            op["name"] = validate_short_text(payload["name"], "name", max_len=60)
        if "rank" in payload:
            op["rank"] = validate_short_text(payload["rank"], "rank", max_len=60)
        if "avatar_code" in payload:
            op["avatar_code"] = validate_short_text(payload["avatar_code"], "avatar_code", max_len=16)
        if "app_mode" in payload:
            mode = payload["app_mode"]
            if mode not in {"pro", "rpg"}:
                raise SecurityViolationError("INVALID_APP_MODE", "El modo debe ser 'pro' o 'rpg'.")
            op["app_mode"] = mode
        if "is_religious" in payload:
            op["is_religious"] = bool(payload["is_religious"])
        if "variable_income_enabled" in payload:
            op["variable_income_enabled"] = bool(payload["variable_income_enabled"])
        if "finance_profile" in payload:
            fp = str(payload.get("finance_profile") or "").strip().lower()
            if fp not in {"student", "professional"}:
                raise SecurityViolationError("INVALID_FINANCE_PROFILE", "Perfil financiero inválido (use 'student' o 'professional').")
            op["finance_profile"] = fp
        if "equipped_title_id" in payload:
            tid = payload["equipped_title_id"]
            op["equipped_title_id"] = validate_short_text(tid, "equipped_title_id", max_len=64) if tid else None
        if "avatar_data_url" in payload:
            op["avatar_data_url"] = validate_operator_image_data_url(
                payload["avatar_data_url"], "avatar_data_url"
            )
        if "banner_data_url" in payload:
            op["banner_data_url"] = validate_operator_image_data_url(
                payload["banner_data_url"], "banner_data_url"
            )
        if "avatar_crop" in payload:
            if payload["avatar_crop"] is None:
                op["avatar_crop"] = {"x": 50.0, "y": 50.0, "zoom": 1.0}
            else:
                op["avatar_crop"] = _normalize_crop(payload["avatar_crop"], "avatar_crop")
        if "banner_crop" in payload:
            if payload["banner_crop"] is None:
                op["banner_crop"] = {"x": 50.0, "y": 50.0, "zoom": 1.0}
            else:
                op["banner_crop"] = _normalize_crop(payload["banner_crop"], "banner_crop")
        if "daily_goal" in payload:
            goal = payload["daily_goal"]
            if isinstance(goal, bool) or not isinstance(goal, int) or not (1 <= goal <= 20):
                raise SecurityViolationError("INVALID_GOAL", "La meta diaria debe estar entre 1 y 20 encargos.")
            op["streak"]["daily_goal"] = goal
            self._refresh_today_streak(state, datetime.now().astimezone().strftime("%Y-%m-%d"))
        self._touch(op)
        event_bus.emit("operator.updated", {"id": op["id"]})

    def sprint_action(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        sub = validate_short_text(payload.get("op", ""), "op", max_len=32)
        sp = state["sprint"]
        en = state["energy"]
        now_ms = int(datetime.now().astimezone().timestamp() * 1000)

        if sub == "configure":
            if "duration_minutes" in payload:
                mins = payload["duration_minutes"]
                if isinstance(mins, bool) or not isinstance(mins, int) or not (1 <= mins <= 180):
                    raise SecurityViolationError("INVALID_DURATION", "Duración de sprint entre 1 y 180 minutos.")
                sp["duration_minutes"] = mins
                if not sp["running"]:
                    sp["paused_remaining_ms"] = mins * 60_000
            if "attribute" in payload:
                attr = payload["attribute"]
                if attr not in ATTRIBUTES_ENUM:
                    raise SecurityViolationError("INVALID_ATTRIBUTE", "Atributo inválido.")
                sp["attribute"] = attr
            return {"sprint": sp, "energy": en}

        if sub == "start":
            if sp["running"]:
                return {"sprint": sp, "energy": en}
            # Si es inicio fresco (no reanudación), consumir energía configurada
            full_ms = int(sp["duration_minutes"]) * 60_000
            rem_ms = int(sp["paused_remaining_ms"]) if int(sp["paused_remaining_ms"]) > 0 else full_ms
            if sp["started_id"] is None:
                cost = int(en["sprint_cost"])
                if int(en["current"]) < cost:
                    raise SecurityViolationError(
                        "INSUFFICIENT_ENERGY",
                        f"Energía insuficiente ({en['current']}/{cost}). Tome un descanso táctico.",
                    )
                en["current"] = int(en["current"]) - cost
                sp["started_id"] = new_uuid()
                self._append_ledger(
                    state,
                    event_type="sprint.started",
                    ref_id=sp["started_id"],
                    cycle_key=sp["started_id"],
                    xp=0,
                    credits=0,
                    energy=-cost,
                    attribute=sp["attribute"],
                )
            sp["running"] = True
            sp["ends_at_ms"] = now_ms + rem_ms
            sp["paused_remaining_ms"] = rem_ms
            event_bus.emit("sprint.started", {"started_id": sp["started_id"]})
            return {"sprint": sp, "energy": en}

        if sub == "pause":
            if sp["running"] and sp["ends_at_ms"] is not None:
                rem = max(0, int(sp["ends_at_ms"]) - now_ms)
                sp["paused_remaining_ms"] = rem
                sp["running"] = False
                sp["ends_at_ms"] = None
            return {"sprint": sp, "energy": en}

        if sub == "reset":
            sp["running"] = False
            sp["ends_at_ms"] = None
            sp["started_id"] = None
            sp["paused_remaining_ms"] = int(sp["duration_minutes"]) * 60_000
            return {"sprint": sp, "energy": en}

        if sub == "complete":
            run_id = sp.get("started_id")
            if not run_id:
                raise SecurityViolationError("NO_ACTIVE_SPRINT", "No hay un sprint activo para completar.")
            # Verificar que realmente haya alcanzado o esté a <= 1500ms del fin
            if sp["ends_at_ms"] is not None and now_ms + 1500 < int(sp["ends_at_ms"]):
                raise SecurityViolationError("SPRINT_NOT_FINISHED", "El tiempo del sprint aún no ha concluido.")
            net_xp, net_cr, _ = self._get_net_claim(state["ledger"], run_id, f"sprint_done:{run_id}")
            if net_xp > 0 or net_cr > 0:
                raise SecurityViolationError("ALREADY_CLAIMED", "Este sprint ya fue acreditado.")
            xp_gain = int(sp["xp_reward"])
            cr_gain = int(sp["credits_reward"])
            self._append_ledger(
                state,
                event_type="sprint.completed",
                ref_id=run_id,
                cycle_key=f"sprint_done:{run_id}",
                xp=xp_gain,
                credits=cr_gain,
                energy=0,
                attribute=sp["attribute"],
            )
            sp["running"] = False
            sp["ends_at_ms"] = None
            sp["started_id"] = None
            sp["paused_remaining_ms"] = int(sp["duration_minutes"]) * 60_000
            event_bus.emit("sprint.completed", {"run_id": run_id, "xp": xp_gain, "credits": cr_gain})
            return {"sprint": sp, "energy": en}

        if sub == "rest":
            rec = int(en["rest_recovery"])
            before = int(en["current"])
            en["current"] = min(int(en["max"]), before + rec)
            delta = int(en["current"]) - before
            if delta > 0:
                rest_id = new_uuid()
                self._append_ledger(
                    state,
                    event_type="energy.rest",
                    ref_id=rest_id,
                    cycle_key=rest_id,
                    xp=0,
                    credits=0,
                    energy=delta,
                    attribute=None,
                )
            return {"sprint": sp, "energy": en}

        raise SecurityViolationError("UNKNOWN_SPRINT_OP", "Operación de reloj desconocida.")

    # --- Módulo 01: Encargos y Hábitos ---

    @staticmethod
    def _clean_subtasks(raw: Any) -> list[dict[str, Any]]:
        if raw is None:
            return []
        if not isinstance(raw, list) or len(raw) > 20:
            raise SecurityViolationError("INVALID_SUBTASKS", "Lista de sub-pasos inválida (máx 20).")
        cleaned: list[dict[str, Any]] = []
        for idx, item in enumerate(raw, start=1):
            if not isinstance(item, dict):
                continue
            txt = validate_short_text(item.get("text", ""), "subtask.text", allow_empty=True, max_len=200)
            if not txt:
                continue
            sid = validate_short_text(item.get("id", f"sub-{idx}"), "subtask.id", max_len=64)
            cleaned.append({"id": sid, "text": txt, "done": bool(item.get("done", False))})
        return cleaned

    def _clean_due_date(self, raw: Any) -> str | None:
        if raw is None:
            return None
        s = str(raw).strip()
        if not s:
            return None
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", s):
            raise SecurityViolationError("INVALID_DATE", "Fecha programada inválida (usa YYYY-MM-DD).")
        return s

    def _clean_due_time(self, raw: Any) -> str | None:
        if raw is None:
            return None
        s = str(raw).strip()
        if not s:
            return None
        if not re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d", s):
            raise SecurityViolationError("INVALID_TIME", "Hora programada inválida (usa HH:MM).")
        return s

    def create_task(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        active_tasks = [t for t in state["tasks"] if t.get("deleted_at") is None]
        if len(active_tasks) >= 950:
            raise SecurityViolationError("LIMIT_EXCEEDED", "Se alcanzó el límite máximo de encargos.")
        title = validate_short_text(payload.get("title"), "title", max_len=200)
        category = payload.get("category")
        difficulty = payload.get("difficulty")
        attribute = payload.get("attribute")
        if category not in TASK_CATEGORIES_ENUM:
            raise SecurityViolationError("INVALID_CATEGORY", "Categoría de encargo inválida.")
        if difficulty not in DIFFICULTIES_ENUM:
            raise SecurityViolationError("INVALID_DIFFICULTY", "Dificultad inválida.")
        if attribute not in ATTRIBUTES_ENUM:
            raise SecurityViolationError("INVALID_ATTRIBUTE", "Atributo inválido.")
        subtasks = self._clean_subtasks(payload.get("subtasks"))
        if difficulty == "high" and len(subtasks) < 2:
            raise SecurityViolationError(
                "SUBTASKS_REQUIRED",
                "Las misiones profundas (+90m) requieren al menos 2 sub-pasos verificables.",
            )
        start_date = self._clean_due_date(payload.get("start_date"))
        due_date = self._clean_due_date(payload.get("due_date"))
        if start_date and due_date and start_date > due_date:
            start_date, due_date = due_date, start_date
        due_time = self._clean_due_time(payload.get("due_time"))
        raw_ac_tag = payload.get("academic_tag")
        ac_tag = None if raw_ac_tag in (None, "") else str(raw_ac_tag).strip().lower()
        if ac_tag not in {None, "parcial", "tp", "final", "informe"}:
            raise SecurityViolationError("INVALID_ACADEMIC_TAG", "Etiqueta académica inválida.")

        raw_progress = payload.get("progress")
        progress_val = None
        if raw_progress is not None and raw_progress != "":
            try:
                progress_val = max(0, min(100, int(round(float(raw_progress)))))
            except (TypeError, ValueError):
                progress_val = 0

        raw_camp_id = payload.get("campaign_id")
        campaign_id = None if raw_camp_id in (None, "") else str(raw_camp_id).strip()[:64]

        raw_deps = payload.get("depends_on")
        depends_on: list[str] | None = None
        if isinstance(raw_deps, list):
            depends_on = [str(d).strip()[:64] for d in raw_deps if str(d).strip()][:16]

        raw_notes = payload.get("notes")
        notes = None if raw_notes in (None, "") else str(raw_notes)[:2000]

        task: dict[str, Any] = {
            "id": new_uuid(),
            "title": title,
            "category": category,
            "difficulty": difficulty,
            "attribute": attribute,
            "completed_cycle": None,
            "due_date": due_date,
            "due_time": due_time,
            "urgent": bool(payload.get("urgent", False)),
            "important": bool(payload.get("important", False)),
            "academic_tag": ac_tag,
            "habit_count": 0,
            **make_sync_fields(state["origin_device_id"]),
        }
        if start_date:
            task["start_date"] = start_date
        if progress_val is not None:
            task["progress"] = progress_val
        if campaign_id is not None:
            task["campaign_id"] = campaign_id
        if payload.get("is_milestone"):
            task["is_milestone"] = True
        if payload.get("blocked"):
            task["blocked"] = True
        if depends_on:
            task["depends_on"] = depends_on
        if notes is not None:
            task["notes"] = notes
        if subtasks:
            task["subtasks"] = subtasks
        if "auto_trigger" in payload:
            trig = self._clean_auto_trigger(payload.get("auto_trigger"))
            if trig is not None:
                task["auto_trigger"] = trig
        state["tasks"].append(task)
        event_bus.emit("task.created", {"id": task["id"]})
        return task

    @staticmethod
    def _clean_auto_trigger(raw: Any) -> dict[str, Any] | None:
        if raw is None or raw == "":
            return None
        if not isinstance(raw, dict):
            return None
        enabled = bool(raw.get("enabled", False))
        source = str(raw.get("source") or "").strip().lower()
        if source not in {"entertainment", "pomodoro", "strata"}:
            if not enabled:
                return None
            source = "pomodoro"
        category = str(raw.get("category") or "").strip()[:60]
        try:
            threshold = int(round(float(raw.get("threshold") or 1)))
        except (TypeError, ValueError):
            threshold = 1
        threshold = max(1, min(1_000_000, threshold))
        return {
            "enabled": enabled,
            "source": source,
            "category": category,
            "threshold": threshold,
        }

    def update_task(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        tid = validate_short_text(payload.get("id"), "id", max_len=64)
        task = next((t for t in state["tasks"] if t["id"] == tid and t.get("deleted_at") is None), None)
        if not task:
            raise SecurityViolationError("NOT_FOUND", "Encargo no encontrado.")
        if "title" in payload:
            task["title"] = validate_short_text(payload["title"], "title", max_len=200)
        if "difficulty" in payload:
            if payload["difficulty"] not in DIFFICULTIES_ENUM:
                raise SecurityViolationError("INVALID_DIFFICULTY", "Dificultad inválida.")
            task["difficulty"] = payload["difficulty"]
        if "attribute" in payload:
            if payload["attribute"] not in ATTRIBUTES_ENUM:
                raise SecurityViolationError("INVALID_ATTRIBUTE", "Atributo inválido.")
            task["attribute"] = payload["attribute"]
        if "start_date" in payload:
            task["start_date"] = self._clean_due_date(payload.get("start_date"))
        if "due_date" in payload:
            task["due_date"] = self._clean_due_date(payload.get("due_date"))
        if task.get("start_date") and task.get("due_date") and task["start_date"] > task["due_date"]:
            task["start_date"], task["due_date"] = task["due_date"], task["start_date"]
        if "due_time" in payload:
            task["due_time"] = self._clean_due_time(payload.get("due_time"))
        if "progress" in payload:
            raw_p = payload.get("progress")
            if raw_p is None or raw_p == "":
                task.pop("progress", None)
            else:
                try:
                    task["progress"] = max(0, min(100, int(round(float(raw_p)))))
                except (TypeError, ValueError):
                    task["progress"] = 0
        if "campaign_id" in payload:
            raw_cid = payload.get("campaign_id")
            task["campaign_id"] = None if raw_cid in (None, "") else str(raw_cid).strip()[:64]
        if "is_milestone" in payload:
            task["is_milestone"] = bool(payload.get("is_milestone"))
        if "blocked" in payload:
            task["blocked"] = bool(payload.get("blocked"))
        if "depends_on" in payload:
            raw_deps = payload.get("depends_on")
            if isinstance(raw_deps, list):
                task["depends_on"] = [str(d).strip()[:64] for d in raw_deps if str(d).strip() and str(d).strip() != tid][:16]
            else:
                task["depends_on"] = []
        if "notes" in payload:
            raw_notes = payload.get("notes")
            task["notes"] = None if raw_notes in (None, "") else str(raw_notes)[:2000]
        if "urgent" in payload:
            task["urgent"] = bool(payload.get("urgent"))
        if "important" in payload:
            task["important"] = bool(payload.get("important"))
        if "academic_tag" in payload:
            raw_ac_tag = payload.get("academic_tag")
            ac_tag = None if raw_ac_tag in (None, "") else str(raw_ac_tag).strip().lower()
            if ac_tag not in {None, "parcial", "tp", "final", "informe"}:
                raise SecurityViolationError("INVALID_ACADEMIC_TAG", "Etiqueta académica inválida.")
            task["academic_tag"] = ac_tag
        if "subtasks" in payload:
            cleaned_subs = self._clean_subtasks(payload["subtasks"])
            if task["difficulty"] == "high" and len(cleaned_subs) < 2:
                raise SecurityViolationError(
                    "SUBTASKS_REQUIRED",
                    "Las misiones profundas (+90m) requieren al menos 2 sub-pasos.",
                )
            task["subtasks"] = cleaned_subs
        if "auto_trigger" in payload:
            trig = self._clean_auto_trigger(payload.get("auto_trigger"))
            if trig is None:
                task.pop("auto_trigger", None)
            else:
                task["auto_trigger"] = trig
        self._touch(task)
        event_bus.emit("task.updated", {"id": task["id"]})
        return task

    def delete_task(self, state: dict[str, Any], payload: dict[str, Any]) -> None:
        tid = validate_short_text(payload.get("id"), "id", max_len=64)
        task = next((t for t in state["tasks"] if t["id"] == tid and t.get("deleted_at") is None), None)
        if not task:
            raise SecurityViolationError("NOT_FOUND", "Encargo no encontrado.")
        task["deleted_at"] = now_local_iso()
        self._touch(task, task["deleted_at"])
        self._refresh_today_streak(state, datetime.now().astimezone().strftime("%Y-%m-%d"))
        event_bus.emit("task.deleted", {"id": tid})

    def growth_student_save(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        """Actualiza de forma parcial o completa el espacio Modo Estudiante (prácticas, diario, horario semanal)."""
        curr = state.get("student_workspace")
        if not isinstance(curr, dict):
            curr = {
                "mode": "general",
                "internship": {
                    "goal_hours": 200,
                    "deadline": None,
                    "institution": "",
                    "role_title": "",
                    "tutor_default": "",
                    "logs": [],
                    "weekly_journal": [],
                },
                "weekly_schedule": [],
            }
        else:
            curr = copy.deepcopy(curr)

        if "mode" in payload:
            m = str(payload.get("mode") or "general").strip().lower()
            if m not in {"general", "student"}:
                raise SecurityViolationError("INVALID_GROWTH_MODE", "Modo de Desarrollo Personal inválido.")
            curr["mode"] = m

        if "internship" in payload and isinstance(payload["internship"], dict):
            raw_int = payload["internship"]
            prev_int = curr.setdefault(
                "internship",
                {
                    "goal_hours": 200,
                    "deadline": None,
                    "institution": "",
                    "role_title": "",
                    "tutor_default": "",
                    "logs": [],
                    "weekly_journal": [],
                },
            )
            if "goal_hours" in raw_int:
                try:
                    gh = round(float(raw_int["goal_hours"]), 2)
                except (TypeError, ValueError) as exc:
                    raise SecurityViolationError("INVALID_GOAL_HOURS", "Meta de horas inválida.") from exc
                if not math.isfinite(gh) or not (1.0 <= gh <= 5000.0):
                    raise SecurityViolationError("INVALID_GOAL_HOURS", "La meta de horas debe estar entre 1 y 5000.")
                prev_int["goal_hours"] = gh
            if "deadline" in raw_int:
                prev_int["deadline"] = self._clean_due_date(raw_int.get("deadline"))
            for field, maxlen in (("institution", 160), ("role_title", 160), ("tutor_default", 120)):
                if field in raw_int:
                    prev_int[field] = validate_short_text(raw_int.get(field) or "", field, allow_empty=True, max_len=maxlen)
            if "logs" in raw_int:
                raw_logs = raw_int.get("logs")
                if not isinstance(raw_logs, list) or len(raw_logs) > 500:
                    raise SecurityViolationError("INVALID_LOGS", "Registro de horas inválido.")
                clean_logs = []
                for item in raw_logs:
                    if not isinstance(item, dict):
                        continue
                    try:
                        hrs = round(float(item.get("hours", 0)), 2)
                    except (TypeError, ValueError) as exc:
                        raise SecurityViolationError("INVALID_HOURS", "Cantidad de horas inválida.") from exc
                    if not math.isfinite(hrs) or not (0.1 <= hrs <= 24.0):
                        raise SecurityViolationError("INVALID_HOURS", "Las horas por jornada deben estar entre 0.1 y 24.")
                    mod = str(item.get("modality") or "presencial").strip().lower()
                    if mod not in {"presencial", "remoto", "hibrido"}:
                        mod = "presencial"
                    log_date = self._clean_due_date(item.get("date")) or datetime.now().astimezone().strftime("%Y-%m-%d")
                    clean_logs.append(
                        {
                            "id": validate_short_text(item.get("id") or new_uuid(), "log.id", max_len=64),
                            "date": log_date,
                            "activity": validate_short_text(item.get("activity"), "log.activity", max_len=240),
                            "hours": hrs,
                            "modality": mod,
                            "tutor": validate_short_text(item.get("tutor") or "", "log.tutor", allow_empty=True, max_len=120),
                            "notes": validate_short_text(item.get("notes") or "", "log.notes", allow_empty=True, max_len=500),
                        }
                    )
                prev_int["logs"] = clean_logs
            if "weekly_journal" in raw_int:
                raw_j = raw_int.get("weekly_journal")
                if not isinstance(raw_j, list) or len(raw_j) > 200:
                    raise SecurityViolationError("INVALID_JOURNAL", "Diario semanal inválido.")
                clean_j = []
                for item in raw_j:
                    if not isinstance(item, dict):
                        continue
                    clean_j.append(
                        {
                            "id": validate_short_text(item.get("id") or new_uuid(), "journal.id", max_len=64),
                            "week_label": validate_short_text(item.get("week_label"), "journal.week_label", max_len=80),
                            "what_i_did": validate_short_text(item.get("what_i_did") or "", "journal.what_i_did", allow_empty=True, max_len=800),
                            "what_i_learned": validate_short_text(item.get("what_i_learned") or "", "journal.what_i_learned", allow_empty=True, max_len=800),
                            "difficulties": validate_short_text(item.get("difficulties") or "", "journal.difficulties", allow_empty=True, max_len=800),
                            "next_steps": validate_short_text(item.get("next_steps") or "", "journal.next_steps", allow_empty=True, max_len=800),
                        }
                    )
                prev_int["weekly_journal"] = clean_j

        if "weekly_schedule" in payload:
            raw_sched = payload.get("weekly_schedule")
            if not isinstance(raw_sched, list) or len(raw_sched) > 150:
                raise SecurityViolationError("INVALID_SCHEDULE", "Horario semanal inválido.")
            clean_sched = []
            for blk in raw_sched:
                if not isinstance(blk, dict):
                    continue
                day = str(blk.get("day") or "lun").strip().lower()
                if day not in {"lun", "mar", "mie", "jue", "vie", "sab", "dom"}:
                    raise SecurityViolationError("INVALID_DAY", "Día del horario semanal inválido.")
                st = self._clean_due_time(blk.get("start_time"))
                et = self._clean_due_time(blk.get("end_time"))
                if not st or not et:
                    raise SecurityViolationError("INVALID_TIME", "Horario inválido (usa HH:MM).")
                tag = str(blk.get("tag") or "cursada").strip().lower()
                if tag not in {"cursada", "practica", "estudio", "trabajo", "personal", "descanso"}:
                    tag = "cursada"
                clean_sched.append(
                    {
                        "id": validate_short_text(blk.get("id") or new_uuid(), "sched.id", max_len=64),
                        "day": day,
                        "start_time": st,
                        "end_time": et,
                        "title": validate_short_text(blk.get("title"), "sched.title", max_len=120),
                        "tag": tag,
                        "room_or_note": validate_short_text(blk.get("room_or_note") or "", "sched.note", allow_empty=True, max_len=160),
                    }
                )
            curr["weekly_schedule"] = clean_sched

        if "directory" in payload:
            raw_dir = payload.get("directory")
            if not isinstance(raw_dir, list) or len(raw_dir) > 200:
                raise SecurityViolationError("INVALID_DIRECTORY", "Directorio académico inválido.")
            clean_dir = []
            for item in raw_dir:
                if not isinstance(item, dict):
                    continue
                role = str(item.get("role") or "tutor").strip().lower()
                if role not in {"tutor", "profesor", "companero"}:
                    role = "tutor"
                clean_dir.append(
                    {
                        "id": validate_short_text(item.get("id") or new_uuid(), "dir.id", max_len=64),
                        "name": validate_short_text(item.get("name"), "dir.name", max_len=120),
                        "role": role,
                        "subject": validate_short_text(item.get("subject") or "", "dir.subject", allow_empty=True, max_len=140),
                        "contact": validate_short_text(item.get("contact") or "", "dir.contact", allow_empty=True, max_len=160),
                        "notes": validate_short_text(item.get("notes") or "", "dir.notes", allow_empty=True, max_len=300),
                    }
                )
            curr["directory"] = clean_dir

        if "professional" in payload and isinstance(payload["professional"], dict):
            raw_pro = payload["professional"]
            prev_pro = curr.setdefault(
                "professional",
                {
                    "overtime_logs": [],
                    "meetings_log": [],
                    "okrs": [],
                    "certifications": [],
                },
            )
            if "overtime_logs" in raw_pro:
                raw_ot = raw_pro.get("overtime_logs")
                if not isinstance(raw_ot, list) or len(raw_ot) > 400:
                    raise SecurityViolationError("INVALID_OVERTIME", "Registro de horas extras inválido.")
                clean_ot = []
                for item in raw_ot:
                    if not isinstance(item, dict):
                        continue
                    try:
                        hrs = round(float(item.get("hours", 0)), 2)
                    except (TypeError, ValueError) as exc:
                        raise SecurityViolationError("INVALID_HOURS", "Cantidad de horas inválida.") from exc
                    if not math.isfinite(hrs) or not (0.1 <= hrs <= 48.0):
                        raise SecurityViolationError("INVALID_HOURS", "Las horas deben estar entre 0.1 y 48.")
                    kind = str(item.get("kind") or "extra").strip().lower()
                    if kind not in {"extra", "guardia"}:
                        kind = "extra"
                    ot_date = self._clean_due_date(item.get("date")) or datetime.now().astimezone().strftime("%Y-%m-%d")
                    clean_ot.append(
                        {
                            "id": validate_short_text(item.get("id") or new_uuid(), "ot.id", max_len=64),
                            "date": ot_date,
                            "kind": kind,
                            "hours": hrs,
                            "rate_note": validate_short_text(item.get("rate_note") or "", "ot.rate_note", allow_empty=True, max_len=120),
                            "notes": validate_short_text(item.get("notes") or "", "ot.notes", allow_empty=True, max_len=300),
                        }
                    )
                prev_pro["overtime_logs"] = clean_ot
            if "meetings_log" in raw_pro:
                raw_mt = raw_pro.get("meetings_log")
                if not isinstance(raw_mt, list) or len(raw_mt) > 300:
                    raise SecurityViolationError("INVALID_MEETINGS", "Bitácora de reuniones inválida.")
                clean_mt = []
                for item in raw_mt:
                    if not isinstance(item, dict):
                        continue
                    mt_date = self._clean_due_date(item.get("date")) or datetime.now().astimezone().strftime("%Y-%m-%d")
                    clean_mt.append(
                        {
                            "id": validate_short_text(item.get("id") or new_uuid(), "mt.id", max_len=64),
                            "date": mt_date,
                            "person": validate_short_text(item.get("person"), "mt.person", max_len=120),
                            "topic": validate_short_text(item.get("topic"), "mt.topic", max_len=200),
                            "feedback": validate_short_text(item.get("feedback") or "", "mt.feedback", allow_empty=True, max_len=600),
                            "action_items": validate_short_text(item.get("action_items") or "", "mt.action_items", allow_empty=True, max_len=600),
                        }
                    )
                prev_pro["meetings_log"] = clean_mt
            if "okrs" in raw_pro:
                raw_okrs = raw_pro.get("okrs")
                if not isinstance(raw_okrs, list) or len(raw_okrs) > 120:
                    raise SecurityViolationError("INVALID_OKRS", "Listado de OKRs inválido.")
                clean_okrs = []
                for item in raw_okrs:
                    if not isinstance(item, dict):
                        continue
                    try:
                        pct = round(max(0.0, min(100.0, float(item.get("progress_pct", 0)))), 1)
                    except (TypeError, ValueError):
                        pct = 0.0
                    clean_okrs.append(
                        {
                            "id": validate_short_text(item.get("id") or new_uuid(), "okr.id", max_len=64),
                            "quarter": validate_short_text(item.get("quarter") or "Q4", "okr.quarter", max_len=32),
                            "objective": validate_short_text(item.get("objective"), "okr.objective", max_len=200),
                            "key_result": validate_short_text(item.get("key_result"), "okr.key_result", max_len=240),
                            "progress_pct": pct,
                        }
                    )
                prev_pro["okrs"] = clean_okrs
            if "certifications" in raw_pro:
                raw_certs = raw_pro.get("certifications")
                if not isinstance(raw_certs, list) or len(raw_certs) > 200:
                    raise SecurityViolationError("INVALID_CERTS", "Listado de capacitaciones inválido.")
                clean_certs = []
                for item in raw_certs:
                    if not isinstance(item, dict):
                        continue
                    clean_certs.append(
                        {
                            "id": validate_short_text(item.get("id") or new_uuid(), "cert.id", max_len=64),
                            "title": validate_short_text(item.get("title"), "cert.title", max_len=180),
                            "provider": validate_short_text(item.get("provider") or "", "cert.provider", allow_empty=True, max_len=120),
                            "target_date": self._clean_due_date(item.get("target_date")),
                            "done": bool(item.get("done")),
                        }
                    )
                prev_pro["certifications"] = clean_certs
            if "work_schedule" in raw_pro:
                raw_ws = raw_pro.get("work_schedule")
                if not isinstance(raw_ws, list) or len(raw_ws) > 120:
                    raise SecurityViolationError("INVALID_WORK_SCHEDULE", "Horario laboral inválido.")
                clean_ws = []
                for blk in raw_ws:
                    if not isinstance(blk, dict):
                        continue
                    day = str(blk.get("day") or "lun").strip().lower()
                    if day not in {"lun", "mar", "mie", "jue", "vie", "sab", "dom"}:
                        raise SecurityViolationError("INVALID_DAY", "Día del horario laboral inválido.")
                    st = self._clean_due_time(blk.get("start_time"))
                    et = self._clean_due_time(blk.get("end_time"))
                    if not st or not et:
                        raise SecurityViolationError("INVALID_TIME", "Horario laboral inválido (usa HH:MM).")
                    mod = str(blk.get("modality") or "oficina").strip().lower()
                    if mod not in {"oficina", "remoto", "hibrido", "guardia"}:
                        mod = "oficina"
                    clean_ws.append(
                        {
                            "id": validate_short_text(blk.get("id") or new_uuid(), "ws.id", max_len=64),
                            "day": day,
                            "start_time": st,
                            "end_time": et,
                            "title": validate_short_text(blk.get("title"), "ws.title", max_len=120),
                            "modality": mod,
                            "area": validate_short_text(blk.get("area") or "", "ws.area", allow_empty=True, max_len=140),
                        }
                    )
                prev_pro["work_schedule"] = clean_ws
            if "work_contacts" in raw_pro:
                raw_wc = raw_pro.get("work_contacts")
                if not isinstance(raw_wc, list) or len(raw_wc) > 200:
                    raise SecurityViolationError("INVALID_WORK_CONTACTS", "Directorio laboral inválido.")
                clean_wc = []
                for c in raw_wc:
                    if not isinstance(c, dict):
                        continue
                    clean_wc.append(
                        {
                            "id": validate_short_text(c.get("id") or new_uuid(), "wc.id", max_len=64),
                            "name": validate_short_text(c.get("name"), "wc.name", max_len=120),
                            "role": validate_short_text(c.get("role") or "Colega", "wc.role", max_len=120),
                            "team": validate_short_text(c.get("team") or "", "wc.team", allow_empty=True, max_len=120),
                            "contact": validate_short_text(c.get("contact") or "", "wc.contact", allow_empty=True, max_len=160),
                            "hours_note": validate_short_text(c.get("hours_note") or "", "wc.hours", allow_empty=True, max_len=180),
                        }
                    )
                prev_pro["work_contacts"] = clean_wc

        if "extracurricular" in payload and isinstance(payload["extracurricular"], dict):
            raw_ec = payload["extracurricular"]
            prev_ec = curr.setdefault(
                "extracurricular",
                {"goal_hours": 200, "categories": [], "logs": []},
            )
            if "goal_hours" in raw_ec:
                try:
                    ec_goal = round(float(raw_ec["goal_hours"]), 1)
                except (TypeError, ValueError) as exc:
                    raise SecurityViolationError("INVALID_GOAL_HOURS", "Meta extracurricular inválida.") from exc
                if not math.isfinite(ec_goal) or not (1.0 <= ec_goal <= 5000.0):
                    raise SecurityViolationError("INVALID_GOAL_HOURS", "La meta debe estar entre 1 y 5000 horas.")
                prev_ec["goal_hours"] = ec_goal
            if "categories" in raw_ec:
                raw_cats = raw_ec.get("categories")
                if not isinstance(raw_cats, list) or len(raw_cats) > 40:
                    raise SecurityViolationError("INVALID_EC_CATS", "Categorías extracurriculares inválidas.")
                clean_cats = []
                for c in raw_cats:
                    if not isinstance(c, dict):
                        continue
                    try:
                        mx = round(float(c.get("max_hours", 0)), 1)
                    except (TypeError, ValueError):
                        mx = 0.0
                    mx = max(0.0, min(5000.0, mx)) if math.isfinite(mx) else 0.0
                    clean_cats.append(
                        {
                            "id": validate_short_text(c.get("id") or new_uuid(), "ec_cat.id", max_len=64),
                            "name": validate_short_text(c.get("name"), "ec_cat.name", max_len=100),
                            "max_hours": mx,
                            "color": validate_short_text(c.get("color") or "#38BDF8", "ec_cat.color", max_len=32),
                        }
                    )
                prev_ec["categories"] = clean_cats
            if "logs" in raw_ec:
                raw_logs = raw_ec.get("logs")
                if not isinstance(raw_logs, list) or len(raw_logs) > 500:
                    raise SecurityViolationError("INVALID_EC_LOGS", "Registro extracurricular inválido.")
                clean_ec_logs = []
                for item in raw_logs:
                    if not isinstance(item, dict):
                        continue
                    try:
                        hrs = round(float(item.get("hours", 0)), 2)
                    except (TypeError, ValueError) as exc:
                        raise SecurityViolationError("INVALID_HOURS", "Horas extracurriculares inválidas.") from exc
                    if not math.isfinite(hrs) or not (0.1 <= hrs <= 24.0):
                        raise SecurityViolationError("INVALID_HOURS", "Las horas deben estar entre 0.1 y 24.")
                    ec_date = self._clean_due_date(item.get("date")) or datetime.now().astimezone().strftime("%Y-%m-%d")
                    clean_ec_logs.append(
                        {
                            "id": validate_short_text(item.get("id") or new_uuid(), "ec_log.id", max_len=64),
                            "date": ec_date,
                            "category_id": validate_short_text(item.get("category_id") or "general", "ec_log.cat", max_len=64),
                            "title": validate_short_text(item.get("title"), "ec_log.title", max_len=200),
                            "hours": hrs,
                            "notes": validate_short_text(item.get("notes") or "", "ec_log.notes", allow_empty=True, max_len=400),
                        }
                    )
                prev_ec["logs"] = clean_ec_logs

        state["student_workspace"] = curr
        event_bus.emit("growth.student.saved", {"mode": curr.get("mode", "general")})
        return curr

    def toggle_task(self, state: dict[str, Any], payload: dict[str, Any], now_dt: datetime | None = None) -> dict[str, Any]:
        now = now_dt or datetime.now().astimezone()
        today = now.date()
        today_s = today.strftime("%Y-%m-%d")
        week_s = _iso_week_key(today)

        tid = validate_short_text(payload.get("id"), "id", max_len=64)
        completed = payload.get("completed")
        if not isinstance(completed, bool):
            raise SecurityViolationError("INVALID_BOOL", "El estado 'completed' debe ser booleano.")

        task = next((t for t in state["tasks"] if t["id"] == tid and t.get("deleted_at") is None), None)
        if not task:
            raise SecurityViolationError("NOT_FOUND", "Encargo no encontrado.")

        xp_val, cr_val = DIFFICULTY_REWARDS[task["difficulty"]]
        cat = task["category"]

        if cat == "habit":
            if completed:
                next_idx = int(task["habit_count"]) + 1
                cycle_key = f"habit:{next_idx}"
                net_xp, net_cr, _ = self._get_net_claim(state["ledger"], tid, cycle_key)
                if net_xp > 0 or net_cr > 0:
                    raise SecurityViolationError("ALREADY_CLAIMED", "Impulso de hábito ya registrado.")
                task["habit_count"] = next_idx
                task["completed_cycle"] = today_s
                self._append_ledger(
                    state,
                    event_type="habit.incremented",
                    ref_id=tid,
                    cycle_key=cycle_key,
                    xp=xp_val,
                    credits=cr_val,
                    attribute=task["attribute"],
                    now_iso=now.isoformat(timespec="seconds"),
                )
            else:
                curr_idx = int(task["habit_count"])
                if curr_idx <= 0:
                    raise SecurityViolationError("NOT_CLAIMED", "El contador del hábito ya está en cero.")
                cycle_key = f"habit:{curr_idx}"
                net_xp, net_cr, orig_attr = self._get_net_claim(state["ledger"], tid, cycle_key)
                econ = compute_economy(state, now)
                if econ["credits"] - net_cr < 0:
                    raise SecurityViolationError(
                        "INSUFFICIENT_CREDITS_TO_REVERT",
                        "No puede revertirse porque los créditos ya fueron canjeados en la tienda.",
                    )
                task["habit_count"] = curr_idx - 1
                if task["habit_count"] == 0:
                    task["completed_cycle"] = None
                if net_xp != 0 or net_cr != 0:
                    self._append_ledger(
                        state,
                        event_type="habit.decremented",
                        ref_id=tid,
                        cycle_key=cycle_key,
                        xp=-net_xp,
                        credits=-net_cr,
                        attribute=orig_attr or task["attribute"],
                        now_iso=now.isoformat(timespec="seconds"),
                    )
            self._touch(task, now.isoformat(timespec="seconds"))
            event_bus.emit("task.toggled", {"id": tid, "completed": completed})
            return task

        # Diarios y Semanales: idempotencia estricta por ciclo
        cycle_key = today_s if cat == "daily" else week_s
        net_xp, net_cr, orig_attr = self._get_net_claim(state["ledger"], tid, cycle_key)

        if completed:
            if net_xp > 0 or net_cr > 0 or task["completed_cycle"] == cycle_key:
                raise SecurityViolationError(
                    "ALREADY_CLAIMED",
                    "Este encargo ya otorgó su recompensa en el ciclo actual.",
                )
            task["completed_cycle"] = cycle_key
            self._append_ledger(
                state,
                event_type="task.completed",
                ref_id=tid,
                cycle_key=cycle_key,
                xp=xp_val,
                credits=cr_val,
                attribute=task["attribute"],
                now_iso=now.isoformat(timespec="seconds"),
            )
            if cat == "daily":
                self._refresh_today_streak(state, today_s)
            self._touch(task, now.isoformat(timespec="seconds"))
            event_bus.emit("task.completed", {"id": tid, "cycle": cycle_key})
            return task

        # Desmarcar: entrada inversa exacta en el ledger
        if net_xp == 0 and net_cr == 0 and task["completed_cycle"] != cycle_key:
            raise SecurityViolationError("NOT_CLAIMED", "El encargo no está marcado en el ciclo actual.")

        econ = compute_economy(state, now)
        if econ["credits"] - net_cr < 0:
            raise SecurityViolationError(
                "INSUFFICIENT_CREDITS_TO_REVERT",
                "Créditos insuficientes para desmarcar una recompensa cuyos créditos ya se gastaron.",
            )

        task["completed_cycle"] = None
        if net_xp != 0 or net_cr != 0:
            self._append_ledger(
                state,
                event_type="task.uncompleted",
                ref_id=tid,
                cycle_key=cycle_key,
                xp=-net_xp,
                credits=-net_cr,
                attribute=orig_attr or task["attribute"],
                now_iso=now.isoformat(timespec="seconds"),
            )
        if cat == "daily":
            self._refresh_today_streak(state, today_s)
        self._touch(task, now.isoformat(timespec="seconds"))
        event_bus.emit("task.uncompleted", {"id": tid, "cycle": cycle_key})
        return task

    def add_task_focus_minutes(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        """Acumula minutos reales del Temporizador de Enfoque en la tarea vinculada y su objetivo/campaña asociada."""
        tid = validate_short_text(payload.get("task_id") or payload.get("id") or "", "task.id", max_len=64)
        try:
            minutes = int(round(float(payload.get("minutes") or 0)))
        except (TypeError, ValueError):
            minutes = 0
        if minutes < 1 or minutes > 1440:
            raise SecurityViolationError("INVALID_MINUTES", "Los minutos de enfoque deben estar entre 1 y 1440.")

        task = next(
            (t for t in state.get("tasks", []) if isinstance(t, dict) and t.get("id") == tid and t.get("deleted_at") is None),
            None,
        )
        if not task:
            raise SecurityViolationError("TASK_NOT_FOUND", "Tarea no encontrada.")

        now_iso = now_local_iso()
        prev_mins = max(0, int(task.get("focus_minutes") or 0))
        task["focus_minutes"] = min(1_000_000, prev_mins + minutes)
        self._touch(task, now_iso)

        updated_campaign: dict[str, Any] | None = None
        updated_node: dict[str, Any] | None = None
        camp_id = task.get("campaign_id")
        camps = (state.get("campaigns") or {}).get("items") or []
        if camp_id:
            camp = next((c for c in camps if isinstance(c, dict) and c.get("id") == camp_id and c.get("deleted_at") is None), None)
            if camp is not None:
                camp["focus_minutes"] = min(1_000_000, max(0, int(camp.get("focus_minutes") or 0)) + minutes)
                self._touch(camp, now_iso)
                updated_campaign = camp
                # Si la tarea corresponde a un nodo/hito de esa campaña, sumar también allí
                t_low = str(task.get("title") or "").strip().lower()
                for nd in camp.get("nodes") or []:
                    if not isinstance(nd, dict) or nd.get("deleted_at") is not None:
                        continue
                    n_low = str(nd.get("title") or "").strip().lower()
                    if n_low and (n_low in t_low or t_low in n_low):
                        nd["focus_minutes"] = min(1_000_000, max(0, int(nd.get("focus_minutes") or 0)) + minutes)
                        self._touch(nd, now_iso)
                        updated_node = nd
                        break
        else:
            # Si no tiene campaign_id explícito pero el título coincide con un hito activo (ej. "Avanzar hito: X")
            t_low = str(task.get("title") or "").strip().lower()
            for camp in camps:
                if not isinstance(camp, dict) or camp.get("deleted_at") is not None:
                    continue
                for nd in camp.get("nodes") or []:
                    if not isinstance(nd, dict) or nd.get("deleted_at") is not None:
                        continue
                    n_low = str(nd.get("title") or "").strip().lower()
                    if n_low and len(n_low) >= 4 and n_low in t_low:
                        nd["focus_minutes"] = min(1_000_000, max(0, int(nd.get("focus_minutes") or 0)) + minutes)
                        camp["focus_minutes"] = min(1_000_000, max(0, int(camp.get("focus_minutes") or 0)) + minutes)
                        self._touch(nd, now_iso)
                        self._touch(camp, now_iso)
                        updated_node = nd
                        updated_campaign = camp
                        break
                if updated_node is not None:
                    break

        event_bus.emit("task.focus_logged", {"id": tid, "minutes": minutes, "total_minutes": task["focus_minutes"]})
        return {
            "task": task,
            "campaign": updated_campaign,
            "node": updated_node,
            "added_minutes": minutes,
            "total_focus_minutes": task["focus_minutes"],
        }

    # --- Módulo 02: Campañas y Árbol de Misiones ---

    def _get_active_campaign(self, state: dict[str, Any], camp_id: str | None = None) -> dict[str, Any]:
        cid = camp_id or state["campaigns"]["active_campaign_id"]
        camp = next(
            (c for c in state["campaigns"]["items"] if c["id"] == cid and c.get("deleted_at") is None),
            None,
        )
        if not camp:
            raise SecurityViolationError("CAMPAIGN_NOT_FOUND", "Campaña no encontrada.")
        return camp

    @staticmethod
    def _apply_campaign_bg_fields(camp: dict[str, Any], payload: dict[str, Any]) -> None:
        if "bg_style" in payload:
            style = payload["bg_style"]
            if style not in TREE_BG_STYLES_ENUM:
                raise SecurityViolationError(
                    "INVALID_BG_STYLE",
                    "Estilo de fondo inválido ('aurora', 'topography' o 'custom_image').",
                )
            camp["bg_style"] = style
        if "bg_image_path" in payload:
            raw_p = payload["bg_image_path"]
            if raw_p is None or raw_p == "":
                camp["bg_image_path"] = ""
            else:
                camp["bg_image_path"] = validate_media_rel_path(raw_p)
        if "bg_opacity" in payload:
            raw_op = payload["bg_opacity"]
            if isinstance(raw_op, bool) or not isinstance(raw_op, (int, float)) or not math.isfinite(float(raw_op)):
                raise SecurityViolationError("INVALID_BG_OPACITY", "La opacidad del fondo debe ser numérica.")
            camp["bg_opacity"] = round(max(0.05, min(0.50, float(raw_op))), 2)
        if "tree_orientation" in payload:
            ori = payload["tree_orientation"]
            if ori not in {"vertical", "horizontal"}:
                raise SecurityViolationError(
                    "INVALID_TREE_ORIENTATION",
                    "Orientación de mapa inválida ('vertical' u 'horizontal').",
                )
            camp["tree_orientation"] = ori

    def ensure_v4_defaults(self, state: dict[str, Any]) -> bool:
        """Completa campos por defecto v4 de forma idempotente en estados heredados."""
        changed = False
        op = state.get("operator", {})
        if "is_religious" not in op:
            op["is_religious"] = False
            changed = True
        if "avatar_crop" not in op:
            op["avatar_crop"] = {"x": 50.0, "y": 50.0, "zoom": 1.0}
            changed = True
        if "banner_crop" not in op:
            op["banner_crop"] = {"x": 50.0, "y": 50.0, "zoom": 1.0}
            changed = True
        tr = state.get("treasury", {})
        if "experience_level" not in tr:
            tr["experience_level"] = "medium"
            changed = True
        if "tc_source" not in tr:
            tr["tc_source"] = "blue"
            changed = True
        if "account_view_mode" not in tr:
            tr["account_view_mode"] = "cards"
            changed = True
        if "category_view_mode" not in tr:
            tr["category_view_mode"] = "visual"
            changed = True
        if not isinstance(tr.get("sub_accounts"), list) or len(tr["sub_accounts"]) == 0:
            self._ensure_sub_accounts(tr)
            changed = True
        if "categories" not in tr or not isinstance(tr.get("categories"), list):
            self._ensure_categories(tr)
            changed = True
        if ensure_treasury_v7_defaults(tr):
            changed = True
        for camp in state.get("campaigns", {}).get("items", []):
            if "bg_style" not in camp:
                camp["bg_style"] = "aurora"
                changed = True
            if "bg_image_path" not in camp:
                camp["bg_image_path"] = ""
                changed = True
            if "bg_opacity" not in camp:
                camp["bg_opacity"] = 0.22
                changed = True
        return changed

    def campaign_action(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        op = validate_short_text(payload.get("op"), "op", max_len=32)
        camps = state["campaigns"]["items"]
        active_camps = [c for c in camps if c.get("deleted_at") is None]

        if op == "select":
            cid = validate_short_text(payload.get("id"), "id", max_len=64)
            camp = self._get_active_campaign(state, cid)
            state["campaigns"]["active_campaign_id"] = camp["id"]
            return camp

        if op == "create":
            if len(active_camps) >= 45:
                raise SecurityViolationError("LIMIT_EXCEEDED", "Máximo de campañas alcanzado.")
            name = validate_short_text(payload.get("name"), "name", max_len=200)
            desc = validate_long_text(payload.get("description", ""), "description", max_len=2000)
            dev_id = state["origin_device_id"]
            root_node = {
                "id": new_uuid(),
                "title": "01. Objetivo Inicial",
                "description": "Punto de partida de la campaña táctica.",
                "x": 100,
                "y": 160,
                "checklist": [{"id": "chk-1", "text": "Definir alcance operativo", "done": False}],
                "requires": [],
                "reward_xp": 100,
                "reward_credits": 100,
                "attribute": "strategy",
                "completed": False,
                "completed_at": None,
                **make_sync_fields(dev_id),
            }
            camp = {
                "id": new_uuid(),
                "name": name,
                "description": desc,
                "pan_x": 60,
                "pan_y": 50,
                "zoom": 1.0,
                "bg_style": "aurora",
                "bg_image_path": "",
                "bg_opacity": 0.22,
                "branches": [
                    {"id": "strategy", "name": "Rama Principal", "color": "#38BDF8", "icon": "compass"},
                    {"id": "intellect", "name": "Rama Secundaria", "color": "#A78BFA", "icon": "target"},
                ],
                "nodes": [root_node],
                **make_sync_fields(dev_id),
            }
            self._apply_campaign_bg_fields(camp, payload)
            camps.append(camp)
            state["campaigns"]["active_campaign_id"] = camp["id"]
            event_bus.emit("campaign.created", {"id": camp["id"]})
            return camp

        if op == "rename":
            camp = self._get_active_campaign(state, payload.get("id"))
            if "name" in payload:
                camp["name"] = validate_short_text(payload.get("name"), "name", max_len=200)
            if "description" in payload:
                camp["description"] = validate_long_text(payload["description"], "description", max_len=2000)
            if "phases" in payload:
                raw_ph = payload["phases"]
                if not isinstance(raw_ph, list) or not (1 <= len(raw_ph) <= 8):
                    raise SecurityViolationError("INVALID_PHASES", "Fases de campaña inválidas (1-8).")
                camp["phases"] = [validate_short_text(p, "phase", max_len=80) for p in raw_ph]
            if "branches" in payload:
                raw_br = payload["branches"]
                if not isinstance(raw_br, list) or len(raw_br) > 24:
                    raise SecurityViolationError("INVALID_BRANCHES", "Ramas de campaña inválidas.")
                clean_br = []
                for b in raw_br:
                    if not isinstance(b, dict):
                        continue
                    clean_br.append(
                        {
                            "id": validate_short_text(b.get("id"), "branch.id", max_len=64),
                            "name": validate_short_text(b.get("name"), "branch.name", max_len=80),
                            "color": validate_short_text(b.get("color", "#60A5FA"), "branch.color", max_len=32),
                            "icon": validate_short_text(b.get("icon", "🌿"), "branch.icon", allow_empty=True, max_len=16),
                        }
                    )
                camp["branches"] = clean_br
            self._apply_campaign_bg_fields(camp, payload)
            self._touch(camp)
            return camp

        if op in {"set_theme", "update_bg"}:
            camp = self._get_active_campaign(state, payload.get("id"))
            self._apply_campaign_bg_fields(camp, payload)
            self._touch(camp)
            return camp

        if op == "duplicate":
            src = self._get_active_campaign(state, payload.get("id"))
            if len(active_camps) >= 45:
                raise SecurityViolationError("LIMIT_EXCEEDED", "Máximo de campañas alcanzado.")
            dev_id = state["origin_device_id"]
            id_map: dict[str, str] = {}
            new_nodes: list[dict[str, Any]] = []
            for n in src["nodes"]:
                if n.get("deleted_at") is not None:
                    continue
                nid = new_uuid()
                id_map[n["id"]] = nid
                cloned = copy.deepcopy(n)
                cloned["id"] = nid
                cloned["completed"] = False
                cloned["completed_at"] = None
                for chk in cloned["checklist"]:
                    chk["done"] = False
                cloned.update(make_sync_fields(dev_id))
                new_nodes.append(cloned)
            for cloned in new_nodes:
                cloned["requires"] = [id_map[r] for r in cloned["requires"] if r in id_map]

            dup = {
                "id": new_uuid(),
                "name": f"{src['name'][:180]} (COPIA)",
                "description": src["description"],
                "pan_x": src["pan_x"],
                "pan_y": src["pan_y"],
                "zoom": src["zoom"],
            "bg_style": src.get("bg_style", "aurora"),
                "bg_image_path": src.get("bg_image_path", ""),
                "bg_opacity": src.get("bg_opacity", 0.22),
                "tree_orientation": src.get("tree_orientation", "vertical"),
                "nodes": new_nodes,
                **({"phases": copy.deepcopy(src["phases"])} if "phases" in src else {}),
                **({"branches": copy.deepcopy(src["branches"])} if "branches" in src else {}),
                **make_sync_fields(dev_id),
            }
            camps.append(dup)
            state["campaigns"]["active_campaign_id"] = dup["id"]
            return dup

        if op == "delete":
            if len(active_camps) <= 1:
                raise SecurityViolationError(
                    "LAST_CAMPAIGN_PROTECTED",
                    "Debe existir al menos una campaña activa.",
                )
            camp = self._get_active_campaign(state, payload.get("id"))
            camp["deleted_at"] = now_local_iso()
            self._touch(camp, camp["deleted_at"])
            remaining = [c for c in camps if c.get("deleted_at") is None]
            state["campaigns"]["active_campaign_id"] = remaining[0]["id"]
            return remaining[0]

        if op == "viewport":
            camp = self._get_active_campaign(state, payload.get("id"))
            pan_x = float(payload.get("pan_x", camp["pan_x"]))
            pan_y = float(payload.get("pan_y", camp["pan_y"]))
            zoom = float(payload.get("zoom", camp["zoom"]))
            camp["pan_x"] = max(-50000.0, min(50000.0, round(pan_x, 2)))
            camp["pan_y"] = max(-50000.0, min(50000.0, round(pan_y, 2)))
            camp["zoom"] = max(0.4, min(1.5, round(zoom, 3)))
            self._touch(camp)
            return camp

        if op == "reorder":
            camp = self._get_active_campaign(state, payload.get("id"))
            raw_updates = payload.get("updates")
            if raw_updates is None and "quests" in payload:
                raw_updates = payload.get("quests")
            if not isinstance(raw_updates, list) or len(raw_updates) > MAX_CAMPAIGN_NODES:
                raise SecurityViolationError(
                    "INVALID_REORDER",
                    "La lista 'updates' para reordenar es inválida.",
                )

            clean_phases: list[str] | None = None
            if "phases" in payload and payload["phases"] is not None:
                raw_ph = payload["phases"]
                if not isinstance(raw_ph, list) or not (1 <= len(raw_ph) <= 8):
                    raise SecurityViolationError("INVALID_PHASES", "Fases de campaña inválidas (1-8).")
                clean_phases = [validate_short_text(p, "phase", max_len=80) for p in raw_ph]

            vp_patch: dict[str, float] = {}
            for vp_key, lo, hi, digits in (
                ("pan_x", -50000.0, 50000.0, 2),
                ("pan_y", -50000.0, 50000.0, 2),
                ("zoom", 0.4, 1.5, 3),
            ):
                if vp_key in payload and payload[vp_key] is not None:
                    raw_vp = payload[vp_key]
                    if isinstance(raw_vp, bool) or not isinstance(raw_vp, (int, float)) or not math.isfinite(float(raw_vp)):
                        raise SecurityViolationError("INVALID_VIEWPORT", f"Valor inválido en '{vp_key}'.")
                    vp_patch[vp_key] = max(lo, min(hi, round(float(raw_vp), digits)))

            active_by_id = {n["id"]: n for n in camp["nodes"] if n.get("deleted_at") is None}
            parsed_updates: list[tuple[dict[str, Any], dict[str, Any]]] = []
            for item in raw_updates:
                if not isinstance(item, dict):
                    raise SecurityViolationError(
                        "INVALID_REORDER",
                        "Cada elemento de 'updates' debe ser un objeto.",
                    )
                nid = validate_short_text(item.get("id"), "updates.id", max_len=64)
                node = active_by_id.get(nid)
                if node is None:
                    raise SecurityViolationError("NODE_NOT_FOUND", "Nodo de misión no encontrado en la campaña.")
                patch: dict[str, Any] = {}
                if "phase_index" in item and item["phase_index"] is not None:
                    raw_p = item["phase_index"]
                    if isinstance(raw_p, bool) or not isinstance(raw_p, int):
                        raise SecurityViolationError("INVALID_PHASE", "phase_index debe ser un entero entre 0 y 7.")
                    if not (0 <= raw_p <= 7):
                        raise SecurityViolationError("INVALID_PHASE", "Fase fuera de rango (0-7).")
                    patch["phase_index"] = raw_p
                if "branch_id" in item:
                    bid = item["branch_id"]
                    patch["branch_id"] = validate_short_text(bid, "updates.branch_id", max_len=64) if bid else None
                if "order" in item:
                    raw_ord = item["order"]
                    if raw_ord is None:
                        patch["order"] = None
                    else:
                        if isinstance(raw_ord, bool) or not isinstance(raw_ord, int) or not (0 <= raw_ord <= 100000):
                            raise SecurityViolationError(
                                "INVALID_ORDER",
                                "El campo 'order' debe ser un entero entre 0 y 100000.",
                            )
                        patch["order"] = raw_ord
                if "x" in item and item["x"] is not None:
                    raw_x = item["x"]
                    if isinstance(raw_x, bool) or not isinstance(raw_x, (int, float)) or not math.isfinite(float(raw_x)):
                        raise SecurityViolationError("INVALID_POSITION", "Coordenada x inválida.")
                    patch["x"] = max(-20000.0, min(20000.0, round(float(raw_x), 1)))
                if "y" in item and item["y"] is not None:
                    raw_y = item["y"]
                    if isinstance(raw_y, bool) or not isinstance(raw_y, (int, float)) or not math.isfinite(float(raw_y)):
                        raise SecurityViolationError("INVALID_POSITION", "Coordenada y inválida.")
                    patch["y"] = max(-20000.0, min(20000.0, round(float(raw_y), 1)))
                parsed_updates.append((node, patch))

            stamp = now_local_iso()
            if clean_phases is not None:
                camp["phases"] = clean_phases
            if vp_patch:
                camp.update(vp_patch)
            for node, patch in parsed_updates:
                if patch:
                    node.update(patch)
                self._touch(node, stamp)

            active_nodes_sorted = sorted(
                (n for n in camp["nodes"] if n.get("deleted_at") is None),
                key=lambda n: (
                    int(n.get("phase_index", 0)),
                    n["order"] if isinstance(n.get("order"), int) else 1_000_000,
                ),
            )
            deleted_nodes = [n for n in camp["nodes"] if n.get("deleted_at") is not None]
            camp["nodes"] = active_nodes_sorted + deleted_nodes
            self._touch(camp, stamp)
            event_bus.emit("campaign.reordered", {"id": camp["id"], "count": len(parsed_updates)})
            return camp

        raise SecurityViolationError("UNKNOWN_CAMPAIGN_OP", "Operación de campaña desconocida.")

    def mission_save_node(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        camp = self._get_active_campaign(state, payload.get("campaign_id"))
        active_nodes = [n for n in camp["nodes"] if n.get("deleted_at") is None]
        valid_ids = {n["id"] for n in active_nodes}

        node_id = payload.get("id")
        is_new = not node_id
        if is_new:
            if len(active_nodes) >= MAX_CAMPAIGN_NODES:
                raise SecurityViolationError(
                    "NODE_LIMIT_EXCEEDED",
                    f"Máximo de {MAX_CAMPAIGN_NODES} nodos por campaña alcanzado.",
                )
            node_id = new_uuid()
            target = {
                "id": node_id,
                "title": "Nueva Misión",
                "description": "",
                "x": 200,
                "y": 180,
                "checklist": [],
                "requires": [],
                "reward_xp": 100,
                "reward_credits": 100,
                "attribute": "strategy",
                "completed": False,
                "completed_at": None,
                **make_sync_fields(state["origin_device_id"]),
            }
        else:
            existing = next((n for n in active_nodes if n["id"] == node_id), None)
            if not existing:
                raise SecurityViolationError("NODE_NOT_FOUND", "Nodo de misión no encontrado.")
            target = copy.deepcopy(existing)

        if "title" in payload:
            target["title"] = validate_short_text(payload["title"], "title", max_len=200)
        if "description" in payload:
            target["description"] = validate_long_text(payload["description"], "description", max_len=5000)
        if "x" in payload:
            target["x"] = max(-20000.0, min(20000.0, round(float(payload["x"]), 1)))
        if "y" in payload:
            target["y"] = max(-20000.0, min(20000.0, round(float(payload["y"]), 1)))
        if "reward_xp" in payload:
            rxp = payload["reward_xp"]
            if isinstance(rxp, bool) or not isinstance(rxp, int) or not (0 <= rxp <= 10000):
                raise SecurityViolationError("INVALID_REWARD", "XP de misión debe estar entre 0 y 10.000.")
            target["reward_xp"] = rxp
        if "reward_credits" in payload:
            rcr = payload["reward_credits"]
            if isinstance(rcr, bool) or not isinstance(rcr, int) or not (0 <= rcr <= 10000):
                raise SecurityViolationError("INVALID_REWARD", "Créditos de misión entre 0 y 10.000.")
            target["reward_credits"] = rcr
        if "attribute" in payload:
            if payload["attribute"] not in ATTRIBUTES_ENUM:
                raise SecurityViolationError("INVALID_ATTRIBUTE", "Atributo inválido.")
            target["attribute"] = payload["attribute"]
        if "status" in payload:
            st = payload["status"]
            if st not in {"available", "investigating", "completed"}:
                raise SecurityViolationError("INVALID_STATUS", "Estado de nodo inválido.")
            target["status"] = st
        if "investigating_since" in payload:
            inv_s = payload["investigating_since"]
            target["investigating_since"] = (
                validate_short_text(inv_s, "investigating_since", max_len=64) if inv_s else None
            )
        if "branch_id" in payload:
            bid = payload["branch_id"]
            target["branch_id"] = validate_short_text(bid, "branch_id", max_len=64) if bid else None
        if "accent_color" in payload:
            raw_col = str(payload.get("accent_color") or "").strip()
            if not raw_col:
                target["accent_color"] = None
            elif re.match(r"^#[0-9a-fA-F]{6}$", raw_col):
                target["accent_color"] = raw_col.upper()
            else:
                raise SecurityViolationError("INVALID_COLOR", "El color debe estar en formato hexadecimal (#RRGGBB).")
        if "phase_index" in payload:
            pidx = int(payload["phase_index"])
            if not (0 <= pidx <= 7):
                raise SecurityViolationError("INVALID_PHASE", "Fase fuera de rango (0-7).")
            target["phase_index"] = pidx
        if "order" in payload:
            raw_ord = payload["order"]
            if raw_ord is None:
                target["order"] = None
            else:
                if isinstance(raw_ord, bool) or not isinstance(raw_ord, int) or not (0 <= raw_ord <= 100000):
                    raise SecurityViolationError("INVALID_ORDER", "El campo 'order' debe ser un entero entre 0 y 100000.")
                target["order"] = raw_ord
        if "due_date" in payload:
            target["due_date"] = self._clean_due_date(payload.get("due_date"))
        if "linked_wiki_db_id" in payload:
            lw_db = payload["linked_wiki_db_id"]
            target["linked_wiki_db_id"] = (
                validate_short_text(lw_db, "linked_wiki_db_id", max_len=80) if lw_db else None
            )
        if "linked_wiki_entity_id" in payload:
            lw_ent = payload["linked_wiki_entity_id"]
            target["linked_wiki_entity_id"] = (
                validate_short_text(lw_ent, "linked_wiki_entity_id", max_len=64) if lw_ent else None
            )
        if "auto_goal" in payload:
            ag = payload["auto_goal"]
            if ag is None:
                target["auto_goal"] = None
            elif isinstance(ag, dict):
                akind = ag.get("kind")
                if akind not in {
                    "treasury_balance",
                    "treasury_savings",
                    "codex_count",
                    "savings_goal",
                    "codex_entity",
                }:
                    raise SecurityViolationError("INVALID_GOAL", "Tipo de meta automática inválido.")
                raw_target = ag.get("target")
                atarget = int(raw_target) if raw_target is not None else 0
                if not (0 <= atarget <= 99_999_999_99):
                    raise SecurityViolationError("INVALID_GOAL", "Objetivo numérico fuera de rango.")
                alabel = validate_short_text(ag.get("label", ""), "auto_goal.label", allow_empty=True, max_len=120)
                raw_ref = ag.get("ref_id")
                aref = validate_short_text(raw_ref, "auto_goal.ref_id", max_len=64) if raw_ref else None
                goal_obj: dict[str, Any] = {"kind": akind, "target": atarget, "label": alabel}
                if aref is not None:
                    goal_obj["ref_id"] = aref
                target["auto_goal"] = goal_obj
            else:
                raise SecurityViolationError("INVALID_GOAL", "Meta automática inválida.")
        if "checklist" in payload:
            raw_chk = payload["checklist"]
            if not isinstance(raw_chk, list) or len(raw_chk) > 50:
                raise SecurityViolationError("INVALID_CHECKLIST", "Checklist inválida (máx 50 sub-tareas).")
            clean_chk = []
            for idx, item in enumerate(raw_chk, start=1):
                if not isinstance(item, dict):
                    continue
                txt = validate_short_text(item.get("text", ""), "checklist.text", max_len=200)
                cid = validate_short_text(item.get("id", f"chk-{idx}"), "checklist.id", max_len=64)
                clean_chk.append({"id": cid, "text": txt, "done": bool(item.get("done", False))})
            target["checklist"] = clean_chk

        if "requires" in payload:
            raw_reqs = payload["requires"]
            if not isinstance(raw_reqs, list) or len(raw_reqs) > 20:
                raise SecurityViolationError("INVALID_REQUIRES", "Requisitos previos inválidos (máx 20).")
            dedup_reqs: list[str] = []
            for r in raw_reqs:
                r_str = str(r)
                if r_str == node_id:
                    raise SecurityViolationError("CYCLE_DETECTED", "Un nodo no puede depender de sí mismo.")
                if r_str not in valid_ids:
                    raise SecurityViolationError("INVALID_REQUIRES", "Requisito previo inexistente.")
                if r_str not in dedup_reqs:
                    dedup_reqs.append(r_str)
            # Si el nodo ya estaba completado, no puede agregársele un requisito incompleto
            if target["completed"]:
                by_id = {n["id"]: n for n in active_nodes}
                if any(not by_id[r]["completed"] for r in dedup_reqs):
                    raise SecurityViolationError(
                        "CONFLICTING_PREREQUISITE",
                        "No se puede añadir un requisito incompleto a una misión ya completada.",
                    )
            target["requires"] = dedup_reqs

        # Simular grafo candidato y verificar ausencia de ciclos
        candidate_nodes = [n for n in active_nodes if n["id"] != node_id] + [target]
        if has_dependency_cycle(candidate_nodes):
            raise SecurityViolationError(
                "CYCLE_DETECTED",
                "Dependencia circular detectada en el Árbol de Misiones. Operación bloqueada.",
            )

        self._touch(target)
        if is_new:
            camp["nodes"].append(target)
            event_bus.emit("mission.created", {"id": node_id})
        else:
            for i, n in enumerate(camp["nodes"]):
                if n["id"] == node_id:
                    camp["nodes"][i] = target
                    break
            event_bus.emit("mission.updated", {"id": node_id})

        self._touch(camp)
        return target

    def mission_move_nodes(self, state: dict[str, Any], payload: dict[str, Any]) -> None:
        camp = self._get_active_campaign(state, payload.get("campaign_id"))
        moves = payload.get("positions", [])
        if not isinstance(moves, list):
            raise SecurityViolationError("INVALID_POSITIONS", "Lista de coordenadas inválida.")
        by_id = {n["id"]: n for n in camp["nodes"] if n.get("deleted_at") is None}
        for item in moves:
            if isinstance(item, dict) and item.get("id") in by_id:
                node = by_id[item["id"]]
                node["x"] = max(-20000.0, min(20000.0, round(float(item["x"]), 1)))
                node["y"] = max(-20000.0, min(20000.0, round(float(item["y"]), 1)))
                self._touch(node)
        self._touch(camp)

    def mission_complete(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        camp = self._get_active_campaign(state, payload.get("campaign_id"))
        nid = validate_short_text(payload.get("id"), "id", max_len=64)
        active_nodes = {n["id"]: n for n in camp["nodes"] if n.get("deleted_at") is None}
        node = active_nodes.get(nid)
        if not node:
            raise SecurityViolationError("NODE_NOT_FOUND", "Misión no encontrada.")

        if node["completed"]:
            raise SecurityViolationError("ALREADY_CLAIMED", "Esta misión ya está completada.")

        # Revalidar en Python que TODOS los requisitos previos (AND) estén completados
        for req_id in node["requires"]:
            req_node = active_nodes.get(req_id)
            if not req_node or not req_node["completed"]:
                raise SecurityViolationError(
                    "MISSION_LOCKED",
                    "Misión bloqueada: todos los requisitos previos deben completarse primero.",
                )

        net_xp, net_cr, _ = self._get_net_claim(state["ledger"], nid, "permanent")
        if net_xp > 0 or net_cr > 0:
            raise SecurityViolationError("ALREADY_CLAIMED", "La recompensa de esta misión ya fue reclamada.")

        stamp = now_local_iso()
        node["completed"] = True
        node["status"] = "completed"
        node["completed_at"] = stamp
        for chk in node["checklist"]:
            chk["done"] = True
        self._touch(node, stamp)
        self._touch(camp, stamp)

        self._append_ledger(
            state,
            event_type="mission.completed",
            ref_id=nid,
            cycle_key="permanent",
            xp=int(node["reward_xp"]),
            credits=int(node["reward_credits"]),
            attribute=node["attribute"],
            now_iso=stamp,
        )
        event_bus.emit("mission.completed", {"id": nid, "campaign_id": camp["id"]})
        return {"node": node}

    def mission_investigate(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        camp = self._get_active_campaign(state, payload.get("campaign_id"))
        nid = validate_short_text(payload.get("id"), "id", max_len=64)
        active_nodes = {n["id"]: n for n in camp["nodes"] if n.get("deleted_at") is None}
        node = active_nodes.get(nid)
        if not node:
            raise SecurityViolationError("NODE_NOT_FOUND", "Misión no encontrada.")
        if node["completed"]:
            raise SecurityViolationError("ALREADY_CLAIMED", "Esta misión ya está completada.")
        for req_id in node["requires"]:
            req_node = active_nodes.get(req_id)
            if not req_node or not req_node["completed"]:
                raise SecurityViolationError(
                    "MISSION_LOCKED",
                    "Misión bloqueada: completa los requisitos previos antes de iniciar investigación.",
                )
        stamp = now_local_iso()
        node["status"] = "investigating"
        node["investigating_since"] = stamp
        self._touch(node, stamp)
        self._touch(camp, stamp)
        return {"node": node}

    def mission_uncomplete(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        camp = self._get_active_campaign(state, payload.get("campaign_id"))
        nid = validate_short_text(payload.get("id"), "id", max_len=64)
        confirm_cascade = bool(payload.get("confirm_cascade", False))

        active_nodes = {n["id"]: n for n in camp["nodes"] if n.get("deleted_at") is None}
        root = active_nodes.get(nid)
        if not root or not root["completed"]:
            raise SecurityViolationError("NOT_CLAIMED", "La misión no está completada.")

        # Buscar descendientes completados en cascada
        children_map: dict[str, list[str]] = {k: [] for k in active_nodes}
        for n in active_nodes.values():
            for req in n["requires"]:
                if req in children_map:
                    children_map[req].append(n["id"])

        completed_descendants: list[str] = []
        queue = list(children_map.get(nid, []))
        visited = {nid}
        while queue:
            curr = queue.pop(0)
            if curr in visited:
                continue
            visited.add(curr)
            c_node = active_nodes[curr]
            if c_node["completed"]:
                completed_descendants.append(curr)
            queue.extend(children_map.get(curr, []))

        if completed_descendants and not confirm_cascade:
            return {
                "requires_confirmation": True,
                "affected_ids": completed_descendants,
                "affected_titles": [active_nodes[i]["title"] for i in completed_descendants],
            }

        to_revert = [nid, *completed_descendants]
        total_revert_credits = 0
        claims: list[tuple[str, int, int, str | None]] = []
        for target_id in to_revert:
            nxp, ncr, nattr = self._get_net_claim(state["ledger"], target_id, "permanent")
            total_revert_credits += ncr
            claims.append((target_id, nxp, ncr, nattr))

        econ = compute_economy(state)
        if econ["credits"] - total_revert_credits < 0:
            raise SecurityViolationError(
                "INSUFFICIENT_CREDITS_TO_REVERT",
                "Créditos insuficientes para revertir en cascada recompensas ya gastadas.",
            )

        stamp = now_local_iso()
        for target_id, nxp, ncr, nattr in claims:
            t_node = active_nodes[target_id]
            t_node["completed"] = False
            t_node["status"] = "available"
            t_node["investigating_since"] = None
            t_node["completed_at"] = None
            self._touch(t_node, stamp)
            if nxp != 0 or ncr != 0:
                self._append_ledger(
                    state,
                    event_type="mission.uncompleted",
                    ref_id=target_id,
                    cycle_key="permanent",
                    xp=-nxp,
                    credits=-ncr,
                    attribute=nattr or t_node["attribute"],
                    now_iso=stamp,
                )

        self._touch(camp, stamp)
        event_bus.emit("mission.uncompleted", {"ids": to_revert})
        return {"requires_confirmation": False, "reverted_ids": to_revert}

    def mission_delete(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        camp = self._get_active_campaign(state, payload.get("campaign_id"))
        nid = validate_short_text(payload.get("id"), "id", max_len=64)
        reconnect = bool(payload.get("reconnect_children", True))

        active_nodes = {n["id"]: n for n in camp["nodes"] if n.get("deleted_at") is None}
        target = active_nodes.get(nid)
        if not target:
            raise SecurityViolationError("NODE_NOT_FOUND", "Misión no encontrada.")

        if target["completed"]:
            raise SecurityViolationError(
                "COMPLETED_NODE_PROTECTED",
                "Desmarque la misión primero antes de eliminarla para mantener íntegro el ledger.",
            )

        stamp = now_local_iso()
        parent_reqs = list(target["requires"])

        for n in active_nodes.values():
            if nid in n["requires"]:
                updated_reqs = [r for r in n["requires"] if r != nid]
                if reconnect:
                    for pr in parent_reqs:
                        if pr != n["id"] and pr not in updated_reqs:
                            updated_reqs.append(pr)
                n["requires"] = updated_reqs
                self._touch(n, stamp)

        target["deleted_at"] = stamp
        self._touch(target, stamp)
        self._touch(camp, stamp)
        event_bus.emit("mission.deleted", {"id": nid})
        return {"deleted_id": nid}

    # --- Módulo 03: Tesorería Real y Tienda de Suministros ---

    def treasury_save_tx(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        treasury = state["treasury"]
        txs = treasury["transactions"]
        active_txs = [t for t in txs if t.get("deleted_at") is None]

        tx_id = payload.get("id")
        kind = payload.get("kind")
        if kind not in TX_KINDS_ENUM:
            raise SecurityViolationError("INVALID_KIND", "El tipo debe ser 'income', 'expense' o 'transfer'.")
        amount_cents = validate_cents(payload.get("amount_cents"), allow_zero=False, allow_negative=False)
        allowed_cats = set(TX_CATEGORIES_ENUM) | {"general"}
        for cat_list_key in ("categories", "custom_categories"):
            for c in treasury.get(cat_list_key, []):
                if isinstance(c, dict):
                    if c.get("id"):
                        allowed_cats.add(c["id"])
                    if c.get("name"):
                        allowed_cats.add(c["name"])
        category = validate_short_text(payload.get("category") or "general", "category", max_len=60)
        if category not in allowed_cats:
            raise SecurityViolationError("INVALID_CATEGORY", "Categoría financiera inválida.")
        raw_concept = payload.get("concept")
        if not raw_concept and payload.get("note"):
            raw_concept = payload.get("note")
        concept = validate_short_text(raw_concept, "concept", max_len=200)
        _parse_iso_date(payload.get("date"), "date")
        date_s = str(payload["date"])

        raw_acc = payload.get("account_id") if payload.get("account_id") is not None else payload.get("account")
        account_id = validate_short_text(raw_acc, "account_id", max_len=64) if raw_acc else None
        raw_target_acc = payload.get("target_account_id")
        target_account_id = validate_short_text(raw_target_acc, "target_account_id", max_len=64) if raw_target_acc else None
        if kind == "transfer":
            if not account_id or not target_account_id or account_id == target_account_id:
                raise SecurityViolationError(
                    "INVALID_TRANSFER",
                    "Una transferencia interna requiere cuenta de origen y cuenta destino distintas.",
                )
        raw_ccat = payload.get("custom_category")
        custom_category = validate_short_text(raw_ccat, "custom_category", max_len=60) if raw_ccat else None
        raw_rec_id = payload.get("recurring_id")
        recurring_id = validate_short_text(raw_rec_id, "recurring_id", max_len=64) if raw_rec_id else None
        raw_obl_id = payload.get("obligation_id")
        obligation_id = validate_short_text(raw_obl_id, "obligation_id", max_len=64) if raw_obl_id else None
        raw_inc_cls = payload.get("income_class")
        income_class = raw_inc_cls if raw_inc_cls in set(INCOME_CLASSES_ENUM) else None
        raw_gross_amt = payload.get("gross_amount_cents")
        gross_amount_cents = (
            validate_cents(raw_gross_amt, allow_zero=True, allow_negative=False)
            if raw_gross_amt is not None and raw_gross_amt != ""
            else None
        )
        is_reimbursement = bool(payload.get("is_reimbursement", False)) if "is_reimbursement" in payload else None
        raw_cf_id = payload.get("cashflow_log_id")
        cashflow_log_id = validate_short_text(raw_cf_id, "cashflow_log_id", max_len=64) if raw_cf_id else None
        fx_fields = _normalize_fx_payment_fields(payload)
        raw_cid = payload.get("contact_id")
        contact_id = validate_short_text(raw_cid, "contact_id", max_len=64) if raw_cid else None
        contacts = treasury.setdefault("contacts", [])
        matched_contact = (
            next((c for c in contacts if isinstance(c, dict) and c.get("id") == contact_id), None)
            if contact_id
            else None
        )

        stamp = now_local_iso()
        today_s = datetime.now().astimezone().strftime("%Y-%m-%d")

        if not tx_id:
            if len(active_txs) >= 9900:
                raise SecurityViolationError("LIMIT_EXCEEDED", "Límite de movimientos alcanzado.")
            now_dt = datetime.now().astimezone()
            last_dt = None
            for prev in txs:
                raw_c = prev.get("created_at")
                if isinstance(raw_c, str):
                    try:
                        p_dt = datetime.fromisoformat(raw_c)
                        if last_dt is None or p_dt > last_dt:
                            last_dt = p_dt
                    except ValueError:
                        pass
            if (
                last_dt is not None
                and now_dt <= last_dt
                and last_dt.date() == now_dt.date()
                and (last_dt - now_dt) < timedelta(seconds=5)
            ):
                now_dt = last_dt + timedelta(microseconds=1)
            tx_stamp = now_dt.isoformat(timespec="microseconds")

            tx: dict[str, Any] = {
                "id": new_uuid(),
                "kind": kind,
                "amount_cents": amount_cents,
                "category": category,
                "concept": concept,
                "date": date_s,
                **make_sync_fields(state["origin_device_id"], tx_stamp),
            }
            if account_id is not None:
                tx["account_id"] = account_id
                treasury["last_used_account_id"] = account_id
            if target_account_id is not None:
                tx["target_account_id"] = target_account_id
            if custom_category is not None:
                tx["custom_category"] = custom_category
            if recurring_id is not None:
                tx["recurring_id"] = recurring_id
            if obligation_id is not None:
                tx["obligation_id"] = obligation_id
            if income_class is not None:
                tx["income_class"] = income_class
            if gross_amount_cents is not None:
                tx["gross_amount_cents"] = gross_amount_cents
            if is_reimbursement:
                tx["is_reimbursement"] = True
            if cashflow_log_id is not None:
                tx["cashflow_log_id"] = cashflow_log_id
            for fx_k, fx_v in fx_fields.items():
                if fx_v is not None:
                    tx[fx_k] = fx_v
            if matched_contact is not None:
                tx["contact_id"] = matched_contact["id"]
                if kind in {"expense", "transfer"}:
                    matched_contact["total_sent_cents"] = min(
                        MAX_MONEY_CENTS,
                        int(matched_contact.get("total_sent_cents", 0) or 0) + amount_cents,
                    )
                    matched_contact["send_count"] = min(
                        1_000_000,
                        int(matched_contact.get("send_count", 0) or 0) + 1,
                    )
                    matched_contact["last_sent_at"] = stamp
            txs.append(tx)

            # XP a Finanzas con tope diario anti-farmeo (solo income/expense reales)
            if kind != "transfer":
                cap = int(treasury.get("finance_daily_xp_cap", 50))
                earned_today = sum(
                    int(e["xp"])
                    for e in state["ledger"]
                    if e.get("deleted_at") is None
                    and e["type"] == "treasury.logged"
                    and e["cycleKey"] == today_s
                    and int(e["xp"]) > 0
                )
                xp_grant = max(0, min(FINANCE_TX_XP, cap - earned_today))
                if xp_grant > 0:
                    self._append_ledger(
                        state,
                        event_type="treasury.logged",
                        ref_id=tx["id"],
                        cycle_key=today_s,
                        xp=xp_grant,
                        credits=0,
                        attribute="finance",
                        now_iso=stamp,
                    )
            event_bus.emit("treasury.tx.created", {"id": tx["id"]})
            return tx

        existing = next((t for t in active_txs if t["id"] == tx_id), None)
        if not existing:
            raise SecurityViolationError("NOT_FOUND", "Movimiento no encontrado.")
        existing["kind"] = kind
        existing["amount_cents"] = amount_cents
        existing["category"] = category
        existing["concept"] = concept
        existing["date"] = date_s
        existing["account_id"] = account_id
        existing["target_account_id"] = target_account_id
        existing["custom_category"] = custom_category
        if "recurring_id" in payload:
            existing["recurring_id"] = recurring_id
        if "obligation_id" in payload:
            existing["obligation_id"] = obligation_id
        if "income_class" in payload:
            existing["income_class"] = income_class
        if "gross_amount_cents" in payload:
            if gross_amount_cents is not None:
                existing["gross_amount_cents"] = gross_amount_cents
            else:
                existing.pop("gross_amount_cents", None)
        if is_reimbursement is not None:
            existing["is_reimbursement"] = is_reimbursement
        if "cashflow_log_id" in payload:
            existing["cashflow_log_id"] = cashflow_log_id
        for fx_k, fx_v in fx_fields.items():
            existing[fx_k] = fx_v
        if "contact_id" in payload:
            existing["contact_id"] = matched_contact["id"] if matched_contact is not None else None
        self._touch(existing, stamp)
        event_bus.emit("treasury.tx.updated", {"id": tx_id})
        return existing

    def treasury_delete_tx(self, state: dict[str, Any], payload: dict[str, Any]) -> None:
        tid = validate_short_text(payload.get("id"), "id", max_len=64)
        tx = next(
            (t for t in state["treasury"]["transactions"] if t["id"] == tid and t.get("deleted_at") is None),
            None,
        )
        if not tx:
            raise SecurityViolationError("NOT_FOUND", "Movimiento no encontrado.")
        stamp = now_local_iso()
        tx["deleted_at"] = stamp
        self._touch(tx, stamp)
        event_bus.emit("treasury.tx.deleted", {"id": tid})

    def treasury_restore_tx(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        """Restaura un movimiento eliminado (Deshacer 5s) devolviendo íntegro el saldo de la billetera."""
        tid = validate_short_text(payload.get("id"), "id", max_len=64)
        tx = next((t for t in state["treasury"]["transactions"] if t["id"] == tid), None)
        if not tx:
            raise SecurityViolationError("NOT_FOUND", "Movimiento no encontrado para restaurar.")
        stamp = now_local_iso()
        tx["deleted_at"] = None
        self._touch(tx, stamp)
        event_bus.emit("treasury.tx.restored", {"id": tid})
        return tx

    def treasury_delete_tx_batch(self, state: dict[str, Any], payload: dict[str, Any]) -> int:
        raw_ids = payload.get("ids")
        if not isinstance(raw_ids, list) or not raw_ids or len(raw_ids) > 500:
            raise SecurityViolationError("INVALID_IDS", "Lista de IDs inválida.")
        wanted = {validate_short_text(x, "id", max_len=64) for x in raw_ids}
        stamp = now_local_iso()
        deleted = 0
        for tx in state["treasury"]["transactions"]:
            if tx["id"] in wanted and tx.get("deleted_at") is None:
                tx["deleted_at"] = stamp
                self._touch(tx, stamp)
                deleted += 1
        return deleted

    @staticmethod
    def _ensure_sub_accounts(tr: dict[str, Any]) -> list[dict[str, Any]]:
        if not isinstance(tr.get("sub_accounts"), list) or len(tr["sub_accounts"]) == 0:
            open_cents = int(tr.get("opening_balance_cents", 0))
            tr["sub_accounts"] = [
                {**a, "initial_cents": open_cents if idx == 0 else 0}
                for idx, a in enumerate(DEFAULT_SUB_ACCOUNTS)
            ]
        return tr["sub_accounts"]

    @staticmethod
    def _ensure_categories(tr: dict[str, Any]) -> list[dict[str, Any]]:
        if "categories" not in tr or not isinstance(tr.get("categories"), list):
            base = [copy.deepcopy(c) for c in DEFAULT_BASE_CATEGORIES]
            existing_ids = {c["id"] for c in base}
            for cc in tr.get("custom_categories", []):
                if isinstance(cc, dict) and cc.get("id") and cc["id"] not in existing_ids:
                    base.append(copy.deepcopy(cc))
                    existing_ids.add(cc["id"])
            tr["categories"] = base
        return tr["categories"]

    @staticmethod
    def _sync_custom_categories(tr: dict[str, Any]) -> None:
        cats = tr.get("categories")
        if isinstance(cats, list):
            tr["custom_categories"] = [
                copy.deepcopy(c) for c in cats if isinstance(c, dict) and c.get("id") not in _BASE_CATEGORY_IDS
            ]

    def _reassign_deleted_accounts(
        self,
        tr: dict[str, Any],
        deleted_accs: list[dict[str, Any]],
        fallback_id: str,
        stamp: str,
    ) -> None:
        deleted_ids = {a["id"] for a in deleted_accs}
        deleted_labels = {a["id"].lower() for a in deleted_accs} | {a["name"].lower() for a in deleted_accs}
        for tx in tr.get("transactions", []):
            acc_id = tx.get("account_id")
            matched = False
            if acc_id in deleted_ids:
                tx["account_id"] = fallback_id
                matched = True
            elif not acc_id:
                m = re.match(r"^\[([^\]]+)\]", str(tx.get("concept") or "").strip())
                if m and m.group(1).strip().lower() in deleted_labels:
                    tx["account_id"] = fallback_id
                    matched = True
            if tx.get("target_account_id") in deleted_ids:
                tx["target_account_id"] = fallback_id
                matched = True
            if matched:
                self._touch(tx, stamp)
        for col in ("investments", "installments", "recurring_items", "quick_presets", "savings_goals", "loans"):
            for item in tr.get(col, []):
                if isinstance(item, dict) and item.get("account_id") in deleted_ids:
                    item["account_id"] = fallback_id

    def _reassign_deleted_category(
        self,
        tr: dict[str, Any],
        deleted_cat: dict[str, Any],
        target_cat_id: str,
        target_cat_obj: dict[str, Any] | None,
        stamp: str,
    ) -> None:
        old_id = deleted_cat["id"]
        old_name = deleted_cat["name"]
        is_dest_base = target_cat_id in _BASE_CATEGORY_IDS or target_cat_id == "general"
        dest_custom_name = None if is_dest_base else (target_cat_obj["name"] if target_cat_obj else None)
        for tx in tr.get("transactions", []):
            if tx.get("category") == old_id or (tx.get("custom_category") and tx.get("custom_category") == old_name):
                tx["category"] = target_cat_id
                tx["custom_category"] = dest_custom_name
                self._touch(tx, stamp)
        for col in ("recurring_items", "quick_presets"):
            for item in tr.get(col, []):
                if isinstance(item, dict) and item.get("category") in {old_id, old_name}:
                    item["category"] = target_cat_id
        cb = tr.get("category_budgets")
        if isinstance(cb, dict):
            for key in (old_id, old_name):
                if key in cb:
                    old_val = int(cb.pop(key))
                    if old_val > 0:
                        cb[target_cat_id] = min(99_999_999_99, int(cb.get(target_cat_id, 0)) + old_val)

    @staticmethod
    def _normalize_credit_card_account_fields(src: dict[str, Any], base: dict[str, Any] | None = None) -> dict[str, Any]:
        is_cc = bool(src.get("is_credit_card", base.get("is_credit_card", False) if base else False))
        out: dict[str, Any] = {"is_credit_card": is_cc}
        if is_cc:
            raw_limit = src.get("credit_limit_cents", base.get("credit_limit_cents", 0) if base else 0)
            out["credit_limit_cents"] = validate_cents(raw_limit or 0, allow_zero=True, allow_negative=False)
            try:
                c_day = int(src.get("closing_day", base.get("closing_day", 25) if base else 25))
            except (TypeError, ValueError):
                c_day = 25
            try:
                d_day = int(src.get("due_day", base.get("due_day", 5) if base else 5))
            except (TypeError, ValueError):
                d_day = 5
            out["closing_day"] = max(1, min(31, c_day))
            out["due_day"] = max(1, min(31, d_day))
        return out

    def account_save(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        tr = state["treasury"]
        sub_accounts = self._ensure_sub_accounts(tr)
        name = validate_short_text(payload.get("name"), "name", max_len=80)
        raw_id = payload.get("id")
        acc_id = validate_short_text(raw_id, "id", max_len=64) if raw_id else None
        existing = next((a for a in sub_accounts if a["id"] == acc_id), None) if acc_id else None
        if existing:
            existing["name"] = name
            if "icon" in payload:
                existing["icon"] = (
                    validate_short_text(payload.get("icon") or "bank", "icon", allow_empty=True, max_len=16) or "bank"
                )
            if "color" in payload:
                existing["color"] = validate_short_text(payload.get("color") or "#60A5FA", "color", max_len=32)
            if "initial_cents" in payload and payload["initial_cents"] is not None:
                existing["initial_cents"] = validate_cents(
                    payload["initial_cents"], allow_zero=True, allow_negative=True
                )
            if any(k in payload for k in ("is_credit_card", "credit_limit_cents", "closing_day", "due_day")):
                cc_meta = self._normalize_credit_card_account_fields(payload, existing)
                existing.update(cc_meta)
                if not cc_meta["is_credit_card"]:
                    for k in ("credit_limit_cents", "closing_day", "due_day"):
                        existing.pop(k, None)
            if "yield_enabled" in payload or "yield_tna" in payload or "yield_auto_tna" in payload:
                y_en = bool(payload.get("yield_enabled", existing.get("yield_enabled", False)))
                existing["yield_enabled"] = y_en
                if y_en:
                    try:
                        y_tna = round(max(0.0, min(1000.0, float(payload.get("yield_tna", existing.get("yield_tna", 32.0)) or 0.0))), 2)
                    except (TypeError, ValueError):
                        y_tna = 32.0
                    existing["yield_tna"] = y_tna
                    if "yield_auto_tna" in payload:
                        existing["yield_auto_tna"] = bool(payload.get("yield_auto_tna"))
                    if "yield_tna_updated_at" in payload and payload.get("yield_tna_updated_at"):
                        existing["yield_tna_updated_at"] = validate_short_text(payload["yield_tna_updated_at"], "yield_tna_updated_at", max_len=32)
                else:
                    existing.pop("yield_tna", None)
                    existing.pop("yield_auto_tna", None)
                    existing.pop("yield_tna_updated_at", None)
            tr["opening_balance_cents"] = sum(int(a.get("initial_cents", 0)) for a in sub_accounts)
            event_bus.emit("treasury.account.saved", {"id": existing["id"]})
            return existing

        if len(sub_accounts) >= 30:
            raise SecurityViolationError("LIMIT_EXCEEDED", "Máximo de cuentas alcanzado (30).")
        new_acc = {
            "id": acc_id or f"acc-{new_uuid()[:8]}",
            "name": name,
            "icon": validate_short_text(payload.get("icon", "bank"), "icon", allow_empty=True, max_len=16) or "bank",
            "color": validate_short_text(payload.get("color", "#60A5FA"), "color", max_len=32),
            "initial_cents": validate_cents(payload.get("initial_cents", 0), allow_zero=True, allow_negative=True),
            **self._normalize_credit_card_account_fields(payload),
            **(
                {
                    "yield_enabled": True,
                    "yield_tna": round(max(0.0, min(1000.0, float(payload.get("yield_tna", 32.0) or 32.0))), 2),
                }
                if payload.get("yield_enabled")
                else {}
            ),
        }
        sub_accounts.append(new_acc)
        tr["opening_balance_cents"] = sum(int(a.get("initial_cents", 0)) for a in sub_accounts)
        event_bus.emit("treasury.account.saved", {"id": new_acc["id"]})
        return new_acc

    def account_delete(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        tr = state["treasury"]
        sub_accounts = self._ensure_sub_accounts(tr)
        acc_id = validate_short_text(payload.get("id"), "id", max_len=64)
        target = next((a for a in sub_accounts if a["id"] == acc_id), None)
        if not target:
            raise SecurityViolationError("NOT_FOUND", "Cuenta no encontrada.")
        if len(sub_accounts) <= 1:
            raise SecurityViolationError(
                "LAST_ACCOUNT_PROTECTED",
                "Debe conservar al menos una cuenta bancaria o billetera.",
            )
        remaining = [a for a in sub_accounts if a["id"] != acc_id]
        raw_reassign = payload.get("reassign_to")
        if raw_reassign:
            fb_id = validate_short_text(raw_reassign, "reassign_to", max_len=64)
            if fb_id not in {a["id"] for a in remaining}:
                raise SecurityViolationError(
                    "INVALID_REASSIGN",
                    "La cuenta destino para reasignación no existe.",
                )
        else:
            fb_id = remaining[0]["id"]

        stamp = now_local_iso()
        self._reassign_deleted_accounts(tr, [target], fb_id, stamp)
        tr["sub_accounts"] = remaining
        tr["opening_balance_cents"] = sum(int(a.get("initial_cents", 0)) for a in remaining)
        event_bus.emit("treasury.account.deleted", {"id": acc_id, "reassigned_to": fb_id})
        return {"deleted_id": acc_id, "reassigned_to": fb_id}

    def category_save(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        tr = state["treasury"]
        cats = self._ensure_categories(tr)
        name = validate_short_text(payload.get("name"), "name", max_len=60)
        raw_id = payload.get("id")
        cat_id = validate_short_text(raw_id, "id", max_len=64) if raw_id else None
        existing = next((c for c in cats if c["id"] == cat_id), None) if cat_id else None
        stamp = now_local_iso()

        if existing:
            old_name = existing["name"]
            if any(c["id"] != existing["id"] and c["name"].lower() == name.lower() for c in cats):
                raise SecurityViolationError("DUPLICATE_CATEGORY", "Ya existe otra categoría con ese nombre.")
            existing["name"] = name
            if "icon" in payload:
                existing["icon"] = (
                    validate_short_text(payload.get("icon") or "tag", "icon", allow_empty=True, max_len=16) or "tag"
                )
            if "color" in payload:
                existing["color"] = validate_short_text(payload.get("color") or "#60A5FA", "color", max_len=32)
            if "kind" in payload:
                ckind = payload.get("kind")
                if ckind in {"income", "expense", "both"}:
                    existing["kind"] = ckind
            if "income_class" in payload:
                ic = payload.get("income_class")
                if ic in set(INCOME_CLASSES_ENUM):
                    existing["income_class"] = ic
                else:
                    existing.pop("income_class", None)
            if old_name != name:
                for tx in tr.get("transactions", []):
                    if tx.get("custom_category") == old_name:
                        tx["custom_category"] = name
                        self._touch(tx, stamp)
            self._sync_custom_categories(tr)
            event_bus.emit("treasury.category.saved", {"id": existing["id"]})
            return existing

        if len(cats) >= 50:
            raise SecurityViolationError("LIMIT_EXCEEDED", "Máximo de categorías alcanzado (50).")
        if any(c["name"].lower() == name.lower() for c in cats):
            raise SecurityViolationError("DUPLICATE_CATEGORY", "Ya existe una categoría con ese nombre.")
        ckind = payload.get("kind", "both")
        if ckind not in {"income", "expense", "both"}:
            ckind = "both"
        new_cat = {
            "id": cat_id or f"cat-{new_uuid()[:8]}",
            "name": name,
            "icon": validate_short_text(payload.get("icon", "tag"), "icon", allow_empty=True, max_len=16) or "tag",
            "color": validate_short_text(payload.get("color", "#60A5FA"), "color", max_len=32),
            "kind": ckind,
        }
        if payload.get("income_class") in set(INCOME_CLASSES_ENUM):
            new_cat["income_class"] = payload["income_class"]
        cats.append(new_cat)
        self._sync_custom_categories(tr)
        event_bus.emit("treasury.category.saved", {"id": new_cat["id"]})
        return new_cat

    def category_delete(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        tr = state["treasury"]
        cats = self._ensure_categories(tr)
        cat_id = validate_short_text(payload.get("id"), "id", max_len=64)
        target = next((c for c in cats if c["id"] == cat_id or c["name"] == cat_id), None)
        if not target:
            raise SecurityViolationError("NOT_FOUND", "Categoría no encontrada.")
        remaining = [c for c in cats if c["id"] != target["id"]]
        raw_reassign = payload.get("reassign_to")
        if raw_reassign:
            dest_id = validate_short_text(raw_reassign, "reassign_to", max_len=64)
            if dest_id == target["id"]:
                raise SecurityViolationError(
                    "INVALID_REASSIGN",
                    "No puede reasignar a la misma categoría eliminada.",
                )
            dest_obj = next((c for c in remaining if c["id"] == dest_id or c["name"] == dest_id), None)
            if dest_obj:
                dest_id = dest_obj["id"]
            elif dest_id != "general":
                raise SecurityViolationError(
                    "INVALID_REASSIGN",
                    "La categoría destino para reasignación no existe.",
                )
        else:
            dest_id = "general"
            dest_obj = None

        stamp = now_local_iso()
        self._reassign_deleted_category(tr, target, dest_id, dest_obj, stamp)
        tr["categories"] = remaining
        self._sync_custom_categories(tr)
        event_bus.emit("treasury.category.deleted", {"id": target["id"], "reassigned_to": dest_id})
        return {"deleted_id": target["id"], "reassigned_to": dest_id}

    @staticmethod
    def _opt_nonneg_float(raw_v: Any, field_lbl: str, upper: float) -> float | None:
        if raw_v is None:
            return None
        if isinstance(raw_v, bool) or not isinstance(raw_v, (int, float)):
            raise SecurityViolationError("INVALID_NUMBER", f"Campo '{field_lbl}' inválido.")
        val_f = float(raw_v)
        if not math.isfinite(val_f) or val_f < 0 or val_f > upper:
            raise SecurityViolationError("OUT_OF_RANGE", f"Campo '{field_lbl}' fuera de rango.")
        return val_f

    def _normalize_investment_item(self, inv: dict[str, Any], *, require_id: bool = True) -> dict[str, Any]:
        raw_title = inv.get("title")
        raw_name = inv.get("name")
        raw_ticker = inv.get("ticker")
        title_str = validate_short_text(raw_title, "inv.title", max_len=120) if isinstance(raw_title, str) and raw_title.strip() else ""
        name_str = validate_short_text(raw_name, "inv.name", max_len=120) if isinstance(raw_name, str) and raw_name.strip() else ""
        ticker = validate_short_text(raw_ticker, "inv.ticker", max_len=32).upper() if isinstance(raw_ticker, str) and raw_ticker.strip() else None

        if title_str:
            label = title_str
        elif name_str:
            label = name_str
        elif ticker:
            label = ticker
        else:
            raise SecurityViolationError(
                "EMPTY_STRING",
                "El campo 'title' o 'name' de la inversión no puede estar vacío.",
            )

        raw_asset_type = inv.get("asset_type")
        asset_type = (
            validate_short_text(raw_asset_type, "inv.asset_type", max_len=40)
            if isinstance(raw_asset_type, str) and raw_asset_type.strip()
            else None
        )
        asset_type_low = asset_type.lower() if asset_type else ""

        raw_mode = inv.get("mode")
        if raw_mode is not None and raw_mode != "":
            if raw_mode not in {"plazo_fijo", "remunerada", "activos"}:
                raise SecurityViolationError("INVALID_INVESTMENT_MODE", "Modalidad de inversión inválida.")
            inv_mode = raw_mode
        elif asset_type_low in {
            "usd",
            "dollar",
            "cedear",
            "stock",
            "stock_arg",
            "stock_usa",
            "bond",
            "crypto",
            "activos",
        } or ticker:
            inv_mode = "activos"
        elif asset_type_low == "remunerada":
            inv_mode = "remunerada"
        else:
            inv_mode = "plazo_fijo"

        raw_sd = inv.get("start_date")
        if raw_sd:
            start_dt = _parse_iso_date(raw_sd, "inv.start_date")
            start_date_s = str(raw_sd)
        else:
            start_date_s = today_local_str()
            start_dt = datetime.strptime(start_date_s, "%Y-%m-%d").date()

        raw_tna = inv.get("tna")
        tna_val = self._opt_nonneg_float(raw_tna, "inv.tna", 10000.0) if raw_tna is not None else None

        raw_rate_pct = inv.get("rate_pct")
        if raw_rate_pct is not None:
            rate_val = self._opt_nonneg_float(raw_rate_pct, "inv.rate_pct", 10000.0)
            assert rate_val is not None
        elif tna_val is not None:
            rate_val = tna_val
        else:
            rate_val = 0.0

        if inv.get("rate_period") == "monthly":
            rate_period = "monthly"
        else:
            rate_period = "tna"

        if "term_days" in inv and inv["term_days"] is not None:
            raw_td = inv["term_days"]
            if isinstance(raw_td, bool) or not isinstance(raw_td, int) or not (0 <= raw_td <= 3650):
                raise SecurityViolationError("INVALID_TERM_DAYS", "El plazo en días debe ser un entero entre 0 y 3650.")
            term_days = raw_td
        else:
            term_days = 30 if inv_mode == "plazo_fijo" else 0

        raw_currency = inv.get("currency")
        if raw_currency is not None and raw_currency != "":
            if not isinstance(raw_currency, str) or raw_currency.strip().upper() not in {"ARS", "USD"}:
                raise SecurityViolationError("INVALID_CURRENCY", "La moneda de la inversión debe ser 'ARS' o 'USD'.")
            currency = raw_currency.strip().upper()
        elif asset_type_low in {"usd", "dollar", "stock_usa", "crypto"}:
            currency = "USD"
        else:
            currency = "ARS"

        maturity_date: str | None = None
        if "maturity_date" in inv and inv["maturity_date"] not in (None, ""):
            raw_md = inv["maturity_date"]
            if not isinstance(raw_md, str):
                raise SecurityViolationError("INVALID_DATE", "Fecha de vencimiento inválida (use YYYY-MM-DD).")
            clean_md = raw_md.strip()
            _parse_iso_date(clean_md, "inv.maturity_date")
            maturity_date = clean_md
        elif inv_mode == "plazo_fijo" and term_days > 0 and inv.get("maturity_date") != "":
            maturity_date = (start_dt + timedelta(days=term_days)).strftime("%Y-%m-%d")

        raw_id = inv.get("id")
        if require_id or (isinstance(raw_id, str) and raw_id.strip()):
            inv_id = validate_short_text(raw_id, "inv.id", max_len=64)
        else:
            inv_id = f"inv-{new_uuid()[:8]}"

        item: dict[str, Any] = {
            "id": inv_id,
            "title": label,
            "name": name_str or label,
            "mode": inv_mode,
            "account_id": (
                validate_short_text(inv["account_id"], "inv.account_id", max_len=64)
                if inv.get("account_id")
                else None
            ),
            "rate_pct": round(rate_val, 3),
            "rate_period": rate_period,
            "term_days": term_days,
            "start_date": start_date_s,
            "currency": currency,
            "redeemed": bool(inv.get("redeemed", False)),
        }
        if tna_val is not None:
            item["tna"] = round(tna_val, 3)
        elif rate_period == "tna":
            item["tna"] = round(rate_val, 3)
        if maturity_date is not None:
            item["maturity_date"] = maturity_date

        if "quantity" in inv and inv["quantity"] is not None:
            qty_val = self._opt_nonneg_float(inv["quantity"], "inv.quantity", 1_000_000_000.0)
            if qty_val is not None:
                item["quantity"] = round(qty_val, 8)
        if "buy_price_cents" in inv and inv["buy_price_cents"] is not None:
            item["buy_price_cents"] = validate_cents(
                inv["buy_price_cents"], allow_zero=True, allow_negative=False
            )
        if "current_price_cents" in inv and inv["current_price_cents"] is not None:
            item["current_price_cents"] = validate_cents(
                inv["current_price_cents"], allow_zero=True, allow_negative=False
            )
        if "credited" in inv and inv["credited"] is not None:
            item["credited"] = bool(inv["credited"])

        if asset_type is not None:
            item["asset_type"] = asset_type
        if ticker is not None:
            item["ticker"] = ticker

        if "units" in inv and inv["units"] is not None:
            u_val = self._opt_nonneg_float(inv["units"], "inv.units", 1_000_000_000.0)
            if u_val is not None:
                item["units"] = round(u_val, 8)
        if "avg_buy_price" in inv and inv["avg_buy_price"] is not None:
            abp = self._opt_nonneg_float(inv["avg_buy_price"], "inv.avg_buy_price", 1_000_000_000_000.0)
            if abp is not None:
                item["avg_buy_price"] = round(abp, 6)
        if "last_price" in inv and inv["last_price"] is not None:
            lp = self._opt_nonneg_float(inv["last_price"], "inv.last_price", 1_000_000_000_000.0)
            if lp is not None:
                item["last_price"] = round(lp, 6)
        if "change_pct" in inv and inv["change_pct"] is not None:
            cp_raw = inv["change_pct"]
            if isinstance(cp_raw, bool) or not isinstance(cp_raw, (int, float)):
                raise SecurityViolationError("INVALID_NUMBER", "Campo 'inv.change_pct' inválido.")
            cp_f = float(cp_raw)
            if not math.isfinite(cp_f) or not (-100000 <= cp_f <= 100000):
                raise SecurityViolationError("OUT_OF_RANGE", "Campo 'inv.change_pct' fuera de rango.")
            item["change_pct"] = round(cp_f, 4)
        if "sparkline" in inv and inv["sparkline"] is not None:
            raw_sp = inv["sparkline"]
            if not isinstance(raw_sp, list) or len(raw_sp) > 90:
                raise SecurityViolationError("INVALID_SPARKLINE", "Sparkline inválido (máx 90 puntos).")
            clean_sp: list[float] = []
            for pt in raw_sp:
                if isinstance(pt, bool) or not isinstance(pt, (int, float)) or not math.isfinite(float(pt)):
                    raise SecurityViolationError("INVALID_SPARKLINE", "Punto de sparkline inválido.")
                clean_sp.append(round(float(pt), 6))
            item["sparkline"] = clean_sp

        if "capital_cents" in inv and inv["capital_cents"] is not None:
            item["capital_cents"] = validate_cents(
                inv["capital_cents"], allow_zero=True, allow_negative=False
            )
        elif "quantity" in item and "buy_price_cents" in item:
            item["capital_cents"] = validate_cents(
                int(round(item["quantity"] * item["buy_price_cents"])),
                allow_zero=True,
                allow_negative=False,
            )
        elif "units" in item and "avg_buy_price" in item:
            item["capital_cents"] = validate_cents(
                min(99_999_999_99, int(round(item["units"] * item["avg_buy_price"] * 100))),
                allow_zero=True,
                allow_negative=False,
            )
        else:
            item["capital_cents"] = 0

        if "link_wallet_balance" in inv:
            item["link_wallet_balance"] = bool(inv["link_wallet_balance"])
        if "auto_tna" in inv:
            item["auto_tna"] = bool(inv["auto_tna"])
        if "tna_updated_at" in inv and inv["tna_updated_at"]:
            item["tna_updated_at"] = validate_short_text(inv["tna_updated_at"], "inv.tna_updated_at", max_len=32)

        return item

    def treasury_invest_save(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        tr = state["treasury"]
        tr.setdefault("account_view_mode", "cards")
        tr.setdefault("category_view_mode", "visual")
        invs = tr.setdefault("investments", [])
        raw_inv = payload.get("investment") if isinstance(payload.get("investment"), dict) else payload
        if not isinstance(raw_inv, dict):
            raise SecurityViolationError("INVALID_INVESTMENT", "Datos de inversión inválidos.")

        raw_id = raw_inv.get("id")
        existing_idx: int | None = None
        if isinstance(raw_id, str) and raw_id.strip():
            clean_id = validate_short_text(raw_id, "inv.id", max_len=64)
            existing_idx = next((idx for idx, it in enumerate(invs) if it.get("id") == clean_id), None)

        if existing_idx is not None:
            merged = {**invs[existing_idx], **raw_inv}
            item = self._normalize_investment_item(merged, require_id=True)
            invs[existing_idx] = item
        else:
            if len(invs) >= 100:
                raise SecurityViolationError("LIMIT_EXCEEDED", "Máximo de 100 inversiones alcanzado.")
            item = self._normalize_investment_item(raw_inv, require_id=False)
            invs.append(item)

        event_bus.emit("treasury.invest.saved", {"id": item["id"]})
        return item

    def treasury_invest_delete(self, state: dict[str, Any], payload: dict[str, Any]) -> str:
        tr = state["treasury"]
        invs = tr.setdefault("investments", [])
        inv_id = validate_short_text(payload.get("id"), "id", max_len=64)
        remaining = [it for it in invs if it.get("id") != inv_id]
        if len(remaining) == len(invs):
            raise SecurityViolationError("NOT_FOUND", "Inversión no encontrada.")
        tr["investments"] = remaining
        event_bus.emit("treasury.invest.deleted", {"id": inv_id})
        return inv_id

    def treasury_config(self, state: dict[str, Any], payload: dict[str, Any]) -> None:
        tr = state["treasury"]
        tr.setdefault("account_view_mode", "cards")
        tr.setdefault("category_view_mode", "visual")
        if "experience_level" in payload:
            lvl = payload["experience_level"]
            if lvl not in EXPERIENCE_LEVELS_ENUM:
                raise SecurityViolationError(
                    "INVALID_EXPERIENCE_LEVEL",
                    "El nivel de experiencia debe ser 'low', 'medium' o 'high'.",
                )
            tr["experience_level"] = lvl
        if "tc_source" in payload:
            src = payload["tc_source"]
            if src not in TC_SOURCES_ENUM:
                raise SecurityViolationError(
                    "INVALID_TC_SOURCE",
                    "La fuente de tipo de cambio debe ser 'blue', 'mep', 'oficial' o 'manual'.",
                )
            tr["tc_source"] = src
        if "account_view_mode" in payload:
            avm = payload["account_view_mode"]
            if avm not in ACCOUNT_VIEW_MODES_ENUM:
                raise SecurityViolationError(
                    "INVALID_ACCOUNT_VIEW_MODE",
                    "El modo de vista de cuentas debe ser 'cards' o 'pills'.",
                )
            tr["account_view_mode"] = avm
        if "category_view_mode" in payload:
            cvm = payload["category_view_mode"]
            if cvm not in CATEGORY_VIEW_MODES_ENUM:
                raise SecurityViolationError(
                    "INVALID_CATEGORY_VIEW_MODE",
                    "El modo de vista de categorías debe ser 'visual' o 'compact'.",
                )
            tr["category_view_mode"] = cvm
        if "layout_mode" in payload:
            lm = payload["layout_mode"]
            if lm not in FINANCE_LAYOUT_MODES_ENUM:
                raise SecurityViolationError(
                    "INVALID_LAYOUT_MODE",
                    "El modo de diseño financiero debe ser 'executive' o 'terminal'.",
                )
            tr["layout_mode"] = lm
        if "monthly_budget_cents" in payload:
            tr["monthly_budget_cents"] = validate_cents(
                payload["monthly_budget_cents"],
                allow_zero=True,
                allow_negative=False,
            )
        if "opening_balance_cents" in payload:
            tr["opening_balance_cents"] = validate_cents(
                payload["opening_balance_cents"],
                allow_zero=True,
                allow_negative=True,
            )
        if "sub_accounts" in payload:
            raw_acc = payload["sub_accounts"]
            if not isinstance(raw_acc, list) or len(raw_acc) > 30:
                raise SecurityViolationError("INVALID_ACCOUNTS", "Lista de cuentas inválida.")
            prev_accs = [copy.deepcopy(a) for a in self._ensure_sub_accounts(tr)]
            clean_accs = [
                {
                    "id": validate_short_text(a.get("id"), "acc.id", max_len=64),
                    "name": validate_short_text(a.get("name"), "acc.name", max_len=80),
                    "icon": validate_short_text(a.get("icon", "🏦"), "acc.icon", allow_empty=True, max_len=16),
                    "color": validate_short_text(a.get("color", "#60A5FA"), "acc.color", max_len=32),
                    "initial_cents": validate_cents(a.get("initial_cents", 0), allow_zero=True, allow_negative=True),
                    **(
                        self._normalize_credit_card_account_fields(a)
                        if ("is_credit_card" in a or "credit_limit_cents" in a)
                        else {}
                    ),
                    **(
                        {
                            "yield_enabled": bool(a.get("yield_enabled")),
                            **(
                                {
                                    "yield_tna": round(max(0.0, min(1000.0, float(a.get("yield_tna", 32.0) or 0.0))), 2),
                                    **({"yield_auto_tna": bool(a.get("yield_auto_tna"))} if "yield_auto_tna" in a else {}),
                                    **(
                                        {"yield_tna_updated_at": validate_short_text(a["yield_tna_updated_at"], "yield_tna_updated_at", max_len=32)}
                                        if a.get("yield_tna_updated_at")
                                        else {}
                                    ),
                                }
                                if a.get("yield_enabled")
                                else {}
                            ),
                        }
                        if ("yield_enabled" in a or "yield_tna" in a)
                        else {}
                    ),
                }
                for a in raw_acc
                if isinstance(a, dict)
            ]
            if not clean_accs:
                raise SecurityViolationError(
                    "LAST_ACCOUNT_PROTECTED",
                    "Debe conservar al menos una cuenta bancaria o billetera.",
                )
            new_acc_ids = {a["id"] for a in clean_accs}
            removed_accs = [a for a in prev_accs if a["id"] not in new_acc_ids]
            if removed_accs:
                self._reassign_deleted_accounts(tr, removed_accs, clean_accs[0]["id"], now_local_iso())
            tr["sub_accounts"] = clean_accs
        if "categories" in payload:
            raw_ucats = payload["categories"]
            if not isinstance(raw_ucats, list) or len(raw_ucats) > 50:
                raise SecurityViolationError("INVALID_CATEGORIES", "Lista de categorías inválida.")
            prev_cats = [copy.deepcopy(c) for c in self._ensure_categories(tr)]
            clean_ucats = []
            for c in raw_ucats:
                if not isinstance(c, dict):
                    continue
                ckind = c.get("kind", "both")
                if ckind not in {"income", "expense", "both"}:
                    ckind = "both"
                clean_ucats.append(
                    {
                        "id": validate_short_text(c.get("id"), "cat.id", max_len=64),
                        "name": validate_short_text(c.get("name"), "cat.name", max_len=60),
                        "icon": validate_short_text(c.get("icon", "🏷"), "cat.icon", allow_empty=True, max_len=16),
                        "color": validate_short_text(c.get("color", "#60A5FA"), "cat.color", max_len=32),
                        "kind": ckind,
                        **(
                            {"income_class": c["income_class"]}
                            if c.get("income_class") in set(INCOME_CLASSES_ENUM)
                            else {}
                        ),
                    }
                )
            stamp = now_local_iso()
            new_by_id = {c["id"]: c for c in clean_ucats}
            for old_c in prev_cats:
                if old_c["id"] not in new_by_id:
                    self._reassign_deleted_category(tr, old_c, "general", None, stamp)
                else:
                    new_name = new_by_id[old_c["id"]]["name"]
                    if old_c["name"] != new_name:
                        for tx in tr.get("transactions", []):
                            if tx.get("custom_category") == old_c["name"]:
                                tx["custom_category"] = new_name
                                self._touch(tx, stamp)
            tr["categories"] = clean_ucats
            self._sync_custom_categories(tr)
        if "custom_categories" in payload:
            raw_cats = payload["custom_categories"]
            if not isinstance(raw_cats, list) or len(raw_cats) > 50:
                raise SecurityViolationError("INVALID_CATEGORIES", "Lista de categorías inválida.")
            clean_cats = []
            for c in raw_cats:
                if not isinstance(c, dict):
                    continue
                ckind = c.get("kind", "both")
                if ckind not in {"income", "expense", "both"}:
                    ckind = "both"
                clean_cats.append(
                    {
                        "id": validate_short_text(c.get("id"), "cat.id", max_len=64),
                        "name": validate_short_text(c.get("name"), "cat.name", max_len=60),
                        "icon": validate_short_text(c.get("icon", "🏷"), "cat.icon", allow_empty=True, max_len=16),
                        "color": validate_short_text(c.get("color", "#60A5FA"), "cat.color", max_len=32),
                        "kind": ckind,
                    }
                )
            tr["custom_categories"] = clean_cats
            if "categories" not in payload and isinstance(tr.get("categories"), list):
                base_only = [c for c in tr["categories"] if c.get("id") in _BASE_CATEGORY_IDS]
                base_ids = {c["id"] for c in base_only}
                tr["categories"] = base_only + [copy.deepcopy(c) for c in clean_cats if c["id"] not in base_ids]
        if "category_budgets" in payload:
            raw_cb = payload["category_budgets"]
            if not isinstance(raw_cb, dict) or len(raw_cb) > 60:
                raise SecurityViolationError("INVALID_BUDGETS", "Presupuestos por categoría inválidos.")
            tr["category_budgets"] = {
                validate_short_text(k, "budget.cat", max_len=60): validate_cents(
                    v, allow_zero=True, allow_negative=False
                )
                for k, v in raw_cb.items()
            }
        if "quick_presets" in payload:
            raw_qp = payload["quick_presets"]
            if not isinstance(raw_qp, list) or len(raw_qp) > 24:
                raise SecurityViolationError("INVALID_PRESETS", "Botones rápidos inválidos.")
            tr["quick_presets"] = [
                {
                    "id": validate_short_text(p.get("id"), "qp.id", max_len=64),
                    "label": validate_short_text(p.get("label"), "qp.label", max_len=60),
                    "icon": validate_short_text(p.get("icon", "⚡"), "qp.icon", allow_empty=True, max_len=16),
                    "kind": p.get("kind") if p.get("kind") in {"income", "expense"} else "expense",
                    "amount_cents": validate_cents(p.get("amount_cents", 0), allow_zero=True, allow_negative=False),
                    "category": validate_short_text(p.get("category", "survival"), "qp.category", max_len=60),
                    "account_id": (
                        validate_short_text(p["account_id"], "qp.account_id", max_len=64)
                        if p.get("account_id")
                        else None
                    ),
                }
                for p in raw_qp
                if isinstance(p, dict)
            ]
        if "recurring_items" in payload:
            raw_rec = payload["recurring_items"]
            if not isinstance(raw_rec, list) or len(raw_rec) > 100:
                raise SecurityViolationError("INVALID_RECURRING", "Movimientos fijos inválidos.")
            clean_rec: list[dict[str, Any]] = []
            for r in raw_rec:
                if not isinstance(r, dict):
                    continue
                sched = r.get("schedule_type", "day_of_month")
                if sched not in {
                    "daily",
                    "weekly",
                    "biweekly",
                    "day_of_month",
                    "bimonthly",
                    "quarterly",
                    "yearly",
                    "nth_weekday",
                    "nth_business_day",
                    "last_day",
                    "last_business_day",
                }:
                    raise SecurityViolationError("INVALID_RECURRING_SCHEDULE", "Regla de recurrencia inválida.")
                try:
                    raw_biz_ord = int(r.get("business_day_ordinal", 1) or 1)
                except (TypeError, ValueError):
                    raw_biz_ord = 1
                biz_ord = max(1, min(22, raw_biz_ord))
                rec_inc_cls = r.get("income_class") if r.get("income_class") in set(INCOME_CLASSES_ENUM) else None
                try:
                    raw_wd = int(r.get("weekday", 0))
                except (TypeError, ValueError) as exc:
                    raise SecurityViolationError("INVALID_RECURRING_WEEKDAY", "Día de semana inválido.") from exc
                if not (0 <= raw_wd <= 6):
                    raise SecurityViolationError("INVALID_RECURRING_WEEKDAY", "weekday debe estar entre 0 (Lunes) y 6 (Domingo).")
                try:
                    raw_ord = int(r.get("week_ordinal", 1))
                except (TypeError, ValueError) as exc:
                    raise SecurityViolationError("INVALID_RECURRING_ORDINAL", "Ordinal semanal inválido.") from exc
                if raw_ord not in {1, 2, 3, 4, -1}:
                    raise SecurityViolationError("INVALID_RECURRING_ORDINAL", "week_ordinal debe ser 1, 2, 3, 4 o -1.")
                wk_adj = r.get("weekend_adjust", "none")
                if wk_adj not in {"none", "prev_business", "next_business"}:
                    raise SecurityViolationError("INVALID_RECURRING_WEEKEND", "Ajuste de fin de semana inválido.")
                auto_apply = bool(r.get("auto_apply", False))
                raw_start = r.get("start_date")
                if raw_start:
                    _parse_iso_date(raw_start, "rec.start_date")
                    start_date = str(raw_start)
                else:
                    start_date = None
                raw_last_d = r.get("last_applied_date")
                if raw_last_d:
                    _parse_iso_date(raw_last_d, "rec.last_applied_date")
                    last_applied_date = str(raw_last_d)
                else:
                    last_applied_date = None
                raw_skips = r.get("skipped_dates")
                clean_skips: list[str] = []
                if isinstance(raw_skips, list):
                    seen_skips: set[str] = set()
                    for sd in raw_skips[-60:]:
                        if isinstance(sd, str) and sd.strip():
                            _parse_iso_date(sd.strip(), "rec.skipped_dates")
                            s_val = sd.strip()
                            if s_val not in seen_skips:
                                seen_skips.add(s_val)
                                clean_skips.append(s_val)
                raw_rec_ov = r.get("month_overrides")
                clean_rec_ov = {}
                if isinstance(raw_rec_ov, dict):
                    for ov_k, ov_v in raw_rec_ov.items():
                        ks, vs = str(ov_k or "").strip()[:7], str(ov_v or "").strip()[:10]
                        if re.match(r"^\d{4}-\d{2}$", ks) and re.match(r"^\d{4}-\d{2}-\d{2}$", vs):
                            clean_rec_ov[ks] = vs
                rec_conf_st = str(r.get("confirmation_status") or "").strip().lower()
                rec_fx = {k: v for k, v in _normalize_fx_payment_fields(r).items() if v is not None}
                clean_rec.append(
                    {
                        "id": validate_short_text(r.get("id"), "rec.id", max_len=64),
                        "title": validate_short_text(r.get("title"), "rec.title", max_len=120),
                        "kind": r.get("kind") if r.get("kind") in {"income", "expense"} else "expense",
                        "amount_cents": validate_cents(r.get("amount_cents", 100), allow_zero=False, allow_negative=False),
                        "category": validate_short_text(r.get("category", "survival"), "rec.category", max_len=60),
                        "account_id": (
                            validate_short_text(r["account_id"], "rec.account_id", max_len=64)
                            if r.get("account_id")
                            else None
                        ),
                        "day_of_month": max(1, min(31, int(r.get("day_of_month", 1)))),
                        "schedule_type": sched,
                        "business_day_ordinal": biz_ord,
                        **({"income_class": rec_inc_cls} if rec_inc_cls else {}),
                        **(
                            {
                                "gross_amount_cents": validate_cents(
                                    r.get("gross_amount_cents"), allow_zero=True, allow_negative=False
                                )
                            }
                            if r.get("gross_amount_cents") not in (None, "")
                            else {}
                        ),
                        "weekday": raw_wd,
                        "week_ordinal": raw_ord,
                        "weekend_adjust": wk_adj,
                        "last_applied_month": (
                            validate_short_text(r["last_applied_month"], "rec.last_applied", max_len=16)
                            if r.get("last_applied_month")
                            else None
                        ),
                        "auto_apply": auto_apply,
                        "start_date": start_date,
                        "last_applied_date": last_applied_date,
                        **({"skipped_dates": clean_skips} if clean_skips else {}),
                        **({"month_overrides": clean_rec_ov} if clean_rec_ov else {}),
                        **({"confirmation_status": rec_conf_st} if rec_conf_st in {"pending", "confirmed", "skipped"} else {}),
                        **(
                            {"linked_platform": str(r.get("linked_platform")).strip()[:80]}
                            if str(r.get("linked_platform") or "").strip()
                            else {}
                        ),
                        **(
                            {"platform_id": str(r.get("platform_id")).strip()[:64]}
                            if str(r.get("platform_id") or "").strip()
                            else {}
                        ),
                        **rec_fx,
                    }
                )
            tr["recurring_items"] = clean_rec
            for rec_it in clean_rec:
                if rec_it.get("linked_platform") or rec_it.get("platform_id"):
                    plat_obj = self._ensure_shared_platform(
                        state,
                        rec_it.get("linked_platform") or rec_it.get("title") or "",
                        platform_id=rec_it.get("platform_id"),
                    )
                    if plat_obj:
                        rec_it["platform_id"] = plat_obj["id"]
                        rec_it["linked_platform"] = plat_obj["name"]
        if "investments" in payload:
            raw_inv = payload["investments"]
            if not isinstance(raw_inv, list) or len(raw_inv) > 100:
                raise SecurityViolationError("INVALID_INVESTMENTS", "Lista de inversiones inválida.")
            tr["investments"] = [
                self._normalize_investment_item(inv, require_id=True)
                for inv in raw_inv
                if isinstance(inv, dict)
            ]

        if "usd_rate" in payload and payload["usd_rate"] is not None:
            raw_usd = payload["usd_rate"]
            if isinstance(raw_usd, bool) or not isinstance(raw_usd, (int, float)):
                raise SecurityViolationError("INVALID_RATE", "El tipo de cambio USD debe ser un número mayor que cero.")
            usd_f = float(raw_usd)
            if not math.isfinite(usd_f) or not (0 < usd_f <= 1_000_000):
                raise SecurityViolationError("INVALID_RATE", "El tipo de cambio USD debe ser mayor que cero.")
            tr["usd_rate"] = round(usd_f, 4)

        if "bimonetary_enabled" in payload:
            if not isinstance(payload["bimonetary_enabled"], bool):
                raise SecurityViolationError("INVALID_BOOL", "bimonetary_enabled debe ser booleano.")
            tr["bimonetary_enabled"] = payload["bimonetary_enabled"]

        if "savings_goals" in payload:
            raw_goals = payload["savings_goals"]
            if not isinstance(raw_goals, list) or len(raw_goals) > 50:
                raise SecurityViolationError("INVALID_SAVINGS_GOALS", "Lista de metas de ahorro inválida.")
            tr["savings_goals"] = [
                {
                    "id": validate_short_text(g.get("id"), "goal.id", max_len=64),
                    "title": validate_short_text(g.get("title"), "goal.title", max_len=120),
                    "target_cents": validate_cents(g.get("target_cents", 0), allow_zero=True, allow_negative=False),
                    "saved_cents": validate_cents(g.get("saved_cents", 0), allow_zero=True, allow_negative=False),
                    "account_id": (
                        validate_short_text(g["account_id"], "goal.account_id", max_len=64)
                        if g.get("account_id")
                        else None
                    ),
                }
                for g in raw_goals
                if isinstance(g, dict)
            ]

        if "installments" in payload:
            raw_inst = payload["installments"]
            if not isinstance(raw_inst, list) or len(raw_inst) > 100:
                raise SecurityViolationError("INVALID_INSTALLMENTS", "Lista de cuotas inválida.")
            curr_ym = datetime.now().astimezone().strftime("%Y-%m")
            clean_inst = []
            for inst in raw_inst:
                if not isinstance(inst, dict):
                    continue
                total_c = max(1, min(360, int(inst.get("total_cuotas", 1))))
                paid_c = max(0, min(total_c, int(inst.get("paid_cuotas", 0))))
                raw_ym = inst.get("start_ym")
                if raw_ym:
                    ym_str = validate_short_text(raw_ym, "inst.start_ym", max_len=16)
                    try:
                        datetime.strptime(ym_str, "%Y-%m")
                    except ValueError as exc:
                        raise SecurityViolationError("INVALID_DATE", "start_ym debe tener formato YYYY-MM.") from exc
                else:
                    ym_str = curr_ym

                raw_if = inst.get("interest_free", True)
                if not isinstance(raw_if, bool):
                    raise SecurityViolationError("INVALID_BOOL", "interest_free debe ser booleano.")
                interest_free = raw_if

                raw_rate = inst.get("interest_rate_pct", 0.0)
                if (
                    isinstance(raw_rate, bool)
                    or not isinstance(raw_rate, (int, float))
                    or not math.isfinite(float(raw_rate))
                    or not (0.0 <= float(raw_rate) <= 1000.0)
                ):
                    raise SecurityViolationError(
                        "INVALID_INTEREST_RATE",
                        "La tasa de interés debe ser un número entre 0 y 1000.",
                    )
                rate_pct = 0.0 if interest_free else round(float(raw_rate), 4)

                has_cuota = "cuota_cents" in inst and inst["cuota_cents"] is not None
                cuota_cents = (
                    validate_cents(inst["cuota_cents"], allow_zero=True, allow_negative=False)
                    if has_cuota
                    else None
                )
                base_price_cents = (
                    validate_cents(inst["base_price_cents"], allow_zero=True, allow_negative=False)
                    if inst.get("base_price_cents") is not None
                    else None
                )
                total_financed_cents = (
                    validate_cents(inst["total_financed_cents"], allow_zero=True, allow_negative=False)
                    if inst.get("total_financed_cents") is not None
                    else None
                )

                if total_financed_cents is None:
                    if cuota_cents is not None and cuota_cents > 0:
                        total_financed_cents = min(MAX_MONEY_CENTS, cuota_cents * total_c)
                    elif base_price_cents is not None:
                        total_financed_cents = min(
                            MAX_MONEY_CENTS,
                            round(base_price_cents * (1.0 + rate_pct / 100.0)),
                        )
                    else:
                        total_financed_cents = 0

                if cuota_cents is None:
                    cuota_cents = round(total_financed_cents / total_c) if total_financed_cents > 0 else 0

                if base_price_cents is None:
                    if not interest_free and rate_pct > 0 and total_financed_cents > 0:
                        base_price_cents = round(total_financed_cents / (1.0 + rate_pct / 100.0))
                    else:
                        base_price_cents = total_financed_cents

                raw_cat = inst.get("category")
                inst_cat = (
                    validate_short_text(raw_cat, "inst.category", allow_empty=True, max_len=60) or "general"
                    if raw_cat is not None
                    else "general"
                )

                raw_dom = inst.get("day_of_month", 10)
                if raw_dom is None:
                    dom = 10
                elif isinstance(raw_dom, bool) or not isinstance(raw_dom, int):
                    raise SecurityViolationError(
                        "INVALID_DAY",
                        "day_of_month debe ser un entero entre 1 y 31.",
                    )
                else:
                    dom = max(1, min(31, int(raw_dom)))

                clean_inst.append(
                    {
                        "id": validate_short_text(inst.get("id"), "inst.id", max_len=64),
                        "title": validate_short_text(inst.get("title"), "inst.title", max_len=120),
                        "total_cuotas": total_c,
                        "paid_cuotas": paid_c,
                        "cuota_cents": cuota_cents,
                        "account_id": (
                            validate_short_text(inst["account_id"], "inst.account_id", max_len=64)
                            if inst.get("account_id")
                            else None
                        ),
                        "start_ym": ym_str,
                        "interest_free": interest_free,
                        "interest_rate_pct": rate_pct,
                        "base_price_cents": base_price_cents,
                        "total_financed_cents": total_financed_cents,
                        "category": inst_cat,
                        "day_of_month": dom,
                    }
                )
            tr["installments"] = clean_inst

        if "contacts" in payload:
            raw_contacts = payload["contacts"]
            if not isinstance(raw_contacts, list) or len(raw_contacts) > 100:
                raise SecurityViolationError("INVALID_CONTACTS", "Lista de contactos inválida.")
            existing_by_id = {
                c["id"]: c for c in tr.get("contacts", []) if isinstance(c, dict) and c.get("id")
            }
            tr["contacts"] = [
                self._normalize_contact_item(
                    c,
                    existing=existing_by_id.get(str(c.get("id") or "").strip()),
                )
                for c in raw_contacts
                if isinstance(c, dict)
            ]

        if "loans" in payload:
            raw_loans = payload["loans"]
            if not isinstance(raw_loans, list) or len(raw_loans) > 60:
                raise SecurityViolationError("INVALID_LOANS", "Lista de préstamos inválida.")
            clean_loans = []
            for loan in raw_loans:
                if not isinstance(loan, dict):
                    continue
                amort = loan.get("amortization_system")
                if amort not in set(LOAN_AMORTIZATION_ENUM):
                    amort = "frances"
                is_flex = bool(loan.get("flexible_no_installments", False)) or amort == "flexible"
                raw_tot = loan.get("total_installments", 0 if is_flex else 1)
                total_inst = 0 if is_flex else max(1, min(600, int(raw_tot or 1)))
                rem_inst = 0 if is_flex else max(0, min(600, int(loan.get("remaining_installments", total_inst) or 0)))
                last_paid_ym = validate_short_text(loan.get("last_paid_ym") or "", "loan.last_paid_ym", allow_empty=True, max_len=16) or None
                try:
                    apr = round(float(loan.get("annual_rate_pct", 0.0) or 0.0), 4)
                except (TypeError, ValueError) as exc:
                    raise SecurityViolationError("INVALID_RATE", "La tasa anual debe ser numérica.") from exc
                if not math.isfinite(apr) or not (0.0 <= apr <= 10000.0):
                    raise SecurityViolationError("INVALID_RATE", "La tasa anual debe estar entre 0 y 10000.")
                end_dt = validate_short_text(loan.get("estimated_end_date") or "", "loan.end", allow_empty=True, max_len=32) or None
                raw_vmv = loan.get("vehicle_mobile_value_cents")
                vmv_cents = (
                    validate_cents(raw_vmv, allow_zero=True, allow_negative=False)
                    if raw_vmv is not None and raw_vmv != ""
                    else None
                )
                adv_pure = max(0, min(600, int(loan.get("advanced_pure_installments", 0) or 0)))
                raw_uva_init = loan.get("uva_initial_value_cents")
                uva_init_c = (
                    validate_cents(raw_uva_init, allow_zero=True, allow_negative=False)
                    if raw_uva_init is not None and raw_uva_init != ""
                    else None
                )
                raw_uva_cur = loan.get("uva_current_value_cents")
                uva_cur_c = (
                    validate_cents(raw_uva_cur, allow_zero=True, allow_negative=False)
                    if raw_uva_cur is not None and raw_uva_cur != ""
                    else None
                )
                def _opt_pos_float(val: Any, max_v: float) -> float | None:
                    if val is None or val == "":
                        return None
                    try:
                        n = round(float(val), 4)
                    except (TypeError, ValueError):
                        return None
                    if not math.isfinite(n) or n < 0 or n > max_v:
                        return None
                    return n
                principal_uvas = _opt_pos_float(loan.get("principal_uvas"), 100_000_000.0)
                installment_uvas = _opt_pos_float(loan.get("installment_uvas"), 10_000_000.0)
                tna_pct = _opt_pos_float(loan.get("tna_pct"), 1000.0)
                raw_bd = loan.get("breakdown")
                clean_bd: dict[str, Any] | None = None
                if isinstance(raw_bd, dict):
                    clean_bd = {}
                    for bkey in (
                        "pure_installment_cents",
                        "insurance_cents",
                        "admin_fees_cents",
                        "delivery_fees_cents",
                        "subscription_right_cents",
                        "iva_cents",
                        "ley_25413_cents",
                        "stamps_cents",
                    ):
                        if bkey in raw_bd and raw_bd[bkey] is not None:
                            clean_bd[bkey] = validate_cents(raw_bd[bkey], allow_zero=True, allow_negative=False)
                    raw_ci = raw_bd.get("custom_items")
                    if isinstance(raw_ci, list):
                        clean_ci = []
                        for ci in raw_ci[:20]:
                            if not isinstance(ci, dict) or not str(ci.get("label") or "").strip():
                                continue
                            clean_ci.append(
                                {
                                    "label": validate_short_text(ci.get("label"), "loan.breakdown.label", max_len=80),
                                    "amount_cents": validate_cents(
                                        ci.get("amount_cents", 0), allow_zero=True, allow_negative=False
                                    ),
                                }
                            )
                        clean_bd["custom_items"] = clean_ci
                clean_loans.append(
                    {
                        "id": validate_short_text(loan.get("id") or new_uuid(), "loan.id", max_len=64),
                        "entity": validate_short_text(loan.get("entity"), "loan.entity", max_len=120),
                        "principal_cents": validate_cents(loan.get("principal_cents", 0), allow_zero=True, allow_negative=False),
                        "annual_rate_pct": apr,
                        "monthly_payment_cents": validate_cents(loan.get("monthly_payment_cents", 0), allow_zero=True, allow_negative=False),
                        "remaining_balance_cents": validate_cents(loan.get("remaining_balance_cents", 0), allow_zero=True, allow_negative=False),
                        "total_installments": total_inst,
                        "remaining_installments": rem_inst,
                        **({"flexible_no_installments": True} if is_flex else {}),
                        **({"last_paid_ym": last_paid_ym} if last_paid_ym else {}),
                        "estimated_end_date": end_dt,
                        "account_id": (
                            validate_short_text(loan["account_id"], "loan.account_id", max_len=64)
                            if loan.get("account_id")
                            else None
                        ),
                        "notes": validate_short_text(loan.get("notes") or "", "loan.notes", allow_empty=True, max_len=300),
                        "amortization_system": amort,
                        **({"vehicle_mobile_value_cents": vmv_cents} if vmv_cents is not None else {}),
                        **({"advanced_pure_installments": adv_pure} if adv_pure > 0 else {}),
                        **({"uva_initial_value_cents": uva_init_c} if uva_init_c is not None else {}),
                        **({"uva_current_value_cents": uva_cur_c} if uva_cur_c is not None else {}),
                        **({"principal_uvas": principal_uvas} if principal_uvas is not None else {}),
                        **({"installment_uvas": installment_uvas} if installment_uvas is not None else {}),
                        **({"tna_pct": tna_pct} if tna_pct is not None else {}),
                        **({"breakdown": clean_bd} if clean_bd else {}),
                    }
                )
            tr["loans"] = clean_loans

        if "income_rules" in payload and isinstance(payload["income_rules"], dict):
            raw_ir = payload["income_rules"]
            clean_ir = copy.deepcopy(DEFAULT_INCOME_RULES)
            for cls_key in INCOME_CLASSES_ENUM:
                src_cls = raw_ir.get(cls_key)
                if isinstance(src_cls, dict):
                    for flag in ("labor_salary", "base_budget", "fixed_coverage", "tithe"):
                        if isinstance(src_cls.get(flag), bool):
                            clean_ir[cls_key][flag] = src_cls[flag]
                    if src_cls.get("tithe_basis") in ("net", "gross"):
                        clean_ir[cls_key]["tithe_basis"] = src_cls["tithe_basis"]
            raw_ov = raw_ir.get("category_overrides")
            if isinstance(raw_ov, dict):
                clean_ov: dict[str, dict[str, bool]] = {}
                for cat_k, ov_v in list(raw_ov.items())[:60]:
                    if not isinstance(ov_v, dict):
                        continue
                    ck = validate_short_text(cat_k, "income_rules.cat", max_len=64)
                    entry: dict[str, bool] = {}
                    for flag in ("labor_salary", "base_budget", "fixed_coverage", "tithe"):
                        if isinstance(ov_v.get(flag), bool):
                            entry[flag] = ov_v[flag]
                    if entry:
                        clean_ov[ck] = entry
                clean_ir["category_overrides"] = clean_ov
            tr["income_rules"] = clean_ir

        if "payslip_template" in payload:
            raw_pt = payload["payslip_template"]
            if raw_pt is None:
                tr["payslip_template"] = None
            elif isinstance(raw_pt, dict):
                tr["payslip_template"] = copy.deepcopy(raw_pt)

        if "payslip_history" in payload and isinstance(payload["payslip_history"], dict):
            clean_ph: dict[str, dict[str, Any]] = {}
            for ym_k, entry in list(payload["payslip_history"].items())[-120:]:
                if not isinstance(entry, dict) or not re.fullmatch(r"\d{4}-\d{2}", str(ym_k or "")):
                    continue
                clean_ph[str(ym_k)] = {
                    "ym": str(ym_k),
                    "date": validate_short_text(entry.get("date") or f"{ym_k}-01", "ph.date", max_len=16),
                    "gross_cents": validate_cents(entry.get("gross_cents", 0), allow_zero=True, allow_negative=False),
                    "non_rem_cents": validate_cents(entry.get("non_rem_cents", 0), allow_zero=True, allow_negative=False),
                    "deductions_cents": validate_cents(entry.get("deductions_cents", 0), allow_zero=True, allow_negative=False),
                    "net_cents": validate_cents(entry.get("net_cents", 0), allow_zero=True, allow_negative=False),
                    "account_id": (
                        validate_short_text(entry["account_id"], "ph.account_id", max_len=64)
                        if entry.get("account_id")
                        else None
                    ),
                    "notes": validate_short_text(entry.get("notes") or "", "ph.notes", allow_empty=True, max_len=240),
                }
            tr["payslip_history"] = clean_ph

        if "daily_cashflow_logs" in payload:
            raw_dcl = payload["daily_cashflow_logs"]
            if not isinstance(raw_dcl, list) or len(raw_dcl) > 1500:
                raise SecurityViolationError("INVALID_CASHFLOW_LOGS", "Lista de caja diaria inválida.")
            clean_dcl = []
            for row in raw_dcl:
                if not isinstance(row, dict):
                    continue
                _parse_iso_date(row.get("date"), "cashflow.date")
                gross_c = validate_cents(row.get("gross_cents", 0), allow_zero=True, allow_negative=False)
                costs_c = validate_cents(row.get("costs_cents", 0), allow_zero=True, allow_negative=False)
                net_c = validate_cents(row.get("net_cents", gross_c - costs_c), allow_zero=True, allow_negative=True)
                pmode = row.get("posting_mode", "net_only")
                if pmode not in {"net_only", "gross_and_cost", "log_only"}:
                    pmode = "net_only"
                raw_tids = row.get("tx_ids")
                clean_tids = (
                    [validate_short_text(x, "cashflow.tx_id", max_len=64) for x in raw_tids[:4] if x]
                    if isinstance(raw_tids, list)
                    else []
                )
                clean_dcl.append(
                    {
                        "id": validate_short_text(row.get("id") or f"dcl-{new_uuid()[:8]}", "cashflow.id", max_len=64),
                        "date": str(row["date"]),
                        "activity": validate_short_text(row.get("activity") or "Actividad Variable", "cashflow.activity", max_len=80),
                        "gross_cents": gross_c,
                        "costs_cents": costs_c,
                        "net_cents": net_c,
                        "cost_breakdown": validate_short_text(row.get("cost_breakdown") or "", "cashflow.cost_breakdown", allow_empty=True, max_len=240),
                        "account_id": (
                            validate_short_text(row["account_id"], "cashflow.account_id", max_len=64)
                            if row.get("account_id")
                            else None
                        ),
                        "posting_mode": pmode,
                        "notes": validate_short_text(row.get("notes") or "", "cashflow.notes", allow_empty=True, max_len=240),
                        **({"tx_ids": clean_tids} if clean_tids else {}),
                    }
                )
            tr["daily_cashflow_logs"] = clean_dcl

        if "annual_provisions" in payload:
            raw_ap = payload["annual_provisions"]
            if not isinstance(raw_ap, list) or len(raw_ap) > 60:
                raise SecurityViolationError("INVALID_PROVISIONS", "Lista de provisiones anuales inválida.")
            clean_ap = []
            for p in raw_ap:
                if not isinstance(p, dict):
                    continue
                due_m = max(1, min(12, int(p.get("due_month", 12) or 12)))
                clean_ap.append(
                    {
                        "id": validate_short_text(p.get("id") or f"prov-{new_uuid()[:8]}", "prov.id", max_len=64),
                        "title": validate_short_text(p.get("title"), "prov.title", max_len=120),
                        "annual_cents": validate_cents(p.get("annual_cents", 0), allow_zero=True, allow_negative=False),
                        "saved_cents": validate_cents(p.get("saved_cents", 0), allow_zero=True, allow_negative=False),
                        "due_month": due_m,
                        "category": validate_short_text(p.get("category") or "anual", "prov.category", allow_empty=True, max_len=60),
                        "notes": validate_short_text(p.get("notes") or "", "prov.notes", allow_empty=True, max_len=240),
                    }
                )
            tr["annual_provisions"] = clean_ap

        if "sac_planning" in payload:
            raw_sac = payload["sac_planning"]
            if raw_sac is None:
                tr["sac_planning"] = None
            elif isinstance(raw_sac, dict):
                tr["sac_planning"] = copy.deepcopy(raw_sac)

        if "custom_holidays" in payload:
            raw_ch = payload["custom_holidays"]
            if not isinstance(raw_ch, list) or len(raw_ch) > 100:
                raise SecurityViolationError("INVALID_HOLIDAYS", "Lista de feriados inválida.")
            clean_ch = []
            seen_ch: set[str] = set()
            for hd in raw_ch:
                if isinstance(hd, str) and hd.strip():
                    _parse_iso_date(hd.strip(), "custom_holidays")
                    if hd.strip() not in seen_ch:
                        seen_ch.add(hd.strip())
                        clean_ch.append(hd.strip())
            tr["custom_holidays"] = sorted(clean_ch)

        if "working_hours_config" in payload and isinstance(payload["working_hours_config"], dict):
            raw_wh = payload["working_hours_config"]
            h_day = float(raw_wh.get("hours_per_day", 8.0) or 8.0)
            d_wk = float(raw_wh.get("days_per_week", 5.0) or 5.0)
            m_ov = float(raw_wh.get("monthly_hours_override", 0.0) or 0.0)
            tr["working_hours_config"] = {
                "hours_per_day": round(max(1.0, min(24.0, h_day)), 2),
                "days_per_week": round(max(1.0, min(7.0, d_wk)), 2),
                "monthly_hours_override": round(max(0.0, min(744.0, m_ov)), 2),
            }

        if "dashboard_blocks_visibility" in payload and isinstance(payload["dashboard_blocks_visibility"], dict):
            raw_vis = payload["dashboard_blocks_visibility"]
            cur_vis = tr.get("dashboard_blocks_visibility") if isinstance(tr.get("dashboard_blocks_visibility"), dict) else {}
            clean_vis = {
                "show_month_formula": bool(cur_vis.get("show_month_formula", True)),
                "show_quick_sheet": bool(cur_vis.get("show_quick_sheet", False)),
                "show_exchange_strip": bool(cur_vis.get("show_exchange_strip", True)),
                "show_goals_summary": bool(cur_vis.get("show_goals_summary", True)),
            }
            for vk in ("show_month_formula", "show_quick_sheet", "show_exchange_strip", "show_goals_summary"):
                if vk in raw_vis:
                    clean_vis[vk] = bool(raw_vis[vk])
            tr["dashboard_blocks_visibility"] = clean_vis

        if "dollar_history_snapshots" in payload and isinstance(payload["dollar_history_snapshots"], list):
            clean_snaps: list[dict[str, Any]] = []
            seen_ym: set[str] = set()
            for item in payload["dollar_history_snapshots"][-60:]:
                if not isinstance(item, dict):
                    continue
                ym_s = str(item.get("ym") or "").strip()[:7]
                if not re.fullmatch(r"\d{4}-\d{2}", ym_s) or ym_s in seen_ym:
                    continue
                seen_ym.add(ym_s)
                snap: dict[str, Any] = {"ym": ym_s}
                for dk in ("blue", "mep", "oficial", "tarjeta"):
                    rv = item.get(dk)
                    if isinstance(rv, (int, float)) and not isinstance(rv, bool) and rv >= 0:
                        snap[dk] = round(float(rv), 2)
                    else:
                        snap[dk] = None
                clean_snaps.append(snap)
            clean_snaps.sort(key=lambda x: x["ym"])
            tr["dollar_history_snapshots"] = clean_snaps

        if "daily_cap_config" in payload and isinstance(payload["daily_cap_config"], dict):
            raw_dc = payload["daily_cap_config"]
            raw_cm = str(raw_dc.get("cycle_mode") or raw_dc.get("cycle") or "end_of_month").strip().lower()
            cm_alias = {
                "month_end": "end_of_month",
                "end_of_month": "end_of_month",
                "weekly": "weekly",
                "biweekly": "biweekly",
                "payday": "custom_day",
                "custom_day": "custom_day",
            }
            cm = cm_alias.get(raw_cm, "end_of_month")
            cpd = int(raw_dc.get("custom_pay_day", raw_dc.get("custom_payday", 1)) or 1)
            tr["daily_cap_config"] = {
                "cycle_mode": cm,
                "custom_pay_day": max(1, min(31, cpd)),
            }

        if "last_used_account_id" in payload:
            raw_acc = payload.get("last_used_account_id")
            tr["last_used_account_id"] = validate_short_text(raw_acc, "last_used_account_id", max_len=64) if raw_acc else None

    def treasury_shared_debt_add(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        """Registra un ítem en 'Me deben / Debo' o una 'Vaquita / Dividir cuenta'.
        Regla contable estricta:
        - Prestar dinero o pagar la parte de otros descuenta saldo real de la billetera como movimiento
          reembolsable (is_reimbursement=True, NO computa como gasto de consumo ni presupuesto).
        - En modo Vaquita, solo la parte propia se registra como gasto de consumo real.
        """
        tr = state["treasury"]
        debts = tr.setdefault("shared_debts", [])
        txs = tr.setdefault("transactions", [])
        stamp = now_local_iso()
        date_str = str(payload.get("date") or datetime.now().astimezone().strftime("%Y-%m-%d")).strip()[:10]
        _parse_iso_date(date_str, "shared_debt.date")
        acc_id = (
            validate_short_text(payload["account_id"], "shared_debt.account_id", max_len=64)
            if payload.get("account_id")
            else None
        )
        if acc_id:
            tr["last_used_account_id"] = acc_id

        # Modalidad Vaquita / Dividir cuenta (soporta 'paid_by_me' -> me deben, y 'paid_by_other' -> debo)
        if payload.get("split_mode"):
            concept = validate_short_text(payload.get("concept") or "Vaquita / Cuenta compartida", "shared_debt.concept", max_len=160)
            my_share = validate_cents(
                payload.get("own_share_cents", payload.get("my_share_cents", 0)),
                allow_zero=True,
                allow_negative=False,
            )
            cat_raw = str(payload.get("category") or "leisure").strip()
            custom_cat = validate_short_text(payload["custom_category"], "shared_debt.custom_category", max_len=64) if payload.get("custom_category") else None
            valid_cat = cat_raw if cat_raw in set(TX_CATEGORIES_ENUM) else "general"
            split_gid = f"spl-{new_uuid()[:8]}"

            # Modalidad: Pagó otra persona -> registro mi parte en "Debo" (sin descontar billetera todavía)
            biz_cid = (
                validate_short_text(payload["business_contact_id"], "shared_debt.business_contact_id", max_len=64)
                if payload.get("business_contact_id")
                else None
            )
            biz_name = (
                validate_short_text(payload["business_name"], "shared_debt.business_name", allow_empty=True, max_len=100) or None
                if payload.get("business_name")
                else None
            )
            if payload.get("paid_by_other"):
                payer_name = validate_short_text(payload.get("payer_name") or payload.get("person") or "", "shared_debt.payer", max_len=80)
                payer_cid = (
                    validate_short_text(payload["payer_contact_id"], "shared_debt.payer_contact_id", max_len=64)
                    if payload.get("payer_contact_id")
                    else (
                        validate_short_text(payload["contact_id"], "shared_debt.contact_id", max_len=64)
                        if payload.get("contact_id")
                        else None
                    )
                )
                if my_share <= 0:
                    raise SecurityViolationError("INVALID_SPLIT_SHARE", "Indicá tu parte a pagar (mayor a 0).")
                item = {
                    "id": f"shd-{new_uuid()[:8]}",
                    "direction": "i_owe",
                    "person": payer_name,
                    "contact_id": payer_cid,
                    "business_contact_id": biz_cid,
                    "business_name": biz_name,
                    "concept": concept,
                    "amount_cents": my_share,
                    "account_id": acc_id,
                    "category": valid_cat,
                    "date": date_str,
                    "status": "pending",
                    "created_tx_id": None,
                    "settled_tx_id": None,
                    "split_group_id": split_gid,
                    "created_at": stamp,
                }
                debts.append(item)
                return {"split_group_id": split_gid, "own_tx_id": None, "items": [item]}

            raw_parts = payload.get("participants")
            if not isinstance(raw_parts, list) or not raw_parts:
                raise SecurityViolationError("INVALID_SPLIT", "Agregá al menos un participante para dividir la cuenta.")
            own_tx_id: str | None = None
            biz_suffix = f" · {biz_name}" if biz_name and biz_name.lower() not in concept.lower() else ""
            if my_share > 0:
                own_tx_id = new_uuid()
                own_tx: dict[str, Any] = {
                    "id": own_tx_id,
                    "kind": "expense",
                    "amount_cents": my_share,
                    "category": valid_cat,
                    "concept": f"{concept}{biz_suffix} (Mi parte)"[:120],
                    "date": date_str,
                    **make_sync_fields(state["origin_device_id"], stamp),
                }
                if acc_id:
                    own_tx["account_id"] = acc_id
                if custom_cat:
                    own_tx["custom_category"] = custom_cat
                txs.append(own_tx)

            created_items: list[dict[str, Any]] = []
            for part in raw_parts[:20]:
                if not isinstance(part, dict):
                    continue
                p_name = validate_short_text(part.get("person") or "Amigo", "split.person", max_len=80)
                p_cid = (
                    validate_short_text(part["contact_id"], "split.contact_id", max_len=64)
                    if part.get("contact_id")
                    else None
                )
                p_amt = validate_cents(part.get("amount_cents"), allow_zero=False, allow_negative=False)
                reimb_tx_id = new_uuid()
                reimb_tx: dict[str, Any] = {
                    "id": reimb_tx_id,
                    "kind": "expense",
                    "amount_cents": p_amt,
                    "category": "general",
                    "concept": f"Adelanto vaquita: {p_name} ({concept})"[:120],
                    "date": date_str,
                    "is_reimbursement": True,
                    **make_sync_fields(state["origin_device_id"], stamp),
                }
                if acc_id:
                    reimb_tx["account_id"] = acc_id
                txs.append(reimb_tx)

                item = {
                    "id": f"shd-{new_uuid()[:8]}",
                    "direction": "owed_to_me",
                    "person": p_name,
                    "contact_id": p_cid,
                    "business_contact_id": biz_cid,
                    "business_name": biz_name,
                    "concept": concept,
                    "amount_cents": p_amt,
                    "account_id": acc_id,
                    "date": date_str,
                    "status": "pending",
                    "created_tx_id": reimb_tx_id,
                    "settled_tx_id": None,
                    "split_group_id": split_gid,
                    "created_at": stamp,
                }
                debts.append(item)
                created_items.append(item)
            return {"split_group_id": split_gid, "own_tx_id": own_tx_id, "items": created_items}

        # Modalidad individual: Me deben / Debo
        direction = str(payload.get("direction") or "owed_to_me").strip().lower()
        if direction not in {"owed_to_me", "i_owe"}:
            raise SecurityViolationError("INVALID_DIRECTION", "Dirección inválida ('owed_to_me' o 'i_owe').")
        person = validate_short_text(payload.get("person") or "", "shared_debt.person", max_len=80)
        single_cid = (
            validate_short_text(payload["contact_id"], "shared_debt.contact_id", max_len=64)
            if payload.get("contact_id")
            else None
        )
        concept = validate_short_text(payload.get("concept") or "Gasto compartido", "shared_debt.concept", allow_empty=True, max_len=160)
        amt = validate_cents(payload.get("amount_cents"), allow_zero=False, allow_negative=False)
        debit_wallet = bool(payload.get("debit_wallet", direction == "owed_to_me"))

        created_tx_id: str | None = None
        if direction == "owed_to_me" and debit_wallet:
            created_tx_id = new_uuid()
            reimb_tx = {
                "id": created_tx_id,
                "kind": "expense",
                "amount_cents": amt,
                "category": "general",
                "concept": f"Préstamo / Adelanto a {person}{f' ({concept})' if concept else ''}"[:120],
                "date": date_str,
                "is_reimbursement": True,
                **make_sync_fields(state["origin_device_id"], stamp),
            }
            if acc_id:
                reimb_tx["account_id"] = acc_id
            txs.append(reimb_tx)

        item = {
            "id": f"shd-{new_uuid()[:8]}",
            "direction": direction,
            "person": person,
            "contact_id": single_cid,
            "business_contact_id": None,
            "business_name": None,
            "concept": concept,
            "amount_cents": amt,
            "account_id": acc_id,
            "date": date_str,
            "status": "pending",
            "created_tx_id": created_tx_id,
            "settled_tx_id": None,
            "split_group_id": None,
            "created_at": stamp,
        }
        debts.append(item)
        return {"item": item, "items": [item]}

    def treasury_shared_debt_settle(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        """Marca como cobrado/pagado un ítem de 'Me deben / Debo' acreditando/debitando la billetera
        sin inflar ingresos laborales ni base de Diezmo."""
        tr = state["treasury"]
        debts = tr.setdefault("shared_debts", [])
        txs = tr.setdefault("transactions", [])
        did = validate_short_text(payload.get("id"), "shared_debt.id", max_len=64)
        item = next((d for d in debts if isinstance(d, dict) and d.get("id") == did), None)
        if not item:
            raise SecurityViolationError("NOT_FOUND", "Registro no encontrado.")
        if item.get("status") == "settled":
            return item

        stamp = now_local_iso()
        date_str = str(payload.get("date") or datetime.now().astimezone().strftime("%Y-%m-%d")).strip()[:10]
        _parse_iso_date(date_str, "shared_debt.date")
        acc_id = (
            validate_short_text(payload["account_id"], "shared_debt.account_id", max_len=64)
            if payload.get("account_id")
            else item.get("account_id")
        )
        tx_id = new_uuid()
        item_concept = str(item.get("concept") or "").strip()
        concept_suffix = f" ({item_concept})" if item_concept else ""
        if item["direction"] == "owed_to_me":
            # Reingreso por devolución: extraordinario + is_reimbursement=True -> NUNCA infla sueldo ni Diezmo
            settle_tx: dict[str, Any] = {
                "id": tx_id,
                "kind": "income",
                "amount_cents": int(item["amount_cents"]),
                "category": "extraordinary_inc",
                "income_class": "extraordinary",
                "is_reimbursement": True,
                "concept": f"Devolución de {item['person']}{concept_suffix}",
                "date": date_str,
                **make_sync_fields(state["origin_device_id"], stamp),
            }
        else:
            # Pago de deuda propia: descuenta de la billetera elegida con la categoría original si existe
            settle_cat = str(item.get("category") or "general")
            if settle_cat not in set(TX_CATEGORIES_ENUM):
                settle_cat = "general"
            settle_tx = {
                "id": tx_id,
                "kind": "expense",
                "amount_cents": int(item["amount_cents"]),
                "category": settle_cat,
                "is_reimbursement": bool(payload.get("exclude_from_budget", False)),
                "concept": f"Pago a {item['person']}{concept_suffix}",
                "date": date_str,
                **make_sync_fields(state["origin_device_id"], stamp),
            }
        if acc_id:
            settle_tx["account_id"] = acc_id
            tr["last_used_account_id"] = acc_id
        txs.append(settle_tx)
        item["status"] = "settled"
        item["settled_tx_id"] = tx_id
        return item

    def treasury_shared_debt_unsettle(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        """Deshacer (5s): elimina la transacción generada (settled_tx_id) y devuelve el ítem a 'pending'."""
        tr = state["treasury"]
        debts = tr.setdefault("shared_debts", [])
        txs = tr.setdefault("transactions", [])
        did = validate_short_text(payload.get("id"), "shared_debt.id", max_len=64)
        item = next((d for d in debts if isinstance(d, dict) and d.get("id") == did), None)
        if not item:
            raise SecurityViolationError("NOT_FOUND", "Registro no encontrado.")
        stx_id = item.get("settled_tx_id")
        if stx_id:
            stamp = now_local_iso()
            for tx in txs:
                if isinstance(tx, dict) and tx.get("id") == stx_id:
                    tx["deleted_at"] = stamp
                    self._touch(tx, stamp)
                    break
        item["status"] = "pending"
        item["settled_tx_id"] = None
        return item

    def treasury_shared_debt_delete(self, state: dict[str, Any], payload: dict[str, Any]) -> str:
        tr = state["treasury"]
        debts = tr.setdefault("shared_debts", [])
        txs = tr.setdefault("transactions", [])
        did = validate_short_text(payload.get("id"), "shared_debt.id", max_len=64)
        target = next((d for d in debts if isinstance(d, dict) and d.get("id") == did), None)
        if not target:
            raise SecurityViolationError("NOT_FOUND", "Registro no encontrado.")
        if payload.get("revert_created_tx") and target.get("created_tx_id"):
            stamp = now_local_iso()
            for tx in txs:
                if isinstance(tx, dict) and tx.get("id") == target["created_tx_id"]:
                    tx["deleted_at"] = stamp
                    self._touch(tx, stamp)
                    break
        tr["shared_debts"] = [d for d in debts if not (isinstance(d, dict) and d.get("id") == did)]
        return did

    def treasury_tithe_reserve_save(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        """Guarda un diezmo/ofrenda en estado 'Apartado' (reservado) SIN descontar el saldo físico de la billetera."""
        tr = state["treasury"]
        reserves = tr.setdefault("tithe_reserves", [])
        amt = validate_cents(payload.get("amount_cents"), allow_zero=False, allow_negative=False)
        kind = str(payload.get("kind") or "diezmo").strip().lower()
        if kind not in {"diezmo", "ofrendas", "primicias", "misiones"}:
            kind = "diezmo"
        date_str = str(payload.get("date") or datetime.now().astimezone().strftime("%Y-%m-%d")).strip()[:10]
        _parse_iso_date(date_str, "tithe_reserve.date")
        ym = str(payload.get("ym") or date_str[:7]).strip()[:7]
        if not re.fullmatch(r"\d{4}-\d{2}", ym):
            ym = date_str[:7]
        acc_id = (
            validate_short_text(payload["account_id"], "tithe_reserve.account_id", max_len=64)
            if payload.get("account_id")
            else None
        )
        src_lbl = validate_short_text(payload.get("source_label") or "Base computable", "tithe_reserve.source", allow_empty=True, max_len=80)
        note = validate_short_text(payload.get("note") or "", "tithe_reserve.note", allow_empty=True, max_len=200)
        rid = (
            validate_short_text(payload["id"], "tithe_reserve.id", max_len=64)
            if payload.get("id")
            else f"trv-{new_uuid()[:8]}"
        )
        item = {
            "id": rid,
            "ym": ym,
            "amount_cents": amt,
            "kind": kind,
            "status": "reserved",
            "account_id": acc_id,
            "source_label": src_lbl,
            "note": note,
            "date": date_str,
            "delivered_tx_id": None,
            "created_at": now_local_iso(),
        }
        idx = next((i for i, r in enumerate(reserves) if isinstance(r, dict) and r.get("id") == rid), None)
        if idx is not None:
            reserves[idx] = item
        else:
            if len(reserves) >= 500:
                reserves.pop(0)
            reserves.append(item)
        return item

    def treasury_tithe_reserve_deliver(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        """Marca un diezmo apartado como 'Entregado', crea el egreso real en la billetera y libera la reserva."""
        tr = state["treasury"]
        reserves = tr.setdefault("tithe_reserves", [])
        rid = validate_short_text(payload.get("id"), "tithe_reserve.id", max_len=64)
        target = next((r for r in reserves if isinstance(r, dict) and r.get("id") == rid), None)
        if not target:
            raise SecurityViolationError("NOT_FOUND", "Reserva de diezmo no encontrada.")
        if target.get("status") == "delivered":
            return target
        acc_id = payload.get("account_id") or target.get("account_id")
        kind = target.get("kind") or "diezmo"
        kind_labels = {
            "diezmo": "Diezmo (10%)",
            "ofrendas": "Ofrenda",
            "primicias": "Primicias",
            "misiones": "Misiones / Ayuda",
        }
        concept = f"{kind_labels.get(kind, 'Diezmo')} — {target.get('note') or target.get('source_label') or target.get('ym')}"[:120]
        tx_payload: dict[str, Any] = {
            "kind": "expense",
            "amount_cents": int(target["amount_cents"]),
            "category": kind,
            "concept": concept,
            "date": str(payload.get("date") or datetime.now().astimezone().strftime("%Y-%m-%d"))[:10],
        }
        if acc_id:
            tx_payload["account_id"] = acc_id
        tx = self.treasury_save_tx(state, tx_payload)
        target["status"] = "delivered"
        target["account_id"] = tx.get("account_id")
        target["delivered_tx_id"] = tx["id"]
        return target

    def treasury_tithe_reserve_delete(self, state: dict[str, Any], payload: dict[str, Any]) -> str:
        tr = state["treasury"]
        reserves = tr.setdefault("tithe_reserves", [])
        rid = validate_short_text(payload.get("id"), "tithe_reserve.id", max_len=64)
        before = len(reserves)
        tr["tithe_reserves"] = [r for r in reserves if not (isinstance(r, dict) and r.get("id") == rid)]
        if len(tr["tithe_reserves"]) == before:
            raise SecurityViolationError("NOT_FOUND", "Reserva de diezmo no encontrada.")
        return rid

    @staticmethod
    def _ensure_stock_inventory(state: dict[str, Any]) -> dict[str, Any]:
        tr = state["treasury"]
        inv = tr.get("stock_inventory")
        if not isinstance(inv, dict):
            inv = {
                "items": [],
                "consumption_log": [],
                "categories": list(DEFAULT_STOCK_CATEGORIES),
                "categories_by_kind": copy.deepcopy(DEFAULT_STOCK_CATEGORIES_BY_KIND),
            }
            tr["stock_inventory"] = inv
        if not isinstance(inv.get("items"), list):
            inv["items"] = []
        if not isinstance(inv.get("consumption_log"), list):
            inv["consumption_log"] = []
        if not isinstance(inv.get("categories"), list) or len(inv["categories"]) == 0:
            inv["categories"] = list(DEFAULT_STOCK_CATEGORIES)
        if not isinstance(inv.get("categories_by_kind"), dict):
            inv["categories_by_kind"] = copy.deepcopy(DEFAULT_STOCK_CATEGORIES_BY_KIND)
        else:
            for k_sub, def_l in DEFAULT_STOCK_CATEGORIES_BY_KIND.items():
                if not isinstance(inv["categories_by_kind"].get(k_sub), list) or len(inv["categories_by_kind"][k_sub]) == 0:
                    inv["categories_by_kind"][k_sub] = list(def_l)
        return inv

    @staticmethod
    def _append_stock_log(
        inv: dict[str, Any],
        *,
        item_id: str,
        item_name: str,
        delta_value: float,
        log_type: str,
        delta_qty: float | None = None,
        date_str: str | None = None,
    ) -> dict[str, Any]:
        clean_type = log_type if log_type in STOCK_LOG_TYPES_ENUM else "consume"
        d_str = str(date_str or today_local_str())[:10]
        _parse_iso_date(d_str, "stock.log.date")
        entry: dict[str, Any] = {
            "id": f"stkl-{new_uuid()[:10]}",
            "date": d_str,
            "item_id": item_id,
            "item_name": str(item_name or "")[:120],
            "delta_value": round(max(0.0, float(delta_value)), 2),
            "delta_qty": round(float(delta_qty), 3) if delta_qty is not None else None,
            "type": clean_type,
        }
        logs = inv["consumption_log"]
        logs.append(entry)
        if len(logs) > 3000:
            del logs[: len(logs) - 3000]
        return entry

    @staticmethod
    def _parse_stock_number(val: Any, field: str, *, minimum: float = 0.0, maximum: float = 999_999_999.0, default: float = 0.0) -> float:
        if val is None or val == "":
            return default
        try:
            num = float(val)
        except (TypeError, ValueError) as exc:
            raise SecurityViolationError("INVALID_NUMBER", f"Valor numérico inválido en {field}.") from exc
        if not math.isfinite(num) or num < minimum or num > maximum:
            raise SecurityViolationError("INVALID_NUMBER", f"Valor fuera de rango en {field}.")
        return num

    @staticmethod
    def _map_collection_cat_to_media_kind(category: str) -> str:
        c = str(category or "").strip().lower()
        if "manga" in c or "cómic" in c or "comic" in c:
            return "manga"
        if "mesa" in c or "board" in c:
            return "boardgame"
        if "videojuego" in c or "game" in c:
            return "game"
        return "book"

    @staticmethod
    def _map_media_kind_to_collection_cat(media_kind: str) -> str:
        mk = str(media_kind or "").strip().lower()
        if mk == "manga":
            return "Mangas / Cómics"
        if mk == "boardgame":
            return "Juegos de mesa"
        if mk == "game":
            return "Videojuegos físicos"
        if mk == "book":
            return "Libros"
        return "Coleccionables"

    def treasury_stock_save(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        """Crea o actualiza un ítem en Despensa y Stock (Consumible, Colección o Bien Durable)."""
        inv = self._ensure_stock_inventory(state)
        items = inv["items"]
        now_ts = now_local_iso()
        today_str = str(payload.get("date") or today_local_str())[:10]
        _parse_iso_date(today_str, "stock.date")

        raw_id = payload.get("id")
        existing_idx = (
            next((i for i, it in enumerate(items) if isinstance(it, dict) and it.get("id") == str(raw_id)), None)
            if raw_id
            else None
        )
        is_create = existing_idx is None
        prev_item = items[existing_idx] if existing_idx is not None else None

        raw_kind = str(payload.get("kind") or (prev_item.get("kind") if prev_item else "consumable")).strip().lower()
        kind = raw_kind if raw_kind in STOCK_KINDS_ENUM else "consumable"

        raw_name = payload.get("name")
        if (raw_name is None or not str(raw_name).strip()) and prev_item is not None:
            raw_name = prev_item.get("name")
        name = validate_short_text(raw_name, "stock.name", max_len=120)
        kind_cats = inv["categories_by_kind"].setdefault(kind, list(DEFAULT_STOCK_CATEGORIES_BY_KIND[kind]))
        default_cat = kind_cats[0] if kind_cats else DEFAULT_STOCK_CATEGORIES_BY_KIND[kind][0]
        category = validate_short_text(payload.get("category") or default_cat, "stock.category", max_len=60)
        if category not in kind_cats and len(kind_cats) < 60:
            kind_cats.append(category)
        if kind == "consumable" and category not in inv["categories"] and len(inv["categories"]) < 60:
            inv["categories"].append(category)

        mode = str(payload.get("mode") or (prev_item.get("mode") if prev_item else "units")).strip().lower()
        if kind != "consumable":
            mode = "units"
        elif mode not in STOCK_MODES_ENUM:
            mode = "units"

        unit_label = validate_short_text(
            payload.get("unit_label") if payload.get("unit_label") is not None else (
                prev_item.get("unit_label") if prev_item else ("ejemplares" if kind == "collection" else ("prendas" if kind == "clothing" else ("unidades" if mode == "units" else "%")))
            ),
            "stock.unit_label",
            allow_empty=True,
            max_len=32,
        ) or ("unidades" if mode == "units" else "%")

        total_cost = round(self._parse_stock_number(payload.get("total_cost"), "stock.total_cost", minimum=0.0, maximum=999_999_999.0, default=0.0), 2)

        est_raw = payload.get("estimated_value")
        if est_raw is not None and est_raw != "":
            estimated_value: float | None = round(self._parse_stock_number(est_raw, "stock.estimated_value", minimum=0.0, maximum=999_999_999.0), 2)
        elif prev_item and prev_item.get("estimated_value") is not None and "estimated_value" not in payload:
            estimated_value = round(float(prev_item["estimated_value"]), 2)
        else:
            estimated_value = total_cost if kind in {"collection", "durable", "clothing"} else None

        rep_raw = payload.get("replacement_unit_cost")
        if rep_raw is None or rep_raw == "":
            replacement_unit_cost = None if "replacement_unit_cost" in payload else (prev_item.get("replacement_unit_cost") if prev_item else None)
        else:
            replacement_unit_cost = round(self._parse_stock_number(rep_raw, "stock.replacement_unit_cost", minimum=0.0, maximum=999_999_999.0), 2)

        sealed_spares = int(
            self._parse_stock_number(
                payload.get("sealed_spares") if payload.get("sealed_spares") is not None else (prev_item.get("sealed_spares") if prev_item else 0),
                "stock.sealed_spares",
                minimum=0.0,
                maximum=10000.0,
                default=0.0,
            )
        )

        if kind == "consumable" and mode == "percent":
            initial_qty = 100.0
            remaining_pct = round(
                self._parse_stock_number(
                    payload.get("remaining_pct") if payload.get("remaining_pct") is not None else (prev_item.get("remaining_pct") if prev_item else 100.0),
                    "stock.remaining_pct",
                    minimum=0.0,
                    maximum=100.0,
                    default=100.0,
                ),
                1,
            )
            remaining_qty = remaining_pct
            min_threshold = round(
                self._parse_stock_number(
                    payload.get("min_threshold") if payload.get("min_threshold") is not None else (prev_item.get("min_threshold") if prev_item else 20.0),
                    "stock.min_threshold",
                    minimum=0.0,
                    maximum=100.0,
                    default=20.0,
                ),
                1,
            )
        else:
            def_qty = 1.0 if kind in {"collection", "durable"} else 1.0
            initial_qty = round(
                self._parse_stock_number(
                    payload.get("initial_qty") if payload.get("initial_qty") is not None else (prev_item.get("initial_qty") if prev_item else def_qty),
                    "stock.initial_qty",
                    minimum=0.001,
                    maximum=1_000_000.0,
                    default=def_qty,
                ),
                3,
            )
            rem_default = initial_qty if (is_create or kind != "consumable") else float(prev_item.get("remaining_qty", initial_qty))
            remaining_qty = round(
                self._parse_stock_number(
                    payload.get("remaining_qty") if payload.get("remaining_qty") is not None else rem_default,
                    "stock.remaining_qty",
                    minimum=0.0,
                    maximum=1_000_000.0,
                    default=rem_default,
                ),
                3,
            )
            if remaining_qty > initial_qty:
                initial_qty = remaining_qty
            remaining_pct = round(min(100.0, (remaining_qty / initial_qty) * 100.0), 1) if initial_qty > 0 else 0.0
            min_threshold = round(
                self._parse_stock_number(
                    payload.get("min_threshold") if payload.get("min_threshold") is not None else (prev_item.get("min_threshold") if prev_item else (0.0 if kind != "consumable" else 1.0)),
                    "stock.min_threshold",
                    minimum=0.0,
                    maximum=1_000_000.0,
                    default=0.0 if kind != "consumable" else 1.0,
                ),
                3,
            )

        def _opt_date(key: str, fallback: Any = None) -> str | None:
            raw = payload.get(key) if key in payload else fallback
            if raw is None or not str(raw).strip():
                return None
            clean = str(raw).strip()[:10]
            _parse_iso_date(clean, f"stock.{key}")
            return clean

        expires_at = _opt_date("expires_at", prev_item.get("expires_at") if prev_item else None)
        purchase_date = _opt_date("purchase_date", prev_item.get("purchase_date") if prev_item else None)
        warranty_until = _opt_date("warranty_until", prev_item.get("warranty_until") if prev_item else None)
        next_maintenance_at = _opt_date("next_maintenance_at", prev_item.get("next_maintenance_at") if prev_item else None)

        cond_raw = payload.get("condition") if "condition" in payload else (prev_item.get("condition") if prev_item else None)
        condition = str(cond_raw).strip().lower() if cond_raw else None
        if condition not in STOCK_CONDITIONS_ENUM:
            condition = "like_new" if kind == "collection" else ("good" if kind == "durable" else ("regular" if kind == "clothing" else None))

        size_raw = payload.get("size") if "size" in payload else (prev_item.get("size") if prev_item else None)
        clothing_size = validate_short_text(size_raw, "stock.size", allow_empty=True, max_len=32) or None if size_raw else None
        season_raw = payload.get("season") if "season" in payload else (prev_item.get("season") if prev_item else None)
        clothing_season = str(season_raw).strip().lower() if season_raw else None
        if clothing_season not in {"summer", "winter", "mid_season", "all_year"}:
            clothing_season = "all_year" if kind == "clothing" else None

        notes = validate_short_text(
            payload.get("notes") if "notes" in payload else (prev_item.get("notes") if prev_item else ""),
            "stock.notes",
            allow_empty=True,
            max_len=600,
        )
        serial_number = validate_short_text(
            payload.get("serial_number") if "serial_number" in payload else (prev_item.get("serial_number") if prev_item else ""),
            "stock.serial_number",
            allow_empty=True,
            max_len=120,
        )

        # Valuación anti-nominalidad
        v_mode_raw = str(payload.get("valuation_mode") or (prev_item.get("valuation_mode") if prev_item else "manual")).strip().lower()
        valuation_mode = v_mode_raw if v_mode_raw in STOCK_VALUATION_MODES_ENUM else "manual"
        v_usd_raw = payload.get("valuation_usd_amount") if "valuation_usd_amount" in payload else (prev_item.get("valuation_usd_amount") if prev_item else None)
        valuation_usd_amount = (
            round(self._parse_stock_number(v_usd_raw, "stock.valuation_usd_amount", minimum=0.0, maximum=99_999_999.0), 2)
            if v_usd_raw is not None and v_usd_raw != ""
            else None
        )
        v_usd_src = str(payload.get("valuation_usd_source") or (prev_item.get("valuation_usd_source") if prev_item else "blue")).strip().lower()
        if v_usd_src not in {"blue", "mep", "oficial"}:
            v_usd_src = "blue"
        v_mult = round(
            self._parse_stock_number(
                payload.get("valuation_condition_mult") if "valuation_condition_mult" in payload else (prev_item.get("valuation_condition_mult") if prev_item else 1.0),
                "stock.valuation_condition_mult",
                minimum=0.05,
                maximum=3.0,
                default=1.0,
            ),
            3,
        )
        val_updated_at = today_str if ("estimated_value" in payload or is_create) else (prev_item.get("valuation_updated_at") if prev_item else today_str)

        # Seguro (Bienes Durables)
        ins_raw = payload.get("insurance") if "insurance" in payload else (prev_item.get("insurance") if prev_item else None)
        insurance: dict[str, Any] | None = None
        if isinstance(ins_raw, dict) and bool(ins_raw.get("enabled")):
            ins_period = "annual" if str(ins_raw.get("period") or "monthly").strip().lower() == "annual" else "monthly"
            ins_exp = None
            if ins_raw.get("expires_at") and str(ins_raw.get("expires_at")).strip():
                ins_exp = str(ins_raw["expires_at"]).strip()[:10]
                _parse_iso_date(ins_exp, "stock.insurance.expires_at")
            insurance = {
                "enabled": True,
                "insurer": validate_short_text(ins_raw.get("insurer") or "", "stock.insurance.insurer", allow_empty=True, max_len=100),
                "cost": round(self._parse_stock_number(ins_raw.get("cost"), "stock.insurance.cost", minimum=0.0, maximum=999_999_999.0, default=0.0), 2),
                "period": ins_period,
                "expires_at": ins_exp,
                "linked_recurring_id": str(ins_raw.get("linked_recurring_id") or "")[:64] or None,
            }
            if bool(payload.get("link_insurance_recurring")) and insurance["cost"] > 0 and not insurance["linked_recurring_id"]:
                rec_list = state["treasury"].setdefault("recurring_items", [])
                monthly_ins = insurance["cost"] / 12.0 if ins_period == "annual" else insurance["cost"]
                rec_id = f"rec-ins-{new_uuid()[:8]}"
                rec_list.append({
                    "id": rec_id,
                    "title": f"Seguro: {name}"[:120],
                    "kind": "expense",
                    "amount_cents": max(1, int(round(monthly_ins * 100))),
                    "category": "survival",
                    "account_id": payload.get("expense_account_id") or None,
                    "day_of_month": min(28, max(1, int(today_str[8:10]))),
                    "auto_apply": False,
                })
                insurance["linked_recurring_id"] = rec_id

        # Prestado a... (vinculado opcionalmente a contacto amistoso)
        lent_to_raw = payload.get("lent_to") if "lent_to" in payload else (prev_item.get("lent_to") if prev_item else None)
        lent_to = validate_short_text(lent_to_raw, "stock.lent_to", allow_empty=True, max_len=100) or None if lent_to_raw else None
        lent_cid_raw = (
            payload.get("lent_to_contact_id")
            if "lent_to_contact_id" in payload
            else (prev_item.get("lent_to_contact_id") if prev_item else None)
        )
        lent_to_contact_id = (
            validate_short_text(lent_cid_raw, "stock.lent_to_contact_id", allow_empty=True, max_len=64) or None
            if lent_cid_raw
            else None
        )
        if lent_to_contact_id and not lent_to:
            matched_c = next((c for c in (state.get("contacts") or []) if isinstance(c, dict) and c.get("id") == lent_to_contact_id), None)
            if matched_c:
                lent_to = str(matched_c.get("name") or "")[:100] or None
        if not lent_to:
            lent_to_contact_id = None
        lent_at = _opt_date("lent_at", prev_item.get("lent_at") if prev_item else None) if lent_to else None
        if lent_to and not lent_at:
            lent_at = today_str

        # Adjuntos locales
        raw_atts = payload.get("attachments") if "attachments" in payload else (prev_item.get("attachments") if prev_item else [])
        attachments: list[dict[str, Any]] = []
        if isinstance(raw_atts, list):
            for att in raw_atts[:20]:
                if isinstance(att, dict) and att.get("rel_path"):
                    attachments.append({
                        "id": str(att.get("id") or f"att-{new_uuid()[:8]}")[:64],
                        "name": str(att.get("name") or "Comprobante")[:160],
                        "rel_path": str(att.get("rel_path"))[:240],
                        "added_at": str(att.get("added_at") or now_ts)[:64],
                    })

        # Vinculación con Entretenimiento (Juegos de mesa va a board_games; resto a media_tracker)
        linked_ent_id = (
            str(payload.get("linked_entertainment_id") or "").strip()[:80] or None
            if "linked_entertainment_id" in payload
            else (prev_item.get("linked_entertainment_id") if prev_item else None)
        )
        created_ent_item: dict[str, Any] | None = None
        if kind == "collection" and bool(payload.get("add_to_entertainment")) and not linked_ent_id:
            ent_kind = self._map_collection_cat_to_media_kind(category)
            if ent_kind == "boardgame":
                ensure_unified_state_defaults(state)
                bg_id = f"bg-{new_uuid()[:10]}"
                bg_entry = {
                    "id": bg_id,
                    "name": name,
                    "status": "lent" if lent_to else "in_collection",
                    "min_players": 2,
                    "max_players": 4,
                    "duration_min": 45,
                    "complexity": "Medio",
                    "mechanic": "",
                    "expansions": "",
                    "box_image": "",
                    "rating": 0.0,
                    "house_rules": notes or f"Vinculado desde Colección y Ocio (${total_cost:,.0f})",
                    "lent_to_contact_id": lent_to_contact_id,
                    "lent_to": lent_to,
                    "lent_at": lent_at,
                    "linked_stock_id": None,  # se enlaza abajo con item_id
                    "paid_price": total_cost,
                    "plays_count": 0,
                    "created_at": now_ts,
                    "updated_at": now_ts,
                }
                state["board_games"]["items"].append(bg_entry)
                created_ent_item = bg_entry
                linked_ent_id = bg_id
            else:
                mt = state.setdefault(
                    "media_tracker",
                    {"initialized": True, "items": [], "platforms": [], "genres": [], "custom_kinds": {}, "roulette_lists": [], "roulette_history": []},
                )
                mt_items = mt.setdefault("items", [])
                ent_id = f"ent-{new_uuid()[:10]}"
                created_ent_item = {
                    "id": ent_id,
                    "title": name,
                    "kind": ent_kind,
                    "status": "watching",
                    "rating": 0,
                    "current": 0,
                    "total": int(initial_qty) if initial_qty >= 1 else 1,
                    "platform": "",
                    "genre": category,
                    "notes": notes or f"Vinculado desde Despensa y Stock (${total_cost:,.0f})",
                    "favorite": False,
                    "createdAt": now_ts,
                    "updatedAt": now_ts,
                }
                mt_items.append(created_ent_item)
                linked_ent_id = ent_id

        item_id = (
            validate_short_text(raw_id, "stock.id", max_len=64)
            if raw_id
            else f"stk-{new_uuid()[:10]}"
        )
        if created_ent_item is not None and linked_ent_id and linked_ent_id.startswith("bg-"):
            created_ent_item["linked_stock_id"] = item_id
        # Sincronización bidireccional de préstamo con Juegos de mesa si ya existe vínculo
        if kind == "collection" and linked_ent_id:
            bg_list = (state.get("board_games") or {}).get("items") or []
            for bg_it in bg_list:
                if isinstance(bg_it, dict) and (bg_it.get("id") == linked_ent_id or bg_it.get("linked_stock_id") == item_id):
                    bg_it["linked_stock_id"] = item_id
                    bg_it["paid_price"] = total_cost
                    bg_it["lent_to"] = lent_to
                    bg_it["lent_to_contact_id"] = lent_to_contact_id
                    bg_it["lent_at"] = lent_at
                    if lent_to:
                        bg_it["status"] = "lent"
                    elif bg_it.get("status") == "lent":
                        bg_it["status"] = "in_collection"
                    bg_it["updated_at"] = now_ts
                    break

        item: dict[str, Any] = {
            "id": item_id,
            "name": name,
            "kind": kind,
            "category": category,
            "mode": mode,
            "unit_label": unit_label,
            "initial_qty": initial_qty,
            "remaining_qty": remaining_qty,
            "remaining_pct": remaining_pct,
            "sealed_spares": sealed_spares,
            "total_cost": total_cost,
            "estimated_value": estimated_value,
            "replacement_unit_cost": replacement_unit_cost,
            "min_threshold": min_threshold,
            "expires_at": expires_at,
            "purchase_date": purchase_date,
            "condition": condition,
            "notes": notes,
            "linked_entertainment_id": linked_ent_id,
            "valuation_mode": valuation_mode,
            "valuation_usd_amount": valuation_usd_amount,
            "valuation_usd_source": v_usd_src,
            "valuation_condition_mult": v_mult,
            "valuation_updated_at": val_updated_at,
            "insurance": insurance,
            "maintenance_log": list(prev_item.get("maintenance_log") or []) if prev_item else [],
            "price_history": list(prev_item.get("price_history") or []) if prev_item else [],
            "next_maintenance_at": next_maintenance_at,
            "status": str(prev_item.get("status") or "active") if prev_item else "active",
            "retired_at": prev_item.get("retired_at") if prev_item else None,
            "retired_reason": prev_item.get("retired_reason") if prev_item else None,
            "sold_amount": prev_item.get("sold_amount") if prev_item else None,
            "sold_tx_id": prev_item.get("sold_tx_id") if prev_item else None,
            "lent_to": lent_to,
            "lent_to_contact_id": lent_to_contact_id,
            "lent_at": lent_at,
            "warranty_until": warranty_until,
            "serial_number": serial_number,
            "size": clothing_size,
            "season": clothing_season,
            "attachments": attachments,
            "created_at": str(prev_item.get("created_at") or now_ts) if prev_item else now_ts,
            "updated_at": now_ts,
        }

        if is_create:
            if len(items) >= 1200:
                raise SecurityViolationError("LIMIT_REACHED", "Se alcanzó el límite de 1200 ítems en Despensa y Stock.")
            items.append(item)
            if total_cost > 0 and kind == "consumable":
                self._append_stock_log(
                    inv,
                    item_id=item_id,
                    item_name=name,
                    delta_value=total_cost,
                    log_type="purchase",
                    delta_qty=remaining_qty if mode == "units" else remaining_pct,
                    date_str=today_str,
                )
        else:
            items[existing_idx] = item

        linked_tx: dict[str, Any] | None = None
        if is_create and bool(payload.get("register_expense")) and total_cost > 0:
            amt_cents = int(round(total_cost * 100))
            if amt_cents >= 1:
                raw_exp_cat = str(payload.get("expense_category") or ("leisure" if kind == "collection" else "survival")).strip().lower()
                exp_cat = raw_exp_cat if raw_exp_cat in TX_CATEGORIES_ENUM else "survival"
                tx_payload: dict[str, Any] = {
                    "kind": "expense",
                    "amount_cents": amt_cents,
                    "category": exp_cat,
                    "concept": f"Stock: {name}"[:120],
                    "date": today_str,
                }
                if payload.get("expense_account_id"):
                    tx_payload["account_id"] = str(payload["expense_account_id"]).strip()
                linked_tx = self.treasury_save_tx(state, tx_payload)

        return {
            "item": item,
            "linked_tx": linked_tx,
            "created_entertainment_item": created_ent_item,
            "stock_metrics": compute_stock_metrics(state["treasury"]),
        }

    def treasury_stock_adjust(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        """Descuenta/suma unidades o actualiza % de un ítem, recalculando valor remanente y registrando consumption_log."""
        inv = self._ensure_stock_inventory(state)
        iid = validate_short_text(payload.get("id"), "stock.id", max_len=64)
        item = next((it for it in inv["items"] if isinstance(it, dict) and it.get("id") == iid), None)
        if not item:
            raise SecurityViolationError("NOT_FOUND", "Ítem de stock no encontrado.")

        prev_val = compute_stock_item_value(item)
        mode = str(item.get("mode") or "units")
        delta_qty_logged: float | None = None

        if mode == "percent":
            if payload.get("remaining_pct") is None:
                raise SecurityViolationError("INVALID_PAYLOAD", "Falta remaining_pct para ítem en modo porcentaje.")
            prev_pct = float(item.get("remaining_pct") or 0.0)
            new_pct = round(self._parse_stock_number(payload.get("remaining_pct"), "stock.remaining_pct", minimum=0.0, maximum=100.0), 1)
            item["remaining_pct"] = new_pct
            item["remaining_qty"] = new_pct
            delta_qty_logged = round(new_pct - prev_pct, 2)
        else:
            prev_qty = float(item.get("remaining_qty") or 0.0)
            init_qty = max(0.001, float(item.get("initial_qty") or 1.0))
            unit_cost = float(item.get("total_cost") or 0.0) / init_qty
            if payload.get("delta_qty") is not None:
                dq = self._parse_stock_number(payload.get("delta_qty"), "stock.delta_qty", minimum=-1_000_000.0, maximum=1_000_000.0)
                new_qty = round(max(0.0, prev_qty + dq), 3)
            elif payload.get("remaining_qty") is not None:
                new_qty = round(self._parse_stock_number(payload.get("remaining_qty"), "stock.remaining_qty", minimum=0.0, maximum=1_000_000.0), 3)
            else:
                raise SecurityViolationError("INVALID_PAYLOAD", "Falta delta_qty o remaining_qty.")
            if new_qty > init_qty:
                item["initial_qty"] = new_qty
                item["total_cost"] = round(unit_cost * new_qty, 2)
            item["remaining_qty"] = new_qty
            eff_init = max(0.001, float(item.get("initial_qty") or 1.0))
            item["remaining_pct"] = round(min(100.0, (new_qty / eff_init) * 100.0), 1)
            delta_qty_logged = round(new_qty - prev_qty, 3)

        new_val = compute_stock_item_value(item)
        val_diff = round(new_val - prev_val, 2)
        item["updated_at"] = now_local_iso()

        is_undo = bool(payload.get("is_undo"))
        date_str = str(payload.get("date") or today_local_str())[:10]
        log_entry: dict[str, Any] | None = None

        if is_undo and val_diff > 0:
            logs = inv["consumption_log"]
            for idx in range(len(logs) - 1, -1, -1):
                ev = logs[idx]
                if isinstance(ev, dict) and ev.get("item_id") == iid and ev.get("type") in {"consume", "discard"}:
                    logs.pop(idx)
                    break
        elif val_diff < 0:
            ev_type = "discard" if str(payload.get("event_type") or "") == "discard" else "consume"
            log_entry = self._append_stock_log(
                inv,
                item_id=iid,
                item_name=str(item.get("name") or ""),
                delta_value=abs(val_diff),
                log_type=ev_type,
                delta_qty=delta_qty_logged,
                date_str=date_str,
            )
        elif val_diff > 0:
            log_entry = self._append_stock_log(
                inv,
                item_id=iid,
                item_name=str(item.get("name") or ""),
                delta_value=val_diff,
                log_type="restock",
                delta_qty=delta_qty_logged,
                date_str=date_str,
            )

        return {
            "item": item,
            "delta_value": val_diff,
            "log_entry": log_entry,
            "stock_metrics": compute_stock_metrics(state["treasury"]),
        }

    def treasury_stock_restock(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        """Repone 1 o varios ítems (recarga a 100% o suma unidades con costo promedio ponderado). Gasto en cuentas opcional."""
        inv = self._ensure_stock_inventory(state)
        date_str = str(payload.get("date") or today_local_str())[:10]
        _parse_iso_date(date_str, "stock.restock.date")

        raw_entries = payload.get("items")
        if isinstance(raw_entries, list) and len(raw_entries) > 0:
            entries = [e for e in raw_entries if isinstance(e, dict) and e.get("id")]
        elif payload.get("id"):
            entries = [payload]
        else:
            raise SecurityViolationError("INVALID_PAYLOAD", "Se requiere id o lista items para reponer stock.")

        updated_items: list[dict[str, Any]] = []
        total_restock_cost = 0.0
        now_ts = now_local_iso()

        for entry in entries:
            iid = validate_short_text(entry.get("id"), "stock.id", max_len=64)
            item = next((it for it in inv["items"] if isinstance(it, dict) and it.get("id") == iid), None)
            if not item:
                continue
            prev_val = compute_stock_item_value(item)
            mode = str(item.get("mode") or "units")

            if entry.get("replacement_unit_cost") is not None and entry.get("replacement_unit_cost") != "":
                item["replacement_unit_cost"] = round(
                    self._parse_stock_number(entry.get("replacement_unit_cost"), "stock.replacement_unit_cost", minimum=0.0, maximum=999_999_999.0),
                    2,
                )
            if entry.get("expires_at") is not None and str(entry.get("expires_at")).strip():
                exp_clean = str(entry.get("expires_at")).strip()[:10]
                _parse_iso_date(exp_clean, "stock.expires_at")
                item["expires_at"] = exp_clean

            if mode == "percent":
                restock_action = str(entry.get("restock_action") or payload.get("restock_action") or "refill").strip().lower()
                default_cost = compute_stock_item_restock_cost(item)
                cost = round(
                    self._parse_stock_number(entry.get("cost"), "stock.restock.cost", minimum=0.0, maximum=999_999_999.0, default=default_cost),
                    2,
                )
                if restock_action == "add_spare":
                    add_spares = int(
                        self._parse_stock_number(entry.get("add_spares"), "stock.restock.add_spares", minimum=1.0, maximum=100.0, default=1.0)
                    )
                    item["sealed_spares"] = max(0, int(item.get("sealed_spares") or 0)) + add_spares
                    if cost > 0:
                        item["replacement_unit_cost"] = round(cost / add_spares, 2)
                    delta_qty_logged = float(add_spares)
                else:
                    item["remaining_pct"] = 100.0
                    item["remaining_qty"] = 100.0
                    if cost > 0:
                        item["total_cost"] = round(prev_val + cost, 2) if prev_val > 0 else cost
                        item["replacement_unit_cost"] = cost
                    delta_qty_logged = 100.0
            else:
                init_q = max(1.0, float(item.get("initial_qty") or 1.0))
                rem_q = max(0.0, float(item.get("remaining_qty") or 0.0))
                default_add = max(1.0, init_q - rem_q)
                add_qty = round(
                    self._parse_stock_number(entry.get("add_qty"), "stock.restock.add_qty", minimum=0.001, maximum=1_000_000.0, default=default_add),
                    3,
                )
                rep_raw = item.get("replacement_unit_cost")
                est_unit = float(rep_raw) if (rep_raw is not None and float(rep_raw) > 0.0) else (float(item.get("total_cost") or 0.0) / init_q)
                default_cost = round(add_qty * est_unit, 2)
                cost = round(
                    self._parse_stock_number(entry.get("cost"), "stock.restock.cost", minimum=0.0, maximum=999_999_999.0, default=default_cost),
                    2,
                )
                new_rem = round(rem_q + add_qty, 3)
                new_val = prev_val + cost
                new_init = max(init_q, new_rem)
                weighted_unit = (new_val / new_rem) if new_rem > 0 else 0.0
                item["remaining_qty"] = new_rem
                item["initial_qty"] = round(new_init, 3)
                item["total_cost"] = round(weighted_unit * new_init, 2)
                item["remaining_pct"] = round(min(100.0, (new_rem / new_init) * 100.0), 1) if new_init > 0 else 100.0
                delta_qty_logged = add_qty

            item["updated_at"] = now_ts
            total_restock_cost += cost
            self._append_stock_log(
                inv,
                item_id=iid,
                item_name=str(item.get("name") or ""),
                delta_value=cost,
                log_type="restock",
                delta_qty=delta_qty_logged,
                date_str=date_str,
            )
            # Registrar historial de precios unitarios (base del IPC Personal Real)
            unit_price_logged = 0.0
            if cost > 0:
                if mode == "percent":
                    denom = float(delta_qty_logged) if str(entry.get("restock_action") or payload.get("restock_action") or "refill").strip().lower() == "add_spare" else 1.0
                    unit_price_logged = round(cost / max(1.0, denom), 2)
                else:
                    unit_price_logged = round(cost / max(0.001, float(delta_qty_logged)), 2)
            if unit_price_logged > 0:
                ph = item.setdefault("price_history", [])
                if isinstance(ph, list):
                    ph.append({"date": date_str, "unit_price": unit_price_logged, "qty": round(float(delta_qty_logged), 3)})
                    if len(ph) > 240:
                        item["price_history"] = ph[-240:]
            updated_items.append(item)

        if not updated_items:
            raise SecurityViolationError("NOT_FOUND", "No se encontraron ítems válidos para reponer.")

        linked_tx: dict[str, Any] | None = None
        if bool(payload.get("register_expense")) and total_restock_cost > 0:
            amt_cents = int(round(total_restock_cost * 100))
            if amt_cents >= 1:
                names = ", ".join(str(it.get("name") or "") for it in updated_items[:3])
                if len(updated_items) > 3:
                    names += f" (+{len(updated_items) - 3})"
                raw_exp_cat = str(payload.get("expense_category") or "survival").strip().lower()
                exp_cat = raw_exp_cat if raw_exp_cat in TX_CATEGORIES_ENUM else "survival"
                tx_payload: dict[str, Any] = {
                    "kind": "expense",
                    "amount_cents": amt_cents,
                    "category": exp_cat,
                    "concept": f"Reposición stock: {names}"[:120],
                    "date": date_str,
                }
                if payload.get("expense_account_id"):
                    tx_payload["account_id"] = str(payload["expense_account_id"]).strip()
                linked_tx = self.treasury_save_tx(state, tx_payload)

        return {
            "items": updated_items,
            "total_restock_cost": round(total_restock_cost, 2),
            "linked_tx": linked_tx,
            "stock_metrics": compute_stock_metrics(state["treasury"]),
        }

    def treasury_stock_shopping_manual_save(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        """Persiste ítems manuales de la Lista de Compras en stock_inventory.shopping_manual_items."""
        inv = self._ensure_stock_inventory(state)
        raw_list = payload.get("items")
        if not isinstance(raw_list, list):
            raise SecurityViolationError("INVALID_PAYLOAD", "Se requiere lista de ítems manuales.")
        cleaned: list[dict[str, Any]] = []
        for idx, row in enumerate(raw_list[:100]):
            if not isinstance(row, dict):
                continue
            name = str(row.get("name") or "").strip()[:120]
            if not name:
                continue
            mid = str(row.get("id") or f"shop-{idx}-{uuid.uuid4().hex[:6]}")[:64]
            qty = round(self._parse_stock_number(row.get("qty"), "shop.qty", minimum=0.01, maximum=10000.0, default=1.0), 2)
            est = round(self._parse_stock_number(row.get("est_price"), "shop.est_price", minimum=0.0, maximum=999_999_999.0, default=0.0), 2)
            cleaned.append({
                "id": mid,
                "name": name,
                "qty": qty,
                "est_price": est,
                "checked": bool(row.get("checked", True)),
            })
        inv["shopping_manual_items"] = cleaned
        return {"shopping_manual_items": cleaned}

    def treasury_stock_confirm_shopping(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        """Confirma una compra de supermercado/despensa de forma atómica: registra el gasto total, repone stock al 100% y guarda price_history."""
        inv = self._ensure_stock_inventory(state)
        date_str = str(payload.get("date") or today_local_str())[:10]
        _parse_iso_date(date_str, "shopping.date")

        stock_entries = payload.get("stock_items") if isinstance(payload.get("stock_items"), list) else []
        manual_entries = payload.get("manual_items") if isinstance(payload.get("manual_items"), list) else []
        if not stock_entries and not manual_entries:
            raise SecurityViolationError("INVALID_PAYLOAD", "Seleccioná al menos un producto comprado.")

        restocked_items: list[dict[str, Any]] = []
        total_paid = 0.0
        bought_names: list[str] = []

        if stock_entries:
            # Reponer cada ítem tildado al 100% (o cantidad comprada) y registrar su price_history
            res_sub = self.treasury_stock_restock(
                state,
                {
                    "items": stock_entries,
                    "date": date_str,
                    "register_expense": False,
                },
            )
            restocked_items = list(res_sub.get("items") or [])
            total_paid += float(res_sub.get("total_restock_cost") or 0.0)
            bought_names.extend(str(it.get("name") or "") for it in restocked_items)

        consumed_manual_ids: set[str] = set()
        for m in manual_entries:
            if not isinstance(m, dict):
                continue
            m_name = str(m.get("name") or "").strip()[:120]
            if not m_name:
                continue
            m_cost = round(self._parse_stock_number(m.get("cost"), "shopping.manual.cost", minimum=0.0, maximum=999_999_999.0, default=0.0), 2)
            total_paid += m_cost
            bought_names.append(m_name)
            if m.get("id"):
                consumed_manual_ids.add(str(m["id"]))

        # Quitar de manual_items los ya comprados
        if consumed_manual_ids and isinstance(inv.get("shopping_manual_items"), list):
            inv["shopping_manual_items"] = [
                it for it in inv["shopping_manual_items"]
                if isinstance(it, dict) and str(it.get("id") or "") not in consumed_manual_ids
            ]

        linked_tx: dict[str, Any] | None = None
        if bool(payload.get("register_expense", True)) and total_paid > 0:
            amt_cents = int(round(total_paid * 100))
            if amt_cents >= 1:
                summary_names = ", ".join(n for n in bought_names[:3] if n)
                if len(bought_names) > 3:
                    summary_names += f" (+{len(bought_names) - 3})"
                raw_cat = str(payload.get("expense_category") or "survival").strip().lower()
                exp_cat = raw_cat if raw_cat in TX_CATEGORIES_ENUM else "survival"
                tx_payload: dict[str, Any] = {
                    "kind": "expense",
                    "amount_cents": amt_cents,
                    "category": exp_cat,
                    "concept": f"Compra despensa: {summary_names or 'Lista de compras'}"[:120],
                    "date": date_str,
                }
                if payload.get("expense_account_id"):
                    tx_payload["account_id"] = str(payload["expense_account_id"]).strip()
                linked_tx = self.treasury_save_tx(state, tx_payload)

        return {
            "restocked_items": restocked_items,
            "manual_bought_count": len(consumed_manual_ids),
            "total_paid": round(total_paid, 2),
            "linked_tx": linked_tx,
            "stock_metrics": compute_stock_metrics(state["treasury"]),
        }

    def treasury_stock_delete(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        inv = self._ensure_stock_inventory(state)
        iid = validate_short_text(payload.get("id"), "stock.id", max_len=64)
        target = next((it for it in inv["items"] if isinstance(it, dict) and it.get("id") == iid), None)
        if not target:
            raise SecurityViolationError("NOT_FOUND", "Ítem de stock no encontrado.")
        inv["items"] = [it for it in inv["items"] if not (isinstance(it, dict) and it.get("id") == iid)]
        return {
            "deleted_id": iid,
            "deleted_item": target,
            "stock_metrics": compute_stock_metrics(state["treasury"]),
        }

    def treasury_stock_category_save(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        inv = self._ensure_stock_inventory(state)
        name = validate_short_text(payload.get("name"), "stock.category", max_len=60)
        old_name = str(payload.get("old_name") or "").strip()
        raw_kind = str(payload.get("kind") or "consumable").strip().lower()
        kind = raw_kind if raw_kind in STOCK_KINDS_ENUM else "consumable"
        cats = inv["categories_by_kind"].setdefault(kind, list(DEFAULT_STOCK_CATEGORIES_BY_KIND[kind]))
        if old_name and old_name in cats:
            idx = cats.index(old_name)
            cats[idx] = name
            for it in inv["items"]:
                if isinstance(it, dict) and str(it.get("kind") or "consumable") == kind and it.get("category") == old_name:
                    it["category"] = name
        elif name not in cats:
            if len(cats) >= 60:
                raise SecurityViolationError("LIMIT_REACHED", "Límite de categorías de stock alcanzado.")
            cats.append(name)
        if kind == "consumable":
            inv["categories"] = list(cats)
        return {"categories": list(cats), "categories_by_kind": inv["categories_by_kind"]}

    def treasury_stock_open_spare(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        """Abre 1 envase cerrado de repuesto en un consumible por nivel % y lo recarga al 100%."""
        inv = self._ensure_stock_inventory(state)
        iid = validate_short_text(payload.get("id"), "stock.id", max_len=64)
        item = next((it for it in inv["items"] if isinstance(it, dict) and it.get("id") == iid), None)
        if not item:
            raise SecurityViolationError("NOT_FOUND", "Ítem no encontrado.")
        spares = max(0, int(item.get("sealed_spares") or 0))
        if spares <= 0:
            raise SecurityViolationError("NO_SPARES", "No hay envases cerrados de repuesto.")
        item["sealed_spares"] = spares - 1
        item["remaining_pct"] = 100.0
        item["remaining_qty"] = 100.0
        rep = item.get("replacement_unit_cost")
        if rep is not None and float(rep) > 0:
            item["total_cost"] = round(float(rep), 2)
        item["updated_at"] = now_local_iso()
        return {"item": item, "stock_metrics": compute_stock_metrics(state["treasury"])}

    def treasury_stock_retire(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        """Da de baja un bien (Vendido | Roto | Regalado). Si fue vendido puede registrar el ingreso en Movimientos."""
        inv = self._ensure_stock_inventory(state)
        iid = validate_short_text(payload.get("id"), "stock.id", max_len=64)
        item = next((it for it in inv["items"] if isinstance(it, dict) and it.get("id") == iid), None)
        if not item:
            raise SecurityViolationError("NOT_FOUND", "Ítem no encontrado.")
        reason = str(payload.get("reason") or "sold").strip().lower()
        if reason not in {"sold", "broken", "gifted", "donated", "discarded"}:
            reason = "sold"
        date_str = str(payload.get("date") or today_local_str())[:10]
        _parse_iso_date(date_str, "stock.retire.date")
        sold_amount = None
        linked_tx: dict[str, Any] | None = None
        if reason == "sold":
            sold_amount = round(self._parse_stock_number(payload.get("sold_amount"), "stock.retire.sold_amount", minimum=0.0, maximum=999_999_999.0, default=0.0), 2)
            if bool(payload.get("register_income")) and sold_amount > 0:
                amt_cents = int(round(sold_amount * 100))
                if amt_cents >= 1:
                    tx_payload: dict[str, Any] = {
                        "kind": "income",
                        "amount_cents": amt_cents,
                        "category": "extraordinary_inc",
                        "income_class": "extraordinary",
                        "concept": f"Venta bien: {item.get('name')}"[:120],
                        "date": date_str,
                    }
                    if payload.get("income_account_id"):
                        tx_payload["account_id"] = str(payload["income_account_id"]).strip()
                    linked_tx = self.treasury_save_tx(state, tx_payload)
        prev_val = compute_stock_item_value(item)
        item["status"] = reason
        item["retired_at"] = date_str
        item["retired_reason"] = reason
        item["sold_amount"] = sold_amount
        item["sold_tx_id"] = linked_tx["id"] if linked_tx else None
        item["lent_to"] = None
        item["lent_at"] = None
        item["updated_at"] = now_local_iso()
        self._append_stock_log(
            inv,
            item_id=iid,
            item_name=str(item.get("name") or ""),
            delta_value=sold_amount if (reason == "sold" and sold_amount is not None) else prev_val,
            log_type="retire",
            date_str=date_str,
        )
        return {
            "item": item,
            "linked_tx": linked_tx,
            "stock_metrics": compute_stock_metrics(state["treasury"]),
        }

    def treasury_stock_maintenance_add(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        """Registra un gasto de mantenimiento/service/patente/upgrade en un Bien Durable (y opcionalmente en Movimientos)."""
        inv = self._ensure_stock_inventory(state)
        iid = validate_short_text(payload.get("id"), "stock.id", max_len=64)
        item = next((it for it in inv["items"] if isinstance(it, dict) and it.get("id") == iid), None)
        if not item:
            raise SecurityViolationError("NOT_FOUND", "Bien no encontrado.")
        date_str = str(payload.get("date") or today_local_str())[:10]
        _parse_iso_date(date_str, "stock.maintenance.date")
        concept = validate_short_text(payload.get("concept"), "stock.maintenance.concept", max_len=160)
        m_kind = validate_short_text(payload.get("kind") or "service", "stock.maintenance.kind", max_len=32)
        cost = round(self._parse_stock_number(payload.get("cost"), "stock.maintenance.cost", minimum=0.0, maximum=999_999_999.0, default=0.0), 2)

        linked_tx: dict[str, Any] | None = None
        if bool(payload.get("register_expense")) and cost > 0:
            amt_cents = int(round(cost * 100))
            if amt_cents >= 1:
                raw_cat = str(payload.get("expense_category") or "survival").strip().lower()
                exp_cat = raw_cat if raw_cat in TX_CATEGORIES_ENUM else "survival"
                tx_payload: dict[str, Any] = {
                    "kind": "expense",
                    "amount_cents": amt_cents,
                    "category": exp_cat,
                    "concept": f"Mantenimiento {item.get('name')}: {concept}"[:120],
                    "date": date_str,
                }
                if payload.get("expense_account_id"):
                    tx_payload["account_id"] = str(payload["expense_account_id"]).strip()
                linked_tx = self.treasury_save_tx(state, tx_payload)

        entry = {
            "id": f"mnt-{new_uuid()[:10]}",
            "date": date_str,
            "kind": m_kind,
            "concept": concept,
            "cost": cost,
            "linked_tx_id": linked_tx["id"] if linked_tx else None,
        }
        mlog = item.setdefault("maintenance_log", [])
        mlog.append(entry)
        if len(mlog) > 300:
            del mlog[: len(mlog) - 300]
        if payload.get("next_maintenance_at"):
            nm_clean = str(payload["next_maintenance_at"]).strip()[:10]
            _parse_iso_date(nm_clean, "stock.next_maintenance_at")
            item["next_maintenance_at"] = nm_clean
        item["updated_at"] = now_local_iso()
        self._append_stock_log(
            inv,
            item_id=iid,
            item_name=str(item.get("name") or ""),
            delta_value=cost,
            log_type="maintenance",
            date_str=date_str,
        )
        return {
            "item": item,
            "maintenance_entry": entry,
            "linked_tx": linked_tx,
            "stock_metrics": compute_stock_metrics(state["treasury"]),
        }

    def treasury_stock_import_entertainment(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        """Importa/vincula obras desde el catálogo de Entretenimiento a Colección y Ocio sin duplicar trabajo."""
        inv = self._ensure_stock_inventory(state)
        mt_items = (state.get("media_tracker") or {}).get("items") or []
        mt_by_id = {str(x.get("id")): x for x in mt_items if isinstance(x, dict) and x.get("id")}
        raw_entries = payload.get("entries")
        if not isinstance(raw_entries, list) or len(raw_entries) == 0:
            raise SecurityViolationError("INVALID_PAYLOAD", "Se requiere lista entries para importar desde Entretenimiento.")

        existing_linked = {str(it.get("linked_entertainment_id")) for it in inv["items"] if isinstance(it, dict) and it.get("linked_entertainment_id")}
        created: list[dict[str, Any]] = []
        for ent_req in raw_entries:
            if not isinstance(ent_req, dict):
                continue
            eid = str(ent_req.get("entertainment_id") or "").strip()
            if not eid or eid in existing_linked:
                continue
            src = mt_by_id.get(eid)
            title = validate_short_text(ent_req.get("title") or (src.get("title") if src else ""), "stock.import.title", max_len=120)
            m_kind = str(ent_req.get("media_kind") or (src.get("kind") if src else "book")).strip().lower()
            cat = str(ent_req.get("category") or self._map_media_kind_to_collection_cat(m_kind)).strip()[:60]
            cost = round(self._parse_stock_number(ent_req.get("total_cost"), "stock.import.cost", minimum=0.0, maximum=999_999_999.0, default=0.0), 2)
            est = round(self._parse_stock_number(ent_req.get("estimated_value"), "stock.import.est", minimum=0.0, maximum=999_999_999.0, default=cost), 2)
            qty = max(1.0, self._parse_stock_number(ent_req.get("qty"), "stock.import.qty", minimum=1.0, maximum=10000.0, default=1.0))
            res = self.treasury_stock_save(
                state,
                {
                    "name": title,
                    "kind": "collection",
                    "category": cat,
                    "initial_qty": qty,
                    "remaining_qty": qty,
                    "unit_label": "ejemplares",
                    "total_cost": cost,
                    "estimated_value": est,
                    "condition": str(ent_req.get("condition") or "like_new"),
                    "linked_entertainment_id": eid,
                    "notes": str(ent_req.get("notes") or (src.get("notes") if src else ""))[:600],
                },
            )
            created.append(res["item"])
            existing_linked.add(eid)

        return {
            "imported_items": created,
            "stock_metrics": compute_stock_metrics(state["treasury"]),
        }

    def treasury_stock_create_replacement_goal(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        """Crea una meta de ahorro de reemplazo en Presupuesto para un Bien Durable."""
        inv = self._ensure_stock_inventory(state)
        iid = validate_short_text(payload.get("id"), "stock.id", max_len=64)
        item = next((it for it in inv["items"] if isinstance(it, dict) and it.get("id") == iid), None)
        if not item:
            raise SecurityViolationError("NOT_FOUND", "Bien no encontrado.")
        target_val = self._parse_stock_number(
            payload.get("target_amount") if payload.get("target_amount") is not None else compute_stock_item_value(item) or item.get("total_cost") or 100000,
            "goal.target_amount",
            minimum=1.0,
            maximum=999_999_999.0,
        )
        goals = state["treasury"].setdefault("savings_goals", [])
        goal = {
            "id": f"goal-rep-{new_uuid()[:8]}",
            "title": f"Reemplazo: {item.get('name')}"[:120],
            "target_cents": max(100, int(round(target_val * 100))),
            "saved_cents": 0,
            "account_id": str(payload.get("account_id") or "").strip()[:64] or None,
        }
        goals.append(goal)
        return {"goal": goal}

    @staticmethod
    def _normalize_contact_item(
        raw: dict[str, Any],
        *,
        existing: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        if existing is not None:
            cid = existing["id"]
        elif raw.get("id"):
            cid = validate_short_text(raw.get("id"), "contact.id", max_len=64)
        else:
            cid = f"cnt-{new_uuid()[:8]}"

        name = (
            validate_short_text(raw.get("name"), "contact.name", max_len=100)
            if ("name" in raw or existing is None)
            else existing["name"]
        )
        alias_or_cbu = (
            validate_short_text(raw.get("alias_or_cbu") or "", "contact.alias_or_cbu", allow_empty=True, max_len=120)
            if "alias_or_cbu" in raw
            else (existing.get("alias_or_cbu", "") if existing else "")
        )
        bank = (
            validate_short_text(raw.get("bank") or "", "contact.bank", allow_empty=True, max_len=80)
            if "bank" in raw
            else (existing.get("bank", "") if existing else "")
        )
        tag = (
            validate_short_text(raw.get("tag") or "", "contact.tag", allow_empty=True, max_len=40)
            if "tag" in raw
            else (existing.get("tag", "") if existing else "")
        )
        notes = (
            validate_short_text(raw.get("notes") or "", "contact.notes", allow_empty=True, max_len=300)
            if "notes" in raw
            else (existing.get("notes", "") if existing else "")
        )
        color = (
            (validate_short_text(raw.get("color") or "#38BDF8", "contact.color", allow_empty=True, max_len=32) or "#38BDF8")
            if "color" in raw
            else (existing.get("color", "#38BDF8") if existing else "#38BDF8")
        )
        if "total_sent_cents" in raw and raw["total_sent_cents"] is not None:
            total_sent_cents = validate_cents(raw["total_sent_cents"], allow_zero=True, allow_negative=False)
        else:
            total_sent_cents = int(existing.get("total_sent_cents", 0) or 0) if existing else 0

        if "send_count" in raw and raw["send_count"] is not None:
            raw_sc = raw["send_count"]
            if isinstance(raw_sc, bool) or not isinstance(raw_sc, int) or not (0 <= raw_sc <= 1_000_000):
                raise SecurityViolationError("INVALID_COUNT", "send_count debe ser un entero entre 0 y 1000000.")
            send_count = int(raw_sc)
        else:
            send_count = int(existing.get("send_count", 0) or 0) if existing else 0

        if "last_sent_at" in raw:
            raw_lsa = raw["last_sent_at"]
            last_sent_at = validate_short_text(raw_lsa, "contact.last_sent_at", max_len=64) if raw_lsa else None
        else:
            last_sent_at = existing.get("last_sent_at") if existing else None

        kind_raw = str(raw.get("kind") or (existing.get("kind") if existing else "friend")).strip().lower()
        kind = kind_raw if kind_raw in CONTACT_KINDS_ENUM else "friend"

        return {
            "id": cid,
            "kind": kind,
            "name": name,
            "alias_or_cbu": alias_or_cbu,
            "bank": bank,
            "tag": tag,
            "notes": notes,
            "color": color,
            "total_sent_cents": total_sent_cents,
            "send_count": send_count,
            "last_sent_at": last_sent_at,
        }

    def treasury_contact_save(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        ensure_unified_state_defaults(state)
        tr = state["treasury"]
        contacts = tr.setdefault("contacts", [])
        raw_contact = payload.get("contact") if isinstance(payload.get("contact"), dict) else payload
        if not isinstance(raw_contact, dict):
            raise SecurityViolationError("INVALID_CONTACT", "Datos de contacto inválidos.")

        raw_id = raw_contact.get("id")
        existing_idx: int | None = None
        if isinstance(raw_id, str) and raw_id.strip():
            clean_id = validate_short_text(raw_id, "contact.id", max_len=64)
            existing_idx = next((idx for idx, c in enumerate(contacts) if c.get("id") == clean_id), None)

        if existing_idx is not None:
            item = self._normalize_contact_item(raw_contact, existing=contacts[existing_idx])
            contacts[existing_idx] = item
        else:
            if len(contacts) >= 100:
                raise SecurityViolationError("LIMIT_EXCEEDED", "Máximo de 100 contactos alcanzado.")
            item = self._normalize_contact_item(raw_contact, existing=None)
            contacts.append(item)

        # Mantener sincronizada la colección unificada `state["contacts"]`
        unified = state.setdefault("contacts", [])
        u_idx = next((idx for idx, c in enumerate(unified) if isinstance(c, dict) and c.get("id") == item["id"]), None)
        stamp = now_local_iso()
        if u_idx is not None:
            u_cur = dict(unified[u_idx])
            u_cur.update({
                "kind": item["kind"],
                "name": item["name"],
                "alias_or_cbu": item["alias_or_cbu"],
                "bank": item["bank"],
                "category": item["tag"] or u_cur.get("category", ""),
                "notes": item["notes"],
                "color": item["color"],
                "total_sent_cents": item["total_sent_cents"],
                "send_count": item["send_count"],
                "last_sent_at": item["last_sent_at"],
                "updated_at": stamp,
            })
            unified[u_idx] = u_cur
        elif len(unified) < 400:
            unified.append({
                "id": item["id"],
                "kind": item["kind"],
                "name": item["name"],
                "nickname": "",
                "category": item["tag"],
                "phone": "",
                "birthday": "",
                "alias_or_cbu": item["alias_or_cbu"],
                "bank": item["bank"],
                "address": "",
                "role": "",
                "company": "",
                "agreements": "",
                "joint_projects": "",
                "notes": item["notes"],
                "color": item["color"],
                "total_sent_cents": item["total_sent_cents"],
                "send_count": item["send_count"],
                "last_sent_at": item["last_sent_at"],
                "created_at": stamp,
                "updated_at": stamp,
            })

        event_bus.emit("treasury.contact.saved", {"id": item["id"]})
        return item

    def treasury_contact_delete(self, state: dict[str, Any], payload: dict[str, Any]) -> str:
        ensure_unified_state_defaults(state)
        tr = state["treasury"]
        contacts = tr.setdefault("contacts", [])
        cid = validate_short_text(payload.get("id"), "id", max_len=64)
        remaining = [c for c in contacts if c.get("id") != cid]
        unified = state.setdefault("contacts", [])
        u_remaining = [c for c in unified if c.get("id") != cid]
        if len(remaining) == len(contacts) and len(u_remaining) == len(unified):
            raise SecurityViolationError("NOT_FOUND", "Contacto no encontrado.")
        tr["contacts"] = remaining
        state["contacts"] = u_remaining
        event_bus.emit("treasury.contact.deleted", {"id": cid})
        return cid

    @staticmethod
    def _make_clean_treasury_profile_data(source_tr: dict[str, Any] | None) -> dict[str, Any]:
        """Construye un libro contable financiero limpio preservando shop global."""
        src = source_tr if isinstance(source_tr, dict) else {}
        default_acc_id = f"acc-{new_uuid()[:8]}"
        clean: dict[str, Any] = {
            "opening_balance_cents": 0,
            "monthly_budget_cents": 0,
            "finance_daily_xp_cap": int(src.get("finance_daily_xp_cap", 50) or 50),
            "experience_level": src.get("experience_level") or "medium",
            "tc_source": src.get("tc_source") or "blue",
            "account_view_mode": src.get("account_view_mode") or "cards",
            "category_view_mode": src.get("category_view_mode") or "visual",
            "layout_mode": src.get("layout_mode") or "bento",
            "sub_accounts": [
                {
                    "id": default_acc_id,
                    "name": "Cuenta principal",
                    "icon": "wallet",
                    "color": "#34D399",
                    "initial_cents": 0,
                }
            ],
            "category_budgets": {},
            "quick_presets": [],
            "recurring_items": [],
            "installments": [],
            "investments": [],
            "savings_goals": [],
            "contacts": [],
            "obligations": [],
            "transactions": [],
            "shop_items": copy.deepcopy(src.get("shop_items") if isinstance(src.get("shop_items"), list) else []),
            "redemptions": copy.deepcopy(src.get("redemptions") if isinstance(src.get("redemptions"), list) else []),
        }
        if isinstance(src.get("categories"), list):
            clean["categories"] = copy.deepcopy(src["categories"])
        ensure_treasury_v7_defaults(clean)
        return clean

    @staticmethod
    def _ensure_treasury_profiles(state: dict[str, Any]) -> dict[str, Any]:
        """Inicializa la estructura multi-perfil financiero con el perfil actual como base."""
        tr = state.get("treasury")
        if not isinstance(tr, dict):
            tr = {}
            state["treasury"] = tr
        ensure_treasury_v7_defaults(tr)

        tp = state.get("treasury_profiles")
        if not isinstance(tp, dict) or not isinstance(tp.get("items"), list) or len(tp["items"]) == 0:
            tp = {
                "active_id": "default",
                "items": [
                    {
                        "id": "default",
                        "name": "Mis Finanzas",
                        "icon": "wallet",
                        "color": "#34D399",
                        "is_default": True,
                        "data": copy.deepcopy(tr),
                    }
                ],
            }
            state["treasury_profiles"] = tp
            return tp

        active_id = str(tp.get("active_id") or "")
        if not any(isinstance(p, dict) and p.get("id") == active_id for p in tp["items"]):
            tp["active_id"] = str(tp["items"][0].get("id") or "default")
        for item in tp["items"]:
            if isinstance(item, dict) and isinstance(item.get("data"), dict):
                ensure_treasury_v7_defaults(item["data"])
        return tp

    def _sync_active_treasury_profile(self, state: dict[str, Any]) -> None:
        """Sincroniza el libro financiero activo dentro de su snapshot de perfil."""
        tp = state.get("treasury_profiles")
        if not isinstance(tp, dict) or not isinstance(tp.get("items"), list):
            return
        active_id = tp.get("active_id")
        tr = state.get("treasury")
        if not isinstance(tr, dict):
            return
        for item in tp["items"]:
            if isinstance(item, dict) and item.get("id") == active_id:
                item["data"] = copy.deepcopy(tr)
                break

    def treasury_profile_save(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        tp = self._ensure_treasury_profiles(state)
        self._sync_active_treasury_profile(state)
        raw_id = payload.get("id")
        name = validate_short_text(payload.get("name"), "profile.name", max_len=60)
        icon = validate_short_text(payload.get("icon") or "wallet", "profile.icon", max_len=24)
        color = validate_short_text(payload.get("color") or "#38BDF8", "profile.color", max_len=32)

        existing: dict[str, Any] | None = None
        if isinstance(raw_id, str) and raw_id.strip():
            clean_id = validate_short_text(raw_id, "profile.id", max_len=64)
            existing = next((p for p in tp["items"] if p.get("id") == clean_id), None)
            if existing is None:
                raise SecurityViolationError("NOT_FOUND", "Perfil financiero no encontrado.")

        if existing is not None:
            existing["name"] = name
            existing["icon"] = icon
            existing["color"] = color
            saved = existing
        else:
            if len(tp["items"]) >= 20:
                raise SecurityViolationError("LIMIT_EXCEEDED", "Máximo de 20 perfiles financieros alcanzado.")
            clone_from_active = bool(payload.get("clone_current", False))
            if clone_from_active:
                data = copy.deepcopy(state["treasury"])
            else:
                data = self._make_clean_treasury_profile_data(state["treasury"])
            new_id = f"prof-{new_uuid()[:8]}"
            saved = {
                "id": new_id,
                "name": name,
                "icon": icon,
                "color": color,
                "is_default": False,
                "data": data,
            }
            tp["items"].append(saved)
            if bool(payload.get("switch_to", True)):
                self.treasury_profile_switch(state, {"id": new_id})

        event_bus.emit("treasury.profile.saved", {"id": saved["id"]})
        return {"active_id": tp["active_id"], "saved_id": saved["id"]}

    def treasury_profile_switch(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        tp = self._ensure_treasury_profiles(state)
        target_id = validate_short_text(payload.get("id"), "profile.id", max_len=64)
        target = next((p for p in tp["items"] if p.get("id") == target_id), None)
        if target is None:
            raise SecurityViolationError("NOT_FOUND", "Perfil financiero no encontrado.")

        if tp["active_id"] == target_id:
            self._sync_active_treasury_profile(state)
            return {"active_id": tp["active_id"]}

        # Guardar cambios actuales en perfil saliente y preservar tienda RPG global
        self._sync_active_treasury_profile(state)
        curr_shop_items = copy.deepcopy(state["treasury"].get("shop_items", []))
        curr_redemptions = copy.deepcopy(state["treasury"].get("redemptions", []))

        next_data = copy.deepcopy(target.get("data") if isinstance(target.get("data"), dict) else self._make_clean_treasury_profile_data(state["treasury"]))
        ensure_treasury_v7_defaults(next_data)
        next_data["shop_items"] = curr_shop_items
        next_data["redemptions"] = curr_redemptions
        state["treasury"] = next_data
        tp["active_id"] = target_id
        target["data"] = copy.deepcopy(next_data)

        event_bus.emit("treasury.profile.switched", {"id": target_id})
        return {"active_id": target_id}

    def treasury_profile_delete(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        tp = self._ensure_treasury_profiles(state)
        target_id = validate_short_text(payload.get("id"), "profile.id", max_len=64)
        if len(tp["items"]) <= 1:
            raise SecurityViolationError("MIN_REQUIRED", "Debe quedar al menos un perfil financiero.")
        if not any(p.get("id") == target_id for p in tp["items"]):
            raise SecurityViolationError("NOT_FOUND", "Perfil financiero no encontrado.")

        if tp["active_id"] == target_id:
            fallback = next(p for p in tp["items"] if p.get("id") != target_id)
            self.treasury_profile_switch(state, {"id": fallback["id"]})

        tp["items"] = [p for p in tp["items"] if p.get("id") != target_id]
        if tp["items"] and not any(p.get("is_default") for p in tp["items"]):
            tp["items"][0]["is_default"] = True

        event_bus.emit("treasury.profile.deleted", {"id": target_id})
        return {"deleted_id": target_id, "active_id": tp["active_id"]}

    @staticmethod
    def _normalize_obligation_item(
        raw: dict[str, Any],
        *,
        existing: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        if existing is not None:
            oid = existing["id"]
        elif raw.get("id"):
            oid = validate_short_text(raw.get("id"), "obligation.id", max_len=64)
        else:
            oid = f"obl-{new_uuid()[:8]}"

        name = (
            validate_short_text(raw.get("name"), "obligation.name", max_len=120)
            if ("name" in raw or existing is None)
            else existing["name"]
        )
        valid_cats = set(OBLIGATION_CATEGORIES_ENUM)
        raw_cat = raw.get("category", existing.get("category", "servicio") if existing else "servicio")
        category = raw_cat if raw_cat in valid_cats else "servicio"

        raw_ed_sub = raw.get("education_subtype", existing.get("education_subtype") if existing else None)
        education_subtype = (
            raw_ed_sub if (category == "educacion" and raw_ed_sub in set(EDUCATION_SUBTYPES_ENUM)) else None
        )

        raw_cur_inst = raw.get("current_installment", existing.get("current_installment") if existing else None)
        raw_tot_inst = raw.get("total_installments", existing.get("total_installments") if existing else None)
        total_installments: int | None = None
        current_installment: int | None = None
        if raw_tot_inst not in (None, "", 0, "0"):
            try:
                ti = int(raw_tot_inst)
                if 1 <= ti <= 600:
                    total_installments = ti
                    ci = int(raw_cur_inst or 0)
                    current_installment = max(0, min(ti, ci))
            except (TypeError, ValueError):
                pass

        allowed_due_rules = {
            "day_of_month",
            "fixed_day",
            "nth_weekday",
            "nth_business_day",
            "business_days_before_eom",
            "last_business_day",
            "last_day",
            "exact_date",
            "business_day_1",
            "business_day_2",
            "business_day_3",
            "business_day_4",
            "business_day_5",
        }
        raw_ds = raw.get(
            "due_rule",
            raw.get("due_schedule_type", (existing.get("due_rule") or existing.get("due_schedule_type")) if existing else None),
        )
        due_schedule_type = raw_ds if raw_ds in allowed_due_rules else None
        raw_obl_wd = raw.get("weekday", existing.get("weekday") if existing else None)
        obl_weekday: int | None = None
        if raw_obl_wd is not None and not isinstance(raw_obl_wd, bool):
            try:
                wd_v = int(raw_obl_wd)
                if 0 <= wd_v <= 6:
                    obl_weekday = wd_v
            except (TypeError, ValueError):
                pass
        raw_obl_word = raw.get("week_ordinal", existing.get("week_ordinal") if existing else None)
        obl_week_ordinal: int | None = None
        if raw_obl_word is not None and not isinstance(raw_obl_word, bool):
            try:
                wo_v = int(raw_obl_word)
                if wo_v in {1, 2, 3, 4, -1}:
                    obl_week_ordinal = wo_v
            except (TypeError, ValueError):
                pass
        raw_bdo = raw.get(
            "due_business_ordinal",
            raw.get("business_day_ordinal", (existing.get("due_business_ordinal") or existing.get("business_day_ordinal")) if existing else None),
        )
        business_day_ordinal: int | None = None
        if due_schedule_type == "nth_business_day":
            try:
                business_day_ordinal = max(1, min(22, int(raw_bdo or 1)))
            except (TypeError, ValueError):
                business_day_ordinal = 1
        elif due_schedule_type == "business_days_before_eom":
            try:
                business_day_ordinal = max(1, min(15, int(raw_bdo or 1)))
            except (TypeError, ValueError):
                business_day_ordinal = 1
        elif isinstance(due_schedule_type, str) and due_schedule_type.startswith("business_day_"):
            try:
                business_day_ordinal = max(1, min(22, int(due_schedule_type.split("_")[-1])))
            except (TypeError, ValueError):
                business_day_ordinal = 1
        raw_wka = raw.get("weekend_adjust", existing.get("weekend_adjust") if existing else None)
        weekend_adjust = (
            raw_wka
            if raw_wka in {"none", "prev_business", "next_business", "prev_business_day", "next_business_day"}
            else None
        )

        is_overdue_once = bool(raw.get("is_overdue_once", existing.get("is_overdue_once", False) if existing else False))
        raw_overdue_ym = raw.get("overdue_period_ym", existing.get("overdue_period_ym") if existing else None)
        overdue_period_ym: str | None = None
        curr_ym_check = datetime.now().astimezone().strftime("%Y-%m")
        if is_overdue_once:
            if not raw_overdue_ym or not re.match(r"^\d{4}-\d{2}$", str(raw_overdue_ym).strip()):
                raise SecurityViolationError(
                    "INVALID_OVERDUE_PERIOD",
                    "Una boleta Adeudada debe indicar el período atrasado (YYYY-MM).",
                )
            overdue_period_ym = str(raw_overdue_ym).strip()
            if overdue_period_ym >= curr_ym_check:
                raise SecurityViolationError(
                    "INVALID_OVERDUE_PERIOD",
                    f"El período adeudado ({overdue_period_ym}) debe ser estrictamente anterior al mes actual ({curr_ym_check}).",
                )

        raw_card_id = raw.get("card_id", existing.get("card_id") if existing else None)
        card_id = validate_short_text(raw_card_id, "obligation.card_id", max_len=64) if raw_card_id else None

        raw_dd = raw.get("due_day", existing.get("due_day", 10) if existing else 10)
        if isinstance(raw_dd, bool) or not isinstance(raw_dd, (int, float)):
            raw_dd = 10
        due_day = max(1, min(31, int(raw_dd)))

        raw_due_date = raw.get("due_date", existing.get("due_date") if existing else None)
        if raw_due_date:
            due_date = validate_short_text(str(raw_due_date), "obligation.due_date", max_len=16)
        else:
            due_date = None

        raw_grace = raw.get("grace_days", existing.get("grace_days", 3) if existing else 3)
        if isinstance(raw_grace, bool) or raw_grace is None:
            grace_days = 3
        else:
            try:
                grace_days = max(0, min(30, int(raw_grace)))
            except (TypeError, ValueError):
                grace_days = 3

        amount_cents = (
            validate_cents(raw.get("amount_cents", 0), allow_zero=True, allow_negative=False)
            if ("amount_cents" in raw or existing is None)
            else int(existing.get("amount_cents", 0) or 0)
        )

        if "prev_amount_cents" in raw and raw["prev_amount_cents"] is not None:
            prev_amount_cents = validate_cents(raw["prev_amount_cents"], allow_zero=True, allow_negative=False)
        elif existing is not None and amount_cents != int(existing.get("amount_cents", 0) or 0):
            prev_amount_cents = int(existing.get("amount_cents", 0) or 0)
        else:
            prev_amount_cents = int(existing.get("prev_amount_cents", 0) or 0) if existing else 0

        raw_status = raw.get("status", existing.get("status", "pending") if existing else "pending")
        status = raw_status if raw_status in {"pending", "paid"} else "pending"

        curr_ym = datetime.now().astimezone().strftime("%Y-%m")
        if "paid_ym" in raw:
            paid_ym = validate_short_text(raw["paid_ym"], "obligation.paid_ym", max_len=16) if raw.get("paid_ym") else None
        elif status == "paid":
            paid_ym = (existing.get("paid_ym") if existing else None) or curr_ym
        else:
            paid_ym = None

        if "account_id" in raw:
            account_id = validate_short_text(raw["account_id"], "obligation.account_id", max_len=64) if raw.get("account_id") else None
        else:
            account_id = existing.get("account_id") if existing else None

        notes = (
            validate_short_text(raw.get("notes") or "", "obligation.notes", allow_empty=True, max_len=300)
            if "notes" in raw
            else (existing.get("notes", "") if existing else "")
        )

        apply_taxes = bool(raw.get("apply_taxes", existing.get("apply_taxes", False) if existing else False))
        raw_tax_lines = (
            raw.get("tax_lines")
            if "tax_lines" in raw
            else (existing.get("tax_lines", []) if existing else [])
        )
        tax_lines: list[dict[str, Any]] = []
        if isinstance(raw_tax_lines, list):
            for tl in raw_tax_lines[:16]:
                if not isinstance(tl, dict) or not str(tl.get("name") or "").strip():
                    continue
                rate_raw = tl.get("rate_pct", 0)
                if isinstance(rate_raw, bool) or not isinstance(rate_raw, (int, float)) or not math.isfinite(float(rate_raw)):
                    continue
                tax_lines.append(
                    {
                        "name": validate_short_text(tl.get("name"), "obligation.tax_line.name", max_len=80),
                        "rate_pct": round(max(0.0, min(500.0, float(rate_raw))), 4),
                    }
                )
        if tax_lines:
            tax_pct = round(min(500.0, sum(tl["rate_pct"] for tl in tax_lines)), 4)
        elif "tax_pct" in raw and raw["tax_pct"] is not None:
            tp_raw = raw["tax_pct"]
            tax_pct = (
                round(max(0.0, min(500.0, float(tp_raw))), 4)
                if not isinstance(tp_raw, bool) and isinstance(tp_raw, (int, float)) and math.isfinite(float(tp_raw))
                else 0.0
            )
        else:
            tax_pct = float(existing.get("tax_pct", 0.0) or 0.0) if existing else 0.0

        if "base_amount_cents" in raw and raw["base_amount_cents"] is not None:
            base_amount_cents = validate_cents(raw["base_amount_cents"], allow_zero=True, allow_negative=False)
            if "amount_cents" not in raw:
                mult = (1.0 + tax_pct / 100.0) if apply_taxes else 1.0
                amount_cents = validate_cents(int(round(base_amount_cents * mult)), allow_zero=True, allow_negative=False)
        elif existing is not None and "base_amount_cents" in existing:
            base_amount_cents = int(existing.get("base_amount_cents", 0) or 0)
            if "amount_cents" not in raw and ("apply_taxes" in raw or "tax_lines" in raw or "tax_pct" in raw):
                mult = (1.0 + tax_pct / 100.0) if apply_taxes else 1.0
                amount_cents = validate_cents(int(round(base_amount_cents * mult)), allow_zero=True, allow_negative=False)
        else:
            if apply_taxes and tax_pct > 0 and amount_cents > 0:
                base_amount_cents = int(round(amount_cents / (1.0 + tax_pct / 100.0)))
            else:
                base_amount_cents = amount_cents

        include_in_fixed = False if is_overdue_once else bool(raw.get("include_in_fixed", existing.get("include_in_fixed", True) if existing else True))
        if "terminated_after_ym" in raw:
            raw_term = raw.get("terminated_after_ym")
            if raw_term:
                term_s = validate_short_text(str(raw_term), "obligation.terminated_after_ym", max_len=16)
                if len(term_s) != 7 or term_s[4] != "-":
                    raise SecurityViolationError("INVALID_DATE", "terminated_after_ym debe tener formato YYYY-MM.")
                terminated_after_ym = term_s
            else:
                terminated_after_ym = None
        else:
            terminated_after_ym = existing.get("terminated_after_ym") if existing else None

        raw_hist = raw.get("history") if isinstance(raw.get("history"), list) else (existing.get("history", []) if existing else [])
        hist_map: dict[str, dict[str, Any]] = {}
        for item in raw_hist:
            if not isinstance(item, dict) or not item.get("ym"):
                continue
            ym_val = validate_short_text(str(item["ym"]), "obligation.history.ym", max_len=16)
            if len(ym_val) != 7 or ym_val[4] != "-":
                continue
            hist_map[ym_val] = {
                "ym": ym_val,
                "amount_cents": validate_cents(item.get("amount_cents", 0), allow_zero=True, allow_negative=False),
                "paid_at": validate_short_text(item["paid_at"], "obligation.history.paid_at", max_len=64) if item.get("paid_at") else None,
            }

        target_ym = (due_date[:7] if due_date and len(due_date) >= 7 else None) or paid_ym or curr_ym
        if amount_cents > 0 or target_ym in hist_map:
            prev_paid_at = hist_map.get(target_ym, {}).get("paid_at")
            hist_map[target_ym] = {
                "ym": target_ym,
                "amount_cents": amount_cents,
                "paid_at": (prev_paid_at or now_local_iso()) if status == "paid" else None,
            }
        history = [hist_map[k] for k in sorted(hist_map.keys())[-36:]]
        if len(history) >= 2 and "prev_amount_cents" not in raw:
            prev_amount_cents = int(history[-2].get("amount_cents", prev_amount_cents) or 0)

        if "fx_usd_cents" in raw or "fx_rate" in raw or "fx_tax_pct" in raw or "fx_payment_mode" in raw:
            fx_clean = {k: v for k, v in _normalize_fx_payment_fields(raw).items() if v is not None}
        elif existing:
            fx_clean = {
                k: existing[k]
                for k in ("fx_usd_cents", "fx_rate", "fx_tax_pct", "fx_payment_mode")
                if existing.get(k) is not None
            }
        else:
            fx_clean = {}

        tx_id = (
            validate_short_text(raw["tx_id"], "obligation.tx_id", max_len=64)
            if "tx_id" in raw and raw.get("tx_id")
            else (None if "tx_id" in raw else (existing.get("tx_id") if existing else None))
        )

        # Servicio compartido (tipo Vaquita / split-bill)
        is_shared = bool(raw.get("is_shared", existing.get("is_shared", False) if existing else False))
        raw_people = raw.get("shared_people", existing.get("shared_people", 2 if is_shared else 1) if existing else (2 if is_shared else 1))
        try:
            shared_people = int(raw_people)
        except (TypeError, ValueError):
            shared_people = 2 if is_shared else 1
        shared_people = max(2 if is_shared else 1, min(50, shared_people))

        raw_mode = str(
            raw.get("shared_payer_mode", existing.get("shared_payer_mode", "split_only_mine") if existing else "split_only_mine")
            or "split_only_mine"
        ).strip()
        shared_payer_mode = raw_mode if raw_mode in {"split_only_mine", "i_pay_collect_others"} else "split_only_mine"

        raw_parts = raw.get("shared_participants", existing.get("shared_participants", []) if existing else [])
        shared_participants: list[dict[str, Any]] = []
        if is_shared and isinstance(raw_parts, list):
            for p in raw_parts[:30]:
                if isinstance(p, dict):
                    p_name = str(p.get("name") or "").strip()[:60]
                    if p_name:
                        shared_participants.append({"name": p_name, "paid": bool(p.get("paid", False))})
                elif isinstance(p, str) and p.strip():
                    shared_participants.append({"name": p.strip()[:60], "paid": False})

        raw_linked_plat = raw.get(
            "linked_platform",
            existing.get("linked_platform") if existing else None,
        )
        linked_platform = str(raw_linked_plat or "").strip()[:80] or None
        raw_plat_id = raw.get(
            "platform_id",
            existing.get("platform_id") if existing else None,
        )
        platform_id = str(raw_plat_id or "").strip()[:64] or None

        raw_obl_ov = raw.get("month_overrides", existing.get("month_overrides") if existing else None)
        clean_obl_ov: dict[str, str] = {}
        if isinstance(raw_obl_ov, dict):
            for ov_k, ov_v in raw_obl_ov.items():
                ks, vs = str(ov_k or "").strip()[:7], str(ov_v or "").strip()[:10]
                if re.match(r"^\d{4}-\d{2}$", ks) and re.match(r"^\d{4}-\d{2}-\d{2}$", vs):
                    clean_obl_ov[ks] = vs
        raw_obl_skips = raw.get("skipped_months", existing.get("skipped_months") if existing else None)
        clean_obl_skips: list[str] = []
        if isinstance(raw_obl_skips, list):
            for sk in raw_obl_skips[-60:]:
                sks = str(sk or "").strip()[:7]
                if re.match(r"^\d{4}-\d{2}$", sks) and sks not in clean_obl_skips:
                    clean_obl_skips.append(sks)
        obl_conf_st = str(raw.get("confirmation_status", existing.get("confirmation_status", "") if existing else "") or "").strip().lower()

        return {
            "id": oid,
            "name": name,
            "category": category,
            **({"education_subtype": education_subtype} if education_subtype else {}),
            **({"current_installment": current_installment, "total_installments": total_installments} if total_installments is not None else {}),
            **({"due_schedule_type": due_schedule_type, "due_rule": due_schedule_type} if due_schedule_type else {}),
            **({"weekday": obl_weekday} if obl_weekday is not None else {}),
            **({"week_ordinal": obl_week_ordinal} if obl_week_ordinal is not None else {}),
            **({"business_day_ordinal": business_day_ordinal, "due_business_ordinal": business_day_ordinal} if business_day_ordinal is not None else {}),
            **({"weekend_adjust": weekend_adjust} if weekend_adjust else {}),
            **({"is_overdue_once": True, "overdue_period_ym": overdue_period_ym} if is_overdue_once else {"is_overdue_once": False}),
            **({"card_id": card_id} if card_id else {}),
            "due_day": due_day,
            "due_date": due_date,
            "grace_days": grace_days,
            "amount_cents": amount_cents,
            "prev_amount_cents": prev_amount_cents,
            "status": status,
            "paid_ym": paid_ym,
            "account_id": account_id,
            "notes": notes,
            "base_amount_cents": base_amount_cents,
            "apply_taxes": apply_taxes,
            "tax_pct": tax_pct,
            "tax_lines": tax_lines,
            "include_in_fixed": include_in_fixed,
            "terminated_after_ym": terminated_after_ym,
            "is_shared": is_shared,
            **({"shared_people": shared_people, "shared_payer_mode": shared_payer_mode, "shared_participants": shared_participants} if is_shared else {}),
            **({"tx_id": tx_id} if tx_id else {}),
            **({"linked_platform": linked_platform} if linked_platform else {}),
            **({"platform_id": platform_id} if platform_id else {}),
            **({"month_overrides": clean_obl_ov} if clean_obl_ov else {}),
            **({"skipped_months": clean_obl_skips} if clean_obl_skips else {}),
            **({"confirmation_status": obl_conf_st} if obl_conf_st in {"pending", "confirmed", "skipped"} else {}),
            **fx_clean,
            "history": history,
        }

    def _sync_obligation_payment_tx(
        self,
        state: dict[str, Any],
        item: dict[str, Any],
        *,
        target_ym: str | None = None,
    ) -> None:
        """Registra o revierte la salida real en el mes cuando una boleta pasa a Pagado o Pendiente."""
        tr = state["treasury"]
        txs = tr.setdefault("transactions", [])
        oid = item.get("id")
        if not oid:
            return
        paid_ym = (
            str(item.get("paid_ym") or "").strip()
            or str(target_ym or "").strip()
            or datetime.now().astimezone().strftime("%Y-%m")
        )
        linked_tx_id = item.get("tx_id")
        active_txs = [t for t in txs if t.get("deleted_at") is None]
        matched = next(
            (
                t
                for t in active_txs
                if str(t.get("date") or "").startswith(paid_ym)
                and (
                    (linked_tx_id and t.get("id") == linked_tx_id)
                    or t.get("obligation_id") == oid
                )
            ),
            None,
        )

        if item.get("status") == "paid" and int(item.get("amount_cents") or 0) > 0:
            due_date = str(item.get("due_date") or "").strip()
            curr_day = datetime.now().astimezone().strftime("%Y-%m-%d")
            if due_date and due_date.startswith(paid_ym):
                tx_date = due_date
            elif paid_ym == curr_day[:7]:
                tx_date = curr_day
            else:
                try:
                    y_i, m_i = int(paid_ym[:4]), int(paid_ym[5:7])
                    last_d = calendar.monthrange(y_i, m_i)[1]
                    d_i = max(1, min(last_d, int(item.get("due_day") or 10)))
                    tx_date = f"{y_i:04d}-{m_i:02d}-{d_i:02d}"
                except Exception:
                    tx_date = curr_day
            eff_tx_cents = int(item["amount_cents"])
            eff_concept = f"{item.get('name', 'Servicio')} (Imp./Serv.)"
            if item.get("is_shared") and item.get("shared_payer_mode") == "split_only_mine":
                s_people = max(2, int(item.get("shared_people") or 2))
                eff_tx_cents = max(1, int(round(eff_tx_cents / s_people)))
                eff_concept = f"{item.get('name', 'Servicio')} (Compartido 1/{s_people})"
            tx_payload: dict[str, Any] = {
                "kind": "expense",
                "amount_cents": eff_tx_cents,
                "category": "survival",
                "concept": eff_concept,
                "date": tx_date,
                "account_id": item.get("account_id"),
                "obligation_id": oid,
            }
            for fx_k in ("fx_usd_cents", "fx_rate", "fx_tax_pct", "fx_payment_mode"):
                if item.get(fx_k) is not None:
                    tx_payload[fx_k] = item[fx_k]
            if matched is not None:
                tx_payload["id"] = matched["id"]
                tx = self.treasury_save_tx(state, tx_payload)
            else:
                tx = self.treasury_save_tx(state, tx_payload)
            item["tx_id"] = tx["id"]
        else:
            if matched is not None:
                stamp = now_local_iso()
                matched["deleted_at"] = stamp
                self._touch(matched, stamp)
            item.pop("tx_id", None)

    def treasury_obligation_save(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        tr = state["treasury"]
        obligations = tr.setdefault("obligations", [])
        raw_ob = payload.get("obligation") if isinstance(payload.get("obligation"), dict) else payload
        if not isinstance(raw_ob, dict):
            raise SecurityViolationError("INVALID_OBLIGATION", "Datos de vencimiento/servicio inválidos.")

        raw_id = raw_ob.get("id")
        existing_idx: int | None = None
        if isinstance(raw_id, str) and raw_id.strip():
            clean_id = validate_short_text(raw_id, "obligation.id", max_len=64)
            existing_idx = next((idx for idx, o in enumerate(obligations) if o.get("id") == clean_id), None)

        if existing_idx is not None:
            item = self._normalize_obligation_item(raw_ob, existing=obligations[existing_idx])
            obligations[existing_idx] = item
        else:
            if len(obligations) >= 120:
                raise SecurityViolationError("LIMIT_EXCEEDED", "Máximo de 120 obligaciones/servicios alcanzado.")
            item = self._normalize_obligation_item(raw_ob, existing=None)
            obligations.append(item)

        if item.get("linked_platform") or item.get("platform_id"):
            plat_obj = self._ensure_shared_platform(
                state,
                item.get("linked_platform") or item.get("name") or "",
                platform_id=item.get("platform_id"),
            )
            if plat_obj:
                item["platform_id"] = plat_obj["id"]
                item["linked_platform"] = plat_obj["name"]

        self._sync_obligation_payment_tx(state, item)
        event_bus.emit("treasury.obligation.saved", {"id": item["id"]})
        return item

    def treasury_obligation_toggle(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        tr = state["treasury"]
        obligations = tr.setdefault("obligations", [])
        oid = validate_short_text(payload.get("id"), "id", max_len=64)
        idx = next((i for i, o in enumerate(obligations) if o.get("id") == oid), None)
        if idx is None:
            raise SecurityViolationError("NOT_FOUND", "Obligación o servicio no encontrado.")

        current = obligations[idx]
        curr_ym = str(payload.get("ym") or datetime.now().astimezone().strftime("%Y-%m")).strip()[:7]
        if not re.match(r"^\d{4}-\d{2}$", curr_ym):
            curr_ym = datetime.now().astimezone().strftime("%Y-%m")
        current_is_paid = (
            current.get("status") == "paid"
            and (not current.get("paid_ym") or current.get("paid_ym") == curr_ym)
        )
        next_status = payload.get("status")
        if next_status not in {"pending", "paid"}:
            next_status = "pending" if current_is_paid else "paid"
        toggle_patch: dict[str, Any] = {
            "status": next_status,
            "paid_ym": curr_ym if next_status == "paid" else None,
        }
        tot_i = current.get("total_installments")
        if isinstance(tot_i, int) and tot_i > 0:
            cur_i = int(current.get("current_installment") or 0)
            if next_status == "paid" and current.get("paid_ym") != curr_ym:
                toggle_patch["current_installment"] = min(tot_i, cur_i + 1)
            elif next_status == "pending" and current.get("paid_ym") == curr_ym and cur_i > 0:
                toggle_patch["current_installment"] = max(0, cur_i - 1)
        updated = self._normalize_obligation_item(
            toggle_patch,
            existing=current,
        )
        obligations[idx] = updated
        self._sync_obligation_payment_tx(state, updated, target_ym=curr_ym)
        event_bus.emit("treasury.obligation.toggled", {"id": oid, "status": next_status})
        return updated

    def treasury_obligation_delete(self, state: dict[str, Any], payload: dict[str, Any]) -> str:
        tr = state["treasury"]
        obligations = tr.setdefault("obligations", [])
        oid = validate_short_text(payload.get("id"), "id", max_len=64)
        remaining = [o for o in obligations if o.get("id") != oid]
        if len(remaining) == len(obligations):
            raise SecurityViolationError("NOT_FOUND", "Obligación o servicio no encontrado.")
        tr["obligations"] = remaining
        event_bus.emit("treasury.obligation.deleted", {"id": oid})
        return oid

    def treasury_recurring_sync(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        """Aplica automáticamente movimientos fijos semanales, quincenales o mensuales vencidos."""
        raw_today = payload.get("today")
        if raw_today:
            today_dt = _parse_iso_date(raw_today, "today")
        else:
            today_dt = datetime.now().astimezone().date()
        today_s = today_dt.isoformat()
        curr_ym = today_s[:7]

        tr = state["treasury"]
        recs = tr.setdefault("recurring_items", [])
        txs = tr.setdefault("transactions", [])
        active_txs = [t for t in txs if t.get("deleted_at") is None]
        existing_pairs = {
            (t.get("recurring_id"), t.get("date"))
            for t in active_txs
            if t.get("recurring_id") and t.get("date")
        }
        existing_months = {
            (t.get("recurring_id"), str(t.get("date", ""))[:7])
            for t in active_txs
            if t.get("recurring_id") and len(str(t.get("date", ""))) >= 7
        }

        created: list[dict[str, Any]] = []
        for rec in recs:
            if not isinstance(rec, dict) or not rec.get("auto_apply"):
                continue
            rid = str(rec.get("id") or "")
            if not rid:
                continue
            sched = rec.get("schedule_type", "day_of_month")
            skipped_set = {str(x) for x in (rec.get("skipped_dates") or []) if isinstance(x, str)}
            dates_to_post: list[str] = []

            if sched in {"daily", "weekly", "biweekly"}:
                step = 1 if sched == "daily" else (7 if sched == "weekly" else 14)
                last_d_s = rec.get("last_applied_date")
                start_d_s = rec.get("start_date")
                anchor: date
                if last_d_s:
                    try:
                        anchor = _parse_iso_date(last_d_s, "last_applied_date") + timedelta(days=step)
                    except SecurityViolationError:
                        anchor = today_dt
                elif start_d_s:
                    try:
                        anchor = _parse_iso_date(start_d_s, "start_date")
                    except SecurityViolationError:
                        anchor = today_dt
                elif sched == "daily":
                    anchor = today_dt
                else:
                    target_wd = int(rec.get("weekday", today_dt.weekday()) or 0) % 7
                    delta = (today_dt.weekday() - target_wd) % 7
                    anchor = today_dt - timedelta(days=delta)

                earliest = today_dt - timedelta(days=31 if sched == "daily" else 90)
                while anchor < earliest:
                    anchor += timedelta(days=step)
                cur = anchor
                guard = 0
                max_guard = 32 if sched == "daily" else 16
                while cur <= today_dt and guard < max_guard:
                    d_iso = cur.isoformat()
                    if d_iso in skipped_set:
                        rec["last_applied_date"] = d_iso
                    elif (rid, d_iso) not in existing_pairs:
                        dates_to_post.append(d_iso)
                    cur += timedelta(days=step)
                    guard += 1
            else:
                month_applies = True
                if sched in {"bimonthly", "quarterly", "yearly"}:
                    start_d_s = rec.get("start_date")
                    if start_d_s:
                        try:
                            sd_dt = _parse_iso_date(start_d_s, "start_date")
                            m_diff = (today_dt.year * 12 + today_dt.month) - (sd_dt.year * 12 + sd_dt.month)
                            step_m = 2 if sched == "bimonthly" else (3 if sched == "quarterly" else 12)
                            month_applies = m_diff >= 0 and (m_diff % step_m == 0)
                        except SecurityViolationError:
                            month_applies = True
                if month_applies and (rec.get("last_applied_month") or "") != curr_ym and (rid, curr_ym) not in existing_months:
                    custom_hols = set(tr.get("custom_holidays") or [])
                    d_iso = resolve_recurring_date_for_ym(rec, curr_ym, custom_hols)
                    if d_iso not in skipped_set and d_iso <= today_s and (rid, d_iso) not in existing_pairs:
                        dates_to_post.append(d_iso)

            for d_iso in dates_to_post:
                tx_payload: dict[str, Any] = {
                    "kind": rec.get("kind", "expense"),
                    "amount_cents": int(rec.get("amount_cents", 100) or 100),
                    "category": rec.get("category", "survival"),
                    "concept": rec.get("title", "Movimiento fijo"),
                    "date": d_iso,
                    "account_id": rec.get("account_id"),
                    "recurring_id": rid,
                    **({"income_class": rec["income_class"]} if rec.get("income_class") else {}),
                }
                for fx_k in ("fx_usd_cents", "fx_rate", "fx_tax_pct", "fx_payment_mode"):
                    if rec.get(fx_k) is not None:
                        tx_payload[fx_k] = rec[fx_k]
                tx = self.treasury_save_tx(state, tx_payload)
                created.append(tx)
                existing_pairs.add((rid, d_iso))
                existing_months.add((rid, d_iso[:7]))
                rec["last_applied_date"] = d_iso
                rec["last_applied_month"] = d_iso[:7]

        return {"created_count": len(created), "transactions": created}

    def treasury_recurring_skip_once(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        """Omite (o reactiva) una sola ocurrencia de un movimiento fijo u obligación sin eliminarlo ni pausar los siguientes."""
        rid = validate_short_text(payload.get("id"), "id", max_len=64)
        _parse_iso_date(payload.get("date"), "date")
        skip_date = str(payload["date"])
        skip_ym = skip_date[:7]
        skip_flag = bool(payload.get("skip", True))
        item_type = str(payload.get("item_type") or "").strip().lower()

        tr = state["treasury"]
        recs = tr.setdefault("recurring_items", [])
        obls = tr.setdefault("obligations", [])
        rec = None if item_type == "obligation" else next((r for r in recs if isinstance(r, dict) and r.get("id") == rid), None)

        if rec is None:
            obl = next((o for o in obls if isinstance(o, dict) and o.get("id") == rid), None)
            if obl is None:
                raise SecurityViolationError("NOT_FOUND", "Movimiento fijo u obligación no encontrado.")
            skips_ym = [str(x) for x in (obl.get("skipped_months") or []) if isinstance(x, str)]
            if skip_flag:
                if skip_ym not in skips_ym:
                    skips_ym.append(skip_ym)
                obl["skipped_months"] = sorted(set(skips_ym))[-60:]
                obl["confirmation_status"] = "skipped"
            else:
                skips_ym = [m for m in skips_ym if m != skip_ym]
                if skips_ym:
                    obl["skipped_months"] = skips_ym
                else:
                    obl.pop("skipped_months", None)
                obl["confirmation_status"] = "scheduled"
            event_bus.emit("treasury.recurring.skip_once", {"id": rid, "date": skip_date, "skip": skip_flag, "item_type": "obligation"})
            return {"obligation": obl, "voided_count": 0}

        skips = [str(x) for x in (rec.get("skipped_dates") or []) if isinstance(x, str)]
        voided_count = 0
        if skip_flag:
            if skip_date not in skips:
                skips.append(skip_date)
            skips = sorted(set(skips))[-60:]
            rec["skipped_dates"] = skips
            rec["confirmation_status"] = "skipped"
            # Si ya había sido aplicado automáticamente en esa fecha, anular ese movimiento puntual
            stamp = now_local_iso()
            for tx in tr.get("transactions", []):
                if (
                    tx.get("deleted_at") is None
                    and tx.get("recurring_id") == rid
                    and str(tx.get("date") or "") == skip_date
                ):
                    tx["deleted_at"] = stamp
                    self._touch(tx, stamp)
                    voided_count += 1
        else:
            skips = [d for d in skips if d != skip_date]
            if skips:
                rec["skipped_dates"] = skips
            else:
                rec.pop("skipped_dates", None)
            rec["confirmation_status"] = "scheduled"

        event_bus.emit("treasury.recurring.skip_once", {"id": rid, "date": skip_date, "skip": skip_flag})
        return {"recurring_item": rec, "voided_count": voided_count}

    def treasury_recurring_reschedule(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        """Reprograma el día de un ingreso/gasto fijo u obligación solo para este mes (month_overrides) o de forma habitual."""
        rid = validate_short_text(payload.get("id"), "id", max_len=64)
        new_date = str(payload.get("new_date") or "").strip()[:10]
        _parse_iso_date(new_date, "new_date")
        ym = str(payload.get("ym") or new_date[:7]).strip()[:7]
        if not re.fullmatch(r"\d{4}-\d{2}", ym):
            raise SecurityViolationError("INVALID_PAYLOAD", "Período YYYY-MM inválido.")
        scope = str(payload.get("scope") or "month_only").strip().lower()
        if scope not in {"month_only", "permanent"}:
            scope = "month_only"
        item_type = str(payload.get("item_type") or "").strip().lower()
        new_day = max(1, min(31, int(new_date[8:10])))

        tr = state["treasury"]
        target: dict[str, Any] | None = None
        resolved_type = ""
        if item_type != "obligation":
            target = next((r for r in tr.get("recurring_items", []) if isinstance(r, dict) and r.get("id") == rid), None)
            if target is not None:
                resolved_type = "recurring"
        if target is None:
            target = next((o for o in tr.get("obligations", []) if isinstance(o, dict) and o.get("id") == rid), None)
            if target is not None:
                resolved_type = "obligation"
        if target is None:
            raise SecurityViolationError("NOT_FOUND", "Ingreso/gasto fijo u obligación no encontrado.")

        if scope == "permanent":
            if resolved_type == "recurring":
                target["day_of_month"] = new_day
            else:
                target["due_day"] = new_day
            ov = target.get("month_overrides")
            if isinstance(ov, dict) and ym in ov:
                ov.pop(ym, None)
                if not ov:
                    target.pop("month_overrides", None)
        else:
            ov = dict(target.get("month_overrides") or {}) if isinstance(target.get("month_overrides"), dict) else {}
            ov[ym] = new_date
            if len(ov) > 60:
                for old_k in sorted(ov.keys())[:-60]:
                    ov.pop(old_k, None)
            target["month_overrides"] = ov

        target["confirmation_status"] = "scheduled"
        event_bus.emit("treasury.recurring.reschedule", {"id": rid, "item_type": resolved_type, "ym": ym, "new_date": new_date, "scope": scope})
        return {"item": target, "item_type": resolved_type, "ym": ym, "new_date": new_date, "scope": scope}

    def treasury_recurring_confirm(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        """Confirma un ingreso/gasto fijo u obligación en ventana de confirmación (con ajuste opcional del monto real) y registra en Movimientos."""
        rid = validate_short_text(payload.get("id"), "id", max_len=64)
        conf_date = str(payload.get("date") or today_local_str())[:10]
        _parse_iso_date(conf_date, "date")
        conf_ym = conf_date[:7]
        item_type = str(payload.get("item_type") or "").strip().lower()
        tr = state["treasury"]

        target: dict[str, Any] | None = None
        resolved_type = ""
        if item_type != "obligation":
            target = next((r for r in tr.get("recurring_items", []) if isinstance(r, dict) and r.get("id") == rid), None)
            if target is not None:
                resolved_type = "recurring"
        if target is None:
            target = next((o for o in tr.get("obligations", []) if isinstance(o, dict) and o.get("id") == rid), None)
            if target is not None:
                resolved_type = "obligation"
        if target is None:
            raise SecurityViolationError("NOT_FOUND", "Ítem pendiente no encontrado.")

        raw_amt = payload.get("amount_cents")
        if raw_amt is not None:
            amount_cents = validate_cents(raw_amt, allow_zero=False, allow_negative=False)
        else:
            amount_cents = int(target.get("amount_cents", 0) or 0)
        if amount_cents <= 0:
            raise SecurityViolationError("INVALID_AMOUNT", "El monto debe ser mayor a cero.")

        acc_id = str(payload.get("account_id") or target.get("account_id") or "").strip() or None
        if resolved_type == "recurring":
            tx_kind = "income" if str(target.get("kind") or "expense") == "income" else "expense"
            raw_cat = str(target.get("category") or ("salary" if tx_kind == "income" else "survival")).strip().lower()
            tx_cat = raw_cat if raw_cat in TX_CATEGORIES_ENUM else ("salary" if tx_kind == "income" else "survival")
            concept = str(target.get("title") or target.get("name") or "Movimiento fijo")[:120]
            tx_payload: dict[str, Any] = {
                "kind": tx_kind,
                "amount_cents": amount_cents,
                "category": tx_cat,
                "concept": concept,
                "date": conf_date,
                "recurring_id": rid,
            }
            if acc_id:
                tx_payload["account_id"] = acc_id
            tx = self.treasury_save_tx(state, tx_payload)
            target["last_applied_month"] = conf_ym
            target["last_applied_date"] = conf_date
            target["confirmation_status"] = "confirmed"
            return {"item": target, "item_type": "recurring", "transaction": tx}

        # Obligación / servicio (evitar duplicados si ya se pagó en conf_ym)
        existing_obl_tx = next(
            (
                t for t in tr.get("transactions", [])
                if isinstance(t, dict)
                and t.get("deleted_at") is None
                and t.get("obligation_id") == rid
                and str(t.get("date") or "").startswith(conf_ym)
            ),
            None,
        )
        if existing_obl_tx is not None and target.get("status") == "paid" and target.get("paid_ym") == conf_ym:
            return {"item": target, "item_type": "obligation", "transaction": existing_obl_tx, "already_paid": True}
        prev_amt = int(target.get("amount_cents", 0) or 0)
        if raw_amt is not None and amount_cents != prev_amt:
            if prev_amt > 0:
                target["prev_amount_cents"] = prev_amt
            target["amount_cents"] = amount_cents
        eff_tx_cents = amount_cents
        eff_concept = str(target.get("name") or "Servicio / Obligación")[:120]
        if target.get("is_shared") and target.get("shared_payer_mode") == "split_only_mine":
            s_people = max(2, int(target.get("shared_people") or 2))
            eff_tx_cents = max(1, int(round(amount_cents / s_people)))
            eff_concept = f"{eff_concept} (Compartido 1/{s_people})"[:120]
        tx_payload = {
            "kind": "expense",
            "amount_cents": eff_tx_cents,
            "category": "survival",
            "concept": eff_concept,
            "date": conf_date,
            "obligation_id": rid,
        }
        if acc_id:
            tx_payload["account_id"] = acc_id
        tx = self.treasury_save_tx(state, tx_payload)
        target["status"] = "paid"
        target["paid_ym"] = conf_ym
        target["confirmation_status"] = "confirmed"
        target["tx_id"] = tx["id"]
        return {"item": target, "item_type": "obligation", "transaction": tx}

    # ------------------------------------------------------------------
    # Importador Offline de Resúmenes Bancarios (plantillas, reglas, aplicación)
    # ------------------------------------------------------------------

    def treasury_bank_template_save(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        tr = state["treasury"]
        templates = tr.setdefault("bank_import_templates", [])
        raw = payload.get("template") if isinstance(payload.get("template"), dict) else payload
        if not isinstance(raw, dict):
            raise SecurityViolationError("INVALID_TEMPLATE", "Plantilla de banco inválida.")
        name = validate_short_text(raw.get("name"), "template.name", max_len=100)
        tid = str(raw.get("id") or "").strip()[:64] or f"btpl-{new_uuid()[:8]}"
        amount_mode = str(raw.get("amount_mode") or "single").strip()
        if amount_mode not in {"single", "debit_credit"}:
            amount_mode = "single"
        try:
            skip_rows = max(0, min(50, int(raw.get("skip_rows") or 0)))
        except (TypeError, ValueError):
            skip_rows = 0
        acc_id = str(raw.get("account_id") or "").strip()[:64] or None
        entry: dict[str, Any] = {
            "id": tid,
            "name": name,
            "delimiter": str(raw.get("delimiter") or "")[:8],
            "date_col": str(raw.get("date_col") or "").strip()[:80],
            "desc_col": str(raw.get("desc_col") or "").strip()[:80],
            "amount_col": str(raw.get("amount_col") or "").strip()[:80],
            "debit_col": str(raw.get("debit_col") or "").strip()[:80],
            "credit_col": str(raw.get("credit_col") or "").strip()[:80],
            "amount_mode": amount_mode,
            "date_format": str(raw.get("date_format") or "auto").strip()[:32],
            "skip_rows": skip_rows,
            "account_id": acc_id,
            "updated_at": now_local_iso(),
        }
        idx = next((i for i, t in enumerate(templates) if isinstance(t, dict) and t.get("id") == tid), None)
        if idx is not None:
            templates[idx] = entry
        else:
            if len(templates) >= 60:
                raise SecurityViolationError("LIMIT_EXCEEDED", "Máximo de 60 plantillas de bancos alcanzado.")
            templates.append(entry)
        return entry

    def treasury_bank_template_delete(self, state: dict[str, Any], payload: dict[str, Any]) -> str:
        tr = state["treasury"]
        tid = validate_short_text(payload.get("id"), "template.id", max_len=64)
        templates = tr.setdefault("bank_import_templates", [])
        tr["bank_import_templates"] = [t for t in templates if not (isinstance(t, dict) and t.get("id") == tid)]
        return tid

    def treasury_bank_rule_save(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        tr = state["treasury"]
        rules = tr.setdefault("categorization_rules", [])
        raw = payload.get("rule") if isinstance(payload.get("rule"), dict) else payload
        if not isinstance(raw, dict):
            raise SecurityViolationError("INVALID_RULE", "Regla automática inválida.")
        pattern = validate_short_text(raw.get("pattern"), "rule.pattern", max_len=120)
        category = str(raw.get("category") or "general").strip()
        if category not in set(TX_CATEGORIES_ENUM):
            raise SecurityViolationError("INVALID_CATEGORY", "Categoría inválida para la regla automática.")
        mtype = str(raw.get("match_type") or "contains").strip().lower()
        if mtype not in {"contains", "startswith", "regex"}:
            mtype = "contains"
        if mtype == "regex":
            try:
                re.compile(pattern)
            except re.error as exc:
                raise SecurityViolationError("INVALID_REGEX", f"Expresión regular inválida: {exc}") from exc
        kind_raw = raw.get("kind")
        kind = kind_raw if kind_raw in {"income", "expense", "any"} else "any"
        rid = str(raw.get("id") or "").strip()[:64] or f"brule-{new_uuid()[:8]}"
        entry: dict[str, Any] = {
            "id": rid,
            "pattern": pattern,
            "match_type": mtype,
            "category": category,
            "kind": kind,
            "active": bool(raw.get("active", True)),
        }
        idx = next((i for i, r in enumerate(rules) if isinstance(r, dict) and r.get("id") == rid), None)
        if idx is not None:
            rules[idx] = entry
        else:
            if len(rules) >= 200:
                raise SecurityViolationError("LIMIT_EXCEEDED", "Máximo de 200 reglas automáticas alcanzado.")
            rules.append(entry)
        return entry

    def treasury_bank_rule_delete(self, state: dict[str, Any], payload: dict[str, Any]) -> str:
        tr = state["treasury"]
        rid = validate_short_text(payload.get("id"), "rule.id", max_len=64)
        rules = tr.setdefault("categorization_rules", [])
        tr["categorization_rules"] = [r for r in rules if not (isinstance(r, dict) and r.get("id") == rid)]
        return rid

    def _compute_month_archive_snapshot(
        self,
        tr: dict[str, Any],
        ym: str,
        *,
        existing_notes: str = "",
        auto_archived: bool = False,
    ) -> dict[str, Any]:
        """Calcula una instantánea contable completa de un mes YYYY-MM sin eliminar ni mutar movimientos históricos."""
        ym_clean = str(ym or "").strip()[:7]
        if len(ym_clean) != 7 or ym_clean[4] != "-":
            raise SecurityViolationError("INVALID_MONTH", "Formato de mes inválido (esperado YYYY-MM).")
        cutoff_start = f"{ym_clean}-01"
        sub_accounts = tr.get("sub_accounts") if isinstance(tr.get("sub_accounts"), list) else []
        if not sub_accounts:
            sub_accounts = [
                {"id": "Banco", "initial_cents": int(tr.get("opening_balance_cents") or 0)},
                {"id": "Efectivo", "initial_cents": 0},
                {"id": "Ahorro", "initial_cents": 0},
            ]
        default_acc_id = str(sub_accounts[0].get("id") or "Banco")
        acc_opening: dict[str, int] = {}
        for acc in sub_accounts:
            if isinstance(acc, dict) and acc.get("id"):
                acc_opening[str(acc["id"])] = int(acc.get("initial_cents") or 0)

        all_tx = [t for t in (tr.get("transactions") or []) if isinstance(t, dict) and not t.get("deleted_at")]
        # 1) Arrastre de saldo inicial al 1° del mes (todas las transacciones anteriores a YYYY-MM-01)
        for tx in all_tx:
            tx_date = str(tx.get("date") or "")[:10]
            if not tx_date or tx_date >= cutoff_start:
                continue
            amt = int(tx.get("amount_cents") or 0)
            acc_id = str(tx.get("account_id") or default_acc_id)
            kind = str(tx.get("kind") or "expense")
            if kind == "transfer":
                acc_opening[acc_id] = acc_opening.get(acc_id, 0) - amt
                tgt = str(tx.get("target_account_id") or "").strip()
                if tgt:
                    acc_opening[tgt] = acc_opening.get(tgt, 0) + amt
            elif kind == "income":
                acc_opening[acc_id] = acc_opening.get(acc_id, 0) + amt
            else:
                acc_opening[acc_id] = acc_opening.get(acc_id, 0) - amt

        # 2) Movimientos propios del mes YYYY-MM
        acc_closing = dict(acc_opening)
        income_cents = 0
        expense_cents = 0
        tx_count = 0
        cat_totals: dict[str, int] = {}
        for tx in all_tx:
            tx_date = str(tx.get("date") or "")
            if not tx_date.startswith(ym_clean):
                continue
            tx_count += 1
            amt = max(0, int(tx.get("amount_cents") or 0))
            acc_id = str(tx.get("account_id") or default_acc_id)
            kind = str(tx.get("kind") or "expense")
            if kind == "transfer":
                acc_closing[acc_id] = acc_closing.get(acc_id, 0) - amt
                tgt = str(tx.get("target_account_id") or "").strip()
                if tgt:
                    acc_closing[tgt] = acc_closing.get(tgt, 0) + amt
            elif kind == "income":
                income_cents += amt
                acc_closing[acc_id] = acc_closing.get(acc_id, 0) + amt
            else:
                expense_cents += amt
                acc_closing[acc_id] = acc_closing.get(acc_id, 0) - amt
                cat_key = str(tx.get("custom_category") or tx.get("category") or "general").strip()[:64] or "general"
                cat_totals[cat_key] = cat_totals.get(cat_key, 0) + amt

        opening_total = sum(acc_opening.values())
        closing_total = sum(acc_closing.values())
        net_cents = income_cents - expense_cents
        savings_rate = int(round((net_cents / income_cents) * 100)) if income_cents > 0 else 0
        savings_rate = max(-1000, min(1000, savings_rate))
        top_cats = [
            {"id": k, "name": k, "total_cents": v}
            for k, v in sorted(cat_totals.items(), key=lambda kv: kv[1], reverse=True)[:8]
        ]
        return {
            "ym": ym_clean,
            "closed_at": datetime.now().isoformat(timespec="seconds"),
            "opening_balance_cents": opening_total,
            "closing_balance_cents": closing_total,
            "income_cents": income_cents,
            "expense_cents": expense_cents,
            "net_cents": net_cents,
            "savings_rate": savings_rate,
            "tx_count": tx_count,
            "account_opening": acc_opening,
            "account_closing": acc_closing,
            "top_categories": top_cats,
            "notes": str(existing_notes or "")[:2000],
            "auto_archived": bool(auto_archived),
        }

    def treasury_month_archive(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        """Guarda o actualiza el snapshot de un mes YYYY-MM en treasury.monthly_archives sin borrar datos previos."""
        tr = state["treasury"]
        ym = validate_short_text(payload.get("ym"), "month.ym", max_len=7)
        archives = tr.setdefault("monthly_archives", [])
        if not isinstance(archives, list):
            archives = []
            tr["monthly_archives"] = archives
        existing = next((a for a in archives if isinstance(a, dict) and a.get("ym") == ym), None)
        notes = payload.get("notes")
        if notes is None:
            notes = str((existing or {}).get("notes") or "")
        else:
            notes = str(notes)[:2000]
        snap = self._compute_month_archive_snapshot(
            tr,
            ym,
            existing_notes=notes,
            auto_archived=bool(payload.get("auto_archived", False)),
        )
        new_list = [a for a in archives if not (isinstance(a, dict) and a.get("ym") == ym)]
        new_list.append(snap)
        new_list.sort(key=lambda x: str(x.get("ym") or ""), reverse=True)
        tr["monthly_archives"] = new_list[:240]
        return snap

    def treasury_month_rollover(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        """Archiva automáticamente los meses anteriores al ingresar a un nuevo mes y calcula el saldo inicial de arrastre."""
        tr = state["treasury"]
        target_ym = str(payload.get("target_ym") or "").strip()[:7]
        if len(target_ym) != 7 or target_ym[4] != "-":
            target_ym = date.today().strftime("%Y-%m")
        refresh_previous = bool(payload.get("refresh_previous", False))
        archives = tr.setdefault("monthly_archives", [])
        if not isinstance(archives, list):
            archives = []
            tr["monthly_archives"] = archives
        by_ym = {str(a.get("ym")): a for a in archives if isinstance(a, dict) and a.get("ym")}

        tx_months = sorted({
            str(tx.get("date") or "")[:7]
            for tx in (tr.get("transactions") or [])
            if isinstance(tx, dict) and not tx.get("deleted_at") and len(str(tx.get("date") or "")) >= 7
        })
        past_months = [m for m in tx_months if m < target_ym]
        archived_now: list[str] = []
        for idx, m in enumerate(past_months):
            is_latest_past = idx == len(past_months) - 1
            if m not in by_ym or (refresh_previous and is_latest_past):
                existing_notes = str((by_ym.get(m) or {}).get("notes") or "")
                snap = self._compute_month_archive_snapshot(
                    tr,
                    m,
                    existing_notes=existing_notes,
                    auto_archived=True,
                )
                by_ym[m] = snap
                archived_now.append(m)

        sorted_archives = sorted(by_ym.values(), key=lambda x: str(x.get("ym") or ""), reverse=True)
        if sorted_archives:
            tr["monthly_archives"] = sorted_archives[:240]
        tr["active_month"] = target_ym
        current_preview = self._compute_month_archive_snapshot(tr, target_ym, auto_archived=False)
        return {
            "active_month": target_ym,
            "archived_months": archived_now,
            "opening_balance_cents": current_preview["opening_balance_cents"],
            "account_opening": current_preview["account_opening"],
        }

    def treasury_month_update_note(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        """Actualiza la nota personal de un mes archivado (creando su snapshot si todavía no estaba guardado)."""
        tr = state["treasury"]
        ym = validate_short_text(payload.get("ym"), "month.ym", max_len=7)
        notes = str(payload.get("notes") or "")[:2000]
        return self.treasury_month_archive(state, {"ym": ym, "notes": notes, "auto_archived": False})

    def treasury_bank_import_apply(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        """Aplica en lote los movimientos seleccionados desde la vista previa del resumen bancario."""
        rows = payload.get("rows")
        if not isinstance(rows, list) or not rows:
            raise SecurityViolationError("EMPTY_IMPORT", "No hay movimientos seleccionados para importar.")
        if len(rows) > 2500:
            raise SecurityViolationError("LIMIT_EXCEEDED", "Máximo de 2500 filas por importación.")

        default_acc = str(payload.get("account_id") or "").strip()[:64] or None
        skip_duplicates = bool(payload.get("skip_duplicates", True))
        tr = state["treasury"]
        existing_pairs: set[tuple[str, int, str, str]] = {
            (
                str(t.get("date") or "")[:10],
                abs(int(t.get("amount_cents") or 0)),
                str(t.get("kind") or "expense"),
                str(t.get("concept") or "").strip().lower()[:60],
            )
            for t in (tr.get("transactions") or [])
            if isinstance(t, dict) and not t.get("deleted_at")
        }

        created_ids: list[str] = []
        skipped_dups = 0
        valid_cats = set(TX_CATEGORIES_ENUM)
        for row in rows:
            if not isinstance(row, dict):
                continue
            if row.get("selected") is False:
                continue
            d_iso = str(row.get("date") or "").strip()[:10]
            _parse_iso_date(d_iso, "import.date")
            kind = "income" if str(row.get("kind") or "expense") == "income" else "expense"
            amt = validate_cents(int(row.get("amount_cents") or 0), allow_zero=False, allow_negative=False)
            concept = validate_short_text(row.get("concept") or "Movimiento importado", "import.concept", max_len=160)
            key = (d_iso, amt, kind, concept.strip().lower()[:60])
            if skip_duplicates and key in existing_pairs:
                skipped_dups += 1
                continue
            cat = str(row.get("category") or "general").strip()
            if cat not in valid_cats:
                cat = "general"
            acc_id = str(row.get("account_id") or default_acc or "").strip()[:64] or None
            tx_payload: dict[str, Any] = {
                "kind": kind,
                "amount_cents": amt,
                "category": cat,
                "concept": concept,
                "date": d_iso,
            }
            if acc_id:
                tx_payload["account_id"] = acc_id
            tx = self.treasury_save_tx(state, tx_payload)
            created_ids.append(tx["id"])
            existing_pairs.add(key)

        return {
            "imported_count": len(created_ids),
            "skipped_duplicates": skipped_dups,
            "created_ids": created_ids,
        }

    # ------------------------------------------------------------------
    # Bóveda Documental y Garantías (`state["vault_documents"]`)
    # ------------------------------------------------------------------

    def vault_doc_save(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        ensure_unified_state_defaults(state)
        docs = state.setdefault("vault_documents", [])
        raw = payload.get("document") if isinstance(payload.get("document"), dict) else payload
        if not isinstance(raw, dict):
            raise SecurityViolationError("INVALID_VAULT_DOC", "Ficha documental inválida.")

        title = validate_short_text(raw.get("title"), "vault_doc.title", max_len=160)
        category = str(raw.get("category") or "Otro").strip()
        if category not in set(VAULT_DOC_CATEGORIES_ENUM):
            raise SecurityViolationError("INVALID_CATEGORY", "Categoría documental inválida.")
        doc_number = validate_short_text(raw.get("doc_number") or "", "vault_doc.doc_number", allow_empty=True, max_len=120)
        issued_at = self._clean_due_date(raw.get("issued_at")) or ""
        expires_at = self._clean_due_date(raw.get("expires_at")) or ""
        notes = validate_long_text(raw.get("notes") or "", "vault_doc.notes", max_len=2000)

        att_rel_raw = str(raw.get("attachment_rel") or "").replace("\\", "/").strip()
        att_rel: str | None = None
        if att_rel_raw:
            if not att_rel_raw.startswith("vault_docs/") or ".." in att_rel_raw:
                raise SecurityViolationError("INVALID_PATH", "Ruta de adjunto documental inválida.")
            att_rel = att_rel_raw[:240]
        att_name = str(raw.get("attachment_name") or "").strip()[:180] or None
        att_mime = str(raw.get("attachment_mime") or "").strip()[:60] or None
        linked_stock_id = str(raw.get("linked_stock_id") or "").strip()[:64] or None
        linked_cv_item_id = str(raw.get("linked_cv_item_id") or "").strip()[:64] or None

        stamp = now_local_iso()
        raw_id = str(raw.get("id") or "").strip()[:64]
        existing_idx = next((i for i, d in enumerate(docs) if isinstance(d, dict) and d.get("id") == raw_id), None) if raw_id else None

        entry: dict[str, Any] = {
            "id": raw_id if existing_idx is not None else f"vdoc-{new_uuid()[:8]}",
            "title": title,
            "category": category,
            "doc_number": doc_number,
            "issued_at": issued_at,
            "expires_at": expires_at,
            "notes": notes,
            "attachment_rel": att_rel,
            "attachment_name": att_name if att_rel else None,
            "attachment_mime": att_mime if att_rel else None,
            "linked_stock_id": linked_stock_id,
            "linked_cv_item_id": linked_cv_item_id,
            "created_at": str(docs[existing_idx].get("created_at") or stamp) if existing_idx is not None else stamp,
            "updated_at": stamp,
        }
        if existing_idx is not None:
            docs[existing_idx] = entry
        else:
            if len(docs) >= 500:
                raise SecurityViolationError("LIMIT_EXCEEDED", "Máximo de 500 documentos en la Bóveda alcanzado.")
            docs.append(entry)
        event_bus.emit("vault.doc.saved", {"id": entry["id"], "category": category})
        return entry

    def vault_doc_delete(self, state: dict[str, Any], payload: dict[str, Any]) -> str:
        ensure_unified_state_defaults(state)
        did = validate_short_text(payload.get("id"), "vault_doc.id", max_len=64)
        docs = state.setdefault("vault_documents", [])
        state["vault_documents"] = [d for d in docs if not (isinstance(d, dict) and d.get("id") == did)]
        event_bus.emit("vault.doc.deleted", {"id": did})
        return did

    # ------------------------------------------------------------------
    # Sinergia: Hábitos alimentados automáticamente (Entretenimiento / Pomodoro / Strata)
    # ------------------------------------------------------------------

    def evaluate_habit_triggers(self, state: dict[str, Any], payload: dict[str, Any]) -> list[dict[str, Any]]:
        """Evalúa disparadores automáticos en hábitos activos y tilda hoy los que alcancen su meta."""
        source = str(payload.get("source") or "").strip().lower()
        if source not in {"entertainment", "pomodoro", "strata"}:
            return []
        ev_cat = str(payload.get("category") or "").strip().lower()
        try:
            ev_val = int(round(float(payload.get("value") or 1)))
        except (TypeError, ValueError):
            ev_val = 1

        today_s = datetime.now().astimezone().strftime("%Y-%m-%d")
        triggered: list[dict[str, Any]] = []
        for task in state.get("tasks") or []:
            if not isinstance(task, dict) or task.get("deleted_at") is not None:
                continue
            if task.get("category") != "habit":
                continue
            trig = task.get("auto_trigger")
            if not isinstance(trig, dict) or not trig.get("enabled"):
                continue
            if str(trig.get("source") or "").lower() != source:
                continue
            if str(task.get("completed_cycle") or "") == today_s:
                continue
            req_cat = str(trig.get("category") or "").strip().lower()
            if source == "entertainment" and req_cat and req_cat not in {"all", "any", "todas"}:
                if ev_cat != req_cat:
                    continue
            threshold = max(1, int(trig.get("threshold") or 1))
            if ev_val >= threshold:
                try:
                    updated = self.toggle_task(state, {"id": task["id"], "completed": True})
                    triggered.append(
                        {
                            "id": updated["id"],
                            "title": updated["title"],
                            "habit_count": int(updated.get("habit_count") or 0),
                            "source": source,
                        }
                    )
                except SecurityViolationError:
                    continue
        return triggered

    def shop_save_item(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        items = state["treasury"]["shop_items"]
        active_items = [i for i in items if i.get("deleted_at") is None]
        item_id = payload.get("id")
        title = validate_short_text(payload.get("title"), "title", max_len=200)
        desc = validate_long_text(payload.get("description", ""), "description", max_len=500)
        cost = payload.get("cost_credits")
        if isinstance(cost, bool) or not isinstance(cost, int) or not (1 <= cost <= 1_000_000):
            raise SecurityViolationError("INVALID_COST", "El costo en créditos debe ser un entero positivo.")

        if not item_id:
            if len(active_items) >= 190:
                raise SecurityViolationError("LIMIT_EXCEEDED", "Catálogo de tienda lleno.")
            created = {
                "id": new_uuid(),
                "title": title,
                "description": desc,
                "cost_credits": cost,
                **make_sync_fields(state["origin_device_id"]),
            }
            items.append(created)
            return created

        existing = next((i for i in active_items if i["id"] == item_id), None)
        if not existing:
            raise SecurityViolationError("NOT_FOUND", "Suministro no encontrado.")
        existing["title"] = title
        existing["description"] = desc
        existing["cost_credits"] = cost
        self._touch(existing)
        return existing

    def shop_delete_item(self, state: dict[str, Any], payload: dict[str, Any]) -> None:
        iid = validate_short_text(payload.get("id"), "id", max_len=64)
        existing = next(
            (i for i in state["treasury"]["shop_items"] if i["id"] == iid and i.get("deleted_at") is None),
            None,
        )
        if not existing:
            raise SecurityViolationError("NOT_FOUND", "Suministro no encontrado.")
        existing["deleted_at"] = now_local_iso()
        self._touch(existing, existing["deleted_at"])

    def shop_redeem(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        iid = validate_short_text(payload.get("id"), "id", max_len=64)
        item = next(
            (i for i in state["treasury"]["shop_items"] if i["id"] == iid and i.get("deleted_at") is None),
            None,
        )
        if not item:
            raise SecurityViolationError("NOT_FOUND", "Suministro no encontrado.")

        econ = compute_economy(state)
        cost = int(item["cost_credits"])
        if econ["credits"] < cost:
            raise SecurityViolationError(
                "INSUFFICIENT_CREDITS",
                f"Créditos insuficientes ({econ['credits']} disponibles, requiere {cost}).",
            )

        stamp = now_local_iso()
        red_id = new_uuid()
        led = self._append_ledger(
            state,
            event_type="shop.redeemed",
            ref_id=item["id"],
            cycle_key=f"redemption:{red_id}",
            xp=0,
            credits=-cost,
            attribute=None,
            now_iso=stamp,
        )
        redemption = {
            "id": red_id,
            "shop_item_id": item["id"],
            "title": item["title"],
            "cost_credits": cost,
            "redeemed_at": stamp,
            "ledger_event_id": led["id"],
            **make_sync_fields(state["origin_device_id"], stamp),
        }
        state["treasury"]["redemptions"].append(redemption)
        event_bus.emit("shop.redeemed", {"id": red_id, "cost": cost})
        return redemption

    # --- Módulo 04: Codex Database ---

    @staticmethod
    def _apply_codex_schema_fields(codex: dict[str, Any], payload: dict[str, Any]) -> None:
        if "schema_preset" in payload:
            sp = payload["schema_preset"]
            codex["schema_preset"] = validate_short_text(sp, "schema_preset", max_len=60) if sp else None
        if "categories" in payload:
            raw_cats = payload["categories"]
            if not isinstance(raw_cats, list) or len(raw_cats) > 30:
                raise SecurityViolationError("INVALID_CATEGORIES", "Categorías de Wiki inválidas (máx 30).")
            codex["categories"] = [
                validate_short_text(c, "category", max_len=60) for c in raw_cats if str(c).strip()
            ]
        if "custom_fields" in payload:
            raw_cf = payload["custom_fields"]
            if not isinstance(raw_cf, list) or len(raw_cf) > 30:
                raise SecurityViolationError("INVALID_FIELDS", "Campos personalizados inválidos (máx 30).")
            clean_cf = []
            for f in raw_cf:
                if not isinstance(f, dict) or not str(f.get("label", "")).strip():
                    continue
                lbl = validate_short_text(f["label"], "field.label", max_len=80)
                key = validate_short_text(f.get("key") or lbl.lower().replace(" ", "_"), "field.key", max_len=80)
                dval = validate_short_text(f.get("default_value", ""), "field.default", allow_empty=True, max_len=200)
                clean_cf.append({"key": key, "label": lbl, "default_value": dval})
            codex["custom_fields"] = clean_cf

    def codex_manage(self, payload: dict[str, Any]) -> dict[str, Any]:
        op = validate_short_text(payload.get("op"), "op", max_len=32)
        cfg = self.storage.load_config()
        dev_id = cfg["origin_device_id"]

        if op == "select":
            slug = sanitize_codex_slug(payload.get("slug"))
            loaded = self.storage.load_codex(slug)
            cfg["active_codex_slug"] = slug
            self.storage.save_config(cfg)
            return {"codex": loaded, "codex_list": self.storage.list_codexes(), "config": cfg}

        if op == "create":
            title = validate_short_text(payload.get("title"), "title", max_len=200)
            slug = sanitize_codex_slug(payload.get("slug"))
            desc = validate_long_text(payload.get("description", ""), "description", max_len=2000)
            existing_slugs = {c["slug"] for c in self.storage.list_codexes()}
            if slug in existing_slugs:
                raise SecurityViolationError("DUPLICATE_SLUG", "Ya existe un códice con ese identificador.")
            new_codex: dict[str, Any] = {
                "schema_version": SCHEMA_VERSION,
                "encryption": {"enabled": False, "kdf": None, "version": 0},
                "id": new_uuid(),
                "slug": slug,
                "title": title,
                "description": desc,
                "eras": ["ERA-01 // Inicial"],
                "entities": [],
                **make_sync_fields(dev_id),
            }
            self._apply_codex_schema_fields(new_codex, payload)
            self.storage.save_codex(slug, new_codex, major=True)
            cfg["active_codex_slug"] = slug
            self.storage.save_config(cfg)
            return {
                "codex": self.storage.load_codex(slug),
                "codex_list": self.storage.list_codexes(),
                "config": cfg,
            }

        if op == "update_schema":
            slug = sanitize_codex_slug(payload.get("slug", cfg["active_codex_slug"]))
            codex = self.storage.load_codex(slug)
            self._apply_codex_schema_fields(codex, payload)
            self.storage.save_codex(slug, codex)
            return {
                "codex": self.storage.load_codex(slug),
                "codex_list": self.storage.list_codexes(),
                "config": cfg,
            }

        if op == "save_positions":
            slug = sanitize_codex_slug(payload.get("slug", cfg["active_codex_slug"]))
            codex = self.storage.load_codex(slug)
            raw_pos = payload.get("node_positions")
            if not isinstance(raw_pos, dict) or len(raw_pos) > 5000:
                raise SecurityViolationError("INVALID_POSITIONS", "Posiciones de grafo inválidas.")
            clean_pos = {}
            for eid, pt in raw_pos.items():
                if isinstance(pt, dict) and "x" in pt and "y" in pt:
                    clean_pos[validate_short_text(eid, "eid", max_len=64)] = {
                        "x": max(-20000.0, min(20000.0, round(float(pt["x"]), 1))),
                        "y": max(-20000.0, min(20000.0, round(float(pt["y"]), 1))),
                    }
            codex["node_positions"] = clean_pos
            self.storage.save_codex(slug, codex)
            return {
                "codex": self.storage.load_codex(slug),
                "codex_list": self.storage.list_codexes(),
                "config": cfg,
            }

        if op == "rename":
            slug = sanitize_codex_slug(payload.get("slug", cfg["active_codex_slug"]))
            codex = self.storage.load_codex(slug)
            codex["title"] = validate_short_text(payload.get("title"), "title", max_len=200)
            if "description" in payload:
                codex["description"] = validate_long_text(payload["description"], "description", max_len=2000)
            if "eras" in payload:
                raw_eras = payload["eras"]
                if not isinstance(raw_eras, list) or len(raw_eras) > 50:
                    raise SecurityViolationError("INVALID_ERAS", "Lista de etapas cronológicas inválida.")
                codex["eras"] = [
                    validate_short_text(e, "era", max_len=100) for e in raw_eras if str(e).strip()
                ]
            self.storage.save_codex(slug, codex)
            return {
                "codex": self.storage.load_codex(slug),
                "codex_list": self.storage.list_codexes(),
                "config": cfg,
            }

        if op == "duplicate":
            src_slug = sanitize_codex_slug(payload.get("slug", cfg["active_codex_slug"]))
            new_slug = sanitize_codex_slug(payload.get("new_slug"))
            existing_slugs = {c["slug"] for c in self.storage.list_codexes()}
            if new_slug in existing_slugs:
                raise SecurityViolationError("DUPLICATE_SLUG", "Ya existe un códice con ese identificador.")
            src = self.storage.load_codex(src_slug)
            dup = copy.deepcopy(src)
            dup["id"] = new_uuid()
            dup["slug"] = new_slug
            dup["title"] = f"{src['title'][:180]} (COPIA)"
            dup.update(make_sync_fields(dev_id))
            self.storage.save_codex(new_slug, dup, major=True)
            cfg["active_codex_slug"] = new_slug
            self.storage.save_config(cfg)
            return {
                "codex": self.storage.load_codex(new_slug),
                "codex_list": self.storage.list_codexes(),
                "config": cfg,
            }

        if op == "delete":
            slug = sanitize_codex_slug(payload.get("slug"))
            self.storage.delete_codex(slug)
            remaining = self.storage.list_codexes()
            cfg["active_codex_slug"] = remaining[0]["slug"]
            self.storage.save_config(cfg)
            return {
                "codex": self.storage.load_codex(cfg["active_codex_slug"]),
                "codex_list": remaining,
                "config": cfg,
            }

        raise SecurityViolationError("UNKNOWN_CODEX_OP", "Operación de códice desconocida.")

    def codex_save_entity(self, payload: dict[str, Any]) -> dict[str, Any]:
        cfg = self.storage.load_config()
        slug = sanitize_codex_slug(payload.get("codex_slug", cfg["active_codex_slug"]))
        codex = self.storage.load_codex(slug)
        active_entities = [e for e in codex["entities"] if e.get("deleted_at") is None]

        ent_data = payload.get("entity")
        if not isinstance(ent_data, dict):
            raise SecurityViolationError("INVALID_ENTITY", "Datos de ficha inválidos.")

        ent_id = ent_data.get("id")
        is_new = not ent_id or not any(e["id"] == ent_id for e in active_entities)

        if is_new:
            if len(active_entities) >= MAX_CODEX_ENTITIES:
                raise SecurityViolationError(
                    "ENTITY_LIMIT_EXCEEDED",
                    f"Máximo de {MAX_CODEX_ENTITIES} fichas por códice.",
                )
            ent_id = ent_id if is_valid_uuid(ent_id) else new_uuid()
            target = {
                "id": ent_id,
                "code": f"ENT-{len(active_entities) + 1:02d}",
                "type": "character",
                "name": "Nueva Ficha",
                "subtitle": "",
                "era": "",
                "faction_id": None,
                "portrait": "",
                "tabs": {"summary": "", "history": "", "classified": ""},
                "attributes": [],
                "stats": [],
                "relations": [],
                **make_sync_fields(cfg["origin_device_id"]),
            }
        else:
            existing = next(e for e in active_entities if e["id"] == ent_id)
            target = copy.deepcopy(existing)

        if "code" in ent_data:
            target["code"] = validate_short_text(ent_data["code"], "code", max_len=32)
        if "type" in ent_data:
            if ent_data["type"] not in CODEX_ENTITY_TYPES_ENUM:
                raise SecurityViolationError("INVALID_ENTITY_TYPE", "Tipo de ficha no permitido.")
            target["type"] = ent_data["type"]
        if "category" in ent_data:
            cat_v = ent_data["category"]
            target["category"] = validate_short_text(cat_v, "category", max_len=60) if cat_v else None
        if "name" in ent_data:
            target["name"] = validate_short_text(ent_data["name"], "name", max_len=200)
        if "subtitle" in ent_data:
            target["subtitle"] = validate_short_text(
                ent_data["subtitle"], "subtitle", allow_empty=True, max_len=200
            )
        if "era" in ent_data:
            era_val = validate_short_text(ent_data["era"], "era", allow_empty=True, max_len=100)
            target["era"] = era_val
            if era_val and era_val not in codex["eras"] and len(codex["eras"]) < 50:
                codex["eras"].append(era_val)
        if "faction_id" in ent_data:
            fid = ent_data["faction_id"]
            target["faction_id"] = fid if (fid and is_valid_uuid(fid)) else None
        if "portrait" in ent_data:
            p_raw = ent_data["portrait"] or ""
            target["portrait"] = validate_portrait_data_uri(p_raw) if p_raw else ""

        if "tabs" in ent_data and isinstance(ent_data["tabs"], dict):
            tabs_in = ent_data["tabs"]
            target["tabs"] = {
                "summary": validate_long_text(tabs_in.get("summary", ""), "tabs.summary", max_len=250000),
                "history": validate_long_text(tabs_in.get("history", ""), "tabs.history", max_len=250000),
                "classified": validate_long_text(
                    tabs_in.get("classified", ""), "tabs.classified", max_len=250000
                ),
            }

        if "attributes" in ent_data:
            raw_attrs = ent_data["attributes"]
            if not isinstance(raw_attrs, list) or len(raw_attrs) > 60:
                raise SecurityViolationError("INVALID_ATTRIBUTES", "Atributos inválidos (máx 60).")
            clean_attrs = []
            for a in raw_attrs:
                if isinstance(a, dict) and str(a.get("key", "")).strip():
                    clean_attrs.append(
                        {
                            "key": validate_short_text(a["key"], "attribute.key", max_len=80),
                            "value": validate_short_text(
                                a.get("value", ""), "attribute.value", allow_empty=True, max_len=200
                            ),
                        }
                    )
            target["attributes"] = clean_attrs

        if "stats" in ent_data:
            raw_stats = ent_data["stats"]
            if not isinstance(raw_stats, list) or len(raw_stats) > 20:
                raise SecurityViolationError("INVALID_STATS", "Estadísticas inválidas (máx 20).")
            clean_stats = []
            for s in raw_stats:
                if isinstance(s, dict) and str(s.get("label", "")).strip():
                    val = int(s.get("value", 0))
                    clean_stats.append(
                        {
                            "label": validate_short_text(s["label"], "stat.label", max_len=60),
                            "value": max(0, min(100, val)),
                        }
                    )
            target["stats"] = clean_stats

        if "relations" in ent_data:
            raw_rels = ent_data["relations"]
            if not isinstance(raw_rels, list) or len(raw_rels) > 100:
                raise SecurityViolationError("INVALID_RELATIONS", "Relaciones inválidas (máx 100).")
            valid_entity_ids = {e["id"] for e in active_entities} | {ent_id}
            clean_rels = []
            for r in raw_rels:
                if not isinstance(r, dict):
                    continue
                tid = str(r.get("target_id", ""))
                if tid == ent_id or tid not in valid_entity_ids:
                    continue
                clean_rels.append(
                    {
                        "target_id": tid,
                        "type": validate_short_text(r.get("type", "Aliado"), "relation.type", max_len=60),
                        "note": validate_short_text(
                            r.get("note", ""), "relation.note", allow_empty=True, max_len=200
                        ),
                    }
                )
            target["relations"] = clean_rels

        self._touch(target)
        if is_new:
            codex["entities"].append(target)
            event_bus.emit("codex.entity.created", {"id": ent_id, "codex": slug})
        else:
            for i, e in enumerate(codex["entities"]):
                if e["id"] == ent_id:
                    codex["entities"][i] = target
                    break
            event_bus.emit("codex.entity.updated", {"id": ent_id, "codex": slug})

        self.storage.save_codex(slug, codex)
        return {"codex": self.storage.load_codex(slug), "entity": target, "codex_list": self.storage.list_codexes()}

    def codex_duplicate_entity(self, payload: dict[str, Any]) -> dict[str, Any]:
        cfg = self.storage.load_config()
        slug = sanitize_codex_slug(payload.get("codex_slug", cfg["active_codex_slug"]))
        ent_id = validate_short_text(payload.get("id"), "id", max_len=64)
        codex = self.storage.load_codex(slug)
        src = next(
            (e for e in codex["entities"] if e["id"] == ent_id and e.get("deleted_at") is None),
            None,
        )
        if not src:
            raise SecurityViolationError("NOT_FOUND", "Ficha no encontrada.")
        dup = copy.deepcopy(src)
        dup["id"] = new_uuid()
        dup["code"] = f"{src['code'][:24]}-CP"
        dup["name"] = f"{src['name'][:185]} (Copia)"
        dup.update(make_sync_fields(cfg["origin_device_id"]))
        codex["entities"].append(dup)
        self.storage.save_codex(slug, codex)
        return {"codex": self.storage.load_codex(slug), "entity": dup, "codex_list": self.storage.list_codexes()}

    def codex_delete_entity(self, payload: dict[str, Any]) -> dict[str, Any]:
        cfg = self.storage.load_config()
        slug = sanitize_codex_slug(payload.get("codex_slug", cfg["active_codex_slug"]))
        ent_id = validate_short_text(payload.get("id"), "id", max_len=64)
        codex = self.storage.load_codex(slug)
        target = next(
            (e for e in codex["entities"] if e["id"] == ent_id and e.get("deleted_at") is None),
            None,
        )
        if not target:
            raise SecurityViolationError("NOT_FOUND", "Ficha no encontrada.")
        stamp = now_local_iso()
        target["deleted_at"] = stamp
        self._touch(target, stamp)
        for other in codex["entities"]:
            if other.get("deleted_at") is None:
                if other.get("faction_id") == ent_id:
                    other["faction_id"] = None
                other["relations"] = [r for r in other["relations"] if r["target_id"] != ent_id]
        self.storage.save_codex(slug, codex)
        event_bus.emit("codex.entity.deleted", {"id": ent_id, "codex": slug})
        return {"codex": self.storage.load_codex(slug), "codex_list": self.storage.list_codexes()}

    # --- Módulo 05: Configuración y Undo/Redo validado ---

    def settings_update(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        cfg = self.storage.load_config()
        cfg_changed = False
        if "theme" in payload:
            if not isinstance(payload["theme"], str) or payload["theme"] not in VALID_THEMES:
                raise SecurityViolationError("INVALID_THEME", "Tema visual no reconocido.")
            cfg["theme"] = payload["theme"]
            cfg_changed = True
        if "animations" in payload:
            anim = payload["animations"]
            if not isinstance(anim, str) or anim not in ANIMATIONS_ENUM:
                raise SecurityViolationError(
                    "INVALID_ANIMATIONS",
                    "Preferencia de animaciones inválida ('full', 'subtle' o 'reduced').",
                )
            cfg["animations"] = anim
            cfg_changed = True
        if "regional" in payload and isinstance(payload["regional"], dict):
            reg_in = payload["regional"]
            curr_reg = dict(cfg.get("regional") or {"currency": "ARS", "salary_day": 1, "daily_streak_goal": 2})
            if "currency" in reg_in:
                if reg_in["currency"] not in {"ARS", "USD", "EUR"}:
                    raise SecurityViolationError("INVALID_CURRENCY", "Moneda no soportada.")
                curr_reg["currency"] = reg_in["currency"]
            if "salary_day" in reg_in:
                curr_reg["salary_day"] = max(1, min(31, int(reg_in["salary_day"])))
            if "daily_streak_goal" in reg_in:
                curr_reg["daily_streak_goal"] = max(1, min(20, int(reg_in["daily_streak_goal"])))
            cfg["regional"] = curr_reg
            cfg_changed = True
        if "strata_prefs" in payload and isinstance(payload["strata_prefs"], dict):
            cfg["strata_prefs"] = _normalize_strata_prefs(payload["strata_prefs"], base=cfg.get("strata_prefs"))
            cfg_changed = True
        if "ui_prefs" in payload and isinstance(payload["ui_prefs"], dict):
            ui_in = payload["ui_prefs"]
            cfg["ui_prefs"] = _normalize_ui_prefs(ui_in, base=cfg.get("ui_prefs"))
            if ui_in.get("language") in {"es", "en"}:
                cfg["strata_prefs"] = _normalize_strata_prefs({"language": cfg["ui_prefs"]["language"]}, base=cfg.get("strata_prefs"))
            cfg_changed = True
        elif "strata_prefs" in payload and isinstance(payload["strata_prefs"], dict):
            sp_lang = payload["strata_prefs"].get("language")
            if sp_lang in {"es", "en"}:
                cfg["ui_prefs"] = _normalize_ui_prefs({"language": sp_lang}, base=cfg.get("ui_prefs"))
                cfg_changed = True
        if "desktop_prefs" in payload and isinstance(payload["desktop_prefs"], dict):
            cfg["desktop_prefs"] = normalize_desktop_prefs(payload["desktop_prefs"], base=cfg.get("desktop_prefs"))
            cfg_changed = True
        if cfg_changed:
            self.storage.save_config(cfg)

        en = state["energy"]
        sp = state["sprint"]
        if "energy_max" in payload:
            val = int(payload["energy_max"])
            if not (10 <= val <= 1000):
                raise SecurityViolationError("OUT_OF_RANGE", "Energía máxima entre 10 y 1000.")
            en["max"] = val
            en["current"] = min(int(en["current"]), val)
        if "sprint_cost" in payload:
            val = int(payload["sprint_cost"])
            if not (0 <= val <= 200):
                raise SecurityViolationError("OUT_OF_RANGE", "Costo de sprint entre 0 y 200.")
            en["sprint_cost"] = val
        if "rest_recovery" in payload:
            val = int(payload["rest_recovery"])
            if not (1 <= val <= 200):
                raise SecurityViolationError("OUT_OF_RANGE", "Recarga de descanso entre 1 y 200.")
            en["rest_recovery"] = val
        if "daily_reset_amount" in payload:
            val = int(payload["daily_reset_amount"])
            if not (10 <= val <= 1000):
                raise SecurityViolationError("OUT_OF_RANGE", "Recarga diaria entre 10 y 1000.")
            en["daily_reset_amount"] = val
        if "sprint_xp_reward" in payload:
            val = int(payload["sprint_xp_reward"])
            if not (1 <= val <= 500):
                raise SecurityViolationError("OUT_OF_RANGE", "XP de sprint entre 1 y 500.")
            sp["xp_reward"] = val
        if "sprint_credits_reward" in payload:
            val = int(payload["sprint_credits_reward"])
            if not (0 <= val <= 500):
                raise SecurityViolationError("OUT_OF_RANGE", "Créditos de sprint entre 0 y 500.")
            sp["credits_reward"] = val
        if "finance_daily_xp_cap" in payload:
            val = int(payload["finance_daily_xp_cap"])
            if not (10 <= val <= 500):
                raise SecurityViolationError("OUT_OF_RANGE", "Tope diario XP Finanzas entre 10 y 500.")
            state["treasury"]["finance_daily_xp_cap"] = val

        op_updates: dict[str, Any] = {}
        for key in ("avatar_data_url", "banner_data_url", "app_mode", "equipped_title_id"):
            if key in payload:
                op_updates[key] = payload[key]
        if isinstance(payload.get("operator"), dict):
            for key in ("name", "rank", "avatar_code", "avatar_data_url", "banner_data_url", "app_mode", "equipped_title_id"):
                if key in payload["operator"]:
                    op_updates[key] = payload["operator"][key]
        if op_updates:
            self.update_operator(state, op_updates)

        return cfg

    def restore_validated_snapshot(self, payload: dict[str, Any]) -> dict[str, Any]:
        """Revalida íntegramente un snapshot de Undo/Redo antes de aceptarlo en disco."""
        snap_cmd = payload.get("command_state")
        snap_codex = payload.get("active_codex")

        if not isinstance(snap_cmd, dict):
            raise SecurityViolationError("INVALID_SNAPSHOT", "Estado de comando ausente en snapshot.")

        try:
            validate_command_state(snap_cmd)
        except SchemaValidationError as exc:
            raise SecurityViolationError("SNAPSHOT_SCHEMA_ERROR", str(exc)) from exc

        for camp in snap_cmd["campaigns"]["items"]:
            if camp.get("deleted_at") is None and has_dependency_cycle(camp["nodes"]):
                raise SecurityViolationError("CYCLE_DETECTED", "El snapshot contiene un ciclo inválido.")

        econ = compute_economy(snap_cmd)
        if econ["credits"] < 0:
            raise SecurityViolationError("NEGATIVE_CREDITS", "El snapshot produce saldo negativo de créditos.")

        self.storage.save_command_state(snap_cmd)

        saved_codex = None
        if isinstance(snap_codex, dict):
            slug = sanitize_codex_slug(snap_codex.get("slug", "aegis_prime"))
            for ent in snap_codex.get("entities", []):
                if ent.get("portrait"):
                    ent["portrait"] = validate_portrait_data_uri(ent["portrait"])
            try:
                validate_codex(snap_codex)
            except SchemaValidationError as exc:
                raise SecurityViolationError("SNAPSHOT_CODEX_ERROR", str(exc)) from exc
            self.storage.save_codex(slug, snap_codex)
            saved_codex = self.storage.load_codex(slug)

        fresh_cmd = self.storage.load_command_state()
        return {
            "command_state": fresh_cmd,
            "active_codex": saved_codex,
            "economy": compute_economy(fresh_cmd),
            "codex_list": self.storage.list_codexes(),
        }

    def _slugify_platform_id(self, name: str) -> str:
        norm = unicodedata.normalize("NFD", str(name or "").strip())
        ascii_only = "".join(ch for ch in norm if unicodedata.category(ch) != "Mn")
        slug = re.sub(r"[^a-z0-9]+", "-", ascii_only.lower()).strip("-")[:48]
        return f"plat-{slug or 'service'}"

    def _ensure_shared_platform(
        self,
        state: dict[str, Any],
        name: str,
        *,
        platform_id: str | None = None,
        kind: str = "entertainment",
        color: str | None = None,
    ) -> dict[str, Any] | None:
        clean_name = str(name or "").strip()[:100]
        clean_id = str(platform_id or "").strip()[:64]
        plats = state.setdefault("shared_platforms", [])
        if not isinstance(plats, list):
            plats = []
            state["shared_platforms"] = plats

        if clean_id:
            for p in plats:
                if isinstance(p, dict) and p.get("id") == clean_id:
                    if clean_name and p.get("name") != clean_name:
                        p["name"] = clean_name
                        p["updated_at"] = now_local_iso()
                    return p

        if not clean_name:
            return None

        low = clean_name.lower()
        for p in plats:
            if isinstance(p, dict) and str(p.get("name") or "").strip().lower() == low:
                return p

        if len(plats) >= 200:
            return None
        pid = clean_id or self._slugify_platform_id(clean_name)
        existing_ids = {str(p.get("id")) for p in plats if isinstance(p, dict)}
        if pid in existing_ids:
            pid = f"{pid[:55]}-{new_uuid()[:6]}"
        stamp = now_local_iso()
        entry: dict[str, Any] = {
            "id": pid,
            "name": clean_name,
            "kind": str(kind or "entertainment").strip()[:40] or "entertainment",
            "created_at": stamp,
            "updated_at": stamp,
        }
        if color:
            entry["color"] = str(color).strip()[:32]
        plats.append(entry)

        # Espejar nombre en media_tracker.platforms para disponibilidad inmediata en Entretenimiento
        mt = state.setdefault("media_tracker", {})
        if isinstance(mt, dict):
            mt_plats = mt.setdefault("platforms", [])
            if isinstance(mt_plats, list) and not any(str(x).strip().lower() == low for x in mt_plats):
                if len(mt_plats) < 200:
                    mt_plats.append(clean_name)
        return entry

    def platforms_save(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        name = validate_short_text(payload.get("name"), "platform.name", max_len=100)
        pid = str(payload.get("id") or "").strip()[:64] or None
        kind = str(payload.get("kind") or "entertainment").strip()[:40]
        color = str(payload.get("color") or "").strip()[:32] or None
        entry = self._ensure_shared_platform(state, name, platform_id=pid, kind=kind, color=color)
        if not entry:
            raise SecurityViolationError("INVALID_PLATFORM", "No se pudo registrar la plataforma.")
        state["updated_at"] = now_local_iso()
        return entry

    def platforms_delete(self, state: dict[str, Any], payload: dict[str, Any]) -> str:
        pid = validate_short_text(payload.get("id"), "platform.id", max_len=64)
        plats = state.get("shared_platforms")
        if isinstance(plats, list):
            state["shared_platforms"] = [p for p in plats if not (isinstance(p, dict) and p.get("id") == pid)]
        state["updated_at"] = now_local_iso()
        return pid

    def media_log_consumption(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        """Registra una sesión/unidad de consumo en media_tracker.consumption_log vinculada por platform_id."""
        mt = state.setdefault("media_tracker", {})
        if not isinstance(mt, dict):
            mt = {}
            state["media_tracker"] = mt
        log = mt.setdefault("consumption_log", [])
        if not isinstance(log, list):
            log = []
            mt["consumption_log"] = log

        raw_date = str(payload.get("date") or datetime.now().astimezone().strftime("%Y-%m-%d")).strip()[:10]
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", raw_date):
            raw_date = datetime.now().astimezone().strftime("%Y-%m-%d")
        try:
            amount = float(payload.get("amount", 1))
        except (TypeError, ValueError):
            amount = 1.0
        amount = max(0.1, min(10000.0, amount))
        unit = str(payload.get("unit") or "ep").strip()[:32] or "ep"
        raw_pname = str(payload.get("platform_name") or payload.get("platform") or "").strip()[:100]
        raw_pid = str(payload.get("platform_id") or "").strip()[:64] or None
        plat_obj = self._ensure_shared_platform(state, raw_pname, platform_id=raw_pid) if (raw_pname or raw_pid) else None

        entry: dict[str, Any] = {
            "id": str(payload.get("id") or f"mlog-{new_uuid()[:10]}")[:64],
            "date": raw_date,
            "amount": amount,
            "unit": unit,
            "platform_id": plat_obj["id"] if plat_obj else raw_pid,
            "platform_name": plat_obj["name"] if plat_obj else (raw_pname or None),
            "media_id": str(payload.get("media_id") or "").strip()[:64] or None,
            "title": str(payload.get("title") or "").strip()[:160] or None,
        }
        log.append(entry)
        if len(log) > 4000:
            del log[:-4000]
        state["updated_at"] = now_local_iso()
        return entry

    def media_sync(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        """Persiste el catálogo completo de Entretenimiento, consumption_log y auto-registra shared_platforms."""
        cur = dict(state.get("media_tracker") or {})
        raw = payload.get("media_tracker") if isinstance(payload.get("media_tracker"), dict) else payload
        if not isinstance(raw, dict):
            return cur
        next_obj: dict[str, Any] = {
            "initialized": bool(raw.get("initialized", cur.get("initialized", True))),
            "items": cur.get("items") if isinstance(cur.get("items"), list) else [],
            "platforms": cur.get("platforms") if isinstance(cur.get("platforms"), list) else [],
            "genres": cur.get("genres") if isinstance(cur.get("genres"), list) else [],
            "custom_kinds": cur.get("custom_kinds") if isinstance(cur.get("custom_kinds"), dict) else {},
            "roulette_lists": cur.get("roulette_lists") if isinstance(cur.get("roulette_lists"), list) else [],
            "roulette_history": cur.get("roulette_history") if isinstance(cur.get("roulette_history"), list) else [],
            "consumption_log": cur.get("consumption_log") if isinstance(cur.get("consumption_log"), list) else [],
        }
        if "items" in raw and isinstance(raw["items"], list):
            next_obj["items"] = [dict(x) for x in raw["items"][:2000] if isinstance(x, dict)]
        if "platforms" in raw and isinstance(raw["platforms"], list):
            next_obj["platforms"] = [str(p).strip()[:120] for p in raw["platforms"][:200] if str(p).strip()]
        if "genres" in raw and isinstance(raw["genres"], list):
            next_obj["genres"] = [str(g).strip()[:120] for g in raw["genres"][:200] if str(g).strip()]
        if "custom_kinds" in raw and isinstance(raw["custom_kinds"], dict):
            clean_kinds: dict[str, Any] = {}
            for k, v in raw["custom_kinds"].items():
                ks = str(k).strip()[:64]
                if ks and isinstance(v, dict):
                    clean_kinds[ks] = dict(v)
            next_obj["custom_kinds"] = clean_kinds
        if "roulette_lists" in raw and isinstance(raw["roulette_lists"], list):
            clean_lists: list[dict[str, Any]] = []
            for lst in raw["roulette_lists"][:100]:
                if not isinstance(lst, dict):
                    continue
                opts = [str(o).strip()[:120] for o in (lst.get("options") or [])[:120] if str(o).strip()]
                clean_lists.append({
                    "id": str(lst.get("id") or "")[:64],
                    "name": str(lst.get("name") or "Lista")[:80],
                    "options": opts,
                })
            next_obj["roulette_lists"] = clean_lists
        if "roulette_history" in raw and isinstance(raw["roulette_history"], list):
            next_obj["roulette_history"] = [dict(h) for h in raw["roulette_history"][:50] if isinstance(h, dict)]
        if "consumption_log" in raw and isinstance(raw["consumption_log"], list):
            clean_log: list[dict[str, Any]] = []
            for le in raw["consumption_log"][-4000:]:
                if not isinstance(le, dict):
                    continue
                d_str = str(le.get("date") or "").strip()[:10]
                if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", d_str):
                    continue
                try:
                    amt = max(0.1, min(10000.0, float(le.get("amount", 1))))
                except (TypeError, ValueError):
                    amt = 1.0
                clean_log.append({
                    "id": str(le.get("id") or f"mlog-{new_uuid()[:8]}")[:64],
                    "date": d_str,
                    "amount": amt,
                    "unit": str(le.get("unit") or "ep").strip()[:32] or "ep",
                    "platform_id": str(le.get("platform_id") or "").strip()[:64] or None,
                    "platform_name": str(le.get("platform_name") or "").strip()[:100] or None,
                    "media_id": str(le.get("media_id") or "").strip()[:64] or None,
                    "title": str(le.get("title") or "").strip()[:160] or None,
                })
            next_obj["consumption_log"] = clean_log

        state["media_tracker"] = next_obj

        # Alta bidireccional automática en shared_platforms para toda plataforma usada en Entretenimiento
        for p_name in list(next_obj.get("platforms") or []):
            self._ensure_shared_platform(state, p_name)
        for mit in next_obj.get("items") or []:
            if not isinstance(mit, dict):
                continue
            p_raw = str(mit.get("platform") or "").strip()
            if p_raw:
                p_obj = self._ensure_shared_platform(state, p_raw, platform_id=mit.get("platform_id"))
                if p_obj:
                    mit["platform_id"] = p_obj["id"]

        state["updated_at"] = now_local_iso()
        return next_obj

    # ------------------------------------------------------------------
    # Base unificada de Contactos (`friend` vs `business`) + Ficha cruzada
    # ------------------------------------------------------------------
    def _mirror_contact_to_treasury(self, state: dict[str, Any], item: dict[str, Any]) -> None:
        tr = state.get("treasury")
        if not isinstance(tr, dict):
            return
        t_list = tr.setdefault("contacts", [])
        t_entry = {
            "id": item["id"],
            "kind": item["kind"],
            "name": item["name"],
            "alias_or_cbu": item.get("alias_or_cbu", "")[:120],
            "bank": item.get("bank", "")[:80],
            "tag": (item.get("category") or "")[:40],
            "notes": item.get("notes", "")[:300],
            "color": item.get("color", "#38BDF8")[:32] or "#38BDF8",
            "total_sent_cents": max(0, int(item.get("total_sent_cents") or 0)),
            "send_count": max(0, int(item.get("send_count") or 0)),
            "last_sent_at": item.get("last_sent_at"),
        }
        idx = next((i for i, c in enumerate(t_list) if isinstance(c, dict) and c.get("id") == item["id"]), None)
        if idx is not None:
            t_list[idx] = t_entry
        elif len(t_list) < 100:
            t_list.append(t_entry)

    def contacts_save(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        """Crea o actualiza un contacto unificado (`friend` o `business`) y mantiene espejo en `treasury.contacts`."""
        ensure_unified_state_defaults(state)
        raw = payload.get("contact") if isinstance(payload.get("contact"), dict) else payload
        if not isinstance(raw, dict):
            raise SecurityViolationError("INVALID_CONTACT", "Datos de contacto inválidos.")
        contacts = state.setdefault("contacts", [])
        raw_id = raw.get("id")
        existing_idx: int | None = None
        if isinstance(raw_id, str) and raw_id.strip():
            clean_id = validate_short_text(raw_id, "contact.id", max_len=64)
            existing_idx = next((i for i, c in enumerate(contacts) if isinstance(c, dict) and c.get("id") == clean_id), None)
        existing = contacts[existing_idx] if existing_idx is not None else None
        stamp = now_local_iso()

        cid = existing["id"] if existing else (
            validate_short_text(raw_id, "contact.id", max_len=64) if isinstance(raw_id, str) and raw_id.strip() else f"cnt-{new_uuid()[:8]}"
        )
        kind_raw = str(raw.get("kind") if "kind" in raw else (existing.get("kind") if existing else "friend")).strip().lower()
        if kind_raw not in CONTACT_KINDS_ENUM:
            raise SecurityViolationError("INVALID_CONTACT_KIND", "El tipo de contacto debe ser 'friend' o 'business'.")
        name = validate_short_text(raw.get("name") if ("name" in raw or existing is None) else existing["name"], "contact.name", max_len=100)

        def _opt(key: str, max_len: int, default: str = "") -> str:
            if key in raw:
                return validate_short_text(raw.get(key) or "", f"contact.{key}", allow_empty=True, max_len=max_len)
            return str(existing.get(key, default) if existing else default)[:max_len]

        bday = _opt("birthday", 32)
        if bday:
            _parse_iso_date(bday[:10], "contact.birthday")
            bday = bday[:10]

        color = _opt("color", 32, "#38BDF8") or "#38BDF8"
        if len(color) < 3:
            color = "#38BDF8"

        entry: dict[str, Any] = {
            "id": cid,
            "kind": kind_raw,
            "name": name,
            "nickname": _opt("nickname", 60),
            "category": _opt("category", 60) or _opt("tag", 60),
            "phone": _opt("phone", 80) or _opt("contactInfo", 80),
            "birthday": bday if kind_raw == "friend" else "",
            "alias_or_cbu": _opt("alias_or_cbu", 120),
            "bank": _opt("bank", 80),
            "address": _opt("address", 160),
            "role": _opt("role", 80),
            "company": _opt("company", 100),
            "agreements": _opt("agreements", 400),
            "joint_projects": _opt("joint_projects", 200),
            "notes": _opt("notes", 500),
            "color": color,
            "total_sent_cents": int(existing.get("total_sent_cents", 0) or 0) if existing else 0,
            "send_count": int(existing.get("send_count", 0) or 0) if existing else 0,
            "last_sent_at": existing.get("last_sent_at") if existing else None,
            "created_at": str(existing.get("created_at") or stamp)[:64] if existing else stamp,
            "updated_at": stamp,
        }

        if existing_idx is not None:
            contacts[existing_idx] = entry
        else:
            if len(contacts) >= 400:
                raise SecurityViolationError("LIMIT_EXCEEDED", "Máximo de 400 contactos alcanzado.")
            contacts.append(entry)

        self._mirror_contact_to_treasury(state, entry)
        state["updated_at"] = stamp
        event_bus.emit("contacts.saved", {"id": cid, "kind": kind_raw})
        return entry

    def contacts_delete(self, state: dict[str, Any], payload: dict[str, Any]) -> str:
        ensure_unified_state_defaults(state)
        cid = validate_short_text(payload.get("id"), "contact.id", max_len=64)
        contacts = state.setdefault("contacts", [])
        remaining = [c for c in contacts if not (isinstance(c, dict) and c.get("id") == cid)]
        if len(remaining) == len(contacts):
            raise SecurityViolationError("NOT_FOUND", "Contacto no encontrado.")
        state["contacts"] = remaining
        tr = state.get("treasury")
        if isinstance(tr, dict) and isinstance(tr.get("contacts"), list):
            tr["contacts"] = [c for c in tr["contacts"] if not (isinstance(c, dict) and c.get("id") == cid)]
        state["updated_at"] = now_local_iso()
        event_bus.emit("contacts.deleted", {"id": cid})
        return cid

    def contacts_bulk_migrate(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        """Importa de forma idempotente contactos legacy desde localStorage de Desarrollo -> Contactos sin perder datos."""
        ensure_unified_state_defaults(state)
        raw_items = payload.get("items")
        if not isinstance(raw_items, list):
            return {"imported_count": 0}
        contacts = state.setdefault("contacts", [])
        seen_ids = {str(c.get("id")) for c in contacts if isinstance(c, dict) and c.get("id")}
        seen_names = {str(c.get("name") or "").strip().lower() for c in contacts if isinstance(c, dict)}
        imported = 0
        for raw in raw_items[:200]:
            if not isinstance(raw, dict):
                continue
            cname = str(raw.get("name") or "").strip()
            cid = str(raw.get("id") or "").strip()
            if not cname or (cid and cid in seen_ids) or cname.lower() in seen_names:
                continue
            if len(contacts) >= 400:
                break
            saved = self.contacts_save(state, {
                "id": cid or None,
                "kind": raw.get("kind") if raw.get("kind") in CONTACT_KINDS_ENUM else "friend",
                "name": cname[:100],
                "category": str(raw.get("category") or "")[:60],
                "role": str(raw.get("role") or "")[:80],
                "company": str(raw.get("company") or "")[:100],
                "phone": str(raw.get("contactInfo") or raw.get("phone") or "")[:80],
                "birthday": str(raw.get("birthday") or "")[:10],
                "agreements": str(raw.get("agreements") or "")[:400],
                "joint_projects": str(raw.get("jointProjects") or raw.get("joint_projects") or "")[:200],
                "notes": str(raw.get("notes") or "")[:500],
            })
            seen_ids.add(saved["id"])
            seen_names.add(cname.lower())
            imported += 1
        return {"imported_count": imported}

    def contacts_profile(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        """Devuelve la ficha cruzada completa de un contacto amistoso:
        (a) saldo pendiente (Me debe / Le debo), (b) ítems prestados, (c) partidas compartidas y victorias.
        """
        ensure_unified_state_defaults(state)
        cid = validate_short_text(payload.get("id"), "contact.id", max_len=64)
        contacts = state.get("contacts") or []
        contact = next((c for c in contacts if isinstance(c, dict) and c.get("id") == cid), None)
        if not contact:
            raise SecurityViolationError("NOT_FOUND", "Contacto no encontrado.")

        match_names = {str(contact.get("name") or "").strip().lower()}
        if str(contact.get("nickname") or "").strip():
            match_names.add(str(contact.get("nickname")).strip().lower())
        match_names.discard("")

        def _matches_person(item_cid: Any, item_name: Any) -> bool:
            if item_cid and str(item_cid) == cid:
                return True
            nm = str(item_name or "").strip().lower()
            return bool(nm and nm in match_names)

        # (a) Saldos pendientes en Me deben / Debo
        tr = state.get("treasury") or {}
        debts = [d for d in (tr.get("shared_debts") or []) if isinstance(d, dict) and _matches_person(d.get("contact_id"), d.get("person"))]
        pending_debts = [d for d in debts if d.get("status") != "settled"]
        owed_to_me_cents = sum(int(d.get("amount_cents") or 0) for d in pending_debts if d.get("direction") == "owed_to_me")
        i_owe_cents = sum(int(d.get("amount_cents") or 0) for d in pending_debts if d.get("direction") == "i_owe")

        # (b) Ítems prestados desde Colección / Bienes y Juegos de mesa (sin duplicar vinculados)
        lent_items: list[dict[str, Any]] = []
        seen_stock_ids: set[str] = set()
        stock_items = (tr.get("stock_inventory") or {}).get("items") or []
        for s in stock_items:
            if not isinstance(s, dict) or s.get("status", "active") != "active":
                continue
            if _matches_person(s.get("lent_to_contact_id"), s.get("lent_to")):
                seen_stock_ids.add(str(s.get("id")))
                lent_items.append({
                    "source": "stock",
                    "id": s.get("id"),
                    "name": s.get("name"),
                    "category": s.get("category"),
                    "lent_at": s.get("lent_at"),
                })
        bg_items = (state.get("board_games") or {}).get("items") or []
        for g in bg_items:
            if not isinstance(g, dict) or g.get("status") != "lent":
                continue
            if g.get("linked_stock_id") and str(g.get("linked_stock_id")) in seen_stock_ids:
                continue
            if _matches_person(g.get("lent_to_contact_id"), g.get("lent_to")):
                lent_items.append({
                    "source": "boardgame",
                    "id": g.get("id"),
                    "name": g.get("name"),
                    "category": "Juegos de mesa",
                    "lent_at": g.get("lent_at"),
                })

        # (c) Partidas compartidas y racha de victorias en Juegos de mesa
        matches = (state.get("board_games") or {}).get("matches") or []
        shared_matches: list[dict[str, Any]] = []
        wins = 0
        for m in matches:
            if not isinstance(m, dict):
                continue
            pl = [p for p in (m.get("players") or []) if isinstance(p, dict) and _matches_person(p.get("contact_id"), p.get("name"))]
            if not pl:
                continue
            won = any(bool(p.get("is_winner")) for p in pl)
            if won:
                wins += 1
            shared_matches.append({
                "id": m.get("id"),
                "game_name": m.get("game_name"),
                "date": m.get("date"),
                "mode": m.get("mode"),
                "score": pl[0].get("score"),
                "is_winner": won,
            })
        shared_matches.sort(key=lambda x: str(x.get("date") or ""), reverse=True)
        streak = 0
        for sm in shared_matches:
            if sm["is_winner"]:
                streak += 1
            else:
                break

        return {
            "contact": contact,
            "debts": {
                "owed_to_me_cents": owed_to_me_cents,
                "i_owe_cents": i_owe_cents,
                "net_cents": owed_to_me_cents - i_owe_cents,
                "pending": pending_debts,
            },
            "lent_items": lent_items,
            "matches": {
                "total": len(shared_matches),
                "wins": wins,
                "win_rate_pct": round((wins / len(shared_matches)) * 100.0, 1) if shared_matches else 0.0,
                "current_streak": streak,
                "recent": shared_matches[:15],
            },
        }

    # ------------------------------------------------------------------
    # Juegos de mesa propios (`board_games`) + Historial de Partidas
    # ------------------------------------------------------------------
    def boardgames_save(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        """Crea o actualiza un Juego de mesa en `state['board_games']['items']` (100% separado de videojuegos/películas).
        Sincroniza préstamo con contactos amistosos y opcionalmente vincula con `Colección y Ocio` (Finanzas).
        """
        ensure_unified_state_defaults(state)
        bg = state["board_games"]
        items = bg.setdefault("items", [])
        raw = payload.get("game") if isinstance(payload.get("game"), dict) else payload
        if not isinstance(raw, dict):
            raise SecurityViolationError("INVALID_BOARDGAME", "Datos de juego de mesa inválidos.")

        raw_id = raw.get("id")
        existing_idx: int | None = None
        if isinstance(raw_id, str) and raw_id.strip():
            clean_id = validate_short_text(raw_id, "boardgame.id", max_len=64)
            existing_idx = next((i for i, g in enumerate(items) if isinstance(g, dict) and g.get("id") == clean_id), None)
        existing = items[existing_idx] if existing_idx is not None else None
        stamp = now_local_iso()
        today_str = today_local_str()

        gid = existing["id"] if existing else (
            validate_short_text(raw_id, "boardgame.id", max_len=64) if isinstance(raw_id, str) and raw_id.strip() else f"bg-{new_uuid()[:10]}"
        )
        name = validate_short_text(raw.get("name") if ("name" in raw or existing is None) else existing["name"], "boardgame.name", max_len=120)
        status_raw = str(raw.get("status") if "status" in raw else (existing.get("status") if existing else "in_collection")).strip().lower()
        if status_raw not in BOARDGAME_STATUS_ENUM:
            status_raw = "in_collection"

        def _int_field(key: str, default: int, lo: int, hi: int) -> int:
            val = raw.get(key) if key in raw else (existing.get(key) if existing else default)
            try:
                n = int(val)
            except (TypeError, ValueError):
                n = default
            return max(lo, min(hi, n))

        min_p = _int_field("min_players", 2, 1, 50)
        max_p = max(min_p, _int_field("max_players", max(4, min_p), 1, 50))
        dur_m = _int_field("duration_min", 45, 1, 1440)

        complexity = validate_short_text(
            raw.get("complexity") if "complexity" in raw else (existing.get("complexity") if existing else "Medio"),
            "boardgame.complexity",
            allow_empty=True,
            max_len=40,
        ) or "Medio"
        mechanic = validate_short_text(
            raw.get("mechanic") if "mechanic" in raw else (existing.get("mechanic") if existing else ""),
            "boardgame.mechanic",
            allow_empty=True,
            max_len=120,
        )
        expansions = validate_short_text(
            raw.get("expansions") if "expansions" in raw else (existing.get("expansions") if existing else ""),
            "boardgame.expansions",
            allow_empty=True,
            max_len=400,
        )
        house_rules = validate_short_text(
            raw.get("house_rules") if "house_rules" in raw else (existing.get("house_rules") if existing else ""),
            "boardgame.house_rules",
            allow_empty=True,
            max_len=2000,
        )
        raw_rule_sets = raw.get("rule_sets") if "rule_sets" in raw else (existing.get("rule_sets") if existing else None)
        clean_rule_sets: list[dict[str, str]] = []
        if isinstance(raw_rule_sets, list):
            for idx_rs, rs in enumerate(raw_rule_sets[:20]):
                if not isinstance(rs, dict):
                    continue
                rs_id = validate_short_text(
                    rs.get("id") or f"rs-{idx_rs + 1}",
                    "boardgame.rule_set.id",
                    max_len=64,
                )
                rs_name = validate_short_text(
                    rs.get("name") or f"Reglas {idx_rs + 1}",
                    "boardgame.rule_set.name",
                    max_len=80,
                )
                rs_text = str(rs.get("text") or "").strip()[:4000]
                clean_rule_sets.append({"id": rs_id, "name": rs_name, "text": rs_text})
        if clean_rule_sets and not house_rules:
            house_rules = clean_rule_sets[0]["text"][:2000]
        box_image = str(raw.get("box_image") if "box_image" in raw else (existing.get("box_image") if existing else ""))[:500_000]

        try:
            rating = round(max(0.0, min(10.0, float(raw.get("rating") if "rating" in raw else (existing.get("rating") if existing else 0.0)))), 1)
        except (TypeError, ValueError):
            rating = 0.0

        # Préstamo (estrictamente solo contactos amistosos si se provee lent_to_contact_id)
        lent_to_contact_id: str | None = None
        lent_to: str | None = None
        lent_at: str | None = None
        if status_raw == "lent":
            raw_lcid = raw.get("lent_to_contact_id") if "lent_to_contact_id" in raw else (existing.get("lent_to_contact_id") if existing else None)
            if raw_lcid:
                lcid = validate_short_text(raw_lcid, "boardgame.lent_to_contact_id", max_len=64)
                matched = next((c for c in (state.get("contacts") or []) if isinstance(c, dict) and c.get("id") == lcid), None)
                if matched:
                    if matched.get("kind") != "friend":
                        raise SecurityViolationError("INVALID_LEND_CONTACT", "Solo podés prestar juegos a contactos amistosos.")
                    lent_to_contact_id = lcid
                    lent_to = str(matched.get("name") or "")[:100]
            if not lent_to:
                raw_lto = raw.get("lent_to") if "lent_to" in raw else (existing.get("lent_to") if existing else None)
                lent_to = validate_short_text(raw_lto or "", "boardgame.lent_to", allow_empty=True, max_len=100) or None
            raw_lat = raw.get("lent_at") if "lent_at" in raw else (existing.get("lent_at") if existing else None)
            if raw_lat and str(raw_lat).strip():
                lent_at = str(raw_lat).strip()[:10]
                _parse_iso_date(lent_at, "boardgame.lent_at")
            else:
                lent_at = today_str

        # Precio pagado y vinculación opcional con Finanzas -> Colección y Ocio
        raw_price = raw.get("paid_price") if "paid_price" in raw else (existing.get("paid_price") if existing else None)
        paid_price: float | None = None
        if raw_price is not None and str(raw_price).strip() != "":
            paid_price = round(self._parse_stock_number(raw_price, "boardgame.paid_price", minimum=0.0, maximum=999_999_999.0, default=0.0), 2)

        linked_stock_id = existing.get("linked_stock_id") if existing else None
        link_finance = bool(raw.get("link_to_finance"))
        linked_stock_item: dict[str, Any] | None = None
        if link_finance or linked_stock_id:
            inv = self._ensure_stock_inventory(state)
            stk_items = inv.setdefault("items", [])
            stk_existing = next(
                (s for s in stk_items if isinstance(s, dict) and (s.get("id") == linked_stock_id or s.get("linked_entertainment_id") == gid)),
                None,
            )
            if stk_existing is not None:
                linked_stock_id = stk_existing["id"]
                stk_existing["name"] = name
                stk_existing["linked_entertainment_id"] = gid
                if paid_price is not None:
                    stk_existing["total_cost"] = paid_price
                    if stk_existing.get("estimated_value") is None:
                        stk_existing["estimated_value"] = paid_price
                stk_existing["lent_to"] = lent_to
                stk_existing["lent_to_contact_id"] = lent_to_contact_id
                stk_existing["lent_at"] = lent_at
                stk_existing["updated_at"] = stamp
                linked_stock_item = stk_existing
            elif link_finance:
                cost_val = paid_price if paid_price is not None else 0.0
                stk_res = self.treasury_stock_save(state, {
                    "name": name,
                    "kind": "collection",
                    "category": "Juegos de mesa",
                    "total_cost": cost_val,
                    "estimated_value": cost_val,
                    "initial_qty": 1,
                    "remaining_qty": 1,
                    "unit_label": "ejemplares",
                    "condition": "like_new",
                    "lent_to": lent_to,
                    "lent_to_contact_id": lent_to_contact_id,
                    "lent_at": lent_at,
                    "linked_entertainment_id": gid,
                    "notes": house_rules[:600],
                    "register_expense": bool(raw.get("register_expense")),
                    "expense_account_id": raw.get("expense_account_id"),
                    "expense_category": "leisure",
                })
                linked_stock_item = stk_res.get("item")
                linked_stock_id = linked_stock_item["id"] if linked_stock_item else None

        plays_count = _int_field("plays_count", 0, 0, 100_000)

        entry: dict[str, Any] = {
            "id": gid,
            "name": name,
            "status": status_raw,
            "min_players": min_p,
            "max_players": max_p,
            "duration_min": dur_m,
            "complexity": complexity,
            "mechanic": mechanic,
            "expansions": expansions,
            "box_image": box_image,
            "rating": rating,
            "house_rules": house_rules,
            **({"rule_sets": clean_rule_sets} if clean_rule_sets else {}),
            "lent_to_contact_id": lent_to_contact_id,
            "lent_to": lent_to,
            "lent_at": lent_at,
            "linked_stock_id": linked_stock_id,
            "paid_price": paid_price,
            "plays_count": plays_count,
            "created_at": str(existing.get("created_at") or stamp)[:64] if existing else stamp,
            "updated_at": stamp,
        }

        if existing_idx is not None:
            items[existing_idx] = entry
        else:
            if len(items) >= 500:
                raise SecurityViolationError("LIMIT_EXCEEDED", "Máximo de 500 juegos de mesa alcanzado.")
            items.append(entry)

        state["updated_at"] = stamp
        event_bus.emit("boardgames.saved", {"id": gid})
        return {"game": entry, "linked_stock_item": linked_stock_item}

    def boardgames_delete(self, state: dict[str, Any], payload: dict[str, Any]) -> str:
        ensure_unified_state_defaults(state)
        gid = validate_short_text(payload.get("id"), "boardgame.id", max_len=64)
        items = state["board_games"].setdefault("items", [])
        remaining = [g for g in items if not (isinstance(g, dict) and g.get("id") == gid)]
        if len(remaining) == len(items):
            raise SecurityViolationError("NOT_FOUND", "Juego de mesa no encontrado.")
        state["board_games"]["items"] = remaining
        state["updated_at"] = now_local_iso()
        event_bus.emit("boardgames.deleted", {"id": gid})
        return gid

    def boardgames_match_save(self, state: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
        """Guarda una partida en `board_games.matches` (desde +Partida o desde los 3 Anotadores: Puntos, Truco, Generala)."""
        ensure_unified_state_defaults(state)
        bg = state["board_games"]
        matches = bg.setdefault("matches", [])
        raw = payload.get("match") if isinstance(payload.get("match"), dict) else payload
        if not isinstance(raw, dict):
            raise SecurityViolationError("INVALID_MATCH", "Datos de partida inválidos.")

        stamp = now_local_iso()
        date_str = str(raw.get("date") or today_local_str()).strip()[:10]
        _parse_iso_date(date_str, "match.date")
        mode = str(raw.get("mode") or "manual").strip().lower()
        if mode not in BOARDGAME_MATCH_MODES_ENUM:
            mode = "manual"
        win_cond = str(raw.get("win_condition") or "highest").strip().lower()
        if win_cond not in {"highest", "lowest"}:
            win_cond = "highest"

        game_id = validate_short_text(raw["game_id"], "match.game_id", max_len=64) if raw.get("game_id") else None
        matched_game = next((g for g in bg.get("items", []) if isinstance(g, dict) and g.get("id") == game_id), None) if game_id else None
        game_name = validate_short_text(
            raw.get("game_name") or (matched_game.get("name") if matched_game else ""),
            "match.game_name",
            max_len=120,
        )
        if not matched_game:
            matched_game = next(
                (g for g in bg.get("items", []) if isinstance(g, dict) and str(g.get("name") or "").strip().lower() == game_name.lower()),
                None,
            )
            if matched_game:
                game_id = matched_game["id"]

        raw_players = raw.get("players")
        if not isinstance(raw_players, list) or not raw_players:
            raise SecurityViolationError("INVALID_PLAYERS", "Agregá al menos un jugador a la partida.")

        contacts_by_id = {str(c.get("id")): c for c in (state.get("contacts") or []) if isinstance(c, dict) and c.get("id")}
        clean_players: list[dict[str, Any]] = []
        for p in raw_players[:30]:
            if not isinstance(p, dict):
                continue
            p_cid = validate_short_text(p["contact_id"], "match.player.contact_id", max_len=64) if p.get("contact_id") else None
            if p_cid and p_cid in contacts_by_id and contacts_by_id[p_cid].get("kind") != "friend":
                raise SecurityViolationError("INVALID_PLAYER_CONTACT", "Solo contactos amistosos pueden participar en partidas.")
            p_name = validate_short_text(p.get("name") or "", "match.player.name", max_len=80)
            p_score: float | None = None
            if p.get("score") is not None and str(p.get("score")).strip() != "":
                try:
                    p_score = round(max(-1_000_000.0, min(1_000_000.0, float(p["score"]))), 2)
                except (TypeError, ValueError):
                    p_score = None
            clean_players.append({
                "contact_id": p_cid,
                "name": p_name,
                "score": p_score,
                "is_winner": bool(p.get("is_winner")),
            })
        if not clean_players:
            raise SecurityViolationError("INVALID_PLAYERS", "Agregá al menos un jugador válido a la partida.")

        # Si nadie fue marcado explícitamente como ganador pero hay puntajes, calcular automáticamente según win_condition
        if not any(p["is_winner"] for p in clean_players):
            scored = [p for p in clean_players if p["score"] is not None]
            if scored:
                best = max(p["score"] for p in scored) if win_cond == "highest" else min(p["score"] for p in scored)
                for p in scored:
                    if p["score"] == best:
                        p["is_winner"] = True

        notes = validate_short_text(raw.get("notes") or "", "match.notes", allow_empty=True, max_len=600)
        dur_raw = raw.get("duration_min")
        dur_val: int | None = None
        if dur_raw is not None and str(dur_raw).strip() != "":
            try:
                dur_val = max(0, min(1440, int(dur_raw)))
            except (TypeError, ValueError):
                dur_val = None

        entry: dict[str, Any] = {
            "id": f"bgm-{new_uuid()[:10]}",
            "game_id": game_id,
            "game_name": game_name,
            "date": date_str,
            "mode": mode,
            "win_condition": win_cond,
            "players": clean_players,
            "notes": notes,
            "duration_min": dur_val,
            "created_at": stamp,
        }
        if len(matches) >= 2000:
            matches.pop(0)
        matches.append(entry)

        if matched_game is not None:
            matched_game["plays_count"] = max(0, int(matched_game.get("plays_count") or 0)) + 1
            if matched_game.get("status") in {"in_collection", "unplayed"}:
                matched_game["status"] = "active"
            matched_game["updated_at"] = stamp

        state["updated_at"] = stamp
        event_bus.emit("boardgames.match.saved", {"id": entry["id"], "mode": mode})
        return {"match": entry, "game": matched_game}

    def boardgames_match_delete(self, state: dict[str, Any], payload: dict[str, Any]) -> str:
        ensure_unified_state_defaults(state)
        bg = state["board_games"]
        mid = validate_short_text(payload.get("id"), "match.id", max_len=64)
        matches = bg.setdefault("matches", [])
        target = next((m for m in matches if isinstance(m, dict) and m.get("id") == mid), None)
        if not target:
            raise SecurityViolationError("NOT_FOUND", "Partida no encontrada.")
        bg["matches"] = [m for m in matches if not (isinstance(m, dict) and m.get("id") == mid)]
        if target.get("game_id"):
            g = next((x for x in bg.get("items", []) if isinstance(x, dict) and x.get("id") == target["game_id"]), None)
            if g is not None:
                g["plays_count"] = max(0, int(g.get("plays_count") or 0) - 1)
        state["updated_at"] = now_local_iso()
        return mid


class MarketDataService:
    """Motor offline-first de cotizaciones de mercado y resumenes Wikipedia (timeout <= 6s)."""

    HTTP_TIMEOUT_SEC: float = 5.5
    USER_AGENT: str = "Mozilla/5.0"
    DATA912_KINDS: frozenset[str] = frozenset({"arg_cedears", "arg_stocks", "arg_bonds", "usa_stocks"})
    VALID_KINDS: frozenset[str] = frozenset(
        {"dollars", "fintech_yields", "inflation", "yahoo", "crypto", "wikipedia", "atlas_search", "gacha_info", "image_proxy", *DATA912_KINDS}
    )

    def __init__(self, storage: LocalJsonBackend, logger: Any = None) -> None:
        import threading
        self._storage = storage
        self._logger = logger
        self._cache_lock = threading.Lock()

    def _http_get_bytes(self, url: str, *, accept: str = "application/json", max_bytes: int = 10 * 1024 * 1024) -> bytes:
        req = urllib.request.Request(
            url,
            headers={
                "User-Agent": self.USER_AGENT,
                "Accept": accept,
            },
        )
        with urllib.request.urlopen(req, timeout=self.HTTP_TIMEOUT_SEC) as resp:
            raw = resp.read(max_bytes + 1)
            if len(raw) > max_bytes:
                raise ValueError("HTTP response exceeded maximum size")
            return raw

    def _http_get_json(self, url: str) -> Any:
        raw = self._http_get_bytes(url, accept="application/json")
        return json.loads(raw.decode("utf-8"))

    @staticmethod
    def _is_safe_public_host(raw_url: str) -> bool:
        try:
            parsed = urllib.parse.urlparse(str(raw_url or "").strip())
            if parsed.scheme != "https":
                return False
            host = (parsed.hostname or "").strip().lower()
            if not host or host in {"localhost", "0.0.0.0"} or host.endswith(".local"):
                return False
            infos = socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)
            if not infos:
                return False
            for info in infos:
                ip_str = info[4][0]
                ip_obj = ipaddress.ip_address(ip_str)
                if (
                    ip_obj.is_private
                    or ip_obj.is_loopback
                    or ip_obj.is_link_local
                    or ip_obj.is_multicast
                    or ip_obj.is_reserved
                    or ip_obj.is_unspecified
                ):
                    return False
            return True
        except Exception:
            return False

    def _download_image_as_data_url(self, raw_url: str, *, referer: str = "") -> str:
        url = str(raw_url or "").strip()
        if not url:
            return ""
        if url.startswith("data:image/"):
            return url
        if not url.startswith("https://") or not self._is_safe_public_host(url):
            return ""
        parsed = urllib.parse.urlparse(url)
        host = (parsed.hostname or "").lower()
        eff_referer = referer
        if not eff_referer:
            if "hdslb.com" in host or "bilibili" in host:
                eff_referer = "https://www.bilibili.com/"
            elif "hoyoverse.com" in host or "mihoyo.com" in host:
                eff_referer = "https://www.hoyoverse.com/"
            elif "kurobbs.com" in host:
                eff_referer = "https://wutheringwaves.kurogames.com/"
        headers = {
            "User-Agent": self.USER_AGENT,
            "Accept": "image/avif,image/webp,image/png,image/jpeg,image/*,*/*;q=0.8",
        }
        if eff_referer:
            headers["Referer"] = eff_referer
        checker = self._is_safe_public_host

        class _SafeRedirectHandler(urllib.request.HTTPRedirectHandler):
            def redirect_request(self, req, fp, code, msg, headers_r, newurl):
                if not checker(newurl):
                    raise urllib.error.URLError("Unsafe redirect blocked")
                return super().redirect_request(req, fp, code, msg, headers_r, newurl)

        try:
            opener = urllib.request.build_opener(_SafeRedirectHandler())
            req = urllib.request.Request(url, headers=headers)
            with opener.open(req, timeout=4.5) as resp:
                raw = resp.read(600 * 1024 + 1)
                if len(raw) > 600 * 1024 or not raw:
                    return ""
                ctype = str(resp.headers.get("Content-Type") or "").split(";")[0].strip().lower()
                if not ctype.startswith("image/"):
                    if raw.startswith(b"\x89PNG"):
                        ctype = "image/png"
                    elif raw.startswith(b"\xff\xd8"):
                        ctype = "image/jpeg"
                    elif raw[:4] == b"RIFF" and raw[8:12] == b"WEBP":
                        ctype = "image/webp"
                    else:
                        return ""
                import base64
                return f"data:{ctype};base64,{base64.b64encode(raw).decode('ascii')}"
        except Exception:
            return ""

    @staticmethod
    def _localize_gacha_text_es(text: str) -> str:
        s = str(text or "").strip()
        if not s:
            return ""
        replacements = [
            ("Leisure Event", "Evento de Ocio"),
            ("Web Event", "Evento Web"),
            ("Login Event", "Inicio de sesión diario"),
            ("Double Drops", "Recompensas x2"),
            ("Check-in", "Inicio de sesión diario"),
            ("Battle Pass", "Pase de Batalla"),
            ("Grab Your Opening Gifts", "Regalos de Apertura de Versión"),
            ("To Temper Thyself and Journey Far", "Forja tu Camino y Viaja Lejos"),
            ("Angels Support Operation", "Operación de Apoyo de los Ángeles"),
            ("Second Solaris: Dreams Untold", "Segundo Solaris: Sueños No Contados"),
            ("Version Event", "Evento de Versión"),
            ("Limited Banner", "Banner Promocional"),
            ("Cumulative check-in", "Registro acumulativo"),
            ("Requirement:", "Requisito:"),
            ("Trailblaze Level", "Nivel Trazacaminos"),
        ]
        out = s
        for eng, esp in replacements:
            out = re.sub(re.escape(eng), esp, out, flags=re.IGNORECASE)
        return out

    def _load_cache(self) -> dict[str, Any]:
        cache_path = self._storage.paths.market_cache_file
        if not cache_path.exists():
            return {"entries": {}}
        try:
            data = json.loads(cache_path.read_text(encoding="utf-8"))
            if isinstance(data, dict) and isinstance(data.get("entries"), dict):
                return data
        except Exception:
            pass
        return {"entries": {}}

    def _save_cache_entry(self, key: str, data: dict[str, Any], stamp: str) -> None:
        with self._cache_lock:
            cache = self._load_cache()
            entries = cache.setdefault("entries", {})
            entries[key] = {"updated_at": stamp, "data": data}
            if len(entries) > 250:
                oldest = sorted(entries.items(), key=lambda kv: str(kv[1].get("updated_at", "")))
                for old_k, _ in oldest[: len(entries) - 250]:
                    entries.pop(old_k, None)
            atomic_write_json(self._storage.paths.market_cache_file, cache)

    def _get_cached_entry(self, key: str) -> tuple[dict[str, Any], str] | None:
        with self._cache_lock:
            cache = self._load_cache()
            entry = cache.get("entries", {}).get(key)
            if isinstance(entry, dict) and isinstance(entry.get("data"), dict):
                return copy.deepcopy(entry["data"]), str(entry.get("updated_at") or now_local_iso())
            return None

    _WIKI_SKIP_SECTIONS: frozenset[str] = frozenset(
        {
            "véase también",
            "referencias",
            "bibliografía",
            "enlaces externos",
            "notas",
            "notas y referencias",
            "fuentes",
            "galería",
            "see also",
            "references",
            "external links",
            "further reading",
            "notes",
            "bibliography",
            "footnotes",
            "sources",
        }
    )
    _WIKI_SKIP_INFOBOX_KEYS: frozenset[str] = frozenset(
        {
            "imagen",
            "image",
            "pie",
            "pie de imagen",
            "piedefoto",
            "caption",
            "image_caption",
            "alt",
            "alt_imagen",
            "tamaño",
            "tamaño de imagen",
            "image_size",
            "img_size",
            "upright",
            "escudo",
            "bandera",
            "flag",
            "logo",
            "mapa",
            "map",
            "firma",
            "signature",
            "color",
            "estilo",
            "style",
            "class",
            "clase",
            "bgcolor",
            "fgcolor",
            "bg",
            "width",
            "ancho",
            "align",
            "alineación",
            "cabecera",
            "header",
            "module",
            "child",
            "embed",
            "footnotes",
            "notas",
            "título",
            "titulo",
            "title",
            "nombre",
            "name",
            "subtítulo",
            "subtitulo",
            "coordenadas",
            "coordinates",
            "wikidata",
            "commons",
        }
    )

    @staticmethod
    def _safe_wiki_slug(term: str) -> str:
        ascii_slug = re.sub(r"[^a-zA-Z0-9]+", "_", term.strip().lower()).strip("_")
        if ascii_slug:
            return ascii_slug[:48]
        return hashlib.sha1(term.encode("utf-8")).hexdigest()[:16]

    @classmethod
    def _parse_wiki_extract_sections(cls, full_extract: str, max_sections: int = 40) -> tuple[str, list[dict[str, str]]]:
        """Separa la introducción y hasta `max_sections` secciones desde `explaintext=1&exsectionformat=wiki`."""
        text = str(full_extract or "").replace("\r\n", "\n").strip()
        if not text:
            return "", []

        header_re = re.compile(r"^\s*(={2,6})\s*(.+?)\s*\1\s*$")
        intro_lines: list[str] = []
        raw_sections: list[tuple[str, list[str]]] = []
        current_title: str | None = None
        current_lines: list[str] = []

        for line in text.split("\n"):
            m = header_re.match(line)
            if m:
                level = len(m.group(1))
                sec_title = m.group(2).strip()
                if level == 2 or current_title is None:
                    if current_title is not None:
                        raw_sections.append((current_title, current_lines))
                    current_title = sec_title
                    current_lines = []
                else:
                    hashes = "#" * min(6, level)
                    current_lines.append(f"{hashes} {sec_title}")
            else:
                if current_title is None:
                    intro_lines.append(line)
                else:
                    current_lines.append(line)

        if current_title is not None:
            raw_sections.append((current_title, current_lines))

        intro = re.sub(r"\n{3,}", "\n\n", "\n".join(intro_lines)).strip()
        sections: list[dict[str, str]] = []
        for sec_title, lines in raw_sections:
            if sec_title.lower() in cls._WIKI_SKIP_SECTIONS:
                continue
            body = re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip()
            if not body:
                continue
            sections.append({"title": sec_title, "content": body})
            if len(sections) >= max_sections:
                break

        return intro, sections

    @staticmethod
    def _extract_short_description(wikitext: str) -> str:
        if not wikitext:
            return ""
        m = re.search(
            r"\{\{\s*(?:Short description|Descripción corta)\s*\|\s*([^|}\n]+)",
            wikitext,
            re.IGNORECASE,
        )
        return m.group(1).strip() if m else ""

    @staticmethod
    def _resolve_wiki_template_inner(inner: str) -> str:
        parts = inner.split("|")
        tpl_name = parts[0].strip().lower()
        args = [p.strip() for p in parts[1:]]
        pos_args = [a for a in args if a and not re.match(r"^[a-zA-Z0-9_\- ]+\s*=", a)]

        if tpl_name in {"fecha", "fecha de inicio", "fecha de fallecimiento"}:
            skip_flags = {"edad", "año", "mes", "día", "dia", "link", "nolink", "sí", "si", "no"}
            date_parts = [a for a in pos_args if a.lower() not in skip_flags]
            if len(date_parts) >= 3:
                if all(p.isdigit() for p in date_parts[:3]):
                    return f"{date_parts[0]}/{date_parts[1]}/{date_parts[2]}"
                return " ".join(date_parts[:3])
            return " ".join(date_parts)

        if tpl_name in {
            "birth date",
            "birth date and age",
            "bda",
            "death date",
            "death date and age",
            "dda",
            "start date",
            "start date and age",
            "end date",
            "fecha nacimiento",
            "fecha fallecimiento",
        }:
            nums = [a for a in pos_args if a.isdigit()]
            if len(nums) >= 3:
                return f"{nums[0]}-{int(nums[1]):02d}-{int(nums[2]):02d}"
            if nums:
                return "-".join(nums)
            return " ".join(pos_args[:3])

        if tpl_name in {"ubl", "unbulleted list", "plainlist", "flatlist", "hlist", "lista", "cslist"}:
            return ", ".join(pos_args)

        if tpl_name in {"nowrap", "small", "big", "url", "sitio web", "official website"}:
            return pos_args[0] if pos_args else ""

        if tpl_name in {"lang", "lang-en", "lang-es", "lang-fr", "lang-de", "lang-la", "en", "es"}:
            if tpl_name == "lang" and len(pos_args) >= 2:
                return pos_args[1]
            return pos_args[0] if pos_args else ""

        if tpl_name in {"flag", "bandera", "bandera2", "flagcountry", "país", "pais"}:
            return pos_args[0] if pos_args else ""

        if tpl_name in {"convert", "cvt"} and len(pos_args) >= 2:
            return f"{pos_args[0]} {pos_args[1]}"

        return ""

    @classmethod
    def _clean_wikitext_value(cls, raw: str) -> str:
        """Limpia sintaxis wikitext (`[[links]]`, `{{templates}}`, HTML y `<ref>`) a texto legible."""
        if not raw:
            return ""
        text = str(raw)
        # Comentarios HTML y referencias bibliográficas
        text = re.sub(r"<!--.*?-->", " ", text, flags=re.DOTALL)
        text = re.sub(r"<ref\b[^>]*/>", " ", text, flags=re.IGNORECASE)
        text = re.sub(r"<ref\b[^>]*>.*?</ref>", " ", text, flags=re.IGNORECASE | re.DOTALL)
        # Saltos de línea y listas HTML
        text = re.sub(r"<\s*br\s*/?\s*>", ", ", text, flags=re.IGNORECASE)
        text = re.sub(r"</\s*(?:p|li|div)\s*>", ", ", text, flags=re.IGNORECASE)
        text = re.sub(r"<[^>]+>", " ", text)
        text = html.unescape(text)

        # Resolver plantillas anidadas de adentro hacia afuera
        inner_tpl_re = re.compile(r"\{\{([^{}]*)\}\}")
        for _ in range(10):
            new_text, count = inner_tpl_re.subn(lambda m: cls._resolve_wiki_template_inner(m.group(1)), text)
            text = new_text
            if count == 0:
                break
        # Descartar restos de plantillas abiertas o malformadas
        text = re.sub(r"\{\{[^{}]*\}\}", "", text)

        # Enlaces de archivo/categoría fuera
        text = re.sub(
            r"\[\[\s*(?:File|Archivo|Image|Imagen|Category|Categoría)\s*:[^\]]*\]\]",
            " ",
            text,
            flags=re.IGNORECASE,
        )
        # Wikilinks [[target|label]] -> label y [[target]] -> target
        text = re.sub(r"\[\[[^\[\]|]+\|([^\[\]]+)\]\]", r"\1", text)
        text = re.sub(r"\[\[([^\[\]#]+)(?:#[^\[\]]*)?\]\]", r"\1", text)
        # Enlaces externos [https://... label] -> label
        text = re.sub(r"\[https?://[^\s\]]+\s+([^\]]+)\]", r"\1", text)
        text = re.sub(r"\[https?://[^\s\]]+\]", "", text)

        # Énfasis wiki y listas con viñetas
        text = text.replace("'''", "").replace("''", "")
        lines = [ln.lstrip("*#: \t").strip() for ln in text.splitlines()]
        text = ", ".join(ln for ln in lines if ln)
        text = re.sub(r"(?:,\s*){2,}", ", ", text)
        text = re.sub(r"\s+", " ", text).strip(" ,;·•-|")
        if len(text) > 180:
            text = text[:177].rsplit(" ", 1)[0].rstrip(" ,;") + "..."
        return text

    @classmethod
    def _parse_wiki_infobox_attributes(cls, wikitext: str, max_attrs: int = 12) -> list[dict[str, str]]:
        """Extrae hasta `max_attrs` filas clave/valor desde `{{Ficha ...}}` o `{{Infobox ...}}`."""
        if not wikitext:
            return []
        m = re.search(r"\{\{\s*(?:Ficha|Infobox)\b", wikitext, re.IGNORECASE)
        if not m:
            return []

        start = m.start()
        depth = 0
        end = -1
        limit = min(len(wikitext), start + 50000)
        idx = start
        while idx < limit - 1:
            two = wikitext[idx : idx + 2]
            if two == "{{":
                depth += 1
                idx += 2
                continue
            if two == "}}":
                depth -= 1
                idx += 2
                if depth <= 0:
                    end = idx
                    break
                continue
            idx += 1

        block = wikitext[start + 2 : (end - 2 if end > start + 2 else limit)]
        # Separar parámetros únicamente en pipes `|` de nivel superior
        chunks: list[str] = []
        buf: list[str] = []
        brace_d = 0
        bracket_d = 0
        i = 0
        n = len(block)
        while i < n:
            two = block[i : i + 2]
            if two == "{{":
                brace_d += 1
                buf.append(two)
                i += 2
                continue
            if two == "}}":
                brace_d = max(0, brace_d - 1)
                buf.append(two)
                i += 2
                continue
            if two == "[[":
                bracket_d += 1
                buf.append(two)
                i += 2
                continue
            if two == "]]":
                bracket_d = max(0, bracket_d - 1)
                buf.append(two)
                i += 2
                continue
            ch = block[i]
            if ch == "|" and brace_d == 0 and bracket_d == 0:
                chunks.append("".join(buf))
                buf = []
            else:
                buf.append(ch)
            i += 1
        if buf:
            chunks.append("".join(buf))

        attrs: list[dict[str, str]] = []
        seen_keys: set[str] = set()
        for chunk in chunks[1:]:
            if "=" not in chunk:
                continue
            raw_k, raw_v = chunk.split("=", 1)
            key_clean = re.sub(r"\s+", " ", raw_k.replace("_", " ").strip())
            if not key_clean:
                continue
            key_low = key_clean.lower()
            if key_low in cls._WIKI_SKIP_INFOBOX_KEYS or any(
                key_low.startswith(pref) for pref in ("imagen", "image", "pie ", "caption", "alt ", "color")
            ):
                continue
            val_clean = cls._clean_wikitext_value(raw_v)
            if not val_clean or len(val_clean) < 2:
                continue
            if key_low in seen_keys:
                continue
            seen_keys.add(key_low)
            label = key_clean[:1].upper() + key_clean[1:]
            attrs.append({"key": label, "value": val_clean})
            if len(attrs) >= max_attrs:
                break

        return attrs

    @staticmethod
    def _seed_fallback(kind: str, query: dict[str, Any], stamp: str) -> dict[str, Any]:
        if kind == "atlas_search":
            q_raw = str(query.get("q") or "").strip().lower()
            seeds = [
                {"name": "Buenos Aires", "country": "Argentina", "country_code": "AR", "lat": -34.6037, "lon": -58.3816, "timezone": "America/Argentina/Buenos_Aires", "utc_offset_hours": -3.0, "temperature_c": 22.4, "population": 15594428},
                {"name": "Madrid", "country": "España", "country_code": "ES", "lat": 40.4168, "lon": -3.7038, "timezone": "Europe/Madrid", "utc_offset_hours": 1.0, "temperature_c": 16.2, "population": 3266126},
                {"name": "Nueva York", "country": "Estados Unidos", "country_code": "US", "lat": 40.7128, "lon": -74.006, "timezone": "America/New_York", "utc_offset_hours": -5.0, "temperature_c": 12.8, "population": 8804190},
                {"name": "Londres", "country": "Reino Unido", "country_code": "GB", "lat": 51.5074, "lon": -0.1278, "timezone": "Europe/London", "utc_offset_hours": 0.0, "temperature_c": 11.4, "population": 8982000},
                {"name": "Tokio", "country": "Japón", "country_code": "JP", "lat": 35.6762, "lon": 139.6503, "timezone": "Asia/Tokyo", "utc_offset_hours": 9.0, "temperature_c": 18.1, "population": 13960000},
                {"name": "São Paulo", "country": "Brasil", "country_code": "BR", "lat": -23.5505, "lon": -46.6333, "timezone": "America/Sao_Paulo", "utc_offset_hours": -3.0, "temperature_c": 24.5, "population": 12325232},
            ]
            matched = [s for s in seeds if q_raw in s["name"].lower() or q_raw in s["country"].lower() or q_raw == s["country_code"].lower()]
            return {"query": str(query.get("q") or ""), "results": matched or seeds[:3]}

        if kind == "fintech_yields":
            prev_ars = query.get("prev_ars_tna")
            prev_usd = query.get("prev_usd_tna")
            prev_date = query.get("prev_updated_date")
            ars_res = parse_mercadopago_tna_payload(None, currency="ARS", prev_valid=float(prev_ars) if prev_ars is not None else 32.0, updated_at=prev_date)
            usd_res = parse_mercadopago_tna_payload(None, currency="USD", prev_valid=float(prev_usd) if prev_usd is not None else 2.5, updated_at=prev_date)
            return {
                "source": "offline_cache",
                "mercadopago": {"ars": ars_res, "usd": usd_res},
                "mp_ars_tna": ars_res["tna"],
                "mp_usd_tna": usd_res["tna"],
                "updated_date": ars_res["updated_date"],
                "updated_label": ars_res["updated_label"],
            }

        if kind == "dollars":
            items = [
                {"casa": "oficial", "nombre": "Oficial", "compra": 980.0, "venta": 1020.0, "fechaActualizacion": stamp},
                {"casa": "blue", "nombre": "Blue", "compra": 1110.0, "venta": 1130.0, "fechaActualizacion": stamp},
                {"casa": "bolsa", "nombre": "MEP", "compra": 1070.0, "venta": 1075.0, "fechaActualizacion": stamp},
                {"casa": "contadoconliqui", "nombre": "CCL", "compra": 1090.0, "venta": 1095.0, "fechaActualizacion": stamp},
                {"casa": "cripto", "nombre": "Cripto", "compra": 1100.0, "venta": 1115.0, "fechaActualizacion": stamp},
            ]
            quotes = {q["casa"]: q for q in items}
            quotes["mep"] = quotes["bolsa"]
            quotes["ccl"] = quotes["contadoconliqui"]
            return {"quotes": quotes, "items": items}

        if kind == "inflation":
            # 18 meses realistas para gráficos por sector y cálculo histórico >= 1 año offline
            base_months = [
                ("2025-05-31", 4.1),
                ("2025-06-30", 3.9),
                ("2025-07-31", 4.0),
                ("2025-08-31", 4.2),
                ("2025-09-30", 3.7),
                ("2025-10-31", 3.4),
                ("2025-11-30", 3.2),
                ("2025-12-31", 3.5),
                ("2026-01-31", 3.3),
                ("2026-02-28", 3.1),
                ("2026-03-31", 3.6),
                ("2026-04-30", 3.8),
                ("2026-05-31", 4.0),
                ("2026-06-30", 4.2),
                ("2026-07-31", 3.8),
                ("2026-08-31", 3.5),
                ("2026-09-30", 3.1),
                ("2026-10-31", 2.7),
            ]
            history_items = [{"fecha": f, "valor": v} for f, v in base_months]
            items = history_items[-12:]
            sector_offsets = [
                ("general", "Nivel General (IPC)", 0.0),
                ("alimentos", "Alimentos y bebidas", 0.15),
                ("vivienda", "Vivienda, agua, luz y gas", 0.95),
                ("salud", "Salud", 0.25),
                ("transporte", "Transporte", 0.18),
                ("educacion", "Educación", 0.42),
                ("indumentaria", "Prendas de vestir y calzado", -0.85),
                ("equipamiento", "Equipamiento del hogar", -0.35),
            ]
            sectors = []
            for sec_id, sec_label, delta in sector_offsets:
                sec_series = [
                    {
                        "fecha": row["fecha"],
                        "valor": round(max(0.4, row["valor"] + delta + (((idx % 3) - 1) * 0.15)), 2),
                    }
                    for idx, row in enumerate(history_items)
                ]
                yoy = 1.0
                for pt in sec_series[-12:]:
                    yoy *= 1.0 + (pt["valor"] / 100.0)
                sectors.append(
                    {
                        "id": sec_id,
                        "label": sec_label,
                        "latest_pct": sec_series[-1]["valor"],
                        "interannual_pct": round((yoy - 1.0) * 100.0, 1),
                        "series": sec_series,
                    }
                )
            cum_12 = 1.0
            for pt in items:
                cum_12 *= 1.0 + (pt["valor"] / 100.0)
            return {
                "latest": dict(history_items[-1]),
                "items": items,
                "history": history_items,
                "interannual_pct": round((cum_12 - 1.0) * 100.0, 1),
                "sectors": sectors,
                "sectors_source": "Referencia offline",
                "sectors_date": history_items[-1]["fecha"],
            }

        if kind in MarketDataService.DATA912_KINDS:
            seed_map = {
                "arg_cedears": [
                    ("AAPL", 28500.0, 1.15),
                    ("MSFT", 41200.0, 0.84),
                    ("NVDA", 19800.0, 2.35),
                    ("MELI", 34500.0, -0.45),
                    ("SPY", 31200.0, 0.62),
                ],
                "arg_stocks": [
                    ("GGAL", 6450.0, 1.8),
                    ("YPFD", 32100.0, 1.25),
                    ("PAMP", 3420.0, -0.6),
                    ("BMA", 9850.0, 0.95),
                ],
                "arg_bonds": [
                    ("AL30", 68500.0, 0.72),
                    ("GD30", 71200.0, 0.85),
                    ("AL35", 62400.0, 0.4),
                ],
                "usa_stocks": [
                    ("AAPL", 225.4, 1.03),
                    ("MSFT", 428.1, 0.75),
                    ("NVDA", 138.6, 2.15),
                    ("GOOGL", 176.2, -0.32),
                ],
            }
            currency = "USD" if kind == "usa_stocks" else "ARS"
            items = [
                {
                    "symbol": sym,
                    "ticker": sym,
                    "price": price,
                    "change_pct": chg,
                    "bid": round(price * 0.998, 4),
                    "ask": round(price * 1.002, 4),
                    "volume": 10000,
                    "currency": currency,
                }
                for sym, price, chg in seed_map[kind]
            ]
            return {"items": items, "by_symbol": {it["symbol"]: it for it in items}}

        if kind == "yahoo":
            ticker = str(query.get("ticker", "AAPL")).upper()
            is_ar = ticker.endswith(".BA")
            base = 6450.0 if is_ar else 225.4
            prev = round(base * 0.99, 4)
            spark = [round(base * f, 4) for f in (0.975, 0.982, 0.988, 0.99, 1.0)]
            return {
                "ticker": ticker,
                "price": base,
                "prev_close": prev,
                "change_pct": round(((base - prev) / prev) * 100.0, 2),
                "sparkline": spark,
                "currency": "ARS" if is_ar else "USD",
            }

        if kind == "crypto":
            raw_ids = [s.strip().lower() for s in str(query.get("ids", "bitcoin,ethereum")).split(",") if s.strip()]
            raw_vs = [s.strip().lower() for s in str(query.get("vs", "usd,ars")).split(",") if s.strip()]
            defaults = {
                "bitcoin": {"usd": 91250.0, "ars": 102200000.0, "chg": 1.45},
                "ethereum": {"usd": 3180.0, "ars": 3561600.0, "chg": 0.92},
                "tether": {"usd": 1.0, "ars": 1120.0, "chg": 0.01},
                "solana": {"usd": 205.0, "ars": 229600.0, "chg": 2.3},
            }
            prices: dict[str, dict[str, float]] = {}
            for cid in raw_ids or ["bitcoin"]:
                ref = defaults.get(cid, {"usd": 100.0, "ars": 112000.0, "chg": 0.0})
                row: dict[str, float] = {}
                for cur in raw_vs or ["usd"]:
                    row[cur] = ref.get(cur, ref["usd"])
                    row[f"{cur}_24h_change"] = ref["chg"]
                prices[cid] = row
            return {"ids": raw_ids or ["bitcoin"], "vs": raw_vs or ["usd"], "prices": prices}

        if kind == "wikipedia":
            term = str(query.get("term", "")).strip()
            lang = str(query.get("lang") or "es").strip().lower()
            if lang not in {"es", "en"}:
                lang = "es"
            offline_msg = (
                "No Wikipedia connection or entry not found. Complete details manually in offline mode."
                if lang == "en"
                else "Sin conexión a Wikipedia o entrada no encontrada. Completa los detalles manualmente en modo offline."
            )
            return {
                "term": term,
                "title": term,
                "description": "",
                "extract": offline_msg,
                "summary": offline_msg,
                "url": "",
                "lang": lang,
                "image_rel_path": "",
                "image_url": "",
                "originalimage": "",
                "thumbnail": "",
                "sections": [],
                "attributes": [],
            }

        return {}

    def _download_wiki_image(self, src_img: str, title_or_term: str) -> tuple[str, str]:
        if not isinstance(src_img, str) or not (src_img.startswith("https://") or src_img.startswith("http://")):
            return "", ""
        try:
            img_bytes = self._http_get_bytes(src_img, accept="image/*", max_bytes=15 * 1024 * 1024)
            _, ext = detect_media_ext_by_magic(img_bytes)
            slug = self._safe_wiki_slug(title_or_term)
            fname = f"wiki_{slug}.{ext}"
            dest = ensure_path_within(self._storage.paths.media_dir / fname, self._storage.paths.media_dir)
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(img_bytes)
            return f"data/media/{fname}", QUrl.fromLocalFile(str(dest)).toString()
        except Exception:
            return "", ""

    def _fetch_wikipedia_mediawiki(self, term: str, lang: str) -> dict[str, Any]:
        params = {
            "action": "query",
            "prop": "extracts|revisions|pageimages|info",
            "explaintext": "1",
            "exsectionformat": "wiki",
            "rvprop": "content",
            "rvslots": "main",
            "piprop": "original|thumbnail",
            "pithumbsize": "1400",
            "inprop": "url",
            "redirects": "1",
            "format": "json",
            "titles": term,
        }
        api_url = f"https://{lang}.wikipedia.org/w/api.php?{urllib.parse.urlencode(params)}"
        raw = self._http_get_json(api_url)
        pages_raw = ((raw or {}).get("query") or {}).get("pages") if isinstance(raw, dict) else None
        page: dict[str, Any] | None = None
        if isinstance(pages_raw, dict):
            for candidate in pages_raw.values():
                if isinstance(candidate, dict):
                    page = candidate
                    break
        elif isinstance(pages_raw, list) and pages_raw and isinstance(pages_raw[0], dict):
            page = pages_raw[0]

        if not isinstance(page, dict) or "missing" in page or int(page.get("pageid", 0) or 0) < 0:
            raise ValueError("Wikipedia article not found in MediaWiki API")

        title = str(page.get("title") or term)
        full_extract = str(page.get("extract") or "")
        intro, sections = self._parse_wiki_extract_sections(full_extract)

        wikitext = ""
        revs = page.get("revisions")
        if isinstance(revs, list) and revs and isinstance(revs[0], dict):
            rev0 = revs[0]
            slots = rev0.get("slots")
            if isinstance(slots, dict) and isinstance(slots.get("main"), dict):
                wikitext = str(slots["main"].get("*") or slots["main"].get("content") or "")
            elif "*" in rev0 or "content" in rev0:
                wikitext = str(rev0.get("*") or rev0.get("content") or "")

        attributes = self._parse_wiki_infobox_attributes(wikitext)
        description = str(page.get("description") or "")
        if not description:
            terms_desc = ((page.get("terms") or {}).get("description") or []) if isinstance(page.get("terms"), dict) else []
            if isinstance(terms_desc, list) and terms_desc:
                description = str(terms_desc[0] or "")
        if not description:
            description = self._extract_short_description(wikitext)

        orig_src = str(((page.get("original") or {}).get("source")) or "")
        thumb_src = str(((page.get("thumbnail") or {}).get("source")) or "")
        src_img = orig_src or thumb_src
        img_rel, img_local_url = self._download_wiki_image(src_img, title or term)

        encoded_title = urllib.parse.quote(title.replace(" ", "_"), safe="")
        page_url = str(page.get("fullurl") or page.get("canonicalurl") or f"https://{lang}.wikipedia.org/wiki/{encoded_title}")
        summary_text = intro or description or (sections[0]["content"] if sections else "")

        return {
            "term": term,
            "title": title,
            "description": description,
            "extract": intro or summary_text,
            "summary": summary_text,
            "url": page_url,
            "lang": lang,
            "image_rel_path": img_rel,
            "image_url": img_local_url or src_img,
            "originalimage": orig_src,
            "thumbnail": thumb_src,
            "sections": sections,
            "attributes": attributes,
        }

    def _fetch_wikipedia_rest_summary(self, term: str, lang: str) -> dict[str, Any]:
        encoded = urllib.parse.quote(term.replace(" ", "_"), safe="")
        url = f"https://{lang}.wikipedia.org/api/rest_v1/page/summary/{encoded}"
        raw = self._http_get_json(url)
        if not isinstance(raw, dict) or raw.get("type") == "https://mediawiki.org/wiki/HyperSwitch/errors/not_found":
            raise ValueError("Wikipedia article not found")
        title = str(raw.get("title") or term)
        description = str(raw.get("description") or "")
        extract = str(raw.get("extract") or description or "")
        orig_src = str((raw.get("originalimage") or {}).get("source") or "")
        thumb_src = str((raw.get("thumbnail") or {}).get("source") or "")
        src_img = orig_src or thumb_src
        img_rel, img_local_url = self._download_wiki_image(src_img, title or term)
        desktop_url = (((raw.get("content_urls") or {}).get("desktop") or {}).get("page")) or ""
        page_url = str(desktop_url or f"https://{lang}.wikipedia.org/wiki/{encoded}")
        return {
            "term": term,
            "title": title,
            "description": description,
            "extract": extract,
            "summary": extract,
            "url": page_url,
            "lang": lang,
            "image_rel_path": img_rel,
            "image_url": img_local_url or src_img,
            "originalimage": orig_src,
            "thumbnail": thumb_src,
            "sections": [],
            "attributes": [],
        }

    def _fetch_live(self, kind: str, query: dict[str, Any], stamp: str) -> dict[str, Any]:
        if kind == "fintech_yields":
            prev_ars = query.get("prev_ars_tna")
            prev_usd = query.get("prev_usd_tna")
            prev_date = query.get("prev_updated_date")
            try:
                prev_ars_f = float(prev_ars) if prev_ars is not None else None
            except (TypeError, ValueError):
                prev_ars_f = None
            try:
                prev_usd_f = float(prev_usd) if prev_usd is not None else None
            except (TypeError, ValueError):
                prev_usd_f = None
            raw_primary = None
            source_used = "offline_cache"
            for url_cand, src_name in (
                ("https://api.argentinadatos.com/v1/finanzas/rendimientos", "argentinadatos_rendimientos"),
                ("https://api.argentinadatos.com/v1/finanzas/fci/mercadoDinero/ultimo", "argentinadatos_fci_fallback"),
            ):
                try:
                    req = urllib.request.Request(
                        url_cand,
                        headers={"User-Agent": "AEGIS-Terminal/Ag47", "Accept": "application/json"},
                    )
                    with urllib.request.urlopen(req, timeout=3.5) as resp:
                        parsed = json.loads(resp.read().decode("utf-8"))
                    if isinstance(parsed, list) and parsed:
                        raw_primary = parsed
                        source_used = src_name
                        break
                except Exception:
                    continue
            ars_res = parse_mercadopago_tna_payload(raw_primary, currency="ARS", prev_valid=prev_ars_f, updated_at=prev_date)
            usd_res = parse_mercadopago_tna_payload(raw_primary, currency="USD", prev_valid=prev_usd_f, updated_at=prev_date)
            return {
                "source": source_used,
                "mercadopago": {
                    "ars": ars_res,
                    "usd": usd_res,
                },
                "mp_ars_tna": ars_res["tna"],
                "mp_usd_tna": usd_res["tna"],
                "updated_date": ars_res["updated_date"],
                "updated_label": ars_res["updated_label"],
            }

        if kind == "dollars":
            raw = self._http_get_json("https://dolarapi.com/v1/dolares")
            if not isinstance(raw, list):
                raise ValueError("Invalid dolarapi response")
            items = []
            quotes: dict[str, Any] = {}
            for row in raw:
                if not isinstance(row, dict):
                    continue
                casa = str(row.get("casa", "")).lower().strip()
                item = {
                    "casa": casa,
                    "nombre": str(row.get("nombre") or casa.title()),
                    "compra": float(row.get("compra") or 0),
                    "venta": float(row.get("venta") or 0),
                    "fechaActualizacion": str(row.get("fechaActualizacion") or stamp),
                }
                items.append(item)
                if casa:
                    quotes[casa] = item
            if "bolsa" in quotes and "mep" not in quotes:
                quotes["mep"] = quotes["bolsa"]
            if "contadoconliqui" in quotes and "ccl" not in quotes:
                quotes["ccl"] = quotes["contadoconliqui"]
            return {"quotes": quotes, "items": items}

        if kind == "inflation":
            tail: list[dict[str, Any]] = []
            try:
                raw = self._http_get_json("https://api.argentinadatos.com/v1/finanzas/indices/inflacion")
                if isinstance(raw, list) and raw:
                    cleaned = [
                        {"fecha": str(r.get("fecha", "")), "valor": float(r.get("valor", 0))}
                        for r in raw
                        if isinstance(r, dict) and r.get("valor") is not None
                    ]
                    tail = cleaned[-72:]
            except Exception:
                tail = []

            sectors_spec = [
                ("148.3_INIVELNAL_DICI_M_26", "general", "Nivel General (IPC Nacional)"),
                ("146.3_IALIMENNAL_DICI_M_45", "alimentos", "Alimentos y bebidas no alcohólicas"),
                ("146.3_IVIVIENNAL_DICI_M_52", "vivienda", "Vivienda, agua, electricidad y gas"),
                ("146.3_ISALUDNAL_DICI_M_18", "salud", "Salud"),
                ("146.3_ITRANSPNAL_DICI_M_23", "transporte", "Transporte"),
                ("146.3_IEDUCACNAL_DICI_M_22", "educacion", "Educación"),
                ("146.3_IRESTAUNAL_DICI_M_33", "restaurantes", "Restaurantes y hoteles"),
                ("146.3_IEQUIPANAL_DICI_M_46", "equipamiento", "Equipamiento y hogar"),
                ("146.3_IPRENDANAL_DICI_M_35", "indumentaria", "Prendas de vestir y calzado"),
                ("146.3_IRECREANAL_DICI_M_31", "recreacion", "Recreación y cultura"),
                ("146.3_IBEBIDANAL_DICI_M_39", "bebidas", "Bebidas alcohólicas y tabaco"),
                ("146.3_IBIENESNAL_DICI_M_36", "bienes_varios", "Bienes y servicios varios"),
            ]
            sectors: list[dict[str, Any]] = []
            sectors_date = ""
            try:
                ids_param = ",".join(s[0] for s in sectors_spec)
                indec_url = f"https://apis.datos.gob.ar/series/api/series/?ids={ids_param}&limit=37&sort=desc"
                indec_raw = self._http_get_json(indec_url)
                rows_desc = indec_raw.get("data") if isinstance(indec_raw, dict) else None
                if isinstance(rows_desc, list) and len(rows_desc) >= 2:
                    rows_asc = list(reversed(rows_desc))
                    sectors_date = str(rows_asc[-1][0] or "")
                    for col_idx, (_, sec_id, sec_label) in enumerate(sectors_spec, start=1):
                        monthly_pts: list[dict[str, Any]] = []
                        valid_indices: list[tuple[str, float]] = []
                        for r in rows_asc:
                            if not isinstance(r, list) or len(r) <= col_idx:
                                continue
                            val = r[col_idx]
                            if isinstance(val, (int, float)) and val > 0:
                                valid_indices.append((str(r[0]), float(val)))
                        for j in range(1, len(valid_indices)):
                            dt_cur, v_cur = valid_indices[j]
                            _, v_prev = valid_indices[j - 1]
                            mom = round(((v_cur / v_prev) - 1.0) * 100.0, 2)
                            monthly_pts.append({"fecha": dt_cur, "valor": mom})
                        yoy_pct = None
                        if len(valid_indices) >= 13:
                            yoy_pct = round(((valid_indices[-1][1] / valid_indices[-13][1]) - 1.0) * 100.0, 1)
                        latest_pct = monthly_pts[-1]["valor"] if monthly_pts else 0.0
                        sectors.append(
                            {
                                "id": sec_id,
                                "label": sec_label,
                                "latest_pct": latest_pct,
                                "interannual_pct": yoy_pct,
                                "series": monthly_pts[-36:],
                            }
                        )
                    if not tail and sectors and sectors[0]["series"]:
                        tail = sectors[0]["series"][-36:]
            except Exception:
                sectors = []

            if not tail:
                raise ValueError("Invalid inflation response")

            last_12 = tail[-12:]
            cum_12m = 1.0
            for pt in last_12:
                cum_12m *= 1.0 + (float(pt.get("valor", 0)) / 100.0)
            interannual_pct = (
                sectors[0]["interannual_pct"]
                if sectors and sectors[0].get("interannual_pct") is not None
                else round((cum_12m - 1.0) * 100.0, 1)
            )
            return {
                "latest": tail[-1],
                "items": last_12,
                "history": tail,
                "interannual_pct": interannual_pct,
                "sectors": sectors,
                "sectors_source": "INDEC (datos.gob.ar)" if sectors else "ArgentinaDatos (IPC General)",
                "sectors_date": sectors_date or str(tail[-1].get("fecha", "")),
            }

        if kind in self.DATA912_KINDS:
            raw = self._http_get_json(f"https://data912.com/live/{kind}")
            if not isinstance(raw, list):
                raise ValueError("Invalid data912 response")
            currency = "USD" if kind == "usa_stocks" else "ARS"
            items = []
            by_symbol: dict[str, Any] = {}
            wanted = str(query.get("ticker") or query.get("symbol") or "").strip().upper()
            for r in raw:
                if not isinstance(r, dict):
                    continue
                sym = str(r.get("symbol") or r.get("ticker") or "").strip().upper()
                if not sym:
                    continue
                price = float(r.get("c") or r.get("last") or r.get("px_ask") or r.get("px_bid") or 0)
                chg = float(r.get("pct_change") or 0)
                item = {
                    "symbol": sym,
                    "ticker": sym,
                    "price": round(price, 4),
                    "change_pct": round(chg, 4),
                    "bid": float(r.get("px_bid") or 0),
                    "ask": float(r.get("px_ask") or 0),
                    "volume": float(r.get("v") or r.get("q") or 0),
                    "currency": currency,
                }
                by_symbol[sym] = item
                if not wanted or sym == wanted:
                    items.append(item)
            return {"items": items[:250], "by_symbol": by_symbol}

        if kind == "yahoo":
            ticker = str(query["ticker"]).upper()
            q_ticker = urllib.parse.quote(ticker, safe=".-^=")
            url = f"https://query1.finance.yahoo.com/v8/finance/chart/{q_ticker}?interval=1d&range=5d"
            raw = self._http_get_json(url)
            res = raw["chart"]["result"][0]
            meta = res.get("meta", {})
            closes_raw = res.get("indicators", {}).get("quote", [{}])[0].get("close", [])
            closes = [
                round(float(c), 4)
                for c in closes_raw
                if isinstance(c, (int, float)) and math.isfinite(float(c))
            ]
            price = meta.get("regularMarketPrice")
            if price is None or not math.isfinite(float(price)):
                price = closes[-1] if closes else 0.0
            price_f = round(float(price), 4)
            prev_raw = meta.get("chartPreviousClose") or meta.get("previousClose")
            if prev_raw is None or not math.isfinite(float(prev_raw)):
                prev_raw = closes[-2] if len(closes) >= 2 else price_f
            prev_f = round(float(prev_raw), 4)
            chg_pct = round(((price_f - prev_f) / prev_f) * 100.0, 2) if prev_f else 0.0
            return {
                "ticker": ticker,
                "price": price_f,
                "prev_close": prev_f,
                "change_pct": chg_pct,
                "sparkline": closes[-30:],
                "currency": str(meta.get("currency") or "USD"),
            }

        if kind == "crypto":
            ids_str = ",".join(query["ids"])
            vs_str = ",".join(query["vs"])
            url = (
                "https://api.coingecko.com/api/v3/simple/price?"
                + urllib.parse.urlencode(
                    {"ids": ids_str, "vs_currencies": vs_str, "include_24hr_change": "true"}
                )
            )
            raw = self._http_get_json(url)
            if not isinstance(raw, dict):
                raise ValueError("Invalid coingecko response")
            return {"ids": query["ids"], "vs": query["vs"], "prices": raw}

        if kind == "wikipedia":
            term = str(query["term"]).strip()
            lang = str(query.get("lang") or "es").strip().lower()
            if lang not in {"es", "en"}:
                lang = "es"
            try:
                return self._fetch_wikipedia_mediawiki(term, lang)
            except Exception:
                return self._fetch_wikipedia_rest_summary(term, lang)

        if kind == "atlas_search":
            q_str = str(query.get("q") or "").strip()
            lang = str(query.get("lang") or "es").strip().lower()
            geo_url = (
                "https://geocoding-api.open-meteo.com/v1/search?"
                + urllib.parse.urlencode(
                    {"name": q_str, "count": 6, "language": "en" if lang == "en" else "es", "format": "json"}
                )
            )
            raw_geo = self._http_get_json(geo_url)
            raw_results = raw_geo.get("results") if isinstance(raw_geo, dict) else []
            if not isinstance(raw_results, list) or not raw_results:
                raise ValueError("No geocoding results")
            results = []
            for idx, item in enumerate(raw_results[:6]):
                if not isinstance(item, dict):
                    continue
                lat = float(item.get("latitude") or 0.0)
                lon = float(item.get("longitude") or 0.0)
                tz_name = str(item.get("timezone") or "UTC")
                temp_c = None
                utc_offset_hours = 0.0
                if idx == 0:
                    try:
                        wx_url = (
                            "https://api.open-meteo.com/v1/forecast?"
                            + urllib.parse.urlencode(
                                {"latitude": lat, "longitude": lon, "current_weather": "true", "timezone": "auto"}
                            )
                        )
                        wx = self._http_get_json(wx_url)
                        if isinstance(wx, dict):
                            cw = wx.get("current_weather") or {}
                            if isinstance(cw, dict) and cw.get("temperature") is not None:
                                temp_c = float(cw.get("temperature"))
                            if wx.get("utc_offset_seconds") is not None:
                                utc_offset_hours = round(float(wx.get("utc_offset_seconds")) / 3600.0, 1)
                    except Exception:
                        pass
                results.append(
                    {
                        "name": str(item.get("name") or q_str),
                        "country": str(item.get("country") or ""),
                        "country_code": str(item.get("country_code") or "").upper(),
                        "admin1": str(item.get("admin1") or ""),
                        "lat": round(lat, 4),
                        "lon": round(lon, 4),
                        "timezone": tz_name,
                        "utc_offset_hours": utc_offset_hours,
                        "temperature_c": temp_c,
                        "population": int(item.get("population") or 0),
                    }
                )
            return {"query": q_str, "results": results}

        if kind == "image_proxy":
            img_url = str(query.get("url") or "").strip()
            data_url = self._download_image_as_data_url(img_url)
            return {"url": img_url, "data_url": data_url}

        if kind == "gacha_info":
            code = str(query.get("code") or "sr").strip().lower()
            allowed_gachas = {
                "sr": "Honkai: Star Rail",
                "ys": "Genshin Impact",
                "zzz": "Zenless Zone Zero",
                "ww": "Wuthering Waves",
                "ak": "Arknights",
                "ak_ef": "Arknights: Endfield",
                "ba": "Blue Archive",
                "nikke": "GODDESS OF VICTORY: NIKKE",
            }
            if code not in allowed_gachas:
                raise ValueError(f"Unsupported gacha code: {code}")
            if code in {"sr", "ys", "zzz", "ww"}:
                url = f"https://starrailassistant.top/api/v1/activity/{code}-en-US.json"
                raw = self._http_get_json(url)
                if not isinstance(raw, dict):
                    raise ValueError("Invalid gacha API response")
                raw_acts = raw.get("activities") if isinstance(raw.get("activities"), list) else []
                es_acts = []
                for act in raw_acts:
                    if not isinstance(act, dict):
                        continue
                    act_cover = self._download_image_as_data_url(str(act.get("cover") or ""))
                    es_acts.append(
                        {
                            "name": self._localize_gacha_text_es(str(act.get("name") or "")),
                            "kind": self._localize_gacha_text_es(str(act.get("kind") or "Evento")),
                            "description": self._localize_gacha_text_es(str(act.get("description") or "")),
                            "startTime": str(act.get("startTime") or ""),
                            "endTime": str(act.get("endTime") or ""),
                            "cover": act_cover,
                        }
                    )
                cover_raw = str(raw.get("cover") or "")
                cover_data = self._download_image_as_data_url(cover_raw)
                if not cover_data:
                    for a in raw_acts:
                        if isinstance(a, dict) and a.get("cover"):
                            cover_data = self._download_image_as_data_url(str(a.get("cover")))
                            if cover_data:
                                break
                if not cover_data:
                    try:
                        wiki_res = self._fetch_wikipedia_mediawiki(allowed_gachas[code], "es")
                        cover_data = self._download_image_as_data_url(str(wiki_res.get("image_url") or ""))
                    except Exception:
                        pass
                return {
                    "code": code,
                    "game": allowed_gachas[code],
                    "version": str(raw.get("version") or ""),
                    "version_name": self._localize_gacha_text_es(str(raw.get("versionName") or "")),
                    "start_time": str(raw.get("startTime") or ""),
                    "end_time": str(raw.get("endTime") or ""),
                    "cover": cover_data,
                    "activities": es_acts,
                    "source": "starrailassistant+es",
                }
            if code == "ak":
                ver_txt = self._http_get_bytes("https://raw.githubusercontent.com/Kengxxiao/ArknightsGameData_YoStar/main/en_US/gamedata/excel/data_version.txt").decode("utf-8", errors="replace")
                m_ver = re.search(r"VersionControl:([^\s]+)", ver_txt)
                ver_str = m_ver.group(1) if m_ver else "Global"
                cover_data = ""
                try:
                    wiki_res = self._fetch_wikipedia_mediawiki("Arknights", "es")
                    cover_data = self._download_image_as_data_url(str(wiki_res.get("image_url") or ""))
                except Exception:
                    pass
                return {
                    "code": "ak",
                    "game": "Arknights",
                    "version": ver_str,
                    "version_name": "Arknights Global (YoStar Datos en Vivo)",
                    "start_time": "",
                    "end_time": "",
                    "cover": cover_data,
                    "activities": [
                        {
                            "name": "Contingency Contract / Eventos Activos Global",
                            "kind": "Sincronización Oficial YoStar",
                            "description": f"Datos oficiales de Arknights Global versión {ver_str}. Revisa mantenimiento semanal de servidores YoStar.",
                            "startTime": "",
                            "endTime": "",
                            "cover": "",
                        }
                    ],
                    "source": "arknights_yostar",
                }
            wiki_titles = {
                "ak_ef": ("Arknights: Endfield", "Beta / Lanzamiento Talos-II"),
                "ba": ("Blue Archive", "Servidor Global Nexon"),
                "nikke": ("Goddess of Victory: Nikke", "Campaña Global Shift Up"),
            }
            w_title, w_sub = wiki_titles[code]
            cover_data = ""
            summary_es = w_sub
            try:
                wiki_res = self._fetch_wikipedia_mediawiki(w_title, "es")
                cover_data = self._download_image_as_data_url(str(wiki_res.get("image_url") or ""))
                if wiki_res.get("extract"):
                    summary_es = str(wiki_res["extract"])[:180]
            except Exception:
                try:
                    wiki_res = self._fetch_wikipedia_mediawiki(w_title, "en")
                    cover_data = self._download_image_as_data_url(str(wiki_res.get("image_url") or ""))
                except Exception:
                    pass
            return {
                "code": code,
                "game": allowed_gachas[code],
                "version": "Live",
                "version_name": w_sub,
                "start_time": "",
                "end_time": "",
                "cover": cover_data,
                "activities": [
                    {
                        "name": f"Estado y Recursos: {allowed_gachas[code]}",
                        "kind": "Seguimiento en Español",
                        "description": summary_es,
                        "startTime": "",
                        "endTime": "",
                        "cover": "",
                    }
                ],
                "source": "wikipedia+es",
            }

        raise ValueError(f"Unsupported kind: {kind}")

    def fetch(self, payload: dict[str, Any]) -> dict[str, Any]:
        kind = validate_short_text(payload.get("kind", ""), "kind", max_len=40).lower()
        if kind not in self.VALID_KINDS:
            raise SecurityViolationError("INVALID_MARKET_KIND", f"Tipo de consulta no soportado: {kind}")

        query: dict[str, Any] = {}
        if kind == "yahoo":
            raw_t = validate_short_text(payload.get("ticker", ""), "ticker", max_len=24).upper()
            if not re.match(r"^[A-Z0-9.\-^=]{1,24}$", raw_t):
                raise SecurityViolationError("INVALID_TICKER", "Ticker inválido.")
            query["ticker"] = raw_t
            cache_key = f"yahoo:{raw_t}"
        elif kind == "crypto":
            raw_ids = str(payload.get("ids") or "bitcoin,ethereum,tether")
            raw_vs = str(payload.get("vs") or "usd,ars")
            ids_list = [
                re.sub(r"[^a-z0-9\-]", "", s.strip().lower())
                for s in raw_ids.split(",")
                if s.strip()
            ][:20]
            vs_list = [
                re.sub(r"[^a-z0-9]", "", s.strip().lower())
                for s in raw_vs.split(",")
                if s.strip()
            ][:10]
            query["ids"] = [x for x in ids_list if x] or ["bitcoin"]
            query["vs"] = [x for x in vs_list if x] or ["usd"]
            cache_key = f"crypto:{','.join(query['ids'])}:{','.join(query['vs'])}"
        elif kind == "wikipedia":
            term = validate_short_text(payload.get("term", ""), "term", max_len=160)
            raw_lang = str(payload.get("lang") or "").strip().lower()
            if raw_lang not in {"es", "en"}:
                try:
                    cfg_lang = str(((self._storage.load_config() or {}).get("ui_prefs") or {}).get("language") or "").strip().lower()
                    raw_lang = cfg_lang if cfg_lang in {"es", "en"} else "es"
                except Exception:
                    raw_lang = "es"
            query["term"] = term
            query["lang"] = raw_lang
            cache_key = f"wikipedia:{raw_lang}:{self._safe_wiki_slug(term)}"
        elif kind == "atlas_search":
            q_str = validate_short_text(payload.get("query") or payload.get("q") or "Buenos Aires", "query", max_len=120)
            raw_lang = "en" if str(payload.get("lang") or "").strip().lower() == "en" else "es"
            query["q"] = q_str
            query["lang"] = raw_lang
            cache_key = f"atlas_search:{raw_lang}:{self._safe_wiki_slug(q_str)}"
        elif kind == "image_proxy":
            raw_url = validate_short_text(payload.get("url") or "", "url", max_len=600)
            query["url"] = raw_url
            cache_key = f"imgproxy:{hashlib.sha256(raw_url.encode('utf-8')).hexdigest()[:24]}"
        elif kind == "gacha_info":
            raw_game = validate_short_text(payload.get("game") or payload.get("code") or "sr", "game", max_len=40).lower()
            alias_map = {
                "sr": "sr", "hsr": "sr", "star rail": "sr", "honkai": "sr", "honkai: star rail": "sr",
                "ys": "ys", "genshin": "ys", "genshin impact": "ys",
                "zzz": "zzz", "zenless": "zzz", "zenless zone zero": "zzz",
                "ww": "ww", "wuwa": "ww", "wuthering": "ww", "wuthering waves": "ww",
                "ak": "ak", "arknights": "ak",
                "ak_ef": "ak_ef", "endfield": "ak_ef", "arknights endfield": "ak_ef", "arknights: endfield": "ak_ef",
                "ba": "ba", "blue archive": "ba",
                "nikke": "nikke", "goddess of victory: nikke": "nikke",
            }
            code = alias_map.get(raw_game, re.sub(r"[^a-z_]", "", raw_game))
            if code not in {"sr", "ys", "zzz", "ww", "ak", "ak_ef", "ba", "nikke"}:
                raise SecurityViolationError("INVALID_GACHA_CODE", f"Juego gacha no soportado en API: {raw_game}")
            query["code"] = code
            cache_key = f"gacha_es_v2:{code}"
        else:
            if payload.get("ticker") or payload.get("symbol"):
                query["ticker"] = str(payload.get("ticker") or payload.get("symbol"))
            cache_key = kind

        stamp = now_local_iso()
        force_offline = bool(payload.get("offline_only", False))
        force_live = bool(payload.get("force", False))
        try:
            prefer_cache_ttl = max(0, int(payload.get("prefer_cache_ttl") or 0))
        except (TypeError, ValueError):
            prefer_cache_ttl = 0

        def _format_cached_resp(c_data: dict[str, Any], c_stamp: str) -> dict[str, Any]:
            if kind == "wikipedia" and c_data.get("image_rel_path"):
                rel = str(c_data["image_rel_path"])
                try:
                    valid_rel = validate_media_rel_path(rel)
                    fname = valid_rel.split("/")[-1]
                    fpath = ensure_path_within(self._storage.paths.media_dir / fname, self._storage.paths.media_dir)
                    c_data["image_url"] = QUrl.fromLocalFile(str(fpath)).toString() if fpath.exists() else ""
                except Exception:
                    c_data["image_url"] = ""
            return {**c_data, "kind": kind, "cached": True, "updated_at": c_stamp}

        if not force_offline and not force_live and prefer_cache_ttl > 0:
            cached_fast = self._get_cached_entry(cache_key)
            if cached_fast is not None:
                c_data, c_stamp = cached_fast
                try:
                    parsed_ts = datetime.fromisoformat(str(c_stamp))
                    now_dt = datetime.now(parsed_ts.tzinfo) if parsed_ts.tzinfo else datetime.now()
                    age_sec = (now_dt - parsed_ts).total_seconds()
                    if 0 <= age_sec < prefer_cache_ttl:
                        return _format_cached_resp(c_data, c_stamp)
                except Exception:
                    pass

        if not force_offline:
            try:
                live_data = self._fetch_live(kind, query, stamp)
                self._save_cache_entry(cache_key, live_data, stamp)
                return {**live_data, "kind": kind, "cached": False, "updated_at": stamp}
            except Exception as exc:
                if self._logger:
                    self._logger.warning("MarketDataService fallback (%s): %s", kind, type(exc).__name__)

        cached = self._get_cached_entry(cache_key)
        if cached is not None:
            c_data, c_stamp = cached
            return _format_cached_resp(c_data, c_stamp)

        seed = self._seed_fallback(kind, query, stamp)
        return {**seed, "kind": kind, "cached": True, "seeded": True, "updated_at": stamp}


class AegisBridge(QObject):
    """Único objeto expuesto en QWebChannel con slots explícitos, tipados y validados."""

    marketDataResult = Signal(str, str)
    importProgress = Signal(str)

    RESIZE_EDGES_MAP: dict[str, Qt.Edge] = {
        "left": Qt.Edge.LeftEdge,
        "right": Qt.Edge.RightEdge,
        "top": Qt.Edge.TopEdge,
        "bottom": Qt.Edge.BottomEdge,
        "top-left": Qt.Edge.TopEdge | Qt.Edge.LeftEdge,
        "top-right": Qt.Edge.TopEdge | Qt.Edge.RightEdge,
        "bottom-left": Qt.Edge.BottomEdge | Qt.Edge.LeftEdge,
        "bottom-right": Qt.Edge.BottomEdge | Qt.Edge.RightEdge,
    }

    def __init__(
        self,
        storage: LocalJsonBackend,
        window: QWidget | None = None,
        logger: Any = None,
        parent: QObject | None = None,
        *,
        fresh_test_mode: bool = False,
    ) -> None:
        super().__init__(parent)
        self._storage = storage
        self._window = window
        self._logger = logger
        self._fresh_test_mode = bool(fresh_test_mode)
        self._engine = CommandEngine(storage, logger=logger)
        self._market = MarketDataService(storage, logger=logger)
        self._cloud = AegisCloudManager(storage, logger=logger)
        self._rate_limiter = WriteRateLimiter(max_calls=90, window_seconds=2.0)
        self._auto_sync_lock = threading.Lock()
        self._auto_sync_running = False
        self._market_executor = ThreadPoolExecutor(max_workers=4, thread_name_prefix="aegis-market")
        self.destroyed.connect(lambda *_: self._market_executor.shutdown(wait=False, cancel_futures=True))

    @property
    def engine(self) -> CommandEngine:
        return self._engine

    @staticmethod
    def _ok(data: Any) -> str:
        return json.dumps({"ok": True, "data": data, "error": None}, ensure_ascii=False)

    def _err(self, code: str, message: str) -> str:
        # Jamás exponer trazas ni rutas del sistema a JS
        return json.dumps(
            {"ok": False, "data": None, "error": {"code": code, "message": message}},
            ensure_ascii=False,
        )

    def _collect_bootstrap_data(self) -> dict[str, Any]:
        cfg = self._storage.load_config()
        state = self._storage.load_command_state()
        changed_boot = self._engine.evaluate_cycles(state)
        changed_v4 = self._engine.ensure_v4_defaults(state)
        op_media = state.get("operator") if isinstance(state, dict) else None
        if isinstance(op_media, dict):
            base_dir = self._storage.paths.base_dir
            root_dir = base_dir.parent.parent if base_dir.parent.name in {"accounts", "cloud_profiles"} else base_dir
            fallback_media_dir = root_dir / "data" / "media"
            cfg_prof = cfg.get("profile") if isinstance(cfg.get("profile"), dict) else None
            for mk in ("avatar_data_url", "banner_data_url"):
                mval = str(op_media.get(mk) or "").strip()
                if mval.startswith("data/media/") or mval.startswith("data\\media\\"):
                    fname = mval.replace("\\", "/").split("data/media/", 1)[1].strip("/")
                    target_file = self._storage.paths.media_dir / fname
                    if not target_file.is_file() and fallback_media_dir.is_dir():
                        cand_file = fallback_media_dir / fname
                        if cand_file.is_file():
                            try:
                                self._storage.paths.media_dir.mkdir(parents=True, exist_ok=True)
                                target_file.write_bytes(cand_file.read_bytes())
                            except Exception:
                                pass
                    resolved_data_url = ""
                    if target_file.is_file():
                        try:
                            raw_img = target_file.read_bytes()
                            mime_img, _ = detect_media_ext_by_magic(raw_img)
                            max_w = 256 if mk == "avatar_data_url" else 960
                            max_h = 256 if mk == "avatar_data_url" else 300
                            resolved_data_url = self._build_crop_data_url(raw_img, mime_img, max_w=max_w, max_h=max_h)
                        except Exception:
                            resolved_data_url = ""
                    op_media[mk] = resolved_data_url
                    if cfg_prof is not None:
                        cfg_prof[mk] = resolved_data_url
                    changed_boot = True
            if changed_boot and cfg_prof is not None:
                self._storage.save_config(cfg)
        if changed_boot or changed_v4:
            self._storage.save_command_state(state)
            state = self._storage.load_command_state()

        codex_list = self._storage.list_codexes()
        active_slug = cfg["active_codex_slug"]
        if codex_list and active_slug not in {c["slug"] for c in codex_list}:
            active_slug = codex_list[0]["slug"]
            cfg["active_codex_slug"] = active_slug
            self._storage.save_config(cfg)

        active_codex = self._storage.load_codex(active_slug)
        notices = self._storage.pop_recovery_notices()
        media_base_url = QUrl.fromLocalFile(str(self._storage.paths.media_dir)).toString().rstrip("/")
        # Auto-rescate de posters si existen en root_paths o en cloud_profiles y faltan en el workspace activo
        try:
            active_posters = self._storage.paths.posters_dir
            root_base = self._storage.root_paths.base_dir
            mt_items = ((state.get("media_tracker") or {}).get("items") or []) if isinstance(state, dict) else []
            if mt_items and active_posters.is_dir():
                fallback_dirs: list[Path] = []
                if self._storage.root_paths.posters_dir != active_posters and self._storage.root_paths.posters_dir.is_dir():
                    fallback_dirs.append(self._storage.root_paths.posters_dir)
                cp_root = root_base / "cloud_profiles"
                if cp_root.is_dir():
                    for cp in cp_root.iterdir():
                        cand_p = cp / "posters"
                        if cand_p.is_dir() and cand_p != active_posters:
                            fallback_dirs.append(cand_p)
                if fallback_dirs:
                    import shutil as _sh
                    for it in mt_items:
                        if not isinstance(it, dict):
                            continue
                        raw_pf = str(it.get("poster_file") or "").strip()
                        rel_p = str(it.get("poster_rel") or it.get("poster") or "").replace("\\", "/").strip()
                        fname = ""
                        if raw_pf and "/" not in raw_pf and "\\" not in raw_pf:
                            fname = raw_pf
                        elif "posters/" in rel_p:
                            cand_fn = rel_p.split("posters/", 1)[1].strip("/")
                            if cand_fn and "/" not in cand_fn:
                                fname = cand_fn
                        if fname and not (active_posters / fname).is_file():
                            for fdir in fallback_dirs:
                                src_p = fdir / fname
                                if src_p.is_file():
                                    try:
                                        _sh.copy2(src_p, active_posters / fname)
                                    except Exception:
                                        pass
                                    break
        except Exception:
            pass
        posters_base_url = QUrl.fromLocalFile(str(self._storage.paths.posters_dir)).toString().rstrip("/")
        data_base_url = QUrl.fromLocalFile(str(self._storage.paths.base_dir)).toString().rstrip("/")
        cloud_status = self._cloud.status() if hasattr(self, "_cloud") else {
            "connected": False, "provider": "local", "user": None, "plan": "free", "pro": False,
        }

        sessions = {}
        if self._window is not None and hasattr(self._window, "get_sub_app_sessions"):
            try:
                sessions = self._window.get_sub_app_sessions()
            except Exception:
                sessions = {}

        app_root = Path(sys.executable).resolve().parent if getattr(sys, "frozen", False) else Path(__file__).resolve().parent.parent
        repo_root = Path(__file__).resolve().parent.parent
        strata_installed = not (app_root / "no_strata.flag").is_file() and any(
            (base / "apps" / "strata" / rel).is_file()
            for base in (repo_root, app_root, app_root / "_internal")
            for rel in ("ui/index.html", "embed.py")
        )
        wiki_installed = not (app_root / "no_wiki.flag").is_file() and any(
            (base / "ui" / "js" / "modules" / "codex.js").is_file()
            for base in (repo_root, app_root, app_root / "_internal")
        )
        finance_installed = not (app_root / "no_finance.flag").is_file() and any(
            (base / "ui" / "js" / "modules" / "treasury.js").is_file()
            for base in (repo_root, app_root, app_root / "_internal")
        )
        growth_installed = not (app_root / "no_growth.flag").is_file() and any(
            (base / "ui" / "js" / "modules" / "command.js").is_file()
            for base in (repo_root, app_root, app_root / "_internal")
        )
        entertainment_installed = not (app_root / "no_entertainment.flag").is_file() and any(
            (base / "ui" / "js" / "modules" / "atlas.js").is_file()
            for base in (repo_root, app_root, app_root / "_internal")
        )

        def _sum_paths_mb(rel_paths: tuple[str, ...]) -> float:
            total = 0
            for base in (app_root / "_internal", app_root, repo_root):
                if not base.is_dir():
                    continue
                found_here = False
                for rel in rel_paths:
                    p = base / rel
                    if p.is_file():
                        total += p.stat().st_size
                        found_here = True
                    elif p.is_dir():
                        for fp in p.rglob("*"):
                            if fp.is_file():
                                total += fp.stat().st_size
                        found_here = True
                if found_here:
                    break
            return round(total / (1024 * 1024), 2)

        module_sizes_mb = {
            "finance": _sum_paths_mb(("ui/js/modules/treasury.js", "ui/js/modules/finances", "ui/vendor/echarts.min.js", "ui/js/workers/finance-worker.js")) if finance_installed else 0.0,
            "growth": _sum_paths_mb(("ui/js/modules/command.js", "ui/js/modules/missions.js", "ui/js/modules/growth-timeline.js")) if growth_installed else 0.0,
            "entertainment": _sum_paths_mb(("ui/js/modules/atlas.js", "ui/js/modules/media-roulette.js", "ui/vendor/spin-wheel")) if entertainment_installed else 0.0,
            "wiki": _sum_paths_mb(("ui/js/modules/codex.js",)) if wiki_installed else 0.0,
            "strata": _sum_paths_mb(("apps/strata",)) if strata_installed else 0.0,
        }

        return {
            "config": _build_client_config(cfg, media_base_url=media_base_url, posters_base_url=posters_base_url),
            "paths": {
                "media_base_url": media_base_url,
                "posters_base_url": posters_base_url,
                "data_base_url": data_base_url,
                "strata_installed": strata_installed,
                "wiki_installed": wiki_installed,
                "finance_installed": finance_installed,
                "growth_installed": growth_installed,
                "entertainment_installed": entertainment_installed,
                "module_sizes_mb": module_sizes_mb,
            },
            "features": get_feature_snapshot(),
            "command_state": state,
            "economy": compute_economy(state),
            "active_codex": active_codex,
            "codex_list": codex_list,
            "backups": self._storage.list_backups(),
            "daily_backups": self._storage.list_daily_backups(),
            "cloud_auth": cloud_status,
            "recovery_notices": notices,
            "sub_app_sessions": sessions,
            "ar_holidays": sorted(load_ar_holidays()),
            "display_prefs": load_display_prefs(self._local_display_prefs_dir()),
            "security_status": self._storage.get_security_status(),
            "fresh_test_mode": self._fresh_test_mode,
            "autostart_status": get_windows_autostart_state(),
        }

    @Slot(result=str)
    def bootstrap(self) -> str:
        """Carga estado inicial, evalúa ciclos de fecha, backups y banderas de entorno."""
        try:
            if hasattr(self, "_cloud"):
                self._cloud.restore_active_workspace()
            return self._ok(self._collect_bootstrap_data())
        except EncryptedVaultUnavailableError as exc:
            return self._err("ENCRYPTED_VAULT_UNAVAILABLE", str(exc))
        except CloudAuthError as exc:
            return self._err(exc.code, exc.safe_message)
        except SecurityViolationError as exc:
            return self._err(exc.code, exc.safe_message)
        except Exception as exc:
            if self._logger:
                self._logger.error("Fallo interno en bootstrap: %s", type(exc).__name__)
            return self._err("BOOTSTRAP_ERROR", "No se pudo inicializar el almacén de datos local.")

    def _sync_strata_session_window(self) -> None:
        if self._window is not None and hasattr(self._window, "sync_strata_cloud_session"):
            try:
                self._window.sync_strata_cloud_session()
            except Exception:
                pass

    @staticmethod
    def _strata_codex_slug_for_path(file_path: str | Path) -> str:
        """Genera un slug determinístico 1:1 para la Wiki de cada archivo .strata."""
        import hashlib

        try:
            resolved = str(Path(file_path).expanduser().resolve())
        except Exception:
            resolved = str(file_path or "").strip()
        norm_key = resolved.lower() if sys.platform == "win32" else resolved
        h8 = hashlib.sha1(norm_key.encode("utf-8", errors="ignore")).hexdigest()[:8]
        stem = Path(resolved).stem if resolved else "proyecto"
        clean_stem = re.sub(r"[^a-z0-9]+", "_", stem.lower()).strip("_")[:24] or "doc"
        return sanitize_codex_slug(f"strata_{clean_stem}_{h8}")

    def _strata_import_legacy_fichas(self, slug: str, raw_project: dict[str, Any]) -> None:
        """Importa fichas internas de un .strata a su Wiki dedicada al vincularla por primera vez."""
        fichas = raw_project.get("fichas") if isinstance(raw_project, dict) else None
        if not isinstance(fichas, list) or not fichas:
            return
        cat_to_type = {
            "personaje": "character",
            "personajes": "character",
            "persona": "character",
            "character": "character",
            "facción": "faction",
            "faccion": "faction",
            "organización": "faction",
            "organizacion": "faction",
            "faction": "faction",
            "lugar": "location",
            "lugares": "location",
            "ubicación": "location",
            "ubicacion": "location",
            "location": "location",
            "evento": "event",
            "eventos": "event",
            "event": "event",
        }
        for idx, ficha in enumerate(fichas[:120]):
            if not isinstance(ficha, dict):
                continue
            name = str(ficha.get("name") or "").strip()[:200]
            if not name:
                continue
            raw_cat = str(ficha.get("category") or "").strip()
            ent_type = cat_to_type.get(raw_cat.lower(), "lore")
            desc = str(ficha.get("description") or "").strip()
            notes = str(ficha.get("notes") or "").strip()
            extracts = ficha.get("extracts") if isinstance(ficha.get("extracts"), list) else []
            extract_txt = "\n\n".join(
                f"> {str(ex.get('text') or '').strip()}" for ex in extracts if isinstance(ex, dict) and str(ex.get("text") or "").strip()
            )
            history_txt = "\n\n".join(p for p in (notes, extract_txt) if p)
            attrs = []
            for prop in ficha.get("properties") or []:
                if isinstance(prop, dict):
                    pk = str(prop.get("key") or "").strip()[:60]
                    pv = str(prop.get("value") or "").strip()[:200]
                    if pk and pv:
                        attrs.append({"key": pk, "value": pv})
            try:
                self._engine.codex_save_entity(
                    {
                        "slug": slug,
                        "entity": {
                            "code": f"STR-{idx + 1:03d}",
                            "type": ent_type,
                            "category": raw_cat[:60] if raw_cat else None,
                            "name": name,
                            "subtitle": raw_cat[:200] if raw_cat else "",
                            "tabs": {
                                "summary": desc[:200000],
                                "history": history_txt[:200000],
                                "classified": "",
                            },
                            "attributes": attrs[:30],
                        },
                    }
                )
            except Exception:
                continue

    def _strata_bind_wiki_for_path(
        self,
        file_path: str | Path,
        *,
        title_hint: str = "",
        set_last: bool = True,
    ) -> dict[str, Any]:
        """Conecta 1:1 un archivo .strata con su propia Wiki/Códice independiente y la activa."""
        from apps.strata.core import storage as strata_storage
        from apps.strata.core.security import PasswordRequired, read_project

        target = Path(file_path).expanduser().resolve()
        slug = self._strata_codex_slug_for_path(target)
        raw_proj: dict[str, Any] = {}
        doc_title = str(title_hint or "").strip()
        if target.is_file():
            try:
                raw_proj, _ = read_project(target, strata_storage.store.protections.get(str(target)))
                if not doc_title and isinstance(raw_proj, dict):
                    doc_title = str((raw_proj.get("document") or {}).get("title") or "").strip()
            except PasswordRequired:
                doc_title = doc_title or target.stem.replace("_", " ")
            except Exception:
                pass
        if not doc_title:
            doc_title = target.stem.replace("_", " ") or "Proyecto Strata"

        if set_last and target.is_file():
            try:
                strata_storage.store.current_path = target
                strata_storage.set_last_file(target)
            except Exception:
                pass

        existing_slugs = {c["slug"] for c in self._storage.list_codexes()}
        if slug not in existing_slugs:
            created = self._engine.codex_manage(
                {
                    "op": "create",
                    "slug": slug,
                    "title": f"Wiki · {doc_title}"[:200],
                    "description": f"Wiki conectada al proyecto Strata ({target.name})"[:2000],
                }
            )
            if isinstance(raw_proj, dict) and raw_proj.get("fichas"):
                self._strata_import_legacy_fichas(slug, raw_proj)
                created["codex"] = self._storage.load_codex(slug)
                created["codex_list"] = self._storage.list_codexes()
            res = created
        else:
            res = self._engine.codex_manage({"op": "select", "slug": slug})

        return {
            "slug": slug,
            "file_path": str(target),
            "file_name": target.name,
            "title": doc_title,
            "codex": res["codex"],
            "codex_list": res["codex_list"],
            "config": res["config"],
        }

    def _strata_build_projects_payload(self) -> dict[str, Any]:
        """Lista todos los proyectos .strata enriquecidos con su slug Wiki 1:1 y conteo real de fichas."""
        from apps.strata.core import storage as strata_storage

        raw_projects = strata_storage.get_recent_projects()
        codex_list = self._storage.list_codexes()
        codex_counts = {str(c.get("slug") or ""): int(c.get("entity_count") or 0) for c in codex_list}
        cfg = self._storage.load_config()
        active_codex_slug = str(cfg.get("active_codex_slug") or "")

        active_path_str = ""
        if strata_storage.store.current_path:
            try:
                active_path_str = str(Path(strata_storage.store.current_path).resolve())
            except Exception:
                active_path_str = str(strata_storage.store.current_path)
        if not active_path_str:
            last_f = strata_storage.load_config().get("last_file")
            if last_f:
                try:
                    active_path_str = str(Path(last_f).resolve())
                except Exception:
                    active_path_str = str(last_f)

        enriched: list[dict[str, Any]] = []
        total_words = 0
        total_wiki_entities = 0
        active_project: dict[str, Any] | None = None

        for p in raw_projects:
            fp = str(p.get("file_path") or "")
            slug = self._strata_codex_slug_for_path(fp) if fp else ""
            wiki_count = codex_counts.get(slug, 0)
            is_active = bool(fp and active_path_str and fp.lower() == active_path_str.lower())
            item = {
                **p,
                "codex_slug": slug,
                "wiki_entities_count": wiki_count,
                "wiki_initialized": slug in codex_counts,
                "is_active": is_active,
            }
            total_words += int(p.get("words") or 0)
            total_wiki_entities += wiki_count
            if is_active:
                active_project = item
            enriched.append(item)

        if active_project is None and enriched:
            active_project = enriched[0]
            active_project["is_active"] = True

        return {
            "projects": enriched,
            "active_project": active_project,
            "active_path": active_project["file_path"] if active_project else active_path_str,
            "active_codex_slug": active_codex_slug,
            "templates": strata_storage.get_templates_catalog(),
            "stats": {
                "projects_count": len(enriched),
                "total_words": total_words,
                "total_wiki_entities": total_wiki_entities,
            },
        }

    def _restore_host_focus(self) -> None:
        if self._window is not None and hasattr(self._window, "restore_web_focus"):
            try:
                self._window.restore_web_focus()
            except Exception:
                pass

    def _run_background_cloud_sync(self) -> bool:
        with self._auto_sync_lock:
            if self._auto_sync_running:
                return False
            self._auto_sync_running = True

        def _worker() -> None:
            try:
                self._cloud.push_snapshot()
            except Exception as exc:
                if self._logger:
                    self._logger.debug("Auto-sync en segundo plano omitido: %s", type(exc).__name__)
            finally:
                with self._auto_sync_lock:
                    self._auto_sync_running = False

        t = threading.Thread(target=_worker, name="aegis-cloud-auto-sync", daemon=True)
        t.start()
        return True

    @Slot(str, str, result=str)
    def dispatch(self, action: str, payload_json: str) -> str:
        """Ejecuta una acción de negocio validada en Python y retorna el estado consistente."""
        try:
            clean_action = validate_short_text(action, "action", max_len=64)
            if clean_action != "cycle.check" and clean_action != "backup.list":
                self._rate_limiter.check()

            payload = parse_safe_json(payload_json or "{}", max_bytes=75 * 1024 * 1024)
            if not isinstance(payload, dict):
                raise SecurityViolationError("INVALID_PAYLOAD", "El payload debe ser un objeto JSON.")

            # Acciones exclusivas de Códice
            if clean_action == "codex.manage":
                res = self._engine.codex_manage(payload)
                return self._ok(res)
            if clean_action == "codex.entity.save":
                res = self._engine.codex_save_entity(payload)
                return self._ok(res)
            if clean_action == "codex.entity.duplicate":
                res = self._engine.codex_duplicate_entity(payload)
                return self._ok(res)
            if clean_action == "codex.entity.delete":
                res = self._engine.codex_delete_entity(payload)
                return self._ok(res)

            # Acciones integradas de Strata Studio + Wiki 1:1 por archivo .strata
            if clean_action == "strata.projects.list":
                return self._ok(self._strata_build_projects_payload())
            if clean_action == "strata.wiki.bind" or clean_action == "strata.project.select":
                fp = str(payload.get("file_path") or "").strip()
                if not fp:
                    info = self._strata_build_projects_payload()
                    fp = str(info.get("active_path") or "")
                if not fp:
                    return self._ok(self._strata_build_projects_payload())
                bound = self._strata_bind_wiki_for_path(fp, title_hint=str(payload.get("title") or ""))
                if payload.get("include_projects"):
                    proj_info = self._strata_build_projects_payload()
                    return self._ok({**proj_info, **bound})
                return self._ok(bound)
            if clean_action == "strata.project.set_target":
                from apps.strata.core import storage as strata_storage

                fp = str(payload.get("file_path") or "").strip()
                try:
                    target_words = max(0, min(10_000_000, int(payload.get("target_words") or 0)))
                except (TypeError, ValueError):
                    target_words = 0
                if fp:
                    target = Path(fp).expanduser().resolve()
                    if target.is_file():
                        with strata_storage.store.lock:
                            raw = strata_storage.store.load(target)
                            raw.setdefault("document", {})["target_words"] = target_words
                            strata_storage.store.save(raw, target)
                return self._ok({"file_path": fp, "target_words": target_words, **self._strata_build_projects_payload()})
            if clean_action == "strata.project.create":
                from apps.strata.core import storage as strata_storage

                raw_title = validate_short_text(payload.get("title") or "Nuevo Proyecto", "strata.title", max_len=140)
                tpl_id = validate_short_text(payload.get("template_id") or "blank", "strata.template", allow_empty=True, max_len=64) or "blank"
                if tpl_id and tpl_id != "blank":
                    proj_data = strata_storage.store.project_from_template(tpl_id, raw_title)
                else:
                    proj_data = strata_storage.store.empty_project()
                    proj_data.setdefault("document", {})["title"] = raw_title
                proj_data.setdefault("document", {})["updated_at"] = datetime.now().astimezone().isoformat(timespec="seconds")
                strata_storage.PROJECTS_DIR.mkdir(parents=True, exist_ok=True)
                slug_fname = strata_storage._slug_name(raw_title, "Proyecto")
                target = strata_storage.PROJECTS_DIR / f"{slug_fname}.strata"
                if target.exists():
                    target = strata_storage.PROJECTS_DIR / f"{slug_fname}_{datetime.now():%Y%m%d_%H%M%S}.strata"
                strata_storage.store.current_path = target
                strata_storage.store.save(proj_data, target)
                strata_storage.set_last_file(target)
                bound = self._strata_bind_wiki_for_path(target, title_hint=raw_title)
                proj_info = self._strata_build_projects_payload()
                if payload.get("open_editor") and self._window is not None and hasattr(self._window, "open_sub_app"):
                    self._window.open_sub_app("strata", activate_view=True, initial_file=str(target))
                return self._ok({**proj_info, **bound})
            if clean_action == "strata.project.pin":
                from apps.strata.core import storage as strata_storage

                fp = str(payload.get("file_path") or "").strip()
                if fp:
                    strata_storage.toggle_pin_recent_project(fp)
                return self._ok(self._strata_build_projects_payload())
            if clean_action == "strata.project.rename":
                from apps.strata.core import storage as strata_storage

                fp = str(payload.get("file_path") or "").strip()
                new_title = validate_short_text(payload.get("title"), "strata.title", max_len=140)
                if fp:
                    strata_storage.rename_recent_project(fp, new_title)
                    slug = self._strata_codex_slug_for_path(fp)
                    existing_slugs = {c["slug"] for c in self._storage.list_codexes()}
                    if slug in existing_slugs:
                        try:
                            self._engine.codex_manage({"op": "rename", "slug": slug, "title": f"Wiki · {new_title}"[:200]})
                        except Exception:
                            pass
                proj_info = self._strata_build_projects_payload()
                return self._ok({**proj_info, "codex_list": self._storage.list_codexes()})
            if clean_action == "strata.project.duplicate":
                from apps.strata.core import storage as strata_storage

                fp = str(payload.get("file_path") or "").strip()
                if fp:
                    strata_storage.duplicate_recent_project(fp)
                return self._ok(self._strata_build_projects_payload())
            if clean_action == "strata.project.delete":
                from apps.strata.core import storage as strata_storage

                fp = str(payload.get("file_path") or "").strip()
                from_disk = bool(payload.get("from_disk"))
                if fp:
                    if from_disk:
                        strata_storage.delete_recent_project_from_disk(fp)
                    else:
                        strata_storage.remove_recent_project(fp)
                return self._ok(self._strata_build_projects_payload())
            if clean_action == "strata.project.open_dialog":
                from apps.strata.core import storage as strata_storage
                from apps.strata.core.word_importer import IMPORTABLE_EXTENSIONS, import_document_to_project

                start_dir = str(strata_storage.PROJECTS_DIR if strata_storage.PROJECTS_DIR.exists() else strata_storage.BASE_DIR)
                chosen, _ = QFileDialog.getOpenFileName(
                    self._window,
                    "Abrir proyecto Strata (.strata)",
                    start_dir,
                    "Proyectos Strata (*.strata *.json);;Documentos Word y Texto (*.docx *.doc *.rtf *.md *.txt);;Todos (*.*)",
                )
                self._restore_host_focus()
                if not chosen:
                    return self._ok({"cancelled": True, **self._strata_build_projects_payload()})
                picked = Path(chosen).expanduser().resolve()
                if picked.suffix.lower() in IMPORTABLE_EXTENSIONS:
                    imported = import_document_to_project(picked)
                    title = str((imported.get("document") or {}).get("title") or picked.stem)
                    strata_storage.PROJECTS_DIR.mkdir(parents=True, exist_ok=True)
                    dest = strata_storage.PROJECTS_DIR / f"{strata_storage._slug_name(title, 'Importado')}.strata"
                    if dest.exists():
                        dest = strata_storage.PROJECTS_DIR / f"{strata_storage._slug_name(title, 'Importado')}_{datetime.now():%Y%m%d_%H%M%S}.strata"
                    strata_storage.store.save(imported, dest)
                    picked = dest
                bound = self._strata_bind_wiki_for_path(picked)
                proj_info = self._strata_build_projects_payload()
                return self._ok({"cancelled": False, **proj_info, **bound})
            if clean_action == "strata.editor.open":
                fp = str(payload.get("file_path") or "").strip()
                if not fp:
                    info = self._strata_build_projects_payload()
                    fp = str(info.get("active_path") or "")
                bound = self._strata_bind_wiki_for_path(fp) if fp else {}
                if self._window is not None and hasattr(self._window, "open_sub_app"):
                    res_open = self._window.open_sub_app("strata", activate_view=True, initial_file=fp or None)
                    if not res_open.get("ok"):
                        return self._err("STRATA_UNAVAILABLE", str(res_open.get("error") or "No se pudo abrir Strata."))
                return self._ok({**bound, "opened": True})

            # Acciones de Backup y Snapshots
            if clean_action == "backup.create":
                raw_name = payload.get("name") if payload.get("name") is not None else payload.get("label")
                clean_name = ""
                if raw_name is not None and str(raw_name).strip():
                    clean_name = validate_short_text(raw_name, "name", allow_empty=True, max_len=64)
                fname = self._storage.create_backup(
                    reason="named" if clean_name else "manual",
                    name=clean_name,
                )
                return self._ok(
                    {
                        "filename": fname,
                        "label": clean_name,
                        "backups": self._storage.list_backups(),
                    }
                )
            if clean_action == "backup.list":
                return self._ok({"backups": self._storage.list_backups()})
            if clean_action == "backup.restore":
                fname = validate_short_text(payload.get("filename"), "filename", max_len=160)
                restored = self._storage.restore_backup(fname)
                return self._ok(
                    {
                        "command_state": restored["command_state"],
                        "active_codex": restored["active_codex"],
                        "economy": compute_economy(restored["command_state"]),
                        "codex_list": self._storage.list_codexes(),
                        "backups": self._storage.list_backups(),
                    }
                )
            if clean_action == "backup.delete":
                fname = validate_short_text(payload.get("filename"), "filename", max_len=160)
                self._storage.delete_backup(fname)
                return self._ok({"backups": self._storage.list_backups()})
            if clean_action == "backup.delete_batch":
                raw_files = payload.get("filenames")
                removed = self._storage.delete_backups_batch(raw_files)
                return self._ok({"deleted": removed, "removed": removed, "backups": self._storage.list_backups()})
            if clean_action == "backup.prune":
                keep_latest = max(0, min(100, int(payload.get("keep_latest", 5))))
                removed = self._storage.prune_backups(keep_latest=keep_latest)
                return self._ok({"removed": removed, "backups": self._storage.list_backups()})
            if clean_action == "cloud.auth.status":
                return self._ok({"cloud_auth": self._cloud.status()})
            if clean_action == "window.launch_setup":
                app_root = Path(sys.executable).resolve().parent if getattr(sys, "frozen", False) else Path(__file__).resolve().parent.parent
                candidates: list[Path] = []
                if sys.platform == "win32":
                    try:
                        import winreg

                        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Uninstall\AEGIS_Terminal") as rk:
                            setup_src, _ = winreg.QueryValueEx(rk, "SetupSourcePath")
                            if isinstance(setup_src, str) and setup_src.strip():
                                candidates.append(Path(setup_src.strip()))
                    except Exception:
                        pass
                candidates.extend([
                    app_root / "Apex_Setup.exe",
                    app_root / "AEGIS_Setup.exe",
                    app_root.parent / "Apex_Setup.exe",
                    app_root.parent / "AEGIS_Setup.exe",
                    Path.home() / "Downloads" / "Apex_Setup.exe",
                    Path.home() / "Downloads" / "AEGIS_Setup.exe",
                    Path.home() / "Desktop" / "Apex_Setup.exe",
                    Path.home() / "Desktop" / "AEGIS_Setup.exe",
                ])
                launched = False
                for cand in candidates:
                    if cand.is_file():
                        try:
                            subprocess.Popen([str(cand), f"/DIR={app_root}"], close_fds=True)
                            launched = True
                            break
                        except Exception:
                            pass
                return self._ok({"launched": launched})
            if clean_action == "cloud.auth.login":
                keep_local = bool(payload.get("keep_local_progress", False))
                res = self._cloud.login(
                    payload.get("email", ""),
                    payload.get("password", ""),
                    keep_local_progress=keep_local,
                )
                self._sync_strata_session_window()
                self._restore_host_focus()
                return self._ok(
                    {
                        **self._collect_bootstrap_data(),
                        "adopt_result": res.get("adopt_result"),
                        "message": res.get("message", ""),
                    }
                )
            if clean_action == "cloud.auth.register":
                keep_local = bool(payload.get("keep_local_progress", False))
                res = self._cloud.register(
                    payload.get("email", ""),
                    payload.get("password", ""),
                    payload.get("name", ""),
                    keep_local_progress=keep_local,
                )
                self._sync_strata_session_window()
                self._restore_host_focus()
                return self._ok(
                    {
                        **self._collect_bootstrap_data(),
                        "adopt_result": res.get("adopt_result"),
                        "message": res.get("message", ""),
                    }
                )
            if clean_action == "cloud.auth.adopt_local_progress":
                res = self._cloud.adopt_local_progress()
                self._sync_strata_session_window()
                self._restore_host_focus()
                return self._ok(
                    {
                        **self._collect_bootstrap_data(),
                        "adopt_result": res.get("adopt_result"),
                        "synced": res.get("synced", False),
                        "message": res.get("message", ""),
                    }
                )
            if clean_action == "cloud.auth.dismiss_local_progress":
                res = self._cloud.dismiss_local_progress_banner()
                return self._ok(
                    {
                        **self._collect_bootstrap_data(),
                        "dismissed": res.get("dismissed", True),
                        "message": res.get("message", ""),
                    }
                )
            if clean_action == "window.open_folder":
                raw_path = str(payload.get("file_path") or payload.get("folder_path") or "").strip()
                if not raw_path:
                    return self._ok({"opened": False})
                p = Path(raw_path).resolve()
                if not p.exists():
                    return self._ok({"opened": False})
                try:
                    if sys.platform == "win32":
                        if p.is_file():
                            subprocess.Popen(["explorer", f"/select,{p}"])
                        else:
                            os.startfile(str(p))  # type: ignore[attr-defined]
                    return self._ok({"opened": True, "path": str(p)})
                except Exception:
                    return self._ok({"opened": False})
            if clean_action == "treasury.fetch_uva":
                try:
                    req = urllib.request.Request(
                        "https://api.argentinadatos.com/v1/finanzas/indices/uva",
                        headers={"User-Agent": "AEGIS-Terminal/1.8", "Accept": "application/json"},
                    )
                    with urllib.request.urlopen(req, timeout=4.5) as resp:
                        raw_uva = json.loads(resp.read().decode("utf-8"))
                    if isinstance(raw_uva, list) and raw_uva:
                        latest = raw_uva[-1]
                        val = float(latest.get("valor", 0) or 0)
                        dt = str(latest.get("fecha") or "")
                        if val > 0:
                            return self._ok(
                                {
                                    "online": True,
                                    "uva_value": round(val, 2),
                                    "uva_cents": int(round(val * 100)),
                                    "date": dt,
                                    "source": "BCRA / ArgentinaDatos",
                                }
                            )
                except Exception:
                    pass
                return self._ok(
                    {
                        "online": False,
                        "uva_value": None,
                        "uva_cents": None,
                        "date": "",
                        "source": "offline",
                        "message": "Sin conexión al índice UVA (BCRA). Ingresá el valor manualmente.",
                    }
                )
            if clean_action == "treasury.fetch_dollars_full":
                cache_path = self._storage.paths.base_dir / "dollar_cache.json"
                quotes_map: dict[str, dict[str, Any]] = {}
                monthly_history: list[dict[str, Any]] = []
                online_ok = False
                source_label = "offline"

                # 1. Cotizaciones en vivo (incluye 'tarjeta' directo de DolarApi sin hardcodear recargos)
                try:
                    req_live = urllib.request.Request(
                        "https://dolarapi.com/v1/dolares",
                        headers={"User-Agent": "AEGIS-Terminal/1.8", "Accept": "application/json"},
                    )
                    with urllib.request.urlopen(req_live, timeout=4.5) as resp:
                        raw_live = json.loads(resp.read().decode("utf-8"))
                    if isinstance(raw_live, list) and raw_live:
                        for q in raw_live:
                            if not isinstance(q, dict):
                                continue
                            casa = str(q.get("casa") or "").strip().lower()
                            if casa in {"oficial", "blue", "bolsa", "contadoconliqui", "tarjeta", "cripto", "mayorista"}:
                                key = "mep" if casa == "bolsa" else casa
                                quotes_map[key] = {
                                    "casa": casa,
                                    "nombre": str(q.get("nombre") or key.upper()),
                                    "compra": float(q.get("compra") or 0) if q.get("compra") is not None else None,
                                    "venta": float(q.get("venta") or 0) if q.get("venta") is not None else None,
                                    "fechaActualizacion": str(q.get("fechaActualizacion") or ""),
                                }
                        if quotes_map:
                            online_ok = True
                            source_label = "DolarApi / ArgentinaDatos"
                except Exception:
                    pass

                # 2. Histórico mensual real desde ArgentinaDatos (últimos 12 meses)
                try:
                    req_hist = urllib.request.Request(
                        "https://api.argentinadatos.com/v1/cotizaciones/dolares",
                        headers={"User-Agent": "AEGIS-Terminal/1.8", "Accept": "application/json"},
                    )
                    with urllib.request.urlopen(req_hist, timeout=4.5) as resp:
                        raw_hist = json.loads(resp.read().decode("utf-8"))
                    if isinstance(raw_hist, list) and raw_hist:
                        by_ym: dict[str, dict[str, Any]] = {}
                        for row in raw_hist:
                            if not isinstance(row, dict):
                                continue
                            casa = str(row.get("casa") or "").strip().lower()
                            if casa not in {"blue", "bolsa", "oficial", "tarjeta"}:
                                continue
                            fecha = str(row.get("fecha") or "").strip()
                            if len(fecha) < 7:
                                continue
                            ym_key = fecha[:7]
                            venta = row.get("venta")
                            if not isinstance(venta, (int, float)) or venta <= 0:
                                continue
                            slot = by_ym.setdefault(ym_key, {"ym": ym_key})
                            dest_k = "mep" if casa == "bolsa" else casa
                            slot[dest_k] = round(float(venta), 2)
                        sorted_yms = sorted(by_ym.keys())[-12:]
                        monthly_history = [by_ym[k] for k in sorted_yms]
                except Exception:
                    pass

                # Fallback desde caché local si está offline
                if not quotes_map and cache_path.exists():
                    try:
                        cached_obj = json.loads(cache_path.read_text(encoding="utf-8"))
                        if isinstance(cached_obj, dict):
                            quotes_map = cached_obj.get("quotes") or {}
                            if not monthly_history:
                                monthly_history = cached_obj.get("monthly_history") or []
                            source_label = f"Caché local ({cached_obj.get('updated_at', '')[:10]})"
                    except Exception:
                        pass

                # Asegurar entrada del mes actual en monthly_history con cotizaciones live
                cur_ym = datetime.now().astimezone().strftime("%Y-%m")
                if quotes_map:
                    live_snap: dict[str, Any] = {"ym": cur_ym}
                    for dk in ("blue", "mep", "oficial", "tarjeta"):
                        v_val = (quotes_map.get(dk) or {}).get("venta")
                        if isinstance(v_val, (int, float)) and v_val > 0:
                            live_snap[dk] = round(float(v_val), 2)
                    if len(live_snap) > 1:
                        existing_idx = next((i for i, h in enumerate(monthly_history) if h.get("ym") == cur_ym), None)
                        if existing_idx is not None:
                            monthly_history[existing_idx] = {**monthly_history[existing_idx], **live_snap}
                        else:
                            monthly_history.append(live_snap)
                            monthly_history = sorted(monthly_history, key=lambda x: x["ym"])[-12:]

                # Persistir caché local si se obtuvieron datos online
                updated_iso = datetime.now().astimezone().isoformat()
                if online_ok and quotes_map:
                    try:
                        cache_path.write_text(
                            json.dumps(
                                {
                                    "updated_at": updated_iso,
                                    "quotes": quotes_map,
                                    "monthly_history": monthly_history,
                                },
                                ensure_ascii=False,
                                indent=2,
                            ),
                            encoding="utf-8",
                        )
                    except Exception:
                        pass

                return self._ok(
                    {
                        "online": online_ok,
                        "source": source_label,
                        "updated_at": updated_iso,
                        "quotes": quotes_map,
                        "monthly_history": monthly_history,
                    }
                )
            if clean_action == "cloud.auth.logout":
                res = self._cloud.logout()
                self._sync_strata_session_window()
                self._restore_host_focus()
                return self._ok({**self._collect_bootstrap_data(), "message": res.get("message", "")})
            if clean_action == "cloud.auth.recover":
                res = self._cloud.recover_password(payload.get("email", ""))
                return self._ok({"cloud_auth": self._cloud.status(), **res})
            if clean_action == "cloud.auth.verify_otp":
                res = self._cloud.verify_recovery_otp(
                    payload.get("email", ""),
                    payload.get("otp_code", ""),
                    payload.get("new_password", ""),
                )
                self._sync_strata_session_window()
                self._restore_host_focus()
                return self._ok({**self._collect_bootstrap_data(), "message": res.get("message", "")})
            if clean_action == "cloud.auth.update_profile":
                res = self._cloud.update_profile_media(
                    name=payload.get("name"),
                    avatar=payload.get("avatar"),
                    banner=payload.get("banner"),
                )
                self._sync_strata_session_window()
                return self._ok({"cloud_auth": res.get("status", self._cloud.status()), "user": res.get("user")})
            if clean_action == "cloud.friends.snapshot":
                return self._ok({"friends_state": self._cloud.friends_snapshot()})
            if clean_action == "cloud.friends.bundle":
                return self._ok(self._cloud.friends_bundle(force=bool(payload.get("force", False))))
            if clean_action == "cloud.friends.request":
                return self._ok({"friends_state": self._cloud.friends_request(payload.get("query", ""))})
            if clean_action == "cloud.friends.accept":
                return self._ok({"friends_state": self._cloud.friends_accept(payload.get("target_id", ""))})
            if clean_action == "cloud.friends.remove":
                return self._ok({"friends_state": self._cloud.friends_remove(payload.get("target_id", ""))})
            if clean_action == "cloud.strata.share_friend":
                res = self._cloud.share_strata_with_friend(
                    payload.get("doc_payload") if isinstance(payload.get("doc_payload"), dict) else {},
                    title=str(payload.get("title") or ""),
                    friend_id=str(payload.get("friend_id") or ""),
                    access_mode=str(payload.get("access_mode") or "read_only"),
                    doc_id=payload.get("doc_id") or None,
                )
                return self._ok({**res, "shared_docs": self._cloud.list_shared_strata_docs()})
            if clean_action == "cloud.strata.collab_sync":
                res = self._cloud.sync_collaborative_strata_doc(
                    str(payload.get("id") or payload.get("doc_id") or ""),
                    doc_payload=payload.get("doc_payload") if isinstance(payload.get("doc_payload"), dict) else None,
                    title=payload.get("title"),
                    base_revision=payload.get("base_revision"),
                    cursor=payload.get("cursor") if isinstance(payload.get("cursor"), dict) else None,
                )
                return self._ok(res)
            if clean_action == "cloud.sync.push":
                passphrase = str(payload.get("passphrase") or "").strip() or None
                res = self._cloud.push_snapshot(passphrase=passphrase)
                return self._ok({
                    "cloud_auth": res.get("status", self._cloud.status()),
                    "sync": res,
                    "security_status": self._storage.get_security_status(),
                })
            if clean_action == "cloud.sync.auto":
                queued = self._run_background_cloud_sync()
                return self._ok({"queued": queued})
            if clean_action == "cloud.sync.pull":
                passphrase = str(payload.get("passphrase") or "").strip() or None
                force_overwrite = bool(payload.get("force_overwrite", False))
                res = self._cloud.pull_snapshot(passphrase=passphrase, force_overwrite=force_overwrite)
                if res.get("requires_confirmation"):
                    return self._ok({"sync": res, "requires_confirmation": True})
                return self._ok({**self._collect_bootstrap_data(), "sync": res})
            if clean_action == "clipboard.copy":
                text = str(payload.get("text") or "")
                sensitive = bool(payload.get("sensitive", False))
                copied = self._copy_text_to_clipboard(text, sensitive=sensitive)
                return self._ok({"copied": copied, "sensitive": sensitive, "auto_clear_seconds": 45 if sensitive else 0})
            if clean_action == "security.status":
                return self._ok({
                    "security_status": self._storage.get_security_status(),
                    "audit_log": self._storage.get_security_audit_log(),
                })
            if clean_action == "security.audit.list":
                return self._ok({"audit_log": self._storage.get_security_audit_log()})
            if clean_action == "security.pin.enable":
                pin = str(payload.get("pin") or "")
                auto_lock = str(payload.get("auto_lock") or "15m")
                res = self._storage.enable_pin_protection(pin, auto_lock=auto_lock)
                return self._ok({
                    "recovery_key": res["recovery_key"],
                    "security_status": res["status"],
                    "audit_log": self._storage.get_security_audit_log(),
                })
            if clean_action == "security.pin.verify":
                pin = str(payload.get("pin") or "")
                res = self._storage.verify_pin(pin)
                return self._ok({
                    **res,
                    "security_status": self._storage.get_security_status(),
                    "audit_log": self._storage.get_security_audit_log(),
                })
            if clean_action == "security.pin.lock":
                status = self._storage.lock_session()
                return self._ok({
                    "security_status": status,
                    "audit_log": self._storage.get_security_audit_log(),
                })
            if clean_action == "security.pin.recover":
                rec_key = str(payload.get("recovery_key") or "")
                new_pin = str(payload.get("new_pin") or "")
                res = self._storage.recover_pin_with_recovery_key(rec_key, new_pin)
                return self._ok({
                    **res,
                    "security_status": res["status"],
                    "audit_log": self._storage.get_security_audit_log(),
                })
            if clean_action == "security.pin.disable":
                secret = str(payload.get("secret") or payload.get("pin") or "")
                res = self._storage.disable_pin_protection(secret)
                return self._ok({
                    **res,
                    "security_status": res["status"],
                    "audit_log": self._storage.get_security_audit_log(),
                })
            if clean_action == "security.autolock.set":
                mode = str(payload.get("mode") or "never")
                status = self._storage.set_auto_lock_mode(mode)
                return self._ok({
                    "security_status": status,
                    "audit_log": self._storage.get_security_audit_log(),
                })
            if clean_action == "security.recovery.export_txt":
                rec_key = str(payload.get("recovery_key") or "").strip()
                if not rec_key:
                    raise SecurityViolationError("EMPTY_SECRET", "No hay Clave de Recuperación para exportar.")
                dest_raw = "" if self._window is not None else str(payload.get("dest_path") or "").strip()
                if not dest_raw:
                    docs = QStandardPaths.writableLocation(QStandardPaths.StandardLocation.DocumentsLocation) or str(Path.home())
                    default_file = str(Path(docs) / f"Apex_Clave_Recuperacion_{today_local_str()}.txt")
                    chosen, _ = QFileDialog.getSaveFileName(
                        self._window if isinstance(self._window, QWidget) else None,
                        "Guardar Clave de Recuperación de Apex",
                        default_file,
                        "Texto (*.txt)",
                    )
                    if not chosen:
                        return self._ok({"canceled": True})
                    dest_raw = chosen
                target = Path(dest_raw).resolve()
                target.parent.mkdir(parents=True, exist_ok=True)
                content = (
                    "APEX — CLAVE DE RECUPERACIÓN ÚNICA\n"
                    "==================================\n"
                    f"Generada: {now_local_iso()}\n\n"
                    f"CLAVE: {rec_key}\n\n"
                    "Guardá este archivo en un lugar seguro (ej. USB o gestor de contraseñas).\n"
                    "Si olvidás tu PIN, esta clave permite recuperar tu bóveda local sin perder tus datos.\n"
                )
                target.write_text(content, encoding="utf-8")
                self._storage.append_security_audit("recovery.exported", f"Clave de recuperación exportada a {target.name}.")
                return self._ok({"canceled": False, "path": str(target)})
            if clean_action == "vault.export":
                passphrase = str(payload.get("passphrase") or "")
                dest_raw = "" if self._window is not None else str(payload.get("dest_path") or "").strip()
                if not dest_raw:
                    docs = QStandardPaths.writableLocation(QStandardPaths.StandardLocation.DocumentsLocation) or str(Path.home())
                    default_file = str(Path(docs) / f"Apex_Boveda_{today_local_str()}.apexvault")
                    chosen, _ = QFileDialog.getSaveFileName(
                        self._window if isinstance(self._window, QWidget) else None,
                        "Exportar bóveda cifrada (.apexvault)",
                        default_file,
                        "Bóveda Apex (*.apexvault)",
                    )
                    if not chosen:
                        return self._ok({"canceled": True})
                    dest_raw = chosen
                res = self._storage.export_apexvault(dest_raw, passphrase)
                return self._ok({
                    "canceled": False,
                    **res,
                    "security_status": self._storage.get_security_status(),
                    "audit_log": self._storage.get_security_audit_log(),
                })
            if clean_action == "vault.restore":
                passphrase = str(payload.get("passphrase") or "")
                src_raw = "" if self._window is not None else str(payload.get("src_path") or "").strip()
                if not src_raw:
                    docs = QStandardPaths.writableLocation(QStandardPaths.StandardLocation.DocumentsLocation) or str(Path.home())
                    chosen, _ = QFileDialog.getOpenFileName(
                        self._window if isinstance(self._window, QWidget) else None,
                        "Restaurar bóveda cifrada (.apexvault)",
                        docs,
                        "Bóveda Apex (*.apexvault)",
                    )
                    if not chosen:
                        return self._ok({"canceled": True})
                    src_raw = chosen
                res = self._storage.restore_apexvault(src_raw, passphrase)
                return self._ok({
                    "canceled": False,
                    **self._collect_bootstrap_data(),
                    "restore": {
                        "restored_from": res["restored_from"],
                        "restored_files": res["restored_files"],
                        "pre_restore_folder": res["pre_restore_folder"],
                    },
                    "audit_log": self._storage.get_security_audit_log(),
                })
            if clean_action == "vault.mirror.pick":
                start_dir = str(payload.get("current_folder") or self._storage.get_suggested_mirror_folder())
                start_path = Path(start_dir)
                if not start_path.exists():
                    start_dir = QStandardPaths.writableLocation(QStandardPaths.StandardLocation.DocumentsLocation) or str(Path.home())
                chosen = QFileDialog.getExistingDirectory(
                    self._window if isinstance(self._window, QWidget) else None,
                    "Elegir carpeta espejo externa para respaldos cifrados",
                    start_dir,
                )
                if not chosen:
                    return self._ok({"canceled": True})
                return self._ok({"canceled": False, "folder_path": chosen})
            if clean_action == "vault.mirror.set":
                folder = str(payload.get("folder_path") or "")
                passphrase = str(payload.get("passphrase") or "").strip() or None
                status = self._storage.set_mirror_folder(folder, passphrase=passphrase)
                return self._ok({
                    "security_status": status,
                    "audit_log": self._storage.get_security_audit_log(),
                })
            if clean_action == "vault.mirror.sync":
                passphrase = str(payload.get("passphrase") or "").strip() or None
                res = self._storage.sync_external_mirror(passphrase=passphrase)
                return self._ok({
                    **res,
                    "security_status": res["status"],
                    "audit_log": self._storage.get_security_audit_log(),
                })
            if clean_action == "cloud.mobile.snapshot":
                snap = self._cloud.build_mobile_snapshot()
                return self._ok({"mobile_snapshot": snap, "mobile_readonly": snap})
            if clean_action == "cloud.mobile.merge_queue":
                ops = payload.get("ops") if isinstance(payload.get("ops"), list) else []
                merged = self._cloud.apply_mobile_sync_queue(ops)
                return self._ok({
                    "applied": merged["applied"],
                    "skipped": merged["skipped"],
                    "mobile_snapshot": merged["snapshot"],
                    "command_state": merged.get("command_state"),
                })
            if clean_action == "cloud.strata.share_readonly":
                res = self._cloud.share_strata_doc_readonly(
                    payload.get("doc_payload") if isinstance(payload.get("doc_payload"), dict) else {},
                    title=str(payload.get("title") or ""),
                    max_views=int(payload.get("max_views") or 25),
                    expires_hours=int(payload.get("expires_hours") or 168),
                )
                return self._ok({"shared_doc": res, "shared_docs": self._cloud.list_shared_strata_docs()})
            if clean_action == "cloud.strata.fetch_readonly":
                res = self._cloud.get_shared_strata_doc_readonly(str(payload.get("id") or payload.get("uuid") or ""))
                return self._ok(res)
            if clean_action == "cloud.strata.list_shared":
                return self._ok({"shared_docs": self._cloud.list_shared_strata_docs()})
            if clean_action == "cloud.strata.delete_shared":
                res = self._cloud.delete_shared_strata_doc(str(payload.get("id") or payload.get("uuid") or ""))
                return self._ok({**res, "shared_docs": self._cloud.list_shared_strata_docs()})
            if clean_action == "state.restore_snapshot":
                res = self._engine.restore_validated_snapshot(payload)
                return self._ok(res)

            # Acciones sobre command_state
            state = self._storage.load_command_state()
            cycle_changed = self._engine.evaluate_cycles(state)

            if clean_action == "cycle.check":
                if cycle_changed:
                    self._storage.save_command_state(state)
                    state = self._storage.load_command_state()
                return self._ok(
                    {
                        "changed": cycle_changed,
                        "command_state": state,
                        "economy": compute_economy(state),
                    }
                )

            extra: dict[str, Any] = {}
            major_write = False

            if clean_action == "operator.update":
                self._engine.update_operator(state, payload)
            elif clean_action == "sprint.action":
                extra = self._engine.sprint_action(state, payload)
            elif clean_action == "task.create":
                extra["task"] = self._engine.create_task(state, payload)
            elif clean_action == "task.update":
                extra["task"] = self._engine.update_task(state, payload)
            elif clean_action == "task.delete":
                self._engine.delete_task(state, payload)
            elif clean_action == "task.toggle":
                extra["task"] = self._engine.toggle_task(state, payload)
            elif clean_action == "task.add_focus_minutes":
                extra.update(self._engine.add_task_focus_minutes(state, payload))
            elif clean_action == "backups.daily.list":
                return self._ok({"daily_backups": self._storage.list_daily_backups()})
            elif clean_action == "backups.daily.create":
                res = self._storage.ensure_daily_rotating_backup(force=True, max_days=7)
                return self._ok({**res, "daily_backups": self._storage.list_daily_backups()})
            elif clean_action == "backups.daily.restore":
                folder = validate_short_text(payload.get("folder_name") or "", "backup.folder_name", max_len=64)
                res = self._storage.restore_daily_backup(folder)
                return self._ok({
                    **res,
                    "economy": compute_economy(res["command_state"]),
                    "config": _build_client_config(res["config"]),
                })
            elif clean_action == "growth.student.save":
                extra["student_workspace"] = self._engine.growth_student_save(state, payload)
            elif clean_action == "campaign.action":
                extra["campaign"] = self._engine.campaign_action(state, payload)
                major_write = payload.get("op") in {"delete", "create", "reorder"}
            elif clean_action == "mission.save_node":
                extra["node"] = self._engine.mission_save_node(state, payload)
            elif clean_action == "mission.move_nodes":
                self._engine.mission_move_nodes(state, payload)
            elif clean_action == "mission.complete":
                extra.update(self._engine.mission_complete(state, payload))
            elif clean_action == "mission.investigate":
                extra.update(self._engine.mission_investigate(state, payload))
            elif clean_action == "mission.uncomplete":
                res = self._engine.mission_uncomplete(state, payload)
                if res.get("requires_confirmation"):
                    return self._ok(res)
                extra.update(res)
            elif clean_action == "mission.delete":
                extra.update(self._engine.mission_delete(state, payload))
            elif clean_action in {
                "treasury.save_tx",
                "treasury.transaction.add",
                "treasury.tx.create",
                "treasury.transaction.create",
                "treasury.tx.add",
                "treasury.add_tx",
            }:
                extra["transaction"] = self._engine.treasury_save_tx(state, payload)
            elif clean_action == "treasury.export_xlsx":
                xlsx_bytes = build_finance_workbook_bytes(payload)
                ym_lbl = re.sub(r"[^0-9A-Za-z_-]+", "_", str(payload.get("ym") or "mes"))[:24]
                default_name = f"AEGIS_Finanzas_{ym_lbl}.xlsx"
                docs_dir = Path.home() / "Documents"
                default_full = str((docs_dir if docs_dir.exists() else Path.home()) / default_name)
                if payload.get("save_dialog") and self._window is not None:
                    dest_str, _ = QFileDialog.getSaveFileName(
                        self._window,
                        "Exportar Planilla Financiera a Excel (.xlsx)",
                        default_full,
                        "Libro de Excel (*.xlsx)",
                    )
                    if not dest_str:
                        return self._ok({"cancelled": True, "filename": default_name})
                    dest_path = Path(dest_str)
                    if dest_path.suffix.lower() != ".xlsx":
                        dest_path = dest_path.with_suffix(".xlsx")
                    dest_path.write_bytes(xlsx_bytes)
                    return self._ok(
                        {
                            "cancelled": False,
                            "saved": True,
                            "filename": dest_path.name,
                            "file_path": str(dest_path),
                            "folder_path": str(dest_path.parent),
                        }
                    )
                return self._ok(
                    {
                        "cancelled": False,
                        "filename": default_name,
                        "data_base64": base64.b64encode(xlsx_bytes).decode("ascii"),
                    }
                )
            elif clean_action == "treasury.export_csv":
                import csv as _csv
                import io as _io

                # Detectar el par regional real de Windows (sList y sDecimal juntos)
                # para que Excel abra SIEMPRE en columnas separadas sin amontonar en A1.
                s_list = ";"
                s_decimal = ","
                if payload.get("force_delimiter") in {",", ";"}:
                    s_list = str(payload["force_delimiter"])
                    s_decimal = "." if s_list == "," else ","
                elif sys.platform == "win32":
                    try:
                        import winreg

                        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Control Panel\International") as k:
                            reg_list = str(winreg.QueryValueEx(k, "sList")[0] or "").strip()
                            reg_dec = str(winreg.QueryValueEx(k, "sDecimal")[0] or "").strip()
                            if reg_list in {",", ";", "\t"}:
                                s_list = reg_list
                            if reg_dec in {".", ","}:
                                s_decimal = reg_dec
                            elif s_list == ",":
                                s_decimal = "."
                            else:
                                s_decimal = ","
                    except Exception:
                        s_list = ";"
                        s_decimal = ","

                def _fmt_csv_cell(val: Any) -> str:
                    if val is None:
                        return ""
                    if isinstance(val, bool):
                        return "SI" if val else "NO"
                    if isinstance(val, (int, float)):
                        if isinstance(val, int):
                            return str(val)
                        s_num = f"{val:.2f}"
                        return s_num.replace(".", s_decimal)
                    return str(val)

                raw_rows = payload.get("rows")
                out_buf = _io.StringIO()
                writer = _csv.writer(out_buf, delimiter=s_list, quoting=_csv.QUOTE_MINIMAL, lineterminator="\r\n")
                if isinstance(raw_rows, list) and raw_rows:
                    for row in raw_rows:
                        if isinstance(row, list):
                            writer.writerow([_fmt_csv_cell(c) for c in row])
                else:
                    raw_text = str(payload.get("csv_content") or "").lstrip("\ufeff")
                    # Re-parsear CSV heredado separado por ';' y re-emitir con el par regional real (sList, sDecimal)
                    in_reader = _csv.reader(_io.StringIO(raw_text), delimiter=";")
                    num_comma_re = re.compile(r"^-?\d+,\d{1,4}$")
                    for row in in_reader:
                        if not row:
                            continue
                        norm_row: list[str] = []
                        for cell in row:
                            c_str = str(cell)
                            if s_decimal == "." and num_comma_re.match(c_str.strip()):
                                norm_row.append(c_str.strip().replace(",", "."))
                            elif s_decimal == "," and re.match(r"^-?\d+\.\d{1,4}$", c_str.strip()):
                                norm_row.append(c_str.strip().replace(".", ","))
                            else:
                                norm_row.append(c_str)
                        writer.writerow(norm_row)

                csv_text = "\ufeff" + out_buf.getvalue()
                raw_fname = str(payload.get("filename") or "AEGIS_Finanzas.csv").strip()
                clean_fname = re.sub(r"[^0-9A-Za-z._-]+", "_", raw_fname)[:80] or "AEGIS_Finanzas.csv"
                if not clean_fname.lower().endswith(".csv"):
                    clean_fname += ".csv"
                csv_bytes = csv_text.encode("utf-8")
                docs_dir = Path.home() / "Documents"
                default_full = str((docs_dir if docs_dir.exists() else Path.home()) / clean_fname)
                if payload.get("save_dialog", True) and self._window is not None:
                    dest_str, _ = QFileDialog.getSaveFileName(
                        self._window,
                        "Guardar archivo CSV de Finanzas",
                        default_full,
                        "Archivo CSV (*.csv)",
                    )
                    if not dest_str:
                        return self._ok({"cancelled": True, "filename": clean_fname})
                    dest_path = Path(dest_str)
                    if dest_path.suffix.lower() != ".csv":
                        dest_path = dest_path.with_suffix(".csv")
                    dest_path.write_bytes(csv_bytes)
                    return self._ok(
                        {
                            "cancelled": False,
                            "saved": True,
                            "filename": dest_path.name,
                            "file_path": str(dest_path),
                            "folder_path": str(dest_path.parent),
                            "delimiter": s_list,
                            "decimal": s_decimal,
                        }
                    )
                return self._ok(
                    {
                        "cancelled": False,
                        "filename": clean_fname,
                        "delimiter": s_list,
                        "decimal": s_decimal,
                        "data_base64": base64.b64encode(csv_bytes).decode("ascii"),
                    }
                )
            elif clean_action == "treasury.tithe_reserve.save":
                extra["tithe_reserve"] = self._engine.treasury_tithe_reserve_save(state, payload)
            elif clean_action == "treasury.tithe_reserve.deliver":
                extra["tithe_reserve"] = self._engine.treasury_tithe_reserve_deliver(state, payload)
            elif clean_action == "treasury.tithe_reserve.delete":
                extra["deleted_id"] = self._engine.treasury_tithe_reserve_delete(state, payload)
            elif clean_action == "treasury.stock.save":
                extra.update(self._engine.treasury_stock_save(state, payload))
            elif clean_action == "treasury.stock.adjust":
                extra.update(self._engine.treasury_stock_adjust(state, payload))
            elif clean_action == "treasury.stock.restock":
                extra.update(self._engine.treasury_stock_restock(state, payload))
            elif clean_action == "treasury.stock.delete":
                extra.update(self._engine.treasury_stock_delete(state, payload))
            elif clean_action == "treasury.stock.category.save":
                extra.update(self._engine.treasury_stock_category_save(state, payload))
            elif clean_action == "treasury.stock.open_spare":
                extra.update(self._engine.treasury_stock_open_spare(state, payload))
            elif clean_action == "treasury.stock.retire":
                extra.update(self._engine.treasury_stock_retire(state, payload))
            elif clean_action == "treasury.stock.maintenance.add":
                extra.update(self._engine.treasury_stock_maintenance_add(state, payload))
            elif clean_action == "treasury.stock.import_entertainment":
                extra.update(self._engine.treasury_stock_import_entertainment(state, payload))
            elif clean_action == "treasury.stock.create_replacement_goal":
                extra.update(self._engine.treasury_stock_create_replacement_goal(state, payload))
            elif clean_action == "treasury.stock.confirm_shopping":
                extra.update(self._engine.treasury_stock_confirm_shopping(state, payload))
            elif clean_action == "treasury.stock.shopping_manual.save":
                extra.update(self._engine.treasury_stock_shopping_manual_save(state, payload))
            elif clean_action == "entertainment.import.pick_file":
                docs = QStandardPaths.writableLocation(QStandardPaths.StandardLocation.DocumentsLocation) or str(Path.home())
                chosen, _ = QFileDialog.getOpenFileName(
                    self._window if isinstance(self._window, QWidget) else None,
                    "Seleccionar lista de Entretenimiento (MAL / AniList / Letterboxd / Goodreads / BGG)",
                    docs,
                    "Listas compatibles (*.xml *.xml.gz *.gz *.json *.csv);;Todos los archivos (*.*)",
                )
                if not chosen:
                    return self._ok({"canceled": True})
                p = Path(chosen).resolve()
                self._last_picked_import_path = str(p)
                return self._ok({"canceled": False, "file_path": str(p), "filename": p.name})
            elif clean_action == "entertainment.import.preview":
                mode = str(payload.get("mode") or "file").strip().lower()
                source = str(payload.get("source") or "auto").strip().lower()
                if mode == "anilist_user":
                    username = str(payload.get("username") or "").strip()
                    parsed_items = fetch_anilist_public_lists(username, timeout=10.0)
                    preview = build_import_preview(state, parsed_items, source="anilist_user")
                else:
                    file_path_raw = str(payload.get("file_path") or "").strip()
                    raw_b64 = str(payload.get("raw_content_b64") or "").strip()
                    filename_hint = str(payload.get("filename") or "").strip()
                    if raw_b64:
                        raw_bytes = base64.b64decode(raw_b64)
                    elif file_path_raw:
                        fp = Path(file_path_raw).resolve()
                        if self._window is not None and str(fp) != getattr(self, "_last_picked_import_path", None):
                            raise SecurityViolationError("FORBIDDEN_PATH", "Seleccioná el archivo mediante el selector nativo.")
                        if not fp.is_file():
                            raise SecurityViolationError("NOT_FOUND", "Archivo de importación no encontrado.")
                        raw_bytes = fp.read_bytes()
                        if not filename_hint:
                            filename_hint = fp.name
                    else:
                        raise SecurityViolationError("INVALID_PAYLOAD", "Seleccioná un archivo para importar.")
                    parsed_items = parse_media_import_file(source, raw_bytes, filename_hint=filename_hint)
                    preview = build_import_preview(state, parsed_items, source=source)
                return self._ok({"preview": preview})
            elif clean_action == "entertainment.import.apply":
                raw_items = payload.get("items")
                if not isinstance(raw_items, list):
                    raise SecurityViolationError("INVALID_PAYLOAD", "Lista de obras inválida.")
                dup_mode = str(payload.get("duplicate_mode") or "skip").strip().lower()
                plat_ov = str(payload.get("platform_override") or "").strip()
                dl_posters = bool(payload.get("download_posters", True))

                def _emit_prog(_d: int, _t: int, msg: str) -> None:
                    try:
                        self.importProgress.emit(msg)
                    except Exception:
                        pass

                res_imp = apply_media_import(
                    state,
                    raw_items,
                    duplicate_mode=dup_mode,
                    platform_override=plat_ov,
                    posters_dir=self._storage.paths.posters_dir,
                    download_posters=dl_posters,
                    progress_cb=_emit_prog,
                )
                extra["import_result"] = res_imp
                extra["paths"] = {"posters_base_url": QUrl.fromLocalFile(str(self._storage.paths.posters_dir)).toString().rstrip("/")}
                major_write = True
            elif clean_action == "entertainment.import.repair_local":
                res_rep = repair_existing_media_local(
                    state,
                    posters_dir=self._storage.paths.posters_dir,
                )
                extra["repair_result"] = res_rep
                extra["paths"] = {"posters_base_url": QUrl.fromLocalFile(str(self._storage.paths.posters_dir)).toString().rstrip("/")}
                major_write = True
            elif clean_action == "entertainment.import.repair_anilist":
                username = validate_short_text(payload.get("username"), "anilist.username", max_len=60)

                def _emit_rep_prog(_d: int, _t: int, msg: str) -> None:
                    try:
                        self.importProgress.emit(msg)
                    except Exception:
                        pass

                res_rep = repair_existing_media_anilist(
                    state,
                    username,
                    self._storage.paths.posters_dir,
                    max_workers=6,
                    timeout=10.0,
                    progress_cb=_emit_rep_prog,
                )
                extra["repair_result"] = res_rep
                extra["paths"] = {"posters_base_url": QUrl.fromLocalFile(str(self._storage.paths.posters_dir)).toString().rstrip("/")}
                major_write = True
            elif clean_action == "data.audit.scan":
                return self._ok({"audit": self._scan_data_audit(state)})
            elif clean_action == "data.audit.merge_contacts":
                primary_id = validate_short_text(payload.get("primary_id"), "audit.primary_id", max_len=64)
                secondary_id = validate_short_text(payload.get("secondary_id"), "audit.secondary_id", max_len=64)
                extra["merge_result"] = self._merge_duplicate_contacts(state, primary_id, secondary_id)
                extra["audit"] = self._scan_data_audit(state)
                major_write = True
            elif clean_action == "data.audit.cleanup_orphans":
                rel_paths = payload.get("rel_paths") if isinstance(payload.get("rel_paths"), list) else None
                cleaned = self._cleanup_orphan_attachments(state, rel_paths=rel_paths)
                return self._ok({"cleaned": cleaned, "audit": self._scan_data_audit(state)})
            elif clean_action == "cv.save":
                cv_in = payload.get("cv_studio")
                if not isinstance(cv_in, dict):
                    raise SecurityViolationError("INVALID_PAYLOAD", "Bloque cv_studio inválido.")
                state["cv_studio"] = copy.deepcopy(cv_in)
                ensure_unified_state_defaults(state)
                extra["cv_studio"] = state["cv_studio"]
            elif clean_action == "cv.export.pdf":
                ensure_unified_state_defaults(state)
                cv_studio_src = payload.get("cv_studio") if isinstance(payload.get("cv_studio"), dict) else state.get("cv_studio") or {}
                ver_id = payload.get("version_id")
                resolved = resolve_cv_version_data(cv_studio_src, version_id=str(ver_id) if ver_id else None)
                html_doc = build_cv_print_html(resolved)
                default_fn = validate_short_text(
                    payload.get("default_filename") or f"CV_{resolved.get('full_name') or 'Apex'}.pdf",
                    "cv.filename",
                    max_len=120,
                )
                default_fn = re.sub(r'[<>:"/\\|?*]+', "_", default_fn)
                if not default_fn.lower().endswith(".pdf"):
                    default_fn += ".pdf"
                dest_raw = "" if self._window is not None else str(payload.get("dest_path") or "").strip()
                if not dest_raw:
                    docs = QStandardPaths.writableLocation(QStandardPaths.StandardLocation.DocumentsLocation) or str(Path.home())
                    chosen, _ = QFileDialog.getSaveFileName(
                        self._window if isinstance(self._window, QWidget) else None,
                        "Exportar Currículum a PDF (A4)",
                        str(Path(docs) / default_fn),
                        "PDF (*.pdf)",
                    )
                    if not chosen:
                        return self._ok({"canceled": True})
                    dest_raw = chosen
                pdf_res = export_cv_pdf_file(html_doc, dest_raw)
                return self._ok({"canceled": False, **pdf_res})
            elif clean_action == "cv.export.docx":
                ensure_unified_state_defaults(state)
                cv_studio_src = payload.get("cv_studio") if isinstance(payload.get("cv_studio"), dict) else state.get("cv_studio") or {}
                ver_id = payload.get("version_id")
                resolved = resolve_cv_version_data(cv_studio_src, version_id=str(ver_id) if ver_id else None)
                default_fn = validate_short_text(
                    payload.get("default_filename") or f"CV_{resolved.get('full_name') or 'Apex'}.docx",
                    "cv.filename",
                    max_len=120,
                )
                default_fn = re.sub(r'[<>:"/\\|?*]+', "_", default_fn)
                if not default_fn.lower().endswith(".docx"):
                    default_fn += ".docx"
                dest_raw = "" if self._window is not None else str(payload.get("dest_path") or "").strip()
                if not dest_raw:
                    docs = QStandardPaths.writableLocation(QStandardPaths.StandardLocation.DocumentsLocation) or str(Path.home())
                    chosen, _ = QFileDialog.getSaveFileName(
                        self._window if isinstance(self._window, QWidget) else None,
                        "Exportar Currículum a Word (.docx)",
                        str(Path(docs) / default_fn),
                        "Documento Word (*.docx)",
                    )
                    if not chosen:
                        return self._ok({"canceled": True})
                    dest_raw = chosen
                docx_res = export_cv_docx_file(resolved, dest_raw)
                return self._ok({"canceled": False, **docx_res})
            elif clean_action == "treasury.delete_tx":
                self._engine.treasury_delete_tx(state, payload)
            elif clean_action == "treasury.restore_tx":
                extra["transaction"] = self._engine.treasury_restore_tx(state, payload)
            elif clean_action == "treasury.shared_debt.add":
                extra.update(self._engine.treasury_shared_debt_add(state, payload))
            elif clean_action == "treasury.shared_debt.settle":
                extra["shared_debt"] = self._engine.treasury_shared_debt_settle(state, payload)
            elif clean_action == "treasury.shared_debt.unsettle":
                extra["shared_debt"] = self._engine.treasury_shared_debt_unsettle(state, payload)
            elif clean_action == "treasury.shared_debt.delete":
                extra["deleted_id"] = self._engine.treasury_shared_debt_delete(state, payload)
            elif clean_action == "treasury.delete_tx_batch":
                extra["deleted_count"] = self._engine.treasury_delete_tx_batch(state, payload)
            elif clean_action == "treasury.config":
                self._engine.treasury_config(state, payload)
            elif clean_action == "treasury.contact.save":
                extra["contact"] = self._engine.treasury_contact_save(state, payload)
            elif clean_action == "treasury.contact.delete":
                extra["deleted_id"] = self._engine.treasury_contact_delete(state, payload)
            elif clean_action == "treasury.invest.save":
                extra["investment"] = self._engine.treasury_invest_save(state, payload)
            elif clean_action == "treasury.invest.delete":
                extra["deleted_id"] = self._engine.treasury_invest_delete(state, payload)
            elif clean_action == "treasury.obligation.save":
                extra["obligation"] = self._engine.treasury_obligation_save(state, payload)
            elif clean_action == "treasury.obligation.toggle":
                extra["obligation"] = self._engine.treasury_obligation_toggle(state, payload)
            elif clean_action == "treasury.obligation.delete":
                extra["deleted_id"] = self._engine.treasury_obligation_delete(state, payload)
            elif clean_action == "treasury.recurring_sync":
                extra.update(self._engine.treasury_recurring_sync(state, payload))
            elif clean_action == "treasury.recurring.skip_once":
                extra.update(self._engine.treasury_recurring_skip_once(state, payload))
            elif clean_action == "treasury.recurring.reschedule":
                extra.update(self._engine.treasury_recurring_reschedule(state, payload))
            elif clean_action == "treasury.recurring.confirm":
                extra.update(self._engine.treasury_recurring_confirm(state, payload))
            elif clean_action == "treasury.bank_import.preview":
                tr_cur = state.get("treasury") or {}
                headers = payload.get("headers") if isinstance(payload.get("headers"), list) else []
                raw_rows = payload.get("raw_rows") if isinstance(payload.get("raw_rows"), list) else []
                mapping = payload.get("mapping") if isinstance(payload.get("mapping"), dict) else None
                acc_id = str(payload.get("account_id") or "").strip()[:64] or None
                preview = build_bank_import_preview(
                    headers,
                    raw_rows,
                    mapping=mapping,
                    existing_transactions=tr_cur.get("transactions") or [],
                    rules=tr_cur.get("categorization_rules") or [],
                    default_account_id=acc_id,
                )
                return self._ok({"preview": preview})
            elif clean_action == "treasury.bank_import.apply":
                extra.update(self._engine.treasury_bank_import_apply(state, payload))
                major_write = True
            elif clean_action == "treasury.bank_template.save":
                extra["template"] = self._engine.treasury_bank_template_save(state, payload)
            elif clean_action == "treasury.bank_template.delete":
                extra["deleted_id"] = self._engine.treasury_bank_template_delete(state, payload)
            elif clean_action == "treasury.bank_rule.save":
                extra["rule"] = self._engine.treasury_bank_rule_save(state, payload)
            elif clean_action == "treasury.bank_rule.delete":
                extra["deleted_id"] = self._engine.treasury_bank_rule_delete(state, payload)
            elif clean_action == "treasury.month.archive":
                extra["archive"] = self._engine.treasury_month_archive(state, payload)
                major_write = True
            elif clean_action == "treasury.month.rollover":
                extra.update(self._engine.treasury_month_rollover(state, payload))
                major_write = True
            elif clean_action == "treasury.month.update_note":
                extra["archive"] = self._engine.treasury_month_update_note(state, payload)
            elif clean_action == "vault.doc.save":
                extra["document"] = self._engine.vault_doc_save(state, payload)
                major_write = True
            elif clean_action == "vault.doc.delete":
                extra["deleted_id"] = self._engine.vault_doc_delete(state, payload)
                major_write = True
            elif clean_action == "habits.trigger.evaluate":
                extra["triggered_habits"] = self._engine.evaluate_habit_triggers(state, payload)
            elif clean_action == "treasury.profile.save":
                extra["profile_result"] = self._engine.treasury_profile_save(state, payload)
            elif clean_action == "treasury.profile.switch":
                extra["profile_result"] = self._engine.treasury_profile_switch(state, payload)
            elif clean_action == "treasury.profile.delete":
                extra["profile_result"] = self._engine.treasury_profile_delete(state, payload)
            elif clean_action == "account.save":
                extra["account"] = self._engine.account_save(state, payload)
            elif clean_action == "account.delete":
                extra.update(self._engine.account_delete(state, payload))
            elif clean_action == "category.save":
                extra["category"] = self._engine.category_save(state, payload)
            elif clean_action == "category.delete":
                extra.update(self._engine.category_delete(state, payload))
            elif clean_action == "shop.save_item":
                extra["shop_item"] = self._engine.shop_save_item(state, payload)
            elif clean_action == "shop.delete_item":
                self._engine.shop_delete_item(state, payload)
            elif clean_action == "shop.redeem":
                extra["redemption"] = self._engine.shop_redeem(state, payload)
            elif clean_action == "settings.update":
                cfg = self._engine.settings_update(state, payload)
                if "theme" in payload and self._window is not None and hasattr(self._window, "apply_theme_background"):
                    self._window.apply_theme_background(cfg["theme"])
                if ("strata_prefs" in payload or "ui_prefs" in payload) and self._window is not None and hasattr(self._window, "apply_strata_preferences"):
                    strata_sync = _normalize_strata_prefs(cfg.get("strata_prefs"))
                    ui_p = cfg.get("ui_prefs") or {}
                    if ui_p.get("language") in {"es", "en"}:
                        strata_sync["language"] = ui_p["language"]
                    if ui_p.get("icon_style") in {"vivid", "translucent"}:
                        strata_sync["icon_style"] = ui_p["icon_style"]
                    self._window.apply_strata_preferences(strata_sync)
                if "desktop_prefs" in payload:
                    dp = normalize_desktop_prefs(cfg.get("desktop_prefs"))
                    if not self._fresh_test_mode:
                        try:
                            extra["autostart_status"] = set_windows_autostart(
                                bool(dp.get("launch_on_startup")),
                                start_minimized=(dp.get("startup_mode") == "minimized"),
                            )
                        except OSError:
                            extra["autostart_status"] = get_windows_autostart_state()
                    if self._window is not None and hasattr(self._window, "apply_desktop_prefs"):
                        self._window.apply_desktop_prefs(dp)
                extra["config"] = _build_client_config(cfg)
            elif clean_action == "desktop.app.quit":
                if self._window is not None and hasattr(self._window, "request_real_quit"):
                    QTimer.singleShot(20, self._window.request_real_quit)
                extra["quitting"] = True
            elif clean_action == "desktop.notify":
                title = validate_short_text(payload.get("title") or "Apex", "desktop.notify.title", max_len=100)
                body = validate_short_text(payload.get("body") or "", "desktop.notify.body", max_len=240)
                level = str(payload.get("level") or "info").strip().lower()
                duration_ms = max(1500, min(10000, int(payload.get("duration_ms", 4500) or 4500)))
                shown = False
                if self._window is not None and hasattr(self._window, "show_native_notification"):
                    shown = bool(self._window.show_native_notification(title, body, level=level, duration_ms=duration_ms))
                return self._ok({"notified": shown})
            elif clean_action == "desktop.quick_capture.open":
                prefill = str(payload.get("prefill") or "")[:60]
                if self._window is not None and hasattr(self._window, "open_quick_capture"):
                    QTimer.singleShot(0, lambda pf=prefill: self._window.open_quick_capture(prefill=pf))
                return self._ok({"opened": True})
            elif clean_action == "media.sync":
                extra["media_tracker"] = self._engine.media_sync(state, payload)
                extra["shared_platforms"] = state.get("shared_platforms", [])
            elif clean_action == "media.log_consumption":
                extra["consumption_entry"] = self._engine.media_log_consumption(state, payload)
                extra["shared_platforms"] = state.get("shared_platforms", [])
            elif clean_action == "platforms.save":
                extra["platform"] = self._engine.platforms_save(state, payload)
                extra["shared_platforms"] = state.get("shared_platforms", [])
            elif clean_action == "platforms.delete":
                extra["deleted_id"] = self._engine.platforms_delete(state, payload)
                extra["shared_platforms"] = state.get("shared_platforms", [])
            elif clean_action == "contacts.save":
                extra["contact"] = self._engine.contacts_save(state, payload)
            elif clean_action == "contacts.delete":
                extra["deleted_id"] = self._engine.contacts_delete(state, payload)
            elif clean_action == "contacts.bulk_migrate":
                extra.update(self._engine.contacts_bulk_migrate(state, payload))
            elif clean_action == "contacts.profile":
                extra["profile"] = self._engine.contacts_profile(state, payload)
            elif clean_action == "boardgames.save":
                extra.update(self._engine.boardgames_save(state, payload))
            elif clean_action == "boardgames.delete":
                extra["deleted_id"] = self._engine.boardgames_delete(state, payload)
            elif clean_action == "boardgames.match.save":
                extra.update(self._engine.boardgames_match_save(state, payload))
            elif clean_action == "boardgames.match.delete":
                extra["deleted_id"] = self._engine.boardgames_match_delete(state, payload)
            elif clean_action == "state.flush":
                if hasattr(self._storage, "flush_pending_writes"):
                    self._storage.flush_pending_writes()
                extra["flushed"] = True
            else:
                raise SecurityViolationError("UNKNOWN_ACTION", "Acción no reconocida por el puente.")

            if clean_action not in {"treasury.profile.switch", "treasury.profile.delete"}:
                self._engine._sync_active_treasury_profile(state)

            # Persistencia no bloqueante en sesión GUI (self._window activo); síncrona en state.flush, major_write o tests headless
            use_deferred = (
                self._window is not None
                and (not major_write)
                and clean_action not in {"state.flush", "desktop.app.quit", "state.restore_snapshot"}
            )
            saved_state = self._storage.save_command_state(state, major=major_write, deferred=use_deferred)
            if not isinstance(saved_state, dict):
                saved_state = self._storage.load_command_state()
            return self._ok(
                {
                    "command_state": saved_state,
                    "economy": compute_economy(saved_state),
                    **extra,
                }
            )

        except EncryptedVaultUnavailableError as exc:
            return self._err("ENCRYPTED_VAULT_UNAVAILABLE", str(exc))
        except CloudAuthError as exc:
            return self._err(exc.code, exc.safe_message)
        except SecurityViolationError as exc:
            return self._err(exc.code, exc.safe_message)
        except SchemaValidationError:
            return self._err("SCHEMA_INVALID", "Los datos enviados no cumplen el esquema estructural.")
        except StorageError as exc:
            return self._err("STORAGE_ERROR", str(exc))
        except Exception as exc:
            if self._logger:
                self._logger.error("Error no controlado en dispatch(%s): %s", action, type(exc).__name__)
            return self._err("INTERNAL_ERROR", "Error interno al procesar la operación local.")

    @Slot(str, result=str)
    def delete_backup(self, filename: str) -> str:
        """Elimina un archivo de backup específico del directorio local."""
        try:
            self._rate_limiter.check()
            fname = validate_short_text(filename, "filename", max_len=160)
            self._storage.delete_backup(fname)
            return self._ok({"backups": self._storage.list_backups()})
        except SecurityViolationError as exc:
            return self._err(exc.code, exc.safe_message)
        except StorageError as exc:
            return self._err("STORAGE_ERROR", str(exc))
        except Exception as exc:
            if self._logger:
                self._logger.error("Error en delete_backup: %s", type(exc).__name__)
            return self._err("INTERNAL_ERROR", "No se pudo eliminar el backup.")

    @Slot(str, result=str)
    def delete_backups_batch(self, payload_json: str) -> str:
        """Elimina en lote una lista validada de archivos de backup."""
        try:
            self._rate_limiter.check()
            parsed = parse_safe_json(payload_json or "{}")
            if isinstance(parsed, list):
                filenames = parsed
            elif isinstance(parsed, dict):
                filenames = parsed.get("filenames")
            else:
                raise SecurityViolationError("INVALID_PAYLOAD", "Se esperaba una lista de archivos o {filenames}.")
            removed = self._storage.delete_backups_batch(filenames)
            return self._ok({"deleted": removed, "removed": removed, "backups": self._storage.list_backups()})
        except SecurityViolationError as exc:
            return self._err(exc.code, exc.safe_message)
        except StorageError as exc:
            return self._err("STORAGE_ERROR", str(exc))
        except Exception as exc:
            if self._logger:
                self._logger.error("Error en delete_backups_batch: %s", type(exc).__name__)
            return self._err("INTERNAL_ERROR", "No se pudieron eliminar los backups seleccionados.")

    @Slot(int, result=str)
    def prune_backups(self, keep_latest: int = 5) -> str:
        """Conserva únicamente los últimos N backups automáticos (rolling)."""
        try:
            self._rate_limiter.check()
            removed = self._storage.prune_backups(keep_latest=int(keep_latest))
            return self._ok({"removed": removed, "backups": self._storage.list_backups()})
        except SecurityViolationError as exc:
            return self._err(exc.code, exc.safe_message)
        except Exception as exc:
            if self._logger:
                self._logger.error("Error en prune_backups: %s", type(exc).__name__)
            return self._err("INTERNAL_ERROR", "No se pudieron depurar los backups.")

    @Slot(str, result=str)
    def window_action(self, action: str) -> str:
        """Control nativo seguro de ventana frameless (sin acceso a rutas ni comandos)."""
        if self._window is None:
            return self._err("NO_WINDOW", "Ventana nativa no vinculada.")
        try:
            cmd = validate_short_text(action, "action", max_len=32)
            win_handle = self._window.windowHandle()

            if cmd == "minimize":
                self._window.showMinimized()
                return self._ok({"state": "minimized"})
            if cmd == "toggle_maximize":
                if self._window.isFullScreen():
                    return self._ok({"fullscreen": True, "blocked": True})
                if self._window.isMaximized():
                    self._window.showNormal()
                    return self._ok({"maximized": False})
                self._window.showMaximized()
                return self._ok({"maximized": True})
            if cmd == "fullscreen":
                is_fs = self._toggle_window_fullscreen()
                return self._ok({"fullscreen": is_fs})
            if cmd == "close":
                self._window.close()
                return self._ok({"closing": True})
            if cmd == "start_move":
                if self._window.isFullScreen():
                    return self._ok({"moved": False, "blocked": True})
                if win_handle is not None:
                    win_handle.startSystemMove()
                return self._ok({"moved": True})
            if cmd.startswith("start_resize:"):
                edge_key = cmd.split(":", 1)[1]
                edge = self.RESIZE_EDGES_MAP.get(edge_key)
                if edge is None:
                    raise SecurityViolationError("INVALID_EDGE", "Borde de redimensionado inválido.")
                if self._window.isMaximized() or self._window.isFullScreen():
                    return self._ok({"resizing": None, "blocked": True})
                if win_handle is not None:
                    win_handle.startSystemResize(edge)
                return self._ok({"resizing": edge_key, "blocked": False})

            raise SecurityViolationError("INVALID_WINDOW_CMD", "Comando de ventana no permitido.")
        except SecurityViolationError as exc:
            return self._err(exc.code, exc.safe_message)
        except Exception:
            return self._err("WINDOW_ERROR", "No se pudo ejecutar la acción de ventana.")

    def _toggle_window_fullscreen(self) -> bool:
        if hasattr(self._window, "toggle_fullscreen"):
            return bool(self._window.toggle_fullscreen())
        if self._window.isFullScreen():
            self._window.showNormal()
            return False
        self._window.showFullScreen()
        return True

    @Slot(result=str)
    def toggle_fullscreen(self) -> str:
        """Alterna pantalla completa nativa y devuelve JSON {ok: true, fullscreen: bool, data: {fullscreen: bool}}."""
        if self._window is None:
            return self._err("NO_WINDOW", "Ventana nativa no vinculada.")
        try:
            is_fs = self._toggle_window_fullscreen()
            return json.dumps(
                {"ok": True, "fullscreen": is_fs, "data": {"fullscreen": is_fs}, "error": None},
                ensure_ascii=False,
            )
        except Exception:
            return self._err("WINDOW_ERROR", "No se pudo alternar pantalla completa.")

    @Slot(str, result=str)
    def set_window_theme(self, theme_id: str) -> str:
        """Sincroniza el color de fondo nativo de la ventana y WebEngine con el tema activo."""
        try:
            clean_theme = validate_short_text(theme_id, "theme_id", max_len=64)
            if clean_theme not in VALID_THEMES:
                raise SecurityViolationError("INVALID_THEME", "Tema visual no reconocido.")
            if self._window is None:
                return self._err("NO_WINDOW", "Ventana nativa no vinculada.")
            bg = "#0C0C0E"
            if hasattr(self._window, "apply_theme_background"):
                bg = str(self._window.apply_theme_background(clean_theme))
            return self._ok({"theme": clean_theme, "background": bg})
        except SecurityViolationError as exc:
            return self._err(exc.code, exc.safe_message)
        except Exception:
            return self._err("WINDOW_ERROR", "No se pudo actualizar el fondo de la ventana.")

    @Slot(str, result=str)
    def dialog_action(self, action: str) -> str:
        """Ejecuta QFileDialog en Python (JS jamás recibe ni envía rutas del sistema)."""
        try:
            self._rate_limiter.check()
            cmd = validate_short_text(action, "action", max_len=64)

            if cmd == "pick_portrait":
                file_path, _ = QFileDialog.getOpenFileName(
                    self._window,
                    "Seleccionar Retrato de Ficha (PNG, JPEG, WebP <= 2 MB)",
                    "",
                    "Imágenes Raster (*.png *.jpg *.jpeg *.webp)",
                )
                if not file_path:
                    return self._ok({"cancelled": True})
                raw = Path(file_path).read_bytes()
                data_uri = validate_and_normalize_image(raw)
                return self._ok({"cancelled": False, "data_uri": data_uri})

            if cmd.startswith("export_codex"):
                parts = cmd.split(":", 1)
                cfg = self._storage.load_config()
                codex = self._storage.load_codex(cfg["active_codex_slug"])
                export_payload = copy.deepcopy(codex)

                # Si es exportación de una sola ficha: export_codex:<entity_id>
                if len(parts) == 2 and is_valid_uuid(parts[1]):
                    ent_id = parts[1]
                    ent = next(
                        (e for e in codex["entities"] if e["id"] == ent_id and e.get("deleted_at") is None),
                        None,
                    )
                    if not ent:
                        raise SecurityViolationError("NOT_FOUND", "Ficha no encontrada para exportar.")
                    export_payload["entities"] = [copy.deepcopy(ent)]
                    export_payload["title"] = f"{codex['title']} — {ent['code']}"
                    default_name = f"{sanitize_codex_slug(ent['code'].replace('-', '_'))}.codex.json"
                else:
                    export_payload["entities"] = [
                        e for e in export_payload["entities"] if e.get("deleted_at") is None
                    ]
                    default_name = f"{codex['slug']}.codex.json"

                dest_str, _ = QFileDialog.getSaveFileName(
                    self._window,
                    "Exportar Archivo Códice (.codex.json)",
                    default_name,
                    "Códice AEGIS (*.codex.json)",
                )
                if not dest_str:
                    return self._ok({"cancelled": True})

                dest_path = Path(dest_str)
                if not dest_path.name.lower().endswith(".codex.json"):
                    if dest_path.name.lower().endswith(".json"):
                        dest_path = dest_path.with_name(dest_path.name[:-5] + ".codex.json")
                    else:
                        dest_path = dest_path.with_name(dest_path.name + ".codex.json")

                from core.storage import atomic_write_json

                validate_codex(export_payload)
                atomic_write_json(dest_path, export_payload)
                return self._ok({"cancelled": False, "title": export_payload["title"]})

            if cmd in {"import_codex:replace", "import_codex:merge"}:
                mode = cmd.split(":", 1)[1]
                src_str, _ = QFileDialog.getOpenFileName(
                    self._window,
                    "Importar Archivo Códice (.codex.json)",
                    "",
                    "Códice AEGIS (*.codex.json *.json)",
                )
                if not src_str:
                    return self._ok({"cancelled": True})
                raw_bytes = Path(src_str).read_bytes()
                stem = Path(src_str).name
                target_slug = None
                if mode == "replace":
                    try:
                        target_slug = sanitize_codex_slug(stem)
                    except SecurityViolationError:
                        target_slug = f"import_{datetime.now().strftime('%H%M%S')}"

                loaded = self._storage.import_codex_bytes(raw_bytes, mode=mode, target_slug=target_slug)
                cfg = self._storage.load_config()
                return self._ok(
                    {
                        "cancelled": False,
                        "mode": mode,
                        "codex": loaded,
                        "codex_list": self._storage.list_codexes(),
                        "config": {
                            "theme": cfg["theme"],
                            "animations": cfg.get("animations", "full"),
                            "active_codex_slug": cfg["active_codex_slug"],
                            "encryption": cfg["encryption"],
                        },
                    }
                )

            raise SecurityViolationError("INVALID_DIALOG_CMD", "Diálogo no reconocido.")
        except SecurityViolationError as exc:
            return self._err(exc.code, exc.safe_message)
        except Exception as exc:
            if self._logger:
                self._logger.error("Error en dialog_action(%s): %s", action, type(exc).__name__)
            return self._err("DIALOG_ERROR", "No se pudo completar la operación de archivo.")

    @staticmethod
    def _build_crop_data_url(raw_bytes: bytes, mime: str, *, max_w: int = 1600, max_h: int = 1600) -> str:
        """Devuelve un data:image/* autónomo y optimizado (sin dependencias frágiles de rutas relativas)."""
        if not raw_bytes:
            return ""
        if len(raw_bytes) <= 220_000 and max_w >= 960:
            return f"data:{mime};base64,{base64.b64encode(raw_bytes).decode('ascii')}"
        try:
            from PySide6.QtCore import QBuffer, QIODevice, Qt
            from PySide6.QtGui import QImage

            img = QImage.fromData(raw_bytes)
            if not img.isNull():
                if img.width() > max_w or img.height() > max_h:
                    img = img.scaled(
                        max_w,
                        max_h,
                        Qt.AspectRatioMode.KeepAspectRatio,
                        Qt.TransformationMode.SmoothTransformation,
                    )
                buf = QBuffer()
                buf.open(QIODevice.OpenModeFlag.WriteOnly)
                fmt = "PNG" if mime == "image/png" and len(raw_bytes) <= 350_000 else "JPEG"
                img.save(buf, fmt, 88)
                encoded = base64.b64encode(bytes(buf.data())).decode("ascii")
                if encoded:
                    out_mime = "image/png" if fmt == "PNG" else "image/jpeg"
                    return f"data:{out_mime};base64,{encoded}"
        except Exception:
            pass
        if len(raw_bytes) <= 4_500_000:
            return f"data:{mime};base64,{base64.b64encode(raw_bytes).decode('ascii')}"
        return ""

    def _save_media_bytes(self, raw_bytes: bytes, kind: str) -> dict[str, Any]:
        if not raw_bytes:
            raise SecurityViolationError("INVALID_IMAGE", "Archivo de media vacío.")
        if len(raw_bytes) > MAX_MEDIA_FILE_BYTES:
            raise SecurityViolationError("IMAGE_TOO_LARGE", "El archivo supera el límite máximo de 50 MB.")
        mime, ext = detect_media_ext_by_magic(raw_bytes)
        media_dir = self._storage.paths.media_dir
        media_dir.mkdir(parents=True, exist_ok=True)
        fname = f"{new_uuid()}.{ext}"
        dest = ensure_path_within(media_dir / fname, media_dir)
        dest.write_bytes(raw_bytes)
        rel_path = f"data/media/{fname}"
        file_url = QUrl.fromLocalFile(str(dest)).toString()
        is_av = str(kind or "").lower() == "avatar"
        is_bn = str(kind or "").lower() == "banner"
        max_w = 256 if is_av else (960 if is_bn else 1600)
        max_h = 256 if is_av else (300 if is_bn else 1600)
        crop_data_url = self._build_crop_data_url(raw_bytes, mime, max_w=max_w, max_h=max_h)
        return {
            "cancelled": False,
            "kind": kind,
            "rel_path": rel_path,
            "file_url": file_url,
            "crop_data_url": crop_data_url,
            "mime": mime,
            "size_bytes": len(raw_bytes),
        }

    @Slot(str, result=str)
    def pick_stock_attachment(self, item_id: str = "") -> str:
        """Adjunta una factura/póliza local (PDF o imagen) copiándola a %APPDATA%\\Apex\\attachments\\."""
        try:
            self._rate_limiter.check()
            file_path, _ = QFileDialog.getOpenFileName(
                self._window,
                "Adjuntar factura, garantía o póliza",
                "",
                "Documentos e Imágenes (*.pdf *.png *.jpg *.jpeg *.webp)",
            )
            if not file_path:
                return self._ok({"cancelled": True})
            src_path = Path(file_path)
            if not src_path.is_file():
                raise SecurityViolationError("INVALID_FILE", "El archivo seleccionado no existe.")
            size_bytes = src_path.stat().st_size
            if size_bytes <= 0 or size_bytes > 50 * 1024 * 1024:
                raise SecurityViolationError("INVALID_FILE", "El adjunto debe pesar entre 1 byte y 50 MB.")
            ext = src_path.suffix.lower().lstrip(".")
            if ext not in {"pdf", "png", "jpg", "jpeg", "webp"}:
                raise SecurityViolationError("INVALID_FILE", "Solo se permiten PDF, PNG, JPG o WEBP.")
            att_dir = self._storage.paths.base_dir / "attachments"
            att_dir.mkdir(parents=True, exist_ok=True)
            fname = f"att-{new_uuid()[:12]}.{ext}"
            dest = ensure_path_within(att_dir / fname, att_dir)
            import shutil

            shutil.copyfile(src_path, dest)
            return self._ok({
                "cancelled": False,
                "attachment": {
                    "id": f"att-{new_uuid()[:8]}",
                    "name": src_path.name[:160],
                    "rel_path": f"attachments/{fname}",
                    "added_at": now_local_iso(),
                },
            })
        except SecurityViolationError as exc:
            return self._err(exc.code, exc.safe_message)
        except Exception as exc:
            if self._logger:
                self._logger.error("Error en pick_stock_attachment: %s", type(exc).__name__)
            return self._err("INTERNAL_ERROR", "No se pudo adjuntar el comprobante.")

    @Slot(str, result=str)
    def open_stock_attachment(self, rel_path: str) -> str:
        """Abre localmente un comprobante almacenado en %APPDATA%\\Apex\\attachments\\."""
        try:
            self._rate_limiter.check()
            clean_rel = str(rel_path or "").replace("\\", "/").strip()
            if not clean_rel.startswith("attachments/"):
                raise SecurityViolationError("INVALID_PATH", "Ruta de adjunto inválida.")
            att_dir = self._storage.paths.base_dir / "attachments"
            target = ensure_path_within(self._storage.paths.base_dir / clean_rel, att_dir)
            if not target.is_file():
                raise SecurityViolationError("NOT_FOUND", "Archivo adjunto no encontrado en disco.")
            if hasattr(os, "startfile"):
                os.startfile(str(target))  # type: ignore[attr-defined]
            return self._ok({"opened": True, "name": target.name})
        except SecurityViolationError as exc:
            return self._err(exc.code, exc.safe_message)
        except Exception as exc:
            if self._logger:
                self._logger.error("Error en open_stock_attachment: %s", type(exc).__name__)
            return self._err("INTERNAL_ERROR", "No se pudo abrir el comprobante.")

    @Slot(result=str)
    def pick_bank_statement_file(self) -> str:
        """Abre un QFileDialog local para resúmenes bancarios (CSV/XLSX/PDF) y devuelve vista previa offline."""
        try:
            self._rate_limiter.check()
            docs_dir = QStandardPaths.writableLocation(QStandardPaths.StandardLocation.DocumentsLocation) or str(Path.home())
            file_path, _ = QFileDialog.getOpenFileName(
                self._window if isinstance(self._window, QWidget) else None,
                "Importar resumen bancario o billetera (CSV / XLSX / PDF)",
                docs_dir,
                "Resúmenes (*.csv *.xlsx *.pdf);;CSV (*.csv);;Excel (*.xlsx);;PDF (*.pdf)",
            )
            if not file_path:
                return self._ok({"cancelled": True})
            parsed = parse_bank_file(file_path)
            state = self._storage.load_command_state()
            tr = state.get("treasury") or {}
            preview = build_bank_import_preview(
                parsed["headers"],
                parsed["raw_rows"],
                mapping=parsed["suggested_mapping"],
                existing_transactions=tr.get("transactions") or [],
                rules=tr.get("categorization_rules") or [],
            )
            return self._ok(
                {
                    "cancelled": False,
                    "file_name": parsed["file_name"],
                    "file_type": parsed["file_type"],
                    "delimiter": parsed["delimiter"],
                    "headers": parsed["headers"],
                    "raw_rows": parsed["raw_rows"],
                    "total_raw_rows": parsed["total_raw_rows"],
                    "preview": preview,
                }
            )
        except SecurityViolationError as exc:
            return self._err(exc.code, exc.safe_message)
        except Exception as exc:
            if self._logger:
                self._logger.error("Error en pick_bank_statement_file: %s", type(exc).__name__)
            return self._err("BANK_IMPORT_ERROR", "No se pudo leer el archivo de resumen bancario.")

    @Slot(result=str)
    def pick_vault_doc_file(self) -> str:
        """Adjunta un documento (PDF/PNG/JPG validado por magic bytes) en %APPDATA%\\Apex\\vault_docs\\."""
        try:
            self._rate_limiter.check()
            docs_dir = QStandardPaths.writableLocation(QStandardPaths.StandardLocation.DocumentsLocation) or str(Path.home())
            file_path, _ = QFileDialog.getOpenFileName(
                self._window if isinstance(self._window, QWidget) else None,
                "Adjuntar documento a la Bóveda Documental",
                docs_dir,
                "Documentos e Imágenes (*.pdf *.png *.jpg *.jpeg)",
            )
            if not file_path:
                return self._ok({"cancelled": True})
            src = Path(file_path)
            if not src.is_file():
                raise SecurityViolationError("NOT_FOUND", "Archivo seleccionado no encontrado.")
            raw = src.read_bytes()
            mime, safe_ext = detect_vault_doc_mime_by_magic(raw)
            vdir = self._storage.paths.vault_docs_dir
            vdir.mkdir(parents=True, exist_ok=True)
            fname = f"vdoc-{new_uuid()[:12]}{safe_ext}"
            dest = ensure_path_within(vdir / fname, vdir)
            dest.write_bytes(raw)
            return self._ok(
                {
                    "cancelled": False,
                    "attachment_rel": f"vault_docs/{fname}",
                    "attachment_name": src.name[:180],
                    "attachment_mime": mime,
                    "size_bytes": len(raw),
                }
            )
        except SecurityViolationError as exc:
            return self._err(exc.code, exc.safe_message)
        except Exception as exc:
            if self._logger:
                self._logger.error("Error en pick_vault_doc_file: %s", type(exc).__name__)
            return self._err("VAULT_DOC_ERROR", "No se pudo guardar el adjunto documental.")

    @Slot(str, result=str)
    def open_vault_doc_file(self, rel_path: str) -> str:
        """Abre localmente un archivo confinado estrictamente a %APPDATA%\\Apex\\vault_docs\\."""
        try:
            self._rate_limiter.check()
            clean_rel = str(rel_path or "").replace("\\", "/").strip()
            if not clean_rel.startswith("vault_docs/") or ".." in clean_rel:
                raise SecurityViolationError("INVALID_PATH", "Ruta documental inválida.")
            vdir = self._storage.paths.vault_docs_dir
            target = ensure_path_within(self._storage.paths.base_dir / clean_rel, vdir)
            if not target.is_file():
                raise SecurityViolationError("NOT_FOUND", "El archivo adjunto no se encuentra en la Bóveda.")
            import os as _os
            if hasattr(_os, "startfile"):
                _os.startfile(str(target))  # type: ignore[attr-defined]
            return self._ok({"opened": True, "name": target.name})
        except SecurityViolationError as exc:
            return self._err(exc.code, exc.safe_message)
        except Exception as exc:
            if self._logger:
                self._logger.error("Error en open_vault_doc_file: %s", type(exc).__name__)
            return self._err("VAULT_DOC_OPEN_ERROR", "No se pudo abrir el archivo documental.")

    @Slot(str, result=str)
    def pick_and_save_media(self, kind: str = "general") -> str:
        """Abre QFileDialog (.png/.jpg/.jpeg/.webp/.gif), copia a media_dir/<uuid>.<ext> con vista previa segura."""
        try:
            self._rate_limiter.check()
            clean_kind = validate_short_text(kind or "general", "kind", max_len=40)
            file_path, _ = QFileDialog.getOpenFileName(
                self._window,
                "Seleccionar Imagen o GIF",
                "",
                "Imágenes y GIF (*.png *.jpg *.jpeg *.webp *.gif)",
            )
            if not file_path:
                return self._ok({"cancelled": True, "kind": clean_kind})

            src_path = Path(file_path)
            if not src_path.is_file():
                raise SecurityViolationError("INVALID_IMAGE", "El archivo seleccionado no existe.")
            size_bytes = src_path.stat().st_size
            if size_bytes <= 0:
                raise SecurityViolationError("INVALID_IMAGE", "El archivo seleccionado está vacío.")
            if size_bytes > 100 * 1024 * 1024:
                raise SecurityViolationError("IMAGE_TOO_LARGE", "El archivo supera el límite máximo de 100 MB.")

            with open(src_path, "rb") as fh:
                head = fh.read(4096)
            mime, ext = detect_media_ext_by_magic(head)

            media_dir = self._storage.paths.media_dir
            media_dir.mkdir(parents=True, exist_ok=True)
            fname = f"{new_uuid()}.{ext}"
            dest = ensure_path_within(media_dir / fname, media_dir)

            import shutil

            shutil.copyfile(src_path, dest)
            rel_path = f"data/media/{fname}"
            file_url = QUrl.fromLocalFile(str(dest)).toString()
            crop_data_url = ""
            try:
                if size_bytes <= 20 * 1024 * 1024:
                    crop_data_url = self._build_crop_data_url(dest.read_bytes(), mime)
            except Exception:
                crop_data_url = ""
            return self._ok(
                {
                    "cancelled": False,
                    "kind": clean_kind,
                    "rel_path": rel_path,
                    "file_url": file_url,
                    "crop_data_url": crop_data_url,
                    "mime": mime,
                    "size_bytes": size_bytes,
                }
            )
        except SecurityViolationError as exc:
            return self._err(exc.code, exc.safe_message)
        except Exception as exc:
            if self._logger:
                self._logger.error("Error en pick_and_save_media: %s", type(exc).__name__)
            return self._err("MEDIA_ERROR", "No se pudo guardar el archivo multimedia local.")

    @Slot(str, result=str)
    def save_media_file(self, payload_json: str) -> str:
        """Fallback drag-and-drop Base64 (hasta 50 MB) que persiste en data/media/<uuid>.<ext>."""
        try:
            self._rate_limiter.check()
            # 50 MB binarios en base64 ocupan ~67 MB + metadatos JSON
            payload = parse_safe_json(payload_json or "{}", max_bytes=75 * 1024 * 1024)
            if not isinstance(payload, dict):
                raise SecurityViolationError("INVALID_PAYLOAD", "El payload de media debe ser un objeto JSON.")
            clean_kind = validate_short_text(payload.get("kind") or "general", "kind", max_len=40)

            raw_b64 = payload.get("data_base64") or payload.get("data_url") or ""
            if not isinstance(raw_b64, str) or not raw_b64.strip():
                raise SecurityViolationError("INVALID_IMAGE", "Falta contenido Base64 para guardar media.")

            cleaned = raw_b64.strip()
            lowered = cleaned.lower()
            if "http://" in lowered or "https://" in lowered or "image/svg" in lowered:
                raise SecurityViolationError("SVG_FORBIDDEN", "Tipo de media prohibido por seguridad.")

            if cleaned.lower().startswith("data:"):
                match = _OPERATOR_DATA_IMAGE_RE.match(cleaned)
                if not match:
                    raise SecurityViolationError(
                        "UNSAFE_IMAGE_URI",
                        "Solo se permiten imágenes PNG, JPEG, WebP o GIF en Base64.",
                    )
                b64_body = re.sub(r"\s+", "", match.group(2))
            else:
                b64_body = re.sub(r"\s+", "", cleaned)

            try:
                raw_bytes = base64.b64decode(b64_body, validate=True)
            except Exception as exc:
                raise SecurityViolationError("INVALID_IMAGE", "Codificación Base64 inválida.") from exc

            saved = self._save_media_bytes(raw_bytes, clean_kind)
            return self._ok(saved)
        except SecurityViolationError as exc:
            return self._err(exc.code, exc.safe_message)
        except Exception as exc:
            if self._logger:
                self._logger.error("Error en save_media_file: %s", type(exc).__name__)
            return self._err("MEDIA_ERROR", "No se pudo guardar el archivo multimedia.")

    @Slot(str, result=str)
    def read_media_crop_data_url(self, rel_or_url: str) -> str:
        """Devuelve un data:image/* seguro de una media local existente para evitar canvas tainted de file://."""
        try:
            self._rate_limiter.check()
            raw_ref = str(rel_or_url or "").strip()
            if not raw_ref:
                return self._ok({"crop_data_url": ""})
            if raw_ref.lower().startswith("data:image/"):
                return self._ok({"crop_data_url": raw_ref})
            normalized = raw_ref.replace("\\", "/")
            if "/data/media/" in normalized:
                tail = normalized.split("/data/media/", 1)[1].split("?", 1)[0].strip("/")
            elif normalized.startswith("data/media/"):
                tail = normalized.split("data/media/", 1)[1].split("?", 1)[0].strip("/")
            elif "/media/" in normalized:
                tail = normalized.split("/media/", 1)[1].split("?", 1)[0].strip("/")
            else:
                return self._ok({"crop_data_url": ""})
            from urllib.parse import unquote

            fname = Path(unquote(tail)).name
            if not fname or ".." in tail or "/" in unquote(tail):
                return self._ok({"crop_data_url": ""})
            media_dir = self._storage.paths.media_dir
            base_dir = self._storage.paths.base_dir
            root_dir = base_dir.parent.parent if base_dir.parent.name in {"accounts", "cloud_profiles"} else base_dir
            candidates = [media_dir / fname, root_dir / "data" / "media" / fname]
            found: Path | None = None
            for cand in candidates:
                if cand.is_file():
                    found = cand
                    break
            if found is None:
                return self._ok({"crop_data_url": ""})
            raw_bytes = found.read_bytes()
            mime, _ext = detect_media_ext_by_magic(raw_bytes)
            return self._ok({"crop_data_url": self._build_crop_data_url(raw_bytes, mime)})
        except Exception as exc:
            if self._logger:
                self._logger.error("Error en read_media_crop_data_url: %s", type(exc).__name__)
            return self._ok({"crop_data_url": ""})

    @Slot(str, result=str)
    def fetch_market_data(self, query_json: str) -> str:
        """Consulta mercado en tiempo real o Wikipedia con caché offline en data/market_cache.json."""
        try:
            payload = parse_safe_json(query_json or "{}")
            if not isinstance(payload, dict):
                raise SecurityViolationError("INVALID_PAYLOAD", "La consulta debe ser un objeto JSON.")
            result = self._market.fetch(payload)
            return self._ok(result)
        except SecurityViolationError as exc:
            return self._err(exc.code, exc.safe_message)
        except Exception as exc:
            if self._logger:
                self._logger.error("Error en fetch_market_data: %s", type(exc).__name__)
            return self._err("MARKET_ERROR", "No se pudo consultar el servicio de datos.")

    @Slot(str, str)
    def fetch_market_data_async(self, req_id: str, query_json: str) -> None:
        """Ejecuta fetch_market_data en hilo de fondo para no bloquear la UI de Qt."""
        clean_id = str(req_id or "")[:64]

        def _worker() -> None:
            try:
                payload = parse_safe_json(query_json or "{}")
                if not isinstance(payload, dict):
                    raise SecurityViolationError("INVALID_PAYLOAD", "La consulta debe ser un objeto JSON.")
                result = self._market.fetch(payload)
                out_json = self._ok(result)
            except SecurityViolationError as exc:
                out_json = self._err(exc.code, exc.safe_message)
            except Exception as exc:
                if self._logger:
                    self._logger.error("Error en fetch_market_data_async: %s", type(exc).__name__)
                out_json = self._err("MARKET_ERROR", "No se pudo consultar el servicio de datos.")
            try:
                self.marketDataResult.emit(clean_id, out_json)
            except RuntimeError:
                pass

        try:
            self._market_executor.submit(_worker)
        except Exception:
            self.marketDataResult.emit(clean_id, self._err("MARKET_ERROR", "No se pudo iniciar la consulta de datos."))

    def _dispatch_sub_app(self, app_id: str, *, activate_view: bool) -> str:
        """Valida y delega la precarga o apertura de una sub-aplicación embebida."""
        action = "abrir" if activate_view else "precargar"
        try:
            self._rate_limiter.check()
            clean_id = validate_short_text(app_id or "", "app_id", max_len=32).lower()
            if clean_id not in {"strata"}:
                raise SecurityViolationError("UNKNOWN_SUB_APP", f"Sub-aplicación no reconocida: {clean_id}")
            if self._window is None or not hasattr(self._window, "open_sub_app"):
                raise SecurityViolationError("NO_WINDOW_HOST", "La ventana host no soporta sub-aplicaciones embebidas.")
            if activate_view:
                res = self._window.open_sub_app(clean_id)
            else:
                res = self._window.open_sub_app(clean_id, activate_view=False)
            if not res.get("ok"):
                raise SecurityViolationError(
                    "SUB_APP_ERROR",
                    str(res.get("error") or f"No se pudo {action} la sub-aplicación."),
                )
            return self._ok(res)
        except SecurityViolationError as exc:
            return self._err(exc.code, exc.safe_message)
        except Exception as exc:
            if self._logger:
                self._logger.error("Error al %s sub_app: %s", action, type(exc).__name__)
            return self._err("SUB_APP_ERROR", f"No se pudo {action} la sub-aplicación integrada.")

    @Slot(str, result=str)
    def preload_sub_app(self, app_id: str) -> str:
        """Pre-inicializa una sub-aplicación embebida en segundo plano sin cambiar la vista activa."""
        return self._dispatch_sub_app(app_id, activate_view=False)

    @Slot(str, int, result=str)
    def run_sub_app_tutorial(self, app_id: str, start_step: int = 0) -> str:
        """Abre una sub-aplicación embebida (Strata) e inicia su recorrido Spotlight en vivo."""
        try:
            self._rate_limiter.check()
            clean_id = validate_short_text(app_id or "strata", "app_id", max_len=32).lower()
            if clean_id != "strata":
                raise SecurityViolationError("UNKNOWN_SUB_APP", f"Sub-aplicación no reconocida: {clean_id}")
            if self._window is None or not hasattr(self._window, "run_strata_tutorial"):
                raise SecurityViolationError("NO_WINDOW_HOST", "La ventana host no soporta tutorial embebido.")
            step_num = max(0, min(20, int(start_step or 0)))
            res = self._window.run_strata_tutorial(step_num)
            return self._ok(res)
        except SecurityViolationError as exc:
            return self._err(exc.code, exc.safe_message)
        except Exception as exc:
            if self._logger:
                self._logger.error("Error al abrir tutorial de sub_app: %s", type(exc).__name__)
            return self._err("SUB_APP_ERROR", "No se pudo iniciar el tutorial dentro de Strata.")

    @Slot(str, result=str)
    def open_sub_app(self, app_id: str) -> str:
        """Abre una sub-aplicación nativa embebida (p. ej. 'strata') dentro de la ventana principal."""
        return self._dispatch_sub_app(app_id, activate_view=True)

    @Slot(result=str)
    def get_sub_app_sessions(self) -> str:
        """Devuelve el estado de sesiones activas de sub-aplicaciones (multitarea)."""
        if self._window is not None and hasattr(self._window, "get_sub_app_sessions"):
            return self._ok(self._window.get_sub_app_sessions())
        return self._ok({"strata": {"loaded": False, "active": False, "dirty": False, "file_name": "", "doc_title": ""}})

    @Slot(str, result=str)
    def toggle_sub_app(self, app_id: str) -> str:
        """Alterna instantáneamente (estilo Alt+Tab, sin pestañas) entre una sub-app (Strata) y AEGIS."""
        try:
            self._rate_limiter.check()
            clean_id = validate_short_text(app_id or "strata", "app_id", max_len=32).lower()
            if clean_id != "strata":
                raise SecurityViolationError("UNKNOWN_SUB_APP", f"Sub-aplicación no reconocida: {clean_id}")
            if self._window is None or not hasattr(self._window, "quick_toggle_strata"):
                raise SecurityViolationError("NO_WINDOW_HOST", "La ventana host no soporta cambio rápido de vista.")
            res = self._window.quick_toggle_strata()
            return self._ok(res)
        except SecurityViolationError as exc:
            return self._err(exc.code, exc.safe_message)
        except Exception as exc:
            if self._logger:
                self._logger.error("Error al alternar sub_app: %s", type(exc).__name__)
            return self._err("SUB_APP_ERROR", "No se pudo alternar entre AEGIS y Strata.")

    @staticmethod
    def _dir_size_and_count(folder: Path) -> tuple[int, int]:
        if not folder or not folder.exists():
            return 0, 0
        total = 0
        count = 0
        try:
            for item in folder.rglob("*"):
                if item.is_file():
                    count += 1
                    try:
                        total += int(item.stat().st_size)
                    except OSError:
                        pass
        except OSError:
            pass
        return total, count

    def _compute_cache_stats(self) -> dict[str, int]:
        paths = self._storage.paths
        data_bytes = 0
        for fp in (paths.command_state_file, paths.config_file):
            if fp.exists() and fp.is_file():
                try:
                    data_bytes += int(fp.stat().st_size)
                except OSError:
                    pass
        codex_bytes, _ = self._dir_size_and_count(paths.codexes_dir)
        data_bytes += codex_bytes

        backups_bytes, backup_count = self._dir_size_and_count(paths.backups_dir)
        media_bytes, media_count = self._dir_size_and_count(paths.media_dir)

        cache_bytes = 0
        if paths.market_cache_file.exists() and paths.market_cache_file.is_file():
            try:
                cache_bytes += int(paths.market_cache_file.stat().st_size)
            except OSError:
                pass
        logs_bytes, _ = self._dir_size_and_count(paths.logs_dir)
        cache_bytes += logs_bytes
        try:
            for tmpf in paths.base_dir.rglob("*.tmp"):
                if tmpf.is_file():
                    cache_bytes += int(tmpf.stat().st_size)
        except OSError:
            pass

        qt_cache_raw = QStandardPaths.writableLocation(QStandardPaths.StandardLocation.CacheLocation)
        if qt_cache_raw:
            qt_cache_dir = Path(qt_cache_raw)
            qt_bytes, _ = self._dir_size_and_count(qt_cache_dir)
            cache_bytes += qt_bytes

        total_bytes = data_bytes + backups_bytes + media_bytes + cache_bytes
        return {
            "total_bytes": total_bytes,
            "data_bytes": data_bytes,
            "backups_bytes": backups_bytes,
            "media_bytes": media_bytes,
            "cache_bytes": cache_bytes,
            "backup_count": backup_count,
            "media_count": media_count,
        }

    @Slot(result=str)
    def get_cache_stats(self) -> str:
        """Reporta el uso de espacio por datos, multimedia, copias de seguridad y caché temporal."""
        try:
            return self._ok(self._compute_cache_stats())
        except Exception as exc:
            if self._logger:
                self._logger.error("Error en get_cache_stats: %s", type(exc).__name__)
            return self._err("CACHE_STATS_ERROR", "No se pudo calcular el uso de espacio local.")

    @Slot(str, result=str)
    def clear_app_cache(self, options_json: str = "{}") -> str:
        """Limpia caché temporal (mercado, *.tmp, WebEngine) sin afectar datos ni proyectos."""
        try:
            self._rate_limiter.check()
            opts = parse_safe_json(options_json or "{}") if options_json else {}
            if not isinstance(opts, dict):
                opts = {}
            before = self._compute_cache_stats()
            paths = self._storage.paths

            if opts.get("clear_market_cache", True) and paths.market_cache_file.exists():
                try:
                    paths.market_cache_file.unlink()
                except OSError:
                    pass

            if opts.get("clear_tmp", True):
                try:
                    for tmpf in paths.base_dir.rglob("*.tmp"):
                        if tmpf.is_file():
                            try:
                                tmpf.unlink()
                            except OSError:
                                pass
                except OSError:
                    pass

            if opts.get("clear_web_cache", True):
                try:
                    from PySide6.QtWebEngineCore import QWebEngineProfile
                    QWebEngineProfile.defaultProfile().clearHttpCache()
                except Exception:
                    pass
                if self._window is not None:
                    prof = getattr(self._window, "_profile", None)
                    if prof is not None and hasattr(prof, "clearHttpCache"):
                        try:
                            prof.clearHttpCache()
                        except Exception:
                            pass
                qt_cache_raw = QStandardPaths.writableLocation(QStandardPaths.StandardLocation.CacheLocation)
                if qt_cache_raw:
                    qt_dir = Path(qt_cache_raw)
                    if qt_dir.exists() and qt_dir.is_dir():
                        for entry in qt_dir.iterdir():
                            try:
                                if entry.is_file():
                                    entry.unlink()
                            except OSError:
                                pass

            pruned_backups = 0
            if opts.get("prune_backups", False):
                keep = max(3, min(20, int(opts.get("keep_backups", 5) or 5)))
                if hasattr(self._storage, "prune_backups"):
                    res_prune = self._storage.prune_backups(keep_latest=keep)
                    if isinstance(res_prune, int):
                        pruned_backups = res_prune
                    elif isinstance(res_prune, dict):
                        pruned_backups = int(res_prune.get("removed", 0))
                    else:
                        pruned_backups = 0

            after = self._compute_cache_stats()
            freed = max(0, before["total_bytes"] - after["total_bytes"])
            return self._ok({
                "freed_bytes": freed,
                "pruned_backups": pruned_backups,
                "stats": after,
            })
        except SecurityViolationError as exc:
            return self._err(exc.code, exc.safe_message)
        except Exception as exc:
            if self._logger:
                self._logger.error("Error en clear_app_cache: %s", type(exc).__name__)
            return self._err("CACHE_CLEAR_ERROR", "No se pudo limpiar la caché temporal.")

    def _local_display_prefs_dir(self) -> Path:
        base_dir = self._storage.paths.base_dir
        return base_dir.parent.parent if base_dir.parent.name in {"accounts", "cloud_profiles"} else base_dir

    @Slot(result=str)
    def get_display_prefs(self) -> str:
        """Devuelve las preferencias locales de motor gráfico del equipo actual."""
        try:
            prefs = load_display_prefs(self._local_display_prefs_dir())
            return self._ok({"display_prefs": prefs})
        except Exception as exc:
            if self._logger:
                self._logger.error("Error en get_display_prefs: %s", type(exc).__name__)
            return self._err("DISPLAY_PREFS_ERROR", "No se pudieron leer las preferencias gráficas.")

    @Slot(str, result=str)
    def save_display_prefs(self, payload_json: str = "{}") -> str:
        """Guarda el perfil gráfico local en display_prefs.json (nunca sincroniza a nube)."""
        try:
            self._rate_limiter.check()
            parsed = parse_safe_json(payload_json or "{}") if payload_json else {}
            if not isinstance(parsed, dict):
                raise SecurityViolationError("INVALID_PAYLOAD", "Se esperaba un objeto JSON de preferencias.")
            raw_mode = str(parsed.get("gpu_mode", "") or "").strip().lower()
            if raw_mode not in VALID_GPU_MODES:
                raise SecurityViolationError("INVALID_GPU_MODE", "Modo gráfico no reconocido.")
            saved = save_display_prefs({"gpu_mode": raw_mode}, base_dir=self._local_display_prefs_dir())
            return self._ok({"display_prefs": saved, "restart_required": True})
        except SecurityViolationError as exc:
            return self._err(exc.code, exc.safe_message)
        except Exception as exc:
            if self._logger:
                self._logger.error("Error en save_display_prefs: %s", type(exc).__name__)
            return self._err("DISPLAY_PREFS_SAVE_ERROR", "No se pudieron guardar las preferencias gráficas.")

    @Slot(result=str)
    def restart_application(self) -> str:
        """Relanza AEGIS liberando el lock de instancia previa para aplicar flags gráficos."""
        if self._window is None or not hasattr(self._window, "restart_application"):
            return self._err("NO_WINDOW", "Ventana nativa no disponible para reiniciar.")
        try:
            started = bool(self._window.restart_application())
            if not started:
                return self._err("RESTART_FAILED", "No se pudo lanzar el nuevo proceso.")
            return self._ok({"restarting": True})
        except Exception as exc:
            if self._logger:
                self._logger.error("Error en restart_application: %s", type(exc).__name__)
            return self._err("RESTART_ERROR", "No se pudo reiniciar la aplicación.")

    def _copy_text_to_clipboard(self, text: str, *, sensitive: bool = False) -> bool:
        """Copia texto al portapapeles nativo de Qt y programa limpieza condicional a los 45s si sensitive=True."""
        clean_text = str(text or "")
        app = QApplication.instance()
        if app is None:
            return False
        cb = app.clipboard()
        if cb is None:
            return False
        cb.setText(clean_text)
        if sensitive and clean_text:
            expected_snapshot = clean_text

            def _clear_if_unchanged() -> None:
                try:
                    cur_app = QApplication.instance()
                    if cur_app is None:
                        return
                    cur_cb = cur_app.clipboard()
                    if cur_cb is not None and cur_cb.text() == expected_snapshot:
                        cur_cb.clear()
                except Exception:
                    pass

            QTimer.singleShot(45_000, _clear_if_unchanged)
        return True

    @Slot(str, bool, result=str)
    def copy_to_clipboard(self, text: str, sensitive: bool = False) -> str:
        """Slot nativo expuesto al WebView para copiar al portapapeles (con limpieza a 45s si es sensible)."""
        try:
            copied = self._copy_text_to_clipboard(str(text or ""), sensitive=bool(sensitive))
            if not copied:
                return self._err("CLIPBOARD_UNAVAILABLE", "No se pudo acceder al portapapeles del sistema.")
            return self._ok({"copied": True, "sensitive": bool(sensitive), "auto_clear_seconds": 45 if sensitive else 0})
        except Exception as exc:
            if self._logger:
                self._logger.error("Error en copy_to_clipboard: %s", type(exc).__name__)
            return self._err("CLIPBOARD_ERROR", "No se pudo copiar al portapapeles.")

    @staticmethod
    def _decode_png_data_url(data_url: str) -> bytes:
        raw = str(data_url or "").strip()
        if not raw.startswith("data:image/png;base64,"):
            raise SecurityViolationError("INVALID_IMAGE", "Solo se permiten capturas PNG en base64.")
        b64_part = raw.split(",", 1)[1]
        try:
            img_bytes = base64.b64decode(b64_part, validate=True)
        except Exception as exc:
            raise SecurityViolationError("INVALID_IMAGE", "Datos PNG inválidos.") from exc
        if len(img_bytes) < 64 or len(img_bytes) > 15 * 1024 * 1024 or not img_bytes.startswith(b"\x89PNG\r\n\x1a\n"):
            raise SecurityViolationError("INVALID_IMAGE", "Cabecera o tamaño PNG inválido.")
        return img_bytes

    @Slot(str, result=str)
    def copy_image_to_clipboard(self, data_url: str) -> str:
        """Copia una imagen PNG (data URL) directamente al portapapeles del sistema operativo (100% offline)."""
        try:
            img_bytes = self._decode_png_data_url(data_url)
            qimg = QImage.fromData(img_bytes, "PNG")
            if qimg.isNull():
                return self._err("INVALID_IMAGE", "No se pudo decodificar la imagen PNG.")
            qapp = QApplication.instance()
            if qapp is None:
                return self._err("CLIPBOARD_UNAVAILABLE", "Portapapeles no disponible.")
            cb = qapp.clipboard()
            if cb is None:
                return self._err("CLIPBOARD_UNAVAILABLE", "Portapapeles no disponible.")
            cb.setImage(qimg)
            return self._ok({"copied": True, "width": int(qimg.width()), "height": int(qimg.height())})
        except SecurityViolationError as exc:
            return self._err(exc.code, exc.safe_message)
        except Exception as exc:
            if self._logger:
                self._logger.error("Error en copy_image_to_clipboard: %s", type(exc).__name__)
            return self._err("CLIPBOARD_ERROR", "No se pudo copiar la imagen al portapapeles.")

    @Slot(str, str, result=str)
    def save_image_file(self, data_url: str, suggested_name: str = "apex_resumen.png") -> str:
        """Guarda una captura PNG (data URL) en disco mediante diálogo nativo de Windows."""
        try:
            img_bytes = self._decode_png_data_url(data_url)
            safe_name = re.sub(r"[^A-Za-z0-9._-]+", "_", str(suggested_name or "apex_resumen.png")).strip("._") or "apex_resumen.png"
            if not safe_name.lower().endswith(".png"):
                safe_name += ".png"
            default_dir = QStandardPaths.writableLocation(QStandardPaths.StandardLocation.PicturesLocation) or str(Path.home())
            parent = self._window if isinstance(self._window, QWidget) else None
            dest, _ = QFileDialog.getSaveFileName(
                parent,
                "Guardar imagen PNG",
                str(Path(default_dir) / safe_name),
                "Imagen PNG (*.png)",
            )
            if not dest:
                return self._ok({"saved": False, "cancelled": True})
            dest_path = Path(dest)
            if dest_path.suffix.lower() != ".png":
                dest_path = dest_path.with_suffix(".png")
            dest_path.write_bytes(img_bytes)
            return self._ok({"saved": True, "path": str(dest_path), "size_bytes": len(img_bytes)})
        except SecurityViolationError as exc:
            return self._err(exc.code, exc.safe_message)
        except Exception as exc:
            if self._logger:
                self._logger.error("Error en save_image_file: %s", type(exc).__name__)
            return self._err("SAVE_IMAGE_ERROR", "No se pudo guardar la imagen PNG.")

    def _scan_data_audit(self, state: dict[str, Any]) -> dict[str, Any]:
        """Detecta contactos duplicados (nombre similar o alias repetido), movimientos sin categoría y adjuntos huérfanos."""
        ensure_unified_state_defaults(state)
        contacts = [c for c in (state.get("contacts") or []) if isinstance(c, dict) and not c.get("deleted_at")]
        norm_name = lambda s: re.sub(r"[^a-z0-9]+", "", str(s or "").strip().lower())
        norm_alias = lambda s: str(s or "").strip().lower()

        duplicate_pairs: list[dict[str, Any]] = []
        seen_pair_keys: set[tuple[str, str]] = set()
        for i in range(len(contacts)):
            c1 = contacts[i]
            n1 = norm_name(c1.get("name"))
            a1 = norm_alias(c1.get("alias_or_cbu"))
            for j in range(i + 1, len(contacts)):
                c2 = contacts[j]
                n2 = norm_name(c2.get("name"))
                a2 = norm_alias(c2.get("alias_or_cbu"))
                reason = ""
                if a1 and a2 and a1 == a2:
                    reason = f"Alias/CBU repetido ({c1.get('alias_or_cbu')})"
                elif n1 and n2 and (n1 == n2 or (len(n1) >= 4 and len(n2) >= 4 and (n1 in n2 or n2 in n1))):
                    reason = "Nombre idéntico o muy similar"
                if reason:
                    pk = tuple(sorted((str(c1.get("id")), str(c2.get("id")))))
                    if pk not in seen_pair_keys:
                        seen_pair_keys.add(pk)
                        duplicate_pairs.append({
                            "primary": {"id": c1.get("id"), "name": c1.get("name"), "alias_or_cbu": c1.get("alias_or_cbu") or "", "kind": c1.get("kind") or "friend"},
                            "secondary": {"id": c2.get("id"), "name": c2.get("name"), "alias_or_cbu": c2.get("alias_or_cbu") or "", "kind": c2.get("kind") or "friend"},
                            "reason": reason,
                        })

        # Movimientos sin categoría
        txs = ((state.get("treasury") or {}).get("transactions") or [])
        uncategorized_txs: list[dict[str, Any]] = []
        for tx in txs:
            if not isinstance(tx, dict) or tx.get("deleted_at"):
                continue
            cat = str(tx.get("category") or "").strip().lower()
            if not cat or cat in {"sin categoria", "sin categoría", "uncategorized", "none", "null"}:
                uncategorized_txs.append({
                    "id": tx.get("id"),
                    "date": str(tx.get("date") or "")[:10],
                    "concept": str(tx.get("concept") or "")[:80],
                    "amount_cents": int(tx.get("amount_cents") or 0),
                    "kind": str(tx.get("kind") or "expense"),
                })

        # Archivos adjuntos huérfanos en attachments/ y vault_docs/
        referenced: set[str] = set()
        stock_items = (((state.get("treasury") or {}).get("stock_inventory") or {}).get("items") or [])
        for it in stock_items:
            if isinstance(it, dict):
                for att in (it.get("attachments") or []):
                    if isinstance(att, dict) and att.get("rel_path"):
                        referenced.add(str(att["rel_path"]).replace("\\", "/").lstrip("/"))
        for vdoc in (state.get("vault_documents") or []):
            if isinstance(vdoc, dict) and vdoc.get("attachment_rel"):
                referenced.add(str(vdoc["attachment_rel"]).replace("\\", "/").lstrip("/"))

        orphan_files: list[dict[str, Any]] = []
        for sub_name in ("attachments", "data/attachments", "vault_docs"):
            att_dir = self._storage.paths.base_dir / sub_name
            if att_dir.is_dir():
                for fp in sorted(att_dir.rglob("*")):
                    if fp.is_file():
                        rel = fp.relative_to(self._storage.paths.base_dir).as_posix()
                        if rel not in referenced:
                            orphan_files.append({
                                "rel_path": rel,
                                "name": fp.name,
                                "size_bytes": fp.stat().st_size,
                            })

        return {
            "duplicate_contacts": duplicate_pairs,
            "uncategorized_txs": uncategorized_txs[:50],
            "uncategorized_count": len(uncategorized_txs),
            "orphan_attachments": orphan_files,
            "total_issues": len(duplicate_pairs) + len(uncategorized_txs) + len(orphan_files),
        }

    def _merge_duplicate_contacts(self, state: dict[str, Any], primary_id: str, secondary_id: str) -> dict[str, Any]:
        """Fusiona secondary_id dentro de primary_id reasignando movimientos, deudas, préstamos y partidas."""
        if primary_id == secondary_id:
            raise SecurityViolationError("INVALID_MERGE", "No se puede fusionar un contacto consigo mismo.")
        ensure_unified_state_defaults(state)
        contacts = state.setdefault("contacts", [])
        prim = next((c for c in contacts if isinstance(c, dict) and c.get("id") == primary_id), None)
        sec = next((c for c in contacts if isinstance(c, dict) and c.get("id") == secondary_id), None)
        if not prim or not sec:
            raise SecurityViolationError("NOT_FOUND", "Contacto no encontrado para fusionar.")

        for fld in ("alias_or_cbu", "bank", "phone", "nickname", "category", "address", "birthday"):
            if not str(prim.get(fld) or "").strip() and str(sec.get(fld) or "").strip():
                prim[fld] = sec[fld]
        if str(sec.get("notes") or "").strip():
            existing_notes = str(prim.get("notes") or "").strip()
            if str(sec["notes"]).strip() not in existing_notes:
                prim["notes"] = f"{existing_notes} · {sec['notes']}".strip(" ·")[:500]
        prim["updated_at"] = now_local_iso()

        reassigned = {"transactions": 0, "shared_debts": 0, "stock_loans": 0, "boardgame_loans": 0, "matches": 0}
        tr = state.get("treasury") or {}
        for tx in (tr.get("transactions") or []):
            if isinstance(tx, dict) and tx.get("contact_id") == secondary_id:
                tx["contact_id"] = primary_id
                reassigned["transactions"] += 1
        for sd in (tr.get("shared_debts") or []):
            if isinstance(sd, dict) and sd.get("contact_id") == secondary_id:
                sd["contact_id"] = primary_id
                if sd.get("person") == sec.get("name"):
                    sd["person"] = prim.get("name")
                if sd.get("person_name") == sec.get("name"):
                    sd["person_name"] = prim.get("name")
                reassigned["shared_debts"] += 1
        for it in ((tr.get("stock_inventory") or {}).get("items") or []):
            if isinstance(it, dict) and (it.get("lent_to_contact_id") == secondary_id or (sec.get("name") and it.get("lent_to") == sec.get("name"))):
                it["lent_to_contact_id"] = primary_id
                it["lent_to"] = prim.get("name")
                reassigned["stock_loans"] += 1
        bg = state.get("board_games") or {}
        for g in (bg.get("items") or []):
            if isinstance(g, dict) and (g.get("lent_to_contact_id") == secondary_id or (sec.get("name") and g.get("lent_to") == sec.get("name"))):
                g["lent_to_contact_id"] = primary_id
                g["lent_to"] = prim.get("name")
                reassigned["boardgame_loans"] += 1
        for m in (bg.get("matches") or []):
            if isinstance(m, dict):
                changed_m = False
                for p in (m.get("players") or []):
                    if isinstance(p, dict) and p.get("contact_id") == secondary_id:
                        p["contact_id"] = primary_id
                        p["name"] = prim.get("name")
                        changed_m = True
                if m.get("winner_contact_id") == secondary_id:
                    m["winner_contact_id"] = primary_id
                    changed_m = True
                if changed_m:
                    reassigned["matches"] += 1

        # Quitar contacto secundario de state["contacts"], treasury["contacts"] y legacy frequent_contacts
        state["contacts"] = [c for c in contacts if not (isinstance(c, dict) and c.get("id") == secondary_id)]
        if isinstance(tr.get("contacts"), list):
            tr["contacts"] = [c for c in tr["contacts"] if not (isinstance(c, dict) and c.get("id") == secondary_id)]
        if isinstance(tr.get("frequent_contacts"), list):
            tr["frequent_contacts"] = [c for c in tr["frequent_contacts"] if not (isinstance(c, dict) and c.get("id") == secondary_id)]
        return {"merged_into": prim, "removed_id": secondary_id, "reassigned": reassigned}

    def _cleanup_orphan_attachments(self, state: dict[str, Any], *, rel_paths: list[str] | None = None) -> dict[str, Any]:
        """Elimina de forma segura archivos huérfanos dentro de attachments/."""
        audit = self._scan_data_audit(state)
        allowed_orphans = {item["rel_path"] for item in audit["orphan_attachments"]}
        targets = allowed_orphans if rel_paths is None else (allowed_orphans & {str(r).replace("\\", "/").lstrip("/") for r in rel_paths})
        removed: list[str] = []
        freed_bytes = 0
        for rel in sorted(targets):
            if not (rel.startswith("attachments/") or rel.startswith("data/attachments/") or rel.startswith("vault_docs/")):
                continue
            cand = ensure_path_within(self._storage.paths.base_dir / rel, self._storage.paths.base_dir)
            if cand.is_file():
                sz = cand.stat().st_size
                cand.unlink()
                removed.append(rel)
                freed_bytes += sz
        return {"removed_count": len(removed), "removed_files": removed, "freed_bytes": freed_bytes}

    @Slot(str, str, result=str)
    def export_cv_pdf(self, html_content: str, default_filename: str = "CV_Apex.pdf") -> str:
        """Slot nativo para exportar HTML limpio del CV a PDF vectorial A4 vía QWebEnginePage.printToPdf."""
        try:
            clean_fn = re.sub(r'[<>:"/\\|?*]+', "_", str(default_filename or "CV_Apex.pdf").strip())[:120]
            if not clean_fn.lower().endswith(".pdf"):
                clean_fn += ".pdf"
            docs = QStandardPaths.writableLocation(QStandardPaths.StandardLocation.DocumentsLocation) or str(Path.home())
            chosen, _ = QFileDialog.getSaveFileName(
                self._window if isinstance(self._window, QWidget) else None,
                "Exportar Currículum a PDF (A4)",
                str(Path(docs) / clean_fn),
                "PDF (*.pdf)",
            )
            if not chosen:
                return self._ok({"canceled": True})
            res = export_cv_pdf_file(html_content, chosen)
            return self._ok({"canceled": False, **res})
        except SecurityViolationError as exc:
            return self._err(exc.code, exc.safe_message)
        except Exception as exc:
            if self._logger:
                self._logger.error("Error en export_cv_pdf: %s", type(exc).__name__)
            return self._err("PDF_EXPORT_FAILED", "No se pudo exportar el CV a PDF.")

    @Slot(str, str, result=str)
    def export_cv_docx(self, cv_payload_json: str, default_filename: str = "CV_Apex.docx") -> str:
        """Slot nativo para exportar un CV a formato Word editable (.docx) 100% offline."""
        try:
            payload = parse_safe_json(cv_payload_json or "{}")
            if not isinstance(payload, dict):
                raise SecurityViolationError("INVALID_PAYLOAD", "Payload CV inválido.")
            clean_fn = re.sub(r'[<>:"/\\|?*]+', "_", str(default_filename or "CV_Apex.docx").strip())[:120]
            if not clean_fn.lower().endswith(".docx"):
                clean_fn += ".docx"
            docs = QStandardPaths.writableLocation(QStandardPaths.StandardLocation.DocumentsLocation) or str(Path.home())
            chosen, _ = QFileDialog.getSaveFileName(
                self._window if isinstance(self._window, QWidget) else None,
                "Exportar Currículum a Word (.docx)",
                str(Path(docs) / clean_fn),
                "Documento Word (*.docx)",
            )
            if not chosen:
                return self._ok({"canceled": True})
            res = export_cv_docx_file(payload, chosen)
            return self._ok({"canceled": False, **res})
        except SecurityViolationError as exc:
            return self._err(exc.code, exc.safe_message)
        except Exception as exc:
            if self._logger:
                self._logger.error("Error en export_cv_docx: %s", type(exc).__name__)
            return self._err("DOCX_EXPORT_FAILED", "No se pudo exportar el CV a DOCX.")

    def _resolve_current_usd_rate(self) -> float:
        try:
            st = self._storage.load_command_state()
            tr = st.get("treasury") if isinstance(st, dict) else None
            if isinstance(tr, dict):
                val = float(tr.get("usd_rate") or 0)
                if val > 0:
                    return val
        except Exception:
            pass
        try:
            cache_path = self._storage.paths.base_dir / "dollar_cache.json"
            if cache_path.is_file():
                raw = json.loads(cache_path.read_text(encoding="utf-8"))
                quotes = raw.get("quotes") if isinstance(raw, dict) else None
                if isinstance(quotes, dict):
                    for key in ("mep", "blue", "oficial"):
                        val = quotes.get(key)
                        if isinstance(val, dict):
                            v = float(val.get("venta") or val.get("compra") or 0)
                        else:
                            v = float(val or 0)
                        if v > 0:
                            return v
                items = quotes if isinstance(quotes, list) else (raw.get("items") if isinstance(raw, dict) else (raw if isinstance(raw, list) else []))
                if isinstance(items, list):
                    for it in items:
                        if isinstance(it, dict) and str(it.get("casa", "")).lower() in {"oficial", "mep", "blue"}:
                            v = float(it.get("venta") or it.get("compra") or 0)
                            if v > 0:
                                return v
        except Exception:
            pass
        return 1000.0

    def _resolve_macro_rates(self) -> dict[str, Any]:
        """Devuelve cotización de dólar e IPC en solo lectura (sin tocar finanzas personales)."""
        usd = self._resolve_current_usd_rate()
        inf_m = 0.0
        inf_y = 0.0
        source = "cached"
        try:
            inf_cache = self._storage.paths.base_dir / "inflation_cache.json"
            if inf_cache.is_file():
                raw = json.loads(inf_cache.read_text(encoding="utf-8"))
                rows = raw.get("items") if isinstance(raw, dict) else (raw if isinstance(raw, list) else [])
                if isinstance(rows, list) and rows:
                    last = rows[-1]
                    if isinstance(last, dict):
                        inf_m = float(last.get("valor") or last.get("monthly") or 0.0)
                    recent = [float(r.get("valor") or 0.0) for r in rows[-12:] if isinstance(r, dict)]
                    if recent:
                        acc = 1.0
                        for pct in recent:
                            acc *= 1.0 + (pct / 100.0)
                        inf_y = round((acc - 1.0) * 100.0, 2)
        except Exception:
            source = "fallback"
        return {
            "usd_rate": round(float(usd), 2),
            "inflation_monthly_pct": round(float(inf_m), 2),
            "inflation_annual_pct": round(float(inf_y), 2),
            "source": source,
        }
