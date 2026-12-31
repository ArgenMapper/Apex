/**
 * Apex Safe Custom Select Popover (100% DOM, Zero Native OS Popup HWNDs).
 *
 * Eliminates the Windows Qt6WebEngineCore.dll (Chromium 140 / FramelessWindowHint)
 * 0xc0000005 access-violation crash triggered by native HTML <select> OS popup windows,
 * while giving every dropdown in Apex a sleek theme-matched popover menu.
 * - Zero innerHTML, zero backdrop-filter, full keyboard & theme support.
 */

import { clear, h } from '../dom.js';

let _installed = false;
let _openMenu = null;
let _openSelect = null;
let _activeIdx = -1;
let _items = [];

export function closeSafeSelectMenu({ restoreFocus = false } = {}) {
  const prevSelect = _openSelect;
  if (_openMenu && _openMenu.parentNode) {
    _openMenu.parentNode.removeChild(_openMenu);
  }
  if (prevSelect) {
    prevSelect.removeAttribute('aria-expanded');
    prevSelect.classList.remove('is-safe-select-open');
  }
  _openMenu = null;
  _openSelect = null;
  _activeIdx = -1;
  _items = [];
  if (restoreFocus && prevSelect && prevSelect.isConnected) {
    try {
      prevSelect.focus({ preventScroll: true });
    } catch (_) {}
  }
}

function positionMenu(menuEl, selectEl) {
  const rect = selectEl.getBoundingClientRect();
  const vw = window.innerWidth || 1280;
  const vh = window.innerHeight || 720;
  const minW = Math.max(160, Math.round(rect.width));
  const maxW = Math.min(420, vw - 24);
  menuEl.style.minWidth = `${Math.min(minW, maxW)}px`;
  menuEl.style.maxWidth = `${maxW}px`;

  // Measure after attach
  const menuRect = menuEl.getBoundingClientRect();
  const spaceBelow = vh - rect.bottom - 12;
  const spaceAbove = rect.top - 12;
  const naturalH = Math.min(280, menuRect.height || 220);

  let top;
  let maxH;
  if (spaceBelow >= Math.min(naturalH, 160) || spaceBelow >= spaceAbove) {
    top = rect.bottom + 5;
    maxH = Math.max(110, Math.min(280, spaceBelow));
  } else {
    maxH = Math.max(110, Math.min(280, spaceAbove));
    top = Math.max(10, rect.top - Math.min(naturalH, maxH) - 5);
  }

  let left = rect.left;
  const actualW = Math.max(menuRect.width, minW);
  if (left + actualW > vw - 12) {
    left = Math.max(12, vw - actualW - 12);
  }

  menuEl.style.left = `${Math.round(left)}px`;
  menuEl.style.top = `${Math.round(top)}px`;
  menuEl.style.maxHeight = `${Math.round(maxH)}px`;
}

function setHighlight(idx) {
  if (!_items.length) return;
  const clamped = ((idx % _items.length) + _items.length) % _items.length;
  _activeIdx = clamped;
  _items.forEach((entry, i) => {
    entry.btn.classList.toggle('is-highlighted', i === clamped);
  });
  try {
    _items[clamped].btn.scrollIntoView({ block: 'nearest' });
  } catch (_) {}
}

function commitSelection(selectEl, optionEl) {
  if (!selectEl || !optionEl || optionEl.disabled) return;
  const prevVal = selectEl.value;
  optionEl.selected = true;
  selectEl.value = optionEl.value;
  closeSafeSelectMenu({ restoreFocus: true });
  if (selectEl.value !== prevVal) {
    selectEl.dispatchEvent(new Event('input', { bubbles: true }));
    selectEl.dispatchEvent(new Event('change', { bubbles: true }));
  }
}

export function openSafeSelectMenu(selectEl) {
  if (!selectEl || selectEl.disabled || selectEl.multiple || Number(selectEl.size || 0) > 1) return;
  if (_openSelect === selectEl && _openMenu) {
    closeSafeSelectMenu({ restoreFocus: true });
    return;
  }
  closeSafeSelectMenu();

  const menuEl = h('div', {
    class: 'apex-safe-select-menu',
    role: 'listbox',
    'data-apex-safe-select-menu': '1',
    tabindex: '-1',
  });

  const selectableEntries = [];
  const appendOption = (opt) => {
    if (!opt || opt.hidden) return;
    const isSelected = Boolean(opt.selected || opt.value === selectEl.value);
    const isDisabled = Boolean(opt.disabled || opt.parentElement?.disabled);
    const btn = h(
      'button',
      {
        type: 'button',
        role: 'option',
        class: `apex-safe-select-opt${isSelected ? ' is-selected' : ''}${isDisabled ? ' is-disabled' : ''}`,
        'aria-selected': isSelected ? 'true' : 'false',
        disabled: isDisabled ? true : undefined,
        onMouseDown: (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
        },
        onClick: (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          commitSelection(selectEl, opt);
        },
      },
      h('span', { class: 'apex-safe-select-opt-text' }, opt.textContent || opt.label || ''),
      isSelected ? h('span', { class: 'apex-safe-select-opt-check', 'aria-hidden': 'true' }, '✓') : null
    );
    menuEl.appendChild(btn);
    if (!isDisabled) {
      const idx = selectableEntries.length;
      btn.addEventListener('mouseenter', () => setHighlight(idx), { passive: true });
      selectableEntries.push({ btn, opt });
    }
  };

  for (const child of Array.from(selectEl.children)) {
    if (child.tagName === 'OPTGROUP') {
      if (child.label) {
        menuEl.appendChild(h('div', { class: 'apex-safe-select-group' }, child.label));
      }
      for (const opt of Array.from(child.children)) {
        if (opt.tagName === 'OPTION') appendOption(opt);
      }
    } else if (child.tagName === 'OPTION') {
      appendOption(child);
    }
  }

  if (selectableEntries.length === 0) {
    clear(menuEl);
    return;
  }

  document.body.appendChild(menuEl);
  _openMenu = menuEl;
  _openSelect = selectEl;
  _items = selectableEntries;
  selectEl.setAttribute('aria-expanded', 'true');
  selectEl.classList.add('is-safe-select-open');

  positionMenu(menuEl, selectEl);
  const selectedIdx = selectableEntries.findIndex((e) => e.opt.selected || e.opt.value === selectEl.value);
  setHighlight(selectedIdx >= 0 ? selectedIdx : 0);
}

export function installSafeSelectEngine() {
  if (_installed) return;
  _installed = true;

  const interceptSelectPointer = (ev, shouldOpen) => {
    const target = ev.target;
    if (_openMenu && target instanceof Node && _openMenu.contains(target)) {
      return;
    }
    const sel = target instanceof Element ? target.closest('select') : null;
    if (sel && !sel.disabled && !sel.multiple && Number(sel.size || 0) <= 1) {
      ev.preventDefault();
      ev.stopPropagation();
      ev.stopImmediatePropagation();
      if (shouldOpen) {
        try {
          sel.focus({ preventScroll: true });
        } catch (_) {}
        openSafeSelectMenu(sel);
      }
      return;
    }
    if (shouldOpen && _openMenu) {
      closeSafeSelectMenu();
    }
  };

  // Capture-phase pointerdown + mousedown + click completely block Chromium's native Win32 <select> popup HWND
  document.addEventListener('pointerdown', (ev) => interceptSelectPointer(ev, true), true);
  document.addEventListener('mousedown', (ev) => interceptSelectPointer(ev, false), true);
  document.addEventListener('mouseup', (ev) => interceptSelectPointer(ev, false), true);
  document.addEventListener('click', (ev) => interceptSelectPointer(ev, false), true);

  // Keyboard navigation without spawning native Chromium dropdown
  document.addEventListener(
    'keydown',
    (ev) => {
      if (_openMenu && _openSelect) {
        if (ev.key === 'Escape') {
          ev.preventDefault();
          ev.stopPropagation();
          closeSafeSelectMenu({ restoreFocus: true });
          return;
        }
        if (ev.key === 'ArrowDown') {
          ev.preventDefault();
          ev.stopPropagation();
          setHighlight(_activeIdx + 1);
          return;
        }
        if (ev.key === 'ArrowUp') {
          ev.preventDefault();
          ev.stopPropagation();
          setHighlight(_activeIdx - 1);
          return;
        }
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          ev.stopPropagation();
          const chosen = _items[_activeIdx];
          if (chosen) commitSelection(_openSelect, chosen.opt);
          return;
        }
        if (ev.key === 'Tab') {
          closeSafeSelectMenu();
          return;
        }
      }

      const active = document.activeElement;
      if (
        active &&
        active.tagName === 'SELECT' &&
        !active.disabled &&
        !active.multiple &&
        Number(active.size || 0) <= 1 &&
        (ev.key === ' ' || ev.key === 'Enter' || ev.key === 'ArrowDown' || ev.key === 'ArrowUp')
      ) {
        ev.preventDefault();
        ev.stopPropagation();
        openSafeSelectMenu(active);
      }
    },
    true
  );

  window.addEventListener('resize', () => closeSafeSelectMenu(), { passive: true });
  window.addEventListener('blur', () => closeSafeSelectMenu(), { passive: true });
  document.addEventListener(
    'scroll',
    (ev) => {
      if (_openMenu && ev.target instanceof Node && _openMenu.contains(ev.target)) return;
      if (_openMenu) closeSafeSelectMenu();
    },
    true
  );
}
