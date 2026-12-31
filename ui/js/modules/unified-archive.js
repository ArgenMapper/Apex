/**
 * APEX vNext — Módulo Dedicado: Archivero (Año por Año → Mes por Mes)
 * - Concentra en un único módulo completo el historial anual y mensual de TODA la app:
 *   Finanzas (saldo inicial por arrastre, ingresos, gastos, cierre por tarjeta/cuenta, top categorías),
 *   Entretenimiento (obras terminadas, consumos del período, partidas de juegos de mesa),
 *   Desarrollo Personal (tareas, hábitos, minutos de enfoque Pomodoro),
 *   Strata Studio (palabras escritas), Wiki y Tiempo de uso de Apex.
 * - Navegación jerárquica limpia: Todos los años → Archivo del Año (KPIs + 12 meses) → Archivo del Mes.
 * - Exportación nativa "Copiar captura (PNG)" y "Guardar PNG" respetando Modo Privacidad.
 */

import { clear, h, iconSvg, withPreservedScroll } from '../dom.js';
import { formatCents, getAppLanguage, store } from '../state.js';
import { callCopyImageToClipboard, callSaveImageFile } from '../bridge-client.js';
import { showToast } from '../components/toast.js';
import { lucideIcon } from '../components/capsule-list.js';
import { computeMonthCarryover, currentCalendarYm, formatYmLabel } from './finances/monthly-archive.js';
import { openVaultDocsStandaloneModal } from './finances/vault-docs.js';
import { loadMediaTrackerItems } from './atlas.js';
import { formatDurationHuman } from '../core/usage-tracker.js';

const trText = (es, en) => (getAppLanguage() === 'en' ? en : es);

const MONTH_NAMES_ES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];
const MONTH_NAMES_EN = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

let _archiveLevel = 'years'; // 'years' | 'year' | 'month'
let _selectedYear = new Date().getFullYear();
let _selectedYm = currentCalendarYm();
let _monthFilterTab = 'all'; // 'all' | 'finance' | 'entertainment' | 'journal'

const ARCHIVE_NOTES_KEY = 'apex_archive_notes_v1';
const ARCHIVE_SEALED_KEY = 'apex_archive_sealed_v1';

function loadArchiveMap(key) {
  try {
    const raw = window.localStorage?.getItem(key);
    const obj = raw ? JSON.parse(raw) : {};
    return obj && typeof obj === 'object' ? obj : {};
  } catch (_) {
    return {};
  }
}

function saveArchiveMap(key, obj) {
  try {
    window.localStorage?.setItem(key, JSON.stringify(obj || {}));
  } catch (_) {}
}

function getPeriodNote(periodKey) {
  const map = loadArchiveMap(ARCHIVE_NOTES_KEY);
  return String(map[periodKey] || '');
}

function setPeriodNote(periodKey, text) {
  const map = loadArchiveMap(ARCHIVE_NOTES_KEY);
  map[periodKey] = String(text || '').slice(0, 6000);
  saveArchiveMap(ARCHIVE_NOTES_KEY, map);
}

function getSealedSnapshot(periodKey) {
  const map = loadArchiveMap(ARCHIVE_SEALED_KEY);
  return map[periodKey] || null;
}

function sealPeriodSnapshot(snap) {
  const map = loadArchiveMap(ARCHIVE_SEALED_KEY);
  map[snap.period] = {
    sealedAt: new Date().toISOString().slice(0, 10),
    period: snap.period,
    note: getPeriodNote(snap.period),
    finance: snap.finance,
    entertainment: {
      completedCount: snap.entertainment.completedCount,
      unitsConsumed: snap.entertainment.unitsConsumed,
      matchesPlayed: snap.entertainment.matchesPlayed,
    },
    habits: snap.habits,
    focus: snap.focus,
    strata: snap.strata,
    usage: snap.usage,
  };
  saveArchiveMap(ARCHIVE_SEALED_KEY, map);
  return map[snap.period];
}

function downloadBlobFile(filename, content, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1200);
}

function buildArchiveMarkdown(snap, privacy) {
  const fmt = (c) => (privacy ? '••••' : formatCents(c));
  const note = getPeriodNote(snap.period);
  const lines = [
    `# Archivo Apex — ${snap.label} (${snap.period})`,
    '',
    '## Finanzas',
    `- **Saldo inicial:** ${fmt(snap.finance.openingTotalCents)}`,
    `- **Ingresos:** ${fmt(snap.finance.incomeCents)}`,
    `- **Gastos:** ${fmt(snap.finance.expenseCents)}`,
    `- **Resultado neto:** ${fmt(snap.finance.netCents)} (${privacy ? '••%' : `${snap.finance.savingsRate}% ahorro`})`,
    `- **Saldo de cierre:** ${fmt(snap.finance.closingTotalCents)}`,
    '',
    '## Productividad & Desarrollo',
    `- **Hábitos cumplidos:** ${snap.habits.checkins} (${snap.habits.consistencyPct}%)`,
    `- **Tareas completadas:** ${snap.habits.tasksCompleted}`,
    `- **Enfoque Pomodoro:** ${snap.focus.minutes} min`,
    `- **Strata Studio:** ${snap.strata.words.toLocaleString('es-AR')} palabras · ${snap.strata.wikiEntriesCount} fichas Wiki`,
    `- **Tiempo en Apex:** ${formatDurationHuman(snap.usage.totalSeconds)}`,
    '',
    '## Entretenimiento',
    `- **Obras terminadas:** ${snap.entertainment.completedCount}`,
    `- **Episodios / consumos:** ${snap.entertainment.unitsConsumed}`,
    `- **Partidas de juegos de mesa:** ${snap.entertainment.matchesPlayed}`,
  ];
  if (snap.entertainment.completedList.length > 0) {
    lines.push('', '### Obras destacadas');
    snap.entertainment.completedList.slice(0, 12).forEach((m) => {
      lines.push(`- ${m.title}${m.rating > 0 ? ` (★ ${m.rating.toFixed(1)})` : ''}`);
    });
  }
  if (note.trim()) {
    lines.push('', '## Bitácora personal del período', note.trim());
  }
  return lines.join('\n');
}

function safeInt(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : fallback;
}

function readUsageSecondsForPrefix(prefix) {
  try {
    const raw = window.localStorage?.getItem('apex_usage_time_v1');
    if (!raw) return 0;
    const parsed = JSON.parse(raw);
    const days = parsed?.days && typeof parsed.days === 'object' ? parsed.days : {};
    let total = 0;
    for (const [iso, entry] of Object.entries(days)) {
      if (iso.startsWith(prefix)) {
        total += Math.max(0, safeInt(entry?.totalSec, 0));
      }
    }
    return total;
  } catch {
    return 0;
  }
}

function resolveSubAccounts(tr) {
  if (Array.isArray(tr?.accounts) && tr.accounts.length > 0) return tr.accounts.filter((a) => a && !a.deleted_at);
  if (Array.isArray(tr?.sub_accounts) && tr.sub_accounts.length > 0) return tr.sub_accounts.filter((a) => a && !a.deleted_at);
  return [];
}

function getAvailableYears(cs) {
  const nowYr = new Date().getFullYear();
  const years = new Set([nowYr]);
  const tr = cs?.treasury || {};
  for (const tx of Array.isArray(tr.transactions) ? tr.transactions : []) {
    if (!tx || tx.deleted_at) continue;
    const y = Number(String(tx.date || '').slice(0, 4));
    if (y >= 2020 && y <= 2100) years.add(y);
  }
  for (const arch of Array.isArray(tr.monthly_archives) ? tr.monthly_archives : []) {
    const y = Number(String(arch?.ym || '').slice(0, 4));
    if (y >= 2020 && y <= 2100) years.add(y);
  }
  for (const mi of loadMediaTrackerItems()) {
    const y = Number(String(mi?.completedAt || mi?.watchedDate || mi?.updatedAt || '').slice(0, 4));
    if (y >= 2020 && y <= 2100) years.add(y);
  }
  for (const ev of Array.isArray(cs?.media_tracker?.consumption_log) ? cs.media_tracker.consumption_log : []) {
    const y = Number(String(ev?.date || '').slice(0, 4));
    if (y >= 2020 && y <= 2100) years.add(y);
  }
  for (const m of Array.isArray(cs?.board_games?.matches) ? cs.board_games.matches : []) {
    const y = Number(String(m?.date || '').slice(0, 4));
    if (y >= 2020 && y <= 2100) years.add(y);
  }
  return [...years].sort((a, b) => b - a);
}

/**
 * Reúne las métricas completas y detalladas de toda la app para un período (`YYYY-MM` o `YYYY`).
 */
export function computeUnifiedPeriodSnapshot(cs = store.commandState, periodPrefix = currentCalendarYm()) {
  const clean = String(periodPrefix || currentCalendarYm()).trim();
  const isAnnual = /^\d{4}$/.test(clean);
  const tr = cs?.treasury || {};
  const subAccounts = resolveSubAccounts(tr);
  const allActiveTx = (Array.isArray(tr.transactions) ? tr.transactions : []).filter((t) => t && !t.deleted_at);

  // 1. Finanzas detalladas (incluyendo arrastre por tarjeta/cuenta y top categorías)
  let openingTotalCents = 0;
  let closingTotalCents = 0;
  let incomeCents = 0;
  let expenseCents = 0;
  let netCents = 0;
  let savingsRate = 0;
  let txCount = 0;
  let accountBreakdown = [];
  let topCategories = [];
  let topTransactions = [];

  if (!isAnnual) {
    const carry = computeMonthCarryover(tr, subAccounts, clean);
    openingTotalCents = carry.openingTotalCents;
    closingTotalCents = carry.closingTotalCents;
    incomeCents = carry.incomeCents;
    expenseCents = carry.expenseCents;
    netCents = carry.netCents;
    savingsRate = carry.savingsRate;
    txCount = carry.txCount;

    const accList = subAccounts.length > 0
      ? subAccounts
      : Object.keys(carry.accountOpening).map((id) => ({ id, name: id, color: '#38BDF8' }));

    accountBreakdown = accList.map((acc) => {
      const openC = safeInt(carry.accountOpening[acc.id], 0);
      const closeC = safeInt(carry.accountClosing[acc.id], openC);
      return {
        id: acc.id,
        name: String(acc.name || acc.id),
        color: acc.color || '#38BDF8',
        openingCents: openC,
        closingCents: closeC,
        deltaCents: closeC - openC,
      };
    });

    topCategories = (carry.topCategories || []).slice(0, 6).map((c) => ({
      name: String(c.name || c.id || 'General'),
      totalCents: safeInt(c.total_cents, 0),
      pct: expenseCents > 0 ? Math.max(1, Math.round((safeInt(c.total_cents, 0) / expenseCents) * 100)) : 0,
    }));

    topTransactions = (carry.monthTxs || [])
      .filter((t) => t.kind !== 'transfer')
      .slice()
      .sort((a, b) => safeInt(b.amount_cents, 0) - safeInt(a.amount_cents, 0))
      .slice(0, 6)
      .map((t) => ({
        date: String(t.date || '').slice(0, 10),
        concept: String(t.concept || t.custom_category || t.category || trText('Movimiento', 'Movement')),
        kind: t.kind,
        amountCents: Math.max(0, safeInt(t.amount_cents, 0)),
      }));
  } else {
    const janCarry = computeMonthCarryover(tr, subAccounts, `${clean}-01`);
    const decCarry = computeMonthCarryover(tr, subAccounts, `${clean}-12`);
    openingTotalCents = janCarry.openingTotalCents;
    closingTotalCents = decCarry.closingTotalCents;

    const yearTxs = allActiveTx.filter((t) => String(t.date || '').startsWith(clean) && !t.is_reimbursement);
    txCount = yearTxs.length;
    const catTotals = new Map();
    for (const tx of yearTxs) {
      const a = Math.max(0, safeInt(tx.amount_cents, 0));
      if (tx.kind === 'income') incomeCents += a;
      else if (tx.kind === 'expense') {
        expenseCents += a;
        const catKey = String(tx.custom_category || tx.category || 'general').trim() || 'general';
        catTotals.set(catKey, (catTotals.get(catKey) || 0) + a);
      }
    }
    netCents = incomeCents - expenseCents;
    savingsRate = incomeCents > 0 ? Math.round((netCents / incomeCents) * 100) : 0;

    const accList = subAccounts.length > 0
      ? subAccounts
      : Object.keys(decCarry.accountClosing).map((id) => ({ id, name: id, color: '#38BDF8' }));

    accountBreakdown = accList.map((acc) => {
      const openC = safeInt(janCarry.accountOpening[acc.id], 0);
      const closeC = safeInt(decCarry.accountClosing[acc.id], openC);
      return {
        id: acc.id,
        name: String(acc.name || acc.id),
        color: acc.color || '#38BDF8',
        openingCents: openC,
        closingCents: closeC,
        deltaCents: closeC - openC,
      };
    });

    topCategories = [...catTotals.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([name, totalCents]) => ({
        name,
        totalCents,
        pct: expenseCents > 0 ? Math.max(1, Math.round((totalCents / expenseCents) * 100)) : 0,
      }));

    topTransactions = yearTxs
      .filter((t) => t.kind !== 'transfer')
      .slice()
      .sort((a, b) => safeInt(b.amount_cents, 0) - safeInt(a.amount_cents, 0))
      .slice(0, 6)
      .map((t) => ({
        date: String(t.date || '').slice(0, 10),
        concept: String(t.concept || t.custom_category || t.category || trText('Movimiento', 'Movement')),
        kind: t.kind,
        amountCents: Math.max(0, safeInt(t.amount_cents, 0)),
      }));
  }

  // 2. Entretenimiento (obras terminadas + log de episodios/sesiones + partidas de juegos de mesa)
  const mediaItems = loadMediaTrackerItems();
  const completedMedia = mediaItems
    .filter((m) => {
      if (!m || m.status !== 'completed') return false;
      const d = String(m.completedAt || m.watchedDate || '');
      return /^\d{4}-\d{2}-\d{2}/.test(d) && d.startsWith(clean);
    })
    .sort((a, b) => (Number(b.rating) || 0) - (Number(a.rating) || 0));

  const consumptionLog = Array.isArray(cs?.media_tracker?.consumption_log) ? cs.media_tracker.consumption_log : [];
  const periodLog = consumptionLog.filter((e) => e && /^\d{4}-\d{2}-\d{2}/.test(String(e.date || '')) && String(e.date).startsWith(clean));
  const mediaUnitsConsumed = periodLog.reduce((acc, e) => acc + Math.max(1, safeInt(e.amount, 1)), 0);

  const bySeriesMap = new Map();
  for (const e of periodLog) {
    const key = String(e.title || e.media_id || trText('Obra', 'Title')).trim();
    const cur = bySeriesMap.get(key) || { title: key, amount: 0, platform: e.platform_name || '' };
    cur.amount += Math.max(1, safeInt(e.amount, 1));
    if (!cur.platform && e.platform_name) cur.platform = e.platform_name;
    bySeriesMap.set(key, cur);
  }
  const watchedSeries = [...bySeriesMap.values()].sort((a, b) => b.amount - a.amount).slice(0, 8);

  const matchesPlayed = (Array.isArray(cs?.board_games?.matches) ? cs.board_games.matches : []).filter(
    (m) => m && String(m.date || '').startsWith(clean)
  ).length;

  // 3. Desarrollo Personal: Tareas, Hábitos y Enfoque Pomodoro
  const allTasks = (Array.isArray(cs?.tasks) ? cs.tasks : []).filter((t) => t && !t.deleted_at);
  const habits = allTasks.filter((t) => t.category === 'habit');
  const tasksCompleted = allTasks.filter((t) => {
    if (t.category === 'habit') return false;
    const d = String(t.completed_at || t.updated_at || '');
    return (Boolean(t.completed) || Boolean(t.completed_cycle)) && d.startsWith(clean);
  }).length;

  let habitCheckins = 0;
  const activeHabitDays = new Set();
  for (const hb of habits) {
    const dates = Array.isArray(hb.completed_dates)
      ? hb.completed_dates
      : Array.isArray(hb.history)
        ? hb.history
        : [];
    for (const d of dates) {
      const ds = String(d || '').slice(0, 10);
      if (ds.startsWith(clean)) {
        habitCheckins += 1;
        activeHabitDays.add(ds);
      }
    }
    if (dates.length === 0 && hb.completed_cycle && String(hb.updated_at || '').startsWith(clean)) {
      habitCheckins += 1;
      activeHabitDays.add(String(hb.updated_at).slice(0, 10));
    }
  }
  const periodDaysTotal = isAnnual ? 365 : 30;
  const habitConsistencyPct =
    habits.length > 0 && habitCheckins > 0
      ? Math.min(100, Math.round((activeHabitDays.size / Math.min(periodDaysTotal, Math.max(1, activeHabitDays.size + 5))) * 100))
      : 0;

  let focusMinutes = 0;
  let focusSessions = 0;
  const focusSources = [
    ...(Array.isArray(cs?.focus_sessions) ? cs.focus_sessions : []),
    ...(Array.isArray(cs?.pomodoro_sessions) ? cs.pomodoro_sessions : []),
    ...(Array.isArray(cs?.analytics?.focus_log) ? cs.analytics.focus_log : []),
  ];
  for (const fs of focusSources) {
    if (!fs) continue;
    const d = String(fs.date || fs.created_at || fs.ended_at || '');
    if (!d.startsWith(clean)) continue;
    focusSessions += 1;
    focusMinutes += Math.max(1, safeInt(fs.minutes ?? fs.duration_min ?? Math.round(safeInt(fs.duration_sec, 0) / 60), 25));
  }
  if (focusMinutes === 0) {
    try {
      const rawFocus = window.localStorage?.getItem('aegis_focus_history_v1');
      if (rawFocus) {
        const parsed = JSON.parse(rawFocus);
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            const d = String(item?.date || item?.ts || '');
            if (d.startsWith(clean)) {
              focusSessions += 1;
              focusMinutes += Math.max(1, safeInt(item?.minutes ?? item?.mins, 25));
            }
          }
        }
      }
    } catch {
      // ignore
    }
  }

  // 4. Strata, Wiki & Tiempo de uso
  let strataWords = 0;
  const strataLog = Array.isArray(cs?.strata_word_log) ? cs.strata_word_log : [];
  for (const entry of strataLog) {
    if (entry && String(entry.date || '').startsWith(clean)) {
      strataWords += Math.max(0, safeInt(entry.words, 0));
    }
  }
  if (strataWords === 0) {
    try {
      const rawStrata = window.localStorage?.getItem('strata_word_log_v1') || window.localStorage?.getItem('apex_strata_words_v1');
      if (rawStrata) {
        const parsed = JSON.parse(rawStrata);
        if (Array.isArray(parsed)) {
          for (const e of parsed) {
            if (e && String(e.date || '').startsWith(clean)) strataWords += Math.max(0, safeInt(e.words, 0));
          }
        } else if (parsed && typeof parsed === 'object') {
          for (const [k, v] of Object.entries(parsed)) {
            if (k.startsWith(clean)) strataWords += Math.max(0, safeInt(v, 0));
          }
        }
      }
    } catch {
      // ignore
    }
    const activeSess = store.subAppSessions?.strata;
    if (strataWords === 0 && activeSess?.word_count && clean === currentCalendarYm().slice(0, clean.length)) {
      strataWords = Math.max(0, safeInt(activeSess.word_count, 0));
    }
  }

  const wikiEntities = Array.isArray(store.activeCodex?.entities) ? store.activeCodex.entities.filter((e) => e && !e.deleted_at) : [];
  const wikiEntriesCount = wikiEntities.filter((e) => String(e.updated_at || e.created_at || '').startsWith(clean)).length;
  const usageSeconds = readUsageSecondsForPrefix(clean);

  const hasAnyActivity =
    txCount > 0 ||
    completedMedia.length > 0 ||
    mediaUnitsConsumed > 0 ||
    matchesPlayed > 0 ||
    habitCheckins > 0 ||
    tasksCompleted > 0 ||
    focusMinutes > 0 ||
    strataWords > 0 ||
    usageSeconds > 0;

  return {
    period: clean,
    isAnnual,
    hasAnyActivity,
    title: isAnnual ? `${trText('Archivo Anual', 'Annual Archive')} ${clean}` : formatYmLabel(clean),
    finance: {
      openingTotalCents,
      closingTotalCents,
      incomeCents,
      expenseCents,
      netCents,
      savingsRate,
      txCount,
      accountBreakdown,
      topCategories,
      topTransactions,
    },
    entertainment: {
      completedCount: completedMedia.length,
      completedTitles: completedMedia.slice(0, 6).map((m) => m.title).filter(Boolean),
      completedList: completedMedia.slice(0, 8).map((m) => ({
        title: m.title || trText('Sin título', 'Untitled'),
        platform: m.platform || m.kind || '',
        rating: Number(m.rating) || 0,
      })),
      unitsConsumed: mediaUnitsConsumed,
      watchedSeries,
      matchesPlayed,
    },
    habits: {
      totalHabits: habits.length,
      tasksCompleted,
      checkins: habitCheckins,
      activeDays: activeHabitDays.size,
      consistencyPct: habitConsistencyPct,
    },
    focus: {
      minutes: focusMinutes,
      sessions: focusSessions,
    },
    strata: {
      words: strataWords,
      wikiEntriesCount,
    },
    usage: {
      totalSeconds: usageSeconds,
    },
  };
}

function renderArchiveCardToPngDataUrl(snap, { privacy = false } = {}) {
  const W = 1080;
  const H = 640;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const isLight = document.documentElement?.getAttribute('data-theme-mode') === 'light';
  const accent = window.getComputedStyle(document.documentElement).getPropertyValue('--vnext-accent').trim() || '#8B5CF6';
  const bg0 = isLight ? '#F4F6FA' : '#0E111A';
  const cardBg = isLight ? '#FFFFFF' : '#161B28';
  const ink1 = isLight ? '#0F172A' : '#F8FAFC';
  const ink2 = isLight ? '#475569' : '#94A3B8';

  const fmt = (cents) => (privacy ? '••••••' : formatCents(cents));
  const opName = String(store.commandState?.operator?.name || '').trim() || trText('Operador', 'Operator');

  const drawRoundRect = (x, y, w, hPx, r) => {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + hPx, r);
    ctx.arcTo(x + w, y + hPx, x, y + hPx, r);
    ctx.arcTo(x, y + hPx, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  };

  ctx.fillStyle = bg0;
  ctx.fillRect(0, 0, W, H);

  const grad = ctx.createRadialGradient(W * 0.85, 90, 20, W * 0.85, 90, 420);
  grad.addColorStop(0, `${accent}38`);
  grad.addColorStop(1, 'transparent');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = accent;
  ctx.font = '700 16px Manrope, Segoe UI, sans-serif';
  ctx.fillText(`APEX ARCHIVERO // ${snap.isAnnual ? 'RESUMEN ANUAL' : 'RESUMEN MENSUAL'}`, 56, 68);

  ctx.fillStyle = ink1;
  ctx.font = '800 40px Manrope, Segoe UI, sans-serif';
  ctx.fillText(snap.title, 56, 118);

  ctx.fillStyle = ink2;
  ctx.font = '600 17px Manrope, Segoe UI, sans-serif';
  ctx.fillText(`${opName}  ·  ${privacy ? trText('Modo Privacidad activo', 'Privacy Mode on') : trText('Resumen 100% offline', '100% offline summary')}`, 56, 152);

  const tiles = [
    {
      kicker: trText('RESULTADO FINANCIERO', 'FINANCIAL NET'),
      val: fmt(snap.finance.netCents),
      sub: `${trText('Ing.', 'Inc.')} ${fmt(snap.finance.incomeCents)}  ·  ${trText('Gast.', 'Exp.')} ${fmt(snap.finance.expenseCents)}`,
      color: snap.finance.netCents >= 0 ? '#10B981' : '#F43F5E',
    },
    {
      kicker: trText('TASA DE AHORRO', 'SAVINGS RATE'),
      val: privacy ? '••%' : `${snap.finance.savingsRate}%`,
      sub: `${snap.finance.txCount} ${trText('movimientos', 'transactions')}`,
      color: accent,
    },
    {
      kicker: trText('ENTRETENIMIENTO', 'ENTERTAINMENT'),
      val: `${snap.entertainment.completedCount} ${trText('obras', 'titles')}`,
      sub: `${snap.entertainment.unitsConsumed} ep/sesiones · ${snap.entertainment.matchesPlayed} partidas`,
      color: '#F97316',
    },
    {
      kicker: trText('HÁBITOS & CONSTANCIA', 'HABITS & CONSISTENCY'),
      val: `${snap.habits.consistencyPct}%`,
      sub: `${snap.habits.checkins} registros · ${snap.habits.tasksCompleted} tareas`,
      color: '#0EA5E9',
    },
    {
      kicker: trText('ENFOQUE / POMODORO', 'FOCUS / POMODORO'),
      val: snap.focus.minutes >= 60 ? `${(snap.focus.minutes / 60).toFixed(1)} h` : `${snap.focus.minutes} min`,
      sub: `${snap.focus.sessions} ${trText('sesiones de enfoque', 'focus sessions')}`,
      color: '#A855F7',
    },
    {
      kicker: trText('STRATA & USO DE APEX', 'STRATA & APP USAGE'),
      val: `${snap.strata.words.toLocaleString('es-AR')} pal.`,
      sub: `${trText('Uso activo:', 'Active time:')} ${formatDurationHuman(snap.usage.totalSeconds)}`,
      color: '#F59E0B',
    },
  ];

  const startY = 190;
  const colW = 304;
  const rowH = 152;
  const gap = 24;

  tiles.forEach((tile, i) => {
    const col = i % 3;
    const row = Math.floor(i / 3);
    const x = 56 + col * (colW + gap);
    const y = startY + row * (rowH + gap);

    ctx.fillStyle = cardBg;
    drawRoundRect(x, y, colW, rowH, 22);
    ctx.fill();

    ctx.fillStyle = tile.color;
    drawRoundRect(x + 22, y + 22, 34, 5, 3);
    ctx.fill();

    ctx.fillStyle = ink2;
    ctx.font = '700 12px Manrope, Segoe UI, sans-serif';
    ctx.fillText(tile.kicker, x + 22, y + 52);

    ctx.fillStyle = ink1;
    ctx.font = '800 30px Manrope, Segoe UI, sans-serif';
    ctx.fillText(tile.val, x + 22, y + 96, colW - 44);

    ctx.fillStyle = ink2;
    ctx.font = '600 13px Manrope, Segoe UI, sans-serif';
    ctx.fillText(tile.sub, x + 22, y + 128, colW - 44);
  });

  ctx.fillStyle = ink2;
  ctx.font = '600 14px Manrope, Segoe UI, sans-serif';
  ctx.fillText('Apex Desktop · Archivo Personal Offline', 56, H - 36);
  ctx.fillText(new Date().toISOString().slice(0, 10), W - 140, H - 36);

  return canvas.toDataURL('image/png');
}

function buildExportButtons(snap, privacy, onSealed = null) {
  const sealed = getSealedSnapshot(snap.period);

  const sealBtn = h(
    'button',
    {
      type: 'button',
      class: `vnext-pill-btn${sealed ? ' is-sealed' : ''}`,
      'data-uarch-seal': '1',
      title: sealed
        ? trText(`Copia sellada el ${sealed.sealedAt}. Clic para actualizar.`, `Sealed on ${sealed.sealedAt}. Click to update.`)
        : trText('Guardar instantánea congelada de este período', 'Save a frozen snapshot of this period'),
      onClick: () => {
        const res = sealPeriodSnapshot(snap);
        showToast(trText(`Archivo de ${snap.label} sellado (${res.sealedAt}).`, `${snap.label} archive sealed (${res.sealedAt}).`), 'success', 2000);
        if (typeof onSealed === 'function') onSealed();
      },
    },
    iconSvg('check', 13),
    h(
      'span',
      null,
      sealed
        ? trText('Sellado ✓', 'Sealed ✓')
        : snap.isAnnual
          ? trText('Sellar año', 'Seal year')
          : trText('Sellar mes', 'Seal month')
    )
  );

  const saveMdBtn = h(
    'button',
    {
      type: 'button',
      class: 'vnext-pill-btn',
      'data-uarch-save-md': '1',
      title: trText('Descargar informe completo en Markdown (.md)', 'Download full Markdown report (.md)'),
      onClick: () => {
        const md = buildArchiveMarkdown(snap, privacy);
        downloadBlobFile(`apex_archivo_${snap.period}.md`, md, 'text/markdown;charset=utf-8');
        showToast(trText('Reporte Markdown (.md) guardado.', 'Markdown report (.md) saved.'), 'success', 1800);
      },
    },
    iconSvg('file-text', 13),
    h('span', null, 'MD')
  );

  const saveJsonBtn = h(
    'button',
    {
      type: 'button',
      class: 'vnext-pill-btn',
      'data-uarch-save-json': '1',
      title: trText('Exportar respaldo estructurado JSON del período', 'Export structured JSON snapshot'),
      onClick: () => {
        const payload = {
          exported_at: new Date().toISOString(),
          period: snap.period,
          label: snap.label,
          note: getPeriodNote(snap.period),
          sealed: getSealedSnapshot(snap.period),
          snapshot: snap,
        };
        downloadBlobFile(`apex_archivo_${snap.period}.json`, JSON.stringify(payload, null, 2), 'application/json;charset=utf-8');
        showToast(trText('Archivo JSON exportado.', 'JSON archive exported.'), 'success', 1800);
      },
    },
    iconSvg('download', 13),
    h('span', null, 'JSON')
  );

  const copyBtn = h(
    'button',
    {
      type: 'button',
      class: 'vnext-pill-btn is-accent',
      'data-uarch-copy-png': '1',
      onClick: async () => {
        const dataUrl = renderArchiveCardToPngDataUrl(snap, { privacy });
        if (!dataUrl) return;
        const ok = await callCopyImageToClipboard(dataUrl);
        if (ok) {
          showToast(trText('Captura PNG copiada al portapapeles.', 'PNG snapshot copied to clipboard.'), 'success', 2000);
        } else {
          showToast(trText('No se pudo copiar al portapapeles.', 'Could not copy to clipboard.'), 'error', 2200);
        }
      },
    },
    lucideIcon('sparkles', 14),
    h('span', null, trText('Copiar PNG', 'Copy PNG'))
  );

  const saveBtn = h(
    'button',
    {
      type: 'button',
      class: 'vnext-pill-btn',
      'data-uarch-save-png': '1',
      onClick: async () => {
        const dataUrl = renderArchiveCardToPngDataUrl(snap, { privacy });
        if (!dataUrl) return;
        const fname = `apex_archivo_${snap.period}.png`;
        const res = await callSaveImageFile(dataUrl, fname);
        if (res?.saved) {
          showToast(trText('PNG guardado correctamente.', 'PNG saved successfully.'), 'success', 2200);
        }
      },
    },
    iconSvg('download', 14),
    h('span', null, 'PNG')
  );

  return [sealBtn, saveMdBtn, saveJsonBtn, saveBtn, copyBtn];
}

function shiftYm(ym, delta) {
  const m = String(ym || currentCalendarYm()).match(/^(\d{4})-(\d{2})$/);
  const baseY = m ? Number(m[1]) : new Date().getFullYear();
  const baseM = m ? Number(m[2]) - 1 : new Date().getMonth();
  const dt = new Date(baseY, baseM + delta, 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * Render principal del módulo completo "Archivero" (Año por Año → Mes por Mes).
 */
export function renderArchiveModule(container, params = {}) {
  if (!container) return;

  if (params?.ym && /^\d{4}-\d{2}$/.test(String(params.ym))) {
    _selectedYm = String(params.ym);
    _selectedYear = Number(_selectedYm.slice(0, 4));
    _archiveLevel = 'month';
  } else if (params?.year && Number(params.year) >= 2020) {
    _selectedYear = Number(params.year);
    _archiveLevel = 'year';
  }

  const repaint = () => withPreservedScroll(container, () => {
    clear(container);
    const cs = store.commandState || {};
    const privacy = Boolean(store.privacyMode);
    const fmt = (cents) => (privacy ? '••••••' : formatCents(cents));
    const years = getAvailableYears(cs);
    if (!years.includes(_selectedYear)) _selectedYear = years[0] || new Date().getFullYear();
    const monthNames = getAppLanguage() === 'en' ? MONTH_NAMES_EN : MONTH_NAMES_ES;

    const shell = h('div', { class: 'arch-mod-shell', 'data-archive-module': '1', 'data-archive-level': _archiveLevel });

    // =========================================================================
    // NIVEL 1: TODOS LOS AÑOS (Carpetas anuales)
    // =========================================================================
    if (_archiveLevel === 'years') {
      const head = h(
        'header',
        { class: 'arch-mod-header' },
        h(
          'div',
          { class: 'arch-mod-head-copy' },
          h('span', { class: 'arch-mod-kicker' }, trText('ARCHIVO HISTÓRICO UNIFICADO', 'UNIFIED HISTORICAL ARCHIVE')),
          h('h1', { class: 'arch-mod-title' }, trText('Archivero por Año y Mes', 'Yearly & Monthly Archive')),
          h(
            'p',
            { class: 'arch-mod-subtitle' },
            trText(
              'Entrá a cada archivo anual para ver sus KPIs completos y abrir cualquiera de sus 12 carpetas mensuales.',
              'Open any yearly archive to explore full KPIs and drill into any of its 12 monthly folders.'
            )
          )
        ),
        h(
          'div',
          { class: 'arch-mod-head-actions' },
          h(
            'button',
            {
              type: 'button',
              class: 'vnext-pill-btn',
              'data-archive-vault-docs': '1',
              onClick: () => openVaultDocsStandaloneModal(),
            },
            lucideIcon('lock', 14),
            h('span', null, trText('Bóveda de documentos', 'Document vault'))
          )
        )
      );

      const yearGrid = h(
        'div',
        { class: 'arch-years-grid', 'data-archive-years-grid': '1' },
        ...years.map((yr) => {
          const ySnap = computeUnifiedPeriodSnapshot(cs, String(yr));
          let activeMonths = 0;
          for (let mo = 1; mo <= 12; mo += 1) {
            const mSnap = computeUnifiedPeriodSnapshot(cs, `${yr}-${String(mo).padStart(2, '0')}`);
            if (mSnap.hasAnyActivity) activeMonths += 1;
          }
          return h(
            'button',
            {
              type: 'button',
              class: 'arch-year-folder-card',
              'data-archive-year-card': String(yr),
              onClick: () => {
                _selectedYear = yr;
                _archiveLevel = 'year';
                repaint();
              },
            },
            h(
              'div',
              { class: 'arch-folder-top' },
              h('span', { class: 'arch-folder-ico' }, lucideIcon('folder', 22)),
              h('span', { class: 'arch-folder-pill vnext-num' }, `${activeMonths}/12 ${trText('meses con datos', 'active months')}`)
            ),
            h('h2', { class: 'arch-year-folder-title vnext-num' }, String(yr)),
            h(
              'div',
              { class: 'arch-folder-kpis' },
              h(
                'div',
                { class: 'arch-folder-kpi' },
                h('span', null, trText('Resultado anual', 'Annual net')),
                h('strong', { class: `vnext-num ${ySnap.finance.netCents >= 0 ? 'is-pos' : 'is-neg'}` }, fmt(ySnap.finance.netCents))
              ),
              h(
                'div',
                { class: 'arch-folder-kpi' },
                h('span', null, trText('Obras / Enfoque', 'Media / Focus')),
                h(
                  'strong',
                  { class: 'vnext-num' },
                  `${ySnap.entertainment.completedCount} · ${ySnap.focus.minutes >= 60 ? `${(ySnap.focus.minutes / 60).toFixed(1)}h` : `${ySnap.focus.minutes}m`}`
                )
              )
            ),
            h('span', { class: 'arch-folder-cta' }, trText(`Abrir archivo ${yr} →`, `Open ${yr} archive →`))
          );
        })
      );

      shell.append(head, yearGrid);
    }

    // =========================================================================
    // NIVEL 2: ARCHIVO DEL AÑO (KPIs anuales completos + 12 carpetas mensuales)
    // =========================================================================
    if (_archiveLevel === 'year') {
      const ySnap = computeUnifiedPeriodSnapshot(cs, String(_selectedYear));

      const breadcrumb = h(
        'div',
        { class: 'arch-breadcrumb' },
        h(
          'button',
          {
            type: 'button',
            class: 'arch-crumb-btn',
            'data-archive-back-years': '1',
            onClick: () => {
              _archiveLevel = 'years';
              repaint();
            },
          },
          lucideIcon('chevron-left', 14),
          h('span', null, trText('Todos los años', 'All years'))
        ),
        h('span', { class: 'arch-crumb-sep' }, '/'),
        h('strong', { class: 'arch-crumb-cur vnext-num' }, String(_selectedYear))
      );

      const yearHead = h(
        'header',
        { class: 'arch-mod-header' },
        h(
          'div',
          { class: 'arch-mod-head-copy' },
          breadcrumb,
          h('h1', { class: 'arch-mod-title vnext-num' }, `${trText('Archivo Anual', 'Annual Archive')} ${_selectedYear}`)
        ),
        h(
          'div',
          { class: 'arch-mod-head-actions' },
          h(
            'div',
            { class: 'arch-nav-arrows' },
            h(
              'button',
              {
                type: 'button',
                class: 'vnext-pill-btn',
                onClick: () => {
                  _selectedYear -= 1;
                  repaint();
                },
              },
              lucideIcon('chevron-left', 14),
              String(_selectedYear - 1)
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'vnext-pill-btn',
                onClick: () => {
                  _selectedYear += 1;
                  repaint();
                },
              },
              String(_selectedYear + 1),
              lucideIcon('chevron-right', 14)
            )
          ),
          ...buildExportButtons(ySnap, privacy, repaint)
        )
      );

      // Precalcular los 12 snapshots mensuales para el gráfico comparativo anual + carpetas
      const monthlySnaps = monthNames.map((mName, idx) => {
        const ym = `${_selectedYear}-${String(idx + 1).padStart(2, '0')}`;
        return { mName, ym, snap: computeUnifiedPeriodSnapshot(cs, ym) };
      });
      const maxBarCents = Math.max(
        1,
        ...monthlySnaps.map((m) => Math.max(m.snap.finance.incomeCents, m.snap.finance.expenseCents))
      );

      const annualChartSection = h(
        'section',
        { class: 'arch-detail-card arch-annual-chart-card', 'data-archive-annual-chart': '1' },
        h(
          'div',
          { class: 'arch-section-head', style: { marginBottom: '12px' } },
          h('h3', { style: { margin: '0' } }, trText(`Evolución mensual ${_selectedYear} (Ingresos vs. Gastos)`, `${_selectedYear} Monthly Flow (Income vs. Spend)`)),
          h(
            'div',
            { class: 'arch-chart-legend' },
            h('span', { class: 'arch-legend-item' }, h('i', { class: 'arch-legend-dot is-inc' }), trText('Ingresos', 'Income')),
            h('span', { class: 'arch-legend-item' }, h('i', { class: 'arch-legend-dot is-exp' }), trText('Gastos', 'Spend'))
          )
        ),
        h(
          'div',
          { class: 'arch-annual-bars' },
          ...monthlySnaps.map(({ mName, ym, snap: mSnap }) => {
            const incPct = mSnap.finance.incomeCents > 0 ? Math.max(6, Math.round((mSnap.finance.incomeCents / maxBarCents) * 100)) : 2;
            const expPct = mSnap.finance.expenseCents > 0 ? Math.max(6, Math.round((mSnap.finance.expenseCents / maxBarCents) * 100)) : 2;
            const isCur = ym === currentCalendarYm();
            return h(
              'button',
              {
                type: 'button',
                class: `arch-annual-bar-col${isCur ? ' is-current' : ''}`,
                title: `${mName}: +${fmt(mSnap.finance.incomeCents)} / -${fmt(mSnap.finance.expenseCents)}`,
                onClick: () => {
                  _selectedYm = ym;
                  _archiveLevel = 'month';
                  repaint();
                },
              },
              h(
                'div',
                { class: 'arch-annual-bar-pair' },
                h('span', { class: 'arch-bar-inc', style: { height: `${incPct}%`, opacity: mSnap.finance.incomeCents > 0 ? '1' : '0.2' } }),
                h('span', { class: 'arch-bar-exp', style: { height: `${expPct}%`, opacity: mSnap.finance.expenseCents > 0 ? '1' : '0.2' } })
              ),
              h('span', { class: 'arch-annual-bar-lbl' }, mName.slice(0, 3))
            );
          })
        )
      );

      const kpiStrip = h(
        'div',
        { class: 'arch-kpi-grid' },
        h(
          'article',
          { class: 'arch-kpi-card' },
          h('span', { class: 'arch-kpi-kicker' }, trText('BALANCE ANUAL', 'ANNUAL NET')),
          h('strong', { class: `arch-kpi-val vnext-num ${ySnap.finance.netCents >= 0 ? 'is-pos' : 'is-neg'}` }, fmt(ySnap.finance.netCents)),
          h('span', { class: 'arch-kpi-sub vnext-num' }, `${trText('Ingresos', 'Income')}: ${fmt(ySnap.finance.incomeCents)} · ${trText('Gastos', 'Spend')}: ${fmt(ySnap.finance.expenseCents)}`)
        ),
        h(
          'article',
          { class: 'arch-kpi-card' },
          h('span', { class: 'arch-kpi-kicker' }, trText('TASA DE AHORRO', 'SAVINGS RATE')),
          h('strong', { class: 'arch-kpi-val vnext-num' }, privacy ? '••%' : `${ySnap.finance.savingsRate}%`),
          h('span', { class: 'arch-kpi-sub vnext-num' }, `${ySnap.finance.txCount} ${trText('movimientos registrados', 'logged movements')}`)
        ),
        h(
          'article',
          { class: 'arch-kpi-card' },
          h('span', { class: 'arch-kpi-kicker' }, trText('ENTRETENIMIENTO', 'ENTERTAINMENT')),
          h('strong', { class: 'arch-kpi-val vnext-num' }, `${ySnap.entertainment.completedCount} ${trText('obras', 'titles')}`),
          h('span', { class: 'arch-kpi-sub vnext-num' }, `${ySnap.entertainment.unitsConsumed} ${trText('ep/sesiones', 'ep/sessions')} · ${ySnap.entertainment.matchesPlayed} ${trText('partidas', 'matches')}`)
        ),
        h(
          'article',
          { class: 'arch-kpi-card' },
          h('span', { class: 'arch-kpi-kicker' }, trText('HÁBITOS & ENFOQUE', 'HABITS & FOCUS')),
          h('strong', { class: 'arch-kpi-val vnext-num' }, `${ySnap.habits.consistencyPct}% · ${ySnap.focus.minutes >= 60 ? `${(ySnap.focus.minutes / 60).toFixed(1)}h` : `${ySnap.focus.minutes}m`}`),
          h('span', { class: 'arch-kpi-sub vnext-num' }, `${ySnap.habits.checkins} ${trText('hábitos', 'check-ins')} · ${ySnap.habits.tasksCompleted} ${trText('tareas', 'tasks')}`)
        ),
        h(
          'article',
          { class: 'arch-kpi-card' },
          h('span', { class: 'arch-kpi-kicker' }, trText('STRATA & WIKI', 'STRATA & WIKI')),
          h('strong', { class: 'arch-kpi-val vnext-num' }, `${ySnap.strata.words.toLocaleString('es-AR')} ${trText('pal.', 'words')}`),
          h('span', { class: 'arch-kpi-sub vnext-num' }, `${ySnap.strata.wikiEntriesCount} ${trText('fichas Wiki editadas', 'Wiki entries updated')}`)
        ),
        h(
          'article',
          { class: 'arch-kpi-card' },
          h('span', { class: 'arch-kpi-kicker' }, trText('USO DE APEX', 'APEX USAGE')),
          h('strong', { class: 'arch-kpi-val vnext-num' }, formatDurationHuman(ySnap.usage.totalSeconds)),
          h('span', { class: 'arch-kpi-sub' }, trText('Tiempo activo acumulado en el año', 'Cumulative active time this year'))
        )
      );

      // 12 carpetas mensuales del año
      const monthsGrid = h(
        'section',
        { class: 'arch-section-block' },
        h(
          'div',
          { class: 'arch-section-head' },
          h('h2', null, `${trText('Carpetas mensuales de', 'Monthly folders for')} ${_selectedYear}`),
          h('span', { class: 'arch-section-hint' }, trText('Hacé clic en cualquier mes para abrir su archivo completo.', 'Click any month to inspect its detailed archive.'))
        ),
        h(
          'div',
          { class: 'arch-months-grid', 'data-archive-months-grid': '1' },
          ...monthNames.map((mName, idx) => {
            const ym = `${_selectedYear}-${String(idx + 1).padStart(2, '0')}`;
            const mSnap = computeUnifiedPeriodSnapshot(cs, ym);
            const isCurrent = ym === currentCalendarYm();
            return h(
              'button',
              {
                type: 'button',
                class: `arch-month-folder-card${mSnap.hasAnyActivity ? ' has-data' : ''}${isCurrent ? ' is-current' : ''}`,
                'data-archive-month-card': ym,
                onClick: () => {
                  _selectedYm = ym;
                  _archiveLevel = 'month';
                  repaint();
                },
              },
              h(
                'div',
                { class: 'arch-month-folder-top' },
                h('strong', null, mName),
                isCurrent ? h('span', { class: 'arch-now-badge' }, trText('Actual', 'Now')) : null
              ),
              h(
                'strong',
                { class: `arch-month-net vnext-num ${mSnap.finance.netCents >= 0 ? 'is-pos' : 'is-neg'}` },
                mSnap.finance.txCount > 0 ? fmt(mSnap.finance.netCents) : '—'
              ),
              h(
                'div',
                { class: 'arch-month-mini-row vnext-num' },
                h('span', null, `${mSnap.finance.txCount} mov.`),
                h('span', null, `${mSnap.entertainment.completedCount} obras`),
                h('span', null, `${mSnap.habits.checkins + mSnap.habits.tasksCompleted} log`)
              )
            );
          })
        )
      );

      // Top categorías del año + Podio cultural
      const detailsRow = h(
        'div',
        { class: 'arch-detail-two-col' },
        h(
          'section',
          { class: 'arch-detail-card' },
          h('h3', null, trText('Top categorías de gasto del año', 'Top spending categories of the year')),
          ySnap.finance.topCategories.length > 0
            ? h(
                'div',
                { class: 'arch-cat-bars' },
                ...ySnap.finance.topCategories.map((cat) =>
                  h(
                    'div',
                    { class: 'arch-cat-row' },
                    h('div', { class: 'arch-cat-meta' }, h('span', null, cat.name), h('strong', { class: 'vnext-num' }, `${fmt(cat.totalCents)} · ${cat.pct}%`)),
                    h('div', { class: 'arch-cat-track' }, h('span', { class: 'arch-cat-fill', style: { width: `${Math.min(100, cat.pct)}%` } }))
                  )
                )
              )
            : h('p', { class: 'arch-empty-note' }, trText('Sin gastos registrados en este año.', 'No expenses logged in this year.'))
        ),
        h(
          'section',
          { class: 'arch-detail-card' },
          h('h3', null, trText('Obras destacadas terminadas', 'Top completed titles')),
          ySnap.entertainment.completedList.length > 0
            ? h(
                'div',
                { class: 'arch-list-rows' },
                ...ySnap.entertainment.completedList.slice(0, 6).map((m, i) =>
                  h(
                    'div',
                    { class: 'arch-list-row' },
                    h('span', { class: 'arch-list-rank vnext-num' }, `#${i + 1}`),
                    h('strong', { class: 'arch-list-title' }, m.title),
                    m.rating > 0 ? h('span', { class: 'arch-list-badge vnext-num' }, `★ ${m.rating.toFixed(1)}`) : null
                  )
                )
              )
            : h('p', { class: 'arch-empty-note' }, trText('Todavía no hay obras marcadas como terminadas en este año.', 'No completed titles recorded in this year yet.'))
        )
      );

      shell.append(yearHead, kpiStrip, annualChartSection, monthsGrid, detailsRow);
    }

    // =========================================================================
    // NIVEL 3: ARCHIVO MENSUAL DETALLADO (Finanzas + Cuentas + Entretenimiento + Crecimiento)
    // =========================================================================
    if (_archiveLevel === 'month') {
      const mSnap = computeUnifiedPeriodSnapshot(cs, _selectedYm);
      const yrNum = Number(_selectedYm.slice(0, 4)) || _selectedYear;

      const breadcrumb = h(
        'div',
        { class: 'arch-breadcrumb' },
        h(
          'button',
          {
            type: 'button',
            class: 'arch-crumb-btn',
            onClick: () => {
              _archiveLevel = 'years';
              repaint();
            },
          },
          trText('Todos los años', 'All years')
        ),
        h('span', { class: 'arch-crumb-sep' }, '/'),
        h(
          'button',
          {
            type: 'button',
            class: 'arch-crumb-btn vnext-num',
            'data-archive-back-year': '1',
            onClick: () => {
              _selectedYear = yrNum;
              _archiveLevel = 'year';
              repaint();
            },
          },
          String(yrNum)
        ),
        h('span', { class: 'arch-crumb-sep' }, '/'),
        h('strong', { class: 'arch-crumb-cur' }, formatYmLabel(_selectedYm))
      );

      const monthHead = h(
        'header',
        { class: 'arch-mod-header' },
        h(
          'div',
          { class: 'arch-mod-head-copy' },
          breadcrumb,
          h('h1', { class: 'arch-mod-title' }, formatYmLabel(_selectedYm))
        ),
        h(
          'div',
          { class: 'arch-mod-head-actions' },
          h(
            'div',
            { class: 'arch-nav-arrows' },
            h(
              'button',
              {
                type: 'button',
                class: 'vnext-pill-btn',
                onClick: () => {
                  _selectedYm = shiftYm(_selectedYm, -1);
                  _selectedYear = Number(_selectedYm.slice(0, 4));
                  repaint();
                },
              },
              lucideIcon('chevron-left', 14),
              trText('Mes ant.', 'Prev')
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'vnext-pill-btn',
                onClick: () => {
                  _selectedYm = shiftYm(_selectedYm, 1);
                  _selectedYear = Number(_selectedYm.slice(0, 4));
                  repaint();
                },
              },
              trText('Mes sig.', 'Next'),
              lucideIcon('chevron-right', 14)
            ),
            _selectedYm !== currentCalendarYm()
              ? h(
                  'button',
                  {
                    type: 'button',
                    class: 'vnext-pill-btn',
                    'data-archive-jump-today': '1',
                    onClick: () => {
                      _selectedYm = currentCalendarYm();
                      _selectedYear = Number(_selectedYm.slice(0, 4));
                      repaint();
                    },
                  },
                  trText('Mes actual', 'Current month')
                )
              : null
          ),
          ...buildExportButtons(mSnap, privacy, repaint)
        )
      );

      // Pestañas limpias de visualización del mes + Bitácora personal editable
      const monthFilterTabs = h(
        'div',
        { class: 'arch-month-view-tabs', role: 'tablist', 'data-archive-month-tabs': '1' },
        ...[
          { id: 'all', label: trText('Resumen completo', 'Full summary') },
          { id: 'finance', label: trText('Finanzas', 'Finance') },
          { id: 'entertainment', label: trText('Entretenimiento', 'Entertainment') },
          { id: 'journal', label: trText('Bitácora y notas', 'Monthly journal') },
        ].map((tb) =>
          h(
            'button',
            {
              type: 'button',
              role: 'tab',
              class: `media-watched-pill${_monthFilterTab === tb.id ? ' active' : ''}`,
              onClick: () => {
                _monthFilterTab = tb.id;
                repaint();
              },
            },
            tb.label
          )
        )
      );

      // KPIs del mes
      const kpiStrip = h(
        'div',
        { class: 'arch-kpi-grid' },
        h(
          'article',
          { class: 'arch-kpi-card' },
          h('span', { class: 'arch-kpi-kicker' }, trText('SALDO INICIAL DEL MES', 'MONTH OPENING')),
          h('strong', { class: 'arch-kpi-val vnext-num' }, fmt(mSnap.finance.openingTotalCents)),
          h('span', { class: 'arch-kpi-sub' }, trText('Arrastre del cierre anterior', 'Carried over from prior month'))
        ),
        h(
          'article',
          { class: 'arch-kpi-card' },
          h('span', { class: 'arch-kpi-kicker' }, trText('RESULTADO DEL MES', 'MONTHLY NET')),
          h('strong', { class: `arch-kpi-val vnext-num ${mSnap.finance.netCents >= 0 ? 'is-pos' : 'is-neg'}` }, fmt(mSnap.finance.netCents)),
          h('span', { class: 'arch-kpi-sub vnext-num' }, `${trText('Ing.', 'Inc.')} ${fmt(mSnap.finance.incomeCents)} · ${trText('Gast.', 'Exp.')} ${fmt(mSnap.finance.expenseCents)}`)
        ),
        h(
          'article',
          { class: 'arch-kpi-card' },
          h('span', { class: 'arch-kpi-kicker' }, trText('SALDO DE CIERRE', 'CLOSING BALANCE')),
          h('strong', { class: 'arch-kpi-val vnext-num' }, fmt(mSnap.finance.closingTotalCents)),
          h('span', { class: 'arch-kpi-sub vnext-num' }, `${trText('Ahorro:', 'Savings:')} ${privacy ? '••%' : `${mSnap.finance.savingsRate}%`} · ${mSnap.finance.txCount} mov.`)
        ),
        h(
          'article',
          { class: 'arch-kpi-card' },
          h('span', { class: 'arch-kpi-kicker' }, trText('ENTRETENIMIENTO', 'ENTERTAINMENT')),
          h('strong', { class: 'arch-kpi-val vnext-num' }, `${mSnap.entertainment.completedCount} ${trText('terminadas', 'done')}`),
          h('span', { class: 'arch-kpi-sub vnext-num' }, `${mSnap.entertainment.unitsConsumed} ${trText('ep/sesiones', 'ep/sessions')} · ${mSnap.entertainment.matchesPlayed} ${trText('partidas', 'matches')}`)
        ),
        h(
          'article',
          { class: 'arch-kpi-card' },
          h('span', { class: 'arch-kpi-kicker' }, trText('DESARROLLO & ENFOQUE', 'GROWTH & FOCUS')),
          h('strong', { class: 'arch-kpi-val vnext-num' }, `${mSnap.habits.consistencyPct}% · ${mSnap.focus.minutes}m`),
          h('span', { class: 'arch-kpi-sub vnext-num' }, `${mSnap.habits.checkins} ${trText('hábitos', 'habits')} · ${mSnap.habits.tasksCompleted} ${trText('tareas', 'tasks')}`)
        ),
        h(
          'article',
          { class: 'arch-kpi-card' },
          h('span', { class: 'arch-kpi-kicker' }, trText('STRATA & USO', 'STRATA & USAGE')),
          h('strong', { class: 'arch-kpi-val vnext-num' }, `${mSnap.strata.words.toLocaleString('es-AR')} pal.`),
          h('span', { class: 'arch-kpi-sub vnext-num' }, `${trText('Tiempo en Apex:', 'Apex time:')} ${formatDurationHuman(mSnap.usage.totalSeconds)}`)
        )
      );

      // Desglose por tarjeta/cuenta (Saldo inicial -> Cierre) + Top categorías
      const finDetailGrid = h(
        'div',
        { class: 'arch-detail-two-col' },
        h(
          'section',
          { class: 'arch-detail-card' },
          h('h3', null, trText('Arrastre por tarjeta / cuenta', 'Per-account opening → closing')),
          mSnap.finance.accountBreakdown.length > 0
            ? h(
                'div',
                { class: 'arch-list-rows' },
                ...mSnap.finance.accountBreakdown.map((acc) =>
                  h(
                    'div',
                    { class: 'arch-account-row' },
                    h(
                      'div',
                      { class: 'arch-account-name' },
                      h('span', { class: 'arch-acc-dot', style: { background: acc.color } }),
                      h('strong', null, acc.name)
                    ),
                    h(
                      'div',
                      { class: 'arch-account-nums vnext-num' },
                      h('span', { class: 'arch-acc-open' }, `${trText('Inicial:', 'Open:')} ${fmt(acc.openingCents)}`),
                      h('span', { class: 'arch-acc-arrow' }, '→'),
                      h('strong', { class: 'arch-acc-close' }, `${trText('Cierre:', 'Close:')} ${fmt(acc.closingCents)}`)
                    )
                  )
                )
              )
            : h('p', { class: 'arch-empty-note' }, trText('Sin cuentas configuradas.', 'No accounts configured.'))
        ),
        h(
          'section',
          { class: 'arch-detail-card' },
          h('h3', null, trText('Top categorías de gasto del mes', 'Top spending categories')),
          mSnap.finance.topCategories.length > 0
            ? h(
                'div',
                { class: 'arch-cat-bars' },
                ...mSnap.finance.topCategories.map((cat) =>
                  h(
                    'div',
                    { class: 'arch-cat-row' },
                    h('div', { class: 'arch-cat-meta' }, h('span', null, cat.name), h('strong', { class: 'vnext-num' }, `${fmt(cat.totalCents)} · ${cat.pct}%`)),
                    h('div', { class: 'arch-cat-track' }, h('span', { class: 'arch-cat-fill', style: { width: `${Math.min(100, cat.pct)}%` } }))
                  )
                )
              )
            : h('p', { class: 'arch-empty-note' }, trText('Sin gastos registrados este mes.', 'No expenses logged this month.'))
        )
      );

      // Movimientos destacados + Entretenimiento visto este mes
      const actDetailGrid = h(
        'div',
        { class: 'arch-detail-two-col' },
        h(
          'section',
          { class: 'arch-detail-card' },
          h('h3', null, trText('Movimientos destacados del mes', 'Notable movements')),
          mSnap.finance.topTransactions.length > 0
            ? h(
                'div',
                { class: 'arch-list-rows' },
                ...mSnap.finance.topTransactions.map((tx) =>
                  h(
                    'div',
                    { class: 'arch-list-row' },
                    h('span', { class: 'arch-list-date vnext-num' }, tx.date.slice(5)),
                    h('strong', { class: 'arch-list-title' }, tx.concept),
                    h('span', { class: `arch-list-amt vnext-num ${tx.kind === 'income' ? 'is-pos' : 'is-neg'}` }, `${tx.kind === 'income' ? '+' : '-'}${fmt(tx.amountCents)}`)
                  )
                )
              )
            : h('p', { class: 'arch-empty-note' }, trText('Sin movimientos en este mes.', 'No movements in this month.'))
        ),
        h(
          'section',
          { class: 'arch-detail-card' },
          h('h3', null, trText('Series y obras vistas en el mes', 'Series & titles watched this month')),
          mSnap.entertainment.watchedSeries.length > 0 || mSnap.entertainment.completedList.length > 0
            ? h(
                'div',
                { class: 'arch-list-rows' },
                ...mSnap.entertainment.watchedSeries.map((s) =>
                  h(
                    'div',
                    { class: 'arch-list-row' },
                    h('strong', { class: 'arch-list-title' }, s.title),
                    s.platform ? h('span', { class: 'arch-list-pill' }, s.platform) : null,
                    h('span', { class: 'arch-list-badge vnext-num' }, `+${s.amount} ep`)
                  )
                ),
                ...mSnap.entertainment.completedList.map((m) =>
                  h(
                    'div',
                    { class: 'arch-list-row' },
                    h('strong', { class: 'arch-list-title' }, `✓ ${m.title}`),
                    m.rating > 0 ? h('span', { class: 'arch-list-badge vnext-num' }, `★ ${m.rating.toFixed(1)}`) : null
                  )
                )
              )
            : h('p', { class: 'arch-empty-note' }, trText('Sin registros de entretenimiento con fecha en este mes.', 'No dated entertainment activity in this month.'))
        )
      );

      const curNoteText = getPeriodNote(_selectedYm);
      const sealedMeta = getSealedSnapshot(_selectedYm);
      const noteArea = h(
        'textarea',
        {
          class: 'input arch-journal-textarea',
          rows: '4',
          'data-archive-note-input': _selectedYm,
          placeholder: trText(
            'Escribí tus reflexiones, hitos, aprendizajes o resumen personal de este mes… (se incluye al guardar .MD y .JSON)',
            'Write your highlights, lessons learned, or personal reflections for this month… (included in .MD and .JSON exports)'
          ),
        },
        curNoteText
      );
      const journalCard = h(
        'section',
        { class: 'arch-detail-card arch-journal-card', 'data-archive-journal': '1' },
        h(
          'div',
          { class: 'arch-section-head', style: { marginBottom: '8px' } },
          h('h3', { style: { margin: '0' } }, trText('Bitácora y memoria del mes', 'Monthly journal & memory')),
          h(
            'div',
            { style: { display: 'inline-flex', alignItems: 'center', gap: '8px' } },
            sealedMeta ? h('span', { class: 'code-pill' }, trText(`✓ Sellado ${sealedMeta.sealedAt}`, `✓ Sealed ${sealedMeta.sealedAt}`)) : null,
            h(
              'button',
              {
                type: 'button',
                class: 'btn btn-primary btn-xs',
                'data-archive-note-save': '1',
                onClick: () => {
                  setPeriodNote(_selectedYm, noteArea.value);
                  showToast(trText('Bitácora del mes guardada.', 'Monthly note saved.'), 'success', 1600);
                },
              },
              trText('Guardar nota', 'Save note')
            )
          )
        ),
        noteArea
      );

      const blocks = [monthHead, monthFilterTabs, kpiStrip];
      if (_monthFilterTab === 'all' || _monthFilterTab === 'finance') blocks.push(finDetailGrid);
      if (_monthFilterTab === 'all' || _monthFilterTab === 'finance' || _monthFilterTab === 'entertainment') blocks.push(actDetailGrid);
      if (_monthFilterTab === 'all' || _monthFilterTab === 'journal') blocks.push(journalCard);

      shell.append(...blocks);
    }

    container.appendChild(h('div', { class: 'view-scroll arch-mod-scroll' }, shell));
    window.requestAnimationFrame(() => {
      if (typeof window.__aegisAnimateCategorySwap === 'function') {
        window.__aegisAnimateCategorySwap(shell);
      }
    });
  });

  repaint();
}

/**
 * Compatibilidad: cualquier botón que antes abría el modal ahora navega al módulo dedicado Archivero.
 */
export function openUnifiedArchiveModal(opts = {}) {
  if (typeof window.__aegisNavigateToApp === 'function') {
    window.__aegisNavigateToApp('archive', 'archive-years', opts || {});
  }
}

export function closeUnifiedArchiveModal() {
  // No-op: Archivero ahora es un módulo completo dedicado
}
