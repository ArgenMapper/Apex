/**
 * AEGIS — Sistema Unificado de Ayudas "?" estilo Europa Universalis V (EU5 / Paradox)
 * - Apertura instantánea al acercarse (`mouseenter`, accesible también con foco/clic)
 * - Anclaje automático por retención (~1.2 s) con barra sutil de progreso
 * - Pila encadenada de conceptos mediante palabras clave (`data-keyword`) con temporizador único compartido (220 ms)
 */

import { h, iconSvg, svg } from '../dom.js';
import { formatCents, store } from '../state.js';
import { closeModal, isModalOpen, openModal } from './modal.js';

const tr = (es, en) => ((store.config?.ui_prefs?.language || 'es') === 'en' ? en : es);

const LOCK_DURATION_MS = 1200;
const SHARED_CLOSE_GRACE_MS = 280;
const KEYWORD_OPEN_DELAY_MS = 140;

/** Glosario encadenable estilo EU5 para términos financieros, productividad, Wiki y Strata */
const HELP_KEYWORDS = [
  {
    id: 'patrimonio',
    terms: ['patrimonio neto', 'patrimonio total', 'patrimonio', 'net worth'],
    titleEs: 'Patrimonio neto',
    titleEn: 'Net Worth',
    summaryEs: 'Suma de tu dinero líquido inmediato en billeteras más el valor actual de tus inversiones activas.',
    summaryEn: 'Combined sum of liquid cash across wallets plus current value of active investments.',
    noteEs: 'Fórmula simple: Liquidez + Portafolio de inversiones.',
    noteEn: 'Simple formula: Liquidity + Investment Portfolio.',
  },
  {
    id: 'liquidez',
    terms: ['liquidez', 'plata líquida', 'saldo disponible', 'available cash', 'liquidity'],
    titleEs: 'Liquidez disponible',
    titleEn: 'Available Liquidity',
    summaryEs: 'Dinero que puedes usar o transferir hoy mismo sin vender inversiones ni esperar vencimientos.',
    summaryEn: 'Money ready to spend or transfer today without liquidating investments.',
    noteEs: 'Conviene reservar aparte las boletas o cuotas próximas del mes.',
    noteEn: 'Keep upcoming monthly bills or installments set aside from this figure.',
  },
  {
    id: 'ipc',
    terms: ['inflación ipc', 'ipc general', 'ipc', 'inflación', 'cpi', 'inflation'],
    titleEs: 'IPC e Inflación',
    titleEn: 'CPI & Inflation',
    summaryEs: 'Índice de Precios al Consumidor: mide cuánto variaron los precios de referencia por mes y por rubro.',
    summaryEn: 'Consumer Price Index measuring monthly and sector-level price changes.',
    noteEs: 'Puedes indexar presupuestos, metas o gastos históricos por 1 mes o por varios años.',
    noteEn: 'Index budgets, goals, or historical amounts over 1 month or multi-year spans.',
  },
  {
    id: 'tasa_ahorro',
    terms: ['tasa de ahorro', 'ahorro neto', 'savings rate', 'net savings'],
    titleEs: 'Tasa de ahorro',
    titleEn: 'Savings Rate',
    summaryEs: 'Porcentaje de tus ingresos mensuales que logras conservar sin gastar al cerrar el período.',
    summaryEn: 'Percentage of monthly income kept unspent by the end of the period.',
    noteEs: 'Ejemplo: ingresos $1.000 menos gastos $750 = 25% de tasa de ahorro.',
    noteEn: 'Example: $1,000 income minus $750 expenses yields a 25% savings rate.',
  },
  {
    id: 'dolar_tc',
    terms: ['dólar blue', 'dólar mep', 'dólar arq', 'tipo de cambio', 'tc', 'fx rate', 'exchange rate'],
    titleEs: 'Tipo de cambio (TC)',
    titleEn: 'FX Exchange Rate',
    summaryEs: 'Cotización usada para convertir equivalencias bimonetarias ($ local ↔ US$) en saldos y portafolio.',
    summaryEn: 'Reference rate used for dual-currency conversion across wallets and holdings.',
    noteEs: 'Se actualiza en vivo con Blue, MEP u Oficial o mediante valor manual.',
    noteEn: 'Refresh live via Blue, MEP, Official sources or enter a manual rate.',
  },
  {
    id: 'cuotas',
    terms: ['cuotas', 'installments'],
    titleEs: 'Compras en cuotas',
    titleEn: 'Installment Plans',
    summaryEs: 'Pagos fraccionados mes a mes cuya carga comprometida se proyecta hacia los próximos 6 meses.',
    summaryEn: 'Split monthly payments whose remaining schedule is factored into 6-month load charts.',
    noteEs: 'Al saldar las últimas cuotas, tu margen libre mensual sube automáticamente.',
    noteEn: 'As final installments finish, your monthly free cash margin rises automatically.',
  },
  {
    id: 'fijos',
    terms: ['gastos fijos', 'boletas', 'obligaciones', 'compromisos', 'fixed costs', 'bills'],
    titleEs: 'Fijos y Boletas',
    titleEn: 'Fixed Costs & Bills',
    summaryEs: 'Pagos recurrentes previsibles como alquiler, impuestos, internet o suscripciones del mes.',
    summaryEn: 'Predictable monthly outflows such as rent, utilities, taxes, or subscriptions.',
    noteEs: 'Marcarlos en Calendario o Impuestos evita olvidos y recargos por mora.',
    noteEn: 'Tracking them in Calendar or Taxes & Bills prevents late fees.',
  },
  {
    id: 'portafolio',
    terms: ['portafolio', 'cartera de inversiones', 'inversiones', 'portfolio', 'investments'],
    titleEs: 'Portafolio de Inversiones',
    titleEn: 'Investment Portfolio',
    summaryEs: 'Agrupa todo el capital que tienes invertido y rindiendo fuera de tus cuentas de gasto diario (plazos fijos, CEDEARs, fondos o bonos), actualizado al valor vigente.',
    summaryEn: 'Groups all invested capital outside your daily spending wallets (term deposits, CEDEARs, funds, or bonds) at its latest valuation.',
    noteEs: 'Se muestra separado de tu liquidez diaria y se suma para obtener tu patrimonio neto total.',
    noteEn: 'Shown separately from daily cash and combined to determine total net worth.',
  },
  {
    id: 'plazo_fijo',
    terms: ['plazo fijo', 'plazos fijos', 'term deposit'],
    titleEs: 'Plazo Fijo',
    titleEn: 'Term Deposit',
    summaryEs: 'Depósito bancario a plazo acordado (30, 60 o 90 días) con tasa TNA fija pactada de antemano: al vencer recuperas tu capital más los intereses ganados.',
    summaryEn: 'Fixed-term bank deposit (30, 60, or 90 days) locking principal at a known annual rate (APR) until maturity payout.',
    noteEs: 'Mientras dura el plazo el dinero queda inmovilizado, por lo que conviene comparar su rendimiento mensual con el IPC.',
    noteEn: 'Principal stays locked until maturity, so check whether its monthly return outpaces inflation.',
  },
  {
    id: 'cedears',
    terms: ['cedears', 'cedear', 'acciones'],
    titleEs: 'CEDEARs y Acciones',
    titleEn: 'CEDEARs & Equities',
    summaryEs: 'Certificados operables en moneda local que representan acciones o índices del exterior (por ejemplo empresas globales o S&P 500), siguiendo tanto su cotización en bolsa como el tipo de cambio.',
    summaryEn: 'Locally traded certificates backed by foreign shares or index ETFs, tracking both international stock prices and exchange rates.',
    noteEs: 'Es renta variable: su precio sube o baja cada día según mercado y dólar implícito.',
    noteEn: 'Variable-return asset: market price fluctuates daily based on equity value and FX rate.',
  },
  {
    id: 'fci_remunerada',
    terms: ['fci', 'cuenta remunerada', 'fondo común', 'yield account'],
    titleEs: 'FCI y Cuenta Remunerada',
    titleEn: 'Money-Market Fund & Yield Account',
    summaryEs: 'Fondo Común de Inversión o saldo remunerado en billetera que genera rendimiento diario manteniendo rescate rápido (inmediato o en 24–48 horas hábiles).',
    summaryEn: 'Pooled money-market fund or interest-bearing wallet balance accruing daily yield while preserving quick withdrawal.',
    noteEs: 'Sirve para evitar que el dinero de uso mensual pierda valor quieto sin inmovilizarlo 30 días.',
    noteEn: 'Keeps monthly operating cash earning interest instead of sitting idle without a 30-day lockup.',
  },
  {
    id: 'tna',
    terms: ['tna'],
    titleEs: 'TNA (Tasa Nominal Anual)',
    titleEn: 'APR / TNA (Annual Nominal Rate)',
    summaryEs: 'Porcentaje anual de referencia sin capitalización automática que muestran los bancos para calcular el interés proporcional según los días de depósito.',
    summaryEn: 'Standard annual reference rate quoted by banks without intra-year compounding; pro-rated by actual deposit days.',
    noteEs: 'Dividiendo la TNA por 12 estimas la tasa mensual aproximada de un plazo fijo a 30 días.',
    noteEn: 'Divide APR by 12 to estimate the approximate 30-day monthly interest rate.',
  },
  {
    id: 'pro_rpg',
    terms: ['modo rpg', 'modo pro', 'pro / rpg', 'pro', 'rpg'],
    titleEs: 'Modos Pro y RPG',
    titleEn: 'Pro & RPG Modes',
    summaryEs: 'Pro ofrece una interfaz ejecutiva limpia; RPG agrega XP, niveles, rachas y Tienda de Premios.',
    summaryEn: 'Pro gives a minimal executive interface; RPG adds XP, levels, streaks, and Rewards.',
    noteEs: 'Cambiar de modo nunca borra datos ni altera tus finanzas reales.',
    noteEn: 'Switching modes never deletes progress or modifies real financial balances.',
  },
  {
    id: 'xp_creditos',
    terms: ['créditos', 'créditos (cr)', 'xp', 'logros', 'medallas', 'achievements', 'credits'],
    titleEs: 'XP, Créditos y Logros',
    titleEn: 'XP, Credits & Achievements',
    summaryEs: 'Recompensas simbólicas ganadas al cumplir hábitos y objetivos; se usan en Tienda o vitrina del Perfil.',
    summaryEn: 'Gamified points earned from habits and goals, usable in Rewards or Profile medals.',
    noteEs: 'Los créditos de juego son simbólicos y jamás descuentan dinero de tus billeteras.',
    noteEn: 'Reward credits are purely gamified and never deduct real money from wallets.',
  },
  {
    id: 'racha',
    terms: ['racha', 'hábitos', 'streaks', 'streak', 'habits'],
    titleEs: 'Racha y Constancia',
    titleEn: 'Streaks & Habits',
    summaryEs: 'Días consecutivos cumpliendo tus objetivos diarios o bloques de escritura en Strata.',
    summaryEn: 'Consecutive days completing daily routines or writing blocks in Strata.',
    noteEs: 'Incluso un hábito corto de 5 minutos ayuda a mantener viva tu cadena.',
    noteEn: 'Even a short 5-minute check-in keeps your daily chain alive.',
  },
  {
    id: 'wikilinks',
    terms: ['wikilinks', 'wikipedia', 'backlinks', 'grafo relacional', 'códice'],
    titleEs: 'WikiLinks y Grafo',
    titleEn: 'WikiLinks & Graph',
    summaryEs: 'Escribir [[Nombre]] conecta fichas automáticamente y genera enlaces inversos y nodos visuales en el Grafo.',
    summaryEn: 'Writing [[Title]] automatically links pages, creates backlinks, and maps nodes in the Graph.',
    noteEs: 'También puedes importar fichas completas desde Wikipedia en 1 clic.',
    noteEn: 'You can also import full Wikipedia entries into structured dossiers in 1 click.',
  },
  {
    id: 'strata_modos',
    terms: ['atelier', 'bento', 'cinta', 'capas y estructura', 'rayos x', 'salto de página', '.strata'],
    titleEs: 'Modos y Capas de Strata',
    titleEn: 'Strata Studio Modes',
    summaryEs: 'Atelier es minimalista, Bento/Cinta organizan herramientas por bloque y Capas separa notas o borradores.',
    summaryEn: 'Atelier is distraction-free, Bento/Ribbon group tools, and Layers separate draft notes.',
    noteEs: 'Alterna al instante con AEGIS usando Ctrl+Tab sin cerrar tu documento.',
    noteEn: 'Switch instantly between AEGIS and Strata anytime via Ctrl+Tab.',
  },
  {
    id: 'atajos',
    terms: ['ctrl+tab', 'ctrl + tab', 'ctrl+k', 'ctrl + k'],
    titleEs: 'Atajos rápidos',
    titleEn: 'Quick Shortcuts',
    summaryEs: 'Ctrl+Tab alterna al instante entre AEGIS y Strata Studio; Ctrl+K abre la paleta de búsqueda global.',
    summaryEn: 'Ctrl+Tab toggles instantly between AEGIS and Strata Studio; Ctrl+K opens global command search.',
    noteEs: 'Úsalos desde casi cualquier vista cuando no estés editando un modal exclusivo.',
    noteEn: 'Available across modules to jump cleanly without hunting menus.',
  },
];

const _KEYWORD_BY_ID = new Map(HELP_KEYWORDS.map((k) => [k.id, k]));
const _KEYWORD_REGEX = (() => {
  const pairs = [];
  for (const item of HELP_KEYWORDS) {
    for (const termStr of item.terms) {
      pairs.push({ raw: termStr, id: item.id });
    }
  }
  pairs.sort((a, b) => b.raw.length - a.raw.length);
  const escaped = pairs.map((p) => p.raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`(?<![\\p{L}\\p{N}])(${escaped.join('|')})(?![\\p{L}\\p{N}])`, 'giu');
})();

function findKeywordSpecByMatch(matchText) {
  const lower = String(matchText || '').trim().toLowerCase();
  if (!lower) return null;
  for (const item of HELP_KEYWORDS) {
    if (item.id === lower || item.terms.some((tStr) => tStr.toLowerCase() === lower)) {
      return item;
    }
  }
  return null;
}

/** Stack global compartido de tooltips EU5 y temporizador único de cierre (220ms) */
let _tooltipStack = [];
let _sharedCloseTimer = null;
let _hoverOpenTimer = null;
let _keywordOpenTimer = null;
let _docListenersBound = false;
let _clickCaptureRemoveTimer = null;
let _swallowNextOutsideClick = false;

function cancelSharedClose() {
  if (_sharedCloseTimer) {
    window.clearTimeout(_sharedCloseTimer);
    _sharedCloseTimer = null;
  }
}

function cancelHoverOpen() {
  if (_hoverOpenTimer) {
    window.clearTimeout(_hoverOpenTimer);
    _hoverOpenTimer = null;
  }
}

function cancelKeywordOpen() {
  if (_keywordOpenTimer) {
    window.clearTimeout(_keywordOpenTimer);
    _keywordOpenTimer = null;
  }
}

function scheduleSharedClose(delayMs = SHARED_CLOSE_GRACE_MS) {
  cancelSharedClose();
  if (_tooltipStack.length === 0) return;
  _sharedCloseTimer = window.setTimeout(() => {
    _sharedCloseTimer = null;
    pruneUnlockedFromTop();
  }, delayMs);
}

function removeTooltipEntry(entry) {
  if (!entry) return;
  if (entry.lockTimerId) {
    window.clearTimeout(entry.lockTimerId);
    entry.lockTimerId = 0;
  }
  if (entry.popEl && entry.popEl.parentNode) {
    entry.popEl.remove();
  }
}

function truncateStackToLevel(keepMaxLevel) {
  while (_tooltipStack.length > Math.max(0, keepMaxLevel)) {
    const popped = _tooltipStack.pop();
    removeTooltipEntry(popped);
  }
  syncDocListeners();
}

function pruneUnlockedFromTop() {
  while (_tooltipStack.length > 0 && !_tooltipStack[_tooltipStack.length - 1].locked) {
    const popped = _tooltipStack.pop();
    removeTooltipEntry(popped);
  }
  syncDocListeners();
}

export function closeHelpPopover() {
  cancelSharedClose();
  cancelHoverOpen();
  cancelKeywordOpen();
  truncateStackToLevel(0);
}

function onGlobalPointerDown(ev) {
  if (_tooltipStack.length === 0) return;
  const insideAny = _tooltipStack.some(
    (entry) =>
      (entry.popEl && entry.popEl.contains(ev.target)) ||
      (entry.anchorEl && (ev.target === entry.anchorEl || entry.anchorEl.contains(ev.target)))
  );
  if (!insideAny) {
    ev.stopPropagation();
    _swallowNextOutsideClick = true;
    closeHelpPopover();
  }
}

function onGlobalClickCapture(ev) {
  if (_swallowNextOutsideClick) {
    _swallowNextOutsideClick = false;
    ev.stopPropagation();
    ev.preventDefault();
  }
}

function onGlobalKeyDown(ev) {
  if (ev.key === 'Escape' && _tooltipStack.length > 0) {
    ev.preventDefault();
    ev.stopPropagation();
    if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
    closeHelpPopover();
  }
}

function syncDocListeners() {
  const need = _tooltipStack.length > 0;
  if (need && !_docListenersBound) {
    if (_clickCaptureRemoveTimer !== null) {
      window.clearTimeout(_clickCaptureRemoveTimer);
      _clickCaptureRemoveTimer = null;
      document.removeEventListener('click', onGlobalClickCapture, true);
    }
    _docListenersBound = true;
    document.addEventListener('pointerdown', onGlobalPointerDown, true);
    document.addEventListener('click', onGlobalClickCapture, true);
    document.addEventListener('keydown', onGlobalKeyDown, true);
  } else if (!need && _docListenersBound) {
    _docListenersBound = false;
    document.removeEventListener('pointerdown', onGlobalPointerDown, true);
    if (_clickCaptureRemoveTimer !== null) window.clearTimeout(_clickCaptureRemoveTimer);
    _clickCaptureRemoveTimer = window.setTimeout(() => {
      _clickCaptureRemoveTimer = null;
      document.removeEventListener('click', onGlobalClickCapture, true);
    }, 0);
    document.removeEventListener('keydown', onGlobalKeyDown, true);
  }
}

function summarizeEverydayText(raw) {
  const clean = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  return clean;
}

function formatCompactTotal(cents) {
  const units = (Number(cents) || 0) / 100;
  const abs = Math.abs(units);
  const sym = store.config?.ui_prefs?.currency_symbol || '$';
  if (abs >= 1e9) return `${sym}${(units / 1e9).toFixed(1)}B`;
  if (abs >= 1e6) return `${sym}${(units / 1e6).toFixed(1)}M`;
  if (abs >= 1e3) return `${sym}${(units / 1e3).toFixed(1)}K`;
  return `${sym}${Math.round(units)}`;
}

function buildHelpCardContent(spec = {}) {
  const {
    summary = '',
    bullets = [],
    note = '',
    items = [],
    subtitle = '',
    totalLabel = '',
  } = spec;

  const listItems = Array.isArray(bullets)
    ? bullets.filter((b) => typeof b === 'string' && b.trim())
    : typeof bullets === 'string' && bullets.trim()
      ? [bullets.trim()]
      : [];

  const safeItems = Array.isArray(items)
    ? items.filter((it) => Math.max(0, Number(it?.amountCents) || 0) > 0)
    : [];
  const hasChart = safeItems.length > 0;

  let chartBlock = null;
  if (hasChart) {
    const totalSumCents = safeItems.reduce((acc, it) => acc + Math.max(0, Number(it.amountCents) || 0), 0);
    const totalForDonut = Math.max(1, totalSumCents);
    const radius = 44;
    const circ = 2 * Math.PI * radius;
    let offsetAcc = 0;

    const donutArcs = safeItems.slice(0, 7).map((it) => {
      const dash = (it.amountCents / totalForDonut) * circ;
      const arc = svg('circle', {
        cx: '60',
        cy: '60',
        r: String(radius),
        fill: 'none',
        stroke: it.color || '#38BDF8',
        'stroke-width': '14',
        'stroke-dasharray': `${dash.toFixed(2)} ${circ.toFixed(2)}`,
        'stroke-dashoffset': (-offsetAcc).toFixed(2),
        transform: 'rotate(-90 60 60)',
      });
      offsetAcc += dash;
      return arc;
    });

    const donutSvg = svg(
      'svg',
      { viewBox: '0 0 120 120', class: 'bi-modal-donut-svg' },
      svg('circle', {
        cx: '60',
        cy: '60',
        r: String(radius),
        fill: 'none',
        stroke: 'var(--border-subtle)',
        'stroke-width': '14',
      }),
      ...donutArcs
    );

    const effectiveSub = subtitle || totalLabel || tr('Total', 'Total');
    chartBlock = h(
      'div',
      { class: 'bi-modal-breakdown' },
      h(
        'div',
        { class: 'bi-modal-donut-wrap' },
        donutSvg,
        h(
          'div',
          { class: 'bi-modal-donut-center' },
          h('span', { class: 'bi-modal-donut-sub', title: effectiveSub }, effectiveSub),
          h('span', { class: 'bi-modal-donut-num mono' }, formatCompactTotal(totalSumCents))
        )
      ),
      h(
        'div',
        { class: 'bi-modal-bars' },
        ...safeItems.slice(0, 8).map((it) =>
          h(
            'div',
            { class: 'bi-modal-bar-row' },
            h(
              'div',
              { class: 'bi-modal-bar-top' },
              h(
                'span',
                {
                  class: 'bi-modal-bar-name',
                  style: { minWidth: '0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
                },
                h('span', { class: 'bi-modal-bar-dot', style: { background: it.color || '#38BDF8' } }),
                it.label
              ),
              h('span', { class: 'mono bi-modal-bar-val', style: { flexShrink: '0' } }, `${formatCents(it.amountCents)} · ${it.pct}%`)
            ),
            h(
              'div',
              { class: 'bi-modal-bar-track' },
              h('div', {
                class: 'bi-modal-bar-fill',
                style: { background: it.color || '#38BDF8', width: `${Math.max(4, Math.min(100, Number(it.pct) || 0))}%` },
              })
            )
          )
        )
      )
    );
  }

  const conciseSummary =
    summarizeEverydayText(summary) ||
    summarizeEverydayText(note) ||
    (listItems.length > 0 ? summarizeEverydayText(listItems[0]) : '') ||
    (spec.title
      ? tr(
          `Guía rápida sobre "${spec.title}". Úsalo junto a tus registros para tomar decisiones claras.`,
          `Quick guide for "${spec.title}". Use it alongside your records for clearer decisions.`
        )
      : tr('Consejo rápido contextual de esta sección.', 'Contextual quick tip for this section.'));
  const exampleText =
    note && summarizeEverydayText(note) !== conciseSummary
      ? summarizeEverydayText(note)
      : listItems.length > 0 && summarizeEverydayText(listItems[0]) !== conciseSummary
        ? summarizeEverydayText(listItems[0])
        : '';

  const extraBullets = listItems
    .slice(exampleText && listItems[0] && summarizeEverydayText(listItems[0]) === exampleText ? 1 : 0, 4)
    .map((b) => summarizeEverydayText(b))
    .filter((b) => b && b !== conciseSummary && b !== exampleText);

  return {
    hasChart,
    conciseSummary,
    exampleText,
    extraBullets,
    chartBlock,
  };
}

/** Construye texto seguro (cero innerHTML) resaltando conceptos encadenables con `data-keyword` */
function computeExcludedKeywordIds(spec, keywordId) {
  const excluded = new Set(_tooltipStack.map((entry) => entry?.keywordId).filter(Boolean));
  if (keywordId) excluded.add(keywordId);
  const titleLower = String(spec?.title || '').toLowerCase();
  if (titleLower) {
    HELP_KEYWORDS.forEach((kw) => {
      if (kw.terms.some((term) => term.length >= 3 && titleLower.includes(term.toLowerCase()))) {
        excluded.add(kw.id);
      }
    });
  }
  return excluded;
}

function buildKeywordAwareFragment(rawText, parentLevel, excludeKwIds = '') {
  const frag = document.createDocumentFragment();
  const str = String(rawText || '');
  if (!str) return frag;

  const excludedSet =
    excludeKwIds instanceof Set
      ? excludeKwIds
      : excludeKwIds
        ? new Set([excludeKwIds])
        : new Set();

  let lastIdx = 0;
  _KEYWORD_REGEX.lastIndex = 0;
  let match = _KEYWORD_REGEX.exec(str);
  while (match !== null) {
    const kwSpec = findKeywordSpecByMatch(match[0]);
    if (kwSpec && !excludedSet.has(kwSpec.id)) {
      if (match.index > lastIdx) {
        frag.appendChild(document.createTextNode(str.slice(lastIdx, match.index)));
      }
      const kwBtn = h(
        'button',
        {
          type: 'button',
          class: 'aegis-help-kw',
          'data-keyword': kwSpec.id,
          'aria-label': tr(`Ver definición de ${match[0]}`, `Inspect ${match[0]}`),
          onPointerdown: (ev) => ev.stopPropagation(),
          onMouseenter: (ev) => {
            cancelSharedClose();
            cancelKeywordOpen();
            const targetEl = ev.currentTarget;
            _keywordOpenTimer = window.setTimeout(() => {
              _keywordOpenTimer = null;
              openKeywordChainedTooltip(kwSpec, targetEl, parentLevel + 1);
            }, KEYWORD_OPEN_DELAY_MS);
          },
          onMouseleave: () => {
            cancelKeywordOpen();
            scheduleSharedClose();
          },
          onClick: (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            cancelKeywordOpen();
            openKeywordChainedTooltip(kwSpec, ev.currentTarget, parentLevel + 1, { immediateLock: true });
          },
        },
        match[0]
      );
      frag.appendChild(kwBtn);
      lastIdx = match.index + match[0].length;
    }
    match = _KEYWORD_REGEX.exec(str);
  }
  if (lastIdx < str.length) {
    frag.appendChild(document.createTextNode(str.slice(lastIdx)));
  }
  return frag;
}

export function openHelpModal(spec = {}) {
  const { title = '', width = '', icon = 'sparkles' } = spec;
  const { hasChart, conciseSummary, exampleText, extraBullets, chartBlock } = buildHelpCardContent(spec);

  const body = h(
    'div',
    { class: 'aegis-help-modal-shell' },
    conciseSummary ? h('p', { class: 'aegis-help-summary-text' }, conciseSummary) : null,
    extraBullets.length > 0
      ? h(
          'ul',
          { class: 'aegis-help-pop-bullets' },
          ...extraBullets.map((item) => h('li', null, item))
        )
      : null,
    exampleText
      ? h(
          'div',
          { class: 'aegis-help-example-box' },
          iconSvg(icon, 14),
          h('div', null, h('strong', null, tr('Ejemplo rápido: ', 'Quick example: ')), h('span', null, exampleText))
        )
      : null,
    chartBlock
  );

  openModal({
    title: title || tr('Guía rápida', 'Quick Guide'),
    width: width || (hasChart ? '640px' : '460px'),
    stacked: isModalOpen(),
    body,
    footer: [
      h('button', { type: 'button', class: 'btn btn-primary btn-sm', onClick: () => closeModal() }, tr('Entendido', 'Got it')),
    ],
  });
}

function positionTooltipElement(pop, anchorEl, level) {
  const rect = anchorEl.getBoundingClientRect();
  const popRect = pop.getBoundingClientRect();
  const pad = 10;
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  let top;
  let left;
  if (level > 0) {
    // Tarjeta encadenada estilo EU5: preferir lado derecho de la palabra clave / tarjeta padre
    const parentPop = anchorEl.closest?.('.aegis-help-popover');
    const baseRect = parentPop ? parentPop.getBoundingClientRect() : rect;
    left = baseRect.right + 10;
    if (left + popRect.width > vw - pad) {
      left = Math.max(pad, baseRect.left - popRect.width - 10);
    }
    top = Math.max(pad, Math.min(vh - popRect.height - pad, rect.top - 12));
  } else {
    top = rect.bottom + 8;
    if (top + popRect.height > vh - pad) {
      top = Math.max(pad, rect.top - popRect.height - 8);
    }
    top = Math.max(pad, Math.min(vh - popRect.height - pad, top));
    left = rect.left - popRect.width * 0.35;
    left = Math.max(pad, Math.min(vw - popRect.width - pad, left));
  }
  pop.style.top = `${Math.round(top)}px`;
  pop.style.left = `${Math.round(left)}px`;
}

function lockEntry(entry) {
  if (!entry || entry.locked) return;
  entry.locked = true;
  if (entry.lockTimerId) {
    window.clearTimeout(entry.lockTimerId);
    entry.lockTimerId = 0;
  }
  entry.popEl.classList.add('is-locked');
  if (entry.pinChipEl) {
    entry.pinChipEl.textContent = tr('Anclado', 'Pinned');
  }
  if (entry.barFillEl) {
    entry.barFillEl.style.transform = 'scaleX(1)';
  }
}

function startLockCountdown(entry) {
  if (!entry || entry.locked || entry.lockTimerId) return;
  window.requestAnimationFrame(() => {
    if (entry.barFillEl && !entry.locked) {
      entry.barFillEl.style.transition = `transform ${LOCK_DURATION_MS}ms linear`;
      entry.barFillEl.style.transform = 'scaleX(1)';
    }
  });
  entry.lockTimerId = window.setTimeout(() => {
    entry.lockTimerId = 0;
    lockEntry(entry);
  }, LOCK_DURATION_MS);
}

function mountStackedTooltip(spec, anchorEl, { level = 0, keywordId = '', immediateLock = false } = {}) {
  if (!anchorEl || typeof anchorEl.getBoundingClientRect !== 'function') return null;

  cancelSharedClose();

  // Si ya está abierta la misma tarjeta en ese nivel, solo cancelamos cierre / opcionalmente bloqueamos
  const existing = _tooltipStack[level];
  if (existing && existing.anchorEl === anchorEl && existing.keywordId === keywordId) {
    if (immediateLock) lockEntry(existing);
    return existing;
  }

  truncateStackToLevel(Math.min(level, 2));
  const clampedLevel = Math.min(2, level);

  const { conciseSummary, exampleText, extraBullets, hasChart } = buildHelpCardContent(spec);
  const iconName = spec.icon || 'sparkles';
  const pinChipEl = h(
    'span',
    { class: 'aegis-help-pin-chip' },
    immediateLock ? tr('Anclado', 'Pinned') : tr('Mantén 1.2s para anclar', 'Hold 1.2s to pin')
  );
  const barFillEl = h('div', {
    class: 'aegis-help-lock-bar-fill',
    style: { transform: immediateLock ? 'scaleX(1)' : 'scaleX(0)' },
  });

  const excludedIds = computeExcludedKeywordIds(spec, keywordId);

  const pText = h('p', { class: 'aegis-help-pop-text' });
  pText.appendChild(buildKeywordAwareFragment(conciseSummary, clampedLevel, excludedIds));

  const bulletsListEl =
    extraBullets.length > 0
      ? h(
          'ul',
          { class: 'aegis-help-pop-bullets' },
          ...extraBullets.map((item) => {
            const li = h('li');
            li.appendChild(buildKeywordAwareFragment(item, clampedLevel, excludedIds));
            return li;
          })
        )
      : null;

  let noteBoxEl = null;
  if (exampleText) {
    const noteSpan = h('span');
    noteSpan.appendChild(buildKeywordAwareFragment(exampleText, clampedLevel, excludedIds));
    noteBoxEl = h('div', { class: 'aegis-help-pop-tip' }, noteSpan);
  }

  const safeBreakdownBtn =
    hasChart && clampedLevel === 0
      ? h(
          'button',
          {
            type: 'button',
            class: 'btn btn-xs btn-soft aegis-help-breakdown-btn',
            onPointerdown: (ev) => ev.stopPropagation(),
            onClick: (ev) => {
              ev.preventDefault();
              ev.stopPropagation();
              closeHelpPopover();
              openHelpModal(spec);
            },
          },
          iconSvg('pie-chart', 12),
          tr('Ver gráfico desglosado', 'View visual breakdown')
        )
      : null;

  const pop = h(
    'div',
    {
      class: `aegis-help-popover is-level-${clampedLevel}${immediateLock ? ' is-locked' : ''}`,
      role: 'dialog',
      'data-help-level': String(clampedLevel),
      'data-keyword-id': keywordId || '',
      style: { zIndex: String(999999 + clampedLevel) },
      'aria-label': spec.title || tr('Ayuda rápida', 'Quick help'),
      onPointerdown: (ev) => ev.stopPropagation(),
      onMousedown: (ev) => ev.stopPropagation(),
      onClick: (ev) => ev.stopPropagation(),
      onMouseenter: () => {
        cancelSharedClose();
        // Si entramos a un nivel padre desde un hijo, solo mantenemos vivo hasta ese nivel si correspondiera
        if (entry && !entry.locked && !entry.lockTimerId) {
          startLockCountdown(entry);
        }
      },
      onMouseleave: () => {
        scheduleSharedClose(SHARED_CLOSE_GRACE_MS);
      },
    },
    h('div', { class: 'aegis-help-lock-bar', 'aria-hidden': 'true' }, barFillEl),
    h(
      'div',
      { class: 'aegis-help-pop-head' },
      h(
        'div',
        { class: 'aegis-help-pop-title-wrap' },
        h('span', { class: 'aegis-help-pop-ico' }, iconSvg(iconName, 14)),
        h(
          'div',
          { style: { minWidth: '0', display: 'flex', flexDirection: 'column', gap: '1px' } },
          clampedLevel > 0
            ? h('span', { class: 'aegis-help-chain-tag' }, tr('Concepto vinculado', 'Linked concept'))
            : null,
          h('strong', { class: 'aegis-help-pop-title' }, spec.title || tr('¿Para qué sirve?', 'How it works'))
        )
      ),
      h(
        'div',
        { class: 'aegis-help-pop-head-actions' },
        pinChipEl,
        h(
          'button',
          {
            type: 'button',
            class: 'aegis-help-pop-close',
            'aria-label': tr('Cerrar ayuda', 'Close help'),
            onPointerdown: (ev) => ev.stopPropagation(),
            onClick: (ev) => {
              ev.preventDefault();
              ev.stopPropagation();
              truncateStackToLevel(clampedLevel);
            },
          },
          iconSvg('x', 12)
        )
      )
    ),
    pText,
    bulletsListEl,
    noteBoxEl,
    safeBreakdownBtn
  );

  const entry = {
    level: clampedLevel,
    anchorEl,
    popEl: pop,
    locked: Boolean(immediateLock),
    lockTimerId: 0,
    spec,
    keywordId,
    pinChipEl,
    barFillEl,
  };

  pop.style.visibility = 'hidden';
  document.body.appendChild(pop);
  positionTooltipElement(pop, anchorEl, clampedLevel);
  pop.style.visibility = 'visible';

  _tooltipStack.push(entry);
  syncDocListeners();

  if (!immediateLock) {
    startLockCountdown(entry);
  }
  return entry;
}

function openKeywordChainedTooltip(kwSpec, anchorEl, level, { immediateLock = false } = {}) {
  if (!kwSpec) return null;
  const spec = {
    title: tr(kwSpec.titleEs, kwSpec.titleEn),
    summary: tr(kwSpec.summaryEs, kwSpec.summaryEn),
    note: tr(kwSpec.noteEs, kwSpec.noteEn),
    icon: 'sparkles',
  };
  return mountStackedTooltip(spec, anchorEl, { level, keywordId: kwSpec.id, immediateLock });
}

export function openHelpPopover(spec = {}, anchorEl = null, opts = {}) {
  if (!anchorEl || typeof anchorEl.getBoundingClientRect !== 'function') {
    closeHelpPopover();
    openHelpModal(spec);
    return null;
  }
  return mountStackedTooltip(spec, anchorEl, {
    level: 0,
    keywordId: '',
    immediateLock: Boolean(opts?.immediateLock),
  });
}

/**
 * Crea un botón circular "?" interactivo estilo EU5 (hover + anclaje 1.2s + palabras clave).
 */
export function buildHelpQBtn(specOrTitle, summary = '', bullets = [], ariaLabel = '') {
  const isObj = specOrTitle && typeof specOrTitle === 'object';
  const rawBullets = isObj
    ? (specOrTitle.bullets ?? specOrTitle.tips ?? [])
    : Array.isArray(bullets)
      ? bullets
      : bullets
        ? [bullets]
        : [];
  const spec = isObj
    ? {
        title: specOrTitle.title || '',
        sectionLabel: specOrTitle.sectionLabel || '',
        summary:
          specOrTitle.summary ??
          specOrTitle.explanation ??
          specOrTitle.text ??
          specOrTitle.body ??
          specOrTitle.description ??
          '',
        bullets: Array.isArray(rawBullets) ? rawBullets : rawBullets ? [rawBullets] : [],
        note: specOrTitle.note ?? specOrTitle.example ?? specOrTitle.formula ?? '',
        items: specOrTitle.items || [],
        subtitle: specOrTitle.subtitle || '',
        totalLabel: specOrTitle.totalLabel || '',
        icon: specOrTitle.icon || 'sparkles',
        tooltip: specOrTitle.tooltip || specOrTitle.ariaLabel || specOrTitle.title || tr('Ayuda rápida', 'Quick help'),
      }
    : {
        title: specOrTitle || '',
        summary: summary && typeof summary === 'object' ? (summary.summary || summary.explanation || summary.text || '') : (summary || ''),
        bullets: rawBullets,
        note: '',
        items: [],
        icon: 'sparkles',
        tooltip: ariaLabel || specOrTitle || tr('Ayuda rápida', 'Quick help'),
      };

  return h(
    'button',
    {
      type: 'button',
      class: 'fin-help-q-btn',
      title: spec.tooltip,
      'aria-label': spec.tooltip,
      onPointerdown: (ev) => ev.stopPropagation(),
      onMouseenter: (ev) => {
        cancelSharedClose();
        cancelHoverOpen();
        const btnEl = ev.currentTarget;
        openHelpPopover(spec, btnEl, { immediateLock: false });
      },
      onFocus: (ev) => {
        cancelSharedClose();
        cancelHoverOpen();
        openHelpPopover(spec, ev.currentTarget, { immediateLock: false });
      },
      onMouseleave: () => {
        cancelHoverOpen();
        scheduleSharedClose(SHARED_CLOSE_GRACE_MS);
      },
      onClick: (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        cancelHoverOpen();
        const rootEntry = _tooltipStack[0];
        if (rootEntry && rootEntry.anchorEl === ev.currentTarget && rootEntry.locked) {
          closeHelpPopover();
          return;
        }
        openHelpPopover(spec, ev.currentTarget, { immediateLock: true });
      },
    },
    '?'
  );
}

/**
 * Vincula una tarjeta explicativa EU5 al pasar el cursor (sin bloquear el clic ni tapar menús desplegables).
 */
export function attachHelpTooltip(targetEl, specOrFn, opts = {}) {
  if (!targetEl || typeof targetEl.addEventListener !== 'function') return targetEl;
  const resolveSpec = () => (typeof specOrFn === 'function' ? specOrFn() : specOrFn) || {};
  const canShowFn = typeof opts?.canShow === 'function' ? opts.canShow : null;
  let hoverDelayId = 0;
  let isHovered = false;
  const clearHoverDelay = () => {
    if (hoverDelayId) {
      window.clearTimeout(hoverDelayId);
      hoverDelayId = 0;
    }
  };
  targetEl.addEventListener('pointerdown', () => {
    isHovered = false;
    clearHoverDelay();
    cancelHoverOpen();
    closeHelpPopover();
  });
  targetEl.addEventListener('click', () => {
    isHovered = false;
    clearHoverDelay();
    cancelHoverOpen();
    closeHelpPopover();
  });
  targetEl.addEventListener('mouseenter', () => {
    if (canShowFn && !canShowFn()) return;
    isHovered = true;
    cancelSharedClose();
    cancelHoverOpen();
    clearHoverDelay();
    hoverDelayId = window.setTimeout(() => {
      hoverDelayId = 0;
      if (!isHovered) return;
      if (canShowFn && !canShowFn()) return;
      openHelpPopover(resolveSpec(), targetEl, { immediateLock: false });
    }, 620);
  });
  targetEl.addEventListener('mouseleave', () => {
    isHovered = false;
    clearHoverDelay();
    cancelHoverOpen();
    scheduleSharedClose(SHARED_CLOSE_GRACE_MS);
  });
  targetEl.addEventListener('blur', () => {
    clearHoverDelay();
    cancelHoverOpen();
    scheduleSharedClose(SHARED_CLOSE_GRACE_MS);
  });
  return targetEl;
}
