/**
 * AEGIS — Menú contextual / desplegable propio (soporta separadores, atajos y estado marcado).
 */

import { clear, h, iconSvg } from '../dom.js';

let _onCloseCallback = null;

export function isContextMenuOpen() {
  const root = document.getElementById('contextmenu-root');
  return Boolean(root && root.firstChild);
}

export function closeContextMenu() {
  const root = document.getElementById('contextmenu-root');
  if (root && root.firstChild) {
    clear(root);
    if (typeof _onCloseCallback === 'function') {
      const cb = _onCloseCallback;
      _onCloseCallback = null;
      cb();
    }
  }
}

/**
 * items: [{ label, hint?, icon?, checked?, danger?, disabled?, onSelect }] o { separator: true } o { heading: 'Texto' }
 */
export function openContextMenu(clientX, clientY, items = [], options = {}) {
  const root = document.getElementById('contextmenu-root');
  if (!root || !Array.isArray(items) || items.length === 0) return;

  closeContextMenu();
  _onCloseCallback = typeof options.onClose === 'function' ? options.onClose : null;

  const nodes = items.map((item) => {
    if (item.separator) {
      return h('div', { class: 'context-menu-sep', role: 'separator' });
    }
    if (item.heading) {
      return h('div', { class: 'context-menu-heading' }, String(item.heading));
    }
    return h(
      'button',
      {
        type: 'button',
        role: 'menuitem',
        class: item.danger ? 'context-menu-item danger' : 'context-menu-item',
        disabled: Boolean(item.disabled),
        onClick: (e) => {
          e.stopPropagation();
          closeContextMenu();
          if (typeof item.onSelect === 'function') {
            item.onSelect();
          }
        },
      },
      h(
        'span',
        { class: 'context-menu-lead' },
        h('span', { class: 'context-menu-icon' }, item.checked ? iconSvg('check', 11) : item.icon ? iconSvg(item.icon, 13) : null),
        h('span', { class: 'context-menu-label' }, String(item.label || ''))
      ),
      item.hint ? h('span', { class: 'context-menu-hint' }, String(item.hint)) : null
    );
  });

  const menu = h('div', { class: 'context-menu', role: 'menu' }, nodes);
  root.appendChild(menu);

  const rect = menu.getBoundingClientRect();
  const maxX = Math.max(8, window.innerWidth - rect.width - 8);
  const maxY = Math.max(8, window.innerHeight - rect.height - 8);
  menu.style.left = `${Math.min(clientX, maxX)}px`;
  menu.style.top = `${Math.min(clientY, maxY)}px`;

  const firstBtn = menu.querySelector('button:not(:disabled)');
  if (firstBtn && options.focusFirst) firstBtn.focus();
}

window.addEventListener('click', () => closeContextMenu());
window.addEventListener('blur', () => closeContextMenu());
