/**
 * AEGIS — Submódulo de Finanzas: Utilidades de localización, números e íconos SVG.
 */

import { area3dIconSvg, iconSvg, svg } from '../../dom.js';
import { store } from '../../state.js';

export function isEn() {
  return (store.config?.ui_prefs?.language || 'es') === 'en';
}

export function trText(es, en) {
  return isEn() ? en : es;
}

export function getLocaleCode() {
  return isEn() ? 'en-US' : 'es-AR';
}

export function safeNum(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

export function safeInt(val, fallback = 0) {
  return Math.trunc(safeNum(val, fallback));
}

/**
 * Ejecuta la transición SVG en doble rAF para asegurar que el navegador pinte
 * primero el estado inicial antes de animar hacia los valores finales.
 */
export function scheduleChartAnim(fn) {
  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(() => {
      try {
        fn();
      } catch (_) {}
    });
  });
}

/**
 * Iconos vectoriales dedicados para Finanzas (complementa `iconSvg` de dom.js
 * con íconos específicos de servicios, boletas, alertas, flujos y porcentajes).
 */
export function financeIconSvg(name, size = 14, extraClass = '') {
  const numSize = Number(size) || 14;
  if (numSize >= 24 || String(extraClass || '').includes('3d')) {
    return area3dIconSvg(name, numSize, `fin-3d-ico ${extraClass || ''}`.trim());
  }
  const s = String(size);
  const animMap = {
    coin: 'ico3d-coin-spin',
    repeat: 'ico3d-gear-spin',
    'pie-chart': 'ico3d-radar-sweep',
    'bar-chart': 'ico3d-core-pulse',
    sliders: 'ico3d-card-fan-front',
    landmark: 'ico3d-card-fan-front',
    receipt: 'ico3d-book-flip',
    archive: 'ico3d-book-flip',
  };
  const kineticCls = animMap[name] || '';
  const baseAttrs = {
    class: `ico ${kineticCls ? `fin-kinetic-ico ${kineticCls}` : ''} ${extraClass || ''}`.trim(),
    width: s,
    height: s,
    viewBox: '0 0 16 16',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '1.65',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  };
  switch (name) {
    case 'archive':
      return svg(
        'svg',
        baseAttrs,
        svg('path', { d: 'M2.2 4.5A1.3 1.3 0 0 1 3.5 3.2H6.5L7.9 4.8H12.5A1.3 1.3 0 0 1 13.8 6.1V12.1A1.3 1.3 0 0 1 12.5 13.4H3.5A1.3 1.3 0 0 1 2.2 12.1Z' }),
        svg('path', { d: 'M5.5 9.2H10.5' })
      );
    case 'droplet':
      return svg(
        'svg',
        baseAttrs,
        svg('path', { d: 'M8 2.1s4.4 4.8 4.4 7.7a4.4 4.4 0 1 1-8.8 0C3.6 6.9 8 2.1 8 2.1Z' })
      );
    case 'wifi':
      return svg(
        'svg',
        baseAttrs,
        svg('path', { d: 'M2.2 6.2a8.4 8.4 0 0 1 11.6 0' }),
        svg('path', { d: 'M4.5 8.7a5.2 5.2 0 0 1 7 0' }),
        svg('path', { d: 'M6.8 11.1a2 2 0 0 1 2.4 0' }),
        svg('circle', { cx: '8', cy: '13.2', r: '0.8', fill: 'currentColor', stroke: 'none' })
      );
    case 'thermometer':
      return svg(
        'svg',
        baseAttrs,
        svg('path', { d: 'M9.5 9.6V3.4a1.5 1.5 0 0 0-3 0v6.2a2.8 2.8 0 1 0 3 0Z' }),
        svg('circle', { cx: '8', cy: '11.6', r: '1.1', fill: 'currentColor', stroke: 'none' })
      );
    case 'landmark':
      return svg(
        'svg',
        baseAttrs,
        svg('path', { d: 'M2.3 6 8 2.5 13.7 6H2.3Z' }),
        svg('path', { d: 'M4 6v5.5M6.7 6v5.5M9.3 6v5.5M12 6v5.5' }),
        svg('path', { d: 'M2.2 13.3h11.6' })
      );
    case 'receipt':
      return svg(
        'svg',
        baseAttrs,
        svg('path', { d: 'M3.5 2.4h9v11.2l-1.5-1.1-1.5 1.1L8 12.5l-1.5 1.1L5 12.5l-1.5 1.1V2.4Z' }),
        svg('path', { d: 'M5.6 5.6h4.8M5.6 8.1h4.8M5.6 10.4h3' })
      );
    case 'alert-circle':
      return svg(
        'svg',
        baseAttrs,
        svg('circle', { cx: '8', cy: '8', r: '6' }),
        svg('path', { d: 'M8 4.8v3.6' }),
        svg('circle', { cx: '8', cy: '11.2', r: '0.75', fill: 'currentColor', stroke: 'none' })
      );
    case 'arrow-down':
      return svg(
        'svg',
        baseAttrs,
        svg('path', { d: 'M8 2.8v10.2' }),
        svg('path', { d: 'm4.2 9.4 3.8 3.8 3.8-3.8' })
      );
    case 'arrow-up':
      return svg(
        'svg',
        baseAttrs,
        svg('path', { d: 'M8 13.2V3' }),
        svg('path', { d: 'm4.2 6.6 3.8-3.8 3.8 3.8' })
      );
    case 'percent':
      return svg(
        'svg',
        baseAttrs,
        svg('path', { d: 'M12.2 3.8 3.8 12.2' }),
        svg('circle', { cx: '4.8', cy: '4.8', r: '1.3' }),
        svg('circle', { cx: '11.2', cy: '11.2', r: '1.3' })
      );
    case 'calculator':
      return svg(
        'svg',
        baseAttrs,
        svg('rect', { x: '3', y: '2.1', width: '10', height: '11.8', rx: '1.8' }),
        svg('path', { d: 'M5.2 4.8h5.6' }),
        svg('path', { d: 'M5.3 8h1.1M7.45 8h1.1M9.6 8h1.1M5.3 10.6h1.1M7.45 10.6h1.1M9.6 10.6h1.1' })
      );
    case 'help-circle':
      return svg(
        'svg',
        baseAttrs,
        svg('circle', { cx: '8', cy: '8', r: '6' }),
        svg('path', { d: 'M6.3 6.2a1.8 1.8 0 0 1 3.4.6c0 1.2-1.7 1.5-1.7 2.6' }),
        svg('circle', { cx: '8', cy: '11.5', r: '0.7', fill: 'currentColor', stroke: 'none' })
      );
    case 'pie-chart':
      return svg(
        'svg',
        baseAttrs,
        svg('path', { d: 'M13.6 9.9A6 6 0 1 1 6.1 2.4' }),
        svg('path', { d: 'M14 8A6 6 0 0 0 8 2v6h6Z' })
      );
    case 'bar-chart':
      return svg(
        'svg',
        baseAttrs,
        svg('path', { d: 'M3 13.5h10' }),
        svg('path', { d: 'M4.5 11.2V8.2M8 11.2V4.5M11.5 11.2V6.4' })
      );
    case 'tag':
      return svg(
        'svg',
        baseAttrs,
        svg('path', { d: 'M8.4 2.5H3.5a1 1 0 0 0-1 1v4.9a1 1 0 0 0 .3.7l5.3 5.3a1 1 0 0 0 1.4 0l4.4-4.4a1 1 0 0 0 0-1.4L9.1 2.8a1 1 0 0 0-.7-.3Z' }),
        svg('circle', { cx: '5.3', cy: '5.3', r: '0.75', fill: 'currentColor', stroke: 'none' })
      );
    case 'grid':
      return svg(
        'svg',
        baseAttrs,
        svg('rect', { x: '2.5', y: '2.5', width: '4.4', height: '4.4', rx: '1' }),
        svg('rect', { x: '9.1', y: '2.5', width: '4.4', height: '4.4', rx: '1' }),
        svg('rect', { x: '2.5', y: '9.1', width: '4.4', height: '4.4', rx: '1' }),
        svg('rect', { x: '9.1', y: '9.1', width: '4.4', height: '4.4', rx: '1' })
      );
    case 'repeat':
      return svg(
        'svg',
        baseAttrs,
        svg('path', { d: 'm11.6 2.5 2 2-2 2' }),
        svg('path', { d: 'M3.2 7.2V6a1.5 1.5 0 0 1 1.5-1.5h8.9' }),
        svg('path', { d: 'm4.4 13.5-2-2 2-2' }),
        svg('path', { d: 'M12.8 8.8V10a1.5 1.5 0 0 1-1.5 1.5H2.4' })
      );
    case 'home':
      return svg(
        'svg',
        baseAttrs,
        svg('path', { d: 'M2.6 7.5 8 2.8l5.4 4.7' }),
        svg('path', { d: 'M4.2 6.2v6.6a1 1 0 0 0 1 1h5.6a1 1 0 0 0 1-1V6.2' }),
        svg('path', { d: 'M6.8 13.8V9.6h2.4v4.2' })
      );
    case 'coin':
      return svg(
        'svg',
        baseAttrs,
        svg('circle', { cx: '8', cy: '8', r: '5.8' }),
        svg('path', { d: 'M8 4.4v7.2M9.8 6c0-.8-.8-1.2-1.8-1.2s-1.8.4-1.8 1.2c0 1.6 3.6.9 3.6 2.6 0 .8-.8 1.3-1.8 1.3s-1.8-.5-1.8-1.3' })
      );
    case 'sliders':
      return svg(
        'svg',
        baseAttrs,
        svg('path', { d: 'M3 4.5h10M3 8h10M3 11.5h10' }),
        svg('circle', { cx: '5.5', cy: '4.5', r: '1.2', fill: 'currentColor', stroke: 'none' }),
        svg('circle', { cx: '10.5', cy: '8', r: '1.2', fill: 'currentColor', stroke: 'none' }),
        svg('circle', { cx: '6.8', cy: '11.5', r: '1.2', fill: 'currentColor', stroke: 'none' })
      );
    case 'list':
      return svg(
        'svg',
        baseAttrs,
        svg('path', { d: 'M5.5 4.2h8M5.5 8h8M5.5 11.8h8' }),
        svg('circle', { cx: '3', cy: '4.2', r: '0.8', fill: 'currentColor', stroke: 'none' }),
        svg('circle', { cx: '3', cy: '8', r: '0.8', fill: 'currentColor', stroke: 'none' }),
        svg('circle', { cx: '3', cy: '11.8', r: '0.8', fill: 'currentColor', stroke: 'none' })
      );
    case 'smartphone':
      return svg(
        'svg',
        baseAttrs,
        svg('rect', { x: '4.5', y: '2', width: '7', height: '12', rx: '1.6' }),
        svg('circle', { cx: '8', cy: '11.8', r: '0.7', fill: 'currentColor', stroke: 'none' })
      );
    case 'maximize':
      return svg(
        'svg',
        baseAttrs,
        svg('path', { d: 'M10.5 2.5h3v3M5.5 13.5h-3v-3M13.5 10.5v3h-3M2.5 5.5v-3h3' }),
        svg('path', { d: 'M13.5 2.5 9.8 6.2M2.5 13.5l3.7-3.7M13.5 13.5 9.8 9.8M2.5 2.5l3.7 3.7' })
      );
    default:
      return iconSvg(name, size, extraClass);
  }
}
