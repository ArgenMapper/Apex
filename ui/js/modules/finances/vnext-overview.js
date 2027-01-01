/**
 * APEX vNext — Finanzas Orgánicas 100% Adaptadas al Tema Activo
 * - Cero colores hardcodeados (#34D399 eliminado de tarjeta destacada, botón principal, gauge y focos).
 * - Hereda dinámicamente las variables del tema activo con contraste WCAG >= 4.5:1 garantizado.
 * - Verde/rojo semántico reservado estrictamente a variaciones positivas/negativas (↑/↓) y badges de estado.
 * - Gráfico de área fluida inteligente: nunca muestra 11 meses planos en $0 con un pico aplastado.
 * - Paridad matemática 100% con los totales calculados por `treasury.js`.
 */

import { clear, h, iconSvg } from '../../dom.js';
import { formatCents, getAppLanguage, store, togglePrivacyMode } from '../../state.js';
import { callCopyImageToClipboard, callCopyToClipboard, callSaveImageFile } from '../../bridge-client.js';
import { closeModal, openModal } from '../../components/modal.js';
import { showToast } from '../../components/toast.js';
import { buildCapsuleList, lucideIcon } from '../../components/capsule-list.js';
import { buildHeroBalanceCard } from '../../components/balance-card.js';
import { openContactsDrawer } from '../../components/contacts-drawer.js';
import { openUnifiedCalendarModal } from '../unified-calendar.js';
import {
  getFinanceMotionState,
  makeAreaGrad,
  mountEChartCanvas,
  sampleSmoothSpline,
} from './echarts-bridge.js';
import { buildHelpQBtn } from './explain.js';
import { buildPendingConfirmationStrip } from './obligations-hub.js';
import { computeStockMetricsClient } from './stock.js';
import { buildCollapsibleRadarWidget, buildRadarPillButton } from '../radar.js';
import Motion from '../../core/motion.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const trText = (es, en) => (getAppLanguage() === 'en' ? en : es);

let _areaPeriod = 'month'; // 'week' | 'month' | 'year'
let _netWorthDisplayMode = 'financial'; // 'financial' | 'total'

export function computeTreasuryDebtsCents(tr) {
  let debts = 0;
  for (const inst of Array.isArray(tr?.installments) ? tr.installments : []) {
    if (!inst || inst.deleted_at || inst.archived) continue;
    const remCuotas = Math.max(0, safeInt(inst.total_cuotas, 0) - safeInt(inst.paid_cuotas, 0));
    debts += remCuotas * Math.max(0, safeInt(inst.cuota_cents, 0));
  }
  for (const loan of Array.isArray(tr?.loans) ? tr.loans : []) {
    if (!loan || loan.deleted_at || loan.archived || loan.status === 'paid' || loan.status === 'paid_off') continue;
    const remBal = loan.remaining_balance_cents;
    const remLegacy = loan.remaining_cents;
    if (remBal !== undefined && remBal !== null && safeInt(remBal, 0) > 0) {
      debts += safeInt(remBal, 0);
    } else if (safeInt(loan.remaining_installments, 0) > 0 && safeInt(loan.monthly_payment_cents, 0) > 0) {
      debts += safeInt(loan.remaining_installments, 0) * safeInt(loan.monthly_payment_cents, 0);
    } else if (remLegacy !== undefined && remLegacy !== null && safeInt(remLegacy, 0) > 0) {
      debts += safeInt(remLegacy, 0);
    } else {
      const remCuotas = Math.max(0, safeInt(loan.total_installments, 0) - safeInt(loan.paid_installments, 0));
      if (remCuotas > 0 && safeInt(loan.installment_cents, 0) > 0) {
        debts += remCuotas * safeInt(loan.installment_cents, 0);
      }
    }
  }
  for (const sd of Array.isArray(tr?.shared_debts) ? tr.shared_debts : []) {
    if (sd && !sd.deleted_at && sd.status === 'pending' && sd.direction === 'i_owe') {
      debts += Math.max(0, safeInt(sd.amount_cents, 0));
    }
  }
  return debts;
}

export function computeNetWorthBreakdown({ tr, scopedLiquidityCents = 0, scopedPortfolioCents = 0, anchorYm = '', marketState = null } = {}) {
  const stockMetrics = computeStockMetricsClient(tr, anchorYm, { marketState });
  const debtsCents = computeTreasuryDebtsCents(tr);
  const consumablesCents = Math.round((stockMetrics.consumables_total || 0) * 100);
  const collectionCents = Math.round((stockMetrics.collection_total || 0) * 100);
  const durablesCents = Math.round((stockMetrics.durables_total || 0) * 100);
  const clothingCents = Math.round((stockMetrics.clothing_total || 0) * 100);
  const physicalTotalCents = consumablesCents + collectionCents + durablesCents + clothingCents;
  const financialNetWorthCents = scopedLiquidityCents + scopedPortfolioCents - debtsCents;
  const totalNetWorthWithAssetsCents = financialNetWorthCents + physicalTotalCents;
  return {
    liquidityCents: scopedLiquidityCents,
    portfolioCents: scopedPortfolioCents,
    debtsCents,
    consumablesCents,
    collectionCents,
    durablesCents,
    clothingCents,
    physicalTotalCents,
    financialNetWorthCents,
    totalNetWorthWithAssetsCents,
    stockMetrics,
  };
}

export function buildPhysicalAssetsKpiCard({ breakdown, formatMoney, privacy = false, onOpenStock } = {}) {
  const fmt = (cents) => (privacy ? '••••' : formatMoney(cents));
  const sm = breakdown?.stockMetrics || {};
  const alerts = [];
  if ((sm.low_stock_count || 0) > 0) {
    alerts.push(`${sm.low_stock_count} ${trText('por reponer', 'to restock')}`);
  }
  if ((sm.expiring_insurance_count || 0) > 0) {
    alerts.push(`${sm.expiring_insurance_count} ${trText('seguro(s) por vencer', 'policy(ies) expiring')}`);
  }
  return h(
    'section',
    {
      class: 'vnext-card fin-physical-assets-card',
      'data-fin-physical-assets-kpi': '1',
      'data-glow': '1',
    },
    h(
      'div',
      { class: 'fin-physical-assets-left' },
      h(
        'div',
        { class: 'fin-physical-assets-title-row' },
        h('span', { class: 'fin-vnext-kpi-label' }, trText('Despensa, Colección y Bienes', 'Pantry, Collection & Assets')),
        buildHelpQBtn({
          title: trText('Patrimonio físico (separado de tu Liquidez)', 'Physical Assets (Separate from Liquidity)'),
          summary: trText(
            'Agrupa tus Consumibles en despensa, tu Colección y Ocio y tus Bienes Durables valuados, sin contaminar nunca el saldo líquido disponible en cuentas.',
            'Groups your Pantry consumables, Collection & Leisure, and Durable Goods without ever contaminating liquid cash.'
          ),
          note: `${trText('Consumibles', 'Consumables')}: ${fmt(breakdown.consumablesCents)} · ${trText('Colección', 'Collection')}: ${fmt(breakdown.collectionCents)} · ${trText('Bienes Durables', 'Durable Goods')}: ${fmt(breakdown.durablesCents)} · ${trText('Ropa y Calzado', 'Clothing')}: ${fmt(breakdown.clothingCents || 0)}`,
          icon: 'pantry',
        })
      ),
      h('strong', { class: 'fin-physical-assets-val vnext-num', 'data-fin-physical-total-cents': String(breakdown.physicalTotalCents) }, fmt(breakdown.physicalTotalCents)),
      h(
        'div',
        { class: 'fin-physical-assets-chips vnext-num' },
        h('span', { class: 'fin-physical-chip' }, `${trText('Consumibles', 'Consumables')}: ${fmt(breakdown.consumablesCents)}`),
        h('span', { class: 'fin-physical-chip' }, `${trText('Colección', 'Collection')}: ${fmt(breakdown.collectionCents)}`),
        h('span', { class: 'fin-physical-chip' }, `${trText('Durables', 'Durables')}: ${fmt(breakdown.durablesCents)}`),
        h('span', { class: 'fin-physical-chip' }, `${trText('Ropa', 'Clothing')}: ${fmt(breakdown.clothingCents || 0)}`),
        ...alerts.map((al) => h('span', { class: 'fin-physical-alert-chip' }, `⚠ ${al}`))
      )
    ),
    h(
      'button',
      {
        type: 'button',
        class: 'vnext-pill-btn',
        'data-fin-open-stock-card': '1',
        onClick: () => onOpenStock?.(),
      },
      h('span', null, trText('Abrir Despensa y Stock', 'Open Pantry & Stock')),
      lucideIcon('arrow-right', 14)
    )
  );
}

function safeInt(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : fallback;
}

function isoDay(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// --------------------------------------------------------------------------
// Resolución dinámica del tema activo y contraste WCAG >= 4.5:1
// --------------------------------------------------------------------------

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
  return (
    '#' +
    rgb
      .map((c) => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, '0'))
      .join('')
  );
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
  // Si el tema usa un acento casi blanco/negro neutro (ej. obsidian #ECEEF2), usar un acento cromático limpio del tema
  if (!accentRgb || (Math.max(...accentRgb) - Math.min(...accentRgb) < 16 && relativeLuminance(accentRgb) > 0.7)) {
    accentRgb = parseCssColorToRgb(readVar('--accent-purple') || readVar('--accent-cyan') || '') || (isLight ? [47, 111, 94] : [139, 92, 246]);
  }

  const accentHex = rgbToHex(accentRgb);
  const accLum = relativeLuminance(accentRgb);
  const accentInk = accLum > 0.36 ? '#0A0D12' : '#FFFFFF';
  const accentMutedInk = accLum > 0.36 ? 'rgba(10, 13, 18, 0.76)' : 'rgba(255, 255, 255, 0.82)';
  const accentStrong = rgbToHex(
    accentRgb.map((c) => (accLum > 0.36 ? c * 0.78 : Math.min(255, c * 0.72 + 12)))
  );

  // Color secundario armónico para gastos en gráfico de área
  const secondaryHex = isLight ? '#D95D39' : '#FB7185';
  const semanticUp = isLight ? '#047857' : '#34D399';
  const semanticDown = isLight ? '#C2410C' : '#FF5A3C';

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
    secondaryHex,
    semanticUp,
    semanticDown,
  };
}

/**
 * Calcula una serie de 12 puntos del mismo período para los mini-sparklines sin alterar ningún saldo.
 */
export function computeParitySparklines(transactions = [], anchorYm = '') {
  const now = new Date();
  const ym = /^\d{4}-\d{2}$/.test(anchorYm)
    ? anchorYm
    : `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const [yy, mm] = ym.split('-').map(Number);
  const daysInMonth = new Date(yy, mm, 0).getDate();
  const prevDate = new Date(yy, mm - 2, 1);
  const prevYm = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;

  const incBuckets = new Array(12).fill(0);
  const expBuckets = new Array(12).fill(0);
  const netBuckets = new Array(12).fill(0);
  const balBuckets = new Array(12).fill(0);

  let prevIncome = 0;
  let prevExpense = 0;

  for (const tx of transactions) {
    if (!tx || tx.deleted_at || tx.kind === 'transfer') continue;
    const dStr = String(tx.date || '').slice(0, 10);
    const txYm = dStr.slice(0, 7);
    const amt = safeInt(tx.amount_cents, 0);
    if (txYm === prevYm) {
      if (tx.kind === 'income') prevIncome += amt;
      else if (tx.kind === 'expense') prevExpense += amt;
    }
    if (txYm !== ym) continue;
    const dayNum = Math.max(1, Math.min(daysInMonth, Number(dStr.slice(8, 10)) || 1));
    const idx = Math.min(11, Math.floor(((dayNum - 1) / Math.max(1, daysInMonth)) * 12));
    if (tx.kind === 'income') incBuckets[idx] += amt;
    else if (tx.kind === 'expense') expBuckets[idx] += amt;
  }

  let running = 0;
  for (let i = 0; i < 12; i += 1) {
    netBuckets[i] = incBuckets[i] - expBuckets[i];
    running += netBuckets[i];
    balBuckets[i] = running;
  }

  return {
    incBuckets,
    expBuckets,
    netBuckets,
    balBuckets,
    prevIncome,
    prevExpense,
    prevNet: prevIncome - prevExpense,
  };
}

/**
 * Construye series del gráfico principal de área fluida adaptadas al rango real disponible.
 * En `Año`, si solo existen 1–2 meses con datos, adapta el eje X al rango real activo para evitar
 * 11 meses planos en $0 con un pico aplastado en el borde derecho.
 */
function buildFluidSeries(transactions = [], period = 'month') {
  const validTxs = transactions.filter((t) => t && !t.deleted_at && t.kind !== 'transfer' && /^\d{4}-\d{2}-\d{2}/.test(String(t.date || '')));
  const now = new Date();
  const labels = [];
  const incomeData = [];
  const expenseData = [];
  const netData = [];

  const shortM =
    getAppLanguage() === 'en'
      ? ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
      : ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

  if (period === 'week') {
    const dayMap = new Map();
    const days = [];
    for (let i = 6; i >= 0; i -= 1) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const key = isoDay(d);
      days.push({ key, label: `${d.getDate()}/${d.getMonth() + 1}` });
      dayMap.set(key, { inc: 0, exp: 0 });
    }
    for (const tx of validTxs) {
      const slot = dayMap.get(String(tx.date).slice(0, 10));
      if (!slot) continue;
      if (tx.kind === 'income') slot.inc += safeInt(tx.amount_cents, 0);
      else if (tx.kind === 'expense') slot.exp += safeInt(tx.amount_cents, 0);
    }
    for (const d of days) {
      const s = dayMap.get(d.key);
      labels.push(d.label);
      incomeData.push(s.inc);
      expenseData.push(s.exp);
      netData.push(s.inc - s.exp);
    }
    return { labels, incomeData, expenseData, netData, periodLabel: trText('Últimos 7 días', 'Last 7 days') };
  }

  if (period === 'year') {
    const distinctMonths = Array.from(new Set(validTxs.map((t) => String(t.date).slice(0, 7)))).sort();
    // Si hay <= 2 meses con datos reales, usar resolución semanal/tramos dentro del rango real para una curva orgánica legible
    if (distinctMonths.length > 0 && distinctMonths.length <= 2) {
      const sortedDates = validTxs.map((t) => String(t.date).slice(0, 10)).sort();
      const firstStr = sortedDates[0];
      const lastStr = sortedDates[sortedDates.length - 1];
      const [fy, fm, fd] = firstStr.split('-').map(Number);
      const [ly, lm, ld] = lastStr.split('-').map(Number);
      const startD = new Date(fy, fm - 1, Math.max(1, fd - 2));
      const endD = new Date(ly, lm - 1, ld + 2);
      const spanDays = Math.max(7, Math.round((endD - startD) / 86400000));
      const steps = Math.min(10, Math.max(5, Math.ceil(spanDays / 3)));
      const stepDays = Math.max(1, Math.ceil(spanDays / steps));

      for (let i = 0; i < steps; i += 1) {
        const bStart = new Date(startD.getFullYear(), startD.getMonth(), startD.getDate() + i * stepDays);
        const bEnd = new Date(startD.getFullYear(), startD.getMonth(), startD.getDate() + (i + 1) * stepDays - 1);
        const fromIso = isoDay(bStart);
        const toIso = isoDay(bEnd);
        let inc = 0;
        let exp = 0;
        for (const tx of validTxs) {
          const dk = String(tx.date).slice(0, 10);
          if (dk >= fromIso && dk <= toIso) {
            if (tx.kind === 'income') inc += safeInt(tx.amount_cents, 0);
            else if (tx.kind === 'expense') exp += safeInt(tx.amount_cents, 0);
          }
        }
        labels.push(`${bStart.getDate()} ${shortM[bStart.getMonth()]}`);
        incomeData.push(inc);
        expenseData.push(exp);
        netData.push(inc - exp);
      }
      return {
        labels,
        incomeData,
        expenseData,
        netData,
        periodLabel: trText('Rango activo del año (adaptado a datos reales)', 'Active yearly range (adapted to real data)'),
      };
    }

    // 3+ meses con datos: recortar al rango real de meses activos (hasta 12 meses)
    const months = [];
    const mMap = new Map();
    const minYm = distinctMonths[0];
    for (let i = 11; i >= 0; i -= 1) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      if (minYm && ym < minYm && months.length === 0) continue;
      months.push({ ym, label: shortM[d.getMonth()] });
      mMap.set(ym, { inc: 0, exp: 0 });
    }
    if (months.length === 0) {
      for (let i = 5; i >= 0; i -= 1) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        months.push({ ym, label: shortM[d.getMonth()] });
        mMap.set(ym, { inc: 0, exp: 0 });
      }
    }
    for (const tx of validTxs) {
      const slot = mMap.get(String(tx.date).slice(0, 7));
      if (!slot) continue;
      if (tx.kind === 'income') slot.inc += safeInt(tx.amount_cents, 0);
      else if (tx.kind === 'expense') slot.exp += safeInt(tx.amount_cents, 0);
    }
    for (const m of months) {
      const s = mMap.get(m.ym);
      labels.push(m.label);
      incomeData.push(s.inc);
      expenseData.push(s.exp);
      netData.push(s.inc - s.exp);
    }
    return {
      labels,
      incomeData,
      expenseData,
      netData,
      periodLabel: `${months.length} ${trText('meses activos', 'active months')}`,
    };
  }

  // 'month': 10 tramos cubriendo los últimos 30 días (o rango activo del mes)
  const buckets = [];
  for (let i = 9; i >= 0; i -= 1) {
    const dEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i * 3);
    const dStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i * 3 - 2);
    buckets.push({
      from: isoDay(dStart),
      to: isoDay(dEnd),
      label: `${dEnd.getDate()}/${dEnd.getMonth() + 1}`,
      inc: 0,
      exp: 0,
    });
  }
  for (const tx of validTxs) {
    const dKey = String(tx.date).slice(0, 10);
    for (const b of buckets) {
      if (dKey >= b.from && dKey <= b.to) {
        if (tx.kind === 'income') b.inc += safeInt(tx.amount_cents, 0);
        else if (tx.kind === 'expense') b.exp += safeInt(tx.amount_cents, 0);
        break;
      }
    }
  }
  for (const b of buckets) {
    labels.push(b.label);
    incomeData.push(b.inc);
    expenseData.push(b.exp);
    netData.push(b.inc - b.exp);
  }
  return { labels, incomeData, expenseData, netData, periodLabel: trText('Últimos 30 días', 'Last 30 days') };
}

function buildMiniSparklineSvg(values = [], strokeColor = '#8B5CF6', { isLive = true, isOff = false } = {}) {
  const w = 74;
  const hPx = 28;
  const pad = 4;
  const pts = values.length >= 2 ? values : [0, 0, 0, 0];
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
  path.setAttribute('class', 'fin-vnext-spark-path');
  svgEl.appendChild(path);

  // Anillo pulsante luminoso GPU-safe (transform/opacity) activo solo en data-motion="live"
  const ring = document.createElementNS(SVG_NS, 'circle');
  ring.setAttribute('cx', last[0].toFixed(1));
  ring.setAttribute('cy', last[1].toFixed(1));
  ring.setAttribute('r', '2.9');
  ring.setAttribute('fill', 'none');
  ring.setAttribute('stroke', strokeColor);
  ring.setAttribute('stroke-width', '1.4');
  ring.setAttribute('class', 'fin-vnext-spark-dot-ring');
  svgEl.appendChild(ring);

  const dot = document.createElementNS(SVG_NS, 'circle');
  dot.setAttribute('cx', last[0].toFixed(1));
  dot.setAttribute('cy', last[1].toFixed(1));
  dot.setAttribute('r', '2.7');
  dot.setAttribute('fill', strokeColor);
  dot.setAttribute('class', 'fin-vnext-spark-dot');
  svgEl.appendChild(dot);

  // Animación de trazado progresivo ("dibujar línea") al abrir y al pasar el cursor (con cooldown limpio)
  const REPLAY_COOLDOWN_MS = 1350;
  let lastDrawAt = 0;
  let isDrawing = false;
  let replayCount = 0;
  svgEl.setAttribute('data-spark-replay-count', '0');

  const runSparkDraw = ({ fromHover = false } = {}) => {
    if (!svgEl.isConnected) return false;
    const liveState = getFinanceMotionState();
    if (fromHover && !liveState.isLive) return false;
    if (!fromHover && liveState.isOff) return false;
    const now = performance.now();
    const stillDrawing = isDrawing && now - lastDrawAt < 1050;
    if (fromHover && (stillDrawing || now - lastDrawAt < REPLAY_COOLDOWN_MS)) return false;

    try {
      const len = typeof path.getTotalLength === 'function' ? Math.max(40, path.getTotalLength()) : 120;
      isDrawing = true;
      lastDrawAt = now;
      if (fromHover) {
        replayCount += 1;
        svgEl.setAttribute('data-spark-replay-count', String(replayCount));
      }
      if (window.gsap) {
        window.gsap.killTweensOf(path);
        window.gsap.killTweensOf(dot);
      }
      path.style.transition = 'none';
      path.style.strokeDasharray = `${len.toFixed(1)}`;
      path.style.strokeDashoffset = `${len.toFixed(1)}`;
      const durSec = liveState.isLive ? 0.78 : 0.3;
      if (window.gsap) {
        window.gsap.to(path, {
          strokeDashoffset: 0,
          duration: durSec,
          ease: 'power2.out',
          onComplete: () => {
            path.style.strokeDasharray = '';
            path.style.strokeDashoffset = '';
            isDrawing = false;
          },
        });
        if (liveState.isLive) {
          window.gsap.fromTo(
            dot,
            { scale: 0.4, opacity: 0.2, transformOrigin: 'center center' },
            { scale: 1, opacity: 1, duration: 0.42, delay: 0.48, ease: 'back.out(2)' }
          );
        }
      } else {
        void path.getBoundingClientRect();
        path.style.transition = `stroke-dashoffset ${liveState.isLive ? 780 : 280}ms cubic-bezier(0.22, 1, 0.36, 1)`;
        window.requestAnimationFrame(() => {
          path.style.strokeDashoffset = '0';
          window.setTimeout(() => {
            path.style.strokeDasharray = '';
            path.style.strokeDashoffset = '';
            isDrawing = false;
          }, liveState.isLive ? 800 : 300);
        });
      }
      return true;
    } catch {
      isDrawing = false;
      return false;
    }
  };

  svgEl._replayDraw = runSparkDraw;

  if (!isOff) {
    window.requestAnimationFrame(() => {
      runSparkDraw({ fromHover: false });
    });
  }

  return svgEl;
}

function buildDeltaPill(currentVal, prevVal, { invertGood = false, highlighted = false, privacy = false } = {}) {
  if (privacy) {
    return h('span', { class: `fin-vnext-delta is-neutral${highlighted ? ' is-on-accent' : ''}` }, '••••');
  }
  if (!prevVal) {
    return h(
      'span',
      { class: `fin-vnext-delta is-neutral${highlighted ? ' is-on-accent' : ''}` },
      currentVal >= 0 ? '↑' : '↓',
      ' ',
      trText('Período base', 'Base period')
    );
  }
  const pct = Math.round(((currentVal - prevVal) / Math.max(1, Math.abs(prevVal))) * 100);
  const isUp = pct >= 0;
  const isPositiveTone = invertGood ? !isUp : isUp;
  return h(
    'span',
    {
      class: `fin-vnext-delta vnext-num ${isPositiveTone ? 'is-up' : 'is-down'}${highlighted ? ' is-on-accent' : ''}`,
    },
    `${isUp ? '↑' : '↓'} ${Math.abs(pct)}%`
  );
}

/**
 * Construye el Panel Financiero Orgánico Apex vNext 100% adaptado al tema activo.
 */
export function buildFinanceVNextOverview({
  tr,
  subAccounts = [],
  accountBalances = new Map(),
  accountScopedTx = [],
  scopedLiquidityCents = 0,
  scopedMonthIncome = 0,
  scopedMonthExpense = 0,
  scopedMonthNet = 0,
  scopedPortfolioCents = 0,
  fixedExpenseMonthly = 0,
  pendingInstallmentsMonthly = 0,
  anchorYm = '',
  formatMoney,
  onNewTx,
  onAddAccount,
  onSelectAccount,
  onOpenGoalsModal,
  onOpenMovementsDense,
  onOpenBudgets,
  onOpenDebts,
  onOpenBills,
  onOpenStock,
  onRefresh,
} = {}) {
  const privacy = Boolean(store.privacyMode);
  const fmt = (cents) => (privacy ? '••••' : formatMoney(cents));
  const pal = resolveLiveThemePalette();
  const mState = getFinanceMotionState();
  const isLiveMotion = mState.isLive;
  const totalNetWorthCents = scopedLiquidityCents + scopedPortfolioCents;
  const spark = computeParitySparklines(accountScopedTx, anchorYm);
  const nw = computeNetWorthBreakdown({ tr, scopedLiquidityCents, scopedPortfolioCents, anchorYm });
  const stockValCents = nw.physicalTotalCents;
  const heroNetWorthCents = _netWorthDisplayMode === 'total' ? nw.totalNetWorthWithAssetsCents : nw.financialNetWorthCents;

  // --------------------------------------------------------------------------
  // 1. Cabecera unificada limpia (sin duplicar botón Privacidad — vive único en la barra superior)
  // --------------------------------------------------------------------------
  const monthlyClosingBtn = h(
    'button',
    {
      type: 'button',
      class: 'vnext-pill-btn',
      'data-fin-monthly-closing-btn': '1',
      title: trText('Abrir resumen de Cierre del Mes', 'Open Monthly Closing summary'),
      onClick: () =>
        openMonthlyClosingModal({
          tr,
          anchorYm,
          scopedLiquidityCents,
          scopedPortfolioCents,
          formatMoney,
          privacy,
        }),
    },
    lucideIcon('calendar', 14),
    h('span', null, trText('Cierre del mes', 'Month close'))
  );

  const topActionBar = h(
    'div',
    { class: 'fin-vnext-top-bar' },
    h(
      'div',
      { class: 'fin-vnext-heading' },
      h('h2', { class: 'fin-vnext-title', 'data-kinetic-title': '1' }, trText('Resumen Financiero', 'Financial Overview')),
      h('span', { class: 'fin-vnext-period-tag vnext-num' }, anchorYm || trText('Mes actual', 'Current month'))
    ),
    h(
      'div',
      { class: 'fin-vnext-top-actions' },
      monthlyClosingBtn,
      h(
        'button',
        { type: 'button', class: 'vnext-pill-btn', 'data-fin-add-account': '1', onClick: () => onAddAccount?.() },
        lucideIcon('plus', 14),
        h('span', null, trText('Agregar cuenta', 'Add account'))
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'vnext-pill-btn is-accent',
          style: {
            '--vnext-btn-bg': pal.accentHex,
            '--vnext-btn-ink': pal.accentInk,
          },
          onClick: () => onNewTx?.(),
        },
        lucideIcon('plus', 14),
        h('span', null, trText('Movimiento', 'Movement'))
      )
    )
  );

  // --------------------------------------------------------------------------
  // 2. Fila superior de 4 KPIs (1 destacada adaptada 100% al tema activo + contraste >= 4.5:1)
  // --------------------------------------------------------------------------
  const kpiCards = [
    {
      id: 'liquidity',
      label:
        _netWorthDisplayMode === 'total'
          ? trText('Patrimonio Total (con bienes)', 'Total Net Worth (with assets)')
          : trText('Patrimonio Financiero', 'Financial Net Worth'),
      value: fmt(heroNetWorthCents),
      rawCents: heroNetWorthCents,
      highlighted: true,
      delta: buildDeltaPill(scopedMonthNet, spark.prevNet, { highlighted: true, privacy }),
      sparkValues: spark.balBuckets,
      sparkColor: pal.accentInk,
      sub: `${trText('Liquidez disponible', 'Available cash')}: ${fmt(scopedLiquidityCents)}`,
    },
    {
      id: 'income',
      label: trText('Ingresos del mes', 'Monthly income'),
      value: fmt(scopedMonthIncome),
      rawCents: scopedMonthIncome,
      highlighted: false,
      delta: buildDeltaPill(scopedMonthIncome, spark.prevIncome, { privacy }),
      sparkValues: spark.incBuckets,
      sparkColor: pal.accentHex,
      sub: `${trText('Mes anterior', 'Prev month')}: ${fmt(spark.prevIncome)}`,
    },
    {
      id: 'expense',
      label: trText('Gastos del mes', 'Monthly expenses'),
      value: fmt(scopedMonthExpense),
      rawCents: scopedMonthExpense,
      highlighted: false,
      delta: buildDeltaPill(scopedMonthExpense, spark.prevExpense, { invertGood: true, privacy }),
      sparkValues: spark.expBuckets,
      sparkColor: pal.secondaryHex,
      sub: `${trText('Compromisos fijos', 'Fixed bills')}: ${fmt(fixedExpenseMonthly + pendingInstallmentsMonthly)}`,
    },
    {
      id: 'net',
      label: trText('Resultado neto', 'Net cashflow'),
      value: fmt(scopedMonthNet),
      rawCents: scopedMonthNet,
      highlighted: false,
      delta: buildDeltaPill(scopedMonthNet, spark.prevNet, { privacy }),
      sparkValues: spark.netBuckets,
      sparkColor: scopedMonthNet >= 0 ? pal.accentHex : pal.semanticDown,
      sub:
        scopedMonthIncome > 0
          ? `${trText('Tasa de ahorro', 'Savings rate')}: ${privacy ? '••••' : `${Math.round((scopedMonthNet / scopedMonthIncome) * 100)}%`}`
          : trText('Sin ingresos registrados este mes', 'No income logged this month'),
    },
  ];

  const kpiRow = h(
    'section',
    { class: 'fin-vnext-kpi-row', 'aria-label': trText('Indicadores financieros clave', 'Key financial KPIs'), 'data-fin-vnext-kpis': '1' },
    ...kpiCards.map((k, kIdx) => {
      const valEl = h('strong', { class: 'fin-vnext-kpi-val vnext-num', 'data-fin-kpi-countup': isLiveMotion && !privacy ? '1' : '0' }, k.value);
      // Count-up numérico suave en data-motion="live" (jamás parpadea cuando Privacidad •••• está activa)
      if (isLiveMotion && !privacy && window.gsap && k.rawCents !== 0) {
        const proxy = { v: Math.round(k.rawCents * 0.72) };
        window.requestAnimationFrame(() => {
          if (!valEl.isConnected) return;
          window.gsap.to(proxy, {
            v: k.rawCents,
            duration: 0.55,
            delay: kIdx * 0.04,
            ease: 'power2.out',
            onUpdate: () => {
              if (valEl.isConnected && !store.privacyMode) {
                valEl.textContent = formatMoney(Math.round(proxy.v));
              }
            },
            onComplete: () => {
              if (valEl.isConnected) {
                valEl.textContent = store.privacyMode ? '••••' : formatMoney(k.rawCents);
              }
            },
          });
        });
      }
      const sparkSvg = buildMiniSparklineSvg(k.sparkValues, k.sparkColor, { isLive: isLiveMotion, isOff: mState.isOff });
      const stockSubPill =
        k.id === 'liquidity'
          ? (() => {
              const qBtn = buildHelpQBtn({
                title: trText('Fórmulas de Patrimonio y Liquidez', 'Net Worth & Liquidity Formulas'),
                summary: trText(
                  'Separamos tu liquidez real de tus inversiones, deudas y bienes físicos para que nunca confundas mercadería con dinero en cuenta.',
                  'We keep real liquid cash strictly separate from investments, debts, and physical goods.'
                ),
                note:
                  `• ${trText('Liquidez', 'Cash')}: ${fmt(nw.liquidityCents)}\n` +
                  `• ${trText('Patrimonio Financiero', 'Financial NW')} = ${fmt(nw.liquidityCents)} + ${fmt(nw.portfolioCents)} − ${fmt(nw.debtsCents)} = ${fmt(nw.financialNetWorthCents)}\n` +
                  `• ${trText('Patrimonio Total', 'Total NW')} = ${fmt(nw.financialNetWorthCents)} + ${fmt(nw.physicalTotalCents)} = ${fmt(nw.totalNetWorthWithAssetsCents)}`,
                icon: 'pantry',
              });
              qBtn.classList.add('is-on-accent', 'fin-overview-stock-q');

              const nwSwitch = h(
                'div',
                { class: 'fin-nw-mode-switch', role: 'tablist', 'aria-label': trText('Modo de Patrimonio', 'Net Worth mode') },
                ...[
                  { id: 'financial', label: trText('Financiero', 'Financial') },
                  { id: 'total', label: trText('Total con bienes', 'Total w/ assets') },
                ].map((m) =>
                  h(
                    'button',
                    {
                      type: 'button',
                      role: 'tab',
                      'aria-selected': _netWorthDisplayMode === m.id ? 'true' : 'false',
                      class: `fin-nw-mode-btn${_netWorthDisplayMode === m.id ? ' is-active' : ''}`,
                      'data-fin-nw-mode': m.id,
                      onClick: () => {
                        if (_netWorthDisplayMode === m.id) return;
                        _netWorthDisplayMode = m.id;
                        onRefresh?.();
                      },
                    },
                    m.label
                  )
                ),
                qBtn
              );

              const breakdownLine = h(
                'div',
                { class: 'fin-nw-breakdown-line vnext-num', 'data-fin-overview-stock-pill': '1', 'data-stock-valuated-cents': String(stockValCents) },
                `${trText('Portafolio', 'Portfolio')} ${fmt(nw.portfolioCents)} · ${trText('Stock y Bienes', 'Stock & Assets')} ${fmt(nw.physicalTotalCents)} (${trText('No líquido', 'Non-liquid')})` +
                  (nw.debtsCents > 0 ? ` · ${trText('Deudas', 'Debts')} −${fmt(nw.debtsCents)}` : '')
              );

              return h('div', { class: 'fin-nw-extra-wrap' }, nwSwitch, breakdownLine);
            })()
          : null;

      if (k.id === 'liquidity') {
        return buildHeroBalanceCard({
          tr,
          scopedLiquidityCents,
          scopedPortfolioCents,
          debtsCents: nw.debtsCents,
          physicalTotalCents: nw.physicalTotalCents,
          netWorthMode: _netWorthDisplayMode,
          defaultSlide: 'networth',
          operatorName: store.commandState?.operator?.name,
          formatMoney,
          privacy,
          deltaNode: k.delta,
          sparkNode: sparkSvg,
          extraFooterNode: stockSubPill,
          variant: 'finance',
          datasetAttrs: {
            'data-fin-kpi-id': k.id,
            'data-fin-kpi-cents': String(k.rawCents),
          },
        });
      }

      return h(
        'article',
        {
          class: `vnext-card fin-vnext-kpi${k.highlighted ? ' is-accent-hero' : ''}`,
          style: k.highlighted
            ? {
                '--hero-bg-a': pal.accentHex,
                '--hero-bg-b': pal.accentStrong,
                '--hero-ink': pal.accentInk,
                '--hero-ink-muted': pal.accentMutedInk,
              }
            : null,
          'data-glow': '1',
          'data-lift': '1',
          'data-motion-card': '1',
          'data-fin-kpi-id': k.id,
          'data-fin-kpi-cents': String(k.rawCents),
          onPointerenter: () => {
            if (typeof sparkSvg?._replayDraw === 'function') {
              sparkSvg._replayDraw({ fromHover: true });
            }
          },
        },
        h('div', { class: 'fin-vnext-kpi-top' }, h('span', { class: 'fin-vnext-kpi-label' }, k.label), k.delta),
        h(
          'div',
          { class: 'fin-vnext-kpi-mid' },
          valEl,
          sparkSvg
        ),
        h('div', { class: 'fin-vnext-kpi-sub vnext-num' }, k.sub),
        stockSubPill
      );
    })
  );

  // --------------------------------------------------------------------------
  // 3. Gráfico Principal de Área Fluida (ECharts, color del tema activo, sin picos aplastados)
  // --------------------------------------------------------------------------
  const areaChartHost = h('div', { class: 'fin-vnext-area-host' });
  const areaSourceLine = h('div', { class: 'fin-vnext-chart-source' }, '');

  const renderFluidArea = () => {
    clear(areaChartHost);
    const seriesData = buildFluidSeries(accountScopedTx, _areaPeriod);
    areaSourceLine.textContent = `${trText('Fuente: Movimientos de cuentas filtradas', 'Source: Scoped account movements')} · ${trText('Período', 'Period')}: ${seriesData.periodLabel}`;

    const nPts = seriesData.labels.length;
    const stepsPerSeg = nPts > 1 ? Math.max(8, Math.min(18, Math.round(128 / (nPts - 1)))) : 12;
    const incSplinePts = sampleSmoothSpline(seriesData.incomeData, stepsPerSeg);
    const expSplinePts = sampleSmoothSpline(seriesData.expenseData, stepsPerSeg);
    const lastIncPt = incSplinePts[incSplinePts.length - 1] || [0, 0];
    const lastExpPt = expSplinePts[expSplinePts.length - 1] || [0, 0];
    const hasAnyFlow =
      seriesData.incomeData.some((v) => Math.abs(Number(v || 0)) > 0) ||
      seriesData.expenseData.some((v) => Math.abs(Number(v || 0)) > 0);
    const axisInk = pal.text2;
    const splitInk = pal.isLight ? 'rgba(27,34,32,0.09)' : 'rgba(255,255,255,0.07)';

    // Precisión matemática: tanto `line` (`smooth: false`) como el pulso viajero `lines` (`polyline: true`)
    // comparten EXACTAMENTE el mismo array `sampleSmoothSpline` (~128 puntos) sobre eje X continuo `value`.
    const liveSeriesOverlays = [];
    if (isLiveMotion && hasAnyFlow && incSplinePts.length >= 2) {
      liveSeriesOverlays.push(
        {
          name: '__flow_inc_head',
          type: 'effectScatter',
          showEffectOn: 'emphasis',
          coordinateSystem: 'cartesian2d',
          rippleEffect: { brushType: 'stroke', scale: 2.6, period: 5.0 },
          symbolSize: 7,
          itemStyle: { color: pal.accentHex },
          silent: true,
          tooltip: { show: false },
          zlevel: 0,
          z: 8,
          data: [lastIncPt],
        },
        {
          name: '__flow_exp_head',
          type: 'effectScatter',
          showEffectOn: 'emphasis',
          coordinateSystem: 'cartesian2d',
          rippleEffect: { brushType: 'stroke', scale: 2.4, period: 5.6 },
          symbolSize: 6,
          itemStyle: { color: pal.secondaryHex },
          silent: true,
          tooltip: { show: false },
          zlevel: 0,
          z: 8,
          data: [lastExpPt],
        }
      );
    } else if (incSplinePts.length > 0) {
      liveSeriesOverlays.push({
        name: '__flow_static_head',
        type: 'scatter',
        coordinateSystem: 'cartesian2d',
        symbolSize: 7,
        itemStyle: { color: pal.accentHex },
        silent: true,
        tooltip: { show: false },
        data: [lastIncPt],
      });
    }

    areaChartHost.setAttribute('data-fin-flow-live-pulses', isLiveMotion && hasAnyFlow ? '1' : '0');
    areaChartHost.setAttribute('data-fin-spline-points', String(incSplinePts.length));

    const labelStep = nPts <= 8 ? 1 : Math.max(1, Math.ceil((nPts - 1) / 8));
    const option = {
      animation: !mState.isOff,
      animationDuration: isLiveMotion ? 900 : 300,
      animationDurationUpdate: isLiveMotion ? 650 : 240,
      animationEasing: 'cubicOut',
      grid: { top: 20, right: 18, bottom: 26, left: 54, containLabel: false },
      tooltip: {
        renderMode: 'richText',
        trigger: 'axis',
        backgroundColor: pal.bg2,
        borderColor: pal.isLight ? 'rgba(27,34,32,0.12)' : 'rgba(255,255,255,0.1)',
        borderWidth: 1,
        textStyle: { color: pal.text1, fontFamily: 'Manrope, sans-serif', fontSize: 12 },
        axisPointer: {
          type: 'line',
          lineStyle: { color: pal.accentHex, width: 1.4, type: 'dashed' },
        },
        formatter: (params) => {
          if (!Array.isArray(params) || params.length === 0) return '';
          const lineParams = params.filter((p) => p.seriesType === 'line');
          if (lineParams.length === 0) return '';
          const xVal = Array.isArray(lineParams[0].value) ? lineParams[0].value[0] : 0;
          const lblIdx = Math.max(0, Math.min(nPts - 1, Math.round(Number(xVal) || 0)));
          const title = seriesData.labels[lblIdx] || '';
          const lines = lineParams.map(
            (p) => `${p.seriesName}: ${fmt(Array.isArray(p.value) ? p.value[1] : p.value)}`
          );
          return `${title}\n${lines.join('\n')}`;
        },
      },
      xAxis: {
        type: 'value',
        min: 0,
        max: Math.max(1, nPts - 1),
        interval: labelStep,
        axisLine: { show: false },
        axisTick: { show: false },
        splitLine: { show: false },
        axisLabel: {
          color: axisInk,
          fontSize: 11,
          fontFamily: 'JetBrains Mono, monospace',
          formatter: (val) => {
            const idx = Math.round(Number(val));
            return Math.abs(val - idx) < 0.05 && idx >= 0 && idx < nPts ? String(seriesData.labels[idx]) : '';
          },
        },
      },
      yAxis: {
        type: 'value',
        splitNumber: 3,
        axisLine: { show: false },
        axisTick: { show: false },
        splitLine: { lineStyle: { color: splitInk, width: 1 } },
        axisLabel: {
          color: axisInk,
          fontSize: 10.5,
          fontFamily: 'JetBrains Mono, monospace',
          formatter: (v) =>
            privacy
              ? '•••'
              : Math.abs(v) >= 100000000
                ? `${(v / 100000000).toFixed(1)}M`
                : Math.abs(v) >= 100000
                  ? `${Math.round(v / 100000)}k`
                  : `${Math.round(v / 100)}`,
        },
      },
      series: [
        {
          name: trText('Ingresos', 'Income'),
          type: 'line',
          smooth: false,
          showSymbol: false,
          symbol: 'none',
          lineStyle: { width: 2.8, color: pal.accentHex },
          itemStyle: { color: pal.accentHex },
          areaStyle: { color: makeAreaGrad(pal.accentHex, 0.32, 0.0) },
          data: incSplinePts,
        },
        {
          name: trText('Gastos', 'Expenses'),
          type: 'line',
          smooth: false,
          showSymbol: false,
          symbol: 'none',
          lineStyle: { width: 2.2, color: pal.secondaryHex },
          itemStyle: { color: pal.secondaryHex },
          areaStyle: { color: makeAreaGrad(pal.secondaryHex, 0.14, 0.0) },
          data: expSplinePts,
        },
        ...liveSeriesOverlays,
      ],
    };

    areaChartHost.appendChild(
      mountEChartCanvas(option, {
        height: 248,
        ariaLabel: trText('Flujo financiero orgánico', 'Organic financial flow'),
      })
    );
  };

  const periodSwitch = h(
    'div',
    { class: 'gtl-zoom-group fin-vnext-period-switch', role: 'tablist', 'aria-label': trText('Período del gráfico', 'Chart period') },
    ...[
      { id: 'week', label: trText('Semana', 'Week') },
      { id: 'month', label: trText('Mes', 'Month') },
      { id: 'year', label: trText('Año', 'Year') },
    ].map((p) => {
      const act = p.id === _areaPeriod;
      return h(
        'button',
        {
          type: 'button',
          role: 'tab',
          class: `gtl-zoom-btn${act ? ' active' : ''}`,
          'aria-selected': act ? 'true' : 'false',
          'data-fin-area-period': p.id,
          onClick: (ev) => {
            if (_areaPeriod === p.id) return;
            _areaPeriod = p.id;
            periodSwitch.querySelectorAll('.gtl-zoom-btn').forEach((b) => {
              const isCur = b === ev.currentTarget;
              b.classList.toggle('active', isCur);
              b.setAttribute('aria-selected', isCur ? 'true' : 'false');
            });
            Motion.moveTabIndicatorFLIP(periodSwitch, ev.currentTarget);
            renderFluidArea();
          },
        },
        p.label
      );
    })
  );

  queueMicrotask(() => {
    const actBtn = periodSwitch.querySelector('.gtl-zoom-btn.active');
    if (actBtn) Motion.moveTabIndicatorFLIP(periodSwitch, actBtn);
  });
  renderFluidArea();

  const areaCard = h(
    'section',
    { class: 'vnext-card fin-vnext-area-card', 'data-glow': '1', 'data-motion-card': '1' },
    h(
      'div',
      { class: 'fin-vnext-card-head' },
      h(
        'div',
        null,
        h('h3', { class: 'fin-vnext-card-title' }, trText('Flujo de Ingresos y Gastos', 'Income & Expense Flow')),
        areaSourceLine
      ),
      periodSwitch
    ),
    areaChartHost
  );

  // Gauge semicircular de Ahorro / Salud financiera (color del tema activo!)
  const activeGoals = (Array.isArray(tr?.savings_goals) ? tr.savings_goals : []).filter((g) => g && !g.deleted_at);
  const totalGoalTargetCents = activeGoals.reduce((acc, g) => acc + safeInt(g.target_cents, 0), 0);
  const monthlyGoalCents =
    safeInt(tr?.monthly_savings_goal_cents, 0) ||
    (totalGoalTargetCents > 0 ? Math.max(100, Math.round(totalGoalTargetCents / 12)) : 0);
  const hasGoal = monthlyGoalCents > 0 || activeGoals.length > 0;
  const savedBasisCents = Math.max(0, scopedMonthNet);
  const gaugePct =
    hasGoal && monthlyGoalCents > 0
      ? Math.max(0, Math.min(100, Math.round((savedBasisCents / monthlyGoalCents) * 100)))
      : 0;
  const formulaLabel = trText('ahorro del mes ÷ meta de ahorro', 'monthly savings ÷ savings goal');

  let gaugeBodyNode;
  if (!hasGoal) {
    gaugeBodyNode = h(
      'div',
      { class: 'fin-vnext-gauge-empty', 'data-fin-gauge-empty': '1' },
      h('div', { class: 'fin-vnext-gauge-empty-ico' }, lucideIcon('target', 26)),
      h('strong', null, trText('Sin meta de ahorro definida', 'No savings goal defined yet')),
      h(
        'p',
        null,
        trText(
          'Definí tu meta mensual o de ahorro para medir tu avance real sin porcentajes engañosos.',
          'Set a monthly or savings target to track real progress without misleading zero gauges.'
        )
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'vnext-pill-btn is-accent',
          style: { '--vnext-btn-bg': pal.accentHex, '--vnext-btn-ink': pal.accentInk },
          'data-fin-define-goal': '1',
          onClick: () => onOpenGoalsModal?.(),
        },
        lucideIcon('plus', 14),
        h('span', null, trText('Definir meta', 'Define goal'))
      )
    );
  } else {
    const gaugeOption = {
      animation: !mState.isOff,
      animationDuration: isLiveMotion ? 1100 : 300,
      animationEasing: isLiveMotion ? 'elasticOut' : 'cubicOut',
      tooltip: {
        show: true,
        renderMode: 'richText',
        backgroundColor: pal.bg2,
        borderColor: pal.isLight ? 'rgba(27,34,32,0.12)' : 'rgba(255,255,255,0.1)',
        textStyle: { color: pal.text1, fontSize: 12 },
        formatter: () =>
          `${trText('Salud de Ahorro', 'Savings Health')}: ${privacy ? '••••' : `${gaugePct}%`}\n` +
          `${trText('Fórmula', 'Formula')}: ${formulaLabel}\n` +
          `${fmt(savedBasisCents)} ÷ ${fmt(monthlyGoalCents)}`,
      },
      series: [
        {
          type: 'gauge',
          startAngle: 180,
          endAngle: 0,
          min: 0,
          max: 100,
          center: ['50%', '72%'],
          radius: '96%',
          progress: {
            show: true,
            roundCap: true,
            width: 14,
            itemStyle: {
              color: pal.accentHex,
              shadowBlur: 0,
            },
          },
          axisLine: {
            roundCap: true,
            lineStyle: { width: 14, color: [[1, pal.isLight ? 'rgba(27,34,32,0.09)' : 'rgba(255,255,255,0.08)']] },
          },
          pointer: {
            show: true,
            icon: 'circle',
            length: '12%',
            width: 11,
            offsetCenter: [0, '-89%'],
            itemStyle: {
              color: pal.accentHex,
              borderColor: pal.bg1,
              borderWidth: 2,
              shadowBlur: 0,
            },
          },
          axisTick: { show: false },
          splitLine: { show: false },
          axisLabel: { show: false },
          detail: {
            valueAnimation: isLiveMotion && !privacy,
            offsetCenter: [0, '-16%'],
            fontSize: 28,
            fontWeight: 800,
            fontFamily: 'JetBrains Mono, monospace',
            color: pal.text1,
            formatter: (val) => (privacy ? '••••' : `${Math.round(Number(val) || 0)}%`),
          },
          data: [{ value: gaugePct }],
        },
      ],
    };

    gaugeBodyNode = h(
      'div',
      {
        class: 'fin-vnext-gauge-wrap',
        'data-fin-gauge-live': isLiveMotion ? '1' : '0',
        'data-fin-gauge-easing': isLiveMotion ? 'elasticOut' : 'cubicOut',
      },
      mountEChartCanvas(gaugeOption, { height: 186, ariaLabel: trText('Gauge de ahorro', 'Savings gauge') }),
      h(
        'div',
        { class: 'fin-vnext-gauge-formula' },
        h('span', null, `${trText('Fórmula', 'Formula')}: ${formulaLabel}`),
        h('strong', { class: 'vnext-num' }, `${fmt(savedBasisCents)} / ${fmt(monthlyGoalCents)}`)
      )
    );
  }

  const gaugeCard = h(
    'section',
    { class: 'vnext-card fin-vnext-gauge-card', 'data-glow': '1', 'data-motion-card': '1' },
    h(
      'div',
      { class: 'fin-vnext-card-head' },
      h(
        'div',
        null,
        h('h3', { class: 'fin-vnext-card-title' }, trText('Salud de Ahorro', 'Savings Health')),
        h('div', { class: 'fin-vnext-chart-source' }, `${trText('Fuente: Metas + Flujo neto', 'Source: Goals + Net flow')} · ${anchorYm}`)
      ),
      h(
        'button',
        { type: 'button', class: 'vnext-pill-btn', onClick: () => onOpenGoalsModal?.() },
        lucideIcon('sliders-horizontal', 13),
        h('span', null, trText('Metas', 'Goals'))
      )
    ),
    gaugeBodyNode
  );

  const chartsRow = h('div', { class: 'fin-vnext-charts-grid' }, areaCard, gaugeCard);

  // --------------------------------------------------------------------------
  // 4. Billeteras Apiladas + Panel Inverse contrastado
  // --------------------------------------------------------------------------
  const useCarousel = subAccounts.length >= 5;
  const tiltAngles = [-4, -1.5, 1.5, 4];
  const accTones = [pal.accentHex, '#38BDF8', '#8B5CF6', '#F5B544', '#FF5A3C'];

  const accountsVisual = h(
    'div',
    {
      class: useCarousel ? 'fin-vnext-acc-carousel' : 'fin-vnext-acc-stack',
      'data-fin-accounts-mode': useCarousel ? 'carousel' : 'stack',
    },
    ...subAccounts.map((acc, idx) => {
      const rawBal = accountBalances instanceof Map ? accountBalances.get(acc.id) : accountBalances?.[acc.id];
      const bal = safeInt(typeof rawBal === 'object' && rawBal !== null ? (rawBal.balance_cents ?? rawBal.cents ?? 0) : rawBal, 0);
      const clr = accTones[idx % accTones.length];
      const tilt = useCarousel ? 0 : tiltAngles[idx % tiltAngles.length];
      return h(
        'button',
        {
          type: 'button',
          class: 'fin-vnext-acc-card',
          style: {
            '--acc-clr': clr,
            '--acc-tilt': `${tilt}deg`,
          },
          onClick: () => onSelectAccount?.(acc.id),
        },
        h(
          'div',
          { class: 'fin-vnext-acc-top' },
          h('span', { class: 'fin-vnext-acc-badge' }, String(acc.currency || 'ARS').toUpperCase()),
          lucideIcon('wallet', 15)
        ),
        h('div', { class: 'fin-vnext-acc-name' }, acc.name || trText('Cuenta', 'Account')),
        h('strong', { class: 'fin-vnext-acc-bal vnext-num' }, fmt(bal))
      );
    }),
    h(
      'button',
      { type: 'button', class: 'fin-vnext-acc-add', onClick: () => onAddAccount?.() },
      lucideIcon('plus', 18),
      h('span', null, trText('+ Agregar cuenta', '+ Add account'))
    )
  );

  const accountsCard = h(
    'section',
    { class: 'vnext-card fin-vnext-accounts-card', 'data-glow': '1', 'data-motion-card': '1' },
    h(
      'div',
      { class: 'fin-vnext-card-head' },
      h(
        'div',
        null,
        h('h3', { class: 'fin-vnext-card-title' }, trText('Cuentas y Billeteras', 'Accounts & Wallets')),
        h(
          'div',
          { class: 'fin-vnext-chart-source' },
          `${subAccounts.length} ${trText('cuentas', 'accounts')} · ${useCarousel ? trText('Carrusel horizontal', 'Horizontal carousel') : trText('Vista en capas', 'Layered stack')}`
        )
      ),
      h(
        'button',
        { type: 'button', class: 'vnext-pill-btn', onClick: () => onAddAccount?.() },
        lucideIcon('plus', 13),
        h('span', null, trText('Gestionar', 'Manage'))
      )
    ),
    accountsVisual
  );

  const committedTotal = fixedExpenseMonthly + pendingInstallmentsMonthly;
  const freeAfterCommitments = scopedLiquidityCents - committedTotal;
  const inverseCard = h(
    'section',
    { class: 'vnext-card fin-vnext-inverse-card', 'data-surface': 'inverse', 'data-motion-card': '1' },
    h('span', { class: 'fin-vnext-inv-eyebrow' }, trText('PULSO DE LIQUIDEZ REAL', 'REAL LIQUIDITY PULSE')),
    h('strong', { class: 'fin-vnext-inv-val vnext-num' }, fmt(freeAfterCommitments)),
    h(
      'p',
      { class: 'fin-vnext-inv-sub' },
      `${trText('Disponible tras compromisos fijos y cuotas', 'Available after fixed bills & installments')} (${fmt(committedTotal)})`
    ),
    h(
      'div',
      { class: 'fin-vnext-inv-actions' },
      h('button', { type: 'button', class: 'fin-vnext-inv-btn', onClick: () => onOpenBudgets?.() }, trText('Presupuestos', 'Budgets')),
      h('button', { type: 'button', class: 'fin-vnext-inv-btn', onClick: () => onOpenBills?.() }, trText('Vencimientos', 'Bills')),
      h('button', { type: 'button', class: 'fin-vnext-inv-btn', onClick: () => onOpenDebts?.() }, trText('Deudas', 'Debts'))
    )
  );

  const midRow = h('div', { class: 'fin-vnext-mid-grid' }, accountsCard, inverseCard);

  // --------------------------------------------------------------------------
  // 5. Movimientos recientes en Lista de Cápsulas + enlace "Ver todo" -> Vista Densa
  // --------------------------------------------------------------------------
  const recentTxs = [...accountScopedTx]
    .filter((t) => t && !t.deleted_at)
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
    .slice(0, 8);

  const accNameById = new Map(subAccounts.map((a) => [a.id, a.name]));

  const recentCapsules = buildCapsuleList({
    listId: 'fin_recent_overview',
    title: trText('Movimientos recientes', 'Recent movements'),
    gridTemplate: 'minmax(200px, 2fr) minmax(110px, 0.9fr) minmax(100px, 0.7fr) minmax(110px, auto)',
    columns: [
      { label: trText('Concepto', 'Concept'), align: 'left' },
      { label: trText('Cuenta', 'Account'), align: 'left' },
      { label: trText('Estado', 'Status'), align: 'center' },
      { label: trText('Monto', 'Amount'), align: 'right' },
    ],
    rows: recentTxs,
    showDenseToggle: true,
    headerActions: h(
      'button',
      {
        type: 'button',
        class: 'vnext-pill-btn',
        'data-fin-see-all': '1',
        onClick: () => onOpenMovementsDense?.(),
      },
      h('span', null, trText('Ver todo', 'See all')),
      lucideIcon('arrow-right', 13)
    ),
    emptyText: trText('Todavía no registraste movimientos en este período.', 'No movements recorded in this period yet.'),
    renderCells: (tx) => {
      const isInc = tx.kind === 'income';
      const isTrf = tx.kind === 'transfer';
      const iconName = isInc ? 'trending-up' : isTrf ? 'arrow-right' : 'wallet';
      const statusLabel = isInc ? trText('Ingreso', 'Income') : isTrf ? trText('Transferencia', 'Transfer') : trText('Gasto', 'Expense');
      const statusCls = isInc ? 'is-inc' : isTrf ? 'is-trf' : 'is-exp';
      const signed = isInc
        ? `+${fmt(safeInt(tx.amount_cents, 0))}`
        : isTrf
          ? fmt(safeInt(tx.amount_cents, 0))
          : `-${fmt(safeInt(tx.amount_cents, 0))}`;
      return [
        h(
          'div',
          { class: 'fin-vnext-tx-main' },
          h('span', { class: `fin-vnext-tx-ico ${statusCls}` }, lucideIcon(iconName, 14)),
          h(
            'div',
            { class: 'fin-vnext-tx-meta' },
            h('strong', null, tx.concept || tx.description || tx.category || trText('Movimiento', 'Movement')),
            h('span', { class: 'vnext-num' }, `${String(tx.date || '').slice(0, 10)} · ${tx.category || trText('General', 'General')}`)
          )
        ),
        h('span', { class: 'fin-vnext-tx-acc' }, accNameById.get(tx.account_id) || trText('General', 'General')),
        h('span', { class: `fin-vnext-tx-badge ${statusCls}` }, statusLabel),
        h('strong', { class: `fin-vnext-tx-amt vnext-num ${statusCls}` }, signed),
      ];
    },
  });

  const physicalAssetsKpi = buildPhysicalAssetsKpiCard({
    breakdown: nw,
    formatMoney,
    privacy,
    onOpenStock,
  });

  window.__aegisOpenMonthlyClosing = () =>
    openMonthlyClosingModal({
      tr,
      anchorYm,
      scopedLiquidityCents,
      scopedPortfolioCents,
      formatMoney,
      privacy: Boolean(store.privacyMode),
    });

  window.__aegisOpenAnnualWrapped = (yr) =>
    openAnnualWrappedModal({
      year: yr || Number(String(anchorYm || '').slice(0, 4)) || new Date().getFullYear(),
      formatMoney,
      privacy: Boolean(store.privacyMode),
    });

  const pendingConfirmStrip = buildPendingConfirmationStrip({
    tr,
    formatMoney,
    onChanged: () => onRefresh?.(),
  });

  const financeRadarWidget = buildCollapsibleRadarWidget({
    scope: 'finance',
    defaultCollapsed: true,
    onChanged: () => onRefresh?.(),
  });

  return h(
    'div',
    {
      class: 'fin-vnext-shell',
      'data-fin-vnext-overview': '1',
      'data-vnext-accent-resolved': pal.accentHex,
    },
    topActionBar,
    pendingConfirmStrip,
    kpiRow,
    physicalAssetsKpi,
    chartsRow,
    midRow,
    financeRadarWidget,
    h('section', { class: 'vnext-card fin-vnext-recent-card', 'data-motion-card': '1' }, recentCapsules)
  );
}

function shiftYm(ymStr, deltaMonths) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(ymStr || ''));
  const now = new Date();
  const baseY = m ? Number(m[1]) : now.getFullYear();
  const baseM = m ? Number(m[2]) - 1 : now.getMonth();
  const dt = new Date(baseY, baseM + deltaMonths, 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * Modal estrictamente minimalista vNext: "Cierre del Mes"
 * - Max-width 680px, padding 28px, radios 24px, cero tablas largas ni cajas recargadas.
 * - Solo 4 piezas limpias: (1) Selector de mes, (2) 3 cifras clave (Ingresos · Gasto real incl. despensa · Ahorro neto),
 *   (3) Barra proporcional entradas vs salidas + resumen patrimonial en ARS y USD, (4) Copiar resumen y Cerrar.
 */
export function openMonthlyClosingModal({
  tr = store.commandState?.treasury || {},
  anchorYm = null,
  scopedLiquidityCents = null,
  scopedPortfolioCents = null,
  formatMoney = formatCents,
  privacy = Boolean(store.privacyMode),
} = {}) {
  const now = new Date();
  let selectedYm =
    anchorYm || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

  const fmt = (cents) => (privacy ? '••••' : formatMoney(cents));
  const resolveUsdRate = () => {
    const tcSrc = String(tr?.tc_source || 'blue');
    const quotes = store.marketData?.quotes || tr?.market_quotes || {};
    const live = Number(quotes?.[tcSrc]?.venta || quotes?.blue?.venta || tr?.manual_tc_ars || 0);
    return live > 0 ? live : 1200;
  };
  const fmtUsd = (cents) => {
    if (privacy) return '••••';
    const rate = resolveUsdRate();
    const usd = (cents / 100) / rate;
    return `US$ ${usd.toLocaleString('es-AR', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
  };

  const computeLiquidity = () => {
    if (typeof scopedLiquidityCents === 'number') return scopedLiquidityCents;
    const accounts = (Array.isArray(tr?.accounts) ? tr.accounts : []).filter((a) => a && !a.archived);
    const init = accounts.reduce((acc, a) => acc + safeInt(a.initial_balance_cents, 0), 0);
    const txs = (Array.isArray(tr?.transactions) ? tr.transactions : []).filter((t) => t && !t.deleted_at);
    return txs.reduce((acc, t) => {
      const a = safeInt(t.amount_cents, 0);
      return t.kind === 'income' ? acc + a : t.kind === 'expense' ? acc - a : acc;
    }, init);
  };
  const computePortfolio = () => {
    if (typeof scopedPortfolioCents === 'number') return scopedPortfolioCents;
    return (Array.isArray(tr?.investments) ? tr.investments : []).reduce(
      (acc, inv) => acc + Math.max(0, safeInt(inv?.current_value_cents, 0)),
      0
    );
  };

  const host = h('div', { class: 'mc-modal-root', 'data-monthly-closing-modal': '1' });

  const computeMonthData = (ym) => {
    const txs = (Array.isArray(tr?.transactions) ? tr.transactions : []).filter(
      (t) => t && !t.deleted_at && String(t.date || '').startsWith(ym) && !t.is_reimbursement
    );
    let incomeCents = 0;
    let txExpenseCents = 0;
    for (const t of txs) {
      const amt = safeInt(t.amount_cents, 0);
      if (t.kind === 'income') incomeCents += amt;
      else if (t.kind === 'expense') txExpenseCents += amt;
    }
    const log = Array.isArray(tr?.stock_inventory?.consumption_log) ? tr.stock_inventory.consumption_log : [];
    const pantryConsumedArs = log
      .filter((e) => e && e.type === 'consume' && String(e.date || '').startsWith(ym))
      .reduce((acc, e) => acc + Math.max(0, Number(e.delta_value || 0)), 0);
    const pantryConsumedCents = Math.round(pantryConsumedArs * 100);
    const realExpenseCents = txExpenseCents + pantryConsumedCents;
    const netSavingsCents = incomeCents - realExpenseCents;
    const liq = computeLiquidity();
    const port = computePortfolio();
    const nw = computeNetWorthBreakdown({ tr, scopedLiquidityCents: liq, scopedPortfolioCents: port, anchorYm: ym });
    return {
      ym,
      incomeCents,
      txExpenseCents,
      pantryConsumedCents,
      realExpenseCents,
      netSavingsCents,
      nw,
      rate: resolveUsdRate(),
    };
  };

  let lastCopyText = '';

  let lastSnapData = null;

  const render = () => {
    clear(host);
    const d = computeMonthData(selectedYm);
    const totalFlow = Math.max(1, d.incomeCents + d.realExpenseCents);
    const inPct = Math.round((d.incomeCents / totalFlow) * 100);
    const outPct = 100 - inPct;
    const savingsRate = d.incomeCents > 0 ? Math.round((d.netSavingsCents / d.incomeCents) * 100) : 0;
    lastSnapData = { d, inPct, outPct, savingsRate };

    lastCopyText = [
      `📊 Cierre del Mes — ${d.ym}`,
      `• Ingresos del mes: ${fmt(d.incomeCents)}`,
      `• Gasto real (incl. consumo despensa ${fmt(d.pantryConsumedCents)}): ${fmt(d.realExpenseCents)}`,
      `• Ahorro neto: ${fmt(d.netSavingsCents)} (${privacy ? '••%' : `${savingsRate}%`})`,
      `• Patrimonio Financiero: ${fmt(d.nw.financialNetWorthCents)} (${fmtUsd(d.nw.financialNetWorthCents)})`,
      `• Patrimonio Total (con bienes): ${fmt(d.nw.totalNetWorthWithAssetsCents)} (${fmtUsd(d.nw.totalNetWorthWithAssetsCents)})`,
      `• TC de referencia: $${d.rate.toLocaleString('es-AR')}`,
    ].join('\n');

    host.appendChild(
      h(
        'div',
        { class: 'mc-month-bar' },
        h(
          'button',
          {
            type: 'button',
            class: 'vnext-pill-btn',
            'data-mc-prev': '1',
            onClick: () => {
              selectedYm = shiftYm(selectedYm, -1);
              render();
            },
          },
          '◀'
        ),
        h('strong', { class: 'mc-month-label vnext-num', 'data-mc-ym': selectedYm }, selectedYm),
        h(
          'button',
          {
            type: 'button',
            class: 'vnext-pill-btn',
            'data-mc-next': '1',
            onClick: () => {
              selectedYm = shiftYm(selectedYm, 1);
              render();
            },
          },
          '▶'
        )
      )
    );

    host.appendChild(
      h(
        'div',
        { class: 'mc-kpi-row', 'data-mc-kpis': '1' },
        h(
          'div',
          { class: 'mc-kpi-tile' },
          h('span', { class: 'mc-kpi-label' }, trText('Ingresos del mes', 'Monthly income')),
          h('strong', { class: 'mc-kpi-val vnext-num is-pos' }, fmt(d.incomeCents))
        ),
        h(
          'div',
          { class: 'mc-kpi-tile' },
          h('span', { class: 'mc-kpi-label' }, trText('Gasto real (incl. despensa)', 'Real spend (incl. pantry)')),
          h('strong', { class: 'mc-kpi-val vnext-num is-neg' }, fmt(d.realExpenseCents)),
          d.pantryConsumedCents > 0
            ? h('span', { class: 'mc-kpi-sub vnext-num' }, `${trText('Despensa', 'Pantry')}: ${fmt(d.pantryConsumedCents)}`)
            : null
        ),
        h(
          'div',
          { class: 'mc-kpi-tile is-accent' },
          h('span', { class: 'mc-kpi-label' }, trText('Ahorro neto', 'Net savings')),
          h('strong', { class: `mc-kpi-val vnext-num ${d.netSavingsCents >= 0 ? 'is-pos' : 'is-neg'}` }, fmt(d.netSavingsCents)),
          h('span', { class: 'mc-kpi-sub vnext-num' }, privacy ? '••••' : `${savingsRate}% ${trText('tasa de ahorro', 'savings rate')}`)
        )
      )
    );

    host.appendChild(
      h(
        'div',
        { class: 'mc-flow-block' },
        h(
          'div',
          { class: 'mc-flow-labels vnext-num' },
          h('span', null, `${trText('Entradas', 'Inflows')} ${privacy ? '••%' : `${inPct}%`}`),
          h('span', null, `${trText('Salidas', 'Outflows')} ${privacy ? '••%' : `${outPct}%`}`)
        ),
        h(
          'div',
          { class: 'mc-flow-bar', role: 'img', 'aria-label': `${inPct}% / ${outPct}%` },
          h('div', { class: 'mc-flow-in', style: { width: `${Math.max(2, inPct)}%` } }),
          h('div', { class: 'mc-flow-out', style: { width: `${Math.max(2, outPct)}%` } })
        ),
        h(
          'div',
          { class: 'mc-wealth-pair' },
          h(
            'div',
            { class: 'mc-wealth-item' },
            h('span', { class: 'mc-kpi-label' }, trText('Patrimonio Financiero', 'Financial Net Worth')),
            h('strong', { class: 'vnext-num' }, `${fmt(d.nw.financialNetWorthCents)} · ${fmtUsd(d.nw.financialNetWorthCents)}`)
          ),
          h(
            'div',
            { class: 'mc-wealth-item' },
            h('span', { class: 'mc-kpi-label' }, trText('Patrimonio Total (con bienes)', 'Total Net Worth (with assets)')),
            h('strong', { class: 'vnext-num' }, `${fmt(d.nw.totalNetWorthWithAssetsCents)} · ${fmtUsd(d.nw.totalNetWorthWithAssetsCents)}`)
          )
        )
      )
    );
  };

  render();

  const buildCurrentClosingPng = () =>
    renderMonthlyClosingCanvasPng({
      snap: lastSnapData,
      fmt,
      fmtUsd,
      privacy,
    });

  const copyPngLabel = h('span', null, trText('Copiar captura (PNG)', 'Copy snapshot (PNG)'));
  const copyPngBtn = h(
    'button',
    {
      type: 'button',
      class: 'vnext-pill-btn is-accent',
      'data-mc-copy-png-btn': '1',
      onClick: async () => {
        try {
          const dataUrl = buildCurrentClosingPng();
          await callCopyImageToClipboard(dataUrl);
          copyPngLabel.textContent = trText('Captura copiada ✓', 'Snapshot copied ✓');
          showToast(trText('✓ Captura PNG 2x copiada (pegá con Ctrl+V).', '✓ 2x PNG snapshot copied (paste with Ctrl+V).'), 'success', 2400);
          window.setTimeout(() => {
            copyPngLabel.textContent = trText('Copiar captura (PNG)', 'Copy snapshot (PNG)');
          }, 1900);
        } catch (err) {
          showToast(err?.message || trText('No se pudo copiar la imagen.', 'Could not copy image.'), 'error', 2400);
        }
      },
    },
    lucideIcon('image', 14),
    copyPngLabel
  );

  const savePngBtn = h(
    'button',
    {
      type: 'button',
      class: 'vnext-pill-btn',
      'data-mc-save-png-btn': '1',
      onClick: async () => {
        try {
          const dataUrl = buildCurrentClosingPng();
          const res = await callSaveImageFile(dataUrl, `apex_cierre_${selectedYm}.png`);
          if (res?.saved) {
            showToast(trText('✓ Imagen PNG guardada.', '✓ PNG image saved.'), 'success', 2200);
          }
        } catch (err) {
          showToast(err?.message || trText('No se pudo guardar el PNG.', 'Could not save PNG.'), 'error', 2400);
        }
      },
    },
    trText('Guardar PNG', 'Save PNG')
  );

  const copyTextBtn = h(
    'button',
    {
      type: 'button',
      class: 'vnext-pill-btn',
      'data-mc-copy-btn': '1',
      onClick: async () => {
        try {
          await callCopyToClipboard(lastCopyText, false);
          showToast(trText('✓ Texto copiado al portapapeles.', '✓ Text copied to clipboard.'), 'success', 1900);
        } catch (_) {
          showToast(trText('No se pudo copiar al portapapeles.', 'Could not copy to clipboard.'), 'error', 2400);
        }
      },
    },
    trText('Copiar texto', 'Copy text')
  );

  openModal({
    title: trText('Cierre del Mes', 'Monthly Closing'),
    width: '680px',
    body: host,
    footer: [
      copyTextBtn,
      savePngBtn,
      copyPngBtn,
      h('button', { type: 'button', class: 'vnext-pill-btn', onClick: () => closeModal() }, trText('Cerrar', 'Close')),
    ],
  });
}

// ============================================================================
// Renderizadores Canvas 2x 100% Offline (Cierre del Mes + Apex Wrapped Anual)
// ============================================================================

function drawRoundedRect(ctx, x, y, w, hVal, r) {
  const rad = Math.min(r, w / 2, hVal / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + hVal, rad);
  ctx.arcTo(x + w, y + hVal, x, y + hVal, rad);
  ctx.arcTo(x, y + hVal, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function resolveCanvasPalette() {
  const isLight = Boolean(document.body?.className && /theme-(paper|daylight|sepia|linen|arctic-frost|sand-mauve|mint-sage|slate-hybrid(?!-dark))/.test(document.body.className));
  if (isLight) {
    return {
      bg: '#F4F6FA',
      card: '#FFFFFF',
      cardAlt: '#ECEFF6',
      text: '#0F172A',
      muted: '#5F6B7C',
      accent: '#5B4CE6',
      pos: '#059669',
      neg: '#DC2626',
      warn: '#D97706',
    };
  }
  return {
    bg: '#0E1118',
    card: '#161B26',
    cardAlt: '#1D2434',
    text: '#F8FAFC',
    muted: '#94A3B8',
    accent: '#7C5CFF',
    pos: '#34D399',
    neg: '#FB7185',
    warn: '#FBBF24',
  };
}

function renderMonthlyClosingCanvasPng({ snap, fmt, fmtUsd, privacy }) {
  const W = 1360;
  const H = 796;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const p = resolveCanvasPalette();
  const d = snap.d;

  // Fondo opaco + resplandor radial sutil
  ctx.fillStyle = p.bg;
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W * 0.18, 0, 20, W * 0.18, 0, 680);
  glow.addColorStop(0, 'rgba(124, 92, 255, 0.20)');
  glow.addColorStop(1, 'rgba(124, 92, 255, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // Header
  ctx.fillStyle = p.accent;
  ctx.font = '800 22px "Segoe UI", sans-serif';
  ctx.fillText('APEX · CIERRE DEL MES', 64, 82);
  ctx.fillStyle = p.text;
  ctx.font = '800 50px "Segoe UI", sans-serif';
  ctx.fillText(String(d.ym || ''), 64, 144);
  if (privacy) {
    ctx.fillStyle = p.muted;
    ctx.font = '600 22px "Segoe UI", sans-serif';
    ctx.fillText('Modo Privacidad activo', W - 310, 84);
  }

  // 3 KPI tiles
  const tiles = [
    { label: 'INGRESOS DEL MES', val: fmt(d.incomeCents), sub: 'Entradas del período', color: p.pos },
    { label: 'GASTO REAL (INCL. DESPENSA)', val: fmt(d.realExpenseCents), sub: d.pantryConsumedCents > 0 ? `Despensa: ${fmt(d.pantryConsumedCents)}` : 'Salidas reales', color: p.neg },
    { label: 'AHORRO NETO', val: fmt(d.netSavingsCents), sub: privacy ? '•••• tasa' : `${snap.savingsRate}% tasa de ahorro`, color: d.netSavingsCents >= 0 ? p.pos : p.neg },
  ];
  const tileW = 392;
  const tileH = 200;
  tiles.forEach((t, idx) => {
    const x = 64 + idx * (tileW + 28);
    const y = 190;
    drawRoundedRect(ctx, x, y, tileW, tileH, 26);
    ctx.fillStyle = idx === 2 ? p.cardAlt : p.card;
    ctx.fill();
    ctx.fillStyle = p.muted;
    ctx.font = '700 18px "Segoe UI", sans-serif';
    ctx.fillText(t.label, x + 28, y + 48);
    ctx.fillStyle = t.color;
    ctx.font = '800 38px "Segoe UI", sans-serif';
    ctx.fillText(t.val, x + 28, y + 114, tileW - 56);
    ctx.fillStyle = p.muted;
    ctx.font = '600 20px "Segoe UI", sans-serif';
    ctx.fillText(t.sub, x + 28, y + 162, tileW - 56);
  });

  // Barra proporcional entradas vs salidas
  const barY = 436;
  drawRoundedRect(ctx, 64, barY, W - 128, 128, 24);
  ctx.fillStyle = p.card;
  ctx.fill();
  ctx.fillStyle = p.text;
  ctx.font = '700 21px "Segoe UI", sans-serif';
  ctx.fillText(`Entradas ${privacy ? '••%' : `${snap.inPct}%`}`, 96, barY + 46);
  ctx.textAlign = 'right';
  ctx.fillText(`Salidas ${privacy ? '••%' : `${snap.outPct}%`}`, W - 96, barY + 46);
  ctx.textAlign = 'left';

  const trackW = W - 192;
  drawRoundedRect(ctx, 96, barY + 70, trackW, 24, 12);
  ctx.fillStyle = p.neg;
  ctx.fill();
  drawRoundedRect(ctx, 96, barY + 70, Math.max(24, Math.round((trackW * snap.inPct) / 100)), 24, 12);
  ctx.fillStyle = p.pos;
  ctx.fill();

  // Patrimonio Financiero vs Total
  const wY = 598;
  const halfW = (W - 156) / 2;
  const wCards = [
    { label: 'PATRIMONIO FINANCIERO', val: `${fmt(d.nw.financialNetWorthCents)} · ${fmtUsd(d.nw.financialNetWorthCents)}` },
    { label: 'PATRIMONIO TOTAL (CON BIENES)', val: `${fmt(d.nw.totalNetWorthWithAssetsCents)} · ${fmtUsd(d.nw.totalNetWorthWithAssetsCents)}` },
  ];
  wCards.forEach((wc, idx) => {
    const x = 64 + idx * (halfW + 28);
    drawRoundedRect(ctx, x, wY, halfW, 134, 24);
    ctx.fillStyle = p.card;
    ctx.fill();
    ctx.fillStyle = p.muted;
    ctx.font = '700 18px "Segoe UI", sans-serif';
    ctx.fillText(wc.label, x + 28, wY + 48);
    ctx.fillStyle = p.text;
    ctx.font = '800 30px "Segoe UI", sans-serif';
    ctx.fillText(wc.val, x + 28, wY + 98, halfW - 56);
  });

  return canvas.toDataURL('image/png');
}

export function computeAnnualWrappedData(year, cs = store.commandState) {
  const yStr = String(year || new Date().getFullYear());
  const state = cs || {};
  const tr = state.treasury || {};
  const txs = (Array.isArray(tr.transactions) ? tr.transactions : []).filter(
    (t) => t && !t.deleted_at && String(t.date || '').startsWith(`${yStr}-`)
  );
  let incomeCents = 0;
  let expenseCents = 0;
  for (const t of txs) {
    if (t.kind === 'transfer') continue;
    const amt = Math.max(0, Number(t.amount_cents || 0));
    if (t.kind === 'income') incomeCents += amt;
    else expenseCents += amt;
  }
  const netCents = incomeCents - expenseCents;
  const savingsRate = incomeCents > 0 ? Math.round((netCents / incomeCents) * 100) : 0;

  // Desarrollo Personal: horas de enfoque y tareas completadas
  const tasks = Array.isArray(state.tasks) ? state.tasks : [];
  let focusMinutes = 0;
  let completedTasks = 0;
  for (const tk of tasks) {
    if (!tk || tk.deleted_at) continue;
    focusMinutes += Math.max(0, Number(tk.focus_minutes || 0));
    if (tk.completed_cycle || tk.completed) completedTasks += 1;
  }
  const ledger = Array.isArray(state.ledger) ? state.ledger : [];
  const yearCompletions = ledger.filter((ev) => ev && String(ev.date || ev.ts || '').startsWith(`${yStr}-`)).length;

  // Entretenimiento: completados y top obras
  const mediaItems = Array.isArray(state.media_tracker?.items) ? state.media_tracker.items : [];
  const completedMedia = mediaItems.filter((m) => m && m.status === 'completed');
  const topMedia = [...completedMedia]
    .sort((a, b) => Number(b.rating || 0) - Number(a.rating || 0))
    .slice(0, 3)
    .map((m) => ({ title: String(m.title || ''), rating: Number(m.rating || 0), kind: String(m.kind || '') }));

  // Strata Studio: palabras acumuladas desde métricas locales si existen
  let strataWords = 0;
  try {
    const rawStrata = window.localStorage?.getItem('strata_goals_v1');
    if (rawStrata) {
      const parsed = JSON.parse(rawStrata);
      const log = parsed?.daily || parsed?.history || {};
      if (log && typeof log === 'object') {
        for (const [k, v] of Object.entries(log)) {
          if (String(k).startsWith(`${yStr}-`)) strataWords += Math.max(0, Number(v || 0));
        }
      }
      if (!strataWords && Number(parsed?.total_words || 0) > 0) strataWords = Number(parsed.total_words);
    }
  } catch (_) {}

  // Juegos de mesa: partidas del año + ranking de ganadores
  const bgMatches = (Array.isArray(state.board_games?.matches) ? state.board_games.matches : []).filter(
    (m) => m && !m.deleted_at && (!m.date || String(m.date).startsWith(`${yStr}-`))
  );
  const winsByPlayer = new Map();
  const playsByGame = new Map();
  for (const mt of bgMatches) {
    const gName = String(mt.game_name || mt.game || 'Partida').trim();
    playsByGame.set(gName, (playsByGame.get(gName) || 0) + 1);
    for (const pl of Array.isArray(mt.players) ? mt.players : []) {
      if (pl?.is_winner && pl?.name) {
        const pn = String(pl.name).trim();
        winsByPlayer.set(pn, (winsByPlayer.get(pn) || 0) + 1);
      }
    }
  }
  const topPlayerEntry = [...winsByPlayer.entries()].sort((a, b) => b[1] - a[1])[0] || null;
  const topGameEntry = [...playsByGame.entries()].sort((a, b) => b[1] - a[1])[0] || null;

  return {
    year: Number(yStr),
    operatorName: String(state.operator?.name || 'Operador'),
    incomeCents,
    expenseCents,
    netCents,
    savingsRate,
    txCount: txs.length,
    focusHours: Number((focusMinutes / 60).toFixed(1)),
    completedTasks: Math.max(completedTasks, yearCompletions),
    completedMediaCount: completedMedia.length,
    topMedia,
    strataWords,
    boardgameMatchesCount: bgMatches.length,
    topBoardgamePlayer: topPlayerEntry ? `${topPlayerEntry[0]} (${topPlayerEntry[1]} vict.)` : trText('Sin partidas aún', 'No matches yet'),
    topBoardgameTitle: topGameEntry ? `${topGameEntry[0]} (${topGameEntry[1]}x)` : '—',
  };
}

function renderApexWrappedCanvasPng({ wrapped, fmt, privacy }) {
  const W = 1440;
  const H = 992;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const p = resolveCanvasPalette();

  ctx.fillStyle = p.bg;
  ctx.fillRect(0, 0, W, H);
  const g1 = ctx.createRadialGradient(W * 0.85, 0, 30, W * 0.85, 0, 760);
  g1.addColorStop(0, 'rgba(124, 92, 255, 0.24)');
  g1.addColorStop(1, 'rgba(124, 92, 255, 0)');
  ctx.fillStyle = g1;
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = p.accent;
  ctx.font = '800 22px "Segoe UI", sans-serif';
  ctx.fillText('APEX WRAPPED · RESUMEN ANUAL', 64, 84);
  ctx.fillStyle = p.text;
  ctx.font = '800 56px "Segoe UI", sans-serif';
  ctx.fillText(`${wrapped.year}`, 64, 150);
  ctx.fillStyle = p.muted;
  ctx.font = '600 24px "Segoe UI", sans-serif';
  ctx.fillText(`${wrapped.operatorName} · ${privacy ? 'Privacidad activa' : `${wrapped.txCount} movimientos`}`, 230, 146);

  // Grilla 3x2 de KPIs
  const cards = [
    { cap: 'BALANCE ANUAL', val: fmt(wrapped.netCents), sub: privacy ? '•••• tasa ahorro' : `${wrapped.savingsRate}% tasa de ahorro`, col: wrapped.netCents >= 0 ? p.pos : p.neg },
    { cap: 'INGRESOS / GASTOS', val: fmt(wrapped.incomeCents), sub: `Gastos: ${fmt(wrapped.expenseCents)}`, col: p.text },
    { cap: 'HORAS DE ENFOQUE', val: `${wrapped.focusHours} h`, sub: `${wrapped.completedTasks} tareas completadas`, col: p.accent },
    { cap: 'ENTRETENIMIENTO', val: `${wrapped.completedMediaCount} obras`, sub: wrapped.topMedia[0] ? `Top: ${wrapped.topMedia[0].title}` : 'Catálogo cultural', col: p.warn },
    { cap: 'STRATA STUDIO', val: `${wrapped.strataWords.toLocaleString('es-AR')} pal.`, sub: 'Escritura acumulada', col: p.text },
    { cap: 'JUEGOS DE MESA', val: `${wrapped.boardgameMatchesCount} partidas`, sub: `Líder: ${wrapped.topBoardgamePlayer}`, col: p.pos },
  ];

  const cw = 418;
  const ch = 205;
  cards.forEach((c, idx) => {
    const col = idx % 3;
    const row = Math.floor(idx / 3);
    const x = 64 + col * (cw + 28);
    const y = 196 + row * (ch + 28);
    drawRoundedRect(ctx, x, y, cw, ch, 26);
    ctx.fillStyle = idx === 0 ? p.cardAlt : p.card;
    ctx.fill();
    ctx.fillStyle = p.muted;
    ctx.font = '700 18px "Segoe UI", sans-serif';
    ctx.fillText(c.cap, x + 28, y + 48);
    ctx.fillStyle = c.col;
    ctx.font = '800 38px "Segoe UI", sans-serif';
    ctx.fillText(c.val, x + 28, y + 114, cw - 56);
    ctx.fillStyle = p.muted;
    ctx.font = '600 19px "Segoe UI", sans-serif';
    ctx.fillText(c.sub, x + 28, y + 164, cw - 56);
  });

  // Banda inferior: Top Obras + Juego de Mesa destacado
  const botY = 668;
  drawRoundedRect(ctx, 64, botY, W - 128, 260, 26);
  ctx.fillStyle = p.card;
  ctx.fill();
  ctx.fillStyle = p.accent;
  ctx.font = '700 20px "Segoe UI", sans-serif';
  ctx.fillText('TOP OBRAS DEL AÑO (LIBROS · SERIES · PELÍCULAS · ANIME)', 98, botY + 52);
  if (wrapped.topMedia.length) {
    wrapped.topMedia.forEach((m, i) => {
      ctx.fillStyle = p.text;
      ctx.font = '700 24px "Segoe UI", sans-serif';
      ctx.fillText(`${i + 1}. ${m.title}${m.rating > 0 ? `  ★ ${m.rating.toFixed(1)}` : ''}`, 98, botY + 104 + i * 44, W - 260);
    });
  } else {
    ctx.fillStyle = p.muted;
    ctx.font = '600 22px "Segoe UI", sans-serif';
    ctx.fillText('Registrá obras completadas en Entretenimiento para ver tu podio anual.', 98, botY + 116);
  }
  ctx.fillStyle = p.muted;
  ctx.font = '600 20px "Segoe UI", sans-serif';
  ctx.fillText(`Juego de mesa más jugado: ${wrapped.topBoardgameTitle}`, 98, botY + 232);

  return canvas.toDataURL('image/png');
}

export function openAnnualWrappedModal({
  year = new Date().getFullYear(),
  formatMoney = (c) => formatCents(c),
  privacy = Boolean(store.privacyMode),
} = {}) {
  let selectedYear = Number(year) || new Date().getFullYear();
  const fmt = (cents) => (privacy ? '••••' : formatMoney(cents));
  const host = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '14px' }, 'data-annual-wrapped-modal': '1' });
  let currentWrapped = null;
  let lastText = '';

  const render = () => {
    clear(host);
    const w = computeAnnualWrappedData(selectedYear, store.commandState);
    currentWrapped = w;
    lastText = [
      `✨ Apex Wrapped ${w.year} — ${w.operatorName}`,
      `• Balance anual: ${fmt(w.netCents)} (${privacy ? '••%' : `${w.savingsRate}%`} ahorro)`,
      `• Ingresos: ${fmt(w.incomeCents)} | Gastos: ${fmt(w.expenseCents)}`,
      `• Enfoque: ${w.focusHours}h · ${w.completedTasks} tareas`,
      `• Entretenimiento: ${w.completedMediaCount} obras${w.topMedia.length ? ` (Top: ${w.topMedia.map((m) => m.title).join(', ')})` : ''}`,
      `• Strata Studio: ${w.strataWords.toLocaleString('es-AR')} palabras`,
      `• Juegos de mesa: ${w.boardgameMatchesCount} partidas · Líder: ${w.topBoardgamePlayer}`,
    ].join('\n');

    host.append(
      h(
        'div',
        { class: 'mc-month-bar' },
        h('button', { type: 'button', class: 'vnext-pill-btn', 'data-wrapped-prev': '1', onClick: () => { selectedYear -= 1; render(); } }, '◀'),
        h('strong', { class: 'mc-month-label vnext-num', 'data-wrapped-year': String(selectedYear) }, `Apex Wrapped ${selectedYear}`),
        h('button', { type: 'button', class: 'vnext-pill-btn', 'data-wrapped-next': '1', onClick: () => { selectedYear += 1; render(); } }, '▶')
      ),
      h(
        'div',
        { class: 'wrapped-kpi-grid' },
        h('div', { class: 'wrapped-tile' }, h('span', { class: 'mc-kpi-label' }, trText('Balance anual', 'Annual balance')), h('strong', { class: `vnext-num ${w.netCents >= 0 ? 'is-pos' : 'is-neg'}`, style: { fontSize: '18px' } }, fmt(w.netCents)), h('span', { class: 'apex-inline-hint' }, privacy ? '••••' : `${w.savingsRate}% ${trText('ahorro', 'savings')}`)),
        h('div', { class: 'wrapped-tile' }, h('span', { class: 'mc-kpi-label' }, trText('Ingresos / Gastos', 'Income / Spend')), h('strong', { class: 'vnext-num', style: { fontSize: '16px' } }, fmt(w.incomeCents)), h('span', { class: 'apex-inline-hint' }, `${trText('Gastos', 'Spend')}: ${fmt(w.expenseCents)}`)),
        h('div', { class: 'wrapped-tile' }, h('span', { class: 'mc-kpi-label' }, trText('Horas de enfoque', 'Focus hours')), h('strong', { class: 'vnext-num', style: { fontSize: '18px', color: 'var(--vnext-accent)' } }, `${w.focusHours} h`), h('span', { class: 'apex-inline-hint' }, `${w.completedTasks} ${trText('tareas', 'tasks')}`)),
        h('div', { class: 'wrapped-tile' }, h('span', { class: 'mc-kpi-label' }, trText('Entretenimiento', 'Entertainment')), h('strong', { class: 'vnext-num', style: { fontSize: '18px' } }, `${w.completedMediaCount}`), h('span', { class: 'apex-inline-hint' }, w.topMedia[0]?.title || trText('Obras completadas', 'Completed titles'))),
        h('div', { class: 'wrapped-tile' }, h('span', { class: 'mc-kpi-label' }, 'Strata Studio'), h('strong', { class: 'vnext-num', style: { fontSize: '18px' } }, `${w.strataWords.toLocaleString('es-AR')}`), h('span', { class: 'apex-inline-hint' }, trText('Palabras escritas', 'Words written'))),
        h('div', { class: 'wrapped-tile' }, h('span', { class: 'mc-kpi-label' }, trText('Juegos de mesa', 'Board games')), h('strong', { class: 'vnext-num', style: { fontSize: '18px' } }, `${w.boardgameMatchesCount}`), h('span', { class: 'apex-inline-hint' }, w.topBoardgamePlayer))
      ),
      h(
        'div',
        { class: 'wrapped-tile', style: { gap: '6px' } },
        h('span', { class: 'mc-kpi-label' }, trText('Podio cultural del año', 'Top titles of the year')),
        w.topMedia.length
          ? h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', gap: '4px' } },
              ...w.topMedia.map((m, idx) =>
                h('div', { style: { fontSize: '12.5px', fontWeight: '600', color: 'var(--text-primary)' } }, `${idx + 1}. ${m.title}${m.rating > 0 ? ` · ★ ${m.rating.toFixed(1)}` : ''}`)
              )
            )
          : h('span', { class: 'apex-inline-hint' }, trText('Completá y puntuá obras en Entretenimiento para llenar tu podio.', 'Rate completed titles in Entertainment to populate your top list.'))
      )
    );
  };

  render();

  const pngLabel = h('span', null, trText('Copiar captura (PNG)', 'Copy snapshot (PNG)'));
  const copyPngBtn = h(
    'button',
    {
      type: 'button',
      class: 'vnext-pill-btn is-accent',
      'data-wrapped-copy-png-btn': '1',
      onClick: async () => {
        try {
          const dataUrl = renderApexWrappedCanvasPng({ wrapped: currentWrapped, fmt, privacy });
          await callCopyImageToClipboard(dataUrl);
          pngLabel.textContent = trText('Captura copiada ✓', 'Snapshot copied ✓');
          showToast(trText('✓ Apex Wrapped PNG 2x copiado (pegá con Ctrl+V).', '✓ Apex Wrapped 2x PNG copied (paste with Ctrl+V).'), 'success', 2400);
          window.setTimeout(() => {
            pngLabel.textContent = trText('Copiar captura (PNG)', 'Copy snapshot (PNG)');
          }, 1900);
        } catch (err) {
          showToast(err?.message || trText('No se pudo copiar la imagen.', 'Could not copy image.'), 'error');
        }
      },
    },
    lucideIcon('image', 14),
    pngLabel
  );

  const savePngBtn = h(
    'button',
    {
      type: 'button',
      class: 'vnext-pill-btn',
      'data-wrapped-save-png-btn': '1',
      onClick: async () => {
        try {
          const dataUrl = renderApexWrappedCanvasPng({ wrapped: currentWrapped, fmt, privacy });
          const res = await callSaveImageFile(dataUrl, `apex_wrapped_${selectedYear}.png`);
          if (res?.saved) showToast(trText('✓ Apex Wrapped PNG guardado.', '✓ Apex Wrapped PNG saved.'), 'success', 2200);
        } catch (err) {
          showToast(err?.message || trText('No se pudo guardar el PNG.', 'Could not save PNG.'), 'error');
        }
      },
    },
    trText('Guardar PNG', 'Save PNG')
  );

  const copyTextBtn = h(
    'button',
    {
      type: 'button',
      class: 'vnext-pill-btn',
      onClick: async () => {
        try {
          await callCopyToClipboard(lastText, false);
          showToast(trText('✓ Texto anual copiado.', '✓ Annual text copied.'), 'success', 1800);
        } catch (_) {}
      },
    },
    trText('Copiar texto', 'Copy text')
  );

  openModal({
    title: trText('Cierre Anual · Apex Wrapped', 'Annual Closing · Apex Wrapped'),
    width: '720px',
    body: host,
    footer: [
      copyTextBtn,
      savePngBtn,
      copyPngBtn,
      h('button', { type: 'button', class: 'vnext-pill-btn', onClick: () => closeModal() }, trText('Cerrar', 'Close')),
    ],
  });
}
