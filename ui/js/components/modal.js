/**
 * AEGIS — Gestor de Modales Minimalistas (Estilo Antigravity) con control de foco y pausa de rAF.
 */

import { clear, h, iconSvg } from '../dom.js';
import { bus, store } from '../state.js';

const tr = (es, en) => ((store.config?.ui_prefs?.language || 'es') === 'en' ? en : es);

const _modalStack = [];

export function isModalOpen() {
  return store.modalOpen === true || _modalStack.length > 0;
}

export function getOpenModalCount() {
  return _modalStack.length;
}

function _restoreFocusNoScroll(el) {
  const target = el && el.isConnected && typeof el.focus === 'function' ? el : document.body;
  if (target && typeof target.focus === 'function') {
    if (target === document.body && !target.hasAttribute('tabindex')) {
      target.tabIndex = -1;
    }
    try {
      target.focus({ preventScroll: true });
    } catch {
      target.focus();
    }
  }
}

export function closeModal() {
  const root = document.getElementById('modal-root');
  if (!root || _modalStack.length === 0) {
    if (root && root.firstChild) {
      clear(root);
      store.modalOpen = false;
      bus.emit('ui.modal.changed', { open: false });
    }
    return;
  }
  const top = _modalStack.pop();
  if (top?.backdrop && top.backdrop.parentNode) {
    top.backdrop.remove();
  }
  if (_modalStack.length > 0) {
    const prevTop = _modalStack[_modalStack.length - 1];
    if (prevTop?.backdrop) {
      prevTop.backdrop.removeAttribute('aria-hidden');
      prevTop.backdrop.style.display = 'flex';
    }
    store.modalOpen = true;
    if (typeof top?.onClose === 'function') {
      top.onClose();
    }
    _restoreFocusNoScroll(top?.previousFocus);
    return;
  }

  clear(root);
  store.modalOpen = false;
  bus.emit('ui.modal.changed', { open: false });
  if (typeof top?.onClose === 'function') {
    top.onClose();
  }
  _restoreFocusNoScroll(top?.previousFocus);
}

export function openModal({
  title,
  body,
  footer = [],
  wide = false,
  width = '',
  dialogClass = '',
  backdropClass = '',
  zIndex = null,
  closeOnBackdrop = true,
  allowWindowControls = false,
  stacked = false,
  onClose = null,
}) {
  const root = document.getElementById('modal-root');
  if (!root) return;

  const prevFocus = document.activeElement;
  if (!stacked) {
    // Cerrar pila previa limpia invocando onClose para evitar fugas/promesas colgadas
    while (_modalStack.length > 0) {
      const stale = _modalStack.pop();
      if (stale?.backdrop?.parentNode) stale.backdrop.remove();
      if (typeof stale?.onClose === 'function') {
        try {
          stale.onClose();
        } catch (_) {}
      }
    }
    clear(root);
  } else if (_modalStack.length > 0) {
    const parentTop = _modalStack[_modalStack.length - 1];
    if (parentTop?.backdrop) {
      parentTop.backdrop.setAttribute('aria-hidden', 'true');
      parentTop.backdrop.style.display = 'none';
    }
  }

  const closeBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-ghost btn-icon btn-sm',
      title: tr('Cerrar', 'Close'),
      'aria-label': tr('Cerrar ventana modal', 'Close modal'),
      onClick: () => closeModal(),
    },
    iconSvg('win-close', 12)
  );

  const baseClass = wide ? 'modal-dialog wide' : 'modal-dialog';
  const dialogClasses = [baseClass, 'modal-panel', dialogClass].filter(Boolean).join(' ');
  const dialogStyle = {
    boxSizing: 'border-box',
    ...(width ? { width, maxWidth: '92vw' } : {}),
  };

  const dialog = h(
    'div',
    {
      class: dialogClasses,
      style: dialogStyle,
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': String(title || tr('Diálogo', 'Dialog')),
      onClick: (e) => e.stopPropagation(),
    },
    h(
      'div',
      {
        class: 'modal-header',
        style: { padding: '14px 20px', gap: '12px', alignItems: 'center', boxSizing: 'border-box' },
      },
      h('h3', { class: 'modal-title', style: { minWidth: '0', flex: '1' } }, String(title || '')),
      closeBtn
    ),
    h(
      'div',
      {
        class: 'modal-body',
        style: { padding: '18px 20px', gap: '14px', boxSizing: 'border-box' },
      },
      body
    ),
    footer && footer.length > 0
      ? h(
          'div',
          {
            class: 'modal-footer',
            style: { padding: '14px 20px', gap: '10px', alignItems: 'center', boxSizing: 'border-box' },
          },
          footer
        )
      : null
  );

  const backdropClasses = [
    'modal-backdrop',
    'aegis-modal-backdrop',
    allowWindowControls ? 'allow-window-controls' : '',
    backdropClass,
  ]
    .filter(Boolean)
    .join(' ');
  const parsedZ =
    zIndex !== null && zIndex !== undefined && Number.isFinite(Number(zIndex))
      ? String(Number(zIndex))
      : _modalStack.length > 0
        ? String(9520 + _modalStack.length * 10)
        : null;
  const backdropStyle = {
    padding: '20px',
    boxSizing: 'border-box',
    ...(parsedZ ? { zIndex: parsedZ } : {}),
  };

  const backdrop = h(
    'div',
    {
      class: backdropClasses,
      style: backdropStyle,
      onClick: () => {
        if (closeOnBackdrop !== false) {
          closeModal();
          return;
        }
        dialog.classList.remove('is-modal-nudge');
        void dialog.offsetWidth;
        dialog.classList.add('is-modal-nudge');
        window.setTimeout(() => dialog.classList.remove('is-modal-nudge'), 320);
      },
    },
    dialog
  );

  const wasOpen = _modalStack.length > 0;
  _modalStack.push({ backdrop, dialog, onClose, previousFocus: prevFocus });
  root.appendChild(backdrop);
  store.modalOpen = true;
  if (!wasOpen) {
    bus.emit('ui.modal.changed', { open: true });
  }

  const firstInput = dialog.querySelector('input, select, textarea, button');
  if (firstInput) {
    _restoreFocusNoScroll(firstInput);
  }
}

export function confirmModal({
  title = tr('Confirmar acción', 'Confirm action'),
  message = tr('¿Deseas continuar?', 'Do you want to continue?'),
  confirmLabel = tr('Confirmar', 'Confirm'),
  cancelLabel = tr('Cancelar', 'Cancel'),
  danger = false,
  backdropClass = '',
  zIndex = null,
} = {}) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      closeModal();
      resolve(val);
    };

    const cancelBtn = h(
      'button',
      { type: 'button', class: 'btn', onClick: () => finish(false) },
      cancelLabel
    );
    const confirmBtn = h(
      'button',
      {
        type: 'button',
        class: danger ? 'btn btn-danger' : 'btn btn-primary',
        onClick: () => finish(true),
      },
      confirmLabel
    );

    openModal({
      title,
      backdropClass,
      zIndex,
      stacked: true,
      body: h('p', { style: { margin: '0', lineHeight: '1.55', color: 'var(--text-secondary)' } }, String(message)),
      footer: [cancelBtn, confirmBtn],
      onClose: () => {
        if (!settled) {
          settled = true;
          resolve(false);
        }
      },
    });
  });
}
