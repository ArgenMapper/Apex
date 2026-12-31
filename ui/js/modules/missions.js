/**
 * AEGIS — Módulo 02: Árbol de Progreso (Estilo EU5 Limpio y Espacial)
 * Columnas independientes por Rama desde Fila I (Tier 1, Tier 2, ...),
 * nodos minimalistas sin carditis, Popover contextual flotante auto-ajustado,
 * conectores SVG Bézier suaves y sólidos, y soporte Pro / RPG.
 */

import { clear, h, iconSvg, sanitizeUrl, svg, withPreservedScroll } from '../dom.js';
import { callPickAndSaveMedia, resolveMediaSrc } from '../bridge-client.js';
import {
  ATTRIBUTE_LABELS,
  BRANCH_THEMES,
  bus,
  dispatchAction,
  formatCents,
  getAttributeLabel,
  getBranchTheme,
  isProMode,
  parseMoneyInputToCents,
  store,
  term,
} from '../state.js';
import { closeModal, openModal } from '../components/modal.js';
import { buildHelpQBtn as buildUnifiedHelpQBtn } from '../components/help.js';
import { hideTooltip, moveTooltip, showTooltip } from '../components/tooltip.js';
import { showToast } from '../components/toast.js';
import { openPromoteToCvModal } from './growth/cv-builder.js';

const ICON_STORAGE_KEY = 'aegis_mission_node_icons';

const isEn = () => (store.config?.ui_prefs?.language || 'es') === 'en';
const tr = (es, en) => (isEn() ? en : es);

function colorIcon(name, size = 14, color = '') {
  const ic = iconSvg(name, size);
  if (color) {
    ic.style.color = color;
    ic.style.flexShrink = '0';
  }
  return ic;
}

function buildHelpQBtn(title, bodyText, ariaLabel = null) {
  if (title && typeof title === 'object') {
    return buildUnifiedHelpQBtn({
      sectionLabel: tr('Árbol de Objetivos · Guía rápida', 'Goals Map · Quick guide'),
      ...title,
    });
  }
  return buildUnifiedHelpQBtn({
    title,
    sectionLabel: tr('Árbol de Objetivos · Guía rápida', 'Goals Map · Quick guide'),
    summary: Array.isArray(bodyText) ? bodyText[0] || '' : bodyText || '',
    bullets: Array.isArray(bodyText) ? bodyText.slice(1) : [],
    tooltip: ariaLabel || title,
  });
}

const DEFAULT_PHASES = [
  'Fase I: Fundamentos',
  'Fase II: Desarrollo',
  'Fase III: Consolidación',
  'Fase IV: Dominio',
];

const DEFAULT_PHASES_EN = [
  'Phase I: Foundations',
  'Phase II: Development',
  'Phase III: Consolidation',
  'Phase IV: Mastery',
];

const getDefaultPhases = () => (isEn() ? [...DEFAULT_PHASES_EN] : [...DEFAULT_PHASES]);

const ROMAN_NUMERALS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'];

function isGoalAnimEnabled() {
  if (document.body.classList.contains('anim-reduced')) return false;
  if (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    return false;
  }
  return true;
}

function getNodeViewportCenter(nodeId, fallbackPt = null) {
  const el = nodeId ? document.querySelector(`.tree-node-slim[data-node-id="${nodeId}"]`) : null;
  if (el) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }
  }
  if (fallbackPt && Number.isFinite(fallbackPt.x) && Number.isFinite(fallbackPt.y)) {
    return fallbackPt;
  }
  return { x: Math.round(window.innerWidth * 0.5), y: Math.round(window.innerHeight * 0.44) };
}

function triggerGoalStartEffect(nodeId) {
  if (!isGoalAnimEnabled()) return;
  requestAnimationFrame(() => {
    const card = nodeId ? document.querySelector(`.tree-node-slim[data-node-id="${nodeId}"]`) : null;
    if (!card) return;
    card.classList.remove('is-launching-goal');
    void card.offsetWidth;
    card.classList.add('is-launching-goal');
    const pill = document.createElement('div');
    pill.className = 'tree-goal-launch-pill';
    pill.textContent = tr('⚡ EN DESARROLLO', '⚡ IN PROGRESS');
    card.appendChild(pill);
    setTimeout(() => {
      card.classList.remove('is-launching-goal');
      pill.remove();
    }, 1250);
  });
}

function triggerGoalCompletionFireworks(nodeId, fallbackPt = null) {
  if (!isGoalAnimEnabled()) return;
  requestAnimationFrame(() => {
    const origin = getNodeViewportCenter(nodeId, fallbackPt);
    const layer = document.createElement('div');
    layer.className = 'aegis-fireworks-layer';
    document.body.appendChild(layer);

    const palette = ['#FBBF24', '#34D399', '#38BDF8', '#F472B6', '#A78BFA', '#FFFBEB'];
    const bursts = [
      { dx: 0, dy: 0, delay: 0, count: 18, radius: 112 },
      { dx: -82, dy: -40, delay: 140, count: 14, radius: 84 },
      { dx: 84, dy: -34, delay: 260, count: 14, radius: 86 },
    ];

    bursts.forEach((b, bIdx) => {
      const bx = Math.max(40, Math.min(window.innerWidth - 40, origin.x + b.dx));
      const by = Math.max(40, Math.min(window.innerHeight - 40, origin.y + b.dy));

      const ring = document.createElement('div');
      ring.className = 'aegis-firework-ring';
      ring.style.left = `${bx}px`;
      ring.style.top = `${by}px`;
      ring.style.setProperty('--spark-color', palette[bIdx % palette.length]);
      ring.style.animationDelay = `${b.delay}ms`;
      layer.appendChild(ring);

      for (let i = 0; i < b.count; i++) {
        const spark = document.createElement('span');
        spark.className = 'aegis-firework-spark';
        const angle = (Math.PI * 2 * i) / b.count + (bIdx * 0.21);
        const dist = b.radius * (0.68 + ((i % 3) * 0.18));
        const tx = Math.cos(angle) * dist;
        const ty = Math.sin(angle) * dist;
        spark.style.left = `${bx}px`;
        spark.style.top = `${by}px`;
        spark.style.setProperty('--tx', `${tx.toFixed(1)}px`);
        spark.style.setProperty('--ty', `${ty.toFixed(1)}px`);
        spark.style.setProperty('--spark-color', palette[(i + bIdx) % palette.length]);
        spark.style.animationDelay = `${b.delay}ms`;
        layer.appendChild(spark);
      }
    });

    setTimeout(() => layer.remove(), 1750);
  });
}

export const TREE_TEMPLATES = [
  {
    id: 'academic-semester',
    title: 'Semestre Académico',
    titleEn: 'Academic Semester',
    subtitle: 'Cursado, trabajos prácticos, parciales y aprobación final.',
    subtitleEn: 'Coursework, assignments, midterms, and final passing grade.',
    icon: 'book',
    iconColor: '#38BDF8',
    phases: [
      'Fase I: Fundamentos',
      'Fase II: Cursado y TP',
      'Fase III: Parciales',
      'Fase IV: Finales y Cierre',
    ],
    phasesEn: [
      'Phase I: Foundations',
      'Phase II: Lectures & Labs',
      'Phase III: Midterms',
      'Phase IV: Finals & Wrap-up',
    ],
    branches: [
      { id: 'br-teoria', name: 'Cursado y Teoría', nameEn: 'Coursework & Theory', color: '#38BDF8', icon: 'book' },
      { id: 'br-practica', name: 'Práctica y Parciales', nameEn: 'Practice & Midterms', color: '#A78BFA', icon: 'target' },
      { id: 'br-proyecto', name: 'Proyecto Integrador', nameEn: 'Capstone Project', color: '#34D399', icon: 'flask' },
    ],
    nodes: [
      {
        key: 'n1',
        branch: 'br-teoria',
        phase: 0,
        attr: 'intellect',
        title: 'Organizar cronograma y bibliografía',
        titleEn: 'Organize schedule and syllabus',
        desc: 'Mapear fechas de entrega, programas y bibliografía obligatoria.',
        descEn: 'Map assignment deadlines, syllabi, and required readings.',
        steps: ['Descargar programas de materias', 'Anotar fechas de parciales'],
        stepsEn: ['Download course syllabi', 'Record exam dates'],
        requires: [],
      },
      {
        key: 'n2',
        branch: 'br-teoria',
        phase: 1,
        attr: 'intellect',
        title: 'Resúmenes de Unidad 1-4',
        titleEn: 'Unit 1-4 Summaries',
        desc: 'Sintetizar conceptos clave y mapas conceptuales al día.',
        descEn: 'Synthesize key concepts and up-to-date study maps.',
        steps: ['Completar apuntes semanales', 'Armar guías de repaso'],
        stepsEn: ['Finish weekly lecture notes', 'Build review guides'],
        requires: ['n1'],
      },
      {
        key: 'n3',
        branch: 'br-practica',
        phase: 1,
        attr: 'discipline',
        title: 'Guías de Trabajos Prácticos',
        titleEn: 'Problem Sets & Labs',
        desc: 'Resolver ejercicios semanales antes de cada clase práctica.',
        descEn: 'Solve weekly exercises prior to each lab session.',
        steps: ['Resolver guía práctica base', 'Validar dudas en consulta'],
        stepsEn: ['Complete core problem set', 'Review questions in office hours'],
        requires: ['n1'],
      },
      {
        key: 'n4',
        branch: 'br-practica',
        phase: 2,
        attr: 'strategy',
        title: 'Ronda de Primeros Parciales',
        titleEn: 'First Midterm Round',
        desc: 'Simulacros cronometrados y aprobación del primer bloque.',
        descEn: 'Timed mock exams and passing the first exam block.',
        steps: ['Hacer 2 modelos de examen', 'Rendir parciales'],
        stepsEn: ['Take 2 practice exams', 'Sit midterms'],
        requires: ['n2', 'n3'],
      },
      {
        key: 'n5',
        branch: 'br-proyecto',
        phase: 2,
        attr: 'creativity',
        title: 'Prototipo / Entrega Parcial TP',
        titleEn: 'Prototype / Milestone Delivery',
        desc: 'Definir alcance, arquitectura y avance verificable del proyecto.',
        descEn: 'Define scope, architecture, and verifiable project progress.',
        steps: ['Definir entregables', 'Presentar avance al docente'],
        stepsEn: ['Define deliverables', 'Present milestone to instructor'],
        requires: ['n1'],
      },
      {
        key: 'n6',
        branch: 'br-proyecto',
        phase: 3,
        attr: 'strategy',
        title: 'Cierre y Aprobación de Cursada',
        titleEn: 'Course Completion & Final Pass',
        desc: 'Defensa final, coloquio y promoción o examen final.',
        descEn: 'Final defense, oral review, and final exam completion.',
        steps: ['Ensayar exposición', 'Cerrar nota final'],
        stepsEn: ['Rehearse presentation', 'Finalize final grade'],
        requires: ['n4', 'n5'],
      },
    ],
  },
  {
    id: 'savings-finance',
    title: 'Ahorro y Finanzas',
    titleEn: 'Savings & Finance',
    subtitle: 'Fondo de emergencia, control de presupuesto e inversión recurrente.',
    subtitleEn: 'Emergency fund, budget control, and recurring investing.',
    icon: 'bank',
    iconColor: '#34D399',
    phases: [
      'Fase I: Diagnóstico',
      'Fase II: Estabilidad',
      'Fase III: Reserva',
      'Fase IV: Inversión',
    ],
    phasesEn: [
      'Phase I: Diagnosis',
      'Phase II: Stability',
      'Phase III: Reserve',
      'Phase IV: Investing',
    ],
    branches: [
      { id: 'br-control', name: 'Control de Gastos', nameEn: 'Expense Control', color: '#38BDF8', icon: 'shield' },
      { id: 'br-fondo', name: 'Fondo de Emergencia', nameEn: 'Emergency Fund', color: '#34D399', icon: 'bank' },
      { id: 'br-inv', name: 'Inversión y Rendimiento', nameEn: 'Investing & Yield', color: '#FBBF24', icon: 'trending' },
    ],
    nodes: [
      {
        key: 'f1',
        branch: 'br-control',
        phase: 0,
        attr: 'discipline',
        title: 'Auditar gastos fijos y suscripciones',
        titleEn: 'Audit fixed costs & subscriptions',
        desc: 'Detectar fugas hormiga y definir topes mensuales claros.',
        descEn: 'Spot recurring leaks and set clear monthly caps.',
        steps: ['Listar gastos fijos', 'Definir tope en Presupuestos'],
        stepsEn: ['List fixed expenses', 'Set caps in Budgets'],
        requires: [],
      },
      {
        key: 'f2',
        branch: 'br-control',
        phase: 1,
        attr: 'finance',
        title: 'Cierre mensual sin saldo rojo',
        titleEn: 'Positive monthly close',
        desc: 'Completar un mes completo respetando los topes configurados.',
        descEn: 'Complete a full month staying within configured caps.',
        steps: ['Registrar movimientos semanales', 'Revisar balance mensual'],
        stepsEn: ['Log weekly transactions', 'Review monthly balance'],
        requires: ['f1'],
      },
      {
        key: 'f3',
        branch: 'br-fondo',
        phase: 1,
        attr: 'finance',
        title: 'Primer colchón líquido de reserva',
        titleEn: 'First liquid reserve buffer',
        desc: 'Separar reserva intocable en cuenta separada.',
        descEn: 'Set aside an untouched reserve in a dedicated account.',
        steps: ['Definir monto meta', 'Transferir aporte inicial'],
        stepsEn: ['Define target amount', 'Transfer initial deposit'],
        requires: ['f1'],
        auto_goal: { kind: 'treasury_balance', target: 5000000, label: 'Reserva inicial objetivo', labelEn: 'Initial reserve target' },
      },
      {
        key: 'f4',
        branch: 'br-fondo',
        phase: 2,
        attr: 'finance',
        title: 'Fondo de Emergencia 3 Meses',
        titleEn: '3-Month Emergency Fund',
        desc: 'Cubrir 3 meses de gastos fijos con liquidez inmediata.',
        descEn: 'Cover 3 months of fixed expenses with instant liquidity.',
        steps: ['Aportar excedente mensual', 'Mantener reserva separada'],
        stepsEn: ['Contribute monthly surplus', 'Keep reserve isolated'],
        requires: ['f2', 'f3'],
      },
      {
        key: 'f5',
        branch: 'br-inv',
        phase: 2,
        attr: 'strategy',
        title: 'Primer instrumento remunerado / Plazo Fijo',
        titleEn: 'First Yield Instrument / Term Deposit',
        desc: 'Poner a rendir excedentes en tasa anual o mensual.',
        descEn: 'Put surplus cash to work in yield-bearing instruments.',
        steps: ['Configurar instrumento en Automatización', 'Monitorear vencimiento'],
        stepsEn: ['Configure instrument in Automation', 'Track maturity'],
        requires: ['f3'],
      },
      {
        key: 'f6',
        branch: 'br-inv',
        phase: 3,
        attr: 'finance',
        title: 'Interés compuesto recurrente',
        titleEn: 'Recurring Compound Interest',
        desc: 'Reinvertir rendimientos y sostener aporte mensual automático.',
        descEn: 'Reinvest returns and maintain automated monthly contributions.',
        steps: ['Acreditar intereses ganados', 'Escalar aporte objetivo'],
        stepsEn: ['Credit earned interest', 'Scale target contribution'],
        requires: ['f4', 'f5'],
      },
    ],
  },
  {
    id: 'project-dev',
    title: 'Desarrollo de Proyecto',
    titleEn: 'Project Development',
    subtitle: 'Diseño técnico, implementación modular, pruebas y lanzamiento.',
    subtitleEn: 'Technical design, modular build, QA testing, and launch.',
    icon: 'compass',
    iconColor: '#A78BFA',
    phases: [
      'Fase I: Arquitectura',
      'Fase II: Core MVP',
      'Fase III: QA y Pulido',
      'Fase IV: Lanzamiento',
    ],
    phasesEn: [
      'Phase I: Architecture',
      'Phase II: Core MVP',
      'Phase III: QA & Polish',
      'Phase IV: Launch',
    ],
    branches: [
      { id: 'br-arch', name: 'Arquitectura y Diseño', nameEn: 'Architecture & Design', color: '#A78BFA', icon: 'compass' },
      { id: 'br-build', name: 'Implementación Core', nameEn: 'Core Implementation', color: '#38BDF8', icon: 'flask' },
      { id: 'br-ship', name: 'Pruebas y Lanzamiento', nameEn: 'QA & Launch', color: '#34D399', icon: 'award' },
    ],
    nodes: [
      {
        key: 'p1',
        branch: 'br-arch',
        phase: 0,
        attr: 'strategy',
        title: 'Definir alcance, stack y modelo de datos',
        titleEn: 'Define scope, stack & data model',
        desc: 'Acordar MVP sin funcionalidades infladas y validar dependencias.',
        descEn: 'Lock a lean MVP scope and validate core dependencies.',
        steps: ['Redactar especificación breve', 'Diseñar esquema principal'],
        stepsEn: ['Write concise spec', 'Design core schema'],
        requires: [],
      },
      {
        key: 'p2',
        branch: 'br-build',
        phase: 1,
        attr: 'intellect',
        title: 'Backend y lógica de negocio base',
        titleEn: 'Backend & core business logic',
        desc: 'Implementar persistencia, validaciones y casos principales.',
        descEn: 'Implement persistence, validation, and primary flows.',
        steps: ['Construir almacenamiento', 'Validar flujos críticos'],
        stepsEn: ['Build storage layer', 'Verify critical flows'],
        requires: ['p1'],
      },
      {
        key: 'p3',
        branch: 'br-build',
        phase: 1,
        attr: 'creativity',
        title: 'Interfaz funcional y navegación limpia',
        titleEn: 'Functional UI & clean navigation',
        desc: 'Maquetar vistas principales con retroalimentación inmediata.',
        descEn: 'Build primary views with responsive user feedback.',
        steps: ['Implementar vistas base', 'Pulir estados vacíos y errores'],
        stepsEn: ['Implement base views', 'Polish empty & error states'],
        requires: ['p1'],
      },
      {
        key: 'p4',
        branch: 'br-ship',
        phase: 2,
        attr: 'discipline',
        title: 'Batería de pruebas y corrección de fallos',
        titleEn: 'Test suite & bug fixes',
        desc: 'Verificar casos borde, rendimiento y experiencia real.',
        descEn: 'Verify edge cases, performance, and real UX.',
        steps: ['Escribir tests clave', 'Ejecutar prueba de humo completa'],
        stepsEn: ['Write key tests', 'Run full smoke pass'],
        requires: ['p2', 'p3'],
      },
      {
        key: 'p5',
        branch: 'br-ship',
        phase: 3,
        attr: 'strategy',
        title: 'Empaquetado, documentación y lanzamiento',
        titleEn: 'Packaging, docs & release',
        desc: 'Preparar entregable final y guía rápida de uso.',
        descEn: 'Prepare final build and quick-start documentation.',
        steps: ['Documentar instalación', 'Publicar versión v1.0'],
        stepsEn: ['Document setup', 'Ship v1.0 release'],
        requires: ['p4'],
      },
    ],
  },
];

const ATTR_ICON_MAP = {
  intellect: 'crest-academy',
  strategy: 'crest-valor',
  finance: 'crest-finance',
  discipline: 'crest-growth',
  creativity: 'crest-craft',
  vitality: 'crest-vital',
};

const MEDALLION_ICON_CHOICES = [
  'crest-valor',
  'crest-academy',
  'crest-craft',
  'crest-vital',
  'crest-growth',
  'crest-finance',
  'crest-wiki',
  'compass',
  'flask',
  'bank',
  'shield',
  'sparkle',
  'crown',
  'scroll',
  'book',
  'star',
  'target',
  'award',
  'gem',
  'flame',
  'zap',
  'activity',
];

const TREE_BG_STYLES = [
  { id: 'aurora', label: 'Aurora', labelEn: 'Aurora' },
  { id: 'topography', label: 'Topografía', labelEn: 'Topography' },
  { id: 'custom_image', label: 'Imagen propia', labelEn: 'Custom image' },
];

let _selectedPhaseIdx = -1;
let _treeSearchQuery = '';
let _searchRestoreCaret = null;

let _activeContainer = null;
let _activeParamsRef = null;
let _activeScrollCanvas = null;

let _openPopoverNodeId = null;
let _activePopoverEl = null;
let _cleanupPopoverListeners = null;
let _cleanupTreeListeners = null;

let _activeBgPopoverEl = null;
let _cleanupBgPopoverListeners = null;
let _reopenBgPopoverForCampId = null;
let _bgAnimRafId = null;
let _tierResizeObserver = null;

let _flashedNodeId = null;
let _flashClearTimer = null;
let _pendingFocusNodeId = null;
let _lastHandledParamNodeId = null;

const _scrollStateByCampaign = new Map();
const _zoomStateByCampaign = new Map();
const TREE_ZOOM_MIN = 0.6;
const TREE_ZOOM_MAX = 1.4;
const TREE_ZOOM_STEP = 0.1;
let _lastAnimatedTreeKey = '';
let _lastAnimatedStructuralKey = '';
let _skipTreeEntranceAnim = false;
let _mountedTree = null;
let _isReorderingTree = false;

function clampTreeZoom(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 1;
  return Math.max(TREE_ZOOM_MIN, Math.min(TREE_ZOOM_MAX, Math.round(n * 100) / 100));
}

function buildRoundedOrthogonalPath(waypoints, cornerRadius = 10) {
  if (!Array.isArray(waypoints) || waypoints.length < 2) return '';
  const cleaned = [];
  for (const pt of waypoints) {
    if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;
    const prev = cleaned[cleaned.length - 1];
    if (prev && Math.abs(prev.x - pt.x) < 0.4 && Math.abs(prev.y - pt.y) < 0.4) continue;
    cleaned.push({ x: pt.x, y: pt.y });
  }
  if (cleaned.length < 2) return '';

  // Colapsar puntos colineales intermedios
  const pts = [cleaned[0]];
  for (let i = 1; i < cleaned.length - 1; i += 1) {
    const a = pts[pts.length - 1];
    const b = cleaned[i];
    const c = cleaned[i + 1];
    const sameX = Math.abs(a.x - b.x) < 0.4 && Math.abs(b.x - c.x) < 0.4;
    const sameY = Math.abs(a.y - b.y) < 0.4 && Math.abs(b.y - c.y) < 0.4;
    if (!sameX && !sameY) {
      pts.push(b);
    }
  }
  pts.push(cleaned[cleaned.length - 1]);

  if (pts.length === 2) {
    return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)} L ${pts[1].x.toFixed(1)} ${pts[1].y.toFixed(1)}`;
  }

  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 1; i < pts.length - 1; i += 1) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const next = pts[i + 1];
    const d1 = Math.hypot(curr.x - prev.x, curr.y - prev.y);
    const d2 = Math.hypot(next.x - curr.x, next.y - curr.y);
    const r = Math.min(cornerRadius, d1 * 0.48, d2 * 0.48);
    if (!Number.isFinite(r) || r < 1.5) {
      d += ` L ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}`;
      continue;
    }
    const u1x = (prev.x - curr.x) / d1;
    const u1y = (prev.y - curr.y) / d1;
    const u2x = (next.x - curr.x) / d2;
    const u2y = (next.y - curr.y) / d2;
    const sx = curr.x + u1x * r;
    const sy = curr.y + u1y * r;
    const ex = curr.x + u2x * r;
    const ey = curr.y + u2y * r;
    d += ` L ${sx.toFixed(1)} ${sy.toFixed(1)} Q ${curr.x.toFixed(1)} ${curr.y.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`;
  }
  const last = pts[pts.length - 1];
  d += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;
  return d;
}

function safeNum(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function getValidAttribute(attr) {
  if (attr && Object.hasOwn(ATTRIBUTE_LABELS, attr)) return attr;
  return 'strategy';
}

function getCampaignPhases(camp) {
  if (camp && Array.isArray(camp.phases) && camp.phases.length > 0) {
    return camp.phases;
  }
  return getDefaultPhases();
}

function getCampaignBranches(camp) {
  const defaultKeys = Object.keys(BRANCH_THEMES);
  const defaultList = defaultKeys.map((k) => {
    const t = getBranchTheme(k);
    return {
      id: k,
      name: t.branchTitle,
      subtitle: t.subtitle,
      color: t.color,
      icon: ATTR_ICON_MAP[k] || t.icon,
      gradient: t.gradient,
      className: t.className,
      attribute: k,
    };
  });
  const customList = Array.isArray(camp?.branches) ? camp.branches : [];
  if (customList.length === 0) return defaultList;
  return customList.map((b) => {
    const themeFallback = getBranchTheme(b.id) || BRANCH_THEMES.strategy;
    const defaultIcon = ATTR_ICON_MAP[b.id] || themeFallback.icon || 'crest-valor';
    return {
      id: b.id,
      name: b.name || themeFallback.branchTitle,
      subtitle: b.subtitle || 'Rama personalizada',
      color: b.color || themeFallback.color,
      icon: b.icon && MEDALLION_ICON_CHOICES.includes(b.icon) ? b.icon : defaultIcon,
      gradient: `linear-gradient(135deg, ${b.color || '#38BDF8'}, rgba(18, 18, 22, 0.9))`,
      className: themeFallback.className || 'branch-strategy',
      attribute: Object.hasOwn(BRANCH_THEMES, b.id) ? b.id : 'strategy',
    };
  });
}

function getCampaignBgConfig(camp) {
  const rawStyle = camp?.bg_style;
  const bgStyle = rawStyle === 'topography' || rawStyle === 'custom_image' ? rawStyle : 'aurora';
  const bgImagePath = typeof camp?.bg_image_path === 'string' ? camp.bg_image_path.trim() : '';
  const rawOp = Number(camp?.bg_opacity);
  const bgOpacity = Number.isFinite(rawOp) ? Math.max(0.05, Math.min(0.5, rawOp)) : 0.22;
  return { bgStyle, bgImagePath, bgOpacity };
}

function parseCssColorToRgb(raw, fallback = [56, 189, 248]) {
  const s = String(raw || '').trim();
  if (s.startsWith('#')) {
    const hex = s.slice(1);
    if (hex.length === 3) {
      const r = Number.parseInt(hex[0] + hex[0], 16);
      const g = Number.parseInt(hex[1] + hex[1], 16);
      const b = Number.parseInt(hex[2] + hex[2], 16);
      if ([r, g, b].every(Number.isFinite)) return [r, g, b];
    } else if (hex.length >= 6) {
      const r = Number.parseInt(hex.slice(0, 2), 16);
      const g = Number.parseInt(hex.slice(2, 4), 16);
      const b = Number.parseInt(hex.slice(4, 6), 16);
      if ([r, g, b].every(Number.isFinite)) return [r, g, b];
    }
  }
  const m = /^rgba?\(\s*([0-9.]+)\s*[,\s]\s*([0-9.]+)\s*[,\s]\s*([0-9.]+)/i.exec(s);
  if (m) {
    const r = Math.round(Number(m[1]));
    const g = Math.round(Number(m[2]));
    const b = Math.round(Number(m[3]));
    if ([r, g, b].every(Number.isFinite)) return [r, g, b];
  }
  return fallback;
}

function stopTreeBgAnimation() {
  if (_bgAnimRafId !== null) {
    window.cancelAnimationFrame(_bgAnimRafId);
    _bgAnimRafId = null;
  }
}

function closeActiveBgPopover() {
  if (typeof _cleanupBgPopoverListeners === 'function') {
    _cleanupBgPopoverListeners();
    _cleanupBgPopoverListeners = null;
  }
  if (_activeBgPopoverEl && _activeBgPopoverEl.parentNode) {
    _activeBgPopoverEl.remove();
  }
  _activeBgPopoverEl = null;
}

function createTreeBackgroundController(bgLayer, initialCamp) {
  let cfg = getCampaignBgConfig(initialCamp);
  let activeCanvas = null;
  let activeImg = null;
  let layerObserver = null;
  let phase = 0;
  let lastTick = 0;
  let cachedSize = { w: 0, h: 0, dpr: 1 };
  let blobSprites = null;
  let blobSpriteKey = '';

  const readPalette = () => {
    const cs = window.getComputedStyle(document.body || document.documentElement);
    return {
      cyan: parseCssColorToRgb(cs.getPropertyValue('--accent-cyan'), [56, 189, 248]),
      emerald: parseCssColorToRgb(cs.getPropertyValue('--accent-emerald'), [52, 211, 153]),
      amber: parseCssColorToRgb(cs.getPropertyValue('--accent-amber'), [251, 191, 36]),
      muted: parseCssColorToRgb(cs.getPropertyValue('--text-muted'), [143, 163, 190]),
    };
  };

  let palette = readPalette();
  const particles = Array.from({ length: 16 }, (_, idx) => ({
    x: ((idx * 37) % 100) / 100,
    y: ((idx * 53 + 17) % 100) / 100,
    r: 0.9 + (idx % 3) * 0.45,
    vx: (((idx % 5) - 2) * 0.00024) || 0.00018,
    vy: -0.00016 - (idx % 4) * 0.00006,
    alpha: 0.14 + (idx % 4) * 0.05,
  }));

  const isBgEffectsDisabled = () =>
    document.body?.dataset?.bgFx === 'false' || document.documentElement?.dataset?.bgFx === 'false';
  const isStaticBgMode = () =>
    document.body?.classList?.contains('anim-reduced') ||
    document.body?.classList?.contains('anim-subtle') ||
    (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  const ensureBlobSprites = (intensity, pro) => {
    const key = `${palette.cyan.join(',')}|${palette.emerald.join(',')}|${palette.amber.join(',')}|${intensity.toFixed(2)}|${pro ? 1 : 0}`;
    if (blobSprites && blobSpriteKey === key) return blobSprites;
    blobSpriteKey = key;
    const specs = [
      { rgb: palette.cyan, alpha: 0.15 * intensity },
      { rgb: palette.emerald, alpha: 0.12 * intensity },
      { rgb: pro ? palette.cyan : palette.amber, alpha: (pro ? 0.09 : 0.11) * intensity },
    ];
    blobSprites = specs.map((spec) => {
      const off = document.createElement('canvas');
      off.width = 192;
      off.height = 192;
      const octx = off.getContext('2d');
      if (octx) {
        const grad = octx.createRadialGradient(96, 96, 0, 96, 96, 96);
        grad.addColorStop(0, `rgba(${spec.rgb[0]}, ${spec.rgb[1]}, ${spec.rgb[2]}, ${spec.alpha.toFixed(3)})`);
        grad.addColorStop(0.55, `rgba(${spec.rgb[0]}, ${spec.rgb[1]}, ${spec.rgb[2]}, ${(spec.alpha * 0.32).toFixed(3)})`);
        grad.addColorStop(1, `rgba(${spec.rgb[0]}, ${spec.rgb[1]}, ${spec.rgb[2]}, 0)`);
        octx.fillStyle = grad;
        octx.fillRect(0, 0, 192, 192);
      }
      return off;
    });
    return blobSprites;
  };

  const syncCanvasSize = () => {
    if (!activeCanvas || !bgLayer.isConnected) return cachedSize;
    const w = Math.max(1, bgLayer.clientWidth || 800);
    const hPx = Math.max(1, bgLayer.clientHeight || 500);
    const dpr = Math.min(1.5, window.devicePixelRatio || 1);
    const targetW = Math.round(w * dpr);
    const targetH = Math.round(hPx * dpr);
    if (activeCanvas.width !== targetW || activeCanvas.height !== targetH) {
      activeCanvas.width = targetW;
      activeCanvas.height = targetH;
    }
    cachedSize = { w, h: hPx, dpr };
    return cachedSize;
  };

  const renderCanvasContent = (advancePhase = true) => {
    if (!activeCanvas || !activeCanvas.isConnected || !bgLayer.isConnected) return;
    const ctx = activeCanvas.getContext('2d');
    const { w, h: hPx, dpr } = cachedSize.w > 0 ? cachedSize : syncCanvasSize();
    if (!ctx || w <= 0 || hPx <= 0) return;

    if (isBgEffectsDisabled()) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, activeCanvas.width, activeCanvas.height);
      return;
    }

    if (advancePhase) {
      phase += 0.012;
    }

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, hPx);

    const intensity = Math.max(0.18, Math.min(1.0, cfg.bgOpacity * 2.1));
    const pro = isProMode();

    if (cfg.bgStyle === 'topography') {
      const [cr, cg, cb] = palette.cyan;
      const [mr, mg, mb] = palette.muted;
      const [ar, ag, ab] = pro ? palette.emerald : palette.amber;
      const lineCount = 12;
      ctx.lineWidth = 1;
      for (let i = 0; i < lineCount; i += 1) {
        const norm = i / Math.max(1, lineCount - 1);
        const baseY = hPx * (0.08 + norm * 0.84);
        const amp = 14 + (i % 4) * 7;
        const freq = 0.0032 + (i % 3) * 0.0009;
        const drift = phase * (0.65 + (i % 3) * 0.18) + i * 0.72;
        const isAccent = i % 4 === 1;
        const col = isAccent ? [cr, cg, cb] : i % 5 === 3 ? [ar, ag, ab] : [mr, mg, mb];
        const alpha = (isAccent ? 0.18 : 0.11) * intensity;
        ctx.strokeStyle = `rgba(${col[0]}, ${col[1]}, ${col[2]}, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        const step = Math.max(28, Math.round(w / 28));
        for (let x = 0; x <= w + step; x += step) {
          const wave =
            Math.sin(x * freq + drift) * amp +
            Math.cos(x * freq * 0.52 - drift * 0.6) * (amp * 0.45);
          const y = baseY + wave;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    } else {
      const sprites = ensureBlobSprites(intensity, pro);
      const baseR = Math.max(w, hPx) * 0.44;
      const positions = [
        { x: w * (0.24 + Math.sin(phase * 0.55) * 0.09), y: hPx * (0.28 + Math.cos(phase * 0.42) * 0.08), r: baseR },
        { x: w * (0.74 + Math.cos(phase * 0.48) * 0.09), y: hPx * (0.36 + Math.sin(phase * 0.36) * 0.08), r: baseR * 0.91 },
        { x: w * (0.50 + Math.sin(phase * 0.32 + 1.4) * 0.11), y: hPx * (0.76 + Math.cos(phase * 0.40) * 0.07), r: baseR * 0.86 },
      ];
      positions.forEach((pos, idx) => {
        const sp = sprites[idx];
        if (sp) {
          ctx.drawImage(sp, pos.x - pos.r, pos.y - pos.r, pos.r * 2, pos.r * 2);
        }
      });
      const [mr, mg, mb] = palette.muted;
      for (const p of particles) {
        if (advancePhase) {
          p.x = (p.x + p.vx + 1) % 1;
          p.y = (p.y + p.vy + 1) % 1;
        }
        const px = p.x * w;
        const py = p.y * hPx;
        const pa = p.alpha * intensity;
        ctx.fillStyle = `rgba(${mr}, ${mg}, ${mb}, ${pa.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(px, py, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  };

  const canAnimateTreeBg = () => {
    if (!activeCanvas || !activeCanvas.isConnected || !bgLayer.isConnected || document.hidden) return false;
    if (document.body?.classList?.contains('anim-reduced')) return false;
    const gpuMode = String(store?.displayPrefs?.gpu_mode || 'standard_stable').toLowerCase();
    return gpuMode !== 'software_safe';
  };

  const drawFrame = (ts = performance.now()) => {
    if (!canAnimateTreeBg()) {
      stopTreeBgAnimation();
      return;
    }
    if (ts - lastTick >= 42) {
      lastTick = ts;
      renderCanvasContent(true);
    }
    rafId = window.requestAnimationFrame(drawFrame);
  };

  const rebuildLayer = () => {
    stopTreeBgAnimation();
    clear(bgLayer);
    activeCanvas = null;
    activeImg = null;
    palette = readPalette();
    blobSprites = null;

    const resolvedImg =
      cfg.bgStyle === 'custom_image' && cfg.bgImagePath
        ? sanitizeUrl(resolveMediaSrc(cfg.bgImagePath))
        : '';

    if (cfg.bgStyle === 'custom_image' && resolvedImg) {
      activeImg = h('img', {
        class: 'tree-bg-image',
        src: resolvedImg,
        alt: '',
        draggable: 'false',
        style: { opacity: String(cfg.bgOpacity) },
      });
      activeImg.addEventListener('error', () => {
        if (activeImg && activeImg.isConnected) {
          cfg = { ...cfg, bgStyle: 'aurora', bgImagePath: '' };
          rebuildLayer();
        }
      });
      bgLayer.appendChild(activeImg);
      return;
    }

    activeCanvas = h('canvas', { class: 'tree-bg-canvas', 'aria-hidden': 'true' });
    bgLayer.appendChild(activeCanvas);
    syncCanvasSize();
    renderCanvasContent(false);
    lastTick = performance.now();
    if (canAnimateTreeBg()) {
      rafId = window.requestAnimationFrame(drawFrame);
    }
  };

  if (typeof window.ResizeObserver === 'function') {
    layerObserver = new window.ResizeObserver(() => {
      syncCanvasSize();
      renderCanvasContent(false);
    });
    layerObserver.observe(bgLayer);
  }

  rebuildLayer();

  return {
    getConfig: () => ({ ...cfg }),
    updateVisual: (nextStyle, nextImagePath, nextOpacity) => {
      const styleChanged = nextStyle !== cfg.bgStyle || nextImagePath !== cfg.bgImagePath;
      cfg = {
        bgStyle: nextStyle === 'topography' || nextStyle === 'custom_image' ? nextStyle : 'aurora',
        bgImagePath: typeof nextImagePath === 'string' ? nextImagePath.trim() : '',
        bgOpacity: Number.isFinite(Number(nextOpacity))
          ? Math.max(0.05, Math.min(0.5, Number(nextOpacity)))
          : cfg.bgOpacity,
      };
      if (styleChanged) {
        rebuildLayer();
      } else if (activeImg) {
        activeImg.style.opacity = String(cfg.bgOpacity);
      } else if (activeCanvas) {
        blobSprites = null;
        renderCanvasContent(false);
      }
    },
    destroy: () => {
      stopTreeBgAnimation();
      blobSprites = null;
      if (layerObserver) {
        layerObserver.disconnect();
        layerObserver = null;
      }
    },
  };
}

function loadNodeIconMap() {
  try {
    const raw = window.localStorage.getItem(ICON_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function getNodeIconName(node) {
  const custom = loadNodeIconMap()[node.id];
  if (custom && MEDALLION_ICON_CHOICES.includes(custom)) {
    return custom;
  }
  return ATTR_ICON_MAP[node.attribute] || 'compass';
}

function setNodeIconName(nodeId, iconName) {
  try {
    const current = loadNodeIconMap();
    current[nodeId] = iconName;
    window.localStorage.setItem(ICON_STORAGE_KEY, JSON.stringify(current));
  } catch {
    // Fallback silencioso si localStorage no está disponible
  }
}

export function getActiveCampaign(campaignIdOverride = null) {
  const camps = store.commandState?.campaigns;
  if (!camps || !Array.isArray(camps.items)) return null;
  const items = camps.items.filter((c) => !c.deleted_at);
  if (campaignIdOverride) {
    const found = items.find((c) => c.id === campaignIdOverride);
    if (found) return found;
  }
  return items.find((c) => c.id === camps.active_campaign_id) || items[0] || null;
}

export function computeNodeState(node, byIdMap) {
  if (node.completed || node.status === 'completed') return 'COMPLETED';
  for (const reqId of node.requires || []) {
    const reqNode = byIdMap.get(reqId);
    if (!reqNode || !reqNode.completed) {
      return 'LOCKED';
    }
  }
  if (node.status === 'investigating') return 'INVESTIGATING';
  return 'ACTIVE';
}

export function computeNodeDepths(nodes) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const memo = new Map();
  const visiting = new Set();

  function depthOf(id) {
    if (memo.has(id)) return memo.get(id);
    if (visiting.has(id)) return 0;
    const node = byId.get(id);
    if (!node || !Array.isArray(node.requires) || node.requires.length === 0) {
      memo.set(id, 0);
      return 0;
    }
    visiting.add(id);
    let maxParent = 0;
    for (const reqId of node.requires) {
      if (byId.has(reqId)) {
        maxParent = Math.max(maxParent, depthOf(reqId) + 1);
      }
    }
    visiting.delete(id);
    memo.set(id, maxParent);
    return maxParent;
  }

  for (const n of nodes) {
    depthOf(n.id);
  }
  return memo;
}

export function wouldCreateCycleUI(nodes, targetNodeId, candidateRequires) {
  const adj = new Map();
  for (const n of nodes) {
    if (n.deleted_at) continue;
    const reqs = n.id === targetNodeId ? candidateRequires : n.requires || [];
    if (reqs.includes(n.id)) return true;
    adj.set(n.id, [...reqs]);
  }

  const state = new Map();
  for (const id of adj.keys()) state.set(id, 0);

  function dfs(u) {
    state.set(u, 1);
    for (const v of adj.get(u) || []) {
      if (!adj.has(v)) continue;
      const st = state.get(v) || 0;
      if (st === 1) return true;
      if (st === 0 && dfs(v)) return true;
    }
    state.set(u, 2);
    return false;
  }

  for (const id of adj.keys()) {
    if (state.get(id) === 0 && dfs(id)) return true;
  }
  return false;
}

/**
 * Calcula un plan de reordenamiento topológico + coherencia por rama + barycenter
 * para eliminar flechas hacia atrás/laterales y cruces innecesarios de conectores.
 */
export function computeSmartTreeReorderPlan(camp) {
  const activeNodes = (camp?.nodes || []).filter((n) => !n.deleted_at);
  const currentPhases = getCampaignPhases(camp);
  if (activeNodes.length === 0) {
    return { updates: [], nextPhases: currentPhases, phasesChanged: false };
  }

  const byId = new Map(activeNodes.map((n) => [n.id, n]));
  const branches = getCampaignBranches(camp);
  const branchIdSet = new Set(branches.map((b) => b.id));
  const branchIdxMap = new Map(branches.map((b, idx) => [b.id, idx]));
  const fallbackBranchId = branches[0]?.id || 'strategy';

  // 1. Grafo de dependencias activas (sin auto-ciclos ni IDs inexistentes)
  const parentsOf = new Map();
  const childrenOf = new Map();
  for (const n of activeNodes) {
    parentsOf.set(n.id, []);
    childrenOf.set(n.id, []);
  }
  for (const n of activeNodes) {
    const seen = new Set();
    for (const reqId of Array.isArray(n.requires) ? n.requires : []) {
      if (!reqId || reqId === n.id || seen.has(reqId) || !byId.has(reqId)) continue;
      seen.add(reqId);
      parentsOf.get(n.id).push(reqId);
      childrenOf.get(reqId).push(n.id);
    }
  }

  // 2. Profundidad topológica real (Kahn): raíces en Tier 0, hijos en max(tier_padre) + 1
  const indegree = new Map();
  const tierOf = new Map();
  const topoOrder = [];
  const queue = [];

  for (const n of activeNodes) {
    const deg = parentsOf.get(n.id).length;
    indegree.set(n.id, deg);
    tierOf.set(n.id, 0);
    if (deg === 0) queue.push(n.id);
  }
  queue.sort((a, b) => {
    const na = byId.get(a);
    const nb = byId.get(b);
    return safeNum(na?.x, 0) - safeNum(nb?.x, 0) || String(a).localeCompare(String(b));
  });

  while (queue.length > 0) {
    const u = queue.shift();
    topoOrder.push(u);
    const uTier = tierOf.get(u) || 0;
    for (const v of childrenOf.get(u)) {
      tierOf.set(v, Math.max(tierOf.get(v) || 0, uTier + 1));
      const nextDeg = (indegree.get(v) || 0) - 1;
      indegree.set(v, nextDeg);
      if (nextDeg === 0) {
        queue.push(v);
      }
    }
  }

  if (topoOrder.length < activeNodes.length) {
    const placed = new Set(topoOrder);
    for (const n of activeNodes) {
      if (placed.has(n.id)) continue;
      let t = 0;
      for (const pid of parentsOf.get(n.id)) {
        if (placed.has(pid)) {
          t = Math.max(t, (tierOf.get(pid) || 0) + 1);
        }
      }
      tierOf.set(n.id, t);
      topoOrder.push(n.id);
      placed.add(n.id);
    }
  }

  let maxTier = 0;
  for (const id of topoOrder) {
    const clamped = Math.max(0, Math.min(7, tierOf.get(id) || 0));
    tierOf.set(id, clamped);
    if (clamped > maxTier) maxTier = clamped;
  }

  const nextPhases = [...currentPhases];
  let phasesChanged = false;
  while (nextPhases.length <= maxTier && nextPhases.length < 8) {
    const idx = nextPhases.length;
    nextPhases.push(`Fase ${ROMAN_NUMERALS[idx] || idx + 1}: Etapa ${idx + 1}`);
    phasesChanged = true;
  }

  // 3. Coherencia por rama en orden topológico (validar branch_id o heredar del padre / primera rama válida)
  const resolvedBranch = new Map();
  for (const id of topoOrder) {
    const node = byId.get(id);
    const rawBranch = typeof node.branch_id === 'string' ? node.branch_id.trim() : '';
    if (rawBranch && branchIdSet.has(rawBranch)) {
      resolvedBranch.set(id, rawBranch);
      continue;
    }
    const pIds = parentsOf.get(id);
    if (pIds.length > 0) {
      const counts = new Map();
      for (const pid of pIds) {
        const pb = resolvedBranch.get(pid);
        if (!pb) continue;
        counts.set(pb, (counts.get(pb) || 0) + 1);
      }
      if (counts.size > 0) {
        const bestParentBranch = [...counts.entries()].sort(
          (a, b) =>
            b[1] - a[1] ||
            (branchIdxMap.get(a[0]) ?? 999) - (branchIdxMap.get(b[0]) ?? 999)
        )[0][0];
        resolvedBranch.set(id, bestParentBranch);
        continue;
      }
    }
    if (node.attribute && branchIdSet.has(node.attribute)) {
      resolvedBranch.set(id, node.attribute);
    } else {
      resolvedBranch.set(id, fallbackBranchId);
    }
  }

  // 4. Agrupar por (branch_id, tier) y ordenar por baricentro bidireccional iterativo + desempate padre-hijo
  const cellMap = new Map();
  const getCellKey = (bId, t) => `${bId}::${t}`;
  for (const id of topoOrder) {
    const key = getCellKey(resolvedBranch.get(id), tierOf.get(id));
    if (!cellMap.has(key)) cellMap.set(key, []);
    cellMap.get(key).push(byId.get(id));
  }

  const baseIdxMap = new Map();
  for (const [, arr] of cellMap.entries()) {
    arr.sort((a, b2) => {
      const ordA = Number.isInteger(a.order) ? a.order : Number.isFinite(Number(a.order)) ? Number(a.order) : Number.MAX_SAFE_INTEGER;
      const ordB = Number.isInteger(b2.order) ? b2.order : Number.isFinite(Number(b2.order)) ? Number(b2.order) : Number.MAX_SAFE_INTEGER;
      return (
        ordA - ordB ||
        safeNum(a.x, 0) - safeNum(b2.x, 0) ||
        String(a.created_at || '').localeCompare(String(b2.created_at || '')) ||
        String(a.id).localeCompare(String(b2.id))
      );
    });
    arr.forEach((n, idx) => baseIdxMap.set(n.id, idx));
  }

  const posMap = new Map();
  const refreshTierPositions = (t) => {
    for (let bIdx = 0; bIdx < branches.length; bIdx += 1) {
      const arr = cellMap.get(getCellKey(branches[bIdx].id, t));
      if (!arr || arr.length === 0) continue;
      const k = arr.length;
      for (let i = 0; i < k; i += 1) {
        posMap.set(arr[i].id, bIdx + (i + 1) / (k + 1));
      }
    }
  };
  for (let t = 0; t <= maxTier; t += 1) {
    refreshTierPositions(t);
  }

  const avgNeighborPos = (ids, nodeBranch) => {
    if (!ids || ids.length === 0) return null;
    let sum = 0;
    let totalWeight = 0;
    for (const nid of ids) {
      const weight = nodeBranch && resolvedBranch.get(nid) !== nodeBranch ? 1.75 : 1;
      sum += (posMap.get(nid) ?? 0) * weight;
      totalWeight += weight;
    }
    return totalWeight > 0 ? sum / totalWeight : null;
  };

  const minNeighborPos = (ids) => {
    if (!ids || ids.length === 0) return null;
    let best = Infinity;
    for (const nid of ids) {
      const p = posMap.get(nid) ?? 0;
      if (p < best) best = p;
    }
    return Number.isFinite(best) ? best : null;
  };

  const sortCellByBarycenter = (arr, t, mode) => {
    if (!arr || arr.length <= 1) return false;
    const prevOrder = arr.map((n) => n.id);
    const primaryScores = new Map();
    const secondaryScores = new Map();
    const minPrimaryMap = new Map();
    const minSecondaryMap = new Map();

    for (const node of arr) {
      const nodeBranch = resolvedBranch.get(node.id);
      const parentNeighbors = parentsOf.get(node.id).filter((pid) => (tierOf.get(pid) ?? 0) < t);
      const childNeighbors = childrenOf.get(node.id).filter((cid) => (tierOf.get(cid) ?? 0) > t);
      const primaryIds = mode === 'up' ? childNeighbors : parentNeighbors;
      const secondaryIds = mode === 'up' ? parentNeighbors : childNeighbors;

      const ownPos = posMap.get(node.id) ?? 0;
      const pAvg = avgNeighborPos(primaryIds, nodeBranch);
      const sAvg = avgNeighborPos(secondaryIds, nodeBranch);

      primaryScores.set(node.id, pAvg !== null ? pAvg : sAvg !== null ? sAvg : ownPos);
      secondaryScores.set(node.id, sAvg !== null ? sAvg : pAvg !== null ? pAvg : ownPos);
      minPrimaryMap.set(node.id, minNeighborPos(primaryIds) ?? minNeighborPos(secondaryIds) ?? ownPos);
      minSecondaryMap.set(node.id, minNeighborPos(secondaryIds) ?? minNeighborPos(primaryIds) ?? ownPos);
    }

    arr.sort((a, b2) => {
      const diff = (primaryScores.get(a.id) ?? 0) - (primaryScores.get(b2.id) ?? 0);
      if (Math.abs(diff) > 1e-6) return diff;
      // Desempate respetando la dirección opuesta (hijos/padres) y orden horizontal padre-hijo
      const secDiff = (secondaryScores.get(a.id) ?? 0) - (secondaryScores.get(b2.id) ?? 0);
      if (Math.abs(secDiff) > 1e-6) return secDiff;
      const minPDiff = (minPrimaryMap.get(a.id) ?? 0) - (minPrimaryMap.get(b2.id) ?? 0);
      if (Math.abs(minPDiff) > 1e-6) return minPDiff;
      const minSDiff = (minSecondaryMap.get(a.id) ?? 0) - (minSecondaryMap.get(b2.id) ?? 0);
      if (Math.abs(minSDiff) > 1e-6) return minSDiff;
      const posDiff = (posMap.get(a.id) ?? 0) - (posMap.get(b2.id) ?? 0);
      if (Math.abs(posDiff) > 1e-6) return posDiff;
      return (baseIdxMap.get(a.id) ?? 0) - (baseIdxMap.get(b2.id) ?? 0);
    });

    for (let i = 0; i < arr.length; i += 1) {
      if (arr[i].id !== prevOrder[i]) return true;
    }
    return false;
  };

  // Minimización local por transposición adyacente (elimina cruces remanentes entre hermanos/ramas)
  const minimizeCellCrossings = (arr, t) => {
    if (!arr || arr.length <= 1) return false;
    let changedAny = false;
    const countPairCrossings = (leftNode, rightNode) => {
      let crossings = 0;
      const lParents = parentsOf.get(leftNode.id).filter((pid) => (tierOf.get(pid) ?? 0) < t);
      const rParents = parentsOf.get(rightNode.id).filter((pid) => (tierOf.get(pid) ?? 0) < t);
      for (const lp of lParents) {
        const lpPos = posMap.get(lp) ?? 0;
        const lpBranch = resolvedBranch.get(lp);
        for (const rp of rParents) {
          if (lp === rp) continue;
          const rpPos = posMap.get(rp) ?? 0;
          if (lpPos > rpPos + 1e-6) {
            crossings += lpBranch !== resolvedBranch.get(rp) ? 10 : 1;
          }
        }
      }
      const lChildren = childrenOf.get(leftNode.id).filter((cid) => (tierOf.get(cid) ?? 0) > t);
      const rChildren = childrenOf.get(rightNode.id).filter((cid) => (tierOf.get(cid) ?? 0) > t);
      for (const lc of lChildren) {
        const lcPos = posMap.get(lc) ?? 0;
        const lcBranch = resolvedBranch.get(lc);
        for (const rc of rChildren) {
          if (lc === rc) continue;
          const rcPos = posMap.get(rc) ?? 0;
          if (lcPos > rcPos + 1e-6) {
            crossings += lcBranch !== resolvedBranch.get(rc) ? 10 : 1;
          }
        }
      }
      return crossings;
    };

    for (let pass = 0; pass < arr.length; pass += 1) {
      let swapped = false;
      for (let i = 0; i < arr.length - 1; i += 1) {
        const u = arr[i];
        const v = arr[i + 1];
        const currCross = countPairCrossings(u, v);
        const swapCross = countPairCrossings(v, u);
        if (swapCross < currCross) {
          arr[i] = v;
          arr[i + 1] = u;
          swapped = true;
          changedAny = true;
        }
      }
      if (!swapped) break;
    }
    return changedAny;
  };

  const allEdges = [];
  for (const node of activeNodes) {
    const tChild = tierOf.get(node.id) ?? 0;
    const pIds = parentsOf.get(node.id) || [];
    for (const pid of pIds) {
      const tParent = tierOf.get(pid) ?? 0;
      if (tParent < tChild) {
        allEdges.push({
          pid,
          cid: node.id,
          tParent,
          tChild,
          pBranch: resolvedBranch.get(pid),
          cBranch: resolvedBranch.get(node.id)
        });
      }
    }
  }

  const evaluateTotalCrossings = () => {
    let total = 0;
    for (let i = 0; i < allEdges.length; i += 1) {
      const e1 = allEdges[i];
      const p1 = posMap.get(e1.pid) ?? 0;
      const c1 = posMap.get(e1.cid) ?? 0;
      for (let j = i + 1; j < allEdges.length; j += 1) {
        const e2 = allEdges[j];
        if (e1.tChild <= e2.tParent || e2.tChild <= e1.tParent) continue;
        if (e1.pid === e2.pid || e1.cid === e2.cid) continue;
        const p2 = posMap.get(e2.pid) ?? 0;
        const c2 = posMap.get(e2.cid) ?? 0;
        if ((p1 - p2) * (c1 - c2) < -1e-6) {
          const isImmutableBranchPair = e1.pBranch !== e2.pBranch && e1.cBranch !== e2.cBranch;
          total += isImmutableBranchPair ? 10 : 1;
        }
      }
    }
    return total;
  };

  const snapshotLayout = () => {
    const cells = new Map();
    for (const [key, arr] of cellMap.entries()) {
      cells.set(key, arr.slice());
    }
    return { cells, pos: new Map(posMap) };
  };

  const restoreLayout = (snap) => {
    for (const [key, arr] of snap.cells.entries()) {
      const target = cellMap.get(key);
      if (target) {
        target.length = 0;
        target.push(...arr);
      }
    }
    posMap.clear();
    for (const [id, p] of snap.pos.entries()) {
      posMap.set(id, p);
    }
  };

  for (let sweep = 0; sweep < 8; sweep += 1) {
    let changedInSweep = false;
    // Pasada descendente por padres (Tier 1 -> maxTier)
    for (let t = 1; t <= maxTier; t += 1) {
      for (const b of branches) {
        const cell = cellMap.get(getCellKey(b.id, t));
        if (sortCellByBarycenter(cell, t, 'down')) changedInSweep = true;
        if (minimizeCellCrossings(cell, t)) changedInSweep = true;
      }
      refreshTierPositions(t);
    }
    // Pasada ascendente por hijos (maxTier - 1 -> Tier 0)
    for (let t = maxTier - 1; t >= 0; t -= 1) {
      for (const b of branches) {
        const cell = cellMap.get(getCellKey(b.id, t));
        if (sortCellByBarycenter(cell, t, 'up')) changedInSweep = true;
        if (minimizeCellCrossings(cell, t)) changedInSweep = true;
      }
      refreshTierPositions(t);
    }
    if (!changedInSweep && sweep >= 1) break;
  }

  // Refinamiento acoplado multi-tier: prueba intercambios adyacentes + propagación descendente/ascendente
  let bestTotalCross = evaluateTotalCrossings();
  if (bestTotalCross > 0) {
    for (let round = 0; round < 3 && bestTotalCross > 0; round += 1) {
      let improved = false;
      for (let t = 0; t <= maxTier && bestTotalCross > 0; t += 1) {
        for (const b of branches) {
          const cell = cellMap.get(getCellKey(b.id, t));
          if (!cell || cell.length <= 1) continue;
          for (let i = 0; i < cell.length - 1; i += 1) {
            const snap = snapshotLayout();
            const tmp = cell[i];
            cell[i] = cell[i + 1];
            cell[i + 1] = tmp;
            refreshTierPositions(t);
            for (let dt = t + 1; dt <= maxTier; dt += 1) {
              for (const b2 of branches) {
                const dc = cellMap.get(getCellKey(b2.id, dt));
                sortCellByBarycenter(dc, dt, 'down');
                minimizeCellCrossings(dc, dt);
              }
              refreshTierPositions(dt);
            }
            for (let ut = t - 1; ut >= 0; ut -= 1) {
              for (const b2 of branches) {
                const uc = cellMap.get(getCellKey(b2.id, ut));
                sortCellByBarycenter(uc, ut, 'up');
                minimizeCellCrossings(uc, ut);
              }
              refreshTierPositions(ut);
            }
            const nextCross = evaluateTotalCrossings();
            if (nextCross < bestTotalCross) {
              bestTotalCross = nextCross;
              improved = true;
            } else {
              restoreLayout(snap);
            }
          }
        }
      }
      if (!improved) break;
    }
  }

  // Pasada final descendente solo si mantiene o mejora el conteo global de cruces
  const preFinalSnap = snapshotLayout();
  const preFinalCross = evaluateTotalCrossings();
  for (let t = 1; t <= maxTier; t += 1) {
    for (const b of branches) {
      const cell = cellMap.get(getCellKey(b.id, t));
      sortCellByBarycenter(cell, t, 'down');
      minimizeCellCrossings(cell, t);
    }
    refreshTierPositions(t);
  }
  if (evaluateTotalCrossings() > preFinalCross) {
    restoreLayout(preFinalSnap);
  }

  // 5. Construir lista atómica de updates con orden consistente
  const updates = [];
  let globalOrder = 0;
  for (let t = 0; t <= maxTier; t += 1) {
    for (let bIdx = 0; bIdx < branches.length; bIdx += 1) {
      const b = branches[bIdx];
      const arr = cellMap.get(getCellKey(b.id, t)) || [];
      arr.forEach((node, idxInCell) => {
        updates.push({
          id: node.id,
          phase_index: t,
          branch_id: b.id,
          order: globalOrder,
          x: Math.round(80 + bIdx * 280 + idxInCell * 228),
          y: Math.round(60 + t * 180),
        });
        globalOrder += 1;
      });
    }
  }

  return { updates, nextPhases, phasesChanged };
}

function computeAutoGoalProgress(node) {
  const ag = node?.auto_goal;
  if (!ag || !ag.kind) return null;

  if (ag.kind === 'savings_goal' && ag.ref_id) {
    const goals = store.commandState?.treasury?.savings_goals || [];
    const goal = goals.find((g) => g.id === ag.ref_id);
    if (goal) {
      const target = Math.max(1, safeNum(goal.target_cents, safeNum(ag.target, 1)));
      const saved = Math.max(0, safeNum(goal.saved_cents, 0));
      const pct = Math.min(100, Math.round((saved / target) * 100));
      return {
        pct,
        label: ag.label || goal.title || 'Meta de ahorro',
        text: `${formatCents(saved)} / ${formatCents(target)} (${pct}%)`,
      };
    }
  }

  if (ag.kind === 'codex_count') {
    const target = Math.max(1, safeNum(ag.target, 1));
    const ents = (store.activeCodex?.entities || store.commandState?.codex?.entities || []).filter((e) => !e.deleted_at);
    const current = ents.length;
    const pct = Math.min(100, Math.round((current / target) * 100));
    return {
      pct,
      label: ag.label || 'Fichas registradas en Wiki',
      text: `${current} / ${target} fichas (${pct}%)`,
    };
  }

  if (ag.kind === 'codex_entity' && ag.ref_id) {
    const ents = (store.activeCodex?.entities || []).filter((e) => !e.deleted_at);
    const ent = ents.find((e) => e.id === ag.ref_id);
    return {
      pct: ent ? 100 : 0,
      label: ag.label || (ent ? `Ficha: ${ent.name}` : 'Ficha Wiki vinculada'),
      text: ent ? 'Enlazada' : 'Pendiente',
    };
  }

  const target = Math.max(1, safeNum(ag.target, 1));
  const balCents = Math.max(0, safeNum(store.economy?.treasury_summary?.balance_cents, 0));
  const pct = Math.min(100, Math.round((balCents / target) * 100));
  return {
    pct,
    label: ag.label || 'Meta de saldo / ahorro',
    text: `${formatCents(balCents)} / ${formatCents(target)} (${pct}%)`,
  };
}

async function navigateToLinkedWiki(node) {
  if (!node?.linked_wiki_entity_id && !node?.linked_wiki_db_id) return;
  try {
    if (node.linked_wiki_db_id && store.activeCodex?.slug !== node.linked_wiki_db_id) {
      await dispatchAction(
        'codex.manage',
        { op: 'select', slug: node.linked_wiki_db_id },
        { recordUndo: false }
      );
    }
    if (node.linked_wiki_entity_id) {
      bus.emit('codex.navigate', {
        entityId: node.linked_wiki_entity_id,
        codexSlug: node.linked_wiki_db_id || store.activeCodex?.slug || '',
      });
    } else {
      bus.emit('codex.open_tab', {
        entityId: store.selectedCodexEntityId,
        codexSlug: node.linked_wiki_db_id || store.activeCodex?.slug || '',
      });
    }
  } catch (err) {
    showToast(err.message || 'No se pudo abrir la ficha de Wiki.', 'error');
  }
}

async function pinToToday(titleText, nodeAttr, difficulty = 'medium') {
  const cleanTitle = String(titleText || '').trim();
  if (!cleanTitle) return;
  try {
    await dispatchAction('task.create', {
      title: cleanTitle,
      category: 'daily',
      difficulty,
      attribute: getValidAttribute(nodeAttr),
    });
    showToast(tr(`Fijado en Panel del Día: "${cleanTitle}"`, `Pinned to Today Panel: "${cleanTitle}"`), 'success', 2000);
  } catch (err) {
    showToast(err.message || tr('No se pudo fijar en Panel del Día.', 'Could not pin to Today Panel.'), 'error');
  }
}

function closeActivePopover(clearSelection = true) {
  if (typeof _cleanupPopoverListeners === 'function') {
    _cleanupPopoverListeners();
    _cleanupPopoverListeners = null;
  }
  if (_activePopoverEl && _activePopoverEl.parentNode) {
    _activePopoverEl.remove();
  }
  _activePopoverEl = null;
  if (clearSelection) {
    _openPopoverNodeId = null;
    document.querySelectorAll('.tree-node-slim.selected').forEach((el) => el.classList.remove('selected'));
  }
}

function saveScrollSnapshotForCampaign(campId) {
  if (!campId || !_activeScrollCanvas || !_activeScrollCanvas.isConnected) return;
  _scrollStateByCampaign.set(campId, {
    scrollTop: _activeScrollCanvas.scrollTop || 0,
    scrollLeft: _activeScrollCanvas.scrollLeft || 0,
  });
}

function runWithTreeScrollPreserved(campId, fn) {
  _skipTreeEntranceAnim = true;
  saveScrollSnapshotForCampaign(campId);
  const target = _activeScrollCanvas && _activeScrollCanvas.isConnected ? _activeScrollCanvas : _activeContainer;
  if (typeof withPreservedScroll === 'function' && target) {
    return withPreservedScroll(target, fn);
  }
  return fn();
}

export function openCampaignModal(mode = 'create', currentCamp = null) {
  const isRename = mode === 'rename';
  const inName = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '200',
    value: isRename && currentCamp ? currentCamp.name : '',
    placeholder: tr('Ej. Doctrina de Ingeniería y Finanzas', 'E.g. Engineering & Finance Roadmap'),
  });
  const inDesc = h(
    'textarea',
    { class: 'textarea', maxlength: '2000', placeholder: tr('Descripción del árbol de objetivos...', 'Goal tree description...') },
    isRename && currentCamp ? currentCamp.description : ''
  );

  openModal({
    title: isRename ? tr('Renombrar árbol de objetivos', 'Rename goal tree') : tr('Nuevo árbol de objetivos', 'New goal tree'),
    body: h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Nombre', 'Name')), inName),
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Descripción', 'Description')), inDesc)
    ),
    footer: [
      h('button', { type: 'button', class: 'btn', onClick: () => closeModal() }, tr('Cancelar', 'Cancel')),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-primary',
          onClick: async () => {
            if (!inName.value.trim()) {
              showToast(tr('Escribe un nombre para el árbol.', 'Enter a name for the tree.'), 'error');
              return;
            }
            try {
              if (isRename && currentCamp) {
                await dispatchAction('campaign.action', {
                  op: 'rename',
                  id: currentCamp.id,
                  name: inName.value.trim(),
                  description: inDesc.value.trim(),
                });
                closeModal();
                showToast(tr('Árbol actualizado.', 'Tree updated.'), 'success');
              } else {
                if (_activeParamsRef && typeof _activeParamsRef === 'object') {
                  delete _activeParamsRef.campaignId;
                }
                const res = await dispatchAction('campaign.action', {
                  op: 'create',
                  name: inName.value.trim(),
                  description: inDesc.value.trim(),
                });
                const createdId = res?.campaign?.id || store.commandState?.campaigns?.active_campaign_id;
                if (createdId) {
                  await dispatchAction('campaign.action', {
                    op: 'rename',
                    id: createdId,
                    name: inName.value.trim(),
                    description: inDesc.value.trim(),
                    branches: [
                      { id: 'strategy', name: tr('Rama Principal', 'Primary Branch'), color: '#38BDF8', icon: 'compass' },
                      { id: 'intellect', name: tr('Rama Secundaria', 'Secondary Branch'), color: '#A78BFA', icon: 'target' },
                    ],
                  });
                  if (_activeParamsRef && typeof _activeParamsRef === 'object') {
                    _activeParamsRef.campaignId = createdId;
                  }
                  if (store.commandState?.campaigns) {
                    store.commandState.campaigns.active_campaign_id = createdId;
                  }
                }
                _selectedPhaseIdx = -1;
                _treeSearchQuery = '';
                closeModal();
                if (_activeContainer && _activeContainer.isConnected) {
                  renderMissionsModule(_activeContainer, _activeParamsRef || {});
                }
                showToast(tr('Árbol creado.', 'Tree created.'), 'success');
              }
            } catch (err) {
              showToast(err.message, 'error');
            }
          },
        },
        tr('Guardar', 'Save')
      ),
    ],
  });
}

function openDeleteCampaignModal(camp) {
  const allCamps = (store.commandState?.campaigns?.items || []).filter((c) => !c.deleted_at);
  if (allCamps.length <= 1) {
    showToast(tr('Debe existir al menos un árbol activo.', 'At least one active tree is required.'), 'info');
    return;
  }
  openModal({
    title: tr('Eliminar árbol de objetivos', 'Delete goal tree'),
    body: h(
      'p',
      { style: { margin: '0', color: 'var(--text-secondary)', lineHeight: '1.5' } },
      tr(
        `¿Seguro que deseas eliminar el árbol "${camp.name}"? Esta acción se puede deshacer con Ctrl+Z.`,
        `Delete goal tree "${camp.name}"? You can undo this action with Ctrl+Z.`
      )
    ),
    footer: [
      h('button', { type: 'button', class: 'btn', onClick: () => closeModal() }, tr('Cancelar', 'Cancel')),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-danger',
          onClick: async () => {
            try {
              const res = await dispatchAction('campaign.action', { op: 'delete', id: camp.id });
              const nextId = res?.campaign?.id || store.commandState?.campaigns?.active_campaign_id || '';
              if (_activeParamsRef && typeof _activeParamsRef === 'object') {
                _activeParamsRef.campaignId = nextId;
              }
              closeActivePopover();
              closeModal();
              if (_activeContainer && _activeContainer.isConnected) {
                renderMissionsModule(_activeContainer, _activeParamsRef || {});
              }
              showToast(tr('Árbol eliminado.', 'Tree deleted.'), 'info');
            } catch (err) {
              showToast(err.message, 'error');
            }
          },
        },
        tr('Eliminar', 'Delete')
      ),
    ],
  });
}

export async function createNewMissionNodeQuick(campOverride = null, explicitParent = null) {
  const camp = campOverride || getActiveCampaign(_activeParamsRef?.campaignId);
  if (!camp) return;
  const activeNodes = (camp.nodes || []).filter((n) => !n.deleted_at);
  const byId = new Map(activeNodes.map((n) => [n.id, n]));
  const sel = explicitParent || (store.selectedMissionNodeId ? byId.get(store.selectedMissionNodeId) : null);
  const depths = computeNodeDepths(activeNodes);
  const branches = getCampaignBranches(camp);

  const parentPhase = sel ? (Number.isInteger(sel.phase_index) ? sel.phase_index : depths.get(sel.id) ?? 0) : -1;
  const targetPhase = sel ? Math.min(7, parentPhase + 1) : 0;
  const targetBranch = sel?.branch_id || sel?.attribute || branches[0]?.id || 'strategy';

  try {
    const res = await runWithTreeScrollPreserved(camp.id, () =>
      dispatchAction('mission.save_node', {
        campaign_id: camp.id,
        title: `${term(tr('Objetivo', 'Objective'), tr('Avance', 'Milestone'))} ${String(activeNodes.length + 1).padStart(2, '0')}`,
        description: tr('Objetivo estratégico definido en el árbol.', 'Strategic objective defined in the tree.'),
        x: 120,
        y: 60 + targetPhase * 150,
        branch_id: targetBranch,
        phase_index: targetPhase,
        requires: sel ? [sel.id] : [],
        reward_xp: 120,
        reward_credits: 140,
        attribute: getValidAttribute(sel ? sel.attribute : 'strategy'),
        checklist: [{ id: `chk-${Date.now()}`, text: tr('Completar paso principal', 'Complete main step'), done: false }],
      })
    );
    if (res?.node?.id) {
      store.selectedMissionNodeId = res.node.id;
      _openPopoverNodeId = res.node.id;
      _pendingFocusNodeId = res.node.id;
      bus.emit('inspector.updated', { kind: 'mission', nodeId: res.node.id });
    }
    showToast(
      sel ? tr(`Sub-objetivo añadido bajo "${sel.title}".`, `Sub-objective added under "${sel.title}".`) : tr('Nuevo objetivo añadido.', 'New objective added.'),
      'success',
      2000
    );
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function createChildNodeFrom(camp, parentNode, branchKey, tierIdx) {
  const activeNodes = (camp.nodes || []).filter((n) => !n.deleted_at);
  const nextPhase = Math.max(0, Math.min(7, tierIdx + 1));
  try {
    const res = await runWithTreeScrollPreserved(camp.id, () =>
      dispatchAction('mission.save_node', {
        campaign_id: camp.id,
        title: `${tr('Paso siguiente', 'Next step')} (${String(activeNodes.length + 1).padStart(2, '0')})`,
        description: tr(`Continuación directa de "${parentNode.title}".`, `Direct continuation of "${parentNode.title}".`),
        branch_id: branchKey,
        phase_index: nextPhase,
        requires: [parentNode.id],
        reward_xp: 120,
        reward_credits: 120,
        attribute: getValidAttribute(parentNode.attribute),
        checklist: [{ id: `chk-${Date.now().toString(36)}`, text: tr('Definir entregable del paso', 'Define step deliverable'), done: false }],
      })
    );
    if (res?.node?.id) {
      store.selectedMissionNodeId = res.node.id;
      _openPopoverNodeId = res.node.id;
      _pendingFocusNodeId = res.node.id;
    }
    showToast(tr(`Paso siguiente creado bajo "${parentNode.title}".`, `Next step created under "${parentNode.title}".`), 'success', 1800);
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function createUpwardNodeFrom(camp, anchorNode, branchKey, tierIdx) {
  const activeNodes = (camp.nodes || []).filter((n) => !n.deleted_at);
  try {
    let targetPhase = Math.max(0, tierIdx - 1);
    if (tierIdx <= 0) {
      await runWithTreeScrollPreserved(camp.id, () =>
        dispatchAction('mission.save_node', {
          id: anchorNode.id,
          campaign_id: camp.id,
          title: anchorNode.title,
          branch_id: branchKey,
          phase_index: 1,
          attribute: getValidAttribute(anchorNode.attribute),
          requires: Array.isArray(anchorNode.requires) ? anchorNode.requires : [],
        })
      );
      targetPhase = 0;
    }
    const res = await runWithTreeScrollPreserved(camp.id, () =>
      dispatchAction('mission.save_node', {
        campaign_id: camp.id,
        title: `${tr('Paso hacia arriba', 'Upward step')} (${String(activeNodes.length + 1).padStart(2, '0')})`,
        description: tr(`Paso superior conectado desde "${anchorNode.title}".`, `Upper step connected from "${anchorNode.title}".`),
        branch_id: branchKey,
        phase_index: targetPhase,
        requires: [anchorNode.id],
        reward_xp: 120,
        reward_credits: 120,
        attribute: getValidAttribute(anchorNode.attribute),
        checklist: [{ id: `chk-${Date.now().toString(36)}`, text: tr('Definir meta superior', 'Define upper goal'), done: false }],
      })
    );
    if (res?.node?.id) {
      store.selectedMissionNodeId = res.node.id;
      _openPopoverNodeId = res.node.id;
      _pendingFocusNodeId = res.node.id;
    }
    showToast(tr(`Paso hacia arriba conectado con "${anchorNode.title}".`, `Upward step connected from "${anchorNode.title}".`), 'success', 1800);
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function createParallelNodeFrom(camp, siblingNode, branchKey, tierIdx) {
  const activeNodes = (camp.nodes || []).filter((n) => !n.deleted_at);
  const sharedReqs = Array.isArray(siblingNode.requires) ? [...siblingNode.requires] : [];
  try {
    const res = await runWithTreeScrollPreserved(camp.id, () =>
      dispatchAction('mission.save_node', {
        campaign_id: camp.id,
        title: `${tr('Objetivo en paralelo', 'Parallel objective')} (${String(activeNodes.length + 1).padStart(2, '0')})`,
        description: tr(`Objetivo paralelo en el mismo nivel que "${siblingNode.title}".`, `Parallel objective at the same tier as "${siblingNode.title}".`),
        x: Math.round(safeNum(siblingNode.x, 200) + 24),
        y: Math.round(safeNum(siblingNode.y, 60 + tierIdx * 160)),
        branch_id: branchKey,
        phase_index: Math.max(0, Math.min(7, tierIdx)),
        requires: sharedReqs,
        reward_xp: 120,
        reward_credits: 120,
        attribute: getValidAttribute(siblingNode.attribute),
        checklist: [{ id: `chk-${Date.now().toString(36)}`, text: tr('Ejecutar objetivo paralelo', 'Execute parallel objective'), done: false }],
      })
    );
    if (res?.node?.id) {
      store.selectedMissionNodeId = res.node.id;
      _openPopoverNodeId = res.node.id;
      _pendingFocusNodeId = res.node.id;
    }
    showToast(tr(`Objetivo paralelo añadido junto a "${siblingNode.title}".`, `Parallel objective added next to "${siblingNode.title}".`), 'success', 1800);
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function openDeleteNodeModal(camp, node) {
  openModal({
    title: `${tr('Eliminar', 'Delete')} ${term(tr('objetivo', 'objective'), tr('nodo de avance', 'progress node'))}`,
    body: h(
      'p',
      { style: { margin: '0', color: 'var(--text-secondary)', lineHeight: '1.5' } },
      tr(
        `¿Cómo deseas tratar los objetivos posteriores que dependen de "${node.title}"?`,
        `How would you like to handle downstream objectives that depend on "${node.title}"?`
      )
    ),
    footer: [
      h('button', { type: 'button', class: 'btn', onClick: () => closeModal() }, tr('Cancelar', 'Cancel')),
      h(
        'button',
        {
          type: 'button',
          class: 'btn',
          onClick: async () => {
            try {
              await runWithTreeScrollPreserved(camp.id, () =>
                dispatchAction('mission.delete', {
                  campaign_id: camp.id,
                  id: node.id,
                  reconnect_children: true,
                })
              );
              if (store.selectedMissionNodeId === node.id) {
                store.selectedMissionNodeId = null;
              }
              if (_openPopoverNodeId === node.id) {
                closeActivePopover();
              }
              closeModal();
              showToast(tr('Objetivo eliminado (dependientes reconectados).', 'Objective deleted (children reconnected).'), 'info');
            } catch (err) {
              showToast(err.message, 'error');
            }
          },
        },
        tr('Reconectar hijos', 'Reconnect children')
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-danger',
          onClick: async () => {
            try {
              await runWithTreeScrollPreserved(camp.id, () =>
                dispatchAction('mission.delete', {
                  campaign_id: camp.id,
                  id: node.id,
                  reconnect_children: false,
                })
              );
              if (store.selectedMissionNodeId === node.id) {
                store.selectedMissionNodeId = null;
              }
              if (_openPopoverNodeId === node.id) {
                closeActivePopover();
              }
              closeModal();
              showToast(tr('Objetivo eliminado.', 'Objective deleted.'), 'info');
            } catch (err) {
              showToast(err.message, 'error');
            }
          },
        },
        tr('Eliminar', 'Delete')
      ),
    ],
  });
}

export function renderMissionNodeInspector(container, nodeId = null) {
  clear(container);
  const camp = getActiveCampaign(_activeParamsRef?.campaignId);
  if (!camp) {
    container.appendChild(h('p', { style: { color: 'var(--text-muted)', margin: '0' } }, tr('Sin árbol activo.', 'No active goal tree.')));
    return;
  }
  const activeNodes = (camp.nodes || []).filter((n) => !n.deleted_at);
  const byId = new Map(activeNodes.map((n) => [n.id, n]));
  const resolvedId = nodeId && byId.has(nodeId) ? nodeId : store.selectedMissionNodeId;
  const node = byId.get(resolvedId);
  if (!node) {
    container.appendChild(
      h('p', { style: { color: 'var(--text-muted)', margin: '0' } }, tr('Selecciona un objetivo en el árbol para inspeccionarlo.', 'Select a goal in the tree to inspect it.'))
    );
    return;
  }

  const state = computeNodeState(node, byId);
  const stateLabel =
    state === 'COMPLETED'
      ? tr('Completado', 'Completed')
      : state === 'INVESTIGATING'
        ? tr('En curso', 'In progress')
        : state === 'ACTIVE'
          ? tr('Disponible', 'Available')
          : tr('Bloqueado', 'Locked');
  const checklist = Array.isArray(node.checklist) ? node.checklist.map((c) => ({ ...c })) : [];
  let selectedIcon = getNodeIconName(node);
  const extraLegacyReqs = (node.requires || []).slice(1);
  let primaryParentId = (node.requires || [])[0] || '';

  const missingParents = (node.requires || [])
    .map((rid) => byId.get(rid))
    .filter((p) => p && !p.completed);

  const inTitle = h('input', { type: 'text', class: 'input', maxlength: '160', value: node.title });
  const selAttr = h(
    'select',
    { class: 'select' },
    ...Object.keys(ATTRIBUTE_LABELS).map((k) =>
      h('option', { value: k, selected: node.attribute === k }, getAttributeLabel(k))
    )
  );
  const selParent = h(
    'select',
    {
      class: 'select',
      onChange: (e) => {
        const nextParent = e.target.value;
        const candidate = nextParent ? [nextParent, ...extraLegacyReqs.filter((id) => id !== nextParent)] : [];
        if (wouldCreateCycleUI(activeNodes, node.id, candidate)) {
          showToast(tr('Ese requisito crearía una dependencia circular.', 'That requirement would create a circular dependency.'), 'error');
          e.target.value = primaryParentId;
          return;
        }
        primaryParentId = nextParent;
      },
    },
    h('option', { value: '', selected: !primaryParentId }, tr('Ninguno (Inicio de rama)', 'None (Branch root)')),
    ...activeNodes
      .filter((other) => other.id !== node.id)
      .map((other) =>
        h('option', { value: other.id, selected: other.id === primaryParentId }, other.title)
      )
  );
  const inDesc = h('textarea', { class: 'textarea', maxlength: '2000' }, node.description || '');

  const iconGrid = h('div', { class: 'icon-picker-grid' });
  const renderIconPicker = () => {
    clear(iconGrid);
    for (const ic of MEDALLION_ICON_CHOICES) {
      iconGrid.appendChild(
        h(
          'button',
          {
            type: 'button',
            class: `icon-pick-btn ${selectedIcon === ic ? 'active' : ''}`,
            title: ic,
            onClick: () => {
              selectedIcon = ic;
              setNodeIconName(node.id, ic);
              renderIconPicker();
              bus.emit('state.updated', store.commandState);
            },
          },
          iconSvg(ic, 15)
        )
      );
    }
  };
  renderIconPicker();

  const checklistBox = h('div', { class: 'checklist-box' });
  const rebuildChecklistDom = () => {
    clear(checklistBox);
    if (checklist.length === 0) {
      checklistBox.appendChild(
        h('span', { style: { fontSize: '11px', color: 'var(--text-muted)' } }, tr('Sin pasos aún.', 'No steps yet.'))
      );
      return;
    }
    for (let i = 0; i < checklist.length; i += 1) {
      const item = checklist[i];
      const chk = h('input', {
        type: 'checkbox',
        checked: item.done,
        onChange: () => {
          item.done = chk.checked;
        },
      });
      checklistBox.appendChild(
        h(
          'div',
          { class: 'chk-item' },
          chk,
          h('span', { style: { flex: '1', minWidth: '0' } }, item.text),
          h(
            'button',
            {
              type: 'button',
              class: 'node-step-pin-btn',
              title: tr('Fijar en mi Día', 'Pin to Today'),
              onClick: () => pinToToday(item.text, node.attribute, 'low'),
            },
            '📌'
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost btn-icon',
              title: tr('Quitar paso', 'Remove step'),
              onClick: () => {
                checklist.splice(i, 1);
                rebuildChecklistDom();
              },
            },
            colorIcon('trash', 12, '#F87171')
          )
        )
      );
    }
  };
  rebuildChecklistDom();

  const inNewStep = h('input', { type: 'text', class: 'input', placeholder: tr('Añadir paso...', 'Add step...'), maxlength: '160' });
  const addStep = () => {
    const val = inNewStep.value.trim();
    if (!val) return;
    checklist.push({ id: `chk-${Date.now()}-${Math.floor(Math.random() * 99)}`, text: val, done: false });
    inNewStep.value = '';
    rebuildChecklistDom();
  };
  inNewStep.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addStep();
    }
  });

  const badgeTone = state === 'COMPLETED' ? 'emerald' : state === 'ACTIVE' || state === 'INVESTIGATING' ? 'amber' : 'muted';
  const pro = isProMode();

  container.appendChild(
    h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
      h(
        'div',
        { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' } },
        h('span', { class: `tag ${badgeTone}` }, stateLabel),
        !pro
          ? h('span', { class: 'mono-pill rpg-only' }, `+${safeNum(node.reward_xp, 100)} XP · +${safeNum(node.reward_credits, 100)} CR`)
          : null
      ),
      state === 'LOCKED' && missingParents.length > 0
        ? h(
            'button',
            {
              type: 'button',
              class: 'tree-popover-req-btn',
              onClick: () => {
                bus.emit('mission.focus_node', { nodeId: missingParents[0].id });
              },
            },
            `🔒 ${tr('Requiere:', 'Requires:')} ${missingParents.map((p) => p.title).join(', ')}`
          )
        : null,
      node.linked_wiki_entity_id
        ? h(
            'button',
            {
              type: 'button',
              class: 'btn btn-sm',
              onClick: () => navigateToLinkedWiki(node),
            },
            colorIcon('book', 13, '#38BDF8'),
            tr('Abrir ficha Wiki', 'Open Wiki entry')
          )
        : null,
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Nombre', 'Name')), inTitle),
      h('div', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Emblema', 'Badge icon')), iconGrid),
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, term(tr('Área', 'Area'), tr('Atributo', 'Attribute'))), selAttr),
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Requisito padre', 'Parent prerequisite')), selParent),
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Descripción breve', 'Short description')), inDesc),
      h(
        'div',
        { class: 'inspector-field' },
        h('span', { class: 'inspector-label' }, tr('Subpasos', 'Sub-steps')),
        checklistBox,
        h(
          'div',
          { style: { display: 'flex', gap: '6px' } },
          inNewStep,
          h('button', { type: 'button', class: 'btn', onClick: addStep }, colorIcon('plus', 13, '#34D399'))
        )
      ),
      h(
        'div',
        { style: { display: 'flex', flexWrap: 'wrap', gap: '6px', paddingTop: '6px', borderTop: '1px solid var(--border-hairline)' } },
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-primary',
            style: { flex: '1' },
            onClick: async () => {
              const title = inTitle.value.trim();
              if (!title) {
                showToast(tr('El nombre no puede estar vacío.', 'Name cannot be empty.'), 'error');
                return;
              }
              const reqs = primaryParentId
                ? [primaryParentId, ...extraLegacyReqs.filter((id) => id !== primaryParentId)]
                : [];
              if (wouldCreateCycleUI(activeNodes, node.id, reqs)) {
                showToast(tr('Dependencia circular bloqueada.', 'Circular dependency blocked.'), 'error');
                return;
              }
              setNodeIconName(node.id, selectedIcon);
              try {
                await runWithTreeScrollPreserved(camp.id, () =>
                  dispatchAction('mission.save_node', {
                    id: node.id,
                    campaign_id: camp.id,
                    title,
                    description: inDesc.value.trim(),
                    attribute: selAttr.value,
                    requires: reqs,
                    checklist,
                  })
                );
                showToast(tr('Objetivo guardado.', 'Objective saved.'), 'success', 1800);
              } catch (err) {
                showToast(err.message, 'error');
              }
            },
          },
          iconSvg('save', 13),
          tr('Guardar', 'Save')
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'btn',
            disabled: state === 'LOCKED',
            onClick: async () => {
              const wasCompleted = Boolean(node.completed);
              const originPt = getNodeViewportCenter(node.id);
              try {
                await runWithTreeScrollPreserved(camp.id, () =>
                  dispatchAction(wasCompleted ? 'mission.uncomplete' : 'mission.complete', {
                    campaign_id: camp.id,
                    id: node.id,
                    ...(wasCompleted ? { confirm_cascade: true } : {}),
                  })
                );
                if (!wasCompleted) triggerGoalCompletionFireworks(node.id, originPt);
                showToast(wasCompleted ? tr('Objetivo reabierto.', 'Objective reopened.') : tr('Objetivo completado.', 'Objective completed.'), 'success');
              } catch (err) {
                showToast(err.message, 'error');
              }
            },
          },
          iconSvg(node.completed ? 'reset' : 'check', 13),
          node.completed ? tr('Reabrir', 'Reopen') : tr('Completar', 'Complete')
        ),
        node.completed
          ? h(
              'button',
              {
                type: 'button',
                class: 'btn btn-soft',
                'data-mission-promote-cv': node.id,
                title: tr('Agregar este logro completado al Banco Maestro de CV Studio', 'Add this completed milestone to CV Studio Master Bank'),
                onClick: () =>
                  openPromoteToCvModal({
                    defaultSection: 'projects',
                    prefill: {
                      title: node.title || '',
                      org: camp.name || '',
                      date: String(node.updated_at || new Date().toISOString()).slice(0, 7),
                      details: node.description || node.notes || '',
                    },
                  }),
              },
              iconSvg('award', 13),
              tr('Promover al CV', 'Promote to CV')
            )
          : null,
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-danger',
            title: tr('Eliminar', 'Delete'),
            onClick: () => openDeleteNodeModal(camp, node),
          },
          iconSvg('trash', 13)
        )
      )
    )
  );
}

function buildCompactNodeTooltip(node, state, doneSteps, totalSteps, missingParents = []) {
  const headStateClass = state === 'COMPLETED' ? '' : state === 'ACTIVE' || state === 'INVESTIGATING' ? 'state-ACTIVE' : 'state-LOCKED';
  const stateIconColor =
    state === 'COMPLETED' ? '#34D399' : state === 'INVESTIGATING' ? '#FBBF24' : state === 'ACTIVE' ? '#38BDF8' : '#94A3B8';
  const stateText =
    state === 'COMPLETED'
      ? tr('Completado', 'Completed')
      : state === 'INVESTIGATING'
        ? tr('En curso', 'In progress')
        : state === 'ACTIVE'
          ? tr('Disponible', 'Available')
          : missingParents.length > 0
            ? `${tr('Requiere:', 'Requires:')} ${missingParents.map((p) => p.title).join(', ')}`
            : tr('Bloqueado', 'Locked');
  const attrLabel = getAttributeLabel(node.attribute || 'strategy');
  const pro = isProMode();

  return h(
    'div',
    { class: 'eu-tooltip-card' },
    h(
      'div',
      { class: `eu-tooltip-head ${headStateClass}` },
      colorIcon(getNodeIconName(node), 16, stateIconColor),
      h(
        'div',
        { style: { minWidth: '0' } },
        h('div', { class: 'eu-tooltip-title' }, node.title),
        h('div', { class: 'eu-tooltip-state' }, `${stateText}${totalSteps > 0 ? ` · ${doneSteps}/${totalSteps}` : ''}`)
      )
    ),
    node.description
      ? h('div', { style: { fontSize: '11px', color: 'var(--text-secondary)', lineHeight: '1.4' } }, node.description)
      : null,
    !pro
      ? h(
          'div',
          { class: 'eu-tooltip-effects rpg-only' },
          h('span', null, `+${safeNum(node.reward_xp, 100)} XP ${attrLabel}`),
          h('span', null, `+${safeNum(node.reward_credits, 100)} CR`)
        )
      : null
  );
}

export function openPhasesEditorModal(camp) {
  const phases = getCampaignPhases(camp);
  let draft = [...phases];
  const listEl = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } });

  const renderRows = () => {
    clear(listEl);
    draft.forEach((p, idx) => {
      const inp = h('input', { type: 'text', class: 'input', maxlength: '80', value: p });
      inp.addEventListener('input', () => {
        draft[idx] = inp.value;
      });
      listEl.appendChild(
        h(
          'div',
          { style: { display: 'grid', gridTemplateColumns: '36px 1fr auto', gap: '8px', alignItems: 'center' } },
          h('span', { class: 'eu-roman-badge', style: { justifySelf: 'center' } }, ROMAN_NUMERALS[idx] || String(idx + 1)),
          inp,
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost btn-icon btn-sm',
              disabled: draft.length <= 1,
              title: tr('Quitar fase', 'Remove phase'),
              onClick: () => {
                if (draft.length <= 1) return;
                draft = draft.filter((_, i) => i !== idx);
                renderRows();
              },
            },
            colorIcon('trash', 13, '#F87171')
          )
        )
      );
    });
  };
  renderRows();

  openModal({
    title: tr('Editar Fases del Árbol', 'Edit Tree Phases'),
    width: '520px',
    body: h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
      h('div', { class: 'sub-hint' }, tr('Renombra o ajusta los niveles/tiers del árbol (hasta 6 fases).', 'Rename or adjust the tree tiers/levels (up to 6 phases).')),
      listEl,
      draft.length < 6
        ? h(
            'button',
            {
              type: 'button',
              class: 'btn btn-sm',
              style: { alignSelf: 'flex-start' },
              onClick: () => {
                if (draft.length >= 6) return;
                draft.push(`${tr('Fase', 'Phase')} ${ROMAN_NUMERALS[draft.length] || draft.length + 1}: ${tr('Nueva etapa', 'New stage')}`);
                renderRows();
              },
            },
            colorIcon('plus', 13, '#34D399'),
            tr('Añadir fase', 'Add phase')
          )
        : null
    ),
    footer: [
      h('button', { type: 'button', class: 'btn', onClick: () => closeModal() }, tr('Cancelar', 'Cancel')),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-primary',
          onClick: async () => {
            const clean = draft.map((s) => String(s || '').trim()).filter(Boolean).slice(0, 6);
            if (clean.length === 0) {
              showToast(tr('Debe existir al menos una fase.', 'At least one phase is required.'), 'error');
              return;
            }
            try {
              await runWithTreeScrollPreserved(camp.id, () =>
                dispatchAction('campaign.action', {
                  op: 'rename',
                  id: camp.id,
                  name: camp.name,
                  phases: clean,
                })
              );
              closeModal();
              showToast(tr('Fases actualizadas.', 'Phases updated.'), 'success');
            } catch (err) {
              showToast(err.message, 'error');
            }
          },
        },
        tr('Guardar fases', 'Save phases')
      ),
    ],
  });
}

function resolveEditableCampaignBranches(camp) {
  const allBranches = getCampaignBranches(camp);
  if (Array.isArray(camp?.branches) && camp.branches.length > 0) {
    return camp.branches.map((b) => {
      const resolved = allBranches.find((item) => item.id === b.id);
      return {
        id: b.id,
        name: b.name || resolved?.name || 'Rama',
        color: b.color || resolved?.color || '#38BDF8',
        icon: b.icon || resolved?.icon || 'compass',
      };
    });
  }
  const activeNodes = (camp?.nodes || []).filter((n) => !n.deleted_at);
  const usedIds = new Set(activeNodes.map((n) => n.branch_id || n.attribute || 'strategy'));
  const filtered = allBranches.filter((b) => usedIds.has(b.id));
  const seed = filtered.length > 0 ? filtered : [allBranches.find((b) => b.id === 'strategy') || allBranches[0]].filter(Boolean);
  return seed.map((b) => ({
    id: b.id,
    name: b.name,
    color: b.color,
    icon: b.icon,
  }));
}

const BRANCH_CURATED_SWATCHES = [
  '#38BDF8',
  '#A78BFA',
  '#34D399',
  '#FBBF24',
  '#FB7185',
  '#C84B55',
  '#FB3758',
  '#F97316',
  '#2DD4BF',
];

function normalizeBranchHexColor(raw, fallback = '#38BDF8') {
  const s = String(raw || '').trim();
  if (/^#[0-9a-f]{6}$/i.test(s)) return s.toUpperCase();
  if (/^#[0-9a-f]{3}$/i.test(s)) {
    return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`.toUpperCase();
  }
  return fallback;
}

function mixHexColor(hex, targetRgb, weightTarget = 0.5) {
  const rgb = parseCssColorToRgb(hex, [56, 189, 248]);
  const w = Math.max(0, Math.min(1, weightTarget));
  const r = Math.round(rgb[0] * (1 - w) + targetRgb[0] * w);
  const g = Math.round(rgb[1] * (1 - w) + targetRgb[1] * w);
  const b = Math.round(rgb[2] * (1 - w) + targetRgb[2] * w);
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

function resolveNodeDisplayColor(node, byId, branchColorById, visited = new Set()) {
  if (!node) return '#38BDF8';
  const own = String(node.accent_color || '').trim();
  if (/^#[0-9a-f]{6}$/i.test(own)) return own.toUpperCase();
  if (visited.has(node.id)) {
    const bId = node.branch_id || node.attribute || 'strategy';
    return branchColorById?.get(bId) || '#38BDF8';
  }
  visited.add(node.id);
  const reqs = Array.isArray(node.requires) ? node.requires : [];
  for (const rid of reqs) {
    const parent = byId?.get(rid);
    if (parent) {
      const parentBranch = parent.branch_id || parent.attribute || 'strategy';
      const selfBranch = node.branch_id || node.attribute || 'strategy';
      if (parentBranch === selfBranch) {
        const inherited = String(parent.accent_color || '').trim();
        if (/^#[0-9a-f]{6}$/i.test(inherited)) return inherited.toUpperCase();
        const ancestorColor = resolveNodeDisplayColor(parent, byId, branchColorById, visited);
        const branchBase = branchColorById?.get(selfBranch) || '#38BDF8';
        if (ancestorColor !== branchBase) return ancestorColor;
      }
    }
  }
  const bId = node.branch_id || node.attribute || 'strategy';
  return branchColorById?.get(bId) || '#38BDF8';
}

function buildBranchColorPicker(initialColor, onColorChange) {
  let activeColor = normalizeBranchHexColor(initialColor, BRANCH_CURATED_SWATCHES[0]);
  let debounceTimer = null;
  let lastCommitted = activeColor;

  const colorInput = h('input', {
    type: 'color',
    class: 'branch-color-input',
    value: activeColor,
    title: tr('Elegir cualquier color personalizado', 'Pick any custom color'),
    'aria-label': tr('Color personalizado de rama', 'Custom branch color'),
  });
  const hexTag = h('span', { class: 'mono', style: { fontSize: '11px', fontWeight: '600' } }, activeColor);

  const swatchBtns = BRANCH_CURATED_SWATCHES.map((col) =>
    h('button', {
      type: 'button',
      class: `branch-color-swatch-btn${col.toUpperCase() === activeColor ? ' active' : ''}`,
      title: col,
      style: { background: col },
      onClick: () => applyColor(col, true),
    })
  );

  function commitColor(hex) {
    if (debounceTimer !== null) {
      window.clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    if (typeof onColorChange === 'function' && hex !== lastCommitted) {
      lastCommitted = hex;
      onColorChange(hex);
    } else if (typeof onColorChange === 'function' && lastCommitted === hex) {
      // Allow explicit re-apply if user clicked a swatch to set own accent color over inherited
      onColorChange(hex);
    }
  }

  function applyColor(nextRaw, immediate = false) {
    activeColor = normalizeBranchHexColor(nextRaw, activeColor);
    colorInput.value = activeColor;
    hexTag.textContent = activeColor;
    swatchBtns.forEach((btn, idx) => {
      btn.classList.toggle('active', BRANCH_CURATED_SWATCHES[idx].toUpperCase() === activeColor);
    });
    if (immediate) {
      commitColor(activeColor);
    } else {
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(() => {
        debounceTimer = null;
        if (typeof onColorChange === 'function') {
          lastCommitted = activeColor;
          onColorChange(activeColor);
        }
      }, 180);
    }
  }

  colorInput.addEventListener('input', () => applyColor(colorInput.value, false));
  colorInput.addEventListener('change', () => applyColor(colorInput.value, true));

  return h(
    'div',
    { class: 'branch-color-picker-wrap' },
    h('div', { class: 'branch-color-swatches' }, ...swatchBtns),
    h('label', { class: 'branch-color-free-label', title: tr('Selector libre de color', 'Custom color picker') }, colorInput, hexTag)
  );
}

export function openNewBranchModal(camp) {
  const existing = resolveEditableCampaignBranches(camp);
  const inName = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '60',
    placeholder: tr('Ej. Física II, Salud & Sueño, Portfolio…', 'E.g. Physics II, Health & Sleep, Portfolio…'),
  });
  let chosenColor = BRANCH_CURATED_SWATCHES[0];
  let chosenIcon = 'compass';

  const colorPickerEl = buildBranchColorPicker(chosenColor, (nextColor) => {
    chosenColor = nextColor;
  });

  const iconRow = h('div', { class: 'icon-chip-row' });
  const drawIcons = () => {
    clear(iconRow);
    for (const ic of MEDALLION_ICON_CHOICES.slice(0, 8)) {
      iconRow.appendChild(
        h(
          'button',
          {
            type: 'button',
            class: `icon-chip-btn ${chosenIcon === ic ? 'active' : ''}`,
            onClick: () => {
              chosenIcon = ic;
              drawIcons();
            },
          },
          iconSvg(ic, 16)
        )
      );
    }
  };
  drawIcons();

  openModal({
    title: tr('Crear Nueva Rama', 'Create New Branch'),
    width: '500px',
    body: h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Nombre de la rama', 'Branch name')), inName),
      h('div', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Color de columna y flechas', 'Column & arrow color')), colorPickerEl),
      h('div', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Ícono visual', 'Visual icon')), iconRow)
    ),
    footer: [
      h('button', { type: 'button', class: 'btn', onClick: () => closeModal() }, tr('Cancelar', 'Cancel')),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-primary',
          onClick: async () => {
            const name = inName.value.trim();
            if (!name) {
              showToast(tr('Escribe el nombre de la nueva rama.', 'Enter a name for the new branch.'), 'error');
              return;
            }
            const baseBranches = existing.map((b) => ({
              id: b.id,
              name: b.name,
              color: b.color,
              icon: b.icon,
            }));
            baseBranches.push({
              id: `br-${Date.now().toString(36)}`,
              name,
              color: chosenColor,
              icon: chosenIcon,
            });
            try {
              await runWithTreeScrollPreserved(camp.id, () =>
                dispatchAction('campaign.action', {
                  op: 'rename',
                  id: camp.id,
                  name: camp.name,
                  branches: baseBranches,
                })
              );
              closeModal();
              showToast(tr(`Rama "${name}" creada.`, `Branch "${name}" created.`), 'success');
            } catch (err) {
              showToast(err.message, 'error');
            }
          },
        },
        tr('Crear Rama', 'Create Branch')
      ),
    ],
  });
}

export function openEditBranchModal(camp, branch) {
  const existing = resolveEditableCampaignBranches(camp);
  let chosenColor = normalizeBranchHexColor(branch?.color, BRANCH_CURATED_SWATCHES[0]);
  let chosenIcon = branch?.icon && MEDALLION_ICON_CHOICES.includes(branch.icon) ? branch.icon : 'compass';

  const inName = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '60',
    value: branch?.name || '',
    placeholder: tr('Nombre de la rama…', 'Branch name…'),
  });

  const colorPickerEl = buildBranchColorPicker(chosenColor, (nextColor) => {
    chosenColor = nextColor;
  });

  const iconRow = h('div', { class: 'icon-chip-row' });
  const drawIcons = () => {
    clear(iconRow);
    for (const ic of MEDALLION_ICON_CHOICES.slice(0, 8)) {
      iconRow.appendChild(
        h(
          'button',
          {
            type: 'button',
            class: `icon-chip-btn ${chosenIcon === ic ? 'active' : ''}`,
            onClick: () => {
              chosenIcon = ic;
              drawIcons();
            },
          },
          iconSvg(ic, 16)
        )
      );
    }
  };
  drawIcons();

  openModal({
    title: `${tr('Editar Rama:', 'Edit Branch:')} ${branch?.name || tr('Rama', 'Branch')}`,
    width: '500px',
    body: h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Nombre de la rama', 'Branch name')), inName),
      h('div', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Color de columna y flechas', 'Column & arrow color')), colorPickerEl),
      h('div', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Ícono visual', 'Visual icon')), iconRow)
    ),
    footer: [
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-danger',
          onClick: async () => {
            const targetBranches = existing.filter((b) => b.id !== branch.id);
            if (targetBranches.length === 0) {
              showToast(tr('Debe quedar al menos una rama en el árbol.', 'At least one branch must remain in the tree.'), 'info');
              return;
            }
            const fallbackId = targetBranches[0].id;
            const orphanNodes = (camp?.nodes || []).filter(
              (n) => !n.deleted_at && (n.branch_id || n.attribute || 'strategy') === branch.id
            );
            try {
              await runWithTreeScrollPreserved(camp.id, async () => {
                for (const n of orphanNodes) {
                  await dispatchAction('mission.save_node', {
                    campaign_id: camp.id,
                    id: n.id,
                    branch_id: fallbackId,
                  });
                }
                await dispatchAction('campaign.action', {
                  op: 'rename',
                  id: camp.id,
                  name: camp.name,
                  branches: targetBranches,
                });
              });
              closeModal();
              showToast(tr(`Rama "${branch.name}" eliminada.`, `Branch "${branch.name}" deleted.`), 'info');
            } catch (err) {
              showToast(err.message, 'error');
            }
          },
        },
        tr('Eliminar Rama', 'Delete Branch')
      ),
      h('span', { style: { flex: '1' } }),
      h('button', { type: 'button', class: 'btn', onClick: () => closeModal() }, tr('Cancelar', 'Cancel')),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-primary',
          onClick: async () => {
            const name = inName.value.trim();
            if (!name) {
              showToast(tr('Escribe el nombre de la rama.', 'Enter a branch name.'), 'error');
              return;
            }
            let updated = false;
            const nextBranches = existing.map((b) => {
              if (b.id !== branch.id) return b;
              updated = true;
              return { id: b.id, name, color: chosenColor, icon: chosenIcon };
            });
            if (!updated) {
              nextBranches.push({ id: branch.id, name, color: chosenColor, icon: chosenIcon });
            }
            try {
              await runWithTreeScrollPreserved(camp.id, () =>
                dispatchAction('campaign.action', {
                  op: 'rename',
                  id: camp.id,
                  name: camp.name,
                  branches: nextBranches,
                })
              );
              closeModal();
              showToast(tr(`Rama "${name}" actualizada.`, `Branch "${name}" updated.`), 'success');
            } catch (err) {
              showToast(err.message, 'error');
            }
          },
        },
        tr('Guardar', 'Save')
      ),
    ],
  });
}

export function openTreeTemplatesModal() {
  const applyTemplate = async (tpl) => {
    const en = isEn();
    const tplTitle = en && tpl.titleEn ? tpl.titleEn : tpl.title;
    const tplSubtitle = en && tpl.subtitleEn ? tpl.subtitleEn : tpl.subtitle;
    const tplPhases = en && tpl.phasesEn ? tpl.phasesEn : tpl.phases;
    const tplBranches = (tpl.branches || []).map((b) => ({
      ...b,
      name: en && b.nameEn ? b.nameEn : b.name,
    }));
    try {
      const createdRes = await dispatchAction('campaign.action', {
        op: 'create',
        name: tplTitle,
        description: tplSubtitle,
      });
      const newCamp = createdRes?.campaign || getActiveCampaign();
      if (!newCamp) return;

      await dispatchAction('campaign.action', {
        op: 'rename',
        id: newCamp.id,
        name: tplTitle,
        description: tplSubtitle,
        phases: tplPhases,
        branches: tplBranches,
      });

      const initialPlaceholders = (newCamp.nodes || []).filter((n) => !n.deleted_at);
      for (const ph of initialPlaceholders) {
        try {
          await dispatchAction('mission.delete', { campaign_id: newCamp.id, id: ph.id });
        } catch {
          // ignore
        }
      }

      const orderedNodes = [...(tpl.nodes || [])].sort((a, b) => (a.phase || 0) - (b.phase || 0));
      const keyToId = new Map();
      for (const item of orderedNodes) {
        const phaseIdx = Math.max(0, Number(item.phase) || 0);
        const rawReqs = phaseIdx === 0 ? [] : item.requires || [];
        const reqIds = rawReqs.map((k) => keyToId.get(k)).filter(Boolean);
        const branchIdx = Math.max(0, tplBranches.findIndex((b) => b.id === item.branch));
        const itemSteps = en && item.stepsEn ? item.stepsEn : item.steps || [];
        const itemAutoGoal = item.auto_goal
          ? {
              ...item.auto_goal,
              label: en && item.auto_goal.labelEn ? item.auto_goal.labelEn : item.auto_goal.label,
            }
          : null;
        const saveRes = await dispatchAction('mission.save_node', {
          campaign_id: newCamp.id,
          title: en && item.titleEn ? item.titleEn : item.title,
          description: en && item.descEn ? item.descEn : item.desc,
          attribute: getValidAttribute(item.attr),
          branch_id: item.branch,
          phase_index: phaseIdx,
          requires: reqIds,
          reward_xp: 120,
          reward_credits: 100,
          x: Math.round(80 + branchIdx * 240),
          y: Math.round(60 + phaseIdx * 160),
          checklist: itemSteps.map((s, idx) => ({
            id: `chk-${item.key}-${idx + 1}`,
            text: s,
            done: false,
          })),
          auto_goal: itemAutoGoal,
        });
        if (saveRes?.node?.id) {
          keyToId.set(item.key, saveRes.node.id);
        }
      }
      if (_activeParamsRef && typeof _activeParamsRef === 'object') {
        _activeParamsRef.campaignId = newCamp.id;
      }
      if (store.commandState?.campaigns) {
        store.commandState.campaigns.active_campaign_id = newCamp.id;
      }
      _selectedPhaseIdx = -1;
      _treeSearchQuery = '';
      closeActivePopover();
      closeModal();
      if (_activeContainer && _activeContainer.isConnected) {
        renderMissionsModule(_activeContainer, _activeParamsRef || {});
      }
      showToast(tr(`Plantilla "${tplTitle}" aplicada en nuevo árbol.`, `Template "${tplTitle}" applied to new tree.`), 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  openModal({
    title: tr('Plantillas de Árbol listas para usar', 'Ready-to-use Goal Tree Templates'),
    width: '620px',
    body: h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '10px' } },
      h(
        'div',
        { class: 'sub-hint' },
        tr(
          'Cada plantilla crea un árbol nuevo con fases, ramas y objetivos enlazados sin tocar tus árboles actuales.',
          'Each template creates a brand-new tree with linked phases, branches, and objectives without modifying your existing trees.'
        )
      ),
      ...TREE_TEMPLATES.map((tpl) => {
        const tTitle = isEn() && tpl.titleEn ? tpl.titleEn : tpl.title;
        const tSubtitle = isEn() && tpl.subtitleEn ? tpl.subtitleEn : tpl.subtitle;
        return h(
          'div',
          {
            style: {
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              padding: '12px 14px',
              borderRadius: '10px',
              border: '1px solid var(--border-subtle)',
              background: 'rgba(255,255,255,0.03)',
            },
          },
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: '12px', minWidth: '0' } },
            h(
              'span',
              {
                class: 'attr-visual-icon',
                style: {
                  flexShrink: '0',
                  color: tpl.iconColor || '#38BDF8',
                  background: `color-mix(in srgb, ${tpl.iconColor || '#38BDF8'} 16%, transparent)`,
                  border: `1px solid color-mix(in srgb, ${tpl.iconColor || '#38BDF8'} 38%, transparent)`,
                },
              },
              iconSvg(tpl.icon, 20)
            ),
            h(
              'div',
              { style: { minWidth: '0' } },
              h('strong', { style: { fontSize: '14px', color: 'var(--text-primary)' } }, tTitle),
              h('div', { class: 'sub-hint', style: { marginTop: '2px' } }, tSubtitle),
              h(
                'div',
                { class: 'sub-hint', style: { fontSize: '11px', marginTop: '3px' } },
                tr(`${tpl.branches.length} ramas · ${tpl.nodes.length} objetivos conectados`, `${tpl.branches.length} branches · ${tpl.nodes.length} connected goals`)
              )
            )
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-primary btn-sm',
              style: { flexShrink: '0' },
              onClick: () => applyTemplate(tpl),
            },
            tr('Aplicar Plantilla', 'Apply Template')
          )
        );
      })
    ),
    footer: [h('button', { type: 'button', class: 'btn', onClick: () => closeModal() }, tr('Cerrar', 'Close'))],
  });
}

function openNodeQuickEditModal(camp, node, activeNodes) {
  const branches = getCampaignBranches(camp);
  const phases = getCampaignPhases(camp);
  const inTitle = h('input', { type: 'text', class: 'input', maxlength: '200', value: node.title });
  const inDesc = h(
    'textarea',
    { class: 'textarea', maxlength: '2000', placeholder: tr('Descripción del objetivo…', 'Objective description…') },
    node.description || ''
  );

  const currentBranchId = node.branch_id || node.attribute || branches[0]?.id || 'strategy';
  const selBranch = h(
    'select',
    { class: 'select' },
    ...branches.map((b) => h('option', { value: b.id, selected: currentBranchId === b.id }, b.name))
  );
  const selPhase = h(
    'select',
    { class: 'select' },
    ...phases.map((pName, idx) =>
      h('option', { value: String(idx), selected: Number(node.phase_index ?? 0) === idx }, pName)
    )
  );
  const selAttr = h(
    'select',
    { class: 'select' },
    ...Object.keys(ATTRIBUTE_LABELS).map((k) =>
      h('option', { value: k, selected: (node.attribute || 'strategy') === k }, getAttributeLabel(k))
    )
  );

  let draftSteps = (Array.isArray(node.checklist) ? node.checklist : []).map((s) => ({ ...s }));
  const stepsBox = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } });
  const renderSteps = () => {
    clear(stepsBox);
    draftSteps.forEach((st, idx) => {
      const inp = h('input', {
        type: 'text',
        class: 'input',
        maxlength: '180',
        value: st.text,
        placeholder: `${tr('Paso', 'Step')} ${idx + 1}…`,
      });
      inp.addEventListener('input', () => {
        st.text = inp.value;
      });
      stepsBox.appendChild(
        h(
          'div',
          { style: { display: 'grid', gridTemplateColumns: '1fr auto', gap: '6px', alignItems: 'center' } },
          inp,
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost btn-icon btn-sm',
              title: tr('Quitar paso', 'Remove step'),
              onClick: () => {
                draftSteps = draftSteps.filter((_, i) => i !== idx);
                renderSteps();
              },
            },
            colorIcon('trash', 13, '#F87171')
          )
        )
      );
    });
  };
  renderSteps();

  const codexList = Array.isArray(store.codexList) ? store.codexList : [];
  let selectedWikiDb = node.linked_wiki_db_id || store.activeCodex?.slug || codexList[0]?.slug || '';
  let selectedWikiEntity = node.linked_wiki_entity_id || '';

  const selWikiDb = h(
    'select',
    { class: 'select' },
    h('option', { value: '', selected: !selectedWikiDb }, tr('Sin base Wiki', 'No Wiki database')),
    ...codexList.map((cdb) =>
      h('option', { value: cdb.slug, selected: selectedWikiDb === cdb.slug }, cdb.title || cdb.slug)
    )
  );
  const selWikiEntity = h('select', { class: 'select' });

  const refreshWikiEntitySelect = () => {
    clear(selWikiEntity);
    selWikiEntity.appendChild(h('option', { value: '', selected: !selectedWikiEntity }, tr('Sin ficha vinculada', 'No linked entry')));
    const ents =
      store.activeCodex && (!selectedWikiDb || store.activeCodex.slug === selectedWikiDb)
        ? (store.activeCodex.entities || []).filter((e) => !e.deleted_at)
        : [];
    for (const ent of ents) {
      selWikiEntity.appendChild(
        h(
          'option',
          { value: ent.id, selected: selectedWikiEntity === ent.id },
          `${ent.code ? `${ent.code} · ` : ''}${ent.name}`
        )
      );
    }
  };
  refreshWikiEntitySelect();

  selWikiDb.addEventListener('change', async () => {
    selectedWikiDb = selWikiDb.value;
    selectedWikiEntity = '';
    if (selectedWikiDb && store.activeCodex?.slug !== selectedWikiDb) {
      try {
        await dispatchAction('codex.manage', { op: 'select', slug: selectedWikiDb }, { recordUndo: false });
      } catch {
        // fallback silencioso
      }
    }
    refreshWikiEntitySelect();
  });
  selWikiEntity.addEventListener('change', () => {
    selectedWikiEntity = selWikiEntity.value;
  });

  const ag = node.auto_goal || null;
  const savingsGoals = Array.isArray(store.commandState?.treasury?.savings_goals)
    ? store.commandState.treasury.savings_goals
    : [];

  const selGoalKind = h(
    'select',
    { class: 'select' },
    h('option', { value: 'none', selected: !ag }, tr('Sin meta automática vinculada', 'No linked auto-goal')),
    h('option', { value: 'treasury_balance', selected: ag?.kind === 'treasury_balance' }, tr('Saldo / Ahorro real ($)', 'Real Balance / Savings ($)')),
    h('option', { value: 'savings_goal', selected: ag?.kind === 'savings_goal' }, tr('Meta de Ahorro (Finanzas)', 'Savings Goal (Finance)')),
    h('option', { value: 'codex_count', selected: ag?.kind === 'codex_count' }, tr('Cantidad de fichas en Wiki', 'Wiki Entry Count'))
  );

  const selSavingsGoal = h(
    'select',
    { class: 'select' },
    h('option', { value: '' }, savingsGoals.length > 0 ? tr('Elegir meta de ahorro…', 'Choose savings goal…') : tr('Sin metas de ahorro creadas', 'No savings goals created')),
    ...savingsGoals.map((g) =>
      h(
        'option',
        { value: g.id, selected: ag?.kind === 'savings_goal' && ag?.ref_id === g.id },
        `${g.title} (${formatCents(g.saved_cents)} / ${formatCents(g.target_cents)})`
      )
    )
  );

  const inGoalTarget = h('input', {
    type: 'text',
    class: 'input mono',
    value: ag
      ? ag.kind === 'codex_count'
        ? String(ag.target)
        : String(Math.round(safeNum(ag.target, 0) / 100))
      : '',
    placeholder: tr('Meta (ej. 50000 o 25)', 'Target (e.g. 50000 or 25)'),
  });
  const inGoalLabel = h('input', {
    type: 'text',
    class: 'input',
    value: ag?.label || '',
    placeholder: tr('Etiqueta opcional', 'Optional label'),
  });

  const savingsGoalField = h(
    'label',
    { class: 'inspector-field', style: { display: selGoalKind.value === 'savings_goal' ? 'flex' : 'none' } },
    h('span', { class: 'inspector-label' }, tr('Meta de ahorro conectada', 'Connected savings goal')),
    selSavingsGoal
  );
  const targetWrap = h(
    'label',
    { class: 'inspector-field', style: { display: selGoalKind.value === 'savings_goal' ? 'none' : 'flex' } },
    h('span', { class: 'inspector-label' }, tr('Objetivo numérico', 'Numeric target')),
    inGoalTarget
  );

  selGoalKind.addEventListener('change', () => {
    const isSg = selGoalKind.value === 'savings_goal';
    savingsGoalField.style.display = isSg ? 'flex' : 'none';
    targetWrap.style.display = isSg ? 'none' : 'flex';
  });

  const reqSet = new Set(Array.isArray(node.requires) ? node.requires : []);
  const otherNodes = activeNodes.filter((n) => n.id !== node.id);
  const reqBox = h(
    'div',
    { style: { display: 'flex', flexWrap: 'wrap', gap: '6px', maxHeight: '96px', overflowY: 'auto' } },
    ...otherNodes.map((other) => {
      const chk = h('input', {
        type: 'checkbox',
        checked: reqSet.has(other.id),
        onChange: (e) => {
          if (e.target.checked) reqSet.add(other.id);
          else reqSet.delete(other.id);
        },
      });
      return h(
        'label',
        { class: 'tag', style: { display: 'inline-flex', alignItems: 'center', gap: '5px', cursor: 'pointer' } },
        chk,
        other.title
      );
    })
  );

  let chosenIcon = getNodeIconName(node);
  const iconRow = h('div', { class: 'icon-chip-row' });
  const renderIconPicker = () => {
    clear(iconRow);
    for (const ic of MEDALLION_ICON_CHOICES) {
      iconRow.appendChild(
        h(
          'button',
          {
            type: 'button',
            class: `icon-chip-btn ${chosenIcon === ic ? 'active' : ''}`,
            onClick: () => {
              chosenIcon = ic;
              renderIconPicker();
            },
          },
          iconSvg(ic, 16)
        )
      );
    }
  };
  renderIconPicker();

  openModal({
    title: `${tr('Editar', 'Edit')} ${term(tr('objetivo', 'objective'), tr('hito', 'milestone'))}`,
    width: '660px',
    body: h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Título', 'Title')), inTitle),
      h(
        'div',
        { style: { display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px' } },
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Rama', 'Branch')), selBranch),
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Nivel / Fase', 'Tier / Phase')), selPhase),
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, term(tr('Categoría', 'Category'), tr('Atributo', 'Attribute'))), selAttr)
      ),
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Descripción', 'Description')), inDesc),
      h(
        'div',
        { class: 'inspector-field' },
        h(
          'div',
          { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' } },
          h('span', { class: 'inspector-label' }, tr('Checklist de subpasos', 'Sub-step checklist')),
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-sm',
              onClick: () => {
                draftSteps.push({ id: `chk-${Date.now().toString(36)}-${draftSteps.length}`, text: '', done: false });
                renderSteps();
              },
            },
            colorIcon('plus', 12, '#34D399'),
            tr('Añadir paso', 'Add step')
          )
        ),
        stepsBox
      ),
      otherNodes.length > 0
        ? h('div', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Requiere completar antes', 'Prerequisites')), reqBox)
        : null,
      h(
        'div',
        { style: { display: 'grid', gridTemplateColumns: '1fr 1.2fr auto', gap: '8px', alignItems: 'end' } },
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Wiki / Base de Apuntes', 'Wiki / Knowledge Base')), selWikiDb),
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Ficha de Wiki vinculada', 'Linked Wiki entry')), selWikiEntity),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-sm',
            onClick: () => {
              if (!selectedWikiEntity) {
                showToast(tr('Selecciona una ficha de Wiki primero.', 'Select a Wiki entry first.'), 'info');
                return;
              }
              closeModal();
              navigateToLinkedWiki({
                linked_wiki_db_id: selectedWikiDb || null,
                linked_wiki_entity_id: selectedWikiEntity,
              });
            },
          },
          colorIcon('book', 12, '#38BDF8'),
          tr('Abrir Apunte', 'Open Note')
        )
      ),
      h(
        'div',
        { style: { display: 'grid', gridTemplateColumns: '1.15fr 1fr 1fr', gap: '8px' } },
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Meta Financiera / Automática', 'Financial / Auto Goal')), selGoalKind),
        savingsGoalField,
        targetWrap,
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Etiqueta meta', 'Goal label')), inGoalLabel)
      ),
      h('div', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Ícono del medallón', 'Badge icon')), iconRow)
    ),
    footer: [
      h('button', { type: 'button', class: 'btn', onClick: () => closeModal() }, tr('Cancelar', 'Cancel')),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-primary',
          onClick: async () => {
            const title = inTitle.value.trim();
            if (!title) {
              showToast(tr('El título no puede estar vacío.', 'Title cannot be empty.'), 'error');
              return;
            }
            const nextReqs = Array.from(reqSet);
            if (wouldCreateCycleUI(activeNodes, node.id, nextReqs)) {
              showToast(tr('Esa selección de requisitos crearía un ciclo.', 'That prerequisite selection would create a cycle.'), 'error');
              return;
            }
            const cleanSteps = draftSteps
              .map((s, idx) => ({
                id: s.id || `chk-${idx + 1}`,
                text: String(s.text || '').trim(),
                done: Boolean(s.done),
              }))
              .filter((s) => s.text.length > 0);
            let nextAutoGoal = null;
            if (selGoalKind.value !== 'none') {
              if (selGoalKind.value === 'codex_count') {
                const cnt = Math.max(1, Number.parseInt(inGoalTarget.value, 10) || 10);
                nextAutoGoal = { kind: 'codex_count', target: cnt, label: inGoalLabel.value.trim() || tr('Fichas Wiki', 'Wiki Entries') };
              } else if (selGoalKind.value === 'savings_goal') {
                const g = savingsGoals.find((sg) => sg.id === selSavingsGoal.value);
                if (!g) {
                  showToast(tr('Selecciona una Meta de Ahorro o cambia el tipo de meta.', 'Select a Savings Goal or change the goal type.'), 'error');
                  return;
                }
                nextAutoGoal = {
                  kind: 'savings_goal',
                  ref_id: g.id,
                  target: Math.max(0, safeNum(g.target_cents, 0)),
                  label: inGoalLabel.value.trim() || g.title,
                };
              } else {
                const cents =
                  parseMoneyInputToCents(inGoalTarget.value) || Math.max(100, safeNum(inGoalTarget.value, 1000) * 100);
                nextAutoGoal = {
                  kind: 'treasury_balance',
                  target: cents,
                  label: inGoalLabel.value.trim() || tr('Meta de ahorro', 'Savings target'),
                };
              }
            }
            setNodeIconName(node.id, chosenIcon);
            try {
              await runWithTreeScrollPreserved(camp.id, () =>
                dispatchAction('mission.save_node', {
                  id: node.id,
                  campaign_id: camp.id,
                  title,
                  description: inDesc.value.trim(),
                  attribute: getValidAttribute(selAttr.value),
                  branch_id: selBranch.value,
                  phase_index: safeNum(selPhase.value, 0),
                  requires: nextReqs,
                  checklist: cleanSteps,
                  linked_wiki_db_id: selectedWikiEntity ? selectedWikiDb || store.activeCodex?.slug || null : null,
                  linked_wiki_entity_id: selectedWikiEntity || null,
                  auto_goal: nextAutoGoal,
                })
              );
              closeModal();
              showToast(tr('Objetivo actualizado.', 'Objective updated.'), 'success', 1800);
            } catch (err) {
              showToast(err.message, 'error');
            }
          },
        },
        tr('Guardar cambios', 'Save changes')
      ),
    ],
  });
}

function buildSlimMedallion(progressRatio, iconName, branchColor, state) {
  const r = 15;
  const circ = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(1, Number.isFinite(progressRatio) ? progressRatio : 0));
  const offset = circ * (1 - clamped);
  const strokeColor =
    state === 'COMPLETED'
      ? '#34D399'
      : state === 'INVESTIGATING'
        ? '#FBBF24'
        : state === 'ACTIVE'
          ? branchColor || '#38BDF8'
          : '#64748B';
  const iconColor = state === 'LOCKED' ? 'var(--text-secondary, #94A3B8)' : strokeColor;

  const ringSvg = svg(
    'svg',
    {
      class: 'tree-node-medallion-ring',
      viewBox: '0 0 38 38',
      width: '38',
      height: '38',
      'aria-hidden': 'true',
    },
    svg('circle', {
      cx: '19',
      cy: '19',
      r: String(r),
      fill: 'none',
      stroke: 'var(--border-subtle)',
      'stroke-width': '2.5',
    }),
    svg('circle', {
      cx: '19',
      cy: '19',
      r: String(r),
      fill: 'none',
      stroke: strokeColor,
      'stroke-width': '2.5',
      'stroke-linecap': 'round',
      'stroke-dasharray': circ.toFixed(2),
      'stroke-dashoffset': offset.toFixed(2),
      transform: 'rotate(-90 19 19)',
    })
  );

  return h(
    'div',
    {
      class: 'tree-node-medallion',
      style: { color: iconColor },
    },
    ringSvg,
    h('span', { class: 'tree-node-medallion-icon' }, iconSvg(iconName, 15))
  );
}

function positionPopoverNearAnchor(popEl, anchorEl) {
  if (!popEl || !anchorEl || !anchorEl.isConnected) return;
  const vw = Math.max(320, window.innerWidth || 1024);
  const vh = Math.max(320, window.innerHeight || 720);
  const rect = anchorEl.getBoundingClientRect();
  const popRect = popEl.getBoundingClientRect();
  const popW = Math.min(vw - 24, Math.max(300, popRect.width || 340));
  const popH = Math.min(vh - 24, Math.max(180, popRect.height || 340));

  let left = rect.right + 12;
  if (left + popW > vw - 12) {
    left = rect.left - popW - 12;
  }
  if (left < 12) {
    left = Math.max(12, Math.min(vw - popW - 12, rect.left + (rect.width - popW) / 2));
  }
  left = Math.max(12, Math.min(vw - popW - 12, left));

  let top = rect.top - 8;
  if (top + popH > vh - 12) {
    top = vh - popH - 12;
  }
  top = Math.max(12, top);

  if (Number.isFinite(left) && Number.isFinite(top)) {
    popEl.style.left = `${Math.round(left)}px`;
    popEl.style.top = `${Math.round(top)}px`;
  }
}

export function renderMissionsModule(container, params = {}) {
  const prevCampId = _mountedTree?.campId || getActiveCampaign(params?.campaignId)?.id;
  if (prevCampId) {
    saveScrollSnapshotForCampaign(prevCampId);
  }

  _activeContainer = container;
  _activeParamsRef = params;

  const camp = getActiveCampaign(params?.campaignId);
  if (!camp) {
    if (typeof _cleanupTreeListeners === 'function') {
      _cleanupTreeListeners();
      _cleanupTreeListeners = null;
    }
    _mountedTree = null;
    closeActiveBgPopover();
    stopTreeBgAnimation();
    closeActivePopover(false);
    clear(container);
    container.appendChild(
      h(
        'div',
        { class: 'editorial-scroll' },
        h(
          'div',
          {
            class: 'visual-section-card',
            style: { maxWidth: '480px', margin: '40px auto', alignItems: 'center', textAlign: 'center' },
          },
          h('h2', { style: { margin: '0' } }, tr('Sin árbol de progreso activo', 'No active goal tree')),
          h(
            'div',
            { style: { display: 'flex', gap: '8px' } },
            h(
              'button',
              { type: 'button', class: 'btn btn-primary', onClick: () => openCampaignModal('create') },
              colorIcon('plus', 13, '#34D399'),
              tr('Crear árbol', 'Create tree')
            ),
            h(
              'button',
              { type: 'button', class: 'btn', onClick: () => openTreeTemplatesModal() },
              tr('Cargar Plantilla', 'Load Template')
            )
          )
        )
      )
    );
    return;
  }

  const canReuseShell = Boolean(
    _mountedTree &&
      _mountedTree.container === container &&
      _mountedTree.campId === camp.id &&
      _mountedTree.shell &&
      _mountedTree.shell.isConnected
  );

  if (!canReuseShell) {
    if (typeof _cleanupTreeListeners === 'function') {
      _cleanupTreeListeners();
      _cleanupTreeListeners = null;
    }
    _mountedTree = null;
    closeActiveBgPopover();
    stopTreeBgAnimation();
    closeActivePopover(false);
    clear(container);
    if (prevCampId && prevCampId !== camp.id) {
      _skipTreeEntranceAnim = false;
    }
  } else {
    _skipTreeEntranceAnim = true;
    closeActiveBgPopover();
  }

  if (params && typeof params === 'object') {
    params.campaignId = camp.id;
  }

  if (params?.nodeId && params.nodeId !== _lastHandledParamNodeId) {
    _lastHandledParamNodeId = params.nodeId;
    store.selectedMissionNodeId = params.nodeId;
    _pendingFocusNodeId = params.nodeId;
    _openPopoverNodeId = params.nodeId;
  }

  const pro = isProMode();
  const activeNodes = (camp.nodes || []).filter((n) => !n.deleted_at);
  const byId = new Map(activeNodes.map((n) => [n.id, n]));
  const depths = computeNodeDepths(activeNodes);
  const phases = getCampaignPhases(camp);
  const branches = getCampaignBranches(camp);

  const allCamps = (store.commandState?.campaigns?.items || []).filter((c) => !c.deleted_at);

  const campSelect = h(
    'select',
    {
      class: 'select tree-campaign-select',
      'aria-label': tr('Seleccionar árbol', 'Select goal tree'),
      onChange: async (e) => {
        const nextId = String(e.target.value || '').trim();
        if (!nextId) return;
        closeActivePopover(true);
        closeActiveBgPopover();
        _selectedPhaseIdx = -1;
        _treeSearchQuery = '';
        _skipTreeEntranceAnim = false;
        if (params && typeof params === 'object') {
          params.campaignId = nextId;
        }
        if (store.commandState?.campaigns) {
          store.commandState.campaigns.active_campaign_id = nextId;
        }
        renderMissionsModule(container, params);
        try {
          await dispatchAction('campaign.action', { op: 'select', id: nextId }, { recordUndo: false });
        } catch (err) {
          showToast(err.message || tr('No se pudo cambiar el árbol activo.', 'Could not switch active tree.'), 'error');
        }
      },
    },
    ...allCamps.map((c) => h('option', { value: c.id, selected: c.id === camp.id }, c.name))
  );

  const getNodePhaseIdx = (n) => (Number.isInteger(n.phase_index) ? Math.max(0, n.phase_index) : depths.get(n.id) ?? 0);

  const phaseButtons = [
    h(
      'button',
      {
        type: 'button',
        class: `era-pill-btn ${_selectedPhaseIdx === -1 ? 'active' : ''}`,
        onClick: () => {
          _selectedPhaseIdx = -1;
          _skipTreeEntranceAnim = true;
          closeActivePopover(true);
          renderMissionsModule(container, params);
        },
      },
      h('span', { class: 'eu-roman-badge' }, '✦'),
      h('span', null, tr('Todas', 'All')),
      h(
        'span',
        { class: 'era-pill-pct' },
        `${activeNodes.length > 0 ? Math.round((activeNodes.filter((n) => n.completed).length / activeNodes.length) * 100) : 0}%`
      )
    ),
    ...phases.map((phaseName, pIdx) => {
      const pNodes = activeNodes.filter((n) => getNodePhaseIdx(n) === pIdx);
      const pDone = pNodes.filter((n) => n.completed).length;
      const pct = pNodes.length > 0 ? Math.round((pDone / pNodes.length) * 100) : 0;
      const isActive = _selectedPhaseIdx === pIdx;
      return h(
        'button',
        {
          type: 'button',
          class: `era-pill-btn ${isActive ? 'active' : ''}`,
          title: phaseName,
          onClick: () => {
            _selectedPhaseIdx = pIdx;
            _skipTreeEntranceAnim = true;
            closeActivePopover(true);
            renderMissionsModule(container, params);
          },
        },
        h('span', { class: 'eu-roman-badge' }, ROMAN_NUMERALS[pIdx] || String(pIdx + 1)),
        h('span', null, phaseName.replace(/^(Fase|Phase)\s+[IVX]+:\s*/i, '')),
        h('span', { class: 'era-pill-pct' }, `${pct}%`)
      );
    }),
  ];

  const bgLayer = canReuseShell ? _mountedTree.bgLayer : h('div', { class: 'tree-bg-layer', 'aria-hidden': 'true' });
  const bgCtrl = canReuseShell ? _mountedTree.bgCtrl : createTreeBackgroundController(bgLayer, camp);
  if (canReuseShell) {
    const nextBgCfg = getCampaignBgConfig(camp);
    bgCtrl.updateVisual(nextBgCfg.bgStyle, nextBgCfg.bgImagePath, nextBgCfg.bgOpacity);
  }

  const persistTreeBg = async (nextStyle, nextImagePath, nextOpacity, keepPopoverOpen = true) => {
    const cleanStyle =
      nextStyle === 'topography' || nextStyle === 'custom_image' ? nextStyle : 'aurora';
    const cleanPath = typeof nextImagePath === 'string' ? nextImagePath.trim() : '';
    const cleanOpacity = Number.isFinite(Number(nextOpacity))
      ? Math.max(0.05, Math.min(0.5, Number(nextOpacity)))
      : 0.22;
    camp.bg_style = cleanStyle;
    camp.bg_image_path = cleanPath;
    camp.bg_opacity = cleanOpacity;
    bgCtrl.updateVisual(cleanStyle, cleanPath, cleanOpacity);
    _reopenBgPopoverForCampId = keepPopoverOpen ? camp.id : null;
    try {
      await runWithTreeScrollPreserved(camp.id, () =>
        dispatchAction(
          'campaign.action',
          {
            op: 'set_theme',
            id: camp.id,
            bg_style: cleanStyle,
            bg_image_path: cleanPath,
            bg_opacity: cleanOpacity,
          },
          { recordUndo: false }
        )
      );
    } catch (err) {
      _reopenBgPopoverForCampId = null;
      showToast(err.message || tr('No se pudo guardar el fondo del árbol.', 'Could not save tree background.'), 'error');
    }
  };

  let bgBtn = null;
  const openTreeBgPopover = (anchorBtn) => {
    closeActivePopover(true);
    closeActiveBgPopover();
    const cur = bgCtrl.getConfig();
    let draftStyle = cur.bgStyle;
    let draftPath = cur.bgImagePath;
    let draftOpacity = cur.bgOpacity;

    const pctLabel = h('span', { class: 'mono', style: { fontSize: '11px', color: 'var(--text-secondary)' } }, `${Math.round(draftOpacity * 100)}%`);
    const opacityInput = h('input', {
      type: 'range',
      min: '0.05',
      max: '0.50',
      step: '0.01',
      value: String(draftOpacity),
      style: { width: '100%' },
    });
    opacityInput.addEventListener('input', () => {
      const val = Math.max(0.05, Math.min(0.5, Number(opacityInput.value) || 0.22));
      draftOpacity = val;
      pctLabel.textContent = `${Math.round(val * 100)}%`;
      bgCtrl.updateVisual(draftStyle, draftPath, draftOpacity);
    });
    opacityInput.addEventListener('change', () => {
      const val = Math.max(0.05, Math.min(0.5, Number(opacityInput.value) || 0.22));
      draftOpacity = val;
      persistTreeBg(draftStyle, draftPath, draftOpacity, true);
    });

    const customImgInfo = h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-sm',
            onClick: async () => {
              try {
                const res = await callPickAndSaveMedia('tree_bg');
                if (!res || res.cancelled || !res.rel_path) return;
                draftStyle = 'custom_image';
                draftPath = res.rel_path;
                await persistTreeBg(draftStyle, draftPath, draftOpacity, true);
            showToast(tr('Imagen de fondo aplicada.', 'Background image applied.'), 'success', 1800);
          } catch (err) {
            showToast(err.message || tr('No se pudo cargar la imagen.', 'Could not load image.'), 'error');
          }
        },
      },
      colorIcon('image', 13, '#2DD4BF'),
      draftPath ? tr('Cambiar imagen…', 'Change image…') : tr('Elegir imagen / GIF…', 'Choose image / GIF…')
    ),
    draftPath
      ? h(
          'button',
          {
            type: 'button',
            class: 'btn btn-ghost btn-sm',
            onClick: async () => {
              draftPath = '';
              draftStyle = 'aurora';
              await persistTreeBg(draftStyle, '', draftOpacity, true);
            },
          },
          tr('Quitar', 'Remove')
        )
      : null
  ),
  draftPath
    ? h(
        'div',
        { class: 'sub-hint', style: { fontSize: '11px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, title: draftPath },
        draftPath.replace(/^data\/media\//, '')
      )
    : h('div', { class: 'sub-hint', style: { fontSize: '11px' } }, tr('Selecciona una imagen local (PNG/JPG/WebP/GIF).', 'Select a local image (PNG/JPG/WebP/GIF).'))
);

    const styleButtonsWrap = h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '6px' } });
    const renderStyleBtns = () => {
      clear(styleButtonsWrap);
      for (const opt of TREE_BG_STYLES) {
        styleButtonsWrap.appendChild(
          h(
            'button',
            {
              type: 'button',
              class: `btn btn-sm ${draftStyle === opt.id ? 'btn-primary' : ''}`,
              style: { justifyContent: 'center', padding: '0 6px', fontSize: '11.5px' },
              onClick: async () => {
                draftStyle = opt.id;
                renderStyleBtns();
                customImgInfo.style.display = draftStyle === 'custom_image' ? 'flex' : 'none';
                await persistTreeBg(draftStyle, draftPath, draftOpacity, true);
              },
            },
            isEn() && opt.labelEn ? opt.labelEn : opt.label
          )
        );
      }
    };
    renderStyleBtns();
    customImgInfo.style.display = draftStyle === 'custom_image' ? 'flex' : 'none';

    const bgPopEl = h(
      'div',
      { class: 'tree-bg-popover', role: 'dialog', 'aria-label': tr('Fondo del árbol', 'Tree background') },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' } },
        h('strong', { style: { fontSize: '12.5px', color: 'var(--text-primary)' } }, tr('Fondo del Árbol', 'Tree Background')),
        h(
          'button',
          {
            type: 'button',
            class: 'tree-popover-close',
            'aria-label': tr('Cerrar selector de fondo', 'Close background picker'),
            onClick: () => {
              _reopenBgPopoverForCampId = null;
              closeActiveBgPopover();
            },
          },
          '✕'
        )
      ),
      styleButtonsWrap,
      customImgInfo,
      h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: '4px' } },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between' } },
          h('span', { class: 'inspector-label' }, tr('Opacidad', 'Opacity')),
          pctLabel
        ),
        opacityInput
      )
    );

    document.body.appendChild(bgPopEl);
    _activeBgPopoverEl = bgPopEl;

    const positionBgPop = () => {
      if (!bgPopEl.isConnected || !anchorBtn || !anchorBtn.isConnected) return;
      const r = anchorBtn.getBoundingClientRect();
      const vw = Math.max(320, window.innerWidth || 1024);
      const vh = Math.max(320, window.innerHeight || 720);
      const popW = Math.min(vw - 24, bgPopEl.offsetWidth || 300);
      const popH = Math.min(vh - 24, bgPopEl.offsetHeight || 200);
      const left = Math.max(12, Math.min(vw - popW - 12, r.right - popW));
      const top = Math.max(12, Math.min(vh - popH - 12, r.bottom + 8));
      if (Number.isFinite(left) && Number.isFinite(top)) {
        bgPopEl.style.left = `${Math.round(left)}px`;
        bgPopEl.style.top = `${Math.round(top)}px`;
      }
    };
    positionBgPop();
    window.requestAnimationFrame(positionBgPop);

    const onKey = (ev) => {
      if (ev.key === 'Escape') {
        _reopenBgPopoverForCampId = null;
        closeActiveBgPopover();
      }
    };
    const onMouseDown = (ev) => {
      if (bgPopEl.contains(ev.target)) return;
      if (anchorBtn && anchorBtn.contains(ev.target)) return;
      _reopenBgPopoverForCampId = null;
      closeActiveBgPopover();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onMouseDown);
    _cleanupBgPopoverListeners = () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onMouseDown);
    };
  };

  bgBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-ghost btn-sm tree-bg-btn',
      title: tr('Configurar fondo del árbol (Aurora, Topografía o Imagen)', 'Configure tree background (Aurora, Topography, or Image)'),
      onClick: (ev) => {
        ev.stopPropagation();
        if (_activeBgPopoverEl && _activeBgPopoverEl.isConnected) {
          _reopenBgPopoverForCampId = null;
          closeActiveBgPopover();
        } else {
          openTreeBgPopover(bgBtn);
        }
      },
    },
    colorIcon('image', 13, '#2DD4BF'),
    tr('Fondo', 'Background')
  );

  let currentZoom = clampTreeZoom(_zoomStateByCampaign.get(camp.id) ?? 1);
  let applyZoomHandler = (val) => _mountedTree?.ctx?.setTreeZoom?.(val, null);

  const zoomOutBtn = h(
    'button',
    {
      type: 'button',
      class: 'tree-zoom-btn',
      title: tr('Alejar (Ctrl + Rueda)', 'Zoom out (Ctrl + Wheel)'),
      'aria-label': tr('Alejar árbol', 'Zoom out tree'),
      disabled: currentZoom <= TREE_ZOOM_MIN + 0.001,
      onClick: () => applyZoomHandler && applyZoomHandler(currentZoom - TREE_ZOOM_STEP),
    },
    '−'
  );
  const zoomResetBtn = h(
    'button',
    {
      type: 'button',
      class: 'tree-zoom-reset',
      title: tr('Restablecer zoom al 100%', 'Reset zoom to 100%'),
      'aria-label': tr('Restablecer zoom', 'Reset zoom'),
      onClick: () => applyZoomHandler && applyZoomHandler(1),
    },
    `${Math.round(currentZoom * 100)}%`
  );
  const zoomInBtn = h(
    'button',
    {
      type: 'button',
      class: 'tree-zoom-btn',
      title: tr('Acercar (Ctrl + Rueda)', 'Zoom in (Ctrl + Wheel)'),
      'aria-label': tr('Acercar árbol', 'Zoom in tree'),
      disabled: currentZoom >= TREE_ZOOM_MAX - 0.001,
      onClick: () => applyZoomHandler && applyZoomHandler(currentZoom + TREE_ZOOM_STEP),
    },
    '+'
  );
  const zoomPill = h(
    'div',
    { class: 'tree-zoom-pill', role: 'group', 'aria-label': tr('Zoom del árbol', 'Tree zoom') },
    zoomOutBtn,
    zoomResetBtn,
    zoomInBtn
  );

  const searchInput = h('input', {
    type: 'search',
    class: 'input tree-search-input',
    placeholder: term(tr('Buscar objetivo…', 'Search objective…'), tr('Buscar hito…', 'Search milestone…')),
    value: _treeSearchQuery,
  });
  searchInput.addEventListener('input', () => {
    _treeSearchQuery = searchInput.value;
    _skipTreeEntranceAnim = true;
    _searchRestoreCaret = {
      start: searchInput.selectionStart ?? _treeSearchQuery.length,
      end: searchInput.selectionEnd ?? _treeSearchQuery.length,
    };
    renderMissionsModule(container, params);
  });

  const reorderBtn = h(
    'button',
    {
      type: 'button',
      class: `btn btn-sm tree-reorder-btn${_isReorderingTree ? ' is-reordering' : ''}`,
      title: tr('Reordenar topológicamente ramas, filas y flechas sin cruces', 'Topologically reorder branches, tiers, and connectors cleanly'),
      disabled: _isReorderingTree || activeNodes.length === 0,
      onClick: async (ev) => {
        ev.stopPropagation();
        if (_isReorderingTree) return;
        if (activeNodes.length === 0) {
          showToast(tr('No hay objetivos en este árbol para reordenar.', 'No objectives in this tree to reorder.'), 'info', 1800);
          return;
        }
        _isReorderingTree = true;
        _skipTreeEntranceAnim = true;
        reorderBtn.disabled = true;
        reorderBtn.classList.add('is-reordering');
        closeActivePopover(true);
        closeActiveBgPopover();

        try {
          const { updates, nextPhases, phasesChanged } = computeSmartTreeReorderPlan(camp);

          _selectedPhaseIdx = -1;
          _treeSearchQuery = '';
          _zoomStateByCampaign.set(camp.id, 1);
          _scrollStateByCampaign.set(camp.id, { scrollTop: 0, scrollLeft: 0 });
          _lastAnimatedTreeKey = '';
          _lastAnimatedStructuralKey = '';
          if (_activeScrollCanvas && _activeScrollCanvas.isConnected) {
            _activeScrollCanvas.scrollLeft = 0;
            _activeScrollCanvas.scrollTop = 0;
          }

          const payload = {
            op: 'reorder',
            id: camp.id,
            updates,
            pan_x: 0,
            pan_y: 0,
            zoom: 1,
          };
          if (phasesChanged) {
            payload.phases = nextPhases;
          }

          await dispatchAction('campaign.action', payload);

          _zoomStateByCampaign.set(camp.id, 1);
          _scrollStateByCampaign.set(camp.id, { scrollTop: 0, scrollLeft: 0 });
          window.requestAnimationFrame(() => {
            if (_activeScrollCanvas && _activeScrollCanvas.isConnected) {
              _activeScrollCanvas.scrollLeft = 0;
              _activeScrollCanvas.scrollTop = 0;
            }
          });

          showToast(tr('Árbol reordenado correctamente', 'Goal tree reordered cleanly'), 'success', 2200);
        } catch (err) {
          showToast(err.message || tr('No se pudo reordenar el árbol.', 'Could not reorder goal tree.'), 'error');
        } finally {
          _isReorderingTree = false;
          if (reorderBtn.isConnected) {
            reorderBtn.disabled = activeNodes.length === 0;
            reorderBtn.classList.remove('is-reordering');
          }
        }
      },
    },
    colorIcon('shuffle', 13, '#38BDF8'),
    tr('Reordenar', 'Reorder')
  );

  const isHorizontal = camp.tree_orientation === 'horizontal';
  const orientationBtn = h(
    'button',
    {
      type: 'button',
      class: `btn btn-ghost btn-sm${isHorizontal ? ' active' : ''}`,
      title: isHorizontal
        ? tr('Cambiar mapa a vista Vertical (arriba → abajo)', 'Switch map to Vertical view (top → bottom)')
        : tr('Cambiar mapa a vista Horizontal (izquierda → derecha)', 'Switch map to Horizontal view (left → right)'),
      onClick: async () => {
        const nextOrient = isHorizontal ? 'vertical' : 'horizontal';
        camp.tree_orientation = nextOrient;
        _skipTreeEntranceAnim = true;
        try {
          await runWithTreeScrollPreserved(camp.id, () =>
            dispatchAction(
              'campaign.action',
              { op: 'set_theme', id: camp.id, tree_orientation: nextOrient },
              { recordUndo: false }
            )
          );
          showToast(
            nextOrient === 'horizontal'
              ? tr('Mapa en orientación Horizontal.', 'Map switched to Horizontal layout.')
              : tr('Mapa en orientación Vertical.', 'Map switched to Vertical layout.'),
            'info',
            1500
          );
        } catch (err) {
          showToast(err.message || tr('No se pudo cambiar la orientación.', 'Could not switch orientation.'), 'error');
        }
      },
    },
    colorIcon('sliders', 13, '#A78BFA'),
    isHorizontal ? tr('Horizontal', 'Horizontal') : tr('Vertical', 'Vertical')
  );

  const treeHelpBtn = buildHelpQBtn(
    tr('¿Cómo armar tu Árbol de Objetivos?', 'How to build your Goal Tree'),
    [
      tr(
        'Piensa en el árbol como los pasos de una meta grande (ejemplo: "Aprender inglés" o "Lanzar mi proyecto"): arriba van los pasos iniciales y abajo los objetivos que desbloquean.',
        'Think of the tree as stepping stones toward a big goal (e.g. "Learn English" or "Launch my project"): start with first steps and connect what they unlock next.'
      ),
      tr(
        '1. Cómo crear y conectar: toca "+ Nuevo objetivo" para añadir una tarjeta, o presiona "+" abajo de una tarjeta para crear un paso siguiente conectado con flecha.',
        '1. Create & connect: click "+ New goal" to add a card, or click the "+" button under any card to branch into the next connected step.'
      ),
      tr(
        '2. Cambiar colores de ramas: abre una tarjeta y elige un color propio para marcar una sub-rama nueva (ej. azul); todas las flechas hacia abajo (B → C) toman ese color.',
        '2. Recolor branches: open a card and pick a color to highlight a new sub-branch (e.g. blue); outgoing arrows downward (B → C) follow that color.'
      ),
      tr(
        '3. Avanzar fácil: marca las casillas de pasos directamente sobre cada tarjeta sin tener que abrir ventanas extra.',
        '3. Quick progress: tick checklist steps right inside each card without opening extra popups.'
      ),
    ],
    tr('Ayuda sobre el Árbol de Objetivos', 'Help with Goal Tree')
  );

  const topbar = h(
    'header',
    { class: 'tree-topbar' },
    h(
      'div',
      { class: 'tree-topbar-left' },
      campSelect,
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-ghost btn-icon btn-sm',
          title: tr('Renombrar árbol', 'Rename tree'),
          onClick: () => openCampaignModal('rename', camp),
        },
        colorIcon('edit', 13, '#38BDF8')
      ),
      allCamps.length > 1
        ? h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost btn-icon btn-sm',
              title: tr('Eliminar árbol', 'Delete tree'),
              onClick: () => openDeleteCampaignModal(camp),
            },
            colorIcon('trash', 13, '#F87171')
          )
        : null,
      h('span', { class: 'tree-topbar-sep', 'aria-hidden': 'true' }),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-ghost btn-sm',
          title: tr('Crear nuevo árbol', 'Create new tree'),
          onClick: () => openCampaignModal('create'),
        },
        colorIcon('plus', 12, '#34D399'),
        tr('Árbol', 'Tree')
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-ghost btn-sm',
          title: tr('Añadir columna de rama', 'Add branch column'),
          onClick: () => openNewBranchModal(camp),
        },
        colorIcon('plus', 12, '#38BDF8'),
        tr('Rama', 'Branch')
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-ghost btn-sm',
          title: tr('Editar fases / niveles', 'Edit phases / tiers'),
          onClick: () => openPhasesEditorModal(camp),
        },
        colorIcon('layers', 12, '#A78BFA'),
        tr('Fases', 'Phases')
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-ghost btn-sm',
          title: tr('Cargar plantilla de árbol', 'Load tree template'),
          onClick: () => openTreeTemplatesModal(),
        },
        colorIcon('scroll', 12, '#FBBF24'),
        tr('Plantillas', 'Templates')
      )
    ),
    h('div', { class: 'tree-era-pills' }, ...phaseButtons),
    h('div', { class: 'tree-topbar-right' }, treeHelpBtn, orientationBtn, reorderBtn, zoomPill, bgBtn, searchInput)
  );

  // Filtrar nodos visibles
  const q = _treeSearchQuery.trim().toLowerCase();
  const branchIdSet = new Set(branches.map((b) => b.id));
  const fallbackBranchId = branches[0]?.id || 'strategy';

  const getNodeBranchId = (node) => {
    if (node.branch_id && branchIdSet.has(node.branch_id)) return node.branch_id;
    if (node.attribute && branchIdSet.has(node.attribute)) return node.attribute;
    return fallbackBranchId;
  };

  const visibleNodes = activeNodes.filter((node) => {
    const pIdx = getNodePhaseIdx(node);
    const matchPhase = _selectedPhaseIdx === -1 || pIdx === _selectedPhaseIdx;
    const matchQuery =
      !q ||
      (node.title || '').toLowerCase().includes(q) ||
      (node.description || '').toLowerCase().includes(q);
    return matchPhase && matchQuery;
  });
  const visibleById = new Map(visibleNodes.map((n) => [n.id, n]));

  // Fila jerárquica determinística (Row I = tier 0, respetando phase_index + precedencia padre -> hijo)
  const tierMemo = new Map();
  const tierVisiting = new Set();
  function computeRowTier(node) {
    if (tierMemo.has(node.id)) return tierMemo.get(node.id);
    if (tierVisiting.has(node.id)) return getNodePhaseIdx(node);
    tierVisiting.add(node.id);
    const explicitIdx = Number.isInteger(node.phase_index) ? Math.max(0, node.phase_index) : 0;
    let tier = explicitIdx;
    for (const rid of node.requires || []) {
      const pNode = visibleById.get(rid);
      if (pNode) {
        const pExplicit = Number.isInteger(pNode.phase_index) ? Math.max(0, pNode.phase_index) : 0;
        if (pExplicit > explicitIdx) continue;
        tier = Math.max(tier, computeRowTier(pNode) + 1);
      }
    }
    tierVisiting.delete(node.id);
    tierMemo.set(node.id, tier);
    return tier;
  }
  for (const n of visibleNodes) {
    computeRowTier(n);
  }

  const branchMap = new Map(branches.map((b) => [b.id, []]));
  for (const n of visibleNodes) {
    branchMap.get(getNodeBranchId(n)).push(n);
  }

  const visibleBranches = branches.filter((b) => {
    if ((branchMap.get(b.id) || []).length > 0) return true;
    if (Array.isArray(camp.branches) && camp.branches.length > 0) return true;
    return activeNodes.length === 0 && (b.id === 'intellect' || b.id === 'strategy' || b.id === 'finance');
  });
  const activeBranches = visibleBranches.length > 0 ? visibleBranches : branches.slice(0, 3);
  const branchColorById = new Map(
    branches.map((b) => [b.id, normalizeBranchHexColor(b.color, '#38BDF8')])
  );

  // Utilidad secundaria: Cinta compacta "Balance por Rama" en cabecera del árbol (arrastrable para intercambiar posición)
  let _draggingBranchId = null;
  const swapBranchOrder = async (srcId, tgtId) => {
    if (!srcId || !tgtId || srcId === tgtId) return;
    const baseList =
      Array.isArray(camp.branches) && camp.branches.length > 0 ? [...branches] : [...activeBranches];
    const srcIdx = baseList.findIndex((x) => x.id === srcId);
    const tgtIdx = baseList.findIndex((x) => x.id === tgtId);
    if (srcIdx < 0 || tgtIdx < 0) return;
    const nextList = [...baseList];
    const tmp = nextList[srcIdx];
    nextList[srcIdx] = nextList[tgtIdx];
    nextList[tgtIdx] = tmp;
    try {
      await runWithTreeScrollPreserved(camp.id, () =>
        dispatchAction('campaign.action', {
          op: 'rename',
          id: camp.id,
          name: camp.name || tr('Mapa', 'Map'),
          description: camp.description || '',
          branches: nextList.map((x) => ({
            id: x.id,
            name: x.name,
            color: normalizeBranchHexColor(x.color, '#38BDF8'),
            icon: x.icon || 'compass',
          })),
        })
      );
      showToast(tr('Posición de ramas intercambiada.', 'Branch positions swapped.'), 'success', 1600);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const attachBranchDragSwap = (el, branchId, targetHighlightEl = el) => {
    el.setAttribute('draggable', 'true');
    el.addEventListener('dragstart', (ev) => {
      _draggingBranchId = branchId;
      el.classList.add('is-dragging');
      if (ev.dataTransfer) {
        ev.dataTransfer.effectAllowed = 'move';
        try {
          ev.dataTransfer.setData('text/plain', branchId);
        } catch {
          /* noop */
        }
      }
    });
    el.addEventListener('dragover', (ev) => {
      const src = _draggingBranchId || ev.dataTransfer?.getData('text/plain');
      if (!src || src === branchId) return;
      ev.preventDefault();
      if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'move';
      targetHighlightEl.classList.add('is-drag-over');
    });
    el.addEventListener('dragleave', () => {
      targetHighlightEl.classList.remove('is-drag-over');
    });
    el.addEventListener('drop', (ev) => {
      targetHighlightEl.classList.remove('is-drag-over');
      const src = _draggingBranchId || ev.dataTransfer?.getData('text/plain');
      _draggingBranchId = null;
      el.classList.remove('is-dragging');
      if (!src || src === branchId) return;
      ev.preventDefault();
      ev.stopPropagation();
      swapBranchOrder(src, branchId);
    });
    el.addEventListener('dragend', () => {
      _draggingBranchId = null;
      el.classList.remove('is-dragging');
      targetHighlightEl.classList.remove('is-drag-over');
    });
  };

  const totalVisibleDone = visibleNodes.filter((n) => n.completed).length;
  const totalVisiblePct = visibleNodes.length > 0 ? Math.round((totalVisibleDone / visibleNodes.length) * 100) : 0;
  const balanceStrip = h(
    'div',
    { class: 'tree-branch-balance-strip', role: 'region', 'aria-label': tr('Balance por Rama', 'Branch Balance') },
    h(
      'div',
      { class: 'tree-balance-chips' },
      ...activeBranches.map((b) => {
        const bList = branchMap.get(b.id) || [];
        const bDone = bList.filter((n) => n.completed).length;
        const bPct = bList.length > 0 ? Math.round((bDone / bList.length) * 100) : 0;
        const bColor = branchColorById.get(b.id) || '#38BDF8';
        const chip = h(
          'button',
          {
            type: 'button',
            class: 'tree-balance-chip',
            dataset: { branchId: b.id },
            title: tr(`Clic para ir a ${b.name} · Arrastrá sobre otra rama para intercambiar posición`, `Click to jump to ${b.name} · Drag onto another branch to swap position`),
            onClick: () => {
              const targetCol = rowIGrid.querySelector(`.tree-branch-col[data-branch-id="${CSS.escape(b.id)}"]`);
              if (targetCol && scrollCanvas) {
                const canvasRect = scrollCanvas.getBoundingClientRect();
                const colRect = targetCol.getBoundingClientRect();
                const nextLeft = scrollCanvas.scrollLeft + (colRect.left - canvasRect.left) - 20;
                scrollCanvas.scrollTo({ left: Math.max(0, nextLeft), behavior: 'smooth' });
              }
            },
          },
          h(
            'div',
            { class: 'tree-balance-chip-top' },
            h(
              'span',
              { class: 'tree-balance-chip-name' },
              h('span', { class: 'tree-balance-dot', style: { background: bColor } }),
              b.name
            ),
            h('span', { class: 'tree-balance-chip-pct mono' }, `${bDone}/${bList.length} · ${bPct}%`)
          ),
          h(
            'div',
            { class: 'tree-balance-bar-track' },
            h('div', {
              class: 'tree-balance-bar-fill',
              style: { width: `${bList.length > 0 ? Math.max(4, bPct) : 0}%`, background: bColor },
            })
          )
        );
        chip.style.setProperty('--branch-chip-color', bColor);
        attachBranchDragSwap(chip, b.id, chip);
        return chip;
      })
    ),
    h(
      'span',
      { class: 'tree-balance-summary-pill mono' },
      `${tr('Balance:', 'Progress:')} ${totalVisibleDone}/${visibleNodes.length} (${totalVisiblePct}%)`
    )
  );

  const occupiedTiersSet = new Set();
  for (const n of visibleNodes) {
    occupiedTiersSet.add(computeRowTier(n));
  }
  const activeRowTiers = [...occupiedTiersSet].sort((a, b) => a - b);
  if (activeRowTiers.length === 0) activeRowTiers.push(0);

  const cellNodesMap = new Map();
  for (const b of activeBranches) {
    const bNodes = branchMap.get(b.id) || [];
    const byTier = new Map();
    for (const n of bNodes) {
      const t = computeRowTier(n);
      if (!byTier.has(t)) byTier.set(t, []);
      byTier.get(t).push(n);
    }
    for (const [t, arr] of byTier.entries()) {
      arr.sort((a, b2) => {
        const ordA = Number.isInteger(a.order)
          ? a.order
          : Number.isFinite(Number(a.order))
            ? Number(a.order)
            : Number.MAX_SAFE_INTEGER;
        const ordB = Number.isInteger(b2.order)
          ? b2.order
          : Number.isFinite(Number(b2.order))
            ? Number(b2.order)
            : Number.MAX_SAFE_INTEGER;
        return (
          ordA - ordB ||
          safeNum(a.x, 0) - safeNum(b2.x, 0) ||
          String(a.created_at || '').localeCompare(String(b2.created_at || '')) ||
          String(a.id).localeCompare(String(b2.id))
        );
      });
      cellNodesMap.set(`${b.id}::${t}`, arr);
    }
  }

  const animKey = `${camp.id}::${_selectedPhaseIdx}`;
  const structuralSig = visibleNodes.map((n) => n.id).sort().join(',');
  const structuralKey = `${animKey}::${structuralSig}`;
  const shouldStaggerNodes =
    !canReuseShell &&
    !_skipTreeEntranceAnim &&
    !_treeSearchQuery &&
    _lastAnimatedTreeKey !== animKey &&
    _lastAnimatedStructuralKey !== structuralKey;
  _lastAnimatedTreeKey = animKey;
  if (!_treeSearchQuery) {
    _lastAnimatedStructuralKey = structuralKey;
  }
  let pendingConnectorAnim = shouldStaggerNodes;
  let cardStaggerIdx = 0;

  const svgLayer = canReuseShell
    ? _mountedTree.svgLayer
    : svg('svg', {
        class: 'tree-connections-layer',
        'aria-hidden': 'true',
      });

  const rowIGrid = canReuseShell
    ? _mountedTree.rowIGrid
    : h('div', {
        class: `tree-row-i-grid${isHorizontal ? ' is-horizontal' : ''}`,
        style: { padding: '8px 34px 18px 34px' },
      });
  if (canReuseShell) {
    clear(rowIGrid);
  }
  rowIGrid.classList.toggle('is-horizontal', isHorizontal);
  const stageEl = canReuseShell ? _mountedTree.stageEl : h('div', { class: 'tree-stage' }, svgLayer, rowIGrid);
  stageEl.classList.toggle('is-horizontal', isHorizontal);
  const stageZoomWrap = canReuseShell ? _mountedTree.stageZoomWrap : h('div', { class: 'tree-stage-zoom-wrap' }, stageEl);
  const scrollCanvas = canReuseShell
    ? _mountedTree.scrollCanvas
    : h(
        'div',
        {
          class: 'tree-canvas-scroll',
          style: { backgroundColor: 'transparent', cursor: 'grab' },
        },
        stageZoomWrap
      );
  _activeScrollCanvas = scrollCanvas;

  const nodeElById = new Map();
  const tierGroupElsByTier = new Map();
  for (const t of activeRowTiers) {
    tierGroupElsByTier.set(t, []);
  }

  // Declaración adelantada para referencia cruzada
  let openNodePopover = null;

  function focusNodeInCanvas(targetNodeId) {
    if (!visibleById.has(targetNodeId)) {
      if (_selectedPhaseIdx !== -1 || _treeSearchQuery) {
        _selectedPhaseIdx = -1;
        _treeSearchQuery = '';
        _pendingFocusNodeId = targetNodeId;
        renderMissionsModule(container, params);
      }
      return;
    }

    const card = nodeElById.get(targetNodeId);
    if (!card) return;

    const canvasRect = scrollCanvas.getBoundingClientRect();
    const cardRect = card.getBoundingClientRect();
    const targetLeft =
      scrollCanvas.scrollLeft + (cardRect.left - canvasRect.left) - (canvasRect.width - cardRect.width) / 2;
    const targetTop =
      scrollCanvas.scrollTop + (cardRect.top - canvasRect.top) - (canvasRect.height - cardRect.height) / 2;

    if (Number.isFinite(targetLeft) && Number.isFinite(targetTop)) {
      scrollCanvas.scrollTo({
        left: Math.max(0, targetLeft),
        top: Math.max(0, targetTop),
        behavior: 'smooth',
      });
    }

    _flashedNodeId = targetNodeId;
    if (_flashClearTimer !== null) {
      window.clearTimeout(_flashClearTimer);
    }
    card.classList.remove('node-focus-flash');
    void card.offsetWidth;
    card.classList.add('node-focus-flash');
    _flashClearTimer = window.setTimeout(() => {
      _flashedNodeId = null;
      if (card.isConnected) card.classList.remove('node-focus-flash');
    }, 1850);
  }

  // Construir Popover flotante contextual
  openNodePopover = (node, anchorEl, opts = {}) => {
    const instant = Boolean(opts.instant);
    closeActivePopover(false);
    hideTooltip();

    const currentNode = byId.get(node.id) || node;
    const branchId = getNodeBranchId(currentNode);
    const branchMeta = activeBranches.find((b) => b.id === branchId) || activeBranches[0];
    const nodeTier = computeRowTier(currentNode);
    const state = computeNodeState(currentNode, byId);
    const missingParents = (currentNode.requires || [])
      .map((rid) => byId.get(rid))
      .filter((p) => p && !p.completed);
    const checklist = Array.isArray(currentNode.checklist) ? currentNode.checklist.map((c) => ({ ...c })) : [];
    const autoGoalProg = computeAutoGoalProgress(currentNode);
    const xpReward = Math.max(10, safeNum(currentNode.reward_xp, 120));
    const crReward = Math.max(10, safeNum(currentNode.reward_credits, 120));

    _openPopoverNodeId = currentNode.id;
    store.selectedMissionNodeId = currentNode.id;
    document.querySelectorAll('.tree-node-slim.selected').forEach((el) => el.classList.remove('selected'));
    if (anchorEl) anchorEl.classList.add('selected');

    const checklistWrap = h('div', { class: 'tree-popover-checklist' });

    const persistChecklistUpdate = async (nextChecklist) => {
      try {
        await runWithTreeScrollPreserved(camp.id, () =>
          dispatchAction('mission.save_node', {
            id: currentNode.id,
            campaign_id: camp.id,
            title: currentNode.title,
            description: currentNode.description || '',
            attribute: getValidAttribute(currentNode.attribute || branchMeta?.attribute),
            branch_id: branchId,
            phase_index: getNodePhaseIdx(currentNode),
            requires: Array.isArray(currentNode.requires) ? currentNode.requires : [],
            checklist: nextChecklist,
            accent_color: currentNode.accent_color || '',
          })
        );
      } catch (err) {
        showToast(err.message || tr('No se pudo actualizar el subpaso.', 'Could not update sub-step.'), 'error');
      }
    };

    const renderPopoverChecklist = () => {
      clear(checklistWrap);
      if (checklist.length === 0) {
        checklistWrap.appendChild(
          h('div', { class: 'sub-hint', style: { fontSize: '11.5px', padding: '4px 0' } }, tr('Sin subpasos aún.', 'No sub-steps yet.'))
        );
      } else {
        checklist.forEach((step, idx) => {
          const chk = h('input', {
            type: 'checkbox',
            checked: Boolean(step.done),
            onChange: async () => {
              checklist[idx].done = chk.checked;
              _openPopoverNodeId = currentNode.id;
              await persistChecklistUpdate(checklist);
            },
          });
          checklistWrap.appendChild(
            h(
              'div',
              { class: `tree-popover-step ${step.done ? 'is-done' : ''}` },
              h('label', { class: 'tree-popover-step-label' }, chk, h('span', null, step.text)),
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-ghost btn-icon btn-sm',
                  title: tr('Fijar subpaso en mi Día', 'Pin sub-step to Today'),
                  onClick: () => pinToToday(step.text, currentNode.attribute || branchMeta?.attribute, 'low'),
                },
                '📌'
              ),
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-ghost btn-icon btn-sm',
                  title: tr('Quitar subpaso', 'Remove sub-step'),
                  onClick: async () => {
                    checklist.splice(idx, 1);
                    _openPopoverNodeId = currentNode.id;
                    await persistChecklistUpdate(checklist);
                  },
                },
                colorIcon('trash', 12, '#F87171')
              )
            )
          );
        });
      }

      const inAdd = h('input', {
        type: 'text',
        class: 'input',
        placeholder: tr('+ Añadir subpaso…', '+ Add sub-step…'),
        maxlength: '180',
        style: { height: '28px', fontSize: '12px', flex: '1' },
      });
      const handleAddStep = async () => {
        const val = inAdd.value.trim();
        if (!val) return;
        checklist.push({ id: `chk-${Date.now().toString(36)}-${checklist.length}`, text: val, done: false });
        inAdd.value = '';
        _openPopoverNodeId = currentNode.id;
        await persistChecklistUpdate(checklist);
      };
      inAdd.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          handleAddStep();
        }
      });
      checklistWrap.appendChild(
        h(
          'div',
          { class: 'tree-popover-add-step' },
          inAdd,
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-sm',
              title: tr('Agregar subpaso', 'Add sub-step'),
              onClick: handleAddStep,
            },
            colorIcon('plus', 12, '#34D399')
          )
        )
      );
    };
    renderPopoverChecklist();

    const stateTag =
      state === 'COMPLETED'
        ? h('span', { class: 'tag green' }, tr('✓ Completado', '✓ Completed'))
        : state === 'INVESTIGATING'
          ? h('span', { class: 'tag amber' }, tr('⏳ En curso', '⏳ In progress'))
          : state === 'ACTIVE'
            ? h('span', { class: 'tag cyan' }, tr('● Disponible', '● Available'))
            : h('span', { class: 'tag muted' }, tr('🔒 Bloqueado', '🔒 Locked'));

    const primaryStateBtns = [];
    if (state === 'COMPLETED') {
      primaryStateBtns.push(
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-sm',
            onClick: async () => {
              try {
                await runWithTreeScrollPreserved(camp.id, () =>
                  dispatchAction('mission.uncomplete', {
                    campaign_id: camp.id,
                    id: currentNode.id,
                    confirm_cascade: true,
                  })
                );
                showToast(tr('Objetivo reabierto.', 'Objective reopened.'), 'info');
              } catch (err) {
                showToast(err.message, 'error');
              }
            },
          },
          tr('↺ Reabrir', '↺ Reopen')
        )
      );
    } else if (state !== 'LOCKED') {
      if (state === 'ACTIVE') {
        primaryStateBtns.push(
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-sm',
              onClick: async () => {
                try {
                  await runWithTreeScrollPreserved(camp.id, () =>
                    dispatchAction('mission.investigate', { campaign_id: camp.id, id: currentNode.id })
                  );
                  triggerGoalStartEffect(currentNode.id);
                  showToast(tr(`"${currentNode.title}" marcado En Curso.`, `"${currentNode.title}" marked In Progress.`), 'success', 1800);
                } catch (err) {
                  showToast(err.message, 'error');
                }
              },
            },
            tr('▶ Iniciar', '▶ Start')
          )
        );
      }
      primaryStateBtns.push(
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-primary btn-sm',
            onClick: async () => {
              const originPt = getNodeViewportCenter(currentNode.id);
              try {
                await runWithTreeScrollPreserved(camp.id, () =>
                  dispatchAction('mission.complete', { campaign_id: camp.id, id: currentNode.id })
                );
                triggerGoalCompletionFireworks(currentNode.id, originPt);
                showToast(
                  pro
                    ? tr('¡Objetivo completado!', 'Objective completed!')
                    : `${tr('¡Objetivo completado!', 'Objective completed!')} +${xpReward} XP · +${crReward} CR`,
                  'success',
                  2000
                );
              } catch (err) {
                showToast(err.message, 'error');
              }
            },
          },
          tr('✓ Completar', '✓ Complete')
        )
      );
    }

    const popEl = h(
      'div',
      {
        class: 'tree-popover',
        role: 'dialog',
        'aria-label': currentNode.title,
        dataset: { nodeId: currentNode.id },
        style: instant ? { animation: 'none' } : null,
      },
      h(
        'div',
        { class: 'tree-popover-head' },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '8px' } },
          h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: '4px', minWidth: '0' } },
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
              stateTag,
              h('span', { class: 'tag muted' }, `${term(tr('Nivel', 'Level'), tr('Tier', 'Tier'))} ${ROMAN_NUMERALS[nodeTier] || nodeTier + 1} · ${branchMeta?.name || ''}`),
              !pro ? h('span', { class: 'mono-pill rpg-only' }, `+${xpReward} XP · +${crReward} CR`) : null
            ),
            h('h4', { style: { margin: '2px 0 0', fontSize: '14px', lineHeight: '1.3' } }, currentNode.title)
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'tree-popover-close',
              title: tr('Cerrar (Escape)', 'Close (Escape)'),
              'aria-label': tr('Cerrar popover', 'Close popover'),
              onClick: () => closeActivePopover(true),
            },
            '✕'
          )
        ),
        currentNode.description ? h('p', { class: 'tree-popover-desc' }, currentNode.description) : null,
        state === 'LOCKED' && missingParents.length > 0
          ? h(
              'button',
              {
                type: 'button',
                class: 'tree-popover-req-btn',
                onClick: () => {
                  const target = missingParents[0];
                  closeActivePopover(true);
                  if (target) focusNodeInCanvas(target.id);
                },
              },
              `🔒 ${tr('Requiere:', 'Requires:')} ${missingParents.map((p) => p.title).join(', ')}`
            )
          : null,
        autoGoalProg
          ? h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '4px' } },
              h(
                'div',
                { style: { display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: 'var(--text-secondary)' } },
                h('span', null, `⚡ ${autoGoalProg.label}`),
                h('span', { class: 'mono' }, autoGoalProg.text)
              ),
              h(
                'div',
                { class: 'tree-node-progress-track' },
                h('div', {
                  class: 'tree-node-progress-fill',
                  style: { width: `${Math.max(3, Math.min(100, autoGoalProg.pct))}%` },
                })
              )
            )
          : null
      ),
      checklistWrap,
      h(
        'div',
        { class: 'tree-popover-color-row', style: { display: 'flex', flexDirection: 'column', gap: '6px', padding: '8px 10px', borderRadius: '10px', background: 'var(--bg-inset)', border: '1px solid var(--border-hairline)' } },
        h(
          'div',
          { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' } },
          h(
            'div',
            { style: { display: 'inline-flex', alignItems: 'center', gap: '5px' } },
            h('span', { class: 'inspector-label', style: { margin: '0' } }, tr('Color propio de sub-rama / paso', 'Sub-branch / step color')),
            buildHelpQBtn(
              tr('Pintar sub-ramas y flechas', 'Coloring sub-branches & arrows'),
              tr(
                'Si quieres resaltar una parte distinta de tu meta (por ejemplo, marcar esta tarjeta en azul cuando viene de una roja), elige aquí su color: todas las flechas y pasos que nazcan hacia abajo desde ella tomarán ese nuevo color.',
                'Want to highlight a new direction (like coloring this step blue even though its parent is red)? Pick a color here and every arrow and child step going downward from it will follow that color.'
              ),
              tr('Ayuda sobre colores de sub-rama', 'Help with sub-branch colors')
            )
          ),
          currentNode.accent_color
            ? h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-xs btn-ghost',
                  onClick: async () => {
                    await runWithTreeScrollPreserved(camp.id, () =>
                      dispatchAction('mission.save_node', {
                        id: currentNode.id,
                        campaign_id: camp.id,
                        title: currentNode.title,
                        branch_id: branchId,
                        phase_index: getNodePhaseIdx(currentNode),
                        accent_color: '',
                      })
                    );
                    showToast(tr('Color heredado de la rama principal.', 'Inherited color from parent branch.'), 'info', 1400);
                  },
                },
                tr('Heredar rama', 'Inherit branch')
              )
            : h('span', { class: 'sub-hint' }, tr('Heredando rama', 'Inheriting branch'))
        ),
        buildBranchColorPicker(
          normalizeBranchHexColor(currentNode.accent_color || resolveNodeDisplayColor(currentNode, byId, branchColorById), branchMeta?.color || '#38BDF8'),
          async (nextHex) => {
            try {
              await runWithTreeScrollPreserved(camp.id, () =>
                dispatchAction('mission.save_node', {
                  id: currentNode.id,
                  campaign_id: camp.id,
                  title: currentNode.title,
                  branch_id: branchId,
                  phase_index: getNodePhaseIdx(currentNode),
                  accent_color: nextHex,
                })
              );
              _openPopoverNodeId = currentNode.id;
            } catch (err) {
              showToast(err.message || tr('No se pudo cambiar el color del paso.', 'Could not update step color.'), 'error');
            }
          }
        )
      ),
      h(
        'div',
        { class: 'tree-popover-actions' },
        ...primaryStateBtns,
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-sm',
            onClick: () => createChildNodeFrom(camp, currentNode, branchId, nodeTier),
          },
          isHorizontal ? tr('→ + Paso siguiente', '→ + Next step') : tr('↓ + Paso siguiente', '↓ + Next step')
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-sm',
            onClick: () => createUpwardNodeFrom(camp, currentNode, branchId, nodeTier),
          },
          isHorizontal ? tr('← + Paso previo', '← + Reverse step') : tr('↑ + Paso hacia arriba', '↑ + Upward step')
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-sm',
            onClick: () => createParallelNodeFrom(camp, currentNode, branchId, nodeTier),
          },
          tr('⇉ + Objetivo en paralelo', '⇉ + Parallel goal')
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-sm',
            onClick: () => pinToToday(currentNode.title, currentNode.attribute || branchMeta?.attribute, 'medium'),
          },
          tr('📌 Fijar en mi Día', '📌 Pin to Today')
        ),
        currentNode.linked_wiki_entity_id
          ? h(
              'button',
              {
                type: 'button',
                class: 'btn btn-sm',
                onClick: () => {
                  closeActivePopover(true);
                  navigateToLinkedWiki(currentNode);
                },
              },
              colorIcon('book', 12, '#38BDF8'),
              tr('Abrir ficha Wiki', 'Open Wiki entry')
            )
          : null,
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-sm',
            onClick: () => {
              closeActivePopover(false);
              openNodeQuickEditModal(camp, currentNode, activeNodes);
            },
          },
          colorIcon('edit', 12, '#38BDF8'),
          tr('Editar', 'Edit')
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-danger btn-sm',
            onClick: () => {
              closeActivePopover(true);
              openDeleteNodeModal(camp, currentNode);
            },
          },
          iconSvg('trash', 12),
          tr('Eliminar', 'Delete')
        )
      )
    );

    document.body.appendChild(popEl);
    _activePopoverEl = popEl;
    positionPopoverNearAnchor(popEl, anchorEl);

    if (!instant) {
      window.requestAnimationFrame(() => {
        positionPopoverNearAnchor(popEl, anchorEl);
      });
    }

    const onDocKeyDown = (ev) => {
      if (ev.key === 'Escape') {
        closeActivePopover(true);
      }
    };
    const onDocMouseDown = (ev) => {
      if (popEl.contains(ev.target)) return;
      if (anchorEl && anchorEl.contains(ev.target)) return;
      closeActivePopover(true);
    };
    window.addEventListener('keydown', onDocKeyDown);
    window.addEventListener('mousedown', onDocMouseDown);
    _cleanupPopoverListeners = () => {
      window.removeEventListener('keydown', onDocKeyDown);
      window.removeEventListener('mousedown', onDocMouseDown);
    };
  };

  // Construir columnas cerradas por Rama desde Fila I (Tier 1, Tier 2, ...)
  for (const b of activeBranches) {
    const bNodes = branchMap.get(b.id) || [];
    const laneDone = bNodes.filter((n) => n.completed).length;
    const maxParallelInBranch = Math.max(
      1,
      ...activeRowTiers.map((t) => (cellNodesMap.get(`${b.id}::${t}`) || []).length)
    );
    const minColWidthPx = Math.max(380, maxParallelInBranch * 356 + Math.max(0, maxParallelInBranch - 1) * 20 + 40);

    const branchHeader = h(
      'div',
      {
        class: `tree-branch-header ${b.className || ''}`,
        style: { borderTopColor: b.color || '#38BDF8' },
      },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '8px', minWidth: '0', flex: '1' } },
        h('span', { class: 'tree-branch-icon', style: { color: b.color || '#38BDF8' } }, iconSvg(b.icon || 'crest-valor', 16)),
        h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: '2px', minWidth: '0' } },
          h('span', { class: 'tree-branch-title' }, b.name),
          h('span', { class: 'tree-branch-count' }, `${laneDone}/${bNodes.length} ${tr('completados', 'completed')}`)
        )
      ),
      h(
        'div',
        { style: { display: 'inline-flex', alignItems: 'center', gap: '4px', flexShrink: '0' } },
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-ghost btn-icon btn-sm',
            title: tr(`Cambiar color de la rama ${b.name}`, `Change color for branch ${b.name}`),
            style: { width: '24px', height: '24px', padding: '0' },
            onClick: (ev) => {
              ev.stopPropagation();
              openEditBranchModal(camp, b);
            },
          },
          h('span', {
            style: {
              width: '12px',
              height: '12px',
              borderRadius: '999px',
              background: b.color || '#38BDF8',
              border: '1.5px solid rgba(255,255,255,0.45)',
              display: 'inline-block',
            },
          })
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-ghost btn-icon btn-sm',
            title: tr(`Editar o eliminar rama ${b.name}`, `Edit or delete branch ${b.name}`),
            onClick: (ev) => {
              ev.stopPropagation();
              openEditBranchModal(camp, b);
            },
          },
          colorIcon('edit', 13, '#38BDF8')
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-ghost btn-icon btn-sm',
            'data-tree-new-node': '1',
            title: tr(`Añadir objetivo en ${b.name}`, `Add objective in ${b.name}`),
            onClick: async (ev) => {
            ev.stopPropagation();
            const lastInBranch = bNodes[bNodes.length - 1] || null;
            const targetPhase =
              _selectedPhaseIdx >= 0
                ? _selectedPhaseIdx
                : lastInBranch
                  ? Math.min(7, computeRowTier(lastInBranch) + 1)
                  : 0;
            try {
              const res = await runWithTreeScrollPreserved(camp.id, () =>
                dispatchAction('mission.save_node', {
                  campaign_id: camp.id,
                  title: tr(`Objetivo en ${b.name}`, `Objective in ${b.name}`),
                  description: tr(`Objetivo de ${b.name}.`, `Objective for ${b.name}.`),
                  branch_id: b.id,
                  phase_index: targetPhase,
                  requires: lastInBranch ? [lastInBranch.id] : [],
                  reward_xp: 120,
                  reward_credits: 120,
                  attribute: getValidAttribute(b.attribute),
                  checklist: [{ id: `chk-${Date.now().toString(36)}`, text: tr('Paso inicial', 'Initial step'), done: false }],
                })
              );
              if (res?.node?.id) {
                store.selectedMissionNodeId = res.node.id;
                _openPopoverNodeId = res.node.id;
                _pendingFocusNodeId = res.node.id;
              }
              showToast(tr(`Objetivo añadido a ${b.name}.`, `Objective added to ${b.name}.`), 'success', 1800);
            } catch (err) {
              showToast(err.message, 'error');
            }
          },
        },
        colorIcon('plus', 13, '#34D399')
        )
      )
    );

    const branchCol = h(
      'section',
      {
        class: 'tree-branch-col',
        dataset: { branchId: b.id },
        style: isHorizontal
          ? { minWidth: 'unset', boxSizing: 'border-box', gap: '22px' }
          : { minWidth: `${minColWidthPx}px`, boxSizing: 'border-box', gap: '28px' },
      },
      branchHeader
    );
    attachBranchDragSwap(branchHeader, b.id, branchCol);

    for (const tierIdx of activeRowTiers) {
      const groupNodes = cellNodesMap.get(`${b.id}::${tierIdx}`) || [];
      const tierNodesRow = h('div', { class: 'tree-tier-nodes', style: { gap: '20px' } });

      for (const node of groupNodes) {
        const state = computeNodeState(node, byId);
        const checklist = Array.isArray(node.checklist) ? node.checklist : [];
        const doneSteps = checklist.filter((c) => c.done).length;
        const totalSteps = checklist.length;
        const autoGoalProg = computeAutoGoalProgress(node);
        const progressRatio = node.completed
          ? 1
          : autoGoalProg
            ? Math.max(0, Math.min(1, autoGoalProg.pct / 100))
            : totalSteps > 0
              ? doneSteps / totalSteps
              : state === 'INVESTIGATING'
                ? 0.25
                : 0;
        const progressPct = Math.round(progressRatio * 100);
        const missingParents = (node.requires || [])
          .map((rid) => byId.get(rid))
          .filter((p) => p && !p.completed);

        const stateClass =
          state === 'COMPLETED'
            ? 'status-completed'
            : state === 'INVESTIGATING'
              ? 'status-investigating'
              : state === 'ACTIVE'
                ? 'status-available'
                : 'status-locked';

        const staggerIdx = cardStaggerIdx++;
        const hasManySteps = checklist.length >= 4;
        const cardClasses = [
          'tree-node-slim',
          stateClass,
          hasManySteps ? 'has-many-steps' : '',
          _openPopoverNodeId === node.id ? 'selected' : '',
          _flashedNodeId === node.id ? 'node-focus-flash' : '',
          shouldStaggerNodes ? 'is-entering' : '',
        ]
          .filter(Boolean)
          .join(' ');

        const reqSummary =
          missingParents.length > 0
            ? `${tr('Req:', 'Req:')} ${missingParents.map((p) => p.title).join(', ')}`
            : tr('Req: hito previo', 'Req: previous milestone');

        // Badge explícito de requisitos/estado
        const badgeEl =
          state === 'LOCKED'
            ? h(
                'button',
                {
                  type: 'button',
                  class: 'tree-node-badge is-locked',
                  title: tr(`${reqSummary} — Clic para ubicar`, `${reqSummary} — Click to locate`),
                  onClick: (ev) => {
                    ev.stopPropagation();
                    if (missingParents[0]) focusNodeInCanvas(missingParents[0].id);
                  },
                },
                `🔒 ${reqSummary}`
              )
            : h(
                'span',
                {
                  class: `tree-node-badge ${
                    state === 'COMPLETED' ? 'is-completed' : state === 'INVESTIGATING' ? 'is-investigating' : 'is-available'
                  }`,
                },
                state === 'COMPLETED'
                  ? tr('✓ Completado', '✓ Completed')
                  : state === 'INVESTIGATING'
                    ? tr('⏳ En curso', '⏳ In progress')
                    : tr('● Disponible', '● Available')
              );

        // 1 botón principal de acción
        let primaryActionBtn = null;
        if (state === 'LOCKED') {
          primaryActionBtn = h(
            'button',
            {
              type: 'button',
              class: 'tree-node-action',
              disabled: true,
            },
            tr('🔒 Bloqueado', '🔒 Locked')
          );
        } else if (state === 'COMPLETED') {
          primaryActionBtn = h(
            'button',
            {
              type: 'button',
              class: 'tree-node-action is-done',
              onClick: async (ev) => {
                ev.stopPropagation();
                try {
                  await runWithTreeScrollPreserved(camp.id, () =>
                    dispatchAction('mission.uncomplete', {
                      campaign_id: camp.id,
                      id: node.id,
                      confirm_cascade: true,
                    })
                  );
                  showToast(tr('Objetivo reabierto.', 'Objective reopened.'), 'info', 1600);
                } catch (err) {
                  showToast(err.message, 'error');
                }
              },
            },
            tr('↺ Reabrir', '↺ Reopen')
          );
        } else if (state === 'INVESTIGATING') {
          primaryActionBtn = h(
            'button',
            {
              type: 'button',
              class: 'tree-node-action is-complete',
              onClick: async (ev) => {
                ev.stopPropagation();
                const originPt = getNodeViewportCenter(node.id);
                try {
                  await runWithTreeScrollPreserved(camp.id, () =>
                    dispatchAction('mission.complete', { campaign_id: camp.id, id: node.id })
                  );
                  triggerGoalCompletionFireworks(node.id, originPt);
                  const xp = safeNum(node.reward_xp, 120);
                  const cr = safeNum(node.reward_credits, 120);
                  showToast(pro ? tr('¡Objetivo completado!', 'Objective completed!') : `${tr('¡Completado!', 'Completed!')} +${xp} XP · +${cr} CR`, 'success', 2000);
                } catch (err) {
                  showToast(err.message, 'error');
                }
              },
            },
            tr('✓ Completar', '✓ Complete')
          );
        } else {
          primaryActionBtn = h(
            'button',
            {
              type: 'button',
              class: 'tree-node-action is-start',
              onClick: async (ev) => {
                ev.stopPropagation();
                try {
                  await runWithTreeScrollPreserved(camp.id, () =>
                    dispatchAction('mission.investigate', { campaign_id: camp.id, id: node.id })
                  );
                  triggerGoalStartEffect(node.id);
                  showToast(tr(`"${node.title}" en curso.`, `"${node.title}" in progress.`), 'success', 1800);
                } catch (err) {
                  showToast(err.message, 'error');
                }
              },
            },
            tr('▶ Iniciar', '▶ Start')
          );
        }

        const progressTrack = h(
          'div',
          { class: 'tree-node-progress-track' },
          h('div', {
            class: 'tree-node-progress-fill',
            style: { width: `${Math.max(0, Math.min(100, progressPct))}%` },
          })
        );

        const progressMetaLabel = autoGoalProg
          ? `${autoGoalProg.pct}%`
          : totalSteps > 0
            ? `${doneSteps}/${totalSteps}`
            : `${progressPct}%`;

        const nodeDisplayColor = resolveNodeDisplayColor(node, byId, branchColorById);
        const hasOwnAccent = Boolean(String(node.accent_color || '').trim() && /^#[0-9a-f]{6}$/i.test(node.accent_color));
        const inlineStepsEl = checklist.length > 0
          ? h(
              'div',
              {
                class: 'tree-node-steps-list',
              },
              ...checklist.map((step, sIdx) => {
                const isStepDone = Boolean(step.done);
                return h(
                  'button',
                  {
                    type: 'button',
                    class: `tree-node-step-item${isStepDone ? ' is-done' : ''}`,
                    disabled: state === 'LOCKED',
                    title: state === 'LOCKED'
                      ? tr('Completa los requisitos previos primero', 'Complete prerequisite objectives first')
                      : tr(`${step.text} (clic para alternar)`, `${step.text} (click to toggle)`),
                    onClick: async (ev) => {
                      ev.stopPropagation();
                      if (state === 'LOCKED') return;
                      const nextList = checklist.map((c, idx2) =>
                        idx2 === sIdx ? { ...c, done: !isStepDone } : { ...c }
                      );
                      try {
                        await runWithTreeScrollPreserved(camp.id, () =>
                          dispatchAction('mission.save_node', {
                            id: node.id,
                            campaign_id: camp.id,
                            title: node.title,
                            description: node.description || '',
                            attribute: getValidAttribute(node.attribute || b.id),
                            branch_id: getNodeBranchId(node),
                            phase_index: getNodePhaseIdx(node),
                            requires: Array.isArray(node.requires) ? node.requires : [],
                            checklist: nextList,
                            accent_color: node.accent_color || '',
                          })
                        );
                      } catch (err) {
                        showToast(err.message || tr('No se pudo actualizar el paso.', 'Could not update step.'), 'error');
                      }
                    },
                  },
                  h('span', { class: 'tree-node-step-dot' }, isStepDone ? '✓' : ''),
                  h('span', { style: { flex: '1', minWidth: '0', wordBreak: 'break-word' } }, step.text)
                );
              })
            )
          : null;

        const nodeCardStyle = {
          '--node-accent': nodeDisplayColor,
          ...(hasOwnAccent ? { borderColor: nodeDisplayColor, boxShadow: `0 0 0 1px color-mix(in srgb, ${nodeDisplayColor} 35%, transparent)` } : {}),
          ...(shouldStaggerNodes ? { animationDelay: `${Math.min(staggerIdx * 28, 360)}ms` } : {}),
        };

        const nodeCard = h(
          'article',
          {
            class: cardClasses,
            dataset: { nodeId: node.id, tier: String(tierIdx), branchId: b.id },
            style: nodeCardStyle,
            onMouseEnter: (ev) => {
              if (_openPopoverNodeId === node.id) return;
              showTooltip(buildCompactNodeTooltip(node, state, doneSteps, totalSteps, missingParents), ev.clientX, ev.clientY);
            },
            onMouseMove: (ev) => {
              if (_openPopoverNodeId === node.id) return;
              moveTooltip(ev.clientX, ev.clientY);
            },
            onMouseLeave: () => hideTooltip(),
            onClick: (ev) => {
              if (ev.target.closest('button')) return;
              ev.stopPropagation();
              if (_openPopoverNodeId === node.id && _activePopoverEl) {
                closeActivePopover(true);
              } else {
                openNodePopover(node, nodeCard);
              }
            },
          },
          h(
            'div',
            { class: 'tree-node-head' },
            buildSlimMedallion(progressRatio, getNodeIconName(node), nodeDisplayColor, state),
            h('div', { style: { display: 'flex', flexDirection: 'column', gap: '3px', minWidth: '0', flex: '1' } },
              h('h3', { class: 'tree-node-title' }, node.title),
              hasOwnAccent ? h('span', { class: 'tree-node-subbranch-pill' }, tr('Sub-rama', 'Sub-branch')) : null
            )
          ),
          inlineStepsEl,
          h(
            'div',
            { class: 'tree-node-progress' },
            progressTrack,
            h(
              'div',
              { class: 'tree-node-progress-meta' },
              h('span', null, progressMetaLabel),
              !pro ? h('span', { class: 'rpg-only' }, `+${safeNum(node.reward_xp, 100)} XP`) : null
            )
          ),
          badgeEl,
          primaryActionBtn
        );

        tierNodesRow.appendChild(nodeCard);
        nodeElById.set(node.id, nodeCard);
      }

      const tierGroup = h(
        'div',
        {
          class: `tree-tier-slot tree-tier-group ${groupNodes.length === 0 ? 'is-empty' : ''}`,
          dataset: { tier: String(tierIdx), branchId: b.id },
          'aria-hidden': groupNodes.length === 0 ? 'true' : null,
        },
        h('span', { class: 'tree-tier-label', style: { alignSelf: 'flex-start', marginLeft: '2px' } }, `${tr('Fila', 'Row')} ${ROMAN_NUMERALS[tierIdx] || tierIdx + 1}`),
        tierNodesRow
      );

      branchCol.appendChild(tierGroup);
      tierGroupElsByTier.get(tierIdx).push(tierGroup);
    }

    rowIGrid.appendChild(branchCol);
  }

  const syncZoomWrapSize = (naturalW, naturalH) => {
    if (!stageZoomWrap.isConnected) return;
    if (Math.abs(currentZoom - 1) < 0.001) {
      stageEl.style.transform = '';
      stageEl.style.transformOrigin = '0 0';
      stageZoomWrap.style.width = '';
      stageZoomWrap.style.height = '';
    } else {
      stageEl.style.transformOrigin = '0 0';
      stageEl.style.transform = `scale(${currentZoom.toFixed(3)})`;
      stageZoomWrap.style.width = `${Math.ceil(naturalW * currentZoom)}px`;
      stageZoomWrap.style.height = `${Math.ceil(naturalH * currentZoom)}px`;
    }
  };

  // Medición local en coordenadas del stage (inmune a transform scale y animaciones de entrada)
  const getStageLocalBox = (el) => {
    let x = 0;
    let y = 0;
    let cur = el;
    let reached = false;
    while (cur && cur !== stageEl) {
      x += cur.offsetLeft || 0;
      y += cur.offsetTop || 0;
      const op = cur.offsetParent;
      if (!op) break;
      if (op === stageEl) {
        reached = true;
        break;
      }
      x += op.clientLeft || 0;
      y += op.clientTop || 0;
      cur = op;
    }
    if (reached) {
      const w = el.offsetWidth || 0;
      const hPx = el.offsetHeight || 0;
      return {
        left: x,
        top: y,
        right: x + w,
        bottom: y + hPx,
        width: w,
        height: hPx,
        cx: x + w / 2,
        cy: y + hPx / 2,
      };
    }
    const stageRect = stageEl.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const invZ = currentZoom > 0 ? 1 / currentZoom : 1;
    const left = (r.left - stageRect.left) * invZ;
    const top = (r.top - stageRect.top) * invZ;
    const width = r.width * invZ;
    const height = r.height * invZ;
    return {
      left,
      top,
      right: left + width,
      bottom: top + height,
      width,
      height,
      cx: left + width / 2,
      cy: top + height / 2,
    };
  };

  // Enrutado ortogonal estricto con hitboxes de seguridad >= 14px (0 choques + 0 solapamientos)
  const drawTreeSvgConnections = (stageW, stageH, opts = {}) => {
    const dryRun = Boolean(opts.dryRun);
    const animateDraw = Boolean(opts.animate) && !dryRun;
    const HITBOX_MARGIN = 14;
    const MIN_LANE_STEP = 6.2;

    if (!dryRun) {
      clear(svgLayer);
    }

    const emitRenderedEdges = (edgesList, maxSvgW, maxSvgH) => {
      svgLayer.setAttribute('width', String(maxSvgW));
      svgLayer.setAttribute('height', String(maxSvgH));
      svgLayer.setAttribute('viewBox', `0 0 ${maxSvgW} ${maxSvgH}`);

      const animDisabled =
        document.body.classList.contains('anim-reduced') ||
        (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

      const isLightDoc =
        typeof document !== 'undefined' &&
        document.body &&
        (document.body.classList.contains('theme-light') ||
          /\btheme-(daylight|sepia|slate-hybrid|arctic-frost|sand-mauve|mint-sage)\b/.test(document.body.className || ''));

      const resolveEdgePalette = (branchHex, statusClass, isFlowing) => {
        const rawVivid = normalizeBranchHexColor(branchHex, '#38BDF8');
        const vivid = isLightDoc ? mixHexColor(rawVivid, [15, 23, 42], 0.24) : rawVivid;
        if (statusClass === 'locked') {
          const mutedTint = isLightDoc
            ? mixHexColor(rawVivid, [51, 65, 85], 0.56)
            : mixHexColor(vivid, [100, 116, 139], 0.58);
          return {
            key: `locked-${vivid.slice(1).toLowerCase()}`,
            marker: mutedTint,
            stroke: mutedTint,
            overlay: mutedTint,
            orb: mixHexColor(vivid, isLightDoc ? [15, 23, 42] : [148, 163, 184], 0.42),
            dot: mutedTint,
            glowRgba: `rgba(${parseCssColorToRgb(mutedTint, [100, 116, 139]).join(', ')}, 0.45)`,
          };
        }
        const orbColor = isFlowing
          ? mixHexColor(vivid, [255, 255, 255], 0.44)
          : statusClass === 'completed'
            ? mixHexColor(vivid, [255, 255, 255], 0.3)
            : mixHexColor(vivid, [255, 255, 255], 0.38);
        const rgb = parseCssColorToRgb(vivid, [56, 189, 248]);
        return {
          key: `${statusClass}-${vivid.slice(1).toLowerCase()}`,
          marker: vivid,
          stroke: vivid,
          overlay: vivid,
          orb: orbColor,
          dot: vivid,
          glowRgba: `rgba(${rgb.join(', ')}, 0.72)`,
        };
      };

      const markerMap = new Map();
      const edgePalettes = edgesList.map((edge) => {
        const pal = resolveEdgePalette(edge.branchColor, edge.connStatusClass, edge.isFlowing);
        if (!markerMap.has(pal.key)) {
          markerMap.set(pal.key, pal.marker);
        }
        return pal;
      });

      svgLayer.appendChild(
        svg(
          'defs',
          null,
          ...Array.from(markerMap.entries()).map(([mKey, mColor]) =>
            svg(
              'marker',
              {
                id: `tree-arrow-${mKey}`,
                viewBox: '0 0 10 10',
                markerWidth: '6.5',
                markerHeight: '6.5',
                refX: '7.5',
                refY: '5',
                orient: 'auto',
                markerUnits: 'strokeWidth',
              },
              svg('path', { d: 'M 0 1.5 L 8.5 5 L 0 8.5 z', fill: mColor })
            )
          )
        )
      );

      edgesList.forEach((edge, eIdx) => {
        const { x1, y1, x2, y2, connStatusClass, isFlowing } = edge;
        const pal = edgePalettes[eIdx];
        const d = edge.svgPathD;
        if (!d || ![x1, y1, x2, y2].every(Number.isFinite)) return;

        const pathEl = svg('path', {
          d,
          class: `tree-conn-path ${connStatusClass}${isFlowing ? ' is-flowing' : ''}`,
          fill: 'none',
          stroke: pal.stroke,
          'stroke-width': '2',
          'marker-end': `url(#tree-arrow-${pal.key})`,
          style: { stroke: pal.stroke },
        });
        svgLayer.appendChild(pathEl);

        svgLayer.appendChild(
          svg('path', {
            d,
            class: `tree-conn-flow-overlay aegis-live-flow-line ${connStatusClass}${isFlowing ? ' is-active-goal' : ''}`,
            fill: 'none',
            stroke: pal.overlay,
            style: { stroke: pal.overlay },
          })
        );
        if (!animDisabled) {
          const orb = svg('circle', {
            r: isFlowing ? '4.0' : connStatusClass === 'locked' ? '2.6' : '3.1',
            class: `tree-conn-pulse-orb ${connStatusClass}${isFlowing ? ' is-active-goal' : ''}`,
            fill: pal.orb,
            stroke: pal.glowRgba,
            'stroke-width': isFlowing ? '1.4' : '0.8',
          });
          orb.appendChild(
            svg('animateMotion', {
              dur: isFlowing ? '1.35s' : connStatusClass === 'locked' ? '2.85s' : '2.15s',
              repeatCount: 'indefinite',
              path: d,
            })
          );
          svgLayer.appendChild(orb);
        }

        if (animateDraw && !animDisabled && !isFlowing && typeof pathEl.animate === 'function') {
          try {
            const totalLen = typeof pathEl.getTotalLength === 'function' ? pathEl.getTotalLength() : 0;
            if (Number.isFinite(totalLen) && totalLen > 2) {
              const targetOp = connStatusClass === 'completed' ? 0.92 : 0.45;
              pathEl.animate(
                [
                  { strokeDasharray: `${totalLen} ${totalLen}`, strokeDashoffset: totalLen, opacity: 0.12 },
                  { strokeDasharray: `${totalLen} ${totalLen}`, strokeDashoffset: 0, opacity: targetOp },
                ],
                { duration: 260, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
              );
            }
          } catch {
            // Fallback silencioso
          }
        }

        svgLayer.appendChild(
          svg('circle', {
            cx: x2.toFixed(1),
            cy: y2.toFixed(1),
            r: '3',
            class: 'tree-conn-dot',
            fill: pal.dot,
          })
        );
      });

      if (animateDraw && !animDisabled && typeof svgLayer.animate === 'function') {
        try {
          svgLayer.animate([{ opacity: 0.15 }, { opacity: 1 }], {
            duration: 220,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          });
        } catch {
          // Ignorar
        }
      }
    };

    if (isHorizontal) {
      const hNodeBoxes = new Map();
      const hObstacles = [];
      const tierXBounds = new Map();
      const colEls = Array.from(rowIGrid.querySelectorAll('.tree-branch-col'));

      for (const node of visibleNodes) {
        const cardEl = nodeElById.get(node.id);
        if (!cardEl || !cardEl.classList.contains('tree-node-slim')) continue;
        const box = getStageLocalBox(cardEl);
        if (![box.left, box.top, box.right, box.bottom, box.cy].every(Number.isFinite)) continue;
        const tier = computeRowTier(node);
        const branchId = getNodeBranchId(node);
        const entry = { ...box, id: node.id, kind: 'card', tier, branchId };
        hNodeBoxes.set(node.id, entry);
        hObstacles.push(entry);
        const curT = tierXBounds.get(tier);
        if (!curT) {
          tierXBounds.set(tier, { minLeft: entry.left, maxRight: entry.right });
        } else {
          curT.minLeft = Math.min(curT.minLeft, entry.left);
          curT.maxRight = Math.max(curT.maxRight, entry.right);
        }
      }

      if (hNodeBoxes.size === 0) {
        if (!dryRun) {
          svgLayer.setAttribute('width', String(stageW));
          svgLayer.setAttribute('height', String(stageH));
          svgLayer.setAttribute('viewBox', `0 0 ${stageW} ${stageH}`);
        }
        return { corridorExpansions: new Map(), aboveExpansion: 0 };
      }

      let maxHdrRight = 0;
      Array.from(rowIGrid.querySelectorAll('.tree-branch-header')).forEach((hdrEl, idx) => {
        const b = getStageLocalBox(hdrEl);
        if (![b.left, b.top, b.right, b.bottom].every(Number.isFinite)) return;
        hObstacles.push({ ...b, id: `__h_hdr_${idx}` });
        if (b.right > maxHdrRight) maxHdrRight = b.right;
      });
      Array.from(rowIGrid.querySelectorAll('.tree-tier-group:not(.is-empty) .tree-tier-label')).forEach((lblEl, idx) => {
        const b = getStageLocalBox(lblEl);
        if (![b.left, b.top, b.right, b.bottom].every(Number.isFinite)) return;
        hObstacles.push({ ...b, id: `__h_lbl_${idx}` });
      });

      const sortedTiers = [...tierXBounds.keys()].sort((a, b) => a - b);
      const vCorridors = new Map();
      for (let i = 0; i < sortedTiers.length - 1; i += 1) {
        const tA = sortedTiers[i];
        const tB = sortedTiers[i + 1];
        const bA = tierXBounds.get(tA);
        const bB = tierXBounds.get(tB);
        const gapLeft = bA.maxRight + HITBOX_MARGIN + 1;
        const gapRight = bB.minLeft - HITBOX_MARGIN - 1;
        const safeRight = Math.max(gapLeft + 2, gapRight);
        vCorridors.set(`after:${tA}`, {
          tierA: tA,
          tierB: tB,
          left: gapLeft,
          right: safeRight,
          rawSpan: gapRight - gapLeft,
          mid: (gapLeft + safeRight) / 2,
        });
      }
      const firstT = sortedTiers[0];
      const lastT = sortedTiers[sortedTiers.length - 1];
      const firstB = tierXBounds.get(firstT);
      const lastB = tierXBounds.get(lastT);
      const beforeLeft = maxHdrRight > 0 ? maxHdrRight + HITBOX_MARGIN + 1 : Math.max(6, firstB.minLeft - 36);
      const beforeRight = Math.max(beforeLeft + 2, firstB.minLeft - HITBOX_MARGIN - 1);
      vCorridors.set(`before:${firstT}`, {
        tierA: -1,
        tierB: firstT,
        left: beforeLeft,
        right: beforeRight,
        rawSpan: firstB.minLeft - HITBOX_MARGIN - 1 - beforeLeft,
        mid: (beforeLeft + beforeRight) / 2,
      });
      const afterLastLeft = lastB.maxRight + HITBOX_MARGIN + 1;
      vCorridors.set(`after:${lastT}`, {
        tierA: lastT,
        tierB: -1,
        left: afterLastLeft,
        right: afterLastLeft + 34,
        rawSpan: 34,
        mid: afterLastLeft + 17,
      });

      const getVCorrBefore = (t) => {
        const pos = sortedTiers.indexOf(t);
        if (pos > 0) return { key: `after:${sortedTiers[pos - 1]}`, meta: vCorridors.get(`after:${sortedTiers[pos - 1]}`) };
        return { key: `before:${firstT}`, meta: vCorridors.get(`before:${firstT}`) };
      };
      const getVCorrAfter = (t) => ({ key: `after:${t}`, meta: vCorridors.get(`after:${t}`) });

      const rowBoxes = colEls.map((col) => {
        const b = getStageLocalBox(col);
        const cards = Array.from(col.querySelectorAll('.tree-node-slim'))
          .map((c) => hNodeBoxes.get(c.dataset.nodeId))
          .filter(Boolean);
        const minTop = cards.length > 0 ? Math.min(...cards.map((c) => c.top)) : b.top + 12;
        const maxBottom = cards.length > 0 ? Math.max(...cards.map((c) => c.bottom)) : b.bottom - 12;
        return { ...b, minTop, maxBottom, cards };
      });
      const hGutters = [];
      const addHGutter = (y, minY, maxY, isOuter = false) => {
        if (!Number.isFinite(y) || !Number.isFinite(minY) || !Number.isFinite(maxY) || maxY < minY) return;
        for (const g of hGutters) if (Math.abs(g.y - y) < 4) return;
        hGutters.push({ y, minY, maxY, isOuter });
      };
      if (rowBoxes.length > 0) {
        const topMax = rowBoxes[0].minTop - HITBOX_MARGIN - 1;
        const topMin = Math.min(topMax, 6);
        addHGutter(Math.max(topMin, topMax - 12), topMin, topMax, true);
        for (let i = 0; i < rowBoxes.length - 1; i += 1) {
          const tLim = rowBoxes[i].maxBottom + HITBOX_MARGIN + 1;
          const bLim = rowBoxes[i + 1].minTop - HITBOX_MARGIN - 1;
          if (bLim >= tLim) addHGutter((tLim + bLim) / 2, tLim, bLim, false);
        }
        const botMin = rowBoxes[rowBoxes.length - 1].maxBottom + HITBOX_MARGIN + 1;
        addHGutter(botMin + 12, botMin, Math.max(stageH - 6, botMin + 120), true);
      }

      const isHorizClr = (y, xA, xB, ex) => {
        const minX = Math.min(xA, xB);
        const maxX = Math.max(xA, xB);
        if (maxX - minX < 0.5) return true;
        for (const ob of hObstacles) {
          if (ex && ex.has(ob.id)) continue;
          if (y >= ob.top - HITBOX_MARGIN && y <= ob.bottom + HITBOX_MARGIN && maxX >= ob.left - HITBOX_MARGIN && minX <= ob.right + HITBOX_MARGIN) return false;
        }
        return true;
      };
      const isHorizBandClr = (xA, xB, yA, yB, ex) => {
        const minX = Math.min(xA, xB);
        const maxX = Math.max(xA, xB);
        const minY = Math.min(yA, yB);
        const maxY = Math.max(yA, yB);
        if (maxX - minX < 0.5) return true;
        for (const ob of hObstacles) {
          if (ex && ex.has(ob.id)) continue;
          if (maxY >= ob.top - HITBOX_MARGIN && minY <= ob.bottom + HITBOX_MARGIN && maxX > ob.left - HITBOX_MARGIN && minX < ob.right + HITBOX_MARGIN) return false;
        }
        return true;
      };
      const isVertClr = (x, yA, yB, ex) => {
        const minY = Math.min(yA, yB);
        const maxY = Math.max(yA, yB);
        if (maxY - minY < 0.5) return true;
        for (const ob of hObstacles) {
          if (ex && ex.has(ob.id)) continue;
          if (x >= ob.left - HITBOX_MARGIN && x <= ob.right + HITBOX_MARGIN && maxY >= ob.top - HITBOX_MARGIN && minY <= ob.bottom + HITBOX_MARGIN) return false;
        }
        return true;
      };

      const hEdges = [];
      const outRight = new Map();
      const outLeft = new Map();
      const inLeft = new Map();
      const inRight = new Map();
      for (const child of visibleNodes) {
        const cBox = hNodeBoxes.get(child.id);
        if (!cBox) continue;
        for (const reqId of child.requires || []) {
          const parent = visibleById.get(reqId);
          if (!parent) continue;
          const pBox = hNodeBoxes.get(parent.id);
          if (!pBox) continue;
          const pPos = sortedTiers.indexOf(pBox.tier);
          const cPos = sortedTiers.indexOf(cBox.tier);
          const isReverse = pBox.left > cBox.right + HITBOX_MARGIN || cPos < pPos;
          const isForward = cBox.left > pBox.right + HITBOX_MARGIN && cPos > pPos;
          const pState = computeNodeState(parent, byId);
          const cState = computeNodeState(child, byId);
          const connStatusClass =
            pState === 'COMPLETED' && cState === 'COMPLETED'
              ? 'completed'
              : pState === 'COMPLETED' || pState === 'INVESTIGATING'
                ? 'available'
                : 'locked';
          const edge = {
            idx: hEdges.length,
            parent,
            child,
            pBox,
            cBox,
            pPos,
            cPos,
            isForward,
            isReverse,
            connStatusClass,
            branchColor: resolveNodeDisplayColor(parent, byId, branchColorById),
            isFlowing: connStatusClass === 'available',
            x1: isReverse ? pBox.left : pBox.right,
            y1: pBox.cy,
            x2: isReverse ? cBox.right : cBox.left,
            y2: cBox.cy,
          };
          hEdges.push(edge);
          const oMap = isReverse ? outLeft : outRight;
          const iMap = isReverse ? inRight : inLeft;
          if (!oMap.has(parent.id)) oMap.set(parent.id, []);
          oMap.get(parent.id).push(edge);
          if (!iMap.has(child.id)) iMap.set(child.id, []);
          iMap.get(child.id).push(edge);
        }
      }
      if (hEdges.length === 0) {
        if (!dryRun) {
          svgLayer.setAttribute('width', String(stageW));
          svgLayer.setAttribute('height', String(stageH));
          svgLayer.setAttribute('viewBox', `0 0 ${stageW} ${stageH}`);
        }
        return { corridorExpansions: new Map(), aboveExpansion: 0 };
      }
      for (const list of [...outRight.values(), ...outLeft.values()]) {
        if (list.length <= 1) continue;
        list.sort((a, b) => a.cBox.cy - b.cBox.cy || a.idx - b.idx);
        const spread = Math.min(10, 44 / list.length);
        list.forEach((e, i) => {
          e.y1 = Math.max(e.pBox.top + 14, Math.min(e.pBox.bottom - 14, e.pBox.cy + (i - (list.length - 1) / 2) * spread));
        });
      }
      for (const list of [...inLeft.values(), ...inRight.values()]) {
        if (list.length <= 1) continue;
        list.sort((a, b) => a.pBox.cy - b.pBox.cy || a.idx - b.idx);
        const spread = Math.min(10, 44 / list.length);
        list.forEach((e, i) => {
          e.y2 = Math.max(e.cBox.top + 14, Math.min(e.cBox.bottom - 14, e.cBox.cy + (i - (list.length - 1) / 2) * spread));
        });
      }

      const vLaneGroups = new Map();
      const hGutterGroups = new Map();
      const regVLane = (k, edge, slot) => {
        if (!vLaneGroups.has(k)) vLaneGroups.set(k, []);
        vLaneGroups.get(k).push({ edge, slot });
      };

      for (const edge of hEdges) {
        const { pBox, cBox, y1, y2, pPos, cPos, isForward, isReverse } = edge;
        const bothEx = new Set([edge.parent.id, edge.child.id]);
        const pEx = new Set([edge.parent.id]);
        const cEx = new Set([edge.child.id]);
        const spanLeft = isReverse ? cBox.right : pBox.right;
        const spanRight = isReverse ? pBox.left : cBox.left;
        if (
          (isForward || isReverse) &&
          Math.abs(y1 - y2) < 6 &&
          isHorizBandClr(spanLeft, spanRight, Math.min(y1, y2), Math.max(y1, y2), bothEx)
        ) {
          edge.routeType = 'direct';
          continue;
        }
        let singleVC = null;
        if (isForward || isReverse) {
          const lo = Math.min(pPos, cPos);
          const hi = Math.max(pPos, cPos);
          for (let pos = lo; pos < hi; pos += 1) {
            const ck = `after:${sortedTiers[pos]}`;
            const meta = vCorridors.get(ck);
            if (!meta) continue;
            const cx = meta.mid;
            if (!isHorizClr(y1, edge.x1, cx, pEx)) continue;
            if (!isVertClr(cx, y1, y2, null)) continue;
            if (!isHorizClr(y2, cx, edge.x2, cEx)) continue;
            singleVC = { key: ck, meta };
            break;
          }
        }
        if (singleVC) {
          edge.routeType = 'single_corridor';
          edge.vKey = singleVC.key;
          edge.vMeta = singleVC.meta;
          regVLane(singleVC.key, edge, 'laneX');
          continue;
        }
        const sCorr = isReverse ? getVCorrBefore(pBox.tier) : getVCorrAfter(pBox.tier);
        const eCorr = isReverse ? getVCorrAfter(cBox.tier) : getVCorrBefore(cBox.tier);
        const sx = sCorr.meta ? sCorr.meta.mid : isReverse ? pBox.left - HITBOX_MARGIN - 2 : pBox.right + HITBOX_MARGIN + 2;
        const exX = eCorr.meta ? eCorr.meta.mid : isReverse ? cBox.right + HITBOX_MARGIN + 2 : cBox.left - HITBOX_MARGIN - 2;
        let bestG = -1;
        let bestS = Infinity;
        for (let g = 0; g < hGutters.length; g += 1) {
          const gy = hGutters[g].y;
          if (!isHorizClr(gy, sx, exX, null)) continue;
          if (!isVertClr(sx, y1, gy, null) || !isVertClr(exX, gy, y2, null)) continue;
          const sc = Math.abs(gy - y1) + Math.abs(gy - y2) + (hGutters[g].isOuter ? 16 : 0);
          if (sc < bestS) {
            bestS = sc;
            bestG = g;
          }
        }
        if (bestG === -1) {
          const maxBot = Math.max(...hObstacles.map((o) => o.bottom), stageH - 36);
          const safeY = maxBot + HITBOX_MARGIN + 14;
          hGutters.push({ y: safeY, minY: safeY - 4, maxY: safeY + 100, isOuter: true });
          bestG = hGutters.length - 1;
        }
        edge.routeType = 'gutter_routed';
        edge.vStartKey = sCorr.key;
        edge.vEndKey = eCorr.key;
        edge.laneStartX = sx;
        edge.laneEndX = exX;
        edge.gutterY = hGutters[bestG].y;
        regVLane(sCorr.key, edge, 'laneStartX');
        if (eCorr.key !== sCorr.key) regVLane(eCorr.key, edge, 'laneEndX');
        if (!hGutterGroups.has(bestG)) hGutterGroups.set(bestG, []);
        hGutterGroups.get(bestG).push(edge);
      }

      const corridorExpansions = new Map();
      let aboveExpansion = 0;
      for (const [k, items] of vLaneGroups.entries()) {
        const meta = vCorridors.get(k);
        if (!meta) continue;
        const needed = items.length > 1 ? (items.length - 1) * MIN_LANE_STEP + 4 : 12;
        if (meta.rawSpan < needed) {
          const d = Math.ceil(needed - meta.rawSpan);
          if (meta.tierA >= 0 && meta.tierB >= 0) {
            corridorExpansions.set(meta.tierA, Math.max(corridorExpansions.get(meta.tierA) || 0, d));
          } else if (k.startsWith('before:')) {
            aboveExpansion = Math.max(aboveExpansion, d);
          }
        }
      }
      if (dryRun) return { corridorExpansions, aboveExpansion };

      for (const [gIdx, list] of hGutterGroups.entries()) {
        const gm = hGutters[gIdx];
        if (!gm) continue;
        const step = list.length > 1 ? Math.min(6.5, Math.max(0, gm.maxY - gm.minY) / Math.max(1, list.length - 1)) : 0;
        list.forEach((edge, i) => {
          edge.gutterY = Math.max(gm.minY, Math.min(gm.maxY, gm.y + (i - (list.length - 1) / 2) * step));
        });
      }
      for (const [k, items] of vLaneGroups.entries()) {
        const meta = vCorridors.get(k);
        if (!meta) continue;
        const step = items.length > 1 ? Math.max(6, Math.min(8, Math.max(0, meta.right - meta.left) / Math.max(1, items.length - 1))) : 0;
        const midX = (meta.left + meta.right) / 2;
        items.forEach((it, idx) => {
          it.edge[it.slot] = Math.max(meta.left, Math.min(meta.right, midX + (idx - (items.length - 1) / 2) * step));
        });
      }

      let maxW = stageW;
      let maxH = stageH;
      for (const edge of hEdges) {
        const { x1, y1, x2, y2 } = edge;
        if (edge.routeType === 'direct') {
          if (Math.abs(y1 - y2) < 1.5) {
            edge.svgPathD = `M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)}`;
          } else {
            const dx = (x2 >= x1 ? 1 : -1) * Math.max(18, Math.abs(x2 - x1) * 0.45);
            edge.svgPathD = `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${(x1 + dx).toFixed(1)} ${y1.toFixed(1)}, ${(x2 - dx).toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
          }
        } else if (edge.routeType === 'single_corridor') {
          const cx = Number.isFinite(edge.laneX) ? edge.laneX : (x1 + x2) / 2;
          edge.svgPathD = buildRoundedOrthogonalPath(
            [{ x: x1, y: y1 }, { x: cx, y: y1 }, { x: cx, y: y2 }, { x: x2, y: y2 }],
            10
          );
        } else {
          const sx = edge.laneStartX;
          const exX = edge.laneEndX;
          const gy = edge.gutterY;
          maxW = Math.max(maxW, Math.ceil(Math.max(sx, exX) + 18));
          maxH = Math.max(maxH, Math.ceil(gy + 18));
          edge.svgPathD = buildRoundedOrthogonalPath(
            [{ x: x1, y: y1 }, { x: sx, y: y1 }, { x: sx, y: gy }, { x: exX, y: gy }, { x: exX, y: y2 }, { x: x2, y: y2 }],
            10
          );
        }
      }
      emitRenderedEdges(hEdges, maxW, maxH);
      return { corridorExpansions, aboveExpansion };
    }
    const nodeBoxes = new Map();
    const allCardBoxes = [];
    const hitboxObstacles = [];
    const tierBounds = new Map();
    const tierLabelMinTop = new Map();
    const tierLabelBoxesByTier = new Map();

    for (const node of visibleNodes) {
      const cardEl = nodeElById.get(node.id);
      if (!cardEl || !cardEl.classList.contains('tree-node-slim')) continue;
      const box = getStageLocalBox(cardEl);
      if (![box.left, box.top, box.right, box.bottom, box.cx].every(Number.isFinite)) continue;
      const tier = computeRowTier(node);
      const branchId = getNodeBranchId(node);
      const entry = { ...box, id: node.id, kind: 'card', tier, branchId };
      nodeBoxes.set(node.id, entry);
      allCardBoxes.push(entry);
      hitboxObstacles.push(entry);

      const curTier = tierBounds.get(tier);
      if (!curTier) {
        tierBounds.set(tier, { minTop: entry.top, maxBottom: entry.bottom });
      } else {
        curTier.minTop = Math.min(curTier.minTop, entry.top);
        curTier.maxBottom = Math.max(curTier.maxBottom, entry.bottom);
      }
    }

    if (allCardBoxes.length === 0) {
      if (!dryRun) {
        svgLayer.setAttribute('width', String(stageW));
        svgLayer.setAttribute('height', String(stageH));
        svgLayer.setAttribute('viewBox', `0 0 ${stageW} ${stageH}`);
      }
      return { corridorExpansions: new Map(), aboveExpansion: 0 };
    }

    // Medir cabeceras de rama y cabeceras/etiquetas de fase visibles con hitbox >= 14px
    let maxHeaderBottom = 0;
    const branchHeaderEls = Array.from(rowIGrid.querySelectorAll('.tree-branch-header'));
    branchHeaderEls.forEach((hdrEl, hIdx) => {
      const box = getStageLocalBox(hdrEl);
      if (![box.left, box.top, box.right, box.bottom].every(Number.isFinite)) return;
      hitboxObstacles.push({ ...box, id: `__branch_hdr_${hIdx}`, kind: 'header' });
      if (box.bottom > maxHeaderBottom) maxHeaderBottom = box.bottom;
    });

    const tierLabelEls = Array.from(rowIGrid.querySelectorAll('.tree-tier-group:not(.is-empty) .tree-tier-label'));
    tierLabelEls.forEach((lblEl, lIdx) => {
      const box = getStageLocalBox(lblEl);
      if (![box.left, box.top, box.right, box.bottom].every(Number.isFinite)) return;
      const groupEl = lblEl.closest('.tree-tier-group');
      const tierNum = Number(groupEl?.dataset?.tier);
      const lblEntry = {
        ...box,
        id: `__tier_lbl_${lIdx}`,
        kind: 'tier_label',
        tier: Number.isFinite(tierNum) ? tierNum : -1,
      };
      hitboxObstacles.push(lblEntry);
      if (Number.isFinite(tierNum)) {
        const prevMin = tierLabelMinTop.get(tierNum);
        tierLabelMinTop.set(tierNum, prevMin === undefined ? box.top : Math.min(prevMin, box.top));
        if (!tierLabelBoxesByTier.has(tierNum)) tierLabelBoxesByTier.set(tierNum, []);
        tierLabelBoxesByTier.get(tierNum).push(lblEntry);
      }
    });

    const sortedTiers = [...tierBounds.keys()].sort((a, b) => a - b);
    const corridors = new Map();
    for (let i = 0; i < sortedTiers.length - 1; i += 1) {
      const tA = sortedTiers[i];
      const tB = sortedTiers[i + 1];
      const bA = tierBounds.get(tA);
      const bB = tierBounds.get(tB);
      const nextObsTop = tierLabelMinTop.has(tB) ? Math.min(bB.minTop, tierLabelMinTop.get(tB)) : bB.minTop;
      const gapTop = bA.maxBottom + HITBOX_MARGIN + 1;
      const gapBottom = nextObsTop - HITBOX_MARGIN - 1;
      const safeBottom = Math.max(gapTop + 2, gapBottom);
      corridors.set(`below:${tA}`, {
        tierA: tA,
        tierB: tB,
        top: gapTop,
        bottom: safeBottom,
        rawSpan: gapBottom - gapTop,
        mid: (gapTop + safeBottom) / 2,
      });
    }

    const firstTier = sortedTiers[0];
    const lastTier = sortedTiers[sortedTiers.length - 1];
    const firstBounds = tierBounds.get(firstTier);
    const lastBounds = tierBounds.get(lastTier);
    const firstObsTop = tierLabelMinTop.has(firstTier) ? Math.min(firstBounds.minTop, tierLabelMinTop.get(firstTier)) : firstBounds.minTop;
    const aboveTop = maxHeaderBottom > 0 ? maxHeaderBottom + HITBOX_MARGIN + 1 : Math.max(6, firstObsTop - 36);
    const aboveBottom = Math.max(aboveTop + 2, firstObsTop - HITBOX_MARGIN - 1);
    corridors.set(`above:${firstTier}`, {
      tierA: -1,
      tierB: firstTier,
      top: aboveTop,
      bottom: aboveBottom,
      rawSpan: firstObsTop - HITBOX_MARGIN - 1 - aboveTop,
      mid: (aboveTop + aboveBottom) / 2,
    });
    const belowLastTop = lastBounds.maxBottom + HITBOX_MARGIN + 1;
    corridors.set(`below:${lastTier}`, {
      tierA: lastTier,
      tierB: -1,
      top: belowLastTop,
      bottom: belowLastTop + 34,
      rawSpan: 34,
      mid: belowLastTop + 17,
    });

    const getCorridorBeforeTier = (tierIdx) => {
      const pos = sortedTiers.indexOf(tierIdx);
      if (pos > 0) {
        return { key: `below:${sortedTiers[pos - 1]}`, meta: corridors.get(`below:${sortedTiers[pos - 1]}`) };
      }
      return { key: `above:${firstTier}`, meta: corridors.get(`above:${firstTier}`) };
    };
    const getCorridorAfterTier = (tierIdx) => {
      return { key: `below:${tierIdx}`, meta: corridors.get(`below:${tierIdx}`) };
    };

    // Medir pasillos verticales seguros entre columnas + canales extra entre tarjetas paralelas
    const colEls = Array.from(rowIGrid.querySelectorAll('.tree-branch-col'));
    const colBoxes = colEls.map((col) => {
      const b = getStageLocalBox(col);
      const cardsInCol = Array.from(col.querySelectorAll('.tree-node-slim'))
        .map((c) => nodeBoxes.get(c.dataset.nodeId))
        .filter(Boolean);
      const minCardLeft = cardsInCol.length > 0 ? Math.min(...cardsInCol.map((c) => c.left)) : b.left + 12;
      const maxCardRight = cardsInCol.length > 0 ? Math.max(...cardsInCol.map((c) => c.right)) : b.right - 12;
      return { ...b, minCardLeft, maxCardRight, cardsInCol };
    });

    const gutterMeta = [];
    const addGutterCandidate = (x, minX, maxX, isOuter = false) => {
      if (!Number.isFinite(x) || !Number.isFinite(minX) || !Number.isFinite(maxX) || maxX < minX) return;
      for (const existing of gutterMeta) {
        if (Math.abs(existing.x - x) < 4) return;
      }
      gutterMeta.push({ x, minX, maxX, isOuter });
    };

    if (colBoxes.length > 0) {
      const leftOuterMax = colBoxes[0].minCardLeft - HITBOX_MARGIN - 1;
      const leftOuterMin = Math.min(leftOuterMax, 6);
      addGutterCandidate(Math.max(leftOuterMin, leftOuterMax - 12), leftOuterMin, leftOuterMax, true);

      for (let i = 0; i < colBoxes.length - 1; i += 1) {
        const leftLim = colBoxes[i].maxCardRight + HITBOX_MARGIN + 1;
        const rightLim = colBoxes[i + 1].minCardLeft - HITBOX_MARGIN - 1;
        if (rightLim >= leftLim) {
          addGutterCandidate((leftLim + rightLim) / 2, leftLim, rightLim, false);
        }
      }

      // Canales extra dentro de cada columna entre tarjetas paralelas en la misma fila
      for (const colBox of colBoxes) {
        const byTier = new Map();
        for (const cb of colBox.cardsInCol) {
          if (!byTier.has(cb.tier)) byTier.set(cb.tier, []);
          byTier.get(cb.tier).push(cb);
        }
        for (const list of byTier.values()) {
          if (list.length <= 1) continue;
          const sorted = [...list].sort((a, b) => a.left - b.left);
          for (let i = 0; i < sorted.length - 1; i += 1) {
            const leftLim = sorted[i].right + HITBOX_MARGIN + 1;
            const rightLim = sorted[i + 1].left - HITBOX_MARGIN - 1;
            if (rightLim >= leftLim) {
              addGutterCandidate((leftLim + rightLim) / 2, leftLim, rightLim, false);
            }
          }
        }
      }

      const rightOuterMin = colBoxes[colBoxes.length - 1].maxCardRight + HITBOX_MARGIN + 1;
      const rightOuterMax = Math.max(stageW - 6, rightOuterMin + 120);
      addGutterCandidate(rightOuterMin + 12, rightOuterMin, rightOuterMax, true);
    }

    const isVerticalClear = (x, yA, yB, excludeIds = null) => {
      const minY = Math.min(yA, yB);
      const maxY = Math.max(yA, yB);
      if (maxY - minY < 0.5) return true;
      for (const ob of hitboxObstacles) {
        if (excludeIds && excludeIds.has(ob.id)) continue;
        const hLeft = ob.left - HITBOX_MARGIN;
        const hRight = ob.right + HITBOX_MARGIN;
        const hTop = ob.top - HITBOX_MARGIN;
        const hBottom = ob.bottom + HITBOX_MARGIN;
        if (x >= hLeft && x <= hRight && maxY > hTop && minY < hBottom) {
          return false;
        }
      }
      return true;
    };

    const isVerticalBandClear = (xA, xB, yA, yB, excludeIds = null) => {
      const minX = Math.min(xA, xB);
      const maxX = Math.max(xA, xB);
      const minY = Math.min(yA, yB);
      const maxY = Math.max(yA, yB);
      if (maxY - minY < 0.5) return true;
      for (const ob of hitboxObstacles) {
        if (excludeIds && excludeIds.has(ob.id)) continue;
        const hLeft = ob.left - HITBOX_MARGIN;
        const hRight = ob.right + HITBOX_MARGIN;
        const hTop = ob.top - HITBOX_MARGIN;
        const hBottom = ob.bottom + HITBOX_MARGIN;
        if (maxX >= hLeft && minX <= hRight && maxY > hTop && minY < hBottom) {
          return false;
        }
      }
      return true;
    };

    const isHorizontalClear = (y, xA, xB, excludeIds = null) => {
      const minX = Math.min(xA, xB);
      const maxX = Math.max(xA, xB);
      if (maxX - minX < 0.5) return true;
      for (const ob of hitboxObstacles) {
        if (excludeIds && excludeIds.has(ob.id)) continue;
        const hLeft = ob.left - HITBOX_MARGIN;
        const hRight = ob.right + HITBOX_MARGIN;
        const hTop = ob.top - HITBOX_MARGIN;
        const hBottom = ob.bottom + HITBOX_MARGIN;
        if (y >= hTop && y <= hBottom && maxX >= hLeft && minX <= hRight) {
          return false;
        }
      }
      return true;
    };

    const clampIncomingXToAvoidLabel = (rawX, cBox) => {
      const tierLabels = tierLabelBoxesByTier.get(cBox.tier) || [];
      let adjusted = Math.max(cBox.left + 14, Math.min(cBox.right - 14, rawX));
      for (const lbl of tierLabels) {
        const hLeft = lbl.left - HITBOX_MARGIN - 1;
        const hRight = lbl.right + HITBOX_MARGIN + 1;
        if (adjusted >= hLeft && adjusted <= hRight) {
          if (cBox.right - 14 > hRight) {
            adjusted = Math.min(cBox.right - 14, Math.max(adjusted, hRight + 1));
          } else if (cBox.left + 14 < hLeft) {
            adjusted = Math.max(cBox.left + 14, Math.min(adjusted, hLeft - 1));
          }
        }
      }
      return adjusted;
    };

    // Recopilar aristas (soporta flechas hacia abajo y hacia arriba de forma simétrica)
    const rawEdges = [];
    const outgoingDown = new Map();
    const outgoingUp = new Map();
    const incomingDown = new Map();
    const incomingUp = new Map();

    for (const child of visibleNodes) {
      const cBox = nodeBoxes.get(child.id);
      if (!cBox) continue;
      for (const reqId of child.requires || []) {
        const parent = visibleById.get(reqId);
        if (!parent) continue;
        const pBox = nodeBoxes.get(parent.id);
        if (!pBox) continue;

        const pState = computeNodeState(parent, byId);
        const cState = computeNodeState(child, byId);
        const connStatusClass =
          pState === 'COMPLETED' && cState === 'COMPLETED'
            ? 'completed'
            : pState === 'COMPLETED' || pState === 'INVESTIGATING'
              ? 'available'
              : 'locked';
        const edgeBranchColor = resolveNodeDisplayColor(parent, byId, branchColorById);
        const pPosIdx = tierBounds.has(pBox.tier) ? pBox.tier : 0;
        const cPosIdx = tierBounds.has(cBox.tier) ? cBox.tier : 0;
        const isUpward = pBox.top > cBox.bottom + HITBOX_MARGIN || cPosIdx < pPosIdx;

        const edge = {
          idx: rawEdges.length,
          parent,
          child,
          pBox,
          cBox,
          isUpward,
          connStatusClass,
          branchColor: edgeBranchColor,
          isFlowing: connStatusClass === 'available',
          x1: pBox.cx,
          y1: isUpward ? pBox.top : pBox.bottom,
          x2: clampIncomingXToAvoidLabel(cBox.cx, cBox),
          y2: isUpward ? cBox.bottom : cBox.top,
        };
        rawEdges.push(edge);
        const oMap = isUpward ? outgoingUp : outgoingDown;
        const iMap = isUpward ? incomingUp : incomingDown;
        if (!oMap.has(parent.id)) oMap.set(parent.id, []);
        oMap.get(parent.id).push(edge);
        if (!iMap.has(child.id)) iMap.set(child.id, []);
        iMap.get(child.id).push(edge);
      }
    }

    if (rawEdges.length === 0) {
      if (!dryRun) {
        svgLayer.setAttribute('width', String(stageW));
        svgLayer.setAttribute('height', String(stageH));
        svgLayer.setAttribute('viewBox', `0 0 ${stageW} ${stageH}`);
      }
      return { corridorExpansions: new Map(), aboveExpansion: 0 };
    }

    for (const list of [...outgoingDown.values(), ...outgoingUp.values()]) {
      if (list.length <= 1) continue;
      list.sort((a, b) => a.cBox.cx - b.cBox.cx || a.cBox.top - b.cBox.top || a.idx - b.idx);
      const spread = Math.min(11, 52 / list.length);
      list.forEach((e, i) => {
        e.x1 = Math.max(e.pBox.left + 14, Math.min(e.pBox.right - 14, e.pBox.cx + (i - (list.length - 1) / 2) * spread));
      });
    }
    for (const list of [...incomingDown.values(), ...incomingUp.values()]) {
      if (list.length <= 1) continue;
      list.sort((a, b) => a.pBox.cx - b.pBox.cx || a.pBox.bottom - b.pBox.bottom || a.idx - b.idx);
      const spread = Math.min(12, 54 / list.length);
      list.forEach((e, i) => {
        e.x2 = clampIncomingXToAvoidLabel(e.cBox.cx + (i - (list.length - 1) / 2) * spread, e.cBox);
      });
    }

    const hLaneGroups = new Map();
    const vGutterGroups = new Map();

    const registerHLane = (key, edge, slotName, segX1, segX2) => {
      if (!hLaneGroups.has(key)) hLaneGroups.set(key, []);
      hLaneGroups.get(key).push({ edge, slotName, segX1, segX2 });
    };
    const registerVGutter = (gutterIdx, edge) => {
      if (!vGutterGroups.has(gutterIdx)) vGutterGroups.set(gutterIdx, []);
      vGutterGroups.get(gutterIdx).push(edge);
    };

    const assignGutterRoute = (edge, startCorr, endCorr) => {
      const { pBox, cBox, x1, x2, y1, y2 } = edge;
      const parentOnly = new Set([edge.parent.id]);
      const childOnly = new Set([edge.child.id]);
      const ySpanA = startCorr.meta ? startCorr.meta.mid : (edge.isUpward ? pBox.top - HITBOX_MARGIN - 2 : pBox.bottom + HITBOX_MARGIN + 2);
      const ySpanB = endCorr.meta ? endCorr.meta.mid : (edge.isUpward ? cBox.bottom + HITBOX_MARGIN + 2 : cBox.top - HITBOX_MARGIN - 2);
      const targetMidX = (x1 + x2) / 2;

      let bestGutterIdx = -1;
      let bestScore = Infinity;

      const exitStubOk = isVerticalClear(x1, y1, ySpanA, parentOnly);
      const entryStubOk = isVerticalClear(x2, ySpanB, y2, childOnly);

      if (exitStubOk && entryStubOk) {
        for (let gIdx = 0; gIdx < gutterMeta.length; gIdx += 1) {
          const gm = gutterMeta[gIdx];
          const gx = gm.x;
          if (!isVerticalClear(gx, ySpanA, ySpanB, null)) continue;
          if (!isHorizontalClear(ySpanA, x1, gx, null)) continue;
          if (!isHorizontalClear(ySpanB, gx, x2, null)) continue;
          const detour = Math.abs(gx - x1) + Math.abs(gx - x2);
          const outerPenalty = gm.isOuter ? 18 : 0;
          const narrowPenalty = gm.maxX - gm.minX < 10 ? 8 : 0;
          const score = detour + Math.abs(gx - targetMidX) * 0.1 + outerPenalty + narrowPenalty;
          if (score < bestScore) {
            bestScore = score;
            bestGutterIdx = gIdx;
          }
        }
      }

      if (bestGutterIdx === -1) {
        const maxObsRight = Math.max(...hitboxObstacles.map((ob) => ob.right), stageW - 40);
        const safeRightX = maxObsRight + HITBOX_MARGIN + 14;
        gutterMeta.push({ x: safeRightX, minX: safeRightX - 4, maxX: safeRightX + 120, isOuter: true });
        bestGutterIdx = gutterMeta.length - 1;
      }

      edge.routeType = 'gutter_routed';
      edge.hStartKey = startCorr.key;
      edge.hStartMeta = startCorr.meta;
      edge.hEndKey = endCorr.key;
      edge.hEndMeta = endCorr.meta;
      edge.gutterIdx = bestGutterIdx;
      edge.gutterX = gutterMeta[bestGutterIdx].x;

      registerHLane(edge.hStartKey, edge, 'laneStartY', x1, edge.gutterX);
      if (edge.hEndKey !== edge.hStartKey) {
        registerHLane(edge.hEndKey, edge, 'laneEndY', edge.gutterX, x2);
      } else {
        edge.laneEndY = undefined;
      }
      registerVGutter(bestGutterIdx, edge);
    };

    // 1. Clasificación estricta de rutas (direct -> single_corridor -> gutter_routed, soporta ↓ y ↑)
    for (const edge of rawEdges) {
      const { pBox, cBox, x1, x2, y1, y2, isUpward } = edge;
      const bothExclude = new Set([edge.parent.id, edge.child.id]);
      const parentOnly = new Set([edge.parent.id]);
      const childOnly = new Set([edge.child.id]);
      const pPos = sortedTiers.indexOf(pBox.tier);
      const cPos = sortedTiers.indexOf(cBox.tier);
      const isForward = !isUpward && cBox.top > pBox.bottom + HITBOX_MARGIN * 2 && cPos > pPos;
      const isUpDirect = isUpward && pBox.top > cBox.bottom + HITBOX_MARGIN * 2 && cPos < pPos;

      if (
        (isForward || isUpDirect) &&
        Math.abs(x1 - x2) < 6 &&
        isVerticalBandClear(Math.min(x1, x2), Math.max(x1, x2), Math.min(y1, y2), Math.max(y1, y2), bothExclude)
      ) {
        edge.routeType = 'direct';
        continue;
      }

      const startCorr = isUpward ? getCorridorBeforeTier(pBox.tier) : getCorridorAfterTier(pBox.tier);
      const endCorr = isUpward ? getCorridorAfterTier(cBox.tier) : getCorridorBeforeTier(cBox.tier);

      let chosenSingleCorr = null;
      if (isForward || isUpDirect) {
        const loPos = Math.min(pPos, cPos);
        const hiPos = Math.max(pPos, cPos);
        const candidateKeys = [];
        for (let pos = loPos; pos < hiPos; pos += 1) {
          const k = `below:${sortedTiers[pos]}`;
          if (!candidateKeys.includes(k)) candidateKeys.push(k);
        }
        for (const ck of candidateKeys) {
          const meta = corridors.get(ck);
          if (!meta) continue;
          const testY = meta.mid;
          if (!isUpward && (testY < pBox.bottom + HITBOX_MARGIN || testY > cBox.top - HITBOX_MARGIN)) continue;
          if (isUpward && (testY > pBox.top - HITBOX_MARGIN || testY < cBox.bottom + HITBOX_MARGIN)) continue;
          if (!isVerticalClear(x1, y1, testY, parentOnly)) continue;
          if (!isHorizontalClear(testY, x1, x2, null)) continue;
          if (!isVerticalClear(x2, testY, y2, childOnly)) continue;
          chosenSingleCorr = { key: ck, meta };
          break;
        }
      }

      if (chosenSingleCorr) {
        edge.routeType = 'single_corridor';
        edge.hKey = chosenSingleCorr.key;
        edge.hMeta = chosenSingleCorr.meta;
        registerHLane(chosenSingleCorr.key, edge, 'laneY', x1, x2);
        continue;
      }

      assignGutterRoute(edge, startCorr, endCorr);
    }

    // Reordenar puertos de salida/entrada separando flechas ↓ y ↑ para evitar cruces
    for (const list of [...outgoingDown.values(), ...outgoingUp.values()]) {
      if (list.length <= 1) continue;
      const departX = (e) => (e.routeType === 'gutter_routed' && Number.isFinite(e.gutterX) ? e.gutterX : e.x2);
      list.sort((a, b) => departX(a) - departX(b) || a.cBox.top - b.cBox.top || a.idx - b.idx);
      const spread = Math.min(11, 52 / list.length);
      list.forEach((e, i) => {
        e.x1 = Math.max(e.pBox.left + 14, Math.min(e.pBox.right - 14, e.pBox.cx + (i - (list.length - 1) / 2) * spread));
      });
    }
    for (const list of [...incomingDown.values(), ...incomingUp.values()]) {
      if (list.length <= 1) continue;
      const arriveX = (e) => (e.routeType === 'gutter_routed' && Number.isFinite(e.gutterX) ? e.gutterX : e.x1);
      list.sort((a, b) => arriveX(a) - arriveX(b) || a.pBox.bottom - b.pBox.bottom || a.idx - b.idx);
      const spread = Math.min(12, 54 / list.length);
      list.forEach((e, i) => {
        e.x2 = clampIncomingXToAvoidLabel(e.cBox.cx + (i - (list.length - 1) / 2) * spread, e.cBox);
      });
    }

    // 2. Verificar espacio en pasillos horizontales y verticales
    const corridorExpansions = new Map();
    let aboveExpansion = 0;

    for (const [key, items] of hLaneGroups.entries()) {
      const meta = corridors.get(key);
      if (!meta) continue;
      const count = items.length;
      const neededSpan = count > 1 ? (count - 1) * MIN_LANE_STEP + 4 : 12;
      if (meta.rawSpan < neededSpan) {
        const delta = Math.ceil(neededSpan - meta.rawSpan);
        if (meta.tierA >= 0 && meta.tierB >= 0) {
          corridorExpansions.set(meta.tierA, Math.max(corridorExpansions.get(meta.tierA) || 0, delta));
        } else if (key.startsWith('above:')) {
          aboveExpansion = Math.max(aboveExpansion, delta);
        }
      }
    }

    if (dryRun) {
      return { corridorExpansions, aboveExpansion };
    }

    // 3. Asignar desplazamiento único por carril vertical respetando límites del pasillo
    for (const [gIdx, list] of vGutterGroups.entries()) {
      const gm = gutterMeta[gIdx];
      if (!gm) continue;
      list.sort((a, b) => a.pBox.bottom - b.pBox.bottom || a.cBox.top - b.cBox.top || a.idx - b.idx);
      const count = list.length;
      const availW = Math.max(0, gm.maxX - gm.minX);
      const step = count > 1 ? Math.min(6.5, availW / Math.max(1, count - 1)) : 0;
      list.forEach((edge, vIdx) => {
        const candidateX = gm.x + (vIdx - (count - 1) / 2) * step;
        edge.gutterX = Math.max(gm.minX, Math.min(gm.maxX, candidateX));
      });
    }

    // Actualizar segX1/segX2 tras ajustar gutterX para ordenamiento exacto en hLaneGroups
    for (const items of hLaneGroups.values()) {
      for (const item of items) {
        if (item.slotName === 'laneY') {
          item.segX1 = item.edge.x1;
          item.segX2 = item.edge.x2;
        } else if (item.slotName === 'laneStartY') {
          item.segX1 = item.edge.x1;
          item.segX2 = item.edge.gutterX;
        } else if (item.slotName === 'laneEndY') {
          item.segX1 = item.edge.gutterX;
          item.segX2 = item.edge.x2;
        }
      }
    }

    // 4. Ordenar aristas en cada hLaneGroups por (x1 < x2 ? 0 : 1, min(x1, x2), abs(x2 - x1)) con carriles Y >= 6px
    for (const [key, items] of hLaneGroups.entries()) {
      const meta = corridors.get(key);
      if (!meta) continue;
      items.sort((a, b) => {
        const dirA = a.segX1 < a.segX2 ? 0 : 1;
        const dirB = b.segX1 < b.segX2 ? 0 : 1;
        if (dirA !== dirB) return dirA - dirB;
        const minA = Math.min(a.segX1, a.segX2);
        const minB = Math.min(b.segX1, b.segX2);
        if (Math.abs(minA - minB) > 0.5) return minA - minB;
        const absA = Math.abs(a.segX2 - a.segX1);
        const absB = Math.abs(b.segX2 - b.segX1);
        if (Math.abs(absA - absB) > 0.5) return absA - absB;
        return a.edge.idx - b.edge.idx;
      });

      const dir0Items = items.filter((it) => it.segX1 < it.segX2);
      const dir1Items = items.filter((it) => it.segX1 >= it.segX2);
      // Invertir orden Y dentro del bloque left-to-right para evitar cruces en giros convergentes/divergentes
      const orderedForLanes = [...dir0Items.reverse(), ...dir1Items];

      const count = orderedForLanes.length;
      const availSpan = Math.max(0, meta.bottom - meta.top);
      const step = count > 1 ? Math.max(6, Math.min(8, availSpan / Math.max(1, count - 1))) : 0;
      const midY = (meta.top + meta.bottom) / 2;

      orderedForLanes.forEach((item, laneIdx) => {
        const laneOffset = (laneIdx - (count - 1) / 2) * step;
        const yCandidate = midY + laneOffset;
        item.edge[item.slotName] = Math.max(meta.top, Math.min(meta.bottom, yCandidate));
      });
    }

    // 5. Verificación final estricta contra hitboxes antes de emitir SVG
    let maxSvgW = stageW;
    let maxSvgH = stageH;
    for (const edge of rawEdges) {
      if (edge.routeType === 'single_corridor') {
        const cy = Number.isFinite(edge.laneY) ? edge.laneY : edge.hMeta?.mid;
        const parentOnly = new Set([edge.parent.id]);
        const childOnly = new Set([edge.child.id]);
        const inCorrSpan = edge.isUpward
          ? cy <= edge.pBox.top - HITBOX_MARGIN && cy >= edge.cBox.bottom + HITBOX_MARGIN
          : cy >= edge.pBox.bottom + HITBOX_MARGIN && cy <= edge.cBox.top - HITBOX_MARGIN;
        const ok =
          Number.isFinite(cy) &&
          inCorrSpan &&
          isVerticalClear(edge.x1, edge.y1, cy, parentOnly) &&
          isHorizontalClear(cy, edge.x1, edge.x2, null) &&
          isVerticalClear(edge.x2, cy, edge.y2, childOnly);
        if (!ok) {
          const fallbackCorr = edge.hMeta;
          if (fallbackCorr && isHorizontalClear(fallbackCorr.mid, edge.x1, edge.x2, null)) {
            edge.laneY = fallbackCorr.mid;
          } else {
            const startCorr = edge.isUpward ? getCorridorBeforeTier(edge.pBox.tier) : getCorridorAfterTier(edge.pBox.tier);
            const endCorr = edge.isUpward ? getCorridorAfterTier(edge.cBox.tier) : getCorridorBeforeTier(edge.cBox.tier);
            edge.routeType = 'gutter_routed';
            edge.laneStartY = startCorr.meta ? startCorr.meta.mid : (edge.isUpward ? edge.pBox.top - HITBOX_MARGIN - 4 : edge.pBox.bottom + HITBOX_MARGIN + 4);
            edge.laneEndY = endCorr.meta ? endCorr.meta.mid : (edge.isUpward ? edge.cBox.bottom + HITBOX_MARGIN + 4 : edge.cBox.top - HITBOX_MARGIN - 4);
            const maxObsRight = Math.max(...hitboxObstacles.map((ob) => ob.right), stageW - 40);
            edge.gutterX = maxObsRight + HITBOX_MARGIN + 16 + (edge.idx % 4) * 7;
          }
        }
      }
      if (edge.routeType === 'gutter_routed') {
        const yStart = Number.isFinite(edge.laneStartY) ? edge.laneStartY : edge.y1 + HITBOX_MARGIN + 4;
        const yEnd = Number.isFinite(edge.laneEndY) ? edge.laneEndY : edge.y2 - HITBOX_MARGIN - 4;
        const gx = edge.gutterX;
        if (
          !isVerticalClear(gx, yStart, yEnd, null) ||
          !isHorizontalClear(yStart, edge.x1, gx, null) ||
          !isHorizontalClear(yEnd, gx, edge.x2, null)
        ) {
          const maxObsRight = Math.max(...hitboxObstacles.map((ob) => ob.right), stageW - 40);
          edge.gutterX = maxObsRight + HITBOX_MARGIN + 16 + (edge.idx % 5) * 7;
          if (edge.hStartMeta) edge.laneStartY = edge.hStartMeta.mid;
          if (edge.hEndMeta) edge.laneEndY = edge.hEndMeta.mid;
        }
        if (Number.isFinite(edge.gutterX)) {
          maxSvgW = Math.max(maxSvgW, Math.ceil(edge.gutterX + 18));
        }
        maxSvgH = Math.max(maxSvgH, Math.ceil(Math.max(yStart, yEnd) + 18));
      }
    }

    rawEdges.forEach((edge) => {
      const { x1, y1, x2, y2 } = edge;
      if (![x1, y1, x2, y2].every(Number.isFinite)) return;
      let d = '';
      if (edge.routeType === 'direct') {
        if (Math.abs(x1 - x2) < 1.5) {
          d = `M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)}`;
        } else {
          const dy = (y2 >= y1 ? 1 : -1) * Math.max(18, Math.abs(y2 - y1) * 0.48);
          d = `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${x1.toFixed(1)} ${(y1 + dy).toFixed(1)}, ${x2.toFixed(1)} ${(y2 - dy).toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
        }
      } else if (edge.routeType === 'single_corridor') {
        const cy = Number.isFinite(edge.laneY) ? edge.laneY : (y1 + y2) / 2;
        d = buildRoundedOrthogonalPath(
          [
            { x: x1, y: y1 },
            { x: x1, y: cy },
            { x: x2, y: cy },
            { x: x2, y: y2 },
          ],
          10
        );
      } else {
        const yStart = Number.isFinite(edge.laneStartY) ? edge.laneStartY : (edge.isUpward ? y1 - HITBOX_MARGIN - 4 : y1 + HITBOX_MARGIN + 4);
        const yEnd = Number.isFinite(edge.laneEndY) ? edge.laneEndY : (edge.isUpward ? y2 + HITBOX_MARGIN + 4 : y2 - HITBOX_MARGIN - 4);
        const gx = Number.isFinite(edge.gutterX) ? edge.gutterX : (x1 + x2) / 2;
        d = buildRoundedOrthogonalPath(
          [
            { x: x1, y: y1 },
            { x: x1, y: yStart },
            { x: gx, y: yStart },
            { x: gx, y: yEnd },
            { x: x2, y: yEnd },
            { x: x2, y: y2 },
          ],
          10
        );
      }
      edge.svgPathD = d;
    });

    emitRenderedEdges(rawEdges, maxSvgW, maxSvgH);

    return { corridorExpansions, aboveExpansion };
  };

  // Sincronización de alturas de fila por Tier + expansión dinámica de pasillos + dibujo SVG (anti-titileo)
  let _syncInProgress = false;
  let _lastSyncLayoutKey = '';
  let _lastDrawnSvgKey = '';

  const syncTiersAndDrawSvgConnectors = (forceSync = false) => {
    if (!stageEl.isConnected || !scrollCanvas.isConnected || _syncInProgress) return;
    _syncInProgress = true;
    try {
      const topbarH = Math.max(0, (topbar.offsetHeight || 48) + (balanceStrip?.offsetHeight || 0));
      if (bgLayer.isConnected && bgLayer.style.top !== `${topbarH}px`) {
        bgLayer.style.top = `${topbarH}px`;
      }

      const canvasSig = `${isHorizontal ? 'H' : 'V'}|${scrollCanvas.clientWidth}x${scrollCanvas.clientHeight}|${topbarH}|${nodeElById.size}`;
      const shouldMeasureLayout = forceSync || canvasSig !== _lastSyncLayoutKey;

      const branchHeaders = Array.from(rowIGrid.querySelectorAll('.tree-branch-header'));
      if (shouldMeasureLayout) {
        for (const bh of branchHeaders) {
          bh.style.minHeight = '';
          bh.style.marginBottom = '';
          bh.style.marginRight = '';
        }
        for (const [, groups] of tierGroupElsByTier.entries()) {
          for (const g of groups) {
            g.style.minHeight = '';
            g.style.minWidth = '';
            g.style.marginBottom = '';
            g.style.marginRight = '';
          }
        }

        if (!isHorizontal) {
          let maxHeaderH = 0;
          for (const bh of branchHeaders) {
            const hh = bh.offsetHeight;
            if (Number.isFinite(hh) && hh > maxHeaderH) maxHeaderH = hh;
          }
          if (maxHeaderH > 0) {
            const nextHeaderPx = `${maxHeaderH}px`;
            for (const bh of branchHeaders) bh.style.minHeight = nextHeaderPx;
          }

          for (const [, groups] of tierGroupElsByTier.entries()) {
            let maxH = 178;
            for (const g of groups) {
              if (!g.classList.contains('is-empty')) {
                const gh = g.offsetHeight;
                if (Number.isFinite(gh) && gh > maxH) maxH = gh;
              }
            }
            const nextTierPx = `${maxH}px`;
            for (const g of groups) {
              g.style.minHeight = nextTierPx;
              g.style.boxSizing = 'border-box';
            }
          }
        } else {
          for (const [, groups] of tierGroupElsByTier.entries()) {
            let maxW = 244;
            for (const g of groups) {
              if (!g.classList.contains('is-empty')) {
                const gw = g.offsetWidth;
                if (Number.isFinite(gw) && gw > maxW) maxW = gw;
              }
            }
            const nextTierW = `${maxW}px`;
            for (const g of groups) {
              g.style.minWidth = nextTierW;
              g.style.boxSizing = 'border-box';
            }
          }
        }
      }

      let stageW = Math.max(stageEl.scrollWidth || 0, stageEl.offsetWidth || 0, 1);
      let stageH = Math.max(stageEl.scrollHeight || 0, stageEl.offsetHeight || 0, 1);
      if (shouldMeasureLayout) {
        const dryMetrics = drawTreeSvgConnections(stageW, stageH, { dryRun: true });
        let layoutAdjusted = false;
        if (dryMetrics.aboveExpansion > 0) {
          for (const bh of branchHeaders) {
            if (isHorizontal) bh.style.marginRight = `${dryMetrics.aboveExpansion}px`;
            else bh.style.marginBottom = `${dryMetrics.aboveExpansion}px`;
          }
          layoutAdjusted = true;
        }
        for (const [tierKey, extraPx] of dryMetrics.corridorExpansions.entries()) {
          if (extraPx > 0 && tierGroupElsByTier.has(tierKey)) {
            for (const g of tierGroupElsByTier.get(tierKey)) {
              if (isHorizontal) g.style.marginRight = `${extraPx}px`;
              else g.style.marginBottom = `${extraPx}px`;
            }
            layoutAdjusted = true;
          }
        }
        if (layoutAdjusted) {
          stageW = Math.max(stageEl.scrollWidth || 0, stageEl.offsetWidth || 0, 1);
          stageH = Math.max(stageEl.scrollHeight || 0, stageEl.offsetHeight || 0, 1);
        }
        _lastSyncLayoutKey = canvasSig;
      }

      const drawSig = `${stageW}x${stageH}|${canvasSig}|${pendingConnectorAnim ? '1' : '0'}`;
      if (!forceSync && drawSig === _lastDrawnSvgKey && svgLayer.childNodes.length > 0) {
        return;
      }
      _lastDrawnSvgKey = drawSig;

      const shouldAnimateNow = pendingConnectorAnim;
      pendingConnectorAnim = false;
      syncZoomWrapSize(stageW, stageH);
      drawTreeSvgConnections(stageW, stageH, { animate: shouldAnimateNow });
    } finally {
      _syncInProgress = false;
    }
  };

  const updateZoomUi = () => {
    zoomResetBtn.textContent = `${Math.round(currentZoom * 100)}%`;
    zoomOutBtn.disabled = currentZoom <= TREE_ZOOM_MIN + 0.001;
    zoomInBtn.disabled = currentZoom >= TREE_ZOOM_MAX - 0.001;
  };

  const setTreeZoom = (nextVal, anchorClientPt = null) => {
    const prevZoom = currentZoom;
    const clamped = clampTreeZoom(nextVal);
    if (Math.abs(clamped - prevZoom) < 0.001) return;

    const canvasRect = scrollCanvas.getBoundingClientRect();
    const focusX = anchorClientPt ? anchorClientPt.x - canvasRect.left : canvasRect.width / 2;
    const focusY = anchorClientPt ? anchorClientPt.y - canvasRect.top : canvasRect.height / 2;
    const worldX = (scrollCanvas.scrollLeft + focusX) / prevZoom;
    const worldY = (scrollCanvas.scrollTop + focusY) / prevZoom;

    currentZoom = clamped;
    _zoomStateByCampaign.set(camp.id, currentZoom);
    updateZoomUi();

    const naturalW = Math.max(stageEl.scrollWidth || 0, stageEl.offsetWidth || 0, 1);
    const naturalH = Math.max(stageEl.scrollHeight || 0, stageEl.offsetHeight || 0, 1);
    syncZoomWrapSize(naturalW, naturalH);

    scrollCanvas.scrollLeft = Math.max(0, worldX * currentZoom - focusX);
    scrollCanvas.scrollTop = Math.max(0, worldY * currentZoom - focusY);

    if (svgLayer.childNodes.length === 0) {
      drawTreeSvgConnections(naturalW, naturalH);
    }
    saveScrollSnapshotForCampaign(camp.id);
    if (_openPopoverNodeId && _activePopoverEl) {
      const anchor = nodeElById.get(_openPopoverNodeId);
      if (anchor) positionPopoverNearAnchor(_activePopoverEl, anchor);
    }
  };
  applyZoomHandler = (val) => setTreeZoom(val, null);

  const buildTreeCtx = () => ({
    campId: camp.id,
    getZoom: () => currentZoom,
    setTreeZoom: (val, pt) => setTreeZoom(val, pt),
    saveScroll: () => saveScrollSnapshotForCampaign(camp.id),
    getNodeEl: (id) => nodeElById.get(id),
    positionPopover: (pop, anchor) => positionPopoverNearAnchor(pop, anchor),
    focusNodeInCanvas: (id) => focusNodeInCanvas(id),
    syncTiersAndDrawSvgConnectors: (force) => syncTiersAndDrawSvgConnectors(force),
    getTopbar: () => topbar,
    getBalanceStrip: () => balanceStrip,
  });

  if (canReuseShell) {
    if (_mountedTree.topbar && _mountedTree.topbar.parentNode === _mountedTree.shell) {
      _mountedTree.shell.replaceChild(topbar, _mountedTree.topbar);
    }
    if (_mountedTree.balanceStrip && _mountedTree.balanceStrip.parentNode === _mountedTree.shell) {
      _mountedTree.shell.replaceChild(balanceStrip, _mountedTree.balanceStrip);
    }
    _mountedTree.shell.classList.add('tree-no-flicker');
    _mountedTree.topbar = topbar;
    _mountedTree.balanceStrip = balanceStrip;
    _mountedTree.ctx = buildTreeCtx();

    // Sincronizar alturas de tier y conectores SVG síncronamente sobre el shell persistente (cero parpadeo)
    syncTiersAndDrawSvgConnectors(true);
    _mountedTree.lastObservedDims = `${scrollCanvas.clientWidth}x${scrollCanvas.clientHeight}|${topbar.offsetHeight}|${balanceStrip?.offsetHeight || 0}`;

    if (_tierResizeObserver) {
      _tierResizeObserver.disconnect();
      _tierResizeObserver.observe(scrollCanvas);
      _tierResizeObserver.observe(topbar);
      _tierResizeObserver.observe(balanceStrip);
    }

    const savedScroll = _scrollStateByCampaign.get(camp.id);
    if (savedScroll) {
      scrollCanvas.scrollTop = savedScroll.scrollTop;
      scrollCanvas.scrollLeft = savedScroll.scrollLeft;
    }

    if (_pendingFocusNodeId) {
      const targetId = _pendingFocusNodeId;
      _pendingFocusNodeId = null;
      focusNodeInCanvas(targetId);
    }
    if (_openPopoverNodeId) {
      if (visibleById.has(_openPopoverNodeId)) {
        const anchor = nodeElById.get(_openPopoverNodeId);
        const targetNode = visibleById.get(_openPopoverNodeId);
        if (anchor && targetNode) {
          openNodePopover(targetNode, anchor, { instant: true });
        }
      } else {
        closeActivePopover(false);
      }
    }
    if (_reopenBgPopoverForCampId === camp.id && bgBtn && bgBtn.isConnected) {
      _reopenBgPopoverForCampId = null;
      openTreeBgPopover(bgBtn);
    }
    if (_searchRestoreCaret) {
      const caret = _searchRestoreCaret;
      _searchRestoreCaret = null;
      if (searchInput.isConnected) {
        searchInput.focus();
        try {
          searchInput.setSelectionRange(caret.start, caret.end);
        } catch {
          // ignore
        }
      }
    }

    _skipTreeEntranceAnim = false;
    return;
  }

  // Drag-to-Pan con mouse en cualquier zona libre del árbol + Ctrl+Wheel Zoom (solo en montaje inicial)
  const panState = {
    active: false,
    startX: 0,
    startY: 0,
    startScrollLeft: 0,
    startScrollTop: 0,
    moved: false,
  };

  const stopPan = () => {
    if (!panState.active) return;
    panState.active = false;
    scrollCanvas.classList.remove('is-panning');
    scrollCanvas.style.cursor = 'grab';
  };

  const onCanvasMouseDown = (ev) => {
    if (ev.button !== 0) return;
    if (ev.target.closest('.tree-node-slim, .tree-popover, .tree-bg-popover, button, input, select, textarea, a, label')) {
      return;
    }
    hideTooltip();
    panState.active = true;
    panState.moved = false;
    panState.startX = ev.clientX;
    panState.startY = ev.clientY;
    panState.startScrollLeft = scrollCanvas.scrollLeft;
    panState.startScrollTop = scrollCanvas.scrollTop;
    scrollCanvas.classList.add('is-panning');
    scrollCanvas.style.cursor = 'grabbing';
    ev.preventDefault();
  };

  const onCanvasMouseMove = (ev) => {
    if (!panState.active) return;
    const dx = ev.clientX - panState.startX;
    const dy = ev.clientY - panState.startY;
    if (!panState.moved && (Math.abs(dx) > 3 || Math.abs(dy) > 3)) {
      panState.moved = true;
    }
    scrollCanvas.scrollLeft = Math.max(0, panState.startScrollLeft - dx);
    scrollCanvas.scrollTop = Math.max(0, panState.startScrollTop - dy);
  };

  const onCanvasWheel = (ev) => {
    if (ev.ctrlKey || ev.metaKey) {
      ev.preventDefault();
      const step = ev.deltaY < 0 ? 0.08 : -0.08;
      const ctx = _mountedTree?.ctx;
      const z = ctx ? ctx.getZoom() : currentZoom;
      if (ctx) {
        ctx.setTreeZoom(z + step, { x: ev.clientX, y: ev.clientY });
      } else {
        setTreeZoom(currentZoom + step, { x: ev.clientX, y: ev.clientY });
      }
      return;
    }
    if (ev.shiftKey && Math.abs(ev.deltaY) > 0 && Math.abs(ev.deltaX) === 0) {
      ev.preventDefault();
      scrollCanvas.scrollLeft = Math.max(0, scrollCanvas.scrollLeft + ev.deltaY);
    }
  };

  let scrollRaf = 0;
  const flushCanvasScroll = () => {
    scrollRaf = 0;
    const ctx = _mountedTree?.ctx;
    if (ctx) {
      ctx.saveScroll();
      if (_openPopoverNodeId && _activePopoverEl) {
        const anchor = ctx.getNodeEl(_openPopoverNodeId);
        if (anchor) ctx.positionPopover(_activePopoverEl, anchor);
      }
      return;
    }
    saveScrollSnapshotForCampaign(camp.id);
    if (_openPopoverNodeId && _activePopoverEl) {
      const anchor = nodeElById.get(_openPopoverNodeId);
      if (anchor) positionPopoverNearAnchor(_activePopoverEl, anchor);
    }
  };
  const onCanvasScroll = () => {
    if (scrollRaf) return;
    scrollRaf = window.requestAnimationFrame(flushCanvasScroll);
  };

  scrollCanvas.addEventListener('mousedown', onCanvasMouseDown);
  scrollCanvas.addEventListener('wheel', onCanvasWheel, { passive: false });
  scrollCanvas.addEventListener('scroll', onCanvasScroll, { passive: true });
  window.addEventListener('mousemove', onCanvasMouseMove);
  window.addEventListener('mouseup', stopPan);
  window.addEventListener('blur', stopPan);

  let resizeSyncRaf = null;
  const scheduleSync = (force = false) => {
    const isForce = force === true;
    const ctx = _mountedTree?.ctx;
    const curTopbar = ctx ? ctx.getTopbar() : topbar;
    const curStrip = ctx ? ctx.getBalanceStrip() : balanceStrip;
    const curDims = `${scrollCanvas.clientWidth}x${scrollCanvas.clientHeight}|${curTopbar?.offsetHeight || 0}|${curStrip?.offsetHeight || 0}`;
    const lastDims = _mountedTree ? _mountedTree.lastObservedDims : '';
    if (!isForce && curDims === lastDims && svgLayer.childNodes.length > 0) {
      return;
    }
    if (_mountedTree) {
      _mountedTree.lastObservedDims = curDims;
    }
    if (resizeSyncRaf !== null) return;
    resizeSyncRaf = window.requestAnimationFrame(() => {
      resizeSyncRaf = null;
      const latestCtx = _mountedTree?.ctx;
      if (latestCtx) {
        latestCtx.syncTiersAndDrawSvgConnectors(isForce);
        if (_openPopoverNodeId && _activePopoverEl) {
          const anchor = latestCtx.getNodeEl(_openPopoverNodeId);
          if (anchor) latestCtx.positionPopover(_activePopoverEl, anchor);
        }
      } else {
        syncTiersAndDrawSvgConnectors(isForce);
        if (_openPopoverNodeId && _activePopoverEl) {
          const anchor = nodeElById.get(_openPopoverNodeId);
          if (anchor) positionPopoverNearAnchor(_activePopoverEl, anchor);
        }
      }
    });
  };

  window.addEventListener('resize', scheduleSync);

  if (_tierResizeObserver) {
    _tierResizeObserver.disconnect();
    _tierResizeObserver = null;
  }
  if (typeof window.ResizeObserver === 'function') {
    _tierResizeObserver = new window.ResizeObserver(() => {
      scheduleSync();
    });
    _tierResizeObserver.observe(scrollCanvas);
    _tierResizeObserver.observe(topbar);
    _tierResizeObserver.observe(balanceStrip);
  }

  const unsubFocus = bus.on('mission.focus_node', ({ nodeId }) => {
    if (!nodeId) return;
    const ctx = _mountedTree?.ctx;
    if (ctx) {
      ctx.focusNodeInCanvas(nodeId);
    } else {
      focusNodeInCanvas(nodeId);
    }
  });

  const unsubModuleChanged = bus.on('module.changed', (payload) => {
    if (payload && payload.module !== 'missions') {
      _lastAnimatedTreeKey = '';
      _lastAnimatedStructuralKey = '';
      _skipTreeEntranceAnim = false;
      _mountedTree = null;
    }
    _reopenBgPopoverForCampId = null;
    closeActivePopover(true);
    closeActiveBgPopover();
  });

  _cleanupTreeListeners = () => {
    stopPan();
    scrollCanvas.removeEventListener('mousedown', onCanvasMouseDown);
    scrollCanvas.removeEventListener('wheel', onCanvasWheel);
    scrollCanvas.removeEventListener('scroll', onCanvasScroll);
    window.removeEventListener('mousemove', onCanvasMouseMove);
    window.removeEventListener('mouseup', stopPan);
    window.removeEventListener('blur', stopPan);
    window.removeEventListener('resize', scheduleSync);
    if (scrollRaf) {
      window.cancelAnimationFrame(scrollRaf);
      scrollRaf = 0;
    }
    if (resizeSyncRaf !== null) {
      window.cancelAnimationFrame(resizeSyncRaf);
      resizeSyncRaf = null;
    }
    if (_tierResizeObserver) {
      _tierResizeObserver.disconnect();
      _tierResizeObserver = null;
    }
    bgCtrl.destroy();
    unsubFocus();
    unsubModuleChanged();
    closeActivePopover(false);
    closeActiveBgPopover();
  };

  const shell = h(
    'div',
    { class: _skipTreeEntranceAnim ? 'tree-shell tree-no-flicker' : 'tree-shell' },
    topbar,
    balanceStrip,
    bgLayer,
    scrollCanvas
  );

  _mountedTree = {
    container,
    campId: camp.id,
    shell,
    topbar,
    balanceStrip,
    bgLayer,
    bgCtrl,
    scrollCanvas,
    stageZoomWrap,
    stageEl,
    svgLayer,
    rowIGrid,
    lastObservedDims: '',
    ctx: buildTreeCtx(),
  };

  container.appendChild(shell);

  // Sincronizar alturas de tier y conectores SVG antes del primer paint para evitar parpadeo
  syncTiersAndDrawSvgConnectors();
  _mountedTree.lastObservedDims = `${scrollCanvas.clientWidth}x${scrollCanvas.clientHeight}|${topbar.offsetHeight}|${balanceStrip?.offsetHeight || 0}`;

  // Restaurar scroll previo de esta campaña síncronamente
  const savedScroll = _scrollStateByCampaign.get(camp.id);
  if (savedScroll) {
    scrollCanvas.scrollTop = savedScroll.scrollTop;
    scrollCanvas.scrollLeft = savedScroll.scrollLeft;
  }

  window.requestAnimationFrame(() => {
    if (!stageEl.isConnected) return;
    if (savedScroll) {
      scrollCanvas.scrollTop = savedScroll.scrollTop;
      scrollCanvas.scrollLeft = savedScroll.scrollLeft;
    }
    if (_pendingFocusNodeId) {
      const targetId = _pendingFocusNodeId;
      _pendingFocusNodeId = null;
      focusNodeInCanvas(targetId);
    }
    if (_openPopoverNodeId && visibleById.has(_openPopoverNodeId)) {
      const anchor = nodeElById.get(_openPopoverNodeId);
      const targetNode = visibleById.get(_openPopoverNodeId);
      if (anchor && targetNode) {
        openNodePopover(targetNode, anchor, { instant: _skipTreeEntranceAnim });
      }
    }
    if (_reopenBgPopoverForCampId === camp.id && bgBtn && bgBtn.isConnected) {
      _reopenBgPopoverForCampId = null;
      openTreeBgPopover(bgBtn);
    }
  });

  if (document.fonts && typeof document.fonts.ready?.then === 'function') {
    document.fonts.ready.then(() => {
      if (stageEl.isConnected) {
        scheduleSync();
      }
    });
  }

  if (_searchRestoreCaret) {
    const caret = _searchRestoreCaret;
    _searchRestoreCaret = null;
    window.requestAnimationFrame(() => {
      if (searchInput.isConnected) {
        searchInput.focus();
        try {
          searchInput.setSelectionRange(caret.start, caret.end);
        } catch {
          // ignore
        }
      }
    });
  }

  _skipTreeEntranceAnim = false;
}
