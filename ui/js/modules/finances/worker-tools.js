/**
 * AEGIS — Submódulo de Finanzas: Herramientas Laborales
 * - Provisión de Gastos Anuales / Estacionales (Prorrateo /12) + Planificación de Aguinaldo (SAC)
 * - Cruce Sueldo Neto vs. Inflación (conectado a payslip_history e ingresos laborales clasificados)
 */

import { h, svg } from '../../dom.js';
import { dispatchAction, formatCents } from '../../state.js';
import { showToast } from '../../components/toast.js';
import { financeIconSvg, safeInt, safeNum, trText } from './icons.js';
import { resolveTxIncomeClass } from './income-rules.js';

const MONTH_NAMES_ES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

/**
 * Provisión de Gastos Anuales (/12) + Planificador de Aguinaldo (SAC Junio / Diciembre)
 * sin distorsionar el presupuesto del mes común.
 */
export function renderAnnualProvisionsAndSacSection({
  tr,
  parseAmountToCents,
  formatMoney = (c) => formatCents(c),
} = {}) {
  const provisions = Array.isArray(tr?.annual_provisions) ? tr.annual_provisions : [];
  const sac = tr?.sac_planning && typeof tr.sac_planning === 'object' ? tr.sac_planning : {};
  const phValues = Object.values(tr?.payslip_history || {}).filter((x) => x && safeInt(x.net_cents, 0) > 0);
  const autoBestSalaryCents = phValues.reduce((mx, x) => Math.max(mx, safeInt(x.net_cents, 0)), 0);
  const bestSalaryCents = safeInt(sac.best_salary_cents, 0) || autoBestSalaryCents;

  const parseCents = (raw) => {
    if (typeof parseAmountToCents === 'function') {
      return Math.max(0, safeInt(parseAmountToCents(raw, { allowZero: true }), 0));
    }
    const clean = String(raw || '').replace(/\./g, '').replace(',', '.').replace(/[^0-9.-]/g, '');
    const n = Number(clean);
    return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0;
  };
  const centsToStr = (c) => (c > 0 ? (c / 100).toFixed(c % 100 === 0 ? 0 : 2).replace('.', ',') : '');

  const totalAnnualCents = provisions.reduce((s, p) => s + Math.max(0, safeInt(p.annual_cents, 0)), 0);
  const monthlyProvisionCents = Math.round(totalAnnualCents / 12);
  const totalSavedProvCents = provisions.reduce((s, p) => s + Math.max(0, safeInt(p.saved_cents, 0)), 0);

  const inTitle = h('input', { type: 'text', class: 'input', maxlength: '100', placeholder: trText('Ej. Patente anual / Matrícula / Seguro anual / Vacaciones', 'e.g. Annual Tax / Tuition / Insurance / Vacation') });
  const inAnnual = h('input', { type: 'text', class: 'input mono', placeholder: trText('Monto anual ($)', 'Annual amount ($)') });
  const inSaved = h('input', { type: 'text', class: 'input mono', placeholder: trText('Ya reservado ($)', 'Already saved ($)') });
  const selMonth = h(
    'select',
    { class: 'select' },
    ...MONTH_NAMES_ES.map((m, idx) => h('option', { value: String(idx + 1), selected: idx === 11 }, `${idx + 1} · ${m}`))
  );

  // Planificación de Aguinaldo (SAC)
  const inBestSalary = h('input', {
    type: 'text',
    class: 'input mono',
    value: centsToStr(bestSalaryCents),
    placeholder: trText('Mejor sueldo semestre ($)', 'Best semester salary ($)'),
  });
  const sacPctProvision = h('input', { type: 'number', class: 'input mono', min: '0', max: '100', value: String(safeInt(sac.pct_provisions, 30)), style: { width: '68px' } });
  const sacPctDebt = h('input', { type: 'number', class: 'input mono', min: '0', max: '100', value: String(safeInt(sac.pct_debts, 30)), style: { width: '68px' } });
  const sacPctGoals = h('input', { type: 'number', class: 'input mono', min: '0', max: '100', value: String(safeInt(sac.pct_goals, 40)), style: { width: '68px' } });
  const sacSummaryEl = h('div', { class: 'mini-calc-preview active mono' }, '');

  const syncSac = () => {
    const best = parseCents(inBestSalary.value);
    const halfSac = Math.round(best * 0.5);
    const p1 = Math.max(0, safeInt(sacPctProvision.value, 0));
    const p2 = Math.max(0, safeInt(sacPctDebt.value, 0));
    const p3 = Math.max(0, safeInt(sacPctGoals.value, 0));
    const remPct = Math.max(0, 100 - p1 - p2 - p3);
    sacSummaryEl.textContent = trText(
      `Medio Aguinaldo estimado (Jun/Dic): ${formatMoney(halfSac)} → Provisiones ${formatMoney(Math.round(halfSac * p1 / 100))} · Deudas ${formatMoney(Math.round(halfSac * p2 / 100))} · Metas ${formatMoney(Math.round(halfSac * p3 / 100))}${remPct > 0 ? ` · Libre ${formatMoney(Math.round(halfSac * remPct / 100))}` : ''}`,
      `Estimated SAC (Jun/Dec): ${formatMoney(halfSac)} → Provisions ${formatMoney(Math.round(halfSac * p1 / 100))} · Debts ${formatMoney(Math.round(halfSac * p2 / 100))} · Goals ${formatMoney(Math.round(halfSac * p3 / 100))}`
    );
  };
  [inBestSalary, sacPctProvision, sacPctDebt, sacPctGoals].forEach((el) => el.addEventListener('input', syncSac));
  syncSac();

  return h(
    'section',
    { class: 'visual-section-card', 'data-annual-provisions-sac': '1', style: { gap: '14px' } },
    h(
      'div',
      { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
        h('span', { style: { color: '#A78BFA', display: 'inline-flex' } }, financeIconSvg('calendar', 16)),
        h('h2', { style: { margin: '0', fontSize: '15px', fontWeight: '700' } }, trText('Provisión de Gastos Anuales (/12) y Planificador de Aguinaldo (SAC)', 'Annual Provisions (/12) & Bonus (SAC) Planner'))
      ),
      h('span', { class: 'tag cyan mono' }, `${trText('Reserva mensual sugerida', 'Monthly reserve')}: ${formatMoney(monthlyProvisionCents)}/mes`)
    ),
    h(
      'div',
      { class: 'fin-modern-form' },
      h(
        'div',
        { class: 'fin-form-grid' },
        h('label', { class: 'inspector-field', style: { gridColumn: 'span 2' } }, h('span', { class: 'inspector-label' }, trText('Gasto anual / estacional', 'Annual / seasonal expense')), inTitle),
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Monto anual estimado ($)', 'Estimated annual ($)')), inAnnual),
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Ya reservado ($)', 'Saved so far ($)')), inSaved),
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Mes de pago', 'Due month')), selMonth)
      ),
      h(
        'div',
        { class: 'fin-form-footer' },
        h('span', { class: 'sub-hint mono' }, `${trText('Total anual:', 'Annual total:')} ${formatMoney(totalAnnualCents)} · ${trText('Reservado:', 'Saved:')} ${formatMoney(totalSavedProvCents)}`),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-primary btn-sm',
            onClick: async () => {
              const title = inTitle.value.trim();
              const annualC = parseCents(inAnnual.value);
              const savedC = parseCents(inSaved.value);
              if (!title || annualC <= 0) {
                showToast(trText('Completá el nombre y monto anual mayor a 0.', 'Enter title and annual amount > 0.'), 'error');
                return;
              }
              const next = [
                ...provisions,
                {
                  id: `prov-${Date.now().toString(36)}`,
                  title,
                  annual_cents: annualC,
                  saved_cents: savedC,
                  due_month: safeInt(selMonth.value, 12),
                  category: 'anual',
                  notes: '',
                },
              ];
              await dispatchAction('treasury.config', { annual_provisions: next });
              showToast(trText(`Provisión "${title}" agregada (${formatMoney(Math.round(annualC / 12))}/mes).`, `Provision "${title}" added.`), 'success');
            },
          },
          financeIconSvg('plus', 13),
          trText('Agregar provisión /12', 'Add /12 provision')
        )
      )
    ),
    provisions.length > 0
      ? h(
          'div',
          { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: '8px' } },
          ...provisions.map((p) => {
            const perMonth = Math.round(safeInt(p.annual_cents, 0) / 12);
            const pct = safeInt(p.annual_cents, 0) > 0 ? Math.min(100, Math.round((safeInt(p.saved_cents, 0) / safeInt(p.annual_cents, 1)) * 100)) : 0;
            return h(
              'div',
              {
                style: {
                  padding: '9px 11px',
                  borderRadius: '10px',
                  background: 'var(--bg-inset)',
                  border: '1px solid var(--border-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '5px',
                },
              },
              h(
                'div',
                { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' } },
                h('strong', { style: { fontSize: '12.5px' } }, p.title),
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'btn btn-ghost btn-icon btn-xs',
                    onClick: async () => {
                      await dispatchAction('treasury.config', { annual_provisions: provisions.filter((x) => x.id !== p.id) });
                    },
                  },
                  financeIconSvg('trash', 12)
                )
              ),
              h('div', { class: 'sub-hint mono', style: { fontSize: '11px' } }, `${formatMoney(perMonth)}/mes · ${trText('Anual', 'Annual')}: ${formatMoney(p.annual_cents)} · ${MONTH_NAMES_ES[Math.max(0, safeInt(p.due_month, 12) - 1)]}`),
              h('div', { class: 'fin-bento-thin-track' }, h('div', { class: 'fin-bento-thin-fill', style: { width: `${Math.max(4, pct)}%`, background: '#A78BFA' } })),
              h(
                'div',
                { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' } },
                h('span', { class: 'sub-hint mono', style: { fontSize: '10.5px' } }, `${trText('Reservado', 'Saved')}: ${formatMoney(p.saved_cents)} (${pct}%)`),
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'btn btn-soft btn-xs',
                    onClick: async () => {
                      const next = provisions.map((x) =>
                        x.id === p.id ? { ...x, saved_cents: Math.min(safeInt(x.annual_cents, 0), safeInt(x.saved_cents, 0) + perMonth) } : x
                      );
                      await dispatchAction('treasury.config', { annual_provisions: next });
                    },
                  },
                  `+${trText('Mes', 'Mo')}`
                )
              )
            );
          })
        )
      : null,
    h(
      'div',
      { style: { padding: '10px 12px', borderRadius: '10px', background: 'rgba(167, 139, 250, 0.08)', border: '1px solid rgba(167, 139, 250, 0.25)', display: 'flex', flexDirection: 'column', gap: '8px' } },
      h('strong', { style: { fontSize: '13px', color: '#C4B5FD' } }, trText('Planificación de Aguinaldo (SAC · sin distorsionar tu mes común)', 'Bonus / SAC Planning (keeps regular month clean)')),
      h(
        'div',
        { style: { display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'end' } },
        h('label', { class: 'inspector-field', style: { minWidth: '175px' } }, h('span', { class: 'inspector-label' }, trText('Mejor remuneración ($)', 'Best salary ($)')), inBestSalary),
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('% Provisiones', '% Provisions')), sacPctProvision),
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('% Deudas/Cuotas', '% Debts')), sacPctDebt),
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('% Metas Ahorro', '% Goals')), sacPctGoals),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-soft btn-sm',
            onClick: async () => {
              await dispatchAction('treasury.config', {
                sac_planning: {
                  best_salary_cents: parseCents(inBestSalary.value),
                  pct_provisions: safeInt(sacPctProvision.value, 30),
                  pct_debts: safeInt(sacPctDebt.value, 30),
                  pct_goals: safeInt(sacPctGoals.value, 40),
                },
              });
              showToast(trText('Planificación de Aguinaldo (SAC) guardada.', 'SAC plan saved.'), 'success');
            },
          },
          trText('Guardar SAC', 'Save SAC')
        )
      ),
      sacSummaryEl
    )
  );
}

/**
 * Cruce Sueldo Neto vs. Inflación (en la pestaña Inflación):
 * Toma la serie real de `treasury.payslip_history` (y fallback a ingresos laborales clasificados por mes)
 * y la cruza con la serie IPC de la API.
 */
export function buildSalaryVsInflationCard({
  tr,
  rawHistory = [],
  formatMoney = (c) => formatCents(c),
  onOpenPayslip = null,
} = {}) {
  const ph = tr?.payslip_history && typeof tr.payslip_history === 'object' ? tr.payslip_history : {};
  const salaryByYm = new Map();

  // 1) Ingresos laborales de transacciones como base histórica
  for (const tx of Array.isArray(tr?.transactions) ? tr.transactions : []) {
    if (!tx || tx.deleted_at || tx.kind !== 'income') continue;
    const cls = resolveTxIncomeClass(tx, tr);
    if (cls !== 'fixed_salary') continue;
    const ym = String(tx.date || '').slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(ym)) continue;
    salaryByYm.set(ym, (salaryByYm.get(ym) || 0) + safeInt(tx.amount_cents, 0));
  }
  // 2) Historial explícito de recibos de sueldo prevalece por mes
  for (const [ym, entry] of Object.entries(ph)) {
    if (/^\d{4}-\d{2}$/.test(ym) && safeInt(entry?.net_cents, 0) > 0) {
      salaryByYm.set(ym, safeInt(entry.net_cents, 0));
    }
  }

  const salaryPoints = [...salaryByYm.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(-12)
    .map(([ym, net_cents]) => ({ ym, net_cents }));

  // Mapear IPC por YYYY-MM
  const cpiByYm = new Map();
  for (const pt of Array.isArray(rawHistory) ? rawHistory : []) {
    const ym = String(pt?.fecha || '').slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(ym)) cpiByYm.set(ym, safeNum(pt.valor, 0));
  }

  if (salaryPoints.length === 0) {
    return h(
      'section',
      { class: 'visual-section-card', 'data-salary-vs-inflation': '1', style: { gap: '10px' } },
      h(
        'div',
        { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
        h('strong', { style: { fontSize: '14.5px' } }, trText('Cruce Sueldo Neto vs. Inflación (Poder Adquisitivo)', 'Net Salary vs. Inflation Cross-Check')),
        typeof onOpenPayslip === 'function'
          ? h('button', { type: 'button', class: 'btn btn-primary btn-xs', onClick: onOpenPayslip }, financeIconSvg('receipt', 12), trText('Cargar Recibo de Sueldo', 'Add Payslip'))
          : null
      ),
      h('span', { class: 'sub-hint' }, trText('Cargá tu Recibo de Sueldo o registrá un ingreso de tipo "Sueldo / Ingreso Fijo" para comparar automáticamente tu salario neto contra el IPC mensual.', 'Log a Payslip or Fixed Salary income to track your real purchasing power against CPI.'))
    );
  }

  const first = salaryPoints[0];
  const latest = salaryPoints[salaryPoints.length - 1];
  const salaryGrowthPct = first.net_cents > 0 ? ((latest.net_cents - first.net_cents) / first.net_cents) * 100 : 0;

  // Inflación compuesta entre el primer mes de sueldo y el último (todos los meses del rango)
  let cpiFactor = 1;
  let monthsCounted = 0;
  if (salaryPoints.length >= 2) {
    const [fy, fm] = String(first.ym).split('-').map(Number);
    const [ly, lm] = String(latest.ym).split('-').map(Number);
    if (fy && fm && ly && lm) {
      let curY = fy;
      let curM = fm + 1;
      let guard = 0;
      while ((curY < ly || (curY === ly && curM <= lm)) && guard < 120) {
        if (curM > 12) {
          curM = 1;
          curY += 1;
        }
        const ymKey = `${curY}-${String(curM).padStart(2, '0')}`;
        const mPct = cpiByYm.get(ymKey);
        if (Number.isFinite(mPct)) {
          cpiFactor *= 1 + mPct / 100;
          monthsCounted += 1;
        }
        curM += 1;
        guard += 1;
      }
    }
  }
  const cumCpiPct = (cpiFactor - 1) * 100;
  const neededSalaryCents = Math.round(first.net_cents * cpiFactor);
  const gapCents = latest.net_cents - neededSalaryCents;
  const realDiffPct = cpiFactor > 0 ? (((1 + salaryGrowthPct / 100) / cpiFactor) - 1) * 100 : 0;

  // Mini gráfico comparativo SVG (Base 100: Sueldo Neto vs IPC)
  const W = 420;
  const H = 128;
  let accCpi = 100;
  const indexed = salaryPoints.map((pt, idx) => {
    if (idx > 0) {
      const mp = cpiByYm.get(pt.ym);
      if (Number.isFinite(mp)) {
        accCpi *= 1 + mp / 100;
      }
    }
    const salIdx = first.net_cents > 0 ? (pt.net_cents / first.net_cents) * 100 : 100;
    return { ym: pt.ym, salIdx, cpiIdx: accCpi };
  });
  const minY = Math.min(95, ...indexed.map((x) => Math.min(x.salIdx, x.cpiIdx)));
  const maxY = Math.max(105, ...indexed.map((x) => Math.max(x.salIdx, x.cpiIdx)));
  const spanY = Math.max(5, maxY - minY);
  const px = (i) => 26 + (indexed.length > 1 ? (i / (indexed.length - 1)) * (W - 44) : (W - 44) / 2);
  const py = (v) => 104 - ((v - minY) / spanY) * 84;
  const salLine = indexed.map((p, i) => `${px(i).toFixed(1)},${py(p.salIdx).toFixed(1)}`).join(' ');
  const cpiLine = indexed.map((p, i) => `${px(i).toFixed(1)},${py(p.cpiIdx).toFixed(1)}`).join(' ');

  return h(
    'section',
    { class: 'visual-section-card', 'data-salary-vs-inflation': '1', style: { gap: '12px' } },
    h(
      'div',
      { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '7px' } },
        h('span', { style: { color: realDiffPct >= 0 ? '#34D399' : '#FB7185', display: 'inline-flex' } }, financeIconSvg('trending', 15)),
        h('strong', { style: { fontSize: '14.5px' } }, trText('Cruce Sueldo Neto vs. Inflación (Poder Adquisitivo Real)', 'Net Salary vs. Inflation (Real Purchasing Power)'))
      ),
      h(
        'span',
        { class: `tag mono ${realDiffPct >= 0 ? 'green' : 'red'}` },
        `${realDiffPct >= 0 ? '+' : ''}${realDiffPct.toFixed(1)}% ${trText('real', 'real')}`
      )
    ),
    h(
      'div',
      { class: 'fin-kpi-strip' },
      h('div', { class: 'fin-kpi-card' }, h('span', { class: 'sub-hint' }, `${trText('Sueldo Neto Actual', 'Current Net Salary')} (${latest.ym})`), h('strong', { class: 'mono', style: { color: '#38BDF8', fontSize: '16px' } }, formatMoney(latest.net_cents))),
      h('div', { class: 'fin-kpi-card' }, h('span', { class: 'sub-hint' }, `${trText('Para empatar IPC', 'To match CPI')} (${monthsCounted}m)`), h('strong', { class: 'mono', style: { color: '#FBBF24', fontSize: '16px' } }, formatMoney(neededSalaryCents))),
      h(
        'div',
        { class: 'fin-kpi-card' },
        h('span', { class: 'sub-hint' }, gapCents >= 0 ? trText('Ganancia real', 'Real gain') : trText('Brecha perdida', 'Lost gap')),
        h('strong', { class: 'mono', style: { color: gapCents >= 0 ? '#34D399' : '#F87171', fontSize: '16px' } }, `${gapCents >= 0 ? '+' : ''}${formatMoney(gapCents)}`)
      )
    ),
    indexed.length >= 2
      ? svg(
          'svg',
          { viewBox: `0 0 ${W} ${H}`, width: '100%', height: String(H), style: 'display:block;' },
          svg('polyline', { points: cpiLine, fill: 'none', stroke: '#FB923C', 'stroke-width': '2.2', 'stroke-dasharray': '5 3' }),
          svg('polyline', { points: salLine, fill: 'none', stroke: '#34D399', 'stroke-width': '2.6', 'stroke-linecap': 'round' }),
          ...indexed.map((p, i) =>
            svg('g', null,
              svg('circle', { cx: px(i).toFixed(1), cy: py(p.salIdx).toFixed(1), r: '3.2', fill: '#34D399' }),
              svg('text', { x: px(i).toFixed(1), y: '122', 'text-anchor': 'middle', fill: 'var(--text-muted)', 'font-size': '9' }, p.ym.slice(2))
            )
          )
        )
      : null,
    h(
      'div',
      { class: 'sub-hint', style: { display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', fontSize: '11.5px' } },
      h('span', null, `${trText('Evolución sueldo:', 'Salary change:')} ${salaryGrowthPct >= 0 ? '+' : ''}${salaryGrowthPct.toFixed(1)}% · ${trText('IPC acumulado:', 'Cumul. CPI:')} +${cumCpiPct.toFixed(1)}%`),
      typeof onOpenPayslip === 'function'
        ? h('button', { type: 'button', class: 'btn btn-ghost btn-xs', onClick: onOpenPayslip }, trText('Cargar recibo nuevo', 'Log new payslip'))
        : null
    )
  );
}
