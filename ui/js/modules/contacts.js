/**
 * APEX vNext — Base Unificada de Contactos (`friend` vs `business`) + Ficha Cruzada + Vaquita Conectada
 * - Colección única retrocompatible en `store.commandState.contacts` (con migración automática desde
 *   `Desarrollo -> Contactos` y `Finanzas -> Contactos frecuentes`).
 * - Separación estricta:
 *   * `kind: "friend"` (Amistoso / Personal): único origen permitido para Juegos de mesa, Anotadores,
 *     "Prestado a..." en Despensa/Colección y Vaquitas.
 *   * `kind: "business"` (Comercial / Negocio): restaurantes, comercios, servicios, alquileres y proveedores
 *     para sugerencias en gastos/pagos fijos sin contaminar listas de amigos.
 * - Ficha unificada del amigo: saldo pendiente (Me debe / Le debo) con botón Saldar, ítems prestados
 *   (Colección / Bienes / Juegos de mesa) y partidas compartidas + victorias.
 * - Modal `Dividir cuenta (Vaquita)` conectado con Movimientos y `Me deben / Debo` (`contact_id`).
 */

import { clear, h, iconSvg } from '../dom.js';
import { dispatchAction, formatCents, getAppLanguage, store } from '../state.js';
import { callCopyToClipboard } from '../bridge-client.js';
import { closeModal, openModal } from '../components/modal.js';
import { showToast } from '../components/toast.js';
import { lucideIcon } from '../components/capsule-list.js';

const trText = (es, en) => (getAppLanguage() === 'en' ? en : es);

const LEGACY_CONTACTS_LS_KEY = 'apex_contacts_directory_v1';
const LEGACY_MIGRATED_FLAG = 'apex_contacts_unified_migrated_v1';

export const FRIEND_GROUP_PRESETS = Object.freeze([
  'Amigos',
  'Familia',
  'Juegos de mesa',
  'Trabajo / Facultad',
  'Otros',
]);

export const BUSINESS_CATEGORY_PRESETS = Object.freeze([
  'Restaurante / Comida',
  'Comercio / Supermercado',
  'Servicio',
  'Alquiler / Inmobiliaria',
  'Proveedor',
  'Salud',
  'Otros',
]);

const CONTACT_COLORS = Object.freeze([
  '#38BDF8',
  '#8B5CF6',
  '#34D399',
  '#F59E0B',
  '#FB7185',
  '#6366F1',
  '#2DD4BF',
  '#F97316',
]);

let _legacyMigrationTriggered = false;

function safeInt(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

function parseAmountToCents(raw) {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/\$/g, '')
    .replace(/\s+/g, '');
  if (!cleaned) return 0;
  let normalized = cleaned;
  if (cleaned.includes(',') && cleaned.includes('.')) {
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      normalized = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = cleaned.replace(/,/g, '');
    }
  } else if (cleaned.includes(',')) {
    const parts = cleaned.split(',');
    normalized = parts[1] && parts[1].length <= 2 ? cleaned.replace(',', '.') : cleaned.replace(/,/g, '');
  }
  const num = Number(normalized);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.round(num * 100);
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

/**
 * Migra en segundo plano contactos legacy guardados en `localStorage` por el viejo Desarrollo -> Contactos.
 */
export function ensureLegacyContactsMigrated(onDone = null) {
  if (_legacyMigrationTriggered) return;
  _legacyMigrationTriggered = true;
  try {
    if (window.localStorage.getItem(LEGACY_MIGRATED_FLAG) === '1') return;
    const raw = window.localStorage.getItem(LEGACY_CONTACTS_LS_KEY);
    if (!raw) {
      window.localStorage.setItem(LEGACY_MIGRATED_FLAG, '1');
      return;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      window.localStorage.setItem(LEGACY_MIGRATED_FLAG, '1');
      return;
    }
    dispatchAction('contacts.bulk_migrate', { items: parsed }, { recordUndo: false, silent: true })
      .then(() => {
        try {
          window.localStorage.setItem(LEGACY_MIGRATED_FLAG, '1');
        } catch (_) {}
        if (typeof onDone === 'function') onDone();
      })
      .catch(() => {
        _legacyMigrationTriggered = false;
      });
  } catch (_) {}
}

export function getUnifiedContacts() {
  const fromRoot = store.commandState?.contacts;
  if (Array.isArray(fromRoot) && fromRoot.length > 0) {
    return fromRoot.filter((c) => c && typeof c === 'object' && c.name);
  }
  const fromTreasury = store.commandState?.treasury?.contacts;
  if (Array.isArray(fromTreasury) && fromTreasury.length > 0) {
    return fromTreasury
      .filter((c) => c && typeof c === 'object' && c.name)
      .map((c) => ({
        ...c,
        kind: c.kind === 'business' ? 'business' : 'friend',
        category: c.category || c.tag || '',
      }));
  }
  return [];
}

/** Estrictamente solo contactos Amistosos / Personales (`kind === 'friend'`). */
export function getFriendContacts() {
  return getUnifiedContacts()
    .filter((c) => c.kind === 'friend')
    .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
}

/** Estrictamente solo contactos Comerciales / Negocios (`kind === 'business'`). */
export function getBusinessContacts() {
  return getUnifiedContacts()
    .filter((c) => c.kind === 'business')
    .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
}

/**
 * Calcula en vivo la relación cruzada real de un contacto amistoso:
 * (a) Saldos pendientes (`Me debe / Le debo`), (b) Ítems prestados (`Colección / Bienes / Juegos`),
 * (c) Partidas compartidas y victorias (`Juegos de mesa`).
 */
export function computeFriendCrossProfile(contact) {
  if (!contact) {
    return {
      debts: { owedToMeCents: 0, iOweCents: 0, netCents: 0, pending: [] },
      lentItems: [],
      matches: { total: 0, wins: 0, winRatePct: 0, currentStreak: 0, mostPlayed: null, recent: [] },
    };
  }
  const cid = String(contact.id || '');
  const names = new Set(
    [contact.name, contact.nickname]
      .map((s) => String(s || '').trim().toLowerCase())
      .filter(Boolean)
  );
  const matchesPerson = (itemCid, itemName) => {
    if (cid && itemCid && String(itemCid) === cid) return true;
    const nm = String(itemName || '').trim().toLowerCase();
    return Boolean(nm && names.has(nm));
  };

  // (a) Saldos pendientes
  const tr = store.commandState?.treasury || {};
  const allDebts = Array.isArray(tr.shared_debts) ? tr.shared_debts : [];
  const pendingDebts = allDebts.filter(
    (d) => d && d.status !== 'settled' && matchesPerson(d.contact_id, d.person)
  );
  const owedToMeCents = pendingDebts
    .filter((d) => d.direction === 'owed_to_me')
    .reduce((acc, d) => acc + safeInt(d.amount_cents, 0), 0);
  const iOweCents = pendingDebts
    .filter((d) => d.direction === 'i_owe')
    .reduce((acc, d) => acc + safeInt(d.amount_cents, 0), 0);

  // (b) Ítems prestados (Colección / Bienes + Juegos de mesa sin duplicar vinculados)
  const lentItems = [];
  const seenStockIds = new Set();
  const stockItems = Array.isArray(tr.stock_inventory?.items) ? tr.stock_inventory.items : [];
  stockItems.forEach((s) => {
    if (!s || (s.status && s.status !== 'active')) return;
    if (matchesPerson(s.lent_to_contact_id, s.lent_to)) {
      seenStockIds.add(String(s.id));
      lentItems.push({
        source: 'stock',
        id: s.id,
        name: s.name,
        category: s.category || 'Colección',
        lent_at: s.lent_at || '',
        raw: s,
      });
    }
  });
  const bgItems = Array.isArray(store.commandState?.board_games?.items)
    ? store.commandState.board_games.items
    : [];
  bgItems.forEach((g) => {
    if (!g || g.status !== 'lent') return;
    if (g.linked_stock_id && seenStockIds.has(String(g.linked_stock_id))) return;
    if (matchesPerson(g.lent_to_contact_id, g.lent_to)) {
      lentItems.push({
        source: 'boardgame',
        id: g.id,
        name: g.name,
        category: trText('Juegos de mesa', 'Board Games'),
        lent_at: g.lent_at || '',
        raw: g,
      });
    }
  });

  // (c) Partidas compartidas y victorias
  const allMatches = Array.isArray(store.commandState?.board_games?.matches)
    ? store.commandState.board_games.matches
    : [];
  const sharedMatches = [];
  const gameCounts = new Map();
  let wins = 0;
  allMatches.forEach((m) => {
    if (!m || !Array.isArray(m.players)) return;
    const hit = m.players.find((p) => p && matchesPerson(p.contact_id, p.name));
    if (!hit) return;
    const isWin = Boolean(hit.is_winner);
    if (isWin) wins += 1;
    const gName = String(m.game_name || 'Partida');
    gameCounts.set(gName, (gameCounts.get(gName) || 0) + 1);
    sharedMatches.push({
      id: m.id,
      game_name: gName,
      date: m.date || '',
      mode: m.mode || 'manual',
      score: hit.score,
      is_winner: isWin,
      playersCount: m.players.length,
    });
  });
  sharedMatches.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  let currentStreak = 0;
  for (const sm of sharedMatches) {
    if (sm.is_winner) currentStreak += 1;
    else break;
  }
  let mostPlayed = null;
  let maxPlays = 0;
  for (const [gn, cnt] of gameCounts.entries()) {
    if (cnt > maxPlays) {
      maxPlays = cnt;
      mostPlayed = { name: gn, count: cnt };
    }
  }

  return {
    debts: {
      owedToMeCents,
      iOweCents,
      netCents: owedToMeCents - iOweCents,
      pending: pendingDebts,
    },
    lentItems,
    matches: {
      total: sharedMatches.length,
      wins,
      winRatePct: sharedMatches.length > 0 ? Math.round((wins / sharedMatches.length) * 100) : 0,
      currentStreak,
      mostPlayed,
      recent: sharedMatches.slice(0, 12),
    },
  };
}

/**
 * Ficha Unificada del Amigo (`kind === 'friend'`):
 * (a) Saldo pendiente (`Me debe / Le debo`) con botón Saldar,
 * (b) Ítems prestados actualmente desde `Colección / Bienes` y `Juegos de mesa`,
 * (c) Historial de partidas compartidas y victorias en `Juegos de mesa`.
 */
export function openFriendProfileModal(contact, { onChanged = null } = {}) {
  if (!contact) return;

  const buildBody = () => {
    const freshContact = getUnifiedContacts().find((c) => c.id === contact.id) || contact;
    const prof = computeFriendCrossProfile(freshContact);
    const col = freshContact.color || '#38BDF8';
    const net = prof.debts.netCents;
    const netLabel =
      net > 0
        ? `${trText('Te debe', 'Owes you')} ${formatCents(net)}`
        : net < 0
          ? `${trText('Le debés', 'You owe')} ${formatCents(Math.abs(net))}`
          : trText('Sin saldo pendiente', 'All settled');

    const root = h('div', { class: 'ufp-root', 'data-friend-profile-modal': '1', 'data-friend-id': freshContact.id });

    // Cabecera del amigo
    const avatar = h('div', { class: 'ufp-avatar', style: { background: `${col}22`, color: col } }, getInitials(freshContact.name));
    root.appendChild(
      h(
        'div',
        { class: 'ufp-header' },
        avatar,
        h(
          'div',
          { class: 'ufp-identity' },
          h(
            'div',
            { class: 'ufp-name-row' },
            h('strong', { class: 'ufp-name' }, freshContact.name),
            freshContact.nickname ? h('span', { class: 'ufp-nick-pill' }, `"${freshContact.nickname}"`) : null,
            h('span', { class: 'ufp-kind-pill is-friend' }, trText('Amistoso', 'Friend'))
          ),
          h(
            'div',
            { class: 'ufp-meta-line' },
            [
              freshContact.category,
              freshContact.phone ? (store.privacyMode ? '📞 ••••' : freshContact.phone) : '',
              freshContact.alias_or_cbu ? `Alias/CBU: ${store.privacyMode ? '••••' : freshContact.alias_or_cbu}` : '',
              freshContact.birthday ? `🎂 ${freshContact.birthday}` : '',
            ]
              .filter(Boolean)
              .join(' · ') || trText('Contacto personal unificado', 'Unified personal contact')
          )
        ),
        h(
          'div',
          { class: 'ufp-head-actions' },
          h(
            'button',
            {
              type: 'button',
              class: 'vnext-pill-btn',
              onClick: () => {
                closeModal();
                openVaquitaModal({
                  preselectedFriendIds: [freshContact.id],
                  onSaved: () => {
                    if (typeof onChanged === 'function') onChanged();
                  },
                });
              },
            },
            iconSvg('receipt', 14),
            h('span', null, trText('Vaquita', 'Split bill'))
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'vnext-pill-btn',
              onClick: () => {
                closeModal();
                openUnifiedContactModal(freshContact, {
                  onSaved: () => {
                    if (typeof onChanged === 'function') onChanged();
                  },
                });
              },
            },
            lucideIcon('pen-line', 14),
            h('span', null, trText('Editar', 'Edit'))
          )
        )
      )
    );

    // KPIs cruzados rápidos (3 bloques)
    root.appendChild(
      h(
        'div',
        { class: 'ufp-kpi-strip' },
        h(
          'div',
          { class: `ufp-kpi-tile ${net > 0 ? 'is-pos' : net < 0 ? 'is-neg' : ''}`, 'data-friend-profile-balance': '1' },
          h('span', { class: 'ufp-kpi-label' }, trText('Saldo pendiente', 'Pending balance')),
          h('strong', { class: 'ufp-kpi-val vnext-num' }, netLabel)
        ),
        h(
          'div',
          { class: 'ufp-kpi-tile', 'data-friend-profile-lent-count': String(prof.lentItems.length) },
          h('span', { class: 'ufp-kpi-label' }, trText('Ítems prestados', 'Lent items')),
          h('strong', { class: 'ufp-kpi-val vnext-num' }, String(prof.lentItems.length))
        ),
        h(
          'div',
          { class: 'ufp-kpi-tile', 'data-friend-profile-matches-count': String(prof.matches.total) },
          h('span', { class: 'ufp-kpi-label' }, trText('Partidas · Victorias', 'Matches · Wins')),
          h(
            'strong',
            { class: 'ufp-kpi-val vnext-num' },
            `${prof.matches.total} · ${prof.matches.wins} (${prof.matches.winRatePct}%)`
          )
        )
      )
    );

    // (a) Saldo pendiente (Me debe / Le debo) con botón Saldar
    const debtsSec = h('section', { class: 'ufp-section', 'data-friend-section': 'debts' });
    debtsSec.appendChild(
      h(
        'div',
        { class: 'ufp-sec-head' },
        lucideIcon('wallet', 15),
        h('h4', null, trText('Saldo pendiente (Me debe / Le debo)', 'Pending balance (Owed / I owe)'))
      )
    );
    if (prof.debts.pending.length === 0) {
      debtsSec.appendChild(
        h('div', { class: 'ufp-empty' }, trText('Están al día. No hay cuentas ni vaquitas pendientes.', 'All squared up. No pending splits or IOUs.'))
      );
    } else {
      const list = h('div', { class: 'ufp-list' });
      prof.debts.pending.forEach((d) => {
        const isOwedToMe = d.direction === 'owed_to_me';
        const settleBtn = h(
          'button',
          {
            type: 'button',
            class: 'vnext-pill-btn is-accent',
            'data-friend-settle-debt': d.id,
            onClick: async () => {
              settleBtn.disabled = true;
              try {
                await dispatchAction(
                  'treasury.shared_debt.settle',
                  { id: d.id, account_id: d.account_id || undefined },
                  { recordUndo: false }
                );
                showToast(
                  isOwedToMe
                    ? trText(`Cobro saldado con ${freshContact.name}.`, `Payment settled from ${freshContact.name}.`)
                    : trText(`Pago registrado a ${freshContact.name}.`, `Payment settled to ${freshContact.name}.`),
                  'success',
                  2200
                );
                if (typeof onChanged === 'function') onChanged();
                openFriendProfileModal(freshContact, { onChanged });
              } catch (err) {
                showToast(err?.message || trText('No se pudo saldar.', 'Failed to settle.'), 'error');
                settleBtn.disabled = false;
              }
            },
          },
          isOwedToMe ? trText('✓ Cobrado', '✓ Settled') : trText('✓ Pagado', '✓ Paid')
        );
        list.appendChild(
          h(
            'div',
            { class: 'ufp-row' },
            h(
              'div',
              { class: 'ufp-row-main' },
              h('span', { class: `ufp-badge ${isOwedToMe ? 'is-pos' : 'is-neg'}` }, isOwedToMe ? trText('Me debe', 'Owes me') : trText('Le debo', 'I owe')),
              h('strong', null, d.concept || trText('Cuenta compartida', 'Shared bill')),
              h('span', { class: 'ufp-row-sub' }, [d.date, d.business_name].filter(Boolean).join(' · '))
            ),
            h(
              'div',
              { class: 'ufp-row-right' },
              h('span', { class: 'vnext-num ufp-amt' }, formatCents(safeInt(d.amount_cents, 0))),
              settleBtn
            )
          )
        );
      });
      debtsSec.appendChild(list);
    }
    root.appendChild(debtsSec);

    // (b) Ítems prestados
    const lentSec = h('section', { class: 'ufp-section', 'data-friend-section': 'lent' });
    lentSec.appendChild(
      h(
        'div',
        { class: 'ufp-sec-head' },
        lucideIcon('book-open', 15),
        h('h4', null, trText('Ítems prestados (Colección / Bienes / Juegos)', 'Lent items (Collection / Assets / Games)'))
      )
    );
    if (prof.lentItems.length === 0) {
      lentSec.appendChild(
        h('div', { class: 'ufp-empty' }, trText('No tiene ítems ni juegos prestados en este momento.', 'No lent items or board games right now.'))
      );
    } else {
      const list = h('div', { class: 'ufp-list' });
      prof.lentItems.forEach((li) => {
        const retBtn = h(
          'button',
          {
            type: 'button',
            class: 'vnext-pill-btn',
            onClick: async () => {
              retBtn.disabled = true;
              try {
                if (li.source === 'stock') {
                  await dispatchAction(
                    'treasury.stock.save',
                    { id: li.id, name: li.name || undefined, lent_to: null, lent_to_contact_id: null, lent_at: null },
                    { recordUndo: false }
                  );
                } else {
                  await dispatchAction(
                    'boardgames.save',
                    { id: li.id, status: 'in_collection', lent_to: null, lent_to_contact_id: null, lent_at: null },
                    { recordUndo: false }
                  );
                }
                showToast(trText(`"${li.name}" marcado como devuelto.`, `"${li.name}" marked returned.`), 'success', 2000);
                if (typeof onChanged === 'function') onChanged();
                openFriendProfileModal(freshContact, { onChanged });
              } catch (err) {
                showToast(err?.message || trText('Error al actualizar.', 'Update failed.'), 'error');
                retBtn.disabled = false;
              }
            },
          },
          trText('Marcar devuelto', 'Mark returned')
        );
        list.appendChild(
          h(
            'div',
            { class: 'ufp-row' },
            h(
              'div',
              { class: 'ufp-row-main' },
              h('span', { class: 'ufp-badge is-warn' }, li.category),
              h('strong', null, li.name),
              li.lent_at ? h('span', { class: 'ufp-row-sub' }, `${trText('Desde', 'Since')} ${li.lent_at}`) : null
            ),
            retBtn
          )
        );
      });
      lentSec.appendChild(list);
    }
    root.appendChild(lentSec);

    // (c) Historial de partidas compartidas y victorias
    const matchSec = h('section', { class: 'ufp-section', 'data-friend-section': 'matches' });
    matchSec.appendChild(
      h(
        'div',
        { class: 'ufp-sec-head' },
        iconSvg('trophy', 15),
        h('h4', null, trText('Partidas compartidas en Juegos de mesa', 'Shared Board Game Matches')),
        prof.matches.currentStreak > 0
          ? h('span', { class: 'ufp-badge is-pos' }, `🔥 ${trText('Racha', 'Streak')}: ${prof.matches.currentStreak}`)
          : null
      )
    );
    if (prof.matches.recent.length === 0) {
      matchSec.appendChild(
        h('div', { class: 'ufp-empty' }, trText('Todavía no registraron partidas juntos.', 'No shared board game matches logged yet.'))
      );
    } else {
      const list = h('div', { class: 'ufp-list' });
      prof.matches.recent.forEach((m) => {
        list.appendChild(
          h(
            'div',
            { class: 'ufp-row' },
            h(
              'div',
              { class: 'ufp-row-main' },
              h('span', { class: `ufp-badge ${m.is_winner ? 'is-pos' : ''}` }, m.is_winner ? trText('🏆 Ganó', '🏆 Won') : trText('Jugó', 'Played')),
              h('strong', null, m.game_name),
              h('span', { class: 'ufp-row-sub' }, `${m.date} · ${m.mode}`)
            ),
            m.score != null ? h('span', { class: 'vnext-num ufp-amt' }, `${m.score} pts`) : null
          )
        );
      });
      matchSec.appendChild(list);
    }
    root.appendChild(matchSec);

    if (freshContact.notes) {
      root.appendChild(
        h('div', { class: 'ufp-notes-box' }, h('strong', null, `${trText('Notas', 'Notes')}: `), freshContact.notes)
      );
    }
    return root;
  };

  openModal({
    title: `${trText('Ficha de Amigo', 'Friend Profile')} · ${contact.name}`,
    width: '640px',
    body: buildBody(),
    footer: [
      h('button', { type: 'button', class: 'vnext-pill-btn', onClick: () => closeModal() }, trText('Cerrar', 'Close')),
    ],
  });
}

/**
 * Modal limpio para crear o editar un contacto unificado (`Amistoso / Personal` vs `Comercial / Negocio`).
 */
export function openUnifiedContactModal(existing = null, { defaultKind = 'friend', onSaved = null } = {}) {
  const isEdit = Boolean(existing);
  let kind = existing?.kind === 'business' ? 'business' : existing?.kind === 'friend' ? 'friend' : defaultKind === 'business' ? 'business' : 'friend';
  let pickedColor = existing?.color || CONTACT_COLORS[0];

  const nameInp = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '100',
    value: existing?.name || '',
    placeholder: kind === 'business' ? trText('Ej. Pizzería Don Mario / Edesur', 'e.g. Joe’s Pizza / Electric Co.') : trText('Ej. Lucas Martínez', 'e.g. Alex Smith'),
    'data-contact-name-inp': '1',
  });
  const nickInp = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '60',
    value: existing?.nickname || '',
    placeholder: trText('Apodo opcional (ej. Luquitas)', 'Optional nickname'),
  });
  const catInp = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '60',
    value: existing?.category || existing?.tag || '',
    placeholder: kind === 'business' ? trText('Rubro (ej. Restaurante, Alquiler)', 'Category (e.g. Restaurant, Rent)') : trText('Grupo (ej. Amigos, Familia)', 'Group (e.g. Friends, Family)'),
  });
  const phoneInp = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '80',
    value: existing?.phone || existing?.contactInfo || '',
    placeholder: trText('Teléfono, WhatsApp o email', 'Phone, WhatsApp or email'),
  });
  const bdayInp = h('input', {
    type: 'text',
    class: 'input mono',
    maxlength: '16',
    placeholder: trText('DD/MM (ej: 14/08) o YYYY-MM-DD', 'DD/MM (e.g. 14/08) or YYYY-MM-DD'),
    value: existing?.birthday || '',
    'data-contact-birthday-input': '1',
  });
  const aliasInp = h('input', {
    type: 'text',
    class: 'input mono',
    maxlength: '120',
    value: existing?.alias_or_cbu || '',
    placeholder: trText('Alias / CBU / CVU (opcional)', 'Alias / Account # (optional)'),
  });
  const bankInp = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '80',
    value: existing?.bank || '',
    placeholder: trText('Banco o billetera (ej. MercadoPago)', 'Bank or wallet'),
  });
  const addrInp = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '160',
    value: existing?.address || '',
    placeholder: trText('Dirección o sucursal (opcional)', 'Address (optional)'),
  });
  const notesInp = h('textarea', {
    class: 'textarea',
    rows: '2',
    maxlength: '500',
    placeholder: trText('Notas, preferencias o datos útiles…', 'Notes or useful details…'),
  }, existing?.notes || '');

  const dynamicWrap = h('div', { class: 'uc-form-fields' });
  const kindPillWrap = h('div', { class: 'uc-kind-pills', role: 'tablist', 'data-contact-kind-selector': '1' });
  const swatchWrap = h('div', { class: 'uc-swatch-row' });

  const renderSwatches = () => {
    clear(swatchWrap);
    CONTACT_COLORS.forEach((col) => {
      swatchWrap.appendChild(
        h('button', {
          type: 'button',
          class: `uc-swatch${pickedColor === col ? ' is-active' : ''}`,
          style: { background: col },
          'aria-label': col,
          onClick: () => {
            pickedColor = col;
            renderSwatches();
          },
        })
      );
    });
  };

  const renderKindFields = () => {
    clear(kindPillWrap);
    [
      { id: 'friend', label: trText('Amistoso / Personal', 'Friend / Personal'), sub: trText('Juegos, préstamos y vaquitas', 'Games, loans & splits') },
      { id: 'business', label: trText('Comercial / Negocio', 'Business / Vendor'), sub: trText('Gastos, pagos fijos y comercios', 'Expenses, bills & shops') },
    ].forEach((opt) => {
      kindPillWrap.appendChild(
        h(
          'button',
          {
            type: 'button',
            role: 'tab',
            class: `uc-kind-pill${kind === opt.id ? ' is-active' : ''}`,
            'data-contact-kind-opt': opt.id,
            'aria-selected': kind === opt.id ? 'true' : 'false',
            onClick: () => {
              kind = opt.id;
              nameInp.placeholder =
                kind === 'business'
                  ? trText('Ej. Pizzería Don Mario / Edesur', 'e.g. Joe’s Pizza / Electric Co.')
                  : trText('Ej. Lucas Martínez', 'e.g. Alex Smith');
              catInp.placeholder =
                kind === 'business'
                  ? trText('Rubro (ej. Restaurante, Alquiler)', 'Category (e.g. Restaurant, Rent)')
                  : trText('Grupo (ej. Amigos, Familia)', 'Group (e.g. Friends, Family)');
              renderKindFields();
            },
          },
          h('strong', null, opt.label),
          h('span', null, opt.sub)
        )
      );
    });

    clear(dynamicWrap);
    const presets = kind === 'business' ? BUSINESS_CATEGORY_PRESETS : FRIEND_GROUP_PRESETS;
    const catChips = h(
      'div',
      { class: 'uc-preset-chips' },
      ...presets.map((p) =>
        h(
          'button',
          {
            type: 'button',
            class: `uc-chip${catInp.value.trim() === p ? ' is-active' : ''}`,
            onClick: () => {
              catInp.value = p;
              renderKindFields();
            },
          },
          p
        )
      )
    );

    if (kind === 'friend') {
      dynamicWrap.append(
        h(
          'div',
          { class: 'uc-grid-2' },
          h('label', { class: 'uc-field' }, h('span', { class: 'uc-label' }, trText('Nombre *', 'Name *')), nameInp),
          h('label', { class: 'uc-field' }, h('span', { class: 'uc-label' }, trText('Apodo (opcional)', 'Nickname (optional)')), nickInp)
        ),
        h(
          'div',
          { class: 'uc-grid-2' },
          h('label', { class: 'uc-field' }, h('span', { class: 'uc-label' }, trText('Teléfono / Contacto', 'Phone / Contact')), phoneInp),
          h('label', { class: 'uc-field' }, h('span', { class: 'uc-label' }, trText('Cumpleaños (opcional)', 'Birthday (optional)')), bdayInp)
        ),
        h(
          'div',
          { class: 'uc-grid-2' },
          h('label', { class: 'uc-field' }, h('span', { class: 'uc-label' }, trText('Alias / CBU (para vaquitas)', 'Alias / Account # (for splits)')), aliasInp),
          h('label', { class: 'uc-field' }, h('span', { class: 'uc-label' }, trText('Banco / Billetera', 'Bank / Wallet')), bankInp)
        ),
        h('div', { class: 'uc-field' }, h('span', { class: 'uc-label' }, trText('Grupo / Vínculo', 'Group')), catInp, catChips),
        h('label', { class: 'uc-field' }, h('span', { class: 'uc-label' }, trText('Notas', 'Notes')), notesInp)
      );
    } else {
      dynamicWrap.append(
        h(
          'div',
          { class: 'uc-grid-2' },
          h('label', { class: 'uc-field' }, h('span', { class: 'uc-label' }, trText('Nombre del comercio / proveedor *', 'Business / vendor name *')), nameInp),
          h('label', { class: 'uc-field' }, h('span', { class: 'uc-label' }, trText('Rubro / Categoría', 'Category')), catInp)
        ),
        catChips,
        h(
          'div',
          { class: 'uc-grid-2' },
          h('label', { class: 'uc-field' }, h('span', { class: 'uc-label' }, trText('Alias / CBU / CVU', 'Alias / Account #')), aliasInp),
          h('label', { class: 'uc-field' }, h('span', { class: 'uc-label' }, trText('Banco / Billetera', 'Bank / Wallet')), bankInp)
        ),
        h(
          'div',
          { class: 'uc-grid-2' },
          h('label', { class: 'uc-field' }, h('span', { class: 'uc-label' }, trText('Teléfono / Web', 'Phone / Web')), phoneInp),
          h('label', { class: 'uc-field' }, h('span', { class: 'uc-label' }, trText('Dirección', 'Address')), addrInp)
        ),
        h('label', { class: 'uc-field' }, h('span', { class: 'uc-label' }, trText('Notas', 'Notes')), notesInp)
      );
    }
  };

  renderSwatches();
  renderKindFields();

  const submitBtn = h(
    'button',
    {
      type: 'button',
      class: 'vnext-pill-btn is-accent',
      'data-contact-submit': '1',
      onClick: async () => {
        const cleanName = nameInp.value.trim();
        if (!cleanName) {
          showToast(trText('Ingresá el nombre del contacto.', 'Enter the contact name.'), 'error');
          nameInp.focus();
          return;
        }
        submitBtn.disabled = true;
        try {
          const res = await dispatchAction(
            'contacts.save',
            {
              id: isEdit ? existing.id : undefined,
              kind,
              name: cleanName,
              nickname: kind === 'friend' ? nickInp.value.trim() : '',
              category: catInp.value.trim(),
              phone: phoneInp.value.trim(),
              birthday: kind === 'friend' ? bdayInp.value.trim() : '',
              alias_or_cbu: aliasInp.value.trim(),
              bank: bankInp.value.trim(),
              address: kind === 'business' ? addrInp.value.trim() : '',
              notes: notesInp.value.trim(),
              color: pickedColor,
            },
            { recordUndo: false }
          );
          closeModal();
          showToast(
            isEdit ? trText('Contacto actualizado.', 'Contact updated.') : trText('Contacto guardado.', 'Contact saved.'),
            'success',
            2000
          );
          if (typeof onSaved === 'function') onSaved(res?.data?.contact || res?.contact || null);
        } catch (err) {
          showToast(err?.message || trText('No se pudo guardar el contacto.', 'Could not save contact.'), 'error');
        } finally {
          submitBtn.disabled = false;
        }
      },
    },
    isEdit ? trText('Guardar cambios', 'Save changes') : trText('Crear contacto', 'Create contact')
  );

  openModal({
    title: isEdit ? trText('Editar contacto', 'Edit contact') : trText('Nuevo contacto unificado', 'New unified contact'),
    width: '580px',
    body: h(
      'div',
      { class: 'uc-modal-body', 'data-unified-contact-modal': '1' },
      kindPillWrap,
      dynamicWrap,
      h('div', { class: 'uc-color-line' }, h('span', { class: 'uc-label' }, trText('Color identificador', 'Accent color')), swatchWrap)
    ),
    footer: [
      h('button', { type: 'button', class: 'vnext-pill-btn', onClick: () => closeModal() }, trText('Cancelar', 'Cancel')),
      submitBtn,
    ],
  });
}

/**
 * Modal conectado "Dividir cuenta (Vaquita)":
 * - Accesible desde Finanzas (`Me deben / Debo`) Y desde `Juegos de mesa` / cierre de Anotadores.
 * - Solo muestra Contactos Amistosos (`kind === 'friend'`) como participantes + campo rápido de invitado.
 * - Opcionalmente asocia un Contacto Comercial (`kind === 'business'`) como comercio donde se compró.
 * - Soporta división equitativa o montos personalizados, y "Pagué yo todo (me deben)" vs "Pagó otro (debo)".
 */
export function openVaquitaModal({
  defaultConcept = '',
  preselectedFriendIds = [],
  preselectedNames = [],
  onSaved = null,
} = {}) {
  const tr = store.commandState?.treasury || {};
  const accounts = (Array.isArray(tr.accounts) ? tr.accounts : []).filter((a) => a && !a.archived);
  const categories = (Array.isArray(tr.categories) ? tr.categories : []).filter((c) => c && c.kind !== 'income');
  const friends = getFriendContacts();
  const businesses = getBusinessContacts();

  let payerMode = 'me'; // 'me' | 'other'
  let splitMode = 'equal'; // 'equal' | 'custom'
  let selectedAccountId =
    (tr.last_used_account_id && accounts.some((a) => a.id === tr.last_used_account_id)
      ? tr.last_used_account_id
      : accounts[0]?.id) || '';
  let selectedCategory =
    categories.find((c) => c.id === 'leisure')?.id ||
    categories.find((c) => c.id === 'survival')?.id ||
    categories[0]?.id ||
    'leisure';
  let selectedBusinessId = '';
  let selectedPayerFriendId = '';

  // Participantes seleccionados: [{ key, contact_id, name, customAmount }]
  const selectedParticipants = [];
  const preIdSet = new Set((preselectedFriendIds || []).map(String));
  friends.forEach((f) => {
    if (preIdSet.has(String(f.id))) {
      selectedParticipants.push({ key: `f:${f.id}`, contact_id: f.id, name: f.name, customAmount: '' });
    }
  });
  (preselectedNames || []).forEach((nm) => {
    const clean = String(nm || '').trim();
    if (!clean || clean.toLowerCase() === 'yo' || clean.toLowerCase() === 'me') return;
    const match = friends.find(
      (f) => f.name.toLowerCase() === clean.toLowerCase() || (f.nickname && f.nickname.toLowerCase() === clean.toLowerCase())
    );
    if (match) {
      if (!selectedParticipants.some((p) => p.contact_id === match.id)) {
        selectedParticipants.push({ key: `f:${match.id}`, contact_id: match.id, name: match.name, customAmount: '' });
      }
    } else if (!selectedParticipants.some((p) => p.name.toLowerCase() === clean.toLowerCase())) {
      selectedParticipants.push({ key: `g:${clean.toLowerCase()}`, contact_id: null, name: clean, customAmount: '' });
    }
  });

  let myCustomAmount = '';
  let otherPeopleCount = 2;

  const conceptInp = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '120',
    value: defaultConcept || '',
    placeholder: trText('Ej. Pizza noche de juegos, Asado, Delivery…', 'e.g. Game night pizza, Dinner…'),
    'data-vaquita-concept': '1',
  });
  const totalInp = h('input', {
    type: 'text',
    inputmode: 'decimal',
    class: 'input mono',
    placeholder: trText('Total de la cuenta (ej. 32000)', 'Total bill (e.g. 32000)'),
    'data-vaquita-total': '1',
  });
  const guestInp = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '60',
    placeholder: trText('Invitado rápido (si no está en Contactos)…', 'Quick guest name…'),
  });
  const payerFallbackInp = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '60',
    placeholder: trText('O escribí quién pagó…', 'Or type who paid…'),
  });

  const bodyHost = h('div', { class: 'vq-modal-body', 'data-vaquita-modal': '1' });

  const renderBody = () => {
    clear(bodyHost);

    // 1) Toggle quién pagó
    bodyHost.appendChild(
      h(
        'div',
        { class: 'uc-kind-pills' },
        h(
          'button',
          {
            type: 'button',
            class: `uc-kind-pill${payerMode === 'me' ? ' is-active' : ''}`,
            'data-vq-payer': 'me',
            onClick: () => {
              payerMode = 'me';
              renderBody();
            },
          },
          h('strong', null, trText('Pagué yo todo (Me deben)', 'I paid all (Owed to me)')),
          h('span', null, trText('Registra tu parte en Movimientos + cobros en Me deben', 'Logs your share + friends’ IOUs'))
        ),
        h(
          'button',
          {
            type: 'button',
            class: `uc-kind-pill${payerMode === 'other' ? ' is-active' : ''}`,
            'data-vq-payer': 'other',
            onClick: () => {
              payerMode = 'other';
              renderBody();
            },
          },
          h('strong', null, trText('Pagó un amigo (Debo)', 'A friend paid (I owe)')),
          h('span', null, trText('Anota tu parte pendiente en Debo', 'Logs your pending share under I owe'))
        )
      )
    );

    // 2) Concepto y Total
    bodyHost.appendChild(
      h(
        'div',
        { class: 'uc-grid-2' },
        h('label', { class: 'uc-field' }, h('span', { class: 'uc-label' }, trText('Concepto *', 'Concept *')), conceptInp),
        h('label', { class: 'uc-field' }, h('span', { class: 'uc-label' }, trText('Total ($) *', 'Total ($) *')), totalInp)
      )
    );

    // 3) Comercio opcional (estrictamente kind === 'business')
    if (businesses.length > 0) {
      const bizChips = h(
        'div',
        { class: 'uc-preset-chips', 'data-vq-business-chips': '1' },
        h(
          'button',
          {
            type: 'button',
            class: `uc-chip${!selectedBusinessId ? ' is-active' : ''}`,
            onClick: () => {
              selectedBusinessId = '';
              renderBody();
            },
          },
          trText('Sin comercio', 'No vendor')
        ),
        ...businesses.map((b) =>
          h(
            'button',
            {
              type: 'button',
              class: `uc-chip${selectedBusinessId === b.id ? ' is-active' : ''}`,
              'data-vq-biz-id': b.id,
              onClick: () => {
                selectedBusinessId = b.id;
                renderBody();
              },
            },
            b.name
          )
        )
      );
      bodyHost.appendChild(
        h('div', { class: 'uc-field' }, h('span', { class: 'uc-label' }, trText('Comercio / Lugar (opcional · solo Comerciales)', 'Business / Venue (optional · Business contacts)')), bizChips)
      );
    }

    // 4) Participantes (estrictamente kind === 'friend')
    if (payerMode === 'me') {
      const friendChips = h('div', { class: 'vq-friend-chips', 'data-vq-friend-chips': '1' });
      if (friends.length === 0) {
        friendChips.appendChild(
          h('span', { class: 'ufp-empty' }, trText('No tenés contactos amistosos cargados aún. Agregá invitados abajo.', 'No friend contacts yet. Add guests below.'))
        );
      } else {
        friends.forEach((f) => {
          const isSel = selectedParticipants.some((p) => p.contact_id === f.id);
          friendChips.appendChild(
            h(
              'button',
              {
                type: 'button',
                class: `vq-friend-chip${isSel ? ' is-active' : ''}`,
                'data-vq-friend-id': f.id,
                onClick: () => {
                  const idx = selectedParticipants.findIndex((p) => p.contact_id === f.id);
                  if (idx >= 0) selectedParticipants.splice(idx, 1);
                  else selectedParticipants.push({ key: `f:${f.id}`, contact_id: f.id, name: f.name, customAmount: '' });
                  renderBody();
                },
              },
              h('span', { class: 'vq-chip-check' }, isSel ? '✓' : '+'),
              h('span', null, f.nickname ? `${f.name} (${f.nickname})` : f.name)
            )
          );
        });
      }

      // Invitados agregados manualmente
      const guestTags = selectedParticipants.filter((p) => !p.contact_id);
      const addGuest = () => {
        const nm = guestInp.value.trim();
        if (!nm) return;
        if (!selectedParticipants.some((p) => p.name.toLowerCase() === nm.toLowerCase())) {
          selectedParticipants.push({ key: `g:${Date.now()}`, contact_id: null, name: nm, customAmount: '' });
        }
        guestInp.value = '';
        renderBody();
      };

      bodyHost.appendChild(
        h(
          'div',
          { class: 'uc-field' },
          h('span', { class: 'uc-label' }, trText('¿Quiénes participaron? (solo Contactos Amistosos + Vos)', 'Who joined? (Friend contacts only + You)')),
          friendChips,
          guestTags.length > 0
            ? h(
                'div',
                { class: 'uc-preset-chips', style: { marginTop: '4px' } },
                ...guestTags.map((g) =>
                  h(
                    'button',
                    {
                      type: 'button',
                      class: 'uc-chip is-active',
                      onClick: () => {
                        const idx = selectedParticipants.findIndex((x) => x.key === g.key);
                        if (idx >= 0) selectedParticipants.splice(idx, 1);
                        renderBody();
                      },
                    },
                    `${g.name} ×`
                  )
                )
              )
            : null,
          h(
            'div',
            { class: 'vq-guest-row' },
            guestInp,
            h('button', { type: 'button', class: 'vnext-pill-btn', onClick: addGuest }, trText('+ Invitado', '+ Guest'))
          )
        )
      );

      // Modo de división: partes iguales vs montos personalizados
      bodyHost.appendChild(
        h(
          'div',
          { class: 'vq-split-toggle-row' },
          h('span', { class: 'uc-label' }, trText('Reparto:', 'Split:')),
          h(
            'div',
            { class: 'uc-preset-chips' },
            h(
              'button',
              {
                type: 'button',
                class: `uc-chip${splitMode === 'equal' ? ' is-active' : ''}`,
                'data-vq-split-mode': 'equal',
                onClick: () => {
                  splitMode = 'equal';
                  renderBody();
                },
              },
              trText('Partes iguales', 'Equal split')
            ),
            h(
              'button',
              {
                type: 'button',
                class: `uc-chip${splitMode === 'custom' ? ' is-active' : ''}`,
                'data-vq-split-mode': 'custom',
                onClick: () => {
                  splitMode = 'custom';
                  renderBody();
                },
              },
              trText('Montos personalizados', 'Custom amounts')
            )
          )
        )
      );

      if (splitMode === 'custom' && selectedParticipants.length > 0) {
        const customBox = h('div', { class: 'vq-custom-grid' });
        const myInp = h('input', {
          type: 'text',
          inputmode: 'decimal',
          class: 'input mono',
          value: myCustomAmount,
          placeholder: trText('Mi parte ($)', 'My share ($)'),
          onInput: (e) => {
            myCustomAmount = e.target.value;
            updateSummary();
          },
        });
        customBox.appendChild(
          h('div', { class: 'vq-custom-row' }, h('strong', null, trText('Yo (mi gasto)', 'Me (my share)')), myInp)
        );
        selectedParticipants.forEach((p) => {
          const pInp = h('input', {
            type: 'text',
            inputmode: 'decimal',
            class: 'input mono',
            value: p.customAmount,
            placeholder: trText('Monto ($)', 'Amount ($)'),
            onInput: (e) => {
              p.customAmount = e.target.value;
              updateSummary();
            },
          });
          customBox.appendChild(h('div', { class: 'vq-custom-row' }, h('span', null, p.name), pInp));
        });
        bodyHost.appendChild(customBox);
      }
    } else {
      // Pagó un amigo -> elegir amigo pagador + cantidad de personas
      const payerChips = h(
        'div',
        { class: 'vq-friend-chips' },
        ...friends.map((f) =>
          h(
            'button',
            {
              type: 'button',
              class: `vq-friend-chip${selectedPayerFriendId === f.id ? ' is-active' : ''}`,
              onClick: () => {
                selectedPayerFriendId = selectedPayerFriendId === f.id ? '' : f.id;
                renderBody();
              },
            },
            f.name
          )
        )
      );
      const countInp = h('input', {
        type: 'number',
        min: '1',
        max: '30',
        value: String(otherPeopleCount),
        class: 'input mono',
        onInput: (e) => {
          otherPeopleCount = Math.max(1, Math.min(30, parseInt(e.target.value, 10) || 1));
          updateSummary();
        },
      });
      bodyHost.appendChild(
        h(
          'div',
          { class: 'uc-field' },
          h('span', { class: 'uc-label' }, trText('¿Qué amigo pagó?', 'Which friend paid?')),
          friends.length > 0 ? payerChips : null,
          h(
            'div',
            { class: 'uc-grid-2', style: { marginTop: '6px' } },
            h('label', { class: 'uc-field' }, h('span', { class: 'uc-label' }, trText('Otro pagador', 'Other payer')), payerFallbackInp),
            h('label', { class: 'uc-field' }, h('span', { class: 'uc-label' }, trText('Dividir entre (1 = solo mi parte)', 'Split by (1 = my share only)')), countInp)
          )
        )
      );
    }

    // 5) Cuenta y Categoría en píldoras (cero <select> apretados)
    if (accounts.length > 0) {
      bodyHost.appendChild(
        h(
          'div',
          { class: 'uc-field' },
          h('span', { class: 'uc-label' }, trText('Cuenta / Billetera', 'Account / Wallet')),
          h(
            'div',
            { class: 'uc-preset-chips' },
            ...accounts.map((a) =>
              h(
                'button',
                {
                  type: 'button',
                  class: `uc-chip${selectedAccountId === a.id ? ' is-active' : ''}`,
                  onClick: () => {
                    selectedAccountId = a.id;
                    renderBody();
                  },
                },
                a.name || a.id
              )
            )
          )
        )
      );
    }
    if (categories.length > 0) {
      bodyHost.appendChild(
        h(
          'div',
          { class: 'uc-field' },
          h('span', { class: 'uc-label' }, trText('Categoría para tu parte', 'Category for your share')),
          h(
            'div',
            { class: 'uc-preset-chips' },
            ...categories.slice(0, 8).map((c) =>
              h(
                'button',
                {
                  type: 'button',
                  class: `uc-chip${selectedCategory === c.id ? ' is-active' : ''}`,
                  onClick: () => {
                    selectedCategory = c.id;
                    renderBody();
                  },
                },
                c.name || c.id
              )
            )
          )
        )
      );
    }

    bodyHost.appendChild(summaryBox);
    updateSummary();
  };

  const summaryBox = h('div', { class: 'vq-summary-box' });

  const updateSummary = () => {
    const totalCents = parseAmountToCents(totalInp.value);
    if (payerMode === 'other') {
      const friendObj = friends.find((f) => f.id === selectedPayerFriendId);
      const payerName = friendObj?.name || payerFallbackInp.value.trim() || trText('quien pagó', 'payer');
      if (totalCents <= 0) {
        summaryBox.textContent = trText('Ingresá el total y quién pagó para calcular tu parte en "Debo".', 'Enter total and payer to compute your share under "I owe".');
        return;
      }
      const myShare = Math.round(totalCents / Math.max(1, otherPeopleCount));
      summaryBox.textContent = trText(
        `Se anotará en "Debo": ${formatCents(myShare)} a ${payerName} (${otherPeopleCount === 1 ? 'monto directo' : `${formatCents(totalCents)} ÷ ${otherPeopleCount}`}).`,
        `Will log under "I owe": ${formatCents(myShare)} to ${payerName}.`
      );
      return;
    }
    if (selectedParticipants.length === 0) {
      summaryBox.textContent = trText('Seleccioná al menos 1 amigo participante para repartir la cuenta.', 'Pick at least 1 friend to split the bill.');
      return;
    }
    if (splitMode === 'custom') {
      const myC = parseAmountToCents(myCustomAmount);
      const friendsSum = selectedParticipants.reduce((acc, p) => acc + parseAmountToCents(p.customAmount), 0);
      summaryBox.textContent = trText(
        `Reparto personalizado: Tu gasto real = ${formatCents(myC)} · Total a cobrar a ${selectedParticipants.length} amigo(s) en "Me deben" = ${formatCents(friendsSum)}.`,
        `Custom split: Your expense = ${formatCents(myC)} · Total owed by ${selectedParticipants.length} friend(s) = ${formatCents(friendsSum)}.`
      );
      return;
    }
    if (totalCents <= 0) {
      summaryBox.textContent = trText('Ingresá el total pagado para ver cuánto te debe cada amigo.', 'Enter total paid to preview each friend’s share.');
      return;
    }
    const people = selectedParticipants.length + 1;
    const perPerson = Math.round(totalCents / people);
    const ownCents = Math.max(0, totalCents - perPerson * selectedParticipants.length);
    summaryBox.textContent = trText(
      `División en ${people}: Tu gasto real en Movimientos = ${formatCents(ownCents)} · Cada amigo (${selectedParticipants.length}) queda en "Me deben" por ${formatCents(perPerson)}.`,
      `Split ${people} ways: Your expense = ${formatCents(ownCents)} · Each friend (${selectedParticipants.length}) owes ${formatCents(perPerson)}.`
    );
  };

  totalInp.addEventListener('input', updateSummary);
  payerFallbackInp.addEventListener('input', updateSummary);

  renderBody();

  const submitBtn = h(
    'button',
    {
      type: 'button',
      class: 'vnext-pill-btn is-accent',
      'data-vaquita-submit': '1',
      onClick: async () => {
        const concept = conceptInp.value.trim() || trText('Vaquita / Cuenta compartida', 'Shared bill');
        const bizObj = businesses.find((b) => b.id === selectedBusinessId) || null;
        submitBtn.disabled = true;
        try {
          if (payerMode === 'other') {
            const totalCents = parseAmountToCents(totalInp.value);
            const friendObj = friends.find((f) => f.id === selectedPayerFriendId);
            const payerName = friendObj?.name || payerFallbackInp.value.trim();
            const myShare = Math.round(totalCents / Math.max(1, otherPeopleCount));
            if (!payerName || myShare <= 0) {
              showToast(trText('Indicá qué amigo pagó y un monto mayor a 0.', 'Select who paid and enter an amount > 0.'), 'error');
              submitBtn.disabled = false;
              return;
            }
            await dispatchAction(
              'treasury.shared_debt.add',
              {
                split_mode: true,
                paid_by_other: true,
                payer_name: payerName,
                payer_contact_id: friendObj?.id || undefined,
                business_contact_id: bizObj?.id || undefined,
                business_name: bizObj?.name || undefined,
                own_share_cents: myShare,
                concept,
                category: selectedCategory,
                account_id: selectedAccountId || undefined,
              },
              { recordUndo: false }
            );
            closeModal();
            showToast(trText(`Vaquita guardada en "Debo": ${formatCents(myShare)} a ${payerName}.`, `Saved under "I owe": ${formatCents(myShare)} to ${payerName}.`), 'success', 2600);
            if (typeof onSaved === 'function') onSaved();
            return;
          }

          if (selectedParticipants.length === 0) {
            showToast(trText('Elegí al menos un amigo participante.', 'Select at least one friend.'), 'error');
            submitBtn.disabled = false;
            return;
          }

          let ownCents = 0;
          let participantsPayload = [];
          if (splitMode === 'custom') {
            ownCents = parseAmountToCents(myCustomAmount);
            participantsPayload = selectedParticipants
              .map((p) => ({
                person: p.name,
                contact_id: p.contact_id || undefined,
                amount_cents: parseAmountToCents(p.customAmount),
              }))
              .filter((p) => p.amount_cents > 0);
            if (participantsPayload.length === 0) {
              showToast(trText('Ingresá al menos un monto mayor a 0 para tus amigos.', 'Enter at least one friend amount > 0.'), 'error');
              submitBtn.disabled = false;
              return;
            }
          } else {
            const totalCents = parseAmountToCents(totalInp.value);
            if (totalCents <= 0) {
              showToast(trText('Ingresá un total mayor a 0.', 'Enter a total > 0.'), 'error');
              submitBtn.disabled = false;
              return;
            }
            const people = selectedParticipants.length + 1;
            const perPerson = Math.round(totalCents / people);
            ownCents = Math.max(0, totalCents - perPerson * selectedParticipants.length);
            participantsPayload = selectedParticipants.map((p) => ({
              person: p.name,
              contact_id: p.contact_id || undefined,
              amount_cents: perPerson,
            }));
          }

          await dispatchAction(
            'treasury.shared_debt.add',
            {
              split_mode: true,
              concept,
              own_share_cents: ownCents,
              category: selectedCategory,
              account_id: selectedAccountId || undefined,
              business_contact_id: bizObj?.id || undefined,
              business_name: bizObj?.name || undefined,
              participants: participantsPayload,
            },
            { recordUndo: false }
          );
          closeModal();
          showToast(
            trText(
              `Vaquita registrada: tu parte ${formatCents(ownCents)} en Movimientos y ${participantsPayload.length} saldo(s) en "Me deben".`,
              `Split saved: ${formatCents(ownCents)} logged and ${participantsPayload.length} friend balance(s) created.`
            ),
            'success',
            2800
          );
          if (typeof onSaved === 'function') onSaved();
        } catch (err) {
          showToast(err?.message || trText('No se pudo guardar la vaquita.', 'Could not save split bill.'), 'error');
        } finally {
          submitBtn.disabled = false;
        }
      },
    },
    trText('Confirmar Vaquita', 'Confirm Split')
  );

  openModal({
    title: trText('Dividir cuenta (Vaquita)', 'Split bill (Vaquita)'),
    width: '620px',
    body: bodyHost,
    footer: [
      h('button', { type: 'button', class: 'vnext-pill-btn', onClick: () => closeModal() }, trText('Cancelar', 'Cancel')),
      submitBtn,
    ],
  });
}

/**
 * Vista completa de Contactos Unificados (usada por `Desarrollo -> Contactos`).
 * Separa claramente Amistosos / Personales vs Comerciales / Negocios y abre Ficha Cruzada al tocar un amigo.
 */
export function renderUnifiedContactsModule(container, tabParams = {}) {
  void tabParams;
  clear(container);

  let activeKind = 'all'; // 'all' | 'friend' | 'business'
  let searchQuery = '';

  const stage = h('div', { class: 'editorial-scroll view-scroll' });
  const shell = h('div', { class: 'editorial-container wide uc-directory-shell', 'data-contacts-view': '1', 'data-unified-contacts': '1' });

  const repaint = () => {
    clear(shell);
    const allContacts = getUnifiedContacts();
    const friends = allContacts.filter((c) => c.kind === 'friend');
    const businesses = allContacts.filter((c) => c.kind === 'business');

    // Próximos cumpleaños (solo amistosos)
    const upcomingBdays = friends
      .map((c) => ({ c, days: daysUntilBirthday(c.birthday) }))
      .filter((x) => x.days !== null && x.days >= 0 && x.days <= 30)
      .sort((a, b) => a.days - b.days);

    // Cabecera limpia Apex vNext
    const hero = h(
      'section',
      { class: 'uc-hero-card' },
      h(
        'div',
        { class: 'uc-hero-left' },
        h('div', { class: 'uc-hero-icon' }, iconSvg('users', 22)),
        h(
          'div',
          null,
          h('h1', { class: 'uc-hero-title' }, trText('Contactos Unificados', 'Unified Contacts')),
          h(
            'p',
            { class: 'uc-hero-sub' },
            trText(
              'Amigos y familia conectados a Juegos de mesa, Préstamos y Vaquitas; Comercios y servicios separados para Finanzas.',
              'Friends connected to Board Games, Loans & Splits; Businesses separated for Finance.'
            )
          )
        )
      ),
      h(
        'div',
        { class: 'uc-hero-actions' },
        h(
          'button',
          {
            type: 'button',
            class: 'vnext-pill-btn',
            'data-contacts-vaquita-btn': '1',
            onClick: () => openVaquitaModal({ onSaved: () => repaint() }),
          },
          iconSvg('receipt', 14),
          h('span', null, trText('Dividir cuenta (Vaquita)', 'Split bill'))
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'vnext-pill-btn is-accent',
            'data-contacts-add-btn': '1',
            onClick: () =>
              openUnifiedContactModal(null, {
                defaultKind: activeKind === 'business' ? 'business' : 'friend',
                onSaved: () => repaint(),
              }),
          },
          lucideIcon('plus', 14),
          h('span', null, trText('Nuevo contacto', 'New contact'))
        )
      )
    );
    shell.appendChild(hero);

    // Sub-barra de filtros por tipo + búsqueda
    const searchInp = h('input', {
      type: 'search',
      class: 'input uc-search-inp',
      value: searchQuery,
      placeholder: trText('Buscar por nombre, apodo, rubro o alias…', 'Search by name, nickname, category or alias…'),
      onInput: (e) => {
        searchQuery = e.target.value;
        repaint();
      },
    });

    shell.appendChild(
      h(
        'div',
        { class: 'uc-toolbar' },
        h(
          'div',
          { class: 'uc-filter-pills', role: 'tablist', 'data-contacts-kind-tabs': '1' },
          ...[
            { id: 'all', label: trText('Todos', 'All'), count: allContacts.length },
            { id: 'friend', label: trText('Amistosos / Personal', 'Friends / Personal'), count: friends.length },
            { id: 'business', label: trText('Comerciales / Negocios', 'Business / Vendors'), count: businesses.length },
          ].map((t) =>
            h(
              'button',
              {
                type: 'button',
                role: 'tab',
                class: `uc-filter-pill${activeKind === t.id ? ' is-active' : ''}`,
                'data-contacts-kind-tab': t.id,
                'aria-selected': activeKind === t.id ? 'true' : 'false',
                onClick: () => {
                  activeKind = t.id;
                  repaint();
                },
              },
              h('span', null, t.label),
              h('span', { class: 'uc-pill-count vnext-num' }, String(t.count))
            )
          )
        ),
        searchInp
      )
    );

    if (upcomingBdays.length > 0 && activeKind !== 'business') {
      shell.appendChild(
        h(
          'div',
          { class: 'uc-bday-banner' },
          h('span', null, '🎂'),
          h(
            'span',
            null,
            `${trText('Próximos cumpleaños', 'Upcoming birthdays')}: `,
            upcomingBdays
              .map((x) => `${x.c.name} (${x.days === 0 ? trText('Hoy', 'Today') : trText(`en ${x.days}d`, `in ${x.days}d`)})`)
              .join(' · ')
          )
        )
      );
    }

    const q = searchQuery.trim().toLowerCase();
    const filtered = allContacts.filter((c) => {
      if (activeKind !== 'all' && c.kind !== activeKind) return false;
      if (!q) return true;
      const hay = `${c.name || ''} ${c.nickname || ''} ${c.category || ''} ${c.alias_or_cbu || ''} ${c.phone || ''} ${c.notes || ''}`.toLowerCase();
      return hay.includes(q);
    });

    if (filtered.length === 0) {
      shell.appendChild(
        h(
          'div',
          { class: 'uc-empty-card' },
          h('strong', null, trText('Sin contactos en esta vista', 'No contacts in this view')),
          h(
            'p',
            null,
            activeKind === 'business'
              ? trText('Agregá restaurantes, alquileres o proveedores para sugerirlos en tus gastos de Finanzas.', 'Add shops, landlords or vendors for Finance suggestions.')
              : trText('Agregá amigos o familia para usarlos en Juegos de mesa, Anotadores, Préstamos y Vaquitas.', 'Add friends or family for Board Games, Scorers, Loans & Splits.')
          )
        )
      );
      return;
    }

    const grid = h('div', { class: 'uc-cards-grid', 'data-contacts-cards-grid': '1' });
    filtered.forEach((c) => {
      const isFriend = c.kind === 'friend';
      const prof = isFriend ? computeFriendCrossProfile(c) : null;
      const col = c.color || '#38BDF8';
      const net = prof ? prof.debts.netCents : 0;

      const card = h(
        'article',
        {
          class: `uc-contact-card${isFriend ? ' is-friend-clickable' : ''}`,
          'data-contact-card-id': c.id,
          'data-contact-kind': c.kind,
          onClick: isFriend ? () => openFriendProfileModal(c, { onChanged: () => repaint() }) : undefined,
        },
        h(
          'div',
          { class: 'uc-card-head' },
          h('div', { class: 'uc-avatar', style: { background: `${col}22`, color: col } }, getInitials(c.name)),
          h(
            'div',
            { class: 'uc-card-title-wrap' },
            h(
              'div',
              { class: 'uc-card-name-row' },
              h('strong', { class: 'uc-card-name' }, c.name),
              c.nickname ? h('span', { class: 'uc-card-nick' }, `"${c.nickname}"`) : null
            ),
            h(
              'div',
              { class: 'uc-card-badges' },
              h(
                'span',
                { class: `ufp-kind-pill ${isFriend ? 'is-friend' : 'is-business'}` },
                isFriend ? trText('Amistoso', 'Friend') : trText('Comercial', 'Business')
              ),
              c.category ? h('span', { class: 'uc-cat-badge' }, c.category) : null
            )
          ),
          h(
            'div',
            {
              class: 'uc-card-actions',
              onClick: (e) => e.stopPropagation(),
            },
            h(
              'button',
              {
                type: 'button',
                class: 'uc-icon-btn',
                title: trText('Editar', 'Edit'),
                onClick: () => openUnifiedContactModal(c, { onSaved: () => repaint() }),
              },
              lucideIcon('pen-line', 14)
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'uc-icon-btn is-danger',
                title: trText('Eliminar', 'Delete'),
                onClick: async () => {
                  try {
                    await dispatchAction('contacts.delete', { id: c.id }, { recordUndo: false });
                    showToast(trText(`Contacto "${c.name}" eliminado.`, `Contact "${c.name}" removed.`), 'info', 1800);
                    repaint();
                  } catch (err) {
                    showToast(err?.message || trText('Error al eliminar.', 'Delete failed.'), 'error');
                  }
                },
              },
              lucideIcon('trash-2', 14)
            )
          )
        ),
        // Metadatos rápidos (con enmascarado de Privacidad + copiado seguro con limpieza a 45s)
        h(
          'div',
          { class: 'uc-card-meta' },
          c.phone
            ? h(
                'button',
                {
                  type: 'button',
                  class: 'uc-meta-copy-chip',
                  title: trText('Copiar teléfono (limpieza en 45s)', 'Copy phone (auto-clears in 45s)'),
                  onClick: async (e) => {
                    e.stopPropagation();
                    try {
                      await callCopyToClipboard(c.phone, true);
                      showToast(trText('✓ Teléfono copiado (se limpiará en 45s).', '✓ Phone copied (auto-clears in 45s).'), 'success', 2000);
                    } catch (_) {}
                  },
                },
                `📞 ${store.privacyMode ? '••••' : c.phone}`
              )
            : null,
          c.alias_or_cbu
            ? h(
                'button',
                {
                  type: 'button',
                  class: 'uc-meta-copy-chip mono',
                  title: trText('Copiar alias/CBU (limpieza en 45s)', 'Copy alias/CBU (auto-clears in 45s)'),
                  onClick: async (e) => {
                    e.stopPropagation();
                    try {
                      await callCopyToClipboard(c.alias_or_cbu, true);
                      showToast(trText('✓ Alias/CBU copiado (se limpiará en 45s).', '✓ Alias copied (auto-clears in 45s).'), 'success', 2000);
                    } catch (_) {}
                  },
                },
                `💳 ${store.privacyMode ? '••••' : c.alias_or_cbu}`
              )
            : null,
          c.address && !isFriend ? h('span', null, `📍 ${c.address}`) : null,
          c.birthday && isFriend ? h('span', null, `🎂 ${c.birthday}`) : null
        ),
        // Resumen cruzado en vivo para Amistosos
        isFriend && prof
          ? h(
              'div',
              { class: 'uc-cross-pills' },
              net !== 0
                ? h(
                    'span',
                    { class: `ufp-badge ${net > 0 ? 'is-pos' : 'is-neg'}` },
                    net > 0
                      ? `${trText('Me debe', 'Owes')} ${formatCents(net)}`
                      : `${trText('Le debo', 'I owe')} ${formatCents(Math.abs(net))}`
                  )
                : h('span', { class: 'ufp-badge' }, trText('Al día', 'Settled')),
              prof.lentItems.length > 0
                ? h('span', { class: 'ufp-badge is-warn' }, `${prof.lentItems.length} ${trText('prestado(s)', 'lent')}`)
                : null,
              prof.matches.total > 0
                ? h('span', { class: 'ufp-badge' }, `🎲 ${prof.matches.total} ${trText('partidas', 'matches')} · ${prof.matches.wins} 🏆`)
                : null,
              h('span', { class: 'uc-open-hint' }, trText('Ver ficha →', 'Open profile →'))
            )
          : null
      );
      grid.appendChild(card);
    });
    shell.appendChild(grid);
  };

  ensureLegacyContactsMigrated(() => repaint());
  repaint();
  stage.appendChild(shell);
  container.appendChild(stage);
}
