/**
 * Apex Offline Lottie Icon Engine (100% local via ui/vendor/lottie/lottie_light.min.js + ui/assets/lottie/lottie-registry.js).
 * - Zero network requests, zero fetch(), strict CSP connect-src 'none' & zero innerHTML compliant.
 * - Adapts monochrome useanimations icons to currentColor across all light/dark themes, while keeping Noto multicolor icons vivid.
 * - Syncs with <html data-motion="live|subtle|off"> and pauses 100% when document.hidden or data-motion-paused="1".
 */

import { h } from '../dom.js';
import { LOTTIE_DATA as VENDOR_LOTTIE_DATA } from '../../assets/lottie/lottie-registry.js';

// Ícono Lottie vectorial 100% offline exclusivo para Finanzas -> Stock y Despensa (caja/despensa 3D animada)
const PANTRY_BOX_LOTTIE = {
  v: '5.8.1',
  fr: 60,
  ip: 0,
  op: 72,
  w: 512,
  h: 512,
  nm: 'pantry_box',
  ddd: 0,
  assets: [],
  layers: [
    {
      ddd: 0, ind: 1, ty: 4, nm: 'lid_top', sr: 1,
      ks: {
        o: { a: 0, k: 100 },
        r: { a: 1, k: [
          { t: 0, s: [0], i: { x: [0.42], y: [1] }, o: { x: [0.58], y: [0] } },
          { t: 24, s: [-6], i: { x: [0.42], y: [1] }, o: { x: [0.58], y: [0] } },
          { t: 48, s: [3], i: { x: [0.42], y: [1] }, o: { x: [0.58], y: [0] } },
          { t: 72, s: [0] },
        ] },
        p: { a: 1, k: [
          { t: 0, s: [256, 178, 0], i: { x: [0.42], y: [1] }, o: { x: [0.58], y: [0] } },
          { t: 28, s: [256, 146, 0], i: { x: [0.42], y: [1] }, o: { x: [0.58], y: [0] } },
          { t: 56, s: [256, 180, 0], i: { x: [0.42], y: [1] }, o: { x: [0.58], y: [0] } },
          { t: 72, s: [256, 178, 0] },
        ] },
        a: { a: 0, k: [256, 178, 0] },
        s: { a: 0, k: [100, 100, 100] },
      },
      ao: 0,
      shapes: [
        {
          ty: 'gr', nm: 'top_face',
          it: [
            { ty: 'sh', ks: { a: 0, k: { c: true, v: [[256, 86], [420, 168], [256, 250], [92, 168]], i: [[0,0],[0,0],[0,0],[0,0]], o: [[0,0],[0,0],[0,0],[0,0]] } } },
            { ty: 'fl', c: { a: 0, k: [0.992, 0.788, 0.435, 1] }, o: { a: 0, k: 100 } },
            { ty: 'st', c: { a: 0, k: [1, 0.92, 0.72, 1] }, o: { a: 0, k: 85 }, w: { a: 0, k: 8 }, lc: 2, lj: 2 },
            { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } },
          ],
        },
        {
          ty: 'gr', nm: 'seal_ribbon',
          it: [
            { ty: 'sh', ks: { a: 0, k: { c: true, v: [[214, 107], [298, 149], [256, 170], [172, 128]], i: [[0,0],[0,0],[0,0],[0,0]], o: [[0,0],[0,0],[0,0],[0,0]] } } },
            { ty: 'fl', c: { a: 0, k: [0.16, 0.80, 0.60, 1] }, o: { a: 0, k: 100 } },
            { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } },
          ],
        },
      ],
      ip: 0, op: 72, st: 0, bm: 0,
    },
    {
      ddd: 0, ind: 2, ty: 4, nm: 'crate_body', sr: 1,
      ks: {
        o: { a: 0, k: 100 },
        r: { a: 0, k: 0 },
        p: { a: 0, k: [256, 290, 0] },
        a: { a: 0, k: [256, 290, 0] },
        s: { a: 1, k: [
          { t: 0, s: [100, 100, 100], i: { x: [0.42,0.42,0.42], y: [1,1,1] }, o: { x: [0.58,0.58,0.58], y: [0,0,0] } },
          { t: 28, s: [103, 97, 100], i: { x: [0.42,0.42,0.42], y: [1,1,1] }, o: { x: [0.58,0.58,0.58], y: [0,0,0] } },
          { t: 56, s: [99, 102, 100], i: { x: [0.42,0.42,0.42], y: [1,1,1] }, o: { x: [0.58,0.58,0.58], y: [0,0,0] } },
          { t: 72, s: [100, 100, 100] },
        ] },
      },
      ao: 0,
      shapes: [
        {
          ty: 'gr', nm: 'left_face',
          it: [
            { ty: 'sh', ks: { a: 0, k: { c: true, v: [[92, 178], [256, 260], [256, 434], [92, 352]], i: [[0,0],[0,0],[0,0],[0,0]], o: [[0,0],[0,0],[0,0],[0,0]] } } },
            { ty: 'fl', c: { a: 0, k: [0.898, 0.584, 0.231, 1] }, o: { a: 0, k: 100 } },
            { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } },
          ],
        },
        {
          ty: 'gr', nm: 'right_face',
          it: [
            { ty: 'sh', ks: { a: 0, k: { c: true, v: [[256, 260], [420, 178], [420, 352], [256, 434]], i: [[0,0],[0,0],[0,0],[0,0]], o: [[0,0],[0,0],[0,0],[0,0]] } } },
            { ty: 'fl', c: { a: 0, k: [0.741, 0.416, 0.137, 1] }, o: { a: 0, k: 100 } },
            { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } },
          ],
        },
        {
          ty: 'gr', nm: 'shelf_label',
          it: [
            { ty: 'sh', ks: { a: 0, k: { c: true, v: [[132, 268], [218, 311], [218, 349], [132, 306]], i: [[0,0],[0,0],[0,0],[0,0]], o: [[0,0],[0,0],[0,0],[0,0]] } } },
            { ty: 'fl', c: { a: 0, k: [0.98, 0.96, 0.90, 1] }, o: { a: 0, k: 95 } },
            { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } },
          ],
        },
        {
          ty: 'gr', nm: 'emerald_tag',
          it: [
            { ty: 'sh', ks: { a: 0, k: { c: true, v: [[296, 294], [380, 252], [380, 286], [296, 328]], i: [[0,0],[0,0],[0,0],[0,0]], o: [[0,0],[0,0],[0,0],[0,0]] } } },
            { ty: 'fl', c: { a: 0, k: [0.20, 0.83, 0.60, 1] }, o: { a: 0, k: 100 } },
            { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } },
          ],
        },
      ],
      ip: 0, op: 72, st: 0, bm: 0,
    },
    {
      ddd: 0, ind: 3, ty: 4, nm: 'ground_shadow', sr: 1,
      ks: { o: { a: 0, k: 28 }, r: { a: 0, k: 0 }, p: { a: 0, k: [256, 456, 0] }, a: { a: 0, k: [0, 0, 0] }, s: { a: 0, k: [100, 100, 100] } },
      ao: 0,
      shapes: [
        { ty: 'el', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [300, 56] } },
        { ty: 'fl', c: { a: 0, k: [0.05, 0.08, 0.14, 1] }, o: { a: 0, k: 100 } },
      ],
      ip: 0, op: 72, st: 0, bm: 0,
    },
  ],
  markers: [{ tm: 0, cm: 'rest', dr: 0 }],
};

// Ícono Lottie vectorial 100% offline exclusivo para Desarrollo Personal -> Currículum / CV
const CV_RESUME_LOTTIE = {
  v: '5.8.1',
  fr: 60,
  ip: 0,
  op: 72,
  w: 512,
  h: 512,
  nm: 'cv_doc',
  ddd: 0,
  assets: [],
  layers: [
    {
      ddd: 0, ind: 1, ty: 4, nm: 'cv_badge', sr: 1,
      ks: {
        o: { a: 0, k: 100 },
        r: { a: 1, k: [
          { t: 0, s: [0], i: { x: [0.42], y: [1] }, o: { x: [0.58], y: [0] } },
          { t: 36, s: [8], i: { x: [0.42], y: [1] }, o: { x: [0.58], y: [0] } },
          { t: 72, s: [0] },
        ] },
        p: { a: 1, k: [
          { t: 0, s: [358, 134, 0], i: { x: [0.42], y: [1] }, o: { x: [0.58], y: [0] } },
          { t: 36, s: [358, 118, 0], i: { x: [0.42], y: [1] }, o: { x: [0.58], y: [0] } },
          { t: 72, s: [358, 134, 0] },
        ] },
        a: { a: 0, k: [0, 0, 0] },
        s: { a: 0, k: [100, 100, 100] },
      },
      ao: 0,
      shapes: [
        { ty: 'el', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [108, 108] } },
        { ty: 'fl', c: { a: 0, k: [0.22, 0.74, 0.97, 1] }, o: { a: 0, k: 100 } },
        { ty: 'el', p: { a: 0, k: [0, -8] }, s: { a: 0, k: [34, 34] } },
        { ty: 'fl', c: { a: 0, k: [0.98, 0.99, 1, 1] }, o: { a: 0, k: 100 } },
      ],
      ip: 0, op: 72, st: 0, bm: 0,
    },
    {
      ddd: 0, ind: 2, ty: 4, nm: 'paper_sheet', sr: 1,
      ks: {
        o: { a: 0, k: 100 },
        r: { a: 0, k: 0 },
        p: { a: 1, k: [
          { t: 0, s: [244, 266, 0], i: { x: [0.42], y: [1] }, o: { x: [0.58], y: [0] } },
          { t: 36, s: [244, 254, 0], i: { x: [0.42], y: [1] }, o: { x: [0.58], y: [0] } },
          { t: 72, s: [244, 266, 0] },
        ] },
        a: { a: 0, k: [0, 0, 0] },
        s: { a: 0, k: [100, 100, 100] },
      },
      ao: 0,
      shapes: [
        { ty: 'rc', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [292, 376] }, r: { a: 0, k: 34 } },
        { ty: 'fl', c: { a: 0, k: [0.94, 0.96, 1.0, 1] }, o: { a: 0, k: 100 } },
        { ty: 'st', c: { a: 0, k: [0.506, 0.549, 0.973, 1] }, o: { a: 0, k: 95 }, w: { a: 0, k: 12 }, lc: 2, lj: 2 },
        { ty: 'rc', p: { a: 0, k: [-30, -96] }, s: { a: 0, k: [148, 26] }, r: { a: 0, k: 13 } },
        { ty: 'fl', c: { a: 0, k: [0.388, 0.40, 0.945, 1] }, o: { a: 0, k: 100 } },
        { ty: 'rc', p: { a: 0, k: [0, -24] }, s: { a: 0, k: [208, 20] }, r: { a: 0, k: 10 } },
        { ty: 'fl', c: { a: 0, k: [0.58, 0.64, 0.72, 1] }, o: { a: 0, k: 85 } },
        { ty: 'rc', p: { a: 0, k: [-14, 32] }, s: { a: 0, k: [180, 20] }, r: { a: 0, k: 10 } },
        { ty: 'fl', c: { a: 0, k: [0.58, 0.64, 0.72, 1] }, o: { a: 0, k: 75 } },
        { ty: 'rc', p: { a: 0, k: [-32, 92] }, s: { a: 0, k: [144, 22] }, r: { a: 0, k: 11 } },
        { ty: 'fl', c: { a: 0, k: [0.20, 0.83, 0.60, 1] }, o: { a: 0, k: 100 } },
      ],
      ip: 0, op: 72, st: 0, bm: 0,
    },
  ],
  markers: [{ tm: 0, cm: 'rest', dr: 0 }],
};

// Ícono Lottie vectorial 100% offline exclusivo para Finanzas -> Archivo Mensual (carpeta archivadora 3D con hojas mensuales animadas)
const ARCHIVE_FOLDER_LOTTIE = {
  v: '5.8.1',
  fr: 60,
  ip: 0,
  op: 72,
  w: 512,
  h: 512,
  nm: 'archive_folder',
  ddd: 0,
  assets: [],
  layers: [
    {
      ddd: 0, ind: 1, ty: 4, nm: 'front_flap', sr: 1,
      ks: {
        o: { a: 0, k: 100 },
        r: { a: 1, k: [
          { t: 0, s: [0], i: { x: [0.42], y: [1] }, o: { x: [0.58], y: [0] } },
          { t: 30, s: [4], i: { x: [0.42], y: [1] }, o: { x: [0.58], y: [0] } },
          { t: 72, s: [0] },
        ] },
        p: { a: 1, k: [
          { t: 0, s: [256, 306, 0], i: { x: [0.42], y: [1] }, o: { x: [0.58], y: [0] } },
          { t: 30, s: [256, 318, 0], i: { x: [0.42], y: [1] }, o: { x: [0.58], y: [0] } },
          { t: 72, s: [256, 306, 0] },
        ] },
        a: { a: 0, k: [0, 0, 0] },
        s: { a: 0, k: [100, 100, 100] },
      },
      ao: 0,
      shapes: [
        { ty: 'rc', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [380, 224] }, r: { a: 0, k: 34 } },
        { ty: 'fl', c: { a: 0, k: [0.96, 0.68, 0.22, 1] }, o: { a: 0, k: 100 } },
        { ty: 'st', c: { a: 0, k: [1.0, 0.87, 0.52, 1] }, o: { a: 0, k: 90 }, w: { a: 0, k: 10 }, lc: 2, lj: 2 },
        { ty: 'rc', p: { a: 0, k: [0, -8] }, s: { a: 0, k: [128, 34] }, r: { a: 0, k: 17 } },
        { ty: 'fl', c: { a: 0, k: [0.99, 0.94, 0.80, 1] }, o: { a: 0, k: 95 } },
      ],
      ip: 0, op: 72, st: 0, bm: 0,
    },
    {
      ddd: 0, ind: 2, ty: 4, nm: 'month_sheet_front', sr: 1,
      ks: {
        o: { a: 0, k: 100 },
        r: { a: 1, k: [
          { t: 0, s: [-2], i: { x: [0.42], y: [1] }, o: { x: [0.58], y: [0] } },
          { t: 30, s: [3], i: { x: [0.42], y: [1] }, o: { x: [0.58], y: [0] } },
          { t: 72, s: [-2] },
        ] },
        p: { a: 1, k: [
          { t: 0, s: [262, 222, 0], i: { x: [0.42], y: [1] }, o: { x: [0.58], y: [0] } },
          { t: 30, s: [262, 174, 0], i: { x: [0.42], y: [1] }, o: { x: [0.58], y: [0] } },
          { t: 72, s: [262, 222, 0] },
        ] },
        a: { a: 0, k: [0, 0, 0] },
        s: { a: 0, k: [100, 100, 100] },
      },
      ao: 0,
      shapes: [
        { ty: 'rc', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [272, 176] }, r: { a: 0, k: 22 } },
        { ty: 'fl', c: { a: 0, k: [0.96, 0.98, 1.0, 1] }, o: { a: 0, k: 100 } },
        { ty: 'rc', p: { a: 0, k: [0, -52] }, s: { a: 0, k: [232, 32] }, r: { a: 0, k: 12 } },
        { ty: 'fl', c: { a: 0, k: [0.22, 0.74, 0.97, 1] }, o: { a: 0, k: 100 } },
        { ty: 'rc', p: { a: 0, k: [-36, 2] }, s: { a: 0, k: [152, 20] }, r: { a: 0, k: 10 } },
        { ty: 'fl', c: { a: 0, k: [0.20, 0.83, 0.60, 1] }, o: { a: 0, k: 100 } },
      ],
      ip: 0, op: 72, st: 0, bm: 0,
    },
    {
      ddd: 0, ind: 3, ty: 4, nm: 'folder_back', sr: 1,
      ks: {
        o: { a: 0, k: 100 },
        r: { a: 0, k: 0 },
        p: { a: 0, k: [256, 256, 0] },
        a: { a: 0, k: [0, 0, 0] },
        s: { a: 0, k: [100, 100, 100] },
      },
      ao: 0,
      shapes: [
        { ty: 'rc', p: { a: 0, k: [-94, -120] }, s: { a: 0, k: [164, 68] }, r: { a: 0, k: 22 } },
        { ty: 'fl', c: { a: 0, k: [0.80, 0.49, 0.12, 1] }, o: { a: 0, k: 100 } },
        { ty: 'rc', p: { a: 0, k: [0, 14] }, s: { a: 0, k: [376, 286] }, r: { a: 0, k: 34 } },
        { ty: 'fl', c: { a: 0, k: [0.82, 0.51, 0.13, 1] }, o: { a: 0, k: 100 } },
      ],
      ip: 0, op: 72, st: 0, bm: 0,
    },
  ],
  markers: [{ tm: 0, cm: 'rest', dr: 0 }],
};

const LOTTIE_DATA = {
  ...VENDOR_LOTTIE_DATA,
  pantry_box: PANTRY_BOX_LOTTIE,
  cv_doc: CV_RESUME_LOTTIE,
  archive_folder: ARCHIVE_FOLDER_LOTTIE,
};

export const LOTTIE_ICON_NAMES = Object.freeze(Object.keys(LOTTIE_DATA));
const MULTICOLOR_ICONS = new Set([
  'fire',
  'sparkles',
  'money_bag',
  'cv_doc',
  'money_wings',
  'bullseye',
  'banknote',
  'chart_up',
  'heart_color',
  'zap_color',
  'alarm_color',
  'hourglass',
  'rocket',
  'clapper',
  'eyes_color',
  'star_color',
  'game_die',
  'gamepad',
  'roulette_color',
  'book_color',
  'globe_color',
  'gear_color',
  'search_color',
  'palette_color',
  'puzzle_color',
  'cloud_color',
  'user_color',
  'lock_color',
  'pen_color',
  'pantry_box',
  'archive_folder',
]);

// Upgrade any legacy monochrome useanimations key seamlessly to its vibrant full-color Noto Animated Emoji
const COLOR_UPGRADE_MAP = Object.freeze({
  activity: 'money_bag',
  barChart: 'chart_up',
  book: 'book_color',
  calendar: 'hourglass',
  clock: 'alarm_color',
  cloud: 'cloud_color',
  cpu: 'zap_color',
  creditCard: 'banknote',
  disc: 'roulette_color',
  dollar: 'money_wings',
  explore: 'rocket',
  film: 'clapper',
  gamepad: 'game_die',
  heart: 'heart_color',
  layers: 'puzzle_color',
  play: 'eyes_color',
  search: 'search_color',
  settings: 'gear_color',
  star: 'star_color',
  target: 'bullseye',
  trending: 'chart_up',
  user: 'user_color',
  visibility: 'eyes_color',
});

// Only habit flame loops continuously in `live` mode; topbar sparkles animate cleanly on hover to avoid 60 FPS topbar repaints
const DEFAULT_LOOP_ICONS = new Set(['fire']);

// Registry of live mounted instances: Map<HTMLElement, { anim, name, trigger, hoverHost, playing, onEnter, onLeave }>
const _instances = new Map();
let _observerStarted = false;
let _scanScheduled = false;

function cloneAnimData(name) {
  const src = LOTTIE_DATA[name];
  if (!src) return null;
  try {
    if (typeof structuredClone === 'function') return structuredClone(src);
    return JSON.parse(JSON.stringify(src));
  } catch (_) {
    return null;
  }
}

function getMotionMode() {
  const root = document.documentElement;
  if (!root) return 'live';
  if (document.hidden || root.dataset.motionPaused === '1') return 'paused';
  if (document.body?.classList?.contains('gpu-software-safe')) return 'subtle';
  const m = root.dataset.motion || 'live';
  if (m === 'off' || m === 'subtle') return m;
  return 'live';
}

function isHostActive(el, hoverHost) {
  const target = hoverHost || el;
  if (!target) return false;
  return Boolean(
    target.classList?.contains('active') ||
      target.classList?.contains('is-active') ||
      target.getAttribute?.('aria-selected') === 'true' ||
      target.getAttribute?.('aria-pressed') === 'true'
  );
}

function syncInstancePlayback(el, rec, forceHover = false) {
  if (!rec || !rec.anim) return;
  const mode = getMotionMode();
  if (mode === 'paused') {
    if (rec.playing) {
      try {
        rec.anim.pause();
      } catch (_) {}
      rec.playing = false;
    }
    el.dataset.lottiePlaying = '0';
    return;
  }

  if (mode === 'off' || mode === 'subtle') {
    try {
      rec.anim.goToAndStop(rec.idleFrame, true);
    } catch (_) {}
    rec.playing = false;
    el.dataset.lottiePlaying = '0';
    return;
  }

  // mode === 'live'
  const active = isHostActive(el, rec.hoverHost);
  if (rec.trigger === 'loop') {
    rec.anim.loop = true;
    if (!rec.playing) {
      try {
        rec.anim.play();
      } catch (_) {}
      rec.playing = true;
    }
    el.dataset.lottiePlaying = '1';
    return;
  }

  if (rec.trigger === 'active') {
    if (active || forceHover) {
      rec.anim.loop = true;
      if (!rec.playing) {
        try {
          rec.anim.play();
        } catch (_) {}
        rec.playing = true;
      }
      el.dataset.lottiePlaying = '1';
    } else {
      try {
        rec.anim.goToAndStop(rec.idleFrame, true);
      } catch (_) {}
      rec.playing = false;
      el.dataset.lottiePlaying = '0';
    }
    return;
  }

  // trigger === 'hover' (also gives a gentle loop when active tab is selected)
  if (forceHover) {
    rec.anim.loop = false;
    try {
      rec.anim.goToAndPlay(0, true);
    } catch (_) {}
    rec.playing = true;
    el.dataset.lottiePlaying = '1';
  } else if (active) {
    rec.anim.loop = true;
    if (!rec.playing) {
      try {
        rec.anim.play();
      } catch (_) {}
      rec.playing = true;
    }
    el.dataset.lottiePlaying = '1';
  } else {
    try {
      rec.anim.goToAndStop(rec.idleFrame, true);
    } catch (_) {}
    rec.playing = false;
    el.dataset.lottiePlaying = '0';
  }
}

export function syncAllLottiePlayback() {
  for (const [el, rec] of Array.from(_instances.entries())) {
    if (!el.isConnected) {
      destroyLottieInstance(el);
      continue;
    }
    syncInstancePlayback(el, rec, false);
  }
}

function destroyLottieInstance(el) {
  const rec = _instances.get(el);
  if (!rec) return;
  try {
    if (rec.hoverHost && rec.onEnter) rec.hoverHost.removeEventListener('mouseenter', rec.onEnter);
    if (rec.hoverHost && rec.onLeave) rec.hoverHost.removeEventListener('mouseleave', rec.onLeave);
  } catch (_) {}
  try {
    rec.anim?.destroy?.();
  } catch (_) {}
  _instances.delete(el);
  if (el.dataset) {
    el.dataset.lottieMounted = '0';
    el.dataset.lottiePlaying = '0';
  }
}

function mountOneLottieElement(el) {
  if (!el || !el.isConnected) return false;
  const name = el.getAttribute('data-lottie') || '';
  if (!name || !LOTTIE_DATA[name]) return false;

  const existing = _instances.get(el);
  if (existing && existing.name === name) {
    syncInstancePlayback(el, existing, false);
    return true;
  }
  if (existing) destroyLottieInstance(el);

  const lottieLib = window.lottie || window.bodymovin;
  if (!lottieLib || typeof lottieLib.loadAnimation !== 'function') return false;

  const animData = cloneAnimData(name);
  if (!animData) return false;

  // Clear container safely without innerHTML
  while (el.firstChild) el.removeChild(el.firstChild);

  const trigger = el.getAttribute('data-lottie-trigger') || (DEFAULT_LOOP_ICONS.has(name) ? 'loop' : 'hover');
  const speed = Number(el.getAttribute('data-lottie-speed')) || (name === 'fire' ? 0.92 : 0.85);
  const isMulti = MULTICOLOR_ICONS.has(name);
  el.classList.add('apex-lottie-icon', isMulti ? 'is-multicolor' : 'is-tintable');

  const anim = lottieLib.loadAnimation({
    container: el,
    renderer: 'svg',
    loop: trigger === 'loop',
    autoplay: false,
    animationData: animData,
    rendererSettings: {
      preserveAspectRatio: 'xMidYMid meet',
      progressiveLoad: false,
      hideOnTransparent: true,
    },
  });
  try {
    anim.setSpeed(speed);
  } catch (_) {}

  // Pick a crisp representative idle frame (puzzle_color/box rests centered at frame 0; fire/sparkles shine mid-cycle)
  const totalFrames = Number(animData.op || 30);
  const IDLE_FRAME_ZERO = new Set(['puzzle_color', 'gear_color', 'book_color', 'globe_color', 'clapper', 'eyes_color', 'lock_color', 'user_color', 'cloud_color', 'pen_color']);
  const idleFrame = name === 'fire'
    ? Math.min(18, Math.floor(totalFrames * 0.35))
    : IDLE_FRAME_ZERO.has(name)
      ? 0
      : isMulti
        ? Math.max(1, Math.min(Math.floor(totalFrames * 0.28), totalFrames - 2))
        : 0;

  const hoverHost = el.closest('button, a, .nav-item, .app-bento-pill-tab, .settings-bento-tab, .kpi-card') || el;
  const rec = {
    anim,
    name,
    trigger,
    hoverHost,
    idleFrame,
    playing: false,
    onEnter: null,
    onLeave: null,
  };

  if (trigger === 'hover' || trigger === 'active') {
    rec.onEnter = () => syncInstancePlayback(el, rec, true);
    rec.onLeave = () => syncInstancePlayback(el, rec, false);
    hoverHost.addEventListener('mouseenter', rec.onEnter, { passive: true });
    hoverHost.addEventListener('mouseleave', rec.onLeave, { passive: true });
    try {
      anim.addEventListener('complete', () => {
        if (!rec.anim?.loop) {
          try {
            rec.anim.goToAndStop(rec.idleFrame, true);
          } catch (_) {}
          rec.playing = false;
          el.dataset.lottiePlaying = '0';
        }
      });
    } catch (_) {}
  }

  _instances.set(el, rec);
  el.dataset.lottieMounted = '1';
  syncInstancePlayback(el, rec, false);
  return true;
}

export function pruneDetachedLottieIcons() {
  for (const el of Array.from(_instances.keys())) {
    if (!el.isConnected) destroyLottieInstance(el);
  }
}

export function mountLottieIcons(root = document) {
  // Prune detached instances first
  pruneDetachedLottieIcons();
  if (!root || typeof root.querySelectorAll !== 'function') return 0;
  let mounted = 0;
  const nodes = root.querySelectorAll('[data-lottie]');
  for (const el of nodes) {
    if (mountOneLottieElement(el)) mounted += 1;
  }
  return mounted;
}

function scheduleAutoMount() {
  if (_scanScheduled) return;
  _scanScheduled = true;
  window.requestAnimationFrame(() => {
    _scanScheduled = false;
    mountLottieIcons(document);
  });
}

export function initLottieEngine() {
  if (_observerStarted) {
    scheduleAutoMount();
    return;
  }
  _observerStarted = true;

  // Watch DOM mutations to mount new [data-lottie] icons automatically & prune removed ones
  const bodyObserver = new MutationObserver((muts) => {
    for (const m of muts) {
      if (m.type === 'childList') {
        for (const n of m.addedNodes) {
          if (n.nodeType === 1 && (n.hasAttribute?.('data-lottie') || n.querySelector?.('[data-lottie]'))) {
            scheduleAutoMount();
            return;
          }
        }
        for (const n of m.removedNodes) {
          if (n.nodeType === 1 && _instances.size > 0) {
            scheduleAutoMount();
            return;
          }
        }
      } else if (m.type === 'attributes' && (m.attributeName === 'class' || m.attributeName === 'aria-selected')) {
        const target = m.target;
        if (
          target?.nodeType === 1 &&
          (target.hasAttribute('data-lottie') ||
            (target.matches?.('button, [role="tab"], .nav-item, .app-bento-pill-tab') && target.querySelector('[data-lottie]')))
        ) {
          scheduleAutoMount();
          return;
        }
      }
    }
  });
  if (document.body) {
    bodyObserver.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'aria-selected'],
    });
  }

  // Watch <html data-motion> & <html data-motion-paused>
  const htmlObserver = new MutationObserver(() => syncAllLottiePlayback());
  htmlObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-motion', 'data-motion-paused'],
  });

  document.addEventListener('visibilitychange', () => syncAllLottiePlayback());
  window.addEventListener('aegis:motion-changed', () => syncAllLottiePlayback());

  // Diagnostics helper for tests & QtWebEngine verification
  window.__apexLottieStats = () => {
    let playingCount = 0;
    const names = new Set();
    for (const [el, rec] of _instances.entries()) {
      if (!el.isConnected) continue;
      names.add(rec.name);
      if (rec.playing) playingCount += 1;
    }
    return {
      engineLoaded: Boolean(window.lottie && typeof window.lottie.loadAnimation === 'function'),
      mountedCount: _instances.size,
      uniqueNames: [...names].sort(),
      uniqueCount: names.size,
      playingCount,
      motionMode: getMotionMode(),
    };
  };

  scheduleAutoMount();
}

/**
 * Create a lightweight offline Lottie icon element.
 * @param {string} name - Icon name in LOTTIE_DATA (e.g. 'fire', 'settings', 'calendar', 'visibility', 'activity', 'explore', 'star', 'disc', 'film', 'book', 'layers', 'cloud', 'cpu', 'user', 'search', 'sparkles')
 * @param {object} [opts]
 * @param {number} [opts.size=18]
 * @param {'loop'|'hover'|'active'} [opts.trigger]
 * @param {number} [opts.speed]
 * @param {string} [opts.className]
 * @param {string} [opts.color]
 */
export function lottieIcon(name, opts = {}) {
  const upgraded = COLOR_UPGRADE_MAP[name] || name;
  const key = LOTTIE_DATA[upgraded] ? upgraded : LOTTIE_DATA[name] ? name : 'sparkles';
  const size = Number(opts.size) || 18;
  const trigger = opts.trigger || (DEFAULT_LOOP_ICONS.has(key) ? 'loop' : 'hover');
  const isMulti = MULTICOLOR_ICONS.has(key);
  const styleObj = {
    width: `${size}px`,
    height: `${size}px`,
  };
  if (opts.color && !isMulti) styleObj.color = opts.color;

  const el = h('span', {
    class: `apex-lottie-icon ${isMulti ? 'is-multicolor' : 'is-tintable'}${opts.className ? ` ${opts.className}` : ''}`,
    'data-lottie': key,
    'data-lottie-trigger': trigger,
    'data-lottie-size': String(size),
    ...(opts.speed ? { 'data-lottie-speed': String(opts.speed) } : {}),
    'aria-hidden': 'true',
    style: styleObj,
  });

  if (!_observerStarted) initLottieEngine();
  scheduleAutoMount();
  return el;
}

/**
 * Map a semantic icon key (from app.js / state.js / dom.js / settings.js) to its vendored full-color Noto Lottie icon name.
 */
export function resolveLottieKeyForSemanticIcon(iconKey) {
  const k = String(iconKey || '').toLowerCase();
  const map = {
    // Finance
    home: 'money_bag',
    bank: 'money_bag',
    wallet: 'money_wings',
    receipt: 'banknote',
    'credit-card': 'banknote',
    target: 'bullseye',
    percent: 'chart_up',
    'trending-up': 'chart_up',
    landmark: 'heart_color',
    heart: 'heart_color',
    pantry: 'pantry_box',
    stock: 'pantry_box',
    package: 'pantry_box',
    box: 'pantry_box',
    archive: 'archive_folder',
    archive_folder: 'archive_folder',
    folder: 'archive_folder',
    dollar: 'money_wings',
    finance: 'money_bag',
    // Growth / Development
    zap: 'zap_color',
    'check-square': 'hourglass',
    calendar: 'hourglass',
    flame: 'fire',
    fire: 'fire',
    habits: 'fire',
    timer: 'alarm_color',
    clock: 'alarm_color',
    compass: 'rocket',
    growth: 'rocket',
    cv_doc: 'cv_doc',
    cv: 'cv_doc',
    'file-badge': 'cv_doc',
    // Entertainment
    film: 'clapper',
    play: 'eyes_color',
    'play-circle': 'eyes_color',
    star: 'star_color',
    boardgame: 'game_die',
    gamepad: 'gamepad',
    roulette: 'roulette_color',
    disc: 'roulette_color',
    entertainment: 'clapper',
    // Wiki & Strata
    'crest-wiki': 'book_color',
    book: 'book_color',
    'book-open': 'book_color',
    graph: 'globe_color',
    wiki: 'book_color',
    layers: 'pen_color',
    strata: 'pen_color',
    // Topbar & Settings
    settings: 'gear_color',
    sliders: 'gear_color',
    eye: 'eyes_color',
    'eye-off': 'lock_color',
    lock: 'lock_color',
    privacy: 'eyes_color',
    search: 'search_color',
    sparkles: 'sparkles',
    tutorial: 'sparkles',
    palette: 'palette_color',
    cloud: 'cloud_color',
    cpu: 'zap_color',
    user: 'user_color',
    modules: 'puzzle_color',
    alert: 'alarm_color',
    chart: 'chart_up',
  };
  return map[k] || null;
}
