"""Motor compartido de calendario y días hábiles AR (paridad estricta con ui/js/modules/finances/calendar-math.js).

Lee la tabla única de feriados nacionales desde ``ui/data/ar_holidays.json``.
"""

from __future__ import annotations

import calendar
import datetime as dt
import json
import re
from functools import lru_cache
from pathlib import Path
from typing import Any, Iterable

from core.paths import UI_DIR

_ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_YM_RE = re.compile(r"^\d{4}-\d{2}$")
_LEGACY_BIZ_DAY_RE = re.compile(r"^business_day_(\d{1,2})$")

HOLIDAYS_JSON_PATH: Path = UI_DIR / "data" / "ar_holidays.json"


@lru_cache(maxsize=1)
def load_ar_holidays() -> frozenset[str]:
    """Carga la tabla única compartida de feriados nacionales AR desde JSON."""
    try:
        raw = json.loads(HOLIDAYS_JSON_PATH.read_text(encoding="utf-8"))
        items = raw.get("holidays") if isinstance(raw, dict) else raw
        if isinstance(items, list):
            return frozenset(str(x).strip() for x in items if isinstance(x, str) and _ISO_DATE_RE.match(x.strip()))
    except Exception:
        pass
    return frozenset()


def is_business_day_ar(year: int, month: int, day: int, custom_holidays: Iterable[str] | None = None) -> bool:
    """Devuelve True si YYYY-MM-DD es día hábil en Argentina (lunes a viernes no feriado)."""
    wd = dt.date(year, month, day).weekday()  # 0=Lun .. 6=Dom
    if wd >= 5:
        return False
    iso = f"{year:04d}-{month:02d}-{day:02d}"
    if iso in load_ar_holidays():
        return False
    if custom_holidays is not None and iso in custom_holidays:
        return False
    return True


def list_business_days_in_month(year: int, month: int, custom_holidays: Iterable[str] | None = None) -> list[int]:
    """Lista los días del mes (1..last_day) que son hábiles en AR."""
    last_day = calendar.monthrange(year, month)[1]
    extra = frozenset(custom_holidays) if custom_holidays is not None else None
    return [d for d in range(1, last_day + 1) if is_business_day_ar(year, month, d, extra)]


def _normalize_due_rule(item: dict[str, Any]) -> tuple[str, int]:
    """Normaliza reglas nuevas y heredadas (business_day_1..5, last_day, etc.)."""
    raw_rule = str(
        item.get("due_rule")
        or item.get("due_schedule_type")
        or item.get("schedule_type")
        or "fixed_day"
    ).strip().lower()

    m_legacy = _LEGACY_BIZ_DAY_RE.match(raw_rule)
    if m_legacy:
        return "nth_business_day", max(1, min(22, int(m_legacy.group(1))))

    if raw_rule in {"day_of_month", "fixed_day"}:
        return "fixed_day", 1
    if raw_rule == "nth_business_day":
        raw_ord = item.get("due_business_ordinal", item.get("business_day_ordinal", 1))
        try:
            ord_val = int(raw_ord if raw_ord is not None else 1)
        except (TypeError, ValueError):
            ord_val = 1
        return "nth_business_day", max(1, min(22, ord_val))
    if raw_rule == "business_days_before_eom":
        raw_ord = item.get("due_business_ordinal", item.get("business_day_ordinal", 1))
        try:
            ord_val = int(raw_ord if raw_ord is not None else 1)
        except (TypeError, ValueError):
            ord_val = 1
        return "business_days_before_eom", max(1, min(15, ord_val))
    if raw_rule == "nth_weekday":
        return "nth_weekday", 1
    if raw_rule == "last_business_day":
        return "last_business_day", 1
    if raw_rule == "last_day":
        return "last_day", 1
    if raw_rule == "exact_date":
        return "exact_date", 1
    return "fixed_day", 1


def _normalize_weekend_adjust(raw_adj: Any) -> str:
    val = str(raw_adj or "none").strip().lower()
    if val in {"prev_business", "prev_business_day"}:
        return "prev_business_day"
    if val in {"next_business", "next_business_day"}:
        return "next_business_day"
    return "none"


def resolve_obligation_due_date_for_ym(
    item: dict[str, Any],
    ym: str,
    custom_holidays: Iterable[str] | None = None,
) -> str:
    """Resuelve la fecha exacta YYYY-MM-DD de vencimiento para ``ym`` (paridad 100% con JS)."""
    if not _YM_RE.match(str(ym or "")):
        today = dt.date.today()
        year, month = today.year, today.month
        ym_key = f"{year:04d}-{month:02d}"
    else:
        ym_key = str(ym).strip()
        year, month = int(ym_key[:4]), int(ym_key[5:7])
        if not (1 <= month <= 12):
            today = dt.date.today()
            year, month = today.year, today.month
            ym_key = f"{year:04d}-{month:02d}"

    # Override puntual de fecha solo para este mes (sin romper meses futuros)
    if isinstance(item, dict):
        overrides = item.get("month_overrides")
        if isinstance(overrides, dict):
            ov = str(overrides.get(ym_key) or "").strip()
            if _ISO_DATE_RE.match(ov):
                return ov

    last_day = calendar.monthrange(year, month)[1]
    extra = frozenset(custom_holidays) if custom_holidays is not None else None
    rule, ordinal = _normalize_due_rule(item if isinstance(item, dict) else {})
    wk_adj = _normalize_weekend_adjust((item or {}).get("weekend_adjust"))

    if rule == "exact_date":
        exact = str((item or {}).get("due_date") or "").strip()
        if _ISO_DATE_RE.match(exact):
            return exact

    if rule == "nth_business_day":
        biz_days = list_business_days_in_month(year, month, extra)
        day = biz_days[min(ordinal - 1, max(0, len(biz_days) - 1))] if biz_days else 1
        return f"{year:04d}-{month:02d}-{day:02d}"

    if rule == "business_days_before_eom":
        biz_days = list_business_days_in_month(year, month, extra)
        if not biz_days:
            day = 1
        else:
            idx = max(0, len(biz_days) - 1 - ordinal)
            day = biz_days[idx]
        return f"{year:04d}-{month:02d}-{day:02d}"

    if rule == "nth_weekday":
        try:
            target_wd = max(0, min(6, int((item or {}).get("weekday", 0) or 0)))
        except (TypeError, ValueError):
            target_wd = 0
        try:
            w_ord = int((item or {}).get("week_ordinal", 1) or 1)
        except (TypeError, ValueError):
            w_ord = 1
        if w_ord not in {1, 2, 3, 4, -1}:
            w_ord = 1
        matches = [d for d in range(1, last_day + 1) if dt.date(year, month, d).weekday() == target_wd]
        day = matches[-1] if (w_ord == -1 and matches) else (matches[min(w_ord - 1, len(matches) - 1)] if matches else 1)
        return f"{year:04d}-{month:02d}-{day:02d}"

    if rule == "last_business_day":
        biz_days = list_business_days_in_month(year, month, extra)
        day = biz_days[-1] if biz_days else last_day
        return f"{year:04d}-{month:02d}-{day:02d}"

    if rule == "last_day":
        day = last_day
    else:
        raw_day = (item or {}).get("due_day", (item or {}).get("day_of_month", (item or {}).get("day", 10)))
        try:
            day = max(1, min(last_day, int(raw_day if raw_day is not None else 10)))
        except (TypeError, ValueError):
            day = min(last_day, 10)

    if wk_adj != "none" and not is_business_day_ar(year, month, day, extra):
        cur = day
        if wk_adj == "prev_business_day":
            while cur > 1 and not is_business_day_ar(year, month, cur, extra):
                cur -= 1
            if not is_business_day_ar(year, month, cur, extra):
                cur = day
                while cur < last_day and not is_business_day_ar(year, month, cur, extra):
                    cur += 1
        else:
            while cur < last_day and not is_business_day_ar(year, month, cur, extra):
                cur += 1
            if not is_business_day_ar(year, month, cur, extra):
                cur = day
                while cur > 1 and not is_business_day_ar(year, month, cur, extra):
                    cur -= 1
        day = cur

    return f"{year:04d}-{month:02d}-{day:02d}"
