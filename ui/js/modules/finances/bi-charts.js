/**
 * AEGIS — Submódulo de Finanzas: Cálculos de Fijos Pendientes y Gráficos Adicionales BI
 */

import { h } from '../../dom.js';
import { store } from '../../state.js';
import { openModal } from '../../components/modal.js';
import { financeIconSvg, safeInt, trText } from './icons.js';
import { computeFixedCoverageMetrics } from './income-rules.js';
import { getActiveChartTheme } from './chart-themes.js';
import { buildEChartBars, buildEChartLineArea, getFinanceMotionState, mountEChartCanvas } from './echarts-bridge.js';
import { buildHelpQBtn } from './explain.js';
import {
  computeMonthlyEquivalentCents,
  isObligationActiveForYm,
  isObligationIncludedInFixed,
  listRecurringDatesForYm,
  todayIsoDate,
} from './calendar-math.js';

function buildBiExpandBtn(title, bodyBuilder) {
  return h(
    'button',
    {
      type: 'button',
      class: 'btn btn-ghost btn-xs fin-chart-expand-btn',
      title: trText(`Ampliar: ${title}`, `Expand: ${title}`),
      'aria-label': trText(`Ampliar ${title}`, `Expand ${title}`),
      'data-fin-chart-expand': '1',
      onClick: (ev) => {
        ev.stopPropagation();
        const body = typeof bodyBuilder === 'function' ? bodyBuilder() : null;
        if (!body) return;
        openModal({ title, width: '760px', body });
      },
    },
    financeIconSvg('maximize', 11),
    trText('Ampliar', 'Expand')
  );
}

/**
 * Calcula cuánto resta por acreditarse/debitarse en el mes (`anchorYm`)
 * entre ingresos fijos, gastos fijos e impuestos/servicios aún no registrados.
 */
export function computePendingFixedFlowsForMonth({
  anchorYm,
  scopedRecurring = [],
  scopedObls = [],
  scopedInstallments = [],
  anchorTx = [],
} = {}) {
  const ym = String(anchorYm || todayIsoDate().slice(0, 7));
  const matchedRecDates = new Set();
  const matchedRecTitles = new Set();
  const matchedOblIds = new Set();

  for (const tx of anchorTx) {
    if (tx.deleted_at) continue;
    if (tx.recurring_id && tx.date) {
      matchedRecDates.add(`${tx.recurring_id}::${tx.date}`);
    }
    if (tx.recurring_id) {
      matchedRecTitles.add(`id::${tx.recurring_id}`);
    }
    if (tx.concept) {
      matchedRecTitles.add(`${tx.kind}::${String(tx.concept).trim().toLowerCase()}`);
    }
    if (tx.obligation_id) {
      matchedOblIds.add(tx.obligation_id);
    }
  }

  let totalMonthlyFixedIncCents = 0;
  let totalMonthlyFixedExpCents = 0;
  let pendingFixedIncCents = 0;
  let pendingFixedExpCents = 0;
  const pendingIncItems = [];
  const pendingExpItems = [];

  for (const rec of scopedRecurring) {
    if (rec.deleted_at) continue;
    const amt = Math.max(0, safeInt(rec.amount_cents, 0));
    const equivMonthly = computeMonthlyEquivalentCents(rec);
    const isInc = rec.kind === 'income';
    if (isInc) totalMonthlyFixedIncCents += equivMonthly;
    else totalMonthlyFixedExpCents += equivMonthly;

    const scheduledDates = listRecurringDatesForYm(rec, ym);
    const skippedSet = new Set(Array.isArray(rec.skipped_dates) ? rec.skipped_dates : []);
    const conceptKey = `${rec.kind}::${String(rec.concept || rec.title || '').trim().toLowerCase()}`;

    let remainingCount = 0;
    for (const dt of scheduledDates) {
      if (skippedSet.has(dt)) continue;
      if (matchedRecDates.has(`${rec.id}::${dt}`)) continue;
      if (scheduledDates.length === 1 && (matchedRecTitles.has(`id::${rec.id}`) || matchedRecTitles.has(conceptKey))) {
        continue;
      }
      if (rec.last_applied_date === dt || (scheduledDates.length === 1 && rec.last_applied_month === ym)) {
        continue;
      }
      remainingCount += 1;
    }
    if (remainingCount > 0) {
      const pendingCents = amt * remainingCount;
      const entry = {
        id: rec.id,
        title: rec.concept || rec.title || (isInc ? trText('Ingreso fijo', 'Fixed income') : trText('Gasto fijo', 'Fixed expense')),
        amount_cents: pendingCents,
        occurrences: remainingCount,
      };
      if (isInc) {
        pendingFixedIncCents += pendingCents;
        pendingIncItems.push(entry);
      } else {
        pendingFixedExpCents += pendingCents;
        pendingExpItems.push(entry);
      }
    }
  }

  let totalMonthlyOblCents = 0;
  let pendingOblCents = 0;
  for (const ob of scopedObls) {
    if (!isObligationActiveForYm(ob, ym)) continue;
    const amt = Math.max(0, safeInt(ob.amount_cents, 0));
    if (isObligationIncludedInFixed(ob, ym)) {
      totalMonthlyOblCents += amt;
    }
    const isPaidYm = ob.paid_ym === ym || (ob.status === 'paid' && !ob.paid_ym) || matchedOblIds.has(ob.id);
    if (!isPaidYm && amt > 0) {
      pendingOblCents += amt;
      pendingExpItems.push({
        id: ob.id,
        title: ob.name || trText('Servicio / Impuesto', 'Bill / Tax'),
        amount_cents: amt,
        occurrences: 1,
        isObligation: true,
      });
    }
  }

  const totalMonthlyInstCents = scopedInstallments
    .filter((inst) => !inst.deleted_at && safeInt(inst.paid_cuotas, 0) < Math.max(1, safeInt(inst.total_cuotas, 1)))
    .reduce((s, inst) => s + Math.max(0, safeInt(inst.cuota_cents, 0)), 0);

  return {
    totalMonthlyFixedIncCents,
    totalMonthlyFixedExpCents,
    totalMonthlyOblCents,
    totalMonthlyInstCents,
    pendingFixedIncCents,
    pendingFixedExpCents,
    pendingOblCents,
    pendingIncItems,
    pendingExpItems,
  };
}

/**
 * Gráfico BI: cruce de Gastos Fijos (+ Cuotas + Servicios) vs. Ingresos Fijos.
 */
export function buildFixedVsFixedBiChart({
  fixedTotals,
  formatMoney,
  formatCompactAxis,
} = {}) {
  const ct = getActiveChartTheme();
  const incTotal = safeInt(fixedTotals?.totalMonthlyFixedIncCents, 0);
  const expFixed = safeInt(fixedTotals?.totalMonthlyFixedExpCents, 0);
  const expObl = safeInt(fixedTotals?.totalMonthlyOblCents, 0);
  const expInst = safeInt(fixedTotals?.totalMonthlyInstCents, 0);
  const expAllFixed = expFixed + expObl + expInst;
  const pendingInc = safeInt(fixedTotals?.pendingFixedIncCents, 0);
  const pendingOut = safeInt(fixedTotals?.pendingFixedExpCents, 0) + safeInt(fixedTotals?.pendingOblCents, 0);
  const netFixed = incTotal - expAllFixed;
  const cov = computeFixedCoverageMetrics(incTotal, expAllFixed, formatMoney);
  const coveragePct = cov.coveragePct;

  const titleText = trText('Gastos Fijos vs. Ingresos Fijos', 'Fixed Expenses vs. Fixed Income');
  const buildCanvas = (chartH = 215) =>
    buildEChartBars({
      labels: [trText('Fijos del mes', 'Monthly Fixed'), trText('Pendientes este mes', 'Pending This Month')],
      series: [
        { name: trText('Ingresos / Por cobrar', 'Fixed Income / Pending In'), colorTop: ct.income, colorBot: ct.incomeBot || ct.income, data: [incTotal, pendingInc] },
        { name: trText('Fijos + Imp. + Cuotas / Por pagar', 'Fixed + Bills + Inst.'), colorTop: ct.expense, colorBot: ct.expenseBot || ct.expense, data: [expAllFixed, pendingOut] },
      ],
      height: chartH,
      valueFormatter: (v) => formatMoney(v),
      axisFormatter: (v) => formatCompactAxis(v),
      ariaLabel: titleText,
      theme: ct,
    });

  return h(
    'div',
    { class: 'bi-chart-card', 'data-bi-fixed-cross': '1', 'data-chart-theme-style': ct.style },
    h(
      'div',
      { class: 'fin-chart-head' },
      h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: '2px' } },
        h(
          'span',
          { class: 'fin-chart-title', style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
          h('span', { style: { color: ct.primary, display: 'inline-flex' } }, financeIconSvg('repeat', 14)),
          titleText,
          buildHelpQBtn({
            title: trText('Cruce de Gastos Fijos vs. Ingresos Fijos', 'Fixed Expenses vs. Fixed Income Cross-Check'),
            explanation: trText(
              'Compara tu ingreso fijo recurrente mensual contra todos tus compromisos estructurales: gastos fijos + impuestos/servicios marcados como fijos + cuotas activas. Además muestra lo pendiente de acreditarse o pagarse este mes.',
              'Compares recurring fixed income against structural fixed costs (fixed expenses + recurring bills + active installments), alongside pending items for this month.'
            ),
            formula: cov.headline,
          })
        ),
        h(
          'span',
          { class: 'fin-vnext-chart-source', 'data-bi-source': '1' },
          trText('Fuente: Compromisos fijos, servicios y cuotas · Período: Mes en curso', 'Source: Fixed recurring items, bills & installments · Period: Current month')
        )
      ),
      h(
        'div',
        { class: 'fin-chart-legend' },
        h('span', { class: netFixed >= 0 ? 'tag tag-emerald' : 'tag tag-red', style: { fontSize: '10.5px' } }, netFixed >= 0 ? `+${formatMoney(netFixed)}` : formatMoney(netFixed)),
        buildBiExpandBtn(titleText, () =>
          h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
            buildCanvas(340),
            h(
              'div',
              { class: 'fin-bento-expanded-stats' },
              h('div', { class: 'fin-bento-expanded-stat' }, h('span', { class: 'sub-hint' }, trText('Ingresos Fijos', 'Fixed Income')), h('strong', { class: 'mono', style: { color: ct.income } }, formatMoney(incTotal))),
              h('div', { class: 'fin-bento-expanded-stat' }, h('span', { class: 'sub-hint' }, trText('Compromisos Fijos', 'Fixed Commitments')), h('strong', { class: 'mono', style: { color: ct.expense } }, formatMoney(expAllFixed))),
              h('div', { class: 'fin-bento-expanded-stat' }, h('span', { class: 'sub-hint' }, trText('Cobertura', 'Coverage')), h('strong', { class: 'mono' }, `${coveragePct}%`))
            )
          )
        )
      )
    ),
    buildCanvas(215),
    h(
      'div',
      { class: 'fin-chart-legend' },
      h('span', { class: 'fin-legend-item' }, h('span', { class: 'fin-legend-dot', style: { background: ct.income } }), trText('Ingresos / Por cobrar', 'Fixed Income / Due In')),
      h('span', { class: 'fin-legend-item' }, h('span', { class: 'fin-legend-dot', style: { background: ct.expense } }), trText('Fijos + Impuestos + Cuotas', 'Fixed + Bills + Inst.'))
    )
  );
}

/**
 * Gráfico BI de Control: Autonomía / Colchón de Liquidez (runway a 6 meses).
 */
export function buildLiquidityRunwayBiChart({
  liquidityCents = 0,
  portfolioCents = 0,
  avgMonthlyExpCents = 0,
  formatMoney,
  formatCompactAxis,
} = {}) {
  const ct = getActiveChartTheme();
  const totalReserve = Math.max(0, liquidityCents) + Math.max(0, portfolioCents);
  const hasRealBurn = avgMonthlyExpCents > 0;
  const burn = hasRealBurn ? avgMonthlyExpCents : 0;
  const runwayMonths = hasRealBurn ? totalReserve / burn : null;
  const runwayLabel = runwayMonths !== null ? `${runwayMonths.toFixed(1)} ${trText('meses', 'mo')}` : trText('Sin gastos', 'No spend');

  const pts = [];
  for (let m = 0; m <= 6; m += 1) {
    const remCash = hasRealBurn ? Math.max(0, liquidityCents - burn * m) : Math.max(0, liquidityCents);
    const remTotal = hasRealBurn ? Math.max(0, totalReserve - burn * m) : totalReserve;
    pts.push({ label: m === 0 ? trText('Hoy', 'Now') : `+${m}m`, remCash, remTotal });
  }

  const titleText = trText('Colchón de Liquidez (Runway)', 'Liquidity Buffer (Runway)');
  const buildCanvas = (chartH = 215) =>
    buildEChartLineArea({
      labels: pts.map((p) => p.label),
      series: [
        { name: trText('Liquidez + Inversiones', 'Cash + Investments'), color: ct.secondary, width: 2.8, data: pts.map((p) => p.remTotal) },
        { name: trText('Solo saldo líquido', 'Cash only'), color: ct.income, dashed: true, area: false, width: 2.2, data: pts.map((p) => p.remCash) },
      ],
      height: chartH,
      valueFormatter: (v) => formatMoney(v),
      axisFormatter: (v) => formatCompactAxis(v),
      ariaLabel: titleText,
      theme: ct,
    });

  return h(
    'div',
    { class: 'bi-chart-card', 'data-bi-runway-chart': '1', 'data-chart-theme-style': ct.style },
    h(
      'div',
      { class: 'fin-chart-head' },
      h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: '2px' } },
        h(
          'span',
          { class: 'fin-chart-title', style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
          h('span', { style: { color: ct.secondary, display: 'inline-flex' } }, financeIconSvg('shield', 14)),
          titleText,
          buildHelpQBtn({
            title: trText('Colchón de Liquidez y Autonomía', 'Liquidity Buffer & Runway'),
            explanation: trText(
              'Mide cuántos meses cubrirías con liquidez e inversiones usando tu gasto mensual estructural/histórico real (independiente de proyecciones temporales de fin de mes).',
              'Measures how many months your reserve and investments cover using real structural/historical monthly spend.'
            ),
            formula: hasRealBurn
              ? trText(
                  `(Liquidez ${formatMoney(liquidityCents)} + Portafolio ${formatMoney(portfolioCents)}) ÷ Gasto mensual base (${formatMoney(burn)}/mes) = ${runwayMonths.toFixed(1)} meses.`,
                  `(Cash + Investments) ÷ Base Monthly Spend = ${runwayMonths.toFixed(1)} months.`
                )
              : trText(
                  'Todavía no hay gastos mensuales registrados para estimar la autonomía.',
                  'No monthly expenses recorded yet to estimate runway.'
                ),
          })
        ),
        h(
          'span',
          { class: 'fin-vnext-chart-source', 'data-bi-source': '1' },
          trText('Fuente: Cuentas líquidas + Portafolio de inversiones · Período: Proyección a 6 meses', 'Source: Liquid accounts + Investment portfolio · Period: 6-month runway')
        )
      ),
      h(
        'div',
        { class: 'fin-chart-legend' },
        h('span', { class: runwayMonths === null ? 'tag' : runwayMonths >= 3 ? 'tag tag-emerald' : runwayMonths >= 1.5 ? 'tag tag-amber' : 'tag tag-red', style: { fontSize: '10.5px' } }, runwayLabel),
        buildBiExpandBtn(titleText, () =>
          h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
            buildCanvas(340),
            h(
              'div',
              { class: 'fin-bento-expanded-stats' },
              h('div', { class: 'fin-bento-expanded-stat' }, h('span', { class: 'sub-hint' }, trText('Liquidez Actual', 'Cash Reserve')), h('strong', { class: 'mono', style: { color: ct.income } }, formatMoney(liquidityCents))),
              h('div', { class: 'fin-bento-expanded-stat' }, h('span', { class: 'sub-hint' }, trText('Inversiones', 'Portfolio')), h('strong', { class: 'mono', style: { color: ct.secondary } }, formatMoney(portfolioCents))),
              h('div', { class: 'fin-bento-expanded-stat' }, h('span', { class: 'sub-hint' }, trText('Autonomía', 'Runway')), h('strong', { class: 'mono' }, `${runwayMonths.toFixed(1)} ${trText('meses', 'mo')}`))
            )
          )
        )
      )
    ),
    buildCanvas(215),
    h(
      'div',
      { class: 'fin-chart-legend' },
      h('span', { class: 'fin-legend-item' }, h('span', { class: 'fin-legend-dot', style: { background: ct.secondary } }), trText('Reserva total (Liquidez + Inversiones)', 'Total reserve')),
      h('span', { class: 'fin-legend-item' }, h('span', { class: 'fin-legend-dot', style: { background: ct.income } }), trText('Solo saldo líquido', 'Cash only'))
    )
  );
}

/**
 * Gráfico BI Personal: Composición real del Patrimonio (Liquidez, Portafolio, Consumibles,
 * Colección, Bienes Durables y Deudas) + impacto de consumo real de despensa y tenencia de bienes.
 */
export function buildWealthCompositionBiChart({ breakdown, formatMoney } = {}) {
  const ct = getActiveChartTheme();
  const privacy = Boolean(store.privacyMode);
  const fmt = (cents) => (privacy ? '••••' : formatMoney(cents));
  const b = breakdown || {
    liquidityCents: 0,
    portfolioCents: 0,
    debtsCents: 0,
    consumablesCents: 0,
    collectionCents: 0,
    durablesCents: 0,
    financialNetWorthCents: 0,
    totalNetWorthWithAssetsCents: 0,
    stockMetrics: {},
  };
  const sm = b.stockMetrics || {};
  const consumedMonthCents = Math.round((sm.stock_monthly_consumed || 0) * 100);
  const ownershipMonthCents = Math.round((sm.monthly_ownership_cost || 0) * 100);

  const rows = [
    { name: trText('Liquidez', 'Liquidity'), val: Math.max(0, b.liquidityCents), color: '#34D399' },
    { name: trText('Portafolio', 'Portfolio'), val: Math.max(0, b.portfolioCents), color: '#38BDF8' },
    { name: trText('Consumibles', 'Consumables'), val: Math.max(0, b.consumablesCents), color: '#F5B544' },
    { name: trText('Colección', 'Collection'), val: Math.max(0, b.collectionCents), color: '#A78BFA' },
    { name: trText('Ropa / Calzado', 'Clothing'), val: Math.max(0, b.clothingCents || 0), color: '#F472B6' },
    { name: trText('Bienes Durables', 'Durables'), val: Math.max(0, b.durablesCents), color: '#2DD4BF' },
    { name: trText('Deudas (−)', 'Debts (−)'), val: -Math.max(0, b.debtsCents), color: '#FB7185' },
  ];

  const option = {
    grid: { top: 14, right: 20, bottom: 20, left: 10, containLabel: true },
    tooltip: {
      renderMode: 'richText',
      confine: true,
      trigger: 'axis',
      axisPointer: { type: 'none' },
      formatter: (ps) => {
        const p = Array.isArray(ps) ? ps[0] : null;
        if (!p) return '';
        return `${p.name}\n${fmt(Number(p.value) || 0)}`;
      },
    },
    xAxis: {
      type: 'value',
      axisLine: { show: false },
      axisTick: { show: false },
      splitLine: { lineStyle: { color: 'rgba(148,163,184,0.12)' } },
      axisLabel: {
        color: '#94A3B8',
        fontSize: 10.5,
        formatter: (v) => (privacy ? '•••' : Math.abs(v) >= 100000 ? `${Math.round(v / 100000)}k` : `${Math.round(v / 100)}`),
      },
    },
    yAxis: {
      type: 'category',
      inverse: true,
      data: rows.map((r) => r.name),
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: '#CBD5E1', fontSize: 11.5 },
    },
    series: [
      {
        type: 'bar',
        barWidth: 14,
        data: rows.map((r) => ({
          value: r.val,
          itemStyle: { color: r.color, borderRadius: r.val >= 0 ? [0, 8, 8, 0] : [8, 0, 0, 8] },
        })),
      },
    ],
  };

  return h(
    'div',
    { class: 'bi-chart-card', 'data-bi-wealth-composition': '1', 'data-chart-theme-style': ct.style },
    h(
      'div',
      { class: 'fin-chart-head' },
      h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: '2px' } },
        h(
          'span',
          { class: 'fin-chart-title', style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
          trText('Composición del Patrimonio y Activos Físicos', 'Net Worth & Physical Assets Composition'),
          buildHelpQBtn({
            title: trText('Patrimonio Financiero vs. Total', 'Financial vs. Total Net Worth'),
            summary: trText(
              'Desglosa Liquidez, Portafolio, Consumibles, Colección, Bienes Durables y Deudas, además del costo mensual real de despensa y tenencia de bienes.',
              'Breaks down Cash, Portfolio, Consumables, Collection, Durable Goods, and Debts alongside real pantry usage and ownership costs.'
            ),
            note:
              `${trText('Patrimonio Financiero', 'Financial NW')}: ${fmt(b.financialNetWorthCents)}\n` +
              `${trText('Patrimonio Total', 'Total NW')}: ${fmt(b.totalNetWorthWithAssetsCents)}`,
          })
        ),
        h(
          'span',
          { class: 'fin-vnext-chart-source vnext-num', 'data-bi-source': '1' },
          `${trText('Consumo despensa mes', 'Pantry usage/mo')}: ${fmt(consumedMonthCents)} · ${trText('Tenencia bienes (seguros+mant.)', 'Asset upkeep/mo')}: ${fmt(ownershipMonthCents)}/mes`
        )
      ),
      h(
        'div',
        { class: 'fin-chart-legend' },
        h('span', { class: 'tag tag-emerald vnext-num', style: { fontSize: '10.5px' } }, `${trText('Total', 'Total')}: ${fmt(b.totalNetWorthWithAssetsCents)}`)
      )
    ),
    mountEChartCanvas(option, { height: 215, ariaLabel: trText('Composición real del patrimonio', 'Net worth composition') })
  );
}

/**
 * Calcula los 3 KPIs nuevos de Solvencia y Patrimonio Real en BI Personal
 * (100% alineado con `compute_bi_solvency_metrics` en core/bridge.py).
 */
export function computeBiSolvencyClient({ tr, anchorYm, breakdown } = {}) {
  const ym = String(anchorYm || todayIsoDate().slice(0, 7));
  const b = breakdown || {};
  const liquidityCents = safeInt(b.liquidityCents, 0);
  const portfolioCents = safeInt(b.portfolioCents, 0);
  const activeDebtsCents = Math.max(0, safeInt(b.debtsCents, 0));

  let pendingObligationsCents = 0;
  const paidOblNames = new Set();
  for (const ob of Array.isArray(tr?.obligations) ? tr.obligations : []) {
    if (!ob || ob.deleted_at) continue;
    const termYm = String(ob.terminated_after_ym || '').trim().slice(0, 7);
    if (termYm && ym > termYm) continue;
    if (Array.isArray(ob.skipped_months) && ob.skipped_months.includes(ym)) continue;
    const st = String(ob.status || 'pending').toLowerCase();
    const paidYm = String(ob.paid_ym || '');
    const isPaid = st === 'paid' && (!paidYm || paidYm === ym);
    if (isPaid) {
      paidOblNames.add(String(ob.name || '').trim().toLowerCase());
      continue;
    }
    pendingObligationsCents += Math.max(0, safeInt(ob.amount_cents, 0));
  }
  const activeTxs = (Array.isArray(tr?.transactions) ? tr.transactions : []).filter((t) => t && !t.deleted_at);
  for (const rec of Array.isArray(tr?.recurring_items) ? tr.recurring_items : []) {
    if (!rec || rec.deleted_at || rec.active === false || rec.kind !== 'expense') continue;
    const rSkips = Array.isArray(rec.skipped_dates) ? rec.skipped_dates : [];
    if (rSkips.some((d) => String(d || '').startsWith(ym))) continue;
    const rtitle = String(rec.title || '').trim().toLowerCase();
    if (rtitle && paidOblNames.has(rtitle)) continue;
    const logged = activeTxs.some(
      (t) => String(t.date || '').startsWith(ym) && rtitle && String(t.concept || '').toLowerCase().includes(rtitle)
    );
    if (!logged) {
      pendingObligationsCents += Math.max(0, safeInt(rec.amount_cents, 0));
    }
  }

  const totalLiabilitiesCents = activeDebtsCents + pendingObligationsCents;
  const netRealFinancialWorthCents = liquidityCents + portfolioCents - totalLiabilitiesCents;
  const consumablesCents = Math.max(0, safeInt(b.consumablesCents, 0));
  const collectionCents = Math.max(0, safeInt(b.collectionCents, 0));
  const clothingCents = Math.max(0, safeInt(b.clothingCents, 0));
  const durablesCents = Math.max(0, safeInt(b.durablesCents, 0));
  const physicalTotalCents = consumablesCents + collectionCents + clothingCents + durablesCents;
  const totalRealWorthCents = netRealFinancialWorthCents + physicalTotalCents;

  let pctOfLiquidity = 0;
  let per100Liquid = 0;
  let status = 'holgado';
  if (totalLiabilitiesCents <= 0) {
    pctOfLiquidity = 0;
    per100Liquid = 0;
    status = 'holgado';
  } else if (liquidityCents <= 0) {
    pctOfLiquidity = null;
    per100Liquid = null;
    status = 'exigido';
  } else {
    const ratio = (totalLiabilitiesCents / liquidityCents) * 100;
    pctOfLiquidity = Math.round(ratio * 10) / 10;
    per100Liquid = pctOfLiquidity;
    status = ratio <= 35 ? 'holgado' : ratio <= 75 ? 'atencion' : 'exigido';
  }
  const pctOfNetFinancial =
    netRealFinancialWorthCents > 0
      ? Math.round((totalLiabilitiesCents / netRealFinancialWorthCents) * 1000) / 10
      : totalLiabilitiesCents === 0
        ? 0
        : null;

  return {
    ym,
    liquidityCents,
    portfolioCents,
    activeDebtsCents,
    pendingObligationsCents,
    totalLiabilitiesCents,
    netRealFinancialWorthCents,
    consumablesCents,
    collectionCents,
    durablesCents,
    physicalTotalCents,
    totalRealWorthCents,
    pctOfLiquidity,
    per100Liquid,
    pctOfNetFinancial,
    status,
  };
}

/**
 * Fila limpia de 3 KPIs nuevos de Solvencia y Patrimonio Real para BI Personal:
 * 1) Patrimonio Financiero Neto Real
 * 2) Patrimonio Total Real
 * 3) Carga de Pasivos y Cobertura (semáforo Holgado | Atención | Exigido)
 */
export function buildBiSolvencyKpiStrip({ tr, anchorYm, breakdown, formatMoney, privacy = false } = {}) {
  const m = computeBiSolvencyClient({ tr, anchorYm, breakdown });
  const fmt = (cents) => (privacy ? '••••' : formatMoney(cents));
  const mState = getFinanceMotionState();

  const statusMeta =
    m.status === 'holgado'
      ? { label: trText('Holgado', 'Comfortable'), tone: 'is-good' }
      : m.status === 'atencion'
        ? { label: trText('Atención', 'Watch'), tone: 'is-warn' }
        : { label: trText('Exigido', 'Strained'), tone: 'is-bad' };

  const cards = [
    {
      id: 'net_real_financial',
      highlighted: true,
      title: trText('Patrimonio Financiero Neto Real', 'Real Net Financial Worth'),
      value: fmt(m.netRealFinancialWorthCents),
      sub: trText(
        `Liquidez ${fmt(m.liquidityCents)} + Portafolio ${fmt(m.portfolioCents)} − Pasivos ${fmt(m.totalLiabilitiesCents)}`,
        `Liquidity ${fmt(m.liquidityCents)} + Portfolio ${fmt(m.portfolioCents)} − Liabilities ${fmt(m.totalLiabilitiesCents)}`
      ),
      badge: m.netRealFinancialWorthCents >= 0 ? trText('Capital limpio', 'Clean capital') : trText('Déficit neto', 'Net deficit'),
      badgeTone: m.netRealFinancialWorthCents >= 0 ? 'is-good' : 'is-bad',
      help: {
        title: trText('Patrimonio Financiero Neto Real', 'Real Net Financial Worth'),
        explanation: trText(
          'Muestra cuánto capital financiero limpio te quedaría hoy si cancelaras todas tus deudas activas y los servicios/fijos adeudados del mes.',
          'Shows how much clean financial capital remains today if all active debts and unpaid monthly bills were settled.'
        ),
        formula:
          `${trText('Liquidez', 'Liquidity')} (${fmt(m.liquidityCents)}) + ` +
          `${trText('Portafolio', 'Portfolio')} (${fmt(m.portfolioCents)}) − ` +
          `${trText('Deudas activas', 'Active debts')} (${fmt(m.activeDebtsCents)}) − ` +
          `${trText('Servicios/Fijos adeudados', 'Pending bills')} (${fmt(m.pendingObligationsCents)}) = ${fmt(m.netRealFinancialWorthCents)}`,
      },
    },
    {
      id: 'total_real_worth',
      highlighted: false,
      title: trText('Patrimonio Total Real', 'Real Total Net Worth'),
      value: fmt(m.totalRealWorthCents),
      sub: trText(
        `Financiero Neto ${fmt(m.netRealFinancialWorthCents)} + Bienes físicos ${fmt(m.physicalTotalCents)}`,
        `Net Financial ${fmt(m.netRealFinancialWorthCents)} + Physical assets ${fmt(m.physicalTotalCents)}`
      ),
      badge: trText('Incluye USD/IPC', 'Includes USD/CPI'),
      badgeTone: 'is-neutral',
      help: {
        title: trText('Patrimonio Total Real', 'Real Total Net Worth'),
        explanation: trText(
          'Suma tu Patrimonio Financiero Neto Real más el valor actualizado de tus Consumibles en Stock, Colección y Ocio y Bienes Durables (valuados por USD o IPC).',
          'Combines your Real Net Financial Worth with updated Stock Consumables, Collection & Leisure, and Durable Assets.'
        ),
        formula:
          `${trText('Financiero Neto Real', 'Net Financial')} (${fmt(m.netRealFinancialWorthCents)}) + ` +
          `${trText('Consumibles', 'Consumables')} (${fmt(m.consumablesCents)}) + ` +
          `${trText('Colección', 'Collection')} (${fmt(m.collectionCents)}) + ` +
          `${trText('Bienes Durables', 'Durables')} (${fmt(m.durablesCents)}) = ${fmt(m.totalRealWorthCents)}`,
      },
    },
    {
      id: 'liability_load',
      highlighted: false,
      title: trText('Carga de Pasivos y Cobertura', 'Liability Load & Coverage'),
      value: privacy
        ? '••••'
        : m.pctOfLiquidity === null
          ? trText('Sin cobertura', 'Uncovered')
          : `${m.pctOfLiquidity.toFixed(1)}%`,
      sub: privacy
        ? '••••'
        : m.per100Liquid === null
          ? trText(`Pasivos ${fmt(m.totalLiabilitiesCents)} con liquidez ≤ $0`, `Liabilities ${fmt(m.totalLiabilitiesCents)} with liquidity ≤ $0`)
          : trText(
              `$${m.per100Liquid.toFixed(0)} de deuda/servicios por cada $100 líquidos`,
              `$${m.per100Liquid.toFixed(0)} in liabilities per $100 liquid`
            ),
      badge: statusMeta.label,
      badgeTone: statusMeta.tone,
      help: {
        title: trText('Carga de Pasivos y Cobertura', 'Liability Load & Coverage'),
        explanation: trText(
          'Cruza tus pasivos totales (deudas activas + servicios/fijos adeudados) frente a tu liquidez disponible y a tu Patrimonio Financiero Neto. Semáforo: ≤35% Holgado · 35–75% Atención · >75% Exigido.',
          'Compares total liabilities (active debts + pending bills) against liquid cash and Net Financial Worth. Status: ≤35% Comfortable · 35–75% Watch · >75% Strained.'
        ),
        formula:
          `${trText('Pasivos totales', 'Total liabilities')} (${fmt(m.totalLiabilitiesCents)}) ÷ ` +
          `${trText('Liquidez', 'Liquidity')} (${fmt(m.liquidityCents)}) = ` +
          `${privacy ? '••••' : m.pctOfLiquidity === null ? '∞' : `${m.pctOfLiquidity}%`} · ` +
          `${trText('Vs. Patrimonio Financiero Neto', 'Vs. Net Financial Worth')}: ` +
          `${privacy ? '••••' : m.pctOfNetFinancial === null ? '—' : `${m.pctOfNetFinancial}%`}`,
      },
    },
  ];

  const grid = h('section', {
    class: 'fin-bi-solvency-grid',
    'data-bi-solvency-strip': '1',
    'data-solvency-status': m.status,
  });

  cards.forEach((c) => {
    const card = h(
      'article',
      {
        class: `fin-bi-solvency-card${c.highlighted ? ' is-featured' : ''}`,
        'data-bi-solvency-kpi': c.id,
      },
      h(
        'div',
        { class: 'fin-bi-solvency-head' },
        h('span', { class: 'fin-bi-solvency-label' }, c.title),
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '6px' } },
          h('span', { class: `fin-bi-solvency-badge ${c.badgeTone}` }, c.badge),
          buildHelpQBtn({
            title: c.help.title,
            explanation: c.help.explanation,
            formula: c.help.formula,
          })
        )
      ),
      h('strong', { class: 'fin-bi-solvency-val vnext-num', 'data-bi-solvency-val': c.id }, c.value),
      h('div', { class: 'fin-bi-solvency-sub vnext-num' }, c.sub)
    );

    if (mState.isLive && window.gsap) {
      card.addEventListener('pointerenter', () => {
        window.gsap.to(card, { y: -3, duration: 0.2, ease: 'power2.out', overwrite: 'auto' });
      });
      card.addEventListener('pointerleave', () => {
        window.gsap.to(card, { y: 0, duration: 0.24, ease: 'power2.out', overwrite: 'auto' });
      });
    }
    grid.appendChild(card);
  });

  return grid;
}

/**
 * Simulador interactivo offline "Qué pasa si..." para Finanzas BI.
 * Lee cifras reales del estado SIN modificar ningún dato guardado.
 */
export function buildWhatIfSimulatorCard({
  tr = null,
  anchorYm = '',
  breakdown = null,
  formatMoney = (c) => `$${(Number(c || 0) / 100).toFixed(0)}`,
  privacy = false,
} = {}) {
  const trState = tr || store.commandState?.treasury || {};
  const ym = String(anchorYm || todayIsoDate().slice(0, 7));
  const txs = Array.isArray(trState.transactions) ? trState.transactions.filter((t) => t && !t.deleted_at) : [];
  const recs = Array.isArray(trState.recurring_items) ? trState.recurring_items : [];
  const obls = Array.isArray(trState.obligations) ? trState.obligations : [];
  const insts = Array.isArray(trState.installments) ? trState.installments : [];
  const accounts = Array.isArray(trState.sub_accounts) ? trState.sub_accounts : [];

  // Cifras reales base (solo lectura)
  const monthTxs = txs.filter((t) => String(t.date || '').startsWith(ym));
  const monthTxInc = monthTxs.filter((t) => t.kind === 'income').reduce((s, t) => s + Math.max(0, safeInt(t.amount_cents, 0)), 0);
  const monthTxExp = monthTxs.filter((t) => t.kind === 'expense').reduce((s, t) => s + Math.max(0, safeInt(t.amount_cents, 0)), 0);

  const recIncMonthly = recs
    .filter((r) => r && r.kind === 'income')
    .reduce((s, r) => s + computeMonthlyEquivalentCents(r), 0);
  const recExpMonthly = recs
    .filter((r) => r && r.kind === 'expense')
    .reduce((s, r) => s + computeMonthlyEquivalentCents(r), 0);
  const oblExpMonthly = obls
    .filter((o) => o && isObligationActiveForYm(o, ym))
    .reduce((s, o) => s + Math.max(0, safeInt(o.amount_cents, 0)), 0);
  const instExpMonthly = insts
    .filter((i) => i && !i.deleted_at && safeInt(i.paid_cuotas, 0) < Math.max(1, safeInt(i.total_cuotas, 1)))
    .reduce((s, i) => s + Math.max(0, safeInt(i.cuota_cents, 0)), 0);

  const baseIncomeCents = Math.max(monthTxInc, recIncMonthly);
  const baseFixedCents = recExpMonthly + oblExpMonthly + instExpMonthly;
  const baseBurnCents = Math.max(monthTxExp, baseFixedCents);

  // Detectar exposición real al dólar (cuentas USD + suscripciones/obligaciones en USD)
  const usdRate = Math.max(1, Number(trState.usd_rate || 1000));
  const usdExpensesCents = [
    ...recs.filter((r) => r && r.kind === 'expense' && Number(r.fx_usd_cents || 0) > 0),
    ...obls.filter((o) => o && isObligationActiveForYm(o, ym) && Number(o.fx_usd_cents || 0) > 0),
  ].reduce((s, item) => s + Math.max(0, safeInt(item.amount_cents, 0)), 0);
  // Si no hay suscripciones marcadas en USD, estimar sensibilidad indirecta del 15% sobre gastos variables
  const effectiveUsdExpBase = usdExpensesCents > 0 ? usdExpensesCents : Math.round(Math.max(0, baseBurnCents - baseFixedCents) * 0.15);

  const usdLiquidHoldingsCents = accounts
    .filter((a) => a && String(a.currency || '').toUpperCase() === 'USD')
    .reduce((s, a) => s + Math.max(0, Math.round(Number(a.initial_cents || 0) * usdRate)), 0);

  const baseLiquidityCents = Math.max(0, safeInt(breakdown?.liquidityCents, 0));
  const basePortfolioCents = Math.max(0, safeInt(breakdown?.portfolioCents, 0));
  const basePendingOblsCents = Math.max(0, safeInt(breakdown?.pendingObligationsCents, 0));
  const baseTotalReserveCents = baseLiquidityCents + basePortfolioCents;

  // Días restantes del mes para el Cupo Diario Seguro
  const now = new Date();
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const daysLeft = Math.max(1, daysInMonth - now.getDate() + 1);

  const baseFreeCashCents = Math.max(0, baseLiquidityCents - basePendingOblsCents);
  const baseDailyCapCents = Math.round(baseFreeCashCents / daysLeft);
  const baseRunwayMonths = baseBurnCents > 0 ? baseTotalReserveCents / baseBurnCents : 0;
  const baseSavingsCents = baseIncomeCents - baseBurnCents;

  const fmt = (cents) => (privacy ? '••••' : formatMoney(cents));

  // Estado puramente local en memoria (jamás se persiste)
  const sim = {
    usdPct: 0,
    inflationPct: 0,
    newFixedPesos: 0,
    rentDeltaPesos: 0,
    incomeDeltaPesos: 0,
  };

  const kpiGrid = h('div', {
    class: 'fin-whatif-kpi-grid',
    style: {
      display: 'grid',
      gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
      gap: '10px',
    },
  });

  const sliderReadouts = {};

  function computeSimulated() {
    const usdDeltaExp = Math.round(effectiveUsdExpBase * (sim.usdPct / 100));
    const usdDeltaReserve = Math.round((usdLiquidHoldingsCents + Math.round(basePortfolioCents * 0.5)) * (sim.usdPct / 100));
    const infDeltaExp = Math.round(baseBurnCents * (sim.inflationPct / 100));
    const newFixedCents = Math.round(sim.newFixedPesos * 100);
    const rentDeltaCents = Math.round(sim.rentDeltaPesos * 100);
    const incomeDeltaCents = Math.round(sim.incomeDeltaPesos * 100);

    const simIncomeCents = Math.max(0, baseIncomeCents + incomeDeltaCents);
    const simBurnCents = Math.max(0, baseBurnCents + usdDeltaExp + infDeltaExp + newFixedCents + rentDeltaCents);
    const simReserveCents = Math.max(0, baseTotalReserveCents + usdDeltaReserve);

    const monthlyExtraPressure = (simBurnCents - baseBurnCents) - incomeDeltaCents;
    const simFreeCashCents = Math.max(0, baseFreeCashCents - monthlyExtraPressure);
    const simDailyCapCents = Math.round(simFreeCashCents / daysLeft);
    const simRunwayMonths = simBurnCents > 0 ? simReserveCents / simBurnCents : 0;
    const simSavingsCents = simIncomeCents - simBurnCents;

    return {
      simDailyCapCents,
      simBurnCents,
      simRunwayMonths,
      simSavingsCents,
    };
  }

  function renderKpis() {
    const s = computeSimulated();
    const items = [
      {
        id: 'daily_cap',
        label: trText('Cupo Diario Seguro', 'Safe Daily Cap'),
        curr: fmt(baseDailyCapCents),
        next: fmt(s.simDailyCapCents),
        delta: s.simDailyCapCents - baseDailyCapCents,
        goodIfPositive: true,
        fmtDelta: (d) => `${d >= 0 ? '+' : '-'}${fmt(Math.abs(d))}/d`,
      },
      {
        id: 'burn_rate',
        label: trText('Burn-Rate Mensual', 'Monthly Burn-Rate'),
        curr: fmt(baseBurnCents),
        next: fmt(s.simBurnCents),
        delta: s.simBurnCents - baseBurnCents,
        goodIfPositive: false,
        fmtDelta: (d) => `${d >= 0 ? '+' : '-'}${fmt(Math.abs(d))}`,
      },
      {
        id: 'runway',
        label: trText('Autonomía (Runway)', 'Runway (Months)'),
        curr: privacy ? '••••' : `${baseRunwayMonths.toFixed(1)} ${trText('meses', 'mo')}`,
        next: privacy ? '••••' : `${s.simRunwayMonths.toFixed(1)} ${trText('meses', 'mo')}`,
        delta: Number((s.simRunwayMonths - baseRunwayMonths).toFixed(2)),
        goodIfPositive: true,
        fmtDelta: (d) => (privacy ? '••' : `${d >= 0 ? '+' : ''}${d.toFixed(1)} ${trText('m', 'mo')}`),
      },
      {
        id: 'savings',
        label: trText('Ahorro Mensual', 'Monthly Savings'),
        curr: fmt(baseSavingsCents),
        next: fmt(s.simSavingsCents),
        delta: s.simSavingsCents - baseSavingsCents,
        goodIfPositive: true,
        fmtDelta: (d) => `${d >= 0 ? '+' : '-'}${fmt(Math.abs(d))}`,
      },
    ];

    kpiGrid.replaceChildren(
      ...items.map((it) => {
        const isNeutral = Math.abs(it.delta) < 0.01;
        const isGood = it.goodIfPositive ? it.delta > 0 : it.delta < 0;
        const badgeCls = isNeutral ? 'is-neutral' : isGood ? 'is-good' : 'is-bad';
        return h(
          'article',
          {
            class: 'fin-bi-solvency-card',
            style: { padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: '6px' },
            'data-whatif-kpi': it.id,
          },
          h(
            'div',
            { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
            h('span', { class: 'fin-bi-solvency-label', style: { fontSize: '11.5px', minWidth: '0' } }, it.label),
            h('span', { class: `fin-bi-solvency-badge ${badgeCls}`, style: { fontSize: '10.5px', whiteSpace: 'nowrap', flexShrink: '0' } }, isNeutral ? trText('Sin cambio', 'No change') : it.fmtDelta(it.delta))
          ),
          h(
            'div',
            { style: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' } },
            h('span', { class: 'sub-hint vnext-num', style: { fontSize: '11px', whiteSpace: 'nowrap' } }, `${trText('Actual:', 'Now:')} ${it.curr}`),
            h('strong', { class: 'vnext-num', style: { fontSize: '15px', color: 'var(--text-primary)', whiteSpace: 'nowrap' } }, it.next)
          )
        );
      })
    );
  }

  const maxStepPesos = Math.max(500000, Math.round((Math.max(baseIncomeCents, baseBurnCents) / 100) * 0.6));
  const roundStep = maxStepPesos >= 200000 ? 10000 : 5000;

  const sliderConfigs = [
    {
      key: 'usdPct',
      label: trText('Variación del Dólar (%)', 'USD Variation (%)'),
      min: -30,
      max: 100,
      step: 5,
      fmtVal: (v) => `${v >= 0 ? '+' : ''}${v}%`,
    },
    {
      key: 'inflationPct',
      label: trText('Inflación / Ajuste UVA (%)', 'Inflation / UVA (%)'),
      min: 0,
      max: 80,
      step: 2,
      fmtVal: (v) => `+${v}%`,
    },
    {
      key: 'newFixedPesos',
      label: trText('Nueva cuota / gasto fijo ($/mes)', 'New fixed / installment ($/mo)'),
      min: 0,
      max: maxStepPesos,
      step: roundStep,
      fmtVal: (v) => (privacy ? '••••' : `+${formatMoney(v * 100)}`),
    },
    {
      key: 'rentDeltaPesos',
      label: trText('Cambio de alquiler ($/mes)', 'Rent change ($/mo)'),
      min: -Math.round(maxStepPesos * 0.5),
      max: maxStepPesos,
      step: roundStep,
      fmtVal: (v) => (privacy ? '••••' : `${v >= 0 ? '+' : '-'}${formatMoney(Math.abs(v) * 100)}`),
    },
    {
      key: 'incomeDeltaPesos',
      label: trText('Cambio de ingresos ($/mes)', 'Income change ($/mo)'),
      min: -Math.round(maxStepPesos * 0.8),
      max: maxStepPesos,
      step: roundStep,
      fmtVal: (v) => (privacy ? '••••' : `${v >= 0 ? '+' : '-'}${formatMoney(Math.abs(v) * 100)}`),
    },
  ];

  const sliderInputs = {};
  const slidersGrid = h(
    'div',
    {
      style: {
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
        gap: '12px',
      },
    },
    ...sliderConfigs.map((cfg) => {
      const valBadge = h('strong', { class: 'mono', style: { fontSize: '12px', color: '#38BDF8', whiteSpace: 'nowrap', flexShrink: '0' } }, cfg.fmtVal(0));
      sliderReadouts[cfg.key] = { el: valBadge, fmt: cfg.fmtVal };
      const inp = h('input', {
        type: 'range',
        min: String(cfg.min),
        max: String(cfg.max),
        step: String(cfg.step),
        value: '0',
        style: { width: '100%', accentColor: '#38BDF8', cursor: 'pointer' },
        'data-whatif-slider': cfg.key,
        onInput: (ev) => {
          const num = Number(ev.target.value || 0);
          sim[cfg.key] = num;
          valBadge.textContent = cfg.fmtVal(num);
          renderKpis();
        },
      });
      sliderInputs[cfg.key] = inp;
      return h(
        'label',
        {
          style: {
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
            padding: '10px 12px',
            borderRadius: '12px',
            background: 'var(--bg-surface-2, rgba(255,255,255,0.035))',
          },
        },
        h(
          'div',
          { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' } },
          h('span', { style: { fontSize: '11.5px', color: 'var(--text-secondary)', fontWeight: '600', minWidth: '0', lineHeight: '1.3' } }, cfg.label),
          valBadge
        ),
        inp
      );
    })
  );

  renderKpis();

  const resetBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-ghost btn-xs',
      'data-whatif-reset': '1',
      onClick: () => {
        Object.keys(sim).forEach((k) => {
          sim[k] = 0;
          if (sliderInputs[k]) sliderInputs[k].value = '0';
          if (sliderReadouts[k]) sliderReadouts[k].el.textContent = sliderReadouts[k].fmt(0);
        });
        renderKpis();
      },
    },
    trText('Restablecer', 'Reset')
  );

  return h(
    'section',
    {
      class: 'bi-chart-card',
      'data-bi-whatif-simulator': '1',
      style: { display: 'flex', flexDirection: 'column', gap: '12px', padding: '16px 18px' },
    },
    h(
      'div',
      { class: 'fin-chart-head' },
      h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: '2px' } },
        h(
          'span',
          { class: 'fin-chart-title', style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
          h('span', { style: { color: '#38BDF8', display: 'inline-flex' } }, financeIconSvg('activity', 14)),
          trText('Simulador de Escenarios "Qué pasa si..."', '"What-If" Scenario Simulator'),
          buildHelpQBtn({
            title: trText('Simulador "Qué pasa si..." (Solo lectura)', '"What-If" Simulator (Read-only)'),
            explanation: trText(
              'Proyecta en tiempo real cómo impactarían cambios en el dólar, inflación/UVA, nuevas cuotas, alquiler o ingresos sobre tu Cupo Diario Seguro, Burn-Rate, Autonomía y Ahorro Mensual sin alterar tus datos guardados.',
              'Real-time offline simulation of USD, inflation/UVA, new installments, rent or income changes without mutating any saved data.'
            ),
            formula: trText('100% offline · Cero cambios en command_state.json.', '100% offline · Zero mutations to stored state.'),
          })
        ),
        h(
          'span',
          { class: 'fin-vnext-chart-source' },
          trText(
            'Escenario Actual vs. Simulado · 100% en memoria (no modifica tus finanzas guardadas)',
            'Current vs. Simulated Scenario · In-memory only (never mutates saved finances)'
          )
        )
      ),
      resetBtn
    ),
    slidersGrid,
    kpiGrid
  );
}
