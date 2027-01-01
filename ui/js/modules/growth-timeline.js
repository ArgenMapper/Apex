/**
 * APEX vNext — Calendario Timeline de Desarrollo (Gantt Horizontal Moderno)
 * Comparte exactamente el mismo modelo de datos (`store.commandState.tasks` y `campaigns.items`)
 * que la vista Mensual en `command.js`, con conmutador persistente `[ Timeline | Mes ]`.
 */

import { clear, h } from '../dom.js';
import { dispatchAction, getAppLanguage, store } from '../state.js';
import { showToast } from '../components/toast.js';
import { lucideIcon } from '../components/capsule-list.js';
import Motion from '../core/motion.js';

const tr = (es, en) => (getAppLanguage() === 'en' ? en : es);

const ZOOM_PRESETS = Object.freeze({
  day: { id: 'day', labelEs: 'Día', labelEn: 'Day', pxPerDay: 56, spanBefore: 14, spanAfter: 30 },
  week: { id: 'week', labelEs: 'Semana', labelEn: 'Week', pxPerDay: 30, spanBefore: 21, spanAfter: 56 },
  month: { id: 'month', labelEs: 'Mes', labelEn: 'Month', pxPerDay: 18, spanBefore: 35, spanAfter: 90 },
  quarter: { id: 'quarter', labelEs: 'Trimestre', labelEn: 'Quarter', pxPerDay: 9, spanBefore: 45, spanAfter: 150 },
});
const ZOOM_ORDER = ['day', 'week', 'month', 'quarter'];

const PROJECT_PALETTE = ['#8B5CF6', '#34D399', '#38BDF8', '#FF5A3C', '#F5B544', '#EC4899', '#14B8A6'];

const MONTH_SHORT_ES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const MONTH_SHORT_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_FULL_ES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const MONTH_FULL_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DOW_SHORT_ES = ['D', 'L', 'M', 'X', 'J', 'V', 'S'];
const DOW_SHORT_EN = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

const STORAGE_MODE_KEY = 'apex_growth_cal_view_mode';
const STORAGE_ZOOM_KEY = 'apex_growth_tl_zoom';

// Estado compartido entre [ Timeline | Mes ] para mantener filtros y selección al alternar
export const growthCalendarSharedState = {
  mode: loadSavedMode(), // 'timeline' | 'month'
  zoom: loadSavedZoom(), // 'day' | 'week' | 'month' | 'quarter'
  selectedTaskId: null,
  statusFilter: 'all', // 'all' | 'active' | 'overdue' | 'blocked' | 'done'
  projectFilter: 'all',
  searchQuery: '',
  collapsedGroups: new Set(),
};

function loadSavedMode() {
  try {
    const v = window.localStorage.getItem(STORAGE_MODE_KEY);
    if (v === 'month' || v === 'timeline') return v;
  } catch {
    // ignore
  }
  return 'timeline';
}

export function setGrowthCalendarViewMode(mode) {
  const next = mode === 'month' ? 'month' : 'timeline';
  growthCalendarSharedState.mode = next;
  try {
    window.localStorage.setItem(STORAGE_MODE_KEY, next);
  } catch {
    // ignore
  }
  return next;
}

function loadSavedZoom() {
  try {
    const v = window.localStorage.getItem(STORAGE_ZOOM_KEY);
    if (v && ZOOM_PRESETS[v]) return v;
  } catch {
    // ignore
  }
  return 'week';
}

function saveZoom(zoom) {
  growthCalendarSharedState.zoom = zoom;
  try {
    window.localStorage.setItem(STORAGE_ZOOM_KEY, zoom);
  } catch {
    // ignore
  }
}

// --------------------------------------------------------------------------
// Utilidades de fechas ISO (sin desfase UTC)
// --------------------------------------------------------------------------

function toIsoDate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseIso(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(String(iso))) return null;
  const [y, m, d] = String(iso).split('-').map(Number);
  return new Date(y, m - 1, d);
}

function addDays(dateObj, delta) {
  return new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate() + delta);
}

function diffDays(a, b) {
  const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((utcB - utcA) / 86400000);
}

function formatShortDate(iso) {
  const d = parseIso(iso);
  if (!d) return '—';
  const months = getAppLanguage() === 'en' ? MONTH_SHORT_EN : MONTH_SHORT_ES;
  return `${d.getDate()} ${months[d.getMonth()]}`;
}

function getMonthFullName(monthIdx) {
  return (getAppLanguage() === 'en' ? MONTH_FULL_EN : MONTH_FULL_ES)[monthIdx] || '';
}

function getMonthShortName(monthIdx) {
  return (getAppLanguage() === 'en' ? MONTH_SHORT_EN : MONTH_SHORT_ES)[monthIdx] || '';
}

function getDowShort(dayIdx) {
  return (getAppLanguage() === 'en' ? DOW_SHORT_EN : DOW_SHORT_ES)[dayIdx] || '';
}

// --------------------------------------------------------------------------
// Modelo unificado de tarea para Timeline
// --------------------------------------------------------------------------

function computeTaskProgress(task) {
  if (task.completed_cycle) return 100;
  if (typeof task.progress === 'number' && Number.isFinite(task.progress)) {
    return Math.max(0, Math.min(100, Math.round(task.progress)));
  }
  const subs = Array.isArray(task.subtasks) ? task.subtasks : [];
  if (subs.length > 0) {
    const done = subs.filter((s) => Boolean(s?.done)).length;
    return Math.round((done / subs.length) * 100);
  }
  return 0;
}

function resolveTaskStatus(task, todayKey) {
  const done = Boolean(task.completed_cycle);
  if (done) return 'done';
  if (task.blocked) return 'blocked';
  const endKey = task.due_date || task.start_date || '';
  if (endKey && endKey < todayKey) return 'overdue';
  return 'active';
}

function resolveTaskDates(task, todayKey) {
  const rawStart = parseIso(task.start_date);
  const rawDue = parseIso(task.due_date);
  let start = rawStart || rawDue || parseIso(String(task.created_at || '').slice(0, 10)) || parseIso(todayKey);
  let end = rawDue || rawStart || start;
  if (diffDays(start, end) < 0) {
    const tmp = start;
    start = end;
    end = tmp;
  }
  const spanDays = Math.max(1, diffDays(start, end) + 1);
  return {
    start,
    end,
    startIso: toIsoDate(start),
    endIso: toIsoDate(end),
    spanDays,
    hasExplicitDate: Boolean(rawStart || rawDue),
  };
}

function buildStatusMeta(status) {
  if (status === 'done') {
    return { icon: 'check-circle-2', label: tr('Completada', 'Completed'), cls: 'is-done' };
  }
  if (status === 'overdue') {
    return { icon: 'triangle-alert', label: tr('Vencida', 'Overdue'), cls: 'is-overdue' };
  }
  if (status === 'blocked') {
    return { icon: 'lock', label: tr('Bloqueada', 'Blocked'), cls: 'is-blocked' };
  }
  return { icon: 'play', label: tr('En curso', 'In progress'), cls: 'is-active' };
}

// --------------------------------------------------------------------------
// Conmutador persistente [ Timeline | Mes ] reutilizable en ambos modos
// --------------------------------------------------------------------------

export function buildCalendarModeSwitch(activeMode, onChange) {
  const nav = h('div', {
    class: 'gtl-mode-switch',
    role: 'tablist',
    'aria-label': tr('Modo de calendario', 'Calendar view mode'),
    'data-cal-mode-switch': '1',
  });

  const opts = [
    { id: 'timeline', icon: 'calendar-range', label: tr('Timeline', 'Timeline') },
    { id: 'month', icon: 'calendar-days', label: tr('Mes', 'Month') },
  ];

  opts.forEach((opt) => {
    const isAct = opt.id === activeMode;
    nav.appendChild(
      h(
        'button',
        {
          type: 'button',
          role: 'tab',
          class: `gtl-mode-btn${isAct ? ' active' : ''}`,
          'aria-selected': isAct ? 'true' : 'false',
          'data-cal-mode': opt.id,
          onClick: () => {
            if (opt.id === activeMode) return;
            setGrowthCalendarViewMode(opt.id);
            onChange?.(opt.id);
          },
        },
        lucideIcon(opt.icon, 14),
        h('span', null, opt.label)
      )
    );
  });

  queueMicrotask(() => {
    const act = nav.querySelector('.gtl-mode-btn.active');
    if (act) Motion.moveTabIndicatorFLIP(nav, act);
  });

  return nav;
}

// --------------------------------------------------------------------------
// Render principal de la vista Timeline de Desarrollo
// --------------------------------------------------------------------------

export function renderGrowthTimeline(container, { onModeSwitch, onRefresh } = {}) {
  clear(container);

  const cs = store.commandState || {};
  const today = new Date();
  const todayKey = toIsoDate(today);
  const todayDate = parseIso(todayKey);

  const rawCampaigns = (cs.campaigns?.items || []).filter((c) => c && !c.deleted_at);
  const campaignColorMap = new Map();
  rawCampaigns.forEach((c, idx) => {
    campaignColorMap.set(c.id, PROJECT_PALETTE[idx % PROJECT_PALETTE.length]);
  });

  const allTasks = (cs.tasks || []).filter((t) => t && !t.deleted_at && t.category !== 'habit');

  // Enriquecer cada tarea con fechas, avance, estado y grupo
  const enrichedTasks = allTasks.map((task) => {
    const dates = resolveTaskDates(task, todayKey);
    const status = resolveTaskStatus(task, todayKey);
    const progress = computeTaskProgress(task);
    const campId = task.campaign_id && campaignColorMap.has(task.campaign_id) ? task.campaign_id : '__none__';
    return {
      task,
      ...dates,
      status,
      progress,
      campId,
      isMilestone: Boolean(task.is_milestone),
      dependsOn: Array.isArray(task.depends_on) ? task.depends_on : [],
    };
  });

  // Aplicar filtros compartidos
  const q = growthCalendarSharedState.searchQuery.trim().toLowerCase();
  const filteredTasks = enrichedTasks.filter((item) => {
    if (growthCalendarSharedState.statusFilter !== 'all' && item.status !== growthCalendarSharedState.statusFilter) {
      return false;
    }
    if (growthCalendarSharedState.projectFilter !== 'all' && item.campId !== growthCalendarSharedState.projectFilter) {
      return false;
    }
    if (q && !String(item.task.title || '').toLowerCase().includes(q)) {
      return false;
    }
    return true;
  });

  // Agrupar filas por objetivo/proyecto (campañas + "Sin proyecto")
  const groups = [];
  rawCampaigns.forEach((camp, idx) => {
    const items = filteredTasks.filter((it) => it.campId === camp.id);
    if (growthCalendarSharedState.projectFilter === 'all' || growthCalendarSharedState.projectFilter === camp.id) {
      groups.push({
        id: camp.id,
        name: camp.name || tr('Proyecto', 'Project'),
        color: PROJECT_PALETTE[idx % PROJECT_PALETTE.length],
        icon: 'folder-kanban',
        items,
      });
    }
  });
  const unassignedItems = filteredTasks.filter((it) => it.campId === '__none__');
  if (
    growthCalendarSharedState.projectFilter === 'all' ||
    growthCalendarSharedState.projectFilter === '__none__'
  ) {
    groups.push({
      id: '__none__',
      name: tr('Tareas generales', 'General tasks'),
      color: '#8B5CF6',
      icon: 'target',
      items: unassignedItems,
    });
  }

  // Calcular rango temporal visible (incluye hoy + todas las tareas filtradas)
  const zoomCfg = ZOOM_PRESETS[growthCalendarSharedState.zoom] || ZOOM_PRESETS.week;
  let minDate = addDays(todayDate, -zoomCfg.spanBefore);
  let maxDate = addDays(todayDate, zoomCfg.spanAfter);
  for (const it of filteredTasks) {
    if (diffDays(minDate, it.start) < 7) minDate = addDays(it.start, -10);
    if (diffDays(it.end, maxDate) < 10) maxDate = addDays(it.end, 14);
  }
  const totalDays = Math.max(30, diffDays(minDate, maxDate) + 1);
  const pxPerDay = zoomCfg.pxPerDay;
  const timelineWidth = totalDays * pxPerDay;
  const todayOffsetDays = diffDays(minDate, todayDate);
  const todayLeftPx = todayOffsetDays * pxPerDay + pxPerDay * 0.5;

  // Referencias compartidas para interacciones
  let selectedItem = enrichedTasks.find((x) => x.task.id === growthCalendarSharedState.selectedTaskId) || null;
  let hoveredTaskId = null;
  const barGeometryMap = new Map(); // taskId -> { x1, x2, cy }

  const rerender = () => {
    if (typeof onRefresh === 'function') onRefresh();
    else renderGrowthTimeline(container, { onModeSwitch, onRefresh });
  };

  // --------------------------------------------------------------------------
  // 1. Barra superior del Timeline (Modo, Zoom, Período, Filtros, Hoy)
  // --------------------------------------------------------------------------

  const periodPillEl = h(
    'span',
    { class: 'gtl-period-pill vnext-num', 'data-gtl-period': '1' },
    `${getMonthFullName(todayDate.getMonth())} ${todayDate.getFullYear()}`
  );

  const zoomSwitchEl = h(
    'div',
    { class: 'gtl-zoom-group', role: 'group', 'aria-label': tr('Zoom temporal', 'Time zoom') },
    ...ZOOM_ORDER.map((zId) => {
      const cfg = ZOOM_PRESETS[zId];
      const act = zId === zoomCfg.id;
      return h(
        'button',
        {
          type: 'button',
          class: `gtl-zoom-btn${act ? ' active' : ''}`,
          'aria-pressed': act ? 'true' : 'false',
          'data-gtl-zoom': zId,
          onClick: () => {
            if (zId === zoomCfg.id) return;
            saveZoom(zId);
            rerender();
          },
        },
        getAppLanguage() === 'en' ? cfg.labelEn : cfg.labelEs
      );
    })
  );

  queueMicrotask(() => {
    const actZoom = zoomSwitchEl.querySelector('.gtl-zoom-btn.active');
    if (actZoom) Motion.moveTabIndicatorFLIP(zoomSwitchEl, actZoom);
  });

  const searchInput = h('input', {
    type: 'search',
    class: 'gtl-search-input',
    value: growthCalendarSharedState.searchQuery,
    placeholder: tr('Filtrar tareas…', 'Filter tasks…'),
    'aria-label': tr('Filtrar tareas en Timeline', 'Filter timeline tasks'),
    onInput: (ev) => {
      growthCalendarSharedState.searchQuery = ev.target.value;
      rerender();
    },
  });

  const statusFilterSel = h(
    'select',
    {
      class: 'gtl-filter-select',
      'aria-label': tr('Estado', 'Status'),
      onChange: (ev) => {
        growthCalendarSharedState.statusFilter = ev.target.value;
        rerender();
      },
    },
    h('option', { value: 'all', selected: growthCalendarSharedState.statusFilter === 'all' }, tr('Todos los estados', 'All statuses')),
    h('option', { value: 'active', selected: growthCalendarSharedState.statusFilter === 'active' }, tr('En curso', 'In progress')),
    h('option', { value: 'overdue', selected: growthCalendarSharedState.statusFilter === 'overdue' }, tr('Vencidas', 'Overdue')),
    h('option', { value: 'blocked', selected: growthCalendarSharedState.statusFilter === 'blocked' }, tr('Bloqueadas', 'Blocked')),
    h('option', { value: 'done', selected: growthCalendarSharedState.statusFilter === 'done' }, tr('Completadas', 'Completed'))
  );

  const projectFilterSel = h(
    'select',
    {
      class: 'gtl-filter-select',
      'aria-label': tr('Proyecto', 'Project'),
      onChange: (ev) => {
        growthCalendarSharedState.projectFilter = ev.target.value;
        rerender();
      },
    },
    h('option', { value: 'all', selected: growthCalendarSharedState.projectFilter === 'all' }, tr('Todos los proyectos', 'All projects')),
    ...rawCampaigns.map((c) =>
      h('option', { value: c.id, selected: growthCalendarSharedState.projectFilter === c.id }, c.name)
    ),
    h('option', { value: '__none__', selected: growthCalendarSharedState.projectFilter === '__none__' }, tr('Tareas generales', 'General tasks'))
  );

  let scrollCanvasEl = null;
  const centerOnToday = (smooth = true) => {
    if (!scrollCanvasEl) return;
    const targetScroll = Math.max(0, todayLeftPx - scrollCanvasEl.clientWidth * 0.38);
    if (typeof scrollCanvasEl.scrollTo === 'function') {
      scrollCanvasEl.scrollTo({
        left: targetScroll,
        behavior: smooth && Motion.getLevel() !== 'off' ? 'smooth' : 'auto',
      });
    } else {
      scrollCanvasEl.scrollLeft = targetScroll;
    }
  };

  const todayBtn = h(
    'button',
    {
      type: 'button',
      class: 'vnext-pill-btn gtl-today-btn',
      'data-gtl-today-btn': '1',
      onClick: () => centerOnToday(true),
    },
    lucideIcon('calendar', 14),
    h('span', null, tr('Hoy', 'Today'))
  );

  const newTaskBtn = h(
    'button',
    {
      type: 'button',
      class: 'vnext-pill-btn is-accent',
      'data-gtl-new-task': '1',
      onClick: async () => {
        try {
          const created = await dispatchAction('task.create', {
            title: tr('Nueva tarea planificada', 'New planned task'),
            category: 'daily',
            difficulty: 'medium',
            attribute: 'discipline',
            start_date: todayKey,
            due_date: toIsoDate(addDays(todayDate, 2)),
            progress: 0,
            campaign_id:
              growthCalendarSharedState.projectFilter !== 'all' &&
              growthCalendarSharedState.projectFilter !== '__none__'
                ? growthCalendarSharedState.projectFilter
                : null,
          });
          const newTaskId = created?.task?.id || created?.id;
          if (newTaskId) {
            growthCalendarSharedState.selectedTaskId = newTaskId;
          }
          showToast(tr('Tarea creada en el Timeline.', 'Task created on Timeline.'), 'success', 1600);
          rerender();
        } catch (err) {
          showToast(err?.message || tr('No se pudo crear la tarea.', 'Could not create task.'), 'error');
        }
      },
    },
    lucideIcon('plus', 14),
    h('span', null, tr('Nueva tarea', 'New task'))
  );

  const headerBar = h(
    'header',
    { class: 'gtl-header vnext-card', 'data-glow': '1', 'data-motion-card': '1' },
    h(
      'div',
      { class: 'gtl-header-left' },
      h('div', { class: 'gtl-title-block' },
        h('h1', { class: 'gtl-title', 'data-kinetic-title': '1' }, tr('Timeline de Desarrollo', 'Growth Timeline')),
        periodPillEl
      ),
      buildCalendarModeSwitch('timeline', (nextMode) => onModeSwitch?.(nextMode))
    ),
    h(
      'div',
      { class: 'gtl-header-right' },
      zoomSwitchEl,
      todayBtn,
      newTaskBtn
    )
  );

  const filterBar = h(
    'div',
    { class: 'gtl-filter-bar' },
    h('div', { class: 'gtl-search-wrap' }, lucideIcon('search', 14), searchInput),
    projectFilterSel,
    statusFilterSel,
    h(
      'span',
      { class: 'gtl-hint-pill' },
      lucideIcon('sparkles', 13),
      h(
        'span',
        null,
        tr(
          'Arrastrá una barra para mover · bordes para redimensionar · fondo vacío para crear · Ctrl+rueda zoom',
          'Drag bar to move · edges to resize · empty track to create · Ctrl+wheel zoom'
        )
      )
    )
  );

  // --------------------------------------------------------------------------
  // 2. Eje temporal superior + filas plegables + lienzo horizontal
  // --------------------------------------------------------------------------

  const axisMonthsEl = h('div', { class: 'gtl-axis-months', style: { width: `${timelineWidth}px` } });
  const axisDaysEl = h('div', { class: 'gtl-axis-days', style: { width: `${timelineWidth}px` } });

  let cursorMonth = -1;
  let monthStartPx = 0;
  let monthLabel = '';
  const flushMonthBand = (endPx) => {
    if (cursorMonth === -1 || endPx <= monthStartPx) return;
    axisMonthsEl.appendChild(
      h(
        'div',
        {
          class: 'gtl-month-band',
          style: { left: `${monthStartPx}px`, width: `${endPx - monthStartPx}px` },
        },
        monthLabel
      )
    );
  };

  for (let i = 0; i < totalDays; i += 1) {
    const d = addDays(minDate, i);
    const iso = toIsoDate(d);
    const x = i * pxPerDay;
    const isToday = iso === todayKey;
    const isWeekend = d.getDay() === 0 || d.getDay() === 6;

    if (d.getMonth() !== cursorMonth) {
      flushMonthBand(x);
      cursorMonth = d.getMonth();
      monthStartPx = x;
      monthLabel = `${getMonthFullName(d.getMonth())} ${d.getFullYear()}`;
    }

    const showDayLabel =
      zoomCfg.id === 'day' ||
      zoomCfg.id === 'week' ||
      (zoomCfg.id === 'month' && (d.getDate() === 1 || d.getDate() % 2 === 1 || isToday)) ||
      (zoomCfg.id === 'quarter' && (d.getDate() === 1 || d.getDate() === 15 || isToday));

    axisDaysEl.appendChild(
      h(
        'div',
        {
          class: `gtl-day-tick${isToday ? ' is-today' : ''}${isWeekend ? ' is-weekend' : ''}`,
          style: { left: `${x}px`, width: `${pxPerDay}px` },
          'data-date': iso,
        },
        showDayLabel
          ? h(
              'span',
              { class: 'gtl-day-num vnext-num' },
              zoomCfg.id === 'day' ? `${getDowShort(d.getDay())} ${d.getDate()}` : String(d.getDate())
            )
          : null
      )
    );
  }
  flushMonthBand(timelineWidth);

  // Píldora de fecha de Hoy sobre el eje superior
  const todayAxisPill = h(
    'div',
    {
      class: 'gtl-today-pill vnext-num',
      style: { left: `${todayLeftPx}px` },
      'data-gtl-today-pill': '1',
    },
    `${tr('Hoy', 'Today')} · ${formatShortDate(todayKey)}`
  );

  // --------------------------------------------------------------------------
  // 3. Tooltip flotante + capa SVG de dependencias
  // --------------------------------------------------------------------------

  const tooltipEl = h('div', { class: 'gtl-tooltip', hidden: true, role: 'tooltip' });
  const showTooltip = (item, clientX, clientY, groupName) => {
    const st = buildStatusMeta(item.status);
    clear(tooltipEl);
    tooltipEl.append(
      h('strong', { class: 'gtl-tip-title' }, item.task.title),
      h('div', { class: 'gtl-tip-meta' }, `${groupName} · ${st.label}`),
      h(
        'div',
        { class: 'gtl-tip-dates vnext-num' },
        `${formatShortDate(item.startIso)} → ${formatShortDate(item.endIso)} (${item.spanDays}d) · ${item.progress}%`
      )
    );
    tooltipEl.hidden = false;
    const x = Math.min(window.innerWidth - 270, clientX + 14);
    const y = Math.min(window.innerHeight - 110, clientY + 14);
    tooltipEl.style.transform = `translate3d(${Math.max(12, x)}px, ${Math.max(12, y)}px, 0)`;
  };
  const hideTooltip = () => {
    tooltipEl.hidden = true;
  };

  // Filas izquierda (proyectos/grupos) y derecha (pistas de barras)
  const sidebarRowsEl = h('div', { class: 'gtl-sidebar-rows' });
  const trackRowsEl = h('div', { class: 'gtl-track-rows', style: { width: `${timelineWidth}px` } });

  // Capa SVG para curvas de dependencia (visibles al pasar el cursor por una tarea con dependencias)
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const depSvgEl = document.createElementNS(SVG_NS, 'svg');
  depSvgEl.setAttribute('class', 'gtl-deps-svg');
  depSvgEl.setAttribute('aria-hidden', 'true');

  const updateDependencyCurves = (activeTaskId) => {
    while (depSvgEl.firstChild) depSvgEl.removeChild(depSvgEl.firstChild);
    if (!activeTaskId) return;
    const related = filteredTasks.filter(
      (it) =>
        it.task.id === activeTaskId ||
        it.dependsOn.includes(activeTaskId) ||
        (filteredTasks.find((x) => x.task.id === activeTaskId)?.dependsOn || []).includes(it.task.id)
    );
    for (const succ of related) {
      const toGeo = barGeometryMap.get(succ.task.id);
      if (!toGeo) continue;
      for (const predId of succ.dependsOn) {
        if (succ.task.id !== activeTaskId && predId !== activeTaskId) continue;
        const fromGeo = barGeometryMap.get(predId);
        if (!fromGeo) continue;
        const dx = Math.max(24, Math.abs(toGeo.x1 - fromGeo.x2) * 0.45);
        const path = document.createElementNS(SVG_NS, 'path');
        path.setAttribute(
          'd',
          `M ${fromGeo.x2} ${fromGeo.cy} C ${fromGeo.x2 + dx} ${fromGeo.cy}, ${toGeo.x1 - dx} ${toGeo.cy}, ${toGeo.x1} ${toGeo.cy}`
        );
        path.setAttribute('class', 'gtl-dep-curve');
        depSvgEl.appendChild(path);
      }
    }
  };

  // Helper drag-to-move / drag-to-resize / drag-to-create
  const startBarDrag = (ev, item, mode, barEl) => {
    if (ev.button !== 0) return;
    ev.stopPropagation();
    ev.preventDefault();
    const startX = ev.clientX;
    const origStart = item.start;
    const origEnd = item.end;
    const origSpan = item.spanDays;
    let moved = false;
    let deltaDays = 0;

    barEl.classList.add('is-dragging');
    const previewPill = h('span', { class: 'gtl-drag-preview vnext-num' }, '');
    barEl.appendChild(previewPill);

    const onMove = (mv) => {
      const dxPx = mv.clientX - startX;
      if (Math.abs(dxPx) > 4) moved = true;
      deltaDays = Math.round(dxPx / pxPerDay);

      let nextStart = origStart;
      let nextEnd = origEnd;
      if (mode === 'move') {
        nextStart = addDays(origStart, deltaDays);
        nextEnd = addDays(origEnd, deltaDays);
      } else if (mode === 'resize-left') {
        nextStart = addDays(origStart, deltaDays);
        if (diffDays(nextStart, origEnd) < 0) nextStart = origEnd;
      } else if (mode === 'resize-right') {
        nextEnd = addDays(origEnd, deltaDays);
        if (diffDays(origStart, nextEnd) < 0) nextEnd = origStart;
      }

      const leftPx = diffDays(minDate, nextStart) * pxPerDay;
      const widthPx = Math.max(pxPerDay, (diffDays(nextStart, nextEnd) + 1) * pxPerDay);
      barEl.style.left = `${leftPx}px`;
      if (!item.isMilestone && (mode !== 'move' || origSpan > 1)) {
        barEl.style.width = `${widthPx}px`;
      }
      previewPill.textContent = `${formatShortDate(toIsoDate(nextStart))} → ${formatShortDate(toIsoDate(nextEnd))}`;
    };

    const onUp = async () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      barEl.classList.remove('is-dragging');
      previewPill.remove();

      if (!moved || deltaDays === 0) {
        growthCalendarSharedState.selectedTaskId = item.task.id;
        rerender();
        return;
      }

      let nextStart = origStart;
      let nextEnd = origEnd;
      if (mode === 'move') {
        nextStart = addDays(origStart, deltaDays);
        nextEnd = addDays(origEnd, deltaDays);
      } else if (mode === 'resize-left') {
        nextStart = addDays(origStart, deltaDays);
        if (diffDays(nextStart, origEnd) < 0) nextStart = origEnd;
      } else if (mode === 'resize-right') {
        nextEnd = addDays(origEnd, deltaDays);
        if (diffDays(origStart, nextEnd) < 0) nextEnd = origStart;
      }

      try {
        await dispatchAction('task.update', {
          id: item.task.id,
          start_date: toIsoDate(nextStart),
          due_date: toIsoDate(nextEnd),
        });
        showToast(
          `${item.task.title}: ${formatShortDate(toIsoDate(nextStart))} → ${formatShortDate(toIsoDate(nextEnd))}`,
          'success',
          1500
        );
      } catch (err) {
        showToast(err?.message || tr('No se pudo reprogramar la tarea.', 'Could not reschedule task.'), 'error');
      }
      rerender();
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const wireEmptyTrackCreation = (trackEl, group) => {
    trackEl.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0) return;
      if (ev.target.closest('.gtl-bar, .gtl-dot-task, .gtl-milestone')) return;
      const rect = trackEl.getBoundingClientRect();
      const startDayIdx = Math.max(0, Math.min(totalDays - 1, Math.floor((ev.clientX - rect.left) / pxPerDay)));
      let endDayIdx = startDayIdx;
      let dragged = false;

      const ghost = h('div', {
        class: 'gtl-create-ghost vnext-num',
        style: {
          left: `${startDayIdx * pxPerDay}px`,
          width: `${pxPerDay}px`,
          '--bar-clr': group.color,
        },
      });
      trackEl.appendChild(ghost);

      const onMove = (mv) => {
        const curIdx = Math.max(0, Math.min(totalDays - 1, Math.floor((mv.clientX - rect.left) / pxPerDay)));
        if (Math.abs(mv.clientX - ev.clientX) > 6) dragged = true;
        endDayIdx = curIdx;
        const a = Math.min(startDayIdx, endDayIdx);
        const b = Math.max(startDayIdx, endDayIdx);
        ghost.style.left = `${a * pxPerDay}px`;
        ghost.style.width = `${(b - a + 1) * pxPerDay}px`;
        ghost.textContent = `${formatShortDate(toIsoDate(addDays(minDate, a)))} → ${formatShortDate(toIsoDate(addDays(minDate, b)))}`;
      };

      const onUp = async () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        ghost.remove();
        if (!dragged) return;
        const a = Math.min(startDayIdx, endDayIdx);
        const b = Math.max(startDayIdx, endDayIdx);
        const sIso = toIsoDate(addDays(minDate, a));
        const eIso = toIsoDate(addDays(minDate, b));
        try {
          const created = await dispatchAction('task.create', {
            title: tr('Nueva tarea', 'New task'),
            category: 'daily',
            difficulty: 'medium',
            attribute: 'discipline',
            start_date: sIso,
            due_date: eIso,
            progress: 0,
            campaign_id: group.id === '__none__' ? null : group.id,
          });
          const newTaskId = created?.task?.id || created?.id;
          if (newTaskId) {
            growthCalendarSharedState.selectedTaskId = newTaskId;
          }
          showToast(`${tr('Tarea creada', 'Task created')}: ${formatShortDate(sIso)} → ${formatShortDate(eIso)}`, 'success', 1600);
          rerender();
        } catch (err) {
          showToast(err?.message || tr('No se pudo crear la tarea.', 'Could not create task.'), 'error');
        }
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });
  };

  // Construir filas de cada grupo
  let cumulativeY = 0;
  const GROUP_HEADER_H = 44;
  const TASK_ROW_H = 48;
  const focusableTaskEls = [];

  for (const group of groups) {
    const isCollapsed = growthCalendarSharedState.collapsedGroups.has(group.id);

    // Cabecera izquierda del grupo (plegable)
    const groupHeaderLeft = h(
      'button',
      {
        type: 'button',
        class: `gtl-group-row-head${isCollapsed ? ' is-collapsed' : ''}`,
        'aria-expanded': isCollapsed ? 'false' : 'true',
        'data-gtl-group': group.id,
        style: { '--grp-clr': group.color },
        onClick: () => {
          if (growthCalendarSharedState.collapsedGroups.has(group.id)) {
            growthCalendarSharedState.collapsedGroups.delete(group.id);
          } else {
            growthCalendarSharedState.collapsedGroups.add(group.id);
          }
          rerender();
        },
      },
      lucideIcon(isCollapsed ? 'chevron-right' : 'chevron-down', 14, 'gtl-grp-chevron'),
      h('span', { class: 'gtl-grp-dot', style: { background: group.color } }),
      lucideIcon(group.icon, 14),
      h('span', { class: 'gtl-grp-name' }, group.name),
      h('span', { class: 'gtl-grp-count vnext-num' }, String(group.items.length))
    );
    sidebarRowsEl.appendChild(groupHeaderLeft);

    // Pista vacía de cabecera de grupo (permite arrastrar para crear directo en el proyecto)
    const groupHeaderTrack = h('div', {
      class: 'gtl-group-track-head',
      'data-gtl-track-group': group.id,
    });
    wireEmptyTrackCreation(groupHeaderTrack, group);
    trackRowsEl.appendChild(groupHeaderTrack);
    cumulativeY += GROUP_HEADER_H;

    if (isCollapsed) continue;

    if (group.items.length === 0) {
      sidebarRowsEl.appendChild(
        h('div', { class: 'gtl-empty-group-side' }, tr('Sin tareas · arrastrá en la pista para crear', 'No tasks · drag on track to create'))
      );
      const emptyTrack = h('div', { class: 'gtl-task-track is-empty-hint' });
      wireEmptyTrackCreation(emptyTrack, group);
      trackRowsEl.appendChild(emptyTrack);
      cumulativeY += TASK_ROW_H;
      continue;
    }

    for (const item of group.items) {
      const st = buildStatusMeta(item.status);
      const isSelected = selectedItem?.task.id === item.task.id;

      // Fila lateral izquierda con título y estado
      const sideTaskRow = h(
        'button',
        {
          type: 'button',
          class: `gtl-side-task-row ${st.cls}${isSelected ? ' is-selected' : ''}`,
          'data-gtl-side-task': item.task.id,
          onClick: () => {
            growthCalendarSharedState.selectedTaskId = item.task.id;
            rerender();
          },
        },
        lucideIcon(st.icon, 14, `gtl-st-ico ${st.cls}`),
        h('span', { class: 'gtl-side-task-title' }, item.task.title),
        h('span', { class: 'gtl-side-task-pct vnext-num' }, `${item.progress}%`)
      );
      sidebarRowsEl.appendChild(sideTaskRow);

      // Pista derecha con la cápsula / punto / rombo
      const trackRow = h('div', {
        class: `gtl-task-track${isSelected ? ' is-selected' : ''}`,
        'data-gtl-track-task': item.task.id,
      });
      wireEmptyTrackCreation(trackRow, group);

      const leftPx = diffDays(minDate, item.start) * pxPerDay;
      const widthPx = Math.max(pxPerDay, item.spanDays * pxPerDay);
      const centerY = cumulativeY + TASK_ROW_H * 0.5;

      const commonHandlers = {
        tabindex: '0',
        'data-gtl-task-id': item.task.id,
        'aria-label': `${item.task.title} (${formatShortDate(item.startIso)} - ${formatShortDate(item.endIso)}, ${item.progress}%, ${st.label})`,
        onMouseenter: (ev) => {
          hoveredTaskId = item.task.id;
          showTooltip(item, ev.clientX, ev.clientY, group.name);
          updateDependencyCurves(hoveredTaskId);
        },
        onMousemove: (ev) => {
          showTooltip(item, ev.clientX, ev.clientY, group.name);
        },
        onMouseleave: () => {
          hoveredTaskId = null;
          hideTooltip();
          updateDependencyCurves(selectedItem?.task.id || null);
        },
        onKeydown: async (ev) => {
          if (ev.key === 'Enter' || ev.key === ' ') {
            ev.preventDefault();
            growthCalendarSharedState.selectedTaskId = item.task.id;
            rerender();
            return;
          }
          if (ev.shiftKey && (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft')) {
            ev.preventDefault();
            const delta = ev.key === 'ArrowRight' ? 1 : -1;
            const ns = toIsoDate(addDays(item.start, delta));
            const ne = toIsoDate(addDays(item.end, delta));
            try {
              await dispatchAction('task.update', { id: item.task.id, start_date: ns, due_date: ne });
              showToast(`${item.task.title}: ${formatShortDate(ns)} → ${formatShortDate(ne)}`, 'success', 1200);
              rerender();
            } catch {
              // ignore
            }
            return;
          }
          if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp' || ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') {
            ev.preventDefault();
            const curIdx = focusableTaskEls.indexOf(ev.currentTarget);
            const step = ev.key === 'ArrowDown' || ev.key === 'ArrowRight' ? 1 : -1;
            const nextEl = focusableTaskEls[(curIdx + step + focusableTaskEls.length) % focusableTaskEls.length];
            nextEl?.focus();
          }
        },
      };

      let interactiveNode;
      if (item.isMilestone) {
        // Hito como rombo
        interactiveNode = h(
          'div',
          {
            class: `gtl-milestone ${st.cls}${isSelected ? ' is-selected' : ''}`,
            style: { left: `${leftPx + pxPerDay * 0.5}px`, '--bar-clr': group.color },
            ...commonHandlers,
          },
          h('span', { class: 'gtl-milestone-diamond', 'aria-hidden': 'true' }),
          h('span', { class: 'gtl-milestone-label' }, item.task.title)
        );
        interactiveNode.addEventListener('pointerdown', (ev) => startBarDrag(ev, item, 'move', interactiveNode));
        barGeometryMap.set(item.task.id, { x1: leftPx + pxPerDay * 0.5 - 10, x2: leftPx + pxPerDay * 0.5 + 10, cy: centerY });
      } else if (item.spanDays <= 1) {
        // Tarea de 1 día como punto + etiqueta legible (con handle derecho para estirar a varios días)
        const rightHandle = h('span', { class: 'gtl-resize-handle is-right', title: tr('Arrastrar para extender duración', 'Drag to extend duration') });
        interactiveNode = h(
          'div',
          {
            class: `gtl-dot-task ${st.cls}${isSelected ? ' is-selected' : ''}`,
            style: { left: `${leftPx}px`, '--bar-clr': group.color },
            ...commonHandlers,
          },
          h('span', { class: 'gtl-dot-node' }, lucideIcon(st.icon, 11)),
          h('span', { class: 'gtl-dot-label' }, item.task.title),
          h('span', { class: 'gtl-pct-pill vnext-num' }, `${item.progress}%`),
          rightHandle
        );
        interactiveNode.addEventListener('pointerdown', (ev) => {
          if (ev.target === rightHandle) startBarDrag(ev, item, 'resize-right', interactiveNode);
          else startBarDrag(ev, item, 'move', interactiveNode);
        });
        barGeometryMap.set(item.task.id, { x1: leftPx + 4, x2: leftPx + Math.max(24, pxPerDay), cy: centerY });
      } else {
        // Cápsula completa (34px, radio píldora, relleno interno claro de avance, mini-píldora % a la derecha)
        const leftHandle = h('span', { class: 'gtl-resize-handle is-left', title: tr('Cambiar fecha inicio', 'Change start date') });
        const rightHandle = h('span', { class: 'gtl-resize-handle is-right', title: tr('Cambiar fecha fin', 'Change end date') });
        interactiveNode = h(
          'div',
          {
            class: `gtl-bar ${st.cls}${isSelected ? ' is-selected' : ''}`,
            style: {
              left: `${leftPx}px`,
              width: `${Math.max(88, widthPx)}px`,
              '--bar-clr': group.color,
              '--bar-prog': `${item.progress}%`,
            },
            ...commonHandlers,
          },
          h('span', { class: 'gtl-bar-progress-fill', 'aria-hidden': 'true' }),
          leftHandle,
          h('span', { class: 'gtl-bar-content' },
            lucideIcon(st.icon, 13, 'gtl-bar-ico'),
            h('span', { class: 'gtl-bar-title' }, item.task.title)
          ),
          h('span', { class: 'gtl-pct-pill vnext-num' }, `${item.progress}%`),
          rightHandle
        );
        interactiveNode.addEventListener('pointerdown', (ev) => {
          if (ev.target === leftHandle) startBarDrag(ev, item, 'resize-left', interactiveNode);
          else if (ev.target === rightHandle) startBarDrag(ev, item, 'resize-right', interactiveNode);
          else startBarDrag(ev, item, 'move', interactiveNode);
        });
        barGeometryMap.set(item.task.id, { x1: leftPx, x2: leftPx + Math.max(88, widthPx), cy: centerY });
      }

      focusableTaskEls.push(interactiveNode);
      trackRow.appendChild(interactiveNode);
      trackRowsEl.appendChild(trackRow);
      cumulativeY += TASK_ROW_H;
    }
  }

  depSvgEl.setAttribute('width', String(timelineWidth));
  depSvgEl.setAttribute('height', String(Math.max(120, cumulativeY)));
  depSvgEl.style.width = `${timelineWidth}px`;
  depSvgEl.style.height = `${Math.max(120, cumulativeY)}px`;

  // Marcador vertical de Hoy (recorre toda la altura del lienzo)
  const todayVerticalLine = h('div', {
    class: 'gtl-today-line',
    style: { left: `${todayLeftPx}px`, height: `${Math.max(180, cumulativeY)}px` },
    'aria-hidden': 'true',
  });

  // Lienzo derecho scrolleable horizontalmente
  scrollCanvasEl = h(
    'div',
    { class: 'gtl-canvas-scroll', 'data-gtl-scroll': '1' },
    h(
      'div',
      { class: 'gtl-axis-sticky', style: { width: `${timelineWidth}px` } },
      axisMonthsEl,
      axisDaysEl,
      todayAxisPill
    ),
    h(
      'div',
      { class: 'gtl-tracks-stage', style: { width: `${timelineWidth}px`, minHeight: `${Math.max(220, cumulativeY)}px` } },
      todayVerticalLine,
      depSvgEl,
      trackRowsEl
    )
  );

  // Actualizar píldora de período visible al scrollear horizontalmente + Ctrl+rueda zoom
  const updateVisiblePeriodPill = () => {
    if (!scrollCanvasEl) return;
    const centerPx = scrollCanvasEl.scrollLeft + scrollCanvasEl.clientWidth * 0.4;
    const dayIdx = Math.max(0, Math.min(totalDays - 1, Math.floor(centerPx / pxPerDay)));
    const centerDate = addDays(minDate, dayIdx);
    if (zoomCfg.id === 'quarter') {
      const qNum = Math.floor(centerDate.getMonth() / 3) + 1;
      periodPillEl.textContent = `Q${qNum} · ${centerDate.getFullYear()}`;
    } else {
      periodPillEl.textContent = `${getMonthFullName(centerDate.getMonth())} ${centerDate.getFullYear()}`;
    }
  };

  scrollCanvasEl.addEventListener('scroll', updateVisiblePeriodPill, { passive: true });
  scrollCanvasEl.addEventListener(
    'wheel',
    (ev) => {
      if (!ev.ctrlKey) return;
      ev.preventDefault();
      const idx = ZOOM_ORDER.indexOf(zoomCfg.id);
      const nextIdx = ev.deltaY < 0 ? Math.max(0, idx - 1) : Math.min(ZOOM_ORDER.length - 1, idx + 1);
      if (nextIdx !== idx) {
        saveZoom(ZOOM_ORDER[nextIdx]);
        rerender();
      }
    },
    { passive: false }
  );

  // --------------------------------------------------------------------------
  // 4. Panel lateral inspector (NO modal; Esc cierra)
  // --------------------------------------------------------------------------

  let inspectorEl = null;
  if (selectedItem) {
    const tk = selectedItem.task;
    const st = buildStatusMeta(selectedItem.status);

    const titleIn = h('input', { type: 'text', class: 'gtl-insp-input', value: tk.title || '', maxlength: '200' });
    const startIn = h('input', { type: 'date', class: 'gtl-insp-input vnext-num', value: selectedItem.startIso });
    const dueIn = h('input', { type: 'date', class: 'gtl-insp-input vnext-num', value: selectedItem.endIso });
    const progValLabel = h('strong', { class: 'vnext-num' }, `${selectedItem.progress}%`);
    const progIn = h('input', {
      type: 'range',
      min: '0',
      max: '100',
      step: '5',
      value: String(selectedItem.progress),
      class: 'gtl-insp-range',
      onInput: (ev) => {
        progValLabel.textContent = `${ev.target.value}%`;
      },
    });
    const campSel = h(
      'select',
      { class: 'gtl-insp-input' },
      h('option', { value: '', selected: selectedItem.campId === '__none__' }, tr('Tareas generales', 'General tasks')),
      ...rawCampaigns.map((c) => h('option', { value: c.id, selected: selectedItem.campId === c.id }, c.name))
    );
    const milestoneChk = h('input', { type: 'checkbox', checked: selectedItem.isMilestone });
    const blockedChk = h('input', { type: 'checkbox', checked: Boolean(tk.blocked) });
    const depCandidates = enrichedTasks.filter((other) => other.task.id !== tk.id);
    const depSel = h(
      'select',
      { class: 'gtl-insp-input', multiple: true, size: String(Math.min(4, Math.max(2, depCandidates.length))) },
      ...depCandidates.map((other) =>
        h(
          'option',
          { value: other.task.id, selected: selectedItem.dependsOn.includes(other.task.id) },
          `${other.task.title} (${formatShortDate(other.endIso)})`
        )
      )
    );
    const notesIn = h('textarea', {
      class: 'gtl-insp-textarea',
      rows: '3',
      maxlength: '2000',
      placeholder: tr('Notas operativas o bloqueos…', 'Operational notes or blockers…'),
    });
    notesIn.value = tk.notes || '';

    const closeInspector = () => {
      growthCalendarSharedState.selectedTaskId = null;
      rerender();
    };

    const saveChanges = async () => {
      const cleanTitle = titleIn.value.trim();
      if (!cleanTitle) {
        showToast(tr('El título no puede estar vacío.', 'Title cannot be empty.'), 'warning');
        return;
      }
      const nextProgress = Math.max(0, Math.min(100, Number(progIn.value) || 0));
      const selectedDeps = Array.from(depSel.selectedOptions).map((o) => o.value);
      try {
        await dispatchAction('task.update', {
          id: tk.id,
          title: cleanTitle,
          start_date: startIn.value || null,
          due_date: dueIn.value || null,
          progress: nextProgress,
          campaign_id: campSel.value || null,
          is_milestone: Boolean(milestoneChk.checked),
          blocked: Boolean(blockedChk.checked),
          depends_on: selectedDeps,
          notes: notesIn.value.trim() || null,
        });
        if (nextProgress === 100 && !tk.completed_cycle) {
          await dispatchAction('task.toggle', { id: tk.id, completed: true });
        } else if (nextProgress < 100 && tk.completed_cycle) {
          await dispatchAction('task.toggle', { id: tk.id, completed: false });
        }
        showToast(tr('Cambios guardados.', 'Changes saved.'), 'success', 1400);
        rerender();
      } catch (err) {
        showToast(err?.message || tr('No se pudo actualizar la tarea.', 'Could not update task.'), 'error');
      }
    };

    inspectorEl = h(
      'aside',
      {
        class: 'gtl-inspector vnext-card',
        'data-gtl-inspector': '1',
        'aria-label': tr('Detalle de tarea', 'Task details'),
      },
      h(
        'div',
        { class: 'gtl-insp-head' },
        h(
          'span',
          { class: `gtl-insp-status ${st.cls}` },
          lucideIcon(st.icon, 13),
          h('span', null, st.label)
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'gtl-insp-close',
            title: tr('Cerrar panel (Esc)', 'Close panel (Esc)'),
            'aria-label': tr('Cerrar panel', 'Close panel'),
            onClick: closeInspector,
          },
          lucideIcon('x', 15)
        )
      ),
      h('label', { class: 'gtl-insp-field' }, h('span', null, tr('Título', 'Title')), titleIn),
      h('label', { class: 'gtl-insp-field' }, h('span', null, tr('Proyecto / Objetivo', 'Project / Goal')), campSel),
      h(
        'div',
        { class: 'gtl-insp-row-2' },
        h('label', { class: 'gtl-insp-field' }, h('span', null, tr('Inicio', 'Start')), startIn),
        h('label', { class: 'gtl-insp-field' }, h('span', null, tr('Fin / Vencimiento', 'Due date')), dueIn)
      ),
      h(
        'label',
        { class: 'gtl-insp-field' },
        h('div', { class: 'gtl-insp-range-head' }, h('span', null, tr('Avance', 'Progress')), progValLabel),
        progIn
      ),
      h(
        'div',
        { class: 'gtl-insp-toggles' },
        h('label', { class: 'gtl-insp-check' }, milestoneChk, h('span', null, tr('Hito (rombo)', 'Milestone'))),
        h('label', { class: 'gtl-insp-check' }, blockedChk, h('span', null, tr('Bloqueada', 'Blocked')))
      ),
      depCandidates.length > 0
        ? h('label', { class: 'gtl-insp-field' }, h('span', null, tr('Depende de (Ctrl+clic)', 'Depends on (Ctrl+click)')), depSel)
        : null,
      h('label', { class: 'gtl-insp-field' }, h('span', null, tr('Notas', 'Notes')), notesIn),
      h(
        'div',
        { class: 'gtl-insp-actions' },
        h(
          'button',
          { type: 'button', class: 'vnext-pill-btn is-accent', onClick: saveChanges },
          lucideIcon('check', 14),
          h('span', null, tr('Guardar', 'Save'))
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'vnext-pill-btn',
            onClick: async () => {
              try {
                await dispatchAction('task.toggle', { id: tk.id, completed: !tk.completed_cycle });
                rerender();
              } catch (err) {
                showToast(err?.message || tr('No se pudo cambiar estado.', 'Could not toggle status.'), 'error');
              }
            },
          },
          lucideIcon(tk.completed_cycle ? 'circle' : 'check-circle-2', 14),
          h('span', null, tk.completed_cycle ? tr('Reabrir', 'Reopen') : tr('Completar', 'Complete'))
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'vnext-pill-btn is-danger',
            title: tr('Eliminar tarea', 'Delete task'),
            onClick: async () => {
              try {
                await dispatchAction('task.delete', { id: tk.id });
                growthCalendarSharedState.selectedTaskId = null;
                showToast(tr('Tarea eliminada.', 'Task deleted.'), 'info', 1400);
                rerender();
              } catch (err) {
                showToast(err?.message || tr('No se pudo eliminar.', 'Could not delete.'), 'error');
              }
            },
          },
          lucideIcon('trash-2', 14)
        )
      )
    );
  }

  // Esc cierra el panel lateral
  const onEscKey = (ev) => {
    if (ev.key === 'Escape' && growthCalendarSharedState.selectedTaskId) {
      if (!container.isConnected) {
        window.removeEventListener('keydown', onEscKey);
        return;
      }
      growthCalendarSharedState.selectedTaskId = null;
      rerender();
    }
  };
  if (container._gtlEscCleanup) container._gtlEscCleanup();
  window.addEventListener('keydown', onEscKey);
  container._gtlEscCleanup = () => window.removeEventListener('keydown', onEscKey);

  // Ensamblar cuerpo dividido: Sidebar de proyectos + Lienzo Timeline + Panel Inspector
  const boardBody = h(
    'div',
    { class: `gtl-board vnext-card${inspectorEl ? ' has-inspector' : ''}`, 'data-motion-card': '1' },
    h(
      'div',
      { class: 'gtl-sidebar' },
      h(
        'div',
        { class: 'gtl-sidebar-head' },
        lucideIcon('layers', 14),
        h('span', null, tr('Proyectos y tareas', 'Projects & tasks')),
        h('span', { class: 'vnext-badge vnext-num' }, String(filteredTasks.length))
      ),
      sidebarRowsEl
    ),
    scrollCanvasEl,
    inspectorEl
  );

  const root = h(
    'div',
    { class: 'gtl-shell view-scroll editorial-scroll', 'data-growth-timeline': '1' },
    headerBar,
    filterBar,
    boardBody,
    tooltipEl
  );

  container.appendChild(root);

  queueMicrotask(() => {
    centerOnToday(false);
    updateVisiblePeriodPill();
    if (selectedItem) updateDependencyCurves(selectedItem.task.id);
  });
}
