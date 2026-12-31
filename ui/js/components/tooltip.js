/**
 * AEGIS — Tooltip minimalista de previsualización (WikiLinks, EU5 Advances e indicadores).
 */

import { clear, h } from '../dom.js';

export function hideTooltip() {
  const root = document.getElementById('tooltip-root');
  if (root && root.firstChild) {
    clear(root);
  }
}

export function moveTooltip(clientX, clientY) {
  const root = document.getElementById('tooltip-root');
  const tip = root?.firstElementChild;
  if (!tip) return;
  const rect = tip.getBoundingClientRect();
  let left = clientX + 12;
  let top = clientY + 14;
  if (left + rect.width > window.innerWidth - 8) {
    left = Math.max(8, clientX - rect.width - 10);
  }
  if (top + rect.height > window.innerHeight - 8) {
    top = Math.max(8, clientY - rect.height - 10);
  }
  tip.style.left = `${left}px`;
  tip.style.top = `${top}px`;
}

export function showTooltip(arg1, arg2, arg3) {
  const root = document.getElementById('tooltip-root');
  if (!root) return;

  let clientX;
  let clientY;
  let contentNode;

  if (typeof arg1 === 'number' && typeof arg2 === 'number') {
    clientX = arg1;
    clientY = arg2;
    contentNode = arg3;
  } else {
    contentNode = arg1;
    clientX = arg2;
    clientY = arg3;
  }

  if (!contentNode) return;

  clear(root);
  const tip = h('div', { class: 'ag-tooltip' }, contentNode);
  root.appendChild(tip);
  moveTooltip(clientX, clientY);
}
