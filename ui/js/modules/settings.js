/**
 * AEGIS — Módulo 05: Estudio de Preferencias y Ajustes (6 Temas Ilustrados, Animaciones, Modos, Regional y Copias).
 */

import { ProGate, area3dIconSvg, clear, h, iconSvg, sanitizeUrl, svg, withPreservedScroll } from '../dom.js';
import { lottieIcon } from '../components/lottie-icon.js';
import { lucideIcon } from '../components/capsule-list.js';
import { rememberThemePolarity, runThemeWaveTransition } from '../core/theme-transition.js';
import {
  callClearAppCache,
  callDeleteBackup,
  callDeleteBackupsBatch,
  callGetCacheStats,
  callGetDisplayPrefs,
  callOpenSubApp,
  callPickAndSaveMedia,
  callPruneBackups,
  callRestartApplication,
  callSaveDisplayPrefs,
  callSaveMediaFile,
  resolveMediaSrc,
} from '../bridge-client.js';
import { buildExtendedStrataPanels, normalizeStrataPrefs } from './settings-strata.js';
import { buildApexVaultAndMirrorPanel, buildDataAuditPanel, buildSecurityPinAndAuditPanel } from './security-ui.js';
import * as stateMod from '../state.js';
import {
  CURRENCY_META,
  applyUiPrefs,
  bus,
  dispatchAction,
  getAppLanguage,
  getCurrencyLabel,
  getUiPrefs,
  isProMode,
  setSaveStatus,
  shouldConfirmDeletes,
  store,
  t,
  term,
} from '../state.js';
import { confirmModal, openModal } from '../components/modal.js';
import { buildHelpQBtn as buildUnifiedHelpQBtn } from '../components/help.js';
import { showToast } from '../components/toast.js';

const _selectedBackups = new Set();
let _activeSettingsSection = 'appearance';
const _settingsFoldOpenState = {};
const _cloudUiDraft = {
  mode: 'login',
  name: '',
  email: '',
  pass: '',
  otpCode: '',
  newPass: '',
  confirmPass: '',
  otpSent: false,
  statusText: '',
  statusTone: 'info',
  sharedDocs: null,
  sharedPreview: null,
  lookupUuid: '',
  shareTitle: '',
  shareText: '',
};

const LEGACY_THEME_MAP = Object.freeze({
  'theme-rhodes': 'theme-obsidian',
  'theme-endfield': 'theme-dusk',
  'theme-cyber': 'theme-synthwave',
  'theme-imperial': 'theme-victorian',
});

export const THEME_OPTIONS = [
  {
    id: 'theme-obsidian',
    shortKey: 'obsidian',
    name: 'Obsidian Matte',
    nameEn: 'Obsidian Matte',
    badge: 'Oscuro Moderno',
    badgeEn: 'Modern Dark',
    desc: 'Superficie grafito profundo estilo Linear con acento cyan limpio.',
    descEn: 'Deep Linear-style graphite surface with crisp cyan accents.',
    swatches: ['#0C0C0E', '#16171C', '#38BDF8', '#F1F5F9'],
    preview: {
      bg: '#0C0C0E',
      bar: '#121318',
      panel: '#181A20',
      border: 'rgba(255,255,255,0.10)',
      accent: '#38BDF8',
      accentSoft: 'rgba(56,189,248,0.18)',
      text: '#F1F5F9',
      muted: '#64748B',
      serif: false,
    },
  },
  {
    id: 'theme-dusk',
    shortKey: 'dusk',
    name: 'Crepúsculo Suave',
    nameEn: 'Dusk Slate',
    badge: 'Gris Medio',
    badgeEn: 'Medium Slate',
    desc: 'Gris pizarra templado de bajo contraste duro, ideal para lectura prolongada.',
    descEn: 'Balanced warm slate gray to reduce contrast fatigue in long sessions.',
    swatches: ['#252932', '#2E333E', '#60A5FA', '#EDF2F7'],
    preview: {
      bg: '#252932',
      bar: '#20242C',
      panel: '#2E333E',
      border: 'rgba(237,242,247,0.12)',
      accent: '#60A5FA',
      accentSoft: 'rgba(96,165,250,0.20)',
      text: '#EDF2F7',
      muted: '#94A3B8',
      serif: false,
    },
  },
  {
    id: 'theme-daylight',
    shortKey: 'daylight',
    name: 'Estudio Claro',
    nameEn: 'Daylight Studio',
    badge: 'Modo Claro',
    badgeEn: 'Light Mode',
    desc: 'Lienzo diurno nítido con paneles blancos elevados y tinta oscura.',
    descEn: 'Crisp daytime canvas with elevated white panels and deep ink.',
    swatches: ['#F4F6F9', '#FFFFFF', '#2563EB', '#0F172A'],
    preview: {
      bg: '#F4F6F9',
      bar: '#FFFFFF',
      panel: '#FFFFFF',
      border: '#DCE2EC',
      accent: '#2563EB',
      accentSoft: 'rgba(37,99,235,0.12)',
      text: '#0F172A',
      muted: '#64748B',
      serif: false,
    },
  },
  {
    id: 'theme-sepia',
    shortKey: 'sepia',
    name: 'Papel Editorial',
    nameEn: 'Editorial Paper',
    badge: 'Editorial Cálido',
    badgeEn: 'Warm Editorial',
    desc: 'Pergamino crema con tinta espresso y acentos terracota y bosque.',
    descEn: 'Cream parchment with espresso ink and terracotta & forest accents.',
    swatches: ['#EFE8DA', '#FAF5EB', '#8B4513', '#2A211B'],
    preview: {
      bg: '#EFE8DA',
      bar: '#E8DFCE',
      panel: '#FAF5EB',
      border: '#D8CCB8',
      accent: '#8B4513',
      accentSoft: 'rgba(46,111,64,0.16)',
      text: '#2A211B',
      muted: '#7A6858',
      serif: false,
    },
  },
  {
    id: 'theme-victorian',
    shortKey: 'victorian',
    name: 'Época Victoriana',
    nameEn: 'Victorian Era',
    badge: 'Ilustrado',
    badgeEn: 'Ornate',
    desc: 'Caoba oscura, marcos de latón dorado, burdeos y tipografía serif clásica.',
    descEn: 'Dark mahogany, gilded brass frames, burgundy, and classic serif accents.',
    swatches: ['#1B1410', '#251C16', '#D4AF37', '#8E2430'],
    preview: {
      bg: '#1B1410',
      bar: '#150F0C',
      panel: '#251C16',
      border: 'rgba(212,175,55,0.34)',
      accent: '#D4AF37',
      accentSoft: 'rgba(142,36,48,0.35)',
      text: '#F5EAD8',
      muted: '#B59E7D',
      serif: true,
    },
  },
  {
    id: 'theme-synthwave',
    shortKey: 'synthwave',
    name: 'Retro Años 80',
    nameEn: '80s Retro',
    badge: 'Synthwave',
    badgeEn: 'Synthwave',
    desc: 'Noche neón púrpura con horizontes retro, cyan eléctrico y magenta.',
    descEn: 'Purple neon night with retro horizons, electric cyan, and magenta.',
    swatches: ['#120826', '#1B0D36', '#00F0FF', '#FF2E93'],
    preview: {
      bg: '#120826',
      bar: '#170B2E',
      panel: '#1B0D36',
      border: 'rgba(0,240,255,0.28)',
      accent: '#00F0FF',
      accentSoft: 'rgba(255,46,147,0.25)',
      text: '#F8F7FF',
      muted: '#A78BFA',
      serif: false,
    },
  },
  {
    id: 'theme-linen',
    shortKey: 'linen',
    name: 'Minimalista Sereno',
    nameEn: 'Serene Minimal',
    badge: 'Oscuro Sereno',
    badgeEn: 'Calm Dark',
    desc: 'Lienzo oscuro sereno en grafito mate con acentos carmesí suaves y flujo limpio.',
    descEn: 'Calm matte graphite dark canvas with soft crimson accents and clean flow.',
    swatches: ['#111215', '#17191E', '#D45562', '#ECEFF4'],
    preview: {
      bg: '#111215',
      bar: '#0D0E11',
      panel: '#17191E',
      border: 'rgba(236,239,244,0.10)',
      accent: '#D45562',
      accentSoft: 'rgba(212,85,98,0.20)',
      text: '#ECEFF4',
      muted: '#8D97A8',
      serif: false,
    },
  },
  {
    id: 'theme-aurora',
    shortKey: 'aurora',
    name: 'Aurora Carmesí',
    nameEn: 'Crimson Aurora',
    badge: 'Ultra Animado',
    badgeEn: 'Vivid Motion',
    desc: 'Rubí-obsidiana vibrante con estelas aurora, órbitas cinéticas y destellos carmesí.',
    descEn: 'Vibrant ruby-obsidian with aurora waves, kinetic orbits, and crimson sparks.',
    swatches: ['#0F060A', '#180B12', '#FB3758', '#FBBF24'],
    preview: {
      bg: '#0F060A',
      bar: '#15080F',
      panel: '#180B12',
      border: 'rgba(251,55,88,0.34)',
      accent: '#FB3758',
      accentSoft: 'rgba(251,55,88,0.22)',
      text: '#FFF1F4',
      muted: '#D49AA8',
      serif: false,
    },
  },
  {
    id: 'theme-frosted',
    shortKey: 'frosted',
    name: 'Cristal Difuminado',
    nameEn: 'Frosted Glass',
    badge: 'Vidrio Ártico',
    badgeEn: 'Arctic Blur',
    desc: 'Vidrio translúcido con desenfoque prismático y brillos árticos sutiles.',
    descEn: 'Translucent glass panels with prismatic blur and subtle arctic highlights.',
    swatches: ['#0D1522', '#172338', '#7DD3FC', '#A5B4FC'],
    preview: {
      bg: '#0D1522',
      bar: 'rgba(23,35,56,0.78)',
      panel: 'rgba(25,40,66,0.72)',
      border: 'rgba(186,230,253,0.24)',
      accent: '#7DD3FC',
      accentSoft: 'rgba(125,211,252,0.20)',
      text: '#F0F9FF',
      muted: '#93C5FD',
      serif: false,
    },
  },
  {
    id: 'theme-midnight-cyan',
    shortKey: 'midnight-cyan',
    name: 'Midnight Cyan',
    nameEn: 'Midnight Cyan',
    badge: 'Bento Petróleo',
    badgeEn: 'Deep Cyan',
    desc: 'Fondo azul petróleo profundo con tarjetas #0D1E2E, bordes luminosos y cian eléctrico.',
    descEn: 'Deep petroleum navy with #0D1E2E cards, glowing edges and electric cyan.',
    swatches: ['#07131E', '#0D1E2E', '#22D3EE', '#F0F9FF'],
    preview: {
      bg: '#07131E',
      bar: '#050E17',
      panel: '#0D1E2E',
      border: 'rgba(34,211,238,0.28)',
      accent: '#22D3EE',
      accentSoft: 'rgba(34,211,238,0.18)',
      text: '#F0F9FF',
      muted: '#7AA6C4',
      serif: false,
    },
  },
  {
    id: 'theme-slate-hybrid',
    shortKey: 'slate-hybrid',
    name: 'Slate Hybrid',
    nameEn: 'Slate Hybrid',
    badge: 'Híbrido Pizarra',
    badgeEn: 'Slate Hybrid',
    desc: 'Sidebar y cabecera pizarra oscuro (#1E293B) combinados con tarjetas blanco limpio y marino-cian.',
    descEn: 'Dark slate sidebar & hero (#1E293B) paired with clean white cards and navy-cyan charts.',
    swatches: ['#1E293B', '#F8FAFC', '#0EA5E9', '#0F172A'],
    preview: {
      bg: '#E2E8F0',
      bar: '#1E293B',
      panel: '#F8FAFC',
      border: '#CBD5E1',
      accent: '#0EA5E9',
      accentSoft: 'rgba(14,165,233,0.16)',
      text: '#0F172A',
      muted: '#475569',
      serif: false,
    },
  },
  {
    id: 'theme-slate-hybrid-dark',
    shortKey: 'slate-hybrid-dark',
    isLight: false,
    name: 'Slate Aero Dark',
    nameEn: 'Slate Aero Dark',
    badge: 'Aero Oscuro',
    badgeEn: 'Win7 Dark',
    desc: 'Azul pizarra cristalino estilo Windows 7 (#152030 / #1D2D44) con bordes vítreos y acento cian hielo.',
    descEn: 'Windows 7-inspired dark slate glass (#152030 / #1D2D44) with crisp bevels and ice-cyan accents.',
    swatches: ['#152030', '#1E3048', '#38BDF8', '#E2E8F0'],
    preview: {
      bg: '#152030',
      bar: '#0E1724',
      panel: '#1D2D44',
      border: '#2D476B',
      accent: '#38BDF8',
      accentSoft: 'rgba(56,189,248,0.18)',
      text: '#EDF4FC',
      muted: '#8FA9C9',
      serif: false,
    },
  },
  {
    id: 'theme-arctic-frost',
    shortKey: 'arctic-frost',
    name: 'Arctic Frost',
    nameEn: 'Arctic Frost',
    badge: 'Claro Frío',
    badgeEn: 'Arctic Light',
    desc: 'Celeste hielo suave (#EBF1F6), tarjetas blancas flotantes con sombra difusa y barras marino-cian.',
    descEn: 'Soft ice-blue (#EBF1F6), white floating cards and navy-cyan bars.',
    swatches: ['#EBF1F6', '#FFFFFF', '#06B6D4', '#0F2942'],
    preview: {
      bg: '#EBF1F6',
      bar: '#F5F8FC',
      panel: '#FFFFFF',
      border: '#D5E1EC',
      accent: '#06B6D4',
      accentSoft: 'rgba(6,182,212,0.14)',
      text: '#0F172A',
      muted: '#475569',
      serif: false,
    },
  },
  {
    id: 'theme-obsidian-gold',
    shortKey: 'obsidian-gold',
    name: 'Obsidian Gold',
    nameEn: 'Obsidian Gold',
    badge: 'Oro Champán',
    badgeEn: 'Champagne Dark',
    desc: 'Negro carbón mate (#121212/#1B1A17) con tipografía crema y dorado champán.',
    descEn: 'Matte charcoal black (#121212/#1B1A17) with soft cream type and champagne gold.',
    swatches: ['#121212', '#1B1A17', '#E5B869', '#F5EFE6'],
    preview: {
      bg: '#121212',
      bar: '#0D0C0A',
      panel: '#1B1A17',
      border: 'rgba(229,184,105,0.28)',
      accent: '#E5B869',
      accentSoft: 'rgba(229,184,105,0.18)',
      text: '#F5EFE6',
      muted: '#A89B86',
      serif: false,
    },
  },
  {
    id: 'theme-sand-mauve',
    shortKey: 'sand-mauve',
    name: 'Sand & Mauve',
    nameEn: 'Sand & Mauve',
    badge: 'Arena & Malva',
    badgeEn: 'Warm Sand',
    desc: 'Arena cálida (#F3EFEA), barra topo (#E5DFDC), acentos malva ciruela y detalles pastel.',
    descEn: 'Warm sand (#F3EFEA), soft taupe sidebar (#E5DFDC) and plum mauve with pastel details.',
    swatches: ['#F3EFEA', '#E5DFDC', '#8E7A8E', '#68B0AB'],
    preview: {
      bg: '#F3EFEA',
      bar: '#E5DFDC',
      panel: '#FAF7F4',
      border: '#D9D0CB',
      accent: '#8E7A8E',
      accentSoft: 'rgba(142,122,142,0.18)',
      text: '#2E252D',
      muted: '#6F626E',
      serif: false,
    },
  },
  {
    id: 'theme-mint-sage',
    shortKey: 'mint-sage',
    isLight: true,
    name: 'Verde Claro & Blanco',
    nameEn: 'Mint & White',
    badge: 'Salvia Mate',
    badgeEn: 'Mint Light',
    desc: 'Verde salvia suave (#DCE9E1), tarjetas blanco mate (#F4FAF6) y acentos esmeralda bosque.',
    descEn: 'Soft sage-mint (#DCE9E1), matte white cards (#F4FAF6) and forest emerald accents.',
    swatches: ['#DCE9E1', '#F4FAF6', '#10B981', '#065F46'],
    preview: {
      bg: '#DCE9E1',
      bar: '#CDE0D4',
      panel: '#F4FAF6',
      border: '#B8D4C3',
      accent: '#059669',
      accentSoft: 'rgba(16,185,129,0.16)',
      text: '#122920',
      muted: '#527765',
      serif: false,
    },
  },
  {
    id: 'theme-noir-violet',
    shortKey: 'noir-violet',
    isLight: false,
    name: 'Negro & Morado',
    nameEn: 'Black & Violet',
    badge: 'Obsidiana Morada',
    badgeEn: 'Violet Dark',
    desc: 'Negro profundo (#0D0A14), paneles amatista oscuros (#1A142B) y acentos morado eléctrico.',
    descEn: 'Deep obsidian (#0D0A14), dark amethyst cards (#1A142B) and electric violet accents.',
    swatches: ['#0D0A14', '#1A142B', '#A855F7', '#C084FC'],
    preview: {
      bg: '#0D0A14',
      bar: '#09060F',
      panel: '#1A142B',
      border: '#322552',
      accent: '#A855F7',
      accentSoft: 'rgba(168,85,247,0.18)',
      text: '#F5F0FF',
      muted: '#9F8BC4',
      serif: false,
    },
  },
  {
    id: 'theme-forest-dark',
    shortKey: 'forest-dark',
    isLight: false,
    name: 'Verde Oscuro',
    nameEn: 'Deep Forest',
    badge: 'Bosque Nocturno',
    badgeEn: 'Forest Dark',
    desc: 'Verde bosque nocturno (#091611), tarjetas musgo oscuro (#132C21) y acentos jade.',
    descEn: 'Nocturnal forest green (#091611), deep moss cards (#132C21) and jade accents.',
    swatches: ['#091611', '#132C21', '#10B981', '#6EE7B7'],
    preview: {
      bg: '#091611',
      bar: '#06100C',
      panel: '#132C21',
      border: '#1F4736',
      accent: '#10B981',
      accentSoft: 'rgba(16,185,129,0.18)',
      text: '#ECFDF5',
      muted: '#7EB89E',
      serif: false,
    },
  },
  {
    id: 'theme-toolnova',
    shortKey: 'toolnova',
    isLight: false,
    name: 'Toolnova Cyber',
    nameEn: 'Toolnova Cyber',
    badge: 'Circuito 45°',
    badgeEn: 'Cyber Circuit',
    desc: 'Carbono abisal (#050811/#090E1A), trazos de circuito azul eléctrico, telemetría RUNNING/OPTIMAL y picos azul-carmesí.',
    descEn: 'Abysmal carbon (#050811/#090E1A), electric-blue circuit nodes, RUNNING/OPTIMAL telemetry & blue-crimson peaks.',
    swatches: ['#050811', '#090E1A', '#2563EB', '#EF4444'],
    preview: {
      bg: '#050811',
      bar: '#060A15',
      panel: '#090E1A',
      border: '#1D4ED8',
      accent: '#38BDF8',
      accentSoft: 'rgba(37,99,235,0.22)',
      text: '#F0F6FF',
      muted: '#8DA4C8',
      serif: false,
    },
  },
  {
    id: 'theme-nexora',
    shortKey: 'nexora',
    isLight: false,
    name: 'Nexora Sapphire',
    nameEn: 'Nexora Sapphire',
    badge: 'Zafiro Halo',
    badgeEn: 'Sapphire Glow',
    desc: 'Zafiro nocturno (#070B14/#0D1526), borde superior luminoso cian-azul y curvas spline con halo neón.',
    descEn: 'Midnight sapphire (#070B14/#0D1526), soft cyan-blue rim glow & luminous neon spline curves.',
    swatches: ['#070B14', '#0D1526', '#38BDF8', '#22D3EE'],
    preview: {
      bg: '#070B14',
      bar: '#080D1A',
      panel: '#0D1526',
      border: '#1E3A5F',
      accent: '#38BDF8',
      accentSoft: 'rgba(56,189,248,0.20)',
      text: '#EFF6FF',
      muted: '#8EB2DA',
      serif: false,
    },
  },
  {
    id: 'theme-sao-aincrad',
    shortKey: 'estelar',
    name: 'Estelar',
    nameEn: 'Stellar Orbit',
    badge: 'Orbital',
    badgeEn: 'Orbital',
    desc: 'Interfaz orbital luminosa con cian estelar, anillos translúcidos y alto contraste.',
    descEn: 'Luminous orbital interface with stellar cyan, translucent rings, and high contrast.',
    swatches: ['#0B1320', '#122036', '#38BDF8', '#E0F2FE'],
    preview: {
      bg: '#0B1320',
      bar: '#0E192B',
      panel: '#122036',
      border: '#254266',
      accent: '#38BDF8',
      accentSoft: 'rgba(56,189,248,0.22)',
      text: '#F0F9FF',
      muted: '#93C5FD',
      serif: false,
    },
  },
];

const ANIMATION_LEVEL_OPTIONS = [
  {
    id: 'full',
    title: 'Completas',
    titleEn: 'Full',
    badge: 'Fluido',
    badgeEn: 'Fluid',
    desc: 'Transiciones de entrada, micro-elevación en tarjetas, anillos y trazos animados.',
    descEn: 'Entrance transitions, card micro-lift, rings, and animated strokes.',
    icon: 'sparkle',
  },
  {
    id: 'subtle',
    title: 'Sutiles',
    titleEn: 'Subtle',
    badge: 'Equilibrado',
    badgeEn: 'Balanced',
    desc: 'Conserva transiciones esenciales y atenúa desplazamientos o efectos de fondo.',
    descEn: 'Keeps essential transitions while softening motion and background effects.',
    icon: 'sliders',
  },
  {
    id: 'reduced',
    title: 'Reducidas',
    titleEn: 'Reduced',
    badge: 'Directo',
    badgeEn: 'Instant',
    desc: 'Desactiva animaciones decorativas para máxima inmediatez y cero movimiento.',
    descEn: 'Disables decorative animations for instant, calm switching.',
    icon: 'shield',
  },
];

function resolveCurrentThemeId(rawTheme) {
  if (!rawTheme) return 'theme-obsidian';
  return LEGACY_THEME_MAP[rawTheme] || rawTheme;
}

function getCurrentAnimationLevel() {
  const cfg = store.config?.animations;
  if (cfg === 'full' || cfg === 'subtle' || cfg === 'reduced') return cfg;
  if (document.body.classList.contains('anim-reduced')) return 'reduced';
  if (document.body.classList.contains('anim-subtle')) return 'subtle';
  return 'full';
}

function applyAnimationPreferenceLocally(level) {
  const safe = level === 'subtle' || level === 'reduced' ? level : 'full';
  if (typeof stateMod.applyAnimations === 'function') {
    stateMod.applyAnimations(safe);
    return;
  }
  if (typeof stateMod.applyAnimationMode === 'function') {
    stateMod.applyAnimationMode(safe);
    return;
  }
  if (store.config) store.config.animations = safe;
  document.body.classList.remove('anim-full', 'anim-subtle', 'anim-reduced');
  document.body.classList.add(`anim-${safe}`);
}

function applyThemePreferenceLocally(themeId) {
  if (typeof stateMod.applyTheme === 'function') {
    stateMod.applyTheme(themeId);
    return;
  }
  if (store.config) store.config.theme = themeId;
  document.documentElement.setAttribute('data-theme', themeId);
}

function buildThemePreviewMotifSvg(opt) {
  const p = opt.preview;
  const attrs = {
    viewBox: '0 0 120 44',
    width: '100%',
    height: '44',
    class: 'theme-preview-motif-svg',
    'aria-hidden': 'true',
  };

  if (opt.shortKey === 'victorian') {
    return svg(
      'svg',
      attrs,
      svg('rect', { x: '2', y: '2', width: '116', height: '40', rx: '3', fill: 'none', stroke: p.accent, 'stroke-width': '1', 'stroke-opacity': '0.55' }),
      svg('rect', { x: '5', y: '5', width: '110', height: '34', rx: '2', fill: 'none', stroke: p.accent, 'stroke-width': '0.6', 'stroke-opacity': '0.35' }),
      svg('path', { d: 'M8 10 Q14 8 16 14 M112 10 Q106 8 104 14 M8 34 Q14 36 16 30 M112 34 Q106 36 104 30', fill: 'none', stroke: p.accent, 'stroke-width': '1.2' }),
      svg('polygon', { points: '60,12 66,22 60,32 54,22', fill: p.accentSoft, stroke: p.accent, 'stroke-width': '1' })
    );
  }
  if (opt.shortKey === 'synthwave') {
    return svg(
      'svg',
      attrs,
      svg('circle', { cx: '60', cy: '22', r: '12', fill: '#FF2E93', 'fill-opacity': '0.38' }),
      svg('line', { x1: '46', y1: '20', x2: '74', y2: '20', stroke: p.bg, 'stroke-width': '1.4' }),
      svg('line', { x1: '47', y1: '24', x2: '73', y2: '24', stroke: p.bg, 'stroke-width': '1.6' }),
      svg('line', { x1: '4', y1: '30', x2: '116', y2: '30', stroke: '#00F0FF', 'stroke-width': '0.9', 'stroke-opacity': '0.75' }),
      svg('path', { d: 'M12 42 L45 30 M38 42 L55 30 M60 42 L60 30 M82 42 L65 30 M108 42 L75 30', stroke: '#00F0FF', 'stroke-width': '0.7', 'stroke-opacity': '0.55' }),
      svg('line', { x1: '8', y1: '36', x2: '112', y2: '36', stroke: '#FF2E93', 'stroke-width': '0.7', 'stroke-opacity': '0.45' })
    );
  }
  if (opt.shortKey === 'daylight') {
    return svg(
      'svg',
      attrs,
      svg('circle', { cx: '26', cy: '18', r: '7', fill: p.accentSoft, stroke: p.accent, 'stroke-width': '1.2' }),
      svg('rect', { x: '44', y: '10', width: '64', height: '10', rx: '3', fill: p.panel, stroke: p.border, 'stroke-width': '1' }),
      svg('rect', { x: '44', y: '24', width: '42', height: '9', rx: '3', fill: p.accentSoft }),
      svg('rect', { x: '90', y: '24', width: '18', height: '9', rx: '3', fill: p.accent, 'fill-opacity': '0.8' })
    );
  }
  if (opt.shortKey === 'sepia') {
    return svg(
      'svg',
      attrs,
      svg('path', { d: 'M16 10 H104 M16 18 H84 M16 26 H92 M16 34 H64', stroke: p.muted, 'stroke-width': '1.3', 'stroke-opacity': '0.45', 'stroke-linecap': 'round' }),
      svg('path', { d: 'M96 8 V28 L101 24 L106 28 V8 Z', fill: p.accent, 'fill-opacity': '0.75' }),
      svg('circle', { cx: '24', cy: '22', r: '8', fill: 'none', stroke: p.accent, 'stroke-width': '1', 'stroke-opacity': '0.55' })
    );
  }
  if (opt.shortKey === 'linen') {
    return svg(
      'svg',
      attrs,
      svg('circle', { cx: '94', cy: '14', r: '10', fill: p.accentSoft }),
      svg('path', { d: 'M4 27 Q34 15 64 23 T116 17', fill: 'none', stroke: p.accent, 'stroke-width': '1.55', 'stroke-opacity': '0.82', 'stroke-linecap': 'round' }),
      svg('path', { d: 'M4 34 Q40 25 76 31 T116 27', fill: 'none', stroke: p.text, 'stroke-width': '1.05', 'stroke-opacity': '0.28', 'stroke-linecap': 'round' }),
      svg('circle', { cx: '94', cy: '14', r: '4.2', fill: p.accentSoft, stroke: p.accent, 'stroke-width': '1.15' }),
      svg('circle', { cx: '26', cy: '14', r: '2.1', fill: p.text, 'fill-opacity': '0.65' })
    );
  }
  if (opt.shortKey === 'aurora') {
    return svg(
      'svg',
      attrs,
      svg('path', { d: 'M4 32 C28 10 54 36 82 14 C98 4 110 14 116 10', fill: 'none', stroke: '#FB3758', 'stroke-width': '1.8', 'stroke-opacity': '0.88', 'stroke-linecap': 'round' }),
      svg('path', { d: 'M4 38 C32 22 60 40 92 20 C104 12 112 18 116 16', fill: 'none', stroke: '#FF6B6B', 'stroke-width': '1.25', 'stroke-opacity': '0.65', 'stroke-linecap': 'round' }),
      svg('circle', { cx: '84', cy: '18', r: '9.5', fill: 'none', stroke: '#FBBF24', 'stroke-width': '0.9', 'stroke-dasharray': '3 3', 'stroke-opacity': '0.65' }),
      svg('circle', { cx: '84', cy: '18', r: '3', fill: '#FB3758' }),
      svg('circle', { cx: '32', cy: '14', r: '1.8', fill: '#FBBF24' }),
      svg('circle', { cx: '104', cy: '30', r: '1.6', fill: '#FF6B6B' })
    );
  }
  if (opt.shortKey === 'frosted') {
    return svg(
      'svg',
      attrs,
      svg('circle', { cx: '28', cy: '14', r: '12', fill: '#7DD3FC', 'fill-opacity': '0.26' }),
      svg('circle', { cx: '92', cy: '28', r: '14', fill: '#A5B4FC', 'fill-opacity': '0.22' }),
      svg('rect', { x: '10', y: '8', width: '100', height: '28', rx: '6', fill: 'rgba(255,255,255,0.08)', stroke: p.accent, 'stroke-width': '0.9', 'stroke-opacity': '0.55' }),
      svg('path', { d: 'M18 16 H68 M18 23 H52', stroke: p.text, 'stroke-width': '1.4', 'stroke-opacity': '0.72', 'stroke-linecap': 'round' }),
      svg('circle', { cx: '92', cy: '22', r: '4.5', fill: p.accentSoft, stroke: p.accent, 'stroke-width': '1' })
    );
  }
  if (opt.shortKey === 'dusk') {
    return svg(
      'svg',
      attrs,
      svg('path', { d: 'M6 32 Q38 14 72 26 T114 20', fill: 'none', stroke: p.accent, 'stroke-width': '1.4', 'stroke-opacity': '0.75' }),
      svg('path', { d: 'M6 38 Q44 24 80 34 T114 28', fill: 'none', stroke: p.muted, 'stroke-width': '1', 'stroke-opacity': '0.45' }),
      svg('circle', { cx: '92', cy: '13', r: '5', fill: p.accentSoft, stroke: p.accent, 'stroke-width': '1' })
    );
  }
  return svg(
    'svg',
    attrs,
    svg('path', { d: 'M10 34 L34 18 L56 26 L84 12 L110 22', fill: 'none', stroke: p.accent, 'stroke-width': '1.5', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }),
    svg('circle', { cx: '34', cy: '18', r: '2.5', fill: p.accent }),
    svg('circle', { cx: '84', cy: '12', r: '2.8', fill: p.accent }),
    svg('rect', { x: '12', y: '8', width: '28', height: '5', rx: '2', fill: p.accentSoft })
  );
}

function buildThemePreviewCard(opt, isActive) {
  const p = opt.preview;
  const stage = h(
    'div',
    {
      class: `theme-preview-stage preview-${opt.shortKey}`,
      style: {
        background: p.bg,
        borderColor: p.border,
        color: p.text,
      },
    },
    h(
      'div',
      {
        class: 'theme-preview-bar',
        style: {
          background: p.bar,
          borderBottom: `1px solid ${p.border}`,
        },
      },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '4px' } },
        h('span', { style: { width: '6px', height: '6px', borderRadius: '999px', background: p.accent } }),
        h('span', { style: { width: '6px', height: '6px', borderRadius: '999px', background: p.muted, opacity: '0.6' } }),
        h('span', { style: { width: '26px', height: '4px', borderRadius: '999px', background: p.text, opacity: '0.35', marginLeft: '4px' } })
      ),
      h(
        'span',
        {
          style: {
            fontSize: '9px',
            fontWeight: '700',
            padding: '1px 6px',
            borderRadius: '999px',
            background: p.accentSoft,
            color: p.accent,
            border: `1px solid ${p.border}`,
          },
        },
        opt.badgeEn ? t(opt.badge, opt.badgeEn) : opt.badge
      )
    ),
    h(
      'div',
      { class: 'theme-preview-body' },
      h(
        'div',
        {
          style: {
            width: '28px',
            borderRadius: '5px',
            background: p.bar,
            border: `1px solid ${p.border}`,
            padding: '5px 4px',
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
            flexShrink: '0',
          },
        },
        h('span', { style: { height: '4px', borderRadius: '2px', background: p.accent } }),
        h('span', { style: { height: '4px', borderRadius: '2px', background: p.muted, opacity: '0.45' } }),
        h('span', { style: { height: '4px', borderRadius: '2px', background: p.muted, opacity: '0.35' } })
      ),
      h(
        'div',
        { style: { flex: '1', minWidth: '0', display: 'flex', flexDirection: 'column', gap: '5px' } },
        h(
          'div',
          {
            class: 'theme-preview-card-mini',
            style: {
              background: p.panel,
              border: `1px solid ${p.border}`,
            },
          },
          buildThemePreviewMotifSvg(opt)
        ),
        h(
          'div',
          { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '5px' } },
          h(
            'div',
            {
              class: 'theme-preview-card-mini',
              style: { background: p.panel, border: `1px solid ${p.border}`, padding: '4px 6px', display: 'flex', flexDirection: 'column', gap: '3px' },
            },
            h('span', { style: { width: '62%', height: '4px', borderRadius: '2px', background: p.text, opacity: '0.75' } }),
            h('span', { style: { width: '40%', height: '3px', borderRadius: '2px', background: p.accent } })
          ),
          h(
            'div',
            {
              class: 'theme-preview-card-mini',
              style: { background: p.panel, border: `1px solid ${p.border}`, padding: '4px 6px', display: 'flex', flexDirection: 'column', gap: '3px' },
            },
            h('span', { style: { width: '55%', height: '4px', borderRadius: '2px', background: p.text, opacity: '0.65' } }),
            h('span', { style: { width: '75%', height: '3px', borderRadius: '2px', background: p.muted, opacity: '0.45' } })
          )
        )
      )
    )
  );

  return h(
    'button',
    {
      type: 'button',
      class: `theme-preview-card${isActive ? ' active' : ''}`,
      'data-theme-id': opt.id,
      'aria-pressed': isActive ? 'true' : 'false',
      onClick: async (ev) => {
        const currentId = resolveCurrentThemeId(store.config?.theme);
        if (currentId === opt.id) return;
        const originEl = ev?.currentTarget || null;
        try {
          rememberThemePolarity(opt.id);
          await runThemeWaveTransition(
            () => {
              applyThemePreferenceLocally(opt.id);
            },
            { event: ev, originEl }
          );
          await dispatchAction('settings.update', { theme: opt.id }, { recordUndo: false, silent: true });
          const badgeEl = document.querySelector('[data-settings-active-theme-badge="1"]');
          if (badgeEl) badgeEl.textContent = t(opt.name, opt.nameEn || opt.name);
          document.querySelectorAll('.theme-card-v2[data-theme-id], .sao-theme-card[data-theme-id]').forEach((cardEl) => {
            const isAct = cardEl.getAttribute('data-theme-id') === opt.id;
            cardEl.classList.toggle('active', isAct);
            cardEl.classList.toggle('is-active', isAct);
          });
          showToast(`Tema aplicado: ${opt.name}`, 'info', 2000);
        } catch (err) {
          applyThemePreferenceLocally(currentId);
          showToast(err.message || 'No se pudo guardar el tema.', 'error');
        }
      },
    },
    stage,
    h(
      'div',
      { class: 'theme-preview-meta' },
      h(
        'div',
        { class: 'theme-preview-title-row', style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' } },
        h(
          'strong',
          {
            style: {
              fontSize: '13px',
              color: 'var(--text-primary)',
              fontFamily: opt.preview.serif ? 'Georgia, serif' : 'inherit',
            },
          },
          opt.nameEn ? t(opt.name, opt.nameEn) : opt.name
        ),
        isActive ? h('span', { class: 'tag tag-emerald', 'data-theme-active-tag': '1' }, t('Activo', 'Active')) : null
      ),
      h(
        'span',
        { style: { fontSize: '11.5px', color: 'var(--text-secondary)', lineHeight: '1.35', textAlign: 'left' } },
        opt.descEn ? t(opt.desc, opt.descEn) : opt.desc
      ),
      h(
        'div',
        { class: 'theme-preview-swatches', 'aria-hidden': 'true' },
        ...opt.swatches.map((hex) => h('span', { class: 'theme-swatch-dot', style: { background: hex } }))
      )
    )
  );
}

let _settingsVisualSyncWired = false;
function syncSettingsVisualCardsInPlace() {
  if (typeof document === 'undefined') return;
  const activeThemeId = resolveCurrentThemeId(store.config?.theme);
  const activeAnimId = getCurrentAnimationLevel();

  const themeBadge = document.querySelector('[data-settings-active-theme-badge]');
  if (themeBadge) {
    const themeMeta = THEME_OPTIONS.find((item) => item.id === activeThemeId);
    themeBadge.textContent = themeMeta ? t(themeMeta.name, themeMeta.nameEn || themeMeta.name) : 'Obsidian Matte';
  }
  document.querySelectorAll('.theme-preview-card[data-theme-id]').forEach((card) => {
    const tid = card.getAttribute('data-theme-id');
    const isNow = tid === activeThemeId;
    card.classList.toggle('active', isNow);
    card.setAttribute('aria-pressed', isNow ? 'true' : 'false');
    const titleRow = card.querySelector('.theme-preview-title-row');
    if (titleRow) {
      const existingTag = titleRow.querySelector('[data-theme-active-tag]');
      if (isNow && !existingTag) {
        titleRow.appendChild(h('span', { class: 'tag tag-emerald', 'data-theme-active-tag': '1' }, t('Activo', 'Active')));
      } else if (!isNow && existingTag) {
        existingTag.remove();
      }
    }
  });

  const animBadge = document.querySelector('[data-settings-active-anim-badge]');
  if (animBadge) {
    const animMeta = ANIMATION_LEVEL_OPTIONS.find((a) => a.id === activeAnimId);
    animBadge.textContent = animMeta ? t(animMeta.title, animMeta.titleEn || animMeta.title) : t('Completas', 'Full');
  }
  document.querySelectorAll('.anim-level-card[data-anim-level]').forEach((card) => {
    const aid = card.getAttribute('data-anim-level');
    const isNow = aid === activeAnimId;
    const lvlMeta = ANIMATION_LEVEL_OPTIONS.find((a) => a.id === aid);
    card.classList.toggle('active', isNow);
    card.setAttribute('aria-pressed', isNow ? 'true' : 'false');
    const badgeEl = card.querySelector('[data-anim-card-badge]');
    if (badgeEl) {
      badgeEl.className = isNow ? 'tag tag-emerald' : 'tag';
      badgeEl.textContent = isNow ? t('Activo', 'Active') : (lvlMeta ? t(lvlMeta.badge, lvlMeta.badgeEn || lvlMeta.badge) : '');
    }
  });
}

function ensureSettingsVisualSyncListeners() {
  if (_settingsVisualSyncWired) return;
  _settingsVisualSyncWired = true;
  bus.on('theme.changed', () => syncSettingsVisualCardsInPlace());
  bus.on('animations.changed', () => syncSettingsVisualCardsInPlace());
  bus.on('ui_prefs.changed', ({ uiPrefs } = {}) => {
    if (typeof document === 'undefined') return;
    const prefs = uiPrefs || getUiPrefs();
    document.querySelectorAll('[data-ui-pref-key][data-ui-pref-val]').forEach((btn) => {
      const key = btn.getAttribute('data-ui-pref-key');
      const rawVal = btn.getAttribute('data-ui-pref-val');
      const active = String(prefs[key]) === String(rawVal);
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      const badge = btn.querySelector('[data-ui-pref-badge]');
      if (badge) {
        const idleText = btn.getAttribute('data-ui-pref-idle') || '';
        badge.className = active ? 'tag tag-emerald' : 'tag';
        badge.textContent = active ? 'Activo' : idleText;
      }
    });
    document.querySelectorAll('[data-ui-pref-toggle]').forEach((btn) => {
      const key = btn.getAttribute('data-ui-pref-toggle');
      const active = Boolean(prefs[key]);
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      const badge = btn.querySelector('[data-ui-pref-badge]');
      if (badge) {
        const onLabel = btn.getAttribute('data-ui-on-label') || 'Activo';
        const offLabel = btn.getAttribute('data-ui-off-label') || 'Desactivado';
        badge.className = active ? 'tag tag-emerald' : 'tag';
        badge.textContent = active ? onLabel : offLabel;
      }
    });
  });
}

function triggerFileDownload(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function exportTreasuryCsv() {
  const tr = store.commandState?.treasury || {};
  const txs = (tr.transactions || []).filter((t) => !t.deleted_at);
  const accounts = new Map((tr.sub_accounts || []).map((a) => [a.id, a.name]));
  const rows = [['Fecha', 'Tipo', 'Clasificacion', 'Concepto', 'Categoria', 'Cuenta', 'CuentaDestino', 'Monto']];
  for (const tx of txs) {
    rows.push([
      tx.date || '',
      tx.kind || '',
      tx.income_class || '',
      tx.concept || '',
      tx.custom_category || tx.category || '',
      accounts.get(tx.account_id) || 'Principal',
      tx.target_account_id ? accounts.get(tx.target_account_id) || tx.target_account_id : '',
      Number((Number(tx.amount_cents || 0) / 100).toFixed(2)),
    ]);
  }
  const stamp = new Date().toISOString().slice(0, 10);
  const fname = `AEGIS_Finanzas_${stamp}.csv`;
  try {
    const res = await dispatchAction(
      'treasury.export_csv',
      { filename: fname, rows, save_dialog: true },
      { recordUndo: false, silent: true, timeoutMs: 0 }
    );
    if (res?.cancelled) return;
    if (res?.saved) {
      showToast(
        t(`CSV guardado (${txs.length} movimientos): ${res.filename}`, `CSV saved (${txs.length} entries): ${res.filename}`),
        'success',
        {
          durationMs: 6500,
          actionLabel: t('📂 Abrir carpeta', '📂 Open folder'),
          onAction: () =>
            dispatchAction(
              'window.open_folder',
              { file_path: res.file_path, folder_path: res.folder_path },
              { recordUndo: false, silent: true }
            ).catch(() => {}),
        }
      );
      return;
    }
  } catch (_err) {
    // Fallback a descarga directa si no hay diálogo nativo
  }
  triggerFileDownload(fname, csvContent, 'text/csv;charset=utf-8');
  showToast(t(`CSV exportado (${txs.length} movimientos).`, `CSV exported (${txs.length} entries).`), 'success', 2400);
}

function exportFullStateBackupJson() {
  const stamp = new Date().toISOString().slice(0, 10);
  const payload = {
    export_version: 1,
    exported_at: new Date().toISOString(),
    command_state: store.commandState,
    active_codex: store.activeCodex,
  };
  triggerFileDownload(
    `aegis_respaldo_completo_${stamp}.json`,
    JSON.stringify(payload, null, 2),
    'application/json;charset=utf-8'
  );
  showToast('Respaldo JSON completo descargado.', 'success', 2400);
}

const SETTINGS_SECTION_ALIASES = {
  general: 'general',
  profile: 'general',
  experience: 'desktop',
  desktop: 'desktop',
  appearance: 'appearance',
  modules_data: 'modules_data',
  modules: 'modules_data',
  strata: 'modules_data',
  backups_data: 'backups_data',
  backups: 'backups_data',
  account: 'account',
  security: 'security',
  system_perf: 'system_perf',
  performance: 'system_perf',
  shortcuts: 'system_perf',
  system: 'system_perf',
};

export function renderSettingsModule(container, tabParams = {}) {
  ensureSettingsVisualSyncListeners();
  if (tabParams && typeof tabParams.section === 'string') {
    if (tabParams.section === 'strata' || tabParams.openStrata === true) {
      _settingsFoldOpenState.strata_options = true;
    }
    const mapped = SETTINGS_SECTION_ALIASES[tabParams.section];
    if (mapped) _activeSettingsSection = mapped;
  } else if (!SETTINGS_SECTION_ALIASES[_activeSettingsSection]) {
    _activeSettingsSection = 'general';
  } else {
    _activeSettingsSection = SETTINGS_SECTION_ALIASES[_activeSettingsSection];
  }

  withPreservedScroll(container, () => {
    clear(container);

    const cs = store.commandState || {};
    const reg = store.config?.regional || { currency: 'ARS', salary_day: 1, daily_streak_goal: 2 };
    const pro = isProMode();
    const activeThemeId = resolveCurrentThemeId(store.config?.theme);
    const activeAnimId = getCurrentAnimationLevel();
    const uiPrefs = getUiPrefs();
    const backupsList = store.backups || [];

    const helpBtn = (title, summary, bullets = []) =>
      buildUnifiedHelpQBtn(title, summary, bullets);

    const updateUiPrefs = async (patch, toastMsg = '') => {
      const prev = getUiPrefs();
      const merged = { ...prev, ...patch };
      const next = applyUiPrefs(merged);
      const langChanged = patch && typeof patch.language === 'string' && patch.language !== prev.language;
      const payload = { ui_prefs: next };
      if (langChanged) {
        const nextStrata = { ...(store.config?.strata_prefs || {}), language: next.language };
        if (store.config && typeof store.config === 'object') {
          store.config = { ...store.config, strata_prefs: nextStrata };
        }
        try {
          localStorage.setItem('strata_language', next.language);
        } catch {
          // ignore
        }
        payload.strata_prefs = nextStrata;
        if (typeof window !== 'undefined' && typeof window.__aegisApplyStrataPrefs === 'function') {
          window.__aegisApplyStrataPrefs(nextStrata);
        }
      }
      try {
        await dispatchAction('settings.update', payload, { recordUndo: false });
        if (toastMsg) showToast(toastMsg, 'success', 1700);
      } catch (err) {
        applyUiPrefs(prev);
        showToast(err.message || t('No se pudieron guardar las preferencias visuales.', 'Could not save visual preferences.'), 'error');
      }
    };

    const sectionDefs = [
      {
        id: 'general',
        label: t('Perfil e Idioma', 'Profile & Language'),
        subtitle: t('Tu avatar, banner, idioma, moneda y formato de calendario.', 'Your avatar, banner, language, currency, and calendar format.'),
        icon: 'user',
        keywords: 'perfil avatar banner idioma moneda fecha dia lunes semana',
      },
      {
        id: 'appearance',
        label: t('Apariencia', 'Appearance'),
        subtitle: t('Temas visuales, animaciones y tamaño de interfaz.', 'Visual themes, animations, and interface scale.'),
        icon: 'sparkles',
        badge: String(THEME_OPTIONS.length),
        keywords: 'tema colores oscuro claro apariencia animaciones escala densidad bordes fondo',
      },
      {
        id: 'desktop',
        label: t('Escritorio y Uso', 'Desktop & Usage'),
        subtitle: t('Inicio con Windows, bandeja, captura rápida, estructura y tutoriales.', 'Windows startup, system tray, quick capture, layout & tutorials.'),
        icon: 'home',
        keywords: 'windows bandeja captura global notificaciones bento clasica modo tutorial guia',
      },
      {
        id: 'modules_data',
        label: t('Módulos y Strata', 'Modules & Strata'),
        subtitle: t('Activá o desactivá mundos de Apex y ajustá Strata Studio.', 'Enable or disable Apex worlds and configure Strata Studio.'),
        icon: 'layers',
        keywords: 'modulos finanzas desarrollo entretenimiento strata editor wiki fuentes',
      },
      {
        id: 'backups_data',
        label: t('Copias y Datos', 'Backups & Data'),
        subtitle: t('Bóveda .apexvault, copias diarias, auditoría y exportación.', '.apexvault backups, daily snapshots, data audit & export.'),
        icon: 'folder',
        badge: backupsList.length > 0 ? String(backupsList.length) : '',
        keywords: 'datos backup copia seguridad zip boveda espejo auditoria duplicados exportar csv json',
      },
      {
        id: 'account',
        label: t('Cuenta y Nube', 'Account & Cloud'),
        subtitle: t('Sincronización Supabase y paquete de Apex Móvil v2.', 'Supabase cloud sync and Apex Mobile v2 bundle.'),
        icon: 'cloud',
        keywords: 'cuenta nube supabase sincronizacion movil snapshot sesion login',
      },
      {
        id: 'security',
        label: t('Seguridad', 'Security'),
        subtitle: t('PIN local E2EE, privacidad de montos y bitácora de acceso.', 'Local E2EE PIN lock, amount privacy & access audit log.'),
        icon: 'shield',
        keywords: 'pin seguridad cifrado e2ee privacidad ocultar montos bitacora',
      },
      {
        id: 'system_perf',
        label: t('Rendimiento', 'Performance'),
        subtitle: t('Aceleración GPU, caché local y atajos de teclado.', 'GPU acceleration, local cache, and keyboard shortcuts.'),
        icon: 'zap',
        keywords: 'rendimiento gpu angle software cache fps atajos teclado shortcuts acerca',
      },
    ];

    const opMeta = cs?.operator || {};
    const cloudUserMeta = store.cloudAuth?.user || null;
    const opAvatarUrl = sanitizeUrl(resolveMediaSrc(opMeta.avatar_data_url || store.config?.profile?.avatar_data_url || cloudUserMeta?.avatar || ''));
    const returnLabel =
      typeof window.__aegisGetSettingsReturnLabel === 'function'
        ? window.__aegisGetSettingsReturnLabel()
        : t('Volver', 'Back');

    const activeSectionMeta = sectionDefs.find((s) => s.id === _activeSettingsSection) || sectionDefs[0];

    // =====================================================================
    // SECCIÓN 1: APARIENCIA Y TEMAS (Estudio Visual + Animaciones + Íconos + Perfil Media)
    // =====================================================================
    const activeThemeMeta = THEME_OPTIONS.find((item) => item.id === activeThemeId) || THEME_OPTIONS[0];
    const themeGalleryPanel = h(
      'section',
      { class: 'settings-panel', style: { gridColumn: '1 / -1' } },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' } },
        h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: '2px' } },
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: '6px' } },
            h('h2', { class: 'rsb-sec-title', style: { margin: '0' } }, t('Estudio Visual de Temas', 'Visual Theme Studio')),
            helpBtn(
              t('Temas cromáticos de Apex', 'Apex Color Themes'),
              t('Cambia la atmósfera visual, contraste y desenfoque cristalino en toda la aplicación y Strata Studio.', 'Switches colors, contrast, and frosted glass depth across AEGIS and Strata Studio.'),
              [
                t('Cristal Difuminado añade paneles translúcidos con blur ártico sobre el fondo.', 'Frosted Glass enables translucent glassmorphism panels with subtle arctic blur.'),
                t('Cada tema se sincroniza al instante con la ventana principal y Strata.', 'Each theme syncs immediately with the main window and Strata.'),
              ]
            )
          ),
          h(
            'span',
            { style: { fontSize: '12px', color: 'var(--text-secondary)' } },
            t('Previsualiza la paleta, estructura y atmósfera de cada estilo antes de aplicarlo.', 'Preview the palette, layout, and atmosphere of each theme before applying it.')
          )
        ),
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
          h(
            'button',
            {
              type: 'button',
              class: `btn btn-sm ${store.privacyMode ? 'btn-primary' : ''}`,
              'data-settings-privacy-toggle': '1',
              title: t('Ocultar o mostrar montos sensibles (Ctrl+Shift+P)', 'Hide or show sensitive amounts (Ctrl+Shift+P)'),
              onClick: () => {
                stateMod.togglePrivacyMode?.();
                renderSettingsModule(container, tabParams);
              },
            },
            lottieIcon(store.privacyMode ? 'lock_color' : 'eyes_color', { size: 16, trigger: 'hover' }),
            h('span', null, store.privacyMode ? t('Privacidad: Activa', 'Privacy: On') : t('Modo Privacidad', 'Privacy Mode'))
          ),
          h(
            'span',
            { class: 'tag tag-cyan', 'data-settings-active-theme-badge': '1' },
            t(activeThemeMeta.name, activeThemeMeta.nameEn || activeThemeMeta.name)
          )
        )
      ),
      (() => {
        const SAO_COLOR = new Set(['theme-victorian', 'theme-synthwave', 'theme-aurora', 'theme-toolnova', 'theme-nexora', 'theme-midnight-cyan', 'theme-noir-violet', 'theme-forest-dark', 'theme-sao-aincrad']);
        const LIGHT_IDS = new Set(['theme-daylight', 'theme-sepia', 'theme-slate-hybrid', 'theme-arctic-frost', 'theme-sand-mauve', 'theme-mint-sage']);
        const colorThemes = THEME_OPTIONS.filter((opt) => SAO_COLOR.has(opt.id));
        const lightThemes = THEME_OPTIONS.filter((opt) => opt.isLight || LIGHT_IDS.has(opt.id));
        const darkThemes = THEME_OPTIONS.filter((opt) => !opt.isLight && !LIGHT_IDS.has(opt.id) && !SAO_COLOR.has(opt.id));
        const buckets = { color: colorThemes, dark: darkThemes, light: lightThemes };
        const initCat = LIGHT_IDS.has(activeThemeId) ? 'light' : SAO_COLOR.has(activeThemeId) ? 'color' : 'dark';

        const saoWrap = h('div', { class: 'settings-themes-split sao-theme-selector', 'data-settings-themes-split': '1' });
        let curSaoCat = initCat;
        const paintSao = () => {
          clear(saoWrap);
          const liveActiveThemeId = resolveCurrentThemeId(store.config?.theme);
          const orbs = [
            { id: 'color', label: t('Color', 'Color'), ico: 'sao-color', count: buckets.color.length, desc: t('Temáticos y vivos', 'Themed & Vivid') },
            { id: 'dark', label: t('Oscuros', 'Dark'), ico: 'sao-dark', count: buckets.dark.length, desc: t('Sobrios de noche', 'Nocturnal Matte') },
            { id: 'light', label: t('Claros', 'Light'), ico: 'sao-light', count: buckets.light.length, desc: t('Luz suavizada', 'Soft Daylight') },
          ];
          const activeList = buckets[curSaoCat] || darkThemes;
          saoWrap.append(
            h(
              'div',
              { class: 'sao-ring-stage is-settings' },
              h('div', { class: 'sao-ring-orbit', 'aria-hidden': 'true' }),
              ...orbs.map((orb) => {
                const act = curSaoCat === orb.id;
                return h(
                  'button',
                  {
                    type: 'button',
                    class: `sao-cat-orb is-large${act ? ' active' : ''}`,
                    'data-sao-cat': orb.id,
                    'aria-pressed': act ? 'true' : 'false',
                    onClick: () => {
                      curSaoCat = orb.id;
                      paintSao();
                    },
                  },
                  area3dIconSvg(orb.ico, 32),
                  h('strong', { class: 'sao-orb-label' }, orb.label),
                  h('span', { class: 'sao-orb-count mono' }, `${orb.count} · ${orb.desc}`)
                );
              })
            ),
            h(
              'div',
              { class: 'theme-gallery-grid settings-themes-grid sao-settings-theme-grid' },
              ...activeList.map((opt) => buildThemePreviewCard(opt, liveActiveThemeId === opt.id))
            )
          );
        };
        paintSao();
        return saoWrap;
      })()
    );

    const activeAnimMeta = ANIMATION_LEVEL_OPTIONS.find((a) => a.id === activeAnimId) || ANIMATION_LEVEL_OPTIONS[0];
    const animPanel = h(
      'section',
      { class: 'settings-panel' },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' } },
        h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: '2px' } },
          h('h2', { class: 'rsb-sec-title', style: { margin: '0' } }, t('Animaciones e Interfaz', 'Animations & Motion')),
          h(
            'span',
            { style: { fontSize: '12px', color: 'var(--text-secondary)' } },
            t('Controla la intensidad de transiciones, micro-elevaciones y gráficos animados.', 'Control transition intensity, card lift, and animated graphics.')
          )
        ),
        h(
          'span',
          { class: 'tag', 'data-settings-active-anim-badge': '1' },
          t(activeAnimMeta.title, activeAnimMeta.titleEn || activeAnimMeta.title)
        )
      ),
      h(
        'div',
        { class: 'anim-level-grid' },
        ...ANIMATION_LEVEL_OPTIONS.map((lvl) => {
          const isActive = activeAnimId === lvl.id;
          const lvlTitle = t(lvl.title, lvl.titleEn || lvl.title);
          const lvlBadge = t(lvl.badge, lvl.badgeEn || lvl.badge);
          const lvlDesc = t(lvl.desc, lvl.descEn || lvl.desc);
          return h(
            'button',
            {
              type: 'button',
              class: `anim-level-card${isActive ? ' active' : ''}`,
              'data-anim-level': lvl.id,
              'aria-pressed': isActive ? 'true' : 'false',
              onClick: async () => {
                const currentAnim = getCurrentAnimationLevel();
                if (currentAnim === lvl.id) return;
                try {
                  applyAnimationPreferenceLocally(lvl.id);
                  await dispatchAction('settings.update', { animations: lvl.id }, { recordUndo: false });
                  showToast(`${t('Animaciones', 'Animations')}: ${lvlTitle}.`, 'success', 1800);
                } catch (err) {
                  applyAnimationPreferenceLocally(currentAnim);
                  showToast(err.message || t('No se pudo actualizar la preferencia de animaciones.', 'Could not update animation preference.'), 'error');
                }
              },
            },
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' } },
              h(
                'div',
                { style: { display: 'flex', alignItems: 'center', gap: '7px' } },
                iconSvg(lvl.icon, 14),
                h('strong', { style: { fontSize: '12.5px', color: 'var(--text-primary)' } }, lvlTitle)
              ),
              h('span', { class: isActive ? 'tag tag-emerald' : 'tag', 'data-anim-card-badge': '1', style: { fontSize: '10px' } }, isActive ? t('Activo', 'Active') : lvlBadge)
            ),
            h(
              'span',
              { style: { fontSize: '11.5px', color: 'var(--text-secondary)', lineHeight: '1.35', textAlign: 'left' } },
              lvlDesc
            )
          );
        })
      )
    );

    const splashSpeedChoices = [
      { id: 'fast', label: t('Rápida', 'Fast'), badge: '~1.1s', desc: t('Transición ágil al abrir aplicaciones.', 'Snappy transition when launching apps.') },
      { id: 'normal', label: t('Fluida', 'Smooth'), badge: '~1.9s', desc: t('Progreso continuo completo con pausa breve.', 'Full progress transition with brief pause.') },
      { id: 'off', label: t('Directa', 'Instant'), badge: t('Sin espera', 'No wait'), desc: t('Abre módulos al instante sin pantalla de carga.', 'Open modules immediately without loading screen.') },
    ];

    const iconStyleChoices = [
      {
        id: 'vivid',
        label: t('Vívidos', 'Vivid'),
        badge: t('Color', 'Color'),
        desc: t('Íconos colorizados con tonos semánticos por módulo.', 'Colorized icons with per-module semantic tones.'),
      },
      {
        id: 'translucent',
        label: t('Translúcidos', 'Translucent'),
        badge: t('Cristal', 'Glass'),
        desc: t('Trazos monocromos suaves y minimalistas.', 'Soft, minimalist monochrome glass strokes.'),
      },
    ];

    const fxSplashPanel = h(
      'section',
      { class: 'settings-panel' },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' } },
        h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: '2px' } },
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: '6px' } },
            h('h2', { class: 'rsb-sec-title', style: { margin: '0' } }, t('Efectos Visuales, Íconos y Carga', 'Visual Effects, Icons & Loading')),
            helpBtn(
              t('Estilo de íconos y efectos GPU', 'Icon Style & GPU Effects'),
              t('Elige entre íconos colorizados Vívidos o trazos Translúcidos sutiles, y ajusta las capas decorativas de fondo.', 'Choose between Vivid colorized icons or subtle Translucent strokes, and adjust background FX.'),
              [
                t('Vívidos: resalta cada área (cyan, esmeralda, dorado, índigo) con contraste claro.', 'Vivid: highlights every category (cyan, emerald, gold, indigo) with high clarity.'),
                t('Translúcidos: estilo sobrio translúcido pensado especialmente para Cristal Difuminado.', 'Translucent: understated glass strokes designed especially for Frosted Glass.'),
              ]
            )
          ),
          h(
            'span',
            { style: { fontSize: '12px', color: 'var(--text-secondary)' } },
            t('Ajusta capas decorativas, estilo de íconos y velocidad de carga.', 'Configure decorative layers, icon style, and loading speed.')
          )
        ),
        h('span', { class: 'tag tag-cyan' }, t('GPU Ligero', 'Light GPU'))
      ),
      h(
        'div',
        { class: 'inspector-field' },
        h('span', { class: 'inspector-label' }, t('Estilo de íconos', 'Icon style')),
        h(
          'div',
          { class: 'settings-mode-grid' },
          ...iconStyleChoices.map((ic) => {
            const isActive = (uiPrefs.icon_style || 'vivid') === ic.id;
            return h(
              'button',
              {
                type: 'button',
                class: `settings-mode-card${isActive ? ' active' : ''}`,
                'data-ui-pref-key': 'icon_style',
                'data-ui-pref-val': ic.id,
                'aria-pressed': isActive ? 'true' : 'false',
                onClick: () => {
                  if (getUiPrefs().icon_style === ic.id) return;
                  void updateUiPrefs({ icon_style: ic.id }, `${t('Estilo de íconos', 'Icon style')}: ${ic.label}.`);
                },
              },
              h(
                'div',
                { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' } },
                h(
                  'div',
                  { style: { display: 'flex', alignItems: 'center', gap: '7px' } },
                  iconSvg(ic.id === 'vivid' ? 'palette' : 'sparkles', 15),
                  h('strong', { style: { fontSize: '12.5px', color: 'var(--text-primary)' } }, ic.label)
                ),
                h(
                  'span',
                  { class: isActive ? 'tag tag-emerald' : 'tag', 'data-ui-pref-badge': '1', style: { fontSize: '10px' } },
                  isActive ? t('Activo', 'Active') : ic.badge
                )
              ),
              h(
                'span',
                { style: { fontSize: '11.5px', color: 'var(--text-secondary)', lineHeight: '1.35', textAlign: 'left' } },
                ic.desc
              )
            );
          })
        )
      ),
      h(
        'div',
        { class: 'settings-mode-grid' },
        h(
          'button',
          {
            type: 'button',
            class: `settings-mode-card${uiPrefs.bg_effects ? ' active' : ''}`,
            'data-ui-pref-toggle': 'bg_effects',
            'data-ui-on-label': t('Activo', 'Active'),
            'data-ui-off-label': t('Apagado', 'Off'),
            'aria-pressed': uiPrefs.bg_effects ? 'true' : 'false',
            onClick: () => {
              const nextVal = !getUiPrefs().bg_effects;
              void updateUiPrefs(
                { bg_effects: nextVal },
                nextVal ? t('Fondo SVG temático activado.', 'Themed SVG backdrop enabled.') : t('Fondo SVG temático desactivado.', 'Themed SVG backdrop disabled.')
              );
            },
          },
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' } },
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', gap: '7px' } },
              iconSvg('sparkles', 15),
              h('strong', { style: { fontSize: '12.5px', color: 'var(--text-primary)' } }, t('Fondo SVG temático', 'Themed SVG backdrop'))
            ),
            h(
              'span',
              { class: uiPrefs.bg_effects ? 'tag tag-emerald' : 'tag', 'data-ui-pref-badge': '1', style: { fontSize: '10px' } },
              uiPrefs.bg_effects ? t('Activo', 'Active') : t('Apagado', 'Off')
            )
          ),
          h(
            'span',
            { style: { fontSize: '11.5px', color: 'var(--text-secondary)', lineHeight: '1.35', textAlign: 'left' } },
            t('Ondas, órbitas y trazos ambientales detrás del espacio de trabajo.', 'Ambient waves, orbits, and vector strokes behind the workspace.')
          )
        ),
        h(
          'button',
          {
            type: 'button',
            class: `settings-mode-card${uiPrefs.card_fx ? ' active' : ''}`,
            'data-ui-pref-toggle': 'card_fx',
            'data-ui-on-label': t('Activo', 'Active'),
            'data-ui-off-label': t('Plano', 'Flat'),
            'aria-pressed': uiPrefs.card_fx ? 'true' : 'false',
            onClick: () => {
              const nextVal = !getUiPrefs().card_fx;
              void updateUiPrefs(
                { card_fx: nextVal },
                nextVal ? t('Brillo y elevación en tarjetas activados.', 'Card glow & lift enabled.') : t('Tarjetas en modo plano limpio.', 'Cards set to clean flat mode.')
              );
            },
          },
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' } },
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', gap: '7px' } },
              iconSvg('layers', 15),
              h('strong', { style: { fontSize: '12.5px', color: 'var(--text-primary)' } }, t('Brillo y micro-elevación', 'Glow & micro-lift'))
            ),
            h(
              'span',
              { class: uiPrefs.card_fx ? 'tag tag-emerald' : 'tag', 'data-ui-pref-badge': '1', style: { fontSize: '10px' } },
              uiPrefs.card_fx ? t('Activo', 'Active') : t('Plano', 'Flat')
            )
          ),
          h(
            'span',
            { style: { fontSize: '11.5px', color: 'var(--text-secondary)', lineHeight: '1.35', textAlign: 'left' } },
            t('Realce suave al pasar el cursor y profundidad visual en tarjetas.', 'Subtle hover highlight and card depth elevation.')
          )
        ),
        h(
          'button',
          {
            type: 'button',
            class: `settings-mode-card${uiPrefs.chart_motion ? ' active' : ''}`,
            'data-ui-pref-toggle': 'chart_motion',
            'data-ui-on-label': t('Activo', 'Active'),
            'data-ui-off-label': t('Estático', 'Static'),
            'aria-pressed': uiPrefs.chart_motion ? 'true' : 'false',
            onClick: () => {
              const nextVal = !getUiPrefs().chart_motion;
              void updateUiPrefs(
                { chart_motion: nextVal },
                nextVal ? t('Movimiento suave continuo en gráficos activado.', 'Gentle continuous chart motion enabled.') : t('Gráficos en modo estático.', 'Charts set to static mode.')
              );
            },
          },
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' } },
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', gap: '7px' } },
              iconSvg('trending-up', 15),
              h('strong', { style: { fontSize: '12.5px', color: 'var(--text-primary)' } }, t('Animación viva en gráficos', 'Live chart motion'))
            ),
            h(
              'span',
              { class: uiPrefs.chart_motion ? 'tag tag-emerald' : 'tag', 'data-ui-pref-badge': '1', style: { fontSize: '10px' } },
              uiPrefs.chart_motion ? t('Activo', 'Active') : t('Estático', 'Static')
            )
          ),
          h(
            'span',
            { style: { fontSize: '11.5px', color: 'var(--text-secondary)', lineHeight: '1.35', textAlign: 'left' } },
            t('Pulso y respiración continua suave en barras, líneas y nodos de Finanzas y BI.', 'Gentle continuous breathing and glow motion on Finance and BI charts.')
          )
        )
      ),
      h(
        'div',
        { class: 'inspector-field', style: { marginTop: '4px' } },
        h('span', { class: 'inspector-label' }, t('Velocidad de pantalla de carga', 'Loading screen speed')),
        h(
          'div',
          { class: 'anim-level-grid' },
          ...splashSpeedChoices.map((sp) => {
            const isActive = uiPrefs.splash_speed === sp.id;
            return h(
              'button',
              {
                type: 'button',
                class: `anim-level-card${isActive ? ' active' : ''}`,
                'data-ui-pref-key': 'splash_speed',
                'data-ui-pref-val': sp.id,
                'data-ui-pref-idle': sp.badge,
                'aria-pressed': isActive ? 'true' : 'false',
                onClick: () => {
                  if (getUiPrefs().splash_speed === sp.id) return;
                  void updateUiPrefs({ splash_speed: sp.id }, `${t('Pantalla de carga', 'Loading speed')}: ${sp.label}.`);
                },
              },
              h(
                'div',
                { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' } },
                h('strong', { style: { fontSize: '12.5px', color: 'var(--text-primary)' } }, sp.label),
                h(
                  'span',
                  { class: isActive ? 'tag tag-emerald' : 'tag', 'data-ui-pref-badge': '1', style: { fontSize: '10px' } },
                  isActive ? t('Activo', 'Active') : sp.badge
                )
              ),
              h(
                'span',
                { style: { fontSize: '11px', color: 'var(--text-secondary)', lineHeight: '1.35', textAlign: 'left' } },
                sp.desc
              )
            );
          })
        )
      )
    );

    const scaleChoices = [
      { id: 90, label: '90%' },
      { id: 100, label: '100%' },
      { id: 110, label: '110%' },
    ];
    const densityChoices = [
      { id: 'compact', label: t('Compacto', 'Compact') },
      { id: 'balanced', label: t('Equilibrado', 'Balanced') },
      { id: 'comfortable', label: t('Amplio', 'Comfortable') },
    ];
    const cornerChoices = [
      { id: 'sharp', label: t('Nítidas', 'Sharp') },
      { id: 'rounded', label: t('Estándar', 'Rounded') },
      { id: 'soft', label: t('Suaves', 'Soft') },
    ];

    const scaleDensityPanel = h(
      'section',
      { class: 'settings-panel' },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' } },
        h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: '2px' } },
          h('h2', { class: 'rsb-sec-title', style: { margin: '0' } }, t('Escala, Densidad y Geometría', 'Scale, Density & Geometry')),
          h(
            'span',
            { style: { fontSize: '12px', color: 'var(--text-secondary)' } },
            t('Adapta el tamaño tipográfico, aire entre bloques y curvatura de bordes.', 'Adjust typography scale, block spacing, and border radius.')
          )
        ),
        h('span', { class: 'tag' }, t('En vivo', 'Live'))
      ),
      h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
        h(
          'div',
          { class: 'inspector-field' },
          h('span', { class: 'inspector-label' }, t('Escala de interfaz (UI)', 'UI scale')),
          h(
            'div',
            { class: 'seg-group', style: { display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '6px' } },
            ...scaleChoices.map((sc) =>
              h(
                'button',
                {
                  type: 'button',
                  class: `seg-btn${uiPrefs.ui_scale === sc.id ? ' active' : ''}`,
                  'data-ui-pref-key': 'ui_scale',
                  'data-ui-pref-val': String(sc.id),
                  'aria-pressed': uiPrefs.ui_scale === sc.id ? 'true' : 'false',
                  onClick: () => {
                    if (getUiPrefs().ui_scale === sc.id) return;
                    void updateUiPrefs({ ui_scale: sc.id }, `${t('Escala UI', 'UI scale')}: ${sc.label}.`);
                  },
                },
                sc.label
              )
            )
          )
        ),
        h(
          'div',
          { class: 'inspector-field' },
          h('span', { class: 'inspector-label' }, t('Espaciado y densidad', 'Spacing & density')),
          h(
            'div',
            { class: 'seg-group', style: { display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '6px' } },
            ...densityChoices.map((dn) =>
              h(
                'button',
                {
                  type: 'button',
                  class: `seg-btn${uiPrefs.ui_density === dn.id ? ' active' : ''}`,
                  'data-ui-pref-key': 'ui_density',
                  'data-ui-pref-val': dn.id,
                  'aria-pressed': uiPrefs.ui_density === dn.id ? 'true' : 'false',
                  onClick: () => {
                    if (getUiPrefs().ui_density === dn.id) return;
                    void updateUiPrefs({ ui_density: dn.id }, `${t('Espaciado', 'Density')}: ${dn.label}.`);
                  },
                },
                dn.label
              )
            )
          )
        ),
        h(
          'div',
          { class: 'inspector-field' },
          h('span', { class: 'inspector-label' }, t('Esquinas y geometría', 'Corners & geometry')),
          h(
            'div',
            { class: 'seg-group', style: { display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '6px' } },
            ...cornerChoices.map((cr) =>
              h(
                'button',
                {
                  type: 'button',
                  class: `seg-btn${uiPrefs.corner_style === cr.id ? ' active' : ''}`,
                  'data-ui-pref-key': 'corner_style',
                  'data-ui-pref-val': cr.id,
                  'aria-pressed': uiPrefs.corner_style === cr.id ? 'true' : 'false',
                  onClick: () => {
                    if (getUiPrefs().corner_style === cr.id) return;
                    void updateUiPrefs({ corner_style: cr.id }, `${t('Esquinas', 'Corners')}: ${cr.label}.`);
                  },
                },
                cr.label
              )
            )
          )
        )
      )
    );

    // Panel en vivo para Avatar y Banner de Perfil con recorte modal sobre Ajustes (z-index: 12000)
    const opMedia = cs.operator || {};
    let currentAvatarSrc = String(opMedia.avatar_data_url || store.config?.profile?.avatar_data_url || '').trim();
    let currentBannerSrc = String(opMedia.banner_data_url || store.config?.profile?.banner_data_url || '').trim();
    const avatarPreviewHost = h('div', {
      class: 'settings-profile-avatar-preview',
      style: {
        width: '64px',
        height: '64px',
        borderRadius: '999px',
        overflow: 'hidden',
        border: '1px solid var(--border-subtle)',
        background: 'var(--bg-elevated)',
        display: 'grid',
        placeItems: 'center',
        flexShrink: '0',
      },
    });
    const bannerPreviewHost = h('div', {
      class: 'settings-profile-banner-preview',
      style: {
        width: '100%',
        height: '92px',
        borderRadius: '10px',
        overflow: 'hidden',
        border: '1px solid var(--border-subtle)',
        background: 'var(--bg-elevated)',
        display: 'grid',
        placeItems: 'center',
        position: 'relative',
      },
    });

    const renderProfileMediaPreviews = () => {
      clear(avatarPreviewHost);
      const resolvedAv = sanitizeUrl(resolveMediaSrc(currentAvatarSrc));
      if (resolvedAv) {
        avatarPreviewHost.appendChild(
          h('img', {
            src: resolvedAv,
            alt: t('Avatar actual', 'Current avatar'),
            style: { width: '100%', height: '100%', objectFit: 'cover', display: 'block' },
            onError: () => {
              clear(avatarPreviewHost);
              avatarPreviewHost.appendChild(iconSvg('user', 24));
            },
          })
        );
      } else {
        avatarPreviewHost.appendChild(iconSvg('user', 24));
      }

      clear(bannerPreviewHost);
      const resolvedBn = sanitizeUrl(resolveMediaSrc(currentBannerSrc));
      if (resolvedBn) {
        bannerPreviewHost.appendChild(
          h('img', {
            src: resolvedBn,
            alt: t('Banner actual', 'Current banner'),
            style: { width: '100%', height: '100%', objectFit: 'cover', display: 'block' },
            onError: () => {
              clear(bannerPreviewHost);
              bannerPreviewHost.appendChild(
                h('span', { style: { fontSize: '11.5px', color: 'var(--text-muted)' } }, t('Sin banner personalizado (16:5)', 'No custom banner (16:5)'))
              );
            },
          })
        );
      } else {
        bannerPreviewHost.appendChild(
          h('span', { style: { fontSize: '11.5px', color: 'var(--text-muted)' } }, t('Sin banner personalizado (16:5)', 'No custom banner (16:5)'))
        );
      }
    };
    renderProfileMediaPreviews();

    const saveProfileMediaValue = async (kind, nextVal) => {
      const patchField = kind === 'avatar' ? 'avatar_data_url' : 'banner_data_url';
      const cropField = kind === 'avatar' ? 'avatar_crop' : 'banner_crop';
      const fixedCrop = { x: 50, y: 50, zoom: 1 };
      if (!store.config) store.config = {};
      store.config.profile = { ...(store.config.profile || {}), [patchField]: nextVal };
      if (store.commandState?.operator) {
        store.commandState.operator[patchField] = nextVal;
      }
      if (kind === 'avatar') currentAvatarSrc = nextVal;
      else currentBannerSrc = nextVal;
      renderProfileMediaPreviews();
      try {
        await dispatchAction('settings.update', { [patchField]: nextVal, [cropField]: fixedCrop }, { recordUndo: false });
        if (store.cloudAuth?.user) {
          void dispatchAction(
            'cloud.auth.update_profile',
            kind === 'avatar' ? { avatar: nextVal } : { banner: nextVal },
            { recordUndo: false }
          ).catch(() => {});
        }
        showToast(
          kind === 'avatar'
            ? t('Foto de perfil actualizada.', 'Profile picture updated.')
            : t('Banner de perfil actualizado.', 'Profile banner updated.'),
          'success',
          1900
        );
      } catch (err) {
        showToast(err.message || t('No se pudo guardar la imagen.', 'Could not save image.'), 'error');
      }
    };

    const launchSettingsCropper = (kind, rawSrc) => {
      const openCrop = typeof window !== 'undefined' ? window.__aegisOpenImageCropModal : null;
      if (typeof openCrop !== 'function') {
        showToast(t('El recortador de imagen no está disponible.', 'Image cropper is unavailable.'), 'error');
        return;
      }
      const isAvatar = kind === 'avatar';
      openCrop({
        src: rawSrc,
        aspectRatio: isAvatar ? 1 : 16 / 5,
        targetW: isAvatar ? 256 : 960,
        targetH: isAvatar ? 256 : 300,
        isCircle: isAvatar,
        title: isAvatar ? t('Recortar foto de perfil (1:1)', 'Crop profile picture (1:1)') : t('Recortar banner (16:5)', 'Crop profile banner (16:5)'),
        onApply: async (croppedDataUrl) => {
          let finalValue = typeof croppedDataUrl === 'string' && croppedDataUrl.startsWith('data:image/') ? croppedDataUrl : '';
          try {
            const saved = await callSaveMediaFile({ kind, data_url: croppedDataUrl });
            if (saved && saved.crop_data_url && saved.crop_data_url.startsWith('data:image/')) {
              finalValue = saved.crop_data_url;
            }
          } catch (_err) {
            /* conservar dataUrl recortado autónomo */
          }
          if (finalValue) {
            await saveProfileMediaValue(kind, finalValue);
          }
        },
      });
    };

    const pickAndCropInSettings = async (kind) => {
      try {
        const res = await callPickAndSaveMedia(kind);
        if (!res || res.cancelled) return;
        const src = res.crop_data_url || res.file_url || resolveMediaSrc(res.rel_path);
        if (src) {
          launchSettingsCropper(kind, src);
        } else if (res.crop_data_url || res.rel_path) {
          await saveProfileMediaValue(kind, res.crop_data_url || res.rel_path);
        }
      } catch (err) {
        showToast(err.message || t('No se pudo cargar la imagen.', 'Could not load image.'), 'error');
      }
    };

    const profileMediaPanel = h(
      'section',
      { class: 'settings-panel' },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' } },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '6px' } },
          h('h2', { class: 'rsb-sec-title', style: { margin: '0' } }, t('Avatar y Banner de Perfil', 'Profile Avatar & Banner')),
          helpBtn(
            t('Recorte e imagen de perfil', 'Profile Image & Cropping'),
            t('Sube y recorta tu foto circular (1:1) o banner panorámico (16:5) directamente desde Ajustes sin perder tu posición.', 'Upload and crop your circular avatar (1:1) or wide banner (16:5) right inside Settings without closing it.'),
            [
              t('Al confirmar el recorte, la vista previa de Ajustes se actualiza al instante y se guarda en tu perfil local.', 'Confirming the crop updates the Settings preview in place and saves to your local profile.'),
            ]
          )
        ),
        h('span', { class: 'tag tag-indigo' }, t('Perfil', 'Profile'))
      ),
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' } },
        avatarPreviewHost,
        h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: '6px', flex: '1', minWidth: '180px' } },
          h('strong', { style: { fontSize: '12.5px', color: 'var(--text-primary)' } }, t('Foto de perfil (1:1)', 'Profile picture (1:1)')),
          h(
            'div',
            { style: { display: 'flex', flexWrap: 'wrap', gap: '6px' } },
            h(
              'button',
              { type: 'button', class: 'btn btn-sm btn-soft', onClick: () => pickAndCropInSettings('avatar') },
              iconSvg('image', 12),
              currentAvatarSrc ? t('Cambiar y recortar', 'Change & crop') : t('Subir imagen', 'Upload image')
            ),
            currentAvatarSrc
              ? h(
                  'button',
                  {
                    type: 'button',
                    class: 'btn btn-sm btn-soft',
                    onClick: () => launchSettingsCropper('avatar', resolveMediaSrc(currentAvatarSrc)),
                  },
                  iconSvg('edit', 12),
                  t('Recortar', 'Crop')
                )
              : null,
            currentAvatarSrc
              ? h(
                  'button',
                  { type: 'button', class: 'btn btn-sm btn-danger', onClick: () => saveProfileMediaValue('avatar', '') },
                  iconSvg('trash', 12),
                  t('Quitar', 'Remove')
                )
              : null
          )
        )
      ),
      h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
        h('strong', { style: { fontSize: '12.5px', color: 'var(--text-primary)' } }, t('Banner superior (16:5)', 'Top banner (16:5)')),
        bannerPreviewHost,
        h(
          'div',
          { style: { display: 'flex', flexWrap: 'wrap', gap: '6px' } },
          h(
            'button',
            { type: 'button', class: 'btn btn-sm btn-soft', onClick: () => pickAndCropInSettings('banner') },
            iconSvg('upload', 12),
            currentBannerSrc ? t('Cambiar y recortar banner', 'Change & crop banner') : t('Subir banner', 'Upload banner')
          ),
          currentBannerSrc
            ? h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-sm btn-soft',
                  onClick: () => launchSettingsCropper('banner', resolveMediaSrc(currentBannerSrc)),
                },
                iconSvg('edit', 12),
                t('Recortar', 'Crop')
              )
            : null,
          currentBannerSrc
            ? h(
                'button',
                { type: 'button', class: 'btn btn-sm btn-danger', onClick: () => saveProfileMediaValue('banner', '') },
                iconSvg('trash', 12),
                t('Quitar', 'Remove')
              )
            : null
        )
      )
    );

    const appearanceRightCol = h(
      'div',
      { class: 'settings-appearance-2col', 'data-settings-appearance-2col': '1' },
      h('div', { class: 'settings-appearance-col' }, animPanel, fxSplashPanel),
      h('div', { class: 'settings-appearance-col' }, profileMediaPanel, scaleDensityPanel)
    );

    // =====================================================================
    // SECCIÓN 2: EXPERIENCIA Y MODOS (Idioma + Pro/RPG + Finanzas + Regional)
    // =====================================================================
    const currentLang = getAppLanguage();
    const globalLanguageChoices = [
      {
        id: 'es',
        label: 'Español',
        badge: 'ES',
        desc: t(
          'Interfaz completa de Apex y Strata Studio en español.',
          'Full Apex and Strata Studio interface in Spanish.'
        ),
      },
      {
        id: 'en',
        label: 'English',
        badge: 'EN',
        desc: t(
          'Interfaz completa de Apex y Strata Studio en inglés.',
          'Full Apex and Strata Studio interface in English.'
        ),
      },
    ];

    const modeOptions = [
      {
        id: 'pro',
        title: t('Modo Profesional', 'Professional Mode'),
        icon: 'briefcase',
        desc: t(
          'Entorno ejecutivo sobrio. Oculta XP, niveles y tienda.',
          'Clean executive workspace. Hides XP, levels, and store.'
        ),
      },
      {
        id: 'rpg',
        title: t('Modo Estrategia / RPG', 'Strategy / RPG Mode'),
        icon: 'gamepad',
        desc: t(
          'Táctica con XP, niveles por rama y tienda de premios.',
          'Tactical workspace with XP, branch levels, and reward store.'
        ),
      },
    ];

    const currentFinLevel = ['low', 'medium', 'high'].includes(cs.treasury?.experience_level)
      ? cs.treasury.experience_level
      : 'medium';

    const financeLevelOptions = [
      {
        id: 'low',
        title: t('Bajo', 'Low'),
        badge: t('Esencial', 'Essential'),
        desc: t(
          'Saldo real, cuentas y movimientos rápidos.',
          'Live balance, accounts, and quick transactions.'
        ),
      },
      {
        id: 'medium',
        title: t('Medio', 'Medium'),
        badge: t('Orden y Metas', 'Order & Goals'),
        desc: t(
          'Suma cuotas, fijos, dólar hoy y metas de ahorro.',
          'Adds installments, recurring bills, FX rates, and savings goals.'
        ),
      },
      {
        id: 'high',
        title: t('Alto', 'High'),
        badge: t('Completo BI', 'Full BI'),
        desc: t(
          'Gráficos completos, portafolio y simulador.',
          'Full analytics charts, portfolio, and simulator.'
        ),
      },
    ];

    const modePanel = h(
      'section',
      { class: 'settings-panel' },
      h(
        'div',
        {
          style: {
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
            paddingBottom: '12px',
            borderBottom: '1px solid var(--border-hairline)',
          },
        },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' } },
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: '6px' } },
            iconSvg('globe', 14),
            h('span', { class: 'rsb-sec-title', style: { margin: '0' } }, t('Idioma Global', 'Global Language')),
            helpBtn(
              t('Idioma de la aplicación', 'Application Language'),
              t(
                'Cambia al instante el idioma de toda la interfaz de Apex (barra superior, menú, Hub, modales y ajustes) y sincroniza Strata Studio.',
                'Instantly switches the language across the entire Apex interface (topbar, sidebar, Hub, modals, and settings) and syncs Strata Studio.'
              ),
              [
                t('Se guarda en preferencias locales y persiste al reiniciar.', 'Saved in local preferences and persists across restarts.'),
                t('También actualiza el corrector y menús de Strata.', 'Also updates Strata Studio menus and spellcheck.'),
              ]
            )
          ),
          h('span', { class: 'tag tag-cyan' }, currentLang === 'en' ? 'English' : 'Español')
        ),
        h(
          'div',
          { class: 'settings-mode-grid' },
          ...globalLanguageChoices.map((lg) => {
            const isActive = currentLang === lg.id;
            return h(
              'button',
              {
                type: 'button',
                class: `settings-mode-card${isActive ? ' active' : ''}`,
                'data-ui-pref-key': 'language',
                'data-ui-pref-val': lg.id,
                'aria-pressed': isActive ? 'true' : 'false',
                onClick: () => {
                  if (getAppLanguage() === lg.id) return;
                  void updateUiPrefs(
                    { language: lg.id },
                    lg.id === 'en' ? 'Language switched to English.' : 'Idioma cambiado a Español.'
                  );
                },
              },
              h(
                'div',
                { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' } },
                h(
                  'div',
                  { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
                  iconSvg('globe', 15),
                  h('strong', { style: { fontSize: '13px', color: 'var(--text-primary)' } }, lg.label)
                ),
                h(
                  'span',
                  { class: isActive ? 'tag tag-emerald' : 'tag', style: { fontSize: '10px' } },
                  isActive ? t('Activo', 'Active') : lg.badge
                )
              ),
              h('span', { style: { fontSize: '11.5px', color: 'var(--text-secondary)', lineHeight: '1.4', textAlign: 'left' } }, lg.desc)
            );
          })
        )
      ),
      h(
        'div',
        {
          style: {
            marginTop: '6px',
            paddingTop: '12px',
            borderTop: '1px solid var(--border-hairline)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            flexWrap: 'wrap',
          },
        },
        h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: '2px', flex: '1', minWidth: '220px' } },
          h('strong', { style: { fontSize: '12.5px', color: 'var(--text-primary)' } }, t('Perfil Cristiano / Practicante (Diezmo 10% e Iglesia)', 'Christian / Faith Profile (10% Tithe & Church)')),
          h('span', { style: { fontSize: '11.5px', color: 'var(--text-secondary)' } }, t('Habilita la pestaña Iglesia, Diezmo (10%) y Ofrendas dentro de Finanzas.', 'Unlocks the dedicated Church, 10% Tithe & Offerings tab inside Finance.'))
        ),
        h(
          'button',
          {
            type: 'button',
            class: `btn btn-sm ${cs.operator?.is_religious ? 'btn-primary' : ''}`,
            'data-settings-religious-toggle': '1',
            'aria-pressed': cs.operator?.is_religious ? 'true' : 'false',
            onClick: async () => {
              const nextRel = !Boolean(cs.operator?.is_religious);
              try {
                await dispatchAction('operator.update', { is_religious: nextRel }, { recordUndo: false });
                showToast(
                  nextRel
                    ? t('Pestaña Iglesia y Diezmo (10%) activada en Finanzas.', 'Church & 10% Tithe tab enabled in Finance.')
                    : t('Pestaña Iglesia ocultada.', 'Church tab hidden.'),
                  'success',
                  1800
                );
                renderSettingsModule(container, tabParams);
              } catch (err) {
                showToast(err?.message || t('No se pudo guardar la preferencia.', 'Could not save preference.'), 'error');
              }
            },
          },
          cs.operator?.is_religious ? t('Activado · Practicante', 'Enabled · Practising') : t('Activar Iglesia y Diezmo', 'Enable Church & Tithe')
        )
      ),
      h(
        'div',
        {
          style: {
            marginTop: '6px',
            paddingTop: '12px',
            borderTop: '1px solid var(--border-hairline)',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          },
        },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' } },
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: '6px' } },
            iconSvg('crest-finance', 14),
            h('span', { class: 'rsb-sec-title', style: { margin: '0' } }, t('Nivel de Finanzas', 'Finance Detail Level'))
          ),
          h(
            'span',
            { class: 'tag' },
            financeLevelOptions.find((l) => l.id === currentFinLevel)?.title || t('Medio', 'Medium')
          )
        ),
        h(
          'div',
          {
            class: 'settings-level-grid',
            style: { display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '8px' },
          },
          ...financeLevelOptions.map((lvl) => {
            const isActive = currentFinLevel === lvl.id;
            return h(
              'button',
              {
                type: 'button',
                class: `settings-level-card settings-mode-card${isActive ? ' active' : ''}`,
                'data-fin-level': lvl.id,
                'aria-pressed': isActive ? 'true' : 'false',
                onClick: async () => {
                  if (isActive) return;
                  try {
                    await dispatchAction(
                      'treasury.config',
                      { experience_level: lvl.id },
                      { recordUndo: false }
                    );
                    showToast(`${t('Nivel de Finanzas', 'Finance Level')}: ${lvl.title} (${lvl.badge}).`, 'success', 1800);
                  } catch (err) {
                    showToast(err.message || t('No se pudo cambiar el nivel de Finanzas.', 'Could not update Finance Level.'), 'error');
                  }
                },
              },
              h(
                'div',
                { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' } },
                h('strong', { style: { fontSize: '12.5px', color: 'var(--text-primary)' } }, lvl.title),
                h('span', { class: isActive ? 'tag tag-emerald' : 'tag', style: { fontSize: '10px' } }, lvl.badge)
              ),
              h(
                'span',
                { style: { fontSize: '11px', color: 'var(--text-secondary)', lineHeight: '1.35', textAlign: 'left' } },
                lvl.desc
              )
            );
          })
        )
      )
    );

    const selCurrency = h(
      'select',
      { class: 'input' },
      ...Object.values(CURRENCY_META).map((c) =>
        h('option', { value: c.code, selected: (reg.currency || 'ARS') === c.code }, getCurrencyLabel(c.code))
      )
    );
    const inSalaryDay = h('input', {
      type: 'number',
      class: 'input mono',
      min: '1',
      max: '31',
      value: String(reg.salary_day || 1),
    });
    const inStreakGoal = h('input', {
      type: 'number',
      class: 'input mono',
      min: '1',
      max: '20',
      value: String(cs.operator?.streak?.daily_goal || reg.daily_streak_goal || 2),
    });

    const saveRegionalConfig = async () => {
      try {
        const currency = selCurrency.value;
        const salaryDay = Math.max(1, Math.min(31, Number.parseInt(inSalaryDay.value, 10) || 1));
        const streakGoal = Math.max(1, Math.min(20, Number.parseInt(inStreakGoal.value, 10) || 2));
        await dispatchAction(
          'settings.update',
          {
            regional: {
              currency,
              salary_day: salaryDay,
              daily_streak_goal: streakGoal,
            },
          },
          { recordUndo: false }
        );
        await dispatchAction(
          'operator.update',
          {
            name: cs.operator?.name || t('Operador', 'Operator'),
            rank: cs.operator?.rank || t('Estratega', 'Strategist'),
            avatar_code: cs.operator?.avatar_code || 'AEGIS-01',
            daily_goal: streakGoal,
          },
          { recordUndo: false }
        );
        showToast(t('Configuración regional y metas guardadas.', 'Regional settings and goals saved.'), 'success', 2200);
      } catch (err) {
        showToast(err.message, 'error');
      }
    };

    const startViewChoices = [
      { id: 'hub', label: 'Hub' },
      { id: 'last', label: t('Último módulo', 'Last module') },
      { id: 'today', label: t('Hoy', 'Today') },
      { id: 'missions', label: t('Mapa de Objetivos', 'Objectives Map') },
      { id: 'treasury', label: t('Finanzas', 'Finance') },
      { id: 'codex-index', label: 'Wiki' },
    ];

    const regionalPanel = h(
      'section',
      { class: 'settings-panel' },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' } },
        h('h2', { class: 'rsb-sec-title', style: { margin: '0' } }, t('Configuración Regional y Metas Diarias', 'Regional Settings & Daily Goals')),
        helpBtn(
          t('Configuración Regional y Arranque', 'Regional & Startup Settings'),
          t(
            'Define tu moneda base, día de cobro, meta diaria de constancia y la pantalla que se abrirá por defecto.',
            'Set your base currency, payday, daily consistency goal, and default landing screen.'
          )
        )
      ),
      h(
        'form',
        {
          style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' },
          onSubmit: async (e) => {
            e.preventDefault();
            await saveRegionalConfig();
          },
        },
        h('label', { class: 'inspector-field', style: { gridColumn: '1 / -1' } }, h('span', { class: 'inspector-label' }, t('Moneda principal', 'Primary currency')), selCurrency),
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, t('Día de cobro mensual', 'Monthly payday')), inSalaryDay),
        h(
          'label',
          { class: 'inspector-field' },
          h(
            'span',
            { class: 'inspector-label' },
            term(
              t('Meta diaria de constancia (objetivos)', 'Daily consistency goal (objectives)'),
              t('Meta diaria de racha (tareas)', 'Daily streak goal (tasks)')
            )
          ),
          inStreakGoal
        ),
        h(
          'div',
          { style: { gridColumn: '1 / -1', display: 'flex', justifyContent: 'flex-end', marginTop: '4px' } },
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-primary btn-sm',
              onClick: () => saveRegionalConfig(),
            },
            iconSvg('save', 12),
            t('Guardar configuración', 'Save configuration')
          )
        )
      ),
      h(
        'div',
        {
          style: {
            marginTop: '6px',
            paddingTop: '12px',
            borderTop: '1px solid var(--border-hairline)',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          },
        },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' } },
          h('span', { class: 'rsb-sec-title', style: { margin: '0' } }, t('Arranque y Seguridad de Acciones', 'Startup & Action Safeguards')),
          h('span', { class: 'tag' }, t('Preferencias', 'Preferences'))
        ),
        h(
          'div',
          { class: 'inspector-field' },
          h('span', { class: 'inspector-label' }, t('Primer día de la semana (Calendario y Timeline)', 'First day of the week (Calendar & Timeline)')),
          h(
            'div',
            { class: 'seg-group', style: { display: 'flex', flexWrap: 'wrap', gap: '6px' } },
            ...[
              { id: 'monday', label: t('Lunes', 'Monday') },
              { id: 'sunday', label: t('Domingo', 'Sunday') },
            ].map((ws) =>
              h(
                'button',
                {
                  type: 'button',
                  class: `seg-btn${(uiPrefs.week_start || 'monday') === ws.id ? ' active' : ''}`,
                  'data-ui-pref-key': 'week_start',
                  'data-ui-pref-val': ws.id,
                  'aria-pressed': (uiPrefs.week_start || 'monday') === ws.id ? 'true' : 'false',
                  onClick: () => {
                    if ((getUiPrefs().week_start || 'monday') === ws.id) return;
                    void updateUiPrefs({ week_start: ws.id }, `${t('Inicio de semana', 'Week starts on')}: ${ws.label}.`);
                  },
                },
                ws.label
              )
            )
          )
        ),
        h(
          'div',
          { class: 'inspector-field' },
          h('span', { class: 'inspector-label' }, t('Formato de día en fijos y vencimientos', 'Day format for recurring & due dates')),
          h(
            'div',
            { class: 'seg-group', style: { display: 'flex', flexWrap: 'wrap', gap: '6px' } },
            ...[
              { id: 'day_of_month', label: t('Día del mes (1–31)', 'Day of month (1–31)') },
              { id: 'weekday', label: t('Día literal (Lunes–Domingo)', 'Literal weekday (Mon–Sun)') },
            ].map((dm) =>
              h(
                'button',
                {
                  type: 'button',
                  class: `seg-btn${(uiPrefs.due_day_mode || 'day_of_month') === dm.id ? ' active' : ''}`,
                  'data-ui-pref-key': 'due_day_mode',
                  'data-ui-pref-val': dm.id,
                  'aria-pressed': (uiPrefs.due_day_mode || 'day_of_month') === dm.id ? 'true' : 'false',
                  onClick: () => {
                    if ((getUiPrefs().due_day_mode || 'day_of_month') === dm.id) return;
                    void updateUiPrefs({ due_day_mode: dm.id }, `${t('Formato de día', 'Day format')}: ${dm.label}.`);
                  },
                },
                dm.label
              )
            )
          ),
          h(
            'span',
            { class: 'sub-hint', style: { marginTop: '4px' } },
            t(
              'Al elegir "Día literal", los formularios de ingresos fijos, gastos fijos y boletas te permiten elegir Lunes, Martes, Miércoles… en lugar del número 1–31.',
              'Choosing "Literal weekday" lets you pick Monday, Tuesday, Wednesday… instead of 1–31 across recurring items and bills.'
            )
          )
        ),
        h(
          'div',
          { class: 'inspector-field' },
          h('span', { class: 'inspector-label' }, t('Pantalla inicial al abrir', 'Initial screen on launch')),
          h(
            'div',
            { class: 'seg-group', style: { display: 'flex', flexWrap: 'wrap', gap: '6px' } },
            ...startViewChoices.map((sv) =>
              h(
                'button',
                {
                  type: 'button',
                  class: `seg-btn${uiPrefs.start_view === sv.id ? ' active' : ''}`,
                  'data-ui-pref-key': 'start_view',
                  'data-ui-pref-val': sv.id,
                  'aria-pressed': uiPrefs.start_view === sv.id ? 'true' : 'false',
                  onClick: () => {
                    if (getUiPrefs().start_view === sv.id) return;
                    void updateUiPrefs({ start_view: sv.id }, `${t('Inicio al abrir', 'Landing view')}: ${sv.label}.`);
                  },
                },
                sv.label
              )
            )
          )
        ),
        h(
          'div',
          { class: 'inspector-field' },
          h('span', { class: 'inspector-label' }, t('Estructura de navegación (Hub Bento compatible con ambas)', 'Navigation layout (Bento Hub adapts to both)')),
          h(
            'div',
            { class: 'seg-group', style: { display: 'flex', flexWrap: 'wrap', gap: '6px' } },
            ...[
              { id: 'bento', label: t('Bento Superior', 'Top Bento') },
              { id: 'standard', label: t('Sidebar Clásica', 'Classic Sidebar') },
            ].map((lt) =>
              h(
                'button',
                {
                  type: 'button',
                  class: `seg-btn${uiPrefs.ui_layout === lt.id ? ' active' : ''}`,
                  'data-settings-layout': lt.id,
                  'aria-pressed': uiPrefs.ui_layout === lt.id ? 'true' : 'false',
                  onClick: () => {
                    if (getUiPrefs().ui_layout === lt.id) return;
                    void stateMod.setUiLayout(lt.id).then(() => {
                      showToast(`${t('Estructura', 'Layout')}: ${lt.label}.`, 'success', 1500);
                      renderSettingsModule(container, tabParams);
                    });
                  },
                },
                lt.label
              )
            )
          )
        ),
        h(
          'div',
          { class: 'inspector-field' },
          h('span', { class: 'inspector-label' }, t('Módulo destacado en el Hub Bento', 'Featured module on the Bento Hub')),
          h(
            'div',
            { class: 'seg-group', style: { display: 'flex', flexWrap: 'wrap', gap: '6px' } },
            ...stateMod.getModuleCatalog().map((mod) =>
              h(
                'button',
                {
                  type: 'button',
                  class: `seg-btn${uiPrefs.hub_primary_module === mod.id ? ' active' : ''}`,
                  'data-settings-primary-planet': mod.id,
                  'aria-pressed': uiPrefs.hub_primary_module === mod.id ? 'true' : 'false',
                  onClick: () => {
                    if (getUiPrefs().hub_primary_module === mod.id) return;
                    void stateMod.setHubPrimaryModule(mod.id).then(() => {
                      showToast(`${t('Módulo principal', 'Primary module')}: ${mod.label}.`, 'success', 1500);
                      renderSettingsModule(container, tabParams);
                    });
                  },
                },
                mod.label
              )
            )
          )
        ),
        h(
          'button',
          {
            type: 'button',
            class: `settings-mode-card${uiPrefs.confirm_deletes ? ' active' : ''}`,
            'data-ui-pref-toggle': 'confirm_deletes',
            'data-ui-on-label': t('Activo', 'Active'),
            'data-ui-off-label': t('Directo', 'Direct'),
            'aria-pressed': uiPrefs.confirm_deletes ? 'true' : 'false',
            onClick: () => {
              const nextVal = !getUiPrefs().confirm_deletes;
              void updateUiPrefs(
                { confirm_deletes: nextVal },
                nextVal
                  ? t('Confirmación antes de eliminar activada.', 'Delete confirmation enabled.')
                  : t('Eliminación directa activada.', 'Direct delete enabled.')
              );
            },
          },
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' } },
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', gap: '7px' } },
              iconSvg('shield', 15),
              h('strong', { style: { fontSize: '12.5px', color: 'var(--text-primary)' } }, t('Confirmar antes de eliminar', 'Confirm before deleting'))
            ),
            h(
              'span',
              { class: uiPrefs.confirm_deletes ? 'tag tag-emerald' : 'tag', 'data-ui-pref-badge': '1', style: { fontSize: '10px' } },
              uiPrefs.confirm_deletes ? t('Activo', 'Active') : t('Directo', 'Direct')
            )
          ),
          h(
            'span',
            { style: { fontSize: '11.5px', color: 'var(--text-secondary)', lineHeight: '1.35', textAlign: 'left' } },
            t(
              'Muestra un diálogo de confirmación previo al borrar elementos o copias locales.',
              'Shows a confirmation dialog before deleting items or local backups.'
            )
          )
        )
      )
    );

    // =====================================================================
    // SECCIÓN 3A: COPIAS DE SEGURIDAD AUTOMÁTICAS ROTATIVAS (7 DÍAS)
    // =====================================================================
    const formatSizeKbMb = (bytes) => {
      const b = Math.max(0, Number(bytes) || 0);
      if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(2)} MB`;
      return `${Math.max(1, Math.round(b / 1024))} KB`;
    };
    const dailyBackupsListEl = h('div', { class: 'daily-backup-list', 'data-daily-backups-list': '1' });
    const dailyCountBadge = h('span', { class: 'tag mono' }, String((store.dailyBackups || []).length));

    const renderDailyBackupsList = () => {
      clear(dailyBackupsListEl);
      const list = Array.isArray(store.dailyBackups) ? store.dailyBackups : [];
      dailyCountBadge.textContent = String(list.length);
      if (list.length === 0) {
        dailyBackupsListEl.appendChild(
          h('div', { class: 'sub-hint', style: { padding: '12px' } }, t('Aún no hay copias diarias registradas.', 'No daily rotating backups yet.'))
        );
        return;
      }
      list.forEach((bk) => {
        const dtStr = String(bk.created_at || '');
        const timePart = dtStr.length >= 16 ? dtStr.slice(11, 16) : '';
        const row = h(
          'div',
          {
            class: 'daily-backup-row',
            'data-daily-backup-folder': bk.folder_name,
          },
          h(
            'div',
            { class: 'daily-backup-meta' },
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
              h('strong', { class: 'vnext-num' }, bk.folder_name),
              bk.is_pre_restore
                ? h('span', { class: 'tag tag-amber' }, t('Punto de seguridad', 'Safety point'))
                : h('span', { class: 'tag tag-cyan' }, t('Diario automático', 'Daily auto'))
            ),
            h(
              'span',
              { class: 'sub-hint vnext-num' },
              `${bk.date_key}${timePart ? ` · ${timePart}` : ''} · ${formatSizeKbMb(bk.size_bytes)} · ${bk.files_count || 0} ${t('archivos', 'files')}`
            )
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'vnext-pill-btn',
              'data-daily-restore-btn': bk.folder_name,
              onClick: async () => {
                const ok = await confirmModal({
                  title: t('Restaurar respaldo automático', 'Restore daily backup'),
                  message: t(
                    `Antes de sobrescribir, Apex creará automáticamente un punto de seguridad "pre_restore" con tus datos actuales. ¿Restaurar "${bk.folder_name}"?`,
                    `Before overwriting, Apex will automatically create a "pre_restore" safety point of your current data. Restore "${bk.folder_name}"?`
                  ),
                  confirmLabel: t('Restaurar ahora', 'Restore now'),
                });
                if (!ok) return;
                try {
                  const res = await dispatchAction('backups.daily.restore', { folder_name: bk.folder_name }, { recordUndo: false });
                  if (Array.isArray(res?.daily_backups)) store.dailyBackups = res.daily_backups;
                  renderDailyBackupsList();
                  showToast(
                    t(`Respaldo "${bk.folder_name}" restaurado (se creó punto pre_restore).`, `Backup "${bk.folder_name}" restored (pre_restore created).`),
                    'success',
                    2800
                  );
                } catch (err) {
                  showToast(err?.message || t('Error al restaurar respaldo.', 'Failed to restore backup.'), 'error');
                }
              },
            },
            t('Restaurar', 'Restore')
          )
        );
        dailyBackupsListEl.appendChild(row);
      });
    };
    renderDailyBackupsList();

    const dailyBackupsPanel = h(
      'section',
      { class: 'rsb-card daily-backups-card', 'data-daily-backups-card': '1', 'data-tour': 'settings.backups' },
      h(
        'div',
        { class: 'daily-backup-head' },
        h(
          'div',
          null,
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
            h('h2', { class: 'rsb-sec-title', style: { margin: '0' } }, t('Copias de seguridad automáticas', 'Automatic Rotating Backups')),
            dailyCountBadge
          ),
          h(
            'p',
            { class: 'sub-hint', style: { margin: '4px 0 0' } },
            t(
              'Apex crea silenciosamente 1 copia diaria en %APPDATA%\\Apex\\backups\\YYYY-MM-DD\\ y conserva los últimos 7 días.',
              'Apex silently saves 1 daily backup in %APPDATA%\\Apex\\backups\\YYYY-MM-DD\\ and retains the last 7 days.'
            )
          )
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'vnext-pill-btn is-accent',
            'data-daily-backup-create-btn': '1',
            onClick: async () => {
              try {
                const res = await dispatchAction('backups.daily.create', {}, { recordUndo: false });
                if (Array.isArray(res?.daily_backups)) store.dailyBackups = res.daily_backups;
                renderDailyBackupsList();
                showToast(t('Respaldo automático actualizado.', 'Daily backup updated.'), 'success', 2200);
              } catch (err) {
                showToast(err?.message || t('No se pudo crear el respaldo.', 'Failed to create backup.'), 'error');
              }
            },
          },
          t('Crear respaldo ahora', 'Create backup now')
        )
      ),
      dailyBackupsListEl
    );

    // =====================================================================
    // SECCIÓN 3: COPIAS DE SEGURIDAD LOCALES (sin salto de scroll)
    // =====================================================================
    const validFilenames = new Set(backupsList.map((b) => b.filename));
    for (const fname of [..._selectedBackups]) {
      if (!validFilenames.has(fname)) {
        _selectedBackups.delete(fname);
      }
    }

    const backupsCountTitle = h(
      'h2',
      { class: 'rsb-sec-title', style: { margin: '0' } },
      `${t('Copias de seguridad locales', 'Local Backups')} (${backupsList.length})`
    );

    const selectAllBtn = h('button', {
      type: 'button',
      class: 'btn btn-sm btn-soft',
    });

    const deleteBatchBtn = h('button', {
      type: 'button',
      class: 'btn btn-sm btn-danger',
    });

    const backupsListContainer = h('div', {
      class: 'backup-list-box',
      'data-preserve-scroll': 'true',
      style: {
        maxHeight: '320px',
        overflowY: 'auto',
        background: 'var(--bg-sidebar)',
        border: '1px solid var(--border-subtle)',
        borderRadius: '8px',
      },
    });

    function updateBatchButtons() {
      const currentList = store.backups || [];
      const total = currentList.length;
      const selectedCount = [..._selectedBackups].filter((f) => currentList.some((b) => b.filename === f)).length;
      const allSelected = total > 0 && selectedCount === total;

      backupsCountTitle.textContent = `${t('Copias de seguridad locales', 'Local Backups')} (${total})`;
      selectAllBtn.disabled = total === 0;
      selectAllBtn.textContent = allSelected ? t('Deseleccionar todos', 'Deselect all') : t('Seleccionar todos', 'Select all');

      clear(deleteBatchBtn);
      deleteBatchBtn.disabled = selectedCount === 0;
      deleteBatchBtn.append(iconSvg('trash', 12), `${t('Eliminar seleccionados', 'Delete selected')} (${selectedCount})`);
    }

    function renderBackupRows() {
      withPreservedScroll(backupsListContainer, () => {
        clear(backupsListContainer);
        const currentList = store.backups || [];
        if (currentList.length === 0) {
          backupsListContainer.appendChild(
            h('div', { style: { padding: '14px', color: 'var(--text-muted)' } }, t('Aún no hay copias registradas.', 'No backups recorded yet.'))
          );
          updateBatchButtons();
          return;
        }

        for (const bk of currentList) {
          const isChecked = _selectedBackups.has(bk.filename);
          const cb = h('input', {
            type: 'checkbox',
            class: 'backup-select-checkbox',
            checked: isChecked,
            'aria-label': `${t('Seleccionar', 'Select')} ${bk.filename}`,
          });

          const row = h(
            'div',
            {
              class: `backup-item-row backup-row-check${isChecked ? ' is-selected' : ''}`,
              style: { justifyContent: 'space-between' },
            },
            h(
              'label',
              {
                style: {
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  minWidth: '0',
                  flex: '1',
                  cursor: 'pointer',
                },
              },
              cb,
              h(
                'div',
                { style: { minWidth: '0', flex: '1' } },
                h(
                  'div',
                  {
                    style: {
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      minWidth: '0',
                    },
                  },
                  h(
                    'span',
                    {
                      style: {
                        fontSize: '12px',
                        fontWeight: '600',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      },
                    },
                    bk.label || bk.filename
                  ),
                  h(
                    'span',
                    {
                      style: {
                        fontSize: '10px',
                        fontWeight: '600',
                        padding: '1px 6px',
                        borderRadius: '999px',
                        background:
                          bk.kind === 'named'
                            ? 'rgba(56,189,248,0.16)'
                            : 'rgba(148,163,184,0.14)',
                        color: bk.kind === 'named' ? '#7dd3fc' : 'var(--text-muted)',
                        border:
                          bk.kind === 'named'
                            ? '1px solid rgba(56,189,248,0.35)'
                            : '1px solid var(--border-soft)',
                        whiteSpace: 'nowrap',
                      },
                    },
                    bk.kind === 'named' ? 'Con nombre · Protegida' : 'Automática (máx. 5)'
                  )
                ),
                h(
                  'div',
                  { style: { fontSize: '11px', color: 'var(--text-muted)' } },
                  `${bk.filename} · ${bk.size_kb} KB · ${bk.created_at}`
                )
              )
            ),
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', gap: '6px', flexShrink: '0' } },
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-sm btn-soft',
                  onClick: async () => {
                    const ok = await confirmModal({
                      title: t('Restaurar copia de seguridad', 'Restore backup'),
                      message: t(
                        `Se guardará un respaldo preventivo del estado actual antes de restaurar "${bk.filename}". ¿Continuar?`,
                        `A safety backup of the current state will be saved before restoring "${bk.filename}". Continue?`
                      ),
                      confirmLabel: t('Restaurar', 'Restore'),
                    });
                    if (!ok) return;
                    try {
                      await dispatchAction('backup.restore', { filename: bk.filename }, { recordUndo: false });
                      showToast(t('Copia de seguridad restaurada.', 'Backup restored.'), 'success');
                    } catch (err) {
                      showToast(err.message, 'error');
                    }
                  },
                },
                t('Restaurar', 'Restore')
              ),
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-sm btn-danger',
                  title: t('Eliminar copia del disco', 'Delete backup from disk'),
                  onClick: async () => {
                    if (shouldConfirmDeletes()) {
                      const ok = await confirmModal({
                        title: t('Eliminar copia de seguridad', 'Delete backup'),
                        message: t(
                          `¿Eliminar permanentemente "${bk.filename}" del disco local?`,
                          `Permanently delete "${bk.filename}" from local disk?`
                        ),
                        confirmLabel: t('Eliminar', 'Delete'),
                        danger: true,
                      });
                      if (!ok) return;
                    }
                    try {
                      setSaveStatus('GUARDANDO…');
                      const res = await callDeleteBackup(bk.filename);
                      if (res.backups) store.backups = res.backups;
                      _selectedBackups.delete(bk.filename);
                      setSaveStatus('GUARDADO');
                      renderBackupRows();
                      bus.emit('state.updated', { action: 'backup.delete', result: res });
                      showToast(t('Copia eliminada.', 'Backup deleted.'), 'info', 2000);
                    } catch (err) {
                      setSaveStatus('ERROR');
                      showToast(err.message, 'error');
                    }
                  },
                },
                iconSvg('trash', 12),
                t('Eliminar', 'Delete')
              )
            )
          );

          cb.addEventListener('change', () => {
            if (cb.checked) {
              _selectedBackups.add(bk.filename);
            } else {
              _selectedBackups.delete(bk.filename);
            }
            row.classList.toggle('is-selected', cb.checked);
            updateBatchButtons();
          });

          backupsListContainer.appendChild(row);
        }
        updateBatchButtons();
      });
    }

    selectAllBtn.addEventListener('click', () => {
      const currentList = store.backups || [];
      if (currentList.length === 0) return;
      const allSelected = currentList.every((b) => _selectedBackups.has(b.filename));
      if (allSelected) {
        _selectedBackups.clear();
      } else {
        for (const b of currentList) {
          _selectedBackups.add(b.filename);
        }
      }
      const rows = backupsListContainer.querySelectorAll('.backup-item-row');
      rows.forEach((rowEl, idx) => {
        const bk = currentList[idx];
        const checked = bk ? _selectedBackups.has(bk.filename) : false;
        const cbEl = rowEl.querySelector('.backup-select-checkbox');
        if (cbEl) cbEl.checked = checked;
        rowEl.classList.toggle('is-selected', checked);
      });
      updateBatchButtons();
    });

    deleteBatchBtn.addEventListener('click', async () => {
      const currentList = store.backups || [];
      const selectedFiles = currentList
        .map((b) => b.filename)
        .filter((f) => _selectedBackups.has(f));
      if (selectedFiles.length === 0) return;

      if (shouldConfirmDeletes()) {
        const ok = await confirmModal({
          title: t('Eliminar copias seleccionadas', 'Delete selected backups'),
          message: t(
            `¿Eliminar permanentemente ${selectedFiles.length} ${selectedFiles.length === 1 ? 'copia' : 'copias'} de seguridad del disco local?`,
            `Permanently delete ${selectedFiles.length} ${selectedFiles.length === 1 ? 'backup' : 'backups'} from local disk?`
          ),
          confirmLabel: `${t('Eliminar', 'Delete')} (${selectedFiles.length})`,
          danger: true,
        });
        if (!ok) return;
      }

      try {
        setSaveStatus('GUARDANDO…');
        const res = await callDeleteBackupsBatch(selectedFiles);
        if (res.backups) store.backups = res.backups;
        _selectedBackups.clear();
        setSaveStatus('GUARDADO');
        renderBackupRows();
        bus.emit('state.updated', { action: 'backup.delete_batch', result: res });
        const removedCount =
          typeof res.deleted === 'number'
            ? res.deleted
            : typeof res.removed === 'number'
              ? res.removed
              : selectedFiles.length;
        showToast(
          t(`${removedCount} copia(s) eliminada(s).`, `${removedCount} backup(s) deleted.`),
          'success',
          2200
        );
      } catch (err) {
        setSaveStatus('ERROR');
        showToast(err.message || t('No se pudieron eliminar las copias seleccionadas.', 'Could not delete selected backups.'), 'error');
      }
    });

    renderBackupRows();

    const inBackupName = h('input', {
      type: 'text',
      class: 'input input-sm',
      maxlength: '64',
      placeholder: t('Nombre para copia protegida (ej. Antes de migrar)…', 'Name for protected backup (e.g. Before migrate)…'),
      'aria-label': t('Nombre de la copia protegida', 'Protected backup name'),
    });

    const createBackupAction = async (namedOnly = false) => {
      const label = inBackupName.value.trim();
      if (namedOnly && !label) {
        showToast(t('Escribí un nombre para proteger esta copia.', 'Enter a name to protect this backup.'), 'info', 2200);
        inBackupName.focus();
        return;
      }
      try {
        await dispatchAction('backup.create', label ? { name: label } : {}, { recordUndo: false });
        if (label) inBackupName.value = '';
        showToast(
          label
            ? t(`Copia protegida "${label}" creada.`, `Protected backup "${label}" created.`)
            : t('Copia automática creada (se conservan las 5 más recientes).', 'Auto backup created (keeps latest 5).'),
          'success',
          2200
        );
      } catch (err) {
        showToast(err.message, 'error');
      }
    };

    const backupsPanel = h(
      'section',
      { class: 'settings-panel' },
      h(
        'div',
        { style: { display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '8px' } },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '6px' } },
          backupsCountTitle,
          helpBtn(
            t('Copias de seguridad locales', 'Local Backups'),
            t(
              'Instantáneas locales guardadas en tu equipo. Las copias automáticas se rotan automáticamente para no superar 5 en disco; las copias con nombre se guardan hasta que tú las borres.',
              'Local snapshots stored on your machine. Automatic backups rotate to at most 5 files; named backups stay protected until manually deleted.'
            ),
            [
              t('Máximo 5 automáticas: cada nueva copia automática reemplaza a la más antigua si ya hay 5.', 'Max 5 automatic: newest auto backup rotates oldest past 5.'),
              t('Copias con nombre: escribe un nombre arriba para proteger puntos clave sin límite.', 'Named backups: enter a name to preserve milestones indefinitely.'),
              t('Al restaurar se guarda antes un punto preventivo de seguridad.', 'Restoring automatically creates a safety backup first.'),
            ]
          )
        ),
        h(
          'div',
          { style: { display: 'flex', flexWrap: 'wrap', gap: '6px' } },
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-sm btn-soft',
              title: t('Eliminar backups automáticos antiguos dejando solo los 5 más recientes', 'Remove old automatic backups keeping only the 5 most recent'),
              onClick: async () => {
                try {
                  setSaveStatus('GUARDANDO…');
                  const res = await callPruneBackups(5);
                  if (res.backups) store.backups = res.backups;
                  setSaveStatus('GUARDADO');
                  renderBackupRows();
                  bus.emit('state.updated', { action: 'backup.prune', result: res });
                  showToast(
                    t(`Limpieza completada (${res.removed || 0} copias automáticas antiguas eliminadas; las copias con nombre no se tocan).`, `Cleanup complete (${res.removed || 0} old auto backups removed; named backups remain safe).`),
                    'success',
                    2400
                  );
                } catch (err) {
                  setSaveStatus('ERROR');
                  showToast(err.message, 'error');
                }
              },
            },
            iconSvg('refresh', 12),
            t('Limpiar automáticas (máx. 5)', 'Prune auto (max 5)')
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-sm btn-soft',
              onClick: () => createBackupAction(false),
            },
            iconSvg('save', 12),
            t('Copia rápida', 'Quick backup')
          )
        )
      ),
      h(
        'div',
        { class: 'backup-named-create-bar' },
        inBackupName,
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-sm btn-primary',
            onClick: () => createBackupAction(true),
          },
          iconSvg('save', 12),
          t('Crear copia con nombre', 'Save named backup')
        )
      ),
      h(
        'div',
        {
          class: 'backup-batch-toolbar',
          style: {
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
          },
        },
        selectAllBtn,
        deleteBatchBtn
      ),
      backupsListContainer
    );

    // =====================================================================
    // SECCIÓN 4: SISTEMA Y DATOS (Portabilidad JSON/CSV + Privacidad)
    // =====================================================================
    const fileImportInput = h('input', {
      type: 'file',
      accept: '.json',
      style: { display: 'none' },
      onChange: async (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        try {
          const text = await file.text();
          const parsed = JSON.parse(text);
          const snapCmd = parsed.command_state || parsed;
          if (!snapCmd || !snapCmd.operator || !snapCmd.treasury) {
            throw new Error(t('El archivo no contiene un estado válido de Apex.', 'The file does not contain a valid Apex state.'));
          }
          const ok = await confirmModal({
            title: t('Importar respaldo completo', 'Import full backup'),
            message: t(
              `Se restaurará el estado desde "${file.name}". ¿Deseas continuar?`,
              `State will be restored from "${file.name}". Do you want to continue?`
            ),
            confirmLabel: t('Importar estado', 'Import state'),
          });
          if (!ok) return;
          await dispatchAction(
            'state.restore_snapshot',
            {
              command_state: snapCmd,
              active_codex: parsed.active_codex || null,
            },
            { recordUndo: false }
          );
          showToast(t('Respaldo importado y aplicado correctamente.', 'Backup imported and applied successfully.'), 'success');
        } catch (err) {
          showToast(err.message || t('Archivo de respaldo inválido.', 'Invalid backup file.'), 'error');
        } finally {
          fileImportInput.value = '';
        }
      },
    });

    const portabilityPanel = h(
      'section',
      { class: 'settings-panel' },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' } },
        h('h2', { class: 'rsb-sec-title', style: { margin: '0' } }, t('Exportar e Importar Datos', 'Export & Import Data')),
        helpBtn(
          t('Portabilidad de Datos', 'Data Portability'),
          t(
            'Exporta movimientos de Tesorería en CSV o guarda e importa copias JSON completas de todo tu workspace.',
            'Export Treasury transactions as CSV or save and import full JSON snapshots of your entire workspace.'
          )
        )
      ),
      h(
        'span',
        { style: { fontSize: '12px', color: 'var(--text-secondary)', lineHeight: '1.4' } },
        t(
          'Descarga tus movimientos financieros en CSV o resguarda el estado completo de tu espacio de trabajo en JSON.',
          'Download your financial movements as CSV or back up your complete workspace state as JSON.'
        )
      ),
      h(
        'div',
        { style: { display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '4px' } },
        h(
          'button',
          { type: 'button', class: 'btn btn-sm btn-soft', onClick: () => exportTreasuryCsv() },
          iconSvg('download', 12),
          t('Exportar .csv Finanzas', 'Export Finance .csv')
        ),
        h(
          'button',
          { type: 'button', class: 'btn btn-sm btn-soft', onClick: () => exportFullStateBackupJson() },
          iconSvg('save', 12),
          t('Exportar Backup JSON', 'Export JSON Backup')
        ),
        h(
          'button',
          { type: 'button', class: 'btn btn-sm btn-soft', onClick: () => fileImportInput.click() },
          iconSvg('upload', 12),
          t('Importar Backup JSON', 'Import JSON Backup')
        ),
        fileImportInput
      )
    );

    const encState =
      store.config?.encryption && store.config.encryption.enabled
        ? t('Activo', 'Active')
        : t('Inactivo (JSON atómico local)', 'Inactive (local atomic JSON)');
    const securityPanel = h(
      'section',
      { class: 'settings-panel' },
      h('h2', { class: 'rsb-sec-title', style: { margin: '0' } }, t('Privacidad y Almacenamiento Local', 'Privacy & Local Storage')),
      h(
        'table',
        { class: 'infobox-table' },
        h(
          'tbody',
          null,
          h('tr', null, h('td', null, t('Red', 'Network')), h('td', null, h('span', { class: 'tag tag-emerald' }, t('100% Offline local', '100% Local Offline')))),
          h('tr', null, h('td', null, t('Telemetría', 'Telemetry')), h('td', null, t('Desactivada (cero conexiones)', 'Disabled (zero connections)'))),
          h('tr', null, h('td', null, t('Escritura', 'Storage Write')), h('td', null, h('span', { class: 'code-pill' }, '*.tmp + fsync + replace'))),
          h('tr', null, h('td', null, t('Esquema', 'Schema')), h('td', null, h('span', { class: 'code-pill' }, `v${cs.schema_version || 2}`))),
          h('tr', null, h('td', null, t('Cifrado', 'Encryption')), h('td', null, encState)),
          h(
            'tr',
            null,
            h('td', null, t('Motor Gráfico', 'Graphics Engine')),
            h(
              'td',
              null,
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-ghost btn-sm',
                  'data-jump-performance': '1',
                  onClick: () => {
                    _activeSettingsSection = 'performance';
                    if (tabParams && typeof tabParams === 'object') tabParams.section = 'performance';
                    renderSettingsModule(container, tabParams);
                  },
                },
                t('Configurar en Rendimiento →', 'Configure in Performance →')
              )
            )
          )
        )
      ),
      ProGate('encrypted_vault', () => h('div', { class: 'tag tag-cyan' }, t('Bóveda cifrada activa', 'Encrypted vault active'))),
      ProGate('cloud_sync', () => h('div', { class: 'tag tag-cyan' }, t('Sincronización activa', 'Cloud sync active')))
    );

    const formatStorageBytes = (bytes) => {
      const b = Math.max(0, Number(bytes) || 0);
      if (b < 1024) return `${b} B`;
      if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
      return `${(b / (1024 * 1024)).toFixed(2)} MB`;
    };

    const cacheStatsHost = h(
      'div',
      {
        style: {
          display: 'grid',
          gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
          gap: '8px',
        },
      },
      h('span', { class: 'sub-hint' }, t('Calculando espacio local…', 'Calculating local storage…'))
    );

    const renderCacheStats = (st) => {
      clear(cacheStatsHost);
      const safe = st || {};
      const items = [
        { label: t('Datos y Wiki', 'Data & Wiki'), val: formatStorageBytes(safe.data_bytes), sub: t('Proyectos y estado', 'Projects & state') },
        { label: t('Multimedia', 'Media'), val: formatStorageBytes(safe.media_bytes), sub: `${safe.media_count || 0} ${t('archivos', 'files')}` },
        { label: t('Respaldos', 'Backups'), val: formatStorageBytes(safe.backups_bytes), sub: `${safe.backup_count || 0} ${t('copias', 'backups')}` },
        { label: t('Caché Temp.', 'Temp Cache'), val: formatStorageBytes(safe.cache_bytes), sub: `Total ${formatStorageBytes(safe.total_bytes)}` },
      ];
      items.forEach((it) => {
        cacheStatsHost.appendChild(
          h(
            'div',
            {
              style: {
                padding: '10px 12px',
                borderRadius: '10px',
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border-hairline)',
                display: 'flex',
                flexDirection: 'column',
                gap: '3px',
              },
            },
            h('span', { style: { fontSize: '11px', color: 'var(--text-muted)', fontWeight: '600' } }, it.label),
            h('strong', { class: 'mono', style: { fontSize: '15px', color: 'var(--text-primary)' } }, it.val),
            h('span', { style: { fontSize: '10.5px', color: 'var(--text-secondary)' } }, it.sub)
          )
        );
      });
    };

    const refreshCachePanel = async () => {
      try {
        const stats = await callGetCacheStats();
        if (cacheStatsHost.isConnected) renderCacheStats(stats);
      } catch (_) {
        if (cacheStatsHost.isConnected) renderCacheStats({});
      }
    };

    const cachePanel = h(
      'section',
      { class: 'settings-panel' },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' } },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '6px' } },
          h('h2', { class: 'rsb-sec-title', style: { margin: '0' } }, t('Gestión de Caché y Espacio', 'Cache & Storage Management')),
          helpBtn(
            t('Caché y almacenamiento local', 'Local Cache & Storage'),
            t(
              'Muestra el espacio en disco usado por tus proyectos, multimedia, copias locales y temporales.',
              'Shows disk usage for your projects, media files, local backups, and temporary cache.'
            )
          )
        ),
        h(
          'div',
          { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-sm btn-soft',
              onClick: async () => {
                try {
                  const res = await callClearAppCache({ clear_market_cache: true, clear_tmp: true, clear_web_cache: true, prune_backups: false });
                  renderCacheStats(res.stats);
                  showToast(
                    t(`Caché temporal liberada (${formatStorageBytes(res.freed_bytes)}).`, `Temporary cache cleared (${formatStorageBytes(res.freed_bytes)}).`),
                    'success',
                    2200
                  );
                } catch (err) {
                  showToast(err.message || t('No se pudo limpiar la caché.', 'Could not clear cache.'), 'error');
                }
              },
            },
            iconSvg('trash', 12),
            t('Limpiar caché temporal', 'Clear temporary cache')
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-sm btn-primary',
              onClick: async () => {
                try {
                  const pruneRes = await callPruneBackups(5);
                  if (pruneRes?.backups) store.backups = pruneRes.backups;
                  const res = await callClearAppCache({ clear_market_cache: true, clear_tmp: true, clear_web_cache: true, prune_backups: false });
                  renderCacheStats(res.stats);
                  renderBackupRows();
                  showToast(
                    t(
                      `Espacio optimizado (${formatStorageBytes(res.freed_bytes)} de caché y ${pruneRes?.removed || 0} copias antiguas liberadas).`,
                      `Storage optimized (${formatStorageBytes(res.freed_bytes)} cache cleared and ${pruneRes?.removed || 0} old backups pruned).`
                    ),
                    'success',
                    2600
                  );
                } catch (err) {
                  showToast(err.message || t('No se pudo optimizar el almacenamiento.', 'Could not optimize storage.'), 'error');
                }
              },
            },
            iconSvg('refresh', 12),
            t('Optimizar todo (dejar 5 copias)', 'Optimize all (keep 5 backups)')
          )
        )
      ),
      cacheStatsHost
    );

    if (['backups', 'system', 'modules_data', 'system_perf'].includes(_activeSettingsSection)) {
      queueMicrotask(() => refreshCachePanel());
    }

    // =====================================================================
    // SECCIÓN STRATA STUDIO (Preferencias unificadas del editor)
    // =====================================================================
    const readStrataLs = (key, fallback) => {
      try {
        const val = window.localStorage.getItem(key);
        return val === null ? fallback : val;
      } catch {
        return fallback;
      }
    };
    const writeStrataLs = (key, val) => {
      try {
        window.localStorage.setItem(key, String(val));
      } catch {
        // Silencioso en modos restringidos
      }
    };

    const currentStrataCfg = (store.config && store.config.strata_prefs) || {};
    const lsUiMode = readStrataLs('aegis_strata_ui_mode', 'atelier');
    const strataPrefs = normalizeStrataPrefs(
      {
        ...currentStrataCfg,
        uiMode: ['atelier', 'bento', 'ribbon'].includes(currentStrataCfg.uiMode)
          ? currentStrataCfg.uiMode
          : ['atelier', 'bento', 'ribbon'].includes(lsUiMode)
            ? lsUiMode
            : 'atelier',
        paperMode: ['theme', 'light'].includes(currentStrataCfg.paperMode)
          ? currentStrataCfg.paperMode
          : readStrataLs('aegis_strata_paper_mode', 'theme') === 'light'
            ? 'light'
            : 'theme',
        liveSpell:
          typeof currentStrataCfg.liveSpell === 'boolean'
            ? currentStrataCfg.liveSpell
            : readStrataLs('aegis_strata_spell_live', 'true') !== 'false',
        paperFont:
          typeof currentStrataCfg.paperFont === 'string' && currentStrataCfg.paperFont
            ? currentStrataCfg.paperFont
            : readStrataLs('aegis_strata_paper_font', 'Georgia'),
        lineHeight:
          typeof currentStrataCfg.lineHeight === 'string' && currentStrataCfg.lineHeight
            ? currentStrataCfg.lineHeight
            : readStrataLs('aegis_strata_line_height', '1.8'),
        language: ['es', 'en'].includes(currentStrataCfg.language)
          ? currentStrataCfg.language
          : readStrataLs('strata_language', getAppLanguage()) === 'en'
            ? 'en'
            : 'es',
      },
      getAppLanguage()
    );

    const updateStrataPrefs = async (patch, toastMsg) => {
      const latestBase = normalizeStrataPrefs(store.config?.strata_prefs || strataPrefs, getAppLanguage());
      const nextPrefs = normalizeStrataPrefs({ ...latestBase, ...patch }, getAppLanguage());
      writeStrataLs('aegis_strata_ui_mode', nextPrefs.uiMode);
      writeStrataLs('aegis_strata_paper_mode', nextPrefs.paperMode);
      writeStrataLs('aegis_strata_spell_live', nextPrefs.liveSpell ? 'true' : 'false');
      writeStrataLs('aegis_strata_paper_font', nextPrefs.paperFont);
      writeStrataLs('aegis_strata_line_height', nextPrefs.lineHeight);
      writeStrataLs('strata_language', nextPrefs.language);
      if (store.config && typeof store.config === 'object') {
        store.config = { ...store.config, strata_prefs: nextPrefs };
      }
      _settingsFoldOpenState.strata_options = true;
      try {
        await dispatchAction('settings.update', { strata_prefs: nextPrefs }, { recordUndo: false });
        if (typeof window.__aegisApplyStrataPrefs === 'function') {
          window.__aegisApplyStrataPrefs(nextPrefs);
        }
        renderSettingsModule(container, { ...tabParams, section: 'strata', openStrata: true });
        if (toastMsg) showToast(toastMsg, 'success', 1700);
      } catch (err) {
        showToast(err.message || t('No se pudieron guardar las preferencias de Strata.', 'Could not save Strata preferences.'), 'error');
      }
    };

    const strataWorkspaceModes = [
      {
        id: 'atelier',
        title: 'Atelier',
        icon: 'sparkle',
        badge: t('Compacto', 'Compact'),
        desc: t('Isla superior con barra contextual ligera.', 'Floating top island with a lightweight contextual bar.'),
      },
      {
        id: 'bento',
        title: 'Bento',
        icon: 'grid',
        badge: t('Modular', 'Modular'),
        desc: t('Módulos simétricos en fila equilibrada.', 'Symmetric modules in a balanced top row.'),
      },
      {
        id: 'ribbon',
        title: t('Cinta', 'Ribbon'),
        icon: 'sliders',
        badge: t('Clásico', 'Classic'),
        desc: t('Herramientas visibles en banda superior.', 'Always-visible tools across a classic top ribbon.'),
      },
    ];

    const strataPaperModes = [
      {
        id: 'theme',
        title: t('Adaptado al Tema', 'Theme-Matched'),
        icon: 'palette',
        badge: t('Sincronizado', 'Synced'),
        desc: t('La hoja adopta la paleta activa de Apex.', 'Document page adapts to the active Apex theme palette.'),
      },
      {
        id: 'light',
        title: t('Papel Claro', 'Light Paper'),
        icon: 'sun',
        badge: t('Editorial', 'Editorial'),
        desc: t('Hoja clara clásica de alto contraste.', 'Classic high-contrast light editorial page.'),
      },
    ];

    const strataLayoutPanel = h(
      'section',
      { class: 'settings-panel', id: 'settings-strata-layout-panel' },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' } },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
          iconSvg('crest-strata', 16),
          h('h2', { class: 'rsb-sec-title', style: { margin: '0' } }, t('Espacio y Papel en Strata', 'Strata Workspace & Paper')),
          helpBtn(
            t('Diseño y hoja en Strata Studio', 'Strata Studio Layout & Paper'),
            t(
              'Personaliza la barra superior del editor Strata y si la hoja sigue tu tema oscuro/claro o mantiene papel blanco editorial.',
              'Customize the Strata editor top bar layout and whether the page matches your theme or stays crisp light paper.'
            )
          )
        ),
        h('span', { class: 'tag tag-cyan' }, strataPrefs.uiMode.toUpperCase())
      ),
      h(
        'div',
        { class: 'settings-mode-grid' },
        ...strataWorkspaceModes.map((opt) => {
          const isActive = strataPrefs.uiMode === opt.id;
          return h(
            'button',
            {
              type: 'button',
              class: `settings-mode-card${isActive ? ' active' : ''}`,
              'aria-pressed': isActive ? 'true' : 'false',
              onClick: () => !isActive && updateStrataPrefs({ uiMode: opt.id }, `${t('Modo Strata', 'Strata layout')}: ${opt.title}`),
            },
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' } },
              h(
                'div',
                { style: { display: 'flex', alignItems: 'center', gap: '7px' } },
                iconSvg(opt.icon, 15),
                h('strong', { style: { fontSize: '12.5px', color: 'var(--text-primary)' } }, opt.title)
              ),
              h('span', { class: isActive ? 'tag tag-emerald' : 'tag', style: { fontSize: '10px' } }, isActive ? t('Activo', 'Active') : opt.badge)
            ),
            h('span', { style: { fontSize: '11.5px', color: 'var(--text-secondary)', lineHeight: '1.35', textAlign: 'left' } }, opt.desc)
          );
        })
      ),
      h(
        'div',
        { class: 'settings-mode-grid', style: { marginTop: '10px' } },
        ...strataPaperModes.map((opt) => {
          const isActive = strataPrefs.paperMode === opt.id;
          return h(
            'button',
            {
              type: 'button',
              class: `settings-mode-card${isActive ? ' active' : ''}`,
              'aria-pressed': isActive ? 'true' : 'false',
              onClick: () => !isActive && updateStrataPrefs({ paperMode: opt.id }, `${t('Hoja Strata', 'Strata paper')}: ${opt.title}`),
            },
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' } },
              h(
                'div',
                { style: { display: 'flex', alignItems: 'center', gap: '7px' } },
                iconSvg(opt.icon, 15),
                h('strong', { style: { fontSize: '12.5px', color: 'var(--text-primary)' } }, opt.title)
              ),
              h('span', { class: isActive ? 'tag tag-emerald' : 'tag', style: { fontSize: '10px' } }, isActive ? t('Activo', 'Active') : opt.badge)
            ),
            h('span', { style: { fontSize: '11.5px', color: 'var(--text-secondary)', lineHeight: '1.35', textAlign: 'left' } }, opt.desc)
          );
        })
      )
    );

    const fontChoices = [
      { id: 'Georgia', label: 'Georgia' },
      { id: 'Inter', label: 'Inter' },
      { id: 'Palatino Linotype', label: 'Palatino' },
      { id: 'JetBrains Mono', label: 'Mono' },
    ];
    const lineHeightChoices = ['1.5', '1.65', '1.8', '2.0'];
    const langChoices = [
      { id: 'es', label: 'Español', icon: 'globe' },
      { id: 'en', label: 'English', icon: 'globe' },
    ];

    const strataEditorPanel = h(
      'section',
      { class: 'settings-panel', id: 'settings-strata-editor-panel' },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' } },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
          iconSvg('feather', 16),
          h('h2', { class: 'rsb-sec-title', style: { margin: '0' } }, t('Tipografía, Corrector e Idioma', 'Typography, Spellcheck & Language'))
        ),
        h('span', { class: 'tag' }, t('Sincronización en vivo', 'Live sync'))
      ),
      h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
        h(
          'div',
          { class: 'inspector-field' },
          h(
            'span',
            { class: 'inspector-label', style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
            iconSvg('book', 13),
            t('Fuente del manuscrito', 'Manuscript font')
          ),
          h(
            'div',
            { class: 'seg-group', style: { display: 'flex', flexWrap: 'wrap', gap: '6px' } },
            ...fontChoices.map((f) =>
              h(
                'button',
                {
                  type: 'button',
                  class: `seg-btn${strataPrefs.paperFont === f.id ? ' active' : ''}`,
                  onClick: () =>
                    strataPrefs.paperFont !== f.id &&
                    updateStrataPrefs({ paperFont: f.id }, `${t('Tipografía Strata', 'Strata font')}: ${f.label}`),
                },
                f.label
              )
            )
          )
        ),
        h(
          'div',
          { class: 'inspector-field' },
          h(
            'span',
            { class: 'inspector-label', style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
            iconSvg('sliders', 13),
            t('Interlineado', 'Line height')
          ),
          h(
            'div',
            { class: 'seg-group', style: { display: 'flex', flexWrap: 'wrap', gap: '6px' } },
            ...lineHeightChoices.map((lh) =>
              h(
                'button',
                {
                  type: 'button',
                  class: `seg-btn${strataPrefs.lineHeight === lh ? ' active' : ''}`,
                  onClick: () =>
                    strataPrefs.lineHeight !== lh &&
                    updateStrataPrefs({ lineHeight: lh }, `${t('Interlineado Strata', 'Strata line height')}: ${lh}`),
                },
                lh
              )
            )
          )
        ),
        h(
          'div',
          { class: 'settings-mode-grid' },
          h(
            'button',
            {
              type: 'button',
              class: `settings-mode-card${strataPrefs.liveSpell ? ' active' : ''}`,
              'aria-pressed': strataPrefs.liveSpell ? 'true' : 'false',
              onClick: () =>
                updateStrataPrefs(
                  { liveSpell: !strataPrefs.liveSpell },
                  strataPrefs.liveSpell
                    ? t('Corrector en vivo desactivado', 'Live spellcheck disabled')
                    : t('Corrector en vivo activado', 'Live spellcheck enabled')
                ),
            },
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' } },
              h(
                'div',
                { style: { display: 'flex', alignItems: 'center', gap: '7px' } },
                iconSvg('check-circle', 15),
                h('strong', { style: { fontSize: '12.5px', color: 'var(--text-primary)' } }, t('Corrector Ortográfico', 'Spellchecker'))
              ),
              h(
                'span',
                { class: strataPrefs.liveSpell ? 'tag tag-emerald' : 'tag', style: { fontSize: '10px' } },
                strataPrefs.liveSpell ? t('Activo', 'Active') : t('Inactivo', 'Inactive')
              )
            ),
            h(
              'span',
              { style: { fontSize: '11.5px', color: 'var(--text-secondary)', textAlign: 'left' } },
              t('Subrayado y sugerencias rápidas dentro del editor.', 'Underline highlights and quick suggestions inside the editor.')
            )
          ),
          ...langChoices.map((lg) => {
            const isActive = strataPrefs.language === lg.id;
            return h(
              'button',
              {
                type: 'button',
                class: `settings-mode-card${isActive ? ' active' : ''}`,
                'aria-pressed': isActive ? 'true' : 'false',
                onClick: () => !isActive && updateStrataPrefs({ language: lg.id }, `${t('Idioma Strata', 'Strata language')}: ${lg.label}`),
              },
              h(
                'div',
                { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' } },
                h(
                  'div',
                  { style: { display: 'flex', alignItems: 'center', gap: '7px' } },
                  iconSvg(lg.icon, 15),
                  h('strong', { style: { fontSize: '12.5px', color: 'var(--text-primary)' } }, lg.label)
                ),
                h('span', { class: isActive ? 'tag tag-emerald' : 'tag', style: { fontSize: '10px' } }, isActive ? t('Activo', 'Active') : lg.id.toUpperCase())
              ),
              h(
                'span',
                { style: { fontSize: '11.5px', color: 'var(--text-secondary)', textAlign: 'left' } },
                t('Etiquetas, menús y corrector de Strata Studio.', 'Labels, menus, and spellcheck inside Strata Studio.')
              )
            );
          })
        )
      )
    );

    const strataExtendedPanels = buildExtendedStrataPanels({
      h,
      t,
      iconSvg,
      helpBtn,
      strataPrefs,
      updateStrataPrefs,
      openStrata: () => callOpenSubApp('strata').catch(() => {}),
      showToast,
    });

    // =====================================================================
    // SECCIÓN ATAJOS DE TECLADO (AEGIS ↔ Strata y navegación rápida)
    // =====================================================================
    const renderKeyCombo = (combos) =>
      h(
        'div',
        { class: 'settings-shortcut-keys' },
        ...combos.flatMap((combo, idx) => {
          const parts = String(combo || '').split(' + ');
          const nodes = parts.map((k) => h('kbd', { class: 'settings-kbd' }, k));
          return idx > 0 ? [h('span', { class: 'settings-shortcut-sep' }, '/'), ...nodes] : nodes;
        })
      );

    const aegisShortcuts = [
      {
        featured: true,
        keys: ['Ctrl + Tab', 'Ctrl + Shift + Tab', 'Alt + `'],
        title: t('Alternar al instante entre Apex y Strata', 'Instant toggle between Apex and Strata'),
        desc: t(
          'Salta sin recargar entre tu módulo actual de Apex y tu manuscrito abierto en Strata Studio (como Alt+Tab entre dos programas).',
          'Switch instantly without reloading between your current Apex view and your open Strata Studio draft (like Alt+Tab between two apps).'
        ),
      },
      {
        keys: ['Ctrl + K'],
        title: t('Paleta de comandos y búsqueda global', 'Command palette & global search'),
        desc: t('Abre el buscador rápido para saltar a vistas, tareas, fichas o temas.', 'Open quick search to jump across views, tasks, dossiers, or themes.'),
      },
      {
        keys: ['Ctrl + 0'],
        title: t('Volver al Hub principal Apex', 'Return to Apex Hub'),
        desc: t('Regresa al selector central de aplicaciones.', 'Return to the central application hub.'),
      },
      {
        keys: ['Ctrl + 1 .. 6'],
        title: t('Saltar directo a módulos Apex', 'Jump directly to Apex modules'),
        desc: t(
          '1: Desarrollo · 2: Objetivos · 3: Finanzas · 4: Recompensas (RPG) · 5: Wiki/Codex · 6: Ajustes.',
          '1: Command · 2: Objectives · 3: Finance · 4: Rewards (RPG) · 5: Wiki/Codex · 6: Settings.'
        ),
      },
      {
        keys: ['Alt + ←', 'Alt + →'],
        title: t('Historial atrás / adelante', 'History back / forward'),
        desc: t('Navega por tus pantallas anteriores o siguientes dentro de Apex.', 'Navigate backward or forward through your AEGIS history.'),
      },
      {
        keys: ['F11'],
        title: t('Pantalla completa fija', 'Fixed fullscreen'),
        desc: t('Activa o desactiva la pantalla completa sin que se cierre al mover la ventana.', 'Toggle fullscreen cleanly without accidental exit on drag.'),
      },
      {
        keys: ['Ctrl + N'],
        title: t('Nueva tarea diaria', 'New daily task'),
        desc: t('Abre rápidamente el formulario para crear una tarea.', 'Quickly open the new task creation modal.'),
      },
      {
        keys: ['Ctrl + B'],
        title: t('Mostrar u ocultar barra lateral', 'Toggle left sidebar'),
        desc: t('Gana más ancho de trabajo ocultando el menú lateral.', 'Gain horizontal workspace by collapsing the sidebar.'),
      },
      {
        keys: ['Ctrl + S'],
        title: t('Guardar y crear copia de seguridad', 'Save & create local backup'),
        desc: t('Genera un respaldo instantáneo de todo tu progreso local.', 'Create an instant local backup of your workspace.'),
      },
      {
        keys: ['Ctrl + Z', 'Ctrl + Y'],
        title: t('Deshacer / Rehacer última acción', 'Undo / Redo last action'),
        desc: t('Revierte o reaplica cambios recientes fuera de campos de texto (también Ctrl+Shift+Z).', 'Undo or redo recent actions outside text inputs (also Ctrl+Shift+Z).'),
      },
      {
        keys: ['Escape'],
        title: t('Cerrar modal, ayuda o menú', 'Close modal, help card, or menu'),
        desc: t('Cierra cualquier tarjeta de ayuda (?), ventana o selector abierto.', 'Close any open help overlay (?), dialog, or menu.'),
      },
    ];

    const strataShortcuts = [
      {
        keys: ['Ctrl + Tab', 'Alt + `'],
        title: t('Volver a AEGIS sin perder tu texto', 'Return to AEGIS without losing your text'),
        desc: t('Vuelve exactamente a tu Wiki, Finanzas o Desarrollo y regresa con otro Ctrl+Tab.', 'Jump right back to Wiki, Finance, or Development and return with another Ctrl+Tab.'),
      },
      {
        keys: ['Ctrl + S', 'Ctrl + Shift + S'],
        title: t('Guardar / Guardar como (.strata)', 'Save / Save as (.strata)'),
        desc: t('Guarda tu obra y metadatos editoriales.', 'Save your manuscript and editorial metadata.'),
      },
      {
        keys: ['Ctrl + O', 'Ctrl + N'],
        title: t('Abrir / Nuevo documento', 'Open / New document'),
        desc: t('Abre otro proyecto Strata o inicia una nueva obra.', 'Open another Strata project or start a new manuscript.'),
      },
      {
        keys: ['Ctrl + P'],
        title: t('Exportar a PDF', 'Export to PDF'),
        desc: t('Prepara la salida editorial lista para imprimir o compartir.', 'Prepare clean editorial PDF output.'),
      },
      {
        keys: ['Ctrl + 1 .. 4'],
        title: t('Paneles laterales del editor', 'Editor side panels'),
        desc: t('1: Wiki vinculada · 2: Capas · 3: Recortes · 4: Cinta superior.', '1: Linked Wiki · 2: Layers · 3: Scraps · 4: Ribbon toolbar.'),
      },
      {
        keys: ['Ctrl + =', 'Ctrl + -', 'Ctrl + 0'],
        title: t('Zoom de hoja (100% con Ctrl+0)', 'Sheet zoom (100% with Ctrl+0)'),
        desc: t('Ajusta cómodamente la escala del papel sin deformar la interfaz.', 'Comfortably scale the writing sheet without distorting the UI.'),
      },
      {
        keys: ['F11', 'Ctrl + ,'],
        title: t('Modo Enfoque / Preferencias Strata', 'Focus mode / Strata settings'),
        desc: t('Concentración sin distracciones o ajustes rápidos del estudio.', 'Distraction-free focus or quick studio preferences.'),
      },
      {
        keys: ['Ctrl + N', 'Ctrl + B', 'Ctrl + K', 'Ctrl + U'],
        title: t('Formato rápido estilo Word (sobre el texto)', 'Word-style formatting (inside text)'),
        desc: t('Ctrl+N/B: Negrita · Ctrl+K/I: Cursiva · Ctrl+U: Subrayado · Ctrl+Z/Y: Deshacer/Rehacer.', 'Ctrl+B/N: Bold · Ctrl+I/K: Italic · Ctrl+U: Underline · Ctrl+Z/Y: Undo/Redo.'),
      },
      {
        keys: ['Ctrl + L', 'Ctrl + E', 'Ctrl + R', 'Ctrl + J'],
        title: t('Alineación de párrafos y salto manual (Ctrl + Enter)', 'Paragraph alignment & manual page break (Ctrl + Enter)'),
        desc: t('Izquierda (L), Centrar (E), Derecha (R), Justificar (J) o salto manual de hoja.', 'Left (L), Center (E), Right (R), Justify (J), or manual sheet break.'),
      },
    ];

    const shortcutFilterState = { q: '' };
    const shortcutSearchInput = h('input', {
      type: 'search',
      id: 'settings-shortcut-search',
      class: 'input input-sm',
      placeholder: t('Buscar atajo (ej. Strata, Ctrl+Tab, guardar, zoom...)', 'Filter shortcuts (e.g. Strata, Ctrl+Tab, save, zoom...)'),
      style: { maxWidth: '340px' },
    });
    const shortcutAegisListHost = h('div', { class: 'settings-shortcut-list' });
    const shortcutStrataListHost = h('div', { class: 'settings-shortcut-list' });

    const renderShortcutLists = () => {
      const q = shortcutFilterState.q.trim().toLowerCase();
      const fillHost = (host, rows) => {
        clear(host);
        const filtered = !q
          ? rows
          : rows.filter((r) => `${r.title} ${r.desc} ${r.keys.join(' ')}`.toLowerCase().includes(q));
        if (!filtered.length) {
          host.appendChild(
            h(
              'div',
              { class: 'settings-shortcut-row', style: { color: 'var(--text-muted)', fontSize: '12px' } },
              t('No hay atajos que coincidan con tu búsqueda.', 'No shortcuts match your filter.')
            )
          );
          return;
        }
        filtered.forEach((item) => {
          host.appendChild(
            h(
              'div',
              { class: `settings-shortcut-row${item.featured ? ' is-featured' : ''}` },
              h(
                'div',
                { style: { display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 } },
                h('div', { style: { fontSize: '12.5px', fontWeight: '600', color: 'var(--text-primary)' } }, item.title),
                h('div', { style: { fontSize: '11.5px', color: 'var(--text-secondary)', lineHeight: '1.35' } }, item.desc)
              ),
              renderKeyCombo(item.keys)
            )
          );
        });
      };
      fillHost(shortcutAegisListHost, aegisShortcuts);
      fillHost(shortcutStrataListHost, strataShortcuts);
    };
    shortcutSearchInput.addEventListener('input', () => {
      shortcutFilterState.q = shortcutSearchInput.value || '';
      renderShortcutLists();
    });
    renderShortcutLists();

    const shortcutsHeroPanel = h(
      'section',
      { class: 'settings-panel settings-shortcut-hero', id: 'settings-shortcuts-hero-panel' },
      h(
        'div',
        { class: 'rsb-sec-head', style: { flexWrap: 'wrap' } },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
          iconSvg('command', 16),
          h('h2', { class: 'rsb-sec-title', style: { margin: '0' } }, t('Cambio Instantáneo entre Apex y Strata (estilo Alt+Tab)', 'Instant Switching between Apex & Strata (Alt+Tab style)')),
          helpBtn(
            t('Cómo cambiar entre Apex y Strata sin cerrar nada', 'Switching between Apex & Strata without closing anything'),
            t(
              'Mientras escribes en Strata Studio y quieres consultar tu Wiki, tus Finanzas o tus Tareas en Apex, no hace falta cerrar tu obra.',
              'When writing in Strata Studio and checking your Wiki, Finance, or Tasks in Apex, you never need to close your draft.'
            ),
            [
              t('Presiona Ctrl + Tab (o Alt + `) para saltar al instante entre Apex y Strata.', 'Press Ctrl + Tab (or Alt + `) to flip instantly between Apex and Strata.'),
              t('Tu documento, pestaña abierta, posición del cursor y scroll quedan guardados en memoria.', 'Your draft, open tab, cursor position, and scroll stay preserved in memory.'),
            ]
          )
        ),
        shortcutSearchInput
      ),
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap', padding: '10px 12px', borderRadius: '10px', background: 'var(--bg-inset)', border: '1px solid var(--accent-cyan)' } },
        h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: '4px', flex: '1', minWidth: '240px' } },
          h('div', { style: { fontSize: '13px', fontWeight: '600', color: 'var(--text-primary)' } }, t('Presiona Ctrl + Tab en cualquier pantalla para alternar AEGIS ↔ Strata', 'Press Ctrl + Tab from any screen to toggle AEGIS ↔ Strata')),
          h('div', { style: { fontSize: '12px', color: 'var(--text-secondary)' } }, t('También puedes usar Alt + ` (acento grave, junto al 1) o la píldora activa de Strata en la barra superior.', 'You can also press Alt + ` (backtick, next to 1) or click the live Strata pill in the top bar.'))
        ),
        renderKeyCombo(['Ctrl + Tab', 'Alt + `'])
      )
    );

    const shortcutsAegisPanel = h(
      'section',
      { class: 'settings-panel', id: 'settings-shortcuts-aegis-panel' },
      h(
        'div',
        { class: 'rsb-sec-head' },
        h('h2', { class: 'rsb-sec-title', style: { margin: '0' } }, t('Atajos en Apex', 'Apex Shortcuts')),
        h('span', { class: 'tag', style: { fontSize: '10px' } }, t('Global y Módulos', 'Global & Modules'))
      ),
      shortcutAegisListHost
    );

    const shortcutsStrataPanel = h(
      'section',
      { class: 'settings-panel', id: 'settings-shortcuts-strata-panel' },
      h(
        'div',
        { class: 'rsb-sec-head' },
        h('h2', { class: 'rsb-sec-title', style: { margin: '0' } }, t('Atajos en Strata Studio', 'Strata Studio Shortcuts')),
        h('span', { class: 'tag', style: { fontSize: '10px' } }, t('Editor y Lienzo', 'Editor & Canvas'))
      ),
      shortcutStrataListHost
    );

    const tutorialDone = Boolean(getUiPrefs()?.tutorial_completed);
    const tutorialReplayPanel = h(
      'section',
      { class: 'settings-panel', id: 'settings-tutorial-panel' },
      h(
        'div',
        { class: 'rsb-sec-head' },
        h('h2', { class: 'rsb-sec-title', style: { margin: '0' } }, t('Tutorial Inicial y Guía de Uso', 'Initial Tutorial & Guide')),
        h(
          'span',
          { class: tutorialDone ? 'tag tag-emerald' : 'tag', style: { fontSize: '10px' } },
          tutorialDone ? t('Guardado / Listo', 'Saved / Ready') : t('Pendiente', 'Pending')
        )
      ),
      h(
        'p',
        { class: 'sub-hint', style: { margin: '0 0 10px' } },
        t(
          'Repasa el recorrido paso a paso con todo lo esencial: Hub Solar 3D, Mapa de Objetivos, Finanzas y BI Personal, Entretenimiento, Wiki y Ctrl+Tab hacia Strata.',
          'Review the step-by-step walkthrough covering 3D Solar Hub, Objectives Map, Finance & Personal BI, Entertainment, Wiki, and Ctrl+Tab to Strata.'
        )
      ),
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
        h(
          'button',
          {
            type: 'button',
            id: 'settings-replay-tutorial-btn',
            class: 'btn btn-primary btn-sm',
            onClick: () => {
              if (typeof window.__aegisStartTour === 'function') {
                window.__aegisStartTour({ force: true });
              }
            },
          },
          iconSvg('sparkles', 13),
          t('Repasar tutorial interactivo', 'Replay interactive tour')
        ),
        h(
          'button',
          {
            type: 'button',
            id: 'settings-replay-onboarding-btn',
            'data-settings-replay-onboarding': '1',
            class: 'btn btn-secondary btn-sm',
            style: { fontWeight: '600' },
            onClick: () => {
              if (typeof window.__aegisOpenOnboarding === 'function') {
                window.__aegisOpenOnboarding({ force: true, startStep: 0 });
              }
            },
          },
          iconSvg('refresh', 13),
          t('Repetir onboarding', 'Replay onboarding')
        )
      )
    );

    // SECCIÓN CUENTA Y NUBE (Supabase Global + Mobile Solo Lectura + Shared Strata Docs)
    const buildCloudAccountSection = () => {
      const cloud = store.cloudAuth || {};
      const user = cloud.user || null;
      const mobilePreviewBox = h('div', { class: 'cloud-mobile-preview', style: { display: 'none', marginTop: '12px' } });
      const sharedDocsBox = h('div', { class: 'cloud-shared-strata-box', style: { marginTop: '16px', paddingTop: '14px', borderTop: '1px solid var(--border-subtle, rgba(148,163,184,0.2))' } });

      if (user) {
        const op = store.commandState?.operator || {};
        const planTier = cloud.plan_tier || cloud.plan || user.plan_tier || user.plan || 'free';
        const isProPlan = planTier === 'pro' || Boolean(cloud.pro);
        const supaLevel = Number(cloud.level ?? user.level ?? 0);
        const supaXp = Number(cloud.xp ?? user.xp ?? 0);
        const supaAch = Number(cloud.achievements_count ?? user.achievements_count ?? 0);
        const avatarUrl = sanitizeUrl(resolveMediaSrc(op.avatar_data_url || user.avatar || ''));

        const renderSharedStrataPanel = () => {
          clear(sharedDocsBox);
          const shareTitleIn = h('input', {
            type: 'text',
            class: 'form-input',
            'data-cloud-share-title': '1',
            maxlength: '180',
            placeholder: t('Título del documento .strata (ej. Borrador cap. 1)', 'Strata doc title (e.g. Chapter 1 draft)'),
            value: _cloudUiDraft.shareTitle,
            onInput: (e) => {
              _cloudUiDraft.shareTitle = e.target.value;
            },
          });
          const shareTextIn = h('textarea', {
            class: 'form-input',
            rows: '2',
            'data-cloud-share-text': '1',
            placeholder: t('Contenido o extracto en modo lectura para compartir (plan gratuito)…', 'Read-only excerpt or text to share (free tier)…'),
            onInput: (e) => {
              _cloudUiDraft.shareText = e.target.value;
            },
          }, _cloudUiDraft.shareText);

          const lookupIn = h('input', {
            type: 'text',
            class: 'form-input',
            'data-cloud-share-uuid-input': '1',
            placeholder: 'UUIDv4 (xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx)',
            value: _cloudUiDraft.lookupUuid,
            onInput: (e) => {
              _cloudUiDraft.lookupUuid = e.target.value;
            },
          });

          const listContainer = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '10px' } });
          const docs = Array.isArray(_cloudUiDraft.sharedDocs) ? _cloudUiDraft.sharedDocs : [];
          if (docs.length > 0) {
            for (const doc of docs) {
              listContainer.append(
                h(
                  'div',
                  {
                    style: {
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                      flexWrap: 'wrap',
                      padding: '8px 10px',
                      borderRadius: '8px',
                      background: 'rgba(148,163,184,0.08)',
                    },
                  },
                  h(
                    'div',
                    { style: { minWidth: '0', flex: '1' } },
                    h('strong', { style: { fontSize: '12.5px', color: 'var(--text-primary)', display: 'block' } }, doc.title || 'Documento Strata'),
                    h('div', { class: 'mono', style: { fontSize: '11px', color: 'var(--text-secondary)', wordBreak: 'break-all' } }, `${doc.id} · Solo lectura · ${doc.views_count || 0}/${doc.max_views || 25} vistas`)
                  ),
                  h(
                    'div',
                    { style: { display: 'flex', gap: '6px' } },
                    h(
                      'button',
                      {
                        type: 'button',
                        class: 'btn btn-ghost btn-sm',
                        onClick: async () => {
                          try {
                            await navigator.clipboard?.writeText(String(doc.id || ''));
                            showToast(t('UUIDv4 copiado al portapapeles.', 'UUIDv4 copied to clipboard.'), 'success', 1600);
                          } catch (_e) {
                            _cloudUiDraft.lookupUuid = String(doc.id || '');
                            lookupIn.value = _cloudUiDraft.lookupUuid;
                          }
                        },
                      },
                      t('Copiar UUID', 'Copy UUID')
                    ),
                    h(
                      'button',
                      {
                        type: 'button',
                        class: 'btn btn-danger btn-sm',
                        onClick: async () => {
                          try {
                            const res = await dispatchAction('cloud.strata.delete_shared', { id: doc.id }, { recordUndo: false });
                            _cloudUiDraft.sharedDocs = res?.shared_docs || docs.filter((x) => x.id !== doc.id);
                            showToast(t('Enlace compartido revocado.', 'Shared link revoked.'), 'info', 1800);
                            renderSharedStrataPanel();
                          } catch (err) {
                            showToast(err?.message || t('No se pudo revocar el enlace.', 'Could not revoke shared link.'), 'error');
                          }
                        },
                      },
                      t('Revocar', 'Revoke')
                    )
                  )
                )
              );
            }
          }

          const previewPanel = _cloudUiDraft.sharedPreview
            ? h(
                'div',
                {
                  'data-cloud-share-preview': '1',
                  style: {
                    marginTop: '10px',
                    padding: '10px 12px',
                    borderRadius: '8px',
                    border: '1px solid var(--border-subtle, rgba(56,189,248,0.28))',
                    background: 'rgba(56,189,248,0.06)',
                  },
                },
                h(
                  'div',
                  { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
                  h('strong', { style: { fontSize: '13px', color: 'var(--text-primary)' } }, _cloudUiDraft.sharedPreview.title || 'Documento Strata'),
                  h('span', { class: 'tag tag-cyan' }, t('Solo lectura · UUIDv4', 'Read-only · UUIDv4'))
                ),
                h(
                  'p',
                  { style: { margin: '6px 0 0', fontSize: '12px', color: 'var(--text-secondary)', whiteSpace: 'pre-wrap' } },
                  String(
                    _cloudUiDraft.sharedPreview.doc_payload?.plain_text
                    || _cloudUiDraft.sharedPreview.doc_payload?.excerpt
                    || JSON.stringify(_cloudUiDraft.sharedPreview.doc_payload || {}, null, 2)
                  )
                )
              )
            : null;

          sharedDocsBox.append(
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' } },
              h('strong', { style: { fontSize: '13px', color: 'var(--text-primary)' } }, t('Documentos .strata compartidos (Modo lectura · Plan Free)', 'Shared .strata Documents (Read-Only · Free Plan)')),
              h('span', { class: 'tag tag-cyan' }, 'UUIDv4 · RLS')
            ),
            h(
              'div',
              { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '8px', marginTop: '10px' } },
              h('div', { class: 'form-field' }, h('label', { class: 'form-label' }, t('Título del documento', 'Document title')), shareTitleIn),
              h('div', { class: 'form-field' }, h('label', { class: 'form-label' }, t('Contenido de lectura', 'Read-only text')), shareTextIn)
            ),
            h(
              'div',
              { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '8px' } },
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-primary btn-sm',
                  'data-cloud-share-create-btn': '1',
                  onClick: async (e) => {
                    const btn = e.currentTarget;
                    const titleVal = _cloudUiDraft.shareTitle.trim() || 'Nota Strata';
                    const textVal = _cloudUiDraft.shareText.trim();
                    if (!textVal) {
                      showToast(t('Escribe o pega un fragmento del documento .strata para compartir.', 'Enter or paste text from a .strata document to share.'), 'error');
                      return;
                    }
                    btn.disabled = true;
                    try {
                      const res = await dispatchAction(
                        'cloud.strata.share_readonly',
                        {
                          title: titleVal,
                          doc_payload: {
                            schema: 'strata.readonly.v1',
                            title: titleVal,
                            plain_text: textVal,
                            word_count: textVal.split(/\s+/).filter(Boolean).length,
                          },
                        },
                        { recordUndo: false }
                      );
                      _cloudUiDraft.sharedDocs = res?.shared_docs || [];
                      _cloudUiDraft.lookupUuid = res?.shared_doc?.id || '';
                      _cloudUiDraft.shareTitle = '';
                      _cloudUiDraft.shareText = '';
                      showToast(t(`Documento compartido en modo lectura (${_cloudUiDraft.lookupUuid}).`, `Shared in read-only mode (${_cloudUiDraft.lookupUuid}).`), 'success', 2600);
                      renderSharedStrataPanel();
                    } catch (err) {
                      showToast(err?.message || t('No se pudo compartir el documento.', 'Could not share document.'), 'error');
                    } finally {
                      btn.disabled = false;
                    }
                  },
                },
                t('Compartir .strata (Modo lectura)', 'Share .strata (Read-Only)')
              ),
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-sm',
                  'data-cloud-share-list-btn': '1',
                  onClick: async (e) => {
                    const btn = e.currentTarget;
                    btn.disabled = true;
                    try {
                      const res = await dispatchAction('cloud.strata.list_shared', {}, { recordUndo: false });
                      _cloudUiDraft.sharedDocs = res?.shared_docs || [];
                      renderSharedStrataPanel();
                    } catch (err) {
                      showToast(err?.message || t('No se pudieron consultar los enlaces.', 'Could not load shared links.'), 'error');
                    } finally {
                      btn.disabled = false;
                    }
                  },
                },
                t('Listar mis compartidos', 'List my shared docs')
              )
            ),
            h(
              'div',
              { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', marginTop: '10px' } },
              h('div', { style: { flex: '1', minWidth: '220px' } }, lookupIn),
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-sm',
                  'data-cloud-share-fetch-btn': '1',
                  onClick: async (e) => {
                    const btn = e.currentTarget;
                    const idVal = lookupIn.value.trim();
                    if (!idVal) {
                      showToast(t('Ingresa el UUIDv4 del documento compartido.', 'Enter the shared document UUIDv4.'), 'error');
                      return;
                    }
                    btn.disabled = true;
                    try {
                      const res = await dispatchAction('cloud.strata.fetch_readonly', { id: idVal }, { recordUndo: false });
                      _cloudUiDraft.sharedPreview = res?.document || null;
                      renderSharedStrataPanel();
                    } catch (err) {
                      showToast(err?.message || t('No se pudo abrir el documento compartido.', 'Could not open shared document.'), 'error');
                    } finally {
                      btn.disabled = false;
                    }
                  },
                },
                t('Abrir UUIDv4 (Solo lectura)', 'Open UUIDv4 (Read-Only)')
              )
            ),
            listContainer
          );
          if (previewPanel) {
            sharedDocsBox.append(previewPanel);
          }
        };
        renderSharedStrataPanel();

        const syncCard = h(
          'article',
          { class: 'settings-section-card', 'data-cloud-account-panel': 'signed-in' },
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' } },
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', gap: '10px' } },
              avatarUrl
                ? h('img', { src: avatarUrl, alt: user.name || user.email, style: { width: '34px', height: '34px', borderRadius: '999px', objectFit: 'cover' } })
                : iconSvg('user', 20),
              h(
                'div',
                null,
                h('h3', { style: { margin: '0', fontSize: '15px', color: 'var(--text-primary)' }, 'data-cloud-connected-user': '1' }, user.name || user.email),
                h('div', { style: { fontSize: '12px', color: 'var(--text-secondary)' }, 'data-cloud-connected-email': '1' }, user.email || t('Cuenta conectada', 'Connected account'))
              )
            ),
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
              h('span', { class: `tag ${isProPlan ? 'tag-amber' : 'tag-cyan'}`, 'data-cloud-plan-badge': planTier }, isProPlan ? 'Plan Pro (Servidor)' : 'Plan Free'),
              h('span', { class: 'tag tag-emerald' }, cloud.provider === 'supabase' ? t('Nube sincronizada', 'Cloud synced') : t('Espacio local', 'Local workspace')),
              user.friend_code
                ? (() => {
                    const displayCode = String(user.friend_code).replace(/^#?AEGIS-/i, '#APEX-');
                    return h('span', { class: 'tag', 'data-cloud-friend-code': displayCode, title: t('Código único de amigo', 'Unique friend code') }, displayCode);
                  })()
                : null
            )
          ),
          h(
            'p',
            { style: { margin: '10px 0 0', fontSize: '12.5px', color: 'var(--text-secondary)', lineHeight: '1.45' } },
            t(
              `Espacio activo de "${op.name || user.name}" en Supabase (${cloud.provider === 'supabase' ? 'unificado Apex + Strata · DPAPI + Credential Manager' : 'local'}). Última sincronización: ${cloud.last_sync_at || 'Aún sin subir'}.`,
              `Active workspace for "${op.name || user.name}" (${cloud.provider === 'supabase' ? 'unified Apex + Strata · DPAPI + Credential Manager' : 'local'}). Last sync: ${cloud.last_sync_at || 'Not synced yet'}.`
            )
          ),
          h(
            'div',
            { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '14px' } },
            h(
              'button',
              {
                type: 'button',
                class: 'btn btn-primary btn-sm',
                'data-cloud-push-btn': '1',
                onClick: async (e) => {
                  const btn = e.currentTarget;
                  btn.disabled = true;
                  try {
                    const res = await dispatchAction('cloud.sync.push', {}, { recordUndo: false });
                    const mDocs = res?.sync?.mobile_docs ?? 0;
                    showToast(t(`Sincronizado en la nube (+${mDocs} docs Strata móviles).`, `Synced to cloud (+${mDocs} mobile Strata docs).`), 'success', 2400);
                    renderSettingsModule(container, tabParams);
                  } catch (err) {
                    showToast(err?.message || t('Error al sincronizar con la nube.', 'Cloud sync failed.'), 'error');
                  } finally {
                    btn.disabled = false;
                  }
                },
              },
              iconSvg('save', 13),
              h('span', null, t('Subir a la nube (Push + Móvil)', 'Sync Up (Push + Mobile)'))
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'btn btn-sm',
                'data-cloud-pull-btn': '1',
                onClick: async (e) => {
                  const ok = !shouldConfirmDeletes() || await confirmModal({
                    title: t('Restaurar desde la nube', 'Restore from cloud'),
                    message: t('¿Restaurar estado desde la nube? Se creará una copia local preventiva antes de sobrescribir.', 'Restore workspace from cloud? A safety local backup will be created first.'),
                    confirmLabel: t('Restaurar', 'Restore'),
                    danger: true,
                  });
                  if (!ok) return;
                  const btn = e.currentTarget;
                  btn.disabled = true;
                  try {
                    const pullRes = await dispatchAction('cloud.sync.pull', {}, { recordUndo: false });
                    if (pullRes?.requires_confirmation) {
                      const confirmOverwrite = await confirmModal({
                        title: t('Sobrescribir datos locales', 'Overwrite local data'),
                        message:
                          pullRes?.sync?.message ||
                          t(
                            'Tus datos locales son más recientes que la copia de la nube. ¿Confirmás sobrescribirlos? Se creará un respaldo pre_cloud_pull antes.',
                            'Your local data is newer than the cloud snapshot. Confirm overwrite? A pre_cloud_pull backup will be created first.'
                          ),
                        confirmLabel: t('Sobrescribir', 'Overwrite'),
                        danger: true,
                      });
                      if (!confirmOverwrite) return;
                      await dispatchAction('cloud.sync.pull', { force_overwrite: true }, { recordUndo: false });
                    }
                    showToast(t('Datos E2EE descargados y restaurados desde la nube.', 'E2EE workspace pulled from cloud.'), 'success', 2400);
                    renderSettingsModule(container, tabParams);
                  } catch (err) {
                    showToast(err?.message || t('No se pudo restaurar desde la nube.', 'Cloud pull failed.'), 'error');
                  } finally {
                    btn.disabled = false;
                  }
                },
              },
              iconSvg('arrow-left', 13),
              h('span', null, t('Descargar copia (Pull)', 'Download Snapshot (Pull)'))
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'btn btn-sm',
                onClick: async () => {
                  try {
                    const res = await dispatchAction('cloud.mobile.snapshot', {}, { recordUndo: false });
                    const snap = res?.mobile_readonly || {};
                    const fin = snap.finance || {};
                    const ent = snap.entertainment || {};
                    const accCount = Array.isArray(fin.accounts) ? fin.accounts.length : (fin.accounts_count || 0);
                    const shopCount = Array.isArray(fin.shopping_list) ? fin.shopping_list.length : 0;
                    const mediaCount = Array.isArray(ent.catalog) ? ent.catalog.length : 0;
                    const bgCount = Array.isArray(ent.boardgames) ? ent.boardgames.length : 0;
                    clear(mobilePreviewBox);
                    mobilePreviewBox.style.display = 'block';
                    mobilePreviewBox.append(
                      h(
                        'div',
                        { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' } },
                        h('strong', { style: { fontSize: '12.5px', color: 'var(--text-primary)' } }, t('Apex Móvil v2 · Snapshot listo para sincronizar', 'Apex Mobile v2 · Snapshot ready to sync')),
                        h(
                          'button',
                          {
                            type: 'button',
                            class: 'btn btn-ghost btn-sm',
                            onClick: () => {
                              try {
                                const blob = new Blob([JSON.stringify(snap, null, 2)], { type: 'application/json' });
                                const url = URL.createObjectURL(blob);
                                const a = document.createElement('a');
                                a.href = url;
                                a.download = `apex-mobile-snapshot-${new Date().toISOString().slice(0, 10)}.json`;
                                a.click();
                                setTimeout(() => URL.revokeObjectURL(url), 1500);
                                showToast(t('Snapshot móvil exportado (.json).', 'Mobile snapshot exported (.json).'), 'success', 2000);
                              } catch (expErr) {
                                showToast(expErr?.message || 'Error', 'error');
                              }
                            },
                          },
                          t('Exportar .json', 'Export .json')
                        )
                      ),
                      h(
                        'div',
                        { style: { fontSize: '12px', color: 'var(--text-secondary)', marginTop: '6px' } },
                        t(
                          `Perfil: ${snap.operator?.name || '-'} · Finanzas: ${accCount} cuentas / ${shopCount} ítems en Compras · Entretenimiento: ${mediaCount} títulos / ${bgCount} juegos de mesa`,
                          `Profile: ${snap.operator?.name || '-'} · Finance: ${accCount} accounts / ${shopCount} shopping items · Entertainment: ${mediaCount} titles / ${bgCount} board games`
                        )
                      )
                    );
                  } catch (err) {
                    showToast(err?.message || t('No se pudo generar vista previa móvil.', 'Could not build mobile preview.'), 'error');
                  }
                },
              },
              t('Ver paquete Apex Móvil', 'Preview Apex Mobile Bundle')
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'btn btn-danger btn-sm',
                'data-cloud-logout-btn': '1',
                onClick: async (e) => {
                  const btn = e.currentTarget;
                  btn.disabled = true;
                  try {
                    await dispatchAction('cloud.auth.logout', {}, { recordUndo: false });
                    _cloudUiDraft.mode = 'login';
                    _cloudUiDraft.name = '';
                    _cloudUiDraft.email = '';
                    _cloudUiDraft.pass = '';
                    _cloudUiDraft.otpCode = '';
                    _cloudUiDraft.newPass = '';
                    _cloudUiDraft.confirmPass = '';
                    _cloudUiDraft.otpSent = false;
                    _cloudUiDraft.statusText = '';
                    _cloudUiDraft.statusTone = 'info';
                    _cloudUiDraft.sharedDocs = null;
                    _cloudUiDraft.sharedPreview = null;
                    _cloudUiDraft.lookupUuid = '';
                    _cloudUiDraft.shareTitle = '';
                    _cloudUiDraft.shareText = '';
                    clear(mobilePreviewBox);
                    mobilePreviewBox.style.display = 'none';
                    clear(sharedDocsBox);
                    showToast(t('Sesión cerrada y credenciales limpiadas de Windows.', 'Signed out and Windows session credentials cleared.'), 'info', 2200);
                    renderSettingsModule(container, tabParams);
                    window.requestAnimationFrame(() => {
                      const vp = document.getElementById('viewport') || document.body;
                      if (vp) {
                        if (!vp.hasAttribute('tabindex')) vp.tabIndex = -1;
                        try { vp.focus({ preventScroll: true }); } catch { vp.focus(); }
                      }
                    });
                  } catch (err) {
                    showToast(err?.message || t('No se pudo cerrar sesión.', 'Sign out failed.'), 'error');
                  } finally {
                    btn.disabled = false;
                  }
                },
              },
              t('Cerrar sesión', 'Sign out')
            )
          ),
          mobilePreviewBox,
          sharedDocsBox,
          cloud.has_local_guest_data
            ? (() => {
                const gs = cloud.local_guest_summary || {};
                const parts = [];
                if (gs.tx_count) parts.push(`${gs.tx_count} mov.`);
                if (gs.obligations_count) parts.push(`${gs.obligations_count} boletas`);
                if (gs.tasks_count) parts.push(`${gs.tasks_count} tareas`);
                if (gs.codex_nodes_count) parts.push(`${gs.codex_nodes_count} fichas Wiki`);
                if (gs.strata_count) parts.push(`${gs.strata_count} docs Strata`);
                return h(
                  'div',
                  {
                    'data-guest-rescue-banner': '1',
                    style: {
                      marginTop: '12px',
                      padding: '12px 14px',
                      borderRadius: '10px',
                      border: '1px solid rgba(52, 211, 153, 0.45)',
                      background: 'rgba(16, 185, 129, 0.10)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '12px',
                      flexWrap: 'wrap',
                    },
                  },
                  h(
                    'div',
                    { style: { flex: '1 1 260px', minWidth: '0' } },
                    h('strong', { style: { fontSize: '13px', color: '#34D399' } }, t('Detectamos progreso guardado antes de iniciar sesión', 'We found local progress saved before signing in')),
                    h(
                      'div',
                      { style: { fontSize: '12px', color: 'var(--text-secondary)', marginTop: '3px' } },
                      t(
                        `Podés fusionar tu avance previo sin perder tus datos actuales (se crea un backup automático antes): ${parts.join(' · ') || 'datos locales'}.`,
                        `You can safely merge your prior local progress (automatic backups created first): ${parts.join(' · ') || 'local data'}.`
                      )
                    )
                  ),
                  h(
                    'div',
                    { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
                    h(
                      'button',
                      {
                        type: 'button',
                        class: 'btn btn-primary btn-sm',
                        'data-adopt-local-progress-btn': '1',
                        onClick: async (ev) => {
                          const b = ev.currentTarget;
                          b.disabled = true;
                          try {
                            const res = await dispatchAction('cloud.auth.adopt_local_progress', {}, { recordUndo: false });
                            showToast(res?.message || t('Progreso local recuperado y fusionado.', 'Local progress recovered and merged.'), 'success', 4200);
                            renderSettingsModule(container, tabParams);
                          } catch (err) {
                            showToast(err?.message || t('No se pudo recuperar el progreso local.', 'Could not recover local progress.'), 'error');
                          } finally {
                            b.disabled = false;
                          }
                        },
                      },
                      t('🔄 Recuperar progreso local sin sesión', '🔄 Recover local guest progress')
                    ),
                    h(
                      'button',
                      {
                        type: 'button',
                        class: 'btn btn-ghost btn-sm',
                        'data-dismiss-local-progress-btn': '1',
                        onClick: async (ev) => {
                          const b = ev.currentTarget;
                          b.disabled = true;
                          try {
                            await dispatchAction('cloud.auth.dismiss_local_progress', {}, { recordUndo: false });
                            showToast(t('Aviso de progreso local ocultado.', 'Local progress banner dismissed.'), 'info', 2600);
                            renderSettingsModule(container, tabParams);
                          } catch (err) {
                            showToast(err?.message || t('No se pudo descartar el aviso.', 'Could not dismiss notice.'), 'error');
                            b.disabled = false;
                          }
                        },
                      },
                      t('Descartar / Ocultar aviso', 'Dismiss / Hide notice')
                    )
                  )
                );
              })()
            : null
        );
        return [syncCard];
      }

      const authFormCard = h('article', { class: 'settings-section-card', 'data-cloud-account-panel': 'signed-out' });
      const renderAuthForm = (focusField = '') => {
        clear(authFormCard);
        const authMode = _cloudUiDraft.mode || 'login';
        const inName = h('input', {
          type: 'text',
          class: 'form-input',
          'data-cloud-name': '1',
          autocomplete: 'name',
          placeholder: t('Tu nombre completo', 'Your name'),
          value: _cloudUiDraft.name,
          onInput: (e) => {
            _cloudUiDraft.name = e.target.value;
          },
        });
        const inEmail = h('input', {
          type: 'email',
          class: 'form-input',
          'data-cloud-email': '1',
          autocomplete: 'username',
          placeholder: 'correo@ejemplo.com',
          value: _cloudUiDraft.email,
          onInput: (e) => {
            _cloudUiDraft.email = e.target.value;
          },
        });
        const inPass = h('input', {
          type: 'password',
          class: 'form-input',
          'data-cloud-pass': '1',
          autocomplete: authMode === 'register' ? 'new-password' : 'current-password',
          placeholder: t('Mínimo 10 caracteres', 'At least 10 characters'),
          value: _cloudUiDraft.pass,
          onInput: (e) => {
            _cloudUiDraft.pass = e.target.value;
          },
        });
        const inOtpCode = h('input', {
          type: 'text',
          class: 'form-input',
          'data-cloud-otp-code': '1',
          inputMode: 'numeric',
          maxLength: 6,
          autocomplete: 'one-time-code',
          placeholder: '123456',
          value: _cloudUiDraft.otpCode,
          onInput: (e) => {
            const digits = String(e.target.value || '').replace(/\D+/g, '').slice(0, 6);
            e.target.value = digits;
            _cloudUiDraft.otpCode = digits;
          },
        });
        const inNewPass = h('input', {
          type: 'password',
          class: 'form-input',
          'data-cloud-new-pass': '1',
          autocomplete: 'new-password',
          placeholder: t('Mínimo 10 caracteres', 'At least 10 characters'),
          value: _cloudUiDraft.newPass,
          onInput: (e) => {
            _cloudUiDraft.newPass = e.target.value;
          },
        });
        const inConfirmPass = h('input', {
          type: 'password',
          class: 'form-input',
          'data-cloud-confirm-pass': '1',
          autocomplete: 'new-password',
          placeholder: t('Repite la nueva contraseña', 'Repeat new password'),
          value: _cloudUiDraft.confirmPass,
          onInput: (e) => {
            _cloudUiDraft.confirmPass = e.target.value;
          },
        });

        const feedbackBox = _cloudUiDraft.statusText
          ? h(
              'div',
              {
                'data-cloud-auth-feedback': '1',
                role: 'status',
                style: {
                  marginTop: '10px',
                  padding: '8px 10px',
                  borderRadius: '8px',
                  fontSize: '12px',
                  background: _cloudUiDraft.statusTone === 'error' ? 'rgba(239,68,68,0.12)' : 'rgba(16,185,129,0.12)',
                  color: _cloudUiDraft.statusTone === 'error' ? '#fca5a5' : 'var(--text-primary)',
                },
              },
              _cloudUiDraft.statusText
            )
          : null;

        let submitBtn = null;
        let sendOtpBtn = null;
        let verifyOtpBtn = null;

        const formatCloudAuthError = (err, fallbackMsg) => {
          const raw = String(err?.message || '');
          const low = raw.toLowerCase();
          if (
            raw.includes('429')
            || low.includes('over_email_send_rate_limit')
            || low.includes('demasiados correos')
            || low.includes('2 correos/hora')
            || low.includes('rate limit')
          ) {
            return t(
              "Límite gratuito de 2 correos/hora de Supabase alcanzado. Espera unos minutos o desactiva 'Confirm email' en Supabase Auth.",
              "Supabase free limit of 2 emails/hour reached. Wait a few minutes or disable 'Confirm email' in Supabase Auth."
            );
          }
          return raw || fallbackMsg;
        };

        const executeAuth = async (targetMode) => {
          const email = inEmail.value.trim();
          const password = inPass.value;
          const name = inName.value.trim();
          _cloudUiDraft.email = email;
          _cloudUiDraft.pass = password;
          _cloudUiDraft.name = name;

          if (!email) {
            _cloudUiDraft.statusTone = 'error';
            _cloudUiDraft.statusText = t('Ingresa tu correo electrónico.', 'Enter your email.');
            showToast(_cloudUiDraft.statusText, 'error');
            renderAuthForm('email');
            return;
          }
          if (!password) {
            _cloudUiDraft.statusTone = 'error';
            _cloudUiDraft.statusText = t('Ingresa tu contraseña.', 'Enter your password.');
            showToast(_cloudUiDraft.statusText, 'error');
            renderAuthForm('pass');
            return;
          }
          if (submitBtn) submitBtn.disabled = true;
          const keepLocalProgress = _cloudUiDraft.keepLocalProgress !== false;
          try {
            if (targetMode === 'register') {
              const res = await dispatchAction(
                'cloud.auth.register',
                { email, password, name: name || 'Operador', keep_local_progress: keepLocalProgress },
                { recordUndo: false }
              );
              _cloudUiDraft.pass = '';
              _cloudUiDraft.otpCode = '';
              _cloudUiDraft.newPass = '';
              _cloudUiDraft.confirmPass = '';
              _cloudUiDraft.otpSent = false;
              _cloudUiDraft.mode = 'login';
              _cloudUiDraft.statusTone = 'success';
              _cloudUiDraft.statusText = res?.message || t('Cuenta registrada.', 'Account created.');
              showToast(_cloudUiDraft.statusText, 'success', 3200);
            } else {
              const res = await dispatchAction(
                'cloud.auth.login',
                { email, password, keep_local_progress: keepLocalProgress },
                { recordUndo: false }
              );
              _cloudUiDraft.pass = '';
              _cloudUiDraft.name = '';
              _cloudUiDraft.otpCode = '';
              _cloudUiDraft.newPass = '';
              _cloudUiDraft.confirmPass = '';
              _cloudUiDraft.otpSent = false;
              _cloudUiDraft.statusText = '';
              _cloudUiDraft.statusTone = 'info';
              showToast(res?.message || t('Sesión iniciada en Apex + Strata.', 'Signed in to Apex + Strata.'), 'success', 3000);
            }
            renderSettingsModule(container, tabParams);
            window.requestAnimationFrame(() => {
              const vp = document.getElementById('viewport') || document.body;
              if (vp) {
                if (!vp.hasAttribute('tabindex')) vp.tabIndex = -1;
                try { vp.focus({ preventScroll: true }); } catch { vp.focus(); }
              }
            });
          } catch (err) {
            _cloudUiDraft.statusTone = 'error';
            _cloudUiDraft.statusText = formatCloudAuthError(err, t('Error de autenticación.', 'Authentication error.'));
            showToast(_cloudUiDraft.statusText, 'error');
            renderAuthForm('email');
          } finally {
            if (submitBtn) submitBtn.disabled = false;
          }
        };

        const executeSendOtp = async () => {
          const email = inEmail.value.trim();
          _cloudUiDraft.email = email;
          if (!email) {
            _cloudUiDraft.statusTone = 'error';
            _cloudUiDraft.statusText = t('Ingresa tu correo para recibir el código OTP.', 'Enter your email to receive the OTP code.');
            showToast(_cloudUiDraft.statusText, 'error');
            renderAuthForm('email');
            return;
          }
          if (sendOtpBtn) sendOtpBtn.disabled = true;
          try {
            const res = await dispatchAction('cloud.auth.recover', { email }, { recordUndo: false });
            _cloudUiDraft.otpSent = true;
            _cloudUiDraft.statusTone = 'success';
            _cloudUiDraft.statusText = res?.message || t('Código OTP de 6 dígitos enviado a tu correo.', '6-digit OTP code sent to your email.');
            showToast(_cloudUiDraft.statusText, 'success', 3200);
            renderAuthForm('otp');
          } catch (err) {
            _cloudUiDraft.statusTone = 'error';
            _cloudUiDraft.statusText = formatCloudAuthError(err, t('No se pudo enviar el código OTP.', 'Could not send OTP code.'));
            showToast(_cloudUiDraft.statusText, 'error');
            renderAuthForm('email');
          } finally {
            if (sendOtpBtn) sendOtpBtn.disabled = false;
          }
        };

        const executeVerifyOtp = async () => {
          const email = inEmail.value.trim();
          const otpCode = String(inOtpCode.value || '').replace(/\D+/g, '');
          const newPass = inNewPass.value;
          const confirmPass = inConfirmPass.value;
          _cloudUiDraft.email = email;
          _cloudUiDraft.otpCode = otpCode;
          _cloudUiDraft.newPass = newPass;
          _cloudUiDraft.confirmPass = confirmPass;

          if (!email) {
            _cloudUiDraft.statusTone = 'error';
            _cloudUiDraft.statusText = t('Ingresa el correo de tu cuenta.', 'Enter your account email.');
            showToast(_cloudUiDraft.statusText, 'error');
            renderAuthForm('email');
            return;
          }
          if (!/^\d{6}$/.test(otpCode)) {
            _cloudUiDraft.statusTone = 'error';
            _cloudUiDraft.statusText = t('El código OTP debe tener exactamente 6 dígitos.', 'The OTP code must be exactly 6 digits.');
            showToast(_cloudUiDraft.statusText, 'error');
            renderAuthForm('otp');
            return;
          }
          if (!newPass || newPass.length < 10) {
            _cloudUiDraft.statusTone = 'error';
            _cloudUiDraft.statusText = t('La nueva contraseña debe tener al menos 10 caracteres.', 'The new password must be at least 10 characters.');
            showToast(_cloudUiDraft.statusText, 'error');
            renderAuthForm('newPass');
            return;
          }
          if (newPass !== confirmPass) {
            _cloudUiDraft.statusTone = 'error';
            _cloudUiDraft.statusText = t('Las contraseñas nuevas no coinciden.', 'New passwords do not match.');
            showToast(_cloudUiDraft.statusText, 'error');
            renderAuthForm('confirmPass');
            return;
          }

          if (verifyOtpBtn) verifyOtpBtn.disabled = true;
          try {
            const res = await dispatchAction(
              'cloud.auth.verify_otp',
              { email, otp_code: otpCode, new_password: newPass },
              { recordUndo: false }
            );
            _cloudUiDraft.pass = '';
            _cloudUiDraft.name = '';
            _cloudUiDraft.otpCode = '';
            _cloudUiDraft.newPass = '';
            _cloudUiDraft.confirmPass = '';
            _cloudUiDraft.otpSent = false;
            _cloudUiDraft.mode = 'login';
            _cloudUiDraft.statusText = '';
            _cloudUiDraft.statusTone = 'info';
            showToast(res?.message || t('Contraseña actualizada y sesión iniciada.', 'Password updated and signed in.'), 'success', 2600);
            renderSettingsModule(container, tabParams);
            window.requestAnimationFrame(() => {
              const vp = document.getElementById('viewport') || document.body;
              if (vp) {
                if (!vp.hasAttribute('tabindex')) vp.tabIndex = -1;
                try { vp.focus({ preventScroll: true }); } catch { vp.focus(); }
              }
            });
          } catch (err) {
            _cloudUiDraft.statusTone = 'error';
            _cloudUiDraft.statusText = err?.message || t('No se pudo validar el código OTP.', 'Could not verify OTP code.');
            showToast(_cloudUiDraft.statusText, 'error');
            renderAuthForm('otp');
          } finally {
            if (verifyOtpBtn) verifyOtpBtn.disabled = false;
          }
        };

        submitBtn = h(
          'button',
          {
            type: 'button',
            class: 'btn btn-primary btn-sm',
            'data-cloud-submit': '1',
            onClick: () => executeAuth(authMode),
          },
          authMode === 'register'
            ? t('Crear cuenta nueva', 'Create new account')
            : t('Iniciar sesión en Supabase', 'Sign in with Supabase')
        );

        sendOtpBtn = h(
          'button',
          {
            type: 'button',
            class: 'btn btn-sm',
            'data-cloud-send-otp-btn': '1',
            onClick: executeSendOtp,
          },
          _cloudUiDraft.otpSent
            ? t('Reenviar código de 6 dígitos', 'Resend 6-digit code')
            : t('Enviar código de 6 dígitos', 'Send 6-digit code')
        );

        verifyOtpBtn = h(
          'button',
          {
            type: 'button',
            class: 'btn btn-primary btn-sm',
            'data-cloud-verify-otp-btn': '1',
            onClick: executeVerifyOtp,
          },
          t('Confirmar código OTP y cambiar clave', 'Verify OTP code & save password')
        );

        const isSupaReady = Boolean(cloud.connected && cloud.provider === 'supabase');
        const modeActions = [
          { id: 'login', attr: 'data-cloud-mode-login', label: t('Iniciar sesión', 'Sign in') },
          { id: 'register', attr: 'data-cloud-mode-register', label: t('Crear cuenta', 'Create account') },
          { id: 'recover', attr: 'data-cloud-mode-recover', label: t('Recuperar clave', 'Recover password') },
        ];

        const authBody = authMode === 'recover'
          ? [
              h(
                'div',
                {
                  style: {
                    marginTop: '12px',
                    padding: '12px',
                    borderRadius: '10px',
                    border: '1px solid var(--border-subtle)',
                    background: 'rgba(15, 23, 42, 0.25)',
                  },
                },
                h('div', { style: { fontSize: '12.5px', fontWeight: '600', color: 'var(--text-primary)', marginBottom: '8px' } },
                  t('Paso 1 · Recibir código OTP de 6 dígitos (sin enlace localhost)', 'Step 1 · Receive 6-digit OTP code (no localhost link)')
                ),
                h(
                  'div',
                  { style: { display: 'flex', gap: '10px', alignItems: 'flex-end', flexWrap: 'wrap' } },
                  h('div', { class: 'form-field', style: { flex: '1 1 240px', marginBottom: '0' } }, h('label', { class: 'form-label' }, t('Correo de tu cuenta', 'Account email')), inEmail),
                  sendOtpBtn
                )
              ),
              h(
                'div',
                {
                  'data-cloud-otp-step': _cloudUiDraft.otpSent ? 'sent' : 'ready',
                  style: {
                    marginTop: '10px',
                    padding: '12px',
                    borderRadius: '10px',
                    border: `1px solid ${_cloudUiDraft.otpSent ? 'var(--accent)' : 'var(--border-subtle)'}`,
                    background: 'rgba(15, 23, 42, 0.25)',
                  },
                },
                h('div', { style: { fontSize: '12.5px', fontWeight: '600', color: 'var(--text-primary)', marginBottom: '8px' } },
                  t('Paso 2 · Ingresar código de 6 dígitos y nueva contraseña', 'Step 2 · Enter 6-digit code & new password')
                ),
                h(
                  'div',
                  { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '10px' } },
                  h('div', { class: 'form-field' }, h('label', { class: 'form-label' }, t('Código OTP (6 dígitos)', 'OTP code (6 digits)')), inOtpCode),
                  h('div', { class: 'form-field' }, h('label', { class: 'form-label' }, t('Nueva contraseña', 'New password')), inNewPass),
                  h('div', { class: 'form-field' }, h('label', { class: 'form-label' }, t('Confirmar contraseña', 'Confirm password')), inConfirmPass)
                ),
                h(
                  'div',
                  { style: { display: 'flex', justifyContent: 'flex-end', marginTop: '10px' } },
                  verifyOtpBtn
                )
              ),
            ]
          : [
              h(
                'div',
                { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px', marginTop: '12px' } },
                authMode === 'register'
                  ? h('div', { class: 'form-field' }, h('label', { class: 'form-label' }, t('Nombre del perfil', 'Profile name')), inName)
                  : null,
                h('div', { class: 'form-field' }, h('label', { class: 'form-label' }, t('Correo electrónico', 'Email')), inEmail),
                h('div', { class: 'form-field' }, h('label', { class: 'form-label' }, t('Contraseña', 'Password')), inPass)
              ),
              h(
                'label',
                {
                  style: {
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '8px',
                    marginTop: '10px',
                    fontSize: '12px',
                    color: 'var(--text-primary)',
                    cursor: 'pointer',
                  },
                },
                h('input', {
                  type: 'checkbox',
                  checked: _cloudUiDraft.keepLocalProgress !== false,
                  'data-keep-local-progress-chk': '1',
                  onChange: (ev) => {
                    _cloudUiDraft.keepLocalProgress = Boolean(ev.target.checked);
                  },
                }),
                h(
                  'span',
                  null,
                  t(
                    'Conservar y vincular mi progreso local actual (finanzas, tareas, Wiki y Strata) a esta cuenta al ingresar',
                    'Keep and merge my current local progress (finance, tasks, Wiki & Strata) into this account on sign-in'
                  )
                )
              ),
              h(
                'div',
                { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap', marginTop: '12px' } },
                h('span', { style: { fontSize: '11.5px', color: 'var(--text-muted)' } }, t('Token protegido en Windows Credential Manager + DPAPI (nunca en texto plano).', 'Token protected in Windows Credential Manager + DPAPI (never plaintext).')),
                submitBtn
              ),
            ];

        const authContainer = h(
          'div',
          {
            'data-cloud-auth-form': '1',
            onKeydown: (e) => {
              if (e.key !== 'Enter') return;
              e.preventDefault();
              if (authMode === 'recover') {
                if (_cloudUiDraft.otpCode && _cloudUiDraft.newPass) {
                  executeVerifyOtp();
                } else {
                  executeSendOtp();
                }
              } else {
                executeAuth(authMode);
              }
            },
          },
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' } },
            h(
              'div',
              null,
              h('h3', { style: { margin: '0', fontSize: '15px', color: 'var(--text-primary)' } }, t('Cuenta Global Apex + Strata (Supabase)', 'Global Apex + Strata Account (Supabase)')),
              h('p', { style: { margin: '4px 0 0', fontSize: '12.5px', color: 'var(--text-secondary)' } }, t('Inicia sesión para sincronizar Apex y Strata en la nube. Tus datos locales se conservan de forma segura.', 'Sign in to sync Apex & Strata in the cloud. Your local data stays safely preserved.'))
            ),
            h(
              'span',
              { class: `tag ${isSupaReady ? 'tag-cyan' : ''}` },
              isSupaReady
                ? t('Supabase conectado · Inicia sesión', 'Supabase ready · Sign in')
                : t('Modo Local Activo', 'Local Mode Active')
            )
          ),
          h(
            'div',
            { class: 'seg-group', style: { marginTop: '12px' } },
            ...modeActions.map((m) =>
              h(
                'button',
                {
                  type: 'button',
                  class: `seg-btn${authMode === m.id ? ' active' : ''}`,
                  [m.attr]: '1',
                  onClick: () => {
                    _cloudUiDraft.name = inName.value.trim();
                    _cloudUiDraft.email = inEmail.value.trim();
                    if (authMode !== 'recover') {
                      _cloudUiDraft.pass = inPass.value;
                    }
                    _cloudUiDraft.mode = m.id;
                    if (m.id !== 'recover') {
                      _cloudUiDraft.otpSent = false;
                    }
                    _cloudUiDraft.statusText = '';
                    renderAuthForm(m.id === 'register' && !_cloudUiDraft.name ? 'name' : 'email');
                  },
                },
                m.label
              )
            )
          ),
          ...authBody,
          feedbackBox
        );
        authFormCard.append(authContainer);

        if (focusField === 'name' && inName.isConnected) inName.focus();
        else if (focusField === 'pass' && inPass.isConnected) inPass.focus();
        else if (focusField === 'otp' && inOtpCode.isConnected) inOtpCode.focus();
        else if (focusField === 'newPass' && inNewPass.isConnected) inNewPass.focus();
        else if (focusField === 'confirmPass' && inConfirmPass.isConnected) inConfirmPass.focus();
        else if (focusField === 'email' && inEmail.isConnected) inEmail.focus();
      };
      renderAuthForm();
      return [authFormCard];
    };

    const buildPerformanceSection = () => {
      const savedMode = String(store.displayPrefs?.gpu_mode || 'standard_stable');
      let selectedMode = savedMode;
      const modeDefs = [
        {
          id: 'standard_stable',
          title: t('Estándar Estable (Predeterminado)', 'Stable Standard (Default)'),
          badge: t('Recomendado', 'Recommended'),
          icon: 'activity',
          flags: '--disable-direct-composition',
          desc: t(
            'Composición estable en QtWebEngine sin rasterización GPU agresiva. Elimina titileos manteniendo fluidez.',
            'Stable QtWebEngine compositing without aggressive GPU rasterization. Eliminates flicker smoothly.'
          ),
        },
        {
          id: 'angle_d3d11',
          title: t('Compatibilidad ANGLE (D3D11)', 'ANGLE Compatibility (D3D11)'),
          badge: 'Direct3D 11',
          icon: 'sliders',
          flags: '--use-angle=d3d11 --disable-direct-composition',
          desc: t(
            'Fuerza renderizado Direct3D 11 clásico para drivers gráficos integrados con inestabilidad en DXGI moderno.',
            'Forces classic Direct3D 11 backend for integrated graphics drivers with DXGI instability.'
          ),
        },
        {
          id: 'software_safe',
          title: t('Modo Seguro por Software', 'Software Safe Mode'),
          badge: 'CPU Render',
          icon: 'cpu',
          flags: 'AA_UseSoftwareOpenGL · --disable-gpu --disable-gpu-compositing',
          desc: t(
            'Desactiva por completo la aceleración GPU de Chromium. Ideal si persisten pantallazos negros al minimizar o restaurar.',
            'Completely disables Chromium GPU acceleration. Ideal if black flashes persist on minimize/restore.'
          ),
        },
      ];

      const statusNote = h(
        'span',
        { class: 'sub-hint', 'data-gpu-status-note': '1' },
        t(
          'Esta preferencia se guarda solo en este equipo (display_prefs.json) y nunca se sincroniza a la nube.',
          'This preference stays strictly local to this machine (display_prefs.json) and never syncs to cloud.'
        )
      );

      const gridHost = h('div', { class: 'settings-mode-grid', 'data-gpu-mode-grid': '1' });
      const restartBtn = h(
        'button',
        {
          type: 'button',
          class: 'btn btn-primary btn-sm',
          'data-gpu-save-restart': '1',
          onClick: async () => {
            restartBtn.disabled = true;
            saveOnlyBtn.disabled = true;
            try {
              const saved = await callSaveDisplayPrefs({ gpu_mode: selectedMode });
              if (saved?.display_prefs) store.displayPrefs = saved.display_prefs;
              showToast(t('Perfil guardado. Reiniciando AEGIS…', 'Profile saved. Restarting AEGIS…'), 'success', 1800);
              const res = await callRestartApplication();
              if (!res?.restarting) {
                showToast(
                  t('Guardado. Reinicia AEGIS manualmente para aplicar los flags.', 'Saved. Restart AEGIS manually to apply flags.'),
                  'info',
                  2600
                );
                restartBtn.disabled = false;
                saveOnlyBtn.disabled = false;
              }
            } catch (err) {
              restartBtn.disabled = false;
              saveOnlyBtn.disabled = false;
              showToast(err?.message || t('No se pudo guardar y reiniciar.', 'Could not save and restart.'), 'error');
            }
          },
        },
        iconSvg('refresh', 13),
        t('Guardar y reiniciar Apex', 'Save and restart Apex')
      );

      const saveOnlyBtn = h(
        'button',
        {
          type: 'button',
          class: 'btn btn-secondary btn-sm',
          'data-gpu-save-only': '1',
          onClick: async () => {
            saveOnlyBtn.disabled = true;
            try {
              const saved = await callSaveDisplayPrefs({ gpu_mode: selectedMode });
              if (saved?.display_prefs) store.displayPrefs = saved.display_prefs;
              renderCards();
              showToast(
                t('Preferencia gráfica guardada en este equipo. Se aplicará en el próximo inicio.', 'Graphics preference saved locally. Applies on next launch.'),
                'success',
                2400
              );
            } catch (err) {
              showToast(err?.message || t('No se pudo guardar el perfil gráfico.', 'Could not save graphics profile.'), 'error');
            } finally {
              saveOnlyBtn.disabled = false;
            }
          },
        },
        iconSvg('save', 13),
        t('Solo guardar', 'Save only')
      );

      const renderCards = () => {
        clear(gridHost);
        const storedNow = String(store.displayPrefs?.gpu_mode || 'standard_stable');
        modeDefs.forEach((opt) => {
          const isSelected = selectedMode === opt.id;
          const isStored = storedNow === opt.id;
          gridHost.appendChild(
            h(
              'button',
              {
                type: 'button',
                class: `settings-mode-card${isSelected ? ' active' : ''}`,
                'data-gpu-mode': opt.id,
                'aria-pressed': isSelected ? 'true' : 'false',
                onClick: () => {
                  selectedMode = opt.id;
                  renderCards();
                },
              },
              h(
                'div',
                { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', width: '100%' } },
                h(
                  'div',
                  { style: { display: 'flex', alignItems: 'center', gap: '7px' } },
                  iconSvg(opt.icon, 15),
                  h('strong', { style: { fontSize: '12.5px', color: 'var(--text-primary)', textAlign: 'left' } }, opt.title)
                ),
                h(
                  'span',
                  { class: isStored ? 'tag tag-emerald' : isSelected ? 'tag tag-cyan' : 'tag', style: { fontSize: '10px', flexShrink: '0' } },
                  isStored ? t('Activo en archivo', 'Saved Active') : isSelected ? t('Seleccionado', 'Selected') : opt.badge
                )
              ),
              h('span', { style: { fontSize: '11.5px', color: 'var(--text-secondary)', lineHeight: '1.38', textAlign: 'left' } }, opt.desc),
              h('span', { class: 'code-pill', style: { fontSize: '10px', alignSelf: 'flex-start', marginTop: '2px' } }, opt.flags)
            )
          );
        });
      };

      renderCards();
      queueMicrotask(async () => {
        try {
          const fresh = await callGetDisplayPrefs();
          const freshMode = fresh?.display_prefs?.gpu_mode;
          if (freshMode && freshMode !== store.displayPrefs?.gpu_mode && gridHost.isConnected) {
            store.displayPrefs = fresh.display_prefs;
            selectedMode = freshMode;
            renderCards();
          }
        } catch {
          // Silencioso en modo vista previa sin puente completo
        }
      });

      const perfPanel = h(
        'section',
        { class: 'settings-panel', id: 'settings-performance-gpu-panel', style: { gridColumn: '1 / -1' } },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' } },
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
            iconSvg('activity', 16),
            h('h2', { class: 'rsb-sec-title', style: { margin: '0' } }, t('Motor Gráfico y Estabilidad de Pantalla', 'Graphics Engine & Display Stability')),
            helpBtn(
              t('Motor Gráfico Local (PySide6 / Chromium)', 'Local Graphics Engine (PySide6 / Chromium)'),
              t(
                'Si notas parpadeos, cuadros negros al restaurar o titileo de tarjeta gráfica en Windows, elige un perfil compatible y reinicia Apex.',
                'If you notice flicker, black frames on restore, or GPU instability on Windows, choose a compatible profile and restart Apex.'
              ),
              [
                t('Estándar Estable funciona óptimo en la mayoría de PCs Windows sin sobrecarga de composición.', 'Stable Standard works best on most Windows PCs without compositor overhead.'),
                t('Modo Seguro por Software elimina por completo fallos de drivers GPU usando CPU.', 'Software Safe Mode bypasses GPU driver bugs completely using CPU rendering.'),
              ]
            )
          ),
          h('span', { class: 'tag tag-cyan' }, t('Local por equipo', 'Per-machine local'))
        ),
        statusNote,
        gridHost,
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '8px', flexWrap: 'wrap', marginTop: '4px' } },
          saveOnlyBtn,
          restartBtn
        )
      );

      return [perfPanel];
    };

    const buildModulesTogglePanel = () => {
      const pathsInfo = store.paths || {};
      const diskSizes = pathsInfo.module_sizes_mb || {};
      const modDefs = [
        {
          id: 'finance',
          label: t('Finanzas', 'Finances'),
          lottie: 'activity',
          installed: pathsInfo.finance_installed !== false,
          mb: Number(diskSizes.finance ?? 2.37),
          desc: t('Patrimonio, movimientos, BI personal, inflación y metas.', 'Net worth, ledger, personal BI, inflation & goals.'),
        },
        {
          id: 'growth',
          label: t('Desarrollo', 'Personal Growth'),
          lottie: 'explore',
          installed: pathsInfo.growth_installed !== false,
          mb: Number(diskSizes.growth ?? 0.45),
          desc: t('Hoy, Pomodoro, Timeline, Hábitos y Objetivos.', 'Today, Pomodoro, Timeline, Habits & Objectives.'),
        },
        {
          id: 'entertainment',
          label: t('Entretenimiento', 'Entertainment'),
          lottie: 'film',
          installed: pathsInfo.entertainment_installed !== false,
          mb: Number(diskSizes.entertainment ?? 0.25),
          desc: t('Catálogo a ancho completo, Vistas y favoritas, y Ruleta offline.', 'Full-width catalog, Watched & Favorites, and offline Roulette.'),
        },
        {
          id: 'wiki',
          label: t('Wiki / Códice', 'Wiki / Codex'),
          lottie: 'book',
          installed: pathsInfo.wiki_installed !== false,
          mb: Number(diskSizes.wiki ?? 0.32),
          desc: t('Fichas estructuradas, enlaces [[ ]] y grafo relacional.', 'Structured dossiers, [[ ]] links & relation graph.'),
        },
        {
          id: 'strata',
          label: 'Strata Studio',
          lottie: 'layers',
          installed: pathsInfo.strata_installed !== false,
          mb: Number(diskSizes.strata ?? 14.16),
          desc: t('Escritura por capas y manuscritos .strata.', 'Layered writing & .strata manuscripts.'),
        },
      ];
      return h(
        'section',
        { class: 'settings-panel', 'data-settings-modules-panel': '1', style: { gridColumn: '1 / -1' } },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap', marginBottom: '16px' } },
          h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: '3px' } },
            h('strong', { style: { fontSize: '15px' } }, t('Módulos de Apex instalados en este equipo', 'Apex modules installed on this PC')),
            h('span', { style: { fontSize: '12.5px', color: 'var(--text-secondary)' } }, t('Estado real en disco: puedes ocultar un módulo del Hub sin desinstalarlo, o liberar espacio con el instalador modular.', 'Actual on-disk status: hide a module from the Hub without uninstalling it, or free disk space via the modular installer.'))
          ),
          h('span', { class: 'tag tag-emerald' }, t('Tus datos en %APPDATA%\\Apex siempre se conservan', 'Your data in %APPDATA%\\Apex is always preserved'))
        ),
        h(
          'div',
          { class: 'settings-modules-grid', style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))', gap: '14px' } },
          ...modDefs.map((m) => {
            const visibleInHub = typeof stateMod.isModuleEnabled === 'function' ? stateMod.isModuleEnabled(m.id) : true;
            const mbLabel = m.mb >= 0.05 ? `${m.mb.toFixed(m.mb >= 10 ? 1 : 2)} MB` : '< 0.1 MB';
            return h(
              'article',
              {
                class: `settings-module-card${m.installed ? ' is-installed' : ' is-not-installed'}${!visibleInHub ? ' is-hidden-hub' : ''}`,
                'data-settings-module-card': m.id,
                'data-module-installed': m.installed ? '1' : '0',
              },
              h(
                'div',
                { class: 'settings-module-card-head' },
                h(
                  'div',
                  { class: 'settings-module-title-row' },
                  h('span', { class: 'settings-module-ico' }, lottieIcon(m.lottie, { size: 20, trigger: 'hover' })),
                  h('strong', { class: 'settings-module-name' }, m.label)
                ),
                h(
                  'span',
                  { class: `tag ${m.installed ? 'tag-emerald' : ''}`, 'data-module-status-badge': m.id },
                  m.installed ? `${t('Instalado', 'Installed')} · ${mbLabel}` : t('No instalado', 'Not installed')
                )
              ),
              h('p', { class: 'settings-module-desc' }, m.desc),
              h(
                'div',
                { class: 'settings-module-actions' },
                m.installed
                  ? [
                      h(
                        'button',
                        {
                          type: 'button',
                          class: `btn btn-sm ${visibleInHub ? '' : 'btn-primary'}`,
                          'data-settings-mod-toggle': m.id,
                          onClick: async () => {
                            const next = !visibleInHub;
                            if (typeof stateMod.setModuleEnabled === 'function') {
                              await stateMod.setModuleEnabled(m.id, next);
                              showToast(
                                next
                                  ? t(`${m.label} visible nuevamente en el Hub Solar.`, `${m.label} shown again in the Solar Hub.`)
                                  : t(`${m.label} oculto del Hub (sigue instalado en disco).`, `${m.label} hidden from Hub (still installed on disk).`),
                                'info',
                                2000
                              );
                              renderSettingsModule(container, tabParams);
                            }
                          },
                        },
                        visibleInHub ? t('Ocultar del Hub', 'Hide from Hub') : t('Mostrar en Hub', 'Show in Hub')
                      ),
                      h(
                        'button',
                        {
                          type: 'button',
                          class: 'btn btn-ghost btn-sm',
                          'data-settings-mod-uninstall': m.id,
                          onClick: () => {
                            showToast(
                              t(
                                `Para desinstalar ${m.label} y liberar ${mbLabel} reales en disco, ejecuta el instalador modular AEGIS_Setup.exe y desmarca "${m.label}" (tus datos no se borran).`,
                                `To uninstall ${m.label} and free ${mbLabel} on disk, run AEGIS_Setup.exe and uncheck "${m.label}" (your data stays intact).`
                              ),
                              'info',
                              4500
                            );
                          },
                        },
                        t('Desinstalar módulo', 'Uninstall module')
                      ),
                    ]
                  : [
                      h(
                        'button',
                        {
                          type: 'button',
                          class: 'btn btn-primary btn-sm',
                          'data-settings-mod-install': m.id,
                          onClick: () => {
                            showToast(
                              t(
                                `Ejecuta AEGIS_Setup.exe y marca "${m.label}" para instalar sus archivos locales en este equipo.`,
                                `Run AEGIS_Setup.exe and check "${m.label}" to install its local files on this PC.`
                              ),
                              'info',
                              4200
                            );
                          },
                        },
                        t('Instalar módulo', 'Install module')
                      ),
                    ]
              )
            );
          })
        )
      );
    };

    const buildApexAboutAndHudPanel = () =>
      h(
        'section',
        { class: 'settings-panel', style: { gridColumn: '1 / -1', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' } },
        h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: '3px' } },
          h('strong', { style: { fontSize: '14px' } }, 'Apex · Core Ag-47 (vNext)'),
          h('span', { style: { fontSize: '12px', color: 'var(--text-secondary)' } }, t('100% offline-first · Guardián p95 activo · Atajo HUD de FPS: Ctrl+Shift+F', '100% offline-first · Active p95 guardian · FPS HUD shortcut: Ctrl+Shift+F'))
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-sm',
            'data-settings-fps-hud-btn': '1',
            onClick: () => {
              window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F', ctrlKey: true, shiftKey: true, bubbles: true }));
              showToast(t('HUD de FPS alternado (Ctrl+Shift+F).', 'FPS HUD toggled (Ctrl+Shift+F).'), 'info', 1600);
            },
          },
          iconSvg('activity', 13),
          h('span', null, t('Alternar HUD de FPS (Ctrl+Shift+F)', 'Toggle FPS HUD (Ctrl+Shift+F)'))
        )
      );

    const buildWindowsDesktopPanel = () => {
      const rawDp = store.config?.desktop_prefs || {};
      const dp = {
        launch_on_startup: Boolean(rawDp.launch_on_startup),
        startup_mode: rawDp.startup_mode === 'minimized' ? 'minimized' : 'visible',
        minimize_to_tray_on_close: rawDp.minimize_to_tray_on_close !== false,
        native_notifications_enabled: rawDp.native_notifications_enabled !== false,
        quick_capture_enabled: rawDp.quick_capture_enabled !== false,
        quick_capture_hotkey: String(rawDp.quick_capture_hotkey || 'Ctrl+Alt+Space'),
      };

      const saveDesktopPatch = async (patch, toastMsg) => {
        const next = { ...dp, ...patch };
        try {
          const res = await dispatchAction('settings.update', { desktop_prefs: next }, { recordUndo: false });
          if (res?.config?.desktop_prefs) {
            store.config = { ...(store.config || {}), desktop_prefs: res.config.desktop_prefs };
          } else if (store.config) {
            store.config.desktop_prefs = next;
          }
          if (res?.autostart_status) store.autostartStatus = res.autostart_status;
          showToast(toastMsg, 'success', 2000);
          renderSettingsModule(container, tabParams);
        } catch (err) {
          showToast(err?.message || t('No se pudo actualizar la preferencia de Windows.', 'Could not save Windows preference.'), 'error', 2400);
        }
      };

      const startupModeSelect = h(
        'select',
        {
          class: 'select',
          'data-settings-startup-mode': '1',
          style: { width: 'auto', minWidth: '210px', paddingRight: '38px' },
          disabled: !dp.launch_on_startup,
          onChange: (ev) => {
            const val = ev.target.value === 'minimized' ? 'minimized' : 'visible';
            void saveDesktopPatch(
              { startup_mode: val },
              val === 'minimized'
                ? t('Al encender la PC, Apex arrancará minimizado en segundo plano.', 'Apex will start minimized to the tray on login.')
                : t('Al encender la PC, Apex abrirá visible en pantalla.', 'Apex will open visible on login.')
            );
          },
        },
        h('option', { value: 'visible', selected: dp.startup_mode === 'visible' }, t('Ventana visible al iniciar', 'Open visible window')),
        h('option', { value: 'minimized', selected: dp.startup_mode === 'minimized' }, t('Minimizado en segundo plano', 'Start minimized in tray'))
      );

      const quickCaptureHotkeys = ['Ctrl+Alt+Space', 'Ctrl+Shift+Space', 'Ctrl+Alt+Q', 'Ctrl+Alt+N', 'Alt+Shift+Space'];
      const quickCaptureSelect = h(
        'select',
        {
          class: 'select',
          'data-settings-quick-capture-hotkey': '1',
          style: { width: 'auto', minWidth: '170px', paddingRight: '38px' },
          disabled: !dp.quick_capture_enabled,
          onChange: (ev) => {
            const val = String(ev.target.value || 'Ctrl+Alt+Space');
            void saveDesktopPatch(
              { quick_capture_hotkey: val },
              t(`Atajo global actualizado a ${val}.`, `Global shortcut updated to ${val}.`)
            );
          },
        },
        ...quickCaptureHotkeys.map((hk) => h('option', { value: hk, selected: dp.quick_capture_hotkey === hk }, hk))
      );

      const makeToggleRow = ({ idAttr, title, desc, checked, onToggle, extraControl = null }) =>
        h(
          'div',
          {
            style: {
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '14px',
              flexWrap: 'wrap',
              padding: '12px 14px',
              borderRadius: '14px',
              background: 'var(--bg-2)',
            },
          },
          h(
            'div',
            { style: { flex: '1 1 260px', minWidth: '0', display: 'flex', flexDirection: 'column', gap: '2px' } },
            h('strong', { style: { fontSize: '13px', color: 'var(--text-primary)' } }, title),
            h('span', { class: 'sub-hint', style: { fontSize: '11.5px', lineHeight: '1.45' } }, desc)
          ),
          h(
            'div',
            { style: { display: 'inline-flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' } },
            extraControl,
            h(
              'button',
              {
                type: 'button',
                class: `vnext-pill-btn${checked ? ' is-accent' : ''}`,
                [idAttr]: '1',
                'aria-pressed': checked ? 'true' : 'false',
                onClick: () => onToggle(!checked),
              },
              checked ? t('Activado ✓', 'Enabled ✓') : t('Desactivado', 'Disabled')
            )
          )
        );

      return h(
        'section',
        {
          class: 'panel',
          'data-settings-windows-desktop': '1',
          style: { display: 'flex', flexDirection: 'column', gap: '12px' },
        },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' } },
          h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: '2px' } },
            h('h3', { class: 'panel-title', style: { margin: '0' } }, t('Windows, Bandeja y Captura Global', 'Windows Startup, Tray & Global Quick Capture')),
            h('span', { class: 'sub-hint', style: { fontSize: '12px' } }, t('Controlá el arranque automático, el minimizado a bandeja, las notificaciones nativas y la barra rápida global.', 'Manage Windows auto-start, minimize to tray, native notifications, and the global quick capture bar.'))
          ),
          h(
            'span',
            { class: 'code-pill' },
            dp.launch_on_startup
              ? t('Inicio con Windows activo', 'Windows startup ON')
              : t('Inicio manual', 'Manual launch')
          )
        ),
        makeToggleRow({
          idAttr: 'data-settings-autostart-toggle',
          title: t('Iniciar Apex automáticamente al encender la computadora', 'Launch Apex automatically when Windows starts'),
          desc: t('Se guarda en el usuario actual (HKCU\\...\\Run) sin permisos de administrador. Podés elegir si aparece visible o en la bandeja.', 'Saved per-user without admin rights. Choose whether it opens visible or in the tray.'),
          checked: dp.launch_on_startup,
          extraControl: startupModeSelect,
          onToggle: (nextVal) =>
            void saveDesktopPatch(
              { launch_on_startup: nextVal },
              nextVal
                ? t('Apex se iniciará automáticamente con Windows.', 'Apex will now launch with Windows.')
                : t('Inicio automático con Windows desactivado.', 'Windows auto-start disabled.')
            ),
        }),
        makeToggleRow({
          idAttr: 'data-settings-tray-close-toggle',
          title: t('Al cerrar (✕), mantener Apex en segundo plano', 'Keep Apex running in background when closed (✕)'),
          desc: t('En vez de cerrarse por completo, la ventana se oculta en la bandeja junto al reloj de Windows pausando el motor gráfico al 100%. Hacé clic en el ícono para restaurar Apex.', 'Hides to the system tray and suspends rendering completely. Click the tray icon to restore Apex.'),
          checked: dp.minimize_to_tray_on_close,
          onToggle: (nextVal) =>
            void saveDesktopPatch(
              { minimize_to_tray_on_close: nextVal },
              nextVal
                ? t('Al pulsar ✕, Apex quedará activo en la bandeja del sistema.', 'Closing now minimizes Apex to the system tray.')
                : t('Al pulsar ✕, Apex se cerrará por completo.', 'Closing will now exit Apex completely.')
            ),
        }),
        makeToggleRow({
          idAttr: 'data-settings-native-notify-toggle',
          title: t('Notificaciones nativas de Windows (Pomodoro y Radar crítico)', 'Native Windows Notifications (Pomodoro & Critical Radar)'),
          desc: t('Muestra avisos nativos del sistema al terminar una sesión Pomodoro o cuando tenés vencimientos críticos para hoy/mañana.', 'Shows native Windows notifications when a Pomodoro completes or critical due dates approach.'),
          checked: dp.native_notifications_enabled,
          onToggle: (nextVal) =>
            void saveDesktopPatch(
              { native_notifications_enabled: nextVal },
              nextVal
                ? t('Notificaciones nativas de Windows activadas.', 'Native Windows notifications enabled.')
                : t('Notificaciones nativas de Windows desactivadas.', 'Native Windows notifications disabled.')
            ),
        }),
        makeToggleRow({
          idAttr: 'data-settings-quick-capture-toggle',
          title: t('Captura Rápida Global desde cualquier aplicación', 'Global Quick Capture from any app'),
          desc: t('Abre una mini-barra nativa ultraliviana sin levantar la ventana principal para cargar gastos ("$4500 café"), ingresos ("+150000 sueldo") o tareas ("t: repasar") en 2 segundos.', 'Opens an ultralight native bar without waking the main window to log expenses, income, or tasks in 2 seconds.'),
          checked: dp.quick_capture_enabled,
          extraControl: h(
            'div',
            { style: { display: 'inline-flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
            quickCaptureSelect,
            h(
              'button',
              {
                type: 'button',
                class: 'vnext-pill-btn',
                'data-settings-quick-capture-test': '1',
                onClick: () => void dispatchAction('desktop.quick_capture.open', { prefill: '' }, { recordUndo: false, silent: true }).catch(() => {}),
              },
              t('Probar ahora', 'Try now')
            )
          ),
          onToggle: (nextVal) =>
            void saveDesktopPatch(
              { quick_capture_enabled: nextVal },
              nextVal
                ? t(`Captura Rápida Global activada (${dp.quick_capture_hotkey}).`, `Global Quick Capture enabled (${dp.quick_capture_hotkey}).`)
                : t('Captura Rápida Global desactivada.', 'Global Quick Capture disabled.')
            ),
        })
      );
    };

    const windowsDesktopPanel = buildWindowsDesktopPanel();

    const buildFoldGroup = (title, subtitle, children, defaultOpen = false, foldKey = '') => {
      const isOpen = foldKey && Object.prototype.hasOwnProperty.call(_settingsFoldOpenState, foldKey)
        ? Boolean(_settingsFoldOpenState[foldKey])
        : Boolean(defaultOpen);
      const det = h(
        'details',
        { class: 'settings-u-fold', open: isOpen ? true : undefined },
        h(
          'summary',
          { class: 'settings-u-fold-summary' },
          h(
            'div',
            { class: 'settings-u-fold-copy' },
            h('strong', null, title),
            subtitle ? h('span', null, subtitle) : null
          ),
          lucideIcon('chevron-down', 15)
        ),
        h('div', { class: 'settings-u-fold-body' }, ...children)
      );
      if (foldKey) {
        det.addEventListener('toggle', () => {
          _settingsFoldOpenState[foldKey] = Boolean(det.open);
        });
      }
      return det;
    };

    let sectionNodes;
    if (_activeSettingsSection === 'general') {
      sectionNodes = [profileMediaPanel, regionalPanel];
    } else if (_activeSettingsSection === 'appearance') {
      sectionNodes = [themeGalleryPanel, appearanceRightCol];
    } else if (_activeSettingsSection === 'desktop') {
      sectionNodes = [windowsDesktopPanel, modePanel, tutorialReplayPanel];
    } else if (_activeSettingsSection === 'modules_data') {
      sectionNodes = [
        buildModulesTogglePanel(),
        buildFoldGroup(
          t('Opciones de Strata Studio', 'Strata Studio options'),
          t('Diseño del editor, tipografía y preferencias avanzadas de documentos .strata.', 'Editor layout, typography, and advanced .strata preferences.'),
          [strataLayoutPanel, strataEditorPanel, ...strataExtendedPanels],
          Boolean(tabParams?.section === 'strata' || tabParams?.openStrata === true),
          'strata_options'
        ),
      ];
    } else if (_activeSettingsSection === 'backups_data') {
      sectionNodes = [
        buildApexVaultAndMirrorPanel({ onChanged: () => renderSettingsModule(container, tabParams) }),
        dailyBackupsPanel,
        buildFoldGroup(
          t('Historial de copias, auditoría y portabilidad', 'Backup history, audit & portability'),
          t('Snapshots anteriores, revisión de integridad y exportación CSV / JSON.', 'Previous snapshots, integrity audit, and CSV / JSON export.'),
          [backupsPanel, buildDataAuditPanel({ onChanged: () => renderSettingsModule(container, tabParams) }), portabilityPanel],
          false,
          'backups_history'
        ),
      ];
    } else if (_activeSettingsSection === 'account') {
      sectionNodes = [...buildCloudAccountSection()];
    } else if (_activeSettingsSection === 'security') {
      sectionNodes = [
        buildSecurityPinAndAuditPanel({ onChanged: () => renderSettingsModule(container, tabParams) }),
        securityPanel,
      ];
    } else if (_activeSettingsSection === 'system_perf') {
      sectionNodes = [
        ...buildPerformanceSection(),
        cachePanel,
        buildFoldGroup(
          t('Atajos de teclado e información del sistema', 'Keyboard shortcuts & system info'),
          t('Referencia rápida de atajos en Apex y Strata, más versión y diagnóstico.', 'Quick shortcut reference for Apex & Strata, plus version info.'),
          [buildApexAboutAndHudPanel(), shortcutsHeroPanel, shortcutsAegisPanel, shortcutsStrataPanel],
          false,
          'system_shortcuts'
        ),
      ];
    } else {
      sectionNodes = [profileMediaPanel, regionalPanel];
    }

    const contentGrid = h('div', { class: 'settings-grid settings-u-content' }, ...sectionNodes);

    const searchInput = h('input', {
      type: 'search',
      class: 'settings-u-search-inp',
      'data-settings-search': '1',
      placeholder: t('Buscar ajuste…', 'Search settings…'),
      onInput: (ev) => {
        const q = String(ev.target.value || '').trim().toLowerCase();
        // Filtrar ítems del sidebar + resaltar bloques coincidentes
        sidebarNav.querySelectorAll('.settings-u-nav-btn').forEach((btn) => {
          const kw = btn.getAttribute('data-sec-kw') || '';
          btn.classList.toggle('is-search-match', Boolean(q && kw.includes(q)));
        });
        Array.from(contentGrid.children).forEach((node) => {
          if (!q) {
            node.style.display = '';
            return;
          }
          const txt = String(node.textContent || '').toLowerCase();
          node.style.display = txt.includes(q) ? '' : 'none';
        });
      },
    });

    const sidebarNav = h(
      'nav',
      {
        class: 'settings-u-nav',
        role: 'tablist',
        'aria-label': t('Secciones de Ajustes', 'Settings sections'),
      },
      ...sectionDefs.map((sec) => {
        const isActive = _activeSettingsSection === sec.id;
        return h(
          'button',
          {
            type: 'button',
            role: 'tab',
            class: `settings-u-nav-btn${isActive ? ' is-active active' : ''}`,
            'data-settings-section': sec.id,
            'data-sec-kw': `${sec.label.toLowerCase()} ${sec.keywords}`,
            'aria-selected': isActive ? 'true' : 'false',
            onClick: () => {
              const changedSec = _activeSettingsSection !== sec.id;
              _activeSettingsSection = sec.id;
              if (tabParams && typeof tabParams === 'object') {
                tabParams.section = sec.id;
              }
              renderSettingsModule(container, tabParams);
              if (changedSec) {
                const mainPane = container.querySelector('.settings-u-main');
                if (mainPane) mainPane.scrollTop = 0;
              }
              window.requestAnimationFrame(() => {
                if (changedSec) {
                  const mainPane = container.querySelector('.settings-u-main');
                  if (mainPane) mainPane.scrollTop = 0;
                }
                const grid = container.querySelector('.settings-grid');
                if (grid && typeof window.__aegisAnimateCategorySwap === 'function') {
                  window.__aegisAnimateCategorySwap(grid);
                }
              });
            },
          },
          h(
            'span',
            { class: 'settings-u-nav-ico', 'aria-hidden': 'true' },
            sec.icon === 'user' || sec.icon === 'shield' || sec.icon === 'cloud'
              ? iconSvg(sec.icon, 15)
              : lucideIcon(sec.icon, 16)
          ),
          h('span', { class: 'settings-u-nav-lbl' }, sec.label),
          sec.badge ? h('span', { class: 'settings-u-nav-badge vnext-num' }, sec.badge) : null
        );
      })
    );

    const sidebarEl = h(
      'aside',
      { class: 'settings-u-sidebar', 'data-settings-sidebar': '1' },
      h(
        'div',
        { class: 'settings-u-brand-card' },
        opAvatarUrl
          ? h('img', { src: opAvatarUrl, alt: '', class: 'settings-u-avatar' })
          : h('span', { class: 'settings-u-avatar-fallback' }, iconSvg('crest-hub', 17)),
        h(
          'div',
          { class: 'settings-u-brand-copy' },
          h('strong', null, opMeta.name || cloudUserMeta?.name || 'Apex'),
          h('span', null, cloudUserMeta?.email || t('Espacio local offline', 'Offline local workspace'))
        )
      ),
      h(
        'div',
        { class: 'settings-u-head-row' },
        h('span', { class: 'settings-u-kicker' }, t('Ajustes', 'Settings'))
      ),
      h(
        'div',
        { class: 'settings-u-search-wrap' },
        lucideIcon('search', 14),
        searchInput
      ),
      sidebarNav
    );

    const mainStage = h(
      'main',
      { class: 'settings-u-main' },
      h(
        'header',
        { class: 'settings-u-stage-header' },
        h(
          'div',
          { class: 'settings-u-stage-titles' },
          h('h1', { class: 'settings-u-stage-title' }, activeSectionMeta.label),
          h('p', { class: 'settings-u-stage-sub' }, activeSectionMeta.subtitle)
        ),
        h(
          'div',
          { class: 'settings-u-stage-actions' },
          helpBtn(
            t('Centro de Ajustes Apex', 'Apex Settings Center'),
            t(
              'Personalizá apariencia, módulos, privacidad, sincronización en la nube y rendimiento desde un panel limpio.',
              'Customize appearance, modules, privacy, cloud sync, and performance from one clean panel.'
            ),
            [
              t('Usá el buscador del panel izquierdo para filtrar cualquier ajuste al instante.', 'Use the left sidebar search to filter any setting instantly.'),
              t('Tus cambios se guardan localmente de forma automática.', 'All changes are saved locally automatically.'),
            ]
          )
        )
      ),
      contentGrid
    );

    const page = h(
      'div',
      { class: 'settings-u-shell', 'data-settings-untitled': '1' },
      sidebarEl,
      mainStage
    );

    container.appendChild(page);
  });
}
