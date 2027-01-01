/**
 * AEGIS — Anotador Cultural Completo: Películas, Películas Anime, Series, Anime, Documentales, Libros y Manga
 * - Persistencia real sin re-sembrar al eliminar ítems
 * - Campos dinámicos según categoría (sin "Temp./Total Eps." en Películas/Películas Anime/Documentales)
 * - Plataformas / Categorías seleccionables y creables por el usuario
 * - Pósters (archivo local optimizado en Canvas, URL o miniatura Wikipedia)
 * - Gráficos de distribución por categoría, plataforma seleccionable y progreso
 */

import { area3dIconSvg, clear, h, iconSvg, svg } from '../dom.js';
import { callDispatch, callFetchMarketData, onImportProgress } from '../bridge-client.js';
import { dispatchAction, formatCents, isBentoLayout, recordGeneralAppActivity, store } from '../state.js';
import { buildHelpQBtn } from '../components/help.js';
import { openModal, closeModal, confirmModal } from '../components/modal.js';
import { showToast } from '../components/toast.js';
import {
  computePlatformConsumptionStats,
  extractFinanceEntertainmentSubscriptions,
  recordMediaConsumption,
} from './finances/platform-bridge.js';
import { getActiveChartTheme, getChartSeriesColor, resolveChartCategoryColor } from './finances/chart-themes.js';
import { renderMediaRouletteView } from './media-roulette.js';
import { renderBoardGamesView } from './boardgames.js';
import { WORLD_COUNTRIES } from './world-map-data.js';

const tr = (es, en) => ((store.config?.ui_prefs?.language || 'es') === 'en' ? en : es);

function triggerEntertainmentAutoHabits(category) {
  void dispatchAction(
    'habits.trigger.evaluate',
    { source: 'entertainment', category: String(category || ''), value: 1 },
    { recordUndo: false, silent: true }
  )
    .then((res) => {
      const list = Array.isArray(res?.triggered_habits) ? res.triggered_habits : [];
      if (list.length > 0) {
        const names = list.map((x) => x.title).join(', ');
        showToast(
          tr(`✓ Hábito auto-completado hoy: ${names}`, `✓ Habit auto-checked today: ${names}`),
          'success',
          2800
        );
      }
    })
    .catch(() => {});
}

function buildSubscriptionCostPerUseCard(allMediaItems) {
  const currYm = new Date().toISOString().slice(0, 7);
  const linkedSubs = extractFinanceEntertainmentSubscriptions(store.commandState).map((s) => ({
    name: s.serviceName,
    platform: s.platform,
    monthlyCents: s.monthlyCents,
    autoDetected: s.autoDetected,
  }));

  const rows = linkedSubs.map((sub) => {
    const platLow = sub.platform.toLowerCase();
    const matched = (allMediaItems || []).filter(
      (m) => m && String(m.platform || '').trim().toLowerCase().includes(platLow)
    );
    const activeThisMonth = matched.filter(
      (m) =>
        String(m.updatedAt || '').startsWith(currYm) ||
        m.status === 'watching' ||
        (m.status === 'completed' && String(m.updatedAt || '').startsWith(currYm))
    );
    const basis = activeThisMonth.length > 0 ? activeThisMonth : matched.filter((m) => m.status === 'completed' || m.status === 'watching');
    let units = 0;
    let hours = 0;
    for (const m of basis) {
      if (m.kind === 'movie' || m.kind === 'anime_movie' || m.kind === 'doc') {
        units += 1;
        hours += Math.max(1.5, Number(m.durationMin || 105) / 60);
      } else if (m.kind === 'game') {
        const pct = Math.max(1, Number(m.progressPct || 10));
        units += Math.max(1, Math.round(pct / 10));
        hours += Math.max(2, Math.round(pct / 5));
      } else {
        const eps = Math.max(1, Number(m.episode || 1));
        units += eps;
        hours += eps * (m.kind === 'anime' ? 0.4 : 0.75);
      }
    }
    const costPerUseCents = units > 0 ? Math.round(sub.monthlyCents / units) : null;
    const costPerHourCents = hours > 0 ? Math.round(sub.monthlyCents / hours) : null;
    return { ...sub, titlesCount: matched.length, units, hours: Number(hours.toFixed(1)), costPerUseCents, costPerHourCents };
  });

  const privacy = Boolean(store.privacyMode);
  const fmt = (c) => (privacy ? '••••' : formatCents(c));

  return h(
    'div',
    { class: 'media-chart-pane', 'data-media-cost-per-use': '1', style: { gridColumn: '1 / -1' } },
    h(
      'div',
      { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '8px' } },
      h('h3', { class: 'media-chart-title', style: { margin: 0 } }, tr('Costo real por hora / uso (Suscripciones vinculadas)', 'Real Cost per Hour / Use (Linked Subscriptions)')),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-ghost btn-xs',
          onClick: () => window.__aegisNavigateToApp?.('finance', 'obligations'),
        },
        tr('Vincular en Pagos y Deudas →', 'Link in Bills & Debts →')
      )
    ),
    rows.length > 0
      ? h(
          'div',
          { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: '10px' } },
          ...rows.map((r) =>
            h(
              'div',
              {
                style: {
                  padding: '10px 12px',
                  borderRadius: '12px',
                  background: 'var(--bg-surface-2, rgba(255,255,255,0.04))',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px',
                },
              },
              h(
                'div',
                { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' } },
                h('strong', { style: { fontSize: '13px' } }, r.platform),
                h('span', { class: 'tag tag-cyan mono', style: { fontSize: '11px' } }, `${fmt(r.monthlyCents)}/mes`)
              ),
              r.costPerHourCents !== null
                ? h(
                    'div',
                    { class: 'mono', style: { fontSize: '12px', color: '#34D399', fontWeight: '600' } },
                    `${fmt(r.costPerHourCents)}/h · ${fmt(r.costPerUseCents)}/${tr('uso', 'use')}`
                  )
                : h('div', { class: 'sub-hint', style: { fontSize: '11.5px', color: '#F59E0B' } }, tr('Sin consumo registrado este mes', 'No usage logged this month')),
              h(
                'span',
                { class: 'sub-hint', style: { fontSize: '11px' } },
                `${r.name} · ${r.titlesCount} ${tr('títulos', 'titles')} · ~${r.hours}h (${r.units} ${tr('usos', 'uses')})`
              )
            )
          )
        )
      : h(
          'span',
          { class: 'apex-inline-hint' },
          tr(
            'Vinculá una suscripción en Finanzas → Pagos y Deudas (campo "Plataforma Entretenimiento" en Opciones avanzadas) para calcular cuánto te cuesta cada hora o episodio real.',
            'Link a recurring subscription in Finance → Bills & Debts ("Entertainment Platform" in Advanced options) to see real cost per hour/use.'
          )
        )
  );
}

export const WORLD_CITIES = [
  { id: 'bue', countryIso: 'AR', name: 'Buenos Aires', tz: 'America/Argentina/Buenos_Aires', lat: -34.6, lon: -58.4 },
];

const MEDIA_STORAGE_KEY = 'aegis_media_tracker_v1';
const MEDIA_INIT_KEY = 'aegis_media_tracker_init_v2';
const MEDIA_PLATFORMS_KEY = 'aegis_media_platforms_v1';

const DEFAULT_PLATFORMS = [
  'Netflix',
  'Max',
  'Crunchyroll',
  'Disney+',
  'Prime Video',
  'Apple TV+',
  'Cine',
  'Kindle / Físico',
  'PC / Steam',
  'PlayStation',
  'Nintendo Switch',
  'Móvil',
  'YouTube / Indie',
];

const DEFAULT_MEDIA_SEED = [
  {
    id: 'med-dune-2',
    title: 'Dune: Parte Dos',
    kind: 'movie',
    status: 'completed',
    platform: 'Cine',
    rating: 9.5,
    favorite: true,
    season: 1,
    episode: 1,
    totalEpisodes: 1,
    durationMin: 166,
    posterDataUrl: '',
    notes: 'Fotografía desértica monumental, sonido IMAX impecable y ritmo épico de Denis Villeneuve.',
    updatedAt: '2026-11-10',
  },
  {
    id: 'med-your-name',
    title: 'Your Name (Kimi no Na wa)',
    kind: 'anime_movie',
    status: 'completed',
    platform: 'Crunchyroll',
    rating: 9.6,
    favorite: true,
    season: 1,
    episode: 1,
    totalEpisodes: 1,
    durationMin: 106,
    posterDataUrl: '',
    notes: 'Animación brillante de Makoto Shinkai con banda sonora de RADWIMPS.',
    updatedAt: '2026-11-12',
  },
  {
    id: 'med-severance',
    title: 'Severance',
    kind: 'series',
    status: 'watching',
    platform: 'Apple TV+',
    rating: 9.2,
    favorite: true,
    season: 2,
    episode: 4,
    totalEpisodes: 10,
    durationMin: 50,
    posterDataUrl: '',
    notes: 'Tensión corporativa milimétrica y misterio psicológico en Lumon Industries.',
    updatedAt: '2026-11-17',
  },
  {
    id: 'med-aot',
    title: 'Attack on Titan',
    kind: 'anime',
    status: 'completed',
    platform: 'Crunchyroll',
    rating: 9.8,
    favorite: true,
    season: 4,
    episode: 89,
    totalEpisodes: 89,
    durationMin: 24,
    posterDataUrl: '',
    notes: 'Obra maestra de construcción narrativa y giros históricos inolvidables.',
    updatedAt: '2026-10-28',
  },
  {
    id: 'med-3body',
    title: 'El Problema de los Tres Cuerpos',
    kind: 'book',
    status: 'pending',
    platform: 'Kindle / Físico',
    rating: 8.8,
    favorite: false,
    season: 1,
    episode: 2,
    totalEpisodes: 12,
    durationMin: 0,
    posterDataUrl: '',
    notes: 'Trilogía de ciencia ficción dura de Liu Cixin sobre física cuántica y primer contacto.',
    updatedAt: '2026-11-15',
  },
];

export const KIND_META = {
  movie: { label: 'Película', labelEn: 'Movie', badge: 'Cine', tone: 'tag-cyan', color: '#38BDF8', trackingType: 'single', singleUnit: true, unit: 'Min', containerLabel: 'Parte', group: 'screen' },
  anime_movie: { label: 'Película Anime', labelEn: 'Anime Film', badge: 'Anime Cine', tone: 'tag-rose', color: '#F43F5E', trackingType: 'single', singleUnit: true, unit: 'Min', containerLabel: 'Parte', group: 'screen' },
  series: { label: 'Serie', labelEn: 'Series', badge: 'TV', tone: 'tag-indigo', color: '#818CF8', trackingType: 'episodes', singleUnit: false, unit: 'Ep', containerLabel: 'Temp.', group: 'screen' },
  anime: { label: 'Anime', labelEn: 'Anime', badge: 'Anime', tone: 'tag-amber', color: '#F59E0B', trackingType: 'episodes', singleUnit: false, unit: 'Ep', containerLabel: 'Temp.', group: 'screen' },
  doc: { label: 'Documental', labelEn: 'Documentary', badge: 'Doc', tone: 'tag-cyan', color: '#22D3EE', trackingType: 'single', singleUnit: true, unit: 'Min', containerLabel: 'Parte', group: 'screen' },
  book: { label: 'Libro', labelEn: 'Book', badge: 'Lectura', tone: 'tag-emerald', color: '#10B981', trackingType: 'episodes', singleUnit: false, unit: 'Cap./Pág.', containerLabel: 'Vol.', group: 'reading' },
  manga: { label: 'Manga / Cómic', labelEn: 'Manga / Comic', badge: 'Manga', tone: 'tag-indigo', color: '#EC4899', trackingType: 'episodes', singleUnit: false, unit: 'Cap.', containerLabel: 'Tomo', group: 'reading' },
  game: { label: 'Videojuego', labelEn: 'Video Game', badge: 'Juego', tone: 'tag-indigo', color: '#8B5CF6', trackingType: 'digital_game', singleUnit: false, isGame: true, unit: '%', containerLabel: 'v.', group: 'games' },
  boardgame: { label: 'Juego de mesa', labelEn: 'Board Game', badge: 'Mesa', tone: 'tag-amber', color: '#F97316', trackingType: 'boardgame', singleUnit: true, isBoardgame: true, unit: 'Partidas', containerLabel: 'Ed.', group: 'boardgames' },
};

const TRACKING_TYPE_OPTIONS = Object.freeze([
  { id: 'episodes', label: 'Por episodios / capítulos', labelEn: 'Episodic / Chapters' },
  { id: 'single', label: 'Obra única', labelEn: 'Single work' },
  { id: 'digital_game', label: 'Juego digital', labelEn: 'Digital game' },
  { id: 'boardgame', label: 'Juego de mesa', labelEn: 'Board game' },
]);

function resolveTrackingType(meta, kindId = '') {
  const tt = meta?.trackingType;
  if (tt === 'episodes' || tt === 'single' || tt === 'digital_game' || tt === 'boardgame') return tt;
  if (kindId === 'boardgame' || meta?.isBoardgame) return 'boardgame';
  if (meta?.isGame) return 'digital_game';
  if (meta?.singleUnit) return 'single';
  return 'episodes';
}

const STATUS_META = {
  watching: { label: 'En curso', labelEn: 'In progress', pillCls: 'is-watching', color: '#38BDF8' },
  pending: { label: 'Para ver', labelEn: 'Watchlist', pillCls: 'is-pending', color: '#F59E0B' },
  completed: { label: 'Completado', labelEn: 'Completed', pillCls: 'is-completed', color: '#10B981' },
};

function _normalizeMediaItems(rawList) {
  return (Array.isArray(rawList) ? rawList : [])
    .filter((x) => x && typeof x === 'object')
    .map((x) => {
      const norm = x.kind === 'gacha' ? { ...x, kind: 'game' } : { ...x };
      if (norm.status === 'planned') norm.status = 'pending';
      const totalEp = Math.max(0, Number(norm.totalEpisodes ?? norm.total ?? 0) || 0);
      let ep = Math.max(0, Number(norm.episode ?? norm.current ?? 0) || 0);
      if (norm.status === 'completed' && totalEp > 0 && ep < totalEp) {
        ep = totalEp;
      }
      norm.totalEpisodes = totalEp;
      norm.total = totalEp;
      norm.episode = ep;
      norm.current = ep;
      return norm;
    });
}

export function resolveMediaPosterSrc(item) {
  if (!item || typeof item !== 'object') return '';
  const posterFile = String(item.poster_file || '').trim();
  if (posterFile && store.postersBaseUrl) {
    return `${String(store.postersBaseUrl).replace(/\/+$/, '')}/${encodeURIComponent(posterFile)}`;
  }
  return item.posterDataUrl || item.posterUrl || '';
}

function _syncMediaBackend(patch = {}) {
  if (typeof window === 'undefined') return;
  const cmd = store.commandState && typeof store.commandState === 'object' ? store.commandState : null;
  const prevMt = (cmd && typeof cmd.media_tracker === 'object' ? cmd.media_tracker : null) || {};
  const nextMt = {
    initialized: true,
    items: Array.isArray(patch.items) ? patch.items : Array.isArray(prevMt.items) ? prevMt.items : [],
    platforms: Array.isArray(patch.platforms) ? patch.platforms : Array.isArray(prevMt.platforms) ? prevMt.platforms : [],
    genres: Array.isArray(patch.genres) ? patch.genres : Array.isArray(prevMt.genres) ? prevMt.genres : [],
    custom_kinds: patch.custom_kinds && typeof patch.custom_kinds === 'object'
      ? patch.custom_kinds
      : prevMt.custom_kinds && typeof prevMt.custom_kinds === 'object'
        ? prevMt.custom_kinds
        : {},
    roulette_lists: Array.isArray(patch.roulette_lists)
      ? patch.roulette_lists
      : Array.isArray(prevMt.roulette_lists)
        ? prevMt.roulette_lists
        : [],
    roulette_history: Array.isArray(patch.roulette_history)
      ? patch.roulette_history
      : Array.isArray(prevMt.roulette_history)
        ? prevMt.roulette_history
        : [],
  };
  if (cmd) {
    cmd.media_tracker = nextMt;
    cmd.media_items = nextMt.items;
  }
  void callDispatch('media.sync', { media_tracker: nextMt }).catch(() => {});
}

export function loadCustomPlatforms() {
  const mergeWithFinanceSubs = (baseList) => {
    const out = [...(Array.isArray(baseList) ? baseList : [])];
    const seen = new Set(out.map((p) => String(p || '').trim().toLowerCase()));
    for (const sub of extractFinanceEntertainmentSubscriptions(store.commandState)) {
      const pName = String(sub.platform || '').trim();
      if (pName && !seen.has(pName.toLowerCase())) {
        seen.add(pName.toLowerCase());
        out.push(pName);
      }
    }
    return out;
  };
  const backendPlats = store.commandState?.media_tracker?.platforms;
  if (Array.isArray(backendPlats) && backendPlats.length > 0) {
    const merged = mergeWithFinanceSubs(backendPlats);
    store._mediaPlatformsCache = merged;
    try { window.localStorage.setItem(MEDIA_PLATFORMS_KEY, JSON.stringify(backendPlats)); } catch (_) {}
    return [...merged];
  }
  if (Array.isArray(store._mediaPlatformsCache) && store._mediaPlatformsCache.length > 0) {
    return mergeWithFinanceSubs(store._mediaPlatformsCache);
  }
  try {
    const raw = window.localStorage.getItem(MEDIA_PLATFORMS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const merged = mergeWithFinanceSubs(parsed);
        store._mediaPlatformsCache = merged;
        return merged;
      }
    }
  } catch (_) {}
  const list = mergeWithFinanceSubs(DEFAULT_PLATFORMS);
  store._mediaPlatformsCache = list;
  try {
    window.localStorage.setItem(MEDIA_PLATFORMS_KEY, JSON.stringify(DEFAULT_PLATFORMS));
  } catch (_) {}
  return list;
}

export function saveCustomPlatforms(platforms) {
  const clean = [...new Set((platforms || []).map((p) => String(p || '').trim()).filter(Boolean))];
  store._mediaPlatformsCache = clean;
  try {
    window.localStorage.setItem(MEDIA_PLATFORMS_KEY, JSON.stringify(clean));
  } catch (_) {}
  _syncMediaBackend({ platforms: clean });
  return clean;
}

export function loadMediaTrackerItems() {
  const backendMt = store.commandState?.media_tracker;
  if (backendMt && typeof backendMt === 'object' && backendMt.initialized === true && Array.isArray(backendMt.items)) {
    const norm = _normalizeMediaItems(backendMt.items);
    store._mediaTrackerInitialized = true;
    store._mediaTrackerCache = norm;
    if (store.commandState) store.commandState.media_items = norm;
    try {
      window.localStorage.setItem(MEDIA_INIT_KEY, '1');
      window.localStorage.setItem(MEDIA_STORAGE_KEY, JSON.stringify(norm));
    } catch (_) {}
    return norm;
  }
  if (store._mediaTrackerInitialized && Array.isArray(store._mediaTrackerCache)) {
    return store._mediaTrackerCache;
  }
  try {
    const initFlag = window.localStorage.getItem(MEDIA_INIT_KEY);
    const raw = window.localStorage.getItem(MEDIA_STORAGE_KEY);
    if (raw !== null) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        // Si ya fue inicializado antes (aunque quede vacío con [] tras eliminar), respetar exactamente
        if (initFlag === '1' || parsed.length > 0) {
          const norm = _normalizeMediaItems(parsed);
          store._mediaTrackerInitialized = true;
          store._mediaTrackerCache = norm;
          if (store.commandState) store.commandState.media_items = norm;
          _syncMediaBackend({ items: norm });
          return norm;
        }
      }
    }
  } catch (_) {}
  const seeded = DEFAULT_MEDIA_SEED.map((x) => ({ ...x }));
  store._mediaTrackerInitialized = true;
  store._mediaTrackerCache = seeded;
  if (store.commandState) store.commandState.media_items = seeded;
  try {
    window.localStorage.setItem(MEDIA_INIT_KEY, '1');
    window.localStorage.setItem(MEDIA_STORAGE_KEY, JSON.stringify(seeded));
  } catch (_) {}
  _syncMediaBackend({ items: seeded });
  return seeded;
}

export function saveMediaTrackerItems(items, { syncBackend = true } = {}) {
  const safe = _normalizeMediaItems(items);
  store._mediaTrackerInitialized = true;
  store._mediaTrackerCache = safe;
  if (store.commandState) store.commandState.media_items = safe;
  recordGeneralAppActivity(true);
  try {
    window.localStorage.setItem(MEDIA_INIT_KEY, '1');
    window.localStorage.setItem(MEDIA_STORAGE_KEY, JSON.stringify(safe));
  } catch (_) {}
  if (syncBackend) {
    _syncMediaBackend({ items: safe });
  }
}

function resizePosterImageToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxW = 320;
        const scale = Math.min(1, maxW / Math.max(1, img.width));
        const w = Math.max(40, Math.round(img.width * scale));
        const hPx = Math.max(40, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = hPx;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result || ''));
          return;
        }
        ctx.drawImage(img, 0, 0, w, hPx);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => reject(new Error(tr('Imagen inválida.', 'Invalid image file.')));
      img.src = String(reader.result || '');
    };
    reader.onerror = () => reject(new Error(tr('No se pudo leer el póster.', 'Could not read poster file.')));
    reader.readAsDataURL(file);
  });
}

function buildCategoryDonutChart(slices, total) {
  const ct = getActiveChartTheme();
  const size = 136;
  const r = 46;
  const cx = 68;
  const cy = 68;
  const circ = 2 * Math.PI * r;
  let acc = 0;

  const rings = slices.map((sl, idx) => {
    const frac = total > 0 ? sl.count / total : 0;
    const len = frac * circ;
    const sliceColor = resolveChartCategoryColor(sl.key || sl.label, sl.color, idx, ct);
    const el = svg('circle', {
      cx: String(cx),
      cy: String(cy),
      r: String(r),
      fill: 'none',
      stroke: sliceColor,
      'stroke-width': '16',
      'stroke-dasharray': `${len.toFixed(2)} ${(circ - len).toFixed(2)}`,
      'stroke-dashoffset': String((-acc).toFixed(2)),
      transform: `rotate(-90 ${cx} ${cy})`,
    });
    acc += len;
    return el;
  });

  return svg(
    'svg',
    { width: String(size), height: String(size), viewBox: `0 0 ${size} ${size}`, class: 'media-donut-svg', 'aria-hidden': 'true' },
    svg('circle', { cx: String(cx), cy: String(cy), r: String(r), fill: 'none', stroke: 'var(--border-hairline)', 'stroke-width': '16' }),
    ...rings,
    svg('text', { x: String(cx), y: '66', 'text-anchor': 'middle', fill: 'var(--text-primary)', 'font-size': '20', 'font-weight': '800' }, String(total)),
    svg('text', { x: String(cx), y: '82', 'text-anchor': 'middle', fill: 'var(--text-muted)', 'font-size': '10' }, tr('OBRAS', 'TITLES'))
  );
}

export function renderAtlasModule(container, tabParams = {}) {
  void WORLD_COUNTRIES;
  clear(container);

  const MEDIA_FOLD_KEY = 'aegis_media_folded_sections_v1';
  const loadFoldState = () => {
    try {
      const raw = window.localStorage.getItem(MEDIA_FOLD_KEY);
      const obj = raw ? JSON.parse(raw) : {};
      return obj && typeof obj === 'object' ? obj : {};
    } catch (_) {
      return {};
    }
  };
  const foldedMap = loadFoldState();
  const saveFoldState = () => {
    try {
      window.localStorage.setItem(MEDIA_FOLD_KEY, JSON.stringify(foldedMap));
    } catch (_) {}
  };
  const wrapFoldable = (foldId, title, badgeText, innerNode, opts = {}) => {
    if (!innerNode) return null;
    const isFolded = Boolean(foldedMap[foldId]);
    const headerRow = h(
      'div',
      { class: 'media-fold-bar', 'data-media-fold-bar': foldId },
      h(
        'button',
        {
          type: 'button',
          class: 'media-fold-toggle-btn',
          'aria-expanded': isFolded ? 'false' : 'true',
          onClick: () => {
            foldedMap[foldId] = !foldedMap[foldId];
            saveFoldState();
            renderInner();
          },
        },
        iconSvg(isFolded ? 'chevron-right' : 'chevron-down', 13),
        h('strong', null, title),
        badgeText ? h('span', { class: 'code-pill' }, badgeText) : null
      ),
      opts.rightControls || null
    );
    return h(
      'div',
      { class: `fin-foldable-card-wrap ${isFolded ? 'is-folded' : ''}`, 'data-media-section': foldId },
      headerRow,
      isFolded ? null : innerNode
    );
  };

  let kindFilter = tabParams.kind || 'all';
  let statusFilter = tabParams.status || 'all';
  let catalogSubcat = (() => {
    if (tabParams.subcat === 'watching_queue' || tabParams.subcat === 'watched_fav' || tabParams.subcat === 'all') {
      return tabParams.subcat;
    }
    if (statusFilter === 'watching') return 'watching_queue';
    if (statusFilter === 'completed_fav' || statusFilter === 'fav') return 'watched_fav';
    return 'all';
  })();
  if (statusFilter === 'watching' || statusFilter === 'completed_fav' || statusFilter === 'fav') {
    statusFilter = 'all';
  }
  let watchingSubFilter = 'all'; // 'all' | 'watching' | 'pending'
  let platformFilter = tabParams.platform || 'all';
  let genreFilter = tabParams.genre || 'all';
  let ratingFilter = tabParams.ratingFilter || 'all';
  let sortBy = tabParams.sortBy || 'recent';
  let sortDir = 'desc'; // 'desc' | 'asc'
  let moreMenuOpen = false;
  let queryText = String(tabParams.query || tabParams.focusTitle || '').trim();
  let showCharts = false;
  let statsDateScope = 'all'; // 'all' | 'year' | 'month' | 'week' | 'day'
  let catalogViewMode = (() => {
    try {
      const saved = window.localStorage.getItem('apex_media_view_mode_v1');
      return saved === 'cards' ? 'cards' : 'list';
    } catch (_) {
      return 'list';
    }
  })();
  const saveCatalogViewMode = (mode) => {
    catalogViewMode = mode === 'cards' ? 'cards' : 'list';
    try {
      window.localStorage.setItem('apex_media_view_mode_v1', catalogViewMode);
    } catch (_) {}
  };
  let filtersExpanded = false;
  let multiSelectMode = false;
  let selectedMediaIds = new Set();
  let activityScope = 'week'; // 'day' | 'week' | 'month' | 'year'
  let activityExpanded = false;
  let watchedFavMode = tabParams.status === 'fav' ? 'fav' : 'all_watched'; // 'all_watched' | 'fav' | 'top91'
  let gamesSubFilter = 'all'; // 'all' | 'boardgame' | 'digital_game'
  const getPageSize = () => (catalogViewMode === 'list' ? 40 : 24);
  let currentPage = 1;
  let extraLoaded = 0;
  let searchDebounceTimer = null;
  let items = loadMediaTrackerItems().map((x) => ({ ...x }));
  let platforms = loadCustomPlatforms();

  const resetPagination = () => {
    currentPage = 1;
    extraLoaded = 0;
  };

  const GENRES_STORAGE_KEY = 'aegis_media_genres_v1';
  const DEFAULT_GENRES = [
    'Acción', 'Ciencia Ficción', 'Drama', 'Comedia', 'Fantasía',
    'Suspenso / Thriller', 'Romance', 'Terror', 'Shonen / Seinen',
    'RPG / Aventura', 'Estrategia', 'Documental', 'General',
  ];
  const loadGenres = () => {
    const bg = store.commandState?.media_tracker?.genres;
    if (Array.isArray(bg) && bg.length > 0) return [...bg];
    try {
      const raw = window.localStorage.getItem(GENRES_STORAGE_KEY);
      const p = raw ? JSON.parse(raw) : null;
      if (Array.isArray(p) && p.length > 0) return p;
    } catch (_) {}
    return [...DEFAULT_GENRES];
  };
  let genres = loadGenres();
  const saveGenres = (list) => {
    genres = [...new Set((list || []).map((g) => String(g || '').trim()).filter(Boolean))];
    try { window.localStorage.setItem(GENRES_STORAGE_KEY, JSON.stringify(genres)); } catch (_) {}
    _syncMediaBackend({ genres });
    return genres;
  };

  const CUSTOM_KINDS_KEY = 'aegis_media_custom_kinds_v1';
  const loadCustomKinds = () => {
    const bk = store.commandState?.media_tracker?.custom_kinds;
    if (bk && typeof bk === 'object' && Object.keys(bk).length > 0) return { ...bk };
    try {
      const raw = window.localStorage.getItem(CUSTOM_KINDS_KEY);
      const p = raw ? JSON.parse(raw) : null;
      return p && typeof p === 'object' ? p : {};
    } catch (_) { return {}; }
  };
  let customKinds = loadCustomKinds();
  const saveCustomKinds = (map) => {
    customKinds = map && typeof map === 'object' ? map : {};
    try { window.localStorage.setItem(CUSTOM_KINDS_KEY, JSON.stringify(customKinds)); } catch (_) {}
    _syncMediaBackend({ custom_kinds: customKinds });
  };
  const getEffectiveKinds = () => {
    const merged = {};
    for (const [k, meta] of Object.entries(KIND_META)) {
      const m = { ...meta, ...(customKinds[k] || {}) };
      const tt = resolveTrackingType(m, k);
      merged[k] = {
        ...m,
        trackingType: tt,
        singleUnit: tt === 'single' || tt === 'boardgame',
        isGame: tt === 'digital_game',
        isBoardgame: tt === 'boardgame',
      };
    }
    for (const [k, meta] of Object.entries(customKinds)) {
      if (!merged[k] && meta && meta.label) {
        const tt = resolveTrackingType(meta, k);
        merged[k] = {
          label: meta.label,
          labelEn: meta.labelEn || meta.label,
          badge: meta.label,
          tone: meta.tone || 'tag-cyan',
          color: meta.color || '#38BDF8',
          trackingType: tt,
          singleUnit: tt === 'single' || tt === 'boardgame',
          isGame: tt === 'digital_game',
          isBoardgame: tt === 'boardgame',
          unit: meta.unit || (tt === 'single' ? 'Min' : tt === 'digital_game' ? '%' : tt === 'boardgame' ? 'Partidas' : 'Ep'),
          containerLabel: meta.containerLabel || 'Temp.',
          group: tt === 'boardgame' ? 'boardgames' : tt === 'digital_game' ? 'games' : 'screen',
          isCustom: true,
        };
      }
    }
    return merged;
  };

  const openKindManagerModal = () => {
    const eff = getEffectiveKinds();
    const labelInputs = {};
    const typeSelects = {};
    const colorInputs = {};
    const rowsWrap = h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '320px', overflowY: 'auto', paddingRight: '4px' } },
      ...Object.entries(eff).map(([kId, meta]) => {
        const lIn = h('input', { type: 'text', class: 'input input-sm', value: meta.label, 'data-kind-label': kId });
        const curType = resolveTrackingType(meta, kId);
        const tSel = h(
          'select',
          { class: 'input input-sm', 'data-kind-tracking': kId },
          ...TRACKING_TYPE_OPTIONS.map((opt) =>
            h('option', { value: opt.id, selected: opt.id === curType }, tr(opt.label, opt.labelEn))
          )
        );
        const cIn = h('input', { type: 'color', value: meta.color || '#38BDF8', style: { width: '34px', height: '32px', padding: '0', border: 'none', background: 'transparent', cursor: 'pointer' } });
        labelInputs[kId] = lIn;
        typeSelects[kId] = tSel;
        colorInputs[kId] = cIn;
        return h(
          'div',
          { style: { display: 'grid', gridTemplateColumns: '1fr 205px 38px', gap: '8px', alignItems: 'center' } },
          lIn,
          tSel,
          cIn
        );
      })
    );
    const newKindName = h('input', { type: 'text', class: 'input input-sm', 'data-new-kind-name': '1', placeholder: tr('Nueva categoría (Ej: K-Drama, Podcast, Rol…)', 'New category (E.g. K-Drama, Podcast…)') });
    const newKindMode = h(
      'select',
      { class: 'input input-sm', 'data-new-kind-tracking': '1' },
      ...TRACKING_TYPE_OPTIONS.map((opt) => h('option', { value: opt.id }, tr(opt.label, opt.labelEn)))
    );
    openModal({
      title: tr('Categorías & Tipo de Seguimiento', 'Categories & Tracking Type'),
      width: '640px',
      body: h(
        'div',
        { 'data-media-kinds-modal': '1', style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
        h('div', { class: 'sub-hint' }, tr('Editá el nombre, color y tipo de seguimiento de cada categoría (el formulario y la ficha se adaptan automáticamente):', 'Edit each category name, color, and tracking mode (the form and cards adapt automatically):')),
        rowsWrap,
        h(
          'div',
          { style: { display: 'grid', gridTemplateColumns: '1fr 215px', gap: '8px', paddingTop: '10px', borderTop: '1px solid var(--border-hairline)' } },
          newKindName,
          newKindMode
        )
      ),
      footer: [
        h('button', { type: 'button', class: 'btn btn-ghost', onClick: () => closeModal() }, tr('Cancelar', 'Cancel')),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-primary',
            'data-save-kinds-btn': '1',
            onClick: () => {
              const nextMap = { ...customKinds };
              for (const [kId, inp] of Object.entries(labelInputs)) {
                const lbl = String(inp.value || '').trim();
                const col = colorInputs[kId]?.value || '#38BDF8';
                const tt = typeSelects[kId]?.value || 'episodes';
                if (lbl) {
                  nextMap[kId] = {
                    ...(nextMap[kId] || {}),
                    label: lbl,
                    labelEn: lbl,
                    color: col,
                    trackingType: tt,
                    singleUnit: tt === 'single' || tt === 'boardgame',
                    isGame: tt === 'digital_game',
                    isBoardgame: tt === 'boardgame',
                  };
                }
              }
              const newName = String(newKindName.value || '').trim();
              if (newName) {
                const slug = `custom_${newName.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 20)}_${Date.now().toString(36).slice(-3)}`;
                const tt = newKindMode.value || 'episodes';
                nextMap[slug] = {
                  label: newName,
                  labelEn: newName,
                  color: '#38BDF8',
                  trackingType: tt,
                  singleUnit: tt === 'single' || tt === 'boardgame',
                  isGame: tt === 'digital_game',
                  isBoardgame: tt === 'boardgame',
                  group: tt === 'boardgame' ? 'boardgames' : tt === 'digital_game' ? 'games' : 'screen',
                };
              }
              saveCustomKinds(nextMap);
              closeModal();
              renderInner();
              showToast(tr('Categorías guardadas en disco.', 'Categories saved to disk.'), 'success', 1700);
            },
          },
          tr('Guardar cambios', 'Save changes')
        ),
      ],
    });
  };
  const resolvePosterUrlSafely = async (rawUrl) => {
    const clean = String(rawUrl || '').trim();
    if (!clean || clean.startsWith('data:image/')) return clean;
    if (!/^https:\/\//i.test(clean)) return '';
    try {
      const res = await callFetchMarketData({ kind: 'image_proxy', url: clean });
      const dataUrl = res?.data?.data_url || res?.data_url || '';
      return dataUrl || clean;
    } catch (_) {
      return clean;
    }
  };

  const stage = h('div', {
    class: 'editorial-scroll view-scroll',
    onClick: () => {
      if (moreMenuOpen) {
        moreMenuOpen = false;
        renderInner();
      }
    },
  });
  const shell = h('div', {
    class: 'editorial-container wide media-tracker-shell',
    'data-atlas-shell': '1',
    'data-media-tracker': '1',
  });

  const openPlatformManagerModal = (onChanged = null) => {
    let draftList = [...platforms];
    const newPlatInp = h('input', {
      type: 'text',
      class: 'input',
      placeholder: tr('Ej: MUBI, AnimeFLV, Biblioteca, Audible…', 'E.g. MUBI, Crunch, Library, Audible…'),
    });
    const listWrap = h('div', { class: 'media-plat-mgr-list' });

    const repaintMgr = () => {
      clear(listWrap);
      listWrap.append(
        ...draftList.map((pName) =>
          h(
            'div',
            { class: 'media-plat-mgr-chip' },
            h('span', null, pName),
            h(
              'button',
              {
                type: 'button',
                class: 'btn btn-ghost btn-xs',
                'aria-label': `${tr('Quitar', 'Remove')} ${pName}`,
                onClick: () => {
                  draftList = draftList.filter((x) => x !== pName);
                  platforms = saveCustomPlatforms(draftList);
                  repaintMgr();
                  if (platformFilter === pName) platformFilter = 'all';
                  renderInner();
                  if (typeof onChanged === 'function') onChanged(platforms);
                },
              },
              iconSvg('x', 11)
            )
          )
        )
      );
    };

    const addPlat = () => {
      const clean = String(newPlatInp.value || '').trim();
      if (!clean) return;
      if (!draftList.some((p) => p.toLowerCase() === clean.toLowerCase())) {
        draftList = [...draftList, clean];
        platforms = saveCustomPlatforms(draftList);
        newPlatInp.value = '';
        repaintMgr();
        renderInner();
        if (typeof onChanged === 'function') onChanged(platforms);
        showToast(tr(`Plataforma "${clean}" añadida.`, `Platform "${clean}" added.`), 'success', 1600);
      } else {
        showToast(tr('Esa plataforma ya existe.', 'That platform already exists.'), 'info');
      }
    };

    newPlatInp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addPlat();
      }
    });

    repaintMgr();
    openModal({
      title: tr('Plataformas & Etiquetas Seleccionables', 'Selectable Platforms & Tags'),
      width: '500px',
      body: h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
        h(
          'div',
          { style: { display: 'flex', gap: '8px' } },
          newPlatInp,
          h('button', { type: 'button', class: 'btn btn-primary btn-sm', onClick: addPlat }, iconSvg('plus', 12), tr('Crear', 'Add'))
        ),
        listWrap
      ),
      footer: [h('button', { type: 'button', class: 'btn btn-primary', onClick: () => closeModal() }, tr('Listo', 'Done'))],
    });
  };

  const openMediaEditorModal = (existing = null, defaultKindOverride = null, modalOpts = {}) => {
    const isEdit = Boolean(existing);
    const allowedTrackingTypes = Array.isArray(modalOpts?.allowedTrackingTypes) && modalOpts.allowedTrackingTypes.length > 0
      ? new Set(modalOpts.allowedTrackingTypes)
      : null;
    const isGamesOnlyModal = Boolean(
      allowedTrackingTypes &&
        allowedTrackingTypes.size <= 2 &&
        [...allowedTrackingTypes].every((tt) => tt === 'boardgame' || tt === 'digital_game')
    );
    const effKinds = getEffectiveKinds();
    const filteredKindEntries = allowedTrackingTypes
      ? Object.entries(effKinds).filter(([k, meta]) => allowedTrackingTypes.has(resolveTrackingType(meta, k)))
      : Object.entries(effKinds).filter(([k, meta]) => resolveTrackingType(meta, k) !== 'boardgame');
    const allowedKindSet = new Set(filteredKindEntries.map(([k]) => k));
    const fallbackKind = filteredKindEntries[0]?.[0] || (isGamesOnlyModal ? 'boardgame' : 'series');
    const rawFormKind = existing?.kind || defaultKindOverride || fallbackKind;
    const formKind = allowedKindSet.has(rawFormKind) ? rawFormKind : fallbackKind;
    const formTitle = existing?.title || '';
    const formStatus = existing?.status === 'planned' ? 'pending' : existing?.status || (formKind === 'boardgame' ? 'completed' : 'pending');
    const defaultGamePlat = formKind === 'boardgame' ? tr('Mesa física', 'Tabletop') : tr('PC / Steam', 'PC / Steam');
    const currentPlat = existing?.platform || (isGamesOnlyModal ? defaultGamePlat : platforms[0] || 'Netflix');
    if (currentPlat && !platforms.includes(currentPlat)) {
      platforms = saveCustomPlatforms([...platforms, currentPlat]);
    }
    const formSeason = Number(existing?.season || 1);
    const formEp = Number(existing?.episode ?? 0);
    const formTotal = Number(existing?.totalEpisodes || 12);
    const formDuration = Number(existing?.durationMin || 120);
    const formRating = Number(existing?.rating || 8.5);
    const formNotes = existing?.notes || '';
    const rawInitWatched = String(existing?.watchedDate || existing?.completedAt || '').slice(0, 10);
    const formWatchedDate = /^\d{4}-\d{2}-\d{2}$/.test(rawInitWatched) ? rawInitWatched : '';
    let draftPosterUrl = resolveMediaPosterSrc(existing);

    const titleInp = h('input', {
      type: 'text',
      class: 'input',
      value: formTitle,
      placeholder: isGamesOnlyModal
        ? tr('Ej: Catan, Wingspan, Hades, Hollow Knight…', 'E.g. Catan, Wingspan, Hades, Hollow Knight…')
        : tr('Ej: Your Name, Severance, Dune…', 'E.g. Your Name, Severance, Dune…'),
    });
    const kindSel = h(
      'select',
      { class: 'input', 'data-media-form-kind': '1', ...(isGamesOnlyModal ? { 'data-games-only-modal': '1' } : {}) },
      ...filteredKindEntries.map(([k, meta]) => h('option', { value: k, selected: k === formKind }, tr(meta.label, meta.labelEn)))
    );
    const curGenre = existing?.genre || genres[0] || 'General';
    if (curGenre && !genres.includes(curGenre)) genres = saveGenres([...genres, curGenre]);
    const genreSel = h(
      'select',
      { class: 'input', 'data-media-form-genre': '1' },
      ...genres.map((g) => h('option', { value: g, selected: g === curGenre }, g))
    );
    const inlineGenreInp = h('input', { type: 'text', class: 'input input-sm', placeholder: tr('+ Nuevo género…', '+ New genre…') });
    const addInlineGenre = () => {
      const val = String(inlineGenreInp.value || '').trim();
      if (!val) return;
      saveGenres([...genres, val]);
      clear(genreSel);
      genreSel.append(...genres.map((g) => h('option', { value: g, selected: g === val }, g)));
      genreSel.value = val;
      inlineGenreInp.value = '';
    };
    const statusSel = h(
      'select',
      { class: 'input' },
      ...Object.entries(STATUS_META).map(([k, meta]) => h('option', { value: k, selected: k === formStatus }, tr(meta.label, meta.labelEn)))
    );

    const platSel = h('select', { class: 'input', 'data-media-form-platform': '1' });
    const rebuildPlatOptions = (selectVal = currentPlat) => {
      clear(platSel);
      platSel.append(
        ...platforms.map((p) => h('option', { value: p, selected: p === selectVal }, p))
      );
    };
    rebuildPlatOptions(currentPlat);

    const inlinePlatInp = h('input', {
      type: 'text',
      class: 'input input-sm',
      placeholder: tr('+ Nueva plataforma / categoría…', '+ New platform / category…'),
    });
    const addInlinePlat = () => {
      const val = String(inlinePlatInp.value || '').trim();
      if (!val) return;
      platforms = saveCustomPlatforms([...platforms, val]);
      rebuildPlatOptions(val);
      platSel.value = val;
      inlinePlatInp.value = '';
      showToast(tr(`Plataforma "${val}" lista.`, `Platform "${val}" ready.`), 'success', 1400);
    };
    inlinePlatInp.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        addInlinePlat();
      }
    });

    const seasonInp = h('input', { type: 'number', class: 'input', min: '1', max: '999', value: String(formSeason) });
    const epInp = h('input', { type: 'number', class: 'input', min: '0', max: '9999', value: String(formEp) });
    const totalInp = h('input', { type: 'number', class: 'input', min: '1', max: '9999', value: String(formTotal) });
    const durationInp = h('input', { type: 'number', class: 'input', min: '0', max: '9999', value: String(formDuration) });
    const ratingInp = h('input', { type: 'number', class: 'input', min: '1', max: '10', step: '0.1', value: String(formRating) });
    const watchedDateInp = h('input', {
      type: 'date',
      class: 'input',
      value: formWatchedDate,
      'data-media-watched-date': '1',
      'aria-label': tr('Fecha en que la viste (opcional)', 'Date watched (optional)'),
    });
    const notesArea = h('textarea', { class: 'input', rows: '3', placeholder: tr('Tu reseña, frase favorita o nota…', 'Your review, favorite quote, or note…') }, formNotes);

    const posterUrlInp = h('input', {
      type: 'url',
      class: 'input input-sm',
      value: draftPosterUrl.startsWith('data:') ? '' : draftPosterUrl,
      placeholder: tr('URL de póster (o sube imagen abajo)…', 'Poster image URL (or upload below)…'),
      onInput: (e) => {
        draftPosterUrl = String(e.target.value || '').trim();
        refreshPosterPreview();
      },
      onBlur: async (e) => {
        const val = String(e.target.value || '').trim();
        if (val && /^https:\/\//i.test(val)) {
          const proxied = await resolvePosterUrlSafely(val);
          if (proxied && proxied.startsWith('data:image/')) {
            draftPosterUrl = proxied;
            refreshPosterPreview();
          }
        }
      },
    });
    const posterFileInp = h('input', {
      type: 'file',
      accept: 'image/*',
      style: { display: 'none' },
      onChange: async (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        try {
          draftPosterUrl = await resizePosterImageToDataUrl(f);
          posterUrlInp.value = '';
          refreshPosterPreview();
          showToast(tr('Póster cargado.', 'Poster uploaded.'), 'success', 1500);
        } catch (err) {
          showToast(err?.message || tr('Error al cargar imagen.', 'Image upload error.'), 'error');
        }
      },
    });
    const posterPreview = h('div', { class: 'media-modal-poster-preview' });
    const refreshPosterPreview = () => {
      clear(posterPreview);
      if (draftPosterUrl) {
        posterPreview.append(
          h('img', {
            src: draftPosterUrl,
            alt: tr('Póster', 'Poster'),
            class: 'media-modal-poster-img',
            onError: () => {
              draftPosterUrl = '';
              refreshPosterPreview();
            },
          }),
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost btn-xs',
              onClick: () => {
                draftPosterUrl = '';
                posterUrlInp.value = '';
                refreshPosterPreview();
              },
            },
            tr('Quitar póster', 'Remove')
          )
        );
      } else {
        posterPreview.append(
          h('span', { class: 'sub-hint' }, tr('Sin póster (opcional)', 'No poster yet (optional)'))
        );
      }
    };
    refreshPosterPreview();

    const seasonLblText = h('span', null, tr('Temp.', 'Season'));
    const epLblText = h('span', null, tr('Ep. Visto', 'Watched'));
    const totalLblText = h('span', null, tr('Total Eps.', 'Total Eps.'));
    const episodeFieldsWrap = h(
      'div',
      { class: 'media-form-ep-grid', 'data-media-ep-fields': '1' },
      h('label', { class: 'media-form-field' }, seasonLblText, seasonInp),
      h('label', { class: 'media-form-field' }, epLblText, epInp),
      h('label', { class: 'media-form-field' }, totalLblText, totalInp)
    );
    const singleDurationWrap = h(
      'div',
      { class: 'media-form-single-grid', 'data-media-duration-fields': '1' },
      h('label', { class: 'media-form-field' }, h('span', null, tr('Duración (minutos)', 'Runtime (minutes)')), durationInp)
    );

    const formVersion = existing?.gameVersion || '1.0';
    const formPct = Math.max(0, Math.min(100, Number(existing?.progressPct ?? (existing?.status === 'completed' ? 100 : 0))));
    const formHideBar = Boolean(existing?.hideProgress);

    const gameVerInp = h('input', { type: 'text', class: 'input mono', value: formVersion, placeholder: 'v1.5 / 4.7' });
    const gamePctValSpan = h('strong', { class: 'mono', style: { color: 'var(--accent-cyan)' } }, `${formPct}%`);
    const gamePctSlider = h('input', {
      type: 'range',
      class: 'media-game-slider',
      min: '0',
      max: '100',
      step: '1',
      value: String(formPct),
      onInput: (e) => {
        gamePctValSpan.textContent = `${e.target.value}%`;
      },
    });
    const hideBarCheck = h('input', { type: 'checkbox', checked: formHideBar });
    const gameFieldsWrap = h(
      'div',
      { class: 'media-form-game-box', 'data-media-game-fields': '1' },
      h(
        'div',
        { style: { display: 'grid', gridTemplateColumns: 'minmax(110px, 150px) 1fr', gap: '10px', alignItems: 'center' } },
        h('label', { class: 'media-form-field' }, tr('Versión del juego', 'Game version'), gameVerInp),
        h(
          'div',
          { class: 'media-form-field' },
          h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' } }, tr('Avance del juego (%)', 'Game completion (%)'), gamePctValSpan),
          gamePctSlider
        )
      ),
      h(
        'label',
        { class: 'media-hide-bar-toggle' },
        hideBarCheck,
        h('span', null, tr('Ocultar línea / barra de % en la tarjeta', 'Hide % slider bar on card'))
      )
    );

    const bgMinPlayersInp = h('input', { type: 'number', class: 'input', min: '1', max: '20', value: String(existing?.minPlayers ?? 2), 'data-bg-min-players': '1' });
    const bgMaxPlayersInp = h('input', { type: 'number', class: 'input', min: '1', max: '30', value: String(existing?.maxPlayers ?? 4), 'data-bg-max-players': '1' });
    const bgDurationInp = h('input', { type: 'number', class: 'input', min: '5', max: '600', value: String(existing?.avgMinutes ?? existing?.durationMin ?? 45), 'data-bg-duration': '1' });
    const bgPlaysInp = h('input', { type: 'number', class: 'input', min: '0', max: '9999', value: String(existing?.playsCount ?? 0), 'data-bg-plays': '1' });
    const bgCompVal = existing?.complexity || 'Medio';
    const bgComplexitySel = h(
      'select',
      { class: 'input', 'data-bg-complexity': '1' },
      ...[
        { id: 'Ligero', label: tr('Ligero (Party / Familiar)', 'Light (Party / Family)') },
        { id: 'Medio', label: tr('Medio (Estrategia accesible)', 'Medium (Accessible strategy)') },
        { id: 'Estratégico', label: tr('Estratégico (Euro / Táctico)', 'Strategic (Euro / Tactical)') },
        { id: 'Experto', label: tr('Experto (Pesado)', 'Expert (Heavy)') },
      ].map((c) => h('option', { value: c.id, selected: c.id === bgCompVal }, c.label))
    );
    const bgExpansionsInp = h('input', {
      type: 'text',
      class: 'input',
      value: existing?.expansions || '',
      'data-bg-expansions': '1',
      placeholder: tr('Ej: Navegantes, Ciudades y Caballeros…', 'E.g. Seafarers, Cities & Knights…'),
    });
    const boardgameFieldsWrap = h(
      'div',
      { 'data-media-boardgame-fields': '1', style: { display: 'none', flexDirection: 'column', gap: '10px', padding: '12px', borderRadius: '14px', background: 'var(--bg-2)' } },
      h(
        'div',
        { style: { display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '8px' } },
        h('label', { class: 'media-form-field' }, tr('Jugadores mín.', 'Min players'), bgMinPlayersInp),
        h('label', { class: 'media-form-field' }, tr('Jugadores máx.', 'Max players'), bgMaxPlayersInp),
        h('label', { class: 'media-form-field' }, tr('Duración (min)', 'Avg mins'), bgDurationInp),
        h('label', { class: 'media-form-field' }, tr('Partidas jugadas', 'Plays'), bgPlaysInp)
      ),
      h(
        'div',
        { style: { display: 'grid', gridTemplateColumns: '1fr 1.4fr', gap: '8px' } },
        h('label', { class: 'media-form-field' }, tr('Complejidad', 'Complexity'), bgComplexitySel),
        h('label', { class: 'media-form-field' }, tr('Expansiones', 'Expansions'), bgExpansionsInp)
      )
    );

    const syncKindFields = () => {
      const kMeta = getEffectiveKinds()[kindSel.value] || KIND_META.series;
      const tt = resolveTrackingType(kMeta, kindSel.value);
      episodeFieldsWrap.style.display = tt === 'episodes' ? 'grid' : 'none';
      singleDurationWrap.style.display = tt === 'single' ? 'grid' : 'none';
      gameFieldsWrap.style.display = tt === 'digital_game' ? 'flex' : 'none';
      boardgameFieldsWrap.style.display = tt === 'boardgame' ? 'flex' : 'none';
      seasonLblText.textContent = tr(kMeta.containerLabel || 'Temp.', kMeta.containerLabel || 'Season');
      epLblText.textContent = kindSel.value === 'book' || kindSel.value === 'manga' ? tr('Leído', 'Read') : tr('Ep. Visto', 'Watched');
      totalLblText.textContent = kindSel.value === 'book' || kindSel.value === 'manga' ? tr('Total caps.', 'Total caps.') : tr('Total Eps.', 'Total Eps.');
    };
    kindSel.addEventListener('change', syncKindFields);
    syncKindFields();

    const body = h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
      h('label', { class: 'media-form-field' }, tr('Título de la Obra', 'Title'), titleInp),
      h(
        'div',
        { style: { display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '10px' } },
        h('label', { class: 'media-form-field' }, tr('Categoría', 'Category'), kindSel),
        h('label', { class: 'media-form-field' }, tr('Estado', 'Status'), statusSel),
        h('label', { class: 'media-form-field' }, tr('Nota ★ (1-10)', 'Rating ★'), ratingInp)
      ),
      !isGamesOnlyModal
        ? h(
            'div',
            { class: 'media-form-date-row' },
            h(
              'label',
              { class: 'media-form-field', style: { flex: '1 1 200px' } },
              h('span', null, tr('Fecha en que se vio (opcional)', 'Date watched (optional)')),
              watchedDateInp
            ),
            h(
              'div',
              { class: 'media-form-date-actions' },
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-soft btn-xs',
                  'data-media-watched-today': '1',
                  onClick: () => {
                    const now = new Date();
                    watchedDateInp.value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
                  },
                },
                tr('Hoy', 'Today')
              ),
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-ghost btn-xs',
                  'data-media-watched-clear': '1',
                  onClick: () => {
                    watchedDateInp.value = '';
                  },
                },
                tr('Sin fecha', 'Clear')
              )
            )
          )
        : null,
      h(
        'div',
        { class: 'media-form-plat-box' },
        h('label', { class: 'media-form-field', style: { flex: '1 1 180px' } }, tr('Género', 'Genre'), genreSel),
        h(
          'div',
          { style: { display: 'flex', gap: '6px', flex: '1.2 1 220px', alignItems: 'flex-end' } },
          h('label', { class: 'media-form-field', style: { flex: '1' } }, tr('Crear nuevo género', 'Create new genre'), inlineGenreInp),
          h('button', { type: 'button', class: 'btn btn-soft btn-sm', onClick: addInlineGenre }, iconSvg('plus', 12), tr('Añadir', 'Add'))
        )
      ),
      h(
        'div',
        { class: 'media-form-plat-box' },
        h('label', { class: 'media-form-field', style: { flex: '1 1 180px' } }, tr('Plataforma / Categoría', 'Platform / Category'), platSel),
        h(
          'div',
          { style: { display: 'flex', gap: '6px', flex: '1.2 1 220px', alignItems: 'flex-end' } },
          h('label', { class: 'media-form-field', style: { flex: '1' } }, tr('Crear nueva plataforma', 'Create new platform'), inlinePlatInp),
          h('button', { type: 'button', class: 'btn btn-soft btn-sm', onClick: addInlinePlat }, iconSvg('plus', 12), tr('Añadir', 'Add'))
        )
      ),
      episodeFieldsWrap,
      singleDurationWrap,
      gameFieldsWrap,
      boardgameFieldsWrap,
      h(
        'div',
        { class: 'media-poster-editor-row' },
        h(
          'div',
          { style: { flex: '1 1 240px', display: 'flex', flexDirection: 'column', gap: '6px' } },
          h('span', { style: { fontSize: '12px', fontWeight: '600' } }, tr('Póster / Portada', 'Poster / Cover')),
          h(
            'div',
            { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } },
            posterUrlInp,
            h(
              'button',
              { type: 'button', class: 'btn btn-soft btn-sm', onClick: () => posterFileInp.click() },
              iconSvg('image', 12),
              tr('Subir Póster', 'Upload Poster')
            ),
            posterFileInp
          )
        ),
        posterPreview
      ),
      h('label', { class: 'media-form-field' }, tr('Notas y Reseña Personal', 'Notes & Review'), notesArea),
      h(
        'div',
        { style: { display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '4px' } },
        h('button', { type: 'button', class: 'btn btn-ghost', onClick: () => closeModal() }, tr('Cancelar', 'Cancel')),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-primary',
            onClick: () => {
              const titleClean = String(titleInp.value || '').trim();
              if (!titleClean) {
                showToast(tr('Ingresa un título.', 'Enter a title.'), 'error');
                return;
              }
              const chosenKind = kindSel.value;
              const kMeta = getEffectiveKinds()[chosenKind] || KIND_META.series;
              const tt = resolveTrackingType(kMeta, chosenKind);
              const isSingle = tt === 'single';
              const isGame = tt === 'digital_game';
              const isBoardgame = tt === 'boardgame';
              const chosenStatus = statusSel.value === 'planned' ? 'pending' : statusSel.value;
              const totalN = isSingle || isBoardgame ? 1 : isGame ? 100 : Math.max(1, Number.parseInt(totalInp.value, 10) || 1);
              const pctVal = isGame ? Math.max(0, Math.min(100, Number.parseInt(gamePctSlider.value, 10) || 0)) : 0;
              const epN = isSingle || isBoardgame
                ? chosenStatus === 'completed'
                  ? 1
                  : 0
                : isGame
                  ? pctVal
                  : Math.max(0, Math.min(totalN, Number.parseInt(epInp.value, 10) || 0));
              const nextStatus = chosenStatus === 'completed' || (tt === 'episodes' && epN >= totalN) ? 'completed' : chosenStatus;
              const minP = Math.max(1, Number.parseInt(bgMinPlayersInp.value, 10) || 2);
              const maxP = Math.max(minP, Number.parseInt(bgMaxPlayersInp.value, 10) || minP);
              const avgM = Math.max(5, Number.parseInt(bgDurationInp.value, 10) || 45);
              const playsN = Math.max(0, Number.parseInt(bgPlaysInp.value, 10) || 0);
              const rawWatchedVal = String(watchedDateInp.value || '').trim();
              const cleanWatchedDate = /^\d{4}-\d{2}-\d{2}$/.test(rawWatchedVal) ? rawWatchedVal : '';
              const entry = {
                id: existing?.id || `med-${Date.now()}`,
                title: titleClean,
                kind: chosenKind,
                status: nextStatus,
                genre: String(genreSel.value || 'General').trim(),
                platform: isBoardgame ? tr('Mesa física', 'Tabletop') : String(platSel.value || 'General').trim(),
                season: tt === 'episodes' ? Math.max(1, Number.parseInt(seasonInp.value, 10) || 1) : 1,
                episode: nextStatus === 'completed' && !isGame ? totalN : epN,
                totalEpisodes: totalN,
                durationMin: isBoardgame ? avgM : Math.max(0, Number.parseInt(durationInp.value, 10) || 0),
                gameVersion: isGame ? String(gameVerInp.value || '1.0').trim() : '',
                progressPct: isGame ? (nextStatus === 'completed' ? 100 : pctVal) : 0,
                hideProgress: isGame ? Boolean(hideBarCheck.checked) : false,
                ...(isBoardgame
                  ? {
                      minPlayers: minP,
                      maxPlayers: maxP,
                      avgMinutes: avgM,
                      playsCount: playsN,
                      complexity: String(bgComplexitySel.value || 'Medio'),
                      expansions: String(bgExpansionsInp.value || '').trim(),
                    }
                  : {}),
                rating: Math.max(1, Math.min(10, Number.parseFloat(ratingInp.value) || 8.0)),
                favorite: Boolean(existing?.favorite),
                current: nextStatus === 'completed' && !isGame ? totalN : epN,
                total: totalN,
                import_source: existing?.import_source || 'manual',
                poster_file: existing?.poster_file && (!draftPosterUrl || draftPosterUrl.includes(existing.poster_file)) ? existing.poster_file : '',
                poster_url: existing?.poster_url || '',
                posterDataUrl: draftPosterUrl.startsWith('data:') ? draftPosterUrl : '',
                notes: String(notesArea.value || '').trim(),
                watchedDate: cleanWatchedDate,
                completedAt: nextStatus === 'completed' ? cleanWatchedDate : '',
                updatedAt: new Date().toISOString().slice(0, 10),
              };
              if (isEdit) {
                items = items.map((it) => (it.id === entry.id ? entry : it));
              } else {
                items = [entry, ...items];
              }
              saveMediaTrackerItems(items);
              closeModal();
              renderInner();
              showToast(isEdit ? tr('Obra actualizada.', 'Entry updated.') : tr('Obra agregada a tu bitácora.', 'Added to Media Tracker.'), 'success');
            },
          },
          isEdit
            ? tr('Guardar cambios', 'Save changes')
            : isGamesOnlyModal
              ? tr('Guardar juego', 'Save game')
              : tr('Guardar obra', 'Save entry')
        )
      )
    );

    openModal({
      title: isEdit
        ? isGamesOnlyModal
          ? tr('Editar Juego', 'Edit Game')
          : tr('Editar Obra / Juego', 'Edit Media Entry')
        : isGamesOnlyModal
          ? tr('Nuevo Juego de Mesa o Digital', 'New Board or Digital Game')
          : tr('Nueva Obra Cultural', 'New Media Entry'),
      width: '620px',
      body,
    });
  };

  const renderInner = () => {
    const prevScrollTop = stage.scrollTop;
    clear(shell);
    const effKinds = getEffectiveKinds();
    const isBoardgameItem = (it) => resolveTrackingType(effKinds[it.kind] || KIND_META[it.kind], it.kind) === 'boardgame';
    const isDigitalGameItem = (it) => resolveTrackingType(effKinds[it.kind] || KIND_META[it.kind], it.kind) === 'digital_game';
    const isAnyGameItem = (it) => isBoardgameItem(it) || isDigitalGameItem(it);
    const boardgameItems = items.filter(isBoardgameItem);
    const digitalGameItems = items.filter(isDigitalGameItem);
    const allGameItems = items.filter(isAnyGameItem);
    const isFeaturedItem = (it) => Boolean(it?.favorite) || Number(it?.rating || 0) >= 9.1;
    const isTop91Item = (it) => Number(it?.rating || 0) >= 9.1;
    const matchesRatingFilter = (it, rf) => {
      const r = Number(it?.rating || 0);
      if (rf === 'top91') return r >= 9.1;
      if (rf === '8plus') return r >= 8.0;
      if (rf === '7plus') return r >= 7.0;
      if (rf === 'under7') return r > 0 && r < 7.0;
      if (rf === 'unrated') return r <= 0;
      return true;
    };

    const catalogItems = items.filter((i) => !isBoardgameItem(i));
    const watchingCount = catalogItems.filter((i) => i.status === 'watching').length;
    const completedCount = catalogItems.filter((i) => i.status === 'completed').length;
    const favCount = catalogItems.filter((i) => i.favorite).length;
    const top91Count = catalogItems.filter((i) => isTop91Item(i)).length;
    const watchedOrFavCount = catalogItems.filter((i) => i.status === 'completed' || isFeaturedItem(i)).length;
    const plannedCount = catalogItems.filter((i) => i.status === 'pending' || i.status === 'planned').length;
    const watchingQueueCount = watchingCount + plannedCount;
    const activeViewKey =
      statusFilter === 'roulette'
        ? 'roulette'
        : statusFilter === 'boardgames'
          ? 'boardgames'
          : 'all';

    // Vista dedicada de Juegos de mesa (100% separada de Videojuegos y Películas/Series)
    if (activeViewKey === 'boardgames') {
      renderBoardGamesView(shell, {
        onOpenRoulette: () => {
          window.__aegisNavigateToApp?.('entertainment', 'entertainment-roulette');
        },
      });
      stage.scrollTop = prevScrollTop;
      return;
    }

    // Vista dedicada de Ruleta Interactiva 100% offline con spin-wheel
    if (activeViewKey === 'roulette') {
      const presetOverride = window.__apexRoulettePresetOnce || null;
      if (presetOverride) window.__apexRoulettePresetOnce = null;
      const customLoadOverride = window.__apexRouletteCustomLoad || null;
      if (customLoadOverride) window.__apexRouletteCustomLoad = null;
      shell.append(
        renderMediaRouletteView({
          items: catalogItems,
          customKinds,
          initialPreset: presetOverride,
          initialCustomLoad: customLoadOverride,
          onOpenCatalogItem: (item) => openMediaEditorModal(item),
          onSyncLists: (lists) => _syncMediaBackend({ roulette_lists: lists }),
          onSyncHistory: (hist) => _syncMediaBackend({ roulette_history: hist }),
        })
      );
      stage.scrollTop = prevScrollTop;
      return;
    }

    // Calcular el conjunto contextual exacto de la subcategoría + filtros activos
    const matchesKindFilter = (it) => {
      if (isBoardgameItem(it)) return false;
      const k = String(it.kind || '');
      if (kindFilter === 'cat_movie') return k === 'movie' || k === 'anime_movie' || k === 'doc';
      if (kindFilter === 'cat_anime') return k === 'anime' || k === 'anime_movie';
      if (kindFilter === 'cat_reading') return k === 'book' || k === 'manga';
      if (kindFilter !== 'all') return k === kindFilter;
      return true;
    };

    const matchesSubcat = (it) => {
      if (catalogSubcat === 'watching_queue') {
        if (watchingSubFilter === 'watching') return it.status === 'watching';
        if (watchingSubFilter === 'pending') return it.status === 'pending' || it.status === 'planned';
        return it.status === 'watching' || it.status === 'pending' || it.status === 'planned';
      }
      if (catalogSubcat === 'watched_fav') {
        if (watchedFavMode === 'fav') return Boolean(it.favorite);
        if (watchedFavMode === 'top91') return isTop91Item(it);
        if (watchedFavMode === 'no_date') {
          const isWatched = it.status === 'completed' || isFeaturedItem(it);
          const hasDate = /^\d{4}-\d{2}-\d{2}$/.test(String(it.watchedDate || it.completedAt || ''));
          return isWatched && !hasDate;
        }
        return it.status === 'completed' || isFeaturedItem(it);
      }
      if (statusFilter === 'pending') return it.status === 'pending' || it.status === 'planned';
      if (statusFilter !== 'all') return it.status === statusFilter;
      return true;
    };

    const statsScopeItems = catalogItems.filter((it) => {
      if (!matchesKindFilter(it)) return false;
      if (!matchesRatingFilter(it, ratingFilter)) return false;
      if (!matchesSubcat(it)) return false;
      return true;
    });

    const activeCatLabel = (() => {
      if (kindFilter === 'cat_movie') return tr('Películas', 'Movies');
      if (kindFilter === 'cat_anime') return 'Anime';
      if (kindFilter === 'cat_reading') return tr('Libros / Manga', 'Books / Manga');
      if (kindFilter !== 'all' && effKinds[kindFilter]) return tr(effKinds[kindFilter].label, effKinds[kindFilter].labelEn || effKinds[kindFilter].label);
      if (catalogSubcat === 'watching_queue') return tr('Para ver y En curso', 'Watchlist & Watching');
      if (catalogSubcat === 'watched_fav') {
        if (watchedFavMode === 'fav') return tr('Solo favoritas', 'Favorites only');
        if (watchedFavMode === 'top91') return tr('Nota ≥ 9.1', 'Rated ≥ 9.1');
        return tr('Vistas y favoritas', 'Watched & Favorites');
      }
      return tr('Catálogo general', 'Full Catalog');
    })();

    const listIconSvg = svg(
      'svg',
      { width: '13', height: '13', viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true' },
      svg('path', { d: 'M3 4H13M3 8H13M3 12H13', stroke: 'currentColor', 'stroke-width': '1.7', 'stroke-linecap': 'round' })
    );
    const cardsIconSvg = svg(
      'svg',
      { width: '13', height: '13', viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true' },
      svg('rect', { x: '2.2', y: '2.2', width: '4.8', height: '4.8', rx: '1.2', stroke: 'currentColor', 'stroke-width': '1.5' }),
      svg('rect', { x: '9', y: '2.2', width: '4.8', height: '4.8', rx: '1.2', stroke: 'currentColor', 'stroke-width': '1.5' }),
      svg('rect', { x: '2.2', y: '9', width: '4.8', height: '4.8', rx: '1.2', stroke: 'currentColor', 'stroke-width': '1.5' }),
      svg('rect', { x: '9', y: '9', width: '4.8', height: '4.8', rx: '1.2', stroke: 'currentColor', 'stroke-width': '1.5' })
    );

    // Cabecera unificada de Catálogo + barra de subcategorías limpia
    const subcatBar = h(
      'div',
      { class: 'media-subcat-bar', role: 'tablist', 'data-media-subcat-bar': '1' },
      h(
        'div',
        { class: 'media-subcat-primary' },
        ...[
          { id: 'all', emoji: '📚', label: tr('Catálogo general', 'General Catalog'), count: catalogItems.length },
          { id: 'watching_queue', emoji: '🍿', label: tr('Para ver y En curso', 'Watchlist & Watching'), count: watchingQueueCount },
          { id: 'watched_fav', emoji: '⭐', label: tr('Vistas y favoritas', 'Watched & Favorites'), count: watchedOrFavCount },
        ].map((sc) =>
          h(
            'button',
            {
              type: 'button',
              role: 'tab',
              class: `media-subcat-tab${catalogSubcat === sc.id ? ' is-active' : ''}`,
              'data-media-subcat': sc.id,
              'aria-selected': catalogSubcat === sc.id ? 'true' : 'false',
              onClick: () => {
                catalogSubcat = sc.id;
                statusFilter = 'all';
                resetPagination();
                renderInner();
              },
            },
            h('span', { class: 'media-subcat-emoji', 'aria-hidden': 'true' }, sc.emoji),
            h('span', null, sc.label),
            h('span', { class: 'media-subcat-count vnext-num' }, String(sc.count))
          )
        )
      ),
      catalogSubcat === 'watching_queue'
        ? h(
            'div',
            { class: 'media-subcat-secondary', 'data-media-watching-subfilter': '1' },
            ...[
              { id: 'all', label: tr(`Todas (${watchingQueueCount})`, `All (${watchingQueueCount})`) },
              { id: 'watching', label: tr(`En curso (${watchingCount})`, `Watching (${watchingCount})`) },
              { id: 'pending', label: tr(`Para ver (${plannedCount})`, `Watchlist (${plannedCount})`) },
            ].map((opt) =>
              h(
                'button',
                {
                  type: 'button',
                  class: `media-watched-pill${watchingSubFilter === opt.id ? ' active' : ''}`,
                  'data-watching-sub': opt.id,
                  onClick: () => {
                    watchingSubFilter = opt.id;
                    resetPagination();
                    renderInner();
                  },
                },
                opt.label
              )
            )
          )
        : catalogSubcat === 'watched_fav'
          ? h(
              'div',
              { class: 'media-subcat-secondary', 'data-media-watched-filter': '1' },
              ...[
                { id: 'all_watched', label: tr(`Todas vistas (${watchedOrFavCount})`, `All watched (${watchedOrFavCount})`) },
                { id: 'fav', label: tr(`★ Favoritas (${favCount})`, `★ Favorites (${favCount})`) },
                { id: 'top91', label: tr(`🏆 Nota ≥ 9.1 (${top91Count})`, `🏆 Rated ≥ 9.1 (${top91Count})`) },
                {
                  id: 'no_date',
                  label: tr(
                    `🗓️ Sin fecha (${catalogItems.filter((it) => (it.status === 'completed' || isFeaturedItem(it)) && !/^\d{4}-\d{2}-\d{2}$/.test(String(it.watchedDate || it.completedAt || ''))).length})`,
                    `🗓️ No date (${catalogItems.filter((it) => (it.status === 'completed' || isFeaturedItem(it)) && !/^\d{4}-\d{2}-\d{2}$/.test(String(it.watchedDate || it.completedAt || ''))).length})`
                  ),
                },
              ].map((opt) =>
                h(
                  'button',
                  {
                    type: 'button',
                    class: `media-watched-pill${watchedFavMode === opt.id ? ' active' : ''}`,
                    'data-watched-mode': opt.id,
                    onClick: () => {
                      watchedFavMode = opt.id;
                      resetPagination();
                      renderInner();
                    },
                  },
                  opt.label
                )
              )
            )
          : null
    );

    const compactTopBar = h(
      'div',
      { class: 'media-compact-topbar', 'data-media-active-view': catalogSubcat, 'data-tour': 'entertainment.main' },
      h(
        'div',
        { class: 'media-compact-title-row' },
        h(
          'div',
          { class: 'media-compact-heading-group' },
          h('h2', { class: 'media-compact-title' }, tr('Entretenimiento · Catálogo', 'Entertainment · Catalog')),
          h('span', { class: 'code-pill vnext-num' }, String(catalogItems.length))
        ),
        h(
          'div',
          { class: 'media-header-actions' },
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-primary btn-sm',
              'data-media-add-btn': '1',
              onClick: () => openMediaEditorModal(null, null),
            },
            iconSvg('plus', 13),
            h('span', null, tr('Agregar', 'Add'))
          ),
          h(
            'div',
            { class: 'media-view-switch', role: 'group', 'aria-label': tr('Modo de vista', 'View mode') },
            h(
              'button',
              {
                type: 'button',
                class: `media-view-switch-btn${catalogViewMode === 'list' ? ' is-active' : ''}`,
                'data-media-view-mode': 'list',
                title: tr('Vista en lista limpia agrupada', 'Clean grouped list view'),
                onClick: () => {
                  if (catalogViewMode !== 'list') {
                    saveCatalogViewMode('list');
                    resetPagination();
                    renderInner();
                  }
                },
              },
              listIconSvg,
              h('span', null, tr('Lista', 'List'))
            ),
            h(
              'button',
              {
                type: 'button',
                class: `media-view-switch-btn${catalogViewMode === 'cards' ? ' is-active' : ''}`,
                'data-media-view-mode': 'cards',
                title: tr('Vista en tarjetas con pósters', 'Poster cards view'),
                onClick: () => {
                  if (catalogViewMode !== 'cards') {
                    saveCatalogViewMode('cards');
                    resetPagination();
                    renderInner();
                  }
                },
              },
              cardsIconSvg,
              h('span', null, tr('Tarjetas', 'Cards'))
            )
          ),
          h(
            'button',
            {
              type: 'button',
              class: `btn btn-sm ${showCharts ? 'btn-soft' : 'btn-ghost'}`,
              'data-media-charts-toggle': '1',
              onClick: () => {
                showCharts = !showCharts;
                renderInner();
              },
            },
            iconSvg('pie-chart', 13),
            h('span', null, showCharts ? tr('Ocultar estadísticas', 'Hide stats') : tr('Estadísticas', 'Stats'))
          ),
          multiSelectMode
            ? h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-sm btn-primary',
                  'data-media-multiselect-toggle': '1',
                  onClick: () => {
                    multiSelectMode = false;
                    selectedMediaIds.clear();
                    renderInner();
                  },
                },
                iconSvg('check-square', 13),
                h('span', null, tr('Salir selección', 'Done'))
              )
            : null,
          h(
            'div',
            { class: 'media-more-menu-wrap' },
            h(
              'button',
              {
                type: 'button',
                class: `btn btn-sm ${moreMenuOpen || filtersExpanded ? 'btn-soft' : 'btn-ghost'}`,
                'data-media-more-btn': '1',
                'aria-expanded': moreMenuOpen ? 'true' : 'false',
                onClick: (ev) => {
                  ev.stopPropagation();
                  moreMenuOpen = !moreMenuOpen;
                  renderInner();
                },
              },
              iconSvg('sliders', 13),
              h('span', null, tr('Más', 'More')),
              filtersExpanded ? h('span', { class: 'media-more-dot' }) : null
            ),
            moreMenuOpen
              ? h(
                  'div',
                  {
                    class: 'media-more-dropdown',
                    'data-media-more-dropdown': '1',
                    onClick: (ev) => ev.stopPropagation(),
                  },
                  h(
                    'button',
                    {
                      type: 'button',
                      class: `media-more-item${filtersExpanded ? ' is-active' : ''}`,
                      'data-media-filters-toggle': '1',
                      onClick: () => {
                        filtersExpanded = !filtersExpanded;
                        moreMenuOpen = false;
                        renderInner();
                      },
                    },
                    iconSvg('sliders', 13),
                    h('span', null, filtersExpanded ? tr('Ocultar filtros avanzados', 'Hide advanced filters') : tr('Filtros avanzados', 'Advanced filters'))
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      class: `media-more-item${multiSelectMode ? ' is-active' : ''}`,
                      'data-media-multiselect-toggle': '1',
                      onClick: () => {
                        multiSelectMode = !multiSelectMode;
                        if (!multiSelectMode) selectedMediaIds.clear();
                        moreMenuOpen = false;
                        renderInner();
                      },
                    },
                    iconSvg('check-square', 13),
                    h('span', null, tr('Seleccionar varias (borrar)', 'Multi-select (delete)'))
                  ),
                  h('div', { class: 'media-more-sep' }),
                  h(
                    'button',
                    {
                      type: 'button',
                      class: 'media-more-item',
                      'data-media-import-btn': '1',
                      'data-tour': 'entertainment.import',
                      onClick: () => {
                        moreMenuOpen = false;
                        openEntertainmentImportModal(() => {
                          const backendItems = Array.isArray(store.commandState?.media_tracker?.items)
                            ? store.commandState.media_tracker.items
                            : [];
                          saveMediaTrackerItems(backendItems, { syncBackend: false });
                          renderAtlasModule(container, tabParams);
                        });
                      },
                    },
                    iconSvg('upload', 13),
                    h('span', null, tr('Importar listas', 'Import lists'))
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      class: 'media-more-item',
                      'data-media-platforms-btn': '1',
                      onClick: () => {
                        moreMenuOpen = false;
                        openPlatformManagerModal(() => renderInner());
                      },
                    },
                    iconSvg('layers', 13),
                    h('span', null, tr('Gestionar plataformas', 'Manage platforms'))
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      class: 'media-more-item',
                      'data-media-edit-kinds': '1',
                      onClick: () => {
                        moreMenuOpen = false;
                        openKindManagerModal();
                      },
                    },
                    iconSvg('edit', 13),
                    h('span', null, tr('Gestionar categorías', 'Manage categories'))
                  )
                )
              : null
          )
        )
      ),
      subcatBar
    );
    const header = compactTopBar;

    // Estadísticas instantáneas 100% HTML/CSS/SVG (0 lag, 0 Canvas ECharts) con filtro por fecha real
    const toLocalIso = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    const getItemWatchedIso = (it) => {
      const raw = String(it?.watchedDate || it?.completedAt || '').slice(0, 10);
      return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : '';
    };

    const ct = getActiveChartTheme();
    let optionalStatsDrawer = null;
    if (showCharts) {
      const now = new Date();
      const todayIso = toLocalIso(now);
      const getDateRange = (scope) => {
        if (scope === 'day') return { startIso: todayIso, endIso: todayIso, label: tr('Hoy', 'Today') };
        if (scope === 'week') {
          const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
          return { startIso: toLocalIso(d), endIso: todayIso, label: tr('Últimos 7 días', 'Last 7 days') };
        }
        if (scope === 'month') {
          const d = new Date(now.getFullYear(), now.getMonth(), 1);
          return { startIso: toLocalIso(d), endIso: todayIso, label: tr('Este mes', 'This month') };
        }
        if (scope === 'year') {
          const d = new Date(now.getFullYear(), 0, 1);
          return { startIso: toLocalIso(d), endIso: todayIso, label: String(now.getFullYear()) };
        }
        return { startIso: '', endIso: '', label: tr('Todo histórico', 'All time') };
      };

      const range = getDateRange(statsDateScope);
      const rawLog = Array.isArray(store.commandState?.media_tracker?.consumption_log)
        ? store.commandState.media_tracker.consumption_log
        : [];
      const periodLog = rawLog.filter((ev) => {
        const dIso = String(ev?.date || '').slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dIso)) return false;
        if (!range.startIso) return true;
        return dIso >= range.startIso && dIso <= range.endIso;
      });
      const loggedIds = new Set(periodLog.map((e) => String(e.media_id || '')).filter(Boolean));
      const loggedTitles = new Set(periodLog.map((e) => String(e.title || '').trim().toLowerCase()).filter(Boolean));

      const dateFilteredItems =
        statsDateScope === 'all'
          ? statsScopeItems
          : statsScopeItems.filter((it) => {
              const d = getItemWatchedIso(it);
              if (d && d >= range.startIso && d <= range.endIso) return true;
              if (loggedIds.has(String(it.id || ''))) return true;
              if (loggedTitles.has(String(it.title || '').trim().toLowerCase())) return true;
              return false;
            });

      const dWatching = dateFilteredItems.filter((i) => i.status === 'watching').length;
      const dCompleted = dateFilteredItems.filter((i) => i.status === 'completed').length;
      const dPending = dateFilteredItems.filter((i) => i.status === 'pending' || i.status === 'planned').length;
      const dFavs = dateFilteredItems.filter((i) => i.favorite).length;
      const dDatedCount = dateFilteredItems.filter((i) => Boolean(getItemWatchedIso(i))).length;
      const ratedItems = dateFilteredItems.filter((i) => Number(i.rating || 0) > 0);
      const dAvgRating = ratedItems.length
        ? (ratedItems.reduce((s, i) => s + Number(i.rating || 0), 0) / ratedItems.length).toFixed(1)
        : '—';
      const completionRate = dateFilteredItems.length > 0 ? Math.round((dCompleted / dateFilteredItems.length) * 100) : 0;
      const totalEpsPeriod =
        statsDateScope === 'all'
          ? dateFilteredItems.reduce((sum, i) => (resolveTrackingType(effKinds[i.kind], i.kind) === 'episodes' ? sum + Number(i.episode || 0) : sum), 0)
          : periodLog.reduce((sum, ev) => sum + Math.max(1, Number(ev.amount) || 1), 0) ||
            dateFilteredItems.filter((i) => i.status === 'completed').length;
      const totalFilmHours = Math.round(
        dateFilteredItems.reduce((sum, i) => (resolveTrackingType(effKinds[i.kind], i.kind) === 'single' ? sum + Number(i.durationMin || 0) : sum), 0) / 60
      );

      // Serie temporal por fecha (últimos 12 meses o últimos 7 días según período)
      const timelineBuckets = (() => {
        const monthShort = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
        const buckets = [];
        if (statsDateScope === 'week' || statsDateScope === 'day') {
          const days = statsDateScope === 'day' ? 1 : 7;
          for (let i = days - 1; i >= 0; i--) {
            const dt = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
            const iso = toLocalIso(dt);
            buckets.push({ key: iso, label: `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}`, count: 0, titles: [] });
          }
          const map = new Map(buckets.map((b) => [b.key, b]));
          for (const ev of periodLog) {
            const b = map.get(String(ev.date || '').slice(0, 10));
            if (b) {
              b.count += Math.max(1, Number(ev.amount) || 1);
              if (ev.title && !b.titles.includes(ev.title)) b.titles.push(ev.title);
            }
          }
          for (const it of dateFilteredItems) {
            const d = getItemWatchedIso(it);
            const b = d ? map.get(d) : null;
            if (b && !b.titles.includes(it.title)) {
              b.count += 1;
              b.titles.push(it.title);
            }
          }
          return buckets;
        }
        // 12 meses recientes (o año actual)
        for (let i = 11; i >= 0; i--) {
          const dt = new Date(now.getFullYear(), now.getMonth() - i, 1);
          const ym = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
          buckets.push({ key: ym, label: monthShort[dt.getMonth()], count: 0, titles: [] });
        }
        const map = new Map(buckets.map((b) => [b.key, b]));
        const countedByYmTitle = new Set();
        for (const it of statsScopeItems) {
          const d = getItemWatchedIso(it);
          if (!d) continue;
          const ym = d.slice(0, 7);
          const b = map.get(ym);
          if (b) {
            b.count += 1;
            b.titles.push(it.title);
            countedByYmTitle.add(`${ym}|${String(it.title || '').toLowerCase()}`);
          }
        }
        for (const ev of rawLog) {
          const d = String(ev?.date || '').slice(0, 10);
          if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
          const ym = d.slice(0, 7);
          const b = map.get(ym);
          if (!b) continue;
          const tk = `${ym}|${String(ev.title || '').toLowerCase()}`;
          if (!countedByYmTitle.has(tk)) {
            b.count += 1;
            if (ev.title) b.titles.push(ev.title);
            countedByYmTitle.add(tk);
          }
        }
        return buckets;
      })();
      const maxBucketCount = Math.max(1, ...timelineBuckets.map((b) => b.count));
      const totalDatedActivity = timelineBuckets.reduce((s, b) => s + b.count, 0);

      // Helper ultra liviano de barras horizontales puras HTML/CSS
      const buildFastBarList = (rows, emptyMsg) => {
        if (!rows.length) return h('span', { class: 'sub-hint' }, emptyMsg);
        const maxVal = Math.max(1, ...rows.map((r) => r.value));
        return h(
          'div',
          { class: 'media-fast-bars' },
          ...rows.map((row) =>
            h(
              'button',
              {
                type: 'button',
                class: `media-fast-bar-row${row.active ? ' is-active' : ''}${row.onClick ? ' is-clickable' : ''}`,
                onClick: row.onClick || null,
              },
              h('span', { class: 'media-fast-bar-label', title: row.label }, row.label),
              h(
                'div',
                { class: 'media-fast-bar-track' },
                h('div', {
                  class: 'media-fast-bar-fill',
                  style: { width: `${Math.max(4, Math.round((row.value / maxVal) * 100))}%`, background: row.color || 'var(--accent)' },
                })
              ),
              h('strong', { class: 'media-fast-bar-val vnext-num' }, String(row.value))
            )
          )
        );
      };

      const catCounts = Object.entries(effKinds)
        .map(([k, meta], idx) => ({
          key: k,
          label: tr(meta.label, meta.labelEn),
          color: resolveChartCategoryColor(k, meta.color, idx, ct),
          count: dateFilteredItems.filter((i) => i.kind === k).length,
        }))
        .filter((s) => s.count > 0);

      const platMap = new Map();
      for (const it of dateFilteredItems) {
        const key = String(it.platform || 'General').trim();
        platMap.set(key, (platMap.get(key) || 0) + 1);
      }
      const platRows = [...platMap.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 7)
        .map(([pName, cnt], idx) => ({
          label: pName,
          value: cnt,
          color: getChartSeriesColor(idx, ct),
          active: platformFilter === pName,
          onClick: () => {
            platformFilter = platformFilter === pName ? 'all' : pName;
            resetPagination();
            renderInner();
          },
        }));

      const genreMap = new Map();
      for (const it of dateFilteredItems) {
        const gName = String(it.genre || 'General').trim();
        genreMap.set(gName, (genreMap.get(gName) || 0) + 1);
      }
      const genreRows = [...genreMap.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([gName, cnt], idx) => ({
          label: gName,
          value: cnt,
          color: getChartSeriesColor(idx + 2, ct),
          active: genreFilter === gName,
          onClick: () => {
            genreFilter = genreFilter === gName ? 'all' : gName;
            resetPagination();
            renderInner();
          },
        }));

      const scoreHigh = dateFilteredItems.filter((i) => Number(i.rating || 0) >= 9).length;
      const scoreMid = dateFilteredItems.filter((i) => Number(i.rating || 0) >= 7 && Number(i.rating || 0) < 9).length;
      const scoreLow = dateFilteredItems.filter((i) => Number(i.rating || 0) > 0 && Number(i.rating || 0) < 7).length;

      const ratingRows = [
        { label: '9.0 – 10 ★', value: scoreHigh, color: ct.warning, active: ratingFilter === 'top91', onClick: () => { ratingFilter = ratingFilter === 'top91' ? 'all' : 'top91'; resetPagination(); renderInner(); } },
        { label: '7.0 – 8.9 ★', value: scoreMid, color: ct.primary, active: ratingFilter === '7plus', onClick: () => { ratingFilter = ratingFilter === '7plus' ? 'all' : '7plus'; resetPagination(); renderInner(); } },
        { label: '< 7.0 ★', value: scoreLow, color: ct.secondary, active: ratingFilter === 'under7', onClick: () => { ratingFilter = ratingFilter === 'under7' ? 'all' : 'under7'; resetPagination(); renderInner(); } },
      ];

      const subCostCard = buildSubscriptionCostPerUseCard(items);

      optionalStatsDrawer = h(
        'section',
        { class: 'media-stats-drawer media-fast-stats', 'data-media-stats-drawer': '1', 'data-media-stats-scope': statsDateScope },
        h(
          'div',
          { class: 'media-fast-stats-head' },
          h(
            'div',
            { class: 'media-fast-stats-title-group' },
            h('strong', null, tr(`Estadísticas · ${activeCatLabel}`, `Stats · ${activeCatLabel}`)),
            h('span', { class: 'code-pill vnext-num' }, `${dateFilteredItems.length} ${tr('obras', 'titles')}`),
            h('span', { class: 'sub-hint' }, tr(`${dDatedCount} con fecha`, `${dDatedCount} dated`))
          ),
          h(
            'div',
            { class: 'hub-scope-switch', 'data-media-stats-date-switch': '1' },
            ...[
              { id: 'all', label: tr('Todo', 'All') },
              { id: 'year', label: tr('Año', 'Year') },
              { id: 'month', label: tr('Mes', 'Month') },
              { id: 'week', label: tr('Semana', 'Week') },
              { id: 'day', label: tr('Hoy', 'Today') },
            ].map((sc) =>
              h(
                'button',
                {
                  type: 'button',
                  class: `hub-scope-btn${statsDateScope === sc.id ? ' is-active' : ''}`,
                  'data-stats-date-scope': sc.id,
                  onClick: () => {
                    statsDateScope = sc.id;
                    renderInner();
                  },
                },
                sc.label
              )
            )
          )
        ),
        h(
          'div',
          { class: 'media-fast-kpi-grid' },
          h(
            'div',
            { class: 'media-fast-kpi' },
            h('span', { class: 'sub-hint' }, tr('Obras en período', 'Titles in scope')),
            h('strong', { class: 'vnext-num' }, String(dateFilteredItems.length)),
            h('span', { class: 'sub-hint' }, `${dWatching} ${tr('en curso', 'watching')} · ${dPending} ${tr('para ver', 'watchlist')}`)
          ),
          h(
            'div',
            { class: 'media-fast-kpi' },
            h('span', { class: 'sub-hint' }, tr('Completadas', 'Completed')),
            h('strong', { class: 'vnext-num', style: { color: 'var(--accent-emerald, #22c55e)' } }, String(dCompleted)),
            h('span', { class: 'sub-hint' }, tr(`${completionRate}% tasa de cierre`, `${completionRate}% completion rate`))
          ),
          h(
            'div',
            { class: 'media-fast-kpi' },
            h('span', { class: 'sub-hint' }, tr('Volumen visto', 'Volume watched')),
            h('strong', { class: 'vnext-num', style: { color: 'var(--accent)' } }, `${totalEpsPeriod} eps`),
            h('span', { class: 'sub-hint' }, totalFilmHours > 0 ? `${totalFilmHours}h ${tr('en películas', 'movies')}` : range.label)
          ),
          h(
            'div',
            { class: 'media-fast-kpi' },
            h('span', { class: 'sub-hint' }, tr('Nota media ★', 'Avg Rating ★')),
            h('strong', { class: 'vnext-num', style: { color: 'var(--accent-amber, #f59e0b)' } }, `${dAvgRating} ★`),
            h('span', { class: 'sub-hint' }, tr(`${dFavs} favoritas`, `${dFavs} favorites`))
          )
        ),
        h(
          'div',
          { class: 'media-fast-stats-grid' },
          h(
            'div',
            { class: 'media-chart-pane media-fast-timeline-pane' },
            h(
              'div',
              { class: 'media-fast-pane-head' },
              h('h3', { class: 'media-chart-title' }, statsDateScope === 'week' || statsDateScope === 'day' ? tr('Actividad por día', 'Activity by day') : tr('Actividad por fecha (12 meses)', 'Activity by date (12 months)')),
              h('span', { class: 'code-pill vnext-num' }, `${totalDatedActivity} ${tr('fechadas', 'dated')}`)
            ),
            totalDatedActivity > 0
              ? h(
                  'div',
                  { class: 'media-fast-timeline-bars' },
                  ...timelineBuckets.map((b) =>
                    h(
                      'div',
                      {
                        class: 'media-fast-timeline-col',
                        title: b.titles.length ? `${b.key}: ${b.count} (${b.titles.slice(0, 4).join(', ')})` : `${b.key}: 0`,
                      },
                      h('span', { class: 'media-fast-timeline-num vnext-num' }, b.count > 0 ? String(b.count) : ''),
                      h(
                        'div',
                        { class: 'media-fast-timeline-track' },
                        h('div', {
                          class: 'media-fast-timeline-bar',
                          style: { height: b.count > 0 ? `${Math.max(10, Math.round((b.count / maxBucketCount) * 100))}%` : '2px', opacity: b.count > 0 ? '1' : '0.2' },
                        })
                      ),
                      h('span', { class: 'media-fast-timeline-lbl' }, b.label)
                    )
                  )
                )
              : h('p', { class: 'sub-hint', style: { margin: '8px 0 0' } }, tr('Poné la fecha en que viste tus series o películas (o usá +1) para ver tu historial temporal acá.', 'Set a watched date on your movies/series (or use +1) to see your timeline here.'))
          ),
          h(
            'div',
            { class: 'media-chart-pane' },
            h('h3', { class: 'media-chart-title' }, tr('Por categoría', 'By category')),
            h(
              'div',
              { class: 'media-donut-wrap' },
              buildCategoryDonutChart(catCounts, dateFilteredItems.length),
              h(
                'div',
                { class: 'media-chart-legend' },
                ...(catCounts.length > 0
                  ? catCounts.map((c) =>
                      h(
                        'button',
                        {
                          type: 'button',
                          class: `media-legend-pill ${kindFilter === c.key ? 'active' : ''}`,
                          onClick: () => {
                            kindFilter = kindFilter === c.key ? 'all' : c.key;
                            resetPagination();
                            renderInner();
                          },
                        },
                        h('span', { class: 'media-legend-dot', style: { background: c.color } }),
                        h('span', null, c.label),
                        h('strong', { class: 'vnext-num' }, String(c.count))
                      )
                    )
                  : [h('span', { class: 'sub-hint' }, tr('Sin obras en este período.', 'No entries in this period.'))])
              )
            )
          ),
          h(
            'div',
            { class: 'media-chart-pane' },
            h('h3', { class: 'media-chart-title' }, tr('Por plataforma', 'By platform')),
            buildFastBarList(platRows, tr('Sin plataformas en este período.', 'No platforms in this period.'))
          ),
          h(
            'div',
            { class: 'media-chart-pane' },
            h('h3', { class: 'media-chart-title' }, tr('Calificaciones ★ & Géneros', 'Ratings ★ & Genres')),
            buildFastBarList(ratingRows, tr('Sin notas aún.', 'No ratings yet.')),
            genreRows.length > 0
              ? h('div', { style: { marginTop: '12px', paddingTop: '10px', borderTop: '1px solid var(--border-subtle, rgba(255,255,255,0.06))' } }, buildFastBarList(genreRows.slice(0, 4), ''))
              : null
          ),
          subCostCard
        )
      );
    }

    const normalizeSearchStr = (raw) =>
      String(raw || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();

    const resultsHost = h('div', { class: 'media-catalog-results-host' });
    let refreshResultsOnly = () => renderInner();

    const searchInp = h('input', {
      type: 'search',
      class: 'input input-sm',
      'data-media-search-input': '1',
      value: queryText,
      placeholder: tr('Filtrar título, plataforma o nota…', 'Filter title, platform, or note…'),
      style: { minWidth: '180px', flex: '1 1 180px' },
      onInput: (e) => {
        queryText = e.target.value;
        resetPagination();
        if (searchDebounceTimer) window.clearTimeout(searchDebounceTimer);
        searchDebounceTimer = window.setTimeout(() => {
          searchDebounceTimer = null;
          refreshResultsOnly();
        }, 140);
      },
      onSearch: (e) => {
        queryText = e.target.value;
        resetPagination();
        if (searchDebounceTimer) {
          window.clearTimeout(searchDebounceTimer);
          searchDebounceTimer = null;
        }
        refreshResultsOnly();
      },
    });

    const platformSelectFilter = h(
      'select',
      {
        class: 'input input-sm',
        style: { width: 'auto', minWidth: '146px', paddingRight: '38px' },
        'aria-label': tr('Filtrar por plataforma', 'Filter by platform'),
        onChange: (e) => {
          platformFilter = e.target.value;
          resetPagination();
          renderInner();
        },
      },
      h('option', { value: 'all', selected: platformFilter === 'all' }, tr('Todas las plataformas', 'All platforms')),
      ...platforms.map((p) => h('option', { value: p, selected: platformFilter === p }, p))
    );

    const genreSelectFilter = h(
      'select',
      {
        class: 'input input-sm',
        style: { width: 'auto', minWidth: '138px', paddingRight: '38px' },
        'data-media-genre-filter': '1',
        'aria-label': tr('Filtrar por género', 'Filter by genre'),
        onChange: (e) => {
          genreFilter = e.target.value;
          resetPagination();
          renderInner();
        },
      },
      h('option', { value: 'all', selected: genreFilter === 'all' }, tr('Todos los géneros', 'All genres')),
      ...genres.map((g) => h('option', { value: g, selected: genreFilter === g }, g))
    );

    const ratingSelectFilter = h(
      'select',
      {
        class: 'input input-sm',
        style: { width: 'auto', minWidth: '142px', paddingRight: '38px' },
        'data-media-rating-filter': '1',
        'aria-label': tr('Filtrar por estrellas', 'Filter by rating'),
        onChange: (e) => {
          ratingFilter = e.target.value;
          resetPagination();
          renderInner();
        },
      },
      h('option', { value: 'all', selected: ratingFilter === 'all' }, tr('Todas las notas', 'All ratings')),
      h('option', { value: 'top91', selected: ratingFilter === 'top91' }, tr('★ 9.1+ (Top)', '★ 9.1+ (Top)')),
      h('option', { value: '8plus', selected: ratingFilter === '8plus' }, tr('★ 8+', '★ 8+')),
      h('option', { value: '7plus', selected: ratingFilter === '7plus' }, tr('★ 7+', '★ 7+')),
      h('option', { value: 'under7', selected: ratingFilter === 'under7' }, tr('★ < 7', '★ < 7')),
      h('option', { value: 'unrated', selected: ratingFilter === 'unrated' }, tr('Sin calificar', 'Unrated'))
    );

    const sortSelectFilter = h(
      'select',
      {
        class: 'input input-sm',
        style: { width: 'auto', minWidth: '138px', paddingRight: '38px' },
        'data-media-sort-select': '1',
        'aria-label': tr('Ordenar obras', 'Sort entries'),
        onChange: (e) => {
          sortBy = e.target.value;
          resetPagination();
          renderInner();
        },
      },
      h('option', { value: 'recent', selected: sortBy === 'recent' }, tr('Recientes', 'Recent')),
      h('option', { value: 'rating_desc', selected: sortBy === 'rating_desc' }, tr('Mejor nota ↓', 'Top rated ↓')),
      h('option', { value: 'rating_asc', selected: sortBy === 'rating_asc' }, tr('Peor nota ↑', 'Lowest rated ↑')),
      h('option', { value: 'az', selected: sortBy === 'az' }, tr('Título A–Z', 'Title A–Z'))
    );

    const unifiedCategories = [
      { id: 'all', label: tr('✨ Todas', '✨ All') },
      { id: 'cat_movie', label: tr('🎬 Película', '🎬 Movie') },
      { id: 'series', label: tr('📺 Serie', '📺 Series') },
      { id: 'cat_anime', label: '⛩️ Anime' },
      { id: 'cat_reading', label: tr('📖 Libro / Manga', '📖 Book / Manga') },
      { id: 'game', label: tr('🎮 Videojuego', '🎮 Video game') },
    ];
    for (const [kId, meta] of Object.entries(effKinds)) {
      if (!KIND_META[kId] && resolveTrackingType(meta, kId) !== 'boardgame') {
        const rawLbl = tr(meta.label, meta.labelEn || meta.label);
        unifiedCategories.push({ id: kId, label: `🏷️ ${rawLbl}` });
      }
    }

    const statusSelectFilter =
      catalogSubcat === 'all'
        ? h(
            'select',
            {
              class: 'input input-sm',
              style: { width: 'auto', minWidth: '132px', paddingRight: '38px' },
              'data-media-status-select': '1',
              'aria-label': tr('Filtrar por estado', 'Filter by status'),
              onChange: (e) => {
                statusFilter = e.target.value;
                resetPagination();
                renderInner();
              },
            },
            h('option', { value: 'all', selected: statusFilter === 'all' }, tr('Todos los estados', 'All statuses')),
            h('option', { value: 'watching', selected: statusFilter === 'watching' }, tr('En curso', 'In progress')),
            h('option', { value: 'pending', selected: statusFilter === 'pending' }, tr('Para ver', 'Watchlist')),
            h('option', { value: 'completed', selected: statusFilter === 'completed' }, tr('Completados', 'Completed'))
          )
        : null;

    const toolbar = h(
      'section',
      { class: `media-horizontal-filters${filtersExpanded ? '' : ' is-slim'}`, 'data-media-filters-strip': '1' },
      h(
        'div',
        { class: 'media-filter-slim-row' },
        h(
          'div',
          { class: 'media-filter-pills-row' },
          ...unifiedCategories.map((cat) =>
            h(
              'button',
              {
                type: 'button',
                class: `media-cat-pill${kindFilter === cat.id ? ' active' : ''}`,
                'data-media-kind': cat.id,
                onClick: () => {
                  kindFilter = cat.id;
                  resetPagination();
                  renderInner();
                },
              },
              cat.label
            )
          )
        ),
        h(
          'div',
          { class: 'media-filter-quick-right' },
          sortSelectFilter,
          searchInp
        )
      ),
      filtersExpanded
        ? h(
            'div',
            { class: 'media-filter-controls-row' },
            statusSelectFilter,
            platformSelectFilter,
            genreSelectFilter,
            ratingSelectFilter
          )
        : null
    );

    const formatShortDate = (iso) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso || ''))) return '—';
      const [y, m, d] = String(iso).split('-');
      return `${d}/${m}/${y.slice(2)}`;
    };

    const noteBubbleSvg = svg(
      'svg',
      { width: '13', height: '13', viewBox: '0 0 16 16', fill: 'currentColor', 'aria-hidden': 'true' },
      svg('path', { d: 'M8 2.2C4.6 2.2 2 4.4 2 7.2c0 1.4.7 2.7 1.9 3.6-.1.9-.5 1.8-1 2.4 1.2-.1 2.4-.5 3.3-1.1.6.1 1.2.2 1.8.2 3.4 0 6-2.2 6-5.1S11.4 2.2 8 2.2z' })
    );

    const buildCatalogNodes = () => {
      const q = normalizeSearchStr(queryText.trim());
      const qTerms = q ? q.split(/\s+/).filter(Boolean) : [];
      const visibleItems = catalogItems.filter((it) => {
        if (!matchesKindFilter(it)) return false;
        if (!matchesSubcat(it)) return false;
        if (platformFilter !== 'all' && String(it.platform || '') !== platformFilter) return false;
        if (genreFilter !== 'all' && String(it.genre || 'General') !== genreFilter) return false;
        if (!matchesRatingFilter(it, ratingFilter)) return false;
        if (qTerms.length > 0) {
          const hay = normalizeSearchStr(`${it.title} ${it.platform || ''} ${it.genre || ''} ${it.rating || ''} ${it.watchedDate || it.completedAt || ''} ${it.gameVersion || ''} ${it.notes || ''}`);
          if (!qTerms.every((term) => hay.includes(term))) return false;
        }
        return true;
      });

      const getProgressScore = (it) => {
        const km = effKinds[it.kind] || KIND_META.series;
        const tt = resolveTrackingType(km, it.kind);
        if (tt === 'digital_game') return Number(it.progressPct ?? (it.status === 'completed' ? 100 : 0));
        if (tt === 'single') return it.status === 'completed' ? 100 : it.status === 'watching' ? 50 : 0;
        const ep = Number(it.episode || 0);
        const tot = Math.max(1, Number(it.totalEpisodes || 1));
        return (ep / tot) * 100 + ep * 0.001;
      };
      const getKindLabel = (it) => {
        const km = effKinds[it.kind] || KIND_META.series;
        return tr(km.label, km.labelEn);
      };

      const dirMul = sortDir === 'asc' ? 1 : -1;
      if (sortBy === 'rating_desc') {
        visibleItems.sort((a, b) => Number(b.rating || 0) - Number(a.rating || 0));
      } else if (sortBy === 'rating_asc') {
        visibleItems.sort((a, b) => (Number(a.rating || 0) || 99) - (Number(b.rating || 0) || 99));
      } else if (sortBy === 'az') {
        visibleItems.sort((a, b) => String(a.title || '').localeCompare(String(b.title || '')) * (sortDir === 'desc' ? -1 : 1));
      } else if (sortBy === 'progress') {
        visibleItems.sort((a, b) => (getProgressScore(a) - getProgressScore(b)) * dirMul);
      } else if (sortBy === 'type') {
        visibleItems.sort((a, b) => getKindLabel(a).localeCompare(getKindLabel(b)) * dirMul);
      } else if (sortBy === 'date') {
        visibleItems.sort((a, b) => {
          const da = getItemWatchedIso(a);
          const db = getItemWatchedIso(b);
          if (!da && !db) return 0;
          if (!da) return 1;
          if (!db) return -1;
          return da.localeCompare(db) * dirMul;
        });
      } else if (catalogViewMode === 'list' && (catalogSubcat === 'all' || catalogSubcat === 'watching_queue') && statusFilter === 'all') {
        const statusOrder = { watching: 0, completed: 1, pending: 2, planned: 2 };
        visibleItems.sort((a, b) => (statusOrder[a.status] ?? 2) - (statusOrder[b.status] ?? 2));
      }

      const pageSize = getPageSize();
      const totalVisible = visibleItems.length;
      const totalPages = Math.max(1, Math.ceil(totalVisible / pageSize));
      if (currentPage > totalPages) currentPage = totalPages;
      const startIdx = (currentPage - 1) * pageSize;
      const endIdx = Math.min(totalVisible, startIdx + pageSize + extraLoaded);
      const pagedItems = visibleItems.slice(startIdx, endIdx);

      const todayIsoNow = toLocalIso(new Date());

      // Vista Lista limpia inspirada en AniList (agrupada por estado, columnas claras y cero ruido visual)
      const buildMediaListRow = (it) => {
        const kMeta = effKinds[it.kind] || effKinds.series || KIND_META.series;
        const tt = resolveTrackingType(kMeta, it.kind);
        const isSingle = tt === 'single';
        const isGame = tt === 'digital_game';
        const posterSrc = resolveMediaPosterSrc(it);
        const isSelected = multiSelectMode && selectedMediaIds.has(it.id);
        const watchedIso = getItemWatchedIso(it);
        const ratingNum = Number(it.rating || 0);
        const pct = isGame
          ? Math.max(0, Math.min(100, Number(it.progressPct ?? (it.status === 'completed' ? 100 : 0))))
          : isSingle
            ? it.status === 'completed'
              ? 100
              : 0
            : Math.min(100, Math.round((Number(it.episode || 0) / Math.max(1, Number(it.totalEpisodes || 1))) * 100));

        const subParts = [];
        if (it.platform && it.platform !== 'General') subParts.push(it.platform);
        if (it.genre && it.genre !== 'General') subParts.push(it.genre);
        if (isGame && it.gameVersion) subParts.push(`v${String(it.gameVersion).replace(/^v/i, '')}`);

        const progressCell = (() => {
          if (isGame) {
            return h(
              'div',
              { class: 'media-list-prog-wrap' },
              h('span', { class: 'vnext-num' }, `${pct}%`)
            );
          }
          if (isSingle) {
            return h(
              'div',
              { class: 'media-list-prog-wrap' },
              h('span', { class: 'vnext-num' }, it.durationMin > 0 ? `${it.durationMin}m` : '1'),
              it.status !== 'completed'
                ? h(
                    'button',
                    {
                      type: 'button',
                      class: 'media-list-plus-btn',
                      'data-media-complete-btn': it.id,
                      title: tr('Marcar como vista', 'Mark as watched'),
                      onClick: (ev) => {
                        ev.stopPropagation();
                        items = items.map((x) =>
                          x.id === it.id
                            ? { ...x, status: 'completed', episode: 1, totalEpisodes: 1, watchedDate: x.watchedDate || todayIsoNow, completedAt: x.completedAt || x.watchedDate || todayIsoNow, updatedAt: todayIsoNow }
                            : x
                        );
                        saveMediaTrackerItems(items);
                        recordMediaConsumption({ mediaItem: it, amount: 1, unit: kMeta.unit || 'ep' });
                        triggerEntertainmentAutoHabits(it.kind);
                        renderInner();
                      },
                    },
                    '✓'
                  )
                : null
            );
          }
          if (it.status === 'pending' || it.status === 'planned') {
            return h(
              'div',
              { class: 'media-list-prog-wrap' },
              h('span', { class: 'vnext-num sub-hint' }, `0 / ${it.totalEpisodes || '?'}`),
              h(
                'button',
                {
                  type: 'button',
                  class: 'media-list-plus-btn is-start',
                  'data-media-start-btn': it.id,
                  title: tr('Pasar a En curso', 'Start watching'),
                  onClick: (ev) => {
                    ev.stopPropagation();
                    items = items.map((x) => (x.id === it.id ? { ...x, status: 'watching', updatedAt: todayIsoNow } : x));
                    saveMediaTrackerItems(items);
                    renderInner();
                  },
                },
                '▶'
              )
            );
          }
          const epText =
            it.status === 'completed'
              ? `${it.episode || it.totalEpisodes || 1}`
              : `${it.episode || 0} / ${it.totalEpisodes || '?'}`;
          return h(
            'div',
            { class: 'media-list-prog-wrap' },
            h('span', { class: 'vnext-num' }, Number(it.season || 1) > 1 ? `T${it.season} · ${epText}` : epText),
            it.status !== 'completed'
              ? h(
                  'button',
                  {
                    type: 'button',
                    class: 'media-list-plus-btn',
                    'data-media-ep-plus': it.id,
                    title: tr(`Sumar +1 ${kMeta.unit}`, `Add +1 ${kMeta.unit}`),
                    onClick: (ev) => {
                      ev.stopPropagation();
                      items = items.map((x) => {
                        if (x.id !== it.id) return x;
                        const total = Math.max(1, Number(x.totalEpisodes || 1));
                        const nextEp = Math.min(total, Number(x.episode || 0) + 1);
                        const done = nextEp >= total;
                        return {
                          ...x,
                          episode: nextEp,
                          status: done ? 'completed' : 'watching',
                          watchedDate: done ? x.watchedDate || todayIsoNow : x.watchedDate || '',
                          completedAt: done ? x.completedAt || x.watchedDate || todayIsoNow : '',
                          updatedAt: todayIsoNow,
                        };
                      });
                      saveMediaTrackerItems(items);
                      recordMediaConsumption({ mediaItem: it, amount: 1, unit: kMeta.unit || 'ep' });
                      triggerEntertainmentAutoHabits(it.kind);
                      renderInner();
                    },
                  },
                  '+1'
                )
              : null
          );
        })();

        return h(
          'div',
          {
            class: `media-list-row${isSelected ? ' is-bulk-selected' : ''}${multiSelectMode ? ' is-bulk-mode' : ''}`,
            'data-media-id': it.id,
            'data-media-list-row': '1',
            onClick: (ev) => {
              if (ev.target.closest('button, input, select, a')) return;
              if (multiSelectMode) {
                if (selectedMediaIds.has(it.id)) selectedMediaIds.delete(it.id);
                else selectedMediaIds.add(it.id);
                refreshResultsOnly();
              } else {
                openMediaEditorModal(it);
              }
            },
          },
          h(
            'div',
            { class: 'media-list-col-title' },
            multiSelectMode
              ? h('input', {
                  type: 'checkbox',
                  class: 'media-bulk-chk',
                  'data-media-bulk-chk': it.id,
                  checked: isSelected,
                  'aria-label': `${tr('Seleccionar', 'Select')} ${it.title}`,
                  onChange: (ev) => {
                    ev.stopPropagation();
                    if (ev.target.checked) selectedMediaIds.add(it.id);
                    else selectedMediaIds.delete(it.id);
                    refreshResultsOnly();
                  },
                })
              : null,
            posterSrc
              ? h('img', {
                  src: posterSrc,
                  alt: it.title,
                  class: 'media-list-thumb',
                  loading: 'lazy',
                  decoding: 'async',
                  onError: (e) => {
                    e.currentTarget.replaceWith(h('div', { class: 'media-list-thumb is-fallback' }, iconSvg('film', 15)));
                  },
                })
              : h('div', { class: 'media-list-thumb is-fallback' }, iconSvg(it.kind === 'book' || it.kind === 'manga' ? 'bookmark' : 'film', 15)),
            h(
              'div',
              { class: 'media-list-title-text' },
              h('span', { class: 'media-list-name' }, it.title),
              subParts.length > 0 ? h('span', { class: 'media-list-sub' }, subParts.join(' · ')) : null
            ),
            h(
              'div',
              { class: 'media-list-inline-flags' },
              it.notes
                ? h('span', { class: 'media-list-note-dot', title: it.notes, 'aria-label': it.notes }, noteBubbleSvg)
                : null,
              h(
                'button',
                {
                  type: 'button',
                  class: `media-list-fav-btn${it.favorite ? ' is-fav-on' : ''}`,
                  title: tr('Marcar favorita', 'Toggle favorite'),
                  onClick: (ev) => {
                    ev.stopPropagation();
                    items = items.map((x) => (x.id === it.id ? { ...x, favorite: !x.favorite } : x));
                    saveMediaTrackerItems(items);
                    renderInner();
                  },
                },
                iconSvg('star', 13)
              )
            )
          ),
          h(
            'div',
            { class: `media-list-col-score vnext-num${ratingNum >= 9.1 ? ' is-top' : ''}` },
            ratingNum > 0 ? ratingNum.toFixed(1) : '—'
          ),
          h('div', { class: 'media-list-col-prog' }, progressCell),
          h('div', { class: 'media-list-col-type' }, tr(kMeta.label, kMeta.labelEn)),
          h(
            'div',
            { class: 'media-list-col-date vnext-num', title: watchedIso || tr('Sin fecha registrada', 'No date set') },
            formatShortDate(watchedIso)
          ),
          h(
            'div',
            { class: 'media-list-col-actions' },
            h(
              'button',
              {
                type: 'button',
                class: 'btn btn-ghost btn-xs',
                title: tr('Editar obra', 'Edit entry'),
                onClick: (ev) => {
                  ev.stopPropagation();
                  openMediaEditorModal(it);
                },
              },
              iconSvg('edit', 12)
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'btn btn-ghost btn-xs',
                'data-media-delete-btn': it.id,
                title: tr('Eliminar', 'Delete'),
                onClick: (ev) => {
                  ev.stopPropagation();
                  items = items.filter((x) => x.id !== it.id);
                  saveMediaTrackerItems(items);
                  renderInner();
                  showToast(tr('Obra eliminada.', 'Entry removed.'), 'info', 1500);
                },
              },
              iconSvg('trash', 12)
            )
          )
        );
      };

      const buildGroupedListView = () => {
        if (pagedItems.length === 0) {
          return h(
            'div',
            { class: 'empty-state visual-section-card' },
            h('p', null, tr('No hay obras registradas con este filtro.', 'No entries match this filter.')),
            h(
              'button',
              { type: 'button', class: 'btn btn-primary btn-sm', onClick: () => openMediaEditorModal(null) },
              tr('Agregar obra', 'Add entry')
            )
          );
        }

        const shouldGroupByStatus =
          (catalogSubcat === 'all' && statusFilter === 'all') ||
          (catalogSubcat === 'watching_queue' && watchingSubFilter === 'all');

        const sections = [];
        if (shouldGroupByStatus) {
          const buckets =
            catalogSubcat === 'watching_queue'
              ? [
                  { id: 'watching', label: tr('En curso', 'Watching'), dot: 'var(--accent)', items: [] },
                  { id: 'pending', label: tr('Para ver', 'Planning'), dot: 'var(--accent-amber, #f59e0b)', items: [] },
                ]
              : [
                  { id: 'watching', label: tr('En curso', 'Watching'), dot: 'var(--accent)', items: [] },
                  { id: 'completed', label: tr('Completadas', 'Completed'), dot: 'var(--accent-emerald, #22c55e)', items: [] },
                  { id: 'pending', label: tr('Para ver', 'Planning'), dot: 'var(--accent-amber, #f59e0b)', items: [] },
                ];
          const bMap = new Map(buckets.map((b) => [b.id, b]));
          for (const it of pagedItems) {
            const st = it.status === 'planned' ? 'pending' : it.status || 'pending';
            const target = bMap.get(st) || buckets[buckets.length - 1];
            target.items.push(it);
          }
          for (const b of buckets) {
            if (b.items.length > 0) sections.push(b);
          }
        } else {
          const singleLabel =
            catalogSubcat === 'watched_fav'
              ? watchedFavMode === 'fav'
                ? tr('★ Favoritas', '★ Favorites')
                : watchedFavMode === 'top91'
                  ? tr('🏆 Nota ≥ 9.1', '🏆 Rated ≥ 9.1')
                  : tr('Completadas y favoritas', 'Completed & Favorites')
              : catalogSubcat === 'watching_queue'
                ? watchingSubFilter === 'watching'
                  ? tr('En curso', 'Watching')
                  : tr('Para ver', 'Planning')
                : tr(STATUS_META[statusFilter]?.label || 'Catálogo', STATUS_META[statusFilter]?.labelEn || 'Catalog');
          sections.push({ id: 'single', label: singleLabel, dot: 'var(--accent)', items: pagedItems });
        }

        const toggleColSort = (col) => {
          if (col === 'rating') {
            if (sortBy === 'rating_desc') {
              sortBy = 'rating_asc';
              sortDir = 'asc';
            } else {
              sortBy = 'rating_desc';
              sortDir = 'desc';
            }
          } else if (col === 'title') {
            if (sortBy === 'az') sortDir = sortDir === 'asc' ? 'desc' : 'asc';
            else {
              sortBy = 'az';
              sortDir = 'asc';
            }
          } else {
            if (sortBy === col) sortDir = sortDir === 'desc' ? 'asc' : 'desc';
            else {
              sortBy = col;
              sortDir = col === 'type' ? 'asc' : 'desc';
            }
          }
          resetPagination();
          refreshResultsOnly();
        };

        const sortArrow = (col) => {
          if (col === 'rating') {
            if (sortBy === 'rating_desc') return ' ↓';
            if (sortBy === 'rating_asc') return ' ↑';
            return '';
          }
          if (col === 'title') return sortBy === 'az' ? (sortDir === 'asc' ? ' ↑' : ' ↓') : '';
          return sortBy === col ? (sortDir === 'desc' ? ' ↓' : ' ↑') : '';
        };

        const colSortBtn = (col, cls, label) =>
          h(
            'button',
            {
              type: 'button',
              class: `media-list-sort-btn ${cls}${sortArrow(col) ? ' is-sorted' : ''}`,
              'data-media-sort-col': col,
              title: tr(`Ordenar por ${label}`, `Sort by ${label}`),
              onClick: () => toggleColSort(col),
            },
            `${label}${sortArrow(col)}`
          );

        return h(
          'div',
          { class: 'media-list-sections', 'data-media-list-view': '1' },
          ...sections.map((sec) =>
            h(
              'section',
              { class: 'media-list-group', 'data-media-group': sec.id },
              h(
                'div',
                { class: 'media-list-group-head' },
                h('span', { class: 'media-list-group-dot', style: { background: sec.dot } }),
                h('h3', { class: 'media-list-group-title' }, sec.label),
                h('span', { class: 'media-list-group-count vnext-num' }, String(sec.items.length))
              ),
              h(
                'div',
                { class: 'media-list-table' },
                h(
                  'div',
                  { class: 'media-list-head' },
                  colSortBtn('title', 'media-list-col-title', tr('Obra', 'Title')),
                  colSortBtn('rating', 'media-list-col-score', tr('Nota', 'Score')),
                  colSortBtn('progress', 'media-list-col-prog', tr('Progreso', 'Progress')),
                  colSortBtn('type', 'media-list-col-type', tr('Tipo', 'Type')),
                  colSortBtn('date', 'media-list-col-date', tr('Fecha', 'Date')),
                  h('span', { class: 'media-list-col-actions' }, '')
                ),
                ...sec.items.map(buildMediaListRow)
              )
            )
          )
        );
      };

      const cardsGrid = catalogViewMode !== 'cards' ? null : h(
        'div',
        { class: 'media-cards-grid', ...(activeViewKey === 'boardgames' ? { 'data-media-boardgames-grid': '1' } : {}) },
        ...(pagedItems.length > 0
          ? pagedItems.map((it) => {
            const kMeta = effKinds[it.kind] || effKinds.series || KIND_META.series;
            const sMeta = STATUS_META[it.status === 'planned' ? 'pending' : it.status] || STATUS_META.watching;
            const tt = resolveTrackingType(kMeta, it.kind);
            const isSingle = tt === 'single';
            const isGame = tt === 'digital_game';
            const isBoardgame = tt === 'boardgame';
            const pct = isGame
              ? Math.max(0, Math.min(100, Number(it.progressPct ?? (it.status === 'completed' ? 100 : 0))))
              : isSingle
                ? it.status === 'completed'
                  ? 100
                  : it.status === 'watching'
                    ? 50
                    : 0
                : Math.min(100, Math.round((Number(it.episode || 0) / Math.max(1, Number(it.totalEpisodes || 1))) * 100));
            const posterSrc = resolveMediaPosterSrc(it);
            const isSelected = multiSelectMode && selectedMediaIds.has(it.id);

            return h(
              'article',
              {
                class: `media-entry-card visual-section-card ${sMeta.pillCls}${isSelected ? ' is-bulk-selected' : ''}${multiSelectMode ? ' is-bulk-mode' : ''}`,
                'data-media-id': it.id,
                onClick: multiSelectMode
                  ? (ev) => {
                      if (ev.target.closest('button, input, select, a')) return;
                      if (selectedMediaIds.has(it.id)) selectedMediaIds.delete(it.id);
                      else selectedMediaIds.add(it.id);
                      refreshResultsOnly();
                    }
                  : null,
              },
              h(
                'div',
                { class: 'media-card-head' },
                multiSelectMode
                  ? h('input', {
                      type: 'checkbox',
                      class: 'media-bulk-chk',
                      'data-media-bulk-chk': it.id,
                      checked: isSelected,
                      'aria-label': `${tr('Seleccionar', 'Select')} ${it.title}`,
                      onChange: (ev) => {
                        ev.stopPropagation();
                        if (ev.target.checked) selectedMediaIds.add(it.id);
                        else selectedMediaIds.delete(it.id);
                        refreshResultsOnly();
                      },
                    })
                  : null,
                posterSrc
                  ? h(
                      'div',
                      { class: 'media-poster-thumb-wrap' },
                      h('img', {
                        src: posterSrc,
                        alt: it.title,
                        class: 'media-poster-thumb',
                        loading: 'lazy',
                        decoding: 'async',
                        onError: (e) => {
                          const wrap = e.currentTarget?.parentNode;
                          if (wrap && wrap.parentNode) {
                            wrap.replaceWith(
                              h('div', { class: 'media-poster-thumb-wrap is-fallback' }, area3dIconSvg(it.kind === 'book' || it.kind === 'manga' ? 'book' : 'media', 54))
                            );
                          }
                        },
                      })
                    )
                  : h('div', { class: 'media-poster-thumb-wrap is-fallback' }, area3dIconSvg(it.kind === 'book' || it.kind === 'manga' ? 'book' : 'media', 54)),
                h(
                  'div',
                  { class: 'media-card-title-block' },
                  h('h3', { class: 'media-card-title' }, it.title),
                  h(
                    'div',
                    { class: 'media-card-badges' },
                    h('span', { class: `tag ${kMeta.tone}` }, tr(kMeta.label, kMeta.labelEn)),
                    it.favorite ? h('span', { class: 'tag tag-amber', 'data-media-fav-badge': it.id }, tr('★ Favorita', '★ Favorite')) : null,
                    Number(it.rating || 0) >= 9.1 ? h('span', { class: 'tag tag-emerald', 'data-media-top91-badge': it.id }, '🏆 Top 9.1+') : null,
                    it.genre ? h('span', { class: 'tag', style: { opacity: '0.9' } }, it.genre) : null,
                    isGame && it.gameVersion ? h('span', { class: 'tag tag-amber mono', 'data-media-game-version': it.id }, `v${String(it.gameVersion).replace(/^v/i, '')}`) : null,
                    h('span', { class: 'tag mono' }, it.platform || 'General'),
                    h('span', { class: 'tag' }, tr(sMeta.label, sMeta.labelEn))
                  )
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    class: `btn btn-ghost btn-xs ${it.favorite ? 'is-fav-on' : ''}`,
                    title: tr('Marcar favorita', 'Toggle favorite'),
                    onClick: () => {
                      items = items.map((x) => (x.id === it.id ? { ...x, favorite: !x.favorite } : x));
                      saveMediaTrackerItems(items);
                      renderInner();
                    },
                  },
                  iconSvg('star', 14)
                )
              ),
              isBoardgame
                ? h(
                    'div',
                    { class: 'media-boardgame-meta-block', 'data-boardgame-card': it.id },
                    h(
                      'div',
                      { class: 'media-bg-spec-pills' },
                      h('span', { class: 'tag tag-cyan mono' }, `${it.minPlayers ?? 2}–${it.maxPlayers ?? 4} ${tr('jug.', 'players')}`),
                      h('span', { class: 'tag mono' }, `${it.avgMinutes ?? it.durationMin ?? 45} min`),
                      h('span', { class: 'tag tag-amber' }, it.complexity || 'Medio'),
                      h('strong', { class: 'mono', style: { marginLeft: 'auto', color: 'var(--accent-amber)' } }, `${Number(it.rating || 0).toFixed(1)} ★`)
                    ),
                    it.expansions
                      ? h('div', { class: 'sub-hint', style: { fontSize: '11.5px' } }, `${tr('Expansiones:', 'Expansions:')} ${it.expansions}`)
                      : null,
                    h(
                      'div',
                      { class: 'media-bg-plays-row' },
                      h('span', { class: 'sub-hint' }, tr('Partidas jugadas', 'Plays logged')),
                      h(
                        'div',
                        { class: 'media-bg-plays-stepper' },
                        h(
                          'button',
                          {
                            type: 'button',
                            class: 'btn btn-ghost btn-xs',
                            'data-bg-plays-dec': it.id,
                            'aria-label': tr('Restar partida', 'Decrease plays'),
                            onClick: () => {
                              const nextPlays = Math.max(0, Number(it.playsCount || 0) - 1);
                              items = items.map((x) => (x.id === it.id ? { ...x, playsCount: nextPlays, updatedAt: new Date().toISOString().slice(0, 10) } : x));
                              saveMediaTrackerItems(items);
                              renderInner();
                            },
                          },
                          '−'
                        ),
                        h('strong', { class: 'mono', 'data-bg-plays-val': it.id }, String(Number(it.playsCount || 0))),
                        h(
                          'button',
                          {
                            type: 'button',
                            class: 'btn btn-soft btn-xs',
                            'data-bg-plays-inc': it.id,
                            'aria-label': tr('Sumar partida', 'Increase plays'),
                            onClick: () => {
                              const nextPlays = Number(it.playsCount || 0) + 1;
                              items = items.map((x) => (x.id === it.id ? { ...x, playsCount: nextPlays, updatedAt: new Date().toISOString().slice(0, 10) } : x));
                              saveMediaTrackerItems(items);
                              renderInner();
                            },
                          },
                          '+'
                        )
                      )
                    )
                  )
                : isGame
                ? h(
                    'div',
                    { class: 'media-progress-row' },
                    h(
                      'div',
                      { class: 'media-progress-meta mono' },
                      h('span', null, it.hideProgress ? tr('Avance oculto', 'Progress hidden') : `${tr('Progreso:', 'Progress:')} ${pct}%`),
                      h('strong', { style: { color: 'var(--accent-amber)' } }, `${Number(it.rating || 0).toFixed(1)} ★`)
                    ),
                    !it.hideProgress
                      ? h('input', {
                          type: 'range',
                          class: 'media-game-slider',
                          'data-media-game-slider': it.id,
                          min: '0',
                          max: '100',
                          step: '1',
                          value: String(pct),
                          onInput: (e) => {
                            const nextPct = Number.parseInt(e.target.value, 10) || 0;
                            const card = e.currentTarget.closest('.media-entry-card');
                            const metaSpan = card?.querySelector('.media-progress-meta span');
                            if (metaSpan) metaSpan.textContent = `${tr('Progreso:', 'Progress:')} ${nextPct}%`;
                          },
                          onChange: (e) => {
                            const prevPct = Number(it.progressPct || 0);
                            const nextPct = Number.parseInt(e.target.value, 10) || 0;
                            items = items.map((x) =>
                              x.id === it.id
                                ? { ...x, progressPct: nextPct, episode: nextPct, totalEpisodes: 100, status: nextPct >= 100 ? 'completed' : x.status === 'pending' && nextPct > 0 ? 'watching' : x.status, updatedAt: new Date().toISOString().slice(0, 10) }
                                : x
                            );
                            saveMediaTrackerItems(items);
                            if (nextPct > prevPct) triggerEntertainmentAutoHabits(it.kind);
                            renderInner();
                          },
                        })
                      : null
                  )
                : h(
                    'div',
                    { class: 'media-progress-row' },
                    h(
                      'div',
                      { class: 'media-progress-meta mono' },
                      h(
                        'span',
                        null,
                        isSingle
                          ? it.durationMin > 0
                            ? `${it.durationMin} min · ${tr(sMeta.label, sMeta.labelEn)}`
                            : `${tr('Estado', 'Status')}: ${tr(sMeta.label, sMeta.labelEn)}`
                          : `${kMeta.containerLabel} ${it.season || 1} · ${kMeta.unit} ${it.episode || 0} / ${it.totalEpisodes || 1}`
                      ),
                      h('strong', { style: { color: 'var(--accent-amber)' } }, `${Number(it.rating || 0).toFixed(1)} ★`)
                    ),
                    h('div', { class: 'progress-track' }, h('div', { class: 'progress-fill cyan', style: { width: `${pct}%` } }))
                  ),
              it.notes ? h('p', { class: 'media-card-notes' }, it.notes) : null,
              h(
                'div',
                { class: 'media-card-foot' },
                isGame
                  ? h(
                      'button',
                      {
                        type: 'button',
                        class: 'btn btn-soft btn-xs',
                        'data-media-hide-bar': it.id,
                        onClick: () => {
                          items = items.map((x) => (x.id === it.id ? { ...x, hideProgress: !x.hideProgress } : x));
                          saveMediaTrackerItems(items);
                          renderInner();
                        },
                      },
                      iconSvg(it.hideProgress ? 'eye' : 'eye-off', 11),
                      it.hideProgress ? tr('Mostrar línea %', 'Show % bar') : tr('Ocultar línea %', 'Hide % bar')
                    )
                  : isSingle
                    ? it.status !== 'completed'
                      ? h(
                          'button',
                          {
                            type: 'button',
                            class: 'btn btn-soft btn-xs',
                            'data-media-complete-btn': it.id,
                            onClick: () => {
                              const tIso = toLocalIso(new Date());
                              items = items.map((x) => (x.id === it.id ? { ...x, status: 'completed', episode: 1, totalEpisodes: 1, watchedDate: x.watchedDate || tIso, completedAt: x.completedAt || x.watchedDate || tIso, updatedAt: tIso } : x));
                              saveMediaTrackerItems(items);
                              recordMediaConsumption({ mediaItem: it, amount: 1, unit: kMeta.unit || 'ep' });
                              triggerEntertainmentAutoHabits(it.kind);
                              renderInner();
                            },
                          },
                          iconSvg('check', 11),
                          tr('Marcar vista', 'Mark watched')
                        )
                      : h('span', { class: 'tag tag-emerald mono' }, tr('Vista ✓', 'Watched ✓'))
                    : it.status !== 'completed'
                      ? h(
                          'button',
                          {
                            type: 'button',
                            class: 'btn btn-soft btn-xs',
                            'data-media-ep-plus': it.id,
                            onClick: () => {
                              const tIso = toLocalIso(new Date());
                              items = items.map((x) => {
                                if (x.id !== it.id) return x;
                                const total = Math.max(1, Number(x.totalEpisodes || 1));
                                const nextEp = Math.min(total, Number(x.episode || 0) + 1);
                                const done = nextEp >= total;
                                return {
                                  ...x,
                                  episode: nextEp,
                                  status: done ? 'completed' : 'watching',
                                  watchedDate: done ? x.watchedDate || tIso : x.watchedDate || '',
                                  completedAt: done ? x.completedAt || x.watchedDate || tIso : '',
                                  updatedAt: tIso,
                                };
                              });
                              saveMediaTrackerItems(items);
                              recordMediaConsumption({ mediaItem: it, amount: 1, unit: kMeta.unit || 'ep' });
                              triggerEntertainmentAutoHabits(it.kind);
                              renderInner();
                            },
                          },
                          iconSvg('plus', 11),
                          `+1 ${kMeta.unit}`
                        )
                      : h('span', { class: 'tag tag-emerald mono' }, tr('Finalizado ✓', 'Finished ✓')),
                h(
                  'div',
                  { style: { display: 'inline-flex', gap: '6px', marginLeft: 'auto' } },
                  h('button', { type: 'button', class: 'btn btn-ghost btn-xs', onClick: () => openMediaEditorModal(it) }, tr('Editar', 'Edit')),
                  h(
                    'button',
                    {
                      type: 'button',
                      class: 'btn btn-ghost btn-xs',
                      'data-media-delete-btn': it.id,
                      title: tr('Eliminar', 'Delete'),
                      onClick: () => {
                        items = items.filter((x) => x.id !== it.id);
                        saveMediaTrackerItems(items);
                        renderInner();
                        showToast(tr('Obra eliminada.', 'Entry removed.'), 'info', 1500);
                      },
                    },
                    iconSvg('trash', 12)
                  )
                )
              )
            );
          })
        : [
            h(
              'div',
              { class: 'empty-state visual-section-card', style: { gridColumn: '1 / -1' } },
              h(
                'p',
                null,
                activeViewKey === 'boardgames'
                  ? tr('No hay juegos registrados en este filtro.', 'No games match this filter.')
                  : tr('No hay obras registradas con este filtro.', 'No entries match this filter.')
              ),
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-primary btn-sm',
                  onClick: () =>
                    activeViewKey === 'boardgames'
                      ? openMediaEditorModal(
                          null,
                          gamesSubFilter === 'digital_game' ? 'game' : 'boardgame',
                          { allowedTrackingTypes: ['boardgame', 'digital_game'] }
                        )
                      : openMediaEditorModal(null),
                },
                activeViewKey === 'boardgames' ? tr('Agregar juego', 'Add game') : tr('Agregar obra', 'Add entry')
              )
            ),
          ])
    );

      const paginationBar =
        totalVisible > pageSize || currentPage > 1
          ? h(
              'div',
              { class: 'media-pagination-bar', 'data-media-pagination': '1' },
              h(
                'span',
                { class: 'sub-hint mono', 'data-media-pagination-info': '1' },
                tr(
                  `Mostrando ${pagedItems.length ? startIdx + 1 : 0}–${endIdx} de ${totalVisible}`,
                  `Showing ${pagedItems.length ? startIdx + 1 : 0}–${endIdx} of ${totalVisible}`
                )
              ),
              h(
                'div',
                { class: 'media-pagination-actions' },
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'vnext-pill-btn',
                    disabled: currentPage <= 1,
                    'data-media-page-prev': '1',
                    onClick: () => {
                      currentPage = Math.max(1, currentPage - 1);
                      extraLoaded = 0;
                      refreshResultsOnly();
                      stage.scrollTop = 0;
                    },
                  },
                  tr('Anterior', 'Previous')
                ),
                endIdx < totalVisible
                  ? h(
                      'button',
                      {
                        type: 'button',
                        class: 'vnext-pill-btn',
                        'data-media-load-more': '1',
                        onClick: () => {
                          extraLoaded += pageSize;
                          refreshResultsOnly();
                        },
                      },
                      tr(`Cargar ${Math.min(pageSize, totalVisible - endIdx)} más`, `Load ${Math.min(pageSize, totalVisible - endIdx)} more`)
                    )
                  : null,
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'vnext-pill-btn',
                    disabled: endIdx >= totalVisible,
                    'data-media-page-next': '1',
                    onClick: () => {
                      currentPage = Math.min(totalPages, currentPage + 1);
                      extraLoaded = 0;
                      refreshResultsOnly();
                      stage.scrollTop = 0;
                    },
                  },
                  tr('Siguiente', 'Next')
                )
              )
            )
          : null;

      const mainCatalogView = catalogViewMode === 'cards' ? cardsGrid : buildGroupedListView();

      // Barra de borrado múltiple cuando multiSelectMode está activo
      const bulkActionBar = multiSelectMode
        ? h(
            'div',
            { class: 'media-bulk-bar', 'data-media-bulk-bar': '1' },
            h(
              'div',
              { class: 'media-bulk-bar-left' },
              h('strong', { class: 'vnext-num' }, tr(`${selectedMediaIds.size} seleccionada${selectedMediaIds.size === 1 ? '' : 's'}`, `${selectedMediaIds.size} selected`)),
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-ghost btn-xs',
                  'data-media-bulk-select-all': '1',
                  onClick: () => {
                    visibleItems.forEach((v) => selectedMediaIds.add(v.id));
                    refreshResultsOnly();
                  },
                },
                tr(`Seleccionar visibles (${visibleItems.length})`, `Select visible (${visibleItems.length})`)
              ),
              selectedMediaIds.size > 0
                ? h(
                    'button',
                    {
                      type: 'button',
                      class: 'btn btn-ghost btn-xs',
                      onClick: () => {
                        selectedMediaIds.clear();
                        refreshResultsOnly();
                      },
                    },
                    tr('Limpiar', 'Clear')
                  )
                : null
            ),
            h(
              'div',
              { class: 'media-bulk-bar-right' },
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-danger btn-sm',
                  'data-media-bulk-delete-btn': '1',
                  disabled: selectedMediaIds.size === 0,
                  onClick: async () => {
                    const count = selectedMediaIds.size;
                    if (count <= 0) return;
                    const ok = await confirmModal({
                      title: tr('Eliminar varias obras', 'Delete multiple titles'),
                      message: tr(
                        `¿Eliminar ${count} ${count === 1 ? 'obra seleccionada' : 'obras seleccionadas'} de tu catálogo? Esta acción no se puede deshacer.`,
                        `Delete ${count} selected ${count === 1 ? 'title' : 'titles'} from your catalog? This cannot be undone.`
                      ),
                      confirmLabel: tr(`Eliminar (${count})`, `Delete (${count})`),
                      danger: true,
                    });
                    if (!ok) return;
                    items = items.filter((x) => !selectedMediaIds.has(x.id));
                    selectedMediaIds.clear();
                    multiSelectMode = false;
                    saveMediaTrackerItems(items);
                    showToast(tr(`${count} obras eliminadas.`, `${count} titles deleted.`), 'success', 2000);
                    renderInner();
                  },
                },
                iconSvg('trash', 13),
                h('span', null, tr(`Eliminar (${selectedMediaIds.size})`, `Delete (${selectedMediaIds.size})`))
              )
            )
          )
        : null;

      // Panel de actividad vista por Día / Semana / Mes / Año (solo entradas con fecha real YYYY-MM-DD)
      const activityPanel = activityExpanded
        ? (() => {
            const now = new Date();
            const lookback = activityScope === 'day' ? 0 : activityScope === 'week' ? 6 : activityScope === 'month' ? 29 : 364;
            const startDt = new Date(now.getFullYear(), now.getMonth(), now.getDate() - lookback);
            const toIso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
            const startIso = toIso(startDt);
            const endIso = toIso(now);

            const log = Array.isArray(store.commandState?.media_tracker?.consumption_log)
              ? store.commandState.media_tracker.consumption_log
              : [];
            const byId = new Map(items.map((m) => [String(m.id || ''), m]));
            const grouped = new Map();

            for (const ev of log) {
              const dIso = String(ev?.date || '').slice(0, 10);
              if (!/^\d{4}-\d{2}-\d{2}$/.test(dIso) || dIso < startIso || dIso > endIso) continue;
              const mObj = ev.media_id ? byId.get(String(ev.media_id)) : null;
              const title = String(ev.title || mObj?.title || '').trim();
              if (!title) continue;
              const key = title.toLowerCase();
              const cur = grouped.get(key) || { title, platform: ev.platform_name || mObj?.platform || '', amount: 0, lastDate: dIso };
              cur.amount += Math.max(1, Number(ev.amount) || 1);
              if (dIso > cur.lastDate) cur.lastDate = dIso;
              grouped.set(key, cur);
            }
            for (const m of items) {
              const dIso = String(m?.completedAt || m?.watchedDate || '').slice(0, 10);
              if (!/^\d{4}-\d{2}-\d{2}$/.test(dIso) || dIso < startIso || dIso > endIso) continue;
              const title = String(m.title || '').trim();
              if (!title) continue;
              const key = title.toLowerCase();
              if (!grouped.has(key)) {
                grouped.set(key, { title, platform: m.platform || '', amount: 0, completed: m.status === 'completed', lastDate: dIso });
              }
            }
            const rows = [...grouped.values()].sort((a, b) => b.lastDate.localeCompare(a.lastDate));

            return h(
              'section',
              { class: 'media-activity-panel visual-section-card', 'data-media-activity-panel': '1' },
              h(
                'div',
                { class: 'media-activity-head' },
                h(
                  'div',
                  { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
                  h('strong', null, tr('Series y obras vistas', 'Watched series & titles')),
                  h('span', { class: 'code-pill vnext-num' }, String(rows.length))
                ),
                h(
                  'div',
                  { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
                  h(
                    'div',
                    { class: 'hub-scope-switch' },
                    ...[
                      { id: 'day', label: tr('Día', 'Day') },
                      { id: 'week', label: tr('Semana', 'Week') },
                      { id: 'month', label: tr('Mes', 'Month') },
                      { id: 'year', label: tr('Año', 'Year') },
                    ].map((sc) =>
                      h(
                        'button',
                        {
                          type: 'button',
                          class: `hub-scope-btn${activityScope === sc.id ? ' is-active' : ''}`,
                          'data-media-activity-scope': sc.id,
                          onClick: () => {
                            activityScope = sc.id;
                            refreshResultsOnly();
                          },
                        },
                        sc.label
                      )
                    )
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      class: 'vnext-pill-btn',
                      onClick: () => {
                        void import('./unified-calendar.js').then((m) => m.openUnifiedCalendarModal({ context: 'hub' }));
                      },
                    },
                    iconSvg('calendar', 12),
                    h('span', null, tr('Abrir Calendario', 'Open Calendar'))
                  )
                )
              ),
              rows.length > 0
                ? h(
                    'div',
                    { class: 'media-activity-chips' },
                    ...rows.slice(0, 24).map((r) =>
                      h(
                        'div',
                        { class: 'media-activity-chip' },
                        h('span', { class: 'media-activity-date vnext-num' }, r.lastDate),
                        h('strong', null, r.title),
                        r.platform ? h('span', { class: 'sub-hint' }, r.platform) : null,
                        r.amount > 0
                          ? h('span', { class: 'code-pill vnext-num' }, `+${r.amount} ep`)
                          : h('span', { class: 'code-pill' }, tr('Vista', 'Watched'))
                      )
                    )
                  )
                : h(
                    'span',
                    { class: 'sub-hint' },
                    tr(
                      'No hay series ni obras con fecha registrada en este período. Al sumar +1 o completar una obra se registra automáticamente.',
                      'No dated titles recorded in this period. Clicking +1 or completing a title logs the date automatically.'
                    )
                  )
            );
          })()
        : null;

      return [activityPanel, bulkActionBar, mainCatalogView, paginationBar].filter(Boolean);
    };

    refreshResultsOnly = () => {
      clear(resultsHost);
      resultsHost.append(...buildCatalogNodes());
    };
    refreshResultsOnly();

    const fullWidthCatalog = h(
      'section',
      {
        class: 'media-fullwidth-catalog',
        'data-media-view': catalogSubcat === 'watched_fav' ? 'favorites-analytics' : catalogSubcat === 'watching_queue' ? 'watching' : 'catalog',
        'data-media-fullwidth-grid': '1',
      },
      resultsHost
    );

    // Suscripciones de plataformas activas cruzadas desde Servicios de Finanzas
    const financeSubs =
      activeViewKey !== 'boardgames' ? extractFinanceEntertainmentSubscriptions(store.commandState) : [];
    const privacyMode = Boolean(store.privacyMode);
    const financeSubsStrip =
      financeSubs.length > 0
        ? h(
            'div',
            { class: 'apex-media-finance-subs-strip', 'data-media-finance-subs': '1' },
            h(
              'span',
              { class: 'sub-hint', style: { fontSize: '11.5px', fontWeight: '700' } },
              tr('Suscripciones en Finanzas:', 'Finance Subscriptions:')
            ),
            ...financeSubs.map((sub) => {
              const platLow = sub.platform.toLowerCase();
              const isAct = String(platformFilter || '').toLowerCase() === platLow;
              const stats = computePlatformConsumptionStats(store.commandState, {
                platformId: sub.platformId,
                platformName: sub.platform,
                monthlyCents: sub.monthlyCents,
              });
              const costMonthTxt = privacyMode ? '••••' : formatCents(sub.monthlyCents);
              const costPerUseTxt = stats.costPerUseCents
                ? `${privacyMode ? '••••' : formatCents(stats.costPerUseCents)}/${tr('uso', 'use')}`
                : stats.unitsThisMonth > 0
                  ? `${stats.unitsThisMonth} ${tr('usos', 'uses')}`
                  : tr('0 usos/mes', '0 uses/mo');
              return h(
                'div',
                {
                  class: `apex-media-sub-pill${isAct ? ' is-active' : ''}`,
                  'data-media-sub-platform': sub.platform,
                  'data-media-sub-platform-id': sub.platformId || '',
                },
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'apex-media-sub-filter-btn',
                    title: tr(
                      `Filtrar catálogo por ${sub.platform} (${sub.serviceName})`,
                      `Filter catalog by ${sub.platform} (${sub.serviceName})`
                    ),
                    onClick: () => {
                      platformFilter = isAct ? 'all' : sub.platform;
                      resetPagination();
                      renderInner();
                    },
                  },
                  h('strong', null, sub.platform),
                  h(
                    'span',
                    { class: 'sub-hint mono', style: { fontSize: '10.8px' } },
                    `${costMonthTxt}/m · ${costPerUseTxt}`
                  )
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'apex-media-sub-jump-btn',
                    'data-media-sub-jump-finance': sub.id || sub.platformId || sub.platform,
                    title: tr(
                      `Ver suscripción "${sub.serviceName}" en Finanzas (Alt+← vuelve)`,
                      `Open "${sub.serviceName}" in Finances (Alt+← returns)`
                    ),
                    onClick: (ev) => {
                      ev.stopPropagation();
                      window.__aegisNavigateToApp?.('finance', 'obligations', {
                        obligationsTab: 'bills',
                        highlightPlatformId: sub.platformId || '',
                      });
                    },
                  },
                  '↗'
                )
              );
            }),
            h(
              'button',
              {
                type: 'button',
                class: 'btn btn-ghost btn-xs',
                style: { marginLeft: 'auto' },
                onClick: () => window.__aegisNavigateToApp?.('finance', 'obligations'),
              },
              tr('Gestionar en Finanzas →', 'Manage in Finance →')
            )
          )
        : null;

    shell.append(...[header, toolbar, financeSubsStrip, optionalStatsDrawer, fullWidthCatalog].filter(Boolean));
    stage.scrollTop = prevScrollTop;
    window.requestAnimationFrame(() => {
      stage.scrollTop = prevScrollTop;
    });
  };

  renderInner();
  stage.appendChild(shell);
  container.appendChild(stage);
}

/**
 * Modal limpio de Importar Listas en Entretenimiento:
 * - Modo 1 (100% offline): MyAnimeList (.xml / .xml.gz), AniList (.json), Letterboxd (.csv), Goodreads (.csv), BoardGameGeek (.csv).
 * - Modo 2 (a pedido): usuario público de AniList (GraphQL desde Python, WebView sigue 100% offline).
 * - Vista previa obligatoria con detección de duplicados y política [ Saltar duplicados | Actualizar progreso ].
 */
export function openEntertainmentImportModal(onApplied) {
  let activeMode = 'file'; // 'file' | 'anilist_user'
  let selectedSource = 'auto'; // 'auto' | 'mal' | 'anilist' | 'letterboxd' | 'goodreads' | 'bgg'
  let pickedFile = null; // { file_path, filename }
  let duplicateMode = 'skip'; // 'skip' | 'update_progress'
  let platformOverride = 'Crunchyroll';
  let previewData = null;
  let busy = false;
  let progressText = '';
  let errText = '';

  const LEGAL_PLATFORMS = [
    'Crunchyroll',
    'Netflix',
    'Disney+',
    'Prime Video',
    'Max',
    'Manga Plus / Físico',
    'Cine / Streaming',
    'Libro físico / Kindle',
    'Mesa física',
  ];

  const host = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '14px' }, 'data-ent-import-modal': '1' });
  const progressBox = h('div', { class: 'sub-hint mono', 'data-ent-import-progress': '1', style: { display: 'none', color: 'var(--accent-cyan, #38BDF8)', fontWeight: '600' } }, '');
  const unsubProgress = onImportProgress((msg) => {
    progressText = msg;
    progressBox.textContent = msg;
    progressBox.style.display = msg ? 'block' : 'none';
  });

  const footerConfirmBtn = h(
    'button',
    {
      type: 'button',
      class: 'vnext-pill-btn is-accent',
      disabled: true,
      'data-ent-import-apply': '1',
      onClick: async () => {
        if (!previewData || !Array.isArray(previewData.items) || previewData.items.length === 0) return;
        footerConfirmBtn.disabled = true;
        busy = true;
        progressText = tr('Aplicando importación y descargando portadas…', 'Applying import & caching posters…');
        renderModalBody();
        try {
          const res = await dispatchAction(
            'entertainment.import.apply',
            {
              items: previewData.items,
              duplicate_mode: duplicateMode,
              platform_override: platformOverride,
              download_posters: true,
            },
            { recordUndo: false, timeoutMs: 0 }
          );
          const ir = res?.import_result || {};
          closeModal();
          showToast(
            tr(
              `✓ Importación lista: ${ir.added_total || 0} agregadas · ${ir.updated_count || 0} actualizadas · ${ir.posters_downloaded || 0} portadas.`,
              `✓ Import complete: ${ir.added_total || 0} added · ${ir.updated_count || 0} updated · ${ir.posters_downloaded || 0} posters.`
            ),
            'success',
            3600
          );
          if (typeof onApplied === 'function') onApplied(ir);
        } catch (err) {
          errText = err?.message || tr('No se pudo aplicar la importación.', 'Import failed.');
          busy = false;
          renderModalBody();
        } finally {
          busy = false;
          footerConfirmBtn.disabled = !previewData;
        }
      },
    },
    tr('Confirmar importación', 'Confirm import')
  );

  const userInp = h('input', {
    type: 'text',
    class: 'fc-search-input',
    style: { maxWidth: '100%', width: '100%' },
    placeholder: tr('Nombre de usuario público de AniList (sin contraseña)', 'Public AniList username (no password)'),
    'data-ent-import-anilist-user': '1',
  });
  const repairUserInp = h('input', {
    type: 'text',
    class: 'fc-search-input',
    style: { maxWidth: '100%', width: '100%' },
    placeholder: tr('Usuario público AniList para portadas/capítulos', 'AniList username for missing covers/episodes'),
    'data-ent-repair-anilist-user': '1',
  });

  const runPreview = async (opts) => {
    busy = true;
    errText = '';
    previewData = null;
    footerConfirmBtn.disabled = true;
    renderModalBody();
    try {
      const res = await dispatchAction('entertainment.import.preview', opts, { recordUndo: false, timeoutMs: 18000 });
      previewData = res?.preview || null;
      if (previewData?.default_platform) {
        platformOverride = previewData.default_platform;
      }
      footerConfirmBtn.disabled = !(previewData && previewData.total_parsed > 0);
    } catch (err) {
      errText = err?.message || tr('No se pudo leer la lista.', 'Could not parse list.');
    } finally {
      busy = false;
      renderModalBody();
    }
  };

  const renderModalBody = () => {
    clear(host);

    const modeBar = h(
      'div',
      { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
      h(
        'button',
        {
          type: 'button',
          class: `vnext-pill-btn ${activeMode === 'file' ? 'is-accent' : ''}`,
          'data-ent-import-mode': 'file',
          onClick: () => {
            activeMode = 'file';
            errText = '';
            renderModalBody();
          },
        },
        tr('Archivo local (100% offline)', 'Local file (100% offline)')
      ),
      h(
        'button',
        {
          type: 'button',
          class: `vnext-pill-btn ${activeMode === 'anilist_user' ? 'is-accent' : ''}`,
          'data-ent-import-mode': 'anilist_user',
          onClick: () => {
            activeMode = 'anilist_user';
            errText = '';
            renderModalBody();
          },
        },
        tr('Usuario público AniList (a pedido)', 'AniList public username (on-demand)')
      )
    );

    host.appendChild(modeBar);

    if (activeMode === 'file') {
      const sources = [
        { id: 'auto', label: tr('Auto-detectar', 'Auto-detect') },
        { id: 'mal', label: 'MyAnimeList (.xml / .xml.gz)' },
        { id: 'anilist', label: 'AniList (.json)' },
        { id: 'letterboxd', label: 'Letterboxd (.csv)' },
        { id: 'goodreads', label: 'Goodreads (.csv)' },
        { id: 'bgg', label: 'BoardGameGeek (.csv → Juegos de mesa)' },
      ];
      host.appendChild(
        h(
          'div',
          { class: 'sec-panel-box' },
          h('strong', null, tr('Formato de archivo', 'File format')),
          h(
            'div',
            { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } },
            ...sources.map((s) =>
              h(
                'button',
                {
                  type: 'button',
                  class: `vnext-pill-btn ${selectedSource === s.id ? 'is-accent' : ''}`,
                  'data-ent-import-source': s.id,
                  onClick: () => {
                    selectedSource = s.id;
                    renderModalBody();
                  },
                },
                s.label
              )
            )
          ),
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' } },
            h(
              'button',
              {
                type: 'button',
                class: 'vnext-pill-btn is-accent',
                disabled: busy,
                'data-ent-import-pick-file': '1',
                onClick: async () => {
                  try {
                    const pick = await dispatchAction('entertainment.import.pick_file', {}, { recordUndo: false, timeoutMs: 0 });
                    if (pick?.canceled || !pick?.file_path) return;
                    pickedFile = pick;
                    await runPreview({
                      mode: 'file',
                      source: selectedSource,
                      file_path: pick.file_path,
                      filename: pick.filename,
                    });
                  } catch (err) {
                    errText = err?.message || tr('Error seleccionando archivo.', 'File pick error.');
                    renderModalBody();
                  }
                },
              },
              tr('Elegir archivo y previsualizar', 'Pick file & preview')
            ),
            pickedFile
              ? h('span', { class: 'sub-hint mono' }, pickedFile.filename)
              : h('span', { class: 'sub-hint' }, tr('Protegido contra XXE, Billion Laughs y fórmulas CSV.', 'Hardened against XXE, Billion Laughs & CSV injection.'))
          )
        )
      );
    } else {
      host.appendChild(
        h(
          'div',
          { class: 'sec-panel-box' },
          h('strong', null, tr('Importar desde AniList por usuario público', 'Import from AniList public username')),
          h(
            'div',
            { class: 'sub-hint' },
            tr(
              'Consulta GraphQL pública desde Python solo al hacer clic (con descarga local de portadas a posters/).',
              'Queries public AniList GraphQL from Python only on click (caches posters locally in posters/).'
            )
          ),
          h(
            'div',
            { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' } },
            h('div', { style: { flex: '1 1 240px' } }, userInp),
            h(
              'button',
              {
                type: 'button',
                class: 'vnext-pill-btn is-accent',
                disabled: busy,
                'data-ent-import-anilist-fetch': '1',
                onClick: () => void runPreview({ mode: 'anilist_user', username: userInp.value.trim() }),
              },
              busy ? tr('Consultando…', 'Fetching…') : tr('Previsualizar', 'Preview')
            )
          )
        )
      );
    }

    // Panel de reparación en 1 clic de obras ya cargadas (sin duplicados)
    host.appendChild(
      h(
        'div',
        { class: 'sec-panel-box', 'data-ent-repair-panel': '1' },
        h(
          'div',
          { class: 'sec-row' },
          h('strong', null, tr('Completar / Reparar existentes', 'Repair / Enrich Existing Catalog')),
          h(
            'button',
            {
              type: 'button',
              class: 'vnext-pill-btn',
              disabled: busy,
              'data-ent-repair-local': '1',
              onClick: async () => {
                busy = true;
                errText = '';
                renderModalBody();
                try {
                  const res = await dispatchAction('entertainment.import.repair_local', {}, { recordUndo: false, timeoutMs: 20000 });
                  const rr = res?.repair_result || {};
                  showToast(
                    tr(
                      `✓ Reparación local: ${rr.platforms_fixed || 0} plataformas corregidas · ${rr.episodes_fixed || 0} episodios completados · ${rr.posters_migrated || 0} portadas compactadas.`,
                      `✓ Local repair: ${rr.platforms_fixed || 0} platforms · ${rr.episodes_fixed || 0} episodes · ${rr.posters_migrated || 0} posters compacted.`
                    ),
                    'success',
                    3500
                  );
                  if (typeof onApplied === 'function') onApplied(rr);
                } catch (err) {
                  errText = err?.message || tr('Error en reparación local.', 'Local repair error.');
                } finally {
                  busy = false;
                  renderModalBody();
                }
              },
            },
            tr('Corregir plataformas y episodios (offline)', 'Fix platforms & episodes (offline)')
          )
        ),
        h(
          'div',
          { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' } },
          h('div', { style: { flex: '1 1 220px' } }, repairUserInp),
          h(
            'button',
            {
              type: 'button',
              class: 'vnext-pill-btn is-accent',
              disabled: busy,
              'data-ent-repair-anilist-btn': '1',
              onClick: async () => {
                const uname = repairUserInp.value.trim() || userInp.value.trim();
                if (!uname) {
                  errText = tr('Ingresá tu usuario público de AniList para bajar portadas faltantes.', 'Enter your AniList username first.');
                  renderModalBody();
                  return;
                }
                busy = true;
                errText = '';
                progressText = tr('Consultando AniList y descargando portadas…', 'Fetching AniList & caching posters…');
                renderModalBody();
                try {
                  const res = await dispatchAction(
                    'entertainment.import.repair_anilist',
                    { username: uname },
                    { recordUndo: false, timeoutMs: 0 }
                  );
                  const rr = res?.repair_result || {};
                  closeModal();
                  showToast(
                    tr(
                      `✓ Catálogo reparado: ${rr.matched_count || 0} vinculadas · ${rr.episodes_enriched || 0} eps · ${rr.posters_downloaded || 0} portadas descargadas.`,
                      `✓ Repaired: ${rr.matched_count || 0} matched · ${rr.episodes_enriched || 0} eps · ${rr.posters_downloaded || 0} posters downloaded.`
                    ),
                    'success',
                    3800
                  );
                  if (typeof onApplied === 'function') onApplied(rr);
                } catch (err) {
                  errText = err?.message || tr('Error completando desde AniList.', 'AniList repair error.');
                  busy = false;
                  renderModalBody();
                }
              },
            },
            tr('Bajar portadas y episodios (AniList)', 'Fetch posters & episodes (AniList)')
          )
        )
      )
    );

    if (progressText) {
      progressBox.textContent = progressText;
      progressBox.style.display = 'block';
      host.appendChild(progressBox);
    }

    if (errText) {
      host.appendChild(h('div', { class: 'apex-pin-lock-error', 'data-ent-import-error': '1' }, errText));
    }

    if (previewData) {
      const sample = Array.isArray(previewData.preview_sample) ? previewData.preview_sample : [];
      const platOptions = LEGAL_PLATFORMS.includes(platformOverride) ? LEGAL_PLATFORMS : [platformOverride, ...LEGAL_PLATFORMS];
      host.appendChild(
        h(
          'div',
          { class: 'sec-panel-box', 'data-ent-import-preview': '1' },
          h(
            'div',
            { class: 'sec-row' },
            h('strong', { 'data-ent-import-summary': '1' }, previewData.summary),
            h('span', { class: 'code-pill vnext-num' }, `${previewData.total_parsed} ${tr('detectadas', 'parsed')}`)
          ),
          h(
            'div',
            { style: { display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' } },
            h('span', { class: 'sub-hint', style: { fontWeight: '600' } }, tr('Plataforma legal donde se ve:', 'Legal streaming/reading platform:')),
            h(
              'select',
              {
                class: 'cv-select',
                style: { minWidth: '190px', paddingRight: '38px' },
                'data-ent-import-platform': '1',
                onChange: (e) => {
                  platformOverride = e.target.value;
                },
              },
              ...platOptions.map((pl) => h('option', { value: pl, selected: pl === platformOverride }, pl))
            )
          ),
          h(
            'div',
            { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' } },
            h('span', { class: 'sub-hint' }, tr('Si ya existe:', 'On duplicates:')),
            h(
              'button',
              {
                type: 'button',
                class: `vnext-pill-btn ${duplicateMode === 'skip' ? 'is-accent' : ''}`,
                'data-ent-dup-mode': 'skip',
                onClick: () => {
                  duplicateMode = 'skip';
                  renderModalBody();
                },
              },
              tr('Saltar duplicados', 'Skip duplicates')
            ),
            h(
              'button',
              {
                type: 'button',
                class: `vnext-pill-btn ${duplicateMode === 'update_progress' ? 'is-accent' : ''}`,
                'data-ent-dup-mode': 'update_progress',
                onClick: () => {
                  duplicateMode = 'update_progress';
                  renderModalBody();
                },
              },
              tr('Actualizar progreso de existentes', 'Update progress of existing')
            )
          ),
          h(
            'div',
            { class: 'sec-audit-list' },
            ...sample.slice(0, 18).map((it) =>
              h(
                'div',
                { class: 'sec-audit-row' },
                h(
                  'div',
                  { style: { display: 'flex', flexDirection: 'column', gap: '2px', minWidth: '0' } },
                  h('strong', { style: { fontSize: '12.5px' } }, String(it.title || it.name || '')),
                  h(
                    'span',
                    { class: 'sub-hint', style: { fontSize: '11px' } },
                    `${it.kind === 'boardgame' ? tr('Juego de mesa', 'Board game') : it.kind} · ${it.status} · ${it.episode ?? it.current ?? 0}/${it.totalEpisodes ?? it.total ?? 0} · ${it.rating > 0 ? `★ ${it.rating}` : 'Sin nota'}`
                  )
                ),
                h(
                  'span',
                  { class: `sec-audit-badge ${it.is_duplicate ? 'is-warn' : ''}` },
                  it.is_duplicate ? tr('Existente', 'Duplicate') : tr('Nueva', 'New')
                )
              )
            )
          )
        )
      );
    }
  };

  renderModalBody();
  openModal({
    title: tr('Importar listas a Entretenimiento', 'Import Entertainment Lists'),
    width: '680px',
    body: host,
    onClose: () => {
      try {
        unsubProgress();
      } catch (_) {}
    },
    footer: [
      h('button', { type: 'button', class: 'vnext-pill-btn', onClick: () => closeModal() }, tr('Cancelar', 'Cancel')),
      footerConfirmBtn,
    ],
  });
}
