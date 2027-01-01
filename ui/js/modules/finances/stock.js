/**
 * APEX vNext — Finanzas: Despensa y Stock v2
 * - 3 sub-vistas limpias: Consumibles y Despensa | Colección y Ocio | Bienes Durables.
 * - KPIs y Gráficos 100% dinámicos según sub-vista + categoría seleccionada, con panel de gráficos
 *   visible arriba y ocultable en 1 clic (`Ver gráficos / Ocultar gráficos`).
 * - Conmutador Tarjetas | Lista compacta (cápsulas vNext), ordenamiento en píldoras y paginación.
 * - Fix reposición por nivel % (recargar al 100% o sumar envase cerrado +1).
 * - Conexión bidireccional real con Entretenimiento (`media_tracker`).
 * - Bienes Durables con valuación anti-nominalidad (USD | IPC | Manual + multiplicador estado),
 *   seguros, mantenimiento, garantía, adjuntos locales, préstamo, meta de reemplazo y Dar de baja.
 * - Cero bordes duros 1px, cero clip-path, cero <select> nativos y cero innerHTML.
 */

import { clear, h } from '../../dom.js';
import { dispatchAction, formatCents, getAppLanguage, store } from '../../state.js';
import { callCopyToClipboard, callOpenStockAttachment, callOpenVaultDocFile, callPickStockAttachment } from '../../bridge-client.js';
import {
  buildVaultDocumentsSubView,
  getVaultDocsLinkedToStock,
  getVaultDocuments,
  openVaultDocModal,
} from './vault-docs.js';
import { closeModal, openModal } from '../../components/modal.js';
import { showToast } from '../../components/toast.js';
import { lucideIcon } from '../../components/capsule-list.js';
import { lottieIcon } from '../../components/lottie-icon.js';
import { buildHelpQBtn } from './explain.js';
import { getFinanceMotionState, makeAreaGrad, mountEChartCanvas } from './echarts-bridge.js';
import { getFriendContacts } from '../contacts.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const trText = (es, en) => (getAppLanguage() === 'en' ? en : es);

export const DEFAULT_STOCK_CATEGORIES_BY_KIND = Object.freeze({
  consumable: [
    'Comida / Despensa',
    'Frescos / Heladera',
    'Bebidas / Infusiones',
    'Limpieza',
    'Higiene',
    'Otros',
  ],
  collection: [
    'Libros',
    'Mangas / Cómics',
    'Juegos de mesa',
    'Videojuegos físicos',
    'Coleccionables',
  ],
  durable: [
    'Tecnología / PC',
    'Electrodomésticos',
    'Muebles',
    'Vehículos',
    'Herramientas',
    'Otros bienes',
  ],
  clothing: [
    'Remera / Camisa',
    'Pantalón / Short',
    'Abrigo / Campera',
    'Calzado',
    'Traje / Formal',
    'Accesorios',
  ],
});

export const DEFAULT_STOCK_CATEGORIES = DEFAULT_STOCK_CATEGORIES_BY_KIND.consumable;

const EXPENSE_CATEGORIES_QUICK = Object.freeze([
  { id: 'survival', labelEs: 'Alimentación / Hogar', labelEn: 'Food / Home' },
  { id: 'general', labelEs: 'Compras generales', labelEn: 'General shopping' },
  { id: 'leisure', labelEs: 'Ocio / Cultura', labelEn: 'Leisure / Culture' },
  { id: 'study', labelEs: 'Estudio', labelEn: 'Study' },
]);

const COLLECTION_CONDITIONS = Object.freeze([
  { id: 'sealed', labelEs: 'Sellado', labelEn: 'Sealed' },
  { id: 'like_new', labelEs: 'Como nuevo', labelEn: 'Like new' },
  { id: 'good', labelEs: 'Bueno', labelEn: 'Good' },
  { id: 'used', labelEs: 'Usado', labelEn: 'Used' },
]);

const DURABLE_CONDITIONS = Object.freeze([
  { id: 'new', labelEs: 'Nuevo', labelEn: 'New', mult: 1.0 },
  { id: 'excellent', labelEs: 'Excelente', labelEn: 'Excellent', mult: 0.85 },
  { id: 'good', labelEs: 'Bueno', labelEn: 'Good', mult: 0.7 },
  { id: 'worn', labelEs: 'Desgastado', labelEn: 'Worn', mult: 0.5 },
]);

const CLOTHING_CONDITIONS = Object.freeze([
  { id: 'new', labelEs: 'Nuevo', labelEn: 'New', mult: 1.0 },
  { id: 'regular', labelEs: 'Uso habitual', labelEn: 'Regular use', mult: 0.75 },
  { id: 'worn', labelEs: 'Gastado', labelEn: 'Worn', mult: 0.45 },
  { id: 'donate_sell', labelEs: 'Para donar/vender', labelEn: 'To donate/sell', mult: 0.35 },
]);

const CLOTHING_SEASONS = Object.freeze([
  { id: 'summer', labelEs: 'Verano', labelEn: 'Summer' },
  { id: 'winter', labelEs: 'Invierno', labelEn: 'Winter' },
  { id: 'mid_season', labelEs: 'Media estación', labelEn: 'Mid-season' },
  { id: 'all_year', labelEs: 'Todo el año', labelEn: 'All year' },
]);

const VALUATION_MULTS = Object.freeze([
  { mult: 1.0, labelEs: 'Reposición 100%', labelEn: 'Replacement 100%' },
  { mult: 0.85, labelEs: 'Excelente 85%', labelEn: 'Excellent 85%' },
  { mult: 0.7, labelEs: 'Bueno 70%', labelEn: 'Good 70%' },
  { mult: 0.5, labelEs: 'Desgastado 50%', labelEn: 'Worn 50%' },
]);

const MAINTENANCE_KINDS = Object.freeze([
  { id: 'service', labelEs: 'Service', labelEn: 'Service' },
  { id: 'patente', labelEs: 'Patente / Imp.', labelEn: 'Tax / Reg.' },
  { id: 'reparacion', labelEs: 'Reparación', labelEn: 'Repair' },
  { id: 'repuestos', labelEs: 'Repuestos', labelEn: 'Parts' },
  { id: 'upgrade', labelEs: 'Upgrade', labelEn: 'Upgrade' },
  { id: 'otro', labelEs: 'Otro', labelEn: 'Other' },
]);

const CATEGORY_COLORS = Object.freeze([
  '#34D399',
  '#38BDF8',
  '#F5B544',
  '#A78BFA',
  '#FB7185',
  '#2DD4BF',
  '#F97316',
  '#818CF8',
]);

// Estado UI persistente entre re-renders
let _activeSubKind = 'consumable'; // 'consumable' | 'collection' | 'durable'
let _activeCatFilter = 'all'; // 'all' | '__lent__' | categoryName
let _searchQuery = '';
let _sortBy = 'value_desc'; // 'name' | 'value_desc' | 'level_asc' | 'expiry'
let _cardsPageLimit = 12;
const _sliderDebounceTimers = new Map();

function loadBoolPref(key, defVal) {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === '1') return true;
    if (raw === '0') return false;
  } catch (_) {}
  return defVal;
}

function saveBoolPref(key, val) {
  try {
    window.localStorage.setItem(key, val ? '1' : '0');
  } catch (_) {}
}

function loadViewMode() {
  try {
    const v = window.localStorage.getItem('apex_stock_view_mode');
    if (v === 'list' || v === 'cards') return v;
  } catch (_) {}
  return 'cards';
}

function saveViewMode(mode) {
  try {
    window.localStorage.setItem('apex_stock_view_mode', mode);
  } catch (_) {}
}

let _showCharts = loadBoolPref('apex_stock_show_charts', true);
let _viewMode = loadViewMode();

function safeNum(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function daysBetweenIso(fromIso, toIso) {
  if (!fromIso || !toIso || !/^\d{4}-\d{2}-\d{2}/.test(String(fromIso)) || !/^\d{4}-\d{2}-\d{2}/.test(String(toIso))) return null;
  const a = new Date(`${String(fromIso).slice(0, 10)}T00:00:00`).getTime();
  const b = new Date(`${String(toIso).slice(0, 10)}T00:00:00`).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.round((b - a) / 86400000);
}

function daysUntilIso(isoDate) {
  return daysBetweenIso(todayIso(), isoDate);
}

function parseCssColorToRgb(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  if (s.startsWith('#')) {
    let hex = s.slice(1);
    if (hex.length === 3) hex = hex.split('').map((c) => c + c).join('');
    if (hex.length >= 6) {
      const n = parseInt(hex.slice(0, 6), 16);
      if (Number.isFinite(n)) return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    }
  }
  const m = s.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
  return null;
}

function rgbToHex(rgb) {
  if (!rgb) return '#7C3AED';
  return '#' + rgb.map((c) => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, '0')).join('');
}

function relativeLuminance([r, g, b]) {
  const conv = (v) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * conv(r) + 0.7152 * conv(g) + 0.0722 * conv(b);
}

function resolveLiveThemePalette() {
  const cs = typeof document !== 'undefined' && document.body ? getComputedStyle(document.body) : null;
  const readVar = (name, fb = '') => (cs ? cs.getPropertyValue(name).trim() || fb : fb);

  const bg0 = readVar('--bg-0', readVar('--bg-void', '#0B0C10'));
  const bg1 = readVar('--bg-1', readVar('--bg-surface', '#12141A'));
  const bg2 = readVar('--bg-2', readVar('--bg-elevated', '#191C24'));
  const text1 = readVar('--text-1', readVar('--text-primary', '#F2F4F8'));
  const text2 = readVar('--text-2', readVar('--text-secondary', '#A7AEBF'));

  const bgRgb = parseCssColorToRgb(bg0) || [11, 12, 16];
  const isLight = relativeLuminance(bgRgb) > 0.42;

  const rawAccent =
    readVar('--vnext-accent') ||
    readVar('--accent-primary') ||
    readVar('--accent-purple') ||
    (isLight ? '#2F6F5E' : '#8B5CF6');

  let accentRgb = parseCssColorToRgb(rawAccent);
  if (!accentRgb || (Math.max(...accentRgb) - Math.min(...accentRgb) < 16 && relativeLuminance(accentRgb) > 0.7)) {
    accentRgb =
      parseCssColorToRgb(readVar('--accent-purple') || readVar('--accent-cyan') || '') ||
      (isLight ? [47, 111, 94] : [139, 92, 246]);
  }

  const accentHex = rgbToHex(accentRgb);
  const accLum = relativeLuminance(accentRgb);
  const accentInk = accLum > 0.36 ? '#0A0D12' : '#FFFFFF';
  const accentMutedInk = accLum > 0.36 ? 'rgba(10, 13, 18, 0.76)' : 'rgba(255, 255, 255, 0.82)';
  const accentStrong = rgbToHex(
    accentRgb.map((c) => (accLum > 0.36 ? c * 0.78 : Math.min(255, c * 0.72 + 12)))
  );

  return {
    isLight,
    bg0,
    bg1,
    bg2,
    text1,
    text2,
    accentHex,
    accentStrong,
    accentInk,
    accentMutedInk,
    okHex: isLight ? '#059669' : '#34D399',
    warnHex: isLight ? '#D97706' : '#F5B544',
    critHex: isLight ? '#DC2626' : '#FB7185',
    splitInk: isLight ? 'rgba(27,34,32,0.09)' : 'rgba(255,255,255,0.07)',
  };
}

// ----------------------------------------------------------------------------
// Cotizaciones activas USD / IPC para valuación anti-nominalidad
// ----------------------------------------------------------------------------

export function resolveActiveUsdRates(tr, marketState = null) {
  const fallback = safeNum(tr?.usd_rate, 1200) || 1200;
  const snaps = Array.isArray(tr?.dollar_history_snapshots) ? tr.dollar_history_snapshots : [];
  const lastSnap = snaps.length > 0 ? snaps[snaps.length - 1] : null;
  const dLive = marketState?.dollars || {};
  const blue = safeNum(dLive?.blue?.venta || dLive?.blue?.sell || lastSnap?.blue, fallback) || fallback;
  const mep = safeNum(dLive?.mep?.venta || dLive?.mep?.sell || lastSnap?.mep, blue) || blue;
  const oficial = safeNum(dLive?.oficial?.venta || dLive?.oficial?.sell || lastSnap?.oficial, blue) || blue;
  return { blue, mep, oficial };
}

export function computeCumulativeIpcFactor(purchaseDateIso, marketState = null) {
  if (!purchaseDateIso || !/^\d{4}-\d{2}/.test(String(purchaseDateIso))) return 1.0;
  const pYm = String(purchaseDateIso).slice(0, 7);
  const series = Array.isArray(marketState?.inflation?.series)
    ? marketState.inflation.series
    : Array.isArray(marketState?.inflation?.monthly)
      ? marketState.inflation.monthly
      : [];
  let factor = 1.0;
  let usedLive = false;
  for (const row of series) {
    const ym = String(row?.ym || row?.fecha || row?.date || '').slice(0, 7);
    const pct = safeNum(row?.value ?? row?.valor ?? row?.pct, NaN);
    if (ym > pYm && Number.isFinite(pct) && pct > -20 && pct < 100) {
      factor *= 1 + pct / 100;
      usedLive = true;
    }
  }
  if (!usedLive) {
    // Fallback offline prudente: 2.5% mensual compuesto si aún no se cargó IPC live
    const days = daysBetweenIso(`${pYm}-01`, todayIso());
    if (days && days > 30) {
      const months = Math.min(60, Math.floor(days / 30));
      factor = Math.pow(1.025, months);
    }
  }
  return Math.round(factor * 1000) / 1000;
}

// ----------------------------------------------------------------------------
// Cálculos deterministas (paridad exacta con core/bridge.py)
// ----------------------------------------------------------------------------

export function getStockInventory(tr) {
  const raw = tr && typeof tr.stock_inventory === 'object' ? tr.stock_inventory : {};
  const items = Array.isArray(raw.items) ? raw.items.filter((it) => it && typeof it === 'object') : [];
  const log = Array.isArray(raw.consumption_log) ? raw.consumption_log.filter((e) => e && typeof e === 'object') : [];
  const rawByKind = raw.categories_by_kind && typeof raw.categories_by_kind === 'object' ? raw.categories_by_kind : {};

  const categoriesByKind = {};
  for (const k of ['consumable', 'collection', 'durable', 'clothing']) {
    const base =
      Array.isArray(rawByKind[k]) && rawByKind[k].length > 0
        ? rawByKind[k]
        : k === 'consumable' && Array.isArray(raw.categories) && raw.categories.length > 0
          ? raw.categories
          : DEFAULT_STOCK_CATEGORIES_BY_KIND[k];
    const set = new Set(base);
    for (const it of items) {
      if ((it.kind || 'consumable') === k && it.category) set.add(it.category);
    }
    categoriesByKind[k] = Array.from(set);
  }
  return { items, log, categories: categoriesByKind.consumable, categoriesByKind };
}

export function computeItemRemainingValue(item, { usdRates = null, marketState = null } = {}) {
  if (!item || (item.status && item.status !== 'active')) return 0;
  const kind = item.kind || 'consumable';
  const totalCost = Math.max(0, safeNum(item.total_cost, 0));

  if (kind === 'collection' || kind === 'durable' || kind === 'clothing') {
    const vMode = item.valuation_mode || 'manual';
    const mult = Math.max(0.05, Math.min(3.0, safeNum(item.valuation_condition_mult, 1.0) || 1.0));
    if (vMode === 'usd') {
      const usdAmt = safeNum(item.valuation_usd_amount, 0);
      const src = item.valuation_usd_source || 'blue';
      const rate = safeNum(usdRates?.[src] || usdRates?.blue, 0);
      if (usdAmt > 0 && rate > 0) return Math.round(usdAmt * rate * mult * 100) / 100;
    }
    if (vMode === 'ipc' && totalCost > 0 && item.purchase_date) {
      const factor = computeCumulativeIpcFactor(item.purchase_date, marketState);
      return Math.round(totalCost * factor * mult * 100) / 100;
    }
    const est = item.estimated_value !== null && item.estimated_value !== undefined ? safeNum(item.estimated_value, totalCost) : totalCost;
    return Math.round(Math.max(0, est) * 100) / 100;
  }

  if (item.mode === 'percent') {
    const pct = Math.max(0, Math.min(100, safeNum(item.remaining_pct, 0)));
    const spares = Math.max(0, Math.round(safeNum(item.sealed_spares, 0)));
    const rep = safeNum(item.replacement_unit_cost, 0);
    const spareVal = rep > 0 ? rep : totalCost;
    return Math.round((totalCost * (pct / 100) + spares * spareVal) * 100) / 100;
  }
  const initQ = Math.max(0, safeNum(item.initial_qty, 0));
  const remQ = Math.max(0, safeNum(item.remaining_qty, 0));
  if (initQ <= 0) return 0;
  return Math.round(((totalCost / initQ) * remQ) * 100) / 100;
}

export function computeItemPercent(item) {
  if (!item) return 0;
  if (item.mode === 'percent') {
    return Math.max(0, Math.min(100, Math.round(safeNum(item.remaining_pct, 0) * 10) / 10));
  }
  const initQ = Math.max(0, safeNum(item.initial_qty, 0));
  const remQ = Math.max(0, safeNum(item.remaining_qty, 0));
  if (initQ <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((remQ / initQ) * 1000) / 10));
}

export function isItemLowStock(item) {
  if (!item || (item.status && item.status !== 'active')) return false;
  if ((item.kind || 'consumable') !== 'consumable') return false;
  if (item.mode === 'percent') {
    if (safeNum(item.sealed_spares, 0) > 0) return false;
    const pct = Math.max(0, Math.min(100, safeNum(item.remaining_pct, 0)));
    const thr = item.min_threshold !== undefined && item.min_threshold !== null ? safeNum(item.min_threshold, 20) : 20;
    return pct <= 0 || pct <= thr;
  }
  const remQ = Math.max(0, safeNum(item.remaining_qty, 0));
  const thr = item.min_threshold !== undefined && item.min_threshold !== null ? safeNum(item.min_threshold, 1) : 1;
  return remQ <= 0 || remQ <= thr;
}

export function computeItemRestockEstimate(item) {
  if (!item || (item.kind || 'consumable') !== 'consumable') return 0;
  const rep =
    item.replacement_unit_cost !== null && item.replacement_unit_cost !== undefined && safeNum(item.replacement_unit_cost, 0) > 0
      ? safeNum(item.replacement_unit_cost, 0)
      : null;
  const totalCost = Math.max(0, safeNum(item.total_cost, 0));
  if (item.mode === 'percent') {
    return Math.round(Math.max(0, rep !== null ? rep : totalCost) * 100) / 100;
  }
  const initQ = Math.max(1, safeNum(item.initial_qty, 1));
  const remQ = Math.max(0, safeNum(item.remaining_qty, 0));
  const needed = Math.max(1, initQ - remQ);
  const unitCost = rep !== null ? rep : totalCost / initQ;
  return Math.round(Math.max(0, needed * unitCost) * 100) / 100;
}

export function computeItemMaintenance12m(item) {
  if (!item || !Array.isArray(item.maintenance_log)) return 0;
  const todayStr = todayIso();
  let sum = 0;
  for (const ev of item.maintenance_log) {
    const diff = daysBetweenIso(ev?.date, todayStr);
    if (diff !== null && diff >= 0 && diff <= 365) {
      sum += Math.max(0, safeNum(ev?.cost, 0));
    }
  }
  return Math.round(sum * 100) / 100;
}

export function computeItemMonthlyOwnership(item) {
  if (!item || (item.kind || 'consumable') !== 'durable') return 0;
  let monthlyIns = 0;
  if (item.insurance?.enabled) {
    const ic = Math.max(0, safeNum(item.insurance.cost, 0));
    monthlyIns = item.insurance.period === 'annual' ? ic / 12 : ic;
  }
  const m12 = computeItemMaintenance12m(item);
  return Math.round((monthlyIns + m12 / 12) * 100) / 100;
}

export function computeStockMetricsClient(tr, anchorYm = '', { filterKind = null, filterItems = null, marketState = null } = {}) {
  const { items: allItems, log } = getStockInventory(tr);
  const usdRates = resolveActiveUsdRates(tr, marketState);
  const todayStr = todayIso();
  const ym = /^\d{4}-\d{2}$/.test(anchorYm) ? anchorYm : todayStr.slice(0, 7);

  const activeAll = allItems.filter((it) => !it.status || it.status === 'active');
  const scopedItems = Array.isArray(filterItems)
    ? filterItems.filter((it) => !it.status || it.status === 'active')
    : filterKind
      ? activeAll.filter((it) => (it.kind || 'consumable') === filterKind)
      : activeAll;
  const scopedIds = new Set(scopedItems.map((it) => it.id));

  let consumablesTotal = 0;
  let collectionTotal = 0;
  let durablesTotal = 0;
  let clothingTotal = 0;
  let clothingCount = 0;
  let clothingDonateCount = 0;
  const seasonCounts = { summer: 0, winter: 0, mid_season: 0, all_year: 0 };
  let restockCost = 0;
  let inflationSavings = 0;
  let insuredCount = 0;
  let expiringInsuranceCount = 0;
  let expiringWarrantyCount = 0;
  let upcomingMaintenanceCount = 0;
  let lentCount = 0;
  let linkedEntertainmentCount = 0;
  let monthlyInsuranceCost = 0;
  let annualMaintenanceCost = 0;
  let totalEjemplares = 0;
  const lowItems = [];
  const catSums = new Map();

  for (const it of scopedItems) {
    const kind = it.kind || 'consumable';
    const val = computeItemRemainingValue(it, { usdRates, marketState });
    catSums.set(it.category || 'Otros', (catSums.get(it.category || 'Otros') || 0) + val);
    if (it.lent_to) lentCount += 1;

    if (kind === 'collection') {
      collectionTotal += val;
      totalEjemplares += Math.max(1, Math.round(safeNum(it.initial_qty, 1)));
      if (it.linked_entertainment_id) linkedEntertainmentCount += 1;
    } else if (kind === 'clothing') {
      clothingTotal += val;
      clothingCount += 1;
      const sKey = it.season || 'all_year';
      if (seasonCounts[sKey] !== undefined) seasonCounts[sKey] += 1;
      if (it.condition === 'donate_sell' || it.condition === 'worn') clothingDonateCount += 1;
    } else if (kind === 'durable') {
      durablesTotal += val;
      if (it.insurance?.enabled) {
        insuredCount += 1;
        const ic = Math.max(0, safeNum(it.insurance.cost, 0));
        monthlyInsuranceCost += it.insurance.period === 'annual' ? ic / 12 : ic;
        const expD = daysUntilIso(it.insurance.expires_at);
        if (expD !== null && expD <= 30) expiringInsuranceCount += 1;
      }
      const wD = daysUntilIso(it.warranty_until);
      if (wD !== null && wD >= 0 && wD <= 30) expiringWarrantyCount += 1;
      const mD = daysUntilIso(it.next_maintenance_at);
      if (mD !== null && mD <= 30) upcomingMaintenanceCount += 1;
      annualMaintenanceCost += computeItemMaintenance12m(it);
    } else {
      consumablesTotal += val;
      if (isItemLowStock(it)) {
        lowItems.push(it);
        restockCost += computeItemRestockEstimate(it);
      }
      const rep = safeNum(it.replacement_unit_cost, 0);
      if (rep > 0) {
        const tCost = Math.max(0, safeNum(it.total_cost, 0));
        if (it.mode === 'percent') {
          const pct = Math.max(0, Math.min(100, safeNum(it.remaining_pct, 0)));
          inflationSavings += Math.max(0, (rep - tCost) * (pct / 100));
        } else {
          const initQ = Math.max(0, safeNum(it.initial_qty, 0));
          const remQ = Math.max(0, safeNum(it.remaining_qty, 0));
          if (initQ > 0) inflationSavings += Math.max(0, (rep - tCost / initQ) * remQ);
        }
      }
    }
  }

  let monthlyConsumed = 0;
  let recentConsumed = 0;
  const todayMs = new Date(`${todayStr}T00:00:00`).getTime();
  const cutoffMs = todayMs - 29 * 86400000;
  let earliestRecentMs = null;

  for (const ev of log) {
    if (ev.type !== 'consume' && ev.type !== 'discard') continue;
    if ((filterKind || filterItems) && !scopedIds.has(ev.item_id)) continue;
    const dStr = String(ev.date || '').slice(0, 10);
    const val = Math.max(0, safeNum(ev.delta_value, 0));
    if (dStr.startsWith(ym)) monthlyConsumed += val;
    if (/^\d{4}-\d{2}-\d{2}$/.test(dStr)) {
      const ms = new Date(`${dStr}T00:00:00`).getTime();
      if (ms >= cutoffMs && ms <= todayMs) {
        recentConsumed += val;
        if (earliestRecentMs === null || ms < earliestRecentMs) earliestRecentMs = ms;
      }
    }
  }

  let autonomyDays = 0;
  if (recentConsumed > 0 && consumablesTotal > 0 && earliestRecentMs !== null) {
    const spanDays = Math.max(1, Math.min(30, Math.round((todayMs - earliestRecentMs) / 86400000) + 1));
    const dailyBurn = recentConsumed / spanDays;
    if (dailyBurn > 0) autonomyDays = Math.round((consumablesTotal / dailyBurn) * 10) / 10;
  }

  let topCategoryName = '—';
  let topCategoryVal = 0;
  for (const [cName, cVal] of catSums.entries()) {
    if (cVal > topCategoryVal) {
      topCategoryVal = cVal;
      topCategoryName = cName;
    }
  }

  const totalVal = consumablesTotal + collectionTotal + durablesTotal + clothingTotal;
  const monthlyOwnershipCost = monthlyInsuranceCost + annualMaintenanceCost / 12;

  return {
    stock_valuated_total: Math.round(totalVal * 100) / 100,
    consumables_total: Math.round(consumablesTotal * 100) / 100,
    collection_total: Math.round(collectionTotal * 100) / 100,
    durables_total: Math.round(durablesTotal * 100) / 100,
    clothing_total: Math.round(clothingTotal * 100) / 100,
    clothing_count: clothingCount,
    clothing_donate_count: clothingDonateCount,
    clothing_seasons: seasonCounts,
    stock_monthly_consumed: Math.round(monthlyConsumed * 100) / 100,
    stock_restock_cost: Math.round(restockCost * 100) / 100,
    stock_inflation_savings: Math.round(inflationSavings * 100) / 100,
    stock_autonomy_days: autonomyDays,
    lowItems,
    low_stock_count: lowItems.length,
    total_items: scopedItems.length,
    total_ejemplares: totalEjemplares,
    insured_count: insuredCount,
    durables_count: scopedItems.filter((it) => (it.kind || 'consumable') === 'durable').length,
    expiring_insurance_count: expiringInsuranceCount,
    expiring_warranty_count: expiringWarrantyCount,
    upcoming_maintenance_count: upcomingMaintenanceCount,
    lent_count: lentCount,
    linked_entertainment_count: linkedEntertainmentCount,
    monthly_insurance_cost: Math.round(monthlyInsuranceCost * 100) / 100,
    annual_maintenance_cost: Math.round(annualMaintenanceCost * 100) / 100,
    monthly_ownership_cost: Math.round(monthlyOwnershipCost * 100) / 100,
    top_category_name: topCategoryName,
    top_category_val: Math.round(topCategoryVal * 100) / 100,
  };
}

function levelColorTone(pct, pal) {
  if (pct <= 20) return pal.critHex;
  if (pct <= 50) return pal.warnHex;
  return pal.okHex;
}

function formatQty(q) {
  const n = safeNum(q, 0);
  return Math.abs(n - Math.round(n)) < 0.001 ? String(Math.round(n)) : n.toFixed(1);
}

function conditionLabel(cond, kind) {
  const list = kind === 'durable' ? DURABLE_CONDITIONS : kind === 'clothing' ? CLOTHING_CONDITIONS : COLLECTION_CONDITIONS;
  const hit = list.find((c) => c.id === cond);
  return hit ? trText(hit.labelEs, hit.labelEn) : '';
}

function seasonLabel(season) {
  const hit = CLOTHING_SEASONS.find((s) => s.id === season);
  return hit ? trText(hit.labelEs, hit.labelEn) : '';
}

// ----------------------------------------------------------------------------
// Mini-sparklines animados GPU-safe (estilo Panel Financiero vNext)
// ----------------------------------------------------------------------------

function buildStockMiniSparkline(values = [], strokeColor = '#8B5CF6', { isLive = true, isOff = false } = {}) {
  const w = 78;
  const hPx = 28;
  const pad = 3;
  const pts = Array.isArray(values) && values.length >= 2 ? values.map((v) => safeNum(v, 0)) : [0, 0, 0, 0];
  const minV = Math.min(...pts);
  const maxV = Math.max(...pts);
  const span = maxV - minV || 1;

  const coords = pts.map((val, i) => {
    const x = pad + (i / (pts.length - 1)) * (w - pad * 2);
    const y = hPx - pad - ((val - minV) / span) * (hPx - pad * 2);
    return [x, y];
  });

  let dPath = `M ${coords[0][0].toFixed(1)} ${coords[0][1].toFixed(1)}`;
  for (let i = 1; i < coords.length; i += 1) {
    const prev = coords[i - 1];
    const cur = coords[i];
    const mx = ((prev[0] + cur[0]) * 0.5).toFixed(1);
    const my = ((prev[1] + cur[1]) * 0.5).toFixed(1);
    dPath += ` Q ${prev[0].toFixed(1)} ${prev[1].toFixed(1)}, ${mx} ${my}`;
  }
  const last = coords[coords.length - 1];
  dPath += ` T ${last[0].toFixed(1)} ${last[1].toFixed(1)}`;

  const svgEl = document.createElementNS(SVG_NS, 'svg');
  svgEl.setAttribute('viewBox', `0 0 ${w} ${hPx}`);
  svgEl.setAttribute('width', String(w));
  svgEl.setAttribute('height', String(hPx));
  svgEl.setAttribute('class', 'fin-vnext-spark');
  svgEl.setAttribute('aria-hidden', 'true');
  svgEl.setAttribute('data-fin-spark-live', isLive ? '1' : '0');

  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', dPath);
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', strokeColor);
  path.setAttribute('stroke-width', '2.1');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  svgEl.appendChild(path);

  const dot = document.createElementNS(SVG_NS, 'circle');
  dot.setAttribute('cx', last[0].toFixed(1));
  dot.setAttribute('cy', last[1].toFixed(1));
  dot.setAttribute('r', '2.6');
  dot.setAttribute('fill', strokeColor);
  svgEl.appendChild(dot);

  let lastDrawAt = 0;
  const replay = ({ fromHover = false } = {}) => {
    if (!svgEl.isConnected) return;
    const ms = getFinanceMotionState();
    if (fromHover && !ms.isLive) return;
    if (!fromHover && ms.isOff) return;
    const now = performance.now();
    if (fromHover && now - lastDrawAt < 1350) return;
    lastDrawAt = now;
    try {
      const len = typeof path.getTotalLength === 'function' ? Math.max(40, path.getTotalLength()) : 110;
      path.style.transition = 'none';
      path.style.strokeDasharray = `${len.toFixed(1)}`;
      path.style.strokeDashoffset = `${len.toFixed(1)}`;
      void path.getBoundingClientRect();
      path.style.transition = `stroke-dashoffset ${ms.isLive ? 720 : 280}ms cubic-bezier(0.22, 1, 0.36, 1)`;
      window.requestAnimationFrame(() => {
        path.style.strokeDashoffset = '0';
      });
    } catch (_) {}
  };
  svgEl._replayDraw = replay;
  if (!isOff) window.requestAnimationFrame(() => replay({ fromHover: false }));
  return svgEl;
}

function buildStockTimelineSeries(scopedItems, log, currentTotalVal) {
  const days = [];
  const today = new Date(`${todayIso()}T00:00:00`);
  const dayMap = new Map();
  const scopedIds = new Set(scopedItems.map((it) => it.id));
  for (let i = 13; i >= 0; i -= 1) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const label = `${d.getDate()}/${d.getMonth() + 1}`;
    days.push({ key, label });
    dayMap.set(key, { added: 0, consumed: 0 });
  }
  for (const ev of log) {
    if (!scopedIds.has(ev.item_id)) continue;
    const k = String(ev.date || '').slice(0, 10);
    const slot = dayMap.get(k);
    if (!slot) continue;
    const val = Math.max(0, safeNum(ev.delta_value, 0));
    if (ev.type === 'purchase' || ev.type === 'restock') slot.added += val;
    else if (ev.type === 'consume' || ev.type === 'discard') slot.consumed += val;
  }
  const stockSeries = new Array(days.length).fill(0);
  const consumedSeries = new Array(days.length).fill(0);
  let runningVal = Math.max(0, safeNum(currentTotalVal, 0));
  for (let i = days.length - 1; i >= 0; i -= 1) {
    stockSeries[i] = Math.round(runningVal * 100) / 100;
    const slot = dayMap.get(days[i].key);
    consumedSeries[i] = Math.round(slot.consumed * 100) / 100;
    runningVal = Math.max(0, runningVal - slot.added + slot.consumed);
  }
  return {
    labels: days.map((d) => d.label),
    stockSeries,
    consumedSeries,
    addedSeries: days.map((d) => Math.round(dayMap.get(d.key).added * 100) / 100),
  };
}

// ----------------------------------------------------------------------------
// Bloques reutilizables de modales (cero <select> nativos)
// ----------------------------------------------------------------------------

function buildAccountAndExpenseSection({ subAccounts, stateObj, titleEs, subtitleEs }) {
  const toggleBtn = h(
    'button',
    {
      type: 'button',
      role: 'switch',
      'aria-checked': stateObj.registerExpense ? 'true' : 'false',
      class: `stock-switch-row${stateObj.registerExpense ? ' is-on' : ''}`,
      'data-stock-register-expense-toggle': '1',
      onClick: () => {
        stateObj.registerExpense = !stateObj.registerExpense;
        toggleBtn.classList.toggle('is-on', stateObj.registerExpense);
        toggleBtn.setAttribute('aria-checked', stateObj.registerExpense ? 'true' : 'false');
        detailsWrap.style.display = stateObj.registerExpense ? 'flex' : 'none';
      },
    },
    h('span', { class: 'stock-switch-track' }, h('span', { class: 'stock-switch-thumb' })),
    h(
      'span',
      { class: 'stock-switch-copy' },
      h('strong', null, titleEs || trText('Registrar también como gasto en Movimientos', 'Also log as expense in Ledger')),
      h(
        'small',
        null,
        subtitleEs ||
          trText(
            'Apagado por defecto: solo actualiza inventario sin tocar cuentas ni Liquidez.',
            'Off by default: updates inventory only without touching account balances.'
          )
      )
    )
  );

  const accPillsWrap = h('div', { class: 'stock-pill-selector' });
  const renderAccPills = () => {
    clear(accPillsWrap);
    const list = Array.isArray(subAccounts) ? subAccounts : [];
    if (!stateObj.expenseAccountId && list.length > 0) stateObj.expenseAccountId = list[0].id;
    list.forEach((acc) => {
      const active = stateObj.expenseAccountId === acc.id;
      accPillsWrap.appendChild(
        h(
          'button',
          {
            type: 'button',
            class: `stock-choice-pill${active ? ' is-active' : ''}`,
            onClick: () => {
              stateObj.expenseAccountId = acc.id;
              renderAccPills();
            },
          },
          acc.name || acc.id
        )
      );
    });
  };
  renderAccPills();

  const catPillsWrap = h('div', { class: 'stock-pill-selector' });
  const renderExpCatPills = () => {
    clear(catPillsWrap);
    EXPENSE_CATEGORIES_QUICK.forEach((c) => {
      const active = stateObj.expenseCategory === c.id;
      catPillsWrap.appendChild(
        h(
          'button',
          {
            type: 'button',
            class: `stock-choice-pill${active ? ' is-active' : ''}`,
            onClick: () => {
              stateObj.expenseCategory = c.id;
              renderExpCatPills();
            },
          },
          trText(c.labelEs, c.labelEn)
        )
      );
    });
  };
  renderExpCatPills();

  const detailsWrap = h(
    'div',
    { class: 'stock-expense-link-details', style: { display: stateObj.registerExpense ? 'flex' : 'none' } },
    h('div', { class: 'stock-field-label' }, trText('Cuenta', 'Account')),
    accPillsWrap,
    h('div', { class: 'stock-field-label' }, trText('Categoría del movimiento', 'Transaction category')),
    catPillsWrap
  );

  return h('div', { class: 'stock-expense-link-block' }, toggleBtn, detailsWrap);
}

// ----------------------------------------------------------------------------
// Modal principal: Crear / Editar ítem adaptado a Consumible | Colección | Durable
// ----------------------------------------------------------------------------

export function openStockItemModal({
  item = null,
  kind = 'consumable',
  categoriesByKind = DEFAULT_STOCK_CATEGORIES_BY_KIND,
  subAccounts = [],
  tr = null,
  marketState = null,
  onSaved,
} = {}) {
  const isEdit = Boolean(item && item.id);
  const effectiveKind = item?.kind || kind || 'consumable';
  const kindCats = [...(categoriesByKind[effectiveKind] || DEFAULT_STOCK_CATEGORIES_BY_KIND[effectiveKind])];
  const usdRates = resolveActiveUsdRates(tr, marketState);

  const stateObj = {
    kind: effectiveKind,
    name: item?.name || '',
    category: item?.category || kindCats[0],
    mode: item?.mode || 'units',
    unit_label: item?.unit_label || (effectiveKind === 'collection' ? 'ejemplares' : effectiveKind === 'clothing' ? 'prendas' : item?.mode === 'percent' ? '%' : 'unidades'),
    initial_qty: item?.initial_qty ?? (effectiveKind === 'consumable' ? 6 : 1),
    remaining_qty: item?.remaining_qty ?? (item?.initial_qty ?? (effectiveKind === 'consumable' ? 6 : 1)),
    remaining_pct: item?.remaining_pct ?? 100,
    sealed_spares: item?.sealed_spares ?? 0,
    total_cost: item?.total_cost ?? '',
    estimated_value: item?.estimated_value ?? item?.total_cost ?? '',
    replacement_unit_cost: item?.replacement_unit_cost ?? '',
    min_threshold: item?.min_threshold ?? (item?.mode === 'percent' ? 20 : 1),
    expires_at: item?.expires_at || '',
    purchase_date: item?.purchase_date || '',
    condition: item?.condition || (effectiveKind === 'collection' ? 'like_new' : effectiveKind === 'durable' ? 'good' : effectiveKind === 'clothing' ? 'regular' : null),
    size: item?.size || '',
    season: item?.season || 'all_year',
    notes: item?.notes || '',
    addToEntertainment: false,
    valuation_mode: item?.valuation_mode || 'manual',
    valuation_usd_amount: item?.valuation_usd_amount ?? '',
    valuation_usd_source: item?.valuation_usd_source || 'blue',
    valuation_condition_mult: item?.valuation_condition_mult ?? 1.0,
    insuranceEnabled: Boolean(item?.insurance?.enabled),
    insurer: item?.insurance?.insurer || '',
    insuranceCost: item?.insurance?.cost ?? '',
    insurancePeriod: item?.insurance?.period || 'monthly',
    insuranceExpires: item?.insurance?.expires_at || '',
    linkInsuranceRecurring: false,
    lent_to: item?.lent_to || '',
    lent_at: item?.lent_at || '',
    warranty_until: item?.warranty_until || '',
    serial_number: item?.serial_number || '',
    next_maintenance_at: item?.next_maintenance_at || '',
    attachments: Array.isArray(item?.attachments) ? [...item.attachments] : [],
    registerExpense: false,
    expenseAccountId: subAccounts?.[0]?.id || '',
    expenseCategory: effectiveKind === 'collection' ? 'leisure' : 'survival',
  };

  const nameInput = h('input', {
    type: 'text',
    class: 'stock-input',
    value: stateObj.name,
    maxLength: 120,
    placeholder:
      effectiveKind === 'collection'
        ? trText('Ej. Kaguya-sama Vol. 1, Catan, Elden Ring…', 'e.g. Kaguya-sama Vol. 1, Catan…')
        : effectiveKind === 'durable'
          ? trText('Ej. Notebook ThinkPad, Heladera Samsung, Bicicleta…', 'e.g. Laptop, Fridge, Bike…')
          : effectiveKind === 'clothing'
            ? trText('Ej. Campera de jean, Zapatillas running, Camisa blanca…', 'e.g. Denim jacket, Running shoes…')
            : trText('Ej. Ramen, Sal fina, CIF crema, Rexona…', 'e.g. Ramen, Salt, Cleaner…'),
    'data-stock-form-name': '1',
  });

  // Selector de categoría en píldoras
  const catPillsEl = h('div', { class: 'stock-pill-selector' });
  const newCatInput = h('input', {
    type: 'text',
    class: 'stock-input',
    placeholder: trText('Nueva categoría y Enter…', 'New category & Enter…'),
    maxLength: 60,
    style: { display: 'none' },
  });
  const renderCatPills = () => {
    clear(catPillsEl);
    kindCats.forEach((cat) => {
      catPillsEl.appendChild(
        h(
          'button',
          {
            type: 'button',
            class: `stock-choice-pill${stateObj.category === cat ? ' is-active' : ''}`,
            onClick: () => {
              stateObj.category = cat;
              renderCatPills();
            },
          },
          cat
        )
      );
    });
    catPillsEl.appendChild(
      h(
        'button',
        {
          type: 'button',
          class: 'stock-choice-pill is-add',
          onClick: () => {
            newCatInput.style.display = 'block';
            newCatInput.focus();
          },
        },
        trText('+ Otra', '+ Custom')
      )
    );
  };
  renderCatPills();
  newCatInput.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      const val = newCatInput.value.trim();
      if (val) {
        if (!kindCats.includes(val)) kindCats.push(val);
        stateObj.category = val;
        newCatInput.value = '';
        newCatInput.style.display = 'none';
        renderCatPills();
      }
    }
  });

  const totalCostInput = h('input', {
    type: 'number',
    class: 'stock-input vnext-num',
    min: '0',
    step: 'any',
    value: stateObj.total_cost === '' ? '' : String(stateObj.total_cost),
    placeholder: '0',
    'data-stock-form-cost': '1',
  });

  const fieldsList = [
    h(
      'label',
      { class: 'stock-field' },
      h(
        'span',
        { class: 'stock-field-label' },
        effectiveKind === 'collection'
          ? trText('Título / Obra', 'Title / Item')
          : effectiveKind === 'durable'
            ? trText('Nombre del bien', 'Asset name')
            : effectiveKind === 'clothing'
              ? trText('Prenda / Nombre', 'Garment / Name')
              : trText('Producto / Consumible', 'Product / Consumable')
      ),
      nameInput
    ),
    h('div', { class: 'stock-field' }, h('span', { class: 'stock-field-label' }, effectiveKind === 'clothing' ? trText('Tipo', 'Type') : trText('Categoría', 'Category')), catPillsEl, newCatInput),
  ];

  // Campos específicos por sub-vista
  let initialQtyInput = null;
  let remainingQtyInput = null;
  let unitLabelInput = null;
  let remPctInput = null;
  let minThrInput = null;
  let repCostInput = null;
  let expiresInput = null;
  let estValInput = null;
  let purchaseDateInput = null;
  let notesInput = null;
  let usdAmtInput = null;
  let insurerInput = null;
  let insCostInput = null;
  let insExpInput = null;
  let lentToInput = null;
  let lentAtInput = null;
  let warrantyInput = null;
  let serialInput = null;
  let nextMaintInput = null;

  if (effectiveKind === 'consumable') {
    const modeWrap = h('div', { class: 'stock-segmented' });
    const unitsRow = h('div', { class: 'stock-form-row-3' });
    const pctRow = h('div', { class: 'stock-form-row-2' });

    initialQtyInput = h('input', { type: 'number', class: 'stock-input vnext-num', min: '0.1', step: 'any', value: String(stateObj.initial_qty) });
    remainingQtyInput = h('input', { type: 'number', class: 'stock-input vnext-num', min: '0', step: 'any', value: String(stateObj.remaining_qty) });
    unitLabelInput = h('input', { type: 'text', class: 'stock-input', value: stateObj.mode === 'units' ? stateObj.unit_label : 'unidades', placeholder: 'paquetes, latas…', maxLength: 32 });
    remPctInput = h('input', { type: 'number', class: 'stock-input vnext-num', min: '0', max: '100', step: '1', value: String(stateObj.remaining_pct) });
    minThrInput = h('input', { type: 'number', class: 'stock-input vnext-num', min: '0', step: 'any', value: String(stateObj.min_threshold) });
    const minThrLabel = h('span', { class: 'stock-field-label' }, '');
    repCostInput = h('input', {
      type: 'number',
      class: 'stock-input vnext-num',
      min: '0',
      step: 'any',
      value: stateObj.replacement_unit_cost === '' || stateObj.replacement_unit_cost === null ? '' : String(stateObj.replacement_unit_cost),
      placeholder: trText('Opcional', 'Optional'),
    });
    const repLabel = h('span', { class: 'stock-field-label' }, '');
    expiresInput = h('input', { type: 'date', class: 'stock-input vnext-num', value: stateObj.expires_at ? String(stateObj.expires_at).slice(0, 10) : '' });

    if (!isEdit) {
      initialQtyInput.addEventListener('input', () => {
        remainingQtyInput.value = initialQtyInput.value;
      });
    }

    const syncMode = () => {
      clear(modeWrap);
      [
        { id: 'units', label: trText('Por unidades (paquetes, latas)', 'By units (packs, cans)') },
        { id: 'percent', label: trText('Por nivel % (sal, CIF, Rexona)', 'By % level (salt, soap)') },
      ].forEach((m) => {
        modeWrap.appendChild(
          h(
            'button',
            {
              type: 'button',
              class: `stock-seg-btn${stateObj.mode === m.id ? ' is-active' : ''}`,
              'data-stock-mode-choice': m.id,
              onClick: () => {
                stateObj.mode = m.id;
                if (!isEdit) minThrInput.value = m.id === 'percent' ? '20' : '1';
                syncMode();
              },
            },
            m.label
          )
        );
      });
      unitsRow.style.display = stateObj.mode === 'units' ? 'grid' : 'none';
      pctRow.style.display = stateObj.mode === 'percent' ? 'grid' : 'none';
      minThrLabel.textContent = stateObj.mode === 'percent' ? trText('Avisar por reponer debajo de (%)', 'Restock alert below (%)') : trText('Mínimo para reponer (u.)', 'Restock threshold (u.)');
      repLabel.textContent = stateObj.mode === 'percent' ? trText('Precio actual envase (opcional)', 'Current pack price (optional)') : trText('Precio reposición/u. (opcional)', 'Replacement unit price (opt.)');
    };
    unitsRow.append(
      h('label', { class: 'stock-field' }, h('span', { class: 'stock-field-label' }, trText('Cantidad inicial', 'Initial qty')), initialQtyInput),
      h('label', { class: 'stock-field' }, h('span', { class: 'stock-field-label' }, trText('Cantidad actual', 'Remaining qty')), remainingQtyInput),
      h('label', { class: 'stock-field' }, h('span', { class: 'stock-field-label' }, trText('Unidad', 'Unit')), unitLabelInput)
    );
    pctRow.append(
      h(
        'label',
        { class: 'stock-field' },
        h('span', { class: 'stock-field-label' }, trText('Nivel inicial (%)', 'Initial level (%)')),
        remPctInput,
        h('span', { class: 'apex-inline-hint' }, trText('Después podés ajustar con el deslizador y reponer al 100% o sumar repuesto cerrado.', 'Adjust anytime with the slider and refill to 100% or add sealed spares.'))
      ),
      h('label', { class: 'stock-field' }, h('span', { class: 'stock-field-label' }, trText('Costo total pagado ($)', 'Total paid ($)')), totalCostInput)
    );
    syncMode();

    const advBadge = h('span', { class: 'apex-advanced-badge is-zero' }, trText('0 activas', '0 active'));
    const updateAdvCount = () => {
      let count = 0;
      if (repCostInput.value.trim() !== '') count += 1;
      if (expiresInput.value.trim() !== '') count += 1;
      const defThr = stateObj.mode === 'percent' ? 20 : 1;
      if (minThrInput.value.trim() !== '' && Math.abs(safeNum(minThrInput.value, defThr) - defThr) > 0.001) count += 1;
      if (!isEdit && stateObj.registerExpense) count += 1;
      advBadge.textContent = count > 0 ? trText(`${count} activa${count === 1 ? '' : 's'}`, `${count} active`) : trText('Opcional', 'Optional');
      advBadge.classList.toggle('is-zero', count === 0);
    };
    repCostInput.addEventListener('input', updateAdvCount);
    minThrInput.addEventListener('input', updateAdvCount);
    expiresInput.addEventListener('change', updateAdvCount);

    const unitsCostRow = h(
      'div',
      { class: 'apex-form-grid-2' },
      h('label', { class: 'stock-field span-2' }, h('span', { class: 'stock-field-label' }, trText('Costo total pagado ($)', 'Total paid ($)')), totalCostInput)
    );
    const origSyncMode = syncMode;
    const syncModeWithCost = () => {
      origSyncMode();
      // En modo unidades el costo ocupa su propia fila; en modo % comparte fila simétrica 2 cols con Nivel inicial (%)
      unitsCostRow.style.display = stateObj.mode === 'units' ? 'grid' : 'none';
      if (stateObj.mode === 'percent') {
        const rightSlot = pctRow.children[1];
        if (rightSlot && !rightSlot.contains(totalCostInput)) rightSlot.appendChild(totalCostInput);
      } else {
        const costLabel = unitsCostRow.querySelector('label');
        if (costLabel && !costLabel.contains(totalCostInput)) costLabel.appendChild(totalCostInput);
      }
      updateAdvCount();
    };
    // Re-bind mode buttons to keep symmetrical 2-col layout
    modeWrap.addEventListener('click', () => window.setTimeout(syncModeWithCost, 0));
    syncModeWithCost();

    const advAccordion = h(
      'details',
      { class: 'apex-advanced-accordion', 'data-stock-advanced-accordion': '1' },
      h(
        'summary',
        null,
        h('span', { class: 'apex-advanced-summary-left' }, h('span', { class: 'apex-advanced-chev' }, '▸'), trText('Opciones avanzadas', 'Advanced options')),
        advBadge
      ),
      h(
        'div',
        { class: 'apex-advanced-body' },
        h(
          'div',
          { class: 'apex-form-grid-2' },
          h('label', { class: 'stock-field' }, repLabel, repCostInput),
          h('label', { class: 'stock-field' }, minThrLabel, minThrInput),
          h('label', { class: 'stock-field span-2' }, h('span', { class: 'stock-field-label' }, trText('Vencimiento (opcional)', 'Expiration (optional)')), expiresInput)
        ),
        !isEdit ? buildAccountAndExpenseSection({ subAccounts, stateObj }) : null
      )
    );

    fieldsList.push(
      h('div', { class: 'stock-field' }, h('span', { class: 'stock-field-label' }, trText('Modo de control', 'Tracking mode')), modeWrap),
      unitsRow,
      unitsCostRow,
      pctRow,
      advAccordion
    );
  } else {
    // Colección y Ocio OR Bienes Durables
    estValInput = h('input', {
      type: 'number',
      class: 'stock-input vnext-num',
      min: '0',
      step: 'any',
      value: stateObj.estimated_value === '' || stateObj.estimated_value === null ? '' : String(stateObj.estimated_value),
      placeholder: trText('Igual al pagado por defecto', 'Defaults to paid price'),
      'data-stock-form-est-val': '1',
    });
    if (!isEdit) {
      let userTouchedEst = false;
      estValInput.addEventListener('input', () => {
        userTouchedEst = true;
      });
      totalCostInput.addEventListener('input', () => {
        if (!userTouchedEst) estValInput.value = totalCostInput.value;
      });
    }
    purchaseDateInput = h('input', { type: 'date', class: 'stock-input vnext-num', value: stateObj.purchase_date ? String(stateObj.purchase_date).slice(0, 10) : '' });
    initialQtyInput = h('input', { type: 'number', class: 'stock-input vnext-num', min: '1', step: '1', value: String(Math.max(1, Math.round(safeNum(stateObj.initial_qty, 1)))) });
    notesInput = h('input', { type: 'text', class: 'stock-input', value: stateObj.notes, maxLength: 600, placeholder: trText('Edición, accesorios, detalles…', 'Edition, accessories, notes…') });

    // Estado físico (píldoras)
    const condList = effectiveKind === 'durable' ? DURABLE_CONDITIONS : effectiveKind === 'clothing' ? CLOTHING_CONDITIONS : COLLECTION_CONDITIONS;
    const condPills = h('div', { class: 'stock-pill-selector' });
    const renderCondPills = () => {
      clear(condPills);
      condList.forEach((c) => {
        condPills.appendChild(
          h(
            'button',
            {
              type: 'button',
              class: `stock-choice-pill${stateObj.condition === c.id ? ' is-active' : ''}`,
              onClick: () => {
                stateObj.condition = c.id;
                renderCondPills();
              },
            },
            trText(c.labelEs, c.labelEn)
          )
        );
      });
    };
    renderCondPills();

    // Talle y Temporada (Ropa y Calzado)
    let sizeInput = null;
    if (effectiveKind === 'clothing') {
      sizeInput = h('input', {
        type: 'text',
        class: 'stock-input',
        maxLength: 32,
        value: stateObj.size,
        placeholder: trText('Ej. M, L, 42, 38…', 'e.g. M, L, 42…'),
        'data-stock-form-size': '1',
      });
      const seasonPills = h('div', { class: 'stock-pill-selector' });
      const renderSeasonPills = () => {
        clear(seasonPills);
        CLOTHING_SEASONS.forEach((s) => {
          seasonPills.appendChild(
            h(
              'button',
              {
                type: 'button',
                class: `stock-choice-pill${stateObj.season === s.id ? ' is-active' : ''}`,
                'data-stock-season': s.id,
                onClick: () => {
                  stateObj.season = s.id;
                  renderSeasonPills();
                },
              },
              trText(s.labelEs, s.labelEn)
            )
          );
        });
      };
      renderSeasonPills();
      fieldsList.push(
        h(
          'div',
          { class: 'stock-form-row-2' },
          h('label', { class: 'stock-field' }, h('span', { class: 'stock-field-label' }, trText('Talle', 'Size')), sizeInput),
          h('div', { class: 'stock-field' }, h('span', { class: 'stock-field-label' }, trText('Temporada', 'Season')), seasonPills)
        )
      );
      stateObj._sizeInput = sizeInput;
    }

    fieldsList.push(
      h(
        'div',
        { class: 'stock-form-row-2' },
        h('label', { class: 'stock-field' }, h('span', { class: 'stock-field-label' }, trText('Precio pagado ($)', 'Price paid ($)')), totalCostInput),
        h(
          'label',
          { class: 'stock-field' },
          h(
            'span',
            { class: 'stock-field-label stock-label-with-q' },
            trText('Valor actual estimado ($)', 'Estimated current value ($)'),
            buildHelpQBtn({
              title: trText('Valor actual sin amortización forzada', 'Simple Value (No Forced Depreciation)'),
              summary: trText(
                'Tu bien vale lo que vos estimás hoy (manualmente, anclado a USD o ajustado por IPC), sin fórmulas contables rígidas.',
                'Your asset reflects your real estimate (manual, USD-pegged, or CPI-adjusted) without rigid accounting depreciation.'
              ),
              icon: 'pantry',
            })
          ),
          estValInput
        )
      ),
      h(
        'div',
        { class: 'stock-form-row-2' },
        effectiveKind === 'collection'
          ? h('label', { class: 'stock-field' }, h('span', { class: 'stock-field-label' }, trText('Cantidad / Ejemplares', 'Quantity / Copies')), initialQtyInput)
          : h('label', { class: 'stock-field' }, h('span', { class: 'stock-field-label' }, trText('Fecha de compra (opcional)', 'Purchase date (optional)')), purchaseDateInput),
        h('div', { class: 'stock-field' }, h('span', { class: 'stock-field-label' }, trText('Estado físico', 'Physical condition')), condPills)
      )
    );

    // Valuación anti-nominalidad (USD | IPC | Manual + Multiplicador)
    const valModeWrap = h('div', { class: 'stock-pill-selector' });
    const usdRow = h('div', { class: 'stock-form-row-2' });
    const multPills = h('div', { class: 'stock-pill-selector' });
    const valPreview = h('div', { class: 'stock-val-preview vnext-num' }, '');
    usdAmtInput = h('input', {
      type: 'number',
      class: 'stock-input vnext-num',
      min: '0',
      step: 'any',
      value: stateObj.valuation_usd_amount === '' || stateObj.valuation_usd_amount === null ? '' : String(stateObj.valuation_usd_amount),
      placeholder: trText('Monto en USD', 'Amount in USD'),
    });
    const usdSrcPills = h('div', { class: 'stock-pill-selector' });

    const refreshValuationUI = () => {
      clear(valModeWrap);
      [
        { id: 'manual', label: trText('Valor manual', 'Manual') },
        { id: 'usd', label: trText('Anclado a USD', 'USD-pegged') },
        { id: 'ipc', label: trText('Ajustado por IPC', 'CPI-adjusted') },
      ].forEach((vm) => {
        valModeWrap.appendChild(
          h(
            'button',
            {
              type: 'button',
              class: `stock-choice-pill${stateObj.valuation_mode === vm.id ? ' is-active' : ''}`,
              'data-stock-val-mode': vm.id,
              onClick: () => {
                stateObj.valuation_mode = vm.id;
                if (vm.id === 'usd' && !usdAmtInput.value && safeNum(totalCostInput.value, 0) > 0) {
                  const rate = usdRates[stateObj.valuation_usd_source] || usdRates.blue || 1200;
                  usdAmtInput.value = String(Math.round((safeNum(totalCostInput.value, 0) / rate) * 100) / 100);
                }
                refreshValuationUI();
              },
            },
            vm.label
          )
        );
      });

      clear(usdSrcPills);
      ['blue', 'mep', 'oficial'].forEach((s) => {
        usdSrcPills.appendChild(
          h(
            'button',
            {
              type: 'button',
              class: `stock-choice-pill${stateObj.valuation_usd_source === s ? ' is-active' : ''}`,
              onClick: () => {
                stateObj.valuation_usd_source = s;
                refreshValuationUI();
              },
            },
            `${s.toUpperCase()} ($${Math.round(usdRates[s] || 0)})`
          )
        );
      });

      clear(multPills);
      VALUATION_MULTS.forEach((m) => {
        multPills.appendChild(
          h(
            'button',
            {
              type: 'button',
              class: `stock-choice-pill${Math.abs(stateObj.valuation_condition_mult - m.mult) < 0.01 ? ' is-active' : ''}`,
              onClick: () => {
                stateObj.valuation_condition_mult = m.mult;
                refreshValuationUI();
              },
            },
            trText(m.labelEs, m.labelEn)
          )
        );
      });

      usdRow.style.display = stateObj.valuation_mode === 'usd' ? 'grid' : 'none';
      if (stateObj.valuation_mode === 'usd') {
        const u = safeNum(usdAmtInput.value, 0);
        const r = usdRates[stateObj.valuation_usd_source] || usdRates.blue || 1200;
        const calc = Math.round(u * r * stateObj.valuation_condition_mult);
        valPreview.textContent =
          u > 0
            ? `${u} USD × $${Math.round(r)} × ${Math.round(stateObj.valuation_condition_mult * 100)}% = ${formatCents(calc * 100)}`
            : trText('Ingresá el valor en USD para actualizar en ARS automáticamente.', 'Enter USD amount to auto-update ARS.');
      } else if (stateObj.valuation_mode === 'ipc') {
        const paid = safeNum(totalCostInput.value, 0);
        const factor = computeCumulativeIpcFactor(purchaseDateInput?.value || stateObj.purchase_date, marketState);
        const calc = Math.round(paid * factor * stateObj.valuation_condition_mult);
        valPreview.textContent =
          paid > 0
            ? `${trText('Pagado', 'Paid')}: ${formatCents(Math.round(paid * 100))} → ${trText('Ajustado IPC', 'CPI adjusted')}: ${formatCents(calc * 100)}`
            : trText('Cargá precio pagado y fecha de compra para ajustar por IPC.', 'Enter paid price and purchase date for CPI adjustment.');
      } else {
        valPreview.textContent = trText('Editable libremente cuando quieras (aviso discreto si pasan >180 días sin revisar).', 'Edit freely anytime (gentle reminder after >180 days).');
      }
    };
    usdRow.append(
      h('label', { class: 'stock-field' }, h('span', { class: 'stock-field-label' }, 'USD'), usdAmtInput),
      h('div', { class: 'stock-field' }, h('span', { class: 'stock-field-label' }, trText('Cotización', 'FX rate')), usdSrcPills)
    );
    usdAmtInput.addEventListener('input', refreshValuationUI);
    totalCostInput.addEventListener('input', refreshValuationUI);
    purchaseDateInput.addEventListener('change', refreshValuationUI);
    refreshValuationUI();

    fieldsList.push(
      h(
        'div',
        { class: 'stock-collapsible-box' },
        h(
          'div',
          { class: 'stock-field-label stock-label-with-q' },
          trText('Valuación anti-inflación', 'Anti-inflation valuation'),
          buildHelpQBtn({
            title: trText('Valor a nuevo vs. Valor de reventa', 'Replacement vs. Resale Value'),
            summary: trText(
              'Elegí si querés mantener el valor manual, anclado a USD o ajustado por IPC, aplicando un multiplicador de estado (100% reposición, 85% excelente, 70% bueno, 50% desgastado).',
              'Keep manual value, peg to USD, or adjust by CPI with a condition multiplier (100% replacement to 50% worn).'
            ),
            icon: 'pantry',
          })
        ),
        valModeWrap,
        usdRow,
        multPills,
        valPreview
      )
    );

    // Checkbox conexión con Entretenimiento (solo en Colección al crear)
    if (effectiveKind === 'collection' && !isEdit) {
      const entSwitch = h(
        'button',
        {
          type: 'button',
          role: 'switch',
          'aria-checked': 'false',
          class: 'stock-switch-row stock-inline-switch',
          'data-stock-add-to-ent-toggle': '1',
          onClick: () => {
            stateObj.addToEntertainment = !stateObj.addToEntertainment;
            entSwitch.classList.toggle('is-on', stateObj.addToEntertainment);
            entSwitch.setAttribute('aria-checked', stateObj.addToEntertainment ? 'true' : 'false');
          },
        },
        h('span', { class: 'stock-switch-track' }, h('span', { class: 'stock-switch-thumb' })),
        h(
          'span',
          { class: 'stock-switch-copy' },
          h('strong', null, trText('Agregar también a mi catálogo de Entretenimiento', 'Also add to my Entertainment catalog')),
          h('small', null, trText('Crea su ficha vinculada automáticamente en Entretenimiento sin duplicar carga.', 'Creates a linked Entertainment entry automatically.'))
        )
      );
      fieldsList.push(h('div', { class: 'stock-expense-link-block' }, entSwitch));
    }

    // Seguro del bien (solo Bienes Durables)
    if (effectiveKind === 'durable') {
      insurerInput = h('input', { type: 'text', class: 'stock-input', value: stateObj.insurer, placeholder: trText('Ej. Sura, La Caja, Galicia…', 'Insurer name…'), maxLength: 100 });
      insCostInput = h('input', { type: 'number', class: 'stock-input vnext-num', min: '0', step: 'any', value: stateObj.insuranceCost === '' ? '' : String(stateObj.insuranceCost), placeholder: '0' });
      insExpInput = h('input', { type: 'date', class: 'stock-input vnext-num', value: stateObj.insuranceExpires ? String(stateObj.insuranceExpires).slice(0, 10) : '' });

      const insPeriodPills = h('div', { class: 'stock-pill-selector' });
      const renderInsPeriod = () => {
        clear(insPeriodPills);
        [
          { id: 'monthly', label: trText('Mensual', 'Monthly') },
          { id: 'annual', label: trText('Anual', 'Annual') },
        ].forEach((p) => {
          insPeriodPills.appendChild(
            h(
              'button',
              {
                type: 'button',
                class: `stock-choice-pill${stateObj.insurancePeriod === p.id ? ' is-active' : ''}`,
                onClick: () => {
                  stateObj.insurancePeriod = p.id;
                  renderInsPeriod();
                },
              },
              p.label
            )
          );
        });
      };
      renderInsPeriod();

      const linkRecBtn = h(
        'button',
        {
          type: 'button',
          role: 'switch',
          'aria-checked': 'false',
          class: 'stock-switch-row',
          onClick: () => {
            stateObj.linkInsuranceRecurring = !stateObj.linkInsuranceRecurring;
            linkRecBtn.classList.toggle('is-on', stateObj.linkInsuranceRecurring);
            linkRecBtn.setAttribute('aria-checked', stateObj.linkInsuranceRecurring ? 'true' : 'false');
          },
        },
        h('span', { class: 'stock-switch-track' }, h('span', { class: 'stock-switch-thumb' })),
        h('span', { class: 'stock-switch-copy' }, h('strong', null, trText('Vincular seguro a Pagos fijos (recurrente)', 'Link insurance to recurring Bills')))
      );

      const insDetails = h(
        'div',
        { class: 'stock-expense-link-details', style: { display: stateObj.insuranceEnabled ? 'flex' : 'none' } },
        h(
          'div',
          { class: 'stock-form-row-2' },
          h('label', { class: 'stock-field' }, h('span', { class: 'stock-field-label' }, trText('Aseguradora', 'Insurer')), insurerInput),
          h('label', { class: 'stock-field' }, h('span', { class: 'stock-field-label' }, trText('Costo ($)', 'Cost ($)')), insCostInput)
        ),
        h(
          'div',
          { class: 'stock-form-row-2' },
          h('div', { class: 'stock-field' }, h('span', { class: 'stock-field-label' }, trText('Periodicidad', 'Period')), insPeriodPills),
          h('label', { class: 'stock-field' }, h('span', { class: 'stock-field-label' }, trText('Vencimiento póliza', 'Policy renewal')), insExpInput)
        ),
        !item?.insurance?.linked_recurring_id ? linkRecBtn : null
      );

      const insSwitch = h(
        'button',
        {
          type: 'button',
          role: 'switch',
          'aria-checked': stateObj.insuranceEnabled ? 'true' : 'false',
          class: `stock-switch-row${stateObj.insuranceEnabled ? ' is-on' : ''}`,
          'data-stock-insurance-toggle': '1',
          onClick: () => {
            stateObj.insuranceEnabled = !stateObj.insuranceEnabled;
            insSwitch.classList.toggle('is-on', stateObj.insuranceEnabled);
            insSwitch.setAttribute('aria-checked', stateObj.insuranceEnabled ? 'true' : 'false');
            insDetails.style.display = stateObj.insuranceEnabled ? 'flex' : 'none';
          },
        },
        h('span', { class: 'stock-switch-track' }, h('span', { class: 'stock-switch-thumb' })),
        h(
          'span',
          { class: 'stock-switch-copy' },
          h('strong', null, trText('¿Tiene seguro?', 'Is it insured?')),
          h('small', null, trText('Registra aseguradora, costo mensual/anual y alerta si vence en ≤ 30 días.', 'Tracks insurer, cost & renewal alerts ≤ 30d.'))
        )
      );
      fieldsList.push(h('div', { class: 'stock-expense-link-block' }, insSwitch, insDetails));
    }

    // Sección colapsada de Ciclo de Vida (Préstamo solo a Contactos Amistosos, Garantía, Serie, Próximo Service y Adjuntos)
    const friendContacts = getFriendContacts();
    stateObj.lent_to_contact_id = item?.lent_to_contact_id || null;
    lentToInput = h('input', {
      type: 'text',
      class: 'stock-input',
      value: stateObj.lent_to,
      placeholder: trText('Nombre de a quién se prestó…', 'Borrower name…'),
      maxLength: 100,
      onInput: () => {
        stateObj.lent_to_contact_id = null;
      },
    });
    const lentFriendChipsWrap = h('div', { class: 'uc-preset-chips', 'data-stock-lent-friends': '1' });
    const renderLentFriendChips = () => {
      clear(lentFriendChipsWrap);
      friendContacts.forEach((f) => {
        const active = stateObj.lent_to_contact_id === f.id;
        lentFriendChipsWrap.appendChild(
          h(
            'button',
            {
              type: 'button',
              class: `uc-chip${active ? ' is-active' : ''}`,
              'data-stock-lent-friend-id': f.id,
              onClick: () => {
                if (active) {
                  stateObj.lent_to_contact_id = null;
                  lentToInput.value = '';
                } else {
                  stateObj.lent_to_contact_id = f.id;
                  lentToInput.value = f.name;
                }
                renderLentFriendChips();
              },
            },
            f.name
          )
        );
      });
    };
    renderLentFriendChips();
    lentAtInput = h('input', { type: 'date', class: 'stock-input vnext-num', value: stateObj.lent_at ? String(stateObj.lent_at).slice(0, 10) : '' });
    warrantyInput = h('input', { type: 'date', class: 'stock-input vnext-num', value: stateObj.warranty_until ? String(stateObj.warranty_until).slice(0, 10) : '' });
    serialInput = h('input', { type: 'text', class: 'stock-input', value: stateObj.serial_number, placeholder: trText('Modelo / N° de serie…', 'Model / Serial #…'), maxLength: 120 });
    nextMaintInput = h('input', { type: 'date', class: 'stock-input vnext-num', value: stateObj.next_maintenance_at ? String(stateObj.next_maintenance_at).slice(0, 10) : '' });

    const attListEl = h('div', { class: 'stock-pill-selector' });
    const renderAtts = () => {
      clear(attListEl);
      stateObj.attachments.forEach((att, idx) => {
        attListEl.appendChild(
          h(
            'span',
            { class: 'stock-choice-pill is-active' },
            att.name,
            ' ',
            h(
              'button',
              {
                type: 'button',
                class: 'stock-att-x',
                onClick: () => {
                  stateObj.attachments.splice(idx, 1);
                  renderAtts();
                },
              },
              '×'
            )
          )
        );
      });
      attListEl.appendChild(
        h(
          'button',
          {
            type: 'button',
            class: 'stock-choice-pill is-add',
            onClick: async () => {
              try {
                const res = await callPickStockAttachment(item?.id || '');
                if (res && !res.cancelled && res.attachment) {
                  stateObj.attachments.push(res.attachment);
                  renderAtts();
                }
              } catch (err) {
                showToast(err?.message || trText('No se pudo adjuntar el archivo.', 'Could not attach file.'), 'error');
              }
            },
          },
          trText('+ Adjuntar PDF / Imagen', '+ Attach PDF / Image')
        )
      );
    };
    renderAtts();

    let extraOpen = Boolean(stateObj.lent_to || stateObj.warranty_until || stateObj.serial_number || stateObj.attachments.length > 0);
    const extraBody = h(
      'div',
      { class: 'stock-expense-link-details', style: { display: extraOpen ? 'flex' : 'none' } },
      h(
        'div',
        { class: 'stock-form-row-2' },
        h('label', { class: 'stock-field' }, h('span', { class: 'stock-field-label' }, trText('Prestado a… (solo Contactos Amistosos)', 'Lent to… (Friends only)')), friendContacts.length > 0 ? lentFriendChipsWrap : null, lentToInput),
        h('label', { class: 'stock-field' }, h('span', { class: 'stock-field-label' }, trText('Fecha de préstamo', 'Lent date')), lentAtInput)
      ),
      effectiveKind === 'durable'
        ? h(
            'div',
            { class: 'stock-form-row-2' },
            h('label', { class: 'stock-field' }, h('span', { class: 'stock-field-label' }, trText('Fin de garantía', 'Warranty end')), warrantyInput),
            h('label', { class: 'stock-field' }, h('span', { class: 'stock-field-label' }, trText('Próximo service', 'Next service')), nextMaintInput)
          )
        : null,
      h('label', { class: 'stock-field' }, h('span', { class: 'stock-field-label' }, trText('Modelo / N° de serie', 'Model / Serial number')), serialInput),
      h('div', { class: 'stock-field' }, h('span', { class: 'stock-field-label' }, trText('Comprobantes locales (factura / póliza)', 'Local receipts / policy')), attListEl),
      h('label', { class: 'stock-field' }, h('span', { class: 'stock-field-label' }, trText('Notas', 'Notes')), notesInput)
    );
    const extraToggleBtn = h(
      'button',
      {
        type: 'button',
        class: 'stock-collapse-toggle',
        onClick: () => {
          extraOpen = !extraOpen;
          extraBody.style.display = extraOpen ? 'flex' : 'none';
          extraToggleBtn.textContent = extraOpen
            ? trText('▾ Ocultar detalles opcionales (préstamo, garantía, comprobantes)', '▾ Hide optional details')
            : trText('▸ Más opciones: Prestado a, Garantía, Serie, Comprobante y Notas', '▸ More options: Lending, Warranty, Serial, Receipt & Notes');
        },
      },
      extraOpen
        ? trText('▾ Ocultar detalles opcionales (préstamo, garantía, comprobantes)', '▾ Hide optional details')
        : trText('▸ Más opciones: Prestado a, Garantía, Serie, Comprobante y Notas', '▸ More options: Lending, Warranty, Serial, Receipt & Notes')
    );

    fieldsList.push(h('div', { class: 'stock-collapsible-box' }, extraToggleBtn, extraBody));
  }

  if (!isEdit && effectiveKind !== 'consumable') {
    fieldsList.push(buildAccountAndExpenseSection({ subAccounts, stateObj }));
  }

  const submitBtn = h(
    'button',
    {
      type: 'button',
      class: 'vnext-pill-btn is-accent',
      'data-stock-form-submit': '1',
      onClick: async () => {
        const cleanName = nameInput.value.trim();
        if (!cleanName) {
          showToast(trText('Ingresá un nombre para continuar.', 'Enter a name to continue.'), 'error');
          nameInput.focus();
          return;
        }
        const finalCategory = newCatInput.value.trim() || stateObj.category || kindCats[0];
        const costNum = Math.max(0, safeNum(totalCostInput.value, 0));
        const payload = {
          ...(isEdit ? { id: item.id } : {}),
          name: cleanName,
          kind: effectiveKind,
          category: finalCategory,
          total_cost: costNum,
        };

        if (effectiveKind === 'consumable') {
          payload.mode = stateObj.mode;
          payload.unit_label = stateObj.mode === 'units' ? unitLabelInput.value.trim() || 'unidades' : '%';
          const repRaw = repCostInput.value.trim();
          payload.replacement_unit_cost = repRaw === '' ? null : Math.max(0, safeNum(repRaw, 0));
          payload.min_threshold = Math.max(0, safeNum(minThrInput.value, stateObj.mode === 'percent' ? 20 : 1));
          payload.expires_at = expiresInput.value.trim() || null;
          if (stateObj.mode === 'percent') {
            payload.remaining_pct = Math.max(0, Math.min(100, safeNum(remPctInput.value, 100)));
          } else {
            payload.initial_qty = Math.max(0.001, safeNum(initialQtyInput.value, 1));
            payload.remaining_qty = Math.max(0, safeNum(remainingQtyInput.value, payload.initial_qty));
          }
        } else {
          payload.mode = 'units';
          const qty = effectiveKind === 'collection' ? Math.max(1, Math.round(safeNum(initialQtyInput?.value, 1))) : 1;
          payload.initial_qty = qty;
          payload.remaining_qty = qty;
          payload.unit_label = effectiveKind === 'collection' ? 'ejemplares' : effectiveKind === 'clothing' ? 'prendas' : 'unidad';
          payload.estimated_value = estValInput.value.trim() === '' ? costNum : Math.max(0, safeNum(estValInput.value, costNum));
          payload.purchase_date = purchaseDateInput?.value.trim() || null;
          payload.condition = stateObj.condition;
          if (effectiveKind === 'clothing') {
            payload.size = stateObj._sizeInput?.value.trim() || null;
            payload.season = stateObj.season || 'all_year';
          }
          payload.notes = notesInput?.value.trim() || '';
          payload.valuation_mode = stateObj.valuation_mode;
          payload.valuation_usd_amount = usdAmtInput?.value.trim() === '' ? null : Math.max(0, safeNum(usdAmtInput?.value, 0));
          payload.valuation_usd_source = stateObj.valuation_usd_source;
          payload.valuation_condition_mult = stateObj.valuation_condition_mult;
          payload.lent_to = lentToInput?.value.trim() || null;
          payload.lent_to_contact_id = payload.lent_to ? stateObj.lent_to_contact_id || null : null;
          payload.lent_at = lentAtInput?.value.trim() || null;
          payload.warranty_until = warrantyInput?.value.trim() || null;
          payload.serial_number = serialInput?.value.trim() || '';
          payload.next_maintenance_at = nextMaintInput?.value.trim() || null;
          payload.attachments = stateObj.attachments;
          if (effectiveKind === 'collection' && !isEdit && stateObj.addToEntertainment) {
            payload.add_to_entertainment = true;
          }
          if (effectiveKind === 'durable') {
            payload.insurance = stateObj.insuranceEnabled
              ? {
                  enabled: true,
                  insurer: insurerInput?.value.trim() || '',
                  cost: Math.max(0, safeNum(insCostInput?.value, 0)),
                  period: stateObj.insurancePeriod,
                  expires_at: insExpInput?.value.trim() || null,
                  linked_recurring_id: item?.insurance?.linked_recurring_id || null,
                }
              : null;
            if (stateObj.insuranceEnabled && stateObj.linkInsuranceRecurring) {
              payload.link_insurance_recurring = true;
            }
          }
        }

        if (!isEdit && stateObj.registerExpense) {
          payload.register_expense = true;
          payload.expense_account_id = stateObj.expenseAccountId || null;
          payload.expense_category = stateObj.expenseCategory || 'survival';
        }

        submitBtn.disabled = true;
        try {
          await dispatchAction('treasury.stock.save', payload, { recordUndo: false });
          closeModal();
          showToast(
            isEdit
              ? trText(`"${cleanName}" actualizado.`, `"${cleanName}" updated.`)
              : trText(`"${cleanName}" guardado en Despensa y Stock.`, `"${cleanName}" saved.`),
            'success'
          );
          onSaved?.();
        } catch (err) {
          submitBtn.disabled = false;
          showToast(err?.message || trText('No se pudo guardar.', 'Could not save.'), 'error');
        }
      },
    },
    isEdit ? trText('Guardar cambios', 'Save changes') : trText('Guardar', 'Save')
  );

  const modalTitles = {
    consumable: isEdit ? trText('Editar consumible', 'Edit consumable') : trText('Nuevo consumible / despensa', 'New consumable'),
    collection: isEdit ? trText('Editar pieza de colección', 'Edit collection item') : trText('Agregar a Colección y Ocio', 'Add to Collection & Leisure'),
    durable: isEdit ? trText('Editar bien durable', 'Edit durable asset') : trText('Agregar Bien Durable', 'Add Durable Good'),
    clothing: isEdit ? trText('Editar prenda', 'Edit garment') : trText('Agregar Ropa / Calzado', 'Add Clothing / Footwear'),
  };

  openModal({
    title: modalTitles[effectiveKind] || modalTitles.consumable,
    body: h('div', { class: 'stock-modal-form' }, ...fieldsList),
    width: '580px',
    footer: [
      h('button', { type: 'button', class: 'vnext-pill-btn', onClick: () => closeModal() }, trText('Cancelar', 'Cancel')),
      submitBtn,
    ],
  });
  window.requestAnimationFrame(() => nameInput.focus());
}

// ----------------------------------------------------------------------------
// Modal Reposición (FIX porcentaje: 2 opciones claras: Recargar 100% vs +1 Repuesto)
// ----------------------------------------------------------------------------

function openRestockModal({ itemsToRestock = [], subAccounts = [], formatMoney, onRestocked } = {}) {
  const list = Array.isArray(itemsToRestock) ? itemsToRestock.filter((it) => it && (it.kind || 'consumable') === 'consumable') : [];
  if (list.length === 0) return;
  const isSingle = list.length === 1;
  const first = list[0];

  const stateObj = {
    registerExpense: false,
    expenseAccountId: subAccounts?.[0]?.id || '',
    expenseCategory: 'survival',
  };

  const entryModels = list.map((it) => {
    const isPercent = it.mode === 'percent';
    const defAdd = isPercent ? 1 : Math.max(1, Math.round((safeNum(it.initial_qty, 1) - safeNum(it.remaining_qty, 0)) * 100) / 100);
    const estCost = computeItemRestockEstimate(it);
    const model = {
      item: it,
      isPercent,
      restockAction: 'refill', // 'refill' | 'add_spare'
      qtyIn: !isPercent ? h('input', { type: 'number', class: 'stock-input vnext-num', min: '0.1', step: 'any', value: String(defAdd) }) : null,
      costIn: h('input', { type: 'number', class: 'stock-input vnext-num', min: '0', step: 'any', value: String(estCost), 'data-stock-restock-cost': it.id }),
    };
    return model;
  });

  const rowsEl = h(
    'div',
    { class: 'stock-restock-modal-list' },
    ...entryModels.map((m) => {
      const it = m.item;
      if (m.isPercent) {
        const modeChoiceWrap = h('div', { class: 'stock-segmented stock-restock-pct-choices' });
        const syncChoice = () => {
          clear(modeChoiceWrap);
          [
            { id: 'refill', label: trText('Recargar envase nuevo al 100%', 'Refill new container to 100%') },
            { id: 'add_spare', label: trText('Sumar envase de repuesto (+1 cerrado)', 'Add sealed spare (+1 closed)') },
          ].forEach((opt) => {
            modeChoiceWrap.appendChild(
              h(
                'button',
                {
                  type: 'button',
                  class: `stock-seg-btn${m.restockAction === opt.id ? ' is-active' : ''}`,
                  'data-stock-restock-option': opt.id,
                  onClick: () => {
                    m.restockAction = opt.id;
                    syncChoice();
                  },
                },
                opt.label
              )
            );
          });
        };
        syncChoice();
        return h(
          'div',
          { class: 'stock-restock-modal-pct-card' },
          h(
            'div',
            { class: 'stock-restock-modal-pct-head' },
            h(
              'div',
              { class: 'stock-restock-modal-info' },
              h('strong', null, it.name),
              h(
                'small',
                null,
                `${trText('Nivel actual', 'Current level')}: ${Math.round(safeNum(it.remaining_pct, 0))}%` +
                  (safeNum(it.sealed_spares, 0) > 0 ? ` · ${Math.round(safeNum(it.sealed_spares, 0))} ${trText('cerrados', 'sealed')}` : '')
              )
            ),
            h('label', { class: 'stock-field stock-field-inline' }, h('span', { class: 'stock-field-label' }, trText('Precio pagado ($)', 'Price paid ($)')), m.costIn)
          ),
          modeChoiceWrap
        );
      }

      return h(
        'div',
        { class: 'stock-restock-modal-row' },
        h(
          'div',
          { class: 'stock-restock-modal-info' },
          h('strong', null, it.name),
          h('small', null, `${trText('Actual', 'Now')}: ${formatQty(it.remaining_qty)} ${it.unit_label || 'u.'} · ${trText('promedio ponderado', 'weighted avg')}`)
        ),
        h('label', { class: 'stock-field stock-field-inline' }, h('span', { class: 'stock-field-label' }, trText('Sumar', 'Add')), m.qtyIn),
        h('label', { class: 'stock-field stock-field-inline' }, h('span', { class: 'stock-field-label' }, trText('Costo ($)', 'Cost ($)')), m.costIn)
      );
    })
  );

  const expenseLinkEl = buildAccountAndExpenseSection({ subAccounts, stateObj });

  const confirmBtn = h(
    'button',
    {
      type: 'button',
      class: 'vnext-pill-btn is-accent',
      'data-stock-restock-confirm': '1',
      onClick: async () => {
        confirmBtn.disabled = true;
        try {
          const payload = {
            items: entryModels.map((m) => ({
              id: m.item.id,
              ...(m.isPercent ? { restock_action: m.restockAction, add_spares: 1 } : { add_qty: Math.max(0.001, safeNum(m.qtyIn.value, 1)) }),
              cost: Math.max(0, safeNum(m.costIn.value, 0)),
            })),
            register_expense: stateObj.registerExpense,
            expense_account_id: stateObj.registerExpense ? stateObj.expenseAccountId || null : null,
            expense_category: stateObj.expenseCategory || 'survival',
          };
          await dispatchAction('treasury.stock.restock', payload, { recordUndo: false });
          closeModal();
          showToast(
            isSingle
              ? trText(`"${first.name}" repuesto correctamente.`, `"${first.name}" restocked.`)
              : trText(`${list.length} productos repuestos.`, `${list.length} items restocked.`),
            'success'
          );
          onRestocked?.();
        } catch (err) {
          confirmBtn.disabled = false;
          showToast(err?.message || trText('No se pudo reponer.', 'Could not restock.'), 'error');
        }
      },
    },
    isSingle ? trText('Confirmar reposición', 'Confirm restock') : trText(`Reponer ${list.length} ítems`, `Restock ${list.length} items`)
  );

  openModal({
    title: isSingle ? trText(`Reponer: ${first.name}`, `Restock: ${first.name}`) : trText(`Reponer lista (${list.length})`, `Restock list (${list.length})`),
    body: h('div', { class: 'stock-modal-form' }, rowsEl, expenseLinkEl),
    width: '580px',
    footer: [
      h('button', { type: 'button', class: 'vnext-pill-btn', onClick: () => closeModal() }, trText('Cancelar', 'Cancel')),
      confirmBtn,
    ],
  });
}

// ----------------------------------------------------------------------------
// Modal Importar / Vincular desde Entretenimiento (Colección y Ocio)
// ----------------------------------------------------------------------------

function openImportEntertainmentModal({ existingItems = [], onImported } = {}) {
  const mtItems = Array.isArray(store.commandState?.media_tracker?.items) ? store.commandState.media_tracker.items : [];
  const linkedIds = new Set(existingItems.map((it) => it.linked_entertainment_id).filter(Boolean));
  const eligibleKinds = new Set(['book', 'manga', 'boardgame', 'game']);
  const candidates = mtItems.filter((m) => m && m.id && !linkedIds.has(m.id) && eligibleKinds.has(String(m.kind || '').toLowerCase()));

  if (candidates.length === 0) {
    openModal({
      title: trText('Importar desde Entretenimiento', 'Import from Entertainment'),
      body: h(
        'div',
        { class: 'stock-empty-inline' },
        trText(
          'Todas tus obras físicas/coleccionables de Entretenimiento (Libros, Mangas, Juegos de mesa y Videojuegos) ya están vinculadas o todavía no cargaste ninguna.',
          'All eligible Entertainment entries (Books, Manga, Board Games, Video Games) are already linked or none exist yet.'
        )
      ),
      width: '480px',
      footer: [h('button', { type: 'button', class: 'vnext-pill-btn is-accent', onClick: () => closeModal() }, trText('Entendido', 'Got it'))],
    });
    return;
  }

  const rowsWrap = h(
    'div',
    { class: 'stock-restock-modal-list' },
    ...candidates.map((m) => {
      const costIn = h('input', { type: 'number', class: 'stock-input vnext-num', min: '0', step: 'any', placeholder: trText('Costo ($)', 'Cost ($)') });
      const importOneBtn = h(
        'button',
        {
          type: 'button',
          class: 'stock-action-pill is-restock',
          'data-stock-import-one': m.id,
          onClick: async () => {
            importOneBtn.disabled = true;
            try {
              const cost = Math.max(0, safeNum(costIn.value, 0));
              await dispatchAction(
                'treasury.stock.import_entertainment',
                {
                  entries: [
                    {
                      entertainment_id: m.id,
                      title: m.title || 'Sin título',
                      media_kind: m.kind || 'book',
                      total_cost: cost,
                      estimated_value: cost,
                      qty: 1,
                    },
                  ],
                },
                { recordUndo: false }
              );
              rowEl.remove();
              showToast(trText(`"${m.title}" importado y vinculado.`, `"${m.title}" imported & linked.`), 'success');
              onImported?.();
            } catch (err) {
              importOneBtn.disabled = false;
              showToast(err?.message || trText('No se pudo importar.', 'Import failed.'), 'error');
            }
          },
        },
        trText('+ Sumar', '+ Import')
      );
      const rowEl = h(
        'div',
        { class: 'stock-restock-modal-row' },
        h(
          'div',
          { class: 'stock-restock-modal-info' },
          h('strong', null, m.title || 'Sin título'),
          h('small', null, String(m.kind || 'book').toUpperCase())
        ),
        costIn,
        importOneBtn
      );
      return rowEl;
    })
  );

  openModal({
    title: trText('Importar / Vincular desde Entretenimiento', 'Import / Link from Entertainment'),
    body: h(
      'div',
      { class: 'stock-modal-form' },
      h('p', { class: 'stock-modal-sub' }, trText('Asigná el costo pagado y sumá cada obra en 1 clic sin duplicar carga.', 'Assign cost and add items in 1 click without duplicating data.')),
      rowsWrap
    ),
    width: '560px',
    footer: [h('button', { type: 'button', class: 'vnext-pill-btn', onClick: () => closeModal() }, trText('Cerrar', 'Close'))],
  });
}

// ----------------------------------------------------------------------------
// Modal Gastos del Bien (Mantenimiento / Service / Patente / Upgrade)
// ----------------------------------------------------------------------------

function openMaintenanceModal({ item, subAccounts = [], formatMoney, onSaved } = {}) {
  if (!item) return;
  const stateObj = {
    kind: 'service',
    registerExpense: false,
    expenseAccountId: subAccounts?.[0]?.id || '',
    expenseCategory: 'survival',
  };
  const conceptIn = h('input', { type: 'text', class: 'stock-input', placeholder: trText('Ej. Cambio de aceite, patente, pasta térmica…', 'e.g. Service, tax, repair…'), maxLength: 160 });
  const costIn = h('input', { type: 'number', class: 'stock-input vnext-num', min: '0', step: 'any', placeholder: '0' });
  const dateIn = h('input', { type: 'date', class: 'stock-input vnext-num', value: todayIso() });
  const nextServiceIn = h('input', { type: 'date', class: 'stock-input vnext-num', value: item.next_maintenance_at ? String(item.next_maintenance_at).slice(0, 10) : '' });

  const kindPills = h('div', { class: 'stock-pill-selector' });
  const renderKindPills = () => {
    clear(kindPills);
    MAINTENANCE_KINDS.forEach((k) => {
      kindPills.appendChild(
        h(
          'button',
          {
            type: 'button',
            class: `stock-choice-pill${stateObj.kind === k.id ? ' is-active' : ''}`,
            onClick: () => {
              stateObj.kind = k.id;
              renderKindPills();
            },
          },
          trText(k.labelEs, k.labelEn)
        )
      );
    });
  };
  renderKindPills();

  const m12 = computeItemMaintenance12m(item);
  const historyRows = Array.isArray(item.maintenance_log) ? [...item.maintenance_log].reverse().slice(0, 8) : [];

  const saveBtn = h(
    'button',
    {
      type: 'button',
      class: 'vnext-pill-btn is-accent',
      'data-stock-maint-submit': '1',
      onClick: async () => {
        const concept = conceptIn.value.trim();
        if (!concept) {
          showToast(trText('Describí el gasto o mantenimiento.', 'Enter a description.'), 'error');
          return;
        }
        saveBtn.disabled = true;
        try {
          await dispatchAction(
            'treasury.stock.maintenance.add',
            {
              id: item.id,
              kind: stateObj.kind,
              concept,
              cost: Math.max(0, safeNum(costIn.value, 0)),
              date: dateIn.value || todayIso(),
              next_maintenance_at: nextServiceIn.value || null,
              register_expense: stateObj.registerExpense,
              expense_account_id: stateObj.registerExpense ? stateObj.expenseAccountId || null : null,
              expense_category: stateObj.expenseCategory || 'survival',
            },
            { recordUndo: false }
          );
          closeModal();
          showToast(trText('Gasto del bien registrado.', 'Asset expense logged.'), 'success');
          onSaved?.();
        } catch (err) {
          saveBtn.disabled = false;
          showToast(err?.message || trText('No se pudo registrar el gasto.', 'Could not save expense.'), 'error');
        }
      },
    },
    trText('Registrar gasto', 'Log expense')
  );

  openModal({
    title: trText(`Gastos del bien · ${item.name}`, `Asset expenses · ${item.name}`),
    body: h(
      'div',
      { class: 'stock-modal-form' },
      h(
        'div',
        { class: 'stock-maint-summary vnext-num' },
        `${trText('Mantenimiento últimos 12 meses', 'Last 12m maintenance')}: ${formatMoney(Math.round(m12 * 100))} · ${trText('Costo mensual real (seguro + mant.)', 'Real monthly ownership')}: ${formatMoney(Math.round(computeItemMonthlyOwnership(item) * 100))}/mes`
      ),
      h('div', { class: 'stock-field' }, h('span', { class: 'stock-field-label' }, trText('Tipo de gasto', 'Expense type')), kindPills),
      h('label', { class: 'stock-field' }, h('span', { class: 'stock-field-label' }, trText('Concepto', 'Description')), conceptIn),
      h(
        'div',
        { class: 'stock-form-row-3' },
        h('label', { class: 'stock-field' }, h('span', { class: 'stock-field-label' }, trText('Costo ($)', 'Cost ($)')), costIn),
        h('label', { class: 'stock-field' }, h('span', { class: 'stock-field-label' }, trText('Fecha', 'Date')), dateIn),
        h('label', { class: 'stock-field' }, h('span', { class: 'stock-field-label' }, trText('Próx. service', 'Next service')), nextServiceIn)
      ),
      buildAccountAndExpenseSection({ subAccounts, stateObj }),
      historyRows.length > 0
        ? h(
            'div',
            { class: 'stock-maint-history' },
            h('span', { class: 'stock-field-label' }, trText('Historial reciente', 'Recent history')),
            ...historyRows.map((ev) =>
              h(
                'div',
                { class: 'stock-maint-history-row vnext-num' },
                h('span', null, `${String(ev.date || '').slice(0, 10)} · ${ev.concept}`),
                h('strong', null, formatMoney(Math.round(safeNum(ev.cost, 0) * 100)))
              )
            )
          )
        : null
    ),
    width: '560px',
    footer: [
      h('button', { type: 'button', class: 'vnext-pill-btn', onClick: () => closeModal() }, trText('Cerrar', 'Close')),
      saveBtn,
    ],
  });
}

// ----------------------------------------------------------------------------
// Modal Dar de Baja (Vendido | Roto | Regalado)
// ----------------------------------------------------------------------------

function openRetireModal({ item, subAccounts = [], onRetired } = {}) {
  if (!item) return;
  const stateObj = {
    reason: 'sold',
    registerIncome: true,
    incomeAccountId: subAccounts?.[0]?.id || '',
  };
  const soldAmtIn = h('input', {
    type: 'number',
    class: 'stock-input vnext-num',
    min: '0',
    step: 'any',
    value: String(Math.round(safeNum(item.estimated_value ?? item.total_cost, 0))),
  });
  const reasonWrap = h('div', { class: 'stock-pill-selector' });
  const accWrap = h('div', { class: 'stock-pill-selector' });

  const renderAccs = () => {
    clear(accWrap);
    (subAccounts || []).forEach((acc) => {
      accWrap.appendChild(
        h(
          'button',
          {
            type: 'button',
            class: `stock-choice-pill${stateObj.incomeAccountId === acc.id ? ' is-active' : ''}`,
            onClick: () => {
              stateObj.incomeAccountId = acc.id;
              renderAccs();
            },
          },
          acc.name || acc.id
        )
      );
    });
  };
  renderAccs();

  const incSwitch = h(
    'button',
    {
      type: 'button',
      role: 'switch',
      'aria-checked': 'true',
      class: 'stock-switch-row is-on',
      onClick: () => {
        stateObj.registerIncome = !stateObj.registerIncome;
        incSwitch.classList.toggle('is-on', stateObj.registerIncome);
        incSwitch.setAttribute('aria-checked', stateObj.registerIncome ? 'true' : 'false');
        accWrap.style.display = stateObj.registerIncome ? 'flex' : 'none';
      },
    },
    h('span', { class: 'stock-switch-track' }, h('span', { class: 'stock-switch-thumb' })),
    h('span', { class: 'stock-switch-copy' }, h('strong', null, trText('Registrar el ingreso de venta en Movimientos', 'Log sale income in Ledger')))
  );

  const soldBlock = h(
    'div',
    { class: 'stock-expense-link-block' },
    h('label', { class: 'stock-field' }, h('span', { class: 'stock-field-label' }, trText('Monto cobrado por la venta ($)', 'Sale amount received ($)')), soldAmtIn),
    incSwitch,
    accWrap
  );

  const renderReasons = () => {
    clear(reasonWrap);
    const reasonOpts =
      item.kind === 'clothing'
        ? [
            { id: 'sold', label: trText('Vendido', 'Sold') },
            { id: 'donated', label: trText('Donado', 'Donated') },
            { id: 'discarded', label: trText('Descartado', 'Discarded') },
          ]
        : [
            { id: 'sold', label: trText('Vendido', 'Sold') },
            { id: 'broken', label: trText('Roto / Fin de vida', 'Broken / End of life') },
            { id: 'gifted', label: trText('Regalado / Donado', 'Gifted / Donated') },
          ];
    reasonOpts.forEach((r) => {
      reasonWrap.appendChild(
        h(
          'button',
          {
            type: 'button',
            class: `stock-choice-pill${stateObj.reason === r.id ? ' is-active' : ''}`,
            onClick: () => {
              stateObj.reason = r.id;
              soldBlock.style.display = r.id === 'sold' ? 'flex' : 'none';
              renderReasons();
            },
          },
          r.label
        )
      );
    });
  };
  renderReasons();

  const confirmBtn = h(
    'button',
    {
      type: 'button',
      class: 'vnext-pill-btn is-accent',
      'data-stock-retire-confirm': '1',
      onClick: async () => {
        confirmBtn.disabled = true;
        try {
          await dispatchAction(
            'treasury.stock.retire',
            {
              id: item.id,
              reason: stateObj.reason,
              sold_amount: stateObj.reason === 'sold' ? Math.max(0, safeNum(soldAmtIn.value, 0)) : 0,
              register_income: stateObj.reason === 'sold' && stateObj.registerIncome,
              income_account_id: stateObj.incomeAccountId || null,
            },
            { recordUndo: false }
          );
          closeModal();
          showToast(trText(`"${item.name}" dado de baja del patrimonio activo.`, `"${item.name}" retired from active assets.`), 'info');
          onRetired?.();
        } catch (err) {
          confirmBtn.disabled = false;
          showToast(err?.message || trText('No se pudo dar de baja.', 'Could not retire item.'), 'error');
        }
      },
    },
    trText('Confirmar baja', 'Confirm retirement')
  );

  openModal({
    title: trText(`Dar de baja · ${item.name}`, `Retire · ${item.name}`),
    body: h(
      'div',
      { class: 'stock-modal-form' },
      h('p', { class: 'stock-modal-sub' }, trText('Retirá el bien del patrimonio activo sin borrar tu historial.', 'Remove from active net worth while preserving history.')),
      h('div', { class: 'stock-field' }, h('span', { class: 'stock-field-label' }, trText('Motivo', 'Reason')), reasonWrap),
      soldBlock
    ),
    width: '480px',
    footer: [
      h('button', { type: 'button', class: 'vnext-pill-btn', onClick: () => closeModal() }, trText('Cancelar', 'Cancel')),
      confirmBtn,
    ],
  });
}

function openCategoryModal({ kind, categories, onSaved }) {
  const input = h('input', {
    type: 'text',
    class: 'stock-input',
    placeholder: trText('Ej. Mascotas, Farmacia, Vinilos, Audio…', 'e.g. Pets, Pharmacy, Vinyls, Audio…'),
    maxLength: 60,
  });
  const saveBtn = h(
    'button',
    {
      type: 'button',
      class: 'vnext-pill-btn is-accent',
      onClick: async () => {
        const name = input.value.trim();
        if (!name) return;
        saveBtn.disabled = true;
        try {
          await dispatchAction('treasury.stock.category.save', { name, kind }, { recordUndo: false });
          closeModal();
          showToast(trText(`Categoría "${name}" guardada.`, `Category "${name}" saved.`), 'success');
          onSaved?.();
        } catch (err) {
          saveBtn.disabled = false;
          showToast(err?.message || trText('No se pudo crear la categoría.', 'Could not create category.'), 'error');
        }
      },
    },
    trText('Agregar categoría', 'Add category')
  );
  openModal({
    title: trText('Nueva categoría', 'New category'),
    body: h(
      'div',
      { class: 'stock-modal-form' },
      h('label', { class: 'stock-field' }, h('span', { class: 'stock-field-label' }, trText('Nombre', 'Name')), input),
      h(
        'div',
        { class: 'stock-field' },
        h('span', { class: 'stock-field-label' }, trText('Categorías actuales en esta vista', 'Current categories')),
        h('div', { class: 'stock-pill-selector' }, ...categories.map((c) => h('span', { class: 'stock-choice-pill is-readonly' }, c)))
      )
    ),
    width: '440px',
    footer: [
      h('button', { type: 'button', class: 'vnext-pill-btn', onClick: () => closeModal() }, trText('Cerrar', 'Close')),
      saveBtn,
    ],
  });
  window.requestAnimationFrame(() => input.focus());
}

// ----------------------------------------------------------------------------
// Render principal de "Despensa y Stock" (3 sub-vistas + KPIs/Gráficos dinámicos)
// ----------------------------------------------------------------------------

export function buildStockPantryView({
  tr,
  subAccounts = [],
  anchorYm = '',
  formatMoney = (c) => formatCents(c),
  marketState = null,
  onRefresh,
  onOpenEntertainment,
} = {}) {
  const jump = window.__apexStockJump;
  if (jump && typeof jump === 'object') {
    window.__apexStockJump = null;
    if (jump.kind && ['consumable', 'collection', 'durable', 'clothing', 'documents'].includes(jump.kind)) {
      _activeSubKind = jump.kind;
    }
    if (typeof jump.query === 'string') {
      _searchQuery = jump.query;
      _activeCatFilter = 'all';
    }
  }
  const privacy = Boolean(store.privacyMode);
  const fmtCurrency = (val) => (privacy ? '••••' : formatMoney(Math.round(safeNum(val, 0) * 100)));
  const pal = resolveLiveThemePalette();
  const mState = getFinanceMotionState();
  const isLiveMotion = mState.isLive;
  const usdRates = resolveActiveUsdRates(tr, marketState);

  const { items: allRawItems, log, categoriesByKind } = getStockInventory(tr);
  const activeAll = allRawItems.filter((it) => !it.status || it.status === 'active');

  const countByKind = {
    consumable: activeAll.filter((it) => (it.kind || 'consumable') === 'consumable').length,
    collection: activeAll.filter((it) => it.kind === 'collection').length,
    durable: activeAll.filter((it) => it.kind === 'durable').length,
    clothing: activeAll.filter((it) => it.kind === 'clothing').length,
  };

  // Contenedores reactivos (re-renderizado instantáneo al cambiar sub-vista, categoría, búsqueda, vista o toggle de gráficos)
  const rootEl = h('div', { class: 'fin-vnext-shell stock-vnext-shell', 'data-fin-stock-view': '1' });

  const renderInner = () => {
    clear(rootEl);

    const kindItems = activeAll.filter((it) => (it.kind || 'consumable') === _activeSubKind);
    const kindCategories = categoriesByKind[_activeSubKind] || DEFAULT_STOCK_CATEGORIES_BY_KIND[_activeSubKind];
    if (_activeCatFilter !== 'all' && _activeCatFilter !== '__lent__' && !kindCategories.includes(_activeCatFilter)) {
      _activeCatFilter = 'all';
    }

    const q = _searchQuery.trim().toLowerCase();
    const filteredItems = kindItems.filter((it) => {
      if (_activeCatFilter === '__lent__') {
        if (!it.lent_to) return false;
      } else if (_activeCatFilter !== 'all' && it.category !== _activeCatFilter) {
        return false;
      }
      if (q) {
        const hay = `${it.name || ''} ${it.category || ''} ${it.unit_label || ''} ${it.notes || ''} ${it.lent_to || ''} ${it.serial_number || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    // Ordenamiento limpio
    const sortedItems = [...filteredItems].sort((a, b) => {
      if (_sortBy === 'name') return String(a.name || '').localeCompare(String(b.name || ''));
      if (_sortBy === 'level_asc') return computeItemPercent(a) - computeItemPercent(b);
      if (_sortBy === 'expiry') {
        const da = daysUntilIso(a.expires_at || a.insurance?.expires_at || a.warranty_until) ?? 99999;
        const db = daysUntilIso(b.expires_at || b.insurance?.expires_at || b.warranty_until) ?? 99999;
        return da - db;
      }
      return computeItemRemainingValue(b, { usdRates, marketState }) - computeItemRemainingValue(a, { usdRates, marketState });
    });

    // Métricas 100% sensibles a la sub-vista Y categoría seleccionada!
    const metrics = computeStockMetricsClient(tr, anchorYm, { filterItems: filteredItems, marketState });
    const timeline = buildStockTimelineSeries(filteredItems, log, metrics.stock_valuated_total);

    // 1. Sub-barra 3D interna de 5 vistas (incluye Bóveda Documental y Garantías)
    const vaultDocsCount = getVaultDocuments().length;
    const subTabs = [
      { id: 'consumable', label: trText('Consumibles y Despensa', 'Consumables & Pantry'), count: countByKind.consumable, icon: 'pantry_box' },
      { id: 'collection', label: trText('Colección y Ocio', 'Collection & Leisure'), count: countByKind.collection, icon: 'book_color' },
      { id: 'durable', label: trText('Bienes Durables', 'Durable Goods'), count: countByKind.durable, icon: 'zap_color' },
      { id: 'clothing', label: trText('Ropa y Calzado', 'Clothing & Footwear'), count: countByKind.clothing, icon: 'sparkle_color' },
      { id: 'documents', label: trText('Documentos y Garantías', 'Documents & Warranties'), count: vaultDocsCount, icon: 'shield_color' },
    ];

    const subNavBar = h(
      'nav',
      {
        class: 'fin-subnav-3d stock-subnav-3d',
        role: 'tablist',
        'aria-label': trText('Sub-vistas de Despensa y Stock', 'Pantry & Stock sub-views'),
        'data-stock-subnav': '1',
      },
      ...subTabs.map((st) => {
        const active = _activeSubKind === st.id;
        return h(
          'button',
          {
            type: 'button',
            role: 'tab',
            'aria-selected': active ? 'true' : 'false',
            class: `fin-subnav-3d-btn stock-subnav-btn${active ? ' active' : ''}`,
            'data-stock-subtab': st.id,
            onClick: () => {
              if (_activeSubKind === st.id) return;
              _activeSubKind = st.id;
              _activeCatFilter = 'all';
              _cardsPageLimit = 12;
              renderInner();
            },
          },
          h('span', { class: 'stock-subnav-ico', 'aria-hidden': 'true' }, lottieIcon(st.icon, { size: 18, trigger: 'hover' })),
          h('span', { class: 'stock-subnav-lbl' }, st.label),
          h('span', { class: 'stock-subnav-cnt vnext-num' }, String(st.count))
        );
      })
    );

    if (_activeSubKind === 'documents') {
      rootEl.appendChild(subNavBar);
      rootEl.appendChild(buildVaultDocumentsSubView({ onRefresh: () => { renderInner(); onRefresh?.(); } }));
      return;
    }

    // 2. Cabecera limpia + Toggle Ver/Ocultar Gráficos + Acciones contextuales
    const addLabel =
      _activeSubKind === 'collection'
        ? trText('Agregar a colección', 'Add to collection')
        : _activeSubKind === 'durable'
          ? trText('Agregar bien', 'Add asset')
          : _activeSubKind === 'clothing'
            ? trText('Agregar prenda', 'Add garment')
            : trText('Agregar al stock', 'Add to stock');

    const headerBar = h(
      'div',
      { class: 'fin-vnext-top-bar stock-vnext-top-bar', 'data-stock-header': '1' },
      h(
        'div',
        { class: 'fin-vnext-heading' },
        h('span', { class: 'stock-title-ico', 'aria-hidden': 'true' }, lottieIcon('pantry_box', { size: 28, trigger: 'hover' })),
        h(
          'div',
          null,
          h('h2', { class: 'fin-vnext-title', 'data-kinetic-title': '1' }, trText('Despensa y Stock', 'Pantry & Stock')),
          h(
            'span',
            { class: 'fin-vnext-period-tag' },
            trText('Inventario y patrimonio físico · Independiente de tu Liquidez', 'Physical inventory & assets · Separate from Liquidity')
          )
        )
      ),
      h(
        'div',
        { class: 'fin-vnext-top-actions' },
        h(
          'button',
          {
            type: 'button',
            class: `vnext-pill-btn${_showCharts ? ' is-active-soft' : ''}`,
            'data-stock-toggle-charts': '1',
            'aria-pressed': _showCharts ? 'true' : 'false',
            onClick: () => {
              _showCharts = !_showCharts;
              saveBoolPref('apex_stock_show_charts', _showCharts);
              renderInner();
            },
          },
          lucideIcon(_showCharts ? 'eye-off' : 'bar-chart-2', 14),
          h('span', null, _showCharts ? trText('Ocultar gráficos', 'Hide charts') : trText('Ver gráficos', 'Show charts'))
        ),
        _activeSubKind === 'collection'
          ? h(
              'button',
              {
                type: 'button',
                class: 'vnext-pill-btn',
                'data-stock-import-ent': '1',
                onClick: () => openImportEntertainmentModal({ existingItems: activeAll, onImported: onRefresh }),
              },
              lucideIcon('sparkles', 14),
              h('span', null, trText('Importar desde Entretenimiento', 'Import from Entertainment'))
            )
          : null,
        h(
          'button',
          {
            type: 'button',
            class: 'vnext-pill-btn',
            'data-stock-add-cat-btn': '1',
            onClick: () => openCategoryModal({ kind: _activeSubKind, categories: kindCategories, onSaved: onRefresh }),
          },
          lucideIcon('plus', 14),
          h('span', null, trText('Categoría', 'Category'))
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'vnext-pill-btn is-accent',
            'data-stock-add-btn': '1',
            style: { '--vnext-btn-bg': pal.accentHex, '--vnext-btn-ink': pal.accentInk },
            onClick: () =>
              openStockItemModal({
                kind: _activeSubKind,
                categoriesByKind,
                subAccounts,
                tr,
                marketState,
                onSaved: onRefresh,
              }),
          },
          lucideIcon('plus', 14),
          h('span', null, addLabel)
        )
      )
    );

    // Píldora indicadora de análisis activo cuando hay categoría o filtro aplicado
    const isFiltered = _activeCatFilter !== 'all' || Boolean(q);
    const filterBanner = isFiltered
      ? h(
          'div',
          { class: 'stock-analyzing-pill', 'data-stock-analyzing-banner': '1' },
          h(
            'span',
            null,
            `${trText('Analizando', 'Analyzing')}: ${_activeCatFilter === '__lent__' ? trText('Prestados', 'Lent') : _activeCatFilter === 'all' ? `"${_searchQuery.trim()}"` : _activeCatFilter} (${filteredItems.length})`
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'stock-clear-filter-btn',
              'data-stock-clear-filter': '1',
              onClick: () => {
                _activeCatFilter = 'all';
                _searchQuery = '';
                renderInner();
              },
            },
            trText('Ver todo', 'Show all')
          )
        )
      : null;

    // 3. 4 KPIs contextuales por sub-vista (recalculados al instante según filtro activo)
    let kpiDefs = [];
    if (_activeSubKind === 'consumable') {
      const showInf = metrics.stock_inflation_savings > 0 && metrics.stock_autonomy_days <= 0;
      kpiDefs = [
        {
          id: 'stock-value',
          label: trText('Valor en Stock', 'Stock Value'),
          value: fmtCurrency(metrics.consumables_total),
          highlighted: true,
          sparkValues: timeline.stockSeries,
          sparkColor: pal.accentInk,
          sub: `${metrics.total_items} ${trText('consumibles', 'consumables')} · ${trText('No líquido', 'Non-liquid')}`,
          help: {
            title: trText('Valor en Stock (Consumibles)', 'Consumables Stock Value'),
            summary: trText('Dinero convertido en mercadería guardada en casa, separado de tu plata líquida.', 'Money converted into household goods on hand, separate from cash.'),
          },
        },
        {
          id: 'stock-consumed',
          label: trText('Consumo real del mes', 'Real Monthly Consumption'),
          value: fmtCurrency(metrics.stock_monthly_consumed),
          highlighted: false,
          sparkValues: timeline.consumedSeries,
          sparkColor: pal.critHex,
          sub: trText('Desgaste efectivo por uso (−1 y slider %)', 'Actual monthly wear from −1 & % sliders'),
          help: {
            title: trText('Consumo real vs. Pago', 'Real Consumption vs. Cash Out'),
            summary: trText('Refleja lo que efectivamente consumiste este mes, distinto a cuando hacés una compra grande para stockearte.', 'Tracks actual consumption this month rather than lump-sum purchases.'),
          },
        },
        {
          id: 'stock-restock',
          label: trText('Por reponer', 'To Restock'),
          value: fmtCurrency(metrics.stock_restock_cost),
          highlighted: false,
          sparkValues: timeline.addedSeries,
          sparkColor: metrics.low_stock_count > 0 ? pal.warnHex : pal.okHex,
          sub:
            metrics.low_stock_count > 0
              ? `${metrics.low_stock_count} ${trText(metrics.low_stock_count === 1 ? 'ítem debajo del mínimo' : 'ítems debajo del mínimo', 'items below min')}`
              : trText('Sin faltantes urgentes', 'All stocked'),
          help: {
            title: trText('Próxima reposición', 'Next Restock'),
            summary: trText('Incluye tanto ítems por unidades como por nivel % por debajo de su mínimo.', 'Includes both unit-mode and %-level items below minimum threshold.'),
          },
        },
        {
          id: 'stock-autonomy',
          label: trText('Autonomía / Ahorro', 'Autonomy / Savings'),
          value: showInf
            ? fmtCurrency(metrics.stock_inflation_savings)
            : metrics.stock_autonomy_days > 0
              ? privacy
                ? '••••'
                : `${Math.round(metrics.stock_autonomy_days)} ${trText('días', 'days')}`
              : trText('Sin ritmo aún', 'No pace yet'),
          highlighted: false,
          sparkValues: timeline.stockSeries.map((v, i) => Math.max(0, v - timeline.consumedSeries[i])),
          sparkColor: pal.accentHex,
          sub:
            metrics.stock_inflation_savings > 0 && !showInf
              ? `${trText('Ahorro por stockeo', 'Stocking savings')}: ${fmtCurrency(metrics.stock_inflation_savings)}`
              : trText('Cobertura según consumo de los últimos 30d', 'Coverage based on last 30d usage'),
          help: {
            title: trText('Autonomía y Ahorro por stockeo', 'Runway & Stocking Savings'),
            summary: trText('Estima días de cobertura y ahorro frente al precio actual de reposición.', 'Estimates days of coverage and savings against current replacement price.'),
          },
        },
      ];
    } else if (_activeSubKind === 'collection') {
      const colVals = sortedItems.slice(0, 8).map((it) => computeItemRemainingValue(it, { usdRates, marketState }));
      kpiDefs = [
        {
          id: 'stock-value',
          label: trText('Valor de Colección', 'Collection Value'),
          value: fmtCurrency(metrics.collection_total),
          highlighted: true,
          sparkValues: colVals.length >= 2 ? colVals : [0, metrics.collection_total],
          sparkColor: pal.accentInk,
          sub: `${metrics.total_items} ${trText('títulos', 'titles')} · ${trText('Patrimonio cultural', 'Cultural assets')}`,
          help: {
            title: trText('Valor de Colección y Ocio', 'Collection & Leisure Value'),
            summary: trText('Suma el valor actual estimado de libros, mangas, juegos de mesa, videojuegos y coleccionables activos.', 'Sums estimated value of active books, manga, board games, and collectibles.'),
          },
        },
        {
          id: 'stock-col-count',
          label: trText('Total de ítems', 'Total Items'),
          value: privacy ? '••••' : String(metrics.total_ejemplares || metrics.total_items),
          highlighted: false,
          sparkValues: [1, Math.max(1, metrics.total_items), Math.max(1, metrics.total_ejemplares)],
          sparkColor: pal.accentHex,
          sub: `${metrics.total_items} ${trText('fichas', 'entries')}${metrics.lent_count > 0 ? ` · ${metrics.lent_count} ${trText('prestados', 'lent')}` : ''}`,
          help: {
            title: trText('Ejemplares en Colección', 'Collection Copies'),
            summary: trText('Contabiliza todos los volúmenes/ejemplares activos de tu biblioteca y ludoteca.', 'Counts all active copies/volumes in your collection.'),
          },
        },
        {
          id: 'stock-col-linked',
          label: trText('Vinculados a Entretenimiento', 'Linked to Entertainment'),
          value: privacy ? '••••' : `${metrics.linked_entertainment_count} / ${metrics.total_items}`,
          highlighted: false,
          sparkValues: [0, metrics.linked_entertainment_count, Math.max(1, metrics.total_items)],
          sparkColor: pal.okHex,
          sub: trText('Sincronizados con tu catálogo cultural', 'Linked to your Entertainment catalog'),
          help: {
            title: trText('Conexión con Entretenimiento', 'Entertainment Sync'),
            summary: trText('Podés importar obras existentes desde Entretenimiento o saltar directo a su ficha en 1 clic.', 'Import works directly from Entertainment or jump to their detail card in 1 click.'),
          },
        },
        {
          id: 'stock-col-topcat',
          label: trText('Categoría principal', 'Top Category'),
          value: metrics.top_category_name,
          highlighted: false,
          sparkValues: [0, metrics.top_category_val],
          sparkColor: pal.warnHex,
          sub: metrics.top_category_val > 0 ? fmtCurrency(metrics.top_category_val) : trText('Sin ítems aún', 'No items yet'),
          help: {
            title: trText('Rubro con mayor peso', 'Leading Category'),
            summary: trText('Indica en qué categoría de colección concentrás mayor valor estimado.', 'Shows which collection category holds the most estimated value.'),
          },
        },
      ];
    } else if (_activeSubKind === 'clothing') {
      const clothVals = sortedItems.slice(0, 8).map((it) => computeItemRemainingValue(it, { usdRates, marketState }));
      const sc = metrics.clothing_seasons || {};
      const topSeasonEntry = Object.entries(sc).sort((a, b) => b[1] - a[1])[0];
      const topSeasonLabel = topSeasonEntry && topSeasonEntry[1] > 0 ? `${seasonLabel(topSeasonEntry[0])} (${topSeasonEntry[1]})` : '—';
      kpiDefs = [
        {
          id: 'stock-value',
          label: trText('Valor estimado del guardarropa', 'Estimated Wardrobe Value'),
          value: fmtCurrency(metrics.clothing_total),
          highlighted: true,
          sparkValues: clothVals.length >= 2 ? clothVals : [0, metrics.clothing_total],
          sparkColor: pal.accentInk,
          sub: trText('Incluido en Patrimonio Total Real (no liquidez)', 'Included in Real Total Net Worth (non-liquid)'),
          help: {
            title: trText('Valor estimado del guardarropa', 'Estimated Wardrobe Value'),
            summary: trText('Suma el valor estimado de tus prendas activas (manual, IPC o USD) dentro de tu Patrimonio Total Real sin afectar tu Liquidez.', 'Sums active wardrobe value inside Real Total Net Worth without affecting Liquidity.'),
          },
        },
        {
          id: 'stock-cloth-count',
          label: trText('Total de prendas', 'Total Garments'),
          value: privacy ? '••••' : String(metrics.clothing_count),
          highlighted: false,
          sparkValues: [0, metrics.clothing_count],
          sparkColor: pal.accentHex,
          sub: `${trText('Categoría líder', 'Top type')}: ${metrics.top_category_name}`,
          help: {
            title: trText('Total de prendas activas', 'Total Active Garments'),
            summary: trText('Cantidad total de prendas y calzado activos en el filtro actual.', 'Total count of active clothing and footwear in the current filter.'),
          },
        },
        {
          id: 'stock-cloth-season',
          label: trText('Prendas por temporada / estado', 'By Season / Condition'),
          value: privacy ? '••••' : topSeasonLabel,
          highlighted: false,
          sparkValues: [sc.summer || 0, sc.mid_season || 0, sc.winter || 0, sc.all_year || 0],
          sparkColor: pal.okHex,
          sub: `☀️ ${sc.summer || 0} · ❄️ ${sc.winter || 0} · 🍂 ${sc.mid_season || 0} · 🗓️ ${sc.all_year || 0}`,
          help: {
            title: trText('Distribución estacional', 'Seasonal Breakdown'),
            summary: trText('Muestra cuántas prendas tenés para Verano, Invierno, Media estación y Todo el año.', 'Shows garments across Summer, Winter, Mid-season, and All year.'),
          },
        },
        {
          id: 'stock-cloth-donate',
          label: trText('Para donar o renovar', 'To Donate or Renew'),
          value: privacy ? '••••' : String(metrics.clothing_donate_count),
          highlighted: false,
          sparkValues: [0, metrics.clothing_donate_count],
          sparkColor: metrics.clothing_donate_count > 0 ? pal.warnHex : pal.okHex,
          sub:
            metrics.clothing_donate_count > 0
              ? trText('Marcadas como Gastado o Para donar/vender', 'Marked Worn or To donate/sell')
              : trText('Guardarropa en buen estado', 'Wardrobe in good condition'),
          help: {
            title: trText('Prendas para donar o renovar', 'Garments to Donate or Renew'),
            summary: trText('Detecta prendas marcadas como Gastado o Para donar/vender para darlas de baja o venderlas.', 'Highlights worn or donate/sell garments ready to retire or sell.'),
          },
        },
      ];
    } else {
      // Bienes Durables
      const durVals = sortedItems.slice(0, 8).map((it) => computeItemRemainingValue(it, { usdRates, marketState }));
      kpiDefs = [
        {
          id: 'stock-value',
          label: trText('Valor estimado en Bienes', 'Estimated Assets Value'),
          value: fmtCurrency(metrics.durables_total),
          highlighted: true,
          sparkValues: durVals.length >= 2 ? durVals : [0, metrics.durables_total],
          sparkColor: pal.accentInk,
          sub: `${metrics.total_items} ${trText('bienes activos', 'active assets')} · ${trText('Sin amortización forzada', 'No forced depreciation')}`,
          help: {
            title: trText('Valor simple y comprensible', 'Simple User Valuation'),
            summary: trText('Suma tu valor estimado (manual, anclado a USD o ajustado por IPC) sin fórmulas contables rígidas ni amortizaciones forzadas.', 'Uses your real estimate (manual, USD-pegged, or CPI-adjusted) with zero rigid accounting depreciation.'),
          },
        },
        {
          id: 'stock-dur-insured',
          label: trText('Bienes asegurados', 'Insured Assets'),
          value: privacy ? '••••' : `${metrics.insured_count} / ${metrics.total_items}`,
          highlighted: false,
          sparkValues: [0, metrics.insured_count, Math.max(1, metrics.total_items)],
          sparkColor: metrics.expiring_insurance_count > 0 ? pal.warnHex : pal.okHex,
          sub:
            metrics.expiring_insurance_count > 0
              ? `${metrics.expiring_insurance_count} ${trText('póliza(s) por vencer ≤ 30d', 'policy(ies) renewing ≤ 30d')}`
              : trText('Pólizas al día', 'Policies up to date'),
          help: {
            title: trText('Cobertura de Seguros', 'Insurance Coverage'),
            summary: trText('Controla cuántos bienes tienen póliza activa y te avisa 30 días antes del vencimiento.', 'Tracks insured goods and alerts 30 days before renewal.'),
          },
        },
        {
          id: 'stock-dur-ins-cost',
          label: trText('Costo mensual de seguros', 'Monthly Insurance Cost'),
          value: fmtCurrency(metrics.monthly_insurance_cost),
          highlighted: false,
          sparkValues: [0, metrics.monthly_insurance_cost, metrics.monthly_ownership_cost],
          sparkColor: pal.accentHex,
          sub: `${trText('Tenencia total', 'Total ownership')}: ${fmtCurrency(metrics.monthly_ownership_cost)}/mes`,
          help: {
            title: trText('Costo mensual real de tenencia', 'Real Monthly Ownership Cost'),
            summary: trText('Prorratea pólizas anuales a mes y suma (Seguros + Mantenimiento últimos 12m) ÷ 12.', 'Prorates annual policies monthly and computes (Insurance + 12m Maintenance) ÷ 12.'),
          },
        },
        {
          id: 'stock-dur-maint',
          label: trText('Mantenimiento del año', 'Annual Maintenance'),
          value: fmtCurrency(metrics.annual_maintenance_cost),
          highlighted: false,
          sparkValues: [0, metrics.annual_maintenance_cost],
          sparkColor: pal.critHex,
          sub:
            metrics.upcoming_maintenance_count > 0
              ? `${metrics.upcoming_maintenance_count} ${trText('service próximo ≤ 30d', 'upcoming service ≤ 30d')}`
              : trText('Últimos 12 meses (service, patente, upgrades)', 'Last 12m (service, taxes, upgrades)'),
          help: {
            title: trText('Gastos de Mantenimiento', 'Maintenance Expenses'),
            summary: trText('Suma services, patentes, reparaciones, repuestos y upgrades de los últimos 12 meses.', 'Sums services, taxes, repairs, parts, and upgrades over the last 12 months.'),
          },
        },
      ];
    }

    const kpiRow = h(
      'section',
      { class: 'fin-vnext-kpi-row stock-kpi-row', 'data-stock-kpis': '1', 'aria-label': trText('Indicadores de Despensa y Stock', 'Pantry & Stock KPIs') },
      ...kpiDefs.map((k) => {
        const sparkSvg = buildStockMiniSparkline(k.sparkValues, k.sparkColor, { isLive: isLiveMotion, isOff: mState.isOff });
        const helpBtn = buildHelpQBtn({ title: k.help.title, summary: k.help.summary, icon: 'pantry' });
        if (k.highlighted) helpBtn.classList.add('is-on-accent');
        return h(
          'article',
          {
            class: `vnext-card fin-vnext-kpi${k.highlighted ? ' is-accent-hero' : ''}`,
            style: k.highlighted
              ? { '--hero-bg-a': pal.accentHex, '--hero-bg-b': pal.accentStrong, '--hero-ink': pal.accentInk, '--hero-ink-muted': pal.accentMutedInk }
              : null,
            'data-glow': '1',
            'data-lift': '1',
            'data-stock-kpi-id': k.id,
            onPointerenter: () => sparkSvg?._replayDraw?.({ fromHover: true }),
          },
          h('div', { class: 'fin-vnext-kpi-top' }, h('span', { class: 'fin-vnext-kpi-label' }, k.label), helpBtn),
          h('div', { class: 'fin-vnext-kpi-mid' }, h('strong', { class: 'fin-vnext-kpi-val vnext-num' }, k.value), sparkSvg),
          h('div', { class: 'fin-vnext-kpi-sub vnext-num' }, k.sub)
        );
      })
    );

    // 4. PANEL DE GRÁFICOS ARRIBA DEL LISTADO (ocultable en 1 clic, 100% sensible al filtro activo)
    let chartsPanel = null;
    if (_showCharts) {
      const tooltipBase = {
        renderMode: 'richText',
        confine: true,
        backgroundColor: pal.bg2,
        borderColor: pal.isLight ? 'rgba(27,34,32,0.12)' : 'rgba(255,255,255,0.1)',
        borderWidth: 1,
        textStyle: { color: pal.text1, fontFamily: 'Manrope, sans-serif', fontSize: 12 },
      };

      const catTotals = new Map();
      for (const it of filteredItems) {
        const v = computeItemRemainingValue(it, { usdRates, marketState });
        if (v <= 0) continue;
        const c = it.category || 'Otros';
        catTotals.set(c, (catTotals.get(c) || 0) + v);
      }
      const donutData = Array.from(catTotals.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([name, value], idx) => ({
          name,
          value: Math.round(value * 100) / 100,
          itemStyle: { color: CATEGORY_COLORS[idx % CATEGORY_COLORS.length], borderRadius: 6 },
        }));

      const donutOpt = {
        tooltip: { ...tooltipBase, trigger: 'item', formatter: (p) => `${p.name}\n${fmtCurrency(p.value)} (${Math.round(safeNum(p.percent, 0))}%)` },
        legend: { bottom: 0, icon: 'circle', itemWidth: 8, itemHeight: 8, textStyle: { color: pal.text2, fontSize: 11 } },
        series: [
          {
            type: 'pie',
            radius: ['52%', '74%'],
            center: ['50%', '43%'],
            label: { show: false },
            data: donutData.length > 0 ? donutData : [{ name: trText('Sin datos', 'No data'), value: 1, itemStyle: { color: pal.splitInk } }],
          },
        ],
      };

      if (_activeSubKind === 'consumable') {
        const trendOpt = {
          grid: { top: 22, right: 16, bottom: 24, left: 48 },
          tooltip: {
            ...tooltipBase,
            trigger: 'axis',
            formatter: (ps) => (Array.isArray(ps) && ps[0] ? `${ps[0].axisValueLabel}\n${ps.map((p) => `${p.seriesName}: ${fmtCurrency(p.value)}`).join('\n')}` : ''),
          },
          legend: { top: 0, right: 4, icon: 'circle', itemWidth: 8, itemHeight: 8, textStyle: { color: pal.text2, fontSize: 11 } },
          xAxis: { type: 'category', boundaryGap: false, data: timeline.labels, axisLine: { show: false }, axisTick: { show: false }, axisLabel: { color: pal.text2, fontSize: 10.5 } },
          yAxis: {
            type: 'value',
            splitNumber: 3,
            axisLine: { show: false },
            axisTick: { show: false },
            splitLine: { lineStyle: { color: pal.splitInk } },
            axisLabel: { color: pal.text2, fontSize: 10.5, formatter: (v) => (privacy ? '•••' : v >= 1000 ? `${Math.round(v / 1000)}k` : `${Math.round(v)}`) },
          },
          series: [
            { name: trText('Valor en Stock', 'Stock Value'), type: 'line', smooth: 0.42, showSymbol: false, lineStyle: { width: 2.5, color: pal.accentHex }, areaStyle: { color: makeAreaGrad(pal.accentHex, 0.28, 0.01) }, data: timeline.stockSeries },
            { name: trText('Consumo Real', 'Real Consumption'), type: 'line', smooth: 0.42, showSymbol: false, lineStyle: { width: 2.1, color: pal.critHex }, areaStyle: { color: makeAreaGrad(pal.critHex, 0.14, 0.01) }, data: timeline.consumedSeries },
          ],
        };

        const critRows = [...filteredItems]
          .map((it) => ({ name: it.name, pct: Math.round(computeItemPercent(it)), val: computeItemRemainingValue(it, { usdRates, marketState }) }))
          .sort((a, b) => a.pct - b.pct)
          .slice(0, 6);

        const critOpt = {
          grid: { top: 8, right: 34, bottom: 10, left: 10, containLabel: true },
          tooltip: {
            ...tooltipBase,
            trigger: 'axis',
            axisPointer: { type: 'none' },
            formatter: (ps) => {
              const r = ps?.[0] ? critRows[ps[0].dataIndex] : null;
              return r ? `${r.name}\n${r.pct}% · ${fmtCurrency(r.val)}` : '';
            },
          },
          xAxis: { type: 'value', min: 0, max: 100, show: false },
          yAxis: { type: 'category', inverse: true, data: critRows.length ? critRows.map((r) => (r.name.length > 16 ? `${r.name.slice(0, 15)}…` : r.name)) : [trText('Sin ítems', 'Empty')], axisLine: { show: false }, axisTick: { show: false }, axisLabel: { color: pal.text1, fontSize: 11 } },
          series: [
            {
              type: 'bar',
              barWidth: 13,
              showBackground: true,
              backgroundStyle: { color: pal.splitInk, borderRadius: 8 },
              label: { show: critRows.length > 0, position: 'right', color: pal.text2, fontSize: 10.5, formatter: '{c}%' },
              data: critRows.length ? critRows.map((r) => ({ value: r.pct, itemStyle: { color: levelColorTone(r.pct, pal), borderRadius: [0, 8, 8, 0] } })) : [{ value: 0 }],
            },
          ],
        };

        chartsPanel = h(
          'section',
          { class: 'stock-charts-grid stock-charts-3col', 'data-stock-charts': '1' },
          h(
            'article',
            { class: 'vnext-card stock-chart-card', 'data-stock-chart-id': 'trend' },
            h('div', { class: 'fin-vnext-card-head' }, h('h3', { class: 'fin-vnext-card-title' }, trText('Stock vs. Consumo Real', 'Stock vs. Real Usage')), buildHelpQBtn({ title: trText('Stock vs. Consumo', 'Stock vs. Usage'), summary: trText('Evolución de valor en stock frente al desgaste real de los últimos 14 días.', '14-day stock value vs. actual consumption.'), icon: 'pantry' })),
            mountEChartCanvas(trendOpt, { height: 196, ariaLabel: 'Stock vs consumo' })
          ),
          h(
            'article',
            { class: 'vnext-card stock-chart-card', 'data-stock-chart-id': 'categories' },
            h('div', { class: 'fin-vnext-card-head' }, h('h3', { class: 'fin-vnext-card-title' }, trText('Distribución por Categoría', 'By Category')), buildHelpQBtn({ title: trText('Distribución', 'Breakdown'), summary: trText('Dónde está concentrado tu valor filtrado actual.', 'Where your currently filtered value sits.'), icon: 'pantry' })),
            mountEChartCanvas(donutOpt, { height: 196, ariaLabel: 'Distribución por categoría' })
          ),
          h(
            'article',
            { class: 'vnext-card stock-chart-card', 'data-stock-chart-id': 'critical' },
            h('div', { class: 'fin-vnext-card-head' }, h('h3', { class: 'fin-vnext-card-title' }, trText('Ítems críticos (%)', 'Critical Items (%)')), buildHelpQBtn({ title: trText('Nivel de desgaste', 'Depletion Level'), summary: trText('Ordenados de menor a mayor % restante.', 'Lowest % remaining first.'), icon: 'pantry' })),
            mountEChartCanvas(critOpt, { height: 196, ariaLabel: 'Ítems críticos' })
          )
        );
      } else {
        // Gráficos para Colección y Ocio / Bienes Durables (2 columnas limpias)
        const topItems = sortedItems.slice(0, 6).map((it) => ({
          name: it.name,
          val: computeItemRemainingValue(it, { usdRates, marketState }),
          paid: safeNum(it.total_cost, 0),
        }));
        const barsOpt = {
          grid: { top: 10, right: 20, bottom: 12, left: 10, containLabel: true },
          tooltip: {
            ...tooltipBase,
            trigger: 'axis',
            axisPointer: { type: 'none' },
            formatter: (ps) => {
              const r = ps?.[0] ? topItems[ps[0].dataIndex] : null;
              return r ? `${r.name}\n${trText('Estimado', 'Estimated')}: ${fmtCurrency(r.val)}\n${trText('Pagado', 'Paid')}: ${fmtCurrency(r.paid)}` : '';
            },
          },
          xAxis: { type: 'value', show: false },
          yAxis: { type: 'category', inverse: true, data: topItems.length ? topItems.map((r) => (r.name.length > 18 ? `${r.name.slice(0, 17)}…` : r.name)) : [trText('Sin ítems', 'Empty')], axisLine: { show: false }, axisTick: { show: false }, axisLabel: { color: pal.text1, fontSize: 11 } },
          series: [
            {
              type: 'bar',
              barWidth: 14,
              data: topItems.length ? topItems.map((r, i) => ({ value: r.val, itemStyle: { color: CATEGORY_COLORS[i % CATEGORY_COLORS.length], borderRadius: [0, 8, 8, 0] } })) : [{ value: 0 }],
            },
          ],
        };

        chartsPanel = h(
          'section',
          { class: 'stock-charts-grid', 'data-stock-charts': '1' },
          h(
            'article',
            { class: 'vnext-card stock-chart-card', 'data-stock-chart-id': 'categories' },
            h('div', { class: 'fin-vnext-card-head' }, h('h3', { class: 'fin-vnext-card-title' }, trText('Distribución por Categoría', 'Breakdown by Category')), buildHelpQBtn({ title: trText('Distribución', 'Breakdown'), summary: trText('Peso de cada rubro dentro de la selección activa.', 'Share of each category in current selection.'), icon: 'pantry' })),
            mountEChartCanvas(donutOpt, { height: 196, ariaLabel: 'Distribución por categoría' })
          ),
          h(
            'article',
            { class: 'vnext-card stock-chart-card', 'data-stock-chart-id': 'top-values' },
            h(
              'div',
              { class: 'fin-vnext-card-head' },
              h('h3', { class: 'fin-vnext-card-title' }, _activeSubKind === 'durable' ? trText('Bienes de mayor valor estimado', 'Top Durable Assets') : _activeSubKind === 'clothing' ? trText('Prendas de mayor valor estimado', 'Top Wardrobe Garments') : trText('Piezas de mayor valor en Colección', 'Top Collection Items')),
              buildHelpQBtn({ title: trText('Ranking por valor estimado', 'Top Valued Items'), summary: trText('Compara el valor actual estimado frente al precio pagado.', 'Compares estimated value against paid price.'), icon: 'pantry' })
            ),
            mountEChartCanvas(barsOpt, { height: 196, ariaLabel: 'Top por valor' })
          )
        );
      }
    }

    // 5. Barra de filtros en píldoras + Buscador + Vista [Tarjetas | Lista compacta] + Ordenamiento en píldoras
    const filterPills = h(
      'div',
      { class: 'stock-filter-pills', role: 'tablist' },
      h(
        'button',
        {
          type: 'button',
          class: `stock-filter-pill${_activeCatFilter === 'all' ? ' is-active' : ''}`,
          'data-stock-cat-pill': 'all',
          onClick: () => {
            _activeCatFilter = 'all';
            _cardsPageLimit = 12;
            renderInner();
          },
        },
        `${trText('Todos', 'All')} (${kindItems.length})`
      ),
      ...kindCategories.map((c) => {
        const cnt = kindItems.filter((it) => it.category === c).length;
        return h(
          'button',
          {
            type: 'button',
            class: `stock-filter-pill${_activeCatFilter === c ? ' is-active' : ''}`,
            'data-stock-cat-pill': c,
            onClick: () => {
              _activeCatFilter = c;
              _cardsPageLimit = 12;
              renderInner();
            },
          },
          cnt > 0 ? `${c} (${cnt})` : c
        );
      }),
      _activeSubKind !== 'consumable' && kindItems.some((it) => it.lent_to)
        ? h(
            'button',
            {
              type: 'button',
              class: `stock-filter-pill${_activeCatFilter === '__lent__' ? ' is-active' : ''}`,
              'data-stock-cat-pill': '__lent__',
              onClick: () => {
                _activeCatFilter = '__lent__';
                renderInner();
              },
            },
            `${trText('Prestados', 'Lent')} (${kindItems.filter((it) => it.lent_to).length})`
          )
        : null
    );

    const searchInput = h('input', {
      type: 'search',
      class: 'stock-search-input',
      value: _searchQuery,
      placeholder: trText('Buscar producto o categoría…', 'Search item or category…'),
      'data-stock-search': '1',
    });
    searchInput.addEventListener('input', () => {
      _searchQuery = searchInput.value;
      renderInner();
      window.requestAnimationFrame(() => {
        const el = rootEl.querySelector('[data-stock-search="1"]');
        if (el) {
          el.focus();
          el.setSelectionRange(el.value.length, el.value.length);
        }
      });
    });

    const viewSwitch = h(
      'div',
      { class: 'stock-view-switch', role: 'group', 'aria-label': trText('Modo de vista', 'View mode') },
      ...[
        { id: 'cards', label: trText('Tarjetas', 'Cards') },
        { id: 'list', label: trText('Lista compacta', 'Compact list') },
      ].map((vm) =>
        h(
          'button',
          {
            type: 'button',
            class: `stock-view-btn${_viewMode === vm.id ? ' is-active' : ''}`,
            'data-stock-view-mode': vm.id,
            onClick: () => {
              if (_viewMode === vm.id) return;
              _viewMode = vm.id;
              saveViewMode(vm.id);
              renderInner();
            },
          },
          vm.label
        )
      )
    );

    const sortOptions =
      _activeSubKind === 'consumable'
        ? [
            { id: 'value_desc', label: trText('Mayor valor', 'Highest value') },
            { id: 'level_asc', label: trText('Menor %', 'Lowest %') },
            { id: 'expiry', label: trText('Vencimiento', 'Expiry') },
            { id: 'name', label: trText('Nombre', 'Name') },
          ]
        : [
            { id: 'value_desc', label: trText('Mayor valor', 'Highest value') },
            { id: 'name', label: trText('Nombre', 'Name') },
            { id: 'expiry', label: trText('Vencimientos', 'Renewals') },
          ];

    const sortPills = h(
      'div',
      { class: 'stock-sort-pills' },
      ...sortOptions.map((so) =>
        h(
          'button',
          {
            type: 'button',
            class: `stock-sort-pill${_sortBy === so.id ? ' is-active' : ''}`,
            onClick: () => {
              _sortBy = so.id;
              renderInner();
            },
          },
          so.label
        )
      )
    );

    const toolbar = h(
      'div',
      { class: 'stock-toolbar-v2' },
      filterPills,
      h(
        'div',
        { class: 'stock-toolbar-right' },
        h('div', { class: 'stock-search-wrap' }, lucideIcon('search', 14), searchInput),
        viewSwitch,
        sortPills
      )
    );

    // 6. Render de ítems (paginación incremental en Tarjetas y en Lista compacta para 60 FPS)
    const activePageLimit = _viewMode === 'cards' ? _cardsPageLimit : Math.max(30, _cardsPageLimit * 2);
    const visibleItems = sortedItems.slice(0, activePageLimit);

    const adjustUnits = async (it, delta) => {
      const prevQty = safeNum(it.remaining_qty, 0);
      try {
        const res = await dispatchAction('treasury.stock.adjust', { id: it.id, delta_qty: delta }, { recordUndo: false, silent: true });
        const updatedQty = safeNum(res?.item?.remaining_qty, Math.max(0, prevQty + delta));
        if (delta < 0 && updatedQty <= 0 && prevQty > 0) {
          showToast(trText(`"${it.name}" quedó en 0 ${it.unit_label || 'u.'}.`, `"${it.name}" reached 0.`), 'info', {
            durationMs: 5000,
            undoable: true,
            undoLabel: trText('↺ Deshacer (5s)', '↺ Undo (5s)'),
            onUndo: async () => {
              await dispatchAction('treasury.stock.adjust', { id: it.id, remaining_qty: prevQty, is_undo: true }, { recordUndo: false });
              onRefresh?.();
            },
          });
        }
        onRefresh?.();
      } catch (err) {
        showToast(err?.message || trText('Error al ajustar.', 'Error adjusting.'), 'error');
      }
    };

    const renderItemCard = (it) => {
      const kind = it.kind || 'consumable';
      const val = computeItemRemainingValue(it, { usdRates, marketState });

      if (kind === 'consumable') {
        const isPercent = it.mode === 'percent';
        const pct = computeItemPercent(it);
        const isLow = isItemLowStock(it);
        const toneHex = levelColorTone(pct, pal);
        const expDays = daysUntilIso(it.expires_at);
        const spares = Math.max(0, Math.round(safeNum(it.sealed_spares, 0)));

        let expBadge = null;
        if (expDays !== null) {
          const expCls = expDays < 0 ? 'is-crit' : expDays <= 7 ? 'is-warn' : 'is-neutral';
          expBadge = h(
            'span',
            { class: `stock-exp-badge ${expCls}` },
            expDays < 0 ? trText(`Vencido (${Math.abs(expDays)}d)`, `Expired (${Math.abs(expDays)}d)`) : expDays <= 7 ? trText(`Vence en ${expDays}d`, `Exp. in ${expDays}d`) : `Vto. ${String(it.expires_at).slice(5, 10).split('-').reverse().join('/')}`
          );
        }

        const valNode = h('strong', { class: 'stock-item-val vnext-num', 'data-stock-card-val': it.id }, fmtCurrency(val));
        const headRow = h(
          'div',
          { class: 'stock-item-head' },
          h(
            'div',
            { class: 'stock-item-title-col' },
            h('h4', { class: 'stock-item-name' }, it.name),
            h(
              'div',
              { class: 'stock-item-meta-pills' },
              h('span', { class: 'stock-cat-chip' }, it.category || DEFAULT_STOCK_CATEGORIES[0]),
              isLow ? h('span', { class: 'stock-low-chip' }, trText('Stock bajo', 'Low stock')) : null,
              spares > 0 ? h('span', { class: 'stock-spare-chip' }, `+${spares} ${trText(spares === 1 ? 'cerrado' : 'cerrados', 'sealed')}`) : null,
              expBadge
            )
          ),
          h(
            'div',
            { class: 'stock-item-val-col' },
            valNode,
            h(
              'span',
              { class: 'stock-item-unit-sub vnext-num' },
              isPercent
                ? `${trText('Envase', 'Pack')}: ${fmtCurrency(it.total_cost)}`
                : `${fmtCurrency(safeNum(it.initial_qty, 1) > 0 ? safeNum(it.total_cost, 0) / safeNum(it.initial_qty, 1) : 0)} / ${it.unit_label || 'u.'}`
            )
          )
        );

        let controlBlock = null;
        if (isPercent) {
          const pctLabelEl = h('strong', { class: 'stock-pct-readout vnext-num', style: { color: toneHex } }, `${Math.round(pct)}%`);
          const deltaHintEl = h('span', { class: 'stock-slider-delta vnext-num' }, trText('Deslizá para actualizar consumo', 'Slide to update usage'));
          const rangeInput = h('input', {
            type: 'range',
            class: 'stock-percent-slider',
            min: '0',
            max: '100',
            step: '5',
            value: String(Math.round(pct)),
            'aria-label': `${it.name} (%)`,
            'data-stock-slider': it.id,
            style: { '--slider-tone': toneHex, '--slider-pct': `${pct}%` },
          });
          const basePct = pct;
          const applyVisual = (nextPct) => {
            const clamped = Math.max(0, Math.min(100, Math.round(nextPct)));
            const nt = levelColorTone(clamped, pal);
            const nv = Math.round((safeNum(it.total_cost, 0) * (clamped / 100) + spares * (safeNum(it.replacement_unit_cost, 0) || safeNum(it.total_cost, 0))) * 100) / 100;
            const diff = Math.round((val - nv) * 100) / 100;
            pctLabelEl.textContent = `${clamped}%`;
            pctLabelEl.style.color = nt;
            rangeInput.style.setProperty('--slider-tone', nt);
            rangeInput.style.setProperty('--slider-pct', `${clamped}%`);
            valNode.textContent = fmtCurrency(nv);
            if (diff > 0.01) {
              deltaHintEl.textContent = `${trText('Consumo', 'Used')}: −${fmtCurrency(diff)}`;
              deltaHintEl.style.color = pal.critHex;
            } else if (diff < -0.01) {
              deltaHintEl.textContent = `${trText('Ajuste', 'Added')}: +${fmtCurrency(Math.abs(diff))}`;
              deltaHintEl.style.color = pal.okHex;
            }
          };
          const commitPct = (nextPct) => {
            const clamped = Math.max(0, Math.min(100, Math.round(nextPct)));
            if (Math.abs(clamped - basePct) < 0.01) return;
            const prevT = _sliderDebounceTimers.get(it.id);
            if (prevT) window.clearTimeout(prevT);
            _sliderDebounceTimers.set(
              it.id,
              window.setTimeout(async () => {
                _sliderDebounceTimers.delete(it.id);
                try {
                  await dispatchAction('treasury.stock.adjust', { id: it.id, remaining_pct: clamped }, { recordUndo: false, silent: true });
                  onRefresh?.();
                } catch (err) {
                  showToast(err?.message || trText('Error al actualizar.', 'Update error.'), 'error');
                }
              }, 200)
            );
          };
          rangeInput.addEventListener('input', () => applyVisual(Number(rangeInput.value)));
          rangeInput.addEventListener('change', () => commitPct(Number(rangeInput.value)));

          controlBlock = h(
            'div',
            { class: 'stock-control-zone stock-percent-block' },
            h('div', { class: 'stock-level-row' }, pctLabelEl, deltaHintEl),
            rangeInput
          );
        } else {
          const remQ = safeNum(it.remaining_qty, 0);
          const initQ = Math.max(1, safeNum(it.initial_qty, 1));
          controlBlock = h(
            'div',
            { class: 'stock-control-zone stock-units-block' },
            h(
              'div',
              { class: 'stock-level-row' },
              h('span', { class: 'stock-units-count vnext-num' }, h('strong', { style: { color: toneHex } }, formatQty(remQ)), ` / ${formatQty(initQ)} ${it.unit_label || 'u.'}`),
              h(
                'div',
                { class: 'stock-stepper' },
                h('button', { type: 'button', class: 'stock-step-btn is-minus', disabled: remQ <= 0, 'data-stock-minus': it.id, onClick: () => void adjustUnits(it, -1) }, '− 1'),
                h('button', { type: 'button', class: 'stock-step-btn is-plus', 'data-stock-plus': it.id, onClick: () => void adjustUnits(it, 1) }, '+ 1')
              )
            ),
            h('div', { class: 'stock-progress-track' }, h('div', { class: 'stock-progress-fill', style: { width: `${pct}%`, background: toneHex } }))
          );
        }

        return h(
          'article',
          { class: `vnext-card stock-item-card${isLow ? ' is-low-stock' : ''}`, 'data-stock-item-id': it.id, 'data-stock-kind': 'consumable', 'data-glow': '1' },
          headRow,
          controlBlock,
          h(
            'div',
            { class: 'stock-item-actions' },
            h(
              'div',
              { class: 'stock-item-actions-primary' },
              h('button', { type: 'button', class: 'stock-action-pill is-restock', 'data-stock-restock-btn': it.id, onClick: () => openRestockModal({ itemsToRestock: [it], subAccounts, formatMoney, onRestocked: onRefresh }) }, trText('Reponer', 'Restock')),
              isPercent && spares > 0
                ? h(
                    'button',
                    {
                      type: 'button',
                      class: 'stock-action-pill',
                      onClick: async () => {
                        await dispatchAction('treasury.stock.open_spare', { id: it.id }, { recordUndo: false });
                        showToast(trText(`Abierto 1 repuesto de "${it.name}" (100%).`, `Opened spare of "${it.name}".`), 'success');
                        onRefresh?.();
                      },
                    },
                    trText('Abrir repuesto', 'Open spare')
                  )
                : null
            ),
            h(
              'div',
              { class: 'stock-item-actions-secondary' },
              h(
                'button',
                {
                  type: 'button',
                  class: 'stock-icon-action-btn',
                  title: trText('Editar', 'Edit'),
                  'aria-label': trText('Editar', 'Edit'),
                  'data-stock-edit-btn': it.id,
                  onClick: () => openStockItemModal({ item: it, kind: 'consumable', categoriesByKind, subAccounts, tr, marketState, onSaved: onRefresh }),
                },
                lucideIcon('edit', 14)
              ),
              h(
                'button',
                {
                  type: 'button',
                  class: 'stock-icon-action-btn is-danger',
                  title: trText('Eliminar', 'Delete'),
                  'aria-label': trText('Eliminar', 'Delete'),
                  onClick: async () => {
                    await dispatchAction('treasury.stock.delete', { id: it.id }, { recordUndo: false });
                    showToast(trText(`"${it.name}" eliminado.`, `"${it.name}" deleted.`), 'info');
                    onRefresh?.();
                  },
                },
                lucideIcon('trash', 14)
              )
            )
          )
        );
      }

      // Tarjeta para Colección y Ocio OR Bienes Durables (sin -1/+1 ni slider %)
      const isDurable = kind === 'durable';
      const condTxt = conditionLabel(it.condition, kind);
      const lentDays = it.lent_to ? daysBetweenIso(it.lent_at || todayIso(), todayIso()) : null;
      const staleManualDays = it.valuation_mode === 'manual' ? daysBetweenIso(it.valuation_updated_at || it.updated_at?.slice(0, 10), todayIso()) : null;
      const insDays = isDurable && it.insurance?.enabled ? daysUntilIso(it.insurance.expires_at) : null;
      const warDays = isDurable ? daysUntilIso(it.warranty_until) : null;
      const maintDays = isDurable ? daysUntilIso(it.next_maintenance_at) : null;
      const m12 = isDurable ? computeItemMaintenance12m(it) : 0;
      const monthlyOwn = isDurable ? computeItemMonthlyOwnership(it) : 0;

      const valModeTag =
        it.valuation_mode === 'usd'
          ? `USD (${String(it.valuation_usd_source || 'blue').toUpperCase()})`
          : it.valuation_mode === 'ipc'
            ? 'IPC'
            : null;

      return h(
        'article',
        { class: 'vnext-card stock-item-card stock-asset-card', 'data-stock-item-id': it.id, 'data-stock-kind': kind, 'data-glow': '1' },
        h(
          'div',
          { class: 'stock-item-head' },
          h(
            'div',
            { class: 'stock-item-title-col' },
            h('h4', { class: 'stock-item-name' }, it.name),
            h(
              'div',
              { class: 'stock-item-meta-pills' },
              h('span', { class: 'stock-cat-chip' }, it.category),
              condTxt ? h('span', { class: 'stock-cond-chip' }, condTxt) : null,
              kind === 'clothing' && it.size ? h('span', { class: 'stock-cat-chip vnext-num' }, `${trText('Talle', 'Size')} ${it.size}`) : null,
              kind === 'clothing' && it.season ? h('span', { class: 'stock-spare-chip' }, seasonLabel(it.season)) : null,
              valModeTag ? h('span', { class: 'stock-spare-chip' }, valModeTag) : null,
              !isDurable && safeNum(it.initial_qty, 1) > 1 ? h('span', { class: 'stock-cat-chip vnext-num' }, `${Math.round(safeNum(it.initial_qty, 1))} ej.`) : null,
              it.lent_to ? h('span', { class: 'stock-exp-badge is-warn' }, `${trText('Prestado a', 'Lent to')} ${it.lent_to}${lentDays !== null ? ` · ${lentDays}d` : ''}`) : null,
              insDays !== null && insDays <= 30 ? h('span', { class: `stock-exp-badge ${insDays < 0 ? 'is-crit' : 'is-warn'}` }, trText(`Seguro vence en ${insDays}d`, `Policy in ${insDays}d`)) : null,
              warDays !== null && warDays >= 0 && warDays <= 30 ? h('span', { class: 'stock-exp-badge is-warn' }, trText(`Garantía ${warDays}d`, `Warranty ${warDays}d`)) : null,
              maintDays !== null && maintDays <= 30 ? h('span', { class: 'stock-exp-badge is-warn' }, trText(`Service en ${maintDays}d`, `Service in ${maintDays}d`)) : null,
              staleManualDays !== null && staleManualDays > 180
                ? h(
                    'button',
                    {
                      type: 'button',
                      class: 'stock-exp-badge is-warn stock-review-btn',
                      onClick: async () => {
                        const factor = computeCumulativeIpcFactor(it.purchase_date || it.created_at?.slice(0, 10), marketState);
                        const adjVal = Math.round(safeNum(it.total_cost, val) * factor);
                        await dispatchAction('treasury.stock.save', { id: it.id, name: it.name, kind, category: it.category, total_cost: it.total_cost, estimated_value: adjVal, valuation_mode: 'ipc' }, { recordUndo: false });
                        showToast(trText('Valor ajustado por IPC.', 'Value adjusted by CPI.'), 'success');
                        onRefresh?.();
                      },
                    },
                    trText('Revisar valor · Ajustar IPC', 'Review · Adjust CPI')
                  )
                : null
            )
          ),
          h(
            'div',
            { class: 'stock-item-val-col' },
            h('strong', { class: 'stock-item-val vnext-num', 'data-stock-card-val': it.id }, fmtCurrency(val)),
            h('span', { class: 'stock-item-unit-sub vnext-num' }, `${trText('Pagado', 'Paid')}: ${fmtCurrency(it.total_cost)}`)
          )
        ),
        // Metadatos específicos
        h(
          'div',
          { class: 'stock-asset-details' },
          !isDurable && it.linked_entertainment_id
            ? h(
                'button',
                {
                  type: 'button',
                  class: 'stock-ent-link-badge',
                  'data-stock-ent-jump': it.linked_entertainment_id,
                  onClick: () => {
                    if (typeof onOpenEntertainment === 'function') {
                      onOpenEntertainment(it);
                    } else if (typeof window.__aegisNavigateToApp === 'function') {
                      window.__aegisNavigateToApp('entertainment', 'entertainment-media', { query: it.name });
                    }
                  },
                },
                lucideIcon('sparkles', 12),
                h('span', null, trText('Ver en Entretenimiento ↗', 'Open in Entertainment ↗'))
              )
            : null,
          isDurable && it.insurance?.enabled
            ? h(
                'div',
                { class: 'stock-asset-info-line vnext-num' },
                `🛡 ${it.insurance.insurer || trText('Asegurado', 'Insured')}: ${fmtCurrency(it.insurance.cost)} / ${it.insurance.period === 'annual' ? trText('año', 'yr') : trText('mes', 'mo')}` +
                  (it.insurance.expires_at ? ` · Vto. ${String(it.insurance.expires_at).slice(0, 10)}` : '')
              )
            : null,
          isDurable && (m12 > 0 || monthlyOwn > 0)
            ? h(
                'div',
                { class: 'stock-asset-info-line vnext-num' },
                `${trText('Mant. 12m', '12m Maint.')}: ${fmtCurrency(m12)} · ${trText('Tenencia', 'Ownership')}: ${fmtCurrency(monthlyOwn)}/mes`
              )
            : null,
          Array.isArray(it.attachments) && it.attachments.length > 0
            ? h(
                'div',
                { class: 'stock-pill-selector' },
                ...it.attachments.map((att) =>
                  h(
                    'button',
                    {
                      type: 'button',
                      class: 'stock-choice-pill',
                      onClick: () => void callOpenStockAttachment(att.rel_path).catch(() => showToast(trText('No se pudo abrir el comprobante.', 'Could not open file.'), 'error')),
                    },
                    `📎 ${att.name}`
                  )
                )
              )
            : null,
          it.notes ? h('p', { class: 'stock-asset-notes' }, it.notes) : null
        ),
        h(
          'div',
          { class: 'stock-item-actions' },
          isDurable
            ? h(
                'button',
                {
                  type: 'button',
                  class: 'stock-action-pill is-restock',
                  'data-stock-maint-btn': it.id,
                  onClick: () => openMaintenanceModal({ item: it, subAccounts, formatMoney, onSaved: onRefresh }),
                },
                trText('Gastos del bien', 'Asset expenses')
              )
            : null,
          isDurable
            ? h(
                'button',
                {
                  type: 'button',
                  class: 'stock-action-pill',
                  onClick: async () => {
                    await dispatchAction('treasury.stock.create_replacement_goal', { id: it.id, target_amount: val || it.total_cost || 100000 }, { recordUndo: false });
                    showToast(trText(`Meta de reemplazo creada en Presupuesto para "${it.name}".`, `Replacement goal created in Budgets.`), 'success');
                    onRefresh?.();
                  },
                },
                trText('Meta reemplazo', 'Replace goal')
              )
            : null,
          isDurable
            ? (() => {
                const linkedDocs = getVaultDocsLinkedToStock(it.id);
                return h(
                  'div',
                  { style: { display: 'flex', flexWrap: 'wrap', gap: '5px', alignItems: 'center', width: '100%', marginTop: '4px' } },
                  ...linkedDocs.map((vd) =>
                    h(
                      'button',
                      {
                        type: 'button',
                        class: 'stock-action-pill',
                        style: { fontSize: '11px' },
                        title: vd.attachment_rel ? trText('Abrir documento adjunto', 'Open attached file') : trText('Ver documento en Bóveda', 'View in Vault'),
                        onClick: async () => {
                          if (vd.attachment_rel) {
                            try {
                              await callOpenVaultDocFile(vd.attachment_rel);
                              return;
                            } catch (err) {
                              showToast(err?.message || trText('No se pudo abrir el archivo.', 'Could not open file.'), 'error');
                            }
                          }
                          openVaultDocModal({ doc: vd, onSaved: () => { renderInner(); onRefresh?.(); } });
                        },
                      },
                      lucideIcon('file-text', 11),
                      vd.title
                    )
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      class: 'stock-action-pill',
                      style: { fontSize: '11px' },
                      'data-stock-link-vdoc': it.id,
                      onClick: () =>
                        openVaultDocModal({
                          prefillStockId: it.id,
                          prefillCategory: 'Garantía / Factura',
                          prefillTitle: `${trText('Garantía / Factura', 'Warranty / Receipt')} · ${it.name}`,
                          onSaved: () => { renderInner(); onRefresh?.(); },
                        }),
                    },
                    '+ ',
                    trText('Garantía/Doc', 'Doc/Warranty')
                  )
                );
              })()
            : null,
          h(
            'button',
            {
              type: 'button',
              class: 'stock-action-pill',
              'data-stock-edit-btn': it.id,
              onClick: () => openStockItemModal({ item: it, kind, categoriesByKind, subAccounts, tr, marketState, onSaved: onRefresh }),
            },
            trText('Editar', 'Edit')
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'stock-action-pill is-danger',
              'data-stock-retire-btn': it.id,
              onClick: () => openRetireModal({ item: it, subAccounts, onRetired: onRefresh }),
            },
            trText('Dar de baja', 'Retire')
          )
        )
      );
    };

    const renderCompactRow = (it) => {
      const kind = it.kind || 'consumable';
      const val = computeItemRemainingValue(it, { usdRates, marketState });
      const pct = computeItemPercent(it);
      const isLow = isItemLowStock(it);
      const toneHex = levelColorTone(pct, pal);

      return h(
        'div',
        { class: `vnext-capsule stock-compact-row${isLow ? ' is-low-stock' : ''}`, 'data-stock-item-id': it.id, 'data-stock-compact-row': '1' },
        h(
          'div',
          { class: 'stock-compact-main' },
          h('span', { class: 'stock-restock-dot', style: { background: kind === 'consumable' ? toneHex : pal.accentHex } }),
          h('strong', { class: 'stock-compact-name' }, it.name),
          h('span', { class: 'stock-cat-chip' }, it.category),
          it.lent_to ? h('span', { class: 'stock-exp-badge is-warn' }, `${trText('Prestado', 'Lent')}: ${it.lent_to}`) : null
        ),
        kind === 'consumable'
          ? it.mode === 'percent'
            ? h(
                'div',
                { class: 'stock-compact-ctrl vnext-num' },
                h('strong', { style: { color: toneHex } }, `${Math.round(pct)}%`),
                safeNum(it.sealed_spares, 0) > 0 ? h('span', { class: 'stock-spare-chip' }, `+${Math.round(safeNum(it.sealed_spares, 0))}`) : null
              )
            : h(
                'div',
                { class: 'stock-compact-ctrl vnext-num' },
                h('button', { type: 'button', class: 'stock-step-btn-sm', disabled: safeNum(it.remaining_qty, 0) <= 0, 'data-stock-minus': it.id, onClick: () => void adjustUnits(it, -1) }, '−1'),
                h('span', null, `${formatQty(it.remaining_qty)}/${formatQty(it.initial_qty)}`),
                h('button', { type: 'button', class: 'stock-step-btn-sm', 'data-stock-plus': it.id, onClick: () => void adjustUnits(it, 1) }, '+1')
              )
          : h('span', { class: 'stock-compact-ctrl' }, conditionLabel(it.condition, kind) || '—'),
        h('strong', { class: 'stock-compact-val vnext-num' }, fmtCurrency(val)),
        h(
          'div',
          { class: 'stock-compact-actions' },
          kind === 'consumable'
            ? h('button', { type: 'button', class: 'stock-action-pill is-restock', 'data-stock-restock-btn': it.id, onClick: () => openRestockModal({ itemsToRestock: [it], subAccounts, formatMoney, onRestocked: onRefresh }) }, trText('Reponer', 'Restock'))
            : kind === 'durable'
              ? h('button', { type: 'button', class: 'stock-action-pill is-restock', onClick: () => openMaintenanceModal({ item: it, subAccounts, formatMoney, onSaved: onRefresh }) }, trText('Gastos', 'Maint.'))
              : null,
          h('button', { type: 'button', class: 'stock-action-pill', onClick: () => openStockItemModal({ item: it, kind, categoriesByKind, subAccounts, tr, marketState, onSaved: onRefresh }) }, trText('Editar', 'Edit'))
        )
      );
    };

    const itemsContainer =
      visibleItems.length === 0
        ? h(
            'div',
            { class: 'vnext-card stock-empty-state' },
            h('span', { class: 'stock-empty-ico' }, lottieIcon('pantry_box', { size: 40, trigger: 'hover' })),
            h('strong', null, kindItems.length === 0 ? trText('Sin ítems en esta sub-vista todavía', 'No items in this sub-view yet') : trText('Ningún ítem coincide con el filtro', 'No items match your filter')),
            h(
              'button',
              {
                type: 'button',
                class: 'vnext-pill-btn is-accent',
                style: { '--vnext-btn-bg': pal.accentHex, '--vnext-btn-ink': pal.accentInk },
                onClick: () => openStockItemModal({ kind: _activeSubKind, categoriesByKind, subAccounts, tr, marketState, onSaved: onRefresh }),
              },
              lucideIcon('plus', 14),
              h('span', null, addLabel)
            )
          )
        : _viewMode === 'list'
          ? h('div', { class: 'stock-compact-list', 'data-stock-items-grid': '1', 'data-stock-list-mode': 'list' }, ...visibleItems.map(renderCompactRow))
          : h('div', { class: 'stock-items-grid', 'data-stock-items-grid': '1', 'data-stock-list-mode': 'cards' }, ...visibleItems.map(renderItemCard));

    const showMoreBtn =
      sortedItems.length > activePageLimit
        ? h(
            'div',
            { class: 'stock-show-more-wrap' },
            h(
              'button',
              {
                type: 'button',
                class: 'vnext-pill-btn',
                onClick: () => {
                  _cardsPageLimit += _viewMode === 'cards' ? 12 : 15;
                  renderInner();
                },
              },
              trText(`Mostrar más (quedan ${sortedItems.length - activePageLimit})`, `Show more (${sortedItems.length - activePageLimit} left)`)
            )
          )
        : null;

    // 7. Bloque "Por reponer / Lista de compras" (SOLO en Consumibles y Despensa)
    let restockCard = null;
    if (_activeSubKind === 'consumable') {
      const lowItems = metrics.lowItems;
      const copyList = async () => {
        if (!lowItems.length) return;
        const lines = [
          `${trText('Lista de compras — Despensa y Stock', 'Shopping List — Pantry & Stock')} (${todayIso()})`,
          ...lowItems.map((it) => {
            const est = computeItemRestockEstimate(it);
            const detail = it.mode === 'percent' ? `${Math.round(safeNum(it.remaining_pct, 0))}%` : `${formatQty(it.remaining_qty)}/${formatQty(it.initial_qty)} ${it.unit_label || 'u.'}`;
            return `• ${it.name} [${detail}] — ~${formatMoney(Math.round(est * 100))}`;
          }),
          `${trText('Total estimado', 'Estimated total')}: ${formatMoney(Math.round(metrics.stock_restock_cost * 100))}`,
        ].join('\n');
        try {
          await callCopyToClipboard(lines, false);
          showToast(trText('✓ Lista copiada al portapapeles.', '✓ List copied to clipboard.'), 'success');
        } catch (_) {
          showToast(trText('No se pudo copiar la lista.', 'Could not copy list.'), 'error');
        }
      };

      const openShoppingListDrawer = () => {
        const inv = getStockInventory(tr);
        const manualSaved = Array.isArray(inv.shopping_manual_items) ? inv.shopping_manual_items : [];
        const stockRows = lowItems.map((it) => {
          const isPct = it.mode === 'percent';
          const est = computeItemRestockEstimate(it);
          const defQty = isPct ? 1 : Math.max(1, Math.round((safeNum(it.initial_qty, 1) - safeNum(it.remaining_qty, 0)) * 100) / 100);
          return {
            source: 'stock',
            id: it.id,
            item: it,
            name: it.name,
            unitLabel: isPct ? trText('envase', 'pack') : it.unit_label || 'u.',
            isPct,
            checked: true,
            qty: defQty,
            price: est > 0 ? Math.round(est * 100) / 100 : 0,
          };
        });
        const manualRows = manualSaved.map((m) => ({
          source: 'manual',
          id: String(m.id || `m-${Date.now()}`),
          name: String(m.name || ''),
          unitLabel: 'u.',
          isPct: false,
          checked: m.checked !== false,
          qty: Math.max(1, safeNum(m.qty, 1)),
          price: Math.max(0, safeNum(m.est_price, 0)),
        }));

        const listHost = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' }, 'data-shopping-list-rows': '1' });
        const totalBadge = h('strong', { class: 'vnext-num', style: { fontSize: '15px', color: 'var(--vnext-accent)' } }, '$ 0,00');
        const dateIn = h('input', { type: 'date', class: 'stock-input vnext-num', value: todayIso(), 'data-shop-date': '1' });
        const accSel = h(
          'select',
          { class: 'stock-select', style: { paddingRight: '38px' }, 'data-shop-account': '1' },
          ...(subAccounts || []).map((a) => h('option', { value: a.id }, a.name))
        );
        const regExpChk = h('input', { type: 'checkbox', checked: true, 'data-shop-register-exp': '1' });

        const manualNameIn = h('input', {
          type: 'text',
          class: 'stock-input',
          placeholder: trText('Agregar ítem manual (ej. Pan, Fruta…)', 'Add manual item (e.g. Bread, Fruit…)'),
          'data-shop-manual-name': '1',
        });
        const manualPriceIn = h('input', {
          type: 'number',
          class: 'stock-input vnext-num',
          min: '0',
          step: 'any',
          placeholder: trText('Precio est.', 'Est. price'),
          style: { width: '115px' },
          'data-shop-manual-price': '1',
        });

        const persistManualRows = () => {
          void dispatchAction(
            'treasury.stock.shopping_manual.save',
            {
              items: manualRows.map((r) => ({ id: r.id, name: r.name, qty: r.qty, est_price: r.price, checked: r.checked })),
            },
            { recordUndo: false, silent: true }
          ).catch(() => {});
        };

        const computeTotal = () => {
          let tot = 0;
          for (const r of [...stockRows, ...manualRows]) {
            if (r.checked) tot += Math.max(0, safeNum(r.price, 0));
          }
          totalBadge.textContent = formatMoney(Math.round(tot * 100));
          return tot;
        };

        const renderRows = () => {
          clear(listHost);
          const allRows = [...stockRows, ...manualRows];
          if (!allRows.length) {
            listHost.appendChild(
              h('div', { class: 'apex-inline-hint', style: { padding: '14px 4px' } }, trText('No hay productos pendientes. Agregá ítems manuales arriba o cuando un consumible baje del mínimo aparecerá solo.', 'No low-stock items right now. Add manual items above anytime.'))
            );
            computeTotal();
            return;
          }
          for (const row of allRows) {
            const chk = h('input', { type: 'checkbox', checked: row.checked });
            chk.addEventListener('change', () => {
              row.checked = chk.checked;
              computeTotal();
              if (row.source === 'manual') persistManualRows();
            });
            const qtyIn = h('input', {
              type: 'number',
              class: 'stock-input vnext-num',
              min: '0.1',
              step: 'any',
              value: String(row.qty),
              disabled: row.isPct,
              title: row.unitLabel,
            });
            qtyIn.addEventListener('input', () => {
              row.qty = Math.max(0.1, safeNum(qtyIn.value, 1));
              if (row.source === 'manual') persistManualRows();
            });
            const priceIn = h('input', {
              type: 'number',
              class: 'stock-input vnext-num',
              min: '0',
              step: 'any',
              value: row.price > 0 ? String(row.price) : '',
              placeholder: '$ 0',
            });
            priceIn.addEventListener('input', () => {
              row.price = Math.max(0, safeNum(priceIn.value, 0));
              computeTotal();
              if (row.source === 'manual') persistManualRows();
            });
            const delBtn =
              row.source === 'manual'
                ? h(
                    'button',
                    {
                      type: 'button',
                      class: 'stock-icon-action-btn is-danger',
                      title: trText('Quitar', 'Remove'),
                      onClick: () => {
                        const idx = manualRows.indexOf(row);
                        if (idx >= 0) manualRows.splice(idx, 1);
                        persistManualRows();
                        renderRows();
                      },
                    },
                    lucideIcon('trash', 13)
                  )
                : h('span', { class: 'apex-inline-hint', style: { marginTop: '0', textAlign: 'center' } }, '100%');

            listHost.appendChild(
              h(
                'div',
                { class: 'shop-list-row', 'data-shop-row-id': row.id },
                chk,
                h(
                  'div',
                  { style: { minWidth: '0', display: 'flex', flexDirection: 'column', gap: '1px' } },
                  h('strong', { style: { fontSize: '12.5px', color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, row.name),
                  h('span', { class: 'apex-inline-hint', style: { marginTop: '0' } }, row.source === 'stock' ? trText(`Despensa · ${row.unitLabel}`, `Pantry · ${row.unitLabel}`) : trText('Ítem manual', 'Manual item'))
                ),
                qtyIn,
                priceIn,
                delBtn
              )
            );
          }
          computeTotal();
        };

        const addManualItem = () => {
          const nm = manualNameIn.value.trim();
          if (!nm) return;
          manualRows.push({
            source: 'manual',
            id: `shop-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
            name: nm,
            unitLabel: 'u.',
            isPct: false,
            checked: true,
            qty: 1,
            price: Math.max(0, safeNum(manualPriceIn.value, 0)),
          });
          manualNameIn.value = '';
          manualPriceIn.value = '';
          persistManualRows();
          renderRows();
          manualNameIn.focus();
        };
        manualNameIn.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            addManualItem();
          }
        });

        renderRows();

        const body = h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: '12px' }, 'data-shopping-list-modal': '1' },
          h(
            'div',
            { style: { display: 'flex', gap: '8px', alignItems: 'center' } },
            manualNameIn,
            manualPriceIn,
            h('button', { type: 'button', class: 'vnext-pill-btn', 'data-shop-add-manual': '1', onClick: addManualItem }, trText('+ Agregar', '+ Add'))
          ),
          listHost,
          h(
            'div',
            { class: 'apex-form-grid-2', style: { paddingTop: '6px' } },
            h('label', { class: 'stock-field' }, h('span', { class: 'stock-field-label' }, trText('Cuenta de pago', 'Payment account')), accSel),
            h('label', { class: 'stock-field' }, h('span', { class: 'stock-field-label' }, trText('Fecha de compra', 'Purchase date')), dateIn)
          ),
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap', padding: '10px 12px', borderRadius: '12px', background: 'var(--bg-2)' } },
            h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: '7px', fontSize: '12px', cursor: 'pointer' } }, regExpChk, trText('Registrar gasto en Movimientos y guardar precios en IPC Personal', 'Log expense in Ledger & save prices to Personal CPI')),
            h('div', { style: { display: 'inline-flex', alignItems: 'center', gap: '8px' } }, h('span', { class: 'sub-hint' }, trText('Total:', 'Total:')), totalBadge)
          )
        );

        const copyWhatsAppBtn = h(
          'button',
          {
            type: 'button',
            class: 'vnext-pill-btn',
            'data-shop-copy-whatsapp': '1',
            onClick: async () => {
              const chosen = [...stockRows, ...manualRows].filter((r) => r.checked);
              if (!chosen.length) {
                showToast(trText('Tildá al menos un producto para copiar.', 'Check at least one item to copy.'), 'info');
                return;
              }
              const tot = computeTotal();
              const msg = [
                `🛒 *${trText('Lista de Compras', 'Shopping List')}* (${todayIso()})`,
                ...chosen.map((r) => `☐ ${r.name}${r.isPct ? '' : ` ×${formatQty(r.qty)} ${r.unitLabel}`}${r.price > 0 ? ` — ~${formatMoney(Math.round(r.price * 100))}` : ''}`),
                tot > 0 ? `\n💰 *${trText('Estimado', 'Estimated')}:* ${formatMoney(Math.round(tot * 100))}` : '',
              ]
                .filter(Boolean)
                .join('\n');
              try {
                await callCopyToClipboard(msg, false);
                showToast(trText('✓ Lista copiada lista para pegar en WhatsApp.', '✓ List copied ready for WhatsApp.'), 'success', 2200);
              } catch (_) {
                showToast(trText('No se pudo copiar la lista.', 'Could not copy list.'), 'error');
              }
            },
          },
          trText('Copiar para WhatsApp', 'Copy for WhatsApp')
        );

        const confirmBuyBtn = h(
          'button',
          {
            type: 'button',
            class: 'vnext-pill-btn is-accent',
            'data-shop-confirm-btn': '1',
            onClick: async () => {
              const boughtStock = stockRows.filter((r) => r.checked);
              const boughtManual = manualRows.filter((r) => r.checked);
              if (!boughtStock.length && !boughtManual.length) {
                showToast(trText('Tildá al menos un producto comprado.', 'Check at least one purchased item.'), 'error');
                return;
              }
              try {
                await dispatchAction(
                  'treasury.stock.confirm_shopping',
                  {
                    date: dateIn.value || todayIso(),
                    register_expense: Boolean(regExpChk.checked),
                    expense_account_id: accSel.value || undefined,
                    expense_category: 'survival',
                    stock_items: boughtStock.map((r) => ({
                      id: r.id,
                      restock_action: 'refill',
                      add_qty: r.qty,
                      cost: r.price,
                    })),
                    manual_items: boughtManual.map((r) => ({
                      id: r.id,
                      name: r.name,
                      cost: r.price,
                    })),
                  },
                  { recordUndo: false }
                );
                closeModal();
                showToast(
                  trText(
                    `✓ Compra confirmada: ${boughtStock.length} repuesto(s) al 100% + historial de precios actualizado.`,
                    `✓ Purchase confirmed: ${boughtStock.length} restocked + price history updated.`
                  ),
                  'success',
                  2600
                );
                onRefresh?.();
              } catch (err) {
                showToast(err?.message || trText('Error al confirmar la compra.', 'Could not confirm purchase.'), 'error');
              }
            },
          },
          trText('Confirmar compra', 'Confirm purchase')
        );

        openModal({
          title: trText('Lista de Compras · Despensa', 'Shopping List · Pantry'),
          width: '660px',
          body,
          footer: [
            copyWhatsAppBtn,
            h('button', { type: 'button', class: 'vnext-pill-btn', onClick: () => closeModal() }, trText('Cerrar', 'Close')),
            confirmBuyBtn,
          ],
        });
      };

      restockCard = h(
        'section',
        { class: 'vnext-card stock-restock-card', 'data-stock-restock-section': '1', 'data-glow': '1' },
        h(
          'div',
          { class: 'fin-vnext-card-head stock-restock-head' },
          h(
            'div',
            null,
            h('h3', { class: 'fin-vnext-card-title' }, trText('Por reponer / Lista de compras', 'To Restock / Shopping List')),
            h(
              'div',
              { class: 'fin-vnext-chart-source vnext-num' },
              lowItems.length > 0
                ? `${lowItems.length} ${trText('ítems en alerta', 'items low')} · ${trText('Total estimado', 'Estimated total')}: ${fmtCurrency(metrics.stock_restock_cost)}`
                : trText('Todos tus consumibles están por encima del mínimo.', 'All consumables are above minimum.')
            )
          ),
          h(
            'div',
            { class: 'stock-restock-actions' },
            h(
              'button',
              {
                type: 'button',
                class: 'vnext-pill-btn is-accent',
                'data-stock-open-shopping-list': '1',
                style: { '--vnext-btn-bg': pal.accentHex, '--vnext-btn-ink': pal.accentInk },
                onClick: openShoppingListDrawer,
              },
              trText('Lista de Compras', 'Shopping List')
            ),
            lowItems.length > 0
              ? h('button', { type: 'button', class: 'vnext-pill-btn', 'data-stock-copy-list': '1', onClick: () => void copyList() }, trText('Copiar WhatsApp', 'Copy WhatsApp'))
              : null,
            lowItems.length > 0
              ? h(
                  'button',
                  {
                    type: 'button',
                    class: 'vnext-pill-btn',
                    'data-stock-restock-all': '1',
                    onClick: () => openRestockModal({ itemsToRestock: lowItems, subAccounts, formatMoney, onRestocked: onRefresh }),
                  },
                  trText('Reponer todo', 'Restock all')
                )
              : null
          )
        ),
        lowItems.length > 0
          ? h(
              'div',
              { class: 'stock-restock-list' },
              ...lowItems.map((it) => {
                const est = computeItemRestockEstimate(it);
                const pct = computeItemPercent(it);
                return h(
                  'div',
                  { class: 'stock-restock-row', 'data-stock-restock-item': it.id },
                  h(
                    'div',
                    { class: 'stock-restock-row-main' },
                    h('span', { class: 'stock-restock-dot', style: { background: levelColorTone(pct, pal) } }),
                    h('strong', null, it.name),
                    h('span', { class: 'stock-cat-chip' }, it.category)
                  ),
                  h('span', { class: 'stock-restock-status vnext-num' }, it.mode === 'percent' ? `${Math.round(pct)}%` : `${formatQty(it.remaining_qty)} / ${formatQty(it.initial_qty)} ${it.unit_label || 'u.'}`),
                  h('strong', { class: 'stock-restock-est vnext-num' }, fmtCurrency(est)),
                  h('button', { type: 'button', class: 'stock-action-pill is-restock', 'data-stock-restock-row-btn': it.id, onClick: () => openRestockModal({ itemsToRestock: [it], subAccounts, formatMoney, onRestocked: onRefresh }) }, trText('Reponer', 'Restock'))
                );
              })
            )
          : h('div', { class: 'stock-restock-ok-note' }, trText('Cuando un consumible (en unidades o %) baje de su mínimo aparecerá aquí.', 'Consumables (units or %) below minimum appear here automatically.'))
      );
    }

    rootEl.append(
      headerBar,
      subNavBar,
      filterBanner || h('span', { style: { display: 'none' } }),
      kpiRow,
      chartsPanel || h('span', { style: { display: 'none' } }),
      h('section', { class: 'stock-inventory-section', 'data-stock-inventory-section': '1' }, toolbar, itemsContainer, showMoreBtn),
      restockCard || h('span', { style: { display: 'none' } })
    );
  };

  renderInner();
  return rootEl;
}
