/**
 * AEGIS — Submódulo de Finanzas: "Dólar" (Sub-vista 2 de Inflación y Dólar)
 *  - Cotizaciones en vivo de Argentina (Blue, MEP, Oficial, Tarjeta) consultadas vía core/bridge.py (sin CORS)
 *  - Brechas cambiarias (Blue vs Oficial, MEP vs Oficial)
 *  - Píldora inteligente: "¿Conviene pagar la tarjeta con MEP o en Pesos?" (MEP vs Dólar Tarjeta real de la API)
 *  - Gráfico ECharts animado: Evolución de Cotizaciones (Blue / MEP / Oficial)
 *  - Gráfico ECharts animado: Tu Sueldo Neto en USD mes a mes (cruzado contra cotización histórica de cada mes)
 */

import { clear, h } from '../../dom.js';
import { dispatchAction, formatCents } from '../../state.js';
import { buildHelpQBtn } from '../../components/help.js';
import { showToast } from '../../components/toast.js';
import { buildEChartBars, buildEChartLineArea } from './echarts-bridge.js';
import { getActiveChartTheme } from './chart-themes.js';
import { computeClassifiedMonthIncomes } from './income-rules.js';
import { financeIconSvg, safeInt, trText } from './icons.js';

let _dollarCache = {
  loaded: false,
  loading: false,
  online: false,
  source: '',
  updatedAt: '',
  quotes: {},
  monthlyHistory: [],
};

function fmtArs(val) {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return '—';
  return `$ ${n.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fmtUsd(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 'US$ 0';
  return `US$ ${n.toLocaleString('es-AR', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
}

export function buildDollarHub({
  tr,
  allTransactions = [],
  anchorYm = '',
  formatMoney = (c) => formatCents(c),
  onRefresh = null,
} = {}) {
  const host = h('div', {
    class: 'fin-dollar-hub',
    'data-dollar-hub': '1',
    style: { display: 'flex', flexDirection: 'column', gap: '16px' },
  });

  const renderContent = () => {
    clear(host);
    const ct = getActiveChartTheme();
    const quotes = _dollarCache.quotes || {};
    const cfgUsdFallback = Math.max(100, Number(tr?.usd_rate) || 1200);

    const qBlue = quotes.blue || { nombre: 'Dólar Blue', compra: null, venta: cfgUsdFallback };
    const qMep = quotes.mep || quotes.bolsa || { nombre: 'Dólar MEP', compra: null, venta: cfgUsdFallback };
    const qOficial = quotes.oficial || { nombre: 'Dólar Oficial', compra: null, venta: Math.round(cfgUsdFallback * 0.9) };
    // Leer Dólar Tarjeta directo de DolarApi; cálculo manual SOLO como fallback offline si no vino en API
    const qTarjeta =
      quotes.tarjeta && Number(quotes.tarjeta.venta) > 0
        ? quotes.tarjeta
        : {
            nombre: 'Dólar Tarjeta (Est.)',
            compra: null,
            venta: Number(qOficial.venta) > 0 ? Math.round(Number(qOficial.venta) * 1.3 * 100) / 100 : 0,
            isOfflineEstimate: true,
          };

    const vBlue = Number(qBlue.venta) || 0;
    const vMep = Number(qMep.venta) || 0;
    const vOficial = Number(qOficial.venta) || 0;
    const vTarjeta = Number(qTarjeta.venta) || 0;

    const brechaBlue = vOficial > 0 && vBlue > 0 ? (((vBlue - vOficial) / vOficial) * 100).toFixed(1) : null;
    const brechaMep = vOficial > 0 && vMep > 0 ? (((vMep - vOficial) / vOficial) * 100).toFixed(1) : null;

    const btnRefresh = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-soft btn-sm',
        'data-dollar-refresh-btn': '1',
        disabled: _dollarCache.loading,
        onClick: () => void loadDollars(true),
      },
      financeIconSvg('refresh', 13),
      _dollarCache.loading ? trText('Actualizando...', 'Refreshing...') : trText('Actualizar cotizaciones', 'Refresh quotes')
    );

    const topBar = h(
      'div',
      { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' } },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
        h('span', { class: 'tag', style: { fontSize: '11.5px' } }, _dollarCache.online ? `● ${_dollarCache.source}` : `○ ${_dollarCache.source || trText('Modo offline / caché', 'Offline / cache')}`),
        brechaBlue !== null ? h('span', { class: 'tag mono', style: { fontSize: '11.5px' } }, `${trText('Brecha Blue/Oficial:', 'Blue/Official spread:')} ${brechaBlue}%`) : null,
        brechaMep !== null ? h('span', { class: 'tag mono', style: { fontSize: '11.5px' } }, `${trText('Brecha MEP/Oficial:', 'MEP/Official spread:')} ${brechaMep}%`) : null
      ),
      btnRefresh
    );

    // ── 4 Tarjetas Bento de Cotizaciones ──
    const quoteSpecs = [
      { id: 'blue', title: 'Dólar Blue', q: qBlue, color: '#38BDF8', hint: trText('Mercado informal', 'Parallel market') },
      { id: 'mep', title: 'Dólar MEP (Bolsa)', q: qMep, color: '#34D399', hint: trText('Legal vía bonos / bancos', 'Legal via bonds / brokers') },
      { id: 'oficial', title: 'Dólar Oficial', q: qOficial, color: '#A78BFA', hint: trText('Referencia BCRA / Bancos', 'Official bank reference') },
      { id: 'tarjeta', title: 'Dólar Tarjeta', q: qTarjeta, color: '#FB7185', hint: qTarjeta.isOfflineEstimate ? trText('Estimado offline', 'Offline estimate') : trText('Consumos en USD en pesos', 'Card USD billed in ARS') },
    ];

    const quotesGrid = h(
      'div',
      { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '14px' } },
      ...quoteSpecs.map((spec) =>
        h(
          'article',
          { class: 'fin-bento-card', 'data-dollar-card': spec.id },
          h(
            'div',
            { class: 'fin-bento-head' },
            h('span', { class: 'fin-bento-title' }, spec.title),
            h('span', { style: { width: '9px', height: '9px', borderRadius: '99px', background: spec.color } })
          ),
          h('div', { class: 'fin-bento-kpi-big mono', style: { color: spec.color } }, fmtArs(spec.q.venta)),
          h(
            'div',
            { class: 'sub-hint mono', style: { fontSize: '11.5px' } },
            Number(spec.q.compra) > 0
              ? `${trText('Compra:', 'Buy:')} ${fmtArs(spec.q.compra)} · ${spec.hint}`
              : spec.hint
          )
        )
      )
    );

    // ── Píldora Inteligente: "¿Conviene pagar la tarjeta con MEP o en Pesos?" ──
    let mepCardTitle = trText('¿Conviene pagar la tarjeta con MEP o en Pesos?', 'Should I pay my card in MEP USD or Pesos?');
    let mepVerdict = trText('Actualizá las cotizaciones para comparar MEP vs. Dólar Tarjeta.', 'Refresh quotes to compare MEP vs. Card USD.');
    let mepToneColor = 'var(--accent-primary)';
    let mepSavingsDetail = '';

    if (vMep > 0 && vTarjeta > 0) {
      const diffPerUsd = vTarjeta - vMep;
      const pctDiff = ((Math.abs(diffPerUsd) / Math.max(vMep, vTarjeta)) * 100).toFixed(1);
      const savePer100 = Math.round(Math.abs(diffPerUsd) * 100);
      if (vMep < vTarjeta) {
        mepToneColor = '#34D399';
        mepVerdict = trText(
          `Conviene pagar con Dólar MEP (te ahorrás un ${pctDiff}% respecto al Dólar Tarjeta).`,
          `Paying with MEP USD is cheaper (saves ${pctDiff}% vs. Card USD).`
        );
        mepSavingsDetail = trText(
          `Por cada US$ 100 de resumen ahorrás aprox. ${fmtArs(savePer100)}. Comprá MEP antes del vencimiento, pagá el saldo en USD desde tu caja de ahorro en dólares y hacé stop debit del saldo en USD para evitar el recargo impositivo.`,
          `For every US$ 100 billed you save ~${fmtArs(savePer100)}. Buy MEP before due date and settle the USD balance directly in dollars.`
        );
      } else {
        mepToneColor = '#FBBF24';
        mepVerdict = trText(
          `Hoy el Dólar Tarjeta (${fmtArs(vTarjeta)}) está más bajo o parejo que el MEP (${fmtArs(vMep)}): podés pagar en Pesos.`,
          `Today Card USD (${fmtArs(vTarjeta)}) is lower or equal to MEP (${fmtArs(vMep)}): paying in ARS is competitive.`
        );
        mepSavingsDetail = trText(
          `Diferencia actual: ${pctDiff}% (${fmtArs(savePer100)} cada US$ 100).`,
          `Current spread: ${pctDiff}% (${fmtArs(savePer100)} per US$ 100).`
        );
      }
    }

    const mepAdvisorCard = h(
      'article',
      { class: 'fin-bento-card', 'data-dollar-mep-advisor': '1' },
      h(
        'div',
        { class: 'fin-bento-head' },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
          h('span', { style: { color: mepToneColor, display: 'inline-flex' } }, financeIconSvg('credit-card', 16)),
          h('span', { class: 'fin-bento-title' }, mepCardTitle)
        ),
        buildHelpQBtn(
          trText('Comparador MEP vs. Dólar Tarjeta', 'MEP vs. Card USD Comparator'),
          trText(
            'Compara la cotización venta de Dólar MEP contra el Dólar Tarjeta informado en vivo por la API para saber si conviene cancelar gastos en moneda extranjera con dólares en cuenta o dejarlos pesificar.',
            'Compares live MEP sell rate against live Card USD rate to determine the cheapest way to pay USD credit card charges.'
          )
        )
      ),
      h('strong', { style: { fontSize: '14px', color: mepToneColor } }, mepVerdict),
      mepSavingsDetail ? h('p', { class: 'sub-hint', style: { margin: '4px 0 0', fontSize: '12px', lineHeight: '1.45' } }, mepSavingsDetail) : null
    );

    // ── Histórico real combinado (API + snapshots del usuario) ──
    const mergedHistMap = new Map();
    for (const row of Array.isArray(tr?.dollar_history_snapshots) ? tr.dollar_history_snapshots : []) {
      if (row?.ym) mergedHistMap.set(row.ym, { ...row });
    }
    for (const row of Array.isArray(_dollarCache.monthlyHistory) ? _dollarCache.monthlyHistory : []) {
      if (row?.ym) mergedHistMap.set(row.ym, { ...(mergedHistMap.get(row.ym) || {}), ...row });
    }
    const _nowD = new Date();
    const wallYm = `${_nowD.getFullYear()}-${String(_nowD.getMonth() + 1).padStart(2, '0')}`;
    const curYm = String(anchorYm || wallYm);
    if (curYm === wallYm && (vBlue > 0 || vMep > 0 || vOficial > 0)) {
      mergedHistMap.set(curYm, {
        ...(mergedHistMap.get(curYm) || {}),
        ym: curYm,
        blue: vBlue || null,
        mep: vMep || null,
        oficial: vOficial || null,
        tarjeta: vTarjeta || null,
      });
    }
    const histRows = Array.from(mergedHistMap.values())
      .sort((a, b) => String(a.ym).localeCompare(String(b.ym)))
      .slice(-12);

    const fmtYmShort = (ymStr) => {
      const [y, m] = String(ymStr || '').split('-').map(Number);
      if (!y || !m) return ymStr;
      const d = new Date(y, m - 1, 1);
      const mon = d.toLocaleDateString('es-AR', { month: 'short' }).replace('.', '');
      return `${mon.charAt(0).toUpperCase() + mon.slice(1)} ${String(y).slice(2)}`;
    };

    const evoCard = h(
      'article',
      { class: 'fin-bento-card' },
      h(
        'div',
        { class: 'fin-bento-head' },
        h('span', { class: 'fin-bento-title' }, trText('Evolución de Cotizaciones (Blue / MEP / Oficial)', 'FX Rate Evolution (Blue / MEP / Official)')),
        h('span', { class: 'sub-hint', style: { fontSize: '11.5px' } }, `${histRows.length} ${trText('meses', 'mos')}`)
      ),
      buildEChartLineArea({
        labels: histRows.length > 1 ? histRows.map((r) => fmtYmShort(r.ym)) : [trText('Inicio', 'Start'), fmtYmShort(curYm)],
        series: [
          {
            name: 'Blue',
            data: histRows.length > 1 ? histRows.map((r) => Number(r.blue) || vBlue) : [vBlue, vBlue],
            color: '#38BDF8',
            area: true,
          },
          {
            name: 'MEP',
            data: histRows.length > 1 ? histRows.map((r) => Number(r.mep) || vMep) : [vMep, vMep],
            color: '#34D399',
            area: false,
          },
          {
            name: 'Oficial',
            data: histRows.length > 1 ? histRows.map((r) => Number(r.oficial) || vOficial) : [vOficial, vOficial],
            color: '#A78BFA',
            area: false,
          },
        ],
        height: 235,
        valueFormatter: (v) => fmtArs(Number(v)),
        axisFormatter: (v) => `$${Math.round(Number(v))}`,
        ariaLabel: trText('Evolución de cotizaciones del dólar en Argentina', 'Argentina USD exchange rate evolution'),
      })
    );

    // ── Curva personal: "Tu Sueldo Neto en USD mes a mes" cruzando cada mes con su cotización histórica real ──
    const payslipHist = tr?.payslip_history && typeof tr.payslip_history === 'object' ? tr.payslip_history : {};
    const [ay, am] = curYm.split('-').map(Number);
    const usdSalaryRows = [];
    for (let i = 5; i >= 0; i -= 1) {
      const d = new Date(ay, am - 1 - i, 1);
      const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const psNet = safeInt(payslipHist[ym]?.net_cents, 0);
      let arsIncomeCents = psNet;
      if (arsIncomeCents <= 0) {
        const cls = computeClassifiedMonthIncomes(allTransactions, tr, ym);
        // Si no tiene recibo fijo, toma ingreso laboral total (fijo + variable neto) o base computable
        arsIncomeCents = safeInt(cls.laborSalaryTotalCents, 0) || safeInt(cls.baseBudgetIncomeCents, 0);
      }
      const histSnap = mergedHistMap.get(ym) || {};
      const rateForMonth = Number(histSnap.mep) || Number(histSnap.blue) || vMep || vBlue || cfgUsdFallback;
      const usdVal = arsIncomeCents > 0 && rateForMonth > 0 ? Math.round((arsIncomeCents / 100) / rateForMonth) : 0;
      usdSalaryRows.push({
        ym,
        label: fmtYmShort(ym),
        usd: usdVal,
        arsCents: arsIncomeCents,
        rate: rateForMonth,
      });
    }

    const latestUsdSalary = usdSalaryRows.length ? usdSalaryRows[usdSalaryRows.length - 1].usd : 0;
    const usdSalaryCard = h(
      'article',
      { class: 'fin-bento-card', 'data-dollar-salary-usd': '1' },
      h(
        'div',
        { class: 'fin-bento-head' },
        h('span', { class: 'fin-bento-title' }, trText('Tu Sueldo Neto en USD mes a mes', 'Your Net Salary in USD (Monthly)')),
        h(
          'div',
          { style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
          h('span', { class: 'mono', style: { fontSize: '12.5px', fontWeight: '700', color: '#34D399' } }, fmtUsd(latestUsdSalary)),
          buildHelpQBtn(
            trText('Poder adquisitivo en Dólares', 'Purchasing power in USD'),
            trText(
              'Divide tu sueldo neto (o ingreso laboral total fijo + variable si no cargás recibo) de cada mes por la cotización MEP/Blue histórica de ese mismo mes.',
              'Divides each month net salary (or total labor income) by that exact month historical MEP/Blue exchange rate.'
            )
          )
        )
      ),
      buildEChartBars({
        labels: usdSalaryRows.map((r) => r.label),
        series: [
          {
            name: trText('Sueldo Neto (USD)', 'Net Salary (USD)'),
            data: usdSalaryRows.map((r) => r.usd),
            colorTop: ct.income || '#34D399',
            colorBot: ct.incomeBot || '#059669',
          },
        ],
        height: 235,
        valueFormatter: (v) => fmtUsd(v),
        axisFormatter: (v) => `US$${Math.round(Number(v))}`,
        ariaLabel: trText('Sueldo neto mensual medido en dólares', 'Monthly net salary in USD'),
      })
    );

    host.append(
      topBar,
      quotesGrid,
      mepAdvisorCard,
      h(
        'div',
        { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '14px' } },
        evoCard,
        usdSalaryCard
      )
    );
  };

  const loadDollars = async (force = false) => {
    if (_dollarCache.loading) return;
    if (_dollarCache.loaded && !force) {
      renderContent();
      return;
    }
    _dollarCache.loading = true;
    renderContent();
    try {
      const res = await dispatchAction('treasury.fetch_dollars_full', {}, { recordUndo: false, silent: true });
      if (res && typeof res === 'object') {
        _dollarCache = {
          loaded: true,
          loading: false,
          online: Boolean(res.online),
          source: res.source || 'offline',
          updatedAt: res.updated_at || '',
          quotes: res.quotes || {},
          monthlyHistory: Array.isArray(res.monthly_history) ? res.monthly_history : [],
        };
        if (force) {
          showToast(
            res.online
              ? trText('Cotizaciones del Dólar actualizadas en vivo.', 'Live USD quotes updated.')
              : trText('Sin conexión: mostrando última caché local.', 'Offline: showing cached quotes.'),
            res.online ? 'success' : 'info',
            2200
          );
        }
      } else {
        _dollarCache.loading = false;
        _dollarCache.loaded = true;
      }
    } catch (_err) {
      _dollarCache.loading = false;
      _dollarCache.loaded = true;
    }
    renderContent();
  };

  renderContent();
  if (!_dollarCache.loaded) {
    void loadDollars(false);
  }

  return host;
}
