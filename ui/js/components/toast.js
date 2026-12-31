/**
 * AEGIS — Notificaciones Toast minimalistas (DOM puro) con soporte Undoable (5s).
 */

import { h, iconSvg } from '../dom.js';

let _defaultUndoHandler = null;

export function setToastUndoHandler(fn) {
  _defaultUndoHandler = typeof fn === 'function' ? fn : null;
}

/**
 * Muestra un toast temporal en esquina inferior derecha.
 * @param {string} message
 * @param {'info'|'success'|'error'} kind
 * @param {number|{durationMs?:number, undoable?:boolean, undoLabel?:string, onUndo?:Function}} options
 */
export function showToast(message, kind = 'info', options = 3200) {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const opts = typeof options === 'number' ? { durationMs: options } : options || {};
  const undoable = Boolean(opts.undoable);
  const hasCustomAction = Boolean(opts.actionLabel && typeof opts.onAction === 'function');
  const durationMs =
    typeof opts.durationMs === 'number' ? opts.durationMs : undoable || hasCustomAction ? 6000 : 3200;
  const undoFn = typeof opts.onUndo === 'function' ? opts.onUndo : _defaultUndoHandler;

  const dismiss = () => {
    if (item.isConnected) item.remove();
  };

  let actionBtn = null;
  if (hasCustomAction) {
    actionBtn = h(
      'button',
      {
        type: 'button',
        class: 'toast-undo-btn',
        'data-toast-action-btn': '1',
        onClick: async () => {
          actionBtn.disabled = true;
          try {
            await opts.onAction();
          } finally {
            dismiss();
          }
        },
      },
      String(opts.actionLabel)
    );
  }

  let undoBtn = null;
  if (undoable && undoFn) {
    undoBtn = h(
      'button',
      {
        type: 'button',
        class: 'toast-undo-btn',
        onClick: async () => {
          undoBtn.disabled = true;
          dismiss();
          try {
            const ok = await undoFn();
            if (ok !== false) {
              showToast('Acción deshecha.', 'info', 2200);
            }
          } catch (_err) {
            showToast('No se pudo deshacer la acción.', 'error', 2800);
          }
        },
      },
      opts.undoLabel || '↺ Deshacer'
    );
  }

  const dot = h('span', { class: `toast-dot ${kind}` });
  const closeBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-ghost btn-icon btn-sm',
      'aria-label': 'Cerrar aviso',
      onClick: dismiss,
    },
    iconSvg('win-close', 10)
  );

  const item = h(
    'div',
    { class: `toast-item ${kind}`, role: 'status' },
    dot,
    h('span', { class: 'toast-msg' }, String(message || '')),
    actionBtn,
    undoBtn,
    closeBtn
  );

  container.appendChild(item);
  if (durationMs > 0) {
    window.setTimeout(dismiss, Math.max(1200, durationMs));
  }
}
