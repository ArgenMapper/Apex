/**
 * AEGIS — Submódulo de Finanzas: Cálculos de fechas, recurrencias y calendario.
 */

import { isEn, safeInt, trText } from './icons.js';

export const RECURRING_WEEKDAY_NAMES = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
export const RECURRING_WEEKDAY_NAMES_EN = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const RECURRING_ORDINAL_OPTIONS = [
  { val: 1, label: 'Primer (1.º)', labelEn: '1st' },
  { val: 2, label: 'Segundo (2.º)', labelEn: '2nd' },
  { val: 3, label: 'Tercer (3.º)', labelEn: '3rd' },
  { val: 4, label: 'Cuarto (4.º)', labelEn: '4th' },
  { val: -1, label: 'Último', labelEn: 'Last' },
];
export const BUSINESS_DAY_ORDINAL_OPTIONS = Array.from({ length: 22 }, (_, i) => ({
  val: i + 1,
  label: `${i + 1}.º día hábil`,
  labelEn: `${i + 1}${i === 0 ? 'st' : i === 1 ? 'nd' : i === 2 ? 'rd' : 'th'} business day`,
}));

export const BUSINESS_DAYS_BEFORE_EOM_OPTIONS = Array.from({ length: 15 }, (_, i) => ({
  val: i + 1,
  label: `${i + 1} ${i === 0 ? 'día hábil' : 'días hábiles'} antes de fin de mes`,
  labelEn: `${i + 1} business ${i === 0 ? 'day' : 'days'} before month end`,
}));

// Tabla compartida de feriados nacionales AR cargada desde el JSON único ui/data/ar_holidays.json
export const ARGENTINA_HOLIDAYS_2026_2027 = new Set();

export function hydrateArHolidaysList(list) {
  if (!Array.isArray(list)) return;
  for (const item of list) {
    const s = String(item || '').trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) ARGENTINA_HOLIDAYS_2026_2027.add(s);
  }
}

// Carga desde el archivo JSON único compartido:
// - En navegador/QtWebEngine: hidrata desde window.__aegisArHolidays (inyectado desde ui/data/ar_holidays.json) y fetch de respaldo.
// - En Node.js (tests de paridad): carga sincrónicamente desde ui/data/ar_holidays.json.
if (typeof process !== 'undefined' && process.versions?.node) {
  try {
    const { readFileSync } = await import('node:fs');
    const jsonUrl = new URL('../../../data/ar_holidays.json', import.meta.url);
    const parsed = JSON.parse(readFileSync(jsonUrl, 'utf8'));
    if (parsed && Array.isArray(parsed.holidays)) hydrateArHolidaysList(parsed.holidays);
  } catch (_) {}
} else if (typeof window !== 'undefined') {
  if (Array.isArray(window.__aegisArHolidays)) {
    hydrateArHolidaysList(window.__aegisArHolidays);
  }
  if (
    ARGENTINA_HOLIDAYS_2026_2027.size === 0 &&
    typeof fetch === 'function' &&
    window.location?.protocol !== 'file:'
  ) {
    try {
      fetch('./data/ar_holidays.json')
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data && Array.isArray(data.holidays)) hydrateArHolidaysList(data.holidays);
        })
        .catch(() => {});
    } catch (_) {}
  }
}

export function listBusinessDaysInMonthAr(year, month, customHolidays = null) {
  const lastDay = new Date(year, month, 0).getDate();
  const out = [];
  for (let d = 1; d <= lastDay; d += 1) {
    if (isBusinessDayAr(year, month, d, customHolidays)) out.push(d);
  }
  return out;
}

export function isBusinessDayAr(year, month, day, customHolidays = null) {
  const wdMon0 = (new Date(year, month - 1, day).getDay() + 6) % 7;
  if (wdMon0 >= 5) return false;
  const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  if (ARGENTINA_HOLIDAYS_2026_2027.has(iso)) return false;
  if (customHolidays && (customHolidays instanceof Set ? customHolidays.has(iso) : Array.isArray(customHolidays) && customHolidays.includes(iso))) {
    return false;
  }
  return true;
}

export function todayIsoDate() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function addDaysIso(isoDate, daysToAdd) {
  const parts = String(isoDate || todayIsoDate()).split('-').map((n) => Number(n));
  const dt = new Date(parts[0] || 2026, (parts[1] || 1) - 1, (parts[2] || 1) + safeInt(daysToAdd, 0));
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

export function addMonthsToYm(ym, monthsToAdd) {
  const parts = String(ym || todayIsoDate().slice(0, 7)).split('-').map((n) => Number(n));
  const dt = new Date(parts[0] || 2026, (parts[1] || 1) - 1 + safeInt(monthsToAdd, 0), 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
}

export function buildMonthOffsetYm(ym, delta) {
  return addMonthsToYm(ym, delta);
}

export function monthLabelEs(ym) {
  const parts = String(ym || '').split('-');
  const y = Number(parts[0]) || new Date().getFullYear();
  const m = Number(parts[1]) || 1;
  const names = isEn()
    ? [
        'January',
        'February',
        'March',
        'April',
        'May',
        'June',
        'July',
        'August',
        'September',
        'October',
        'November',
        'December',
      ]
    : [
        'Enero',
        'Febrero',
        'Marzo',
        'Abril',
        'Mayo',
        'Junio',
        'Julio',
        'Agosto',
        'Septiembre',
        'Octubre',
        'Noviembre',
        'Diciembre',
      ];
  return `${names[(m - 1 + 12) % 12]} ${y}`;
}

export function diffMonthsYm(startYm, targetYm) {
  const [sy, sm] = String(startYm || '').split('-').map((n) => Number(n));
  const [ty, tm] = String(targetYm || '').split('-').map((n) => Number(n));
  if (!sy || !sm || !ty || !tm) return -999;
  return (ty - sy) * 12 + (tm - sm);
}

export function clampDayForYm(ym, rawDay) {
  const [y, m] = String(ym || '').split('-').map((n) => Number(n));
  const daysInMonth = new Date(y, m, 0).getDate();
  return Math.max(1, Math.min(daysInMonth, safeInt(rawDay, 10)));
}

export function isoDateForYmDay(ym, day) {
  return `${ym}-${String(day).padStart(2, '0')}`;
}

export function listRecurringDatesForYm(item, ym) {
  const parts = String(ym || '').split('-');
  const year = Number(parts[0]) || new Date().getFullYear();
  const month = Number(parts[1]) || (new Date().getMonth() + 1);
  const lastDay = new Date(year, month, 0).getDate();
  const sched = item?.schedule_type || 'day_of_month';

  if (sched === 'daily') {
    const startStr = /^\d{4}-\d{2}-\d{2}$/.test(item?.start_date || '') ? item.start_date : '';
    const dates = [];
    for (let d = 1; d <= lastDay; d += 1) {
      const iso = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      if (!startStr || iso >= startStr) dates.push(iso);
    }
    return dates;
  }

  if (sched === 'weekly' || sched === 'biweekly') {
    const step = sched === 'biweekly' ? 14 : 7;
    const monthStartDt = new Date(year, month - 1, 1);
    const monthEndDt = new Date(year, month - 1, lastDay);
    let curDt;
    if (sched === 'weekly' && item?.weekday !== undefined && item?.weekday !== null && !/^\d{4}-\d{2}-\d{2}$/.test(item?.start_date || '')) {
      const targetWd = Math.max(0, Math.min(6, safeInt(item.weekday, 0)));
      const firstMon0 = (monthStartDt.getDay() + 6) % 7;
      const offset = (targetWd - firstMon0 + 7) % 7;
      curDt = new Date(year, month - 1, 1 + offset);
    } else {
      const anchorStr = /^\d{4}-\d{2}-\d{2}$/.test(item?.start_date || '') ? item.start_date : `${ym}-01`;
      const [ay, am, ad] = anchorStr.split('-').map(Number);
      curDt = new Date(ay || year, (am || month) - 1, ad || 1);
      if (item?.weekday !== undefined && item?.weekday !== null && !/^\d{4}-\d{2}-\d{2}$/.test(item?.start_date || '')) {
        const targetWd = Math.max(0, Math.min(6, safeInt(item.weekday, 0)));
        const curMon0 = (curDt.getDay() + 6) % 7;
        const diff = (targetWd - curMon0 + 7) % 7;
        if (diff > 0) curDt.setDate(curDt.getDate() + diff);
      }
    }
    let guard = 0;
    while (curDt < monthStartDt && guard < 2000) {
      curDt.setDate(curDt.getDate() + step);
      guard += 1;
    }
    const dates = [];
    while (curDt <= monthEndDt && guard < 2500) {
      if (curDt >= monthStartDt) {
        dates.push(`${curDt.getFullYear()}-${String(curDt.getMonth() + 1).padStart(2, '0')}-${String(curDt.getDate()).padStart(2, '0')}`);
      }
      curDt.setDate(curDt.getDate() + step);
      guard += 1;
    }
    return dates;
  }

  if (sched === 'bimonthly' || sched === 'quarterly' || sched === 'yearly') {
    const stepMonths = sched === 'bimonthly' ? 2 : sched === 'quarterly' ? 3 : 12;
    if (/^\d{4}-\d{2}-\d{2}$/.test(item?.start_date || '')) {
      const sy = Number(item.start_date.slice(0, 4));
      const sm = Number(item.start_date.slice(5, 7));
      const diff = (year * 12 + month) - (sy * 12 + sm);
      if (diff < 0 || diff % stepMonths !== 0) {
        return [];
      }
    }
    return [resolveRecurringDateForYm(item, ym)];
  }

  return [resolveRecurringDateForYm(item, ym)];
}

export function computeMonthlyEquivalentCents(item) {
  const amt = safeInt(item?.amount_cents, 0);
  const sched = item?.schedule_type || 'day_of_month';
  if (sched === 'daily') return Math.round(amt * 30);
  if (sched === 'weekly') return Math.round(amt * 4.3333);
  if (sched === 'biweekly') return Math.round(amt * 2.1667);
  if (sched === 'bimonthly') return Math.round(amt / 2);
  if (sched === 'quarterly') return Math.round(amt / 3);
  if (sched === 'yearly') return Math.round(amt / 12);
  return amt;
}

export function isObligationActiveForYm(obl, ym) {
  if (!obl || obl.deleted_at) return false;
  const targetYm = String(ym || '').trim();
  if (obl.is_overdue_once) {
    // Boleta adeudada (compromiso de pago único de mes anterior):
    // Si ya fue pagada en paid_ym, NO vuelve a generarse en meses posteriores.
    if (obl.status === 'paid') {
      const paidYm = String(obl.paid_ym || '').trim();
      if (/^\d{4}-\d{2}$/.test(paidYm) && /^\d{4}-\d{2}$/.test(targetYm)) {
        return targetYm === paidYm;
      }
      return false;
    }
    const overdueYm = String(obl.overdue_period_ym || '').trim();
    if (/^\d{4}-\d{2}$/.test(overdueYm) && /^\d{4}-\d{2}$/.test(targetYm)) {
      return targetYm >= overdueYm;
    }
    return true;
  }
  const termAfter = String(obl.terminated_after_ym || '').trim();
  if (/^\d{4}-\d{2}$/.test(termAfter) && /^\d{4}-\d{2}$/.test(targetYm)) {
    return targetYm <= termAfter;
  }
  return true;
}

export function isObligationIncludedInFixed(obl, ym) {
  // Las boletas Adeudadas (pago único) jamás inflan el denominador de Colchón/Cobertura de Fijos
  if (obl?.is_overdue_once) return false;
  return isObligationActiveForYm(obl, ym) && obl.include_in_fixed !== false;
}

function normalizeObligationDueRule(item) {
  const rawRule = String(item?.due_rule || item?.due_schedule_type || item?.schedule_type || 'fixed_day')
    .trim()
    .toLowerCase();
  const legacyMatch = rawRule.match(/^business_day_(\d{1,2})$/);
  if (legacyMatch) {
    return { rule: 'nth_business_day', ordinal: Math.max(1, Math.min(22, Number(legacyMatch[1]) || 1)) };
  }
  if (rawRule === 'day_of_month' || rawRule === 'fixed_day') {
    return { rule: 'fixed_day', ordinal: 1 };
  }
  if (rawRule === 'nth_business_day') {
    const rawOrd = item?.due_business_ordinal ?? item?.business_day_ordinal ?? 1;
    return { rule: 'nth_business_day', ordinal: Math.max(1, Math.min(22, safeInt(rawOrd, 1))) };
  }
  if (rawRule === 'business_days_before_eom') {
    const rawOrd = item?.due_business_ordinal ?? item?.business_day_ordinal ?? 1;
    return { rule: 'business_days_before_eom', ordinal: Math.max(1, Math.min(15, safeInt(rawOrd, 1))) };
  }
  if (rawRule === 'nth_weekday') return { rule: 'nth_weekday', ordinal: 1 };
  if (rawRule === 'last_business_day') return { rule: 'last_business_day', ordinal: 1 };
  if (rawRule === 'last_day') return { rule: 'last_day', ordinal: 1 };
  if (rawRule === 'exact_date') return { rule: 'exact_date', ordinal: 1 };
  return { rule: 'fixed_day', ordinal: 1 };
}

function normalizeWeekendAdjust(rawAdj) {
  const val = String(rawAdj || 'none').trim().toLowerCase();
  if (val === 'prev_business' || val === 'prev_business_day') return 'prev_business_day';
  if (val === 'next_business' || val === 'next_business_day') return 'next_business_day';
  return 'none';
}

/**
 * Resuelve la fecha exacta YYYY-MM-DD de vencimiento para `ym` con paridad 100% con core/calendar_math.py.
 */
export function resolveObligationDueDateForYm(item, ym, customHolidays = null) {
  const ymStr = String(ym || '').trim();
  const now = new Date();
  const year = /^\d{4}-\d{2}$/.test(ymStr) ? Number(ymStr.slice(0, 4)) : now.getFullYear();
  const month = /^\d{4}-\d{2}$/.test(ymStr) ? Number(ymStr.slice(5, 7)) : now.getMonth() + 1;
  const ymKey = `${year}-${String(month).padStart(2, '0')}`;
  const overrideDate = item?.month_overrides && typeof item.month_overrides === 'object' ? String(item.month_overrides[ymKey] || '').trim() : '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(overrideDate)) {
    return overrideDate;
  }
  const lastDay = new Date(year, month, 0).getDate();
  const { rule, ordinal } = normalizeObligationDueRule(item || {});
  const wkAdj = normalizeWeekendAdjust(item?.weekend_adjust);

  if (rule === 'exact_date') {
    const exact = String(item?.due_date || '').trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(exact)) return exact;
  }

  if (rule === 'nth_business_day') {
    const bizDays = listBusinessDaysInMonthAr(year, month, customHolidays);
    const day = bizDays.length ? bizDays[Math.min(ordinal - 1, bizDays.length - 1)] : 1;
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  if (rule === 'business_days_before_eom') {
    const bizDays = listBusinessDaysInMonthAr(year, month, customHolidays);
    const day = bizDays.length ? bizDays[Math.max(0, bizDays.length - 1 - ordinal)] : 1;
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  if (rule === 'nth_weekday') {
    const targetWd = Math.max(0, Math.min(6, safeInt(item?.weekday, 0)));
    const ordRaw = safeInt(item?.week_ordinal, 1);
    const wOrd = [1, 2, 3, 4, -1].includes(ordRaw) ? ordRaw : 1;
    const matches = [];
    for (let day = 1; day <= lastDay; day += 1) {
      if (((new Date(year, month - 1, day).getDay() + 6) % 7) === targetWd) matches.push(day);
    }
    const picked = wOrd === -1 ? matches[matches.length - 1] : matches[Math.min(wOrd - 1, matches.length - 1)];
    return `${year}-${String(month).padStart(2, '0')}-${String(picked || 1).padStart(2, '0')}`;
  }

  if (rule === 'last_business_day') {
    const bizDays = listBusinessDaysInMonthAr(year, month, customHolidays);
    const day = bizDays.length ? bizDays[bizDays.length - 1] : lastDay;
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  let d =
    rule === 'last_day'
      ? lastDay
      : Math.max(1, Math.min(lastDay, safeInt(item?.due_day ?? item?.day_of_month ?? item?.day, 10)));

  if (wkAdj !== 'none' && !isBusinessDayAr(year, month, d, customHolidays)) {
    let cur = d;
    if (wkAdj === 'prev_business_day') {
      while (cur > 1 && !isBusinessDayAr(year, month, cur, customHolidays)) cur -= 1;
      if (!isBusinessDayAr(year, month, cur, customHolidays)) {
        cur = d;
        while (cur < lastDay && !isBusinessDayAr(year, month, cur, customHolidays)) cur += 1;
      }
    } else {
      while (cur < lastDay && !isBusinessDayAr(year, month, cur, customHolidays)) cur += 1;
      if (!isBusinessDayAr(year, month, cur, customHolidays)) {
        cur = d;
        while (cur > 1 && !isBusinessDayAr(year, month, cur, customHolidays)) cur -= 1;
      }
    }
    d = cur;
  }

  return `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function resolveRecurringDateForYm(item, ym, customHolidays = null) {
  const parts = String(ym || '').split('-');
  const year = Number(parts[0]) || new Date().getFullYear();
  const month = Number(parts[1]) || (new Date().getMonth() + 1);
  const ymKey = `${year}-${String(month).padStart(2, '0')}`;
  const override = item?.month_overrides && typeof item.month_overrides === 'object' ? String(item.month_overrides[ymKey] || '').trim() : '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(override)) {
    return override;
  }
  const lastDay = new Date(year, month, 0).getDate();

  const rawSched = item?.schedule_type || item?.due_rule || item?.due_schedule_type;
  if (rawSched === 'business_days_before_eom' || rawSched === 'exact_date' || /^business_day_\d{1,2}$/.test(String(rawSched || ''))) {
    return resolveObligationDueDateForYm(item, ym, customHolidays);
  }
  const sched = ['daily', 'weekly', 'biweekly', 'day_of_month', 'fixed_day', 'bimonthly', 'quarterly', 'yearly', 'nth_weekday', 'nth_business_day', 'last_day', 'last_business_day'].includes(rawSched)
    ? (rawSched === 'fixed_day' ? 'day_of_month' : rawSched)
    : 'day_of_month';
  if (sched === 'daily' || sched === 'weekly' || sched === 'biweekly') {
    const dates = listRecurringDatesForYm({ ...item, schedule_type: sched }, ym);
    return dates[0] || `${year}-${String(month).padStart(2, '0')}-01`;
  }
  const wkAdj = normalizeWeekendAdjust(item?.weekend_adjust);

  const getWeekdayMon0 = (d) => (new Date(year, month - 1, d).getDay() + 6) % 7;

  if (sched === 'nth_business_day') {
    const ord = Math.max(1, Math.min(22, safeInt(item?.due_business_ordinal ?? item?.business_day_ordinal, 1)));
    const bizDays = listBusinessDaysInMonthAr(year, month, customHolidays);
    const day = bizDays[Math.min(ord - 1, Math.max(0, bizDays.length - 1))] || 1;
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  if (sched === 'nth_weekday') {
    const targetWd = Math.max(0, Math.min(6, safeInt(item?.weekday, 0)));
    const ordRaw = safeInt(item?.week_ordinal, 1);
    const ordinal = [1, 2, 3, 4, -1].includes(ordRaw) ? ordRaw : 1;
    const matches = [];
    for (let d = 1; d <= lastDay; d += 1) {
      if (getWeekdayMon0(d) === targetWd) matches.push(d);
    }
    const day = ordinal === -1 ? matches[matches.length - 1] : matches[Math.min(ordinal - 1, matches.length - 1)];
    return `${year}-${String(month).padStart(2, '0')}-${String(day || 1).padStart(2, '0')}`;
  }

  if (sched === 'last_business_day') {
    let d = lastDay;
    while (d > 1 && !isBusinessDayAr(year, month, d, customHolidays)) d -= 1;
    return `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }

  let d = sched === 'last_day' ? lastDay : Math.max(1, Math.min(lastDay, safeInt(item?.day_of_month ?? item?.due_day ?? item?.day, 1)));
  if (wkAdj !== 'none' && !isBusinessDayAr(year, month, d, customHolidays)) {
    let cur = d;
    if (wkAdj === 'prev_business_day') {
      while (cur > 1 && !isBusinessDayAr(year, month, cur, customHolidays)) cur -= 1;
      if (!isBusinessDayAr(year, month, cur, customHolidays)) {
        cur = d;
        while (cur < lastDay && !isBusinessDayAr(year, month, cur, customHolidays)) cur += 1;
      }
    } else {
      while (cur < lastDay && !isBusinessDayAr(year, month, cur, customHolidays)) cur += 1;
      if (!isBusinessDayAr(year, month, cur, customHolidays)) {
        cur = d;
        while (cur > 1 && !isBusinessDayAr(year, month, cur, customHolidays)) cur -= 1;
      }
    }
    d = cur;
  }
  return `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function formatRecurringScheduleLabel(item) {
  const sched = item?.schedule_type || item?.due_rule || item?.due_schedule_type || 'day_of_month';
  if (sched === 'daily') {
    return trText('Diario (todos los días)', 'Daily (every day)');
  }
  if (sched === 'nth_business_day') {
    const ord = Math.max(1, Math.min(22, safeInt(item?.due_business_ordinal ?? item?.business_day_ordinal, 1)));
    const opt = BUSINESS_DAY_ORDINAL_OPTIONS.find((o) => o.val === ord) || BUSINESS_DAY_ORDINAL_OPTIONS[0];
    return isEn() ? `${opt.labelEn} of month` : `${opt.label} del mes`;
  }
  if (sched === 'business_days_before_eom') {
    const ord = Math.max(1, Math.min(15, safeInt(item?.due_business_ordinal ?? item?.business_day_ordinal, 1)));
    return trText(`${ord} ${ord === 1 ? 'día hábil' : 'días hábiles'} antes de fin de mes`, `${ord} business ${ord === 1 ? 'day' : 'days'} before month end`);
  }
  if (sched === 'exact_date') {
    return trText(`Fecha única (${item?.due_date || '—'})`, `Exact date (${item?.due_date || '—'})`);
  }
  if (sched === 'weekly' || sched === 'biweekly') {
    const wdList = isEn() ? RECURRING_WEEKDAY_NAMES_EN : RECURRING_WEEKDAY_NAMES;
    let wdSuffix = '';
    if (item?.weekday !== undefined && item?.weekday !== null && item?.weekday !== '') {
      const idx = Math.max(0, Math.min(6, safeInt(item.weekday, 0)));
      wdSuffix = ` (${(wdList[idx] || '').toLowerCase()})`;
    } else if (/^\d{4}-\d{2}-\d{2}$/.test(item?.start_date || '')) {
      const dt = new Date(`${item.start_date}T00:00:00`);
      if (!Number.isNaN(dt.getTime())) {
        const mon0 = (dt.getDay() + 6) % 7;
        wdSuffix = ` (${(wdList[mon0] || '').toLowerCase()})`;
      }
    }
    return sched === 'weekly'
      ? `${trText('Semanal', 'Weekly')}${wdSuffix}`
      : `${trText('Quincenal', 'Biweekly')}${wdSuffix}`;
  }
  if (sched === 'nth_weekday') {
    const ord = safeInt(item?.week_ordinal, 1);
    const ordText = isEn()
      ? ord === -1
        ? 'Last'
        : ({ 1: '1st', 2: '2nd', 3: '3rd', 4: '4th' }[ord] || '1st')
      : ord === -1
        ? 'Último'
        : ({ 1: '1.º', 2: '2.º', 3: '3.º', 4: '4.º' }[ord] || '1.º');
    const wdList = isEn() ? RECURRING_WEEKDAY_NAMES_EN : RECURRING_WEEKDAY_NAMES;
    const wdName = (wdList[Math.max(0, Math.min(6, safeInt(item?.weekday, 0)))] || wdList[0]).toLowerCase();
    return isEn() ? `${ordText} ${wdName} of month` : `${ordText} ${wdName} del mes`;
  }
  if (sched === 'last_business_day') return trText('Último día hábil del mes', 'Last business day of month');
  const wkAdj = normalizeWeekendAdjust(item?.weekend_adjust);
  const adjSuffix =
    wkAdj === 'prev_business_day'
      ? trText(' (hábil ant.)', ' (prev. biz day)')
      : wkAdj === 'next_business_day'
        ? trText(' (hábil sig.)', ' (next biz day)')
        : '';
  if (sched === 'last_day') return `${trText('Último día del mes', 'Last day of month')}${adjSuffix}`;
  const dom = Math.max(1, Math.min(31, safeInt(item?.day_of_month ?? item?.due_day ?? item?.day, 1)));
  if (sched === 'bimonthly') return `${trText('Bimestral · Día', 'Bimonthly · Day')} ${dom}${adjSuffix}`;
  if (sched === 'quarterly') return `${trText('Trimestral · Día', 'Quarterly · Day')} ${dom}${adjSuffix}`;
  if (sched === 'yearly') return `${trText('Anual · Día', 'Yearly · Day')} ${dom}${adjSuffix}`;
  return `${trText('Mensual · Día', 'Monthly · Day')} ${dom}${adjSuffix}`;
}
