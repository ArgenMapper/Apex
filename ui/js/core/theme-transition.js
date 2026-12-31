/**
 * APEX vNext — Transición radial de tema acelerada por GPU (60 FPS sin lag)
 * - Onda circular `clip-path: circle(0px at X Y)` -> `circle(maxRadius at X Y)` originada
 *   exactamente en las coordenadas del botón/tema pulsado.
 * - Suspende transiciones CSS per-element durante el intercambio instantáneo de variables
 *   para evitar recalcular cientos de nodos (cero lag).
 * - Si el motor no soporta `document.startViewTransition`, aplica un velo GPU ligero de onda.
 * - Respeta al 100% la preferencia de animaciones (`full` / `subtle` / `off` o `reduced`).
 */

import { getThemeMeta, store } from '../state.js';

const LAST_DARK_KEY = 'apex_last_dark_theme_v1';
const LAST_LIGHT_KEY = 'apex_last_light_theme_v1';

let _lastDarkTheme = 'theme-night';
let _lastLightTheme = 'theme-paper';

try {
  const sd = window.localStorage?.getItem(LAST_DARK_KEY);
  const sl = window.localStorage?.getItem(LAST_LIGHT_KEY);
  if (sd) _lastDarkTheme = sd;
  if (sl) _lastLightTheme = sl;
} catch {
  // Modo aislado
}

export function rememberThemePolarity(themeId) {
  const meta = getThemeMeta(themeId);
  if (meta.mode === 'light') {
    _lastLightTheme = meta.id;
    try {
      window.localStorage?.setItem(LAST_LIGHT_KEY, meta.id);
    } catch {
      // ignore
    }
  } else {
    _lastDarkTheme = meta.id;
    try {
      window.localStorage?.setItem(LAST_DARK_KEY, meta.id);
    } catch {
      // ignore
    }
  }
}

export function getOppositePolarityTheme(currentThemeId = store.config?.theme) {
  const cur = getThemeMeta(currentThemeId);
  rememberThemePolarity(cur.id);
  if (cur.mode === 'light') {
    return getThemeMeta(_lastDarkTheme || 'theme-night').id;
  }
  return getThemeMeta(_lastLightTheme || 'theme-paper').id;
}

export function resolveMotionModeForTransition() {
  const anim = String(store.animations || store.config?.animations || 'full').toLowerCase();
  const attr = String(document.documentElement?.getAttribute('data-motion') || '').toLowerCase();
  if (
    anim === 'off' ||
    anim === 'reduced' ||
    attr === 'off' ||
    document.body?.classList?.contains('anim-reduced')
  ) {
    return 'off';
  }
  if (anim === 'subtle' || attr === 'subtle' || document.body?.classList?.contains('anim-subtle')) {
    return 'subtle';
  }
  try {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return 'off';
    }
  } catch {
    // ignore
  }
  return 'full';
}

export function resolveTransitionOrigin({ event = null, originEl = null, originCoords = null } = {}) {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 720;

  if (
    originCoords &&
    typeof originCoords.x === 'number' &&
    typeof originCoords.y === 'number' &&
    Number.isFinite(originCoords.x) &&
    Number.isFinite(originCoords.y)
  ) {
    return { x: Math.round(originCoords.x), y: Math.round(originCoords.y) };
  }
  if (
    event &&
    typeof event.clientX === 'number' &&
    typeof event.clientY === 'number' &&
    (event.clientX > 0 || event.clientY > 0)
  ) {
    return { x: Math.round(event.clientX), y: Math.round(event.clientY) };
  }
  const el = originEl || (event?.currentTarget instanceof HTMLElement ? event.currentTarget : null);
  if (el && el.isConnected && typeof el.getBoundingClientRect === 'function') {
    const r = el.getBoundingClientRect();
    if (r.width > 0 || r.height > 0) {
      return {
        x: Math.round(r.left + r.width / 2),
        y: Math.round(r.top + r.height / 2),
      };
    }
  }
  return { x: Math.round(vw * 0.85), y: 24 };
}

function pulseOriginButton(originEl) {
  const target =
    (originEl instanceof HTMLElement && originEl.isConnected ? originEl : null) ||
    document.querySelector('[data-topbar-theme-btn="1"]');
  if (!target || typeof target.animate !== 'function') return;
  try {
    target.animate(
      [
        { transform: 'scale(0.86) rotate(-20deg)' },
        { transform: 'scale(1.12) rotate(8deg)', offset: 0.55 },
        { transform: 'scale(1) rotate(0deg)' },
      ],
      { duration: 460, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
    );
  } catch {
    // ignore
  }
}

function spawnWaveEdgeRing(x, y, maxRadius, durationMs) {
  try {
    const ring = document.createElement('div');
    ring.className = 'apex-theme-wave-ring';
    ring.style.left = `${x}px`;
    ring.style.top = `${y}px`;
    document.body.appendChild(ring);
    const scaleEnd = Math.max(1, (maxRadius * 2) / 48);
    const anim = ring.animate(
      [
        { transform: 'translate(-50%, -50%) scale(0.1)', opacity: 0.62 },
        { transform: `translate(-50%, -50%) scale(${(scaleEnd * 0.55).toFixed(2)})`, opacity: 0.35, offset: 0.55 },
        { transform: `translate(-50%, -50%) scale(${scaleEnd.toFixed(2)})`, opacity: 0 },
      ],
      { duration: durationMs, easing: 'cubic-bezier(0.65, 0, 0.35, 1)', fill: 'forwards' }
    );
    anim.finished.then(
      () => ring.remove(),
      () => ring.remove()
    );
  } catch {
    // ignore
  }
}

function runFallbackRipple(x, y, maxRadius, durationMs) {
  try {
    const prevBg = window.getComputedStyle(document.body).backgroundColor || '#0D1018';
    const veil = document.createElement('div');
    veil.className = 'apex-theme-fallback-veil';
    veil.style.setProperty('--ripple-bg', prevBg);
    document.body.appendChild(veil);
    const anim = veil.animate(
      [
        { opacity: 0.92, clipPath: `circle(${maxRadius}px at ${x}px ${y}px)` },
        { opacity: 0, clipPath: `circle(0px at ${x}px ${y}px)` },
      ],
      { duration: durationMs, easing: 'cubic-bezier(0.65, 0, 0.35, 1)', fill: 'forwards' }
    );
    return anim.finished.then(
      () => veil.remove(),
      () => veil.remove()
    );
  } catch {
    return Promise.resolve();
  }
}

/**
 * Ejecuta `onApply()` dentro de una View Transition circular GPU (estilo Partners)
 * que barre toda la pantalla desde el punto exacto donde se pulsó el botón de tema.
 */
export function runThemeWaveTransition(onApply, { event = null, originEl = null, originCoords = null } = {}) {
  if (typeof onApply !== 'function') return Promise.resolve();

  const motionMode = resolveMotionModeForTransition();
  const root = document.documentElement;
  const applyInstantWithoutCssLag = () => {
    root.classList.add('is-theme-instant-swap');
    try {
      onApply();
    } finally {
      // Garantizar un frame limpio antes de re-habilitar transiciones CSS
      void root.offsetHeight;
      root.classList.remove('is-theme-instant-swap');
    }
  };

  if (motionMode === 'off' || document.hidden) {
    applyInstantWithoutCssLag();
    return Promise.resolve();
  }

  const { x, y } = resolveTransitionOrigin({ event, originEl, originCoords });
  const vw = window.innerWidth || 1280;
  const vh = window.innerHeight || 720;
  const maxRadius = Math.ceil(Math.hypot(Math.max(x, vw - x), Math.max(y, vh - y)));
  const duration = motionMode === 'subtle' ? 340 : 640;

  pulseOriginButton(originEl);

  const canUseViewTransition = typeof document.startViewTransition === 'function';
  if (!canUseViewTransition) {
    spawnWaveEdgeRing(x, y, maxRadius, duration);
    const p = runFallbackRipple(x, y, maxRadius, duration);
    applyInstantWithoutCssLag();
    return p;
  }

  try {
    root.classList.add('is-theme-wave-transitioning');
    const transition = document.startViewTransition(() => {
      applyInstantWithoutCssLag();
    });

    const cleanup = () => {
      root.classList.remove('is-theme-wave-transitioning');
    };

    transition.ready
      .then(() => {
        try {
          spawnWaveEdgeRing(x, y, maxRadius, duration);
          root.animate(
            {
              clipPath: [
                `circle(0px at ${x}px ${y}px)`,
                `circle(${maxRadius}px at ${x}px ${y}px)`,
              ],
            },
            {
              duration,
              easing: 'cubic-bezier(0.65, 0, 0.35, 1)',
              fill: 'both',
              pseudoElement: '::view-transition-new(root)',
            }
          );
        } catch {
          // Si pseudoElement no estuviera soportado, igual se completó el swap suave
        }
      })
      .catch(() => {});

    return transition.finished.then(cleanup, cleanup);
  } catch {
    root.classList.remove('is-theme-wave-transitioning');
    applyInstantWithoutCssLag();
    return Promise.resolve();
  }
}
