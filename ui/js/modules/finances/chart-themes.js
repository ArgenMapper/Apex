/**
 * AEGIS — Motor Cromático y Estilístico de Gráficos por Tema.
 * Adapta paletas, gradientes, radios y trazos a los 8 temas de la categoría "Color"
 * (y provee paletas nítidas para temas oscuros y claros estándar, evitando gráficos grises).
 */

import { store } from '../../state.js';

export const COLOR_CATEGORY_THEMES = new Set([
  'theme-victorian',
  'theme-synthwave',
  'theme-aurora',
  'theme-toolnova',
  'theme-nexora',
  'theme-midnight-cyan',
  'theme-noir-violet',
  'theme-forest-dark',
  'theme-sao-aincrad',
]);

const LIGHT_THEMES = new Set([
  'theme-daylight',
  'theme-sepia',
  'theme-slate-hybrid',
  'theme-arctic-frost',
  'theme-sand-mauve',
  'theme-mint-sage',
]);

const CHART_THEMES = Object.freeze({
  'theme-victorian': {
    id: 'theme-victorian',
    isColorTheme: true,
    style: 'engraved',
    barRx: 2,
    gridDash: '2 4',
    strokeWidth: 2.3,
    lineDash: '5 2',
    glow: false,
    primary: '#D4AF37',
    primaryTop: '#F3D97E',
    primaryBot: '#9B751C',
    secondary: '#9A78C2',
    income: '#C5A03F',
    incomeBot: '#836319',
    expense: '#B83A4B',
    expenseBot: '#7B1E2B',
    warning: '#D97706',
    warningTop: '#F5B041',
    accentLine: '#E5C675',
    mutedBarTop: '#7C6234',
    mutedBarBot: '#3A2B1D',
    areaOpacity: 0.24,
    series: ['#D4AF37', '#C0394B', '#5E9A78', '#D1823C', '#9A78C2', '#4E8CA6', '#E5C675', '#B06544'],
  },
  'theme-synthwave': {
    id: 'theme-synthwave',
    isColorTheme: true,
    style: 'neon',
    barRx: 1,
    gridDash: '1 3',
    strokeWidth: 2.6,
    lineDash: '',
    glow: '0 0 8px rgba(0, 240, 255, 0.55)',
    primary: '#00F0FF',
    primaryTop: '#80FAFF',
    primaryBot: '#0099B8',
    secondary: '#B537F2',
    income: '#00F0FF',
    incomeBot: '#0088AA',
    expense: '#FF2E93',
    expenseBot: '#A80F5E',
    warning: '#FFE600',
    warningTop: '#FFF380',
    accentLine: '#FF2E93',
    mutedBarTop: '#6B21A8',
    mutedBarBot: '#2E1065',
    areaOpacity: 0.28,
    series: ['#00F0FF', '#FF2E93', '#B537F2', '#FFE600', '#00FF9F', '#FF6B35', '#7B61FF', '#FF55B8'],
  },
  'theme-aurora': {
    id: 'theme-aurora',
    isColorTheme: true,
    style: 'aurora',
    barRx: 8,
    gridDash: '4 4',
    strokeWidth: 2.5,
    lineDash: '',
    glow: '0 0 8px rgba(251, 55, 88, 0.45)',
    primary: '#FB3758',
    primaryTop: '#FF8599',
    primaryBot: '#A8102C',
    secondary: '#FB923C',
    income: '#FBBF24',
    incomeBot: '#B45309',
    expense: '#FB3758',
    expenseBot: '#9F1239',
    warning: '#FDE047',
    warningTop: '#FEF08A',
    accentLine: '#FF6B6B',
    mutedBarTop: '#7A2038',
    mutedBarBot: '#2D0E18',
    areaOpacity: 0.26,
    series: ['#FB3758', '#FBBF24', '#FF6B6B', '#F472B6', '#FB923C', '#34D399', '#E879F9', '#FDE047'],
  },
  'theme-toolnova': {
    id: 'theme-toolnova',
    isColorTheme: true,
    style: 'hud',
    barRx: 2,
    gridDash: '2 3',
    strokeWidth: 2.4,
    lineDash: '',
    glow: '0 0 6px rgba(56, 189, 248, 0.40)',
    primary: '#2563EB',
    primaryTop: '#60A5FA',
    primaryBot: '#1D4ED8',
    secondary: '#22D3EE',
    income: '#38BDF8',
    incomeBot: '#0284C7',
    expense: '#EF4444',
    expenseBot: '#991B1B',
    warning: '#F59E0B',
    warningTop: '#FCD34D',
    accentLine: '#38BDF8',
    mutedBarTop: '#1E3A6E',
    mutedBarBot: '#0B1834',
    areaOpacity: 0.22,
    series: ['#38BDF8', '#EF4444', '#2563EB', '#10B981', '#F59E0B', '#60A5FA', '#F87171', '#22D3EE'],
  },
  'theme-nexora': {
    id: 'theme-nexora',
    isColorTheme: true,
    style: 'sapphire',
    barRx: 7,
    gridDash: '3 5',
    strokeWidth: 2.5,
    lineDash: '',
    glow: '0 0 9px rgba(56, 189, 248, 0.45)',
    primary: '#38BDF8',
    primaryTop: '#93E2FE',
    primaryBot: '#0369A1',
    secondary: '#818CF8',
    income: '#22D3EE',
    incomeBot: '#0891B2',
    expense: '#FB7185',
    expenseBot: '#BE123C',
    warning: '#FBBF24',
    warningTop: '#FDE68A',
    accentLine: '#22D3EE',
    mutedBarTop: '#1D4E89',
    mutedBarBot: '#0C2146',
    areaOpacity: 0.28,
    series: ['#38BDF8', '#22D3EE', '#60A5FA', '#818CF8', '#34D399', '#A5B4FC', '#F472B6', '#FBBF24'],
  },
  'theme-midnight-cyan': {
    id: 'theme-midnight-cyan',
    isColorTheme: true,
    style: 'ocean',
    barRx: 5,
    gridDash: '3 4',
    strokeWidth: 2.4,
    lineDash: '',
    glow: '0 0 6px rgba(34, 211, 238, 0.35)',
    primary: '#22D3EE',
    primaryTop: '#67E8F9',
    primaryBot: '#0E7490',
    secondary: '#0EA5E9',
    income: '#2DD4BF',
    incomeBot: '#0F766E',
    expense: '#F97316',
    expenseBot: '#C2410C',
    warning: '#F59E0B',
    warningTop: '#FCD34D',
    accentLine: '#22D3EE',
    mutedBarTop: '#164E63',
    mutedBarBot: '#0A2836',
    areaOpacity: 0.25,
    series: ['#22D3EE', '#2DD4BF', '#0EA5E9', '#F97316', '#38BDF8', '#F59E0B', '#67E8F9', '#FB7185'],
  },
  'theme-noir-violet': {
    id: 'theme-noir-violet',
    isColorTheme: true,
    style: 'amethyst',
    barRx: 7,
    gridDash: '3 4',
    strokeWidth: 2.5,
    lineDash: '',
    glow: '0 0 8px rgba(168, 85, 247, 0.45)',
    primary: '#A855F7',
    primaryTop: '#D8B4FE',
    primaryBot: '#6B21A8',
    secondary: '#818CF8',
    income: '#C084FC',
    incomeBot: '#7E22CE',
    expense: '#EC4899',
    expenseBot: '#9D174D',
    warning: '#F59E0B',
    warningTop: '#FDE68A',
    accentLine: '#C084FC',
    mutedBarTop: '#4C1D95',
    mutedBarBot: '#1E1138',
    areaOpacity: 0.28,
    series: ['#A855F7', '#EC4899', '#818CF8', '#C084FC', '#22D3EE', '#F472B6', '#6366F1', '#34D399'],
  },
  'theme-forest-dark': {
    id: 'theme-forest-dark',
    isColorTheme: true,
    style: 'botanical',
    barRx: 8,
    gridDash: '4 4',
    strokeWidth: 2.4,
    lineDash: '',
    glow: '0 0 7px rgba(16, 185, 129, 0.38)',
    primary: '#10B981',
    primaryTop: '#6EE7B7',
    primaryBot: '#047857',
    secondary: '#84CC16',
    income: '#34D399',
    incomeBot: '#059669',
    expense: '#E07A5F',
    expenseBot: '#9B3D26',
    warning: '#FBBF24',
    warningTop: '#FDE68A',
    accentLine: '#6EE7B7',
    mutedBarTop: '#14533C',
    mutedBarBot: '#0B2D20',
    areaOpacity: 0.24,
    series: ['#10B981', '#6EE7B7', '#E07A5F', '#FBBF24', '#84CC16', '#2DD4BF', '#D97706', '#38BDF8'],
  },
  'theme-sao-aincrad': {
    id: 'theme-sao-aincrad',
    isColorTheme: true,
    style: 'sao-circular',
    barRx: 10,
    gridDash: '2 5',
    strokeWidth: 2.6,
    lineDash: '',
    glow: '0 0 10px rgba(56, 232, 255, 0.45)',
    primary: '#38E8FF',
    primaryTop: '#A5F3FC',
    primaryBot: '#0284C7',
    secondary: '#FFB020',
    income: '#2EE6A6',
    incomeBot: '#059669',
    expense: '#FF4D6D',
    expenseBot: '#BE123C',
    warning: '#FFB020',
    warningTop: '#FDE68A',
    accentLine: '#38E8FF',
    mutedBarTop: '#475569',
    mutedBarBot: '#1E293B',
    areaOpacity: 0.28,
    series: ['#38E8FF', '#FFB020', '#2EE6A6', '#A78BFA', '#FF4D6D', '#60A5FA', '#FDE047', '#C8D8EC'],
  },
});

const DEFAULT_DARK_CHART_THEME = Object.freeze({
  id: 'default-dark',
  isColorTheme: false,
  style: 'clean',
  barRx: 6,
  gridDash: '3 4',
  strokeWidth: 2.4,
  lineDash: '',
  glow: false,
  primary: '#38BDF8',
  primaryTop: '#7DD3FC',
  primaryBot: '#0284C7',
  secondary: '#818CF8',
  income: '#34D399',
  incomeBot: '#059669',
  expense: '#F87171',
  expenseBot: '#DC2626',
  warning: '#FBBF24',
  warningTop: '#FDE68A',
  accentLine: '#38BDF8',
  mutedBarTop: '#334155',
  mutedBarBot: '#1E293B',
  areaOpacity: 0.24,
  series: ['#38BDF8', '#34D399', '#FBBF24', '#A78BFA', '#FB7185', '#2DD4BF', '#FB923C', '#60A5FA'],
});

const DEFAULT_LIGHT_CHART_THEME = Object.freeze({
  id: 'default-light',
  isColorTheme: false,
  style: 'editorial',
  barRx: 5,
  gridDash: '3 4',
  strokeWidth: 2.4,
  lineDash: '',
  glow: false,
  primary: '#0284C7',
  primaryTop: '#38BDF8',
  primaryBot: '#0369A1',
  secondary: '#6366F1',
  income: '#059669',
  incomeBot: '#047857',
  expense: '#DC2626',
  expenseBot: '#991B1B',
  warning: '#D97706',
  warningTop: '#F59E0B',
  accentLine: '#0284C7',
  mutedBarTop: '#94A3B8',
  mutedBarBot: '#64748B',
  areaOpacity: 0.20,
  series: ['#0284C7', '#059669', '#D97706', '#7C3AED', '#E11D48', '#0D9488', '#EA580C', '#2563EB'],
});

const GRAY_HEXES = new Set(['#94a3b8', '#64748b', '#cbd5e1', '#475569', '#9ca3af', '#6b7280']);

export function resolveCurrentThemeId(themeIdOverride = null) {
  if (typeof themeIdOverride === 'string' && themeIdOverride.trim()) {
    return themeIdOverride.trim();
  }
  const bodyCls = typeof document !== 'undefined' ? document.body?.dataset?.theme : '';
  return store?.config?.theme || bodyCls || 'theme-obsidian';
}

export function isColorCategoryTheme(themeIdOverride = null) {
  return COLOR_CATEGORY_THEMES.has(resolveCurrentThemeId(themeIdOverride));
}

export function getActiveChartTheme(themeIdOverride = null) {
  const id = resolveCurrentThemeId(themeIdOverride);
  if (CHART_THEMES[id]) return CHART_THEMES[id];
  if (LIGHT_THEMES.has(id)) return DEFAULT_LIGHT_CHART_THEME;
  return DEFAULT_DARK_CHART_THEME;
}

export function getChartSeriesColor(index = 0, theme = getActiveChartTheme()) {
  const palette = Array.isArray(theme?.series) && theme.series.length > 0 ? theme.series : DEFAULT_DARK_CHART_THEME.series;
  const safeIdx = Math.abs(Math.trunc(Number(index) || 0)) % palette.length;
  return palette[safeIdx];
}

function hashKeyIndex(str, modLen) {
  const clean = String(str || 'general');
  let h = 0;
  for (let i = 0; i < clean.length; i += 1) {
    h = (h * 31 + clean.charCodeAt(i)) >>> 0;
  }
  return h % Math.max(1, modLen);
}

/**
 * Resuelve el color de una categoría o segmento en gráficos.
 * - En temas de categoría "Color", mapea toda la paleta del gráfico a la armonía cromática del tema.
 * - En temas oscuros/claros estándar, reemplaza grises muertos (#94A3B8) o vacíos por colores vivos de la serie.
 */
export function resolveChartCategoryColor(catId, rawColor, index = 0, theme = getActiveChartTheme()) {
  const palette = Array.isArray(theme?.series) && theme.series.length > 0 ? theme.series : DEFAULT_DARK_CHART_THEME.series;
  const normRaw = typeof rawColor === 'string' ? rawColor.trim() : '';
  const isGrayOrEmpty = !normRaw || GRAY_HEXES.has(normRaw.toLowerCase()) || normRaw.startsWith('var(--text-muted');
  if (theme?.isColorTheme) {
    const slot = Number.isFinite(Number(index)) && index >= 0 ? index : hashKeyIndex(catId, palette.length);
    return palette[slot % palette.length];
  }
  if (isGrayOrEmpty) {
    const slot = Number.isFinite(Number(index)) && index >= 0 ? index : hashKeyIndex(catId, palette.length);
    return palette[slot % palette.length];
  }
  return normRaw;
}
