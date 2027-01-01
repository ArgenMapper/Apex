/**
 * AEGIS — Submódulo de Finanzas: "Sueldo e Ingresos"
 * Sub-vista 3 de Movimientos (Sub-Barra 3D):
 *  - Sueldo editable mes a mes (Recibo + Historial)
 *  - Valor de tu Hora de Trabajo + días de trabajo equivalentes a tus gastos fijos
 *  - Proyección de Aguinaldo (SAC)
 *  - Simulador rápido de Aumento (+X%)
 *  - 2 Gráficos ECharts animados (Evolución Sueldo Neto + Haberes vs. Descuentos)
 *  - Caja Diaria / Actividad Variable condicional (solo si operator.variable_income_enabled === true)
 *  - Clasificación Automática de Ingresos plegable (sin Diezmo si Modo Religioso = OFF)
 */

import { h } from '../../dom.js';
import { dispatchAction, formatCents } from '../../state.js';
import { buildHelpQBtn } from '../../components/help.js';
import { showToast } from '../../components/toast.js';
import { buildEChartDonut, buildEChartLineArea } from './echarts-bridge.js';
import { getActiveChartTheme } from './chart-themes.js';
import { buildIncomeRulesConfigPanel, computeClassifiedMonthIncomes } from './income-rules.js';
import { renderVariableActivityDailySection } from './daily-cashflow.js';
import { financeIconSvg, safeInt, trText } from './icons.js';

/**
 * Calcula Valor Hora y días de trabajo necesarios para cubrir gastos fijos.
 * Si no hay ingreso laboral > 0, devuelve hourlyRateCents = 0 para ocultar tooltips limpiamente.
 */
export function computeWorkingHoursMetrics(tr, laborIncomeCents = 0, totalFixedCommittedCents = 0) {
  const wh = tr?.working_hours_config || {};
  const hoursPerDay = Math.max(1, Math.min(24, Number(wh.hours_per_day) || 8));
  const daysPerWeek = Math.max(1, Math.min(7, Number(wh.days_per_week) || 5));
  const overrideMonthly = Math.max(0, Number(wh.monthly_hours_override) || 0);
  const monthlyHours = overrideMonthly > 0 ? overrideMonthly : Math.round(hoursPerDay * daysPerWeek * 4.33 * 10) / 10;

  const latestHistEntry = (() => {
    const h = tr?.payslip_history && typeof tr.payslip_history === 'object' ? tr.payslip_history : {};
    const keys = Object.keys(h).sort().reverse();
    return keys.length > 0 ? h[keys[0]] : null;
  })();
  const payslipNetCents = safeInt(tr?.payslip_template?.net_cents, 0) || safeInt(latestHistEntry?.net_cents, 0);
  const baseIncomeCents = Math.max(0, safeInt(laborIncomeCents, 0)) || payslipNetCents;

  if (baseIncomeCents <= 0 || monthlyHours <= 0) {
    return {
      hoursPerDay,
      daysPerWeek,
      monthlyHours,
      baseIncomeCents: 0,
      hourlyRateCents: 0,
      dailyRateCents: 0,
      fixedWorkDays: 0,
    };
  }

  const hourlyRateCents = Math.round(baseIncomeCents / monthlyHours);
  const dailyRateCents = Math.round(hourlyRateCents * hoursPerDay);
  const fixedWorkDays =
    dailyRateCents > 0 && safeInt(totalFixedCommittedCents, 0) > 0
      ? Number((safeInt(totalFixedCommittedCents, 0) / dailyRateCents).toFixed(1))
      : 0;

  return {
    hoursPerDay,
    daysPerWeek,
    monthlyHours,
    baseIncomeCents,
    hourlyRateCents,
    dailyRateCents,
    fixedWorkDays,
  };
}

/**
 * Formatea tooltip discreto de horas de trabajo para un gasto en Movimientos.
 * Devuelve cadena vacía si hourlyRateCents <= 0 o amountCents <= 0 (nunca "0 hs", NaN o Infinity).
 */
export function formatExpenseWorkHoursTooltip(amountCents, hourlyRateCents) {
  const amt = safeInt(amountCents, 0);
  const rate = safeInt(hourlyRateCents, 0);
  if (amt <= 0 || rate <= 0) return '';
  const hours = amt / rate;
  if (!Number.isFinite(hours) || hours < 0.05) return '';
  if (hours < 1) {
    const mins = Math.max(1, Math.round(hours * 60));
    return trText(`⏱ Equivale a ${mins} min de tu trabajo`, `⏱ Equals ${mins} min of your work`);
  }
  const hStr = hours.toFixed(1).replace('.', ',');
  return trText(`⏱ Equivale a ${hStr} hs de tu trabajo`, `⏱ Equals ${hours.toFixed(1)} hrs of your work`);
}

function buildMonthlyLaborSeries(tr, allTx, anchorYm, variableIncomeEnabled = false) {
  const history = tr?.payslip_history && typeof tr.payslip_history === 'object' ? tr.payslip_history : {};
  const _nowS = new Date();
  const _localYmS = `${_nowS.getFullYear()}-${String(_nowS.getMonth() + 1).padStart(2, '0')}`;
  const [ay, am] = String(anchorYm || _localYmS)
    .split('-')
    .map((n) => Number(n));
  const months = [];
  for (let i = 5; i >= 0; i -= 1) {
    const d = new Date(ay, am - 1 - i, 1);
    const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const label = d.toLocaleDateString('es-AR', { month: 'short' }).replace('.', '');
    const histEntry = history[ym];
    let valCents = safeInt(histEntry?.net_cents, 0);
    if (valCents <= 0) {
      const cls = computeClassifiedMonthIncomes(allTx, tr, ym);
      const rawLabor = safeInt(cls.laborSalaryTotalCents, 0);
      const varAct = safeInt(cls.variableActivityCents, 0);
      valCents = variableIncomeEnabled ? rawLabor : Math.max(0, rawLabor - varAct);
    }
    months.push({ ym, label: label.charAt(0).toUpperCase() + label.slice(1), netCents: valCents });
  }
  return months;
}

export function buildSalaryAndIncomeHub({
  tr,
  subAccounts = [],
  defaultAcc = null,
  anchorYm = '',
  allTransactions = [],
  classifiedIncome = null,
  totalFixedCommittedCents = 0,
  isReligious = false,
  variableIncomeEnabled = false,
  formatMoney = (c) => formatCents(c),
  formatCompactAxis = (c) => `$${Math.round(c / 100)}`,
  onOpenPayslip = null,
  onOpenProfilePrefs = null,
  onRefresh = null,
} = {}) {
  const ct = getActiveChartTheme();
  const safeTx = Array.isArray(allTransactions) ? allTransactions : [];
  const payslip = tr?.payslip_template || null;
  const histCurEntry = tr?.payslip_history?.[anchorYm] || null;
  const histCurrentNet = safeInt(histCurEntry?.net_cents, 0);
  const payslipNetCents = histCurrentNet > 0 ? histCurrentNet : safeInt(payslip?.net_cents, 0);

  const rawLaborCents = safeInt(classifiedIncome?.laborSalaryTotalCents, 0);
  const varActivityMonthCents = safeInt(classifiedIncome?.variableActivityCents, 0);
  const strictFixedLaborCents = Math.max(0, rawLaborCents - varActivityMonthCents);

  // Nunca usar baseBudgetIncomeCents / other_fixed_income como Sueldo.
  // Si no hay recibo ni sueldo fijo, usar promedio de actividad variable (solo meses con actividad, hasta los últimos 3) si variableIncomeEnabled está activo.
  let currentNetCents = 0;
  let salaryBaseSubtitle = '';
  let hasRealSalary = false;
  if (payslipNetCents > 0) {
    currentNetCents = payslipNetCents;
    hasRealSalary = true;
    salaryBaseSubtitle = payslip?.employer
      ? `${payslip.employer} · ${trText('Base: Recibo de sueldo', 'Base: Payslip')}`
      : trText('Base: Recibo de sueldo cargado', 'Base: Loaded payslip');
  } else if (strictFixedLaborCents > 0) {
    currentNetCents = strictFixedLaborCents;
    hasRealSalary = true;
    salaryBaseSubtitle = trText('Base: Sueldo laboral registrado este mes', 'Base: Fixed labor salary logged this month');
  } else if (variableIncomeEnabled) {
    const _nowV = new Date();
    const _localYmV = `${_nowV.getFullYear()}-${String(_nowV.getMonth() + 1).padStart(2, '0')}`;
    const [ay, am] = String(anchorYm || _localYmV).split('-').map((n) => Number(n));
    const activeVarValues = [];
    for (let i = 0; i < 3; i += 1) {
      const d = new Date(ay, am - 1 - i, 1);
      const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const cls = computeClassifiedMonthIncomes(safeTx, tr, ym);
      const v = safeInt(cls.variableActivityCents, 0);
      if (v > 0) activeVarValues.push(v);
    }
    if (activeVarValues.length > 0) {
      currentNetCents = Math.round(activeVarValues.reduce((a, b) => a + b, 0) / activeVarValues.length);
      hasRealSalary = true;
      salaryBaseSubtitle = trText(
        `Base: Promedio de actividad variable (${activeVarValues.length} ${activeVarValues.length === 1 ? 'mes activo' : 'meses activos'})`,
        `Base: Variable activity average (${activeVarValues.length} active ${activeVarValues.length === 1 ? 'mo' : 'mos'})`
      );
    }
  }

  const whMetrics = computeWorkingHoursMetrics(tr, currentNetCents, totalFixedCommittedCents);
  const monthlySeries = buildMonthlyLaborSeries(tr, safeTx, anchorYm, variableIncomeEnabled);
  const prevMonthNet = monthlySeries.length >= 2 ? monthlySeries[monthlySeries.length - 2].netCents : 0;
  const netDeltaPct =
    hasRealSalary && prevMonthNet > 0 && currentNetCents > 0
      ? Number((((currentNetCents - prevMonthNet) / prevMonthNet) * 100).toFixed(1))
      : null;

  // Aguinaldo (SAC): 50% de la mejor remuneración del semestre (solo si existe sueldo laboral o recibo real)
  const histVals = Object.values(tr?.payslip_history || {}).map((e) => safeInt(e?.gross_cents || e?.net_cents, 0));
  const bestRemCents = Math.max(
    safeInt(tr?.sac_planning?.best_salary_cents, 0),
    safeInt(tr?.sac_planning?.best_remuneration_cents, 0),
    safeInt(histCurEntry?.gross_cents, 0),
    safeInt(payslip?.gross_cents, 0),
    payslipNetCents,
    strictFixedLaborCents,
    ...histVals,
    0
  );
  const monthsWorked = Math.max(1, Math.min(6, safeInt(tr?.sac_planning?.months_worked, 6)));
  const estSacCents = bestRemCents > 0 ? Math.round((bestRemCents * 0.5 * monthsWorked) / 6) : 0;

  const nowDt = new Date();
  const junTarget = new Date(nowDt.getFullYear(), 5, 30);
  const decTarget = new Date(nowDt.getFullYear(), 11, 18);
  let nextSacTarget = junTarget;
  let nextSacLabel = trText('1er SAC (Junio)', '1st Bonus (June)');
  if (nowDt > decTarget) {
    nextSacTarget = new Date(nowDt.getFullYear() + 1, 5, 30);
    nextSacLabel = trText('1er SAC (Junio)', '1st Bonus (June)');
  } else if (nowDt >= junTarget) {
    nextSacTarget = decTarget;
    nextSacLabel = trText('2do SAC (Diciembre)', '2nd Bonus (Dec)');
  }
  const daysToSac = Math.max(0, Math.ceil((nextSacTarget.getTime() - nowDt.getTime()) / 86400000));

  // ── KPI 1: Sueldo / Ingreso Laboral Neto ──
  const kpiSalary = h(
    'article',
    { class: 'fin-bento-card', 'data-salary-kpi-net': String(currentNetCents), 'data-salary-empty': hasRealSalary ? '0' : '1' },
    h(
      'div',
      { class: 'fin-bento-head' },
      h('span', { class: 'fin-bento-title' }, trText('Sueldo / Ingreso Laboral', 'Salary / Labor Income')),
      buildHelpQBtn(
        trText('Sueldo Neto Mensual', 'Monthly Net Salary'),
        trText(
          'Muestra únicamente tu recibo de sueldo o ingresos laborales reales (o promedio de actividad variable si la activaste en Perfil). Otros ingresos fijos como mesada o semanalidad NO se mezclan aquí.',
          'Shows strictly your real payslip or labor salary (or variable activity average if enabled in Profile). Other fixed income like allowances are never mixed here.'
        )
      )
    ),
    h('div', { class: 'fin-bento-kpi-big mono', style: { color: hasRealSalary ? '#34D399' : 'var(--text-muted)' } }, hasRealSalary ? formatMoney(currentNetCents) : trText('Sin sueldo cargado', 'No salary loaded')),
    h(
      'div',
      { class: 'sub-hint', style: { fontSize: '12px' } },
      hasRealSalary
        ? `${salaryBaseSubtitle}${netDeltaPct !== null ? ` · ${netDeltaPct >= 0 ? '▲' : '▼'} ${Math.abs(netDeltaPct)}% ${trText('vs. mes ant.', 'vs. prev mo')}` : ''}`
        : trText('Cargá tu recibo de sueldo para calcular valor hora y aguinaldo (otros ingresos fijos no cuentan como sueldo).', 'Load your payslip to compute hourly rate & bonus (other fixed income is kept separate).')
    ),
    h(
      'div',
      { style: { marginTop: 'auto', paddingTop: '10px', display: 'flex', gap: '8px', flexWrap: 'wrap' } },
      typeof onOpenPayslip === 'function'
        ? h(
            'button',
            {
              type: 'button',
              class: 'btn btn-primary btn-sm',
              'data-salary-open-payslip': '1',
              onClick: onOpenPayslip,
            },
            financeIconSvg('receipt', 13),
            hasRealSalary ? trText('Actualizar Recibo del Mes', 'Update Monthly Payslip') : trText('+ Cargar Sueldo / Recibo', '+ Load Salary / Payslip')
          )
        : null
    )
  );

  // ── KPI 2: Valor de tu Hora de Trabajo + Días de fijos ──
  let showWhEdit = false;
  const inHoursDay = h('input', { type: 'number', min: '1', max: '24', step: '0.5', class: 'input input-xs', value: String(whMetrics.hoursPerDay), style: { width: '68px' } });
  const inDaysWk = h('input', { type: 'number', min: '1', max: '7', step: '0.5', class: 'input input-xs', value: String(whMetrics.daysPerWeek), style: { width: '68px' } });
  const whEditRow = h(
    'div',
    { class: 'fin-bento-subtile', style: { display: 'none', marginTop: '8px', padding: '10px', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } },
    h('label', { style: { fontSize: '11px', display: 'inline-flex', alignItems: 'center', gap: '5px' } }, trText('Hs/día:', 'Hrs/day:'), inHoursDay),
    h('label', { style: { fontSize: '11px', display: 'inline-flex', alignItems: 'center', gap: '5px' } }, trText('Días/sem:', 'Days/wk:'), inDaysWk),
    h(
      'button',
      {
        type: 'button',
        class: 'btn btn-primary btn-xs',
        onClick: async () => {
          const hd = Math.max(1, Math.min(24, Number(inHoursDay.value) || 8));
          const dw = Math.max(1, Math.min(7, Number(inDaysWk.value) || 5));
          await dispatchAction('treasury.config', { working_hours_config: { hours_per_day: hd, days_per_week: dw, monthly_hours_override: 0 } }, { recordUndo: false });
          showToast(trText('Jornada laboral actualizada.', 'Work schedule updated.'), 'success', 1800);
          if (typeof onRefresh === 'function') onRefresh();
        },
      },
      trText('Guardar', 'Save')
    )
  );

  const kpiHourly = h(
    'article',
    { class: 'fin-bento-card', 'data-salary-kpi-hourly': '1' },
    h(
      'div',
      { class: 'fin-bento-head' },
      h('span', { class: 'fin-bento-title' }, trText('Valor de tu Hora de Trabajo', 'Your Hourly Work Rate')),
      h(
        'div',
        { style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-ghost btn-xs',
            onClick: () => {
              showWhEdit = !showWhEdit;
              whEditRow.style.display = showWhEdit ? 'flex' : 'none';
            },
          },
          trText('Jornada', 'Schedule')
        ),
        buildHelpQBtn(
          trText('¿Cómo se calcula tu Valor Hora?', 'How is your Hourly Rate calculated?'),
          trText(
            'Divide tu ingreso laboral neto por tus horas trabajadas al mes (hs/día × días/sem × 4,33). Cuando es mayor a $0, cada gasto en Movimientos muestra cuántas horas de trabajo te cuesta.',
            'Divides your net labor income by monthly worked hours. When > $0, expenses in Movements show their equivalent work hours.'
          )
        )
      )
    ),
    h(
      'div',
      { class: 'fin-bento-kpi-big mono', style: { color: 'var(--accent-primary)' } },
      whMetrics.hourlyRateCents > 0 ? `${formatMoney(whMetrics.hourlyRateCents)} / h` : trText('Sin base', 'No base')
    ),
    h(
      'div',
      { class: 'sub-hint', style: { fontSize: '12px' } },
      whMetrics.hourlyRateCents > 0
        ? trText(
            `Base: ${whMetrics.hoursPerDay} hs/día · ${whMetrics.daysPerWeek} días/sem (~${Math.round(whMetrics.monthlyHours)} hs/mes)`,
            `Base: ${whMetrics.hoursPerDay} hrs/day · ${whMetrics.daysPerWeek} days/wk (~${Math.round(whMetrics.monthlyHours)} hrs/mo)`
          )
        : trText('Cargá tu sueldo o ingreso laboral para activar el cálculo.', 'Add your salary or labor income to enable hourly metrics.')
    ),
    whMetrics.fixedWorkDays > 0
      ? h(
          'div',
          {
            class: 'fin-bento-subtile',
            'data-fixed-work-days': '1',
            style: { marginTop: '8px', padding: '8px 12px', fontSize: '12px', color: 'var(--text-primary)' },
          },
          trText(
            `⏱ Tus fijos del mes equivalen a ${String(whMetrics.fixedWorkDays).replace('.', ',')} días de trabajo.`,
            `⏱ Your monthly fixed bills equal ${whMetrics.fixedWorkDays} work days.`
          )
        )
      : null,
    whEditRow
  );

  // ── KPI 3: Aguinaldo (SAC) ──
  const kpiSac = h(
    'article',
    { class: 'fin-bento-card', 'data-salary-kpi-sac': '1' },
    h(
      'div',
      { class: 'fin-bento-head' },
      h('span', { class: 'fin-bento-title' }, trText('Aguinaldo (SAC) Estimado', 'Estimated Bonus (SAC)')),
      buildHelpQBtn(
        trText('Sueldo Anual Complementario (SAC)', 'Annual Supplementary Salary (SAC)'),
        trText(
          'Corresponde al 50% de tu mejor remuneración del semestre (proporcional a los meses trabajados). Se cobra en Junio y Diciembre.',
          '50% of your highest remuneration in the 6-month semester, paid in June and December.'
        )
      )
    ),
    h('div', { class: 'fin-bento-kpi-big mono', style: { color: '#FBBF24' } }, formatMoney(estSacCents)),
    h(
      'div',
      { class: 'sub-hint', style: { fontSize: '12px' } },
      `${nextSacLabel} · ${trText(`Faltan ${daysToSac} días`, `${daysToSac} days left`)} · ${monthsWorked}/6 ${trText('meses', 'mos')}`
    ),
    h(
      'div',
      { class: 'fin-bento-subtile', style: { marginTop: '8px', padding: '8px 12px', fontSize: '11.5px', color: 'var(--text-secondary)' } },
      `${trText('Mejor base registrada:', 'Highest base:')} ${formatMoney(bestRemCents)}`
    )
  );

  // ── Simulador Rápido de Aumento (+X%) ──
  let simPct = 15;
  const simInput = h('input', {
    type: 'number',
    min: '1',
    max: '300',
    step: '1',
    class: 'input input-sm mono',
    value: String(simPct),
    style: { width: '88px' },
    'data-salary-sim-input': '1',
  });
  const simNewNetEl = h('strong', { class: 'mono', style: { fontSize: '17px', color: '#34D399' } }, '—');
  const simExtraEl = h('strong', { class: 'mono', style: { fontSize: '15px', color: 'var(--accent-primary)' } }, '—');
  const simNewHrEl = h('strong', { class: 'mono', style: { fontSize: '15px', color: '#FBBF24' } }, '—');

  const updateSim = (pctVal) => {
    simPct = Math.max(0, Math.min(500, Number(pctVal) || 0));
    const extraCents = Math.round((currentNetCents * simPct) / 100);
    const nextNet = currentNetCents + extraCents;
    const nextHr = whMetrics.monthlyHours > 0 && nextNet > 0 ? Math.round(nextNet / whMetrics.monthlyHours) : 0;
    simNewNetEl.textContent = formatMoney(nextNet);
    simExtraEl.textContent = `+${formatMoney(extraCents)} / mes`;
    simNewHrEl.textContent = nextHr > 0 ? `${formatMoney(nextHr)} / h` : '—';
  };
  simInput.addEventListener('input', () => updateSim(simInput.value));
  updateSim(simPct);

  const simCard = h(
    'article',
    { class: 'fin-bento-card', 'data-salary-raise-simulator': '1' },
    h(
      'div',
      { class: 'fin-bento-head' },
      h('span', { class: 'fin-bento-title' }, trText('Simulador Rápido de Aumento (+X%)', 'Quick Raise Simulator (+X%)')),
      buildHelpQBtn(
        trText('Simulador de paritaria o aumento', 'Salary raise simulator'),
        trText(
          'Calcula al instante cuánto quedaría tu sueldo de bolsillo, cuánto dinero extra sumarías por mes y cuánto subiría tu Valor Hora ante un aumento porcentual.',
          'Instantly projects your new net pay, monthly extra cash, and new hourly rate for any percentage raise.'
        )
      )
    ),
    h(
      'div',
      { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '12px' } },
      ...[10, 15, 25, 35].map((p) =>
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-soft btn-xs',
            onClick: () => {
              simInput.value = String(p);
              updateSim(p);
            },
          },
          `+${p}%`
        )
      ),
      h('span', { class: 'sub-hint', style: { fontSize: '12px', marginLeft: '4px' } }, trText('Otro %:', 'Custom %:')),
      simInput
    ),
    h(
      'div',
      { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '10px' } },
      h('div', { class: 'fin-bento-subtile', style: { padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: '4px' } }, h('span', { class: 'sub-hint', style: { fontSize: '11.5px' } }, trText('Nuevo Sueldo Neto', 'New Net Salary')), simNewNetEl),
      h('div', { class: 'fin-bento-subtile', style: { padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: '4px' } }, h('span', { class: 'sub-hint', style: { fontSize: '11.5px' } }, trText('Ganancia Mensual Extra', 'Extra Monthly Cash')), simExtraEl),
      h('div', { class: 'fin-bento-subtile', style: { padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: '4px' } }, h('span', { class: 'sub-hint', style: { fontSize: '11.5px' } }, trText('Nuevo Valor Hora', 'New Hourly Rate')), simNewHrEl)
    )
  );

  // ── 2 Gráficos ECharts Animados ──
  const evoChartCard = h(
    'article',
    { class: 'fin-bento-card' },
    h(
      'div',
      { class: 'fin-bento-head' },
      h('span', { class: 'fin-bento-title' }, trText('Evolución del Sueldo / Ingreso Laboral (6m)', 'Net Salary Evolution (6m)')),
      h('span', { class: 'mono sub-hint', style: { fontSize: '12px' } }, formatMoney(currentNetCents))
    ),
    buildEChartLineArea({
      labels: monthlySeries.map((m) => m.label),
      series: [
        {
          name: trText('Ingreso Neto', 'Net Income'),
          data: monthlySeries.map((m) => m.netCents),
          color: ct.income || '#34D399',
          area: true,
        },
      ],
      height: 220,
      valueFormatter: (v) => formatMoney(v),
      axisFormatter: (v) => formatCompactAxis(v),
      ariaLabel: trText('Evolución mensual del sueldo neto', 'Monthly net salary evolution'),
    })
  );

  const grossCents = safeInt(histCurEntry?.gross_cents, 0) || safeInt(payslip?.gross_cents, 0);
  const deductionsCents = Math.max(0, grossCents - payslipNetCents);
  const donutItems =
    grossCents > 0 && payslipNetCents > 0
      ? [
          { id: 'net', label: trText('Sueldo Neto (Bolsillo)', 'Net Take-Home'), value: payslipNetCents, color: ct.income || '#34D399' },
          { id: 'ded', label: trText('Descuentos Legales / Otros', 'Deductions'), value: deductionsCents, color: ct.expense || '#FB7185' },
        ]
      : [
          { id: 'sal', label: trText('Sueldo Fijo', 'Fixed Salary'), value: safeInt(classifiedIncome?.fixedSalaryCents, 0), color: '#34D399' },
          { id: 'oth', label: trText('Otros Fijos', 'Other Fixed'), value: safeInt(classifiedIncome?.otherFixedIncomeCents, 0), color: '#FBBF24' },
          { id: 'var', label: trText('Actividad Variable', 'Variable Work'), value: safeInt(classifiedIncome?.variableActivityCents, 0), color: '#38BDF8' },
          { id: 'ext', label: trText('Extraordinarios', 'Extraordinary'), value: safeInt(classifiedIncome?.extraordinaryCents, 0), color: '#A78BFA' },
        ].filter((it) => it.value > 0);

  const compChartCard = h(
    'article',
    { class: 'fin-bento-card' },
    h(
      'div',
      { class: 'fin-bento-head' },
      h('span', { class: 'fin-bento-title' }, grossCents > 0 ? trText('Haberes vs. Descuentos', 'Gross vs. Deductions') : trText('Composición de Ingresos del Mes', 'Monthly Income Composition')),
      h('span', { class: 'sub-hint', style: { fontSize: '12px' } }, grossCents > 0 ? `${trText('Bruto', 'Gross')} ${formatMoney(grossCents)}` : anchorYm)
    ),
    buildEChartDonut({
      items: donutItems.length ? donutItems : [{ id: 'empty', label: trText('Sin ingresos aún', 'No income yet'), value: 1, color: '#475569' }],
      height: 220,
      centerTitle: donutItems.length ? formatCompactAxis(grossCents > 0 ? payslipNetCents : currentNetCents) : '$0',
      centerSub: grossCents > 0 ? trText('Neto', 'Net') : trText('Ingresos', 'Income'),
      valueFormatter: (v) => formatMoney(v),
      ariaLabel: trText('Distribución de haberes y descuentos', 'Salary and deductions breakdown'),
    })
  );

  // ── Caja Diaria / Actividad Variable (solo si activada en Perfil) ──
  const dailyCashflowSection = variableIncomeEnabled
    ? renderVariableActivityDailySection({
        tr,
        subAccounts,
        defaultAccountId: defaultAcc,
        formatMoney,
      })
    : h(
        'div',
        {
          class: 'fin-bento-subtile',
          'data-variable-income-off-hint': '1',
          style: {
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            flexWrap: 'wrap',
            padding: '12px 16px',
          },
        },
        h(
          'span',
          { class: 'sub-hint', style: { fontSize: '12px' } },
          trText(
            '¿Tenés ingresos variables diarios (Uber, Kiosco, Comercio o Freelance)? Podés activar el módulo Caja Diaria desde tu Perfil.',
            'Have variable daily income (Uber, Shop, Freelance)? Enable Daily Cashflow in your Profile settings.'
          )
        ),
        typeof onOpenProfilePrefs === 'function'
          ? h(
              'button',
              { type: 'button', class: 'btn btn-ghost btn-xs', onClick: onOpenProfilePrefs },
              trText('Abrir Perfil', 'Open Profile')
            )
          : null
      );

  // ── Clasificación de Ingresos (plegable y sin Diezmo si Modo Religioso = OFF) ──
  const rulesPanel = buildIncomeRulesConfigPanel(tr, {
    isReligious,
    collapsible: true,
    onSaved: () => {
      if (typeof onRefresh === 'function') onRefresh();
    },
  });

  return h(
    'div',
    {
      class: 'fin-salary-hub',
      'data-salary-income-hub': '1',
      style: { display: 'flex', flexDirection: 'column', gap: '16px' },
    },
    h(
      'div',
      { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '14px' } },
      kpiSalary,
      kpiHourly,
      kpiSac
    ),
    simCard,
    h(
      'div',
      { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '14px' } },
      evoChartCard,
      compChartCard
    ),
    dailyCashflowSection,
    rulesPanel
  );
}
