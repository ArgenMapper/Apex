/**
 * AEGIS — Submódulo de Finanzas: Puente Visual para Usuarios de Excel
 * - Cabecera explícita "Fórmula del Mes" con 2 resultados claros (Resultado del Mes + Saldo Libre Real Hoy)
 * - "Planilla Rápida del Mes" editable inline en 1 clic sin re-render completo (cero titileo),
 *   fila sticky TOTALES y exportación real a Excel (.xlsx 3 hojas con fórmulas =SUM) y CSV (';' + UTF-8 BOM).
 */

import { h } from '../../dom.js';
import { dispatchAction, formatCents } from '../../state.js';
import { showToast } from '../../components/toast.js';
import { financeIconSvg, safeInt, trText } from './icons.js';
import { getIncomeClassLabel, resolveTxIncomeClass } from './income-rules.js';

function downloadBlobFile(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  window.setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 150);
}

function base64ToUint8Array(b64) {
  const bin = window.atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

export async function saveCsvNativeWithDialog(filename, csvContent, toastLabel = '', rows = null) {
  const safeName = String(filename || 'AEGIS_Finanzas.csv');
  const withBom = String(csvContent || '').startsWith('\uFEFF') ? String(csvContent || '') : `\uFEFF${String(csvContent || '')}`;
  const payload = { filename: safeName, save_dialog: true };
  if (Array.isArray(rows) && rows.length > 0) {
    payload.rows = rows;
  } else {
    payload.csv_content = withBom;
  }
  try {
    const res = await dispatchAction('treasury.export_csv', payload, { recordUndo: false, silent: true });
    if (res?.cancelled) return { cancelled: true };
    if (res?.saved) {
      showToast(
        toastLabel || trText(`CSV guardado: ${res.filename}`, `CSV saved: ${res.filename}`),
        'success',
        {
          durationMs: 6500,
          actionLabel: trText('📂 Abrir carpeta', '📂 Open folder'),
          onAction: () =>
            dispatchAction(
              'window.open_folder',
              { file_path: res.file_path, folder_path: res.folder_path },
              { recordUndo: false, silent: true }
            ).catch(() => {}),
        }
      );
      return res;
    }
    if (res?.data_base64) {
      const bytes = base64ToUint8Array(res.data_base64);
      downloadBlobFile(new Blob([bytes], { type: 'text/csv;charset=utf-8;' }), res.filename || safeName);
      showToast(toastLabel || trText('Archivo CSV descargado.', 'CSV downloaded.'), 'success', 2400);
      return res;
    }
  } catch (_err) {
    // Fallback a descarga directa en entornos web sin diálogo nativo
  }
  downloadBlobFile(new Blob([withBom], { type: 'text/csv;charset=utf-8;' }), safeName);
  showToast(toastLabel || trText('Archivo CSV descargado.', 'CSV downloaded.'), 'success', 2400);
  return { cancelled: false, saved: false, filename: safeName };
}

/**
 * Exportación directa a libro binario Excel (.xlsx) reutilizable desde Panel Financiero y Planilla Rápida.
 */
export async function exportFinanceWorkbookXlsx({
  tr,
  ym,
  obligations = [],
  transactions = [],
  subAccounts = [],
  classifiedIncome = null,
  alreadyPaidCents = 0,
  initialPendingToPayCents = null,
  walletsBalanceCents = 0,
  resolveCatMeta = null,
  resolveDueState = null,
} = {}) {
  const accById = new Map((Array.isArray(subAccounts) ? subAccounts : []).map((a) => [a.id, a.name]));
  const obls = Array.isArray(obligations) ? obligations : [];
  const planRows = obls.map((o) => {
    const cat = typeof resolveCatMeta === 'function' ? resolveCatMeta(o.category) : { label: o.category || 'General' };
    const ds = typeof resolveDueState === 'function' ? resolveDueState(o) : { isPaid: o.status === 'paid', label: `Día ${o.due_day || 10}` };
    const amt = safeInt(o.amount_cents, 0);
    return {
      name: o.name || o.title || 'Servicio',
      category_label: cat?.label || o.category || 'General',
      due_label: ds?.label || `Día ${o.due_day || 10}`,
      installment_label: safeInt(o.total_installments, 0) > 1 ? `${safeInt(o.current_installment, 1)}/${safeInt(o.total_installments, 1)}` : '—',
      estimated_cents: safeInt(o.last_paid_amount_cents, amt) || amt,
      real_cents: amt,
      is_paid: Boolean(ds?.isPaid),
    };
  });
  const pendingCents = planRows.reduce((s, r) => s + (r.is_paid ? 0 : r.real_cents), 0);
  const payload = {
    ym,
    save_dialog: true,
    plan_rows: planRows,
    transactions: (Array.isArray(transactions) ? transactions : [])
      .filter((t) => !t.deleted_at && (!ym || String(t.date || '').startsWith(ym)))
      .map((t) => ({
        date: t.date || '',
        kind: t.kind || 'expense',
        income_class_label: t.kind === 'income' ? getIncomeClassLabel(resolveTxIncomeClass(t, tr)) : '—',
        concept: t.concept || '',
        category_label: t.custom_category || t.category || 'general',
        account_label: accById.get(t.account_id) || t.account_id || '',
        amount_cents: safeInt(t.amount_cents, 0),
      })),
    summary: {
      computable_income_cents: safeInt(classifiedIncome?.baseBudgetIncomeCents, 0),
      already_paid_cents: safeInt(alreadyPaidCents, 0),
      pending_to_pay_cents: pendingCents,
      wallets_balance_cents: safeInt(walletsBalanceCents, 0),
      fixed_salary_cents: safeInt(classifiedIncome?.fixedSalaryCents, 0),
      variable_activity_cents: safeInt(classifiedIncome?.variableActivityCents, 0),
      extraordinary_cents: safeInt(classifiedIncome?.extraordinaryCents, 0),
    },
  };
  try {
    const res = await dispatchAction('treasury.export_xlsx', payload, { recordUndo: false, silent: true });
    if (res?.cancelled) return res;
    if (res?.saved) {
      showToast(trText(`Excel exportado: ${res.filename}`, `Excel exported: ${res.filename}`), 'success', {
        durationMs: 6500,
        actionLabel: trText('📂 Abrir carpeta', '📂 Open folder'),
        onAction: () =>
          dispatchAction(
            'window.open_folder',
            { file_path: res.file_path, folder_path: res.folder_path },
            { recordUndo: false, silent: true }
          ).catch(() => {}),
      });
      return res;
    }
    if (res?.data_base64) {
      const bytes = base64ToUint8Array(res.data_base64);
      downloadBlobFile(
        new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
        res.filename || `AEGIS_Finanzas_${ym}.xlsx`
      );
      showToast(trText('Archivo Excel (.xlsx) descargado con fórmulas.', 'Excel (.xlsx) downloaded with formulas.'), 'success', 2400);
      return res;
    }
  } catch (err) {
    showToast(err?.message || trText('Error al exportar a Excel.', 'Failed to export Excel.'), 'error');
  }
  return null;
}

/**
 * Cabecera explícita "Fórmula del Mes" con dos resultados separados sin doble conteo:
 * 1) Resultado del Mes: Ingresos Computables − Ya Pagado − Falta Pagar = Ahorro / Déficit del Mes
 * 2) Saldo Libre Real Hoy: Saldo Actual en Billeteras − Falta Pagar este mes (− Diezmo Apartado si Modo Religioso activo)
 * Sin botones duplicados.
 */
export function buildMonthFormulaBanner({
  ym,
  computableIncomeCents = 0,
  alreadyPaidCents = 0,
  pendingToPayCents = 0,
  walletsBalanceCents = 0,
  reservedTitheCents = 0,
  isReligious = false,
  formatMoney = (c) => formatCents(c),
  onExportXlsx = null,
} = {}) {
  const reservedC = isReligious ? Math.max(0, safeInt(reservedTitheCents, 0)) : 0;
  const monthResultCents = computableIncomeCents - alreadyPaidCents - pendingToPayCents;
  const freeCashTodayCents = walletsBalanceCents - pendingToPayCents - reservedC;

  const valIncomeEl = h('strong', { class: 'mono', style: { color: '#34D399' }, 'data-formula-income': '1' }, formatMoney(computableIncomeCents));
  const valPaidEl = h('strong', { class: 'mono', style: { color: '#FB7185' }, 'data-formula-paid': '1' }, formatMoney(alreadyPaidCents));
  const valPendingEl = h('strong', { class: 'mono', style: { color: '#FBBF24' }, 'data-formula-pending': '1' }, formatMoney(pendingToPayCents));
  const valResultEl = h(
    'strong',
    { class: 'mono', style: { color: monthResultCents >= 0 ? '#34D399' : '#F87171', fontSize: '15px' }, 'data-formula-month-result': '1' },
    `${monthResultCents >= 0 ? '+' : ''}${formatMoney(monthResultCents)}`
  );
  const valWalletsEl = h('strong', { class: 'mono', style: { color: 'var(--accent-primary)' }, 'data-formula-wallets': '1' }, formatMoney(walletsBalanceCents));
  const valPend2El = h('strong', { class: 'mono', style: { color: '#FBBF24' }, 'data-formula-pending-2': '1' }, formatMoney(pendingToPayCents));
  const valFreeTodayEl = h(
    'strong',
    { class: 'mono', style: { color: freeCashTodayCents >= 0 ? '#34D399' : '#F87171', fontSize: '15px' }, 'data-formula-free-today': '1' },
    formatMoney(freeCashTodayCents)
  );

  const root = h(
    'section',
    { class: 'fin-excel-formula-banner', 'data-month-formula-banner': '1' },
    h(
      'div',
      { class: 'fin-excel-formula-equations' },
      h(
        'div',
        { class: 'fin-excel-eq-row', 'data-formula-row-month': '1' },
        h('span', { class: 'fin-excel-eq-tag is-primary' }, `${trText('Resultado del Mes', 'Monthly Result')} (${ym})`),
        h('span', { class: 'fin-excel-eq-term' }, h('small', null, trText('Ingresos Comp.', 'Comp. Income')), valIncomeEl),
        h('span', { class: 'fin-excel-eq-op' }, '−'),
        h('span', { class: 'fin-excel-eq-term' }, h('small', null, trText('Ya Pagado', 'Paid')), valPaidEl),
        h('span', { class: 'fin-excel-eq-op' }, '−'),
        h('span', { class: 'fin-excel-eq-term' }, h('small', null, trText('Falta Pagar', 'Pending')), valPendingEl),
        h('span', { class: 'fin-excel-eq-op' }, '='),
        h('span', { class: 'fin-excel-eq-term is-result' }, h('small', null, monthResultCents >= 0 ? trText('Ahorro del Mes', 'Monthly Surplus') : trText('Déficit del Mes', 'Monthly Deficit')), valResultEl)
      ),
      h(
        'div',
        { class: 'fin-excel-eq-row is-cash-today', 'data-formula-row-today': '1' },
        h('span', { class: 'fin-excel-eq-tag is-cyan' }, trText('Saldo Libre Real Hoy', 'Real Free Cash Today')),
        h('span', { class: 'fin-excel-eq-term' }, h('small', null, trText('Saldo Billeteras', 'Wallets Today')), valWalletsEl),
        h('span', { class: 'fin-excel-eq-op' }, '−'),
        h('span', { class: 'fin-excel-eq-term' }, h('small', null, trText('Falta Pagar Mes', 'Pending Bills')), valPend2El),
        reservedC > 0 ? h('span', { class: 'fin-excel-eq-op' }, '−') : null,
        reservedC > 0
          ? h(
              'span',
              { class: 'fin-excel-eq-term', 'data-formula-reserved-tithe': '1', title: trText('Dinero reservado para Diezmo/Ofrenda sin descontar aún de la billetera', 'Reserved Tithe/Offering not yet debited from wallet') },
              h('small', null, trText('Diezmo Apartado', 'Reserved Tithe')),
              h('strong', { class: 'mono', style: { color: '#A78BFA' } }, formatMoney(reservedC))
            )
          : null,
        h('span', { class: 'fin-excel-eq-op' }, '='),
        h('span', { class: 'fin-excel-eq-term is-result' }, h('small', null, trText('Disponible Libre Hoy', 'Free Cash Today')), valFreeTodayEl)
      )
    ),
    typeof onExportXlsx === 'function'
      ? h(
          'div',
          { class: 'fin-excel-formula-actions' },
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-soft btn-sm',
              'data-formula-export-xlsx': '1',
              title: trText('Exportar planilla y movimientos del mes a Excel (.xlsx)', 'Export monthly sheet and transactions to Excel (.xlsx)'),
              onClick: onExportXlsx,
            },
            financeIconSvg('download', 13),
            trText('Exportar Excel (.xlsx)', 'Export Excel (.xlsx)')
          )
        )
      : null
  );

  // Controlador quirúrgico para actualizar la barra sin re-renderizar la vista
  const updateNumbers = ({ nextPaidCents, nextPendingCents, nextWalletsCents }) => {
    const p = safeInt(nextPaidCents, alreadyPaidCents);
    const pend = safeInt(nextPendingCents, pendingToPayCents);
    const w = safeInt(nextWalletsCents, walletsBalanceCents);
    const mRes = computableIncomeCents - p - pend;
    const fToday = w - pend - reservedC;
    valPaidEl.textContent = formatMoney(p);
    valPendingEl.textContent = formatMoney(pend);
    valPend2El.textContent = formatMoney(pend);
    valWalletsEl.textContent = formatMoney(w);
    valResultEl.textContent = `${mRes >= 0 ? '+' : ''}${formatMoney(mRes)}`;
    valResultEl.style.color = mRes >= 0 ? '#34D399' : '#F87171';
    valFreeTodayEl.textContent = formatMoney(fToday);
    valFreeTodayEl.style.color = fToday >= 0 ? '#34D399' : '#F87171';
  };

  return { node: root, updateNumbers };
}

/**
 * Tarjeta "Planilla Rápida del Mes" en el Bento:
 * Edición inline 1-clic con actualización quirúrgica del DOM (cero titileo),
 * semáforo de desvío, fila sticky TOTALES y exportación real a .xlsx y .csv (;).
 */
export function buildQuickMonthSheetCard({
  tr,
  ym,
  obligations = [],
  transactions = [],
  subAccounts = [],
  classifiedIncome,
  alreadyPaidCents = 0,
  initialPendingToPayCents = null,
  walletsBalanceCents = 0,
  resolveCatMeta,
  resolveDueState,
  parseAmountToCents,
  formatMoney = (c) => formatCents(c),
  formulaController = null,
} = {}) {
  const parseCents = (raw) => {
    if (typeof parseAmountToCents === 'function') {
      const p = parseAmountToCents(raw, { allowZero: true });
      return p === null ? null : Math.max(0, safeInt(p, 0));
    }
    const clean = String(raw || '').replace(/\./g, '').replace(',', '.').replace(/[^0-9.-]/g, '');
    const n = Number(clean);
    return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
  };
  const centsToEditable = (c) => {
    const n = Math.max(0, safeInt(c, 0));
    return (n / 100).toFixed(n % 100 === 0 ? 0 : 2).replace('.', ',');
  };

  // Estado mutable en memoria para actualizaciones quirúrgicas sin re-render completo
  const rowsState = obligations.map((ob) => {
    const catMeta = typeof resolveCatMeta === 'function' ? resolveCatMeta(ob) : { label: ob.category || 'Servicio', color: '#38BDF8' };
    const due = typeof resolveDueState === 'function' ? resolveDueState(ob) : { isPaid: ob.status === 'paid' && (!ob.paid_ym || ob.paid_ym === ym), dueDateStr: `${ym}-${String(ob.due_day || 10).padStart(2, '0')}`, state: 'ok' };
    const realC = Math.max(0, safeInt(ob.amount_cents, 0));
    const estC = Math.max(0, safeInt(ob.prev_amount_cents, 0)) || realC;
    const totInst = safeInt(ob.total_installments, 0);
    const curInst = safeInt(ob.current_installment, 0);
    return {
      ob,
      id: ob.id,
      name: ob.name || catMeta.label,
      categoryLabel: catMeta.label,
      color: catMeta.color || '#38BDF8',
      dueLabel: String(due.dueDateStr || '').slice(5) || `Día ${ob.due_day || 10}`,
      dueState: due.state,
      installmentLabel: totInst > 0 ? `${curInst}/${totInst} (-${Math.max(0, totInst - curInst)})` : '—',
      estimatedCents: estC,
      realCents: realC,
      initialPaidAmountCents: due.isPaid ? realC : 0,
      isPaid: Boolean(due.isPaid),
    };
  });

  // Base de "ya pagado" y "falta pagar" no perteneciente a estas boletas
  const initialOblPaidCents = rowsState.reduce((s, r) => s + (r.isPaid ? r.realCents : 0), 0);
  const initialOblPendingCents = rowsState.reduce((s, r) => s + (!r.isPaid ? r.realCents : 0), 0);
  const baseNonOblPendingCents =
    typeof initialPendingToPayCents === 'number' && Number.isFinite(initialPendingToPayCents)
      ? Math.max(0, initialPendingToPayCents - initialOblPendingCents)
      : 0;
  const nonOblPaidBaseCents = Math.max(0, alreadyPaidCents - initialOblPaidCents);
  const baseWalletsBeforeDelta = walletsBalanceCents + initialOblPaidCents;

  const totEstEl = h('td', { class: 'mono', style: { textAlign: 'right', fontWeight: '700' }, 'data-qs-total-est': '1' }, '');
  const totRealEl = h('td', { class: 'mono', style: { textAlign: 'right', fontWeight: '800' }, 'data-qs-total-real': '1' }, '');
  const totDiffEl = h('td', { class: 'mono', style: { textAlign: 'right', fontWeight: '700' }, 'data-qs-total-diff': '1' }, '');
  const totStatusEl = h('td', { class: 'mono', style: { textAlign: 'right', fontWeight: '700' }, 'data-qs-total-status': '1' }, '');

  const syncFootersAndFormula = () => {
    const sumEst = rowsState.reduce((s, r) => s + r.estimatedCents, 0);
    const sumReal = rowsState.reduce((s, r) => s + r.realCents, 0);
    const sumPaid = rowsState.reduce((s, r) => s + (r.isPaid ? r.realCents : 0), 0);
    const sumPaidToggleCash = rowsState.reduce((s, r) => s + (r.isPaid ? (r.initialPaidAmountCents > 0 ? r.initialPaidAmountCents : r.realCents) : 0), 0);
    const sumPend = Math.max(0, sumReal - sumPaid);
    const diff = sumReal - sumEst;
    const diffPct = sumEst > 0 ? Math.round((diff / sumEst) * 100) : 0;

    totEstEl.textContent = formatMoney(sumEst);
    totRealEl.textContent = formatMoney(sumReal);
    totDiffEl.textContent = `${diff > 0 ? '+' : ''}${formatMoney(diff)} (${diff > 0 ? '+' : ''}${diffPct}%)`;
    totDiffEl.style.color = diff > 0 ? '#FBBF24' : diff < 0 ? '#34D399' : 'var(--text-secondary)';
    totStatusEl.textContent = `${trText('Falta', 'Left')}: ${formatMoney(sumPend)}`;
    totStatusEl.style.color = sumPend > 0 ? '#FBBF24' : '#34D399';

    if (formulaController && typeof formulaController.updateNumbers === 'function') {
      formulaController.updateNumbers({
        nextPaidCents: nonOblPaidBaseCents + sumPaid,
        nextPendingCents: baseNonOblPendingCents + sumPend,
        nextWalletsCents: baseWalletsBeforeDelta - sumPaidToggleCash,
      });
    }
  };

  const buildDiffDisplay = (row) => {
    const diff = row.realCents - row.estimatedCents;
    const pct = row.estimatedCents > 0 ? Math.round((diff / row.estimatedCents) * 100) : 0;
    const tone = diff <= 0 ? 'is-green' : pct > 15 ? 'is-red' : 'is-amber';
    const txt = diff === 0 ? '= 0%' : `${diff > 0 ? '▲ +' : '▼ '}${pct}%`;
    return { tone, txt, title: `${diff > 0 ? '+' : ''}${formatMoney(diff)}` };
  };

  const tbody = h(
    'tbody',
    null,
    ...(rowsState.length > 0
      ? rowsState.map((row) => {
          const diffCell = h('td', { class: 'mono', style: { textAlign: 'right', whiteSpace: 'nowrap' } });
          const syncRowDiff = () => {
            const d = buildDiffDisplay(row);
            diffCell.textContent = '';
            diffCell.appendChild(h('span', { class: `fin-qs-traffic ${d.tone}`, title: d.title }, d.txt));
          };
          syncRowDiff();

          const inReal = h('input', {
            type: 'text',
            class: 'fin-qs-inline-input mono',
            value: centsToEditable(row.realCents),
            'aria-label': `${trText('Monto real de', 'Actual amount for')} ${row.name}`,
            'data-qs-inline-amount': row.id,
          });

          let savingAmount = false;
          const commitInlineAmount = async () => {
            if (savingAmount) return;
            const parsed = parseCents(inReal.value);
            if (parsed === null) {
              inReal.value = centsToEditable(row.realCents);
              return;
            }
            if (parsed === row.realCents) {
              inReal.value = centsToEditable(row.realCents);
              return;
            }
            savingAmount = true;
            const prev = row.realCents;
            row.realCents = parsed;
            row.ob.amount_cents = parsed;
            inReal.value = centsToEditable(parsed);
            syncRowDiff();
            syncFootersAndFormula();
            try {
              // silent: true evita re-render completo de todo Finanzas -> CERO titileo
              await dispatchAction(
                'treasury.obligation.save',
                {
                  id: row.id,
                  name: row.ob.name,
                  category: row.ob.category,
                  amount_cents: parsed,
                  prev_amount_cents: row.estimatedCents,
                  due_day: safeInt(row.ob.due_day, 10),
                  account_id: row.ob.account_id,
                  status: row.isPaid ? 'paid' : 'pending',
                  paid_ym: row.isPaid ? ym : '',
                },
                { silent: true }
              );
              inReal.classList.add('is-saved-flash');
              window.setTimeout(() => inReal.classList.remove('is-saved-flash'), 600);
            } catch (err) {
              row.realCents = prev;
              inReal.value = centsToEditable(prev);
              syncRowDiff();
              syncFootersAndFormula();
              showToast(err?.message || trText('No se pudo actualizar el monto.', 'Could not update amount.'), 'error');
            } finally {
              savingAmount = false;
            }
          };

          inReal.addEventListener('blur', () => void commitInlineAmount());
          inReal.addEventListener('keydown', (ev) => {
            if (ev.key === 'Enter') {
              ev.preventDefault();
              inReal.blur();
            } else if (ev.key === 'Escape') {
              inReal.value = centsToEditable(row.realCents);
              inReal.blur();
            }
          });

          const btnTogglePaid = h(
            'button',
            {
              type: 'button',
              class: `fin-qs-paid-btn${row.isPaid ? ' is-paid' : ''}`,
              'data-qs-toggle-paid': row.id,
              onClick: async () => {
                const nextStatus = row.isPaid ? 'pending' : 'paid';
                row.isPaid = !row.isPaid;
                btnTogglePaid.classList.toggle('is-paid', row.isPaid);
                btnTogglePaid.textContent = row.isPaid ? trText('✓ Pagado', '✓ Paid') : trText('Pendiente', 'Pending');
                trEl.classList.toggle('is-row-paid', row.isPaid);
                syncFootersAndFormula();
                try {
                  await dispatchAction('treasury.obligation.toggle', { id: row.id, status: nextStatus }, { silent: true });
                } catch (err) {
                  row.isPaid = !row.isPaid;
                  btnTogglePaid.classList.toggle('is-paid', row.isPaid);
                  btnTogglePaid.textContent = row.isPaid ? trText('✓ Pagado', '✓ Paid') : trText('Pendiente', 'Pending');
                  trEl.classList.toggle('is-row-paid', row.isPaid);
                  syncFootersAndFormula();
                  showToast(err?.message || trText('No se pudo cambiar el estado.', 'Could not toggle status.'), 'error');
                }
              },
            },
            row.isPaid ? trText('✓ Pagado', '✓ Paid') : trText('Pendiente', 'Pending')
          );

          const trEl = h(
            'tr',
            { class: row.isPaid ? 'is-row-paid' : '', 'data-qs-row': row.id },
            h(
              'td',
              null,
              h('span', { class: 'fin-qs-dot', style: { background: row.color } }),
              h('strong', { style: { fontSize: '12px' } }, row.name),
              h('span', { class: 'sub-hint', style: { marginLeft: '6px', fontSize: '10.5px' } }, row.categoryLabel)
            ),
            h('td', { class: 'mono sub-hint', style: { whiteSpace: 'nowrap' } }, row.dueLabel),
            h('td', { class: 'mono sub-hint', style: { whiteSpace: 'nowrap', textAlign: 'center' } }, row.installmentLabel),
            h('td', { class: 'mono sub-hint', style: { textAlign: 'right', whiteSpace: 'nowrap' } }, formatMoney(row.estimatedCents)),
            h('td', { style: { textAlign: 'right', whiteSpace: 'nowrap' } }, inReal),
            diffCell,
            h('td', { style: { textAlign: 'right', whiteSpace: 'nowrap' } }, btnTogglePaid)
          );
          return trEl;
        })
      : [
          h(
            'tr',
            null,
            h(
              'td',
              { colSpan: '7', class: 'sub-hint', style: { textAlign: 'center', padding: '16px' } },
              trText('Cargá tus servicios e impuestos en "Impuestos y Servicios" para editarlos aquí en 1 clic como una planilla Excel.', 'Add bills in "Taxes & Bills" to edit them inline here like a spreadsheet.')
            )
          ),
        ])
  );

  syncFootersAndFormula();

  const buildExportPayload = () => {
    const accById = new Map(subAccounts.map((a) => [a.id, a.name]));
    const sumPaid = rowsState.reduce((s, r) => s + (r.isPaid ? r.realCents : 0), 0);
    const sumPend = rowsState.reduce((s, r) => s + (!r.isPaid ? r.realCents : 0), 0);
    return {
      ym,
      save_dialog: true,
      plan_rows: rowsState.map((r) => ({
        name: r.name,
        category_label: r.categoryLabel,
        due_label: r.dueLabel,
        installment_label: r.installmentLabel,
        estimated_cents: r.estimatedCents,
        real_cents: r.realCents,
        is_paid: r.isPaid,
      })),
      transactions: (Array.isArray(transactions) ? transactions : [])
        .filter((t) => !t.deleted_at && String(t.date || '').startsWith(ym))
        .map((t) => ({
          date: t.date || '',
          kind: t.kind || 'expense',
          income_class_label: t.kind === 'income' ? getIncomeClassLabel(resolveTxIncomeClass(t, tr)) : '—',
          concept: t.concept || '',
          category_label: t.custom_category || t.category || 'general',
          account_label: accById.get(t.account_id) || t.account_id || '',
          amount_cents: safeInt(t.amount_cents, 0),
        })),
      summary: {
        computable_income_cents: safeInt(classifiedIncome?.baseBudgetIncomeCents, 0),
        already_paid_cents: nonOblPaidBaseCents + sumPaid,
        pending_to_pay_cents: sumPend,
        wallets_balance_cents: baseWalletsBeforeDelta - sumPaid,
        fixed_salary_cents: safeInt(classifiedIncome?.fixedSalaryCents, 0),
        variable_activity_cents: safeInt(classifiedIncome?.variableActivityCents, 0),
        extraordinary_cents: safeInt(classifiedIncome?.extraordinaryCents, 0),
      },
    };
  };

  const exportExcelXlsx = async () => {
    try {
      const res = await dispatchAction('treasury.export_xlsx', buildExportPayload(), { recordUndo: false, silent: true });
      if (res?.cancelled) return;
      if (res?.saved) {
        showToast(trText(`Excel exportado: ${res.filename}`, `Excel exported: ${res.filename}`), 'success', {
          durationMs: 6500,
          actionLabel: trText('📂 Abrir carpeta', '📂 Open folder'),
          onAction: () =>
            dispatchAction(
              'window.open_folder',
              { file_path: res.file_path, folder_path: res.folder_path },
              { recordUndo: false, silent: true }
            ).catch(() => {}),
        });
        return;
      }
      if (res?.data_base64) {
        const bytes = base64ToUint8Array(res.data_base64);
        downloadBlobFile(
          new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
          res.filename || `AEGIS_Finanzas_${ym}.xlsx`
        );
        showToast(trText('Archivo Excel (.xlsx) descargado con fórmulas.', 'Excel (.xlsx) downloaded with formulas.'), 'success', 2400);
      }
    } catch (err) {
      showToast(err?.message || trText('Error al exportar a Excel.', 'Failed to export Excel.'), 'error');
    }
  };

  const exportCsvAr = async () => {
    const rows = [
      ['Concepto', 'Rubro', 'Vence', 'Cuota', 'Estimado', 'Real', 'Dif. vs. ant.', 'Estado'],
      ...rowsState.map((r) => [
        r.name,
        r.categoryLabel,
        r.dueLabel,
        r.installmentLabel,
        Number((safeInt(r.estimatedCents, 0) / 100).toFixed(2)),
        Number((safeInt(r.realCents, 0) / 100).toFixed(2)),
        Number(((safeInt(r.realCents, 0) - safeInt(r.estimatedCents, 0)) / 100).toFixed(2)),
        r.isPaid ? 'Pagado' : 'Pendiente',
      ]),
    ];
    await saveCsvNativeWithDialog(`AEGIS_Planilla_${ym}.csv`, '', '', rows);
  };

  return h(
    'article',
    { class: 'fin-bento-card fin-quick-sheet-card', 'data-quick-month-sheet': '1' },
    h(
      'div',
      { class: 'fin-bento-head' },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
        h('span', { style: { color: '#34D399', display: 'inline-flex' } }, financeIconSvg('grid', 15)),
        h('span', { class: 'fin-bento-title' }, trText(`Planilla Rápida del Mes (${ym})`, `Monthly Quick Sheet (${ym})`)),
        h('span', { class: 'sub-hint', style: { fontSize: '11px' } }, trText('Clic en Real ($) para editar sin modal', 'Click Actual ($) for 1-click inline edit'))
      ),
      h(
        'div',
        { class: 'fin-bento-head-actions' },
        h(
          'button',
          { type: 'button', class: 'btn btn-soft btn-xs', 'data-export-xlsx-btn': '1', onClick: () => void exportExcelXlsx() },
          financeIconSvg('download', 12),
          trText('Exportar Excel (.xlsx)', 'Export Excel (.xlsx)')
        ),
        h(
          'button',
          { type: 'button', class: 'btn btn-ghost btn-xs', 'data-export-csv-btn': '1', onClick: exportCsvAr },
          'CSV (;)'
        )
      )
    ),
    h(
      'div',
      { class: 'fin-qs-table-scroll' },
      h(
        'table',
        { class: 'tx-table fin-qs-table' },
        h(
          'thead',
          null,
          h(
            'tr',
            null,
            h('th', null, trText('Concepto', 'Item')),
            h('th', null, trText('Vence', 'Due')),
            h('th', { style: { textAlign: 'center' } }, trText('Cuota', 'Inst.')),
            h('th', { style: { textAlign: 'right' } }, trText('Estimado', 'Est.')),
            h('th', { style: { textAlign: 'right' } }, trText('Real ($)', 'Actual ($)')),
            h('th', { style: { textAlign: 'right' } }, trText('Dif. mes ant.', 'MoM Diff')),
            h('th', { style: { textAlign: 'right' } }, trText('Estado', 'Status'))
          )
        ),
        tbody,
        h(
          'tfoot',
          { class: 'fin-qs-sticky-tfoot' },
          h(
            'tr',
            null,
            h('td', { colSpan: '3', style: { fontWeight: '800' } }, `TOTALES (${rowsState.length})`),
            totEstEl,
            totRealEl,
            totDiffEl,
            totStatusEl
          )
        )
      )
    )
  );
}
