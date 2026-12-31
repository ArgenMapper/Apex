/**
 * APEX vNext — Panel Deslizante Global de Contactos (Drawer Maestro-Detalle)
 * - Se abre suavemente desde el borde derecho (GPU transform, sin backdrop-filter sobre scroll).
 * - Accesible desde cabecera global, bloque Contactos Frecuentes del Hub, Finanzas y Juegos de Mesa.
 * - Incluye vista de ficha cruzada inline con chips clicables:
 *   saldo de Vaquita, préstamos activos (juegos/bienes), cumpleaños próximo, historial de partidas
 *   y copia segura de CBU/Alias.
 */

import { clear, h, iconSvg } from '../dom.js';
import { formatCents, getAppLanguage, store } from '../state.js';
import { callCopyToClipboard } from '../bridge-client.js';
import { showToast } from './toast.js';
import { lucideIcon } from './capsule-list.js';
import {
  computeFriendCrossProfile,
  ensureLegacyContactsMigrated,
  getUnifiedContacts,
  openFriendProfileModal,
  openUnifiedContactModal,
  openVaquitaModal,
} from '../modules/contacts.js';

const trText = (es, en) => (getAppLanguage() === 'en' ? en : es);

let _activeDrawerRoot = null;
let _escHandler = null;

function safeInt(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

function getInitials(name) {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'C';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
}

function daysUntilBirthday(rawDate) {
  if (!rawDate || typeof rawDate !== 'string') return null;
  const s = rawDate.trim();
  let month = 0;
  let day = 0;
  const mDm = s.match(/^(\d{1,2})\/(\d{1,2})(?:\/\d{2,4})?$/);
  const mIso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (mDm) {
    day = Number(mDm[1]);
    month = Number(mDm[2]);
  } else if (mIso) {
    month = Number(mIso[2]);
    day = Number(mIso[3]);
  } else {
    return null;
  }
  if (!Number.isFinite(month) || !Number.isFinite(day) || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const now = new Date();
  const todayMid = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let next = new Date(now.getFullYear(), month - 1, day);
  if (next < todayMid) next = new Date(now.getFullYear() + 1, month - 1, day);
  return Math.round((next - todayMid) / 86400000);
}

export function closeContactsDrawer() {
  if (_escHandler) {
    document.removeEventListener('keydown', _escHandler, true);
    _escHandler = null;
  }
  if (!_activeDrawerRoot) return;
  const root = _activeDrawerRoot;
  _activeDrawerRoot = null;
  const reduced =
    document.body?.classList?.contains('anim-reduced') ||
    document.documentElement?.getAttribute('data-motion') === 'off';
  if (reduced) {
    root.remove();
    return;
  }
  root.classList.remove('is-open');
  window.setTimeout(() => {
    if (root.isConnected) root.remove();
  }, 240);
}

export function openContactsDrawer({ focusContactId = null, onChanged = null } = {}) {
  if (_activeDrawerRoot && _activeDrawerRoot.isConnected) {
    if (!focusContactId) {
      closeContactsDrawer();
      return;
    }
    _activeDrawerRoot.remove();
    _activeDrawerRoot = null;
  }

  ensureLegacyContactsMigrated(() => {
    if (_activeDrawerRoot && _activeDrawerRoot.isConnected) renderDrawerBody();
  });

  let filterKind = 'all'; // 'all' | 'friend' | 'business'
  let searchQuery = '';
  let selectedContactId = focusContactId || null;

  const bodyHost = h('div', { class: 'contacts-drawer-body' });
  const titleEl = h('h3', { class: 'contacts-drawer-title' }, trText('Contactos', 'Contacts'));
  const countPill = h('span', { class: 'contacts-drawer-count vnext-num' }, '0');
  const backBtn = h(
    'button',
    {
      type: 'button',
      class: 'contacts-drawer-back-btn',
      'aria-label': trText('Volver a la lista', 'Back to list'),
      onClick: () => {
        selectedContactId = null;
        renderDrawerBody();
      },
    },
    lucideIcon('chevron-left', 15),
    h('span', null, trText('Lista', 'List'))
  );

  const notifyChanged = () => {
    renderDrawerBody();
    if (typeof onChanged === 'function') onChanged();
  };

  const renderDetailView = (contact) => {
    const privacy = Boolean(store.privacyMode);
    const fmt = (cents) => (privacy ? '••••' : formatCents(cents));
    const isFriend = contact.kind === 'friend';
    const profile = isFriend ? computeFriendCrossProfile(contact) : null;
    const net = safeInt(profile?.debts?.netCents, 0);
    const pendingDebts = Array.isArray(profile?.debts?.pending) ? profile.debts.pending : [];
    const lentItems = Array.isArray(profile?.lentItems) ? profile.lentItems : [];
    const matches = profile?.matches || { total: 0, wins: 0, winRatePct: 0, recent: [] };
    const bdayDays = daysUntilBirthday(contact.birthday);
    const cbu = String(contact.alias_or_cbu || '').trim();

    backBtn.hidden = false;
    titleEl.textContent = contact.name || trText('Ficha', 'Profile');
    countPill.hidden = true;

    const vaquitaChip = h(
      'button',
      {
        type: 'button',
        class: `cd-cross-chip ${net > 0 ? 'is-positive' : net < 0 ? 'is-negative' : 'is-neutral'}`,
        'data-cd-chip': 'vaquita',
        onClick: () => openVaquitaModal({ preselectedContactIds: [contact.id], onSaved: notifyChanged }),
      },
      h('span', { class: 'cd-chip-kicker' }, trText('VAQUITA', 'SPLIT BILL')),
      h(
        'strong',
        { class: 'vnext-num' },
        net > 0
          ? `+${fmt(net)}`
          : net < 0
            ? `-${fmt(Math.abs(net))}`
            : trText('Al día', 'Settled')
      ),
      h(
        'span',
        { class: 'cd-chip-sub' },
        net > 0
          ? trText('Te debe · + Vaquita', 'Owes you · + Split')
          : net < 0
            ? trText('Le debés · + Vaquita', 'You owe · + Split')
            : trText('Dividir cuenta →', 'Split bill →')
      )
    );

    const loansChip = h(
      'button',
      {
        type: 'button',
        class: `cd-cross-chip ${lentItems.length > 0 ? 'is-accent' : 'is-neutral'}`,
        'data-cd-chip': 'loans',
        onClick: () => {
          closeContactsDrawer();
          if (lentItems.some((it) => it.source === 'boardgame')) {
            window.__aegisNavigateToApp?.('entertainment', 'entertainment-boardgames');
          } else {
            window.__aegisNavigateToApp?.('finance', 'stock');
          }
        },
      },
      h('span', { class: 'cd-chip-kicker' }, trText('PRÉSTAMOS', 'LENT ITEMS')),
      h('strong', { class: 'vnext-num' }, String(lentItems.length)),
      h(
        'span',
        { class: 'cd-chip-sub' },
        lentItems.length > 0
          ? lentItems[0].name
          : trText('Sin ítems prestados', 'No lent items')
      )
    );

    const birthdayChip = h(
      'button',
      {
        type: 'button',
        class: `cd-cross-chip ${bdayDays !== null && bdayDays <= 14 ? 'is-accent' : 'is-neutral'}`,
        'data-cd-chip': 'birthday',
        onClick: () => {
          closeContactsDrawer();
          void import('../modules/unified-calendar.js').then((m) =>
            m.openUnifiedCalendarModal({ context: 'hub' })
          );
        },
      },
      h('span', { class: 'cd-chip-kicker' }, trText('CUMPLEAÑOS', 'BIRTHDAY')),
      h(
        'strong',
        { class: 'vnext-num' },
        bdayDays === null
          ? '—'
          : bdayDays === 0
            ? trText('¡Hoy!', 'Today!')
            : trText(`En ${bdayDays}d`, `In ${bdayDays}d`)
      ),
      h('span', { class: 'cd-chip-sub' }, contact.birthday || trText('Sin fecha cargada', 'No date set'))
    );

    const matchesChip = h(
      'button',
      {
        type: 'button',
        class: `cd-cross-chip ${matches.total > 0 ? 'is-accent' : 'is-neutral'}`,
        'data-cd-chip': 'matches',
        onClick: () => {
          closeContactsDrawer();
          window.__aegisNavigateToApp?.('entertainment', 'entertainment-boardgames');
        },
      },
      h('span', { class: 'cd-chip-kicker' }, trText('PARTIDAS', 'MATCHES')),
      h('strong', { class: 'vnext-num' }, `${matches.total}`),
      h(
        'span',
        { class: 'cd-chip-sub vnext-num' },
        matches.total > 0
          ? `${matches.wins} ${trText('victorias', 'wins')} (${matches.winRatePct}%)`
          : trText('Juegos de mesa →', 'Board games →')
      )
    );

    const cbuBox = cbu
      ? h(
          'div',
          { class: 'cd-cbu-card', 'data-cd-cbu-box': '1' },
          h(
            'div',
            { class: 'cd-cbu-meta' },
            h('span', { class: 'cd-chip-kicker' }, contact.bank ? `CBU / ALIAS · ${contact.bank}` : 'CBU / ALIAS'),
            h('strong', { class: 'cd-cbu-val vnext-num' }, privacy ? '••••••••••••' : cbu)
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'vnext-pill-btn',
              'data-cd-copy-cbu': '1',
              onClick: async () => {
                try {
                  await callCopyToClipboard(cbu);
                  showToast(trText('CBU/Alias copiado al portapapeles.', 'CBU/Alias copied to clipboard.'), 'success', 1700);
                } catch {
                  showToast(trText('No se pudo copiar el CBU/Alias.', 'Could not copy CBU/Alias.'), 'error', 1800);
                }
              },
            },
            trText('Copiar', 'Copy')
          )
        )
      : null;

    const detailWrap = h(
      'div',
      { class: 'cd-detail-wrap', 'data-contacts-drawer-detail': contact.id },
      h(
        'div',
        { class: 'cd-detail-hero' },
        h(
          'span',
          {
            class: 'cd-detail-avatar',
            style: { '--avatar-tint': contact.color || contact.avatar_color || '#8B5CF6' },
          },
          getInitials(contact.name)
        ),
        h(
          'div',
          { class: 'cd-detail-id' },
          h('strong', { class: 'cd-detail-name' }, contact.name || trText('Contacto', 'Contact')),
          h(
            'span',
            { class: 'cd-detail-sub' },
            isFriend
              ? contact.group || contact.tag || trText('Contacto amistoso', 'Friend contact')
              : contact.category || trText('Comercio / Proveedor', 'Business / Vendor')
          )
        )
      ),
      h(
        'div',
        { class: 'cd-detail-actions' },
        h(
          'button',
          {
            type: 'button',
            class: 'vnext-pill-btn is-accent',
            onClick: () =>
              openUnifiedContactModal(contact, { defaultKind: contact.kind || 'friend', onSaved: notifyChanged }),
          },
          lucideIcon('pen-line', 13),
          h('span', null, trText('Editar', 'Edit'))
        ),
        isFriend
          ? h(
              'button',
              {
                type: 'button',
                class: 'vnext-pill-btn',
                onClick: () => openFriendProfileModal(contact, { onChanged: notifyChanged }),
              },
              trText('Ficha completa / Saldar', 'Full profile / Settle')
            )
          : null
      ),
      cbuBox,
      isFriend ? h('div', { class: 'cd-cross-grid' }, vaquitaChip, loansChip, birthdayChip, matchesChip) : null,
      pendingDebts.length > 0
        ? h(
            'div',
            { class: 'cd-sublist' },
            h('span', { class: 'cd-sublist-title' }, trText('Saldos pendientes', 'Pending balances')),
            ...pendingDebts.slice(0, 4).map((d) =>
              h(
                'div',
                { class: 'cd-sublist-row' },
                h('span', null, d.concept || trText('Vaquita', 'Split')),
                h(
                  'strong',
                  { class: `vnext-num ${d.direction === 'owed_to_me' ? 'is-positive' : 'is-negative'}` },
                  `${d.direction === 'owed_to_me' ? '+' : '-'}${fmt(d.amount_cents)}`
                )
              )
            )
          )
        : null,
      lentItems.length > 0
        ? h(
            'div',
            { class: 'cd-sublist' },
            h('span', { class: 'cd-sublist-title' }, trText('Ítems prestados', 'Lent items')),
            ...lentItems.slice(0, 4).map((it) =>
              h(
                'div',
                { class: 'cd-sublist-row' },
                h('span', null, it.name),
                h('span', { class: 'cd-sublist-muted' }, it.category)
              )
            )
          )
        : null,
      matches.recent.length > 0
        ? h(
            'div',
            { class: 'cd-sublist' },
            h('span', { class: 'cd-sublist-title' }, trText('Últimas partidas', 'Recent matches')),
            ...matches.recent.slice(0, 4).map((m) =>
              h(
                'div',
                { class: 'cd-sublist-row' },
                h('span', null, `${m.game_name}${m.date ? ` · ${m.date}` : ''}`),
                h('span', { class: m.is_winner ? 'cd-win-pill' : 'cd-sublist-muted' }, m.is_winner ? trText('Ganó', 'Won') : trText('Jugó', 'Played'))
              )
            )
          )
        : null,
      contact.notes
        ? h(
            'div',
            { class: 'cd-notes-box' },
            h('span', { class: 'cd-sublist-title' }, trText('Notas', 'Notes')),
            h('p', null, contact.notes)
          )
        : null
    );

    bodyHost.appendChild(detailWrap);
  };

  const renderListView = () => {
    backBtn.hidden = true;
    titleEl.textContent = trText('Contactos', 'Contacts');
    countPill.hidden = false;

    const listHost = h('div', { class: 'contacts-drawer-list' });
    const renderItems = () => {
      clear(listHost);
      const privacy = Boolean(store.privacyMode);
      const fmt = (cents) => (privacy ? '••••' : formatCents(cents));
      const all = getUnifiedContacts();
      const q = searchQuery.trim().toLowerCase();

      const filtered = all.filter((c) => {
        if (filterKind !== 'all' && c.kind !== filterKind) return false;
        if (!q) return true;
        const hay = `${c.name || ''} ${c.group || ''} ${c.tag || ''} ${c.category || ''} ${c.phone || ''} ${c.email || ''} ${c.alias_or_cbu || ''}`.toLowerCase();
        return hay.includes(q);
      });

      const enriched = filtered.map((c) => {
        const profile = c.kind === 'friend' ? computeFriendCrossProfile(c) : null;
        return { contact: c, profile };
      });

      enriched.sort((a, b) => {
        const absA = Math.abs(safeInt(a.profile?.debts?.netCents, 0));
        const absB = Math.abs(safeInt(b.profile?.debts?.netCents, 0));
        if (absA !== absB) return absB - absA;
        return String(a.contact.name || '').localeCompare(String(b.contact.name || ''));
      });

      countPill.textContent = String(enriched.length);

      if (enriched.length === 0) {
        listHost.appendChild(
          h(
            'div',
            { class: 'contacts-drawer-empty' },
            iconSvg('users', 26),
            h('strong', null, trText('Sin contactos para mostrar', 'No contacts to display')),
            h(
              'span',
              null,
              q
                ? trText('Probá con otro término de búsqueda.', 'Try another search term.')
                : trText('Agregá amigos o comercios para dividir cuentas (Vaquita) y seguir préstamos.', 'Add friends or businesses to split bills and track balances.')
            )
          )
        );
        return;
      }

      for (const { contact, profile } of enriched) {
        const net = safeInt(profile?.debts?.netCents, 0);
        const loanCount = Number(profile?.lentItems?.length || 0);
        const isFriend = contact.kind === 'friend';

        let statusText = trText('Al día', 'Settled');
        let statusTone = 'is-neutral';
        if (isFriend && net > 0) {
          statusText = `+${fmt(net)}`;
          statusTone = 'is-positive';
        } else if (isFriend && net < 0) {
          statusText = `-${fmt(Math.abs(net))}`;
          statusTone = 'is-negative';
        } else if (loanCount > 0) {
          statusText = `${loanCount} ${loanCount === 1 ? trText('prestado', 'lent') : trText('prestados', 'lent')}`;
          statusTone = 'is-accent';
        } else if (!isFriend) {
          statusText = contact.category || trText('Comercio', 'Business');
        }

        const subLine = isFriend
          ? net > 0
            ? trText('Te debe en Vaquita', 'Owes you')
            : net < 0
              ? trText('Le debés en Vaquita', 'You owe')
              : contact.group || contact.tag || trText('Amigo', 'Friend')
          : contact.phone || contact.alias_or_cbu || trText('Comercio / Proveedor', 'Business / Vendor');

        listHost.appendChild(
          h(
            'button',
            {
              type: 'button',
              class: 'contacts-drawer-row',
              'data-drawer-contact-id': contact.id,
              onClick: () => {
                selectedContactId = contact.id;
                renderDrawerBody();
              },
            },
            h(
              'span',
              {
                class: 'contacts-drawer-avatar',
                style: { '--avatar-tint': contact.color || contact.avatar_color || '#8B5CF6' },
              },
              getInitials(contact.name)
            ),
            h(
              'div',
              { class: 'contacts-drawer-meta' },
              h('strong', { class: 'contacts-drawer-name' }, contact.name || trText('Contacto', 'Contact')),
              h('span', { class: 'contacts-drawer-sub' }, subLine)
            ),
            h('span', { class: `contacts-drawer-status vnext-num ${statusTone}` }, statusText)
          )
        );
      }
    };

    const searchInput = h('input', {
      type: 'search',
      class: 'contacts-drawer-search',
      value: searchQuery,
      placeholder: trText('Buscar nombre, grupo, CBU o comercio…', 'Search name, group, alias, or vendor…'),
      'aria-label': trText('Buscar contactos', 'Search contacts'),
      onInput: (ev) => {
        searchQuery = String(ev.target.value || '');
        renderItems();
      },
    });

    const filterBtns = [
      { id: 'all', label: trText('Todos', 'All') },
      { id: 'friend', label: trText('Amigos', 'Friends') },
      { id: 'business', label: trText('Comercios', 'Businesses') },
    ];

    const filterBar = h(
      'div',
      { class: 'contacts-drawer-filters', role: 'tablist' },
      ...filterBtns.map((f) =>
        h(
          'button',
          {
            type: 'button',
            role: 'tab',
            class: `contacts-drawer-filter-btn${filterKind === f.id ? ' is-active' : ''}`,
            'aria-selected': filterKind === f.id ? 'true' : 'false',
            onClick: (ev) => {
              filterKind = f.id;
              filterBar.querySelectorAll('.contacts-drawer-filter-btn').forEach((b) => {
                const act = b === ev.currentTarget;
                b.classList.toggle('is-active', act);
                b.setAttribute('aria-selected', act ? 'true' : 'false');
              });
              renderItems();
            },
          },
          f.label
        )
      )
    );

    renderItems();
    bodyHost.append(
      h(
        'div',
        { class: 'contacts-drawer-actions' },
        h(
          'button',
          {
            type: 'button',
            class: 'vnext-pill-btn is-accent',
            onClick: () => openUnifiedContactModal(null, { defaultKind: 'friend', onSaved: notifyChanged }),
          },
          lucideIcon('plus', 13),
          h('span', null, trText('Nuevo contacto', 'New contact'))
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'vnext-pill-btn',
            onClick: () => openVaquitaModal({ onSaved: notifyChanged }),
          },
          iconSvg('users', 13),
          h('span', null, trText('Vaquita', 'Split bill'))
        )
      ),
      h('div', { class: 'contacts-drawer-search-wrap' }, lucideIcon('search', 14), searchInput),
      filterBar,
      listHost
    );
  };

  const renderDrawerBody = () => {
    clear(bodyHost);
    if (selectedContactId) {
      const found = getUnifiedContacts().find((c) => c && c.id === selectedContactId);
      if (found) {
        renderDetailView(found);
        return;
      }
      selectedContactId = null;
    }
    renderListView();
  };

  const panel = h(
    'aside',
    {
      class: 'contacts-drawer-panel',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': trText('Panel de Contactos', 'Contacts Panel'),
      onClick: (ev) => ev.stopPropagation(),
    },
    h(
      'header',
      { class: 'contacts-drawer-head' },
      h('div', { class: 'contacts-drawer-title-row' }, backBtn, titleEl, countPill),
      h(
        'button',
        {
          type: 'button',
          class: 'contacts-drawer-close',
          'aria-label': trText('Cerrar panel de contactos', 'Close contacts panel'),
          onClick: () => closeContactsDrawer(),
        },
        lucideIcon('x', 16)
      )
    ),
    bodyHost
  );

  const root = h(
    'div',
    {
      class: 'contacts-drawer-backdrop',
      'data-contacts-drawer': '1',
      onClick: () => closeContactsDrawer(),
    },
    panel
  );

  renderDrawerBody();
  document.body.appendChild(root);
  _activeDrawerRoot = root;

  _escHandler = (ev) => {
    if (ev.key === 'Escape') {
      ev.stopPropagation();
      closeContactsDrawer();
    }
  };
  document.addEventListener('keydown', _escHandler, true);

  window.requestAnimationFrame(() => {
    if (root.isConnected) root.classList.add('is-open');
  });

  return root;
}
