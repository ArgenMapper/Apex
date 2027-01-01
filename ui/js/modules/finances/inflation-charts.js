/**
 * AEGIS — Submódulo de Finanzas: Gráficos de Presupuesto vs Inflación y Evolución Sectorial INDEC
 */

import { h } from '../../dom.js';
import { isReducedAnim } from '../../state.js';
import { financeIconSvg, safeInt, safeNum, scheduleChartAnim, trText } from './icons.js';
import { getActiveChartTheme } from './chart-themes.js';
import { buildEChartLineArea } from './echarts-bridge.js';
import { buildHelpQBtn } from './explain.js';
import { todayIsoDate } from './calendar-math.js';

/**
 * Tarjeta analítica: cómo ha avanzado el presupuesto configurado frente a la inflación acumulada.
 */
export function buildBudgetVsInflationCard({
  tr,
  formatMoney,
  cumFactor = 1,
  cumMonths = 12,
  latestPct = 0,
  onAdjustBudgets = null,
  onConfigureBudgets = null,
} = {}) {
  const ct = getActiveChartTheme();
  const reduced = isReducedAnim();
  const anchorYm = todayIsoDate().slice(0, 7);
  const allTx = Array.isArray(tr?.transactions) ? tr.transactions : [];
  const globalCap = Math.max(0, safeInt(tr?.monthly_budget_cents, 0));
  const catBudgets = tr?.category_budgets && typeof tr.category_budgets === 'object' ? tr.category_budgets : {};

  let monthSpentCents = 0;
  const spentByCat = {};
  for (const tx of allTx) {
    if (tx.deleted_at || tx.kind !== 'expense') continue;
    if (!String(tx.date || '').startsWith(anchorYm)) continue;
    const amt = Math.max(0, safeInt(tx.amount_cents, 0));
    monthSpentCents += amt;
    const key = tx.category || 'general';
    spentByCat[key] = (spentByCat[key] || 0) + amt;
  }

  const budgetedCats = Object.entries(catBudgets)
    .filter(([, cap]) => safeInt(cap, 0) > 0)
    .map(([catId, capCents]) => {
      const cap = safeInt(capCents, 0);
      const spent = spentByCat[catId] || 0;
      const adjustedCap = Math.round(cap * cumFactor);
      const realValueToday = Math.round(cap / Math.max(0.01, cumFactor));
      const catMeta = Array.isArray(tr?.categories) ? tr.categories.find((c) => c.id === catId) : null;
      return {
        catId,
        label: catMeta?.name || catId,
        color: catMeta?.color || ct.primary,
        cap,
        spent,
        adjustedCap,
        realValueToday,
        usedPct: cap > 0 ? Math.round((spent / cap) * 100) : 0,
      };
    })
    .sort((a, b) => b.cap - a.cap);

  const sumCatCaps = budgetedCats.reduce((s, c) => s + c.cap, 0);
  const refCapCents = globalCap > 0 ? globalCap : sumCatCaps;
  const cumPct = ((cumFactor - 1) * 100).toFixed(1);
  const indexedCapCents = Math.round(refCapCents * cumFactor);
  const realPurchasingCents = refCapCents > 0 ? Math.round(refCapCents / Math.max(0.01, cumFactor)) : 0;
  const erosionCents = Math.max(0, indexedCapCents - refCapCents);
  const pacePct = refCapCents > 0 ? Math.round((monthSpentCents / refCapCents) * 100) : 0;

  const progressFill = h('div', {
    class: 'bi-insight-bar-fill',
    style: {
      '--bi-accent': pacePct > 100 ? ct.expense : pacePct > 80 ? ct.warning : ct.income,
      width: reduced ? `${Math.min(100, pacePct)}%` : '0%',
    },
  });
  const realPowerFill = h('div', {
    class: 'bi-insight-bar-fill',
    style: {
      '--bi-accent': ct.secondary,
      width: reduced ? `${refCapCents > 0 ? Math.max(8, Math.round((realPurchasingCents / refCapCents) * 100)) : 0}%` : '0%',
    },
  });
  if (!reduced) {
    scheduleChartAnim(() => {
      progressFill.style.width = `${Math.min(100, pacePct)}%`;
      realPowerFill.style.width = `${refCapCents > 0 ? Math.max(8, Math.round((realPurchasingCents / refCapCents) * 100)) : 0}%`;
    });
  }

  return h(
    'section',
    {
      class: 'card fin-chart-card',
      'data-budget-vs-inflation': '1',
      style: { padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: '12px' },
    },
    h(
      'div',
      { class: 'fin-chart-head', style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' } },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
        h('span', { style: { color: '#FB923C', display: 'inline-flex' } }, financeIconSvg('target', 16)),
        h('strong', { style: { fontSize: '14px', color: 'var(--text-primary)' } }, trText('Avance de tu Presupuesto vs. Inflación', 'Budget Progress vs. Inflation')),
        buildHelpQBtn({
          title: trText('¿Cómo afecta la inflación a tu presupuesto?', 'How does inflation affect your budget?'),
          explanation: trText(
            'Si fijaste un tope mensual hace varios meses y no lo actualizás, los precios suben pero tu tope nominal queda igual: en poder adquisitivo real tu presupuesto se achicó.',
            'If a monthly cap stays static while prices rise, its real purchasing power shrinks even if the nominal figure is unchanged.'
          ),
          formula: trText(
            `Inflación acumulada del horizonte (${cumMonths}m): +${cumPct}% · Tope ajustado = Tope actual × (1 + ${cumPct}%).`,
            `Cumulative horizon inflation (${cumMonths}m): +${cumPct}% · Indexed cap = Current cap × (1 + ${cumPct}%).`
          ),
        })
      ),
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
        h('span', { class: 'tag tag-amber', style: { fontSize: '11px' } }, `${cumMonths}m: +${cumPct}%`),
        h('span', { class: 'tag', style: { fontSize: '11px' } }, trText(`Último mes: +${safeNum(latestPct, 0).toFixed(1)}%`, `Last mo: +${safeNum(latestPct, 0).toFixed(1)}%`))
      )
    ),
    refCapCents <= 0
      ? h(
          'div',
          { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap', padding: '12px', borderRadius: '10px', background: 'var(--bg-inset)' } },
          h(
            'span',
            { style: { fontSize: '12.5px', color: 'var(--text-secondary)' } },
            trText('Todavía no configuraste un tope de presupuesto mensual. Definí uno para compararlo en tiempo real contra el IPC.', 'You have no monthly budget cap set yet. Configure one to track real purchasing power against CPI.')
          ),
          typeof onConfigureBudgets === 'function'
            ? h('button', { type: 'button', class: 'btn btn-primary btn-sm', onClick: onConfigureBudgets }, trText('Configurar presupuesto', 'Configure budget'))
            : null
        )
      : h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
          h(
            'div',
            { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '10px' } },
            h(
              'div',
              { class: 'compound-kpi-pill' },
              h('span', { class: 'compound-kpi-lbl' }, trText('Tope actual configurado', 'Current budget cap')),
              h('strong', { class: 'compound-kpi-val mono' }, formatMoney(refCapCents)),
              h('span', { style: { fontSize: '11px', color: 'var(--text-muted)' } }, trText(`Gastado este mes: ${formatMoney(monthSpentCents)} (${pacePct}%)`, `Spent this month: ${formatMoney(monthSpentCents)} (${pacePct}%)`))
            ),
            h(
              'div',
              { class: 'compound-kpi-lbl' in {} ? 'compound-kpi-pill' : 'compound-kpi-pill' },
              h('span', { class: 'compound-kpi-lbl' }, trText('Poder adquisitivo real hoy', 'Real purchasing power today')),
              h('strong', { class: 'compound-kpi-val mono', style: { color: '#FB923C' } }, formatMoney(realPurchasingCents)),
              h('span', { style: { fontSize: '11px', color: 'var(--text-muted)' } }, trText(`Equivalente real tras ${cumMonths}m de inflación`, `Real value after ${cumMonths}m inflation`))
            ),
            h(
              'div',
              { class: 'compound-kpi-pill' },
              h('span', { class: 'compound-kpi-lbl' }, trText('Tope actualizado por IPC', 'CPI-indexed budget cap')),
              h('strong', { class: 'compound-kpi-val mono', style: { color: '#34D399' } }, formatMoney(indexedCapCents)),
              h('span', { style: { fontSize: '11px', color: '#34D399' } }, trText(`+${formatMoney(erosionCents)} para sostener poder real`, `+${formatMoney(erosionCents)} to keep real power`))
            )
          ),
          h(
            'div',
            { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' } },
            h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', gap: '5px', minWidth: '0' } },
              h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', fontSize: '11.5px', color: 'var(--text-secondary)' } },
                h('span', { style: { minWidth: '0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, trText('Uso presupuesto (mes)', 'Current month budget')),
                h('strong', { class: 'mono', style: { flexShrink: '0' } }, `${pacePct}%`)
              ),
              h('div', { class: 'bi-insight-bar' }, progressFill)
            ),
            h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', gap: '5px', minWidth: '0' } },
              h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', fontSize: '11.5px', color: 'var(--text-secondary)' } },
                h('span', { style: { minWidth: '0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, trText('Poder real retenido', 'Retained purchasing power')),
                h('strong', { class: 'mono', style: { flexShrink: '0' } }, `${Math.round((realPurchasingCents / Math.max(1, refCapCents)) * 100)}%`)
              ),
              h('div', { class: 'bi-insight-bar' }, realPowerFill)
            )
          ),
          budgetedCats.length > 0
            ? h(
                'div',
                { style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
                h('span', { style: { fontSize: '11.5px', fontWeight: '700', color: 'var(--text-muted)' } }, trText('Topes por categoría vs gasto del mes y ajuste IPC:', 'Category caps vs monthly spending & CPI adjustment:')),
                h(
                  'div',
                  { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '8px' } },
                  ...budgetedCats.slice(0, 6).map((c) =>
                    h(
                      'div',
                      { style: { padding: '8px 10px', borderRadius: '8px', background: 'var(--bg-inset)', border: '1px solid var(--border-hairline)', display: 'flex', flexDirection: 'column', gap: '4px' } },
                      h('div', { style: { display: 'flex', justifyContent: 'space-between', gap: '6px', fontSize: '12px' } },
                        h('strong', { style: { color: 'var(--text-primary)' } }, c.label),
                        h('span', { class: 'mono', style: { color: c.usedPct > 100 ? '#F87171' : 'var(--text-secondary)' } }, `${c.usedPct}%`)
                      ),
                      h('div', { style: { display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: 'var(--text-muted)' } },
                        h('span', null, `${formatMoney(c.spent)} / ${formatMoney(c.cap)}`),
                        h('span', { style: { color: '#34D399' } }, `→ ${formatMoney(c.adjustedCap)}`)
                      )
                    )
                  )
                )
              )
            : null,
          typeof onAdjustBudgets === 'function'
            ? h(
                'div',
                { style: { display: 'flex', justifyContent: 'flex-end', gap: '8px', flexWrap: 'wrap' } },
                h(
                  'button',
                  { type: 'button', class: 'btn btn-primary btn-sm', onClick: onAdjustBudgets },
                  financeIconSvg('percent', 13),
                  trText('Aplicar ajuste por inflación a Presupuestos', 'Apply inflation adjustment to Budgets')
                )
              )
            : null
        )
  );
}

/**
 * Gráfico interactivo de evolución mensual del IPC por sector (INDEC) comparado con Nivel General.
 */
export function buildSectorEvolutionChartCard({
  sectors = [],
  rawHistory = [],
  activeSectorId = 'alimentos',
  onSelectSector = null,
} = {}) {
  const ct = getActiveChartTheme();
  const sectorColor = ct.isColorTheme ? ct.warning : '#FB923C';
  const refColor = ct.isColorTheme ? ct.primary : '#38BDF8';
  const reduced = isReducedAnim();
  const safeSectors = Array.isArray(sectors) ? sectors : [];
  const generalSector = safeSectors.find((s) => s.id === 'general') || safeSectors[0];
  const nonGeneral = safeSectors.filter((s) => s.id !== 'general');
  let selected = safeSectors.find((s) => s.id === activeSectorId) || nonGeneral[0] || generalSector;
  if (!selected) {
    selected = { id: 'general', label: 'IPC General', series: rawHistory || [] };
  }

  const secSeries = Array.isArray(selected.series) && selected.series.length > 0 ? selected.series : rawHistory;
  const genSeries = Array.isArray(generalSector?.series) && generalSector.series.length > 0 ? generalSector.series : rawHistory;
  const maxLen = Math.max(secSeries.length, genSeries.length);
  const windowPts = Math.min(24, Math.max(2, maxLen));
  const secSlice = secSeries.slice(-windowPts);
  const genByYm = new Map();
  for (const gpt of genSeries) {
    const gym = String(gpt?.fecha || '').slice(0, 7);
    if (gym) genByYm.set(gym, gpt);
  }
  const genSlice = secSlice.map((pt, idx) => {
    const ym = String(pt?.fecha || '').slice(0, 7);
    return (ym && genByYm.get(ym)) || genSeries[Math.max(0, genSeries.length - secSlice.length + idx)] || { fecha: pt?.fecha, valor: null };
  });

  const labels = secSlice.map((pt, idx) => {
    const ym = String(pt.fecha || '').slice(0, 7);
    return ym.length >= 7 ? `${ym.slice(5, 7)}/${ym.slice(2, 4)}` : String(idx + 1);
  });
  const secSeriesData = secSlice.map((p) => Number(safeNum(p.valor, 0).toFixed(2)));
  const genSeriesData = genSlice.map((p) => Number(safeNum(p.valor, 0).toFixed(2)));

  let secCum = 1;
  secSlice.forEach((p) => {
    secCum *= 1 + safeNum(p.valor, 0) / 100;
  });

  const sectorChartCanvas = buildEChartLineArea({
    labels,
    series: [
      { name: selected.label, color: sectorColor, width: 2.8, data: secSeriesData },
      ...(selected.id !== 'general' && genSeriesData.length > 0
        ? [{ name: trText('IPC Nivel General', 'Headline CPI'), color: refColor, dashed: true, area: false, width: 2.0, data: genSeriesData }]
        : []),
    ],
    height: 230,
    valueFormatter: (v) => `+${Number(v || 0).toFixed(2)}%`,
    axisFormatter: (v) => `${Number(v || 0).toFixed(1)}%`,
    ariaLabel: trText('Evolución mensual del IPC por sector INDEC', 'Monthly INDEC sector CPI evolution'),
    theme: ct,
  });

  return h(
    'section',
    {
      class: 'card fin-chart-card',
      'data-inflation-sector-chart': '1',
      'data-chart-theme-style': ct.style,
      style: { padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: '12px' },
    },
    h(
      'div',
      { class: 'fin-chart-head', style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' } },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
        h('span', { style: { color: sectorColor, display: 'inline-flex' } }, financeIconSvg('trending-up', 16)),
        h('strong', { style: { fontSize: '14px', color: 'var(--text-primary)' } }, trText('Evolución Mensual del IPC por Sector (INDEC)', 'Monthly CPI Evolution by INDEC Sector')),
        buildHelpQBtn({
          title: trText('¿Por qué mirar la evolución mensual por rubro?', 'Why track monthly CPI evolution by sector?'),
          explanation: trText(
            'Cada rubro (Alimentos, Vivienda/Servicios, Transporte, Salud, Educación) evoluciona distinto al IPC General. Comparar su curva mensual te ayuda a ajustar mejor tus categorías de presupuesto.',
            'Each sector evolves differently from headline CPI. Tracking its monthly curve lets you index specific budget categories accurately.'
          ),
          formula: trText(
            'Línea continua: sector elegido · Línea punteada: IPC Nivel General INDEC.',
            'Solid line: selected sector · Dashed line: INDEC Headline CPI.'
          ),
        })
      ),
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
        h('span', { class: 'tag tag-amber', style: { fontSize: '11px' } }, `${selected.label}: +${((secCum - 1) * 100).toFixed(1)}% (${secSlice.length}m)`),
        selected.interannual_pct != null
          ? h('span', { class: 'tag', style: { fontSize: '11px' } }, `12m: +${safeNum(selected.interannual_pct, 0).toFixed(1)}%`)
          : null
      )
    ),
    h(
      'div',
      { style: { display: 'flex', flexWrap: 'wrap', gap: '6px' } },
      ...safeSectors.map((sec) => {
        const active = sec.id === selected.id;
        return h(
          'button',
          {
            type: 'button',
            class: `fin-cat-pill${active ? ' active' : ''}`,
            'data-sector-chart-btn': sec.id,
            style: {
              padding: '4px 10px',
              fontSize: '11.5px',
              borderRadius: '999px',
              border: active ? `1px solid ${sectorColor}` : '1px solid var(--border-hairline)',
              background: active ? `${sectorColor}29` : 'var(--bg-inset)',
              color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
              cursor: 'pointer',
            },
            onClick: () => {
              if (typeof onSelectSector === 'function') onSelectSector(sec.id);
            },
          },
          `${sec.label.split(',')[0]} (${safeNum(sec.latest_pct, 0).toFixed(1)}%)`
        );
      })
    ),
    sectorChartCanvas,
    h(
      'div',
      { class: 'fin-chart-legend', style: { display: 'flex', gap: '14px', fontSize: '11.5px', color: 'var(--text-secondary)', flexWrap: 'wrap' } },
      h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } }, h('span', { style: { width: '12px', height: '3px', borderRadius: '2px', background: sectorColor } }), selected.label),
      selected.id !== 'general'
        ? h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } }, h('span', { style: { width: '12px', borderTop: `2px dashed ${refColor}` } }), trText('IPC Nivel General (referencia)', 'Headline CPI (reference)'))
        : null
    )
  );
}

/**
 * Calcula la serie mensual de "Mi IPC Personal Real" a partir del historial de precios
 * unitarios (`price_history`) registrado en los ítems de Despensa y Stock, comparándolo
 * mes a mes contra el IPC oficial cargado.
 */
export function computePersonalIpcSeries(stockItems = [], rawHistory = []) {
  const items = Array.isArray(stockItems) ? stockItems : [];
  // Agrupar variaciones % mes-a-mes por período YYYY-MM
  const monthChanges = new Map(); // ym -> [pctChange, ...]
  let trackedItems = 0;

  for (const it of items) {
    const ph = Array.isArray(it?.price_history) ? it.price_history : [];
    if (ph.length < 2) continue;
    // Promedio de precio unitario por mes para este ítem
    const byYm = new Map();
    for (const pt of ph) {
      const ym = String(pt?.date || '').slice(0, 7);
      const price = safeNum(pt?.unit_price, 0);
      if (!/^\d{4}-\d{2}$/.test(ym) || price <= 0) continue;
      const arr = byYm.get(ym) || [];
      arr.push(price);
      byYm.set(ym, arr);
    }
    const sortedYms = [...byYm.keys()].sort();
    if (sortedYms.length < 2) continue;
    trackedItems += 1;
    for (let i = 1; i < sortedYms.length; i += 1) {
      const prevArr = byYm.get(sortedYms[i - 1]);
      const currArr = byYm.get(sortedYms[i]);
      const prevAvg = prevArr.reduce((s, v) => s + v, 0) / prevArr.length;
      const currAvg = currArr.reduce((s, v) => s + v, 0) / currArr.length;
      if (prevAvg > 0) {
        const [py, pm] = sortedYms[i - 1].split('-').map(Number);
        const [cy, cm] = sortedYms[i].split('-').map(Number);
        const monthGap = Math.max(1, (cy - py) * 12 + (cm - pm));
        const ratio = currAvg / prevAvg;
        const pct = monthGap > 1 ? (Math.pow(ratio, 1 / monthGap) - 1) * 100 : (ratio - 1) * 100;
        const bucket = monthChanges.get(sortedYms[i]) || [];
        bucket.push(pct);
        monthChanges.set(sortedYms[i], bucket);
      }
    }
  }

  const officialByYm = new Map();
  for (const row of Array.isArray(rawHistory) ? rawHistory : []) {
    const ym = String(row?.fecha || row?.ym || row?.date || '').slice(0, 7);
    const val = safeNum(row?.valor ?? row?.value, NaN);
    if (/^\d{4}-\d{2}$/.test(ym) && Number.isFinite(val)) {
      officialByYm.set(ym, val);
    }
  }

  const personalYms = [...monthChanges.keys()].sort().slice(-12);
  const points = personalYms.map((ym) => {
    const vals = monthChanges.get(ym) || [];
    const personalPct = vals.length ? Number((vals.reduce((s, v) => s + v, 0) / vals.length).toFixed(2)) : 0;
    const officialPct = officialByYm.has(ym) ? Number(officialByYm.get(ym).toFixed(2)) : null;
    return { ym, personalPct, officialPct, sampleCount: vals.length };
  });

  return { points, trackedItems };
}

/**
 * Gráfico ECharts "Mi IPC Personal Real" comparando la variación promedio real de tus
 * compras de Despensa (`price_history`) contra el IPC mensual oficial cargado.
 */
export function buildPersonalIpcChartCard({ tr, rawHistory = [] } = {}) {
  const ct = getActiveChartTheme();
  const items = Array.isArray(tr?.stock_inventory?.items) ? tr.stock_inventory.items : [];
  const { points, trackedItems } = computePersonalIpcSeries(items, rawHistory);
  const personalColor = ct.primary || '#7C5CFF';
  const officialColor = ct.warning || '#F59E0B';

  if (points.length === 0) {
    return h(
      'section',
      { class: 'visual-section-card', 'data-personal-ipc-card': '1', style: { gap: '10px' } },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' } },
        h('strong', { style: { fontSize: '14.5px', color: 'var(--text-primary)' } }, trText('Mi IPC Personal Real (vs. IPC Oficial)', 'My Real Personal CPI (vs. Official CPI)')),
        h('span', { class: 'tag', style: { fontSize: '11px' } }, trText('Sin 2 meses de historial aún', 'Needs 2+ months of price history'))
      ),
      h(
        'span',
        { class: 'apex-inline-hint' },
        trText(
          'Cada vez que confirmás una compra en Despensa → Lista de Compras o reponés un producto, Apex guarda (fecha, precio unitario). Al registrar compras de al menos 2 meses distintos, aquí verás tu inflación personal real comparada con el IPC oficial.',
          'Every time you confirm a purchase in Pantry → Shopping List or restock an item, Apex logs (date, unit price). Once 2+ months are logged, your real personal inflation vs official CPI appears here.'
        )
      )
    );
  }

  const latest = points[points.length - 1];
  const chartNode = buildEChartLineArea({
    labels: points.map((pt) => pt.ym.slice(2)),
    series: [
      {
        name: trText('Mi IPC Personal (%)', 'My Personal CPI (%)'),
        color: personalColor,
        area: true,
        data: points.map((pt) => pt.personalPct),
      },
      {
        name: trText('IPC Oficial (%)', 'Official CPI (%)'),
        color: officialColor,
        dashed: true,
        area: false,
        data: points.map((pt) => (pt.officialPct !== null ? pt.officialPct : null)),
      },
    ],
    height: 220,
    valueFormatter: (v) => (v === null || v === undefined ? '—' : `${Number(v).toFixed(1)}%`),
    axisFormatter: (v) => `${Number(v).toFixed(0)}%`,
    ariaLabel: trText('Comparativa Mi IPC Personal Real vs IPC Oficial', 'Real Personal CPI vs Official CPI'),
    theme: ct,
  });

  const deltaTxt =
    latest.officialPct !== null
      ? `${latest.personalPct - latest.officialPct >= 0 ? '+' : ''}${(latest.personalPct - latest.officialPct).toFixed(1)} pp`
      : null;

  return h(
    'section',
    { class: 'visual-section-card', 'data-personal-ipc-card': '1', style: { gap: '10px' } },
    h(
      'div',
      { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' } },
      h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: '2px' } },
        h('strong', { style: { fontSize: '14.5px', color: 'var(--text-primary)' } }, trText('Mi IPC Personal Real (vs. IPC Oficial)', 'My Real Personal CPI (vs. Official CPI)')),
        h('span', { class: 'apex-inline-hint', style: { marginTop: '0' } }, trText(`Calculado con historial de precios real de ${trackedItems} producto(s) de tu Despensa.`, `Computed from real price history of ${trackedItems} pantry item(s).`))
      ),
      h(
        'div',
        { style: { display: 'inline-flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
        h('span', { class: 'tag tag-cyan mono', style: { fontSize: '11px' } }, `${trText('Personal', 'Personal')} (${latest.ym}): ${latest.personalPct >= 0 ? '+' : ''}${latest.personalPct.toFixed(1)}%`),
        deltaTxt ? h('span', { class: 'tag tag-amber mono', style: { fontSize: '11px' } }, `${trText('Brecha', 'Gap')}: ${deltaTxt}`) : null
      )
    ),
    chartNode
  );
}
