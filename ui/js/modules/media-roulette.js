/**
 * APEX vNext — Ruleta Interactiva 100% Offline sobre `spin-wheel` (CrazyTim, MIT).
 * Optimizada para catálogos grandes (254–1000+ obras):
 * - Tope visual estricto de 16 porciones legibles en rueda y panel derecho.
 * - Modo Muestra Justa para pools > 16: cada obra tiene probabilidad exacta 1/N al girar.
 * - Abre por defecto en "Para ver (Pendientes)" si hay obras pendientes, con filtro por estrellas.
 */

import { clear, h, iconSvg } from '../dom.js';
import { getAppLanguage, store } from '../state.js';
import { showToast } from '../components/toast.js';
import { lottieIcon } from '../components/lottie-icon.js';
import { Motion } from '../core/motion.js';
import { Wheel } from '../../vendor/spin-wheel/spin-wheel-esm.js';

const tr = (es, en) => (getAppLanguage() === 'en' ? en : es);

const MAX_WHEEL_SLICES = 16;
const LISTS_STORAGE_KEY = 'aegis_roulette_lists_v1';
const HISTORY_STORAGE_KEY = 'aegis_roulette_history_v1';

const DEFAULT_CUSTOM_LISTS = [
  {
    id: 'night_plan',
    name: 'Noche libre',
    options: ['Película pendiente', '2 episodios de serie', 'Leer 30 páginas', 'Jugar partida rápida', 'Documental corto'],
  },
  {
    id: 'weekend_friends',
    name: 'Juntada / Amigos',
    options: ['Catan / Estrategia', 'Juego Party rápido', 'Maratón Anime', 'Pizza & Cine', 'Cooperativo 2-4p'],
  },
];

const WHEEL_PALETTE = [
  '#7C3AED',
  '#0284C7',
  '#059669',
  '#D97706',
  '#DB2777',
  '#4F46E5',
  '#0D9488',
  '#EA580C',
  '#65A30D',
  '#9333EA',
];

function normalizeSavedLists(rawLists) {
  if (!Array.isArray(rawLists)) return [];
  return rawLists
    .filter((l) => l && typeof l === 'object' && typeof l.name === 'string' && Array.isArray(l.options))
    .map((l, idx) => ({
      id: String(l.id || `list_${idx}`),
      name: String(l.name || '').trim() || `Lista ${idx + 1}`,
      options: l.options.map((o) => String(o || '').trim()).filter(Boolean),
    }))
    .filter((l) => l.options.length > 0);
}

function loadSavedLists() {
  const fromBackend = normalizeSavedLists(store.commandState?.media_tracker?.roulette_lists);
  if (fromBackend.length > 0) return fromBackend;
  try {
    const raw = window.localStorage.getItem(LISTS_STORAGE_KEY);
    const parsed = normalizeSavedLists(raw ? JSON.parse(raw) : []);
    if (parsed.length > 0) return parsed;
  } catch (_) {}
  return DEFAULT_CUSTOM_LISTS.map((l) => ({ ...l, options: [...l.options] }));
}

function persistSavedLists(lists, onSyncLists) {
  try {
    window.localStorage.setItem(LISTS_STORAGE_KEY, JSON.stringify(lists));
  } catch (_) {}
  if (typeof onSyncLists === 'function') {
    onSyncLists(lists);
  }
}

function loadHistory() {
  const fromBackend = store.commandState?.media_tracker?.roulette_history;
  if (Array.isArray(fromBackend) && fromBackend.length > 0) {
    return fromBackend.slice(0, 15);
  }
  try {
    const raw = window.localStorage.getItem(HISTORY_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.slice(0, 15) : [];
  } catch (_) {
    return [];
  }
}

function saveHistory(list, onSyncHistory) {
  const trimmed = list.slice(0, 15);
  try {
    window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(trimmed));
  } catch (_) {}
  if (typeof onSyncHistory === 'function') {
    onSyncHistory(trimmed);
  }
}

function matchesCatalogPreset(item, presetId) {
  const k = String(item.kind || '');
  const st = String(item.status || '');
  if (presetId === 'all') return true;
  if (presetId === 'pending') return st === 'pending' || st === 'planned';
  if (presetId === 'watching') return st === 'watching';
  if (presetId === 'movies_pending') return (st === 'pending' || st === 'planned') && (k === 'movie' || k === 'anime_movie' || k === 'doc');
  if (presetId === 'movie') return k === 'movie' || k === 'anime_movie' || k === 'doc';
  if (presetId === 'series') return k === 'series';
  if (presetId === 'anime') return k === 'anime' || k === 'anime_movie';
  if (presetId === 'reading') return k === 'book' || k === 'manga';
  if (presetId === 'game') return k === 'game';
  if (presetId === 'boardgame') return k === 'boardgame';
  return k === presetId;
}

function matchesRouletteRating(item, ratingFilter) {
  if (!item || ratingFilter === 'all') return true;
  const r = Number(item.rating || 0);
  if (ratingFilter === 'top91') return r >= 9.1;
  if (ratingFilter === '8plus') return r >= 8.0;
  return true;
}

export function buildWheelSample(pool, maxSlices = MAX_WHEEL_SLICES, forcedWinner = null) {
  const arr = Array.isArray(pool) ? [...pool] : [];
  if (arr.length <= maxSlices) {
    return arr;
  }
  const rest = forcedWinner ? arr.filter((e) => e.key !== forcedWinner.key) : arr;
  for (let i = rest.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = rest[i];
    rest[i] = rest[j];
    rest[j] = tmp;
  }
  if (forcedWinner) {
    const picked = rest.slice(0, maxSlices - 1);
    const insertIdx = Math.floor(Math.random() * (picked.length + 1));
    picked.splice(insertIdx, 0, forcedWinner);
    return picked;
  }
  return rest.slice(0, maxSlices);
}

export function renderMediaRouletteView({
  items = [],
  customKinds = {},
  initialPreset = null,
  initialMode = null,
  initialCustomLoad = null,
  onOpenCatalogItem = null,
  onSyncLists = null,
  onSyncHistory = null,
} = {}) {
  let savedLists = loadSavedLists();
  let history = loadHistory();

  const hasCustomLoad = Boolean(
    initialCustomLoad && Array.isArray(initialCustomLoad.options) && initialCustomLoad.options.length > 0
  );
  const customBannerTitle = hasCustomLoad ? String(initialCustomLoad.title || '').trim() : '';

  const pendingCatalogCount = items.filter((it) => it.status === 'pending' || it.status === 'planned').length;
  let catalogPreset = initialPreset || (pendingCatalogCount >= 2 ? 'pending' : 'all');
  let ratingFilter = 'all'; // 'all' | 'top91' | '8plus'
  let fairFullPoolMode = true;
  let sampledKeys = null;

  let sourceMode = hasCustomLoad
    ? 'custom'
    : initialMode === 'catalog' || initialMode === 'custom'
      ? initialMode
      : initialPreset
        ? 'catalog'
        : items.length >= 2
          ? 'catalog'
          : 'custom';
  let activeListId = hasCustomLoad ? '' : savedLists[0]?.id || '';
  let customOptions = hasCustomLoad
    ? initialCustomLoad.options.map((o) => String(o || '').trim()).filter(Boolean)
    : [...(savedLists[0]?.options || DEFAULT_CUSTOM_LISTS[0].options)];
  let eliminateWinner = false;
  let eliminatedKeys = new Set();
  let spinning = false;
  let lastWinner = null;
  let wheelInstance = null;
  let wheelEntries = [];

  const root = h('section', {
    class: 'media-roulette-shell',
    'data-media-view': 'roulette',
    'data-media-roulette': '1',
    'data-roulette-engine': 'spin-wheel',
    ...(customBannerTitle ? { 'data-roulette-custom-title': customBannerTitle } : {}),
  });

  const getFullPoolEntries = () => {
    if (sourceMode === 'catalog') {
      if (catalogPreset === 'boardgame') {
        const bgItems = Array.isArray(store.commandState?.board_games?.items)
          ? store.commandState.board_games.items
          : [];
        return bgItems
          .filter((g) => matchesRouletteRating(g, ratingFilter))
          .map((g) => ({
            key: `bg:${g.id}`,
            label: String(g.name || tr('Sin título', 'Untitled')).trim(),
            item: null,
          }))
          .filter((e) => !eliminatedKeys.has(e.key));
      }
      return items
        .filter((it) => matchesCatalogPreset(it, catalogPreset) && matchesRouletteRating(it, ratingFilter))
        .map((it) => ({
          key: `cat:${it.id}`,
          label: String(it.title || tr('Sin título', 'Untitled')).trim(),
          item: it,
        }))
        .filter((e) => !eliminatedKeys.has(e.key));
    }
    return customOptions
      .map((opt, idx) => ({
        key: `cus:${idx}:${opt.toLowerCase()}`,
        label: opt,
        item: null,
      }))
      .filter((e) => !eliminatedKeys.has(e.key));
  };

  const resolveDisplayedWheelEntries = (fullPool, forceResample = false, forcedWinner = null) => {
    if (fullPool.length <= MAX_WHEEL_SLICES) {
      sampledKeys = null;
      return fullPool;
    }
    if (!forceResample && !forcedWinner && Array.isArray(sampledKeys) && sampledKeys.length > 0) {
      const byKey = new Map(fullPool.map((e) => [e.key, e]));
      const kept = sampledKeys.map((k) => byKey.get(k)).filter(Boolean);
      if (kept.length >= Math.min(MAX_WHEEL_SLICES, fullPool.length)) {
        return kept.slice(0, MAX_WHEEL_SLICES);
      }
    }
    const fresh = buildWheelSample(fullPool, MAX_WHEEL_SLICES, forcedWinner);
    sampledKeys = fresh.map((e) => e.key);
    return fresh;
  };

  const destroyWheel = () => {
    if (wheelInstance) {
      try {
        wheelInstance.remove();
      } catch (_) {}
      wheelInstance = null;
    }
  };

  const finalizeWinner = (entries, winIdx) => {
    spinning = false;
    const chosen = entries[winIdx] || entries[0];
    if (!chosen) {
      render();
      return;
    }
    lastWinner = { ...chosen, mode: sourceMode };
    history = [
      {
        label: chosen.label,
        mode: sourceMode,
        at: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      },
      ...history,
    ].slice(0, 15);
    saveHistory(history, onSyncHistory);

    if (eliminateWinner) {
      eliminatedKeys.add(chosen.key);
      if (Array.isArray(sampledKeys)) {
        sampledKeys = sampledKeys.filter((k) => k !== chosen.key);
      }
    }
    render();
    const burst = root.querySelector('[data-roulette-burst="1"]');
    if (burst && Motion.getLevel() !== 'off') {
      burst.classList.remove('is-pop');
      void burst.offsetWidth;
      burst.classList.add('is-pop');
    }
  };

  const mountSpinWheel = (stageHost, entries) => {
    destroyWheel();
    clear(stageHost);

    const isLight =
      document.body.classList.contains('theme-paper') ||
      document.body.classList.contains('theme-daylight') ||
      document.documentElement.dataset.themeMode === 'light';

    if (entries.length === 0) {
      stageHost.appendChild(
        h(
          'div',
          { class: 'roulette-empty-wheel' },
          h('span', null, tr('Agregá al menos 2 opciones', 'Add at least 2 options'))
        )
      );
      return;
    }

    const capped = entries.slice(0, MAX_WHEEL_SLICES);
    const wheelItems = capped.map((e, i) => ({
      label: e.label.length > 20 ? `${e.label.slice(0, 19)}…` : e.label,
      backgroundColor: WHEEL_PALETTE[i % WHEEL_PALETTE.length],
      labelColor: '#F8FAFC',
      value: e.key,
    }));

    const wheelMount = h('div', {
      class: 'roulette-spinwheel-host',
      'data-spin-wheel-host': '1',
      'data-roulette-slices': String(capped.length),
    });
    stageHost.appendChild(wheelMount);

    wheelInstance = new Wheel(wheelMount, {
      items: wheelItems,
      radius: 0.94,
      pointerAngle: 0,
      isInteractive: capped.length >= 2,
      borderColor: isLight ? 'rgba(15, 23, 42, 0.14)' : 'rgba(255, 255, 255, 0.16)',
      borderWidth: 2,
      lineColor: isLight ? 'rgba(255, 255, 255, 0.85)' : 'rgba(255, 255, 255, 0.22)',
      lineWidth: 1.5,
      itemLabelRadius: 0.87,
      itemLabelRadiusMax: 0.28,
      itemLabelAlign: 'right',
      itemLabelFont: 'Manrope, Segoe UI, sans-serif',
      itemLabelFontSizeMax: capped.length > 10 ? 11.5 : capped.length > 6 ? 13.5 : 15,
      rotationResistance: -38,
      rotationSpeedMax: 440,
      onSpin: () => {
        spinning = true;
      },
      onRest: (ev) => {
        if (!spinning) return;
        const idx = typeof ev?.currentIndex === 'number' ? ev.currentIndex : 0;
        finalizeWinner(capped, idx);
      },
    });
  };

  const render = ({ autoSpinWinnerKey = null } = {}) => {
    clear(root);
    const fullPool = getFullPoolEntries();
    const isLargePool = fullPool.length > MAX_WHEEL_SLICES;
    const forcedObj = autoSpinWinnerKey ? fullPool.find((e) => e.key === autoSpinWinnerKey) : null;
    wheelEntries = resolveDisplayedWheelEntries(fullPool, Boolean(forcedObj), forcedObj);

    const wheelStageHost = h('div', {
      class: 'roulette-canvas-slot',
      'data-roulette-stage': '1',
    });

    const wheelStage = h(
      'div',
      { class: 'roulette-wheel-stage' },
      h('div', { class: 'roulette-pointer', 'aria-hidden': 'true' }),
      wheelStageHost,
      h(
        'button',
        {
          type: 'button',
          class: 'roulette-center-cap',
          title: tr('Girar ruleta', 'Spin the wheel'),
          'aria-label': tr('Girar ruleta', 'Spin the wheel'),
          onClick: () => {
            if (!spinning) root.querySelector('[data-roulette-spin-btn="1"]')?.click();
          },
        },
        h('span', { class: 'roulette-center-cap-label' }, tr('GIRAR', 'SPIN'))
      ),
      h('div', { class: 'roulette-burst-ring', 'data-roulette-burst': '1', 'aria-hidden': 'true' })
    );

    const executeSpinOnCurrentWheel = (activeList, winIdx) => {
      const level = Motion.getLevel();
      if (level === 'off' || !wheelInstance) {
        finalizeWinner(activeList, winIdx);
        return;
      }
      spinning = true;
      const btn = root.querySelector('[data-roulette-spin-btn="1"]');
      if (btn) btn.disabled = true;
      const durationMs = level === 'subtle' ? 900 : 3800;
      const revs = level === 'subtle' ? 2 : 5 + Math.floor(Math.random() * 2);
      try {
        wheelInstance.spinToItem(winIdx, durationMs, true, revs, 1);
      } catch (_) {
        finalizeWinner(activeList, winIdx);
      }
    };

    const spinNow = () => {
      if (spinning) return;
      const currentFull = getFullPoolEntries();
      if (currentFull.length < 2) {
        showToast(
          tr('Necesitás al menos 2 opciones activas para girar la ruleta.', 'You need at least 2 active options to spin.'),
          'info',
          2200
        );
        return;
      }
      // En Modo Muestra Justa con pool > 16, sortea uniformemente sobre TODAS las obras (1/N) y actualiza la muestra de 16
      if (currentFull.length > MAX_WHEEL_SLICES && fairFullPoolMode) {
        const chosenFromAll = currentFull[Math.floor(Math.random() * currentFull.length)];
        render({ autoSpinWinnerKey: chosenFromAll.key });
        return;
      }
      const winIdx = Math.floor(Math.random() * wheelEntries.length);
      executeSpinOnCurrentWheel(wheelEntries, winIdx);
    };

    const spinBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-primary roulette-spin-cta',
        'data-roulette-spin-btn': '1',
        disabled: fullPool.length < 2 || spinning,
        onClick: spinNow,
      },
      lottieIcon('disc', { size: 18, trigger: 'hover' }),
      h('span', null, tr('Girar ruleta', 'Spin the wheel'))
    );

    const winnerCard = lastWinner
      ? h(
          'div',
          { class: 'roulette-winner-card', 'data-roulette-winner-card': '1' },
          h('span', { class: 'roulette-winner-eyebrow' }, tr('RESULTADO ELEGIDO', 'CHOSEN RESULT')),
          h('strong', { class: 'roulette-winner-title', 'data-roulette-winner-title': '1' }, lastWinner.label),
          h(
            'div',
            { class: 'roulette-winner-actions' },
            lastWinner.item && typeof onOpenCatalogItem === 'function'
              ? h(
                  'button',
                  {
                    type: 'button',
                    class: 'btn btn-primary btn-sm',
                    'data-roulette-open-item': '1',
                    onClick: () => onOpenCatalogItem(lastWinner.item),
                  },
                  iconSvg('external-link', 13),
                  h('span', null, tr('Abrir ficha', 'Open dossier'))
                )
              : null,
            h(
              'button',
              {
                type: 'button',
                class: 'btn btn-sm',
                onClick: spinNow,
              },
              iconSvg('refresh-cw', 13),
              h('span', null, tr('Girar otra vez', 'Spin again'))
            )
          )
        )
      : h(
          'div',
          { class: 'roulette-winner-card is-idle', 'data-roulette-winner-card': '1' },
          h('span', { class: 'roulette-winner-eyebrow' }, tr('LISTA PARA DECIDIR', 'READY TO DECIDE')),
          h(
            'span',
            { class: 'roulette-winner-hint' },
            fullPool.length >= 2
              ? isLargePool
                ? tr(
                    `Pool de ${fullPool.length} obras · mostrando ${wheelEntries.length} porciones legibles en la rueda.`,
                    `${fullPool.length} titles in pool · showing ${wheelEntries.length} readable slices.`
                  )
                : tr(
                    `${wheelEntries.length} opciones cargadas. Pulsá "Girar ruleta" o impulsá la rueda con el cursor.`,
                    `${wheelEntries.length} options loaded. Click "Spin the wheel" or flick the wheel.`
                  )
              : tr('Agregá al menos 2 opciones o cambiá de filtro.', 'Add at least 2 options or switch filter.')
          )
        );

    const eliminateRow = h(
      'label',
      { class: 'roulette-eliminate-toggle' },
      h('input', {
        type: 'checkbox',
        checked: eliminateWinner,
        'data-roulette-eliminate-chk': '1',
        onChange: (ev) => {
          eliminateWinner = Boolean(ev.target.checked);
        },
      }),
      h('span', null, tr('Eliminar ganador del siguiente giro (modo sorteo)', 'Remove winner from next spin (elimination mode)')),
      eliminatedKeys.size > 0
        ? h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost btn-xs',
              'data-roulette-restore-btn': '1',
              onClick: (ev) => {
                ev.preventDefault();
                eliminatedKeys = new Set();
                sampledKeys = null;
                render();
              },
            },
            tr(`Restaurar (${eliminatedKeys.size})`, `Restore (${eliminatedKeys.size})`)
          )
        : null
    );

    const leftWheelCard = h(
      'div',
      { class: 'roulette-wheel-card' },
      wheelStage,
      spinBtn,
      eliminateRow,
      winnerCard
    );

    const modeTabs = h(
      'div',
      { class: 'roulette-mode-switch', role: 'tablist', 'aria-label': tr('Origen de opciones', 'Option source') },
      h(
        'button',
        {
          type: 'button',
          role: 'tab',
          class: `roulette-mode-btn${sourceMode === 'catalog' ? ' active' : ''}`,
          'data-roulette-mode': 'catalog',
          'aria-selected': sourceMode === 'catalog' ? 'true' : 'false',
          onClick: () => {
            sourceMode = 'catalog';
            eliminatedKeys = new Set();
            sampledKeys = null;
            lastWinner = null;
            render();
          },
        },
        iconSvg('film', 13),
        h('span', null, tr('Desde tu Catálogo', 'From your Catalog'))
      ),
      h(
        'button',
        {
          type: 'button',
          role: 'tab',
          class: `roulette-mode-btn${sourceMode === 'custom' ? ' active' : ''}`,
          'data-roulette-mode': 'custom',
          'aria-selected': sourceMode === 'custom' ? 'true' : 'false',
          onClick: () => {
            sourceMode = 'custom';
            eliminatedKeys = new Set();
            sampledKeys = null;
            lastWinner = null;
            render();
          },
        },
        iconSvg('list', 13),
        h('span', null, tr('Lista personalizada', 'Custom list'))
      )
    );

    const largePoolToolbar = isLargePool
      ? h(
          'div',
          { class: 'roulette-sample-bar', 'data-roulette-sample-bar': '1' },
          h(
            'span',
            { class: 'code-pill vnext-num', 'data-roulette-pool-pill': '1' },
            tr(`Pool: ${fullPool.length} obras · ${wheelEntries.length} en ruleta`, `Pool: ${fullPool.length} titles · ${wheelEntries.length} on wheel`)
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-soft btn-xs',
              'data-roulette-reshuffle': '1',
              onClick: () => {
                sampledKeys = null;
                render();
              },
            },
            iconSvg('refresh-cw', 12),
            h('span', null, tr(`Mezclar otras ${MAX_WHEEL_SLICES}`, `Shuffle ${MAX_WHEEL_SLICES}`))
          ),
          h(
            'button',
            {
              type: 'button',
              class: `vnext-pill-btn ${fairFullPoolMode ? 'is-accent' : ''}`,
              'data-roulette-fair-toggle': '1',
              onClick: () => {
                fairFullPoolMode = !fairFullPoolMode;
                render();
              },
            },
            fairFullPoolMode
              ? tr(`Sortear sobre todo el pool (${fullPool.length})`, `Fair spin over full pool (${fullPool.length})`)
              : tr(`Fijar estas ${wheelEntries.length}`, `Lock current ${wheelEntries.length}`)
          )
        )
      : null;

    let feedBody = null;
    if (sourceMode === 'catalog') {
      const presets = [
        { id: 'pending', label: tr('Para ver (Pendientes)', 'Watchlist (Pending)') },
        { id: 'watching', label: tr('En curso', 'In progress') },
        { id: 'all', label: tr('Todo el catálogo', 'All catalog') },
        { id: 'boardgame', label: tr('Juegos de mesa', 'Board games') },
        { id: 'movies_pending', label: tr('Películas pendientes', 'Pending movies') },
        { id: 'movie', label: tr('Películas', 'Movies') },
        { id: 'series', label: tr('Series', 'Series') },
        { id: 'anime', label: tr('Anime', 'Anime') },
        { id: 'reading', label: tr('Libros / Manga', 'Books / Manga') },
        { id: 'game', label: tr('Videojuegos', 'Video games') },
      ];
      for (const [ckId, ckMeta] of Object.entries(customKinds || {})) {
        if (!presets.some((p) => p.id === ckId) && ckMeta?.label) {
          presets.push({ id: ckId, label: ckMeta.label });
        }
      }
      const ratingPills = [
        { id: 'all', label: tr('Todas ★', 'All ★') },
        { id: 'top91', label: '★ 9.1+' },
        { id: '8plus', label: '★ 8+' },
      ];

      feedBody = h(
        'div',
        { class: 'roulette-feed-body' },
        h(
          'div',
          { class: 'roulette-preset-pills' },
          ...presets.map((pr) =>
            h(
              'button',
              {
                type: 'button',
                class: `roulette-preset-pill${catalogPreset === pr.id ? ' active' : ''}`,
                'data-roulette-preset': pr.id,
                onClick: () => {
                  catalogPreset = pr.id;
                  eliminatedKeys = new Set();
                  sampledKeys = null;
                  render();
                },
              },
              pr.label
            )
          )
        ),
        h(
          'div',
          { class: 'roulette-preset-pills', 'data-roulette-rating-filter': '1' },
          ...ratingPills.map((rp) =>
            h(
              'button',
              {
                type: 'button',
                class: `roulette-preset-pill${ratingFilter === rp.id ? ' active' : ''}`,
                'data-roulette-rating': rp.id,
                onClick: () => {
                  ratingFilter = rp.id;
                  eliminatedKeys = new Set();
                  sampledKeys = null;
                  render();
                },
              },
              rp.label
            )
          )
        ),
        largePoolToolbar,
        h(
          'div',
          { class: 'roulette-options-list', 'data-roulette-options-list': '1' },
          ...(wheelEntries.length > 0
            ? wheelEntries.map((e, i) =>
                h(
                  'div',
                  { class: 'roulette-opt-chip', 'data-roulette-chip': e.key },
                  h('span', { class: 'roulette-opt-dot', style: { background: WHEEL_PALETTE[i % WHEEL_PALETTE.length] } }),
                  h('span', { class: 'roulette-opt-label' }, e.label)
                )
              )
            : [
                h(
                  'div',
                  { class: 'roulette-empty-note' },
                  tr(
                    'No hay obras que coincidan con este filtro. Probá "Todo el catálogo" o cambiá a "Lista personalizada".',
                    'No titles match this filter. Try "All catalog" or switch to "Custom list".'
                  )
                ),
              ])
        )
      );
    } else {
      const addInp = h('input', {
        type: 'text',
        class: 'form-input roulette-add-input',
        'data-roulette-custom-input': '1',
        placeholder: tr('Escribí una opción y presioná Enter…', 'Type an option and press Enter…'),
        onKeydown: (ev) => {
          if (ev.key === 'Enter') {
            ev.preventDefault();
            const v = addInp.value.trim();
            if (!v) return;
            customOptions = [...customOptions, v];
            sampledKeys = null;
            addInp.value = '';
            render();
            window.requestAnimationFrame(() => root.querySelector('[data-roulette-custom-input="1"]')?.focus());
          }
        },
      });
      const listNameInp = h('input', {
        type: 'text',
        class: 'form-input roulette-list-name-input',
        'data-roulette-list-name': '1',
        value: savedLists.find((l) => l.id === activeListId)?.name || '',
        placeholder: tr('Nombre para guardar esta lista…', 'Name to save this list…'),
      });

      feedBody = h(
        'div',
        { class: 'roulette-feed-body' },
        h(
          'div',
          { class: 'roulette-saved-bar' },
          ...savedLists.map((lst) =>
            h(
              'button',
              {
                type: 'button',
                class: `roulette-preset-pill${activeListId === lst.id ? ' active' : ''}`,
                'data-roulette-saved-list': lst.id,
                onClick: () => {
                  activeListId = lst.id;
                  customOptions = [...lst.options];
                  eliminatedKeys = new Set();
                  sampledKeys = null;
                  render();
                },
              },
              `${lst.name} (${lst.options.length})`
            )
          )
        ),
        largePoolToolbar,
        h(
          'div',
          { class: 'roulette-add-row' },
          addInp,
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-primary btn-sm',
              'data-roulette-add-opt': '1',
              onClick: () => {
                const v = addInp.value.trim();
                if (!v) return;
                customOptions = [...customOptions, v];
                sampledKeys = null;
                render();
                window.requestAnimationFrame(() => root.querySelector('[data-roulette-custom-input="1"]')?.focus());
              },
            },
            '+ ',
            tr('Agregar', 'Add')
          )
        ),
        h(
          'div',
          { class: 'roulette-options-list', 'data-roulette-options-list': '1' },
          ...wheelEntries.map((optEntry, idx) =>
            h(
              'div',
              { class: 'roulette-opt-chip is-editable' },
              h('span', { class: 'roulette-opt-dot', style: { background: WHEEL_PALETTE[idx % WHEEL_PALETTE.length] } }),
              h('span', { class: 'roulette-opt-label' }, optEntry.label),
              !isLargePool
                ? h(
                    'button',
                    {
                      type: 'button',
                      class: 'roulette-opt-del',
                      'aria-label': tr(`Quitar ${optEntry.label}`, `Remove ${optEntry.label}`),
                      onClick: () => {
                        customOptions = customOptions.filter((_, j) => j !== idx);
                        sampledKeys = null;
                        render();
                      },
                    },
                    '×'
                  )
                : null
            )
          )
        ),
        h(
          'div',
          { class: 'roulette-save-row' },
          listNameInp,
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-sm',
              'data-roulette-save-list': '1',
              onClick: () => {
                const nm = listNameInp.value.trim() || tr('Mi lista', 'My list');
                if (customOptions.length < 2) {
                  showToast(tr('Agregá al menos 2 opciones antes de guardar.', 'Add at least 2 options first.'), 'info', 2000);
                  return;
                }
                const existingIdx = savedLists.findIndex((l) => l.name.toLowerCase() === nm.toLowerCase());
                const id = existingIdx >= 0 ? savedLists[existingIdx].id : `custom_${Date.now().toString(36)}`;
                const nextObj = { id, name: nm, options: [...customOptions] };
                if (existingIdx >= 0) savedLists[existingIdx] = nextObj;
                else savedLists = [...savedLists, nextObj];
                activeListId = id;
                persistSavedLists(savedLists, onSyncLists);
                showToast(tr(`Lista "${nm}" guardada en disco.`, `List "${nm}" saved to disk.`), 'success', 1800);
                render();
              },
            },
            iconSvg('save', 13),
            h('span', null, tr('Guardar lista', 'Save list'))
          ),
          savedLists.length > 1 && activeListId
            ? h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-danger btn-sm',
                  'data-roulette-delete-list': '1',
                  title: tr('Eliminar lista seleccionada', 'Delete selected list'),
                  onClick: () => {
                    savedLists = savedLists.filter((l) => l.id !== activeListId);
                    activeListId = savedLists[0]?.id || '';
                    customOptions = [...(savedLists[0]?.options || [])];
                    sampledKeys = null;
                    persistSavedLists(savedLists, onSyncLists);
                    render();
                  },
                },
                iconSvg('trash', 13)
              )
            : null
        )
      );
    }

    const historyBlock = h(
      'div',
      { class: 'roulette-history-block', 'data-roulette-history': '1' },
      h(
        'div',
        { class: 'roulette-history-head' },
        h('strong', null, tr('Últimos resultados', 'Recent spins')),
        history.length > 0
          ? h(
              'button',
              {
                type: 'button',
                class: 'btn btn-ghost btn-xs',
                onClick: () => {
                  history = [];
                  saveHistory(history, onSyncHistory);
                  render();
                },
              },
              tr('Limpiar', 'Clear')
            )
          : null
      ),
      history.length > 0
        ? h(
            'div',
            { class: 'roulette-history-pills' },
            ...history.slice(0, 8).map((hItem) =>
              h(
                'span',
                { class: 'roulette-history-pill' },
                h('strong', null, hItem.label),
                h('span', { class: 'muted' }, hItem.at || '')
              )
            )
          )
        : h('span', { class: 'muted', style: { fontSize: '12px' } }, tr('Todavía no giraste la ruleta en esta sesión.', 'No spins recorded yet.'))
    );

    const rightControlsCard = h(
      'div',
      { class: 'roulette-controls-card' },
      modeTabs,
      feedBody,
      historyBlock
    );

    root.append(leftWheelCard, rightControlsCard);

    window.requestAnimationFrame(() => {
      if (wheelStageHost.isConnected) {
        mountSpinWheel(wheelStageHost, wheelEntries);
        if (autoSpinWinnerKey) {
          const wIdx = Math.max(0, wheelEntries.findIndex((e) => e.key === autoSpinWinnerKey));
          executeSpinOnCurrentWheel(wheelEntries, wIdx);
        }
      }
    });
  };

  render();
  return root;
}
