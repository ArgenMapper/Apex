/**
 * APEX vNext — Componente reutilizable: Lista de Cápsulas (reemplazo de tablas rígidas)
 * + Helper de íconos Lucide 100% offline desde el sprite SVG local.
 *
 * - Cápsulas estándar: height 56px, border-radius 18px, gap 12px, CSS Grid sin bordes duros.
 * - Conmutador "Vista densa": height 36px, border-radius 10px (auto-activado o sugerido en listas > 40 filas).
 */

import { clear, h } from '../dom.js';
import { getAppLanguage } from '../state.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

export function lucideIcon(name, size = 16, extraClass = '') {
  const svgEl = document.createElementNS(SVG_NS, 'svg');
  svgEl.setAttribute('width', String(size));
  svgEl.setAttribute('height', String(size));
  svgEl.setAttribute('viewBox', '0 0 24 24');
  svgEl.setAttribute('aria-hidden', 'true');
  svgEl.setAttribute('focusable', 'false');
  svgEl.setAttribute('class', `vnext-lucide ${extraClass}`.trim());
  const useEl = document.createElementNS(SVG_NS, 'use');
  useEl.setAttribute('href', `#lucide-${name}`);
  svgEl.appendChild(useEl);
  return svgEl;
}

const tr = (es, en) => (getAppLanguage() === 'en' ? en : es);

function loadDensePref(listId, defaultDense) {
  if (!listId || typeof window === 'undefined') return defaultDense;
  try {
    const raw = window.localStorage.getItem(`apex_capsule_dense_${listId}`);
    if (raw === '1') return true;
    if (raw === '0') return false;
  } catch {
    // ignore
  }
  return defaultDense;
}

function saveDensePref(listId, dense) {
  if (!listId || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`apex_capsule_dense_${listId}`, dense ? '1' : '0');
  } catch {
    // ignore
  }
}

/**
 * Construye una Lista de Cápsulas vNext con CSS Grid y conmutador de Vista Densa.
 * @param {object} opts
 * @param {string} opts.listId - Identificador único para persistir la preferencia de densidad.
 * @param {string} [opts.title] - Título opcional de cabecera.
 * @param {string} [opts.gridTemplate] - Plantilla CSS Grid de columnas (ej. "2fr 1fr 120px auto").
 * @param {Array<{label:string, align?:'left'|'center'|'right'}>} [opts.columns] - Encabezados discretos.
 * @param {Array<object>} opts.rows - Ítems de datos.
 * @param {(row:object, idx:number, isDense:boolean) => Array<HTMLElement|string>} opts.renderCells
 * @param {(row:object, ev:Event) => void} [opts.onRowClick]
 * @param {string} [opts.emptyText]
 * @param {boolean} [opts.showDenseToggle=true]
 */
export function buildCapsuleList({
  listId = 'default',
  title = '',
  gridTemplate = 'minmax(180px, 1.8fr) minmax(110px, 1fr) minmax(90px, auto)',
  columns = [],
  rows = [],
  renderCells,
  onRowClick = null,
  emptyText = '',
  showDenseToggle = true,
  headerActions = null,
} = {}) {
  const autoDense = rows.length > 40;
  let isDense = loadDensePref(listId, autoDense);

  const wrap = h('section', {
    class: `vnext-capsule-wrap${isDense ? ' is-dense' : ''}`,
    'data-capsule-list': listId,
    'data-dense': isDense ? '1' : '0',
  });

  const listEl = h('div', {
    class: 'vnext-capsule-list',
    role: 'list',
    style: { '--capsule-grid': gridTemplate },
  });

  const renderRows = () => {
    clear(listEl);
    if (!rows || rows.length === 0) {
      listEl.appendChild(
        h(
          'div',
          { class: 'vnext-capsule-empty' },
          lucideIcon('layers', 18),
          h('span', null, emptyText || tr('Sin elementos para mostrar.', 'No items to display.'))
        )
      );
      return;
    }
    rows.forEach((row, idx) => {
      const cells = typeof renderCells === 'function' ? renderCells(row, idx, isDense) : [];
      const rowNode = h(
        onRowClick ? 'button' : 'div',
        {
          ...(onRowClick ? { type: 'button' } : {}),
          role: 'listitem',
          class: `vnext-capsule${onRowClick ? ' is-clickable' : ''}${row._selected ? ' is-selected' : ''}`,
          'data-glow': '1',
          ...(onRowClick ? { onClick: (ev) => onRowClick(row, ev) } : {}),
        },
        ...cells.map((cell, cIdx) => {
          const align = columns[cIdx]?.align || 'left';
          return h('div', { class: `vnext-capsule-cell is-align-${align}` }, cell);
        })
      );
      listEl.appendChild(rowNode);
    });
  };

  if (title || showDenseToggle || headerActions) {
    const denseBtn = showDenseToggle
      ? h(
          'button',
          {
            type: 'button',
            class: `vnext-pill-btn vnext-dense-toggle${isDense ? ' is-active' : ''}`,
            'aria-pressed': isDense ? 'true' : 'false',
            title: tr('Alternar entre cápsulas cómodas (56px) y vista densa (36px)', 'Toggle comfortable (56px) vs dense (36px) rows'),
            onClick: () => {
              isDense = !isDense;
              saveDensePref(listId, isDense);
              wrap.classList.toggle('is-dense', isDense);
              wrap.setAttribute('data-dense', isDense ? '1' : '0');
              denseBtn.classList.toggle('is-active', isDense);
              denseBtn.setAttribute('aria-pressed', isDense ? 'true' : 'false');
              renderRows();
            },
          },
          lucideIcon('rows-3', 14),
          h('span', null, tr('Vista densa', 'Dense view'))
        )
      : null;

    wrap.appendChild(
      h(
        'div',
        { class: 'vnext-capsule-toolbar' },
        title
          ? h(
              'div',
              { class: 'vnext-capsule-title-group' },
              h('h3', { class: 'vnext-capsule-title' }, title),
              h('span', { class: 'vnext-badge vnext-num' }, String(rows.length))
            )
          : h('div'),
        h('div', { class: 'vnext-capsule-actions' }, headerActions || null, denseBtn)
      )
    );
  }

  if (columns.length > 0 && rows.length > 0) {
    wrap.appendChild(
      h(
        'div',
        { class: 'vnext-capsule-head', style: { '--capsule-grid': gridTemplate } },
        ...columns.map((col) =>
          h('span', { class: `vnext-capsule-col-label is-align-${col.align || 'left'}` }, col.label)
        )
      )
    );
  }

  renderRows();
  wrap.appendChild(listEl);
  return wrap;
}
