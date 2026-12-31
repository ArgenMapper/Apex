/**
 * APEX vNext — Módulo Exclusivo de Juegos de Mesa (`board_games`)
 * - 100% separado de Videojuegos digitales y Películas/Series.
 * - Formulario nativo "Nuevo Juego de Mesa" (sin campos de películas/series).
 * - 3 sub-vistas limpias:
 *   1. Mi Colección + filtro rápido "Noche de juegos" ("Somos X personas · Tenemos Y min") -> Enviar compatibles a la Ruleta (spin-wheel).
 *   2. Historial de Partidas + modal ágil "+ Partida" (5 seg) + estadísticas contextuales (más jugado, ranking/racha por amigo, costo por partida).
 *   3. Anotador en 1 clic: Puntos (Genérico), Truco (SVG fósforos en cajitas de 5, Malas/Buenas A 15 | A 30), Generala (2-6 jugadores, grilla completa 11 categorías).
 * - Cierre conectado: "Finalizar y guardar partida" -> guarda en Historial y ofrece "Abrir Vaquita" con los mismos amigos.
 * - Cero innerHTML, cero clip-path, cero bordes duros 1px, cero <select> apretados, 100% offline.
 */

import { clear, h, iconSvg } from '../dom.js';
import { dispatchAction, formatCents, getAppLanguage, store } from '../state.js';
import { closeModal, openModal } from '../components/modal.js';
import { showToast } from '../components/toast.js';
import { lucideIcon } from '../components/capsule-list.js';
import { getFriendContacts, openFriendProfileModal, openVaquitaModal } from './contacts.js';
import { openContactsDrawer } from '../components/contacts-drawer.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const trText = (es, en) => (getAppLanguage() === 'en' ? en : es);

const STATUS_META = Object.freeze({
  in_collection: { label: 'En colección', labelEn: 'In collection', tone: 'is-blue' },
  unplayed: { label: 'Sin estrenar', labelEn: 'Unplayed', tone: 'is-purple' },
  active: { label: 'Jugado / Activo', labelEn: 'Played / Active', tone: 'is-green' },
  wishlist: { label: 'Lista de deseos', labelEn: 'Wishlist', tone: 'is-muted' },
  lent: { label: 'Prestado', labelEn: 'Lent out', tone: 'is-warn' },
});

const COMPLEXITY_OPTS = Object.freeze(['Ligero', 'Medio-Ligero', 'Medio', 'Medio-Pesado', 'Pesado']);
const MECHANIC_PRESETS = Object.freeze([
  'Estrategia',
  'Party / Social',
  'Cooperativo',
  'Cartas',
  'Eurogame',
  'Deducción',
  'Rol / Aventura',
  'Abstracto',
]);

const GENERALA_ROWS = Object.freeze([
  { id: '1', label: '1 (Uno)', type: 'num', face: 1 },
  { id: '2', label: '2 (Dos)', type: 'num', face: 2 },
  { id: '3', label: '3 (Tres)', type: 'num', face: 3 },
  { id: '4', label: '4 (Cuatro)', type: 'num', face: 4 },
  { id: '5', label: '5 (Cinco)', type: 'num', face: 5 },
  { id: '6', label: '6 (Seis)', type: 'num', face: 6 },
  { id: 'escalera', label: 'Escalera', type: 'combo', armada: 20, servida: 25 },
  { id: 'full', label: 'Full', type: 'combo', armada: 30, servida: 35 },
  { id: 'poker', label: 'Poker', type: 'combo', armada: 40, servida: 45 },
  { id: 'generala', label: 'Generala', type: 'combo', armada: 50, servida: 55 },
  { id: 'doble_generala', label: 'Doble Generala', type: 'combo', armada: 100, servida: 105 },
]);

// Estado persistente en sesión para la vista y los 3 anotadores (no se pierde al cambiar de pestaña)
let _activeSubTab = 'collection'; // 'collection' | 'matches' | 'scorer'
let _activeScorerMode = 'points'; // 'points' | 'truco' | 'generala'
let _statusFilter = 'all';
let _searchQuery = '';
let _nightPeople = null; // number | null
let _nightMinutes = null; // number | null
let _nightOnlyAvailable = true;

const _pointsState = {
  gameId: '',
  gameName: 'Partida libre',
  winCondition: 'highest', // 'highest' | 'lowest'
  players: [
    { id: 'me', contact_id: null, name: 'Yo', score: 0 },
    { id: 'p2', contact_id: null, name: 'Jugador 2', score: 0 },
  ],
  rounds: [], // [{ id, playerId, playerName, delta }]
  lastSavedMatch: null,
};

const _trucoState = {
  target: 30, // 15 | 30
  teamA: { name: 'Nosotros', contact_id: null, score: 0 },
  teamB: { name: 'Ellos', contact_id: null, score: 0 },
  history: [], // [{ side: 'A'|'B', delta: +1|-1 }]
  lastSavedMatch: null,
};

const _generalaState = {
  players: [
    { id: 'gp1', contact_id: null, name: 'Yo', cells: {} },
    { id: 'gp2', contact_id: null, name: 'Jugador 2', cells: {} },
  ],
  lastSavedMatch: null,
};

function todayIso() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getBoardGames() {
  const raw = store.commandState?.board_games?.items;
  return Array.isArray(raw) ? raw.filter((g) => g && typeof g === 'object') : [];
}

function getMatches() {
  const raw = store.commandState?.board_games?.matches;
  return Array.isArray(raw) ? raw.filter((m) => m && typeof m === 'object') : [];
}

function getGamePaidPrice(game) {
  if (!game) return null;
  if (game.linked_stock_id) {
    const stockItems = store.commandState?.treasury?.stock_inventory?.items || [];
    const linked = stockItems.find((s) => s && s.id === game.linked_stock_id);
    if (linked && Number(linked.total_cost) > 0) return Number(linked.total_cost);
  }
  if (game.paid_price != null && Number(game.paid_price) > 0) return Number(game.paid_price);
  return null;
}

function formatMoney(amount) {
  const n = Number(amount);
  if (!Number.isFinite(n) || n < 0) return '$0';
  return formatCents(Math.round(n * 100));
}

function svgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== null && v !== undefined) el.setAttribute(k, String(v));
  }
  return el;
}

/**
 * Dibuja en SVG limpio una cajita de 5 fósforos trazo por trazo:
 * 1: izq vertical, 2: sup horizontal, 3: der vertical, 4: inf horizontal, 5: diagonal.
 */
function buildSingleMatchBoxSvg(count) {
  const n = Math.max(0, Math.min(5, count));
  const svg = svgEl('svg', {
    viewBox: '0 0 46 46',
    width: '44',
    height: '44',
    class: 'truco-box-svg',
    'data-truco-box-count': String(n),
    'aria-label': `${n} de 5`,
  });

  // Guía tenue de cajita vacía
  svg.appendChild(
    svgEl('rect', {
      x: '8',
      y: '8',
      width: '30',
      height: '30',
      rx: '3',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-opacity': '0.09',
      'stroke-width': '1.5',
      'stroke-dasharray': '3 3',
    })
  );

  const drawMatch = (x1, y1, x2, y2, headAtStart = true) => {
    const g = svgEl('g', { class: 'truco-matchstick' });
    g.appendChild(
      svgEl('line', {
        x1,
        y1,
        x2,
        y2,
        stroke: '#E7C58B',
        'stroke-width': '3.4',
        'stroke-linecap': 'round',
      })
    );
    const hx = headAtStart ? x1 : x2;
    const hy = headAtStart ? y1 : y2;
    g.appendChild(
      svgEl('circle', {
        cx: hx,
        cy: hy,
        r: '3.2',
        fill: '#EF4444',
      })
    );
    g.appendChild(
      svgEl('circle', {
        cx: hx - 0.8,
        cy: hy - 0.8,
        r: '1.0',
        fill: '#FCA5A5',
      })
    );
    svg.appendChild(g);
  };

  if (n >= 1) drawMatch(9, 10, 9, 36, true); // Izquierda
  if (n >= 2) drawMatch(11, 9, 35, 9, false); // Arriba
  if (n >= 3) drawMatch(37, 10, 37, 36, false); // Derecha
  if (n >= 4) drawMatch(35, 37, 11, 37, true); // Abajo
  if (n >= 5) drawMatch(12, 34, 34, 12, false); // Diagonal

  return svg;
}

function buildTrucoColumnVisual(score, target) {
  const s = Math.max(0, Math.min(target, score));
  const wrap = h('div', { class: 'truco-matches-col', 'data-truco-visual': '1' });

  const renderHalf = (label, halfPts, toneClass) => {
    const boxes = h('div', { class: 'truco-boxes-row' });
    for (let i = 0; i < 3; i++) {
      const boxPts = Math.max(0, Math.min(5, halfPts - i * 5));
      boxes.appendChild(buildSingleMatchBoxSvg(boxPts));
    }
    return h(
      'div',
      { class: `truco-half ${toneClass}` },
      h('span', { class: 'truco-half-label' }, label),
      boxes
    );
  };

  if (target === 30) {
    const malas = Math.min(15, s);
    const buenas = Math.max(0, s - 15);
    wrap.appendChild(renderHalf(`${trText('Malas', 'First 15')} (${malas}/15)`, malas, 'is-malas'));
    wrap.appendChild(h('div', { class: 'truco-divider' }));
    wrap.appendChild(renderHalf(`${trText('Buenas', 'Final 15')} (${buenas}/15)`, buenas, 'is-buenas'));
  } else {
    wrap.appendChild(renderHalf(`${trText('Puntos', 'Points')} (${s}/15)`, s, 'is-buenas'));
  }
  return wrap;
}

/**
 * Formulario propio y nativo "Nuevo Juego de Mesa" (sin ningún campo de películas/series).
 */
export function openBoardGameModal(existing = null, { onSaved = null } = {}) {
  const isEdit = Boolean(existing);
  const friends = getFriendContacts();
  const tr = store.commandState?.treasury || {};
  const accounts = (Array.isArray(tr.accounts) ? tr.accounts : []).filter((a) => a && !a.archived);

  let status = existing?.status || 'in_collection';
  let complexity = existing?.complexity || 'Medio';
  let rating = Number(existing?.rating || 0);
  let lentContactId = existing?.lent_to_contact_id || '';
  let boxImageData = existing?.box_image || '';
  let linkFinance = Boolean(existing?.linked_stock_id);
  let registerExpense = false;
  let expenseAccId = tr.last_used_account_id || accounts[0]?.id || '';

  const nameInp = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '120',
    value: existing?.name || '',
    placeholder: trText('Ej. Catan, Azul, Codenames, Dixit…', 'e.g. Catan, Azul, Codenames, Wingspan…'),
    'data-bg-form-name': '1',
  });
  const minPInp = h('input', {
    type: 'number',
    min: '1',
    max: '50',
    class: 'input mono',
    value: String(existing?.min_players ?? 2),
    'data-bg-form-min-players': '1',
  });
  const maxPInp = h('input', {
    type: 'number',
    min: '1',
    max: '50',
    class: 'input mono',
    value: String(existing?.max_players ?? 4),
    'data-bg-form-max-players': '1',
  });
  const durInp = h('input', {
    type: 'number',
    min: '5',
    max: '1440',
    class: 'input mono',
    value: String(existing?.duration_min ?? 45),
    'data-bg-form-duration': '1',
  });
  const mechInp = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '120',
    value: existing?.mechanic || '',
    placeholder: trText('Ej. Estrategia, Gestión de recursos, Party…', 'e.g. Strategy, Drafting, Co-op…'),
  });
  const expInp = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '400',
    value: existing?.expansions || '',
    placeholder: trText('Ej. Navegantes, 5-6 jugadores (opcional)', 'e.g. Seafarers, 5-6 Player Extension'),
  });
  const lentFallbackInp = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '100',
    value: !lentContactId ? existing?.lent_to || '' : '',
    placeholder: trText('Otro nombre (si no está en Contactos)', 'Other name (if not in Contacts)'),
  });
  const lentAtInp = h('input', {
    type: 'date',
    class: 'input',
    value: existing?.lent_at || todayIso(),
  });
  const priceInp = h('input', {
    type: 'number',
    min: '0',
    step: '1',
    class: 'input mono',
    value: existing?.paid_price != null ? String(existing.paid_price) : '',
    placeholder: trText('Precio pagado (ej. 45000)', 'Paid price (e.g. 45000)'),
  });
  const rulesInp = h(
    'textarea',
    {
      class: 'textarea',
      rows: '3',
      maxlength: '2000',
      placeholder: trText('Reglas de la casa, aclaraciones, setup rápido o notas…', 'House rules, quick setup or notes…'),
    },
    existing?.house_rules || ''
  );

  const fileInp = h('input', { type: 'file', accept: 'image/*', style: { display: 'none' } });
  const imgPreviewWrap = h('div', { class: 'bg-box-img-row' });

  const renderImgPreview = () => {
    clear(imgPreviewWrap);
    if (boxImageData) {
      imgPreviewWrap.appendChild(
        h('img', { src: boxImageData, alt: 'Box', class: 'bg-box-thumb-preview' })
      );
    }
    imgPreviewWrap.appendChild(
      h(
        'button',
        {
          type: 'button',
          class: 'vnext-pill-btn',
          onClick: () => fileInp.click(),
        },
        lucideIcon('layers', 14),
        h('span', null, boxImageData ? trText('Cambiar foto de caja', 'Change box photo') : trText('Subir foto de caja (opcional)', 'Upload box photo (optional)'))
      )
    );
    if (boxImageData) {
      imgPreviewWrap.appendChild(
        h(
          'button',
          {
            type: 'button',
            class: 'vnext-pill-btn',
            onClick: () => {
              boxImageData = '';
              renderImgPreview();
            },
          },
          trText('Quitar foto', 'Remove')
        )
      );
    }
  };

  fileInp.addEventListener('change', () => {
    const f = fileInp.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxSide = 480;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        boxImageData = canvas.toDataURL('image/jpeg', 0.82);
        renderImgPreview();
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(f);
  });

  const statusWrap = h('div', { class: 'uc-preset-chips', 'data-bg-status-pills': '1' });
  const lentWrap = h('div', { class: 'bg-lent-box', 'data-bg-lent-section': '1' });
  const compWrap = h('div', { class: 'uc-preset-chips' });
  const ratingWrap = h('div', { class: 'bg-rating-row' });
  const finWrap = h('div', { class: 'bg-finance-link-box' });

  const renderDynamicSections = () => {
    // Estados propios de juego de mesa
    clear(statusWrap);
    Object.entries(STATUS_META).forEach(([id, meta]) => {
      statusWrap.appendChild(
        h(
          'button',
          {
            type: 'button',
            class: `uc-chip${status === id ? ' is-active' : ''}`,
            'data-bg-status-opt': id,
            onClick: () => {
              status = id;
              renderDynamicSections();
            },
          },
          trText(meta.label, meta.labelEn)
        )
      );
    });

    // Bloque "Prestado a..." (estrictamente solo Contactos Amistosos)
    clear(lentWrap);
    lentWrap.style.display = status === 'lent' ? 'flex' : 'none';
    if (status === 'lent') {
      const friendPills = h(
        'div',
        { class: 'vq-friend-chips', 'data-bg-lent-friends': '1' },
        ...friends.map((f) =>
          h(
            'button',
            {
              type: 'button',
              class: `vq-friend-chip${lentContactId === f.id ? ' is-active' : ''}`,
              'data-bg-lent-friend-id': f.id,
              onClick: () => {
                lentContactId = lentContactId === f.id ? '' : f.id;
                if (lentContactId) lentFallbackInp.value = '';
                renderDynamicSections();
              },
            },
            f.name
          )
        )
      );
      lentWrap.append(
        h('span', { class: 'uc-label' }, trText('Prestado a (solo Contactos Amistosos · sincroniza con Colección y Ocio)', 'Lent to (Friend contacts only · syncs with Finance Collection)')),
        friends.length > 0 ? friendPills : h('span', { class: 'ufp-empty' }, trText('No hay contactos amistosos creados aún.', 'No friend contacts yet.')),
        h(
          'div',
          { class: 'uc-grid-2' },
          h('label', { class: 'uc-field' }, h('span', { class: 'uc-label' }, trText('O escribir nombre', 'Or type name')), lentFallbackInp),
          h('label', { class: 'uc-field' }, h('span', { class: 'uc-label' }, trText('Prestado desde', 'Lent date')), lentAtInp)
        )
      );
    }

    // Complejidad
    clear(compWrap);
    COMPLEXITY_OPTS.forEach((opt) => {
      compWrap.appendChild(
        h(
          'button',
          {
            type: 'button',
            class: `uc-chip${complexity === opt ? ' is-active' : ''}`,
            onClick: () => {
              complexity = opt;
              renderDynamicSections();
            },
          },
          opt
        )
      );
    });

    // Nota 1-10
    clear(ratingWrap);
    ratingWrap.appendChild(h('span', { class: 'uc-label' }, trText('Nota ★ (1–10)', 'Rating ★ (1–10)')));
    const scoreBtns = h('div', { class: 'uc-preset-chips' });
    for (let n = 0; n <= 10; n++) {
      scoreBtns.appendChild(
        h(
          'button',
          {
            type: 'button',
            class: `uc-chip vnext-num${Math.round(rating) === n ? ' is-active' : ''}`,
            onClick: () => {
              rating = n;
              renderDynamicSections();
            },
          },
          n === 0 ? '—' : `${n}`
        )
      );
    }
    ratingWrap.appendChild(scoreBtns);

    // Vínculo opcional con Finanzas -> Colección y Ocio
    clear(finWrap);
    const linkToggle = h(
      'label',
      { class: 'bg-check-row' },
      h('input', {
        type: 'checkbox',
        checked: linkFinance,
        onChange: (e) => {
          linkFinance = Boolean(e.target.checked);
          renderDynamicSections();
        },
      }),
      h('span', null, trText('Vincular / Registrar también en Colección y Ocio (Finanzas)', 'Link / Register in Finance Collection & Leisure'))
    );
    finWrap.appendChild(linkToggle);
    if (linkFinance) {
      finWrap.appendChild(
        h(
          'div',
          { class: 'uc-grid-2', style: { marginTop: '8px' } },
          h('label', { class: 'uc-field' }, h('span', { class: 'uc-label' }, trText('Precio pagado ($)', 'Paid price ($)')), priceInp),
          !isEdit && accounts.length > 0
            ? h(
                'label',
                { class: 'bg-check-row', style: { alignSelf: 'end', paddingBottom: '6px' } },
                h('input', {
                  type: 'checkbox',
                  checked: registerExpense,
                  onChange: (e) => {
                    registerExpense = Boolean(e.target.checked);
                    renderDynamicSections();
                  },
                }),
                h('span', null, trText('Descontar también como gasto en Movimientos', 'Also log as expense in Transactions'))
              )
            : null
        )
      );
    }
  };

  renderImgPreview();
  renderDynamicSections();

  const submitBtn = h(
    'button',
    {
      type: 'button',
      class: 'vnext-pill-btn is-accent',
      'data-bg-form-submit': '1',
      onClick: async () => {
        const cleanName = nameInp.value.trim();
        if (!cleanName) {
          showToast(trText('Ingresá el nombre del juego.', 'Enter the board game name.'), 'error');
          nameInp.focus();
          return;
        }
        const minP = Math.max(1, parseInt(minPInp.value, 10) || 2);
        const maxP = Math.max(minP, parseInt(maxPInp.value, 10) || minP);
        const durM = Math.max(5, parseInt(durInp.value, 10) || 45);
        const priceVal = priceInp.value.trim() !== '' ? Math.max(0, Number(priceInp.value) || 0) : null;

        submitBtn.disabled = true;
        try {
          const res = await dispatchAction(
            'boardgames.save',
            {
              id: isEdit ? existing.id : undefined,
              name: cleanName,
              status,
              min_players: minP,
              max_players: maxP,
              duration_min: durM,
              complexity,
              mechanic: mechInp.value.trim(),
              expansions: expInp.value.trim(),
              box_image: boxImageData,
              rating,
              house_rules: rulesInp.value.trim(),
              lent_to_contact_id: status === 'lent' && lentContactId ? lentContactId : null,
              lent_to: status === 'lent' && !lentContactId ? lentFallbackInp.value.trim() || null : null,
              lent_at: status === 'lent' ? lentAtInp.value || todayIso() : null,
              link_to_finance: linkFinance,
              paid_price: priceVal,
              register_expense: !isEdit && linkFinance && registerExpense,
              expense_account_id: expenseAccId || undefined,
            },
            { recordUndo: false }
          );
          closeModal();
          showToast(
            isEdit ? trText('Juego de mesa actualizado.', 'Board game updated.') : trText(`"${cleanName}" agregado a tus Juegos de mesa.`, `"${cleanName}" added to Board Games.`),
            'success',
            2200
          );
          if (typeof onSaved === 'function') onSaved(res?.data?.game || res?.game || null);
        } catch (err) {
          showToast(err?.message || trText('No se pudo guardar el juego.', 'Failed to save game.'), 'error');
        } finally {
          submitBtn.disabled = false;
        }
      },
    },
    isEdit ? trText('Guardar cambios', 'Save changes') : trText('Guardar juego de mesa', 'Save board game')
  );

  openModal({
    title: isEdit ? trText('Editar Juego de Mesa', 'Edit Board Game') : trText('Nuevo Juego de Mesa', 'New Board Game'),
    width: '640px',
    body: h(
      'div',
      { class: 'bg-modal-body', 'data-boardgame-modal': '1' },
      h('label', { class: 'uc-field' }, h('span', { class: 'uc-label' }, trText('Nombre del juego *', 'Game name *')), nameInp),
      h('div', { class: 'uc-field' }, h('span', { class: 'uc-label' }, trText('Estado', 'Status')), statusWrap),
      lentWrap,
      h(
        'div',
        { class: 'uc-grid-3' },
        h('label', { class: 'uc-field' }, h('span', { class: 'uc-label' }, trText('Jugadores mín.', 'Min players')), minPInp),
        h('label', { class: 'uc-field' }, h('span', { class: 'uc-label' }, trText('Jugadores máx.', 'Max players')), maxPInp),
        h('label', { class: 'uc-field' }, h('span', { class: 'uc-label' }, trText('Duración promedio (min)', 'Avg duration (min)')), durInp)
      ),
      h('div', { class: 'uc-field' }, h('span', { class: 'uc-label' }, trText('Complejidad', 'Complexity')), compWrap),
      h(
        'div',
        { class: 'uc-field' },
        h('span', { class: 'uc-label' }, trText('Género / Mecánica', 'Genre / Mechanic')),
        mechInp,
        h(
          'div',
          { class: 'uc-preset-chips' },
          ...MECHANIC_PRESETS.map((m) =>
            h(
              'button',
              {
                type: 'button',
                class: 'uc-chip',
                onClick: () => {
                  const cur = mechInp.value.trim();
                  if (!cur) mechInp.value = m;
                  else if (!cur.toLowerCase().includes(m.toLowerCase())) mechInp.value = `${cur}, ${m}`;
                },
              },
              `+ ${m}`
            )
          )
        )
      ),
      h('label', { class: 'uc-field' }, h('span', { class: 'uc-label' }, trText('Expansiones (opcional)', 'Expansions (optional)')), expInp),
      h('div', { class: 'uc-field' }, h('span', { class: 'uc-label' }, trText('Foto de caja (opcional)', 'Box photo (optional)')), fileInp, imgPreviewWrap),
      ratingWrap,
      h('label', { class: 'uc-field' }, h('span', { class: 'uc-label' }, trText('Reglas de la casa / Notas', 'House rules / Notes')), rulesInp),
      finWrap
    ),
    footer: [
      h('button', { type: 'button', class: 'vnext-pill-btn', onClick: () => closeModal() }, trText('Cancelar', 'Cancel')),
      submitBtn,
    ],
  });
}

/**
 * Modal ágil "+ Partida" (5 segundos): elegir juego, fecha, jugadores (Contactos Amistosos + invitados),
 * ganador(es), puntaje opcional y notas/reglas usadas.
 */
export function openQuickMatchModal({ preselectedGame = null, onSaved = null } = {}) {
  const games = getBoardGames();
  const friends = getFriendContacts();

  let selectedGameId = preselectedGame?.id || '';
  const quickGameInp = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '120',
    value: preselectedGame?.name || '',
    placeholder: trText('O escribí un juego rápido (ej. Truco, Generala, UNO)…', 'Or type quick game (e.g. Truco, UNO)…'),
    'data-match-game-inp': '1',
  });
  const dateInp = h('input', { type: 'date', class: 'input', value: todayIso() });
  const notesInp = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '400',
    placeholder: trText('Notas o reglas usadas (opcional)', 'Notes or house rules (optional)'),
  });
  const guestInp = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '60',
    placeholder: trText('Agregar invitado…', 'Add guest…'),
  });

  // Jugadores seleccionados: [{ key, contact_id, name, score, is_winner }]
  const players = [{ key: 'me', contact_id: null, name: trText('Yo', 'Me'), score: '', is_winner: false }];
  const bodyHost = h('div', { class: 'bg-modal-body', 'data-quick-match-modal': '1' });

  const renderBody = () => {
    clear(bodyHost);

    // 1) Juego (píldoras de colección + campo rápido)
    bodyHost.appendChild(
      h(
        'div',
        { class: 'uc-field' },
        h('span', { class: 'uc-label' }, trText('Juego jugado *', 'Game played *')),
        games.length > 0
          ? h(
              'div',
              { class: 'uc-preset-chips' },
              ...games.map((g) =>
                h(
                  'button',
                  {
                    type: 'button',
                    class: `uc-chip${selectedGameId === g.id ? ' is-active' : ''}`,
                    onClick: () => {
                      selectedGameId = g.id;
                      quickGameInp.value = g.name;
                      renderBody();
                    },
                  },
                  g.name
                )
              )
            )
          : null,
        h(
          'div',
          { class: 'uc-grid-2' },
          quickGameInp,
          dateInp
        )
      )
    );

    // 2) Elegir jugadores (estrictamente Contactos Amistosos + invitados)
    const friendChips = h(
      'div',
      { class: 'vq-friend-chips', 'data-match-friend-chips': '1' },
      ...friends.map((f) => {
        const active = players.some((p) => p.contact_id === f.id);
        return h(
          'button',
          {
            type: 'button',
            class: `vq-friend-chip${active ? ' is-active' : ''}`,
            'data-match-friend-id': f.id,
            onClick: () => {
              const idx = players.findIndex((p) => p.contact_id === f.id);
              if (idx >= 0) players.splice(idx, 1);
              else players.push({ key: `f:${f.id}`, contact_id: f.id, name: f.name, score: '', is_winner: false });
              renderBody();
            },
          },
          h('span', { class: 'vq-chip-check' }, active ? '✓' : '+'),
          h('span', null, f.name)
        );
      })
    );

    const addGuest = () => {
      const nm = guestInp.value.trim();
      if (!nm) return;
      if (!players.some((p) => p.name.toLowerCase() === nm.toLowerCase())) {
        players.push({ key: `g:${Date.now()}`, contact_id: null, name: nm, score: '', is_winner: false });
      }
      guestInp.value = '';
      renderBody();
    };

    bodyHost.appendChild(
      h(
        'div',
        { class: 'uc-field' },
        h('span', { class: 'uc-label' }, trText('Jugadores (solo Contactos Amistosos + Invitados)', 'Players (Friend contacts + Guests)')),
        friends.length > 0 ? friendChips : null,
        h(
          'div',
          { class: 'vq-guest-row' },
          guestInp,
          h('button', { type: 'button', class: 'vnext-pill-btn', onClick: addGuest }, trText('+ Invitado', '+ Guest'))
        )
      )
    );

    // 3) Lista de jugadores con toggle Ganador + Puntaje opcional
    const plList = h('div', { class: 'bg-match-players-edit' });
    players.forEach((p, idx) => {
      const scInp = h('input', {
        type: 'number',
        class: 'input mono bg-mini-score-inp',
        value: p.score,
        placeholder: trText('Pts', 'Pts'),
        onInput: (e) => {
          p.score = e.target.value;
        },
      });
      plList.appendChild(
        h(
          'div',
          { class: `bg-match-player-row${p.is_winner ? ' is-winner' : ''}` },
          h('strong', { style: { flex: '1' } }, p.name),
          scInp,
          h(
            'button',
            {
              type: 'button',
              class: `uc-chip${p.is_winner ? ' is-active' : ''}`,
              onClick: () => {
                p.is_winner = !p.is_winner;
                renderBody();
              },
            },
            p.is_winner ? trText('🏆 Ganó', '🏆 Winner') : trText('Ganador', 'Winner')
          ),
          players.length > 1
            ? h(
                'button',
                {
                  type: 'button',
                  class: 'uc-icon-btn',
                  onClick: () => {
                    players.splice(idx, 1);
                    renderBody();
                  },
                },
                '×'
              )
            : null
        )
      );
    });
    bodyHost.appendChild(
      h('div', { class: 'uc-field' }, h('span', { class: 'uc-label' }, trText('Ganador(es) y puntaje opcional', 'Winner(s) & optional score')), plList)
    );
    bodyHost.appendChild(
      h('label', { class: 'uc-field' }, h('span', { class: 'uc-label' }, trText('Notas / Reglas usadas', 'Notes / House rules')), notesInp)
    );
  };

  renderBody();

  const saveBtn = h(
    'button',
    {
      type: 'button',
      class: 'vnext-pill-btn is-accent',
      'data-match-save-btn': '1',
      onClick: async () => {
        const gName = quickGameInp.value.trim();
        if (!gName) {
          showToast(trText('Elegí o escribí el juego.', 'Select or enter a game name.'), 'error');
          return;
        }
        saveBtn.disabled = true;
        try {
          await dispatchAction(
            'boardgames.match.save',
            {
              game_id: selectedGameId || undefined,
              game_name: gName,
              date: dateInp.value || todayIso(),
              mode: 'manual',
              players: players.map((p) => ({
                contact_id: p.contact_id || undefined,
                name: p.name,
                score: p.score !== '' ? Number(p.score) : null,
                is_winner: Boolean(p.is_winner),
              })),
              notes: notesInp.value.trim(),
            },
            { recordUndo: false }
          );
          closeModal();
          showToast(trText(`Partida de "${gName}" registrada.`, `Match of "${gName}" saved.`), 'success', 2200);
          if (typeof onSaved === 'function') onSaved();
        } catch (err) {
          showToast(err?.message || trText('Error al guardar partida.', 'Failed to save match.'), 'error');
        } finally {
          saveBtn.disabled = false;
        }
      },
    },
    trText('Guardar partida', 'Save match')
  );

  openModal({
    title: trText('+ Registrar Partida Rápida', '+ Log Quick Match'),
    width: '580px',
    body: bodyHost,
    footer: [
      h('button', { type: 'button', class: 'vnext-pill-btn', onClick: () => closeModal() }, trText('Cancelar', 'Cancel')),
      saveBtn,
    ],
  });
}

/**
 * Render principal de la pestaña dedicada `Juegos de mesa` (3 sub-vistas limpias).
 */
export function renderBoardGamesView(container, { onOpenRoulette = null } = {}) {
  clear(container);

  // Soporte de salto directo desde Ctrl+K (ej. "Truco", "Generala", "Anotador", "Partidas")
  const jump = window.__apexBoardGamesJump;
  if (jump && typeof jump === 'object') {
    window.__apexBoardGamesJump = null;
    if (jump.tab === 'collection' || jump.tab === 'matches' || jump.tab === 'scorer') {
      _activeSubTab = jump.tab;
    }
    if (jump.scorerMode === 'points' || jump.scorerMode === 'truco' || jump.scorerMode === 'generala') {
      _activeSubTab = 'scorer';
      _activeScorerMode = jump.scorerMode;
    }
    if (typeof jump.search === 'string') {
      _searchQuery = jump.search;
    }
  }

  const root = h('div', {
    class: 'bg-module-shell',
    'data-boardgames-view': '1',
    'data-tour': 'entertainment.main',
  });
  container.appendChild(root);

  const repaint = () => {
    clear(root);
    const games = getBoardGames();
    const matches = getMatches();
    const friends = getFriendContacts();

    // Cabecera limpia con acciones rápidas
    root.appendChild(
      h(
        'header',
        { class: 'bg-topbar' },
        h(
          'div',
          { class: 'bg-topbar-left' },
          h('h2', { class: 'bg-title' }, trText('Juegos de mesa', 'Board Games')),
          h('span', { class: 'uc-pill-count vnext-num' }, String(games.length))
        ),
        h(
          'div',
          { class: 'bg-subtabs', role: 'tablist', 'data-bg-subtabs': '1' },
          ...[
            { id: 'collection', label: trText('Mi Colección', 'My Collection'), renderIcon: () => lucideIcon('layout-grid', 14), badge: games.length },
            { id: 'matches', label: trText('Historial de Partidas', 'Match History'), renderIcon: () => iconSvg('trophy', 14), badge: matches.length },
            { id: 'scorer', label: trText('Anotador', 'Scorer'), renderIcon: () => lucideIcon('sliders-horizontal', 14), badge: '3' },
          ].map((tab) =>
            h(
              'button',
              {
                type: 'button',
                role: 'tab',
                class: `bg-subtab-pill${_activeSubTab === tab.id ? ' is-active' : ''}`,
                'data-bg-subtab': tab.id,
                'aria-selected': _activeSubTab === tab.id ? 'true' : 'false',
                onClick: () => {
                  _activeSubTab = tab.id;
                  repaint();
                },
              },
              tab.renderIcon(),
              h('span', null, tab.label),
              h('span', { class: 'bg-subtab-badge vnext-num' }, String(tab.badge))
            )
          )
        ),
        h(
          'div',
          { class: 'bg-topbar-actions' },
          h(
            'button',
            {
              type: 'button',
              class: 'vnext-pill-btn',
              'data-bg-contacts-btn': '1',
              onClick: () => openContactsDrawer({ onChanged: () => repaint() }),
            },
            iconSvg('users', 14),
            h('span', null, trText('Contactos', 'Contacts'))
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'vnext-pill-btn',
              'data-bg-vaquita-btn': '1',
              onClick: () => openVaquitaModal({ defaultConcept: trText('Noche de juegos', 'Game night') }),
            },
            iconSvg('receipt', 14),
            h('span', null, trText('Vaquita', 'Split bill'))
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'vnext-pill-btn',
              'data-bg-quick-match-btn': '1',
              onClick: () => openQuickMatchModal({ onSaved: () => repaint() }),
            },
            lucideIcon('plus', 14),
            h('span', null, trText('Partida', 'Match'))
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'vnext-pill-btn is-accent',
              'data-bg-add-btn': '1',
              onClick: () => openBoardGameModal(null, { onSaved: () => repaint() }),
            },
            lucideIcon('plus', 14),
            h('span', null, trText('Juego de mesa', 'Board Game'))
          )
        )
      )
    );

    if (_activeSubTab === 'collection') {
      renderCollectionSubView(root, games, friends, repaint, onOpenRoulette);
    } else if (_activeSubTab === 'matches') {
      renderMatchesSubView(root, games, matches, friends, repaint);
    } else {
      renderScorerSubView(root, games, friends, repaint);
    }
  };

  repaint();
}

// ============================================================================
// SUB-VISTA 1: MI COLECCIÓN + FILTRO "NOCHE DE JUEGOS" -> RULETA SPIN-WHEEL
// ============================================================================
function normalizeGameRuleSets(game) {
  const raw = Array.isArray(game?.rule_sets) ? game.rule_sets : [];
  if (raw.length > 0) {
    return raw
      .filter((r) => r && typeof r === 'object')
      .map((r, i) => ({
        id: String(r.id || `rs-${i + 1}`),
        name: String(r.name || `${trText('Reglas', 'Rules')} ${i + 1}`).trim(),
        text: String(r.text || ''),
      }));
  }
  const legacy = String(game?.house_rules || '').trim();
  if (legacy) {
    return [{ id: 'rs-1', name: trText('Reglas 1', 'Rules 1'), text: legacy }];
  }
  return [];
}

function parseNumberedRules(rawText) {
  const txt = String(rawText || '').trim();
  if (!txt) return [''];
  const lines = txt.split(/\r?\n/).map((l) => l.replace(/^\s*\d+[\.\)\-:]\s*/, '').trim()).filter(Boolean);
  return lines.length > 0 ? lines : [''];
}

function serializeNumberedRules(list) {
  return (list || [])
    .map((s) => String(s || '').trim())
    .filter(Boolean)
    .map((s, idx) => `${idx + 1}. ${s}`)
    .join('\n');
}

function openBoardGameRulesModal(game, { onSaved } = {}) {
  if (!game) return;
  let sets = normalizeGameRuleSets(game).map((s) => ({
    ...s,
    items: parseNumberedRules(s.text),
  }));
  if (sets.length === 0) {
    sets = [{ id: `rs-${Date.now().toString(36)}`, name: trText('Reglas 1', 'Rules 1'), text: '', items: [''] }];
  }
  let activeId = sets[0].id;
  let freeTextMode = false;

  const host = h('div', { class: 'bg-rules-modal-body', 'data-bg-rules-modal': game.id });

  const syncSetText = (s) => {
    if (!s) return;
    if (!freeTextMode) {
      s.text = serializeNumberedRules(s.items);
    }
  };

  const renderModalBody = (focusRuleIdx = -1) => {
    clear(host);
    const activeSet = sets.find((s) => s.id === activeId) || sets[0];
    if (activeSet) activeId = activeSet.id;
    if (activeSet && (!Array.isArray(activeSet.items) || activeSet.items.length === 0)) {
      activeSet.items = [''];
    }

    const summaryBar = h(
      'div',
      { class: 'bg-rules-summary' },
      h('span', { class: 'code-pill vnext-num' }, `👥 ${game.min_players || 2}–${game.max_players || 4}`),
      h('span', { class: 'code-pill vnext-num' }, `⏱ ${game.duration_min || 45} min`),
      game.complexity ? h('span', { class: 'code-pill' }, `⚖ ${game.complexity}`) : null,
      game.mechanic ? h('span', { class: 'sub-hint' }, game.mechanic) : null
    );

    const tabsRow = h(
      'div',
      { class: 'bg-rules-tabs', 'data-bg-rules-tabs': '1' },
      ...sets.map((s) =>
        h(
          'button',
          {
            type: 'button',
            class: `uc-chip${s.id === activeId ? ' is-active' : ''}`,
            'data-bg-ruleset-tab': s.id,
            onClick: () => {
              syncSetText(activeSet);
              activeId = s.id;
              renderModalBody();
            },
          },
          s.name
        )
      ),
      sets.length < 20
        ? h(
            'button',
            {
              type: 'button',
              class: 'vnext-pill-btn',
              'data-bg-ruleset-add': '1',
              onClick: () => {
                syncSetText(activeSet);
                const nextNum = sets.length + 1;
                const newSet = {
                  id: `rs-${Date.now().toString(36)}-${nextNum}`,
                  name: `${trText('Reglas', 'Rules')} ${nextNum}`,
                  text: '',
                  items: [''],
                };
                sets = [...sets, newSet];
                activeId = newSet.id;
                renderModalBody(0);
              },
            },
            lucideIcon('plus', 13),
            h('span', null, trText('Agregar set', 'Add set'))
          )
        : null
    );

    const nameInp = h('input', {
      type: 'text',
      class: 'input',
      maxlength: '80',
      value: activeSet?.name || '',
      'data-bg-ruleset-name': '1',
      placeholder: trText('Ej. Reglas 1, Modo Rápido, Reglas de la casa…', 'e.g. Rules 1, Quick Mode, House rules…'),
      onInput: (e) => {
        if (activeSet) activeSet.name = e.target.value;
        const tabBtn = host.querySelector(`[data-bg-ruleset-tab="${activeSet?.id}"]`);
        if (tabBtn) tabBtn.textContent = (e.target.value || '').trim() || trText('Reglas', 'Rules');
      },
    });

    const headerControls = h(
      'div',
      { style: { display: 'flex', gap: '8px', alignItems: 'flex-end', flexWrap: 'wrap' } },
      h(
        'label',
        { class: 'uc-field', style: { flex: '1 1 220px' } },
        h('span', { class: 'uc-label' }, trText('Nombre del set de reglas', 'Rule set name')),
        nameInp
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-ghost btn-sm',
          onClick: () => {
            if (!freeTextMode) {
              syncSetText(activeSet);
              freeTextMode = true;
            } else {
              activeSet.items = parseNumberedRules(activeSet.text);
              freeTextMode = false;
            }
            renderModalBody();
          },
        },
        freeTextMode ? trText('Lista numerada (1, 2…)', 'Numbered list') : trText('Texto libre', 'Plain text')
      ),
      sets.length > 1
        ? h(
            'button',
            {
              type: 'button',
              class: 'btn btn-danger btn-sm',
              title: trText('Eliminar este set de reglas', 'Delete this rule set'),
              onClick: () => {
                sets = sets.filter((x) => x.id !== activeSet.id);
                activeId = sets[0]?.id || '';
                renderModalBody();
              },
            },
            lucideIcon('trash-2', 13),
            h('span', null, trText('Quitar', 'Remove'))
          )
        : null
    );

    let rulesEditorNode = null;
    if (freeTextMode) {
      rulesEditorNode = h(
        'label',
        { class: 'uc-field' },
        h('span', { class: 'uc-label' }, trText('Texto libre de reglas', 'Freeform rules')),
        h(
          'textarea',
          {
            class: 'input bg-rules-textarea',
            rows: '9',
            maxlength: '4000',
            'data-bg-ruleset-text': '1',
            onInput: (e) => {
              if (activeSet) activeSet.text = e.target.value;
            },
          },
          activeSet?.text || ''
        )
      );
    } else {
      const ruleInputs = [];
      const listEl = h(
        'div',
        { class: 'bg-rules-numbered-list', 'data-bg-rules-numbered': '1' },
        ...activeSet.items.map((ruleVal, idx) => {
          const inp = h('input', {
            type: 'text',
            class: 'input bg-rule-line-inp',
            value: ruleVal,
            'data-bg-rule-item': String(idx + 1),
            placeholder: trText(`Regla ${idx + 1}… (Enter agrega la siguiente)`, `Rule ${idx + 1}… (Enter adds next)`),
            onInput: (e) => {
              activeSet.items[idx] = e.target.value;
              activeSet.text = serializeNumberedRules(activeSet.items);
            },
            onKeydown: (e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                activeSet.items.splice(idx + 1, 0, '');
                activeSet.text = serializeNumberedRules(activeSet.items);
                renderModalBody(idx + 1);
              }
            },
          });
          ruleInputs.push(inp);
          return h(
            'div',
            { class: 'bg-rule-numbered-row' },
            h('span', { class: 'bg-rule-num-badge vnext-num' }, String(idx + 1)),
            inp,
            idx > 0
              ? h(
                  'button',
                  {
                    type: 'button',
                    class: 'btn btn-ghost btn-xs',
                    title: trText('Subir', 'Move up'),
                    onClick: () => {
                      const tmp = activeSet.items[idx - 1];
                      activeSet.items[idx - 1] = activeSet.items[idx];
                      activeSet.items[idx] = tmp;
                      activeSet.text = serializeNumberedRules(activeSet.items);
                      renderModalBody(idx - 1);
                    },
                  },
                  '↑'
                )
              : null,
            idx < activeSet.items.length - 1
              ? h(
                  'button',
                  {
                    type: 'button',
                    class: 'btn btn-ghost btn-xs',
                    title: trText('Bajar', 'Move down'),
                    onClick: () => {
                      const tmp = activeSet.items[idx + 1];
                      activeSet.items[idx + 1] = activeSet.items[idx];
                      activeSet.items[idx] = tmp;
                      activeSet.text = serializeNumberedRules(activeSet.items);
                      renderModalBody(idx + 1);
                    },
                  },
                  '↓'
                )
              : null,
            activeSet.items.length > 1
              ? h(
                  'button',
                  {
                    type: 'button',
                    class: 'btn btn-ghost btn-xs',
                    title: trText('Quitar regla', 'Remove rule'),
                    onClick: () => {
                      activeSet.items.splice(idx, 1);
                      activeSet.text = serializeNumberedRules(activeSet.items);
                      renderModalBody();
                    },
                  },
                  '✕'
                )
              : null
          );
        })
      );

      if (focusRuleIdx >= 0 && ruleInputs[focusRuleIdx]) {
        window.setTimeout(() => ruleInputs[focusRuleIdx]?.focus(), 20);
      }

      rulesEditorNode = h(
        'div',
        { class: 'bg-rules-numbered-wrap' },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' } },
          h('span', { class: 'uc-label' }, trText('Reglas ordenadas (1, 2, 3…)', 'Ordered rules (1, 2, 3…)')),
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-soft btn-xs',
              'data-bg-rule-add-line': '1',
              onClick: () => {
                activeSet.items.push('');
                activeSet.text = serializeNumberedRules(activeSet.items);
                renderModalBody(activeSet.items.length - 1);
              },
            },
            lucideIcon('plus', 12),
            h('span', null, trText(`Regla ${activeSet.items.length + 1}`, `Rule ${activeSet.items.length + 1}`))
          )
        ),
        listEl
      );
    }

    host.append(summaryBar, tabsRow, headerControls, rulesEditorNode);
  };

  renderModalBody();

  openModal({
    title: `📖 ${game.name} · ${trText('Reglas y variantes', 'Rules & variants')}`,
    width: '620px',
    body: host,
    footer: [
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-ghost btn-sm',
          onClick: () => {
            closeModal();
            openBoardGameModal(game, { onSaved });
          },
        },
        trText('Editar ficha completa', 'Edit full dossier')
      ),
      h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onClick: () => closeModal() }, trText('Cerrar', 'Close')),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-primary btn-sm',
          'data-bg-ruleset-save': '1',
          onClick: async () => {
            sets.forEach(syncSetText);
            const cleanSets = sets
              .map((s, idx) => ({
                id: s.id || `rs-${idx + 1}`,
                name: String(s.name || '').trim() || `${trText('Reglas', 'Rules')} ${idx + 1}`,
                text: String(s.text || '').trim().slice(0, 4000),
              }))
              .filter((s) => s.text.length > 0 || sets.length === 1);
            try {
              await dispatchAction(
                'boardgames.save',
                {
                  id: game.id,
                  name: game.name,
                  status: game.status,
                  rule_sets: cleanSets,
                  house_rules: cleanSets[0]?.text?.slice(0, 2000) || '',
                },
                { recordUndo: false }
              );
              showToast(trText(`Reglas de "${game.name}" guardadas.`, `Rules for "${game.name}" saved.`), 'success', 1800);
              closeModal();
              onSaved?.();
            } catch (err) {
              showToast(err?.message || trText('Error al guardar reglas.', 'Failed to save rules.'), 'error');
            }
          },
        },
        trText('Guardar reglas', 'Save rules')
      ),
    ],
  });
}

function renderCollectionSubView(root, games, friends, repaint, onOpenRoulette) {
  const matchesNight = (g) => {
    if (_nightOnlyAvailable && (g.status === 'wishlist' || g.status === 'lent')) return false;
    if (_nightPeople != null) {
      const minP = Number(g.min_players || 1);
      const maxP = Number(g.max_players || 99);
      if (_nightPeople < minP || _nightPeople > maxP) return false;
    }
    if (_nightMinutes != null) {
      const dur = Number(g.duration_min || 45);
      if (dur > _nightMinutes) return false;
    }
    return true;
  };

  const compatibleGames = games.filter(matchesNight);
  const nightActive = _nightPeople != null || _nightMinutes != null;

  const customPeopleInp = h('input', {
    type: 'number',
    class: 'input mono bg-night-num-inp',
    min: '1',
    max: '50',
    placeholder: trText('Otro…', 'Other…'),
    value: _nightPeople != null && ![2, 3, 4, 5, 6, 8, 10, 12].includes(_nightPeople) ? String(_nightPeople) : '',
    'data-night-people-custom': '1',
    title: trText('Ingresá cualquier cantidad de jugadores (1 a 50)', 'Enter any player count (1–50)'),
    onChange: (e) => {
      const v = Number(e.target.value);
      _nightPeople = Number.isFinite(v) && v >= 1 ? Math.min(50, Math.round(v)) : null;
      repaint();
    },
  });

  const customMinInp = h('input', {
    type: 'number',
    class: 'input mono bg-night-num-inp',
    min: '5',
    max: '1440',
    step: '15',
    placeholder: trText('Min…', 'Min…'),
    value: _nightMinutes != null && ![30, 60, 90, 120, 180, 240, 360].includes(_nightMinutes) ? String(_nightMinutes) : '',
    'data-night-minutes-custom': '1',
    title: trText('Ingresá cualquier duración en minutos (hasta 24h)', 'Enter any duration in minutes (up to 24h)'),
    onChange: (e) => {
      const v = Number(e.target.value);
      _nightMinutes = Number.isFinite(v) && v >= 5 ? Math.min(1440, Math.round(v)) : null;
      repaint();
    },
  });

  // Panel "Noche de juegos"
  const nightBar = h(
    'section',
    { class: 'bg-night-bar', 'data-bg-gamenight-bar': '1' },
    h(
      'div',
      { class: 'bg-night-head' },
      h('span', { class: 'bg-night-badge' }, '🎲 ', trText('Noche de juegos', 'Game Night')),
      h(
        'div',
        { class: 'bg-night-controls' },
        // Somos X personas (4 atajos rápidos + campo libre hasta 50)
        h(
          'div',
          { class: 'bg-night-group' },
          h('span', { class: 'bg-night-label' }, trText('Somos', 'Players')),
          ...[2, 4, 6, 8].map((n) =>
            h(
              'button',
              {
                type: 'button',
                class: `uc-chip vnext-num${_nightPeople === n ? ' is-active' : ''}`,
                'data-night-people': String(n),
                onClick: () => {
                  _nightPeople = _nightPeople === n ? null : n;
                  repaint();
                },
              },
              `${n}p`
            )
          ),
          customPeopleInp
        ),
        // Tenemos Y min (4 atajos rápidos + campo libre en minutos)
        h(
          'div',
          { class: 'bg-night-group' },
          h('span', { class: 'bg-night-label' }, trText('Tenemos', 'Time')),
          ...[
            { m: 30, lbl: '30m' },
            { m: 60, lbl: '1h' },
            { m: 120, lbl: '2h' },
            { m: 180, lbl: '3h' },
          ].map(({ m, lbl }) =>
            h(
              'button',
              {
                type: 'button',
                class: `uc-chip vnext-num${_nightMinutes === m ? ' is-active' : ''}`,
                'data-night-minutes': String(m),
                onClick: () => {
                  _nightMinutes = _nightMinutes === m ? null : m;
                  repaint();
                },
              },
              lbl
            )
          ),
          customMinInp
        ),
        nightActive
          ? h(
              'button',
              {
                type: 'button',
                class: 'uc-chip',
                onClick: () => {
                  _nightPeople = null;
                  _nightMinutes = null;
                  repaint();
                },
              },
              trText('Limpiar', 'Reset')
            )
          : null
      ),
      h(
        'div',
        { class: 'bg-night-cta' },
        h(
          'span',
          { class: 'bg-night-count vnext-num', 'data-night-compatible-count': String(compatibleGames.length) },
          `${compatibleGames.length} ${trText('compatible(s)', 'compatible')}`
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'vnext-pill-btn is-accent',
            'data-bg-send-roulette': '1',
            disabled: compatibleGames.length === 0,
            onClick: () => {
              const titles = compatibleGames.map((g) => g.name).filter(Boolean);
              if (titles.length === 0) {
                showToast(trText('No hay juegos compatibles para sortear.', 'No compatible games to spin.'), 'error');
                return;
              }
              const subtitle = [
                _nightPeople ? `${_nightPeople} personas` : '',
                _nightMinutes ? `≤ ${_nightMinutes} min` : '',
              ]
                .filter(Boolean)
                .join(' · ');
              window.__apexRouletteCustomLoad = {
                title: subtitle
                  ? `${trText('Noche de juegos', 'Game Night')} (${subtitle})`
                  : trText('Juegos de mesa compatibles', 'Compatible Board Games'),
                options: titles,
              };
              if (typeof onOpenRoulette === 'function') onOpenRoulette();
            },
          },
          trText('Enviar compatibles a la Ruleta →', 'Send compatible to Roulette →')
        )
      )
    )
  );
  root.appendChild(nightBar);

  // Barra de filtros por estado + búsqueda
  const searchInp = h('input', {
    type: 'search',
    class: 'input uc-search-inp',
    value: _searchQuery,
    placeholder: trText('Buscar por nombre, mecánica o expansión…', 'Search by name, mechanic or expansion…'),
    onInput: (e) => {
      _searchQuery = e.target.value;
      repaint();
    },
  });

  root.appendChild(
    h(
      'div',
      { class: 'uc-toolbar' },
      h(
        'div',
        { class: 'uc-preset-chips' },
        h(
          'button',
          {
            type: 'button',
            class: `uc-chip${_statusFilter === 'all' ? ' is-active' : ''}`,
            onClick: () => {
              _statusFilter = 'all';
              repaint();
            },
          },
          `${trText('Todos', 'All')} (${games.length})`
        ),
        ...Object.entries(STATUS_META).map(([st, meta]) => {
          const cnt = games.filter((g) => g.status === st).length;
          return h(
            'button',
            {
              type: 'button',
              class: `uc-chip${_statusFilter === st ? ' is-active' : ''}`,
              onClick: () => {
                _statusFilter = st;
                repaint();
              },
            },
            `${trText(meta.label, meta.labelEn)} (${cnt})`
          );
        })
      ),
      searchInp
    )
  );

  const q = _searchQuery.trim().toLowerCase();
  const visible = games.filter((g) => {
    if (nightActive && !matchesNight(g)) return false;
    if (_statusFilter !== 'all' && g.status !== _statusFilter) return false;
    if (q) {
      const hay = `${g.name || ''} ${g.mechanic || ''} ${g.expansions || ''} ${g.lent_to || ''} ${g.house_rules || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (visible.length === 0) {
    root.appendChild(
      h(
        'div',
        { class: 'uc-empty-card' },
        h('strong', null, games.length === 0 ? trText('Tu ludoteca está lista', 'Your board game shelf is ready') : trText('Ningún juego coincide con el filtro', 'No games match this filter')),
        h(
          'p',
          null,
          games.length === 0
            ? trText('Agregá tu primer juego de mesa con jugadores, duración, complejidad y reglas de la casa.', 'Add your first board game with player counts, playtime, weight and house rules.')
            : trText('Probá ajustar el filtro de Noche de juegos o el estado.', 'Try adjusting the Game Night filter or status.')
        )
      )
    );
    return;
  }

  const grid = h('div', { class: 'bg-cards-grid', 'data-bg-collection-grid': '1' });
  visible.forEach((g) => {
    const stMeta = STATUS_META[g.status] || STATUS_META.in_collection;
    const paid = getGamePaidPrice(g);
    const plays = Math.max(0, Number(g.plays_count || 0));
    const costPerPlay = paid && plays > 0 ? paid / plays : null;
    const lentFriend = g.lent_to_contact_id ? friends.find((f) => f.id === g.lent_to_contact_id) : null;

    const ruleSetsCount = normalizeGameRuleSets(g).length;
    const card = h(
      'article',
      {
        class: 'bg-game-card is-clickable-card',
        'data-bg-card-id': g.id,
        onClick: (ev) => {
          if (ev.target.closest('button, a, input, select')) return;
          openBoardGameRulesModal(g, { onSaved: () => repaint() });
        },
      },
      h(
        'div',
        { class: 'bg-card-top' },
        g.box_image
          ? h('img', { src: g.box_image, alt: g.name, class: 'bg-card-box-img' })
          : h('div', { class: 'bg-card-box-placeholder' }, '🎲'),
        h(
          'div',
          { class: 'bg-card-head-info' },
          h('strong', { class: 'bg-card-name' }, g.name),
          h(
            'div',
            { class: 'bg-card-badges' },
            h('span', { class: `bg-status-pill ${stMeta.tone}` }, trText(stMeta.label, stMeta.labelEn)),
            g.rating > 0 ? h('span', { class: 'bg-rating-pill vnext-num' }, `★ ${g.rating}`) : null,
            ruleSetsCount > 0 ? h('span', { class: 'bg-rules-pill vnext-num' }, `📖 ${ruleSetsCount} ${ruleSetsCount === 1 ? trText('regla', 'rule') : trText('reglas', 'rules')}`) : null,
            g.linked_stock_id ? h('span', { class: 'bg-fin-pill', title: trText('Vinculado a Colección y Ocio', 'Linked to Finance Collection') }, '💰 Finanzas') : null
          ),
          g.status === 'lent' && g.lent_to
            ? h(
                'button',
                {
                  type: 'button',
                  class: 'bg-lent-badge-btn',
                  onClick: () => {
                    if (lentFriend) openFriendProfileModal(lentFriend, { onChanged: () => repaint() });
                  },
                },
                `🤝 ${trText('Prestado a', 'Lent to')} ${g.lent_to}${g.lent_at ? ` · ${g.lent_at}` : ''}`
              )
            : null
        )
      ),
      h(
        'div',
        { class: 'bg-card-specs' },
        h('span', { class: 'vnext-num' }, `👥 ${g.min_players || 2}–${g.max_players || 4}`),
        h('span', { class: 'vnext-num' }, `⏱ ${g.duration_min || 45} min`),
        h('span', null, `⚖ ${g.complexity || 'Medio'}`),
        h('span', { class: 'vnext-num' }, `🎮 ${plays} ${trText('partidas', 'plays')}`)
      ),
      g.mechanic ? h('div', { class: 'bg-card-sub' }, g.mechanic) : null,
      g.expansions ? h('div', { class: 'bg-card-exp' }, `${trText('Expansiones', 'Expansions')}: ${g.expansions}`) : null,
      costPerPlay != null
        ? h(
            'div',
            { class: 'bg-cost-per-play vnext-num' },
            `${trText('Costo por partida', 'Cost / play')}: ${formatMoney(costPerPlay)} (${formatMoney(paid)} ÷ ${plays})`
          )
        : paid != null
          ? h('div', { class: 'bg-cost-per-play vnext-num' }, `${trText('Valor pagado', 'Paid')}: ${formatMoney(paid)}`)
          : null,
      h(
        'div',
        { class: 'bg-card-footer' },
        h(
          'button',
          {
            type: 'button',
            class: 'vnext-pill-btn',
            'data-bg-open-rules': g.id,
            onClick: () => openBoardGameRulesModal(g, { onSaved: () => repaint() }),
          },
          trText('📖 Reglas', '📖 Rules')
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'vnext-pill-btn',
            onClick: () => openQuickMatchModal({ preselectedGame: g, onSaved: () => repaint() }),
          },
          trText('+ Partida', '+ Match')
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'vnext-pill-btn',
            onClick: () => {
              _pointsState.gameId = g.id;
              _pointsState.gameName = g.name;
              _activeSubTab = 'scorer';
              _activeScorerMode = 'points';
              repaint();
            },
          },
          trText('Anotador', 'Scorer')
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'uc-icon-btn',
            title: trText('Editar', 'Edit'),
            onClick: () => openBoardGameModal(g, { onSaved: () => repaint() }),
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
                await dispatchAction('boardgames.delete', { id: g.id }, { recordUndo: false });
                showToast(trText(`"${g.name}" eliminado.`, `"${g.name}" deleted.`), 'info', 1800);
                repaint();
              } catch (err) {
                showToast(err?.message || trText('Error al eliminar.', 'Delete failed.'), 'error');
              }
            },
          },
          lucideIcon('trash-2', 14)
        )
      )
    );
    grid.appendChild(card);
  });
  root.appendChild(grid);
}

// ============================================================================
// SUB-VISTA 2: HISTORIAL DE PARTIDAS + ESTADÍSTICAS CONTEXTUALES
// ============================================================================
function renderMatchesSubView(root, games, matches, friends, repaint) {
  const sorted = [...matches].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));

  // Juego más jugado
  const byGame = new Map();
  sorted.forEach((m) => {
    const k = String(m.game_name || 'Partida');
    byGame.set(k, (byGame.get(k) || 0) + 1);
  });
  let topGame = null;
  for (const [gn, cnt] of byGame.entries()) {
    if (!topGame || cnt > topGame.count) topGame = { name: gn, count: cnt };
  }

  // Ranking / racha de victorias por amigo
  const friendStats = new Map();
  sorted.forEach((m) => {
    (m.players || []).forEach((p) => {
      if (!p || !p.name) return;
      const key = p.contact_id ? `cid:${p.contact_id}` : `nm:${String(p.name).trim().toLowerCase()}`;
      if (!friendStats.has(key)) {
        friendStats.set(key, {
          contact_id: p.contact_id || null,
          name: p.name,
          played: 0,
          wins: 0,
          streak: 0,
          streakOpen: true,
        });
      }
      const st = friendStats.get(key);
      st.played += 1;
      if (p.is_winner) {
        st.wins += 1;
        if (st.streakOpen) st.streak += 1;
      } else {
        st.streakOpen = false;
      }
    });
  });
  const ranking = [...friendStats.values()].sort((a, b) => b.wins - a.wins || b.played - a.played).slice(0, 6);

  // Costo por partida global (juegos con precio pagado y >=1 partida)
  let totalInvested = 0;
  let totalPaidPlays = 0;
  games.forEach((g) => {
    const pr = getGamePaidPrice(g);
    const pl = Math.max(0, Number(g.plays_count || 0));
    if (pr && pr > 0 && pl > 0) {
      totalInvested += pr;
      totalPaidPlays += pl;
    }
  });
  const avgCostPerPlay = totalPaidPlays > 0 ? totalInvested / totalPaidPlays : null;

  // Fila de 4 KPIs contextuales
  root.appendChild(
    h(
      'div',
      { class: 'bg-stats-strip', 'data-bg-matches-stats': '1' },
      h(
        'div',
        { class: 'bg-stat-tile is-accent' },
        h('span', { class: 'bg-stat-label' }, trText('Total de partidas', 'Total matches')),
        h('strong', { class: 'bg-stat-val vnext-num' }, String(sorted.length))
      ),
      h(
        'div',
        { class: 'bg-stat-tile' },
        h('span', { class: 'bg-stat-label' }, trText('Juego más jugado', 'Most played game')),
        h('strong', { class: 'bg-stat-val' }, topGame ? `${topGame.name} (${topGame.count})` : '—')
      ),
      h(
        'div',
        { class: 'bg-stat-tile' },
        h('span', { class: 'bg-stat-label' }, trText('Líder de victorias', 'Win leader')),
        h('strong', { class: 'bg-stat-val' }, ranking[0] ? `🏆 ${ranking[0].name} (${ranking[0].wins})` : '—')
      ),
      h(
        'div',
        { class: 'bg-stat-tile' },
        h('span', { class: 'bg-stat-label' }, trText('Costo promedio / partida', 'Avg cost / play')),
        h('strong', { class: 'bg-stat-val vnext-num' }, avgCostPerPlay != null ? formatMoney(avgCostPerPlay) : '—')
      )
    )
  );

  // Ranking por amigo
  if (ranking.length > 0) {
    const rankWrap = h('section', { class: 'bg-ranking-card' });
    rankWrap.appendChild(h('h3', { class: 'bg-sec-title' }, trText('Ranking y rachas por jugador', 'Player wins & streaks')));
    const pills = h('div', { class: 'bg-ranking-grid' });
    ranking.forEach((r, idx) => {
      const fObj = r.contact_id ? friends.find((f) => f.id === r.contact_id) : null;
      const pct = r.played > 0 ? Math.round((r.wins / r.played) * 100) : 0;
      pills.appendChild(
        h(
          'button',
          {
            type: 'button',
            class: `bg-rank-tile${fObj ? ' is-clickable' : ''}`,
            onClick: () => {
              if (fObj) openFriendProfileModal(fObj, { onChanged: () => repaint() });
            },
          },
          h('span', { class: 'bg-rank-pos vnext-num' }, `#${idx + 1}`),
          h('strong', null, r.name),
          h('span', { class: 'vnext-num bg-rank-meta' }, `${r.wins}🏆 / ${r.played} (${pct}%)`),
          r.streak >= 2 ? h('span', { class: 'ufp-badge is-pos' }, `🔥 ${r.streak}`) : null
        )
      );
    });
    rankWrap.appendChild(pills);
    root.appendChild(rankWrap);
  }

  // Listado de partidas
  if (sorted.length === 0) {
    root.appendChild(
      h(
        'div',
        { class: 'uc-empty-card' },
        h('strong', null, trText('Aún no hay partidas registradas', 'No matches logged yet')),
        h('p', null, trText('Usá "+ Partida" o finalizá cualquier Anotador (Puntos, Truco o Generala) para construir tu historial.', 'Use "+ Match" or finish any Scorer (Points, Truco, Generala) to build your history.'))
      )
    );
    return;
  }

  const list = h('div', { class: 'bg-matches-list', 'data-bg-matches-list': '1' });
  const modeLabel = { manual: 'Manual', points: 'Puntos', truco: 'Truco', generala: 'Generala' };
  sorted.forEach((m) => {
    list.appendChild(
      h(
        'article',
        { class: 'bg-match-card', 'data-match-id': m.id, 'data-match-mode': m.mode },
        h(
          'div',
          { class: 'bg-match-head' },
          h('strong', { class: 'bg-match-title' }, m.game_name),
          h('span', { class: 'uc-cat-badge' }, modeLabel[m.mode] || m.mode),
          h('span', { class: 'bg-match-date vnext-num' }, m.date),
          h(
            'button',
            {
              type: 'button',
              class: 'uc-icon-btn is-danger',
              style: { marginLeft: 'auto' },
              title: trText('Eliminar partida', 'Delete match'),
              onClick: async () => {
                try {
                  await dispatchAction('boardgames.match.delete', { id: m.id }, { recordUndo: false });
                  repaint();
                } catch (err) {
                  showToast(err?.message || trText('Error al borrar.', 'Delete failed.'), 'error');
                }
              },
            },
            lucideIcon('trash-2', 14)
          )
        ),
        h(
          'div',
          { class: 'bg-match-players-row' },
          ...(m.players || []).map((p) =>
            h(
              'span',
              { class: `bg-match-player-chip${p.is_winner ? ' is-winner' : ''}` },
              p.is_winner ? '🏆 ' : '',
              p.name,
              p.score != null ? ` · ${p.score}` : ''
            )
          )
        ),
        m.notes ? h('p', { class: 'bg-match-notes' }, m.notes) : null
      )
    );
  });
  root.appendChild(list);
}

// ============================================================================
// SUB-VISTA 3: ANOTADOR (3 MODOS EN 1 CLIC: PUNTOS, TRUCO, GENERALA)
// ============================================================================
function renderScorerSubView(root, games, friends, repaint) {
  root.appendChild(
    h(
      'div',
      { class: 'bg-scorer-mode-bar', role: 'tablist', 'data-bg-scorer-modes': '1' },
      ...[
        { id: 'points', label: trText('Anotador de Puntos', 'Points Scorer'), sub: trText('Genérico por rondas', 'Round-based') },
        { id: 'truco', label: trText('Truco', 'Truco'), sub: trText('Fósforos SVG · 15 / 30', 'SVG Matchsticks') },
        { id: 'generala', label: trText('Generala', 'Generala'), sub: trText('Grilla 11 categorías · 2–6 jug.', 'Classic 11-row grid') },
      ].map((m) =>
        h(
          'button',
          {
            type: 'button',
            role: 'tab',
            class: `bg-scorer-mode-pill${_activeScorerMode === m.id ? ' is-active' : ''}`,
            'data-scorer-mode': m.id,
            'aria-selected': _activeScorerMode === m.id ? 'true' : 'false',
            onClick: () => {
              _activeScorerMode = m.id;
              repaint();
            },
          },
          h('strong', null, m.label),
          h('span', null, m.sub)
        )
      )
    )
  );

  if (_activeScorerMode === 'points') {
    renderPointsScorer(root, games, friends, repaint);
  } else if (_activeScorerMode === 'truco') {
    renderTrucoScorer(root, friends, repaint);
  } else {
    renderGeneralaScorer(root, friends, repaint);
  }
}

function buildPostSaveVaquitaBanner(savedMatch, onClear) {
  if (!savedMatch) return null;
  const friendIds = (savedMatch.players || []).map((p) => p.contact_id).filter(Boolean);
  const names = (savedMatch.players || []).map((p) => p.name).filter(Boolean);
  return h(
    'div',
    { class: 'bg-post-save-banner', 'data-scorer-saved-banner': '1' },
    h(
      'span',
      null,
      `✓ ${trText(`Partida de "${savedMatch.game_name}" guardada en Historial.`, `Match of "${savedMatch.game_name}" saved to History.`)}`
    ),
    h(
      'div',
      { style: { display: 'flex', gap: '8px', alignItems: 'center' } },
      h(
        'button',
        {
          type: 'button',
          class: 'vnext-pill-btn is-accent',
          'data-scorer-open-vaquita': '1',
          onClick: () => {
            openVaquitaModal({
              defaultConcept: `${trText('Noche de juegos', 'Game night')} · ${savedMatch.game_name}`,
              preselectedFriendIds: friendIds,
              preselectedNames: names,
            });
          },
        },
        trText('🍕 ¿Pidieron comida? Abrir Vaquita →', '🍕 Ordered food? Split bill →')
      ),
      h('button', { type: 'button', class: 'uc-icon-btn', onClick: onClear }, '×')
    )
  );
}

// --- MODO 1: ANOTADOR DE PUNTOS (GENÉRICO) ---
function renderPointsScorer(root, games, friends, repaint) {
  const st = _pointsState;
  const box = h('section', { class: 'bg-scorer-stage', 'data-scorer-panel': 'points' });

  const banner = buildPostSaveVaquitaBanner(st.lastSavedMatch, () => {
    st.lastSavedMatch = null;
    repaint();
  });
  if (banner) box.appendChild(banner);

  // Configuración: juego + regla ganador + sumar jugadores
  const gameInp = h('input', {
    type: 'text',
    class: 'input',
    value: st.gameName,
    placeholder: trText('Nombre del juego…', 'Game name…'),
    onInput: (e) => {
      st.gameName = e.target.value;
      st.gameId = '';
    },
  });
  const guestInp = h('input', {
    type: 'text',
    class: 'input',
    placeholder: trText('+ Nombre rápido de jugador…', '+ Quick player name…'),
  });
  const addQuickPlayer = () => {
    const nm = guestInp.value.trim();
    if (!nm) return;
    st.players.push({ id: `p-${Date.now()}`, contact_id: null, name: nm, score: 0 });
    guestInp.value = '';
    repaint();
  };

  box.appendChild(
    h(
      'div',
      { class: 'bg-scorer-config-row' },
      h(
        'div',
        { class: 'uc-field', style: { flex: '1 1 220px' } },
        h('span', { class: 'uc-label' }, trText('Juego', 'Game')),
        gameInp,
        games.length > 0
          ? h(
              'div',
              { class: 'uc-preset-chips', style: { marginTop: '4px' } },
              ...games.slice(0, 6).map((g) =>
                h(
                  'button',
                  {
                    type: 'button',
                    class: `uc-chip${st.gameId === g.id ? ' is-active' : ''}`,
                    onClick: () => {
                      st.gameId = g.id;
                      st.gameName = g.name;
                      repaint();
                    },
                  },
                  g.name
                )
              )
            )
          : null
      ),
      h(
        'div',
        { class: 'uc-field' },
        h('span', { class: 'uc-label' }, trText('Condición de victoria', 'Win rule')),
        h(
          'div',
          { class: 'uc-preset-chips' },
          h(
            'button',
            {
              type: 'button',
              class: `uc-chip${st.winCondition === 'highest' ? ' is-active' : ''}`,
              'data-points-wincond': 'highest',
              onClick: () => {
                st.winCondition = 'highest';
                repaint();
              },
            },
            trText('Gana mayor puntaje', 'Highest score wins')
          ),
          h(
            'button',
            {
              type: 'button',
              class: `uc-chip${st.winCondition === 'lowest' ? ' is-active' : ''}`,
              'data-points-wincond': 'lowest',
              onClick: () => {
                st.winCondition = 'lowest';
                repaint();
              },
            },
            trText('Gana menor puntaje', 'Lowest score wins')
          )
        )
      )
    )
  );

  // Agregar desde Contactos Amistosos o invitado rápido
  box.appendChild(
    h(
      'div',
      { class: 'bg-scorer-players-adder' },
      friends.length > 0
        ? h(
            'div',
            { class: 'vq-friend-chips' },
            ...friends.map((f) => {
              const has = st.players.some((p) => p.contact_id === f.id);
              return h(
                'button',
                {
                  type: 'button',
                  class: `vq-friend-chip${has ? ' is-active' : ''}`,
                  onClick: () => {
                    const idx = st.players.findIndex((p) => p.contact_id === f.id);
                    if (idx >= 0 && st.players.length > 1) st.players.splice(idx, 1);
                    else if (idx < 0) st.players.push({ id: `f-${f.id}`, contact_id: f.id, name: f.name, score: 0 });
                    repaint();
                  },
                },
                `${has ? '✓' : '+'} ${f.name}`
              );
            })
          )
        : null,
      h(
        'div',
        { class: 'vq-guest-row' },
        guestInp,
        h('button', { type: 'button', class: 'vnext-pill-btn', onClick: addQuickPlayer }, trText('+ Jugador', '+ Player'))
      )
    )
  );

  // Calcular líder
  const scores = st.players.map((p) => p.score);
  const bestScore =
    scores.length > 0
      ? st.winCondition === 'highest'
        ? Math.max(...scores)
        : Math.min(...scores)
      : 0;
  const hasAnyPoints = st.rounds.length > 0;

  const boardGrid = h('div', { class: 'bg-points-grid' });
  st.players.forEach((p, idx) => {
    const isLeader = hasAnyPoints && p.score === bestScore;
    const customInp = h('input', {
      type: 'number',
      class: 'input mono bg-custom-delta-inp',
      placeholder: trText('Valor…', 'Val…'),
    });
    const applyDelta = (delta) => {
      if (!Number.isFinite(delta) || delta === 0) return;
      p.score = Math.round((p.score + delta) * 100) / 100;
      st.rounds.unshift({ id: `r-${Date.now()}-${Math.random()}`, playerId: p.id, playerName: p.name, delta });
      repaint();
    };
    const nameEd = h('input', {
      type: 'text',
      class: 'bg-inline-name-inp',
      value: p.name,
      onChange: (e) => {
        p.name = e.target.value.trim() || `Jugador ${idx + 1}`;
      },
    });

    boardGrid.appendChild(
      h(
        'article',
        { class: `bg-points-card${isLeader ? ' is-leader' : ''}`, 'data-points-player': p.name },
        h(
          'div',
          { class: 'bg-points-card-head' },
          nameEd,
          isLeader ? h('span', { class: 'bg-leader-badge' }, '👑 ', trText('Líder', 'Leader')) : null,
          st.players.length > 1
            ? h(
                'button',
                {
                  type: 'button',
                  class: 'uc-icon-btn',
                  onClick: () => {
                    st.players.splice(idx, 1);
                    repaint();
                  },
                },
                '×'
              )
            : null
        ),
        h('div', { class: 'bg-points-big-score vnext-num', 'data-points-score': String(p.score) }, String(p.score)),
        h(
          'div',
          { class: 'bg-points-quick-btns' },
          ...[-1, 1, 5, 10].map((d) =>
            h(
              'button',
              {
                type: 'button',
                class: `bg-delta-btn vnext-num${d < 0 ? ' is-neg' : ''}`,
                'data-points-delta': String(d),
                onClick: () => applyDelta(d),
              },
              d > 0 ? `+${d}` : String(d)
            )
          )
        ),
        h(
          'div',
          { class: 'bg-points-custom-row' },
          customInp,
          h(
            'button',
            {
              type: 'button',
              class: 'vnext-pill-btn',
              onClick: () => {
                const v = Number(customInp.value);
                if (Number.isFinite(v) && v !== 0) applyDelta(v);
              },
            },
            trText('Aplicar', 'Add')
          )
        )
      )
    );
  });
  box.appendChild(boardGrid);

  // Historial de rondas con Deshacer
  if (st.rounds.length > 0) {
    box.appendChild(
      h(
        'div',
        { class: 'bg-rounds-bar' },
        h(
          'span',
          { class: 'bg-rounds-preview' },
          `${trText('Últimas jugadas', 'Recent')}: `,
          st.rounds
            .slice(0, 5)
            .map((r) => `${r.playerName} ${r.delta > 0 ? '+' : ''}${r.delta}`)
            .join(' · ')
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'vnext-pill-btn',
            'data-points-undo': '1',
            onClick: () => {
              const last = st.rounds.shift();
              if (last) {
                const pl = st.players.find((x) => x.id === last.playerId);
                if (pl) pl.score = Math.round((pl.score - last.delta) * 100) / 100;
              }
              repaint();
            },
          },
          iconSvg('repeat', 14),
          h('span', null, trText('Deshacer', 'Undo'))
        )
      )
    );
  }

  // Cierre conectado
  box.appendChild(
    h(
      'div',
      { class: 'bg-scorer-footer' },
      h(
        'button',
        {
          type: 'button',
          class: 'vnext-pill-btn',
          onClick: () => {
            st.players.forEach((p) => {
              p.score = 0;
            });
            st.rounds = [];
            st.lastSavedMatch = null;
            repaint();
          },
        },
        trText('Reiniciar', 'Reset')
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'vnext-pill-btn is-accent',
          'data-scorer-finish-btn': 'points',
          onClick: async () => {
            const gName = (st.gameName || '').trim() || trText('Partida de puntos', 'Points game');
            const targetBest =
              st.winCondition === 'highest'
                ? Math.max(...st.players.map((p) => p.score))
                : Math.min(...st.players.map((p) => p.score));
            try {
              const res = await dispatchAction(
                'boardgames.match.save',
                {
                  game_id: st.gameId || undefined,
                  game_name: gName,
                  date: todayIso(),
                  mode: 'points',
                  win_condition: st.winCondition,
                  players: st.players.map((p) => ({
                    contact_id: p.contact_id || undefined,
                    name: p.name,
                    score: p.score,
                    is_winner: p.score === targetBest,
                  })),
                  notes: `${st.rounds.length} rondas (${st.winCondition === 'highest' ? 'mayor gana' : 'menor gana'})`,
                },
                { recordUndo: false }
              );
              st.lastSavedMatch = res?.data?.match || res?.match || { game_name: gName, players: st.players };
              showToast(trText(`Partida "${gName}" guardada en Historial.`, `Match "${gName}" saved to History.`), 'success', 2400);
              repaint();
            } catch (err) {
              showToast(err?.message || trText('Error al guardar.', 'Save failed.'), 'error');
            }
          },
        },
        lucideIcon('check-circle-2', 15),
        h('span', null, trText('Finalizar y guardar partida', 'Finish & save match'))
      )
    )
  );

  root.appendChild(box);
}

// --- MODO 2: ANOTADOR DE TRUCO (FÓSFOROS SVG EN CAJITAS DE 5, A 15 | A 30) ---
function renderTrucoScorer(root, friends, repaint) {
  const st = _trucoState;
  const box = h('section', { class: 'bg-scorer-stage', 'data-scorer-panel': 'truco' });

  const banner = buildPostSaveVaquitaBanner(st.lastSavedMatch, () => {
    st.lastSavedMatch = null;
    repaint();
  });
  if (banner) box.appendChild(banner);

  // Selector A 15 | A 30
  box.appendChild(
    h(
      'div',
      { class: 'bg-truco-top' },
      h(
        'div',
        { class: 'uc-preset-chips', 'data-truco-target-pills': '1' },
        ...[15, 30].map((t) =>
          h(
            'button',
            {
              type: 'button',
              class: `uc-chip vnext-num${st.target === t ? ' is-active' : ''}`,
              'data-truco-target': String(t),
              onClick: () => {
                st.target = t;
                st.teamA.score = Math.min(t, st.teamA.score);
                st.teamB.score = Math.min(t, st.teamB.score);
                repaint();
              },
            },
            `A ${t}`
          )
        )
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'vnext-pill-btn',
          onClick: () => {
            st.teamA.score = 0;
            st.teamB.score = 0;
            st.history = [];
            st.lastSavedMatch = null;
            repaint();
          },
        },
        trText('Reiniciar', 'Reset')
      )
    )
  );

  const renderTeamCol = (side, team) => {
    const won = team.score >= st.target;
    const nameInp = h('input', {
      type: 'text',
      class: 'bg-truco-team-inp',
      value: team.name,
      'data-truco-team-name': side,
      onChange: (e) => {
        team.name = e.target.value.trim() || (side === 'A' ? 'Nosotros' : 'Ellos');
      },
    });
    const bump = (delta) => {
      const next = Math.max(0, Math.min(st.target, team.score + delta));
      if (next === team.score) return;
      team.score = next;
      st.history.unshift({ side, delta });
      repaint();
    };
    return h(
      'div',
      { class: `bg-truco-col${won ? ' is-winner' : ''}`, 'data-truco-side': side },
      h(
        'div',
        { class: 'bg-truco-col-head' },
        nameInp,
        h('strong', { class: 'bg-truco-score-num vnext-num', 'data-truco-score': side }, `${team.score} / ${st.target}`),
        won ? h('span', { class: 'bg-leader-badge' }, '🏆 ', trText('¡Ganaron!', 'Winners!')) : null
      ),
      friends.length > 0
        ? h(
            'div',
            { class: 'uc-preset-chips', style: { justifyContent: 'center' } },
            ...friends.slice(0, 4).map((f) =>
              h(
                'button',
                {
                  type: 'button',
                  class: `uc-chip${team.contact_id === f.id ? ' is-active' : ''}`,
                  onClick: () => {
                    team.name = f.name;
                    team.contact_id = f.id;
                    repaint();
                  },
                },
                f.name
              )
            )
          )
        : null,
      buildTrucoColumnVisual(team.score, st.target),
      h(
        'div',
        { class: 'bg-truco-btns' },
        h(
          'button',
          {
            type: 'button',
            class: 'bg-truco-big-btn is-minus',
            'data-truco-minus': side,
            onClick: () => bump(-1),
          },
          '−1'
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'bg-truco-big-btn is-plus',
            'data-truco-plus': side,
            onClick: () => bump(1),
          },
          '+1'
        )
      )
    );
  };

  box.appendChild(
    h(
      'div',
      { class: 'bg-truco-board', 'data-truco-board': '1' },
      renderTeamCol('A', st.teamA),
      renderTeamCol('B', st.teamB)
    )
  );

  box.appendChild(
    h(
      'div',
      { class: 'bg-scorer-footer' },
      h(
        'button',
        {
          type: 'button',
          class: 'vnext-pill-btn is-accent',
          'data-scorer-finish-btn': 'truco',
          onClick: async () => {
            const aWon = st.teamA.score >= st.teamB.score;
            const bWon = st.teamB.score >= st.teamA.score;
            try {
              const res = await dispatchAction(
                'boardgames.match.save',
                {
                  game_name: 'Truco',
                  date: todayIso(),
                  mode: 'truco',
                  win_condition: 'highest',
                  players: [
                    { contact_id: st.teamA.contact_id || undefined, name: st.teamA.name, score: st.teamA.score, is_winner: aWon },
                    { contact_id: st.teamB.contact_id || undefined, name: st.teamB.name, score: st.teamB.score, is_winner: bWon },
                  ],
                  notes: `Truco a ${st.target} (${st.teamA.score} - ${st.teamB.score})`,
                },
                { recordUndo: false }
              );
              st.lastSavedMatch = res?.data?.match || res?.match || { game_name: 'Truco', players: [st.teamA, st.teamB] };
              showToast(trText('Partida de Truco guardada en Historial.', 'Truco match saved to History.'), 'success', 2400);
              repaint();
            } catch (err) {
              showToast(err?.message || trText('Error al guardar.', 'Save failed.'), 'error');
            }
          },
        },
        lucideIcon('check-circle-2', 15),
        h('span', null, trText('Finalizar y guardar partida', 'Finish & save match'))
      )
    )
  );

  root.appendChild(box);
}

// --- MODO 3: ANOTADOR DE GENERALA (2-6 JUGADORES, 11 CATEGORÍAS CLÁSICAS) ---
function getGeneralaTotal(player) {
  let sum = 0;
  for (const row of GENERALA_ROWS) {
    const val = player.cells?.[row.id];
    if (typeof val === 'number' && Number.isFinite(val)) sum += val;
  }
  return sum;
}

function openGeneralaCellPicker(player, row, onPicked) {
  const btns = [];
  if (row.type === 'num') {
    for (let dice = 1; dice <= 5; dice++) {
      const pts = dice * row.face;
      btns.push(
        h(
          'button',
          {
            type: 'button',
            class: 'bg-gen-pick-btn vnext-num',
            'data-gen-pick-val': String(pts),
            onClick: () => {
              player.cells[row.id] = pts;
              closeModal();
              onPicked();
            },
          },
          h('strong', null, `${pts}`),
          h('span', null, `${dice} ${dice === 1 ? 'dado' : 'dados'}`)
        )
      );
    }
  } else {
    btns.push(
      h(
        'button',
        {
          type: 'button',
          class: 'bg-gen-pick-btn vnext-num',
          'data-gen-pick-val': String(row.armada),
          onClick: () => {
            player.cells[row.id] = row.armada;
            closeModal();
            onPicked();
          },
        },
        h('strong', null, `${row.armada}`),
        h('span', null, trText('Armada', 'Standard'))
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'bg-gen-pick-btn is-servida vnext-num',
          'data-gen-pick-val': String(row.servida),
          onClick: () => {
            player.cells[row.id] = row.servida;
            closeModal();
            onPicked();
          },
        },
        h('strong', null, `${row.servida}`),
        h('span', null, trText('Servida ⭐', 'First roll ⭐'))
      )
    );
  }

  btns.push(
    h(
      'button',
      {
        type: 'button',
        class: 'bg-gen-pick-btn is-cross',
        'data-gen-pick-val': 'cross',
        onClick: () => {
          player.cells[row.id] = 'X';
          closeModal();
          onPicked();
        },
      },
      h('strong', null, '✕'),
      h('span', null, trText('Tachar', 'Scratch'))
    ),
    h(
      'button',
      {
        type: 'button',
        class: 'bg-gen-pick-btn is-clear',
        'data-gen-pick-val': 'clear',
        onClick: () => {
          delete player.cells[row.id];
          closeModal();
          onPicked();
        },
      },
      h('strong', null, '↺'),
      h('span', null, trText('Borrar', 'Clear'))
    )
  );

  openModal({
    title: `${row.label} · ${player.name}`,
    width: '420px',
    body: h('div', { class: 'bg-gen-picker-grid', 'data-generala-picker': '1' }, ...btns),
    footer: [
      h('button', { type: 'button', class: 'vnext-pill-btn', onClick: () => closeModal() }, trText('Cerrar', 'Close')),
    ],
  });
}

function renderGeneralaScorer(root, friends, repaint) {
  const st = _generalaState;
  const box = h('section', { class: 'bg-scorer-stage', 'data-scorer-panel': 'generala' });

  const banner = buildPostSaveVaquitaBanner(st.lastSavedMatch, () => {
    st.lastSavedMatch = null;
    repaint();
  });
  if (banner) box.appendChild(banner);

  // Barra superior: agregar jugadores (2 a 6) desde Contactos Amistosos o rápido
  box.appendChild(
    h(
      'div',
      { class: 'bg-truco-top' },
      h(
        'div',
        { class: 'vq-friend-chips' },
        ...friends.map((f) => {
          const has = st.players.some((p) => p.contact_id === f.id);
          return h(
            'button',
            {
              type: 'button',
              class: `vq-friend-chip${has ? ' is-active' : ''}`,
              onClick: () => {
                const idx = st.players.findIndex((p) => p.contact_id === f.id);
                if (idx >= 0 && st.players.length > 2) st.players.splice(idx, 1);
                else if (idx < 0 && st.players.length < 6) {
                  st.players.push({ id: `gf-${f.id}`, contact_id: f.id, name: f.name, cells: {} });
                }
                repaint();
              },
            },
            `${has ? '✓' : '+'} ${f.name}`
          );
        }),
        st.players.length < 6
          ? h(
              'button',
              {
                type: 'button',
                class: 'vnext-pill-btn',
                'data-generala-add-player': '1',
                onClick: () => {
                  if (st.players.length < 6) {
                    st.players.push({ id: `gp-${Date.now()}`, contact_id: null, name: `Jugador ${st.players.length + 1}`, cells: {} });
                    repaint();
                  }
                },
              },
              trText('+ Jugador (máx. 6)', '+ Player (max 6)')
            )
          : null
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'vnext-pill-btn',
          onClick: () => {
            st.players.forEach((p) => {
              p.cells = {};
            });
            st.lastSavedMatch = null;
            repaint();
          },
        },
        trText('Reiniciar grilla', 'Reset sheet')
      )
    )
  );

  // Calcular totales y puntero
  const totals = st.players.map((p) => getGeneralaTotal(p));
  const maxTot = Math.max(...totals, 0);

  const table = h('table', { class: 'bg-generala-table', 'data-generala-grid': '1' });
  const theadRow = h(
    'tr',
    null,
    h('th', { class: 'bg-gen-cat-th' }, trText('Categoría', 'Category')),
    ...st.players.map((p, idx) => {
      const isLeader = maxTot > 0 && totals[idx] === maxTot;
      const inp = h('input', {
        type: 'text',
        class: 'bg-gen-name-inp',
        value: p.name,
        onChange: (e) => {
          p.name = e.target.value.trim() || `Jugador ${idx + 1}`;
        },
      });
      return h(
        'th',
        { class: isLeader ? 'is-leader' : '' },
        h(
          'div',
          { class: 'bg-gen-th-inner' },
          inp,
          st.players.length > 2
            ? h(
                'button',
                {
                  type: 'button',
                  class: 'uc-icon-btn',
                  onClick: () => {
                    st.players.splice(idx, 1);
                    repaint();
                  },
                },
                '×'
              )
            : null
        )
      );
    })
  );
  table.appendChild(h('thead', null, theadRow));

  const tbody = h('tbody');
  GENERALA_ROWS.forEach((row) => {
    const tr = h(
      'tr',
      null,
      h('td', { class: 'bg-gen-cat-td' }, row.label),
      ...st.players.map((p, pIdx) => {
        const val = p.cells?.[row.id];
        const display = val === 'X' ? '✕' : val != null ? String(val) : '·';
        const cls = val === 'X' ? 'is-crossed' : val != null ? 'is-filled' : '';
        return h(
          'td',
          null,
          h(
            'button',
            {
              type: 'button',
              class: `bg-gen-cell-btn vnext-num ${cls}`.trim(),
              'data-gen-cell': `${pIdx}:${row.id}`,
              onClick: () => openGeneralaCellPicker(p, row, () => repaint()),
            },
            display
          )
        );
      })
    );
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);

  // Fila de totales en vivo destacando al puntero
  const tfoot = h(
    'tfoot',
    null,
    h(
      'tr',
      null,
      h('td', { class: 'bg-gen-total-label' }, trText('TOTAL', 'TOTAL')),
      ...st.players.map((p, idx) => {
        const tot = totals[idx];
        const isLeader = maxTot > 0 && tot === maxTot;
        return h(
          'td',
          { class: `bg-gen-total-cell vnext-num${isLeader ? ' is-leader' : ''}`, 'data-gen-total': String(idx) },
          isLeader ? `👑 ${tot}` : String(tot)
        );
      })
    )
  );
  table.appendChild(tfoot);
  box.appendChild(h('div', { class: 'bg-generala-scroll' }, table));

  box.appendChild(
    h(
      'div',
      { class: 'bg-scorer-footer' },
      h(
        'button',
        {
          type: 'button',
          class: 'vnext-pill-btn is-accent',
          'data-scorer-finish-btn': 'generala',
          onClick: async () => {
            const best = Math.max(...st.players.map((p) => getGeneralaTotal(p)));
            try {
              const res = await dispatchAction(
                'boardgames.match.save',
                {
                  game_name: 'Generala',
                  date: todayIso(),
                  mode: 'generala',
                  win_condition: 'highest',
                  players: st.players.map((p) => {
                    const sc = getGeneralaTotal(p);
                    return {
                      contact_id: p.contact_id || undefined,
                      name: p.name,
                      score: sc,
                      is_winner: sc === best,
                    };
                  }),
                  notes: `Generala (${st.players.length} jugadores)`,
                },
                { recordUndo: false }
              );
              st.lastSavedMatch = res?.data?.match || res?.match || { game_name: 'Generala', players: st.players };
              showToast(trText('Partida de Generala guardada en Historial.', 'Generala match saved to History.'), 'success', 2400);
              repaint();
            } catch (err) {
              showToast(err?.message || trText('Error al guardar.', 'Save failed.'), 'error');
            }
          },
        },
        lucideIcon('check-circle-2', 15),
        h('span', null, trText('Finalizar y guardar partida', 'Finish & save match'))
      )
    )
  );

  root.appendChild(box);
}
