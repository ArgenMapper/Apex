/**
 * AEGIS — Submódulo de Finanzas: Recibo de Sueldo 100% Editable, Recurrente e Historial Mensual.
 */

import { clear, h } from '../../dom.js';
import { dispatchAction, formatCents, store } from '../../state.js';
import { closeModal, openModal } from '../../components/modal.js';
import { showToast } from '../../components/toast.js';
import { BUSINESS_DAY_ORDINAL_OPTIONS, resolveRecurringDateForYm, todayIsoDate } from './calendar-math.js';
import { financeIconSvg, safeInt, safeNum, trText } from './icons.js';

const DEFAULT_TEMPLATE = {
  remunerativos: [
    { id: 'basico', label: 'Sueldo Básico', amount_cents: 0 },
    { id: 'antiguedad', label: 'Antigüedad', amount_cents: 0 },
    { id: 'presentismo', label: 'Presentismo', amount_cents: 0 },
    { id: 'horas_extras', label: 'Horas Extras', amount_cents: 0 },
    { id: 'comisiones', label: 'Comisiones / Adicionales', amount_cents: 0 },
  ],
  no_remunerativos: [
    { id: 'no_rem_1', label: 'Suma No Remunerativa / Viáticos', amount_cents: 0 },
  ],
  legal_deductions: [
    { id: 'jub', label: 'Jubilación', enabled: true, mode: 'pct', value: 11 },
    { id: 'ley19032', label: 'Ley 19.032 (PAMI)', enabled: true, mode: 'pct', value: 3 },
    { id: 'obra_social', label: 'Obra Social', enabled: true, mode: 'pct', value: 3 },
  ],
  custom_deductions: [
    { id: 'sindicato', label: 'Sindicato / Cuota sindical', enabled: false, mode: 'pct', value: 2 },
    { id: 'os_extra', label: 'Obra Social adicional / Prepaga', enabled: false, mode: 'fixed', value: 0 },
    { id: 'seguro', label: 'Seguro de vida / sepelio', enabled: false, mode: 'fixed', value: 0 },
    { id: 'adelantos', label: 'Adelantos de sueldo', enabled: false, mode: 'fixed', value: 0 },
  ],
  schedule_type: 'nth_business_day',
  business_day_ordinal: 4,
  day_of_month: 5,
  weekend_adjust: 'prev_business',
  save_as_recurring: true,
  recurring_title: 'Sueldo Neto Mensual',
};

function cloneTemplate(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    remunerativos: Array.isArray(src.remunerativos) && src.remunerativos.length > 0
      ? src.remunerativos.map((x) => ({ ...x }))
      : DEFAULT_TEMPLATE.remunerativos.map((x) => ({ ...x })),
    no_remunerativos: Array.isArray(src.no_remunerativos) && src.no_remunerativos.length > 0
      ? src.no_remunerativos.map((x) => ({ ...x }))
      : DEFAULT_TEMPLATE.no_remunerativos.map((x) => ({ ...x })),
    legal_deductions: Array.isArray(src.legal_deductions) && src.legal_deductions.length > 0
      ? src.legal_deductions.map((x) => ({ ...x }))
      : DEFAULT_TEMPLATE.legal_deductions.map((x) => ({ ...x })),
    custom_deductions: Array.isArray(src.custom_deductions) && src.custom_deductions.length > 0
      ? src.custom_deductions.map((x) => ({ ...x }))
      : DEFAULT_TEMPLATE.custom_deductions.map((x) => ({ ...x })),
    schedule_type: src.schedule_type || DEFAULT_TEMPLATE.schedule_type,
    business_day_ordinal: safeInt(src.business_day_ordinal, DEFAULT_TEMPLATE.business_day_ordinal),
    day_of_month: safeInt(src.day_of_month, DEFAULT_TEMPLATE.day_of_month),
    weekend_adjust: src.weekend_adjust || DEFAULT_TEMPLATE.weekend_adjust,
    save_as_recurring: typeof src.save_as_recurring === 'boolean' ? src.save_as_recurring : true,
    recurring_title: src.recurring_title || DEFAULT_TEMPLATE.recurring_title,
  };
}

export function openEditablePayslipModal({
  subAccounts = [],
  defaultAccountId = '',
  parseAmountToCents,
  formatMoney = (c) => formatCents(c),
  formatConceptWithAccount,
} = {}) {
  const tr = store.commandState?.treasury || {};
  const accounts = Array.isArray(subAccounts) && subAccounts.length > 0 ? subAccounts : [{ id: 'Banco', name: 'Banco' }];
  const tpl = cloneTemplate(tr.payslip_template);
  const customHolidays = Array.isArray(tr.custom_holidays) ? tr.custom_holidays : [];
  const currentYm = todayIsoDate().slice(0, 7);

  const parseCents = (raw) => {
    if (typeof parseAmountToCents === 'function') {
      return Math.max(0, safeInt(parseAmountToCents(raw, { allowZero: true }), 0));
    }
    const clean = String(raw || '').replace(/\./g, '').replace(',', '.').replace(/[^0-9.-]/g, '');
    const n = Number(clean);
    return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0;
  };
  const centsToPlain = (c) => {
    const abs = Math.max(0, safeInt(c, 0));
    if (abs === 0) return '';
    return (abs / 100).toFixed(abs % 100 === 0 ? 0 : 2).replace('.', ',');
  };

  const inYm = h('input', { type: 'month', class: 'input mono', value: currentYm, 'data-payslip-ym': '1' });
  const inDate = h('input', { type: 'date', class: 'input mono', value: todayIsoDate(), 'data-payslip-date': '1' });
  const selAcc = h(
    'select',
    { class: 'select', 'data-payslip-account': '1' },
    ...accounts.map((a) => h('option', { value: a.id, selected: a.id === (tr.payslip_template?.account_id || defaultAccountId || accounts[0]?.id) }, a.name))
  );
  const inRecTitle = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '100',
    value: tpl.recurring_title || trText('Sueldo Neto Mensual', 'Monthly Net Salary'),
    placeholder: trText('Ej. Sueldo Neto Empresa', 'e.g. Monthly Net Salary'),
  });

  const chkSaveRecurring = h('input', {
    type: 'checkbox',
    checked: Boolean(tpl.save_as_recurring),
    'data-payslip-save-recurring': '1',
  });
  const _existingYmPayslip = Boolean(tr?.payslip_history?.[ymVal]?.net_cents);
  const _existingYmSalaryTx = (Array.isArray(tr?.transactions) ? tr.transactions : []).some(
    (tx) => tx && !tx.deleted_at && tx.kind === 'income' && String(tx.date || '').startsWith(ymVal) && tx.category === 'salary'
  );
  const chkLogMonthTx = h('input', {
    type: 'checkbox',
    checked: !(_existingYmPayslip || _existingYmSalaryTx),
    'data-payslip-log-tx': '1',
  });

  const selSchedule = h(
    'select',
    { class: 'select', 'data-payslip-schedule': '1' },
    ...BUSINESS_DAY_ORDINAL_OPTIONS.map((o) =>
      h('option', { value: `nth_biz:${o.val}`, selected: tpl.schedule_type === 'nth_business_day' && tpl.business_day_ordinal === o.val }, trText(`${o.label} del mes (salta sáb/dom y feriados)`, `${o.labelEn} of month`))
    ),
    h('option', { value: 'last_business_day', selected: tpl.schedule_type === 'last_business_day' }, trText('Último día hábil del mes', 'Last business day of month')),
    h('option', { value: 'day_of_month', selected: tpl.schedule_type === 'day_of_month' }, trText('Fecha fija del mes', 'Fixed day of month'))
  );
  const inFixedDay = h('input', {
    type: 'number',
    class: 'input mono',
    min: '1',
    max: '31',
    value: String(tpl.day_of_month || 5),
    style: { width: '76px' },
  });
  const selWkAdj = h(
    'select',
    { class: 'select' },
    h('option', { value: 'prev_business', selected: tpl.weekend_adjust === 'prev_business' }, trText('Si cae inhábil → hábil anterior', 'If non-business → previous biz day')),
    h('option', { value: 'next_business', selected: tpl.weekend_adjust === 'next_business' }, trText('Si cae inhábil → hábil siguiente', 'If non-business → next biz day')),
    h('option', { value: 'none', selected: tpl.weekend_adjust === 'none' }, trText('Mantener día exacto', 'Keep exact day'))
  );
  const resolvedDateBadge = h('span', { class: 'tag cyan mono', style: { fontSize: '11px' } }, '');

  const getScheduleSpec = () => {
    const val = selSchedule.value || 'nth_biz:4';
    if (val.startsWith('nth_biz:')) {
      return {
        schedule_type: 'nth_business_day',
        business_day_ordinal: Math.max(1, Math.min(22, safeInt(val.split(':')[1], 4))),
        day_of_month: Math.max(1, Math.min(31, safeInt(inFixedDay.value, 5))),
        weekend_adjust: selWkAdj.value || 'prev_business',
      };
    }
    if (val === 'last_business_day') {
      return {
        schedule_type: 'last_business_day',
        business_day_ordinal: 1,
        day_of_month: 28,
        weekend_adjust: 'prev_business',
      };
    }
    return {
      schedule_type: 'day_of_month',
      business_day_ordinal: 1,
      day_of_month: Math.max(1, Math.min(31, safeInt(inFixedDay.value, 5))),
      weekend_adjust: selWkAdj.value || 'prev_business',
    };
  };

  const fixedDayControls = h(
    'div',
    { style: { display: 'inline-flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' } },
    h('span', { class: 'sub-hint', style: { fontSize: '11px' } }, trText('Día:', 'Day:')),
    inFixedDay,
    selWkAdj
  );

  const syncSchedulePreview = () => {
    const spec = getScheduleSpec();
    fixedDayControls.style.display = spec.schedule_type === 'day_of_month' ? 'inline-flex' : 'none';
    const ymVal = /^\d{4}-\d{2}$/.test(inYm.value) ? inYm.value : currentYm;
    const resolved = resolveRecurringDateForYm(spec, ymVal, customHolidays);
    resolvedDateBadge.textContent = `${trText('Cobro estimado', 'Pay date')} ${ymVal}: ${resolved}`;
    inDate.value = resolved;
  };
  selSchedule.addEventListener('change', syncSchedulePreview);
  inFixedDay.addEventListener('input', syncSchedulePreview);
  selWkAdj.addEventListener('change', syncSchedulePreview);
  inYm.addEventListener('change', syncSchedulePreview);

  const remListEl = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } });
  const nonRemListEl = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } });
  const legalListEl = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } });
  const customListEl = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } });

  const sumGrossEl = h('strong', { class: 'mono', style: { color: '#38BDF8', fontSize: '14px' } }, formatMoney(0));
  const sumNonRemEl = h('strong', { class: 'mono', style: { color: '#A78BFA', fontSize: '14px' } }, formatMoney(0));
  const sumDedEl = h('strong', { class: 'mono', style: { color: '#F87171', fontSize: '14px' } }, formatMoney(0));
  const sumNetEl = h('strong', { class: 'mono', style: { color: '#34D399', fontSize: '18px' }, 'data-payslip-net-out': '1' }, formatMoney(0));

  const computeTotals = () => {
    const grossCents = tpl.remunerativos.reduce((s, r) => s + Math.max(0, safeInt(r.amount_cents, 0)), 0);
    const nonRemCents = tpl.no_remunerativos.reduce((s, r) => s + Math.max(0, safeInt(r.amount_cents, 0)), 0);
    let dedCents = 0;
    for (const d of [...tpl.legal_deductions, ...tpl.custom_deductions]) {
      if (!d.enabled) continue;
      if (d.mode === 'pct') {
        dedCents += Math.round(grossCents * (Math.max(0, safeNum(d.value, 0)) / 100));
      } else {
        dedCents += Math.max(0, safeInt(d.amount_cents ?? Math.round(safeNum(d.value, 0) * 100), 0));
      }
    }
    const netCents = Math.max(0, grossCents + nonRemCents - dedCents);
    sumGrossEl.textContent = formatMoney(grossCents);
    sumNonRemEl.textContent = formatMoney(nonRemCents);
    sumDedEl.textContent = `-${formatMoney(dedCents)}`;
    sumNetEl.textContent = formatMoney(netCents);
    return { grossCents, nonRemCents, dedCents, netCents };
  };

  const renderAmountRows = (listArr, containerEl, placeholder) => {
    clear(containerEl);
    listArr.forEach((item, idx) => {
      const inLbl = h('input', {
        type: 'text',
        class: 'input',
        value: item.label || '',
        placeholder,
        style: { flex: '1', minWidth: '130px', padding: '5px 8px', fontSize: '12px' },
        onInput: () => {
          item.label = inLbl.value;
        },
      });
      const inAmt = h('input', {
        type: 'text',
        class: 'input mono',
        value: centsToPlain(item.amount_cents),
        placeholder: '0,00',
        style: { width: '126px', padding: '5px 8px', fontSize: '12px', textAlign: 'right' },
        onInput: () => {
          item.amount_cents = parseCents(inAmt.value);
          computeTotals();
        },
      });
      const btnDel = h(
        'button',
        {
          type: 'button',
          class: 'btn btn-ghost btn-icon btn-xs',
          title: trText('Quitar concepto', 'Remove line'),
          disabled: listArr.length <= 1,
          onClick: () => {
            if (listArr.length <= 1) return;
            listArr.splice(idx, 1);
            renderAmountRows(listArr, containerEl, placeholder);
            computeTotals();
          },
        },
        financeIconSvg('trash', 12)
      );
      containerEl.appendChild(h('div', { style: { display: 'flex', gap: '6px', alignItems: 'center' } }, inLbl, inAmt, btnDel));
    });
  };

  const renderDeductionRows = (listArr, containerEl, allowDelete = false) => {
    clear(containerEl);
    listArr.forEach((item, idx) => {
      const chk = h('input', {
        type: 'checkbox',
        checked: Boolean(item.enabled),
        onChange: () => {
          item.enabled = Boolean(chk.checked);
          computeTotals();
        },
      });
      const inLbl = h('input', {
        type: 'text',
        class: 'input',
        value: item.label || '',
        placeholder: trText('Ej. Sindicato / Seguro / Adelanto', 'e.g. Union / Insurance / Advance'),
        style: { flex: '1', minWidth: '120px', padding: '5px 8px', fontSize: '12px' },
        onInput: () => {
          item.label = inLbl.value;
        },
      });
      const selMode = h(
        'select',
        {
          class: 'select',
          style: { width: '74px', padding: '4px 6px', fontSize: '11.5px' },
          onChange: () => {
            item.mode = selMode.value === 'fixed' ? 'fixed' : 'pct';
            if (item.mode === 'fixed') {
              item.amount_cents = parseCents(inVal.value);
            } else {
              item.value = safeNum(inVal.value, 0);
            }
            computeTotals();
          },
        },
        h('option', { value: 'pct', selected: item.mode !== 'fixed' }, '% Bruto'),
        h('option', { value: 'fixed', selected: item.mode === 'fixed' }, '$ Fijo')
      );
      const inVal = h('input', {
        type: 'text',
        class: 'input mono',
        value: item.mode === 'fixed' ? centsToPlain(item.amount_cents ?? Math.round(safeNum(item.value, 0) * 100)) : String(safeNum(item.value, 0)),
        placeholder: item.mode === 'fixed' ? '0,00' : '0',
        style: { width: '88px', padding: '5px 8px', fontSize: '12px', textAlign: 'right' },
        onInput: () => {
          if (item.mode === 'fixed') {
            item.amount_cents = parseCents(inVal.value);
            item.value = item.amount_cents / 100;
          } else {
            item.value = Math.max(0, safeNum(String(inVal.value).replace(',', '.'), 0));
          }
          computeTotals();
        },
      });
      const btnDel = allowDelete
        ? h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost btn-icon btn-xs',
              title: trText('Quitar descuento', 'Remove deduction'),
              onClick: () => {
                listArr.splice(idx, 1);
                renderDeductionRows(listArr, containerEl, allowDelete);
                computeTotals();
              },
            },
            financeIconSvg('trash', 12)
          )
        : null;
      containerEl.appendChild(h('div', { style: { display: 'flex', gap: '6px', alignItems: 'center' } }, chk, inLbl, selMode, inVal, btnDel));
    });
  };

  renderAmountRows(tpl.remunerativos, remListEl, trText('Concepto remunerativo', 'Taxable concept'));
  renderAmountRows(tpl.no_remunerativos, nonRemListEl, trText('Concepto no remunerativo', 'Non-taxable concept'));
  renderDeductionRows(tpl.legal_deductions, legalListEl, false);
  renderDeductionRows(tpl.custom_deductions, customListEl, true);
  syncSchedulePreview();
  computeTotals();

  const historyMap = tr.payslip_history && typeof tr.payslip_history === 'object' ? tr.payslip_history : {};
  const histEntries = Object.values(historyMap)
    .filter((x) => x && x.ym)
    .sort((a, b) => String(b.ym).localeCompare(String(a.ym)))
    .slice(0, 6);

  const body = h(
    'div',
    { style: { display: 'flex', flexDirection: 'column', gap: '12px' }, 'data-payslip-modal-v2': '1' },
    h(
      'div',
      { class: 'fin-form-grid', style: { gap: '8px' } },
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Período del recibo (Mes)', 'Payslip month')), inYm),
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Fecha de cobro', 'Pay date')), inDate),
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Cuenta acreditación', 'Deposit account')), selAcc),
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Nombre del sueldo', 'Salary title')), inRecTitle)
    ),
    h(
      'div',
      { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '12px' } },
      h(
        'div',
        { class: 'fin-payslip-col', style: { display: 'flex', flexDirection: 'column', gap: '10px', padding: '10px 12px', borderRadius: '10px', background: 'var(--bg-inset)', border: '1px solid var(--border-subtle)' } },
        h(
          'div',
          { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' } },
          h('strong', { style: { fontSize: '12.5px', color: '#38BDF8' } }, trText('1. Haberes Remunerativos', '1. Taxable Earnings')),
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost btn-xs',
              onClick: () => {
                tpl.remunerativos.push({ id: `rem-${Date.now().toString(36)}`, label: '', amount_cents: 0 });
                renderAmountRows(tpl.remunerativos, remListEl, trText('Nuevo haber remunerativo', 'New taxable item'));
              },
            },
            financeIconSvg('plus', 11),
            trText('Agregar', 'Add')
          )
        ),
        remListEl,
        h(
          'div',
          { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '6px', paddingTop: '8px', borderTop: '1px solid var(--border-hairline)' } },
          h('strong', { style: { fontSize: '12.5px', color: '#A78BFA' } }, trText('2. Haberes No Remunerativos', '2. Non-Taxable Earnings')),
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost btn-xs',
              onClick: () => {
                tpl.no_remunerativos.push({ id: `nrem-${Date.now().toString(36)}`, label: '', amount_cents: 0 });
                renderAmountRows(tpl.no_remunerativos, nonRemListEl, trText('Nuevo no remunerativo', 'New non-taxable item'));
              },
            },
            financeIconSvg('plus', 11),
            trText('Agregar', 'Add')
          )
        ),
        nonRemListEl
      ),
      h(
        'div',
        { class: 'fin-payslip-col', style: { display: 'flex', flexDirection: 'column', gap: '10px', padding: '10px 12px', borderRadius: '10px', background: 'var(--bg-inset)', border: '1px solid var(--border-subtle)' } },
        h('strong', { style: { fontSize: '12.5px', color: '#FBBF24' } }, trText('3. Descuentos Legales (editables)', '3. Statutory Deductions (editable)')),
        legalListEl,
        h(
          'div',
          { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '6px', paddingTop: '8px', borderTop: '1px solid var(--border-hairline)' } },
          h('strong', { style: { fontSize: '12.5px', color: '#FB7185' } }, trText('4. Descuentos Variables / Propios', '4. Variable / Custom Deductions')),
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost btn-xs',
              'data-payslip-add-custom-ded': '1',
              onClick: () => {
                tpl.custom_deductions.push({ id: `cded-${Date.now().toString(36)}`, label: '', enabled: true, mode: 'fixed', value: 0, amount_cents: 0 });
                renderDeductionRows(tpl.custom_deductions, customListEl, true);
              },
            },
            financeIconSvg('plus', 11),
            trText('Agregar ítem', 'Add item')
          )
        ),
        customListEl
      )
    ),
    h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '8px', padding: '10px 12px', borderRadius: '10px', background: 'rgba(56, 189, 248, 0.08)', border: '1px solid rgba(56, 189, 248, 0.28)' } },
      h(
        'div',
        { style: { display: 'flex', gap: '14px', flexWrap: 'wrap', alignItems: 'center' } },
        h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: '6px', cursor: 'pointer', fontSize: '12.5px', fontWeight: '600' } }, chkSaveRecurring, trText('Guardar como ingreso fijo mensual', 'Save as recurring monthly fixed income')),
        h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: '6px', cursor: 'pointer', fontSize: '12.5px' } }, chkLogMonthTx, trText('Acreditar sueldo neto en movimientos de este mes', 'Log net salary transaction this month'))
      ),
      (() => {
        const schedRow = h(
          'div',
          { style: { display: chkSaveRecurring.checked ? 'flex' : 'none', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }, 'data-payslip-schedule-row': '1' },
          h('span', { class: 'sub-hint', style: { fontSize: '11.5px' } }, trText('Regla de cobro:', 'Payday rule:')),
          selSchedule,
          fixedDayControls,
          resolvedDateBadge
        );
        chkSaveRecurring.addEventListener('change', () => {
          schedRow.style.display = chkSaveRecurring.checked ? 'flex' : 'none';
        });
        return schedRow;
      })()
    ),
    h(
      'div',
      {
        style: {
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
          gap: '8px',
          padding: '10px 12px',
          borderRadius: '10px',
          background: 'var(--bg-elevated)',
          border: '1px solid var(--border-subtle)',
        },
      },
      h('div', null, h('div', { class: 'sub-hint', style: { fontSize: '11px' } }, trText('Bruto Remunerativo', 'Taxable Gross')), sumGrossEl),
      h('div', null, h('div', { class: 'sub-hint', style: { fontSize: '11px' } }, trText('No Remunerativo', 'Non-Taxable')), sumNonRemEl),
      h('div', null, h('div', { class: 'sub-hint', style: { fontSize: '11px' } }, trText('Total Descuentos', 'Total Deductions')), sumDedEl),
      h('div', null, h('div', { class: 'sub-hint', style: { fontSize: '11px' } }, trText('SUELDO NETO EN MANO', 'REAL NET SALARY')), sumNetEl)
    ),
    histEntries.length > 0
      ? h(
          'div',
          { style: { display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' } },
          h('span', { class: 'sub-hint', style: { fontSize: '11px' } }, trText('Historial guardado (alimenta Sueldo vs. Inflación):', 'Saved history (feeds Salary vs. Inflation):')),
          ...histEntries.map((he) => h('span', { class: 'tag mono', style: { fontSize: '10.5px' } }, `${he.ym}: ${formatMoney(he.net_cents)}`))
        )
      : null
  );

  openModal({
    title: trText('Recibo de Sueldo Editable y Recurrente', 'Editable Recurring Payslip'),
    wide: true,
    body,
    footer: [
      h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onClick: () => closeModal() }, trText('Cancelar', 'Cancel')),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-primary btn-sm',
          'data-payslip-confirm-btn': '1',
          onClick: async () => {
            const { grossCents, nonRemCents, dedCents, netCents } = computeTotals();
            if (netCents <= 0) {
              showToast(trText('Ingresá al menos un haber positivo para calcular el sueldo neto.', 'Enter at least one positive earning to calculate net salary.'), 'error');
              return;
            }
            const accId = selAcc.value || accounts[0]?.id || 'Banco';
            const ymVal = /^\d{4}-\d{2}$/.test(inYm.value) ? inYm.value : currentYm;
            const dateVal = /^\d{4}-\d{2}-\d{2}$/.test(inDate.value) ? inDate.value : todayIsoDate();
            const schedSpec = getScheduleSpec();
            const recTitle = inRecTitle.value.trim() || trText('Sueldo Neto Mensual', 'Monthly Net Salary');

            const nextTemplate = {
              ...tpl,
              ...schedSpec,
              account_id: accId,
              save_as_recurring: Boolean(chkSaveRecurring.checked),
              recurring_title: recTitle,
            };
            const nextHistory = {
              ...(tr.payslip_history && typeof tr.payslip_history === 'object' ? tr.payslip_history : {}),
              [ymVal]: {
                ym: ymVal,
                date: dateVal,
                gross_cents: grossCents,
                non_rem_cents: nonRemCents,
                deductions_cents: dedCents,
                net_cents: netCents,
                account_id: accId,
                notes: recTitle,
              },
            };

            const cfgPatch = {
              payslip_template: nextTemplate,
              payslip_history: nextHistory,
            };

            if (chkSaveRecurring.checked) {
              const allRec = Array.isArray(tr.recurring_items) ? [...tr.recurring_items] : [];
              const recId = 'rec-payslip-main';
              const newRec = {
                id: recId,
                title: recTitle,
                kind: 'income',
                amount_cents: netCents,
                gross_amount_cents: Math.max(0, grossCents + nonRemCents),
                category: 'salary',
                income_class: 'fixed_salary',
                account_id: accId,
                day_of_month: schedSpec.day_of_month,
                schedule_type: schedSpec.schedule_type,
                business_day_ordinal: schedSpec.business_day_ordinal,
                weekday: 0,
                week_ordinal: 1,
                weekend_adjust: schedSpec.weekend_adjust,
                auto_apply: false,
                last_applied_month: chkLogMonthTx.checked ? ymVal : null,
                last_applied_date: chkLogMonthTx.checked ? dateVal : null,
              };
              const idx = allRec.findIndex((r) => r.id === recId);
              if (idx >= 0) allRec[idx] = { ...allRec[idx], ...newRec };
              else allRec.push(newRec);
              cfgPatch.recurring_items = allRec;
            }

            try {
              await dispatchAction('treasury.config', cfgPatch);
              if (chkLogMonthTx.checked) {
                const concept =
                  typeof formatConceptWithAccount === 'function'
                    ? formatConceptWithAccount(accId, `${recTitle} (${ymVal})`)
                    : `${recTitle} (${ymVal})`;
                await dispatchAction('treasury.transaction.add', {
                  kind: 'income',
                  amount_cents: netCents,
                  gross_amount_cents: Math.max(0, grossCents + nonRemCents),
                  category: 'salary',
                  income_class: 'fixed_salary',
                  account_id: accId,
                  concept,
                  date: dateVal,
                  recurring_id: chkSaveRecurring.checked ? 'rec-payslip-main' : undefined,
                });
              }
              closeModal();
              showToast(
                chkSaveRecurring.checked
                  ? trText(`Sueldo neto ${formatMoney(netCents)} guardado en historial y como ingreso fijo mensual.`, `Net salary ${formatMoney(netCents)} saved to history & recurring income.`)
                  : trText(`Recibo de sueldo ${formatMoney(netCents)} guardado.`, `Payslip ${formatMoney(netCents)} saved.`),
                'success',
                2800
              );
            } catch (err) {
              showToast(err?.message || trText('Error al guardar el recibo de sueldo.', 'Failed to save payslip.'), 'error');
            }
          },
        },
        financeIconSvg('check', 13),
        trText('Guardar Recibo y Neto', 'Save Payslip & Net')
      ),
    ],
  });
}
