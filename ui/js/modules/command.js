/**
 * AEGIS — Módulo 01: Panel de Hoy (Saludo limpio, progreso diario, Tareas de Hoy / Semanales / Hábitos con edición inline).
 */

import { area3dIconSvg, clear, h, iconSvg, svg, withPreservedScroll } from '../dom.js';
import { mountParticleMorph } from '../components/kinetics.js';
import {
  ATTRIBUTE_LABELS,
  BRANCH_THEMES,
  DIFFICULTY_META,
  bus,
  computeStrategyTelemetry,
  dispatchAction,
  formatCents,
  getGlobalLevelProgress,
  isProMode,
  recordGeneralAppActivity,
  store,
  term,
} from '../state.js';
import { closeModal, confirmModal, openModal } from '../components/modal.js';
import { buildHelpQBtn as buildUnifiedHelpQBtn } from '../components/help.js';
import { HEX_ATTR_KEYS, createRadarChart } from '../components/radar.js';
import { buildCollapsibleRadarWidget, computeUnifiedRadarEvents } from './radar.js';
import { showToast } from '../components/toast.js';
import { getActiveChartTheme } from './finances/chart-themes.js';
import { buildEChartBars, buildEChartGauge } from './finances/echarts-bridge.js';
import { openConfirmFixedAmountModal, openMiniCalendarRescheduleModal } from './finances/obligations-hub.js';
import { openPromoteToCvModal } from './growth/cv-builder.js';
import { renderUnifiedContactsModule } from './contacts.js';
import {
  buildCalendarModeSwitch,
  growthCalendarSharedState,
  renderGrowthTimeline,
  setGrowthCalendarViewMode,
} from './growth-timeline.js';

const isEn = () => (store.config?.ui_prefs?.language || 'es') === 'en';
const tr = (es, en) => (isEn() ? en : es);

let _studentSubTab = 'internship'; // 'internship' | 'journal' | 'schedule'
let _proSubTab = 'overtime'; // 'overtime' | 'meetings' | 'okrs' | 'certs'
let _studentSchedFilter = 'all';
let _studentLogFilter = 'all';
let _studentLogSearch = '';
let _studentCalCursor = null; // YYYY-MM

const _GROWTH_COLLAPSED_KEY = 'aegis_growth_collapsed_panels_v1';
const _collapsedGrowthPanels = (() => {
  try {
    const raw = window.localStorage?.getItem(_GROWTH_COLLAPSED_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
})();
function saveGrowthCollapsedSet() {
  try {
    window.localStorage?.setItem(_GROWTH_COLLAPSED_KEY, JSON.stringify(Array.from(_collapsedGrowthPanels)));
  } catch {
    /* noop */
  }
}
function isGrowthPanelFolded(panelId) {
  return Boolean(panelId && _collapsedGrowthPanels.has(panelId));
}
function setGrowthPanelFolded(panelId, folded, onToggle) {
  if (!panelId) return;
  if (folded) _collapsedGrowthPanels.add(panelId);
  else _collapsedGrowthPanels.delete(panelId);
  saveGrowthCollapsedSet();
  if (typeof onToggle === 'function') onToggle();
}
function buildGrowthCollapsedStrip() {
  return null;
}
function wrapGrowthFoldable(panelId, title, iconName, colorHex, kpiText, bodyNode, onToggle, opts = {}) {
  if (!bodyNode) return null;
  const isFolded = isGrowthPanelFolded(panelId);
  const { helpBtn = null, headerRight = null } = opts || {};
  if (isFolded) {
    return h(
      'div',
      { class: 'growth-foldable-wrap is-folded is-unified-card', dataset: { growthPanelId: panelId, growthFolded: '1' } },
      h(
        'div',
        {
          class: 'growth-foldable-bar',
          title: tr(`Desplegar "${title}"`, `Expand "${title}"`),
          onClick: (ev) => {
            ev.stopPropagation();
            setGrowthPanelFolded(panelId, false, onToggle);
          },
        },
        h(
          'div',
          { class: 'growth-foldable-label' },
          colorIcon(iconName || 'layers', 14, colorHex || '#38BDF8'),
          h('span', { class: 'growth-foldable-title' }, title),
          kpiText ? h('span', { class: 'fin-foldable-bar-kpi mono' }, kpiText) : null
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'fin-info-collapse-btn growth-collapse-btn',
            'data-growth-unfold-btn': panelId,
            onClick: (ev) => {
              ev.stopPropagation();
              setGrowthPanelFolded(panelId, false, onToggle);
            },
          },
          h('span', null, tr('Desplegar', 'Expand')),
          iconSvg('chevron-down', 12)
        )
      )
    );
  }
  return h(
    'div',
    { class: 'growth-foldable-wrap is-unified-card', dataset: { growthPanelId: panelId, growthFolded: '0' } },
    h(
      'div',
      { class: 'growth-foldable-bar is-unified-head' },
      h(
        'div',
        { class: 'growth-foldable-label' },
        colorIcon(iconName || 'layers', 15, colorHex || '#38BDF8'),
        h('span', { class: 'growth-foldable-title' }, title),
        kpiText ? h('span', { class: 'fin-foldable-bar-kpi mono' }, kpiText) : null,
        helpBtn || null
      ),
      h(
        'div',
        { class: 'growth-foldable-right' },
        headerRight || null,
        h(
          'button',
          {
            type: 'button',
            class: 'fin-info-collapse-btn growth-collapse-btn',
            'data-growth-fold-btn': panelId,
            title: tr(`Plegar "${title}"`, `Fold "${title}"`),
            onClick: (ev) => {
              ev.stopPropagation();
              setGrowthPanelFolded(panelId, true, onToggle);
            },
          },
          h('span', null, tr('Plegar', 'Fold')),
          iconSvg('chevron-up', 12)
        )
      )
    ),
    bodyNode
  );
}

const ACADEMIC_TAGS = {
  parcial: { id: 'parcial', label: 'Parcial', color: '#F59E0B', bg: 'rgba(245, 158, 11, 0.16)' },
  tp: { id: 'tp', label: 'TP', color: '#38BDF8', bg: 'rgba(56, 189, 248, 0.16)' },
  final: { id: 'final', label: 'Final', color: '#F87171', bg: 'rgba(248, 113, 113, 0.16)' },
  informe: { id: 'informe', label: 'Entrega Informe', color: '#10B981', bg: 'rgba(16, 185, 129, 0.16)' },
};

const SCHEDULE_DAYS = [
  { id: 'lun', label: 'Lunes', en: 'Mon' },
  { id: 'mar', label: 'Martes', en: 'Tue' },
  { id: 'mie', label: 'Miércoles', en: 'Wed' },
  { id: 'jue', label: 'Jueves', en: 'Thu' },
  { id: 'vie', label: 'Viernes', en: 'Fri' },
  { id: 'sab', label: 'Sábado', en: 'Sat' },
  { id: 'dom', label: 'Domingo', en: 'Sun' },
];

const SCHEDULE_TAGS = [
  { id: 'cursada', label: 'Cursada', color: '#38BDF8', bg: 'rgba(56, 189, 248, 0.14)' },
  { id: 'practica', label: 'Práctica Profesional', color: '#A78BFA', bg: 'rgba(167, 139, 250, 0.16)' },
  { id: 'estudio', label: 'Estudio', color: '#10B981', bg: 'rgba(16, 185, 129, 0.14)' },
  { id: 'trabajo', label: 'Trabajo', color: '#F59E0B', bg: 'rgba(245, 158, 11, 0.14)' },
  { id: 'personal', label: 'Personal', color: '#F472B6', bg: 'rgba(244, 114, 182, 0.14)' },
  { id: 'descanso', label: 'Descanso', color: '#94A3B8', bg: 'rgba(148, 163, 184, 0.14)' },
];

function getStudentWorkspace(cs) {
  const sw = cs?.student_workspace && typeof cs.student_workspace === 'object' ? cs.student_workspace : {};
  const intern = sw.internship && typeof sw.internship === 'object' ? sw.internship : {};
  const proWs = sw.professional && typeof sw.professional === 'object' ? sw.professional : {};
  const ec = sw.extracurricular && typeof sw.extracurricular === 'object' ? sw.extracurricular : {};
  const defaultEcCats = [
    { id: 'ec-invest', name: tr('Investigación', 'Research'), max_hours: 60, color: '#38BDF8' },
    { id: 'ec-vol', name: tr('Voluntariado / Extensión', 'Volunteering'), max_hours: 50, color: '#10B981' },
    { id: 'ec-cursos', name: tr('Talleres y Congresos', 'Workshops & Talks'), max_hours: 50, color: '#F59E0B' },
    { id: 'ec-cultura', name: tr('Deportes / Cultura', 'Sports & Culture'), max_hours: 40, color: '#A78BFA' },
  ];
  return {
    mode: sw.mode === 'student' ? 'student' : 'general',
    internship: {
      goal_hours: Number(intern.goal_hours || 200),
      deadline: intern.deadline || '',
      institution: intern.institution || '',
      role_title: intern.role_title || '',
      tutor_default: intern.tutor_default || '',
      logs: Array.isArray(intern.logs) ? intern.logs : [],
      weekly_journal: Array.isArray(intern.weekly_journal) ? intern.weekly_journal : [],
    },
    weekly_schedule: Array.isArray(sw.weekly_schedule) ? sw.weekly_schedule : [],
    directory: Array.isArray(sw.directory) ? sw.directory : [],
    extracurricular: {
      goal_hours: Number(ec.goal_hours || 200),
      categories: Array.isArray(ec.categories) && ec.categories.length > 0 ? ec.categories : defaultEcCats,
      logs: Array.isArray(ec.logs) ? ec.logs : [],
    },
    professional: {
      overtime_logs: Array.isArray(proWs.overtime_logs) ? proWs.overtime_logs : [],
      meetings_log: Array.isArray(proWs.meetings_log) ? proWs.meetings_log : [],
      okrs: Array.isArray(proWs.okrs) ? proWs.okrs : [],
      certifications: Array.isArray(proWs.certifications) ? proWs.certifications : [],
      work_schedule: Array.isArray(proWs.work_schedule) ? proWs.work_schedule : [],
      work_contacts: Array.isArray(proWs.work_contacts) ? proWs.work_contacts : [],
    },
  };
}

function buildAcademicTagChip(tagKey) {
  const meta = ACADEMIC_TAGS[String(tagKey || '').toLowerCase()];
  if (!meta) return null;
  return h(
    'span',
    {
      class: 'tag',
      'data-academic-chip': meta.id,
      style: {
        color: meta.color,
        background: meta.bg,
        borderColor: meta.color,
        fontWeight: '600',
      },
    },
    meta.label
  );
}

function colorIcon(name, size = 14, color = 'currentColor') {
  return h(
    'span',
    {
      style: {
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        color,
        flexShrink: '0',
      },
    },
    iconSvg(name, size)
  );
}

function buildHelpQBtn(title, explanation, formulaOrTip = '') {
  if (title && typeof title === 'object') {
    return buildUnifiedHelpQBtn({
      sectionLabel: tr('Panel de Hoy · Guía rápida', 'Today Panel · Quick guide'),
      ...title,
    });
  }
  return buildUnifiedHelpQBtn({
    title,
    sectionLabel: tr('Panel de Hoy · Guía rápida', 'Today Panel · Quick guide'),
    summary: explanation,
    note: formulaOrTip,
  });
}

const FOCUS_AREA_GUIDE_ENTRIES = [
  {
    key: 'intellect',
    keywords: 'presentacion exposicion estudio leer parcial examen codigo programar analizar investigar matematica resumen',
    whenEs: 'Cuando requiere concentración profunda, estudiar, analizar datos, programar o resolver problemas difíciles.',
    whenEn: 'When the task demands deep focus, studying, analyzing data, coding, or solving tough problems.',
    examplesEs: ['Ensayar exposición o defensa técnica', 'Estudiar capítulo / resolver ejercicios', 'Programar o depurar código'],
    examplesEn: ['Rehearse technical presentation', 'Study chapter / solve exercises', 'Code or debug software'],
  },
  {
    key: 'creativity',
    keywords: 'presentacion diapositivas diseno escribir redactar cuento novela wiki video dibujar musica idea guion',
    whenEs: 'Cuando estás creando contenido nuevo, diseñando diapositivas, redactando en la Wiki/Strata o aprendiendo vocabulario/conceptos.',
    whenEn: 'When creating something new, designing slides, writing in Wiki/Strata, or building core knowledge.',
    examplesEs: ['Armar diapositivas de una presentación', 'Redactar ficha en Wiki o capítulo en Strata', 'Diseñar gráficos, guiones o música'],
    examplesEn: ['Design presentation slides', 'Write Wiki article or Strata chapter', 'Design graphics, scripts, or music'],
  },
  {
    key: 'strategy',
    keywords: 'presentacion planificar organizar proyecto cronograma entrevista reunion objetivo entrega meta semana',
    whenEs: 'Cuando decidís qué hacer, ordenás prioridades, coordinás una entrega o planificás los pasos de un proyecto.',
    whenEn: 'When deciding priorities, scheduling deliverables, organizing a project, or coordinating meetings.',
    examplesEs: ['Definir agenda / estructura de presentación', 'Organizar metas de la semana', 'Preparar entrevista o reunión clave'],
    examplesEn: ['Outline presentation flow & timing', 'Plan weekly priorities', 'Prepare key interview or meeting'],
  },
  {
    key: 'finance',
    keywords: 'pagar factura boleta banco presupuesto inversion dolar ahorro impuesto cuota compra sueldo',
    whenEs: 'Todo lo relacionado con tu dinero: pagar boletas, registrar gastos, revisar inversiones o armar el presupuesto.',
    whenEn: 'Anything involving money: paying bills, logging expenses, reviewing investments, or budgeting.',
    examplesEs: ['Pagar impuestos o servicios del mes', 'Revisar cartera de ahorros / CEDEARs', 'Actualizar presupuesto semanal'],
    examplesEn: ['Pay monthly taxes or bills', 'Review savings / investment portfolio', 'Update weekly budget'],
  },
  {
    key: 'discipline',
    keywords: 'habito rutina ordenar limpiar puntualidad constancia diario checklist cumplir correo tramite',
    whenEs: 'Tareas de constancia diaria, trámites pendientes, orden personal o hábitos que sostenés todos los días.',
    whenEn: 'Daily consistency tasks, errands, tidying up, or everyday habits you maintain.',
    examplesEs: ['Completar rutina diaria / tender la cama', 'Hacer trámites o responder mails pendientes', 'Mantener orden del escritorio / archivos'],
    examplesEn: ['Complete daily routine / habits', 'Handle errands or pending emails', 'Keep workspace & files organized'],
  },
  {
    key: 'vitality',
    keywords: 'gimnasio entrenar correr caminar agua dormir medico salud descanso deporte yoga nutricion',
    whenEs: 'Todo lo que cuida tu cuerpo, energía y salud mental: ejercicio, descanso, hidratación o turnos médicos.',
    whenEn: 'Everything that supports energy, health, and recovery: workouts, sleep, hydration, or checkups.',
    examplesEs: ['Entrenar 45 min / salir a caminar', 'Dormir 8 horas / pausas activas', 'Turno médico o preparar comida saludable'],
    examplesEn: ['Work out 45 min / go for a walk', 'Sleep 8 hours / active breaks', 'Doctor checkup or healthy meal prep'],
  },
];

function openFocusAreaGuideModal() {
  let query = '';
  const searchIn = h('input', {
    type: 'text',
    class: 'text-input focus-guide-search',
    placeholder: tr(
      'Escribí tu tarea para orientarte (ej: presentación, gimnasio, factura, programar…)',
      'Type your task for guidance (e.g. presentation, gym, bill, code…)'
    ),
  });
  const faqBanner = h(
    'div',
    { class: 'focus-guide-banner' },
    h(
      'div',
      { class: 'focus-guide-banner-head' },
      colorIcon('compass', 16, '#38BDF8'),
      h('strong', null, tr('Ejemplo clásico: "¿Dónde anoto una presentación?"', 'Classic example: "Where do I log a presentation?"'))
    ),
    h(
      'div',
      { class: 'focus-guide-banner-rules' },
      h(
        'span',
        { class: 'focus-guide-rule-chip' },
        colorIcon('sparkles', 12, '#A78BFA'),
        tr('Diapositivas o investigar → Conocimiento', 'Slides or research → Knowledge')
      ),
      h(
        'span',
        { class: 'focus-guide-rule-chip' },
        colorIcon('zap', 12, '#38BDF8'),
        tr('Ensayar discurso o técnica → Foco & Análisis', 'Rehearsing speech or Q&A → Focus & Analysis')
      ),
      h(
        'span',
        { class: 'focus-guide-rule-chip' },
        colorIcon('target', 12, '#FBBF24'),
        tr('Orden, tiempos y objetivos → Estrategia', 'Structure, timing & goals → Strategy')
      )
    )
  );
  const cardsWrap = h('div', { class: 'focus-guide-grid' });

  const renderCards = () => {
    clear(cardsWrap);
    const qNorm = query
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    FOCUS_AREA_GUIDE_ENTRIES.forEach((entry) => {
      const theme = getBranchTheme(entry.key);
      const accentColor = theme.inkColor || theme.color || '#38BDF8';
      const liveLabel = term(
        getBranchTheme(entry.key).label,
        getBranchTheme(entry.key).label
      );
      const proLabel = isProMode()
        ? liveLabel
        : `${liveLabel} (${tr(
            { intellect: 'Foco & Análisis', creativity: 'Conocimiento', strategy: 'Estrategia', finance: 'Finanzas', discipline: 'Constancia', vitality: 'Bienestar' }[entry.key],
            { intellect: 'Focus', creativity: 'Knowledge', strategy: 'Strategy', finance: 'Finance', discipline: 'Consistency', vitality: 'Wellbeing' }[entry.key]
          )})`;
      const hay = `${entry.keywords} ${proLabel} ${isEn() ? entry.whenEn : entry.whenEs} ${(isEn() ? entry.examplesEn : entry.examplesEs).join(' ')}`
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
      const matched = Boolean(qNorm) && qNorm.split(/\s+/).every((tok) => hay.includes(tok));
      const dimmed = Boolean(qNorm) && !matched;

      cardsWrap.appendChild(
        h(
          'div',
          {
            class: `focus-guide-card${matched ? ' is-matched' : ''}${dimmed ? ' is-dimmed' : ''}`,
            style: { '--area-accent': accentColor },
          },
          h(
            'div',
            { class: 'focus-guide-card-head' },
            h(
              'span',
              { class: 'focus-guide-card-title', style: { color: accentColor } },
              h('span', { class: 'focus-guide-card-ico', style: { background: `${accentColor}1F`, borderColor: `${accentColor}45` } }, colorIcon(theme.icon || 'target', 15, accentColor)),
              proLabel
            ),
            matched ? h('span', { class: 'tag green' }, tr('Recomendada', 'Recommended')) : null
          ),
          h('p', { class: 'focus-guide-card-desc' }, isEn() ? entry.whenEn : entry.whenEs),
          h(
            'div',
            { class: 'focus-guide-examples' },
            ...(isEn() ? entry.examplesEn : entry.examplesEs).map((ex) =>
              h('span', { class: 'focus-guide-example-pill' }, ex)
            )
          )
        )
      );
    });
  };

  searchIn.addEventListener('input', () => {
    query = searchIn.value;
    renderCards();
  });
  renderCards();

  openModal({
    title: tr('Guía de áreas: ¿Dónde enfocás cada tarea?', 'Area Guide: Where does each task belong?'),
    width: '760px',
    body: h(
      'div',
      { class: 'focus-guide-modal-shell' },
      searchIn,
      faqBanner,
      cardsWrap
    ),
    footer: [
      h('button', { type: 'button', class: 'btn btn-primary', onClick: () => closeModal() }, tr('Entendido', 'Got it')),
    ],
  });
}

let _activeCategory = 'daily';
let _editingTaskId = null;
let _suggestionOffset = 0;
let _suggestionsOpen = false;
let _multiSelectMode = false;
let _selectedAttrFilter = null;
const _selectedTaskIds = new Set();

const DAY_SHORT_ES = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const DAY_SHORT_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const getDayShort = () => (isEn() ? DAY_SHORT_EN : DAY_SHORT_ES);

const FOCUS_PRESETS = Object.freeze([
  { id: '25', label: '25m', labelEn: '25m', minutes: 25, desc: 'Pomodoro', descEn: 'Pomodoro' },
  { id: '50', label: '50m', labelEn: '50m', minutes: 50, desc: 'Profundo', descEn: 'Deep Focus' },
  { id: '15', label: '15m', labelEn: '15m', minutes: 15, desc: 'Ágil', descEn: 'Quick Sprint' },
  { id: 'free', label: 'Libre', labelEn: 'Free', minutes: 0, desc: 'Cronómetro', descEn: 'Stopwatch' },
]);

const FOCUS_STORAGE_KEY = 'aegis_focus_timer_v5';
const HABIT_LOG_STORAGE_KEY = 'aegis_habit_week_log_v1';
const TASK_DUE_DATE_STORAGE_KEY = 'aegis_task_due_dates_v1';

function isIsoDateKey(val) {
  return typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val);
}

function loadTaskDueDateMap() {
  try {
    const raw = window.localStorage.getItem(TASK_DUE_DATE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const clean = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (isIsoDateKey(v)) clean[k] = v;
    }
    return clean;
  } catch (_e) {
    return {};
  }
}

function saveTaskDueDateMap(map) {
  try {
    window.localStorage.setItem(TASK_DUE_DATE_STORAGE_KEY, JSON.stringify(map));
  } catch (_e) {
    // Ignorar en entornos sin storage
  }
}

function getTaskDueDate(task, map = null) {
  if (!task) return '';
  if (isIsoDateKey(task.due_date)) return task.due_date;
  const storeMap = map || loadTaskDueDateMap();
  return isIsoDateKey(storeMap[task.id]) ? storeMap[task.id] : '';
}

function setTaskDueDate(taskId, dateStr) {
  if (!taskId) return;
  const map = loadTaskDueDateMap();
  if (isIsoDateKey(dateStr)) {
    map[taskId] = dateStr;
  } else {
    delete map[taskId];
  }
  saveTaskDueDateMap(map);
}

function loadFocusState() {
  const defaults = {
    presetId: '25',
    durationMs: 25 * 60 * 1000,
    remainingMs: 25 * 60 * 1000,
    elapsedMs: 0,
    running: false,
    lastTickAt: 0,
    taskId: '',
    sessionsDate: '',
    sessionsToday: 0,
  };
  try {
    const raw = window.localStorage.getItem(FOCUS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return defaults;
    const preset = FOCUS_PRESETS.find((p) => p.id === parsed.presetId) || FOCUS_PRESETS[0];
    const durationMs = preset.id === 'free' ? 0 : preset.minutes * 60 * 1000;
    let remainingMs = Number.isFinite(Number(parsed.remainingMs)) ? Math.max(0, Number(parsed.remainingMs)) : durationMs;
    let elapsedMs = Number.isFinite(Number(parsed.elapsedMs)) ? Math.max(0, Number(parsed.elapsedMs)) : 0;
    let running = Boolean(parsed.running);
    const lastTickAt = Number(parsed.lastTickAt) || 0;
    if (running && lastTickAt > 0) {
      const delta = Math.max(0, Date.now() - lastTickAt);
      if (preset.id === 'free') {
        elapsedMs += delta;
      } else {
        remainingMs = Math.max(0, remainingMs - delta);
        if (remainingMs === 0) running = false;
      }
    }
    return {
      presetId: preset.id,
      durationMs,
      remainingMs,
      elapsedMs,
      running,
      lastTickAt: running ? Date.now() : 0,
      taskId: typeof parsed.taskId === 'string' ? parsed.taskId : '',
      sessionsDate: typeof parsed.sessionsDate === 'string' ? parsed.sessionsDate : '',
      sessionsToday: Number.isFinite(Number(parsed.sessionsToday)) ? Math.max(0, Number(parsed.sessionsToday)) : 0,
    };
  } catch (_e) {
    return defaults;
  }
}

const _focusState = loadFocusState();
let _focusIntervalId = null;
let _focusUiHooks = null;

function saveFocusState() {
  try {
    window.localStorage.setItem(FOCUS_STORAGE_KEY, JSON.stringify(_focusState));
  } catch (_e) {
    // Ignorar en entornos sin storage
  }
}

function formatFocusTime(ms) {
  const safeMs = Math.max(0, Number.isFinite(ms) ? ms : 0);
  const totalSec = Math.ceil(safeMs / 1000);
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatStopwatchTime(ms) {
  const safeMs = Math.max(0, Number.isFinite(ms) ? ms : 0);
  const totalSec = Math.floor(safeMs / 1000);
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function loadHabitWeekLog() {
  try {
    const raw = window.localStorage.getItem(HABIT_LOG_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (_e) {
    return {};
  }
}

function saveHabitWeekLog(logMap) {
  try {
    window.localStorage.setItem(HABIT_LOG_STORAGE_KEY, JSON.stringify(logMap));
  } catch (_e) {
    // Ignorar
  }
}

const PRO_ATTR_LABELS = Object.freeze({
  intellect: 'Conocimiento',
  strategy: 'Foco',
  finance: 'Finanzas',
  discipline: 'Ejecución',
  creativity: 'Balance',
  vitality: 'Constancia',
});

const PRO_ATTR_LABELS_EN = Object.freeze({
  intellect: 'Knowledge',
  strategy: 'Focus',
  finance: 'Finance',
  discipline: 'Execution',
  creativity: 'Balance',
  vitality: 'Consistency',
});

const FALLBACK_ATTR_LABELS = Object.freeze({
  intellect: 'Intelecto',
  strategy: 'Estrategia',
  finance: 'Finanzas',
  discipline: 'Disciplina',
  creativity: 'Creatividad',
  vitality: 'Vitalidad',
});

const FALLBACK_ATTR_LABELS_EN = Object.freeze({
  intellect: 'Intellect',
  strategy: 'Strategy',
  finance: 'Finance',
  discipline: 'Discipline',
  creativity: 'Creativity',
  vitality: 'Vitality',
});

const DIFF_LABELS_EN = Object.freeze({
  low: { label: 'Quick Task (~15m)', shortLabel: 'Quick ~15m' },
  medium: { label: 'Standard Task (~45m)', shortLabel: 'Standard ~45m' },
  high: { label: 'Deep Mission (+90m)', shortLabel: 'Deep +90m' },
});

function getDiffLabel(key, isShort = false) {
  const meta = DIFFICULTY_META[key] || DIFFICULTY_META.medium;
  if (isEn()) {
    const enMeta = DIFF_LABELS_EN[key] || DIFF_LABELS_EN.medium;
    return isShort ? enMeta.shortLabel : enMeta.label;
  }
  return isShort ? (meta.shortLabel || meta.label) : meta.label;
}

const RPG_LEVEL_TITLES_EN = Object.freeze({
  1: 'Initiate',
  2: 'Tactical Apprentice',
  3: 'Field Operator',
  4: 'Strategist',
  5: 'Aegis Veteran',
  6: 'Commander',
  7: 'Master Architect',
  8: 'AEGIS Sovereign',
});

function getRpgLevelTitle(rpgStats) {
  if (!rpgStats) return '';
  if (isEn()) return RPG_LEVEL_TITLES_EN[rpgStats.level] || rpgStats.title;
  return rpgStats.title;
}

function getRpgBlockingSummary(rpgStats) {
  if (!rpgStats?.nextTier) return tr('Rango máximo desbloqueado.', 'Maximum rank unlocked.');
  if (!isEn()) {
    return rpgStats.blockingReasons?.length
      ? `Próximo Nv.${rpgStats.nextTier.level}: falta ${rpgStats.blockingReasons.join(' · ')}`
      : `Listo para Nv.${rpgStats.nextTier.level}`;
  }
  const m = rpgStats.metrics || {};
  const next = rpgStats.nextTier;
  const missing = [];
  if (!next.metXp) missing.push(`${Math.max(0, next.xpReq - (m.totalXp || 0)).toLocaleString('en-US')} XP`);
  if (!next.metTasks) missing.push(`${Math.max(0, next.minTasks - (m.completedTasks || 0))} tasks/habits`);
  if (!next.metNodes) missing.push(`${Math.max(0, next.minNodes - (m.completedNodes || 0))} Tree nodes`);
  if (!next.metStreak) missing.push(`${next.minStreak}-day streak (current: ${m.streakCount || 0}d)`);
  return missing.length
    ? `Next Lv.${next.level}: needs ${missing.join(' · ')}`
    : `Ready for Lv.${next.level}`;
}

const FALLBACK_BRANCH_THEMES = Object.freeze({
  intellect: {
    key: 'intellect',
    label: 'Intelecto',
    color: '#38BDF8',
    gradient: 'linear-gradient(135deg, #0284C7 0%, #38BDF8 100%)',
    icon: 'brain',
  },
  strategy: {
    key: 'strategy',
    label: 'Estrategia',
    color: '#FBBF24',
    gradient: 'linear-gradient(135deg, #B45309 0%, #FBBF24 100%)',
    icon: 'crown',
  },
  finance: {
    key: 'finance',
    label: 'Finanzas',
    color: '#34D399',
    gradient: 'linear-gradient(135deg, #047857 0%, #34D399 100%)',
    icon: 'piggy',
  },
  discipline: {
    key: 'discipline',
    label: 'Disciplina',
    color: '#A78BFA',
    gradient: 'linear-gradient(135deg, #6D28D9 0%, #A78BFA 100%)',
    icon: 'flame',
  },
  creativity: {
    key: 'creativity',
    label: 'Creatividad',
    color: '#FB7185',
    gradient: 'linear-gradient(135deg, #BE123C 0%, #FB7185 100%)',
    icon: 'feather',
  },
  vitality: {
    key: 'vitality',
    label: 'Vitalidad',
    color: '#2DD4BF',
    gradient: 'linear-gradient(135deg, #0F766E 0%, #2DD4BF 100%)',
    icon: 'heart',
  },
});

function getOrderedAttrKeys() {
  const merged = [...HEX_ATTR_KEYS];
  for (const key of Object.keys(ATTRIBUTE_LABELS || {})) {
    if (!merged.includes(key)) merged.push(key);
  }
  return merged;
}

function getAttrLabel(key) {
  if (isEn()) {
    if (isProMode()) {
      return PRO_ATTR_LABELS_EN[key] || FALLBACK_ATTR_LABELS_EN[key] || key;
    }
    return FALLBACK_ATTR_LABELS_EN[key] || key;
  }
  if (isProMode()) {
    return PRO_ATTR_LABELS[key] || (ATTRIBUTE_LABELS && ATTRIBUTE_LABELS[key]) || FALLBACK_ATTR_LABELS[key] || key;
  }
  if (key === 'vitality') return 'Vitalidad';
  return (ATTRIBUTE_LABELS && ATTRIBUTE_LABELS[key]) || FALLBACK_ATTR_LABELS[key] || key;
}

const ATTR_TAG_CLASS = Object.freeze({
  intellect: 'tag-cyan',
  strategy: 'tag-amber',
  finance: 'tag-emerald',
  discipline: 'tag-indigo',
  creativity: 'tag-danger',
  vitality: 'tag-emerald',
});

const ATTR_INK_VAR = Object.freeze({
  intellect: 'var(--ink-cyan)',
  strategy: 'var(--ink-amber)',
  finance: 'var(--ink-emerald)',
  discipline: 'var(--ink-indigo)',
  creativity: 'var(--ink-danger)',
  vitality: 'var(--ink-emerald)',
});

function getAttrTagClass(key) {
  return ATTR_TAG_CLASS[key] || 'tag-cyan';
}

function getAttrInkVar(key) {
  return ATTR_INK_VAR[key] || 'var(--ink-cyan)';
}

function getBranchTheme(key) {
  const base = (BRANCH_THEMES && BRANCH_THEMES[key]) || FALLBACK_BRANCH_THEMES[key] || FALLBACK_BRANCH_THEMES.intellect;
  return {
    ...base,
    inkColor: getAttrInkVar(key),
    tagClass: getAttrTagClass(key),
    label: getAttrLabel(key),
  };
}

const ATTR_ICON_MAP = Object.freeze({
  intellect: 'book',
  strategy: 'layers',
  finance: 'wallet',
  discipline: 'flame',
  creativity: 'sparkle',
  vitality: 'heart',
});

function buildSuggestedMissionsPool(cs) {
  const existingTitles = new Set(
    (cs.tasks || []).filter((t) => !t.deleted_at).map((t) => String(t.title || '').toLowerCase())
  );
  const pool = [];

  // 1. Nodos de árbol En Curso o Disponibles
  const camps = (cs.campaigns?.items || []).filter((c) => !c.deleted_at);
  for (const camp of camps) {
    const activeNodes = (camp.nodes || []).filter((n) => !n.deleted_at && !n.completed);
    const byId = new Map(activeNodes.map((n) => [n.id, n]));
    const prioritized = [...activeNodes].sort((a, b) => {
      const aPin = a.pinned_to_day ? 0 : 1;
      const bPin = b.pinned_to_day ? 0 : 1;
      if (aPin !== bPin) return aPin - bPin;
      const aInv = a.status === 'investigating' ? 0 : 1;
      const bInv = b.status === 'investigating' ? 0 : 1;
      return aInv - bInv;
    });
    for (const node of prioritized) {
      const locked = (node.requires || []).some((rid) => {
        const p = byId.get(rid);
        return p && !p.completed;
      });
      if (locked) continue;
      const nextStep = (node.checklist || []).find((c) => !c.done);
      const suggestedTitle = nextStep
        ? `${node.title}: ${nextStep.text}`
        : tr(`Avanzar hito: ${node.title}`, `Advance milestone: ${node.title}`);
      if (!existingTitles.has(suggestedTitle.toLowerCase())) {
        pool.push({
          title: suggestedTitle.slice(0, 180),
          attribute: node.attribute || 'strategy',
          difficulty: 'medium',
          source: node.status === 'investigating'
            ? tr('En curso (Árbol)', 'In progress (Tree)')
            : tr('Disponible (Árbol)', 'Available (Tree)'),
        });
      }
    }
  }

  // 2. Sugerencias financieras accionables (vencimientos, seguros por vencer, Despensa Por reponer y Cierre del mes)
  const todayStr = localDateKey();
  const currentYm = todayStr.slice(0, 7);
  const todayDay = Math.max(1, parseInt(todayStr.slice(8, 10), 10) || 1);
  const nowMs = Date.now();
  const daysUntilIso = (isoStr) => {
    if (!isoStr || typeof isoStr !== 'string') return null;
    const ms = Date.parse(`${isoStr.slice(0, 10)}T12:00:00`);
    if (!Number.isFinite(ms)) return null;
    return Math.round((ms - nowMs) / 86400000);
  };

  // 2a. Obligaciones / tarjetas / servicios por vencer (<= 7 días o vencidos)
  for (const ob of cs.treasury?.obligations || []) {
    if (!ob || ob.status === 'paid') continue;
    const dueDay = Number(ob.due_day || 0);
    const diff = dueDay > 0 ? dueDay - todayDay : null;
    if (diff === null || diff <= 7) {
      const title = tr(`Pagar vencimiento: ${ob.name}`, `Pay upcoming bill: ${ob.name}`);
      if (!existingTitles.has(title.toLowerCase())) {
        pool.push({
          title: title.slice(0, 180),
          attribute: 'finance',
          difficulty: 'low',
          source: diff !== null && diff < 0 ? tr('Finanzas · Vencido', 'Finance · Overdue') : tr('Finanzas · Vencimiento', 'Finance · Due soon'),
          isFinanceAction: true,
        });
      }
    }
  }

  // 2b. Pólizas de seguro de Bienes Durables próximas a vencer (<= 30 días)
  const stockItems = Array.isArray(cs.treasury?.stock_inventory?.items) ? cs.treasury.stock_inventory.items : [];
  for (const it of stockItems) {
    if (!it || (it.status && it.status !== 'active')) continue;
    if (it.kind === 'durable' && it.insurance?.enabled && it.insurance?.expires_at) {
      const dLeft = daysUntilIso(it.insurance.expires_at);
      if (dLeft !== null && dLeft <= 30) {
        const title = tr(
          `Renovar seguro: ${it.name}${it.insurance.insurer ? ` (${it.insurance.insurer})` : ''}`,
          `Renew insurance: ${it.name}`
        );
        if (!existingTitles.has(title.toLowerCase())) {
          pool.push({
            title: title.slice(0, 180),
            attribute: 'finance',
            difficulty: 'low',
            source: tr(`Seguro vence en ${Math.max(0, dLeft)}d`, `Policy due in ${Math.max(0, dLeft)}d`),
            isFinanceAction: true,
          });
        }
      }
    }
    // 2c. Ítems críticos en "Por reponer" de Despensa
    if ((it.kind || 'consumable') === 'consumable') {
      const isLow =
        it.mode === 'percent'
          ? Number(it.remaining_pct ?? 100) <= Number(it.min_threshold ?? 20)
          : Number(it.remaining_qty ?? 0) <= Number(it.min_threshold ?? 1);
      if (isLow) {
        const title = tr(`Reponer en Despensa: ${it.name}`, `Restock Pantry: ${it.name}`);
        if (!existingTitles.has(title.toLowerCase())) {
          pool.push({
            title: title.slice(0, 180),
            attribute: 'finance',
            difficulty: 'low',
            source: tr('Despensa · Por reponer', 'Pantry · Low stock'),
            isFinanceAction: true,
          });
        }
      }
    }
  }

  // 2d. Pagos o movimientos fijos pendientes del mes
  const allTx = (cs.treasury?.transactions || []).filter((t) => !t.deleted_at);
  for (const rec of cs.treasury?.recurring_items || []) {
    const logged = allTx.some(
      (t) =>
        String(t.date || '').startsWith(currentYm) &&
        String(t.concept || '').toLowerCase().includes(String(rec.title || '').toLowerCase())
    );
    if (!logged) {
      const title = tr(`Registrar fijo mensual: ${rec.title}`, `Log monthly recurring: ${rec.title}`);
      if (!existingTitles.has(title.toLowerCase())) {
        pool.push({
          title: title.slice(0, 180),
          attribute: 'finance',
          difficulty: 'low',
          source: tr('Finanzas fijas', 'Recurring finance'),
          isFinanceAction: true,
        });
      }
    }
  }

  // 2e. Recordatorio de Cierre del Mes (últimos 4 días o primeros 3 días del mes, o si hay movimientos este mes)
  const monthCloseTitle = tr(`Realizar cierre mensual (${currentYm}) en Finanzas`, `Run monthly close (${currentYm}) in Finances`);
  if ((todayDay >= 25 || todayDay <= 3 || allTx.some((t) => String(t.date || '').startsWith(currentYm))) && !existingTitles.has(monthCloseTitle.toLowerCase())) {
    pool.push({
      title: monthCloseTitle,
      attribute: 'finance',
      difficulty: 'low',
      source: tr('Finanzas · Cierre mensual', 'Finance · Month close'),
      isFinanceAction: true,
    });
  }

  // 3. Wikis con pocas fichas
  const dbs = (cs.codex?.databases || []).filter((d) => !d.deleted_at);
  const ents = (cs.codex?.entities || []).filter((e) => !e.deleted_at);
  for (const db of dbs) {
    const count = ents.filter((e) => e.database_id === db.id).length;
    if (count < 5) {
      const title = tr(`Documentar nueva ficha en ${db.name}`, `Document new entry in ${db.name}`);
      if (!existingTitles.has(title.toLowerCase())) {
        pool.push({
          title: title.slice(0, 180),
          attribute: 'intellect',
          difficulty: 'low',
          source: 'Codex Wiki',
        });
      }
    }
  }

  // 4. Respaldo práctico si todo está al día (cubre las 6 ramas)
  const fallbackPool = [
    {
      title: tr('Cierre diario de movimientos y saldo real', 'Daily closing of transactions and real balance'),
      attribute: 'finance',
      difficulty: 'low',
      source: tr('Hábito clave', 'Key habit'),
    },
    {
      title: tr('Revisar progreso semanal de hitos activos', 'Review weekly progress of active milestones'),
      attribute: 'strategy',
      difficulty: 'low',
      source: tr('Planificación', 'Planning'),
    },
    {
      title: tr('Lectura o práctica de estudio focalizado (25m)', 'Focused study reading or practice (25m)'),
      attribute: 'intellect',
      difficulty: 'medium',
      source: tr('Formación', 'Learning'),
    },
    {
      title: tr('Pausa activa, hidratación o caminata de 20m', 'Active break, hydration, or 20m walk'),
      attribute: 'vitality',
      difficulty: 'low',
      source: tr('Vitalidad / Constancia', 'Vitality / Consistency'),
    },
    {
      title: tr('Rutina de orden y constancia personal (15m)', 'Personal order and consistency routine (15m)'),
      attribute: 'discipline',
      difficulty: 'low',
      source: tr('Disciplina', 'Discipline'),
    },
    {
      title: tr('Redactar o conectar una nota creativa en el Códice', 'Write or link a creative note in Codex'),
      attribute: 'creativity',
      difficulty: 'low',
      source: tr('Creatividad', 'Creativity'),
    },
  ];
  for (const fb of fallbackPool) {
    if (!existingTitles.has(fb.title.toLowerCase())) pool.push(fb);
  }
  return pool;
}

export function localDateKey(dateObj = new Date()) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function greetingForHour(hour = new Date().getHours()) {
  if (hour < 12) return tr('Buenos días', 'Good morning');
  if (hour < 19) return tr('Buenas tardes', 'Good afternoon');
  return tr('Buenas noches', 'Good evening');
}

export function buildStreakWeekNodes(streak) {
  const history = (streak && streak.history) || {};
  const nodes = [];
  const today = new Date();
  const dayShort = getDayShort();

  for (let offset = -6; offset <= 0; offset += 1) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
    const key = localDateKey(d);
    const status = history[key] || 'pending';
    const dayLbl = dayShort[d.getDay()];
    const dayNum = String(d.getDate());

    let inner = dayNum;
    if (status === 'done') inner = iconSvg('check', 11);
    else if (status === 'shield') inner = iconSvg('shield', 11);
    else if (status === 'missed') inner = '×';

    nodes.push(
      h(
        'div',
        {
          class: 'streak-day-col',
          title: `${key} · ${status}`,
        },
        h('div', { class: `streak-dot ${status}` }, inner),
        h('span', { class: 'streak-day-name' }, offset === 0 ? tr('Hoy', 'Today') : dayLbl)
      )
    );
  }
  return nodes;
}

function buildCompactStreakStrip(streak) {
  const history = (streak && streak.history) || {};
  const today = new Date();
  const chips = [];
  const dayShort = getDayShort();

  for (let offset = -6; offset <= 0; offset += 1) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
    const key = localDateKey(d);
    const status = history[key] || 'pending';
    const isToday = offset === 0;
    const isDone = status === 'done' || status === 'shield';
    const dayLbl = isToday ? tr('Hoy', 'Today') : dayShort[d.getDay()];

    chips.push(
      h(
        'div',
        {
          class: `streak-day-col compact${isDone ? ' done' : ''}`,
          title: `${key} · ${status === 'done' ? tr('Cumplido', 'Completed') : status === 'shield' ? tr('Protegido', 'Shielded') : status}`,
          style: {
            display: 'inline-flex',
            alignItems: 'center',
            gap: '3px',
            padding: '2px 6px',
            borderRadius: '999px',
            background: isDone
              ? 'rgba(52, 211, 153, 0.14)'
              : isToday
                ? 'rgba(56, 189, 248, 0.12)'
                : 'var(--bg-surface)',
            border: isDone
              ? '1px solid rgba(52, 211, 153, 0.32)'
              : isToday
                ? '1px solid rgba(56, 189, 248, 0.30)'
                : '1px solid var(--border-hairline)',
          },
        },
        h(
          'span',
          { style: { fontSize: '10px', color: isToday ? 'var(--text-primary)' : 'var(--text-secondary)', fontWeight: '600' } },
          dayLbl
        ),
        h(
          'span',
          { style: { color: isDone ? 'var(--accent-emerald, #10B981)' : status === 'missed' ? 'var(--accent-danger, #EF4444)' : 'var(--text-muted)', display: 'inline-flex' } },
          iconSvg(status === 'shield' ? 'shield' : isDone ? 'check' : 'flame', 10)
        )
      )
    );
  }

  return h('div', { style: { display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap' } }, ...chips);
}

export function openTaskModal(existingTask = null, defaultCategory = null, defaultAttribute = null, defaultDueDate = null) {
  const pro = isProMode();
  const isEdit = Boolean(existingTask);
  const initialCat = isEdit ? existingTask.category : defaultCategory || _activeCategory;
  const initialAttr = isEdit
    ? existingTask.attribute || 'discipline'
    : defaultAttribute && getOrderedAttrKeys().includes(defaultAttribute)
      ? defaultAttribute
      : 'discipline';
  const initialDueDate = isEdit
    ? getTaskDueDate(existingTask)
    : isIsoDateKey(defaultDueDate)
      ? defaultDueDate
      : document.querySelector('.growth-cal-shell') && isIsoDateKey(_calSelectedDate)
        ? _calSelectedDate
        : '';
  let selectedDiff = isEdit ? existingTask.difficulty || 'medium' : 'medium';

  const inTitle = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '200',
    placeholder: tr('Ej. Revisar arquitectura del módulo principal', 'e.g. Review core module architecture'),
    value: isEdit ? existingTask.title : '',
  });

  const selCat = h(
    'select',
    { class: 'select', disabled: isEdit },
    h('option', { value: 'daily', selected: initialCat === 'daily' }, term(tr('Objetivo de hoy (Diario)', 'Today goal (Daily)'), tr('Tarea de hoy (Diaria)', 'Today task (Daily)'))),
    h('option', { value: 'weekly', selected: initialCat === 'weekly' }, term(tr('Prioridad semanal', 'Weekly priority'), tr('Objetivo semanal', 'Weekly goal'))),
    h('option', { value: 'habit', selected: initialCat === 'habit' }, tr('Hábito continuo', 'Continuous habit'))
  );

  const selAttr = h(
    'select',
    { class: 'select' },
    ...getOrderedAttrKeys().map((key) =>
      h('option', { value: key, selected: initialAttr === key }, getAttrLabel(key))
    )
  );

  const chkUrgent = h('input', {
    type: 'checkbox',
    'data-task-urgent': '1',
    checked: Boolean(isEdit && existingTask.urgent),
  });
  const chkImportant = h('input', {
    type: 'checkbox',
    'data-task-important': '1',
    checked: Boolean(isEdit && existingTask.important),
  });
  const selAcademicTag = h(
    'select',
    { class: 'select', 'data-task-academic-tag': '1' },
    h('option', { value: '', selected: !(isEdit && existingTask.academic_tag) }, tr('Sin etiqueta académica', 'No academic tag')),
    ...Object.values(ACADEMIC_TAGS).map((tag) =>
      h('option', { value: tag.id, selected: isEdit && existingTask.academic_tag === tag.id }, tag.label)
    )
  );

  let draftDueDate = isIsoDateKey(initialDueDate) ? initialDueDate : '';
  let draftDueTime = typeof existingTask?.due_time === 'string' && /^\d{2}:\d{2}$/.test(existingTask.due_time) ? existingTask.due_time : '';
  const inDueDate = h('input', {
    type: 'date',
    class: 'input mono',
    value: draftDueDate,
    'aria-label': tr('Fecha programada en calendario', 'Scheduled calendar date'),
  });
  if (draftDueDate) {
    inDueDate.defaultValue = draftDueDate;
    inDueDate.value = draftDueDate;
  }
  const syncDueInput = () => {
    const v = String(inDueDate.value || '').trim();
    if (isIsoDateKey(v)) {
      draftDueDate = v;
    } else if (v === '') {
      draftDueDate = '';
    }
  };
  inDueDate.addEventListener('input', syncDueInput);
  inDueDate.addEventListener('change', syncDueInput);

  const inDueTime = h('input', {
    type: 'time',
    class: 'input mono',
    value: draftDueTime,
    'aria-label': tr('Hora de bloque (opcional)', 'Time block (optional)'),
  });
  const syncDueTime = () => {
    const v = String(inDueTime.value || '').trim();
    draftDueTime = /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : '';
  };
  inDueTime.addEventListener('input', syncDueTime);
  inDueTime.addEventListener('change', syncDueTime);

  const dueDateRow = h(
    'div',
    { style: { display: 'grid', gridTemplateColumns: '1fr 120px auto auto', gap: '6px', alignItems: 'center' } },
    inDueDate,
    inDueTime,
    h(
      'button',
      {
        type: 'button',
        class: 'btn btn-sm btn-ghost',
        title: tr('Asignar a hoy', 'Set to today'),
        onClick: () => {
          const tk = localDateKey();
          draftDueDate = tk;
          inDueDate.value = tk;
        },
      },
      tr('Hoy', 'Today')
    ),
    h(
      'button',
      {
        type: 'button',
        class: 'btn btn-sm btn-ghost',
        title: tr('Quitar fecha y hora programada', 'Clear scheduled date & time'),
        onClick: () => {
          draftDueDate = '';
          draftDueTime = '';
          inDueDate.value = '';
          inDueTime.value = '';
        },
      },
      tr('Limpiar', 'Clear')
    )
  );

  let draftSubtasks = Array.isArray(existingTask?.subtasks) && existingTask.subtasks.length > 0
    ? existingTask.subtasks.map((s) => ({ ...s }))
    : [
        { id: `sub-${Date.now()}-1`, text: '', done: false },
        { id: `sub-${Date.now()}-2`, text: '', done: false },
      ];

  const tierGrid = h('div', { class: 'effort-tier-grid' });
  const subSection = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } });
  const subList = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } });
  const subCounterHint = h('span', { class: 'sub-hint' }, '');

  const computeRpgLockedDiff = () => {
    const cnt = draftSubtasks.filter((x) => String(x.text || '').trim().length > 0).length;
    if (selCat.value === 'habit') return 'low';
    if (cnt >= 2) return 'high';
    return 'medium';
  };
  if (!pro) {
    selectedDiff = computeRpgLockedDiff();
  }

  const highReqHint = (cnt) =>
    term(
      tr(
        `Dedicación profunda (+90m) requiere al menos 2 sub-pasos verificables (${cnt}/2 completos).`,
        `Deep focus (+90m) requires at least 2 verifiable sub-steps (${cnt}/2 filled).`
      ),
      tr(
        `Regla automática: con ${cnt}/2 sub-pasos completos pasa de +35 XP (Estándar) a +75 XP (Compleja).`,
        `Auto rule: with ${cnt}/2 sub-steps filled, reward upgrades from +35 XP (Standard) to +75 XP (Deep).`
      )
    );

  const renderSubtasks = () => {
    clear(subList);
    if (!pro) {
      selectedDiff = computeRpgLockedDiff();
    }
    const filledCount = draftSubtasks.filter((s) => String(s.text || '').trim().length > 0).length;
    subCounterHint.textContent =
      selectedDiff === 'high'
        ? highReqHint(filledCount)
        : !pro && selCat.value !== 'habit'
          ? tr(
              `Opcional: completá ≥2 sub-pasos para desbloquear +75 XP (${filledCount}/2).`,
              `Optional: add ≥2 sub-steps to unlock +75 XP (${filledCount}/2).`
            )
          : tr('Sub-pasos opcionales para dividir el avance.', 'Optional sub-steps to break down progress.');
    subCounterHint.style.color = selectedDiff === 'high' && filledCount < 2 ? 'var(--ink-amber)' : 'var(--text-muted)';

    draftSubtasks.forEach((st, idx) => {
      const inp = h('input', {
        type: 'text',
        class: 'input',
        maxlength: '180',
        value: st.text,
        placeholder: tr(`Sub-paso ${idx + 1}…`, `Sub-step ${idx + 1}…`),
      });
      inp.addEventListener('input', () => {
        st.text = inp.value;
        const cnt = draftSubtasks.filter((x) => String(x.text || '').trim().length > 0).length;
        if (!pro) {
          selectedDiff = computeRpgLockedDiff();
          renderTiers();
        }
        if (selectedDiff === 'high') {
          subCounterHint.textContent = highReqHint(cnt);
          subCounterHint.style.color = cnt < 2 ? 'var(--ink-amber)' : 'var(--ink-emerald)';
        } else if (!pro && selCat.value !== 'habit') {
          subCounterHint.textContent = tr(
            `Opcional: completá ≥2 sub-pasos para desbloquear +75 XP (${cnt}/2).`,
            `Optional: add ≥2 sub-steps to unlock +75 XP (${cnt}/2).`
          );
          subCounterHint.style.color = 'var(--text-muted)';
        }
      });
      subList.appendChild(
        h(
          'div',
          { style: { display: 'grid', gridTemplateColumns: '1fr auto', gap: '6px', alignItems: 'center' } },
          inp,
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost btn-icon btn-sm',
              title: tr('Quitar sub-paso', 'Remove sub-step'),
              onClick: () => {
                draftSubtasks = draftSubtasks.filter((_, i) => i !== idx);
                renderSubtasks();
                if (!pro) renderTiers();
              },
            },
            iconSvg('trash', 13)
          )
        )
      );
    });
  };

  const PRO_EFFORT_HINTS = {
    low: tr('Bloque corto (~15-30 min)', 'Short block (~15-30 min)'),
    medium: tr('Bloque medio (~45-60 min)', 'Medium block (~45-60 min)'),
    high: tr('Trabajo profundo (+90 min)', 'Deep work (+90 min)'),
  };

  const renderTiers = () => {
    clear(tierGrid);
    if (!pro) {
      selectedDiff = computeRpgLockedDiff();
      const meta = DIFFICULTY_META[selectedDiff] || DIFFICULTY_META.medium;
      const reason =
        selectedDiff === 'low'
          ? tr('Regla fija RPG: Hábito continuo = +15 XP.', 'Fixed RPG rule: Continuous habit = +15 XP.')
          : selectedDiff === 'high'
            ? tr('Regla fija RPG: Misión con ≥2 sub-pasos verificables = +75 XP.', 'Fixed RPG rule: Mission with ≥2 verifiable sub-steps = +75 XP.')
            : tr('Regla fija RPG: Tarea estándar (0–1 sub-paso) = +35 XP.', 'Fixed RPG rule: Standard task (0–1 sub-step) = +35 XP.');
      tierGrid.appendChild(
        h(
          'div',
          { class: 'rpg-fixed-rule-box', style: { gridColumn: '1 / -1' } },
          h(
            'div',
            { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
            h(
              'div',
              { style: { display: 'inline-flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
              h('strong', { style: { color: 'var(--text-primary)' } }, `${getDiffLabel(selectedDiff)} · +${meta.xp} XP · +${meta.credits} CR`),
              buildHelpQBtn(
                tr('¿Qué son los puntos XP y Créditos en Modo RPG?', 'What are XP & Credits in RPG Mode?'),
                tr(
                  'En Modo RPG tus tareas reales funcionan como misiones: al completar un hábito o tarea ganas experiencia (XP) para subir de nivel y Créditos (CR) para canjear en tu Tienda de Recompensas.',
                  'In RPG Mode your real tasks act as quests: completing a habit or task awards Experience (XP) to level up and Credits (CR) to redeem in your Reward Shop.'
                ),
                tr(
                  'El sistema asigna puntos fijos según esfuerzo (hábito diario +15 XP, tarea estándar +35 XP, tarea con varios pasos +75 XP). Los Créditos son simbólicos y no afectan tu dinero real en Finanzas.',
                  'Points scale automatically by effort (daily habit +15 XP, regular task +35 XP, multi-step task +75 XP). Credits are purely motivational and never touch real Finance balances.'
                )
              )
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'btn btn-xs btn-ghost',
                onClick: () => window.__aegisOpenRpgLevelsModal?.(),
              },
              tr('Ver tabla de niveles', 'View level table')
            )
          ),
          h('span', { class: 'sub-hint' }, reason)
        )
      );
      return;
    }
    const tierOrder = ['low', 'medium', 'high'];
    for (const key of tierOrder) {
      const active = selectedDiff === key;
      tierGrid.appendChild(
        h(
          'button',
          {
            type: 'button',
            class: `effort-tier-card${active ? ' active' : ''}`,
            onClick: () => {
              selectedDiff = key;
              if (key === 'high' && draftSubtasks.length < 2) {
                while (draftSubtasks.length < 2) {
                  draftSubtasks.push({ id: `sub-${Date.now()}-${draftSubtasks.length + 1}`, text: '', done: false });
                }
              }
              renderTiers();
              renderSubtasks();
            },
          },
          h('strong', { style: { fontSize: '12.5px', color: 'var(--text-primary)' } }, getDiffLabel(key)),
          h('span', { class: 'sub-hint' }, PRO_EFFORT_HINTS[key] || getDiffLabel(key)),
          key === 'high' ? h('span', { style: { fontSize: '10px', color: 'var(--ink-amber)' } }, tr('Exige ≥2 sub-pasos', 'Requires ≥2 sub-steps')) : null
        )
      );
    }
  };
  selCat.addEventListener('change', () => {
    if (!pro) {
      selectedDiff = computeRpgLockedDiff();
      renderTiers();
      renderSubtasks();
    }
  });
  renderTiers();
  renderSubtasks();

  subSection.append(
    h(
      'div',
      { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' } },
      h('span', { class: 'inspector-label' }, tr('Checklist de Sub-pasos', 'Sub-steps Checklist')),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-sm',
          onClick: () => {
            draftSubtasks.push({ id: `sub-${Date.now().toString(36)}-${draftSubtasks.length}`, text: '', done: false });
            renderSubtasks();
          },
        },
        iconSvg('plus', 12),
        tr('Añadir paso', 'Add step')
      )
    ),
    subCounterHint,
    subList
  );

  const submit = async () => {
    const title = inTitle.value.trim();
    if (!title) {
      showToast(term(tr('Escribe un título para el objetivo.', 'Enter a title for the goal.'), tr('Escribe un título para la tarea.', 'Enter a title for the task.')), 'error');
      return;
    }
    const cleanSubs = draftSubtasks
      .map((s, idx) => ({ id: s.id || `sub-${idx + 1}`, text: String(s.text || '').trim(), done: Boolean(s.done) }))
      .filter((s) => s.text.length > 0);
    if (selectedDiff === 'high' && cleanSubs.length < 2) {
      showToast(
        term(
          tr('Los objetivos profundos (+90m) requieren al menos 2 sub-pasos completables.', 'Deep goals (+90m) require at least 2 completable sub-steps.'),
          tr('Las misiones profundas (+90m) requieren al menos 2 sub-pasos completables.', 'Deep missions (+90m) require at least 2 completable sub-steps.')
        ),
        'error'
      );
      return;
    }
    const rawInputDue = String(inDueDate.value || '').trim();
    const dueVal = isIsoDateKey(rawInputDue)
      ? rawInputDue
      : rawInputDue === '' && draftDueDate === ''
        ? ''
        : isIsoDateKey(draftDueDate)
          ? draftDueDate
          : '';
  const rawInputTime = String(inDueTime.value || '').trim();
    const dueTimeVal = /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(rawInputTime)
      ? rawInputTime
      : rawInputTime === '' && draftDueTime === ''
        ? ''
        : draftDueTime;
    const effCat = isEdit ? existingTask.category : selCat.value;
    const autoTriggerPayload =
      effCat === 'habit' && chkAutoTrig.checked
        ? {
            enabled: true,
            source: selTrigSource.value,
            category: selTrigSource.value === 'entertainment' ? selTrigCat.value : '',
            threshold: Math.max(1, Number.parseInt(inTrigThreshold.value, 10) || 1),
          }
        : effCat === 'habit'
          ? null
          : undefined;
    try {
      if (isEdit) {
        const prevDue = getTaskDueDate(existingTask);
        setTaskDueDate(existingTask.id, dueVal);
        try {
          await dispatchAction('task.update', {
            id: existingTask.id,
            title,
            difficulty: selectedDiff,
            attribute: selAttr.value,
            due_date: dueVal || null,
            due_time: dueTimeVal || null,
            urgent: Boolean(chkUrgent.checked),
            important: Boolean(chkImportant.checked),
            academic_tag: selAcademicTag.value || null,
            subtasks: cleanSubs,
            ...(autoTriggerPayload !== undefined ? { auto_trigger: autoTriggerPayload } : {}),
          });
        } catch (updateErr) {
          setTaskDueDate(existingTask.id, prevDue);
          throw updateErr;
        }
        if (dueVal) {
          const dp = parseIsoDateParts(dueVal);
          if (dp) {
            _calYear = dp.year;
            _calMonth = dp.monthIndex;
            _calSelectedDate = dueVal;
          }
        }
        showToast(term(tr('Objetivo actualizado.', 'Goal updated.'), tr('Tarea actualizada.', 'Task updated.')), 'success', { durationMs: 2000 });
      } else {
        _activeCategory = selCat.value;
        if (dueVal) {
          const dp = parseIsoDateParts(dueVal);
          if (dp) {
            _calYear = dp.year;
            _calMonth = dp.monthIndex;
            _calSelectedDate = dueVal;
          }
        }
        const res = await dispatchAction('task.create', {
          title,
          category: selCat.value,
          difficulty: selectedDiff,
          attribute: selAttr.value,
          due_date: dueVal || null,
          due_time: dueTimeVal || null,
          urgent: Boolean(chkUrgent.checked),
          important: Boolean(chkImportant.checked),
          academic_tag: selAcademicTag.value || null,
          subtasks: cleanSubs,
          ...(autoTriggerPayload !== undefined ? { auto_trigger: autoTriggerPayload } : {}),
        });
        const createdId =
          res?.task?.id ||
          [...(store.commandState?.tasks || [])]
            .reverse()
            .find((t) => !t.deleted_at && t.title === title && t.category === selCat.value)?.id;
        if (createdId && dueVal) {
          setTaskDueDate(createdId, dueVal);
          bus.emit('state.updated', { action: 'task.schedule' });
        }
        showToast(term(tr('Objetivo añadido.', 'Goal added.'), tr('Tarea añadida.', 'Task added.')), 'success', { durationMs: 2000 });
      }
      closeModal();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  // Disparador automático opcional para Hábitos (Entretenimiento / Enfoque Pomodoro / Strata Studio)
  const existingTrig = existingTask?.auto_trigger && typeof existingTask.auto_trigger === 'object' ? existingTask.auto_trigger : null;
  const chkAutoTrig = h('input', {
    type: 'checkbox',
    checked: existingTrig?.enabled ? 'checked' : undefined,
    'data-habit-auto-trigger-enabled': '1',
  });
  chkAutoTrig.checked = Boolean(existingTrig?.enabled);
  const selTrigSource = h(
    'select',
    { class: 'input', 'data-habit-auto-trigger-source': '1' },
    h('option', { value: 'entertainment' }, tr('Entretenimiento (+1 progreso / completar obra)', 'Entertainment (+1 progress / complete)')),
    h('option', { value: 'pomodoro' }, tr('Enfoque / Pomodoro (minutos en el día)', 'Focus / Pomodoro (daily minutes)')),
    h('option', { value: 'strata' }, tr('Strata Studio (palabras escritas en el día)', 'Strata Studio (daily words)'))
  );
  selTrigSource.value = existingTrig?.source || 'entertainment';
  const selTrigCat = h(
    'select',
    { class: 'input', 'data-habit-auto-trigger-cat': '1' },
    h('option', { value: '' }, tr('Cualquier categoría', 'Any category')),
    h('option', { value: 'book' }, tr('Libros', 'Books')),
    h('option', { value: 'series' }, tr('Series', 'Series')),
    h('option', { value: 'movie' }, tr('Películas', 'Movies')),
    h('option', { value: 'anime' }, tr('Anime', 'Anime')),
    h('option', { value: 'manga' }, tr('Manga', 'Manga')),
    h('option', { value: 'game' }, tr('Videojuegos', 'Video games'))
  );
  selTrigCat.value = existingTrig?.category || '';
  const inTrigThreshold = h('input', {
    type: 'number',
    class: 'input mono',
    min: '1',
    max: '100000',
    value: String(existingTrig?.threshold || (selTrigSource.value === 'pomodoro' ? 25 : selTrigSource.value === 'strata' ? 300 : 1)),
    'data-habit-auto-trigger-threshold': '1',
  });
  const trigCatWrap = h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Categoría Entretenimiento', 'Entertainment category')), selTrigCat);
  const syncTrigFields = () => {
    trigCatWrap.style.display = selTrigSource.value === 'entertainment' ? '' : 'none';
  };
  selTrigSource.addEventListener('change', () => {
    syncTrigFields();
    if (!existingTrig) {
      inTrigThreshold.value = selTrigSource.value === 'pomodoro' ? '25' : selTrigSource.value === 'strata' ? '300' : '1';
    }
  });
  syncTrigFields();
  const autoTriggerBox = h(
    'details',
    {
      class: 'apex-advanced-accordion',
      open: existingTrig?.enabled ? true : undefined,
      'data-habit-auto-trigger-box': '1',
      style: { display: (isEdit ? existingTask.category : selCat.value) === 'habit' ? '' : 'none' },
    },
    h(
      'summary',
      null,
      h('span', null, tr('Hábito alimentado automáticamente (Opcional)', 'Auto-fed Habit Trigger (Optional)')),
      h('span', { class: 'apex-advanced-badge' }, existingTrig?.enabled ? tr('Activo', 'On') : tr('Auto', 'Auto'))
    ),
    h(
      'div',
      { class: 'apex-advanced-body', style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
      h(
        'label',
        { style: { display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', cursor: 'pointer' } },
        chkAutoTrig,
        tr('Tildar este hábito hoy automáticamente al cumplir la meta', 'Auto-check this habit today when trigger threshold is met')
      ),
      h(
        'div',
        { class: 'apex-form-grid-2' },
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Disparador', 'Trigger source')), selTrigSource),
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Meta mínima (1 / mins / palabras)', 'Minimum threshold')), inTrigThreshold),
        trigCatWrap
      )
    )
  );
  selCat.addEventListener('change', () => {
    autoTriggerBox.style.display = selCat.value === 'habit' ? '' : 'none';
  });

  inTitle.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submit();
    }
  });

  openModal({
    title: isEdit ? term(tr('Editar objetivo', 'Edit goal'), tr('Editar misión', 'Edit mission')) : term(tr('Nuevo objetivo', 'New goal'), tr('Nueva misión', 'New mission')),
    width: '600px',
    body: h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Título / Descripción', 'Title / Description')), inTitle),
      h(
        'div',
        { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' } },
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Frecuencia', 'Frequency')), selCat),
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, term(tr('Área de Foco', 'Focus Area'), tr('Atributo', 'Attribute'))), selAttr)
      ),
      h('div', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Fecha programada (opcional)', 'Scheduled date (optional)')), dueDateRow),
      h(
        'div',
        { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', alignItems: 'end' } },
        h(
          'div',
          { style: { display: 'flex', gap: '12px', alignItems: 'center', minHeight: '36px', padding: '0 8px', borderRadius: '8px', border: '1px solid var(--border-subtle)' } },
          h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12.5px', cursor: 'pointer' } }, chkUrgent, tr('Urgente', 'Urgent')),
          h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12.5px', cursor: 'pointer' } }, chkImportant, tr('Importante', 'Important'))
        ),
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Etiqueta académica', 'Academic tag')), selAcademicTag)
      ),
      h('div', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, term(tr('Nivel de Dedicación', 'Effort Level'), tr('Escala de Esfuerzo Regulada', 'Regulated Effort Scale'))), tierGrid),
      autoTriggerBox,
      subSection
    ),
    footer: [
      h('button', { type: 'button', class: 'btn', onClick: () => closeModal() }, tr('Cancelar', 'Cancel')),
      h('button', { type: 'button', class: 'btn btn-primary', onClick: submit }, isEdit ? tr('Guardar', 'Save') : term(tr('Crear objetivo', 'Create goal'), tr('Crear misión', 'Create mission'))),
    ],
  });
}

const FOCUS_RING_RADIUS = 50;
const FOCUS_RING_CIRC = 2 * Math.PI * FOCUS_RING_RADIUS;

function ensureTodayFocusSessions() {
  const todayKey = localDateKey();
  if (_focusState.sessionsDate !== todayKey) {
    _focusState.sessionsDate = todayKey;
    _focusState.sessionsToday = 0;
  }
}

function syncFocusUiHooks() {
  if (!_focusUiHooks || !_focusUiHooks.readoutEl?.isConnected) return;
  const {
    cardEl,
    readoutEl,
    subLabelEl,
    ringProgressEl,
    playBtn,
    sessionsPillEl,
    completeTaskBtn,
  } = _focusUiHooks;

  const isFree = _focusState.presetId === 'free';
  const timeStr = isFree
    ? formatStopwatchTime(_focusState.elapsedMs)
    : formatFocusTime(_focusState.remainingMs);
  readoutEl.textContent = timeStr;

  let frac = 1;
  if (isFree) {
    frac = (_focusState.elapsedMs % 60000) / 60000;
  } else if (_focusState.durationMs > 0) {
    frac = Math.max(0, Math.min(1, _focusState.remainingMs / _focusState.durationMs));
  }
  const offset = FOCUS_RING_CIRC * (1 - frac);
  ringProgressEl.style.strokeDasharray = FOCUS_RING_CIRC.toFixed(2);
  ringProgressEl.style.strokeDashoffset = offset.toFixed(2);

  cardEl.classList.toggle('is-running', _focusState.running);

  if (_focusState.running) {
    subLabelEl.textContent = isFree ? tr('Enfoque libre', 'Free focus') : tr('En curso', 'In progress');
  } else if (!isFree && _focusState.remainingMs === 0) {
    subLabelEl.textContent = tr('Completado', 'Completed');
  } else if (
    (isFree && _focusState.elapsedMs > 0) ||
    (!isFree && _focusState.remainingMs < _focusState.durationMs)
  ) {
    subLabelEl.textContent = tr('En pausa', 'Paused');
  } else {
    subLabelEl.textContent = isFree ? tr('Libre', 'Free') : tr('Listo', 'Ready');
  }

  clear(playBtn);
  const playLabel = _focusState.running
    ? tr('Pausar', 'Pause')
    : (!isFree && _focusState.remainingMs < _focusState.durationMs && _focusState.remainingMs > 0) ||
        (isFree && _focusState.elapsedMs > 0)
      ? tr('Reanudar', 'Resume')
      : tr('Iniciar', 'Start');
  playBtn.append(iconSvg(_focusState.running ? 'pause' : 'play', 13), h('span', null, playLabel));
  playBtn.setAttribute('data-focus-running', _focusState.running ? 'true' : 'false');

  ensureTodayFocusSessions();
  if (sessionsPillEl) {
    sessionsPillEl.textContent = tr(`${_focusState.sessionsToday} hoy`, `${_focusState.sessionsToday} today`);
  }
  if (completeTaskBtn) {
    completeTaskBtn.style.display = _focusState.taskId ? '' : 'none';
  }
}

function stopFocusInterval() {
  if (_focusIntervalId !== null) {
    window.clearInterval(_focusIntervalId);
    _focusIntervalId = null;
  }
}

async function commitFocusMinutesToTask(taskId, msElapsed) {
  if (!taskId) return 0;
  const mins = Math.round(Number(msElapsed || 0) / 60000);
  if (!Number.isFinite(mins) || mins < 1) return 0;
  try {
    const res = await dispatchAction(
      'task.add_focus_minutes',
      { task_id: taskId, minutes: mins },
      { recordUndo: false }
    );
    const totalM = res?.data?.total_focus_minutes ?? res?.total_focus_minutes ?? mins;
    const taskTitle = res?.data?.task?.title || res?.task?.title || tr('tarea', 'task');
    showToast(
      tr(`⏱ +${mins}m registrados en "${taskTitle}" (total: ${totalM}m).`, `⏱ +${mins}m logged on "${taskTitle}" (total: ${totalM}m).`),
      'success',
      { durationMs: 3000 }
    );
    _focusState.minutesToday = Number(_focusState.minutesToday || 0) + mins;
    void dispatchAction(
      'habits.trigger.evaluate',
      { source: 'pomodoro', value: Math.max(mins, _focusState.minutesToday) },
      { recordUndo: false, silent: true }
    )
      .then((hRes) => {
        const list = Array.isArray(hRes?.triggered_habits) ? hRes.triggered_habits : [];
        if (list.length > 0) {
          showToast(
            tr(`✓ Hábito auto-completado por Enfoque: ${list.map((x) => x.title).join(', ')}`, `✓ Focus habit auto-checked: ${list.map((x) => x.title).join(', ')}`),
            'success',
            { durationMs: 2800 }
          );
        }
      })
      .catch(() => {});
    return mins;
  } catch (_) {
    return 0;
  }
}

function syncPomodoroToDesktopFlyout() {
  // Widget externo de escritorio retirado; Pomodoro corre 100% dentro de Apex.
}

function tickFocusEngine() {
  if (!_focusState.running) {
    stopFocusInterval();
    return;
  }
  const now = Date.now();
  const delta = _focusState.lastTickAt > 0 ? Math.max(0, now - _focusState.lastTickAt) : 0;
  _focusState.lastTickAt = now;

  if (_focusState.presetId === 'free') {
    _focusState.elapsedMs += delta;
  } else {
    _focusState.remainingMs = Math.max(0, _focusState.remainingMs - delta);
    if (_focusState.remainingMs === 0) {
      _focusState.running = false;
      _focusState.lastTickAt = 0;
      ensureTodayFocusSessions();
      _focusState.sessionsToday += 1;
      stopFocusInterval();
      const completedMs = Math.max(60000, _focusState.durationMs || 0);
      const minsDone = Math.max(1, Math.round(completedMs / 60000));
      const activeTasks = store.commandState?.tasks || [];
      const linkedTask = _focusState.taskId ? activeTasks.find((t) => t.id === _focusState.taskId) : null;
      if (_focusState.taskId) {
        commitFocusMinutesToTask(_focusState.taskId, completedMs);
      } else {
        showToast(tr('Sesión de enfoque completada.', 'Focus session completed.'), 'success', { durationMs: 3200 });
      }
      // Notificación nativa Windows (QSystemTrayIcon.showMessage)
      try {
        if (store.config?.desktop_prefs?.native_notifications_enabled !== false) {
          const bodyMsg = linkedTask
            ? tr(`Completaste ${minsDone} min en "${linkedTask.title}". ¡Buen trabajo!`, `Completed ${minsDone} min on "${linkedTask.title}". Great focus!`)
            : tr(`Completaste una sesión de ${minsDone} minutos (${_focusState.sessionsToday} hoy).`, `Completed a ${minsDone}-minute session (${_focusState.sessionsToday} today).`);
          void dispatchAction(
            'desktop.notify',
            {
              title: tr('Pomodoro completado · Apex', 'Pomodoro completed · Apex'),
              body: bodyMsg,
              level: 'info',
              duration_ms: 5000,
            },
            { recordUndo: false, silent: true }
          ).catch(() => {});
        }
      } catch (_) {}
      syncPomodoroToDesktopFlyout();
    }
  }
  saveFocusState();
  syncFocusUiHooks();
}

function startFocusIntervalIfNeeded() {
  if (_focusState.running && _focusIntervalId === null) {
    _focusIntervalId = window.setInterval(tickFocusEngine, 250);
  }
}

function buildFocusPomodoroCard(activeTasks, pro) {
  startFocusIntervalIfNeeded();
  ensureTodayFocusSessions();

  const selectableTasks = activeTasks.filter((t) => t.category === 'habit' || !t.completed_cycle);
  if (_focusState.taskId && !selectableTasks.some((t) => t.id === _focusState.taskId)) {
    _focusState.taskId = '';
  }

  const taskSelect = h(
    'select',
    {
      class: 'select focus-task-select',
      'aria-label': tr('Seleccionar tarea para enfocar', 'Select task to focus on'),
      onChange: () => {
        _focusState.taskId = taskSelect.value;
        saveFocusState();
        syncFocusUiHooks();
      },
    },
    h('option', { value: '', selected: _focusState.taskId === '' }, tr('Enfoque general (sin tarea fijada)', 'General focus (no pinned task)')),
    ...selectableTasks.map((t) => {
      const prefix = t.category === 'daily'
        ? tr('Hoy', 'Today')
        : t.category === 'weekly'
          ? tr('Semana', 'Week')
          : tr('Hábito', 'Habit');
      return h(
        'option',
        { value: t.id, selected: _focusState.taskId === t.id },
        `[${prefix}] ${t.title}`
      );
    })
  );

  const sessionsPillEl = h('span', { class: 'tag tag-cyan mono' }, tr(`${_focusState.sessionsToday} hoy`, `${_focusState.sessionsToday} today`));
  const readoutEl = h('div', { class: 'focus-time-readout mono' }, '25:00');
  const subLabelEl = h('span', { class: 'focus-time-sub' }, tr('Listo', 'Ready'));

  const ringProgressEl = svg('circle', {
    class: 'focus-ring-progress',
    cx: '64',
    cy: '64',
    r: String(FOCUS_RING_RADIUS),
    fill: 'none',
    'stroke-width': '7',
    'stroke-linecap': 'round',
    'stroke-dasharray': FOCUS_RING_CIRC.toFixed(2),
    'stroke-dashoffset': '0',
    transform: 'rotate(-90 64 64)',
  });

  const ringSvg = svg(
    'svg',
    {
      class: 'focus-ring-svg',
      viewBox: '0 0 128 128',
      width: '128',
      height: '128',
      role: 'img',
      'aria-label': tr('Temporizador de enfoque', 'Focus timer'),
    },
    svg('circle', {
      class: 'focus-ring-track',
      cx: '64',
      cy: '64',
      r: String(FOCUS_RING_RADIUS),
      fill: 'none',
      'stroke-width': '7',
    }),
    ringProgressEl
  );

  const ringWrap = h(
    'div',
    { class: 'focus-ring-wrap' },
    ringSvg,
    h('div', { class: 'focus-ring-center' }, readoutEl, subLabelEl)
  );

  const presetButtons = [];
  const presetsRow = h(
    'div',
    { class: 'focus-presets-row', role: 'group', 'aria-label': tr('Duración del temporizador', 'Timer duration') },
    ...FOCUS_PRESETS.map((preset) => {
      const isActive = _focusState.presetId === preset.id;
      const btn = h(
        'button',
        {
          type: 'button',
          class: `focus-preset-pill${isActive ? ' active' : ''}`,
          'data-focus-preset': preset.id,
          'aria-pressed': isActive ? 'true' : 'false',
          title: isEn() ? preset.descEn : preset.desc,
          onClick: () => {
            _focusState.running = false;
            _focusState.lastTickAt = 0;
            stopFocusInterval();
            _focusState.presetId = preset.id;
            _focusState.durationMs = preset.id === 'free' ? 0 : preset.minutes * 60 * 1000;
            _focusState.remainingMs = _focusState.durationMs;
            _focusState.elapsedMs = 0;
            saveFocusState();
            for (const item of presetButtons) {
              const active = item.id === preset.id;
              item.el.classList.toggle('active', active);
              item.el.setAttribute('aria-pressed', active ? 'true' : 'false');
            }
            syncFocusUiHooks();
          },
        },
        isEn() ? preset.labelEn : preset.label
      );
      presetButtons.push({ id: preset.id, el: btn });
      return btn;
    })
  );

  const playBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-sm btn-primary focus-play-btn',
      'data-focus-action': 'toggle',
      onClick: () => {
        if (_focusState.running) {
          tickFocusEngine();
          _focusState.running = false;
          _focusState.lastTickAt = 0;
          stopFocusInterval();
        } else {
          if (_focusState.presetId !== 'free' && _focusState.remainingMs <= 0) {
            _focusState.remainingMs = _focusState.durationMs;
          }
          _focusState.running = true;
          _focusState.lastTickAt = Date.now();
          startFocusIntervalIfNeeded();
        }
        saveFocusState();
        syncFocusUiHooks();
        syncPomodoroToDesktopFlyout();
      },
    },
    iconSvg('play', 13),
    tr('Iniciar', 'Start')
  );

  const resetBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-sm btn-ghost focus-reset-btn',
      'data-focus-action': 'reset',
      title: tr('Reiniciar temporizador', 'Reset timer'),
      onClick: async () => {
        if (_focusState.running) {
          tickFocusEngine();
          _focusState.running = false;
          _focusState.lastTickAt = 0;
          stopFocusInterval();
        }
        const workedMs =
          _focusState.presetId === 'free'
            ? _focusState.elapsedMs
            : Math.max(0, (_focusState.durationMs || 0) - (_focusState.remainingMs || 0));
        if (_focusState.taskId && workedMs >= 60000) {
          await commitFocusMinutesToTask(_focusState.taskId, workedMs);
        }
        _focusState.remainingMs = _focusState.durationMs;
        _focusState.elapsedMs = 0;
        saveFocusState();
        syncFocusUiHooks();
        syncPomodoroToDesktopFlyout();
      },
    },
    iconSvg('reset', 13),
    tr('Detener / Reiniciar', 'Stop / Reset')
  );

  const completeTaskBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-sm btn-soft focus-complete-task-btn',
      title: tr('Marcar tarea elegida como completada', 'Mark selected task as completed'),
      style: { display: _focusState.taskId ? '' : 'none' },
      onClick: async () => {
        if (!_focusState.taskId) return;
        const target = activeTasks.find((t) => t.id === _focusState.taskId);
        if (!target) return;
        try {
          await dispatchAction('task.toggle', { id: target.id, completed: true });
          if (target.category !== 'habit') {
            _focusState.taskId = '';
            saveFocusState();
          }
          showToast(
            pro ? tr(`Completado: ${target.title}`, `Completed: ${target.title}`) : tr(`¡${target.title} completado!`, `${target.title} completed!`),
            'success',
            { undoable: true }
          );
        } catch (err) {
          showToast(err.message, 'error');
        }
      },
    },
    iconSvg('check', 12),
    tr('Listo', 'Done')
  );

  const cardEl = h(
    'section',
    { class: `visual-section-card growth-unwrapped-body focus-pomodoro-card${_focusState.running ? ' is-running' : ''}` },
    presetsRow,
    h(
      'div',
      { class: 'focus-stage-row' },
      ringWrap,
      h(
        'div',
        { class: 'focus-stage-controls' },
        taskSelect,
        h('div', { class: 'focus-controls-row' }, playBtn, resetBtn, completeTaskBtn)
      )
    )
  );

  _focusUiHooks = {
    cardEl,
    readoutEl,
    subLabelEl,
    ringProgressEl,
    playBtn,
    sessionsPillEl,
    completeTaskBtn,
  };
  syncFocusUiHooks();
  return cardEl;
}

function buildWeeklyHabitMatrixCard(activeTasks, cs, opts = {}) {
  const { hideAddBtn = false } = opts || {};
  const habits = activeTasks.filter((t) => t.category === 'habit');
  const today = new Date();
  const todayKey = localDateKey(today);
  const dayShort = getDayShort();
  const days = [];
  for (let offset = -6; offset <= 0; offset += 1) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
    days.push({
      offset,
      key: localDateKey(d),
      label: offset === 0 ? tr('Hoy', 'Today') : dayShort[d.getDay()],
      dayNum: String(d.getDate()),
      isToday: offset === 0,
    });
  }

  const habitLog = loadHabitWeekLog();
  const ledgerNetByHabitDate = new Map();
  for (const ev of cs?.ledger || []) {
    if (ev.type !== 'habit.incremented' && ev.type !== 'habit.decremented') continue;
    const hid = ev.ref_id;
    const dKey = String(ev.timestamp || '').slice(0, 10);
    if (!hid || !dKey) continue;
    if (!ledgerNetByHabitDate.has(hid)) ledgerNetByHabitDate.set(hid, {});
    const map = ledgerNetByHabitDate.get(hid);
    map[dKey] = (map[dKey] || 0) + (ev.type === 'habit.incremented' ? 1 : -1);
  }

  for (const hb of habits) {
    if (!habitLog[hb.id] || typeof habitLog[hb.id] !== 'object') {
      habitLog[hb.id] = {};
    }
    const ledgerDates = ledgerNetByHabitDate.get(hb.id) || {};
    for (const [dKey, net] of Object.entries(ledgerDates)) {
      if (net > 0) habitLog[hb.id][dKey] = true;
    }
    if (hb.completed_cycle === todayKey && (Number(hb.habit_count) || 0) > 0) {
      habitLog[hb.id][todayKey] = true;
    }
  }

  const headerRow = h(
    'div',
    { class: 'habit-week-row is-header' },
    h('span', { class: 'habit-week-label', style: { fontSize: '11px', color: 'var(--text-muted)' } }, tr('Hábito', 'Habit')),
    ...days.map((col) =>
      h(
        'span',
        { class: `habit-week-day-head${col.isToday ? ' is-today' : ''}`, title: col.key },
        col.label
      )
    )
  );

  const rows = habits.map((hb) => {
    const theme = getBranchTheme(hb.attribute || 'discipline');
    const rowMap = habitLog[hb.id] || {};
    const doneCount = days.filter((d) => Boolean(rowMap[d.key])).length;
    const tallyEl = h('span', { class: 'habit-week-tally mono' }, `${doneCount}/7`);

    const dayBtns = days.map((col) => {
      let isDone = Boolean(rowMap[col.key]);
      const btn = h(
        'button',
        {
          type: 'button',
          class: `habit-day-btn${isDone ? ' is-done' : ''}${col.isToday ? ' is-today' : ''}`,
          'data-habit-id': hb.id,
          'data-date-key': col.key,
          'aria-pressed': isDone ? 'true' : 'false',
          title: `${hb.title} · ${col.key}`,
          onClick: async () => {
            const nextDone = !isDone;
            isDone = nextDone;
            if (!habitLog[hb.id]) habitLog[hb.id] = {};
            if (nextDone) habitLog[hb.id][col.key] = true;
            else delete habitLog[hb.id][col.key];
            saveHabitWeekLog(habitLog);

            btn.classList.toggle('is-done', nextDone);
            btn.setAttribute('aria-pressed', nextDone ? 'true' : 'false');
            clear(btn);
            btn.appendChild(nextDone ? iconSvg('check', 11) : h('span', null, col.dayNum));
            const nextCount = days.filter((d) => Boolean(habitLog[hb.id][d.key])).length;
            tallyEl.textContent = `${nextCount}/7`;

            if (col.isToday) {
              try {
                if (nextDone || (Number(hb.habit_count) || 0) > 0) {
                  await dispatchAction('task.toggle', { id: hb.id, completed: nextDone });
                }
              } catch (err) {
                showToast(err.message || tr('No se pudo sincronizar el hábito.', 'Could not sync habit.'), 'error');
              }
            }
          },
        },
        isDone ? iconSvg('check', 11) : h('span', null, col.dayNum)
      );
      return btn;
    });

    return h(
      'div',
      { class: 'habit-week-row' },
      h(
        'div',
        { class: 'habit-week-label' },
        h('span', { class: 'habit-week-dot', style: { background: theme.color } }),
        h('span', { class: 'habit-week-name', title: hb.title }, hb.title),
        tallyEl
      ),
      ...dayBtns
    );
  });

  return h(
    'section',
    { class: 'visual-section-card habit-week-card' },
    h(
      'div',
      { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' } },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
        colorIcon('repeat', 15, 'var(--accent-indigo, #A78BFA)'),
        h('h2', { style: { fontSize: '14.5px', fontWeight: '700', color: 'var(--text-primary)', margin: '0' } }, tr('Matriz Semanal de Hábitos', 'Weekly Habit Matrix')),
        buildHelpQBtn(
          tr('¿Cómo usar tu calendario semanal de hábitos?', 'How to use your weekly habit grid'),
          tr(
            'Muestra de un vistazo tu constancia durante los últimos 7 días en cada hábito activo. Cada recuadro representa un día completado y alimenta tu racha diaria.',
            'Shows at a glance your consistency across the last 7 days for every active habit. Each square marks a completed day and extends your streak.'
          ),
          tr(
            'Marca el casillero de "Hoy" al terminar tu rutina para sumar XP y mantener tu racha activa.',
            'Tick today’s square after completing your routine to earn XP and keep your streak alive.'
          )
        )
      ),
      !hideAddBtn
        ? h(
            'button',
            {
              type: 'button',
              class: 'btn btn-sm btn-ghost',
              onClick: () => openTaskModal(null, 'habit', _selectedAttrFilter),
            },
            colorIcon('repeat', 12, 'var(--accent-emerald, #10B981)'),
            tr('Nuevo hábito', 'New habit')
          )
        : null
    ),
    habits.length > 0
      ? h('div', { class: 'habit-week-grid' }, headerRow, ...rows)
      : h(
          'div',
          { style: { fontSize: '12px', color: 'var(--text-muted)', padding: '6px 0' } },
          tr('Crea un hábito para registrar tu constancia diaria en la grilla de 7 días.', 'Create a habit to track your daily consistency in the 7-day grid.')
        ),
    (() => {
      if (habits.length === 0) return null;
      const nowD = new Date();
      const ymPrefix = `${nowD.getFullYear()}-${String(nowD.getMonth() + 1).padStart(2, '0')}-`;
      const elapsedDays = Math.max(1, nowD.getDate());
      const habitMonthRows = habits.map((hb) => {
        const theme = getBranchTheme(hb.attribute || 'discipline');
        let doneInMonth = 0;
        for (const dStr of Object.keys(habitLog[hb.id] || {})) {
          if (dStr.startsWith(ymPrefix) && habitLog[hb.id][dStr]) doneInMonth += 1;
        }
        const pct = Math.min(100, Math.round((doneInMonth / elapsedDays) * 100));
        return { hb, theme, doneInMonth, pct };
      });
      const avgPct = Math.round(habitMonthRows.reduce((s, r) => s + r.pct, 0) / Math.max(1, habitMonthRows.length));
      const barList = h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
        ...habitMonthRows.map((item) => {
          const barCol = item.theme.color || '#34D399';
          const inkCol = item.theme.inkColor || barCol;
          return h(
            'div',
            { style: { display: 'grid', gridTemplateColumns: 'minmax(110px, 165px) 1fr auto', alignItems: 'center', gap: '10px' } },
            h('span', { style: { fontSize: '12px', fontWeight: '600', color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, item.hb.title || ''),
            h(
              'div',
              { style: { height: '8px', borderRadius: '999px', background: 'var(--track-bg)', overflow: 'hidden' } },
              h('div', { style: { width: `${Math.max(item.pct > 0 ? 4 : 0, item.pct)}%`, height: '100%', borderRadius: '999px', background: barCol } })
            ),
            h('span', { class: 'mono', style: { fontSize: '11.5px', fontWeight: '700', color: inkCol } }, `${item.pct}% (${item.doneInMonth}/${elapsedDays}d)`)
          );
        })
      );
      return h(
        'div',
        { 'data-habit-month-chart': '1', style: { marginTop: '10px', paddingTop: '10px', borderTop: '1px solid var(--border-hairline)', display: 'flex', flexDirection: 'column', gap: '8px' } },
        h(
          'div',
          { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' } },
          h('strong', { style: { fontSize: '12px', color: 'var(--text-primary)' } }, tr(`Cumplimiento Mensual de Hábitos (${ymPrefix.slice(0, 7)})`, `Monthly Habit Completion (${ymPrefix.slice(0, 7)})`)),
          h('span', { class: 'tag tag-emerald mono' }, `${avgPct}% ${tr('promedio mes', 'mo avg')}`)
        ),
        barList
      );
    })()
  );
}

function buildEisenhowerMatrixCard(activeTasks) {
  const todoTasks = activeTasks.filter((t) => t.category !== 'habit' && !t.completed_cycle);
  const quadrants = [
    {
      id: 'do_now',
      title: tr('Hacer ya (Urgente + Importante)', 'Do now (Urgent + Important)'),
      accent: '#F87171',
      bg: 'rgba(248, 113, 113, 0.08)',
      items: todoTasks.filter((t) => Boolean(t.urgent) && Boolean(t.important)),
    },
    {
      id: 'schedule',
      title: tr('Planificar (No urgente + Importante)', 'Schedule (Not urgent + Important)'),
      accent: '#38BDF8',
      bg: 'rgba(56, 189, 248, 0.08)',
      items: todoTasks.filter((t) => !t.urgent && Boolean(t.important)),
    },
    {
      id: 'delegate',
      title: tr('Delegar (Urgente + No importante)', 'Delegate (Urgent + Not important)'),
      accent: '#F59E0B',
      bg: 'rgba(245, 158, 11, 0.08)',
      items: todoTasks.filter((t) => Boolean(t.urgent) && !t.important),
    },
    {
      id: 'eliminate',
      title: tr('Eliminar / Posponer', 'Eliminate / Defer'),
      accent: '#94A3B8',
      bg: 'rgba(148, 163, 184, 0.06)',
      items: todoTasks.filter((t) => !t.urgent && !t.important),
    },
  ];

  return h(
    'section',
    { class: 'visual-section-card growth-unwrapped-body', 'data-eisenhower-matrix': '1' },
    h(
      'div',
      { style: { display: 'flex', alignItems: 'center', justifyContent: 'flex-end', marginBottom: '2px' } },
      h('span', { class: 'sub-hint' }, tr('Alterná U (Urgente) / I (Importante) en cada tarea', 'Toggle U (Urgent) / I (Important) per task'))
    ),
    h(
      'div',
      { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '8px' } },
      ...quadrants.map((q) =>
        h(
          'div',
          {
            'data-eisenhower-quadrant': q.id,
            style: {
              padding: '9px 10px',
              borderRadius: '10px',
              border: `1px solid ${q.accent}44`,
              background: q.bg,
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
            },
          },
          h(
            'div',
            { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' } },
            h('strong', { style: { fontSize: '11.5px', color: q.accent } }, q.title),
            h('span', { class: 'tag mono', style: { fontSize: '10px' } }, String(q.items.length))
          ),
          q.items.length === 0
            ? h('span', { class: 'sub-hint', style: { fontSize: '11px' } }, tr('Vacío', 'Empty'))
            : h(
                'div',
                { style: { display: 'flex', flexDirection: 'column', gap: '4px' } },
                ...q.items.slice(0, 6).map((task) =>
                  h(
                    'div',
                    {
                      style: {
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '6px',
                        padding: '4px 6px',
                        borderRadius: '7px',
                        background: 'var(--bg-inset)',
                        border: '1px solid var(--border-hairline)',
                        fontSize: '11.5px',
                      },
                    },
                    h('span', { style: { flex: '1', minWidth: '0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, task.title),
                    h(
                      'div',
                      { style: { display: 'flex', gap: '4px', flexShrink: '0' } },
                      h(
                        'button',
                        {
                          type: 'button',
                          class: `btn btn-xs ${task.urgent ? 'btn-primary' : 'btn-ghost'}`,
                          title: tr('Marcar / desmarcar Urgente', 'Toggle Urgent'),
                          onClick: () => dispatchAction('task.update', { id: task.id, urgent: !task.urgent }),
                        },
                        'U'
                      ),
                      h(
                        'button',
                        {
                          type: 'button',
                          class: `btn btn-xs ${task.important ? 'btn-primary' : 'btn-ghost'}`,
                          title: tr('Marcar / desmarcar Importante', 'Toggle Important'),
                          onClick: () => dispatchAction('task.update', { id: task.id, important: !task.important }),
                        },
                        'I'
                      )
                    )
                  )
                )
              )
        )
      )
    )
  );
}

export function renderCommandModule(container, tabParams = {}) {
  if (typeof window !== 'undefined' && window.__apexTourActive && !window.__apexTourNavigating && container?.childElementCount > 0) {
    return;
  }
  withPreservedScroll(container, () => {
    clear(container);

    if (tabParams.category && ['daily', 'weekly', 'habit'].includes(tabParams.category)) {
      _activeCategory = tabParams.category;
    }

    const pro = isProMode();
    const orderedKeys = getOrderedAttrKeys();
    if (_selectedAttrFilter && !orderedKeys.includes(_selectedAttrFilter)) {
      _selectedAttrFilter = null;
    }

    const toggleAttrFilter = (attrKey) => {
      _selectedAttrFilter = _selectedAttrFilter === attrKey ? null : attrKey;
      renderCommandModule(container, tabParams);
    };

    const clearAttrFilter = () => {
      if (!_selectedAttrFilter) return;
      _selectedAttrFilter = null;
      renderCommandModule(container, tabParams);
    };

    const cs = store.commandState;
    const op = cs.operator;
    const streak = op.streak || { count: 0, daily_goal: 2, shields: 0, history: {} };
    const todayKey = localDateKey();
    const tel = computeStrategyTelemetry();

    const activeTasks = (cs.tasks || []).filter((t) => !t.deleted_at);
    const activeTaskIds = new Set(activeTasks.map((t) => t.id));
    for (const id of [..._selectedTaskIds]) {
      if (!activeTaskIds.has(id)) _selectedTaskIds.delete(id);
    }

    const dailyTasks = activeTasks.filter((t) => t.category === 'daily');
    const doneDailyCount = dailyTasks.filter((t) => t.completed_cycle === todayKey).length;
    const dailyTotal = dailyTasks.length;
    const dailyRatio = dailyTotal > 0 ? doneDailyCount / dailyTotal : 0;
    const dailyPct = Math.round(dailyRatio * 100);

    const progressFill = h('div', { class: 'attr-visual-fill' });
    progressFill.style.width = `${Math.max(4, dailyPct)}%`;
    progressFill.style.background = 'linear-gradient(90deg, #059669, #34D399)';

    const weekStrip = buildCompactStreakStrip(streak);
    const rpgHeroProg = getGlobalLevelProgress(store.economy?.total_xp || 0);

    const heroHeader = h(
      'section',
      {
        class: 'day-hero-header module-compact-header is-light',
        style: {
          minHeight: '44px',
          padding: '6px 4px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          flexWrap: 'wrap',
        },
      },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', flex: '1', minWidth: '240px' } },
        colorIcon('crest-growth', 18, '#38BDF8'),
        h(
          'h1',
          {
            class: 'today-greeting',
            style: { fontSize: '15.5px', fontWeight: '700', margin: '0', lineHeight: '1.2' },
          },
          `${greetingForHour()}, ${op.name}`
        ),
        h(
          'span',
          { style: { fontSize: '12px', color: 'var(--text-secondary)', whiteSpace: 'nowrap' } },
          `${doneDailyCount}/${dailyTotal} ${tr('hoy', 'today')}`
        ),
        h('div', { class: 'attr-visual-bar', style: { width: '74px', height: '6px' } }, progressFill),
        h('span', { class: pro ? 'tag tag-cyan mono' : 'reward-chip cr', style: { whiteSpace: 'nowrap' } }, `${dailyPct}%`),
        h(
          'span',
          { class: pro ? 'tag' : 'reward-chip xp', style: { whiteSpace: 'nowrap' } },
          term(
            `${tr('Constancia', 'Consistency')} ${Math.min(doneDailyCount, streak.daily_goal)}/${streak.daily_goal}`,
            `${tr('Racha', 'Streak')} ${Math.min(doneDailyCount, streak.daily_goal)}/${streak.daily_goal}`
          )
        ),
        !pro
          ? h(
              'button',
              {
                type: 'button',
                class: 'reward-chip xp',
                style: { cursor: 'pointer', whiteSpace: 'nowrap' },
                title: tr('Abrir tabla de niveles y requisitos fijos RPG', 'Open RPG level table and fixed requirements'),
                onClick: () => window.__aegisOpenRpgLevelsModal?.(),
              },
              `${tr('Nv.', 'Lv.')}${rpgHeroProg.level} · ${getRpgLevelTitle(rpgHeroProg)}`
            )
          : null
      ),
      weekStrip
    );

    const categoriesMeta = [
      { id: 'daily', label: tr('Hoy', 'Today'), icon: 'calendar', color: '#38BDF8' },
      { id: 'weekly', label: term(tr('Semana', 'Week'), tr('Semanales', 'Weekly')), icon: 'layers', color: '#818CF8' },
    ];
    if (_activeCategory === 'habit') _activeCategory = 'daily';

    const segmentedTabs = h(
      'div',
      { class: 'segmented-bar' },
      ...categoriesMeta.map((cat) => {
        const catTasks = activeTasks.filter((t) => t.category === cat.id);
        const count = _selectedAttrFilter
          ? catTasks.filter((t) => (t.attribute || 'discipline') === _selectedAttrFilter).length
          : catTasks.length;
        return h(
          'button',
          {
            type: 'button',
            class: _activeCategory === cat.id ? 'seg-btn active' : 'seg-btn',
            title: _selectedAttrFilter
              ? tr(`${count} de ${catTasks.length} en esta área`, `${count} of ${catTasks.length} in this area`)
              : `${catTasks.length} ${term(tr('elementos', 'items'), tr('misiones', 'missions'))}`,
            onClick: () => {
              _activeCategory = cat.id;
              if (tabParams && typeof tabParams === 'object') {
                tabParams.category = cat.id;
              }
              renderCommandModule(container, tabParams);
            },
          },
          colorIcon(cat.icon, 13, cat.color),
          h('span', null, cat.label),
          h('span', { style: { color: 'var(--text-muted)', fontSize: '11px' } }, String(count))
        );
      })
    );

    const fullPool = buildSuggestedMissionsPool(cs);
    const pool = _selectedAttrFilter
      ? fullPool.filter((s) => s.attribute === _selectedAttrFilter)
      : fullPool;
    const shownSuggestions = [];
    if (pool.length > 0) {
      const pickCount = Math.min(3, pool.length);
      for (let i = 0; i < pickCount; i += 1) {
        shownSuggestions.push(pool[(_suggestionOffset + i) % pool.length]);
      }
    }

    const suggestionsToggleBtn = h(
      'button',
      {
        type: 'button',
        class: `btn btn-sm btn-ghost day-suggestions-toggle${_suggestionsOpen ? ' active' : ''}`,
        'aria-expanded': _suggestionsOpen ? 'true' : 'false',
        onClick: () => {
          _suggestionsOpen = !_suggestionsOpen;
          renderCommandModule(container, tabParams);
        },
      },
      colorIcon('sparkle', 12, '#FBBF24'),
      `${tr('Sugerencias', 'Suggestions')} (${pool.length})`,
      iconSvg(_suggestionsOpen ? 'chevron-up' : 'chevron-down', 11)
    );

    const categoryTasks = activeTasks.filter((t) => t.category === _activeCategory);
    const visibleTasks = _selectedAttrFilter
      ? categoryTasks.filter((t) => (t.attribute || 'discipline') === _selectedAttrFilter)
      : categoryTasks;

    const multiSelectToggleBtn = h(
      'button',
      {
        type: 'button',
        class: `btn btn-sm btn-ghost agenda-multiselect-toggle${_multiSelectMode ? ' active' : ''}`,
        'data-agenda-multiselect-toggle': '1',
        'aria-pressed': _multiSelectMode ? 'true' : 'false',
        title: tr('Activar casillas para completar o borrar varias tareas a la vez', 'Enable checkboxes to complete or delete multiple tasks at once'),
        onClick: () => {
          _multiSelectMode = !_multiSelectMode;
          if (!_multiSelectMode) _selectedTaskIds.clear();
          renderCommandModule(container, tabParams);
        },
      },
      iconSvg('check', 12),
      tr('Selección múltiple', 'Multi-select')
    );

    const overdueScheduledTasks = activeTasks.filter((tk) => {
      if (tk.completed_cycle === todayKey) return false;
      const due = getTaskDueDate(tk);
      return Boolean(due && due < todayKey);
    });
    const carryOverBtn =
      overdueScheduledTasks.length > 0
        ? h(
            'button',
            {
              type: 'button',
              class: 'btn btn-sm btn-soft',
              'data-agenda-carryover-btn': '1',
              title: tr(
                'Traer todas las tareas pendientes de días anteriores a hoy',
                'Move all unfinished tasks from previous days to today'
              ),
              onClick: async () => {
                for (const tk of overdueScheduledTasks) {
                  try {
                    setTaskDueDate(tk.id, todayKey);
                    await dispatchAction('task.update', { id: tk.id, due_date: todayKey }, { recordUndo: false, silent: true });
                  } catch {
                    // ignore individual failure
                  }
                }
                showToast(
                  tr(
                    `${overdueScheduledTasks.length} tarea(s) movida(s) a hoy.`,
                    `Moved ${overdueScheduledTasks.length} task(s) to today.`
                  ),
                  'success',
                  2200
                );
                renderCommandModule(container, tabParams);
              },
            },
            colorIcon('calendar', 12, '#F59E0B'),
            tr(`Traer ${overdueScheduledTasks.length} atrasada(s) a hoy`, `Move ${overdueScheduledTasks.length} overdue to today`)
          )
        : null;

    const toolbarRow = h(
      'div',
      { class: 'agenda-header-row2' },
      segmentedTabs,
      h(
        'div',
        { class: 'agenda-header-row2-right' },
        carryOverBtn,
        multiSelectToggleBtn,
        h(
          'span',
          { class: 'tag mono', style: { fontSize: '11px' } },
          _selectedAttrFilter
            ? tr(`${visibleTasks.length}/${categoryTasks.length}`, `${visibleTasks.length}/${categoryTasks.length}`)
            : `${visibleTasks.length} ${visibleTasks.length === 1 ? tr('ítem', 'item') : tr('ítems', 'items')}`
        )
      )
    );

    // Batch actions bar (sin saltos de scroll al seleccionar)
    const batchCountLabel = h('span', { class: 'sub-hint' }, '');
    const btnSelectAll = h('button', { type: 'button', class: 'btn btn-ghost btn-sm' }, tr('Seleccionar todo', 'Select all'));
    const btnBatchComplete = h('button', { type: 'button', class: 'btn btn-soft btn-sm' }, colorIcon('check', 12, '#34D399'), tr('Completar', 'Complete'));
    const btnBatchDelete = h('button', { type: 'button', class: 'btn btn-ghost btn-sm' }, colorIcon('trash', 12, '#F87171'), tr('Eliminar', 'Delete'));
    const btnBatchClear = h('button', { type: 'button', class: 'btn btn-ghost btn-sm' }, tr('Limpiar', 'Clear'));
    const batchBar = h(
      'div',
      { class: 'day-task-batch-bar' },
      batchCountLabel,
      h(
        'div',
        { class: 'day-task-batch-actions' },
        btnSelectAll,
        btnBatchComplete,
        btnBatchDelete,
        btnBatchClear
      )
    );

    const cardRegistry = [];
    const syncBatchBar = () => {
      const visSelected = visibleTasks.filter((t) => _selectedTaskIds.has(t.id)).length;
      const totalSelected = _selectedTaskIds.size;
      const allSelected = visibleTasks.length > 0 && visSelected === visibleTasks.length;
      batchBar.classList.toggle('has-selection', totalSelected > 0);
      batchCountLabel.textContent =
        totalSelected > 0
          ? tr(`${totalSelected} seleccionado${totalSelected === 1 ? '' : 's'}`, `${totalSelected} selected`)
          : tr('Selección múltiple', 'Multi-select');
      btnSelectAll.textContent = allSelected ? tr('Deseleccionar vista', 'Deselect view') : tr('Seleccionar vista', 'Select view');
      btnSelectAll.disabled = visibleTasks.length === 0;
      btnBatchComplete.disabled = totalSelected === 0;
      btnBatchDelete.disabled = totalSelected === 0;
      btnBatchClear.disabled = totalSelected === 0;
      for (const entry of cardRegistry) {
        const checked = _selectedTaskIds.has(entry.id);
        entry.cb.checked = checked;
        entry.card.classList.toggle('is-selected', checked);
      }
    };

    btnSelectAll.addEventListener('click', () => {
      const allSelected = visibleTasks.length > 0 && visibleTasks.every((t) => _selectedTaskIds.has(t.id));
      for (const t of visibleTasks) {
        if (allSelected) _selectedTaskIds.delete(t.id);
        else _selectedTaskIds.add(t.id);
      }
      syncBatchBar();
    });

    btnBatchClear.addEventListener('click', () => {
      _selectedTaskIds.clear();
      syncBatchBar();
    });

    btnBatchComplete.addEventListener('click', async () => {
      const ids = [..._selectedTaskIds];
      if (!ids.length) return;
      btnBatchComplete.disabled = true;
      let okCount = 0;
      try {
        for (const id of ids) {
          const t = activeTasks.find((item) => item.id === id);
          if (!t) continue;
          if (t.category !== 'habit' && t.completed_cycle) continue;
          await dispatchAction('task.toggle', { id, completed: true });
          okCount += 1;
        }
        _selectedTaskIds.clear();
        syncBatchBar();
        if (okCount > 0) {
          showToast(
            term(
              tr(`${okCount} objetivo${okCount === 1 ? '' : 's'} completado${okCount === 1 ? '' : 's'}.`, `${okCount} objective${okCount === 1 ? '' : 's'} completed.`),
              tr(`${okCount} misión${okCount === 1 ? '' : 'es'} completada${okCount === 1 ? '' : 's'}.`, `${okCount} mission${okCount === 1 ? '' : 's'} completed.`)
            ),
            'success'
          );
        }
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        btnBatchComplete.disabled = _selectedTaskIds.size === 0;
      }
    });

    btnBatchDelete.addEventListener('click', async () => {
      const ids = [..._selectedTaskIds];
      if (!ids.length) return;
      const ok = await confirmModal({
        title: term(tr('Eliminar seleccionados', 'Delete selected'), tr('Eliminar misiones seleccionadas', 'Delete selected missions')),
        message: tr(
          `¿Eliminar ${ids.length} elemento${ids.length === 1 ? '' : 's'} seleccionado${ids.length === 1 ? '' : 's'}?`,
          `Delete ${ids.length} selected item${ids.length === 1 ? '' : 's'}?`
        ),
        confirmLabel: tr('Eliminar', 'Delete'),
        danger: true,
      });
      if (!ok) return;
      try {
        for (const id of ids) {
          setTaskDueDate(id, '');
          await dispatchAction('task.delete', { id });
        }
        _selectedTaskIds.clear();
        showToast(tr(`${ids.length} eliminado${ids.length === 1 ? '' : 's'}.`, `${ids.length} deleted.`), 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    const taskCards = visibleTasks.map((task) => {
      const diff = DIFFICULTY_META[task.difficulty] || DIFFICULTY_META.medium;
      const isHabit = task.category === 'habit';
      const isCompleted = !isHabit && Boolean(task.completed_cycle);
      const isInlineEditing = _editingTaskId === task.id;
      const branchTheme = getBranchTheme(task.attribute || 'intellect');

      let titleNode;
      if (isInlineEditing) {
        const inlineInput = h('input', {
          type: 'text',
          class: 'ag-task-inline-input',
          maxlength: '200',
          value: task.title,
        });

        let savedOrCancelled = false;
        const commitInlineEdit = async () => {
          if (savedOrCancelled) return;
          savedOrCancelled = true;
          _editingTaskId = null;
          const nextTitle = inlineInput.value.trim();
          if (!nextTitle || nextTitle === task.title) {
            renderCommandModule(container, tabParams);
            return;
          }
          try {
            await dispatchAction('task.update', {
              id: task.id,
              title: nextTitle,
              difficulty: task.difficulty,
              attribute: task.attribute,
            });
          } catch (err) {
            showToast(err.message, 'error');
            renderCommandModule(container, tabParams);
          }
        };

        inlineInput.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commitInlineEdit();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            savedOrCancelled = true;
            _editingTaskId = null;
            renderCommandModule(container, tabParams);
          }
        });
        inlineInput.addEventListener('blur', () => commitInlineEdit());
        window.requestAnimationFrame(() => {
          if (inlineInput.isConnected) {
            inlineInput.focus();
            inlineInput.select();
          }
        });
        titleNode = inlineInput;
      } else {
        titleNode = h(
          'span',
          {
            class: 'day-task-title',
            title: tr('Clic para editar el título', 'Click to edit title'),
            onClick: () => {
              _editingTaskId = task.id;
              renderCommandModule(container, tabParams);
            },
          },
          task.title
        );
      }

      const checkControl = isHabit
        ? h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: '4px', flexShrink: '0' } },
            h(
              'button',
              {
                type: 'button',
                class: 'btn btn-sm btn-primary mono',
                title: tr('Registrar repetición (+1)', 'Log repetition (+1)'),
                onClick: async () => {
                  try {
                    await dispatchAction('task.toggle', { id: task.id, completed: true });
                    showToast(
                      pro
                        ? tr(`Repetición registrada (${branchTheme.label}).`, `Repetition logged (${branchTheme.label}).`)
                        : `+${diff.xp} XP (${branchTheme.label}) · +${diff.credits} CR`,
                      'success',
                      { undoable: true }
                    );
                  } catch (err) {
                    showToast(err.message, 'error');
                  }
                },
              },
              '+1'
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'btn btn-sm btn-ghost mono',
                disabled: (Number(task.habit_count) || 0) <= 0,
                title: tr('Deshacer última repetición', 'Undo last repetition'),
                onClick: async () => {
                  try {
                    await dispatchAction('task.toggle', { id: task.id, completed: false });
                  } catch (err) {
                    showToast(err.message, 'error');
                  }
                },
              },
              '-1'
            )
          )
        : h(
            'button',
            {
              type: 'button',
              class: `day-task-check ${isCompleted ? 'checked' : ''}`,
              'aria-label': isCompleted
                ? term(tr('Desmarcar objetivo', 'Uncheck objective'), tr('Desmarcar misión', 'Uncheck mission'))
                : term(tr('Completar objetivo', 'Complete objective'), tr('Completar misión', 'Complete mission')),
              onClick: async () => {
                try {
                  await dispatchAction('task.toggle', { id: task.id, completed: !isCompleted });
                  if (!isCompleted) {
                    showToast(
                      pro
                        ? tr(`Objetivo completado (${branchTheme.label}).`, `Objective completed (${branchTheme.label}).`)
                        : `+${diff.xp} XP · +${diff.credits} CR (${branchTheme.label})`,
                      'success',
                      { undoable: true }
                    );
                  }
                } catch (err) {
                  showToast(err.message, 'error');
                }
              },
            },
            isCompleted ? iconSvg('check', 15) : null
          );

      const selectCb = h('input', {
        type: 'checkbox',
        class: 'day-task-select-cb',
        checked: _selectedTaskIds.has(task.id),
        'aria-label': tr(`Seleccionar ${task.title}`, `Select ${task.title}`),
      });

      const badgeEl = h(
        'span',
        {
          class: pro ? 'day-task-badge is-pro-dot' : 'day-task-badge',
          style: pro
            ? {
                width: '28px',
                height: '28px',
                borderRadius: '8px',
                background: 'var(--bg-elevated)',
                border: `1px solid ${branchTheme.color}`,
                color: branchTheme.inkColor,
              }
            : {
                width: '28px',
                height: '28px',
                background: branchTheme.gradient,
              },
        },
        area3dIconSvg(branchTheme.key || branchTheme.icon, 22)
      );

      const subtasks = Array.isArray(task.subtasks) ? task.subtasks : [];
      const subPills =
        subtasks.length > 0
          ? h(
              'div',
              { class: 'node-checklist-pills', style: { marginTop: '4px' } },
              ...subtasks.map((st, sIdx) =>
                h(
                  'button',
                  {
                    type: 'button',
                    class: `node-step-pill ${st.done ? 'done' : ''}`,
                    onClick: async () => {
                      const nextSubs = subtasks.map((item, i) => (i === sIdx ? { ...item, done: !item.done } : item));
                      try {
                        await dispatchAction('task.update', { id: task.id, subtasks: nextSubs });
                      } catch (err) {
                        showToast(err.message, 'error');
                      }
                    },
                  },
                  iconSvg(st.done ? 'check' : 'target', 11),
                  h('span', null, st.text)
                )
              )
            )
          : null;

      const taskDueDate = getTaskDueDate(task);
      const cardEl = h(
        'div',
        { class: `day-task-card${isCompleted ? ' done' : ''}${_multiSelectMode && _selectedTaskIds.has(task.id) ? ' is-selected' : ''}` },
        _multiSelectMode ? selectCb : null,
        checkControl,
        badgeEl,
        h(
          'div',
          { class: 'day-task-body' },
          titleNode,
          subPills,
          h(
            'div',
            { class: 'day-task-rewards' },
            h('span', { class: `tag ${branchTheme.tagClass}` }, branchTheme.label),
            buildAcademicTagChip(task.academic_tag),
            task.urgent ? h('span', { class: 'tag tag-amber' }, tr('Urgente', 'Urgent')) : null,
            task.important ? h('span', { class: 'tag tag-cyan' }, tr('Importante', 'Important')) : null,
            pro
              ? h('span', { class: 'tag' }, getDiffLabel(task.difficulty || 'medium', true))
              : h('span', { class: 'reward-chip xp rpg-only' }, `+${diff.xp} XP`),
            !pro ? h('span', { class: 'reward-chip cr rpg-only' }, `+${diff.credits} CR`) : null,
            task.due_time ? h('span', { class: 'tag tag-cyan mono' }, task.due_time) : null,
            taskDueDate ? h('span', { class: 'tag mono', title: tr(`Programada: ${taskDueDate}`, `Scheduled: ${taskDueDate}`) }, taskDueDate) : null,
            Number(task.focus_minutes) > 0
              ? h(
                  'span',
                  {
                    class: 'tag tag-cyan mono',
                    'data-task-focus-minutes': String(task.focus_minutes),
                    title: tr('Tiempo real registrado con el Temporizador de Enfoque', 'Real time logged with Focus Timer'),
                  },
                  Number(task.focus_minutes) >= 60
                    ? `⏱ ${Math.floor(Number(task.focus_minutes) / 60)}h ${Number(task.focus_minutes) % 60}m ${tr('invertidos', 'focused')}`
                    : `⏱ ${Number(task.focus_minutes)}m ${tr('invertidos', 'focused')}`
                )
              : null,
            isHabit ? h('span', { class: 'tag tag-cyan tag-mono' }, `${Number(task.habit_count) || 0}×`) : null
          )
        ),
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '4px', flexShrink: '0' } },
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost btn-icon btn-sm',
              title: term(tr('Editar objetivo', 'Edit objective'), tr('Editar misión', 'Edit mission')),
              onClick: () => openTaskModal(task),
            },
            colorIcon('edit', 13, '#38BDF8')
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost btn-icon btn-sm',
              title: term(tr('Eliminar objetivo', 'Delete objective'), tr('Eliminar misión', 'Delete mission')),
              onClick: async () => {
                const ok = await confirmModal({
                  title: term(tr('Eliminar objetivo', 'Delete objective'), tr('Eliminar misión', 'Delete mission')),
                  message: term(
                    tr(`¿Eliminar "${task.title}"?`, `Delete "${task.title}"?`),
                    tr(
                      `¿Eliminar "${task.title}"? El historial de recompensas ganadas se conserva.`,
                      `Delete "${task.title}"? Earned reward history is preserved.`
                    )
                  ),
                  confirmLabel: tr('Eliminar', 'Delete'),
                  danger: true,
                });
                if (!ok) return;
                try {
                  _selectedTaskIds.delete(task.id);
                  setTaskDueDate(task.id, '');
                  await dispatchAction('task.delete', { id: task.id });
                  showToast(term(tr('Objetivo eliminado.', 'Objective deleted.'), tr('Misión eliminada.', 'Mission deleted.')), 'success', { undoable: true });
                } catch (err) {
                  showToast(err.message, 'error');
                }
              },
            },
            colorIcon('trash', 13, '#F87171')
          )
        )
      );

      selectCb.addEventListener('change', () => {
        if (selectCb.checked) _selectedTaskIds.add(task.id);
        else _selectedTaskIds.delete(task.id);
        syncBatchBar();
      });
      cardRegistry.push({ id: task.id, card: cardEl, cb: selectCb });
      return cardEl;
    });

    syncBatchBar();

    const financeSuggestions = pool.filter((s) => Boolean(s.isFinanceAction));
    const regularSuggestions = pool.filter((s) => !s.isFinanceAction);
    const orderedDrawerSuggestions = [
      ...financeSuggestions.slice(0, 4),
      ...regularSuggestions.slice(0, Math.max(2, 5 - Math.min(4, financeSuggestions.length))),
    ];
    const renderSugRow = (sug) => {
      const theme = getBranchTheme(sug.attribute || 'strategy');
      const meta = DIFFICULTY_META[sug.difficulty] || DIFFICULTY_META.low;
      return h(
        'div',
        {
          class: `suggested-mission-row${sug.isFinanceAction ? ' is-finance-sug' : ''}`,
          'data-suggestion-finance': sug.isFinanceAction ? '1' : '0',
          style: { padding: '8px 11px', gap: '10px' },
        },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '8px', minWidth: '0', flex: '1', flexWrap: 'wrap' } },
          h('span', { class: `tag ${theme.tagClass}`, style: { flexShrink: '0' } }, theme.label),
          h(
            'span',
            { style: { fontSize: '12.5px', fontWeight: '500', color: 'var(--text-primary)', minWidth: '0' } },
            sug.title
          ),
          !pro
            ? h('span', { class: 'reward-chip xp rpg-only' }, `+${meta.xp} XP`)
            : h('span', { class: 'sub-hint' }, sug.source)
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-soft btn-sm',
            'data-suggestion-add-today': '1',
            style: { flexShrink: '0' },
            onClick: async () => {
              try {
                await dispatchAction('task.create', {
                  title: sug.title,
                  category: 'daily',
                  difficulty: sug.difficulty,
                  attribute: sug.attribute,
                  subtasks: [],
                });
                showToast(tr(`Añadida a Hoy: "${sug.title}"`, `Added to Today: "${sug.title}"`), 'success', { durationMs: 2200 });
              } catch (err) {
                showToast(err.message, 'error');
              }
            },
          },
          colorIcon('plus', 11, '#34D399'),
          tr('Sumar a Hoy', 'Add to Today')
        )
      );
    };

    // Drawer colapsable de Sugerencias (incluye sugerencias financieras accionables + metas)
    const suggestionsDrawer = _suggestionsOpen
      ? h(
          'div',
          {
            class: 'day-suggestions-drawer',
            'data-agenda-suggestions-drawer': '1',
            style: {
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
              padding: '12px 14px',
              borderRadius: '14px',
              background: 'var(--bg-surface)',
            },
          },
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' } },
            h(
              'span',
              { style: { fontSize: '12px', fontWeight: '700', color: 'var(--text-secondary)' } },
              tr('Sugerencias accionables (Finanzas, Despensa y Objetivos)', 'Actionable suggestions (Finance, Pantry & Goals)')
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'btn btn-ghost btn-sm',
                onClick: () => {
                  _suggestionOffset = (_suggestionOffset + 1) % Math.max(1, pool.length);
                  renderCommandModule(container, tabParams);
                },
              },
              colorIcon('refresh', 11, '#38BDF8'),
              tr('Rotar', 'Rotate')
            )
          ),
          orderedDrawerSuggestions.length > 0
            ? h(
                'div',
                { class: 'day-suggestions-list', style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
                ...orderedDrawerSuggestions.map(renderSugRow)
              )
            : h('div', { class: 'sub-hint' }, tr('Todas las sugerencias de esta área ya están en tu lista.', 'All suggestions in this area are already in your list.'))
        )
      : null;

    const activeFilterTheme = _selectedAttrFilter ? getBranchTheme(_selectedAttrFilter) : null;
    const activeFilterBanner = activeFilterTheme
      ? h(
          'div',
          {
            class: 'hex-filter-banner',
            style: {
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
              padding: '6px 11px',
              borderRadius: '8px',
              background: 'rgba(56, 189, 248, 0.08)',
              border: `1px solid ${activeFilterTheme.color}`,
            },
          },
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: 'var(--text-primary)' } },
            h('span', { style: { color: activeFilterTheme.inkColor, display: 'inline-flex' } }, iconSvg(activeFilterTheme.icon, 13)),
            h('span', null, term(tr('Área: ', 'Area: '), tr('Rama: ', 'Branch: '))),
            h('strong', { style: { color: activeFilterTheme.inkColor } }, activeFilterTheme.label)
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'hex-filter-pill',
              onClick: clearAttrFilter,
            },
            tr('Ver todas', 'Show all')
          )
        )
      : null;

    const activeTabTitle =
      _activeCategory === 'daily'
        ? term(tr('Agenda de Hoy', 'Today Agenda'), tr('Hoy', 'Today'))
        : _activeCategory === 'weekly'
          ? term(tr('Prioridades Semanales', 'Weekly Priorities'), tr('Semana', 'Week'))
          : tr('Hábitos', 'Habits');

    const agendaHelpBtn = buildHelpQBtn({
      title: tr('Tu Agenda de Hoy', 'Your Today Agenda'),
      icon: 'calendar',
      summary: tr(
        'Anota lo que quieres resolver hoy, tus metas de la semana o hábitos diarios y márcalos al terminar.',
        'Write down today tasks, weekly priorities, or daily habits and check them off when finished.'
      ),
      note: tr(
        'Pulsa "+ Nuevo objetivo" para crear tareas y abre "Sugerencias" para sumar vencimientos de Finanzas o Despensa en 1 clic.',
        'Click "+ New objective" to create tasks and open "Suggestions" to pull Finance & Pantry reminders in 1 click.'
      ),
    });

    const agendaHeaderActions = h(
      'div',
      { class: 'agenda-header-row1-right' },
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-ghost btn-sm',
          'data-agenda-guide-btn': '1',
          title: tr('Elige fácilmente en qué área anotar tu tarea', 'Pick the right area for your task'),
          onClick: () => openFocusAreaGuideModal(),
        },
        colorIcon('compass', 12, '#A78BFA'),
        tr('Guía', 'Guide')
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-ghost btn-sm',
          'data-weekly-review-btn': '1',
          title: tr('Revisión Semanal guiada en 4 pasos rápidos (5 min)', 'Guided 4-step Weekly Review (5 min)'),
          onClick: () => openWeeklyReviewModal({ onDone: () => renderCommandModule(container, tabParams) }),
        },
        colorIcon('sparkles', 12, '#38BDF8'),
        tr('Revisión Semanal', 'Weekly Review')
      ),
      suggestionsToggleBtn,
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-sm btn-soft',
          'data-agenda-new-btn': '1',
          onClick: () => openTaskModal(null, _activeCategory, _selectedAttrFilter),
        },
        colorIcon('plus', 13, '#34D399'),
        term(tr('Nuevo objetivo', 'New objective'), tr('Nueva misión', 'New mission'))
      )
    );

    const tasksSectionCard = h(
      'div',
      { class: 'visual-section-card growth-unwrapped-body agenda-card-shell' },
      toolbarRow,
      suggestionsDrawer,
      activeFilterBanner,
      _multiSelectMode && visibleTasks.length > 0 ? batchBar : null,
      h(
        'div',
        { class: 'day-task-list' },
        taskCards.length > 0
          ? taskCards
          : h(
              'div',
              {
                style: {
                  padding: '24px 14px',
                  textAlign: 'center',
                  color: 'var(--text-muted)',
                  fontSize: '12.5px',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '10px',
                },
              },
              _selectedAttrFilter
                ? tr(`Sin ${term('objetivos', 'misiones')} en ${activeFilterTheme.label}.`, `No ${term('objectives', 'missions')} in ${activeFilterTheme.label}.`)
                : term(
                    tr('Lista vacía. Crea un objetivo o abre Sugerencias.', 'Empty list. Create an objective or open Suggestions.'),
                    tr('Lista vacía. Crea una misión o abre Sugerencias.', 'Empty list. Create a mission or open Suggestions.')
                  ),
              _selectedAttrFilter
                ? h(
                    'button',
                    { type: 'button', class: 'btn btn-sm', onClick: clearAttrFilter },
                    tr('Ver todas', 'Show all')
                  )
                : null
            )
      )
    );

    const onToggleGrowthFold = () => renderCommandModule(container, tabParams);
    const habitMatrixCard = buildWeeklyHabitMatrixCard(activeTasks, cs);
    const eisenhowerCard = buildEisenhowerMatrixCard(activeTasks);
    const focusPomodoroCard = buildFocusPomodoroCard(activeTasks, pro);

    // Columna Derecha: Bloque de Enfoque + Hexágono de 6 Lados + 6 Áreas compactas en grid 2 columnas
    const radarAttrs = {};
    for (const key of orderedKeys) {
      radarAttrs[key] = tel.attributeLevels[key]?.xp || 0;
    }

    const attrCards = orderedKeys.map((key) => {
      const theme = getBranchTheme(key);
      const info = tel.attributeLevels[key] || { level: 1, inLevelXp: 0, nextLevelXp: 150, pct: 0, xp: 0 };
      const isSelected = _selectedAttrFilter === key;
      const branchActiveCount = activeTasks.filter((t) => (t.attribute || 'discipline') === key && !t.completed_cycle).length;

      const iconBox = h(
        'span',
        {
          class: 'attr-visual-icon',
          style: pro
            ? {
                width: '28px',
                height: '28px',
                borderRadius: '7px',
                background: 'var(--bg-elevated)',
                border: `1px solid ${theme.color}`,
                color: theme.inkColor,
              }
            : {
                width: '28px',
                height: '28px',
                borderRadius: '7px',
                background: theme.gradient,
              },
        },
        iconSvg(theme.icon, 15)
      );

      const fillEl = h('div', { class: 'attr-visual-fill' });
      fillEl.style.width = `${Math.max(6, info.pct || 0)}%`;
      fillEl.style.background = pro ? theme.color : theme.gradient;

      const cardStyle = {
        cursor: 'pointer',
        padding: '9px 11px',
      };
      if (isSelected) {
        cardStyle.borderColor = theme.color;
        cardStyle.background = 'rgba(56, 189, 248, 0.08)';
      }

      return h(
        'div',
        {
          class: `attr-visual-card compact${isSelected ? ' active' : ''}`,
          'data-attr': key,
          role: 'button',
          tabindex: '0',
          'aria-pressed': isSelected ? 'true' : 'false',
          title: isSelected
            ? tr(`Quitar filtro de ${theme.label}`, `Clear filter: ${theme.label}`)
            : tr(`Filtrar por ${theme.label}`, `Filter by ${theme.label}`),
          style: cardStyle,
          onClick: () => toggleAttrFilter(key),
          onKeydown: (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              toggleAttrFilter(key);
            }
          },
        },
        iconBox,
        h(
          'div',
          { class: 'attr-visual-info' },
          h(
            'div',
            { class: 'attr-visual-head' },
            h('span', { class: 'attr-visual-name' }, theme.label),
            h(
              'span',
              { class: 'attr-visual-lvl', style: { color: theme.inkColor, whiteSpace: 'nowrap' } },
              pro
                ? `${branchActiveCount} ${tr('act.', 'active')}`
                : `${tr('Nv.', 'Lv.')}${info.level}`
            )
          ),
          h('div', { class: 'attr-visual-bar', style: { height: '4px' } }, fillEl)
        )
      );
    });

    const radarChartNode = createRadarChart(radarAttrs, {
      selectedAttribute: _selectedAttrFilter,
      attributeLevels: tel.attributeLevels,
      onSelectAttribute: toggleAttrFilter,
    });

    const dominantKey = tel.dominantAttribute?.key || 'intellect';
    const dominantLabel = getAttrLabel(dominantKey);

    const radarHelpBtn = buildHelpQBtn(
      term(tr('¿Qué muestra el Balance por Área?', 'What does Area Balance show?'), tr('¿Qué muestra el Hexágono?', 'What does the Hexagon show?')),
      tr(
        'Te muestra de un vistazo si estás dedicando tiempo parejo a las 6 áreas de tu vida (Estudio, Salud, Estrategia, Finanzas, Creatividad y Disciplina). Cuanto más crece la figura hacia una punta, más completaste allí.',
        'Shows at a glance whether your 6 life areas (Learning, Health, Strategy, Finance, Creativity, Discipline) are balanced. Larger points mean more completed items there.'
      ),
      tr(
        'Tip: haz clic en el nombre de cualquier área (ej. "Salud") para filtrar tus tareas y ver solo las de ese tema.',
        'Tip: click any label (like "Health") to filter your tasks and habits for that single area.'
      )
    );
    const radarHeaderRight = h(
      'div',
      { style: { display: 'flex', alignItems: 'center', gap: '6px' } },
      _selectedAttrFilter
        ? h('button', { type: 'button', class: 'hex-filter-pill', onClick: clearAttrFilter }, tr('Ver todas', 'Show all'))
        : null,
      h('span', { class: 'tag tag-cyan' }, term(tr(`Foco: ${dominantLabel}`, `Focus: ${dominantLabel}`), tr(`Fuerte: ${dominantLabel}`, `Top: ${dominantLabel}`)))
    );

    const radarCardNode = h(
      'div',
      { class: 'visual-section-card growth-unwrapped-body', style: { alignItems: 'center' } },
      h(
        'div',
        {
          class: 'hex-radar-wrap',
          style: { width: '100%', display: 'flex', justifyContent: 'center', alignItems: 'center' },
        },
        radarChartNode
      )
    );

    const areasHelpBtn = buildHelpQBtn(
      term(tr('¿Para qué sirven las Áreas de Foco?', 'What are Focus Areas for?'), tr('¿Qué son los Atributos por Rama?', 'What are Branch Attributes?')),
      tr(
        'Cada tarjeta agrupa tus tareas según el área de tu vida (por ejemplo: Estudio, Finanzas o Creatividad) y va subiendo de nivel a medida que cumples tus pendientes.',
        'Each card groups your tasks by life area (like Learning, Finance, or Creativity) and levels up as you finish them.'
      ),
      tr(
        'Tip: toca cualquier tarjeta para usarla como filtro rápido y ver solo las tareas y hábitos de esa área.',
        'Tip: click any card as a quick filter to view only tasks and habits in that area.'
      )
    );

    const areasCardNode = h(
      'div',
      { class: 'visual-section-card growth-unwrapped-body' },
      h(
        'div',
        {
          class: 'attr-visual-grid compact',
          style: { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '8px' },
        },
        ...attrCards
      )
    );

    const focusHelpBtn = buildHelpQBtn(
      tr('¿Cómo funciona la Sesión de Enfoque?', 'How does Focus Session work?'),
      tr(
        'Elegí cuánto tiempo querés trabajar (25m, 50m, 15m o Libre) y vinculá una tarea: al terminar o detener, los minutos reales se suman automáticamente a la tarea y su objetivo.',
        'Pick a duration (25m, 50m, 15m or Free) and link a task: when completed or stopped, real elapsed minutes accumulate automatically on the task and its goal.'
      )
    );
    const eisenhowerHelpBtn = buildHelpQBtn(
      tr('Priorización Eisenhower', 'Eisenhower Matrix'),
      tr(
        'Ordená tus pendientes según Urgencia (U) e Importancia (I) para resolver primero lo crítico sin abrumarte.',
        'Sort tasks by Urgency (U) and Importance (I) so you tackle critical items first without overwhelm.'
      )
    );

    const growthFoldEntries = [
      { id: 'growth_agenda', title: activeTabTitle, icon: 'check', color: '#38BDF8', node: tasksSectionCard },
      { id: 'growth_eisenhower', title: tr('Priorización Eisenhower', 'Eisenhower Matrix'), icon: 'layers', color: '#F59E0B', node: eisenhowerCard },
      { id: 'growth_habits', title: tr('Matriz Semanal de Hábitos', 'Weekly Habit Matrix'), icon: 'repeat', color: '#34D399', node: habitMatrixCard },
      { id: 'growth_pomodoro', title: tr('Sesión de Enfoque', 'Focus Session'), icon: 'clock', color: '#FB7185', node: focusPomodoroCard },
      { id: 'growth_radar', title: term(tr('Balance por Área', 'Area Balance'), tr('Hexágono de Habilidades', 'Skill Hexagon')), icon: 'compass', color: '#FBBF24', node: radarCardNode },
      { id: 'growth_areas', title: term(tr('Áreas de Foco', 'Focus Areas'), tr('Atributos por Rama', 'Branch Attributes')), icon: 'layers', color: '#38BDF8', node: areasCardNode },
    ];
    const collapsedGrowthStrip = buildGrowthCollapsedStrip(growthFoldEntries, onToggleGrowthFold);
    const wAgenda = wrapGrowthFoldable('growth_agenda', activeTabTitle, 'check', '#38BDF8', `${activeTasks.length}`, tasksSectionCard, onToggleGrowthFold, { helpBtn: agendaHelpBtn, headerRight: agendaHeaderActions });
    const wEisenhower = wrapGrowthFoldable('growth_eisenhower', tr('Priorización Eisenhower', 'Eisenhower Matrix'), 'layers', '#F59E0B', '', eisenhowerCard, onToggleGrowthFold, { helpBtn: eisenhowerHelpBtn });
    const wHabits = wrapGrowthFoldable('growth_habits', tr('Matriz Semanal de Hábitos', 'Weekly Habit Matrix'), 'repeat', '#34D399', '', habitMatrixCard, onToggleGrowthFold);
    const wPomodoro = wrapGrowthFoldable('growth_pomodoro', tr('Sesión de Enfoque', 'Focus Session'), 'clock', '#FB7185', `${_focusState.sessionsToday || 0} ${tr('hoy', 'today')}`, focusPomodoroCard, onToggleGrowthFold, { helpBtn: focusHelpBtn });
    const wRadar = wrapGrowthFoldable('growth_radar', term(tr('Balance por Área', 'Area Balance'), tr('Hexágono de Habilidades', 'Skill Hexagon')), 'compass', '#FBBF24', '', radarCardNode, onToggleGrowthFold, { helpBtn: radarHelpBtn, headerRight: radarHeaderRight });
    const wAreas = wrapGrowthFoldable('growth_areas', term(tr('Áreas de Foco', 'Focus Areas'), tr('Atributos por Rama', 'Branch Attributes')), 'layers', '#38BDF8', '', areasCardNode, onToggleGrowthFold, { helpBtn: areasHelpBtn });

    const leftColumn = h(
      'div',
      { class: 'day-panel-col' },
      _activeCategory === 'habit' ? wHabits : wAgenda,
      wEisenhower,
      _activeCategory === 'habit' ? wAgenda : wHabits
    );

    const generalContactsList = Array.isArray(cs.student_workspace?.professional?.work_contacts)
      ? cs.student_workspace.professional.work_contacts
      : [];
    const inGcName = h('input', { type: 'text', class: 'input', maxlength: '120', placeholder: tr('Nombre', 'Name') });
    const inGcRole = h('input', { type: 'text', class: 'input', maxlength: '120', placeholder: tr('Rol / Área', 'Role / Area') });
    const inGcInfo = h('input', { type: 'text', class: 'input', maxlength: '160', placeholder: tr('Tel / Email', 'Phone / Email') });
    const generalContactsCard = h(
      'div',
      { class: 'visual-section-card', 'data-general-contacts-card': '1', style: { gap: '10px' } },
      h(
        'div',
        { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: '6px', alignItems: 'center' } },
        inGcName,
        inGcRole,
        inGcInfo,
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-primary btn-sm',
            'data-general-contact-add': '1',
            onClick: async () => {
              if (!inGcName.value.trim()) {
                showToast(tr('Ingresa el nombre del contacto.', 'Enter contact name.'), 'error');
                return;
              }
              const nextWc = [
                {
                  id: `pwc-${Date.now().toString(36)}`,
                  name: inGcName.value.trim(),
                  role: inGcRole.value.trim() || tr('Contacto', 'Contact'),
                  team: '',
                  contact: inGcInfo.value.trim(),
                  hours_note: '',
                },
                ...generalContactsList,
              ];
              await dispatchAction('growth.student.save', { professional: { work_contacts: nextWc } });
              showToast(tr('Contacto guardado.', 'Contact saved.'), 'success', { durationMs: 1600 });
            },
          },
          iconSvg('plus', 12),
          tr('Agregar', 'Add')
        )
      ),
      generalContactsList.length > 0
        ? h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
            ...generalContactsList.slice(0, 6).map((c) =>
              h(
                'div',
                { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', padding: '7px 10px', borderRadius: '8px', border: '1px solid var(--border-hairline)', background: 'var(--bg-inset)' } },
                h(
                  'div',
                  { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', minWidth: '0' } },
                  h('strong', { style: { fontSize: '12.5px', color: 'var(--text-primary)' } }, c.name),
                  c.role ? h('span', { class: 'tag tag-cyan', style: { fontSize: '10.5px' } }, c.role) : null,
                  c.contact ? h('span', { class: 'mono', style: { fontSize: '11.5px', color: 'var(--accent-cyan)' } }, c.contact) : null
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'btn btn-ghost btn-xs',
                    onClick: () => dispatchAction('growth.student.save', { professional: { work_contacts: generalContactsList.filter((x) => x.id !== c.id) } }),
                  },
                  '×'
                )
              )
            )
          )
        : h('span', { class: 'sub-hint' }, tr('Guarda referentes generales o laborales aquí; se sincronizan con Espacio Profesional.', 'Save key personal or work contacts here; synced with Pro Space.'))
    );
    const wContacts = wrapGrowthFoldable('growth_contacts', tr('Contactos Clave', 'Key Contacts'), 'users', '#38BDF8', `${generalContactsList.length}`, generalContactsCard, onToggleGrowthFold);

    const rightColumn = h(
      'div',
      { class: 'day-panel-col' },
      buildCollapsibleRadarWidget({ scope: 'growth', onChanged: () => renderCommandModule(container, tabParams) }),
      wPomodoro,
      wRadar,
      wAreas,
      !pro
        ? (() => {
            const rpgStats = getGlobalLevelProgress(store.economy?.total_xp || 0);
            const blockingTxt = getRpgBlockingSummary(rpgStats);
            return h(
              'div',
              { class: 'visual-section-card rpg-rule-card' },
              h(
                'div',
                { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' } },
                h(
                  'div',
                  { style: { display: 'flex', alignItems: 'center', gap: '7px' } },
                  colorIcon('crown', 15, '#FBBF24'),
                  h(
                    'h2',
                    { style: { fontSize: '14.5px', fontWeight: '700', color: 'var(--text-primary)', margin: '0' } },
                    `${tr('Nivel', 'Level')} ${rpgStats.level} · ${getRpgLevelTitle(rpgStats)}`
                  ),
                  buildHelpQBtn(
                    tr('¿Cómo subo de nivel en Modo RPG?', 'How do I level up in RPG Mode?'),
                    tr(
                      'Es simple: al terminar tareas, hábitos u objetivos reales ganas XP (para subir tu nivel) y Créditos (CR, que son como monedas del juego para comprarte premios propios en Recompensas).',
                      'It’s simple: finishing real tasks, habits, or goals earns XP (to level up) and Credits (CR, game coins to buy personal treats in Rewards).'
                    ),
                    tr(
                      'Para subir al próximo nivel necesitas juntar los puntos XP indicados y cumplir una meta concreta (por ejemplo completar varias tareas o mantener tu racha diaria). Toca "Ver niveles" para ver qué te falta.',
                      'To reach the next tier, gather enough XP and hit one concrete milestone (like finishing tasks or keeping a streak). Click "View tiers" to see your progress.'
                    )
                  )
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'btn btn-xs btn-ghost',
                    onClick: () => window.__aegisOpenRpgLevelsModal?.(),
                  },
                  tr('Tabla y reglas', 'Table & rules')
                )
              ),
              h('div', { class: 'attr-visual-bar', style: { width: '100%', height: '7px' } },
                h('div', {
                  class: 'attr-visual-fill',
                  style: { width: `${rpgStats.pct}%`, background: 'var(--accent-primary)' },
                })
              ),
              h(
                'span',
                { class: 'sub-hint' },
                rpgStats.nextTier
                  ? blockingTxt
                    ? tr(`Próximo Nv.${rpgStats.nextTier.level}: falta ${blockingTxt}`, `Next Lv.${rpgStats.nextTier.level}: missing ${blockingTxt}`)
                    : tr(`Listo para Nv.${rpgStats.nextTier.level}`, `Ready for Lv.${rpgStats.nextTier.level}`)
                  : tr('Rango máximo desbloqueado.', 'Maximum rank unlocked.')
              )
            );
          })()
        : null
    );

    container.appendChild(
      h(
        'div',
        { class: 'editorial-scroll' },
        h(
          'div',
          { class: 'editorial-container' },
          heroHeader,
          collapsedGrowthStrip,
          h('div', { class: 'day-panel-grid' }, leftColumn, rightColumn)
        )
      )
    );
  });
}

// ============================================================================
// Vista dedicada: Calendario de Desarrollo Personal
// ============================================================================
const MONTH_NAMES_ES = [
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

const MONTH_NAMES_EN = [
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
];

const WEEKDAY_HEADS_MON = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const WEEKDAY_HEADS_MON_EN = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const WEEKDAY_NAMES_FULL = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const WEEKDAY_NAMES_FULL_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const getMonthName = (idx) => (isEn() ? MONTH_NAMES_EN[idx] : MONTH_NAMES_ES[idx]) || '';
const WEEKDAY_HEADS_SUN = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const WEEKDAY_HEADS_SUN_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const getWeekdayHeadsMon = () => {
  const startsSun = store.config?.ui_prefs?.week_start === 'sunday';
  if (startsSun) return isEn() ? WEEKDAY_HEADS_SUN_EN : WEEKDAY_HEADS_SUN;
  return isEn() ? WEEKDAY_HEADS_MON_EN : WEEKDAY_HEADS_MON;
};

const _calInitDate = new Date();
let _calYear = _calInitDate.getFullYear();
let _calMonth = _calInitDate.getMonth();
let _calSelectedDate = localDateKey(_calInitDate);
let _calLastParamSig = '';

function parseIsoDateParts(dateStr) {
  if (!isIsoDateKey(dateStr)) return null;
  const [y, m, d] = dateStr.split('-').map((n) => Number(n));
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return null;
  return { year: y, monthIndex: m - 1, day: d };
}

function formatDateHumanEs(dateStr) {
  const parts = parseIsoDateParts(dateStr);
  if (!parts) return dateStr || '';
  const dt = new Date(parts.year, parts.monthIndex, parts.day);
  if (isEn()) {
    const wName = WEEKDAY_NAMES_FULL_EN[dt.getDay()] || '';
    const mName = MONTH_NAMES_EN[parts.monthIndex] || '';
    return `${wName}, ${mName} ${parts.day}, ${parts.year}`;
  }
  const wName = WEEKDAY_NAMES_FULL[dt.getDay()] || '';
  const mName = MONTH_NAMES_ES[parts.monthIndex] || '';
  return `${wName} ${parts.day} de ${mName}, ${parts.year}`;
}

export function renderGrowthCalendar(container, tabParams = {}) {
  if (typeof window !== 'undefined' && window.__apexTourActive && !window.__apexTourNavigating && container?.childElementCount > 0) {
    return;
  }
  if (tabParams?.calMode === 'month' || tabParams?.calMode === 'timeline') {
    setGrowthCalendarViewMode(tabParams.calMode);
  }
  if (growthCalendarSharedState.mode === 'timeline') {
    renderGrowthTimeline(container, {
      onModeSwitch: () => renderGrowthCalendar(container, { ...tabParams, calMode: growthCalendarSharedState.mode }),
      onRefresh: () => renderGrowthCalendar(container, tabParams),
    });
    return;
  }

  withPreservedScroll(container, () => {
    clear(container);

    const paramSig = JSON.stringify({
      date: isIsoDateKey(tabParams?.date) ? tabParams.date : '',
      month: typeof tabParams?.month === 'string' ? tabParams.month : '',
    });
    if (paramSig !== _calLastParamSig) {
      _calLastParamSig = paramSig;
      if (isIsoDateKey(tabParams?.date)) {
        const parts = parseIsoDateParts(tabParams.date);
        if (parts) {
          _calYear = parts.year;
          _calMonth = parts.monthIndex;
          _calSelectedDate = tabParams.date;
        }
      } else if (typeof tabParams?.month === 'string' && /^\d{4}-\d{2}$/.test(tabParams.month)) {
        const [py, pm] = tabParams.month.split('-').map((n) => Number(n));
        if (Number.isFinite(py) && Number.isFinite(pm) && pm >= 1 && pm <= 12) {
          _calYear = py;
          _calMonth = pm - 1;
          const tk = localDateKey();
          _calSelectedDate = tk.startsWith(tabParams.month) ? tk : `${tabParams.month}-01`;
        }
      }
    }

    const cs = store.commandState || {};
    const op = cs.operator || {};
    const pro = isProMode();
    const today = new Date();
    const todayKey = localDateKey(today);
    const streak = op.streak || { count: 0, daily_goal: 2, shields: 0, history: {} };
    const streakHistory = streak.history || {};

    const activeTasks = (cs.tasks || []).filter((t) => !t.deleted_at);
    const dueMap = loadTaskDueDateMap();
    const habitLog = loadHabitWeekLog();

    // Índice del ledger: completados históricos de tareas y hábitos
    const taskLedgerNet = new Map();
    const habitLedgerNet = new Map();
    for (const ev of cs.ledger || []) {
      if (ev.deleted_at) continue;
      const refId = ev.refId || ev.ref_id;
      const evDate = String(ev.ts || ev.timestamp || '').slice(0, 10);
      if (!refId || !isIsoDateKey(evDate)) continue;
      if (ev.type === 'task.completed' || ev.type === 'task.uncompleted') {
        const cKey = isIsoDateKey(ev.cycleKey) ? ev.cycleKey : evDate;
        const mapKey = `${refId}::${cKey}`;
        taskLedgerNet.set(mapKey, (taskLedgerNet.get(mapKey) || 0) + (ev.type === 'task.completed' ? 1 : -1));
      } else if (ev.type === 'habit.incremented' || ev.type === 'habit.decremented') {
        const mapKey = `${refId}::${evDate}`;
        habitLedgerNet.set(mapKey, (habitLedgerNet.get(mapKey) || 0) + (ev.type === 'habit.incremented' ? 1 : -1));
      }
    }

    const monthYm = `${_calYear}-${String(_calMonth + 1).padStart(2, '0')}`;
    const firstOfMonth = new Date(_calYear, _calMonth, 1);
    const daysInMonth = new Date(_calYear, _calMonth + 1, 0).getDate();
    const startsSun = store.config?.ui_prefs?.week_start === 'sunday';
    const firstWeekdayMon = startsSun ? firstOfMonth.getDay() : (firstOfMonth.getDay() + 6) % 7;
    const totalCells = Math.ceil((firstWeekdayMon + daysInMonth) / 7) * 7;
    const gridStart = new Date(_calYear, _calMonth, 1 - firstWeekdayMon);

    const gridDates = [];
    for (let idx = 0; idx < totalCells; idx += 1) {
      const d = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + idx);
      gridDates.push({
        date: d,
        key: localDateKey(d),
        dayNum: d.getDate(),
        isOtherMonth: d.getMonth() !== _calMonth || d.getFullYear() !== _calYear,
      });
    }

    const buckets = new Map();
    const getBucket = (dKey) => {
      if (!buckets.has(dKey)) {
        buckets.set(dKey, {
          tasks: [],
          habits: [],
          goals: [],
          birthdays: [],
          streakStatus: streakHistory[dKey] || 'pending',
        });
      }
      return buckets.get(dKey);
    };

    const seenTaskDate = new Set();
    const pushTaskToDate = (dKey, item) => {
      if (!isIsoDateKey(dKey)) return;
      const sig = `${dKey}::${item.task.id}`;
      if (seenTaskDate.has(sig)) return;
      seenTaskDate.add(sig);
      getBucket(dKey).tasks.push(item);
    };

    const habitsList = activeTasks.filter((t) => t.category === 'habit');
    const candidateDates = new Set(gridDates.map((g) => g.key));
    candidateDates.add(_calSelectedDate);
    candidateDates.add(todayKey);

    for (const task of activeTasks) {
      if (task.category === 'habit') {
        const hbMap = habitLog[task.id] && typeof habitLog[task.id] === 'object' ? habitLog[task.id] : {};
        for (const dKey of candidateDates) {
          const fromLedger = (habitLedgerNet.get(`${task.id}::${dKey}`) || 0) > 0;
          const fromToday = dKey === todayKey && task.completed_cycle === todayKey && (Number(task.habit_count) || 0) > 0;
          if (hbMap[dKey] || fromLedger || fromToday) {
            getBucket(dKey).habits.push({ task, done: true });
          }
        }
        const explicitHabitDue = getTaskDueDate(task, dueMap);
        if (explicitHabitDue) {
          const doneOnDue = Boolean(
            hbMap[explicitHabitDue] ||
              (habitLedgerNet.get(`${task.id}::${explicitHabitDue}`) || 0) > 0 ||
              (explicitHabitDue === todayKey && task.completed_cycle === todayKey && (Number(task.habit_count) || 0) > 0)
          );
          pushTaskToDate(explicitHabitDue, {
            task,
            done: doneOnDue,
            scheduled: true,
            canToggle: explicitHabitDue === todayKey,
          });
        }
        continue;
      }

      const explicitDue = getTaskDueDate(task, dueMap);
      if (explicitDue) {
        const doneOnDue = Boolean(
          task.completed_cycle === explicitDue ||
            (task.completed_cycle && explicitDue >= todayKey) ||
            (taskLedgerNet.get(`${task.id}::${explicitDue}`) || 0) > 0
        );
        pushTaskToDate(explicitDue, {
          task,
          done: doneOnDue,
          scheduled: true,
          canToggle: true,
        });
      } else if (task.category === 'daily') {
        if (isIsoDateKey(task.completed_cycle)) {
          pushTaskToDate(task.completed_cycle, {
            task,
            done: true,
            scheduled: false,
            canToggle: task.completed_cycle === todayKey,
          });
        } else {
          pushTaskToDate(todayKey, {
            task,
            done: false,
            scheduled: false,
            canToggle: true,
          });
        }
      }

      for (const dKey of candidateDates) {
        if ((taskLedgerNet.get(`${task.id}::${dKey}`) || 0) > 0) {
          pushTaskToDate(dKey, {
            task,
            done: true,
            historical: true,
            canToggle: dKey === todayKey,
          });
        }
      }
    }

    // Objetivos del árbol con due_date / completed_at
    const camps = (cs.campaigns?.items || []).filter((c) => !c.deleted_at);
    for (const camp of camps) {
      for (const node of (camp.nodes || []).filter((n) => !n.deleted_at)) {
        const nodeDue = isIsoDateKey(node.due_date) ? node.due_date : '';
        const completedIso = String(node.completed_at || '').slice(0, 10);
        const nodeComp = node.completed && isIsoDateKey(completedIso) ? completedIso : '';
        if (nodeDue) {
          getBucket(nodeDue).goals.push({
            node,
            campaign: camp,
            dateType: 'due',
            done: Boolean(node.completed),
          });
        }
        if (nodeComp && nodeComp !== nodeDue) {
          getBucket(nodeComp).goals.push({
            node,
            campaign: camp,
            dateType: 'completed',
            done: true,
          });
        }
      }
    }

    // Cumpleaños de Contactos registrados automáticamente (coincidencia MM-DD)
    const dirContacts = loadContactsDirectory();
    for (const cnt of dirContacts) {
      const bdayStr = String(cnt?.birthday || '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(bdayStr)) continue;
      const mmdd = bdayStr.slice(5, 10);
      for (const dKey of candidateDates) {
        if (dKey.slice(5, 10) === mmdd) {
          getBucket(dKey).birthdays.push(cnt);
        }
      }
    }

    // Resumen numérico del mes visible
    let monthTasksTotal = 0;
    let monthTasksDone = 0;
    let monthStreakDays = 0;
    let monthGoalsTotal = 0;

    for (let day = 1; day <= daysInMonth; day += 1) {
      const dKey = `${monthYm}-${String(day).padStart(2, '0')}`;
      const b = buckets.get(dKey);
      const st = b ? b.streakStatus : streakHistory[dKey] || 'pending';
      if (st === 'done' || st === 'shield') monthStreakDays += 1;
      if (!b) continue;
      monthTasksTotal += b.tasks.length;
      monthTasksDone += b.tasks.filter((t) => t.done).length;
      monthGoalsTotal += b.goals.length;
    }

    const shiftMonth = (delta) => {
      const next = new Date(_calYear, _calMonth + delta, 1);
      _calYear = next.getFullYear();
      _calMonth = next.getMonth();
      const nextYm = `${_calYear}-${String(_calMonth + 1).padStart(2, '0')}`;
      if (todayKey.startsWith(nextYm)) {
        _calSelectedDate = todayKey;
      } else {
        _calSelectedDate = `${nextYm}-01`;
      }
      renderGrowthCalendar(container, tabParams);
    };

    const headerEl = h(
      'header',
      { class: 'growth-cal-header' },
      h(
        'div',
        { class: 'growth-cal-nav' },
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-sm btn-ghost',
            title: tr('Mes anterior', 'Previous month'),
            onClick: () => shiftMonth(-1),
          },
          iconSvg('chevron-left', 13),
          tr('Mes Anterior', 'Prev Month')
        ),
        h(
          'h1',
          {
            class: 'growth-cal-month-title',
            style: { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '7px' },
          },
          colorIcon('calendar', 16, '#38BDF8'),
          h('span', null, `${getMonthName(_calMonth)} ${_calYear}`),
          buildHelpQBtn(
            tr('¿Cómo usar el Calendario de Desarrollo?', 'How to use the Growth Calendar'),
            tr(
              'Muestra en un calendario mensual todo lo que hiciste y lo que tienes planeado: tareas pendientes, hábitos diarios, días en los que mantuviste tu racha y fechas límite de tus objetivos grandes.',
              'Shows your monthly plan and history in one calendar: upcoming tasks, daily habits, streak days, and big goal deadlines.'
            ),
            tr(
              '1) Haz clic en cualquier día del mes para ver qué hiciste o qué vence ese día. 2) Desde ahí mismo puedes agregar una tarea nueva para esa fecha.',
              '1) Click any day on the calendar to inspect what is scheduled or finished. 2) You can also add a new task directly for that date.'
            )
          )
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-sm btn-ghost',
            title: tr('Ir al mes actual', 'Jump to current month'),
            onClick: () => {
              _calYear = today.getFullYear();
              _calMonth = today.getMonth();
              _calSelectedDate = todayKey;
              renderGrowthCalendar(container, tabParams);
            },
          },
          tr('Hoy', 'Today')
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-sm btn-ghost',
            title: tr('Mes siguiente', 'Next month'),
            onClick: () => shiftMonth(1),
          },
          tr('Mes Siguiente', 'Next Month'),
          iconSvg('chevron-right', 13)
        ),
        buildCalendarModeSwitch('month', () =>
          renderGrowthCalendar(container, { ...tabParams, calMode: growthCalendarSharedState.mode })
        )
      ),
      h(
        'div',
        { class: 'growth-cal-summary' },
        h(
          'div',
          { class: 'growth-cal-stat' },
          h('span', { class: 'growth-cal-stat-label' }, tr('Programadas', 'Scheduled')),
          h('strong', { class: 'growth-cal-stat-val mono' }, String(monthTasksTotal))
        ),
        h(
          'div',
          { class: 'growth-cal-stat' },
          h('span', { class: 'growth-cal-stat-label' }, tr('Completadas', 'Completed')),
          h('strong', { class: 'growth-cal-stat-val mono' }, String(monthTasksDone))
        ),
        h(
          'div',
          { class: 'growth-cal-stat is-streak' },
          colorIcon('flame', 13, '#F97316'),
          h('span', { class: 'growth-cal-stat-label' }, tr('Racha activa', 'Active streak')),
          h('strong', { class: 'growth-cal-stat-val mono' }, `${monthStreakDays} d`)
        ),
        monthGoalsTotal > 0
          ? h(
              'div',
              { class: 'growth-cal-stat' },
              h('span', { class: 'growth-cal-stat-label' }, tr('Objetivos', 'Goals')),
              h('strong', { class: 'growth-cal-stat-val mono' }, String(monthGoalsTotal))
            )
          : null,
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-sm btn-primary',
            onClick: () => openTaskModal(null, 'daily', _selectedAttrFilter, _calSelectedDate),
          },
          iconSvg('plus', 13),
          tr('Programar tarea', 'Schedule task')
        )
      )
    );

    // Grilla mensual de 7 columnas (Lun–Dom)
    const gridCells = [
      ...getWeekdayHeadsMon().map((wd) => h('div', { class: 'cal-weekday-head' }, wd)),
      ...gridDates.map((gd) => {
        const b = buckets.get(gd.key) || {
          tasks: [],
          habits: [],
          goals: [],
          streakStatus: streakHistory[gd.key] || 'pending',
        };
        const hasStreak = b.streakStatus === 'done' || b.streakStatus === 'shield';
        const isTodayCell = gd.key === todayKey;
        const isSelectedCell = gd.key === _calSelectedDate;

        const totalItems = b.tasks.length + b.habits.length + b.goals.length;
        const doneItems =
          b.tasks.filter((x) => x.done).length +
          b.habits.filter((x) => x.done).length +
          b.goals.filter((x) => x.completed).length;

        const cellClasses = ['cal-day-cell'];
        if (gd.isOtherMonth) cellClasses.push('is-other-month');
        if (isTodayCell) cellClasses.push('is-today');
        if (isSelectedCell) cellClasses.push('is-selected');
        if (hasStreak) cellClasses.push('has-streak');
        if (hasStreak || (totalItems > 0 && doneItems === totalItems)) {
          cellClasses.push('is-day-positive');
        } else if (totalItems > 0 && doneItems === 0 && gd.key < todayKey) {
          cellClasses.push('is-day-negative');
        } else if (totalItems > 0) {
          cellClasses.push('is-day-neutral-active');
        }

        const chips = [];
        if (b.birthdays && b.birthdays.length > 0) {
          for (const bCnt of b.birthdays) {
            chips.push(
              h(
                'div',
                {
                  class: 'growth-cal-chip is-birthday',
                  'data-cal-bday-chip': bCnt.id || bCnt.name,
                  style: { display: 'flex', alignItems: 'center', gap: '4px' },
                  title: `${tr('Cumpleaños de', 'Birthday:')} ${bCnt.name}`,
                },
                iconSvg('gift', 10),
                h(
                  'span',
                  { class: 'growth-cal-chip-text', style: { minWidth: '0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } },
                  `🎂 ${bCnt.name}`
                )
              )
            );
          }
        }
        for (const item of b.tasks) {
          const branchTheme = getBranchTheme(item.task.attribute || 'discipline');
          chips.push(
            h(
              'div',
              {
                class: `growth-cal-chip is-task${item.done ? ' is-done' : ''}`,
                style: { display: 'flex', alignItems: 'center', gap: '5px' },
                title: item.task.title,
              },
              h('span', {
                class: 'growth-cal-dot',
                style: {
                  width: '6px',
                  height: '6px',
                  borderRadius: '999px',
                  flexShrink: '0',
                  background: branchTheme.inkColor,
                },
              }),
              h(
                'span',
                {
                  class: 'growth-cal-chip-text',
                  style: { minWidth: '0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
                },
                item.task.academic_tag && ACADEMIC_TAGS[item.task.academic_tag]
                  ? `[${ACADEMIC_TAGS[item.task.academic_tag].label}] ${item.task.title}`
                  : item.task.title
              )
            )
          );
        }
        for (const goal of b.goals) {
          chips.push(
            h(
              'div',
              {
                class: `growth-cal-chip is-goal${goal.done ? ' is-done' : ''}`,
                style: { display: 'flex', alignItems: 'center', gap: '4px' },
                title: `${goal.campaign.name}: ${goal.node.title}`,
              },
              colorIcon(goal.done ? 'check' : 'target', 10, goal.done ? '#34D399' : '#38BDF8'),
              h(
                'span',
                {
                  class: 'growth-cal-chip-text',
                  style: { minWidth: '0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
                },
                goal.node.title
              )
            )
          );
        }
        if (b.habits.length > 0) {
          chips.push(
            h(
              'div',
              {
                class: 'growth-cal-chip is-streak is-done',
                style: { display: 'flex', alignItems: 'center', gap: '4px' },
                title: b.habits.map((hb) => hb.task.title).join(', '),
              },
              colorIcon('repeat', 10, '#10B981'),
              h(
                'span',
                {
                  class: 'growth-cal-chip-text',
                  style: { minWidth: '0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
                },
                b.habits.length === 1 ? b.habits[0].task.title : tr(`${b.habits.length} hábitos`, `${b.habits.length} habits`)
              )
            )
          );
        }

        const maxVisibleChips = 3;
        const visibleChips = chips.slice(0, maxVisibleChips);
        const hiddenCount = Math.max(0, chips.length - maxVisibleChips);

        return h(
          'button',
          {
            type: 'button',
            class: cellClasses.join(' '),
            'data-date': gd.key,
            'aria-pressed': isSelectedCell ? 'true' : 'false',
            onClick: () => {
              _calSelectedDate = gd.key;
              if (gd.isOtherMonth) {
                _calYear = gd.date.getFullYear();
                _calMonth = gd.date.getMonth();
              }
              renderGrowthCalendar(container, tabParams);
            },
          },
          h(
            'div',
            { class: 'cal-day-head' },
            h('span', { class: 'cal-day-num mono' }, String(gd.dayNum)),
            hasStreak
              ? h(
                  'span',
                  {
                    class: 'cal-streak-badge',
                    title: b.streakStatus === 'shield'
                      ? tr('Racha protegida con escudo', 'Streak protected with shield')
                      : tr('Racha cumplida', 'Streak completed'),
                  },
                  colorIcon(b.streakStatus === 'shield' ? 'shield' : 'flame', 10, b.streakStatus === 'shield' ? '#38BDF8' : '#F97316')
                )
              : null
          ),
          h(
            'div',
            { class: 'cal-day-events' },
            ...visibleChips,
            hiddenCount > 0 ? h('span', { class: 'growth-cal-more mono' }, tr(`+${hiddenCount} más`, `+${hiddenCount} more`)) : null
          )
        );
      }),
    ];

    const calendarGridCard = h(
      'section',
      { class: 'visual-section-card growth-cal-grid-card' },
      h('div', { class: 'cal-month-grid growth-cal-grid' }, ...gridCells)
    );

    // Panel de detalle del día seleccionado
    const selBucket = buckets.get(_calSelectedDate) || {
      tasks: [],
      habits: [],
      goals: [],
      streakStatus: streakHistory[_calSelectedDate] || 'pending',
    };
    const isSelToday = _calSelectedDate === todayKey;
    const selStreakLabel =
      selBucket.streakStatus === 'done'
        ? tr('Racha cumplida', 'Streak completed')
        : selBucket.streakStatus === 'shield'
          ? tr('Racha con escudo', 'Shielded streak')
          : selBucket.streakStatus === 'missed'
            ? tr('Sin racha', 'No streak')
            : tr('Pendiente', 'Pending');

    const sortedDayTasks = [...selBucket.tasks].sort((a, b) => {
      const ta = String(a?.task?.due_time || '99:99');
      const tb = String(b?.task?.due_time || '99:99');
      if (ta !== tb) return ta.localeCompare(tb);
      return String(a?.task?.title || '').localeCompare(String(b?.task?.title || ''));
    });

    const taskDetailRows = sortedDayTasks.map((item) => {
      const task = item.task;
      const branchTheme = getBranchTheme(task.attribute || 'discipline');
      const diff = DIFFICULTY_META[task.difficulty] || DIFFICULTY_META.medium;
      const isHabitTask = task.category === 'habit';

      return h(
        'div',
        { class: `growth-cal-detail-item${item.done ? ' is-done' : ''}` },
        h(
          'span',
          { class: `growth-cal-time-slot mono${task.due_time ? ' has-time' : ''}` },
          task.due_time || tr('Día', 'All day')
        ),
        h(
          'button',
          {
            type: 'button',
            class: `day-task-check${item.done ? ' checked' : ''}`,
            disabled: !item.canToggle,
            'aria-label': item.done
              ? term(tr('Desmarcar objetivo', 'Uncheck objective'), tr('Desmarcar tarea', 'Uncheck task'))
              : term(tr('Completar objetivo', 'Complete objective'), tr('Completar tarea', 'Complete task')),
            onClick: async () => {
              if (!item.canToggle) return;
              try {
                if (isHabitTask) {
                  const nextDone = !item.done;
                  if (!habitLog[task.id]) habitLog[task.id] = {};
                  if (nextDone) habitLog[task.id][_calSelectedDate] = true;
                  else delete habitLog[task.id][_calSelectedDate];
                  saveHabitWeekLog(habitLog);
                  await dispatchAction('task.toggle', { id: task.id, completed: nextDone });
                } else {
                  await dispatchAction('task.toggle', { id: task.id, completed: !item.done });
                  if (!item.done) {
                    showToast(
                      pro
                        ? tr(`Completado: ${task.title}`, `Completed: ${task.title}`)
                        : `+${diff.xp} XP · +${diff.credits} CR (${branchTheme.label})`,
                      'success',
                      { undoable: true }
                    );
                  }
                }
              } catch (err) {
                showToast(err.message, 'error');
              }
            },
          },
          item.done ? iconSvg('check', 13) : null
        ),
        h(
          'div',
          { style: { flex: '1', minWidth: '0', display: 'flex', flexDirection: 'column', gap: '3px' } },
          h(
            'span',
            {
              class: 'growth-cal-detail-title',
              style: {
                textDecoration: item.done ? 'line-through' : 'none',
                color: item.done ? 'var(--text-muted)' : 'var(--text-primary)',
              },
            },
            task.title
          ),
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
            h('span', { class: `tag ${branchTheme.tagClass}` }, branchTheme.label),
            buildAcademicTagChip(task.academic_tag),
            task.urgent ? h('span', { class: 'tag tag-amber' }, tr('Urgente', 'Urgent')) : null,
            task.important ? h('span', { class: 'tag tag-cyan' }, tr('Importante', 'Important')) : null,
            h('span', { class: 'tag' }, task.category === 'weekly' ? tr('Semanal', 'Weekly') : isHabitTask ? tr('Hábito', 'Habit') : tr('Diaria', 'Daily'))
          )
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-ghost btn-icon btn-sm',
            title: term(tr('Editar objetivo', 'Edit objective'), tr('Editar tarea', 'Edit task')),
            onClick: () => openTaskModal(task),
          },
          colorIcon('edit', 13, '#38BDF8')
        )
      );
    });

    const goalDetailRows = selBucket.goals.map((g) => {
      const branchTheme = getBranchTheme(g.node.attribute || 'strategy');
      return h(
        'div',
        { class: `growth-cal-detail-item${g.done ? ' is-done' : ''}` },
        h(
          'span',
          {
            class: 'growth-cal-goal-badge',
            style: { color: g.done ? 'var(--ink-emerald)' : branchTheme.inkColor },
          },
          iconSvg(g.done ? 'check-circle' : 'target', 15)
        ),
        h(
          'div',
          { style: { flex: '1', minWidth: '0', display: 'flex', flexDirection: 'column', gap: '2px' } },
          h('span', { class: 'growth-cal-detail-title' }, g.node.title),
          h(
            'span',
            { class: 'sub-hint' },
            `${g.campaign.name} · ${g.dateType === 'completed' ? tr('Completado', 'Completed') : tr('Fecha objetivo', 'Target date')}`
          )
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-sm btn-ghost',
            title: tr('Ver en Mapa de Objetivos', 'View in Goal Tree'),
            onClick: () => {
              bus.emit('navigate.view', {
                viewType: 'missions',
                params: { campaignId: g.campaign.id, nodeId: g.node.id },
              });
            },
          },
          colorIcon('arrow-up-right', 12, '#38BDF8'),
          tr('Árbol', 'Tree')
        )
      );
    });

    const habitDetailRows = habitsList.map((hb) => {
      const branchTheme = getBranchTheme(hb.attribute || 'discipline');
      const isHabitDone = Boolean(
        (habitLog[hb.id] && habitLog[hb.id][_calSelectedDate]) ||
          (habitLedgerNet.get(`${hb.id}::${_calSelectedDate}`) || 0) > 0 ||
          (isSelToday && hb.completed_cycle === todayKey && (Number(hb.habit_count) || 0) > 0)
      );
      return h(
        'div',
        { class: `growth-cal-detail-item${isHabitDone ? ' is-done' : ''}` },
        h(
          'button',
          {
            type: 'button',
            class: `day-task-check${isHabitDone ? ' checked' : ''}`,
            'aria-pressed': isHabitDone ? 'true' : 'false',
            'aria-label': tr(`Marcar hábito ${hb.title}`, `Toggle habit ${hb.title}`),
            onClick: async () => {
              const nextDone = !isHabitDone;
              if (!habitLog[hb.id]) habitLog[hb.id] = {};
              if (nextDone) habitLog[hb.id][_calSelectedDate] = true;
              else delete habitLog[hb.id][_calSelectedDate];
              saveHabitWeekLog(habitLog);
              if (isSelToday) {
                try {
                  if (nextDone || (Number(hb.habit_count) || 0) > 0) {
                    await dispatchAction('task.toggle', { id: hb.id, completed: nextDone });
                    return;
                  }
                } catch (err) {
                  showToast(err.message || tr('No se pudo sincronizar el hábito.', 'Could not sync habit.'), 'error');
                }
              }
              renderGrowthCalendar(container, tabParams);
            },
          },
          isHabitDone ? iconSvg('check', 13) : null
        ),
        h(
          'div',
          { style: { flex: '1', minWidth: '0', display: 'flex', alignItems: 'center', gap: '8px' } },
          h('span', { class: 'habit-week-dot', style: { background: branchTheme.color } }),
          h('span', { class: 'growth-cal-detail-title' }, hb.title)
        ),
        h('span', { class: 'tag' }, isHabitDone ? tr('Hecho', 'Done') : tr('Pendiente', 'Pending'))
      );
    });

    const quickTitleIn = h('input', {
      type: 'text',
      class: 'input',
      'data-cal-quick-title': '1',
      maxlength: '160',
      placeholder: tr('Agendar evento o bloque para este día…', 'Schedule event or time block for this day…'),
    });
    const quickTimeIn = h('input', {
      type: 'time',
      class: 'input mono',
      'data-cal-quick-time': '1',
      title: tr('Hora opcional', 'Optional time'),
    });
    const quickAttrSel = h(
      'select',
      { class: 'select', 'aria-label': tr('Área', 'Area') },
      ...getOrderedAttrKeys().map((k) =>
        h('option', { value: k, selected: (_selectedAttrFilter || 'discipline') === k }, getAttrLabel(k))
      )
    );
    const quickAcTagSel = h(
      'select',
      { class: 'select', 'data-cal-quick-academic-tag': '1', 'aria-label': tr('Etiqueta académica', 'Academic tag') },
      h('option', { value: '' }, tr('Etiqueta opc.', 'Tag opt.')),
      ...Object.values(ACADEMIC_TAGS).map((tag) => h('option', { value: tag.id }, tag.label))
    );
    const submitQuickAgenda = async () => {
      const cleanT = quickTitleIn.value.trim();
      if (!cleanT) {
        showToast(tr('Escribe un título para agendarlo.', 'Enter a title to schedule it.'), 'error');
        return;
      }
      const timeVal = String(quickTimeIn.value || '').trim();
      try {
        await dispatchAction('task.create', {
          title: cleanT,
          category: 'daily',
          difficulty: 'medium',
          attribute: quickAttrSel.value || 'discipline',
          due_date: _calSelectedDate,
          due_time: /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(timeVal) ? timeVal : null,
          academic_tag: quickAcTagSel.value || null,
          subtasks: [],
        });
        quickTitleIn.value = '';
        quickTimeIn.value = '';
        quickAcTagSel.value = '';
        showToast(tr('Agendado en el calendario.', 'Scheduled on calendar.'), 'success', { durationMs: 1800 });
      } catch (err) {
        showToast(err?.message || tr('No se pudo agendar.', 'Could not schedule.'), 'error');
      }
    };
    quickTitleIn.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        void submitQuickAgenda();
      }
    });

    const quickAgendaBar = h(
      'div',
      { class: 'growth-cal-quick-add', 'data-cal-agenda-quick': '1' },
      quickTitleIn,
      h(
        'div',
        { class: 'growth-cal-quick-meta' },
        quickTimeIn,
        quickAttrSel,
        quickAcTagSel,
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-sm btn-primary',
            'data-cal-quick-submit': '1',
            onClick: () => void submitQuickAgenda(),
          },
          iconSvg('plus', 12),
          tr('Agendar', 'Schedule')
        )
      )
    );

    const detailPanel = h(
      'aside',
      { class: 'visual-section-card cal-detail-panel growth-cal-detail' },
      h(
        'div',
        { class: 'growth-cal-detail-head' },
        h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: '4px' } },
          h('h2', { style: { fontSize: '15px', fontWeight: '700', margin: '0', color: 'var(--text-primary)' } }, formatDateHumanEs(_calSelectedDate)),
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
            isSelToday ? h('span', { class: 'tag tag-cyan' }, tr('Hoy', 'Today')) : null,
            h(
              'span',
              {
                class: `tag${selBucket.streakStatus === 'done' || selBucket.streakStatus === 'shield' ? ' tag-cyan' : ''}`,
              },
              selStreakLabel
            )
          )
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-sm btn-ghost',
            onClick: () => openTaskModal(null, 'daily', _selectedAttrFilter, _calSelectedDate),
          },
          iconSvg('edit', 12),
          tr('Avanzado', 'Detailed')
        )
      ),
      quickAgendaBar,
      h(
        'div',
        { class: 'growth-cal-detail-section' },
        h('h3', { class: 'growth-cal-section-title' }, `${tr('Agenda del día', 'Day agenda')} (${selBucket.tasks.length})`),
        taskDetailRows.length > 0
          ? h('div', { class: 'growth-cal-detail-list' }, ...taskDetailRows)
          : h('div', { class: 'sub-hint' }, tr('Sin tareas programadas para este día.', 'No tasks scheduled for this day.'))
      ),
      selBucket.goals.length > 0
        ? h(
            'div',
            { class: 'growth-cal-detail-section' },
            h('h3', { class: 'growth-cal-section-title' }, `${tr('Objetivos vinculados', 'Linked goals')} (${selBucket.goals.length})`),
            h('div', { class: 'growth-cal-detail-list' }, ...goalDetailRows)
          )
        : null,
      selBucket.birthdays && selBucket.birthdays.length > 0
        ? h(
            'div',
            { class: 'growth-cal-detail-section', 'data-cal-bday-section': '1' },
            h('h3', { class: 'growth-cal-section-title' }, `${tr('Cumpleaños', 'Birthdays')} (${selBucket.birthdays.length})`),
            h(
              'div',
              { class: 'growth-cal-detail-list' },
              ...selBucket.birthdays.map((cnt) =>
                h(
                  'div',
                  { class: 'growth-cal-detail-item is-birthday-row' },
                  iconSvg('gift', 15),
                  h(
                    'div',
                    { style: { flex: '1', minWidth: '0', display: 'flex', flexDirection: 'column', gap: '2px' } },
                    h('span', { class: 'growth-cal-detail-title' }, `🎂 ${cnt.name}`),
                    h('span', { class: 'sub-hint' }, [cnt.category, cnt.role || cnt.company].filter(Boolean).join(' · ') || tr('Cumpleaños guardado en Contactos', 'Saved Contact Birthday'))
                  )
                )
              )
            )
          )
        : null,
      habitsList.length > 0
        ? h(
            'div',
            { class: 'growth-cal-detail-section' },
            h('h3', { class: 'growth-cal-section-title' }, `${tr('Hábitos', 'Habits')} (${selBucket.habits.length}/${habitsList.length})`),
            h('div', { class: 'growth-cal-detail-list' }, ...habitDetailRows)
          )
        : null
    );

    container.appendChild(
      h(
        'div',
        { class: 'editorial-scroll' },
        h(
          'div',
          { class: 'editorial-container growth-cal-shell' },
          headerEl,
          h('div', { class: 'growth-cal-layout' }, calendarGridCard, detailPanel)
        )
      )
    );
  });
}

// ============================================================================
// Vista dedicada lateral: Espacio Estudiante vs. Espacio Profesional
// ============================================================================
function buildProfessionalWorkspaceSection(studentWs, onRefresh) {
  const proData = studentWs.professional || { overtime_logs: [], meetings_log: [], okrs: [], certifications: [] };
  const totalOtHours = proData.overtime_logs.reduce((s, r) => s + Number(r.hours || 0), 0);
  const doneCerts = proData.certifications.filter((c) => c.done).length;
  const totalCerts = proData.certifications.length;
  const certsPct = totalCerts > 0 ? Math.round((doneCerts / totalCerts) * 100) : 0;
  const avgOkrPct = proData.okrs.length > 0
    ? Math.round(proData.okrs.reduce((s, o) => s + Number(o.progress_pct || 0), 0) / proData.okrs.length)
    : 0;
  const workSched = Array.isArray(proData.work_schedule) ? proData.work_schedule : [];
  const workContacts = Array.isArray(proData.work_contacts) ? proData.work_contacts : [];
  const workHoursWeek = workSched.reduce((sum, blk) => {
    const [sh, sm] = String(blk.start_time || '00:00').split(':').map(Number);
    const [eh, em] = String(blk.end_time || '00:00').split(':').map(Number);
    const mins = (eh * 60 + em) - (sh * 60 + sm);
    return sum + (mins > 0 ? mins / 60 : 0);
  }, 0);
  const shiftLoadPct = workHoursWeek > 0 ? Math.min(100, Math.round((workHoursWeek / 45) * 100)) : Math.min(100, Math.round(totalOtHours * 5));

  const proRingsRow = h(
    'section',
    {
      class: 'visual-section-card',
      'data-pro-rings': '1',
      style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' },
    },
    ...[
      {
        title: tr('OKRs Trimestrales', 'Quarterly OKRs'),
        pct: avgOkrPct,
        color: '#38BDF8',
        main: `${avgOkrPct}% · ${proData.okrs.length} OKRs`,
        sub: proData.okrs.length > 0 ? tr('Avance promedio de objetivos clave', 'Average key-result progress') : tr('Agrega tus objetivos del trimestre', 'Add quarterly goals'),
      },
      {
        title: tr('Capacitaciones & Certs', 'Certifications & Growth'),
        pct: certsPct,
        color: '#10B981',
        main: `${doneCerts} / ${totalCerts}`,
        sub: totalCerts > 0 ? tr('Cursos y certificaciones completadas', 'Completed courses & certs') : tr('Planifica tu formación continua', 'Track continuous learning'),
      },
      {
        title: tr('Jornada & Horas Extras', 'Work Schedule & Overtime'),
        pct: shiftLoadPct,
        color: '#A78BFA',
        main: `${Number(workHoursWeek.toFixed(1))}h/sem · +${Number(totalOtHours.toFixed(1))}h`,
        sub: tr(`${workSched.length} turnos · ${workContacts.length} contactos clave`, `${workSched.length} shifts · ${workContacts.length} contacts`),
      },
    ].map((ring) =>
      h(
        'div',
        {
          style: {
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            padding: '10px 12px',
            borderRadius: '11px',
            background: 'var(--bg-inset)',
            border: '1px solid var(--border-subtle)',
          },
        },
        h('div', { style: { color: 'var(--text-primary)', flexShrink: '0', display: 'inline-flex' } }, createProgressRingSvg(ring.pct, ring.color, 58)),
        h(
          'div',
          { style: { minWidth: '0', display: 'flex', flexDirection: 'column', gap: '2px' } },
          h('span', { style: { fontSize: '11.5px', color: 'var(--text-secondary)', fontWeight: '600' } }, ring.title),
          h('strong', { class: 'mono', style: { fontSize: '15px', color: ring.color } }, ring.main),
          h('span', { class: 'sub-hint', style: { fontSize: '11px' } }, ring.sub)
        )
      )
    )
  );

  const subTabs = h(
    'div',
    { class: 'seg-group', 'data-pro-ws-tabs': '1' },
    ...[
      ['overtime', `${tr('Horas Extras / Guardias', 'Overtime / On-Call')} (${Number(totalOtHours.toFixed(1))}h)`],
      ['meetings', `${tr('Reuniones 1:1', '1:1 & Feedback')} (${proData.meetings_log.length})`],
      ['okrs', `${tr('OKRs Trimestrales', 'Quarterly OKRs')} (${proData.okrs.length})`],
      ['certs', `${tr('Capacitaciones', 'Certifications')} (${doneCerts}/${proData.certifications.length})`],
      ['work_schedule', `${tr('Horario Laboral', 'Work Schedule')} (${(proData.work_schedule || []).length})`],
      ['work_contacts', `${tr('Contactos Laborales', 'Work Contacts')} (${(proData.work_contacts || []).length})`],
    ].map(([id, lbl]) =>
      h(
        'button',
        {
          type: 'button',
          class: `seg-btn${_proSubTab === id ? ' active' : ''}`,
          'data-pro-ws-tab': id,
          onClick: () => {
            _proSubTab = id;
            onRefresh();
          },
        },
        lbl
      )
    )
  );

  let bodyNode = null;

  if (_proSubTab === 'overtime') {
    const inDate = h('input', { type: 'date', class: 'input mono', value: localDateKey(), 'data-pro-ot-date': '1' });
    const selKind = h(
      'select',
      { class: 'select', 'data-pro-ot-kind': '1' },
      h('option', { value: 'extra' }, tr('Hora Extra', 'Overtime')),
      h('option', { value: 'guardia' }, tr('Guardia', 'On-Call Shift'))
    );
    const inHours = h('input', { type: 'number', class: 'input mono', min: '0.5', max: '48', step: '0.5', value: '2', 'data-pro-ot-hours': '1' });
    const inRate = h('input', { type: 'text', class: 'input', maxlength: '120', 'data-pro-ot-rate': '1', placeholder: tr('Ej. 50% / 100% / Compensatorio', 'e.g. 1.5x / 2x / Time off') });
    const inNotes = h('input', { type: 'text', class: 'input', maxlength: '300', 'data-pro-ot-notes': '1', placeholder: tr('Motivo o proyecto', 'Reason or project') });

    bodyNode = h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '10px' } },
      h(
        'div',
        { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '8px', alignItems: 'end' } },
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Fecha', 'Date')), inDate),
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Tipo', 'Type')), selKind),
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Horas', 'Hours')), inHours),
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Recargo / Modalidad', 'Rate / Comp.')), inRate),
        h('label', { class: 'inspector-field', style: { gridColumn: 'span 2' } }, h('span', { class: 'inspector-label' }, tr('Detalle', 'Notes')), inNotes),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-primary btn-sm',
            'data-pro-ot-add': '1',
            onClick: async () => {
              const hrs = Number(inHours.value || 0);
              if (!Number.isFinite(hrs) || hrs <= 0 || hrs > 48) {
                showToast(tr('Ingresa una cantidad válida de horas (0.5 a 48).', 'Enter valid hours (0.5–48).'), 'error');
                return;
              }
              const nextOt = [
                {
                  id: `ot-${Date.now().toString(36)}`,
                  date: inDate.value || localDateKey(),
                  kind: selKind.value === 'guardia' ? 'guardia' : 'extra',
                  hours: hrs,
                  rate_note: inRate.value.trim(),
                  notes: inNotes.value.trim(),
                },
                ...proData.overtime_logs,
              ];
              try {
                await dispatchAction('growth.student.save', { professional: { overtime_logs: nextOt } });
                showToast(tr(`+${hrs}h registradas.`, `+${hrs}h logged.`), 'success', { durationMs: 1800 });
              } catch (err) {
                showToast(err.message, 'error');
              }
            },
          },
          iconSvg('plus', 13),
          tr('Registrar horas', 'Log hours')
        )
      ),
      proData.overtime_logs.length > 0
        ? h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
            ...proData.overtime_logs.map((row) =>
              h(
                'div',
                { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--border-subtle)', flexWrap: 'wrap' } },
                h(
                  'div',
                  { style: { display: 'flex', flexDirection: 'column', gap: '2px', flex: '1', minWidth: '0' } },
                  h(
                    'div',
                    { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
                    h('span', { class: row.kind === 'guardia' ? 'tag amber' : 'tag tag-cyan' }, row.kind === 'guardia' ? tr('Guardia', 'On-Call') : tr('Hora Extra', 'Overtime')),
                    h('strong', { class: 'mono', style: { fontSize: '12.5px' } }, `${row.date} · ${row.hours} hs`),
                    row.rate_note ? h('span', { class: 'tag' }, row.rate_note) : null
                  ),
                  row.notes ? h('span', { class: 'sub-hint' }, row.notes) : null
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'btn btn-ghost btn-xs',
                    onClick: async () => {
                      const nextOt = proData.overtime_logs.filter((x) => x.id !== row.id);
                      await dispatchAction('growth.student.save', { professional: { overtime_logs: nextOt } });
                    },
                  },
                  '×'
                )
              )
            )
          )
        : h('span', { class: 'sub-hint' }, tr('Sin horas extras ni guardias cargadas todavía.', 'No overtime or on-call shifts logged yet.'))
    );
  } else if (_proSubTab === 'meetings') {
    const inDate = h('input', { type: 'date', class: 'input mono', value: localDateKey(), 'data-pro-mt-date': '1' });
    const inPerson = h('input', { type: 'text', class: 'input', maxlength: '120', 'data-pro-mt-person': '1', placeholder: tr('Con quién (Líder, Par, Cliente)', 'With whom (Manager, Peer)') });
    const inTopic = h('input', { type: 'text', class: 'input', maxlength: '200', 'data-pro-mt-topic': '1', placeholder: tr('Tema central de la reunión', 'Meeting main topic') });
    const inFeedback = h('input', { type: 'text', class: 'input', maxlength: '600', 'data-pro-mt-feedback': '1', placeholder: tr('Feedback recibido / acuerdos clave', 'Feedback / key takeaways') });
    const inActions = h('input', { type: 'text', class: 'input', maxlength: '600', 'data-pro-mt-actions': '1', placeholder: tr('Acciones siguientes (opc.)', 'Follow-up actions (opt.)') });

    bodyNode = h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '10px' } },
      h(
        'div',
        { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '8px', alignItems: 'end' } },
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Fecha', 'Date')), inDate),
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Participante / Líder', 'Participant / Lead')), inPerson),
        h('label', { class: 'inspector-field', style: { gridColumn: 'span 2' } }, h('span', { class: 'inspector-label' }, tr('Tema / Agenda', 'Topic')), inTopic),
        h('label', { class: 'inspector-field', style: { gridColumn: 'span 2' } }, h('span', { class: 'inspector-label' }, tr('Feedback & Conclusiones', 'Feedback & Takeaways')), inFeedback),
        h('label', { class: 'inspector-field', style: { gridColumn: 'span 2' } }, h('span', { class: 'inspector-label' }, tr('Acciones siguientes', 'Next steps')), inActions),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-primary btn-sm',
            'data-pro-mt-add': '1',
            onClick: async () => {
              if (!inPerson.value.trim() || !inTopic.value.trim()) {
                showToast(tr('Completá participante y tema de la reunión.', 'Enter participant and topic.'), 'error');
                return;
              }
              const nextMt = [
                {
                  id: `mt-${Date.now().toString(36)}`,
                  date: inDate.value || localDateKey(),
                  person: inPerson.value.trim(),
                  topic: inTopic.value.trim(),
                  feedback: inFeedback.value.trim(),
                  action_items: inActions.value.trim(),
                },
                ...proData.meetings_log,
              ];
              try {
                await dispatchAction('growth.student.save', { professional: { meetings_log: nextMt } });
                showToast(tr('Reunión 1:1 guardada.', '1:1 meeting logged.'), 'success', { durationMs: 1800 });
              } catch (err) {
                showToast(err.message, 'error');
              }
            },
          },
          iconSvg('plus', 13),
          tr('Guardar 1:1', 'Save 1:1')
        )
      ),
      proData.meetings_log.length > 0
        ? h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
            ...proData.meetings_log.map((m) =>
              h(
                'div',
                { style: { padding: '9px 11px', borderRadius: '9px', border: '1px solid var(--border-subtle)', display: 'flex', flexDirection: 'column', gap: '4px' } },
                h(
                  'div',
                  { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' } },
                  h('strong', { style: { fontSize: '12.5px' } }, `${m.date} · ${m.person} — ${m.topic}`),
                  h(
                    'button',
                    {
                      type: 'button',
                      class: 'btn btn-ghost btn-xs',
                      onClick: async () => {
                        const nextMt = proData.meetings_log.filter((x) => x.id !== m.id);
                        await dispatchAction('growth.student.save', { professional: { meetings_log: nextMt } });
                      },
                    },
                    '×'
                  )
                ),
                m.feedback ? h('div', { class: 'sub-hint' }, `${tr('Feedback', 'Feedback')}: ${m.feedback}`) : null,
                m.action_items ? h('div', { class: 'sub-hint', style: { color: '#38BDF8' } }, `${tr('Acuerdos', 'Actions')}: ${m.action_items}`) : null
              )
            )
          )
        : h('span', { class: 'sub-hint' }, tr('Todavía no registraste reuniones 1:1 ni sesiones de feedback.', 'No 1:1 meetings or feedback notes logged yet.'))
    );
  } else if (_proSubTab === 'okrs') {
    const defaultQuarter = `${new Date().getFullYear()}-Q${Math.floor(new Date().getMonth() / 3) + 1}`;
    const inQuarter = h('input', { type: 'text', class: 'input mono', maxlength: '32', value: defaultQuarter, 'data-pro-okr-quarter': '1' });
    const inObj = h('input', { type: 'text', class: 'input', maxlength: '200', 'data-pro-okr-obj': '1', placeholder: tr('Objetivo trimestral (ej. Reducir tiempos de entrega)', 'Quarterly Objective') });
    const inKr = h('input', { type: 'text', class: 'input', maxlength: '240', 'data-pro-okr-kr': '1', placeholder: tr('Resultado clave medible (ej. Bajar ciclo de 5d a 2d)', 'Measurable Key Result') });
    const inPct = h('input', { type: 'number', class: 'input mono', min: '0', max: '100', value: '0', 'data-pro-okr-pct': '1' });

    bodyNode = h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '10px' } },
      h(
        'div',
        { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
        h('span', { class: 'sub-hint' }, tr('Define objetivos trimestrales de desempeño con resultado clave cuantificable.', 'Define quarterly performance objectives with measurable key results.')),
        h('span', { class: 'tag tag-cyan mono' }, `${tr('Avance promedio', 'Avg progress')}: ${avgOkrPct}%`)
      ),
      h(
        'div',
        { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '8px', alignItems: 'end' } },
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Trimestre', 'Quarter')), inQuarter),
        h('label', { class: 'inspector-field', style: { gridColumn: 'span 2' } }, h('span', { class: 'inspector-label' }, tr('Objetivo (O)', 'Objective (O)')), inObj),
        h('label', { class: 'inspector-field', style: { gridColumn: 'span 2' } }, h('span', { class: 'inspector-label' }, tr('Resultado Clave (KR)', 'Key Result (KR)')), inKr),
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Avance (%)', 'Progress (%)')), inPct),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-primary btn-sm',
            'data-pro-okr-add': '1',
            onClick: async () => {
              if (!inObj.value.trim() || !inKr.value.trim()) {
                showToast(tr('Completa el Objetivo y su Resultado Clave.', 'Enter both Objective and Key Result.'), 'error');
                return;
              }
              const pctVal = Math.max(0, Math.min(100, Number(inPct.value || 0)));
              const nextOkrs = [
                {
                  id: `okr-${Date.now().toString(36)}`,
                  quarter: inQuarter.value.trim() || defaultQuarter,
                  objective: inObj.value.trim(),
                  key_result: inKr.value.trim(),
                  progress_pct: pctVal,
                },
                ...proData.okrs,
              ];
              try {
                await dispatchAction('growth.student.save', { professional: { okrs: nextOkrs } });
                showToast(tr('OKR laboral agregado.', 'Quarterly OKR added.'), 'success', { durationMs: 1800 });
              } catch (err) {
                showToast(err.message, 'error');
              }
            },
          },
          iconSvg('plus', 13),
          tr('Agregar OKR', 'Add OKR')
        )
      ),
      proData.okrs.length > 0
        ? h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
            ...proData.okrs.map((o) =>
              h(
                'div',
                { style: { padding: '9px 11px', borderRadius: '9px', border: '1px solid var(--border-subtle)', display: 'flex', flexDirection: 'column', gap: '6px' } },
                h(
                  'div',
                  { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
                  h(
                    'div',
                    { style: { display: 'flex', alignItems: 'center', gap: '7px', flex: '1', minWidth: '0' } },
                    h('span', { class: 'tag tag-cyan mono' }, o.quarter),
                    h('strong', { style: { fontSize: '13px' } }, o.objective)
                  ),
                  h(
                    'div',
                    { style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
                    h('span', { class: 'mono', style: { fontSize: '12px', fontWeight: '700', color: o.progress_pct >= 80 ? '#10B981' : '#38BDF8' } }, `${o.progress_pct}%`),
                    h(
                      'button',
                      {
                        type: 'button',
                        class: 'btn btn-ghost btn-xs',
                        title: tr('+10% avance', '+10% progress'),
                        onClick: async () => {
                          const nextOkrs = proData.okrs.map((item) =>
                            item.id === o.id ? { ...item, progress_pct: Math.min(100, Number(item.progress_pct || 0) + 10) } : item
                          );
                          await dispatchAction('growth.student.save', { professional: { okrs: nextOkrs } });
                        },
                      },
                      '+10%'
                    ),
                    h(
                      'button',
                      {
                        type: 'button',
                        class: 'btn btn-ghost btn-xs',
                        onClick: async () => {
                          const nextOkrs = proData.okrs.filter((x) => x.id !== o.id);
                          await dispatchAction('growth.student.save', { professional: { okrs: nextOkrs } });
                        },
                      },
                      '×'
                    )
                  )
                ),
                h('div', { class: 'sub-hint' }, `KR: ${o.key_result}`),
                h(
                  'div',
                  { class: 'attr-visual-bar', style: { width: '100%', height: '6px' } },
                  h('div', { class: 'attr-visual-fill', style: { width: `${Math.max(3, o.progress_pct)}%`, background: o.progress_pct >= 80 ? '#10B981' : '#38BDF8' } })
                )
              )
            )
          )
        : h('span', { class: 'sub-hint' }, tr('Todavía no cargaste OKRs trimestrales.', 'No quarterly OKRs added yet.'))
    );
  } else if (_proSubTab !== 'work_schedule' && _proSubTab !== 'work_contacts') {
    const inTitle = h('input', { type: 'text', class: 'input', maxlength: '180', 'data-pro-cert-title': '1', placeholder: tr('Ej. Certificación Cloud / Curso Liderazgo', 'e.g. Cloud Certification / Course') });
    const inProvider = h('input', { type: 'text', class: 'input', maxlength: '120', 'data-pro-cert-provider': '1', placeholder: tr('Plataforma / Entidad (opc.)', 'Provider / Org (opt.)') });
    const inTarget = h('input', { type: 'date', class: 'input mono', 'data-pro-cert-date': '1' });

    bodyNode = h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '10px' } },
      h(
        'div',
        { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '8px', alignItems: 'end' } },
        h('label', { class: 'inspector-field', style: { gridColumn: 'span 2' } }, h('span', { class: 'inspector-label' }, tr('Capacitación / Certificación', 'Training / Certification')), inTitle),
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Institución / Plataforma', 'Provider')), inProvider),
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Fecha objetivo', 'Target date')), inTarget),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-primary btn-sm',
            'data-pro-cert-add': '1',
            onClick: async () => {
              if (!inTitle.value.trim()) {
                showToast(tr('Ingresa el nombre de la capacitación o certificación.', 'Enter training title.'), 'error');
                return;
              }
              const nextCerts = [
                {
                  id: `cert-${Date.now().toString(36)}`,
                  title: inTitle.value.trim(),
                  provider: inProvider.value.trim(),
                  target_date: inTarget.value || null,
                  done: false,
                },
                ...proData.certifications,
              ];
              try {
                await dispatchAction('growth.student.save', { professional: { certifications: nextCerts } });
                showToast(tr('Capacitación agregada.', 'Training item added.'), 'success', { durationMs: 1800 });
              } catch (err) {
                showToast(err.message, 'error');
              }
            },
          },
          iconSvg('plus', 13),
          tr('Agregar al checklist', 'Add item')
        )
      ),
      proData.certifications.length > 0
        ? h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
            ...proData.certifications.map((cert) =>
              h(
                'div',
                { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--border-subtle)' } },
                h(
                  'label',
                  { style: { display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', flex: '1', minWidth: '0' } },
                  h('input', {
                    type: 'checkbox',
                    checked: Boolean(cert.done),
                    onChange: async () => {
                      const nextCerts = proData.certifications.map((c) => (c.id === cert.id ? { ...c, done: !c.done } : c));
                      await dispatchAction('growth.student.save', { professional: { certifications: nextCerts } });
                    },
                  }),
                  h('span', { style: { textDecoration: cert.done ? 'line-through' : 'none', opacity: cert.done ? '0.68' : '1', fontWeight: '600', fontSize: '12.5px' } }, cert.title),
                  cert.provider ? h('span', { class: 'tag' }, cert.provider) : null,
                  cert.target_date ? h('span', { class: 'sub-hint mono' }, cert.target_date) : null
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'btn btn-ghost btn-xs',
                    onClick: async () => {
                      const nextCerts = proData.certifications.filter((c) => c.id !== cert.id);
                      await dispatchAction('growth.student.save', { professional: { certifications: nextCerts } });
                    },
                  },
                  '×'
                )
              )
            )
          )
        : h('span', { class: 'sub-hint' }, tr('Todavía no cargaste capacitaciones o certificaciones.', 'No trainings or certifications listed yet.'))
    );
  } else if (_proSubTab === 'work_schedule') {
    const workSched = Array.isArray(proData.work_schedule) ? proData.work_schedule : [];
    const MOD_LABELS = { oficina: tr('Oficina', 'On-site'), remoto: tr('Remoto', 'Remote'), hibrido: tr('Híbrido', 'Hybrid'), guardia: tr('Guardia', 'On-Call') };
    const MOD_COLORS = { oficina: '#38BDF8', remoto: '#10B981', hibrido: '#A78BFA', guardia: '#F59E0B' };
    const selDay = h('select', { class: 'select', 'data-pro-ws-day': '1' }, ...SCHEDULE_DAYS.map((d) => h('option', { value: d.id }, isEn() ? d.en : d.label)));
    const inStart = h('input', { type: 'time', class: 'input mono', value: '09:00', 'data-pro-ws-start': '1' });
    const inEnd = h('input', { type: 'time', class: 'input mono', value: '18:00', 'data-pro-ws-end': '1' });
    const inTitle = h('input', { type: 'text', class: 'input', maxlength: '120', 'data-pro-ws-title': '1', placeholder: tr('Ej. Jornada habitual / Turno tarde', 'e.g. Core shift / Morning block') });
    const selMod = h('select', { class: 'select', 'data-pro-ws-mod': '1' }, ...Object.entries(MOD_LABELS).map(([k, v]) => h('option', { value: k }, v)));
    const inArea = h('input', { type: 'text', class: 'input', maxlength: '140', 'data-pro-ws-area': '1', placeholder: tr('Equipo, sede o enlace (opc.)', 'Team, office or link (opt.)') });

    bodyNode = h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '10px' } },
      h(
        'div',
        { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(135px, 1fr))', gap: '8px', alignItems: 'end' } },
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Día', 'Day')), selDay),
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Entrada', 'Start')), inStart),
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Salida', 'End')), inEnd),
        h('label', { class: 'inspector-field', style: { gridColumn: 'span 2' } }, h('span', { class: 'inspector-label' }, tr('Bloque / Turno', 'Shift / Block')), inTitle),
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Modalidad', 'Modality')), selMod),
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Área / Sede', 'Team / Office')), inArea),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-primary btn-sm',
            'data-pro-ws-add': '1',
            onClick: async () => {
              if (!inTitle.value.trim()) {
                showToast(tr('Ingresa el nombre del turno o jornada.', 'Enter shift or block title.'), 'error');
                return;
              }
              const nextWs = [
                ...workSched,
                {
                  id: `pws-${Date.now().toString(36)}`,
                  day: selDay.value || 'lun',
                  start_time: inStart.value || '09:00',
                  end_time: inEnd.value || '18:00',
                  title: inTitle.value.trim(),
                  modality: selMod.value || 'oficina',
                  area: inArea.value.trim(),
                },
              ];
              await dispatchAction('growth.student.save', { professional: { work_schedule: nextWs } });
              showToast(tr('Horario laboral agregado.', 'Work block added.'), 'success', { durationMs: 1700 });
            },
          },
          iconSvg('plus', 13),
          tr('Agregar horario', 'Add shift')
        )
      ),
      h(
        'div',
        { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '8px' } },
        ...SCHEDULE_DAYS.map((dayObj) => {
          const blocks = workSched.filter((b) => b.day === dayObj.id).sort((a, b) => String(a.start_time).localeCompare(String(b.start_time)));
          return h(
            'div',
            { style: { padding: '8px', borderRadius: '9px', border: '1px solid var(--border-subtle)', background: 'var(--bg-inset)', display: 'flex', flexDirection: 'column', gap: '6px' } },
            h('strong', { style: { fontSize: '12px', color: 'var(--text-primary)' } }, isEn() ? dayObj.en : dayObj.label),
            blocks.length === 0
              ? h('span', { class: 'sub-hint', style: { fontSize: '11px' } }, tr('Libre', 'Off'))
              : blocks.map((blk) => {
                  const col = MOD_COLORS[blk.modality] || '#38BDF8';
                  return h(
                    'div',
                    { style: { padding: '5px 7px', borderRadius: '7px', borderLeft: `3px solid ${col}`, background: 'var(--bg-elevated)', display: 'flex', flexDirection: 'column', gap: '2px' } },
                    h(
                      'div',
                      { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' } },
                      h('span', { class: 'mono', style: { fontSize: '10.5px', color: col, fontWeight: '700' } }, `${blk.start_time}–${blk.end_time}`),
                      h(
                        'button',
                        {
                          type: 'button',
                          class: 'btn btn-ghost btn-xs',
                          onClick: () => dispatchAction('growth.student.save', { professional: { work_schedule: workSched.filter((x) => x.id !== blk.id) } }),
                        },
                        '×'
                      )
                    ),
                    h('strong', { style: { fontSize: '11.5px' } }, blk.title),
                    h('span', { class: 'sub-hint', style: { fontSize: '10.5px' } }, `${MOD_LABELS[blk.modality] || blk.modality}${blk.area ? ` · ${blk.area}` : ''}`)
                  );
                })
          );
        })
      )
    );
  } else if (_proSubTab === 'work_contacts') {
    const workContacts = Array.isArray(proData.work_contacts) ? proData.work_contacts : [];
    const inCName = h('input', { type: 'text', class: 'input', maxlength: '120', 'data-pro-wc-name': '1', placeholder: tr('Nombre / Referente', 'Name / Contact') });
    const inCRole = h('input', { type: 'text', class: 'input', maxlength: '120', 'data-pro-wc-role': '1', placeholder: tr('Cargo o rol (ej. RRHH, Cliente)', 'Role (e.g. HR, Client)') });
    const inCTeam = h('input', { type: 'text', class: 'input', maxlength: '120', 'data-pro-wc-team': '1', placeholder: tr('Empresa o área', 'Company or department') });
    const inCInfo = h('input', { type: 'text', class: 'input', maxlength: '160', 'data-pro-wc-info': '1', placeholder: tr('Tel / Email / Interno', 'Phone / Email / Ext.') });
    const inCHours = h('input', { type: 'text', class: 'input', maxlength: '180', 'data-pro-wc-hours': '1', placeholder: tr('Horario de atención (ej. Lun–Vie 9–17)', 'Availability (e.g. Mon–Fri 9–5)') });

    bodyNode = h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '10px' } },
      h(
        'div',
        { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '8px', alignItems: 'end' } },
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Nombre', 'Name')), inCName),
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Rol / Cargo', 'Role')), inCRole),
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Área / Empresa', 'Team / Org')), inCTeam),
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Contacto (Tel / Mail)', 'Phone / Email')), inCInfo),
        h('label', { class: 'inspector-field', style: { gridColumn: 'span 2' } }, h('span', { class: 'inspector-label' }, tr('Disponibilidad', 'Hours')), inCHours),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-primary btn-sm',
            'data-pro-wc-add': '1',
            onClick: async () => {
              if (!inCName.value.trim()) {
                showToast(tr('Ingresa el nombre del contacto laboral.', 'Enter contact name.'), 'error');
                return;
              }
              const nextWc = [
                {
                  id: `pwc-${Date.now().toString(36)}`,
                  name: inCName.value.trim(),
                  role: inCRole.value.trim() || tr('Referente', 'Contact'),
                  team: inCTeam.value.trim(),
                  contact: inCInfo.value.trim(),
                  hours_note: inCHours.value.trim(),
                },
                ...workContacts,
              ];
              await dispatchAction('growth.student.save', { professional: { work_contacts: nextWc } });
              showToast(tr('Contacto laboral agregado.', 'Work contact saved.'), 'success', { durationMs: 1700 });
            },
          },
          iconSvg('plus', 13),
          tr('Guardar contacto', 'Save contact')
        )
      ),
      workContacts.length > 0
        ? h(
            'div',
            { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '8px' } },
            ...workContacts.map((c) =>
              h(
                'div',
                { style: { padding: '10px 12px', borderRadius: '10px', border: '1px solid var(--border-subtle)', background: 'var(--bg-inset)', display: 'flex', flexDirection: 'column', gap: '4px' } },
                h(
                  'div',
                  { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' } },
                  h('strong', { style: { fontSize: '13px', color: 'var(--text-primary)' } }, c.name),
                  h('button', { type: 'button', class: 'btn btn-ghost btn-xs', onClick: () => dispatchAction('growth.student.save', { professional: { work_contacts: workContacts.filter((x) => x.id !== c.id) } }) }, '×')
                ),
                h('div', { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } }, h('span', { class: 'tag tag-cyan' }, c.role), c.team ? h('span', { class: 'sub-hint' }, c.team) : null),
                c.contact ? h('div', { class: 'mono', style: { fontSize: '11.5px', color: '#38BDF8' } }, c.contact) : null,
                c.hours_note ? h('div', { class: 'sub-hint' }, c.hours_note) : null
              )
            )
          )
        : h('span', { class: 'sub-hint' }, tr('Sin contactos laborales cargados (clientes, RRHH, líderes o colegas clave).', 'No work contacts added yet (clients, HR, leads, peers).'))
    );
  }

  const mainProCard = h(
    'section',
    { class: 'visual-section-card', 'data-professional-workspace': '1', 'data-pro-space-card': '1', style: { gap: '12px' } },
    h(
      'div',
      { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' } },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
        colorIcon('briefcase', 16, '#10B981'),
        h('h2', { style: { margin: '0', fontSize: '15px', fontWeight: '700', color: 'var(--text-primary)' } }, tr('Espacio Profesional · Trabajo y Carrera', 'Pro Space · Work & Career')),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-xs btn-soft',
            'data-open-ops-atlas': '1',
            style: { marginLeft: '6px' },
            onClick: () => window.__aegisNavigateToApp?.('growth', 'growth-atlas', { mode: 'ops' }),
          },
          iconSvg('globe', 12),
          tr('Atlas & Husos Horarios [Ag-47]', 'Atlas & Timezones [Ag-47]')
        )
      ),
      subTabs
    ),
    bodyNode
  );

  const quickShiftStrip = h(
    'section',
    { class: 'visual-section-card', 'data-pro-quick-overview': '1', style: { gap: '12px' } },
    h(
      'div',
      { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '14px', alignItems: 'start' } },
      h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
        h(
          'div',
          { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' } },
          h('strong', { style: { fontSize: '13.5px', color: 'var(--text-primary)' } }, tr('Panorama Semanal de Turnos', 'Weekly Shift Snapshot')),
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost btn-xs',
              onClick: () => {
                _proSubTab = 'work_schedule';
                onRefresh();
              },
            },
            tr('Editar horario', 'Edit schedule')
          )
        ),
        h(
          'div',
          { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(96px, 1fr))', gap: '6px' } },
          ...SCHEDULE_DAYS.map((dayObj) => {
            const blks = workSched.filter((b) => b.day === dayObj.id);
            return h(
              'div',
              { style: { padding: '7px 8px', borderRadius: '8px', border: '1px solid var(--border-hairline)', background: 'var(--bg-inset)', display: 'flex', flexDirection: 'column', gap: '3px' } },
              h('span', { style: { fontSize: '11px', fontWeight: '700', color: 'var(--text-primary)' } }, (isEn() ? dayObj.en : dayObj.label).slice(0, 3)),
              blks.length > 0
                ? h('span', { class: 'mono', style: { fontSize: '10.5px', color: 'var(--ink-cyan)' } }, `${blks[0].start_time}–${blks[0].end_time}${blks.length > 1 ? ` (+${blks.length - 1})` : ''}`)
                : h('span', { class: 'sub-hint', style: { fontSize: '10.5px' } }, tr('Libre', 'Off'))
            );
          })
        )
      ),
      h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
        h(
          'div',
          { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' } },
          h('strong', { style: { fontSize: '13.5px', color: 'var(--text-primary)' } }, tr('Red de Contactos Clave', 'Key Work Contacts')),
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost btn-xs',
              onClick: () => {
                _proSubTab = 'work_contacts';
                onRefresh();
              },
            },
            tr('Gestionar', 'Manage')
          )
        ),
        workContacts.length > 0
          ? h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
              ...workContacts.slice(0, 4).map((c) =>
                h(
                  'div',
                  { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', padding: '7px 10px', borderRadius: '8px', border: '1px solid var(--border-hairline)', background: 'var(--bg-inset)' } },
                  h(
                    'div',
                    { style: { display: 'flex', alignItems: 'center', gap: '6px', minWidth: '0', flexWrap: 'wrap' } },
                    h('strong', { style: { fontSize: '12px', color: 'var(--text-primary)' } }, c.name),
                    c.role ? h('span', { class: 'tag tag-cyan', style: { fontSize: '10px' } }, c.role) : null
                  ),
                  c.contact ? h('span', { class: 'mono', style: { fontSize: '11px', color: 'var(--ink-cyan)' } }, c.contact) : null
                )
              )
            )
          : h('span', { class: 'sub-hint' }, tr('Aún no agregaste contactos en Espacio Profesional.', 'No work contacts added yet.'))
      )
    )
  );

  return h(
    'div',
    { 'data-pro-bento': '1', style: { display: 'flex', flexDirection: 'column', gap: '14px' } },
    proRingsRow,
    mainProCard,
    quickShiftStrip
  );
}

function createProgressRingSvg(pct, color = '#38BDF8', size = 58) {
  const safePct = Math.max(0, Math.min(100, Number(pct) || 0));
  const stroke = 5;
  const radius = (size - stroke) / 2;
  const circ = 2 * Math.PI * radius;
  const offset = circ * (1 - safePct / 100);
  const cx = size / 2;
  const svgNode = svg(
    'svg',
    { width: String(size), height: String(size), viewBox: `0 0 ${size} ${size}` },
    svg('circle', {
      cx: String(cx),
      cy: String(cx),
      r: String(radius),
      fill: 'none',
      stroke: 'rgba(148, 163, 184, 0.2)',
      'stroke-width': String(stroke),
    }),
    svg('circle', {
      cx: String(cx),
      cy: String(cx),
      r: String(radius),
      fill: 'none',
      stroke: color,
      'stroke-width': String(stroke),
      'stroke-linecap': 'round',
      'stroke-dasharray': circ.toFixed(2),
      'stroke-dashoffset': offset.toFixed(2),
      transform: `rotate(-90 ${cx} ${cx})`,
    }),
    svg(
      'text',
      {
        x: String(cx),
        y: String(cx + 4),
        'text-anchor': 'middle',
        fill: 'currentColor',
        'font-size': '12',
        'font-weight': '700',
      },
      `${Math.round(safePct)}%`
    )
  );
  return svgNode;
}

function buildStudentBentoWorkspace(cs, studentWs, onRefresh) {
  const allTasks = (cs?.tasks || []).filter((t) => !t.deleted_at);
  const intern = studentWs.internship;
  const totalLoggedHours = Number(intern.logs.reduce((acc, item) => acc + (Number(item.hours) || 0), 0).toFixed(2));
  const goalHours = Math.max(1, Number(intern.goal_hours || 200));
  const internPct = Math.min(100, Math.round((totalLoggedHours / goalHours) * 100));

  const academicTasks = allTasks
    .filter((t) => ACADEMIC_TAGS[String(t.academic_tag || '').toLowerCase()])
    .sort((a, b) => String(getTaskDueDate(a) || '9999-99-99').localeCompare(String(getTaskDueDate(b) || '9999-99-99')));
  const academicDone = academicTasks.filter((t) => Boolean(t.completed_cycle)).length;
  const academicPct = academicTasks.length > 0 ? Math.round((academicDone / academicTasks.length) * 100) : 100;

  const studyHabits = allTasks.filter((t) => t.category === 'habit' || t.attribute === 'intellect');
  const todayStr = localDateKey();
  const studyHabitsDone = studyHabits.filter((t) =>
    t.category === 'habit' ? Boolean(t.completed_cycle === todayStr || t.completed_cycle) : Boolean(t.completed_cycle)
  ).length;
  const studyPct = studyHabits.length > 0 ? Math.round((studyHabitsDone / studyHabits.length) * 100) : 0;

  // 1. Cabecera Bento con 3 Anillos de Progreso
  const ringsRow = h(
    'section',
    {
      class: 'visual-section-card',
      'data-student-rings': '1',
      'data-student-workspace': '1',
      style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' },
    },
    ...[
      {
        title: tr('Horas de Práctica', 'Internship Hours'),
        pct: internPct,
        color: '#38BDF8',
        main: `${totalLoggedHours} / ${goalHours} hs`,
        sub: intern.institution || tr('Bitácora acumulada hacia tu meta', 'Logged hours toward target'),
      },
      {
        title: tr('Entregas & Parciales al Día', 'Academic Deliverables'),
        pct: academicPct,
        color: '#F59E0B',
        main: `${academicDone} / ${academicTasks.length}`,
        sub: academicTasks.length > 0 ? tr('Exámenes, TPs e informes al día', 'Exams, papers & reports') : tr('Sin pendientes académicos', 'All clear'),
      },
      {
        title: tr('Hábitos de Estudio', 'Study Habits'),
        pct: studyPct,
        color: '#10B981',
        main: `${studyHabitsDone} / ${studyHabits.length}`,
        sub: tr('Rutinas y bloques de intelecto activos', 'Active study & intellect routines'),
      },
    ].map((ring) =>
      h(
        'div',
        {
          style: {
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            padding: '10px 12px',
            borderRadius: '11px',
            background: 'var(--bg-inset)',
            border: '1px solid var(--border-subtle)',
          },
        },
        h('div', { style: { color: 'var(--text-primary)', flexShrink: '0', display: 'inline-flex' } }, createProgressRingSvg(ring.pct, ring.color, 58)),
        h(
          'div',
          { style: { minWidth: '0', display: 'flex', flexDirection: 'column', gap: '2px' } },
          h('span', { style: { fontSize: '11.5px', color: 'var(--text-secondary)', fontWeight: '600' } }, ring.title),
          h('strong', { class: 'mono', style: { fontSize: '15px', color: ring.color } }, ring.main),
          h('span', { class: 'sub-hint', style: { fontSize: '11px' } }, ring.sub)
        )
      )
    )
  );

  // 2. Tarjeta dividida: Calendario Académico + Próximas Entregas con cuenta regresiva
  if (!_studentCalCursor) _studentCalCursor = todayStr.slice(0, 7);
  const [calYear, calMonth] = _studentCalCursor.split('-').map((n) => Number(n));
  const firstDay = new Date(calYear, calMonth - 1, 1);
  const daysInMonth = new Date(calYear, calMonth, 0).getDate();
  const startWeekday = (firstDay.getDay() + 6) % 7; // Lunes = 0
  const acByDate = new Map();
  for (const tk of academicTasks) {
    const dt = getTaskDueDate(tk);
    if (!dt) continue;
    if (!acByDate.has(dt)) acByDate.set(dt, []);
    acByDate.get(dt).push(tk);
  }
  const shiftCalMonth = (delta) => {
    const dt = new Date(calYear, calMonth - 1 + delta, 1);
    _studentCalCursor = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
    onRefresh();
  };
  const calCells = [];
  for (let i = 0; i < startWeekday; i += 1) {
    calCells.push(h('div', { style: { minHeight: '34px' } }));
  }
  for (let day = 1; day <= daysInMonth; day += 1) {
    const iso = `${_studentCalCursor}-${String(day).padStart(2, '0')}`;
    const events = acByDate.get(iso) || [];
    const isToday = iso === todayStr;
    const firstTag = events[0] ? ACADEMIC_TAGS[String(events[0].academic_tag || '').toLowerCase()] : null;
    calCells.push(
      h(
        'div',
        {
          title: events.map((e) => e.title).join(' · ') || iso,
          style: {
            minHeight: '34px',
            borderRadius: '7px',
            padding: '3px',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '2px',
            fontSize: '11.5px',
            border: isToday ? '1px solid #38BDF8' : firstTag ? `1px solid ${firstTag.color}` : '1px solid var(--border-hairline)',
            background: firstTag ? firstTag.bg : isToday ? 'rgba(56, 189, 248, 0.10)' : 'transparent',
            color: 'var(--text-primary)',
          },
        },
        h('span', { class: 'mono', style: { fontWeight: isToday || firstTag ? '700' : '500' } }, String(day)),
        events.length > 0
          ? h(
              'div',
              { style: { display: 'flex', gap: '2px' } },
              ...events.slice(0, 3).map((ev) => {
                const tm = ACADEMIC_TAGS[String(ev.academic_tag || '').toLowerCase()];
                return h('span', { style: { width: '5px', height: '5px', borderRadius: '99px', background: tm?.color || '#F59E0B' } });
              })
            )
          : null
      )
    );
  }

  const todayMs = new Date(`${todayStr}T00:00:00`).getTime();
  const countdownText = (iso) => {
    if (!iso) return tr('Sin fecha', 'No date');
    const diffDays = Math.round((new Date(`${iso}T00:00:00`).getTime() - todayMs) / 86400000);
    if (diffDays === 0) return tr('¡Hoy!', 'Today!');
    if (diffDays === 1) return tr('Mañana', 'Tomorrow');
    if (diffDays > 1) return tr(`En ${diffDays}d`, `In ${diffDays}d`);
    return tr(`Vencido ${Math.abs(diffDays)}d`, `${Math.abs(diffDays)}d late`);
  };

  const academicSplitCard = h(
    'section',
    {
      class: 'visual-section-card',
      'data-student-academic-deadlines': '1',
      style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '16px', alignItems: 'start' },
    },
    h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
      h(
        'div',
        { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' } },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '7px' } },
          colorIcon('calendar', 15, '#38BDF8'),
          h('h2', { style: { margin: '0', fontSize: '14.5px', fontWeight: '700' } }, `${tr('Calendario Académico', 'Academic Calendar')} · ${MONTH_NAMES_ES[calMonth - 1] || _studentCalCursor} ${calYear}`)
        ),
        h(
          'div',
          { style: { display: 'inline-flex', gap: '4px' } },
          h('button', { type: 'button', class: 'btn btn-ghost btn-xs', onClick: () => shiftCalMonth(-1) }, '‹'),
          h('button', { type: 'button', class: 'btn btn-ghost btn-xs', onClick: () => shiftCalMonth(1) }, '›')
        )
      ),
      h(
        'div',
        { style: { display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: '4px', textAlign: 'center', fontSize: '10.5px', color: 'var(--text-muted)' } },
        ...['L', 'M', 'X', 'J', 'V', 'S', 'D'].map((d) => h('div', null, d))
      ),
      h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: '4px' } }, ...calCells)
    ),
    h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
      h(
        'div',
        { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
        h('h2', { style: { margin: '0', fontSize: '14.5px', fontWeight: '700' } }, tr('Próximas Entregas & Exámenes', 'Upcoming Deadlines')),
        h(
          'button',
          { type: 'button', class: 'btn btn-sm btn-soft', onClick: () => openTaskModal(null, 'daily') },
          iconSvg('plus', 12),
          tr('Nueva entrega / examen', 'Add deadline')
        )
      ),
      academicTasks.length > 0
        ? h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '240px', overflowY: 'auto' } },
            ...academicTasks.map((tk) => {
              const dueIso = getTaskDueDate(tk);
              const isDone = Boolean(tk.completed_cycle);
              return h(
                'div',
                { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', padding: '7px 10px', borderRadius: '8px', border: '1px solid var(--border-subtle)', flexWrap: 'wrap' } },
                h(
                  'div',
                  { style: { display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap', flex: '1', minWidth: '0' } },
                  h('input', {
                    type: 'checkbox',
                    checked: isDone,
                    onChange: () => dispatchAction('task.toggle', { id: tk.id, completed: !isDone }),
                  }),
                  buildAcademicTagChip(tk.academic_tag),
                  h('strong', { style: { fontSize: '12.5px', textDecoration: isDone ? 'line-through' : 'none', opacity: isDone ? '0.6' : '1' } }, tk.title),
                  dueIso ? h('span', { class: 'sub-hint mono' }, dueIso) : null
                ),
                h('span', { class: `tag mono ${isDone ? 'green' : 'amber'}` }, isDone ? tr('Listo', 'Done') : countdownText(dueIso))
              );
            })
          )
        : h('span', { class: 'sub-hint' }, tr('Etiquetá tus tareas con Parcial, TP, Final o Entrega Informe para ver cuenta regresiva y días marcados en el calendario.', 'Tag tasks as Exam, Paper, Final, or Report to see countdowns and calendar pins.'))
    )
  );

  // 3. Horario Semanal de Cursada y Práctica (con filtros y carga horaria)
  const blockHours = (blk) => {
    const [sh, sm] = String(blk.start_time || '00:00').split(':').map(Number);
    const [eh, em] = String(blk.end_time || '00:00').split(':').map(Number);
    const mins = (eh * 60 + em) - (sh * 60 + sm);
    return mins > 0 ? mins / 60 : 0;
  };
  const weeklyHoursByTag = {};
  let totalWeeklyHours = 0;
  for (const blk of studentWs.weekly_schedule) {
    const hrs = blockHours(blk);
    totalWeeklyHours += hrs;
    weeklyHoursByTag[blk.tag] = (weeklyHoursByTag[blk.tag] || 0) + hrs;
  }

  const selDay = h('select', { class: 'select', 'data-sched-day': '1' }, ...SCHEDULE_DAYS.map((d) => h('option', { value: d.id }, isEn() ? d.en : d.label)));
  const inStart = h('input', { type: 'time', class: 'input mono', value: '08:00', 'data-sched-start': '1' });
  const inEnd = h('input', { type: 'time', class: 'input mono', value: '10:00', 'data-sched-end': '1' });
  const inSchedTitle = h('input', { type: 'text', class: 'input', maxlength: '120', 'data-sched-title': '1', placeholder: tr('Ej. Algoritmos II / Práctica', 'e.g. Algorithms II') });
  const selTag = h('select', { class: 'select', 'data-sched-tag': '1' }, ...SCHEDULE_TAGS.map((tMeta) => h('option', { value: tMeta.id }, tMeta.label)));
  const inRoom = h('input', { type: 'text', class: 'input', maxlength: '160', 'data-sched-room': '1', placeholder: tr('Aula, enlace o tutor', 'Room / note') });

  const scheduleCard = h(
    'section',
    { class: 'visual-section-card', 'data-student-schedule-bento': '1', style: { gap: '10px' } },
    h(
      'div',
      { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
        colorIcon('clock', 15, '#A78BFA'),
        h('h2', { style: { margin: '0', fontSize: '15px', fontWeight: '700' } }, tr('Horario Semanal de Cursada y Práctica', 'Weekly Class & Internship Schedule')),
        h('span', { class: 'tag tag-cyan mono' }, `${Number(totalWeeklyHours.toFixed(1))} hs/sem`)
      ),
      h(
        'div',
        { class: 'seg-group' },
        ...[
          ['all', tr('Todos', 'All')],
          ...SCHEDULE_TAGS.slice(0, 4).map((tMeta) => [tMeta.id, `${tMeta.label} (${Number((weeklyHoursByTag[tMeta.id] || 0).toFixed(1))}h)`]),
        ].map(([fId, fLbl]) =>
          h(
            'button',
            {
              type: 'button',
              class: `seg-btn${_studentSchedFilter === fId ? ' active' : ''}`,
              onClick: () => {
                _studentSchedFilter = fId;
                onRefresh();
              },
            },
            fLbl
          )
        )
      )
    ),
    h(
      'div',
      { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(125px, 1fr))', gap: '8px', alignItems: 'end' } },
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Día', 'Day')), selDay),
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Inicio', 'Start')), inStart),
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Fin', 'End')), inEnd),
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Categoría', 'Tag')), selTag),
      h('label', { class: 'inspector-field', style: { gridColumn: 'span 2' } }, h('span', { class: 'inspector-label' }, tr('Materia / Actividad', 'Subject / Activity')), inSchedTitle),
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Aula / Nota', 'Room')), inRoom),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-primary btn-sm',
          'data-schedule-add-btn': '1',
          onClick: async () => {
            const cleanT = inSchedTitle.value.trim();
            if (!cleanT) {
              showToast(tr('Ingresa el nombre del bloque horario.', 'Enter block title.'), 'error');
              return;
            }
            const next = [
              ...studentWs.weekly_schedule,
              {
                id: `blk-${Date.now().toString(36)}`,
                day: selDay.value,
                start_time: inStart.value || '08:00',
                end_time: inEnd.value || '10:00',
                title: cleanT,
                tag: selTag.value,
                room_or_note: inRoom.value.trim(),
              },
            ];
            await dispatchAction('growth.student.save', { weekly_schedule: next });
            showToast(tr('Bloque guardado en el horario semanal.', 'Block saved.'), 'success', { durationMs: 1800 });
          },
        },
        iconSvg('plus', 13),
        tr('Agregar', 'Add')
      )
    ),
    h(
      'div',
      { 'data-weekly-schedule-grid': '1', style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))', gap: '8px' } },
      ...SCHEDULE_DAYS.map((d) => {
        const blocks = studentWs.weekly_schedule
          .filter((b) => b.day === d.id && (_studentSchedFilter === 'all' || b.tag === _studentSchedFilter))
          .slice()
          .sort((a, b) => String(a.start_time).localeCompare(String(b.start_time)));
        return h(
          'div',
          {
            'data-sched-col': d.id,
            style: { padding: '8px', borderRadius: '10px', border: '1px solid var(--border-subtle)', background: 'var(--bg-inset)', display: 'flex', flexDirection: 'column', gap: '6px' },
          },
          h('strong', { style: { fontSize: '12px', color: 'var(--text-primary)' } }, isEn() ? d.en : d.label),
          blocks.length === 0
            ? h('span', { class: 'sub-hint', style: { fontSize: '11px' } }, tr('Libre', 'Free'))
            : blocks.map((blk) => {
                const tagMeta = SCHEDULE_TAGS.find((tMeta) => tMeta.id === blk.tag) || SCHEDULE_TAGS[0];
                return h(
                  'div',
                  { style: { padding: '6px 7px', borderRadius: '8px', background: tagMeta.bg, borderLeft: `3px solid ${tagMeta.color}`, display: 'flex', flexDirection: 'column', gap: '2px' } },
                  h(
                    'div',
                    { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '4px' } },
                    h('span', { class: 'mono', style: { fontSize: '10.5px', color: tagMeta.color, fontWeight: '700' } }, `${blk.start_time}–${blk.end_time}`),
                    h(
                      'button',
                      {
                        type: 'button',
                        class: 'btn btn-ghost btn-xs',
                        onClick: async () => {
                          const next = studentWs.weekly_schedule.filter((x) => x.id !== blk.id);
                          await dispatchAction('growth.student.save', { weekly_schedule: next });
                        },
                      },
                      '×'
                    )
                  ),
                  h('strong', { style: { fontSize: '11.5px', color: 'var(--text-primary)' } }, blk.title),
                  h('span', { style: { fontSize: '10.5px', color: tagMeta.color } }, `${tagMeta.label}${blk.room_or_note ? ` · ${blk.room_or_note}` : ''}`)
                );
              })
        );
      })
    )
  );

  // 4. Bento dividido: Bitácora de Horas de Práctica + Diario Semanal de Aprendizajes
  const inInst = h('input', { type: 'text', class: 'input', maxlength: '160', value: intern.institution || '', placeholder: tr('Empresa / Cátedra', 'Organization / Course') });
  const inGoal = h('input', { type: 'number', class: 'input mono', min: '1', max: '5000', value: String(goalHours) });
  const inDeadline = h('input', { type: 'date', class: 'input mono', value: intern.deadline || '' });
  const inDate = h('input', { type: 'date', class: 'input mono', value: todayStr, 'data-internship-log-date': '1' });
  const inAct = h('input', { type: 'text', class: 'input', maxlength: '240', 'data-internship-log-activity': '1', placeholder: tr('Actividad realizada', 'Activity performed') });
  const inHrs = h('input', { type: 'number', class: 'input mono', min: '0.5', max: '24', step: '0.5', value: '4', 'data-internship-log-hours': '1' });
  const selMod = h('select', { class: 'select', 'data-internship-log-modality': '1' }, h('option', { value: 'presencial' }, tr('Presencial', 'On-site')), h('option', { value: 'remoto' }, tr('Remoto', 'Remote')), h('option', { value: 'hibrido' }, tr('Híbrido', 'Hybrid')));
  const inTutor = h('input', { type: 'text', class: 'input', maxlength: '120', value: intern.tutor_default || '', 'data-internship-log-tutor': '1', placeholder: tr('Tutor', 'Supervisor') });
  const inObs = h('input', { type: 'text', class: 'input', maxlength: '500', 'data-internship-log-notes': '1', placeholder: tr('Observaciones', 'Notes') });

  const logsListContainer = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '210px', overflowY: 'auto' } });
  const renderFilteredLogs = () => {
    clear(logsListContainer);
    const q = _studentLogSearch.trim().toLowerCase();
    const filtered = intern.logs.filter((lg) => {
      if (_studentLogFilter !== 'all' && lg.modality !== _studentLogFilter) return false;
      if (q && !`${lg.activity} ${lg.tutor} ${lg.notes} ${lg.date}`.toLowerCase().includes(q)) return false;
      return true;
    });
    if (filtered.length === 0) {
      logsListContainer.appendChild(h('span', { class: 'sub-hint' }, tr('No hay jornadas que coincidan con el filtro actual.', 'No matching internship logs.')));
      return;
    }
    for (const lg of filtered) {
      logsListContainer.appendChild(
        h(
          'div',
          { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', padding: '7px 9px', borderRadius: '8px', border: '1px solid var(--border-subtle)', flexWrap: 'wrap' } },
          h(
            'div',
            { style: { minWidth: '0', flex: '1' } },
            h('strong', { style: { fontSize: '12px' } }, `${lg.date} · ${lg.activity}`),
            h('div', { class: 'sub-hint' }, `${lg.hours} hs · ${lg.modality}${lg.tutor ? ` · ${lg.tutor}` : ''}${lg.notes ? ` · ${lg.notes}` : ''}`)
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost btn-xs',
              onClick: async () => {
                const nextLogs = intern.logs.filter((x) => x.id !== lg.id);
                await dispatchAction('growth.student.save', { internship: { logs: nextLogs } });
              },
            },
            '×'
          )
        )
      );
    }
  };
  renderFilteredLogs();

  const inLogSearch = h('input', { type: 'search', class: 'input', value: _studentLogSearch, placeholder: tr('Buscar actividad o tutor...', 'Filter logs...') });
  inLogSearch.addEventListener('input', () => {
    _studentLogSearch = inLogSearch.value;
    renderFilteredLogs();
  });

  const inWeek = h('input', { type: 'text', class: 'input', 'data-journal-week': '1', value: `Semana ${intern.weekly_journal.length + 1}` });
  const inDid = h('input', { type: 'text', class: 'input', 'data-journal-did': '1', placeholder: tr('¿Qué hice?', 'What did I do?') });
  const inLearned = h('input', { type: 'text', class: 'input', 'data-journal-learned': '1', placeholder: tr('¿Qué aprendí?', 'What did I learn?') });
  const inDiff = h('input', { type: 'text', class: 'input', 'data-journal-diff': '1', placeholder: tr('Dificultades', 'Difficulties') });
  const inNext = h('input', { type: 'text', class: 'input', 'data-journal-next': '1', placeholder: tr('Próximos pasos', 'Next steps') });

  const internshipAndJournalCard = h(
    'section',
    {
      class: 'visual-section-card',
      style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '16px', alignItems: 'start' },
    },
    h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '10px' } },
      h(
        'div',
        { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
        h('h2', { style: { margin: '0', fontSize: '15px', fontWeight: '700' } }, tr('Bitácora de Horas de Práctica', 'Internship Hours Log')),
        h(
          'div',
          { style: { display: 'inline-flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
          h('span', { class: 'tag tag-cyan mono', 'data-internship-hours-summary': '1' }, `${totalLoggedHours} / ${goalHours} hs (${internPct}%)`),
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-soft btn-xs',
              'data-internship-promote-cv': '1',
              onClick: () => {
                const topActs = (intern.logs || []).slice(0, 4).map((l) => `• ${l.activity || ''} (${l.hours || 0}h)`).join('\n');
                openPromoteToCvModal({
                  defaultSection: 'experience',
                  prefill: {
                    title: tr('Práctica Profesional Supervisada', 'Supervised Professional Internship'),
                    org: intern.institution || '',
                    date: todayStr.slice(0, 7),
                    details: `${totalLoggedHours} hs completadas (${internPct}% de meta).${topActs ? `\n${topActs}` : ''}`,
                  },
                });
              },
            },
            iconSvg('award', 12),
            tr('Promover al CV', 'Promote to CV')
          )
        )
      ),
      h(
        'div',
        { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: '6px', alignItems: 'end' } },
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Institución', 'Institution')), inInst),
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Meta (hs)', 'Goal (hrs)')), inGoal),
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Límite', 'Deadline')), inDeadline),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-sm',
            'data-internship-meta-save': '1',
            onClick: () => dispatchAction('growth.student.save', { internship: { institution: inInst.value.trim(), goal_hours: Math.max(1, Number(inGoal.value || 200)), deadline: inDeadline.value || null } }),
          },
          tr('Guardar meta', 'Save goal')
        )
      ),
      h(
        'div',
        { class: 'attr-visual-bar', style: { width: '100%', height: '8px' } },
        h('div', { class: 'attr-visual-fill', style: { width: `${Math.max(4, internPct)}%`, background: 'linear-gradient(90deg, #38BDF8, #10B981)' } })
      ),
      h(
        'div',
        { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: '6px', alignItems: 'end', paddingTop: '6px', borderTop: '1px solid var(--border-subtle)' } },
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Fecha', 'Date')), inDate),
        h('label', { class: 'inspector-field', style: { gridColumn: 'span 2' } }, h('span', { class: 'inspector-label' }, tr('Actividad', 'Activity')), inAct),
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Horas', 'Hours')), inHrs),
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Modalidad', 'Modality')), selMod),
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Tutor', 'Supervisor')), inTutor),
        h('label', { class: 'inspector-field', style: { gridColumn: 'span 2' } }, h('span', { class: 'inspector-label' }, tr('Notas', 'Notes')), inObs),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-primary btn-sm',
            'data-internship-add-btn': '1',
            onClick: async () => {
              const act = inAct.value.trim();
              const hrs = Number(inHrs.value || 0);
              if (!act || !Number.isFinite(hrs) || hrs <= 0) {
                showToast(tr('Ingresa actividad y horas válidas.', 'Enter valid activity and hours.'), 'error');
                return;
              }
              const nextLogs = [{ id: `log-${Date.now().toString(36)}`, date: inDate.value || todayStr, activity: act, hours: hrs, modality: selMod.value, tutor: inTutor.value.trim(), notes: inObs.value.trim() }, ...intern.logs];
              await dispatchAction('growth.student.save', { internship: { tutor_default: inTutor.value.trim(), logs: nextLogs } });
              showToast(tr(`+${hrs} hs registradas.`, `+${hrs} hrs logged.`), 'success', { durationMs: 1800 });
            },
          },
          iconSvg('plus', 13),
          tr('Registrar jornada', 'Log session')
        )
      ),
      h(
        'div',
        { style: { display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' } },
        inLogSearch,
        ...['all', 'presencial', 'remoto', 'hibrido'].map((mKey) =>
          h(
            'button',
            {
              type: 'button',
              class: `btn btn-xs ${_studentLogFilter === mKey ? 'btn-primary' : 'btn-ghost'}`,
              onClick: () => {
                _studentLogFilter = mKey;
                renderFilteredLogs();
              },
            },
            mKey === 'all' ? tr('Todas', 'All') : mKey
          )
        )
      ),
      logsListContainer
    ),
    h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '10px' } },
      h('h2', { style: { margin: '0', fontSize: '15px', fontWeight: '700' } }, tr('Diario Semanal de Aprendizajes', 'Weekly Learning Journal')),
      h(
        'div',
        { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '6px', alignItems: 'end' } },
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Semana', 'Week')), inWeek),
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('¿Qué hice?', 'What I did')), inDid),
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('¿Qué aprendí?', 'What I learned')), inLearned),
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Dificultades', 'Difficulties')), inDiff),
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Próximos pasos', 'Next steps')), inNext),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-primary btn-sm',
            'data-journal-add-btn': '1',
            onClick: async () => {
              const wk = inWeek.value.trim();
              if (!wk) {
                showToast(tr('Indica la etiqueta de semana.', 'Enter week label.'), 'error');
                return;
              }
              const nextJ = [{ id: `jrn-${Date.now().toString(36)}`, week_label: wk, what_i_did: inDid.value.trim(), what_i_learned: inLearned.value.trim(), difficulties: inDiff.value.trim(), next_steps: inNext.value.trim() }, ...intern.weekly_journal];
              await dispatchAction('growth.student.save', { internship: { weekly_journal: nextJ } });
              showToast(tr('Ficha semanal guardada.', 'Weekly entry saved.'), 'success', { durationMs: 1800 });
            },
          },
          iconSvg('plus', 13),
          tr('Guardar ficha', 'Save entry')
        )
      ),
      intern.weekly_journal.length === 0
        ? h('span', { class: 'sub-hint' }, tr('Aún no cargaste fichas semanales de aprendizajes.', 'No weekly entries yet.'))
        : h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '250px', overflowY: 'auto' } },
            ...intern.weekly_journal.map((entry) =>
              h(
                'div',
                { style: { padding: '8px 10px', borderRadius: '9px', border: '1px solid var(--border-subtle)', background: 'var(--bg-inset)' } },
                h(
                  'div',
                  { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' } },
                  h('strong', { style: { fontSize: '12.5px', color: '#38BDF8' } }, entry.week_label),
                  h('button', { type: 'button', class: 'btn btn-ghost btn-xs', onClick: () => dispatchAction('growth.student.save', { internship: { weekly_journal: intern.weekly_journal.filter((x) => x.id !== entry.id) } }) }, '×')
                ),
                entry.what_i_did ? h('div', { style: { fontSize: '12px', marginTop: '3px' } }, h('strong', null, tr('Qué hice: ', 'Done: ')), entry.what_i_did) : null,
                entry.what_i_learned ? h('div', { style: { fontSize: '12px', marginTop: '2px' } }, h('strong', null, tr('Aprendí: ', 'Learned: ')), entry.what_i_learned) : null,
                entry.difficulties ? h('div', { style: { fontSize: '12px', marginTop: '2px', color: 'var(--text-secondary)' } }, h('strong', null, tr('Dificultades: ', 'Issues: ')), entry.difficulties) : null,
                entry.next_steps ? h('div', { style: { fontSize: '12px', marginTop: '2px', color: '#34D399' } }, h('strong', null, tr('Próximos pasos: ', 'Next: ')), entry.next_steps) : null
              )
            )
          )
    )
  );

  // 5. Directorio de Tutores, Profesores y Compañeros
  const directoryList = Array.isArray(studentWs.directory) ? studentWs.directory : [];
  const inDirName = h('input', { type: 'text', class: 'input', maxlength: '120', placeholder: tr('Nombre completo', 'Full name') });
  const selDirRole = h('select', { class: 'select' }, h('option', { value: 'tutor' }, tr('Tutor de práctica', 'Supervisor')), h('option', { value: 'profesor' }, tr('Profesor / Cátedra', 'Professor')), h('option', { value: 'companero' }, tr('Compañero/a', 'Classmate')));
  const inDirSubject = h('input', { type: 'text', class: 'input', maxlength: '140', placeholder: tr('Materia / Empresa', 'Subject / Team') });
  const inDirContact = h('input', { type: 'text', class: 'input', maxlength: '160', placeholder: tr('Email / Tel / Slack', 'Contact info') });
  const inDirNotes = h('input', { type: 'text', class: 'input', maxlength: '300', placeholder: tr('Horario de consulta o nota', 'Notes / office hours') });

  const roleLabels = { tutor: tr('Tutor', 'Supervisor'), profesor: tr('Profesor', 'Professor'), companero: tr('Compañero', 'Classmate') };
  const roleColors = { tutor: '#38BDF8', profesor: '#A78BFA', companero: '#10B981' };

  const directoryCard = h(
    'section',
    { class: 'visual-section-card', 'data-student-directory': '1', style: { gap: '10px' } },
    h(
      'div',
      { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '7px' } },
        colorIcon('users', 15, '#10B981'),
        h('h2', { style: { margin: '0', fontSize: '15px', fontWeight: '700' } }, tr('Directorio de Tutores, Profesores y Compañeros', 'Tutors, Professors & Peers Directory'))
      ),
      h('span', { class: 'tag mono' }, `${directoryList.length}`)
    ),
    h(
      'div',
      { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '8px', alignItems: 'end' } },
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Nombre', 'Name')), inDirName),
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Rol', 'Role')), selDirRole),
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Materia / Área', 'Subject / Area')), inDirSubject),
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Contacto', 'Contact')), inDirContact),
      h('label', { class: 'inspector-field', style: { gridColumn: 'span 2' } }, h('span', { class: 'inspector-label' }, tr('Notas', 'Notes')), inDirNotes),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-primary btn-sm',
          'data-directory-add-btn': '1',
          onClick: async () => {
            if (!inDirName.value.trim()) {
              showToast(tr('Ingresa el nombre del contacto.', 'Enter contact name.'), 'error');
              return;
            }
            const nextDir = [{ id: `dir-${Date.now().toString(36)}`, name: inDirName.value.trim(), role: selDirRole.value, subject: inDirSubject.value.trim(), contact: inDirContact.value.trim(), notes: inDirNotes.value.trim() }, ...directoryList];
            await dispatchAction('growth.student.save', { directory: nextDir });
            showToast(tr('Contacto guardado en directorio académico.', 'Contact saved.'), 'success', { durationMs: 1800 });
          },
        },
        iconSvg('plus', 13),
        tr('Agregar contacto', 'Add contact')
      )
    ),
    directoryList.length === 0
      ? h('span', { class: 'sub-hint' }, tr('Agrega tutores, docentes o compañeros de grupo para tener sus datos y horarios a mano.', 'Add supervisors, professors, or peers for quick reference.'))
      : h(
          'div',
          { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '8px' } },
          ...directoryList.map((c) => {
            const cColor = roleColors[c.role] || '#38BDF8';
            return h(
              'div',
              { style: { padding: '9px 11px', borderRadius: '9px', border: '1px solid var(--border-subtle)', background: 'var(--bg-inset)', display: 'flex', flexDirection: 'column', gap: '4px' } },
              h(
                'div',
                { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' } },
                h(
                  'div',
                  { style: { display: 'flex', alignItems: 'center', gap: '6px', minWidth: '0' } },
                  h('span', { class: 'tag', style: { color: cColor, borderColor: cColor } }, roleLabels[c.role] || c.role),
                  h('strong', { style: { fontSize: '12.5px' } }, c.name)
                ),
                h('button', { type: 'button', class: 'btn btn-ghost btn-xs', onClick: () => dispatchAction('growth.student.save', { directory: directoryList.filter((x) => x.id !== c.id) }) }, '×')
              ),
              c.subject ? h('div', { class: 'sub-hint' }, c.subject) : null,
              c.contact ? h('div', { class: 'mono', style: { fontSize: '11.5px', color: cColor } }, c.contact) : null,
              c.notes ? h('div', { class: 'sub-hint' }, c.notes) : null
            );
          })
        )
  );

  // 5. Registro de Horas Extracurriculares (Meta 200h + Topes por Categoría + Gráfico SVG)
  const ecData = studentWs.extracurricular || { goal_hours: 200, categories: [], logs: [] };
  const ecCats = Array.isArray(ecData.categories) ? ecData.categories : [];
  const ecLogs = Array.isArray(ecData.logs) ? ecData.logs : [];
  const ecGoal = Math.max(1, Number(ecData.goal_hours || 200));

  const ecByCat = new Map(ecCats.map((c) => [c.id, 0]));
  for (const lg of ecLogs) {
    ecByCat.set(lg.category_id, (ecByCat.get(lg.category_id) || 0) + (Number(lg.hours) || 0));
  }
  let ecEffectiveHours = 0;
  let ecRawHours = 0;
  for (const c of ecCats) {
    const rawH = ecByCat.get(c.id) || 0;
    const capH = Number(c.max_hours || 0);
    ecRawHours += rawH;
    ecEffectiveHours += capH > 0 ? Math.min(rawH, capH) : rawH;
  }
  ecEffectiveHours = Number(ecEffectiveHours.toFixed(1));
  const ecPct = Math.min(100, Math.round((ecEffectiveHours / ecGoal) * 100));

  const inEcGoal = h('input', { type: 'number', class: 'input mono', min: '1', max: '5000', value: String(ecGoal), style: { width: '90px' } });
  const inEcCatName = h('input', { type: 'text', class: 'input', maxlength: '100', placeholder: tr('Categoría (ej. Extensión)', 'Category name') });
  const inEcCatCap = h('input', { type: 'number', class: 'input mono', min: '0', max: '5000', value: '50', placeholder: tr('Tope hs', 'Max hrs') });

  const inEcLogDate = h('input', { type: 'date', class: 'input mono', value: todayStr });
  const selEcLogCat = h('select', { class: 'select', 'data-ec-log-cat': '1' }, ...ecCats.map((c) => h('option', { value: c.id }, `${c.name}${c.max_hours > 0 ? ` (tope ${c.max_hours}h)` : ''}`)));
  const inEcLogTitle = h('input', { type: 'text', class: 'input', maxlength: '200', 'data-ec-log-title': '1', placeholder: tr('Actividad extracurricular realizada', 'Extracurricular activity title') });
  const inEcLogHrs = h('input', { type: 'number', class: 'input mono', min: '0.5', max: '24', step: '0.5', value: '2', 'data-ec-log-hours': '1' });

  const ecBarsSvg = h(
    'div',
    { 'data-ec-bars': '1', style: { display: 'flex', flexDirection: 'column', gap: '10px' } },
    ...ecCats.map((cat) => {
      const rawH = Number((ecByCat.get(cat.id) || 0).toFixed(1));
      const cap = Number(cat.max_hours || 0);
      const effH = cap > 0 ? Math.min(rawH, cap) : rawH;
      const denom = cap > 0 ? cap : Math.max(ecGoal / Math.max(1, ecCats.length), 1);
      const pct = Math.min(100, Math.round((effH / denom) * 100));
      return h(
        'div',
        { style: { display: 'grid', gridTemplateColumns: 'minmax(130px, 210px) 1fr auto', alignItems: 'center', gap: '12px' } },
        h('span', { style: { fontSize: '12.5px', fontWeight: '600', color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, cat.name || ''),
        h(
          'div',
          { style: { height: '10px', borderRadius: '999px', background: 'var(--track-bg)', overflow: 'hidden' } },
          h('div', { style: { width: `${Math.max(effH > 0 ? 4 : 0, pct)}%`, height: '100%', borderRadius: '999px', background: cat.color || '#38BDF8', transition: 'width 260ms ease' } })
        ),
        h(
          'span',
          { class: 'mono', style: { fontSize: '12px', fontWeight: '700', color: cap > 0 && rawH >= cap ? '#F59E0B' : 'var(--text-secondary)' } },
          cap > 0 ? `${effH}/${cap}h${rawH > cap ? ` (+${Number((rawH - cap).toFixed(1))} top.)` : ''}` : `${effH}h`
        )
      );
    })
  );

  const extracurricularCard = h(
    'section',
    { class: 'visual-section-card', 'data-extracurricular-card': '1', style: { gap: '12px' } },
    h(
      'div',
      { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' } },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
        createProgressRingSvg(ecPct, '#38BDF8', 46),
        h(
          'div',
          null,
          h('h2', { style: { margin: '0', fontSize: '15px', fontWeight: '700' } }, tr('Horas Extracurriculares & Topes por Categoría', 'Extracurricular Hours & Category Caps')),
          h('span', { class: 'sub-hint mono' }, `${ecEffectiveHours} / ${ecGoal} hs válidas (${ecPct}%) · ${Number(ecRawHours.toFixed(1))}h totales`)
        )
      ),
      h(
        'div',
        { style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
        inEcGoal,
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-sm',
            onClick: () => dispatchAction('growth.student.save', { extracurricular: { goal_hours: Math.max(1, Number(inEcGoal.value || 200)), categories: ecCats } }),
          },
          tr('Fijar meta', 'Save goal')
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-soft btn-sm',
            'data-extracurricular-promote-cv': '1',
            onClick: () => {
              const topLogs = ecLogs.slice(0, 5).map((l) => `• ${l.title || ''} (${l.hours || 0}h)`).join('\n');
              openPromoteToCvModal({
                defaultSection: 'certifications',
                prefill: {
                  title: tr(`Formación Extracurricular (${ecEffectiveHours} hs)`, `Extracurricular Activities (${ecEffectiveHours} hrs)`),
                  org: studentWs.internship?.institution || tr('Actividad Académica', 'Academic Activity'),
                  date: todayStr.slice(0, 7),
                  details: `${ecEffectiveHours} / ${ecGoal} hs válidas (${ecPct}%).${topLogs ? `\n${topLogs}` : ''}`,
                },
              });
            },
          },
          iconSvg('award', 12),
          tr('Promover al CV', 'Promote to CV')
        )
      )
    ),
    ecBarsSvg,
    h(
      'div',
      { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '8px', alignItems: 'end', paddingTop: '8px', borderTop: '1px solid var(--border-hairline)' } },
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Fecha', 'Date')), inEcLogDate),
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Categoría', 'Category')), selEcLogCat),
      h('label', { class: 'inspector-field', style: { gridColumn: 'span 2' } }, h('span', { class: 'inspector-label' }, tr('Actividad', 'Activity')), inEcLogTitle),
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Horas', 'Hours')), inEcLogHrs),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-primary btn-sm',
          'data-ec-add-log': '1',
          onClick: async () => {
            const title = inEcLogTitle.value.trim();
            const hrs = Number(inEcLogHrs.value || 0);
            if (!title || !Number.isFinite(hrs) || hrs <= 0 || hrs > 24) {
              showToast(tr('Completa actividad y horas (0.5 a 24).', 'Enter activity and hours (0.5–24).'), 'error');
              return;
            }
            const nextLogs = [
              { id: `ec-${Date.now().toString(36)}`, date: inEcLogDate.value || todayStr, category_id: selEcLogCat.value || ecCats[0]?.id || 'ec-invest', title, hours: hrs, notes: '' },
              ...ecLogs,
            ];
            await dispatchAction('growth.student.save', { extracurricular: { goal_hours: ecGoal, categories: ecCats, logs: nextLogs } });
            showToast(tr(`+${hrs}h extracurriculares sumadas.`, `+${hrs}h extracurricular logged.`), 'success', { durationMs: 1800 });
          },
        },
        iconSvg('plus', 13),
        tr('Sumar horas', 'Log hours')
      )
    ),
    h(
      'div',
      { style: { display: 'flex', alignItems: 'end', gap: '8px', flexWrap: 'wrap', paddingTop: '6px' } },
      inEcCatName,
      inEcCatCap,
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-ghost btn-sm',
          onClick: async () => {
            const cName = inEcCatName.value.trim();
            if (!cName) return;
            const palette = ['#38BDF8', '#10B981', '#F59E0B', '#A78BFA', '#FB7185'];
            const nextCats = [...ecCats, { id: `ec-cat-${Date.now().toString(36)}`, name: cName, max_hours: Math.max(0, Number(inEcCatCap.value || 0)), color: palette[ecCats.length % palette.length] }];
            await dispatchAction('growth.student.save', { extracurricular: { goal_hours: ecGoal, categories: nextCats } });
            showToast(tr('Categoría extracurricular agregada.', 'Category added.'), 'success', { durationMs: 1600 });
          },
        },
        iconSvg('plus', 12),
        tr('Nueva categoría con tope', 'Add capped category')
      )
    ),
    ecLogs.length > 0
      ? h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: '5px', maxHeight: '150px', overflowY: 'auto' } },
          ...ecLogs.slice(0, 12).map((lg) => {
            const cat = ecCats.find((c) => c.id === lg.category_id);
            return h(
              'div',
              { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', padding: '6px 9px', borderRadius: '8px', border: '1px solid var(--border-subtle)' } },
              h('span', { style: { fontSize: '12px' } }, h('strong', null, `${lg.date} · ${lg.title}`), ` — ${cat?.name || lg.category_id} (${lg.hours}h)`),
              h('button', { type: 'button', class: 'btn btn-ghost btn-xs', onClick: () => dispatchAction('growth.student.save', { extracurricular: { logs: ecLogs.filter((x) => x.id !== lg.id) } }) }, '×')
            );
          })
        )
      : null
  );

  const stuFoldEntries = [
    { id: 'stu_rings', title: tr('Progreso y Anillos', 'Progress & Rings'), icon: 'target', color: '#38BDF8', node: ringsRow },
    { id: 'stu_extracurricular', title: tr('Horas Extracurriculares', 'Extracurricular Hours'), icon: 'award', color: '#38BDF8', node: extracurricularCard },
    { id: 'stu_deadlines', title: tr('Calendario y Entregas', 'Academic Calendar & Deadlines'), icon: 'calendar', color: '#F59E0B', node: academicSplitCard },
    { id: 'stu_schedule', title: tr('Horario Semanal', 'Weekly Schedule'), icon: 'clock', color: '#A78BFA', node: scheduleCard },
    { id: 'stu_internship', title: tr('Prácticas y Diario Semanal', 'Internship & Learning Journal'), icon: 'book', color: '#34D399', node: internshipAndJournalCard },
    { id: 'stu_directory', title: tr('Directorio Académico', 'Academic Directory'), icon: 'users', color: '#38BDF8', node: directoryCard },
  ];
  const stuCollapsedStrip = buildGrowthCollapsedStrip(stuFoldEntries, onRefresh);

  return h(
    'div',
    { 'data-student-bento': '1', style: { display: 'flex', flexDirection: 'column', gap: '14px' } },
    stuCollapsedStrip,
    ...stuFoldEntries.map((item) => wrapGrowthFoldable(item.id, item.title, item.icon, item.color, '', item.node, onRefresh)).filter(Boolean)
  );
}

export function renderGrowthWorkspace(container, tabParams = {}) {
  return renderContactsModule(container, tabParams);
}

// ============================================================================
// Vista dedicada: Ventana de Hábitos, Categorías Propias, Rachas & Gráficos
// ============================================================================
const HABIT_META_KEY = 'aegis_habit_meta_v1';
const HABIT_CATS_KEY = 'aegis_habit_categories_v1';
const DEFAULT_HABIT_CATEGORIES = ['Salud & Energía', 'Mente & Lectura', 'Productividad', 'Finanzas & Ahorro', 'Bienestar'];

function loadHabitCategories() {
  try {
    const raw = window.localStorage.getItem(HABIT_CATS_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (Array.isArray(parsed) && parsed.length > 0) return parsed;
  } catch (_) {}
  return [...DEFAULT_HABIT_CATEGORIES];
}

function saveHabitCategories(list) {
  const clean = [...new Set((list || []).map((x) => String(x || '').trim()).filter(Boolean))];
  try {
    window.localStorage.setItem(HABIT_CATS_KEY, JSON.stringify(clean));
  } catch (_) {}
  return clean;
}

function loadHabitMetaMap() {
  try {
    const raw = window.localStorage.getItem(HABIT_META_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (_) {
    return {};
  }
}

function saveHabitMetaEntry(habitId, meta) {
  if (!habitId) return;
  const map = loadHabitMetaMap();
  map[habitId] = meta;
  try {
    window.localStorage.setItem(HABIT_META_KEY, JSON.stringify(map));
  } catch (_) {}
}

export function openHabitModal(existing = null, { onSaved = null } = {}) {
  const isEdit = Boolean(existing?.id);
  const metaMap = loadHabitMetaMap();
  const prevMeta = (existing?.id && metaMap[existing.id]) || {};
  let cats = loadHabitCategories();
  const curCat = prevMeta.habitCategory || cats[0] || 'Salud & Energía';
  if (curCat && !cats.includes(curCat)) cats = saveHabitCategories([...cats, curCat]);

  const titleInp = h('input', {
    type: 'text',
    class: 'input',
    value: existing?.title || '',
    placeholder: tr('Ej: Leer 20 min, Entrenar, Meditar 10 min…', 'E.g. Read 20m, Workout, Meditate…'),
  });
  const catSel = h('select', { class: 'select', 'data-habit-cat-sel': '1' }, ...cats.map((c) => h('option', { value: c, selected: c === curCat }, c)));
  const newCatInp = h('input', { type: 'text', class: 'input input-sm', placeholder: tr('+ Nueva categoría de hábito…', '+ New habit category…') });
  const freqSel = h(
    'select',
    { class: 'select' },
    ...[
      ['daily', tr('Todos los días', 'Every day')],
      ['weekdays', tr('Lunes a Viernes', 'Weekdays')],
      ['weekends', tr('Fines de semana', 'Weekends')],
      ['3x', tr('3 veces por semana', '3 times / week')],
    ].map(([id, lbl]) => h('option', { value: id, selected: (prevMeta.frequency || 'daily') === id }, lbl))
  );
  const timeSel = h(
    'select',
    { class: 'select' },
    ...[
      ['morning', tr('Mañana', 'Morning')],
      ['afternoon', tr('Tarde', 'Afternoon')],
      ['night', tr('Noche', 'Night')],
      ['any', tr('Cualquier hora', 'Anytime')],
    ].map(([id, lbl]) => h('option', { value: id, selected: (prevMeta.timeOfDay || 'morning') === id }, lbl))
  );
  const attrSel = h(
    'select',
    { class: 'select' },
    ...Object.entries(BRANCH_THEMES).map(([k, m]) =>
      h('option', { value: k, selected: (existing?.attribute || 'discipline') === k }, tr(m.name, m.nameEn || m.name))
    )
  );

  const addCatBtn = () => {
    const val = String(newCatInp.value || '').trim();
    if (!val) return;
    cats = saveHabitCategories([...cats, val]);
    clear(catSel);
    catSel.append(...cats.map((c) => h('option', { value: c, selected: c === val }, c)));
    catSel.value = val;
    newCatInp.value = '';
  };

  openModal({
    title: isEdit ? tr('Editar Hábito', 'Edit Habit') : tr('Nuevo Hábito Personalizado', 'New Custom Habit'),
    width: '500px',
    body: h(
      'div',
      { 'data-habit-modal': '1', style: { display: 'flex', flexDirection: 'column', gap: '10px' } },
      h('label', { class: 'form-field' }, h('span', { class: 'form-label' }, tr('Nombre del Hábito', 'Habit Name')), titleInp),
      h(
        'div',
        { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' } },
        h('label', { class: 'form-field' }, h('span', { class: 'form-label' }, tr('Categoría de Hábito', 'Habit Category')), catSel),
        h('label', { class: 'form-field' }, h('span', { class: 'form-label' }, tr('Área / Color', 'Pillar / Color')), attrSel)
      ),
      h(
        'div',
        { style: { display: 'flex', gap: '8px', alignItems: 'center' } },
        newCatInp,
        h('button', { type: 'button', class: 'btn btn-soft btn-sm', onClick: addCatBtn }, '+ ', tr('Categoría', 'Category'))
      ),
      h(
        'div',
        { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' } },
        h('label', { class: 'form-field' }, h('span', { class: 'form-label' }, tr('Frecuencia', 'Frequency')), freqSel),
        h('label', { class: 'form-field' }, h('span', { class: 'form-label' }, tr('Momento del día', 'Time of day')), timeSel)
      )
    ),
    footer: [
      h('button', { type: 'button', class: 'btn btn-ghost', onClick: () => closeModal() }, tr('Cancelar', 'Cancel')),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-primary',
          'data-habit-save-btn': '1',
          onClick: async () => {
            const cleanTitle = String(titleInp.value || '').trim();
            if (!cleanTitle) {
              showToast(tr('Ingresa un nombre para el hábito.', 'Enter a habit name.'), 'error');
              return;
            }
            if (String(newCatInp.value || '').trim()) addCatBtn();
            try {
              const res = await dispatchAction(existing?.id ? 'task.update' : 'task.create', {
                ...(existing?.id ? { id: existing.id } : {}),
                title: cleanTitle,
                category: 'habit',
                attribute: attrSel.value || 'discipline',
                difficulty: existing?.difficulty || 'medium',
              });
              const savedId = res?.task?.id || res?.id || existing?.id;
              if (savedId) {
                saveHabitMetaEntry(savedId, {
                  habitCategory: catSel.value || curCat,
                  frequency: freqSel.value || 'daily',
                  timeOfDay: timeSel.value || 'any',
                });
              }
              closeModal();
              showToast(isEdit ? tr('Hábito actualizado.', 'Habit updated.') : tr('Hábito creado.', 'Habit created.'), 'success', 1600);
              if (typeof onSaved === 'function') onSaved();
            } catch (err) {
              showToast(err?.message || tr('Error al guardar hábito.', 'Could not save habit.'), 'error');
            }
          },
        },
        tr('Guardar hábito', 'Save habit')
      ),
    ],
  });
}

let _selectedHabitCatFilter = 'all';

export function renderHabitsModule(container, tabParams = {}) {
  void tabParams;
  if (typeof window !== 'undefined' && window.__apexTourActive && !window.__apexTourNavigating && container?.childElementCount > 0) {
    return;
  }
  clear(container);
  const cs = store.commandState || {};
  const activeTasks = (cs.tasks || []).filter((t) => !t.deleted_at);
  const habits = activeTasks.filter((t) => t.category === 'habit');
  const todayKey = localDateKey(new Date());
  const habitLog = loadHabitWeekLog();

  // Merge ledger completions into habitLog view
  for (const ev of cs?.ledger || []) {
    if (ev.type !== 'habit.incremented') continue;
    const hid = ev.ref_id;
    const dKey = String(ev.timestamp || '').slice(0, 10);
    if (hid && dKey) {
      if (!habitLog[hid]) habitLog[hid] = {};
      habitLog[hid][dKey] = true;
    }
  }
  for (const hb of habits) {
    if (!habitLog[hb.id]) habitLog[hb.id] = {};
    if (hb.completed_cycle === todayKey && (Number(hb.habit_count) || 0) > 0) {
      habitLog[hb.id][todayKey] = true;
    }
  }

  const doneToday = habits.filter((hb) => Boolean(habitLog[hb.id]?.[todayKey])).length;
  const todayPct = habits.length > 0 ? Math.round((doneToday / habits.length) * 100) : 0;

  // Build 14-day series
  const last14 = [];
  const todayDt = new Date();
  for (let offset = -13; offset <= 0; offset += 1) {
    const d = new Date(todayDt.getFullYear(), todayDt.getMonth(), todayDt.getDate() + offset);
    const key = localDateKey(d);
    const count = habits.filter((hb) => Boolean(habitLog[hb.id]?.[key])).length;
    const pct = habits.length > 0 ? Math.round((count / habits.length) * 100) : 0;
    last14.push({
      key,
      label: `${d.getDate()}/${d.getMonth() + 1}`,
      count,
      pct,
      isToday: offset === 0,
    });
  }
  const avg14Pct = last14.length > 0 ? Math.round(last14.reduce((s, d) => s + d.pct, 0) / last14.length) : 0;

  // Goal tree / objectives progress
  const campaigns = (cs.campaigns?.items || []).filter((c) => !c.deleted_at);
  let totalNodes = 0;
  let doneNodes = 0;
  const branchBuckets = {};
  for (const camp of campaigns) {
    for (const node of camp.nodes || []) {
      totalNodes += 1;
      if (node.completed || node.status === 'done') doneNodes += 1;
      const attr = node.branch || node.attribute || 'discipline';
      if (!branchBuckets[attr]) branchBuckets[attr] = { total: 0, done: 0 };
      branchBuckets[attr].total += 1;
      if (node.completed || node.status === 'done') branchBuckets[attr].done += 1;
    }
  }
  const objPct = totalNodes > 0 ? Math.round((doneNodes / totalNodes) * 100) : 0;

  const ct = getActiveChartTheme();
  const chartSvg = buildEChartBars({
    labels: last14.map((d) => (d.isToday ? tr('Hoy', 'Today') : d.label)),
    activeIndex: last14.length - 1,
    series: [
      {
        name: tr('Cumplimiento', 'Completion'),
        colorTop: ct.primary,
        colorBot: ct.primaryBot || ct.primary,
        showBackground: true,
        data: last14.map((d) => ({
          value: d.pct,
          color: d.isToday ? ct.primary : d.pct >= 75 ? ct.income : d.pct >= 40 ? ct.secondary : ct.mutedBarTop,
        })),
      },
    ],
    height: 190,
    valueFormatter: (v) => `${v}%`,
    axisFormatter: (v) => `${v}%`,
    ariaLabel: tr('Consistencia de últimos 14 días', 'Last 14 days habit consistency'),
    theme: ct,
  });

  const objRingSvg = buildEChartGauge({
    pct: objPct,
    centerTitle: `${objPct}%`,
    centerSub: `${doneNodes}/${totalNodes}`,
    color: ct.primary,
    height: 145,
    ariaLabel: tr('Hitos completados', 'Completed milestones'),
    theme: ct,
    tooltipText: `${tr('Hitos completados', 'Completed milestones')}: ${doneNodes}/${totalNodes} (${objPct}%)`,
  });

  const branchEntries = Object.entries(BRANCH_THEMES);
  const branchBarsCard = h(
    'section',
    { class: 'visual-section-card habits-analytics-card' },
    h(
      'div',
      { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
      h(
        'div',
        null,
        h('h2', { style: { fontSize: '15px', margin: 0, color: 'var(--text-primary)' } }, tr('Avance de Objetivos por Área', 'Goal Progress by Pillar')),
        h('span', { class: 'sub-hint' }, tr('Metas activas en tu Árbol de Objetivos y equilibrio de hábitos', 'Active milestones from Goal Tree & pillar balance'))
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-soft btn-sm',
          onClick: () => window.__aegisNavigateToApp?.('growth', 'missions'),
        },
        iconSvg('tree', 13),
        tr('Abrir Árbol', 'Open Tree')
      )
    ),
    h(
      'div',
      { class: 'habits-obj-split' },
      h(
        'div',
        { class: 'habits-obj-ring-box' },
        objRingSvg,
        h('span', { class: 'sub-hint', style: { fontSize: '11px' } }, tr('Hitos completados', 'Completed milestones'))
      ),
      h(
        'div',
        { class: 'habits-branch-bars' },
        ...branchEntries.map(([bKey, bMeta]) => {
          const bHabits = habits.filter((hb) => (hb.attribute || 'discipline') === bKey);
          const bNodeStat = branchBuckets[bKey] || { total: 0, done: 0 };
          const totalItems = bHabits.length + bNodeStat.total;
          const bDone = bHabits.filter((hb) => Boolean(habitLog[hb.id]?.[todayKey])).length + bNodeStat.done;
          const pct = totalItems > 0 ? Math.round((bDone / totalItems) * 100) : 0;
          return h(
            'div',
            { class: 'habits-branch-row' },
            h(
              'div',
              { class: 'habits-branch-row-head' },
              h('span', { style: { fontSize: '12px', fontWeight: '600', color: 'var(--text-primary)' } }, tr(bMeta.name, bMeta.nameEn || bMeta.name)),
              h('span', { class: 'mono', style: { fontSize: '11.5px', color: bMeta.color || '#38BDF8' } }, `${bDone}/${totalItems} (${pct}%)`)
            ),
            h(
              'div',
              { class: 'attr-visual-bar', style: { height: '7px' } },
              h('div', { class: 'attr-visual-fill', style: { width: `${Math.max(pct, totalItems > 0 ? 6 : 0)}%`, background: bMeta.color || '#38BDF8' } })
            )
          );
        })
      )
    )
  );

  const habitMetaMap = loadHabitMetaMap();
  const habitCats = loadHabitCategories();
  const filteredHabits = _selectedHabitCatFilter === 'all'
    ? habits
    : habits.filter((hb) => (habitMetaMap[hb.id]?.habitCategory || habitCats[0]) === _selectedHabitCatFilter);

  const habitCatTabs = h(
    'div',
    { class: 'contacts-category-tabs', 'data-habits-cat-tabs': '1', style: { marginTop: '12px', marginBottom: '0' } },
    h(
      'button',
      {
        type: 'button',
        class: `contacts-cat-tab ${_selectedHabitCatFilter === 'all' ? 'active' : ''}`,
        onClick: () => {
          _selectedHabitCatFilter = 'all';
          renderHabitsModule(container, tabParams);
        },
      },
      tr('Todas las categorías', 'All categories'),
      h('span', { class: 'code-pill' }, String(habits.length))
    ),
    ...habitCats.map((catName) => {
      const cnt = habits.filter((hb) => (habitMetaMap[hb.id]?.habitCategory || habitCats[0]) === catName).length;
      return h(
        'button',
        {
          type: 'button',
          class: `contacts-cat-tab ${_selectedHabitCatFilter === catName ? 'active' : ''}`,
          onClick: () => {
            _selectedHabitCatFilter = catName;
            renderHabitsModule(container, tabParams);
          },
        },
        catName,
        h('span', { class: 'code-pill' }, String(cnt))
      );
    })
  );

  const habitCardsStrip =
    filteredHabits.length > 0
      ? h(
          'section',
          { class: 'visual-section-card', style: { marginTop: '12px' } },
          h('h2', { style: { fontSize: '15px', margin: '0 0 10px 0', color: 'var(--text-primary)' } }, tr('Tus Hábitos Activos', 'Active Habits')),
          h(
            'div',
            { class: 'habits-quick-grid' },
            ...filteredHabits.map((hb) => {
              const isDone = Boolean(habitLog[hb.id]?.[todayKey]);
              const theme = getBranchTheme(hb.attribute || 'discipline');
              const hMeta = habitMetaMap[hb.id] || {};
              const catLabel = hMeta.habitCategory || habitCats[0];
              const freqLabels = { daily: tr('Diario', 'Daily'), weekdays: 'L-V', weekends: 'S-D', '3x': '3x/sem' };
              const timeLabels = { morning: tr('Mañana', 'Morning'), afternoon: tr('Tarde', 'Afternoon'), night: tr('Noche', 'Night'), any: '' };
              return h(
                'div',
                { class: `habit-quick-tile ${isDone ? 'is-done' : ''}`, style: { borderLeft: `3px solid ${theme.color}` } },
                h(
                  'div',
                  { style: { minWidth: 0, flex: '1', display: 'flex', flexDirection: 'column', gap: '3px' } },
                  h('strong', { style: { fontSize: '13.5px', color: 'var(--text-primary)', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, hb.title),
                  h(
                    'div',
                    { style: { display: 'flex', gap: '4px', flexWrap: 'wrap', alignItems: 'center' } },
                    h('span', { class: 'tag', style: { fontSize: '10px', padding: '1px 6px' } }, catLabel),
                    h('span', { class: 'sub-hint' }, `${freqLabels[hMeta.frequency || 'daily'] || tr('Diario', 'Daily')}${timeLabels[hMeta.timeOfDay] ? ` · ${timeLabels[hMeta.timeOfDay]}` : ''} · ${Number(hb.habit_count || 0)} ${tr('marcas', 'logs')}`)
                  )
                ),
                h(
                  'div',
                  { style: { display: 'inline-flex', gap: '4px', alignItems: 'center' } },
                  h(
                    'button',
                    {
                      type: 'button',
                      class: 'btn btn-ghost btn-xs',
                      title: tr('Editar hábito', 'Edit habit'),
                      onClick: () => openHabitModal(hb, { onSaved: () => renderHabitsModule(container, tabParams) }),
                    },
                    iconSvg('edit', 12)
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      class: `btn btn-sm ${isDone ? 'btn-primary' : 'btn-soft'}`,
                      onClick: async () => {
                        try {
                          await dispatchAction('task.toggle', { id: hb.id, completed: !isDone });
                          if (!habitLog[hb.id]) habitLog[hb.id] = {};
                          if (!isDone) habitLog[hb.id][todayKey] = true;
                          else delete habitLog[hb.id][todayKey];
                          saveHabitWeekLog(habitLog);
                          renderHabitsModule(container, tabParams);
                        } catch (err) {
                          showToast(err?.message || 'Error', 'error');
                        }
                      },
                    },
                    iconSvg(isDone ? 'check' : 'repeat', 12),
                    isDone ? tr('Hecho', 'Done') : tr('Marcar', 'Check')
                  )
                )
              );
            })
          )
        )
      : h(
          'section',
          { class: 'visual-section-card', style: { padding: '20px', textAlign: 'center', marginTop: '12px' } },
          h('p', { class: 'sub-hint', style: { margin: '0' } }, tr('Aún no tienes hábitos creados. Usa el botón "Nuevo hábito" arriba para empezar y poblar tus gráficos.', 'No habits yet. Use "Nuevo hábito" above to start tracking your charts.'))
        );

  container.appendChild(
    h(
      'div',
      { class: 'editorial-scroll view-scroll' },
      h(
        'div',
        { class: 'editorial-container wide habits-window-shell', 'data-habits-window': '1' },
        h(
          'header',
          { class: 'visual-section-card habits-hero-header' },
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: '12px' } },
            area3dIconSvg('flame', 38),
            h(
              'div',
              null,
              h('div', { class: 'mono', style: { fontSize: '10.5px', letterSpacing: '0.09em', color: 'var(--accent-cyan)' } }, 'HABIT TELEMETRY // SILVER'),
              h('h1', { style: { fontSize: '19px', fontWeight: '800', margin: '2px 0 0 0', color: 'var(--text-primary)' } }, tr('Hábitos, Rachas & Gráficos de Objetivos', 'Habits, Streaks & Objective Charts'))
            )
          ),
          h(
            'div',
            { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } },
            h(
              'button',
              { type: 'button', class: 'btn btn-primary btn-sm', 'data-add-habit-btn': '1', onClick: () => openHabitModal(null, { onSaved: () => renderHabitsModule(container, tabParams) }) },
              iconSvg('repeat', 13),
              tr('Nuevo hábito', 'New habit')
            )
          )
        ),
        h(
          'div',
          { class: 'fin-kpi-strip', style: { marginTop: '12px' } },
          h('div', { class: 'fin-kpi-card' }, h('span', { class: 'sub-hint' }, tr('Cumplimiento Hoy', 'Today Rate')), h('strong', { class: 'mono', style: { fontSize: '21px', color: 'var(--accent-emerald)' } }, `${todayPct}%`), h('span', { class: 'sub-hint' }, `${doneToday}/${habits.length} ${tr('hábitos', 'habits')}`)),
          h('div', { class: 'fin-kpi-card' }, h('span', { class: 'sub-hint' }, tr('Media 14 Días', '14-Day Avg')), h('strong', { class: 'mono', style: { fontSize: '21px', color: 'var(--accent-cyan)' } }, `${avg14Pct}%`), h('span', { class: 'sub-hint' }, tr('Consistencia reciente', 'Recent consistency'))),
          h('div', { class: 'fin-kpi-card' }, h('span', { class: 'sub-hint' }, tr('Avance Objetivos', 'Objectives Done')), h('strong', { class: 'mono', style: { fontSize: '21px', color: 'var(--accent-amber)' } }, `${objPct}%`), h('span', { class: 'sub-hint' }, `${doneNodes}/${totalNodes} ${tr('hitos', 'milestones')}`))
        ),
        h(
          'div',
          { class: 'habits-charts-grid', style: { marginTop: '12px' } },
          h(
            'section',
            { class: 'visual-section-card habits-analytics-card', 'data-habits-14d-chart': '1' },
            h(
              'div',
              { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' } },
              h('h2', { style: { fontSize: '15px', margin: 0, color: 'var(--text-primary)' } }, tr('Tendencia Diaria (Últimos 14 Días)', '14-Day Daily Consistency')),
              h('span', { class: 'tag tag-cyan mono' }, `${avg14Pct}% ${tr('prom.', 'avg')}`)
            ),
            chartSvg
          ),
          branchBarsCard
        ),
        h('div', { style: { marginTop: '12px' } }, buildWeeklyHabitMatrixCard(activeTasks, cs, { hideAddBtn: true })),
        habitCatTabs,
        habitCardsStrip
      )
    )
  );
}

// ============================================================================
// Vista dedicada: Directorio de Contactos con Categorías Creables y Cumpleaños
// ============================================================================
const CONTACTS_STORAGE_KEY = 'aegis_contacts_directory_v1';
const CONTACTS_CATS_KEY = 'aegis_contact_categories_v1';
const DEFAULT_CONTACT_CATEGORIES = ['Contactos Clave', 'Amigos', 'Acuerdos & Socios', 'Proyectos en Conjunto'];

function loadContactCategories() {
  try {
    const raw = window.localStorage.getItem(CONTACTS_CATS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (_) {}
  const list = [...DEFAULT_CONTACT_CATEGORIES];
  try {
    window.localStorage.setItem(CONTACTS_CATS_KEY, JSON.stringify(list));
  } catch (_) {}
  return list;
}

function saveContactCategories(cats) {
  const clean = [...new Set((cats || []).map((c) => String(c || '').trim()).filter(Boolean))];
  try {
    window.localStorage.setItem(CONTACTS_CATS_KEY, JSON.stringify(clean));
  } catch (_) {}
  return clean;
}

function loadContactsDirectory() {
  try {
    const raw = window.localStorage.getItem(CONTACTS_STORAGE_KEY);
    if (raw !== null) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (_) {}
  // Migrar contactos previos desde student_workspace.general_contacts si existían
  const prev = Array.isArray(store.commandState?.student_workspace?.general_contacts)
    ? store.commandState.student_workspace.general_contacts
    : [];
  const seeded = prev.map((c, idx) => ({
    id: c.id || `cnt-${Date.now()}-${idx}`,
    name: c.name || tr('Contacto', 'Contact'),
    category: c.category || DEFAULT_CONTACT_CATEGORIES[0],
    role: c.role || '',
    company: c.company || '',
    contactInfo: c.email || c.phone || c.handle || '',
    birthday: c.birthday || '',
    agreements: c.agreements || '',
    jointProjects: c.projects || c.jointProjects || '',
    notes: c.notes || '',
  }));
  try {
    window.localStorage.setItem(CONTACTS_STORAGE_KEY, JSON.stringify(seeded));
  } catch (_) {}
  return seeded;
}

function saveContactsDirectory(contacts) {
  const safe = Array.isArray(contacts) ? contacts : [];
  try {
    window.localStorage.setItem(CONTACTS_STORAGE_KEY, JSON.stringify(safe));
  } catch (_) {}
  recordGeneralAppActivity(true);
  return safe;
}

function daysUntilBirthday(isoDate) {
  if (!isoDate || typeof isoDate !== 'string') return null;
  const parts = isoDate.split('-').map((n) => Number(n));
  if (parts.length < 3 || !Number.isFinite(parts[1]) || !Number.isFinite(parts[2])) return null;
  const now = new Date();
  const todayMid = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let next = new Date(now.getFullYear(), parts[1] - 1, parts[2]);
  if (next < todayMid) next = new Date(now.getFullYear() + 1, parts[1] - 1, parts[2]);
  return Math.round((next - todayMid) / 86400000);
}

export function renderContactsModule(container, tabParams = {}) {
  return renderUnifiedContactsModule(container, tabParams);
}

function _legacyRenderContactsModuleUnused(container, tabParams = {}) {
  void tabParams;
  clear(container);

  let categories = loadContactCategories();
  let contacts = loadContactsDirectory();
  let activeCat = 'all';
  let searchQuery = '';

  const stage = h('div', { class: 'editorial-scroll view-scroll' });
  const shell = h('div', { class: 'editorial-container wide contacts-directory-shell', 'data-contacts-view': '1' });

  const openCategoryCreator = (onCreated = null) => {
    const inp = h('input', { type: 'text', class: 'input', placeholder: tr('Ej: Clientes VIP, Universidad, Mentoría…', 'E.g. VIP Clients, University, Mentors…') });
    const submit = () => {
      const val = String(inp.value || '').trim();
      if (!val) return;
      categories = saveContactCategories([...categories, val]);
      activeCat = val;
      closeModal();
      repaint();
      if (typeof onCreated === 'function') onCreated(val);
      showToast(tr(`Categoría "${val}" creada.`, `Category "${val}" created.`), 'success', 1600);
    };
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        submit();
      }
    });
    openModal({
      title: tr('Nueva Categoría de Contactos', 'New Contact Category'),
      width: '420px',
      body: h('div', { style: { display: 'flex', flexDirection: 'column', gap: '10px' } }, h('label', { class: 'form-label' }, tr('Nombre de la pestaña / categoría', 'Tab / category name')), inp),
      footer: [
        h('button', { type: 'button', class: 'btn btn-ghost', onClick: () => closeModal() }, tr('Cancelar', 'Cancel')),
        h('button', { type: 'button', class: 'btn btn-primary', onClick: submit }, tr('Crear categoría', 'Create category')),
      ],
    });
  };

  const openContactModal = (existing = null) => {
    const isEdit = Boolean(existing);
    const nameInp = h('input', { type: 'text', class: 'input', value: existing?.name || '', placeholder: tr('Nombre completo o alias', 'Full name or alias') });
    const curCat = existing?.category || (activeCat !== 'all' ? activeCat : categories[0] || DEFAULT_CONTACT_CATEGORIES[0]);
    if (curCat && !categories.includes(curCat)) categories = saveContactCategories([...categories, curCat]);

    const catSel = h('select', { class: 'select', 'data-contact-form-cat': '1' }, ...categories.map((c) => h('option', { value: c, selected: c === curCat }, c)));
    const newCatInp = h('input', { type: 'text', class: 'input input-sm', placeholder: tr('+ Nueva categoría rápida…', '+ Quick new category…') });
    const roleInp = h('input', { type: 'text', class: 'input', value: existing?.role || '', placeholder: tr('Rol / Profesión / Relación', 'Role / Relationship') });
    const companyInp = h('input', { type: 'text', class: 'input', value: existing?.company || '', placeholder: tr('Empresa / Grupo / Club', 'Company / Group') });
    const infoInp = h('input', { type: 'text', class: 'input', value: existing?.contactInfo || '', placeholder: tr('Teléfono, email o @usuario', 'Phone, email, or @handle') });
    const bdayInp = h('input', { type: 'date', class: 'input', value: existing?.birthday || '' });
    const agreeInp = h('textarea', { class: 'textarea', rows: '2', placeholder: tr('Acuerdos vigentes, favores o compromisos…', 'Active agreements, terms, or commitments…') }, existing?.agreements || '');
    const projInp = h('input', { type: 'text', class: 'input', value: existing?.jointProjects || '', placeholder: tr('Proyectos en conjunto (ej: App Alpha, Viaje)', 'Joint projects (e.g. Alpha App, Trip)') });
    const notesInp = h('textarea', { class: 'textarea', rows: '2', placeholder: tr('Notas personales, gustos o contexto…', 'Personal notes, interests, context…') }, existing?.notes || '');

    const addCatInline = () => {
      const val = String(newCatInp.value || '').trim();
      if (!val) return;
      categories = saveContactCategories([...categories, val]);
      clear(catSel);
      catSel.append(...categories.map((c) => h('option', { value: c, selected: c === val }, c)));
      catSel.value = val;
      newCatInp.value = '';
    };

    const handleSave = () => {
      const cleanName = String(nameInp.value || '').trim();
      if (!cleanName) {
        showToast(tr('Ingresa al menos el nombre del contacto.', 'Enter at least a contact name.'), 'error');
        return;
      }
      if (String(newCatInp.value || '').trim()) addCatInline();
      const entry = {
        id: existing?.id || `cnt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: cleanName,
        category: catSel.value || categories[0] || DEFAULT_CONTACT_CATEGORIES[0],
        role: String(roleInp.value || '').trim(),
        company: String(companyInp.value || '').trim(),
        contactInfo: String(infoInp.value || '').trim(),
        birthday: String(bdayInp.value || '').trim(),
        agreements: String(agreeInp.value || '').trim(),
        jointProjects: String(projInp.value || '').trim(),
        notes: String(notesInp.value || '').trim(),
        updatedAt: localDateKey(new Date()),
      };
      if (isEdit) {
        contacts = contacts.map((c) => (c.id === existing.id ? entry : c));
      } else {
        contacts = [entry, ...contacts];
      }
      saveContactsDirectory(contacts);
      closeModal();
      repaint();
      showToast(tr('Contacto guardado.', 'Contact saved.'), 'success', 1600);
    };

    openModal({
      title: isEdit ? tr('Editar Ficha de Contacto', 'Edit Contact Card') : tr('Nuevo Contacto Clave', 'New Key Contact'),
      width: '580px',
      body: h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: '10px' } },
        h(
          'div',
          { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' } },
          h('label', { class: 'form-field' }, h('span', { class: 'form-label' }, tr('Nombre', 'Name')), nameInp),
          h('label', { class: 'form-field' }, h('span', { class: 'form-label' }, tr('Categoría (pestaña)', 'Category (tab)')), catSel)
        ),
        h(
          'div',
          { style: { display: 'flex', gap: '8px', alignItems: 'center' } },
          newCatInp,
          h('button', { type: 'button', class: 'btn btn-soft btn-sm', onClick: addCatInline }, '+ ', tr('Categoría', 'Category'))
        ),
        h(
          'div',
          { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' } },
          h('label', { class: 'form-field' }, h('span', { class: 'form-label' }, tr('Rol / Vínculo', 'Role / Link')), roleInp),
          h('label', { class: 'form-field' }, h('span', { class: 'form-label' }, tr('Organización / Club', 'Organization / Group')), companyInp)
        ),
        h(
          'div',
          { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' } },
          h('label', { class: 'form-field' }, h('span', { class: 'form-label' }, tr('Tel / Email / Red', 'Phone / Email / Handle')), infoInp),
          h('label', { class: 'form-field' }, h('span', { class: 'form-label' }, tr('Cumpleaños', 'Birthday')), bdayInp)
        ),
        h('label', { class: 'form-field' }, h('span', { class: 'form-label' }, tr('Proyectos en conjunto', 'Joint projects')), projInp),
        h('label', { class: 'form-field' }, h('span', { class: 'form-label' }, tr('Acuerdos & compromisos', 'Agreements & commitments')), agreeInp),
        h('label', { class: 'form-field' }, h('span', { class: 'form-label' }, tr('Notas adicionales', 'Additional notes')), notesInp)
      ),
      footer: [
        h('button', { type: 'button', class: 'btn btn-ghost', onClick: () => closeModal() }, tr('Cancelar', 'Cancel')),
        h('button', { type: 'button', class: 'btn btn-primary', 'data-contact-save-btn': '1', onClick: handleSave }, tr('Guardar ficha', 'Save contact')),
      ],
    });
  };

  const repaint = () => {
    clear(shell);
    const upcomingBdays = contacts
      .map((c) => ({ contact: c, days: daysUntilBirthday(c.birthday) }))
      .filter((x) => x.days !== null && x.days <= 30)
      .sort((a, b) => a.days - b.days);

    const header = h(
      'header',
      { class: 'visual-section-card contacts-hero-header' },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '12px' } },
        area3dIconSvg('users', 38),
        h(
          'div',
          null,
          h('div', { class: 'mono', style: { fontSize: '10.5px', letterSpacing: '0.09em', color: 'var(--accent-cyan)' } }, 'NETWORK & ALLIANCES // Ag-47'),
          h('h1', { style: { fontSize: '19px', fontWeight: '800', margin: '2px 0 0 0', color: 'var(--text-primary)' } }, tr('Contactos Clave, Cumpleaños & Acuerdos', 'Key Contacts, Birthdays & Agreements'))
        )
      ),
      h(
        'div',
        { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } },
        h('input', {
          type: 'search',
          class: 'input input-sm',
          style: { width: '210px' },
          value: searchQuery,
          placeholder: tr('Buscar contacto, proyecto o acuerdo…', 'Search name, project, or agreement…'),
          onInput: (e) => {
            searchQuery = String(e.target.value || '');
            repaint();
          },
        }),
        h(
          'button',
          { type: 'button', class: 'btn btn-soft btn-sm', 'data-contacts-add-cat': '1', onClick: () => openCategoryCreator() },
          iconSvg('plus', 12),
          tr('Nueva categoría', 'New category')
        ),
        h(
          'button',
          { type: 'button', class: 'btn btn-primary btn-sm', 'data-contacts-add-btn': '1', onClick: () => openContactModal(null) },
          iconSvg('plus', 13),
          tr('Nuevo contacto', 'New contact')
        )
      )
    );

    const catTabsBar = h(
      'nav',
      { class: 'contacts-category-tabs', 'data-contacts-cat-tabs': '1', role: 'tablist' },
      h(
        'button',
        {
          type: 'button',
          class: `contacts-cat-tab ${activeCat === 'all' ? 'active' : ''}`,
          'data-contact-cat': 'all',
          onClick: () => {
            activeCat = 'all';
            repaint();
          },
        },
        tr('Todos', 'All'),
        h('span', { class: 'code-pill' }, String(contacts.length))
      ),
      ...categories.map((catName) => {
        const cnt = contacts.filter((c) => c.category === catName).length;
        return h(
          'button',
          {
            type: 'button',
            class: `contacts-cat-tab ${activeCat === catName ? 'active' : ''}`,
            'data-contact-cat': catName,
            onClick: () => {
              activeCat = catName;
              repaint();
            },
          },
          catName,
          h('span', { class: 'code-pill' }, String(cnt)),
          categories.length > 1
            ? h(
                'span',
                {
                  class: 'contacts-cat-del',
                  title: tr('Quitar pestaña', 'Remove tab'),
                  onClick: (ev) => {
                    ev.stopPropagation();
                    categories = saveContactCategories(categories.filter((c) => c !== catName));
                    if (activeCat === catName) activeCat = 'all';
                    repaint();
                  },
                },
                '×'
              )
            : null
        );
      })
    );

    const bdayStrip =
      upcomingBdays.length > 0
        ? h(
            'div',
            { class: 'contacts-bday-banner' },
            iconSvg('gift', 15),
            h('strong', null, tr('Cumpleaños próximos:', 'Upcoming birthdays:')),
            ...upcomingBdays.slice(0, 5).map((item) =>
              h(
                'span',
                { class: 'tag tag-amber' },
                `${item.contact.name} · ${item.days === 0 ? tr('¡Hoy!', 'Today!') : tr(`en ${item.days}d`, `in ${item.days}d`)}`
              )
            )
          )
        : null;

    const qLow = searchQuery.trim().toLowerCase();
    const filtered = contacts.filter((c) => {
      if (activeCat !== 'all' && c.category !== activeCat) return false;
      if (!qLow) return true;
      const hay = `${c.name} ${c.role} ${c.company} ${c.jointProjects} ${c.agreements} ${c.notes}`.toLowerCase();
      return hay.includes(qLow);
    });

    const cardsGrid =
      filtered.length > 0
        ? h(
            'div',
            { class: 'contacts-cards-grid' },
            ...filtered.map((c) => {
              const initials = String(c.name || '?')
                .split(/\s+/)
                .slice(0, 2)
                .map((w) => w[0]?.toUpperCase() || '')
                .join('');
              const bDays = daysUntilBirthday(c.birthday);
              return h(
                'article',
                { class: 'visual-section-card contact-dossier-card', 'data-contact-id': c.id },
                h(
                  'div',
                  { class: 'contact-card-top' },
                  h('div', { class: 'contact-avatar-badge mono' }, initials || 'C'),
                  h(
                    'div',
                    { style: { minWidth: 0, flex: '1' } },
                    h('h3', { class: 'contact-card-name' }, c.name),
                    h('div', { class: 'sub-hint' }, [c.role, c.company].filter(Boolean).join(' · ') || c.category)
                  ),
                  h('span', { class: 'tag tag-cyan' }, c.category)
                ),
                h(
                  'div',
                  { class: 'contact-card-meta' },
                  c.contactInfo ? h('div', { class: 'contact-meta-line' }, iconSvg('mail', 12), h('span', null, c.contactInfo)) : null,
                  c.birthday
                    ? h(
                        'div',
                        { class: 'contact-meta-line' },
                        iconSvg('gift', 12),
                        h('span', null, `${tr('Cumpleaños:', 'Birthday:')} ${c.birthday}${bDays !== null && bDays <= 30 ? ` (${bDays === 0 ? tr('¡Hoy!', 'Today!') : `${bDays}d`})` : ''}`)
                      )
                    : null,
                  c.jointProjects
                    ? h('div', { class: 'contact-meta-line is-project' }, iconSvg('layers', 12), h('span', null, `${tr('Proyectos:', 'Projects:')} ${c.jointProjects}`))
                    : null,
                  c.agreements
                    ? h('div', { class: 'contact-meta-line is-agreement' }, iconSvg('shield', 12), h('span', null, `${tr('Acuerdos:', 'Agreements:')} ${c.agreements}`))
                    : null,
                  c.notes ? h('p', { class: 'contact-card-notes' }, c.notes) : null
                ),
                h(
                  'div',
                  { class: 'contact-card-actions' },
                  h(
                    'button',
                    { type: 'button', class: 'btn btn-soft btn-xs', onClick: () => openContactModal(c) },
                    iconSvg('edit', 11),
                    tr('Editar', 'Edit')
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      class: 'btn btn-danger btn-xs',
                      onClick: async () => {
                        const ok = await confirmModal({
                          title: tr('Eliminar contacto', 'Delete contact'),
                          message: tr(`¿Eliminar a ${c.name} de tu directorio?`, `Remove ${c.name}?`),
                          confirmLabel: tr('Eliminar', 'Delete'),
                          danger: true,
                        });
                        if (!ok) return;
                        contacts = saveContactsDirectory(contacts.filter((x) => x.id !== c.id));
                        repaint();
                      },
                    },
                    iconSvg('trash', 11),
                    tr('Eliminar', 'Delete')
                  )
                )
              );
            })
          )
        : h(
            'section',
            { class: 'visual-section-card', style: { padding: '28px', textAlign: 'center' } },
            h('p', { class: 'sub-hint', style: { marginBottom: '12px' } }, tr('No hay fichas de contacto en esta categoría todavía.', 'No contact cards in this category yet.')),
            h('button', { type: 'button', class: 'btn btn-primary btn-sm', onClick: () => openContactModal(null) }, iconSvg('plus', 13), tr('Agregar contacto aquí', 'Add contact here'))
          );

    shell.append(header, catTabsBar, bdayStrip || '', cardsGrid);
  };

  repaint();
  stage.appendChild(shell);
  container.appendChild(stage);
}

/**
 * Revisión Semanal Guiada (5 min) — Modal liviano en 4 pasos rápidos:
 *  1. Tareas vencidas (reprogramar a hoy o completar)
 *  2. Constancia de hábitos (rachas y tildar hoy)
 *  3. Ítems por reponer en Despensa
 *  4. Obligaciones y gastos/ingresos fijos pendientes de confirmación
 */
export function openWeeklyReviewModal({ onDone = null } = {}) {
  let stepIdx = 0;
  const STEPS = [
    { id: 'overdue', title: tr('1. Tareas vencidas', '1. Overdue Tasks') },
    { id: 'habits', title: tr('2. Constancia de hábitos', '2. Habit Consistency') },
    { id: 'pantry', title: tr('3. Despensa por reponer', '3. Pantry Restock') },
    { id: 'fixed', title: tr('4. Obligaciones pendientes', '4. Pending Fixed Bills') },
  ];

  const todayIso = localDateKey();
  const host = h('div', {
    style: { display: 'flex', flexDirection: 'column', gap: '14px' },
    'data-weekly-review-modal': '1',
  });

  const prevBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-ghost',
      onClick: () => {
        if (stepIdx > 0) {
          stepIdx -= 1;
          renderStep();
        }
      },
    },
    tr('← Anterior', '← Back')
  );
  const nextBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-primary',
      'data-weekly-review-next': '1',
      onClick: () => {
        if (stepIdx < STEPS.length - 1) {
          stepIdx += 1;
          renderStep();
        } else {
          closeModal();
          showToast(tr('✓ Revisión Semanal completada.', '✓ Weekly Review completed.'), 'success', 2200);
          onDone?.();
        }
      },
    },
    tr('Siguiente →', 'Next →')
  );

  function renderStep() {
    clear(host);
    prevBtn.style.visibility = stepIdx === 0 ? 'hidden' : 'visible';
    nextBtn.textContent = stepIdx === STEPS.length - 1 ? tr('Finalizar revisión ✓', 'Finish review ✓') : tr('Siguiente →', 'Next →');

    const cs = store.commandState || {};
    const tasks = Array.isArray(cs.tasks) ? cs.tasks.filter((t) => t && !t.deleted_at) : [];

    // Stepper bar
    const stepper = h(
      'div',
      { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } },
      ...STEPS.map((st, idx) =>
        h(
          'button',
          {
            type: 'button',
            class: `vnext-pill-btn${idx === stepIdx ? ' is-accent' : ''}`,
            style: { fontSize: '11.5px', padding: '5px 10px' },
            'data-weekly-review-step': st.id,
            onClick: () => {
              stepIdx = idx;
              renderStep();
            },
          },
          st.title
        )
      )
    );
    host.appendChild(stepper);

    if (stepIdx === 0) {
      const overdue = tasks.filter(
        (t) => t.category !== 'habit' && t.due_date && String(t.due_date) < todayIso && !t.completed_cycle
      );
      host.appendChild(
        h(
          'div',
          { class: 'apex-inline-hint' },
          tr(
            `Tenés ${overdue.length} tarea(s) vencida(s). Pasalas a hoy o marcalas completas para arrancar la semana liviano.`,
            `You have ${overdue.length} overdue task(s). Reschedule to today or complete them.`
          )
        )
      );
      if (!overdue.length) {
        host.appendChild(
          h('div', { class: 'vnext-card', style: { padding: '18px', textAlign: 'center', color: '#34D399' } }, tr('✓ ¡Sin tareas vencidas!', '✓ No overdue tasks!'))
        );
      } else {
        host.appendChild(
          h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '290px', overflowY: 'auto' } },
            ...overdue.map((t) =>
              h(
                'div',
                {
                  style: {
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '8px',
                    padding: '8px 12px',
                    borderRadius: '11px',
                    background: 'var(--bg-surface-2, rgba(255,255,255,0.04))',
                  },
                },
                h(
                  'div',
                  { style: { display: 'flex', flexDirection: 'column', gap: '2px', minWidth: '0' } },
                  h('strong', { style: { fontSize: '12.5px' } }, t.title),
                  h('span', { class: 'sub-hint mono', style: { fontSize: '11px', color: '#FB7185' } }, `${tr('Vencía:', 'Due:')} ${t.due_date}`)
                ),
                h(
                  'div',
                  { style: { display: 'flex', gap: '6px', flexShrink: '0' } },
                  h(
                    'button',
                    {
                      type: 'button',
                      class: 'btn btn-soft btn-xs',
                      onClick: async () => {
                        await dispatchAction('task.update', { id: t.id, due_date: todayIso }, { recordUndo: false });
                        renderStep();
                      },
                    },
                    tr('Pasar a hoy', 'Move to today')
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      class: 'btn btn-ghost btn-xs',
                      onClick: async () => {
                        await dispatchAction('task.toggle', { id: t.id, completed: true }, { recordUndo: false });
                        renderStep();
                      },
                    },
                    tr('Completar', 'Done')
                  )
                )
              )
            )
          )
        );
      }
    } else if (stepIdx === 1) {
      const habits = tasks.filter((t) => t.category === 'habit');
      const doneTodayCount = habits.filter((t) => String(t.completed_cycle || '') === todayIso).length;
      host.appendChild(
        h(
          'div',
          { class: 'apex-inline-hint' },
          tr(
            `${doneTodayCount} de ${habits.length} hábito(s) completados hoy. Revisá tu constancia y tildá los que ya hiciste.`,
            `${doneTodayCount} of ${habits.length} habit(s) completed today.`
          )
        )
      );
      if (!habits.length) {
        host.appendChild(
          h('div', { class: 'vnext-card', style: { padding: '18px', textAlign: 'center' } }, tr('Aún no creaste hábitos.', 'No habits created yet.'))
        );
      } else {
        host.appendChild(
          h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '290px', overflowY: 'auto' } },
            ...habits.map((hb) => {
              const doneToday = String(hb.completed_cycle || '') === todayIso;
              return h(
                'div',
                {
                  style: {
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '8px',
                    padding: '8px 12px',
                    borderRadius: '11px',
                    background: 'var(--bg-surface-2, rgba(255,255,255,0.04))',
                  },
                },
                h(
                  'div',
                  { style: { display: 'flex', flexDirection: 'column', gap: '2px' } },
                  h(
                    'div',
                    { style: { display: 'flex', alignItems: 'center', gap: '6px' } },
                    h('strong', { style: { fontSize: '12.5px' } }, hb.title),
                    hb.auto_trigger?.enabled ? h('span', { class: 'tag tag-cyan', style: { fontSize: '10px' } }, 'Auto') : null
                  ),
                  h('span', { class: 'sub-hint mono', style: { fontSize: '11px' } }, `${tr('Acumulado:', 'Count:')} ${Number(hb.habit_count || 0)}`)
                ),
                doneToday
                  ? h('span', { class: 'tag tag-emerald', style: { fontSize: '11px' } }, tr('Hecho hoy ✓', 'Done today ✓'))
                  : h(
                      'button',
                      {
                        type: 'button',
                        class: 'btn btn-soft btn-xs',
                        onClick: async () => {
                          await dispatchAction('task.toggle', { id: hb.id, completed: true }, { recordUndo: false });
                          renderStep();
                        },
                      },
                      tr('Tildar hoy', 'Check today')
                    )
              );
            })
          )
        );
      }
    } else if (stepIdx === 2) {
      const stockItems = Array.isArray(cs.treasury?.stock_inventory?.items) ? cs.treasury.stock_inventory.items : [];
      const lowItems = stockItems.filter((it) => {
        if (!it || (it.status && it.status !== 'active') || (it.kind || 'consumable') !== 'consumable') return false;
        if (it.mode === 'percent') {
          return Number(it.remaining_pct ?? 100) <= Number(it.low_threshold_pct ?? 25);
        }
        return Number(it.remaining_qty ?? 0) <= Number(it.low_threshold_qty ?? 1);
      });
      host.appendChild(
        h(
          'div',
          { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
          h('span', { class: 'apex-inline-hint' }, tr(`${lowItems.length} consumible(s) por reponer en Despensa.`, `${lowItems.length} pantry item(s) low on stock.`)),
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-soft btn-xs',
              onClick: () => {
                closeModal();
                window.__apexStockJump = { kind: 'consumable', query: '' };
                window.__aegisNavigateToApp?.('finance', 'stock');
              },
            },
            tr('Abrir Despensa y Lista de Compras →', 'Open Pantry & Shopping List →')
          )
        )
      );
      if (!lowItems.length) {
        host.appendChild(
          h('div', { class: 'vnext-card', style: { padding: '18px', textAlign: 'center', color: '#34D399' } }, tr('✓ Despensa abastecida: ningún ítem bajo mínimo.', '✓ Pantry stocked: no low items.'))
        );
      } else {
        host.appendChild(
          h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '270px', overflowY: 'auto' } },
            ...lowItems.map((it) =>
              h(
                'div',
                {
                  style: {
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '8px',
                    padding: '8px 12px',
                    borderRadius: '11px',
                    background: 'var(--bg-surface-2, rgba(255,255,255,0.04))',
                  },
                },
                h('strong', { style: { fontSize: '12.5px' } }, `${it.name} (${it.category || tr('Despensa', 'Pantry')})`),
                h(
                  'span',
                  { class: 'tag tag-amber mono', style: { fontSize: '11px' } },
                  it.mode === 'percent' ? `${Math.round(Number(it.remaining_pct ?? 0))}%` : `${it.remaining_qty ?? 0} ${it.unit_label || 'u.'}`
                )
              )
            )
          )
        );
      }
    } else {
      const radarFixed = computeUnifiedRadarEvents(cs).filter(
        (ev) => (ev.kind === 'recurring' || ev.kind === 'obligation') && (ev.pendingConfirmation || ev.days <= 7)
      );
      host.appendChild(
        h(
          'div',
          { class: 'apex-inline-hint' },
          tr(
            `${radarFixed.length} obligación(es) / movimiento(s) fijo(s) pendientes de confirmación o próximos en 7 días.`,
            `${radarFixed.length} fixed bill(s) / recurring item(s) pending confirmation or due within 7 days.`
          )
        )
      );
      if (!radarFixed.length) {
        host.appendChild(
          h('div', { class: 'vnext-card', style: { padding: '18px', textAlign: 'center', color: '#34D399' } }, tr('✓ Sin obligaciones pendientes de confirmación.', '✓ No pending fixed obligations.'))
        );
      } else {
        host.appendChild(
          h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '280px', overflowY: 'auto' } },
            ...radarFixed.map((ev) => {
              const fixedItem = {
                id: String(ev.raw?.id || ''),
                itemType: ev.itemType || ev.kind,
                kind: ev.txKind || 'expense',
                title: ev.title,
                amountCents: ev.amountCents,
                accountId: ev.raw?.account_id || null,
                scheduledDate: ev.dateIso,
                ym: String(ev.dateIso || '').slice(0, 7),
              };
              return h(
                'div',
                {
                  style: {
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '8px',
                    flexWrap: 'wrap',
                    padding: '8px 12px',
                    borderRadius: '11px',
                    background: 'var(--bg-surface-2, rgba(255,255,255,0.04))',
                  },
                },
                h(
                  'div',
                  { style: { display: 'flex', flexDirection: 'column', gap: '2px' } },
                  h('strong', { style: { fontSize: '12.5px' } }, ev.title),
                  h('span', { class: 'sub-hint mono', style: { fontSize: '11px' } }, `${ev.dateIso} · ${store.privacyMode ? '••••' : formatCents(ev.amountCents)}`)
                ),
                h(
                  'div',
                  { style: { display: 'flex', gap: '5px', flexWrap: 'wrap' } },
                  h(
                    'button',
                    {
                      type: 'button',
                      class: 'btn btn-soft btn-xs',
                      onClick: () =>
                        openConfirmFixedAmountModal({
                          item: fixedItem,
                          formatMoney: formatCents,
                          onConfirmed: () => openWeeklyReviewModal({ onDone }),
                        }),
                    },
                    tr('Confirmar', 'Confirm')
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      class: 'btn btn-ghost btn-xs',
                      onClick: () =>
                        openMiniCalendarRescheduleModal({
                          id: fixedItem.id,
                          itemType: fixedItem.itemType,
                          title: fixedItem.title,
                          ym: fixedItem.ym,
                          currentIso: fixedItem.scheduledDate,
                          onSaved: () => openWeeklyReviewModal({ onDone }),
                        }),
                    },
                    tr('Cambiar día', 'Reschedule')
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      class: 'btn btn-ghost btn-xs',
                      onClick: async () => {
                        await dispatchAction(
                          'treasury.recurring.skip_once',
                          { id: fixedItem.id, item_type: fixedItem.itemType, date: fixedItem.scheduledDate, skip: true },
                          { recordUndo: false }
                        );
                        renderStep();
                      },
                    },
                    tr('Omitir', 'Skip')
                  )
                )
              );
            })
          )
        );
      }
    }
  }

  renderStep();

  openModal({
    title: tr('Revisión Semanal Guiada (5 min)', 'Guided Weekly Review (5 min)'),
    width: '680px',
    body: host,
    footer: [prevBtn, nextBtn],
  });
}
