/**
 * AEGIS // TERMINAL — Store reactivo, Bus de Eventos JS, Simulador Real de Atributos, Decretos y pila Undo/Redo (50 acciones).
 */

import { callBootstrap, callDispatch, setMediaBaseUrl } from './bridge-client.js';
import { normalizeMediaCrop, setFeatureFlagsSnapshot } from './dom.js';

export { normalizeMediaCrop };

const MAX_UNDO_STEPS = 50;

class JsEventBus {
  constructor() {
    this._map = new Map();
  }

  on(event, fn) {
    if (!this._map.has(event)) {
      this._map.set(event, new Set());
    }
    this._map.get(event).add(fn);
    return () => this.off(event, fn);
  }

  off(event, fn) {
    const set = this._map.get(event);
    if (set) set.delete(fn);
  }

  emit(event, payload = {}) {
    const specific = this._map.get(event);
    if (specific) {
      for (const fn of [...specific]) {
        fn(payload, event);
      }
    }
    const wildcard = this._map.get('*');
    if (wildcard) {
      for (const fn of [...wildcard]) {
        fn(payload, event);
      }
    }
  }
}

export const bus = new JsEventBus();

export function getAppLanguage() {
  return store?.config?.ui_prefs?.language === 'en' ? 'en' : 'es';
}

export function t(esText, enText) {
  return getAppLanguage() === 'en' ? (enText ?? esText) : esText;
}

export const ATTRIBUTE_LABELS = Object.freeze({
  intellect: 'Intelecto',
  strategy: 'Estrategia',
  finance: 'Finanzas',
  discipline: 'Disciplina',
  creativity: 'Creatividad',
  vitality: 'Vitalidad / Constancia',
});

export const ATTRIBUTE_LABELS_EN = Object.freeze({
  intellect: 'Intellect',
  strategy: 'Strategy',
  finance: 'Finance',
  discipline: 'Discipline',
  creativity: 'Creativity',
  vitality: 'Vitality / Consistency',
});

export const PRO_ATTRIBUTE_LABELS = Object.freeze({
  intellect: 'Foco & Análisis',
  strategy: 'Estrategia',
  finance: 'Finanzas',
  discipline: 'Constancia',
  creativity: 'Conocimiento',
  vitality: 'Bienestar',
});

export const PRO_ATTRIBUTE_LABELS_EN = Object.freeze({
  intellect: 'Focus & Analysis',
  strategy: 'Strategy',
  finance: 'Finance',
  discipline: 'Consistency',
  creativity: 'Knowledge',
  vitality: 'Wellbeing',
});

export function getAttributeLabel(key) {
  const en = getAppLanguage() === 'en';
  if (isProMode()) {
    return (en ? PRO_ATTRIBUTE_LABELS_EN[key] : PRO_ATTRIBUTE_LABELS[key])
      || (en ? ATTRIBUTE_LABELS_EN[key] : ATTRIBUTE_LABELS[key])
      || key;
  }
  return (en ? ATTRIBUTE_LABELS_EN[key] : ATTRIBUTE_LABELS[key]) || key;
}

export function getBranchTheme(key) {
  const base = BRANCH_THEMES[key] || BRANCH_THEMES.intellect;
  const en = getAppLanguage() === 'en';
  if (!isProMode()) {
    return en
      ? {
          ...base,
          label: ATTRIBUTE_LABELS_EN[key] || base.label,
          branchTitle: base.branchTitleEn || base.branchTitle,
          subtitle: base.subtitleEn || base.subtitle,
        }
      : base;
  }
  const proBranchMap = {
    intellect: t('Área Analítica', 'Analytical Track'),
    strategy: t('Área Estratégica', 'Strategic Track'),
    finance: t('Área Financiera', 'Financial Track'),
    discipline: t('Área Operativa', 'Operations Track'),
    creativity: t('Base Documental', 'Knowledge Base'),
    vitality: t('Salud & Energía', 'Health & Energy'),
  };
  return {
    ...base,
    label: getAttributeLabel(key),
    branchTitle: proBranchMap[key] || (en ? base.branchTitleEn || base.branchTitle : base.branchTitle),
    subtitle: en ? base.subtitleEn || base.subtitle : base.subtitle,
  };
}

export const BRANCH_THEMES = Object.freeze({
  intellect: {
    key: 'intellect',
    label: 'Intelecto',
    branchTitle: 'Rama Académica',
    branchTitleEn: 'Academic Branch',
    subtitle: 'Estudio y dominio técnico',
    subtitleEn: 'Study and technical mastery',
    color: '#38BDF8',
    colorDark: '#0284C7',
    gradient: 'linear-gradient(135deg, #0284C7 0%, #38BDF8 100%)',
    icon: 'brain',
    className: 'branch-intellect',
  },
  strategy: {
    key: 'strategy',
    label: 'Estrategia',
    branchTitle: 'Rama de Proyectos',
    branchTitleEn: 'Projects Branch',
    subtitle: 'Planificación y metas clave',
    subtitleEn: 'Planning and key milestones',
    color: '#FBBF24',
    colorDark: '#B45309',
    gradient: 'linear-gradient(135deg, #B45309 0%, #FBBF24 100%)',
    icon: 'crown',
    className: 'branch-strategy',
  },
  finance: {
    key: 'finance',
    label: 'Finanzas',
    branchTitle: 'Rama Financiera',
    branchTitleEn: 'Finance Branch',
    subtitle: 'Ahorro y patrimonio real',
    subtitleEn: 'Savings and real net worth',
    color: '#34D399',
    colorDark: '#047857',
    gradient: 'linear-gradient(135deg, #047857 0%, #34D399 100%)',
    icon: 'piggy',
    className: 'branch-finance',
  },
  discipline: {
    key: 'discipline',
    label: 'Disciplina',
    branchTitle: 'Rama de Hábitos',
    branchTitleEn: 'Habits Branch',
    subtitle: 'Constancia y rachas activas',
    subtitleEn: 'Consistency and active streaks',
    color: '#A78BFA',
    colorDark: '#6D28D9',
    gradient: 'linear-gradient(135deg, #6D28D9 0%, #A78BFA 100%)',
    icon: 'flame',
    className: 'branch-discipline',
  },
  creativity: {
    key: 'creativity',
    label: 'Creatividad',
    branchTitle: 'Rama de Códice',
    branchTitleEn: 'Codex Branch',
    subtitle: 'Escritura y creación de mundos',
    subtitleEn: 'Writing and worldbuilding',
    color: '#FB7185',
    colorDark: '#BE123C',
    gradient: 'linear-gradient(135deg, #BE123C 0%, #FB7185 100%)',
    icon: 'feather',
    className: 'branch-creativity',
  },
  vitality: {
    key: 'vitality',
    label: 'Vitalidad / Constancia',
    branchTitle: 'Rama de Vitalidad',
    branchTitleEn: 'Vitality Branch',
    subtitle: 'Salud, energía física y descanso',
    subtitleEn: 'Health, physical energy, and recovery',
    color: '#2DD4BF',
    colorDark: '#0F766E',
    gradient: 'linear-gradient(135deg, #0F766E 0%, #2DD4BF 100%)',
    icon: 'activity',
    className: 'branch-vitality',
  },
});

export const PLAYER_EMBLEMS = Object.freeze([
  { id: 'AEGIS-01', label: 'Núcleo Apex', labelEn: 'Apex Core', icon: 'crest-hub', tone: 'cyan' },
  { id: 'CROWN-02', label: 'Estandarte Valor', labelEn: 'Valor Crest', icon: 'crest-valor', tone: 'gold' },
  { id: 'BRAIN-03', label: 'Prisma Analítico', labelEn: 'Analytic Prism', icon: 'crest-academy', tone: 'indigo' },
  { id: 'FLAME-04', label: 'Pulso Constante', labelEn: 'Steady Pulse', icon: 'crest-vital', tone: 'rose' },
  { id: 'COMPASS-05', label: 'Brújula Norte', labelEn: 'North Compass', icon: 'crest-growth', tone: 'emerald' },
  { id: 'GEM-06', label: 'Folio & Compás', labelEn: 'Folio & Compass', icon: 'crest-wiki', tone: 'gold' },
]);

function safeNum(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

export const RPG_FIXED_LEVEL_TIERS = Object.freeze([
  { level: 0, title: 'Recién Llegado', titleEn: 'Newcomer', xpReq: 0, minTasks: 0, minNodes: 0, minStreak: 0, note: 'Inicio limpio de cuenta y trayectoria', noteEn: 'Clean start for account and progression' },
  { level: 1, title: 'Iniciado', titleEn: 'Initiate', xpReq: 15, minTasks: 0, minNodes: 0, minStreak: 0, note: 'Primer paso registrado en el sistema', noteEn: 'First recorded step in the system' },
  { level: 2, title: 'Aprendiz Táctico', titleEn: 'Tactical Apprentice', xpReq: 400, minTasks: 8, minNodes: 0, minStreak: 0, note: 'Primer hábito de ejecución constante', noteEn: 'First consistent execution habit' },
  { level: 3, title: 'Operador de Campo', titleEn: 'Field Operator', xpReq: 1000, minTasks: 20, minNodes: 2, minStreak: 0, note: 'Avance concreto en el Árbol de Objetivos', noteEn: 'Concrete progress on the Objective Tree' },
  { level: 4, title: 'Estratega', titleEn: 'Strategist', xpReq: 2000, minTasks: 40, minNodes: 5, minStreak: 3, note: 'Ejecución disciplinada multisistema', noteEn: 'Disciplined multi-system execution' },
  { level: 5, title: 'Veterano Aegis', titleEn: 'Aegis Veteran', xpReq: 3500, minTasks: 75, minNodes: 10, minStreak: 7, note: 'Semana completa sostenida sin quiebres', noteEn: 'Full week sustained without breaks' },
  { level: 6, title: 'Comandante', titleEn: 'Commander', xpReq: 5600, minTasks: 120, minNodes: 16, minStreak: 14, note: 'Dos semanas de constancia y metas altas', noteEn: 'Two weeks of consistency and high targets' },
  { level: 7, title: 'Maestro Arquitecto', titleEn: 'Master Architect', xpReq: 8500, minTasks: 180, minNodes: 25, minStreak: 21, note: 'Maestría prolongada verificada', noteEn: 'Verified long-term mastery' },
  { level: 8, title: 'Soberano AEGIS', titleEn: 'AEGIS Sovereign', xpReq: 12500, minTasks: 260, minNodes: 35, minStreak: 30, note: 'Élite histórica de disciplina total', noteEn: 'Historic elite of total discipline' },
]);

export function getGlobalLevelProgress(totalXpRaw, csOverride = null) {
  const totalXp = Math.max(0, Math.round(safeNum(totalXpRaw, 0)));
  const cs = csOverride || store?.commandState || {};
  const ledger = Array.isArray(cs.ledger) ? cs.ledger.filter((e) => !e.deleted_at) : [];
  let doneEvents = 0;
  for (const ev of ledger) {
    if (ev.type === 'task.completed' || ev.type === 'habit.incremented') doneEvents += 1;
  }
  const activeTasks = Array.isArray(cs.tasks) ? cs.tasks.filter((t) => !t.deleted_at) : [];
  const habitCountSum = activeTasks
    .filter((t) => t.category === 'habit')
    .reduce((acc, t) => acc + Math.max(0, Number(t.habit_count) || 0), 0);
  const completedTasks = Math.max(doneEvents, habitCountSum);

  let completedNodes = 0;
  for (const camp of cs.campaigns?.items || []) {
    if (camp.deleted_at) continue;
    for (const node of camp.nodes || []) {
      if (!node.deleted_at && node.completed) completedNodes += 1;
    }
  }
  const streakCount = Math.max(0, Number(cs.operator?.streak?.count) || 0);

  const metrics = { totalXp, completedTasks, completedNodes, streakCount };
  const tiersStatus = RPG_FIXED_LEVEL_TIERS.map((tier) => {
    const metXp = totalXp >= tier.xpReq;
    const metTasks = completedTasks >= tier.minTasks;
    const metNodes = completedNodes >= tier.minNodes;
    const metStreak = streakCount >= tier.minStreak;
    return {
      ...tier,
      title: t(tier.title, tier.titleEn),
      note: t(tier.note, tier.noteEn),
      metXp,
      metTasks,
      metNodes,
      metStreak,
      unlocked: metXp && metTasks && metNodes && metStreak,
    };
  });

  let earnedIdx = 0;
  for (let i = 0; i < tiersStatus.length; i += 1) {
    if (tiersStatus[i].unlocked) {
      earnedIdx = i;
    } else {
      break;
    }
  }
  const curTier = tiersStatus[earnedIdx];
  const nextTier = tiersStatus[earnedIdx + 1] || null;
  const baseXp = curTier.xpReq;
  const targetXp = nextTier ? nextTier.xpReq : curTier.xpReq + 4000;
  const span = Math.max(1, targetXp - baseXp);
  const inTierXp = Math.max(0, totalXp - baseXp);
  const pct = Math.max(4, Math.min(100, Math.round((inTierXp / span) * 100)));

  const locale = getAppLanguage() === 'en' ? 'en-US' : 'es-AR';
  const blockingReasons = [];
  if (nextTier) {
    if (!nextTier.metXp) blockingReasons.push(`${Math.max(0, nextTier.xpReq - totalXp).toLocaleString(locale)} XP`);
    if (!nextTier.metTasks) blockingReasons.push(t(`${Math.max(0, nextTier.minTasks - completedTasks)} tareas/hábitos`, `${Math.max(0, nextTier.minTasks - completedTasks)} tasks/habits`));
    if (!nextTier.metNodes) blockingReasons.push(t(`${Math.max(0, nextTier.minNodes - completedNodes)} nodos del Árbol`, `${Math.max(0, nextTier.minNodes - completedNodes)} tree nodes`));
    if (!nextTier.metStreak) blockingReasons.push(t(`racha de ${nextTier.minStreak} días (actual: ${streakCount}d)`, `${nextTier.minStreak}-day streak (current: ${streakCount}d)`));
  }

  return {
    totalXp,
    level: curTier.level,
    title: curTier.title,
    currentXp: inTierXp,
    nextXp: span,
    nextTotalXpReq: targetXp,
    pct,
    curTier,
    nextTier,
    tiersStatus,
    metrics,
    blockingReasons,
  };
}

export const DIFFICULTY_META = Object.freeze({
  low: { label: 'Tarea Rápida (~15m)', shortLabel: 'Rápida ~15m', xp: 15, credits: 10 },
  medium: { label: 'Tarea Estándar (~45m)', shortLabel: 'Estándar ~45m', xp: 35, credits: 25 },
  high: { label: 'Misión Profunda (+90m)', shortLabel: 'Profunda +90m', xp: 75, credits: 50 },
});

export const SPEED_PRESETS = Object.freeze([
  { speed: 1, label: '1x', minutes: 15, bonusText: 'Ritmo ligero (15m)', desc: 'Velocidad 1x · Bloque ágil de 15 min', xpBonusPct: 0 },
  { speed: 2, label: '2x', minutes: 20, bonusText: 'Foco ágil (20m)', desc: 'Velocidad 2x · Bloque de 20 min (+5% XP)', xpBonusPct: 5 },
  { speed: 3, label: '3x', minutes: 25, bonusText: 'Pomodoro estándar (25m)', desc: 'Velocidad 3x · Pomodoro clásico de 25 min (+10% XP)', xpBonusPct: 10 },
  { speed: 4, label: '4x', minutes: 35, bonusText: 'Inmersión táctica (35m)', desc: 'Velocidad 4x · Sesión extendida de 35 min (+18% XP)', xpBonusPct: 18 },
  { speed: 5, label: '5x', minutes: 50, bonusText: 'Foco profundo (50m · +30% XP)', desc: 'Velocidad 5x · Foco profundo de 50 min (+30% XP)', xpBonusPct: 30 },
]);

export const ATTRIBUTE_BONUS_META = Object.freeze({
  intellect: {
    pctPerLevel: 8,
    shortLabel: 'XP en Reloj de Enfoque',
    describe: (lvl) => `+${lvl * 8}% XP extra en sesiones del Reloj de Enfoque`,
  },
  discipline: {
    pctPerLevel: 6,
    shortLabel: 'Créditos ◈ en tareas y Estabilidad',
    describe: (lvl) => `+${lvl * 6}% CR en tareas diarias y +${lvl * 3}% base de Estabilidad`,
  },
  strategy: {
    pctPerLevel: 7,
    shortLabel: 'Recompensas del Árbol y Decretos',
    describe: (lvl) => `+${lvl * 7}% recompensas en el Árbol · ${Math.min(3, 2 + Math.floor(lvl / 2))} ranuras de Decreto`,
  },
  finance: {
    pctPerLevel: 5,
    shortLabel: 'Dividendo por Ahorro > 20%',
    describe: (lvl) => `+${lvl * 15} CR semanales cuando tu ahorro real supera el 20%`,
  },
  creativity: {
    pctPerLevel: 8,
    shortLabel: 'Bono XP por expandir la Wiki',
    describe: (lvl) => `+${lvl * 8}% XP al redactar y enlazar fichas en el Códice`,
  },
  vitality: {
    pctPerLevel: 6,
    shortLabel: 'Recuperación y constancia física',
    describe: (lvl) => `+${lvl * 6}% recuperación de energía y resistencia diaria`,
  },
});

export const DECREE_CATALOG = Object.freeze([
  {
    id: 'exam_focus',
    title: 'Enfoque de Exámenes',
    desc: 'Prioridad académica total en bloques de estudio y lectura técnica.',
    effectDesc: '+25% XP Intelecto · +10% Foco en sesiones de estudio',
    effectLabel: '+25% XP Intelecto · +10% Foco',
    badge: '+25% INT',
    attribute: 'intellect',
    xpBonusPct: 15,
    crBonusPct: 0,
    stabilityBonus: 4,
    icon: 'flask',
  },
  {
    id: 'savings_mode',
    title: 'Modo Ahorro Inteligente',
    desc: 'Control estricto de gastos variables y fortalecimiento del fondo personal.',
    effectDesc: '+20% Bono Finanzas · +15% Créditos de Tienda',
    effectLabel: '+20% Bono Finanzas · +15% CR',
    badge: '+15% CR',
    attribute: 'finance',
    xpBonusPct: 8,
    crBonusPct: 15,
    stabilityBonus: 5,
    icon: 'bank',
  },
  {
    id: 'creative_surge',
    title: 'Impulso de Códice',
    desc: 'Expansión intensiva de personajes, facciones y apuntes relacionales.',
    effectDesc: '+25% XP Creatividad al documentar y conectar la Wiki',
    effectLabel: '+25% XP Creatividad y Wiki',
    badge: '+25% WIKI',
    attribute: 'creativity',
    xpBonusPct: 14,
    crBonusPct: 5,
    stabilityBonus: 3,
    icon: 'sparkle',
  },
  {
    id: 'iron_discipline',
    title: 'Rutina de Hierro',
    desc: 'Protege la racha diaria y refuerza la constancia en hábitos clave.',
    effectDesc: '+12% Estabilidad diaria · +15% CR en tareas',
    effectLabel: '+12% Estabilidad · +15% CR',
    badge: '+12% EST',
    attribute: 'discipline',
    xpBonusPct: 10,
    crBonusPct: 15,
    stabilityBonus: 12,
    icon: 'shield',
  },
  {
    id: 'campaign_push',
    title: 'Avance de Campaña',
    desc: 'Concentra esfuerzos en destrabar nodos del Árbol de Objetivos.',
    effectDesc: '+20% Recompensas de XP y CR en el Árbol de Objetivos',
    effectLabel: '+20% Recompensas de Árbol',
    badge: '+20% ÁRBOL',
    attribute: 'strategy',
    xpBonusPct: 12,
    crBonusPct: 12,
    stabilityBonus: 4,
    icon: 'crown',
  },
]);

function loadSavedDecrees() {
  try {
    const raw = window.localStorage.getItem('aegis_active_decrees');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.filter((id) => DECREE_CATALOG.some((d) => d.id === id)).slice(0, 3);
      }
    }
  } catch (_e) {
    // Fallback en memoria si localStorage está restringido
  }
  return ['exam_focus', 'savings_mode'];
}

function loadSavedPrivacyMode() {
  try {
    return window.localStorage.getItem('aegis_privacy_mode') === '1';
  } catch (_e) {
    return false;
  }
}

function loadSavedAppMode() {
  try {
    const val = window.localStorage.getItem('aegis_app_mode');
    return val === 'pro' ? 'pro' : 'rpg';
  } catch (_e) {
    return 'rpg';
  }
}

function loadSavedAnimations() {
  try {
    const val = window.localStorage.getItem('aegis_animations');
    return val === 'subtle' || val === 'reduced' ? val : 'full';
  } catch (_e) {
    return 'full';
  }
}

export const THEMES = Object.freeze([
  {
    id: 'theme-night',
    name: 'Night (Apex vNext)',
    nameEn: 'Night (Apex vNext)',
    shortName: 'Night',
    shortNameEn: 'Night',
    mode: 'dark',
    motif: 'night',
    desc: 'Oscuro arquitectónico con planos tonales profundos, radios concéntricos y cero líneas duras.',
    descEn: 'Architectural dark with layered tonal elevation, concentric radii, and zero harsh borders.',
    swatches: ['#0B0C10', '#12141A', '#191C24', '#8B5CF6'],
  },
  {
    id: 'theme-paper',
    name: 'Paper (Apex vNext)',
    nameEn: 'Paper (Apex vNext)',
    shortName: 'Paper',
    shortNameEn: 'Paper',
    mode: 'light',
    motif: 'paper',
    desc: 'Claro cálido tipo estudio editorial sobre papel hueso, tarjetas puras y contraste sereno.',
    descEn: 'Warm editorial studio light on bone paper, pure cards, and calm crisp contrast.',
    swatches: ['#E9E8E1', '#F6F5F0', '#FFFFFF', '#34D399'],
  },
  {
    id: 'theme-obsidian',
    name: 'Moderno Oscuro',
    nameEn: 'Modern Dark',
    shortName: 'Oscuro',
    shortNameEn: 'Dark',
    mode: 'dark',
    motif: 'obsidian',
    desc: 'Superficie mate precisa con contraste nítido y acento azul cristal.',
    descEn: 'Precise matte surface with crisp contrast and crystal blue accent.',
    swatches: ['#0C0D10', '#14161C', '#38BDF8', '#F1F5F9'],
  },
  {
    id: 'theme-dusk',
    name: 'Gris Crepúsculo',
    nameEn: 'Dusk Slate',
    shortName: 'Crepúsculo',
    shortNameEn: 'Dusk',
    mode: 'dark',
    motif: 'dusk',
    desc: 'Gris pizarra equilibrado y suave para evitar fatiga en jornadas largas.',
    descEn: 'Balanced soft slate gray to reduce eye strain during long sessions.',
    swatches: ['#252932', '#2E333E', '#60A5FA', '#EDF2F7'],
  },
  {
    id: 'theme-daylight',
    name: 'Modo Claro',
    nameEn: 'Daylight Mode',
    shortName: 'Claro',
    shortNameEn: 'Light',
    mode: 'light',
    motif: 'daylight',
    desc: 'Estudio luminoso de día con paneles blancos elevados y tinta profunda.',
    descEn: 'Bright daylight studio with elevated white panels and deep ink.',
    swatches: ['#F4F6F9', '#FFFFFF', '#0284C7', '#0F172A'],
  },
  {
    id: 'theme-sepia',
    name: 'Papel Editorial',
    nameEn: 'Editorial Paper',
    shortName: 'Sepia',
    shortNameEn: 'Sepia',
    mode: 'light',
    motif: 'sepia',
    desc: 'Papel marfil cálido, tinta espresso y acentos terracota y bosque.',
    descEn: 'Warm ivory paper, espresso ink, and terracotta & forest accents.',
    swatches: ['#EFE8DA', '#FAF5EB', '#8B4513', '#2A211B'],
  },
  {
    id: 'theme-victorian',
    name: 'Época Victoriana',
    nameEn: 'Victorian Era',
    shortName: 'Victoriano',
    shortNameEn: 'Victorian',
    mode: 'dark',
    motif: 'victorian',
    desc: 'Caoba profunda, bronce dorado, burdeos clásico y filigrana ilustrada.',
    descEn: 'Deep mahogany, gilded bronze, classic burgundy, and ornate filigree.',
    swatches: ['#1B1410', '#251C16', '#D4AF37', '#F5E6C8'],
  },
  {
    id: 'theme-synthwave',
    name: 'Retro Años 80',
    nameEn: '80s Retro',
    shortName: 'Retro 80s',
    shortNameEn: '80s Retro',
    mode: 'dark',
    motif: 'synthwave',
    desc: 'Horizonte neón nocturno con cyan eléctrico, magenta y grilla retro.',
    descEn: 'Nocturnal neon horizon with electric cyan, magenta, and retro grid.',
    swatches: ['#120826', '#1B0D36', '#00F0FF', '#FF2E93'],
  },
  {
    id: 'theme-linen',
    name: 'Minimalista Sereno',
    nameEn: 'Serene Minimal',
    shortName: 'Sereno',
    shortNameEn: 'Serene',
    mode: 'dark',
    motif: 'linen',
    desc: 'Lienzo oscuro sereno en grafito mate con acentos carmesí suaves y flujo limpio.',
    descEn: 'Calm dark matte graphite canvas with soft crimson accents and clean flow.',
    swatches: ['#111215', '#17191E', '#D45562', '#ECEFF4'],
  },
  {
    id: 'theme-aurora',
    name: 'Aurora Carmesí',
    nameEn: 'Crimson Aurora',
    shortName: 'Aurora',
    shortNameEn: 'Aurora',
    mode: 'dark',
    motif: 'aurora',
    desc: 'Oscuridad rubí-obsidiana ultra-animada con ondas aurora, órbitas y pulsos carmesí.',
    descEn: 'Animated ruby-obsidian darkness with aurora waves, orbits, and crimson pulses.',
    swatches: ['#0F060A', '#180B12', '#FB3758', '#FBBF24'],
  },
  {
    id: 'theme-frosted',
    name: 'Cristal Difuminado',
    nameEn: 'Frosted Glass',
    shortName: 'Cristal',
    shortNameEn: 'Frosted',
    mode: 'dark',
    motif: 'frosted',
    desc: 'Vidrio translúcido con desenfoque prismático y brillos árticos sutiles.',
    descEn: 'Translucent glass panels with prismatic blur and subtle arctic highlights.',
    swatches: ['#0D1522', '#172338', '#7DD3FC', '#A5B4FC'],
  },
  {
    id: 'theme-midnight-cyan',
    name: 'Midnight Cyan',
    nameEn: 'Midnight Cyan',
    shortName: 'Midnight',
    shortNameEn: 'Midnight',
    mode: 'dark',
    motif: 'midnight-cyan',
    desc: 'Azul petróleo profundo con tarjetas luminosas y acento cian eléctrico.',
    descEn: 'Deep petroleum navy with subtly luminous cards and electric cyan accents.',
    swatches: ['#07131E', '#0D1E2E', '#22D3EE', '#F0F9FF'],
  },
  {
    id: 'theme-slate-hybrid',
    name: 'Slate Hybrid',
    nameEn: 'Slate Hybrid',
    shortName: 'Slate',
    shortNameEn: 'Slate',
    mode: 'light',
    motif: 'slate-hybrid',
    desc: 'Sidebar y cabecera en pizarra oscuro combinados con tarjetas blancas nítidas y gráficos marino-cian.',
    descEn: 'Dark slate sidebar & hero paired with crisp white content cards and navy-cyan charts.',
    swatches: ['#1E293B', '#F8FAFC', '#0EA5E9', '#0F172A'],
  },
  {
    id: 'theme-slate-hybrid-dark',
    name: 'Slate Aero Dark',
    nameEn: 'Slate Aero Dark',
    shortName: 'Aero 7',
    shortNameEn: 'Aero 7',
    mode: 'dark',
    motif: 'slate-hybrid-dark',
    desc: 'Azul pizarra cristalino estilo Windows 7 con paneles acero oscuro, bordes vítreos y acento cian hielo.',
    descEn: 'Windows 7-inspired dark slate glass with steel-blue panels, crisp bevels and ice-cyan accents.',
    swatches: ['#152030', '#1E3048', '#38BDF8', '#E2E8F0'],
  },
  {
    id: 'theme-arctic-frost',
    name: 'Arctic Frost',
    nameEn: 'Arctic Frost',
    shortName: 'Ártico',
    shortNameEn: 'Arctic',
    mode: 'light',
    motif: 'arctic-frost',
    desc: 'Celeste hielo suave con paneles blancos elevados y barras marino-cian.',
    descEn: 'Soft ice-blue canvas with floating white cards and navy-cyan bars.',
    swatches: ['#EBF1F6', '#FFFFFF', '#06B6D4', '#0F2942'],
  },
  {
    id: 'theme-obsidian-gold',
    name: 'Obsidian Gold',
    nameEn: 'Obsidian Gold',
    shortName: 'Gold',
    shortNameEn: 'Gold',
    mode: 'dark',
    motif: 'obsidian-gold',
    desc: 'Negro carbón mate con tipografía crema suave y acentos dorado champán.',
    descEn: 'Matte charcoal black with warm cream typography and champagne gold accents.',
    swatches: ['#121212', '#1B1A17', '#E5B869', '#F5EFE6'],
  },
  {
    id: 'theme-sand-mauve',
    name: 'Sand & Mauve',
    nameEn: 'Sand & Mauve',
    shortName: 'Sand',
    shortNameEn: 'Sand',
    mode: 'light',
    motif: 'sand-mauve',
    desc: 'Arena cálida con barra lateral topo y acentos malva ciruela, coral y menta.',
    descEn: 'Warm sand canvas with soft taupe sidebar and plum mauve, coral & mint accents.',
    swatches: ['#F3EFEA', '#E5DFDC', '#8E7A8E', '#68B0AB'],
  },
  {
    id: 'theme-mint-sage',
    name: 'Verde Claro & Blanco',
    nameEn: 'Mint & White',
    shortName: 'Menta',
    shortNameEn: 'Mint',
    mode: 'light',
    motif: 'mint-sage',
    desc: 'Verde salvia suave con tarjetas blanco mate y acentos esmeralda bosque.',
    descEn: 'Soft sage-mint canvas with matte white cards and forest emerald accents.',
    swatches: ['#DCE9E1', '#F4FAF6', '#10B981', '#065F46'],
  },
  {
    id: 'theme-noir-violet',
    name: 'Negro & Morado',
    nameEn: 'Black & Violet',
    shortName: 'Morado',
    shortNameEn: 'Violet',
    mode: 'dark',
    motif: 'noir-violet',
    desc: 'Negro profundo con paneles amatista oscuros y acentos morado eléctrico.',
    descEn: 'Deep obsidian black with dark amethyst surfaces and electric violet accents.',
    swatches: ['#0D0A14', '#161124', '#A855F7', '#C084FC'],
  },
  {
    id: 'theme-forest-dark',
    name: 'Verde Oscuro',
    nameEn: 'Deep Forest',
    shortName: 'Bosque',
    shortNameEn: 'Forest',
    mode: 'dark',
    motif: 'forest-dark',
    desc: 'Verde bosque nocturno con tarjetas musgo oscuro y acentos jade luminosos.',
    descEn: 'Nocturnal forest green with deep moss cards and luminous jade accents.',
    swatches: ['#091611', '#0F241B', '#10B981', '#6EE7B7'],
  },
  {
    id: 'theme-toolnova',
    name: 'Toolnova Cyber',
    nameEn: 'Toolnova Cyber',
    shortName: 'Toolnova',
    shortNameEn: 'Toolnova',
    mode: 'dark',
    motif: 'toolnova',
    desc: 'Carbono abisal con trazos de circuito azul eléctrico, carmesí táctico y telemetría RUNNING/OPTIMAL.',
    descEn: 'Abysmal carbon canvas with electric blue circuit traces, tactical crimson & RUNNING/OPTIMAL telemetry.',
    swatches: ['#050811', '#090E1A', '#2563EB', '#EF4444'],
  },
  {
    id: 'theme-nexora',
    name: 'Nexora Sapphire',
    nameEn: 'Nexora Sapphire',
    shortName: 'Nexora',
    shortNameEn: 'Nexora',
    mode: 'dark',
    motif: 'nexora',
    desc: 'Zafiro nocturno con resplandor superior cian-azul, splines iluminados y tarjetas analíticas limpias.',
    descEn: 'Night sapphire with soft cyan-blue top rim glow, luminous spline curves & crisp analytics panels.',
    swatches: ['#070B14', '#0D1526', '#38BDF8', '#22D3EE'],
  },
  {
    id: 'theme-sao-aincrad',
    name: 'Órbita Estelar',
    nameEn: 'Stellar Orbit',
    shortName: 'Estelar',
    shortNameEn: 'Orbit',
    mode: 'dark',
    motif: 'orbital',
    desc: 'Menú circular espacial con vidrio translúcido plateado, anillos orbitales, barras segmentadas y halo ámbar activo.',
    descEn: 'Spatial circular HUD with frosted silver glass, orbital rings, segmented bars, and active amber halos.',
    swatches: ['#0B1320', '#162336', '#38E8FF', '#FFB020'],
  },
]);

export const THEME_OPTIONS = THEMES;

export const THEME_ALIASES = Object.freeze({
  'theme-rhodes': 'theme-obsidian',
  'theme-endfield': 'theme-dusk',
  'theme-cyber': 'theme-synthwave',
  'theme-imperial': 'theme-victorian',
});

export function resolveThemeId(themeName) {
  const raw = typeof themeName === 'string' ? themeName.trim() : '';
  const mapped = THEME_ALIASES[raw] || raw;
  return THEMES.some((t) => t.id === mapped) ? mapped : 'theme-obsidian';
}

export function getThemeMeta(themeName) {
  const id = resolveThemeId(themeName);
  const meta = THEMES.find((item) => item.id === id) || THEMES[0];
  return {
    ...meta,
    displayName: t(meta.name, meta.nameEn || meta.name),
    displayShortName: t(meta.shortName, meta.shortNameEn || meta.shortName),
    displayDesc: t(meta.desc, meta.descEn || meta.desc),
  };
}

export const ANIMATION_MODES = Object.freeze([
  { id: 'full', label: 'Completas', labelEn: 'Full', desc: 'Transiciones vivas, micro-elevación y pulsos visuales.', descEn: 'Lively transitions, micro-elevation, and visual pulses.' },
  { id: 'subtle', label: 'Sutiles', labelEn: 'Subtle', desc: 'Movimientos suaves y discretos de baja distracción.', descEn: 'Soft, discreet motion with minimal distraction.' },
  { id: 'reduced', label: 'Reducidas', labelEn: 'Reduced', desc: 'Sin animaciones continuas; cambio inmediato y sereno.', descEn: 'No continuous animations; instant and calm switching.' },
]);

export const APP_MODULES = [
  {
    id: 'command',
    route: 'command',
    viewType: 'today',
    code: '01',
    shortcut: 'Ctrl+1',
    icon: 'home',
    tone: 'tone-cyan',
    proLabel: 'Panel del Día',
    proLabelEn: 'Daily Command',
    rpgLabel: 'Panel del Día',
    rpgLabelEn: 'Daily Command',
    proDesc: 'Agenda operativa, prioridades fijadas, hábitos y bloques de foco.',
    proDescEn: 'Operational agenda, pinned priorities, habits, and focus blocks.',
    rpgDesc: 'Misiones diarias, hábitos, racha activa y bloques de enfoque.',
    rpgDescEn: 'Daily quests, habits, active streak, and focus blocks.',
    rpgOnly: false,
    params: {},
  },
  {
    id: 'missions',
    route: 'missions',
    viewType: 'missions',
    code: '02',
    shortcut: 'Ctrl+2',
    icon: 'tree',
    tone: 'tone-gold',
    proLabel: 'Objetivos',
    proLabelEn: 'Objectives',
    rpgLabel: 'Árbol de Progreso',
    rpgLabelEn: 'Progress Tree',
    proDesc: 'Mapa jerárquico de metas estratégicas, hitos y dependencias.',
    proDescEn: 'Hierarchical map of strategic goals, milestones, and dependencies.',
    rpgDesc: 'Árbol táctico por ramas, requisitos desbloqueables y recompensas.',
    rpgDescEn: 'Tactical skill tree by branch, unlock requirements, and rewards.',
    rpgOnly: false,
    params: {},
  },
  {
    id: 'treasury',
    route: 'treasury',
    viewType: 'treasury',
    code: '03',
    shortcut: 'Ctrl+3',
    icon: 'wallet',
    tone: 'tone-emerald',
    proLabel: 'Finanzas',
    proLabelEn: 'Finance',
    rpgLabel: 'Mis Finanzas',
    rpgLabelEn: 'My Finance',
    proDesc: 'Cuentas bancarias, dólar en vivo, portafolio, cuotas y presupuestos.',
    proDescEn: 'Bank accounts, live FX rates, portfolio, installments, and budgets.',
    rpgDesc: 'Billetera real, cotizaciones en vivo, inversiones y metas de ahorro.',
    rpgDescEn: 'Real wallet, live FX quotes, investments, and savings goals.',
    rpgOnly: false,
    params: { subTab: 'wallet' },
  },
  {
    id: 'shop',
    route: 'shop',
    viewType: 'treasury',
    code: '04',
    shortcut: 'Ctrl+4',
    icon: 'gift',
    tone: 'tone-purple',
    proLabel: 'Recompensas',
    proLabelEn: 'Rewards',
    rpgLabel: 'Tienda de Premios',
    rpgLabelEn: 'Reward Shop',
    proDesc: 'Catálogo de recompensas personales.',
    proDescEn: 'Catalog of personal rewards.',
    rpgDesc: 'Canjea créditos (CR) ganados por premios y descansos reales.',
    rpgDescEn: 'Redeem earned credits (CR) for real rewards and breaks.',
    rpgOnly: true,
    params: { subTab: 'shop' },
  },
  {
    id: 'codex',
    route: 'codex',
    viewType: 'codex-index',
    code: '05',
    shortcut: 'Ctrl+5',
    icon: 'book',
    tone: 'tone-rose',
    proLabel: 'Wiki / Codex',
    proLabelEn: 'Wiki / Codex',
    rpgLabel: 'Wiki / Códice',
    rpgLabelEn: 'Wiki / Codex',
    proDesc: 'Base de conocimiento estructurada, fichas y mapa relacional.',
    proDescEn: 'Structured knowledge base, dossiers, and relation map.',
    rpgDesc: 'Enciclopedia relacional, fichas, facciones y grafo interactivo.',
    rpgDescEn: 'Relational encyclopedia, entries, factions, and interactive graph.',
    rpgOnly: false,
    params: { viewMode: 'index' },
  },
  {
    id: 'settings',
    route: 'settings',
    viewType: 'settings',
    code: '06',
    shortcut: 'Ctrl+6',
    icon: 'settings',
    tone: 'tone-indigo',
    proLabel: 'Ajustes',
    proLabelEn: 'Settings',
    rpgLabel: 'Ajustes',
    rpgLabelEn: 'Settings',
    proDesc: 'Apariencia, modo profesional/RPG, respaldos locales y moneda.',
    proDescEn: 'Appearance, Pro/RPG mode, local backups, and currency.',
    rpgDesc: 'Temas cromáticos, modo RPG/Pro, copias de seguridad y región.',
    rpgDescEn: 'Color themes, RPG/Pro mode, backups, and region.',
    rpgOnly: false,
    params: {},
  },
];

export const SUPER_APPS = [
  {
    id: 'growth',
    crest: 'crest-growth',
    icon: 'crest-growth',
    tone: 'tone-cyan',
    proLabel: 'Desarrollo Personal',
    proLabelEn: 'Personal Growth',
    rpgLabel: 'Desarrollo Personal',
    rpgLabelEn: 'Personal Growth',
    proDesc: 'Agenda operativa diaria, hábitos, bloques de foco y mapa estratégico de objetivos.',
    proDescEn: 'Daily operational agenda, habits, focus blocks, and strategic objective map.',
    rpgDesc: 'Panel del día, árbol táctico de objetivos, rachas activas y tienda de recompensas.',
    rpgDescEn: 'Daily hub, tactical objective tree, active streaks, and reward shop.',
    defaultViewId: 'command',
    views: [
      {
        id: 'command',
        viewType: 'today',
        icon: 'zap',
        tone: 'tone-cyan',
        proLabel: 'Hoy & Enfoque',
        proLabelEn: 'Today & Focus',
        rpgLabel: 'Hoy & Enfoque',
        rpgLabelEn: 'Today & Focus',
        shortcut: 'Ctrl+1',
        rpgOnly: false,
        params: {},
      },
      {
        id: 'missions',
        viewType: 'missions',
        icon: 'compass',
        tone: 'tone-gold',
        proLabel: 'Mapa de Objetivos',
        proLabelEn: 'Objective Map',
        rpgLabel: 'Mapa de Objetivos',
        rpgLabelEn: 'Objective Map',
        shortcut: 'Ctrl+2',
        rpgOnly: false,
        params: {},
      },
      {
        id: 'habits',
        viewType: 'habits',
        icon: 'flame',
        tone: 'tone-emerald',
        proLabel: 'Hábitos & Gráficos',
        proLabelEn: 'Habits & Charts',
        rpgLabel: 'Hábitos & Gráficos',
        rpgLabelEn: 'Habits & Charts',
        shortcut: 'Ctrl+6',
        rpgOnly: false,
        params: {},
      },
      {
        id: 'growth-cv',
        viewType: 'growth-cv',
        icon: 'cv_doc',
        tone: 'tone-indigo',
        proLabel: 'Currículum / CV',
        proLabelEn: 'Resume / CV',
        rpgLabel: 'Currículum / CV',
        rpgLabelEn: 'Resume / CV',
        shortcut: 'Ctrl+9',
        rpgOnly: false,
        params: {},
      },
      {
        id: 'shop',
        viewType: 'treasury',
        icon: 'gift',
        tone: 'tone-purple',
        proLabel: 'Recompensas',
        proLabelEn: 'Rewards',
        rpgLabel: 'Recompensas',
        rpgLabelEn: 'Rewards',
        shortcut: 'Ctrl+4',
        rpgOnly: true,
        params: { subTab: 'shop' },
      },
    ],
  },
  {
    id: 'finance',
    crest: 'crest-finance',
    icon: 'crest-finance',
    tone: 'tone-emerald',
    proLabel: 'Finanzas',
    proLabelEn: 'Finance',
    rpgLabel: 'Finanzas',
    rpgLabelEn: 'Finance',
    proDesc: 'Cuentas bancarias, dólar en vivo, presupuestos, cuotas, metas e inversiones.',
    proDescEn: 'Bank accounts, live FX rates, budgets, installments, goals, and investments.',
    rpgDesc: 'Billetera real, cotizaciones en vivo, metas de ahorro y portafolio personal.',
    rpgDescEn: 'Real wallet, live FX quotes, savings goals, and personal portfolio.',
    defaultViewId: 'wallet',
    views: [
      {
        id: 'wallet',
        label: 'Panel Financiero',
        tab: 'treasury',
        viewType: 'treasury',
        icon: 'bank',
        tone: 'tone-emerald',
        proLabel: 'Panel Financiero',
        proLabelEn: 'Finance Dashboard',
        rpgLabel: 'Panel Financiero',
        rpgLabelEn: 'Finance Dashboard',
        shortcut: 'Ctrl+3',
        rpgOnly: false,
        params: { subTab: 'wallet' },
      },
      {
        id: 'movements',
        label: 'Movimientos y Cuentas',
        tab: 'treasury',
        viewType: 'treasury',
        icon: 'wallet',
        tone: 'tone-cyan',
        proLabel: 'Movimientos y Cuentas',
        proLabelEn: 'Transactions & Accounts',
        rpgLabel: 'Movimientos y Cuentas',
        rpgLabelEn: 'Transactions & Accounts',
        rpgOnly: false,
        params: { subTab: 'movements' },
      },
      {
        id: 'obligations',
        label: 'Pagos y Deudas',
        tab: 'treasury',
        viewType: 'treasury',
        icon: 'receipt',
        tone: 'tone-amber',
        proLabel: 'Pagos y Deudas',
        proLabelEn: 'Bills & Debts',
        rpgLabel: 'Pagos y Deudas',
        rpgLabelEn: 'Bills & Debts',
        rpgOnly: false,
        params: { subTab: 'obligations' },
      },
      {
        id: 'stock',
        label: 'Despensa y Stock',
        tab: 'treasury',
        viewType: 'treasury',
        icon: 'pantry',
        tone: 'tone-amber',
        proLabel: 'Despensa y Stock',
        proLabelEn: 'Pantry & Stock',
        rpgLabel: 'Despensa y Stock',
        rpgLabelEn: 'Pantry & Stock',
        rpgOnly: false,
        params: { subTab: 'stock' },
      },
      {
        id: 'church',
        label: 'Diezmo',
        tab: 'treasury',
        viewType: 'treasury',
        icon: 'landmark',
        tone: 'tone-emerald',
        proLabel: 'Diezmo',
        proLabelEn: 'Tithe & Church',
        rpgLabel: 'Diezmo',
        rpgLabelEn: 'Tithe & Church',
        rpgOnly: false,
        requiresReligious: true,
        params: { subTab: 'church' },
      },
      {
        id: 'budget',
        label: 'Presupuesto',
        tab: 'treasury',
        viewType: 'treasury',
        icon: 'target',
        tone: 'tone-amber',
        proLabel: 'Presupuesto',
        proLabelEn: 'Budgets & Goals',
        rpgLabel: 'Presupuesto',
        rpgLabelEn: 'Budgets & Goals',
        rpgOnly: false,
        params: { subTab: 'budget' },
      },
      {
        id: 'inflation',
        label: 'Inflación y Dólar',
        tab: 'treasury',
        viewType: 'treasury',
        icon: 'percent',
        tone: 'tone-rose',
        proLabel: 'Inflación y Dólar',
        proLabelEn: 'Inflation & USD',
        rpgLabel: 'Inflación y Dólar',
        rpgLabelEn: 'Inflation & USD',
        rpgOnly: false,
        params: { subTab: 'inflation' },
      },
    ],
  },
  {
    id: 'entertainment',
    crest: 'film',
    icon: 'film',
    tone: 'tone-purple',
    proLabel: 'Entretenimiento',
    proLabelEn: 'Entertainment',
    rpgLabel: 'Entretenimiento',
    rpgLabelEn: 'Entertainment',
    proDesc: 'Catálogo visual de películas, series, anime, videojuegos y libros con estadísticas.',
    proDescEn: 'Visual catalog of movies, series, anime, video games, and books with live analytics.',
    rpgDesc: 'Videoteca y biblioteca personal con pósters amplios, progreso, reseñas y gráficos.',
    rpgDescEn: 'Personal media library with large posters, progress tracking, ratings, and charts.',
    defaultViewId: 'entertainment-media',
    views: [
      {
        id: 'entertainment-media',
        viewType: 'atlas',
        icon: 'film',
        tone: 'tone-purple',
        proLabel: 'Catálogo',
        proLabelEn: 'Catalog',
        rpgLabel: 'Catálogo',
        rpgLabelEn: 'Catalog',
        shortcut: 'Ctrl+8',
        rpgOnly: false,
        params: { mode: 'media', status: 'all' },
      },
      {
        id: 'entertainment-boardgames',
        viewType: 'atlas',
        icon: 'boardgame',
        tone: 'tone-emerald',
        proLabel: 'Juegos de mesa',
        proLabelEn: 'Board Games',
        rpgLabel: 'Juegos de mesa',
        rpgLabelEn: 'Board Games',
        rpgOnly: false,
        params: { mode: 'media', status: 'boardgames' },
      },
      {
        id: 'entertainment-roulette',
        viewType: 'atlas',
        icon: 'roulette',
        tone: 'tone-rose',
        proLabel: 'Ruleta',
        proLabelEn: 'Roulette',
        rpgLabel: 'Ruleta',
        rpgLabelEn: 'Roulette',
        rpgOnly: false,
        params: { mode: 'media', status: 'roulette' },
      },
    ],
  },
  {
    id: 'strata',
    crest: 'crest-strata',
    icon: 'crest-strata',
    tone: 'tone-amber',
    proLabel: 'Strata Studio',
    proLabelEn: 'Strata Studio',
    rpgLabel: 'Strata Studio',
    rpgLabelEn: 'Strata Studio',
    proDesc: 'Proyectos .strata, editor editorial por capas y Wiki conectada 1:1 por obra.',
    proDescEn: 'Strata .strata projects, layered editorial studio, and 1:1 connected Wiki per project.',
    rpgDesc: 'Proyectos .strata, editor de escritura por capas y Wiki conectada por archivo.',
    rpgDescEn: 'Strata .strata projects, layered writing studio, and per-file connected Wiki.',
    defaultViewId: 'strata-home',
    views: [
      {
        id: 'strata-home',
        viewType: 'strata-hub',
        icon: 'folder',
        tone: 'tone-amber',
        proLabel: 'Proyectos',
        proLabelEn: 'Projects',
        rpgLabel: 'Proyectos',
        rpgLabelEn: 'Projects',
        shortcut: 'Ctrl+6',
        rpgOnly: false,
        params: {},
      },
      {
        id: 'strata-wiki',
        viewType: 'codex-index',
        icon: 'book',
        tone: 'tone-rose',
        proLabel: 'Wiki',
        proLabelEn: 'Wiki',
        rpgLabel: 'Wiki',
        rpgLabelEn: 'Wiki',
        shortcut: 'Ctrl+5',
        rpgOnly: false,
        params: { viewMode: 'index' },
      },
    ],
  },
  {
    id: 'archive',
    crest: 'archive',
    icon: 'archive',
    tone: 'tone-cyan',
    proLabel: 'Archivero',
    proLabelEn: 'Archive',
    rpgLabel: 'Archivero',
    rpgLabelEn: 'Archive',
    proDesc: 'Archivo histórico completo año por año y mes por mes con todos tus KPIs.',
    proDescEn: 'Complete yearly and monthly historical archive with all your KPIs.',
    rpgDesc: 'Archivo histórico completo año por año y mes por mes con todos tus KPIs.',
    rpgDescEn: 'Complete yearly and monthly historical archive with all your KPIs.',
    defaultViewId: 'archive-years',
    views: [
      {
        id: 'archive-years',
        viewType: 'archive',
        icon: 'archive',
        tone: 'tone-cyan',
        proLabel: 'Archivos por Año',
        proLabelEn: 'Yearly Archives',
        rpgLabel: 'Archivos por Año',
        rpgLabelEn: 'Yearly Archives',
        rpgOnly: false,
        params: {},
      },
    ],
  },
];

function localizeSuperAppView(view) {
  return {
    ...view,
    proLabel: t(view.proLabel, view.proLabelEn || view.proLabel),
    rpgLabel: t(view.rpgLabel, view.rpgLabelEn || view.rpgLabel),
    label: view.label ? t(view.label, view.proLabelEn || view.label) : undefined,
  };
}

function localizeSuperApp(app) {
  if (!app) return null;
  const pro = isProMode();
  return {
    ...app,
    proLabel: t(app.proLabel, app.proLabelEn || app.proLabel),
    rpgLabel: t(app.rpgLabel, app.rpgLabelEn || app.rpgLabel),
    proDesc: t(app.proDesc, app.proDescEn || app.proDesc),
    rpgDesc: t(app.rpgDesc, app.rpgDescEn || app.rpgDesc),
    views: (app.views || []).filter((v) => !(pro && v.rpgOnly)).map(localizeSuperAppView),
  };
}

export function registerSuperApp(appDef) {
  if (!appDef || typeof appDef !== 'object' || !appDef.id) return null;
  const normalizedViews = Array.isArray(appDef.views)
    ? appDef.views.map((v) => ({ ...v, viewType: v.viewType || v.tab || v.id }))
    : [];
  const normalized = {
    crest: appDef.crest || appDef.icon || 'crest-hub',
    icon: appDef.icon || appDef.crest || 'crest-hub',
    tone: appDef.tone || 'tone-cyan',
    proLabel: appDef.proLabel || appDef.label || appDef.id,
    rpgLabel: appDef.rpgLabel || appDef.label || appDef.id,
    proDesc: appDef.proDesc || appDef.desc || '',
    rpgDesc: appDef.rpgDesc || appDef.desc || '',
    ...appDef,
    views: normalizedViews,
  };
  const idx = SUPER_APPS.findIndex((a) => a.id === normalized.id);
  if (idx >= 0) {
    SUPER_APPS[idx] = { ...SUPER_APPS[idx], ...normalized };
  } else {
    SUPER_APPS.push(normalized);
  }
  bus.emit('superapps.changed', { apps: SUPER_APPS });
  bus.emit('modules.changed', { modules: APP_MODULES, apps: SUPER_APPS });
  return SUPER_APPS.find((a) => a.id === normalized.id);
}

export function getVisibleSuperApps() {
  const pro = isProMode();
  return SUPER_APPS.filter((app) => !(pro && app.rpgOnly)).map((app) => localizeSuperApp(app));
}

export function getSuperAppById(appId) {
  const found = SUPER_APPS.find((a) => a.id === appId);
  return found ? localizeSuperApp(found) : null;
}

export function getSuperAppIdForView(viewType, params = {}) {
  if (!viewType || viewType === 'hub') return 'hub';
  if (viewType === 'settings') return 'settings';
  if (viewType === 'archive' || viewType === 'archive-years') return 'archive';
  if (typeof viewType === 'string' && viewType.startsWith('module:')) return viewType.slice(7);
  if (viewType === 'today' || viewType === 'command' || viewType === 'missions' || viewType === 'growth-calendar' || viewType === 'habits' || viewType === 'growth-contacts' || viewType === 'growth-workspace' || viewType === 'growth-cv') return 'growth';
  if (viewType === 'atlas') {
    if (params?.mode === 'codex') return 'strata';
    if (params?.mode === 'ops') return 'growth';
    return 'entertainment';
  }
  if (viewType === 'treasury') {
    return params?.subTab === 'shop' ? 'growth' : 'finance';
  }
  if (viewType === 'shop') return 'growth';
  if (viewType === 'strata-hub' || viewType === 'strata-editor' || viewType === 'strata') return 'strata';
  if (viewType === 'codex-index' || viewType === 'codex-entity' || viewType === 'codex') return 'strata';
  for (const app of SUPER_APPS) {
    if (
      app.id === viewType ||
      (app.views || []).some((v) => v.viewType === viewType || v.id === viewType)
    ) {
      return app.id;
    }
  }
  return 'hub';
}

export function getSuperAppByView(viewType, params = {}) {
  const id = getSuperAppIdForView(viewType, params);
  return getSuperAppById(id);
}

export function registerAppModule(modDef) {
  if (!modDef || typeof modDef !== 'object' || !modDef.id) return null;
  const idx = APP_MODULES.findIndex((m) => m.id === modDef.id);
  if (idx >= 0) {
    APP_MODULES[idx] = { ...APP_MODULES[idx], ...modDef };
  } else {
    APP_MODULES.push(modDef);
  }
  bus.emit('modules.changed', { modules: APP_MODULES });
  return APP_MODULES.find((m) => m.id === modDef.id);
}

export function getVisibleAppModules() {
  const pro = isProMode();
  return APP_MODULES.filter((m) => !(pro && m.rpgOnly));
}

export const CURRENCY_META = Object.freeze({
  ARS: { code: 'ARS', symbol: '$', label: '$ Peso Argentino (ARS)', labelEn: '$ Argentine Peso (ARS)' },
  USD: { code: 'USD', symbol: 'US$', label: 'US$ Dólar (USD)', labelEn: 'US$ US Dollar (USD)' },
  EUR: { code: 'EUR', symbol: '€', label: '€ Euro (EUR)', labelEn: '€ Euro (EUR)' },
});

export function getCurrencyLabel(code) {
  const m = CURRENCY_META[code] || CURRENCY_META.ARS;
  return t(m.label, m.labelEn || m.label);
}

export const store = {
  ready: false,
  freshTestMode: false,
  cloudAuth: null,
  displayPrefs: { version: 1, gpu_mode: 'standard_stable' },
  activeModule: 'hub',
  activeSuperApp: 'hub',
  activeView: 'hub',
  activeViewParams: {},
  appMode: loadSavedAppMode(),
  animations: loadSavedAnimations(),
  saveStatus: 'GUARDADO', // 'GUARDADO' | 'GUARDANDO…' | 'ERROR'
  modalOpen: false,
  leftCollapsed: false,
  rightCollapsed: false,
  quickDockCollapsed: false,
  privacyMode: loadSavedPrivacyMode(),
  sprintSpeedMultiplier: 3,
  rightSidebarTab: 'overview', // 'overview' | 'inspector'
  activeDecrees: loadSavedDecrees(),
  config: {
    theme: 'theme-obsidian',
    animations: loadSavedAnimations(),
    active_codex_slug: 'aegis_prime',
    encryption: { enabled: false, kdf: null, version: 0 },
    regional: { currency: 'ARS', salary_day: 1, daily_streak_goal: 2 },
    ui_prefs: {
      ui_scale: 100,
      ui_density: 'balanced',
      corner_style: 'rounded',
      bg_effects: true,
      card_fx: true,
      splash_speed: 'fast',
      start_view: 'hub',
      confirm_deletes: true,
      icon_style: 'vivid',
      language: 'es',
      tutorial_completed: false,
      chart_motion: true,
    },
  },
  commandState: null,
  economy: null,
  activeCodex: null,
  codexList: [],
  backups: [],
  dailyBackups: [],
  securityStatus: null,
  selectedCodexEntityId: null,
  selectedMissionNodeId: null,
  _undoStack: [],
  _redoStack: [],
};

export function togglePersonalDecree(decreeId) {
  const meta = DECREE_CATALOG.find((d) => d.id === decreeId);
  if (!meta) return { ok: false, reason: 'Decreto desconocido.' };
  const tel = computeStrategyTelemetry();
  const current = [...(store.activeDecrees || [])];
  const idx = current.indexOf(decreeId);
  if (idx >= 0) {
    current.splice(idx, 1);
  } else {
    if (current.length >= tel.maxDecreeSlots) {
      return {
        ok: false,
        reason: `Límite de ${tel.maxDecreeSlots} decretos simultáneos alcanzado (sube Estrategia para ampliar).`,
      };
    }
    current.push(decreeId);
  }
  store.activeDecrees = current;
  try {
    window.localStorage.setItem('aegis_active_decrees', JSON.stringify(current));
  } catch (_e) {
    // Ignorar en modo aislado
  }
  bus.emit('decrees.changed', { activeDecrees: current });
  bus.emit('state.updated', { action: 'decrees.changed' });
  return { ok: true, active: idx === -1, decree: meta };
}

export function computeStrategyTelemetry() {
  const cs = store.commandState;
  const econ = store.economy;

  const attrs = econ?.attributes || {};
  const attributeLevels = {};
  let dominant = { key: 'intellect', label: ATTRIBUTE_LABELS.intellect, level: 1, xp: -1 };

  for (const [key, label] of Object.entries(ATTRIBUTE_LABELS)) {
    const xp = Math.max(0, Math.round(safeNum(attrs[key], 0)));
    const level = Math.max(1, 1 + Math.floor(xp / 150));
    const inLevelXp = xp % 150;
    const meta = ATTRIBUTE_BONUS_META[key];
    const theme = BRANCH_THEMES[key] || BRANCH_THEMES.intellect;
    const bonusPct = Math.max(0, safeNum(level * (meta ? meta.pctPerLevel : 5), 5));
    const descText = meta ? meta.describe(level) : `+${bonusPct}%`;
    attributeLevels[key] = {
      key,
      label,
      branchTitle: theme.branchTitle,
      color: theme.color,
      gradient: theme.gradient,
      icon: theme.icon,
      xp,
      level,
      inLevelXp,
      nextLevelXp: 150,
      progressRatio: Math.max(0, Math.min(1, inLevelXp / 150)),
      pct: Math.round((inLevelXp / 150) * 100),
      bonusPct,
      shortLabel: meta ? meta.shortLabel : '',
      description: descText,
      bonusText: descText,
    };
    if (xp > dominant.xp) {
      dominant = { key, label, level, xp };
    }
  }

  if (!cs || !econ) {
    return {
      stability: 85,
      stabilityPct: 85,
      stabilityDeltaPerDay: 5,
      stabilityMultPct: 10,
      totalXpBonusPct: 18,
      totalCrBonusPct: 12,
      todayCreditsEarned: 0,
      balanceCents: 0,
      balanceTrend: 'up',
      netTrendUp: true,
      savingsRatePct: 0,
      attributeLevels,
      attrBreakdown: attributeLevels,
      dominantAttribute: dominant,
      dominantAttr: dominant,
      activeDecrees: [],
      activeDecreeObjects: [],
      maxDecreeSlots: 3,
      modifiersList: [],
      activeModifiers: [],
      totalFocusHours: '0.0',
      totalDoneTasks: 0,
      completedNodesCount: 0,
      totalNodesCount: 0,
      historicalCreditsEarned: 0,
      codexEntitiesCount: 0,
      historicalStats: {
        focusHours: '0.0',
        completedTasks: 0,
        unlockedNodes: 0,
        totalNodes: 0,
        streakCount: 0,
        shieldsCount: 0,
        totalCreditsEarned: 0,
        codexEntitiesCount: 0,
      },
    };
  }

  const stratLevel = attributeLevels.strategy ? attributeLevels.strategy.level : 1;
  const discLevel = attributeLevels.discipline ? attributeLevels.discipline.level : 1;
  const maxDecreeSlots = Math.min(3, Math.max(2, 1 + stratLevel));

  const activeDecreeObjs = (store.activeDecrees || [])
    .map((id) => DECREE_CATALOG.find((d) => d.id === id))
    .filter(Boolean)
    .slice(0, maxDecreeSlots);

  const streakCount = Number(cs.operator?.streak?.count) || 0;
  const activeTasks = (cs.tasks || []).filter((t) => !t.deleted_at);
  const dailyTasks = activeTasks.filter((t) => t.category === 'daily');
  const completedDaily = dailyTasks.filter((t) => Boolean(t.completed_cycle)).length;
  const totalHabits = activeTasks
    .filter((t) => t.category === 'habit')
    .reduce((acc, t) => acc + (Number(t.habit_count) || 0), 0);

  const decreeStability = activeDecreeObjs.reduce((acc, d) => acc + (d.stabilityBonus || 0), 0);
  const rawStability =
    66 +
    Math.min(20, streakCount * 4) +
    Math.min(10, completedDaily * 3) +
    Math.min(8, Math.floor(totalHabits / 3)) +
    discLevel * 2 +
    decreeStability;
  const stabilityPct = Math.max(25, Math.min(100, rawStability));
  const stabilityDeltaPerDay = Math.max(1, Math.min(12, 2 + completedDaily * 2 + (streakCount > 0 ? 2 : 0)));
  const stabilityMultPct = stabilityPct >= 80 ? Math.round((stabilityPct - 65) * 0.6) : 0;

  const sp = cs.sprint || {};
  const speedMeta =
    SPEED_PRESETS.find((p) => p.minutes === Number(sp.duration_minutes)) || SPEED_PRESETS[2];

  const decreeXpBonus = activeDecreeObjs.reduce((acc, d) => acc + (d.xpBonusPct || 0), 0);
  const decreeCrBonus = activeDecreeObjs.reduce((acc, d) => acc + (d.crBonusPct || 0), 0);

  const intellectBonus = attributeLevels.intellect ? attributeLevels.intellect.bonusPct : 8;
  const disciplineBonus = attributeLevels.discipline ? attributeLevels.discipline.bonusPct : 6;
  const savingsRate = Number(econ.treasury_summary?.savings_rate) || 0;
  const savingsRatePct = Math.round(savingsRate);
  const financeBonus = savingsRate >= 20 && attributeLevels.finance ? attributeLevels.finance.bonusPct : 0;

  const totalXpBonusPct = stabilityMultPct + intellectBonus + decreeXpBonus + (speedMeta.xpBonusPct || 0);
  const totalCrBonusPct = disciplineBonus + decreeCrBonus + financeBonus;

  const ledger = Array.isArray(cs.ledger) ? cs.ledger.filter((e) => !e.deleted_at) : [];
  const nowDate = new Date();
  const todayStr = `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(2, '0')}-${String(nowDate.getDate()).padStart(2, '0')}`;
  const lastEvalDate = cs.operator?.streak?.last_evaluated_date || todayStr;
  let todayCreditsEarned = 0;
  let totalCreditsEarned = 0;
  let completedTaskEvents = 0;
  let completedSprintEvents = 0;

  for (const ev of ledger) {
    const cr = Number(ev.credits) || 0;
    if (cr > 0) {
      totalCreditsEarned += cr;
      const evDate = String(ev.ts || '').slice(0, 10);
      if (evDate === todayStr || evDate === lastEvalDate) {
        todayCreditsEarned += cr;
      }
    }
    if (ev.type === 'task.completed') completedTaskEvents += 1;
    if (ev.type === 'sprint.completed') completedSprintEvents += 1;
  }

  const balanceCents = Number(econ.treasury_summary?.balance_cents) || 0;
  const monthIncome = Number(econ.treasury_summary?.month_income_cents) || 0;
  const monthExpense = Number(econ.treasury_summary?.month_expense_cents) || 0;
  const netTrendUp = monthIncome >= monthExpense;
  const balanceTrend = netTrendUp ? 'up' : 'down';

  const modifiersList = [
    {
      label: `Estabilidad (${stabilityPct}%)`,
      source: `Estabilidad (${stabilityPct}%)`,
      value: `+${stabilityMultPct}% XP global`,
      tone: 'emerald',
    },
    {
      label: `Intelecto Nv.${attributeLevels.intellect.level}`,
      source: `Intelecto Nv.${attributeLevels.intellect.level}`,
      value: `+${intellectBonus}% XP foco`,
      tone: 'cyan',
    },
    {
      label: `Disciplina Nv.${attributeLevels.discipline.level}`,
      source: `Disciplina Nv.${attributeLevels.discipline.level}`,
      value: `+${disciplineBonus}% CR tareas`,
      tone: 'amber',
    },
    {
      label: `Estrategia Nv.${attributeLevels.strategy.level}`,
      source: `Estrategia Nv.${attributeLevels.strategy.level}`,
      value: `+${attributeLevels.strategy.bonusPct}% Árbol`,
      tone: 'indigo',
    },
    {
      label: `Vitalidad Nv.${attributeLevels.vitality.level}`,
      source: `Vitalidad Nv.${attributeLevels.vitality.level}`,
      value: `+${attributeLevels.vitality.bonusPct}% vigor`,
      tone: 'cyan',
    },
  ];

  if (savingsRate >= 20) {
    modifiersList.push({
      label: `Dividendo Ahorro (${savingsRate.toFixed(0)}%)`,
      source: `Dividendo Ahorro (${savingsRate.toFixed(0)}%)`,
      value: `+${attributeLevels.finance.level * 15} CR/sem`,
      tone: 'emerald',
    });
  }

  for (const dec of activeDecreeObjs) {
    modifiersList.push({
      label: `Decreto: ${dec.title}`,
      source: `Decreto: ${dec.title}`,
      value: dec.effectLabel,
      tone: 'cyan',
    });
  }

  const allCamps = (cs.campaigns?.items || []).filter((c) => !c.deleted_at);
  let unlockedNodes = 0;
  let totalNodes = 0;
  for (const c of allCamps) {
    for (const n of c.nodes || []) {
      if (n.deleted_at) continue;
      totalNodes += 1;
      if (n.completed) unlockedNodes += 1;
    }
  }

  const focusMinutesTotal = completedSprintEvents * (Number(sp.duration_minutes) || 25) + completedTaskEvents * 35;
  const totalFocusHours = (focusMinutesTotal / 60).toFixed(1);
  const totalDoneTasks = completedTaskEvents + totalHabits;
  const codexEntitiesCount = (store.activeCodex?.entities || []).filter((e) => !e.deleted_at).length;

  return {
    stability: stabilityPct,
    stabilityPct,
    stabilityDeltaPerDay,
    stabilityMultPct,
    totalXpBonusPct,
    totalCrBonusPct,
    todayCreditsEarned,
    balanceCents,
    balanceTrend,
    netTrendUp,
    savingsRatePct,
    attributeLevels,
    attrBreakdown: attributeLevels,
    dominantAttribute: dominant,
    dominantAttr: dominant,
    activeDecrees: activeDecreeObjs,
    activeDecreeObjects: activeDecreeObjs,
    maxDecreeSlots,
    modifiersList,
    activeModifiers: modifiersList,
    speedMeta,
    totalFocusHours,
    totalDoneTasks,
    completedNodesCount: unlockedNodes,
    totalNodesCount: totalNodes,
    historicalCreditsEarned: totalCreditsEarned,
    codexEntitiesCount,
    historicalStats: {
      focusHours: totalFocusHours,
      completedTasks: totalDoneTasks,
      unlockedNodes,
      totalNodes,
      streakCount,
      shieldsCount: Number(cs.operator?.streak?.shields) || 0,
      totalCreditsEarned,
      codexEntitiesCount,
    },
  };
}

export function formatRelativeAge(isoString) {
  if (!isoString || typeof isoString !== 'string') return '';
  const ts = Date.parse(isoString);
  if (Number.isNaN(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return '1m';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d`;
  const months = Math.floor(days / 30);
  return `${months}mes`;
}

function cloneSnapshot(action = '') {
  if (!store.commandState) return null;
  const actionStr = typeof action === 'string' ? action : '';
  const touchesCodex = !actionStr || actionStr.startsWith('codex.') || actionStr.startsWith('state.');
  return {
    command_state: structuredClone(store.commandState),
    active_codex: store.activeCodex ? (touchesCodex ? structuredClone(store.activeCodex) : store.activeCodex) : null,
  };
}

export function pushUndoSnapshot(action = '') {
  const snap = cloneSnapshot(action);
  if (!snap) return null;
  store._undoStack.push(snap);
  if (store._undoStack.length > MAX_UNDO_STEPS) {
    store._undoStack.shift();
  }
  store._redoStack = [];
  bus.emit('history.changed', {
    canUndo: store._undoStack.length > 0,
    canRedo: store._redoStack.length > 0,
  });
  return snap;
}

export function setSaveStatus(status) {
  store.saveStatus = status;
  bus.emit('save.status', { status });
}

export function getAppMode() {
  return 'pro';
}

export function isProMode() {
  return true;
}

export function term(proText, _rpgText) {
  return proText;
}

export function applyAppMode(_mode) {
  const next = 'pro';
  const isPro = true;
  store.appMode = next;
  if (store.commandState?.operator) {
    store.commandState.operator.app_mode = next;
  }
  if (typeof document !== 'undefined') {
    if (document.body) {
      document.body.classList.add('pro-mode');
      document.body.classList.remove('rpg-mode');
    }
    if (document.documentElement) {
      document.documentElement.dataset.appMode = next;
      document.documentElement.classList.add('pro-mode');
      document.documentElement.classList.remove('rpg-mode');
    }
    document.title = 'APEX // STUDIO';
  }
  try {
    window.localStorage.setItem('aegis_app_mode', next);
  } catch (_e) {
    // Ignorar en modo aislado
  }
  bus.emit('app_mode.changed', { mode: next, isPro });
  return next;
}

export async function setAppMode(_mode, { persist = true } = {}) {
  const next = applyAppMode('pro');
  bus.emit('state.updated', { action: 'app_mode.changed', mode: next });
  if (persist && store.ready) {
    setSaveStatus('GUARDANDO…');
    try {
      const res = await callDispatch('operator.update', { app_mode: next });
      if (res?.command_state) {
        store.commandState = res.command_state;
      }
      if (res?.economy) {
        store.economy = res.economy;
      }
      setSaveStatus('GUARDADO');
    } catch (err) {
      setSaveStatus('ERROR');
      throw err;
    }
  }
  return next;
}

export async function toggleAppMode(options = {}) {
  return setAppMode('pro', options);
}

export const TITLE_CATALOG = Object.freeze([
  {
    id: 'novice_operator',
    proTitle: 'Primer Registro',
    proTitleEn: 'First Record',
    rpgTitle: 'Primer Paso',
    rpgTitleEn: 'First Step',
    icon: 'crest-hub',
    tone: 'cyan',
    category: 'Base',
    categoryEn: 'Base',
    proCategory: 'Inicio',
    proCategoryEn: 'Starter',
    desc: 'Completa tu primera tarea, hábito, objetivo o ficha en la Wiki para desbloquearlo.',
    descEn: 'Complete your first task, habit, goal, or Wiki entry to unlock it.',
    target: 1,
    evaluate: (m) => {
      const done = m.totalDoneTasks > 0 || m.completedNodesCount > 0 || m.codexEntitiesCount > 0 ? 1 : 0;
      return {
        current: done,
        target: 1,
        unlocked: done >= 1,
        requirementText: t(`${done} / 1 primera acción completada`, `${done} / 1 first action completed`),
      };
    },
  },
  {
    id: 'streak_spark',
    proTitle: 'Constancia Inicial',
    proTitleEn: 'Initial Consistency',
    rpgTitle: 'Portador de la Chispa',
    rpgTitleEn: 'Spark Bearer',
    icon: 'flame',
    tone: 'amber',
    category: 'Racha',
    categoryEn: 'Streak',
    proCategory: 'Constancia',
    proCategoryEn: 'Consistency',
    desc: 'Alcanza una constancia de 3 días consecutivos.',
    descEn: 'Reach a consistency streak of 3 consecutive days.',
    rpgDesc: 'Alcanza una racha de 3 días consecutivos.',
    rpgDescEn: 'Reach a 3-day consecutive streak.',
    target: 3,
    evaluate: (m) => ({
      current: m.streakCount,
      target: 3,
      unlocked: m.streakCount >= 3,
      requirementText: t(`${Math.min(m.streakCount, 3)} / 3 días seguidos`, `${Math.min(m.streakCount, 3)} / 3 consecutive days`),
    }),
  },
  {
    id: 'streak_iron',
    proTitle: 'Disciplina Sostenida',
    proTitleEn: 'Sustained Discipline',
    rpgTitle: 'Centinela de Hierro',
    rpgTitleEn: 'Iron Sentinel',
    icon: 'flame',
    tone: 'rose',
    category: 'Racha',
    categoryEn: 'Streak',
    proCategory: 'Constancia',
    proCategoryEn: 'Consistency',
    desc: 'Mantén una constancia activa de 7 días consecutivos.',
    descEn: 'Maintain an active 7-day consistency streak.',
    rpgDesc: 'Mantén una racha activa de 7 días consecutivos.',
    rpgDescEn: 'Maintain an active 7-day streak.',
    target: 7,
    evaluate: (m) => ({
      current: m.streakCount,
      target: 7,
      unlocked: m.streakCount >= 7,
      requirementText: t(`${Math.min(m.streakCount, 7)} / 7 días seguidos`, `${Math.min(m.streakCount, 7)} / 7 consecutive days`),
    }),
  },
  {
    id: 'tree_pioneer',
    proTitle: 'Ejecutor de Metas',
    proTitleEn: 'Goal Executor',
    rpgTitle: 'Pionero del Árbol',
    rpgTitleEn: 'Tree Pioneer',
    icon: 'tree',
    tone: 'gold',
    category: 'Árbol',
    categoryEn: 'Tree',
    proCategory: 'Objetivos',
    proCategoryEn: 'Objectives',
    desc: 'Completa tu primer objetivo estratégico.',
    descEn: 'Complete your first strategic objective.',
    rpgDesc: 'Completa tu primer objetivo en el Árbol de Progreso.',
    rpgDescEn: 'Complete your first objective in the Progress Tree.',
    target: 1,
    evaluate: (m) => ({
      current: m.completedNodesCount,
      target: 1,
      unlocked: m.completedNodesCount >= 1,
      requirementText: t(`${Math.min(m.completedNodesCount, 1)} / 1 objetivo completado`, `${Math.min(m.completedNodesCount, 1)} / 1 objective completed`),
    }),
  },
  {
    id: 'tree_architect',
    proTitle: 'Arquitecto de Objetivos',
    proTitleEn: 'Objective Architect',
    rpgTitle: 'Gran Estratega',
    rpgTitleEn: 'Grand Strategist',
    icon: 'crown',
    tone: 'gold',
    category: 'Árbol',
    categoryEn: 'Tree',
    proCategory: 'Objetivos',
    proCategoryEn: 'Objectives',
    desc: 'Completa 5 objetivos estratégicos.',
    descEn: 'Complete 5 strategic objectives.',
    rpgDesc: 'Completa 5 objetivos en el Árbol de Progreso.',
    rpgDescEn: 'Complete 5 objectives in the Progress Tree.',
    target: 5,
    evaluate: (m) => ({
      current: m.completedNodesCount,
      target: 5,
      unlocked: m.completedNodesCount >= 5,
      requirementText: t(`${Math.min(m.completedNodesCount, 5)} / 5 objetivos completados`, `${Math.min(m.completedNodesCount, 5)} / 5 objectives completed`),
    }),
  },
  {
    id: 'task_finisher',
    proTitle: 'Especialista Operativo',
    proTitleEn: 'Operations Specialist',
    rpgTitle: 'Vanguardia Incansable',
    rpgTitleEn: 'Relentless Vanguard',
    icon: 'check',
    tone: 'cyan',
    category: 'Tareas',
    categoryEn: 'Tasks',
    proCategory: 'Ejecución',
    proCategoryEn: 'Execution',
    desc: 'Completa 10 tareas o hábitos registrados.',
    descEn: 'Complete 10 logged tasks or habits.',
    target: 10,
    evaluate: (m) => ({
      current: m.totalDoneTasks,
      target: 10,
      unlocked: m.totalDoneTasks >= 10,
      requirementText: t(`${Math.min(m.totalDoneTasks, 10)} / 10 tareas cumplidas`, `${Math.min(m.totalDoneTasks, 10)} / 10 tasks completed`),
    }),
  },
  {
    id: 'task_master',
    proTitle: 'Alto Rendimiento',
    proTitleEn: 'High Performance',
    rpgTitle: 'Comandante Táctico',
    rpgTitleEn: 'Tactical Commander',
    icon: 'zap',
    tone: 'indigo',
    category: 'Tareas',
    categoryEn: 'Tasks',
    proCategory: 'Ejecución',
    proCategoryEn: 'Execution',
    desc: 'Completa 30 tareas o hábitos acumulados.',
    descEn: 'Complete 30 cumulative tasks or habits.',
    target: 30,
    evaluate: (m) => ({
      current: m.totalDoneTasks,
      target: 30,
      unlocked: m.totalDoneTasks >= 30,
      requirementText: t(`${Math.min(m.totalDoneTasks, 30)} / 30 tareas cumplidas`, `${Math.min(m.totalDoneTasks, 30)} / 30 tasks completed`),
    }),
  },
  {
    id: 'finance_positive',
    proTitle: 'Balance Positivo',
    proTitleEn: 'Positive Balance',
    rpgTitle: 'Mercader Solvente',
    rpgTitleEn: 'Solvent Merchant',
    icon: 'crest-finance',
    tone: 'emerald',
    category: 'Finanzas',
    categoryEn: 'Finance',
    proCategory: 'Finanzas',
    proCategoryEn: 'Finance',
    desc: 'Consigue un patrimonio neto disponible mayor a 0.',
    descEn: 'Achieve an available net worth above 0.',
    target: 1,
    evaluate: (m) => ({
      current: m.balanceCents > 0 ? 1 : 0,
      target: 1,
      unlocked: m.balanceCents > 0,
      requirementText: m.balanceCents > 0
        ? t('Patrimonio neto positivo', 'Positive net worth')
        : t('Requiere balance neto > $0', 'Requires net balance > $0'),
    }),
  },
  {
    id: 'finance_saver',
    proTitle: 'Gestor de Capital',
    proTitleEn: 'Capital Manager',
    rpgTitle: 'Tesorero Soberano',
    rpgTitleEn: 'Sovereign Treasurer',
    icon: 'piggy',
    tone: 'emerald',
    category: 'Finanzas',
    categoryEn: 'Finance',
    proCategory: 'Finanzas',
    proCategoryEn: 'Finance',
    desc: 'Alcanza >= 20% de tasa de ahorro o fondea una meta de ahorro.',
    descEn: 'Reach >= 20% savings rate or fund a savings goal.',
    target: 20,
    evaluate: (m) => {
      const effectivePct = m.hasFundedSavingsGoal ? Math.max(20, m.savingsRatePct) : Math.max(0, m.savingsRatePct);
      return {
        current: Math.min(20, effectivePct),
        target: 20,
        unlocked: effectivePct >= 20,
        requirementText: m.hasFundedSavingsGoal
          ? t('Meta de ahorro activa con fondos', 'Active funded savings goal')
          : t(`${Math.min(20, Math.max(0, m.savingsRatePct))}% / 20% tasa de ahorro`, `${Math.min(20, Math.max(0, m.savingsRatePct))}% / 20% savings rate`),
      };
    },
  },
  {
    id: 'codex_scribe',
    proTitle: 'Documentador',
    proTitleEn: 'Documenter',
    rpgTitle: 'Cronista del Códice',
    rpgTitleEn: 'Codex Chronicler',
    icon: 'crest-wiki',
    tone: 'rose',
    category: 'Wiki',
    categoryEn: 'Wiki',
    proCategory: 'Conocimiento',
    proCategoryEn: 'Knowledge',
    desc: 'Crea al menos 3 entradas activas en la Wiki.',
    descEn: 'Create at least 3 active Wiki entries.',
    target: 3,
    evaluate: (m) => ({
      current: m.codexEntitiesCount,
      target: 3,
      unlocked: m.codexEntitiesCount >= 3,
      requirementText: t(`${Math.min(m.codexEntitiesCount, 3)} / 3 fichas en Wiki`, `${Math.min(m.codexEntitiesCount, 3)} / 3 Wiki entries`),
    }),
  },
  {
    id: 'codex_archivist',
    tier: 'rare',
    proTitle: 'Curador de Conocimiento',
    proTitleEn: 'Knowledge Curator',
    rpgTitle: 'Archivista Supremo',
    rpgTitleEn: 'Supreme Archivist',
    icon: 'feather',
    tone: 'indigo',
    category: 'Wiki',
    categoryEn: 'Wiki',
    proCategory: 'Conocimiento',
    proCategoryEn: 'Knowledge',
    desc: 'Registra 10 o más entradas activas en la Wiki.',
    descEn: 'Record 10 or more active Wiki entries.',
    target: 10,
    evaluate: (m) => ({
      current: m.codexEntitiesCount,
      target: 10,
      unlocked: m.codexEntitiesCount >= 10,
      requirementText: t(`${Math.min(m.codexEntitiesCount, 10)} / 10 fichas en Wiki`, `${Math.min(m.codexEntitiesCount, 10)} / 10 Wiki entries`),
    }),
  },
  {
    id: 'streak_phoenix',
    tier: 'epic',
    proTitle: 'Ritmo Imparable',
    proTitleEn: 'Unstoppable Cadence',
    rpgTitle: 'Fénix de Obsidiana',
    rpgTitleEn: 'Obsidian Phoenix',
    icon: 'flame',
    tone: 'amber',
    category: 'Racha',
    categoryEn: 'Streak',
    proCategory: 'Constancia',
    proCategoryEn: 'Consistency',
    desc: 'Alcanza una racha continua de 21 días consecutivos.',
    descEn: 'Reach a 21-day continuous streak.',
    target: 21,
    evaluate: (m) => ({
      current: m.streakCount,
      target: 21,
      unlocked: m.streakCount >= 21,
      requirementText: t(`${Math.min(m.streakCount, 21)} / 21 días seguidos`, `${Math.min(m.streakCount, 21)} / 21 consecutive days`),
    }),
  },
  {
    id: 'streak_eternal',
    tier: 'mythic',
    proTitle: 'Maestro de Consistencia',
    proTitleEn: 'Consistency Master',
    rpgTitle: 'Titán del Tiempo',
    rpgTitleEn: 'Titan of Time',
    icon: 'crown',
    tone: 'gold',
    category: 'Racha',
    categoryEn: 'Streak',
    proCategory: 'Constancia',
    proCategoryEn: 'Consistency',
    desc: 'Mantén tu disciplina durante 45 días consecutivos.',
    descEn: 'Sustain discipline for 45 consecutive days.',
    target: 45,
    evaluate: (m) => ({
      current: m.streakCount,
      target: 45,
      unlocked: m.streakCount >= 45,
      requirementText: t(`${Math.min(m.streakCount, 45)} / 45 días seguidos`, `${Math.min(m.streakCount, 45)} / 45 consecutive days`),
    }),
  },
  {
    id: 'tree_sovereign',
    tier: 'epic',
    proTitle: 'Director Estratégico',
    proTitleEn: 'Strategic Director',
    rpgTitle: 'Soberano del Árbol',
    rpgTitleEn: 'Tree Sovereign',
    icon: 'crown',
    tone: 'gold',
    category: 'Árbol',
    categoryEn: 'Tree',
    proCategory: 'Objetivos',
    proCategoryEn: 'Objectives',
    desc: 'Completa 12 objetivos estratégicos en tu mapa.',
    descEn: 'Complete 12 strategic objectives on your map.',
    target: 12,
    evaluate: (m) => ({
      current: m.completedNodesCount,
      target: 12,
      unlocked: m.completedNodesCount >= 12,
      requirementText: t(`${Math.min(m.completedNodesCount, 12)} / 12 objetivos completados`, `${Math.min(m.completedNodesCount, 12)} / 12 objectives completed`),
    }),
  },
  {
    id: 'task_titan',
    tier: 'epic',
    proTitle: 'Operador Élite',
    proTitleEn: 'Elite Operator',
    rpgTitle: 'Campeón de Hazañas',
    rpgTitleEn: 'Champion of Deeds',
    icon: 'zap',
    tone: 'cyan',
    category: 'Tareas',
    categoryEn: 'Tasks',
    proCategory: 'Ejecución',
    proCategoryEn: 'Execution',
    desc: 'Supera las 75 tareas o hábitos completados.',
    descEn: 'Surpass 75 completed tasks or habits.',
    target: 75,
    evaluate: (m) => ({
      current: m.totalDoneTasks,
      target: 75,
      unlocked: m.totalDoneTasks >= 75,
      requirementText: t(`${Math.min(m.totalDoneTasks, 75)} / 75 tareas cumplidas`, `${Math.min(m.totalDoneTasks, 75)} / 75 tasks completed`),
    }),
  },
  {
    id: 'habit_devotee',
    tier: 'rare',
    proTitle: 'Sistema de Hábitos',
    proTitleEn: 'Habit Architect',
    rpgTitle: 'Forjador de Rituales',
    rpgTitleEn: 'Ritual Forger',
    icon: 'check',
    tone: 'emerald',
    category: 'Hábitos',
    categoryEn: 'Habits',
    proCategory: 'Hábitos',
    proCategoryEn: 'Habits',
    desc: 'Mantén al menos 3 hábitos diarios activos en Desarrollo Personal.',
    descEn: 'Maintain at least 3 active daily habits in Personal Growth.',
    target: 3,
    evaluate: (m) => ({
      current: m.habitsCount,
      target: 3,
      unlocked: m.habitsCount >= 3,
      requirementText: t(`${Math.min(m.habitsCount, 3)} / 3 hábitos activos`, `${Math.min(m.habitsCount, 3)} / 3 active habits`),
    }),
  },
  {
    id: 'study_scholar',
    tier: 'rare',
    proTitle: 'Especialización Continua',
    proTitleEn: 'Continuous Learning',
    rpgTitle: 'Erudito de Apex',
    rpgTitleEn: 'Apex Scholar',
    icon: 'award',
    tone: 'indigo',
    category: 'Formación',
    categoryEn: 'Study',
    proCategory: 'Formación',
    proCategoryEn: 'Study',
    desc: 'Registra al menos 20 horas en tu registro extracurricular o de estudio.',
    descEn: 'Log at least 20 hours in your extracurricular or study tracker.',
    target: 20,
    evaluate: (m) => ({
      current: Math.round(m.extracurricularHours),
      target: 20,
      unlocked: m.extracurricularHours >= 20,
      requirementText: t(`${Math.min(Math.round(m.extracurricularHours), 20)} / 20 h registradas`, `${Math.min(Math.round(m.extracurricularHours), 20)} / 20 hrs logged`),
    }),
  },
  {
    id: 'finance_tx_tracker',
    tier: 'rare',
    proTitle: 'Control Contable',
    proTitleEn: 'Ledger Mastery',
    rpgTitle: 'Escriba del Tesoro',
    rpgTitleEn: 'Treasury Scribe',
    icon: 'crest-finance',
    tone: 'cyan',
    category: 'Finanzas',
    categoryEn: 'Finance',
    proCategory: 'Finanzas',
    proCategoryEn: 'Finance',
    desc: 'Registra al menos 25 movimientos reales en Finanzas.',
    descEn: 'Record at least 25 real transactions in Finance.',
    target: 25,
    evaluate: (m) => ({
      current: m.transactionsCount,
      target: 25,
      unlocked: m.transactionsCount >= 25,
      requirementText: t(`${Math.min(m.transactionsCount, 25)} / 25 movimientos`, `${Math.min(m.transactionsCount, 25)} / 25 transactions`),
    }),
  },
  {
    id: 'finance_fortress',
    tier: 'epic',
    proTitle: 'Fortaleza Patrimonial',
    proTitleEn: 'Wealth Fortress',
    rpgTitle: 'Guardián de la Bóveda',
    rpgTitleEn: 'Vault Guardian',
    icon: 'shield',
    tone: 'gold',
    category: 'Finanzas',
    categoryEn: 'Finance',
    proCategory: 'Finanzas',
    proCategoryEn: 'Finance',
    desc: 'Alcanza >= 35% de tasa de ahorro o ten 3 metas de ahorro fondeadas.',
    descEn: 'Reach >= 35% savings rate or hold 3 funded savings goals.',
    target: 3,
    evaluate: (m) => {
      const score = m.savingsRatePct >= 35 ? 3 : Math.min(3, m.fundedGoalsCount);
      return {
        current: score,
        target: 3,
        unlocked: m.savingsRatePct >= 35 || m.fundedGoalsCount >= 3,
        requirementText: m.savingsRatePct >= 35
          ? t(`${m.savingsRatePct}% de ahorro sostenido`, `${m.savingsRatePct}% sustained savings`)
          : t(`${score} / 3 metas fondeadas (o 35% ahorro)`, `${score} / 3 funded goals (or 35% savings)`),
      };
    },
  },
  {
    id: 'apex_polymath',
    tier: 'mythic',
    proTitle: 'Síntesis Core Ag-47',
    proTitleEn: 'Core Ag-47 Synthesis',
    rpgTitle: 'Núcleo Silver Perfecto',
    rpgTitleEn: 'Perfect Silver Core',
    icon: 'crest-hub',
    tone: 'cyan',
    category: 'Ecosistema',
    categoryEn: 'Ecosystem',
    proCategory: 'Ecosistema',
    proCategoryEn: 'Ecosystem',
    desc: 'Activa los pilares Apex: >= 1 objetivo, >= 1 ficha Wiki y >= 5 movimientos.',
    descEn: 'Activate all Apex pillars: >= 1 objective, >= 1 Wiki entry & >= 5 transactions.',
    target: 3,
    evaluate: (m) => {
      const p1 = m.completedNodesCount >= 1 ? 1 : 0;
      const p2 = m.codexEntitiesCount >= 1 ? 1 : 0;
      const p3 = m.transactionsCount >= 5 ? 1 : 0;
      const cur = p1 + p2 + p3;
      return {
        current: cur,
        target: 3,
        unlocked: cur === 3,
        requirementText: t(`${cur} / 3 pilares de Apex activos`, `${cur} / 3 active Apex pillars`),
      };
    },
  },
]);

export function computeProfileTitles() {
  const cs = store.commandState;
  const op = cs?.operator || {};
  const tel = computeStrategyTelemetry();
  const savingsGoals = Array.isArray(cs?.treasury?.savings_goals) ? cs.treasury.savings_goals : [];
  const fundedGoalsCount = savingsGoals.filter((g) => (Number(g.saved_cents) || 0) > 0).length;
  const hasFundedSavingsGoal = fundedGoalsCount > 0;
  const habitsCount = Array.isArray(cs?.habits) ? cs.habits.filter((hb) => !hb.deleted_at).length : 0;
  const txList = Array.isArray(cs?.treasury?.transactions) ? cs.treasury.transactions.filter((tx) => !tx.deleted_at) : [];
  const ecLogs = Array.isArray(cs?.student_workspace?.extracurricular?.logs) ? cs.student_workspace.extracurricular.logs : [];
  const extracurricularHours = ecLogs.reduce((acc, row) => acc + (Number(row.hours) || 0), 0);

  const metrics = {
    streakCount: Number(op.streak?.count) || 0,
    completedNodesCount: Number(tel.completedNodesCount) || 0,
    totalDoneTasks: Number(tel.totalDoneTasks) || 0,
    balanceCents: Number(tel.balanceCents) || 0,
    savingsRatePct: Number(tel.savingsRatePct) || 0,
    hasFundedSavingsGoal,
    fundedGoalsCount,
    habitsCount,
    transactionsCount: txList.length,
    extracurricularHours,
    codexEntitiesCount: Number(tel.codexEntitiesCount) || 0,
  };

  const equippedRaw = op.equipped_title_id || '';
  const items = TITLE_CATALOG.map((entry) => {
    const res = entry.evaluate(metrics);
    const pct = res.target > 0 ? Math.max(0, Math.min(100, Math.round((res.current / res.target) * 100))) : 0;
    const displayTitle = term(
      t(entry.proTitle, entry.proTitleEn || entry.proTitle),
      t(entry.rpgTitle, entry.rpgTitleEn || entry.rpgTitle),
    );
    const displayCategory = term(
      t(entry.proCategory || entry.category, entry.proCategoryEn || entry.categoryEn || entry.category),
      t(entry.category, entry.categoryEn || entry.category),
    );
    const displayDesc = term(
      t(entry.desc, entry.descEn || entry.desc),
      t(entry.rpgDesc || entry.desc, entry.rpgDescEn || entry.descEn || entry.desc),
    );
    return {
      ...entry,
      title: displayTitle,
      category: displayCategory,
      desc: displayDesc,
      current: res.current,
      target: res.target,
      pct,
      unlocked: Boolean(res.unlocked),
      requirementText: res.requirementText,
      equipped: false,
    };
  });

  let equippedItem = items.find((i) => i.id === equippedRaw && i.unlocked);
  if (!equippedItem && op.rank) {
    equippedItem = items.find(
      (i) => i.unlocked && (i.proTitle === op.rank || i.rpgTitle === op.rank || i.title === op.rank)
    );
  }
  if (!equippedItem) {
    equippedItem = items.find((i) => i.unlocked) || null;
  }
  if (equippedItem) {
    equippedItem.equipped = true;
  }

  return {
    equippedId: equippedItem ? equippedItem.id : '',
    equippedTitle: equippedItem ? equippedItem.title : term(t('Sin logro equipado', 'No achievement equipped'), t('Sin logros aún', 'No achievements yet')),
    equippedItem,
    items,
  };
}

export function getEquippedTitleMeta() {
  const gallery = computeProfileTitles();
  return gallery.equippedItem || gallery.items[0];
}

export function applyTheme(themeName) {
  const next = resolveThemeId(themeName);
  const meta = getThemeMeta(next);
  store.config.theme = next;
  if (typeof document !== 'undefined') {
    if (document.documentElement) {
      document.documentElement.setAttribute('data-theme', next);
      document.documentElement.dataset.themeMode = meta.mode;
    }
    if (document.body) {
      for (const cls of [...document.body.classList]) {
        if (cls.startsWith('theme-')) {
          document.body.classList.remove(cls);
        }
      }
      document.body.classList.add(next);
    }
  }
  bus.emit('theme.changed', { theme: next, rawTheme: themeName, meta });
  return next;
}

export function applyAnimations(level) {
  const normalized = level === 'off' ? 'reduced' : level;
  const next = normalized === 'subtle' || normalized === 'reduced' ? normalized : 'full';
  store.animations = next;
  if (!store.config) store.config = {};
  store.config.animations = next;
  if (typeof document !== 'undefined') {
    if (document.documentElement) {
      document.documentElement.dataset.animations = next;
    }
    if (document.body) {
      document.body.classList.remove('anim-full', 'anim-subtle', 'anim-reduced');
      document.body.classList.add(`anim-${next}`);
    }
  }
  if (typeof window !== 'undefined' && typeof window.__aegisMotionSyncLevel === 'function') {
    window.__aegisMotionSyncLevel(next, store.displayPrefs);
  }
  try {
    window.localStorage.setItem('aegis_animations', next);
  } catch (_e) {
    // Ignorar en modo aislado
  }
  bus.emit('animations.changed', { animations: next });
  return next;
}

export const applyAnimationMode = applyAnimations;

export function isReducedAnim() {
  return store.animations === 'reduced';
}

export const APEX_MODULES_CATALOG = Object.freeze([
  { id: 'finance', name: 'Finanzas', nameEn: 'Finance', accent: '#34D399', icon: 'wallet', defaultView: 'wallet' },
  { id: 'growth', name: 'Desarrollo', nameEn: 'Growth', accent: '#8B5CF6', icon: 'target', defaultView: 'command' },
  { id: 'entertainment', name: 'Entretenimiento', nameEn: 'Entertainment', accent: '#FF5A3C', icon: 'film', defaultView: 'entertainment-media' },
  { id: 'wiki', name: 'Wiki / Códice', nameEn: 'Wiki / Codex', accent: '#38BDF8', icon: 'book-open', defaultView: 'codex' },
  { id: 'strata', name: 'Strata', nameEn: 'Strata', accent: '#F5B544', icon: 'layers', defaultView: 'strata' },
]);

export const DEFAULT_MODULE_STATES = Object.freeze({
  finance: true,
  growth: true,
  entertainment: true,
  wiki: true,
  strata: true,
});

export const DEFAULT_UI_PREFS = Object.freeze({
  ui_scale: 100,
  ui_density: 'balanced',
  corner_style: 'rounded',
  bg_effects: true,
  card_fx: true,
  splash_speed: 'fast',
  start_view: 'hub',
  confirm_deletes: true,
  icon_style: 'vivid',
  language: 'es',
  tutorial_completed: false,
  chart_motion: true,
  ui_layout: 'bento',
  week_start: 'monday',
  due_day_mode: 'day_of_month',
  hub_primary_module: 'finance',
  module_states: DEFAULT_MODULE_STATES,
});

export function normalizeUiPrefs(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const scaleNum = Number(src.ui_scale);
  const ui_scale = scaleNum === 90 || scaleNum === 110 ? scaleNum : 100;
  const ui_density = ['compact', 'balanced', 'comfortable'].includes(src.ui_density)
    ? src.ui_density
    : 'balanced';
  const corner_style = ['sharp', 'rounded', 'soft'].includes(src.corner_style)
    ? src.corner_style
    : 'rounded';
  const bg_effects = typeof src.bg_effects === 'boolean' ? src.bg_effects : true;
  const card_fx = typeof src.card_fx === 'boolean' ? src.card_fx : true;
  const splash_speed = ['fast', 'normal', 'off'].includes(src.splash_speed)
    ? src.splash_speed
    : 'fast';
  const start_view = ['hub', 'today', 'missions', 'treasury', 'codex-index', 'last'].includes(src.start_view)
    ? src.start_view
    : 'hub';
  const confirm_deletes = typeof src.confirm_deletes === 'boolean' ? src.confirm_deletes : true;
  const icon_style = src.icon_style === 'translucent' ? 'translucent' : 'vivid';
  const language = src.language === 'en' ? 'en' : 'es';
  const tutorial_completed = typeof src.tutorial_completed === 'boolean' ? src.tutorial_completed : false;
  const onboarding_completed = typeof src.onboarding_completed === 'boolean' ? src.onboarding_completed : false;
  const rawStep = Number(src.onboarding_step);
  const onboarding_step = Number.isInteger(rawStep) && rawStep >= 0 && rawStep <= 5 ? rawStep : 0;
  const onboarding_profile =
    src.onboarding_profile && typeof src.onboarding_profile === 'object' ? { ...src.onboarding_profile } : {};
  const tour_progress =
    src.tour_progress && typeof src.tour_progress === 'object' ? { ...src.tour_progress } : {};
  const chart_motion = typeof src.chart_motion === 'boolean' ? src.chart_motion : true;
  // Migración silenciosa: director / stellar / dock -> bento; únicas estructuras internas: bento y standard.
  const ui_layout = src.ui_layout === 'standard' ? 'standard' : 'bento';
  const week_start = src.week_start === 'sunday' ? 'sunday' : 'monday';
  const due_day_mode = src.due_day_mode === 'weekday' ? 'weekday' : 'day_of_month';
  const hub_primary_module = ['finance', 'growth', 'entertainment', 'wiki', 'strata'].includes(src.hub_primary_module)
    ? src.hub_primary_module
    : 'finance';
  const rawMods = src.module_states && typeof src.module_states === 'object' ? src.module_states : {};
  const module_states = {
    finance: typeof rawMods.finance === 'boolean' ? rawMods.finance : true,
    growth: typeof rawMods.growth === 'boolean' ? rawMods.growth : true,
    entertainment: typeof rawMods.entertainment === 'boolean' ? rawMods.entertainment : true,
    wiki: typeof rawMods.wiki === 'boolean' ? rawMods.wiki : true,
    strata: typeof rawMods.strata === 'boolean' ? rawMods.strata : true,
  };
  return {
    ui_scale,
    ui_density,
    corner_style,
    bg_effects,
    card_fx,
    splash_speed,
    start_view,
    confirm_deletes,
    icon_style,
    language,
    tutorial_completed,
    onboarding_completed,
    onboarding_step,
    onboarding_profile,
    tour_progress,
    chart_motion,
    ui_layout,
    week_start,
    due_day_mode,
    hub_primary_module,
    module_states,
  };
}

export function isBentoLayout() {
  return getUiPrefs().ui_layout !== 'standard';
}

export function isDockLayout() {
  return false;
}

export function isDirectorLayout() {
  return false;
}

export function isModuleEnabled(moduleId) {
  const id = String(moduleId || '').trim().toLowerCase();
  if (!id || id === 'hub' || id === 'settings') return true;
  if (id === 'strata' && store.paths?.strata_installed === false) return false;
  if (id === 'wiki' && store.paths?.wiki_installed === false) return false;
  const states = getUiPrefs().module_states || DEFAULT_MODULE_STATES;
  if (typeof states[id] === 'boolean') return states[id];
  return true;
}

export function getModuleCatalog() {
  const en = getAppLanguage() === 'en';
  return APEX_MODULES_CATALOG.map((m) => ({
    ...m,
    label: en ? m.nameEn : m.name,
    enabled: isModuleEnabled(m.id),
  }));
}

export async function setModuleEnabled(moduleId, enabled, { persist = true } = {}) {
  const id = String(moduleId || '').trim().toLowerCase();
  if (!['finance', 'growth', 'entertainment', 'wiki', 'strata'].includes(id)) return false;
  const nextVal = Boolean(enabled);
  if (!store.config) store.config = {};
  const curPrefs = getUiPrefs();
  const nextStates = { ...(curPrefs.module_states || DEFAULT_MODULE_STATES), [id]: nextVal };
  const nextPrefs = { ...curPrefs, module_states: nextStates };
  applyUiPrefs(nextPrefs);
  bus.emit('modules.changed', { moduleId: id, enabled: nextVal, module_states: nextStates });
  bus.emit('state.updated', { action: 'module_state.changed', moduleId: id, enabled: nextVal });
  if (persist && store.ready) {
    setSaveStatus('GUARDANDO…');
    try {
      const res = await callDispatch('settings.update', { ui_prefs: { module_states: nextStates } });
      if (res?.config) store.config = res.config;
      setSaveStatus('GUARDADO');
    } catch (_err) {
      setSaveStatus('GUARDADO');
    }
  }
  return nextVal;
}

export function getHubPrimaryModule() {
  return getUiPrefs().hub_primary_module || 'finance';
}

export async function setHubPrimaryModule(moduleId, { persist = true } = {}) {
  const id = ['finance', 'growth', 'entertainment', 'wiki', 'strata'].includes(moduleId) ? moduleId : 'finance';
  if (!store.config) store.config = {};
  const nextPrefs = { ...getUiPrefs(), hub_primary_module: id };
  applyUiPrefs(nextPrefs);
  bus.emit('state.updated', { action: 'hub_primary.changed', hub_primary_module: id });
  if (persist && store.ready) {
    setSaveStatus('GUARDANDO…');
    try {
      const res = await callDispatch('settings.update', { ui_prefs: { hub_primary_module: id } });
      if (res?.config) store.config = res.config;
      setSaveStatus('GUARDADO');
    } catch (_err) {
      setSaveStatus('GUARDADO');
    }
  }
  return id;
}

export function saveLastOpenedModule(appId) {
  if (!['finance', 'growth', 'entertainment', 'wiki', 'strata'].includes(appId)) return;
  try {
    window.localStorage.setItem('apex_last_opened_module', appId);
  } catch {
    // ignore
  }
}

export function loadLastOpenedModule() {
  try {
    const v = window.localStorage.getItem('apex_last_opened_module');
    if (['finance', 'growth', 'entertainment', 'wiki', 'strata'].includes(v)) return v;
  } catch {
    // ignore
  }
  return null;
}

export async function setUiLayout(layout, { persist = true } = {}) {
  const next = layout === 'standard' ? 'standard' : 'bento';
  if (!store.config) store.config = {};
  const nextPrefs = { ...getUiPrefs(), ui_layout: next };
  applyUiPrefs(nextPrefs);
  bus.emit('ui_layout.changed', { layout: next });
  bus.emit('state.updated', { action: 'ui_layout.changed', layout: next });
  if (persist && store.ready) {
    setSaveStatus('GUARDANDO…');
    try {
      const res = await callDispatch('settings.update', { ui_prefs: { ui_layout: next } });
      if (res?.config) store.config = res.config;
      setSaveStatus('GUARDADO');
    } catch (_err) {
      setSaveStatus('GUARDADO');
    }
  }
  return next;
}

export function getUiPrefs() {
  return normalizeUiPrefs(store.config?.ui_prefs);
}

export function shouldConfirmDeletes() {
  return getUiPrefs().confirm_deletes;
}

export function applyUiPrefs(uiPrefs = null) {
  const prevLang = store?.config?.ui_prefs?.language === 'en' ? 'en' : 'es';
  const normalized = normalizeUiPrefs(uiPrefs || store.config?.ui_prefs);
  if (!store.config) store.config = {};
  store.config.ui_prefs = normalized;
  if (typeof document !== 'undefined') {
    const scaleStr = String(normalized.ui_scale / 100);
    if (document.documentElement) {
      document.documentElement.lang = normalized.language;
    }
    const targets = [document.documentElement, document.body].filter(Boolean);
    for (const el of targets) {
      el.dataset.uiDensity = normalized.ui_density;
      el.dataset.cornerStyle = normalized.corner_style;
      el.dataset.bgFx = normalized.bg_effects ? 'true' : 'false';
      el.dataset.cardFx = normalized.card_fx ? 'true' : 'false';
      el.dataset.splashSpeed = normalized.splash_speed;
      el.dataset.iconStyle = normalized.icon_style;
      el.dataset.language = normalized.language;
      el.dataset.uiLayout = normalized.ui_layout;
      el.style.setProperty('--ui-scale', scaleStr);
    }
    if (document.body) {
      document.body.classList.toggle('icons-vivid', normalized.icon_style === 'vivid');
      document.body.classList.toggle('icons-translucent', normalized.icon_style === 'translucent');
      document.body.classList.toggle('chart-motion-on', Boolean(normalized.chart_motion));
      document.body.classList.toggle('layout-bento', normalized.ui_layout === 'bento');
      document.body.classList.toggle('layout-dock', normalized.ui_layout === 'dock');
      document.body.classList.toggle('layout-standard', normalized.ui_layout === 'standard');
    }
  }
  try {
    localStorage.setItem('strata_language', normalized.language);
  } catch {
    // ignore storage errors
  }
  bus.emit('ui_prefs.changed', { uiPrefs: normalized, languageChanged: prevLang !== normalized.language });
  return normalized;
}

export async function initializeStore() {
  setSaveStatus('GUARDANDO…');
  const data = await callBootstrap();
  setFeatureFlagsSnapshot(data.features || {});
  store.config = data.config || {};
  store.commandState = data.command_state;
  store.economy = data.economy;
  store.activeCodex = data.active_codex;
  store.codexList = data.codex_list || [];
  store.backups = data.backups || [];
  store.dailyBackups = data.daily_backups || [];
  store.cloudAuth = data.cloud_auth || null;
  store.securityStatus = data.security_status || null;
  store.autostartStatus = data.autostart_status || null;
  store.freshTestMode = Boolean(data.fresh_test_mode);
  store.paths = data.paths || {};
  store.postersBaseUrl = data.paths?.posters_base_url || data.config?.posters_base_url || '';
  store.displayPrefs = data.display_prefs || { version: 1, gpu_mode: 'standard_stable' };
  if (typeof document !== 'undefined' && document.body) {
    document.body.classList.toggle('gpu-software-safe', store.displayPrefs?.gpu_mode === 'software_safe');
  }
  store.ready = true;

  if (store.activeCodex && Array.isArray(store.activeCodex.entities)) {
    const firstActive = store.activeCodex.entities.find((e) => !e.deleted_at);
    store.selectedCodexEntityId = firstActive ? firstActive.id : null;
  }

  applyTheme(store.config.theme);
  applyAnimations(store.config.animations || loadSavedAnimations());
  applyUiPrefs(store.config.ui_prefs);
  recordGeneralAppActivity(false);
  const initialAppMode = store.commandState?.operator?.app_mode || store.appMode || 'rpg';
  applyAppMode(initialAppMode);
  setSaveStatus('GUARDADO');
  bus.emit('store.ready', { recoveryNotices: data.recovery_notices || [] });
  return data;
}

let _cloudAutoSyncTimer = 0;

function shouldAutoSyncAction(action) {
  const act = String(action || '');
  if (!act || act.startsWith('cloud.') || act === 'cycle.check' || act === 'state.flush' || act === 'backup.list') {
    return false;
  }
  return Boolean(store.cloudAuth?.connected && store.cloudAuth?.provider === 'supabase' && store.cloudAuth?.user);
}

export function scheduleDebouncedCloudSync(delayMs = 1800) {
  if (typeof window === 'undefined') return;
  if (_cloudAutoSyncTimer) {
    window.clearTimeout(_cloudAutoSyncTimer);
  }
  _cloudAutoSyncTimer = window.setTimeout(async () => {
    _cloudAutoSyncTimer = 0;
    if (!store.cloudAuth?.connected || store.cloudAuth?.provider !== 'supabase' || !store.cloudAuth?.user) {
      return;
    }
    try {
      await callDispatch('cloud.sync.auto', {}, 20000);
    } catch {
      // Silencioso en segundo plano para no interrumpir la UI
    }
  }, Math.max(1500, Number(delayMs) || 1800));
}

/**
 * Ejecuta una acción en el backend con registro opcional en Undo/Redo y actualización reactiva.
 */
export async function dispatchAction(action, payload = {}, options = {}) {
  const { recordUndo = true, emitEvent = null, silent = false } = options;
  const pushedUndoSnap = recordUndo && store.ready ? pushUndoSnapshot(action) : null;

  setSaveStatus('GUARDANDO…');
  try {
    const timeoutMs =
      options.timeoutMs !== undefined
        ? options.timeoutMs
        : String(action || '').startsWith('cloud.')
          ? 25000
          : 12000;
    const res = await callDispatch(action, payload, timeoutMs);
    if (res?.paths?.media_base_url) {
      setMediaBaseUrl(res.paths.media_base_url);
    }
    if (res?.paths?.posters_base_url) {
      store.postersBaseUrl = res.paths.posters_base_url;
    }
    if (res.command_state) {
      store.commandState = res.command_state;
      recordGeneralAppActivity(true);
      const nextMode = res.command_state?.operator?.app_mode;
      if (nextMode === 'pro' || nextMode === 'rpg') {
        if (nextMode !== store.appMode) {
          applyAppMode(nextMode);
        }
      }
    }
    if (res.economy) {
      store.economy = res.economy;
    }
    if (res.codex) {
      store.activeCodex = res.codex;
    }
    if (res.active_codex) {
      store.activeCodex = res.active_codex;
    }
    if (res.codex_list) {
      store.codexList = res.codex_list;
    }
    if (res.backups) {
      store.backups = res.backups;
    }
    if (Array.isArray(res.daily_backups)) {
      store.dailyBackups = res.daily_backups;
    }
    if (res.cloud_auth !== undefined) {
      store.cloudAuth = res.cloud_auth;
    }
    if (res.security_status !== undefined) {
      store.securityStatus = res.security_status;
    }
    if (action === 'cloud.auth.logout') {
      store.cloudAuth = res.cloud_auth || {
        connected: false,
        provider: 'local',
        user: null,
        plan: 'free',
        plan_tier: 'free',
        pro: false,
        level: 0,
        xp: 0,
        achievements_count: 0,
      };
      store._undoStack.length = 0;
      store._redoStack.length = 0;
      const firstActive = Array.isArray(store.activeCodex?.entities)
        ? store.activeCodex.entities.find((e) => !e.deleted_at)
        : null;
      store.selectedCodexEntityId = firstActive ? firstActive.id : null;
      try {
        for (const k of [
          'aegis_active_decrees',
          'aegis_focus_timer_v5',
          'aegis_habit_week_log_v1',
          'aegis_task_due_dates_v1',
        ]) {
          window.localStorage?.removeItem(k);
        }
        window.sessionStorage?.clear();
      } catch (_e) {
        // Ignorar si storage está restringido
      }
    }
    if (res.config && String(action || '').startsWith('cloud.')) {
      store.config = res.config;
      applyTheme(store.config.theme);
      applyUiPrefs(store.config.ui_prefs);
    }
    if (res.config) {
      const prevTheme = store.config?.theme;
      const prevAnim = store.animations;
      store.config = { ...store.config, ...res.config };
      const bodyHasTheme =
        typeof document !== 'undefined' &&
        Boolean(document.body?.classList?.contains(resolveThemeId(store.config.theme)));
      if (store.config.theme && (store.config.theme !== prevTheme || !bodyHasTheme)) {
        applyTheme(store.config.theme);
      }
      if (res.config.animations && res.config.animations !== prevAnim) {
        applyAnimations(res.config.animations);
      }
      if (res.config.ui_prefs) {
        applyUiPrefs(res.config.ui_prefs);
      }
    }

    setSaveStatus('GUARDADO');
    if (shouldAutoSyncAction(action)) {
      scheduleDebouncedCloudSync(1800);
    }
    if (!silent) {
      bus.emit('state.updated', { action, payload, result: res });
    }
    if (emitEvent) {
      bus.emit(emitEvent, res);
    }
    return res;
  } catch (err) {
    if (pushedUndoSnap) {
      const idx = store._undoStack.lastIndexOf(pushedUndoSnap);
      if (idx >= 0) store._undoStack.splice(idx, 1);
    }
    setSaveStatus('ERROR');
    throw err;
  }
}

export async function performUndo() {
  if (store._undoStack.length === 0) return false;
  const currentSnap = cloneSnapshot();
  const prevSnap = store._undoStack.pop();
  setSaveStatus('GUARDANDO…');
  try {
    const res = await callDispatch('state.restore_snapshot', prevSnap);
    if (currentSnap) {
      store._redoStack.push(currentSnap);
    }
    store.commandState = res.command_state;
    store.economy = res.economy;
    if (res.active_codex) store.activeCodex = res.active_codex;
    if (res.codex_list) store.codexList = res.codex_list;
    setSaveStatus('GUARDADO');
    bus.emit('state.updated', { action: 'undo', result: res });
    bus.emit('history.changed', {
      canUndo: store._undoStack.length > 0,
      canRedo: store._redoStack.length > 0,
    });
    return true;
  } catch (err) {
    setSaveStatus('ERROR');
    throw err;
  }
}

export async function performRedo() {
  if (store._redoStack.length === 0) return false;
  const currentSnap = cloneSnapshot();
  const nextSnap = store._redoStack.pop();
  setSaveStatus('GUARDANDO…');
  try {
    const res = await callDispatch('state.restore_snapshot', nextSnap);
    if (currentSnap) {
      store._undoStack.push(currentSnap);
    }
    store.commandState = res.command_state;
    store.economy = res.economy;
    if (res.active_codex) store.activeCodex = res.active_codex;
    if (res.codex_list) store.codexList = res.codex_list;
    setSaveStatus('GUARDADO');
    bus.emit('state.updated', { action: 'redo', result: res });
    bus.emit('history.changed', {
      canUndo: store._undoStack.length > 0,
      canRedo: store._redoStack.length > 0,
    });
    return true;
  } catch (err) {
    setSaveStatus('ERROR');
    throw err;
  }
}

export function togglePrivacyMode(forceValue = null) {
  const next = typeof forceValue === 'boolean' ? forceValue : !store.privacyMode;
  store.privacyMode = next;
  try {
    window.localStorage.setItem('aegis_privacy_mode', next ? '1' : '0');
  } catch (_e) {
    // Ignorar
  }
  bus.emit('privacy.changed', { privacyMode: next });
  bus.emit('state.updated', { action: 'privacy.toggle' });
  return next;
}

export function getCurrencySymbol() {
  const code = store.config?.regional?.currency || 'ARS';
  return (CURRENCY_META[code] && CURRENCY_META[code].symbol) || '$';
}

/**
 * Formatea centavos enteros sin usar punto flotante (ej. 285050 -> "$ 2.850,50").
 * Respeta Modo Privacidad global cuando respectPrivacy = true.
 */
export function formatCents(cents, options = {}) {
  const sym = options?.symbol || getCurrencySymbol();
  const respectPrivacy = options?.respectPrivacy !== false;
  if (respectPrivacy && store.privacyMode) {
    return `${sym} •••••`;
  }
  const n = Number.isInteger(cents) ? cents : Math.trunc(Number(cents) || 0);
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(n);
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  const wholeFormatted = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${sign}${sym} ${wholeFormatted},${frac}`;
}

/**
 * Configuración bimonetaria leída desde treasury (con valores seguros por defecto).
 */
export function getBimonetaryConfig() {
  const tr = store.commandState?.treasury || {};
  const currency = store.config?.regional?.currency || 'ARS';
  const rawRate = Number(tr.usd_rate);
  const usdRate = Number.isFinite(rawRate) && rawRate > 0 ? rawRate : 1000;
  return {
    enabled: Boolean(tr.bimonetary_enabled),
    usdRate,
    currency,
  };
}

/**
 * Convierte centavos en moneda local a centavos USD usando usdRate.
 */
export function convertCentsToUsdCents(cents, usdRate = null) {
  const cfg = getBimonetaryConfig();
  const rate = Number(usdRate) > 0 ? Number(usdRate) : cfg.usdRate;
  const n = Number.isInteger(cents) ? cents : Math.trunc(Number(cents) || 0);
  if (cfg.currency === 'USD') return n;
  return Math.round(n / rate);
}

/**
 * Formatea centavos en dólares estadounidenses respetando store.privacyMode.
 */
export function formatUsdCents(usdCents, options = {}) {
  return formatCents(usdCents, { ...options, symbol: 'US$' });
}

/**
 * Devuelve un desglose bimonetario opcional ($ Local vs USD equivalente) manteniendo store.privacyMode intacto.
 */
export function getBimonetaryParts(cents, options = {}) {
  const cfg = getBimonetaryConfig();
  const respectPrivacy = options?.respectPrivacy !== false;
  const masked = Boolean(respectPrivacy && store.privacyMode);
  const localText = formatCents(cents, options);
  const enabled = options?.forceBimonetary === true || cfg.enabled;
  const rate = Number(options?.usdRate) > 0 ? Number(options.usdRate) : cfg.usdRate;
  const canConvert = cfg.currency !== 'USD' && rate > 0;

  if (masked) {
    return {
      masked: true,
      enabled,
      usdRate: rate,
      localText,
      usdText: enabled && canConvert ? 'US$ •••••' : '',
      combinedText: localText,
    };
  }

  const usdCents = canConvert ? convertCentsToUsdCents(cents, rate) : Number(cents) || 0;
  const usdText = canConvert ? formatUsdCents(usdCents, options) : '';
  return {
    masked: false,
    enabled,
    usdRate: rate,
    localText,
    usdText,
    combinedText: enabled && usdText ? `${localText} · ≈ ${usdText}` : localText,
  };
}

/**
 * Formatea centavos en modo local, USD equivalente o dual según options.mode o treasury.bimonetary_enabled.
 * mode: 'local' | 'usd' | 'dual' (por defecto 'dual' si bimonetary_enabled, si no 'local').
 */
export function formatBimonetaryCents(cents, options = {}) {
  const parts = getBimonetaryParts(cents, options);
  const mode = options?.mode || (parts.enabled ? 'dual' : 'local');
  if (parts.masked) {
    return mode === 'usd' ? 'US$ •••••' : parts.localText;
  }
  if (mode === 'usd' && parts.usdText) {
    return parts.usdText;
  }
  if (mode === 'dual' && parts.usdText) {
    return `${parts.localText} · ≈ ${parts.usdText}`;
  }
  return parts.localText;
}

/**
 * Mini-calculadora aritmética segura sin eval ni Function (+, -, *, /, paréntesis).
 * Acepta formatos como "1200+3500", "450*3", "(1500+250)/2", "1.200,50+300".
 */
export function evaluateMathExpr(rawExpr) {
  if (typeof rawExpr !== 'string' && typeof rawExpr !== 'number') return null;
  let src = String(rawExpr).trim().replace(/\$/g, '').replace(/US\$/gi, '').replace(/€/g, '').replace(/\s+/g, '');
  if (!src || /[^0-9.,+\-*/()]/.test(src)) return null;

  const tokens = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if ('+-*/()'.includes(ch)) {
      tokens.push({ type: 'op', val: ch });
      i += 1;
    } else {
      let numStr = '';
      while (i < src.length && /[0-9.,]/.test(src[i])) {
        numStr += src[i];
        i += 1;
      }
      // Normalizar separadores locales (ej: "1.250,50" -> "1250.50")
      const lastComma = numStr.lastIndexOf(',');
      const lastDot = numStr.lastIndexOf('.');
      let normalized = numStr;
      if (lastComma > lastDot) {
        normalized = numStr.replace(/\./g, '').replace(',', '.');
      } else if (lastDot > lastComma) {
        const dotParts = numStr.split('.');
        normalized = dotParts.length > 2 ? numStr.replace(/\./g, '').replace(/,/g, '') : numStr.replace(/,/g, '');
      }
      const val = Number(normalized);
      if (!Number.isFinite(val)) return null;
      tokens.push({ type: 'num', val });
    }
  }

  let pos = 0;
  function parseExpr() {
    let left = parseTerm();
    if (left === null) return null;
    while (pos < tokens.length && tokens[pos].type === 'op' && (tokens[pos].val === '+' || tokens[pos].val === '-')) {
      const op = tokens[pos++].val;
      const right = parseTerm();
      if (right === null) return null;
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }
  function parseTerm() {
    let left = parseFactor();
    if (left === null) return null;
    while (pos < tokens.length && tokens[pos].type === 'op' && (tokens[pos].val === '*' || tokens[pos].val === '/')) {
      const op = tokens[pos++].val;
      const right = parseFactor();
      if (right === null) return null;
      if (op === '/' && right === 0) return null;
      left = op === '*' ? left * right : left / right;
    }
    return left;
  }
  function parseFactor() {
    if (pos >= tokens.length) return null;
    const tok = tokens[pos];
    if (tok.type === 'op' && (tok.val === '+' || tok.val === '-')) {
      pos += 1;
      const v = parseFactor();
      return v === null ? null : tok.val === '-' ? -v : v;
    }
    if (tok.type === 'op' && tok.val === '(') {
      pos += 1;
      const v = parseExpr();
      if (v === null || pos >= tokens.length || tokens[pos].type !== 'op' || tokens[pos].val !== ')') {
        return null;
      }
      pos += 1;
      return v;
    }
    if (tok.type === 'num') {
      pos += 1;
      return tok.val;
    }
    return null;
  }

  const res = parseExpr();
  if (res === null || pos !== tokens.length || !Number.isFinite(res)) return null;
  return res;
}

/**
 * Convierte texto de usuario ("1.250,50" o "1250.50" o "500") a centavos enteros sin floats.
 */
export function parseMoneyInputToCents(rawInput) {
  if (typeof rawInput !== 'string' && typeof rawInput !== 'number') {
    return null;
  }
  let s = String(rawInput).trim().replace(/\$/g, '').replace(/\s+/g, '');
  if (!s || s.includes('-') || /[^0-9.,]/.test(s)) {
    return null;
  }

  let wholePart = s;
  let fracPart = '00';

  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');

  if (lastComma > lastDot) {
    const parts = s.split(',');
    if (parts.length > 2) return null;
    wholePart = parts[0].replace(/\./g, '');
    fracPart = parts[1] || '0';
  } else if (lastDot > lastComma) {
    const dotParts = s.split('.');
    if (dotParts.length > 2 || /^\d{1,3}\.\d{3}$/.test(s)) {
      wholePart = s.replace(/\./g, '').replace(/,/g, '');
      fracPart = '00';
    } else {
      wholePart = dotParts[0].replace(/,/g, '');
      fracPart = dotParts[1] || '0';
    }
  } else {
    wholePart = s.replace(/[.,]/g, '');
  }

  if (!/^\d+$/.test(wholePart || '0') || !/^\d{0,2}$/.test(fracPart)) {
    return null;
  }
  if (wholePart.length > 9) {
    return null;
  }

  const wholeBig = BigInt(wholePart || '0');
  const fracPadded = fracPart.padEnd(2, '0');
  const totalBig = wholeBig * 100n + BigInt(fracPadded);
  if (totalBig <= 0n || totalBig > 9999999999n) {
    return null;
  }
  return Number(totalBig);
}

// ============================================================================
// Racha General de Actividad Diaria en la App
// ============================================================================
const APP_ACTIVE_DAYS_KEY = 'aegis_active_days_v1';

function _todayLocalKey(dt = new Date()) {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getGeneralAppStreakDays() {
  try {
    const raw = window.localStorage.getItem(APP_ACTIVE_DAYS_KEY);
    const set = new Set(raw ? JSON.parse(raw) : []);
    const backendStreak = Number(store.commandState?.operator?.streak?.count ?? store.commandState?.streak?.current_days ?? 0);
    if (set.size === 0) return Math.max(0, backendStreak);
    let streak = 0;
    const cursor = new Date();
    // Si hoy aún no hizo acción pero ayer sí, no rompe hasta terminar el día
    if (!set.has(_todayLocalKey(cursor))) {
      cursor.setDate(cursor.getDate() - 1);
    }
    while (set.has(_todayLocalKey(cursor))) {
      streak += 1;
      cursor.setDate(cursor.getDate() - 1);
    }
    return Math.max(streak, backendStreak);
  } catch (_) {
    return Math.max(0, Number(store.commandState?.operator?.streak?.count ?? 0));
  }
}

export function recordGeneralAppActivity(didAction = true) {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = window.localStorage.getItem(APP_ACTIVE_DAYS_KEY);
    const arr = Array.isArray(raw ? JSON.parse(raw) : null) ? JSON.parse(raw) : [];
    const set = new Set(arr.filter((x) => typeof x === 'string'));
    if (didAction) {
      set.add(_todayLocalKey(new Date()));
      const kept = [...set].sort().slice(-400);
      window.localStorage.setItem(APP_ACTIVE_DAYS_KEY, JSON.stringify(kept));
    }
    return getGeneralAppStreakDays();
  } catch (_) {
    return getGeneralAppStreakDays();
  }
}
