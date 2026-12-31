/**
 * APEX vNext — Submódulo de Finanzas: Archivo Mensual (Carpeta de Meses + Arrastre de Saldo Inicial)
 * - Guarda snapshots mensuales en `treasury.monthly_archives` sin borrar NUNCA movimientos previos.
 * - Reconstruye al vuelo todos los meses existentes en `treasury.transactions` para consultar cualquier mes pasado.
 * - Calcula el Saldo Inicial de cada mes como el arrastre exacto del saldo de cierre del mes anterior.
 */

import { clear, h } from '../../dom.js';
import { dispatchAction, store } from '../../state.js';
import { showToast } from '../../components/toast.js';
import { lucideIcon } from '../../components/capsule-list.js';
import { lottieIcon } from '../../components/lottie-icon.js';
import { safeInt, trText } from './icons.js';

const MONTH_NAMES_ES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];
const MONTH_NAMES_EN = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

let _selectedArchiveYm = null;
let _selectedArchiveYear = 'all';
let _autoRolloverCheckedKey = '';

export function currentCalendarYm() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function formatYmLabel(ym) {
  const clean = String(ym || '').slice(0, 7);
  const m = clean.match(/^(\d{4})-(\d{2})$/);
  if (!m) return clean || trText('Mes actual', 'Current month');
  const yr = m[1];
  const idx = Math.max(0, Math.min(11, Number(m[2]) - 1));
  const name = trText(MONTH_NAMES_ES[idx], MONTH_NAMES_EN[idx]);
  return `${name} ${yr}`;
}

function prevYmOf(ym) {
  const m = String(ym || '').match(/^(\d{4})-(\d{2})$/);
  if (!m) return '';
  let y = Number(m[1]);
  let mo = Number(m[2]) - 1;
  if (mo < 1) {
    mo = 12;
    y -= 1;
  }
  return `${y}-${String(mo).padStart(2, '0')}`;
}

/**
 * Calcula el arrastre exacto (Saldo inicial al 1° del mes y Saldo de cierre al fin del mes)
 * para cualquier mes `ym` (YYYY-MM), sin modificar ni borrar ninguna transacción histórica.
 */
export function computeMonthCarryover(tr, subAccounts, ym) {
  const cleanYm = String(ym || currentCalendarYm()).slice(0, 7);
  const cutoffStart = `${cleanYm}-01`;
  const accounts = Array.isArray(subAccounts) && subAccounts.length > 0
    ? subAccounts
    : [
        { id: 'Banco', name: 'Banco / MercadoPago', initial_cents: safeInt(tr?.opening_balance_cents, 0), color: '#38BDF8' },
        { id: 'Efectivo', name: 'Efectivo', initial_cents: 0, color: '#34D399' },
        { id: 'Ahorro', name: 'Ahorro / Inversión', initial_cents: 0, color: '#A78BFA' },
      ];
  const defaultAccId = accounts[0]?.id || 'Banco';

  const accountOpening = {};
  for (const acc of accounts) {
    accountOpening[acc.id] = safeInt(acc.initial_cents, 0);
  }

  const allTx = (Array.isArray(tr?.transactions) ? tr.transactions : []).filter((t) => t && !t.deleted_at);

  // 1) Sumar todas las transacciones estrictamente anteriores al mes
  let priorTxCount = 0;
  for (const tx of allTx) {
    const dt = String(tx.date || '').slice(0, 10);
    if (!dt || dt >= cutoffStart) continue;
    priorTxCount += 1;
    const amt = safeInt(tx.amount_cents, 0);
    const accId = tx.account_id || defaultAccId;
    if (tx.kind === 'transfer') {
      accountOpening[accId] = (accountOpening[accId] || 0) - amt;
      if (tx.target_account_id) {
        accountOpening[tx.target_account_id] = (accountOpening[tx.target_account_id] || 0) + amt;
      }
    } else if (tx.kind === 'income') {
      accountOpening[accId] = (accountOpening[accId] || 0) + amt;
    } else {
      accountOpening[accId] = (accountOpening[accId] || 0) - amt;
    }
  }

  // 2) Sumar movimientos propios del mes
  const accountClosing = { ...accountOpening };
  const monthTxs = [];
  let incomeCents = 0;
  let expenseCents = 0;
  const catTotals = new Map();

  for (const tx of allTx) {
    if (!String(tx.date || '').startsWith(cleanYm)) continue;
    monthTxs.push(tx);
    const amt = Math.max(0, safeInt(tx.amount_cents, 0));
    const accId = tx.account_id || defaultAccId;
    if (tx.kind === 'transfer') {
      accountClosing[accId] = (accountClosing[accId] || 0) - amt;
      if (tx.target_account_id) {
        accountClosing[tx.target_account_id] = (accountClosing[tx.target_account_id] || 0) + amt;
      }
    } else if (tx.kind === 'income') {
      incomeCents += amt;
      accountClosing[accId] = (accountClosing[accId] || 0) + amt;
    } else {
      expenseCents += amt;
      accountClosing[accId] = (accountClosing[accId] || 0) - amt;
      const catKey = String(tx.custom_category || tx.category || 'general').trim() || 'general';
      catTotals.set(catKey, (catTotals.get(catKey) || 0) + amt);
    }
  }

  monthTxs.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  const openingTotalCents = Object.values(accountOpening).reduce((s, v) => s + v, 0);
  const closingTotalCents = Object.values(accountClosing).reduce((s, v) => s + v, 0);
  const netCents = incomeCents - expenseCents;
  const savingsRate = incomeCents > 0 ? Math.round((netCents / incomeCents) * 100) : 0;
  const topCategories = [...catTotals.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([id, total_cents]) => ({ id, name: id, total_cents }));

  return {
    ym: cleanYm,
    priorTxCount,
    openingTotalCents,
    closingTotalCents,
    incomeCents,
    expenseCents,
    netCents,
    savingsRate,
    txCount: monthTxs.length,
    monthTxs,
    accountOpening,
    accountClosing,
    topCategories,
  };
}

/**
 * Al ingresar a un nuevo mes, archiva automáticamente los meses pasados pendientes en segundo plano
 * sin borrar ninguna transacción ni romper datos de versiones anteriores.
 */
export function maybeTriggerAutoMonthRollover(tr) {
  if (!tr || typeof tr !== 'object') return;
  const currYm = currentCalendarYm();
  const activeMonth = String(tr.active_month || '');
  const savedSet = new Set(
    (Array.isArray(tr.monthly_archives) ? tr.monthly_archives : [])
      .map((a) => String(a?.ym || ''))
      .filter(Boolean)
  );
  const pastUnarchived = (Array.isArray(tr.transactions) ? tr.transactions : []).some((tx) => {
    if (!tx || tx.deleted_at) return false;
    const m = String(tx.date || '').slice(0, 7);
    return m.length === 7 && m < currYm && !savedSet.has(m);
  });
  const needsRollover = (activeMonth && activeMonth < currYm) || pastUnarchived;
  if (!needsRollover) return;

  const dedupeKey = `${currYm}|${activeMonth}|${savedSet.size}`;
  if (_autoRolloverCheckedKey === dedupeKey) return;
  _autoRolloverCheckedKey = dedupeKey;

  void dispatchAction(
    'treasury.month.rollover',
    { target_ym: currYm, refresh_previous: Boolean(activeMonth && activeMonth < currYm) },
    { recordUndo: false, silent: true }
  ).catch(() => {});
}

/**
 * Banda compacta para Movimientos: muestra el Saldo Inicial del mes actual (arrastre del cierre anterior).
 */
export function buildCurrentMonthOpeningStrip({
  tr,
  subAccounts,
  anchorYm,
  formatMoney,
  privacy = Boolean(store.privacyMode),
  onOpenArchive,
} = {}) {
  const ym = String(anchorYm || currentCalendarYm()).slice(0, 7);
  const carry = computeMonthCarryover(tr, subAccounts, ym);
  const fmt = (c) => (privacy ? '••••' : formatMoney(c));
  const prevLabel = formatYmLabel(prevYmOf(ym));

  return h(
    'section',
    {
      class: 'visual-section-card apex-month-opening-strip',
      'data-month-opening-strip': ym,
    },
    h(
      'div',
      { class: 'apex-month-opening-head' },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '10px', minWidth: '0' } },
        lottieIcon('archive_folder', { size: 22, trigger: 'hover' }),
        h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: '2px', minWidth: '0' } },
          h(
            'strong',
            { style: { fontSize: '13px', color: 'var(--text-primary)' } },
            trText(
              `Saldo inicial de ${formatYmLabel(ym)}`,
              `Opening balance for ${formatYmLabel(ym)}`
            )
          ),
          h(
            'span',
            { class: 'sub-hint', style: { fontSize: '11.5px' } },
            carry.priorTxCount > 0
              ? trText(
                  `Arrastre automático desde ${prevLabel} · historial intacto en Archivo Mensual`,
                  `Automatic carry-over from ${prevLabel} · history preserved in Monthly Archive`
                )
              : trText(
                  'Saldo base configurado en tus cuentas',
                  'Base opening balance from your accounts'
                )
          )
        )
      ),
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' } },
        h(
          'span',
          { class: 'mono', style: { fontSize: '15px', fontWeight: '800', color: carry.openingTotalCents >= 0 ? '#34D399' : '#FB7185' } },
          fmt(carry.openingTotalCents)
        ),
        typeof onOpenArchive === 'function'
          ? h(
              'button',
              {
                type: 'button',
                class: 'vnext-pill-btn',
                'data-open-monthly-archive': '1',
                onClick: () => onOpenArchive(),
              },
              lucideIcon('folder', 13),
              h('span', null, trText('Archivo Mensual →', 'Monthly Archive →'))
            )
          : null
      )
    ),
    subAccounts.length > 0
      ? h(
          'div',
          { class: 'apex-month-opening-accounts' },
          ...subAccounts.map((acc) => {
            const openVal = safeInt(carry.accountOpening[acc.id], 0);
            return h(
              'span',
              { class: 'apex-month-acc-chip' },
              h('span', { class: 'apex-month-acc-dot', style: { background: acc.color || '#38BDF8' } }),
              h('span', null, acc.name || acc.id),
              h('strong', { class: 'mono' }, fmt(openVal))
            );
          })
        )
      : null
  );
}

/**
 * Vista completa de la sección Finanzas -> Archivo Mensual (subTab: 'archive').
 */
export function buildMonthlyArchiveView({
  tr,
  subAccounts,
  anchorYm,
  scopedPortfolioCents = 0,
  formatMoney,
  onRefresh,
  onOpenMonthlyClosing,
} = {}) {
  const privacy = Boolean(store.privacyMode);
  const fmt = (c) => (privacy ? '••••' : formatMoney(c));
  const currYm = currentCalendarYm();
  const savedArchives = Array.isArray(tr?.monthly_archives) ? tr.monthly_archives : [];
  const savedByYm = new Map(savedArchives.filter((a) => a && a.ym).map((a) => [String(a.ym), a]));

  // Recolectar TODOS los meses: archivados + todos los meses con transacciones + mes actual
  const ymSet = new Set([currYm]);
  if (anchorYm && /^\d{4}-\d{2}$/.test(anchorYm)) ymSet.add(anchorYm);
  for (const a of savedArchives) {
    if (a && a.ym) ymSet.add(String(a.ym).slice(0, 7));
  }
  for (const tx of Array.isArray(tr?.transactions) ? tr.transactions : []) {
    if (!tx || tx.deleted_at) continue;
    const m = String(tx.date || '').slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(m)) ymSet.add(m);
  }

  const allMonths = [...ymSet].sort((a, b) => b.localeCompare(a));
  const years = [...new Set(allMonths.map((m) => m.slice(0, 4)))].sort((a, b) => b.localeCompare(a));
  if (_selectedArchiveYear !== 'all' && !years.includes(_selectedArchiveYear)) {
    _selectedArchiveYear = 'all';
  }
  const visibleMonths = _selectedArchiveYear === 'all'
    ? allMonths
    : allMonths.filter((m) => m.startsWith(`${_selectedArchiveYear}-`));

  if (!_selectedArchiveYm || !visibleMonths.includes(_selectedArchiveYm)) {
    _selectedArchiveYm = visibleMonths[0] || currYm;
  }

  // Mapa de nombres de cuenta y categoría
  const accNameById = new Map((subAccounts || []).map((a) => [a.id, a.name || a.id]));
  const catNameById = new Map((Array.isArray(tr?.categories) ? tr.categories : []).map((c) => [c.id, c.name || c.id]));

  const root = h('div', { class: 'apex-archive-root', 'data-finance-monthly-archive': '1' });
  const detailHost = h('div', { class: 'apex-archive-detail-host' });
  const gridHost = h('div', { class: 'apex-month-folders-grid' });

  const monthDataCache = new Map();
  const getMonthBundle = (ym) => {
    if (monthDataCache.has(ym)) return monthDataCache.get(ym);
    const live = computeMonthCarryover(tr, subAccounts, ym);
    const saved = savedByYm.get(ym) || null;
    const bundle = {
      ...live,
      isCurrent: ym === currYm,
      isArchived: Boolean(saved),
      closedAt: saved?.closed_at || null,
      notes: String(saved?.notes || ''),
    };
    monthDataCache.set(ym, bundle);
    return bundle;
  };

  let txSearchQuery = '';
  let txKindFilter = 'all';

  const renderDetail = () => {
    clear(detailHost);
    const selYm = _selectedArchiveYm || currYm;
    const b = getMonthBundle(selYm);

    const noteInput = h('textarea', {
      class: 'input',
      rows: '2',
      maxlength: '2000',
      placeholder: trText('Notas o aprendizajes de este mes (opcional)...', 'Notes or takeaways for this month (optional)...'),
      value: b.notes,
      style: { resize: 'vertical', minHeight: '54px' },
    });

    const txListHost = h('div', { class: 'apex-archive-tx-list' });
    const renderTxList = () => {
      clear(txListHost);
      const q = txSearchQuery.trim().toLowerCase();
      const filtered = b.monthTxs.filter((tx) => {
        if (txKindFilter !== 'all' && tx.kind !== txKindFilter) return false;
        if (!q) return true;
        const hay = `${tx.concept || ''} ${tx.category || ''} ${tx.custom_category || ''} ${accNameById.get(tx.account_id) || ''}`.toLowerCase();
        return hay.includes(q);
      });

      if (!filtered.length) {
        txListHost.appendChild(
          h(
            'div',
            { class: 'sub-hint', style: { padding: '14px', borderRadius: '12px', background: 'var(--bg-inset)' } },
            trText('Sin movimientos para este filtro en este mes.', 'No transactions match this filter in this month.')
          )
        );
        return;
      }

      for (const tx of filtered) {
        const isInc = tx.kind === 'income';
        const isTrf = tx.kind === 'transfer';
        const sign = isInc ? '+' : isTrf ? '⇄ ' : '-';
        const amtCls = isInc ? 'is-inc' : isTrf ? 'is-trf' : 'is-exp';
        const catLbl = tx.custom_category || catNameById.get(tx.category) || tx.category || trText('General', 'General');
        const accLbl = accNameById.get(tx.account_id) || tx.account_id || trText('Cuenta', 'Account');
        txListHost.appendChild(
          h(
            'div',
            { class: 'apex-archive-tx-row' },
            h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', gap: '2px', minWidth: '0', flex: '1 1 200px' } },
              h('strong', { style: { fontSize: '12.5px', overflowWrap: 'anywhere' } }, tx.concept || catLbl),
              h('span', { class: 'sub-hint mono', style: { fontSize: '11px' } }, `${String(tx.date || '').slice(0, 10)} · ${catLbl} · ${accLbl}`)
            ),
            h('strong', { class: `mono apex-archive-tx-amt ${amtCls}` }, `${sign}${fmt(safeInt(tx.amount_cents, 0))}`)
          )
        );
      }
    };
    renderTxList();

    const searchIn = h('input', {
      type: 'search',
      class: 'input',
      placeholder: trText('Filtrar movimientos del mes...', 'Filter month movements...'),
      value: txSearchQuery,
      style: { maxWidth: '260px' },
    });
    searchIn.addEventListener('input', () => {
      txSearchQuery = searchIn.value;
      renderTxList();
    });

    const maxCatCents = b.topCategories[0]?.total_cents || 1;

    detailHost.appendChild(
      h(
        'section',
        { class: 'visual-section-card apex-month-detail-panel', 'data-archive-detail-ym': selYm },
        h(
          'div',
          { class: 'apex-archive-detail-head' },
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' } },
            lottieIcon('archive_folder', { size: 24, trigger: 'hover' }),
            h(
              'div',
              null,
              h('h3', { style: { margin: 0, fontSize: '16px' } }, formatYmLabel(selYm)),
              h(
                'span',
                { class: 'sub-hint mono', style: { fontSize: '11.5px' } },
                `${selYm} · ${b.txCount} ${trText('movimientos', 'movements')}${b.isArchived ? ` · ${trText('Instantánea guardada', 'Snapshot saved')}` : ''}`
              )
            )
          ),
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
            typeof onOpenMonthlyClosing === 'function'
              ? h(
                  'button',
                  {
                    type: 'button',
                    class: 'vnext-pill-btn',
                    'data-archive-open-closing': selYm,
                    onClick: () =>
                      onOpenMonthlyClosing({
                        tr,
                        anchorYm: selYm,
                        scopedLiquidityCents: b.closingTotalCents,
                        scopedPortfolioCents,
                        formatMoney,
                        privacy,
                      }),
                  },
                  lucideIcon('calendar', 14),
                  h('span', null, trText('Cierre del mes (PNG)', 'Month close (PNG)'))
                )
              : null,
            h(
              'button',
              {
                type: 'button',
                class: 'vnext-pill-btn is-accent',
                'data-archive-save-snapshot': selYm,
                onClick: async () => {
                  try {
                    await dispatchAction(
                      'treasury.month.archive',
                      { ym: selYm, notes: noteInput.value.trim(), auto_archived: false },
                      { recordUndo: false }
                    );
                    showToast(
                      trText(`Carpeta ${formatYmLabel(selYm)} guardada en el archivo.`, `${formatYmLabel(selYm)} archived.`),
                      'success',
                      2200
                    );
                    onRefresh?.();
                  } catch (err) {
                    showToast(err?.message || trText('No se pudo archivar el mes.', 'Could not archive month.'), 'error');
                  }
                },
              },
              lucideIcon('check', 14),
              h('span', null, b.isArchived ? trText('Actualizar archivo', 'Update archive') : trText('Guardar en archivo', 'Save to archive'))
            )
          )
        ),

        // 4 KPIs contables del mes: Saldo inicial -> Ingresos -> Gastos -> Saldo final
        h(
          'div',
          { class: 'apex-archive-kpi-grid' },
          h(
            'div',
            { class: 'apex-archive-kpi' },
            h('span', { class: 'apex-archive-kpi-lbl' }, trText('Saldo inicial (1° del mes)', 'Opening balance (1st)')),
            h('strong', { class: 'apex-archive-kpi-val mono' }, fmt(b.openingTotalCents))
          ),
          h(
            'div',
            { class: 'apex-archive-kpi' },
            h('span', { class: 'apex-archive-kpi-lbl' }, trText('Ingresos del mes', 'Monthly income')),
            h('strong', { class: 'apex-archive-kpi-val mono', style: { color: '#34D399' } }, `+${fmt(b.incomeCents)}`)
          ),
          h(
            'div',
            { class: 'apex-archive-kpi' },
            h('span', { class: 'apex-archive-kpi-lbl' }, trText('Gastos del mes', 'Monthly expenses')),
            h('strong', { class: 'apex-archive-kpi-val mono', style: { color: '#FB7185' } }, `-${fmt(b.expenseCents)}`)
          ),
          h(
            'div',
            { class: 'apex-archive-kpi is-highlight' },
            h('span', { class: 'apex-archive-kpi-lbl' }, trText('Saldo al cierre (arrastre)', 'Closing balance (carry-over)')),
            h('strong', { class: 'apex-archive-kpi-val mono', style: { color: b.closingTotalCents >= 0 ? '#38BDF8' : '#FB7185' } }, fmt(b.closingTotalCents)),
            h('span', { class: 'sub-hint mono', style: { fontSize: '11px' } }, `${trText('Neto', 'Net')}: ${b.netCents >= 0 ? '+' : ''}${fmt(b.netCents)} (${privacy ? '••%' : `${b.savingsRate}%`})`)
          )
        ),

        // Desglose por cuenta (Inicial -> Cierre)
        subAccounts.length > 0
          ? h(
              'div',
              { class: 'apex-archive-accounts-box' },
              h('strong', { style: { fontSize: '12px', color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.04em' } }, trText('Arrastre por cuenta (Saldo inicial → Cierre)', 'Per-account carry-over (Opening → Closing)')),
              h(
                'div',
                { class: 'apex-archive-acc-grid' },
                ...subAccounts.map((acc) => {
                  const op = safeInt(b.accountOpening[acc.id], 0);
                  const cl = safeInt(b.accountClosing[acc.id], 0);
                  const diff = cl - op;
                  return h(
                    'div',
                    { class: 'apex-archive-acc-card' },
                    h(
                      'div',
                      { style: { display: 'flex', alignItems: 'center', gap: '6px' } },
                      h('span', { class: 'apex-month-acc-dot', style: { background: acc.color || '#38BDF8' } }),
                      h('strong', { style: { fontSize: '12.5px' } }, acc.name || acc.id)
                    ),
                    h('div', { class: 'mono', style: { fontSize: '12px', color: 'var(--text-secondary)' } }, `${fmt(op)} → ${fmt(cl)}`),
                    h(
                      'span',
                      { class: 'mono', style: { fontSize: '11px', color: diff >= 0 ? '#34D399' : '#FB7185', fontWeight: '600' } },
                      `${diff >= 0 ? '+' : ''}${fmt(diff)}`
                    )
                  );
                })
              )
            )
          : null,

        // Top categorías del mes
        b.topCategories.length > 0
          ? h(
              'div',
              { class: 'apex-archive-cats-box' },
              h('strong', { style: { fontSize: '12px', color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.04em' } }, trText('Principales categorías de gasto', 'Top expense categories')),
              ...b.topCategories.map((cat) => {
                const pct = Math.max(4, Math.round((cat.total_cents / maxCatCents) * 100));
                const lbl = catNameById.get(cat.id) || cat.name || cat.id;
                return h(
                  'div',
                  { class: 'apex-archive-cat-row' },
                  h(
                    'div',
                    { style: { display: 'flex', justifyContent: 'space-between', fontSize: '12px', gap: '8px' } },
                    h('span', null, lbl),
                    h('strong', { class: 'mono' }, fmt(cat.total_cents))
                  ),
                  h('div', { class: 'apex-archive-cat-track' }, h('div', { class: 'apex-archive-cat-fill', style: { width: `${pct}%` } }))
                );
              })
            )
          : null,

        // Nota del mes
        h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
          h('label', { class: 'sub-hint', style: { fontSize: '11.5px', fontWeight: '600' } }, trText('Nota del mes', 'Month note')),
          noteInput
        ),

        // Movimientos del mes
        h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
          h(
            'div',
            { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
            h('strong', { style: { fontSize: '13px' } }, `${trText('Movimientos de', 'Movements in')} ${formatYmLabel(selYm)} (${b.txCount})`),
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
              searchIn,
              ...['all', 'income', 'expense', 'transfer'].map((k) =>
                h(
                  'button',
                  {
                    type: 'button',
                    class: `vnext-pill-btn${txKindFilter === k ? ' is-accent' : ''}`,
                    onClick: () => {
                      txKindFilter = k;
                      renderDetail();
                    },
                  },
                  k === 'all'
                    ? trText('Todos', 'All')
                    : k === 'income'
                      ? trText('Ingresos', 'Income')
                      : k === 'expense'
                        ? trText('Gastos', 'Expenses')
                        : trText('Transf.', 'Transf.')
                )
              )
            )
          ),
          txListHost
        )
      )
    );
  };

  const renderGrid = () => {
    clear(gridHost);
    for (const ym of visibleMonths) {
      const b = getMonthBundle(ym);
      const isSelected = ym === _selectedArchiveYm;
      const pillTxt = b.isCurrent
        ? trText('Mes actual', 'Current')
        : b.isArchived
          ? trText('Archivado', 'Archived')
          : trText('Histórico', 'History');
      const pillCls = b.isCurrent ? 'is-current' : b.isArchived ? 'is-archived' : 'is-history';
      const saveBarW = Math.max(0, Math.min(100, b.savingsRate > 0 ? b.savingsRate : 0));

      gridHost.appendChild(
        h(
          'button',
          {
            type: 'button',
            class: `apex-month-folder-card${isSelected ? ' is-selected' : ''}`,
            'data-month-folder': ym,
            onClick: () => {
              _selectedArchiveYm = ym;
              renderGrid();
              renderDetail();
            },
          },
          h(
            'div',
            { class: 'apex-folder-tab-row' },
            h('span', { class: 'apex-folder-tab-ear' }, ym),
            h('span', { class: `apex-folder-status ${pillCls}` }, pillTxt)
          ),
          h(
            'div',
            { class: 'apex-folder-body' },
            h(
              'div',
              { class: 'apex-folder-title-row' },
              h('span', { class: 'apex-folder-sheet-ico', 'aria-hidden': 'true' }, lucideIcon('folder', 18)),
              h('strong', { class: 'apex-folder-title' }, formatYmLabel(ym)),
              h('span', { class: 'sub-hint mono', style: { fontSize: '11px', marginLeft: 'auto' } }, `${b.txCount} mov.`)
            ),
            h(
              'div',
              { class: 'apex-folder-metrics' },
              h(
                'div',
                { class: 'apex-folder-metric-line' },
                h('span', { class: 'sub-hint' }, trText('Inicial', 'Opening')),
                h('span', { class: 'mono' }, fmt(b.openingTotalCents))
              ),
              h(
                'div',
                { class: 'apex-folder-metric-line' },
                h('span', { class: 'sub-hint' }, trText('Cierre', 'Closing')),
                h('strong', { class: 'mono', style: { color: b.closingTotalCents >= 0 ? '#38BDF8' : '#FB7185' } }, fmt(b.closingTotalCents))
              ),
              h(
                'div',
                { class: 'apex-folder-metric-line' },
                h('span', { class: 'sub-hint' }, trText('Neto mes', 'Month net')),
                h('strong', { class: 'mono', style: { color: b.netCents >= 0 ? '#34D399' : '#FB7185' } }, `${b.netCents >= 0 ? '+' : ''}${fmt(b.netCents)}`)
              )
            ),
            h(
              'div',
              { class: 'apex-folder-save-bar' },
              h('div', { class: 'apex-folder-save-fill', style: { width: `${saveBarW}%` } })
            )
          )
        )
      );
    }
  };

  const currCarry = getMonthBundle(currYm);

  const header = h(
    'section',
    { class: 'visual-section-card apex-archive-header' },
    h(
      'div',
      { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' } },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '12px' } },
        lottieIcon('archive_folder', { size: 32, trigger: 'loop' }),
        h(
          'div',
          null,
          h('h2', { style: { margin: 0, fontSize: '18px' } }, trText('Archivo Mensual', 'Monthly Archive')),
          h(
            'p',
            { class: 'sub-hint', style: { margin: '2px 0 0', fontSize: '12px' } },
            trText(
              'Explorá cualquier mes anterior con su historial completo. Al cambiar de mes, el saldo de cierre pasa como saldo inicial sin borrar datos previos.',
              'Browse any past month with full history. When entering a new month, closing balances roll over as opening balance without deleting past records.'
            )
          )
        )
      ),
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
        h(
          'button',
          {
            type: 'button',
            class: 'vnext-pill-btn is-accent',
            'data-archive-rollover-btn': '1',
            onClick: async () => {
              try {
                const res = await dispatchAction(
                  'treasury.month.rollover',
                  { target_ym: currYm, refresh_previous: true },
                  { recordUndo: false }
                );
                const count = Array.isArray(res?.archived_months) ? res.archived_months.length : 0;
                showToast(
                  count > 0
                    ? trText(`✓ ${count} mes(es) archivados y saldo inicial actualizado.`, `✓ ${count} month(s) archived and opening balance synced.`)
                    : trText('✓ Archivo mensual y arrastre de saldos al día.', '✓ Monthly archive and carry-over balances up to date.'),
                  'success',
                  2400
                );
                onRefresh?.();
              } catch (err) {
                showToast(err?.message || trText('No se pudo consolidar el archivo.', 'Could not consolidate archive.'), 'error');
              }
            },
          },
          lucideIcon('folder', 14),
          h('span', null, trText('Archivar meses anteriores', 'Archive past months'))
        )
      )
    ),
    h(
      'div',
      { class: 'apex-archive-toolbar' },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
        h(
          'button',
          {
            type: 'button',
            class: `vnext-pill-btn${_selectedArchiveYear === 'all' ? ' is-accent' : ''}`,
            onClick: () => {
              _selectedArchiveYear = 'all';
              onRefresh?.();
            },
          },
          `${trText('Todos', 'All')} (${allMonths.length})`
        ),
        ...years.map((yr) =>
          h(
            'button',
            {
              type: 'button',
              class: `vnext-pill-btn${_selectedArchiveYear === yr ? ' is-accent' : ''}`,
              onClick: () => {
                _selectedArchiveYear = yr;
                onRefresh?.();
              },
            },
            yr
          )
        )
      ),
      h(
        'span',
        { class: 'sub-hint mono', style: { fontSize: '12px' } },
        `${trText(`Arrastre a ${formatYmLabel(currYm)}`, `Carry-over into ${formatYmLabel(currYm)}`)}: ${fmt(currCarry.openingTotalCents)}`
      )
    )
  );

  renderGrid();
  renderDetail();

  root.append(header, gridHost, detailHost);
  return root;
}
