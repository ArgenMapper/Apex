/**
 * AEGIS — Submódulo de Finanzas: Centro Unificado "Pagos, Deudas e Inversiones"
 * Sub-barra de navegación con 3 íconos 3D expandibles (mismo estilo cápsula que la barra principal):
 *   1) Impuestos y Servicios (Boletas, Educación, Salud, Alquiler, AFIP)
 *   2) Deudas y Préstamos (Compras en Cuotas + Préstamos Personales, Hipotecarios UVA y Plan Auto)
 *   3) Inversiones y Ahorro (Plazo Fijo, FCI, CEDEARs, Cripto, Dólar y Metas)
 */

import { area3dIconSvg, clear, h } from '../../dom.js';
import { dispatchAction, formatCents } from '../../state.js';
import { closeModal, openModal } from '../../components/modal.js';
import { showToast } from '../../components/toast.js';
import { resolveObligationDueDateForYm, todayIsoDate } from './calendar-math.js';
import { buildEChartBars, buildEChartDonut, buildEChartLineArea } from './echarts-bridge.js';
import { getActiveChartTheme } from './chart-themes.js';
import { computeLoanBreakdownTotalCents } from './loans-breakdown.js';
import { financeIconSvg, safeInt, trText } from './icons.js';

export const OBLIGATIONS_SUBVIEWS = [
  {
    id: 'bills',
    icon: 'receipt',
    label: 'Impuestos y Servicios',
    labelEn: 'Taxes & Utilities',
    color: '#FBBF24',
  },
  {
    id: 'debts',
    icon: 'credit-card',
    label: 'Deudas y Préstamos',
    labelEn: 'Debts & Loans',
    color: '#FB7185',
  },
  {
    id: 'investments',
    icon: 'trending',
    label: 'Inversiones y Ahorro',
    labelEn: 'Investments & Savings',
    color: '#34D399',
  },
];

/**
 * Construye una cápsula centrada genérica de íconos 3D expandibles (mismo estándar visual en todo Finanzas).
 */
export function buildFinance3dSubNavBar(items = [], activeId = '', onSelect = null, { ariaLabel = '', dataWrap = '1', dataTabAttr = 'data-fin-subtab' } = {}) {
  const safeItems = Array.isArray(items) ? items : [];
  const cur = safeItems.some((v) => v.id === activeId) ? activeId : safeItems[0]?.id || '';
  return h(
    'div',
    { class: 'fin-subnav-3d-wrap', 'data-fin-3d-subnav': dataWrap },
    h(
      'nav',
      {
        class: 'app-bento-pill-tabs fin-expandable-3d-tabs fin-obligations-subtabs',
        role: 'tablist',
        'aria-label': ariaLabel || trText('Subsecciones de Finanzas', 'Finance Subsections'),
      },
      ...safeItems.map((sv) => {
        const active = cur === sv.id;
        const lbl = trText(sv.label, sv.labelEn || sv.label);
        const btnProps = {
          type: 'button',
          role: 'tab',
          class: `app-bento-pill-tab fin-nav-3d-pill ${active ? 'active' : ''}`.trim(),
          'aria-selected': active ? 'true' : 'false',
          'aria-label': lbl,
          title: lbl,
          [dataTabAttr]: sv.id,
          onClick: () => {
            if (typeof onSelect === 'function') onSelect(sv.id);
          },
        };
        return h(
          'button',
          btnProps,
          h('span', { class: 'fin-nav-3d-ico', 'aria-hidden': 'true' }, area3dIconSvg(sv.icon, 20)),
          h('span', { class: 'fin-nav-pill-label' }, lbl)
        );
      })
    )
  );
}

/**
 * Construye la cápsula centrada con 3 íconos 3D expandibles (idéntica a la barra principal de Finanzas).
 */
export function buildObligations3dSubNavBar(activeSubView, onSelectSubView) {
  const navWrap = buildFinance3dSubNavBar(OBLIGATIONS_SUBVIEWS, activeSubView, onSelectSubView, {
    ariaLabel: trText('Subsecciones de Pagos, Deudas e Inversiones', 'Bills, Debts & Investments Subsections'),
    dataWrap: 'obligations',
    dataTabAttr: 'data-obligations-subtab',
  });
  navWrap.setAttribute('data-obligations-3d-subnav', '1');
  return navWrap;
}

/**
 * Calcula Patrimonio Neto Real = Activos (Liquidez + Portafolio) − Pasivos (Préstamos + Cuotas + Debo).
 * Separa además las boletas/servicios pendientes del mes para visibilidad completa sin confundir deuda financiera.
 */
export function computeNetWorthSummary({
  tr = null,
  liquidCents = 0,
  portfolioCents = 0,
  obligations = null,
  loans = null,
  installments = null,
  sharedDebts = null,
  resolveDueState = null,
} = {}) {
  const safeLiquid = safeInt(liquidCents, 0);
  const safePort = Math.max(0, safeInt(portfolioCents, 0));
  const assetsCents = safeLiquid + safePort;

  const loansList = Array.isArray(loans) ? loans : (Array.isArray(tr?.loans) ? tr.loans : []);
  const instList = Array.isArray(installments) ? installments : (Array.isArray(tr?.installments) ? tr.installments : []);
  const sharedList = Array.isArray(sharedDebts) ? sharedDebts : (Array.isArray(tr?.shared_debts) ? tr.shared_debts : []);
  const oblList = Array.isArray(obligations) ? obligations : (Array.isArray(tr?.obligations) ? tr.obligations : []);

  let loansDebtCents = 0;
  let activeLoansCount = 0;
  for (const l of loansList) {
    if (!l || l.deleted_at || l.status === 'paid_off') continue;
    const isFlex = Boolean(l.flexible_no_installments) || l.amortization_system === 'flexible' || safeInt(l.total_installments, 0) === 0;
    const remBal = Math.max(0, safeInt(l.remaining_balance_cents, 0));
    const remInst = isFlex ? 0 : Math.max(0, safeInt(l.remaining_installments, 0));
    const fallbackRem = !isFlex && remBal <= 0 && remInst > 0 ? remInst * Math.max(0, safeInt(l.monthly_payment_cents, 0)) : remBal;
    if (fallbackRem > 0 || remInst > 0) {
      loansDebtCents += fallbackRem;
      activeLoansCount += 1;
    }
  }

  let installmentsDebtCents = 0;
  let activeInstallmentsCount = 0;
  for (const it of instList) {
    if (!it || it.deleted_at) continue;
    const tot = Math.max(1, safeInt(it.total_cuotas ?? it.total_installments, 1));
    const paid = Math.max(0, safeInt(it.paid_cuotas ?? it.paid_installments, 0));
    const rem = Math.max(0, tot - paid);
    const quota = Math.max(0, safeInt(it.cuota_cents ?? it.installment_cents, 0));
    if (rem > 0 && quota > 0) {
      installmentsDebtCents += rem * quota;
      activeInstallmentsCount += 1;
    }
  }

  let sharedOweCents = 0;
  let sharedOwedToMeCents = 0;
  for (const sd of sharedList) {
    if (!sd || sd.deleted_at || sd.status === 'settled') continue;
    const amt = Math.max(0, safeInt(sd.amount_cents, 0));
    if (amt <= 0) continue;
    if (sd.direction === 'i_owe') sharedOweCents += amt;
    else if (sd.direction === 'owed_to_me' || sd.direction === 'they_owe_me') sharedOwedToMeCents += amt;
  }

  let pendingBillsCents = 0;
  let pendingBillsCount = 0;
  const nowRef = new Date();
  for (const ob of oblList) {
    if (!ob || ob.deleted_at) continue;
    const isPaid =
      (typeof resolveDueState === 'function' ? Boolean(resolveDueState(ob, nowRef)?.isPaid) : ob.status === 'paid');
    if (isPaid) continue;
    const amt = Math.max(0, safeInt(ob.amount_cents, 0));
    if (amt > 0) {
      pendingBillsCents += amt;
      pendingBillsCount += 1;
    }
  }

  const liabilitiesCents = loansDebtCents + installmentsDebtCents + sharedOweCents;
  const netWorthCents = assetsCents - liabilitiesCents;
  const netWorthAfterBillsCents = netWorthCents - pendingBillsCents;

  return {
    liquidCents: safeLiquid,
    portfolioCents: safePort,
    assetsCents,
    loansDebtCents,
    activeLoansCount,
    installmentsDebtCents,
    activeInstallmentsCount,
    sharedOweCents,
    sharedOwedToMeCents,
    liabilitiesCents,
    pendingBillsCents,
    pendingBillsCount,
    netWorthCents,
    netWorthAfterBillsCents,
  };
}

/**
 * KPIs + Gráficos ECharts mejorados para la sub-vista "Deudas y Préstamos" (Cuotas + Préstamos c/cuotas y flexibles sin cuotas).
 */
export function buildDebtsOverviewAndCharts({
  loans = [],
  installments = [],
  laborIncomeCents = 0,
  formatMoney = (c) => formatCents(c),
  formatCompactAxis = (c) => `$${Math.round(c / 100)}`,
  renderExplainStrip = null,
} = {}) {
  const ct = getActiveChartTheme();
  const isFlexLoanFn = (l) =>
    Boolean(l?.flexible_no_installments) || l?.amortization_system === 'flexible' || safeInt(l?.total_installments, 0) === 0;

  const activeLoans = (Array.isArray(loans) ? loans : []).filter((l) => {
    if (!l || l.deleted_at || l.status === 'paid_off') return false;
    return isFlexLoanFn(l) ? safeInt(l.remaining_balance_cents, 0) > 0 : safeInt(l.remaining_installments, 0) > 0;
  });
  const activeFlexLoans = activeLoans.filter(isFlexLoanFn);
  const activeQuotaLoans = activeLoans.filter((l) => !isFlexLoanFn(l));

  const activeInst = (Array.isArray(installments) ? installments : []).filter((it) => {
    if (!it || it.deleted_at) return false;
    const tot = Math.max(1, safeInt(it.total_cuotas ?? it.total_installments, 1));
    const paid = Math.max(0, safeInt(it.paid_cuotas ?? it.paid_installments, 0));
    return Math.max(0, tot - paid) > 0;
  });

  const monthlyLoansCents = activeQuotaLoans.reduce((s, l) => s + Math.max(0, safeInt(l.monthly_payment_cents, 0)), 0);
  const monthlyInstCents = activeInst.reduce((s, it) => s + Math.max(0, safeInt(it.cuota_cents ?? it.installment_cents, 0)), 0);
  const totalMonthlyDebtCents = monthlyLoansCents + monthlyInstCents;

  const remainingQuotaLoansCents = activeQuotaLoans.reduce((s, l) => s + Math.max(0, safeInt(l.remaining_balance_cents, 0)), 0);
  const remainingFlexLoansCents = activeFlexLoans.reduce((s, l) => s + Math.max(0, safeInt(l.remaining_balance_cents, 0)), 0);
  const remainingLoansCents = remainingQuotaLoansCents + remainingFlexLoansCents;
  const remainingInstCents = activeInst.reduce((s, it) => {
    const tot = Math.max(1, safeInt(it.total_cuotas ?? it.total_installments, 1));
    const paid = Math.max(0, safeInt(it.paid_cuotas ?? it.paid_installments, 0));
    const rem = Math.max(0, tot - paid);
    return s + rem * Math.max(0, safeInt(it.cuota_cents ?? it.installment_cents, 0));
  }, 0);
  const totalRemainingDebtCents = remainingLoansCents + remainingInstCents;

  // Avance ponderado por monto real pagado ($) sobre deuda total original (incluye deudas flexibles sin cuotas)
  let totalOrigValueCents = 0;
  let totalPaidValueCents = 0;
  for (const l of loans || []) {
    if (!l || l.deleted_at) continue;
    const isFlex = isFlexLoanFn(l);
    const remBal = Math.max(0, safeInt(l.remaining_balance_cents, 0));
    const orig = isFlex
      ? Math.max(remBal, safeInt(l.principal_cents, 0))
      : Math.max(remBal, Math.max(1, safeInt(l.total_installments, 1)) * Math.max(0, safeInt(l.monthly_payment_cents, 0)), safeInt(l.principal_cents, 0));
    totalOrigValueCents += orig;
    totalPaidValueCents += Math.max(0, orig - remBal);
  }
  for (const it of installments || []) {
    if (!it || it.deleted_at) continue;
    const t = Math.max(1, safeInt(it.total_cuotas ?? it.total_installments, 1));
    const p = Math.max(0, Math.min(t, safeInt(it.paid_cuotas ?? it.paid_installments, 0)));
    const q = Math.max(0, safeInt(it.cuota_cents ?? it.installment_cents, 0));
    totalOrigValueCents += t * q;
    totalPaidValueCents += p * q;
  }
  const payoffPct = totalOrigValueCents > 0 ? Math.min(100, Math.round((totalPaidValueCents / totalOrigValueCents) * 100)) : 100;
  const debtToIncomePct = laborIncomeCents > 0 ? Math.round((totalMonthlyDebtCents / laborIncomeCents) * 100) : null;

  // Proyección de carga mensual de deudas a 12 meses (curva de liberación)
  const projLabels = [];
  const projLoans = [];
  const projInst = [];
  const now = new Date();
  for (let m = 0; m < 12; m += 1) {
    const d = new Date(now.getFullYear(), now.getMonth() + m, 1);
    projLabels.push(`${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getFullYear()).slice(2)}`);
    let lSum = 0;
    for (const l of activeQuotaLoans) {
      if (safeInt(l.remaining_installments, 0) > m) {
        lSum += Math.max(0, safeInt(l.monthly_payment_cents, 0));
      }
    }
    let iSum = 0;
    for (const it of activeInst) {
      const tot = Math.max(1, safeInt(it.total_cuotas ?? it.total_installments, 1));
      const paid = Math.max(0, safeInt(it.paid_cuotas ?? it.paid_installments, 0));
      const rem = Math.max(0, tot - paid);
      if (rem > m) iSum += Math.max(0, safeInt(it.cuota_cents ?? it.installment_cents, 0));
    }
    projLoans.push(lSum);
    projInst.push(iSum);
  }

  // Composición del Saldo Total Adeudado (Capital c/cuotas vs. Deuda Flexible sin cuotas vs. Compras en Cuotas vs. Cargos)
  let pureCapCents = 0;
  let feesAndTaxCents = 0;
  for (const l of activeQuotaLoans) {
    const mC = Math.max(0, safeInt(l.monthly_payment_cents, 0));
    if (l.breakdown && computeLoanBreakdownTotalCents(l.breakdown) > 0) {
      const pC = Math.max(0, safeInt(l.breakdown.pure_installment_cents, 0));
      pureCapCents += pC;
      feesAndTaxCents += Math.max(0, mC - pC);
    } else {
      pureCapCents += mC;
    }
  }
  const compItems = [
    { id: 'loans_quota', label: trText('Préstamos c/ Cuotas (saldo)', 'Loans w/ Installments (bal.)'), value: remainingQuotaLoansCents, color: ct.primary || '#38BDF8' },
    { id: 'loans_flex', label: trText('Deuda Flexible (sin cuotas)', 'Flexible Debt (no inst.)'), value: remainingFlexLoansCents, color: '#F59E0B' },
    { id: 'inst', label: trText('Compras en Cuotas (saldo)', 'Installment Purchases (bal.)'), value: remainingInstCents, color: ct.expense || '#FB7185' },
  ].filter((x) => x.value > 0);

  // Desglose por entidad / concepto para gráfico de barras comparativo (Saldo pendiente vs Ya pagado)
  const entityBreakdown = [
    ...activeLoans.map((l) => {
      const remBal = Math.max(0, safeInt(l.remaining_balance_cents, 0));
      const orig = Math.max(remBal, safeInt(l.principal_cents, 0));
      return {
        label: String(l.entity || 'Préstamo').slice(0, 16),
        paid: Math.max(0, orig - remBal),
        remaining: remBal,
      };
    }),
    ...activeInst.map((it) => {
      const t = Math.max(1, safeInt(it.total_cuotas ?? it.total_installments, 1));
      const p = Math.max(0, Math.min(t, safeInt(it.paid_cuotas ?? it.paid_installments, 0)));
      const q = Math.max(0, safeInt(it.cuota_cents ?? it.installment_cents, 0));
      return {
        label: String(it.title || it.concept || 'Cuotas').slice(0, 16),
        paid: p * q,
        remaining: Math.max(0, t - p) * q,
      };
    }),
  ]
    .sort((a, b) => b.remaining - a.remaining)
    .slice(0, 6);

  const kpiCards = [
    {
      icon: 'bank',
      tone: totalRemainingDebtCents > 0 ? 'is-warning' : 'is-positive',
      title: trText('Saldo Total Adeudado', 'Total Remaining Debt'),
      kpi: formatMoney(totalRemainingDebtCents),
      pct: Math.max(5, 100 - payoffPct),
      meta: trText(
        `Préstamos ${formatMoney(remainingQuotaLoansCents)} · Flexibles ${formatMoney(remainingFlexLoansCents)} · Cuotas ${formatMoney(remainingInstCents)}`,
        `Loans ${formatMoney(remainingQuotaLoansCents)} · Flexible ${formatMoney(remainingFlexLoansCents)} · Inst. ${formatMoney(remainingInstCents)}`
      ),
      explain: trText('Capital e importe total restante para quedar libre de deudas (c/cuotas, sin cuotas y tarjetas).', 'Total remaining balance across fixed loans, flexible debt, and installment purchases.'),
    },
    {
      icon: 'credit-card',
      tone: debtToIncomePct != null && debtToIncomePct >= 35 ? 'is-danger' : debtToIncomePct != null && debtToIncomePct >= 20 ? 'is-warning' : 'is-info',
      title: trText('Carga Mensual Fija', 'Fixed Monthly Debt Load'),
      kpi: formatMoney(totalMonthlyDebtCents),
      pct: debtToIncomePct != null ? Math.min(100, debtToIncomePct) : totalMonthlyDebtCents > 0 ? 45 : 0,
      meta: debtToIncomePct != null
        ? trText(`${debtToIncomePct}% de tu ingreso laboral · ${activeFlexLoans.length} deuda(s) sin cuota fija`, `${debtToIncomePct}% of labor income · ${activeFlexLoans.length} flexible debt(s)`)
        : trText(`Préstamos ${formatMoney(monthlyLoansCents)} + Cuotas ${formatMoney(monthlyInstCents)}`, `Loans ${formatMoney(monthlyLoansCents)} + Inst. ${formatMoney(monthlyInstCents)}`),
      explain: trText('Cuota mensual exigible entre préstamos y compras en cuotas. Las deudas flexibles sin cuotas no asfixian el compromiso mensual.', 'Required monthly quota for loans and installments. Flexible no-installment debts stay excluded from fixed monthly pressure.'),
    },
    {
      icon: 'check-circle',
      tone: payoffPct >= 70 ? 'is-positive' : payoffPct >= 35 ? 'is-info' : 'is-warning',
      title: trText('Avance Real Amortizado', 'Principal Amortized Progress'),
      kpi: `${payoffPct}%`,
      pct: payoffPct,
      meta: trText(`${formatMoney(totalPaidValueCents)} ya cancelado de ${formatMoney(totalOrigValueCents)}`, `${formatMoney(totalPaidValueCents)} repaid of ${formatMoney(totalOrigValueCents)}`),
      explain: trText('Porcentaje ponderado en dinero real ya amortizado (tanto de cuotas fijas como de abonos libres).', 'Money-weighted payoff progress combining fixed installments and flexible partial payments.'),
    },
    {
      icon: 'sliders',
      tone: feesAndTaxCents > 0 ? 'is-warning' : 'is-info',
      title: trText('Cargos Extras / Sin Cuota', 'Extra Fees / Flexible Balance'),
      kpi: feesAndTaxCents > 0 ? `${formatMoney(feesAndTaxCents)}/m` : formatMoney(remainingFlexLoansCents),
      pct: totalMonthlyDebtCents > 0 && feesAndTaxCents > 0 ? Math.min(100, Math.round((feesAndTaxCents / Math.max(1, totalMonthlyDebtCents)) * 100)) : remainingFlexLoansCents > 0 ? 50 : 0,
      meta: feesAndTaxCents > 0
        ? trText(`Seguros/IVA/Ley sobre cuota pura ${formatMoney(pureCapCents)}/m`, `Insurance/VAT on pure fee ${formatMoney(pureCapCents)}/m`)
        : trText(`${activeFlexLoans.length} deuda(s) sin cuotas · ${activeInst.length} en cuotas`, `${activeFlexLoans.length} flexible · ${activeInst.length} installments`),
      explain: trText('Separa seguros/impuestos incluidos en cuotas o resume el saldo abierto que pagás a tu ritmo sin cuota fija.', 'Breaks out extra fees/taxes in installments or tracks flexible open debts paid at your pace.'),
    },
  ];

  const headerStrip =
    typeof renderExplainStrip === 'function'
      ? renderExplainStrip(
          trText('Panorama de Deudas, Cuotas y Préstamos', 'Debts, Installments & Loans Overview'),
          trText('Desglose financiero integral de pasivos exigibles por mes, deudas flexibles sin cuotas y curva de amortización.', 'Full breakdown of monthly debt pressure, flexible no-installment balances, and payoff horizon.'),
          kpiCards
        )
      : null;

  const chartsRow = h(
    'div',
    { class: 'fin-charts-2x2', 'data-debts-charts': '1' },
    h(
      'div',
      { class: 'fin-chart-card' },
      h(
        'div',
        { class: 'fin-chart-head' },
        h('span', { class: 'fin-chart-title', style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } }, financeIconSvg('pie-chart', 14), trText('Composición del Saldo Adeudado', 'Remaining Debt Composition')),
        h('span', { class: 'tag mono' }, formatMoney(totalRemainingDebtCents))
      ),
      buildEChartDonut({
        items: compItems.length > 0 ? compItems : [{ id: 'empty', label: trText('Sin deuda activa', 'No active debt'), value: 1, color: '#34D399' }],
        centerTitle: formatCompactAxis(totalRemainingDebtCents),
        centerSub: trText('Saldo deuda', 'Debt balance'),
        height: 220,
        valueFormatter: (v) => (compItems.length > 0 ? formatMoney(v) : trText('Libre de deudas', 'Debt free')),
        theme: ct,
      })
    ),
    entityBreakdown.length > 0
      ? h(
          'div',
          { class: 'fin-chart-card' },
          h(
            'div',
            { class: 'fin-chart-head' },
            h('span', { class: 'fin-chart-title', style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } }, financeIconSvg('bar-chart', 14), trText('Pagado vs. Pendiente por Deuda', 'Paid vs. Remaining per Debt')),
            h('span', { class: 'tag mono' }, `${payoffPct}% ${trText('pago', 'paid')}`)
          ),
          buildEChartBars({
            labels: entityBreakdown.map((e) => e.label),
            series: [
              { name: trText('Ya pagado', 'Paid'), color: ct.income || '#34D399', data: entityBreakdown.map((e) => e.paid) },
              { name: trText('Saldo restante', 'Remaining'), color: ct.expense || '#FB7185', data: entityBreakdown.map((e) => e.remaining) },
            ],
            height: 220,
            valueFormatter: (v) => formatMoney(v),
            axisFormatter: (v) => formatCompactAxis(v),
            ariaLabel: trText('Comparativa pagado vs saldo restante por deuda', 'Paid vs remaining balance per debt'),
            theme: ct,
          })
        )
      : h(
          'div',
          { class: 'fin-chart-card' },
          h(
            'div',
            { class: 'fin-chart-head' },
            h('span', { class: 'fin-chart-title', style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } }, financeIconSvg('trending', 14), trText('Curva de Liberación de Deuda (12 meses)', '12-Month Debt Payoff Curve')),
            h('span', { class: 'tag mono' }, `${formatMoney(totalMonthlyDebtCents)}/mes`)
          ),
          buildEChartLineArea({
            labels: projLabels,
            series: [
              { name: trText('Préstamos / Planes / UVA', 'Loans / Plans / UVA'), color: ct.primary || '#38BDF8', data: projLoans },
              { name: trText('Compras en Cuotas', 'Installments'), color: ct.expense || '#FB7185', data: projInst },
            ],
            height: 220,
            valueFormatter: (v) => formatMoney(v),
            axisFormatter: (v) => formatCompactAxis(v),
            ariaLabel: trText('Curva de liberación de deuda a 12 meses', '12-month debt payoff curve'),
            theme: ct,
          })
        )
  );

  const releaseCurveRow =
    entityBreakdown.length > 0 && totalMonthlyDebtCents > 0
      ? h(
          'div',
          { class: 'fin-chart-card', 'data-debts-release-curve': '1' },
          h(
            'div',
            { class: 'fin-chart-head' },
            h('span', { class: 'fin-chart-title', style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } }, financeIconSvg('trending', 14), trText('Proyección de Liberación Mensual (12 meses)', '12-Month Debt Relief Projection')),
            h('span', { class: 'tag mono' }, `${formatMoney(totalMonthlyDebtCents)}/mes`)
          ),
          buildEChartLineArea({
            labels: projLabels,
            series: [
              { name: trText('Préstamos c/ Cuotas', 'Installment Loans'), color: ct.primary || '#38BDF8', data: projLoans },
              { name: trText('Compras en Cuotas', 'Installments'), color: ct.expense || '#FB7185', data: projInst },
            ],
            height: 200,
            valueFormatter: (v) => formatMoney(v),
            axisFormatter: (v) => formatCompactAxis(v),
            ariaLabel: trText('Proyección de liberación mensual 12 meses', '12-month debt relief projection'),
            theme: ct,
          })
        )
      : null;

  return h('div', { style: { display: 'flex', flexDirection: 'column', gap: '14px' }, 'data-debts-overview': '1' }, headerStrip, chartsRow, releaseCurveRow);
}

/**
 * KPIs + 2 Gráficos ECharts dedicados para la sub-vista "Inversiones y Ahorro".
 */
export function buildInvestmentsOverviewAndCharts({
  investments = [],
  liquidityCents = 0,
  savingsGoals = [],
  computeCurrentValueCents,
  formatMoney = (c) => formatCents(c),
  formatCompactAxis = (c) => `$${Math.round(c / 100)}`,
  renderExplainStrip = null,
} = {}) {
  const ct = getActiveChartTheme();
  const invList = Array.isArray(investments) ? investments : [];
  const valOf = (inv) => (typeof computeCurrentValueCents === 'function' ? computeCurrentValueCents(inv) : safeInt(inv.current_value_cents || inv.invested_cents, 0));

  let totalInvestedCents = 0;
  let totalCurrentCents = 0;
  let nonLinkedCurrentCents = 0;
  const byType = new Map();
  const barLabels = [];
  const barCost = [];
  const barCur = [];

  const invTypeLabel = (inv) => {
    const raw = String(inv.asset_type || inv.mode || inv.instrument || '').trim().toLowerCase();
    const map = {
      plazo_fijo: trText('Plazo Fijo', 'Term Deposit'),
      remunerada: trText('Cuenta Remunerada', 'Yield Account'),
      mp_ars: trText('Mercado Pago ARS', 'Mercado Pago ARS'),
      mp_usd: trText('Dólar Mercado Pago', 'Mercado Pago USD'),
      cedear: 'CEDEARs',
      cedears: 'CEDEARs',
      crypto: trText('Cripto', 'Crypto'),
      usd: trText('Dólares', 'USD'),
      stock_arg: trText('Acciones AR', 'AR Stocks'),
      stock_usa: trText('Acciones USA', 'US Stocks'),
      bond: trText('Bonos / ON', 'Bonds'),
      fci: 'FCI',
      activos: trText('Activos', 'Assets'),
    };
    return map[raw] || (raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : trText('Otro', 'Other'));
  };

  for (const inv of invList) {
    const cost = Math.max(0, safeInt(inv.capital_cents ?? inv.principal_cents ?? inv.invested_cents, 0));
    const cur = Math.max(0, safeInt(valOf(inv), cost));
    const isLinked = Boolean(inv?.link_wallet_balance === true && inv?.mode === 'remunerada');
    totalInvestedCents += cost;
    totalCurrentCents += cur;
    if (!isLinked) nonLinkedCurrentCents += cur;
    const tKey = invTypeLabel(inv);
    byType.set(tKey, (byType.get(tKey) || 0) + cur);
    barLabels.push(String(inv.title || inv.name || tKey).slice(0, 16));
    barCost.push(cost);
    barCur.push(cur);
  }

  const goalsSavedCents = (Array.isArray(savingsGoals) ? savingsGoals : []).reduce((s, g) => s + Math.max(0, safeInt(g.saved_cents, 0)), 0);
  const gainCents = totalCurrentCents - totalInvestedCents;
  const roiPct = totalInvestedCents > 0 ? ((gainCents / totalInvestedCents) * 100).toFixed(1) : '0.0';
  // Anti-duplicación: los saldos de billeteras remuneradas vinculadas ya están incluidos en liquidityCents
  const totalReserveCents = Math.max(0, liquidityCents) + nonLinkedCurrentCents;

  const palette = ['#34D399', '#38BDF8', '#A78BFA', '#FBBF24', '#FB7185', '#2DD4BF'];
  const donutItems = Array.from(byType.entries()).map(([lbl, val], i) => ({
    id: `inv_${i}`,
    label: lbl,
    value: val,
    color: palette[i % palette.length],
  }));

  const kpiCards = [
    {
      icon: 'trending',
      tone: totalCurrentCents > 0 ? 'is-positive' : 'is-info',
      title: trText('Capital Invertido y Valuación', 'Invested Portfolio Value'),
      kpi: formatMoney(totalCurrentCents),
      pct: totalReserveCents > 0 ? Math.min(100, Math.round((totalCurrentCents / totalReserveCents) * 100)) : 0,
      meta: trText(`${invList.length} activo(s) · Costo inicial ${formatMoney(totalInvestedCents)}`, `${invList.length} asset(s) · Cost basis ${formatMoney(totalInvestedCents)}`),
      explain: trText('Valuación actualizada de tus plazos fijos, FCI, acciones, CEDEARs, cripto o ahorro invertido.', 'Current valuation across term deposits, funds, stocks, crypto, and savings.'),
    },
    {
      icon: 'activity',
      tone: gainCents >= 0 ? 'is-positive' : 'is-danger',
      title: trText('Rendimiento Acumulado', 'Cumulative Return'),
      kpi: `${gainCents >= 0 ? '+' : ''}${formatMoney(gainCents)}`,
      pct: Math.min(100, Math.max(5, Math.round(Math.abs(Number(roiPct)) * 2))),
      meta: trText(`ROI neto: ${gainCents >= 0 ? '+' : ''}${roiPct}% sobre capital aportado`, `Net ROI: ${gainCents >= 0 ? '+' : ''}${roiPct}% on cost basis`),
      explain: trText('Diferencia neta entre el valor actual de tus inversiones y el capital que invertiste originalmente.', 'Net gain/loss between current value and invested cost basis.'),
    },
    {
      icon: 'shield',
      tone: 'is-info',
      title: trText('Respaldo Total (Liquidez + Ahorro)', 'Total Reserve (Cash + Invested)'),
      kpi: formatMoney(totalReserveCents),
      pct: totalReserveCents > 0 ? Math.min(100, Math.round((Math.max(0, liquidityCents) / totalReserveCents) * 100)) : 0,
      meta: trText(`Billeteras ${formatMoney(liquidityCents)} · Metas reservadas ${formatMoney(goalsSavedCents)}`, `Wallets ${formatMoney(liquidityCents)} · Goals ${formatMoney(goalsSavedCents)}`),
      explain: trText('Patrimonio líquido combinado entre saldo disponible en cuentas e inversiones activas.', 'Combined liquid net worth across wallets and active investments.'),
    },
  ];

  const headerStrip =
    typeof renderExplainStrip === 'function'
      ? renderExplainStrip(
          trText('Panorama de Inversiones y Ahorro', 'Investments & Savings Overview'),
          trText('Seguí la distribución de tu cartera, rendimientos reales y respaldo de ahorro sin mezclarlo con gastos diarios.', 'Track portfolio allocation, real returns, and savings reserves separately from daily expenses.'),
          kpiCards
        )
      : null;

  const chartsRow = h(
    'div',
    { class: 'fin-charts-2x2', 'data-investments-charts': '1' },
    h(
      'div',
      { class: 'fin-chart-card' },
      h(
        'div',
        { class: 'fin-chart-head' },
        h('span', { class: 'fin-chart-title', style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } }, financeIconSvg('pie-chart', 14), trText('Distribución de Cartera', 'Portfolio Allocation')),
        h('span', { class: 'tag mono' }, `${invList.length} ${trText('activos', 'assets')}`)
      ),
      buildEChartDonut({
        items: donutItems.length > 0 ? donutItems : [{ id: 'empty', label: trText('Sin inversiones cargadas', 'No investments yet'), value: 1, color: '#38BDF8' }],
        centerTitle: formatCompactAxis(totalCurrentCents),
        centerSub: trText('Portafolio', 'Portfolio'),
        height: 215,
        valueFormatter: (v) => (donutItems.length > 0 ? formatMoney(v) : trText('Agregá tu primera inversión', 'Add your first investment')),
        theme: ct,
      })
    ),
    h(
      'div',
      { class: 'fin-chart-card' },
      h(
        'div',
        { class: 'fin-chart-head' },
        h('span', { class: 'fin-chart-title', style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } }, financeIconSvg('bar-chart', 14), trText('Invertido vs. Valor Actual', 'Invested vs. Current Value')),
        h('span', { class: gainCents >= 0 ? 'tag tag-emerald mono' : 'tag tag-red mono' }, `${gainCents >= 0 ? '+' : ''}${roiPct}%`)
      ),
      buildEChartBars({
        labels: barLabels.length > 0 ? barLabels.slice(0, 8) : [trText('Sin activos', 'No assets')],
        series: [
          { name: trText('Invertido', 'Invested'), color: ct.primary || '#38BDF8', data: barCost.length > 0 ? barCost.slice(0, 8) : [0] },
          { name: trText('Valor Actual', 'Current'), color: ct.income || '#34D399', data: barCur.length > 0 ? barCur.slice(0, 8) : [0] },
        ],
        height: 215,
        valueFormatter: (v) => formatMoney(v),
        axisFormatter: (v) => formatCompactAxis(v),
        ariaLabel: trText('Comparativa invertido vs valor actual', 'Invested vs current value comparison'),
        theme: ct,
      })
    )
  );

  return h('div', { style: { display: 'flex', flexDirection: 'column', gap: '14px' }, 'data-investments-overview': '1' }, headerStrip, chartsRow);
}

// ============================================================================
// Ventana de confirmación de 7 días + Mini-Calendario para Ingresos/Gastos Fijos
// ============================================================================

function daysBetweenIsoLocal(fromIso, toIso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(fromIso || '')) || !/^\d{4}-\d{2}-\d{2}$/.test(String(toIso || ''))) return null;
  const a = new Date(`${fromIso}T00:00:00`).getTime();
  const b = new Date(`${toIso}T00:00:00`).getTime();
  return Math.round((b - a) / 86400000);
}

/**
 * Calcula todos los ingresos fijos, gastos fijos y obligaciones en estado `pending_confirmation`
 * (llegó su fecha programada del mes actual y tienen una ventana de confirmación de 7 días).
 */
export function computePendingConfirmationItems(trState, { todayIso = todayIsoDate(), windowDays = 7 } = {}) {
  const tr = trState || {};
  const currYm = String(todayIso || todayIsoDate()).slice(0, 7);
  const txs = Array.isArray(tr.transactions) ? tr.transactions : [];
  const monthTxs = txs.filter((tx) => tx && !tx.deleted_at && String(tx.date || '').startsWith(currYm));
  const paidRecIds = new Set(monthTxs.map((tx) => String(tx.recurring_id || '')).filter(Boolean));
  const paidOblIds = new Set(monthTxs.map((tx) => String(tx.obligation_id || '')).filter(Boolean));

  const out = [];

  // 1. Recurring items (ingresos fijos y gastos fijos)
  const recurring = Array.isArray(tr.recurring_items) ? tr.recurring_items : [];
  for (const rec of recurring) {
    if (!rec || rec.deleted_at || rec.active === false) continue;
    const rid = String(rec.id || '');
    if (!rid || paidRecIds.has(rid) || String(rec.last_applied_month || '') === currYm) continue;
    const recSchedType = String(rec.schedule_type || 'day_of_month');
    if (recSchedType === 'bimonthly' || recSchedType === 'quarterly' || recSchedType === 'yearly') {
      const startIsoRec = String(rec.start_date || '').slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(startIsoRec)) {
        const sy = Number(startIsoRec.slice(0, 4));
        const sm = Number(startIsoRec.slice(5, 7));
        const cy = Number(currYm.slice(0, 4));
        const cm = Number(currYm.slice(5, 7));
        const diffM = (cy - sy) * 12 + (cm - sm);
        const stepM = recSchedType === 'bimonthly' ? 2 : recSchedType === 'quarterly' ? 3 : 12;
        if (diffM < 0 || diffM % stepM !== 0) continue;
      }
    }
    const schedIso = resolveObligationDueDateForYm(rec, currYm);
    const skips = Array.isArray(rec.skipped_dates) ? rec.skipped_dates : [];
    if (skips.includes(schedIso)) continue;

    const elapsed = daysBetweenIsoLocal(schedIso, todayIso);
    if (elapsed === null || elapsed < 0) continue;
    const daysRemaining = Math.max(0, windowDays - elapsed);
    out.push({
      id: rid,
      itemType: 'recurring',
      kind: rec.kind === 'income' ? 'income' : 'expense',
      title: String(rec.title || rec.name || trText('Movimiento fijo', 'Fixed entry')),
      amountCents: safeInt(rec.amount_cents, 0),
      accountId: rec.account_id || null,
      scheduledDate: schedIso,
      ym: currYm,
      elapsedDays: elapsed,
      daysRemaining,
      expiredWindow: elapsed >= windowDays,
      status: 'pending_confirmation',
      raw: rec,
    });
  }

  // 2. Obligaciones / servicios del mes
  const obligations = Array.isArray(tr.obligations) ? tr.obligations : [];
  for (const ob of obligations) {
    if (!ob || ob.deleted_at || ob.active === false) continue;
    const termYm = String(ob.terminated_after_ym || '').trim().slice(0, 7);
    if (termYm && currYm > termYm) continue;
    const oid = String(ob.id || '');
    if (!oid || paidOblIds.has(oid) || (ob.status === 'paid' && String(ob.paid_ym || '') === currYm)) continue;
    const skippedMonths = Array.isArray(ob.skipped_months) ? ob.skipped_months : [];
    if (skippedMonths.includes(currYm)) continue;
    const schedIso = resolveObligationDueDateForYm(ob, currYm);
    const elapsed = daysBetweenIsoLocal(schedIso, todayIso);
    if (elapsed === null || elapsed < 0) continue;
    const daysRemaining = Math.max(0, windowDays - elapsed);
    out.push({
      id: oid,
      itemType: 'obligation',
      kind: 'expense',
      title: String(ob.name || ob.title || trText('Servicio / Obligación', 'Bill / Obligation')),
      amountCents: safeInt(ob.amount_cents, 0),
      accountId: ob.account_id || null,
      scheduledDate: schedIso,
      ym: currYm,
      elapsedDays: elapsed,
      daysRemaining,
      expiredWindow: elapsed >= windowDays,
      status: 'pending_confirmation',
      raw: ob,
    });
  }

  out.sort((a, b) => a.daysRemaining - b.daysRemaining || a.scheduledDate.localeCompare(b.scheduledDate));
  return out;
}

/**
 * Mini-calendario interactivo del mes para reprogramar un ingreso/gasto fijo u obligación
 * ("Solo este mes" por defecto sin alterar meses futuros, o "Cambiar día habitual").
 */
export function openMiniCalendarRescheduleModal({
  id,
  itemType = 'recurring',
  title = '',
  ym = todayIsoDate().slice(0, 7),
  currentIso = todayIsoDate(),
  onSaved = null,
} = {}) {
  const safeYm = /^\d{4}-\d{2}$/.test(String(ym || '')) ? String(ym) : todayIsoDate().slice(0, 7);
  const year = Number(safeYm.slice(0, 4));
  const month = Number(safeYm.slice(5, 7));
  const daysInMonth = new Date(year, month, 0).getDate();
  const firstDow = (new Date(year, month - 1, 1).getDay() + 6) % 7; // Lunes=0 .. Domingo=6
  const todayStr = todayIsoDate();

  let selectedDay = /^\d{4}-\d{2}-\d{2}$/.test(String(currentIso || ''))
    ? Math.max(1, Math.min(daysInMonth, Number(String(currentIso).slice(8, 10)) || 1))
    : Math.min(daysInMonth, Number(todayStr.slice(8, 10)) || 1);
  let scope = 'month_only';

  const gridHost = h('div', { class: 'apex-minical-grid', 'data-minical-grid': '1' });
  const selectedLabel = h('strong', { class: 'vnext-num', style: { fontSize: '12.5px', color: 'var(--vnext-accent, #A78BFA)' } }, '');
  const scopeMonthBtn = h('button', { type: 'button', class: 'vnext-pill-btn is-accent', 'data-minical-scope': 'month_only' }, trText('Solo este mes', 'This month only'));
  const scopePermBtn = h('button', { type: 'button', class: 'vnext-pill-btn', 'data-minical-scope': 'permanent' }, trText('Cambiar día habitual', 'Change habitual day'));

  const buildSelectedIso = () => `${safeYm}-${String(selectedDay).padStart(2, '0')}`;

  const renderGrid = () => {
    clear(gridHost);
    const dows = trText('Lu,Ma,Mi,Ju,Vi,Sá,Do', 'Mo,Tu,We,Th,Fr,Sa,Su').split(',');
    for (const d of dows) {
      gridHost.appendChild(h('div', { class: 'apex-minical-dow' }, d));
    }
    for (let i = 0; i < firstDow; i += 1) {
      gridHost.appendChild(h('div', null));
    }
    for (let day = 1; day <= daysInMonth; day += 1) {
      const iso = `${safeYm}-${String(day).padStart(2, '0')}`;
      gridHost.appendChild(
        h(
          'button',
          {
            type: 'button',
            class: `apex-minical-day vnext-num${day === selectedDay ? ' is-selected' : ''}${iso === todayStr ? ' is-today' : ''}`,
            'data-minical-day': String(day),
            onClick: () => {
              selectedDay = day;
              renderGrid();
            },
          },
          String(day)
        )
      );
    }
    selectedLabel.textContent = `${trText('Nueva fecha elegida', 'Selected date')}: ${buildSelectedIso()}`;
    scopeMonthBtn.classList.toggle('is-accent', scope === 'month_only');
    scopePermBtn.classList.toggle('is-accent', scope === 'permanent');
  };

  scopeMonthBtn.addEventListener('click', () => {
    scope = 'month_only';
    renderGrid();
  });
  scopePermBtn.addEventListener('click', () => {
    scope = 'permanent';
    renderGrid();
  });
  renderGrid();

  const body = h(
    'div',
    { style: { display: 'flex', flexDirection: 'column', gap: '12px' }, 'data-minical-modal': '1' },
    h(
      'div',
      { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
      h('span', { class: 'sub-hint' }, `${title} · ${safeYm}`),
      selectedLabel
    ),
    gridHost,
    h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '6px', paddingTop: '4px' } },
      h('span', { class: 'inspector-label' }, trText('Alcance del cambio', 'Scope')),
      h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } }, scopeMonthBtn, scopePermBtn),
      h(
        'span',
        { class: 'apex-inline-hint' },
        trText(
          '"Solo este mes" reprograma únicamente este período sin alterar meses futuros y recalcula al instante tu Radar y Cupo Diario Seguro.',
          '"This month only" updates only this period without altering future months and recalculates Radar & Daily Safe Cap immediately.'
        )
      )
    )
  );

  openModal({
    title: trText('Cambiar día de cobro / pago', 'Reschedule due day'),
    width: '410px',
    body,
    footer: [
      h('button', { type: 'button', class: 'vnext-pill-btn', onClick: () => closeModal() }, trText('Cancelar', 'Cancel')),
      h(
        'button',
        {
          type: 'button',
          class: 'vnext-pill-btn is-accent',
          'data-minical-confirm': '1',
          onClick: async () => {
            try {
              const newDate = buildSelectedIso();
              await dispatchAction(
                'treasury.recurring.reschedule',
                { id, item_type: itemType, ym: safeYm, new_date: newDate, scope },
                { recordUndo: false }
              );
              closeModal();
              showToast(
                scope === 'permanent'
                  ? trText(`Día habitual cambiado al ${selectedDay} de cada mes.`, `Habitual day changed to day ${selectedDay}.`)
                  : trText(`Reprogramado solo este mes al ${newDate}.`, `Rescheduled this month only to ${newDate}.`),
                'success',
                2400
              );
              onSaved?.();
            } catch (err) {
              showToast(err?.message || trText('No se pudo reprogramar la fecha.', 'Could not reschedule.'), 'error');
            }
          },
        },
        trText('Aplicar fecha', 'Apply date')
      ),
    ],
  });
}

/**
 * Modal ágil para confirmar un ingreso/gasto fijo pendiente permitiendo ajustar el monto real si cambió.
 */
export function openConfirmFixedAmountModal({ item, formatMoney = (c) => formatCents(c), onConfirmed = null } = {}) {
  if (!item) return;
  const amtInput = h('input', {
    type: 'number',
    class: 'stock-input vnext-num',
    min: '0',
    step: 'any',
    value: String((safeInt(item.amountCents, 0) / 100).toFixed(2)),
    'data-confirm-fixed-amount': '1',
  });
  const dateInput = h('input', {
    type: 'date',
    class: 'stock-input vnext-num',
    value: todayIsoDate(),
    'data-confirm-fixed-date': '1',
  });

  const body = h(
    'div',
    { class: 'apex-form-grid-2', 'data-confirm-fixed-modal': '1' },
    h(
      'div',
      { class: 'span-2', style: { display: 'flex', flexDirection: 'column', gap: '3px' } },
      h('strong', { style: { fontSize: '14px', color: 'var(--text-primary)' } }, item.title),
      h(
        'span',
        { class: 'apex-inline-hint' },
        `${item.kind === 'income' ? trText('Ingreso fijo', 'Fixed income') : trText('Gasto fijo', 'Fixed expense')} · ${trText('Programado', 'Scheduled')}: ${item.scheduledDate} (${formatMoney(item.amountCents)})`
      )
    ),
    h('label', { class: 'stock-field' }, h('span', { class: 'stock-field-label' }, trText('Monto real ($)', 'Actual amount ($)')), amtInput),
    h('label', { class: 'stock-field' }, h('span', { class: 'stock-field-label' }, trText('Fecha de registro', 'Booking date')), dateInput)
  );

  openModal({
    title: trText('Confirmar movimiento fijo', 'Confirm fixed entry'),
    width: '440px',
    body,
    footer: [
      h('button', { type: 'button', class: 'vnext-pill-btn', onClick: () => closeModal() }, trText('Cancelar', 'Cancel')),
      h(
        'button',
        {
          type: 'button',
          class: 'vnext-pill-btn is-accent',
          'data-confirm-fixed-submit': '1',
          onClick: async () => {
            const val = Number(amtInput.value);
            if (!Number.isFinite(val) || val < 0) {
              showToast(trText('Ingresá un monto válido.', 'Enter a valid amount.'), 'error');
              return;
            }
            try {
              await dispatchAction(
                'treasury.recurring.confirm',
                {
                  id: item.id,
                  item_type: item.itemType,
                  amount_cents: Math.round(val * 100),
                  date: dateInput.value || todayIsoDate(),
                  account_id: item.accountId || undefined,
                },
                { recordUndo: false }
              );
              closeModal();
              showToast(trText(`✓ "${item.title}" confirmado en Movimientos.`, `✓ "${item.title}" booked in Ledger.`), 'success', 2200);
              onConfirmed?.();
            } catch (err) {
              showToast(err?.message || trText('No se pudo confirmar.', 'Could not confirm.'), 'error');
            }
          },
        },
        trText('Confirmar en Movimientos', 'Confirm in Ledger')
      ),
    ],
  });
}

/**
 * Franja compacta de ítems en ventana de confirmación de 7 días (Confirmar / Cambiar día / Omitir este mes).
 */
export function buildPendingConfirmationStrip({ tr, formatMoney = (c) => formatCents(c), onChanged = null } = {}) {
  const items = computePendingConfirmationItems(tr);
  if (!items.length) return null;

  return h(
    'section',
    { class: 'apex-pending-strip', 'data-pending-confirmation-strip': '1' },
    h(
      'div',
      { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' } },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
        h('strong', { style: { fontSize: '13.5px', color: 'var(--text-primary)' } }, trText('Pendientes de confirmación (ventana de 7 días)', 'Pending confirmation (7-day window)')),
        h('span', { class: 'apex-pending-pill' }, `${items.length}`)
      ),
      h('span', { class: 'apex-inline-hint', style: { marginTop: '0' } }, trText('Confirmá con monto real, mové el día solo este mes u omití la ocurrencia.', 'Confirm actual amount, shift day for this month only, or skip once.'))
    ),
    ...items.map((it) => {
      const remLabel = it.expiredWindow
        ? trText('Plazo 7d vencido', '7d window passed')
        : it.daysRemaining === 0
          ? trText('Último día (hoy)', 'Last day (today)')
          : trText(`Quedan ${it.daysRemaining}d`, `${it.daysRemaining}d left`);

      return h(
        'div',
        { class: 'apex-pending-row', 'data-pending-confirm-id': it.id },
        h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: '2px', minWidth: '0', flex: '1 1 200px' } },
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' } },
            h('strong', { style: { fontSize: '13px', color: 'var(--text-primary)' } }, it.title),
            h('span', { class: `apex-pending-pill${it.daysRemaining <= 1 ? ' is-urgent' : ''}` }, remLabel),
            h(
              'span',
              { class: 'tag', style: { fontSize: '10.5px' } },
              it.kind === 'income' ? trText('Ingreso fijo', 'Fixed income') : trText('Gasto fijo', 'Fixed expense')
            )
          ),
          h(
            'span',
            { class: 'apex-inline-hint', style: { marginTop: '0' } },
            `${trText('Fecha', 'Date')}: ${it.scheduledDate} · ${formatMoney(it.amountCents)}`
          )
        ),
        h(
          'div',
          { style: { display: 'inline-flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
          h(
            'button',
            {
              type: 'button',
              class: 'vnext-pill-btn is-accent',
              'data-pending-action-confirm': it.id,
              onClick: () => openConfirmFixedAmountModal({ item: it, formatMoney, onConfirmed: onChanged }),
            },
            trText('Confirmar', 'Confirm')
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'vnext-pill-btn',
              'data-pending-action-reschedule': it.id,
              onClick: () =>
                openMiniCalendarRescheduleModal({
                  id: it.id,
                  itemType: it.itemType,
                  title: it.title,
                  ym: it.ym,
                  currentIso: it.scheduledDate,
                  onSaved: onChanged,
                }),
            },
            trText('Cambiar día', 'Change day')
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'vnext-pill-btn',
              'data-pending-action-skip': it.id,
              onClick: async () => {
                try {
                  await dispatchAction(
                    'treasury.recurring.skip_once',
                    { id: it.id, item_type: it.itemType, date: it.scheduledDate, skip: true },
                    { recordUndo: false }
                  );
                  showToast(trText(`"${it.title}" omitido solo este mes.`, `"${it.title}" skipped this month.`), 'info', 2200);
                  onChanged?.();
                } catch (err) {
                  showToast(err?.message || trText('No se pudo omitir.', 'Could not skip.'), 'error');
                }
              },
            },
            trText('Omitir este mes', 'Skip this month')
          )
        )
      );
    })
  );
}
