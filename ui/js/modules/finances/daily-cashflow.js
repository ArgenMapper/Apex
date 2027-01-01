/**
 * AEGIS — Submódulo de Finanzas: Caja Diaria / Actividad Variable (Uber, Kiosco, Comercio, Freelance).
 * Evita doble conteo ofreciendo 2 modos explícitos de acreditación en billetera.
 */

import { h } from '../../dom.js';
import { dispatchAction, formatCents } from '../../state.js';
import { showToast } from '../../components/toast.js';
import { addDaysIso, todayIsoDate } from './calendar-math.js';
import { financeIconSvg, safeInt, trText } from './icons.js';

const ACTIVITY_PRESETS = [
  'Uber / Didi / Cabify',
  'Kiosco / Comercio',
  'Reparto (PedidosYa / Rappi)',
  'Freelance / Oficio',
  'Horas Extra / Comisiones',
  'Otra actividad independiente',
];

export function renderVariableActivityDailySection({
  tr,
  subAccounts = [],
  defaultAccountId = '',
  parseAmountToCents,
  formatMoney = (c) => formatCents(c),
  formatConceptWithAccount,
} = {}) {
  const logs = Array.isArray(tr?.daily_cashflow_logs) ? tr.daily_cashflow_logs : [];
  const today = todayIsoDate();
  const currentYm = today.slice(0, 7);
  const weekCutoff = addDaysIso(today, -6);
  const accounts = subAccounts.length > 0 ? subAccounts : [{ id: 'Efectivo', name: 'Efectivo' }];

  const parseCents = (raw) => {
    if (typeof parseAmountToCents === 'function') {
      return Math.max(0, safeInt(parseAmountToCents(raw, { allowZero: true }), 0));
    }
    const clean = String(raw || '').replace(/\./g, '').replace(',', '.').replace(/[^0-9.-]/g, '');
    const n = Number(clean);
    return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0;
  };

  // Estadísticas del período actual
  const monthLogs = logs.filter((l) => String(l.date || '').startsWith(currentYm));
  const weekLogs = logs.filter((l) => String(l.date || '') >= weekCutoff && String(l.date || '') <= today);
  const monthGross = monthLogs.reduce((s, l) => s + safeInt(l.gross_cents, 0), 0);
  const monthCosts = monthLogs.reduce((s, l) => s + safeInt(l.costs_cents, 0), 0);
  const monthNet = monthLogs.reduce((s, l) => s + safeInt(l.net_cents, 0), 0);
  const weekNet = weekLogs.reduce((s, l) => s + safeInt(l.net_cents, 0), 0);
  const uniqueDays = new Set(monthLogs.map((l) => l.date)).size;
  const avgDailyNet = uniqueDays > 0 ? Math.round(monthNet / uniqueDays) : 0;
  const projectedMonthlyNet = avgDailyNet > 0 ? avgDailyNet * 24 : 0;

  const selActivity = h(
    'select',
    { class: 'select', 'data-cashflow-activity': '1' },
    ...ACTIVITY_PRESETS.map((a) => h('option', { value: a }, a))
  );
  const inDate = h('input', { type: 'date', class: 'input mono', value: today, 'data-cashflow-date': '1' });
  const inGross = h('input', { type: 'text', class: 'input mono', placeholder: trText('Ej. 85000', 'e.g. 85000'), 'data-cashflow-gross': '1' });
  const inCosts = h('input', { type: 'text', class: 'input mono', placeholder: trText('Ej. 22000 (nafta/mercadería)', 'e.g. 22000 (fuel/stock)'), 'data-cashflow-costs': '1' });
  const inCostBreakdown = h('input', { type: 'text', class: 'input', maxlength: '180', placeholder: trText('Detalle costos: nafta, mercadería, comisión app…', 'Cost details: fuel, stock, app fee…') });
  const selAcc = h(
    'select',
    { class: 'select', 'data-cashflow-account': '1' },
    ...accounts.map((a) => h('option', { value: a.id, selected: a.id === (defaultAccountId || accounts[0]?.id) }, a.name))
  );

  // Selector explícito de 2 modos para evitar doble conteo de costos
  const selPostingMode = h(
    'select',
    { class: 'select', 'data-cashflow-posting-mode': '1' },
    h(
      'option',
      { value: 'net_only', selected: true },
      trText('Los costos salieron de la recaudación del día (acreditar solo ganancia neta)', 'Costs paid from daily intake (credit net profit only)')
    ),
    h(
      'option',
      { value: 'gross_and_cost' },
      trText('Registrar ingreso bruto y costos operativos como gasto separado en billetera', 'Log gross income + operating costs as separate wallet expense')
    ),
    h(
      'option',
      { value: 'log_only' },
      trText('Solo anotar en planilla de Caja Diaria (sin impactar billetera)', 'Log in Daily Cashflow only (do not touch wallet)')
    )
  );

  const liveNetBadge = h(
    'div',
    { class: 'mini-calc-preview active mono', 'data-cashflow-live-net': '1' },
    trText('Ganancia neta real del día: $ 0,00', 'Real daily net profit: $ 0.00')
  );

  const syncNetPreview = () => {
    const g = parseCents(inGross.value);
    const c = parseCents(inCosts.value);
    const net = g - c;
    const marginPct = g > 0 ? Math.round((net / g) * 100) : 0;
    liveNetBadge.textContent = trText(
      `Bruto ${formatMoney(g)} − Costos ${formatMoney(c)} = Ganancia Neta Real: ${formatMoney(net)} (${marginPct}% margen)`,
      `Gross ${formatMoney(g)} − Costs ${formatMoney(c)} = Real Net Profit: ${formatMoney(net)} (${marginPct}% margin)`
    );
    liveNetBadge.style.color = net >= 0 ? '#34D399' : '#F87171';
  };
  inGross.addEventListener('input', syncNetPreview);
  inCosts.addEventListener('input', syncNetPreview);

  return h(
    'section',
    { class: 'visual-section-card', 'data-daily-cashflow-section': '1', style: { gap: '12px' } },
    h(
      'div',
      { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
        h('span', { style: { color: '#38BDF8', display: 'inline-flex' } }, financeIconSvg('trending', 16)),
        h('h2', { style: { margin: '0', fontSize: '15px', fontWeight: '700' } }, trText('Actividad Variable / Caja Diaria (Uber · Kiosco · Independiente)', 'Variable Income / Daily Cashflow'))
      ),
      h('span', { class: 'tag cyan mono' }, `${uniqueDays} ${trText('jornadas en', 'days in')} ${currentYm}`)
    ),
    h(
      'div',
      { class: 'fin-kpi-strip' },
      h('div', { class: 'fin-kpi-card' }, h('span', { class: 'sub-hint' }, trText('Promedio neto / jornada', 'Avg net / day')), h('strong', { class: 'mono', style: { color: '#34D399', fontSize: '17px' } }, formatMoney(avgDailyNet))),
      h('div', { class: 'fin-kpi-card' }, h('span', { class: 'sub-hint' }, trText('Acumulado semanal (7d)', 'Weekly total (7d)')), h('strong', { class: 'mono', style: { color: '#38BDF8', fontSize: '17px' } }, formatMoney(weekNet))),
      h('div', { class: 'fin-kpi-card' }, h('span', { class: 'sub-hint' }, trText('Neto del mes (Bruto − Costos)', 'Monthly net (Gross − Costs)')), h('strong', { class: 'mono', style: { color: monthNet >= 0 ? '#34D399' : '#F87171', fontSize: '17px' } }, formatMoney(monthNet)), h('span', { class: 'sub-hint mono', style: { fontSize: '10.5px' } }, `${formatMoney(monthGross)} − ${formatMoney(monthCosts)}`)),
      h('div', { class: 'fin-kpi-card' }, h('span', { class: 'sub-hint' }, trText('Proyección mensual (24 jorn.)', 'Monthly projection (24d)')), h('strong', { class: 'mono', style: { color: '#A78BFA', fontSize: '17px' } }, formatMoney(projectedMonthlyNet)))
    ),
    h(
      'div',
      { class: 'fin-modern-form' },
      h(
        'div',
        { class: 'fin-form-grid' },
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Actividad / Rubro', 'Activity')), selActivity),
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Fecha jornada', 'Date')), inDate),
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Ingreso bruto ($)', 'Gross intake ($)')), inGross),
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Costos operativos ($)', 'Operating costs ($)')), inCosts),
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Billetera / Caja', 'Wallet')), selAcc),
        h('label', { class: 'inspector-field', style: { gridColumn: 'span 2' } }, h('span', { class: 'inspector-label' }, trText('Detalle de costos (opc.)', 'Cost breakdown (opt.)')), inCostBreakdown),
        h('label', { class: 'inspector-field', style: { gridColumn: '1 / -1' } }, h('span', { class: 'inspector-label' }, trText('Cómo impactar en tu billetera (evita doble conteo)', 'Wallet posting mode (prevents double counting)')), selPostingMode)
      ),
      h(
        'div',
        { class: 'fin-form-footer' },
        liveNetBadge,
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-primary btn-sm',
            'data-cashflow-add-btn': '1',
            onClick: async () => {
              const grossC = parseCents(inGross.value);
              const costsC = parseCents(inCosts.value);
              if (grossC <= 0 && costsC <= 0) {
                showToast(trText('Ingresá un monto de recaudación o costo válido.', 'Enter a valid gross intake or cost amount.'), 'error');
                return;
              }
              const netC = grossC - costsC;
              const dateVal = /^\d{4}-\d{2}-\d{2}$/.test(inDate.value) ? inDate.value : today;
              const activity = selActivity.value || 'Actividad Variable';
              const accId = selAcc.value || accounts[0]?.id || 'Efectivo';
              const postingMode = selPostingMode.value || 'net_only';
              const logId = `dcl-${Date.now().toString(36)}`;
              const createdTxIds = [];
              const mkConcept = (txt) => (typeof formatConceptWithAccount === 'function' ? formatConceptWithAccount(accId, txt) : txt);

              try {
                if (postingMode === 'net_only') {
                  if (netC > 0) {
                    const res = await dispatchAction('treasury.transaction.add', {
                      kind: 'income',
                      amount_cents: netC,
                      gross_amount_cents: grossC,
                      category: 'variable_work',
                      income_class: 'variable_activity',
                      account_id: accId,
                      concept: mkConcept(`${activity} · Ganancia neta diaria`),
                      date: dateVal,
                      cashflow_log_id: logId,
                    });
                    if (res?.transaction?.id) createdTxIds.push(res.transaction.id);
                  } else if (netC < 0) {
                    const res = await dispatchAction('treasury.transaction.add', {
                      kind: 'expense',
                      amount_cents: Math.abs(netC),
                      category: 'general',
                      account_id: accId,
                      concept: mkConcept(`${activity} · Quebranto operativo`),
                      date: dateVal,
                      cashflow_log_id: logId,
                    });
                    if (res?.transaction?.id) createdTxIds.push(res.transaction.id);
                  }
                } else if (postingMode === 'gross_and_cost') {
                  if (grossC > 0) {
                    const r1 = await dispatchAction('treasury.transaction.add', {
                      kind: 'income',
                      amount_cents: grossC,
                      gross_amount_cents: grossC,
                      category: 'variable_work',
                      income_class: 'variable_activity',
                      account_id: accId,
                      concept: mkConcept(`${activity} · Recaudación bruta`),
                      date: dateVal,
                      cashflow_log_id: logId,
                    });
                    if (r1?.transaction?.id) createdTxIds.push(r1.transaction.id);
                  }
                  if (costsC > 0) {
                    const r2 = await dispatchAction('treasury.transaction.add', {
                      kind: 'expense',
                      amount_cents: costsC,
                      category: 'general',
                      account_id: accId,
                      concept: mkConcept(`${activity} · Costos operativos${inCostBreakdown.value.trim() ? ` (${inCostBreakdown.value.trim()})` : ''}`),
                      date: dateVal,
                      cashflow_log_id: logId,
                    });
                    if (r2?.transaction?.id) createdTxIds.push(r2.transaction.id);
                  }
                }

                const nextLogs = [
                  {
                    id: logId,
                    date: dateVal,
                    activity,
                    gross_cents: grossC,
                    costs_cents: costsC,
                    net_cents: netC,
                    cost_breakdown: inCostBreakdown.value.trim(),
                    account_id: accId,
                    posting_mode: postingMode,
                    notes: '',
                    tx_ids: createdTxIds,
                  },
                  ...logs,
                ].slice(0, 1500);
                await dispatchAction('treasury.config', { daily_cashflow_logs: nextLogs });
                showToast(trText(`Jornada registrada: neto ${formatMoney(netC)}.`, `Daily shift saved: net ${formatMoney(netC)}.`), 'success', 2200);
              } catch (err) {
                showToast(err?.message || trText('No se pudo guardar la jornada.', 'Failed to save shift.'), 'error');
              }
            },
          },
          financeIconSvg('plus', 13),
          trText('Registrar jornada', 'Log daily shift')
        )
      )
    ),
    logs.length > 0
      ? h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
          ...logs.slice(0, 8).map((row) =>
            h(
              'div',
              {
                'data-cashflow-row': row.id,
                style: {
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '7px 10px',
                  borderRadius: '9px',
                  background: 'var(--bg-inset)',
                  border: '1px solid var(--border-hairline)',
                  flexWrap: 'wrap',
                },
              },
              h(
                'div',
                { style: { minWidth: '0', flex: '1' } },
                h('strong', { style: { fontSize: '12.5px' } }, `${row.date} · ${row.activity}`),
                h(
                  'div',
                  { class: 'sub-hint mono', style: { fontSize: '11px' } },
                  `${trText('Bruto', 'Gross')} ${formatMoney(row.gross_cents)} − ${trText('Costos', 'Costs')} ${formatMoney(row.costs_cents)}${row.cost_breakdown ? ` (${row.cost_breakdown})` : ''} · ${
                    row.posting_mode === 'gross_and_cost'
                      ? trText('Bruto+Gasto', 'Gross+Exp')
                      : row.posting_mode === 'log_only'
                        ? trText('Solo planilla', 'Log only')
                        : trText('Neto en billetera', 'Net credited')
                  }`
                )
              ),
              h(
                'div',
                { style: { display: 'inline-flex', alignItems: 'center', gap: '8px' } },
                h('strong', { class: 'mono', style: { color: safeInt(row.net_cents, 0) >= 0 ? '#34D399' : '#F87171', fontSize: '13px' } }, `${safeInt(row.net_cents, 0) >= 0 ? '+' : ''}${formatMoney(row.net_cents)}`),
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'btn btn-ghost btn-icon btn-xs',
                    title: trText('Eliminar jornada', 'Delete log'),
                    onClick: async () => {
                      const nextLogs = logs.filter((x) => x.id !== row.id);
                      const linkedTxIds = Array.isArray(row.tx_ids) ? row.tx_ids.filter(Boolean) : [];
                      if (linkedTxIds.length > 0) {
                        try {
                          await dispatchAction('treasury.delete_tx_batch', { ids: linkedTxIds }, { recordUndo: false, silent: true });
                        } catch (_) {}
                      }
                      await dispatchAction('treasury.config', { daily_cashflow_logs: nextLogs });
                    },
                  },
                  financeIconSvg('trash', 12)
                )
              )
            )
          )
        )
      : h('div', { class: 'sub-hint' }, trText('Todavía no registraste jornadas de actividad independiente este mes.', 'No variable activity shifts logged yet this month.'))
  );
}
