/**
 * APEX vNext — Hub Central Unificado (estilo Dashboard Carbon, 0% WebGL / 0% Three.js)
 * - Única estructura de inicio con rail lateral compacto a la izquierda y grilla Bento asimétrica
 *   (Bento Superior vs. Sidebar Clásica quedan reservados exclusivamente dentro de cada módulo).
 * - Bloques:
 *   1. Columna Izquierda:
 *      - "Mi Actividad" (Overview + Gráfico SVG de área/curva en vivo + selector Día/Semana/Mes/Año
 *        + desglose desplegable por módulo).
 *      - "Mis Módulos" (tarjetas destacadas con Saldo neto actual en Finanzas + navegación rápida).
 *   2. Zona Derecha Superior:
 *      - "Saldo Total" (monto protagonista + delta mensual + Tarjeta Bancaria interactiva reutilizada).
 *      - "Meta Protagonista" (anillo circular animado + conmutador Ahorro/Objetivo + CTA).
 *   3. Zona Derecha Inferior:
 *      - Tabla unificada "Agenda & Pulso" con conmutador limpio Agenda (Calendario Unificado) |
 *        En curso (Pulso de Entretenimiento con carátulas, barra y botón +1).
 */

import { clear, h, iconSvg, sanitizeUrl, svg, withPreservedScroll } from '../dom.js';
import {
  formatCents,
  getAppLanguage,
  isModuleEnabled,
  store,
} from '../state.js';
import { lucideIcon } from '../components/capsule-list.js';
import { buildHeroBalanceCard, computeBalanceCardSlides } from '../components/balance-card.js';
import { openContactsDrawer } from '../components/contacts-drawer.js';
import { showToast } from '../components/toast.js';
import { loadMediaTrackerItems, resolveMediaPosterSrc, saveMediaTrackerItems } from './atlas.js';
import { recordMediaConsumption } from './finances/platform-bridge.js';
import {
  collectUnifiedCalendarEvents,
  getPersistedCalendarLayers,
  openUnifiedCalendarModal,
} from './unified-calendar.js';
import {
  formatDurationHuman,
  getUsageSummary,
} from '../core/usage-tracker.js';

const trText = (es, en) => (getAppLanguage() === 'en' ? en : es);

const USAGE_BREAKDOWN_KEY = 'apex_hub_usage_open_v1';
const TABLE_OPEN_KEY = 'apex_hub_agenda_open_v1';

let _agendaScope = 'week'; // 'day' | 'week' | 'month'
let _usageScope = 'week'; // 'day' | 'week' | 'month' | 'year'
let _goalMode = 'auto'; // 'auto' | 'savings' | 'growth'
let _tableTab = 'agenda'; // 'agenda' | 'media'
let _modulePage = 0; // carrusel de 2 tarjetas destacadas en Mis Módulos

function readOpenPref(key, fallback = true) {
  try {
    const raw = window.localStorage?.getItem(key);
    if (raw === '0' || raw === 'false') return false;
    if (raw === '1' || raw === 'true') return true;
  } catch {
    // ignore
  }
  return fallback;
}

function writeOpenPref(key, isOpen) {
  try {
    window.localStorage?.setItem(key, isOpen ? '1' : '0');
  } catch {
    // ignore
  }
}

let _usageBreakdownOpen = readOpenPref(USAGE_BREAKDOWN_KEY, false);
let _tableExpanded = readOpenPref(TABLE_OPEN_KEY, true);

function safeInt(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : fallback;
}

function getMotionLevel() {
  const anim = String(store.animations || store.config?.animations || 'full').toLowerCase();
  const attr = String(document.documentElement?.getAttribute('data-motion') || '').toLowerCase();
  if (anim === 'off' || anim === 'reduced' || attr === 'off' || document.body?.classList?.contains('anim-reduced')) {
    return 'off';
  }
  if (anim === 'subtle' || attr === 'subtle' || document.body?.classList?.contains('anim-subtle')) {
    return 'subtle';
  }
  return 'full';
}

function formatNowClock() {
  try {
    const lang = getAppLanguage() === 'en' ? 'en-US' : 'es-AR';
    return new Intl.DateTimeFormat(lang, { hour: '2-digit', minute: '2-digit' }).format(new Date());
  } catch {
    return '';
  }
}

function resolveMediaKindMeta(kind) {
  const k = String(kind || '').toLowerCase();
  if (k.includes('anime')) return { icon: 'sparkles', tone: 'is-anime', unit: 'E' };
  if (k.includes('book') || k.includes('libro') || k.includes('manga')) return { icon: 'book-open', tone: 'is-book', unit: 'Cap ' };
  if (k.includes('game') || k.includes('juego')) return { icon: 'layers', tone: 'is-game', unit: 'h ' };
  if (k.includes('movie') || k.includes('pel')) return { icon: 'film', tone: 'is-movie', unit: '' };
  return { icon: 'film', tone: 'is-series', unit: 'E' };
}

function computeHubCurrentBalanceMeta(tr = {}, currentNetBalanceCents = 0) {
  const now = new Date();
  const ymCur = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const remainingDays = Math.max(1, daysInMonth - now.getDate() + 1);
  const subAccounts = (Array.isArray(tr.sub_accounts) ? tr.sub_accounts : []).filter((a) => a && !a.deleted_at);
  const activeLiquidAccounts = subAccounts.filter((a) => !a.is_credit_card).length || 1;

  // Obligaciones pendientes del mes actual (para mostrar disponible real vs compromisos)
  const obligations = Array.isArray(tr.obligations) ? tr.obligations : [];
  let pendingObligationsCents = 0;
  let pendingObligationsCount = 0;
  for (const ob of obligations) {
    if (!ob || ob.deleted_at) continue;
    const isPaid = ob.status === 'paid' && (!ob.paid_ym || ob.paid_ym === ymCur);
    if (!isPaid) {
      pendingObligationsCents += Math.abs(safeInt(ob.amount_cents, 0));
      pendingObligationsCount += 1;
    }
  }
  const safeDailyCents = Math.max(0, Math.floor((currentNetBalanceCents - pendingObligationsCents) / remainingDays));
  return {
    activeLiquidAccounts,
    pendingObligationsCents,
    pendingObligationsCount,
    safeDailyCents,
    remainingDays,
  };
}

function resolveGoalSnapshot() {
  const cs = store.commandState || {};
  const tr = cs.treasury || {};
  const rawGoals = (
    Array.isArray(tr.savings_goals) && tr.savings_goals.length > 0
      ? tr.savings_goals
      : Array.isArray(tr.goals)
        ? tr.goals
        : []
  ).filter((g) => g && !g.deleted_at);

  let savingsGoal = null;
  if (rawGoals.length > 0) {
    const activeGoals = rawGoals.filter((g) => {
      const target = Math.max(1, safeInt(g.target_cents, 0));
      const cur = Math.max(0, safeInt(g.current_cents ?? g.saved_cents, 0));
      return cur < target;
    });
    const pick = activeGoals[0] || rawGoals[0];
    const targetCents = Math.max(1, safeInt(pick.target_cents, 100));
    const currentCents = Math.max(0, safeInt(pick.current_cents ?? pick.saved_cents, 0));
    const pct = Math.max(0, Math.min(100, Math.round((currentCents / targetCents) * 100)));
    savingsGoal = {
      kind: 'savings',
      kicker: trText('META DE AHORRO', 'SAVINGS GOAL'),
      title: String(pick.name || pick.title || trText('Meta principal', 'Primary goal')),
      pct,
      currentCents,
      targetCents,
      hasData: true,
    };
  }

  const rawCampaigns = Array.isArray(cs.campaigns)
    ? cs.campaigns
    : Array.isArray(cs.campaigns?.items)
      ? cs.campaigns.items
      : [];
  const campaigns = rawCampaigns.filter((c) => c && !c.deleted_at);
  const missions = Array.isArray(cs.missions) ? cs.missions.filter((m) => m && !m.deleted_at) : [];
  let growthGoal = null;

  if (campaigns.length > 0) {
    const preferredId = cs.campaigns?.active_campaign_id;
    const activeCamp =
      (preferredId ? campaigns.find((c) => c.id === preferredId) : null) ||
      campaigns.find((c) => c.status !== 'completed') ||
      campaigns[0];
    const campNodes = Array.isArray(activeCamp.nodes)
      ? activeCamp.nodes.filter((n) => n && !n.deleted_at)
      : missions.filter((m) => m.campaign_id === activeCamp.id);
    const doneCount = campNodes.filter((m) => m.status === 'completed' || m.completed || Boolean(m.completed_at)).length;
    const pct = campNodes.length > 0
      ? Math.round((doneCount / campNodes.length) * 100)
      : Math.max(0, Math.min(100, safeInt(activeCamp.progress_pct, 0)));
    growthGoal = {
      kind: 'growth',
      kicker: trText('OBJETIVO ACTIVO', 'ACTIVE OBJECTIVE'),
      title: String(activeCamp.title || activeCamp.name || trText('Objetivo personal', 'Personal objective')),
      pct,
      subLabel:
        campNodes.length > 0
          ? `${doneCount}/${campNodes.length} ${trText('hitos completados', 'milestones done')}`
          : trText('En progreso', 'In progress'),
      hasData: true,
    };
  } else {
    const tasks = (Array.isArray(cs.tasks) ? cs.tasks : []).filter(
      (tk) => tk && !tk.deleted_at && tk.category === 'daily'
    );
    const done = tasks.filter((tk) => Boolean(tk.completed_cycle || tk.completed)).length;
    const pct = tasks.length > 0 ? Math.round((done / tasks.length) * 100) : 0;
    growthGoal = {
      kind: 'growth',
      kicker: trText('ENFOQUE DEL DÍA', 'DAILY FOCUS'),
      title:
        tasks.length > 0
          ? trText('Tareas completadas hoy', 'Tasks completed today')
          : trText('Sin tareas activas hoy', 'No active tasks today'),
      pct,
      subLabel:
        tasks.length > 0
          ? `${done}/${tasks.length} ${trText('completadas', 'completed')}`
          : trText('Creá tu primera meta diaria', 'Create your first daily goal'),
      hasData: tasks.length > 0,
    };
  }

  let selected = savingsGoal || growthGoal;
  if (_goalMode === 'savings' && savingsGoal) selected = savingsGoal;
  else if (_goalMode === 'growth' && growthGoal) selected = growthGoal;

  return {
    selected,
    hasBoth: Boolean(savingsGoal && growthGoal),
    savingsGoal,
    growthGoal,
  };
}

function buildAgendaItems(scope = 'week') {
  const cs = store.commandState || {};
  const maxDays = scope === 'day' ? 1 : scope === 'week' ? 7 : 31;
  const now = new Date();
  const startDt = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const endDt = new Date(now.getFullYear(), now.getMonth(), now.getDate() + maxDays);
  const toIso = (d) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  const unified = collectUnifiedCalendarEvents(cs, {
    startIso: toIso(startDt),
    endIso: toIso(endDt),
    activeLayers: getPersistedCalendarLayers(),
  });

  return unified.slice(0, 6).map((ev) => ({
    id: ev.id,
    title: ev.title,
    category: ev.layerLabel,
    daysLeft: ev.daysLeft,
    dateIso: ev.dateIso,
    amountCents: safeInt(ev.amountCents, 0),
    color: ev.color,
    inGrace: Boolean(ev.inGrace),
    tone: ev.inGrace
      ? 'is-today'
      : ev.daysLeft < 0
        ? 'is-urgent'
        : ev.daysLeft === 0
          ? 'is-today'
          : ev.layer === 'finance'
            ? 'is-finance'
            : 'is-growth',
    contactId: ev.contactId || null,
    targetApp: ev.targetApp,
    targetView: ev.targetView || null,
  }));
}

function formatRelativeDay(daysLeft) {
  if (daysLeft < -1) return trText(`Hace ${Math.abs(daysLeft)}d`, `${Math.abs(daysLeft)}d ago`);
  if (daysLeft === -1) return trText('Ayer', 'Yesterday');
  if (daysLeft === 0) return trText('Hoy', 'Today');
  if (daysLeft === 1) return trText('Mañana', 'Tomorrow');
  return trText(`En ${daysLeft}d`, `In ${daysLeft}d`);
}

function buildGoalDonutSvg(pct, motionLevel) {
  const size = 96;
  const r = 38;
  const circ = 2 * Math.PI * r;
  const targetOffset = circ * (1 - Math.max(0, Math.min(100, pct)) / 100);
  const startOffset = motionLevel === 'off' ? targetOffset : circ;

  const progressCircle = svg('circle', {
    cx: String(size / 2),
    cy: String(size / 2),
    r: String(r),
    fill: 'none',
    stroke: 'var(--hub-goal-ring-stroke, var(--vnext-accent))',
    'stroke-width': '8.5',
    'stroke-linecap': 'round',
    'stroke-dasharray': circ.toFixed(2),
    'stroke-dashoffset': startOffset.toFixed(2),
    transform: `rotate(-90 ${size / 2} ${size / 2})`,
    class: 'hub-goal-ring-progress',
    'data-ring-target-offset': targetOffset.toFixed(2),
  });

  const ringEl = svg(
    'svg',
    {
      width: String(size),
      height: String(size),
      viewBox: `0 0 ${size} ${size}`,
      class: 'hub-goal-ring-svg',
      'aria-hidden': 'true',
    },
    svg('circle', {
      cx: String(size / 2),
      cy: String(size / 2),
      r: String(r),
      fill: 'none',
      stroke: 'var(--hub-goal-ring-track, rgba(148,163,184,0.18))',
      'stroke-width': '8.5',
    }),
    progressCircle
  );

  return { ringEl, progressCircle, targetOffset };
}

/**
 * Construye el gráfico SVG suave de área + línea con tooltip en el punto pico/seleccionado
 * al estilo de la tarjeta izquierda "Overview" del Dashboard Carbon.
 */
function buildUsageAreaChart(series = [], motionLevel = 'full') {
  const pts = Array.isArray(series) && series.length >= 2
    ? series
    : [
        { label: trText('Lun', 'Mon'), seconds: 0 },
        { label: trText('Mar', 'Tue'), seconds: 0 },
        { label: trText('Mié', 'Wed'), seconds: 0 },
        { label: trText('Jue', 'Thu'), seconds: 0 },
        { label: trText('Hoy', 'Today'), seconds: 0 },
      ];

  const W = 380;
  const H = 148;
  const padL = 12;
  const padR = 12;
  const padT = 36;
  const padB = 12;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const maxSec = Math.max(60, ...pts.map((p) => Number(p.seconds) || 0));
  const coords = pts.map((p, i) => {
    const x = padL + (i / Math.max(1, pts.length - 1)) * plotW;
    const ratio = (Number(p.seconds) || 0) / maxSec;
    const y = padT + plotH - Math.max(0.04, ratio) * plotH;
    return { x, y, ...p };
  });

  // Curva Catmull-Rom / cubic Bezier suave
  let linePath = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  for (let i = 0; i < coords.length - 1; i += 1) {
    const p0 = coords[i];
    const p1 = coords[i + 1];
    const cx = ((p0.x + p1.x) / 2).toFixed(1);
    linePath += ` C ${cx} ${p0.y.toFixed(1)}, ${cx} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }

  const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(H - padB).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(H - padB).toFixed(1)} Z`;

  // Punto destacado: el pico de mayor actividad (o el último punto si todos son 0)
  let peakIdx = coords.length - 1;
  let peakVal = -1;
  coords.forEach((c, idx) => {
    if ((Number(c.seconds) || 0) >= peakVal) {
      peakVal = Number(c.seconds) || 0;
      peakIdx = idx;
    }
  });
  const peak = coords[peakIdx];
  const gradId = `hub-carbon-area-grad-${Math.random().toString(36).slice(2, 7)}`;

  const strokeLine = svg('path', {
    d: linePath,
    fill: 'none',
    stroke: 'var(--vnext-accent, #3B82F6)',
    'stroke-width': '2.4',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    class: 'hub-carbon-chart-line',
    'data-hub-line-draw': '1',
  });

  const guideLine = svg('line', {
    x1: peak.x.toFixed(1),
    y1: peak.y.toFixed(1),
    x2: peak.x.toFixed(1),
    y2: String(H - padB),
    stroke: 'var(--vnext-accent, #3B82F6)',
    'stroke-opacity': '0.35',
    'stroke-width': '1.2',
    'stroke-dasharray': '3 3',
  });

  const chartSvg = svg(
    'svg',
    {
      viewBox: `0 0 ${W} ${H}`,
      class: 'hub-carbon-chart-svg',
      preserveAspectRatio: 'none',
      role: 'img',
      'aria-label': trText('Curva de tiempo de uso en Apex', 'Apex usage trend chart'),
    },
    svg(
      'defs',
      null,
      svg(
        'linearGradient',
        { id: gradId, x1: '0', y1: '0', x2: '0', y2: '1' },
        svg('stop', { offset: '0%', 'stop-color': 'var(--vnext-accent, #3B82F6)', 'stop-opacity': '0.28' }),
        svg('stop', { offset: '100%', 'stop-color': 'var(--vnext-accent, #3B82F6)', 'stop-opacity': '0.0' })
      )
    ),
    svg('path', { d: areaPath, fill: `url(#${gradId})`, class: 'hub-carbon-chart-area' }),
    guideLine,
    strokeLine,
    svg('circle', {
      cx: peak.x.toFixed(1),
      cy: peak.y.toFixed(1),
      r: '6.5',
      fill: 'var(--vnext-accent, #3B82F6)',
      'fill-opacity': '0.24',
    }),
    svg('circle', {
      cx: peak.x.toFixed(1),
      cy: peak.y.toFixed(1),
      r: '3.6',
      fill: '#FFFFFF',
      stroke: 'var(--vnext-accent, #3B82F6)',
      'stroke-width': '2',
    })
  );

  const tooltipLeftPct = Math.max(14, Math.min(82, Math.round((peak.x / W) * 100)));
  const tooltipEl = h(
    'div',
    {
      class: 'hub-carbon-chart-tip',
      style: { left: `${tooltipLeftPct}%` },
    },
    h('span', { class: 'hub-carbon-tip-date' }, peak.label),
    h('strong', { class: 'hub-carbon-tip-val vnext-num' }, formatDurationHuman(peak.seconds))
  );

  // Etiquetas de eje X (máximo 4 espaciadas uniformemente)
  const labelIndices = pts.length <= 4
    ? pts.map((_, i) => i)
    : [0, Math.floor((pts.length - 1) / 3), Math.floor(((pts.length - 1) * 2) / 3), pts.length - 1];
  const uniqueIdx = Array.from(new Set(labelIndices));
  const xAxisEl = h(
    'div',
    { class: 'hub-carbon-chart-axis vnext-num', 'aria-hidden': 'true' },
    ...uniqueIdx.map((i) => h('span', null, pts[i]?.label || ''))
  );

  if (motionLevel !== 'off') {
    window.requestAnimationFrame(() => {
      try {
        const len = strokeLine.getTotalLength();
        if (len > 0) {
          strokeLine.style.strokeDasharray = `${len.toFixed(1)}`;
          strokeLine.style.strokeDashoffset = `${len.toFixed(1)}`;
          strokeLine.animate(
            [{ strokeDashoffset: len }, { strokeDashoffset: 0 }],
            { duration: motionLevel === 'subtle' ? 320 : 620, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' }
          );
        }
      } catch {
        // ignore
      }
    });
  }

  return h('div', { class: 'hub-carbon-chart-box' }, tooltipEl, chartSvg, xAxisEl);
}

function animateHubVisuals(rootEl) {
  if (!rootEl) return;
  const level = getMotionLevel();
  const cards = Array.from(rootEl.querySelectorAll('[data-hub-stagger]'));
  const rings = Array.from(rootEl.querySelectorAll('.hub-goal-ring-progress[data-ring-target-offset]'));
  const bars = Array.from(rootEl.querySelectorAll('[data-hub-bar-scale]'));

  if (level === 'off') {
    cards.forEach((c) => {
      c.style.opacity = '';
      c.style.transform = '';
    });
    rings.forEach((rc) => {
      rc.style.transition = 'none';
      rc.setAttribute('stroke-dashoffset', rc.getAttribute('data-ring-target-offset') || '0');
    });
    bars.forEach((b) => {
      b.style.transition = 'none';
      b.style.transform = `scaleX(${b.getAttribute('data-hub-bar-scale') || '1'})`;
    });
    return;
  }

  const staggerMs = level === 'subtle' ? 28 : 48;
  const durationMs = level === 'subtle' ? 280 : 480;

  // Entrada 3D con inclinación sutil inspirada en el video Concured
  cards.forEach((card, idx) => {
    if (typeof card.animate === 'function') {
      try {
        card.animate(
          [
            {
              opacity: 0,
              transform: level === 'subtle'
                ? 'translate3d(0, 8px, 0) scale(0.988)'
                : 'perspective(960px) translate3d(0, 18px, 0) rotateX(9deg) scale(0.972)',
            },
            {
              opacity: 1,
              transform: 'perspective(960px) translate3d(0, 0, 0) rotateX(0deg) scale(1)',
            },
          ],
          {
            duration: durationMs,
            delay: idx * staggerMs,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            fill: 'backwards',
          }
        );
      } catch {
        // Fallback silencioso
      }
    }
  });

  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(() => {
      rings.forEach((rc) => {
        const target = rc.getAttribute('data-ring-target-offset');
        if (target !== null) {
          rc.setAttribute('stroke-dashoffset', target);
        }
      });
      bars.forEach((b) => {
        const targetScale = b.getAttribute('data-hub-bar-scale') || '1';
        b.style.transform = `scaleX(${targetScale})`;
      });
    });
  });
}

function hydrateBarsImmediate(rootEl) {
  if (!rootEl) return;
  rootEl.querySelectorAll('[data-hub-bar-scale]').forEach((b) => {
    b.style.transform = `scaleX(${b.getAttribute('data-hub-bar-scale') || '1'})`;
  });
}

/**
 * Render principal del Hub Central Unificado de Apex (estilo Dashboard Carbon).
 */
export function renderBentoHub(container, opts = {}) {
  if (!container) return;
  if (typeof container._directorCleanup === 'function') {
    try {
      container._directorCleanup();
    } catch {
      // ignore
    }
    container._directorCleanup = null;
  }

  const {
    onLaunchModule = () => {},
    onActivateModule = () => {},
  } = opts;

  const rebuild = ({ animate = true } = {}) => withPreservedScroll(container, () => {
    clear(container);
    const motionLevel = getMotionLevel();
    const cs = store.commandState || {};
    const op = cs.operator || {};
    const tr = cs.treasury || {};
    const privacy = Boolean(store.privacyMode);
    const fmt = (cents) => (privacy ? '••••' : formatCents(cents));

    const activeTasks = (Array.isArray(cs.tasks) ? cs.tasks : []).filter((tk) => tk && !tk.deleted_at);
    const dailyTasks = activeTasks.filter((tk) => tk.category === 'daily');
    const doneToday = dailyTasks.filter((tk) => Boolean(tk.completed_cycle || tk.completed)).length;
    const pendingToday = Math.max(0, dailyTasks.length - doneToday);

    const mediaItems = loadMediaTrackerItems();
    const watchingMedia = mediaItems.filter((m) => m.status === 'watching');
    const entitiesCount = Array.isArray(store.activeCodex?.entities) ? store.activeCodex.entities.length : 0;
    const strataSession = store.subAppSessions?.strata;

    const balanceSnap = computeBalanceCardSlides({ tr });
    const currentNetBalanceCents = balanceSnap.liquidityCents;
    const balMeta = computeHubCurrentBalanceMeta(tr, currentNetBalanceCents);
    const currencyCode = String(store.config?.regional?.currency || 'ARS').toUpperCase();

    // ========================================================================
    // COLUMNA IZQUIERDA (1): Mi Actividad + Gráfico Overview + Desglose de uso
    // ========================================================================
    const usageOverviewBody = h('div', { class: 'hub-carbon-overview-body' });

    const renderUsageOverview = () => {
      clear(usageOverviewBody);
      const snap = getUsageSummary(_usageScope);
      const totalLabel = formatDurationHuman(snap.totalSeconds);
      const avgLabel = formatDurationHuman(snap.avgDailySeconds);
      const topMod = snap.byModule[0];

      const breakdownBody = h(
        'div',
        { class: `hub-collapsible-body${_usageBreakdownOpen ? ' is-open' : ''}` },
        h(
          'div',
          { class: 'hub-collapsible-inner hub-carbon-breakdown-inner' },
          snap.byModule.length > 0
            ? h(
                'div',
                { class: 'hub-usage-bars' },
                ...snap.byModule.slice(0, 5).map((item) => {
                  const maxSec = Math.max(1, snap.byModule[0].seconds);
                  const barRatio = Math.max(0.06, Math.min(1, item.seconds / maxSec));
                  return h(
                    'div',
                    { class: 'hub-usage-bar-row' },
                    h(
                      'div',
                      { class: 'hub-usage-bar-meta' },
                      h(
                        'span',
                        { class: 'hub-usage-mod-label' },
                        h('span', { class: 'hub-usage-mod-dot', style: { background: item.color } }),
                        item.label
                      ),
                      h('span', { class: 'hub-usage-mod-val vnext-num' }, `${formatDurationHuman(item.seconds)} · ${item.pct}%`)
                    ),
                    h(
                      'div',
                      { class: 'hub-progress-track hub-usage-track', 'aria-hidden': 'true' },
                      h('span', {
                        class: 'hub-progress-fill',
                        'data-hub-bar-scale': barRatio.toFixed(3),
                        style: {
                          background: item.color,
                          transform: `scaleX(${barRatio.toFixed(3)})`,
                        },
                      })
                    )
                  );
                })
              )
            : h(
                'p',
                { class: 'hub-carbon-muted-note' },
                trText('El seguimiento de uso corre en tiempo real mientras usás cada módulo.', 'Usage tracking runs live as you navigate across modules.')
              )
        )
      );

      const breakdownBtn = h(
        'button',
        {
          type: 'button',
          class: `hub-carbon-ghost-pill${_usageBreakdownOpen ? ' is-open' : ''}`,
          'data-hub-usage-toggle': '1',
          'aria-expanded': _usageBreakdownOpen ? 'true' : 'false',
          onClick: () => {
            _usageBreakdownOpen = !_usageBreakdownOpen;
            writeOpenPref(USAGE_BREAKDOWN_KEY, _usageBreakdownOpen);
            breakdownBody.classList.toggle('is-open', _usageBreakdownOpen);
            breakdownBtn.classList.toggle('is-open', _usageBreakdownOpen);
            breakdownBtn.setAttribute('aria-expanded', _usageBreakdownOpen ? 'true' : 'false');
          },
        },
        h('span', null, trText('Por módulo', 'By module')),
        lucideIcon('chevron-down', 13)
      );

      const usageScopes = [
        { id: 'day', label: trText('Día', '24h') },
        { id: 'week', label: trText('Semana', 'Week') },
        { id: 'month', label: trText('Mes', 'Month') },
        { id: 'year', label: trText('Año', 'Year') },
      ];

      usageOverviewBody.append(
        h(
          'div',
          { class: 'hub-carbon-card-head' },
          h('strong', { class: 'hub-carbon-card-label' }, trText('Tiempo de uso', 'App usage')),
          breakdownBtn
        ),
        h(
          'div',
          { class: 'hub-carbon-meta-rows' },
          h(
            'div',
            { class: 'hub-carbon-meta-row' },
            h('span', { class: 'hub-carbon-meta-k' }, trText('Días activos', 'Active days')),
            h('strong', { class: 'hub-carbon-meta-v vnext-num' }, `${snap.activeDays} ${snap.activeDays === 1 ? trText('día', 'day') : trText('días', 'days')}`)
          ),
          h(
            'div',
            { class: 'hub-carbon-meta-row' },
            h('span', { class: 'hub-carbon-meta-k' }, trText('Promedio diario', 'Daily average')),
            h(
              'strong',
              { class: 'hub-carbon-meta-v is-accent vnext-num' },
              topMod ? `${avgLabel} · ${topMod.label}` : avgLabel
            )
          )
        ),
        h(
          'div',
          { class: 'hub-carbon-seg-track', role: 'tablist', 'aria-label': trText('Rango de tiempo de uso', 'App usage range') },
          ...usageScopes.map((us) =>
            h(
              'button',
              {
                type: 'button',
                role: 'tab',
                class: `hub-carbon-seg-btn${_usageScope === us.id ? ' is-active' : ''}`,
                'aria-selected': _usageScope === us.id ? 'true' : 'false',
                'data-hub-usage-scope': us.id,
                onClick: () => {
                  _usageScope = us.id;
                  renderUsageOverview();
                },
              },
              us.label
            )
          )
        ),
        buildUsageAreaChart(snap.series, motionLevel),
        h(
          'div',
          { class: 'hub-carbon-overview-foot' },
          h('strong', { class: 'hub-carbon-big-metric vnext-num', 'data-hub-usage-total': '1' }, totalLabel),
          h(
            'div',
            { class: 'hub-carbon-foot-right' },
            h('span', { class: 'hub-carbon-foot-k' }, trText('Actualizado', 'Last updated')),
            h('span', { class: 'hub-carbon-foot-v vnext-num' }, `${trText('Hoy', 'Today')}, ${formatNowClock()}`)
          )
        ),
        breakdownBody
      );
    };

    renderUsageOverview();

    const leftOverviewSection = h(
      'div',
      { class: 'hub-carbon-block' },
      h(
        'div',
        { class: 'hub-carbon-sec-head' },
        h(
          'div',
          { class: 'hub-carbon-sec-titles' },
          h('h2', { class: 'hub-carbon-sec-title' }, trText('Mi Actividad', 'My Activity')),
          h(
            'p',
            { class: 'hub-carbon-sec-sub' },
            pendingToday === 0
              ? trText('Hoy estás al día en tus tareas.', 'All daily tasks caught up today.')
              : pendingToday === 1
                ? trText('Tenés 1 tarea pendiente hoy.', 'You have 1 task left today.')
                : trText(`Tenés ${pendingToday} tareas pendientes hoy.`, `You have ${pendingToday} tasks left today.`)
          )
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'hub-carbon-select-pill',
            onClick: () => onLaunchModule('growth', 'command'),
          },
          h('span', null, trText('Desarrollo', 'Growth')),
          lucideIcon('chevron-right', 13)
        )
      ),
      h(
        'section',
        {
          class: 'hub-carbon-card hub-carbon-overview-card',
          'data-hub-stagger': '0',
          'data-hub-usage-card': '1',
        },
        usageOverviewBody
      )
    );

    // ========================================================================
    // COLUMNA IZQUIERDA (2): Mis Módulos (estilo "My Top Campaigns" 2 tarjetas + flechas)
    // ========================================================================
    const appTilesSpec = [
      {
        id: 'finance',
        name: trText('Finanzas', 'Finances'),
        icon: 'wallet',
        tone: 'is-finance',
        accent: '#10B981',
        metric: privacy ? '••••' : formatCents(currentNetBalanceCents),
        sub: trText('Saldo neto actual', 'Current net balance'),
        view: 'wallet',
      },
      {
        id: 'growth',
        name: trText('Desarrollo', 'Growth'),
        icon: 'target',
        tone: 'is-growth',
        accent: '#8B5CF6',
        metric: `${doneToday}/${dailyTasks.length || 0}`,
        sub: trText('Tareas hoy', 'Tasks today'),
        view: 'command',
      },
      {
        id: 'entertainment',
        name: trText('Entretenimiento', 'Entertainment'),
        icon: 'film',
        tone: 'is-entertainment',
        accent: '#F97316',
        metric: `${watchingMedia.length} ${trText('en curso', 'active')}`,
        sub: trText('Catálogo y juegos', 'Catalog & games'),
        view: 'entertainment-media',
      },
      {
        id: 'strata',
        name: 'Strata & Wiki',
        icon: 'layers',
        tone: 'is-strata',
        accent: '#F59E0B',
        metric: strataSession?.loaded
          ? trText('Abierto', 'Active')
          : `${entitiesCount} ${entitiesCount === 1 ? trText('ficha', 'entry') : trText('fichas', 'entries')}`,
        sub: strataSession?.doc_title ? String(strataSession.doc_title).slice(0, 18) : trText('Proyectos .strata', '.strata Projects'),
        view: 'strata-home',
      },
      {
        id: 'archive',
        name: trText('Archivero', 'Archive'),
        icon: 'folder',
        tone: 'is-archive',
        accent: '#06B6D4',
        metric: String(new Date().getFullYear()),
        sub: trText('Resúmenes año/mes', 'Year/month archive'),
        view: 'archive-years',
      },
    ];

    const modulesBodyHost = h('div', { class: 'hub-carbon-topmods-inner' });
    const totalModPages = Math.ceil(appTilesSpec.length / 2);

    const renderModulesPager = () => {
      clear(modulesBodyHost);
      const safePage = ((_modulePage % totalModPages) + totalModPages) % totalModPages;
      _modulePage = safePage;
      const start = safePage * 2;
      const slice = appTilesSpec.slice(start, start + 2);
      if (slice.length === 1 && appTilesSpec.length > 1) {
        slice.push(appTilesSpec[0]);
      }

      modulesBodyHost.append(
        h(
          'div',
          { class: 'hub-carbon-card-head' },
          h('strong', { class: 'hub-carbon-card-label' }, trText('Mis Módulos', 'My Modules')),
          h(
            'div',
            { class: 'hub-carbon-pager-ctrl' },
            h('span', { class: 'hub-carbon-pager-num vnext-num' }, `0${safePage + 1} / 0${totalModPages}`),
            h(
              'button',
              {
                type: 'button',
                class: 'hub-carbon-circle-nav',
                'aria-label': trText('Módulos anteriores', 'Previous modules'),
                onClick: () => {
                  _modulePage = (safePage - 1 + totalModPages) % totalModPages;
                  renderModulesPager();
                },
              },
              lucideIcon('chevron-left', 13)
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'hub-carbon-circle-nav is-solid',
                'aria-label': trText('Siguientes módulos', 'Next modules'),
                onClick: () => {
                  _modulePage = (safePage + 1) % totalModPages;
                  renderModulesPager();
                },
              },
              lucideIcon('chevron-right', 13)
            )
          )
        ),
        h(
          'div',
          { class: 'hub-carbon-mini-grid', 'data-hub-apps-strip': '1' },
          ...slice.map((app) => {
            const enabled = isModuleEnabled(app.id);
            return h(
              'button',
              {
                type: 'button',
                class: `hub-carbon-mini-card ${app.tone}${enabled ? '' : ' is-disabled'}`,
                'data-hub-app-tile': app.id,
                onClick: () => {
                  if (!enabled) {
                    onActivateModule(app.id, () => rebuild({ animate: false }), true);
                    return;
                  }
                  onLaunchModule(app.id, app.view);
                },
              },
              h(
                'div',
                { class: 'hub-carbon-mini-top' },
                h(
                  'span',
                  { class: 'hub-carbon-mini-name' },
                  h('span', { class: 'hub-carbon-mini-dot', style: { background: app.accent } }),
                  app.name
                ),
                h('span', { class: 'hub-carbon-mini-ico' }, lucideIcon(app.icon, 14))
              ),
              h('strong', { class: 'hub-carbon-mini-metric vnext-num' }, enabled ? app.metric : trText('Inactivo', 'Off')),
              h(
                'div',
                { class: 'hub-carbon-mini-foot' },
                h('span', { class: 'hub-carbon-mini-sub' }, enabled ? app.sub : trText('Clic para activar', 'Click to enable')),
                h('span', { class: 'hub-carbon-mini-go', 'aria-hidden': 'true' }, lucideIcon('arrow-right', 12))
              )
            );
          })
        )
      );
    };

    renderModulesPager();

    const leftModulesCard = h(
      'section',
      {
        class: 'hub-carbon-card hub-carbon-topmods-card',
        'data-hub-stagger': '1',
      },
      modulesBodyHost
    );

    // ========================================================================
    // ZONA DERECHA SUPERIOR (1): Saldo Total + Tarjeta Bancaria Protagonista
    // ========================================================================
    const balanceCardEl = buildHeroBalanceCard({
      tr,
      operatorName: op.name,
      formatMoney: formatCents,
      privacy,
      variant: 'hub',
      onPrimaryClick: () => onLaunchModule('finance', 'wallet'),
      datasetAttrs: { 'data-hub-balance-card': '1' },
    });

    const rightBalanceSection = h(
      'div',
      { class: 'hub-carbon-block hub-carbon-balance-block', 'data-hub-stagger': '2' },
      h(
        'div',
        { class: 'hub-carbon-sec-head' },
        h(
          'div',
          { class: 'hub-carbon-sec-titles' },
          h('h2', { class: 'hub-carbon-sec-title' }, trText('Saldo Total Actual', 'Current Total Balance')),
          h('p', { class: 'hub-carbon-sec-sub' }, trText('Liquidez real acumulada en tus cuentas activas', 'Real cumulative balance across active accounts'))
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'hub-carbon-select-pill',
            onClick: () => onLaunchModule('finance', 'wallet'),
          },
          h('span', { class: 'vnext-num' }, currencyCode),
          lucideIcon('chevron-right', 13)
        )
      ),
      h(
        'section',
        { class: 'hub-carbon-card hub-carbon-balance-card' },
        h(
          'div',
          { class: 'hub-carbon-bal-summary' },
          h(
            'div',
            { class: 'hub-carbon-bal-left' },
            h(
              'strong',
              { class: 'hub-carbon-bal-amount vnext-num', 'data-hub-net-balance': '1' },
              privacy ? '••••' : formatCents(currentNetBalanceCents)
            ),
            h(
              'span',
              { class: 'hub-carbon-bal-avg vnext-num' },
              `${balMeta.activeLiquidAccounts} ${balMeta.activeLiquidAccounts === 1 ? trText('cuenta activa', 'active account') : trText('cuentas activas', 'active accounts')} · ${trText('Cupo hoy', 'Safe daily')}: ${fmt(balMeta.safeDailyCents)}`
            )
          ),
          h(
            'div',
            { class: 'hub-carbon-bal-right' },
            h('span', { class: 'hub-carbon-bal-delta-k' }, trText('Compromisos pendientes', 'Pending bills')),
            h(
              'strong',
              { class: `hub-carbon-bal-delta-v vnext-num ${balMeta.pendingObligationsCents > 0 ? '' : 'is-pos'}` },
              balMeta.pendingObligationsCents > 0
                ? fmt(balMeta.pendingObligationsCents)
                : trText('Todo al día', 'All clear')
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'hub-carbon-inline-link',
                onClick: () => onLaunchModule('finance', 'movements'),
              },
              trText('Ver movimientos →', 'View ledger →')
            )
          )
        ),
        h('div', { class: 'hub-carbon-embedded-bank-card' }, balanceCardEl)
      )
    );

    // ========================================================================
    // ZONA DERECHA SUPERIOR (2): Meta Protagonista (estilo tarjeta derecha destacada)
    // ========================================================================
    const goalSnap = resolveGoalSnapshot();
    const g = goalSnap.selected;
    const { ringEl } = buildGoalDonutSvg(g.pct, motionLevel);
    const goalSubText =
      g.kind === 'savings'
        ? `${fmt(g.currentCents)} / ${fmt(g.targetCents)}`
        : g.subLabel;

    const rightGoalCard = h(
      'section',
      {
        class: 'hub-carbon-card hub-carbon-goal-card',
        'data-hub-stagger': '3',
        'data-hub-goal-card': '1',
      },
      h(
        'div',
        { class: 'hub-carbon-goal-head' },
        h(
          'div',
          { class: 'hub-carbon-goal-brand' },
          h('strong', null, g.kind === 'savings' ? trText('Ahorro', 'Savings') : trText('Enfoque', 'Focus')),
          h('span', null, trText('Seguimiento en vivo', 'Live tracker'))
        ),
        goalSnap.hasBoth
          ? h(
              'button',
              {
                type: 'button',
                class: 'hub-carbon-goal-next',
                onClick: () => {
                  _goalMode = g.kind === 'savings' ? 'growth' : 'savings';
                  rebuild({ animate: false });
                },
              },
              h('span', null, g.kind === 'savings' ? trText('Objetivo', 'Goal') : trText('Ahorro', 'Savings')),
              lucideIcon('arrow-right', 12)
            )
          : null
      ),
      h(
        'div',
        { class: 'hub-carbon-goal-banner' },
        h('span', null, g.kicker)
      ),
      h(
        'div',
        { class: 'hub-carbon-goal-center' },
        h(
          'div',
          { class: 'hub-goal-ring-wrap' },
          ringEl,
          h('strong', { class: 'hub-goal-ring-pct vnext-num' }, `${g.pct}%`)
        ),
        h('h3', { class: 'hub-carbon-goal-title' }, g.title),
        h('span', { class: 'hub-carbon-goal-sub vnext-num' }, goalSubText)
      ),
      h(
        'div',
        { class: 'hub-carbon-goal-foot', style: { justifyContent: 'flex-end' } },
        h(
          'button',
          {
            type: 'button',
            class: 'hub-carbon-goal-cta',
            onClick: () => {
              if (g.kind === 'savings') onLaunchModule('finance', 'goals');
              else onLaunchModule('growth', 'missions');
            },
          },
          g.kind === 'savings' ? trText('Ver metas', 'Open goals') : trText('Abrir objetivo', 'Open goal')
        )
      )
    );

    // ========================================================================
    // ZONA DERECHA INFERIOR: Tabla limpia "Agenda & Pulso" (estilo Popular Campaigns)
    // ========================================================================
    const tableBodyHost = h('div', { class: 'hub-carbon-table-body' });

    const renderTableContent = () => {
      clear(tableBodyHost);

      if (_tableTab === 'media') {
        const listToShow = (watchingMedia.length > 0 ? watchingMedia : mediaItems).slice(0, 4);
        if (listToShow.length === 0) {
          tableBodyHost.appendChild(
            h(
              'div',
              { class: 'hub-empty-inline' },
              h('span', null, trText('No tenés series, anime ni libros en curso todavía.', 'No active series, anime, or books yet.')),
              h(
                'button',
                {
                  type: 'button',
                  class: 'hub-carbon-table-act-btn',
                  onClick: () => onLaunchModule('entertainment', 'entertainment-media'),
                },
                trText('Abrir catálogo', 'Open catalog')
              )
            )
          );
          return;
        }

        tableBodyHost.append(
          h(
            'div',
            { class: 'hub-carbon-tbl-head is-media' },
            h('span', null, trText('OBRA', 'TITLE')),
            h('span', null, trText('PLATAFORMA', 'PLATFORM')),
            h('span', null, trText('PROGRESO', 'PROGRESS')),
            h('span', { style: { textAlign: 'right' } }, trText('ACCIÓN', 'ACTION'))
          ),
          h(
            'div',
            { class: 'hub-carbon-tbl-rows', 'data-hub-media-pulse': '1' },
            ...listToShow.map((m) => {
              const curEp = Math.max(0, safeInt(m.episode, 0));
              const totEp = Math.max(1, safeInt(m.totalEpisodes, 1));
              const ratio = Math.max(0.04, Math.min(1, curEp / totEp));
              const pctVal = Math.round(ratio * 100);
              const kindMeta = resolveMediaKindMeta(m.kind);
              const posterUrl = sanitizeUrl(resolveMediaPosterSrc(m));
              const platLabel = String(m.platform || m.kind || 'Media').trim();
              const progressText =
                kindMeta.unit === 'E'
                  ? `T${safeInt(m.season, 1)} · E${curEp}/${totEp}`
                  : `${curEp}/${totEp}`;

              const thumbNode = posterUrl
                ? h('img', {
                    src: posterUrl,
                    alt: '',
                    class: 'hub-carbon-media-thumb',
                    loading: 'lazy',
                    onError: (e) => {
                      const img = e.currentTarget;
                      if (img && img.parentNode) {
                        img.replaceWith(h('span', { class: `hub-carbon-media-ico ${kindMeta.tone}` }, lucideIcon(kindMeta.icon, 14)));
                      }
                    },
                  })
                : h('span', { class: `hub-carbon-media-ico ${kindMeta.tone}` }, lucideIcon(kindMeta.icon, 14));

              return h(
                'div',
                {
                  class: 'hub-carbon-tbl-row is-media',
                  'data-hub-media-id': m.id,
                  onClick: (ev) => {
                    if (ev.target.closest('button')) return;
                    onLaunchModule('entertainment', 'entertainment-media');
                  },
                },
                h(
                  'div',
                  { class: 'hub-carbon-tbl-title-cell' },
                  thumbNode,
                  h('strong', { class: 'hub-carbon-tbl-name', title: m.title || '' }, m.title || trText('Sin título', 'Untitled'))
                ),
                h('span', { class: 'hub-carbon-tbl-pill' }, platLabel),
                h(
                  'div',
                  { class: 'hub-carbon-tbl-prog-cell' },
                  h(
                    'div',
                    { class: 'hub-carbon-tbl-prog-top vnext-num' },
                    h('span', null, progressText),
                    h('span', { class: 'hub-carbon-tbl-pct' }, `${pctVal}%`)
                  ),
                  h(
                    'div',
                    { class: 'hub-progress-track', 'aria-hidden': 'true' },
                    h('span', {
                      class: 'hub-progress-fill',
                      'data-hub-bar-scale': ratio.toFixed(3),
                      style: { transform: `scaleX(${ratio.toFixed(3)})` },
                    })
                  )
                ),
                h(
                  'div',
                  { class: 'hub-carbon-tbl-act-cell' },
                  h(
                    'button',
                    {
                      type: 'button',
                      class: 'hub-carbon-table-act-btn is-primary vnext-num',
                      'data-hub-media-plus': m.id,
                      title: trText('Sumar +1 episodio/capítulo', 'Increment +1'),
                      onClick: (ev) => {
                        ev.stopPropagation();
                        const list = loadMediaTrackerItems();
                        const target = list.find((it) => it.id === m.id);
                        if (!target) return;
                        const maxEp = Math.max(1, safeInt(target.totalEpisodes, 1));
                        const todayIso = new Date().toISOString().slice(0, 10);
                        target.episode = Math.min(maxEp, safeInt(target.episode, 0) + 1);
                        target.watchedDate = todayIso;
                        if (target.episode >= maxEp) {
                          target.status = 'completed';
                          target.completedAt = todayIso;
                        } else if (target.status === 'pending') {
                          target.status = 'watching';
                        }
                        target.updatedAt = todayIso;
                        saveMediaTrackerItems(list);
                        recordMediaConsumption({ mediaItem: target, amount: 1, unit: 'ep' });
                        showToast(`${target.title}: E${target.episode}/${maxEp}`, 'success', 1500);
                        rebuild({ animate: false });
                      },
                    },
                    '+1'
                  )
                )
              );
            })
          )
        );
        return;
      }

      // Modo AGENDA (Calendario Unificado en formato tabla limpia estilo Popular Campaigns)
      const evs = buildAgendaItems(_agendaScope);
      const scopeTabs = [
        { id: 'day', label: trText('Día', 'Day') },
        { id: 'week', label: trText('Semana', 'Week') },
        { id: 'month', label: trText('Mes', 'Month') },
      ];

      tableBodyHost.append(
        h(
          'div',
          { class: 'hub-carbon-agenda-bar' },
          h(
            'div',
            { class: 'hub-scope-switch', role: 'tablist', 'aria-label': trText('Rango de agenda', 'Agenda range') },
            ...scopeTabs.map((st) =>
              h(
                'button',
                {
                  type: 'button',
                  role: 'tab',
                  class: `hub-scope-btn${_agendaScope === st.id ? ' is-active' : ''}`,
                  'aria-selected': _agendaScope === st.id ? 'true' : 'false',
                  'data-hub-agenda-scope': st.id,
                  onClick: () => {
                    _agendaScope = st.id;
                    renderTableContent();
                  },
                },
                st.label
              )
            )
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'hub-expand-cal-btn',
              'data-hub-expand-calendar': '1',
              onClick: () =>
                openUnifiedCalendarModal({
                  context: 'hub',
                  onNavigate: (modId, viewId) => onLaunchModule(modId, viewId),
                }),
            },
            lucideIcon('calendar', 13),
            h('span', null, trText('Expandir calendario', 'Expand calendar'))
          )
        )
      );

      if (evs.length === 0) {
        tableBodyHost.appendChild(
          h(
            'div',
            { class: 'hub-empty-inline' },
            h('span', null, trText('Sin vencimientos ni eventos próximos en este rango.', 'No upcoming deadlines or events in this range.')),
            h(
              'button',
              {
                type: 'button',
                class: 'hub-carbon-table-act-btn',
                onClick: () => onLaunchModule('growth', 'command'),
              },
              trText('Planificar', 'Plan')
            )
          )
        );
        return;
      }

      tableBodyHost.append(
        h(
          'div',
          { class: 'hub-carbon-tbl-head is-agenda' },
          h('span', null, '#'),
          h('span', null, trText('EVENTO', 'EVENT')),
          h('span', null, trText('CAPA', 'LAYER')),
          h('span', null, trText('CUÁNDO', 'WHEN')),
          h('span', { style: { textAlign: 'right' } }, trText('ACCIÓN', 'ACTION'))
        ),
        h(
          'div',
          { class: 'hub-carbon-tbl-rows' },
          ...evs.slice(0, 5).map((ev, idx) => {
            const relLbl = ev.inGrace ? trText('En gracia', 'Grace period') : formatRelativeDay(ev.daysLeft);
            const openItem = () => {
              if (ev.targetApp === 'contacts_drawer') {
                openContactsDrawer({ focusContactId: ev.contactId || null, onChanged: () => rebuild({ animate: false }) });
              } else if (ev.targetApp === 'vault_docs') {
                void import('./finances/vault-docs.js').then((m) => m.openVaultDocsStandaloneModal());
              } else if (ev.targetApp) {
                onLaunchModule(ev.targetApp, ev.targetView);
              } else {
                openUnifiedCalendarModal({ context: 'hub', initialDate: ev.dateIso });
              }
            };

            return h(
              'div',
              {
                class: 'hub-carbon-tbl-row is-agenda',
                onClick: (e) => {
                  if (e.target.closest('button')) return;
                  openItem();
                },
              },
              h('span', { class: 'hub-carbon-tbl-rank vnext-num' }, `#${idx + 1}`),
              h(
                'div',
                { class: 'hub-carbon-tbl-title-cell' },
                h('span', { class: 'hub-carbon-tbl-dot', style: { background: ev.color || 'var(--vnext-accent)' } }),
                h('strong', { class: 'hub-carbon-tbl-name', title: ev.title }, ev.title),
                ev.amountCents > 0
                  ? h('span', { class: 'hub-carbon-tbl-amt vnext-num' }, fmt(ev.amountCents))
                  : null
              ),
              h('span', { class: 'hub-carbon-tbl-pill' }, ev.category),
              h('span', { class: `hub-carbon-tbl-when ${ev.tone} vnext-num` }, relLbl),
              h(
                'div',
                { class: 'hub-carbon-tbl-act-cell' },
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'hub-carbon-table-act-btn',
                    onClick: openItem,
                  },
                  trText('Abrir', 'Open')
                )
              )
            );
          })
        )
      );
    };

    renderTableContent();

    const agendaEventsCount = buildAgendaItems(_agendaScope).length;
    const tableCollapsibleWrap = h(
      'div',
      { class: `hub-collapsible-body${_tableExpanded ? ' is-open' : ''}` },
      h('div', { class: 'hub-collapsible-inner' }, tableBodyHost)
    );

    const tableToggleBtn = h(
      'button',
      {
        type: 'button',
        class: `hub-carbon-circle-nav${_tableExpanded ? ' is-rotated' : ''}`,
        'data-hub-agenda-toggle': '1',
        'aria-expanded': _tableExpanded ? 'true' : 'false',
        title: trText('Desplegar o contraer panel', 'Expand or collapse panel'),
        onClick: () => {
          _tableExpanded = !_tableExpanded;
          writeOpenPref(TABLE_OPEN_KEY, _tableExpanded);
          tableCollapsibleWrap.classList.toggle('is-open', _tableExpanded);
          tableToggleBtn.classList.toggle('is-rotated', _tableExpanded);
          tableToggleBtn.setAttribute('aria-expanded', _tableExpanded ? 'true' : 'false');
        },
      },
      lucideIcon('chevron-down', 13)
    );

    const tabAgendaBtn = h(
      'button',
      {
        type: 'button',
        class: `hub-carbon-tbl-tab${_tableTab === 'agenda' ? ' is-active' : ''}`,
        'data-hub-table-tab': 'agenda',
        onClick: () => {
          _tableTab = 'agenda';
          tabAgendaBtn.classList.add('is-active');
          tabMediaBtn.classList.remove('is-active');
          if (!_tableExpanded) {
            _tableExpanded = true;
            writeOpenPref(TABLE_OPEN_KEY, true);
            tableCollapsibleWrap.classList.add('is-open');
            tableToggleBtn.classList.add('is-rotated');
          }
          renderTableContent();
        },
      },
      trText('Agenda', 'Schedule'),
      h('span', { class: 'hub-carbon-tbl-badge vnext-num' }, String(agendaEventsCount))
    );

    const tabMediaBtn = h(
      'button',
      {
        type: 'button',
        class: `hub-carbon-tbl-tab${_tableTab === 'media' ? ' is-active' : ''}`,
        'data-hub-table-tab': 'media',
        onClick: () => {
          _tableTab = 'media';
          tabMediaBtn.classList.add('is-active');
          tabAgendaBtn.classList.remove('is-active');
          if (!_tableExpanded) {
            _tableExpanded = true;
            writeOpenPref(TABLE_OPEN_KEY, true);
            tableCollapsibleWrap.classList.add('is-open');
            tableToggleBtn.classList.add('is-rotated');
          }
          renderTableContent();
        },
      },
      trText('En curso', 'Watching'),
      h('span', { class: 'hub-carbon-tbl-badge vnext-num' }, String(watchingMedia.length))
    );

    const rightBottomTableCard = h(
      'section',
      {
        class: 'hub-carbon-card hub-carbon-table-card',
        'data-hub-stagger': '4',
        'data-hub-agenda-card': '1',
      },
      h(
        'div',
        { class: 'hub-carbon-card-head hub-carbon-table-head' },
        h('strong', { class: 'hub-carbon-card-label' }, trText('Agenda y Entretenimiento', 'Schedule & Media Pulse')),
        h(
          'div',
          { class: 'hub-carbon-table-controls' },
          h('div', { class: 'hub-carbon-tbl-tabs', role: 'tablist' }, tabAgendaBtn, tabMediaBtn),
          tableToggleBtn
        )
      ),
      tableCollapsibleWrap
    );

    // ========================================================================
    // ENSAMBLAJE CARBON DASHBOARD (2 zonas asimétricas en 1 sola pantalla)
    // ========================================================================
    const shell = h(
      'div',
      {
        class: 'hub-carbon-shell',
        'data-bento-hub': '1',
        'data-director-hub': '1',
        'data-carbon-hub': '1',
      },
      h(
        'div',
        { class: 'hub-carbon-grid' },
        h(
          'div',
          { class: 'hub-carbon-col-left' },
          leftOverviewSection,
          leftModulesCard
        ),
        h(
          'div',
          { class: 'hub-carbon-col-right' },
          h(
            'div',
            { class: 'hub-carbon-right-top' },
            rightBalanceSection,
            rightGoalCard
          ),
          rightBottomTableCard
        )
      )
    );

    const scrollHost = h('div', { class: 'view-scroll hub-bento-scroll hub-carbon-scroll' }, shell);
    container.appendChild(scrollHost);

    if (animate) {
      animateHubVisuals(shell);
    } else {
      shell.querySelectorAll('.hub-goal-ring-progress[data-ring-target-offset]').forEach((rc) => {
        rc.setAttribute('stroke-dashoffset', rc.getAttribute('data-ring-target-offset') || '0');
      });
      hydrateBarsImmediate(shell);
    }
  });

  rebuild({ animate: true });

  container._directorUpdateLive = ({ privacy = false, profile = false } = {}) => {
    if (privacy || profile) {
      rebuild({ animate: false });
      return true;
    }
    return false;
  };
  container._directorCleanup = () => {
    container._directorUpdateLive = null;
  };
}
