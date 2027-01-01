/**
 * AEGIS — Submódulo de Finanzas: Préstamos (Personal/Francés/Alemán/Americano, Hipotecario UVA,
 * Plan de Ahorro Automotor y Directo/Familiar) con Revelación Progresiva en Cascada (A → B → C),
 * cálculo automático de cuota UVA, consulta BCRA opcional y desglose detallado de impuestos/seguros.
 */

import { clear, h } from '../../dom.js';
import { dispatchAction, formatCents } from '../../state.js';
import { closeModal, openModal } from '../../components/modal.js';
import { showToast } from '../../components/toast.js';
import { buildHelpQBtn } from './explain.js';
import { financeIconSvg, safeInt, trText } from './icons.js';

export const AMORTIZATION_SYSTEMS = [
  { id: 'frances', label: 'Sistema Francés (cuota fija)', labelEn: 'French (fixed installment)' },
  { id: 'aleman', label: 'Sistema Alemán (capital fijo)', labelEn: 'German (fixed principal)' },
  { id: 'americano', label: 'Sistema Americano (interés mensual)', labelEn: 'American (interest only)' },
  { id: 'hipotecario_uva', label: 'Hipotecario / Crédito UVA (CER)', labelEn: 'Mortgage / UVA Indexed' },
  { id: 'plan_ahorro', label: 'Plan de Ahorro Automotor (Valor Móvil)', labelEn: 'Auto Savings Plan (Mobile Value)' },
  { id: 'directo', label: 'Directo / Familiar sin interés', labelEn: 'Direct / Family' },
  { id: 'flexible', label: 'Sin cuotas fijas (pagar cuando pueda)', labelEn: 'Flexible / No fixed installments' },
];

const LOAN_CATEGORIES_A = [
  { id: 'personal', label: 'Personal / Bancario', labelEn: 'Personal / Bank', icon: 'bank', color: '#38BDF8', defaultSystem: 'frances' },
  { id: 'flexible', label: 'Sin cuotas / Pagar libre', labelEn: 'Flexible / No Installments', icon: 'wallet', color: '#F59E0B', defaultSystem: 'flexible' },
  { id: 'hipotecario_uva', label: 'Hipotecario / UVA', labelEn: 'Mortgage / UVA', icon: 'home', color: '#34D399', defaultSystem: 'hipotecario_uva' },
  { id: 'plan_ahorro', label: 'Plan de Ahorro (0km)', labelEn: 'Auto Savings Plan', icon: 'car', color: '#FBBF24', defaultSystem: 'plan_ahorro' },
  { id: 'directo', label: 'Directo / Familiar', labelEn: 'Direct / Family', icon: 'users', color: '#A78BFA', defaultSystem: 'directo' },
];

export function computeFrenchUvaInstallment(principalUvas, tnaPct, totalInstallments) {
  const p = Number(principalUvas || 0);
  const n = Math.max(1, Math.round(Number(totalInstallments || 0)));
  const tna = Math.max(0, Number(tnaPct || 0));
  if (!(p > 0) || !(n > 0)) return 0;
  if (tna <= 0) return Number((p / n).toFixed(2));
  const r = tna / 100 / 12;
  const pow = Math.pow(1 + r, -n);
  const cuota = (p * r) / (1 - pow);
  return Number.isFinite(cuota) ? Number(cuota.toFixed(2)) : 0;
}

export function computeLoanBreakdownTotalCents(bd) {
  if (!bd || typeof bd !== 'object') return 0;
  const baseKeys = [
    'pure_installment_cents',
    'insurance_cents',
    'admin_fees_cents',
    'delivery_fees_cents',
    'subscription_right_cents',
    'iva_cents',
    'ley_25413_cents',
    'stamps_cents',
  ];
  let total = baseKeys.reduce((s, k) => s + Math.max(0, safeInt(bd[k], 0)), 0);
  if (Array.isArray(bd.custom_items)) {
    total += bd.custom_items.reduce((s, it) => s + Math.max(0, safeInt(it?.amount_cents, 0)), 0);
  }
  return total;
}

function hasBreakdownCharges(bd) {
  if (!bd || typeof bd !== 'object') return false;
  const keys = [
    'insurance_cents',
    'admin_fees_cents',
    'delivery_fees_cents',
    'subscription_right_cents',
    'iva_cents',
    'ley_25413_cents',
    'stamps_cents',
  ];
  if (keys.some((k) => safeInt(bd[k], 0) > 0)) return true;
  return Array.isArray(bd.custom_items) && bd.custom_items.length > 0;
}

function resolveCategoryAFromSystem(sys, loan = null) {
  if (sys === 'flexible' || (loan?.flexible_no_installments && sys !== 'directo')) return 'flexible';
  if (sys === 'hipotecario_uva') return 'hipotecario_uva';
  if (sys === 'plan_ahorro') return 'plan_ahorro';
  if (sys === 'directo') return 'directo';
  return 'personal';
}

export function renderLoansAndAutoPlansPanel({
  tr,
  subAccounts = [],
  defaultFormAcc = '',
  laborIncomeCents = 0,
  parseAmountToCents,
  formatMoney = (c) => formatCents(c),
  onRefresh = null,
} = {}) {
  const allLoans = Array.isArray(tr?.loans) ? tr.loans : [];
  const accounts = subAccounts.length > 0 ? subAccounts : [{ id: defaultFormAcc || 'Efectivo', name: 'Efectivo' }];
  const parseCents = (raw, allowZero = true) => {
    if (typeof parseAmountToCents === 'function') {
      return Math.max(0, safeInt(parseAmountToCents(raw, { allowZero }), 0));
    }
    const clean = String(raw || '').replace(/\./g, '').replace(',', '.').replace(/[^0-9.-]/g, '');
    const n = Number.parseFloat(clean);
    return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : 0;
  };
  const parseFloatAr = (raw) => {
    let s = String(raw || '').trim().replace(/[^0-9.,-]/g, '');
    if (!s) return 0;
    const hasComma = s.includes(',');
    const hasDot = s.includes('.');
    if (hasComma && hasDot) {
      s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
    } else if (hasComma) {
      s = s.replace(',', '.');
    } else if (hasDot && /^\d{1,3}(?:\.\d{3})+$/.test(s)) {
      s = s.replace(/\./g, '');
    }
    const n = Number.parseFloat(s);
    return Number.isFinite(n) ? n : 0;
  };
  const fmtPlain = (cents) => (cents > 0 ? String((cents / 100).toFixed(2)).replace(/\.00$/, '').replace('.', ',') : '');

  const persistLoans = async (nextLoans) => {
    await dispatchAction('treasury.config', { loans: nextLoans }, { recordUndo: true });
    if (typeof onRefresh === 'function') onRefresh();
  };

  let editingLoanId = null;
  let activeCatA = 'personal';
  let showLevelC = false;
  let customExtraItems = [];

  // Controles de formulario persistentes
  const inEntity = h('input', { type: 'text', class: 'input', maxlength: '120', placeholder: trText('Ej. Hipotecario Banco Nación / Plan Cronos / Préstamo Personal', 'e.g. Bank Mortgage / Auto Plan / Personal Loan') });
  const selPersonalSys = h(
    'select',
    { class: 'select' },
    ...AMORTIZATION_SYSTEMS.filter((s) => ['frances', 'aleman', 'americano'].includes(s.id)).map((s) =>
      h('option', { value: s.id }, trText(s.label, s.labelEn))
    )
  );
  const inPrincipal = h('input', { type: 'text', class: 'input mono', inputmode: 'decimal', placeholder: '0' });
  const inRemBalance = h('input', { type: 'text', class: 'input mono', inputmode: 'decimal', placeholder: trText('Igual al total si no abonaste', 'Same as total if unpaid') });
  const inMonthly = h('input', { type: 'text', class: 'input mono', inputmode: 'decimal', placeholder: '0' });
  const inRate = h('input', { type: 'number', class: 'input mono', min: '0', max: '1000', step: '0.1', placeholder: 'Ej. 6.5' });
  const inTotalInst = h('input', { type: 'number', class: 'input mono', min: '1', max: '600', value: '24' });
  const inRemInst = h('input', { type: 'number', class: 'input mono', min: '0', max: '600', value: '24' });
  let flexibleNoInstFlag = false;
  const selAcc = h(
    'select',
    { class: 'select' },
    ...accounts.map((a) => h('option', { value: a.id, selected: a.id === defaultFormAcc }, a.name))
  );

  // Nivel B — Plan de Ahorro Automotor
  const inVehicleMobile = h('input', { type: 'text', class: 'input mono', inputmode: 'decimal', placeholder: trText('Valor Móvil 0km ($)', 'Vehicle Mobile Value ($)') });
  const inAdvPure = h('input', { type: 'number', class: 'input mono', min: '0', max: '600', value: '0' });

  // Nivel B — Hipotecario / Crédito UVA
  const inUvaCurrent = h('input', { type: 'text', class: 'input mono', inputmode: 'decimal', placeholder: trText('Ej. 1420,50', 'e.g. 1420.50') });
  const inPrincipalUvas = h('input', { type: 'text', class: 'input mono', inputmode: 'decimal', placeholder: trText('Ej. 45000', 'e.g. 45000') });
  const inInstallmentUvas = h('input', { type: 'text', class: 'input mono', inputmode: 'decimal', placeholder: trText('Auto o manual', 'Auto or manual') });
  const inUvaTna = h('input', { type: 'number', class: 'input mono', min: '0', max: '100', step: '0.1', value: '5.5' });
  const uvaStatusHint = h('span', { class: 'sub-hint', style: { fontSize: '11px' } }, trText('Podés calcular la cuota en UVAs automáticamente o escribirla manualmente.', 'Auto-calculates UVA installment or lets you type it manually.'));
  const uvaImpactPreview = h('div', { class: 'mono', style: { fontSize: '12px', fontWeight: '700', color: '#34D399' } }, '');

  // Nivel C — Desglose fino (Seguros, Impuestos, Admin, Sellos, Custom)
  const inPure = h('input', { type: 'text', class: 'input mono', inputmode: 'decimal', placeholder: '0' });
  const inIns = h('input', { type: 'text', class: 'input mono', inputmode: 'decimal', placeholder: '0' });
  const inAdmin = h('input', { type: 'text', class: 'input mono', inputmode: 'decimal', placeholder: '0' });
  const inDeliv = h('input', { type: 'text', class: 'input mono', inputmode: 'decimal', placeholder: '0' });
  const inSubRight = h('input', { type: 'text', class: 'input mono', inputmode: 'decimal', placeholder: '0' });
  const inIva = h('input', { type: 'text', class: 'input mono', inputmode: 'decimal', placeholder: '0' });
  const inLey = h('input', { type: 'text', class: 'input mono', inputmode: 'decimal', placeholder: '0' });
  const inStamps = h('input', { type: 'text', class: 'input mono', inputmode: 'decimal', placeholder: '0' });
  const inExtraLbl = h('input', { type: 'text', class: 'input', maxlength: '80', placeholder: trText('Ej. Seguro incendio / Patente', 'e.g. Fire insurance / Tax') });
  const inExtraAmt = h('input', { type: 'text', class: 'input mono', inputmode: 'decimal', placeholder: '0' });
  const customExtraListEl = h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '6px' } });

  const renderCustomExtras = () => {
    clear(customExtraListEl);
    for (let i = 0; i < customExtraItems.length; i += 1) {
      const it = customExtraItems[i];
      customExtraListEl.appendChild(
        h(
          'span',
          { class: 'tag', style: { display: 'inline-flex', alignItems: 'center', gap: '5px' } },
          `${it.label}: ${formatMoney(it.amount_cents)}`,
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost btn-xs',
              style: { padding: '0 4px', minHeight: 'auto' },
              onClick: () => {
                customExtraItems.splice(i, 1);
                renderCustomExtras();
                syncSumToMonthly();
              },
            },
            '×'
          )
        )
      );
    }
  };

  const syncUvaCalculation = ({ forceRecalcInstallment = false } = {}) => {
    if (activeCatA !== 'hipotecario_uva') return;
    const uvaValCents = parseCents(inUvaCurrent.value, true);
    const pUvas = parseFloatAr(inPrincipalUvas.value);
    const nInst = Math.max(1, safeInt(inTotalInst.value, 120));
    const tna = Math.max(0, Number.parseFloat(inUvaTna.value || '0') || 0);
    if (forceRecalcInstallment && pUvas > 0) {
      const autoInstUvas = computeFrenchUvaInstallment(pUvas, tna, nInst);
      if (autoInstUvas > 0) {
        inInstallmentUvas.value = String(autoInstUvas).replace('.', ',');
      }
    }
    const instUvas = parseFloatAr(inInstallmentUvas.value);
    if (uvaValCents > 0 && instUvas > 0) {
      const purePesosCents = Math.round((instUvas * uvaValCents));
      const bdExtras =
        parseCents(inIns.value) +
        parseCents(inAdmin.value) +
        parseCents(inIva.value) +
        parseCents(inLey.value) +
        parseCents(inStamps.value) +
        customExtraItems.reduce((s, x) => s + safeInt(x.amount_cents, 0), 0);
      const totalMonthlyCents = purePesosCents + bdExtras;
      inPure.value = fmtPlain(purePesosCents);
      inMonthly.value = fmtPlain(totalMonthlyCents);
      if (pUvas > 0) {
        inPrincipal.value = fmtPlain(Math.round(pUvas * uvaValCents));
      }
      const incPctTxt =
        laborIncomeCents > 0
          ? ` · ${trText('Representa el', 'Represents')} ${((totalMonthlyCents / laborIncomeCents) * 100).toFixed(1)}% ${trText('de tu ingreso laboral', 'of your labor income')}`
          : '';
      uvaImpactPreview.textContent = `${trText('Cuota estimada hoy:', 'Est. monthly today:')} ${formatMoney(totalMonthlyCents)}${incPctTxt}`;
    } else {
      uvaImpactPreview.textContent = '';
    }
  };

  const syncSumToMonthly = () => {
    if (activeCatA === 'hipotecario_uva') {
      syncUvaCalculation({ forceRecalcInstallment: false });
      return;
    }
    if (!showLevelC) return;
    const sum =
      parseCents(inPure.value) +
      parseCents(inIns.value) +
      parseCents(inAdmin.value) +
      parseCents(inDeliv.value) +
      parseCents(inSubRight.value) +
      parseCents(inIva.value) +
      parseCents(inLey.value) +
      parseCents(inStamps.value) +
      customExtraItems.reduce((s, x) => s + safeInt(x.amount_cents, 0), 0);
    if (sum > 0) inMonthly.value = fmtPlain(sum);
  };

  [inPure, inIns, inAdmin, inDeliv, inSubRight, inIva, inLey, inStamps].forEach((inp) => {
    inp.addEventListener('input', syncSumToMonthly);
  });

  inVehicleMobile.addEventListener('input', () => {
    if (activeCatA !== 'plan_ahorro') return;
    const mv = parseCents(inVehicleMobile.value);
    const tot = Math.max(1, safeInt(inTotalInst.value, 84));
    if (mv > 0) {
      const pureC = Math.round(mv / tot);
      inPure.value = fmtPlain(pureC);
      inPrincipal.value = fmtPlain(mv);
      syncSumToMonthly();
      if (!showLevelC) inMonthly.value = fmtPlain(pureC);
    }
  });

  [inPrincipalUvas, inUvaTna, inTotalInst].forEach((inp) => {
    inp.addEventListener('input', () => syncUvaCalculation({ forceRecalcInstallment: true }));
  });
  [inUvaCurrent, inInstallmentUvas].forEach((inp) => {
    inp.addEventListener('input', () => syncUvaCalculation({ forceRecalcInstallment: false }));
  });

  // Limpia campos ocultos pertenecientes a otras modalidades al cambiar Nivel A
  const clearHiddenModalityFields = (nextCatA) => {
    if (nextCatA !== 'hipotecario_uva') {
      inUvaCurrent.value = '';
      inPrincipalUvas.value = '';
      inInstallmentUvas.value = '';
      uvaImpactPreview.textContent = '';
    }
    if (nextCatA !== 'plan_ahorro') {
      inVehicleMobile.value = '';
      inAdvPure.value = '0';
    }
    if (nextCatA === 'directo') {
      inRate.value = '0';
    }
  };

  const formHost = h('div', { class: 'fin-modern-form', 'data-loans-cascade-form': '1' });

  const resetForm = () => {
    editingLoanId = null;
    activeCatA = 'personal';
    flexibleNoInstFlag = false;
    showLevelC = false;
    customExtraItems = [];
    inEntity.value = '';
    inPrincipal.value = '';
    inRemBalance.value = '';
    inMonthly.value = '';
    inRate.value = '';
    inTotalInst.value = '24';
    inRemInst.value = '24';
    inVehicleMobile.value = '';
    inAdvPure.value = '0';
    inUvaCurrent.value = '';
    inPrincipalUvas.value = '';
    inInstallmentUvas.value = '';
    inUvaTna.value = '5.5';
    uvaImpactPreview.textContent = '';
    [inPure, inIns, inAdmin, inDeliv, inSubRight, inIva, inLey, inStamps, inExtraLbl, inExtraAmt].forEach((i) => {
      i.value = '';
    });
    renderCustomExtras();
    renderCascadeForm();
  };

  const loadLoanIntoFormForEdit = (loan) => {
    editingLoanId = loan.id;
    activeCatA = resolveCategoryAFromSystem(loan.amortization_system || 'frances', loan);
    flexibleNoInstFlag = Boolean(loan.flexible_no_installments) || loan.amortization_system === 'flexible' || safeInt(loan.total_installments, 0) === 0;
    inEntity.value = loan.entity || '';
    if (['frances', 'aleman', 'americano'].includes(loan.amortization_system)) {
      selPersonalSys.value = loan.amortization_system;
    }
    inPrincipal.value = fmtPlain(safeInt(loan.principal_cents, 0));
    inRemBalance.value = fmtPlain(safeInt(loan.remaining_balance_cents, 0));
    inMonthly.value = fmtPlain(safeInt(loan.monthly_payment_cents, 0));
    inRate.value = loan.annual_rate_pct ? String(loan.annual_rate_pct) : '';
    inTotalInst.value = String(safeInt(loan.total_installments, 24));
    inRemInst.value = String(safeInt(loan.remaining_installments, 24));
    if (loan.account_id) selAcc.value = loan.account_id;

    // Nivel B auto-expandido con datos del registro
    inVehicleMobile.value = fmtPlain(safeInt(loan.vehicle_mobile_value_cents, 0));
    inAdvPure.value = String(safeInt(loan.advanced_pure_installments, 0));
    inUvaCurrent.value = fmtPlain(safeInt(loan.uva_current_value_cents, 0));
    inPrincipalUvas.value = loan.principal_uvas ? String(loan.principal_uvas).replace('.', ',') : '';
    inInstallmentUvas.value = loan.installment_uvas ? String(loan.installment_uvas).replace('.', ',') : '';
    inUvaTna.value = loan.tna_pct != null ? String(loan.tna_pct) : (loan.annual_rate_pct ? String(loan.annual_rate_pct) : '5.5');

    // Nivel C: auto-desplegar si ya tiene desglose de impuestos/seguros/gastos
    const bd = loan.breakdown || {};
    showLevelC = hasBreakdownCharges(bd);
    inPure.value = fmtPlain(safeInt(bd.pure_installment_cents, 0));
    inIns.value = fmtPlain(safeInt(bd.insurance_cents, 0));
    inAdmin.value = fmtPlain(safeInt(bd.admin_fees_cents, 0));
    inDeliv.value = fmtPlain(safeInt(bd.delivery_fees_cents, 0));
    inSubRight.value = fmtPlain(safeInt(bd.subscription_right_cents, 0));
    inIva.value = fmtPlain(safeInt(bd.iva_cents, 0));
    inLey.value = fmtPlain(safeInt(bd.ley_25413_cents, 0));
    inStamps.value = fmtPlain(safeInt(bd.stamps_cents, 0));
    customExtraItems = Array.isArray(bd.custom_items) ? bd.custom_items.map((x) => ({ ...x })) : [];
    renderCustomExtras();
    renderCascadeForm();
    if (activeCatA === 'hipotecario_uva') syncUvaCalculation({ forceRecalcInstallment: false });
    formHost.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const renderCascadeForm = () => {
    clear(formHost);

    // ── NIVEL A: Selector de Categoría de Préstamo / Deuda ──
    const levelABar = h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' } },
        h('strong', { style: { fontSize: '12.5px', color: 'var(--text-primary)' } }, editingLoanId ? trText('Editando préstamo / plan', 'Editing loan / plan') : trText('Paso 1 · Elegí el tipo de préstamo o financiación', 'Step 1 · Choose loan or financing type')),
        editingLoanId
          ? h('button', { type: 'button', class: 'btn btn-ghost btn-xs', onClick: resetForm }, trText('Cancelar edición', 'Cancel edit'))
          : null
      ),
      h(
        'div',
        { class: 'fin-cascade-pills', 'data-loan-level-a': '1' },
        ...LOAN_CATEGORIES_A.map((cat) => {
          const act = activeCatA === cat.id;
          return h(
            'button',
            {
              type: 'button',
              class: `btn btn-xs ${act ? 'btn-primary' : 'btn-soft'}`,
              'data-loan-cat-a': cat.id,
              'aria-pressed': act ? 'true' : 'false',
              onClick: () => {
                if (activeCatA === cat.id) return;
                activeCatA = cat.id;
                flexibleNoInstFlag = cat.id === 'flexible';
                clearHiddenModalityFields(cat.id);
                if (cat.id === 'hipotecario_uva' && safeInt(inTotalInst.value, 24) < 60) {
                  inTotalInst.value = '240';
                  inRemInst.value = '240';
                } else if (cat.id === 'plan_ahorro' && safeInt(inTotalInst.value, 24) < 60) {
                  inTotalInst.value = '84';
                  inRemInst.value = '84';
                }
                renderCascadeForm();
              },
            },
            financeIconSvg(cat.icon, 13),
            trText(cat.label, cat.labelEn)
          );
        })
      )
    );

    // ── NIVEL B: Campos específicos activados por Nivel A ──
    const amortHelpBtn = buildHelpQBtn({
      title: trText('¿Qué sistema de amortización tiene mi préstamo?', 'Which amortization system does my loan use?'),
      icon: 'bank',
      summary: trText(
        'Francés: cuota siempre fija (al principio pagás más interés y menos capital; es el que usan casi todos los préstamos personales y tarjetas en Argentina). Alemán: devolvés capital fijo cada mes, por lo que las cuotas arrancan más altas y van bajando. Americano: pagás solo intereses mes a mes y devolvés todo el capital junto al final.',
        'French: fixed monthly payment (most common in personal bank loans). German: fixed principal repayment so payments start higher and decrease monthly. American: interest-only monthly with full principal paid at maturity.'
      ),
      note: trText(
        'Si no estás seguro y sacaste un préstamo personal común en cuotas fijas en un banco o billetera, elegí "Sistema Francés".',
        'If unsure and your bank/app loan has fixed monthly installments, pick "French (fixed installment)".'
      ),
      tooltip: trText('Explicación simple de Francés, Alemán y Americano', 'Plain guide to French, German & American systems'),
    });
    amortHelpBtn.setAttribute('data-loan-amort-help', '1');

    const isFlexibleMode = activeCatA === 'flexible' || ((activeCatA === 'personal' || activeCatA === 'directo') && flexibleNoInstFlag);
    const chkNoInstallments =
      activeCatA === 'personal' || activeCatA === 'directo'
        ? h('input', {
            type: 'checkbox',
            checked: flexibleNoInstFlag,
            'data-loan-flexible-toggle': '1',
            onChange: () => {
              flexibleNoInstFlag = Boolean(chkNoInstallments.checked);
              renderCascadeForm();
            },
          })
        : null;

    const levelBCommon = h(
      'div',
      { class: 'fin-form-grid' },
      h('div', { class: 'form-field' }, h('label', { class: 'form-label' }, trText('Entidad / Concepto', 'Lender / Title')), inEntity),
      activeCatA === 'personal' && !isFlexibleMode
        ? h(
            'div',
            { class: 'form-field' },
            h(
              'label',
              { class: 'form-label', style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
              trText('Sistema de amortización', 'Amortization'),
              amortHelpBtn
            ),
            selPersonalSys
          )
        : null,
      !isFlexibleMode ? h('div', { class: 'form-field' }, h('label', { class: 'form-label' }, trText('Cuotas totales', 'Total inst.')), inTotalInst) : null,
      !isFlexibleMode ? h('div', { class: 'form-field' }, h('label', { class: 'form-label' }, trText('Cuotas restantes', 'Remaining')), inRemInst) : null,
      h('div', { class: 'form-field' }, h('label', { class: 'form-label' }, trText('Billetera de débito', 'Debit wallet')), selAcc),
      chkNoInstallments
        ? h(
            'label',
            {
              style: {
                gridColumn: '1 / -1',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '7px',
                fontSize: '12px',
                color: 'var(--text-secondary)',
                cursor: 'pointer',
              },
            },
            chkNoInstallments,
            trText('Sin cuotas fijas (deuda abierta: voy pagando montos libres cuando pueda)', 'No fixed installments (flexible debt paid whenever I can)')
          )
        : null
    );

    let levelBSpecific = null;
    if (activeCatA === 'hipotecario_uva') {
      const btnFetchUva = h(
        'button',
        {
          type: 'button',
          class: 'btn btn-soft btn-xs',
          'data-fetch-uva-btn': '1',
          onClick: async () => {
            btnFetchUva.disabled = true;
            try {
              const res = await dispatchAction('treasury.fetch_uva', {}, { recordUndo: false, silent: true });
              if (res?.online && res.uva_value > 0) {
                inUvaCurrent.value = String(res.uva_value).replace('.', ',');
                uvaStatusHint.textContent = `UVA BCRA (${res.date || 'hoy'}): $ ${String(res.uva_value).replace('.', ',')}`;
                syncUvaCalculation({ forceRecalcInstallment: !parseFloatAr(inInstallmentUvas.value) });
                showToast(trText(`Valor UVA actualizado desde BCRA: $ ${res.uva_value}`, `UVA value fetched from BCRA: $ ${res.uva_value}`), 'success', 2600);
              } else {
                uvaStatusHint.textContent = res?.message || trText('Sin conexión a BCRA. Ingresá el valor UVA manualmente.', 'Offline. Enter UVA value manually.');
                showToast(uvaStatusHint.textContent, 'info', 2800);
              }
            } catch (_err) {
              showToast(trText('No se pudo consultar BCRA. Ingresá el valor UVA manualmente.', 'Could not reach BCRA. Enter UVA manually.'), 'info', 2600);
            } finally {
              btnFetchUva.disabled = false;
            }
          },
        },
        financeIconSvg('refresh', 12),
        trText('Traer UVA hoy (BCRA)', 'Fetch UVA today (BCRA)')
      );

      levelBSpecific = h(
        'div',
        { class: 'fin-cascade-box is-emerald', 'data-loan-level-b': 'hipotecario_uva' },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' } },
          h('strong', { style: { fontSize: '12px', color: '#34D399' } }, trText('Paso 2 · Parámetros Crédito Hipotecario / UVA', 'Step 2 · Mortgage / UVA Parameters')),
          btnFetchUva
        ),
        h(
          'div',
          { class: 'fin-form-grid' },
          h('div', { class: 'form-field' }, h('label', { class: 'form-label' }, trText('Valor UVA hoy ($)', 'Current UVA ($)')), inUvaCurrent),
          h('div', { class: 'form-field' }, h('label', { class: 'form-label' }, trText('Capital inicial (UVAs)', 'Principal (UVAs)')), inPrincipalUvas),
          h('div', { class: 'form-field' }, h('label', { class: 'form-label' }, trText('TNA fija anual (%)', 'Fixed TNA (%)')), inUvaTna),
          h('div', { class: 'form-field' }, h('label', { class: 'form-label' }, trText('Cuota mensual (UVAs)', 'Monthly (UVAs)')), inInstallmentUvas),
          h('div', { class: 'form-field' }, h('label', { class: 'form-label' }, trText('Cuota hoy en pesos ($)', 'Monthly today ($)')), inMonthly)
        ),
        h('div', { style: { display: 'flex', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap', alignItems: 'center' } }, uvaStatusHint, uvaImpactPreview)
      );
    } else if (activeCatA === 'plan_ahorro') {
      levelBSpecific = h(
        'div',
        { class: 'fin-cascade-box is-amber', 'data-loan-level-b': 'plan_ahorro' },
        h('strong', { style: { fontSize: '12px', color: '#FBBF24' } }, trText('Paso 2 · Plan de Ahorro Automotor (Valor Móvil)', 'Step 2 · Auto Savings Plan (Mobile Value)')),
        h(
          'div',
          { class: 'fin-form-grid' },
          h('div', { class: 'form-field' }, h('label', { class: 'form-label' }, trText('Valor Móvil 0km ($)', 'Vehicle Mobile Value ($)')), inVehicleMobile),
          h('div', { class: 'form-field' }, h('label', { class: 'form-label' }, trText('Cuota mensual total ($)', 'Total monthly ($)')), inMonthly),
          h('div', { class: 'form-field' }, h('label', { class: 'form-label' }, trText('Cuotas puras adelantadas', 'Advanced pure inst.')), inAdvPure)
        )
      );
    } else if (isFlexibleMode) {
      levelBSpecific = h(
        'div',
        { class: 'fin-cascade-box is-amber', 'data-loan-level-b': 'flexible' },
        h('strong', { style: { fontSize: '12px', color: '#F59E0B' } }, trText('Paso 2 · Deuda Flexible sin Cuotas Fijas (pagás a tu ritmo)', 'Step 2 · Flexible Debt Without Fixed Installments')),
        h(
          'div',
          { class: 'fin-form-grid' },
          h('div', { class: 'form-field' }, h('label', { class: 'form-label' }, trText('Capital / Deuda original ($)', 'Original debt ($)')), inPrincipal),
          h('div', { class: 'form-field' }, h('label', { class: 'form-label' }, trText('Saldo pendiente hoy ($)', 'Remaining today ($)')), inRemBalance),
          activeCatA !== 'directo'
            ? h('div', { class: 'form-field' }, h('label', { class: 'form-label' }, trText('TNA / Interés ref. (%) opcional', 'Ref. APR (%) optional')), inRate)
            : null
        )
      );
    } else if (activeCatA === 'personal') {
      levelBSpecific = h(
        'div',
        { class: 'fin-cascade-box is-cyan', 'data-loan-level-b': 'personal' },
        h('strong', { style: { fontSize: '12px', color: '#38BDF8' } }, trText('Paso 2 · Condiciones del Préstamo Bancario / Personal', 'Step 2 · Personal / Bank Loan Terms')),
        h(
          'div',
          { class: 'fin-form-grid' },
          h('div', { class: 'form-field' }, h('label', { class: 'form-label' }, trText('Capital solicitado ($)', 'Principal ($)')), inPrincipal),
          h('div', { class: 'form-field' }, h('label', { class: 'form-label' }, trText('Cuota mensual ($)', 'Monthly payment ($)')), inMonthly),
          h('div', { class: 'form-field' }, h('label', { class: 'form-label' }, trText('TNA / CFT anual (%)', 'Annual APR (%)')), inRate)
        )
      );
    } else {
      // Directo / Familiar: mínimo y limpio
      levelBSpecific = h(
        'div',
        { class: 'fin-cascade-box is-violet', 'data-loan-level-b': 'directo' },
        h('strong', { style: { fontSize: '12px', color: '#A78BFA' } }, trText('Paso 2 · Acuerdo Directo / Familiar (sin cargos bancarios)', 'Step 2 · Direct / Family Loan')),
        h(
          'div',
          { class: 'fin-form-grid' },
          h('div', { class: 'form-field' }, h('label', { class: 'form-label' }, trText('Monto total ($)', 'Total amount ($)')), inPrincipal),
          h('div', { class: 'form-field' }, h('label', { class: 'form-label' }, trText('Cuota acordada ($)', 'Agreed payment ($)')), inMonthly)
        )
      );
    }

    // ── NIVEL C: Desglose adaptativo según tipo de préstamo ──
    const ley25413HelpBtn = buildHelpQBtn({
      title: trText('¿Qué es la Ley 25.413 (Impuesto al Cheque)?', 'What is Law 25.413 (Bank Debit/Credit Tax)?'),
      icon: 'receipt',
      summary: trText(
        'Es el Impuesto a los Débitos y Créditos Bancarios de Argentina (conocido como "Impuesto al Cheque"). Algunos préstamos o planes debitados en cuenta corriente cobran un pequeño porcentaje extra bajo ese nombre en el resumen.',
        'Argentina Bank Debits & Credits Tax. Some loans debited from checking accounts show a small tax line under this law.'
      ),
      note: trText(
        'No todos los préstamos lo tienen. Si no aparece en tu resumen o no sabés qué es, dejalo vacío en $ 0.',
        'Not all loans include it. Leave blank ($ 0) unless explicitly listed on your statement.'
      ),
      tooltip: trText('¿Qué es la Ley 25.413?', 'What is Law 25.413?'),
    });
    ley25413HelpBtn.setAttribute('data-loan-ley25413-help', '1');

    const levelCLabel =
      activeCatA === 'plan_ahorro'
        ? trText('+ Desglosar cuota pura, seguros, gastos admin., entrega y suscripción', '+ Break down pure fee, insurance, admin, delivery & subscription')
        : activeCatA === 'hipotecario_uva'
          ? trText('+ Desglosar cuota pura UVA, seguros de vida/incendio y gastos', '+ Break down UVA pure fee, life/home insurance & admin')
          : trText('+ Desglosar seguros, gastos administrativos e impuestos (opcional)', '+ Break down insurance, admin fees & taxes (optional)');

    const levelCToggle =
      activeCatA !== 'directo' && !isFlexibleMode
        ? h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
            h(
              'button',
              {
                type: 'button',
                class: `btn btn-xs ${showLevelC ? 'btn-soft' : 'btn-ghost'}`,
                'data-loan-level-c-toggle': '1',
                style: { alignSelf: 'flex-start' },
                onClick: () => {
                  showLevelC = !showLevelC;
                  renderCascadeForm();
                },
              },
              financeIconSvg('sliders', 12),
              showLevelC ? trText('Ocultar desglose opcional', 'Hide optional breakdown') : levelCLabel
            ),
            showLevelC
              ? h(
                  'div',
                  { class: 'fin-cascade-box', 'data-loan-level-c': activeCatA },
                  h(
                    'div',
                    { class: 'fin-form-grid' },
                    h('div', { class: 'form-field' }, h('label', { class: 'form-label' }, activeCatA === 'hipotecario_uva' ? trText('Cuota Pura UVA ($)', 'UVA Pure Fee ($)') : trText('Cuota Pura ($)', 'Pure Fee ($)')), inPure),
                    h('div', { class: 'form-field' }, h('label', { class: 'form-label' }, activeCatA === 'hipotecario_uva' ? trText('Seguro Vida / Incendio ($)', 'Life / Home Ins. ($)') : trText('Seguros (Vida/Bien)', 'Insurance')), inIns),
                    h('div', { class: 'form-field' }, h('label', { class: 'form-label' }, trText('Gastos Admin.', 'Admin Fees')), inAdmin),
                    activeCatA === 'plan_ahorro'
                      ? h('div', { class: 'form-field' }, h('label', { class: 'form-label' }, trText('Gastos Entrega', 'Delivery Fees')), inDeliv)
                      : null,
                    activeCatA === 'plan_ahorro'
                      ? h('div', { class: 'form-field' }, h('label', { class: 'form-label' }, trText('Der. Suscripción', 'Sub. Fee')), inSubRight)
                      : null,
                    activeCatA !== 'hipotecario_uva'
                      ? h('div', { class: 'form-field' }, h('label', { class: 'form-label' }, 'IVA ($)'), inIva)
                      : null,
                    activeCatA === 'personal'
                      ? h(
                          'div',
                          { class: 'form-field' },
                          h(
                            'label',
                            { class: 'form-label', style: { display: 'inline-flex', alignItems: 'center', gap: '5px' } },
                            trText('Imp. Bancario (Ley 25.413)', 'Bank Tax (Law 25.413)'),
                            ley25413HelpBtn
                          ),
                          inLey
                        )
                      : null,
                    h('div', { class: 'form-field' }, h('label', { class: 'form-label' }, trText('Sellos / Imp.', 'Stamps ($)')), inStamps)
                  ),
                  h(
                    'div',
                    { style: { display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' } },
                    inExtraLbl,
                    inExtraAmt,
                    h(
                      'button',
                      {
                        type: 'button',
                        class: 'btn btn-soft btn-xs',
                        onClick: () => {
                          const lbl = inExtraLbl.value.trim();
                          const amt = parseCents(inExtraAmt.value);
                          if (!lbl || amt <= 0) return;
                          customExtraItems.push({ label: lbl, amount_cents: amt });
                          inExtraLbl.value = '';
                          inExtraAmt.value = '';
                          renderCustomExtras();
                          syncSumToMonthly();
                        },
                      },
                      trText('+ Ítem extra', '+ Extra fee')
                    )
                  ),
                  customExtraListEl
                )
              : null
          )
        : null;

    const saveBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-primary btn-sm',
        'data-save-loan-btn': '1',
        onClick: async () => {
          const entity = inEntity.value.trim();
          if (isFlexibleMode) {
            const totalC = parseCents(inPrincipal.value, false);
            const remInputC = inRemBalance.value.trim() ? parseCents(inRemBalance.value, true) : totalC;
            const remC = Math.max(0, remInputC);
            const effectivePrincipal = totalC > 0 ? totalC : remC;
            if (!entity || effectivePrincipal <= 0) {
              showToast(trText('Indicá entidad/concepto y el monto de la deuda.', 'Enter lender/title and debt amount.'), 'error');
              return;
            }
            const prevExisting = editingLoanId ? allLoans.find((x) => x.id === editingLoanId) : null;
            const newFlexLoan = {
              id: editingLoanId || `loan-${Date.now().toString(36)}`,
              entity,
              principal_cents: effectivePrincipal,
              annual_rate_pct: activeCatA === 'directo' ? 0 : Math.max(0, Number.parseFloat(inRate.value || '0') || 0),
              monthly_payment_cents: 0,
              remaining_balance_cents: remC,
              total_installments: 0,
              remaining_installments: 0,
              flexible_no_installments: true,
              account_id: selAcc.value || null,
              notes: prevExisting?.notes || '',
              amortization_system: activeCatA === 'directo' ? 'directo' : 'flexible',
            };
            const nextLoans = editingLoanId
              ? allLoans.map((l) => (l.id === editingLoanId ? newFlexLoan : l))
              : [...allLoans, newFlexLoan];
            await persistLoans(nextLoans);
            showToast(trText('Deuda flexible guardada (sin cuotas fijas).', 'Flexible debt saved (no fixed installments).'), 'success', 2000);
            resetForm();
            return;
          }

          const monthly = parseCents(inMonthly.value, false);
          if (!entity || monthly <= 0) {
            showToast(trText('Indicá entidad/concepto y una cuota mensual válida.', 'Enter lender/title and a valid monthly payment.'), 'error');
            return;
          }
          const tot = Math.max(1, Math.min(600, safeInt(inTotalInst.value, 12)));
          const rem = Math.max(0, Math.min(tot, safeInt(inRemInst.value, tot)));
          const amortSystem =
            activeCatA === 'personal'
              ? selPersonalSys.value
              : activeCatA === 'hipotecario_uva'
                ? 'hipotecario_uva'
                : activeCatA === 'plan_ahorro'
                  ? 'plan_ahorro'
                  : 'directo';

          // Limpiar estrictamente campos de otras modalidades antes de persistir
          const isUva = amortSystem === 'hipotecario_uva';
          const isPlan = amortSystem === 'plan_ahorro';
          const uvaCurC = isUva ? parseCents(inUvaCurrent.value, true) : 0;
          const pUvas = isUva ? parseFloatAr(inPrincipalUvas.value) : 0;
          const iUvas = isUva ? parseFloatAr(inInstallmentUvas.value) : 0;
          const tnaUva = isUva ? Math.max(0, Number.parseFloat(inUvaTna.value || '0') || 0) : 0;
          const vmv = isPlan ? parseCents(inVehicleMobile.value, true) : 0;
          const advP = isPlan ? Math.max(0, Math.min(tot, safeInt(inAdvPure.value, 0))) : 0;

          let principal = parseCents(inPrincipal.value, true);
          if (isUva && pUvas > 0 && uvaCurC > 0) principal = Math.round(pUvas * uvaCurC);
          if (principal <= 0) principal = vmv > 0 ? vmv : monthly * tot;

          const bd = showLevelC
            ? {
                pure_installment_cents: parseCents(inPure.value, true),
                insurance_cents: parseCents(inIns.value, true),
                admin_fees_cents: parseCents(inAdmin.value, true),
                delivery_fees_cents: isPlan ? parseCents(inDeliv.value, true) : 0,
                subscription_right_cents: isPlan ? parseCents(inSubRight.value, true) : 0,
                iva_cents: parseCents(inIva.value, true),
                ley_25413_cents: parseCents(inLey.value, true),
                stamps_cents: parseCents(inStamps.value, true),
                custom_items: customExtraItems.map((x) => ({ label: x.label, amount_cents: safeInt(x.amount_cents, 0) })),
              }
            : null;
          const hasBd = bd && computeLoanBreakdownTotalCents(bd) > 0;
          const effRem = Math.max(0, rem);

          const prevExisting = editingLoanId ? allLoans.find((x) => x.id === editingLoanId) : null;
          const newLoan = {
            id: editingLoanId || `loan-${Date.now().toString(36)}`,
            entity,
            principal_cents: principal,
            annual_rate_pct: isUva ? tnaUva : activeCatA === 'directo' ? 0 : Math.max(0, Number.parseFloat(inRate.value || '0') || 0),
            monthly_payment_cents: monthly,
            remaining_balance_cents: isUva && iUvas > 0 && uvaCurC > 0 ? Math.round(iUvas * effRem * uvaCurC) : monthly * effRem,
            total_installments: tot,
            remaining_installments: rem,
            account_id: selAcc.value || null,
            notes: prevExisting?.notes || '',
            amortization_system: amortSystem,
            ...(isPlan && vmv > 0 ? { vehicle_mobile_value_cents: vmv } : {}),
            ...(isPlan && advP > 0 ? { advanced_pure_installments: advP } : {}),
            ...(isUva && uvaCurC > 0 ? { uva_initial_value_cents: prevExisting?.uva_initial_value_cents || uvaCurC, uva_current_value_cents: uvaCurC } : {}),
            ...(isUva && pUvas > 0 ? { principal_uvas: pUvas } : {}),
            ...(isUva && iUvas > 0 ? { installment_uvas: iUvas } : {}),
            ...(isUva ? { tna_pct: tnaUva } : {}),
            ...(hasBd ? { breakdown: bd } : {}),
          };

          const nextLoans = editingLoanId
            ? allLoans.map((l) => (l.id === editingLoanId ? newLoan : l))
            : [...allLoans, newLoan];

          try {
            await persistLoans(nextLoans);
            showToast(editingLoanId ? trText('Préstamo actualizado.', 'Loan updated.') : trText('Préstamo / Plan guardado.', 'Loan / Plan saved.'), 'success', 2200);
            resetForm();
          } catch (err) {
            showToast(err?.message || trText('No se pudo guardar el préstamo.', 'Failed to save loan.'), 'error');
          }
        },
      },
      financeIconSvg('plus', 13),
      editingLoanId ? trText('Guardar cambios', 'Save changes') : trText('Guardar préstamo / plan', 'Save loan / plan')
    );

    formHost.append(
      ...[
        levelABar,
        levelBCommon,
        levelBSpecific,
        levelCToggle,
        h('div', { style: { display: 'flex', justifyContent: 'flex-end', gap: '8px' } }, saveBtn),
      ].filter(Boolean)
    );
  };

  renderCascadeForm();

  // Modal: Actualizar Valor UVA actual ($)
  const openUpdateUvaModal = (loan) => {
    const inNewUva = h('input', {
      type: 'text',
      class: 'input mono',
      inputmode: 'decimal',
      value: fmtPlain(safeInt(loan.uva_current_value_cents, 0)),
      placeholder: 'Ej. 1450,00',
    });
    const preview = h('div', { class: 'sub-hint mono', style: { fontSize: '12px' } }, '');
    const instUvas = Number(loan.installment_uvas || 0);
    const extrasC = loan.breakdown
      ? Math.max(0, computeLoanBreakdownTotalCents(loan.breakdown) - safeInt(loan.breakdown.pure_installment_cents, 0))
      : 0;
    const paintPrev = () => {
      const nv = parseCents(inNewUva.value, false);
      if (nv > 0 && instUvas > 0) {
        const nextMonthly = Math.round(instUvas * nv) + extrasC;
        preview.textContent = `${trText('Nueva cuota estimada:', 'New est. installment:')} ${formatMoney(nextMonthly)} (${instUvas} UVAs × ${formatMoney(nv)})`;
      } else {
        preview.textContent = '';
      }
    };
    inNewUva.addEventListener('input', paintPrev);
    paintPrev();

    openModal({
      title: trText(`Actualizar Valor UVA · ${loan.entity}`, `Update UVA Value · ${loan.entity}`),
      body: h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: '10px' } },
        h('div', { class: 'sub-hint', style: { fontSize: '12px' } }, trText('Recalcula cuota en pesos y saldo restante actualizado al instante.', 'Recalculates ARS payment and remaining balance immediately.')),
        h(
          'div',
          { style: { display: 'flex', gap: '8px', alignItems: 'flex-end' } },
          h('div', { class: 'form-field', style: { flex: '1' } }, h('label', { class: 'form-label' }, trText('Nuevo Valor UVA ($)', 'New UVA Value ($)')), inNewUva),
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-soft btn-sm',
              onClick: async (ev) => {
                ev.currentTarget.disabled = true;
                try {
                  const res = await dispatchAction('treasury.fetch_uva', {}, { recordUndo: false, silent: true });
                  if (res?.online && res.uva_value > 0) {
                    inNewUva.value = String(res.uva_value).replace('.', ',');
                    paintPrev();
                  } else {
                    showToast(res?.message || trText('Sin conexión a BCRA.', 'BCRA offline.'), 'info', 2200);
                  }
                } finally {
                  ev.currentTarget.disabled = false;
                }
              },
            },
            trText('Traer BCRA', 'Fetch BCRA')
          )
        ),
        preview
      ),
      footer: [
        h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onClick: () => closeModal() }, trText('Cancelar', 'Cancel')),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-primary btn-sm',
            onClick: async () => {
              const nv = parseCents(inNewUva.value, false);
              if (nv <= 0) return;
              const pureNext = instUvas > 0 ? Math.round(instUvas * nv) : safeInt(loan.monthly_payment_cents, 0);
              const nextMonthly = pureNext + extrasC;
              const rem = safeInt(loan.remaining_installments, 0);
              const nextLoans = allLoans.map((l) =>
                l.id === loan.id
                  ? {
                      ...l,
                      uva_current_value_cents: nv,
                      monthly_payment_cents: nextMonthly,
                      remaining_balance_cents: instUvas > 0 ? Math.round(instUvas * rem * nv) : nextMonthly * rem,
                      ...(l.breakdown ? { breakdown: { ...l.breakdown, pure_installment_cents: pureNext } } : {}),
                    }
                  : l
              );
              await persistLoans(nextLoans);
              showToast(trText('Valor UVA actualizado y cuota recalculada.', 'UVA value updated and payment recalculated.'), 'success', 2400);
              closeModal();
            },
          },
          trText('Aplicar nuevo UVA', 'Apply new UVA')
        ),
      ],
    });
  };

  // Modal: Actualizar Valor Móvil del vehículo (Plan de Ahorro)
  const openUpdateMobileValueModal = (loan) => {
    const inNewVal = h('input', {
      type: 'text',
      class: 'input mono',
      inputmode: 'decimal',
      value: fmtPlain(safeInt(loan.vehicle_mobile_value_cents || loan.principal_cents, 0)),
    });
    openModal({
      title: trText(`Actualizar Valor Móvil · ${loan.entity}`, `Update Vehicle Mobile Value · ${loan.entity}`),
      body: h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: '10px' } },
        h('div', { class: 'sub-hint', style: { fontSize: '12px' } }, trText('Recalcula automáticamente la Cuota Pura = Valor Móvil ÷ Total cuotas.', 'Automatically recalculates Pure Installment = Mobile Value ÷ Total installments.')),
        h('div', { class: 'form-field' }, h('label', { class: 'form-label' }, trText('Nuevo Valor Móvil del 0km ($)', 'New Vehicle Mobile Value ($)')), inNewVal)
      ),
      footer: [
        h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onClick: () => closeModal() }, trText('Cancelar', 'Cancel')),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-primary btn-sm',
            onClick: async () => {
              const nextVmv = parseCents(inNewVal.value, false);
              if (nextVmv <= 0) return;
              const tot = Math.max(1, safeInt(loan.total_installments, 84));
              const nextPure = Math.round(nextVmv / tot);
              const prevBd = loan.breakdown && typeof loan.breakdown === 'object' ? { ...loan.breakdown } : {};
              prevBd.pure_installment_cents = nextPure;
              const nextMonthly = computeLoanBreakdownTotalCents(prevBd) || nextPure;
              const rem = Math.max(0, safeInt(loan.remaining_installments, tot));
              const nextLoans = allLoans.map((l) =>
                l.id === loan.id
                  ? {
                      ...l,
                      principal_cents: nextVmv,
                      vehicle_mobile_value_cents: nextVmv,
                      monthly_payment_cents: nextMonthly,
                      remaining_balance_cents: nextMonthly * rem,
                      breakdown: prevBd,
                    }
                  : l
              );
              await persistLoans(nextLoans);
              showToast(trText(`Valor móvil actualizado. Nueva cuota pura: ${formatMoney(nextPure)}`, `Mobile value updated. New pure fee: ${formatMoney(nextPure)}`), 'success', 2600);
              closeModal();
            },
          },
          trText('Actualizar y recalcular', 'Update & recalculate')
        ),
      ],
    });
  };

  // Modal: Adelantar cuotas puras (Plan de Ahorro)
  const openAdvancePureModal = (loan) => {
    const inCount = h('input', { type: 'number', class: 'input mono', min: '1', max: String(Math.max(1, safeInt(loan.remaining_installments, 1))), value: '1' });
    const pureC = safeInt(loan.breakdown?.pure_installment_cents, 0) || Math.round(safeInt(loan.vehicle_mobile_value_cents || loan.principal_cents, 0) / Math.max(1, safeInt(loan.total_installments, 84)));
    openModal({
      title: trText(`Adelantar Cuotas Puras · ${loan.entity}`, `Advance Pure Installments · ${loan.entity}`),
      body: h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: '10px' } },
        h('div', { class: 'sub-hint', style: { fontSize: '12px' } }, trText(`Cada cuota pura estimada equivale a ${formatMoney(pureC)} (sin gastos administrativos ni seguros).`, `Each pure installment is estimated at ${formatMoney(pureC)} (excluding admin fees & insurance).`)),
        h('div', { class: 'form-field' }, h('label', { class: 'form-label' }, trText('Cantidad de cuotas puras a adelantar', 'Pure installments to advance')), inCount)
      ),
      footer: [
        h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onClick: () => closeModal() }, trText('Cancelar', 'Cancel')),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-primary btn-sm',
            onClick: async () => {
              const cnt = Math.max(1, safeInt(inCount.value, 1));
              const nextLoans = allLoans.map((l) => {
                if (l.id !== loan.id) return l;
                const nextAdv = safeInt(l.advanced_pure_installments, 0) + cnt;
                const nextRem = Math.max(0, safeInt(l.remaining_installments, 0) - cnt);
                return {
                  ...l,
                  advanced_pure_installments: nextAdv,
                  remaining_installments: nextRem,
                  remaining_balance_cents: Math.max(0, safeInt(l.monthly_payment_cents, 0) * nextRem),
                };
              });
              await persistLoans(nextLoans);
              showToast(trText(`Adelantaste ${cnt} cuota(s) pura(s).`, `Advanced ${cnt} pure installment(s).`), 'success', 2200);
              closeModal();
            },
          },
          trText('Registrar adelanto', 'Record advance')
        ),
      ],
    });
  };

  const openFlexiblePaymentModal = (loan) => {
    const remCur = Math.max(0, safeInt(loan.remaining_balance_cents, 0));
    const inPayAmt = h('input', {
      type: 'text',
      class: 'input mono',
      inputmode: 'decimal',
      placeholder: trText('Ej. 50000', 'e.g. 50000'),
      value: fmtPlain(remCur),
    });
    const selPayAcc = h(
      'select',
      { class: 'select' },
      ...accounts.map((a) => h('option', { value: a.id, selected: a.id === (loan.account_id || defaultFormAcc) }, a.name))
    );
    const chkDebitWallet = h('input', { type: 'checkbox', checked: true });

    openModal({
      title: trText(`Registrar pago · ${loan.entity}`, `Record payment · ${loan.entity}`),
      width: '420px',
      body: h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: '10px' } },
        h('div', { class: 'sub-hint' }, `${trText('Saldo pendiente actual:', 'Current remaining balance:')} ${formatMoney(remCur)}`),
        h('div', { class: 'form-field' }, h('label', { class: 'form-label' }, trText('Monto a abonar ($)', 'Payment amount ($)')), inPayAmt),
        h('div', { class: 'form-field' }, h('label', { class: 'form-label' }, trText('Billetera de origen', 'Source wallet')), selPayAcc),
        h(
          'label',
          { style: { display: 'inline-flex', alignItems: 'center', gap: '7px', fontSize: '12px', color: 'var(--text-secondary)', cursor: 'pointer' } },
          chkDebitWallet,
          trText('Descontar este pago de la billetera como movimiento', 'Deduct this payment from wallet as transaction')
        )
      ),
      footer: [
        h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onClick: () => closeModal() }, trText('Cancelar', 'Cancel')),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-primary btn-sm',
            'data-confirm-flex-loan-pay': loan.id,
            onClick: async () => {
              const payC = parseCents(inPayAmt.value, false);
              if (payC <= 0) {
                showToast(trText('Ingresá un monto positivo mayor a 0.', 'Enter a valid positive amount.'), 'error');
                return;
              }
              const nextRemBal = Math.max(0, remCur - payC);
              const _nowLn = new Date();
              const todayLocalLn = `${_nowLn.getFullYear()}-${String(_nowLn.getMonth() + 1).padStart(2, '0')}-${String(_nowLn.getDate()).padStart(2, '0')}`;
              const ymNow = todayLocalLn.slice(0, 7);
              const nextLoans = allLoans.map((l) =>
                l.id === loan.id ? { ...l, remaining_balance_cents: nextRemBal, last_paid_ym: ymNow } : l
              );
              await persistLoans(nextLoans);
              if (chkDebitWallet.checked) {
                const chosenAcc = selPayAcc.value || accounts[0]?.id || 'Banco';
                const accObj = accounts.find((a) => a.id === chosenAcc);
                const accTag = accObj ? `[${accObj.name}] ` : '';
                await dispatchAction('treasury.save_tx', {
                  kind: 'expense',
                  amount_cents: payC,
                  category: 'general',
                  account_id: chosenAcc,
                  concept: `${accTag}${trText('Abono préstamo', 'Loan payment')}: ${loan.entity}`,
                  date: todayLocalLn,
                  loan_id: loan.id,
                });
              }
              showToast(
                nextRemBal <= 0
                  ? trText(`${loan.entity} saldado por completo.`, `${loan.entity} fully paid off.`)
                  : trText(`Abono ${formatMoney(payC)} registrado · Quedan ${formatMoney(nextRemBal)}.`, `Recorded ${formatMoney(payC)} payment · ${formatMoney(nextRemBal)} remaining.`),
                'success',
                2400
              );
              closeModal();
            },
          },
          trText('Confirmar abono', 'Confirm payment')
        ),
      ],
    });
  };

  // Listado de préstamos activos
  const listNode =
    allLoans.length > 0
      ? h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: '10px' } },
          ...allLoans.map((loan) => {
            const sysMeta = AMORTIZATION_SYSTEMS.find((s) => s.id === loan.amortization_system) || AMORTIZATION_SYSTEMS[0];
            const isPlan = loan.amortization_system === 'plan_ahorro';
            const isUva = loan.amortization_system === 'hipotecario_uva';
            const isFlex = Boolean(loan.flexible_no_installments) || loan.amortization_system === 'flexible' || safeInt(loan.total_installments, 0) === 0;
            const tot = isFlex ? 0 : Math.max(1, safeInt(loan.total_installments, 1));
            const rem = isFlex ? 0 : Math.max(0, safeInt(loan.remaining_installments, 0));
            const paid = isFlex ? 0 : Math.max(0, tot - rem);
            const adv = safeInt(loan.advanced_pure_installments, 0);
            const prinC = Math.max(0, safeInt(loan.principal_cents, 0));
            const remBalC = Math.max(0, safeInt(loan.remaining_balance_cents, 0));
            const pct = isFlex
              ? (prinC > 0 ? Math.min(100, Math.round((Math.max(0, prinC - remBalC) / prinC) * 100)) : (remBalC <= 0 ? 100 : 0))
              : Math.min(100, Math.round((paid / tot) * 100));
            const bd = loan.breakdown && typeof loan.breakdown === 'object' ? loan.breakdown : null;
            const monthlyC = isFlex ? 0 : safeInt(loan.monthly_payment_cents, 0);
            const laborSharePct = laborIncomeCents > 0 && monthlyC > 0 ? ((monthlyC / laborIncomeCents) * 100).toFixed(1) : null;

            const bdRows = [];
            if (bd) {
              const mapItems = [
                ['pure_installment_cents', trText('Cuota Pura', 'Pure Fee')],
                ['insurance_cents', trText('Seguros', 'Insurance')],
                ['admin_fees_cents', trText('Gastos Admin.', 'Admin Fees')],
                ['delivery_fees_cents', trText('Entrega', 'Delivery')],
                ['subscription_right_cents', trText('Der. Suscrip.', 'Sub. Right')],
                ['iva_cents', 'IVA'],
                ['ley_25413_cents', 'Ley 25.413'],
                ['stamps_cents', trText('Sellos', 'Stamps')],
              ];
              for (const [k, lbl] of mapItems) {
                const v = safeInt(bd[k], 0);
                if (v > 0) bdRows.push([lbl, v]);
              }
              if (Array.isArray(bd.custom_items)) {
                for (const ci of bd.custom_items) {
                  if (safeInt(ci?.amount_cents, 0) > 0) bdRows.push([ci.label, safeInt(ci.amount_cents, 0)]);
                }
              }
            }

            return h(
              'div',
              {
                'data-loan-card': loan.id,
                style: {
                  padding: '12px 14px',
                  borderRadius: '10px',
                  background: 'var(--bg-inset)',
                  border: `1px solid ${isUva ? 'rgba(52,211,153,0.4)' : isPlan ? 'rgba(251,191,36,0.35)' : 'var(--border-hairline)'}`,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                },
              },
              h(
                'div',
                { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
                h(
                  'div',
                  { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
                  h('strong', { style: { fontSize: '13.5px', color: 'var(--text-primary)' } }, loan.entity),
                  h('span', { class: isUva ? 'tag tag-emerald' : isPlan ? 'tag tag-amber' : 'tag', style: { fontSize: '10.5px' } }, trText(sysMeta.label, sysMeta.labelEn)),
                  isUva && loan.uva_current_value_cents > 0
                    ? h('span', { class: 'tag mono', style: { fontSize: '10.5px' } }, `UVA: ${formatMoney(loan.uva_current_value_cents)} · ${loan.installment_uvas || 0} UVAs/mes`)
                    : null,
                  isPlan && loan.vehicle_mobile_value_cents > 0
                    ? h('span', { class: 'tag mono', style: { fontSize: '10.5px' } }, `${trText('Valor Móvil:', 'Mobile Val:')} ${formatMoney(loan.vehicle_mobile_value_cents)}`)
                    : null,
                  adv > 0 ? h('span', { class: 'tag tag-emerald mono', style: { fontSize: '10.5px' } }, `${adv} ${trText('puras adelantadas', 'pure advanced')}`) : null,
                  laborSharePct
                    ? h(
                        'span',
                        {
                          class: Number(laborSharePct) >= 35 ? 'tag tag-red mono' : Number(laborSharePct) >= 20 ? 'tag tag-amber mono' : 'tag tag-cyan mono',
                          'data-loan-income-share': '1',
                          style: { fontSize: '10.5px' },
                        },
                        trText(`Representa el ${laborSharePct}% de tu ingreso laboral`, `${laborSharePct}% of labor income`)
                      )
                    : null
                ),
                h(
                  'div',
                  { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
                  h(
                    'strong',
                    { class: 'mono', style: { color: isFlex ? '#F59E0B' : '#FB7185', fontSize: '14px' } },
                    isFlex ? `${formatMoney(remBalC)} ${trText('pendiente', 'left')}` : `${formatMoney(monthlyC)}/mes`
                  ),
                  h('button', { type: 'button', class: 'btn btn-ghost btn-xs', onClick: () => loadLoanIntoFormForEdit(loan) }, financeIconSvg('edit', 12), trText('Editar', 'Edit')),
                  isUva
                    ? h('button', { type: 'button', class: 'btn btn-soft btn-xs', 'data-update-uva-btn': loan.id, onClick: () => openUpdateUvaModal(loan) }, trText('Actualizar UVA', 'Update UVA'))
                    : null,
                  isPlan
                    ? h('button', { type: 'button', class: 'btn btn-soft btn-xs', onClick: () => openUpdateMobileValueModal(loan) }, trText('Valor Móvil', 'Mobile Val'))
                    : null,
                  isPlan
                    ? h('button', { type: 'button', class: 'btn btn-soft btn-xs', onClick: () => openAdvancePureModal(loan) }, trText('Adelantar puras', 'Advance pure'))
                    : null,
                  isFlex
                    ? (remBalC > 0
                        ? h(
                            'button',
                            {
                              type: 'button',
                              class: 'btn btn-primary btn-xs',
                              'data-pay-flex-loan-btn': loan.id,
                              onClick: () => openFlexiblePaymentModal(loan),
                            },
                            trText('Registrar abono ($)', 'Record payment ($)')
                          )
                        : h('span', { class: 'tag tag-emerald' }, trText('Saldado', 'Paid off')))
                    : rem > 0
                      ? h(
                          'button',
                          {
                            type: 'button',
                            class: 'btn btn-primary btn-xs',
                            onClick: async () => {
                              const _nowP = new Date();
                              const todayLocalP = `${_nowP.getFullYear()}-${String(_nowP.getMonth() + 1).padStart(2, '0')}-${String(_nowP.getDate()).padStart(2, '0')}`;
                              const ymNowP = todayLocalP.slice(0, 7);
                              const payAmtC = Math.max(0, safeInt(loan.monthly_payment_cents, 0));
                              const nextLoans = allLoans.map((l) => {
                                if (l.id !== loan.id) return l;
                                const nextRem = Math.max(0, safeInt(l.remaining_installments, 0) - 1);
                                return {
                                  ...l,
                                  remaining_installments: nextRem,
                                  remaining_balance_cents: Math.max(0, payAmtC * nextRem),
                                  last_paid_ym: ymNowP,
                                };
                              });
                              await persistLoans(nextLoans);
                              if (payAmtC > 0) {
                                await dispatchAction('treasury.save_tx', {
                                  kind: 'expense',
                                  amount_cents: payAmtC,
                                  category: 'general',
                                  account_id: loan.account_id || accounts[0]?.id || null,
                                  concept: `${trText('Cuota préstamo', 'Loan installment')} ${paid + 1}/${tot}: ${loan.entity}`,
                                  date: todayLocalP,
                                  loan_id: loan.id,
                                }, { recordUndo: false });
                              }
                              showToast(trText(`Cuota ${paid + 1}/${tot} de ${loan.entity} marcada como pagada.`, `Installment ${paid + 1}/${tot} paid.`), 'success', 2000);
                            },
                          },
                          trText('✓ Pagar cuota', '✓ Pay inst.')
                        )
                      : h('span', { class: 'tag tag-emerald' }, trText('Saldado', 'Paid off')),
                  h(
                    'button',
                    {
                      type: 'button',
                      class: 'btn btn-ghost btn-xs',
                      title: trText('Eliminar préstamo', 'Delete loan'),
                      onClick: async () => {
                        await persistLoans(allLoans.filter((l) => l.id !== loan.id));
                      },
                    },
                    financeIconSvg('trash', 12)
                  )
                )
              ),
              h(
                'div',
                { style: { display: 'flex', alignItems: 'center', gap: '10px', fontSize: '11.5px', color: 'var(--text-secondary)', flexWrap: 'wrap' } },
                isFlex
                  ? h('span', { class: 'mono' }, `${trText('Abonado:', 'Paid:')} ${formatMoney(Math.max(0, prinC - remBalC))} / ${formatMoney(prinC)} (${pct}%) · ${trText('Sin cuotas fijas', 'No fixed installments')}`)
                  : h('span', { class: 'mono' }, `${trText('Avance:', 'Progress:')} ${paid}/${tot} (${pct}%)`),
                h('span', { class: 'mono' }, `${trText('Saldo restante:', 'Remaining:')} ${formatMoney(remBalC)}`),
                loan.annual_rate_pct > 0 ? h('span', { class: 'mono' }, `TNA ${loan.annual_rate_pct}%`) : null
              ),
              h('div', { class: 'fin-budget-track', style: { marginTop: '0' } }, h('div', { class: 'fin-budget-fill', style: { width: `${pct}%`, background: isUva ? '#34D399' : isPlan ? '#FBBF24' : '#38BDF8' } })),
              bdRows.length > 0
                ? h(
                    'div',
                    { style: { display: 'flex', flexWrap: 'wrap', gap: '6px', paddingTop: '4px', borderTop: '1px dashed var(--border-hairline)' } },
                    ...bdRows.map(([lbl, val]) =>
                      h('span', { class: 'tag mono', style: { fontSize: '10.5px' } }, `${lbl}: ${formatMoney(val)}`)
                    )
                  )
                : null
            );
          })
        )
      : h('div', { class: 'sub-hint' }, trText('Todavía no cargaste préstamos, créditos hipotecarios UVA ni planes de ahorro.', 'No loans, UVA mortgages, or auto plans logged yet.'));

  return h(
    'div',
    { class: 'fin-loans-flat-root', 'data-loans-section': '1', style: { display: 'flex', flexDirection: 'column', gap: '14px' } },
    h(
      'div',
      { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
      h('span', { class: 'sub-hint', style: { fontSize: '12px' } }, trText('Elegí el tipo de financiación para ver solo los campos necesarios.', 'Pick a loan type to reveal only relevant fields.')),
      h('span', { class: 'tag mono' }, `${allLoans.length} ${trText('activos', 'active')}`)
    ),
    formHost,
    listNode
  );
}
