/**
 * APEX vNext — Tracker liviano 100% offline de Tiempo de Uso de la Aplicación.
 * - Registra segundos activos por módulo ('hub', 'finance', 'growth', 'entertainment', 'wiki', 'strata', 'settings')
 *   agrupados por fecha local YYYY-MM-DD en localStorage ('apex_usage_time_v1').
 * - Se pausa automáticamente cuando la ventana está oculta/minimizada o inactiva > 90s.
 * - Permite consultar resúmenes por Día, Semana (7 días), Mes (30 días) y Año (365 días).
 */

import { getAppLanguage } from '../state.js';

const STORAGE_KEY = 'apex_usage_time_v1';
const FLUSH_INTERVAL_MS = 15000;
const IDLE_CUTOFF_MS = 90000;
const MAX_STORED_DAYS = 400;

const MODULE_META = {
  finance: { es: 'Finanzas', en: 'Finances', color: '#10B981' },
  growth: { es: 'Desarrollo', en: 'Growth', color: '#8B5CF6' },
  entertainment: { es: 'Entretenimiento', en: 'Entertainment', color: '#F97316' },
  wiki: { es: 'Wiki', en: 'Wiki', color: '#0EA5E9' },
  strata: { es: 'Strata', en: 'Strata', color: '#F59E0B' },
  archive: { es: 'Archivero', en: 'Archive', color: '#06B6D4' },
  hub: { es: 'Inicio (Hub)', en: 'Home (Hub)', color: '#6366F1' },
  settings: { es: 'Ajustes', en: 'Settings', color: '#64748B' },
};

let _initialized = false;
let _currentModule = 'hub';
let _lastTickAt = 0;
let _lastActivityAt = 0;
let _intervalId = null;
let _getModuleFn = null;

function toLocalIso(dt = new Date()) {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function normalizeModuleId(raw) {
  const k = String(raw || 'hub').trim().toLowerCase();
  if (Object.prototype.hasOwnProperty.call(MODULE_META, k)) return k;
  return 'hub';
}

function readStore() {
  try {
    const raw = window.localStorage?.getItem(STORAGE_KEY);
    if (!raw) return { version: 1, days: {} };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.days || typeof parsed.days !== 'object') {
      return { version: 1, days: {} };
    }
    return { version: 1, days: parsed.days };
  } catch {
    return { version: 1, days: {} };
  }
}

function writeStore(data) {
  try {
    const keys = Object.keys(data.days || {}).sort();
    if (keys.length > MAX_STORED_DAYS) {
      const toDrop = keys.slice(0, keys.length - MAX_STORED_DAYS);
      for (const k of toDrop) delete data.days[k];
    }
    window.localStorage?.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // ignore storage quota errors
  }
}

function recordDeltaSeconds(modId, deltaSec) {
  const sec = Math.max(0, Math.min(300, Math.round(deltaSec)));
  if (sec <= 0) return;
  const iso = toLocalIso(new Date());
  const data = readStore();
  if (!data.days[iso] || typeof data.days[iso] !== 'object') {
    data.days[iso] = { totalSec: 0, modules: {} };
  }
  const day = data.days[iso];
  if (!day.modules || typeof day.modules !== 'object') day.modules = {};
  const m = normalizeModuleId(modId);
  day.totalSec = Math.max(0, Math.round(Number(day.totalSec) || 0)) + sec;
  day.modules[m] = Math.max(0, Math.round(Number(day.modules[m]) || 0)) + sec;
  writeStore(data);
}

export function flushUsageTracker() {
  if (!_initialized) return;
  const now = Date.now();
  if (typeof _getModuleFn === 'function') {
    _currentModule = normalizeModuleId(_getModuleFn());
  }
  const isVisible = typeof document !== 'undefined' ? document.visibilityState === 'visible' : true;
  const isIdle = now - _lastActivityAt > IDLE_CUTOFF_MS;
  if (_lastTickAt > 0 && isVisible && !isIdle) {
    const elapsedSec = (now - _lastTickAt) / 1000;
    if (elapsedSec >= 1) {
      recordDeltaSeconds(_currentModule, Math.min(elapsedSec, 45));
    }
  }
  _lastTickAt = now;
}

export function notifyUsageModuleChanged(nextModuleId) {
  if (_initialized) {
    flushUsageTracker();
  }
  _currentModule = normalizeModuleId(nextModuleId);
  _lastActivityAt = Date.now();
  _lastTickAt = Date.now();
}

export function initUsageTracker(getModuleFn = null) {
  if (typeof getModuleFn === 'function') {
    _getModuleFn = getModuleFn;
    _currentModule = normalizeModuleId(getModuleFn());
  }
  if (_initialized) return;
  _initialized = true;
  _lastTickAt = Date.now();
  _lastActivityAt = Date.now();

  const markActivity = () => {
    const now = Date.now();
    if (now - _lastActivityAt > IDLE_CUTOFF_MS) {
      _lastTickAt = now;
    }
    _lastActivityAt = now;
  };

  window.addEventListener('pointerdown', markActivity, { passive: true });
  window.addEventListener('keydown', markActivity, { passive: true });
  window.addEventListener('wheel', markActivity, { passive: true });
  window.addEventListener('focus', () => {
    markActivity();
    _lastTickAt = Date.now();
  });
  window.addEventListener('blur', () => flushUsageTracker());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      flushUsageTracker();
    } else {
      markActivity();
      _lastTickAt = Date.now();
    }
  });
  window.addEventListener('beforeunload', () => flushUsageTracker());

  _intervalId = window.setInterval(() => flushUsageTracker(), FLUSH_INTERVAL_MS);
}

export function formatDurationHuman(totalSeconds) {
  const sec = Math.max(0, Math.round(Number(totalSeconds) || 0));
  if (sec < 60) {
    if (sec === 0) return '0m';
    return '< 1m';
  }
  const totalMins = Math.floor(sec / 60);
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hours <= 0) return `${mins}m`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}m`;
}

/**
 * Devuelve estadísticas de uso para el rango elegido: 'day' | 'week' | 'month' | 'year'.
 */
export function getUsageSummary(scope = 'day') {
  if (_initialized) flushUsageTracker();
  const lang = getAppLanguage() === 'en' ? 'en' : 'es';
  const data = readStore();
  const daysMap = data.days || {};

  const now = new Date();
  const lookbackDays = scope === 'day' ? 1 : scope === 'week' ? 7 : scope === 'month' ? 30 : 365;
  let totalSeconds = 0;
  let activeDays = 0;
  const modTotals = {};

  for (let offset = 0; offset < lookbackDays; offset += 1) {
    const dt = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
    const iso = toLocalIso(dt);
    const entry = daysMap[iso];
    if (!entry || typeof entry !== 'object') continue;
    const daySec = Math.max(0, Math.round(Number(entry.totalSec) || 0));
    if (daySec > 0) {
      totalSeconds += daySec;
      activeDays += 1;
    }
    const mods = entry.modules || {};
    for (const [mk, mv] of Object.entries(mods)) {
      const mId = normalizeModuleId(mk);
      const v = Math.max(0, Math.round(Number(mv) || 0));
      if (v > 0) modTotals[mId] = (modTotals[mId] || 0) + v;
    }
  }

  const byModule = Object.entries(modTotals)
    .map(([id, seconds]) => {
      const meta = MODULE_META[id] || MODULE_META.hub;
      return {
        id,
        label: meta[lang] || meta.es,
        color: meta.color,
        seconds,
        pct: totalSeconds > 0 ? Math.max(2, Math.round((seconds / totalSeconds) * 100)) : 0,
      };
    })
    .sort((a, b) => b.seconds - a.seconds);

  const avgDailySeconds = activeDays > 0 ? Math.round(totalSeconds / activeDays) : 0;

  // Serie temporal real para el gráfico de curva del Hub (6–12 puntos según rango)
  const series = [];
  const monthNames = lang === 'en'
    ? ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
    : ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  const dayNames = lang === 'en'
    ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
    : ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

  if (scope === 'day') {
    // Últimos 7 días destacando Hoy al final para dar contexto visual de tendencia diaria
    for (let offset = 6; offset >= 0; offset -= 1) {
      const dt = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
      const iso = toLocalIso(dt);
      const sec = Math.max(0, Math.round(Number(daysMap[iso]?.totalSec) || 0));
      series.push({
        label: offset === 0 ? (lang === 'en' ? 'Today' : 'Hoy') : dayNames[dt.getDay()],
        iso,
        seconds: sec,
      });
    }
  } else if (scope === 'week') {
    for (let offset = 6; offset >= 0; offset -= 1) {
      const dt = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
      const iso = toLocalIso(dt);
      const sec = Math.max(0, Math.round(Number(daysMap[iso]?.totalSec) || 0));
      series.push({
        label: `${dt.getDate()} ${monthNames[dt.getMonth()]}`,
        iso,
        seconds: sec,
      });
    }
  } else if (scope === 'month') {
    // 10 bloques de 3 días (30 días)
    for (let b = 9; b >= 0; b -= 1) {
      let bucketSec = 0;
      const endDt = new Date(now.getFullYear(), now.getMonth(), now.getDate() - b * 3);
      for (let d = 0; d < 3; d += 1) {
        const dt = new Date(endDt.getFullYear(), endDt.getMonth(), endDt.getDate() - d);
        bucketSec += Math.max(0, Math.round(Number(daysMap[toLocalIso(dt)]?.totalSec) || 0));
      }
      series.push({
        label: `${endDt.getDate()} ${monthNames[endDt.getMonth()]}`,
        iso: toLocalIso(endDt),
        seconds: bucketSec,
      });
    }
  } else {
    // 12 meses móviles
    for (let mOff = 11; mOff >= 0; mOff -= 1) {
      const ref = new Date(now.getFullYear(), now.getMonth() - mOff, 1);
      const ym = `${ref.getFullYear()}-${String(ref.getMonth() + 1).padStart(2, '0')}`;
      let mSec = 0;
      for (const [k, v] of Object.entries(daysMap)) {
        if (k.startsWith(ym)) {
          mSec += Math.max(0, Math.round(Number(v?.totalSec) || 0));
        }
      }
      series.push({
        label: monthNames[ref.getMonth()],
        iso: ym,
        seconds: mSec,
      });
    }
  }

  return {
    scope,
    lookbackDays,
    totalSeconds,
    activeDays,
    avgDailySeconds,
    byModule,
    series,
  };
}

export function stopUsageTracker() {
  if (_intervalId !== null) {
    window.clearInterval(_intervalId);
    _intervalId = null;
  }
  _initialized = false;
}
