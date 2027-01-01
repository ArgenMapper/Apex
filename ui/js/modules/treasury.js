/**
 * AEGIS — Módulo 03: Finanzas Humanas y Pro
 * 3 Niveles de Experiencia (Bajo / Medio / Alto) · Simulador de Meta y Ahorro ·
 * TC en Vivo · CRUD completo de Cuentas y Categorías · Zero Scroll-Jump.
 */

import { area3dIconSvg, clear, h, iconSvg, svg, withPreservedScroll } from '../dom.js';
import {
  animateCountUpTree,
  attachInteractive3dTilt,
  attachLiveTelemetryEffects,
  mountParticleMorph,
} from '../components/kinetics.js';
import { callCopyToClipboard, callFetchMarketData } from '../bridge-client.js';
import {
  bus,
  convertCentsToUsdCents,
  dispatchAction,
  evaluateMathExpr,
  formatBimonetaryCents,
  formatCents,
  formatUsdCents,
  getBimonetaryConfig,
  getUiPrefs,
  isBentoLayout,
  isProMode,
  parseMoneyInputToCents,
  store,
  term,
} from '../state.js';
import { closeModal, confirmModal, isModalOpen, openModal } from '../components/modal.js';
import { hideTooltip, moveTooltip, showTooltip } from '../components/tooltip.js';
import { showToast } from '../components/toast.js';
import { getUnifiedContacts, openFriendProfileModal, openUnifiedContactModal } from './contacts.js';
import {
  buildFinanceVNextOverview,
  buildPhysicalAssetsKpiCard,
  computeNetWorthBreakdown,
  openMonthlyClosingModal,
} from './finances/vnext-overview.js';
import { buildStockPantryView } from './finances/stock.js';
import { openUnifiedCalendarModal } from './unified-calendar.js';
import {
  buildCurrentMonthOpeningStrip,
  computeMonthCarryover,
  currentCalendarYm,
  formatYmLabel,
  maybeTriggerAutoMonthRollover,
} from './finances/monthly-archive.js';
import {
  computePlatformConsumptionStats,
  countMediaTitlesForPlatform,
  detectPlatformFromServiceName,
  getAllSuggestedPlatforms,
  getSharedPlatforms,
  slugifyPlatformId,
} from './finances/platform-bridge.js';
import {
  financeIconSvg,
  getLocaleCode,
  isEn,
  safeInt,
  safeNum,
  scheduleChartAnim,
  trText,
} from './finances/icons.js';
import {
  getActiveChartTheme,
  getChartSeriesColor,
  resolveChartCategoryColor,
} from './finances/chart-themes.js';
import {
  buildEChartBars,
  buildEChartDonut,
  buildEChartGauge,
  buildEChartLineArea,
  buildEChartRadar,
  disposeAllEChartsIn,
  refreshAllEChartsThemeTokens,
} from './finances/echarts-bridge.js';
import {
  buildDueDayHelpBtn,
  buildHelpQBtn,
  openDueDayExplainModal,
  openFinanceExplainModal,
} from './finances/explain.js';
import {
  INCOME_CLASSES,
  buildIncomeRulesConfigPanel,
  computeClassifiedMonthIncomes,
  computeFixedCoverageMetrics,
  getIncomeClassLabel,
  getNormalizedIncomeRules,
  resolveTxIncomeClass,
} from './finances/income-rules.js';
import { openEditablePayslipModal } from './finances/payslip-modal.js';
import { renderVariableActivityDailySection } from './finances/daily-cashflow.js';
import { renderLoansAndAutoPlansPanel } from './finances/loans-breakdown.js';
import {
  buildMonthFormulaBanner,
  buildQuickMonthSheetCard,
  exportFinanceWorkbookXlsx,
  saveCsvNativeWithDialog,
} from './finances/quick-sheet.js';
import {
  buildDebtsOverviewAndCharts,
  buildFinance3dSubNavBar,
  buildInvestmentsOverviewAndCharts,
  buildObligations3dSubNavBar,
  buildPendingConfirmationStrip,
  computeNetWorthSummary,
} from './finances/obligations-hub.js';
import {
  buildSalaryAndIncomeHub,
  computeWorkingHoursMetrics,
  formatExpenseWorkHoursTooltip,
} from './finances/salary-income-hub.js';
import { buildDollarHub } from './finances/dollar-hub.js';
import {
  buildDailySafeCapCard,
  buildPaydayMismatchAlert,
  buildSharedDebtsCard,
  computeTotalPendingMonthCommitmentsCents,
} from './finances/daily-tools.js';

let _activeMovementsViewFilter = 'all'; // 'all' | 'ledger' | 'shared' | 'fixed'
let _activeDebtsViewFilter = 'all'; // 'all' | 'loans' | 'installments'
let _ledgerViewMode = 'grouped'; // 'grouped' | 'list'
const _expandedLedgerCats = new Set();

function getActiveFinanceProfile() {
  return String(store.commandState?.operator?.finance_profile || 'professional') === 'student'
    ? 'student'
    : 'professional';
}

function isRealConsumptionExpense(tx) {
  return Boolean(tx && !tx.deleted_at && tx.kind === 'expense' && tx.is_reimbursement !== true);
}

/**
 * Fórmula exacta unificada de Colchón de Fijos:
 * Liquidez real disponible (suma de billeteras líquidas NO tarjeta de crédito convertidas a moneda base)
 * ÷ Gastos fijos mensuales reales (recurrentes fijos + boletas activas del mes + cuotas/préstamos sin duplicar).
 */
function computeRealFixedRunway(tr, subAccounts, accountBalances, anchorYm, scopedRecurring = [], scopedInstallments = []) {
  const bimonCfg = getBimonetaryConfig();
  const usdRate = Math.max(1, Number(bimonCfg?.usdRate || tr?.usd_rate || 1));

  const liquidWallets = [];
  let liquidAvailableCents = 0;
  (subAccounts || []).forEach((acc) => {
    if (!acc || acc.archived) return;
    // Ajuste #2: Excluir explícitamente cuentas marcadas como tarjeta de crédito
    if (acc.is_credit_card === true || acc.type === 'credit_card') return;
    if (_selectedAccountFilter !== 'all' && acc.id !== _selectedAccountFilter) return;
    const rawBal = safeInt(accountBalances?.[acc.id], 0);
    const cur = String(acc.currency || 'ARS').toUpperCase();
    const baseCents = cur === 'USD' ? Math.round(rawBal * usdRate) : rawBal;
    if (baseCents > 0) liquidAvailableCents += baseCents;
    liquidWallets.push({ id: acc.id, name: acc.name || acc.id, currency: cur, rawCents: rawBal, baseCents });
  });

  // Gastos fijos mensuales reales sin doble conteo entre recurrentes, boletas y cuotas/préstamos
  const recItems = (Array.isArray(scopedRecurring) ? scopedRecurring : []).filter(
    (r) => r && !r.deleted_at && r.active !== false && r.kind === 'expense'
  );
  const recNames = new Set(recItems.map((r) => String(r.title || r.name || r.concept || '').trim().toLowerCase()).filter(Boolean));
  const recurringFixedCents = recItems.reduce((s, r) => s + Math.max(0, computeMonthlyEquivalentCents(r)), 0);

  const activeObls = (Array.isArray(tr?.obligations) ? tr.obligations : []).filter((o) => {
    if (!o || o.deleted_at || o.status === 'completed') return false;
    if (!isObligationIncludedInFixed(o, anchorYm)) return false;
    if (_selectedAccountFilter !== 'all' && o.account_id && o.account_id !== _selectedAccountFilter) return false;
    // Evitar doble conteo si una boleta tiene el mismo nombre exacto que un recurrente ya sumado
    const nm = String(o.name || o.title || '').trim().toLowerCase();
    if (nm && recNames.has(nm)) return false;
    return true;
  });
  const obligationsFixedCents = activeObls.reduce((s, o) => s + Math.max(0, safeInt(o.amount_cents, 0)), 0);

  const activeInst = (Array.isArray(scopedInstallments) ? scopedInstallments : []).filter(
    (inst) => inst && !inst.deleted_at && safeInt(inst.paid_cuotas, 0) < Math.max(1, safeInt(inst.total_cuotas, 1))
  );
  const installmentsFixedCents = activeInst.reduce((s, inst) => s + Math.max(0, safeInt(inst.cuota_cents, 0)), 0);

  const activeLoans = (Array.isArray(tr?.loans) ? tr.loans : []).filter(
    (ln) => ln && !ln.deleted_at && ln.status !== 'paid_off' && safeInt(ln.remaining_installments, 0) > 0
  );
  const loansFixedCents = activeLoans.reduce(
    (s, ln) => s + Math.max(0, safeInt(ln.monthly_payment_cents || ln.cuota_cents, 0)),
    0
  );

  const monthlyFixedCents = recurringFixedCents + obligationsFixedCents + installmentsFixedCents + loansFixedCents;
  const monthsCovered = monthlyFixedCents > 0 ? Math.max(0, liquidAvailableCents) / monthlyFixedCents : 0;

  return {
    liquidAvailableCents,
    monthlyFixedCents,
    recurringFixedCents,
    obligationsFixedCents,
    installmentsFixedCents,
    loansFixedCents,
    monthsCovered,
    liquidWallets,
  };
}
import { buildSalaryVsInflationCard, renderAnnualProvisionsAndSacSection } from './finances/worker-tools.js';
import {
  BUSINESS_DAY_ORDINAL_OPTIONS,
  BUSINESS_DAYS_BEFORE_EOM_OPTIONS,
  RECURRING_ORDINAL_OPTIONS,
  RECURRING_WEEKDAY_NAMES,
  RECURRING_WEEKDAY_NAMES_EN,
  addDaysIso,
  addMonthsToYm,
  buildMonthOffsetYm,
  clampDayForYm,
  computeMonthlyEquivalentCents,
  diffMonthsYm,
  formatRecurringScheduleLabel,
  isObligationActiveForYm,
  isObligationIncludedInFixed,
  isoDateForYmDay,
  listRecurringDatesForYm,
  monthLabelEs,
  resolveObligationDueDateForYm,
  resolveRecurringDateForYm,
  todayIsoDate,
} from './finances/calendar-math.js';
import {
  buildConsolidatedTreasurySnapshot,
  buildFinanceProfileBar,
  isConsolidatedFinanceActive,
  setConsolidatedFinanceActive,
} from './finances/profiles.js';
import {
  buildBudgetVsInflationCard,
  buildPersonalIpcChartCard,
  buildSectorEvolutionChartCard,
} from './finances/inflation-charts.js';
import {
  buildBiSolvencyKpiStrip,
  buildFixedVsFixedBiChart,
  buildLiquidityRunwayBiChart,
  buildWealthCompositionBiChart,
  buildWhatIfSimulatorCard,
  computePendingFixedFlowsForMonth,
} from './finances/bi-charts.js';
import { openBankImportModal } from './finances/bank-import-modal.js';

export {
  computeMonthlyEquivalentCents,
  formatRecurringScheduleLabel,
  isObligationActiveForYm,
  isObligationIncludedInFixed,
  listRecurringDatesForYm,
  resolveRecurringDateForYm,
  todayIsoDate,
};

let _activeFinanceTab = 'wallet'; // 'wallet' | 'movements' | 'budget' | 'obligations' | 'inflation' | 'church' | 'shop'
let _activeWalletSubView = 'panel'; // 'panel' | 'bi'
let _activeMovementsSubView = 'ledger'; // 'ledger' | 'calendar' | 'salary'
let _activeObligationsSubView = 'bills'; // 'bills' | 'debts' | 'investments'
let _activeInflationSubView = 'ipc'; // 'ipc' | 'dollar'
let _biActiveSection = 'all'; // 'all' | 'summary' | 'charts'
let _treasuryRenderRaf = 0;
let _treasuryPendingRender = null;
let _lastTreasuryContainer = null;
let _lastTreasuryTabParams = {};

if (typeof window !== 'undefined') {
  window.__aegisRefreshChartsTheme = () => {
    refreshAllEChartsThemeTokens();
    if (store.activeView === 'treasury' && _lastTreasuryContainer && _lastTreasuryContainer.isConnected) {
      scheduleTreasuryRender(_lastTreasuryContainer, _lastTreasuryTabParams);
    }
  };
  window.__aegisOnProfileModulePrefsChanged = ({ isReligious } = {}) => {
    if (isReligious === false && _activeFinanceTab === 'church') {
      _activeFinanceTab = 'wallet';
      _activeWalletSubView = 'panel';
      _lastTreasuryTabParams = { ..._lastTreasuryTabParams, subTab: 'wallet', walletTab: 'panel' };
      bus.emit('treasury.subtab', { subTab: 'wallet', skipRender: true });
      window.__aegisRebuildSidebar?.();
    }
    if (store.activeView === 'treasury' && _lastTreasuryContainer && _lastTreasuryContainer.isConnected) {
      scheduleTreasuryRender(_lastTreasuryContainer, _lastTreasuryTabParams);
    }
  };
}

function scheduleTreasuryRender(container, tabParams = {}) {
  if (store.activeView !== 'treasury') return;
  _treasuryPendingRender = { container, tabParams };
  if (_treasuryRenderRaf || typeof window === 'undefined') {
    if (typeof window === 'undefined') renderTreasuryModule(container, tabParams);
    return;
  }
  _treasuryRenderRaf = window.requestAnimationFrame(() => {
    _treasuryRenderRaf = 0;
    const job = _treasuryPendingRender;
    _treasuryPendingRender = null;
    if (store.activeView === 'treasury' && job && job.container && job.container.isConnected) {
      renderTreasuryModule(job.container, job.tabParams);
    }
  });
}
let _lastRenderedTreasurySubTab = '';
let _softRefreshActive = false;
let _treasuryBusBound = false;
let _recurringAutoSyncDone = false;
let _walletSectionFilter = 'all'; // 'all' | 'overview' | 'automation' | 'investments'
let _activeInvModality = 'activos'; // 'activos' | 'plazo_fijo' | 'remunerada' | 'installments'
let _selectedAccountFilter = 'all'; // 'all' | account id
let _flowChartGranularity = 'daily'; // 'daily' | 'monthly'
let _obligationsFilter = 'all'; // 'all' | 'pending' | 'paid'
let _obligationsCatFilter = 'all'; // 'all' | obligation category id
let _editingObligationId = null;
let _inflationAdjustTarget = 'budgets'; // 'budgets' | 'goals' | 'recurring' | 'obligations'
let _inflationRatePreset = 'latest'; // 'latest' | '3m' | '6m' | 'yoy' | 'sector' | 'custom'
let _inflationSelectedSector = 'general';
let _inflationSectorChartId = 'alimentos';
let _inflationCalcHorizon = '12m'; // '12m' | '24m' | '36m' | '60m' | 'month'
let _inflationCustomPct = 0;
let _inflationCalcMode = 'forward'; // 'forward' | 'historical'
let _inflationRefreshing = false;
let _txSearchQuery = '';
let _ledgerVisibleLimit = 40;
let _txMonthFilter = 'all';
let _txCategoryFilter = 'all';
let _selectedBentoChartId = 'inflow';
let _bentoMonthHighlight = '';
let _bentoCategoryHighlight = '';
let _finCalMonth = todayIsoDate().slice(0, 7); // 'YYYY-MM'
let _finCalSelectedDate = todayIsoDate(); // 'YYYY-MM-DD'
let _svgGradSeq = 0;
let _deferredMarketTimer = 0;
let _kineticsQueued = false;
let _renderCache = null;

function beginTreasuryRenderCache(tr, subAccounts) {
  const cats = typeof getCategories === 'function' ? getCategories(tr) : [];
  const accs = Array.isArray(subAccounts) ? subAccounts : typeof getSubAccounts === 'function' ? getSubAccounts(tr) : [];
  const catById = new Map();
  const catByName = new Map();
  for (const c of cats) {
    if (!c) continue;
    if (c.id) catById.set(c.id, c);
    if (c.name) catByName.set(String(c.name).toLowerCase(), c);
  }
  const accById = new Map();
  const accByLower = new Map();
  for (const a of accs) {
    if (!a) continue;
    if (a.id) {
      accById.set(a.id, a);
      accByLower.set(String(a.id).toLowerCase(), a);
    }
    if (a.name) accByLower.set(String(a.name).toLowerCase(), a);
  }
  _renderCache = { tr, cats, accs, catById, catByName, accById, accByLower };
}

function endTreasuryRenderCache() {
  _renderCache = null;
}

const _selectedTxIds = new Set();
const _finExplicitState = new Map();
const _quickGoalProjState = {
  goalName: 'Fondo Objetivo',
  targetAmount: 600000,
  savedAmount: 120000,
  monthlyAdd: 80000,
  initializedFromGoals: false,
};

const _FIN_COLLAPSED_STORAGE_KEY = 'aegis_fin_collapsed_v1';
function loadFinCollapsedSet() {
  try {
    const raw = window.localStorage?.getItem(_FIN_COLLAPSED_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}
const _finCollapsedPanels = loadFinCollapsedSet();
function saveFinCollapsedSet() {
  try {
    window.localStorage?.setItem(_FIN_COLLAPSED_STORAGE_KEY, JSON.stringify(Array.from(_finCollapsedPanels)));
  } catch {
    /* noop */
  }
}
function isFinPanelFolded(panelId, defaultFolded = false) {
  if (!panelId) return false;
  if (_finExplicitState.has(panelId)) return Boolean(_finExplicitState.get(panelId));
  if (_finCollapsedPanels.has(panelId)) return true;
  return Boolean(defaultFolded);
}
function setFinPanelFolded(panelId, folded, onToggle) {
  if (!panelId) return;
  _finExplicitState.set(panelId, Boolean(folded));
  if (folded) _finCollapsedPanels.add(panelId);
  else _finCollapsedPanels.delete(panelId);
  saveFinCollapsedSet();
  if (typeof onToggle === 'function') onToggle();
}
function getActiveFinanceLayoutMode() {
  return 'bento';
}

function buildChartExpandBtn(title, bodyBuilder) {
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
        openModal({
          title,
          width: '760px',
          body,
        });
      },
    },
    financeIconSvg('maximize', 11),
    trText('Ampliar', 'Expand')
  );
}

function organizeFoldableFinanceBlocks(entries, _onToggle, options = {}) {
  // Estándar visual Ronda 22: Cero acordeones "Plegar" y cero "cuadro dentro de cuadro".
  // Encabezado limpio exterior arriba de cada tarjeta Bento (estilo Agenda Operativa) manteniendo data-fin-panel-id.
  const layoutKind =
    options?.layout === 'bento-grid' || (options?.layout !== 'stack' && isBentoLayout())
      ? 'bento-grid'
      : 'stack';
  const leftSet = new Set(Array.isArray(options?.leftIds) ? options.leftIds : []);
  const rightSet = new Set(Array.isArray(options?.rightIds) ? options.rightIds : []);
  const wrappedItems = [];

  for (const item of entries) {
    if (!item || !item.node) continue;
    if (!item.id) {
      wrappedItems.push({ item, node: item.node });
      continue;
    }
    const accent = item.color || 'var(--accent-primary, #38BDF8)';
    const showOutHeader = item.hideHeader !== true && Boolean(item.title);
    const wrap = h(
      'section',
      {
        class: 'fin-section-wrap',
        dataset: { finPanelId: item.id, finSection: item.id },
      },
      showOutHeader
        ? h(
            'div',
            { class: 'fin-section-out-head' },
            h(
              'div',
              { class: 'fin-section-out-title' },
              h(
                'span',
                {
                  class: 'fin-section-out-ico',
                  style: { color: accent },
                },
                financeIconSvg(item.icon || 'layers', 18, '3d')
              ),
              h('span', { class: 'fin-section-out-text' }, item.title),
              item.kpi ? h('span', { class: 'fin-section-out-kpi mono' }, item.kpi) : null
            )
          )
        : null,
      h('div', { class: 'fin-section-body' }, item.node)
    );
    wrappedItems.push({ item, node: wrap });
  }

  const isTopSummaryItem = (it) =>
    it.slot === 'top' ||
    (typeof it.id === 'string' && /(summary|explain|insights|overview)$/i.test(it.id));

  if (layoutKind === 'bento-grid') {
    const topFull = [];
    const leftNodes = [];
    const rightNodes = [];
    const bottomFull = [];
    for (const entry of wrappedItems) {
      const it = entry.item;
      if (isTopSummaryItem(it)) {
        topFull.push(entry.node);
      } else if (it.fullWidth || (!it.id && !it.slot)) {
        bottomFull.push(entry.node);
      } else if (it.slot === 'left' || (it.id && leftSet.has(it.id))) {
        leftNodes.push(entry.node);
      } else if (it.slot === 'right' || (it.id && rightSet.has(it.id))) {
        rightNodes.push(entry.node);
      } else if (leftNodes.length <= rightNodes.length) {
        leftNodes.push(entry.node);
      } else {
        rightNodes.push(entry.node);
      }
    }
    const gridNode =
      leftNodes.length > 0 && rightNodes.length > 0
        ? h(
            'div',
            { class: 'fin-bento-2col-grid is-fin-mode-bento', dataset: { finBento2Col: '1', finSubviewMode: 'bento' } },
            h('div', { class: 'fin-bento-2col-left' }, ...leftNodes),
            h('div', { class: 'fin-bento-2col-right' }, ...rightNodes)
          )
        : leftNodes.length > 0 || rightNodes.length > 0
          ? h('div', { class: 'fin-bento-1col-fallback', dataset: { finSubviewMode: 'bento' } }, ...leftNodes, ...rightNodes)
          : null;
    return [...topFull, gridNode, ...bottomFull].filter(Boolean);
  }
  return wrappedItems.map((e) => e.node);
}

const INK_EMERALD = 'var(--ink-emerald, var(--accent-emerald, #059669))';
const INK_DANGER = 'var(--accent-danger, #C81E1E)';
const INK_CYAN = 'var(--ink-cyan, var(--accent-cyan, #0369A1))';
const INK_AMBER = 'var(--ink-amber, var(--accent-amber, #B45309))';

function nextSvgId(prefix = 'svg-grad') {
  _svgGradSeq += 1;
  return `${prefix}-${_svgGradSeq}`;
}

const DEFAULT_AR_INFLATION_SECTORS = Object.freeze([
  { id: 'general', label: 'Nivel General IPC', labelEn: 'Headline CPI', latest_pct: 2.3, interannual_pct: 29.5 },
  { id: 'vivienda', label: 'Vivienda, agua, luz y gas', labelEn: 'Housing, water, power & gas', latest_pct: 3.1, interannual_pct: 42.0 },
  { id: 'educacion', label: 'Educación', labelEn: 'Education', latest_pct: 2.9, interannual_pct: 35.0 },
  { id: 'transporte', label: 'Transporte', labelEn: 'Transport', latest_pct: 2.6, interannual_pct: 32.0 },
  { id: 'alimentos', label: 'Alimentos y bebidas', labelEn: 'Food & beverages', latest_pct: 2.4, interannual_pct: 31.0 },
  { id: 'salud', label: 'Salud', labelEn: 'Healthcare', latest_pct: 2.2, interannual_pct: 29.0 },
  { id: 'restaurantes', label: 'Restaurantes y hoteles', labelEn: 'Restaurants & hotels', latest_pct: 2.1, interannual_pct: 28.0 },
  { id: 'bienes_varios', label: 'Bienes y servicios varios', labelEn: 'Misc. goods & services', latest_pct: 2.0, interannual_pct: 27.0 },
  { id: 'equipamiento', label: 'Equipamiento del hogar', labelEn: 'Home furnishings', latest_pct: 1.8, interannual_pct: 24.0 },
  { id: 'recreacion', label: 'Recreación y cultura', labelEn: 'Recreation & culture', latest_pct: 1.7, interannual_pct: 23.0 },
  { id: 'indumentaria', label: 'Prendas de vestir y calzado', labelEn: 'Apparel & footwear', latest_pct: 1.5, interannual_pct: 18.0 },
  { id: 'bebidas', label: 'Bebidas alcohólicas y tabaco', labelEn: 'Alcohol & tobacco', latest_pct: 1.4, interannual_pct: 21.0 },
]);

function buildInflationCalculatorSection(formatMoney = (c) => formatCents(c)) {
  const inf = _marketState.inflation || {};
  const latestGeneral = Number(inf.latest?.valor);
  const rawSectors = Array.isArray(inf.sectors) && inf.sectors.length > 0
    ? inf.sectors.map((s) => {
        const defMatch = DEFAULT_AR_INFLATION_SECTORS.find((d) => d.id === s.id);
        return {
          ...s,
          name: isEn() ? (s.labelEn || defMatch?.labelEn || s.label || s.name || s.id) : (s.label || s.name || s.id),
        };
      })
    : DEFAULT_AR_INFLATION_SECTORS.map((s) => ({
        ...s,
        name: isEn() ? s.labelEn : s.label,
        latest_pct: s.id === 'general' && Number.isFinite(latestGeneral) ? latestGeneral : s.latest_pct,
      }));
  const sortedSectors = [...rawSectors].sort((a, b) => Number(b.latest_pct || 0) - Number(a.latest_pct || 0));

  let selectedSectorId = sortedSectors.find((s) => s.id === 'general' || s.id === 'nivel_general')?.id || sortedSectors[0]?.id || 'general';
  let baseAmountPesos = 100000;
  let monthsCount = 6;

  const inAmount = h('input', {
    type: 'number',
    class: 'input mono',
    min: '0',
    step: '1000',
    value: String(baseAmountPesos),
  });
  const selSector = h(
    'select',
    { class: 'select' },
    ...sortedSectors.map((sec) =>
      h('option', { value: sec.id, selected: sec.id === selectedSectorId }, `${sec.name} (${Number(sec.latest_pct || 0).toFixed(1)}%/${trText('mes', 'mo')})`)
    )
  );
  const selMonths = h(
    'select',
    { class: 'select mono' },
    ...[1, 2, 3, 6, 9, 12, 18, 24].map((m) =>
      h('option', { value: String(m), selected: m === monthsCount }, `${m} ${m === 1 ? trText('mes', 'month') : trText('meses', 'months')}`)
    )
  );

  const statRate = h('strong', { class: 'inf-calc-stat-value' }, '—');
  const statAdjusted = h('strong', { class: 'inf-calc-stat-value' }, '—');
  const statLoss = h('strong', { class: 'inf-calc-stat-value' }, '—');
  const sectorsWrap = h('div', { class: 'inf-sectors-bars' });

  const recalc = () => {
    const sec = sortedSectors.find((s) => s.id === selectedSectorId) || sortedSectors[0];
    const monthlyPct = Math.max(0, Number(sec?.latest_pct || 0));
    const factor = Math.pow(1 + monthlyPct / 100, monthsCount);
    const compoundedPct = (factor - 1) * 100;
    const adjustedCents = Math.round(baseAmountPesos * 100 * factor);
    const realPurchasingCents = Math.round((baseAmountPesos * 100) / Math.max(1, factor));
    const lossPct = ((1 - 1 / Math.max(1, factor)) * 100);

    statRate.textContent = `+${compoundedPct.toFixed(1)}% ${trText('acum.', 'cumul.')}`;
    statAdjusted.textContent = formatMoney(adjustedCents);
    statAdjusted.style.color = INK_AMBER;
    statLoss.textContent = `${formatMoney(realPurchasingCents)} (-${lossPct.toFixed(1)}%)`;
    statLoss.style.color = INK_DANGER;

    clear(sectorsWrap);
    const maxPct = Math.max(0.5, ...sortedSectors.map((s) => Number(s.latest_pct || 0)));
    sortedSectors.forEach((row) => {
      const pct = Math.max(0, Number(row.latest_pct || 0));
      const w = Math.max(6, Math.min(100, Math.round((pct / maxPct) * 100)));
      const isSelected = row.id === selectedSectorId;
      const isGeneral = row.id === 'general' || row.id === 'nivel_general';
      const fillColor = isGeneral ? '#38BDF8' : pct >= 2.8 ? '#F87171' : pct >= 2.1 ? '#FBBF24' : '#34D399';
      const rowEl = h(
        'div',
        {
          class: `inf-sector-row${isSelected ? ' is-selected' : ''}`,
          role: 'button',
          tabindex: '0',
          onClick: () => {
            selectedSectorId = row.id;
            selSector.value = row.id;
            recalc();
          },
          onMouseEnter: (ev) => {
            const ia = Number.isFinite(Number(row.interannual_pct)) ? ` · ${trText('Interanual', 'YoY')}: ${Number(row.interannual_pct).toFixed(1)}%` : '';
            showTooltip(`${row.name}: ${pct.toFixed(1)}% ${trText('mensual', 'monthly')}${ia}`, ev.clientX, ev.clientY);
          },
          onMouseMove: (ev) => moveTooltip(ev.clientX, ev.clientY),
          onMouseLeave: () => hideTooltip(),
        },
        h('span', { class: 'inf-sector-name', style: isGeneral ? { fontWeight: '700', color: '#38BDF8' } : null }, row.name),
        h('div', { class: 'inf-sector-track' }, h('div', { class: 'inf-sector-fill', style: { width: `${w}%`, background: fillColor } })),
        h('span', { class: 'inf-sector-val' }, `${pct.toFixed(1)}%`)
      );
      sectorsWrap.appendChild(rowEl);
    });
  };

  inAmount.addEventListener('input', () => {
    baseAmountPesos = Math.max(0, Number(inAmount.value) || 0);
    recalc();
  });
  selSector.addEventListener('change', () => {
    selectedSectorId = selSector.value;
    recalc();
  });
  selMonths.addEventListener('change', () => {
    monthsCount = Math.max(1, safeInt(selMonths.value, 6));
    recalc();
  });
  recalc();

  const sourceTag = inf.sectors_source === 'indec_datos_gob_ar'
    ? `INDEC ${trText('Nacional', 'National')} (${inf.sectors_date || inf.latest?.fecha || trText('último dato', 'latest')})`
    : trText('INDEC Referencia', 'INDEC Baseline');

  return h(
    'section',
    { class: 'visual-section-card', id: 'fin-inflation-calc-section' },
    h(
      'div',
      { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' } },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '10px', minWidth: '0', flex: '1' } },
        h(
          'span',
          { style: { width: '32px', height: '32px', borderRadius: '9px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(251, 191, 36, 0.16)', color: '#FBBF24', flexShrink: '0' } },
          financeIconSvg('percent', 16)
        ),
        h(
          'div',
          { style: { minWidth: '0' } },
          h(
            'h2',
            { style: { fontSize: '16px', fontWeight: '800', color: 'var(--text-primary)', margin: '0', display: 'inline-flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' } },
            trText('Calculadora de Inflación Argentina & Sectores (INDEC)', 'Argentina Inflation & Sector Calculator (INDEC)'),
            buildHelpQBtn({
              title: trText('¿Para qué sirve la Calculadora de Inflación?', 'What is the Inflation Calculator for?'),
              explanation: trText(
                'Calcula cuánto pierde poder de compra un monto con el tiempo o cuánto dinero equivaldría en el futuro/pasado según la inflación oficial mensual o de un sector puntual (Alimentos, Vivienda, Transporte).',
                'Calculates how much purchasing power an amount loses over time, or translates historical and future prices using official monthly headline CPI or a specific sector (Food, Housing, Transport).'
              ),
              formula: trText(
                'Puedes alternar entre "Nivel General" o un rubro específico para comparar qué sube más rápido en tu presupuesto real.',
                'Switch between Headline CPI and a specific sector to see which expenses are accelerating fastest.'
              ),
            })
          ),
          h(
            'div',
            { class: 'sub-hint' },
            `${trText('Proyección compuesta mensual por rubro oficial · Último IPC General', 'Monthly compounded projection by official sector · Latest Headline CPI')}: ${Number.isFinite(latestGeneral) ? `${latestGeneral.toFixed(1)}%` : '2.3%'}${Number.isFinite(Number(inf.interannual_pct)) ? ` · ${trText('Interanual', 'YoY')} ${Number(inf.interannual_pct).toFixed(1)}%` : ''}`
          )
        )
      ),
      h('span', { class: 'tag cyan mono', style: { flexShrink: '0' } }, sourceTag)
    ),
    h(
      'div',
      { class: 'inf-calc-grid' },
      h(
        'div',
        { class: 'inf-calc-card' },
        h(
          'div',
          { class: 'fin-form-grid' },
          h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Monto actual ($)', 'Current amount ($)')), inAmount),
          h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Sector / Índice', 'Sector / Index')), selSector),
          h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Horizonte', 'Horizon')), selMonths)
        ),
        h(
          'div',
          { class: 'inf-calc-results' },
          h('div', { class: 'inf-calc-stat' }, h('span', { class: 'inf-calc-stat-label' }, trText('Inflación acumulada', 'Cumulative inflation')), statRate),
          h('div', { class: 'inf-calc-stat' }, h('span', { class: 'inf-calc-stat-label' }, trText('Equivalente ajustado', 'Adjusted equivalent')), statAdjusted),
          h('div', { class: 'inf-calc-stat' }, h('span', { class: 'inf-calc-stat-label' }, trText('Poder de compra real', 'Real purchasing power')), statLoss)
        ),
        h('span', { class: 'sub-hint' }, trText('Hacé clic en cualquier sector de la derecha para aplicar su variación mensual exacta al cálculo.', 'Click any sector on the right to apply its exact monthly rate to the calculation.'))
      ),
      h(
        'div',
        { class: 'inf-sectors-card' },
        h(
          'div',
          { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' } },
          h('strong', { style: { fontSize: '13px', color: 'var(--text-primary)' } }, trText('Variación Mensual por Sector (IPC Nacional)', 'Monthly Change by Sector (National CPI)')),
          h('span', { class: 'sub-hint' }, `${sortedSectors.length} ${trText('rubros', 'sectors')}`)
        ),
        sectorsWrap
      )
    )
  );
}

function openInflationCalculatorModal() {
  openModal({
    title: trText('Calculadora de Inflación Argentina & Sectores INDEC', 'Argentina Inflation & Sector Calculator (INDEC)'),
    width: '820px',
    body: buildInflationCalculatorSection((c) => formatCents(c)),
    footer: [h('button', { type: 'button', class: 'btn btn-primary', onClick: () => closeModal() }, trText('Cerrar', 'Close'))],
  });
}

/**
 * Renderiza una fila simétrica de tarjetas explicativas clicables estilo BI Personal.
 */
function renderFinanceExplainStrip(sectionTitle, hintText, cards = []) {
  if (!Array.isArray(cards) || cards.length === 0) return null;
  const countClass = `bi-insights-grid--${Math.min(6, cards.length)}`;
  const grid = h(
    'div',
    { class: `bi-insights-grid ${countClass}` },
    ...cards.map((ins) => {
      const barFill = h('div', { class: 'bi-insight-bar-fill' });
      const targetW = `${Math.max(4, Math.min(100, Math.round(ins.pct ?? 50)))}%`;
      if (isReducedAnim()) {
        barFill.style.width = targetW;
      } else {
        barFill.style.width = '0%';
        scheduleChartAnim(() => {
          barFill.style.width = targetW;
        });
      }
      return h(
        'button',
        {
          type: 'button',
          class: `bi-insight-card is-interactive ${ins.tone || 'is-info'}`,
          style: { textAlign: 'left', cursor: 'pointer' },
          onClick: () =>
            openFinanceExplainModal({
              title: ins.modalTitle || ins.title,
              subtitle: ins.subtitle || ins.title,
              explanation: ins.explanation || ins.meta,
              formula: ins.formula || '',
              items: ins.items || [],
              totalLabel: ins.totalLabel || ins.title,
            }),
        },
        h(
          'div',
          { class: 'bi-insight-head', style: { justifyContent: 'space-between' } },
          h(
            'div',
            { style: { display: 'inline-flex', alignItems: 'center', gap: '7px', minWidth: '0' } },
            h('span', { class: 'bi-insight-icon' }, financeIconSvg(ins.icon || 'sparkles', 14)),
            h('span', { class: 'bi-insight-title' }, ins.title)
          ),
          (() => {
            const qBtn = buildHelpQBtn({
              title: ins.modalTitle || ins.title,
              subtitle: ins.subtitle || ins.title,
              explanation: ins.explanation || ins.explain || ins.meta,
              formula: ins.formula || '',
              items: ins.items || [],
            });
            qBtn.addEventListener('click', (ev) => ev.stopPropagation());
            return qBtn;
          })()
        ),
        h('div', { class: 'bi-insight-kpi mono' }, ins.kpi),
        h('div', { class: 'bi-insight-bar' }, barFill),
        h('div', { class: 'bi-insight-meta' }, ins.meta),
        ins.explain ? h('div', { class: 'sub-hint', style: { fontSize: '11px', marginTop: '2px' } }, ins.explain) : null,
        h('div', { class: 'bi-insight-cta' }, h('span', null, trText('Ver explicación y detalle', 'View explanation & details')), h('span', { class: 'bi-insight-cta-arrow' }, '→'))
      );
    })
  );

  return h(
    'section',
    { class: 'fin-explain-strip' },
    h(
      'div',
      { class: 'fin-explain-head' },
      h('span', { class: 'fin-explain-title' }, h('span', { style: { color: '#38BDF8', display: 'inline-flex' } }, financeIconSvg('sparkles', 14)), sectionTitle),
      h('span', { class: 'fin-explain-hint' }, hintText || trText('Tocá cualquier tarjeta para entender cómo se calcula y ver el desglose.', 'Click any card to see how it is calculated and inspect its breakdown.'))
    ),
    grid
  );
}

function formatCompactAxis(cents) {
  const val = (Number(cents) || 0) / 100;
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  if (abs >= 1_000_000) {
    const m = abs / 1_000_000;
    return `${sign}$${m >= 10 ? m.toFixed(0) : m.toFixed(1)}M`;
  }
  if (abs >= 1_000) {
    const k = abs / 1_000;
    return `${sign}$${k >= 10 ? k.toFixed(0) : k.toFixed(1)}k`;
  }
  return `${sign}$${Math.round(abs)}`;
}

function getNiceScaleMax(rawMax, minFloor = 10000) {
  const base = Math.max(minFloor, rawMax || 0);
  const magnitude = Math.pow(10, Math.floor(Math.log10(base)));
  const norm = base / magnitude;
  let step = 1;
  if (norm <= 1.2) step = 1.2;
  else if (norm <= 1.5) step = 1.5;
  else if (norm <= 2) step = 2;
  else if (norm <= 2.5) step = 2.5;
  else if (norm <= 3) step = 3;
  else if (norm <= 4) step = 4;
  else if (norm <= 5) step = 5;
  else if (norm <= 6) step = 6;
  else if (norm <= 8) step = 8;
  else step = 10;
  return Math.max(minFloor, Math.round(step * magnitude));
}

function getAccountViewMode(tr = store.commandState?.treasury) {
  return tr?.account_view_mode === 'pills' ? 'pills' : 'cards';
}

function getCategoryViewMode(tr = store.commandState?.treasury) {
  return tr?.category_view_mode === 'compact' ? 'compact' : 'visual';
}

async function persistTreasuryViewMode(field, value, container, tabParams) {
  if (store.commandState?.treasury) {
    store.commandState.treasury[field] = value;
  }
  renderTreasuryModule(container, tabParams);
  try {
    await dispatchAction('treasury.config', { [field]: value }, { recordUndo: false });
  } catch (err) {
    showToast(err?.message || 'No se pudo guardar preferencia visual.', 'error');
  }
}

function switchFinanceSubTab(nextSubTab, container, tabParams = {}) {
  let normalized =
    nextSubTab === 'budgets'
      ? 'budget'
      : nextSubTab === 'pantry' || nextSubTab === 'despensa'
        ? 'stock'
        : nextSubTab === 'archivo' || nextSubTab === 'months' || nextSubTab === 'history'
          ? 'archive'
          : nextSubTab;
  const nextParams = { ...tabParams };
  if (normalized === 'bi') {
    normalized = 'wallet';
    _activeWalletSubView = 'bi';
    nextParams.walletTab = 'bi';
  } else if (normalized === 'calendar') {
    normalized = 'movements';
    _activeMovementsSubView = 'calendar';
    nextParams.movementsTab = 'calendar';
  }
  _activeFinanceTab = normalized;
  bus.emit('treasury.subtab', { subTab: normalized, skipRender: true });
  window.__aegisRebuildSidebar?.();
  const runUpdate =
    typeof window !== 'undefined' && typeof window.__aegisRunReactiveUpdate === 'function'
      ? window.__aegisRunReactiveUpdate
      : (fn) => fn();
  runUpdate(() => {
    renderTreasuryModule(container, { ...nextParams, subTab: normalized });
  });
}

const _marketState = {
  loading: false,
  loadedOnce: false,
  dollars: null,
  inflation: null,
  crypto: null,
  updatedAt: '',
  cached: false,
};

const _tcLiveMeta = {
  source: '',
  updatedTime: '',
  cached: false,
  loading: false,
};

const GOAL_SIM_PRESETS = Object.freeze([
  { id: 'emergency', label: 'Fondo de emergencia', labelEn: 'Emergency fund', targetARS: 2400000, targetUSD: 3000, monthlyARS: 150000, monthlyUSD: 250 },
  { id: 'travel', label: 'Viaje', labelEn: 'Travel', targetARS: 1800000, targetUSD: 2200, monthlyARS: 120000, monthlyUSD: 200 },
  { id: 'purchase', label: 'Compra / Equipo', labelEn: 'Purchase / Gear', targetARS: 1200000, targetUSD: 1500, monthlyARS: 100000, monthlyUSD: 150 },
  { id: 'custom', label: 'Personalizada', labelEn: 'Custom', targetARS: 2000000, targetUSD: 2500, monthlyARS: 120000, monthlyUSD: 200 },
]);

const _goalSimState = {
  presetId: 'emergency',
  goalName: 'Fondo de emergencia',
  currency: 'ARS', // 'ARS' | 'USD'
  targetAmount: 2400000,
  initialAmount: 0,
  monthlySave: 150000,
  annualRatePct: 35,
};

export const CATEGORY_LABELS = Object.freeze({
  survival: 'Fijos y Hogar',
  study: 'Formación',
  leisure: 'Ocio y Vida',
  investment: 'Ahorro e Inversión',
});

const CATEGORY_LABELS_EN = Object.freeze({
  survival: 'Fixed & Home',
  study: 'Learning',
  leisure: 'Leisure & Life',
  investment: 'Savings & Investing',
});

const DEFAULT_BASE_CATEGORIES = Object.freeze([
  { id: 'survival', name: 'Fijos y Hogar', icon: 'home', color: '#38BDF8', kind: 'expense' },
  { id: 'study', name: 'Formación', icon: 'book', color: '#A78BFA', kind: 'expense' },
  { id: 'leisure', name: 'Ocio y Vida', icon: 'coffee', color: '#FBBF24', kind: 'expense' },
  { id: 'investment', name: 'Ahorro e Inversión', icon: 'piggy', color: '#34D399', kind: 'both' },
]);

const BASE_CATEGORY_IDS = new Set(DEFAULT_BASE_CATEGORIES.map((c) => c.id));

const CATEGORY_COLORS = Object.freeze({
  survival: '#38BDF8',
  study: '#A78BFA',
  leisure: '#FBBF24',
  investment: '#34D399',
  general: '#94A3B8',
});

const CAT_ICON_MAP = Object.freeze({
  survival: 'home',
  study: 'book',
  leisure: 'coffee',
  investment: 'piggy',
  general: 'wallet',
});

const ASSET_TYPE_OPTIONS = Object.freeze([
  'CEDEAR',
  'Acción ARG',
  'Acción USA',
  'Cripto',
  'Bono',
  'Plazo Fijo',
]);

const CRYPTO_COINGECKO_MAP = Object.freeze({
  BTC: 'bitcoin',
  ETH: 'ethereum',
  USDT: 'tether',
  USDC: 'usd-coin',
  SOL: 'solana',
  BNB: 'binancecoin',
  XRP: 'ripple',
  ADA: 'cardano',
  DOGE: 'dogecoin',
  MATIC: 'matic-network',
  POL: 'matic-network',
  DOT: 'polkadot',
  AVAX: 'avalanche-2',
  LINK: 'chainlink',
  LTC: 'litecoin',
  DAI: 'dai',
});

const DEFAULT_SUB_ACCOUNTS = Object.freeze([
  { id: 'Banco', name: 'Banco / MercadoPago', icon: 'bank', color: '#38BDF8', initial_cents: 0 },
  { id: 'Efectivo', name: 'Efectivo', icon: 'cash', color: '#34D399', initial_cents: 0 },
  { id: 'Ahorro', name: 'Ahorro / Inversión', icon: 'piggy', color: '#A78BFA', initial_cents: 0 },
]);

const PRESET_COLOR_SWATCHES = ['#38BDF8', '#A78BFA', '#FBBF24', '#34D399', '#FB7185', '#FB923C'];

function getPresetIconChoices() {
  return [
    ['home', trText('Hogar / Fijos', 'Home / Fixed')],
    ['utensils', trText('Comida / Café', 'Food / Coffee')],
    ['car', trText('Transporte', 'Transport')],
    ['cart', trText('Supermercado', 'Groceries')],
    ['piggy', trText('Ahorro / Inversión', 'Savings / Investing')],
    ['book', trText('Formación', 'Learning')],
    ['coffee', trText('Ocio y Salidas', 'Leisure & Dining')],
    ['gamepad', trText('Entretenimiento', 'Entertainment')],
    ['briefcase', trText('Trabajo / Ingresos', 'Work / Income')],
    ['trending', trText('Inversiones', 'Investments')],
    ['heart', trText('Salud', 'Health')],
    ['zap', trText('Servicios', 'Utilities')],
    ['star', trText('Destacada', 'Featured')],
    ['wallet', trText('General', 'General')],
  ];
}

function getAccountIconChoices() {
  return [
    ['bank', trText('Banco / Virtual', 'Bank / Digital')],
    ['cash', trText('Efectivo', 'Cash')],
    ['piggy', trText('Ahorro / Reserva', 'Savings / Reserve')],
    ['wallet', trText('Billetera', 'Wallet')],
    ['briefcase', trText('Broker / Inversión', 'Broker / Investment')],
  ];
}

const KNOWN_SAFE_ICONS = new Set([
  'home',
  'book',
  'coffee',
  'piggy',
  'utensils',
  'car',
  'cart',
  'star',
  'wallet',
  'trending',
  'briefcase',
  'gamepad',
  'flame',
  'heart',
  'zap',
  'bank',
  'cash',
  'transfer',
  'dollar',
]);

function normalizeIconName(icon, fallback = 'wallet') {
  const clean = typeof icon === 'string' ? icon.trim() : '';
  return KNOWN_SAFE_ICONS.has(clean) ? clean : fallback;
}

function formatMoney(cents, options = {}) {
  const cfg = getBimonetaryConfig();
  const mode = options?.mode || (cfg.enabled ? 'usd' : 'local');
  return formatBimonetaryCents(safeInt(cents, 0), { ...options, mode });
}

function formatSecondaryEquiv(cents) {
  const cfg = getBimonetaryConfig();
  if (store.privacyMode || cfg.currency === 'USD') return '';
  const safe = safeInt(cents, 0);
  if (cfg.enabled) {
    return `≈ ${formatCents(safe)}`;
  }
  return `≈ ${formatUsdCents(convertCentsToUsdCents(safe, cfg.usdRate))}`;
}

function formatPct(pctVal, withSign = true) {
  const n = safeNum(pctVal, 0);
  const sign = withSign && n > 0 ? '+' : '';
  return `${sign}${n.toFixed(2)}%`;
}

function formatUnits(val) {
  const n = safeNum(val, 0);
  if (Number.isInteger(n)) return String(n);
  return n.toFixed(Math.abs(n) < 1 ? 6 : 2).replace(/\.?0+$/, '');
}

function formatSimMoney(units, currency = 'ARS') {
  if (store.privacyMode) return '••••';
  const safe = Math.round(safeNum(units, 0));
  const formatted = Math.abs(safe).toLocaleString(getLocaleCode());
  const sign = safe < 0 ? '-' : '';
  return currency === 'USD' ? `${sign}US$ ${formatted}` : `${sign}$ ${formatted}`;
}

function formatLocalHHMM(isoStr = '') {
  const dt = isoStr ? new Date(isoStr) : new Date();
  const valid = Number.isFinite(dt.getTime()) ? dt : new Date();
  return `${String(valid.getHours()).padStart(2, '0')}:${String(valid.getMinutes()).padStart(2, '0')}`;
}

function isReducedAnim() {
  if (_softRefreshActive) return true;
  if (typeof document !== 'undefined' && document.body?.classList?.contains('anim-reduced')) {
    return true;
  }
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    return true;
  }
  return store.config?.animations === 'reduced';
}

function isSubtleAnim() {
  if (typeof document !== 'undefined' && document.body?.classList?.contains('anim-subtle')) {
    return true;
  }
  return store.config?.animations === 'subtle';
}

export function getExperienceLevel(tr = store.commandState?.treasury) {
  const lvl = tr?.experience_level;
  return lvl === 'low' || lvl === 'medium' || lvl === 'high' ? lvl : 'medium';
}

const DEFAULT_ACCOUNT_NAMES_EN = Object.freeze({
  Banco: 'Bank / Wallet',
  Efectivo: 'Cash',
  Ahorro: 'Savings / Investments',
});

export function getSubAccounts(tr = store.commandState?.treasury) {
  if (tr && Array.isArray(tr.sub_accounts) && tr.sub_accounts.length > 0) {
    if (!isEn()) return tr.sub_accounts;
    return tr.sub_accounts.map((a) => {
      const def = DEFAULT_SUB_ACCOUNTS.find((d) => d.id === a.id);
      if (def && a.name === def.name && DEFAULT_ACCOUNT_NAMES_EN[a.id]) {
        return { ...a, name: DEFAULT_ACCOUNT_NAMES_EN[a.id] };
      }
      return a;
    });
  }
  const openCents = safeInt(tr?.opening_balance_cents, 0);
  return DEFAULT_SUB_ACCOUNTS.map((a, idx) => ({
    ...a,
    name: isEn() && DEFAULT_ACCOUNT_NAMES_EN[a.id] ? DEFAULT_ACCOUNT_NAMES_EN[a.id] : a.name,
    initial_cents: idx === 0 ? openCents : 0,
  }));
}

export function getCustomCategories(tr = store.commandState?.treasury) {
  return Array.isArray(tr?.custom_categories) ? tr.custom_categories : [];
}

function localizeCategoryName(id, rawName) {
  if (!isEn()) return rawName;
  const esDefault = CATEGORY_LABELS[id];
  if (esDefault && rawName === esDefault && CATEGORY_LABELS_EN[id]) {
    return CATEGORY_LABELS_EN[id];
  }
  return rawName;
}

export function getCategories(tr = store.commandState?.treasury) {
  if (tr && Array.isArray(tr.categories)) {
    return tr.categories.map((c) => {
      const id = String(c.id || '').trim() || 'general';
      const rawName = String(c.name || '').trim() || trText('Categoría', 'Category');
      return {
        id,
        name: localizeCategoryName(id, rawName),
        icon: normalizeIconName(c.icon, CAT_ICON_MAP[c.id] || 'star'),
        color: c.color || CATEGORY_COLORS[c.id] || '#38BDF8',
        kind: ['income', 'expense', 'both'].includes(c.kind) ? c.kind : 'both',
      };
    });
  }
  const merged = DEFAULT_BASE_CATEGORIES.map((c) => ({ ...c, name: localizeCategoryName(c.id, c.name) }));
  const seen = new Set(merged.map((c) => c.id));
  for (const cc of getCustomCategories(tr)) {
    const cid = String(cc.id || cc.name || '').trim();
    if (!cid || seen.has(cid)) continue;
    seen.add(cid);
    merged.push({
      id: cid,
      name: String(cc.name || cid).trim(),
      icon: normalizeIconName(cc.icon, 'star'),
      color: cc.color || '#A78BFA',
      kind: ['income', 'expense', 'both'].includes(cc.kind) ? cc.kind : 'both',
    });
  }
  return merged;
}

function getExpenseCategories(tr = store.commandState?.treasury) {
  const ct = getActiveChartTheme();
  const cachedCats = _renderCache && _renderCache.tr === tr ? _renderCache.cats : getCategories(tr);
  const cats = cachedCats.filter((c) => c.kind !== 'income');
  if (cats.length > 0) return cats;
  return cachedCats.length > 0
    ? cachedCats
    : [{ id: 'general', name: 'General', icon: 'wallet', color: resolveChartCategoryColor('general', null, 0, ct), kind: 'both' }];
}

function findCategoryByKey(key, tr = store.commandState?.treasury) {
  if (!key) return null;
  const clean = String(key).trim();
  if (_renderCache && _renderCache.tr === tr) {
    return _renderCache.catById.get(clean) || _renderCache.catByName.get(clean.toLowerCase()) || null;
  }
  const cats = getCategories(tr);
  return cats.find((c) => c.id === clean || c.name.toLowerCase() === clean.toLowerCase()) || null;
}

export function getAllCategoryOptions(tr = store.commandState?.treasury) {
  const ct = getActiveChartTheme();
  const cats = _renderCache && _renderCache.tr === tr ? _renderCache.cats : getCategories(tr);
  const opts = cats.map((c, idx) => {
    const isBase = BASE_CATEGORY_IDS.has(c.id);
    const resolvedCol = resolveChartCategoryColor(c.id, c.color, idx, ct);
    return {
      id: c.id,
      baseCategory: c.id,
      customCategory: isBase ? null : c.name,
      label: c.name,
      color: resolvedCol,
      icon: normalizeIconName(c.icon, 'star'),
      kind: c.kind || 'both',
      isCustom: !isBase,
      raw: c,
    };
  });
  if (!opts.some((o) => o.id === 'general')) {
    const genCol = resolveChartCategoryColor('general', null, opts.length, ct);
    opts.push({
      id: 'general',
      baseCategory: 'general',
      customCategory: null,
      label: 'General',
      color: genCol,
      icon: 'wallet',
      kind: 'both',
      isCustom: false,
      raw: { id: 'general', name: 'General', icon: 'wallet', color: genCol, kind: 'both' },
    });
  }
  return opts;
}

export function resolveTxCategoryDisplay(tx, tr = store.commandState?.treasury) {
  const ct = getActiveChartTheme();
  if (tx?.kind === 'transfer') {
    return { id: 'transfer', label: trText('Transferencia interna', 'Internal transfer'), color: ct.primary, icon: 'transfer' };
  }
  const useCache = _renderCache && _renderCache.tr === tr;
  const cats = useCache ? _renderCache.cats : getCategories(tr);
  if (tx?.category) {
    const byId = useCache ? _renderCache.catById.get(tx.category) : cats.find((c) => c.id === tx.category);
    if (byId) {
      return {
        id: byId.id,
        label: byId.name,
        color: resolveChartCategoryColor(byId.id, byId.color, 0, ct),
        icon: normalizeIconName(byId.icon, CAT_ICON_MAP[byId.id] || 'wallet'),
      };
    }
  }
  if (tx?.custom_category) {
    const cleanName = String(tx.custom_category).toLowerCase();
    const byName = useCache ? _renderCache.catByName.get(cleanName) : cats.find((c) => c.name.toLowerCase() === cleanName);
    if (byName) {
      return {
        id: byName.id,
        label: byName.name,
        color: resolveChartCategoryColor(byName.id, byName.color, 1, ct),
        icon: normalizeIconName(byName.icon, 'star'),
      };
    }
    return {
      id: tx.custom_category,
      label: tx.custom_category,
      color: resolveChartCategoryColor(tx.custom_category, null, 2, ct),
      icon: 'star',
    };
  }
  if (tx?.category === 'general') {
    return { id: 'general', label: 'General', color: resolveChartCategoryColor('general', null, 3, ct), icon: 'wallet' };
  }
  const cat = tx?.category || 'general';
  return {
    id: cat,
    label: (isEn() ? CATEGORY_LABELS_EN[cat] : CATEGORY_LABELS[cat]) || (cat === 'general' ? 'General' : cat) || trText('Movimiento', 'Entry'),
    color: resolveChartCategoryColor(cat, CATEGORY_COLORS[cat], 4, ct),
    icon: CAT_ICON_MAP[cat] || 'wallet',
  };
}

function resolveTxBucketId(tx, tr = store.commandState?.treasury) {
  const disp = resolveTxCategoryDisplay(tx, tr);
  return disp.id || 'general';
}

export function parseCalculatorToCents(rawInput, { allowZero = false } = {}) {
  const str = String(rawInput || '').trim();
  if (!str) return allowZero ? 0 : null;
  if (/[+\-*/()]/.test(str)) {
    const val = evaluateMathExpr(str);
    if (val === null) return null;
    const cents = Math.round(val * 100);
    if (allowZero && cents === 0) return 0;
    if (!Number.isFinite(cents) || cents <= 0 || cents > 9999999999) return null;
    return cents;
  }
  if (str === '0' && allowZero) return 0;
  return parseMoneyInputToCents(str);
}

function compareTxDesc(a, b) {
  const dateA = String(a?.date || '');
  const dateB = String(b?.date || '');
  if (dateA !== dateB) {
    return dateB.localeCompare(dateA);
  }
  const createdA = String(a?.created_at || '');
  const createdB = String(b?.created_at || '');
  if (createdA !== createdB) {
    return createdB.localeCompare(createdA);
  }
  return String(b?.id || '').localeCompare(String(a?.id || ''));
}

function isRetroactiveTx(tx) {
  const txDate = String(tx?.date || '').slice(0, 10);
  const createdDay = String(tx?.created_at || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(txDate) || !/^\d{4}-\d{2}-\d{2}$/.test(createdDay)) {
    return false;
  }
  return txDate < createdDay;
}

export function extractTxAccount(tx, subAccounts = null) {
  const useCache = Boolean(_renderCache && (!subAccounts || _renderCache.accs === subAccounts));
  const accList = subAccounts || (useCache ? _renderCache.accs : getSubAccounts());
  const byId = useCache ? _renderCache.accById : null;
  const byLower = useCache ? _renderCache.accByLower : null;
  if (tx?.account_id) {
    const found = byId ? byId.get(tx.account_id) : accList.find((a) => a.id === tx.account_id);
    return {
      account: found ? found.id : tx.account_id,
      accountLabel: found ? found.name : tx.account_id,
      cleanConcept: String(tx?.concept || '').replace(/^\[[^\]]+\]\s*/, '').trim() || String(tx?.concept || ''),
    };
  }
  const raw = String(tx?.concept || '').trim();
  const match = raw.match(/^\[([^\]]+)\]\s*(.*)$/);
  if (match) {
    const accKey = match[1].trim();
    const keyLow = accKey.toLowerCase();
    const found = byLower
      ? byLower.get(keyLow)
      : accList.find((a) => a.id.toLowerCase() === keyLow || a.name.toLowerCase() === keyLow);
    return {
      account: found ? found.id : accKey,
      accountLabel: found ? found.name : accKey,
      cleanConcept: match[2].trim() || raw,
    };
  }
  if (tx?.category === 'investment') {
    const fallback = (byId ? byId.get('Ahorro') : accList.find((a) => a.id === 'Ahorro')) || accList[0] || { id: 'Ahorro', name: 'Ahorro' };
    return { account: fallback.id, accountLabel: fallback.name, cleanConcept: raw };
  }
  const firstAcc = accList[0] || { id: 'Banco', name: 'Banco / MercadoPago' };
  return { account: firstAcc.id, accountLabel: firstAcc.name, cleanConcept: raw };
}

export function formatConceptWithAccount(account, rawConcept) {
  const clean = String(rawConcept || '')
    .replace(/^\[[^\]]+\]\s*/, '')
    .trim();
  const validAcc = String(account || 'Banco').trim() || 'Banco';
  return `[${validAcc}] ${clean}`;
}

function centsToInputStr(cents) {
  const abs = Math.abs(safeInt(cents, 0));
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  return frac === '00' ? `${whole}` : `${whole},${frac}`;
}

function resolveReferenceAnchorMonth(transactions) {
  const currentYm = todayIsoDate().slice(0, 7);
  const hasCurrent = transactions.some((t) => !t.deleted_at && String(t.date || '').startsWith(currentYm));
  if (hasCurrent) return currentYm;
  const allYms = transactions
    .filter((t) => !t.deleted_at && t.date)
    .map((t) => String(t.date).slice(0, 7))
    .sort();
  return allYms.length > 0 ? allYms[allYms.length - 1] : currentYm;
}

function filterBySelectedAccount(items, selectedAccount, fallbackAcc = null) {
  if (!Array.isArray(items)) return [];
  if (selectedAccount === 'all') return items;
  return items.filter((item) => {
    const accId = item?.account_id || fallbackAcc || '';
    return accId === selectedAccount;
  });
}

function computeAssetNumbers(inv) {
  const units = Math.max(0, safeNum(inv.units ?? inv.quantity, 1));
  const avgBuyPrice = safeNum(
    inv.avg_buy_price,
    safeNum(inv.buy_price_cents, 0) > 0
      ? safeNum(inv.buy_price_cents, 0) / 100
      : safeNum(inv.capital_cents, 0) / 100 / Math.max(0.0001, units)
  );
  const buyCents = safeInt(inv.buy_price_cents, Math.round(avgBuyPrice * 100));
  const lastPrice = safeNum(
    inv.last_price,
    safeNum(inv.current_price_cents, 0) > 0 ? safeNum(inv.current_price_cents, 0) / 100 : avgBuyPrice
  );
  const currCents = safeInt(inv.current_price_cents, Math.round(lastPrice * 100));
  const investedCents = Math.round(units * buyCents);
  const currentValCents = Math.round(units * currCents);
  const pnlCents = currentValCents - investedCents;
  const pnlPct = investedCents > 0 ? (pnlCents / investedCents) * 100 : 0;
  return {
    units,
    avgBuyPrice,
    buyCents,
    lastPrice,
    currCents,
    investedCents,
    currentValCents,
    pnlCents,
    pnlPct,
  };
}

function isAssetInvestment(inv) {
  const at = String(inv?.asset_type || '').toLowerCase();
  if (inv?.mode === 'activos') return true;
  if (!inv?.mode && ['usd', 'cedear', 'crypto', 'stock_arg', 'stock_usa', 'bond'].includes(at)) return true;
  return false;
}

function isLinkedWalletInvestment(inv) {
  return Boolean(inv && inv.link_wallet_balance === true && inv.mode === 'remunerada');
}

function computeInvestmentCurrentValueCents(inv, accountBalances = null) {
  if (isAssetInvestment(inv)) {
    return computeAssetNumbers(inv).currentValCents;
  }
  const mode = inv?.mode || 'plazo_fijo';
  let cap = safeInt(inv.capital_cents ?? inv.principal_cents, 0);
  if (isLinkedWalletInvestment(inv) && accountBalances && inv.account_id && accountBalances[inv.account_id] !== undefined) {
    cap = Math.max(0, safeInt(accountBalances[inv.account_id], cap));
  }
  const rate = Math.max(0, safeNum(inv.rate_pct ?? inv.tna, 0));
  const period = inv.rate_period || inv.rate_mode || 'tna';
  const dailyRate = period === 'monthly' ? rate / 100 / 30 : rate / 100 / 365;
  const days = Math.max(1, safeInt(inv.term_days ?? inv.days, 30));
  const startIso = inv.start_date || todayIsoDate();
  const startMs = Date.parse(`${startIso}T00:00:00`);
  const elapsed = Number.isFinite(startMs)
    ? Math.max(0, Math.min(days, Math.floor((Date.now() - startMs) / 86400000)))
    : 0;
  if (inv.redeemed || inv.credited) return cap;
  const accrued =
    mode === 'remunerada'
      ? Math.round(cap * (Math.pow(1 + dailyRate, elapsed) - 1))
      : Math.round(cap * dailyRate * elapsed);
  const totalNativeCents = cap + accrued;
  // Si es Dólar Mercado Pago / cuenta remunerada en USD, convertir a ARS con el TC vigente
  if (String(inv?.currency || 'ARS').toUpperCase() === 'USD' || String(inv?.asset_type || '').toLowerCase() === 'mp_usd') {
    const rateUsd = Math.max(1, Number(getBimonetaryConfig().usdRate || 1));
    return Math.round(totalNativeCents * rateUsd);
  }
  return totalNativeCents;
}

// ============================================================================
// Motor de Cotizaciones en Vivo + TC Live (vía Python callFetchMarketData)
// ============================================================================
function getEffectiveUsdRateForQuote() {
  const blueVenta = safeNum(_marketState.dollars?.quotes?.blue?.venta, 0);
  const mepVenta = safeNum(_marketState.dollars?.quotes?.mep?.venta || _marketState.dollars?.quotes?.bolsa?.venta, 0);
  const cfgRate = getBimonetaryConfig().usdRate;
  return mepVenta > 0 ? mepVenta : blueVenta > 0 ? blueVenta : cfgRate;
}

function extractQuoteValueForSource(quotes, source) {
  if (!quotes || typeof quotes !== 'object') return 0;
  const qObj =
    source === 'mep'
      ? quotes.mep || quotes.bolsa
      : source === 'oficial'
        ? quotes.oficial
        : quotes.blue;
  const venta = safeNum(qObj?.venta, 0);
  if (venta > 0) return venta;
  const compra = safeNum(qObj?.compra, 0);
  return compra > 0 ? compra : 0;
}

function getTcSourceLabel(src) {
  if (src === 'mep') return 'MEP';
  if (src === 'oficial') return 'Oficial';
  if (src === 'manual') return 'Manual';
  return 'Blue';
}

async function applyLiveDollarRate(source = 'blue', { silent = false } = {}) {
  const pickedSource = ['blue', 'mep', 'oficial'].includes(source) ? source : 'blue';
  _tcLiveMeta.loading = true;
  try {
    const res = await callFetchMarketData({ kind: 'dollars' });
    if (res) {
      _marketState.dollars = res;
      _marketState.loadedOnce = true;
      _marketState.cached = Boolean(res.cached);
      _marketState.updatedAt = res.updated_at || new Date().toISOString();
    }
    const rawVal = extractQuoteValueForSource(res?.quotes, pickedSource);
    if (rawVal <= 0) {
      if (!silent) showToast(`No se encontró cotización para Dólar ${getTcSourceLabel(pickedSource)}.`, 'info');
      return false;
    }
    const nextRate = Number(rawVal.toFixed(2));
    _tcLiveMeta.source = pickedSource;
    _tcLiveMeta.updatedTime = formatLocalHHMM(res?.updated_at);
    _tcLiveMeta.cached = Boolean(res?.cached);
    await dispatchAction(
      'treasury.config',
      { usd_rate: nextRate, tc_source: pickedSource },
      { recordUndo: false }
    );
    if (!silent) {
      showToast(
        `TC ${getTcSourceLabel(pickedSource)} actualizado: 1 USD = $ ${nextRate.toLocaleString('es-AR')} (${_tcLiveMeta.updatedTime})`,
        'success',
        { durationMs: 2200 }
      );
    }
    return true;
  } catch (err) {
    if (!silent) showToast(err?.message || 'Error consultando dólar en vivo.', 'error');
    return false;
  } finally {
    _tcLiveMeta.loading = false;
  }
}

async function fetchQuoteForAsset(assetType, rawTicker) {
  const ticker = String(rawTicker || '').trim().toUpperCase();
  if (!ticker) return null;

  const kind = String(assetType || '').trim().toLowerCase();
  const fx = getEffectiveUsdRateForQuote();
  const localCurr = store.config?.regional?.currency || 'ARS';

  if (kind === 'usd' || kind === 'dólar' || kind === 'dolar' || (ticker === 'USD' && (!kind || kind === 'activos'))) {
    let dollarsPayload = _marketState.dollars;
    if (!dollarsPayload?.quotes) {
      dollarsPayload = await callFetchMarketData({ kind: 'dollars' }).catch(() => null);
      if (dollarsPayload) _marketState.dollars = dollarsPayload;
    }
    const preferredSrc = store.commandState?.treasury?.tc_source || _tcLiveMeta.source || 'blue';
    const srcForUsd = preferredSrc === 'manual' ? 'blue' : preferredSrc;
    const picked = extractQuoteValueForSource(dollarsPayload?.quotes, srcForUsd) || getEffectiveUsdRateForQuote();
    const priceLocal = localCurr === 'USD' ? 1 : picked;
    if (priceLocal <= 0) return null;
    return {
      priceLocal,
      priceCents: Math.round(priceLocal * 100),
      changePct: 0,
      sparkline: [priceLocal, priceLocal],
      cached: Boolean(dollarsPayload?.cached),
    };
  }

  if (kind === 'cripto' || kind === 'crypto') {
    const cgId = CRYPTO_COINGECKO_MAP[ticker] || ticker.toLowerCase();
    const vs = localCurr === 'ARS' ? 'usd,ars' : 'usd';
    const [cryptoRes, yahooRes] = await Promise.allSettled([
      callFetchMarketData({ kind: 'crypto', ids: cgId, vs }),
      callFetchMarketData({ kind: 'yahoo', ticker: `${ticker}-USD` }),
    ]);

    let priceLocal = 0;
    let changePct = 0;
    let sparkline = [];

    if (cryptoRes.status === 'fulfilled' && cryptoRes.value?.prices?.[cgId]) {
      const entry = cryptoRes.value.prices[cgId];
      const arsVal = safeNum(entry.ars, 0);
      const usdVal = safeNum(entry.usd, 0);
      if (localCurr === 'ARS') {
        priceLocal = arsVal > 0 ? arsVal : usdVal * fx;
        changePct = safeNum(entry.ars_24h_change ?? entry.usd_24h_change, 0);
      } else {
        priceLocal = usdVal;
        changePct = safeNum(entry.usd_24h_change, 0);
      }
    }

    if (yahooRes.status === 'fulfilled' && yahooRes.value) {
      const y = yahooRes.value;
      if (Array.isArray(y.sparkline) && y.sparkline.length > 0) {
        sparkline = y.sparkline.map((pt) =>
          localCurr === 'ARS' ? Number((safeNum(pt, 0) * fx).toFixed(2)) : safeNum(pt, 0)
        );
      }
      if (priceLocal <= 0 && safeNum(y.price, 0) > 0) {
        priceLocal = localCurr === 'ARS' ? safeNum(y.price, 0) * fx : safeNum(y.price, 0);
        changePct = safeNum(y.change_pct, 0);
      }
    }

    if (sparkline.length < 2 && priceLocal > 0) {
      const prev = priceLocal / (1 + changePct / 100 || 1);
      sparkline = [prev, (prev + priceLocal) / 2, priceLocal];
    }

    return priceLocal > 0
      ? {
          priceLocal,
          priceCents: Math.round(priceLocal * 100),
          changePct,
          sparkline,
          cached: Boolean(cryptoRes.value?.cached),
        }
      : null;
  }

  if (
    kind === 'cedear' ||
    kind === 'acción arg' ||
    kind === 'accion arg' ||
    kind === 'stock_arg' ||
    kind === 'bono' ||
    kind === 'bond'
  ) {
    const d912Kind =
      kind === 'cedear' ? 'arg_cedears' : kind === 'bono' || kind === 'bond' ? 'arg_bonds' : 'arg_stocks';
    const baTicker = ticker.endsWith('.BA') ? ticker : `${ticker}.BA`;
    const [d912Res, yahooRes] = await Promise.allSettled([
      callFetchMarketData({ kind: d912Kind, ticker }),
      callFetchMarketData({ kind: 'yahoo', ticker: baTicker }),
    ]);

    let priceLocal = 0;
    let changePct = 0;
    let sparkline = [];

    if (d912Res.status === 'fulfilled' && d912Res.value) {
      const match =
        d912Res.value.by_symbol?.[ticker] ||
        (Array.isArray(d912Res.value.items)
          ? d912Res.value.items.find((it) => String(it.ticker || it.symbol || '').toUpperCase() === ticker)
          : null);
      if (match && safeNum(match.price, 0) > 0) {
        priceLocal = safeNum(match.price, 0);
        changePct = safeNum(match.change_pct, 0);
      }
    }

    if (yahooRes.status === 'fulfilled' && yahooRes.value) {
      const y = yahooRes.value;
      if (Array.isArray(y.sparkline) && y.sparkline.length > 0) {
        const yCurr = String(y.currency || 'ARS').toUpperCase();
        sparkline = y.sparkline.map((pt) =>
          yCurr === 'USD' && localCurr !== 'USD' ? Number((safeNum(pt, 0) * fx).toFixed(2)) : safeNum(pt, 0)
        );
      }
      if (priceLocal <= 0 && safeNum(y.price, 0) > 0) {
        const yCurr = String(y.currency || 'ARS').toUpperCase();
        priceLocal = yCurr === 'USD' && localCurr !== 'USD' ? safeNum(y.price, 0) * fx : safeNum(y.price, 0);
        changePct = safeNum(y.change_pct, 0);
      }
    }

    if (sparkline.length < 2 && priceLocal > 0) {
      const prev = priceLocal / (1 + changePct / 100 || 1);
      sparkline = [prev, (prev + priceLocal) / 2, priceLocal];
    }

    return priceLocal > 0
      ? {
          priceLocal,
          priceCents: Math.round(priceLocal * 100),
          changePct,
          sparkline,
          cached: Boolean(d912Res.value?.cached ?? yahooRes.value?.cached),
        }
      : null;
  }

  const yRes = await callFetchMarketData({ kind: 'yahoo', ticker }).catch(() => null);
  if (!yRes || safeNum(yRes.price, 0) <= 0) return null;
  const qCurr = String(yRes.currency || 'USD').toUpperCase();
  const mult = qCurr === 'USD' && localCurr !== 'USD' ? fx : 1;
  const priceLocal = safeNum(yRes.price, 0) * mult;
  const sparkline = Array.isArray(yRes.sparkline)
    ? yRes.sparkline.map((pt) => Number((safeNum(pt, 0) * mult).toFixed(2)))
    : [];
  return {
    priceLocal,
    priceCents: Math.round(priceLocal * 100),
    changePct: safeNum(yRes.change_pct, 0),
    sparkline,
    cached: Boolean(yRes.cached),
  };
}

async function refreshMarketAndPortfolio({ updateAssets = false, container = null, tabParams = {}, silent = false } = {}) {
  if (_marketState.loading) return;
  _marketState.loading = true;
  const cacheTtl = silent ? 600 : 0;
  try {
    const [dollarsRes, inflationRes, cryptoRes] = await Promise.allSettled([
      callFetchMarketData({ kind: 'dollars', prefer_cache_ttl: cacheTtl }),
      callFetchMarketData({ kind: 'inflation', prefer_cache_ttl: cacheTtl }),
      callFetchMarketData({ kind: 'crypto', ids: 'bitcoin,ethereum,tether', vs: 'usd,ars', prefer_cache_ttl: cacheTtl }),
    ]);

    if (dollarsRes.status === 'fulfilled') _marketState.dollars = dollarsRes.value;
    if (inflationRes.status === 'fulfilled') _marketState.inflation = inflationRes.value;
    if (cryptoRes.status === 'fulfilled') _marketState.crypto = cryptoRes.value;
    _marketState.loadedOnce = true;
    _marketState.cached = Boolean(
      (dollarsRes.status === 'fulfilled' && dollarsRes.value?.cached) ||
        (inflationRes.status === 'fulfilled' && inflationRes.value?.cached)
    );
    _marketState.updatedAt =
      (dollarsRes.status === 'fulfilled' && dollarsRes.value?.updated_at) || new Date().toISOString();

    if (!_tcLiveMeta.updatedTime && dollarsRes.status === 'fulfilled' && dollarsRes.value?.updated_at) {
      _tcLiveMeta.updatedTime = formatLocalHHMM(dollarsRes.value.updated_at);
      _tcLiveMeta.cached = Boolean(dollarsRes.value.cached);
    }

    if (updateAssets) {
      const tr = store.commandState?.treasury || {};
      const investments = Array.isArray(tr.investments) ? [...tr.investments] : [];
      const assetIndexes = investments
        .map((inv, idx) => ({ inv, idx }))
        .filter(({ inv }) => isAssetInvestment(inv) && (inv.ticker || inv.title || inv.name));

      if (assetIndexes.length > 0) {
        let updatedCount = 0;
        const results = await Promise.allSettled(
          assetIndexes.map(({ inv }) =>
            fetchQuoteForAsset(inv.asset_type || (inv.ticker === 'USD' ? 'usd' : 'stock_usa'), inv.ticker || inv.title || inv.name)
          )
        );
        results.forEach((res, i) => {
          if (res.status === 'fulfilled' && res.value) {
            const { idx, inv } = assetIndexes[i];
            const q = res.value;
            investments[idx] = {
              ...inv,
              last_price: Number(q.priceLocal.toFixed(4)),
              current_price_cents: q.priceCents,
              change_pct: Number(q.changePct.toFixed(2)),
              sparkline: q.sparkline.slice(-15),
            };
            updatedCount += 1;
          }
        });
        if (updatedCount > 0) {
          await dispatchAction('treasury.config', { investments }, { recordUndo: false });
          if (!silent) {
            showToast(`Cotizaciones actualizadas (${updatedCount} activo/s).`, 'success', 2200);
          }
        } else if (!silent) {
          showToast('Cotizaciones de dólar e inflación actualizadas.', 'info', 2000);
        }
      } else if (!silent) {
        showToast('Cotizaciones de dólar, cripto e inflación actualizadas.', 'success', 2000);
      }
    }
  } catch (err) {
    if (!silent) {
      showToast(err?.message || 'Usando cotizaciones en caché offline.', 'info');
    }
  } finally {
    _marketState.loading = false;
    if ((!silent || updateAssets) && container && container.isConnected) {
      renderTreasuryModule(container, tabParams);
    }
  }
}

// ============================================================================
// Mini-calculadora reutilizable
// ============================================================================
function createMiniCalcInput(initialValue = '', placeholder = trText('Ej. 1.250 o 850+400', 'e.g. 1250 or 850+400')) {
  const input = h('input', {
    type: 'text',
    class: 'input mono',
    value: initialValue,
    placeholder,
  });
  const preview = h('span', { class: 'mini-calc-preview mono' }, '');
  const updatePreview = () => {
    const raw = input.value.trim();
    if (!raw) {
      preview.textContent = trText('Podés escribir números o cuentas (+, -, *, /)', 'Enter numbers or math expressions (+, -, *, /)');
      preview.classList.remove('active', 'invalid');
      return;
    }
    const cents = parseCalculatorToCents(raw, { allowZero: true });
    if (cents === null) {
      preview.textContent = trText('Expresión inválida', 'Invalid expression');
      preview.classList.add('invalid');
      preview.classList.remove('active');
    } else if (/[+\-*/()]/.test(raw)) {
      preview.textContent = `= ${formatMoney(cents)}`;
      preview.classList.add('active');
      preview.classList.remove('invalid');
    } else {
      preview.textContent = `Total: ${formatMoney(cents)}`;
      preview.classList.remove('invalid', 'active');
    }
  };
  input.addEventListener('input', updatePreview);
  updatePreview();
  return { input, preview };
}

function formatFxPaymentBadge(item) {
  const usdCents = safeInt(item?.fx_usd_cents, 0);
  if (usdCents <= 0) return '';
  const usdStr = (usdCents / 100).toLocaleString(getLocaleCode(), {
    minimumFractionDigits: usdCents % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
  const tax = Math.max(0, Number(item?.fx_tax_pct || 0));
  const mode = String(item?.fx_payment_mode || '');
  const modeLabel =
    mode === 'arq_0pct' || tax === 0
      ? trText('Arq 0% imp.', 'Arq 0% tax')
      : `+${tax}% ${trText('imp.', 'tax')}`;
  return `US$ ${usdStr} · ${modeLabel}`;
}

function createUsdArsCalculatorStrip({
  targetInput,
  initialUsdCents = 0,
  initialRate = 0,
  initialTaxPct = 0,
  initialMode = 'arq_0pct',
  compact = false,
} = {}) {
  const defaultRate = initialRate > 0 ? initialRate : getEffectiveUsdRateForQuote() || 1200;
  let enabled = safeInt(initialUsdCents, 0) > 0;
  let activeMode = initialMode || 'arq_0pct';

  const inUsd = h('input', {
    type: 'number',
    class: 'input mono',
    step: '0.01',
    min: '0',
    value: enabled ? String((initialUsdCents / 100).toFixed(2)).replace(/\.00$/, '') : '',
    placeholder: trText('Ej. 20 (USD)', 'e.g. 20 (USD)'),
  });
  const inRate = h('input', {
    type: 'number',
    class: 'input mono',
    step: '0.01',
    min: '0',
    value: String(Math.round(defaultRate * 100) / 100),
    placeholder: trText('Cotización $', 'Rate $'),
  });
  const inTax = h('input', {
    type: 'number',
    class: 'input mono',
    step: '0.1',
    min: '0',
    max: '500',
    value: String(Number(initialTaxPct || 0)),
    placeholder: '0',
  });
  const summaryTag = h('span', { class: 'mini-calc-preview active mono', style: { marginTop: '2px' } }, '');

  const panel = h('div', {
    class: 'fin-modern-form',
    style: {
      padding: compact ? '9px 11px' : '11px 13px',
      marginTop: '6px',
      display: enabled ? 'flex' : 'none',
      flexDirection: 'column',
      gap: '8px',
      border: '1px solid var(--border-subtle)',
    },
  });

  const toggleBtn = h(
    'button',
    {
      type: 'button',
      class: `fin-meta-pill${enabled ? ' active' : ''}`,
      style: { alignSelf: 'flex-start', marginTop: '4px' },
    },
    h('span', { style: { color: INK_EMERALD, display: 'inline-flex' } }, financeIconSvg('coin', 12)),
    trText('Pago en USD con pesos (Arq 0% / Tarjeta)', 'Pay USD with ARS (Arq 0% / Card)')
  );

  const presetBtns = {};
  const syncModeButtons = () => {
    Object.entries(presetBtns).forEach(([k, btn]) => btn.classList.toggle('active', k === activeMode));
  };

  const applyComputedToTarget = () => {
    const usd = Math.max(0, safeNum(inUsd.value, 0));
    const rate = Math.max(0, safeNum(inRate.value, 0));
    const tax = Math.max(0, safeNum(inTax.value, 0));
    if (!enabled || usd <= 0 || rate <= 0) {
      summaryTag.textContent = trText('Ingresá el importe en USD para calcular automáticamente los pesos finales.', 'Enter the USD amount to auto-calculate final ARS.');
      return;
    }
    const arsCents = Math.round(usd * rate * (1 + tax / 100) * 100);
    if (targetInput) {
      targetInput.value = (arsCents / 100).toFixed(2).replace(/\.00$/, '');
      targetInput.dispatchEvent(new Event('input', { bubbles: true }));
    }
    summaryTag.textContent = `US$ ${usd.toLocaleString(getLocaleCode())} × $${rate.toLocaleString(getLocaleCode())}${tax > 0 ? ` (+${tax}% ${trText('imp.', 'tax')})` : ` (${trText('0% impuestos', '0% taxes')})`} = ${formatMoney(arsCents)}`;
  };

  const pickPreset = async (mode) => {
    activeMode = mode;
    syncModeButtons();
    if (mode === 'arq_0pct') {
      inTax.value = '0';
      if (!_marketState.dollars) {
        const d = await callFetchMarketData('dollars').catch(() => null);
        if (d) _marketState.dollars = d;
      }
      const q = _marketState.dollars?.quotes || {};
      const cryptoOrMep = safeNum(q.cripto?.venta || q.mep?.venta || q.bolsa?.venta || q.blue?.venta, 0);
      if (cryptoOrMep > 0) inRate.value = String(cryptoOrMep);
    } else if (mode === 'tarjeta') {
      inTax.value = '30';
      if (!_marketState.dollars) {
        const d = await callFetchMarketData('dollars').catch(() => null);
        if (d) _marketState.dollars = d;
      }
      const q = _marketState.dollars?.quotes || {};
      const oficial = safeNum(q.oficial?.venta, 0);
      if (oficial > 0) inRate.value = String(oficial);
    }
    applyComputedToTarget();
  };

  [
    ['arq_0pct', trText('Arq / Cripto (0% imp.)', 'Arq / Crypto (0% tax)')],
    ['tarjeta', trText('Dólar Tarjeta (+30% imp.)', 'Card USD (+30% tax)')],
    ['custom', trText('Personalizado', 'Custom')],
  ].forEach(([id, lbl]) => {
    const b = h(
      'button',
      {
        type: 'button',
        class: `inv-ticker-chip${activeMode === id ? ' active' : ''}`,
        onClick: () => pickPreset(id),
      },
      lbl
    );
    presetBtns[id] = b;
  });

  [inUsd, inRate, inTax].forEach((el) => el.addEventListener('input', applyComputedToTarget));

  panel.appendChild(
    h(
      'div',
      { class: 'inv-ticker-chips', style: { gap: '6px' } },
      ...Object.values(presetBtns)
    )
  );
  panel.appendChild(
    h(
      'div',
      { style: { display: 'grid', gridTemplateColumns: 'repeat(3, minmax(90px, 1fr))', gap: '8px' } },
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, 'USD'), inUsd),
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Cotización $', 'FX Rate $')), inRate),
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Impuestos (%)', 'Tax (%)')), inTax)
    )
  );
  panel.appendChild(summaryTag);

  toggleBtn.addEventListener('click', () => {
    enabled = !enabled;
    toggleBtn.classList.toggle('active', enabled);
    panel.style.display = enabled ? 'flex' : 'none';
    if (enabled) applyComputedToTarget();
  });
  if (enabled) applyComputedToTarget();

  return {
    container: h('div', { style: { display: 'flex', flexDirection: 'column', gap: '2px' } }, toggleBtn, panel),
    getFxMeta: () => {
      const usdCents = enabled ? Math.round(Math.max(0, safeNum(inUsd.value, 0)) * 100) : 0;
      if (!enabled || usdCents <= 0) {
        return { fx_usd_cents: 0, fx_rate: 0, fx_tax_pct: 0, fx_payment_mode: '' };
      }
      return {
        fx_usd_cents: usdCents,
        fx_rate: Math.max(0, safeNum(inRate.value, 0)),
        fx_tax_pct: Math.max(0, safeNum(inTax.value, 0)),
        fx_payment_mode: activeMode,
      };
    },
  };
}

function buildSwatchRow(activeColor, onPick) {
  const row = h('div', { class: 'fin-swatch-row' });
  const renderSwatches = (curr) => {
    clear(row);
    PRESET_COLOR_SWATCHES.forEach((col) => {
      const btn = h('button', {
        type: 'button',
        class: `fin-swatch-dot${col.toLowerCase() === String(curr || '').toLowerCase() ? ' active' : ''}`,
        title: `Color ${col}`,
        onClick: () => {
          onPick(col);
          renderSwatches(col);
        },
      });
      btn.style.background = col;
      row.appendChild(btn);
    });
  };
  renderSwatches(activeColor || PRESET_COLOR_SWATCHES[0]);
  return row;
}

// ============================================================================
// Modales CRUD: TODAS las Categorías & TODAS las Cuentas (Editar + Eliminar con reasignación)
// ============================================================================
function countCategoryUsage(cat, tr) {
  const txs = (tr?.transactions || []).filter((t) => !t.deleted_at);
  const txCount = txs.filter(
    (t) =>
      t.category === cat.id ||
      (t.custom_category && String(t.custom_category).toLowerCase() === String(cat.name || '').toLowerCase())
  ).length;
  const recCount = (tr?.recurring_items || []).filter(
    (r) => r.category === cat.id || r.category === cat.name
  ).length;
  return txCount + recCount;
}

function countAccountUsage(acc, tr) {
  const txs = (tr?.transactions || []).filter((t) => !t.deleted_at);
  const subAccounts = getSubAccounts(tr);
  const txCount = txs.filter((t) => {
    const ext = extractTxAccount(t, subAccounts).account;
    return ext === acc.id || t.target_account_id === acc.id;
  }).length;
  const extraCount =
    (tr?.investments || []).filter((x) => x.account_id === acc.id).length +
    (tr?.installments || []).filter((x) => x.account_id === acc.id).length +
    (tr?.recurring_items || []).filter((x) => x.account_id === acc.id).length +
    (tr?.savings_goals || []).filter((x) => x.account_id === acc.id).length;
  return txCount + extraCount;
}

export function openCustomCategoriesModal(onDone = null, { stacked = false, closeOnAdd = false } = {}) {
  const tr = store.commandState?.treasury || {};
  let draftCats = getCategories(tr).map((c) => ({ ...c }));
  let confirmingDeleteId = null;
  const iconChoicesList = getPresetIconChoices();

  const inNewName = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '45',
    placeholder: trText('Ej. Mascotas, Suscripciones, Freelance…', 'e.g. Pets, Subscriptions, Freelance…'),
  });
  const selNewKind = h(
    'select',
    { class: 'select' },
    h('option', { value: 'expense' }, trText('Gasto', 'Expense')),
    h('option', { value: 'income' }, trText('Ingreso', 'Income')),
    h('option', { value: 'both' }, trText('Ambos', 'Both'))
  );
  const selNewIcon = h(
    'select',
    { class: 'select' },
    ...iconChoicesList.map(([val, lbl]) => h('option', { value: val }, lbl))
  );
  let newColor = PRESET_COLOR_SWATCHES[0];
  const newSwatchRow = buildSwatchRow(newColor, (col) => {
    newColor = col;
  });

  const listBox = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '4px', maxHeight: '340px', overflowY: 'auto' } });

  const renderList = () => {
    clear(listBox);
    const liveTr = store.commandState?.treasury || {};
    if (draftCats.length === 0) {
      listBox.appendChild(
        h('div', { class: 'sub-hint', style: { padding: '10px 0' } }, trText('No hay categorías activas. Creá una arriba para empezar.', 'No active categories. Create one above to start.'))
      );
      return;
    }

    draftCats.forEach((cat, idx) => {
      const inName = h('input', {
        type: 'text',
        class: 'input',
        maxlength: '45',
        value: cat.name,
        placeholder: trText('Nombre de categoría', 'Category name'),
      });
      inName.addEventListener('input', () => {
        cat.name = inName.value;
      });

      const iconOptions = iconChoicesList.some(([v]) => v === cat.icon)
        ? iconChoicesList
        : [[cat.icon || 'star', cat.icon || trText('Personalizado', 'Custom')], ...iconChoicesList];

      const selIcon = h(
        'select',
        {
          class: 'select',
          onChange: (e) => {
            cat.icon = e.target.value;
          },
        },
        ...iconOptions.map(([v, lbl]) => h('option', { value: v, selected: cat.icon === v }, lbl))
      );

      const selKind = h(
        'select',
        {
          class: 'select',
          onChange: (e) => {
            cat.kind = e.target.value;
          },
        },
        h('option', { value: 'expense', selected: cat.kind === 'expense' }, trText('Gasto', 'Expense')),
        h('option', { value: 'income', selected: cat.kind === 'income' }, trText('Ingreso', 'Income')),
        h('option', { value: 'both', selected: cat.kind === 'both' }, trText('Ambos', 'Both'))
      );

      const swatchRow = buildSwatchRow(cat.color, (col) => {
        cat.color = col;
      });

      const isConfirming = confirmingDeleteId === cat.id;
      const otherCats = draftCats.filter((c) => c.id !== cat.id);
      const usageCount = countCategoryUsage(cat, liveTr);

      const rowWrap = h('div', { class: 'fin-crud-row', style: { flexDirection: 'column', alignItems: 'stretch', gap: '8px' } });
      rowWrap.appendChild(
        h(
          'div',
          { style: { display: 'grid', gridTemplateColumns: '1.4fr 135px 100px auto', gap: '8px', alignItems: 'center', width: '100%' } },
          inName,
          selIcon,
          selKind,
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost btn-icon btn-sm',
              title: trText(`Eliminar "${cat.name}"`, `Delete "${cat.name}"`),
              onClick: () => {
                confirmingDeleteId = isConfirming ? null : cat.id;
                renderList();
              },
            },
            financeIconSvg('trash', 13)
          )
        )
      );
      rowWrap.appendChild(
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' } },
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
            h('span', { class: 'sub-hint' }, `${trText('Color', 'Color')}:`),
            swatchRow
          ),
          usageCount > 0 ? h('span', { class: 'sub-hint mono' }, `${usageCount} ${trText('mov.', 'txs')}`) : null
        )
      );

      if (isConfirming) {
        const selReassign = h(
          'select',
          { class: 'select', style: { minWidth: '170px' } },
          ...otherCats.map((o) => h('option', { value: o.id }, o.name)),
          h('option', { value: 'general' }, trText('General (sin categoría)', 'General (uncategorized)'))
        );
        rowWrap.appendChild(
          h(
            'div',
            {
              style: {
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                flexWrap: 'wrap',
                padding: '8px 10px',
                borderRadius: '8px',
                background: 'rgba(248, 113, 113, 0.1)',
                border: '1px solid rgba(248, 113, 113, 0.3)',
              },
            },
            h(
              'span',
              { style: { fontSize: '12px', color: 'var(--text-primary)' } },
              usageCount > 0
                ? trText(`Tiene ${usageCount} registro(s). Mover a:`, `Has ${usageCount} record(s). Reassign to:`)
                : trText(`¿Eliminar "${cat.name}"? Reasignar si hubiera:`, `Delete "${cat.name}"? Reassign if needed:`)
            ),
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
              selReassign,
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-danger btn-sm',
                  onClick: async () => {
                    const destId = selReassign.value || 'general';
                    try {
                      await dispatchAction('category.delete', { id: cat.id, reassign_to: destId });
                      draftCats = draftCats.filter((_, i) => i !== idx);
                      if (_txCategoryFilter === cat.id) _txCategoryFilter = 'all';
                      confirmingDeleteId = null;
                      renderList();
                      showToast(trText(`Categoría "${cat.name}" eliminada.`, `Category "${cat.name}" deleted.`), 'success');
                      if (typeof onDone === 'function') onDone();
                    } catch (err) {
                      showToast(err.message, 'error');
                    }
                  },
                },
                trText('Confirmar eliminar', 'Confirm delete')
              ),
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-ghost btn-sm',
                  onClick: () => {
                    confirmingDeleteId = null;
                    renderList();
                  },
                },
                trText('Cancelar', 'Cancel')
              )
            )
          )
        );
      }

      listBox.appendChild(rowWrap);
    });
  };
  renderList();

  openModal({
    title: trText('Gestionar Categorías', 'Manage Categories'),
    width: '660px',
    stacked: Boolean(stacked || isModalOpen()),
    body: h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
      h(
        'div',
        { class: 'sub-hint' },
        trText('Creá, editá nombre, ícono, color o eliminá cualquier categoría (incluidas las iniciales) con reasignación segura.', 'Create, edit name, icon, color, or delete any category safely with automatic reassignment.')
      ),
      h(
        'div',
        {
          style: {
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
            padding: '10px 12px',
            borderRadius: '10px',
            border: '1px solid var(--border-subtle)',
            background: 'var(--bg-inset)',
          },
        },
        h(
          'div',
          { style: { display: 'grid', gridTemplateColumns: '1.3fr 130px 100px auto', gap: '8px', alignItems: 'end' } },
          h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Nueva categoría', 'New category')), inNewName),
          h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Ícono', 'Icon')), selNewIcon),
          h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Flujo', 'Flow')), selNewKind),
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-primary btn-sm',
              onClick: async () => {
                const name = inNewName.value.trim();
                if (!name) {
                  showToast(trText('Escribí un nombre para la categoría.', 'Enter a category name.'), 'error');
                  return;
                }
                if (draftCats.some((c) => c.name.trim().toLowerCase() === name.toLowerCase())) {
                  showToast(trText('Ya existe una categoría con ese nombre.', 'A category with that name already exists.'), 'error');
                  return;
                }
                try {
                  const res = await dispatchAction('category.save', {
                    name,
                    icon: selNewIcon.value || 'star',
                    color: newColor,
                    kind: selNewKind.value || 'expense',
                  });
                  const created = res?.category || {
                    id: `cat-${Date.now().toString(36)}`,
                    name,
                    icon: selNewIcon.value || 'star',
                    color: newColor,
                    kind: selNewKind.value || 'expense',
                  };
                  draftCats.push(created);
                  inNewName.value = '';
                  renderList();
                  showToast(trText(`Categoría "${name}" agregada.`, `Category "${name}" added.`), 'success');
                  if (closeOnAdd) {
                    closeModal();
                  }
                  if (typeof onDone === 'function') onDone(created);
                } catch (err) {
                  showToast(err.message, 'error');
                }
              },
            },
            financeIconSvg('plus', 13),
            trText('Añadir', 'Add')
          )
        ),
        h('div', { style: { display: 'flex', alignItems: 'center', gap: '10px' } }, h('span', { class: 'inspector-label' }, `${trText('Color', 'Color')}:`), newSwatchRow)
      ),
      listBox
    ),
    footer: [
      h('button', { type: 'button', class: 'btn', onClick: () => closeModal() }, trText('Cerrar', 'Close')),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-primary',
          onClick: async () => {
            const seenNames = new Set();
            const cleanCats = [];
            for (let i = 0; i < draftCats.length; i += 1) {
              const c = draftCats[i];
              const cleanName = String(c.name || '').trim();
              if (!cleanName) {
                showToast(trText('Todas las categorías deben tener un nombre.', 'All categories must have a name.'), 'error');
                return;
              }
              const lower = cleanName.toLowerCase();
              if (seenNames.has(lower)) {
                showToast(trText(`Nombre duplicado: "${cleanName}".`, `Duplicate name: "${cleanName}".`), 'error');
                return;
              }
              seenNames.add(lower);
              cleanCats.push({
                id: c.id || `cat-${i}-${Date.now().toString(36)}`,
                name: cleanName,
                icon: normalizeIconName(c.icon, 'star'),
                color: c.color || '#38BDF8',
                kind: ['income', 'expense', 'both'].includes(c.kind) ? c.kind : 'both',
                ...(c.income_class ? { income_class: c.income_class } : {}),
              });
            }
            try {
              await dispatchAction('treasury.config', { categories: cleanCats });
              closeModal();
              showToast(trText('Categorías actualizadas.', 'Categories updated.'), 'success');
              if (typeof onDone === 'function') onDone(null);
            } catch (err) {
              showToast(err.message, 'error');
            }
          },
        },
        trText('Guardar cambios', 'Save changes')
      ),
    ],
  });
}

export function openAccountsManagerModal() {
  const tr = store.commandState.treasury;
  let draftAccounts = getSubAccounts(tr).map((a) => ({ ...a }));
  let confirmingDeleteId = null;
  const accountIconChoices = getAccountIconChoices();

  const listEl = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '360px', overflowY: 'auto' } });

  const renderRows = () => {
    clear(listEl);
    const liveTr = store.commandState?.treasury || tr;
    const currYm = currentCalendarYm();
    const currYmLbl = formatYmLabel(currYm);
    const monthCarry = computeMonthCarryover(liveTr, draftAccounts, currYm);
    draftAccounts.forEach((acc, idx) => {
      const priorMonthsDelta = acc._isNew
        ? 0
        : safeInt(monthCarry.accountOpening[acc.id], 0) - safeInt(acc.initial_cents, 0);
      const monthOpeningCents = acc._isNew
        ? safeInt(acc.initial_cents, 0)
        : safeInt(monthCarry.accountOpening[acc.id], safeInt(acc.initial_cents, 0));
      const liveClosingCents = acc._isNew
        ? monthOpeningCents
        : safeInt(monthCarry.accountClosing[acc.id], monthOpeningCents);

      const inName = h('input', {
        type: 'text',
        class: 'input',
        maxlength: '45',
        value: acc.name,
        placeholder: trText('Ej. Banco Nación, MercadoPago…', 'e.g. Checking Bank, Wallet…'),
      });
      inName.addEventListener('input', () => {
        acc.name = inName.value;
      });

      const iconChoices = accountIconChoices.some(([v]) => v === acc.icon)
        ? accountIconChoices
        : [[acc.icon || 'bank', acc.icon || trText('Cuenta', 'Account')], ...accountIconChoices];

      const selIcon = h(
        'select',
        {
          class: 'select',
          onChange: (e) => {
            acc.icon = e.target.value;
          },
        },
        ...iconChoices.map(([v, lbl]) => h('option', { value: v, selected: acc.icon === v }, lbl))
      );

      const inInit = h('input', {
        type: 'text',
        class: 'input mono',
        'data-acc-month-opening': acc.id,
        value: monthOpeningCents !== 0 ? centsToInputStr(monthOpeningCents) : '0',
        placeholder: '0',
      });
      inInit.addEventListener('input', () => {
        const parsed = parseCalculatorToCents(inInit.value, { allowZero: true });
        if (parsed !== null) {
          // Al ajustar el saldo inicial del mes en curso, conservamos intactos los movimientos de meses previos
          acc.initial_cents = parsed - priorMonthsDelta;
        }
      });

      const swatchRow = buildSwatchRow(acc.color || PRESET_COLOR_SWATCHES[idx % PRESET_COLOR_SWATCHES.length], (col) => {
        acc.color = col;
      });

      const chkIsCredit = h('input', {
        type: 'checkbox',
        'data-acc-is-credit': '1',
        checked: Boolean(acc.is_credit_card),
      });
      const inCreditLimit = h('input', {
        type: 'text',
        class: 'input mono',
        'data-acc-credit-limit': '1',
        value: safeInt(acc.credit_limit_cents, 0) > 0 ? centsToInputStr(acc.credit_limit_cents) : '0',
        placeholder: trText('Ej. 1500000', 'e.g. 1500000'),
      });
      const inClosingDay = h('input', {
        type: 'number',
        class: 'input mono',
        'data-acc-closing-day': '1',
        min: '1',
        max: '31',
        value: String(Math.max(1, Math.min(31, safeInt(acc.closing_day, 25)))),
      });
      const inDueDay = h('input', {
        type: 'number',
        class: 'input mono',
        'data-acc-due-day': '1',
        min: '1',
        max: '31',
        value: String(Math.max(1, Math.min(31, safeInt(acc.due_day, 5)))),
      });
      const creditCardWrap = h(
        'div',
        {
          style: {
            display: acc.is_credit_card ? 'grid' : 'none',
            gridTemplateColumns: 'repeat(3, minmax(110px, 1fr))',
            gap: '8px',
            padding: '8px',
            borderRadius: '8px',
            background: 'rgba(56, 189, 248, 0.06)',
            border: '1px solid rgba(56, 189, 248, 0.25)',
          },
        },
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Límite de compra ($)', 'Credit limit ($)')), inCreditLimit),
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Día de cierre', 'Closing day')), inClosingDay),
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Día de vencimiento', 'Due day')), inDueDay)
      );
      chkIsCredit.addEventListener('change', () => {
        acc.is_credit_card = Boolean(chkIsCredit.checked);
        creditCardWrap.style.display = acc.is_credit_card ? 'grid' : 'none';
      });
      inCreditLimit.addEventListener('input', () => {
        const parsed = parseCalculatorToCents(inCreditLimit.value, { allowZero: true });
        if (parsed !== null) acc.credit_limit_cents = Math.max(0, parsed);
      });
      inClosingDay.addEventListener('input', () => {
        acc.closing_day = Math.max(1, Math.min(31, safeInt(inClosingDay.value, 25)));
      });
      inDueDay.addEventListener('input', () => {
        acc.due_day = Math.max(1, Math.min(31, safeInt(inDueDay.value, 5)));
      });

      const isOnlyOne = draftAccounts.length <= 1;
      const isConfirming = confirmingDeleteId === acc.id;
      const otherAccounts = draftAccounts.filter((a) => a.id !== acc.id);
      const usageCount = countAccountUsage(acc, liveTr);

      const rowCard = h('div', { class: 'fin-crud-row', style: { flexDirection: 'column', alignItems: 'stretch', gap: '8px' } });
      rowCard.appendChild(
        h(
          'div',
          { style: { display: 'grid', gridTemplateColumns: '1.35fr 1fr 1fr auto', gap: '8px', alignItems: 'end', width: '100%' } },
          h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Nombre de cuenta / banco', 'Account / bank name')), inName),
          h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Ícono', 'Icon')), selIcon),
          h(
            'label',
            { class: 'inspector-field' },
            h(
              'span',
              { class: 'inspector-label' },
              trText(`Saldo inicial (${currYmLbl})`, `Opening (${currYmLbl})`)
            ),
            inInit,
            !acc._isNew
              ? h(
                  'span',
                  { class: 'sub-hint mono', style: { fontSize: '10.5px', marginTop: '2px' } },
                  priorMonthsDelta !== 0
                    ? `${trText('Arrastre mes ant. · Hoy:', 'Carried over · Today:')} ${formatCents(liveClosingCents)}`
                    : `${trText('Saldo hoy:', 'Balance today:')} ${formatCents(liveClosingCents)}`
                )
              : null
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost btn-icon btn-sm',
              title: isOnlyOne ? trText('Debe conservar al menos una cuenta', 'Must keep at least one account') : trText(`Eliminar "${acc.name}"`, `Delete "${acc.name}"`),
              disabled: isOnlyOne,
              onClick: () => {
                if (isOnlyOne) return;
                if (acc._isNew) {
                  draftAccounts = draftAccounts.filter((_, i) => i !== idx);
                  renderRows();
                  return;
                }
                confirmingDeleteId = isConfirming ? null : acc.id;
                renderRows();
              },
            },
            financeIconSvg('trash', 13)
          )
        )
      );

      const chkYield = h('input', {
        type: 'checkbox',
        'data-acc-yield-enabled': '1',
        checked: Boolean(acc.yield_enabled),
      });
      const inYieldTna = h('input', {
        type: 'number',
        class: 'input mono',
        min: '0',
        max: '1000',
        step: '0.1',
        style: { width: '90px' },
        value: String(acc.yield_tna ?? 32),
        placeholder: '32',
      });
      const yieldWrap = h(
        'div',
        {
          style: {
            display: acc.yield_enabled ? 'flex' : 'none',
            alignItems: 'center',
            gap: '8px',
            flexWrap: 'wrap',
            padding: '8px 10px',
            borderRadius: '8px',
            background: 'color-mix(in srgb, var(--accent-emerald, #34D399) 8%, var(--bg-inset))',
            border: '1px solid color-mix(in srgb, var(--accent-emerald, #34D399) 28%, var(--border-hairline))',
          },
        },
        h('span', { class: 'inspector-label', style: { margin: 0 } }, trText('TNA Rendimientos (% anual, ej. Mercado Pago):', 'Yield APR (% annual, e.g. Mercado Pago):')),
        inYieldTna,
        h('span', { class: 'sub-hint', style: { fontSize: '11px' } }, trText('Calcula ganancia diaria y mensual estimada en tu tarjeta de billetera.', 'Estimates daily & monthly yield right on your wallet card.'))
      );
      chkYield.addEventListener('change', () => {
        acc.yield_enabled = Boolean(chkYield.checked);
        if (acc.yield_enabled && !acc.yield_tna) acc.yield_tna = safeNum(inYieldTna.value, 32);
        yieldWrap.style.display = acc.yield_enabled ? 'flex' : 'none';
      });
      inYieldTna.addEventListener('input', () => {
        acc.yield_tna = Math.max(0, Math.min(1000, safeNum(inYieldTna.value, 0)));
      });

      rowCard.appendChild(
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' } },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px' } }, h('span', { class: 'sub-hint' }, `${trText('Color', 'Color')}:`), swatchRow),
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' } },
            h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '11.5px', cursor: 'pointer', color: 'var(--text-primary)' } }, chkYield, trText('Genera rendimientos (MP / Remunerada)', 'Earns daily yield (MP / Savings)')),
            h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '11.5px', cursor: 'pointer', color: 'var(--text-primary)' } }, chkIsCredit, trText('Tarjeta de crédito', 'Credit card')),
            usageCount > 0 ? h('span', { class: 'sub-hint mono' }, `${usageCount} ${trText('registro(s) vinculados', 'linked record(s)')}`) : null
          )
        )
      );
      rowCard.appendChild(yieldWrap);
      rowCard.appendChild(creditCardWrap);

      if (isConfirming && otherAccounts.length > 0) {
        const selTarget = h(
          'select',
          { class: 'select', style: { minWidth: '170px' } },
          ...otherAccounts.map((o) => h('option', { value: o.id }, o.name))
        );
        rowCard.appendChild(
          h(
            'div',
            {
              style: {
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                flexWrap: 'wrap',
                padding: '8px 10px',
                borderRadius: '8px',
                background: 'rgba(248, 113, 113, 0.1)',
                border: '1px solid rgba(248, 113, 113, 0.3)',
              },
            },
            h(
              'span',
              { style: { fontSize: '12px', color: 'var(--text-primary)' } },
              usageCount > 0
                ? trText(`Tiene ${usageCount} movimiento(s). Reasignar a:`, `Has ${usageCount} transaction(s). Reassign to:`)
                : trText(`¿Eliminar "${acc.name}"? Reasignar si hubiera:`, `Delete "${acc.name}"? Reassign if needed:`)
            ),
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
              selTarget,
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-danger btn-sm',
                  onClick: async () => {
                    const targetId = selTarget.value || otherAccounts[0].id;
                    try {
                      await dispatchAction('account.delete', { id: acc.id, reassign_to: targetId });
                      draftAccounts = draftAccounts.filter((a) => a.id !== acc.id);
                      if (_selectedAccountFilter === acc.id) _selectedAccountFilter = 'all';
                      confirmingDeleteId = null;
                      renderRows();
                      showToast(trText(`Cuenta "${acc.name}" eliminada y movimientos reasignados.`, `Account "${acc.name}" deleted and entries reassigned.`), 'success');
                    } catch (err) {
                      showToast(err.message, 'error');
                    }
                  },
                },
                trText('Confirmar eliminar', 'Confirm delete')
              ),
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-ghost btn-sm',
                  onClick: () => {
                    confirmingDeleteId = null;
                    renderRows();
                  },
                },
                trText('Cancelar', 'Cancel')
              )
            )
          )
        );
      }

      listEl.appendChild(rowCard);
    });
  };
  renderRows();

  openModal({
    title: trText('Gestionar Cuentas y Bancos', 'Manage Accounts & Banks'),
    width: '700px',
    body: h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
      h(
        'div',
        { class: 'sub-hint' },
        trText('Renombrá cualquier banco o billetera sin perder movimientos, personalizá ícono/color o eliminá cuentas reasignando sus registros.', 'Rename any bank or wallet without losing transactions, customize icon/color, or delete accounts with automatic reassignment.')
      ),
      listEl,
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-sm',
          style: { alignSelf: 'flex-start' },
          onClick: () => {
            draftAccounts.push({
              id: `acc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
              name: `${trText('Cuenta', 'Account')} ${draftAccounts.length + 1}`,
              icon: 'bank',
              color: PRESET_COLOR_SWATCHES[draftAccounts.length % PRESET_COLOR_SWATCHES.length],
              initial_cents: 0,
              _isNew: true,
            });
            renderRows();
          },
        },
        financeIconSvg('plus', 13),
        trText('Agregar nueva cuenta', 'Add new account')
      )
    ),
    footer: [
      h('button', { type: 'button', class: 'btn', onClick: () => closeModal() }, trText('Cancelar', 'Cancel')),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-primary',
          onClick: async () => {
            const clean = [];
            for (const a of draftAccounts) {
              const name = String(a.name || '').trim();
              if (!name) {
                showToast(trText('Todas las cuentas deben tener nombre.', 'All accounts must have a name.'), 'error');
                return;
              }
              const itemObj = {
                id: a.id,
                name,
                icon: normalizeIconName(a.icon, 'bank'),
                color: a.color || '#38BDF8',
                initial_cents: safeInt(a.initial_cents, 0),
                is_credit_card: Boolean(a.is_credit_card),
              };
              if (itemObj.is_credit_card) {
                itemObj.credit_limit_cents = Math.max(0, safeInt(a.credit_limit_cents, 0));
                itemObj.closing_day = Math.max(1, Math.min(31, safeInt(a.closing_day, 25)));
                itemObj.due_day = Math.max(1, Math.min(31, safeInt(a.due_day, 5)));
              }
              if (a.yield_enabled) {
                itemObj.yield_enabled = true;
                itemObj.yield_tna = Math.max(0, Math.min(1000, safeNum(a.yield_tna, 32)));
              } else {
                itemObj.yield_enabled = false;
              }
              clean.push(itemObj);
            }
            const sumInitial = clean.reduce((acc, item) => acc + item.initial_cents, 0);
            try {
              await dispatchAction('treasury.config', {
                sub_accounts: clean,
                opening_balance_cents: sumInitial,
              });
              closeModal();
              showToast(trText('Cuentas actualizadas sin perder movimientos.', 'Accounts updated without losing transactions.'), 'success');
            } catch (err) {
              showToast(err.message, 'error');
            }
          },
        },
        trText('Guardar Cuentas', 'Save Accounts')
      ),
    ],
  });
}

// ============================================================================
// Contactos Frecuentes (Envíos de dinero + Selector rápido en Movimientos)
// ============================================================================
export function getFrequentContacts(tr = store.commandState?.treasury) {
  const unified = getUnifiedContacts();
  if (unified.length > 0) return unified;
  return (Array.isArray(tr?.contacts) ? tr.contacts : []).filter((c) => c && !c.deleted_at);
}

function getContactInitials(name) {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'C';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
}

export function openContactModal(existingContact = null, onSaved = null) {
  return openUnifiedContactModal(existingContact, {
    defaultKind: existingContact?.kind || 'business',
    onSaved,
  });
}

function _legacyOpenContactModalUnused(existingContact = null, onSaved = null) {
  const isEdit = Boolean(existingContact);
  let pickedColor = existingContact?.color || PRESET_COLOR_SWATCHES[0];

  const inName = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '80',
    value: existingContact?.name || '',
    placeholder: trText('Ej. María López / Propietario', 'e.g. Jane Doe / Landlord'),
  });
  const inAlias = h('input', {
    type: 'text',
    class: 'input mono',
    maxlength: '120',
    value: existingContact?.alias_or_cbu || '',
    placeholder: trText('Ej. maria.mp / 00000031000...', 'e.g. jane.wallet / routing...'),
  });
  const inBank = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '80',
    value: existingContact?.bank || '',
    placeholder: trText('Ej. MercadoPago, Galicia, Brubank', 'e.g. Chase, PayPal, Wise'),
  });
  const inTag = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '40',
    value: existingContact?.tag || '',
    placeholder: trText('Ej. Alquiler, Familia, Servicios', 'e.g. Rent, Family, Utilities'),
  });
  const inNotes = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '200',
    value: existingContact?.notes || '',
    placeholder: trText('Nota breve opcional…', 'Optional short note…'),
  });
  const swatchRow = buildSwatchRow(pickedColor, (col) => {
    pickedColor = col;
  });

  const submitContact = async () => {
    const name = inName.value.trim();
    if (!name) {
      showToast(trText('Ingresá el nombre del contacto.', 'Enter the contact name.'), 'error');
      return;
    }
    try {
      const res = await dispatchAction('treasury.contact.save', {
        id: isEdit ? existingContact.id : undefined,
        name,
        alias_or_cbu: inAlias.value.trim(),
        bank: inBank.value.trim(),
        tag: inTag.value.trim(),
        notes: inNotes.value.trim(),
        color: pickedColor,
      });
      closeModal();
      showToast(isEdit ? trText('Contacto actualizado.', 'Contact updated.') : trText('Contacto guardado.', 'Contact saved.'), 'success', { durationMs: 2000 });
      if (typeof onSaved === 'function') onSaved(res?.contact || null);
    } catch (err) {
      showToast(err?.message || trText('No se pudo guardar el contacto.', 'Could not save contact.'), 'error');
    }
  };

  inName.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      submitContact();
    }
  });

  openModal({
    title: isEdit ? trText('Editar contacto', 'Edit contact') : trText('Nuevo contacto', 'New contact'),
    width: '520px',
    body: h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
      h(
        'div',
        { style: { display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: '8px' } },
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Nombre', 'Name')), inName),
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Banco / Billetera', 'Bank / Wallet')), inBank)
      ),
      h(
        'div',
        { style: { display: 'grid', gridTemplateColumns: '1.3fr 1fr', gap: '8px' } },
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Alias / CBU / CVU', 'Alias / Account #')), inAlias),
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Etiqueta', 'Tag')), inTag)
      ),
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Nota', 'Note')), inNotes),
      h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px' } }, h('span', { class: 'sub-hint' }, `${trText('Color', 'Color')}:`), swatchRow)
    ),
    footer: [
      h('button', { type: 'button', class: 'btn', onClick: () => closeModal() }, trText('Cancelar', 'Cancel')),
      h('button', { type: 'button', class: 'btn btn-primary', onClick: submitContact }, trText('Guardar', 'Save')),
    ],
  });
}

let _fcFilterKind = 'all';
let _fcSearchQuery = '';
let _fcVisibleLimit = 6;

function renderFrequentContactsSection(tr, defaultAccId, defaultExpCat) {
  const allContacts = [...getFrequentContacts(tr)].sort((a, b) => {
    const cDiff = safeInt(b.send_count, 0) - safeInt(a.send_count, 0);
    if (cDiff !== 0) return cDiff;
    const sDiff = safeInt(b.total_sent_cents, 0) - safeInt(a.total_sent_cents, 0);
    if (sDiff !== 0) return sDiff;
    return String(a.name || '').localeCompare(String(b.name || ''));
  });

  const isPriv = Boolean(store.privacyMode);
  const friendCount = allContacts.filter((c) => c.kind !== 'business').length;
  const bizCount = allContacts.filter((c) => c.kind === 'business').length;

  const section = h('section', { class: 'visual-section-card fc-section-v2', 'data-frequent-contacts-section': '1' });
  const bodyHost = h('div', { class: 'fc-body-host' });

  const filterDefs = [
    { id: 'all', label: `${trText('Todos', 'All')} (${allContacts.length})` },
    { id: 'friend', label: `${trText('Amistosos', 'Friends')} (${friendCount})` },
    { id: 'business', label: `${trText('Comerciales', 'Business')} (${bizCount})` },
  ];

  const filterPillsWrap = h('div', { class: 'fc-filter-pills', role: 'tablist' });
  const filterBtns = {};
  filterDefs.forEach((f) => {
    const btn = h(
      'button',
      {
        type: 'button',
        class: `vnext-pill-btn fc-filter-pill ${_fcFilterKind === f.id ? 'is-accent' : ''}`,
        'data-fc-filter': f.id,
        onClick: () => {
          _fcFilterKind = f.id;
          _fcVisibleLimit = 6;
          Object.entries(filterBtns).forEach(([k, b]) => b.classList.toggle('is-accent', k === _fcFilterKind));
          paintContactsGrid();
        },
      },
      f.label
    );
    filterBtns[f.id] = btn;
    filterPillsWrap.appendChild(btn);
  });

  const searchInput = h('input', {
    type: 'search',
    class: 'fc-search-input',
    value: _fcSearchQuery,
    placeholder: trText('Buscar contacto, alias o rubro…', 'Search contact, alias or category…'),
    'data-fc-search': '1',
    onInput: (e) => {
      _fcSearchQuery = String(e.target.value || '');
      _fcVisibleLimit = 6;
      paintContactsGrid();
    },
  });

  const toolbar = h(
    'div',
    { class: 'fc-toolbar' },
    filterPillsWrap,
    h(
      'div',
      { class: 'fc-toolbar-right' },
      searchInput,
      h(
        'button',
        { type: 'button', class: 'btn btn-primary btn-sm', onClick: () => openContactModal(null) },
        financeIconSvg('plus', 13),
        trText('Nuevo contacto', 'New contact')
      )
    )
  );

  const paintContactsGrid = () => {
    clear(bodyHost);
    const q = _fcSearchQuery.trim().toLowerCase();
    const filtered = allContacts.filter((c) => {
      if (_fcFilterKind === 'friend' && c.kind === 'business') return false;
      if (_fcFilterKind === 'business' && c.kind !== 'business') return false;
      if (q) {
        const hay = `${c.name || ''} ${c.nickname || ''} ${c.bank || ''} ${c.alias_or_cbu || ''} ${c.category || ''} ${c.tag || ''} ${c.notes || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (filtered.length === 0) {
      bodyHost.appendChild(
        h(
          'div',
          { class: 'sub-hint', style: { padding: '14px 16px', borderRadius: '12px', background: 'var(--bg-inset)' } },
          allContacts.length === 0
            ? trText('Guardá alias/CBU frecuentes para enviar dinero en 1 clic.', 'Save frequent aliases/accounts to send money in 1 click.')
            : trText('Ningún contacto coincide con el filtro actual.', 'No contacts match the current filter.')
        )
      );
      return;
    }

    const visible = filtered.slice(0, _fcVisibleLimit);
    const cards = visible.map((contact, idx) => {
      const color = contact.color || PRESET_COLOR_SWATCHES[idx % PRESET_COLOR_SWATCHES.length];
      const sendCount = Math.max(0, safeInt(contact.send_count, 0));
      const totalSent = Math.max(0, safeInt(contact.total_sent_cents, 0));
      const rawAlias = String(contact.alias_or_cbu || '').trim();
      const shownAlias = rawAlias ? (isPriv ? '••••' : rawAlias) : '';
      const bankAlias = [contact.bank, shownAlias].filter(Boolean).join(' · ');

      const avatar = h('span', { class: 'contact-avatar' }, getContactInitials(contact.name));
      avatar.style.borderColor = color;
      avatar.style.color = color;

      const copyAliasBtn = rawAlias
        ? h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost btn-icon btn-sm fc-copy-btn',
              title: trText('Copiar alias/CBU (se limpia en 45s)', 'Copy alias/account (auto-clears in 45s)'),
              'data-fc-copy-alias': contact.id,
              onClick: async (e) => {
                e.stopPropagation();
                try {
                  await callCopyToClipboard(rawAlias, true);
                  const orig = copyAliasBtn.textContent;
                  copyAliasBtn.textContent = '✓';
                  showToast(trText('✓ Alias copiado (se limpiará del portapapeles en 45s).', '✓ Alias copied (auto-clears in 45s).'), 'success', 2200);
                  window.setTimeout(() => {
                    copyAliasBtn.textContent = orig;
                  }, 1500);
                } catch (_) {
                  showToast(trText('No se pudo copiar el alias.', 'Could not copy alias.'), 'error');
                }
              },
            },
            '⧉'
          )
        : null;

      const card = h(
        'article',
        { class: 'contact-card contact-card-v2', 'data-contact-card-id': contact.id },
        h(
          'div',
          { class: 'fc-card-top' },
          avatar,
          h(
            'div',
            { class: 'fc-card-identity' },
            h('strong', { class: 'fc-card-name', title: contact.name }, contact.name),
            h(
              'div',
              { class: 'fc-card-badges' },
              h(
                'span',
                { class: `ufp-kind-pill ${contact.kind === 'business' ? 'is-business' : 'is-friend'}` },
                contact.kind === 'business' ? trText('Comercial', 'Business') : trText('Amistoso', 'Friend')
              ),
              (contact.category || contact.tag) ? h('span', { class: 'tag fc-cat-tag' }, contact.category || contact.tag) : null
            )
          ),
          h(
            'div',
            { class: 'fc-card-actions' },
            copyAliasBtn,
            h(
              'button',
              {
                type: 'button',
                class: 'btn btn-ghost btn-icon btn-sm',
                title: trText('Editar contacto', 'Edit contact'),
                onClick: () => openContactModal(contact),
              },
              financeIconSvg('edit', 12)
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'btn btn-ghost btn-icon btn-sm',
                title: trText('Eliminar contacto', 'Delete contact'),
                onClick: async () => {
                  const ok = await confirmModal({
                    title: trText('Eliminar contacto', 'Delete contact'),
                    message: trText(`¿Quitar a "${contact.name}" de tus contactos frecuentes?`, `Remove "${contact.name}" from frequent contacts?`),
                    confirmLabel: trText('Eliminar', 'Delete'),
                    danger: true,
                  });
                  if (!ok) return;
                  try {
                    await dispatchAction('treasury.contact.delete', { id: contact.id });
                    showToast(trText('Contacto eliminado.', 'Contact deleted.'), 'info');
                  } catch (err) {
                    showToast(err?.message || trText('Error eliminando contacto.', 'Error deleting contact.'), 'error');
                  }
                },
              },
              financeIconSvg('trash', 12)
            )
          )
        ),
        bankAlias
          ? h('div', { class: 'fc-alias-row mono', title: isPriv ? '' : bankAlias }, bankAlias)
          : contact.notes
            ? h('div', { class: 'fc-alias-row', title: contact.notes }, contact.notes)
            : null,
        contact.notes && bankAlias
          ? h('div', { class: 'contact-note', title: contact.notes }, contact.notes)
          : null,
        h(
          'div',
          { class: 'contact-footer fc-card-footer' },
          h(
            'span',
            { class: 'contact-stats mono' },
            sendCount > 0
              ? trText(`${sendCount} envío${sendCount === 1 ? '' : 's'} · ${formatMoney(totalSent)}`, `${sendCount} transfer${sendCount === 1 ? '' : 's'} · ${formatMoney(totalSent)}`)
              : trText('Sin envíos aún', 'No transfers yet')
          ),
          h(
            'div',
            { class: 'fc-footer-btns' },
            contact.kind !== 'business'
              ? h(
                  'button',
                  {
                    type: 'button',
                    class: 'btn btn-soft btn-sm',
                    onClick: () => openFriendProfileModal(contact),
                  },
                  trText('Ver ficha', 'Profile')
                )
              : null,
            h(
              'button',
              {
                type: 'button',
                class: 'btn btn-primary btn-sm',
                onClick: () =>
                  openEditTxModal(null, {
                    kind: 'expense',
                    account: defaultAccId,
                    category: defaultExpCat,
                    contactId: contact.id,
                    concept: contact.kind === 'business' ? contact.name : `${trText('Envío a', 'Transfer to')} ${contact.name}`,
                  }),
              },
              financeIconSvg('arrow-up-right', 12),
              contact.kind === 'business' ? trText('Registrar gasto', 'Log expense') : trText('Enviar dinero', 'Send money')
            )
          )
        )
      );
      card.style.setProperty('--contact-accent', color);
      return card;
    });

    bodyHost.appendChild(h('div', { class: 'contact-cards-grid is-fullwidth-contacts' }, ...cards));

    if (filtered.length > visible.length) {
      const remaining = filtered.length - visible.length;
      bodyHost.appendChild(
        h(
          'div',
          { class: 'fc-pagination-row' },
          h(
            'button',
            {
              type: 'button',
              class: 'vnext-pill-btn',
              'data-fc-show-more': '1',
              onClick: () => {
                _fcVisibleLimit += 6;
                paintContactsGrid();
              },
            },
            trText(`Mostrar más (${remaining} restantes)`, `Show more (${remaining} left)`)
          )
        )
      );
    }
  };

  paintContactsGrid();
  section.append(toolbar, bodyHost);
  return section;
}

export function openPayslipCalculatorModal({ defaultAccountId = null } = {}) {
  const tr = store.commandState.treasury;
  const subAccounts = getSubAccounts(tr);
  const accIdInit = defaultAccountId || (_selectedAccountFilter !== 'all' ? _selectedAccountFilter : subAccounts[0]?.id || 'Banco');
  return openEditablePayslipModal({
    subAccounts,
    defaultAccountId: accIdInit,
    parseAmountToCents: parseCalculatorToCents,
    formatMoney,
    formatConceptWithAccount,
  });
}

export function openEditTxModal(existingTx = null, defaults = {}) {
  const tr = store.commandState.treasury;
  const subAccounts = getSubAccounts(tr);
  let catOptions = getAllCategoryOptions(tr);
  const contacts = getFrequentContacts(tr);
  const isEdit = Boolean(existingTx);
  const rememberedAcc =
    tr?.last_used_account_id && subAccounts.some((a) => a.id === tr.last_used_account_id)
      ? tr.last_used_account_id
      : '';
  const fallbackAcc =
    _selectedAccountFilter !== 'all'
      ? _selectedAccountFilter
      : rememberedAcc || subAccounts[0]?.id || 'Banco';
  const defaultAcc = defaults.account || fallbackAcc;
  const parsedAcc = isEdit
    ? extractTxAccount(existingTx, subAccounts)
    : { account: defaultAcc, cleanConcept: defaults.concept || '' };
  const initialKind = isEdit ? existingTx.kind : defaults.kind || 'expense';
  const initialContactId = isEdit ? existingTx.contact_id || '' : defaults.contactId || '';
  const initialDate = isEdit
    ? existingTx.date
    : /^\d{4}-\d{2}-\d{2}$/.test(String(defaults.date || ''))
      ? defaults.date
      : todayIsoDate();

  let initialCatId = defaults.category || catOptions[0]?.id || 'general';
  if (isEdit) {
    const byId = catOptions.find((c) => c.id === existingTx.category);
    const byCustom = existingTx.custom_category
      ? catOptions.find((c) => c.label.toLowerCase() === String(existingTx.custom_category).toLowerCase())
      : null;
    initialCatId = byId?.id || byCustom?.id || 'general';
  } else if (!catOptions.some((c) => c.id === initialCatId)) {
    initialCatId = catOptions[0]?.id || 'general';
  }

  const selAccount = h(
    'select',
    { class: 'select' },
    ...subAccounts.map((a) => h('option', { value: a.id, selected: parsedAcc.account === a.id }, a.name))
  );
  const fallbackTarget = subAccounts.find((a) => a.id !== parsedAcc.account)?.id || subAccounts[0]?.id || 'Ahorro';
  const selTargetAccount = h(
    'select',
    { class: 'select' },
    ...subAccounts.map((a) =>
      h(
        'option',
        { value: a.id, selected: (existingTx?.target_account_id || defaults.target_account_id || fallbackTarget) === a.id },
        a.name
      )
    )
  );
  let activeKind = initialKind;
  const selKind = h(
    'select',
    { class: 'select', style: { display: 'none' } },
    h('option', { value: 'expense', selected: initialKind === 'expense' }, trText('Gasto', 'Expense')),
    h('option', { value: 'income', selected: initialKind === 'income' }, trText('Ingreso', 'Income')),
    h('option', { value: 'transfer', selected: initialKind === 'transfer' }, trText('⇄ Transferencia entre cuentas', '⇄ Account transfer'))
  );
  const kindButtons = {};
  const kindSegBar = h(
    'div',
    { class: 'fin-type-seg', role: 'tablist', 'aria-label': trText('Tipo de movimiento', 'Entry type') },
    ...[
      { val: 'expense', label: trText('Gasto', 'Expense'), cls: 'is-expense', icon: 'arrow-down' },
      { val: 'income', label: trText('Ingreso', 'Income'), cls: 'is-income', icon: 'arrow-up' },
      { val: 'transfer', label: trText('Transferencia', 'Transfer'), cls: 'is-transfer', icon: 'transfer' },
    ].map((opt) => {
      const btn = h(
        'button',
        {
          type: 'button',
          class: `fin-type-seg-btn ${opt.cls}${initialKind === opt.val ? ' active' : ''}`,
          role: 'tab',
          'aria-selected': initialKind === opt.val ? 'true' : 'false',
          onClick: () => {
            activeKind = opt.val;
            selKind.value = opt.val;
            syncKindUI();
          },
        },
        financeIconSvg(opt.icon, 13),
        opt.label
      );
      kindButtons[opt.val] = btn;
      return btn;
    })
  );

  const calc = createMiniCalcInput(isEdit ? centsToInputStr(existingTx.amount_cents) : '', trText('Ej. 1.250 o 450*2+100', 'e.g. 1250 or 450*2+100'));
  const fxStrip = createUsdArsCalculatorStrip({
    targetInput: calc.input,
    initialUsdCents: isEdit ? safeInt(existingTx.fx_usd_cents, 0) : safeInt(defaults.fx_usd_cents, 0),
    initialRate: isEdit ? safeNum(existingTx.fx_rate, 0) : safeNum(defaults.fx_rate, 0),
    initialTaxPct: isEdit ? safeNum(existingTx.fx_tax_pct, 0) : safeNum(defaults.fx_tax_pct, 0),
    initialMode: isEdit ? existingTx.fx_payment_mode || 'arq_0pct' : defaults.fx_payment_mode || 'arq_0pct',
  });

  const selCat = h(
    'select',
    { class: 'select' },
    ...catOptions.map((c) => h('option', { value: c.id, selected: initialCatId === c.id }, c.label))
  );
  const syncCategorySelect = (preferredId = '') => {
    const prevVal = preferredId || selCat.value || initialCatId;
    catOptions = getAllCategoryOptions(store.commandState?.treasury || tr);
    clear(selCat);
    catOptions.forEach((c) => {
      selCat.appendChild(h('option', { value: c.id, selected: prevVal === c.id }, c.label));
    });
    if (catOptions.some((c) => c.id === prevVal)) {
      selCat.value = prevVal;
    } else if (catOptions[0]) {
      selCat.value = catOptions[0].id;
    }
    try {
      selCat.focus({ preventScroll: true });
    } catch {
      selCat.focus();
    }
  };
  const inConcept = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '180',
    value: isEdit ? parsedAcc.cleanConcept : defaults.concept || '',
    placeholder: trText('Ej. Supermercado, Sueldo, Alquiler…', 'e.g. Groceries, Salary, Rent…'),
  });
  const inDate = h('input', {
    type: 'date',
    class: 'input mono',
    value: initialDate,
  });

  let lastAutoConcept = defaults.concept || '';
  const selContact = h(
    'select',
    { class: 'select' },
    h('option', { value: '', selected: !initialContactId }, trText('Sin contacto', 'No contact')),
    ...contacts.map((c) => {
      const kindTag = c.kind === 'business' ? `[${trText('Comercio', 'Business')}] ` : '';
      const suffix = c.bank ? ` · ${c.bank}` : c.category ? ` · ${c.category}` : '';
      return h(
        'option',
        { value: c.id, selected: initialContactId === c.id },
        `${kindTag}${c.name}${suffix}`
      );
    })
  );
  selContact.addEventListener('change', () => {
    const cObj = contacts.find((c) => c.id === selContact.value);
    if (cObj) {
      const cur = inConcept.value.trim();
      if (!cur || cur === lastAutoConcept) {
        lastAutoConcept = `${trText('Envío a', 'Transfer to')} ${cObj.name}`;
        inConcept.value = lastAutoConcept;
      }
    }
  });

  // Creación inline de contacto sin salir ni cerrar la ventana del movimiento
  const inlineNewContactWrap = h('div', {
    style: {
      display: 'none',
      marginTop: '6px',
      padding: '10px',
      borderRadius: '9px',
      background: 'var(--bg-inset)',
      border: '1px solid var(--border-hairline)',
      flexDirection: 'column',
      gap: '8px',
    },
  });
  const inQuickContactName = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '80',
    placeholder: trText('Nombre del contacto *', 'Contact name *'),
  });
  const inQuickContactBank = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '80',
    placeholder: trText('Banco / Billetera (opcional)', 'Bank / Wallet (optional)'),
  });
  const inQuickContactAlias = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '120',
    placeholder: trText('Alias o CBU/CVU (opcional)', 'Alias / IBAN (optional)'),
  });
  const btnToggleInlineContact = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-sm',
      'data-inline-new-contact-toggle': '1',
      style: { padding: '4px 9px', fontSize: '11.5px', flexShrink: '0' },
      onClick: () => {
        const opening = inlineNewContactWrap.style.display === 'none';
        inlineNewContactWrap.style.display = opening ? 'flex' : 'none';
        if (opening) inQuickContactName.focus();
      },
    },
    financeIconSvg('plus', 12),
    trText('Nuevo contacto', 'New contact')
  );
  const btnSaveInlineContact = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-primary btn-sm',
      'data-inline-save-contact': '1',
      onClick: async () => {
        const cname = String(inQuickContactName.value || '').trim();
        if (!cname) {
          showToast(trText('Escribí el nombre del contacto.', 'Enter contact name.'), 'error');
          inQuickContactName.focus();
          return;
        }
        btnSaveInlineContact.disabled = true;
        try {
          const res = await dispatchAction(
            'treasury.contact.save',
            {
              name: cname,
              bank: String(inQuickContactBank.value || '').trim(),
              alias_or_cbu: String(inQuickContactAlias.value || '').trim(),
              tag: '',
              notes: '',
              color: '#38BDF8',
            },
            { recordUndo: false, rerender: false }
          );
          const created = res?.data?.contact || (store.commandState?.treasury?.contacts || []).slice(-1)[0];
          const updatedContacts = Array.isArray(store.commandState?.treasury?.contacts)
            ? store.commandState.treasury.contacts
            : contacts;
          contacts.splice(0, contacts.length, ...updatedContacts);
          clear(selContact);
          selContact.appendChild(h('option', { value: '' }, trText('Sin contacto', 'No contact')));
          updatedContacts.forEach((c) => {
            selContact.appendChild(
              h(
                'option',
                { value: c.id, selected: created && c.id === created.id },
                c.bank ? `${c.name} · ${c.bank}` : c.name
              )
            );
          });
          if (created?.id) {
            selContact.value = created.id;
            const cur = inConcept.value.trim();
            if (!cur || cur === lastAutoConcept) {
              lastAutoConcept = `${trText('Envío a', 'Transfer to')} ${created.name || cname}`;
              inConcept.value = lastAutoConcept;
            }
          }
          inQuickContactName.value = '';
          inQuickContactBank.value = '';
          inQuickContactAlias.value = '';
          inlineNewContactWrap.style.display = 'none';
          showToast(trText(`Contacto "${cname}" guardado y seleccionado.`, `Contact "${cname}" saved & selected.`), 'success', { durationMs: 1800 });
        } catch (err) {
          showToast(err.message, 'error');
        } finally {
          btnSaveInlineContact.disabled = false;
        }
      },
    },
    financeIconSvg('check', 12),
    trText('Guardar y seleccionar', 'Save & select')
  );
  inlineNewContactWrap.appendChild(
    h(
      'div',
      { style: { fontSize: '11.5px', fontWeight: '700', color: 'var(--text-primary)' } },
      trText('Nuevo contacto rápido (sin salir de esta ventana)', 'Quick new contact (stays in this dialog)')
    )
  );
  inlineNewContactWrap.appendChild(inQuickContactName);
  inlineNewContactWrap.appendChild(
    h(
      'div',
      { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '8px' } },
      inQuickContactBank,
      inQuickContactAlias
    )
  );
  inlineNewContactWrap.appendChild(
    h(
      'div',
      { style: { display: 'flex', justifyContent: 'flex-end', gap: '6px' } },
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-sm',
          onClick: () => {
            inlineNewContactWrap.style.display = 'none';
          },
        },
        trText('Cancelar', 'Cancel')
      ),
      btnSaveInlineContact
    )
  );

  const contactField = h(
    'div',
    { class: 'inspector-field' },
    h(
      'div',
      { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' } },
      h('span', { class: 'inspector-label' }, trText('Contacto destinatario (opcional)', 'Recipient contact (optional)')),
      btnToggleInlineContact
    ),
    selContact,
    inlineNewContactWrap
  );

  const targetField = h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Cuenta Destino', 'Destination Account')), selTargetAccount);
  const catWrap = h(
    'div',
    { style: { display: 'flex', gap: '6px', alignItems: 'center' } },
    selCat,
    h(
      'button',
      {
        type: 'button',
        class: 'btn btn-ghost btn-sm',
        title: trText('Administrar categorías', 'Manage categories'),
        onClick: () =>
          openCustomCategoriesModal(
            (createdCat) => {
              syncCategorySelect(createdCat?.id || selCat.value);
            },
            { stacked: true, closeOnAdd: true }
          ),
      },
      '+'
    )
  );
  const catField = h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Categoría', 'Category')), catWrap);

  const initIncCls = existingTx?.income_class || defaults.income_class || resolveTxIncomeClass(existingTx, tr) || 'fixed_salary';
  const selIncomeClass = h(
    'select',
    { class: 'select', 'data-tx-income-class': '1' },
    ...INCOME_CLASSES.map((ic) =>
      h('option', { value: ic.id, selected: initIncCls === ic.id }, trText(ic.label, ic.labelEn))
    )
  );
  const chkReimbursement = h('input', {
    type: 'checkbox',
    checked: Boolean(existingTx?.is_reimbursement),
    'data-tx-reimbursement': '1',
  });
  const reimbRow = h(
    'label',
    {
      style: {
        display: initIncCls === 'extraordinary' || existingTx?.is_reimbursement ? 'inline-flex' : 'none',
        alignItems: 'center',
        gap: '6px',
        fontSize: '11.5px',
        cursor: 'pointer',
      },
    },
    chkReimbursement,
    trText('Es un reintegro / devolución (excluir del Diezmo y Sueldo)', 'Reimbursement / refund (exclude from Tithe & Salary)')
  );
  selIncomeClass.addEventListener('change', () => {
    const isExtra = selIncomeClass.value === 'extraordinary';
    reimbRow.style.display = isExtra ? 'inline-flex' : 'none';
    if (!isExtra) chkReimbursement.checked = false;
  });
  const incomeClassHelpBtn = buildHelpQBtn({
    title: trText('¿Para qué sirve la Clasificación del Ingreso?', 'Why Income Classification exists'),
    subtitle: trText('Diferencia entre Categoría y Clasificación', 'Difference between Category and Classification'),
    explanation: trText(
      'Tu Categoría ordena de dónde vino la plata (Sueldo, Diseño, Venta, Regalo…). Esta Clasificación le indica a BI Personal y a Diezmo si ese dinero es ingreso fijo mensual habitual o si fue algo eventual o un reintegro.',
      'Your Category organizes where the money came from (Salary, Freelance, Gift…). Classification tells Personal BI and Tithe whether it counts as regular monthly income or as one-off / refund money.'
    ),
    formula: trText(
      'Ejemplo: si te devuelven plata de una compra compartida, marcá "Extraordinario / Reintegro" para que no infle falsamente tu sueldo mensual ni tu Diezmo.',
      'Example: if a friend reimburses you for dinner, mark "Extraordinary / Refund" so it does not falsely inflate your monthly salary or Tithe.'
    ),
  });
  incomeClassHelpBtn.setAttribute('data-income-class-help', '1');

  const incomeClassWrap = h(
    'div',
    { class: 'fin-income-class-wrap', style: { display: initialKind === 'income' ? 'flex' : 'none', flexDirection: 'column', gap: '6px' } },
    h(
      'label',
      { class: 'inspector-field' },
      h(
        'span',
        { class: 'inspector-label', style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
        h('span', null, trText('Clasificación del Ingreso', 'Income Classification')),
        incomeClassHelpBtn
      ),
      selIncomeClass
    ),
    reimbRow
  );

  const payslipBtnInTx = !isEdit && getExperienceLevel(tr) !== 'low'
    ? h(
        'button',
        {
          type: 'button',
          class: 'btn btn-ghost btn-sm',
          'data-open-payslip-calc': '1',
          style: { display: initialKind === 'income' ? 'inline-flex' : 'none', alignSelf: 'flex-start' },
          onClick: () => openPayslipCalculatorModal({ defaultAccountId: selAccount.value }),
        },
        financeIconSvg('receipt', 13),
        trText('Calculadora de Recibo de Sueldo', 'Payslip Salary Calculator')
      )
    : null;

  const syncKindUI = () => {
    activeKind = selKind.value || activeKind;
    Object.entries(kindButtons).forEach(([k, btn]) => {
      const on = k === activeKind;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    const isTransfer = activeKind === 'transfer';
    targetField.style.display = isTransfer ? 'flex' : 'none';
    catField.style.display = isTransfer ? 'none' : 'flex';
    contactField.style.display = activeKind === 'income' ? 'none' : 'flex';
    incomeClassWrap.style.display = activeKind === 'income' ? 'flex' : 'none';
    if (payslipBtnInTx) {
      payslipBtnInTx.style.display = activeKind === 'income' ? 'inline-flex' : 'none';
    }
    if (isTransfer && !inConcept.value.trim()) {
      inConcept.placeholder = trText('Transferencia entre cuentas', 'Account-to-account transfer');
    }
  };
  selKind.addEventListener('change', syncKindUI);
  syncKindUI();

  const submitTx = async () => {
    const isTransfer = selKind.value === 'transfer';
    const cents = parseCalculatorToCents(calc.input.value);
    if (!cents) {
      showToast(trText('Ingresá un monto positivo válido o expresión matemática.', 'Enter a valid positive amount or math expression.'), 'error');
      return;
    }
    if (isTransfer && selAccount.value === selTargetAccount.value) {
      showToast(trText('La cuenta origen y destino deben ser distintas.', 'Source and destination accounts must differ.'), 'error');
      return;
    }
    const rawConcept =
      inConcept.value.trim() ||
      (isTransfer ? `${trText('Transferencia a', 'Transfer to')} ${subAccounts.find((a) => a.id === selTargetAccount.value)?.name || selTargetAccount.value}` : '');
    if (!rawConcept) {
      showToast(trText('Ingresá el concepto del movimiento.', 'Enter a transaction description.'), 'error');
      return;
    }
    const pickedCat = catOptions.find((c) => c.id === selCat.value) || catOptions[0];
    const pickedContactId = selKind.value !== 'income' && selContact.value ? selContact.value : '';
    const fxMeta = fxStrip.getFxMeta();
    const txPayload = {
      id: isEdit ? existingTx.id : undefined,
      kind: selKind.value,
      amount_cents: cents,
      category: isTransfer ? 'investment' : pickedCat?.id || 'general',
      custom_category: isTransfer ? '' : pickedCat?.isCustom ? pickedCat.label : '',
      account_id: selAccount.value,
      target_account_id: isTransfer ? selTargetAccount.value : '',
      concept: isTransfer ? rawConcept : formatConceptWithAccount(selAccount.value, rawConcept),
      date: inDate.value,
      ...(selKind.value === 'income'
        ? {
            income_class: selIncomeClass.value || 'fixed_salary',
            is_reimbursement: Boolean(chkReimbursement.checked),
          }
        : {}),
      ...fxMeta,
    };
    if (pickedContactId) {
      txPayload.contact_id = pickedContactId;
    }
    try {
      await dispatchAction(isEdit ? 'treasury.save_tx' : 'treasury.transaction.add', txPayload);
      closeModal();
      showToast(
        isEdit
          ? trText('Movimiento actualizado.', 'Entry updated.')
          : isTransfer
            ? trText('Transferencia registrada.', 'Transfer recorded.')
            : trText('Movimiento registrado.', 'Entry recorded.'),
        'success',
        { durationMs: 2200 }
      );
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  calc.input.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      submitTx();
    }
  });

  // 3-4 chips de gastos frecuentes reales (excluyendo transferencias y préstamos reembolsables is_reimbursement)
  const quickFrequentChipsWrap = !isEdit
    ? (() => {
        const freqMap = new Map();
        (Array.isArray(tr?.transactions) ? tr.transactions : []).forEach((t) => {
          if (!isRealConsumptionExpense(t)) return;
          const clean = extractTxAccount(t, subAccounts).cleanConcept.trim();
          if (!clean || clean.length < 2) return;
          const key = clean.toLowerCase();
          const cur = freqMap.get(key) || { label: clean, count: 0, category: t.category || 'general', amountCents: safeInt(t.amount_cents, 0), accountId: extractTxAccount(t, subAccounts).account };
          cur.count += 1;
          cur.amountCents = safeInt(t.amount_cents, cur.amountCents);
          freqMap.set(key, cur);
        });
        const topFreq = Array.from(freqMap.values())
          .sort((a, b) => b.count - a.count)
          .slice(0, 4);
        if (topFreq.length === 0) return null;
        return h(
          'div',
          { class: 'fin-quick-tx-chips', 'data-quick-tx-chips': '1' },
          h('span', { class: 'fin-quick-tx-chips-lbl' }, trText('Frecuentes:', 'Frequent:')),
          ...topFreq.map((item) =>
            h(
              'button',
              {
                type: 'button',
                class: 'fin-quick-tx-chip',
                onClick: () => {
                  selKind.value = 'expense';
                  activeKind = 'expense';
                  syncKindUI();
                  inConcept.value = item.label;
                  if (item.amountCents > 0 && !calc.input.value.trim()) {
                    calc.input.value = centsToInputStr(item.amountCents);
                    calc.input.dispatchEvent(new Event('input'));
                  }
                  if (item.category && catOptions.some((c) => c.id === item.category)) {
                    selCat.value = item.category;
                  }
                  if (item.accountId && subAccounts.some((a) => a.id === item.accountId)) {
                    selAccount.value = item.accountId;
                  }
                },
              },
              item.label
            )
          )
        );
      })()
    : null;

  openModal({
    title: isEdit
      ? trText('Editar movimiento', 'Edit entry')
      : initialKind === 'income'
        ? trText('Nuevo ingreso', 'New income')
        : initialKind === 'transfer'
          ? trText('Nueva transferencia', 'New transfer')
          : defaults.contactId
            ? trText('Enviar dinero', 'Send money')
            : trText('Nuevo movimiento', 'New entry'),
    width: '560px',
    body: h(
      'div',
      { class: 'fin-tx-modal-shell' },
      selKind,
      kindSegBar,
      quickFrequentChipsWrap,
      payslipBtnInTx,
      incomeClassWrap,
      h(
        'div',
        { class: 'fin-tx-amount-hero' },
        h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
          h('span', { class: 'inspector-label' }, trText('Monto ($) · Calculadora rápida', 'Amount ($) · Quick calc')),
          h('span', { class: 'sub-hint', style: { fontSize: '11px' } }, trText('Acepta expresiones como 1500*3+200', 'Supports expressions like 1500*3+200'))
        ),
        calc.input,
        calc.preview,
        fxStrip.container
      ),
      h(
        'div',
        { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' } },
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Cuenta / Billetera', 'Account / Wallet')), selAccount),
        targetField,
        catField,
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Fecha', 'Date')), inDate)
      ),
      contactField,
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Descripción o referencia', 'Description or reference')), inConcept)
    ),
    footer: [
      h('button', { type: 'button', class: 'btn', onClick: () => closeModal() }, trText('Cancelar', 'Cancel')),
      h('button', { type: 'button', class: 'btn btn-primary', onClick: submitTx }, trText('Guardar movimiento', 'Save entry')),
    ],
  });
}

export function openBudgetConfigModal() {
  const tr = store.commandState.treasury;
  const expCats = getExpenseCategories(tr);
  const existingCats = tr.category_budgets || {};

  const inBudget = h('input', {
    type: 'text',
    class: 'input mono',
    value: tr.monthly_budget_cents > 0 ? centsToInputStr(tr.monthly_budget_cents) : '0',
  });

  const catInputs = expCats.map((cat) => {
    const val = safeInt(existingCats[cat.id], 0);
    const inp = h('input', {
      type: 'text',
      class: 'input mono',
      value: val > 0 ? centsToInputStr(val) : '0',
    });
    return { cat, inp };
  });

  openModal({
    title: trText('Configurar Presupuestos Mensuales', 'Configure Monthly Budgets'),
    width: '500px',
    body: h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
      h(
        'label',
        { class: 'inspector-field' },
        h('span', { class: 'inspector-label' }, trText('Tope mensual total ($, 0 = automático según categorías)', 'Global monthly cap ($, 0 = auto-sum of categories)')),
        inBudget
      ),
      h(
        'div',
        { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '10px' } },
        ...catInputs.map(({ cat, inp }) =>
          h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, `${trText('Tope', 'Cap')} ${cat.name} ($)`), inp)
        )
      )
    ),
    footer: [
      h('button', { type: 'button', class: 'btn', onClick: () => closeModal() }, trText('Cancelar', 'Cancel')),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-primary',
          onClick: async () => {
            const rawBud = inBudget.value.trim();
            const budCents = rawBud === '0' || rawBud === '' ? 0 : parseCalculatorToCents(rawBud, { allowZero: true });
            if (budCents === null) {
              showToast(trText('Revisá el tope mensual total.', 'Check the global monthly cap.'), 'error');
              return;
            }
            const nextCatBudgets = {};
            for (const { cat, inp } of catInputs) {
              const cVal = parseCalculatorToCents(inp.value, { allowZero: true });
              if (cVal === null) {
                showToast(trText(`Monto inválido en ${cat.name}.`, `Invalid amount for ${cat.name}.`), 'error');
                return;
              }
              if (cVal > 0) nextCatBudgets[cat.id] = cVal;
            }
            const effectiveGlobal =
              budCents > 0 ? budCents : Object.values(nextCatBudgets).reduce((s, v) => s + v, 0);
            try {
              await dispatchAction('treasury.config', {
                monthly_budget_cents: effectiveGlobal,
                category_budgets: nextCatBudgets,
              });
              closeModal();
              showToast(trText('Presupuestos actualizados.', 'Budgets updated.'), 'success');
            } catch (err) {
              showToast(err.message, 'error');
            }
          },
        },
        trText('Guardar', 'Save')
      ),
    ],
  });
}

export function openShopItemModal(existing = null) {
  const isEdit = Boolean(existing);
  const inTitle = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '200',
    value: isEdit ? existing.title : '',
    placeholder: trText('Ej. Pedir mi comida favorita / 1 hora de gaming libre', 'e.g. Order favorite meal / 1h guilt-free gaming'),
  });
  const inDesc = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '500',
    value: isEdit ? existing.description : '',
    placeholder: trText('Descripción clara y humana de la recompensa...', 'Clear description of the reward...'),
  });
  const inCost = h('input', {
    type: 'number',
    class: 'input mono',
    min: '1',
    max: '1000000',
    value: isEdit ? existing.cost_credits : '150',
  });

  openModal({
    title: isEdit ? trText('Editar recompensa de tienda', 'Edit shop reward') : trText('Nueva recompensa de tienda', 'New shop reward'),
    body: h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Nombre de la recompensa', 'Reward title')), inTitle),
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Descripción', 'Description')), inDesc),
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Costo en créditos', 'Credit cost')), inCost)
    ),
    footer: [
      h('button', { type: 'button', class: 'btn', onClick: () => closeModal() }, trText('Cancelar', 'Cancel')),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-primary',
          onClick: async () => {
            if (!inTitle.value.trim()) {
              showToast(trText('Escribí un título para la recompensa.', 'Enter a reward title.'), 'error');
              return;
            }
            try {
              await dispatchAction('shop.save_item', {
                id: isEdit ? existing.id : undefined,
                title: inTitle.value,
                description: inDesc.value,
                cost_credits: Number.parseInt(inCost.value, 10) || 100,
              });
              closeModal();
              showToast(trText('Catálogo actualizado.', 'Shop catalog updated.'), 'success');
            } catch (err) {
              showToast(err.message, 'error');
            }
          },
        },
        trText('Guardar', 'Save')
      ),
    ],
  });
}

function pickShopItemIcon(item) {
  const hay = `${item.title} ${item.description || ''}`.toLowerCase();
  if (hay.includes('gaming') || hay.includes('juego') || hay.includes('jugar') || hay.includes('game')) return 'gamepad';
  if (hay.includes('comida') || hay.includes('cena') || hay.includes('café') || hay.includes('delivery') || hay.includes('food') || hay.includes('coffee')) return 'coffee';
  if (hay.includes('tarde') || hay.includes('descanso') || hay.includes('desconexión') || hay.includes('serie') || hay.includes('rest') || hay.includes('movie')) return 'moon';
  return 'bag';
}

// ============================================================================
// Componentes Visuales SVG: Sparklines + Gráficos + Ritmo Diario
// ============================================================================
function buildAssetSparklineSvg(rawPoints, { positive = true, ticker = '', fallbackPrice = 0 } = {}) {
  const clean = (Array.isArray(rawPoints) ? rawPoints : [])
    .map((v) => Number(v))
    .filter((v) => Number.isFinite(v) && v >= 0);

  let points = clean.slice(-7);
  if (points.length === 1) {
    points = [points[0], points[0], points[0], points[0], points[0]];
  } else if (points.length === 0) {
    const base = Math.max(1, safeNum(fallbackPrice, 100));
    points = [base, base, base, base, base];
  }

  const minV = Math.min(...points);
  const maxV = Math.max(...points);
  const span = maxV - minV;
  const W = 128;
  const H = 36;
  const padX = 5;
  const padY = 5;
  const plotW = W - padX * 2;
  const plotH = H - padY * 2;
  const strokeCol = positive ? '#34D399' : '#F87171';
  const gradId = `spGrad-${String(ticker || 'asset').replace(/[^a-zA-Z0-9]/g, '')}-${positive ? 'up' : 'dn'}`;

  const coords = points.map((v, i) => {
    const x = padX + (points.length > 1 ? (i / (points.length - 1)) * plotW : plotW / 2);
    const y = span > 0 ? padY + plotH * (1 - (v - minV) / span) : H / 2;
    return { x, y, val: v, dayOffset: points.length - 1 - i };
  });

  const lineD = coords
    .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ');
  const areaD = `${lineD} L ${coords[coords.length - 1].x.toFixed(1)} ${H - 2} L ${coords[0].x.toFixed(1)} ${H - 2} Z`;

  const sparkSvg = svg('svg', {
    class: 'asset-sparkline-svg',
    width: String(W),
    height: String(H),
    viewBox: `0 0 ${W} ${H}`,
    role: 'img',
    'aria-label': `${trText('Tendencia 5 días', '5-day trend')} ${ticker || trText('activo', 'asset')}`,
  });

  sparkSvg.appendChild(
    svg(
      'defs',
      null,
      svg(
        'linearGradient',
        { id: gradId, x1: '0', y1: '0', x2: '0', y2: '1' },
        svg('stop', { offset: '0%', 'stop-color': strokeCol, 'stop-opacity': '0.32' }),
        svg('stop', { offset: '100%', 'stop-color': strokeCol, 'stop-opacity': '0.02' })
      )
    )
  );

  const areaEl = svg('path', {
    d: areaD,
    class: 'fin-svg-area',
    fill: `url(#${gradId})`,
  });
  const reduced = isReducedAnim();
  if (!reduced) {
    areaEl.style.opacity = '0';
    areaEl.style.transition = 'opacity 0.55s ease 0.12s';
  }
  sparkSvg.appendChild(areaEl);

  const pathEl = svg('path', {
    d: lineD,
    class: 'fin-svg-line',
    fill: 'none',
    stroke: strokeCol,
    'stroke-width': '2',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'stroke-dasharray': reduced ? 'none' : '220',
    'stroke-dashoffset': reduced ? '0' : '220',
  });
  if (!reduced) {
    pathEl.style.transition = 'stroke-dashoffset 0.65s cubic-bezier(0.22, 1, 0.36, 1)';
    scheduleChartAnim(() => {
      pathEl.setAttribute('stroke-dashoffset', '0');
      areaEl.style.opacity = '1';
    });
  }
  sparkSvg.appendChild(pathEl);

  coords.forEach((pt, idx) => {
    const baseR = idx === coords.length - 1 ? 3 : 2.1;
    const dot = svg('circle', {
      cx: pt.x.toFixed(1),
      cy: pt.y.toFixed(1),
      r: String(baseR),
      class: 'fin-svg-dot',
      fill: strokeCol,
      stroke: 'var(--bg-elevated, #111827)',
      'stroke-width': '1.2',
    });
    dot.style.transition = 'r 140ms ease, opacity 240ms ease';
    const hitCol = svg('rect', {
      x: Math.max(0, pt.x - plotW / Math.max(2, coords.length) / 2).toFixed(1),
      y: '0',
      width: Math.max(12, plotW / Math.max(1, coords.length)).toFixed(1),
      height: String(H),
      fill: 'transparent',
    });
    hitCol.style.cursor = 'crosshair';
    const dayLbl = pt.dayOffset === 0 ? trText('Último cierre', 'Latest close') : trText(`Hace ${pt.dayOffset}d`, `${pt.dayOffset}d ago`);
    const firstV = points[0] || pt.val;
    const chgFromStart = firstV > 0 ? ((pt.val - firstV) / firstV) * 100 : 0;
    hitCol.addEventListener('mouseenter', (ev) => {
      dot.setAttribute('r', '4.2');
      showTooltip(
        h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: '2px', fontSize: '11.5px' } },
          h('strong', null, `${ticker || trText('Activo', 'Asset')} · ${dayLbl}`),
          h('span', { class: 'mono' }, `${trText('Precio', 'Price')}: ${formatMoney(Math.round(pt.val * 100))}`),
          h(
            'span',
            { class: 'mono', style: { color: chgFromStart >= 0 ? INK_EMERALD : INK_DANGER } },
            `${trText('Var. 5d', '5d chg')}: ${formatPct(chgFromStart)}`
          )
        ),
        ev.clientX,
        ev.clientY
      );
    });
    hitCol.addEventListener('mousemove', (ev) => moveTooltip(ev.clientX, ev.clientY));
    hitCol.addEventListener('mouseleave', () => {
      dot.setAttribute('r', String(baseR));
      hideTooltip();
    });
    sparkSvg.appendChild(dot);
    sparkSvg.appendChild(hitCol);
  });

  return sparkSvg;
}

function buildBankVisualSelector(subAccounts, accountBalances, totalBalance, _allInvestments, container, tabParams, tr, { forcePills = false } = {}) {
  const mode = forcePills ? 'pills' : getAccountViewMode(tr);
  const bankPalette = ['#38BDF8', '#34D399', '#A78BFA', '#FBBF24', '#FB7185', '#FB923C'];
  const cleanSecondary = (cents) => {
    if (store.privacyMode) return '••••';
    return formatSecondaryEquiv(cents) || `≈ ${formatUsdCents(convertCentsToUsdCents(cents))}`;
  };

  const accountsHelpBtn = buildHelpQBtn({
    title: trText('¿Cómo funcionan tus Cuentas y el filtro?', 'How Accounts & filtering work'),
    subtitle: trText('Ver todo junto o una cuenta sola', 'View all together or one wallet'),
    explanation: trText(
      'Cada tarjeta es un lugar donde tienes plata (tu banco, efectivo, billetera virtual, etc.). Si haces clic en una cuenta (ej. MercadoPago), todos los números y gráficos muestran solo esa cuenta. Haz clic en "Consolidado" para volver a ver el total.',
      'Each card represents a place you keep money (bank, cash, digital wallet, etc.). Clicking one wallet filters all numbers and charts to just that wallet; click "Consolidated" to see everything combined again.'
    ),
    formula: trText(
      'Ejemplo: puedes anotar $50.000 iniciales en Efectivo y luego ir registrando lo que cobras o gastas desde "+ Añadir movimiento".',
      'Example: start with your current cash or bank balance, then track income and spending with "+ Add transaction".'
    ),
    items: subAccounts
      .map((a, idx) => ({
        label: a.name,
        amountCents: Math.max(0, safeInt(accountBalances[a.id], 0)),
        color: a.color || bankPalette[idx % bankPalette.length],
        pct: totalBalance > 0 ? Math.round((Math.max(0, safeInt(accountBalances[a.id], 0)) / Math.max(1, totalBalance)) * 100) : 0,
      }))
      .filter((x) => x.amountCents > 0),
  });

  const headerRow = forcePills
    ? h(
        'div',
        { class: 'fin-account-pills-head' },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
          h('span', { style: { color: '#38BDF8', display: 'inline-flex' } }, financeIconSvg('bank', 13)),
          h('span', { class: 'fin-chart-title', style: { fontSize: '12.5px' } }, trText('Filtrar por billetera', 'Filter by wallet')),
          h('span', { class: 'tag mono' }, String(subAccounts.length)),
          accountsHelpBtn
        ),
        h(
          'button',
          { type: 'button', class: 'btn btn-ghost btn-sm', onClick: () => openAccountsManagerModal() },
          financeIconSvg('edit', 12),
          trText('Cuentas', 'Accounts')
        )
      )
    : h(
        'div',
        { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' } },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
          h('span', { style: { color: '#38BDF8', display: 'inline-flex' } }, financeIconSvg('bank', 14)),
          h('span', { class: 'fin-chart-title', style: { fontSize: '13.5px' } }, trText('Cuentas', 'Accounts')),
          h('span', { class: 'tag mono' }, String(subAccounts.length)),
          accountsHelpBtn,
          h(
            'button',
            { type: 'button', class: 'btn btn-ghost btn-sm', onClick: () => openAccountsManagerModal() },
            financeIconSvg('edit', 12),
            trText('Gestionar', 'Manage')
          )
        ),
        h(
          'div',
          { class: 'fin-view-toggle', role: 'group', 'aria-label': trText('Modo visual de cuentas bancarias', 'Account display mode') },
          h(
            'button',
            {
              type: 'button',
              class: `fin-view-toggle-btn${mode === 'cards' ? ' active' : ''}`,
              onClick: () => mode !== 'cards' && persistTreasuryViewMode('account_view_mode', 'cards', container, tabParams),
            },
            financeIconSvg('grid', 12),
            trText('Tarjetas', 'Cards')
          ),
          h(
            'button',
            {
              type: 'button',
              class: `fin-view-toggle-btn${mode === 'pills' ? ' active' : ''}`,
              onClick: () => mode !== 'pills' && persistTreasuryViewMode('account_view_mode', 'pills', container, tabParams),
            },
            financeIconSvg('list', 12),
            trText('Compacto', 'Compact')
          )
        )
      );

  if (mode === 'pills') {
    const pillsBar = h(
      'div',
      { class: 'fin-account-pills', role: 'group', 'aria-label': trText('Filtrar por cuenta bancaria', 'Filter by bank account') },
      h(
        'button',
        {
          type: 'button',
          class: `fin-account-pill${_selectedAccountFilter === 'all' ? ' active' : ''}`,
          onClick: () => {
            _selectedAccountFilter = 'all';
            renderTreasuryModule(container, tabParams);
          },
        },
        h('span', { class: 'fin-account-dot is-all' }),
        h('span', { class: 'fin-account-name' }, trText('Todas', 'All')),
        h('span', { class: 'fin-account-bal mono' }, formatMoney(totalBalance))
      ),
      ...subAccounts.map((acc, idx) => {
        const bal = accountBalances[acc.id] ?? 0;
        const isAct = _selectedAccountFilter === acc.id;
        const accColor = acc.color || bankPalette[idx % bankPalette.length];
        const yieldPill =
          acc.yield_enabled && !acc.is_credit_card && bal > 0
            ? (() => {
                const tna = Math.max(0, safeNum(acc.yield_tna, 32));
                const dailyC = Math.round(bal * (tna / 100 / 365));
                const monthlyC = Math.round(bal * (Math.pow(1 + tna / 100 / 365, 30) - 1));
                return h(
                  'span',
                  {
                    class: 'bank-yield-pill mono',
                    'data-wallet-yield-badge': acc.id,
                    title: trText(`Rendimiento activo (${tna}% TNA): +${formatMoney(dailyC)}/día · +${formatMoney(monthlyC)}/mes`, `Active yield (${tna}% APR): +${formatMoney(dailyC)}/day · +${formatMoney(monthlyC)}/mo`),
                  },
                  `+${formatMoney(dailyC)}/d (${tna}%)`
                );
              })()
            : null;
        return h(
          'button',
          {
            type: 'button',
            class: `fin-account-pill${isAct ? ' active' : ''}`,
            style: isAct ? { borderColor: accColor } : undefined,
            onClick: () => {
              _selectedAccountFilter = acc.id;
              renderTreasuryModule(container, tabParams);
            },
          },
          h('span', { class: 'fin-account-dot', style: { background: accColor } }),
          h('span', { class: 'fin-account-name' }, acc.name),
          h('span', { class: 'fin-account-bal mono' }, formatMoney(bal)),
          yieldPill
        );
      })
    );
    return h(
      'section',
      { class: forcePills ? 'fin-account-pills-strip' : undefined, style: forcePills ? undefined : { display: 'flex', flexDirection: 'column', gap: '8px' } },
      headerRow,
      pillsBar
    );
  }

  const allCard = h(
    'button',
    {
      type: 'button',
      class: `bank-visual-card${_selectedAccountFilter === 'all' ? ' active' : ''}`,
      onClick: () => {
        _selectedAccountFilter = 'all';
        renderTreasuryModule(container, tabParams);
      },
    },
    h(
      'div',
      { class: 'bank-visual-head' },
      h(
        'div',
        { class: 'bank-visual-brand' },
        h('span', { class: 'bank-visual-icon' }, financeIconSvg('wallet', 15)),
        h('span', { class: 'bank-visual-name', title: trText('Consolidado (Todas las cuentas)', 'Consolidated (All accounts)') }, trText('Consolidado', 'Consolidated'))
      )
    ),
    h(
      'div',
      {
        class: 'bank-card-amount mono',
        style: { color: totalBalance < 0 ? INK_DANGER : 'var(--text-primary)', fontVariantNumeric: 'tabular-nums' },
      },
      formatMoney(totalBalance)
    ),
    h(
      'div',
      { class: 'bank-visual-sub mono' },
      h('span', null, cleanSecondary(totalBalance))
    )
  );
  allCard.style.setProperty('--bank-accent', '#38BDF8');

  const cardsGrid = h(
    'div',
    { class: 'bank-cards-grid', role: 'group', 'aria-label': trText('Tarjetas de cuentas bancarias', 'Account cards') },
    allCard,
    ...subAccounts.map((acc, idx) => {
      const bal = accountBalances[acc.id] ?? 0;
      const isAct = _selectedAccountFilter === acc.id;
      const accColor = acc.color || bankPalette[idx % bankPalette.length];
      const iconName = normalizeIconName(acc.icon, 'bank');
      const card = h(
        'button',
        {
          type: 'button',
          class: `bank-visual-card${isAct ? ' active' : ''}`,
          onClick: () => {
            _selectedAccountFilter = isAct ? 'all' : acc.id;
            renderTreasuryModule(container, tabParams);
          },
        },
        h(
          'div',
          { class: 'bank-visual-head' },
          h(
            'div',
            { class: 'bank-visual-brand' },
            h('span', { class: 'bank-visual-icon' }, financeIconSvg(iconName, 15)),
            h('span', { class: 'bank-visual-name', title: acc.name }, acc.name)
          ),
          isAct ? h('span', { class: 'bank-active-badge tag green' }, trText('Activa', 'Active')) : null
        ),
        h(
          'div',
          {
            class: 'bank-card-amount mono',
            style: { color: bal < 0 ? INK_DANGER : 'var(--text-primary)', fontVariantNumeric: 'tabular-nums' },
          },
          formatMoney(bal)
        ),
        h(
          'div',
          { class: 'bank-visual-sub mono' },
          h('span', null, cleanSecondary(bal))
        ),
        acc.is_credit_card && safeInt(acc.credit_limit_cents, 0) > 0
          ? (() => {
              const lim = safeInt(acc.credit_limit_cents, 0);
              const used = Math.max(0, -bal);
              const avail = Math.max(0, lim - used);
              const utilPct = Math.min(100, Math.round((used / Math.max(1, lim)) * 100));
              return h(
                'div',
                { class: 'sub-hint mono', style: { fontSize: '10.5px', marginTop: '2px', color: utilPct >= 85 ? INK_DANGER : '#38BDF8' } },
                `${trText('Disp.', 'Avail.')} ${formatMoney(avail)} · ${utilPct}%`
              );
            })()
          : null,
        acc.yield_enabled && !acc.is_credit_card && bal > 0
          ? (() => {
              const tna = Math.max(0, safeNum(acc.yield_tna, 32));
              const dailyC = Math.round(bal * (tna / 100 / 365));
              const monthlyC = Math.round(bal * (Math.pow(1 + tna / 100 / 365, 30) - 1));
              return h(
                'div',
                {
                  class: 'bank-yield-pill mono',
                  'data-wallet-yield-badge': acc.id,
                  title: trText(`Rendimiento estimado (${tna}% TNA): +${formatMoney(dailyC)}/día · +${formatMoney(monthlyC)}/mes`, `Est. yield (${tna}% APR): +${formatMoney(dailyC)}/day · +${formatMoney(monthlyC)}/mo`),
                },
                `+${formatMoney(dailyC)}/d · +${formatMoney(monthlyC)}/m (${tna}%)`
              );
            })()
          : null
      );
      card.style.setProperty('--bank-accent', accColor);
      return card;
    })
  );

  return h('section', { style: { display: 'flex', flexDirection: 'column', gap: '10px' } }, headerRow, cardsGrid);
}

function buildCreditCardsControlSection(tr, subAccounts, accountBalances) {
  const creditCards = subAccounts.filter((a) => Boolean(a.is_credit_card));
  return h(
    'section',
    { class: 'visual-section-card', 'data-credit-cards-control': '1', style: { gap: '10px' } },
    h(
      'div',
      { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' } },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '7px' } },
        h('span', { style: { color: '#38BDF8', display: 'inline-flex' } }, financeIconSvg('credit', 15)),
        h('h2', { style: { fontSize: '15px', fontWeight: '700', color: 'var(--text-primary)', margin: '0' } }, trText('Control de Tarjetas de Crédito', 'Credit Cards Control')),
        h('span', { class: 'tag mono' }, String(creditCards.length))
      ),
      h(
        'button',
        { type: 'button', class: 'btn btn-ghost btn-sm', 'data-configure-cards-btn': '1', onClick: () => openAccountsManagerModal() },
        financeIconSvg('edit', 12),
        trText('Configurar límites y fechas', 'Configure limits & dates')
      )
    ),
    creditCards.length === 0
      ? h(
          'div',
          { class: 'sub-hint' },
          trText(
            'Marcá cualquier cuenta como "Tarjeta de crédito" en Cuentas para controlar límite de compra, cierre, vencimiento y disponible real.',
            'Mark any account as "Credit card" in Accounts to track purchase limit, closing date, due date, and real available credit.'
          )
        )
      : h(
          'div',
          { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: '10px' } },
          ...creditCards.map((cc) => {
            const limitCents = Math.max(0, safeInt(cc.credit_limit_cents, 0));
            const bal = safeInt(accountBalances[cc.id], 0);
            const usedCents = Math.max(0, -bal);
            const availCents = Math.max(0, limitCents - usedCents);
            const utilPct = limitCents > 0 ? Math.min(100, Math.round((usedCents / limitCents) * 100)) : 0;
            const cDay = Math.max(1, Math.min(31, safeInt(cc.closing_day, 25)));
            const dDay = Math.max(1, Math.min(31, safeInt(cc.due_day, 5)));
            // Cálculo de Resumen actual (vence este mes) vs Próximo cierre (mes siguiente)
            const nowCc = new Date();
            const curYmCc = todayIsoDate().slice(0, 7);
            const prevYmCc = addMonthsToYm(curYmCc, -1);
            const [curYCc, curMCc] = curYmCc.split('-').map(Number);
            const [prevYCc, prevMCc] = prevYmCc.split('-').map(Number);
            const curMaxDayCc = new Date(curYCc || nowCc.getFullYear(), curMCc || (nowCc.getMonth() + 1), 0).getDate();
            const prevMaxDayCc = new Date(prevYCc || nowCc.getFullYear(), prevMCc || nowCc.getMonth(), 0).getDate();
            const closingIsoCur = `${curYmCc}-${String(Math.min(curMaxDayCc, cDay)).padStart(2, '0')}`;
            const closingIsoPrev = `${prevYmCc}-${String(Math.min(prevMaxDayCc, cDay)).padStart(2, '0')}`;
            const ccTxs = (Array.isArray(tr?.transactions) ? tr.transactions : []).filter(
              (t) => !t.deleted_at && t.kind === 'expense' && extractTxAccount(t, subAccounts).account === cc.id
            );
            const currentStmtTx = ccTxs
              .filter((t) => String(t.date || '') > closingIsoPrev && String(t.date || '') <= closingIsoCur)
              .reduce((s, t) => s + safeInt(t.amount_cents, 0), 0);
            const nextStmtTx = ccTxs
              .filter((t) => String(t.date || '') > closingIsoCur)
              .reduce((s, t) => s + safeInt(t.amount_cents, 0), 0);
            const ccInsts = (Array.isArray(tr?.installments) ? tr.installments : []).filter(
              (inst) =>
                inst &&
                !inst.deleted_at &&
                inst.account_id === cc.id &&
                (!inst.start_ym || String(inst.start_ym).slice(0, 7) <= curYmCc) &&
                safeInt(inst.paid_cuotas, 0) < Math.max(1, safeInt(inst.total_cuotas, 1))
            );
            const ccInstCur = ccInsts.reduce((s, i) => s + safeInt(i.cuota_cents, 0), 0);
            const ccInstNext = ccInsts
              .filter((i) => safeInt(i.paid_cuotas, 0) + 1 < Math.max(1, safeInt(i.total_cuotas, 1)))
              .reduce((s, i) => s + safeInt(i.cuota_cents, 0), 0);
            const currentStatementCents = currentStmtTx + ccInstCur;
            const nextClosingCents = nextStmtTx + ccInstNext;
            return h(
              'div',
              {
                'data-credit-card-item': cc.id,
                style: {
                  padding: '10px 12px',
                  borderRadius: '10px',
                  border: `1px solid ${utilPct >= 85 ? INK_DANGER : 'var(--border-subtle)'}`,
                  background: 'rgba(15, 23, 42, 0.25)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                },
              },
              h(
                'div',
                { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' } },
                h('strong', { style: { fontSize: '13.5px', color: 'var(--text-primary)' } }, cc.name),
                h('span', { class: `tag mono ${utilPct >= 85 ? 'tag-danger' : 'tag-cyan'}` }, `${utilPct}% ${trText('uso', 'used')}`)
              ),
              h(
                'div',
                { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px', fontSize: '11.5px' } },
                h('span', { class: 'sub-hint' }, `${trText('Límite', 'Limit')}: `, h('strong', { class: 'mono', style: { color: 'var(--text-primary)' } }, formatMoney(limitCents))),
                h('span', { class: 'sub-hint' }, `${trText('Disponible', 'Available')}: `, h('strong', { class: 'mono', style: { color: INK_EMERALD } }, formatMoney(availCents))),
                h('span', { class: 'sub-hint mono' }, `${trText('Cierre día', 'Closes day')} ${cDay}`),
                h('span', { class: 'sub-hint mono' }, `${trText('Vence día', 'Due day')} ${dDay}`)
              ),
              h(
                'div',
                {
                  'data-cc-statement-split': cc.id,
                  style: {
                    display: 'grid',
                    gridTemplateColumns: '1fr 1fr',
                    gap: '6px',
                    padding: '6px 8px',
                    borderRadius: '8px',
                    background: 'var(--bg-inset)',
                    border: '1px solid var(--border-hairline)',
                    fontSize: '11px',
                  },
                },
                h('div', null, h('div', { class: 'sub-hint', style: { fontSize: '10px' } }, trText('Resumen actual (vence este mes)', 'Current statement (due now)')), h('strong', { class: 'mono', style: { color: '#FBBF24' } }, formatMoney(currentStatementCents))),
                h('div', null, h('div', { class: 'sub-hint', style: { fontSize: '10px' } }, trText('Próximo cierre (mes sig.)', 'Next closing (next mo)')), h('strong', { class: 'mono', style: { color: '#38BDF8' } }, formatMoney(nextClosingCents)))
              ),
              h(
                'div',
                { class: 'attr-visual-bar', style: { width: '100%', height: '6px' } },
                h('div', {
                  class: 'attr-visual-fill',
                  style: {
                    width: `${Math.max(4, utilPct)}%`,
                    background: utilPct >= 85 ? INK_DANGER : utilPct >= 60 ? INK_AMBER : '#38BDF8',
                  },
                })
              )
            );
          })
        )
  );
}

function buildDailyFlowChart(transactions, container, tabParams, { humanTitle = false } = {}) {
  const ct = getActiveChartTheme();
  const anchorYm = resolveReferenceAnchorMonth(transactions);
  const buckets = [];

  if (_flowChartGranularity === 'daily') {
    const [ay, am] = anchorYm.split('-').map((n) => Number(n));
    const daysInAnchor = new Date(ay || 2026, am || 1, 0).getDate();
    const todayStr = todayIsoDate();
    let endDay = todayStr.startsWith(anchorYm) ? Math.min(daysInAnchor, Math.max(12, new Date().getDate())) : daysInAnchor;
    let startDay = Math.max(1, endDay - 11);

    // Si en los últimos 12 días no hay actividad pero sí existen movimientos en el mes ancla, enfocar la ventana en los días activos
    let latestTxDay = 0;
    let hasInDefaultWindow = false;
    for (const tx of transactions) {
      if (tx.deleted_at || tx.kind === 'transfer') continue;
      const ds = String(tx.date || '').slice(0, 10);
      if (!ds.startsWith(anchorYm)) continue;
      const dayNum = Number(ds.slice(8, 10)) || 0;
      if (dayNum > latestTxDay) latestTxDay = dayNum;
      if (dayNum >= startDay && dayNum <= endDay) hasInDefaultWindow = true;
    }
    if (!hasInDefaultWindow && latestTxDay > 0) {
      endDay = Math.min(daysInAnchor, Math.max(12, latestTxDay));
      startDay = Math.max(1, endDay - 11);
    }

    for (let d = startDay; d <= endDay; d += 1) {
      const iso = `${anchorYm}-${String(d).padStart(2, '0')}`;
      buckets.push({ key: iso, label: String(d).padStart(2, '0'), fullLabel: iso, income: 0, expense: 0 });
    }
    const byDay = new Map(buckets.map((b) => [b.key, b]));
    for (const tx of transactions) {
      if (tx.deleted_at || tx.kind === 'transfer') continue;
      const b = byDay.get(String(tx.date || '').slice(0, 10));
      if (!b) continue;
      if (tx.kind === 'income') b.income += safeInt(tx.amount_cents, 0);
      else b.expense += safeInt(tx.amount_cents, 0);
    }
  } else {
    const [ay, am] = anchorYm.split('-').map((n) => Number(n));
    for (let i = 5; i >= 0; i -= 1) {
      const dt = new Date(ay || 2026, (am || 1) - 1 - i, 1);
      const ym = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      const shortLabel = `${String(dt.getMonth() + 1).padStart(2, '0')}/${String(dt.getFullYear()).slice(2)}`;
      buckets.push({ key: ym, label: shortLabel, fullLabel: ym, income: 0, expense: 0 });
    }
    const byYm = new Map(buckets.map((b) => [b.key, b]));
    for (const tx of transactions) {
      if (tx.deleted_at || tx.kind === 'transfer') continue;
      const b = byYm.get(String(tx.date || '').slice(0, 7));
      if (!b) continue;
      if (tx.kind === 'income') b.income += safeInt(tx.amount_cents, 0);
      else b.expense += safeInt(tx.amount_cents, 0);
    }
  }

  const rawMax = Math.max(10000, ...buckets.flatMap((m) => [m.income, m.expense]));
  const maxVal = getNiceScaleMax(rawMax, 10000);
  const W = 460;
  const H = 200;
  const padL = 56;
  const padR = 14;
  const padT = 16;
  const padB = 28;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const colW = plotW / Math.max(1, buckets.length);

  const incGradId = nextSvgId('flowIncGrad');
  const expGradId = nextSvgId('flowExpGrad');

  const chart = svg('svg', {
    class: 'fin-chart-svg',
    width: '100%',
    height: String(H),
    viewBox: `0 0 ${W} ${H}`,
    role: 'img',
    'aria-label': trText('Entradas y salidas', 'Inflow and outflow'),
  });

  chart.appendChild(
    svg(
      'defs',
      null,
      svg(
        'linearGradient',
        { id: incGradId, x1: '0', y1: '0', x2: '0', y2: '1' },
        svg('stop', { offset: '0%', 'stop-color': ct.income }),
        svg('stop', { offset: '100%', 'stop-color': ct.incomeBot })
      ),
      svg(
        'linearGradient',
        { id: expGradId, x1: '0', y1: '0', x2: '0', y2: '1' },
        svg('stop', { offset: '0%', 'stop-color': ct.expense }),
        svg('stop', { offset: '100%', 'stop-color': ct.expenseBot })
      )
    )
  );

  for (const ratio of [0, 0.33, 0.66, 1]) {
    const y = padT + plotH * (1 - ratio);
    chart.appendChild(
      svg('line', {
        x1: String(padL),
        y1: y.toFixed(1),
        x2: String(W - padR),
        y2: y.toFixed(1),
        stroke: 'var(--border-hairline)',
        'stroke-width': '1',
        'stroke-dasharray': ratio === 0 ? 'none' : ct.gridDash,
      })
    );
    chart.appendChild(
      svg(
        'text',
        {
          x: String(padL - 7),
          y: (y + 3.5).toFixed(1),
          'text-anchor': 'end',
          fill: 'var(--text-muted)',
          'font-size': '9.5',
          'font-family': 'var(--font-mono)',
        },
        formatCompactAxis(Math.round(maxVal * ratio))
      )
    );
  }

  const reduced = isReducedAnim();
  const labelStride = buckets.length > 8 ? 2 : 1;
  buckets.forEach((m, idx) => {
    const cx = padL + idx * colW + colW * 0.5;
    const incH = m.income > 0 ? Math.max(4, Math.round((m.income / maxVal) * plotH)) : 2;
    const expH = m.expense > 0 ? Math.max(4, Math.round((m.expense / maxVal) * plotH)) : 2;
    const barW = Math.min(18, Math.max(6, colW * 0.3));
    const gap = Math.max(1.5, barW * 0.18);
    const delayMs = idx * 24;

    const baseShadow = svg('ellipse', {
      cx: cx.toFixed(1),
      cy: (padT + plotH + 2).toFixed(1),
      rx: String((barW + gap + 3).toFixed(1)),
      ry: '2.4',
      fill: '#020617',
      'fill-opacity': '0.18',
    });
    const incRect = svg('rect', {
      x: (cx - barW - gap / 2).toFixed(1),
      y: reduced ? (padT + plotH - incH).toFixed(1) : String(padT + plotH),
      width: barW.toFixed(1),
      height: reduced ? String(incH) : '0',
      rx: ct.barRx,
      class: 'fin-svg-bar fin-bento-anim-bar',
      style: `animation-delay:${delayMs}ms;`,
      fill: `url(#${incGradId})`,
    });
    const expRect = svg('rect', {
      x: (cx + gap / 2).toFixed(1),
      y: reduced ? (padT + plotH - expH).toFixed(1) : String(padT + plotH),
      width: barW.toFixed(1),
      height: reduced ? String(expH) : '0',
      rx: ct.barRx,
      class: 'fin-svg-bar fin-bento-anim-bar',
      style: `animation-delay:${delayMs + 35}ms;`,
      fill: `url(#${expGradId})`,
    });
    if (!reduced) {
      const trStyle = `y 0.52s cubic-bezier(0.22, 1, 0.36, 1) ${delayMs}ms, height 0.52s cubic-bezier(0.22, 1, 0.36, 1) ${delayMs}ms, opacity 0.18s ease`;
      incRect.style.transition = trStyle;
      expRect.style.transition = trStyle;
      scheduleChartAnim(() => {
        incRect.setAttribute('y', (padT + plotH - incH).toFixed(1));
        incRect.setAttribute('height', String(incH));
        expRect.setAttribute('y', (padT + plotH - expH).toFixed(1));
        expRect.setAttribute('height', String(expH));
      });
    }

    const hit = svg('rect', {
      x: (padL + idx * colW).toFixed(1),
      y: String(padT),
      width: colW.toFixed(1),
      height: String(plotH),
      fill: 'transparent',
    });
    hit.style.cursor = 'crosshair';
    const net = m.income - m.expense;
    const hoverMsg = h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '2px', fontSize: '11.5px' } },
      h('strong', null, m.fullLabel),
      h('span', { style: { color: INK_EMERALD } }, `${trText('Entró', 'In')}: ${formatMoney(m.income)}`),
      h('span', { style: { color: INK_DANGER } }, `${trText('Salió', 'Out')}: ${formatMoney(m.expense)}`),
      h('span', { class: 'mono', style: { color: net >= 0 ? INK_EMERALD : INK_DANGER } }, `${trText('Balance', 'Net')}: ${net >= 0 ? '+' : ''}${formatMoney(net)}`)
    );
    hit.addEventListener('mouseenter', (ev) => {
      incRect.style.opacity = '0.82';
      expRect.style.opacity = '0.82';
      showTooltip(hoverMsg, ev.clientX, ev.clientY);
    });
    hit.addEventListener('mousemove', (ev) => moveTooltip(ev.clientX, ev.clientY));
    hit.addEventListener('mouseleave', () => {
      incRect.style.opacity = '1';
      expRect.style.opacity = '1';
      hideTooltip();
    });

    chart.appendChild(baseShadow);
    chart.appendChild(incRect);
    chart.appendChild(expRect);
    chart.appendChild(hit);

    if (idx % labelStride === 0 || idx === buckets.length - 1) {
      chart.appendChild(
        svg(
          'text',
          {
            x: cx.toFixed(1),
            y: String(H - 7),
            'text-anchor': 'middle',
            fill: 'var(--text-secondary)',
            'font-size': '10',
            'font-family': 'var(--font-mono)',
          },
          m.label
        )
      );
    }
  });

  const titleText = humanTitle
    ? _flowChartGranularity === 'daily'
      ? `${trText('Entradas vs Salidas', 'Inflow vs Outflow')} (${anchorYm})`
      : trText('Entradas vs Salidas (6 Meses)', 'Inflow vs Outflow (6 Months)')
    : _flowChartGranularity === 'daily'
      ? `${trText('Flujo Diario', 'Daily Cash Flow')} (${anchorYm})`
      : trText('Flujo Mensual (6 Meses)', 'Monthly Cash Flow (6 Months)');

  const buildFlowCanvas = (chartH = 215) =>
    buildEChartBars({
      labels: buckets.map((b) => b.label),
      series: [
        { name: trText('Entró', 'In'), colorTop: ct.income, colorBot: ct.incomeBot || ct.income, data: buckets.map((b) => b.income) },
        { name: trText('Salió', 'Out'), colorTop: ct.expense, colorBot: ct.expenseBot || ct.expense, data: buckets.map((b) => b.expense) },
      ],
      height: chartH,
      valueFormatter: (v) => formatMoney(v),
      axisFormatter: (v) => formatCompactAxis(v),
      ariaLabel: titleText,
      theme: ct,
    });

  const flowHelp = {
    title: titleText,
    icon: 'bar-chart-2',
    explanation: trText(
      'Compara tus entradas (ingresos reales) contra tus salidas (gastos reales) por día o en los últimos 6 meses para detectar picos de gasto y liquidez neta.',
      'Compares real inflows against real outflows daily or across the last 6 months to spot spending spikes and net cashflow.'
    ),
    formula: trText('Balance del período = Total Entró − Total Salió (excluye transferencias internas)', 'Period Balance = Total In − Total Out (excludes internal transfers)'),
  };

  return h(
    'div',
    { class: 'fin-chart-card fin-sym-chart-card', 'data-chart-theme-style': ct.style },
    h(
      'div',
      { class: 'fin-chart-head' },
      h(
        'span',
        { class: 'fin-chart-title', style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
        h('span', { style: { color: ct.income, display: 'inline-flex' } }, financeIconSvg('bar-chart-2', 14)),
        titleText
      ),
      h(
        'div',
        { class: 'fin-chart-legend' },
        h('span', { class: 'fin-chart-legend-item' }, h('span', { class: 'fin-chart-legend-dot', style: { background: ct.income } }), trText('Entró', 'In')),
        h('span', { class: 'fin-chart-legend-item' }, h('span', { class: 'fin-chart-legend-dot', style: { background: ct.expense } }), trText('Salió', 'Out')),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-ghost btn-xs',
            onClick: () => {
              _flowChartGranularity = _flowChartGranularity === 'daily' ? 'monthly' : 'daily';
              renderTreasuryModule(container, tabParams);
            },
          },
          _flowChartGranularity === 'daily' ? trText('6 meses', '6 months') : trText('Diario', 'Daily')
        ),
        buildHelpQBtn(flowHelp),
        buildChartExpandBtn(titleText, () =>
          h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
            buildFlowCanvas(340),
            h(
              'div',
              { class: 'fin-bento-expanded-stats' },
              ...buckets.slice(-6).map((b) =>
                h(
                  'div',
                  { class: 'fin-bento-expanded-stat' },
                  h('span', { class: 'sub-hint mono' }, b.fullLabel),
                  h('strong', { class: 'mono', style: { color: ct.income } }, `+${formatMoney(b.income)}`),
                  h('span', { class: 'mono sub-hint', style: { color: ct.expense } }, `-${formatMoney(b.expense)}`)
                )
              )
            )
          )
        )
      )
    ),
    typeof window !== 'undefined' && window.echarts ? buildFlowCanvas(215) : chart
  );
}

function buildCompositionChart(subAccounts, accountBalances, scopedInvestments, selectedAccount) {
  const ct = getActiveChartTheme();
  const slices = [];
  if (selectedAccount === 'all') {
    subAccounts.forEach((acc, idx) => {
      const val = Math.max(0, safeInt(accountBalances[acc.id], 0));
      slices.push({
        label: acc.name,
        value: val,
        color: resolveChartCategoryColor(acc.id, acc.color, idx, ct),
      });
    });
    const invTotal = scopedInvestments.reduce((s, inv) => s + (isLinkedWalletInvestment(inv) ? 0 : Math.max(0, computeInvestmentCurrentValueCents(inv))), 0);
    if (invTotal > 0) {
      slices.push({ label: trText('Portafolio & Plazos Fijos', 'Portfolio & Term Deposits'), value: invTotal, color: ct.warning || getChartSeriesColor(subAccounts.length, ct) });
    }
  } else {
    const accObj = subAccounts.find((a) => a.id === selectedAccount);
    const cashVal = Math.max(0, safeInt(accountBalances[selectedAccount], 0));
    const pfVal = scopedInvestments
      .filter((i) => !isAssetInvestment(i) && (!i.mode || i.mode === 'plazo_fijo'))
      .reduce((s, i) => s + Math.max(0, computeInvestmentCurrentValueCents(i)), 0);
    const remVal = scopedInvestments
      .filter((i) => i.mode === 'remunerada')
      .reduce((s, i) => s + Math.max(0, computeInvestmentCurrentValueCents(i)), 0);
    const actVal = scopedInvestments
      .filter((i) => isAssetInvestment(i))
      .reduce((s, i) => s + Math.max(0, computeInvestmentCurrentValueCents(i)), 0);
    slices.push({ label: `${trText('Disponible', 'Cash')} (${accObj?.name || selectedAccount})`, value: cashVal, color: getChartSeriesColor(0, ct) });
    if (pfVal > 0) slices.push({ label: trText('Plazos Fijos', 'Term Deposits'), value: pfVal, color: getChartSeriesColor(3, ct) });
    if (remVal > 0) slices.push({ label: trText('Billetera / FCI', 'Yield Wallet / MMF'), value: remVal, color: getChartSeriesColor(1, ct) });
    if (actVal > 0) slices.push({ label: trText('Activos / Dólar / Cripto', 'Assets / USD / Crypto'), value: actVal, color: getChartSeriesColor(2, ct) });
  }

  const totalVal = slices.reduce((s, sl) => s + sl.value, 0);
  const size = 152;
  const cx = 76;
  const cy = 76;
  const radius = 54;
  const circ = 2 * Math.PI * radius;

  const compSvg = svg('svg', {
    width: String(size),
    height: String(size),
    viewBox: `0 0 ${size} ${size}`,
    role: 'img',
    'aria-label': trText('Composición patrimonial', 'Net worth composition'),
  });

  compSvg.appendChild(
    svg('circle', {
      cx: String(cx),
      cy: String(cy),
      r: String(radius),
      fill: 'none',
      stroke: 'var(--track-bg)',
      'stroke-width': '22',
    })
  );
  compSvg.appendChild(
    svg('circle', {
      cx: String(cx),
      cy: String(cy),
      r: String(radius),
      fill: 'none',
      stroke: 'var(--border-subtle)',
      'stroke-width': '16',
    })
  );
  compSvg.appendChild(
    svg('circle', {
      cx: String(cx),
      cy: String(cy),
      r: String(radius - 9),
      fill: 'var(--bg-inset)',
      'fill-opacity': '0.55',
      stroke: 'var(--border-hairline)',
      'stroke-width': '1',
    })
  );

  const reduced = isReducedAnim();
  let accRatio = 0;
  let segIdx = 0;
  if (totalVal > 0) {
    slices.forEach((sl) => {
      if (sl.value <= 0) return;
      const ratio = sl.value / totalVal;
      const dashLen = ratio * circ;
      const delayMs = segIdx * 65;
      segIdx += 1;
      const seg = svg('circle', {
        cx: String(cx),
        cy: String(cy),
        r: String(radius),
        fill: 'none',
        class: 'fin-svg-donut-seg fin-donut-seg-anim',
        style: `animation-delay:${delayMs}ms;transition:stroke-width 0.18s ease;`,
        stroke: sl.color,
        'stroke-width': '16',
        'stroke-dasharray': `${dashLen.toFixed(2)} ${circ.toFixed(2)}`,
        'stroke-dashoffset': (-accRatio * circ).toFixed(2),
        transform: `rotate(-90 ${cx} ${cy})`,
      });
      seg.addEventListener('mouseenter', (ev) => {
        seg.setAttribute('stroke-width', '19');
        showTooltip(`${sl.label}: ${formatMoney(sl.value)} (${Math.round(ratio * 100)}%)`, ev.clientX, ev.clientY);
      });
      seg.addEventListener('mousemove', (ev) => moveTooltip(ev.clientX, ev.clientY));
      seg.addEventListener('mouseleave', () => {
        seg.setAttribute('stroke-width', '16');
        hideTooltip();
      });
      compSvg.appendChild(seg);
      accRatio += ratio;
    });
  }

  compSvg.appendChild(
    svg(
      'text',
      {
        x: String(cx),
        y: String(cy - 2),
        'text-anchor': 'middle',
        fill: 'var(--text-primary)',
        'font-size': '11',
        'font-weight': '700',
        'font-family': 'var(--font-mono)',
      },
      formatCompactAxis(totalVal)
    )
  );
  compSvg.appendChild(
    svg(
      'text',
      {
        x: String(cx),
        y: String(cy + 14),
        'text-anchor': 'middle',
        fill: 'var(--text-muted)',
        'font-size': '9.5',
      },
      selectedAccount === 'all' ? trText('Consolidado', 'Consolidated') : trText('En cuenta', 'In account')
    )
  );

  const legend = h(
    'div',
    { style: { flex: '1', display: 'flex', flexDirection: 'column', gap: '6px', minWidth: '0' } },
    ...slices.map((sl) => {
      const pct = totalVal > 0 ? Math.round((sl.value / totalVal) * 100) : 0;
      return h(
        'div',
        {
          style: {
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            padding: '5px 8px',
            borderRadius: '8px',
            background: 'var(--bg-inset)',
          },
        },
        h(
          'span',
          {
            style: {
              display: 'inline-flex',
              alignItems: 'center',
              gap: '7px',
              fontSize: '11.5px',
              color: 'var(--text-primary)',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            },
          },
          h('span', { style: { width: '8px', height: '8px', borderRadius: '50%', background: sl.color, flexShrink: '0' } }),
          sl.label
        ),
        h('span', { class: 'mono', style: { fontSize: '11px', color: 'var(--text-secondary)', flexShrink: '0' } }, `${formatMoney(sl.value)} · ${pct}%`)
      );
    })
  );

  const compTitle = trText('Composición Patrimonial', 'Net Worth Composition');
  const compHelp = {
    title: compTitle,
    icon: 'pie-chart',
    explanation: trText(
      'Muestra cómo se reparte tu liquidez total entre billeteras activas e inversiones del portafolio.',
      'Shows how your total net worth is split across active wallets and portfolio investments.'
    ),
    formula: `${trText('Total consolidado:', 'Total consolidated:')} ${formatMoney(totalVal)}`,
  };
  return h(
    'div',
    { class: 'fin-chart-card fin-sym-chart-card', 'data-chart-theme-style': ct.style },
    h(
      'div',
      { class: 'fin-chart-head' },
      h(
        'span',
        { class: 'fin-chart-title', style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
        h('span', { style: { color: ct.income, display: 'inline-flex' } }, financeIconSvg('pie-chart', 14)),
        compTitle
      ),
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '6px' } },
        h('span', { class: 'tag mono' }, formatMoney(totalVal)),
        buildHelpQBtn(compHelp),
        buildChartExpandBtn(compTitle, () =>
          buildEChartDonut({
            items: slices.map((sl) => ({ label: sl.label, value: sl.value, color: sl.color })),
            centerTitle: formatCompactAxis(totalVal),
            centerSub: selectedAccount === 'all' ? trText('Consolidado', 'Consolidated') : trText('En cuenta', 'In account'),
            height: 320,
            valueFormatter: (v) => formatMoney(v),
            theme: ct,
          })
        )
      )
    ),
    h('div', { class: 'fin-donut-card-body' }, compSvg, legend)
  );
}

function buildInteractiveDonutCard(transactions, activeCatFilter, onSelectCat, container, tabParams, { humanTitle = false } = {}) {
  const ct = getActiveChartTheme();
  const tr = store.commandState?.treasury;
  const catViewMode = getCategoryViewMode(tr);
  const activeCats = getExpenseCategories(tr);
  const byBucket = new Map();
  activeCats.forEach((c, idx) => {
    byBucket.set(c.id, {
      id: c.id,
      label: c.name,
      color: resolveChartCategoryColor(c.id, c.color, idx, ct),
      icon: c.icon || 'wallet',
      value: 0,
    });
  });

  let totalExp = 0;
  for (const tx of transactions) {
    if (tx.deleted_at || tx.kind !== 'expense') continue;
    const amt = safeInt(tx.amount_cents, 0);
    const disp = resolveTxCategoryDisplay(tx, tr);
    if (!byBucket.has(disp.id)) {
      byBucket.set(disp.id, {
        id: disp.id,
        label: disp.label,
        color: resolveChartCategoryColor(disp.id, disp.color, byBucket.size, ct),
        icon: disp.icon,
        value: 0,
      });
    }
    byBucket.get(disp.id).value += amt;
    totalExp += amt;
  }

  const bucketList = Array.from(byBucket.values()).sort((a, b) => b.value - a.value);
  const size = 152;
  const cx = 76;
  const cy = 76;
  const radius = 54;
  const circ = 2 * Math.PI * radius;

  const donutSvg = svg('svg', {
    class: 'fin-donut-3d-svg',
    width: String(size),
    height: String(size),
    viewBox: `0 0 ${size} ${size}`,
    role: 'img',
    'aria-label': trText('En qué gastaste', 'Where you spent'),
  });

  donutSvg.appendChild(
    svg('circle', {
      cx: String(cx),
      cy: String(cy),
      r: String(radius),
      fill: 'none',
      stroke: 'var(--track-bg)',
      'stroke-width': '22',
    })
  );
  donutSvg.appendChild(
    svg('circle', {
      cx: String(cx),
      cy: String(cy),
      r: String(radius),
      fill: 'none',
      stroke: 'var(--border-subtle)',
      'stroke-width': '16',
    })
  );
  donutSvg.appendChild(
    svg('circle', {
      cx: String(cx),
      cy: String(cy),
      r: String(radius - 9),
      fill: 'var(--bg-inset)',
      'fill-opacity': '0.55',
      stroke: 'var(--border-hairline)',
      'stroke-width': '1',
    })
  );

  const reduced = isReducedAnim();
  let accRatio = 0;
  let segIdx = 0;
  if (totalExp > 0) {
    for (const b of bucketList) {
      if (b.value <= 0) continue;
      const ratio = b.value / totalExp;
      const dashLen = ratio * circ;
      const delayMs = segIdx * 65;
      segIdx += 1;
      const baseWidth = activeCatFilter === b.id ? '20' : '16';
      const slice = svg('circle', {
        cx: String(cx),
        cy: String(cy),
        r: String(radius),
        fill: 'none',
        class: 'fin-svg-donut-seg fin-donut-seg-anim',
        style: `animation-delay:${delayMs}ms;transition:stroke-width 0.18s ease;`,
        stroke: b.color,
        'stroke-width': baseWidth,
        'stroke-dasharray': `${dashLen.toFixed(2)} ${circ.toFixed(2)}`,
        'stroke-dashoffset': (-accRatio * circ).toFixed(2),
        transform: `rotate(-90 ${cx} ${cy})`,
      });
      slice.style.cursor = 'pointer';
      slice.addEventListener('click', () => onSelectCat(activeCatFilter === b.id ? 'all' : b.id));
      slice.addEventListener('mouseenter', (ev) => {
        slice.setAttribute('stroke-width', activeCatFilter === b.id ? '21' : '19');
        showTooltip(`${b.label}: ${formatMoney(b.value)} (${Math.round(ratio * 100)}%)`, ev.clientX, ev.clientY);
      });
      slice.addEventListener('mousemove', (ev) => moveTooltip(ev.clientX, ev.clientY));
      slice.addEventListener('mouseleave', () => {
        slice.setAttribute('stroke-width', baseWidth);
        hideTooltip();
      });
      donutSvg.appendChild(slice);
      accRatio += ratio;
    }
  }

  donutSvg.appendChild(
    svg(
      'text',
      {
        x: String(cx),
        y: String(cy - 2),
        'text-anchor': 'middle',
        fill: 'var(--text-primary)',
        'font-size': '11',
        'font-weight': '700',
        'font-family': 'var(--font-mono)',
      },
      formatCompactAxis(totalExp)
    )
  );
  donutSvg.appendChild(
    svg(
      'text',
      {
        x: String(cx),
        y: String(cy + 14),
        'text-anchor': 'middle',
        fill: 'var(--text-muted)',
        'font-size': '9.5',
      },
      trText('Gasto total', 'Total spent')
    )
  );

  const legend =
    catViewMode === 'visual'
      ? h(
          'div',
          { class: 'cat-visual-grid', style: { flex: '1', minWidth: '0' } },
          ...bucketList.map((b) => {
            const pct = totalExp > 0 ? Math.round((b.value / totalExp) * 100) : 0;
            const isSel = activeCatFilter === b.id;
              const pill = h(
              'button',
              {
                type: 'button',
                class: `cat-visual-pill${isSel ? ' active' : ''}`,
                onClick: () => onSelectCat(isSel ? 'all' : b.id),
              },
              h('span', { class: 'cat-visual-icon', style: { background: `${b.color}22`, color: b.color, border: `1px solid ${b.color}55` } }, financeIconSvg(normalizeIconName(b.icon, 'wallet'), 14)),
              h(
                'span',
                { style: { display: 'flex', flexDirection: 'column', minWidth: '0', flex: '1' } },
                h(
                  'span',
                  { class: 'cat-visual-name', style: { display: 'inline-flex', alignItems: 'center', gap: '5px' } },
                  h('span', { class: 'cat-visual-dot', style: { background: b.color } }),
                  b.label
                ),
                h('span', { class: 'cat-visual-val mono' }, `${formatMoney(b.value)} · ${pct}%`)
              )
            );
            pill.style.setProperty('--cat-accent', b.color);
            return pill;
          })
        )
      : h(
          'div',
          { class: 'cat-compact-list', style: { flex: '1', minWidth: '0' } },
          ...bucketList.map((b) => {
            const pct = totalExp > 0 ? Math.round((b.value / totalExp) * 100) : 0;
            const isSel = activeCatFilter === b.id;
            return h(
              'button',
              {
                type: 'button',
                class: `fin-account-pill${isSel ? ' active' : ''}`,
                style: {
                  width: '100%',
                  justifyContent: 'space-between',
                  borderRadius: '8px',
                  borderColor: isSel ? b.color : undefined,
                },
                onClick: () => onSelectCat(isSel ? 'all' : b.id),
              },
              h(
                'span',
                { style: { display: 'inline-flex', alignItems: 'center', gap: '7px', fontSize: '11.5px', fontWeight: '600' } },
                h('span', { class: 'fin-account-dot', style: { background: b.color } }),
                b.label
              ),
              h('span', { class: 'mono', style: { fontSize: '11px', color: 'var(--text-secondary)' } }, `${formatMoney(b.value)} · ${pct}%`)
            );
          })
        );

  const viewSwitch = h(
    'div',
    { class: 'fin-view-toggle', role: 'group', 'aria-label': trText('Modo visual de categorías', 'Category view mode') },
    h(
      'button',
      {
        type: 'button',
        class: `fin-view-toggle-btn${catViewMode === 'visual' ? ' active' : ''}`,
        onClick: () => catViewMode !== 'visual' && persistTreasuryViewMode('category_view_mode', 'visual', container, tabParams),
      },
      financeIconSvg('grid', 11),
      trText('Visual', 'Visual')
    ),
    h(
      'button',
      {
        type: 'button',
        class: `fin-view-toggle-btn${catViewMode === 'compact' ? ' active' : ''}`,
        onClick: () => catViewMode !== 'compact' && persistTreasuryViewMode('category_view_mode', 'compact', container, tabParams),
      },
      financeIconSvg('list', 11),
      trText('Compacto', 'Compact')
    )
  );

  const donutTitle = humanTitle ? trText('En qué gastaste', 'Where you spent') : trText('Categorías de Gasto', 'Expense Categories');
  const donutHelp = {
    title: donutTitle,
    icon: 'pie-chart',
    explanation: trText(
      'Muestra qué porcentaje de tus gastos corresponde a cada categoría. Haz clic en cualquier segmento o píldora para filtrar tus movimientos al instante.',
      'Shows what share of your spending goes into each category. Click any slice or pill to filter transactions immediately.'
    ),
    formula: `${trText('Gasto total analizado:', 'Total analyzed spend:')} ${formatMoney(totalExp)}`,
  };

  return h(
    'div',
    { class: 'fin-chart-card fin-sym-chart-card', 'data-chart-theme-style': ct.style },
    h(
      'div',
      { class: 'fin-chart-head' },
      h(
        'span',
        { class: 'fin-chart-title', style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
        h('span', { style: { color: ct.secondary, display: 'inline-flex' } }, financeIconSvg('tag', 14)),
        donutTitle
      ),
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', justifyContent: 'flex-end', flexShrink: '0' } },
        activeCatFilter !== 'all'
          ? h('button', { type: 'button', class: 'btn btn-xs btn-ghost', onClick: () => onSelectCat('all') }, trText('Todas', 'All'))
          : null,
        viewSwitch,
        buildHelpQBtn(donutHelp),
        buildChartExpandBtn(donutTitle, () =>
          h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: '14px' } },
            buildEChartDonut({
              items: bucketList.map((b) => ({ id: b.id, label: b.label, value: b.value, color: b.color })),
              centerTitle: formatCompactAxis(totalExp),
              centerSub: trText('Gasto total', 'Total spent'),
              height: 320,
              valueFormatter: (v) => formatMoney(v),
              theme: ct,
            }),
            h(
              'div',
              { class: 'fin-bento-expanded-stats' },
              ...bucketList.map((b) => {
                const pct = totalExp > 0 ? Math.round((b.value / totalExp) * 100) : 0;
                return h(
                  'div',
                  { class: 'fin-bento-expanded-stat' },
                  h('span', { style: { color: b.color, fontWeight: '700' } }, b.label),
                  h('strong', { class: 'mono' }, formatMoney(b.value)),
                  h('span', { class: 'mono sub-hint' }, `${pct}%`)
                );
              })
            )
          )
        )
      )
    ),
    h('div', { class: 'fin-donut-card-body' }, donutSvg, legend)
  );
}

function buildPatrimonyEvolutionChart(transactions, openingBalanceCents, scopedInvestments, selectedAccount, subAccounts, tr = null) {
  const ct = getActiveChartTheme();
  const sorted = [...transactions]
    .filter((t) => !t.deleted_at)
    .sort((a, b) => -compareTxDesc(a, b));

  let running = safeInt(openingBalanceCents, 0);
  // Consolidar múltiples movimientos del mismo día tomando SIEMPRE el último saldo acumulado de cierre de ese día
  const dailyClosingMap = new Map();

  for (const tx of sorted) {
    const amt = safeInt(tx.amount_cents, 0);
    if (tx.kind === 'transfer') {
      if (selectedAccount !== 'all') {
        const srcAcc = extractTxAccount(tx, subAccounts).account;
        if (srcAcc === selectedAccount && tx.target_account_id !== selectedAccount) {
          running -= amt;
        } else if (tx.target_account_id === selectedAccount && srcAcc !== selectedAccount) {
          running += amt;
        } else {
          continue;
        }
      } else {
        continue;
      }
    } else {
      running += tx.kind === 'income' ? amt : -amt;
    }
    const isoDay = String(tx.date || '').slice(0, 10) || todayIsoDate();
    dailyClosingMap.set(isoDay, { isoDay, label: isoDay.slice(5), value: running });
  }

  const dailyPoints = Array.from(dailyClosingMap.values());
  let pointsData = [];
  if (dailyPoints.length === 0) {
    pointsData = [
      { label: trText('Inicio', 'Start'), value: safeInt(openingBalanceCents, 0) },
      { label: trText('Hoy', 'Today'), value: safeInt(openingBalanceCents, 0) },
    ];
  } else if (dailyPoints.length === 1) {
    // Si todos los movimientos caen en una única fecha, anteponer punto base "Inicio"
    pointsData = [
      { label: trText('Inicio', 'Start'), value: safeInt(openingBalanceCents, 0) },
      dailyPoints[0],
    ];
  } else {
    pointsData = [{ label: trText('Inicio', 'Start'), value: safeInt(openingBalanceCents, 0) }, ...dailyPoints];
  }

  const trimmed = pointsData.length > 15 ? [pointsData[0], ...pointsData.slice(-14)] : pointsData;
  const invTotal = (scopedInvestments || []).reduce((s, inv) => s + (isLinkedWalletInvestment(inv) ? 0 : Math.max(0, computeInvestmentCurrentValueCents(inv))), 0);
  const nwInfo = tr ? computeNetWorthSummary({ tr, liquidCents: (trimmed[trimmed.length - 1]?.value || 0), portfolioCents: invTotal }) : null;
  const liabilitiesTotal = nwInfo ? nwInfo.liabilitiesCents : 0;
  if ((invTotal > 0 || liabilitiesTotal > 0) && trimmed.length > 0) {
    const last = trimmed[trimmed.length - 1];
    trimmed.push({ label: liabilitiesTotal > 0 ? trText('Neto Real', 'Net Worth') : '+Inv', value: last.value + invTotal - liabilitiesTotal });
  }

  const latestVal = trimmed[trimmed.length - 1]?.value || 0;
  const patTitle = trText('Evolución Patrimonial Neta', 'Net Worth Evolution');
  const buildPatCanvas = (chartH = 205) =>
    buildEChartLineArea({
      labels: trimmed.map((p) => p.label),
      series: [
        {
          name: trText('Patrimonio neto', 'Net worth'),
          color: ct.income,
          width: 2.8,
          data: trimmed.map((p) => p.value),
        },
      ],
      height: chartH,
      valueFormatter: (v) => formatMoney(v),
      axisFormatter: (v) => formatCompactAxis(v),
      ariaLabel: patTitle,
      theme: ct,
    });

  return h(
    'div',
    { class: 'fin-chart-card bi-chart-card', 'data-chart-theme-style': ct.style },
    h(
      'div',
      { class: 'fin-chart-head' },
      h(
        'span',
        { class: 'fin-chart-title', style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
        h('span', { style: { color: ct.income, display: 'inline-flex' } }, financeIconSvg('trending', 14)),
        patTitle,
        buildHelpQBtn({
          title: trText('Evolución Patrimonial Neta (Activos − Pasivos)', 'Cumulative Net Worth Evolution (Assets − Debts)'),
          icon: 'trending',
          explanation: trText(
            'Reconstruye el recorrido cronológico desde tu saldo inicial hasta hoy, sumando ingresos, restando gastos, incorporando inversiones activas y descontando tus pasivos financieros (préstamos y cuotas pendientes).',
            'Traces chronological net worth from opening balance to today, combining inflows, outflows, active investments, and subtracting remaining debt liabilities.'
          ),
        })
      ),
      h(
        'div',
        { class: 'fin-chart-legend' },
        h('span', { class: 'mono', style: { fontSize: '12.5px', color: ct.income, fontWeight: '700' } }, formatMoney(latestVal)),
        buildChartExpandBtn(patTitle, () =>
          h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
            buildPatCanvas(340),
            h(
              'div',
              { class: 'fin-bento-expanded-stats' },
              h('div', { class: 'fin-bento-expanded-stat' }, h('span', { class: 'sub-hint' }, trText('Saldo Inicial', 'Opening')), h('strong', { class: 'mono' }, formatMoney(trimmed[0]?.value || 0))),
              h('div', { class: 'fin-bento-expanded-stat' }, h('span', { class: 'sub-hint' }, trText('Inversiones', 'Investments')), h('strong', { class: 'mono', style: { color: ct.secondary } }, formatMoney(invTotal))),
              h('div', { class: 'fin-bento-expanded-stat' }, h('span', { class: 'sub-hint' }, trText('Pasivos (Deudas)', 'Debts / Liabilities')), h('strong', { class: 'mono', style: { color: ct.expense } }, `−${formatMoney(liabilitiesTotal)}`)),
              h('div', { class: 'fin-bento-expanded-stat' }, h('span', { class: 'sub-hint' }, trText('Patrimonio Neto', 'Real Net Worth')), h('strong', { class: 'mono', style: { color: ct.income } }, formatMoney(latestVal)))
            )
          )
        )
      )
    ),
    buildPatCanvas(205)
  );
}

// Tendencia Mensual Ingresos vs. Gastos + Flujo de Ahorro Neto (SVG animado)
function buildMonthlyNetSavingsChart(transactions, { humanTitle = false } = {}) {
  const ct = getActiveChartTheme();
  const anchorYm = resolveReferenceAnchorMonth(transactions);
  const [ay, am] = anchorYm.split('-').map((n) => Number(n));
  const months = [];
  for (let i = 5; i >= 0; i -= 1) {
    const dt = new Date(ay || 2026, (am || 1) - 1 - i, 1);
    const ym = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
    const lbl = `${String(dt.getMonth() + 1).padStart(2, '0')}/${String(dt.getFullYear()).slice(2)}`;
    months.push({ ym, lbl, income: 0, expense: 0, net: 0 });
  }
  const byYm = new Map(months.map((m) => [m.ym, m]));
  for (const tx of transactions) {
    if (tx.deleted_at || tx.kind === 'transfer') continue;
    const b = byYm.get(String(tx.date || '').slice(0, 7));
    if (!b) continue;
    if (tx.kind === 'income') b.income += safeInt(tx.amount_cents, 0);
    else b.expense += safeInt(tx.amount_cents, 0);
  }
  months.forEach((m) => {
    m.net = m.income - m.expense;
  });

  const maxBar = Math.max(10000, ...months.flatMap((m) => [m.income, m.expense, Math.abs(m.net)]));
  const maxVal = getNiceScaleMax(maxBar, 10000);
  const W = 460;
  const H = 205;
  const padL = 56;
  const padR = 16;
  const padT = 18;
  const padB = 28;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const colW = plotW / months.length;

  const incGrad = nextSvgId('mIncGrad');
  const expGrad = nextSvgId('mExpGrad');
  const netAreaGrad = nextSvgId('mNetArea');
  const reduced = isReducedAnim();
  const subtle = isSubtleAnim();
  const durFactor = subtle ? 0.65 : 1;

  const cSvg = svg('svg', {
    class: 'fin-chart-svg',
    width: '100%',
    height: String(H),
    viewBox: `0 0 ${W} ${H}`,
    role: 'img',
    'aria-label': trText('Tendencia mensual de ingresos, gastos y ahorro neto', 'Monthly income, expenses and net savings trend'),
  });

  cSvg.appendChild(
    svg(
      'defs',
      null,
      svg(
        'linearGradient',
        { id: incGrad, x1: '0', y1: '0', x2: '0', y2: '1' },
        svg('stop', { offset: '0%', 'stop-color': ct.income }),
        svg('stop', { offset: '100%', 'stop-color': ct.incomeBot })
      ),
      svg(
        'linearGradient',
        { id: expGrad, x1: '0', y1: '0', x2: '0', y2: '1' },
        svg('stop', { offset: '0%', 'stop-color': ct.expense }),
        svg('stop', { offset: '100%', 'stop-color': ct.expenseBot })
      ),
      svg(
        'linearGradient',
        { id: netAreaGrad, x1: '0', y1: '0', x2: '0', y2: '1' },
        svg('stop', { offset: '0%', 'stop-color': ct.primary, 'stop-opacity': String(ct.areaOpacity * 0.72) }),
        svg('stop', { offset: '100%', 'stop-color': ct.primary, 'stop-opacity': '0.02' })
      )
    )
  );

  for (const r of [0, 0.33, 0.66, 1]) {
    const y = padT + plotH * (1 - r);
    cSvg.appendChild(
      svg('line', {
        x1: String(padL),
        y1: y.toFixed(1),
        x2: String(W - padR),
        y2: y.toFixed(1),
        stroke: 'var(--border-hairline)',
        'stroke-width': '1',
        'stroke-dasharray': r === 0 ? 'none' : ct.gridDash,
      })
    );
    cSvg.appendChild(
      svg(
        'text',
        {
          x: String(padL - 7),
          y: (y + 3.5).toFixed(1),
          'text-anchor': 'end',
          fill: 'var(--text-muted)',
          'font-size': '9.5',
          'font-family': 'var(--font-mono)',
        },
        formatCompactAxis(Math.round(maxVal * r))
      )
    );
  }

  const netPts = [];
  months.forEach((m, idx) => {
    const cx = padL + idx * colW + colW * 0.5;
    const barW = Math.min(16, colW * 0.25);
    const incH = m.income > 0 ? Math.max(4, Math.round((m.income / maxVal) * plotH)) : 2;
    const expH = m.expense > 0 ? Math.max(4, Math.round((m.expense / maxVal) * plotH)) : 2;
    const incY = padT + plotH - incH;
    const expY = padT + plotH - expH;

    const rInc = svg('rect', {
      x: (cx - barW - 2).toFixed(1),
      y: reduced ? incY.toFixed(1) : String(padT + plotH),
      width: barW.toFixed(1),
      height: reduced ? String(incH) : '0',
      rx: ct.barRx,
      class: 'fin-svg-bar fin-bento-anim-bar',
      style: `animation-delay:${idx * 35}ms;`,
      fill: `url(#${incGrad})`,
    });
    const rExp = svg('rect', {
      x: (cx + 2).toFixed(1),
      y: reduced ? expY.toFixed(1) : String(padT + plotH),
      width: barW.toFixed(1),
      height: reduced ? String(expH) : '0',
      rx: ct.barRx,
      class: 'fin-svg-bar fin-bento-anim-bar',
      style: `animation-delay:${idx * 35 + 45}ms;`,
      fill: `url(#${expGrad})`,
    });

    if (!reduced) {
      const delay = Math.round(idx * 45 * durFactor);
      const dSec = (0.52 * durFactor).toFixed(2);
      rInc.style.transition = `y ${dSec}s cubic-bezier(0.22, 1, 0.36, 1) ${delay}ms, height ${dSec}s cubic-bezier(0.22, 1, 0.36, 1) ${delay}ms`;
      rExp.style.transition = `y ${dSec}s cubic-bezier(0.22, 1, 0.36, 1) ${delay + 30}ms, height ${dSec}s cubic-bezier(0.22, 1, 0.36, 1) ${delay + 30}ms`;
      scheduleChartAnim(() => {
        rInc.setAttribute('y', incY.toFixed(1));
        rInc.setAttribute('height', String(incH));
        rExp.setAttribute('y', expY.toFixed(1));
        rExp.setAttribute('height', String(expH));
      });
    }

    cSvg.appendChild(svg('ellipse', { cx: cx.toFixed(1), cy: (padT + plotH + 2).toFixed(1), rx: String((barW + 4).toFixed(1)), ry: '2.2', fill: '#020617', 'fill-opacity': '0.16' }));
    cSvg.appendChild(rInc);
    cSvg.appendChild(rExp);

    const netClamped = Math.max(0, Math.min(maxVal, m.net));
    netPts.push({ x: cx, y: padT + plotH * (1 - netClamped / maxVal), m });
    cSvg.appendChild(
      svg(
        'text',
        {
          x: cx.toFixed(1),
          y: String(H - 7),
          'text-anchor': 'middle',
          fill: 'var(--text-secondary)',
          'font-size': '10',
          'font-family': 'var(--font-mono)',
        },
        m.lbl
      )
    );
  });

  if (netPts.length > 0) {
    const baseY = (padT + plotH).toFixed(1);
    const ptsStr = netPts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    const areaPoly = svg('polygon', {
      points: `${netPts[0].x.toFixed(1)},${baseY} ${ptsStr} ${netPts[netPts.length - 1].x.toFixed(1)},${baseY}`,
      fill: `url(#${netAreaGrad})`,
      class: 'fin-svg-area',
    });
    const netLine = svg('polyline', {
      points: ptsStr,
      fill: 'none',
      stroke: ct.primary,
      'stroke-width': ct.strokeWidth,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      class: 'fin-svg-line',
      'stroke-dasharray': reduced ? (ct.lineDash || 'none') : '1100',
      'stroke-dashoffset': reduced ? '0' : '1100',
    });
    if (!reduced) {
      areaPoly.style.opacity = '0';
      areaPoly.style.transition = `opacity ${(0.48 * durFactor).toFixed(2)}s ease 0.12s`;
      netLine.style.transition = `stroke-dashoffset ${(0.72 * durFactor).toFixed(2)}s cubic-bezier(0.22, 1, 0.36, 1) 0.08s`;
      scheduleChartAnim(() => {
        areaPoly.style.opacity = '1';
        netLine.setAttribute('stroke-dashoffset', '0');
        if (ct.lineDash && ct.lineDash !== 'none') netLine.setAttribute('stroke-dasharray', ct.lineDash);
      });
    }
    cSvg.appendChild(areaPoly);
    cSvg.appendChild(netLine);

    netPts.forEach((p, idx) => {
      const dot = svg('circle', {
        cx: p.x.toFixed(1),
        cy: p.y.toFixed(1),
        r: '3.6',
        class: 'fin-svg-dot',
        fill: p.m.net >= 0 ? ct.primary : ct.expense,
        stroke: 'var(--bg-elevated)',
        'stroke-width': '1.6',
      });
      if (!reduced) {
        dot.style.animationDelay = `${Math.round((idx * 55 + 140) * durFactor)}ms`;
      }
      cSvg.appendChild(dot);

      const hit = svg('rect', {
        x: (padL + idx * colW).toFixed(1),
        y: String(padT),
        width: colW.toFixed(1),
        height: String(plotH),
        fill: 'transparent',
      });
      hit.style.cursor = 'crosshair';
      const rate = p.m.income > 0 ? Math.round((p.m.net / p.m.income) * 100) : 0;
      const tip = h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: '2px', fontSize: '11.5px' } },
        h('strong', null, p.m.ym),
        h('span', { style: { color: INK_EMERALD } }, `${trText('Ingresos', 'Income')}: ${formatMoney(p.m.income)}`),
        h('span', { style: { color: INK_DANGER } }, `${trText('Gastos', 'Expenses')}: ${formatMoney(p.m.expense)}`),
        h(
          'span',
          { class: 'mono', style: { color: p.m.net >= 0 ? INK_CYAN : INK_DANGER, fontWeight: '700' } },
          `${trText('Ahorro neto', 'Net savings')}: ${p.m.net >= 0 ? '+' : ''}${formatMoney(p.m.net)}${p.m.income > 0 ? ` (${rate}%)` : ''}`
        )
      );
      hit.addEventListener('mouseenter', (ev) => showTooltip(tip, ev.clientX, ev.clientY));
      hit.addEventListener('mousemove', (ev) => moveTooltip(ev.clientX, ev.clientY));
      hit.addEventListener('mouseleave', () => hideTooltip());
      cSvg.appendChild(hit);
    });
  }

  return h(
    'div',
    { class: 'fin-chart-card', 'data-chart-theme-style': ct.style },
    h(
      'div',
      { class: 'fin-chart-head' },
      h(
        'span',
        { class: 'fin-chart-title', style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
        h('span', { style: { color: ct.primary, display: 'inline-flex' } }, financeIconSvg('bar-chart', 14)),
        humanTitle ? trText('Ingresos vs. Gastos y Ahorro (6M)', 'Income vs. Expenses & Savings (6M)') : trText('Tendencia Mensual y Flujo Neto', 'Monthly Trend & Net Flow')
      ),
      h(
        'div',
        { class: 'fin-chart-legend' },
        h('span', { class: 'fin-chart-legend-item' }, h('span', { class: 'fin-chart-legend-dot', style: { background: ct.income } }), trText('Ingresos', 'Income')),
        h('span', { class: 'fin-chart-legend-item' }, h('span', { class: 'fin-chart-legend-dot', style: { background: ct.expense } }), trText('Gastos', 'Expenses')),
        h('span', { class: 'fin-chart-legend-item' }, h('span', { class: 'fin-chart-legend-dot', style: { background: ct.primary } }), trText('Ahorro', 'Savings'))
      )
    ),
    cSvg
  );
}

// Utilidad secundaria Finanzas: Simulador Rápido de Meta de Ahorro / Proyección
function buildQuickSavingsProjectionCard(tr, scopedMonthIncome, scopedMonthExpense, scopedLiquidityCents) {
  const ct = getActiveChartTheme();
  const existingGoals = Array.isArray(tr?.savings_goals) ? tr.savings_goals : [];
  const monthlySurplusCents = Math.max(0, safeInt(scopedMonthIncome, 0) - safeInt(scopedMonthExpense, 0));

  if (!_quickGoalProjState.initializedFromGoals) {
    _quickGoalProjState.initializedFromGoals = true;
    if (existingGoals.length > 0) {
      const firstGoal = existingGoals[0];
      _quickGoalProjState.goalName = firstGoal.title || 'Mi Meta';
      _quickGoalProjState.targetAmount = Math.max(100, Math.round(safeInt(firstGoal.target_cents, 500000) / 100));
      _quickGoalProjState.savedAmount = Math.max(0, Math.round(safeInt(firstGoal.saved_cents, 0) / 100));
    } else if (scopedLiquidityCents > 0) {
      _quickGoalProjState.savedAmount = Math.round(scopedLiquidityCents / 100);
    }
    if (monthlySurplusCents > 0) {
      _quickGoalProjState.monthlyAdd = Math.round(monthlySurplusCents / 100);
    }
  }

  const reduced = isReducedAnim();
  const subtle = isSubtleAnim();
  const durFactor = subtle ? 0.65 : 1;

  const inTarget = h('input', {
    type: 'number',
    class: 'input mono',
    min: '1',
    step: 'any',
    value: String(_quickGoalProjState.targetAmount),
    'aria-label': trText('Monto objetivo de ahorro', 'Target savings amount'),
  });
  const inSaved = h('input', {
    type: 'number',
    class: 'input mono',
    min: '0',
    step: 'any',
    value: String(_quickGoalProjState.savedAmount),
    'aria-label': trText('Monto ya ahorrado', 'Already saved amount'),
  });
  const inMonthly = h('input', {
    type: 'number',
    class: 'input mono',
    min: '0',
    step: 'any',
    value: String(_quickGoalProjState.monthlyAdd),
    'aria-label': trText('Aporte mensual estimado', 'Estimated monthly contribution'),
  });

  const r = 46;
  const circ = 2 * Math.PI * r;
  const ringProgress = svg('circle', {
    cx: '60',
    cy: '60',
    r: String(r),
    fill: 'none',
    stroke: ct.income,
    'stroke-width': '11',
    'stroke-linecap': 'round',
    'stroke-dasharray': circ.toFixed(2),
    'stroke-dashoffset': circ.toFixed(2),
    transform: 'rotate(-90 60 60)',
  });
  if (!reduced) {
    ringProgress.style.transition = `stroke-dashoffset ${(0.62 * durFactor).toFixed(2)}s cubic-bezier(0.22, 1, 0.36, 1)`;
  }

  const ringSvg = svg(
    'svg',
    { width: '124', height: '124', viewBox: '0 0 120 120', role: 'img', 'aria-label': trText('Progreso hacia la meta', 'Progress toward goal') },
    svg('circle', { cx: '60', cy: '60', r: String(r), fill: 'none', stroke: 'var(--track-bg)', 'stroke-width': '11' }),
    ringProgress
  );

  const ringPctEl = h('strong', { class: 'mono', style: { fontSize: '17px', color: 'var(--text-primary)' } }, '0%');
  const ringSubEl = h('span', { style: { fontSize: '10px', color: 'var(--text-muted)' } }, trText('cubierto', 'covered'));
  const kpiMonths = h('strong', { class: 'mono' }, '—');
  const kpiEta = h('strong', { class: 'mono' }, '—');
  const kpiRemaining = h('strong', { class: 'mono' }, '—');
  const summaryLine = h('div', { class: 'sub-hint', style: { fontSize: '11.5px' } }, '');

  const recalc = () => {
    const target = Math.max(1, safeNum(_quickGoalProjState.targetAmount, 1000));
    const saved = Math.max(0, safeNum(_quickGoalProjState.savedAmount, 0));
    const monthly = Math.max(0, safeNum(_quickGoalProjState.monthlyAdd, 0));
    const pct = Math.max(0, Math.min(100, Math.round((saved / target) * 100)));
    const remaining = Math.max(0, target - saved);
    const monthsLeft = remaining <= 0 ? 0 : monthly > 0 ? Math.ceil(remaining / monthly) : null;

    ringPctEl.textContent = `${pct}%`;
    const offset = circ * (1 - Math.max(0, Math.min(1, saved / target)));
    if (reduced) {
      ringProgress.setAttribute('stroke-dashoffset', offset.toFixed(2));
    } else {
      scheduleChartAnim(() => ringProgress.setAttribute('stroke-dashoffset', offset.toFixed(2)));
    }

    kpiRemaining.textContent = formatMoney(Math.round(remaining * 100));
    if (monthsLeft === 0) {
      kpiMonths.textContent = trText('¡Lista!', 'Done!');
      kpiMonths.style.color = INK_EMERALD;
      kpiEta.textContent = trText('Hoy', 'Today');
      summaryLine.textContent = trText(
        'Tu base actual ya cubre el 100% del objetivo proyectado.',
        'Your current savings already cover 100% of your target.'
      );
    } else if (monthsLeft === null) {
      kpiMonths.textContent = trText('Sin aporte', 'No contrib.');
      kpiMonths.style.color = INK_AMBER;
      kpiEta.textContent = '—';
      summaryLine.textContent = trText(
        'Definí un aporte mensual o aplicá tu excedente para estimar meses restantes.',
        'Set a monthly contribution or apply your surplus to estimate remaining months.'
      );
    } else {
      const etaDate = new Date();
      etaDate.setMonth(etaDate.getMonth() + monthsLeft);
      const etaStr = `${String(etaDate.getMonth() + 1).padStart(2, '0')}/${etaDate.getFullYear()}`;
      kpiMonths.textContent = `${monthsLeft} ${monthsLeft === 1 ? trText('mes', 'mo') : trText('meses', 'mos')}`;
      kpiMonths.style.color = INK_CYAN;
      kpiEta.textContent = etaStr;
      summaryLine.textContent = trText(
        `A ${formatMoney(Math.round(monthly * 100))}/mes alcanzás el objetivo en ${monthsLeft} ${monthsLeft === 1 ? 'mes' : 'meses'} (${etaStr}).`,
        `At ${formatMoney(Math.round(monthly * 100))}/mo you reach the goal in ${monthsLeft} ${monthsLeft === 1 ? 'month' : 'months'} (${etaStr}).`
      );
    }
  };

  inTarget.addEventListener('input', () => {
    _quickGoalProjState.targetAmount = Math.max(1, safeNum(inTarget.value, 1));
    recalc();
  });
  inSaved.addEventListener('input', () => {
    _quickGoalProjState.savedAmount = Math.max(0, safeNum(inSaved.value, 0));
    recalc();
  });
  inMonthly.addEventListener('input', () => {
    _quickGoalProjState.monthlyAdd = Math.max(0, safeNum(inMonthly.value, 0));
    recalc();
  });

  recalc();

  const headerActions = h(
    'div',
    { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
    h(
      'button',
      {
        type: 'button',
        class: 'btn btn-ghost btn-xs',
        title: trText(
          `Usar excedente neto del mes (${formatMoney(monthlySurplusCents)})`,
          `Use monthly net surplus (${formatMoney(monthlySurplusCents)})`
        ),
        onClick: () => {
          const nextM = Math.round(monthlySurplusCents / 100);
          _quickGoalProjState.monthlyAdd = nextM;
          inMonthly.value = String(nextM);
          recalc();
        },
      },
      `${trText('Excedente:', 'Surplus:')} ${formatCompactAxis(monthlySurplusCents)}`
    ),
    ...existingGoals.slice(0, 2).map((g) =>
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-ghost btn-xs',
          title: trText(`Cargar meta "${g.title}"`, `Load goal "${g.title}"`),
          onClick: () => {
            _quickGoalProjState.goalName = g.title;
            _quickGoalProjState.targetAmount = Math.max(1, Math.round(safeInt(g.target_cents, 100) / 100));
            _quickGoalProjState.savedAmount = Math.max(0, Math.round(safeInt(g.saved_cents, 0) / 100));
            inTarget.value = String(_quickGoalProjState.targetAmount);
            inSaved.value = String(_quickGoalProjState.savedAmount);
            recalc();
          },
        },
        g.title.slice(0, 14)
      )
    )
  );

  return h(
    'div',
    { class: 'fin-chart-card fin-quick-goal-card' },
    h(
      'div',
      { class: 'fin-chart-head' },
      h(
        'span',
        { class: 'fin-chart-title', style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
        h('span', { style: { color: INK_EMERALD, display: 'inline-flex' } }, financeIconSvg('target', 14)),
        trText('Simulador Rápido de Meta', 'Quick Goal Simulator')
      ),
      headerActions
    ),
    h(
      'div',
      { class: 'fin-quick-goal-body' },
      h(
        'div',
        { class: 'fin-quick-goal-ring-wrap' },
        ringSvg,
        h('div', { class: 'fin-quick-goal-ring-center' }, ringPctEl, ringSubEl)
      ),
      h(
        'div',
        { class: 'fin-quick-goal-inputs' },
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Objetivo ($)', 'Target ($)')), inTarget),
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Ahorrado ($)', 'Saved ($)')), inSaved),
        h('label', { class: 'inspector-field is-span-2' }, h('span', { class: 'inspector-label' }, trText('Aporte mensual ($)', 'Monthly deposit ($)')), inMonthly)
      )
    ),
    h(
      'div',
      { class: 'fin-quick-goal-kpis' },
      h('div', { class: 'fin-quick-goal-kpi' }, h('span', null, trText('Tiempo', 'Time')), kpiMonths),
      h('div', { class: 'fin-quick-goal-kpi' }, h('span', null, trText('Fecha est.', 'Est. date')), kpiEta),
      h('div', { class: 'fin-quick-goal-kpi' }, h('span', null, trText('Restante', 'Remaining')), kpiRemaining)
    ),
    summaryLine
  );
}

function createPaceMarkerNode(capCents, spentCents) {
  const now = new Date();
  const dayOfMonth = now.getDate();
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const rawPacePct = (dayOfMonth / Math.max(1, daysInMonth)) * 100;
  const pacePct = Math.max(2, Math.min(98, rawPacePct));
  const spentPct = capCents > 0 ? (spentCents / capCents) * 100 : spentCents > 0 ? 100 : 0;
  const overPace = capCents > 0 && spentPct > rawPacePct + 2;

  const marker = h('div', {
    class: `budget-pace-marker${overPace ? ' is-over' : ' is-under'}`,
    style: { left: `${pacePct.toFixed(1)}%` },
    title: trText(`Hoy: Día ${dayOfMonth} (${Math.round(rawPacePct)}% del mes)`, `Today: Day ${dayOfMonth} (${Math.round(rawPacePct)}% of month)`),
  });

  marker.addEventListener('mouseenter', (ev) => {
    const idealCents = Math.round(capCents * (dayOfMonth / Math.max(1, daysInMonth)));
    showTooltip(
      h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: '2px', fontSize: '11.5px' } },
        h('strong', null, trText(`Ritmo del mes · Día ${dayOfMonth} de ${daysInMonth} (${Math.round(rawPacePct)}%)`, `Month pace · Day ${dayOfMonth} of ${daysInMonth} (${Math.round(rawPacePct)}%)`)),
        capCents > 0
          ? h('span', null, `${trText('Ideal hasta hoy', 'Target to date')}: ${formatMoney(idealCents)}`)
          : h('span', null, trText('Definí un tope para comparar contra tu ritmo ideal.', 'Set a cap to compare against your ideal pace.')),
        h(
          'span',
          { style: { color: overPace ? INK_DANGER : INK_EMERALD } },
          capCents > 0
            ? overPace
              ? trText(`Por encima del ritmo (${Math.round(spentPct)}% gastado)`, `Ahead of pace (${Math.round(spentPct)}% spent)`)
              : trText(`Por debajo del ritmo (${Math.round(spentPct)}% gastado)`, `Under pace (${Math.round(spentPct)}% spent)`)
            : `${trText('Gastado', 'Spent')}: ${formatMoney(spentCents)}`
        )
      ),
      ev.clientX,
      ev.clientY
    );
  });
  marker.addEventListener('mousemove', (ev) => moveTooltip(ev.clientX, ev.clientY));
  marker.addEventListener('mouseleave', () => hideTooltip());

  return { marker, dayOfMonth, daysInMonth, pacePct: rawPacePct, spentPct, overPace };
}

function buildBudgetTrafficLightCard(transactions, monthlyBudgetCents, categoryBudgets = {}, { simpleMode = false } = {}) {
  const tr = store.commandState?.treasury;
  const expCats = getExpenseCategories(tr);
  const anchorYm = resolveReferenceAnchorMonth(transactions);

  const spentByCat = new Map();
  let monthTotal = 0;
  for (const tx of transactions) {
    if (!isRealConsumptionExpense(tx)) continue;
    if (!String(tx.date || '').startsWith(anchorYm)) continue;
    const key = resolveTxBucketId(tx, tr);
    const amt = safeInt(tx.amount_cents, 0);
    spentByCat.set(key, (spentByCat.get(key) || 0) + amt);
    monthTotal += amt;
  }

  const baseCap = monthlyBudgetCents > 0 ? monthlyBudgetCents : Math.max(50000, monthTotal);

  const rows = expCats.map((cat) => {
    const spent = spentByCat.get(cat.id) || 0;
    const explicitCap = safeInt(categoryBudgets?.[cat.id], 0);
    const catCap = explicitCap > 0 ? explicitCap : Math.max(10000, Math.round(baseCap / Math.max(1, expCats.length)));
    const ratio = Math.min(1.2, spent / catCap);
    const pct = Math.round((spent / catCap) * 100);
    const toneClass = pct >= 90 ? 'red' : pct >= 65 ? 'amber' : 'green';
    const fill = h('div', { class: `fin-budget-fill ${toneClass}` });
    const targetPct = spent > 0 ? Math.max(4, Math.min(100, Math.round(ratio * 100))) : 0;
    if (isReducedAnim()) {
      fill.style.width = `${targetPct}%`;
    } else {
      fill.style.width = '0%';
      scheduleChartAnim(() => {
        fill.style.width = `${targetPct}%`;
      });
    }

    const pace = createPaceMarkerNode(catCap, spent);
    const track = h('div', { class: 'fin-budget-track', style: { position: 'relative' } }, fill, pace.marker);

    const remaining = explicitCap - spent;
    const rightSummary = explicitCap > 0
      ? simpleMode
        ? remaining >= 0
          ? trText(
              `Gastaste ${formatMoney(spent)} de ${formatMoney(explicitCap)} · Quedan ${formatMoney(remaining)}`,
              `Spent ${formatMoney(spent)} of ${formatMoney(explicitCap)} · Left ${formatMoney(remaining)}`
            )
          : trText(
              `Gastaste ${formatMoney(spent)} de ${formatMoney(explicitCap)} · Excedido ${formatMoney(Math.abs(remaining))}`,
              `Spent ${formatMoney(spent)} of ${formatMoney(explicitCap)} · Over ${formatMoney(Math.abs(remaining))}`
            )
        : `${formatMoney(spent)} / ${formatMoney(explicitCap)} · ${pct}%`
      : `${formatMoney(spent)} · ${pct}%`;

    return h(
      'div',
      { class: 'fin-budget-row' },
      h(
        'div',
        { class: 'fin-budget-head', style: { flexWrap: 'wrap', gap: '6px' } },
        h(
          'span',
          { style: { display: 'inline-flex', alignItems: 'center', gap: '7px', fontWeight: '600', color: 'var(--text-primary)', minWidth: '0' } },
          h('span', { style: { color: cat.color, display: 'inline-flex', flexShrink: '0' } }, financeIconSvg(cat.icon || 'wallet', 14)),
          cat.name,
          h(
            'span',
            {
              class: `tag ${pace.overPace ? 'amber' : 'green'}`,
              style: { fontSize: '10px', padding: '1px 6px' },
            },
            pace.overPace ? trText('Arriba del ritmo', 'Over pace') : trText('Bien de ritmo', 'On pace')
          )
        ),
        h('span', { class: 'mono', style: { fontSize: '11.5px', color: 'var(--text-secondary)' } }, rightSummary)
      ),
      track
    );
  });

  return h(
    'section',
    { class: 'visual-section-card' },
    h(
      'div',
      { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
      h(
        'span',
        { class: 'fin-chart-title', style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
        h('span', { style: { color: INK_AMBER, display: 'inline-flex' } }, financeIconSvg('sliders', 14)),
        simpleMode ? trText('Tus Presupuestos del Mes', 'Your Monthly Budgets') : trText('Semáforo de Presupuesto y Ritmo del Mes', 'Budget Traffic Light & Monthly Pace')
      ),
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
        h('span', { class: 'tag mono' }, monthlyBudgetCents > 0 ? `${trText('Tope:', 'Cap:')} ${formatMoney(monthlyBudgetCents)}` : `${trText('Mes', 'Month')} ${anchorYm}`),
        simpleMode
          ? h(
              'button',
              { type: 'button', class: 'btn btn-sm', onClick: () => openBudgetConfigModal() },
              trText('Ajustar topes', 'Adjust caps')
            )
          : null
      )
    ),
    h('div', { class: 'fin-budget-list', style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '16px 20px' } }, ...rows)
  );
}

// ============================================================================
// CSV Parser
// ============================================================================
function parseCsvRows(text) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];
  const header = lines[0].toLowerCase();
  const sep = header.includes(';') ? ';' : ',';
  const rows = [];

  for (let i = 1; i < lines.length; i += 1) {
    const cols = lines[i].split(sep).map((c) => c.replace(/^"|"$/g, '').trim());
    if (cols.length < 4) continue;
    const rawDate = /^\d{4}-\d{2}-\d{2}$/.test(cols[0]) ? cols[0] : todayIsoDate();
    const rawKind = (cols[1] || '').toLowerCase();
    const kind = rawKind.includes('ing') || rawKind === 'income' ? 'income' : 'expense';
    const rawCat = (cols[2] || '').toLowerCase();
    const category = Object.keys(CATEGORY_LABELS).includes(rawCat) ? rawCat : 'survival';
    const rawAcc = cols[3] || '';
    const rawConcept = cols[4] || cols[3] || 'Movimiento importado';
    const cents = parseCalculatorToCents(cols[5] || cols[4] || '0');
    if (!cents) continue;
    rows.push({
      date: rawDate,
      kind,
      category,
      account_id: rawAcc || 'Banco',
      concept: formatConceptWithAccount(rawAcc || 'Banco', rawConcept),
      amount_cents: cents,
    });
  }
  return rows;
}

// ============================================================================
// Barra de Dólar Hoy (Nivel Medio) & Tira Completa de Mercado (Nivel Alto)
// ============================================================================
function buildMediumDollarTodayStrip(container, tabParams) {
  const quotes = _marketState.dollars?.quotes || {};
  const blue = extractQuoteValueForSource(quotes, 'blue');
  const mep = extractQuoteValueForSource(quotes, 'mep');
  const oficial = extractQuoteValueForSource(quotes, 'oficial');

  const mkPill = (label, srcKey, val) =>
    h(
      'button',
      {
        type: 'button',
        class: 'market-ticker-pill',
        title: trText(`Usar Dólar ${label} como TC`, `Use ${label} USD rate`),
        onClick: async () => {
          await applyLiveDollarRate(srcKey);
          if (container?.isConnected) renderTreasuryModule(container, tabParams);
        },
      },
      h('span', { class: 'market-ticker-name' }, label),
      h('strong', { class: 'mono market-ticker-val' }, val > 0 ? `$ ${Math.round(val).toLocaleString(getLocaleCode())}` : '—')
    );

  return h(
    'div',
    { class: 'market-ticker-strip' },
    h('span', { style: { fontSize: '12px', fontWeight: '700', color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: '5px' } },
      h('span', { style: { color: INK_EMERALD, display: 'inline-flex' } }, financeIconSvg('coin', 13)),
      trText('Dólar hoy:', 'USD today:')
    ),
    mkPill('Blue', 'blue', blue),
    mkPill('MEP', 'mep', mep),
    mkPill(trText('Oficial', 'Official'), 'oficial', oficial),
    _tcLiveMeta.updatedTime
      ? h('span', { class: 'fin-tc-meta' }, `${trText('Actualizado', 'Updated')} ${_tcLiveMeta.updatedTime}`)
      : null,
    h(
      'button',
      {
        type: 'button',
        class: 'btn btn-ghost btn-sm',
        style: { marginLeft: 'auto' },
        disabled: _marketState.loading,
        onClick: () => refreshMarketAndPortfolio({ updateAssets: false, container, tabParams, silent: false }),
      },
      financeIconSvg('refresh', 13),
      _marketState.loading ? trText('Actualizando…', 'Updating…') : trText('Actualizar', 'Refresh')
    )
  );
}

function buildLiveMarketTickerStrip(container, tabParams) {
  const quotes = _marketState.dollars?.quotes || {};
  const oficial = quotes.oficial;
  const blue = quotes.blue;
  const mep = quotes.mep || quotes.bolsa;
  const criptoDollar = quotes.cripto;
  const infLatest = _marketState.inflation?.latest;
  const btcUsd = safeNum(_marketState.crypto?.prices?.bitcoin?.usd, 0);

  const pills = [];
  const addQuotePill = (label, qObj, tone = '') => {
    const venta = safeNum(qObj?.venta, 0);
    const compra = safeNum(qObj?.compra, 0);
    const valStr = venta > 0 ? `$ ${Math.round(venta).toLocaleString(getLocaleCode())}` : '—';
    const subStr = compra > 0 ? `${trText('Compra', 'Buy')} $ ${Math.round(compra).toLocaleString(getLocaleCode())}` : trText('Sin datos', 'No data');
    pills.push(
      h(
        'div',
        { class: `market-ticker-pill ${tone}`.trim(), title: `${label}: ${subStr} / ${trText('Venta', 'Sell')} ${valStr}` },
        h('span', { class: 'market-ticker-name' }, label),
        h('strong', { class: 'mono market-ticker-val' }, valStr)
      )
    );
  };

  addQuotePill(trText('Dólar Blue', 'Blue USD'), blue, 'is-blue');
  addQuotePill(trText('Dólar MEP', 'MEP USD'), mep, 'is-mep');
  addQuotePill(trText('Dólar Oficial', 'Official USD'), oficial);
  addQuotePill(trText('Dólar Cripto', 'Crypto USD'), criptoDollar);

  if (btcUsd > 0) {
    pills.push(
      h(
        'div',
        { class: 'market-ticker-pill' },
        h('span', { class: 'market-ticker-name' }, 'BTC'),
        h('strong', { class: 'mono market-ticker-val' }, `US$ ${Math.round(btcUsd).toLocaleString('en-US')}`)
      )
    );
  }

  const infVal = safeNum(infLatest?.valor, NaN);
  pills.push(
    h(
      'button',
      {
        type: 'button',
        class: 'market-ticker-pill is-inflation',
        style: { cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px' },
        title: trText('Abrir Calculadora de Inflación Argentina & Sectores INDEC', 'Open Argentina Inflation Calculator & INDEC Sectors'),
        onClick: () => openInflationCalculatorModal(),
      },
      h('span', { style: { color: '#FBBF24', display: 'inline-flex' } }, financeIconSvg('calculator', 12)),
      h('span', { class: 'market-ticker-name' }, infLatest?.fecha ? `${trText('Inflación', 'Inflation')} (${infLatest.fecha.slice(0, 7)})` : trText('Inflación Mensual', 'Monthly Inflation')),
      h('strong', { class: 'mono market-ticker-val' }, Number.isFinite(infVal) ? `${infVal.toFixed(1)}%` : '—')
    )
  );

  return h(
    'div',
    { class: 'market-ticker-strip' },
    h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', flex: '1', minWidth: '0' } }, ...pills),
    h(
      'div',
      { style: { display: 'flex', alignItems: 'center', gap: '8px', flexShrink: '0' } },
      _marketState.loadedOnce
        ? h('span', { class: 'tag', style: { fontSize: '10.5px' } }, _marketState.cached ? trText('Caché offline', 'Offline cache') : trText('En vivo', 'Live'))
        : null,
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-primary btn-sm',
          disabled: _marketState.loading,
          onClick: () => refreshMarketAndPortfolio({ updateAssets: true, container, tabParams, silent: false }),
        },
        financeIconSvg('refresh', 13),
        _marketState.loading ? trText('Actualizando…', 'Updating…') : trText('Actualizar Cotizaciones', 'Refresh Quotes')
      )
    )
  );
}

// ============================================================================
// NUEVO: Simulador de Meta y Ahorro (reemplaza Proyección Compuesta críptica)
// ============================================================================
function buildSavingsGoalSimulator(scopedLiquidityCents, scopedInvestments) {
  const tr = store.commandState.treasury;
  const bimonCfg = getBimonetaryConfig();
  const portfolioCents = (scopedInvestments || []).reduce(
    (s, inv) => s + (isLinkedWalletInvestment(inv) ? 0 : Math.max(0, computeInvestmentCurrentValueCents(inv))),
    0
  );
  const availableLocalUnits = Math.max(0, Math.round((scopedLiquidityCents + portfolioCents) / 100));

  const chartHost = h('div', { style: { width: '100%' } });
  const verdictBox = h('div', { class: 'goal-sim-verdict' }, '');
  const kpiNoInvest = h('strong', { class: 'mono', style: { fontSize: '15px', color: INK_CYAN } }, '');
  const kpiInvest = h('strong', { class: 'mono', style: { fontSize: '15px', color: INK_EMERALD } }, '');
  const kpiExtra = h('strong', { class: 'mono', style: { fontSize: '15px', color: 'var(--ink-indigo, #A78BFA)' } }, '');

  const inGoalName = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '80',
    value: _goalSimState.goalName,
    placeholder: trText('Ej. Fondo de emergencia / Viaje', 'e.g. Emergency fund / Travel'),
  });
  const inTarget = h('input', {
    type: 'number',
    class: 'input mono',
    min: '1',
    step: 'any',
    value: String(_goalSimState.targetAmount),
  });
  const inInitial = h('input', {
    type: 'number',
    class: 'input mono',
    min: '0',
    step: 'any',
    value: String(_goalSimState.initialAmount),
  });
  const inMonthly = h('input', {
    type: 'number',
    class: 'input mono',
    min: '0',
    step: 'any',
    value: String(_goalSimState.monthlySave),
  });
  const sliderMonthly = h('input', {
    type: 'range',
    class: 'fin-range-slider',
    min: '0',
    max: _goalSimState.currency === 'USD' ? '5000' : '1500000',
    step: _goalSimState.currency === 'USD' ? '50' : '10000',
    value: String(Math.min(_goalSimState.currency === 'USD' ? 5000 : 1500000, _goalSimState.monthlySave)),
  });
  const sliderRate = h('input', {
    type: 'range',
    class: 'fin-range-slider',
    min: '0',
    max: '100',
    step: '1',
    value: String(_goalSimState.annualRatePct),
  });
  const lblRate = h('span', { class: 'mono', style: { fontSize: '12px', fontWeight: '700' } }, '');
  const lblMonthly = h('span', { class: 'mono', style: { fontSize: '12px', fontWeight: '700' } }, '');

  const presetRow = h('div', { class: 'goal-sim-presets' });
  const currencyWrap = h('div', { class: 'fin-bimonetary-toggle' });

  const redrawSimulator = () => {
    const curr = _goalSimState.currency;
    const target = Math.max(1, safeNum(_goalSimState.targetAmount, 1000));
    const initial = Math.max(0, safeNum(_goalSimState.initialAmount, 0));
    const monthly = Math.max(0, safeNum(_goalSimState.monthlySave, 0));
    const annualPct = Math.max(0, Math.min(120, safeNum(_goalSimState.annualRatePct, 0)));
    const monthlyRate = annualPct / 100 / 12;

    lblRate.textContent = `${annualPct}% ${trText('anual', 'annual')}`;
    lblMonthly.textContent = `${formatSimMoney(monthly, curr)}/${trText('mes', 'mo')}`;

    const fmt = (v) => formatSimMoney(v, curr);
    const monthsNoInvest =
      initial >= target ? 0 : monthly > 0 ? Math.ceil((target - initial) / monthly) : null;

    let monthsInvested = initial >= target ? 0 : null;
    let extraProfitAtGoal = 0;
    const maxSimMonths = 240;
    let invBal = initial;
    let invContrib = initial;

    if (initial < target && (monthly > 0 || monthlyRate > 0)) {
      for (let m = 1; m <= maxSimMonths; m += 1) {
        invBal = invBal * (1 + monthlyRate) + monthly;
        invContrib += monthly;
        if (invBal >= target) {
          monthsInvested = m;
          extraProfitAtGoal = Math.max(0, Math.round(invBal - invContrib));
          break;
        }
      }
    }

    const moUnit = (n) => (n === 1 ? trText('mes', 'month') : trText('meses', 'months'));
    if (initial >= target) {
      verdictBox.textContent = trText(
        `Con tu base inicial de ${fmt(initial)} ya alcanzás tu meta "${_goalSimState.goalName || 'objetivo'}" (${fmt(target)}).`,
        `With your initial base of ${fmt(initial)} you already reach your goal "${_goalSimState.goalName || 'target'}" (${fmt(target)}).`
      );
      kpiNoInvest.textContent = trText('0 meses', '0 months');
      kpiInvest.textContent = trText('0 meses', '0 months');
      kpiExtra.textContent = fmt(0);
    } else if (monthly <= 0 && annualPct <= 0) {
      verdictBox.textContent = trText(
        'Indicá cuánto podés guardar por mes para ver en cuántos meses alcanzás tu meta.',
        'Set how much you can save per month to see how many months to reach your goal.'
      );
      kpiNoInvest.textContent = '—';
      kpiInvest.textContent = '—';
      kpiExtra.textContent = fmt(0);
    } else if (monthsInvested === null) {
      verdictBox.textContent = trText(
        `Con ${fmt(monthly)}/mes supera los 20 años; probá subir el ahorro mensual o ajustar el objetivo.`,
        `At ${fmt(monthly)}/mo it exceeds 20 years; try increasing monthly savings or adjusting the target.`
      );
      kpiNoInvest.textContent = monthsNoInvest !== null ? `${monthsNoInvest} ${moUnit(monthsNoInvest)}` : '—';
      kpiInvest.textContent = trText('> 240 meses', '> 240 months');
      kpiExtra.textContent = fmt(0);
    } else if (monthsNoInvest === null) {
      verdictBox.textContent = trText(
        `Dejando tu base inicial invertida al ${annualPct}% anual llegás en ${monthsInvested} ${moUnit(monthsInvested)} y sumás ${fmt(extraProfitAtGoal)} extra de rendimiento.`,
        `Leaving your initial base invested at ${annualPct}%/yr reaches the goal in ${monthsInvested} ${moUnit(monthsInvested)} with +${fmt(extraProfitAtGoal)} extra yield.`
      );
      kpiNoInvest.textContent = trText('Sin aporte', 'No contrib.');
      kpiInvest.textContent = `${monthsInvested} ${moUnit(monthsInvested)}`;
      kpiExtra.textContent = `+${fmt(extraProfitAtGoal)}`;
    } else {
      const savedMonths = Math.max(0, monthsNoInvest - monthsInvested);
      verdictBox.textContent = trText(
        `Guardando ${fmt(monthly)}/mes sin invertir tardás ${monthsNoInvest} ${moUnit(monthsNoInvest)}; invertido al ${annualPct}% anual llegás en ${monthsInvested} ${moUnit(monthsInvested)} y sumás ${fmt(extraProfitAtGoal)} extra de rendimiento.`,
        `Saving ${fmt(monthly)}/mo without investing takes ${monthsNoInvest} ${moUnit(monthsNoInvest)}; invested at ${annualPct}%/yr takes ${monthsInvested} ${moUnit(monthsInvested)} with +${fmt(extraProfitAtGoal)} extra yield.`
      );
      kpiNoInvest.textContent = `${monthsNoInvest} ${moUnit(monthsNoInvest)}`;
      kpiInvest.textContent =
        savedMonths > 0
          ? `${monthsInvested} ${moUnit(monthsInvested)} (${savedMonths} ${trText('antes', 'sooner')})`
          : `${monthsInvested} ${moUnit(monthsInvested)}`;
      kpiExtra.textContent = `+${fmt(extraProfitAtGoal)}`;
    }

    const chartHorizon = Math.min(
      96,
      Math.max(6, monthsNoInvest !== null ? Math.min(96, monthsNoInvest) : monthsInvested || 24)
    );
    const series = [];
    let bSaved = initial;
    let bInvest = initial;
    series.push({ month: 0, saved: bSaved, invested: bInvest });
    for (let m = 1; m <= chartHorizon; m += 1) {
      bSaved += monthly;
      bInvest = bInvest * (1 + monthlyRate) + monthly;
      series.push({ month: m, saved: bSaved, invested: bInvest });
    }

    const W = 560;
    const H = 228;
    const padL = 70;
    const padR = 24;
    const padT = 30;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const maxV = Math.max(100, target * 1.08, ...series.map((s) => Math.max(s.saved, s.invested)));

    const coords = series.map((pt, idx) => {
      const x = padL + (idx / Math.max(1, series.length - 1)) * plotW;
      const ySaved = padT + plotH * (1 - pt.saved / maxV);
      const yInvest = padT + plotH * (1 - pt.invested / maxV);
      return { x, ySaved, yInvest, ...pt };
    });

    const buildSmoothPath = (pts, yKey) => {
      if (pts.length === 0) return '';
      let d = `M ${pts[0].x.toFixed(1)} ${pts[0][yKey].toFixed(1)}`;
      for (let i = 1; i < pts.length; i += 1) {
        const p0 = pts[i - 1];
        const p1 = pts[i];
        const mx = ((p0.x + p1.x) / 2).toFixed(1);
        d += ` C ${mx} ${p0[yKey].toFixed(1)}, ${mx} ${p1[yKey].toFixed(1)}, ${p1.x.toFixed(1)} ${p1[yKey].toFixed(1)}`;
      }
      return d;
    };

    const savedPathD = buildSmoothPath(coords, 'ySaved');
    const investPathD = buildSmoothPath(coords, 'yInvest');
    const baseY = (padT + plotH).toFixed(1);
    const areaD = `${investPathD} L ${coords[coords.length - 1].x.toFixed(1)} ${baseY} L ${coords[0].x.toFixed(1)} ${baseY} Z`;
    const targetY = padT + plotH * (1 - target / maxV);

    const simSvg = svg('svg', {
      width: '100%',
      height: String(H),
      viewBox: `0 0 ${W} ${H}`,
      role: 'img',
      'aria-label': trText('Comparación Solo ahorrando vs Invirtiendo', 'Saving only vs Investing comparison'),
    });

    simSvg.appendChild(
      svg(
        'defs',
        null,
        svg(
          'linearGradient',
          { id: 'goalSimGrad', x1: '0', y1: '0', x2: '0', y2: '1' },
          svg('stop', { offset: '0%', 'stop-color': '#34D399', 'stop-opacity': '0.32' }),
          svg('stop', { offset: '100%', 'stop-color': '#34D399', 'stop-opacity': '0.02' })
        )
      )
    );

    for (const r of [0, 0.5, 1]) {
      const y = padT + plotH * (1 - r);
      simSvg.appendChild(
        svg('line', {
          x1: String(padL),
          y1: y.toFixed(1),
          x2: String(W - padR),
          y2: y.toFixed(1),
          stroke: 'var(--border-hairline)',
          'stroke-width': '1',
          'stroke-dasharray': r === 0 ? 'none' : '3 3',
        })
      );
      const axisCents = Math.round(maxV * r * 100);
      simSvg.appendChild(
        svg(
          'text',
          {
            x: String(padL - 7),
            y: (y + 3.5).toFixed(1),
            'text-anchor': 'end',
            fill: 'var(--text-muted)',
            'font-size': '9.5',
            'font-family': 'var(--font-mono)',
          },
          formatCompactAxis(axisCents)
        )
      );
    }

    const goalLabelY = targetY < padT + 18 ? Math.min(padT + plotH - 10, targetY + 15) : Math.max(16, targetY - 7);
    simSvg.appendChild(
      svg('line', {
        x1: String(padL),
        y1: targetY.toFixed(1),
        x2: String(W - padR),
        y2: targetY.toFixed(1),
        stroke: '#FBBF24',
        'stroke-width': '1.4',
        'stroke-dasharray': '4 4',
      })
    );
    simSvg.appendChild(
      svg(
        'text',
        {
          x: String(W - padR - 4),
          y: goalLabelY.toFixed(1),
          'text-anchor': 'end',
          fill: '#F59E0B',
          'font-size': '10',
          'font-family': 'var(--font-mono)',
        },
        `${trText('Meta:', 'Goal:')} ${fmt(target)}`
      )
    );

    const reduced = isReducedAnim();
    const simArea = svg('path', { d: areaD, class: 'fin-svg-area', fill: 'url(#goalSimGrad)' });
    const simSavedLine = svg('path', {
      d: savedPathD,
      class: 'fin-svg-line',
      fill: 'none',
      stroke: '#38BDF8',
      'stroke-width': '2',
      'stroke-dasharray': '5 4',
    });
    const simInvestLine = svg('path', {
      d: investPathD,
      class: 'fin-svg-line',
      fill: 'none',
      stroke: '#34D399',
      'stroke-width': '2.6',
      'stroke-linecap': 'round',
      'stroke-dasharray': reduced ? 'none' : '1400',
      'stroke-dashoffset': reduced ? '0' : '1400',
    });
    if (!reduced) {
      simArea.style.opacity = '0';
      simArea.style.transition = 'opacity 0.55s ease 0.12s';
      simSavedLine.style.opacity = '0';
      simSavedLine.style.transition = 'opacity 0.45s ease 0.08s';
      simInvestLine.style.transition = 'stroke-dashoffset 0.75s cubic-bezier(0.22, 1, 0.36, 1)';
      scheduleChartAnim(() => {
        simInvestLine.setAttribute('stroke-dashoffset', '0');
        simArea.style.opacity = '1';
        simSavedLine.style.opacity = '1';
      });
    }
    simSvg.appendChild(simArea);
    simSvg.appendChild(simSavedLine);
    simSvg.appendChild(simInvestLine);

    const stepTick = Math.max(1, Math.floor(coords.length / 6));
    coords.forEach((pt, idx) => {
      const hitCol = svg('rect', {
        x: Math.max(padL, pt.x - plotW / coords.length / 2).toFixed(1),
        y: String(padT),
        width: Math.max(6, plotW / coords.length).toFixed(1),
        height: String(plotH),
        fill: 'transparent',
      });
      hitCol.style.cursor = 'crosshair';
      hitCol.addEventListener('mouseenter', (ev) => {
        const gain = Math.max(0, Math.round(pt.invested - pt.saved));
        showTooltip(
          h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: '2px', fontSize: '11.5px' } },
            h('strong', null, pt.month === 0 ? trText('Hoy (Base)', 'Today (Base)') : `${trText('Mes', 'Month')} ${pt.month}`),
            h('span', { style: { color: INK_CYAN } }, `${trText('Solo ahorrando', 'Saving only')}: ${fmt(pt.saved)}`),
            h('span', { style: { color: INK_EMERALD } }, `${trText('Invirtiendo', 'Investing')}: ${fmt(pt.invested)}`),
            h('span', { class: 'mono', style: { color: 'var(--ink-indigo, #A78BFA)' } }, `${trText('Rendimiento extra', 'Extra yield')}: +${fmt(gain)}`)
          ),
          ev.clientX,
          ev.clientY
        );
      });
      hitCol.addEventListener('mousemove', (ev) => moveTooltip(ev.clientX, ev.clientY));
      hitCol.addEventListener('mouseleave', () => hideTooltip());
      simSvg.appendChild(hitCol);

      const isNearLast = idx !== coords.length - 1 && coords.length - 1 - idx < Math.max(2, Math.ceil(stepTick * 0.65));
      if (idx === 0 || idx === coords.length - 1 || (idx % stepTick === 0 && !isNearLast)) {
        simSvg.appendChild(
          svg(
            'text',
            {
              x: pt.x.toFixed(1),
              y: String(H - 7),
              'text-anchor': idx === 0 ? 'start' : idx === coords.length - 1 ? 'end' : 'middle',
              fill: 'var(--text-muted)',
              'font-size': '10',
              'font-family': 'var(--font-mono)',
            },
            idx === 0 ? trText('Hoy', 'Today') : `M${pt.month}`
          )
        );
      }
    });

    clear(chartHost);
    chartHost.appendChild(simSvg);
  };

  const renderPresetsAndCurrency = () => {
    clear(presetRow);
    GOAL_SIM_PRESETS.forEach((p) => {
      const pLabel = isEn() && p.labelEn ? p.labelEn : p.label;
      presetRow.appendChild(
        h(
          'button',
          {
            type: 'button',
            class: `goal-sim-preset-btn${_goalSimState.presetId === p.id ? ' active' : ''}`,
            onClick: () => {
              _goalSimState.presetId = p.id;
              if (p.id !== 'custom') {
                _goalSimState.goalName = pLabel;
                _goalSimState.targetAmount = _goalSimState.currency === 'USD' ? p.targetUSD : p.targetARS;
                _goalSimState.monthlySave = _goalSimState.currency === 'USD' ? p.monthlyUSD : p.monthlyARS;
                inGoalName.value = _goalSimState.goalName;
                inTarget.value = String(_goalSimState.targetAmount);
                inMonthly.value = String(_goalSimState.monthlySave);
                sliderMonthly.value = String(_goalSimState.monthlySave);
              }
              renderPresetsAndCurrency();
              redrawSimulator();
            },
          },
          pLabel
        )
      );
    });

    clear(currencyWrap);
    ['ARS', 'USD'].forEach((cKey) => {
      currencyWrap.appendChild(
        h(
          'button',
          {
            type: 'button',
            class: `fin-bimonetary-pill${_goalSimState.currency === cKey ? ' active' : ''}`,
            onClick: () => {
              if (_goalSimState.currency === cKey) return;
              const rate = Math.max(1, safeNum(bimonCfg.usdRate, 1000));
              if (cKey === 'USD') {
                _goalSimState.targetAmount = Math.max(100, Math.round(_goalSimState.targetAmount / rate));
                _goalSimState.initialAmount = Math.round(_goalSimState.initialAmount / rate);
                _goalSimState.monthlySave = Math.max(10, Math.round(_goalSimState.monthlySave / rate));
                _goalSimState.annualRatePct = 8;
                sliderMonthly.max = '5000';
                sliderMonthly.step = '50';
              } else {
                _goalSimState.targetAmount = Math.max(10000, Math.round(_goalSimState.targetAmount * rate));
                _goalSimState.initialAmount = Math.round(_goalSimState.initialAmount * rate);
                _goalSimState.monthlySave = Math.max(1000, Math.round(_goalSimState.monthlySave * rate));
                _goalSimState.annualRatePct = 35;
                sliderMonthly.max = '1500000';
                sliderMonthly.step = '10000';
              }
              _goalSimState.currency = cKey;
              inTarget.value = String(_goalSimState.targetAmount);
              inInitial.value = String(_goalSimState.initialAmount);
              inMonthly.value = String(_goalSimState.monthlySave);
              sliderMonthly.value = String(Math.min(Number(sliderMonthly.max), _goalSimState.monthlySave));
              sliderRate.value = String(_goalSimState.annualRatePct);
              renderPresetsAndCurrency();
              redrawSimulator();
            },
          },
          cKey === 'USD' ? 'USD (US$)' : 'ARS ($)'
        )
      );
    });
  };

  inGoalName.addEventListener('input', () => {
    _goalSimState.goalName = inGoalName.value;
    _goalSimState.presetId = 'custom';
    renderPresetsAndCurrency();
    redrawSimulator();
  });
  inTarget.addEventListener('input', () => {
    const val = safeNum(inTarget.value, 0);
    if (val > 0) {
      _goalSimState.targetAmount = val;
      redrawSimulator();
    }
  });
  inInitial.addEventListener('input', () => {
    _goalSimState.initialAmount = Math.max(0, safeNum(inInitial.value, 0));
    redrawSimulator();
  });
  inMonthly.addEventListener('input', () => {
    const val = Math.max(0, safeNum(inMonthly.value, 0));
    _goalSimState.monthlySave = val;
    sliderMonthly.value = String(Math.min(Number(sliderMonthly.max), val));
    redrawSimulator();
  });
  sliderMonthly.addEventListener('input', () => {
    const val = Math.max(0, safeNum(sliderMonthly.value, 0));
    _goalSimState.monthlySave = val;
    inMonthly.value = String(val);
    redrawSimulator();
  });
  sliderRate.addEventListener('input', () => {
    _goalSimState.annualRatePct = Math.max(0, Math.min(100, safeNum(sliderRate.value, 0)));
    redrawSimulator();
  });

  renderPresetsAndCurrency();
  redrawSimulator();

  return h(
    'section',
    { class: 'visual-section-card goal-sim-card' },
    h(
      'div',
      { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' } },
      h(
        'div',
        null,
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' } },
          h('span', { style: { color: INK_EMERALD, display: 'inline-flex' } }, financeIconSvg('target', 15)),
          h('h2', { style: { fontSize: '15px', fontWeight: '700', color: 'var(--text-primary)' } }, trText('Simulador de Meta y Ahorro', 'Goal & Savings Simulator')),
          buildHelpQBtn({
            title: trText('¿Cómo usar el Simulador de Ahorro?', 'How to use the Savings Simulator'),
            subtitle: trText('Calcula cuándo llegas a tu meta', 'See when you reach your goal'),
            explanation: trText(
              'Muestra en cuántos meses alcanzas una meta (por ejemplo, juntar plata para un viaje o compra). Compara guardar la plata quieta vs ponerla a rendir (por ejemplo, en un fondo o plazo fijo).',
              'Shows how many months it takes to reach a target (like a trip or purchase), comparing keeping cash idle vs putting it in a yield account.'
            ),
            formula: trText('Prueba mover cuánto ahorras por mes para ver cuántos meses adelantas tu meta.', 'Try changing your monthly saving amount to see how many months faster you hit your goal.'),
            tooltip: trText('¿Cómo funciona el simulador?', 'How does the simulator work?'),
          })
        ),
        h('div', { class: 'sub-hint' }, trText('Compará tiempo a tu meta: ahorro vs inversión.', 'Compare time to goal: saving vs investing.'))
      ),
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
        currencyWrap,
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-primary btn-sm',
            onClick: async () => {
              const title = (_goalSimState.goalName || '').trim() || trText('Mi Meta de Ahorro', 'My Savings Goal');
              const rate = _goalSimState.currency === 'USD' ? Math.max(1, safeNum(bimonCfg.usdRate, 1000)) : 1;
              const targetCents = Math.min(99_999_999_99, Math.max(100, Math.round(_goalSimState.targetAmount * rate * 100)));
              const savedCents = Math.min(99_999_999_99, Math.max(0, Math.round(_goalSimState.initialAmount * rate * 100)));
              const existingGoals = Array.isArray(tr.savings_goals) ? tr.savings_goals : [];
              const subAccounts = getSubAccounts(tr);
              const accId = _selectedAccountFilter !== 'all' ? _selectedAccountFilter : subAccounts[0]?.id || 'Ahorro';
              try {
                await dispatchAction('treasury.config', {
                  savings_goals: [
                    ...existingGoals,
                    {
                      id: `goal-${Date.now().toString(36)}`,
                      title,
                      target_cents: targetCents,
                      saved_cents: savedCents,
                      account_id: accId,
                    },
                  ],
                });
                showToast(trText(`Meta "${title}" agregada a tus Metas de Ahorro.`, `Goal "${title}" added to your Savings Goals.`), 'success');
              } catch (err) {
                showToast(err.message, 'error');
              }
            },
          },
          financeIconSvg('target', 13),
          trText('Guardar como Meta', 'Save as Goal')
        )
      )
    ),
    presetRow,
    verdictBox,
    h(
      'div',
      { class: 'goal-sim-kpis' },
      h('div', { class: 'compound-kpi-pill' }, h('span', { class: 'sub-hint' }, trText('Solo ahorrando', 'Saving only')), kpiNoInvest),
      h('div', { class: 'compound-kpi-pill' }, h('span', { class: 'sub-hint' }, trText('Invirtiendo', 'Investing')), kpiInvest),
      h('div', { class: 'compound-kpi-pill' }, h('span', { class: 'sub-hint' }, trText('Extra por rendimiento', 'Extra yield')), kpiExtra)
    ),
    h(
      'div',
      { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '10px' } },
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Meta', 'Goal')), inGoalName),
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Objetivo total', 'Total target')), inTarget),
      h(
        'label',
        { class: 'inspector-field' },
        h(
          'div',
          { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' } },
          h('span', { class: 'inspector-label' }, trText('Base inicial', 'Initial base')),
          availableLocalUnits > 0
            ? h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-ghost btn-sm',
                  style: { padding: '0 6px', fontSize: '10.5px', height: '18px' },
                  onClick: () => {
                    const conv =
                      _goalSimState.currency === 'USD'
                        ? Math.round(availableLocalUnits / Math.max(1, safeNum(bimonCfg.usdRate, 1000)))
                        : availableLocalUnits;
                    _goalSimState.initialAmount = conv;
                    inInitial.value = String(conv);
                    redrawSimulator();
                  },
                },
                trText('Usar mi saldo', 'Use my balance')
              )
            : null
        ),
        inInitial
      ),
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Ahorro por mes', 'Monthly savings')), inMonthly)
    ),
    h(
      'div',
      { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' } },
      h(
        'label',
        { class: 'inspector-field' },
        h('div', { style: { display: 'flex', justifyContent: 'space-between' } }, h('span', { class: 'inspector-label' }, trText('Cuánto guardás por mes', 'Monthly deposit')), lblMonthly),
        sliderMonthly
      ),
      h(
        'label',
        { class: 'inspector-field' },
        h('div', { style: { display: 'flex', justifyContent: 'space-between' } }, h('span', { class: 'inspector-label' }, trText('Tasa anual si invertís', 'Annual yield rate')), lblRate),
        sliderRate
      )
    ),
    h(
      'div',
      { style: { display: 'flex', justifyContent: 'flex-end', gap: '14px', fontSize: '11.5px', color: 'var(--text-secondary)' } },
      h('span', { style: { color: INK_CYAN, fontWeight: '600' } }, `┈ ${trText('Solo ahorrando', 'Saving only')}`),
      h('span', { style: { color: INK_EMERALD, fontWeight: '600' } }, `● ${trText('Invirtiendo', 'Investing')}`)
    ),
    chartHost
  );
}

function isRealPlazoFijoInvestment(inv) {
  if (!inv || typeof inv !== 'object' || inv.deleted_at || inv.redeemed) return false;
  const kind = String(inv.mode || inv.asset_type || inv.type || '').trim().toLowerCase();
  if (kind !== 'plazo_fijo') return false;
  const principal = safeInt(inv.capital_cents ?? inv.principal_cents ?? inv.amount_cents ?? inv.invested_cents, 0);
  if (principal <= 0) return false;
  return /^\d{4}-\d{2}-\d{2}$/.test(String(inv.start_date || inv.maturity_date || ''));
}

function renderFinanceCalendarView({
  tr,
  allTx = [],
  scopedTx = [],
  subAccounts = [],
  recurring = [],
  installments = [],
  investments = [],
  defaultFormAcc = '',
  defaultExpCat = 'general',
  onRefresh = null,
} = {}) {
  const safeAllTx = Array.isArray(allTx) ? allTx : [];
  const safeScopedTx = Array.isArray(scopedTx) ? scopedTx : [];
  const safeSubAccounts = Array.isArray(subAccounts) ? subAccounts : [];
  const safeRecurring = Array.isArray(recurring) ? recurring : [];
  const safeInstallments = Array.isArray(installments) ? installments : [];
  const safeInvestments = Array.isArray(investments) ? investments : [];
  allTx = safeAllTx;
  scopedTx = safeScopedTx;
  subAccounts = safeSubAccounts;
  recurring = safeRecurring;
  installments = safeInstallments;
  investments = safeInvestments;
  const todayStr = todayIsoDate();
  if (!/^\d{4}-\d{2}$/.test(_finCalMonth)) _finCalMonth = todayStr.slice(0, 7);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(_finCalSelectedDate)) _finCalSelectedDate = todayStr;

  const [calYear, calMonth] = _finCalMonth.split('-').map((n) => Number(n));
  const daysInMonth = new Date(calYear, calMonth, 0).getDate();
  const firstDow = (new Date(calYear, calMonth - 1, 1).getDay() + 6) % 7; // 0 = Lun .. 6 = Dom
  const prevYm = buildMonthOffsetYm(_finCalMonth, -1);
  const nextYm = buildMonthOffsetYm(_finCalMonth, 1);
  const [prevY, prevM] = prevYm.split('-').map((n) => Number(n));
  const prevDaysInMonth = new Date(prevY, prevM, 0).getDate();
  const totalGridCells = firstDow + daysInMonth > 35 ? 42 : 35;

  const shiftCalMonth = (targetYm) => {
    _finCalMonth = targetYm;
    if (targetYm === todayStr.slice(0, 7)) {
      _finCalSelectedDate = todayStr;
    } else if (!_finCalSelectedDate.startsWith(targetYm)) {
      _finCalSelectedDate = `${targetYm}-01`;
    }
    if (typeof onRefresh === 'function') onRefresh();
  };

  // Indexar eventos por fecha YYYY-MM-DD para los meses visibles (prev, actual, next)
  const dayDataMap = new Map();
  const ensureDayBucket = (dateStr) => {
    if (!dayDataMap.has(dateStr)) {
      dayDataMap.set(dateStr, {
        txs: [],
        incCents: 0,
        expCents: 0,
        recEvents: [],
        instEvents: [],
        oblEvents: [],
        maturities: [],
      });
    }
    return dayDataMap.get(dateStr);
  };

  for (const tx of scopedTx) {
    const d = String(tx.date || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
    const ym = d.slice(0, 7);
    if (ym !== _finCalMonth && ym !== prevYm && ym !== nextYm) continue;
    const bucket = ensureDayBucket(d);
    bucket.txs.push(tx);
    if (tx.kind === 'income') bucket.incCents += safeInt(tx.amount_cents, 0);
    else if (tx.kind === 'expense') bucket.expCents += safeInt(tx.amount_cents, 0);
  }

  const scopedCalendarObls = filterBySelectedAccount(
    (Array.isArray(tr.obligations) ? tr.obligations : []).filter((o) => !o.deleted_at),
    _selectedAccountFilter
  );

  for (const ym of [prevYm, _finCalMonth, nextYm]) {
    for (const r of recurring) {
      const skippedSet = new Set(Array.isArray(r.skipped_dates) ? r.skipped_dates : []);
      const occDates = listRecurringDatesForYm(r, ym);
      for (const dateStr of occDates) {
        if (skippedSet.has(dateStr)) continue;
        const resolvedDay = safeInt(dateStr.slice(8, 10), 1);
        ensureDayBucket(dateStr).recEvents.push({
          title: r.title || 'Fijo',
          kind: r.kind || 'expense',
          amount_cents: safeInt(r.amount_cents, 0),
          account_id: r.account_id || '',
          category: r.category || 'general',
          day: resolvedDay,
          scheduleLabel: formatRecurringScheduleLabel(r),
        });
      }
    }

    for (const obl of scopedCalendarObls) {
      if (!isObligationActiveForYm(obl, ym)) continue;
      const exactDue = /^\d{4}-\d{2}-\d{2}$/.test(obl.due_date || '') && String(obl.due_date).startsWith(ym)
        ? String(obl.due_date)
        : '';
      const resolvedDay = exactDue ? safeInt(exactDue.slice(8, 10), 10) : clampDayForYm(ym, obl.due_day ?? 10);
      const dateStr = exactDue || isoDateForYmDay(ym, resolvedDay);
      const dueRef = resolveObligationDueState(obl, new Date(`${ym}-15T12:00:00`));
      const isPaidThisYm =
        (String(obl.paid_ym || '') === ym) ||
        (ym === todayStr.slice(0, 7) && obl.status === 'paid' && !obl.paid_ym) ||
        dueRef.isPaid && ym === todayStr.slice(0, 7);
      ensureDayBucket(dateStr).oblEvents.push({
        id: obl.id,
        title: obl.name || trText('Servicio / Impuesto', 'Bill / Tax'),
        amount_cents: Math.max(0, safeInt(obl.amount_cents, 0)),
        account_id: obl.account_id || '',
        category: obl.category || 'servicio',
        include_in_fixed: obl.include_in_fixed !== false,
        fxBadge: formatFxPaymentBadge(obl),
        isPaid: isPaidThisYm,
        dueDate: dateStr,
        day: resolvedDay,
      });
    }

    for (const inst of installments) {
      const totalC = Math.max(1, safeInt(inst.total_cuotas, 1));
      const paidC = Math.max(0, Math.min(totalC, safeInt(inst.paid_cuotas, 0)));
      const startYm = /^\d{4}-\d{2}$/.test(inst.start_ym || '') ? inst.start_ym : todayStr.slice(0, 7);
      const mDiff = diffMonthsYm(startYm, ym);
      if (mDiff < 0 || mDiff >= totalC) continue;
      const cuotaNum = mDiff + 1;
      const clampedDay = clampDayForYm(ym, inst.day_of_month ?? 10);
      const dateStr = isoDateForYmDay(ym, clampedDay);
      const ratePct = safeNum(inst.interest_rate_pct, 0);
      const isInterestFree = inst.interest_free !== false && ratePct <= 0;
      ensureDayBucket(dateStr).instEvents.push({
        id: inst.id,
        title: inst.title || 'Cuota',
        cuotaNum,
        totalC,
        isPaid: cuotaNum <= paidC,
        amount_cents: safeInt(inst.cuota_cents, 0),
        account_id: inst.account_id || '',
        interest_free: isInterestFree,
        interest_rate_pct: ratePct,
        day: clampedDay,
      });
    }
  }

  for (const inv of investments) {
    if (!isRealPlazoFijoInvestment(inv)) continue;
    const termDays = Math.max(1, safeInt(inv.term_days ?? inv.days, 30));
    const matDate = /^\d{4}-\d{2}-\d{2}$/.test(String(inv.maturity_date || ''))
      ? String(inv.maturity_date)
      : addDaysIso(inv.start_date, termDays);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(matDate)) continue;
    ensureDayBucket(matDate).maturities.push({
      title: inv.title || inv.name || 'Plazo Fijo',
      amount_cents: computeInvestmentCurrentValueCents(inv),
      matDate,
      account_id: inv.account_id || '',
    });
  }

  // Totales del mes actual
  let monthIncCents = 0;
  let monthExpCents = 0;
  let monthDueCount = 0;
  let monthDueCents = 0;
  for (let d = 1; d <= daysInMonth; d += 1) {
    const b = dayDataMap.get(isoDateForYmDay(_finCalMonth, d));
    if (!b) continue;
    monthIncCents += b.incCents;
    monthExpCents += b.expCents;
    for (const r of b.recEvents) {
      monthDueCount += 1;
      if (r.kind !== 'income') monthDueCents += r.amount_cents;
    }
    for (const oblEv of b.oblEvents) {
      if (!oblEv.isPaid) {
        monthDueCount += 1;
        monthDueCents += oblEv.amount_cents;
      }
    }
    for (const instEv of b.instEvents) {
      if (!instEv.isPaid) {
        monthDueCount += 1;
        monthDueCents += instEv.amount_cents;
      }
    }
    monthDueCount += b.maturities.length;
  }

  // Header del calendario con selector < Mes > y KPIs breves
  const calHeader = h(
    'div',
    {
      style: {
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: '12px',
        flexWrap: 'wrap',
        marginBottom: '12px',
      },
    },
    h(
      'div',
      { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
      h('span', { style: { color: INK_CYAN, display: 'inline-flex' } }, financeIconSvg('calendar', 16)),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-ghost btn-sm',
          title: trText('Mes anterior', 'Previous month'),
          onClick: () => shiftCalMonth(prevYm),
        },
        financeIconSvg('chevron-left', 14)
      ),
      h(
        'h2',
        {
          style: {
            margin: '0',
            minWidth: '158px',
            textAlign: 'center',
            fontSize: '16px',
            fontWeight: '800',
            color: 'var(--text-primary)',
          },
        },
        monthLabelEs(_finCalMonth)
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-ghost btn-sm',
          title: trText('Mes siguiente', 'Next month'),
          onClick: () => shiftCalMonth(nextYm),
        },
        financeIconSvg('chevron-right', 14)
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-sm',
          onClick: () => {
            _finCalMonth = todayStr.slice(0, 7);
            _finCalSelectedDate = todayStr;
            if (typeof onRefresh === 'function') onRefresh();
          },
        },
        trText('Hoy', 'Today')
      ),
      buildHelpQBtn({
        title: trText('¿Qué ves en el Calendario Financiero?', 'What is on the Financial Calendar?'),
        subtitle: trText('Tus cobros, gastos y vencimientos por día', 'Your daily income, spending & due dates'),
        explanation: trText(
          'Te muestra en un calendario qué días cobraste, en qué días gastaste más y qué vencimientos se acercan (luz, alquiler, cuotas o plazo fijo). Haz clic en cualquier día para ver el detalle o anotar un movimiento directo en esa fecha.',
          'Shows on a calendar which days you received income, when you spent the most, and upcoming bills or installments. Click any day to see details or log an entry on that date.'
        ),
        formula: trText(
          'Guía rápida: Verde = entró más plata de la que salió · Rojo = día de gastos · Naranja/Violeta = cuotas o boletas por vencer.',
          'Quick guide: Green = net money in · Red = net spending · Amber/Purple = upcoming bills or installments.'
        ),
        tooltip: trText('¿Cómo leer el Calendario Financiero?', 'How to read the Financial Calendar?'),
      })
    ),
    h(
      'div',
      { style: { display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap', fontSize: '12px' } },
      h('span', { class: 'mono', style: { color: INK_EMERALD, fontWeight: '700' } }, `+${formatMoney(monthIncCents)}`),
      h('span', { class: 'mono', style: { color: INK_DANGER, fontWeight: '700' } }, `-${formatMoney(monthExpCents)}`),
      h(
        'span',
        { class: 'tag mono' },
        `${monthDueCount} ${trText('venc.', 'due')} · ${formatMoney(monthDueCents)}`
      )
    )
  );

  // Grilla mensual de 7 columnas (Lun - Dom)
  const weekdays = isEn() ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] : ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
  const gridChildren = weekdays.map((w) => h('div', { class: 'cal-weekday-head' }, w));

  for (let i = 0; i < totalGridCells; i += 1) {
    let cellYm = _finCalMonth;
    let cellDay = 1;
    let isOtherMonth = false;
    if (i < firstDow) {
      cellYm = prevYm;
      cellDay = prevDaysInMonth - firstDow + i + 1;
      isOtherMonth = true;
    } else if (i >= firstDow + daysInMonth) {
      cellYm = nextYm;
      cellDay = i - (firstDow + daysInMonth) + 1;
      isOtherMonth = true;
    } else {
      cellDay = i - firstDow + 1;
    }
    const cellDate = isoDateForYmDay(cellYm, cellDay);
    const b = dayDataMap.get(cellDate);

    const chips = [];
    if (b) {
      if (b.incCents > 0) {
        chips.push(
          h('span', { class: 'cal-event-chip income mono' }, `+${formatCompactAxis(b.incCents)}`)
        );
      }
      if (b.expCents > 0) {
        chips.push(
          h('span', { class: 'cal-event-chip expense mono' }, `-${formatCompactAxis(b.expCents)}`)
        );
      }
      for (const r of b.recEvents) {
        chips.push(
          h(
            'span',
            { class: `cal-event-chip ${r.kind === 'income' ? 'income' : 'recurring'}` },
            `${r.kind === 'income' ? '+' : '↻'} ${r.title}`
          )
        );
      }
      for (const oblEv of b.oblEvents || []) {
        chips.push(
          h(
            'span',
            { class: `cal-event-chip ${oblEv.isPaid ? 'paid' : 'obligation'}` },
            `${oblEv.isPaid ? '✓' : '🧾'} ${oblEv.title}`
          )
        );
      }
      for (const instEv of b.instEvents) {
        chips.push(
          h(
            'span',
            {
              class: `cal-event-chip ${instEv.isPaid ? 'paid' : instEv.interest_free ? 'installment-free' : 'installment-int'}`,
            },
            `${instEv.title} (${instEv.cuotaNum}/${instEv.totalC})`
          )
        );
      }
      for (const mat of b.maturities) {
        chips.push(h('span', { class: 'cal-event-chip maturity' }, `${trText('Vence', 'Due')} ${mat.title}`));
      }
    }

    const visibleChips = chips.slice(0, 3);
    if (chips.length > 3) {
      visibleChips.push(h('span', { class: 'cal-event-chip more mono' }, `+${chips.length - 3}`));
    }

    const cellCls = ['cal-day-cell'];
    if (isOtherMonth) cellCls.push('is-other-month');
    if (cellDate === todayStr) cellCls.push('is-today');
    if (cellDate === _finCalSelectedDate) cellCls.push('is-selected');
    if (b) {
      const hasActivity =
        b.incCents > 0 ||
        b.expCents > 0 ||
        b.recEvents.length > 0 ||
        (b.oblEvents && b.oblEvents.length > 0) ||
        b.instEvents.length > 0 ||
        b.maturities.length > 0;
      if (hasActivity) {
        const recInc = b.recEvents
          .filter((r) => r.kind === 'income')
          .reduce((s, r) => s + safeInt(r.amount_cents, 0), 0);
        const recExp = b.recEvents
          .filter((r) => r.kind !== 'income')
          .reduce((s, r) => s + safeInt(r.amount_cents, 0), 0);
        const oblExp = (b.oblEvents || [])
          .filter((o) => !o.isPaid)
          .reduce((s, o) => s + safeInt(o.amount_cents, 0), 0);
        const instExp = b.instEvents
          .filter((x) => !x.isPaid)
          .reduce((s, x) => s + safeInt(x.cuota_cents ?? x.amount_cents, 0), 0);
        const matInc = b.maturities.reduce((s, m) => s + safeInt(m.principal_cents ?? m.amount_cents, 0), 0);
        const totalDayInc = b.incCents + recInc + matInc;
        const totalDayExp = b.expCents + recExp + oblExp + instExp;

        if (totalDayInc > 0 && (totalDayExp === 0 || totalDayInc > totalDayExp * 1.15)) {
          cellCls.push('is-day-positive');
        } else if (totalDayExp > 0 && (totalDayInc === 0 || totalDayExp > totalDayInc * 1.15)) {
          cellCls.push('is-day-negative');
        } else {
          cellCls.push('is-day-neutral-active');
        }
      }
    }

    gridChildren.push(
      h(
        'button',
        {
          type: 'button',
          class: cellCls.join(' '),
          'data-cal-date': cellDate,
          onClick: () => {
            _finCalSelectedDate = cellDate;
            if (isOtherMonth) _finCalMonth = cellYm;
            if (typeof onRefresh === 'function') onRefresh();
          },
        },
        h('span', { class: 'cal-day-num mono' }, String(cellDay)),
        h('div', { class: 'cal-day-events' }, ...visibleChips)
      )
    );
  }

  const monthGridWrap = h(
    'section',
    { class: 'visual-section-card' },
    calHeader,
    h('div', { class: 'cal-month-grid' }, ...gridChildren)
  );

  // Panel de detalle del día seleccionado
  const selBucket = dayDataMap.get(_finCalSelectedDate) || {
    txs: [],
    incCents: 0,
    expCents: 0,
    recEvents: [],
    instEvents: [],
    oblEvents: [],
    maturities: [],
  };
  const selNet = selBucket.incCents - selBucket.expCents;

  const detailItems = [];
  for (const r of selBucket.recEvents) {
    detailItems.push(
      h(
        'div',
        {
          class: 'cal-detail-item',
          style: {
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '8px',
            padding: '7px 9px',
            borderRadius: '8px',
            border: '1px solid var(--border-subtle)',
            background: 'var(--bg-surface)',
          },
        },
        h(
          'div',
          { style: { minWidth: '0' } },
          h('div', { style: { fontSize: '12.5px', fontWeight: '700', color: 'var(--text-primary)' } }, r.title),
          h('div', { class: 'sub-hint' }, `${r.kind === 'income' ? trText('Ingreso fijo', 'Fixed income') : trText('Vencimiento fijo', 'Fixed bill')} · ${r.scheduleLabel || ''}`)
        ),
        h(
          'span',
          {
            class: 'mono',
            style: { fontSize: '12.5px', fontWeight: '700', color: r.kind === 'income' ? INK_EMERALD : INK_DANGER },
          },
          `${r.kind === 'income' ? '+' : '-'}${formatMoney(r.amount_cents)}`
        )
      )
    );
  }

  for (const oblEv of selBucket.oblEvents || []) {
    detailItems.push(
      h(
        'div',
        {
          class: 'cal-detail-item',
          style: {
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '8px',
            padding: '7px 9px',
            borderRadius: '8px',
            border: '1px solid var(--border-subtle)',
            background: 'var(--bg-surface)',
          },
        },
        h(
          'div',
          { style: { minWidth: '0', flex: '1' } },
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
            h('strong', { style: { fontSize: '12.5px', color: 'var(--text-primary)' } }, oblEv.title),
            oblEv.fxBadge ? h('span', { class: 'tag green mono', style: { fontSize: '10px' } }, oblEv.fxBadge) : null,
            h(
              'span',
              { class: `tag ${oblEv.isPaid ? 'green' : 'amber'}`, style: { fontSize: '10px' } },
              oblEv.isPaid ? trText('Pagado (descontado)', 'Paid (logged)') : trText('Por vencer', 'Pending bill')
            )
          ),
          h('div', { class: 'sub-hint' }, `${trText('Impuestos y Servicios', 'Taxes & Bills')} · ${oblEv.account_id || trText('Banco', 'Bank')}`)
        ),
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '6px', flexShrink: '0' } },
          h(
            'span',
            { class: 'mono', style: { fontSize: '12.5px', fontWeight: '700', color: oblEv.isPaid ? INK_EMERALD : INK_AMBER } },
            `-${formatMoney(oblEv.amount_cents)}`
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost btn-sm',
              style: { padding: '3px 8px', fontSize: '11px' },
              onClick: async () => {
                try {
                  await dispatchAction('treasury.obligation.toggle', { id: oblEv.id, status: oblEv.isPaid ? 'pending' : 'paid' });
                  showToast(
                    oblEv.isPaid
                      ? trText(`${oblEv.title}: marcado pendiente.`, `${oblEv.title}: marked pending.`)
                      : trText(`${oblEv.title}: pagado y descontado del mes.`, `${oblEv.title}: paid and deducted from month.`),
                    'success',
                    1800
                  );
                } catch (err) {
                  showToast(err.message, 'error');
                }
              },
            },
            oblEv.isPaid ? trText('Deshacer', 'Undo') : trText('Pagar', 'Pay')
          )
        )
      )
    );
  }

  for (const instEv of selBucket.instEvents) {
    detailItems.push(
      h(
        'div',
        {
          class: 'cal-detail-item',
          style: {
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '8px',
            padding: '7px 9px',
            borderRadius: '8px',
            border: '1px solid var(--border-subtle)',
            background: 'var(--bg-surface)',
          },
        },
        h(
          'div',
          { style: { minWidth: '0', display: 'flex', flexDirection: 'column', gap: '3px' } },
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
            h('strong', { style: { fontSize: '12.5px', color: 'var(--text-primary)' } }, instEv.title),
            h(
              'span',
              { class: instEv.interest_free ? 'inst-badge-free' : 'inst-badge-interest' },
              instEv.interest_free ? trText('Sin interés', '0% interest') : `+${safeNum(instEv.interest_rate_pct, 0).toFixed(1)}%`
            )
          ),
          h(
            'div',
            { class: 'sub-hint mono' },
            `${trText('Cuota', 'Installment')} ${instEv.cuotaNum}/${instEv.totalC} · ${instEv.isPaid ? trText('Pagada', 'Paid') : trText('Pendiente', 'Pending')}`
          )
        ),
        h(
          'span',
          { class: 'mono', style: { fontSize: '12.5px', fontWeight: '700', color: INK_AMBER } },
          formatMoney(instEv.amount_cents)
        )
      )
    );
  }

  for (const mat of selBucket.maturities) {
    detailItems.push(
      h(
        'div',
        {
          class: 'cal-detail-item',
          style: {
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '8px',
            padding: '7px 9px',
            borderRadius: '8px',
            border: '1px solid var(--border-subtle)',
            background: 'var(--bg-surface)',
          },
        },
        h(
          'div',
          { style: { minWidth: '0' } },
          h('div', { style: { fontSize: '12.5px', fontWeight: '700', color: 'var(--text-primary)' } }, mat.title),
          h('div', { class: 'sub-hint' }, trText('Vencimiento Plazo Fijo', 'Term Deposit Maturity'))
        ),
        h(
          'span',
          { class: 'mono', style: { fontSize: '12.5px', fontWeight: '700', color: INK_CYAN } },
          formatMoney(mat.amount_cents)
        )
      )
    );
  }

  for (const tx of selBucket.txs) {
    const catDisp = resolveTxCategoryDisplay(tx, tr);
    const isInc = tx.kind === 'income';
    detailItems.push(
      h(
        'button',
        {
          type: 'button',
          class: 'cal-detail-item',
          style: {
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '8px',
            padding: '7px 9px',
            borderRadius: '8px',
            border: '1px solid var(--border-subtle)',
            background: 'var(--bg-surface)',
            width: '100%',
            textAlign: 'left',
            cursor: 'pointer',
          },
          onClick: () => openEditTxModal(tx),
        },
        h(
          'div',
          { style: { minWidth: '0', flex: '1' } },
          h(
            'div',
            {
              style: {
                fontSize: '12.5px',
                fontWeight: '600',
                color: 'var(--text-primary)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              },
            },
            tx.concept || catDisp.label
          ),
          h('div', { class: 'sub-hint' }, catDisp.label)
        ),
        h(
          'span',
          {
            class: 'mono',
            style: {
              fontSize: '12.5px',
              fontWeight: '700',
              color: isInc ? INK_EMERALD : tx.kind === 'expense' ? INK_DANGER : INK_CYAN,
            },
          },
          `${isInc ? '+' : tx.kind === 'expense' ? '-' : ''}${formatMoney(tx.amount_cents)}`
        )
      )
    );
  }

  const detailPanel = h(
    'section',
    { class: 'visual-section-card cal-detail-panel' },
    h(
      'div',
      { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
      h(
        'div',
        null,
        h('h3', { style: { margin: '0', fontSize: '14.5px', fontWeight: '800', color: 'var(--text-primary)' } }, _finCalSelectedDate),
        h(
          'div',
          { class: 'sub-hint mono' },
          `+${formatMoney(selBucket.incCents)} · -${formatMoney(selBucket.expCents)} · ${trText('Neto', 'Net')} ${selNet >= 0 ? '+' : ''}${formatMoney(selNet)}`
        )
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-primary btn-sm',
          onClick: () =>
            openEditTxModal(null, {
              kind: 'expense',
              account: defaultFormAcc,
              category: defaultExpCat,
              date: _finCalSelectedDate,
            }),
        },
        financeIconSvg('plus', 13),
        trText('Anotar día', 'Log on day')
      )
    ),
    detailItems.length > 0
      ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '10px' } }, ...detailItems)
      : h('div', { class: 'sub-hint', style: { marginTop: '10px' } }, trText('Sin movimientos ni vencimientos en esta fecha.', 'No transactions or due dates on this date.'))
  );

  // Lista de próximos vencimientos (próximos 30 días desde hoy)
  const upcomingEvents = [];
  const horizonEnd = addDaysIso(todayStr, 30);
  const scanMonths = Array.from(new Set([todayStr.slice(0, 7), horizonEnd.slice(0, 7)]));
  for (const ym of scanMonths) {
    for (const r of recurring) {
      const skippedSet = new Set(Array.isArray(r.skipped_dates) ? r.skipped_dates : []);
      const occDates = listRecurringDatesForYm(r, ym);
      for (const dStr of occDates) {
        if (skippedSet.has(dStr)) continue;
        if (dStr >= todayStr && dStr <= horizonEnd) {
          upcomingEvents.push({
            date: dStr,
            kind: r.kind || 'expense',
            title: r.title || 'Fijo',
            badge: r.kind === 'income' ? trText('Cobro', 'Income') : formatRecurringScheduleLabel(r),
            badgeClass: r.kind === 'income' ? 'tag green' : 'tag',
            amount_cents: safeInt(r.amount_cents, 0),
            color: r.kind === 'income' ? INK_EMERALD : INK_DANGER,
          });
        }
      }
    }
    for (const obl of scopedCalendarObls) {
      if (!isObligationActiveForYm(obl, ym)) continue;
      const dueRef = resolveObligationDueState(obl, new Date(`${ym}-15T12:00:00`));
      const isPaidThisYm =
        String(obl.paid_ym || '') === ym ||
        (ym === todayStr.slice(0, 7) && obl.status === 'paid' && !obl.paid_ym) ||
        (dueRef.isPaid && ym === todayStr.slice(0, 7));
      if (isPaidThisYm) continue;
      const exactDue = /^\d{4}-\d{2}-\d{2}$/.test(obl.due_date || '') && String(obl.due_date).startsWith(ym)
        ? String(obl.due_date)
        : '';
      const dStr = exactDue || isoDateForYmDay(ym, clampDayForYm(ym, obl.due_day ?? 10));
      if (dStr >= todayStr && dStr <= horizonEnd) {
        upcomingEvents.push({
          date: dStr,
          kind: 'obligation',
          title: obl.name || trText('Servicio / Impuesto', 'Bill / Tax'),
          badge: trText('Imp./Serv.', 'Tax/Bill'),
          badgeClass: 'tag amber',
          amount_cents: Math.max(0, safeInt(obl.amount_cents, 0)),
          color: INK_AMBER,
        });
      }
    }
    for (const inst of installments) {
      const totalC = Math.max(1, safeInt(inst.total_cuotas, 1));
      const paidC = Math.max(0, Math.min(totalC, safeInt(inst.paid_cuotas, 0)));
      const startYm = /^\d{4}-\d{2}$/.test(inst.start_ym || '') ? inst.start_ym : todayStr.slice(0, 7);
      const mDiff = diffMonthsYm(startYm, ym);
      if (mDiff < 0 || mDiff >= totalC) continue;
      const cuotaNum = mDiff + 1;
      if (cuotaNum <= paidC) continue;
      const clampedDay = clampDayForYm(ym, inst.day_of_month ?? 10);
      const dStr = isoDateForYmDay(ym, clampedDay);
      if (dStr >= todayStr && dStr <= horizonEnd) {
        const ratePct = safeNum(inst.interest_rate_pct, 0);
        const isFree = inst.interest_free !== false && ratePct <= 0;
        upcomingEvents.push({
          date: dStr,
          kind: 'installment',
          title: `${inst.title || trText('Cuota', 'Installment')} (${cuotaNum}/${totalC})`,
          badge: isFree ? trText('Sin interés', '0% interest') : `+${ratePct.toFixed(1)}%`,
          badgeClass: isFree ? 'inst-badge-free' : 'inst-badge-interest',
          amount_cents: safeInt(inst.cuota_cents, 0),
          color: INK_AMBER,
        });
      }
    }
  }
  for (const inv of investments) {
    if (!isRealPlazoFijoInvestment(inv)) continue;
    const termDays = Math.max(1, safeInt(inv.term_days ?? inv.days, 30));
    const matDate = /^\d{4}-\d{2}-\d{2}$/.test(String(inv.maturity_date || ''))
      ? String(inv.maturity_date)
      : addDaysIso(inv.start_date, termDays);
    if (matDate >= todayStr && matDate <= horizonEnd) {
      upcomingEvents.push({
        date: matDate,
        title: inv.title || inv.name || trText('Plazo Fijo', 'Term Deposit'),
        badge: trText('Plazo Fijo', 'Term Deposit'),
        badgeClass: 'tag cyan',
        amount_cents: computeInvestmentCurrentValueCents(inv),
        color: INK_CYAN,
      });
    }
  }
  upcomingEvents.sort((a, b) => a.date.localeCompare(b.date));

  const upcomingCard = h(
    'section',
    { class: 'visual-section-card cal-upcoming-list' },
    h(
      'div',
      { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' } },
      h('h3', { style: { margin: '0', fontSize: '14.5px', fontWeight: '800', color: 'var(--text-primary)' } }, trText('Próximos vencimientos (30 días)', 'Upcoming due dates (30 days)')),
      h('span', { class: 'tag mono' }, `${upcomingEvents.length}`)
    ),
    upcomingEvents.length > 0
      ? h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
          ...upcomingEvents.slice(0, 12).map((ev) =>
            h(
              'button',
              {
                type: 'button',
                style: {
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '6px 9px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-subtle)',
                  background: 'var(--bg-surface)',
                  cursor: 'pointer',
                  width: '100%',
                  textAlign: 'left',
                },
                onClick: () => {
                  _finCalSelectedDate = ev.date;
                  _finCalMonth = ev.date.slice(0, 7);
                  if (typeof onRefresh === 'function') onRefresh();
                },
              },
              h(
                'div',
                { style: { minWidth: '0', flex: '1', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
                h('span', { class: 'mono', style: { fontSize: '11.5px', color: 'var(--text-muted)', flexShrink: '0' } }, ev.date.slice(5)),
                h('span', { style: { fontSize: '12.5px', fontWeight: '600', color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '100%' } }, ev.title),
                h('span', { class: ev.badgeClass, style: { flexShrink: '0' } }, ev.badge)
              ),
              h('span', { class: 'mono', style: { fontSize: '12.5px', fontWeight: '700', color: ev.color, flexShrink: '0', whiteSpace: 'nowrap' } }, formatMoney(ev.amount_cents))
            )
          )
        )
      : h('div', { class: 'sub-hint' }, trText('Sin vencimientos programados en los próximos 30 días.', 'No scheduled due dates in the next 30 days.'))
  );

  const upcomingExpEvents = upcomingEvents.filter((e) => e.kind !== 'income' && e.badge !== 'Cobro' && e.badge !== 'Income');
  const upcomingTotalCents = upcomingExpEvents.reduce((s, e) => s + safeInt(e.amount_cents, 0), 0);
  const upcomingIncCents = upcomingEvents
    .filter((e) => e.kind === 'income' || e.badge === 'Cobro' || e.badge === 'Income')
    .reduce((s, e) => s + safeInt(e.amount_cents, 0), 0);
  const nowRefCal = new Date();
  const activeObligations = scopedCalendarObls.filter((o) => isObligationActiveForYm(o, _finCalMonth));
  const pendingOblCount = activeObligations.filter((o) => !resolveObligationDueState(o, nowRefCal).isPaid).length;
  const calExplainStrip = renderFinanceExplainStrip(
    trText('Resumen explicativo del Calendario', 'Calendar Breakdown Summary'),
    trText('Tocá cualquier indicador para ver el detalle de vencimientos y cobros cercanos.', 'Click any indicator to inspect upcoming bills and receipts.'),
    [
      {
        icon: 'calendar',
        tone: upcomingTotalCents > 0 ? 'is-warning' : 'is-positive',
        title: trText('Pagos en próximos 30 días', 'Payments in next 30 days'),
        kpi: formatMoney(upcomingTotalCents),
        pct: Math.max(8, Math.min(100, upcomingExpEvents.length * 14)),
        meta: `${upcomingExpEvents.length} ${trText('vencimientos próximos', 'upcoming due dates')}`,
        explain: trText('Suma fijos, cuotas y vencimientos proyectados dentro de los siguientes 30 días.', 'Sums fixed bills, installments, and maturities projected within the next 30 days.'),
        explanation: trText(
          `Entre hoy y los próximos 30 días tenés ${upcomingExpEvents.length} compromisos programados por un total de ${formatMoney(upcomingTotalCents)}.`,
          `Between today and the next 30 days you have ${upcomingExpEvents.length} scheduled commitments totaling ${formatMoney(upcomingTotalCents)}.`
        ),
        formula: trText('Incluye: Gastos fijos recurrentes + boletas de servicios + cuotas por vencer + plazo fijo', 'Includes: Recurring expenses + utility/tax bills + upcoming installments + term deposit maturities'),
        items: upcomingExpEvents.slice(0, 7).map((ev, i) => ({
          label: `${ev.date.slice(5)} · ${ev.title}`,
          amountCents: ev.amount_cents,
          color: ['#FBBF24', '#F87171', '#38BDF8', '#A78BFA'][i % 4],
          pct: upcomingTotalCents > 0 ? Math.round((ev.amount_cents / upcomingTotalCents) * 100) : 0,
        })),
      },
      {
        icon: 'arrow-up',
        tone: upcomingIncCents > 0 ? 'is-positive' : 'is-info',
        title: trText('Ingresos programados (30d)', 'Scheduled income (30d)'),
        kpi: formatMoney(upcomingIncCents),
        pct: upcomingIncCents + upcomingTotalCents > 0 ? Math.round((upcomingIncCents / (upcomingIncCents + upcomingTotalCents)) * 100) : 25,
        meta: upcomingIncCents > 0 ? trText('Cobros fijos / acreditaciones futuras', 'Fixed income / upcoming credits') : trText('Sin cobros fijos programados', 'No scheduled fixed income'),
        explain: trText('Anticipa cuánta liquidez ingresará para cubrir los próximos pagos.', 'Anticipates how much liquidity will enter to cover upcoming payments.'),
        explanation: trText(
          `Se esperan ${formatMoney(upcomingIncCents)} en ingresos fijos dentro de los próximos 30 días. Saldo neto proyectado del calendario: ${formatMoney(upcomingIncCents - upcomingTotalCents)}.`,
          `${formatMoney(upcomingIncCents)} in fixed income is expected within the next 30 days. Projected calendar net balance: ${formatMoney(upcomingIncCents - upcomingTotalCents)}.`
        ),
        formula: trText('Saldo neto del período = Ingresos programados − Pagos programados', 'Period net balance = Scheduled income − Scheduled payments'),
      },
      {
        icon: 'receipt',
        tone: pendingOblCount > 0 ? 'is-warning' : 'is-positive',
        title: trText('Boletas y servicios activos', 'Active bills & utilities'),
        kpi: `${activeObligations.length} · ${pendingOblCount} ${trText('pend.', 'due')}`,
        pct: activeObligations.length > 0 ? Math.round(((activeObligations.length - pendingOblCount) / activeObligations.length) * 100) : 100,
        meta: pendingOblCount > 0 ? trText(`${pendingOblCount} boleta(s) pendientes en Impuestos y Servicios`, `${pendingOblCount} bill(s) pending in Taxes & Utilities`) : trText('Todas las boletas del mes al día', 'All monthly bills up to date'),
        explain: trText('Estado de luz, internet, alquiler e impuestos vinculados al calendario mensual.', 'Status of electricity, internet, rent, and taxes linked to the monthly calendar.'),
        explanation: trText(
          `Tenés ${pendingOblCount} obligaciones pendientes sobre ${activeObligations.length} configuradas en el apartado Impuestos y Servicios.`,
          `You have ${pendingOblCount} pending obligations out of ${activeObligations.length} configured under Taxes & Utilities.`
        ),
        formula: trText('Podés marcar cada boleta como Pagada en 1 clic desde Impuestos y Servicios o desde el día del calendario', 'You can mark each bill as Paid in 1 click from Taxes & Utilities or directly inside the calendar day'),
      },
    ]
  );

  const calRightColItems = organizeFoldableFinanceBlocks(
    [
      { id: 'cal_detail', fullWidth: true, icon: 'calendar', color: '#38BDF8', title: trText('Detalle del día', 'Day detail'), kpi: _finCalSelectedDate.slice(5), node: detailPanel },
      { id: 'cal_upcoming', fullWidth: true, icon: 'clock', color: '#FBBF24', title: trText('Próximos 30 días', 'Next 30 days'), kpi: `${upcomingEvents.length}`, node: upcomingCard },
    ],
    onRefresh,
    { layout: 'stack' }
  );
  const calTopBlocks = organizeFoldableFinanceBlocks(
    [
      { id: 'cal_explain', icon: 'activity', color: '#34D399', title: trText('Resumen Calendario', 'Calendar Summary'), kpi: `${upcomingExpEvents.length} venc.`, node: calExplainStrip },
    ],
    onRefresh
  );

  return h(
    'div',
    { class: 'fin-cal-shell', style: { display: 'flex', flexDirection: 'column', gap: '14px' } },
    ...calTopBlocks,
    h(
      'div',
      { class: 'fin-cal-layout' },
      monthGridWrap,
      h('div', { class: 'fin-cal-right', style: { display: 'flex', flexDirection: 'column', gap: '14px' } }, ...calRightColItems)
    )
  );
}

// ============================================================================
// Sub-vista: Fijos, Cuotas, Portafolio en Vivo & Simulador de Meta
// ============================================================================
function renderInstallmentsPanel(tr, subAccounts, allInstallments, scopedInstallments, defaultFormAcc, currentYm) {
  const expCats = getExpenseCategories(tr);
  const inInstTitle = h('input', { type: 'text', class: 'input', maxlength: '100', placeholder: trText('Ej. Notebook / Electrodoméstico', 'e.g. Laptop / Appliance') });
  const selInstAcc = h(
    'select',
    { class: 'select' },
    ...subAccounts.map((a) => h('option', { value: a.id, selected: a.id === defaultFormAcc }, a.name))
  );
  const selInstCat = h(
    'select',
    { class: 'select' },
    ...expCats.map((c) => h('option', { value: c.id }, c.name))
  );

  let isInterestFree = true;
  let cuotaEditedManually = false;

  const btnFree = h('button', { type: 'button', class: 'inst-interest-btn active' }, trText('Sin interés (0%)', '0% interest'));
  const btnWithInt = h('button', { type: 'button', class: 'inst-interest-btn' }, trText('Con interés', 'With interest'));
  const interestToggle = h('div', { class: 'inst-interest-toggle' }, btnFree, btnWithInt);

  const inInstBasePrice = h('input', { type: 'text', class: 'input mono', placeholder: trText('Precio contado ($)', 'Cash price ($)') });
  const inInstRate = h('input', {
    type: 'number',
    class: 'input mono',
    min: '0',
    max: '1000',
    step: '0.1',
    value: '0',
    disabled: true,
  });
  const inInstTotal = h('input', { type: 'number', class: 'input mono', min: '1', max: '360', value: '12' });
  const inInstPaid = h('input', { type: 'number', class: 'input mono', min: '0', max: '360', value: '0' });
  const inInstCuota = h('input', { type: 'text', class: 'input mono', placeholder: trText('Monto cuota ($)', 'Installment ($)') });
  const inInstDay = h('input', { type: 'number', class: 'input mono', min: '1', max: '31', value: '10' });
  const inInstStartYm = h('input', { type: 'month', class: 'input mono', value: currentYm });

  const instPreview = h('div', { class: 'mini-calc-preview active mono' }, trText('Ingresá precio contado o valor de cuota para calcular financiación.', 'Enter cash price or installment amount to compute financing.'));

  const computeFormFinance = () => {
    const totalC = Math.max(1, Math.min(360, safeInt(inInstTotal.value, 1)));
    const paidC = Math.max(0, Math.min(totalC, safeInt(inInstPaid.value, 0)));
    const ratePct = isInterestFree ? 0 : Math.max(0, Math.min(1000, safeNum(inInstRate.value, 0)));
    const rawBaseCents = parseCalculatorToCents(inInstBasePrice.value) || 0;
    let cuotaCents = parseCalculatorToCents(inInstCuota.value) || 0;
    if (!cuotaEditedManually && rawBaseCents > 0) {
      const computedFin = Math.round(rawBaseCents * (1 + ratePct / 100));
      cuotaCents = Math.max(1, Math.round(computedFin / totalC));
      inInstCuota.value = centsToInputStr(cuotaCents);
    }
    const totalFinancedCents =
      cuotaCents > 0
        ? totalC * cuotaCents
        : rawBaseCents > 0
          ? Math.round(rawBaseCents * (1 + ratePct / 100))
          : 0;
    const basePriceCents =
      rawBaseCents > 0
        ? rawBaseCents
        : totalFinancedCents > 0
          ? Math.round(totalFinancedCents / (1 + ratePct / 100))
          : 0;
    const extraCostCents = Math.max(0, totalFinancedCents - basePriceCents);
    return {
      totalC,
      paidC,
      ratePct,
      cuotaCents,
      basePriceCents,
      totalFinancedCents,
      extraCostCents,
    };
  };

  const recalcInstPreview = () => {
    const { totalC, paidC, ratePct, cuotaCents, totalFinancedCents, extraCostCents } = computeFormFinance();
    const startYm = /^\d{4}-\d{2}$/.test(inInstStartYm.value) ? inInstStartYm.value : currentYm;
    const freeYm = addMonthsToYm(startYm, totalC - 1);
    if (totalFinancedCents <= 0) {
      instPreview.textContent = trText(
        `Última cuota: ${freeYm} · Ingresá precio contado o monto de cuota.`,
        `Last installment: ${freeYm} · Enter cash price or installment amount.`
      );
      return;
    }
    const intTxt = isInterestFree
      ? trText('Sin interés', '0% interest')
      : `${trText('Recargo', 'Markup')} +${ratePct.toFixed(1)}% (+${formatMoney(extraCostCents)})`;
    instPreview.textContent = trText(
      `Financiado: ${formatMoney(totalFinancedCents)} (${totalC}× ${formatMoney(cuotaCents)}) · ${intTxt} · Faltan ${totalC - paidC} · Fin: ${freeYm}`,
      `Financed: ${formatMoney(totalFinancedCents)} (${totalC}× ${formatMoney(cuotaCents)}) · ${intTxt} · Left ${totalC - paidC} · End: ${freeYm}`
    );
  };

  const setInterestMode = (free) => {
    isInterestFree = Boolean(free);
    btnFree.classList.toggle('active', isInterestFree);
    btnWithInt.classList.toggle('active', !isInterestFree);
    inInstRate.disabled = isInterestFree;
    if (isInterestFree) {
      inInstRate.value = '0';
    } else if (safeNum(inInstRate.value, 0) <= 0) {
      inInstRate.value = '25';
    }
    if ((parseCalculatorToCents(inInstBasePrice.value) || 0) > 0) {
      cuotaEditedManually = false;
    }
    recalcInstPreview();
  };

  btnFree.addEventListener('click', () => setInterestMode(true));
  btnWithInt.addEventListener('click', () => setInterestMode(false));

  [inInstBasePrice, inInstRate, inInstTotal].forEach((el) =>
    el.addEventListener('input', () => {
      if ((parseCalculatorToCents(inInstBasePrice.value) || 0) > 0) {
        cuotaEditedManually = false;
      }
      recalcInstPreview();
    })
  );
  inInstCuota.addEventListener('input', () => {
    cuotaEditedManually = inInstCuota.value.trim() !== '';
    recalcInstPreview();
  });
  [inInstPaid, inInstStartYm, inInstDay].forEach((el) => el.addEventListener('input', recalcInstPreview));

  const body = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '14px' } });
  const formPanel = h(
    'div',
    { class: 'fin-modern-form' },
    h(
      'div',
      { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' } },
      interestToggle,
      h('span', { class: 'sub-hint' }, trText('Calculá cuotas 0% o financiadas con recargo antes de confirmar', 'Calculate 0% or financed installments before confirming'))
    ),
    h(
      'div',
      { class: 'fin-form-grid' },
      h('label', { class: 'inspector-field', style: { gridColumn: 'span 2' } }, h('span', { class: 'inspector-label' }, trText('Compra o comercio', 'Purchase or merchant')), inInstTitle),
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Cuenta / Tarjeta', 'Account / Card')), selInstAcc),
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Categoría', 'Category')), selInstCat),
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Precio contado ($)', 'Cash price ($)')), inInstBasePrice),
      h(
        'label',
        { class: 'inspector-field' },
        h(
          'span',
          { class: 'inspector-label', style: { display: 'inline-flex', alignItems: 'center', gap: '4px' } },
          trText('Recargo (%)', 'Markup (%)'),
          buildHelpQBtn({
            title: trText('¿Qué significa el Recargo (%) en cuotas?', 'What does Markup (%) mean on installments?'),
            subtitle: trText('Financiación con recargo vs sin interés', 'Financed markup vs 0% interest'),
            explanation: trText(
              'Si la compra es en cuotas sin interés, deja 0%. Si el comercio cobra un interés sobre el precio de contado, escribe ese porcentaje (o ingresa directo el valor exacto de cada cuota mensual).',
              'If the purchase is 0% interest, leave 0%. If the merchant adds financing interest over the cash price, enter that percentage (or type each monthly installment directly).'
            ),
            tooltip: trText('¿Cómo funciona el recargo en cuotas?', 'How does installment markup work?'),
          })
        ),
        inInstRate
      ),
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Total cuotas', 'Total installments')), inInstTotal),
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Ya pagadas', 'Already paid')), inInstPaid),
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Valor cuota ($)', 'Installment ($)')), inInstCuota),
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, h('span', {}, trText('Día venc.', 'Due day')), buildDueDayHelpBtn(trText('esta compra en cuotas', 'this installment plan'))), inInstDay),
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Mes inicio', 'Start month')), inInstStartYm)
    ),
    h(
      'div',
      { class: 'fin-form-footer' },
      instPreview,
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-primary btn-sm',
          onClick: async () => {
            const title = inInstTitle.value.trim();
            const { totalC, paidC, ratePct, cuotaCents, basePriceCents, totalFinancedCents } = computeFormFinance();
            const startYm = /^\d{4}-\d{2}$/.test(inInstStartYm.value) ? inInstStartYm.value : currentYm;
            const dayOfMonth = Math.max(1, Math.min(31, safeInt(inInstDay.value, 10)));
            if (!title || cuotaCents <= 0) {
              showToast(trText('Completá compra y precio contado o monto de cuota positivo.', 'Complete purchase name and cash price or positive installment.'), 'error');
              return;
            }
            const next = [
              ...allInstallments,
              {
                id: `inst-${Date.now().toString(36)}`,
                title,
                total_cuotas: totalC,
                paid_cuotas: paidC,
                cuota_cents: cuotaCents,
                base_price_cents: basePriceCents,
                total_financed_cents: totalFinancedCents,
                interest_free: isInterestFree || ratePct <= 0,
                interest_rate_pct: isInterestFree ? 0 : ratePct,
                category: selInstCat.value || expCats[0]?.id || 'general',
                day_of_month: dayOfMonth,
                account_id: selInstAcc.value,
                start_ym: startYm,
              },
            ];
            try {
              await dispatchAction('treasury.config', { installments: next });
              inInstTitle.value = '';
              inInstBasePrice.value = '';
              inInstCuota.value = '';
              cuotaEditedManually = false;
              recalcInstPreview();
              showToast(trText('Plan en cuotas registrado.', 'Installment plan saved.'), 'success');
            } catch (err) {
              showToast(err.message, 'error');
            }
          },
        },
        financeIconSvg('plus', 13),
        trText('Añadir plan en cuotas', 'Add installment plan')
      )
    )
  );
  body.appendChild(formPanel);

  if (scopedInstallments.length > 0) {
    body.appendChild(
      h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
        ...scopedInstallments.map((inst) => {
          const totalC = Math.max(1, safeInt(inst.total_cuotas, 1));
          const paidC = Math.max(0, Math.min(totalC, safeInt(inst.paid_cuotas, 0)));
          const remainingC = totalC - paidC;
          const cuotaCents = safeInt(inst.cuota_cents, 0);
          const totalFinanced = safeInt(inst.total_financed_cents, 0) || totalC * cuotaCents;
          const ratePct = safeNum(inst.interest_rate_pct, 0);
          const isFree = inst.interest_free !== false && ratePct <= 0;
          const basePrice = safeInt(inst.base_price_cents, 0) || (isFree ? totalFinanced : Math.round(totalFinanced / (1 + ratePct / 100)));
          const extraCost = Math.max(0, totalFinanced - basePrice);
          const dayOfMonth = Math.max(1, Math.min(31, safeInt(inst.day_of_month, 10)));
          const isFinished = remainingC <= 0;
          const freeYm = addMonthsToYm(inst.start_ym || currentYm, totalC - 1);
          const accObj = subAccounts.find((a) => a.id === inst.account_id);
          const ratio = Math.max(0, Math.min(1, paidC / totalC));
          const fill = h('div', { class: 'progress-fill emerald' });
          fill.style.transform = `scaleX(${Math.max(0.03, ratio).toFixed(3)})`;

          return h(
            'div',
            { class: 'installment-card' },
            h(
              'div',
              { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' } },
              h(
                'div',
                null,
                h(
                  'div',
                  { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
                  h('strong', { style: { fontSize: '13.5px', color: 'var(--text-primary)' } }, inst.title),
                  h(
                    'span',
                    { class: isFree ? 'inst-badge-free' : 'inst-badge-interest' },
                    isFree ? trText('Sin interés', '0% interest') : `${trText('Con interés', 'Interest')} +${ratePct.toFixed(1)}%`
                  ),
                  h('span', { class: 'tag mono' }, `${trText('Cuota', 'Inst.')} ${paidC}/${totalC} · ${formatMoney(cuotaCents)}/${trText('mes', 'mo')}`),
                  isFinished
                    ? h('span', { class: 'tag green' }, trText('✓ Terminada', '✓ Paid off'))
                    : h('span', { class: 'tag amber mono' }, trText(`Faltan ${remainingC} · Fin ${freeYm}`, `${remainingC} left · End ${freeYm}`))
                ),
                h(
                  'div',
                  { class: 'sub-hint mono', style: { marginTop: '3px' } },
                  `${accObj?.name || inst.account_id || trText('Banco', 'Bank')} · ${trText('Día', 'Day')} ${dayOfMonth} · ${trText('Pendiente:', 'Remaining:')} ${formatMoney(remainingC * cuotaCents)}${
                    !isFree && extraCost > 0 ? ` · ${trText('Financiado:', 'Financed:')} ${formatMoney(totalFinanced)} (+${formatMoney(extraCost)})` : ''
                  }`
                )
              ),
              h(
                'div',
                { style: { display: 'flex', gap: '6px', alignItems: 'center' } },
                h(
                  'button',
                  {
                    type: 'button',
                    class: isFinished ? 'btn btn-sm' : 'btn btn-primary btn-sm',
                    disabled: isFinished,
                    onClick: async () => {
                      if (isFinished) return;
                      const nextPaid = paidC + 1;
                      try {
                        if (cuotaCents > 0) {
                          const baseCat = inst.category || expCats[0]?.id || 'general';
                          await dispatchAction('treasury.transaction.add', {
                            kind: 'expense',
                            amount_cents: cuotaCents,
                            category: baseCat,
                            account_id: inst.account_id || subAccounts[0]?.id || 'Banco',
                            concept: formatConceptWithAccount(
                              inst.account_id || 'Banco',
                              `${inst.title} (${trText('Cuota', 'Inst.')} ${nextPaid}/${totalC})`
                            ),
                            date: todayIsoDate(),
                          });
                        }
                        const updatedInst = allInstallments.map((x) =>
                          x.id === inst.id ? { ...x, paid_cuotas: nextPaid } : x
                        );
                        await dispatchAction('treasury.config', { installments: updatedInst });
                        showToast(trText(`Cuota ${nextPaid}/${totalC} de "${inst.title}" registrada.`, `Installment ${nextPaid}/${totalC} of "${inst.title}" logged.`), 'success');
                      } catch (err) {
                        showToast(err.message, 'error');
                      }
                    },
                  },
                  isFinished ? trText('✓ Completado', '✓ Completed') : trText('✓ Pagar cuota', '✓ Pay installment')
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'btn btn-ghost btn-icon btn-sm',
                    title: trText('Eliminar plan en cuotas', 'Delete installment plan'),
                    onClick: async () => {
                      await dispatchAction('treasury.config', {
                        installments: allInstallments.filter((x) => x.id !== inst.id),
                      });
                    },
                  },
                  financeIconSvg('trash', 13)
                )
              )
            ),
            h('div', { class: 'progress-track' }, fill),
            h(
              'div',
              { class: 'sub-hint mono', style: { display: 'flex', justifyContent: 'space-between' } },
              h('span', null, `${trText('Avance:', 'Progress:')} ${Math.round(ratio * 100)}%`),
              h('span', null, basePrice > 0 ? `${trText('Contado:', 'Cash:')} ${formatMoney(basePrice)} · ${trText('Fin:', 'End:')} ${freeYm}` : `${trText('Última cuota:', 'Last inst.:')} ${freeYm}`)
            )
          );
        })
      )
    );
  } else {
    body.appendChild(h('div', { class: 'sub-hint' }, trText('No hay compras en cuotas para esta cuenta.', 'No installment plans for this account.')));
  }
  return body;
}

let _editingRecurringId = null;

function renderRecurringCard(tr, allTx, subAccounts, allRecurring, recurring, defaultFormAcc, currentYm, obligations = []) {
  const catOptions = getAllCategoryOptions(tr);
  const editingItem = _editingRecurringId
    ? allRecurring.find((x) => x.id === _editingRecurringId) || null
    : null;

  const inRecTitle = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '80',
    value: editingItem ? editingItem.title || '' : '',
    placeholder: trText('Ej. Sueldo semanal, Google Gemini (Arq), Alquiler', 'e.g. Weekly salary, Google Gemini (Arq), Rent'),
  });
  const selRecKind = h(
    'select',
    { class: 'select' },
    h('option', { value: 'expense', selected: !editingItem || editingItem.kind !== 'income' }, trText('Gasto fijo', 'Fixed expense')),
    h('option', { value: 'income', selected: editingItem?.kind === 'income' }, trText('Ingreso fijo', 'Fixed income'))
  );
  const inRecAmt = h('input', {
    type: 'text',
    class: 'input mono',
    value: editingItem ? String((safeInt(editingItem.amount_cents, 0) / 100).toFixed(2)).replace(/\.00$/, '') : '',
    placeholder: trText('Ej. 45000 o 30000+15000', 'e.g. 45000 or 30000+15000'),
  });
  const inRecGrossAmt = h('input', {
    type: 'text',
    class: 'input mono',
    value: safeInt(editingItem?.gross_amount_cents, 0) > 0
      ? String((safeInt(editingItem.gross_amount_cents, 0) / 100).toFixed(2)).replace(/\.00$/, '')
      : '',
    placeholder: trText('Opcional (si difiere del neto)', 'Optional (if differs from net)'),
  });
  const recGrossField = h(
    'label',
    { class: 'inspector-field', style: { display: editingItem?.kind === 'income' ? '' : 'none' } },
    h('span', { class: 'inspector-label' }, trText('Bruto opcional ($)', 'Optional Gross ($)')),
    inRecGrossAmt
  );
  selRecKind.addEventListener('change', () => {
    recGrossField.style.display = selRecKind.value === 'income' ? '' : 'none';
  });
  const recFxStrip = createUsdArsCalculatorStrip({
    targetInput: inRecAmt,
    initialUsdCents: editingItem ? safeInt(editingItem.fx_usd_cents, 0) : 0,
    initialRate: editingItem ? safeNum(editingItem.fx_rate, 0) : 0,
    initialTaxPct: editingItem ? safeNum(editingItem.fx_tax_pct, 0) : 0,
    initialMode: editingItem?.fx_payment_mode || 'arq_0pct',
    compact: true,
  });

  const preferWeekdayMode = (getUiPrefs()?.due_day_mode || 'day_of_month') === 'weekday';
  const initSched = editingItem?.schedule_type || (preferWeekdayMode ? 'nth_weekday' : 'day_of_month');
  const initDom = Math.max(1, Math.min(31, safeInt(editingItem?.day_of_month ?? editingItem?.day, 5)));
  const initWeekday = Math.max(0, Math.min(6, safeInt(editingItem?.weekday, 0)));
  const initOrd = [1, 2, 3, 4, -1].includes(safeInt(editingItem?.week_ordinal, 1))
    ? safeInt(editingItem?.week_ordinal, 1)
    : 1;
  const initWkAdj = editingItem?.weekend_adjust || 'none';
  const initStartDate = /^\d{4}-\d{2}-\d{2}$/.test(editingItem?.start_date || '') ? editingItem.start_date : todayIsoDate();
  const initAutoApply = Boolean(editingItem?.auto_apply);

  const recurringFreqOptions = [
    { value: 'daily', label: trText('Diario (todos los días)', 'Daily (every day)') },
    { value: 'weekly', label: trText('Semanal (cada 7 días)', 'Weekly (every 7 days)') },
    { value: 'biweekly', label: trText('Quincenal (cada 14 días)', 'Biweekly (every 14 days)') },
    { value: 'day_of_month', label: trText('Mensual (día del mes 1–31)', 'Monthly (day of month 1–31)') },
    { value: 'nth_weekday', label: trText('Mensual por día literal (ej. 1.º lunes)', 'Monthly by weekday (e.g. 1st Monday)') },
    { value: 'bimonthly', label: trText('Bimestral (cada 2 meses)', 'Bimonthly (every 2 months)') },
    { value: 'quarterly', label: trText('Trimestral (cada 3 meses)', 'Quarterly (every 3 months)') },
    { value: 'yearly', label: trText('Anual (cada 12 meses)', 'Yearly (every 12 months)') },
    { value: 'last_day', label: trText('Último día del mes', 'Last day of month') },
    { value: 'last_business_day', label: trText('Último día hábil (Lun–Vie)', 'Last business day (Mon–Fri)') },
  ];

  const selRecSchedType = h(
    'select',
    { class: 'select', 'data-rec-frequency-select': '1' },
    ...recurringFreqOptions.map((opt) =>
      h('option', { value: opt.value, selected: initSched === opt.value }, opt.label)
    )
  );

  const inRecStartDate = h('input', { type: 'date', class: 'input mono', value: initStartDate });
  const chkRecAutoApply = h('input', { type: 'checkbox', checked: initAutoApply });

  const inRecDay = h('input', { type: 'number', class: 'input mono', min: '1', max: '31', value: String(initDom) });
  const selRecOrdinal = h(
    'select',
    { class: 'select' },
    ...RECURRING_ORDINAL_OPTIONS.map((o) =>
      h('option', { value: String(o.val), selected: initOrd === o.val }, isEn() ? o.labelEn : o.label)
    )
  );
  const wdNames = isEn() ? RECURRING_WEEKDAY_NAMES_EN : RECURRING_WEEKDAY_NAMES;
  const selRecWeekday = h(
    'select',
    { class: 'select', 'data-rec-weekday-select': '1' },
    ...wdNames.map((label, idx) =>
      h('option', { value: String(idx), selected: initWeekday === idx }, label)
    )
  );
  const selRecWeekendAdj = h(
    'select',
    { class: 'select' },
    h('option', { value: 'none', selected: initWkAdj === 'none' }, trText('Mantener día', 'Keep day')),
    h('option', { value: 'prev_business', selected: initWkAdj === 'prev_business' }, trText('Fin de sem. -> Hábil ant.', 'Weekend -> Prev. biz day')),
    h('option', { value: 'next_business', selected: initWkAdj === 'next_business' }, trText('Fin de sem. -> Hábil sig.', 'Weekend -> Next biz day'))
  );

  const selRecAcc = h(
    'select',
    { class: 'select' },
    ...subAccounts.map((a) =>
      h('option', { value: a.id, selected: a.id === (editingItem?.account_id || defaultFormAcc) }, a.name)
    )
  );
  const selRecCat = h(
    'select',
    { class: 'select' },
    ...catOptions.map((c) => h('option', { value: c.id, selected: c.id === editingItem?.category }, c.label))
  );

  const dayWrap = h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, h('span', {}, trText('Día del mes (1–31)', 'Day of month (1–31)')), buildDueDayHelpBtn(trText('este movimiento fijo mensual', 'this recurring monthly item'))), inRecDay);
  const startDateWrap = h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Desde / Fecha inicio', 'Start / Anchor date')), inRecStartDate);
  const ordWrap = h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Ocurrencia', 'Occurrence')), selRecOrdinal);
  const wdWrap = h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Día literal (Lun–Dom)', 'Literal weekday (Mon–Sun)')), selRecWeekday);
  const wkAdjWrap = h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Si cae fin de semana', 'If weekend')), selRecWeekendAdj);
  const previewPill = h('div', { class: 'mini-calc-preview active', style: { marginTop: '2px' } }, '');

  const buildDraftRule = () => ({
    schedule_type: selRecSchedType.value,
    day_of_month: Math.max(1, Math.min(31, safeInt(inRecDay.value, 1))),
    weekday: Math.max(0, Math.min(6, safeInt(selRecWeekday.value, 0))),
    week_ordinal: safeInt(selRecOrdinal.value, 1),
    weekend_adjust: selRecWeekendAdj.value,
    start_date: /^\d{4}-\d{2}-\d{2}$/.test(inRecStartDate.value) ? inRecStartDate.value : todayIsoDate(),
    auto_apply: Boolean(chkRecAutoApply.checked),
  });

  const syncRuleInputs = () => {
    const mode = selRecSchedType.value;
    const isSubMonth = mode === 'daily' || mode === 'weekly' || mode === 'biweekly';
    const isMultiMonth = mode === 'bimonthly' || mode === 'quarterly' || mode === 'yearly';
    const needsDayOfMonth = mode === 'day_of_month' || isMultiMonth;
    const needsWeekday = mode === 'nth_weekday' || mode === 'weekly' || mode === 'biweekly';
    dayWrap.style.display = needsDayOfMonth ? '' : 'none';
    startDateWrap.style.display = isSubMonth || isMultiMonth ? '' : 'none';
    ordWrap.style.display = mode === 'nth_weekday' ? '' : 'none';
    wdWrap.style.display = needsWeekday ? '' : 'none';
    wkAdjWrap.style.display = needsDayOfMonth || mode === 'last_day' ? '' : 'none';

    const draft = buildDraftRule();
    if (isSubMonth) {
      const monthDates = listRecurringDatesForYm(draft, currentYm);
      const eq = computeMonthlyEquivalentCents({ ...draft, amount_cents: parseCalculatorToCents(inRecAmt.value, { allowZero: true }) || 0 });
      const eqStr = eq > 0 ? ` · ~${formatMoney(eq)}/${trText('mes', 'mo')}` : '';
      previewPill.textContent = `${trText('Frecuencia:', 'Frequency:')} ${formatRecurringScheduleLabel(draft)}${eqStr} · ${trText('Fechas en este mes:', 'Dates this month:')} ${monthDates.length > 5 ? `${monthDates.length} días` : (monthDates.join(' · ') || '—')}`;
    } else {
      const ym0 = currentYm;
      const ym1 = buildMonthOffsetYm(currentYm, 1);
      const ym2 = buildMonthOffsetYm(currentYm, 2);
      const nextDates = [ym0, ym1, ym2].map((ym) => resolveRecurringDateForYm(draft, ym));
      previewPill.textContent = `${trText('Frecuencia:', 'Frequency:')} ${formatRecurringScheduleLabel(draft)} · ${trText('Próximas fechas:', 'Next dates:')} ${nextDates.join(' · ')}`;
    }
  };
  selRecSchedType.addEventListener('change', syncRuleInputs);
  inRecDay.addEventListener('input', syncRuleInputs);
  inRecStartDate.addEventListener('input', syncRuleInputs);
  selRecOrdinal.addEventListener('change', syncRuleInputs);
  selRecWeekday.addEventListener('change', syncRuleInputs);
  selRecWeekendAdj.addEventListener('change', syncRuleInputs);
  syncRuleInputs();

  const recIncome = recurring.filter((r) => r.kind === 'income').reduce((s, r) => s + computeMonthlyEquivalentCents(r), 0);
  const activeOblFixedCents = (obligations || [])
    .filter((o) => isObligationIncludedInFixed(o, currentYm))
    .reduce((s, o) => s + Math.max(0, safeInt(o.amount_cents, 0)), 0);
  const recExpense = recurring.filter((r) => r.kind !== 'income').reduce((s, r) => s + computeMonthlyEquivalentCents(r), 0) + activeOblFixedCents;

  const openEditRecurringModal = (r) => {
    const inMTitle = h('input', { type: 'text', class: 'input', maxlength: '100', value: r.title || '' });
    const selMKind = h(
      'select',
      { class: 'select' },
      h('option', { value: 'expense', selected: r.kind !== 'income' }, trText('Gasto fijo', 'Fixed expense')),
      h('option', { value: 'income', selected: r.kind === 'income' }, trText('Ingreso fijo', 'Fixed income'))
    );
    const inMAmt = h('input', { type: 'text', inputmode: 'decimal', class: 'input mono', value: centsToInputStr(r.amount_cents) });
    const inMGross = h('input', {
      type: 'text',
      inputmode: 'decimal',
      class: 'input mono',
      value: safeInt(r.gross_amount_cents, 0) > 0 ? centsToInputStr(r.gross_amount_cents) : '',
      placeholder: trText('Opcional (para Diezmo sobre Bruto)', 'Optional (for Gross Tithe)'),
    });
    const mGrossField = h(
      'label',
      { class: 'inspector-field', style: { display: r.kind === 'income' ? '' : 'none' } },
      h('span', { class: 'inspector-label' }, trText('Monto Bruto opcional ($)', 'Optional Gross ($)')),
      inMGross
    );
    selMKind.addEventListener('change', () => {
      mGrossField.style.display = selMKind.value === 'income' ? '' : 'none';
    });
    const selMAcc = h(
      'select',
      { class: 'select' },
      ...subAccounts.map((a) => h('option', { value: a.id, selected: a.id === r.account_id }, a.name))
    );
    const selMCat = h(
      'select',
      { class: 'select' },
      ...catOptions.map((c) => h('option', { value: c.id, selected: c.id === r.category }, c.label))
    );
    const curMSched = r.schedule_type || (preferWeekdayMode ? 'nth_weekday' : 'day_of_month');
    const selMFreq = h(
      'select',
      { class: 'select', 'data-rec-edit-frequency': '1' },
      ...recurringFreqOptions.map((opt) =>
        h('option', { value: opt.value, selected: curMSched === opt.value }, opt.label)
      )
    );
    const inMDay = h('input', { type: 'number', min: '1', max: '31', class: 'input mono', value: String(safeInt(r.day_of_month, 1)) });
    const selMWeekday = h(
      'select',
      { class: 'select', 'data-rec-edit-weekday': '1' },
      ...wdNames.map((label, idx) => h('option', { value: String(idx), selected: safeInt(r.weekday, 0) === idx }, label))
    );
    const selMOrd = h(
      'select',
      { class: 'select' },
      ...RECURRING_ORDINAL_OPTIONS.map((o) =>
        h('option', { value: String(o.val), selected: safeInt(r.week_ordinal, 1) === o.val }, isEn() ? o.labelEn : o.label)
      )
    );
    const inMStart = h('input', {
      type: 'date',
      class: 'input mono',
      value: /^\d{4}-\d{2}-\d{2}$/.test(r.start_date || '') ? r.start_date : todayIsoDate(),
    });
    const mDayField = h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Día del mes (1–31)', 'Day of month (1–31)')), inMDay);
    const mWdField = h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Día literal (Lun–Dom)', 'Literal weekday')), selMWeekday);
    const mOrdField = h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Ocurrencia', 'Occurrence')), selMOrd);
    const mStartField = h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Fecha inicio', 'Start date')), inMStart);

    const syncModalFreq = () => {
      const m = selMFreq.value;
      const isSubM = m === 'daily' || m === 'weekly' || m === 'biweekly';
      const isMultiM = m === 'bimonthly' || m === 'quarterly' || m === 'yearly';
      mDayField.style.display = (m === 'day_of_month' || isMultiM) ? '' : 'none';
      mWdField.style.display = (m === 'nth_weekday' || m === 'weekly' || m === 'biweekly') ? '' : 'none';
      mOrdField.style.display = m === 'nth_weekday' ? '' : 'none';
      mStartField.style.display = (isSubM || isMultiM) ? '' : 'none';
    };
    selMFreq.addEventListener('change', syncModalFreq);
    syncModalFreq();

    const chkMAuto = h('input', { type: 'checkbox', checked: Boolean(r.auto_apply) });

    openModal({
      title: r.kind === 'income' ? trText(`Editar Ingreso Fijo · ${r.title}`, `Edit Fixed Income · ${r.title}`) : trText(`Editar Gasto Fijo · ${r.title}`, `Edit Fixed Expense · ${r.title}`),
      width: '520px',
      body: h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
        h(
          'div',
          { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' } },
          h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Tipo', 'Type')), selMKind),
          h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Concepto / Título', 'Title')), inMTitle),
          h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Monto ($)', 'Amount ($)')), inMAmt),
          h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Frecuencia', 'Frequency')), selMFreq),
          mDayField,
          mWdField,
          mOrdField,
          mStartField,
          h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Billetera', 'Wallet')), selMAcc),
          h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Categoría', 'Category')), selMCat),
          mGrossField
        ),
        h(
          'label',
          { style: { display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: 'var(--text-secondary)', cursor: 'pointer' } },
          chkMAuto,
          trText('Aplicar automáticamente al llegar la fecha', 'Auto-apply on due date')
        )
      ),
      footer: [
        h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onClick: () => closeModal() }, trText('Cancelar', 'Cancel')),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-primary btn-sm',
            onClick: async () => {
              const title = inMTitle.value.trim();
              const cents = parseCalculatorToCents(inMAmt.value);
              if (!title || !cents || cents <= 0) {
                showToast(trText('Completá título y monto válido.', 'Enter title and valid amount.'), 'error');
                return;
              }
              const parsedGross = selMKind.value === 'income' ? parseCalculatorToCents(inMGross.value) : null;
              const nextRecs = allRecurring.map((x) =>
                x.id === r.id
                  ? {
                      ...x,
                      title,
                      kind: selMKind.value === 'income' ? 'income' : 'expense',
                      amount_cents: cents,
                      ...(parsedGross && parsedGross > 0 ? { gross_amount_cents: parsedGross } : {}),
                      account_id: selMAcc.value || x.account_id,
                      category: selMCat.value || x.category || 'general',
                      schedule_type: selMFreq.value || 'day_of_month',
                      day_of_month: Math.max(1, Math.min(31, safeInt(inMDay.value, 1))),
                      weekday: Math.max(0, Math.min(6, safeInt(selMWeekday.value, 0))),
                      week_ordinal: [1, 2, 3, 4, -1].includes(safeInt(selMOrd.value, 1)) ? safeInt(selMOrd.value, 1) : 1,
                      start_date: /^\d{4}-\d{2}-\d{2}$/.test(inMStart.value) ? inMStart.value : (x.start_date || todayIsoDate()),
                      auto_apply: Boolean(chkMAuto.checked),
                    }
                  : x
              );
              if (selMKind.value === 'income' && (!parsedGross || parsedGross <= 0)) {
                nextRecs.forEach((x) => {
                  if (x.id === r.id) delete x.gross_amount_cents;
                });
              }
              try {
                await dispatchAction('treasury.config', { recurring_items: nextRecs });
                closeModal();
                showToast(trText(`"${title}" actualizado.`, `"${title}" updated.`), 'success', 2000);
              } catch (err) {
                showToast(err?.message || trText('Error al guardar.', 'Failed to save.'), 'error');
              }
            },
          },
          trText('Guardar cambios', 'Save changes')
        ),
      ],
    });
  };

  const buildRecurringRow = (r) => {
    const accObj = subAccounts.find((a) => a.id === r.account_id);
    const schedLabel = formatRecurringScheduleLabel(r);
    const occDates = listRecurringDatesForYm(r, currentYm);
    const todayIso = todayIsoDate();
    const skippedSet = new Set(Array.isArray(r.skipped_dates) ? r.skipped_dates : []);
    const nextDate =
      occDates.find((d) => d >= todayIso) ||
      occDates[occDates.length - 1] ||
      resolveRecurringDateForYm(r, currentYm);
    const isSkippedThisCycle = skippedSet.has(nextDate);
    const fxBadge = formatFxPaymentBadge(r);
    const monthlyEq = computeMonthlyEquivalentCents(r);
    const isSubMonth = ['daily', 'weekly', 'biweekly', 'bimonthly', 'quarterly', 'yearly'].includes(r.schedule_type);
    const catMeta = findCategoryByKey(r.category, tr);
    const appliedThisMonth = allTx.some(
      (t) =>
        !t.deleted_at &&
        String(t.date || '').startsWith(currentYm) &&
        ((t.recurring_id && t.recurring_id === r.id) ||
          String(t.concept || '').toLowerCase().includes(String(r.title || '').toLowerCase()))
    );
    return h(
      'div',
      { class: 'fin-auto-item-row' },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
        h('span', { class: `tag ${r.kind === 'income' ? 'green' : ''}` }, r.kind === 'income' ? trText('Ingreso', 'Income') : trText('Gasto', 'Expense')),
        h('strong', { style: { fontSize: '13px', color: 'var(--text-primary)' } }, r.title),
        h('span', { class: 'tag blue' }, schedLabel),
        r.auto_apply ? h('span', { class: 'tag green' }, trText('Auto', 'Auto')) : null,
        fxBadge ? h('span', { class: 'tag green mono' }, fxBadge) : null,
        isSkippedThisCycle
          ? h('span', { class: 'tag amber mono' }, trText(`Omitido (${nextDate.slice(5)})`, `Skipped (${nextDate.slice(5)})`))
          : null,
        h('span', { class: 'sub-hint' }, `${occDates.length > 1 ? `${occDates.length}× (${nextDate.slice(5)})` : `${currentYm}: ${nextDate}`} · ${accObj?.name || r.account_id || trText('Banco', 'Bank')} · ${catMeta?.name || r.category || 'General'}`),
        appliedThisMonth && !isSkippedThisCycle ? h('span', { class: 'tag green' }, trText('✓ Aplicado este mes', '✓ Applied this month')) : null
      ),
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
        h(
          'span',
          { class: 'mono', style: { fontWeight: '700', color: isSkippedThisCycle ? 'var(--text-muted)' : (r.kind === 'income' ? INK_EMERALD : INK_DANGER), textDecoration: isSkippedThisCycle ? 'line-through' : 'none' } },
          isSubMonth ? `${formatMoney(r.amount_cents)} (~${formatMoney(monthlyEq)}/${trText('m', 'mo')})` : formatMoney(r.amount_cents)
        ),
        h(
          'button',
          {
            type: 'button',
            class: `btn btn-ghost btn-sm${isSkippedThisCycle ? ' active' : ''}`,
            style: { padding: '3px 8px', fontSize: '11px' },
            title: isSkippedThisCycle
              ? trText(`Volver a incluir la fecha ${nextDate}`, `Restore cycle ${nextDate}`)
              : trText(`Saltar solo la fecha ${nextDate} (seguirá normalmente el próximo período)`, `Skip only cycle ${nextDate} (keeps recurring afterwards)`),
            onClick: async () => {
              try {
                await dispatchAction('treasury.recurring.skip_once', {
                  id: r.id,
                  date: nextDate,
                  skip: !isSkippedThisCycle,
                });
                showToast(
                  isSkippedThisCycle
                    ? trText(`${r.title}: fecha ${nextDate} reactivada.`, `${r.title}: cycle ${nextDate} restored.`)
                    : trText(`${r.title}: omitido por única vez (${nextDate}).`, `${r.title}: skipped once (${nextDate}).`),
                  'info',
                  2200
                );
              } catch (err) {
                showToast(err.message, 'error');
              }
            },
          },
          isSkippedThisCycle ? trText('Reactivar vez', 'Restore once') : trText('Omitir esta vez', 'Skip this time')
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-ghost btn-icon btn-sm',
            'data-recurring-edit-btn': r.id,
            title: trText('Editar en ventana propia', 'Edit in dialog'),
            onClick: () => openEditRecurringModal(r),
          },
          financeIconSvg('edit', 13)
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-ghost btn-icon btn-sm',
            title: trText('Eliminar fijo', 'Delete recurring item'),
            onClick: async () => {
              if (_editingRecurringId === r.id) _editingRecurringId = null;
              await dispatchAction('treasury.config', {
                recurring_items: allRecurring.filter((x) => x.id !== r.id),
              });
            },
          },
          financeIconSvg('trash', 13)
        )
      )
    );
  };

  const fixedIncomeItems = recurring.filter((r) => r.kind === 'income');
  const fixedExpenseItems = recurring.filter((r) => r.kind !== 'income');

  const fixedIncomeSeparateCard = h(
    'section',
    { class: 'visual-section-card', 'data-fixed-income-separate-card': '1', style: { gap: '10px' } },
    h(
      'div',
      { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '7px' } },
        h('span', { style: { color: INK_EMERALD, display: 'inline-flex' } }, financeIconSvg('arrow-up', 15)),
        h('h2', { style: { fontSize: '14.5px', fontWeight: '700', color: 'var(--text-primary)' } }, trText('Ingresos Fijos Mensuales', 'Monthly Fixed Income'))
      ),
      h('span', { class: 'tag green mono' }, formatMoney(recIncome))
    ),
    fixedIncomeItems.length > 0
      ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } }, ...fixedIncomeItems.map(buildRecurringRow))
      : h('div', { class: 'sub-hint' }, trText('Sin ingresos fijos agendados. Podés cargar sueldo, mesada o cobros periódicos desde el formulario de abajo eligiendo "Ingreso".', 'No scheduled fixed income yet.'))
  );

  return h(
    'div',
    { style: { display: 'flex', flexDirection: 'column', gap: '14px' } },
    fixedIncomeSeparateCard,
    h(
      'section',
      { class: 'visual-section-card' },
    h(
      'div',
      { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' } },
      h(
        'div',
        null,
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' } },
          h('span', { style: { color: INK_CYAN, display: 'inline-flex' } }, financeIconSvg('repeat', 15)),
          h('h2', { style: { fontSize: '15px', fontWeight: '700', color: 'var(--text-primary)' } }, trText('Gastos e Ingresos Fijos Mensuales', 'Monthly Fixed Income & Expenses'))
        ),
        h(
          'div',
          { style: { fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px' } },
          `${trText('Ingresos fijos:', 'Fixed income:')} ${formatMoney(recIncome)} · ${trText('Gastos fijos:', 'Fixed expenses:')} ${formatMoney(recExpense)} · ${trText('Balance neto:', 'Net balance:')} ${formatMoney(recIncome - recExpense)}`
        )
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-primary btn-sm',
          disabled: recurring.length === 0,
          onClick: async () => {
            if (recurring.length === 0) return;
            let appliedCount = 0;
            try {
              const updatedIds = new Set();
              const todayStr = todayIsoDate();
              for (const item of recurring) {
                const skippedSet = new Set(Array.isArray(item.skipped_dates) ? item.skipped_dates : []);
                const occDates = listRecurringDatesForYm(item, currentYm);
                for (const resolvedDate of occDates) {
                  if (skippedSet.has(resolvedDate)) continue;
                  if (item.schedule_type === 'weekly' || item.schedule_type === 'biweekly') {
                    if (resolvedDate > todayStr && currentYm === todayStr.slice(0, 7)) {
                      // Solo aplica ocurrencias ya vencidas/del día salvo confirmación manual explícita
                    }
                  }
                  const alreadyExists = allTx.some(
                    (t) =>
                      !t.deleted_at &&
                      ((t.recurring_id && t.recurring_id === item.id && String(t.date || '') === resolvedDate) ||
                        (String(t.date || '') === resolvedDate &&
                          String(t.concept || '').toLowerCase().includes(String(item.title || '').toLowerCase())) ||
                        (!['weekly', 'biweekly'].includes(item.schedule_type || '') &&
                          String(t.date || '').startsWith(currentYm) &&
                          String(t.concept || '').toLowerCase().includes(String(item.title || '').toLowerCase())))
                  );
                  if (alreadyExists) {
                    updatedIds.add(item.id);
                    continue;
                  }
                  const catMeta = findCategoryByKey(item.category, tr);
                  await dispatchAction('treasury.save_tx', {
                    kind: item.kind === 'income' ? 'income' : 'expense',
                    amount_cents: safeInt(item.amount_cents, 0),
                    category: catMeta ? catMeta.id : 'general',
                    custom_category: catMeta && !BASE_CATEGORY_IDS.has(catMeta.id) ? catMeta.name : '',
                    account_id: item.account_id || subAccounts[0]?.id || 'Banco',
                    concept: formatConceptWithAccount(item.account_id || 'Banco', `${item.title} (${trText('Fijo', 'Fixed')} ${resolvedDate})`),
                    date: resolvedDate,
                    recurring_id: item.id,
                    ...(safeInt(item.gross_amount_cents, 0) > 0 ? { gross_amount_cents: safeInt(item.gross_amount_cents, 0) } : {}),
                    ...(safeInt(item.fx_usd_cents, 0) > 0
                      ? {
                          fx_usd_cents: safeInt(item.fx_usd_cents, 0),
                          fx_rate: safeNum(item.fx_rate, 0),
                          fx_tax_pct: safeNum(item.fx_tax_pct, 0),
                          fx_payment_mode: item.fx_payment_mode || '',
                        }
                      : {}),
                  });
                  appliedCount += 1;
                  updatedIds.add(item.id);
                }
              }
              const mergedRec = allRecurring.map((r) =>
                updatedIds.has(r.id) ? { ...r, last_applied_month: currentYm } : r
              );
              await dispatchAction('treasury.config', { recurring_items: mergedRec });
              showToast(
                appliedCount > 0
                  ? trText(`${appliedCount} movimientos fijos aplicados con su fecha exacta en ${currentYm}.`, `${appliedCount} recurring items applied on their exact date in ${currentYm}.`)
                  : trText(`Los movimientos fijos de esta cuenta ya están registrados en ${currentYm}.`, `Recurring items for this account are already logged in ${currentYm}.`),
                appliedCount > 0 ? 'success' : 'info'
              );
            } catch (err) {
              showToast(err.message, 'error');
            }
          },
        },
        `${trText('Aplicar fijos', 'Apply fixed')} (${currentYm})`
      )
    ),
    h(
      'div',
      { class: 'fin-modern-form' },
      h(
        'div',
        { class: 'fin-form-grid' },
        h('label', { class: 'inspector-field', style: { gridColumn: 'span 2' } }, h('span', { class: 'inspector-label' }, trText('Concepto', 'Concept')), inRecTitle),
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Tipo', 'Type')), selRecKind),
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Monto ($)', 'Amount ($)')), inRecAmt),
        recGrossField,
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Frecuencia exacta', 'Exact frequency')), selRecSchedType),
        dayWrap,
        startDateWrap,
        ordWrap,
        wdWrap,
        wkAdjWrap,
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Cuenta', 'Account')), selRecAcc),
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Categoría', 'Category')), selRecCat)
      ),
      recFxStrip.container,
      h(
        'label',
        { class: 'sub-hint', style: { display: 'inline-flex', alignItems: 'center', gap: '7px', cursor: 'pointer', marginTop: '4px' } },
        chkRecAutoApply,
        h('span', null, trText('Registrar automáticamente al vencer (ideal para ingresos/gastos semanales o fijos)', 'Auto-log automatically when due (ideal for weekly or fixed rules)'))
      ),
      h(
        'div',
        { class: 'fin-form-footer' },
        h('span', { class: 'sub-hint' }, trText('Automatizá sueldos semanales, alquileres o débitos en pesos/USD', 'Automate weekly income, rent, or ARS/USD recurring bills')),
        h(
          'div',
          { style: { display: 'flex', gap: '6px' } },
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-sm btn-primary',
              onClick: async () => {
                const title = inRecTitle.value.trim();
                const cents = parseCalculatorToCents(inRecAmt.value);
                if (!title || !cents) {
                  showToast(trText('Ingresá concepto y monto positivo válido.', 'Enter a concept and valid positive amount.'), 'error');
                  return;
                }
                const rule = buildDraftRule();
                const fxMeta = recFxStrip.getFxMeta();
                const parsedRecGross = selRecKind.value === 'income' ? parseCalculatorToCents(inRecGrossAmt.value) : null;
                const nextRecord = {
                  id: editingItem ? editingItem.id : `rec-${Date.now().toString(36)}`,
                  title,
                  kind: selRecKind.value,
                  amount_cents: cents,
                  ...(parsedRecGross && parsedRecGross > 0 ? { gross_amount_cents: parsedRecGross } : {}),
                  ...rule,
                  ...fxMeta,
                  account_id: selRecAcc.value,
                  category: selRecCat.value || 'general',
                  last_applied_month: editingItem?.last_applied_month || null,
                  last_applied_date: editingItem?.last_applied_date || null,
                  skipped_dates: Array.isArray(editingItem?.skipped_dates) ? editingItem.skipped_dates : [],
                };
                const next = editingItem
                  ? allRecurring.map((x) => (x.id === editingItem.id ? nextRecord : x))
                  : [...allRecurring, nextRecord];
                try {
                  _editingRecurringId = null;
                  await dispatchAction('treasury.config', { recurring_items: next });
                  showToast(editingItem ? trText('Regla de movimiento fijo actualizada.', 'Recurring rule updated.') : trText('Movimiento fijo añadido.', 'Recurring item added.'), 'success');
                } catch (err) {
                  showToast(err.message, 'error');
                }
              },
            },
            financeIconSvg(editingItem ? 'check' : 'plus', 13),
            editingItem ? trText('Guardar fijo', 'Save rule') : trText('Añadir fijo', 'Add fixed')
          ),
          editingItem
            ? h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-sm btn-ghost',
                  onClick: async () => {
                    _editingRecurringId = null;
                    await dispatchAction('treasury.config', {});
                  },
                },
                trText('Cancelar', 'Cancel')
              )
            : null
        )
      )
    ),
    previewPill,
    fixedExpenseItems.length > 0
      ? h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
          h('div', { class: 'sub-hint', style: { fontSize: '11.5px', fontWeight: '700' } }, trText('Gastos Fijos Programados', 'Scheduled Fixed Expenses')),
          ...fixedExpenseItems.map(buildRecurringRow)
        )
      : h('div', { class: 'sub-hint' }, trText('No hay gastos fijos programados en esta cuenta.', 'No scheduled fixed expenses in this account.')),
    (() => {
      const fixedObls = (obligations || []).filter((o) => isObligationIncludedInFixed(o, currentYm));
      if (fixedObls.length === 0) return null;
      const nowObl = new Date();
      return h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '6px', paddingTop: '8px', borderTop: '1px solid var(--border-hairline)' } },
        h('div', { class: 'sub-hint', style: { fontSize: '11.5px', fontWeight: '700' } }, trText('Servicios e impuestos registrados como Gasto Fijo mensual', 'Utilities & taxes registered as monthly Fixed Expenses')),
        ...fixedObls.map((obl) => {
          const catMeta = resolveObligationCatMeta(obl);
          const due = resolveObligationDueState(obl, nowObl);
          const fxBadge = formatFxPaymentBadge(obl);
          return h(
            'div',
            { class: 'fin-auto-item-row' },
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
              h('span', { class: 'tag amber' }, trText('Imp./Serv. Fijo', 'Fixed Bill/Tax')),
              h('strong', { style: { fontSize: '13px', color: 'var(--text-primary)' } }, obl.name),
              h('span', { class: 'tag blue' }, `${trText('Día', 'Day')} ${safeInt(obl.due_day, 10)}`),
              fxBadge ? h('span', { class: 'tag green mono' }, fxBadge) : null,
              h('span', { class: 'sub-hint' }, `${getObligationCatLabel(catMeta)} · ${obl.account_id || trText('Banco', 'Bank')}`),
              due.isPaid ? h('span', { class: 'tag green' }, trText('✓ Pagado este mes', '✓ Paid this month')) : null
            ),
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', gap: '6px' } },
              h('span', { class: 'mono', style: { fontWeight: '700', color: due.isPaid ? INK_EMERALD : INK_AMBER } }, formatMoney(obl.amount_cents)),
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-ghost btn-sm',
                  style: { padding: '3px 8px', fontSize: '11px' },
                  onClick: async () => {
                    try {
                      await dispatchAction('treasury.obligation.toggle', { id: obl.id, status: due.isPaid ? 'pending' : 'paid' });
                      showToast(
                        due.isPaid
                          ? trText(`${obl.name}: marcado pendiente.`, `${obl.name}: marked pending.`)
                          : trText(`${obl.name}: pagado y descontado del mes.`, `${obl.name}: paid and deducted from month.`),
                        'success',
                        1800
                      );
                    } catch (err) {
                      showToast(err.message, 'error');
                    }
                  },
                },
                due.isPaid ? trText('Marcar pendiente', 'Mark pending') : trText('Marcar pagado', 'Mark paid')
              )
            )
          );
        })
      );
    })()
    )
  );
}

function buildFixedAndInstallmentsCharts(recurring, installments, obligations = []) {
  const ct = getActiveChartTheme();
  const activeRecurringExp = (recurring || []).filter((r) => r.kind !== 'income');
  const activeRecurringInc = (recurring || []).filter((r) => r.kind === 'income');
  const recFixedMonthly = activeRecurringExp.reduce((s, r) => s + computeMonthlyEquivalentCents(r), 0);
  const fixedIncomeMonthly = activeRecurringInc.reduce((s, r) => s + computeMonthlyEquivalentCents(r), 0);
  const now = new Date();
  const baseYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const oblFixedBaseMonthly = (obligations || [])
    .filter((o) => isObligationIncludedInFixed(o, baseYm))
    .reduce((s, o) => s + Math.max(0, safeInt(o.amount_cents, 0)), 0);
  const fixedMonthly = recFixedMonthly + oblFixedBaseMonthly;
  const pendingInsts = (installments || []).filter(
    (inst) => safeInt(inst.paid_cuotas, 0) < Math.max(1, safeInt(inst.total_cuotas, 1))
  );

  // 1) Proyección próximos 6 meses: Fijos + Boletas activas + Cuotas pendientes
  const months = [];
  for (let m = 0; m < 6; m += 1) {
    const dt = new Date(now.getFullYear(), now.getMonth() + m, 1);
    const ym = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
    const label = `${String(dt.getMonth() + 1).padStart(2, '0')}/${String(dt.getFullYear()).slice(2)}`;
    const oblMonthCents = (obligations || [])
      .filter((o) => isObligationIncludedInFixed(o, ym))
      .reduce((s, o) => s + Math.max(0, safeInt(o.amount_cents, 0)), 0);
    const monthFixed = recFixedMonthly + oblMonthCents;
    let instCents = 0;
    for (const inst of pendingInsts) {
      const remaining = Math.max(0, safeInt(inst.total_cuotas, 1) - safeInt(inst.paid_cuotas, 0));
      if (m < remaining) {
        instCents += safeInt(inst.cuota_cents, 0);
      }
    }
    months.push({ ym, label, fixedCents: monthFixed, instCents, totalCents: monthFixed + instCents });
  }

  const maxProj = getNiceScaleMax(Math.max(10000, ...months.map((m) => m.totalCents)), 10000);
  const W = 540;
  const H = 232;
  const padL = 60;
  const padR = 16;
  const padT = 20;
  const padB = 30;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const colW = plotW / months.length;

  const fixedGrad = nextSvgId('projFixedGrad');
  const instGrad = nextSvgId('projInstGrad');

  const projSvg = svg('svg', {
    class: 'fin-chart-svg',
    width: '100%',
    height: String(H),
    viewBox: `0 0 ${W} ${H}`,
    role: 'img',
    'aria-label': trText('Carga mensual proyectada próximos 6 meses', 'Projected monthly load next 6 months'),
  });

  projSvg.appendChild(
    svg(
      'defs',
      null,
      svg(
        'linearGradient',
        { id: fixedGrad, x1: '0', y1: '0', x2: '0', y2: '1' },
        svg('stop', { offset: '0%', 'stop-color': ct.primaryTop }),
        svg('stop', { offset: '100%', 'stop-color': ct.primaryBot })
      ),
      svg(
        'linearGradient',
        { id: instGrad, x1: '0', y1: '0', x2: '0', y2: '1' },
        svg('stop', { offset: '0%', 'stop-color': ct.warningTop }),
        svg('stop', { offset: '100%', 'stop-color': ct.warning })
      )
    )
  );

  for (const ratio of [0, 0.33, 0.66, 1]) {
    const y = padT + plotH * (1 - ratio);
    projSvg.appendChild(
      svg('line', {
        x1: String(padL),
        y1: y.toFixed(1),
        x2: String(W - padR),
        y2: y.toFixed(1),
        stroke: 'var(--border-hairline)',
        'stroke-width': '1',
        'stroke-dasharray': ratio === 0 ? 'none' : ct.gridDash,
      })
    );
    projSvg.appendChild(
      svg(
        'text',
        {
          x: String(padL - 7),
          y: (y + 3.5).toFixed(1),
          'text-anchor': 'end',
          fill: 'var(--text-muted)',
          'font-size': '9.5',
          'font-family': 'var(--font-mono)',
        },
        formatCompactAxis(Math.round(maxProj * ratio))
      )
    );
  }

  const reduced = isReducedAnim();
  const baseTotal = months[0]?.totalCents || 0;
  months.forEach((m, idx) => {
    const cx = padL + idx * colW + colW * 0.5;
    const barW = Math.min(34, Math.max(18, colW * 0.46));
    const fixedH = m.fixedCents > 0 ? Math.max(3, Math.round((m.fixedCents / maxProj) * plotH)) : 0;
    const instH = m.instCents > 0 ? Math.max(3, Math.round((m.instCents / maxProj) * plotH)) : 0;
    const fixedY = padT + plotH - fixedH;
    const instY = fixedY - instH;

    if (fixedH > 0) {
      const rFixed = svg('rect', {
        x: (cx - barW / 2).toFixed(1),
        y: reduced ? fixedY.toFixed(1) : String(padT + plotH),
        width: barW.toFixed(1),
        height: reduced ? String(fixedH) : '0',
        rx: instH > 0 ? '0' : '4',
        class: 'fin-svg-bar',
        fill: `url(#${fixedGrad})`,
      });
      if (!reduced) {
        rFixed.style.transition = `y 0.45s cubic-bezier(0.22, 1, 0.36, 1) ${idx * 35}ms, height 0.45s cubic-bezier(0.22, 1, 0.36, 1) ${idx * 35}ms`;
        scheduleChartAnim(() => {
          rFixed.setAttribute('y', fixedY.toFixed(1));
          rFixed.setAttribute('height', String(fixedH));
        });
      }
      projSvg.appendChild(rFixed);
    }

    if (instH > 0) {
      const rInst = svg('rect', {
        x: (cx - barW / 2).toFixed(1),
        y: reduced ? instY.toFixed(1) : String(padT + plotH),
        width: barW.toFixed(1),
        height: reduced ? String(instH) : '0',
        rx: '4',
        class: 'fin-svg-bar',
        fill: `url(#${instGrad})`,
      });
      if (!reduced) {
        rInst.style.transition = `y 0.48s cubic-bezier(0.22, 1, 0.36, 1) ${idx * 35 + 40}ms, height 0.48s cubic-bezier(0.22, 1, 0.36, 1) ${idx * 35 + 40}ms`;
        scheduleChartAnim(() => {
          rInst.setAttribute('y', instY.toFixed(1));
          rInst.setAttribute('height', String(instH));
        });
      }
      projSvg.appendChild(rInst);
    }

    const hit = svg('rect', {
      x: (padL + idx * colW).toFixed(1),
      y: String(padT),
      width: colW.toFixed(1),
      height: String(plotH),
      fill: 'transparent',
    });
    hit.style.cursor = 'crosshair';
    const freed = Math.max(0, baseTotal - m.totalCents);
    const tip = h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '2px', fontSize: '11.5px' } },
      h('strong', null, m.ym === baseYm ? `${m.ym} (${trText('Actual', 'Current')})` : m.ym),
      h('span', { style: { color: INK_CYAN } }, `${trText('Fijos:', 'Fixed:')} ${formatMoney(m.fixedCents)}`),
      h('span', { style: { color: INK_AMBER } }, `${trText('Cuotas:', 'Inst.:')} ${formatMoney(m.instCents)}`),
      h('span', { class: 'mono', style: { fontWeight: '700' } }, `Total: ${formatMoney(m.totalCents)}`),
      freed > 0 ? h('span', { style: { color: INK_EMERALD } }, `${trText('Libera', 'Frees')} ${formatMoney(freed)} ${trText('vs hoy', 'vs today')}`) : null
    );
    hit.addEventListener('mouseenter', (ev) => showTooltip(tip, ev.clientX, ev.clientY));
    hit.addEventListener('mousemove', (ev) => moveTooltip(ev.clientX, ev.clientY));
    hit.addEventListener('mouseleave', () => hideTooltip());
    projSvg.appendChild(hit);

    projSvg.appendChild(
      svg(
        'text',
        {
          x: cx.toFixed(1),
          y: String(H - 7),
          'text-anchor': 'middle',
          fill: idx === 0 ? 'var(--text-primary)' : 'var(--text-secondary)',
          'font-size': '10',
          'font-weight': idx === 0 ? '700' : '400',
          'font-family': 'var(--font-mono)',
        },
        m.label
      )
    );
  });

  const buildProjCanvas = (chartH = 215) =>
    buildEChartBars({
      labels: months.map((m) => m.label),
      series: [
        { name: trText('Fijos', 'Fixed'), colorTop: ct.primaryTop || ct.primary, colorBot: ct.primaryBot || ct.primary, data: months.map((m) => m.fixedCents) },
        { name: trText('Cuotas', 'Installments'), colorTop: ct.warningTop || ct.warning, colorBot: ct.warning, data: months.map((m) => m.instCents) },
      ],
      stacked: true,
      height: chartH,
      valueFormatter: (v) => formatMoney(v),
      axisFormatter: (v) => formatCompactAxis(v),
      ariaLabel: trText('Carga Proyectada (6 Meses)', 'Projected Load (6 Months)'),
      theme: ct,
    });

  const projHelp = {
    title: trText('Carga Proyectada (6 Meses)', 'Projected Load (6 Months)'),
    icon: 'bar-chart',
    explanation: trText(
      'Proyecta tus compromisos fijos mensuales más las cuotas pendientes a lo largo de los próximos 6 meses para anticipar cuándo se libera flujo de caja.',
      'Projects monthly fixed bills plus remaining installments across the next 6 months so you can see when cashflow frees up.'
    ),
    formula: `${trText('Compromiso mes actual:', 'Current month load:')} ${formatMoney(baseTotal)}`,
  };

  const projCard = h(
    'div',
    { class: 'fin-chart-card fin-sym-chart-card', 'data-chart-theme-style': ct.style },
    h(
      'div',
      { class: 'fin-chart-head' },
      h(
        'span',
        { class: 'fin-chart-title', style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
        h('span', { style: { color: ct.primary, display: 'inline-flex' } }, financeIconSvg('bar-chart', 14)),
        trText('Carga Proyectada (6 Meses)', 'Projected Load (6 Months)')
      ),
      h(
        'div',
        { class: 'fin-chart-legend' },
        h('span', { class: 'fin-chart-legend-item' }, h('span', { class: 'fin-chart-legend-dot', style: { background: ct.primary } }), trText('Fijos', 'Fixed')),
        h('span', { class: 'fin-chart-legend-item' }, h('span', { class: 'fin-chart-legend-dot', style: { background: ct.warning } }), trText('Cuotas', 'Installments')),
        buildHelpQBtn(projHelp),
        buildChartExpandBtn(trText('Carga Proyectada (6 Meses)', 'Projected Load (6 Months)'), () =>
          h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
            buildProjCanvas(330),
            h(
              'div',
              { class: 'fin-bento-expanded-stats' },
              ...months.map((m) =>
                h(
                  'div',
                  { class: 'fin-bento-expanded-stat' },
                  h('span', { class: 'sub-hint mono' }, m.ym),
                  h('strong', { class: 'mono' }, formatMoney(m.totalCents)),
                  h('span', { class: 'mono sub-hint' }, `${trText('Fijos', 'Fixed')} ${formatMoney(m.fixedCents)} · ${trText('Cuotas', 'Inst.')} ${formatMoney(m.instCents)}`)
                )
              )
            )
          )
        )
      )
    ),
    typeof window !== 'undefined' && window.echarts ? buildProjCanvas(215) : projSvg
  );

  // 2) Donut Fijos vs Cuotas del mes
  const instMonthly = months[0]?.instCents || 0;
  const totalCommit = fixedMonthly + instMonthly;
  const dSize = 148;
  const dCx = 74;
  const dCy = 74;
  const dR = 52;
  const dCirc = 2 * Math.PI * dR;
  const donutSvg = svg('svg', {
    class: 'fin-donut-3d-svg',
    width: String(dSize),
    height: String(dSize),
    viewBox: `0 0 ${dSize} ${dSize}`,
    role: 'img',
    'aria-label': trText('Distribución Fijos vs Cuotas', 'Fixed vs Installments breakdown'),
  });
  donutSvg.appendChild(
    svg('circle', {
      cx: String(dCx),
      cy: String(dCy),
      r: String(dR),
      fill: 'none',
      stroke: 'var(--border-subtle)',
      'stroke-width': '16',
    })
  );
  const donutSlices = [
    { label: `${trText('Gastos Fijos', 'Fixed Expenses')} (${activeRecurringExp.length})`, value: fixedMonthly, color: ct.primary },
    { label: `${trText('Cuotas del Mes', 'Monthly Inst.')} (${pendingInsts.length})`, value: instMonthly, color: ct.warning },
  ];
  let acc = 0;
  if (totalCommit > 0) {
    donutSlices.forEach((sl, sIdx) => {
      if (sl.value <= 0) return;
      const ratio = sl.value / totalCommit;
      const dashLen = ratio * dCirc;
      const arc = svg('circle', {
        cx: String(dCx),
        cy: String(dCy),
        r: String(dR),
        fill: 'none',
        class: 'fin-svg-donut-seg fin-donut-seg-anim',
        style: `animation-delay:${sIdx * 80}ms;transition:stroke-width 0.18s ease;`,
        stroke: sl.color,
        'stroke-width': '16',
        'stroke-dasharray': `${dashLen.toFixed(2)} ${dCirc.toFixed(2)}`,
        'stroke-dashoffset': (-acc * dCirc).toFixed(2),
        transform: `rotate(-90 ${dCx} ${dCy})`,
      });
      arc.addEventListener('mouseenter', (ev) => {
        showTooltip(`${sl.label}: ${formatMoney(sl.value)} (${Math.round(ratio * 100)}%)`, ev.clientX, ev.clientY);
      });
      arc.addEventListener('mousemove', (ev) => moveTooltip(ev.clientX, ev.clientY));
      arc.addEventListener('mouseleave', () => hideTooltip());
      donutSvg.appendChild(arc);
      acc += ratio;
    });
  }
  donutSvg.appendChild(
    svg(
      'text',
      {
        x: String(dCx),
        y: String(dCy - 2),
        'text-anchor': 'middle',
        fill: 'var(--text-primary)',
        'font-size': '11',
        'font-weight': '700',
        'font-family': 'var(--font-mono)',
      },
      formatCompactAxis(totalCommit)
    )
  );
  donutSvg.appendChild(
    svg(
      'text',
      { x: String(dCx), y: String(dCy + 14), 'text-anchor': 'middle', fill: 'var(--text-muted)', 'font-size': '9.5' },
      trText('Compromiso/mes', 'Committed/mo')
    )
  );

  const month5Total = months[5]?.totalCents || 0;
  const reliefTotal = Math.max(0, totalCommit - month5Total);
  const commitHelp = {
    title: trText('Distribución Fijos vs Cuotas', 'Fixed vs Installments Split'),
    icon: 'pie-chart',
    explanation: trText(
      'Desglosa cuánto de tu carga mensual fija proviene de servicios/gastos recurrentes frente a cuotas activas de tarjetas.',
      'Breaks down how much of your fixed monthly burden comes from recurring bills vs active credit card installments.'
    ),
    formula: `${trText('Compromiso total mensual:', 'Total monthly commitment:')} ${formatMoney(totalCommit)}`,
  };
  const donutCard = h(
    'div',
    { class: 'fin-chart-card fin-sym-chart-card', 'data-chart-theme-style': ct.style },
    h(
      'div',
      { class: 'fin-chart-head' },
      h(
        'span',
        { class: 'fin-chart-title', style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
        h('span', { style: { color: ct.warning, display: 'inline-flex' } }, financeIconSvg('pie-chart', 14)),
        trText('Distribución Fijos vs Cuotas', 'Fixed vs Installments Split')
      ),
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '6px' } },
        h('span', { class: 'tag mono' }, formatMoney(totalCommit)),
        buildHelpQBtn(commitHelp),
        buildChartExpandBtn(trText('Distribución Fijos vs Cuotas', 'Fixed vs Installments Split'), () =>
          buildEChartDonut({
            items: donutSlices.map((sl) => ({ label: sl.label, value: sl.value, color: sl.color })),
            centerTitle: formatCompactAxis(totalCommit),
            centerSub: trText('Compromiso/mes', 'Committed/mo'),
            height: 320,
            valueFormatter: (v) => formatMoney(v),
            theme: ct,
          })
        )
      )
    ),
    h(
      'div',
      { style: { display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' } },
      donutSvg,
      h(
        'div',
        { style: { flex: '1', display: 'flex', flexDirection: 'column', gap: '7px', minWidth: '180px' } },
        ...donutSlices.map((sl) => {
          const pct = totalCommit > 0 ? Math.round((sl.value / totalCommit) * 100) : 0;
          return h(
            'div',
            {
              style: {
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '8px',
                padding: '6px 9px',
                borderRadius: '8px',
                background: 'var(--bg-inset)',
              },
            },
            h(
              'span',
              { style: { display: 'inline-flex', alignItems: 'center', gap: '7px', fontSize: '12px', fontWeight: '600' } },
              h('span', { style: { width: '9px', height: '9px', borderRadius: '50%', background: sl.color } }),
              sl.label
            ),
            h('span', { class: 'mono', style: { fontSize: '11.5px', color: 'var(--text-secondary)' } }, `${formatMoney(sl.value)} (${pct}%)`)
          );
        }),
        fixedIncomeMonthly > 0
          ? h('div', { class: 'sub-hint mono' }, `${trText('Ingresos recurrentes:', 'Recurring income:')} +${formatMoney(fixedIncomeMonthly)}/${trText('mes', 'mo')}`)
          : null,
        reliefTotal > 0
          ? h('div', { class: 'tag green mono', style: { alignSelf: 'flex-start' } }, trText(`En 6 meses liberás ${formatMoney(reliefTotal)}/mes`, `In 6 months you free ${formatMoney(reliefTotal)}/mo`))
          : null
      )
    )
  );

  return h('div', { class: 'fin-charts-2x2' }, projCard, donutCard);
}

export function openInvestmentWizardModal(defaultAccId = null, existingInv = null) {
  const tr = store.commandState.treasury;
  const subAccounts = getSubAccounts(tr);
  const isEdit = Boolean(existingInv && existingInv.id);
  const startAcc =
    (isEdit ? existingInv.account_id : null) ||
    defaultAccId ||
    (_selectedAccountFilter !== 'all' ? _selectedAccountFilter : subAccounts[0]?.id || 'Ahorro');
  const bimonCfg = getBimonetaryConfig();

  const detectInitialType = () => {
    if (!isEdit) return 'plazo_fijo';
    const rawAt = String(existingInv.asset_type || '').toLowerCase();
    const rawMode = String(existingInv.mode || '').toLowerCase();
    if (rawAt === 'mp_usd' || (rawMode === 'remunerada' && String(existingInv.currency || '').toUpperCase() === 'USD')) return 'mp_usd';
    if (rawAt === 'mp_ars' || rawMode === 'remunerada') return 'remunerada_ars';
    if (rawAt === 'usd' || String(existingInv.ticker || '').toUpperCase() === 'USD') return 'usd';
    if (rawAt === 'crypto' || rawAt === 'cripto') return 'crypto';
    if (rawMode === 'activos' || ['cedear', 'stock_arg', 'stock_usa', 'bond', 'bono'].includes(rawAt)) return 'cedear';
    return 'plazo_fijo';
  };
  let selectedType = detectInitialType(); // 'usd' | 'mp_usd' | 'remunerada_ars' | 'plazo_fijo' | 'cedear' | 'crypto'

  const typeButtonsWrap = h('div', { class: 'inv-type-grid' });
  const bodyFieldsWrap = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '12px' } });
  const previewBox = h('div', { class: 'inv-preview-box' });

  const typeSpecs = [
    { id: 'mp_usd', icon: 'coin', color: '#22D3EE', label: trText('Dólar Mercado Pago', 'Mercado Pago USD'), sub: trText('Rendimientos diarios en US$', 'Daily USD yield') },
    { id: 'remunerada_ars', icon: 'wallet', color: '#34D399', label: trText('Mercado Pago / Remunerada', 'MP / Yield ARS'), sub: trText('Rendimiento diario en pesos', 'Daily ARS yield') },
    { id: 'usd', icon: 'coin', color: INK_EMERALD, label: trText('Dólares (USD)', 'US Dollars (USD)'), sub: trText('Ahorro en billete o MEP', 'Cash or MEP savings') },
    { id: 'plazo_fijo', icon: 'landmark', color: INK_CYAN, label: trText('Plazo Fijo', 'Term Deposit'), sub: trText('TNA y ganancia al vencer', 'APR & payout at maturity') },
    { id: 'cedear', icon: 'trending', color: '#A78BFA', label: trText('CEDEAR / Acción', 'CEDEAR / Stock'), sub: trText('Tickers en vivo y P&L', 'Live tickers & P&L') },
    { id: 'crypto', icon: 'zap', color: INK_AMBER, label: trText('Cripto', 'Crypto'), sub: 'BTC, ETH, SOL, USDT' },
  ];

  // Shared account selector
  const selAcc = h(
    'select',
    { class: 'select' },
    ...subAccounts.map((a) => h('option', { value: a.id, selected: a.id === startAcc }, a.name))
  );

  // USD fields
  const existingUsdRate = isEdit && selectedType === 'usd'
    ? safeNum(existingInv.last_price, safeInt(existingInv.current_price_cents, 0) / 100 || bimonCfg.usdRate)
    : bimonCfg.usdRate;
  const inUsdQty = h('input', {
    type: 'number',
    class: 'input mono',
    step: 'any',
    min: '0.01',
    value: isEdit && selectedType === 'usd' ? String(safeNum(existingInv.units ?? existingInv.quantity, 0) || '') : '',
    placeholder: trText('Ej. 250', 'e.g. 250'),
  });
  const inUsdRate = h('input', {
    type: 'number',
    class: 'input mono',
    step: '0.01',
    min: '0.01',
    value: String(Math.round(existingUsdRate * 100) / 100),
    placeholder: trText('Cotización $', 'Rate $'),
  });
  const inUsdName = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '60',
    value: isEdit && selectedType === 'usd' ? (existingInv.title || existingInv.name || trText('Reserva USD', 'USD Reserve')) : trText('Reserva USD', 'USD Reserve'),
    placeholder: trText('Ej. Dólar MEP / Billete', 'e.g. MEP / Cash USD'),
  });

  // Plazo Fijo fields
  const inPfName = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '60',
    value: isEdit && selectedType === 'plazo_fijo' ? (existingInv.title || existingInv.name || '') : '',
    placeholder: trText('Ej. Plazo Fijo Galicia', 'e.g. Bank Term Deposit'),
  });
  const inPfCap = createMiniCalcInput(
    isEdit && selectedType === 'plazo_fijo' ? centsToInputStr(safeInt(existingInv.capital_cents ?? existingInv.principal_cents, 0)) : '',
    trText('Ej. 500000 o 300000+200000', 'e.g. 500000 or 300000+200000')
  );
  const inPfTna = h('input', {
    type: 'number',
    class: 'input mono',
    step: '0.1',
    min: '0.1',
    max: '1000',
    value: String(isEdit && selectedType === 'plazo_fijo' ? safeNum(existingInv.tna ?? existingInv.rate_pct, 35) : 35),
  });
  const inPfDays = h('input', {
    type: 'number',
    class: 'input mono',
    min: '1',
    max: '3650',
    value: String(isEdit && selectedType === 'plazo_fijo' ? safeInt(existingInv.term_days ?? existingInv.days, 30) : 30),
  });

  // CEDEAR / Crypto fields
  const editBuyCents = isEdit ? safeInt(existingInv.buy_price_cents, Math.round(safeNum(existingInv.avg_buy_price, 0) * 100)) : 0;
  const editCurrCents = isEdit ? safeInt(existingInv.current_price_cents, Math.round(safeNum(existingInv.last_price, 0) * 100)) : 0;
  const inAssetTicker = h('input', {
    type: 'text',
    class: 'input mono',
    maxlength: '20',
    value: isEdit && (selectedType === 'cedear' || selectedType === 'crypto') ? (existingInv.ticker || existingInv.title || existingInv.name || '') : '',
    placeholder: trText('Ej. AAPL', 'e.g. AAPL'),
  });
  const inAssetQty = h('input', {
    type: 'number',
    class: 'input mono',
    step: 'any',
    min: '0.000001',
    value: isEdit && (selectedType === 'cedear' || selectedType === 'crypto') ? String(safeNum(existingInv.units ?? existingInv.quantity, 0) || '') : '',
    placeholder: trText('Ej. 5', 'e.g. 5'),
  });
  const inAssetBuy = h('input', {
    type: 'text',
    class: 'input mono',
    value: isEdit && editBuyCents > 0 && (selectedType === 'cedear' || selectedType === 'crypto') ? centsToInputStr(editBuyCents) : '',
    placeholder: trText('Precio unitario ($)', 'Unit price ($)'),
  });
  const inAssetCurr = h('input', {
    type: 'text',
    class: 'input mono',
    value: isEdit && editCurrCents > 0 && (selectedType === 'cedear' || selectedType === 'crypto') ? centsToInputStr(editCurrCents) : '',
    placeholder: trText('Auto (cotización viva)', 'Auto (live quote)'),
  });
  let quoteBusy = false;

  const updatePreview = () => {
    clear(previewBox);
    previewBox.classList.remove('is-warning', 'is-invalid');
    if (selectedType === 'usd') {
      const qty = Math.max(0, safeNum(inUsdQty.value, 0));
      const rate = Math.max(0, safeNum(inUsdRate.value, bimonCfg.usdRate));
      const arsCents = Math.round(qty * rate * 100);
      previewBox.appendChild(
        h(
          'div',
          { class: 'inv-preview-row' },
          h('span', null, `${trText('Tenencia:', 'Holdings:')} ${formatUnits(qty)} USD × $${rate.toLocaleString(getLocaleCode())}`),
          h('span', { class: 'inv-preview-val mono' }, qty > 0 ? formatMoney(arsCents) : '$0')
        )
      );
      return;
    }
    if (selectedType === 'mp_usd' || selectedType === 'remunerada_ars') {
      const isUsdYield = selectedType === 'mp_usd';
      const capCents = parseCalculatorToCents(inPfCap.input.value) || 0;
      const tna = Math.max(0, safeNum(inPfTna.value, isUsdYield ? 2.5 : 32));
      const dailyRate = tna / 100 / 365;
      const dailyNative = Math.round(capCents * dailyRate);
      const monthlyNative = Math.round(capCents * (Math.pow(1 + dailyRate, 30) - 1));
      const yearlyNative = Math.round(capCents * (Math.pow(1 + dailyRate, 365) - 1));
      const fmtNative = (c) => (isUsdYield ? formatUsdCents(c) : formatMoney(c));
      if (capCents <= 0) {
        previewBox.appendChild(
          h(
            'div',
            { class: 'sub-hint' },
            isUsdYield
              ? trText('Ingresá tu saldo en Dólar Mercado Pago (US$) y la TNA anual (%) para calcular rendimientos diarios y mensuales en dólares.', 'Enter Mercado Pago USD balance and annual APR (%) to compute daily & monthly USD yields.')
              : trText('Ingresá tu saldo remunerado en pesos ($) y la TNA anual (%) para calcular rendimientos diarios compuestos.', 'Enter ARS yield balance and annual APR (%) to compute compound daily yields.')
          )
        );
        return;
      }
      previewBox.appendChild(
        h(
          'div',
          { class: 'inv-preview-row' },
          h('span', null, `${trText('Rendimiento diario estimado', 'Est. daily yield')} (${tna}% TNA)`),
          h('span', { class: 'mono', style: { fontWeight: '700', color: INK_EMERALD } }, `+${fmtNative(dailyNative)}/${trText('día', 'day')}`)
        )
      );
      previewBox.appendChild(
        h(
          'div',
          { class: 'inv-preview-row' },
          h('span', null, trText('Rendimiento mensual (30d compuesto)', 'Monthly yield (30d compound)')),
          h('span', { class: 'inv-preview-val mono' }, `+${fmtNative(monthlyNative)}`)
        )
      );
      previewBox.appendChild(
        h(
          'div',
          { class: 'inv-preview-row' },
          h('span', null, isUsdYield ? trText('Equivalente mensual en pesos', 'Monthly ARS equivalent') : trText('Proyección anual (365d)', 'Annual projection (365d)')),
          h(
            'span',
            { class: 'mono', style: { fontWeight: '600', color: INK_CYAN } },
            isUsdYield
              ? `≈ +${formatMoney(Math.round(monthlyNative * Math.max(1, bimonCfg.usdRate)))} · +${fmtNative(yearlyNative)}/año`
              : `+${fmtNative(yearlyNative)}/${trText('año', 'yr')}`
          )
        )
      );
      return;
    }
    if (selectedType === 'plazo_fijo') {
      const capCents = parseCalculatorToCents(inPfCap.input.value) || 0;
      const tna = Math.max(0, safeNum(inPfTna.value, 0));
      const days = Math.max(1, safeInt(inPfDays.value, 30));
      const profitCents = Math.round(capCents * (tna / 100 / 365) * days);
      const dailyCents = Math.round(profitCents / days);
      const maturityDate = addDaysIso(todayIsoDate(), days);
      if (capCents <= 0) {
        previewBox.appendChild(
          h('div', { class: 'sub-hint' }, trText('Ingresá Capital ($), TNA % y Días para ver ganancia y vencimiento en tiempo real.', 'Enter Principal ($), APR % and Days to preview payout and maturity in real time.'))
        );
        return;
      }
      previewBox.appendChild(
        h(
          'div',
          { class: 'inv-preview-row' },
          h('span', null, `${trText('Interés diario estimado', 'Est. daily interest')} (+${tna}% TNA)`),
          h('span', { class: 'mono', style: { fontWeight: '700', color: INK_CYAN } }, `+${formatMoney(dailyCents)}/${trText('día', 'day')}`)
        )
      );
      previewBox.appendChild(
        h(
          'div',
          { class: 'inv-preview-row' },
          h('span', null, `${trText('Ganancia al vencer', 'Payout at maturity')} (${days} ${trText('días', 'days')} · ${maturityDate})`),
          h('span', { class: 'inv-preview-val mono' }, `+${formatMoney(profitCents)}`)
        )
      );
      previewBox.appendChild(
        h(
          'div',
          { class: 'inv-preview-row' },
          h('span', null, trText('Total estimado al vencimiento', 'Est. total at maturity')),
          h('strong', { class: 'mono', style: { color: 'var(--text-primary)' } }, formatMoney(capCents + profitCents))
        )
      );
      return;
    }
    // CEDEAR / Crypto
    const qty = Math.max(0, safeNum(inAssetQty.value, 0));
    const currCents = parseCalculatorToCents(inAssetCurr.value) || parseCalculatorToCents(inAssetBuy.value) || 0;
    const buyCents = parseCalculatorToCents(inAssetBuy.value) || currCents;
    const valCents = Math.round(qty * currCents);
    const costCents = Math.round(qty * buyCents);
    const pnl = valCents - costCents;
    previewBox.appendChild(
      h(
        'div',
        { class: 'inv-preview-row' },
        h('span', null, `${inAssetTicker.value.trim().toUpperCase() || 'Ticker'} (${formatUnits(qty)} u.)`),
        h('span', { class: 'inv-preview-val mono' }, qty > 0 && valCents > 0 ? formatMoney(valCents) : '—')
      )
    );
    if (qty > 0 && costCents > 0) {
      previewBox.appendChild(
        h(
          'div',
          { class: 'inv-preview-row' },
          h('span', null, trText('Resultado estimado', 'Estimated P&L')),
          h('span', { class: 'mono', style: { color: pnl >= 0 ? INK_EMERALD : INK_DANGER, fontWeight: '700' } }, `${pnl >= 0 ? '+' : ''}${formatMoney(pnl)}`)
        )
      );
    }
  };

  const fetchLiveTicker = async (forcedTicker = null) => {
    if (quoteBusy) return;
    const tk = (forcedTicker || inAssetTicker.value || '').trim().toUpperCase();
    if (!tk) {
      showToast(trText('Elegí o escribí un ticker primero.', 'Pick or type a ticker first.'), 'info');
      return;
    }
    inAssetTicker.value = tk;
    quoteBusy = true;
    try {
      const kindLabel = selectedType === 'crypto' ? 'Cripto' : 'CEDEAR';
      const q = await fetchQuoteForAsset(kindLabel, tk);
      if (q && q.priceCents > 0) {
        inAssetCurr.value = centsToInputStr(q.priceCents);
        if (!inAssetBuy.value.trim()) inAssetBuy.value = centsToInputStr(q.priceCents);
        updatePreview();
        showToast(`${tk} ${trText('cotización live:', 'live quote:')} ${formatMoney(q.priceCents)}`, 'success', 2000);
      } else {
        showToast(trText(`No se pudo obtener cotización live de ${tk}; ingresá el precio manual.`, `Could not fetch live quote for ${tk}; enter price manually.`), 'info');
      }
    } catch (err) {
      showToast(err?.message || trText('Error consultando cotización.', 'Error fetching quote.'), 'error');
    } finally {
      quoteBusy = false;
    }
  };

  const renderWizardStep = () => {
    clear(typeButtonsWrap);
    typeSpecs.forEach((sp) => {
      const btn = h(
        'button',
        {
          type: 'button',
          class: `inv-type-btn${selectedType === sp.id ? ' active' : ''}`,
          onClick: () => {
            selectedType = sp.id;
            renderWizardStep();
          },
        },
        h('span', { class: 'inv-type-icon', style: { color: sp.color, display: 'inline-flex' } }, financeIconSvg(sp.icon, 18)),
        h('span', { class: 'inv-type-label' }, sp.label),
        h('span', { class: 'inv-type-sub' }, sp.sub)
      );
      typeButtonsWrap.appendChild(btn);
    });

    clear(bodyFieldsWrap);

    if (selectedType === 'usd') {
      const livePick = async (src) => {
        try {
          if (!_marketState.dollars) {
            const d = await callFetchMarketData('dollars');
            if (d) _marketState.dollars = d;
          }
          const v = extractQuoteValueForSource(_marketState.dollars?.quotes, src);
          if (v > 0) {
            inUsdRate.value = String(v);
            updatePreview();
            showToast(`${trText('Cotización', 'Rate')} ${getTcSourceLabel(src)}: $${v}`, 'success', 1800);
          } else {
            showToast(trText('Cotización en vivo no disponible sin conexión.', 'Live quote unavailable offline.'), 'info');
          }
        } catch (err) {
          showToast(err?.message || trText('Error consultando dólar.', 'Error fetching USD rate.'), 'error');
        }
      };

      bodyFieldsWrap.appendChild(
        h(
          'div',
          { class: 'inv-ticker-chips' },
          ...[
            ['blue', 'Live Blue'],
            ['mep', 'Live MEP'],
            ['oficial', trText('Live Oficial', 'Live Official')],
          ].map(([k, lbl]) =>
            h('button', { type: 'button', class: 'inv-ticker-chip', onClick: () => livePick(k) }, financeIconSvg('refresh', 11), ` ${lbl}`)
          )
        )
      );
      bodyFieldsWrap.appendChild(
        h(
          'div',
          { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '10px' } },
          h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Cantidad USD', 'USD Amount')), inUsdQty),
          h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Cotización ARS/USD', 'ARS/USD Rate')), inUsdRate),
          h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Cuenta', 'Account')), selAcc),
          h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Etiqueta', 'Label')), inUsdName)
        )
      );
    } else if (selectedType === 'mp_usd' || selectedType === 'remunerada_ars') {
      const isUsdYield = selectedType === 'mp_usd';
      if (!isEdit) {
        if (!inPfName.value.trim() || inPfName.value === 'Plazo Fijo' || inPfName.value === 'Dólar Mercado Pago' || inPfName.value === 'Mercado Pago Rendimientos') {
          inPfName.value = isUsdYield ? trText('Dólar Mercado Pago', 'Mercado Pago USD') : trText('Mercado Pago Rendimientos', 'Mercado Pago ARS Yield');
        }
        const curTnaVal = safeNum(inPfTna.value, 0);
        if (isUsdYield && curTnaVal > 15) inPfTna.value = '2.5';
        if (!isUsdYield && curTnaVal < 10) inPfTna.value = '32';
      }
      bodyFieldsWrap.appendChild(
        h(
          'div',
          { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '10px' } },
          h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Nombre / Billetera', 'Name / Wallet')), inPfName),
          h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, isUsdYield ? trText('Saldo invertido (US$)', 'Invested balance (USD)') : trText('Saldo invertido ($ ARS)', 'Invested balance (ARS)')), inPfCap.input, inPfCap.preview),
          h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('TNA Rendimiento (% anual)', 'Yield APR (% annual)')), inPfTna),
          h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Cuenta asociada', 'Linked account')), selAcc)
        )
      );
    } else if (selectedType === 'plazo_fijo') {
      bodyFieldsWrap.appendChild(
        h(
          'div',
          { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '10px' } },
          h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Banco / Nombre', 'Bank / Name')), inPfName),
          h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Capital ($)', 'Principal ($)')), inPfCap.input, inPfCap.preview),
          h(
            'label',
            { class: 'inspector-field' },
            h(
              'span',
              { class: 'inspector-label', style: { display: 'inline-flex', alignItems: 'center', gap: '4px' } },
              trText('TNA (%)', 'APR (%)'),
              buildHelpQBtn({
                title: trText('¿Qué es la TNA (%) del Plazo Fijo?', 'What is APR / TNA (%) on a Term Deposit?'),
                subtitle: trText('Tasa Nominal Anual del banco', 'Annual Nominal Rate shown by your bank'),
                explanation: trText(
                  'Es la tasa anual de referencia que informa tu banco al constituir un Plazo Fijo. Al ingresar el capital, el plazo en días (30, 60, 90...) y esta TNA, AEGIS calcula los intereses exactos que vas a cobrar al vencimiento.',
                  'The annual reference rate quoted by your bank when opening a term deposit. Enter your principal, term in days (30, 60, 90...), and this APR so AEGIS calculates your exact maturity payout.'
                ),
                formula: trText('Cálculo diario: Capital × (TNA / 100) × (Días / 365).', 'Daily formula: Principal × (APR / 100) × (Days / 365).'),
                tooltip: trText('¿Cómo se calcula el interés?', 'How is interest calculated?'),
              })
            ),
            inPfTna
          ),
          h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Cuenta', 'Account')), selAcc)
        )
      );
      const dayChips = [30, 60, 90, 180];
      bodyFieldsWrap.appendChild(
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
          h('span', { class: 'inspector-label' }, trText('Plazo (días):', 'Term (days):')),
          ...dayChips.map((d) =>
            h(
              'button',
              {
                type: 'button',
                class: `inv-ticker-chip${safeInt(inPfDays.value, 30) === d ? ' active' : ''}`,
                onClick: () => {
                  inPfDays.value = String(d);
                  updatePreview();
                  renderWizardStep();
                },
              },
              `${d} ${trText('días', 'days')}`
            )
          ),
          h('div', { style: { width: '96px' } }, inPfDays)
        )
      );
    } else {
      const chips =
        selectedType === 'cedear'
          ? ['AAPL', 'SPY', 'MELI', 'GGAL', 'KO', 'NVDA', 'YPFD']
          : ['BTC', 'ETH', 'SOL', 'USDT'];
      const curTk = inAssetTicker.value.trim().toUpperCase();
      bodyFieldsWrap.appendChild(
        h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
          h('span', { class: 'inspector-label' }, selectedType === 'cedear' ? trText('Tickers populares (clic autocompleta en vivo)', 'Popular tickers (click to autofill live)') : trText('Cripto rápidas (CoinGecko Live)', 'Quick crypto (CoinGecko Live)')),
          h(
            'div',
            { class: 'inv-ticker-chips' },
            ...chips.map((tk) =>
              h(
                'button',
                {
                  type: 'button',
                  class: `inv-ticker-chip${curTk === tk ? ' active' : ''}`,
                  onClick: () => {
                    inAssetTicker.value = tk;
                    renderWizardStep();
                    fetchLiveTicker(tk);
                  },
                },
                tk
              )
            )
          )
        )
      );
      bodyFieldsWrap.appendChild(
        h(
          'div',
          { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px' } },
          h(
            'label',
            { class: 'inspector-field' },
            h('span', { class: 'inspector-label' }, 'Ticker'),
            h(
              'div',
              { style: { display: 'flex', gap: '6px' } },
              inAssetTicker,
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-sm',
                  title: trText('Autocompletar cotización actual en vivo', 'Autofill current live quote'),
                  onClick: () => fetchLiveTicker(),
                },
                'Live'
              )
            )
          ),
          h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Cantidad', 'Quantity')), inAssetQty),
          h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Precio compra ($)', 'Buy price ($)')), inAssetBuy),
          h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Cotización actual ($)', 'Current quote ($)')), inAssetCurr),
          h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Cuenta', 'Account')), selAcc)
        )
      );
    }

    updatePreview();
  };

  [inUsdQty, inUsdRate, inPfCap.input, inPfTna, inPfDays, inAssetTicker, inAssetQty, inAssetBuy, inAssetCurr].forEach((el) =>
    el.addEventListener('input', updatePreview)
  );
  renderWizardStep();

  const submitWizard = async () => {
    try {
      if (selectedType === 'usd') {
        const qty = safeNum(inUsdQty.value, 0);
        const rate = safeNum(inUsdRate.value, bimonCfg.usdRate);
        if (qty <= 0 || rate <= 0) {
          showToast(trText('Ingresá una cantidad USD y cotización válidas.', 'Enter a valid USD quantity and rate.'), 'error');
          return;
        }
        const priceCents = Math.round(rate * 100);
        const title = inUsdName.value.trim() || trText('Dólares (USD)', 'US Dollars (USD)');
        await dispatchAction('treasury.invest.save', {
          ...(isEdit ? { id: existingInv.id } : {}),
          asset_type: 'usd',
          mode: 'activos',
          title,
          name: title,
          ticker: 'USD',
          account_id: selAcc.value,
          currency: 'USD',
          units: qty,
          quantity: qty,
          avg_buy_price: Number(rate.toFixed(2)),
          last_price: Number(rate.toFixed(2)),
          buy_price_cents: priceCents,
          current_price_cents: priceCents,
          capital_cents: Math.round(qty * priceCents),
          start_date: isEdit ? (existingInv.start_date || todayIsoDate()) : todayIsoDate(),
        });
        closeModal();
        showToast(
          isEdit
            ? trText(`Tenencia "${title}" actualizada (${formatUnits(qty)} USD).`, `Holding "${title}" updated (${formatUnits(qty)} USD).`)
            : trText(`${formatUnits(qty)} USD agregados al portafolio.`, `${formatUnits(qty)} USD added to portfolio.`),
          'success'
        );
        return;
      }

        if (selectedType === 'mp_usd' || selectedType === 'remunerada_ars') {
        const isUsdYield = selectedType === 'mp_usd';
        const title = inPfName.value.trim() || (isUsdYield ? trText('Dólar Mercado Pago', 'Mercado Pago USD') : trText('Mercado Pago Rendimientos', 'Mercado Pago ARS Yield'));
        const capCents = parseCalculatorToCents(inPfCap.input.value);
        const tna = safeNum(inPfTna.value, isUsdYield ? 2.5 : 32);
        if (!capCents || tna <= 0) {
          showToast(trText('Completá el saldo invertido y la TNA (%) positivos.', 'Enter positive balance and APR (%).'), 'error');
          return;
        }
        const startIso = isEdit ? (existingInv.start_date || todayIsoDate()) : todayIsoDate();
        await dispatchAction('treasury.invest.save', {
          ...(isEdit ? { id: existingInv.id, credited: Boolean(existingInv.credited), redeemed: Boolean(existingInv.redeemed) } : {}),
          asset_type: isUsdYield ? 'mp_usd' : 'mp_ars',
          mode: 'remunerada',
          title,
          name: title,
          account_id: selAcc.value,
          currency: isUsdYield ? 'USD' : 'ARS',
          capital_cents: capCents,
          tna,
          rate_pct: tna,
          rate_period: 'tna',
          term_days: 365,
          start_date: startIso,
          maturity_date: addDaysIso(startIso, 365),
        });
        closeModal();
        showToast(
          isEdit
            ? trText(`"${title}" actualizado.`, `"${title}" updated.`)
            : trText(`"${title}" guardado con rendimiento diario (${tna}% TNA).`, `"${title}" saved with daily yield (${tna}% APR).`),
          'success'
        );
        return;
      }
    if (selectedType === 'plazo_fijo') {
        const title = inPfName.value.trim() || trText('Plazo Fijo', 'Term Deposit');
        const capCents = parseCalculatorToCents(inPfCap.input.value);
        const tna = safeNum(inPfTna.value, 0);
        const days = Math.max(1, Math.min(3650, safeInt(inPfDays.value, 30)));
        if (!capCents || tna <= 0) {
          showToast(trText('Completá Capital ($) y TNA (%) positivos.', 'Enter positive Principal ($) and APR (%).'), 'error');
          return;
        }
        const startIso = isEdit ? (existingInv.start_date || todayIsoDate()) : todayIsoDate();
        await dispatchAction('treasury.invest.save', {
          ...(isEdit ? { id: existingInv.id, credited: Boolean(existingInv.credited), redeemed: Boolean(existingInv.redeemed) } : {}),
          asset_type: isEdit && existingInv.asset_type ? existingInv.asset_type : 'plazo_fijo',
          mode: isEdit && existingInv.mode === 'remunerada' ? 'remunerada' : 'plazo_fijo',
          title,
          name: title,
          account_id: selAcc.value,
          currency: 'ARS',
          capital_cents: capCents,
          tna,
          rate_pct: tna,
          rate_period: isEdit ? (existingInv.rate_period || 'tna') : 'tna',
          term_days: days,
          start_date: startIso,
          maturity_date: addDaysIso(startIso, days),
        });
        closeModal();
        showToast(isEdit ? trText(`"${title}" actualizado.`, `"${title}" updated.`) : trText(`Plazo Fijo "${title}" creado.`, `Term Deposit "${title}" created.`), 'success');
        return;
      }

      // CEDEAR or Crypto
      const tk = inAssetTicker.value.trim().toUpperCase();
      const qty = safeNum(inAssetQty.value, 0);
      let currCents = parseCalculatorToCents(inAssetCurr.value);
      let buyCents = parseCalculatorToCents(inAssetBuy.value);
      if (!tk || qty <= 0) {
        showToast(trText('Ingresá Ticker y Cantidad positiva.', 'Enter Ticker and positive Quantity.'), 'error');
        return;
      }
      if (!currCents && !buyCents) {
        const q = await fetchQuoteForAsset(selectedType === 'crypto' ? 'Cripto' : 'CEDEAR', tk);
        if (q?.priceCents > 0) {
          currCents = q.priceCents;
          buyCents = q.priceCents;
        }
      }
      const effectiveBuy = buyCents || currCents;
      const effectiveCurr = currCents || buyCents;
      if (!effectiveBuy || !effectiveCurr) {
        showToast(trText('Ingresá un precio o pulsá Live para cotizar.', 'Enter a price or click Live to fetch quote.'), 'error');
        return;
      }
      const avgBuy = Number((effectiveBuy / 100).toFixed(4));
      const lastPr = Number((effectiveCurr / 100).toFixed(4));
      await dispatchAction('treasury.invest.save', {
        ...(isEdit ? { id: existingInv.id } : {}),
        asset_type: selectedType === 'crypto' ? 'crypto' : (isEdit && existingInv.asset_type ? existingInv.asset_type : 'cedear'),
        mode: 'activos',
        title: tk,
        name: tk,
        ticker: tk,
        account_id: selAcc.value,
        currency: selectedType === 'crypto' ? 'USD' : 'ARS',
        units: qty,
        quantity: qty,
        avg_buy_price: avgBuy,
        last_price: lastPr,
        buy_price_cents: effectiveBuy,
        current_price_cents: effectiveCurr,
        capital_cents: Math.round(qty * effectiveBuy),
        start_date: isEdit ? (existingInv.start_date || todayIsoDate()) : todayIsoDate(),
        sparkline: isEdit && Array.isArray(existingInv.sparkline) && existingInv.sparkline.length > 1
          ? [...existingInv.sparkline.slice(-14), lastPr]
          : [avgBuy, (avgBuy + lastPr) / 2, lastPr],
      });
      closeModal();
      showToast(isEdit ? trText(`${tk} actualizado.`, `${tk} updated.`) : trText(`${tk} agregado al portafolio.`, `${tk} added to portfolio.`), 'success');
    } catch (err) {
      showToast(err?.message || trText('Error guardando inversión.', 'Error saving investment.'), 'error');
    }
  };

  openModal({
    title: isEdit
      ? trText(`Editar ahorro / inversión: ${existingInv.title || existingInv.name || ''}`, `Edit investment: ${existingInv.title || existingInv.name || ''}`)
      : trText('Asistente de Ahorro e Inversión', 'Savings & Investment Assistant'),
    width: '680px',
    body: h('div', { class: 'inv-wizard' }, typeButtonsWrap, bodyFieldsWrap, previewBox),
    footer: [
      h('button', { type: 'button', class: 'btn', onClick: () => closeModal() }, trText('Cancelar', 'Cancel')),
      h('button', { type: 'button', class: 'btn btn-primary', onClick: submitWizard }, financeIconSvg(isEdit ? 'check' : 'plus', 13), isEdit ? trText('Guardar cambios', 'Save changes') : trText('Guardar Inversión', 'Save Investment')),
    ],
  });
}

function openAdjustInvestmentModal(inv, initialOp = 'deposit') {
  const isAsset = isAssetInvestment(inv);
  const rawType = String(inv?.asset_type || '').toLowerCase();
  const title = inv?.title || inv?.name || inv?.ticker || trText('Inversión', 'Investment');
  const currentUnits = safeNum(inv?.units ?? inv?.quantity, 0);
  const currentCapCents = safeInt(inv?.capital_cents ?? inv?.principal_cents, 0);
  const unitCents = safeInt(inv?.current_price_cents, safeInt(inv?.buy_price_cents, Math.round(safeNum(inv?.last_price, 0) * 100)));

  let opMode = initialOp === 'withdraw' ? 'withdraw' : 'deposit';
  const btnDep = h('button', { type: 'button', class: `fin-subtab-btn${opMode === 'deposit' ? ' active' : ''}` }, '+ ', trText('Aportar / Agregar', 'Deposit / Add'));
  const btnWit = h('button', { type: 'button', class: `fin-subtab-btn${opMode === 'withdraw' ? ' active' : ''}` }, '− ', trText('Retirar', 'Withdraw'));

  const syncBtns = () => {
    btnDep.classList.toggle('active', opMode === 'deposit');
    btnWit.classList.toggle('active', opMode === 'withdraw');
  };
  btnDep.addEventListener('click', () => { opMode = 'deposit'; syncBtns(); });
  btnWit.addEventListener('click', () => { opMode = 'withdraw'; syncBtns(); });

  const inDelta = isAsset
    ? h('input', { type: 'number', class: 'input mono', step: 'any', min: '0.000001', placeholder: rawType === 'usd' ? trText('Ej. 100 (USD)', 'e.g. 100 (USD)') : trText('Cantidad de unidades', 'Number of units') })
    : createMiniCalcInput('', trText('Ej. 50000', 'e.g. 50000'));
  const deltaEl = isAsset ? inDelta : inDelta.input;
  const chkSyncTx = h('input', { type: 'checkbox', checked: false });

  openModal({
    title: trText(`Ajustar capital · ${title}`, `Adjust capital · ${title}`),
    width: '460px',
    body: h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
      h(
        'div',
        { class: 'inv-preview-box' },
        h('div', { class: 'inv-preview-row' },
          h('span', null, trText('Tenencia actual:', 'Current balance:')),
          h('strong', { class: 'mono' }, isAsset ? `${formatUnits(currentUnits)} ${rawType === 'usd' ? 'USD' : 'u.'}` : formatMoney(currentCapCents))
        )
      ),
      h('div', { style: { display: 'flex', gap: '8px' } }, btnDep, btnWit),
      h(
        'label',
        { class: 'inspector-field' },
        h('span', { class: 'inspector-label' }, isAsset ? (rawType === 'usd' ? trText('Cantidad USD a aportar / retirar', 'USD amount to add / withdraw') : trText('Unidades a aportar / retirar', 'Units to add / withdraw')) : trText('Monto en pesos ($)', 'Amount ($)')),
        deltaEl,
        !isAsset ? inDelta.preview : null
      ),
      h(
        'label',
        { class: 'sub-hint', style: { display: 'inline-flex', alignItems: 'center', gap: '7px', cursor: 'pointer' } },
        chkSyncTx,
        h('span', null, trText('Impactar también como ingreso/egreso en la cuenta vinculada', 'Also record as cashflow in the linked account'))
      )
    ),
    footer: [
      h('button', { type: 'button', class: 'btn', onClick: () => closeModal() }, trText('Cancelar', 'Cancel')),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-primary',
          onClick: async () => {
            try {
              const sign = opMode === 'withdraw' ? -1 : 1;
              if (isAsset) {
                const delta = safeNum(inDelta.value, 0);
                if (delta <= 0) {
                  showToast(trText('Ingresá una cantidad positiva.', 'Enter a positive quantity.'), 'error');
                  return;
                }
                const nextUnits = Number((currentUnits + sign * delta).toFixed(6));
                if (nextUnits < 0) {
                  showToast(trText('No podés retirar más unidades de las que tenés.', 'Cannot withdraw more units than held.'), 'error');
                  return;
                }
                await dispatchAction('treasury.invest.save', {
                  id: inv.id,
                  asset_type: inv.asset_type || 'usd',
                  units: nextUnits,
                  quantity: nextUnits,
                  capital_cents: Math.round(nextUnits * Math.max(0, unitCents)),
                });
                if (chkSyncTx.checked && unitCents > 0) {
                  const txCents = Math.round(delta * unitCents);
                  await dispatchAction('treasury.save_tx', {
                    kind: opMode === 'withdraw' ? 'income' : 'expense',
                    amount_cents: txCents,
                    category: 'investment',
                    account_id: inv.account_id || 'Ahorro',
                    concept: formatConceptWithAccount(inv.account_id || 'Ahorro', `${opMode === 'withdraw' ? trText('Retiro', 'Withdrawal') : trText('Aporte', 'Deposit')} ${title}`),
                    date: todayIsoDate(),
                  });
                }
              } else {
                const deltaCents = parseCalculatorToCents(inDelta.input.value);
                if (!deltaCents || deltaCents <= 0) {
                  showToast(trText('Ingresá un monto positivo válido.', 'Enter a valid positive amount.'), 'error');
                  return;
                }
                const nextCap = currentCapCents + sign * deltaCents;
                if (nextCap < 0) {
                  showToast(trText('No podés retirar más capital del invertido.', 'Cannot withdraw more capital than invested.'), 'error');
                  return;
                }
                await dispatchAction('treasury.invest.save', {
                  id: inv.id,
                  asset_type: inv.asset_type || inv.mode || 'plazo_fijo',
                  capital_cents: nextCap,
                });
                if (chkSyncTx.checked) {
                  await dispatchAction('treasury.save_tx', {
                    kind: opMode === 'withdraw' ? 'income' : 'expense',
                    amount_cents: deltaCents,
                    category: 'investment',
                    account_id: inv.account_id || 'Ahorro',
                    concept: formatConceptWithAccount(inv.account_id || 'Ahorro', `${opMode === 'withdraw' ? trText('Retiro', 'Withdrawal') : trText('Aporte', 'Deposit')} ${title}`),
                    date: todayIsoDate(),
                  });
                }
              }
              closeModal();
              showToast(
                opMode === 'withdraw' ? trText('Retiro aplicado a la inversión.', 'Withdrawal applied.') : trText('Aporte agregado al ahorro/inversión.', 'Deposit added to investment.'),
                'success'
              );
            } catch (err) {
              showToast(err?.message || trText('Error ajustando inversión.', 'Error adjusting investment.'), 'error');
            }
          },
        },
        trText('Aplicar ajuste', 'Apply adjustment')
      ),
    ],
  });
}

function renderInvestmentsPortfolioSection(tr, subAccounts, allInvestments, scopedInvestments, container, tabParams) {
  const defaultAcc = _selectedAccountFilter !== 'all' ? _selectedAccountFilter : subAccounts[0]?.id || 'Ahorro';
  const accountBalances = {};
  for (const acc of subAccounts) {
    accountBalances[acc.id] = safeInt(acc.initial_cents, 0);
  }
  for (const tx of (tr?.transactions || []).filter((t) => t && !t.deleted_at)) {
    const amt = safeInt(tx.amount_cents, 0);
    const { account } = extractTxAccount(tx, subAccounts);
    if (tx.kind === 'transfer') {
      accountBalances[account] = (accountBalances[account] || 0) - amt;
      if (tx.target_account_id) {
        accountBalances[tx.target_account_id] = (accountBalances[tx.target_account_id] || 0) + amt;
      }
    } else if (tx.kind === 'income') {
      accountBalances[account] = (accountBalances[account] || 0) + amt;
    } else if (tx.kind === 'expense') {
      accountBalances[account] = (accountBalances[account] || 0) - amt;
    }
  }
  const assetItems = scopedInvestments.filter((i) => isAssetInvestment(i));
  const pfItems = scopedInvestments.filter((i) => !isAssetInvestment(i) && (!i.mode || i.mode === 'plazo_fijo'));
  const remItems = scopedInvestments.filter((i) => !isAssetInvestment(i) && i.mode === 'remunerada');

  const totalValCents = scopedInvestments.reduce(
    (s, inv) => s + (isLinkedWalletInvestment(inv) ? 0 : Math.max(0, computeInvestmentCurrentValueCents(inv, accountBalances))),
    0
  );

  const cards = [];

  for (const inv of assetItems) {
    const rawType = String(inv.asset_type || 'Activo');
    const title =
      rawType === 'usd'
        ? inv.title || inv.name || inv.ticker || 'Dólares USD'
        : inv.ticker || inv.title || inv.name || 'Activo';
    const typeLabel =
      rawType === 'usd'
        ? 'Dólares USD'
        : rawType === 'cedear'
          ? 'CEDEAR / Acción'
          : rawType === 'crypto'
            ? 'Cripto'
            : rawType;
    const accObj = subAccounts.find((a) => a.id === inv.account_id);
    const metrics = computeAssetNumbers(inv);
    const isPos = metrics.pnlCents >= 0;
    const sparkSvg = buildAssetSparklineSvg(inv.sparkline, {
      positive: isPos,
      ticker: title,
      fallbackPrice: metrics.lastPrice,
    });

    cards.push(
      h(
        'div',
        { class: 'fin-inv-card asset-portfolio-card' },
        h(
          'div',
          { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px' } },
          h(
            'div',
            { style: { minWidth: '0', flex: '1' } },
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
              h('strong', { style: { fontSize: '14px', color: 'var(--text-primary)' } }, title),
              h('span', { class: 'tag' }, typeLabel),
              h('span', { class: 'tag mono' }, `${formatUnits(metrics.units)} u.`),
              h('span', { class: 'tag muted' }, accObj?.name || inv.account_id || 'Ahorro')
            ),
            h(
              'div',
              { class: 'sub-hint mono', style: { marginTop: '4px' } },
              `${trText('Valuación:', 'Valuation:')} ${formatMoney(metrics.currentValCents)} · ${trText('Unit:', 'Unit:')} ${formatMoney(metrics.currCents)}`
            )
          ),
          h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '4px', flexShrink: '0' } },
            sparkSvg,
            h(
              'span',
              { class: `tag mono ${isPos ? 'green' : 'red'}` },
              `${isPos ? '+' : ''}${formatMoney(metrics.pnlCents)} (${formatPct(metrics.pnlPct)})`
            )
          )
        ),
        h(
          'div',
          { style: { display: 'flex', justifyContent: 'flex-end', gap: '6px', marginTop: '6px', flexWrap: 'wrap' } },
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost btn-sm',
              title: trText('Aportar o retirar de este ahorro/inversión', 'Deposit or withdraw from this holding'),
              onClick: () => openAdjustInvestmentModal(inv, 'deposit'),
            },
            '+ / −'
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost btn-icon btn-sm',
              title: trText('Editar inversión', 'Edit holding'),
              onClick: () => openInvestmentWizardModal(inv.account_id || defaultAcc, inv),
            },
            financeIconSvg('edit', 13)
          ),
          rawType !== 'usd'
            ? h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-ghost btn-sm',
                  title: trText('Actualizar cotización live', 'Refresh live quote'),
                  onClick: async () => {
                    try {
                      const q = await fetchQuoteForAsset(inv.asset_type || rawType || 'cedear', title);
                      if (!q) {
                        showToast(trText(`Sin cotización nueva para ${title}.`, `No new quote for ${title}.`), 'info');
                        return;
                      }
                      await dispatchAction('treasury.invest.save', {
                        id: inv.id,
                        asset_type: inv.asset_type,
                        current_price_cents: q.priceCents,
                        last_price: Number(q.priceLocal.toFixed(4)),
                        change_pct: Number(q.changePct.toFixed(2)),
                        sparkline: q.sparkline.slice(-15),
                      });
                      showToast(`${title}: ${formatMoney(q.priceCents)}`, 'success', 1800);
                    } catch (err) {
                      showToast(err?.message || trText('Error consultando precio.', 'Error fetching price.'), 'error');
                    }
                  },
                },
                financeIconSvg('refresh', 13),
                'Live'
              )
            : null,
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost btn-icon btn-sm',
              title: trText('Eliminar tenencia', 'Delete holding'),
              onClick: async () => {
                try {
                  await dispatchAction('treasury.invest.delete', { id: inv.id });
                  showToast(trText(`${title} eliminado.`, `${title} deleted.`), 'info');
                } catch (err) {
                  showToast(err?.message || trText('Error eliminando.', 'Error deleting.'), 'error');
                }
              },
            },
            financeIconSvg('trash', 13)
          )
        )
      )
    );
  }

  for (const inv of [...pfItems, ...remItems]) {
    const isCompound = inv.mode === 'remunerada';
    const isLinkedWallet = isLinkedWalletInvestment(inv);
    const accObj = subAccounts.find((a) => a.id === inv.account_id);
    const title = inv.title || inv.name || (isCompound ? trText('Billetera / FCI', 'Wallet / MMF') : trText('Plazo Fijo', 'Term Deposit'));
    const liveAccBal = isLinkedWallet && accObj && accountBalances[accObj.id] !== undefined ? Math.max(0, safeInt(accountBalances[accObj.id], 0)) : null;
    const cap = liveAccBal !== null ? liveAccBal : safeInt(inv.capital_cents ?? inv.principal_cents, 0);
    const rate = isLinkedWallet && accObj?.yield_enabled && safeNum(accObj.yield_tna, 0) > 0
      ? safeNum(accObj.yield_tna, 0)
      : safeNum(inv.rate_pct ?? inv.tna, 0);
    const period = inv.rate_period || inv.rate_mode || 'tna';
    const days = Math.max(1, safeInt(inv.term_days ?? inv.days, 30));
    const dailyRate = period === 'monthly' ? rate / 100 / 30 : rate / 100 / 365;
    const startIso = inv.start_date || todayIsoDate();
    const endIso = inv.maturity_date || addDaysIso(startIso, days);
    const startMs = Date.parse(`${startIso}T00:00:00`);
    const elapsedDays = Number.isFinite(startMs)
      ? Math.max(0, Math.min(days, Math.floor((Date.now() - startMs) / 86400000)))
      : 0;
    const pctTime = Math.round((elapsedDays / days) * 100);
    const dailyCents = Math.round(cap * dailyRate);
    const totalProfitCents = isCompound
      ? Math.round(cap * (Math.pow(1 + dailyRate, days) - 1))
      : Math.round(cap * dailyRate * days);
    const isCredited = Boolean(inv.redeemed || inv.credited);
    const tnaDateRaw = String(inv.tna_updated_at || accObj?.yield_tna_updated_at || '').trim();
    const tnaDateLabel = /^\d{4}-\d{2}-\d{2}/.test(tnaDateRaw)
      ? trText(`TNA actualizada el ${tnaDateRaw.slice(8, 10)}/${tnaDateRaw.slice(5, 7)}`, `APR updated ${tnaDateRaw.slice(5, 7)}/${tnaDateRaw.slice(8, 10)}`)
      : '';

    const fill = h('div', { class: 'progress-fill emerald' });
    fill.style.transform = `scaleX(${Math.max(0.03, Math.min(1, elapsedDays / days)).toFixed(3)})`;

    cards.push(
      h(
        'div',
        { class: 'fin-inv-card', 'data-inv-linked-wallet': isLinkedWallet ? '1' : '0' },
        h(
          'div',
          { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
          h(
            'div',
            null,
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' } },
              h('strong', { style: { fontSize: '13.5px', color: 'var(--text-primary)' } }, title),
              h('span', { class: 'tag' }, isCompound ? trText('Rendimiento Diario', 'Daily Yield') : `${trText('Vence', 'Matures')} ${endIso}`),
              isLinkedWallet
                ? h('span', { class: 'tag cyan', 'data-inv-live-wallet-badge': '1' }, trText('Sincronizada en vivo con tu billetera', 'Live synced with your wallet'))
                : null,
              !isLinkedWallet && isCredited ? h('span', { class: 'tag green' }, trText('✓ Acreditado', '✓ Credited')) : null
            ),
            h(
              'div',
              { class: 'sub-hint mono', style: { marginTop: '3px' } },
              `Capital: ${formatMoney(cap)} · ${rate}% ${period === 'monthly' ? trText('Mensual', 'Monthly') : 'TNA'} · ${accObj?.name || inv.account_id || 'Ahorro'}${tnaDateLabel ? ` · ${tnaDateLabel}` : ''}`
            )
          ),
          h(
            'div',
            { style: { display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' } },
            h('span', { class: 'tag green mono' }, `+${formatMoney(dailyCents)}/${trText('día', 'day')} · +${formatMoney(totalProfitCents)}`),
            isCompound && (String(inv.asset_type || '').startsWith('mp_') || /mercado\s*pago/i.test(title))
              ? h(
                  'button',
                  {
                    type: 'button',
                    class: 'btn btn-ghost btn-sm',
                    'data-inv-sync-mp-tna': inv.id,
                    title: trText('Consultar TNA de Mercado Pago desde ArgentinaDatos API', 'Fetch Mercado Pago APR from ArgentinaDatos API'),
                    onClick: async () => {
                      try {
                        const isUsdMp = String(inv.currency || 'ARS').toUpperCase() === 'USD' || inv.asset_type === 'mp_usd';
                        const res = await callFetchMarketData({
                          kind: 'fintech_yields',
                          prev_ars_tna: isUsdMp ? undefined : rate,
                          prev_usd_tna: isUsdMp ? rate : undefined,
                        });
                        const nextTna = isUsdMp ? res?.mp_usd_tna : res?.mp_ars_tna;
                        const updDate = res?.updated_date || todayIsoDate();
                        if (typeof nextTna === 'number' && Number.isFinite(nextTna) && nextTna > 0) {
                          await dispatchAction('treasury.invest.save', {
                            id: inv.id,
                            asset_type: inv.asset_type || (isUsdMp ? 'mp_usd' : 'mp_ars'),
                            mode: 'remunerada',
                            tna: nextTna,
                            rate_pct: nextTna,
                            tna_updated_at: updDate,
                            link_wallet_balance: isLinkedWallet,
                          });
                          if (isLinkedWallet && accObj) {
                            await dispatchAction('account.save', {
                              id: accObj.id,
                              name: accObj.name,
                              yield_enabled: true,
                              yield_tna: nextTna,
                              yield_auto_tna: true,
                              yield_tna_updated_at: updDate,
                            }, { recordUndo: false });
                          }
                          showToast(trText(`TNA Mercado Pago actualizada a ${nextTna}% (${res?.updated_label || updDate}).`, `Mercado Pago APR updated to ${nextTna}%.`), 'success');
                        } else {
                          showToast(trText('Se mantuvo la última TNA válida (API sin datos dentro de rango).', 'Kept last valid APR (API out of range or offline).'), 'info');
                        }
                      } catch (err) {
                        showToast(err?.message || trText('No se pudo consultar la TNA online.', 'Could not fetch live APR.'), 'error');
                      }
                    },
                  },
                  '⟳ TNA API'
                )
              : null,
            !isLinkedWallet
              ? h(
                  'button',
                  {
                    type: 'button',
                    class: isCredited ? 'btn btn-sm' : 'btn btn-primary btn-sm',
                    disabled: isCredited || totalProfitCents <= 0,
                    onClick: async () => {
                      try {
                        const invCat = findCategoryByKey('investment', tr)?.id || 'general';
                        await dispatchAction('treasury.save_tx', {
                          kind: 'income',
                          amount_cents: totalProfitCents,
                          category: invCat,
                          account_id: inv.account_id || subAccounts[0]?.id || 'Ahorro',
                          concept: formatConceptWithAccount(inv.account_id || 'Ahorro', `${trText('Rendimiento', 'Yield')} ${title}`),
                          date: todayIsoDate(),
                        });
                        await dispatchAction('treasury.invest.save', {
                          id: inv.id,
                          asset_type: inv.asset_type || 'plazo_fijo',
                          redeemed: true,
                          credited: true,
                        });
                        showToast(trText(`Rendimiento +${formatMoney(totalProfitCents)} acreditado.`, `Yield +${formatMoney(totalProfitCents)} credited.`), 'success');
                      } catch (err) {
                        showToast(err?.message || trText('Error acreditando.', 'Error crediting.'), 'error');
                      }
                    },
                  },
                  isCredited ? trText('✓ Acreditado', '✓ Credited') : trText('Acreditar', 'Credit')
                )
              : null,
            !isLinkedWallet
              ? h(
                  'button',
                  {
                    type: 'button',
                    class: 'btn btn-ghost btn-sm',
                    title: trText('Aportar o retirar capital', 'Deposit or withdraw capital'),
                    onClick: () => openAdjustInvestmentModal(inv, 'deposit'),
                  },
                  '+ / −'
                )
              : null,
            h(
              'button',
              {
                type: 'button',
                class: 'btn btn-ghost btn-icon btn-sm',
                title: trText('Editar inversión', 'Edit investment'),
                onClick: () => openInvestmentWizardModal(inv.account_id || defaultAcc, inv),
              },
              financeIconSvg('edit', 13)
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'btn btn-ghost btn-icon btn-sm',
                title: trText('Eliminar inversión', 'Delete investment'),
                onClick: async () => {
                  try {
                    await dispatchAction('treasury.invest.delete', { id: inv.id });
                    showToast(trText('Inversión eliminada.', 'Investment deleted.'), 'info');
                  } catch (err) {
                    showToast(err?.message || trText('Error eliminando.', 'Error deleting.'), 'error');
                  }
                },
              },
              financeIconSvg('trash', 13)
            )
          )
        ),
        h('div', { class: 'progress-track', style: { marginTop: '6px' } }, fill),
        h(
          'div',
          { class: 'sub-hint mono', style: { marginTop: '3px', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px' } },
          h('span', null, `${trText('Maduración:', 'Maturity:')} ${pctTime}% (${elapsedDays}/${days} ${trText('días', 'days')})`),
          h('span', null, `${trText('Total estimado:', 'Est. total:')} ${formatMoney(cap + totalProfitCents)}`)
        )
      )
    );
  }

  return h(
    'section',
    { class: 'visual-section-card' },
    h(
      'div',
      { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' } },
      h(
        'div',
        null,
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
          h('span', { style: { color: INK_EMERALD, display: 'inline-flex' } }, financeIconSvg('trending', 16)),
          h('h2', { style: { fontSize: '15px', fontWeight: '700', color: 'var(--text-primary)' } }, trText('Ahorro e Inversiones', 'Savings & Investments')),
          h('span', { class: 'tag green mono' }, `${scopedInvestments.length} · ${formatMoney(totalValCents)}`),
          buildHelpQBtn({
            title: trText('¿Cómo funciona Ahorro e Inversiones?', 'How Savings & Investments work'),
            subtitle: trText('Dólares, Plazos Fijos y acciones en vivo', 'USD, Term Deposits & live assets'),
            explanation: trText(
              'Anota aquí tu plata guardada o invertida (por ejemplo: dólares en efectivo, un Plazo Fijo en el banco, CEDEARs o cripto) para saber cuánto vale hoy en tu moneda sin hacer cuentas.',
              'Log money you have saved or invested (cash USD, bank term deposits, stocks, or crypto) to see what it is worth today automatically.'
            ),
            formula: trText(
              'Tip: cuando vence un Plazo Fijo, haz clic en "Acreditar" para pasar la ganancia directo a tu cuenta sin volver a escribirla.',
              'Tip: when a Term Deposit matures, click "Credit" to add your earnings straight to your wallet.'
            ),
            tooltip: trText('¿Cómo funcionan Inversiones y Plazo Fijo?', 'How do Investments & Term Deposits work?'),
          })
        ),
        h(
          'div',
          { class: 'sub-hint' },
          trText('USD, Plazo Fijo, CEDEARs y Cripto en vivo.', 'USD, Term Deposits, CEDEARs & live Crypto.')
        )
      ),
      h(
        'div',
        { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } },
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-sm',
            disabled: _marketState.loading,
            onClick: () => refreshMarketAndPortfolio({ updateAssets: true, container, tabParams }),
          },
          financeIconSvg('refresh', 13),
          trText('Actualizar precios', 'Refresh prices')
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-primary btn-sm',
            onClick: () => openInvestmentWizardModal(defaultAcc),
          },
          financeIconSvg('plus', 13),
          trText('Agregar Inversión / Ahorro', 'Add Investment / Savings')
        )
      )
    ),
    cards.length > 0
      ? h('div', { class: 'inv-portfolio-grid' }, ...cards)
      : h(
          'div',
          { class: 'sub-hint', style: { padding: '12px', borderRadius: '10px', background: 'var(--bg-inset)' } },
          trText('Todavía no registraste inversiones en esta cuenta. Pulsá "+ Agregar Inversión / Ahorro" para usar el asistente rápido.', 'No investments logged in this account yet. Click "+ Add Investment / Savings" to open the quick assistant.')
        )
  );
}

function renderLoansPanel(tr, subAccounts, defaultFormAcc, { laborIncomeCents = 0 } = {}) {
  return renderLoansAndAutoPlansPanel({
    tr,
    subAccounts,
    defaultFormAcc,
    laborIncomeCents,
    parseAmountToCents: parseCalculatorToCents,
    formatMoney,
    formatConceptWithAccount,
  });
}

function renderFixedAndInstallmentsSection(tr, allTx, subAccounts, allRecurring, recurring, allInstallments, installments, defaultFormAcc, currentYm, { asParts = false } = {}) {
  const installmentsCard = h(
    'section',
    { class: 'visual-section-card' },
    h(
      'div',
      null,
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' } },
        h('span', { style: { color: INK_AMBER, display: 'inline-flex' } }, financeIconSvg('credit', 15)),
        h('h2', { style: { fontSize: '15px', fontWeight: '700', color: 'var(--text-primary)' } }, trText('Compras en Cuotas', 'Installment Purchases')),
        buildHelpQBtn({
          title: trText('¿Cómo controlar tus Compras en Cuotas?', 'How to track Installment Purchases'),
          subtitle: trText('Saber cuántas cuotas faltan y cuándo se liberan', 'Track remaining months and when debt ends'),
          explanation: trText(
            'Cada vez que compres algo en cuotas con tarjeta, anótalo aquí una sola vez. Verás cuánto te falta pagar en total y en qué mes se termina la deuda.',
            'Whenever you buy something in installments by card, add it here once. You can see how much is left and the exact month you pay it off.'
          ),
          formula: trText('Paso fácil: cada mes presiona "Pagar cuota" en la compra; AEGIS resta una cuota pendiente y anota el gasto por ti.', 'Easy step: each month click "Pay installment"; AEGIS updates the count and records the expense for you.'),
          tooltip: trText('¿Cómo funcionan las Compras en Cuotas?', 'How do Installment Purchases work?'),
        })
      ),
      h('div', { class: 'sub-hint' }, trText('Cuotas c/s interés y calendario de liberación.', '0% or financed installments and payoff calendar.'))
    ),
    renderInstallmentsPanel(tr, subAccounts, allInstallments, installments, defaultFormAcc, currentYm)
  );
  const scopedObls = filterBySelectedAccount(
    (tr.obligations || []).filter((o) => !o.deleted_at),
    _selectedAccountFilter
  );
  const recurringCard = renderRecurringCard(tr, allTx, subAccounts, allRecurring, recurring, defaultFormAcc, currentYm, scopedObls);
  const chartsNode = buildFixedAndInstallmentsCharts(recurring, installments, scopedObls);
  if (asParts) {
    return { chartsNode, installmentsCard, recurringCard };
  }
  return h(
    'div',
    { style: { display: 'flex', flexDirection: 'column', gap: '16px' } },
    chartsNode,
    installmentsCard,
    recurringCard
  );
}

// ============================================================================
// Sub-vista: Presupuestos y Metas de Ahorro (2 Gráficos + Sliders + Metas)
// ============================================================================
function buildBudgetComparisonSvg(expCats, spentByCat, draftCaps) {
  const ct = getActiveChartTheme();
  const rawMax = Math.max(10000, ...expCats.map((c) => Math.max(spentByCat[c.id] || 0, draftCaps[c.id] || 0)));
  const maxVal = getNiceScaleMax(rawMax, 10000);

  const W = 540;
  const rowHeight = 40;
  const padL = 162;
  const padR = 54;
  const padT = 14;
  const padB = 26;
  const H = Math.max(175, padT + padB + expCats.length * rowHeight);
  const plotW = W - padL - padR;

  const chart = svg('svg', {
    class: 'fin-chart-svg',
    width: '100%',
    height: String(H),
    viewBox: `0 0 ${W} ${H}`,
    role: 'img',
    'aria-label': trText('Presupuesto límite vs Gasto real por categoría', 'Budget limit vs Actual spending by category'),
  });

  [0, 0.25, 0.5, 0.75, 1].forEach((r) => {
    const x = padL + plotW * r;
    chart.appendChild(
      svg('line', {
        x1: x.toFixed(1),
        y1: String(padT),
        x2: x.toFixed(1),
        y2: String(H - padB),
        stroke: 'var(--border-hairline)',
        'stroke-width': '1',
        'stroke-dasharray': r === 0 ? 'none' : ct.gridDash,
      })
    );
    chart.appendChild(
      svg(
        'text',
        {
          x: x.toFixed(1),
          y: String(H - 8),
          'text-anchor': 'middle',
          fill: 'var(--text-muted)',
          'font-size': '9.5',
          'font-family': 'var(--font-mono)',
        },
        formatCompactAxis(Math.round(maxVal * r))
      )
    );
  });

  const reduced = isReducedAnim();
  expCats.forEach((cat, idx) => {
    const yBase = padT + idx * rowHeight;
    const cap = safeInt(draftCaps[cat.id], 0);
    const spent = safeInt(spentByCat[cat.id], 0);
    const capW = cap > 0 ? Math.max(4, Math.round((cap / maxVal) * plotW)) : 0;
    const spentW = spent > 0 ? Math.max(4, Math.round((spent / maxVal) * plotW)) : 0;
    const over = cap > 0 && spent > cap;
    const pct = cap > 0 ? Math.round((spent / cap) * 100) : 0;
    const delayMs = idx * 42;
    const catCol = resolveChartCategoryColor(cat.id, cat.color, idx, ct);

    chart.appendChild(
      svg(
        'text',
        {
          x: String(padL - 10),
          y: (yBase + rowHeight * 0.54).toFixed(1),
          'text-anchor': 'end',
          fill: 'var(--text-primary)',
          'font-size': '11.5',
          'font-weight': '600',
        },
        cat.name.slice(0, 22)
      )
    );

    const barBudget = svg('rect', {
      x: String(padL),
      y: (yBase + 6).toFixed(1),
      width: reduced ? String(capW) : '0',
      height: '11',
      rx: ct.barRx,
      class: 'fin-svg-bar',
      fill: ct.mutedBarTop,
    });
    const barSpent = svg('rect', {
      x: String(padL),
      y: (yBase + 20).toFixed(1),
      width: reduced ? String(spentW) : '0',
      height: '11',
      rx: ct.barRx,
      class: 'fin-svg-bar',
      fill: over ? ct.expense : catCol,
    });
    if (!reduced) {
      const trStyle = `width 0.48s cubic-bezier(0.22, 1, 0.36, 1) ${delayMs}ms`;
      barBudget.style.transition = trStyle;
      barSpent.style.transition = trStyle;
      scheduleChartAnim(() => {
        barBudget.setAttribute('width', String(capW));
        barSpent.setAttribute('width', String(spentW));
      });
    }

    chart.appendChild(
      svg(
        'text',
        {
          x: String(W - 6),
          y: (yBase + rowHeight * 0.54).toFixed(1),
          'text-anchor': 'end',
          fill: over ? INK_DANGER : 'var(--text-secondary)',
          'font-size': '10',
          'font-weight': '700',
          'font-family': 'var(--font-mono)',
        },
        cap > 0 ? `${pct}%` : formatCompactAxis(spent)
      )
    );

    const hoverNode = h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '2px', fontSize: '11.5px' } },
      h('strong', null, cat.name),
      h('span', { style: { color: 'var(--text-secondary)' } }, `${trText('Límite:', 'Limit:')} ${formatMoney(cap)}`),
      h('span', { style: { color: over ? INK_DANGER : INK_EMERALD } }, `${trText('Gasto real:', 'Actual spent:')} ${formatMoney(spent)}`)
    );
    [barBudget, barSpent].forEach((bar) => {
      bar.addEventListener('mouseenter', (ev) => showTooltip(hoverNode, ev.clientX, ev.clientY));
      bar.addEventListener('mousemove', (ev) => moveTooltip(ev.clientX, ev.clientY));
      bar.addEventListener('mouseleave', () => hideTooltip());
    });

    chart.appendChild(barBudget);
    chart.appendChild(barSpent);
  });

  return chart;
}

function buildBudgetPaceAreaSvg(monthExpensesTx, effectivePoolCents) {
  const ct = getActiveChartTheme();
  const now = new Date();
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const todayDay = Math.max(1, Math.min(daysInMonth, now.getDate()));

  const spentByDay = new Array(daysInMonth + 1).fill(0);
  for (const tx of monthExpensesTx || []) {
    const dayNum = safeInt(String(tx.date || '').slice(8, 10), 0);
    if (dayNum >= 1 && dayNum <= daysInMonth) {
      spentByDay[dayNum] += safeInt(tx.amount_cents, 0);
    }
  }

  const cumActual = [];
  let run = 0;
  for (let d = 1; d <= todayDay; d += 1) {
    run += spentByDay[d];
    cumActual.push({ day: d, value: run });
  }
  const idealAtToday = effectivePoolCents > 0 ? Math.round((effectivePoolCents * todayDay) / daysInMonth) : 0;
  const overPace = effectivePoolCents > 0 && run > idealAtToday;
  const lineColor = overPace ? ct.expense : ct.primary;

  const rawMax = Math.max(10000, effectivePoolCents, run);
  const maxVal = getNiceScaleMax(rawMax, 10000);

  const W = 500;
  const H = 205;
  const padL = 56;
  const padR = 16;
  const padT = 18;
  const padB = 28;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const dayToX = (d) => padL + ((d - 1) / Math.max(1, daysInMonth - 1)) * plotW;
  const valToY = (v) => padT + plotH * (1 - Math.min(maxVal, Math.max(0, v)) / maxVal);

  const gradId = nextSvgId('budgetPaceArea');
  const chart = svg('svg', {
    class: 'fin-chart-svg',
    width: '100%',
    height: String(H),
    viewBox: `0 0 ${W} ${H}`,
    role: 'img',
    'aria-label': trText('Ritmo diario acumulado vs Línea ideal de presupuesto mensual', 'Cumulative daily pace vs ideal monthly budget line'),
  });

  chart.appendChild(
    svg(
      'defs',
      null,
      svg(
        'linearGradient',
        { id: gradId, x1: '0', y1: '0', x2: '0', y2: '1' },
        svg('stop', { offset: '0%', 'stop-color': lineColor, 'stop-opacity': String(ct.areaOpacity) }),
        svg('stop', { offset: '100%', 'stop-color': lineColor, 'stop-opacity': '0.02' })
      )
    )
  );

  [0, 0.33, 0.66, 1].forEach((r) => {
    const y = padT + plotH * (1 - r);
    chart.appendChild(
      svg('line', {
        x1: String(padL),
        y1: y.toFixed(1),
        x2: String(W - padR),
        y2: y.toFixed(1),
        stroke: 'var(--border-hairline)',
        'stroke-width': '1',
        'stroke-dasharray': r === 0 ? 'none' : ct.gridDash,
      })
    );
    chart.appendChild(
      svg(
        'text',
        {
          x: String(padL - 7),
          y: (y + 3.5).toFixed(1),
          'text-anchor': 'end',
          fill: 'var(--text-muted)',
          'font-size': '9.5',
          'font-family': 'var(--font-mono)',
        },
        formatCompactAxis(Math.round(maxVal * r))
      )
    );
  });

  // Línea guía ideal
  if (effectivePoolCents > 0) {
    chart.appendChild(
      svg('line', {
        x1: dayToX(1).toFixed(1),
        y1: valToY(0).toFixed(1),
        x2: dayToX(daysInMonth).toFixed(1),
        y2: valToY(effectivePoolCents).toFixed(1),
        stroke: '#94A3B8',
        'stroke-width': '1.8',
        'stroke-dasharray': '6 4',
      })
    );
  }

  // Área y línea acumulada real hasta Hoy
  const pts = cumActual.map((p) => `${dayToX(p.day).toFixed(1)},${valToY(p.value).toFixed(1)}`).join(' ');
  const baseY = (padT + plotH).toFixed(1);
  const firstX = dayToX(1).toFixed(1);
  const todayX = dayToX(todayDay).toFixed(1);
  const todayY = valToY(run).toFixed(1);

  const reduced = isReducedAnim();
  if (cumActual.length > 0) {
    const areaPoly = svg('polygon', {
      points: `${firstX},${baseY} ${pts} ${todayX},${baseY}`,
      class: 'fin-svg-area',
      fill: `url(#${gradId})`,
    });
    const paceLine = svg('polyline', {
      points: pts,
      class: 'fin-svg-line',
      fill: 'none',
      stroke: lineColor,
      'stroke-width': '2.4',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'stroke-dasharray': reduced ? 'none' : '1400',
      'stroke-dashoffset': reduced ? '0' : '1400',
    });
    if (!reduced) {
      areaPoly.style.opacity = '0';
      areaPoly.style.transition = 'opacity 0.5s ease 0.1s';
      paceLine.style.transition = 'stroke-dashoffset 0.72s cubic-bezier(0.22, 1, 0.36, 1)';
      scheduleChartAnim(() => {
        areaPoly.style.opacity = '1';
        paceLine.setAttribute('stroke-dashoffset', '0');
      });
    }
    chart.appendChild(areaPoly);
    chart.appendChild(paceLine);
    cumActual.forEach((pt) => {
      const hx = dayToX(pt.day).toFixed(1);
      const hy = valToY(pt.value).toFixed(1);
      const hitDot = svg('circle', { cx: hx, cy: hy, r: '6', fill: 'transparent' });
      hitDot.style.cursor = 'crosshair';
      const idealAtDay = effectivePoolCents > 0 ? Math.round((effectivePoolCents * pt.day) / Math.max(1, daysInMonth)) : 0;
      hitDot.addEventListener('mouseenter', (ev) => {
        showTooltip(
          h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: '2px', fontSize: '11.5px' } },
            h('strong', null, `${trText('Día', 'Day')} ${pt.day} ${trText('de', 'of')} ${daysInMonth}`),
            h('span', { style: { color: lineColor } }, `${trText('Acumulado real:', 'Actual cumulative:')} ${formatMoney(pt.value)}`),
            effectivePoolCents > 0 ? h('span', { style: { color: 'var(--text-secondary)' } }, `${trText('Guía ideal:', 'Ideal pace:')} ${formatMoney(idealAtDay)}`) : null
          ),
          ev.clientX,
          ev.clientY
        );
      });
      hitDot.addEventListener('mousemove', (ev) => moveTooltip(ev.clientX, ev.clientY));
      hitDot.addEventListener('mouseleave', () => hideTooltip());
      chart.appendChild(hitDot);
    });
  }

  // Línea vertical "Hoy: Día X"
  chart.appendChild(
    svg('line', {
      x1: todayX,
      y1: String(padT),
      x2: todayX,
      y2: baseY,
      stroke: '#FBBF24',
      'stroke-width': '1.4',
      'stroke-dasharray': '3 3',
    })
  );
  chart.appendChild(
    svg(
      'circle',
      {
        cx: todayX,
        cy: todayY,
        r: '4.5',
        class: 'fin-svg-dot',
        fill: lineColor,
        stroke: 'var(--bg-elevated)',
        'stroke-width': '1.8',
      }
    )
  );

  // Interactive hover dots every few days
  cumActual.forEach((pt) => {
    const px = dayToX(pt.day);
    const py = valToY(pt.value);
    const idealDay = effectivePoolCents > 0 ? Math.round((effectivePoolCents * pt.day) / daysInMonth) : 0;
    const hit = svg('circle', { cx: px.toFixed(1), cy: py.toFixed(1), r: '6', fill: 'transparent' });
    hit.style.cursor = 'crosshair';
    const tip = h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '2px', fontSize: '11.5px' } },
      h('strong', null, pt.day === todayDay ? `${trText('Hoy · Día', 'Today · Day')} ${pt.day}` : `${trText('Día', 'Day')} ${pt.day}`),
      h('span', { style: { color: lineColor } }, `${trText('Acumulado:', 'Cumulative:')} ${formatMoney(pt.value)}`),
      effectivePoolCents > 0 ? h('span', { style: { color: 'var(--text-secondary)' } }, `${trText('Ideal al día:', 'Ideal to date:')} ${formatMoney(idealDay)}`) : null
    );
    hit.addEventListener('mouseenter', (ev) => showTooltip(tip, ev.clientX, ev.clientY));
    hit.addEventListener('mousemove', (ev) => moveTooltip(ev.clientX, ev.clientY));
    hit.addEventListener('mouseleave', () => hideTooltip());
    chart.appendChild(hit);
  });

  // Etiquetas eje X (sin superposición cuando Hoy está cerca del Día 1 o fin de mes)
  const xTicks = [];
  if (todayDay > 4) {
    xTicks.push([1, trText('Día 1', 'Day 1'), 'start']);
  }
  const todayAnchor = todayDay <= 4 ? 'start' : todayDay >= daysInMonth - 3 ? 'end' : 'middle';
  xTicks.push([todayDay, `${trText('Hoy', 'Today')} (${todayDay})`, todayAnchor]);
  if (todayDay < daysInMonth - 3) {
    xTicks.push([daysInMonth, `${trText('Día', 'Day')} ${daysInMonth}`, 'end']);
  }
  xTicks.forEach(([d, lbl, anchor]) => {
    chart.appendChild(
      svg(
        'text',
        {
          x: dayToX(d).toFixed(1),
          y: String(H - 7),
          'text-anchor': anchor,
          fill: d === todayDay ? INK_AMBER : 'var(--text-muted)',
          'font-size': '10',
          'font-weight': d === todayDay ? '700' : '400',
          'font-family': 'var(--font-mono)',
        },
        lbl
      )
    );
  });

  return chart;
}

function renderSavingsGoalsSection(tr, subAccounts) {
  const allSavingsGoals = Array.isArray(tr.savings_goals) ? tr.savings_goals : [];
  const savingsGoals = filterBySelectedAccount(allSavingsGoals, _selectedAccountFilter);
  const defaultGoalAcc = _selectedAccountFilter !== 'all' ? _selectedAccountFilter : subAccounts[0]?.id || 'Ahorro';

  const inGoalTitle = h('input', { type: 'text', class: 'input', maxlength: '100', placeholder: trText('Ej. Fondo de Emergencia / Viaje', 'e.g. Emergency Fund / Travel') });
  const inGoalTarget = h('input', { type: 'text', class: 'input mono', placeholder: trText('Objetivo ($)', 'Target ($)') });
  const inGoalSaved = h('input', { type: 'text', class: 'input mono', value: '0', placeholder: trText('Ahorrado hoy ($)', 'Saved today ($)') });
  const selGoalAcc = h(
    'select',
    { class: 'select' },
    ...subAccounts.map((a) => h('option', { value: a.id, selected: a.id === defaultGoalAcc }, a.name))
  );

  return h(
    'section',
    { class: 'visual-section-card' },
    h(
      'div',
      { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' } },
      h(
        'div',
        null,
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' } },
          h('span', { style: { color: INK_EMERALD, display: 'inline-flex' } }, financeIconSvg('target', 15)),
          h('h2', { style: { fontSize: '15px', fontWeight: '700', color: 'var(--text-primary)' } }, trText('Metas de Ahorro', 'Savings Goals'))
        ),
        h('div', { class: 'sub-hint' }, trText('Objetivos con aportes rápidos.', 'Goals with quick deposits.'))
      )
    ),
    h(
      'div',
      { class: 'fin-auto-form-grid' },
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Meta de ahorro', 'Savings goal')), inGoalTitle),
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Objetivo ($)', 'Target ($)')), inGoalTarget),
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Inicial ($)', 'Initial ($)')), inGoalSaved),
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Cuenta', 'Account')), selGoalAcc),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-primary btn-sm',
          style: { alignSelf: 'end' },
          onClick: async () => {
            const title = inGoalTitle.value.trim();
            const targetCents = parseCalculatorToCents(inGoalTarget.value);
            const savedCents = parseCalculatorToCents(inGoalSaved.value, { allowZero: true }) ?? 0;
            if (!title || !targetCents) {
              showToast(trText('Ingresá título y monto objetivo positivo para la meta.', 'Enter a title and positive target amount for the goal.'), 'error');
              return;
            }
            const next = [
              ...allSavingsGoals,
              {
                id: `goal-${Date.now().toString(36)}`,
                title,
                target_cents: targetCents,
                saved_cents: savedCents,
                account_id: selGoalAcc.value,
              },
            ];
            try {
              await dispatchAction('treasury.config', { savings_goals: next });
              inGoalTitle.value = '';
              inGoalTarget.value = '';
              inGoalSaved.value = '0';
              showToast(trText('Meta de ahorro creada.', 'Savings goal created.'), 'success');
            } catch (err) {
              showToast(err.message, 'error');
            }
          },
        },
        financeIconSvg('plus', 13),
        trText('Crear meta', 'Create goal')
      )
    ),
    savingsGoals.length > 0
      ? h(
          'div',
          { class: 'fin-goals-grid' },
          ...savingsGoals.map((goal) => {
            const targetC = Math.max(1, safeInt(goal.target_cents, 1));
            const savedC = Math.max(0, safeInt(goal.saved_cents, 0));
            const pct = Math.min(100, Math.round((savedC / targetC) * 100));
            const remainingC = Math.max(0, targetC - savedC);
            const accObj = subAccounts.find((a) => a.id === goal.account_id);
            const fill = h('div', { class: 'progress-fill emerald' });
            const goalScale = Math.max(0.03, Math.min(1, savedC / targetC)).toFixed(3);
            if (isReducedAnim()) {
              fill.style.transform = `scaleX(${goalScale})`;
            } else {
              fill.style.transform = 'scaleX(0)';
              fill.style.transition = 'transform 0.55s cubic-bezier(0.22, 1, 0.36, 1)';
              scheduleChartAnim(() => {
                fill.style.transform = `scaleX(${goalScale})`;
              });
            }

            const inDeposit = h('input', {
              type: 'text',
              class: 'input mono',
              style: { width: '110px' },
              placeholder: trText('Aporte ($)', 'Deposit ($)'),
            });

            const applyDeposit = async (depositCents) => {
              if (!depositCents || depositCents <= 0) {
                showToast(trText('Ingresá un monto de aporte positivo.', 'Enter a positive deposit amount.'), 'error');
                return;
              }
              const updated = allSavingsGoals.map((g) =>
                g.id === goal.id ? { ...g, saved_cents: safeInt(g.saved_cents, 0) + depositCents } : g
              );
              try {
                await dispatchAction('treasury.config', { savings_goals: updated });
                inDeposit.value = '';
                showToast(trText(`Aporte +${formatMoney(depositCents)} sumado a "${goal.title}".`, `Deposit +${formatMoney(depositCents)} added to "${goal.title}".`), 'success');
              } catch (err) {
                showToast(err.message, 'error');
              }
            };

            return h(
              'div',
              { class: 'savings-goal-card' },
              h(
                'div',
                { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' } },
                h(
                  'div',
                  null,
                  h('strong', { style: { fontSize: '13.5px', color: 'var(--text-primary)' } }, goal.title),
                  h(
                    'div',
                    { class: 'sub-hint' },
                    `${accObj?.name || goal.account_id || trText('Ahorro', 'Savings')} · ${remainingC > 0 ? `${trText('Faltan', 'Left')} ${formatMoney(remainingC)}` : trText('¡Meta alcanzada!', 'Goal reached!')}`
                  )
                ),
                h('span', { class: 'tag green mono' }, `${pct}%`)
              ),
              h('div', { class: 'progress-track' }, fill),
              h(
                'div',
                { class: 'mono', style: { display: 'flex', justifyContent: 'space-between', fontSize: '11.5px', color: 'var(--text-secondary)' } },
                h('span', null, `${trText('Ahorrado:', 'Saved:')} ${formatMoney(savedC)}`),
                h('span', null, `${trText('Meta:', 'Target:')} ${formatMoney(targetC)}`)
              ),
              h(
                'div',
                { style: { display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' } },
                inDeposit,
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'btn btn-primary btn-sm',
                    onClick: () => applyDeposit(parseCalculatorToCents(inDeposit.value)),
                  },
                  trText('+ Aportar', '+ Deposit')
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'btn btn-sm',
                    title: trText('Aportar 10% de la meta', 'Deposit 10% of goal'),
                    onClick: () => applyDeposit(Math.max(100, Math.round(targetC * 0.1))),
                  },
                  '+10%'
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'btn btn-ghost btn-icon btn-sm',
                    title: trText('Eliminar meta', 'Delete goal'),
                    style: { marginLeft: 'auto' },
                    onClick: async () => {
                      await dispatchAction('treasury.config', {
                        savings_goals: allSavingsGoals.filter((x) => x.id !== goal.id),
                      });
                    },
                  },
                  financeIconSvg('trash', 13)
                )
              )
            );
          })
        )
      : h('div', { class: 'sub-hint' }, trText('No hay metas de ahorro para esta cuenta.', 'No savings goals for this account.'))
  );
}

export function classifyCategory503020Bucket(cat) {
  const id = String(cat?.id || '').toLowerCase().trim();
  const explicit = String(cat?.budget_bucket || cat?.rule_bucket || '').toLowerCase().trim();
  if (explicit === 'needs' || explicit === 'wants' || explicit === 'savings') return explicit;
  if (id === 'investment') return 'savings';
  if (id === 'survival') return 'needs';
  if (id === 'leisure' || id === 'study') return 'wants';
  const hay = `${id} ${String(cat?.name || '').toLowerCase()}`;
  if (/(ahorr|invers|cedear|plazo|reserva|saving|invest|fondo|emergenc)/.test(hay)) return 'savings';
  if (/(hogar|casa|alquiler|renta|expensa|super|comida|aliment|mercado|salud|farmacia|medic|servicio|luz|agua|gas|internet|telefon|transport|nafta|subte|bondi|fijo|impuesto|necesidad|rent|grocer|health|utilit|essential|housing)/.test(hay)) {
    return 'needs';
  }
  return 'wants';
}

export function compute503020Allocation(baseCents, expCats = []) {
  const base = Math.max(0, Math.round(Number(baseCents) || 0));
  const cats = Array.isArray(expCats) ? expCats : [];
  const rawTargets = {
    needs: Math.round(base * 0.5),
    wants: Math.round(base * 0.3),
    savings: Math.max(0, base - Math.round(base * 0.5) - Math.round(base * 0.3)),
  };
  const groups = { needs: [], wants: [], savings: [] };
  for (const cat of cats) {
    groups[classifyCategory503020Bucket(cat)].push(cat);
  }
  const activeBuckets = ['needs', 'wants', 'savings'].filter((b) => groups[b].length > 0);
  const allocations = {};
  if (activeBuckets.length === 0) {
    return { targets: rawTargets, allocations, groups };
  }
  activeBuckets.forEach((bucketKey) => {
    const bucketCats = groups[bucketKey];
    const bucketPool = rawTargets[bucketKey] || 0;

    const weights = bucketCats.map((c) => {
      if (bucketKey === 'wants' && c.id === 'leisure') return 2;
      if (bucketKey === 'wants' && c.id === 'study') return 1;
      return 1;
    });
    const wSum = weights.reduce((s, w) => s + w, 0) || 1;
    let bucketAssigned = 0;
    bucketCats.forEach((cat, idx) => {
      const val =
        idx === bucketCats.length - 1
          ? Math.max(0, bucketPool - bucketAssigned)
          : Math.round((bucketPool * weights[idx]) / wSum);
      allocations[cat.id] = val;
      bucketAssigned += val;
    });
  });
  return { targets: rawTargets, allocations, groups };
}

function renderBudgetsSubView(tr, scopedTx, { expLevel = 'medium', scopedLiquidityCents = 0, scopedInvestments = [], onRefresh = null, onGoInflation = null } = {}) {
  const subAccounts = getSubAccounts(tr);
  const expCats = getExpenseCategories(tr);
  const currentYm = todayIsoDate().slice(0, 7);
  const monthExpensesTx = scopedTx.filter(
    (t) => isRealConsumptionExpense(t) && String(t.date || '').startsWith(currentYm)
  );
  const monthIncomeTx = scopedTx.filter(
    (t) => !t.deleted_at && t.kind === 'income' && String(t.date || '').startsWith(currentYm)
  );
  const totalMonthSpent = monthExpensesTx.reduce((s, t) => s + safeInt(t.amount_cents, 0), 0);
  const totalMonthIncome = monthIncomeTx.reduce((s, t) => s + safeInt(t.amount_cents, 0), 0);

  const anchorYm = resolveReferenceAnchorMonth(scopedTx);
  const anchorIncome = scopedTx
    .filter((t) => !t.deleted_at && t.kind === 'income' && String(t.date || '').startsWith(anchorYm))
    .reduce((s, t) => s + safeInt(t.amount_cents, 0), 0);
  const recurringIncomeMonthly = (Array.isArray(tr.recurring_items) ? tr.recurring_items : [])
    .filter((r) => !r.deleted_at && r.active !== false && r.kind === 'income')
    .reduce((s, r) => s + computeMonthlyEquivalentCents(r), 0);

  const now = new Date();
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const daysRemaining = Math.max(1, daysInMonth - now.getDate() + 1);

  const spentByCat = {};
  const draftBudgets = {};
  for (const cat of expCats) {
    spentByCat[cat.id] = 0;
    draftBudgets[cat.id] = safeInt(tr.category_budgets?.[cat.id], 0);
  }
  for (const tx of monthExpensesTx) {
    const key = resolveTxBucketId(tx, tr);
    spentByCat[key] = (spentByCat[key] || 0) + safeInt(tx.amount_cents, 0);
  }

  let draftGlobalCap = safeInt(tr.monthly_budget_cents, 0);
  let userEditedGlobalCap = false;

  const sliderMaxCents = Math.max(
    10000000,
    totalMonthIncome * 2,
    anchorIncome * 2,
    recurringIncomeMonthly * 2,
    draftGlobalCap * 2,
    ...Object.values(draftBudgets).map((v) => v * 2),
    ...Object.values(spentByCat).map((v) => v * 2)
  );
  let sliderMaxUnits = Math.max(1000, Math.ceil(sliderMaxCents / 100));
  const sliderStepUnits = Math.max(1, Math.round(sliderMaxUnits / 200));

  const dailySafeBadge = h('div', { class: 'tag green mono', style: { fontSize: '12.5px', padding: '6px 12px' } });
  const inTotalCap = h('input', {
    type: 'text',
    class: 'input mono',
    value: draftGlobalCap > 0 ? centsToInputStr(draftGlobalCap) : '0',
  });
  const chartSlot = h('div', { style: { width: '100%' } });
  const paceChartSlot = h('div', { style: { width: '100%' } });
  const rule503020Slot = h('div', { 'data-budget-rule-panel': '1', style: { width: '100%' } });

  const catControls = new Map();

  const getSuggested503020Base = () => {
    if (userEditedGlobalCap && draftGlobalCap > 0) return draftGlobalCap;
    if (totalMonthIncome > 0) return totalMonthIncome;
    if (anchorIncome > 0) return anchorIncome;
    if (recurringIncomeMonthly > 0) return recurringIncomeMonthly;
    return draftGlobalCap;
  };

  const refreshLiveBudgetUI = () => {
    const sumCats = Object.values(draftBudgets).reduce((s, v) => s + safeInt(v, 0), 0);
    const effectivePool = draftGlobalCap > 0 ? draftGlobalCap : sumCats > 0 ? sumCats : totalMonthIncome;
    const remainingPool = effectivePool - totalMonthSpent;
    const dailySafe = effectivePool > 0 ? Math.round(remainingPool / daysRemaining) : 0;

    if (effectivePool <= 0) {
      dailySafeBadge.className = 'tag amber mono';
      dailySafeBadge.style.borderColor = '';
      dailySafeBadge.style.background = '';
      dailySafeBadge.style.color = '';
      dailySafeBadge.textContent = trText(
        'Definí un tope para calcular cuánto podés gastar por día',
        'Set a cap to calculate how much you can spend per day'
      );
    } else if (remainingPool < 0) {
      dailySafeBadge.className = 'tag red mono';
      dailySafeBadge.style.borderColor = 'rgba(248, 113, 113, 0.45)';
      dailySafeBadge.style.background = 'rgba(248, 113, 113, 0.14)';
      dailySafeBadge.style.color = '';
      dailySafeBadge.textContent = `${trText('Excedido:', 'Over cap:')} ${formatMoney(remainingPool)} · ${trText('Límite diario:', 'Daily limit:')} ${formatMoney(dailySafe)}/${trText('día', 'day')}`;
    } else {
      dailySafeBadge.className = 'tag green mono';
      dailySafeBadge.style.borderColor = '';
      dailySafeBadge.style.background = '';
      dailySafeBadge.style.color = '';
      dailySafeBadge.style.fontSize = '12.5px';
      dailySafeBadge.style.padding = '6px 12px';
      const sourceLabel = draftGlobalCap > 0
        ? trText('según tope', 'by cap')
        : sumCats > 0
          ? trText('según categorías', 'by categories')
          : trText('según ingresos', 'by income');
      dailySafeBadge.textContent = trText(
        `Podés gastar ${formatMoney(dailySafe)}/día (${sourceLabel}) · Quedan ${formatMoney(remainingPool)}`,
        `Safe to spend ${formatMoney(dailySafe)}/day (${sourceLabel}) · Left ${formatMoney(remainingPool)}`
      );
    }

    for (const [catKey, ctrl] of catControls.entries()) {
      const cap = draftBudgets[catKey] || 0;
      const spent = spentByCat[catKey] || 0;
      const free = cap - spent;
      const pct = cap > 0 ? Math.round((spent / cap) * 100) : spent > 0 ? 100 : 0;
      const tone = cap <= 0 ? 'amber' : pct >= 90 ? 'red' : pct >= 65 ? 'amber' : 'green';
      ctrl.fill.className = `fin-budget-fill ${tone}`;
      ctrl.fill.style.width = `${cap > 0 ? Math.max(4, Math.min(100, pct)) : spent > 0 ? 100 : 0}%`;
      ctrl.progressLabel.textContent = trText(
        `Gastado ${formatMoney(spent)} de ${formatMoney(cap)} (${pct}%)`,
        `Spent ${formatMoney(spent)} of ${formatMoney(cap)} (${pct}%)`
      );
      ctrl.freeLabel.textContent = cap > 0
        ? (free >= 0 ? `${trText('Libre:', 'Left:')} ${formatMoney(free)}` : `${trText('Excedido:', 'Over:')} ${formatMoney(free)}`)
        : trText('Sin tope', 'No cap');
      ctrl.freeLabel.style.color = cap > 0 && free < 0 ? INK_DANGER : free > 0 ? INK_EMERALD : 'var(--text-secondary)';

      clear(ctrl.paceSlot);
      const pace = createPaceMarkerNode(cap, spent);
      ctrl.paceSlot.appendChild(pace.marker);
      ctrl.paceStatus.className = `tag ${pace.overPace ? 'amber' : 'green'}`;
      ctrl.paceStatus.textContent = cap > 0
        ? `${pace.overPace ? trText('Arriba del ritmo', 'Over pace') : trText('Bien de ritmo', 'On pace')} · ${trText('Hoy: Día', 'Today: Day')} ${pace.dayOfMonth}`
        : `${trText('Hoy: Día', 'Today: Day')} ${pace.dayOfMonth}`;
    }

    clear(rule503020Slot);
    const ruleBase = getSuggested503020Base();
    const { targets: ruleTargets } = compute503020Allocation(ruleBase, expCats);
    const bucketAssigned = { needs: 0, wants: 0, savings: 0 };
    const bucketSpent = { needs: 0, wants: 0, savings: 0 };
    for (const c of expCats) {
      const bKey = classifyCategory503020Bucket(c);
      bucketAssigned[bKey] += draftBudgets[c.id] || 0;
      bucketSpent[bKey] += spentByCat[c.id] || 0;
    }
    const ruleMetaList = [
      { key: 'needs', pct: 50, color: '#38BDF8', label: trText('50% Necesidades', '50% Needs'), hint: trText('Hogar, servicios, comida, transporte', 'Housing, bills, food, transport') },
      { key: 'wants', pct: 30, color: '#FBBF24', label: trText('30% Deseos y Formación', '30% Lifestyle & Study'), hint: trText('Ocio, gustos, cursos, compras', 'Leisure, dining, study, extras') },
      { key: 'savings', pct: 20, color: '#34D399', label: trText('20% Ahorro e Inversión', '20% Savings & Investing'), hint: trText('Reserva, plazo fijo, metas, inversiones', 'Reserves, term deposits, goals') },
    ];
    rule503020Slot.appendChild(
      h(
        'div',
        {
          style: {
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
            gap: '10px',
            padding: '10px 12px',
            borderRadius: '10px',
            background: 'var(--bg-inset)',
            border: '1px solid var(--border-subtle)',
          },
        },
        ...ruleMetaList.map((rm) => {
          const suggested = ruleTargets[rm.key] || 0;
          const assigned = bucketAssigned[rm.key] || 0;
          const spent = bucketSpent[rm.key] || 0;
          const assignedShare = sumCats > 0 ? Math.round((assigned / sumCats) * 100) : 0;
          const usedVsSuggested = suggested > 0 ? Math.min(100, Math.round(((assigned || spent) / suggested) * 100)) : 0;
          return h(
            'div',
            {
              'data-budget-bucket': rm.key,
              style: { display: 'flex', flexDirection: 'column', gap: '4px', padding: '6px 8px', borderRadius: '8px', border: '1px solid var(--border-hairline)', background: 'var(--bg-elevated)' },
            },
            h(
              'div',
              { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' } },
              h('strong', { style: { fontSize: '12px', color: rm.color } }, rm.label),
              h('span', { class: 'mono', style: { fontSize: '11px', color: 'var(--text-secondary)' } }, `${assignedShare}% ${trText('asig.', 'set')}`)
            ),
            h('div', { class: 'mono', style: { fontSize: '12.5px', fontWeight: '700', color: 'var(--text-primary)' } },
              `${trText('Sugerido', 'Target')}: ${formatMoney(suggested)}`
            ),
            h('div', { class: 'sub-hint mono', style: { fontSize: '11px' } },
              `${trText('Asignado', 'Assigned')}: ${formatMoney(assigned)} · ${trText('Gastado', 'Spent')}: ${formatMoney(spent)}`
            ),
            h('div', { class: 'fin-budget-track', style: { height: '5px', marginTop: '2px' } },
              h('div', { class: 'fin-budget-fill', style: { width: `${Math.max(assigned > 0 ? 4 : 0, usedVsSuggested)}%`, background: rm.color } })
            ),
            h('span', { class: 'sub-hint', style: { fontSize: '10.5px' } }, rm.hint)
          );
        })
      )
    );

    clear(chartSlot);
    chartSlot.appendChild(buildBudgetComparisonSvg(expCats, spentByCat, draftBudgets));
    clear(paceChartSlot);
    paceChartSlot.appendChild(buildBudgetPaceAreaSvg(monthExpensesTx, effectivePool));
  };

  const categoryCards = expCats.map((cat) => {
    const initCents = draftBudgets[cat.id] || 0;
    const rangeEl = h('input', {
      type: 'range',
      class: 'fin-range-slider',
      min: '0',
      max: String(sliderMaxUnits),
      step: String(sliderStepUnits),
      value: String(Math.min(sliderMaxUnits, Math.round(initCents / 100))),
    });
    const numEl = h('input', {
      type: 'text',
      class: 'input mono',
      style: { width: '130px' },
      value: initCents > 0 ? centsToInputStr(initCents) : '0',
    });
    const fill = h('div', { class: 'fin-budget-fill green' });
    const paceSlot = h('div', { style: { display: 'contents' } });
    const paceStatus = h('span', { class: 'tag green', style: { fontSize: '10.5px' } }, '');
    const progressLabel = h('span', { class: 'mono', style: { fontSize: '11.5px', color: 'var(--text-secondary)' } }, '');
    const freeLabel = h('span', { class: 'mono', style: { fontSize: '11.5px', fontWeight: '700' } }, '');

    rangeEl.addEventListener('input', () => {
      const units = Math.max(0, safeInt(rangeEl.value, 0));
      const cents = units * 100;
      draftBudgets[cat.id] = cents;
      numEl.value = cents > 0 ? centsToInputStr(cents) : '0';
      draftGlobalCap = Object.values(draftBudgets).reduce((s, v) => s + v, 0);
      inTotalCap.value = draftGlobalCap > 0 ? centsToInputStr(draftGlobalCap) : '0';
      refreshLiveBudgetUI();
    });

    numEl.addEventListener('input', () => {
      const parsed = parseCalculatorToCents(numEl.value, { allowZero: true });
      if (parsed === null) return;
      draftBudgets[cat.id] = parsed;
      rangeEl.value = String(Math.min(sliderMaxUnits, Math.round(parsed / 100)));
      draftGlobalCap = Object.values(draftBudgets).reduce((s, v) => s + v, 0);
      inTotalCap.value = draftGlobalCap > 0 ? centsToInputStr(draftGlobalCap) : '0';
      refreshLiveBudgetUI();
    });

    catControls.set(cat.id, { cat, rangeEl, numEl, fill, paceSlot, paceStatus, progressLabel, freeLabel });

    return h(
      'div',
      { class: 'budget-slider-card' },
      h(
        'div',
        { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px', flexWrap: 'nowrap' } },
        h(
          'span',
          { style: { display: 'inline-flex', alignItems: 'center', gap: '6px', fontWeight: '700', color: 'var(--text-primary)', flexWrap: 'wrap', flex: '1', minWidth: '0' } },
          h('span', { style: { color: cat.color || INK_CYAN, display: 'inline-flex', flexShrink: '0' } }, financeIconSvg(cat.icon || 'wallet', 15)),
          h('span', { style: { overflowWrap: 'break-word' } }, cat.name),
          paceStatus
        ),
        h('span', { style: { flexShrink: '0', whiteSpace: 'nowrap', marginLeft: '6px' } }, freeLabel)
      ),
      h('div', { class: 'fin-budget-track', style: { position: 'relative' } }, fill, paceSlot),
      h(
        'div',
        { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
        progressLabel,
        numEl
      ),
      rangeEl
    );
  });

  inTotalCap.addEventListener('input', () => {
    const parsed = parseCalculatorToCents(inTotalCap.value, { allowZero: true });
    if (parsed !== null) {
      draftGlobalCap = parsed;
      userEditedGlobalCap = true;
      refreshLiveBudgetUI();
    }
  });

  refreshLiveBudgetUI();

  const apply503020Rule = async () => {
    const typedCap = parseCalculatorToCents(inTotalCap.value, { allowZero: true });
    if (typedCap !== null && typedCap > 0 && typedCap !== draftGlobalCap) {
      draftGlobalCap = typedCap;
      userEditedGlobalCap = true;
    }
    const base = getSuggested503020Base();
    if (base <= 0) {
      showToast(trText('Registrá un ingreso del mes o definí un Tope Mensual Global para distribuir 50/30/20.', 'Log monthly income or set a Global Monthly Cap to apply 50/30/20.'), 'info');
      return;
    }
    const { allocations } = compute503020Allocation(base, expCats);
    const nextCats = {};
    for (const c of expCats) {
      const valCents = safeInt(allocations[c.id], 0);
      draftBudgets[c.id] = valCents;
      if (valCents > 0) nextCats[c.id] = valCents;
    }

    draftGlobalCap = base;
    inTotalCap.value = centsToInputStr(base);
    sliderMaxUnits = Math.max(sliderMaxUnits, Math.ceil((base * 2) / 100));

    for (const [catKey, ctrl] of catControls.entries()) {
      const val = draftBudgets[catKey] || 0;
      const neededUnits = Math.max(sliderMaxUnits, Math.ceil(val / 100));
      if (Number(ctrl.rangeEl.max) < neededUnits) {
        ctrl.rangeEl.max = String(neededUnits);
      }
      ctrl.numEl.value = val > 0 ? centsToInputStr(val) : '0';
      ctrl.rangeEl.value = String(Math.round(val / 100));
    }
    refreshLiveBudgetUI();
    try {
      await dispatchAction('treasury.config', {
        monthly_budget_cents: base,
        category_budgets: nextCats,
      });
      showToast(trText(`Regla 50/30/20 calculada y aplicada sobre ${formatMoney(base)} (50% Necesidades / 30% Deseos / 20% Ahorro).`, `50/30/20 rule applied & saved to ${formatMoney(base)}.`), 'success');
    } catch (err) {
      showToast(err.message || trText('Se calcularon los montos 50/30/20; pulsa Guardar para confirmar.', '50/30/20 staged; click Save to persist.'), 'error');
    }
  };

  const simulatorSection = h(
    'section',
    { class: 'visual-section-card' },
    h(
      'div',
      { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' } },
      h(
        'div',
        null,
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' } },
          h('span', { style: { color: INK_AMBER, display: 'inline-flex' } }, financeIconSvg('sliders', 15)),
          h('h2', { style: { fontSize: '15px', fontWeight: '700', color: 'var(--text-primary)' } }, trText('Presupuesto Mensual', 'Monthly Budget')),
          buildHelpQBtn({
            title: trText('¿Para qué sirve el Presupuesto y qué es 50/30/20?', 'What is the Budget & 50/30/20 rule?'),
            subtitle: trText('Límites mensuales claros por categoría', 'Clear monthly spending limits per category'),
            explanation: trText(
              'El presupuesto fija un límite mensual recomendado para cada rubro según tu capacidad real. Con el botón "Regla 50/30/20" distribuyes tu ingreso mensual automáticamente en 50% necesidades básicas, 30% gustos personales y 20% ahorro o inversión.',
              'A budget sets a monthly target ceiling for each spending category. Using the "50/30/20 Rule" splits your monthly income automatically into 50% essentials, 30% lifestyle, and 20% savings or investments.'
            ),
            tooltip: trText('¿Cómo funciona la regla 50/30/20 y el tope?', 'How do 50/30/20 rule and monthly cap work?'),
          })
        ),
        h('div', { class: 'sub-hint mono' }, `${currentYm} · +${formatMoney(totalMonthIncome)} / -${formatMoney(totalMonthSpent)} · ${daysRemaining}${trText('d rest.', 'd left')}`)
      ),
      dailySafeBadge
    ),
    h(
      'div',
      { style: { display: 'flex', alignItems: 'end', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' } },
      h('label', { class: 'inspector-field', style: { minWidth: '210px' } }, h('span', { class: 'inspector-label' }, trText('Tope Mensual Global ($)', 'Global Monthly Cap ($)')), inTotalCap),
      h(
        'div',
        { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-sm',
            'data-budget-adjust-inflation': '1',
            onClick: () => {
              _inflationAdjustTarget = 'budgets';
              if (typeof onGoInflation === 'function') onGoInflation();
            },
          },
          financeIconSvg('percent', 13),
          trText('Ajustar presupuesto por inflación', 'Adjust budget for inflation')
        ),
        h('button', { type: 'button', class: 'btn btn-sm', 'data-budget-503020-btn': '1', onClick: apply503020Rule }, trText('Repartir con regla 50/30/20', 'Apply 50/30/20 rule')),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-primary btn-sm',
            onClick: async () => {
              const globalCap = parseCalculatorToCents(inTotalCap.value, { allowZero: true });
              if (globalCap === null) {
                showToast(trText('Revisá el tope mensual global.', 'Check the global monthly cap.'), 'error');
                return;
              }
              const nextCats = {};
              for (const [k, ctrl] of catControls.entries()) {
                const val = parseCalculatorToCents(ctrl.numEl.value, { allowZero: true });
                if (val === null) {
                  showToast(trText(`Monto inválido en ${ctrl.cat.name}.`, `Invalid amount in ${ctrl.cat.name}.`), 'error');
                  return;
                }
                if (val > 0) nextCats[k] = val;
              }
              try {
                await dispatchAction('treasury.config', {
                  monthly_budget_cents: globalCap,
                  category_budgets: nextCats,
                });
                showToast(trText('Presupuestos por categoría guardados.', 'Category budgets saved.'), 'success');
              } catch (err) {
                showToast(err.message, 'error');
              }
            },
          },
          trText('Guardar Presupuestos', 'Save Budgets')
        )
      )
    ),
    rule503020Slot,
    h('div', { class: 'fin-budgets-grid fin-budgets-grid-compact', 'data-budgets-compact-grid': '1' }, ...categoryCards),
    h(
      'div',
      { class: 'fin-charts-2x2', style: { marginTop: '4px' } },
      h(
        'div',
        { class: 'fin-chart-card' },
        h(
          'div',
          { class: 'fin-chart-head' },
          h('span', { class: 'fin-chart-title' }, trText('Presupuesto Límite vs. Gasto Real', 'Budget Cap vs. Actual Spent')),
          h(
            'div',
            { class: 'fin-chart-legend' },
            h('span', { class: 'fin-chart-legend-item' }, h('span', { class: 'fin-chart-legend-dot', style: { background: '#94A3B8' } }), trText('Límite', 'Limit')),
            h('span', { class: 'fin-chart-legend-item' }, h('span', { class: 'fin-chart-legend-dot', style: { background: '#38BDF8' } }), trText('Gasto', 'Spent')),
            h('span', { class: 'fin-chart-legend-item' }, h('span', { class: 'fin-chart-legend-dot', style: { background: '#F87171' } }), trText('Excedido', 'Over'))
          )
        ),
        chartSlot
      ),
      h(
        'div',
        { class: 'fin-chart-card' },
        h(
          'div',
          { class: 'fin-chart-head' },
          h('span', { class: 'fin-chart-title' }, trText(`Ritmo Diario Acumulado (Hoy: Día ${now.getDate()})`, `Cumulative Daily Pace (Today: Day ${now.getDate()})`)),
          h(
            'div',
            { class: 'fin-chart-legend' },
            h('span', { class: 'fin-chart-legend-item' }, h('span', { class: 'fin-chart-legend-dot', style: { background: '#38BDF8' } }), trText('Real', 'Actual')),
            h('span', { class: 'fin-chart-legend-item' }, h('span', { class: 'fin-chart-legend-dot', style: { background: '#94A3B8' } }), trText('Línea ideal', 'Ideal line'))
          )
        ),
        paceChartSlot
      )
    )
  );

  const goalsSection = renderSavingsGoalsSection(tr, subAccounts);
  const goalSimulator = buildSavingsGoalSimulator(scopedLiquidityCents, scopedInvestments);
  const sumCatsBudget = Object.values(draftBudgets).reduce((s, v) => s + safeInt(v, 0), 0);
  const effectivePoolBudget = draftGlobalCap > 0 ? draftGlobalCap : sumCatsBudget > 0 ? sumCatsBudget : totalMonthIncome;
  const remainingPoolBudget = effectivePoolBudget - totalMonthSpent;
  const dailySafeBudget = effectivePoolBudget > 0 ? Math.round(remainingPoolBudget / daysRemaining) : 0;
  const pacePctBudget = effectivePoolBudget > 0 ? Math.round((totalMonthSpent / effectivePoolBudget) * 100) : 0;
  const goalsList = Array.isArray(tr.savings_goals) ? tr.savings_goals : [];
  const totalGoalTarget = goalsList.reduce((s, g) => s + Math.max(0, safeInt(g.target_cents, 0)), 0);
  const totalGoalSaved = goalsList.reduce((s, g) => s + Math.max(0, safeInt(g.saved_cents, 0)), 0);
  const goalsPct = totalGoalTarget > 0 ? Math.round((totalGoalSaved / totalGoalTarget) * 100) : 0;
  const budgetExplainStrip = renderFinanceExplainStrip(
    trText('Lectura rápida de Presupuestos y Metas', 'Budgets & Goals Quick Read'),
    trText('Explicación automática de tu tope mensual, ritmo de gasto diario y metas.', 'Automatic breakdown of your monthly cap, daily spending pace, and goals.'),
    [
      {
        icon: 'target',
        tone: remainingPoolBudget < 0 ? 'is-danger' : pacePctBudget > 85 ? 'is-warning' : 'is-positive',
        title: trText('Límite diario sugerido', 'Suggested daily limit'),
        kpi: effectivePoolBudget > 0 ? `${formatMoney(dailySafeBudget)}/${trText('día', 'day')}` : trText('Sin tope', 'No cap'),
        pct: Math.max(6, Math.min(100, pacePctBudget || 18)),
        meta: effectivePoolBudget > 0
          ? trText(`Quedan ${formatMoney(Math.max(0, remainingPoolBudget))} para ${daysRemaining} días`, `${formatMoney(Math.max(0, remainingPoolBudget))} left for ${daysRemaining} days`)
          : trText('Definí un Tope Mensual Global para activar el límite diario', 'Set a Global Monthly Cap to activate the daily limit'),
        explain: trText('Divide tu saldo disponible del presupuesto entre los días que restan del mes.', 'Divides remaining budget balance by the remaining days of the month.'),
        explanation: effectivePoolBudget > 0
          ? trText(
              `Tenés un presupuesto efectivo de ${formatMoney(effectivePoolBudget)} y llevás gastados ${formatMoney(totalMonthSpent)} (${pacePctBudget}%). Repartiendo lo restante en ${daysRemaining} días, podés gastar hasta ${formatMoney(Math.max(0, dailySafeBudget))} por día sin pasarte.`,
              `You have an effective budget of ${formatMoney(effectivePoolBudget)} and spent ${formatMoney(totalMonthSpent)} (${pacePctBudget}%). Spreading the remainder over ${daysRemaining} days gives up to ${formatMoney(Math.max(0, dailySafeBudget))} per day without overspending.`
            )
          : trText('Configurá tu Tope Mensual Global o asigná montos por categoría con el botón 50/30/20.', 'Set your Global Monthly Cap or assign category limits with the 50/30/20 button.'),
        formula: trText('Fórmula: (Presupuesto efectivo − Gasto acumulado del mes) ÷ Días restantes', 'Formula: (Effective budget − Month-to-date spending) ÷ Days remaining'),
        items: expCats
          .filter((c) => (spentByCat[c.id] || 0) > 0)
          .map((c) => ({
            label: c.name,
            amountCents: spentByCat[c.id] || 0,
            color: c.color || '#38BDF8',
            pct: totalMonthSpent > 0 ? Math.round(((spentByCat[c.id] || 0) / totalMonthSpent) * 100) : 0,
          })),
      },
      {
        icon: 'shield',
        tone: pacePctBudget > 100 ? 'is-danger' : pacePctBudget > 80 ? 'is-warning' : 'is-positive',
        title: trText('Ejecución del mes', 'Monthly execution'),
        kpi: `${pacePctBudget}%`,
        pct: Math.max(6, Math.min(100, pacePctBudget)),
        meta: `${formatMoney(totalMonthSpent)} ${trText('de', 'of')} ${formatMoney(effectivePoolBudget)}`,
        explain: trText('Compara lo ya gastado frente al límite mensual configurado.', 'Compares current spending against your configured monthly limit.'),
        explanation: trText(
          `Hasta hoy ejecutaste ${formatMoney(totalMonthSpent)} dentro del período ${currentYm}. Si mantenés las barras de cada categoría debajo del porcentaje transcurrido del mes, cerrarás con superávit.`,
          `So far you have spent ${formatMoney(totalMonthSpent)} in ${currentYm}. Keeping each category below the elapsed month percentage keeps you in surplus.`
        ),
        formula: trText('Comparación: Gasto del mes ÷ Tope mensual o suma de categorías', 'Comparison: Monthly spending ÷ Monthly cap or category sum'),
        items: expCats
          .filter((c) => (draftBudgets[c.id] || 0) > 0)
          .map((c) => ({
            label: `${c.name} (${trText('Tope', 'Cap')})`,
            amountCents: draftBudgets[c.id] || 0,
            color: c.color || '#38BDF8',
            pct: sumCatsBudget > 0 ? Math.round(((draftBudgets[c.id] || 0) / sumCatsBudget) * 100) : 0,
          })),
      },
      {
        icon: 'trending',
        tone: goalsPct >= 60 ? 'is-positive' : 'is-info',
        title: trText('Avance en metas de ahorro', 'Savings goals progress'),
        kpi: `${goalsPct}%`,
        pct: Math.max(6, Math.min(100, goalsPct)),
        meta: goalsList.length > 0 ? `${formatMoney(totalGoalSaved)} / ${formatMoney(totalGoalTarget)}` : trText('Creá tu primera meta abajo', 'Create your first goal below'),
        explain: trText('Suma de todos tus fondos reservados frente al objetivo total.', 'Sum of all reserved goal funds versus total target.'),
        explanation: goalsList.length > 0
          ? trText(
              `Tenés ${goalsList.length} metas activas con ${formatMoney(totalGoalSaved)} ahorrados sobre un objetivo total de ${formatMoney(totalGoalTarget)}.`,
              `You have ${goalsList.length} active goals with ${formatMoney(totalGoalSaved)} saved out of a ${formatMoney(totalGoalTarget)} total target.`
            )
          : trText('Agregá una meta (ej. Fondo de emergencia o Viaje) para seguir aportes mensuales.', 'Add a goal (e.g. Emergency Fund or Travel) to track monthly deposits.'),
        formula: trText('Fórmula: Suma ahorrada en metas ÷ Suma de objetivos', 'Formula: Sum saved across goals ÷ Sum of targets'),
        items: goalsList.map((g, i) => ({
          label: g.title || trText('Meta', 'Goal'),
          amountCents: Math.max(0, safeInt(g.saved_cents, 0)),
          color: ['#34D399', '#38BDF8', '#A78BFA', '#FBBF24'][i % 4],
          pct: totalGoalSaved > 0 ? Math.round((Math.max(0, safeInt(g.saved_cents, 0)) / totalGoalSaved) * 100) : 0,
        })),
      },
    ]
  );
  const annualProvisionsNode = renderAnnualProvisionsAndSacSection({
    tr,
    parseAmountToCents: parseCalculatorToCents,
    formatMoney,
  });
  const blocks = organizeFoldableFinanceBlocks(
    [
      { id: 'budget_explain', slot: 'top', icon: 'activity', color: '#A78BFA', title: trText('Claves de Presupuesto', 'Budget Highlights'), kpi: `${pacePctBudget}%`, node: budgetExplainStrip },
      { id: 'budget_sim', fullWidth: true, icon: 'sliders', color: '#38BDF8', title: trText('Presupuestos por categoría', 'Category budgets'), node: simulatorSection },
      { id: 'budget_provisions', fullWidth: true, icon: 'calendar', color: '#A78BFA', title: trText('Provisión Anual (/12) y Aguinaldo (SAC)', 'Annual Provisions (/12) & SAC'), node: annualProvisionsNode },
      { id: 'budget_goals', icon: 'target', color: '#34D399', title: trText('Metas de ahorro', 'Savings goals'), kpi: `${goalsList.length}`, node: goalsSection },
      { node: goalSimulator, slot: 'right' },
    ],
    onRefresh,
    { leftIds: ['budget_goals'], rightIds: [] }
  );

  return h('div', { style: { display: 'flex', flexDirection: 'column', gap: '16px' } }, ...blocks);
}

// ============================================================================
// Sub-vista: BI Personal (Motor de Insights Automáticos + 5 Gráficos BI)
// ============================================================================
function renderBiPersonalView(
  tr,
  scopedTx,
  subAccounts,
  accountBalances,
  scopedLiquidityCents,
  scopedInvestments,
  scopedRecurring,
  scopedInstallments,
  onRefresh = null
) {
  const ct = getActiveChartTheme();
  const anchorYm = resolveReferenceAnchorMonth(scopedTx);
  const prevYm = addMonthsToYm(anchorYm, -1);
  const [ay, am] = anchorYm.split('-').map((n) => Number(n));
  const daysInAnchor = new Date(ay || 2026, am || 1, 0).getDate();
  const todayStr = todayIsoDate();
  const isCurrentAnchor = todayStr.startsWith(anchorYm);
  const elapsedDays = isCurrentAnchor ? Math.max(1, Math.min(daysInAnchor, new Date().getDate())) : daysInAnchor;

  const anchorExpTx = scopedTx.filter((t) => isRealConsumptionExpense(t) && String(t.date || '').startsWith(anchorYm));
  const anchorIncTx = scopedTx.filter((t) => !t.deleted_at && t.kind === 'income' && String(t.date || '').startsWith(anchorYm));
  const prevExpTx = scopedTx.filter((t) => isRealConsumptionExpense(t) && String(t.date || '').startsWith(prevYm));
  const prevIncTx = scopedTx.filter((t) => !t.deleted_at && t.kind === 'income' && String(t.date || '').startsWith(prevYm));

  const monthExp = anchorExpTx.reduce((s, t) => s + safeInt(t.amount_cents, 0), 0);
  const monthInc = anchorIncTx.reduce((s, t) => s + safeInt(t.amount_cents, 0), 0);
  const prevExp = prevExpTx.reduce((s, t) => s + safeInt(t.amount_cents, 0), 0);
  const prevInc = prevIncTx.reduce((s, t) => s + safeInt(t.amount_cents, 0), 0);

  const expCats = getExpenseCategories(tr);
  const catStats = new Map();
  expCats.forEach((c, idx) => {
    catStats.set(c.id, {
      id: c.id,
      name: c.name,
      color: resolveChartCategoryColor(c.id, c.color, idx, ct),
      icon: c.icon || 'wallet',
      spent: 0,
      count: 0,
    });
  });
  for (const tx of anchorExpTx) {
    const disp = resolveTxCategoryDisplay(tx, tr);
    if (!catStats.has(disp.id)) {
      catStats.set(disp.id, {
        id: disp.id,
        name: disp.label,
        color: resolveChartCategoryColor(disp.id, disp.color, catStats.size, ct),
        icon: disp.icon || 'wallet',
        spent: 0,
        count: 0,
      });
    }
    const st = catStats.get(disp.id);
    st.spent += safeInt(tx.amount_cents, 0);
    st.count += 1;
  }
  const rankedCats = Array.from(catStats.values()).sort((a, b) => b.spent - a.spent);
  const topCat = rankedCats[0];
  const topCatPct = monthExp > 0 && topCat ? Math.round((topCat.spent / monthExp) * 100) : 0;

  const catBudgetSum = Object.values(tr.category_budgets || {}).reduce((s, v) => s + safeInt(v, 0), 0);
  const effectiveCap = safeInt(tr.monthly_budget_cents, 0) > 0
    ? safeInt(tr.monthly_budget_cents, 0)
    : catBudgetSum > 0
      ? catBudgetSum
      : monthInc;
  const fixedFlows = computePendingFixedFlowsForMonth({
    anchorYm,
    scopedRecurring,
    scopedObls: (Array.isArray(tr?.obligations) ? tr.obligations : []).filter(
      (o) => !o.account_id || subAccounts.some((a) => a.id === o.account_id)
    ),
    scopedInstallments,
    anchorTx: [...anchorExpTx, ...anchorIncTx],
  });
  const remainingDays = Math.max(0, daysInAnchor - elapsedDays);
  const varExpSoFar = anchorExpTx
    .filter((t) => !t.recurring_id && !t.obligation_id)
    .reduce((s, t) => s + safeInt(t.amount_cents, 0), 0);
  const dailyBurn = elapsedDays > 0 ? Math.round(monthExp / elapsedDays) : 0;
  const varDailyBurn = elapsedDays > 0 ? Math.round(varExpSoFar / elapsedDays) : 0;
  const remainingVarExp = Math.round(varDailyBurn * remainingDays);
  const pendingFixedOutCents = fixedFlows.pendingFixedExpCents + fixedFlows.pendingOblCents;
  const projectedMonthExp = monthExp + remainingVarExp + pendingFixedOutCents;
  const projectedMonthInc = monthInc + fixedFlows.pendingFixedIncCents;
  const projectedNetCents = projectedMonthInc - projectedMonthExp;
  const projectedClosingBalanceCents =
    scopedLiquidityCents + fixedFlows.pendingFixedIncCents - remainingVarExp - pendingFixedOutCents;
  const projVsCapPct = effectiveCap > 0 ? Math.round((projectedMonthExp / effectiveCap) * 100) : 0;

  const fixedExpMonthly = fixedFlows.totalMonthlyFixedExpCents + fixedFlows.totalMonthlyOblCents;
  const pendingInstMonthly = fixedFlows.totalMonthlyInstCents;
  const totalCommitted = fixedExpMonthly + pendingInstMonthly;

  // Consumo mensual estructural/histórico real para Colchón de Liquidez (no usa proyección inflada de fin de mes)
  const histExpMonthsMap = new Map();
  for (const tx of scopedTx) {
    if (!isRealConsumptionExpense(tx)) continue;
    const txYm = String(tx.date || '').slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(txYm)) continue;
    histExpMonthsMap.set(txYm, (histExpMonthsMap.get(txYm) || 0) + safeInt(tx.amount_cents, 0));
  }
  const completedHistExp = [...histExpMonthsMap.entries()]
    .filter(([ymKey, amt]) => ymKey !== anchorYm && amt > 0)
    .sort((a, b) => b[0].localeCompare(a[0]))
    .slice(0, 3)
    .map(([, amt]) => amt);
  const avgHistMonthlyExpCents =
    completedHistExp.length > 0
      ? Math.round(completedHistExp.reduce((s, v) => s + v, 0) / completedHistExp.length)
      : 0;
  const runwayMonthlyBurn = Math.max(
    100,
    avgHistMonthlyExpCents > 0
      ? Math.max(avgHistMonthlyExpCents, totalCommitted)
      : (totalCommitted > 0 ? Math.max(totalCommitted, monthExp) : monthExp) || 10000
  );
  const runwayBurnBasisLabel =
    avgHistMonthlyExpCents > 0
      ? trText(`promedio histórico ${completedHistExp.length}m / base fija`, `${completedHistExp.length}mo avg / fixed base`)
      : trText('gasto base mensual (fijos + acumulado)', 'monthly base spend (fixed + YTD)');
  const classifiedBiIncome = computeClassifiedMonthIncomes(scopedTx, tr, anchorYm);
  const fixedIncMonthly = Math.max(fixedFlows.totalMonthlyFixedIncCents, classifiedBiIncome.fixedCoverageIncomeCents);
  const baseIncomeRef = Math.max(classifiedBiIncome.baseBudgetIncomeCents, fixedIncMonthly) > 0 ? Math.max(classifiedBiIncome.baseBudgetIncomeCents, fixedIncMonthly) : prevInc;
  const freeMarginCents = baseIncomeRef - totalCommitted;
  const committedPct = baseIncomeRef > 0 ? Math.round((totalCommitted / baseIncomeRef) * 100) : 0;
  const fixedCovMetrics = computeFixedCoverageMetrics(fixedIncMonthly, totalCommitted, formatMoney);
  const fixedCoveragePct = fixedCovMetrics.coveragePct;

  const monthProgressRatio = elapsedDays / Math.max(1, daysInAnchor);
  const fastPaceCats = [];
  for (const cat of expCats) {
    const cap = safeInt(tr.category_budgets?.[cat.id], 0);
    if (cap <= 0) continue;
    const spent = catStats.get(cat.id)?.spent || 0;
    const useRatio = spent / cap;
    if (useRatio >= 1 || useRatio > monthProgressRatio + 0.12) {
      fastPaceCats.push({ name: cat.name, pct: Math.round(useRatio * 100), over: useRatio >= 1 });
    }
  }

  const momDiff = monthExp - prevExp;
  const momPct = prevExp > 0 ? Math.round((momDiff / prevExp) * 100) : 0;

  const positiveAccs = subAccounts
    .map((a) => ({ name: a.name, bal: safeInt(accountBalances[a.id], 0) }))
    .sort((a, b) => b.bal - a.bal);
  const negativeAccs = positiveAccs.filter((a) => a.bal < 0);
  const topBank = positiveAccs[0];
  const topBankShare = scopedLiquidityCents > 0 && topBank ? Math.round((topBank.bal / scopedLiquidityCents) * 100) : 0;
  const totalInvCents = (scopedInvestments || []).reduce((s, inv) => s + (isLinkedWalletInvestment(inv) ? 0 : Math.max(0, computeInvestmentCurrentValueCents(inv))), 0);

  const totalReserveCents = Math.max(0, scopedLiquidityCents) + Math.max(0, totalInvCents);
  const runwayMonths = totalReserveCents / runwayMonthlyBurn;

  const insightSpecs = [
    {
      key: 'top_cat',
      tone: topCatPct >= 45 ? 'is-warning' : 'is-info',
      icon: topCat?.icon || 'flame',
      title: trText('Mayor fuga de gasto', 'Top expense leak'),
      kpi: topCat && topCat.spent > 0 ? formatMoney(topCat.spent) : '$0',
      pct: Math.max(0, Math.min(100, topCatPct)),
      meta: topCat && topCat.spent > 0
        ? trText(`${topCat.name} · ${topCatPct}% del gasto mensual (${topCat.count} mov.)`, `${topCat.name} · ${topCatPct}% of monthly spend (${topCat.count} tx)`)
        : trText('Sin gastos registrados en el período', 'No expenses recorded in this period'),
      explain: topCat && topCat.spent > 0
        ? trText(`Tu rubro más pesado consume ${topCatPct}% del total egresado.`, `Your heaviest category consumes ${topCatPct}% of total outflows.`)
        : trText('Registrá un gasto para identificar en qué categoría se concentra tu egreso.', 'Record an expense to identify which category concentrates your spending.'),
      formula: trText('Gasto del rubro principal ÷ Total de gastos del mes × 100.', 'Top category spend ÷ Total monthly spend × 100.'),
    },
    {
      key: 'projection',
      tone: projectedNetCents >= 0 ? 'is-positive' : 'is-danger',
      icon: 'trending',
      title: trText('Proyección fin de mes', 'Month-end projection'),
      kpi: `${projectedNetCents >= 0 ? '+' : ''}${formatMoney(projectedNetCents)}`,
      pct: projectedMonthInc > 0
        ? Math.max(6, Math.min(100, Math.round((Math.max(0, projectedNetCents) / Math.max(1, projectedMonthInc)) * 100)))
        : 20,
      meta: trText(
        `Saldo cierre est.: ${formatMoney(projectedClosingBalanceCents)} · Ing. ${formatMoney(projectedMonthInc)} vs. Gasto ${formatMoney(projectedMonthExp)}`,
        `Est. closing bal.: ${formatMoney(projectedClosingBalanceCents)} · In ${formatMoney(projectedMonthInc)} vs. Spend ${formatMoney(projectedMonthExp)}`
      ),
      explain: trText(
        'Proyecta el resultado neto de fin de mes cruzando tus ingresos (cobrados + fijos por cobrar) contra tus gastos estimados totales.',
        'Projects month-end net outcome by combining actual + upcoming fixed income against total projected spending.'
      ),
      formula: trText(
        `Resultado est. = (${formatMoney(monthInc)} + ${formatMoney(fixedFlows.pendingFixedIncCents)} ing.) − (${formatMoney(monthExp)} + ${formatMoney(remainingVarExp)} var. + ${formatMoney(pendingFixedOutCents)} fijos) | Saldo cierre: ${formatMoney(projectedClosingBalanceCents)}`,
        `Est. net = (${formatMoney(monthInc)} + ${formatMoney(fixedFlows.pendingFixedIncCents)} in) − ${formatMoney(projectedMonthExp)} spend | Closing bal.: ${formatMoney(projectedClosingBalanceCents)}`
      ),
    },
    {
      key: 'projected_spend',
      tone: effectiveCap > 0 ? (projVsCapPct > 105 ? 'is-danger' : projVsCapPct > 85 ? 'is-warning' : 'is-info') : 'is-info',
      icon: 'receipt',
      title: trText('Proyección de gasto del mes', 'Projected Monthly Spend'),
      kpi: formatMoney(projectedMonthExp),
      pct: effectiveCap > 0 ? Math.max(4, Math.min(100, projVsCapPct)) : 45,
      meta: trText(
        `Ya pagado ${formatMoney(monthExp)} + Var. est. ${formatMoney(remainingVarExp)} + Fijos pend. ${formatMoney(pendingFixedOutCents)}`,
        `Paid ${formatMoney(monthExp)} + Est. var. ${formatMoney(remainingVarExp)} + Pending fixed ${formatMoney(pendingFixedOutCents)}`
      ),
      explain: trText(
        `Estima cuánto sumarás en egresos totales al cierre de ${anchorYm} sin mezclar ingresos.`,
        `Estimates total monthly outflows by the end of ${anchorYm} strictly on the expense side.`
      ),
      formula: trText(
        `Gasto est. = ${formatMoney(monthExp)} pagado + (${remainingDays}d × ${formatMoney(varDailyBurn)}/d) + ${formatMoney(pendingFixedOutCents)} fijos/boletas pend.`,
        `Est. spend = ${formatMoney(monthExp)} paid + (${remainingDays}d × ${formatMoney(varDailyBurn)}/d) + ${formatMoney(pendingFixedOutCents)} pending fixed.`
      ),
    },
    {
      key: 'fixed_coverage',
      tone: fixedCovMetrics.tone,
      icon: 'repeat',
      title: trText('Cobertura Fijos vs Ingresos', 'Fixed Coverage vs Income'),
      kpi: fixedCovMetrics.kpiText,
      pct: Math.max(0, Math.min(100, fixedCoveragePct)),
      meta: fixedCovMetrics.headline,
      explain: trText('Mide si tus ingresos computables cubren tus gastos fijos, servicios y cuotas. Muestra 0% sin ingresos, déficit exacto si no alcanza o 100% + margen libre.', 'Measures whether computable income covers fixed bills and installments (0% if no income, exact deficit if short, or 100% + free margin).'),
      formula: trText(
        `Ingresos computables: ${formatMoney(fixedIncMonthly)} vs Compromisos fijos: ${formatMoney(totalCommitted)}.`,
        `Computable income: ${formatMoney(fixedIncMonthly)} vs Fixed commitments: ${formatMoney(totalCommitted)}.`
      ),
    },
    {
      key: 'margin',
      tone: baseIncomeRef > 0 ? (freeMarginCents < 0 ? 'is-danger' : committedPct > 65 ? 'is-warning' : 'is-positive') : 'is-info',
      icon: 'shield',
      title: trText('Margen libre mensual', 'Monthly free margin'),
      kpi: baseIncomeRef > 0 ? formatMoney(freeMarginCents) : formatMoney(totalCommitted),
      pct: baseIncomeRef > 0 ? Math.max(4, Math.min(100, 100 - Math.min(100, committedPct))) : 50,
      meta: trText(`Fijos ${formatMoney(fixedExpMonthly)} + Cuotas ${formatMoney(pendingInstMonthly)} comprometidos`, `Fixed ${formatMoney(fixedExpMonthly)} + Installments ${formatMoney(pendingInstMonthly)} committed`),
      explain: trText('Muestra cuánto te queda libre después de descontar tus obligaciones fijas y cuotas.', 'Shows how much stays free after deducting your fixed obligations and installments.'),
    },
    {
      key: 'budget_pace',
      tone: fastPaceCats.some((x) => x.over) ? 'is-danger' : fastPaceCats.length > 0 ? 'is-warning' : 'is-positive',
      icon: 'target',
      title: trText('Ritmo presupuestario', 'Budget pace'),
      kpi: fastPaceCats.length > 0 ? trText(`${fastPaceCats.length} en alerta`, `${fastPaceCats.length} alerting`) : trText('En rango', 'On track'),
      pct: Math.max(5, Math.min(100, Math.round(monthProgressRatio * 100))),
      meta: fastPaceCats.length > 0
        ? fastPaceCats.slice(0, 3).map((x) => `${x.name} (${x.pct}%)`).join(' · ')
        : trText(`Avance equilibrado del mes: ${Math.round(monthProgressRatio * 100)}% transcurrido`, `Balanced month pace: ${Math.round(monthProgressRatio * 100)}% elapsed`),
      explain: trText('Detecta categorías que se están consumiendo más rápido que los días transcurridos.', 'Detects categories being consumed faster than the elapsed days of the month.'),
    },
    {
      key: 'mom_delta',
      tone: prevExp > 0 ? (momPct > 10 ? 'is-warning' : momPct < -5 ? 'is-positive' : 'is-info') : 'is-info',
      icon: 'activity',
      title: trText(`Delta vs ${prevYm}`, `Delta vs ${prevYm}`),
      kpi: prevExp > 0 ? `${momPct > 0 ? '+' : ''}${momPct}%` : trText('N/D', 'N/A'),
      pct: prevExp > 0 ? Math.max(6, Math.min(100, Math.round((monthExp / Math.max(1, prevExp)) * 50))) : 20,
      meta: prevExp > 0
        ? trText(`Diferencia de ${momDiff <= 0 ? '-' : '+'}${formatMoney(Math.abs(momDiff))} en egresos frente a ${prevYm}`, `Difference of ${momDiff <= 0 ? '-' : '+'}${formatMoney(Math.abs(momDiff))} in spending vs ${prevYm}`)
        : trText(`Ingresos en ${anchorYm}: ${formatMoney(monthInc)}`, `Income in ${anchorYm}: ${formatMoney(monthInc)}`),
      explain: trText('Compara el gasto acumulado de este mes contra el período anterior.', 'Compares this month’s cumulative spending against the previous period.'),
    },
    {
      key: 'patrimony',
      tone: negativeAccs.length > 0 ? 'is-danger' : topBankShare >= 80 && subAccounts.length > 1 ? 'is-warning' : 'is-positive',
      icon: 'bank',
      title: trText('Patrimonio y concentración', 'Net worth & concentration'),
      kpi: formatMoney(scopedLiquidityCents + totalInvCents),
      pct: Math.max(6, Math.min(100, topBankShare || 100)),
      meta: negativeAccs.length > 0
        ? trText(`Alerta negativa en ${negativeAccs[0].name} (${formatMoney(negativeAccs[0].bal)})`, `Negative alert in ${negativeAccs[0].name} (${formatMoney(negativeAccs[0].bal)})`)
        : topBank
          ? trText(`${topBank.name} concentra ${topBankShare}% · Inversiones: ${formatMoney(totalInvCents)}`, `${topBank.name} holds ${topBankShare}% · Investments: ${formatMoney(totalInvCents)}`)
          : trText(`${subAccounts.length} cuentas activas`, `${subAccounts.length} active accounts`),
      explain: trText('Suma saldos líquidos + inversiones y mide si dependés demasiado de una sola cuenta.', 'Sums liquid balances + investments and checks if you rely too heavily on a single account.'),
    },
    {
      key: 'liquidity_runway',
      tone: runwayMonths >= 3 ? 'is-positive' : runwayMonths >= 1.5 ? 'is-info' : 'is-warning',
      icon: 'shield',
      title: trText('Colchón de liquidez (Runway)', 'Liquidity Buffer (Runway)'),
      kpi: `${runwayMonths.toFixed(1)} ${trText('meses', 'mo')}`,
      pct: Math.max(6, Math.min(100, Math.round((runwayMonths / 6) * 100))),
      meta: trText(
        `Reserva ${formatMoney(totalReserveCents)} cubre ~${runwayMonths.toFixed(1)} meses (${formatMoney(runwayMonthlyBurn)}/m · ${runwayBurnBasisLabel})`,
        `Reserve ${formatMoney(totalReserveCents)} covers ~${runwayMonths.toFixed(1)} months (${formatMoney(runwayMonthlyBurn)}/m)`
      ),
      explain: trText('Cuántos meses de gastos base reales podrías sostener con liquidez + inversiones ante una pausa de ingresos (sin distorsión de proyecciones).', 'How many months of real structural spending your reserve sustains without new income.'),
      formula: trText(`Autonomía = (Liquidez + Inversiones) ÷ Gasto mensual real (${runwayBurnBasisLabel}).`, 'Runway = (Cash + Investments) ÷ Real monthly base spend.'),
    },
  ];

  const reduced = isReducedAnim();

  const openBiInsightDetailModal = (ins) => {
    const activeExpCats = rankedCats.filter((c) => c.spent > 0);
    let breakdownTitle = trText('Distribución de Gastos por Categoría', 'Expense Distribution by Category');
    let explanationFormula = trText('Fórmula: Gasto por categoría ÷ Total de egresos del período', 'Formula: Spending by category ÷ Total period outflows');
    let items = activeExpCats.map((c) => ({
      label: c.name,
      amountCents: c.spent,
      color: c.color || '#38BDF8',
      pct: monthExp > 0 ? Math.round((c.spent / monthExp) * 100) : 0,
      sub: trText(`${c.count} mov.`, `${c.count} tx`),
    }));

    if (ins.key === 'patrimony') {
      breakdownTitle = trText('Distribución de Liquidez e Inversiones', 'Liquidity & Investment Distribution');
      explanationFormula = trText('Fórmula: Saldo disponible por billetera + Valuación actual del portafolio', 'Formula: Available balance per wallet + Current portfolio valuation');
      const totalPat = Math.max(1, scopedLiquidityCents + totalInvCents);
      items = [
        ...positiveAccs
          .filter((a) => a.bal > 0)
          .map((a, i) => ({
            label: a.name,
            amountCents: a.bal,
            color: ['#38BDF8', '#34D399', '#A78BFA', '#FBBF24'][i % 4],
            pct: Math.round((a.bal / totalPat) * 100),
            sub: trText('Liquidez', 'Liquidity'),
          })),
        ...(totalInvCents > 0
          ? [{
              label: trText('Portafolio de Inversiones', 'Investment Portfolio'),
              amountCents: totalInvCents,
              color: '#FBBF24',
              pct: Math.round((totalInvCents / totalPat) * 100),
              sub: trText('Activos', 'Assets'),
            }]
          : []),
      ];
    } else if (ins.key === 'margin' && (fixedExpMonthly > 0 || pendingInstMonthly > 0 || freeMarginCents > 0)) {
      breakdownTitle = trText('Composición del Margen y Compromisos', 'Margin & Commitments Breakdown');
      explanationFormula = trText('Fórmula: Ingreso base − (Gastos fijos recurrentes + Cuotas pendientes del mes)', 'Formula: Base income − (Recurring fixed expenses + Pending monthly installments)');
      const refTotal = Math.max(1, fixedExpMonthly + pendingInstMonthly + Math.max(0, freeMarginCents));
      items = [
        { label: trText('Gastos fijos recurrentes', 'Recurring fixed expenses'), amountCents: fixedExpMonthly, color: '#F59E0B', pct: Math.round((fixedExpMonthly / refTotal) * 100), sub: trText('Mensual', 'Monthly') },
        { label: trText('Cuotas pendientes del mes', 'Pending monthly installments'), amountCents: pendingInstMonthly, color: '#F43F5E', pct: Math.round((pendingInstMonthly / refTotal) * 100), sub: trText('Cuotas', 'Installments') },
        { label: trText('Margen disponible', 'Available margin'), amountCents: Math.max(0, freeMarginCents), color: '#10B981', pct: Math.round((Math.max(0, freeMarginCents) / refTotal) * 100), sub: trText('Libre', 'Free') },
      ];
    } else if (ins.key === 'projection') {
      breakdownTitle = trText(`Proyección Neto Fin de Mes (${anchorYm})`, `Month-End Net Projection (${anchorYm})`);
      explanationFormula = trText(
        `Ingresos est. (${formatMoney(projectedMonthInc)}) − Gasto est. (${formatMoney(projectedMonthExp)}) = ${projectedNetCents >= 0 ? '+' : ''}${formatMoney(projectedNetCents)} | Saldo cierre est.: ${formatMoney(projectedClosingBalanceCents)}`,
        `Est. in (${formatMoney(projectedMonthInc)}) − Est. spend (${formatMoney(projectedMonthExp)}) = ${formatMoney(projectedNetCents)} | Est. closing bal.: ${formatMoney(projectedClosingBalanceCents)}`
      );
      const projDenom = Math.max(1, projectedMonthExp, projectedMonthInc, Math.abs(projectedClosingBalanceCents));
      items = [
        { label: trText('Ingresos ya cobrados en el mes', 'Income already collected'), amountCents: monthInc, color: '#10B981', pct: Math.round((monthInc / projDenom) * 100), sub: trText('Cobrado', 'Collected') },
        { label: trText('Ingresos fijos por cobrar este mes', 'Pending fixed income this month'), amountCents: fixedFlows.pendingFixedIncCents, color: '#34D399', pct: Math.round((fixedFlows.pendingFixedIncCents / projDenom) * 100), sub: trText(`${fixedFlows.pendingIncItems.length} ingreso(s)`, `${fixedFlows.pendingIncItems.length} income(s)`) },
        { label: trText(`Gastos ya pagados (${elapsedDays} días)`, `Already spent (${elapsedDays} days)`), amountCents: monthExp, color: '#38BDF8', pct: Math.round((monthExp / projDenom) * 100), sub: trText('Pagado', 'Paid') },
        { label: trText(`Variable restante (${remainingDays}d × ${formatMoney(varDailyBurn)})`, `Remaining variable (${remainingDays}d)`), amountCents: remainingVarExp, color: '#FBBF24', pct: Math.round((remainingVarExp / projDenom) * 100), sub: trText('Ritmo variable', 'Variable pace') },
        { label: trText('Fijos y boletas pendientes del mes', 'Pending fixed & utility bills'), amountCents: pendingFixedOutCents, color: '#F87171', pct: Math.round((pendingFixedOutCents / projDenom) * 100), sub: trText(`${fixedFlows.pendingExpItems.length} ítem(s)`, `${fixedFlows.pendingExpItems.length} item(s)`) },
      ];
    } else if (ins.key === 'projected_spend') {
      breakdownTitle = trText(`Proyección de Gasto del Mes (${anchorYm})`, `Projected Monthly Spend (${anchorYm})`);
      explanationFormula = trText(
        `Gasto est. = ${formatMoney(monthExp)} ya pagado + ${formatMoney(remainingVarExp)} var. (${remainingDays}d) + ${formatMoney(pendingFixedOutCents)} fijos/boletas pend.`,
        `Est. spend = ${formatMoney(monthExp)} spent + ${formatMoney(remainingVarExp)} var. (${remainingDays}d) + ${formatMoney(pendingFixedOutCents)} pending fixed`
      );
      const spendDenom = Math.max(1, projectedMonthExp);
      items = [
        { label: trText(`Ya gastado (${elapsedDays} días)`, `Already spent (${elapsedDays} days)`), amountCents: monthExp, color: '#38BDF8', pct: Math.round((monthExp / spendDenom) * 100), sub: trText('Acumulado', 'Cumulative') },
        { label: trText(`Variable restante (${remainingDays}d × ${formatMoney(varDailyBurn)})`, `Remaining variable (${remainingDays}d)`), amountCents: remainingVarExp, color: '#FBBF24', pct: Math.round((remainingVarExp / spendDenom) * 100), sub: trText('Ritmo variable', 'Variable pace') },
        { label: trText('Fijos y boletas pendientes del mes', 'Pending fixed & utility bills'), amountCents: pendingFixedOutCents, color: '#F87171', pct: Math.round((pendingFixedOutCents / spendDenom) * 100), sub: trText(`${fixedFlows.pendingExpItems.length} ítem(s)`, `${fixedFlows.pendingExpItems.length} item(s)`) },
      ];
    } else if (ins.key === 'fixed_coverage') {
      breakdownTitle = trText('Cruce: Ingresos Fijos vs. Compromisos Fijos', 'Cross-Check: Fixed Income vs. Fixed Commitments');
      explanationFormula = trText('Compara ingresos fijos mensuales contra gastos fijos recurrentes, boletas marcadas como fijas y cuotas activas.', 'Compares fixed monthly income against fixed expenses, recurring bills, and active installments.');
      const covMax = Math.max(1, fixedIncMonthly + totalCommitted);
      items = [
        { label: trText('Ingresos fijos mensuales', 'Monthly fixed income'), amountCents: fixedIncMonthly, color: '#34D399', pct: Math.round((fixedIncMonthly / covMax) * 100), sub: trText(`Pend. cobrar: ${formatMoney(fixedFlows.pendingFixedIncCents)}`, `Pending in: ${formatMoney(fixedFlows.pendingFixedIncCents)}`) },
        { label: trText('Gastos fijos y boletas fijas', 'Fixed expenses & bills'), amountCents: fixedExpMonthly, color: '#F59E0B', pct: Math.round((fixedExpMonthly / covMax) * 100), sub: trText('Mensual', 'Monthly') },
        { label: trText('Cuotas activas del mes', 'Active monthly installments'), amountCents: pendingInstMonthly, color: '#F43F5E', pct: Math.round((pendingInstMonthly / covMax) * 100), sub: trText('Cuotas', 'Installments') },
      ];
    } else if (ins.key === 'liquidity_runway') {
      breakdownTitle = trText('Composición del Colchón de Liquidez', 'Liquidity Runway Composition');
      explanationFormula = trText(`Reserva total (${formatMoney(totalReserveCents)}) ÷ Gasto mensual real (${formatMoney(runwayMonthlyBurn)} · ${runwayBurnBasisLabel}) = ${runwayMonths.toFixed(1)} meses`, `Total reserve ÷ Real monthly base spend = ${runwayMonths.toFixed(1)} months`);
      const resDenom = Math.max(1, totalReserveCents);
      items = [
        { label: trText('Liquidez inmediata en cuentas', 'Immediate account liquidity'), amountCents: Math.max(0, scopedLiquidityCents), color: '#34D399', pct: Math.round((Math.max(0, scopedLiquidityCents) / resDenom) * 100), sub: trText('Disponible hoy', 'Cash today') },
        { label: trText('Capital en inversiones', 'Invested capital'), amountCents: Math.max(0, totalInvCents), color: '#A78BFA', pct: Math.round((Math.max(0, totalInvCents) / resDenom) * 100), sub: trText('Portafolio', 'Portfolio') },
      ];
    } else if (ins.key === 'budget_pace') {
      breakdownTitle = trText('Consumo por Categoría con Presupuesto', 'Budgeted Category Consumption');
      explanationFormula = trText(`Mes transcurrido: ${Math.round(monthProgressRatio * 100)}%. Categorías por encima avanzan más rápido que el calendario.`, `Month elapsed: ${Math.round(monthProgressRatio * 100)}%. Categories above are progressing faster than the calendar.`);
      const byCatSpent = new Map(rankedCats.map((c) => [c.id, c.spent]));
      const catBudgets = tr?.category_budgets || {};
      const budgetRows = Object.entries(catBudgets)
        .filter(([, cap]) => safeInt(cap, 0) > 0)
        .map(([catKey, capVal], i) => {
          const cap = safeInt(capVal, 0);
          const metaCat = findCategoryByKey(catKey, tr);
          const spent = byCatSpent.get(catKey) || 0;
          const usePct = Math.round((spent / Math.max(1, cap)) * 100);
          return {
            label: trText(`${metaCat?.name || catKey} (Tope ${formatCompactAxis(cap)})`, `${metaCat?.name || catKey} (Cap ${formatCompactAxis(cap)})`),
            amountCents: spent,
            color: usePct >= 100 ? '#F87171' : usePct > Math.round(monthProgressRatio * 100) + 12 ? '#FBBF24' : metaCat?.color || ['#38BDF8', '#34D399', '#A78BFA'][i % 3],
            pct: Math.max(4, usePct),
            sub: trText(`${usePct}% del tope`, `${usePct}% of cap`),
          };
        });
      if (budgetRows.length > 0) items = budgetRows;
    } else if (ins.key === 'mom_delta') {
      breakdownTitle = trText(`Comparativa Mensual (${prevYm} vs ${anchorYm})`, `Monthly Comparison (${prevYm} vs ${anchorYm})`);
      explanationFormula = trText('Fórmula: ((Gasto mes actual − Gasto mes anterior) ÷ Gasto mes anterior) × 100', 'Formula: ((Current month spend − Previous month spend) ÷ Previous month spend) × 100');
      const cmpMax = Math.max(1, monthExp + prevExp);
      items = [
        { label: trText(`Egresos ${anchorYm} (Actual)`, `Outflows ${anchorYm} (Current)`), amountCents: monthExp, color: '#38BDF8', pct: Math.round((monthExp / cmpMax) * 100), sub: trText('Actual', 'Current') },
        { label: trText(`Egresos ${prevYm} (Anterior)`, `Outflows ${prevYm} (Previous)`), amountCents: prevExp, color: '#94A3B8', pct: Math.round((prevExp / cmpMax) * 100), sub: trText('Anterior', 'Previous') },
        { label: trText(`Ingresos ${anchorYm}`, `Income ${anchorYm}`), amountCents: monthInc, color: '#34D399', pct: Math.round((monthInc / Math.max(1, monthInc + monthExp)) * 100), sub: trText('Ingresos', 'Income') },
      ];
    }

    const totalForDonut = Math.max(1, items.reduce((s, it) => s + Math.max(0, it.amountCents), 0));
    const r = 44;
    const circ = 2 * Math.PI * r;
    let offsetAcc = 0;
    const donutArcs = items
      .filter((it) => it.amountCents > 0)
      .slice(0, 7)
      .map((it, idx) => {
        const dash = (it.amountCents / totalForDonut) * circ;
        const arc = svg('circle', {
          cx: '60',
          cy: '60',
          r: String(r),
          fill: 'none',
          stroke: it.color,
          'stroke-width': '15',
          'stroke-dasharray': reduced ? `${dash.toFixed(2)} ${circ.toFixed(2)}` : `0 ${circ.toFixed(2)}`,
          'stroke-dashoffset': (-offsetAcc).toFixed(2),
          transform: 'rotate(-90 60 60)',
        });
        if (!reduced) {
          arc.style.transition = `stroke-dasharray 0.62s cubic-bezier(0.22, 1, 0.36, 1) ${idx * 65}ms`;
          scheduleChartAnim(() => {
            arc.setAttribute('stroke-dasharray', `${dash.toFixed(2)} ${circ.toFixed(2)}`);
          });
        }
        offsetAcc += dash;
        return arc;
      });

    const donutSvg = svg(
      'svg',
      { viewBox: '0 0 120 120', class: 'bi-modal-donut-svg' },
      svg('circle', { cx: '60', cy: '60', r: String(r), fill: 'none', stroke: 'var(--border-hairline)', 'stroke-width': '15' }),
      ...donutArcs
    );

    const chartBody = items.length > 0
      ? h(
          'div',
          { class: 'bi-modal-breakdown' },
          h(
            'div',
            { class: 'bi-modal-donut-wrap' },
            donutSvg,
            h(
              'div',
              { class: 'bi-modal-donut-center' },
              h('span', { class: 'bi-modal-donut-num mono' }, '100%'),
              h('span', { class: 'bi-modal-donut-sub', title: `${items.length} ${items.length === 1 ? trText('rubro', 'item') : trText('rubros', 'items')}` }, `${items.length} ${items.length === 1 ? trText('rubro', 'item') : trText('rubros', 'items')}`)
            )
          ),
          h(
            'div',
            { class: 'bi-modal-bars' },
            ...items.slice(0, 6).map((it, idx) => {
              const targetPct = `${Math.max(3, Math.min(100, it.pct))}%`;
              const barFillEl = h('div', {
                class: 'bi-modal-bar-fill',
                style: {
                  width: reduced ? targetPct : '0%',
                  background: it.color,
                  transition: reduced ? 'none' : `width 0.54s cubic-bezier(0.22, 1, 0.36, 1) ${idx * 55}ms`,
                },
              });
              if (!reduced) {
                scheduleChartAnim(() => {
                  barFillEl.style.width = targetPct;
                });
              }
              return h(
                'div',
                { class: 'bi-modal-bar-row' },
                h(
                  'div',
                  { class: 'bi-modal-bar-top' },
                  h(
                    'span',
                    { class: 'bi-modal-bar-name' },
                    h('span', { class: 'bi-modal-bar-dot', style: { background: it.color } }),
                    it.label
                  ),
                  h('span', { class: 'bi-modal-bar-val mono' }, `${formatMoney(it.amountCents)} (${it.pct}%)`)
                ),
                h('div', { class: 'bi-modal-bar-track' }, barFillEl)
              );
            })
          )
        )
      : h(
          'div',
          { class: 'sub-hint', style: { padding: '14px', border: '1px dashed var(--border-hairline)', borderRadius: '10px' } },
          trText('Aún no hay movimientos registrados en este período para graficar el desglose.', 'No transactions recorded in this period yet to plot the breakdown.')
        );

    openModal({
      title: ins.title,
      width: '660px',
      dialogClass: 'bi-breakdown-modal',
      body: h(
        'div',
        { class: 'bi-modal-content' },
        h(
          'div',
          { class: `bi-modal-summary ${ins.tone}` },
          h(
            'div',
            { class: 'bi-modal-summary-head' },
            h('span', { class: 'bi-insight-icon' }, financeIconSvg(ins.icon, 18)),
            h('strong', { class: 'bi-modal-summary-kpi mono' }, ins.kpi)
          ),
          h('p', { class: 'bi-modal-summary-desc' }, ins.meta),
          ins.explain ? h('div', { class: 'sub-hint', style: { fontSize: '12px', marginTop: '4px' } }, ins.explain) : null,
          explanationFormula ? h('div', { class: 'sub-hint', style: { fontSize: '11px', marginTop: '2px', opacity: '0.88' } }, explanationFormula) : null
        ),
        h('h4', { class: 'bi-modal-section-title' }, breakdownTitle),
        chartBody
      ),
      footer: [
        h('button', { type: 'button', class: 'btn btn-primary btn-sm', onClick: () => closeModal() }, trText('Entendido', 'Got it')),
      ],
    });
  };

  const insightsGrid = h(
    'div',
    { class: 'bi-insights-grid' },
    ...insightSpecs.map((ins, idx) => {
      const barFill = h('div', {
        class: `bi-insight-bar-fill ${ins.tone}`,
        style: { width: reduced ? `${ins.pct}%` : '0%' },
      });
      if (!reduced) {
        barFill.style.transition = `width 0.55s cubic-bezier(0.22, 1, 0.36, 1) ${idx * 45}ms`;
        scheduleChartAnim(() => {
          barFill.style.width = `${ins.pct}%`;
        });
      }
      return h(
        'article',
        {
          class: `bi-insight-card ${ins.tone} is-interactive`,
          role: 'button',
          tabIndex: '0',
          onClick: () => openBiInsightDetailModal(ins),
          onKeyDown: (ev) => {
            if (ev.key === 'Enter' || ev.key === ' ') {
              ev.preventDefault();
              openBiInsightDetailModal(ins);
            }
          },
        },
        h(
          'div',
          { class: 'bi-insight-head', style: { justifyContent: 'space-between' } },
          h(
            'div',
            { style: { display: 'inline-flex', alignItems: 'center', gap: '7px', minWidth: '0' } },
            h('span', { class: 'bi-insight-icon' }, financeIconSvg(ins.icon, 16)),
            h('span', { class: 'bi-insight-title' }, ins.title)
          ),
          (() => {
            const qBtn = buildHelpQBtn({
              title: ins.title,
              subtitle: trText('Indicador BI · Fórmula y lectura', 'BI Metric · Formula & Guide'),
              explanation: ins.explain || ins.meta,
              formula: ins.formula || '',
            });
            qBtn.addEventListener('click', (ev) => ev.stopPropagation());
            return qBtn;
          })()
        ),
        h('div', { class: 'bi-insight-kpi mono' }, ins.kpi),
        h('div', { class: 'bi-insight-bar' }, barFill),
        h('div', { class: 'bi-insight-meta' }, ins.meta),
        ins.explain ? h('div', { class: 'sub-hint', style: { fontSize: '11px', marginTop: '2px' } }, ins.explain) : null,
        h(
          'div',
          { class: 'bi-insight-cta' },
          h('span', null, trText('Ver explicación y gráfico', 'View explanation & chart')),
          h('span', { class: 'bi-insight-cta-arrow' }, '→')
        )
      );
    })
  );

  const buildBurnRateChart = () => {
    const curDays = new Array(daysInAnchor + 1).fill(0);
    const prevDays = new Array(daysInAnchor + 1).fill(0);
    for (const tx of anchorExpTx) {
      const d = safeInt(String(tx.date || '').slice(8, 10), 0);
      if (d >= 1 && d <= daysInAnchor) curDays[d] += safeInt(tx.amount_cents, 0);
    }
    for (const tx of prevExpTx) {
      const d = Math.min(daysInAnchor, Math.max(1, safeInt(String(tx.date || '').slice(8, 10), 0)));
      if (d >= 1) prevDays[d] += safeInt(tx.amount_cents, 0);
    }
    const dayLabels = [];
    const curArr = [];
    const prevArr = [];
    const idealArr = [];
    let rCur = 0;
    let rPrev = 0;
    for (let d = 1; d <= daysInAnchor; d += 1) {
      dayLabels.push(`D${d}`);
      rPrev += prevDays[d];
      prevArr.push(rPrev);
      if (d <= elapsedDays) {
        rCur += curDays[d];
        curArr.push(rCur);
      } else {
        curArr.push(null);
      }
      idealArr.push(effectiveCap > 0 ? Math.round((effectiveCap * d) / Math.max(1, daysInAnchor)) : 0);
    }

    const burnTitle = trText(`Burn-Rate Acumulado (${anchorYm})`, `Cumulative Burn-Rate (${anchorYm})`);
    const buildBurnCanvas = (chartH = 225) =>
      buildEChartLineArea({
        labels: dayLabels,
        series: [
          { name: trText('Actual', 'Current'), color: ct.primary, width: 2.8, data: curArr },
          ...(rPrev > 0 ? [{ name: prevYm, color: ct.mutedBarTop, dashed: true, area: false, width: 1.9, data: prevArr }] : []),
          ...(effectiveCap > 0 ? [{ name: trText('Guía ideal', 'Ideal guide'), color: ct.warning, dashed: true, area: false, width: 1.8, data: idealArr }] : []),
        ],
        height: chartH,
        valueFormatter: (v) => (v == null ? '—' : formatMoney(v)),
        axisFormatter: (v) => formatCompactAxis(v),
        ariaLabel: burnTitle,
        theme: ct,
      });

    return h(
      'div',
      { class: 'bi-chart-card bi-chart-wide', 'data-bi-burn-rate': '1', 'data-chart-theme-style': ct.style },
      h(
        'div',
        { class: 'fin-chart-head' },
        h(
          'div',
          null,
          h(
            'span',
            { class: 'fin-chart-title', style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
            h('span', { style: { color: ct.primary, display: 'inline-flex' } }, financeIconSvg('activity', 14)),
            burnTitle,
            buildHelpQBtn({
              title: trText('¿Qué es el Burn-Rate Acumulado?', 'What is Cumulative Burn-Rate?'),
              icon: 'activity',
              explanation: trText(
                'Mide a qué velocidad vas consumiendo tu dinero día por día dentro del mes en comparación con el mes anterior y la línea de gasto parejo.',
                'Tracks how fast your spending accumulates day by day compared to last month and the ideal even-pace reference line.'
              ),
              formula: trText('Si la curva principal supera la línea guía, vas gastando más rápido que tu ritmo equilibrado.', 'If the main curve rises above the guide line, spending pace exceeds your steady monthly target.'),
            })
          ),
          h('div', { class: 'fin-chart-sub' }, trText(`Velocidad vs ${prevYm} y guía ideal`, `Pace vs ${prevYm} & ideal guide`))
        ),
        h(
          'div',
          { class: 'fin-chart-legend' },
          h('span', { class: 'fin-chart-legend-item' }, h('span', { class: 'fin-chart-legend-dot', style: { background: ct.primary } }), trText('Actual', 'Current')),
          h('span', { class: 'fin-chart-legend-item' }, h('span', { class: 'fin-chart-legend-dot', style: { background: ct.mutedBarTop } }), trText('Mes anterior', 'Prev. month')),
          h('span', { class: 'fin-chart-legend-item' }, h('span', { class: 'fin-chart-legend-dot', style: { background: ct.warning } }), trText('Guía ideal', 'Ideal guide')),
          buildChartExpandBtn(burnTitle, () =>
            h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
              buildBurnCanvas(340),
              h(
                'div',
                { class: 'fin-bento-expanded-stats' },
                h('div', { class: 'fin-bento-expanded-stat' }, h('span', { class: 'sub-hint' }, trText('Actual mes', 'Month to date')), h('strong', { class: 'mono', style: { color: ct.primary } }, formatMoney(rCur))),
                h('div', { class: 'fin-bento-expanded-stat' }, h('span', { class: 'sub-hint' }, prevYm), h('strong', { class: 'mono' }, formatMoney(rPrev))),
                h('div', { class: 'fin-bento-expanded-stat' }, h('span', { class: 'sub-hint' }, trText('Guía mensual', 'Target cap')), h('strong', { class: 'mono', style: { color: ct.warning } }, formatMoney(effectiveCap)))
              )
            )
          )
        )
      ),
      buildBurnCanvas(225)
    );
  };

  const buildSixMonthTrendChart = () => {
    const months = [];
    for (let i = 5; i >= 0; i -= 1) {
      const dt = new Date(ay || 2026, (am || 1) - 1 - i, 1);
      const ym = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      const lbl = `${String(dt.getMonth() + 1).padStart(2, '0')}/${String(dt.getFullYear()).slice(2)}`;
      months.push({ ym, lbl, inc: 0, exp: 0, net: 0 });
    }
    const byYm = new Map(months.map((m) => [m.ym, m]));
    for (const tx of scopedTx) {
      if (tx.deleted_at || tx.kind === 'transfer') continue;
      const b = byYm.get(String(tx.date || '').slice(0, 7));
      if (!b) continue;
      if (tx.kind === 'income') b.inc += safeInt(tx.amount_cents, 0);
      else b.exp += safeInt(tx.amount_cents, 0);
    }
    months.forEach((m) => {
      m.net = m.inc - m.exp;
    });

    const sixTitle = trText('Tendencia 6 Meses & Ahorro Neto', '6-Month Trend & Net Savings');
    const buildSixCanvas = (chartH = 215) =>
      buildEChartBars({
        labels: months.map((m) => m.lbl),
        series: [
          { name: trText('Ingresos', 'Income'), colorTop: ct.income, colorBot: ct.incomeBot || ct.income, data: months.map((m) => m.inc) },
          { name: trText('Gastos', 'Expenses'), colorTop: ct.expense, colorBot: ct.expenseBot || ct.expense, data: months.map((m) => m.exp) },
          { name: trText('Ahorro neto', 'Net savings'), colorTop: ct.primary, colorBot: ct.primaryBot || ct.primary, data: months.map((m) => Math.max(0, m.net)) },
        ],
        height: chartH,
        valueFormatter: (v) => formatMoney(v),
        axisFormatter: (v) => formatCompactAxis(v),
        ariaLabel: sixTitle,
        theme: ct,
      });

    return h(
      'div',
      { class: 'bi-chart-card', 'data-bi-six-months': '1', 'data-chart-theme-style': ct.style },
      h(
        'div',
        { class: 'fin-chart-head' },
        h(
          'span',
          { class: 'fin-chart-title', style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
          h('span', { style: { color: ct.income, display: 'inline-flex' } }, financeIconSvg('trending', 14)),
          sixTitle,
          buildHelpQBtn({
            title: trText('Tendencia 6 Meses & Ahorro Neto', '6-Month Trend & Net Savings'),
            icon: 'trending',
            explanation: trText('Compara tus ingresos totales contra gastos totales mes por mes, junto al ahorro neto disponible de cada período.', 'Compares total monthly income vs spending alongside net monthly savings.'),
          })
        ),
        h(
          'div',
          { class: 'fin-chart-legend' },
          h('span', { class: 'fin-chart-legend-item' }, h('span', { class: 'fin-chart-legend-dot', style: { background: ct.income } }), trText('Ingresos', 'Income')),
          h('span', { class: 'fin-chart-legend-item' }, h('span', { class: 'fin-chart-legend-dot', style: { background: ct.expense } }), trText('Gastos', 'Expenses')),
          h('span', { class: 'fin-chart-legend-item' }, h('span', { class: 'fin-chart-legend-dot', style: { background: ct.primary } }), trText('Ahorro', 'Savings')),
          buildChartExpandBtn(sixTitle, () =>
            h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
              buildSixCanvas(340),
              h(
                'div',
                { class: 'fin-bento-expanded-stats' },
                ...months.map((m) =>
                  h(
                    'div',
                    { class: 'fin-bento-expanded-stat' },
                    h('span', { class: 'sub-hint mono' }, m.ym),
                    h('strong', { class: 'mono', style: { color: m.net >= 0 ? ct.income : ct.expense } }, `${m.net >= 0 ? '+' : ''}${formatMoney(m.net)}`),
                    h('span', { class: 'sub-hint mono' }, `+${formatCompactAxis(m.inc)} / -${formatCompactAxis(m.exp)}`)
                  )
                )
              )
            )
          )
        )
      ),
      buildSixCanvas(215)
    );
  };

  const buildWeekdayPatternChart = () => {
    const labels = isEn() ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] : ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
    const totals = new Array(7).fill(0);
    const counts = new Array(7).fill(0);
    for (const tx of scopedTx) {
      if (tx.deleted_at || tx.kind !== 'expense' || !tx.date) continue;
      const dt = new Date(`${String(tx.date).slice(0, 10)}T12:00:00`);
      if (Number.isNaN(dt.getTime())) continue;
      const wd = (dt.getDay() + 6) % 7;
      totals[wd] += safeInt(tx.amount_cents, 0);
      counts[wd] += 1;
    }
    const peakIdx = totals.indexOf(Math.max(...totals));
    const weekTitle = trText('Patrón de Gasto Semanal (Lun–Dom)', 'Weekly Spend Pattern (Mon–Sun)');
    const buildWeekCanvas = (chartH = 215) =>
      buildEChartBars({
        labels,
        activeIndex: totals[peakIdx] > 0 ? peakIdx : -1,
        series: [
          {
            name: trText('Gasto acumulado', 'Cumulative spend'),
            colorTop: ct.secondary,
            colorBot: ct.primaryBot || ct.secondary,
            showBackground: true,
            data: totals.map((val, i) => ({
              value: val,
              color: i === peakIdx && val > 0 ? ct.warning : ct.secondary,
            })),
          },
        ],
        height: chartH,
        valueFormatter: (v) => formatMoney(v),
        axisFormatter: (v) => formatCompactAxis(v),
        ariaLabel: weekTitle,
        theme: ct,
      });

    return h(
      'div',
      { class: 'bi-chart-card', 'data-chart-theme-style': ct.style },
      h(
        'div',
        { class: 'fin-chart-head' },
        h(
          'span',
          { class: 'fin-chart-title', style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
          h('span', { style: { color: ct.secondary, display: 'inline-flex' } }, financeIconSvg('bar-chart', 14)),
          weekTitle,
          buildHelpQBtn({
            title: trText('Patrón de Gasto Semanal', 'Weekly Spend Pattern'),
            icon: 'bar-chart',
            explanation: trText('Agrupa todos tus egresos según el día de la semana (lunes a domingo) para descubrir en qué días soles gastar más.', 'Groups spending by weekday (Monday to Sunday) to reveal which days drive most outflows.'),
          })
        ),
        h(
          'div',
          { class: 'fin-chart-legend' },
          h('span', { class: 'tag amber' }, totals[peakIdx] > 0 ? trText(`Pico: ${labels[peakIdx]}`, `Peak: ${labels[peakIdx]}`) : trText('Sin datos', 'No data')),
          buildChartExpandBtn(weekTitle, () =>
            h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
              buildWeekCanvas(340),
              h(
                'div',
                { class: 'fin-bento-expanded-stats' },
                ...labels.map((lbl, idx) =>
                  h(
                    'div',
                    { class: 'fin-bento-expanded-stat' },
                    h('span', { class: 'sub-hint' }, `${lbl} (${counts[idx]})`),
                    h('strong', { class: 'mono', style: { color: idx === peakIdx && totals[idx] > 0 ? ct.warning : ct.secondary } }, formatMoney(totals[idx]))
                  )
                )
              )
            )
          )
        )
      ),
      buildWeekCanvas(215)
    );
  };

  const buildRealMixChart = () => {
    let investFlowCents = 0;
    for (const tx of anchorExpTx) {
      if (resolveTxBucketId(tx, tr) === 'investment') investFlowCents += safeInt(tx.amount_cents, 0);
    }
    const fixedPlusInst = totalCommitted;
    const variableExp = Math.max(0, monthExp - investFlowCents);
    const invTotalRef = Math.max(investFlowCents, Math.round(totalInvCents * 0.1));
    const mixSlices = [
      { id: 'fixed', label: trText('Fijos y Cuotas', 'Fixed & Installments'), value: fixedPlusInst, color: ct.primary },
      { id: 'variable', label: trText('Consumo Variable', 'Variable Spending'), value: variableExp, color: ct.expense },
      { id: 'savings', label: trText('Ahorro / Inversión', 'Savings / Investment'), value: investFlowCents > 0 ? investFlowCents : totalInvCents > 0 ? invTotalRef : 0, color: ct.income },
    ];
    const mixSum = mixSlices.reduce((s, sl) => s + sl.value, 0);
    const mixTitle = trText('Distribución Real (Fijos · Variables · Ahorro)', 'Real Mix (Fixed · Variable · Savings)');
    const buildMixCanvas = (chartH = 190) =>
      buildEChartDonut({
        items: mixSlices.map((sl) => ({ id: sl.id, label: sl.label, value: sl.value, color: sl.color })),
        centerTitle: formatCompactAxis(mixSum),
        centerSub: trText('Estructura', 'Structure'),
        height: chartH,
        valueFormatter: (v) => formatMoney(v),
        ariaLabel: mixTitle,
        theme: ct,
      });

    return h(
      'div',
      { class: 'bi-chart-card', 'data-chart-theme-style': ct.style },
      h(
        'div',
        { class: 'fin-chart-head' },
        h(
          'span',
          { class: 'fin-chart-title', style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
          h('span', { style: { color: ct.primary, display: 'inline-flex' } }, financeIconSvg('pie-chart', 14)),
          mixTitle,
          buildHelpQBtn({
            title: trText('Distribución Real', 'Real Financial Mix'),
            icon: 'pie-chart',
            explanation: trText('Muestra qué parte real de tu dinero del mes se destina a compromisos fijos/cuotas, consumo variable diario y ahorro o inversión.', 'Shows how your monthly outflows split across fixed bills/installments, variable day-to-day spending, and savings/investments.'),
          })
        ),
        buildChartExpandBtn(mixTitle, () =>
          h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: '14px' } },
            buildMixCanvas(310),
            h(
              'div',
              { class: 'fin-bento-expanded-stats' },
              ...mixSlices.map((sl) => {
                const pct = mixSum > 0 ? Math.round((sl.value / mixSum) * 100) : 0;
                return h('div', { class: 'fin-bento-expanded-stat' }, h('span', { class: 'sub-hint' }, sl.label), h('strong', { class: 'mono', style: { color: sl.color } }, `${formatMoney(sl.value)} · ${pct}%`));
              })
            )
          )
        )
      ),
      h(
        'div',
        { class: 'bi-donut-interactive-wrap' },
        h('div', { style: { width: '175px', flexShrink: '0' } }, buildMixCanvas(185)),
        h(
          'div',
          { class: 'bi-donut-list' },
          ...mixSlices.map((sl) => {
            const pct = mixSum > 0 ? Math.round((sl.value / mixSum) * 100) : 0;
            return h(
              'div',
              { class: 'bi-donut-row-btn', style: { '--row-accent': sl.color } },
              h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: '7px', fontSize: '12px', fontWeight: '600' } }, h('span', { style: { width: '9px', height: '9px', borderRadius: '50%', background: sl.color } }), sl.label),
              h('span', { class: 'mono', style: { fontSize: '11.5px', color: 'var(--text-secondary)' } }, `${formatMoney(sl.value)} · ${pct}%`)
            );
          })
        )
      )
    );
  };

  const buildParetoChart = () => {
    const rows = rankedCats.filter((c) => c.spent > 0).slice(0, 6);
    const total = rows.reduce((s, r) => s + r.spent, 0);
    let cum = 0;
    const paretoRows = rows.map((row, idx) => {
      cum += row.spent;
      const cumPct = total > 0 ? Math.round((cum / total) * 100) : 0;
      return {
        ...row,
        cumPct,
        color: resolveChartCategoryColor(row.id, row.color, idx, ct),
      };
    });
    const paretoTitle = trText(`Ranking Pareto 80/20 (${anchorYm})`, `Pareto 80/20 Ranking (${anchorYm})`);
    const buildParetoCanvas = (chartH = 215) =>
      paretoRows.length > 0
        ? buildEChartBars({
            labels: paretoRows.map((r) => r.name),
            horizontal: true,
            series: [
              {
                name: trText('Gasto categoría', 'Category spend'),
                showBackground: true,
                showRightValues: true,
                data: paretoRows.map((r) => ({ value: r.spent, color: r.color })),
              },
            ],
            height: chartH,
            valueFormatter: (v) => formatMoney(v),
            ariaLabel: paretoTitle,
            theme: ct,
          })
        : h('div', { class: 'sub-hint', style: { padding: '24px 10px', textAlign: 'center' } }, trText('Sin egresos en este mes para ranking Pareto.', 'No expenses this month for Pareto ranking.'));

    return h(
      'div',
      { class: 'bi-chart-card', 'data-chart-theme-style': ct.style },
      h(
        'div',
        { class: 'fin-chart-head' },
        h(
          'span',
          { class: 'fin-chart-title', style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
          h('span', { style: { color: ct.warning, display: 'inline-flex' } }, financeIconSvg('bar-chart', 14)),
          paretoTitle,
          buildHelpQBtn({
            title: trText('Ranking Pareto 80/20', 'Pareto 80/20 Ranking'),
            icon: 'bar-chart',
            explanation: trText('Ordena tus categorías de mayor a menor gasto y calcula el porcentaje acumulado para identificar rápidamente los 2 o 3 rubros que explican ~80% del gasto.', 'Ranks categories from highest to lowest spend and shows cumulative % to highlight the few buckets driving ~80% of outflows.'),
          })
        ),
        h(
          'div',
          { class: 'fin-chart-legend' },
          h('span', { class: 'tag mono' }, trText('Acumulado %', 'Cumulative %')),
          paretoRows.length > 0
            ? buildChartExpandBtn(paretoTitle, () =>
                h(
                  'div',
                  { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
                  buildParetoCanvas(340),
                  h(
                    'div',
                    { class: 'fin-bento-expanded-stats' },
                    ...paretoRows.map((r, idx) =>
                      h('div', { class: 'fin-bento-expanded-stat' }, h('span', { class: 'sub-hint' }, `#${idx + 1} ${r.name}`), h('strong', { class: 'mono', style: { color: r.color } }, `${formatMoney(r.spent)} · ${r.cumPct}% acum.`))
                    )
                  )
                )
              )
            : null
        )
      ),
      buildParetoCanvas(215)
    );
  };

  const buildBiCategoryDonutCard = () => {
    const activeCats = rankedCats.filter((c) => c.spent > 0);
    const topFive = activeCats.slice(0, 5);
    const restSpent = activeCats.slice(5).reduce((s, c) => s + c.spent, 0);
    const items = [
      ...topFive.map((c, idx) => ({
        id: c.id,
        label: c.name,
        value: c.spent,
        color: resolveChartCategoryColor(c.id, c.color, idx, ct),
        pct: monthExp > 0 ? Math.round((c.spent / monthExp) * 100) : 0,
      })),
      ...(restSpent > 0
        ? [{ id: '__otros__', label: trText('Otras categorías', 'Other categories'), value: restSpent, color: getChartSeriesColor(5, ct), pct: monthExp > 0 ? Math.round((restSpent / monthExp) * 100) : 0 }]
        : []),
    ];

    const breakdownTitle = trText(`Desglose por Categoría (${anchorYm})`, `Category Breakdown (${anchorYm})`);
    let selectedId = null;
    const rowBtns = new Map();

    const buildDonutCanvas = (chartH = 192) =>
      buildEChartDonut({
        items: items.map((it) => ({ id: it.id, label: it.label, value: it.value, color: it.color })),
        centerTitle: formatCompactAxis(monthExp),
        centerSub: trText('Total mes', 'Month total'),
        height: chartH,
        valueFormatter: (v) => formatMoney(v),
        ariaLabel: breakdownTitle,
        theme: ct,
        onSelect: (it) => {
          selectedId = selectedId === it.id ? null : it.id;
          syncActiveSlice(null);
        },
      });

    const donutHost = buildDonutCanvas(192);
    const syncActiveSlice = (hoverId = null) => {
      const focusId = hoverId || selectedId;
      const focusIdx = items.findIndex((it) => it.id === focusId);
      items.forEach((it) => {
        const row = rowBtns.get(it.id);
        if (row) row.classList.toggle('is-active', it.id === focusId);
      });
      const chart = typeof window !== 'undefined' ? window.echarts?.getInstanceByDom(donutHost) : null;
      if (chart) {
        try {
          chart.dispatchAction({ type: 'downplay', seriesIndex: 0 });
          if (focusIdx >= 0) chart.dispatchAction({ type: 'highlight', seriesIndex: 0, dataIndex: focusIdx });
        } catch (_) {}
      }
    };

    const listWrap = h(
      'div',
      { class: 'bi-donut-list' },
      ...(items.length > 0
        ? items.map((it) => {
            const btn = h(
              'button',
              {
                type: 'button',
                class: 'bi-donut-row-btn',
                onMouseEnter: () => syncActiveSlice(it.id),
                onMouseLeave: () => syncActiveSlice(null),
                onClick: () => {
                  selectedId = selectedId === it.id ? null : it.id;
                  syncActiveSlice(null);
                },
              },
              h(
                'span',
                { style: { display: 'inline-flex', alignItems: 'center', gap: '7px', fontSize: '12px', fontWeight: '600', minWidth: '0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } },
                h('span', { style: { width: '9px', height: '9px', borderRadius: '50%', background: it.color, flexShrink: '0' } }),
                it.label
              ),
              h('span', { class: 'mono', style: { fontSize: '11.5px', color: 'var(--text-secondary)', flexShrink: '0' } }, `${formatMoney(it.value)} · ${it.pct}%`)
            );
            btn.style.setProperty('--row-accent', it.color);
            rowBtns.set(it.id, btn);
            return btn;
          })
        : [h('div', { class: 'sub-hint' }, trText('Sin gastos en este mes.', 'No expenses this month.'))])
    );

    return h(
      'div',
      { class: 'bi-chart-card', 'data-chart-theme-style': ct.style },
      h(
        'div',
        { class: 'fin-chart-head' },
        h(
          'span',
          { class: 'fin-chart-title', style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
          h('span', { style: { color: ct.expense, display: 'inline-flex' } }, financeIconSvg('pie-chart', 14)),
          breakdownTitle,
          buildHelpQBtn({
            title: trText('Desglose por Categoría', 'Category Breakdown'),
            icon: 'pie-chart',
            explanation: trText('Muestra el peso porcentual de cada categoría en tus egresos del mes. Pasa el cursor o haz clic en un segmento para resaltarlo.', 'Shows each spending category percentage share for the month. Hover or click any slice or row to highlight.'),
          })
        ),
        h(
          'div',
          { class: 'fin-chart-legend' },
          h('span', { class: 'tag mono' }, `${items.length} ${items.length === 1 ? trText('rubro', 'item') : trText('rubros', 'items')}`),
          buildChartExpandBtn(breakdownTitle, () =>
            h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', gap: '14px' } },
              buildDonutCanvas(320),
              h(
                'div',
                { class: 'fin-bento-expanded-stats' },
                ...items.map((it) =>
                  h('div', { class: 'fin-bento-expanded-stat' }, h('span', { class: 'sub-hint' }, it.label), h('strong', { class: 'mono', style: { color: it.color } }, `${formatMoney(it.value)} · ${it.pct}%`))
                )
              )
            )
          )
        )
      ),
      h('div', { class: 'bi-donut-interactive-wrap' }, h('div', { style: { width: '175px', flexShrink: '0' } }, donutHost), listWrap)
    );
  };

  const buildBiCommitmentGaugeCard = () => {
    const clampedPct = baseIncomeRef > 0 ? Math.min(100, Math.max(0, committedPct)) : 0;
    const toneColor =
      baseIncomeRef <= 0 ? ct.mutedBarTop : committedPct > 70 ? ct.expense : committedPct > 45 ? ct.warning : ct.income;
    const statusLabel =
      baseIncomeRef <= 0 ? trText('Sin base', 'No baseline') : committedPct > 70 ? trText('Carga alta', 'High load') : committedPct > 45 ? trText('Moderado', 'Moderate') : trText('Saludable', 'Healthy');
    const statusClass =
      baseIncomeRef <= 0 ? 'tag' : committedPct > 70 ? 'tag red' : committedPct > 45 ? 'tag amber' : 'tag green';

    const gaugeTitle = trText('Velocímetro de Compromiso', 'Commitment Gauge');
    const tooltipTxt = `${trText('Compromiso mensual', 'Monthly commitment')}: ${baseIncomeRef > 0 ? `${clampedPct}%` : '—'}\n${trText('Fijos / mes', 'Fixed / mo')}: ${formatMoney(fixedExpMonthly)}\n${trText('Cuotas / mes', 'Inst. / mo')}: ${formatMoney(pendingInstMonthly)}\n${trText('Margen libre', 'Free margin')}: ${formatMoney(freeMarginCents)}`;
    const buildGaugeCanvas = (chartH = 186) =>
      buildEChartGauge({
        pct: baseIncomeRef > 0 ? clampedPct : 0,
        centerTitle: baseIncomeRef > 0 ? `${clampedPct}%` : '—',
        centerSub: trText('Compromiso mensual', 'Monthly commitment'),
        color: toneColor,
        height: chartH,
        ariaLabel: gaugeTitle,
        theme: ct,
        tooltipText: tooltipTxt,
      });

    const explainText =
      baseIncomeRef <= 0
        ? trText('Registrá ingresos del mes para medir el porcentaje comprometido.', 'Record monthly income to measure the committed percentage.')
        : committedPct > 70
          ? trText(`Tus fijos y cuotas consumen ${committedPct}% del ingreso base.`, `Your fixed costs and installments consume ${committedPct}% of base income.`)
          : trText(`Conservás ${Math.max(0, 100 - committedPct)}% de margen libre sobre el ingreso base.`, `You retain ${Math.max(0, 100 - committedPct)}% free margin over base income.`);

    return h(
      'div',
      { class: 'bi-chart-card', 'data-chart-theme-style': ct.style },
      h(
        'div',
        { class: 'fin-chart-head' },
        h(
          'span',
          { class: 'fin-chart-title', style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
          h('span', { style: { color: ct.income, display: 'inline-flex' } }, financeIconSvg('shield', 14)),
          gaugeTitle,
          buildHelpQBtn({
            title: trText('Velocímetro de Compromiso', 'Commitment Gauge'),
            icon: 'shield',
            explanation: trText('Indica qué porcentaje de tus ingresos ya está comprometido antes de empezar el mes entre fijos, servicios y cuotas activas.', 'Measures what share of your base income is already committed by fixed bills, obligations, and active installments.'),
          })
        ),
        h(
          'div',
          { class: 'fin-chart-legend' },
          h('span', { class: statusClass }, statusLabel),
          buildChartExpandBtn(gaugeTitle, () =>
            h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
              buildGaugeCanvas(300),
              h(
                'div',
                { class: 'fin-bento-expanded-stats' },
                h('div', { class: 'fin-bento-expanded-stat' }, h('span', { class: 'sub-hint' }, trText('Fijos / mes', 'Fixed / mo')), h('strong', { class: 'mono' }, formatMoney(fixedExpMonthly))),
                h('div', { class: 'fin-bento-expanded-stat' }, h('span', { class: 'sub-hint' }, trText('Cuotas / mes', 'Inst. / mo')), h('strong', { class: 'mono' }, formatMoney(pendingInstMonthly))),
                h('div', { class: 'fin-bento-expanded-stat' }, h('span', { class: 'sub-hint' }, trText('Margen libre', 'Free margin')), h('strong', { class: 'mono', style: { color: freeMarginCents >= 0 ? ct.income : ct.expense } }, formatMoney(freeMarginCents)))
              )
            )
          )
        )
      ),
      h(
        'div',
        { class: 'bi-gauge-wrap' },
        buildGaugeCanvas(186),
        h(
          'div',
          { class: 'bi-gauge-metrics' },
          h('div', { class: 'bi-gauge-metric' }, h('span', null, trText('Fijos / mes', 'Fixed / mo')), h('strong', { class: 'mono' }, formatCompactAxis(fixedExpMonthly))),
          h('div', { class: 'bi-gauge-metric' }, h('span', null, trText('Cuotas / mes', 'Inst. / mo')), h('strong', { class: 'mono' }, formatCompactAxis(pendingInstMonthly))),
          h('div', { class: 'bi-gauge-metric' }, h('span', null, trText('Margen libre', 'Free margin')), h('strong', { class: 'mono', style: { color: freeMarginCents >= 0 ? ct.income : ct.expense } }, formatCompactAxis(freeMarginCents)))
        ),
        h('div', { class: 'sub-hint', style: { textAlign: 'center', fontSize: '11.5px' } }, explainText)
      )
    );
  };

  const totalOpeningForBi = subAccounts.reduce((s, a) => s + safeInt(a.initial_cents, 0), 0);
  const biOpeningCents =
    _selectedAccountFilter === 'all'
      ? totalOpeningForBi
      : safeInt(subAccounts.find((a) => a.id === _selectedAccountFilter)?.initial_cents, 0);

  const biNetWorthBreakdown = computeNetWorthBreakdown({
    tr,
    scopedLiquidityCents,
    scopedPortfolioCents: totalInvCents,
    marketState: _marketState,
  });

  const biPhysicalKpi = buildPhysicalAssetsKpiCard({
    breakdown: biNetWorthBreakdown,
    formatMoney,
    privacy: Boolean(store.privacyMode),
    onOpenStock: () => {
      if (_lastTreasuryContainer) {
        switchFinanceSubTab('stock', _lastTreasuryContainer, { ..._lastTreasuryTabParams, subTab: 'stock' });
      }
    },
  });

  const chartsGrid = h(
    'div',
    { class: 'bi-charts-grid', 'data-bi-charts-grid': '1' },
    buildBurnRateChart(),
    buildSixMonthTrendChart(),
    buildWealthCompositionBiChart({
      breakdown: biNetWorthBreakdown,
      formatMoney,
    }),
    buildFixedVsFixedBiChart({
      fixedTotals: fixedFlows,
      formatMoney,
      formatCompactAxis,
      getNiceScaleMax,
    }),
    buildLiquidityRunwayBiChart({
      liquidityCents: scopedLiquidityCents,
      portfolioCents: totalInvCents,
      avgMonthlyExpCents: runwayMonthlyBurn,
      formatMoney,
      formatCompactAxis,
      getNiceScaleMax,
    }),
    buildWeekdayPatternChart(),
    buildRealMixChart(),
    buildParetoChart(),
    buildBiCategoryDonutCard(),
    buildBiCommitmentGaugeCard(),
    buildPatrimonyEvolutionChart(
      scopedTx,
      biOpeningCents,
      scopedInvestments,
      _selectedAccountFilter,
      subAccounts,
      tr
    )
  );

  const biSectionTabs = h(
    'div',
    { class: 'fin-bi-subtabs', role: 'tablist', 'aria-label': trText('Vistas de BI Personal', 'Personal BI Views') },
    ...[
      ['all', trText('Vista Completa', 'Full View'), 'layers'],
      ['summary', trText('Diagnóstico y KPIs', 'Diagnostics & KPIs'), 'sparkles'],
      ['charts', trText('Gráficos Analíticos', 'Analytics Charts'), 'bar-chart'],
    ].map(([secId, secLabel, secIcon]) =>
      h(
        'button',
        {
          type: 'button',
          class: `fin-exp-btn${_biActiveSection === secId ? ' active' : ''}`,
          role: 'tab',
          'aria-selected': _biActiveSection === secId ? 'true' : 'false',
          dataset: { biSection: secId },
          onClick: () => {
            _biActiveSection = secId;
            if (typeof onRefresh === 'function') onRefresh();
          },
        },
        financeIconSvg(secIcon, 13),
        secLabel
      )
    )
  );

  // Bloque "Diagnóstico en 3 frases" en lenguaje humano (con Colchón de Fijos exacto y transparente)
  const fixedRunway = computeRealFixedRunway(
    tr,
    subAccounts,
    accountBalances,
    anchorYm,
    scopedRecurring,
    scopedInstallments
  );
  const monthlyFixedLoadBi = fixedRunway.monthlyFixedCents;

  let phrase1 = trText(
    'Es tu primer mes registrado: a partir del mes próximo compararemos automáticamente tu ritmo de gasto contra el anterior.',
    'This is your first recorded month: starting next month we will compare your spending pace automatically.'
  );
  if (prevExp > 0) {
    const diffPct = Math.round(((monthExp - prevExp) / prevExp) * 100);
    if (diffPct > 3) {
      phrase1 = trText(
        `Tu ritmo de gasto está ${diffPct}% por encima del mes anterior (${formatMoney(monthExp)} vs. ${formatMoney(prevExp)}).`,
        `Your spending pace is ${diffPct}% above last month (${formatMoney(monthExp)} vs. ${formatMoney(prevExp)}).`
      );
    } else if (diffPct < -3) {
      phrase1 = trText(
        `Bajaste tu gasto un ${Math.abs(diffPct)}% respecto al mes anterior (${formatMoney(monthExp)} vs. ${formatMoney(prevExp)}).`,
        `You reduced spending by ${Math.abs(diffPct)}% vs. last month (${formatMoney(monthExp)} vs. ${formatMoney(prevExp)}).`
      );
    } else {
      phrase1 = trText(
        `Tu ritmo de gasto se mantiene estable frente al mes anterior (${formatMoney(monthExp)} vs. ${formatMoney(prevExp)}).`,
        `Your spending pace stays steady compared to last month (${formatMoney(monthExp)} vs. ${formatMoney(prevExp)}).`
      );
    }
  } else if (monthExp > 0) {
    phrase1 = trText(
      `Este es tu primer mes con gastos anotados (${formatMoney(monthExp)}); aún no hay mes previo para comparar variación.`,
      `This is your first month with recorded expenses (${formatMoney(monthExp)}); no prior month yet for comparison.`
    );
  }

  const phrase2 =
    topCat && topCat.spent > 0
      ? trText(
          `Tu rubro más pesado es "${topCat.name}" con ${formatMoney(topCat.spent)} (${topCatPct}% del total gastado).`,
          `Your heaviest category is "${topCat.name}" at ${formatMoney(topCat.spent)} (${topCatPct}% of total spending).`
        )
      : trText(
          'Todavía no registraste gastos este mes para identificar tu rubro de mayor peso.',
          'No expenses logged this month yet to identify your heaviest category.'
        );

  let phrase3 = trText(
    'No tenés gastos fijos ni boletas cargadas todavía: cargalos en Pagos o Movimientos para medir cuántos meses cubrís con tu liquidez.',
    'No fixed bills logged yet: add them to measure how many months of fixed expenses your cash covers.'
  );
  const covStrExact = fixedRunway.monthsCovered.toFixed(1).replace('.', ',');
  if (monthlyFixedLoadBi > 0) {
    phrase3 = trText(
      `Con tu liquidez disponible (${formatMoney(fixedRunway.liquidAvailableCents)}) cubrís ${covStrExact} meses de gastos fijos (${formatMoney(monthlyFixedLoadBi)}/mes).`,
      `Your available liquidity (${formatMoney(fixedRunway.liquidAvailableCents)}) covers ${fixedRunway.monthsCovered.toFixed(1)} months of fixed bills (${formatMoney(monthlyFixedLoadBi)}/mo).`
    );
  }

  const fixedRunwayHelpBtn = buildHelpQBtn({
    title: trText('Cálculo exacto del Colchón de Fijos', 'Exact Fixed Runway Calculation'),
    explanation:
      monthlyFixedLoadBi > 0
        ? trText(
            `${formatMoney(fixedRunway.liquidAvailableCents)} disponibles ÷ ${formatMoney(monthlyFixedLoadBi)} fijos/mes = ${covStrExact} meses cubiertos.`,
            `${formatMoney(fixedRunway.liquidAvailableCents)} available ÷ ${formatMoney(monthlyFixedLoadBi)} fixed/mo = ${fixedRunway.monthsCovered.toFixed(1)} months covered.`
          )
        : trText(
            'Dividimos tu liquidez disponible (billeteras líquidas convertidas a moneda base, excluyendo tarjetas de crédito) entre tus gastos fijos mensuales reales.',
            'Divides your available liquid wallets (converted to base currency, excluding credit cards) by real monthly fixed expenses.'
          ),
    formula: trText(
      `Desglose fijos/mes → Recurrentes: ${formatMoney(fixedRunway.recurringFixedCents)} · Boletas activas: ${formatMoney(fixedRunway.obligationsFixedCents)} · Cuotas: ${formatMoney(fixedRunway.installmentsFixedCents)} · Préstamos: ${formatMoney(fixedRunway.loansFixedCents)}.`,
      `Fixed/mo breakdown → Recurring: ${formatMoney(fixedRunway.recurringFixedCents)} · Active bills: ${formatMoney(fixedRunway.obligationsFixedCents)} · Installments: ${formatMoney(fixedRunway.installmentsFixedCents)} · Loans: ${formatMoney(fixedRunway.loansFixedCents)}.`
    ),
    tooltip: trText('Ver cuenta exacta del Colchón de Fijos', 'See exact Fixed Runway formula'),
  });

  const threeSentenceCard = h(
    'section',
    { class: 'fin-bi-vnext-section', 'data-bi-3-sentences': '1' },
    h(
      'div',
      { class: 'fin-bi-vnext-head' },
      h(
        'div',
        { class: 'fin-bi-vnext-title-row' },
        h('span', { class: 'fin-bi-vnext-ico' }, financeIconSvg('sparkles', 15)),
        h('h3', { class: 'fin-bi-vnext-title' }, trText('Diagnóstico en 3 frases', '3-Sentence Diagnosis')),
        buildHelpQBtn({
          title: trText('Diagnóstico en 3 frases', '3-Sentence Diagnosis'),
          explanation: trText(
            'Resume en lenguaje directo cómo viene tu mes sin necesidad de leer planillas: comparación de ritmo, rubro más pesado y colchón de meses fijos cubiertos.',
            'Summarizes your month in plain language: spending pace, heaviest category, and fixed-bill runway.'
          ),
          tooltip: trText('¿Cómo se calcula el diagnóstico?', 'How is this diagnosis built?'),
        })
      )
    ),
    h(
      'div',
      { class: 'fin-bi-3-grid' },
      h(
        'article',
        { class: 'vnext-card fin-bi-phrase-card', 'data-glow': '1' },
        h('span', { class: 'fin-bi-phrase-eyebrow' }, trText('1 · Ritmo vs. mes anterior', '1 · Monthly Pace')),
        h('p', { class: 'fin-bi-phrase-text' }, phrase1)
      ),
      h(
        'article',
        { class: 'vnext-card fin-bi-phrase-card', 'data-glow': '1' },
        h('span', { class: 'fin-bi-phrase-eyebrow is-amber' }, trText('2 · Rubro más pesado', '2 · Heaviest Category')),
        h('p', { class: 'fin-bi-phrase-text' }, phrase2)
      ),
      h(
        'article',
        {
          class: 'vnext-card fin-bi-phrase-card',
          'data-glow': '1',
          'data-bi-fixed-runway-card': '1',
          'data-fixed-runway-months': fixedRunway.monthsCovered.toFixed(2),
        },
        h(
          'div',
          { class: 'fin-bi-phrase-head' },
          h('span', { class: 'fin-bi-phrase-eyebrow is-emerald' }, trText('3 · Colchón de fijos', '3 · Fixed Runway')),
          fixedRunwayHelpBtn
        ),
        h('p', { class: 'fin-bi-phrase-text' }, phrase3)
      )
    )
  );

  const insightsSection = h(
    'section',
    { class: 'fin-bi-insights-stack fin-bi-vnext-stack', 'data-bi-vnext-flat': '1' },
    threeSentenceCard,
    h(
      'div',
      { class: 'fin-bi-vnext-section' },
      h(
        'div',
        { class: 'fin-bi-vnext-head' },
        h(
          'div',
          null,
          h(
            'div',
            { class: 'fin-bi-vnext-title-row' },
            h('span', { class: 'fin-bi-vnext-ico' }, financeIconSvg('activity', 16)),
            h('h2', { class: 'fin-bi-vnext-title is-lg' }, trText('BI Personal', 'Personal BI')),
            buildHelpQBtn({
              title: trText('¿Qué muestra BI Personal?', 'What does Personal BI show?'),
              subtitle: trText('Tu resumen inteligente en palabras simples', 'Your smart financial summary in plain words'),
              explanation: trText(
                'Analiza automáticamente lo que anotaste para responder preguntas concretas: cuánto gastas por día, cuánto te queda libre después de pagar boletas y cuotas, y en qué cosas se te va la mayor parte del dinero.',
                'Automatically turns your transactions into clear answers: how much you spend per day, what stays free after bills & installments, and where most of your money goes.'
              ),
              formula: trText('Tip: haz clic en cualquiera de las 6 tarjetas de resumen de abajo para ver una explicación paso a paso con ejemplos de tus propios números.', 'Tip: click any of the 6 summary cards below to see a plain explanation using your actual numbers.'),
              tooltip: trText('¿Cómo funciona BI Personal?', 'How does Personal BI work?'),
            })
          ),
          h('div', { class: 'fin-vnext-chart-source' }, trText(`Diagnóstico automático · Mes base ${anchorYm}`, `Automatic diagnostics · Base month ${anchorYm}`))
        ),
        h(
          'div',
          { class: 'fin-bi-vnext-controls' },
          biSectionTabs,
          h('span', { class: 'fin-vnext-period-tag vnext-num' }, _selectedAccountFilter === 'all' ? trText('Todas las cuentas', 'All accounts') : trText('Cuenta filtrada', 'Filtered account'))
        )
      ),
      buildBiSolvencyKpiStrip({
        tr,
        anchorYm,
        breakdown: biNetWorthBreakdown,
        formatMoney,
        privacy: Boolean(store.privacyMode),
      }),
      buildWhatIfSimulatorCard({
        tr,
        anchorYm,
        breakdown: biNetWorthBreakdown,
        formatMoney,
        privacy: Boolean(store.privacyMode),
      }),
      insightsGrid,
      biPhysicalKpi
    )
  );

  const chartsHeaderStrip =
    _biActiveSection === 'charts'
      ? h(
          'section',
          { class: 'visual-section-card', style: { padding: '12px 16px' } },
          h(
            'div',
            { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' } },
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
              h('span', { style: { color: '#38BDF8', display: 'inline-flex' } }, financeIconSvg('bar-chart', 16)),
              h('strong', { style: { fontSize: '14.5px', color: 'var(--text-primary)' } }, trText('Suite Completa de Gráficos Analíticos (10)', 'Full Analytics Charts Suite (10)'))
            ),
            biSectionTabs
          )
        )
      : null;

  const visibleBiBlocks =
    _biActiveSection === 'summary'
      ? [{ id: 'bi_insights', icon: 'sparkles', color: ct.secondary, title: trText('Diagnóstico BI y KPIs de Control', 'BI Diagnostics & Control KPIs'), node: insightsSection }]
      : _biActiveSection === 'charts'
        ? [
            { node: chartsHeaderStrip, slot: 'top' },
            { node: chartsGrid, fullWidth: true },
          ]
        : [
            { id: 'bi_insights', icon: 'sparkles', color: ct.secondary, title: trText('Diagnóstico BI y KPIs de Control', 'BI Diagnostics & Control KPIs'), node: insightsSection, slot: 'left' },
            { node: chartsGrid, fullWidth: true },
          ];

  const biBlocks = organizeFoldableFinanceBlocks(
    visibleBiBlocks,
    onRefresh,
    _biActiveSection === 'summary' ? { leftIds: ['bi_insights'], rightIds: [] } : {}
  );

  return h(
    'div',
    { style: { display: 'flex', flexDirection: 'column', gap: '18px' } },
    ...biBlocks
  );
}

// ============================================================================
// Libro de Movimientos Compartido (Zero Scroll-Jump garantizado)
// ============================================================================
function buildLedgerSection(tr, accountScopedTx, subAccounts, container, { quickIncomeAction = null } = {}) {
  const ledgerAnchorYm = resolveReferenceAnchorMonth(accountScopedTx);
  const hourlyRateCacheByYm = new Map();
  const getHourlyRateForYm = (ymKey) => {
    const key = ymKey || ledgerAnchorYm;
    if (hourlyRateCacheByYm.has(key)) return hourlyRateCacheByYm.get(key);
    const clsRow = computeClassifiedMonthIncomes(accountScopedTx, tr, key);
    const whRow = computeWorkingHoursMetrics(tr, clsRow.laborSalaryTotalCents, 0);
    const rate = safeInt(whRow?.hourlyRateCents, 0);
    hourlyRateCacheByYm.set(key, rate);
    return rate;
  };
  const availableMonths = [...new Set(accountScopedTx.map((t) => String(t.date || '').slice(0, 7)).filter(Boolean))]
    .sort()
    .reverse();
  const ledgerTitleEl = h('h2', { style: { fontSize: '15px', fontWeight: '700', color: 'var(--text-primary)' } }, trText('Movimientos', 'Transactions'));
  const ledgerBodyWrap = h('div', { class: 'treasury-table-wrap' });

  const batchCountEl = h('span', { class: 'mono', style: { fontSize: '12px', color: 'var(--text-secondary)' } }, '');
  const btnBatchDelete = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-danger btn-sm',
      onClick: async () => {
        const ids = Array.from(_selectedTxIds);
        if (ids.length === 0) return;
        const ok = await confirmModal({
          title: trText('Eliminar seleccionados', 'Delete selected'),
          message: trText(`¿Eliminar ${ids.length} movimientos seleccionados?`, `Delete ${ids.length} selected transactions?`),
          confirmLabel: trText('Eliminar lote', 'Delete batch'),
          danger: true,
        });
        if (!ok) return;
        try {
          await dispatchAction('treasury.delete_tx_batch', { ids });
          _selectedTxIds.clear();
          showToast(trText(`${ids.length} movimientos eliminados.`, `${ids.length} transactions deleted.`), 'success', { undoable: true });
        } catch (err) {
          showToast(err.message, 'error');
        }
      },
    },
    iconSvg('trash', 13),
    trText('Eliminar seleccionados (0)', 'Delete selected (0)')
  );
  const btnBatchClear = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-ghost btn-sm',
      onClick: () => {
        _selectedTxIds.clear();
        _visibleLedgerItems.forEach((item) => {
          item.chkEl.checked = false;
          item.rowEl.classList.toggle('is-selected', false);
        });
        syncBatchSelectionUI();
      },
    },
    trText('Limpiar', 'Clear')
  );

  const batchBarEl = h(
    'div',
    {
      class: 'tx-batch-bar',
      style: {
        display: 'inline-flex',
        alignItems: 'center',
        gap: '8px',
        minHeight: '30px',
        transition: 'opacity 0.15s ease',
      },
    },
    batchCountEl,
    btnBatchDelete,
    btnBatchClear
  );

  let _visibleLedgerItems = [];
  let _masterChkEl = null;

  const syncBatchSelectionUI = () => {
    const visibleCount = _visibleLedgerItems.length;
    let visibleSelectedCount = 0;
    for (const item of _visibleLedgerItems) {
      if (_selectedTxIds.has(item.id)) visibleSelectedCount += 1;
    }
    if (_masterChkEl) {
      _masterChkEl.checked = visibleCount > 0 && visibleSelectedCount === visibleCount;
      _masterChkEl.indeterminate = visibleSelectedCount > 0 && visibleSelectedCount < visibleCount;
    }
    const totalSel = _selectedTxIds.size;
    if (totalSel > 0) {
      batchBarEl.style.opacity = '1';
      batchBarEl.style.pointerEvents = 'auto';
      batchCountEl.textContent = isEn() ? `${totalSel} selected` : `${totalSel} seleccionado${totalSel === 1 ? '' : 's'}`;
      btnBatchDelete.disabled = false;
      btnBatchDelete.lastChild.textContent = trText(`Eliminar seleccionados (${totalSel})`, `Delete selected (${totalSel})`);
      btnBatchClear.disabled = false;
    } else {
      batchBarEl.style.opacity = '0';
      batchBarEl.style.pointerEvents = 'none';
      batchCountEl.textContent = trText('0 seleccionados', '0 selected');
      btnBatchDelete.disabled = true;
      btnBatchDelete.lastChild.textContent = trText('Eliminar seleccionados (0)', 'Delete selected (0)');
      btnBatchClear.disabled = true;
    }
  };

  const renderLedgerTable = () => {
    withPreservedScroll(container, () => {
      const filteredTx = accountScopedTx
        .filter((t) => {
          if (_txCategoryFilter !== 'all') {
            const bucketId = resolveTxBucketId(t, tr);
            if (bucketId !== _txCategoryFilter && t.category !== _txCategoryFilter) return false;
          }
          if (_txMonthFilter !== 'all' && !String(t.date || '').startsWith(_txMonthFilter)) return false;
          if (_txSearchQuery.trim()) {
            const disp = resolveTxCategoryDisplay(t, tr);
            const hay = `${t.concept || ''} ${disp.label} ${t.custom_category || ''}`.toLowerCase();
            if (!hay.includes(_txSearchQuery.trim().toLowerCase())) return false;
          }
          return true;
        })
        .sort(compareTxDesc);

      ledgerTitleEl.textContent = trText(`Movimientos (${filteredTx.length})`, `Transactions (${filteredTx.length})`);

      const validSelected = new Set(filteredTx.map((t) => t.id));
      for (const id of Array.from(_selectedTxIds)) {
        if (!validSelected.has(id)) _selectedTxIds.delete(id);
      }

      _visibleLedgerItems = [];

      const chkSelectAll = h('input', {
        type: 'checkbox',
        checked: filteredTx.length > 0 && filteredTx.every((t) => _selectedTxIds.has(t.id)),
        title: trText('Seleccionar todos los movimientos visibles', 'Select all visible transactions'),
        'aria-label': trText('Seleccionar todos los movimientos visibles', 'Select all visible transactions'),
      });
      _masterChkEl = chkSelectAll;

      chkSelectAll.addEventListener('change', (e) => {
        const checked = Boolean(e.target.checked);
        for (const item of _visibleLedgerItems) {
          if (checked) _selectedTxIds.add(item.id);
          else _selectedTxIds.delete(item.id);
          item.chkEl.checked = checked;
          item.rowEl.classList.toggle('is-selected', checked);
        }
        syncBatchSelectionUI();
      });

      const isFlatPaged = _ledgerViewMode !== 'grouped' && filteredTx.length > _ledgerVisibleLimit;
      const renderedTxSlice = isFlatPaged ? filteredTx.slice(0, _ledgerVisibleLimit) : filteredTx;
      const txRows = renderedTxSlice.map((tx) => {
        const { accountLabel, cleanConcept } = extractTxAccount(tx, subAccounts);
        const disp = resolveTxCategoryDisplay(tx, tr);
        const isInc = tx.kind === 'income';
        const isTransfer = tx.kind === 'transfer';
        const targetAccName = isTransfer
          ? subAccounts.find((a) => a.id === tx.target_account_id)?.name || tx.target_account_id || ''
          : '';
        const subMeta = isTransfer ? `${trText('Transferencia', 'Transfer')} · ${accountLabel} → ${targetAccName}` : `${disp.label} · ${accountLabel}`;

        const retroactive = isRetroactiveTx(tx);
        const createdDay = String(tx.created_at || '').slice(0, 10);
        const initiallySelected = _selectedTxIds.has(tx.id);

        const badge = h(
          'span',
          {
            style: {
              width: '32px',
              height: '32px',
              borderRadius: '50%',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'var(--bg-inset)',
              border: '1px solid var(--border-hairline)',
              color: disp.color,
              flexShrink: '0',
            },
          },
          financeIconSvg(disp.icon, 16)
        );

        const rowChk = h('input', {
          type: 'checkbox',
          checked: initiallySelected,
          'aria-label': trText(`Seleccionar ${cleanConcept || disp.label}`, `Select ${cleanConcept || disp.label}`),
        });

        const rowClassList = ['tx-row'];
        if (retroactive) rowClassList.push('tx-row-retroactive');
        if (initiallySelected) rowClassList.push('is-selected');

        const rowEl = h(
          'tr',
          { class: rowClassList.join(' ') },
          h('td', { style: { width: '28px', textAlign: 'center' } }, rowChk),
          h('td', { class: 'mono', style: { whiteSpace: 'nowrap', color: 'var(--text-secondary)' } }, tx.date),
          h(
            'td',
            null,
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', gap: '10px' } },
              badge,
              h(
                'div',
                { style: { display: 'flex', flexDirection: 'column', gap: '3px' } },
                h(
                  'div',
                  { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
                  h('span', { style: { fontWeight: '600', color: 'var(--text-primary)' } }, cleanConcept || disp.label),
                  formatFxPaymentBadge(tx)
                    ? h('span', { class: 'tag green mono', style: { fontSize: '10.5px' } }, formatFxPaymentBadge(tx))
                    : null,
                  retroactive
                    ? h(
                        'span',
                        {
                          class: 'retroactive-badge',
                          title: trText(`Cargado el ${createdDay} con fecha histórica ${tx.date}`, `Logged on ${createdDay} with historical date ${tx.date}`),
                        },
                        trText(`Cargado ${createdDay}`, `Logged ${createdDay}`)
                      )
                    : null
                ),
                h('span', { style: { fontSize: '11px', color: 'var(--text-muted)' } }, subMeta)
              )
            )
          ),
          h(
            'td',
            {
              class: 'mono',
              style: {
                textAlign: 'right',
                fontWeight: '700',
                fontSize: '13.5px',
                color: isTransfer ? INK_CYAN : isInc ? INK_EMERALD : INK_DANGER,
                whiteSpace: 'nowrap',
              },
            },
            `${isTransfer ? '⇄ ' : isInc ? '+' : '-'}${formatMoney(tx.amount_cents)}`,
            !isTransfer && !isInc && tx.is_reimbursement !== true
              ? (() => {
                  const ymRow = String(tx.date || '').slice(0, 7) || ledgerAnchorYm;
                  const tip = formatExpenseWorkHoursTooltip(tx.amount_cents, getHourlyRateForYm(ymRow));
                  return tip
                    ? h('div', { class: 'sub-hint', style: { fontSize: '10.5px', fontWeight: '500', marginTop: '2px' }, title: tip, 'data-tx-work-hours': '1' }, tip)
                    : null;
                })()
              : null
          ),
          h(
            'td',
            { style: { textAlign: 'right', whiteSpace: 'nowrap' } },
            h(
              'button',
              {
                type: 'button',
                class: 'btn btn-ghost btn-icon btn-sm',
                title: trText('Repetir hoy (duplicar movimiento)', 'Repeat today (duplicate entry)'),
                'data-tx-repeat-today': tx.id,
                onClick: async () => {
                  const nowD = new Date();
                  const todayStr = `${nowD.getFullYear()}-${String(nowD.getMonth() + 1).padStart(2, '0')}-${String(nowD.getDate()).padStart(2, '0')}`;
                  try {
                    await dispatchAction('treasury.save_tx', {
                      kind: tx.kind || 'expense',
                      amount_cents: Math.abs(safeInt(tx.amount_cents, 0)),
                      concept: String(tx.concept || cleanConcept || '').trim(),
                      category: tx.category || 'general',
                      custom_category: tx.custom_category || null,
                      account_id: tx.account_id || null,
                      target_account_id: tx.kind === 'transfer' ? (tx.target_account_id || null) : null,
                      date: todayStr,
                    });
                    showToast(
                      trText(`Repetido hoy: ${cleanConcept} (${formatMoney(tx.amount_cents)})`, `Repeated today: ${cleanConcept} (${formatMoney(tx.amount_cents)})`),
                      'success',
                      2000
                    );
                  } catch (err) {
                    showToast(err?.message || trText('No se pudo repetir el movimiento.', 'Could not duplicate entry.'), 'error');
                  }
                },
              },
              iconSvg('undo', 13)
            ),
            h(
              'button',
              { type: 'button', class: 'btn btn-ghost btn-icon btn-sm', title: trText('Editar', 'Edit'), onClick: () => openEditTxModal(tx) },
              iconSvg('edit', 13)
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'btn btn-ghost btn-icon btn-sm',
                title: trText('Eliminar', 'Delete'),
                onClick: async () => {
                  const ok = await confirmModal({
                    title: trText('Eliminar movimiento', 'Delete transaction'),
                    message: trText(`¿Eliminar "${cleanConcept}" por ${formatMoney(tx.amount_cents)}?`, `Delete "${cleanConcept}" for ${formatMoney(tx.amount_cents)}?`),
                    confirmLabel: trText('Eliminar', 'Delete'),
                    danger: true,
                  });
                  if (!ok) return;
                  try {
                    await dispatchAction('treasury.delete_tx', { id: tx.id });
                    showToast(trText('Movimiento eliminado.', 'Transaction deleted.'), 'success', {
                      durationMs: 5000,
                      undoable: true,
                      undoLabel: trText('↺ Deshacer', '↺ Undo'),
                      onUndo: async () => {
                        await dispatchAction('treasury.restore_tx', { id: tx.id }, { recordUndo: false });
                        return true;
                      },
                    });
                  } catch (err) {
                    showToast(err.message, 'error');
                  }
                },
              },
              iconSvg('trash', 13)
            )
          )
        );

        rowChk.addEventListener('change', (e) => {
          const checked = Boolean(e.target.checked);
          if (checked) _selectedTxIds.add(tx.id);
          else _selectedTxIds.delete(tx.id);
          rowEl.classList.toggle('is-selected', checked);
          syncBatchSelectionUI();
        });

        _visibleLedgerItems.push({ id: tx.id, rowEl, chkEl: rowChk });
        return rowEl;
      });

      clear(ledgerBodyWrap);
      if (filteredTx.length > 0) {
        if (_ledgerViewMode === 'grouped') {
          const catGroups = new Map();
          filteredTx.forEach((tx, idx) => {
            const disp = resolveTxCategoryDisplay(tx, tr);
            const gKey = tx.kind === 'transfer' ? '__transfer__' : disp.id || tx.category || 'general';
            const gLabel = tx.kind === 'transfer' ? trText('Transferencias entre cuentas', 'Account transfers') : disp.label;
            const gColor = tx.kind === 'transfer' ? INK_CYAN : disp.color || '#38BDF8';
            const gIcon = tx.kind === 'transfer' ? 'repeat' : disp.icon || 'wallet';
            if (!catGroups.has(gKey)) {
              catGroups.set(gKey, { key: gKey, label: gLabel, color: gColor, icon: gIcon, count: 0, netCents: 0, incCents: 0, expCents: 0, rows: [] });
            }
            const grp = catGroups.get(gKey);
            const amt = safeInt(tx.amount_cents, 0);
            grp.count += 1;
            if (tx.kind === 'income') {
              grp.incCents += amt;
              grp.netCents += amt;
            } else if (tx.kind === 'expense') {
              grp.expCents += amt;
              grp.netCents -= amt;
            }
            grp.rows.push(txRows[idx]);
          });

          const sortedGroups = Array.from(catGroups.values()).sort((a, b) => (b.expCents + b.incCents) - (a.expCents + a.incCents));
          const groupedWrap = h('div', { class: 'fin-ledger-cat-groups', 'data-ledger-grouped': '1' });

          sortedGroups.forEach((grp) => {
            const isOpen = _expandedLedgerCats.has(grp.key);
            const summaryAmtStr =
              grp.key === '__transfer__'
                ? `${grp.count} ${trText('transf.', 'xfer')}`
                : grp.expCents > 0 && grp.incCents === 0
                  ? `-${formatMoney(grp.expCents)}`
                  : grp.incCents > 0 && grp.expCents === 0
                    ? `+${formatMoney(grp.incCents)}`
                    : `${grp.netCents >= 0 ? '+' : '-'}${formatMoney(Math.abs(grp.netCents))}`;
            const summaryTone =
              grp.key === '__transfer__'
                ? INK_CYAN
                : grp.netCents >= 0
                  ? INK_EMERALD
                  : INK_DANGER;

            const groupCard = h(
              'div',
              { class: `fin-ledger-cat-card${isOpen ? ' is-open' : ''}`, 'data-ledger-cat-group': grp.key },
              h(
                'button',
                {
                  type: 'button',
                  class: 'fin-ledger-cat-head',
                  'aria-expanded': isOpen ? 'true' : 'false',
                  onClick: () => {
                    if (_expandedLedgerCats.has(grp.key)) _expandedLedgerCats.delete(grp.key);
                    else _expandedLedgerCats.add(grp.key);
                    renderLedgerTable();
                  },
                },
                h(
                  'div',
                  { class: 'fin-ledger-cat-left' },
                  h('span', { class: 'fin-ledger-cat-ico', style: { color: grp.color } }, financeIconSvg(grp.icon, 15)),
                  h('strong', { class: 'fin-ledger-cat-name' }, grp.label),
                  h('span', { class: 'tag mono', style: { fontSize: '11px' } }, `${grp.count} ${trText('mov.', 'tx')}`)
                ),
                h(
                  'div',
                  { class: 'fin-ledger-cat-right' },
                  h('span', { class: 'mono fin-ledger-cat-total', style: { color: summaryTone } }, summaryAmtStr),
                  h('span', { class: 'fin-ledger-cat-chev', 'aria-hidden': 'true' }, isOpen ? '▾' : '▸')
                )
              ),
              isOpen
                ? h(
                    'div',
                    { class: 'fin-ledger-cat-body', style: { overflowX: 'auto' } },
                    h(
                      'table',
                      { class: 'tx-table' },
                      h(
                        'thead',
                        null,
                        h(
                          'tr',
                          null,
                          h('th', { style: { width: '28px', textAlign: 'center' } }, ''),
                          h('th', null, trText('Fecha', 'Date')),
                          h('th', null, trText('Concepto y Categoría', 'Concept & Category')),
                          h('th', { style: { textAlign: 'right' } }, trText('Monto', 'Amount')),
                          h('th', { style: { textAlign: 'right' } }, trText('Acciones', 'Actions'))
                        )
                      ),
                      h('tbody', null, ...grp.rows)
                    )
                  )
                : null
            );
            groupedWrap.appendChild(groupCard);
          });
          ledgerBodyWrap.appendChild(groupedWrap);
        } else {
          ledgerBodyWrap.appendChild(
            h(
              'div',
              { style: { overflowX: 'auto' } },
              h(
                'table',
                { class: 'tx-table' },
                h(
                  'thead',
                  null,
                  h(
                    'tr',
                    null,
                    h('th', { style: { width: '28px', textAlign: 'center' } }, chkSelectAll),
                    h('th', null, trText('Fecha', 'Date')),
                    h('th', null, trText('Concepto y Categoría', 'Concept & Category')),
                    h('th', { style: { textAlign: 'right' } }, trText('Monto', 'Amount')),
                    h('th', { style: { textAlign: 'right' } }, trText('Acciones', 'Actions'))
                  )
                ),
                h('tbody', null, ...txRows)
              )
            )
          );
          if (isFlatPaged) {
            const remTx = filteredTx.length - renderedTxSlice.length;
            ledgerBodyWrap.appendChild(
              h(
                'div',
                { style: { display: 'flex', justifyContent: 'center', padding: '12px 0 4px' } },
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'vnext-pill-btn',
                    'data-ledger-show-more': '1',
                    onClick: () => {
                      _ledgerVisibleLimit += 50;
                      renderLedgerTable();
                    },
                  },
                  trText(`Mostrar más (${remTx} restantes)`, `Show more (${remTx} left)`)
                )
              )
            );
          }
        }
      } else {
        ledgerBodyWrap.appendChild(
          h('div', { style: { padding: '24px', textAlign: 'center', color: 'var(--text-muted)' } }, trText('No hay movimientos para los filtros actuales.', 'No transactions match the current filters.'))
        );
      }

      syncBatchSelectionUI();
    });
  };

  let _txSearchDebounce = 0;
  const inSearch = h('input', {
    type: 'search',
    class: 'input',
    style: { width: '190px' },
    placeholder: trText('Buscar concepto…', 'Search concept…'),
    value: _txSearchQuery,
  });
  inSearch.addEventListener('input', () => {
    _txSearchQuery = inSearch.value;
    _ledgerVisibleLimit = 40;
    if (_txSearchDebounce) window.clearTimeout(_txSearchDebounce);
    _txSearchDebounce = window.setTimeout(() => {
      _txSearchDebounce = 0;
      renderLedgerTable();
    }, 140);
  });

  const selMonth = h(
    'select',
    {
      class: 'select',
      onChange: (e) => {
        _txMonthFilter = e.target.value;
        renderLedgerTable();
      },
    },
    h('option', { value: 'all', selected: _txMonthFilter === 'all' }, trText('Todos los meses', 'All months')),
    ...availableMonths.map((ym) => h('option', { value: ym, selected: _txMonthFilter === ym }, ym))
  );

  renderLedgerTable();

  const csvFileInput = h('input', {
    type: 'file',
    accept: '.csv,text/csv',
    style: { display: 'none' },
  });
  csvFileInput.addEventListener('change', () => {
    const file = csvFileInput.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const imported = parseCsvRows(String(reader.result || ''));
      if (imported.length === 0) {
        showToast(trText('No se detectaron filas válidas en el CSV.', 'No valid rows detected in CSV.'), 'error');
        return;
      }
      let okCount = 0;
      for (const row of imported.slice(0, 100)) {
        try {
          await dispatchAction('treasury.save_tx', row);
          okCount += 1;
        } catch {
          // continue importing remaining valid rows
        }
      }
      showToast(trText(`CSV importado: ${okCount} movimientos añadidos.`, `CSV imported: ${okCount} transactions added.`), 'success');
    };
    reader.readAsText(file);
    csvFileInput.value = '';
  });

  return h(
    'section',
    { class: 'visual-section-card' },
    h(
      'div',
      { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' } },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' } },
        h(
          'div',
          { style: { display: 'inline-flex', alignItems: 'center', gap: '7px' } },
          h('span', { style: { color: '#38BDF8', display: 'inline-flex' } }, financeIconSvg('list', 15)),
          ledgerTitleEl
        ),
        batchBarEl
      ),
      h(
        'div',
        { 'data-fin-ledger-filters': '1', style: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' } },
        quickIncomeAction
          ? h(
              'button',
              { type: 'button', class: 'btn btn-ghost btn-sm', onClick: quickIncomeAction },
              iconSvg('plus', 12),
              trText('Ingreso', 'Income')
            )
          : null,
        h(
          'div',
          { class: 'fin-daily-cap-cycles', role: 'group', 'aria-label': trText('Vista de movimientos', 'Ledger view'), 'data-ledger-view-toggle': '1' },
          h(
            'button',
            {
              type: 'button',
              class: `fin-daily-cycle-pill${_ledgerViewMode === 'grouped' ? ' is-active' : ''}`,
              'data-ledger-mode': 'grouped',
              onClick: (ev) => {
                if (_ledgerViewMode === 'grouped') return;
                _ledgerViewMode = 'grouped';
                ev.currentTarget.parentElement?.querySelectorAll('button').forEach((b) => b.classList.toggle('is-active', b.getAttribute('data-ledger-mode') === 'grouped'));
                renderLedgerTable();
              },
            },
            trText('Por categoría', 'By category')
          ),
          h(
            'button',
            {
              type: 'button',
              class: `fin-daily-cycle-pill${_ledgerViewMode === 'list' ? ' is-active' : ''}`,
              'data-ledger-mode': 'list',
              onClick: (ev) => {
                if (_ledgerViewMode === 'list') return;
                _ledgerViewMode = 'list';
                ev.currentTarget.parentElement?.querySelectorAll('button').forEach((b) => b.classList.toggle('is-active', b.getAttribute('data-ledger-mode') === 'list'));
                renderLedgerTable();
              },
            },
            trText('Lista', 'List')
          )
        ),
        inSearch,
        selMonth,
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-sm',
            onClick: async () => {
              const mod = await import('./settings.js');
              mod.exportTreasuryCsv();
            },
          },
          trText('Exportar CSV', 'Export CSV')
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-soft btn-sm',
            'data-ledger-import-bank-btn': '1',
            title: trText('Importar resumen bancario o billetera (CSV / XLSX / PDF) con vista previa y reglas', 'Import bank / wallet statement (CSV / XLSX / PDF) with preview & rules'),
            onClick: () =>
              openBankImportModal({
                tr,
                subAccounts,
                formatMoney,
                onImported: () => onRefresh?.(),
              }),
          },
          trText('Importar resumen', 'Import statement')
        ),
        csvFileInput
      )
    ),
    ledgerBodyWrap
  );
}

// ============================================================================
// Sub-vista: Impuestos, Servicios y Vencimientos
// ============================================================================
const EDUCATION_SUBTYPES = [
  { id: 'jardin', label: 'Jardín', labelEn: 'Preschool' },
  { id: 'primaria', label: 'Primaria', labelEn: 'Elementary' },
  { id: 'secundaria', label: 'Secundaria', labelEn: 'High School' },
  { id: 'universidad', label: 'Universidad', labelEn: 'University' },
  { id: 'cursos_posgrado', label: 'Cursos / Posgrado', labelEn: 'Courses / Grad' },
];

const OBLIGATION_CATS = [
  { id: 'luz', label: 'Luz / Energía', labelEn: 'Electricity / Energy', icon: 'zap', color: '#FBBF24' },
  { id: 'agua', label: 'Agua', labelEn: 'Water', icon: 'droplet', color: '#38BDF8' },
  { id: 'gas', label: 'Gas / Clima', labelEn: 'Gas / Heating', icon: 'flame', color: '#FB923C' },
  { id: 'internet', label: 'Internet / Fibra', labelEn: 'Internet / Fiber', icon: 'wifi', color: '#818CF8' },
  { id: 'celular', label: 'Celular / Móvil', labelEn: 'Mobile / Phone', icon: 'smartphone', color: '#22D3EE' },
  { id: 'alquiler', label: 'Alquiler / Expensas', labelEn: 'Rent / HOA', icon: 'home', color: '#A78BFA' },
  { id: 'educacion', label: 'Formación / Educación', labelEn: 'Education / School', icon: 'book', color: '#C084FC' },
  { id: 'salud', label: 'Gastos Médicos / Salud', labelEn: 'Medical / Health', icon: 'activity', color: '#FB7185' },
  { id: 'tarjeta', label: 'Resumen Tarjeta de Crédito', labelEn: 'Credit Card Statement', icon: 'credit', color: '#F472B6' },
  { id: 'impuesto', label: 'Impuesto / AFIP / ARBA', labelEn: 'Tax / Filing', icon: 'landmark', color: '#F59E0B' },
  { id: 'seguro', label: 'Seguro', labelEn: 'Insurance', icon: 'shield', color: '#34D399' },
  { id: 'suscripcion', label: 'Suscripción', labelEn: 'Subscription', icon: 'repeat', color: '#EC4899' },
  { id: 'servicio', label: 'Servicio general', labelEn: 'General utility', icon: 'zap', color: '#0EA5E9' },
  { id: 'otro', label: 'Otra obligación', labelEn: 'Other bill', icon: 'file-text', color: '#94A3B8' },
];

function getEducationSubtypeLabel(subId) {
  const f = EDUCATION_SUBTYPES.find((e) => e.id === subId);
  return f ? trText(f.label, f.labelEn) : '';
}

function getObligationCatLabel(catMeta) {
  if (!catMeta) return trText('Servicio', 'Utility');
  return isEn() ? catMeta.labelEn || catMeta.label : catMeta.label;
}

function resolveObligationCatMeta(itemOrCat) {
  const catId = typeof itemOrCat === 'string' ? itemOrCat : itemOrCat?.category;
  const exact = OBLIGATION_CATS.find((c) => c.id === catId);
  if (exact && exact.id !== 'servicio' && exact.id !== 'otro') return exact;
  const rawName = String(typeof itemOrCat === 'object' ? itemOrCat?.name || '' : '').toLowerCase();
  if (rawName) {
    if (/(luz|energ|edenor|edesur|edelap|epec)/.test(rawName)) return OBLIGATION_CATS.find((c) => c.id === 'luz');
    if (/(agua|aysa|aguas)/.test(rawName)) return OBLIGATION_CATS.find((c) => c.id === 'agua');
    if (/(gas|metrogas|camuzzi|litoral gas|clima|calef)/.test(rawName)) return OBLIGATION_CATS.find((c) => c.id === 'gas');
    if (/(celular|movil|móvil|tuenti|movistar movil|claro movil|personal flow movil)/.test(rawName)) return OBLIGATION_CATS.find((c) => c.id === 'celular');
    if (/(internet|fibra|wifi|telecentro|personal|movistar|claro)/.test(rawName)) return OBLIGATION_CATS.find((c) => c.id === 'internet');
    if (/(alquiler|expensa|rent|condo)/.test(rawName)) return OBLIGATION_CATS.find((c) => c.id === 'alquiler');
    if (/(colegio|escuela|jardin|jardín|universidad|facultad|curso|posgrado|cuota escolar|educac)/.test(rawName)) return OBLIGATION_CATS.find((c) => c.id === 'educacion');
    if (/(salud|medico|médico|prepaga|osde|swiss|galeno|obra social|farmacia|dentista)/.test(rawName)) return OBLIGATION_CATS.find((c) => c.id === 'salud');
    if (/(visa|mastercard|amex|tarjeta|resumen)/.test(rawName)) return OBLIGATION_CATS.find((c) => c.id === 'tarjeta');
    if (/(impuesto|afip|arba|agip|monotributo|patente|abl|tax)/.test(rawName)) return OBLIGATION_CATS.find((c) => c.id === 'impuesto');
    if (/(seguro|poliza|póliza|insurance)/.test(rawName)) return OBLIGATION_CATS.find((c) => c.id === 'seguro');
    if (/(suscrip|netflix|spotify|youtube|cloud|streaming)/.test(rawName)) return OBLIGATION_CATS.find((c) => c.id === 'suscripcion');
  }
  return exact || OBLIGATION_CATS.find((c) => c.id === 'servicio');
}

function resolveObligationDueState(item, nowDate = new Date(), anchorYmOverride = '') {
  const wallYm = `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(2, '0')}`;
  const currentYm = /^\d{4}-\d{2}$/.test(String(anchorYmOverride || '')) ? String(anchorYmOverride) : wallYm;
  const skippedList = Array.isArray(item?.skipped_months) ? item.skipped_months : [];
  if (skippedList.includes(currentYm)) {
    return { isPaid: true, skipped: true, state: 'skipped', daysDiff: 99, dueDateStr: `${currentYm}-01` };
  }
  const isPaid = item.status === 'paid' && (item.is_overdue_once || !item.paid_ym || item.paid_ym === currentYm);
  const customHols = Array.isArray(store.commandState?.treasury?.custom_holidays) ? store.commandState.treasury.custom_holidays : [];
  const hasExplicitRule = Boolean(item.due_rule || item.due_schedule_type);
  let resolvedIso = '';
  if (!hasExplicitRule && item.due_date && /^\d{4}-\d{2}-\d{2}$/.test(item.due_date)) {
    resolvedIso = item.due_date;
  } else {
    resolvedIso = resolveObligationDueDateForYm(item, currentYm, customHols);
  }
  if (isPaid) {
    return { isPaid: true, state: 'paid', daysDiff: 99, dueDateStr: resolvedIso };
  }
  if (item.is_overdue_once) {
    return { isPaid: false, state: 'overdue_once', daysDiff: -30, dueDateStr: resolvedIso };
  }
  const [yy, mm, dd] = resolvedIso.split('-').map((n) => Number(n));
  const dueDt = new Date(yy || nowDate.getFullYear(), (mm || 1) - 1, dd || 1);
  const todayMidnight = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate());
  const daysDiff = Math.round((dueDt.getTime() - todayMidnight.getTime()) / 86400000);
  const rawGrace = item?.grace_days;
  const graceDays =
    rawGrace === undefined || rawGrace === null || rawGrace === ''
      ? 3
      : Math.max(0, Math.min(30, Math.round(Number(rawGrace) || 0)));
  if (daysDiff < 0) {
    const overdueDays = Math.abs(daysDiff);
    if (graceDays > 0 && overdueDays <= graceDays) {
      return {
        isPaid: false,
        state: 'grace',
        daysDiff,
        graceDays,
        graceLeft: graceDays - overdueDays,
        dueDateStr: resolvedIso,
      };
    }
    return { isPaid: false, state: 'overdue', daysDiff, graceDays, graceLeft: 0, dueDateStr: resolvedIso };
  }
  if (daysDiff <= 5) return { isPaid: false, state: 'soon', daysDiff, graceDays, graceLeft: graceDays, dueDateStr: resolvedIso };
  return { isPaid: false, state: 'pending', daysDiff, graceDays, graceLeft: graceDays, dueDateStr: resolvedIso };
}

function buildObligationsComparisonSvg(items) {
  // Sin límite artificial de 7 boletas: escala dinámicamente con scroll horizontal limpio
  const rows = Array.isArray(items) ? items : [];
  if (rows.length === 0) return null;
  const ct = getActiveChartTheme();
  const maxVal = getNiceScaleMax(
    Math.max(10000, ...rows.flatMap((r) => [safeInt(r.amount_cents, 0), safeInt(r.prev_amount_cents, 0)])),
    10000
  );
  const padL = 62;
  const padR = 20;
  const padT = 18;
  const padB = 38;
  const W = Math.max(720, padL + padR + rows.length * 78);
  const H = 228;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const colW = plotW / rows.length;
  const reduced = isReducedAnim();

  const cSvg = svg('svg', {
    class: 'fin-chart-svg',
    width: String(W),
    height: String(H),
    viewBox: `0 0 ${W} ${H}`,
    preserveAspectRatio: 'xMidYMid meet',
    style:
      rows.length > 8
        ? { width: `${W}px`, minWidth: `${W}px`, height: `${H}px`, display: 'block' }
        : { width: '100%', height: 'auto', minHeight: '200px', maxHeight: '250px', display: 'block' },
    role: 'img',
    'aria-label': trText(`Comparativa mensual de ${rows.length} boletas e impuestos`, `Monthly comparison of ${rows.length} bills and taxes`),
  });

  [0, 0.5, 1].forEach((r) => {
    const y = padT + plotH * (1 - r);
    cSvg.appendChild(
      svg('line', {
        x1: String(padL),
        y1: y.toFixed(1),
        x2: String(W - padR),
        y2: y.toFixed(1),
        stroke: 'var(--border-hairline)',
        'stroke-width': '1',
        'stroke-dasharray': r === 0 ? 'none' : ct.gridDash,
      })
    );
    cSvg.appendChild(
      svg(
        'text',
        { x: String(padL - 8), y: (y + 3.5).toFixed(1), 'text-anchor': 'end', fill: 'var(--text-muted)', 'font-size': '10' },
        formatCompactAxis(Math.round(maxVal * r))
      )
    );
  });

  rows.forEach((item, idx) => {
    const cx = padL + idx * colW + colW * 0.5;
    const barW = Math.min(20, colW * 0.27);
    const prevC = Math.max(0, safeInt(item.prev_amount_cents, 0));
    const curC = Math.max(0, safeInt(item.amount_cents, 0));
    const prevH = prevC > 0 ? Math.max(3, Math.round((prevC / maxVal) * plotH)) : 2;
    const curH = curC > 0 ? Math.max(4, Math.round((curC / maxVal) * plotH)) : 2;
    const prevY = padT + plotH - prevH;
    const curY = padT + plotH - curH;
    const catMeta = resolveObligationCatMeta(item);
    const curColor = resolveChartCategoryColor(catMeta.id || item.category, catMeta.color, idx, ct);

    const rPrev = svg('rect', {
      x: (cx - barW - 2).toFixed(1),
      y: reduced ? prevY.toFixed(1) : String(padT + plotH),
      width: barW.toFixed(1),
      height: reduced ? String(prevH) : '0',
      rx: ct.barRx,
      fill: ct.mutedBarTop,
    });
    const rCur = svg('rect', {
      x: (cx + 2).toFixed(1),
      y: reduced ? curY.toFixed(1) : String(padT + plotH),
      width: barW.toFixed(1),
      height: reduced ? String(curH) : '0',
      rx: ct.barRx,
      fill: curC > prevC && prevC > 0 ? ct.expense : curColor,
    });

    if (!reduced) {
      const delay = idx * 45;
      rPrev.style.transition = `y 0.46s cubic-bezier(0.22, 1, 0.36, 1) ${delay}ms, height 0.46s cubic-bezier(0.22, 1, 0.36, 1) ${delay}ms`;
      rCur.style.transition = `y 0.50s cubic-bezier(0.22, 1, 0.36, 1) ${delay + 35}ms, height 0.50s cubic-bezier(0.22, 1, 0.36, 1) ${delay + 35}ms`;
      scheduleChartAnim(() => {
        rPrev.setAttribute('y', prevY.toFixed(1));
        rPrev.setAttribute('height', String(prevH));
        rCur.setAttribute('y', curY.toFixed(1));
        rCur.setAttribute('height', String(curH));
      });
    }

    const tip = h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '2px', fontSize: '11.5px' } },
      h('strong', null, item.name),
      h('span', null, `${trText('Mes actual', 'Current month')}: ${formatMoney(curC)}`),
      prevC > 0 ? h('span', { style: { color: 'var(--text-secondary)' } }, `${trText('Mes anterior', 'Previous month')}: ${formatMoney(prevC)}`) : null
    );
    [rPrev, rCur].forEach((rect) => {
      rect.style.cursor = 'crosshair';
      rect.addEventListener('mouseenter', (ev) => showTooltip(tip, ev.clientX, ev.clientY));
      rect.addEventListener('mousemove', (ev) => moveTooltip(ev.clientX, ev.clientY));
      rect.addEventListener('mouseleave', () => hideTooltip());
    });

    cSvg.appendChild(rPrev);
    cSvg.appendChild(rCur);
    const maxChars = Math.max(7, Math.min(12, Math.floor(colW / 7)));
    const shortLbl = String(item.name || '').length > maxChars ? `${String(item.name).slice(0, maxChars - 1)}…` : String(item.name || '');
    cSvg.appendChild(
      svg(
        'text',
        { x: cx.toFixed(1), y: String(H - 12), 'text-anchor': 'middle', fill: 'var(--text-secondary)', 'font-size': '10' },
        shortLbl
      )
    );
  });

  return h(
    'section',
    { class: 'fin-chart-card', 'data-obl-comparison-chart': '1' },
    h(
      'div',
      { class: 'fin-chart-head' },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
        h('span', { style: { color: '#FBBF24', display: 'inline-flex', alignItems: 'center' } }, financeIconSvg('chart', 15)),
        h(
          'div',
          null,
          h('span', { class: 'fin-chart-title' }, trText(`Variación de Boletas vs. Mes Anterior (${rows.length})`, `Bill Variation vs. Previous Month (${rows.length})`)),
          h(
            'div',
            { class: 'fin-chart-sub' },
            rows.length > 8
              ? trText('Detectá subas de tarifas · Deslizá horizontalmente para ver todas →', 'Spot tariff hikes · Scroll horizontally to view all →')
              : trText('Detectá subas de tarifas en servicios, alquiler e impuestos', 'Spot tariff hikes across utilities, rent, and taxes')
          )
        )
      ),
      h(
        'div',
        { class: 'fin-chart-legend' },
        h('span', { class: 'fin-chart-legend-item' }, h('span', { class: 'fin-chart-legend-dot', style: { background: '#94A3B8' } }), trText('Mes anterior', 'Previous month')),
        h('span', { class: 'fin-chart-legend-item' }, h('span', { class: 'fin-chart-legend-dot', style: { background: '#38BDF8' } }), trText('Mes actual', 'Current month')),
        h('span', { class: 'fin-chart-legend-item' }, h('span', { class: 'fin-chart-legend-dot', style: { background: '#FB7185' } }), trText('Aumento', 'Increase'))
      )
    ),
    h('div', { class: 'treasury-table-wrap', style: { paddingBottom: '2px' } }, cSvg)
  );
}

const OBLIGATION_TAX_PRESETS = [
  { id: 'iva21', name: 'IVA 21%', rate_pct: 21 },
  { id: 'iva27', name: 'IVA Servicios 27%', rate_pct: 27 },
  { id: 'pais30', name: 'PAÍS / Perc. 30%', rate_pct: 30 },
  { id: 'iibb3', name: 'IIBB 3%', rate_pct: 3 },
  { id: 'muni6', name: 'Tasa Municipal 6%', rate_pct: 6 },
];

function renderObligationsSubView(tr, subAccounts, container, tabParams, scopedLiquidityCentsArg = 0) {
  const allObl = (Array.isArray(tr.obligations) ? tr.obligations : []).filter((o) => !o.deleted_at);
  const scopedObl =
    _selectedAccountFilter === 'all' ? allObl : allObl.filter((o) => o.account_id === _selectedAccountFilter);
  const editingObl = _editingObligationId ? allObl.find((o) => o.id === _editingObligationId) || null : null;
  const now = new Date();
  const currentYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

  const enrichedAll = scopedObl
    .map((item) => {
      const isTerminated = Boolean(item.terminated_after_ym && currentYm > item.terminated_after_ym);
      const willTerminateNext = Boolean(item.terminated_after_ym && currentYm <= item.terminated_after_ym);
      const due = resolveObligationDueState(item, now);
      const curC = Math.max(0, safeInt(item.amount_cents, 0));
      const prevC = Math.max(0, safeInt(item.prev_amount_cents, 0));
      const diffC = prevC > 0 ? curC - prevC : 0;
      const pctVar = prevC > 0 ? ((curC - prevC) / prevC) * 100 : null;
      const catMeta = resolveObligationCatMeta(item);
      return { item, due, curC, prevC, diffC, pctVar, catMeta, isTerminated, willTerminateNext };
    })
    .sort((a, b) => {
      if (a.isTerminated !== b.isTerminated) return a.isTerminated ? 1 : -1;
      if (a.due.isPaid !== b.due.isPaid) return a.due.isPaid ? 1 : -1;
      return a.due.daysDiff - b.due.daysDiff;
    });
  const enriched = enrichedAll.filter((r) => !r.isTerminated);
  const terminatedRows = enrichedAll.filter((r) => r.isTerminated);

  const totalMonthCents = enriched.reduce((s, r) => s + r.curC, 0);
  const pendingRows = enriched.filter((r) => !r.due.isPaid);
  const paidRows = enriched.filter((r) => r.due.isPaid);
  const pendingCents = pendingRows.reduce((s, r) => s + r.curC, 0);
  const overdueRows = pendingRows.filter((r) => r.due.state === 'overdue');
  const graceRows = pendingRows.filter((r) => r.due.state === 'grace');
  const soonRows = pendingRows.filter((r) => r.due.state === 'soon');

  const comparable = enriched.filter((r) => r.prevC > 0);
  const compCur = comparable.reduce((s, r) => s + r.curC, 0);
  const compPrev = comparable.reduce((s, r) => s + r.prevC, 0);
  const totalDeltaCents = compCur - compPrev;
  const totalDeltaPct = compPrev > 0 ? Math.round((totalDeltaCents / compPrev) * 100) : null;

  const explainStrip = renderFinanceExplainStrip(
    trText('Panorama de Impuestos, Servicios y Vencimientos', 'Taxes, Utilities & Due Dates Overview'),
    trText('Controlá tus boletas mensuales, próximos vencimientos e inflación personal en servicios.', 'Track monthly bills, upcoming due dates, and personal utility inflation.'),
    [
      {
        icon: 'receipt',
        tone: 'is-info',
        title: trText('Total obligaciones del mes', 'Total monthly bills'),
        kpi: formatMoney(totalMonthCents),
        pct: totalMonthCents > 0 ? Math.round(((totalMonthCents - pendingCents) / totalMonthCents) * 100) : 100,
        meta: trText(
          `${paidRows.length} pagadas · ${pendingRows.length} pendientes (${enriched.length} en total)`,
          `${paidRows.length} paid · ${pendingRows.length} pending (${enriched.length} total)`
        ),
        explain: trText('Suma el valor vigente de todas las boletas e impuestos del mes.', 'Sums the current amount of all bills and taxes for the month.'),
        explanation: trText(
          `Tu carga mensual de obligaciones suma ${formatMoney(totalMonthCents)}, distribuida en ${enriched.length} servicios, alquileres o impuestos.`,
          `Your monthly obligations total ${formatMoney(totalMonthCents)} across ${enriched.length} utilities, rent, or tax bills.`
        ),
        formula: trText('Fórmula: Suma de montos actuales de boletas activas', 'Formula: Sum of current amounts across active bills'),
        items: enriched.map((r) => ({
          label: r.item.name,
          amountCents: r.curC,
          color: r.catMeta.color,
          pct: totalMonthCents > 0 ? Math.round((r.curC / totalMonthCents) * 100) : 0,
        })),
      },
      {
        icon: 'alert-circle',
        tone: overdueRows.length > 0 ? 'is-danger' : (graceRows.length > 0 || soonRows.length > 0) ? 'is-warning' : 'is-positive',
        title: trText('Pendiente por pagar', 'Pending to pay'),
        kpi: formatMoney(pendingCents),
        pct: totalMonthCents > 0 ? Math.round((pendingCents / totalMonthCents) * 100) : 0,
        meta:
          overdueRows.length > 0
            ? trText(
                `${overdueRows.length} vencida(s)${graceRows.length > 0 ? ` · ${graceRows.length} en gracia` : ''} · ${soonRows.length} por vencer`,
                `${overdueRows.length} overdue${graceRows.length > 0 ? ` · ${graceRows.length} in grace` : ''} · ${soonRows.length} due soon`
              )
            : graceRows.length > 0
              ? trText(
                  `${graceRows.length} en período de gracia${soonRows.length > 0 ? ` · ${soonRows.length} por vencer` : ''}`,
                  `${graceRows.length} in grace period${soonRows.length > 0 ? ` · ${soonRows.length} due soon` : ''}`
                )
              : soonRows.length > 0
                ? trText(`${soonRows.length} boleta(s) vencen en los próximos 5 días`, `${soonRows.length} bill(s) due within 5 days`)
                : pendingRows.length === 0
                  ? trText('Todo al día este mes', 'All caught up this month')
                  : trText(`${pendingRows.length} boleta(s) dentro del plazo`, `${pendingRows.length} bill(s) on schedule`),
        explain: trText('Muestra cuánto efectivo necesitás reservar para cancelar lo que aún figura Pendiente.', 'Shows how much cash you need to reserve for unpaid bills.'),
        explanation:
          overdueRows.length > 0 || soonRows.length > 0
            ? trText(
                `Tenés ${overdueRows.length} vencida(s) y ${soonRows.length} por vencer en <= 5 días. Priorizá cancelar ${formatMoney(pendingCents)}.`,
                `You have ${overdueRows.length} overdue and ${soonRows.length} due within 5 days. Prioritize paying ${formatMoney(pendingCents)}.`
              )
            : trText(
                `Restan pagar ${formatMoney(pendingCents)} correspondientes a ${pendingRows.length} obligación(es).`,
                `${formatMoney(pendingCents)} remaining across ${pendingRows.length} bill(s).`
              ),
        formula: trText('Se actualiza al instante al pulsar "Marcar pagado" en cualquier tarjeta', 'Updates immediately when clicking "Mark paid" on any card'),
        items: pendingRows.map((r) => ({
          label: `${r.item.name} (${trText('Vence día', 'Due day')} ${String(r.due.dueDateStr).slice(8, 10)})`,
          amountCents: r.curC,
          color: r.due.state === 'overdue' ? '#F87171' : r.due.state === 'soon' ? '#FBBF24' : '#38BDF8',
          pct: pendingCents > 0 ? Math.round((r.curC / pendingCents) * 100) : 0,
        })),
      },
      {
        icon: 'trending',
        tone: totalDeltaPct === null ? 'is-info' : totalDeltaPct > 8 ? 'is-warning' : totalDeltaPct < 0 ? 'is-positive' : 'is-info',
        title: trText('Variación vs mes anterior', 'Change vs previous month'),
        kpi: totalDeltaPct === null ? trText('Sin historial', 'No history') : `${totalDeltaPct > 0 ? '+' : ''}${totalDeltaPct}%`,
        pct: totalDeltaPct === null ? 25 : Math.max(8, Math.min(100, Math.abs(totalDeltaPct) * 2 + 20)),
        meta:
          totalDeltaPct === null
            ? trText('Cargá un monto anterior para medir aumentos', 'Enter a previous amount to track price increases')
            : trText(
                `${totalDeltaCents >= 0 ? 'Subió +' : 'Bajó -'}${formatMoney(Math.abs(totalDeltaCents))} sobre ${comparable.length} servicio(s)`,
                `${totalDeltaCents >= 0 ? 'Up +' : 'Down -'}${formatMoney(Math.abs(totalDeltaCents))} across ${comparable.length} bill(s)`
              ),
        explain: trText('Mide cuánto encarecieron tus boletas respecto al mes previo.', 'Measures how much your bills increased compared to the previous month.'),
        explanation:
          totalDeltaPct === null
            ? trText(
                'Al actualizar el monto de una boleta al mes siguiente o completar "Mes anterior", AEGIS calcula automáticamente tu variación intermensual.',
                'When updating a bill next month or filling "Previous month", AEGIS automatically calculates your month-over-month change.'
              )
            : trText(
                `Comparando ${comparable.length} obligaciones con historial previo, pasaste de ${formatMoney(compPrev)} a ${formatMoney(compCur)}.`,
                `Comparing ${comparable.length} bills with prior history, total went from ${formatMoney(compPrev)} to ${formatMoney(compCur)}.`
              ),
        formula: trText('Fórmula: ((Total actual − Total mes anterior) ÷ Total mes anterior) × 100', 'Formula: ((Current total − Previous total) ÷ Previous total) × 100'),
        items: comparable.map((r) => ({
          label: `${r.item.name} (${r.pctVar >= 0 ? '+' : ''}${Math.round(r.pctVar)}%)`,
          amountCents: r.curC,
          color: r.diffC > 0 ? '#FB7185' : '#34D399',
          pct: compCur > 0 ? Math.round((r.curC / compCur) * 100) : 0,
        })),
      },
    ]
  );

  // Alerta proactiva de vencimientos (vencidos, en período de gracia o <= 5 días)
  const urgentItems = [...overdueRows, ...graceRows, ...soonRows];
  const alertBanner =
    urgentItems.length > 0
      ? h(
          'div',
          { class: `obl-alert-banner${overdueRows.length > 0 ? ' is-overdue' : ''}` },
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', minWidth: '0', flex: '1' } },
            h('span', { style: { color: overdueRows.length > 0 ? '#F87171' : '#FBBF24', display: 'inline-flex', flexShrink: '0' } }, financeIconSvg('alert-circle', 18)),
            h(
              'div',
              { style: { minWidth: '0' } },
              h(
                'strong',
                { style: { fontSize: '13px' } },
                overdueRows.length > 0
                  ? trText(`Atención: ${overdueRows.length} vencimiento(s) atrasado(s)`, `Attention: ${overdueRows.length} overdue bill(s)`)
                  : graceRows.length > 0
                    ? trText(`Período de gracia activo (${graceRows.length} boleta${graceRows.length === 1 ? '' : 's'})`, `Grace period active (${graceRows.length} bill${graceRows.length === 1 ? '' : 's'})`)
                    : trText(`Próximos vencimientos (próximos 5 días)`, `Upcoming due dates (next 5 days)`)
              ),
              h(
                'div',
                { style: { fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px', overflowWrap: 'anywhere' } },
                urgentItems
                  .slice(0, 4)
                  .map((r) => `${r.item.name} (${r.due.dueDateStr.slice(5)} · ${formatMoney(r.curC)})`)
                  .join(' · ')
              )
            )
          ),
          h(
            'span',
            { class: 'tag mono', style: { flexShrink: '0' } },
            `${formatMoney(urgentItems.reduce((s, r) => s + r.curC, 0))} ${trText('por vencer', 'due soon')}`
          )
        )
      : null;

  // Formulario limpio (.fin-modern-form) con selector visual de rubro e íconos colorizados
  const defaultAcc = _selectedAccountFilter !== 'all' ? _selectedAccountFilter : subAccounts[0]?.id || 'Banco';
  const initialCatId = editingObl?.category || 'luz';
  const inName = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '120',
    value: editingObl?.name || '',
    placeholder: trText('Ej. Luz Edenor, Fibra Óptica, Alquiler, Monotributo…', 'e.g. Electric, Fiber Internet, Rent, Taxes…'),
  });
  const selCat = h(
    'select',
    { class: 'select' },
    ...OBLIGATION_CATS.map((c) => h('option', { value: c.id, selected: initialCatId === c.id }, getObligationCatLabel(c)))
  );
  const formCatChipButtons = [];
  const formCatIconBadge = h(
    'span',
    {
      class: 'obl-cat-icon',
      style: {
        width: '28px',
        height: '28px',
        borderRadius: '8px',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: '0',
      },
    }
  );
  const syncFormCatUI = (catId) => {
    const cm = OBLIGATION_CATS.find((c) => c.id === catId) || OBLIGATION_CATS[0];
    selCat.value = cm.id;
    formCatIconBadge.style.background = `${cm.color}22`;
    formCatIconBadge.style.color = cm.color;
    formCatIconBadge.style.border = `1px solid ${cm.color}44`;
    clear(formCatIconBadge);
    formCatIconBadge.appendChild(financeIconSvg(cm.icon, 14));
    formCatChipButtons.forEach(({ id, btn }) => {
      btn.classList.toggle('active', id === cm.id);
    });
  };
  selCat.addEventListener('change', () => syncFormCatUI(selCat.value));
  const formCatChipsRow = h(
    'div',
    { style: { display: 'flex', flexWrap: 'wrap', gap: '6px' } },
    ...OBLIGATION_CATS.filter((c) => c.id !== 'servicio').map((c) => {
      const btn = h(
        'button',
        {
          type: 'button',
          class: `fin-subtab-btn${initialCatId === c.id ? ' active' : ''}`,
          style: { padding: '5px 10px', fontSize: '11.5px', gap: '6px' },
          onClick: () => syncFormCatUI(c.id),
        },
        h('span', { style: { color: c.color, display: 'inline-flex', alignItems: 'center' } }, financeIconSvg(c.icon, 13)),
        getObligationCatLabel(c)
      );
      formCatChipButtons.push({ id: c.id, btn });
      return btn;
    })
  );
  syncFormCatUI(initialCatId);

  const inAmount = createMiniCalcInput(editingObl ? centsToInputStr(editingObl.amount_cents) : '', trText('Ej. 42500', 'e.g. 42500'));
  const oblFxStrip = createUsdArsCalculatorStrip({
    targetInput: inAmount.input,
    initialUsdCents: editingObl ? safeInt(editingObl.fx_usd_cents, 0) : 0,
    initialRate: editingObl ? safeNum(editingObl.fx_rate, 0) : 0,
    initialTaxPct: editingObl ? safeNum(editingObl.fx_tax_pct, 0) : 0,
    initialMode: editingObl?.fx_payment_mode || 'arq_0pct',
    compact: true,
  });
  const initApplyTaxes = Boolean(editingObl?.apply_taxes);
  const initIncludeFixed = editingObl ? editingObl.include_in_fixed !== false : true;
  const initBaseCents = editingObl
    ? safeInt(editingObl.base_amount_cents, editingObl.amount_cents)
    : 0;
  const initTaxLines = Array.isArray(editingObl?.tax_lines) ? editingObl.tax_lines.map((tl) => ({ ...tl })) : [];

  const inBaseAmt = createMiniCalcInput(
    initBaseCents > 0 ? centsToInputStr(initBaseCents) : '',
    trText('Base sin imp. (ej. 35000)', 'Pre-tax base (e.g. 35000)')
  );
  const chkApplyTaxes = h('input', { type: 'checkbox', checked: initApplyTaxes });
  const chkIncludeFixed = h('input', { type: 'checkbox', checked: initIncludeFixed });
  const selectedPresetNames = new Set(initTaxLines.map((tl) => String(tl.name || '')));
  const customTaxLine = initTaxLines.find((tl) => !OBLIGATION_TAX_PRESETS.some((p) => p.name === tl.name));
  const inCustomTaxPct = h('input', {
    type: 'number',
    class: 'input mono',
    step: '0.1',
    min: '0',
    max: '500',
    value: customTaxLine ? String(customTaxLine.rate_pct || 0) : '',
    placeholder: trText('% extra (opc.)', 'Extra % (opt.)'),
    style: { width: '110px' },
  });
  const taxBreakdownPill = h('div', { class: 'mini-calc-preview active mono', style: { marginTop: '2px' } }, '');
  const taxPanel = h('div', {
    style: {
      gridColumn: '1 / -1',
      display: initApplyTaxes ? 'flex' : 'none',
      flexDirection: 'column',
      gap: '8px',
      padding: '10px 12px',
      borderRadius: '10px',
      background: 'var(--bg-inset)',
      border: '1px solid var(--border-subtle)',
    },
  });

  const collectActiveTaxLines = () => {
    const lines = [];
    OBLIGATION_TAX_PRESETS.forEach((p) => {
      if (selectedPresetNames.has(p.name)) {
        lines.push({ name: p.name, rate_pct: p.rate_pct });
      }
    });
    const extraPct = Math.max(0, safeNum(inCustomTaxPct.value, 0));
    if (extraPct > 0) {
      lines.push({ name: trText('Impuesto adicional', 'Custom tax'), rate_pct: extraPct });
    }
    return lines;
  };

  const syncTaxCalculator = () => {
    const applyOn = Boolean(chkApplyTaxes.checked);
    taxPanel.style.display = applyOn ? 'flex' : 'none';
    if (!applyOn) return;
    const baseRaw = inBaseAmt.input.value.trim() || inAmount.input.value.trim();
    const baseCents = parseCalculatorToCents(baseRaw, { allowZero: true }) || 0;
    const lines = collectActiveTaxLines();
    const totalTaxPct = Number(lines.reduce((s, tl) => s + safeNum(tl.rate_pct, 0), 0).toFixed(2));
    if (baseCents > 0) {
      const finalCents = Math.round(baseCents * (1 + totalTaxPct / 100));
      inAmount.input.value = centsToInputStr(finalCents);
      inAmount.input.dispatchEvent(new Event('input', { bubbles: true }));
      taxBreakdownPill.textContent = `${trText('Base', 'Base')} ${formatMoney(baseCents)} + ${totalTaxPct}% ${trText('impuestos', 'taxes')} (${formatMoney(finalCents - baseCents)}) = ${trText('Boleta final', 'Final bill')} ${formatMoney(finalCents)}`;
    } else {
      taxBreakdownPill.textContent = `${trText('Impuestos activos:', 'Active taxes:')} +${totalTaxPct}% · ${trText('Ingresá el importe base arriba para calcular.', 'Enter the pre-tax base above to calculate.')}`;
    }
  };

  const presetChipsRow = h('div', { class: 'inv-ticker-chips', style: { alignItems: 'center' } });
  const renderPresetChips = () => {
    clear(presetChipsRow);
    OBLIGATION_TAX_PRESETS.forEach((p) => {
      const isOn = selectedPresetNames.has(p.name);
      presetChipsRow.appendChild(
        h(
          'button',
          {
            type: 'button',
            class: `inv-ticker-chip${isOn ? ' active' : ''}`,
            onClick: () => {
              if (isOn) selectedPresetNames.delete(p.name);
              else selectedPresetNames.add(p.name);
              renderPresetChips();
              syncTaxCalculator();
            },
          },
          p.name
        )
      );
    });
    presetChipsRow.appendChild(inCustomTaxPct);
  };
  renderPresetChips();

  taxPanel.appendChild(
    h(
      'div',
      { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '10px', alignItems: 'end' } },
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Importe base sin impuestos ($)', 'Pre-tax base amount ($)')), inBaseAmt.input, inBaseAmt.preview),
      h('div', { style: { display: 'flex', flexDirection: 'column', gap: '4px' } }, h('span', { class: 'inspector-label' }, trText('Impuestos existentes (tocá para sumar)', 'Tax presets (click to toggle)')), presetChipsRow)
    )
  );
  taxPanel.appendChild(taxBreakdownPill);

  chkApplyTaxes.addEventListener('change', () => {
    if (chkApplyTaxes.checked && !inBaseAmt.input.value.trim() && inAmount.input.value.trim()) {
      inBaseAmt.input.value = inAmount.input.value.trim();
      inBaseAmt.input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    syncTaxCalculator();
  });
  inBaseAmt.input.addEventListener('input', syncTaxCalculator);
  inCustomTaxPct.addEventListener('input', syncTaxCalculator);
  if (initApplyTaxes) syncTaxCalculator();
  const inPrevAmount = createMiniCalcInput(
    editingObl && safeInt(editingObl.prev_amount_cents, 0) > 0 ? centsToInputStr(editingObl.prev_amount_cents) : '',
    trText('Opcional (mes previo)', 'Optional (prev. month)')
  );
  const inDueDay = h('input', {
    type: 'number',
    class: 'input mono',
    min: '1',
    max: '31',
    value: String(editingObl?.due_day || 10),
  });
  const inDueDate = h('input', {
    type: 'date',
    class: 'input mono',
    value: editingObl?.due_date || '',
  });
  const selEduSubtype = h(
    'select',
    { class: 'select', 'data-obl-edu-subtype': '1' },
    ...EDUCATION_SUBTYPES.map((es) => h('option', { value: es.id, selected: (editingObl?.education_subtype || 'universidad') === es.id }, trText(es.label, es.labelEn)))
  );
  const eduSubtypeField = h(
    'label',
    { class: 'inspector-field', style: { display: initialCatId === 'educacion' ? 'flex' : 'none' } },
    h('span', { class: 'inspector-label' }, trText('Nivel educativo', 'Education level')),
    selEduSubtype
  );
  const origSyncCat = syncFormCatUI;
  selCat.addEventListener('change', () => {
    eduSubtypeField.style.display = selCat.value === 'educacion' ? 'flex' : 'none';
  });
  formCatChipButtons.forEach(({ id, btn }) => {
    btn.addEventListener('click', () => {
      eduSubtypeField.style.display = id === 'educacion' ? 'flex' : 'none';
    });
  });

  const inCurInst = h('input', {
    type: 'number',
    class: 'input mono',
    min: '0',
    max: '600',
    value: editingObl?.current_installment ? String(editingObl.current_installment) : '',
    placeholder: trText('Ej. 3', 'e.g. 3'),
    'data-obl-cur-inst': '1',
  });
  const inTotInst = h('input', {
    type: 'number',
    class: 'input mono',
    min: '0',
    max: '600',
    value: editingObl?.total_installments ? String(editingObl.total_installments) : '',
    placeholder: trText('Ej. 12 (opc.)', 'e.g. 12 (opt.)'),
    'data-obl-tot-inst': '1',
  });
  const preferOblWeekdayMode = (getUiPrefs()?.due_day_mode || 'day_of_month') === 'weekday';
  const rawEditingRule = String(
    editingObl?.due_rule ||
      editingObl?.due_schedule_type ||
      (preferOblWeekdayMode ? 'nth_weekday' : 'day_of_month')
  );
  const initSchedVal =
    rawEditingRule === 'nth_weekday'
      ? 'nth_weekday'
      : rawEditingRule === 'nth_business_day'
        ? `nth_biz:${editingObl.due_business_ordinal || editingObl.business_day_ordinal || 1}`
        : rawEditingRule === 'business_days_before_eom'
          ? `before_eom:${editingObl.due_business_ordinal || editingObl.business_day_ordinal || 1}`
          : rawEditingRule === 'last_business_day'
            ? 'last_business_day'
            : rawEditingRule === 'exact_date'
              ? 'exact_date'
              : 'day_of_month';
  const selDueSched = h(
    'select',
    { class: 'select', 'data-obl-due-sched': '1' },
    h('option', { value: 'day_of_month', selected: initSchedVal === 'day_of_month' }, trText('Día fijo del mes (1–31)', 'Fixed day of month (1–31)')),
    h('option', { value: 'nth_weekday', selected: initSchedVal === 'nth_weekday' }, trText('Día literal de la semana (Lun–Dom)', 'Literal weekday (Mon–Sun)')),
    ...BUSINESS_DAY_ORDINAL_OPTIONS.map((o) =>
      h('option', { value: `nth_biz:${o.val}`, selected: initSchedVal === `nth_biz:${o.val}` }, trText(`${o.label} del mes`, `${o.labelEn} of month`))
    ),
    ...BUSINESS_DAYS_BEFORE_EOM_OPTIONS.map((o) =>
      h('option', { value: `before_eom:${o.val}`, selected: initSchedVal === `before_eom:${o.val}` }, trText(o.label, o.labelEn))
    ),
    h('option', { value: 'last_business_day', selected: initSchedVal === 'last_business_day' }, trText('Último día hábil del mes', 'Last business day')),
    h('option', { value: 'exact_date', selected: initSchedVal === 'exact_date' }, trText('Fecha exacta única', 'Exact single date'))
  );
  const oblWdNames = isEn() ? RECURRING_WEEKDAY_NAMES_EN : RECURRING_WEEKDAY_NAMES;
  const selOblWeekday = h(
    'select',
    { class: 'select', 'data-obl-weekday': '1' },
    ...oblWdNames.map((lbl, idx) =>
      h('option', { value: String(idx), selected: safeInt(editingObl?.weekday, 0) === idx }, lbl)
    )
  );
  const selOblWeekOrd = h(
    'select',
    { class: 'select', 'data-obl-week-ord': '1' },
    ...RECURRING_ORDINAL_OPTIONS.map((o) =>
      h('option', { value: String(o.val), selected: safeInt(editingObl?.week_ordinal, 1) === o.val }, isEn() ? o.labelEn : o.label)
    )
  );
  const initWkAdj = String(editingObl?.weekend_adjust || 'none');
  const selWeekendAdjust = h(
    'select',
    { class: 'select', 'data-obl-weekend-adj': '1' },
    h('option', { value: 'none', selected: initWkAdj === 'none' }, trText('Sin ajuste en fin de semana', 'No weekend shift')),
    h('option', { value: 'prev_business_day', selected: initWkAdj === 'prev_business' || initWkAdj === 'prev_business_day' }, trText('Día hábil anterior', 'Previous business day')),
    h('option', { value: 'next_business_day', selected: initWkAdj === 'next_business' || initWkAdj === 'next_business_day' }, trText('Día hábil siguiente', 'Next business day'))
  );
  const prevMonthYmDefault = buildMonthOffsetYm(currentYm, -1);
  const initOverdueOnce = Boolean(editingObl?.is_overdue_once);
  const chkOverdueOnce = h('input', {
    type: 'checkbox',
    checked: initOverdueOnce,
    'data-obl-overdue-toggle': '1',
  });
  const inOverduePeriodYm = h('input', {
    type: 'month',
    class: 'input mono',
    max: prevMonthYmDefault,
    value: editingObl?.overdue_period_ym || prevMonthYmDefault,
    'data-obl-overdue-ym': '1',
  });
  const overduePeriodField = h(
    'label',
    { class: 'inspector-field', style: { display: initOverdueOnce ? 'flex' : 'none' } },
    h('span', { class: 'inspector-label' }, trText('Período atrasado (YYYY-MM)', 'Overdue period (YYYY-MM)')),
    inOverduePeriodYm
  );
  chkOverdueOnce.addEventListener('change', () => {
    const on = chkOverdueOnce.checked;
    overduePeriodField.style.display = on ? 'flex' : 'none';
    if (on) {
      chkIncludeFixed.checked = false;
      chkIncludeFixed.disabled = true;
    } else {
      chkIncludeFixed.disabled = false;
    }
  });
  if (initOverdueOnce) {
    chkIncludeFixed.checked = false;
    chkIncludeFixed.disabled = true;
  }
  const selAcc = h(
    'select',
    { class: 'select' },
    ...subAccounts.map((a) => h('option', { value: a.id, selected: (editingObl?.account_id || defaultAcc) === a.id }, a.name))
  );
  const selStatus = h(
    'select',
    { class: 'select' },
    h('option', { value: 'pending', selected: (editingObl?.status || 'pending') !== 'paid' }, trText('Pendiente', 'Pending')),
    h('option', { value: 'paid', selected: editingObl?.status === 'paid' }, trText('Pagado', 'Paid'))
  );
  const inNotes = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '240',
    value: editingObl?.notes || '',
    placeholder: trText('Ej. Nro de cliente / Débito automático / CBU', 'e.g. Account # / Autopay / Reference'),
  });

  const initHasInst = Boolean(editingObl && safeInt(editingObl.total_installments, 0) > 0);
  const chkHasInstallments = h('input', {
    type: 'checkbox',
    checked: initHasInst,
    'data-obl-has-inst-toggle': '1',
  });
  const curInstField = h(
    'label',
    { class: 'inspector-field', style: { display: initHasInst ? 'flex' : 'none' } },
    h('span', { class: 'inspector-label' }, trText('Cuota actual', 'Current inst.')),
    inCurInst
  );
  const totInstField = h(
    'label',
    { class: 'inspector-field', style: { display: initHasInst ? 'flex' : 'none' } },
    h('span', { class: 'inspector-label' }, trText('Total de cuotas', 'Total inst.')),
    inTotInst
  );
  chkHasInstallments.addEventListener('change', () => {
    const on = chkHasInstallments.checked;
    curInstField.style.display = on ? 'flex' : 'none';
    totInstField.style.display = on ? 'flex' : 'none';
    if (!on) {
      inCurInst.value = '';
      inTotInst.value = '';
    }
  });
  const dueDayField = h(
    'label',
    { class: 'inspector-field', style: { display: initSchedVal === 'day_of_month' ? 'flex' : 'none' } },
    h(
      'span',
      { class: 'inspector-label', style: { display: 'inline-flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
      h('span', {}, trText('Día venc. mensual', 'Monthly due day')),
      buildDueDayHelpBtn(trText('este servicio o impuesto', 'this utility or tax'))
    ),
    inDueDay
  );
  const oblWeekdayField = h(
    'div',
    { class: 'inspector-field', style: { display: initSchedVal === 'nth_weekday' ? 'flex' : 'none' } },
    h('span', { class: 'inspector-label' }, trText('Día literal (Lun–Dom)', 'Literal weekday (Mon–Sun)')),
    h('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' } }, selOblWeekOrd, selOblWeekday)
  );
  selDueSched.addEventListener('change', () => {
    dueDayField.style.display = selDueSched.value === 'day_of_month' ? 'flex' : 'none';
    oblWeekdayField.style.display = selDueSched.value === 'nth_weekday' ? 'flex' : 'none';
  });

  // Servicio compartido (tipo Vaquita / split-bill entre varias personas)
  const initIsShared = Boolean(editingObl?.is_shared);
  const chkIsShared = h('input', {
    type: 'checkbox',
    checked: initIsShared,
    'data-obl-shared-chk': '1',
  });
  const inSharedPeople = h('input', {
    type: 'number',
    class: 'input',
    min: '2',
    max: '50',
    value: String(Math.max(2, safeInt(editingObl?.shared_people, 2))),
    'data-obl-shared-people': '1',
  });
  let sharedModeState = editingObl?.shared_payer_mode === 'i_pay_collect_others' ? 'i_pay_collect_others' : 'split_only_mine';
  const btnShareOnlyMine = h(
    'button',
    {
      type: 'button',
      class: `ob-shared-mode-btn${sharedModeState === 'split_only_mine' ? ' is-active' : ''}`,
      'data-obl-shared-mode-opt': 'split_only_mine',
      'aria-pressed': sharedModeState === 'split_only_mine' ? 'true' : 'false',
    },
    trText('Pago solo mi parte (1/N)', 'Only my share (1/N)')
  );
  const btnShareCollect = h(
    'button',
    {
      type: 'button',
      class: `ob-shared-mode-btn${sharedModeState === 'i_pay_collect_others' ? ' is-active' : ''}`,
      'data-obl-shared-mode-opt': 'i_pay_collect_others',
      'aria-pressed': sharedModeState === 'i_pay_collect_others' ? 'true' : 'false',
    },
    trText('Yo pago el total y me transfieren', 'I pay total & collect shares')
  );
  const selSharedMode = h(
    'div',
    { class: 'ob-shared-mode-seg', role: 'group', 'data-obl-shared-mode': '1', 'data-value': sharedModeState },
    btnShareOnlyMine,
    btnShareCollect
  );
  const setSharedMode = (nextMode) => {
    sharedModeState = nextMode === 'i_pay_collect_others' ? 'i_pay_collect_others' : 'split_only_mine';
    selSharedMode.setAttribute('data-value', sharedModeState);
    btnShareOnlyMine.classList.toggle('is-active', sharedModeState === 'split_only_mine');
    btnShareOnlyMine.setAttribute('aria-pressed', sharedModeState === 'split_only_mine' ? 'true' : 'false');
    btnShareCollect.classList.toggle('is-active', sharedModeState === 'i_pay_collect_others');
    btnShareCollect.setAttribute('aria-pressed', sharedModeState === 'i_pay_collect_others' ? 'true' : 'false');
    updateSharedPreview();
  };
  btnShareOnlyMine.addEventListener('click', () => setSharedMode('split_only_mine'));
  btnShareCollect.addEventListener('click', () => setSharedMode('i_pay_collect_others'));
  const initPartNames = Array.isArray(editingObl?.shared_participants)
    ? editingObl.shared_participants.map((p) => p?.name).filter(Boolean).join(', ')
    : '';
  const inSharedNames = h('input', {
    type: 'text',
    class: 'input',
    value: initPartNames,
    placeholder: trText('Opcional: Nico, Sofi, Lucas…', 'Optional: Alex, Sam, Pat…'),
    'data-obl-shared-names': '1',
  });
  const sharedPreviewPill = h('span', { class: 'ob-shared-summary-pill mono', 'data-obl-shared-preview': '1' }, '');
  function updateSharedPreview() {
    const people = Math.max(2, Math.min(50, safeInt(inSharedPeople.value, 2)));
    const amt = parseCalculatorToCents(inAmount.input.value, { allowZero: true }) || 0;
    const each = Math.round(amt / people);
    const collect = Math.max(0, amt - each);
    sharedPreviewPill.textContent =
      sharedModeState === 'i_pay_collect_others'
        ? trText(
            `Pagás ${formatMoney(amt)} · Te transfieren ${formatMoney(collect)} (${formatMoney(each)} c/u)`,
            `You pay ${formatMoney(amt)} · Collect ${formatMoney(collect)} (${formatMoney(each)} ea)`
          )
        : trText(
            `Dividido entre ${people} · Tu parte: ${formatMoney(each)}`,
            `Split among ${people} · Your share: ${formatMoney(each)}`
          );
  }
  const sharedPanel = h(
    'div',
    {
      class: 'ob-shared-panel',
      'data-obl-shared-panel': '1',
      style: { gridColumn: '1 / -1', display: initIsShared ? 'flex' : 'none' },
    },
    h(
      'div',
      { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' } },
      h('strong', { style: { fontSize: '12.5px', color: 'var(--text-primary)' } }, trText('Reparto compartido (tipo Vaquita)', 'Shared split configuration')),
      sharedPreviewPill
    ),
    h(
      'div',
      { class: 'fin-form-grid' },
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Personas que dividen', 'People splitting')), inSharedPeople),
      h('div', { class: 'inspector-field', style: { gridColumn: 'span 2' } }, h('span', { class: 'inspector-label' }, trText('¿Cómo se imputa en tu cuenta?', 'How to log in your account')), selSharedMode),
      h('label', { class: 'inspector-field', style: { gridColumn: '1 / -1' } }, h('span', { class: 'inspector-label' }, trText('Participantes (separados por coma, opc.)', 'Participants (comma-separated, opt.)')), inSharedNames)
    )
  );
  inSharedPeople.addEventListener('input', updateSharedPreview);
  inAmount.input.addEventListener('input', updateSharedPreview);
  chkIsShared.addEventListener('change', () => {
    sharedPanel.style.display = chkIsShared.checked ? 'flex' : 'none';
    updateSharedPreview();
  });
  updateSharedPreview();

  const formCard = h(
    'section',
    { class: 'visual-section-card' },
    h(
      'div',
      { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' } },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '10px', minWidth: '0', flex: '1' } },
        formCatIconBadge,
        h(
          'div',
          { style: { minWidth: '0' } },
          h(
            'h2',
            { style: { fontSize: '15px', fontWeight: '700', color: 'var(--text-primary)', display: 'inline-flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' } },
            editingObl ? trText(`Editar boleta: ${editingObl.name}`, `Edit bill: ${editingObl.name}`) : trText('Nueva obligación, servicio o impuesto', 'New bill, utility, or tax'),
            buildHelpQBtn({
              title: trText('Control de Impuestos y Servicios', 'Taxes & Utilities Tracking'),
              explanation: trText(
                'Cargá tus servicios mensuales, alquileres, seguros o impuestos con su día de vencimiento y monto anterior. El sistema detecta aumentos porcentuales y alerta vencimientos próximos (≤ 5 días) o atrasados.',
                'Add your monthly utilities, rent, insurance, or taxes with due day and previous bill amount. The system detects percentage hikes and alerts upcoming (≤ 5 days) or overdue bills.'
              ),
              formula: trText(
                'Variación % = ((Boleta actual − Mes anterior) ÷ Mes anterior) × 100',
                'Change % = ((Current bill − Previous month) ÷ Previous month) × 100'
              ),
            })
          ),
          h('div', { class: 'sub-hint' }, trText('Al actualizar el monto en un mes nuevo, guardamos el importe anterior automáticamente para calcular la variación.', 'When updating the amount in a new month, we automatically save the prior amount to compute price changes.'))
        )
      ),
      editingObl
        ? h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost btn-sm',
              onClick: () => {
                _editingObligationId = null;
                scheduleTreasuryRender(container, tabParams);
              },
            },
            trText('Cancelar edición', 'Cancel edit')
          )
        : null
    ),
    h(
      'div',
      { class: 'fin-modern-form' },
      formCatChipsRow,
      (() => {
        const oblAdvBadge = h('span', { class: 'apex-advanced-badge is-zero' }, trText('Opcional', 'Optional'));
        const updateOblAdvCount = () => {
          let cnt = 0;
          if (chkHasInstallments.checked) cnt += 1;
          if (chkApplyTaxes.checked) cnt += 1;
          if (chkOverdueOnce.checked) cnt += 1;
          if (chkIsShared.checked) cnt += 1;
          if (oblFxStrip.getFxMeta()?.fx_usd_cents > 0) cnt += 1;
          if ((selDueSched.value || 'day_of_month') !== 'day_of_month') cnt += 1;
          if ((selWeekendAdjust.value || 'none') !== 'none') cnt += 1;
          if (inDueDate.value.trim()) cnt += 1;
          if (inNotes.value.trim()) cnt += 1;
          oblAdvBadge.textContent = cnt > 0 ? trText(`${cnt} activa${cnt === 1 ? '' : 's'}`, `${cnt} active`) : trText('Opcional', 'Optional');
          oblAdvBadge.classList.toggle('is-zero', cnt === 0);
        };
        [chkHasInstallments, chkApplyTaxes, chkIncludeFixed, chkOverdueOnce, chkIsShared, selDueSched, selWeekendAdjust].forEach((el) =>
          el.addEventListener('change', updateOblAdvCount)
        );
        [inDueDate, inNotes].forEach((el) => el.addEventListener('input', updateOblAdvCount));
        oblFxStrip.container.addEventListener('change', updateOblAdvCount);
        oblFxStrip.container.addEventListener('input', updateOblAdvCount);
        updateOblAdvCount();

        const sharedPlatforms = getSharedPlatforms(store.commandState);
        const curPlatName = String(editingObl?.linked_platform || '').trim();
        const curPlatId = String(editingObl?.platform_id || (curPlatName ? slugifyPlatformId(curPlatName) : '')).trim();
        const matchedShared = sharedPlatforms.find(
          (p) => p.id === curPlatId || p.name.toLowerCase() === curPlatName.toLowerCase()
        );
        const initSelectVal = matchedShared ? matchedShared.id : curPlatName ? '__other__' : '';

        const selLinkedPlatform = h(
          'select',
          {
            class: 'select',
            'data-obl-linked-platform-select': '1',
          },
          h('option', { value: '', selected: initSelectVal === '' }, trText('Sin vincular', 'Not linked')),
          ...sharedPlatforms.map((p) =>
            h('option', { value: p.id, selected: initSelectVal === p.id }, p.name)
          ),
          h('option', { value: '__other__', selected: initSelectVal === '__other__' }, trText('Otra (crear nueva)…', 'Other (create new)…'))
        );

        const inCustomPlatform = h('input', {
          type: 'text',
          class: 'input',
          value: initSelectVal === '__other__' ? curPlatName : '',
          placeholder: trText('Nombre de la nueva plataforma (ej. Cinenube)', 'New platform name (e.g. Cinenube)'),
          'data-obl-linked-platform': '1',
          style: { display: initSelectVal === '__other__' ? 'block' : 'none', marginTop: '6px' },
        });

        const resolveSelectedPlatformMeta = () => {
          const v = String(selLinkedPlatform.value || '').trim();
          if (!v) return { platform_id: null, linked_platform: null };
          if (v === '__other__') {
            const custom = String(inCustomPlatform.value || '').trim();
            if (!custom) return { platform_id: null, linked_platform: null };
            return { platform_id: slugifyPlatformId(custom), linked_platform: custom };
          }
          const found = sharedPlatforms.find((p) => p.id === v);
          return found
            ? { platform_id: found.id, linked_platform: found.name }
            : { platform_id: v, linked_platform: v };
        };

        selLinkedPlatform.addEventListener('change', () => {
          const isOther = selLinkedPlatform.value === '__other__';
          inCustomPlatform.style.display = isOther ? 'block' : 'none';
          if (isOther) inCustomPlatform.focus();
          updateOblAdvCount();
        });
        inCustomPlatform.addEventListener('input', updateOblAdvCount);
        window.__apexOblLinkedPlatformInput = {
          get value() {
            return resolveSelectedPlatformMeta().linked_platform || '';
          },
          getMeta: resolveSelectedPlatformMeta,
        };
        inName.addEventListener('blur', () => {
          if (!selLinkedPlatform.value) {
            const autoP = detectPlatformFromServiceName(inName.value, store.commandState?.media_tracker?.platforms);
            if (autoP) {
              const found = sharedPlatforms.find((p) => p.name.toLowerCase() === autoP.toLowerCase());
              if (found) {
                selLinkedPlatform.value = found.id;
              } else {
                selLinkedPlatform.value = '__other__';
                inCustomPlatform.style.display = 'block';
                inCustomPlatform.value = autoP;
              }
              updateOblAdvCount();
            }
          }
        });
        const platDatalist = inCustomPlatform;
        const inLinkedPlatform = selLinkedPlatform;

        const inGraceDays = h('input', {
          type: 'number',
          class: 'input mono',
          min: '0',
          max: '30',
          step: '1',
          value: String(
            editingObl && editingObl.grace_days !== undefined && editingObl.grace_days !== null
              ? Math.max(0, Math.min(30, safeInt(editingObl.grace_days, 3)))
              : 3
          ),
          placeholder: '3',
          'data-obl-grace-days': '1',
          title: trText(
            'Días de tolerancia tras el vencimiento antes de marcarlo como vencido (0 = sin gracia)',
            'Grace days after due date before marking overdue (0 = no grace)'
          ),
        });

        const oblAdvAccordion = h(
          'details',
          { class: 'apex-advanced-accordion', 'data-obl-advanced-accordion': '1' },
          h(
            'summary',
            null,
            h('span', { class: 'apex-advanced-summary-left' }, h('span', { class: 'apex-advanced-chev' }, '▸'), trText('Opciones avanzadas', 'Advanced options')),
            oblAdvBadge
          ),
          h(
            'div',
            { class: 'apex-advanced-body' },
            h(
              'div',
              { style: { display: 'flex', gap: '12px 16px', flexWrap: 'wrap', alignItems: 'center' } },
              h(
                'label',
                { class: 'sub-hint', style: { display: 'inline-flex', alignItems: 'center', gap: '7px', cursor: 'pointer', color: 'var(--text-primary)' } },
                chkHasInstallments,
                h('span', null, trText('Cuotas fijas (ej. 10 cuotas / moratoria)', 'Fixed installments'))
              ),
              h(
                'label',
                { class: 'sub-hint', style: { display: 'inline-flex', alignItems: 'center', gap: '7px', cursor: 'pointer', color: 'var(--text-primary)' } },
                chkApplyTaxes,
                h('span', null, trText('Aplicar impuestos (IVA / PAÍS / IIBB)', 'Apply taxes (VAT / local)'))
              ),
              h(
                'label',
                { class: 'sub-hint', style: { display: 'inline-flex', alignItems: 'center', gap: '7px', cursor: 'pointer', color: 'var(--text-primary)' } },
                chkIncludeFixed,
                h('span', null, trText('Incluir como Gasto Fijo mensual y Calendario', 'Include as Monthly Fixed Expense & Calendar'))
              ),
              h(
                'label',
                { class: 'sub-hint', style: { display: 'inline-flex', alignItems: 'center', gap: '7px', cursor: 'pointer', color: INK_AMBER } },
                chkOverdueOnce,
                h('span', null, trText('Boleta adeudada de mes anterior (pago único)', 'Overdue bill from prior month (one-time)'))
              ),
              h(
                'label',
                { class: 'sub-hint', style: { display: 'inline-flex', alignItems: 'center', gap: '7px', cursor: 'pointer', color: 'var(--vnext-accent, #A78BFA)' } },
                chkIsShared,
                h('span', null, trText('Servicio compartido (Vaquita / dividir gasto)', 'Shared bill (split expense)'))
              )
            ),
            h('div', { class: 'apex-form-grid-2' }, overduePeriodField, curInstField, totInstField),
            taxPanel,
            sharedPanel,
            oblFxStrip.container,
            h(
              'div',
              { class: 'apex-form-grid-2' },
              h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Regla de vencimiento', 'Due schedule')), selDueSched),
              h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Ajuste fin de semana / feriado', 'Weekend / holiday shift')), selWeekendAdjust),
              h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Fecha exacta (opc.)', 'Exact date (opt.)')), inDueDate),
              h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Período de gracia (días)', 'Grace period (days)')), inGraceDays),
              h('label', { class: 'inspector-field span-2' }, h('span', { class: 'inspector-label' }, trText('Plataforma Entretenimiento (costo/uso)', 'Entertainment Platform (cost/use)')), inLinkedPlatform, platDatalist),
              h('label', { class: 'inspector-field span-2' }, h('span', { class: 'inspector-label' }, trText('Notas / Referencia', 'Notes / Reference')), inNotes)
            )
          )
        );

        window.__apexOblGraceDaysInput = inGraceDays;

        return h(
          'div',
          { class: 'apex-form-grid-2 fin-form-grid' },
          h('label', { class: 'inspector-field span-2' }, h('span', { class: 'inspector-label' }, trText('Servicio / Impuesto', 'Bill / Tax name')), inName),
          h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Rubro', 'Category')), selCat),
          h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Cuenta de pago', 'Payment account')), selAcc),
          eduSubtypeField,
          h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Boleta actual ($)', 'Current bill ($)')), inAmount.input, inAmount.preview),
          h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Mes anterior ($)', 'Previous month ($)')), inPrevAmount.input, inPrevAmount.preview),
          dueDayField,
          oblWeekdayField,
          h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Estado actual', 'Current status')), selStatus),
          oblAdvAccordion
        );
      })(),
      h(
        'div',
        { class: 'fin-form-footer' },
        h('span', { class: 'sub-hint' }, trText('Tip: si dejás "Mes anterior" vacío al actualizar una boleta existente, se usa el último monto guardado.', 'Tip: if you leave "Previous month" blank when updating a bill, the last saved amount is kept as baseline.')),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-primary btn-sm',
            onClick: async () => {
              const name = inName.value.trim();
              const amtCents = parseCalculatorToCents(inAmount.input.value, { allowZero: true });
              if (!name || amtCents === null || amtCents < 0) {
                showToast(trText('Ingresá nombre y un monto válido.', 'Enter a valid name and amount.'), 'error');
                return;
              }
              const prevParsed = inPrevAmount.input.value.trim()
                ? parseCalculatorToCents(inPrevAmount.input.value, { allowZero: true })
                : undefined;
              const applyTaxes = Boolean(chkApplyTaxes.checked);
              const taxLines = applyTaxes ? collectActiveTaxLines() : [];
              const taxPct = applyTaxes
                ? Number(taxLines.reduce((s, tl) => s + safeNum(tl.rate_pct, 0), 0).toFixed(2))
                : 0;
              const baseCentsParsed = applyTaxes
                ? (parseCalculatorToCents(inBaseAmt.input.value, { allowZero: true }) ?? amtCents)
                : amtCents;
              const fxMeta = oblFxStrip.getFxMeta();
              const schedVal = selDueSched.value || 'day_of_month';
              const dueSchedType = schedVal.startsWith('nth_biz:')
                ? 'nth_business_day'
                : schedVal.startsWith('before_eom:')
                  ? 'business_days_before_eom'
                  : schedVal;
              const bizDayOrd = schedVal.startsWith('nth_biz:')
                ? Math.max(1, Math.min(22, safeInt(schedVal.split(':')[1], 1)))
                : schedVal.startsWith('before_eom:')
                  ? Math.max(1, Math.min(15, safeInt(schedVal.split(':')[1], 1)))
                  : null;
              const isOverdueOnceVal = Boolean(chkOverdueOnce.checked);
              const overduePeriodVal = isOverdueOnceVal ? String(inOverduePeriodYm.value || '').trim() : null;
              if (isOverdueOnceVal && (!/^\d{4}-\d{2}$/.test(overduePeriodVal || '') || overduePeriodVal >= currentYm)) {
                showToast(trText(`Elegí un período atrasado anterior a ${currentYm}.`, `Pick an overdue period strictly before ${currentYm}.`), 'error');
                return;
              }
              const totInstNum = safeInt(inTotInst.value, 0);
              const curInstNum = safeInt(inCurInst.value, 0);
              const isSharedVal = Boolean(chkIsShared.checked);
              const sharedPeopleVal = isSharedVal ? Math.max(2, Math.min(50, safeInt(inSharedPeople.value, 2))) : 1;
              const sharedModeVal = sharedModeState === 'i_pay_collect_others' ? 'i_pay_collect_others' : 'split_only_mine';
              const prevPaidByName = new Map(
                (Array.isArray(editingObl?.shared_participants) ? editingObl.shared_participants : []).map((p) => [String(p?.name || '').trim().toLowerCase(), Boolean(p?.paid)])
              );
              const sharedParticipantsVal = isSharedVal
                ? String(inSharedNames.value || '')
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean)
                    .slice(0, 30)
                    .map((pName) => ({ name: pName, paid: prevPaidByName.get(pName.toLowerCase()) || false }))
                : [];
              const payload = {
                id: editingObl?.id || undefined,
                name,
                category: selCat.value,
                ...(selCat.value === 'educacion' ? { education_subtype: selEduSubtype.value } : { education_subtype: null }),
                ...(totInstNum > 0 ? { total_installments: totInstNum, current_installment: Math.min(totInstNum, Math.max(0, curInstNum)) } : { total_installments: null, current_installment: null }),
                due_schedule_type: dueSchedType,
                due_rule: dueSchedType,
                ...(dueSchedType === 'nth_weekday'
                  ? {
                      weekday: Math.max(0, Math.min(6, safeInt(selOblWeekday.value, 0))),
                      week_ordinal: [1, 2, 3, 4, -1].includes(safeInt(selOblWeekOrd.value, 1)) ? safeInt(selOblWeekOrd.value, 1) : 1,
                    }
                  : {}),
                ...(bizDayOrd ? { business_day_ordinal: bizDayOrd, due_business_ordinal: bizDayOrd } : {}),
                weekend_adjust: selWeekendAdjust.value || 'none',
                is_overdue_once: isOverdueOnceVal,
                ...(isOverdueOnceVal ? { overdue_period_ym: overduePeriodVal } : {}),
                amount_cents: amtCents,
                base_amount_cents: baseCentsParsed,
                apply_taxes: applyTaxes,
                tax_pct: taxPct,
                tax_lines: taxLines,
                include_in_fixed: isOverdueOnceVal ? false : Boolean(chkIncludeFixed.checked),
                terminated_after_ym: editingObl?.terminated_after_ym || '',
                is_shared: isSharedVal,
                ...(isSharedVal ? { shared_people: sharedPeopleVal, shared_payer_mode: sharedModeVal, shared_participants: sharedParticipantsVal } : {}),
                due_day: Math.max(1, Math.min(31, safeInt(inDueDay.value, 10))),
                due_date: /^\d{4}-\d{2}-\d{2}$/.test(inDueDate.value) ? inDueDate.value : '',
                grace_days: Math.max(0, Math.min(30, safeInt(window.__apexOblGraceDaysInput?.value, 3))),
                account_id: selAcc.value,
                status: selStatus.value,
                paid_ym: selStatus.value === 'paid' ? currentYm : '',
                notes: inNotes.value.trim(),
                linked_platform:
                  (typeof window.__apexOblLinkedPlatformInput?.getMeta === 'function'
                    ? window.__apexOblLinkedPlatformInput.getMeta().linked_platform
                    : String(window.__apexOblLinkedPlatformInput?.value || '').trim()) || null,
                platform_id:
                  (typeof window.__apexOblLinkedPlatformInput?.getMeta === 'function'
                    ? window.__apexOblLinkedPlatformInput.getMeta().platform_id
                    : null) || null,
                ...fxMeta,
              };
              if (prevParsed !== undefined && prevParsed !== null) {
                payload.prev_amount_cents = prevParsed;
              }
              try {
                await dispatchAction('treasury.obligation.save', payload);
                _editingObligationId = null;
                showToast(editingObl ? trText('Obligación actualizada.', 'Bill updated.') : trText('Obligación agregada.', 'Bill added.'), 'success');
              } catch (err) {
                showToast(err.message, 'error');
              }
            },
          },
          financeIconSvg(editingObl ? 'check' : 'plus', 13),
          editingObl ? trText('Guardar cambios', 'Save changes') : trText('Agregar boleta', 'Add bill')
        )
      )
    )
  );

  // Grilla simétrica de boletas (diferenciando Pendientes del mes vs. Adeudadas de meses anteriores)
  const overdueOnceRows = enriched.filter((r) => !r.due.isPaid && Boolean(r.item.is_overdue_once));
  const currentPendingRows = enriched.filter((r) => !r.due.isPaid && !r.item.is_overdue_once);
  const visibleRows = (_obligationsFilter === 'terminated' ? terminatedRows : enriched).filter((r) => {
    if (_obligationsFilter === 'pending' && (r.due.isPaid || r.item.is_overdue_once)) return false;
    if (_obligationsFilter === 'overdue_once' && (r.due.isPaid || !r.item.is_overdue_once)) return false;
    if (_obligationsFilter === 'paid' && !r.due.isPaid) return false;
    if (_obligationsCatFilter !== 'all' && r.catMeta.id !== _obligationsCatFilter) return false;
    return true;
  });

  const usedCatIds = new Set(enrichedAll.map((r) => r.catMeta.id));
  const filterCatList = OBLIGATION_CATS.filter((c) => usedCatIds.has(c.id) || _obligationsCatFilter === c.id);

  const filterBar = h(
    'div',
    { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
    h(
      'div',
      { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' } },
      h(
        'div',
        { class: 'obl-filter-pills' },
        ...[
          { id: 'all', label: trText(`Todas (${enriched.length})`, `All (${enriched.length})`), icon: 'layers', color: '#38BDF8' },
          { id: 'pending', label: trText(`Pendientes (${currentPendingRows.length})`, `Pending (${currentPendingRows.length})`), icon: 'clock', color: '#FBBF24' },
          { id: 'overdue_once', label: trText(`Adeudadas (${overdueOnceRows.length})`, `Overdue (${overdueOnceRows.length})`), icon: 'alert-triangle', color: '#FB7185' },
          { id: 'paid', label: trText(`Pagadas (${paidRows.length})`, `Paid (${paidRows.length})`), icon: 'check-circle', color: '#34D399' },
          { id: 'terminated', label: trText(`Finalizados (${terminatedRows.length})`, `Ended (${terminatedRows.length})`), icon: 'shield', color: '#94A3B8' },
        ].map((f) =>
          h(
            'button',
            {
              type: 'button',
              class: `fin-subtab-btn${_obligationsFilter === f.id ? ' active' : ''}`,
              'data-obl-filter': f.id,
              onClick: () => {
                _obligationsFilter = f.id;
                renderTreasuryModule(container, tabParams);
              },
            },
            h('span', { style: { color: f.color, display: 'inline-flex', alignItems: 'center' } }, financeIconSvg(f.icon, 13)),
            f.label
          )
        )
      ),
      h('span', { class: 'sub-hint' }, `${trText('Período vigente', 'Current period')}: ${currentYm}`)
    ),
    filterCatList.length > 0
      ? h(
          'div',
          { class: 'obl-filter-pills' },
          h(
            'button',
            {
              type: 'button',
              class: `fin-subtab-btn${_obligationsCatFilter === 'all' ? ' active' : ''}`,
              style: { padding: '4px 10px', fontSize: '11.5px' },
              onClick: () => {
                _obligationsCatFilter = 'all';
                renderTreasuryModule(container, tabParams);
              },
            },
            h('span', { style: { color: '#94A3B8', display: 'inline-flex', alignItems: 'center' } }, financeIconSvg('grid', 12)),
            trText('Todos los rubros', 'All categories')
          ),
          ...filterCatList.map((cm) => {
            const count = enriched.filter((r) => r.catMeta.id === cm.id).length;
            return h(
              'button',
              {
                type: 'button',
                class: `fin-subtab-btn${_obligationsCatFilter === cm.id ? ' active' : ''}`,
                style: { padding: '4px 10px', fontSize: '11.5px' },
                onClick: () => {
                  _obligationsCatFilter = cm.id;
                  renderTreasuryModule(container, tabParams);
                },
              },
              h('span', { style: { color: cm.color, display: 'inline-flex', alignItems: 'center' } }, financeIconSvg(cm.icon, 13)),
              `${getObligationCatLabel(cm)} (${count})`
            );
          })
        )
      : null
  );

  const cardsGrid =
    visibleRows.length > 0
      ? h(
          'div',
          { class: 'fin-obligations-grid' },
          ...visibleRows.map(({ item, due, curC, prevC, diffC, pctVar, catMeta, isTerminated, willTerminateNext }) => {
            const dueBadgeText = isTerminated
              ? trText('Finalizado', 'Ended')
              : due.isPaid
                ? item.is_overdue_once
                  ? trText(`Adeudada saldada (${item.overdue_period_ym || ''})`, `Overdue settled (${item.overdue_period_ym || ''})`)
                  : trText('Pagado este mes', 'Paid this month')
                : item.is_overdue_once
                  ? trText(`Adeudada · Pago único (${item.overdue_period_ym || 'mes ant.'})`, `Overdue · One-time (${item.overdue_period_ym || 'prior mo'})`)
                  : due.state === 'grace'
                    ? due.graceLeft === 0
                      ? trText(`Último día de gracia (${due.dueDateStr.slice(5)})`, `Last grace day (${due.dueDateStr.slice(5)})`)
                      : trText(`En gracia · queda${due.graceLeft === 1 ? '' : 'n'} ${due.graceLeft}d (${due.dueDateStr.slice(5)})`, `Grace · ${due.graceLeft}d left (${due.dueDateStr.slice(5)})`)
                    : due.state === 'overdue'
                      ? trText(`Vencido hace ${Math.abs(due.daysDiff)}d (${due.dueDateStr.slice(5)})`, `Overdue ${Math.abs(due.daysDiff)}d (${due.dueDateStr.slice(5)})`)
                      : due.daysDiff === 0
                        ? trText('Vence hoy', 'Due today')
                        : due.daysDiff <= 5
                          ? trText(`Vence en ${due.daysDiff}d (${due.dueDateStr.slice(5)})`, `Due in ${due.daysDiff}d (${due.dueDateStr.slice(5)})`)
                          : trText(`Vence ${due.dueDateStr.slice(5)}`, `Due ${due.dueDateStr.slice(5)}`);
            const dueCls = due.isPaid
              ? 'is-paid'
              : (due.state === 'overdue' || due.state === 'overdue_once')
                ? 'is-overdue'
                : (due.state === 'grace' || due.state === 'soon')
                  ? 'is-soon'
                  : '';
            const cardCls = `obl-card${due.isPaid ? ' is-paid' : (due.state === 'overdue' || due.state === 'overdue_once') ? ' is-overdue' : (due.state === 'grace' || due.state === 'soon') ? ' is-due-soon' : ''}`;
            const deltaCls = pctVar === null ? 'is-flat' : diffC > 0 ? 'is-up' : diffC < 0 ? 'is-down' : 'is-flat';
            const deltaLabel =
              pctVar === null
                ? trText('Primer registro', 'First record')
                : diffC === 0
                  ? trText('= Sin variación vs anterior', '= No change vs previous')
                  : `${diffC > 0 ? '▲ +' : '▼ '}${pctVar.toFixed(1)}% (${diffC > 0 ? '+' : '-'}${formatMoney(Math.abs(diffC))})`;

            const hist = Array.isArray(item.history) ? item.history.slice(-4) : [];

            return h(
              'article',
              { class: cardCls },
              h(
                'div',
                { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
                h(
                  'div',
                  { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' } },
                  h(
                    'div',
                    { style: { display: 'flex', alignItems: 'center', gap: '10px', minWidth: '0', flex: '1' } },
                    h(
                      'span',
                      {
                        class: 'obl-cat-icon',
                        style: {
                          width: '32px',
                          height: '32px',
                          borderRadius: '9px',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          background: `${catMeta.color}22`,
                          color: catMeta.color,
                          border: `1px solid ${catMeta.color}44`,
                          flexShrink: '0',
                        },
                      },
                      financeIconSvg(catMeta.icon, 16)
                    ),
                    h(
                      'div',
                      { style: { minWidth: '0', flex: '1' } },
                      h('div', { style: { fontSize: '14px', fontWeight: '700', color: 'var(--text-primary)', overflowWrap: 'anywhere' } }, item.name),
                      h('div', { class: 'sub-hint', style: { fontSize: '11px', overflowWrap: 'anywhere' } }, `${getObligationCatLabel(catMeta)} · ${item.account_id || trText('Banco', 'Bank')}`)
                    )
                  ),
                  h('span', { class: `obl-due-pill ${dueCls}`, style: { flexShrink: '0' } }, dueBadgeText)
                ),
                h(
                  'div',
                  { style: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' } },
                  h('strong', { class: 'mono', style: { fontSize: '21px', fontWeight: '800', color: 'var(--text-primary)' } }, formatMoney(curC)),
                  h('span', { class: `obl-delta-pill ${deltaCls}` }, deltaLabel)
                ),
                h(
                  'div',
                  { style: { display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' } },
                  item.category === 'educacion' && item.education_subtype
                    ? h('span', { class: 'tag', style: { fontSize: '10.5px', color: '#C084FC' } }, getEducationSubtypeLabel(item.education_subtype))
                    : null,
                  safeInt(item.total_installments, 0) > 0
                    ? h(
                        'span',
                        { class: 'tag amber mono', style: { fontSize: '10.5px' }, 'data-obl-inst-badge': item.id },
                        `${trText('Cuota', 'Inst.')} ${safeInt(item.current_installment, 0)}/${safeInt(item.total_installments, 0)} · ${trText('Faltan', 'Left')} ${Math.max(0, safeInt(item.total_installments, 0) - safeInt(item.current_installment, 0))}`
                      )
                    : null,
                  item.apply_taxes && safeNum(item.tax_pct, 0) > 0
                    ? h('span', { class: 'tag blue mono', style: { fontSize: '10.5px' } }, `${trText('Base', 'Base')} ${formatMoney(item.base_amount_cents ?? curC)} + ${item.tax_pct}% ${trText('imp.', 'tax')}`)
                    : null,
                  formatFxPaymentBadge(item)
                    ? h('span', { class: 'tag green mono', style: { fontSize: '10.5px' } }, formatFxPaymentBadge(item))
                    : null,
                  (() => {
                    const matchedPlat =
                      String(item.linked_platform || '').trim() ||
                      detectPlatformFromServiceName(item.name, store.commandState?.media_tracker?.platforms);
                    if (!matchedPlat) return null;
                    const platId = item.platform_id || slugifyPlatformId(matchedPlat);
                    const counts = countMediaTitlesForPlatform(store.commandState, matchedPlat, platId);
                    const usage = computePlatformConsumptionStats(store.commandState, {
                      platformId: platId,
                      platformName: matchedPlat,
                      monthlyCents: curC,
                      days: 30,
                    });
                    const usageText =
                      usage.unitsLast30d > 0
                        ? `▶ ${matchedPlat} · ${usage.unitsLast30d} ${trText(usage.unitsLast30d === 1 ? 'uso' : 'usos', usage.unitsLast30d === 1 ? 'use' : 'uses')} (30d)`
                        : counts.total > 0
                          ? `▶ ${matchedPlat} · ${counts.total} ${trText(counts.total === 1 ? 'obra' : 'obras', counts.total === 1 ? 'title' : 'titles')}`
                          : `▶ ${matchedPlat} · ${trText('Entretenimiento', 'Entertainment')}`;
                    const showInactivityAlert =
                      usage.unitsLast30d === 0 &&
                      (usage.daysSinceLastUse === null || usage.daysSinceLastUse >= 30);
                    return h(
                      'span',
                      { style: { display: 'inline-flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
                      h(
                        'button',
                        {
                          type: 'button',
                          class: 'tag tag-cyan',
                          style: {
                            fontSize: '10.5px',
                            cursor: 'pointer',
                            border: '1px solid rgba(56, 189, 248, 0.35)',
                            background: 'rgba(56, 189, 248, 0.12)',
                          },
                          'data-obl-ent-bridge': matchedPlat,
                          'data-obl-platform-id': platId,
                          title: trText(
                            `Abrir ${matchedPlat} en Entretenimiento (Alt+← vuelve)`,
                            `Open ${matchedPlat} in Entertainment (Alt+← returns)`
                          ),
                          onClick: (ev) => {
                            ev.stopPropagation();
                            window.__aegisNavigateToApp?.('entertainment', 'entertainment-media', { platform: matchedPlat });
                          },
                        },
                        usageText
                      ),
                      showInactivityAlert
                        ? h(
                            'span',
                            {
                              class: 'tag amber mono',
                              style: { fontSize: '10.5px' },
                              'data-obl-inactivity-alert': platId,
                              title: trText(
                                'Sin sesiones/episodios registrados en Entretenimiento durante los últimos 30+ días',
                                'No sessions/episodes logged in Entertainment over the last 30+ days'
                              ),
                            },
                            usage.daysSinceLastUse !== null
                              ? trText(`⚠ ${usage.daysSinceLastUse}d sin uso`, `⚠ ${usage.daysSinceLastUse}d unused`)
                              : trText('⚠ Sin uso en 30d', '⚠ Unused 30d+')
                          )
                        : null
                    );
                  })(),
                  item.is_shared && safeInt(item.shared_people, 1) >= 2
                    ? h(
                        'span',
                        { class: 'ob-shared-summary-pill mono', 'data-obl-shared-badge': item.id },
                        trText(
                          `Compartido ÷${safeInt(item.shared_people, 2)} · ${formatMoney(Math.round(curC / Math.max(2, safeInt(item.shared_people, 2))))} c/u`,
                          `Shared ÷${safeInt(item.shared_people, 2)} · ${formatMoney(Math.round(curC / Math.max(2, safeInt(item.shared_people, 2))))} ea`
                        )
                      )
                    : null,
                  item.is_shared && safeInt(item.shared_people, 1) >= 2
                    ? h(
                        'span',
                        { class: 'tag', style: { fontSize: '10.5px' } },
                        item.shared_payer_mode === 'i_pay_collect_others'
                          ? trText('Pagás total · te transfieren', 'You pay total · collect shares')
                          : trText('Descuenta solo tu parte', 'Logs only your share')
                      )
                    : null,
                  due.isPaid
                    ? h('span', { class: 'tag green', style: { fontSize: '10.5px' } }, trText('✓ Descontado del mes', '✓ Logged in month'))
                    : null,
                  !isTerminated && item.include_in_fixed !== false
                    ? h('span', { class: 'tag', style: { fontSize: '10.5px' } }, trText('En Gastos Fijos', 'In Fixed Expenses'))
                    : null,
                  willTerminateNext
                    ? h('span', { class: 'tag red', style: { fontSize: '10.5px' } }, trText(`Se corta tras ${item.terminated_after_ym}`, `Ends after ${item.terminated_after_ym}`))
                    : isTerminated
                      ? h('span', { class: 'tag muted', style: { fontSize: '10.5px' } }, trText(`Baja desde mes posterior a ${item.terminated_after_ym}`, `Ended after ${item.terminated_after_ym}`))
                      : null
                ),
                item.is_shared && Array.isArray(item.shared_participants) && item.shared_participants.length > 0
                  ? h(
                      'div',
                      { class: 'ob-shared-participants-row', 'data-obl-shared-members': item.id },
                      ...item.shared_participants.map((part, pIdx) =>
                        h(
                          'button',
                          {
                            type: 'button',
                            class: `ob-shared-member-pill${part.paid ? ' is-paid' : ''}`,
                            title: part.paid
                              ? trText('Ya transfirió su parte (clic para desmarcar)', 'Already paid share (click to undo)')
                              : trText('Pendiente de transferir (clic para marcar como pagado)', 'Pending transfer (click to mark paid)'),
                            onClick: async () => {
                              const nextParts = item.shared_participants.map((p, idx) =>
                                idx === pIdx ? { name: p.name, paid: !p.paid } : { name: p.name, paid: Boolean(p.paid) }
                              );
                              try {
                                await dispatchAction('treasury.obligation.save', {
                                  id: item.id,
                                  is_shared: true,
                                  shared_people: safeInt(item.shared_people, 2),
                                  shared_payer_mode: item.shared_payer_mode || 'split_only_mine',
                                  shared_participants: nextParts,
                                });
                              } catch (err) {
                                showToast(err.message, 'error');
                              }
                            },
                          },
                          `${part.paid ? '✓' : '○'} ${part.name}`
                        )
                      )
                    )
                  : null,
                prevC > 0
                  ? h('div', { class: 'sub-hint', style: { fontSize: '11.5px' } }, `${trText('Mes anterior', 'Previous month')}: ${formatMoney(prevC)}`)
                  : null,
                item.notes
                  ? h('div', { class: 'sub-hint', style: { fontSize: '11.5px', overflowWrap: 'anywhere' } }, item.notes)
                  : null,
                hist.length > 0
                  ? h(
                      'div',
                      { class: 'obl-history-strip' },
                      ...hist.map((pt) => h('span', { class: 'obl-history-chip mono' }, `${String(pt.ym || '').slice(2)}: ${formatCompactAxis(pt.amount_cents)}`))
                    )
                  : null
              ),
              h(
                'div',
                { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', paddingTop: '8px', borderTop: '1px solid var(--border-hairline)' } },
                h(
                  'button',
                  {
                    type: 'button',
                    class: due.isPaid ? 'btn btn-sm' : 'btn btn-primary btn-sm',
                    onClick: async () => {
                      const prevStatus = due.isPaid ? 'paid' : 'pending';
                      const nextStatus = due.isPaid ? 'pending' : 'paid';
                      try {
                        await dispatchAction('treasury.obligation.toggle', { id: item.id, status: nextStatus });
                        showToast(
                          due.isPaid
                            ? trText(`${item.name} marcado como pendiente.`, `${item.name} marked as pending.`)
                            : trText(`${item.name} marcado como pagado.`, `${item.name} marked as paid.`),
                          'success',
                          {
                            durationMs: 5000,
                            undoable: true,
                            undoLabel: trText('↺ Deshacer', '↺ Undo'),
                            onUndo: async () => {
                              await dispatchAction('treasury.obligation.toggle', { id: item.id, status: prevStatus }, { recordUndo: false });
                              return true;
                            },
                          }
                        );
                      } catch (err) {
                        showToast(err.message, 'error');
                      }
                    },
                  },
                  financeIconSvg(due.isPaid ? 'refresh' : 'check', 13),
                  due.isPaid ? trText('Marcar pendiente', 'Mark pending') : trText('Marcar pagado', 'Mark paid')
                ),
                h(
                  'div',
                  { style: { display: 'flex', gap: '4px', flexWrap: 'wrap', alignItems: 'center' } },
                  h(
                    'button',
                    {
                      type: 'button',
                      class: 'btn btn-ghost btn-sm',
                      title: item.terminated_after_ym
                        ? trText('Reactivar este servicio/impuesto para los próximos meses', 'Reactivate this bill for upcoming months')
                        : trText('Dar por terminado: dejará de cobrarse a partir del próximo mes', 'End bill: stops recurring starting next month'),
                      onClick: async () => {
                        try {
                          const nextTerm = item.terminated_after_ym ? '' : currentYm;
                          await dispatchAction('treasury.obligation.save', {
                            id: item.id,
                            terminated_after_ym: nextTerm,
                          });
                          showToast(
                            nextTerm
                              ? trText(`${item.name}: dado por terminado (no se cobrará el próximo mes).`, `${item.name}: ended (won't repeat next month).`)
                              : trText(`${item.name}: reactivado.`, `${item.name}: reactivated.`),
                            'info',
                            2600
                          );
                        } catch (err) {
                          showToast(err.message, 'error');
                        }
                      },
                    },
                    item.terminated_after_ym ? trText('Reactivar', 'Reactivate') : trText('Dar por terminado', 'End bill')
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      class: 'btn btn-ghost btn-icon btn-sm',
                      title: trText('Cargar nueva boleta / editar', 'Update bill / edit'),
                      onClick: () => {
                        _editingObligationId = item.id;
                        renderTreasuryModule(container, tabParams);
                      },
                    },
                    financeIconSvg('edit', 13)
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      class: 'btn btn-ghost btn-icon btn-sm',
                      title: trText('Eliminar obligación', 'Delete bill'),
                      onClick: async () => {
                        try {
                          await dispatchAction('treasury.obligation.delete', { id: item.id });
                          showToast(trText(`${item.name} eliminado.`, `${item.name} deleted.`), 'info');
                        } catch (err) {
                          showToast(err.message, 'error');
                        }
                      },
                    },
                    financeIconSvg('trash', 13)
                  )
                )
              )
            );
          })
        )
      : h(
          'div',
          { class: 'visual-section-card', style: { textAlign: 'center', padding: '24px' } },
          h('div', { style: { fontWeight: '700', color: 'var(--text-primary)', marginBottom: '4px' } }, trText('Sin obligaciones en este filtro', 'No bills match this filter')),
          h('div', { class: 'sub-hint' }, trText('Agregá arriba tus boletas mensuales de luz, internet, alquiler o monotributo para controlar vencimientos y aumentos.', 'Add your monthly utility, internet, rent, or tax bills above to track due dates and price increases.'))
        );

  const compChartCard = buildObligationsComparisonSvg(scopedObl);
  const cardsSection = h('section', { class: 'visual-section-card', style: { gap: '12px' } }, filterBar, cardsGrid);
  const allTxObl = Array.isArray(tr.transactions) ? tr.transactions : [];
  const classifiedOblIncome = computeClassifiedMonthIncomes(allTxObl, tr, currentYm);
  const laborIncomeForLoansCents = safeInt(classifiedOblIncome.laborSalaryTotalCents, 0);
  const allLoansObl = Array.isArray(tr.loans) ? tr.loans : [];
  const allInstObl = Array.isArray(tr.installments) ? tr.installments : [];
  const scopedInstObl = filterBySelectedAccount(allInstObl, _selectedAccountFilter);
  const allInvObl = Array.isArray(tr.investments) ? tr.investments : [];
  const scopedInvObl = filterBySelectedAccount(allInvObl, _selectedAccountFilter);
  const scopedLiqCentsObl = safeInt(scopedLiquidityCentsArg, 0);

  const subNavBar = buildObligations3dSubNavBar(_activeObligationsSubView, (nextSv) => {
    if (_activeObligationsSubView === nextSv) return;
    _activeObligationsSubView = nextSv;
    scheduleTreasuryRender(container, { ...tabParams, obligationsTab: nextSv });
  });

  if (_activeObligationsSubView === 'debts') {
    const debtsOverview = buildDebtsOverviewAndCharts({
      loans: allLoansObl,
      installments: scopedInstObl,
      laborIncomeCents: laborIncomeForLoansCents,
      formatMoney,
      formatCompactAxis,
      renderExplainStrip: renderFinanceExplainStrip,
    });
    const loansCardObl = renderLoansPanel(tr, subAccounts, defaultAcc, { laborIncomeCents: laborIncomeForLoansCents });
    const instCardObl = h(
      'section',
      { class: 'visual-section-card', 'data-obl-installments-unified': '1', style: { gap: '10px' } },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' } },
        h('strong', { style: { fontSize: '14.5px' } }, trText('Compras en Cuotas Activas', 'Active Installment Plans')),
        h('span', { class: 'tag mono' }, `${scopedInstObl.length}`)
      ),
      renderInstallmentsPanel(tr, subAccounts, allInstObl, scopedInstObl, defaultAcc, currentYm)
    );
    const debtsFilterBar = h(
      'div',
      { class: 'fin-view-segmented-bar', role: 'tablist', 'aria-label': trText('Vista de Deudas', 'Debts view'), 'data-debts-view-selector': '1' },
      ...[
        ['all', trText('Todo', 'All')],
        ['loans', trText('Préstamos / UVA / Auto', 'Loans / UVA / Auto')],
        ['installments', trText('Compras en Cuotas', 'Installments')],
      ].map(([fid, flbl]) =>
        h(
          'button',
          {
            type: 'button',
            class: `fin-view-seg-btn${_activeDebtsViewFilter === fid ? ' is-active' : ''}`,
            role: 'tab',
            'aria-selected': _activeDebtsViewFilter === fid ? 'true' : 'false',
            'data-debts-filter': fid,
            onClick: () => {
              if (_activeDebtsViewFilter === fid) return;
              _activeDebtsViewFilter = fid;
              scheduleTreasuryRender(container, { ...tabParams, obligationsTab: 'debts' });
            },
          },
          flbl
        )
      )
    );
    const visibleDebtEntries = [
      _activeDebtsViewFilter === 'all'
        ? { id: 'obl_debts_overview', slot: 'top', fullWidth: true, icon: 'activity', color: '#FB7185', title: trText('Resumen y Gráficos de Deudas', 'Debts Overview & Charts'), kpi: `${allLoansObl.length + scopedInstObl.length}`, node: debtsOverview }
        : null,
      _activeDebtsViewFilter === 'all' || _activeDebtsViewFilter === 'loans'
        ? { id: 'obl_loans', fullWidth: true, icon: 'bank', color: '#F87171', title: trText('Préstamos, Hipotecarios UVA y Planes de Ahorro', 'Loans, UVA Mortgages & Auto Plans'), kpi: `${allLoansObl.length}`, node: loansCardObl }
        : null,
      _activeDebtsViewFilter === 'all' || _activeDebtsViewFilter === 'installments'
        ? { id: 'wallet_installments', fullWidth: true, icon: 'layers', color: '#818CF8', title: trText('Compras en Cuotas', 'Installment Purchases'), kpi: `${scopedInstObl.length}`, node: instCardObl }
        : null,
    ].filter(Boolean);
    const debtBlocks = organizeFoldableFinanceBlocks(
      visibleDebtEntries,
      () => scheduleTreasuryRender(container, { ...tabParams, obligationsTab: 'debts' })
    );
    return h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '16px' }, 'data-obligations-active-subview': 'debts' },
      subNavBar,
      debtsFilterBar,
      ...debtBlocks
    );
  }

  if (_activeObligationsSubView === 'investments') {
    const invOverview = buildInvestmentsOverviewAndCharts({
      investments: scopedInvObl,
      liquidityCents: scopedLiqCentsObl,
      savingsGoals: tr.savings_goals || [],
      computeCurrentValueCents: computeInvestmentCurrentValueCents,
      formatMoney,
      formatCompactAxis,
      renderExplainStrip: renderFinanceExplainStrip,
    });
    const invPortfolioNode = renderInvestmentsPortfolioSection(tr, subAccounts, allInvObl, scopedInvObl, container, {
      ...tabParams,
      obligationsTab: 'investments',
    });
    const invBlocks = organizeFoldableFinanceBlocks(
      [
        { id: 'obl_inv_overview', slot: 'top', fullWidth: true, icon: 'trending', color: '#34D399', title: trText('Resumen y Gráficos de Inversiones', 'Investments Overview & Charts'), kpi: `${scopedInvObl.length}`, node: invOverview },
        { id: 'wallet_investments', fullWidth: true, icon: 'trending', color: '#10B981', title: trText('Cartera de Inversiones y Ahorro', 'Investments & Savings Portfolio'), kpi: `${scopedInvObl.length}`, node: invPortfolioNode },
      ],
      () => scheduleTreasuryRender(container, { ...tabParams, obligationsTab: 'investments' })
    );
    return h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '16px' }, 'data-obligations-active-subview': 'investments' },
      subNavBar,
      ...invBlocks
    );
  }

  const oblBlocks = organizeFoldableFinanceBlocks(
    [
      { id: 'obl_explain', slot: 'top', icon: 'activity', color: '#FBBF24', title: trText('Resumen de boletas', 'Bills summary'), kpi: `${pendingRows.length} pend.`, node: explainStrip },
      { id: 'obl_form', icon: 'plus', color: '#38BDF8', title: trText('Nueva boleta / impuesto', 'New bill / tax'), node: formCard },
      { id: 'obl_list', icon: 'receipt', color: '#34D399', title: trText('Boletas y servicios', 'Bills & utilities list'), kpi: `${visibleRows.length}`, node: cardsSection },
      { node: compChartCard, fullWidth: true },
    ],
    () => scheduleTreasuryRender(container, { ...tabParams, obligationsTab: 'bills' }),
    { leftIds: ['obl_form'], rightIds: ['obl_list'] }
  );

  const pendingConfirmStrip = buildPendingConfirmationStrip({
    tr,
    formatMoney,
    onChanged: () => scheduleTreasuryRender(container, { ...tabParams, obligationsTab: 'bills' }),
  });

  return h(
    'div',
    { style: { display: 'flex', flexDirection: 'column', gap: '16px' }, 'data-obligations-active-subview': 'bills' },
    subNavBar,
    pendingConfirmStrip,
    alertBanner,
    ...oblBlocks
  );
}

// ============================================================================
// Sub-vista: Inflación & Ajuste Real por API (ArgentinaDatos + INDEC)
// ============================================================================
function renderInflationSubView(tr, subAccounts, container, tabParams, formatMoney = (c) => formatCents(c)) {
  const inf = _marketState.inflation || {};
  const fallbackSeries = [
    { fecha: '2026-06-30', valor: 4.2 },
    { fecha: '2026-07-31', valor: 3.8 },
    { fecha: '2026-08-31', valor: 3.5 },
    { fecha: '2026-09-30', valor: 3.1 },
    { fecha: '2026-10-31', valor: 2.7 },
  ];
  const rawItems = Array.isArray(inf.items) && inf.items.length > 0
    ? inf.items
        .map((pt) => ({ fecha: String(pt?.fecha || ''), valor: Number(pt?.valor || 0) }))
        .filter((pt) => pt.fecha && Number.isFinite(pt.valor))
    : fallbackSeries;
  const rawHistory = Array.isArray(inf.history) && inf.history.length >= rawItems.length
    ? inf.history
        .map((pt) => ({ fecha: String(pt?.fecha || ''), valor: Number(pt?.valor || 0) }))
        .filter((pt) => pt.fecha && Number.isFinite(pt.valor))
    : rawItems;

  const compoundSeriesPct = (series) => {
    if (!Array.isArray(series) || series.length === 0) return 0;
    let acc = 1;
    for (const pt of series) {
      acc *= 1 + safeNum(pt?.valor, 0) / 100;
    }
    return (acc - 1) * 100;
  };

  const latestPt = inf.latest && Number.isFinite(Number(inf.latest.valor))
    ? { fecha: String(inf.latest.fecha || rawItems[rawItems.length - 1]?.fecha || ''), valor: Number(inf.latest.valor) }
    : rawItems[rawItems.length - 1] || { fecha: '', valor: 2.7 };
  const latestMonthlyPct = safeNum(latestPt.valor, 0);
  const cum3mPct = compoundSeriesPct(rawItems.slice(-3));
  const cum6mPct = compoundSeriesPct(rawItems.slice(-6));
  const yoyPct = Number.isFinite(Number(inf.interannual_pct))
    ? Number(inf.interannual_pct)
    : compoundSeriesPct(rawItems.slice(-12));
  const yoyLossPct = yoyPct > -99 ? (1 - 1 / (1 + yoyPct / 100)) * 100 : 0;

  const rawSectors = Array.isArray(inf.sectors) && inf.sectors.length > 0
    ? inf.sectors.map((s) => {
        const defMatch = DEFAULT_AR_INFLATION_SECTORS.find((d) => d.id === s.id);
        return {
          ...s,
          name: isEn() ? (s.labelEn || defMatch?.labelEn || s.label || s.name || s.id) : (s.label || s.name || s.id),
        };
      })
    : DEFAULT_AR_INFLATION_SECTORS.map((s) => ({
        ...s,
        name: isEn() ? s.labelEn : s.label,
        latest_pct: s.id === 'general' ? latestMonthlyPct : s.latest_pct,
      }));
  const sortedSectors = [...rawSectors].sort((a, b) => Number(b.latest_pct || 0) - Number(a.latest_pct || 0));
  if (!sortedSectors.some((s) => s.id === _inflationSelectedSector)) {
    _inflationSelectedSector = sortedSectors.find((s) => s.id === 'general' || s.id === 'nivel_general')?.id || sortedSectors[0]?.id || 'general';
  }
  const activeSector = sortedSectors.find((s) => s.id === _inflationSelectedSector) || sortedSectors[0] || { id: 'general', name: trText('Nivel General IPC', 'Headline CPI'), latest_pct: latestMonthlyPct };

  const resolvePresetPct = (presetId = _inflationRatePreset) => {
    if (presetId === '3m') return cum3mPct;
    if (presetId === '6m') return cum6mPct;
    if (presetId === 'yoy') return yoyPct;
    if (presetId === 'sector') return safeNum(activeSector?.latest_pct, latestMonthlyPct);
    if (presetId === 'custom') return safeNum(_inflationCustomPct, 0);
    return latestMonthlyPct;
  };
  if (_inflationRatePreset !== 'custom') {
    _inflationCustomPct = Number(resolvePresetPct(_inflationRatePreset).toFixed(2));
  }

  const refreshInflationFromApi = async () => {
    if (_inflationRefreshing) return;
    _inflationRefreshing = true;
    renderTreasuryModule(container, tabParams);
    try {
      const res = await callFetchMarketData({ kind: 'inflation', force: true });
      if (res && typeof res === 'object') {
        _marketState.inflation = res;
        _marketState.loadedOnce = true;
        _marketState.cached = Boolean(res.cached);
        _marketState.updatedAt = res.updated_at || new Date().toISOString();
      }
      showToast(
        res?.sectors_source === 'Referencia offline'
          ? trText('API sin conexión: usando serie de referencia.', 'API offline: using fallback series.')
          : trText('Datos de inflación actualizados desde la API.', 'Inflation data refreshed from API.'),
        res?.sectors_source === 'Referencia offline' ? 'info' : 'success',
        2400
      );
    } catch (err) {
      showToast(err?.message || trText('No se pudo consultar la API de inflación.', 'Failed to fetch inflation API.'), 'error');
    } finally {
      _inflationRefreshing = false;
      renderTreasuryModule(container, tabParams);
    }
  };

  const hasLiveApi = Boolean(_marketState.inflation && inf.sectors_source && inf.sectors_source !== 'Referencia offline');
  const sourceLabel = inf.sectors_source || trText('ArgentinaDatos · INDEC', 'ArgentinaDatos · INDEC');
  const syncStamp = _marketState.updatedAt ? formatLocalHHMM(_marketState.updatedAt) : '';

  const headerCard = h(
    'section',
    { class: 'visual-section-card', style: { gap: '12px' } },
    h(
      'div',
      { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' } },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '10px', minWidth: '0', flex: '1 1 280px' } },
        h(
          'span',
          {
            class: 'fin-inflation-hero-ico',
            style: {
              width: '44px',
              height: '44px',
              borderRadius: '12px',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'rgba(56, 189, 248, 0.12)',
              border: '1px solid rgba(56, 189, 248, 0.30)',
              flexShrink: '0',
            },
          },
          financeIconSvg('percent', 28, '3d')
        ),
        h(
          'div',
          { style: { minWidth: '0' } },
          h(
            'div',
            { style: { display: 'inline-flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' } },
            h('h2', { style: { margin: '0', fontSize: '16px', fontWeight: '800', color: 'var(--text-primary)' } }, trText('Inflación & Ajuste Real (API)', 'Inflation & Real Adjustment (API)')),
            buildHelpQBtn({
              title: trText('¿Para qué sirve el apartado de Inflación?', 'What is the Inflation section for?'),
              subtitle: trText('Precios actualizados sin hacer cuentas difíciles', 'Real inflation tracking without hard math'),
              explanation: trText(
                'Trae automáticamente los porcentajes oficiales de inflación del país y por rubro (Alimentos, Alquiler/Vivienda, Transporte, Salud...) para responder dos cosas: cuánto vale hoy un monto viejo y cuánto subirían tus gastos los próximos meses.',
                'Automatically fetches official monthly & annual CPI inflation overall and by category (Food, Housing, Transport, Health...) so you can update old amounts to today or preview upcoming cost increases.'
              ),
              formula: trText(
                'También puedes ir abajo del todo y actualizar tus presupuestos, metas o gastos fijos por inflación en 1 clic sin recalcular a mano.',
                'You can also scroll down to update your budgets, savings goals, or fixed bills for inflation in 1 click without doing manual math.'
              ),
              tooltip: trText('¿Cómo funciona el ajuste por inflación?', 'How does inflation adjustment work?'),
            })
          ),
          h(
            'div',
            { class: 'sub-hint' },
            trText(
              `Fuente: ${sourceLabel} · Último dato: ${latestPt.fecha || 'N/D'}${syncStamp ? ` · Sync ${syncStamp}` : ''}`,
              `Source: ${sourceLabel} · Latest period: ${latestPt.fecha || 'N/A'}${syncStamp ? ` · Sync ${syncStamp}` : ''}`
            )
          )
        )
      ),
      h(
        'div',
        { style: { display: 'inline-flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
        h(
          'span',
          { class: `tag mono ${hasLiveApi ? 'cyan' : 'amber'}` },
          hasLiveApi ? (_marketState.cached ? trText('API Cache', 'API Cached') : trText('API En Vivo', 'Live API')) : trText('Referencia', 'Baseline')
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-primary btn-sm',
            disabled: _inflationRefreshing,
            onClick: () => refreshInflationFromApi(),
          },
          financeIconSvg('refresh', 13),
          _inflationRefreshing ? trText('Actualizando…', 'Refreshing…') : trText('Actualizar IPC API', 'Refresh CPI API')
        )
      )
    ),
    h(
      'div',
      { class: 'fin-kpi-strip' },
      h(
        'div',
        { class: 'fin-kpi-card' },
        h(
          'div',
          { class: 'fin-kpi-head-row' },
          h(
            'span',
            { class: 'sub-hint fin-kpi-label-wrap' },
            financeIconSvg('activity', 26, '3d'),
            trText('IPC Mensual (Último)', 'Monthly CPI (Latest)')
          ),
          buildHelpQBtn({
            title: trText('IPC Mensual (Último dato)', 'Monthly CPI (Latest Print)'),
            explanation: trText('Mide la variación promedio de precios de toda la economía en el último mes publicado por el INDEC.', 'Measures economy-wide average price variation in the latest published monthly INDEC print.'),
          })
        ),
        h('strong', { class: 'mono', style: { fontSize: '20px', color: INK_AMBER } }, `+${latestMonthlyPct.toFixed(1)}%`),
        h('span', { class: 'sub-hint mono', style: { fontSize: '11px' } }, latestPt.fecha || '—')
      ),
      h(
        'div',
        { class: 'fin-kpi-card' },
        h(
          'div',
          { class: 'fin-kpi-head-row' },
          h(
            'span',
            { class: 'sub-hint fin-kpi-label-wrap' },
            financeIconSvg('bar-chart', 26, '3d'),
            trText('Acumulado 3M / 6M', 'Cumulative 3M / 6M')
          ),
          buildHelpQBtn({
            title: trText('Inflación Acumulada 3M y 6M', '3M & 6M Compounded Inflation'),
            explanation: trText('Multiplica mes a mes las variaciones (interés compuesto) para mostrar la suba acumulada de los últimos 3 y 6 meses.', 'Compounds monthly prints month-over-month to show total cumulative price growth over 3 and 6 months.'),
          })
        ),
        h('strong', { class: 'mono', style: { fontSize: '20px', color: INK_CYAN } }, `+${cum3mPct.toFixed(1)}%`),
        h('span', { class: 'sub-hint mono', style: { fontSize: '11px' } }, trText(`6 meses: +${cum6mPct.toFixed(1)}%`, `6 months: +${cum6mPct.toFixed(1)}%`))
      ),
      h(
        'div',
        { class: 'fin-kpi-card' },
        h(
          'div',
          { class: 'fin-kpi-head-row' },
          h(
            'span',
            { class: 'sub-hint fin-kpi-label-wrap' },
            financeIconSvg('trending', 26, '3d'),
            trText('IPC Interanual (12M)', 'YoY CPI (12M)')
          ),
          buildHelpQBtn({
            title: trText('IPC Interanual (12 Meses)', 'Year-over-Year CPI (12M)'),
            explanation: trText('Variación acumulada exacta de los últimos 12 meses de precios.', 'Exact cumulative price increase over the last 12 months.'),
          })
        ),
        h('strong', { class: 'mono', style: { fontSize: '20px', color: '#F472B6' } }, `+${yoyPct.toFixed(1)}%`),
        h('span', { class: 'sub-hint', style: { fontSize: '11px' } }, trText('Variación acumulada 12 meses', '12-month compounded change'))
      ),
      h(
        'div',
        { class: 'fin-kpi-card' },
        h(
          'div',
          { class: 'fin-kpi-head-row' },
          h(
            'span',
            { class: 'sub-hint fin-kpi-label-wrap' },
            financeIconSvg('alert-circle', 26, '3d'),
            trText('Erosión de compra (12M)', 'Purchasing Erosion (12M)')
          ),
          buildHelpQBtn({
            title: trText('Erosión del Poder de Compra (12M)', 'Purchasing Power Erosion (12M)'),
            explanation: trText('Cuánto poder real perdió el dinero quieto sin rendimientos ni ajuste en los últimos 12 meses.', 'Percentage of real purchasing power lost by unadjusted cash over the last 12 months.'),
            formula: trText('Fórmula: 1 − (1 ÷ (1 + IPC_12M / 100)).', 'Formula: 1 − (1 ÷ (1 + YoY_CPI / 100)).'),
          })
        ),
        h('strong', { class: 'mono', style: { fontSize: '20px', color: INK_DANGER } }, `-${yoyLossPct.toFixed(1)}%`),
        h('span', { class: 'sub-hint', style: { fontSize: '11px' } }, trText('Pérdida real de efectivo sin ajuste', 'Cash value lost without indexing'))
      )
    )
  );

  // --- Gráfico SVG de Evolución Mensual IPC (API) + Barras de Sectores INDEC ---
  const chartItems = rawItems.slice(-12);
  const maxBarPct = Math.max(2, ...chartItems.map((it) => Math.max(0, safeNum(it.valor, 0))));
  const svgW = 540;
  const svgH = 210;
  const padL = 42;
  const padR = 14;
  const padT = 18;
  const padB = 30;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;
  const colW = plotW / Math.max(1, chartItems.length);
  const reduced = isReducedAnim();

  const cpiSvg = svg('svg', { class: 'fin-chart-svg', width: '100%', height: String(svgH), viewBox: `0 0 ${svgW} ${svgH}`, role: 'img', 'aria-label': trText('Evolución mensual IPC', 'Monthly CPI evolution') });
  [0, 0.33, 0.66, 1].forEach((ratio) => {
    const y = padT + plotH * (1 - ratio);
    cpiSvg.appendChild(svg('line', { x1: String(padL), y1: y.toFixed(1), x2: String(svgW - padR), y2: y.toFixed(1), stroke: 'var(--border-hairline)', 'stroke-width': '1', 'stroke-dasharray': ratio === 0 ? 'none' : '3 3' }));
    cpiSvg.appendChild(svg('text', { x: String(padL - 6), y: (y + 3.5).toFixed(1), 'text-anchor': 'end', fill: 'var(--text-muted)', 'font-size': '9.5', 'font-family': 'var(--font-mono)' }, `${(maxBarPct * ratio).toFixed(1)}%`));
  });

  const labelStep = chartItems.length > 8 ? 2 : 1;
  chartItems.forEach((pt, idx) => {
    const val = Math.max(0, safeNum(pt.valor, 0));
    const cx = padL + idx * colW + colW * 0.5;
    const barW = Math.min(26, colW * 0.56);
    const barH = val > 0 ? Math.max(4, Math.round((val / maxBarPct) * plotH)) : 2;
    const barY = padT + plotH - barH;
    const isLast = idx === chartItems.length - 1;
    const fill = isLast ? '#FB923C' : val >= 3.5 ? '#F87171' : '#38BDF8';
    const rect = svg('rect', {
      x: (cx - barW / 2).toFixed(1),
      y: reduced ? barY.toFixed(1) : String(padT + plotH),
      width: barW.toFixed(1),
      height: reduced ? String(barH) : '0',
      rx: '4',
      class: 'fin-svg-bar',
      fill,
    });
    if (!reduced) {
      const dMs = idx * 35;
      rect.style.transition = `y 0.45s cubic-bezier(0.22, 1, 0.36, 1) ${dMs}ms, height 0.45s cubic-bezier(0.22, 1, 0.36, 1) ${dMs}ms`;
      scheduleChartAnim(() => {
        rect.setAttribute('y', barY.toFixed(1));
        rect.setAttribute('height', String(barH));
      });
    }
    rect.style.cursor = 'crosshair';
    const cumFromHere = compoundSeriesPct(chartItems.slice(idx));
    const tip = h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '2px', fontSize: '11.5px' } },
      h('strong', null, pt.fecha),
      h('span', { class: 'mono', style: { color: INK_AMBER } }, `${trText('IPC mes:', 'Monthly CPI:')} +${val.toFixed(2)}%`),
      h('span', { class: 'sub-hint mono' }, `${trText('Acumulado desde aquí:', 'Cumulative since then:')} +${cumFromHere.toFixed(1)}%`)
    );
    rect.addEventListener('mouseenter', (ev) => showTooltip(tip, ev.clientX, ev.clientY));
    rect.addEventListener('mousemove', (ev) => moveTooltip(ev.clientX, ev.clientY));
    rect.addEventListener('mouseleave', () => hideTooltip());
    cpiSvg.appendChild(rect);

    if (idx % labelStep === 0 || isLast) {
      const shortDate = `${pt.fecha.slice(5, 7)}/${pt.fecha.slice(2, 4)}`;
      cpiSvg.appendChild(svg('text', { x: cx.toFixed(1), y: String(svgH - 8), 'text-anchor': 'middle', fill: isLast ? '#FB923C' : 'var(--text-muted)', 'font-size': '9.5', 'font-weight': isLast ? '700' : '400', 'font-family': 'var(--font-mono)' }, shortDate));
    }
  });

  // --- Calculadora Bidireccional (Histórico Real por API <-> Proyección Futura) ---
  let calcAmount = 100000;
  let calcMonths = 6;
  let calcStartIdx = Math.max(0, chartItems.length - 6);

  const inCalcAmount = h('input', {
    type: 'number',
    class: 'input mono',
    min: '0',
    step: '1000',
    value: String(calcAmount),
  });
  const selCalcSector = h(
    'select',
    { class: 'select' },
    ...sortedSectors.map((sec) =>
      h('option', { value: sec.id, selected: sec.id === _inflationSelectedSector }, `${sec.name} (${Number(sec.latest_pct || 0).toFixed(1)}%/${trText('mes', 'mo')})`)
    )
  );
  const selCalcHorizon = h(
    'select',
    { class: 'select mono' },
    ...[1, 2, 3, 6, 9, 12, 18, 24, 36, 48, 60].map((m) =>
      h('option', { value: String(m), selected: m === calcMonths }, m >= 12 && m % 12 === 0 ? `${m}m (${m / 12} ${m === 12 ? trText('año', 'yr') : trText('años', 'yrs')})` : `${m} ${m === 1 ? trText('mes', 'month') : trText('meses', 'months')}`)
    )
  );
  const selHistoricalRange = h(
    'select',
    { class: 'select', 'data-inf-historical-range': '1' },
    h('option', { value: '12m', selected: _inflationCalcHorizon === '12m' }, trText('Último 1 año (12 meses)', 'Last 1 year (12 months)')),
    h('option', { value: '24m', selected: _inflationCalcHorizon === '24m' }, trText('Últimos 2 años (24 meses)', 'Last 2 years (24 months)')),
    h('option', { value: '36m', selected: _inflationCalcHorizon === '36m' }, trText('Últimos 3 años (36 meses)', 'Last 3 years (36 months)')),
    h('option', { value: '60m', selected: _inflationCalcHorizon === '60m' }, trText('Últimos 5 años (60 meses)', 'Last 5 years (60 months)')),
    h('option', { value: 'month', selected: _inflationCalcHorizon === 'month' }, trText('Elegir mes exacto en serie', 'Pick exact start month'))
  );
  const histSource = rawHistory.length > 0 ? rawHistory : chartItems;
  if (calcStartIdx >= histSource.length) calcStartIdx = 0;
  const selCalcStartMonth = h(
    'select',
    { class: 'select mono' },
    ...histSource.map((pt, idx) =>
      h('option', { value: String(idx), selected: idx === calcStartIdx }, `${pt.fecha.slice(0, 7)} (+${pt.valor.toFixed(1)}%)`)
    )
  );

  const calcControlsDynamicWrap = h('div', { style: { display: 'contents' } });
  const statCalcRate = h('strong', { class: 'inf-calc-stat-value' }, '—');
  const statCalcAdjusted = h('strong', { class: 'inf-calc-stat-value' }, '—');
  const statCalcReal = h('strong', { class: 'inf-calc-stat-value' }, '—');
  const calcNoteEl = h('span', { class: 'sub-hint' }, '');

  const btnModeForward = h(
    'button',
    {
      type: 'button',
      class: `fin-subtab-btn${_inflationCalcMode === 'forward' ? ' active' : ''}`,
      onClick: () => {
        _inflationCalcMode = 'forward';
        syncCalcMode();
      },
    },
    financeIconSvg('trending', 13),
    trText('Proyectar futuro', 'Project forward')
  );
  const btnModeHistorical = h(
    'button',
    {
      type: 'button',
      class: `fin-subtab-btn${_inflationCalcMode === 'historical' ? ' active' : ''}`,
      onClick: () => {
        _inflationCalcMode = 'historical';
        syncCalcMode();
      },
    },
    financeIconSvg('calendar', 13),
    trText('Ajustar monto histórico (1+ años / API)', 'Adjust past amount (1+ yrs / API)')
  );

  const recalcInflationTool = () => {
    let pctTotal = 0;
    if (_inflationCalcMode === 'historical') {
      if (_inflationCalcHorizon === 'month') {
        const slice = histSource.slice(Math.max(0, Math.min(histSource.length - 1, calcStartIdx)));
        pctTotal = compoundSeriesPct(slice);
        calcNoteEl.textContent = trText(
          `Compuesto con ${slice.length} índices mensuales reales de la API desde ${slice[0]?.fecha?.slice(0, 7) || ''}.`,
          `Compounded across ${slice.length} real monthly CPI prints from API since ${slice[0]?.fecha?.slice(0, 7) || ''}.`
        );
      } else {
        const targetMonths = Math.max(12, parseInt(_inflationCalcHorizon, 10) || 12);
        if (histSource.length >= targetMonths) {
          const slice = histSource.slice(-targetMonths);
          pctTotal = compoundSeriesPct(slice);
          calcNoteEl.textContent = trText(
            `Compuesto exacto con los últimos ${targetMonths} meses (${(targetMonths / 12).toFixed(0)} ${targetMonths === 12 ? 'año' : 'años'}) de serie IPC (${slice[0]?.fecha?.slice(0, 7) || ''} a ${slice[slice.length - 1]?.fecha?.slice(0, 7) || ''}).`,
            `Exact compounding across ${targetMonths} CPI months (${slice[0]?.fecha?.slice(0, 7) || ''} to ${slice[slice.length - 1]?.fecha?.slice(0, 7) || ''}).`
          );
        } else {
          const histFactor = 1 + compoundSeriesPct(histSource) / 100;
          const avgMonthly = histSource.length > 0 ? Math.pow(histFactor, 1 / histSource.length) - 1 : Math.max(0, latestMonthlyPct) / 100;
          const extraMonths = Math.max(0, targetMonths - histSource.length);
          const totalFactor = histFactor * Math.pow(1 + avgMonthly, extraMonths);
          pctTotal = (totalFactor - 1) * 100;
          calcNoteEl.textContent = trText(
            `Horizonte ${targetMonths}m (${(targetMonths / 12).toFixed(0)} años): combina ${histSource.length} meses reales de la serie + ${extraMonths}m al ritmo promedio mensual (${(avgMonthly * 100).toFixed(1)}%/m).`,
            `${targetMonths}m (${(targetMonths / 12).toFixed(0)} yr) horizon: combines ${histSource.length} API months + ${extraMonths}m at average monthly pace (${(avgMonthly * 100).toFixed(1)}%/mo).`
          );
        }
      }
    } else {
      const sec = sortedSectors.find((s) => s.id === _inflationSelectedSector) || sortedSectors[0];
      const monthlyPct = Math.max(0, safeNum(sec?.latest_pct, latestMonthlyPct));
      pctTotal = (Math.pow(1 + monthlyPct / 100, calcMonths) - 1) * 100;
      calcNoteEl.textContent = trText(
        `Proyección a ${calcMonths} meses usando ${sec?.name || 'IPC'} (${monthlyPct.toFixed(1)}%/mes).`,
        `${calcMonths}-month projection using ${sec?.name || 'CPI'} (${monthlyPct.toFixed(1)}%/mo).`
      );
    }
    const factor = 1 + pctTotal / 100;
    const adjustedCents = Math.round(calcAmount * 100 * factor);
    const realPowerCents = Math.round((calcAmount * 100) / Math.max(1, factor));
    const lossPct = (1 - 1 / Math.max(1, factor)) * 100;
    statCalcRate.textContent = `+${pctTotal.toFixed(1)}%`;
    statCalcAdjusted.textContent = formatMoney(adjustedCents);
    statCalcAdjusted.style.color = INK_AMBER;
    statCalcReal.textContent = `${formatMoney(realPowerCents)} (-${lossPct.toFixed(1)}%)`;
    statCalcReal.style.color = INK_DANGER;
  };

  function syncCalcMode() {
    btnModeForward.classList.toggle('active', _inflationCalcMode === 'forward');
    btnModeHistorical.classList.toggle('active', _inflationCalcMode === 'historical');
    clear(calcControlsDynamicWrap);
    if (_inflationCalcMode === 'historical') {
      calcControlsDynamicWrap.appendChild(
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Período histórico', 'Historical span')), selHistoricalRange)
      );
      if (_inflationCalcHorizon === 'month') {
        calcControlsDynamicWrap.appendChild(
          h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Mes de origen (serie API)', 'Starting month (API series)')), selCalcStartMonth)
        );
      }
    } else {
      calcControlsDynamicWrap.appendChild(
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Sector / Índice INDEC', 'Sector / INDEC Index')), selCalcSector)
      );
      calcControlsDynamicWrap.appendChild(
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Horizonte', 'Horizon')), selCalcHorizon)
      );
    }
    recalcInflationTool();
  }

  inCalcAmount.addEventListener('input', () => {
    calcAmount = Math.max(0, Number(inCalcAmount.value) || 0);
    recalcInflationTool();
  });
  selCalcSector.addEventListener('change', () => {
    _inflationSelectedSector = selCalcSector.value;
    recalcInflationTool();
  });
  selCalcHorizon.addEventListener('change', () => {
    calcMonths = Math.max(1, safeInt(selCalcHorizon.value, 6));
    recalcInflationTool();
  });
  selHistoricalRange.addEventListener('change', () => {
    _inflationCalcHorizon = selHistoricalRange.value || '12m';
    syncCalcMode();
  });
  selCalcStartMonth.addEventListener('change', () => {
    calcStartIdx = safeInt(selCalcStartMonth.value, 0);
    recalcInflationTool();
  });
  syncCalcMode();

  const sectorsBarsWrap = h('div', { class: 'inf-sectors-bars' });
  const maxSecPct = Math.max(0.5, ...sortedSectors.map((s) => Number(s.latest_pct || 0)));
  sortedSectors.forEach((row) => {
    const pct = Math.max(0, Number(row.latest_pct || 0));
    const w = Math.max(6, Math.min(100, Math.round((pct / maxSecPct) * 100)));
    const isSelected = row.id === _inflationSelectedSector;
    const isGeneral = row.id === 'general' || row.id === 'nivel_general';
    const fillColor = isGeneral ? '#38BDF8' : pct >= 2.8 ? '#F87171' : pct >= 2.1 ? '#FBBF24' : '#34D399';
    const rowEl = h(
      'div',
      {
        class: `inf-sector-row${isSelected ? ' is-selected' : ''}`,
        role: 'button',
        tabIndex: '0',
        onClick: () => {
          _inflationSelectedSector = row.id;
          _inflationRatePreset = 'sector';
          _inflationCustomPct = Number(pct.toFixed(2));
          renderTreasuryModule(container, tabParams);
        },
        onMouseEnter: (ev) => {
          const ia = Number.isFinite(Number(row.interannual_pct)) ? ` · ${trText('Interanual', 'YoY')}: ${Number(row.interannual_pct).toFixed(1)}%` : '';
          showTooltip(`${row.name}: ${pct.toFixed(1)}% ${trText('mensual', 'monthly')}${ia}`, ev.clientX, ev.clientY);
        },
        onMouseMove: (ev) => moveTooltip(ev.clientX, ev.clientY),
        onMouseLeave: () => hideTooltip(),
      },
      h('span', { class: 'inf-sector-name', style: isGeneral ? { fontWeight: '700', color: '#38BDF8' } : null }, row.name),
      h('div', { class: 'inf-sector-track' }, h('div', { class: 'inf-sector-fill', style: { width: `${w}%`, background: fillColor } })),
      h('span', { class: 'inf-sector-val' }, `${pct.toFixed(1)}%`)
    );
    sectorsBarsWrap.appendChild(rowEl);
  });

  const analyticsGrid = h(
    'div',
    { class: 'fin-charts-2x2' },
    h(
      'section',
      { class: 'visual-section-card', style: { gap: '12px' } },
      h(
        'div',
        { class: 'fin-chart-head' },
        h(
          'div',
          { style: { display: 'inline-flex', alignItems: 'center', gap: '7px' } },
          h('span', { style: { color: '#38BDF8', display: 'inline-flex' } }, financeIconSvg('bar-chart', 14)),
          h('span', { class: 'fin-chart-title' }, trText('Evolución Mensual IPC (API)', 'Monthly CPI Evolution (API)'))
        ),
        h('span', { class: 'tag mono' }, `${chartItems.length} ${trText('meses', 'months')}`)
      ),
      cpiSvg,
      h(
        'div',
        { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', paddingTop: '4px', borderTop: '1px solid var(--border-hairline)' } },
        h('div', { style: { display: 'inline-flex', gap: '6px', flexWrap: 'wrap' } }, btnModeForward, btnModeHistorical),
        buildHelpQBtn({
          title: trText('¿Qué es Histórico vs Proyectar futuro?', 'What is Historical vs Forecast?'),
          explanation: trText(
            'Elige "Cuánto valdría hoy" para actualizar un importe del pasado (meses o años anteriores) a moneda actual según el IPC. Elige "Proyectar a futuro" para estimar cuánto costará mantener el mismo gasto en próximos meses si continúa el ritmo inflacionario.',
            'Select "Historical to today" to convert a past amount (months or years ago) into today’s purchasing power via CPI. Select "Forecast forward" to estimate future cost under ongoing inflation.'
          ),
        })
      ),
      h(
        'div',
        { class: 'fin-form-grid' },
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Monto base ($)', 'Base amount ($)')), inCalcAmount),
        calcControlsDynamicWrap
      ),
      h(
        'div',
        { class: 'inf-calc-results' },
        h('div', { class: 'inf-calc-stat' }, h('span', { class: 'inf-calc-stat-label' }, trText('Inflación acumulada', 'Cumulative inflation')), statCalcRate),
        h('div', { class: 'inf-calc-stat' }, h('span', { class: 'inf-calc-stat-label' }, trText('Equivalente ajustado', 'Adjusted equivalent')), statCalcAdjusted),
        h('div', { class: 'inf-calc-stat' }, h('span', { class: 'inf-calc-stat-label' }, trText('Poder real', 'Real power')), statCalcReal)
      ),
      calcNoteEl
    ),
    h(
      'section',
      { class: 'visual-section-card', style: { gap: '12px' } },
      h(
        'div',
        { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
        h(
          'div',
          { style: { display: 'inline-flex', alignItems: 'center', gap: '7px' } },
          h('span', { style: { color: '#FB923C', display: 'inline-flex' } }, financeIconSvg('pie-chart', 14)),
          h('span', { class: 'fin-chart-title' }, trText('Inflación por Sector (INDEC)', 'Inflation by Sector (INDEC)'))
        ),
        h('span', { class: 'sub-hint' }, `${sortedSectors.length} ${trText('rubros · clic para aplicar', 'sectors · click to apply')}`)
      ),
      sectorsBarsWrap
    )
  );

  // --- Sección de Ajuste Directo a Presupuestos, Metas, Gastos Fijos y Boletas ---
  const ratePresets = [
    { id: 'latest', label: trText(`Último IPC (${latestMonthlyPct.toFixed(1)}%)`, `Latest CPI (${latestMonthlyPct.toFixed(1)}%)`) },
    { id: '3m', label: trText(`Acum. 3M (${cum3mPct.toFixed(1)}%)`, `3M Cumul. (${cum3mPct.toFixed(1)}%)`) },
    { id: '6m', label: trText(`Acum. 6M (${cum6mPct.toFixed(1)}%)`, `6M Cumul. (${cum6mPct.toFixed(1)}%)`) },
    { id: 'yoy', label: trText(`Interanual (${yoyPct.toFixed(1)}%)`, `YoY (${yoyPct.toFixed(1)}%)`) },
    { id: 'sector', label: trText(`Sector: ${activeSector.name.slice(0, 18)} (${safeNum(activeSector.latest_pct, 0).toFixed(1)}%)`, `Sector: ${activeSector.name.slice(0, 18)} (${safeNum(activeSector.latest_pct, 0).toFixed(1)}%)`) },
    { id: 'custom', label: trText('Personalizado (%)', 'Custom (%)') },
  ];

  const inCustomRate = h('input', {
    type: 'number',
    class: 'input mono',
    step: '0.1',
    min: '-50',
    max: '500',
    style: { width: '96px' },
    value: String(Number(_inflationCustomPct || 0).toFixed(2)),
  });

  const selRatePreset = h(
    'select',
    {
      class: 'select',
      onChange: () => {
        _inflationRatePreset = selRatePreset.value;
        if (_inflationRatePreset !== 'custom') {
          _inflationCustomPct = Number(resolvePresetPct(_inflationRatePreset).toFixed(2));
        }
        renderTreasuryModule(container, tabParams);
      },
    },
    ...ratePresets.map((rp) => h('option', { value: rp.id, selected: rp.id === _inflationRatePreset }, rp.label))
  );

  const adjustTableBody = h('tbody');
  const batchApplyWrap = h('div', { style: { display: 'inline-flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } });

  const buildAdjustRows = () => {
    const ratePct = safeNum(_inflationCustomPct, 0);
    const mult = Math.max(0, 1 + ratePct / 100);
    const computeNewCents = (oldCents) => Math.max(0, Math.round(safeInt(oldCents, 0) * mult));

    if (_inflationAdjustTarget === 'budgets') {
      const globalCap = Math.max(0, safeInt(tr?.monthly_budget_cents, 0));
      const catBudgets = tr?.category_budgets && typeof tr.category_budgets === 'object' ? tr.category_budgets : {};
      const rows = [];
      if (globalCap > 0) {
        rows.push({
          key: '__global__',
          name: trText('Tope Mensual Global', 'Global Monthly Cap'),
          sub: trText('Presupuesto general', 'Overall budget'),
          icon: 'sliders',
          color: '#A78BFA',
          currentCents: globalCap,
          nextCents: computeNewCents(globalCap),
          applyOne: async (nextVal) => {
            await dispatchAction('treasury.config', { monthly_budget_cents: nextVal });
          },
        });
      }
      for (const [catId, rawVal] of Object.entries(catBudgets)) {
        const curVal = Math.max(0, safeInt(rawVal, 0));
        if (curVal <= 0) continue;
        const catMeta = findCategoryByKey(catId, tr);
        rows.push({
          key: catId,
          name: catMeta?.name || catId,
          sub: trText('Tope por categoría', 'Category cap'),
          icon: catMeta?.icon || 'tag',
          color: catMeta?.color || '#38BDF8',
          currentCents: curVal,
          nextCents: computeNewCents(curVal),
          applyOne: async (nextVal) => {
            const nextMap = { ...catBudgets, [catId]: nextVal };
            const shouldBumpGlobal = globalCap > 0 && globalCap < Object.values(nextMap).reduce((s, v) => s + safeInt(v, 0), 0);
            await dispatchAction('treasury.config', {
              category_budgets: nextMap,
              ...(shouldBumpGlobal ? { monthly_budget_cents: Object.values(nextMap).reduce((s, v) => s + safeInt(v, 0), 0) } : {}),
            });
          },
        });
      }
      return {
        rows,
        applyAll: async () => {
          const nextMap = { ...catBudgets };
          for (const r of rows) {
            if (r.key !== '__global__') nextMap[r.key] = r.nextCents;
          }
          const nextGlobal = globalCap > 0 ? computeNewCents(globalCap) : Object.values(nextMap).reduce((s, v) => s + safeInt(v, 0), 0);
          await dispatchAction('treasury.config', {
            monthly_budget_cents: nextGlobal,
            category_budgets: nextMap,
          });
        },
        emptyMsg: trText('No tenés topes de presupuesto configurados todavía.', 'You have no budget caps configured yet.'),
        emptyCtaLabel: trText('Configurar presupuestos', 'Configure budgets'),
        emptyCtaAction: () => openBudgetConfigModal(),
      };
    }

    if (_inflationAdjustTarget === 'goals') {
      const goals = (Array.isArray(tr?.savings_goals) ? tr.savings_goals : []).filter((g) => !g.deleted_at);
      const rows = goals.map((g) => ({
        key: g.id,
        name: g.title || trText('Meta de ahorro', 'Savings goal'),
        sub: trText(`Ahorrado: ${formatMoney(safeInt(g.saved_cents, 0))}`, `Saved: ${formatMoney(safeInt(g.saved_cents, 0))}`),
        icon: 'target',
        color: '#34D399',
        currentCents: Math.max(0, safeInt(g.target_cents, 0)),
        nextCents: computeNewCents(g.target_cents),
        applyOne: async (nextVal) => {
          const nextGoals = (tr.savings_goals || []).map((item) =>
            item.id === g.id ? { ...item, target_cents: nextVal } : item
          );
          await dispatchAction('treasury.config', { savings_goals: nextGoals });
        },
      }));
      return {
        rows,
        applyAll: async () => {
          const byKey = new Map(rows.map((r) => [r.key, r.nextCents]));
          const nextGoals = (tr.savings_goals || []).map((item) =>
            byKey.has(item.id) ? { ...item, target_cents: byKey.get(item.id) } : item
          );
          await dispatchAction('treasury.config', { savings_goals: nextGoals });
        },
        emptyMsg: trText('No tenés metas de ahorro activas para indexar.', 'No active savings goals to index.'),
        emptyCtaLabel: trText('Ir a Presupuestos y Metas', 'Go to Budgets & Goals'),
        emptyCtaAction: () => switchFinanceSubTab('budget', container, tabParams),
      };
    }

    if (_inflationAdjustTarget === 'recurring') {
      const recItems = (Array.isArray(tr?.recurring_items) ? tr.recurring_items : []).filter((r) => !r.deleted_at);
      const rows = recItems.map((r) => {
        const catMeta = findCategoryByKey(r.category, tr);
        return {
          key: r.id,
          name: r.concept || catMeta?.name || trText('Recurrente', 'Recurring'),
          sub: `${r.kind === 'income' ? trText('Ingreso fijo', 'Fixed income') : trText('Gasto fijo', 'Fixed expense')} · ${r.account || ''}`,
          icon: 'repeat',
          color: r.kind === 'income' ? '#34D399' : '#F59E0B',
          currentCents: Math.max(0, safeInt(r.amount_cents, 0)),
          nextCents: computeNewCents(r.amount_cents),
          applyOne: async (nextVal) => {
            const nextRec = (tr.recurring_items || []).map((item) =>
              item.id === r.id ? { ...item, amount_cents: nextVal } : item
            );
            await dispatchAction('treasury.config', { recurring_items: nextRec });
          },
        };
      });
      return {
        rows,
        applyAll: async () => {
          const byKey = new Map(rows.map((r) => [r.key, r.nextCents]));
          const nextRec = (tr.recurring_items || []).map((item) =>
            byKey.has(item.id) ? { ...item, amount_cents: byKey.get(item.id) } : item
          );
          await dispatchAction('treasury.config', { recurring_items: nextRec });
        },
        emptyMsg: trText('No tenés movimientos fijos recurrentes configurados.', 'No recurring fixed items configured.'),
        emptyCtaLabel: trText('Ir al Panel Financiero', 'Go to Financial Hub'),
        emptyCtaAction: () => switchFinanceSubTab('wallet', container, tabParams),
      };
    }

    // obligations
    const obls = (Array.isArray(tr?.obligations) ? tr.obligations : []).filter((o) => !o.deleted_at);
    const rows = obls.map((o) => {
      const catMeta = resolveObligationCatMeta(o);
      return {
        key: o.id,
        name: o.name || getObligationCatLabel(catMeta),
        sub: `${getObligationCatLabel(catMeta)} · ${trText('Vence día', 'Due day')} ${safeInt(o.due_day, 10)}`,
        icon: catMeta.icon || 'receipt',
        color: catMeta.color || '#FBBF24',
        currentCents: Math.max(0, safeInt(o.amount_cents, 0)),
        nextCents: computeNewCents(o.amount_cents),
        applyOne: async (nextVal) => {
          await dispatchAction('treasury.obligation.save', {
            id: o.id,
            name: o.name,
            category: o.category,
            amount_cents: nextVal,
            prev_amount_cents: safeInt(o.amount_cents, 0),
            due_day: safeInt(o.due_day, 10),
            due_date: o.due_date || '',
            account_id: o.account_id || subAccounts[0]?.id || 'Banco',
            status: o.status || 'pending',
            paid_ym: o.paid_ym || '',
            notes: o.notes || '',
          });
        },
      };
    });
    return {
      rows,
      applyAll: async () => {
        for (const row of rows) {
          await row.applyOne(row.nextCents);
        }
      },
      emptyMsg: trText('No tenés boletas en Impuestos y Servicios para ajustar.', 'No bills in Taxes & Bills to adjust.'),
      emptyCtaLabel: trText('Ir a Impuestos y Servicios', 'Go to Taxes & Bills'),
      emptyCtaAction: () => switchFinanceSubTab('obligations', container, tabParams),
    };
  };

  const renderAdjustTable = () => {
    clear(adjustTableBody);
    clear(batchApplyWrap);
    const ratePct = safeNum(_inflationCustomPct, 0);
    const model = buildAdjustRows();

    if (model.rows.length === 0) {
      adjustTableBody.appendChild(
        h(
          'tr',
          null,
          h(
            'td',
            { colSpan: '5', style: { padding: '22px', textAlign: 'center', color: 'var(--text-muted)' } },
            h('div', { style: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '10px' } },
              h('span', null, model.emptyMsg),
              h('button', { type: 'button', class: 'btn btn-sm', onClick: model.emptyCtaAction }, model.emptyCtaLabel)
            )
          )
        )
      );
      return;
    }

    batchApplyWrap.appendChild(
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-primary btn-sm',
          onClick: async () => {
            const ok = await confirmModal({
              title: trText('Ajustar todos por inflación', 'Adjust all by inflation'),
              message: trText(
                `¿Aplicar ${ratePct >= 0 ? '+' : ''}${ratePct.toFixed(1)}% a los ${model.rows.length} ítems listados?`,
                `Apply ${ratePct >= 0 ? '+' : ''}${ratePct.toFixed(1)}% to all ${model.rows.length} listed items?`
              ),
              confirmLabel: trText('Aplicar ajuste', 'Apply adjustment'),
            });
            if (!ok) return;
            try {
              await model.applyAll();
              showToast(
                trText(`Se ajustaron ${model.rows.length} ítems (${ratePct >= 0 ? '+' : ''}${ratePct.toFixed(1)}%).`, `Adjusted ${model.rows.length} items (${ratePct >= 0 ? '+' : ''}${ratePct.toFixed(1)}%).`),
                'success'
              );
            } catch (err) {
              showToast(err?.message || trText('Error al aplicar ajuste.', 'Failed to apply adjustment.'), 'error');
            }
          },
        },
        financeIconSvg('check', 13),
        trText(`Aplicar a todos (${ratePct >= 0 ? '+' : ''}${ratePct.toFixed(1)}%)`, `Apply to all (${ratePct >= 0 ? '+' : ''}${ratePct.toFixed(1)}%)`)
      )
    );

    model.rows.forEach((row) => {
      const deltaCents = row.nextCents - row.currentCents;
      adjustTableBody.appendChild(
        h(
          'tr',
          null,
          h(
            'td',
            null,
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', gap: '9px' } },
              h(
                'span',
                {
                  style: {
                    width: '28px',
                    height: '28px',
                    borderRadius: '8px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    background: 'var(--bg-inset)',
                    border: '1px solid var(--border-hairline)',
                    color: row.color,
                    flexShrink: '0',
                  },
                },
                financeIconSvg(row.icon, 14)
              ),
              h(
                'div',
                { style: { display: 'flex', flexDirection: 'column', gap: '1px' } },
                h('strong', { style: { fontSize: '13px', color: 'var(--text-primary)' } }, row.name),
                h('span', { class: 'sub-hint', style: { fontSize: '11px' } }, row.sub)
              )
            )
          ),
          h('td', { class: 'mono', style: { textAlign: 'right', color: 'var(--text-secondary)', whiteSpace: 'nowrap' } }, formatMoney(row.currentCents)),
          h('td', { class: 'mono', style: { textAlign: 'right', color: ratePct >= 0 ? INK_AMBER : INK_EMERALD, whiteSpace: 'nowrap' } }, `${ratePct >= 0 ? '+' : ''}${ratePct.toFixed(1)}%`),
          h(
            'td',
            { class: 'mono', style: { textAlign: 'right', whiteSpace: 'nowrap' } },
            h('strong', { style: { color: 'var(--text-primary)' } }, formatMoney(row.nextCents)),
            h('div', { style: { fontSize: '10.5px', color: deltaCents >= 0 ? INK_AMBER : INK_EMERALD } }, `${deltaCents >= 0 ? '+' : ''}${formatMoney(deltaCents)}`)
          ),
          h(
            'td',
            { style: { textAlign: 'right', whiteSpace: 'nowrap' } },
            h(
              'button',
              {
                type: 'button',
                class: 'btn btn-ghost btn-sm',
                onClick: async () => {
                  try {
                    await row.applyOne(row.nextCents);
                    showToast(
                      trText(`${row.name} actualizado a ${formatMoney(row.nextCents)}.`, `${row.name} updated to ${formatMoney(row.nextCents)}.`),
                      'success'
                    );
                  } catch (err) {
                    showToast(err?.message || trText('Error al guardar ajuste.', 'Failed to save adjustment.'), 'error');
                  }
                },
              },
              financeIconSvg('check', 12),
              trText('Aplicar', 'Apply')
            )
          )
        )
      );
    });
  };

  inCustomRate.addEventListener('input', () => {
    _inflationRatePreset = 'custom';
    selRatePreset.value = 'custom';
    _inflationCustomPct = safeNum(inCustomRate.value, 0);
    renderAdjustTable();
  });

  renderAdjustTable();

  const targetTabs = [
    { id: 'budgets', label: trText('Presupuestos', 'Budgets'), icon: 'sliders', color: '#A78BFA' },
    { id: 'goals', label: trText('Metas de ahorro', 'Savings Goals'), icon: 'target', color: '#34D399' },
    { id: 'recurring', label: trText('Gastos fijos', 'Fixed Items'), icon: 'repeat', color: '#38BDF8' },
    { id: 'obligations', label: trText('Impuestos y Servicios', 'Taxes & Bills'), icon: 'receipt', color: '#FBBF24' },
  ];

  const adjustSection = h(
    'section',
    { class: 'visual-section-card', style: { gap: '14px' } },
    h(
      'div',
      { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' } },
      h(
        'div',
        null,
        h(
          'div',
          { style: { display: 'inline-flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' } },
          h('span', { style: { color: '#34D399', display: 'inline-flex' } }, financeIconSvg('sliders', 15)),
          h('h3', { style: { margin: '0', fontSize: '15px', fontWeight: '800', color: 'var(--text-primary)' } }, trText('Ajustar Finanzas a la Inflación (1 clic)', 'Adjust Finances for Inflation (1-click)')),
          buildHelpQBtn({
            title: trText('¿Cómo ajustar tus números por inflación?', 'How to adjust your numbers for inflation'),
            explanation: trText(
              'Sirve para no actualizar uno por uno tus límites cuando suben los precios: elige si quieres subir Presupuestos, Metas, Gastos fijos o Boletas, elige un porcentaje (por ejemplo 3% o el último oficial) y previsualiza cómo queda antes de guardar.',
              'Avoid editing limits one by one when prices rise: pick Budgets, Goals, Fixed costs, or Bills, choose a percentage (e.g. 3% or latest official CPI), preview the new numbers, and apply in 1 click.'
            ),
          })
        ),
        h('div', { class: 'sub-hint' }, trText('Previsualizá el impacto antes de guardar cada monto o actualizá todo el bloque.', 'Preview the exact change before saving each item or batch-updating the entire group.'))
      ),
      batchApplyWrap
    ),
    h(
      'div',
      { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' } },
      h(
        'div',
        { style: { display: 'inline-flex', gap: '6px', flexWrap: 'wrap' } },
        ...targetTabs.map((t) =>
          h(
            'button',
            {
              type: 'button',
              class: `fin-subtab-btn${_inflationAdjustTarget === t.id ? ' active' : ''}`,
              onClick: () => {
                _inflationAdjustTarget = t.id;
                renderTreasuryModule(container, tabParams);
              },
            },
            h('span', { style: { color: t.color, display: 'inline-flex' } }, financeIconSvg(t.icon, 13)),
            t.label
          )
        )
      ),
      h(
        'div',
        { style: { display: 'inline-flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
        h('span', { class: 'sub-hint' }, trText('Tasa:', 'Rate:')),
        selRatePreset,
        h(
          'div',
          { style: { display: 'inline-flex', alignItems: 'center', gap: '4px' } },
          inCustomRate,
          h('span', { class: 'mono sub-hint' }, '%')
        )
      )
    ),
    h(
      'div',
      { class: 'treasury-table-wrap', style: { overflowX: 'auto' } },
      h(
        'table',
        { class: 'tx-table' },
        h(
          'thead',
          null,
          h(
            'tr',
            null,
            h('th', null, trText('Ítem', 'Item')),
            h('th', { style: { textAlign: 'right' } }, trText('Actual', 'Current')),
            h('th', { style: { textAlign: 'right' } }, trText('Ajuste %', 'Rate %')),
            h('th', { style: { textAlign: 'right' } }, trText('Nuevo Sugerido', 'Adjusted')),
            h('th', { style: { textAlign: 'right' } }, trText('Acción', 'Action'))
          )
        ),
        adjustTableBody
      )
    )
  );

  const budgetVsInflationNode = buildBudgetVsInflationCard({
    tr,
    formatMoney,
    cumFactor: 1 + yoyPct / 100,
    cumMonths: 12,
    latestPct: latestMonthlyPct,
    onAdjustBudgets: () => {
      _inflationAdjustTarget = 'budgets';
      _inflationRatePreset = 'latest';
      renderTreasuryModule(container, tabParams);
    },
    onConfigureBudgets: () => switchFinanceSubTab('budget', container, tabParams),
  });

  const sectorEvolutionNode = buildSectorEvolutionChartCard({
    sectors: sortedSectors,
    rawHistory,
    activeSectorId: _inflationSectorChartId,
    onSelectSector: (secId) => {
      _inflationSectorChartId = secId;
      renderTreasuryModule(container, tabParams);
    },
  });

  const salaryVsInflationNode = buildSalaryVsInflationCard({
    tr,
    rawHistory,
    formatMoney,
    onOpenPayslip: () => openPayslipCalculatorModal({ defaultAccountId: subAccounts[0]?.id || 'Banco' }),
  });

  const personalIpcNode = buildPersonalIpcChartCard({ tr, rawHistory });

  const infBlocks = organizeFoldableFinanceBlocks(
    [
      { id: 'inf_summary', slot: 'top', icon: 'percent', color: '#FB923C', title: trText('Resumen IPC (API)', 'CPI Summary (API)'), kpi: `${latestMonthlyPct.toFixed(1)}%`, node: headerCard },
      { id: 'inf_personal_ipc', fullWidth: true, icon: 'activity', color: '#7C5CFF', title: trText('Mi IPC Personal Real (Despensa)', 'My Real Personal CPI (Pantry)'), node: personalIpcNode },
      { id: 'inf_salary_progress', fullWidth: true, icon: 'trending', color: '#34D399', title: trText('Cruce Sueldo Neto vs. Inflación', 'Net Salary vs. Inflation'), node: salaryVsInflationNode },
      { id: 'inf_budget_progress', icon: 'target', color: '#38BDF8', title: trText('Tu Presupuesto vs. Inflación', 'Your Budget vs. Inflation'), node: budgetVsInflationNode },
      { id: 'inf_sector_evo', icon: 'trending-up', color: '#FB923C', title: trText('Evolución Mensual por Sector (INDEC)', 'Monthly Evolution by Sector (INDEC)'), node: sectorEvolutionNode },
      { node: analyticsGrid, fullWidth: true },
      { id: 'inf_adjust', fullWidth: true, icon: 'sliders', color: '#34D399', title: trText('Ajuste en 1 clic', '1-click Adjustment'), node: adjustSection },
    ],
    () => renderTreasuryModule(container, tabParams),
    { leftIds: ['inf_budget_progress'], rightIds: ['inf_sector_evo'] }
  );

  return h(
    'div',
    { style: { display: 'flex', flexDirection: 'column', gap: '16px' } },
    ...infBlocks
  );
}

function buildFinanceBentoDashboard({
  tr,
  subAccounts,
  accountBalances = {},
  accountScopedTx,
  scopedLiquidityCents,
  scopedMonthIncome,
  scopedMonthExpense,
  scopedMonthNet,
  scopedPortfolioCents,
  fixedExpenseMonthly,
  pendingInstallmentsMonthly,
  scopedRecurring = [],
  scopedInstallments,
  classifiedIncome = null,
  activeObls = [],
  anchorYm = '',
  isReligious = false,
  formatMoney,
  onNewTx,
  onSelectAccount,
  onOpenPayslip,
  onOpenDailyCashflow,
  onOpenGoalsModal,
  onOpenBudgets,
  onOpenDebts = null,
  onOpenBills = null,
  onRefresh,
}) {
  const ct = getActiveChartTheme();
  const safeTx = Array.isArray(accountScopedTx) ? accountScopedTx.filter((t) => !t.deleted_at && t.kind !== 'transfer') : [];
  const todayYm = todayIsoDate().slice(0, 7);
  const expCats = getExpenseCategories(tr);
  const monthNamesEs = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  const monthNamesEn = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  // Construir serie real de últimos 8 meses
  const monthsSeries = [];
  const nowD = new Date();
  for (let off = -7; off <= 0; off++) {
    const d = new Date(nowD.getFullYear(), nowD.getMonth() + off, 1);
    const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const lbl = (isEn() ? monthNamesEn : monthNamesEs)[d.getMonth()];
    monthsSeries.push({ ym, label: lbl, income: 0, expense: 0 });
  }
  const byYm = new Map(monthsSeries.map((m) => [m.ym, m]));
  for (const tx of safeTx) {
    const bucket = byYm.get(String(tx.date || '').slice(0, 7));
    if (!bucket) continue;
    if (tx.kind === 'income') bucket.income += safeInt(tx.amount_cents, 0);
    else if (isRealConsumptionExpense(tx)) bucket.expense += safeInt(tx.amount_cents, 0);
  }
  const prevMonthBucket = monthsSeries[monthsSeries.length - 2] || { income: 0, expense: 0 };
  const incDeltaPct = prevMonthBucket.income > 0 ? Math.round(((scopedMonthIncome - prevMonthBucket.income) / prevMonthBucket.income) * 100) : null;
  const expDeltaPct = prevMonthBucket.expense > 0 ? Math.round(((scopedMonthExpense - prevMonthBucket.expense) / prevMonthBucket.expense) * 100) : null;

  const budgetCap = Math.max(safeInt(tr.monthly_budget_cents, 0), scopedMonthIncome, 1);
  const budgetLoadPct = scopedMonthIncome > 0 || safeInt(tr.monthly_budget_cents, 0) > 0
    ? Math.min(100, Math.round((scopedMonthExpense / budgetCap) * 100))
    : 0;

  const dashboardRootRef = { el: null };
  const bindTooltipEvents = (targetEl, labelFn) => {
    targetEl.addEventListener('mouseenter', (ev) => showTooltip(labelFn(), ev.clientX, ev.clientY));
    targetEl.addEventListener('mousemove', (ev) => moveTooltip(ev.clientX, ev.clientY));
    targetEl.addEventListener('mouseleave', () => hideTooltip());
  };
  const selectBentoCard = (chartId) => {
    _selectedBentoChartId = chartId;
    const root = dashboardRootRef.el;
    if (!root) return;
    root.querySelectorAll('.fin-bento-card[data-bento-chart-id]').forEach((el) => {
      el.classList.toggle('is-chart-selected', el.dataset.bentoChartId === chartId);
    });
  };
  const openExpandedBentoModal = (title, helpCfg, buildBigBody) => {
    openModal({
      title,
      wide: true,
      body: h(
        'div',
        { class: 'fin-bento-expanded-modal' },
        helpCfg?.explanation ? h('p', { class: 'sub-hint', style: { margin: '0', lineHeight: '1.5' } }, helpCfg.explanation) : null,
        buildBigBody(),
        helpCfg?.formula
          ? h(
              'div',
              {
                class: 'fin-bento-expanded-stat mono',
                style: { fontSize: '12px', color: 'var(--text-secondary)' },
              },
              helpCfg.formula
            )
          : null
      ),
      footer: [
        h(
          'button',
          { type: 'button', class: 'btn btn-primary btn-sm', onClick: () => closeModal() },
          trText('Cerrar', 'Close')
        ),
      ],
    });
  };
  const buildCardHeader = (chartId, title, helpCfg, buildExpandedBody, ...extraRight) =>
    h(
      'div',
      { class: 'fin-bento-head' },
      h('span', { class: 'fin-bento-title' }, title),
      h(
        'div',
        { class: 'fin-bento-head-actions' },
        ...extraRight.filter(Boolean),
        buildHelpQBtn(helpCfg),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-ghost btn-xs fin-bento-expand-btn',
            'data-bento-expand': chartId,
            title: trText('Agrandar gráfico e inspeccionar detalle', 'Expand chart & inspect details'),
            onClick: (ev) => {
              ev.stopPropagation();
              selectBentoCard(chartId);
              openExpandedBentoModal(title, helpCfg, buildExpandedBody);
            },
          },
          financeIconSvg('maximize', 12),
          trText('Ampliar', 'Expand')
        )
      )
    );
  const attachSelectionProps = (chartId, attrs = {}) => ({
    ...attrs,
    class: `${attrs.class || 'fin-bento-card'}${_selectedBentoChartId === chartId ? ' is-chart-selected' : ''}`,
    dataset: { ...(attrs.dataset || {}), bentoChartId: chartId, chartThemeStyle: ct.style },
    onClick: (ev) => {
      if (ev.target.closest('button, a, input, select')) return;
      selectBentoCard(chartId);
    },
  });

  // 1. Hero Saldo Disponible (Findexa Left Column Top: Saldo + Botones + Mis Billeteras 2x2 + Mini Curva)
  const heroPtsData = monthsSeries.slice(-6);
  const heroPts = heroPtsData.map((m) => m.income - m.expense);
  const heroMin = Math.min(0, ...heroPts);
  const heroMax = Math.max(100, ...heroPts);
  const heroSpan = Math.max(1, heroMax - heroMin);
  const hx = (i) => 8 + (i / Math.max(1, heroPts.length - 1)) * 224;
  const hy = (v) => 38 - ((v - heroMin) / heroSpan) * 28;
  let heroLineD = `M ${hx(0).toFixed(1)} ${hy(heroPts[0] || 0).toFixed(1)}`;
  for (let i = 1; i < heroPts.length; i++) {
    const x0 = hx(i - 1);
    const y0 = hy(heroPts[i - 1]);
    const x1 = hx(i);
    const y1 = hy(heroPts[i]);
    const cx = ((x0 + x1) / 2).toFixed(1);
    heroLineD += ` C ${cx} ${y0.toFixed(1)}, ${cx} ${y1.toFixed(1)}, ${x1.toFixed(1)} ${y1.toFixed(1)}`;
  }
  const heroAreaD = `${heroLineD} L 232 42 L 8 42 Z`;
  const heroGradId = nextSvgId('bentoHeroArea');

  const ringR = 20;
  const ringC = 2 * Math.PI * ringR;
  const ringOffset = ringC * (1 - budgetLoadPct / 100);
  const heroRingSvg = svg(
    'svg',
    { width: '50', height: '50', viewBox: '0 0 52 52', class: 'aegis-live-ring', role: 'img', 'aria-label': `${budgetLoadPct}%` },
    svg('circle', { cx: '26', cy: '26', r: String(ringR), fill: 'none', stroke: 'currentColor', 'stroke-opacity': '0.18', 'stroke-width': '5' }),
    svg('circle', {
      cx: '26',
      cy: '26',
      r: String(ringR),
      fill: 'none',
      stroke: ct.primary,
      'stroke-width': '5',
      'stroke-linecap': 'round',
      'stroke-dasharray': ringC.toFixed(1),
      'stroke-dashoffset': ringOffset.toFixed(1),
      transform: 'rotate(-90 26 26)',
    }),
    svg('text', { x: '26', y: '30', 'text-anchor': 'middle', fill: 'currentColor', 'font-size': '10.5', 'font-weight': '800' }, `${budgetLoadPct}%`)
  );
  bindTooltipEvents(heroRingSvg, () => `${trText('Carga presupuestaria:', 'Budget load:')} ${budgetLoadPct}% (${formatMoney(scopedMonthExpense)} / ${formatMoney(budgetCap)})`);

  const heroHelp = {
    title: trText('Saldo Disponible y Mis Billeteras', 'Available Balance & My Wallets'),
    icon: 'wallet',
    explanation: trText(
      'Concentra tu saldo líquido total, accesos de registro rápido, tus cuentas activas (clic para filtrar todo el tablero) y la curva neta de 6 meses.',
      'Centralizes liquid balance, quick entry triggers, active accounts (click any wallet to filter the entire board), and your 6-month net curve.'
    ),
    formula: `${trText('Liquidez:', 'Cash:')} ${formatMoney(scopedLiquidityCents)} · ${trText('Ingresos mes:', 'Monthly inflow:')} ${formatMoney(scopedMonthIncome)}`,
  };
  const heroDots = heroPtsData.map((m, i) => {
    const net = m.income - m.expense;
    const dot = svg('circle', {
      class: 'fin-bento-dot-hover',
      cx: hx(i).toFixed(1),
      cy: hy(net).toFixed(1),
      r: '3.2',
      fill: ct.primary,
      stroke: 'var(--bg-canvas)',
      'stroke-width': '1.5',
    });
    bindTooltipEvents(dot, () => `${m.label}: ${trText('Neto', 'Net')} ${net >= 0 ? '+' : ''}${formatMoney(net)}`);
    return dot;
  });

  const walletsMiniGrid = h(
    'div',
    { class: 'fin-bento-wallets-section' },
    h(
      'div',
      { class: 'fin-bento-wallets-head' },
      h('span', { class: 'fin-bento-wallets-lbl' }, trText('Mis Billeteras', 'My Wallets')),
      _selectedAccountFilter !== 'all'
        ? h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost btn-xs',
              onClick: (ev) => {
                ev.stopPropagation();
                if (typeof onSelectAccount === 'function') onSelectAccount('all');
              },
            },
            trText('Ver todas', 'All wallets')
          )
        : h('span', { class: 'mono sub-hint', style: { fontSize: '10.5px' } }, `${subAccounts.length} ${trText('activas', 'active')}`)
    ),
    h(
      'div',
      { class: 'fin-bento-wallets-2x2' },
      ...subAccounts.slice(0, 4).map((acc, idx) => {
        const bal = safeInt(accountBalances[acc.id], 0);
        const col = resolveChartCategoryColor(acc.id, acc.color, idx, ct);
        const isSel = _selectedAccountFilter === acc.id;
        return h(
          'button',
          {
            type: 'button',
            class: `fin-bento-wallet-tile${isSel ? ' is-selected' : ''}`,
            title: trText(`Filtrar tablero por ${acc.name}`, `Filter dashboard by ${acc.name}`),
            onClick: (ev) => {
              ev.stopPropagation();
              if (typeof onSelectAccount === 'function') onSelectAccount(isSel ? 'all' : acc.id);
            },
          },
          h(
            'div',
            { class: 'fin-bento-wallet-top' },
            h('span', { class: 'fin-bento-wallet-dot', style: { background: col } }),
            h('span', { class: 'fin-bento-wallet-name' }, acc.name)
          ),
          h('strong', { class: 'fin-bento-wallet-bal mono' }, formatMoney(bal)),
          h('span', { class: 'fin-bento-wallet-state', style: { color: bal >= 0 ? ct.income : ct.expense } }, bal >= 0 ? trText('Activa', 'Active') : trText('Negativa', 'Negative'))
        );
      })
    )
  );

  const heroCard = h(
    'article',
    attachSelectionProps('balance', { class: 'fin-bento-card fin-bento-hero-card', 'data-fin-bento-hero': '1' }),
    buildCardHeader(
      'balance',
      trText('Saldo Disponible', 'Available Balance'),
      heroHelp,
      () =>
        h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
          h(
            'div',
            { class: 'fin-bento-expanded-stats' },
            h('div', { class: 'fin-bento-expanded-stat' }, h('span', { class: 'sub-hint' }, trText('Liquidez Hoy', 'Cash Today')), h('strong', { class: 'mono', style: { fontSize: '20px' } }, formatMoney(scopedLiquidityCents))),
            h('div', { class: 'fin-bento-expanded-stat' }, h('span', { class: 'sub-hint' }, trText('Ingresos del Mes', 'Monthly Inflow')), h('strong', { class: 'mono', style: { fontSize: '20px', color: ct.income } }, formatMoney(scopedMonthIncome))),
            h('div', { class: 'fin-bento-expanded-stat' }, h('span', { class: 'sub-hint' }, trText('Carga Presupuestaria', 'Budget Load')), h('strong', { class: 'mono', style: { fontSize: '20px', color: ct.primary } }, `${budgetLoadPct}%`))
          ),
          svg(
            'svg',
            { viewBox: '0 0 240 62', width: '100%', height: '160', style: 'display:block;overflow:visible;' },
            svg('path', { d: heroAreaD, fill: ct.primary, 'fill-opacity': '0.20' }),
            svg('path', { d: heroLineD, class: 'fin-bento-anim-line aegis-live-spline', fill: 'none', stroke: ct.primary, 'stroke-width': ct.strokeWidth, 'stroke-linecap': 'round' }),
            ...heroPtsData.map((m, i) => svg('text', { x: hx(i).toFixed(1), y: '56', 'text-anchor': 'middle', fill: 'var(--text-muted)', 'font-size': '8.5' }, m.label))
          )
        )
    ),
    h(
      'div',
      { class: 'fin-bento-balance-row' },
      h(
        'div',
        { class: 'fin-bento-balance-text' },
        h('div', { class: 'fin-bento-big-amount mono aegis-count-up' }, formatMoney(scopedLiquidityCents)),
        h(
          'div',
          { class: 'fin-bento-muted', style: { fontSize: '11.5px', marginTop: '3px', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
          h('span', { class: 'fin-bento-delta-pill', style: { color: scopedMonthNet >= 0 ? ct.income : ct.expense } }, `${scopedMonthNet >= 0 ? '+' : ''}${formatMoney(scopedMonthNet)}`),
          h('span', null, trText('neto del mes', 'monthly net'))
        )
      ),
      h('div', { class: 'fin-hero-visual-cluster' }, heroRingSvg)
    ),
    h(
      'div',
      { class: 'fin-bento-hero-cta-row' },
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-primary btn-sm fin-bento-hero-btn-primary',
          onClick: (ev) => {
            ev.stopPropagation();
            if (typeof onNewTx === 'function') onNewTx();
          },
        },
        iconSvg('plus', 13),
        trText('Nuevo movimiento', 'New entry')
      )
    ),
    walletsMiniGrid,
    (() => {
      const nw = computeNetWorthSummary({
        tr,
        liquidCents: scopedLiquidityCents,
        portfolioCents: scopedPortfolioCents,
        obligations: activeObls,
        installments: scopedInstallments,
        resolveDueState: (o) => resolveObligationDueState(o),
      });
      const hasDebtOrBills = nw.liabilitiesCents > 0 || nw.pendingBillsCents > 0;
      if (!hasDebtOrBills && nw.portfolioCents <= 0) return null;
      return h(
        'div',
        {
          'data-fin-networth-strip': '1',
          style: {
            display: 'flex',
            flexWrap: 'wrap',
            gap: '6px',
            alignItems: 'center',
            padding: '7px 10px',
            borderRadius: '10px',
            background: 'var(--bg-inset)',
            border: '1px solid var(--border-hairline)',
            fontSize: '11.5px',
          },
        },
        h(
          'span',
          { class: 'mono', style: { fontWeight: '700', color: nw.netWorthCents >= 0 ? ct.income : ct.expense } },
          `${trText('Patrimonio Neto:', 'Net Worth:')} ${formatMoney(nw.netWorthCents)}`
        ),
        nw.liabilitiesCents > 0
          ? h(
              'button',
              {
                type: 'button',
                class: 'tag tag-red mono',
                style: { cursor: 'pointer', border: 'none' },
                title: trText('Ir a Deudas y Préstamos para ver detalle', 'Open Debts & Loans'),
                onClick: (ev) => {
                  ev.stopPropagation();
                  if (typeof onOpenDebts === 'function') onOpenDebts();
                },
              },
              `${trText('Pasivos:', 'Debts:')} −${formatMoney(nw.liabilitiesCents)}`
            )
          : h('span', { class: 'tag tag-emerald' }, trText('Sin deudas', 'No debts')),
        nw.pendingBillsCents > 0
          ? h(
              'button',
              {
                type: 'button',
                class: 'tag tag-amber mono',
                style: { cursor: 'pointer', border: 'none' },
                title: trText('Ver boletas y servicios pendientes', 'View pending bills'),
                onClick: (ev) => {
                  ev.stopPropagation();
                  if (typeof onOpenBills === 'function') onOpenBills();
                },
              },
              `${nw.pendingBillsCount} ${trText('boleta(s):', 'bill(s):')} ${formatMoney(nw.pendingBillsCents)}`
            )
          : null
      );
    })(),
    svg(
      'svg',
      { viewBox: '0 0 240 44', width: '100%', height: '42', style: 'display:block;overflow:visible;' },
      svg(
        'defs',
        null,
        svg(
          'linearGradient',
          { id: heroGradId, x1: '0', y1: '0', x2: '0', y2: '1' },
          svg('stop', { offset: '0%', 'stop-color': ct.primary, 'stop-opacity': String(ct.areaOpacity) }),
          svg('stop', { offset: '100%', 'stop-color': ct.primary, 'stop-opacity': '0' })
        )
      ),
      svg('path', { d: heroAreaD, fill: `url(#${heroGradId})` }),
      svg('path', { d: heroLineD, class: 'fin-bento-anim-line aegis-live-spline', fill: 'none', stroke: ct.primary, 'stroke-width': ct.strokeWidth, 'stroke-linecap': 'round' }),
      ...heroDots
    )
  );

  // Twin Findexa KPI cards (Right Top: Ingresos & Gastos)
  const kpiTwinRow = h(
    'div',
    { class: 'fin-bento-kpi-twin' },
    h(
      'article',
      { class: 'fin-bento-card fin-bento-kpi-card', 'data-chart-theme-style': ct.style },
      h(
        'div',
        { class: 'fin-bento-head' },
        h('span', { class: 'fin-bento-title' }, trText('Ingresos del Mes', 'Monthly Income')),
        buildHelpQBtn({
          title: trText('Ingresos del Mes', 'Monthly Income'),
          icon: 'trending',
          explanation: trText('Suma total de entradas de dinero registradas en el mes actual (sin transferencias internas).', 'Total inflows logged in the current month (excluding internal transfers).'),
        })
      ),
      h('strong', { class: 'fin-bento-kpi-val mono aegis-count-up', style: { color: ct.income } }, formatMoney(scopedMonthIncome)),
      h(
        'div',
        { class: 'fin-bento-kpi-foot' },
        incDeltaPct !== null
          ? h('span', { class: 'fin-bento-delta-pill', style: { color: incDeltaPct >= 0 ? ct.income : ct.expense } }, `${incDeltaPct >= 0 ? '▲' : '▼'} ${Math.abs(incDeltaPct)}%`)
          : null,
        h('span', { class: 'sub-hint' }, trText('vs mes anterior', 'vs last month'))
      )
    ),
    h(
      'article',
      { class: 'fin-bento-card fin-bento-kpi-card', 'data-chart-theme-style': ct.style },
      h(
        'div',
        { class: 'fin-bento-head' },
        h('span', { class: 'fin-bento-title' }, trText('Gastos del Mes', 'Monthly Expenses')),
        buildHelpQBtn({
          title: trText('Gastos del Mes', 'Monthly Expenses'),
          icon: 'receipt',
          explanation: trText('Total de egresos y compras registradas durante el mes vigente.', 'Total expenses and purchases logged during the current month.'),
        })
      ),
      h('strong', { class: 'fin-bento-kpi-val mono aegis-count-up', style: { color: ct.expense } }, formatMoney(scopedMonthExpense)),
      h(
        'div',
        { class: 'fin-bento-kpi-foot' },
        expDeltaPct !== null
          ? h('span', { class: 'fin-bento-delta-pill', style: { color: expDeltaPct <= 0 ? ct.income : ct.expense } }, `${expDeltaPct > 0 ? '▲' : '▼'} ${Math.abs(expDeltaPct)}%`)
          : null,
        h('span', { class: 'sub-hint' }, trText('vs mes anterior', 'vs last month'))
      )
    )
  );

  // 2. Metas de Ahorro (Findexa: My Savings Plan)
  const rawGoals = Array.isArray(tr.savings_goals) ? tr.savings_goals.filter((g) => !g.deleted_at) : [];
  const totalSavedGoals = rawGoals.reduce((s, g) => s + safeInt(g.saved_cents, 0), 0);
  const totalTargetGoals = rawGoals.reduce((s, g) => s + Math.max(1, safeInt(g.target_cents, 0)), 0);
  const globalGoalsPct = rawGoals.length > 0 ? Math.min(100, Math.round((totalSavedGoals / Math.max(1, totalTargetGoals)) * 100)) : 0;

  const goalsHelp = {
    title: trText('Metas de Ahorro', 'Savings Goals'),
    icon: 'target',
    explanation: trText(
      'Seguimiento visual de tus alcancías u objetivos de ahorro personales con avance acumulado vs tu objetivo.',
      'Visual tracker for your personal savings goals showing progress vs target.'
    ),
    formula: `${trText('Ahorrado total:', 'Saved total:')} ${formatMoney(totalSavedGoals)} / ${formatMoney(totalTargetGoals)} (${globalGoalsPct}%)`,
  };
  const goalsCard = h(
    'article',
    attachSelectionProps('goals', { class: 'fin-bento-card fin-bento-card-grow', 'data-fin-bento-goals': '1' }),
    buildCardHeader(
      'goals',
      trText('Metas de Ahorro', 'Savings Goals'),
      goalsHelp,
      () =>
        h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: '10px' } },
          ...rawGoals.map((g, idx) => {
            const tgt = Math.max(1, safeInt(g.target_cents, 0));
            const sv = Math.max(0, safeInt(g.saved_cents, 0));
            const pct = Math.min(100, Math.round((sv / tgt) * 100));
            const barTone = getChartSeriesColor(idx, ct);
            return h(
              'div',
              { class: 'fin-bento-expanded-stat' },
              h('div', { class: 'fin-bento-goal-meta' }, h('strong', null, g.title || trText('Meta', 'Goal')), h('span', { class: 'mono' }, `${formatMoney(sv)} / ${formatMoney(tgt)} (${pct}%)`)),
              h('div', { class: 'fin-bento-thin-track', style: { height: '9px' } }, h('div', { class: 'fin-bento-thin-fill', style: { width: `${pct}%`, background: barTone } }))
            );
          }),
          h('button', { type: 'button', class: 'btn btn-primary btn-sm', onClick: () => { closeModal(); onOpenGoalsModal(); } }, trText('Editar o sumar metas', 'Edit or add goals'))
        ),
      h('span', { class: 'mono', style: { fontSize: '12px', fontWeight: '700', color: ct.primary } }, `${globalGoalsPct}%`)
    ),
    rawGoals.length > 0
      ? h(
          'div',
          { class: 'fin-bento-goal-list' },
          ...rawGoals.slice(0, 3).map((g, idx) => {
            const tgt = Math.max(1, safeInt(g.target_cents, 0));
            const sv = Math.max(0, safeInt(g.saved_cents, 0));
            const pct = Math.min(100, Math.round((sv / tgt) * 100));
            const barTone = getChartSeriesColor(idx, ct);
            const rowEl = h(
              'div',
              { class: 'fin-bento-goal-row' },
              h(
                'div',
                { class: 'fin-bento-goal-meta' },
                h('span', { style: { fontWeight: '600', color: 'var(--text-primary)' } }, g.title || trText('Meta', 'Goal')),
                h('span', { class: 'mono sub-hint' }, `${formatMoney(sv)} / ${formatMoney(tgt)} (${pct}%)`)
              ),
              h('div', { class: 'fin-bento-thin-track' }, h('div', { class: 'fin-bento-thin-fill', style: { width: `${pct}%`, background: barTone } }))
            );
            bindTooltipEvents(rowEl, () => `${g.title || trText('Meta', 'Goal')}: ${pct}% (${trText('Falta', 'Left')}: ${formatMoney(Math.max(0, tgt - sv))})`);
            return rowEl;
          })
        )
      : h(
          'div',
          { class: 'fin-bento-goal-list' },
          h('span', { class: 'sub-hint' }, trText('Todavía no cargaste metas de ahorro.', 'No savings goals added yet.')),
          h(
            'button',
            { type: 'button', class: 'btn btn-soft btn-xs', onClick: (e) => { e.stopPropagation(); onOpenGoalsModal(); } },
            financeIconSvg('target', 12),
            trText('Configurar Metas', 'Configure Goals')
          )
        )
  );

  // 3. Findexa Overview (Flujo Mensual con barras themed + callout flotante en el mes activo)
  const maxInflow = Math.max(1000, ...monthsSeries.map((m) => m.income));
  const barSvgW = 420;
  const barSvgH = 158;
  const barSlotW = barSvgW / monthsSeries.length;
  const buildInflowSvg = (svgH = 158) => {
    const gActiveId = nextSvgId('bentoBarActive');
    const gIdleId = nextSvgId('bentoBarIdle');
    const shapes = [
      svg(
        'defs',
        null,
        svg(
          'linearGradient',
          { id: gActiveId, x1: '0', y1: '0', x2: '0', y2: '1' },
          svg('stop', { offset: '0%', 'stop-color': ct.primaryTop }),
          svg('stop', { offset: '55%', 'stop-color': ct.primary }),
          svg('stop', { offset: '100%', 'stop-color': ct.primaryBot })
        ),
        svg(
          'linearGradient',
          { id: gIdleId, x1: '0', y1: '0', x2: '0', y2: '1' },
          svg('stop', { offset: '0%', 'stop-color': ct.mutedBarTop }),
          svg('stop', { offset: '100%', 'stop-color': ct.mutedBarBot })
        )
      ),
      ...[34, 66, 98].map((gy) =>
        svg('line', { x1: '10', y1: String(gy), x2: String(barSvgW - 10), y2: String(gy), stroke: 'var(--border-hairline)', 'stroke-dasharray': ct.gridDash, 'stroke-width': '1' })
      ),
    ];
    let floatingBadge = null;
    monthsSeries.forEach((m, idx) => {
      const isActive = _bentoMonthHighlight ? m.ym === _bentoMonthHighlight : (m.ym === todayYm || idx === monthsSeries.length - 1);
      const hPx = m.income > 0 ? Math.max(14, Math.round((m.income / maxInflow) * 98)) : 10;
      const x = idx * barSlotW + (barSlotW - 26) / 2;
      const y = 128 - hPx;
      shapes.push(
        svg('ellipse', { cx: (x + 13).toFixed(1), cy: '130', rx: '12', ry: '2.4', fill: isActive ? ct.primary : '#020617', 'fill-opacity': isActive ? '0.28' : '0.14' })
      );
      const rectEl = svg('rect', {
        class: 'fin-bento-anim-bar',
        style: `cursor:pointer;animation-delay:${idx * 35}ms;`,
        x: x.toFixed(1),
        y: String(y),
        width: '26',
        height: String(hPx),
        rx: ct.barRx,
        fill: isActive ? `url(#${gActiveId})` : `url(#${gIdleId})`,
        stroke: isActive ? ct.primaryTop : 'transparent',
        'stroke-width': isActive ? '1' : '0',
      });
      bindTooltipEvents(rectEl, () => `${m.label} (${m.ym}): +${formatMoney(m.income)} · -${formatMoney(m.expense)}`);
      rectEl.addEventListener('click', (ev) => {
        ev.stopPropagation();
        _bentoMonthHighlight = _bentoMonthHighlight === m.ym ? '' : m.ym;
        showToast(`${m.label}: +${formatMoney(m.income)} (${trText('Neto', 'Net')} ${formatMoney(m.income - m.expense)})`, 'info', 2000);
        selectBentoCard('inflow');
      });
      shapes.push(rectEl);
      if (isActive) {
        const badgeX = Math.max(54, Math.min(barSvgW - 58, x + 13));
        const badgeY = Math.max(16, y - 14);
        floatingBadge = svg(
          'g',
          { class: 'fin-bento-floating-badge', style: 'pointer-events:none;' },
          svg('circle', { cx: (x + 13).toFixed(1), cy: String(y), r: '4', fill: '#FFFFFF', stroke: ct.primary, 'stroke-width': '2' }),
          svg('rect', { x: (badgeX - 46).toFixed(1), y: String(badgeY - 12), width: '92', height: '20', rx: '7', fill: 'var(--bg-elevated)', stroke: ct.primary, 'stroke-width': '1' }),
          svg('text', { x: badgeX.toFixed(1), y: String(badgeY + 1.5), 'text-anchor': 'middle', fill: 'var(--text-primary)', 'font-size': '9.5', 'font-weight': '800', 'font-family': 'var(--font-mono)' }, formatMoney(m.income))
        );
      }
      shapes.push(
        svg(
          'text',
          { x: (x + 13).toFixed(1), y: '148', 'text-anchor': 'middle', fill: isActive ? 'var(--text-primary)' : 'var(--text-muted)', 'font-size': '10', 'font-weight': isActive ? '700' : '500' },
          m.label
        )
      );
    });
    if (floatingBadge) shapes.push(floatingBadge);
    return svg('svg', { viewBox: `0 0 ${barSvgW} ${barSvgH}`, width: '100%', height: String(svgH), style: 'display:block;' }, ...shapes);
  };

  const inflowHelp = {
    title: trText('Resumen de Ingresos (8 Meses)', 'Income Overview (8 Months)'),
    icon: 'trending',
    explanation: trText(
      'Compara tus entradas de dinero mes a mes en los últimos 8 meses. Pasa el mouse por cualquier barra para ver ingresos y salidas de ese mes, o haz clic para resaltarlo.',
      'Compares monthly cash inflows over the last 8 months. Hover any bar for inflow vs outflow details or click to highlight.'
    ),
    formula: `${trText('Mes actual:', 'Current month:')} +${formatMoney(scopedMonthIncome)}`,
  };
  const buildInflowCanvas = (chartH = 186) =>
    buildEChartBars({
      labels: monthsSeries.map((m) => m.label),
      series: [
        {
          name: trText('Ingresos', 'Income'),
          colorTop: ct.primaryTop || ct.primary,
          colorBot: ct.primaryBot || ct.primary,
          data: monthsSeries.map((m) => m.income),
        },
      ],
      activeIndex: Math.max(0, monthsSeries.length - 1),
      height: chartH,
      valueFormatter: (v) => formatMoney(v),
      axisFormatter: (v) => formatCompactAxis(v),
      ariaLabel: trText('Ingresos y Flujo Mensual', 'Monthly Inflow & Cash Flow'),
      theme: ct,
    });

  const inflowCard = h(
    'article',
    attachSelectionProps('inflow', { class: 'fin-bento-card fin-bento-card-grow', 'data-fin-bento-inflow': '1' }),
    buildCardHeader(
      'inflow',
      trText('Ingresos y Flujo Mensual', 'Monthly Inflow & Cash Flow'),
      inflowHelp,
      () =>
        h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
          typeof window !== 'undefined' && window.echarts ? buildInflowCanvas(310) : buildInflowSvg(230),
          h(
            'div',
            { class: 'fin-bento-expanded-stats' },
            ...monthsSeries.slice(-4).map((m) =>
              h('div', { class: 'fin-bento-expanded-stat' }, h('span', { class: 'sub-hint' }, `${m.label} (${m.ym})`), h('strong', { class: 'mono', style: { color: ct.income } }, `+${formatMoney(m.income)}`), h('span', { class: 'mono sub-hint' }, `-${formatMoney(m.expense)}`))
            )
          )
        ),
      h('span', { class: 'mono', style: { fontSize: '12.5px', fontWeight: '700', color: ct.income } }, formatMoney(scopedMonthIncome))
    ),
    typeof window !== 'undefined' && window.echarts ? buildInflowCanvas(186) : buildInflowSvg(156)
  );

  // 4. Presupuesto 50/30/20 (Donut + Barras + Neto)
  const alloc503020 = compute503020Allocation(Math.max(scopedMonthIncome, safeInt(tr.monthly_budget_cents, 0)), expCats);
  const spentBuckets = { needs: 0, wants: 0, savings: 0 };
  for (const tx of safeTx) {
    if (tx.kind !== 'expense' || !String(tx.date || '').startsWith(todayYm)) continue;
    const catId = resolveTxBucketId(tx, tr);
    const catObj = expCats.find((c) => c.id === catId) || { id: catId, name: catId };
    const bKey = classifyCategory503020Bucket(catObj);
    spentBuckets[bKey] = (spentBuckets[bKey] || 0) + safeInt(tx.amount_cents, 0);
  }
  const bucketRows = [
    { key: 'needs', label: trText('Necesidades 50%', 'Needs 50%'), target: alloc503020.targets.needs, spent: spentBuckets.needs, color: ct.primary },
    { key: 'wants', label: trText('Estilo 30%', 'Wants 30%'), target: alloc503020.targets.wants, spent: spentBuckets.wants, color: ct.warning },
    { key: 'savings', label: trText('Ahorro 20%', 'Savings 20%'), target: alloc503020.targets.savings, spent: Math.max(0, totalSavedGoals > 0 ? totalSavedGoals : Math.max(0, scopedMonthNet)), color: ct.income },
  ];
  const dR = 32;
  const dC = 2 * Math.PI * dR;
  const dSegs = [
    { label: bucketRows[0].label, pct: 0.5, spent: bucketRows[0].spent, target: bucketRows[0].target, color: ct.primary },
    { label: bucketRows[1].label, pct: 0.3, spent: bucketRows[1].spent, target: bucketRows[1].target, color: ct.warning },
    { label: bucketRows[2].label, pct: 0.2, spent: bucketRows[2].spent, target: bucketRows[2].target, color: ct.income },
  ];
  let dAcc = 0;
  const budgetDonut = svg(
    'svg',
    { width: '84', height: '84', viewBox: '0 0 84 84', class: 'fin-donut-3d-svg' },
    svg('circle', { cx: '42', cy: '42', r: String(dR), fill: 'none', stroke: 'var(--track-bg)', 'stroke-width': '14' }),
    svg('circle', { cx: '42', cy: '42', r: String(dR - 6), fill: 'var(--bg-inset)', 'fill-opacity': '0.55' }),
    ...dSegs.map((seg, idx) => {
      const len = seg.pct * dC;
      const el = svg('circle', {
        class: 'fin-donut-seg-anim',
        cx: '42',
        cy: '42',
        r: String(dR),
        fill: 'none',
        stroke: seg.color,
        'stroke-width': '11',
        'stroke-dasharray': `${Math.max(1, len - 3).toFixed(1)} ${dC.toFixed(1)}`,
        'stroke-dashoffset': (-dAcc * dC).toFixed(1),
        transform: 'rotate(-90 42 42)',
        style: `cursor:pointer;animation-delay:${idx * 90}ms;transition:opacity 140ms ease, stroke-width 140ms ease;`,
      });
      bindTooltipEvents(el, () => `${seg.label}: ${formatMoney(seg.spent)} / ${formatMoney(seg.target)}`);
      dAcc += seg.pct;
      return el;
    }),
    svg('text', { x: '42', y: '45', 'text-anchor': 'middle', fill: 'var(--text-primary)', 'font-size': '10.5', 'font-weight': '800' }, '50/30/20')
  );

  const budgetHelp = {
    title: trText('Presupuesto 50/30/20', '50/30/20 Budget'),
    icon: 'sliders',
    explanation: trText(
      'Regla clásica: 50% para necesidades esenciales, 30% para estilo de vida y 20% para ahorro o metas. Las barras indican cuánto usaste este mes en cada bloque.',
      'Classic split: 50% Needs, 30% Lifestyle/Wants, 20% Savings. Progress bars reflect current month usage.'
    ),
    formula: `${trText('Saldo neto del mes:', 'Monthly net balance:')} ${formatMoney(scopedMonthNet)}`,
  };
  const budget503020Card = h(
    'article',
    attachSelectionProps('budget503020', { class: 'fin-bento-card fin-bento-card-grow', 'data-fin-bento-503020': '1' }),
    buildCardHeader(
      'budget503020',
      trText('Presupuesto 50/30/20', '50/30/20 Budget'),
      budgetHelp,
      () => {
        const bigR = 62;
        const bigC = 2 * Math.PI * bigR;
        let bigAcc = 0;
        const bigDonut = svg(
          'svg',
          { width: '164', height: '164', viewBox: '0 0 164 164', class: 'fin-donut-3d-svg' },
          svg('circle', { cx: '82', cy: '82', r: String(bigR), fill: 'none', stroke: 'var(--track-bg)', 'stroke-width': '22' }),
          svg('circle', { cx: '82', cy: '82', r: String(bigR - 11), fill: 'var(--bg-inset)', 'fill-opacity': '0.55' }),
          ...dSegs.map((seg, idx) => {
            const len = seg.pct * bigC;
            const el = svg('circle', {
              class: 'fin-donut-seg-anim',
              cx: '82',
              cy: '82',
              r: String(bigR),
              fill: 'none',
              stroke: seg.color,
              'stroke-width': '18',
              'stroke-dasharray': `${Math.max(2, len - 4).toFixed(1)} ${bigC.toFixed(1)}`,
              'stroke-dashoffset': (-bigAcc * bigC).toFixed(1),
              transform: 'rotate(-90 82 82)',
              style: `animation-delay:${idx * 80}ms;`,
            });
            bigAcc += seg.pct;
            return el;
          }),
          svg('text', { x: '82', y: '78', 'text-anchor': 'middle', fill: 'var(--text-primary)', 'font-size': '14', 'font-weight': '800' }, '50/30/20'),
          svg('text', { x: '82', y: '96', 'text-anchor': 'middle', fill: 'var(--text-muted)', 'font-size': '10.5' }, formatMoney(scopedMonthNet))
        );
        return h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: '14px' } },
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: '20px', flexWrap: 'wrap', padding: '10px 14px', borderRadius: '14px', background: 'var(--bg-inset)', border: '1px solid var(--border-hairline)' } },
            bigDonut,
            h(
              'div',
              { style: { flex: '1', minWidth: '220px', display: 'flex', flexDirection: 'column', gap: '9px' } },
              ...bucketRows.map((b) => {
                const pct = b.target > 0 ? Math.min(100, Math.round((b.spent / b.target) * 100)) : 0;
                return h(
                  'div',
                  { class: 'fin-bento-goal-row' },
                  h('div', { class: 'fin-bento-goal-meta' }, h('strong', { style: { color: b.color } }, b.label), h('span', { class: 'mono' }, `${formatMoney(b.spent)} / ${formatMoney(b.target)} (${pct}%)`)),
                  h('div', { class: 'fin-bento-thin-track' }, h('div', { class: 'fin-bento-thin-fill', style: { width: `${pct}%`, background: b.color } }))
                );
              })
            )
          ),
          h(
            'div',
            { class: 'fin-bento-expanded-stats' },
            ...bucketRows.map((b) =>
              h(
                'div',
                { class: 'fin-bento-expanded-stat' },
                h('span', { class: 'sub-hint' }, b.label),
                h('strong', { class: 'mono', style: { color: b.color } }, formatMoney(b.spent)),
                h('span', { class: 'mono sub-hint' }, `${trText('Tope:', 'Cap:')} ${formatMoney(b.target)}`)
              )
            )
          ),
          h('button', { type: 'button', class: 'btn btn-primary btn-sm', onClick: () => { closeModal(); onOpenBudgets(); } }, trText('Configurar Presupuesto 50/30/20', 'Tune 50/30/20 Budget'))
        );
      },
      h('button', { type: 'button', class: 'btn btn-ghost btn-xs', onClick: (e) => { e.stopPropagation(); onOpenBudgets(); } }, trText('Ajustar', 'Tune'))
    ),
    h(
      'div',
      { class: 'fin-bento-503020-grid' },
      budgetDonut,
      h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: '7px' } },
        ...bucketRows.map((b) => {
          const pct = b.target > 0 ? Math.min(100, Math.round((b.spent / b.target) * 100)) : 0;
          const row = h(
            'div',
            { class: 'fin-bento-goal-row' },
            h('div', { class: 'fin-bento-goal-meta' }, h('span', null, b.label), h('span', { class: 'mono sub-hint' }, `${pct}%`)),
            h('div', { class: 'fin-bento-thin-track' }, h('div', { class: 'fin-bento-thin-fill', style: { width: `${pct}%`, background: b.color } }))
          );
          bindTooltipEvents(row, () => `${b.label}: ${formatMoney(b.spent)} / ${formatMoney(b.target)} (${pct}%)`);
          return row;
        })
      ),
      h(
        'div',
        { style: { textAlign: 'right' } },
        h('div', { class: 'sub-hint', style: { fontSize: '10.5px' } }, trText('Saldo Neto', 'Net Balance')),
        h('strong', { class: 'mono', style: { fontSize: '15px', color: scopedMonthNet >= 0 ? ct.income : ct.expense } }, formatMoney(scopedMonthNet))
      )
    )
  );

  // 5. Radar de Estructura Financiera (5 ejes interactivo)
  const baseScale = Math.max(scopedLiquidityCents + scopedPortfolioCents, scopedMonthIncome, 1);
  const axes = [
    { label: trText('Liquidez', 'Cash'), v: Math.min(1, Math.max(0.15, scopedLiquidityCents / baseScale)) },
    { label: trText('Ahorro', 'Savings'), v: Math.min(1, Math.max(0.15, scopedMonthIncome > 0 ? Math.max(0, (scopedMonthIncome - scopedMonthExpense) / scopedMonthIncome) : 0.25)) },
    { label: trText('Fijos', 'Fixed'), v: Math.min(1, Math.max(0.15, 1 - Math.min(0.85, fixedExpenseMonthly / Math.max(1, scopedMonthIncome || baseScale)))) },
    { label: trText('Cuotas', 'Installm.'), v: Math.min(1, Math.max(0.15, 1 - Math.min(0.85, pendingInstallmentsMonthly / Math.max(1, scopedMonthIncome || baseScale)))) },
    { label: trText('Inversión', 'Invest'), v: Math.min(1, Math.max(0.15, scopedPortfolioCents / Math.max(1, scopedLiquidityCents + scopedPortfolioCents))) },
  ];
  const rCx = 120;
  const rCy = 84;
  const rMax = 52;
  const angleAt = (i) => -Math.PI / 2 + (i * 2 * Math.PI) / axes.length;
  const polyFor = (scale) =>
    axes
      .map((_, i) => {
        const a = angleAt(i);
        return `${(rCx + Math.cos(a) * rMax * scale).toFixed(1)},${(rCy + Math.sin(a) * rMax * scale).toFixed(1)}`;
      })
      .join(' ');
  const valPoly = axes
    .map((ax, i) => {
      const a = angleAt(i);
      return `${(rCx + Math.cos(a) * rMax * ax.v).toFixed(1)},${(rCy + Math.sin(a) * rMax * ax.v).toFixed(1)}`;
    })
    .join(' ');

  const buildRadarSvg = (svgH = 154) => {
    const radarGradId = nextSvgId('bentoRadarFill');
    const axisDots = axes.map((ax, i) => {
      const a = angleAt(i);
      const px = rCx + Math.cos(a) * rMax * ax.v;
      const py = rCy + Math.sin(a) * rMax * ax.v;
      const dot = svg('circle', {
        class: 'fin-bento-dot-hover',
        cx: px.toFixed(1),
        cy: py.toFixed(1),
        r: '4',
        fill: ct.secondary,
        stroke: 'var(--bg-elevated)',
        'stroke-width': '1.8',
      });
      bindTooltipEvents(dot, () => `${ax.label}: ${Math.round(ax.v * 100)}%`);
      return dot;
    });
    return svg(
      'svg',
      { viewBox: '0 0 240 166', width: '100%', height: String(svgH), style: 'display:block;' },
      svg(
        'defs',
        null,
        svg(
          'radialGradient',
          { id: radarGradId, cx: '50%', cy: '50%', r: '55%' },
          svg('stop', { offset: '0%', 'stop-color': ct.primary, 'stop-opacity': '0.45' }),
          svg('stop', { offset: '100%', 'stop-color': ct.secondary, 'stop-opacity': '0.12' })
        )
      ),
      ...[0.33, 0.66, 1].map((s) =>
        svg('polygon', { points: polyFor(s), fill: s === 1 ? 'var(--bg-inset)' : 'none', 'fill-opacity': s === 1 ? '0.45' : '0', stroke: 'var(--border-subtle)', 'stroke-width': '1' })
      ),
      ...axes.map((_, i) => {
        const a = angleAt(i);
        return svg('line', {
          x1: String(rCx),
          y1: String(rCy),
          x2: (rCx + Math.cos(a) * rMax).toFixed(1),
          y2: (rCy + Math.sin(a) * rMax).toFixed(1),
          stroke: 'var(--border-hairline)',
          'stroke-width': '1',
        });
      }),
      svg('polygon', {
        points: valPoly,
        fill: `url(#${radarGradId})`,
        stroke: ct.primary,
        'stroke-width': ct.strokeWidth,
        'stroke-linejoin': 'round',
      }),
      ...axisDots,
      ...axes.map((ax, i) => {
        const a = angleAt(i);
        const px = rCx + Math.cos(a) * (rMax + 15);
        const py = rCy + Math.sin(a) * (rMax + 13) + 3;
        return svg('text', { x: px.toFixed(1), y: py.toFixed(1), 'text-anchor': 'middle', fill: 'var(--text-secondary)', 'font-size': '9.5', 'font-weight': '600' }, ax.label);
      })
    );
  };

  const radarHelp = {
    title: trText('Radar de Estructura Financiera', 'Financial Structure Radar'),
    icon: 'activity',
    explanation: trText(
      'Mide el equilibrio entre 5 pilares: Liquidez inmediata, Ahorro del mes, carga baja de Fijos, margen libre de Cuotas y peso de Inversiones. Pasa el cursor por cada vértice para ver su puntaje.',
      'Balances 5 health pillars: Cash, Monthly Savings, low Fixed load, low Installment burden, and Investments. Hover vertices for exact scores.'
    ),
    formula: axes.map((a) => `${a.label}: ${Math.round(a.v * 100)}%`).join(' · '),
  };
  const buildRadarCanvas = (chartH = 215) =>
    buildEChartRadar({
      indicators: axes.map((a) => ({ label: a.label, max: 100 })),
      values: axes.map((a) => Math.round(a.v * 100)),
      name: trText('Estructura Financiera', 'Financial Structure'),
      height: chartH,
      theme: ct,
    });

  const radarCard = h(
    'article',
    attachSelectionProps('radar', { class: 'fin-bento-card fin-bento-card-grow', 'data-fin-bento-radar': '1' }),
    buildCardHeader(
      'radar',
      trText('Radar de Estructura', 'Structure Radar'),
      radarHelp,
      () =>
        h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
          typeof window !== 'undefined' && window.echarts ? buildRadarCanvas(320) : buildRadarSvg(250),
          h(
            'div',
            { class: 'fin-bento-expanded-stats' },
            ...axes.map((ax) => h('div', { class: 'fin-bento-expanded-stat' }, h('span', { class: 'sub-hint' }, ax.label), h('strong', { class: 'mono', style: { color: ct.primary } }, `${Math.round(ax.v * 100)}%`)))
          )
        )
    ),
    typeof window !== 'undefined' && window.echarts ? buildRadarCanvas(215) : buildRadarSvg(180)
  );

  // 6. Distribución de Gastos (Donut + lista limpia interactiva, siempre colorida)
  const catTotalsMap = new Map();
  for (const tx of safeTx) {
    if (tx.kind !== 'expense') continue;
    if (!String(tx.date || '').startsWith(todayYm) && scopedMonthExpense > 0) continue;
    const cid = resolveTxBucketId(tx, tr);
    catTotalsMap.set(cid, (catTotalsMap.get(cid) || 0) + safeInt(tx.amount_cents, 0));
  }
  const catBreakdown = [...catTotalsMap.entries()]
    .map(([cid, amt], i) => {
      const found = expCats.find((c) => c.id === cid);
      return {
        id: cid,
        label: found?.name || cid,
        amount: amt,
        color: resolveChartCategoryColor(cid, found?.color, i, ct),
      };
    })
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 5);
  const sumCatsCents = Math.max(1, catBreakdown.reduce((s, x) => s + x.amount, 0));
  const cdR = 34;
  const cdC = 2 * Math.PI * cdR;
  let cdAcc = 0;
  const catDonutSvg = svg(
    'svg',
    { width: '92', height: '92', viewBox: '0 0 92 92', class: 'fin-donut-3d-svg' },
    svg('circle', { cx: '46', cy: '46', r: String(cdR), fill: 'none', stroke: 'var(--track-bg)', 'stroke-width': '14' }),
    svg('circle', { cx: '46', cy: '46', r: String(cdR - 6), fill: 'var(--bg-inset)', 'fill-opacity': '0.55' }),
    ...(catBreakdown.length > 0
      ? catBreakdown.map((c, idx) => {
          const frac = c.amount / sumCatsCents;
          const len = Math.max(2, frac * cdC - 2);
          const arcEl = svg('circle', {
            class: 'fin-donut-seg-anim',
            cx: '46',
            cy: '46',
            r: String(cdR),
            fill: 'none',
            stroke: c.color,
            'stroke-width': _bentoCategoryHighlight === c.id ? '14' : '11',
            'stroke-dasharray': `${len.toFixed(1)} ${cdC.toFixed(1)}`,
            'stroke-dashoffset': (-cdAcc * cdC).toFixed(1),
            transform: 'rotate(-90 46 46)',
            style: `cursor:pointer;animation-delay:${idx * 80}ms;transition:stroke-width 150ms ease;`,
          });
          bindTooltipEvents(arcEl, () => `${c.label}: ${Math.round(frac * 100)}% (${formatMoney(c.amount)})`);
          arcEl.addEventListener('click', (ev) => {
            ev.stopPropagation();
            _bentoCategoryHighlight = _bentoCategoryHighlight === c.id ? '' : c.id;
            showToast(`${c.label}: ${Math.round(frac * 100)}% · ${formatMoney(c.amount)}`, 'info', 2000);
            selectBentoCard('costs');
          });
          cdAcc += frac;
          return arcEl;
        })
      : [svg('circle', { cx: '46', cy: '46', r: String(cdR), fill: 'none', stroke: 'var(--track-bg)', 'stroke-width': '11' })]),
    svg('text', { x: '46', y: '49', 'text-anchor': 'middle', fill: 'var(--text-primary)', 'font-size': '10', 'font-weight': '800' }, `${catBreakdown.length} cat.`)
  );

  const costsHelp = {
    title: trText('Distribución de Gastos', 'Expense Breakdown'),
    icon: 'pie-chart',
    explanation: trText(
      'Agrupa tus gastos del período por categoría para ver rápido en qué rubro se va el mayor porcentaje. Tocá una categoría o segmento para destacarla.',
      'Groups expenses by category to spot your largest spending buckets quickly. Click any slice or row to highlight.'
    ),
    formula: `${trText('Total categorizado:', 'Categorized total:')} ${formatMoney(catBreakdown.reduce((s, x) => s + x.amount, 0))}`,
  };
  const costsCard = h(
    'article',
    attachSelectionProps('costs', { class: 'fin-bento-card fin-bento-card-grow', 'data-fin-bento-costs': '1' }),
    buildCardHeader(
      'costs',
      trText('Distribución de Gastos', 'Expense Breakdown'),
      costsHelp,
      () => {
        const bigR = 62;
        const bigC = 2 * Math.PI * bigR;
        let bigAcc = 0;
        const bigDonut = svg(
          'svg',
          { width: '164', height: '164', viewBox: '0 0 164 164', class: 'fin-donut-3d-svg' },
          svg('circle', { cx: '82', cy: '82', r: String(bigR), fill: 'none', stroke: 'var(--track-bg)', 'stroke-width': '22' }),
          svg('circle', { cx: '82', cy: '82', r: String(bigR - 11), fill: 'var(--bg-inset)', 'fill-opacity': '0.55' }),
          ...(catBreakdown.length > 0
            ? catBreakdown.map((c, idx) => {
                const frac = c.amount / sumCatsCents;
                const len = Math.max(2, frac * bigC - 3);
                const el = svg('circle', {
                  class: 'fin-donut-seg-anim',
                  cx: '82',
                  cy: '82',
                  r: String(bigR),
                  fill: 'none',
                  stroke: c.color,
                  'stroke-width': '18',
                  'stroke-dasharray': `${len.toFixed(1)} ${bigC.toFixed(1)}`,
                  'stroke-dashoffset': (-bigAcc * bigC).toFixed(1),
                  transform: 'rotate(-90 82 82)',
                  style: `animation-delay:${idx * 75}ms;`,
                });
                bigAcc += frac;
                return el;
              })
            : []),
          svg('text', { x: '82', y: '78', 'text-anchor': 'middle', fill: 'var(--text-primary)', 'font-size': '13', 'font-weight': '800' }, `${catBreakdown.length} cat.`),
          svg('text', { x: '82', y: '96', 'text-anchor': 'middle', fill: 'var(--text-muted)', 'font-size': '10.5' }, formatMoney(catBreakdown.reduce((s, x) => s + x.amount, 0)))
        );
        return h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: '14px' } },
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: '20px', flexWrap: 'wrap', padding: '10px 14px', borderRadius: '14px', background: 'var(--bg-inset)', border: '1px solid var(--border-hairline)' } },
            bigDonut,
            h(
              'div',
              { style: { flex: '1', minWidth: '220px', display: 'flex', flexDirection: 'column', gap: '8px' } },
              catBreakdown.length > 0
                ? catBreakdown.map((c) => {
                    const pct = Math.round((c.amount / sumCatsCents) * 100);
                    return h(
                      'div',
                      { class: 'fin-bento-goal-row' },
                      h('div', { class: 'fin-bento-goal-meta' }, h('strong', { style: { color: c.color } }, c.label), h('span', { class: 'mono' }, `${formatMoney(c.amount)} (${pct}%)`)),
                      h('div', { class: 'fin-bento-thin-track' }, h('div', { class: 'fin-bento-thin-fill', style: { width: `${pct}%`, background: c.color } }))
                    );
                  })
                : h('span', { class: 'sub-hint' }, trText('Sin gastos categorizados este mes.', 'No categorized expenses this month.'))
            )
          ),
          catBreakdown.length > 0
            ? h(
                'div',
                { class: 'fin-bento-expanded-stats' },
                ...catBreakdown.map((c) =>
                  h(
                    'div',
                    { class: 'fin-bento-expanded-stat' },
                    h('span', { style: { fontWeight: '700', color: c.color } }, c.label),
                    h('strong', { class: 'mono' }, formatMoney(c.amount)),
                    h('span', { class: 'mono sub-hint' }, `${Math.round((c.amount / sumCatsCents) * 100)}%`)
                  )
                )
              )
            : null
        );
      },
      h('span', { class: 'mono', style: { fontSize: '12px', fontWeight: '700', color: ct.expense } }, formatMoney(catBreakdown.reduce((s, x) => s + x.amount, 0)))
    ),
    h(
      'div',
      { class: 'fin-bento-cats-wrap' },
      catDonutSvg,
      catBreakdown.length > 0
        ? h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
            ...catBreakdown.map((c) => {
              const row = h(
                'div',
                {
                  class: 'fin-bento-goal-meta',
                  style: { cursor: 'pointer', padding: '2px 4px', borderRadius: '6px' },
                  onClick: (ev) => {
                    ev.stopPropagation();
                    _bentoCategoryHighlight = _bentoCategoryHighlight === c.id ? '' : c.id;
                    showToast(`${c.label}: ${formatMoney(c.amount)}`, 'info', 1800);
                    selectBentoCard('costs');
                  },
                },
                h(
                  'span',
                  { style: { display: 'inline-flex', alignItems: 'center', gap: '6px', color: 'var(--text-primary)', fontWeight: '600' } },
                  h('span', { style: { width: '8px', height: '8px', borderRadius: '99px', background: c.color, display: 'inline-block' } }),
                  c.label
                ),
                h('span', { class: 'mono sub-hint' }, `${Math.round((c.amount / sumCatsCents) * 100)}% · ${formatMoney(c.amount)}`)
              );
              return row;
            })
          )
        : h('span', { class: 'sub-hint' }, trText('Sin gastos categorizados este mes.', 'No categorized expenses this month.'))
    )
  );

  // 7. Fila inferior izquierda: Evolución / Comparativa de Gastos
  const expMax = Math.max(1000, ...monthsSeries.map((m) => m.expense));
  const exX = (i) => 18 + (i / Math.max(1, monthsSeries.length - 1)) * 424;
  const exY = (v) => 104 - (v / expMax) * 82;
  let expD = `M ${exX(0).toFixed(1)} ${exY(monthsSeries[0]?.expense || 0).toFixed(1)}`;
  for (let i = 1; i < monthsSeries.length; i++) {
    const x0 = exX(i - 1);
    const y0 = exY(monthsSeries[i - 1].expense);
    const x1 = exX(i);
    const y1 = exY(monthsSeries[i].expense);
    const cx = ((x0 + x1) / 2).toFixed(1);
    expD += ` C ${cx} ${y0.toFixed(1)}, ${cx} ${y1.toFixed(1)}, ${x1.toFixed(1)} ${y1.toFixed(1)}`;
  }
  const expAreaD = `${expD} L 442 112 L 18 112 Z`;
  const expGradId = nextSvgId('bentoExpArea');
  const buildExpCurveSvg = (svgH = 128) => {
    const dots = monthsSeries.map((m, i) => {
      const prevExp = i > 0 ? monthsSeries[i - 1].expense : 0;
      const diffPct = prevExp > 0 ? Math.round(((m.expense - prevExp) / prevExp) * 100) : 0;
      const dot = svg('circle', {
        class: 'fin-bento-dot-hover',
        cx: exX(i).toFixed(1),
        cy: exY(m.expense).toFixed(1),
        r: '3.6',
        fill: 'var(--bg-elevated)',
        stroke: ct.expense,
        'stroke-width': '2',
      });
      bindTooltipEvents(dot, () => `${m.label}: ${formatMoney(m.expense)}${prevExp > 0 ? ` (${diffPct >= 0 ? '+' : ''}${diffPct}% vs ant.)` : ''}`);
      return dot;
    });
    return svg(
      'svg',
      { viewBox: '0 0 460 132', width: '100%', height: String(svgH), style: 'display:block;' },
      svg(
        'defs',
        null,
        svg(
          'linearGradient',
          { id: expGradId, x1: '0', y1: '0', x2: '0', y2: '1' },
          svg('stop', { offset: '0%', 'stop-color': ct.expense, 'stop-opacity': String(ct.areaOpacity) }),
          svg('stop', { offset: '100%', 'stop-color': ct.expense, 'stop-opacity': '0' })
        )
      ),
      svg('path', { d: expAreaD, fill: `url(#${expGradId})` }),
      svg('path', { d: expD, class: 'fin-bento-anim-line aegis-live-spline', fill: 'none', stroke: ct.expense, 'stroke-width': ct.strokeWidth, 'stroke-linecap': 'round' }),
      ...dots,
      ...monthsSeries.map((m, i) =>
        svg('text', { x: exX(i).toFixed(1), y: '126', 'text-anchor': 'middle', fill: 'var(--text-muted)', 'font-size': '10' }, m.label)
      )
    );
  };

  const expCurveHelp = {
    title: trText('Evolución y Comparativa de Gastos', 'Expense Trend & Comparison'),
    icon: 'trending-down',
    explanation: trText(
      'Traza tus salidas mensuales en los últimos 8 meses para detectar picos estacionales o verificar si venís bajando gastos. Pasa el mouse sobre cada nodo para ver la variación porcentual.',
      'Plots monthly spending over the last 8 months to spot seasonal spikes or downward progress. Hover nodes for month-over-month % changes.'
    ),
    formula: `${trText('Gasto mes actual:', 'Current month spending:')} ${formatMoney(scopedMonthExpense)}`,
  };
  const buildExpLineCanvas = (chartH = 195) =>
    buildEChartLineArea({
      labels: monthsSeries.map((m) => m.label),
      series: [{ name: trText('Gastos', 'Expenses'), color: ct.expense, data: monthsSeries.map((m) => m.expense) }],
      height: chartH,
      valueFormatter: (v) => formatMoney(v),
      axisFormatter: (v) => formatCompactAxis(v),
      ariaLabel: trText('Evolución y Comparativa de Gastos', 'Expense Trend & Comparison'),
      theme: ct,
    });

  const compareCostsCard = h(
    'article',
    attachSelectionProps('expense_curve', { class: 'fin-bento-card fin-bento-card-grow', 'data-fin-bento-expense-curve': '1' }),
    buildCardHeader(
      'expense_curve',
      trText('Evolución de Gastos', 'Expense Trend'),
      expCurveHelp,
      () =>
        h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
          typeof window !== 'undefined' && window.echarts ? buildExpLineCanvas(320) : buildExpCurveSvg(220),
          h(
            'div',
            { class: 'fin-bento-expanded-stats' },
            ...monthsSeries.slice(-4).map((m) => h('div', { class: 'fin-bento-expanded-stat' }, h('span', { class: 'sub-hint' }, m.label), h('strong', { class: 'mono', style: { color: ct.expense } }, formatMoney(m.expense))))
          )
        ),
      h('span', { class: 'mono sub-hint' }, formatMoney(scopedMonthExpense))
    ),
    typeof window !== 'undefined' && window.echarts ? buildExpLineCanvas(195) : buildExpCurveSvg(128)
  );

  // 8. Fila inferior derecha: Carga Proyectada (Fijos y Cuotas a 6 meses)
  const projMonths = [];
  const activeInstList = (Array.isArray(scopedInstallments) ? scopedInstallments : []).filter((it) => !it.deleted_at);
  for (let mOff = 0; mOff < 6; mOff++) {
    const d = new Date(nowD.getFullYear(), nowD.getMonth() + mOff, 1);
    const lbl = (isEn() ? monthNamesEn : monthNamesEs)[d.getMonth()];
    let instCents = 0;
    for (const inst of activeInstList) {
      const totalQ = Math.max(1, safeInt(inst.total_installments || inst.installments_total, 1));
      const paidQ = Math.max(0, safeInt(inst.paid_installments || inst.installments_paid, 0));
      if (paidQ + mOff < totalQ) {
        instCents += Math.max(0, safeInt(inst.installment_amount_cents || inst.per_installment_cents || Math.round(safeInt(inst.total_cents, 0) / totalQ), 0));
      }
    }
    projMonths.push({ label: lbl, fixed: Math.max(0, fixedExpenseMonthly), inst: instCents });
  }
  const projMax = Math.max(1000, ...projMonths.map((p) => Math.max(p.fixed, p.inst)));
  const pSlot = 420 / 6;
  const buildProjSvg = (svgH = 128) => {
    const gFixedId = nextSvgId('bentoProjF');
    const gInstId = nextSvgId('bentoProjI');
    const projShapes = [
      svg(
        'defs',
        null,
        svg(
          'linearGradient',
          { id: gFixedId, x1: '0', y1: '0', x2: '0', y2: '1' },
          svg('stop', { offset: '0%', 'stop-color': ct.primaryTop }),
          svg('stop', { offset: '100%', 'stop-color': ct.primary })
        ),
        svg(
          'linearGradient',
          { id: gInstId, x1: '0', y1: '0', x2: '0', y2: '1' },
          svg('stop', { offset: '0%', 'stop-color': ct.warningTop }),
          svg('stop', { offset: '100%', 'stop-color': ct.warning })
        )
      ),
      ...[30, 60, 90].map((gy) =>
        svg('line', { x1: '14', y1: String(gy), x2: '446', y2: String(gy), stroke: 'var(--border-hairline)', 'stroke-dasharray': ct.gridDash, 'stroke-width': '1' })
      ),
    ];
    projMonths.forEach((p, idx) => {
      const xBase = 20 + idx * pSlot + (pSlot - 34) / 2;
      const hF = p.fixed > 0 ? Math.max(10, Math.round((p.fixed / projMax) * 88)) : 6;
      const hI = p.inst > 0 ? Math.max(10, Math.round((p.inst / projMax) * 88)) : 6;
      const rectF = svg('rect', { class: 'fin-bento-anim-bar', style: `cursor:pointer;animation-delay:${idx * 35}ms;`, x: xBase.toFixed(1), y: String(108 - hF), width: '14', height: String(hF), rx: ct.barRx, fill: `url(#${gFixedId})` });
      const rectI = svg('rect', { class: 'fin-bento-anim-bar', style: `cursor:pointer;animation-delay:${idx * 35 + 60}ms;`, x: (xBase + 17).toFixed(1), y: String(108 - hI), width: '14', height: String(hI), rx: ct.barRx, fill: `url(#${gInstId})` });
      const tipText = () => `${p.label}: ${trText('Fijos', 'Fixed')} ${formatMoney(p.fixed)} + ${trText('Cuotas', 'Installm.')} ${formatMoney(p.inst)} = ${formatMoney(p.fixed + p.inst)}`;
      bindTooltipEvents(rectF, tipText);
      bindTooltipEvents(rectI, tipText);
      projShapes.push(
        svg('ellipse', { cx: (xBase + 15.5).toFixed(1), cy: '110', rx: '16', ry: '2.2', fill: '#020617', 'fill-opacity': '0.16' }),
        rectF,
        rectI,
        svg('text', { x: (xBase + 15.5).toFixed(1), y: '126', 'text-anchor': 'middle', fill: 'var(--text-muted)', 'font-size': '10' }, p.label)
      );
    });
    return svg('svg', { viewBox: '0 0 460 132', width: '100%', height: String(svgH), style: 'display:block;' }, ...projShapes);
  };

  const projHelp = {
    title: trText('Carga Proyectada (Fijos y Cuotas · 6m)', 'Projected Load (Fixed & Installments · 6m)'),
    icon: 'calendar',
    explanation: trText(
      'Proyecta a 6 meses cuánto dinero ya tenés comprometido por gastos fijos y vencimientos de compras en cuotas, mostrando en qué mes baja tu carga.',
      'Projects your pre-committed fixed bills and active installments over the next 6 months so you know when debt frees up.'
    ),
    formula: `${trText('Próximo mes:', 'Next month:')} ${formatMoney(projMonths[0].fixed + projMonths[0].inst)} (${trText('Fijos', 'Fixed')} + ${trText('Cuotas', 'Installm.')})`,
  };
  const buildBentoProjCanvas = (chartH = 195) =>
    buildEChartBars({
      labels: projMonths.map((p) => p.label),
      series: [
        { name: trText('Fijos', 'Fixed'), colorTop: ct.primaryTop || ct.primary, colorBot: ct.primaryBot || ct.primary, data: projMonths.map((p) => p.fixed) },
        { name: trText('Cuotas', 'Installments'), colorTop: ct.warningTop || ct.warning, colorBot: ct.warning, data: projMonths.map((p) => p.inst) },
      ],
      stacked: true,
      height: chartH,
      valueFormatter: (v) => formatMoney(v),
      axisFormatter: (v) => formatCompactAxis(v),
      ariaLabel: trText('Carga Proyectada (6m)', 'Projected Load (6m)'),
      theme: ct,
    });

  const projectedCard = h(
    'article',
    attachSelectionProps('projected_load', { class: 'fin-bento-card fin-bento-card-grow', 'data-fin-bento-projected': '1' }),
    buildCardHeader(
      'projected_load',
      trText('Carga Proyectada (6m)', 'Projected Load (6m)'),
      projHelp,
      () =>
        h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
          typeof window !== 'undefined' && window.echarts ? buildBentoProjCanvas(320) : buildProjSvg(220),
          h(
            'div',
            { class: 'fin-bento-expanded-stats' },
            ...projMonths.map((p) => h('div', { class: 'fin-bento-expanded-stat' }, h('span', { class: 'sub-hint' }, p.label), h('strong', { class: 'mono' }, formatMoney(p.fixed + p.inst)), h('span', { class: 'mono sub-hint' }, `${trText('Fijos', 'Fixed')} ${formatMoney(p.fixed)} · ${trText('Cuotas', 'Inst.')} ${formatMoney(p.inst)}`)))
          )
        ),
      h(
        'span',
        { class: 'sub-hint', style: { fontSize: '11px', display: 'inline-flex', gap: '6px' } },
        h('span', { style: { color: ct.primary, fontWeight: '600' } }, `● ${trText('Fijos', 'Fixed')}`),
        h('span', { style: { color: ct.warning, fontWeight: '600' } }, `● ${trText('Cuotas', 'Inst.')}`)
      )
    ),
    typeof window !== 'undefined' && window.echarts ? buildBentoProjCanvas(195) : buildProjSvg(128)
  );

  // Puente Visual Excel + Píldora "Personalizar vista" + Exportar Excel (.xlsx) siempre a 1 clic
  const activeYm = anchorYm || todayYm;
  const visCfg = tr?.dashboard_blocks_visibility || {};
  const showMonthFormula = visCfg.show_month_formula !== false;
  const showQuickSheet = visCfg.show_quick_sheet === true;
  const showGoalsSummary = visCfg.show_goals_summary !== false;

  const oblListForSheet = Array.isArray(activeObls) ? activeObls : [];
  const pendingCommitmentsSummary = computeTotalPendingMonthCommitmentsCents({
    ym: activeYm,
    obligations: oblListForSheet,
    recurring: Array.isArray(scopedRecurring) ? scopedRecurring : [],
    installments: Array.isArray(scopedInstallments) ? scopedInstallments : [],
    loans: Array.isArray(tr?.loans) ? tr.loans : [],
    transactions: accountScopedTx,
    subAccounts,
    resolveDueState: (ob) => resolveObligationDueState(ob),
  });
  const pendingOblsSheetCents = pendingCommitmentsSummary.totalPendingCents;
  const resolvedClassified = classifiedIncome || computeClassifiedMonthIncomes(accountScopedTx, tr, activeYm);
  const compIncCents = safeInt(resolvedClassified.baseBudgetIncomeCents, 0);
  const reservedTitheCents = isReligious
    ? (Array.isArray(tr?.tithe_reserves) ? tr.tithe_reserves : [])
        .filter((r) => r && r.status === 'reserved')
        .reduce((s, r) => s + Math.max(0, safeInt(r.amount_cents, 0)), 0)
    : 0;

  const triggerDirectXlsxExport = () =>
    exportFinanceWorkbookXlsx({
      tr,
      ym: activeYm,
      obligations: oblListForSheet,
      transactions: accountScopedTx,
      subAccounts,
      classifiedIncome: resolvedClassified,
      alreadyPaidCents: scopedMonthExpense,
      walletsBalanceCents: scopedLiquidityCents,
      resolveCatMeta: (ob) => {
        const cm = resolveObligationCatMeta(ob);
        return { label: getObligationCatLabel(cm), color: cm.color };
      },
      resolveDueState: (ob) => resolveObligationDueState(ob),
    });

  const formulaBanner = buildMonthFormulaBanner({
    ym: activeYm,
    computableIncomeCents: compIncCents,
    alreadyPaidCents: scopedMonthExpense,
    pendingToPayCents: pendingOblsSheetCents,
    walletsBalanceCents: scopedLiquidityCents,
    reservedTitheCents,
    isReligious,
    formatMoney,
  });
  const quickMonthSheetCard = showQuickSheet
    ? buildQuickMonthSheetCard({
        tr,
        ym: activeYm,
        obligations: oblListForSheet,
        transactions: accountScopedTx,
        subAccounts,
        classifiedIncome: resolvedClassified,
        alreadyPaidCents: scopedMonthExpense,
        initialPendingToPayCents: pendingOblsSheetCents,
        walletsBalanceCents: scopedLiquidityCents,
        resolveCatMeta: (ob) => {
          const cm = resolveObligationCatMeta(ob);
          return { label: getObligationCatLabel(cm), color: cm.color };
        },
        resolveDueState: (ob) => resolveObligationDueState(ob),
        parseAmountToCents: parseCalculatorToCents,
        formatMoney,
        formulaController: formulaBanner,
      })
    : null;

  // Píldora discreta "Personalizar vista" (Perfil Estudiante/Profesional + Presets Esencial/Medio/Avanzado + Bloques)
  const activeFinProfile = getActiveFinanceProfile();
  const activeExpLevel = String(tr?.experience_level || 'medium');
  let custOpen = false;
  const custPopover = h(
    'div',
    {
      class: 'fin-customize-popover',
      'data-customize-fin-popover': '1',
      style: { display: 'none' },
    },
    h('strong', { style: { fontSize: '12px', color: 'var(--text-primary)', marginBottom: '2px', display: 'block' } }, trText('Perfil Financiero', 'Financial Profile')),
    h(
      'div',
      { class: 'fin-popover-seg-row', role: 'group', 'aria-label': trText('Perfil Financiero', 'Financial Profile') },
      ...[
        ['student', trText('Estudiante', 'Student')],
        ['professional', trText('Profesional', 'Professional')],
      ].map(([pId, pLbl]) =>
        h(
          'button',
          {
            type: 'button',
            class: `fin-popover-seg-btn${activeFinProfile === pId ? ' is-active' : ''}`,
            'data-popover-profile-btn': pId,
            onClick: async () => {
              if (activeFinProfile === pId) return;
              if (store.commandState?.operator) store.commandState.operator.finance_profile = pId;
              try {
                await dispatchAction('operator.update', { finance_profile: pId }, { recordUndo: false });
                showToast(
                  pId === 'student'
                    ? trText('Perfil Estudiante activo (todos tus datos se conservan intactos).', 'Student profile active (all data preserved).')
                    : trText('Perfil Profesional activo (herramientas completas visibles).', 'Professional profile active (full tools visible).'),
                  'info',
                  2200
                );
                if (typeof onRefresh === 'function') onRefresh();
              } catch (err) {
                showToast(err?.message || trText('No se pudo cambiar el perfil.', 'Could not switch profile.'), 'error');
              }
            },
          },
          pLbl
        )
      )
    ),
    h('strong', { style: { fontSize: '12px', color: 'var(--text-primary)', marginTop: '6px', marginBottom: '2px', display: 'block' } }, trText('Nivel de detalle (Preset)', 'Detail Level (Preset)')),
    h(
      'div',
      { class: 'fin-popover-seg-row', role: 'group', 'aria-label': trText('Nivel de detalle financiero', 'Finance detail level') },
      ...[
        ['low', trText('Esencial', 'Essential')],
        ['medium', trText('Medio', 'Balanced')],
        ['high', trText('Avanzado', 'Advanced')],
      ].map(([lvlId, lvlLbl]) =>
        h(
          'button',
          {
            type: 'button',
            class: `fin-popover-seg-btn${activeExpLevel === lvlId ? ' is-active' : ''}`,
            'data-popover-exp-btn': lvlId,
            onClick: async () => {
              if (activeExpLevel === lvlId) return;
              if (store.commandState?.treasury) store.commandState.treasury.experience_level = lvlId;
              try {
                await dispatchAction('treasury.config', { experience_level: lvlId }, { recordUndo: false });
                window.__aegisRebuildSidebar?.();
                if (typeof onRefresh === 'function') onRefresh();
              } catch (err) {
                showToast(err?.message || trText('No se pudo cambiar el nivel.', 'Could not switch level.'), 'error');
              }
            },
          },
          lvlLbl
        )
      )
    ),
    h('strong', { style: { fontSize: '12px', color: 'var(--text-primary)', marginTop: '8px', marginBottom: '2px', display: 'block' } }, trText('Bloques visibles en Panel Financiero', 'Visible blocks in Finance Dashboard')),
    ...[
      ['show_month_formula', trText('Fórmula del Mes (Resultado y Saldo Libre)', 'Month Formula (Result & Free Cash)'), showMonthFormula],
      ['show_quick_sheet', trText('Planilla Rápida del Mes (estilo Excel)', 'Monthly Quick Sheet (Excel style)'), showQuickSheet],
      ['show_goals_summary', trText('Metas y Regla 50/30/20', 'Goals & 50/30/20 Rule'), showGoalsSummary],
    ].map(([vKey, vLbl, isChecked]) =>
      h(
        'label',
        { class: 'fin-customize-opt' },
        h('input', {
          type: 'checkbox',
          checked: isChecked,
          'data-vis-toggle': vKey,
          onChange: async (ev) => {
            const nextPatch = { [vKey]: Boolean(ev.target.checked) };
            await dispatchAction('treasury.config', { dashboard_blocks_visibility: nextPatch }, { recordUndo: false });
            if (typeof onRefresh === 'function') onRefresh();
          },
        }),
        h('span', null, vLbl)
      )
    ),
    h(
      'div',
      { style: { borderTop: '1px solid var(--border-hairline)', marginTop: '6px', paddingTop: '6px', display: 'flex', justifyContent: 'flex-end' } },
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-ghost btn-xs',
          'data-vis-restore-default': '1',
          onClick: async () => {
            await dispatchAction(
              'treasury.config',
              {
                dashboard_blocks_visibility: {
                  show_month_formula: true,
                  show_quick_sheet: false,
                  show_exchange_strip: true,
                  show_goals_summary: true,
                },
              },
              { recordUndo: false }
            );
            showToast(trText('Vista del Panel restaurada por defecto.', 'Dashboard view restored to defaults.'), 'info', 2000);
            if (typeof onRefresh === 'function') onRefresh();
          },
        },
        trText('Restaurar vista por defecto', 'Restore defaults')
      )
    )
  );

  // Cero pérdida de datos al alternar Estudiante / Profesional o Esencial:
  // Si hay activos (préstamos, inversiones, recibo de sueldo) fuera de vista en modo Estudiante/Esencial, mostrar píldora "+N activos ocultos — Ver"
  const activeLoansCount = (Array.isArray(tr?.loans) ? tr.loans : []).filter((l) => l && !l.deleted_at && l.status !== 'paid_off').length;
  const activeInvCount = (Array.isArray(tr?.investments) ? tr.investments : []).filter((i) => i && !i.deleted_at).length;
  const hasPayslipData = safeInt(tr?.salary_profile?.net_salary_cents || tr?.salary_profile?.gross_salary_cents, 0) > 0;
  const hiddenActiveCount =
    activeFinProfile === 'student' || activeExpLevel === 'low'
      ? activeLoansCount + activeInvCount + (hasPayslipData && activeFinProfile === 'student' ? 1 : 0)
      : 0;

  const hiddenAssetsPill =
    hiddenActiveCount > 0
      ? h(
          'button',
          {
            type: 'button',
            class: 'btn btn-ghost btn-xs fin-hidden-assets-pill',
            'data-hidden-assets-pill': '1',
            title: trText('Tus datos profesionales/inversiones/préstamos están intactos. Clic para cambiar a vista Profesional y verlos todos.', 'Your loans, investments & salary data remain intact. Click to view in Professional mode.'),
            onClick: async () => {
              if (store.commandState?.operator) store.commandState.operator.finance_profile = 'professional';
              if (store.commandState?.treasury && activeExpLevel === 'low') store.commandState.treasury.experience_level = 'medium';
              await dispatchAction('operator.update', { finance_profile: 'professional' }, { recordUndo: false });
              if (activeExpLevel === 'low') {
                await dispatchAction('treasury.config', { experience_level: 'medium' }, { recordUndo: false });
              }
              if (typeof onRefresh === 'function') onRefresh();
            },
          },
          trText(`+${hiddenActiveCount} activos ocultos — Ver`, `+${hiddenActiveCount} hidden active — View`)
        )
      : null;

  const viewControlsBar = h(
    'div',
    { class: 'fin-bento-top-controls', 'data-fin-panel-controls': '1' },
    h(
      'div',
      { style: { position: 'relative', display: 'inline-flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-ghost btn-xs fin-customize-pill',
          'data-customize-fin-view-btn': '1',
          onClick: (ev) => {
            ev.stopPropagation();
            custOpen = !custOpen;
            custPopover.style.display = custOpen ? 'flex' : 'none';
          },
        },
        financeIconSvg('sliders', 12),
        trText('Personalizar vista', 'Customize view')
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-soft btn-xs',
          'data-panel-import-bank-btn': '1',
          title: trText('Importar resumen bancario o billetera (CSV / XLSX / PDF) con reglas automáticas', 'Import bank / wallet statement (CSV / XLSX / PDF) with auto rules'),
          onClick: () =>
            openBankImportModal({
              tr,
              subAccounts,
              formatMoney,
              onImported: () => onRefresh?.(),
            }),
        },
        financeIconSvg('upload', 12),
        trText('Importar resumen', 'Import statement')
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-soft btn-xs',
          'data-panel-export-xlsx-btn': '1',
          title: trText('Exportar libro Excel (.xlsx) con 3 hojas y fórmulas reales', 'Export Excel (.xlsx) workbook with 3 sheets & real formulas'),
          onClick: () => void triggerDirectXlsxExport(),
        },
        financeIconSvg('download', 12),
        trText('Exportar Excel (.xlsx)', 'Export Excel (.xlsx)')
      ),
      hiddenAssetsPill,
      custPopover
    )
  );

  // Tope Diario Seguro ("¿Cuánto puedo gastar hoy?") + Alerta condicional "Vencimiento antes del cobro" (Propuesta #3)
  const freeCashTodayCents = safeInt(scopedLiquidityCents, 0) - safeInt(pendingOblsSheetCents, 0) - safeInt(reservedTitheCents, 0);
  const dailySafeCapNode = buildDailySafeCapCard({
    tr,
    freeCashTodayCents,
    obligationsPendingCents: pendingOblsSheetCents,
    liquidCents: scopedLiquidityCents,
    reservedTitheCents,
    subAccounts,
    transactions: accountScopedTx,
    resolveDueState: (ob) => resolveObligationDueState(ob),
    onRefresh,
  });
  const paydayMismatchNode = buildPaydayMismatchAlert({
    tr,
    obligations: oblListForSheet,
    cards: Array.isArray(tr?.credit_cards) ? tr.credit_cards : [],
  });
  const pendingSharedCount = (Array.isArray(tr?.shared_debts) ? tr.shared_debts : []).filter((d) => d && d.status !== 'settled').length;
  const studentSharedCardNode =
    activeFinProfile === 'student' || pendingSharedCount > 0
      ? buildSharedDebtsCard({
          tr,
          accounts: subAccounts,
          categories: expCats,
          onRefresh,
          compact: true,
        })
      : null;

  // Filas estrictamente simétricas (misma altura por fila)
  const dashNode = h(
    'section',
    { class: 'fin-bento-dashboard fin-bento-findexa-shell', 'data-fin-bento-dashboard': '1', 'data-finance-profile': activeFinProfile, 'data-chart-theme-style': ct.style },
    viewControlsBar,
    paydayMismatchNode,
    showMonthFormula ? formulaBanner.node : null,
    dailySafeCapNode,
    h(
      'div',
      { class: 'fin-bento-findexa-grid is-sym-hero' },
      heroCard,
      h('div', { class: 'fin-bento-findexa-right' }, kpiTwinRow, inflowCard)
    ),
    studentSharedCardNode,
    quickMonthSheetCard,
    h('div', { class: 'fin-bento-sym-row' }, costsCard, radarCard),
    showGoalsSummary ? h('div', { class: 'fin-bento-sym-row' }, budget503020Card, goalsCard) : null,
    activeFinProfile === 'student' && activeExpLevel === 'low' ? null : h('div', { class: 'fin-bento-bottom-row' }, compareCostsCard, projectedCard)
  );
  dashboardRootRef.el = dashNode;
  return dashNode;
}

function buildKpiSparklineSvg(values, color) {
  const ptsList = Array.isArray(values) && values.length >= 2 ? values : [0, 0, 0, 0, 0, 0];
  const minV = Math.min(...ptsList);
  const maxV = Math.max(...ptsList, minV + 1);
  const W = 96;
  const H = 28;
  const px = (i) => (4 + (i / Math.max(1, ptsList.length - 1)) * (W - 8)).toFixed(1);
  const py = (v) => (H - 4 - ((v - minV) / Math.max(1, maxV - minV)) * (H - 8)).toFixed(1);
  const ptsStr = ptsList.map((v, i) => `${px(i)},${py(v)}`).join(' ');
  const gId = nextSvgId('jslpsSpark');
  return svg(
    'svg',
    { width: String(W), height: String(H), viewBox: `0 0 ${W} ${H}`, class: 'fin-jslps-spark-svg', 'aria-hidden': 'true' },
    svg(
      'defs',
      null,
      svg(
        'linearGradient',
        { id: gId, x1: '0', y1: '0', x2: '0', y2: '1' },
        svg('stop', { offset: '0%', 'stop-color': color, 'stop-opacity': '0.32' }),
        svg('stop', { offset: '100%', 'stop-color': color, 'stop-opacity': '0' })
      )
    ),
    svg('polygon', { points: `${px(0)},${H - 2} ${ptsStr} ${px(ptsList.length - 1)},${H - 2}`, fill: `url(#${gId})`, class: 'fin-svg-area' }),
    svg('polyline', { points: ptsStr, fill: 'none', stroke: color, 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', class: 'fin-svg-line aegis-live-spline' }),
    svg('circle', { cx: px(ptsList.length - 1), cy: py(ptsList[ptsList.length - 1]), r: '2.8', fill: color, class: 'fin-svg-dot' })
  );
}

function buildAccountsComparisonCard(subAccounts, accountBalances, formatMoney, ct) {
  const rows = (subAccounts || []).map((acc, idx) => ({
    id: acc.id,
    name: acc.name,
    value: Math.max(0, safeInt(accountBalances[acc.id], 0)),
    rawBal: safeInt(accountBalances[acc.id], 0),
    color: resolveChartCategoryColor(acc.id, acc.color, idx, ct),
  }));
  const maxVal = Math.max(100, ...rows.map((r) => r.value));
  const titleText = trText('Comparativa por Cuenta', 'Account Comparison');
  const compareHelp = {
    title: titleText,
    icon: 'bar-chart-2',
    explanation: trText(
      'Compara el saldo disponible actual en cada billetera o banco para visualizar dónde se concentra tu liquidez.',
      'Compares current available balance across each wallet or bank account to see where liquidity is concentrated.'
    ),
    formula: `${trText('Cuentas activas:', 'Active accounts:')} ${rows.length}`,
  };
  const buildCompareCanvas = (chartH = 215) =>
    buildEChartBars({
      labels: rows.slice(0, 8).map((r) => r.name),
      series: [
        {
          name: trText('Saldo', 'Balance'),
          showBackground: true,
          showRightValues: true,
          data: rows.slice(0, 8).map((r) => ({ value: r.value, color: r.color })),
        },
      ],
      horizontal: true,
      height: chartH,
      valueFormatter: (v) => formatMoney(v),
      ariaLabel: titleText,
      theme: ct,
    });

  const fallbackBars = h(
    'div',
    { class: 'fin-jslps-hbars' },
    ...rows.slice(0, 6).map((row) => {
      const pct = row.value > 0 ? Math.max(6, Math.round((row.value / maxVal) * 100)) : 4;
      return h(
        'div',
        { class: 'fin-jslps-hbar-row' },
        h('span', { class: 'fin-jslps-hbar-lbl', title: row.name }, row.name),
        h('div', { class: 'fin-jslps-hbar-track' }, h('div', { class: 'fin-jslps-hbar-fill', style: { width: `${pct}%`, background: row.color } })),
        h('span', { class: 'fin-jslps-hbar-val mono' }, formatMoney(row.rawBal))
      );
    })
  );

  return h(
    'div',
    { class: 'fin-chart-card fin-sym-chart-card fin-jslps-compare-card', 'data-chart-theme-style': ct.style },
    h(
      'div',
      { class: 'fin-chart-head' },
      h(
        'span',
        { class: 'fin-chart-title', style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
        h('span', { style: { color: ct.primary, display: 'inline-flex' } }, financeIconSvg('bar-chart-2', 14)),
        titleText
      ),
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '6px' } },
        h('span', { class: 'tag mono' }, `${rows.length}`),
        buildHelpQBtn(compareHelp),
        buildChartExpandBtn(titleText, () =>
          h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
            typeof window !== 'undefined' && window.echarts ? buildCompareCanvas(320) : fallbackBars,
            h(
              'div',
              { class: 'fin-bento-expanded-stats' },
              ...rows.map((r) =>
                h('div', { class: 'fin-bento-expanded-stat' }, h('span', { style: { color: r.color, fontWeight: '700' } }, r.name), h('strong', { class: 'mono' }, formatMoney(r.rawBal)))
              )
            )
          )
        )
      )
    ),
    typeof window !== 'undefined' && window.echarts ? buildCompareCanvas(215) : fallbackBars
  );
}

// ============================================================================
// Render Principal del Módulo (3 Niveles + Zero Scroll-Jump + Filtrado estricto)
// ============================================================================
export function renderTreasuryModule(container, tabParams = {}) {
  if (!container) return;
  _lastTreasuryContainer = container;
  _lastTreasuryTabParams = tabParams || {};

  if (tabParams.subTab) {
    const normSub =
      tabParams.subTab === 'budgets'
        ? 'budget'
        : tabParams.subTab === 'inflacion'
          ? 'inflation'
          : tabParams.subTab === 'pantry' || tabParams.subTab === 'despensa'
            ? 'stock'
            : tabParams.subTab === 'archivo' || tabParams.subTab === 'months' || tabParams.subTab === 'history'
              ? 'archive'
              : tabParams.subTab;
    if (normSub === 'bi') {
      _activeFinanceTab = 'wallet';
      _activeWalletSubView = 'bi';
    } else if (normSub === 'calendar') {
      _activeFinanceTab = 'wallet';
      window.setTimeout(() => openUnifiedCalendarModal({ context: 'finance' }), 0);
    } else if (normSub === 'archive') {
      _activeFinanceTab = 'wallet';
      if (typeof window.__aegisNavigateToApp === 'function') {
        window.setTimeout(() => window.__aegisNavigateToApp('archive', 'archive-years'), 0);
      }
    } else if (['wallet', 'movements', 'budget', 'obligations', 'inflation', 'church', 'stock', 'shop'].includes(normSub)) {
      _activeFinanceTab = normSub;
    }
  }
  if (tabParams.subView === 'budgets') {
    _activeFinanceTab = 'budget';
  }
  if (tabParams.walletTab && ['panel', 'bi'].includes(tabParams.walletTab)) {
    _activeWalletSubView = tabParams.walletTab;
  }
  if (tabParams.movementsTab && ['ledger', 'salary'].includes(tabParams.movementsTab)) {
    _activeMovementsSubView = tabParams.movementsTab;
  }
  if (_activeMovementsSubView === 'calendar') {
    _activeMovementsSubView = 'ledger';
  }
  if (tabParams.obligationsTab && ['bills', 'debts', 'investments'].includes(tabParams.obligationsTab)) {
    _activeObligationsSubView = tabParams.obligationsTab;
  }
  if (tabParams.inflationTab && ['ipc', 'dollar'].includes(tabParams.inflationTab)) {
    _activeInflationSubView = tabParams.inflationTab;
  }

  if (isProMode() && _activeFinanceTab === 'shop') {
    _activeFinanceTab = 'wallet';
  }
  if (_activeFinanceTab === 'church' && !store.commandState?.operator?.is_religious) {
    _activeFinanceTab = 'wallet';
    _activeWalletSubView = 'panel';
  }

  if (!_treasuryBusBound) {
    _treasuryBusBound = true;
    bus.on('module.changed', (payload) => {
      if (payload && payload.module !== 'treasury') {
        _lastRenderedTreasurySubTab = '';
      }
    });
  }

  const trInit = store.commandState?.treasury || {};
  const expLevel = getExperienceLevel(trInit);
  const isReligiousOp = Boolean(store.commandState?.operator?.is_religious);
  const churchTabOpt = isReligiousOp ? ['church'] : [];
  const allowedFinanceTabsByLevel = {
    low: ['wallet', 'movements', 'stock', ...churchTabOpt],
    medium: ['wallet', 'movements', 'budget', 'obligations', 'stock', ...churchTabOpt],
    high: ['wallet', 'movements', 'budget', 'obligations', 'inflation', 'bi', 'stock', ...churchTabOpt],
  };
  const allowedFinanceTabs = allowedFinanceTabsByLevel[expLevel] || allowedFinanceTabsByLevel.high;
  if (_activeFinanceTab !== 'shop' && !allowedFinanceTabs.includes(_activeFinanceTab)) {
    _activeFinanceTab = 'wallet';
  }
  if (
    !_recurringAutoSyncDone &&
    Array.isArray(trInit.recurring_items) &&
    trInit.recurring_items.some((r) => r && r.auto_apply)
  ) {
    _recurringAutoSyncDone = true;
    dispatchAction('treasury.recurring_sync', {}, { recordUndo: false }).catch(() => {});
  }
  if (_deferredMarketTimer) {
    window.clearTimeout(_deferredMarketTimer);
    _deferredMarketTimer = 0;
  }
  if (_activeFinanceTab !== 'shop' && (expLevel !== 'low' || _activeFinanceTab === 'inflation') && !_marketState.loadedOnce && !_marketState.loading) {
    _deferredMarketTimer = window.setTimeout(() => {
      _deferredMarketTimer = 0;
      if (container && container.isConnected) {
        refreshMarketAndPortfolio({ updateAssets: false, container, tabParams, silent: true });
      }
    }, 140);
  }

  const trEarly = store.commandState?.treasury || {};
  const layoutMode =
    trEarly.layout_mode === 'terminal'
      ? 'terminal'
      : trEarly.layout_mode === 'executive'
        ? 'executive'
        : 'bento';
  const isSameSubTabRefresh =
    _lastRenderedTreasurySubTab === _activeFinanceTab && Boolean(container.querySelector('.treasury-root'));
  _lastRenderedTreasurySubTab = _activeFinanceTab;
  const scrollWrapClass = isSameSubTabRefresh
    ? `editorial-scroll treasury-root treasury-soft-update fin-layout-${layoutMode}`
    : `editorial-scroll treasury-root fin-layout-${layoutMode}`;
  const mountTreasurySubView = (...nodes) => {
    container.appendChild(
      h('div', { class: scrollWrapClass, 'data-fin-layout-mode': layoutMode }, h('div', { class: 'editorial-container' }, ...nodes))
    );
  };

  _softRefreshActive = isSameSubTabRefresh;
  try {
    withPreservedScroll(container, () => {
    disposeAllEChartsIn(container);
    clear(container);

    const isConsolidatedView = isConsolidatedFinanceActive() && _activeFinanceTab !== 'movements' && _activeFinanceTab !== 'shop' && _activeFinanceTab !== 'church';
    const tr = isConsolidatedView ? buildConsolidatedTreasurySnapshot(store.commandState) : store.commandState.treasury;
    const credits = Math.max(0, safeInt(store.economy?.credits, 0));

    if (_activeFinanceTab === 'shop' && !isProMode()) {
      const shopItems = (tr.shop_items || []).filter((i) => !i.deleted_at);
      const shopHeader = h(
        'header',
        { class: 'module-compact-header' },
        h(
          'div',
          { class: 'module-compact-group' },
          h(
            'h1',
            { class: 'module-compact-title', style: { display: 'inline-flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
            h('span', { style: { color: '#F472B6', display: 'inline-flex' } }, financeIconSvg('gift', 17)),
            trText(term('Recompensas', 'Tienda de Premios'), term('Rewards', 'Reward Shop')),
            buildHelpQBtn({
              title: trText('¿Qué es la Tienda de Recompensas?', 'What is the Reward Shop?'),
              explanation: trText(
                'Es para premiarte cuando cumples tus hábitos y objetivos en Modo RPG: creas tus propios gustos (ejemplo: "Salir a cenar" por 200 Créditos) y los canjeas con los Créditos que fuiste juntando al completar tareas.',
                'Reward yourself for completing habits and goals in RPG Mode: create personal treats (e.g. "Dinner out" for 200 Credits) and redeem them with Credits earned from tasks.'
              ),
              formula: trText('Tranquilo: usar Créditos aquí es parte del juego y NO gasta dinero de tus cuentas.', 'No worries: spending Credits here is purely gamified and NEVER touches your real money.'),
            })
          ),
          h('span', { class: 'sub-hint' }, trText('Canjeá créditos ganados completando misiones, hábitos y metas.', 'Redeem credits earned by completing missions, habits, and goals.'))
        ),
        h(
          'div',
          { class: 'module-compact-actions' },
          h('span', { class: 'top-resource-pill credits rpg-only' }, h('span', { style: { color: '#FBBF24', display: 'inline-flex' } }, financeIconSvg('coin', 14)), `${credits} CR`),
          h(
            'button',
            { type: 'button', class: 'btn btn-primary btn-sm', onClick: () => openShopItemModal(null) },
            financeIconSvg('plus', 13),
            trText('Nuevo Premio', 'New Reward')
          )
        )
      );

      const shopGrid = h(
        'div',
        { class: 'shop-grid' },
        ...shopItems.map((item) => {
          const cost = Math.max(1, safeInt(item.cost_credits, 100));
          const canAfford = credits >= cost;
          const pct = Math.min(100, Math.round((credits / cost) * 100));
          const iconName = pickShopItemIcon(item);
          const barFill = h('div', { class: 'attr-visual-fill' });
          barFill.style.width = `${Math.max(6, pct)}%`;
          barFill.style.background = canAfford
            ? 'linear-gradient(90deg, #059669, #34D399)'
            : 'linear-gradient(90deg, #D97706, #FBBF24)';

          const iconBox = h('span', { class: 'attr-visual-icon' }, financeIconSvg(iconName, 22));
          iconBox.style.background = canAfford
            ? 'linear-gradient(135deg, #047857, #34D399)'
            : 'linear-gradient(135deg, #6D28D9, #A78BFA)';

          const wm = h('span', { class: 'card-watermark' }, financeIconSvg(iconName, 70));
          wm.style.color = canAfford ? '#34D399' : '#A78BFA';

          return h(
            'article',
            { class: 'visual-section-card' },
            h(
              'div',
              { style: { display: 'flex', alignItems: 'flex-start', gap: '12px' } },
              iconBox,
              h(
                'div',
                { style: { flex: '1', minWidth: '0' } },
                h('div', { style: { fontSize: '15px', fontWeight: '700', color: 'var(--text-primary)', overflowWrap: 'anywhere' } }, item.title),
                item.description
                  ? h('div', { style: { fontSize: '12px', color: 'var(--text-secondary)', marginTop: '4px', overflowWrap: 'anywhere' } }, item.description)
                  : null
              ),
              h('span', { class: 'reward-chip cr rpg-only', style: { flexShrink: '0' } }, `${cost} CR`)
            ),
            h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', gap: '5px' } },
              h(
                'div',
                { style: { display: 'flex', justifyContent: 'space-between', fontSize: '11.5px', color: 'var(--text-secondary)' } },
                h('span', null, canAfford ? trText('Listo para canjear', 'Ready to redeem') : trText(`Faltan ${cost - credits} CR`, `Need ${cost - credits} more CR`)),
                h('span', { class: 'mono' }, `${pct}%`)
              ),
              h('div', { class: 'attr-visual-bar' }, barFill)
            ),
            h(
              'div',
              { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' } },
              h(
                'div',
                { style: { display: 'flex', gap: '4px' } },
                h(
                  'button',
                  { type: 'button', class: 'btn btn-ghost btn-icon btn-sm', title: trText('Editar premio', 'Edit reward'), onClick: () => openShopItemModal(item) },
                  financeIconSvg('edit', 13)
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'btn btn-ghost btn-icon btn-sm',
                    title: trText('Eliminar premio', 'Delete reward'),
                    onClick: async () => {
                      const ok = await confirmModal({
                        title: trText('Eliminar premio', 'Delete reward'),
                        message: trText(`¿Quitar "${item.title}" de la tienda?`, `Remove "${item.title}" from the shop?`),
                        confirmLabel: trText('Eliminar', 'Delete'),
                        danger: true,
                      });
                      if (!ok) return;
                      try {
                        await dispatchAction('shop.delete_item', { id: item.id });
                      } catch (err) {
                        showToast(err.message, 'error');
                      }
                    },
                  },
                  financeIconSvg('trash', 13)
                )
              ),
              h(
                'button',
                {
                  type: 'button',
                  class: canAfford ? 'btn btn-primary btn-sm' : 'btn btn-sm',
                  disabled: !canAfford,
                  onClick: async () => {
                    try {
                      await dispatchAction('shop.redeem', { id: item.id });
                      showToast(trText(`¡Disfrutá tu premio: ${item.title}!`, `Enjoy your reward: ${item.title}!`), 'success', 2400);
                    } catch (err) {
                      showToast(err.message, 'error');
                    }
                  },
                },
                financeIconSvg('gift', 13),
                trText('Canjear premio', 'Redeem')
              )
            ),
            wm
          );
        })
      );

      mountTreasurySubView(shopHeader, shopGrid);
      return;
    }

    // =========================================================================
    // VISTA FINANZAS (3 NIVELES: low | medium | high)
    // =========================================================================
    const allTx = (tr.transactions || []).filter((t) => !t.deleted_at);
    const subAccounts = getSubAccounts(tr);
    beginTreasuryRenderCache(tr, subAccounts);
    if (_selectedAccountFilter !== 'all' && !subAccounts.some((a) => a.id === _selectedAccountFilter)) {
      _selectedAccountFilter = 'all';
    }

    const accountBalances = {};
    for (const acc of subAccounts) {
      accountBalances[acc.id] = safeInt(acc.initial_cents, 0);
    }
    for (const tx of allTx) {
      const amt = safeInt(tx.amount_cents, 0);
      const { account } = extractTxAccount(tx, subAccounts);
      if (tx.kind === 'transfer') {
        accountBalances[account] = (accountBalances[account] || 0) - amt;
        if (tx.target_account_id) {
          accountBalances[tx.target_account_id] = (accountBalances[tx.target_account_id] || 0) + amt;
        }
      } else if (tx.kind === 'income') {
        accountBalances[account] = (accountBalances[account] || 0) + amt;
      } else {
        accountBalances[account] = (accountBalances[account] || 0) - amt;
      }
    }

    const _fxRefRate = Number(tr?.usd_rate || _marketState?.quotes?.mep?.venta || _marketState?.quotes?.blue?.venta || 1000) || 1000;
    const _liquidAccounts = subAccounts.filter((a) => a && !a.archived && !a.is_credit_card);
    const _toArsCents = (amtC, acc) => (String(acc?.currency || 'ARS').toUpperCase() === 'USD' ? Math.round(amtC * _fxRefRate) : amtC);
    const totalOpeningCents = _liquidAccounts.reduce((s, a) => s + _toArsCents(safeInt(a.initial_cents, 0), a), 0);
    const totalBalance = _liquidAccounts.length > 0
      ? _liquidAccounts.reduce((s, a) => s + _toArsCents(safeInt(accountBalances[a.id], 0), a), 0)
      : Object.values(accountBalances).reduce((s, v) => s + v, 0);

    const accountScopedTx =
      _selectedAccountFilter === 'all'
        ? allTx
        : allTx.filter((t) => {
            const acc = extractTxAccount(t, subAccounts).account;
            return acc === _selectedAccountFilter || (t.kind === 'transfer' && t.target_account_id === _selectedAccountFilter);
          });

    const selectedAccObj = subAccounts.find((a) => a.id === _selectedAccountFilter) || null;
    const scopedOpeningCents =
      _selectedAccountFilter === 'all' ? totalOpeningCents : safeInt(selectedAccObj?.initial_cents, 0);
    const scopedLiquidityCents =
      _selectedAccountFilter === 'all' ? totalBalance : safeInt(accountBalances[_selectedAccountFilter], 0);

    const allInvestments = Array.isArray(tr.investments) ? tr.investments : [];
    const allInstallments = Array.isArray(tr.installments) ? tr.installments : [];
    const allRecurring = Array.isArray(tr.recurring_items) ? tr.recurring_items : [];

    const scopedInvestments = filterBySelectedAccount(allInvestments, _selectedAccountFilter);
    const scopedInstallments = filterBySelectedAccount(allInstallments, _selectedAccountFilter);
    const scopedRecurring = filterBySelectedAccount(allRecurring, _selectedAccountFilter);

    // Excluir del Portafolio las billeteras remuneradas con link_wallet_balance=true para no duplicar saldos en Patrimonio Neto
    const scopedPortfolioCents = scopedInvestments.reduce(
      (s, inv) => s + (isLinkedWalletInvestment(inv) ? 0 : Math.max(0, computeInvestmentCurrentValueCents(inv, accountBalances))),
      0
    );

    const anchorYm = resolveReferenceAnchorMonth(accountScopedTx);
    const classifiedMonthIncome = computeClassifiedMonthIncomes(accountScopedTx, tr, anchorYm);
    let scopedMonthIncome = 0;
    let scopedMonthExpense = 0;
    for (const tx of accountScopedTx) {
      if (!String(tx.date || '').startsWith(anchorYm)) continue;
      if (tx.kind === 'transfer') continue;
      const amt = safeInt(tx.amount_cents, 0);
      if (tx.kind === 'income') scopedMonthIncome += amt;
      else if (isRealConsumptionExpense(tx)) scopedMonthExpense += amt;
    }
    const scopedMonthNet = scopedMonthIncome - scopedMonthExpense;

    const pendingInstallmentsMonthly = scopedInstallments
      .filter((inst) => safeInt(inst.paid_cuotas, 0) < Math.max(1, safeInt(inst.total_cuotas, 1)))
      .reduce((s, inst) => s + safeInt(inst.cuota_cents, 0), 0);
    const scopedActiveOblsForFixed = filterBySelectedAccount(
      (Array.isArray(tr.obligations) ? tr.obligations : []).filter((o) => isObligationIncludedInFixed(o, anchorYm)),
      _selectedAccountFilter
    );
    const fixedExpenseMonthly =
      scopedRecurring
        .filter((r) => r.kind !== 'income')
        .reduce((s, r) => s + computeMonthlyEquivalentCents(r), 0) +
      scopedActiveOblsForFixed.reduce((s, o) => s + Math.max(0, safeInt(o.amount_cents, 0)), 0);

    const defaultNewAcc = _selectedAccountFilter !== 'all' ? _selectedAccountFilter : subAccounts[0]?.id || 'Banco';
    const defaultExpCat = getExpenseCategories(tr)[0]?.id || 'general';
    const defaultIncCat = getCategories(tr).find((c) => c.kind === 'income' || c.kind === 'both')?.id || 'general';

    // Píldora sutil interactiva de TC en vivo (Blue / MEP / Oficial) + Bimonetario
    const bimonCfg = getBimonetaryConfig();
    const activeTcSource = tr.tc_source || _tcLiveMeta.source || 'blue';
    const inUsdRate = h('input', {
      type: 'number',
      class: 'input fin-tc-input',
      step: '0.01',
      min: '0.01',
      max: '1000000',
      value: String(bimonCfg.usdRate),
      title: trText('Tipo de cambio manual (1 USD en moneda local)', 'Manual exchange rate (1 USD in local currency)'),
      'aria-label': trText('Tipo de cambio USD', 'USD exchange rate'),
    });
    const saveUsdRate = async () => {
      const val = Number(inUsdRate.value);
      if (!Number.isFinite(val) || val <= 0 || val > 1000000) {
        inUsdRate.value = String(bimonCfg.usdRate);
        showToast(trText('El tipo de cambio debe ser mayor a 0.', 'Exchange rate must be greater than 0.'), 'error');
        return;
      }
      if (Math.abs(val - bimonCfg.usdRate) < 0.0001) return;
      _tcLiveMeta.source = 'manual';
      _tcLiveMeta.updatedTime = formatLocalHHMM();
      _tcLiveMeta.cached = false;
      try {
        await dispatchAction('treasury.config', { usd_rate: val, tc_source: 'manual' }, { recordUndo: false });
        showToast(trText(`Tipo de cambio manual: 1 USD = ${val}`, `Manual rate: 1 USD = ${val}`), 'success', { durationMs: 1800 });
      } catch (err) {
        showToast(err.message, 'error');
      }
    };
    inUsdRate.addEventListener('change', saveUsdRate);
    inUsdRate.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        inUsdRate.blur();
      }
    });

    const tcLiveSourcePills = h(
      'div',
      { class: 'fin-tc-source-pills' },
      ...[
        ['blue', 'Blue'],
        ['mep', 'MEP'],
        ['oficial', trText('Oficial', 'Official')],
      ].map(([srcKey, srcLbl]) =>
        h(
          'button',
          {
            type: 'button',
            class: `fin-tc-source-btn${activeTcSource === srcKey ? ' active' : ''}`,
            title: trText(`Actualizar TC al dólar ${srcLbl} en vivo`, `Update FX rate to live ${srcLbl} USD`),
            onClick: () => applyLiveDollarRate(srcKey),
          },
          srcLbl
        )
      )
    );

    const tcLiveBtn = h(
      'button',
      {
        type: 'button',
        class: 'fin-tc-live-btn',
        disabled: _tcLiveMeta.loading,
        title: _tcLiveMeta.updatedTime
          ? trText(`TC ${getTcSourceLabel(activeTcSource)} · Actualizado ${_tcLiveMeta.updatedTime} — clic para refrescar`, `FX ${getTcSourceLabel(activeTcSource)} · Updated ${_tcLiveMeta.updatedTime} — click to refresh`)
          : trText('Consultar cotización en vivo', 'Fetch live exchange rate'),
        onClick: () => applyLiveDollarRate(['blue', 'mep', 'oficial'].includes(activeTcSource) ? activeTcSource : 'blue'),
      },
      h('span', { class: 'fin-tc-dot', 'aria-hidden': 'true' }),
      financeIconSvg('refresh', 11),
      _tcLiveMeta.loading
        ? trText('Live…', 'Live…')
        : `$ ${Math.round(bimonCfg.usdRate).toLocaleString(getLocaleCode())}`
    );

    const bimonToggle = h(
      'div',
      { class: 'fin-bimonetary-toggle' },
      h(
        'button',
        {
          type: 'button',
          class: `fin-bimonetary-pill${!bimonCfg.enabled ? ' active' : ''}`,
          onClick: async () => {
            if (!bimonCfg.enabled) return;
            await dispatchAction('treasury.config', { bimonetary_enabled: false });
          },
        },
        '$'
      ),
      h(
        'button',
        {
          type: 'button',
          class: `fin-bimonetary-pill${bimonCfg.enabled ? ' active' : ''}`,
          onClick: async () => {
            if (bimonCfg.enabled) return;
            await dispatchAction('treasury.config', { bimonetary_enabled: true });
          },
        },
        'US$'
      )
    );

    const tcLivePill = h(
      'div',
      { class: 'fin-tc-pill' },
      tcLiveSourcePills,
      tcLiveBtn,
      expLevel !== 'low' ? inUsdRate : null,
      expLevel !== 'low' ? bimonToggle : null
    );

    // Barra visual proporcional Entradas vs Salidas del mes
    const totalFlowMonth = scopedMonthIncome + scopedMonthExpense;
    const inSharePct = totalFlowMonth > 0 ? Math.round((scopedMonthIncome / totalFlowMonth) * 100) : 0;
    const outSharePct = totalFlowMonth > 0 ? 100 - inSharePct : 0;
    const inBarEl = h('div', {
      class: `fin-proportion-in${totalFlowMonth === 0 ? ' is-empty' : ''}`,
      title: `${trText('Entradas', 'Inflow')} (${anchorYm}): ${formatMoney(scopedMonthIncome)}`,
    });
    const outBarEl = h('div', {
      class: `fin-proportion-out${totalFlowMonth === 0 ? ' is-empty' : ''}`,
      title: `${trText('Salidas', 'Outflow')} (${anchorYm}): ${formatMoney(scopedMonthExpense)}`,
    });
    const targetInW = totalFlowMonth > 0 ? (scopedMonthIncome > 0 ? Math.max(4, inSharePct) : 0) : 50;
    const targetOutW = totalFlowMonth > 0 ? (scopedMonthExpense > 0 ? Math.max(4, outSharePct) : 0) : 50;
    if (isReducedAnim()) {
      inBarEl.style.width = `${targetInW}%`;
      outBarEl.style.width = `${targetOutW}%`;
    } else {
      inBarEl.style.width = '0%';
      outBarEl.style.width = '0%';
      scheduleChartAnim(() => {
        inBarEl.style.width = `${targetInW}%`;
        outBarEl.style.width = `${targetOutW}%`;
      });
    }

    const secondaryBal = formatSecondaryEquiv(scopedLiquidityCents);
    const currentMonthYmStr = todayIsoDate().slice(0, 7);
    const activeOblsAll = (Array.isArray(tr.obligations) ? tr.obligations : []).filter(
      (o) => isObligationActiveForYm(o, currentMonthYmStr) && (_selectedAccountFilter === 'all' || o.account_id === _selectedAccountFilter)
    );
    const pendingOblSumCents = activeOblsAll
      .filter((o) => !resolveObligationDueState(o).isPaid)
      .reduce((s, o) => s + Math.max(0, safeInt(o.amount_cents, 0)), 0);

    const activeFinanceProfileBadge = h(
      'span',
      {
        class: 'fin-active-profile-badge',
        'data-active-finance-profile': getActiveFinanceProfile(),
        title: trText('Cambiá entre Estudiante y Profesional desde Perfil o Personalizar vista', 'Switch between Student and Professional in Profile or Customize view'),
      },
      getActiveFinanceProfile() === 'student' ? trText('Estudiante', 'Student') : trText('Profesional', 'Professional')
    );

    const heroStrip = h(
      'section',
      { class: `fin-hero-strip is-vnext-unified${_activeFinanceTab === 'wallet' ? ' fin-hero-compact-bento' : ''}` },
      h(
        'div',
        { class: 'fin-hero-top' },
        h(
          'div',
          { class: 'fin-hero-brand' },
          activeFinanceProfileBadge
        ),
        h(
          'div',
          { class: 'fin-hero-controls' },
          expLevel !== 'low' ? tcLivePill : null,
          h(
            'button',
            {
              type: 'button',
              class: 'vnext-pill-btn is-accent fin-quick-add-btn',
              'data-fin-quick-tx': '1',
              'data-fin-new-tx': '1',
              'aria-label': trText('+ Movimiento', '+ Transaction'),
              title: trText('Registrar ingreso, gasto o transferencia al instante', 'Log income, expense, or transfer right away'),
              onClick: () => openEditTxModal(null, { kind: 'expense', account_id: defaultNewAcc, category: defaultExpCat }),
            },
            iconSvg('plus', 13),
            trText('Movimiento', 'Transaction')
          ),
          _activeFinanceTab === 'movements'
            ? h(
                'button',
                { type: 'button', class: 'fin-meta-pill', onClick: () => openAccountsManagerModal() },
                h('span', { style: { color: '#38BDF8', display: 'inline-flex' } }, financeIconSvg('bank', 12)),
                trText('Cuentas', 'Accounts')
              )
            : null,
          _activeFinanceTab === 'movements'
            ? h(
                'button',
                { type: 'button', class: 'fin-meta-pill', onClick: () => openCustomCategoriesModal() },
                h('span', { style: { color: '#A78BFA', display: 'inline-flex' } }, financeIconSvg('sliders', 12)),
                trText('Categorías', 'Categories')
              )
            : null,
          _activeFinanceTab === 'movements' && expLevel !== 'low'
            ? h(
                'button',
                {
                  type: 'button',
                  class: 'fin-meta-pill',
                  'data-open-payslip-calc': '1',
                  onClick: () => openPayslipCalculatorModal({ defaultAccountId: defaultNewAcc }),
                },
                h('span', { style: { color: '#34D399', display: 'inline-flex' } }, financeIconSvg('receipt', 12)),
                trText('Recibo de Sueldo', 'Payslip')
              )
            : null,
          h(
            'button',
            {
              type: 'button',
              class: 'fin-meta-pill',
              'data-fin-goto-tab': _activeFinanceTab === 'movements' ? 'wallet' : 'movements',
              onClick: () => switchFinanceSubTab(_activeFinanceTab === 'movements' ? 'wallet' : 'movements', container, tabParams),
            },
            h('span', { style: { color: '#22D3EE', display: 'inline-flex' } }, financeIconSvg(_activeFinanceTab === 'movements' ? 'bar-chart-2' : 'book', 12)),
            _activeFinanceTab === 'movements' ? trText('Ver Gráficos', 'View Charts') : trText('Ir a Movimientos', 'Open Ledger')
          ),
          _activeFinanceTab === 'movements'
            ? h(
                'button',
                {
                  type: 'button',
                  class: 'fin-meta-pill',
                  'data-fin-adjust-balance': '1',
                  title: trText('Ajustar centavos o diferencia menor contra tu saldo real en cuenta/billetera', 'Adjust minor cents/pesos difference to match real account balance'),
                  onClick: () => {
                    const targetAcc = selectedAccObj || subAccounts[0] || { id: defaultNewAcc, name: defaultNewAcc };
                    const curCents = safeInt(accountBalances[targetAcc.id], 0);
                    const inReal = h('input', {
                      type: 'text',
                      class: 'input mono',
                      value: (curCents / 100).toFixed(2),
                      placeholder: '0.00',
                    });
                    const selAcc = h(
                      'select',
                      { class: 'select' },
                      ...subAccounts.map((a) => h('option', { value: a.id, selected: a.id === targetAcc.id }, `${a.name} (${formatMoney(safeInt(accountBalances[a.id], 0))})`))
                    );
                    const diffPreview = h('div', { class: 'sub-hint mono', style: { marginTop: '4px' } }, '');
                    const syncDiff = () => {
                      const aId = selAcc.value;
                      const base = safeInt(accountBalances[aId], 0);
                      const parsed = parseCalculatorToCents(inReal.value, { allowZero: true });
                      if (parsed === null) {
                        diffPreview.textContent = trText('Ingresa un monto real válido.', 'Enter a valid real balance.');
                        return;
                      }
                      const delta = parsed - base;
                      diffPreview.textContent =
                        delta === 0
                          ? trText('Sin diferencia que ajustar.', 'No difference to adjust.')
                          : trText(`Ajuste automático: ${delta > 0 ? '+' : ''}${formatMoney(delta)} (${delta > 0 ? 'Ingreso' : 'Gasto'})`, `Auto adjustment: ${delta > 0 ? '+' : ''}${formatMoney(delta)}`);
                    };
                    selAcc.addEventListener('change', () => {
                      const base = safeInt(accountBalances[selAcc.value], 0);
                      inReal.value = (base / 100).toFixed(2);
                      syncDiff();
                    });
                    inReal.addEventListener('input', syncDiff);
                    syncDiff();
                    openModal({
                      title: trText('Ajustar saldo real (Reconciliación rápida)', 'Quick Balance Adjustment'),
                      body: h(
                        'div',
                        { style: { display: 'flex', flexDirection: 'column', gap: '10px' } },
                        h('p', { class: 'sub-hint', style: { margin: '0' } }, trText('Si se perdieron centavos, redondeos o pocos pesos, ingresa cuánto tienes realmente hoy y registramos la diferencia exacta.', 'Correct minor cents or rounding differences by entering your actual current balance.')),
                        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Cuenta / Billetera', 'Account / Wallet')), selAcc),
                        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Saldo real actual', 'Actual current balance')), inReal),
                        diffPreview
                      ),
                      footer: [
                        h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onClick: () => closeModal() }, trText('Cancelar', 'Cancel')),
                        h(
                          'button',
                          {
                            type: 'button',
                            class: 'btn btn-primary btn-sm',
                            onClick: async () => {
                              const aId = selAcc.value;
                              const base = safeInt(accountBalances[aId], 0);
                              const targetCents = parseCalculatorToCents(inReal.value, { allowZero: true });
                              if (targetCents === null) {
                                showToast(trText('Monto inválido.', 'Invalid amount.'), 'error');
                                return;
                              }
                              const delta = targetCents - base;
                              if (delta === 0) {
                                closeModal();
                                return;
                              }
                              try {
                                await dispatchAction('treasury.transaction.add', {
                                  kind: delta > 0 ? 'income' : 'expense',
                                  amount_cents: Math.abs(delta),
                                  concept: formatConceptWithAccount(aId, trText('Ajuste de saldo (redondeo)', 'Balance adjustment (rounding)')),
                                  category: delta > 0 ? 'extraordinary_inc' : defaultExpCat,
                                  ...(delta > 0 ? { income_class: 'extraordinary', is_reimbursement: true } : {}),
                                  account_id: aId,
                                  date: todayIsoDate(),
                                });
                                closeModal();
                                showToast(trText(`Saldo ajustado en ${delta > 0 ? '+' : ''}${formatMoney(delta)}.`, `Balance adjusted by ${delta > 0 ? '+' : ''}${formatMoney(delta)}.`), 'success', 2000);
                              } catch (err) {
                                showToast(err.message, 'error');
                              }
                            },
                          },
                          trText('Aplicar ajuste', 'Apply adjustment')
                        ),
                      ],
                    });
                  },
                },
                h('span', { style: { color: '#FBBF24', display: 'inline-flex' } }, financeIconSvg('sliders', 12)),
                trText('Ajustar saldo', 'Adjust balance')
              )
            : null
        )
      ),
      buildFinanceProfileBar({
        cmdState: store.commandState,
        onAfterSwitch: () => {
          _selectedAccountFilter = 'all';
          _selectedTxIds.clear();
          _txSearchQuery = '';
          _txMonthFilter = 'all';
          _txCategoryFilter = 'all';
          refreshWallet();
        },
      }),
      h(
        'div',
        { class: 'fin-hero-main' },
        h(
          'div',
          { class: 'fin-hero-balance-wrap' },
          h(
            'span',
            { class: 'fin-hero-eyebrow', style: { display: 'inline-flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' } },
            selectedAccObj
              ? trText(`Saldo en ${selectedAccObj.name}`, `Balance in ${selectedAccObj.name}`)
              : trText('Saldo Total Disponible', 'Total Available Balance'),
            buildHelpQBtn({
              title: trText('Tu plata disponible', 'Your available cash'),
              icon: 'wallet',
              explanation: trText(
                'Es toda la plata que tienes hoy sumando tus billeteras. Si aún te faltan pagar boletas este mes, resérvalas aparte.',
                'Total money across your wallets today. Keep upcoming monthly bills set aside separately.'
              ),
              formula: trText(
                `Tienes ${formatMoney(scopedLiquidityCents)}; tras restar ${formatMoney(pendingOblSumCents + fixedExpenseMonthly + pendingInstallmentsMonthly)} pendientes, quedan ~${formatMoney(scopedLiquidityCents - pendingOblSumCents - fixedExpenseMonthly - pendingInstallmentsMonthly)} libres.`,
                `You hold ${formatMoney(scopedLiquidityCents)}; after ${formatMoney(pendingOblSumCents + fixedExpenseMonthly + pendingInstallmentsMonthly)} due, ~${formatMoney(scopedLiquidityCents - pendingOblSumCents - fixedExpenseMonthly - pendingInstallmentsMonthly)} remains free.`
              ),
              items: subAccounts
                .map((a, i) => ({
                  label: a.name,
                  amountCents: Math.max(0, safeInt(accountBalances[a.id], 0)),
                  color: a.color || ['#38BDF8', '#34D399', '#A78BFA', '#FBBF24'][i % 4],
                  pct: totalBalance > 0 ? Math.round((Math.max(0, safeInt(accountBalances[a.id], 0)) / Math.max(1, totalBalance)) * 100) : 0,
                }))
                .filter((x) => x.amountCents > 0),
            })
          ),
          h(
            'div',
            { class: 'fin-hero-balance-row' },
            h(
              'strong',
              {
                class: 'fin-hero-balance mono',
                style: { color: scopedLiquidityCents >= 0 ? 'var(--text-primary)' : INK_DANGER },
              },
              formatMoney(scopedLiquidityCents)
            ),
            h(
              'span',
              { class: `fin-hero-net-pill mono ${scopedMonthNet >= 0 ? 'is-pos' : 'is-neg'}` },
              `${scopedMonthNet >= 0 ? '+' : ''}${formatMoney(scopedMonthNet)}`
            )
          ),
          h(
            'div',
            { class: 'fin-hero-subrow' },
            secondaryBal ? h('span', { class: 'mono' }, secondaryBal) : null,
            expLevel === 'high' && scopedPortfolioCents > 0
              ? h('span', { class: 'mono' }, `${trText('Portafolio', 'Portfolio')} ${formatMoney(scopedPortfolioCents)}`)
              : null,
            expLevel !== 'low' && fixedExpenseMonthly + pendingInstallmentsMonthly > 0
              ? h('span', { class: 'mono' }, `${trText('Compromisos/mes', 'Commitments/mo')} ${formatMoney(fixedExpenseMonthly + pendingInstallmentsMonthly)}`)
              : null
          )
        ),
        h(
          'div',
          { class: 'fin-proportion-wrap' },
          h(
            'div',
            { class: 'fin-proportion-head' },
            h('span', { class: 'fin-proportion-title' }, `${trText('Entradas vs Salidas', 'Inflow vs Outflow')} (${anchorYm})`),
            h(
              'span',
              { class: 'fin-proportion-pct mono' },
              totalFlowMonth > 0 ? `${inSharePct}% / ${outSharePct}%` : trText('Sin flujo en el mes', 'No flow this month')
            )
          ),
          h('div', { class: 'fin-proportion-bar', role: 'img', 'aria-label': trText('Proporción entradas vs salidas del mes', 'Monthly inflow vs outflow proportion') }, inBarEl, outBarEl),
          h(
            'div',
            { class: 'fin-proportion-legend' },
            h(
              'span',
              { class: 'fin-prop-item is-in' },
              h('span', { class: 'fin-prop-dot is-in' }),
              `${trText('Entró', 'In')} ${formatMoney(scopedMonthIncome)}`
            ),
            h(
              'span',
              { class: 'fin-prop-item is-out' },
              h('span', { class: 'fin-prop-dot is-out' }),
              `${trText('Salió', 'Out')} ${formatMoney(scopedMonthExpense)}`
            )
          )
        )
      )
    );

    let _cachedBankSel = null;
    const getBankSelector = () => {
      if (!_cachedBankSel) {
        _cachedBankSel = buildBankVisualSelector(
          subAccounts,
          accountBalances,
          totalBalance,
          allInvestments,
          container,
          tabParams,
          tr,
          { forcePills: _activeFinanceTab !== 'wallet' }
        );
      }
      return _cachedBankSel;
    };

    // =========================================================================
    // SECCIÓN DEDICADA 2: PRESUPUESTOS Y METAS (subTab: 'budget')
    // =========================================================================
    if (_activeFinanceTab === 'budget') {
      mountTreasurySubView(
        heroStrip,
        getBankSelector(),
        renderBudgetsSubView(tr, accountScopedTx, {
          expLevel,
          scopedLiquidityCents,
          scopedInvestments,
          onRefresh: () => renderTreasuryModule(container, tabParams),
          onGoInflation: () => {
            _inflationAdjustTarget = 'budgets';
            switchFinanceSubTab('inflation', container, tabParams);
          },
        })
      );
      return;
    }

    // =========================================================================
    // SECCIÓN DEDICADA 3: CALENDARIO FINANCIERO -> Redirigido a Calendario Unificado
    // =========================================================================
    if (_activeFinanceTab === 'calendar') {
      _activeFinanceTab = 'wallet';
      window.setTimeout(() => openUnifiedCalendarModal({ context: 'finance' }), 0);
    }

    // =========================================================================
    // SECCIÓN DEDICADA 4: BI PERSONAL (subTab: 'bi')
    // =========================================================================
    if (_activeFinanceTab === 'bi') {
      mountTreasurySubView(
        heroStrip,
        getBankSelector(),
        renderBiPersonalView(
          tr,
          accountScopedTx,
          subAccounts,
          accountBalances,
          scopedLiquidityCents,
          scopedInvestments,
          scopedRecurring,
          scopedInstallments,
          () => renderTreasuryModule(container, tabParams)
        )
      );
      return;
    }

    // =========================================================================
    // SECCIÓN DEDICADA 5: IMPUESTOS, SERVICIOS Y VENCIMIENTOS (subTab: 'obligations')
    // =========================================================================
    if (_activeFinanceTab === 'obligations') {
      mountTreasurySubView(
        heroStrip,
        getBankSelector(),
        renderObligationsSubView(tr, subAccounts, container, tabParams, scopedLiquidityCents)
      );
      return;
    }

    // =========================================================================
    // SECCIÓN DEDICADA 6: INFLACIÓN (IPC) Y DÓLAR (Sub-Barra 3D de 2 íconos)
    // =========================================================================
    if (_activeFinanceTab === 'inflation') {
      const inflationSubNav = buildFinance3dSubNavBar(
        [
          { id: 'ipc', icon: 'percent', label: 'Inflación (IPC)', labelEn: 'Inflation (CPI)' },
          { id: 'dollar', icon: 'trending', label: 'Dólar', labelEn: 'USD Exchange' },
        ],
        _activeInflationSubView,
        (nextSv) => {
          if (_activeInflationSubView === nextSv) return;
          _activeInflationSubView = nextSv;
          scheduleTreasuryRender(container, { ...tabParams, subTab: 'inflation', inflationTab: nextSv });
        },
        {
          ariaLabel: trText('Subsecciones de Inflación y Dólar', 'Inflation & USD Subsections'),
          dataWrap: 'inflation',
          dataTabAttr: 'data-inflation-subtab',
        }
      );

      const infBody =
        _activeInflationSubView === 'dollar'
          ? buildDollarHub({
              tr,
              allTransactions: accountScopedTx,
              anchorYm,
              formatMoney,
              onRefresh: () => scheduleTreasuryRender(container, { ...tabParams, subTab: 'inflation', inflationTab: 'dollar' }),
            })
          : renderInflationSubView(tr, subAccounts, container, tabParams, formatMoney);

      mountTreasurySubView(heroStrip, inflationSubNav, infBody);
      return;
    }

    // Auto-archivado no destructivo al ingresar a un nuevo mes (sin borrar historial)
    if (!isConsolidatedFinanceActive()) {
      maybeTriggerAutoMonthRollover(tr);
    }

    // =========================================================================
    // SECCIÓN 4: DESPENSA Y STOCK (subTab: 'stock')
    // =========================================================================
    if (_activeFinanceTab === 'stock') {
      const stockBody = buildStockPantryView({
        tr,
        subAccounts,
        anchorYm,
        formatMoney,
        marketState: _marketState,
        onRefresh: () => scheduleTreasuryRender(container, { ...tabParams, subTab: 'stock' }),
        onOpenEntertainment: (it) => {
          if (typeof window.__aegisNavigateToApp === 'function') {
            const targetView = String(it?.category || '').toLowerCase().includes('mesa')
              ? 'entertainment-boardgames'
              : 'entertainment-media';
            window.__aegisNavigateToApp('entertainment', targetView, { query: it?.name || '' });
          }
        },
      });
      mountTreasurySubView(stockBody);
      return;
    }

    // =========================================================================
    // SECCIÓN 8: ARCHIVO MENSUAL -> Redirigido al módulo dedicado Archivero
    // =========================================================================
    if (_activeFinanceTab === 'archive') {
      _activeFinanceTab = 'wallet';
      if (typeof window.__aegisNavigateToApp === 'function') {
        window.__aegisNavigateToApp('archive', 'archive-years');
        return;
      }
    }

    // =========================================================================
    // SECCIÓN CONDICIONAL 7: IGLESIA, DIEZMOS Y OFRENDAS (subTab: 'church')
    // =========================================================================
    if (_activeFinanceTab === 'church') {
      const churchKeywords = ['diezmo', 'tithe', 'ofrenda', 'offering', 'iglesia', 'church', 'primicia', 'misiones'];
      const isChurchTx = (tx) => {
        if (!tx || tx.deleted_at || tx.kind !== 'expense') return false;
        const cat = String(tx.category || '').toLowerCase();
        const ccat = String(tx.custom_category || '').toLowerCase();
        const concept = String(tx.concept || tx.note || '').toLowerCase();
        return churchKeywords.some((kw) => cat.includes(kw) || ccat.includes(kw) || concept.includes(kw));
      };
      const isTitheTx = (tx) => {
        const cat = String(tx?.category || '').toLowerCase();
        const ccat = String(tx?.custom_category || '').toLowerCase();
        const concept = String(tx?.concept || tx?.note || '').toLowerCase();
        return cat.includes('diezmo') || cat.includes('tithe') || ccat.includes('diezmo') || concept.includes('diezmo') || concept.includes('tithe');
      };
      const churchTxAll = accountScopedTx.filter(isChurchTx);
      const churchTxMonth = churchTxAll.filter((tx) => String(tx.date || '').startsWith(anchorYm));
      const allReserves = Array.isArray(tr.tithe_reserves) ? tr.tithe_reserves : [];
      const activeReserves = allReserves.filter((r) => r && r.status === 'reserved');
      const monthActiveReserves = activeReserves.filter((r) => String(r.ym || '').startsWith(anchorYm));
      const reservedTitheMonthCents = monthActiveReserves
        .filter((r) => r.kind === 'diezmo')
        .reduce((s, r) => s + Math.max(0, safeInt(r.amount_cents, 0)), 0);
      const totalReservedAllCents = activeReserves.reduce((s, r) => s + Math.max(0, safeInt(r.amount_cents, 0)), 0);

      // Diezmo 10% estrictamente sobre categorías computables (excluye transferencias internas y reintegros)
      const titheBaseCents = Math.max(0, safeInt(classifiedMonthIncome.titheBaseIncomeCents, 0));
      const suggestedTitheCents = Math.round(titheBaseCents * 0.1);
      const tithePaidMonthCents = churchTxMonth.filter(isTitheTx).reduce((s, tx) => s + safeInt(tx.amount_cents, 0), 0);
      const offeringsPaidMonthCents = churchTxMonth.filter((tx) => !isTitheTx(tx)).reduce((s, tx) => s + safeInt(tx.amount_cents, 0), 0);
      const titheCoveredMonthCents = tithePaidMonthCents + reservedTitheMonthCents;
      const titheRemainingCents = Math.max(0, suggestedTitheCents - titheCoveredMonthCents);
      const tithePctDone = suggestedTitheCents > 0 ? Math.min(100, Math.round((titheCoveredMonthCents / suggestedTitheCents) * 100)) : 0;

      const titheByCls = classifiedMonthIncome.titheByClass || {};
      const sourceBreakdownPills = [
        { id: 'fixed_salary', label: trText('De Sueldo', 'From Salary'), base: safeInt(titheByCls.fixed_salary, 0), color: '#34D399' },
        { id: 'other_fixed_income', label: trText('De Otros Fijos', 'From Other Fixed'), base: safeInt(titheByCls.other_fixed_income, 0), color: '#FBBF24' },
        { id: 'variable_activity', label: trText('De Actividad Variable', 'From Variable Work'), base: safeInt(titheByCls.variable_activity, 0), color: '#38BDF8' },
      ].filter((s) => s.base > 0);

      let churchKind = 'diezmo';
      let churchAmountVal = titheRemainingCents > 0 ? centsToInputStr(titheRemainingCents) : '';
      let churchAcc = defaultNewAcc;
      let churchNote = '';

      const churchKindLabels = {
        diezmo: trText('Diezmo (10%)', 'Tithe (10%)'),
        ofrendas: trText('Ofrenda', 'Offering'),
        primicias: trText('Primicias', 'Firstfruits'),
        misiones: trText('Misiones / Ayuda', 'Missions / Charity'),
      };

      const inChurchAmt = h('input', {
        type: 'text',
        class: 'input mono',
        placeholder: '0,00',
        value: churchAmountVal,
        'data-church-amount': '1',
        onInput: (e) => { churchAmountVal = e.target.value; },
      });
      const inChurchNote = h('input', {
        type: 'text',
        class: 'input',
        placeholder: trText('Ej: Iglesia Central · Culto domingo', 'Ex: Local Church · Sunday service'),
        'data-church-note': '1',
        onInput: (e) => { churchNote = e.target.value; },
      });
      const selChurchType = h(
        'select',
        { class: 'select', 'data-church-type': '1', onChange: (e) => { churchKind = e.target.value; } },
        h('option', { value: 'diezmo' }, churchKindLabels.diezmo),
        h('option', { value: 'ofrendas' }, churchKindLabels.ofrendas),
        h('option', { value: 'primicias' }, churchKindLabels.primicias),
        h('option', { value: 'misiones' }, churchKindLabels.misiones)
      );
      const selChurchAcc = h(
        'select',
        { class: 'select', 'data-church-account': '1', onChange: (e) => { churchAcc = e.target.value; } },
        ...subAccounts.map((acc) => h('option', { value: acc.id, selected: acc.id === churchAcc }, acc.name))
      );

      // Registrar como ENTREGADO (crea egreso real sobre la billetera elegida)
      const submitChurchEntry = async (customCents = null, customKind = null) => {
        const cents = customCents !== null ? customCents : parseCalculatorToCents(churchAmountVal);
        if (!cents || cents <= 0) {
          showToast(trText('Ingresá un monto válido mayor a 0.', 'Enter a valid amount greater than 0.'), 'error');
          return;
        }
        const kindKey = customKind || churchKind || 'diezmo';
        const label = churchKindLabels[kindKey] || 'Diezmo (10%)';
        const cleanText = churchNote.trim() ? `${label} · ${churchNote.trim()}` : label;
        try {
          await dispatchAction('treasury.transaction.add', {
            kind: 'expense',
            amount_cents: cents,
            category: kindKey,
            account_id: churchAcc,
            date: todayIsoDate(),
            concept: formatConceptWithAccount(churchAcc, cleanText),
          });
          showToast(trText(`${label} (${formatMoney(cents)}) entregado y debitado de tu billetera.`, `${label} (${formatMoney(cents)}) delivered & debited from wallet.`), 'success', 2400);
        } catch (err) {
          showToast(err?.message || trText('No se pudo registrar el aporte.', 'Could not save entry.'), 'error');
        }
      };

      // Registrar como APARTADO / RESERVADO (NO descuenta saldo físico de billetera; solo resta del Saldo Libre Real)
      const submitChurchReserve = async (customCents = null, customKind = null) => {
        const cents = customCents !== null ? customCents : parseCalculatorToCents(churchAmountVal);
        if (!cents || cents <= 0) {
          showToast(trText('Ingresá un monto válido mayor a 0.', 'Enter a valid amount greater than 0.'), 'error');
          return;
        }
        const kindKey = customKind || churchKind || 'diezmo';
        try {
          await dispatchAction('treasury.tithe_reserve.save', {
            ym: anchorYm,
            amount_cents: cents,
            kind: kindKey,
            account_id: churchAcc,
            source_label: churchKindLabels[kindKey] || 'Diezmo (10%)',
            note: churchNote.trim(),
            date: todayIsoDate(),
          });
          showToast(trText(`Apartaste ${formatMoney(cents)} sin descontar todavía tu billetera (reservado del Saldo Libre Real).`, `Reserved ${formatMoney(cents)} without debiting wallet yet.`), 'success', 2800);
        } catch (err) {
          showToast(err?.message || trText('No se pudo apartar la reserva.', 'Could not save reserve.'), 'error');
        }
      };

      // Evolución mensual (últimos 6 meses): Diezmos vs. Ofrendas/Primicias/Misiones
      const churchCt = getActiveChartTheme();
      const churchMonths = [];
      for (let i = 5; i >= 0; i -= 1) {
        churchMonths.push(addMonthsToYm(anchorYm, -i));
      }
      const titheMonthlySeries = churchMonths.map((m) =>
        churchTxAll.filter((t) => String(t.date || '').startsWith(m) && isTitheTx(t)).reduce((s, t) => s + safeInt(t.amount_cents, 0), 0)
      );
      const offMonthlySeries = churchMonths.map((m) =>
        churchTxAll.filter((t) => String(t.date || '').startsWith(m) && !isTitheTx(t)).reduce((s, t) => s + safeInt(t.amount_cents, 0), 0)
      );

      const exportChurchCsv = async () => {
        const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
        const numAr = (c) => (safeInt(c, 0) / 100).toFixed(2).replace('.', ',');
        const lines = [
          ['Fecha', 'Estado', 'Tipo', 'Concepto', 'Cuenta', 'Monto'].map(esc).join(';'),
          ...activeReserves.map((r) => [r.date || r.ym, 'Apartado (Reservado)', churchKindLabels[r.kind] || r.kind, r.note || r.source_label || '', r.account_id || '', numAr(r.amount_cents)].map(esc).join(';')),
          ...churchTxAll.map((tx) => {
            const d = extractTxAccount(tx, subAccounts);
            return [tx.date || '', 'Entregado', tx.category || 'diezmo', d.cleanConcept || '', d.accountLabel || '', numAr(tx.amount_cents)].map(esc).join(';');
          }),
        ];
        await saveCsvNativeWithDialog(`AEGIS_Iglesia_Diezmo_${anchorYm}.csv`, `\uFEFF${lines.join('\r\n')}`);
      };

      const currentIncRules = getNormalizedIncomeRules(tr);
      const setTitheBasisForClass = async (clsKey, basisVal) => {
        const nextRules = getNormalizedIncomeRules(tr);
        if (!nextRules[clsKey]) nextRules[clsKey] = { labor_salary: true, base_budget: true, fixed_coverage: true, tithe: true, tithe_basis: 'net' };
        nextRules[clsKey].tithe_basis = basisVal === 'gross' ? 'gross' : 'net';
        if (store.commandState?.treasury) store.commandState.treasury.income_rules = nextRules;
        try {
          await dispatchAction('treasury.config', { income_rules: nextRules }, { recordUndo: false, silent: true });
          showToast(
            basisVal === 'gross'
              ? trText('Diezmo configurado sobre monto BRUTO para esta fuente.', 'Tithe set to GROSS basis for this source.')
              : trText('Diezmo configurado sobre monto NETO para esta fuente.', 'Tithe set to NET basis for this source.'),
            'success',
            1800
          );
          scheduleTreasuryRender(container, { ...tabParams, sectionTab: 'church' });
        } catch (err) {
          showToast(err?.message || trText('No se pudo actualizar la base de cálculo.', 'Could not update tithe basis.'), 'error');
        }
      };

      const titheBasisSources = [
        { id: 'fixed_salary', label: trText('Sueldo', 'Salary'), color: '#34D399' },
        { id: 'other_fixed_income', label: trText('Otros Fijos', 'Fixed Income'), color: '#FBBF24' },
        { id: 'variable_activity', label: trText('Variables / Caja', 'Variable'), color: '#38BDF8' },
      ];

      const titheBasisBar = h(
        'div',
        {
          'data-church-tithe-basis-bar': '1',
          style: {
            display: 'flex',
            flexWrap: 'wrap',
            gap: '8px',
            padding: '9px 11px',
            borderRadius: '10px',
            background: 'var(--bg-inset)',
            border: '1px solid var(--border-hairline)',
            alignItems: 'center',
            justifyContent: 'space-between',
          },
        },
        h(
          'div',
          { style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
          h('span', { style: { fontSize: '12px', fontWeight: '700', color: 'var(--text-primary)' } }, trText('Base del 10% por fuente:', '10% Basis per Source:')),
          buildHelpQBtn({
            title: trText('Diezmo sobre Bruto vs. Neto', 'Gross vs. Net Tithe'),
            summary: trText(
              'Elegí de forma independiente para Sueldo (recibo), Ingresos Fijos y Variables (Caja Diaria) si calculás el 10% sobre el total Bruto (antes de descuentos/costos) o sobre el Neto en mano.',
              'Independently choose for Salary, Fixed Income, and Variable Work whether your 10% is calculated on Gross (before deductions/costs) or Net take-home pay.'
            ),
            tooltip: trText('¿Bruto o Neto por fuente?', 'Gross or Net per source?'),
          })
        ),
        h(
          'div',
          { style: { display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' } },
          ...titheBasisSources.map((src) => {
            const activeBasis = currentIncRules[src.id]?.tithe_basis === 'gross' ? 'gross' : 'net';
            const mkPill = (val, lbl) =>
              h(
                'button',
                {
                  type: 'button',
                  class: `btn btn-xs ${activeBasis === val ? 'btn-primary' : 'btn-ghost'}`,
                  style: { fontSize: '11px', padding: '3px 8px' },
                  'data-church-tithe-basis-btn': `${src.id}:${val}`,
                  onClick: () => { void setTitheBasisForClass(src.id, val); },
                },
                lbl
              );
            return h(
              'div',
              {
                style: {
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '3px 7px',
                  borderRadius: '999px',
                  background: 'var(--bg-surface)',
                  border: '1px solid var(--border-hairline)',
                },
              },
              h('span', { style: { width: '7px', height: '7px', borderRadius: '99px', background: src.color } }),
              h('span', { style: { fontSize: '11.5px', fontWeight: '600', color: 'var(--text-secondary)' } }, src.label),
              mkPill('net', trText('Neto', 'Net')),
              mkPill('gross', trText('Bruto', 'Gross'))
            );
          })
        )
      );

      const titheBreakdownCard = h(
        'article',
        { class: 'visual-section-card', 'data-church-tithe-base': '1', style: { padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: '10px' } },
        h(
          'div',
          { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
          h('strong', { style: { fontSize: '13.5px' } }, trText(`Base de Cálculo del Diezmo 10% (${anchorYm})`, `Tithe 10% Calculation Base (${anchorYm})`)),
          h('span', { class: 'tag cyan mono' }, `${trText('Base computable:', 'Computable base:')} ${formatMoney(titheBaseCents)} → 10% = ${formatMoney(suggestedTitheCents)}`)
        ),
        titheBasisBar,
        sourceBreakdownPills.length > 0
          ? h(
              'div',
              { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' }, 'data-church-source-breakdown': '1' },
              ...sourceBreakdownPills.map((sp) =>
                h(
                  'span',
                  { class: 'tag mono', style: { borderColor: `${sp.color}55`, color: sp.color, fontSize: '11.5px' } },
                  `${sp.label}: 10% = ${formatMoney(Math.round(sp.base * 0.1))} (base ${formatMoney(sp.base)})`
                )
              )
            )
          : null,
        h(
          'div',
          { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '10px' } },
          h(
            'div',
            { style: { padding: '9px 11px', borderRadius: '9px', background: 'rgba(52, 211, 153, 0.08)', border: '1px solid rgba(52, 211, 153, 0.25)' } },
            h('strong', { style: { fontSize: '12px', color: '#34D399', display: 'block', marginBottom: '5px' } }, `${trText('Incluidos en el 10%', 'Included in 10%')} (${classifiedMonthIncome.titheIncludedItems.length})`),
            classifiedMonthIncome.titheIncludedItems.length > 0
              ? h(
                  'div',
                  { style: { display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11.5px' } },
                  ...classifiedMonthIncome.titheIncludedItems.slice(0, 12).map((it) => {
                    const diffNote =
                      safeInt(it.gross_amount_cents, 0) > safeInt(it.net_amount_cents, 0)
                        ? ` · ${it.tithe_basis === 'gross' ? trText('Bruto', 'Gross') : trText('Neto', 'Net')}`
                        : '';
                    return h(
                      'div',
                      { style: { display: 'flex', justifyContent: 'space-between', gap: '8px' } },
                      h('span', null, `${extractTxAccount(it.tx, subAccounts).cleanConcept} (${getIncomeClassLabel(it.incomeClass)}${diffNote})`),
                      h('strong', { class: 'mono', style: { color: '#34D399' } }, formatMoney(it.amount_cents))
                    );
                  })
                )
              : h('span', { class: 'sub-hint', style: { fontSize: '11px' } }, trText('No hay ingresos computables para Diezmo este mes.', 'No computable income for tithe this month.'))
          ),
          h(
            'div',
            { style: { padding: '9px 11px', borderRadius: '9px', background: 'var(--bg-inset)', border: '1px solid var(--border-hairline)' } },
            h('strong', { style: { fontSize: '12px', color: 'var(--text-secondary)', display: 'block', marginBottom: '5px' } }, `${trText('Excluidos (Transferencias / Reintegros / Extraord.)', 'Excluded (Transfers / Reimbursements / Extra)')} (${classifiedMonthIncome.titheExcludedItems.length})`),
            classifiedMonthIncome.titheExcludedItems.length > 0
              ? h(
                  'div',
                  { style: { display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11.5px' } },
                  ...classifiedMonthIncome.titheExcludedItems.slice(0, 12).map((it) =>
                    h(
                      'div',
                      { style: { display: 'flex', justifyContent: 'space-between', gap: '8px' } },
                      h('span', { class: 'sub-hint' }, `${extractTxAccount(it.tx, subAccounts).cleanConcept} · ${it.reason}`),
                      h('span', { class: 'mono sub-hint' }, formatMoney(it.amount_cents))
                    )
                  )
                )
              : h('span', { class: 'sub-hint', style: { fontSize: '11px' } }, trText('Sin movimientos excluidos en el período.', 'No excluded items this period.'))
          )
        ),
        buildIncomeRulesConfigPanel(tr, { compact: true, collapsible: true, isReligious: true })
      );

      const churchSection = h(
        'section',
        { class: 'fin-church-section', 'data-fin-church-section': '1', style: { display: 'flex', flexDirection: 'column', gap: '16px' } },
        h(
          'div',
          { class: 'fin-exec-summary-grid' },
          h(
            'article',
            { class: 'fin-exec-kpi-card' },
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' } },
              h('span', { class: 'fin-exec-kpi-label' }, trText('Diezmo Sugerido (10% Computable)', 'Suggested Tithe (10% Computable)')),
              buildHelpQBtn({
                title: trText('¿Cómo se calcula el 10% del Diezmo?', 'How is the 10% Tithe calculated?'),
                explanation: trText(
                  'Se toma únicamente la suma de tus ingresos computables del mes (Sueldo, Otros Fijos y Actividad Variable si está activa). Las transferencias entre tus propias billeteras y los reintegros se excluyen automáticamente.',
                  'Uses only your computable monthly income. Transfers between your own wallets and reimbursements are always excluded.'
                ),
                tooltip: trText('Ayuda sobre el cálculo del 10%', 'Help on 10% calculation'),
              })
            ),
            h('strong', { class: 'fin-exec-kpi-value mono', style: { color: INK_CYAN }, 'data-church-suggested': '1' }, formatMoney(suggestedTitheCents)),
            h('span', { class: 'fin-exec-kpi-sub' }, `${trText('Base computable:', 'Computable base:')} ${formatMoney(titheBaseCents)}`)
          ),
          h(
            'article',
            { class: 'fin-exec-kpi-card' },
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' } },
              h('span', { class: 'fin-exec-kpi-label' }, trText('Apartado / Reservado (En Billetera)', 'Reserved (Still in Wallet)')),
              buildHelpQBtn({
                title: trText('Apartado vs. Entregado', 'Reserved vs. Delivered'),
                explanation: trText(
                  'Cuando pulsás "Apartar", el dinero sigue físicamente en tu billetera (no descuenta tu saldo bancario real), pero se descuenta de tu "Saldo Libre Real Hoy" para recordarte que está separado. Solo cuando pulsás "Marcar Entregado" se registra el egreso real en la billetera.',
                  '"Reserved" keeps funds in your wallet balance while deducting them from "Real Free Cash Today". Only "Mark Delivered" creates the real wallet expense.'
                ),
                tooltip: trText('¿Qué significa Apartado vs. Entregado?', 'What is Reserved vs. Delivered?'),
              })
            ),
            h('strong', { class: 'fin-exec-kpi-value mono', style: { color: '#A78BFA' }, 'data-church-reserved': '1' }, formatMoney(totalReservedAllCents)),
            h('span', { class: 'fin-exec-kpi-sub' }, trText('Se resta del Saldo Libre Real sin descontar saldo físico', 'Subtracted from Free Cash Today without debiting wallet'))
          ),
          h(
            'article',
            { class: 'fin-exec-kpi-card' },
            h('span', { class: 'fin-exec-kpi-label' }, trText('Diezmo Entregado (Mes)', 'Tithe Delivered (Mo)')),
            h('strong', { class: 'fin-exec-kpi-value mono', style: { color: INK_EMERALD }, 'data-church-paid': '1' }, formatMoney(tithePaidMonthCents)),
            h('div', { class: 'fin-bento-thin-track', style: { marginTop: '6px' } }, h('div', { class: 'fin-bento-thin-fill', style: { width: `${tithePctDone}%`, background: 'var(--accent-emerald)' } })),
            titheRemainingCents > 0
              ? h('span', { class: 'fin-exec-kpi-sub', style: { color: INK_AMBER } }, `${trText('Falta apartar/entregar:', 'Remaining:')} ${formatMoney(titheRemainingCents)}`)
              : h('span', { class: 'fin-exec-kpi-sub', style: { color: INK_EMERALD } }, trText('Diezmo del mes cubierto', 'Monthly tithe covered'))
          ),
          h(
            'article',
            { class: 'fin-exec-kpi-card' },
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' } },
              h('span', { class: 'fin-exec-kpi-label' }, trText('Ofrendas, Primicias y Misiones', 'Offerings, Firstfruits & Missions')),
              buildHelpQBtn({
                title: trText('Diezmo, Ofrenda, Primicias y Misiones', 'Tithe, Offering, Firstfruits & Missions'),
                explanation: trText(
                  '• Diezmo: 10% sobre tus ingresos computables.\n• Ofrenda: aporte voluntario adicional al diezmo.\n• Primicias: entrega especial del primer fruto/ingreso del año o proyecto.\n• Misiones / Ayuda: aportes destinados a misiones o acción social.',
                  '• Tithe: 10% of computable income.\n• Offering: voluntary gift above tithe.\n• Firstfruits: special first-fruit contribution.\n• Missions / Charity: outreach or benevolence giving.'
                ),
                tooltip: trText('Diferencia entre Diezmo, Ofrenda, Primicias y Misiones', 'Difference between Tithe, Offering, Firstfruits & Missions'),
              })
            ),
            h('strong', { class: 'fin-exec-kpi-value mono', style: { color: INK_CYAN } }, formatMoney(offeringsPaidMonthCents)),
            h('span', { class: 'fin-exec-kpi-sub' }, `${churchTxMonth.length} ${trText('entregas este mes', 'deliveries this month')}`)
          )
        ),
        titheBreakdownCard,
        h(
          'article',
          { class: 'visual-section-card', style: { padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: '12px' } },
          h(
            'div',
            { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
            h(
              'div',
              { style: { display: 'inline-flex', alignItems: 'center', gap: '7px' } },
              h('strong', { style: { fontSize: '14px' } }, trText('Apartar o Entregar Diezmo / Ofrenda', 'Reserve or Deliver Tithe / Offering')),
              buildHelpQBtn({
                title: trText('¿Cuándo descuenta de mi billetera?', 'When does it debit my wallet?'),
                explanation: trText(
                  'Si elegís "Apartar", queda como reserva visual sin modificar el saldo de tu billetera. Si elegís "Registrar como Entregado", genera el movimiento de gasto real en la billetera seleccionada.',
                  'Choosing "Reserve" tracks the reserve without changing wallet balance. Choosing "Record as Delivered" creates a real expense transaction on the selected wallet.'
                ),
                tooltip: trText('Ayuda: Apartar vs. Entregar', 'Help: Reserve vs. Deliver'),
              })
            ),
            titheRemainingCents > 0
              ? h(
                  'div',
                  { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } },
                  h(
                    'button',
                    {
                      type: 'button',
                      class: 'btn btn-soft btn-xs',
                      'data-church-reserve-remaining': '1',
                      onClick: () => void submitChurchReserve(titheRemainingCents, 'diezmo'),
                    },
                    trText(`Apartar restante (${formatMoney(titheRemainingCents)})`, `Reserve remaining (${formatMoney(titheRemainingCents)})`)
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      class: 'btn btn-primary btn-xs',
                      'data-church-pay-remaining': '1',
                      onClick: () => void submitChurchEntry(titheRemainingCents, 'diezmo'),
                    },
                    trText('Entregar restante ahora', 'Deliver remaining now')
                  )
                )
              : null
          ),
          h(
            'div',
            { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(165px, 1fr))', gap: '10px', alignItems: 'end' } },
            h('div', { class: 'form-field' }, h('label', { class: 'form-label' }, trText('Tipo', 'Type')), selChurchType),
            h('div', { class: 'form-field' }, h('label', { class: 'form-label' }, trText('Monto ($)', 'Amount ($)')), inChurchAmt),
            h('div', { class: 'form-field' }, h('label', { class: 'form-label' }, trText('Billetera de origen', 'Wallet')), selChurchAcc),
            h('div', { class: 'form-field' }, h('label', { class: 'form-label' }, trText('Iglesia / Nota', 'Church / Note')), inChurchNote)
          ),
          h(
            'div',
            { style: { display: 'flex', justifyContent: 'flex-end', gap: '8px', flexWrap: 'wrap' } },
            h(
              'button',
              { type: 'button', class: 'btn btn-soft btn-sm', 'data-church-reserve-btn': '1', onClick: () => void submitChurchReserve() },
              financeIconSvg('shield', 13),
              trText('Apartar (Reservar sin descontar billetera)', 'Reserve (Keep in wallet)')
            ),
            h(
              'button',
              { type: 'button', class: 'btn btn-primary btn-sm', 'data-church-save-btn': '1', onClick: () => void submitChurchEntry() },
              financeIconSvg('check', 13),
              trText('Registrar como Entregado', 'Record as Delivered')
            )
          )
        ),
        activeReserves.length > 0
          ? h(
              'article',
              { class: 'visual-section-card', 'data-church-reserves-list': '1', style: { padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: '8px', borderColor: 'rgba(167, 139, 250, 0.35)' } },
              h('strong', { style: { fontSize: '13.5px', color: '#A78BFA' } }, `${trText('Reservas Apartadas Pendientes de Entrega', 'Reserved Funds Pending Delivery')} (${activeReserves.length})`),
              ...activeReserves.map((rv) => {
                const accName = subAccounts.find((a) => a.id === rv.account_id)?.name || rv.account_id || trText('Billetera principal', 'Primary wallet');
                return h(
                  'div',
                  {
                    'data-tithe-reserve-row': rv.id,
                    style: {
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '10px',
                      padding: '8px 10px',
                      borderRadius: '10px',
                      background: 'rgba(167, 139, 250, 0.08)',
                      border: '1px solid rgba(167, 139, 250, 0.25)',
                      flexWrap: 'wrap',
                    },
                  },
                  h(
                    'div',
                    null,
                    h('strong', { style: { fontSize: '12.5px' } }, `${churchKindLabels[rv.kind] || rv.kind}${rv.note ? ` · ${rv.note}` : ''}`),
                    h('div', { class: 'sub-hint', style: { fontSize: '11px' } }, `${rv.date || rv.ym} · ${accName} · ${trText('Apartado (sin descontar billetera)', 'Reserved (wallet untouched)')}`)
                  ),
                  h(
                    'div',
                    { style: { display: 'inline-flex', alignItems: 'center', gap: '8px' } },
                    h('strong', { class: 'mono', style: { color: '#A78BFA' } }, formatMoney(safeInt(rv.amount_cents, 0))),
                    h(
                      'button',
                      {
                        type: 'button',
                        class: 'btn btn-primary btn-xs',
                        'data-deliver-reserve-btn': rv.id,
                        onClick: async () => {
                          try {
                            await dispatchAction('treasury.tithe_reserve.deliver', { id: rv.id, account_id: rv.account_id || churchAcc });
                            showToast(trText('Diezmo marcado como Entregado: se registró el egreso en tu billetera y se liberó la reserva.', 'Marked as Delivered: wallet debited & reserve released.'), 'success', 2800);
                          } catch (err) {
                            showToast(err?.message || trText('No se pudo entregar la reserva.', 'Could not deliver reserve.'), 'error');
                          }
                        },
                      },
                      trText('✓ Marcar Entregado', '✓ Mark Delivered')
                    ),
                    h(
                      'button',
                      {
                        type: 'button',
                        class: 'btn btn-ghost btn-icon btn-xs',
                        title: trText('Eliminar reserva', 'Delete reserve'),
                        onClick: async () => {
                          await dispatchAction('treasury.tithe_reserve.delete', { id: rv.id });
                          showToast(trText('Reserva eliminada.', 'Reserve removed.'), 'info', 1800);
                        },
                      },
                      financeIconSvg('trash', 12)
                    )
                  )
                );
              })
            )
          : null,
        h(
          'div',
          { class: 'fin-chart-card' },
          h(
            'div',
            { class: 'fin-chart-head' },
            h('span', { class: 'fin-chart-title', style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } }, financeIconSvg('bar-chart', 14), trText('Evolución Mensual: Diezmos vs. Ofrendas (6 meses)', 'Monthly Evolution: Tithe vs. Offerings (6 months)')),
            h(
              'button',
              { type: 'button', class: 'btn btn-ghost btn-xs', 'data-church-export-csv': '1', onClick: () => void exportChurchCsv() },
              financeIconSvg('download', 12),
              trText('Exportar CSV (;)', 'Export CSV (;)')
            )
          ),
          buildEChartBars({
            labels: churchMonths.map((m) => m.slice(5)),
            series: [
              { name: trText('Diezmo (10%)', 'Tithe (10%)'), color: '#34D399', data: titheMonthlySeries },
              { name: trText('Ofrendas / Primicias / Misiones', 'Offerings / Missions'), color: '#38BDF8', data: offMonthlySeries },
            ],
            height: 195,
            valueFormatter: (v) => formatMoney(v),
            axisFormatter: (v) => formatCompactAxis(v),
            ariaLabel: trText('Evolución mensual de diezmos y ofrendas', 'Monthly tithe and offerings chart'),
            theme: churchCt,
          })
        ),
        h(
          'article',
          { class: 'visual-section-card', style: { padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: '10px' } },
          h('strong', { style: { fontSize: '14px' } }, trText('Historial de Diezmos y Ofrendas Entregados', 'Delivered Tithe & Offerings History')),
          churchTxAll.length > 0
            ? h(
                'div',
                { style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
                ...churchTxAll.slice(0, 20).map((tx) => {
                  const txDisp = extractTxAccount(tx, subAccounts);
                  return h(
                    'div',
                    {
                      style: {
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '10px',
                        padding: '8px 10px',
                        borderRadius: '10px',
                        background: 'var(--bg-inset)',
                        border: '1px solid var(--border-hairline)',
                      },
                    },
                    h('div', null, h('strong', { style: { fontSize: '12.5px' } }, txDisp.cleanConcept || tx.category || 'Aporte'), h('div', { class: 'sub-hint', style: { fontSize: '11px' } }, `${tx.date || ''} · ${txDisp.accountLabel || ''}`)),
                    h(
                      'div',
                      { style: { display: 'inline-flex', alignItems: 'center', gap: '8px' } },
                      h('strong', { class: 'mono', style: { color: INK_EMERALD } }, formatMoney(safeInt(tx.amount_cents, 0))),
                      h(
                        'button',
                        {
                          type: 'button',
                          class: 'btn btn-ghost btn-icon btn-xs',
                          title: trText('Eliminar aporte', 'Delete entry'),
                          onClick: async () => {
                            await dispatchAction('treasury.delete_tx', { id: tx.id });
                            showToast(trText('Aporte eliminado.', 'Entry deleted.'), 'info', 1800);
                          },
                        },
                        financeIconSvg('trash', 12)
                      )
                    )
                  );
                })
              )
            : h('span', { class: 'sub-hint' }, trText('Aún no hay diezmos ni ofrendas entregados.', 'No delivered tithe or offering entries yet.'))
        )
      );
      mountTreasurySubView(heroStrip, churchSection);
      return;
    }

    // =========================================================================
    // SECCIÓN 1: PANEL FINANCIERO (subTab: 'wallet')
    // =========================================================================
    const curYmWallet = todayIsoDate().slice(0, 7);
    const oblScopedActive = (Array.isArray(tr.obligations) ? tr.obligations : []).filter(
      (o) => isObligationActiveForYm(o, curYmWallet) && (_selectedAccountFilter === 'all' || o.account_id === _selectedAccountFilter)
    );
    const nowRef = new Date();
    const oblPendingList = oblScopedActive.filter((o) => !resolveObligationDueState(o, nowRef).isPaid);
    const panelNwSummary = computeNetWorthSummary({
      tr,
      liquidCents: scopedLiquidityCents,
      portfolioCents: scopedPortfolioCents,
      obligations: oblScopedActive,
      installments: scopedInstallments,
      resolveDueState: (o) => resolveObligationDueState(o),
    });
    const oblPendingCents = oblPendingList.reduce((s, o) => s + Math.max(0, safeInt(o.amount_cents, 0)), 0);
    const walletSavingsRate =
      scopedMonthIncome > 0 ? Math.round(((scopedMonthIncome - scopedMonthExpense) / scopedMonthIncome) * 100) : 0;

    let _cachedExplain = null;
    const getWalletExplainStrip = () => {
      if (!_cachedExplain) {
        _cachedExplain = renderFinanceExplainStrip(
          trText('Claves del Panel Financiero', 'Financial Hub Highlights'),
          trText('Tocá cada tarjeta para entender la salud de tu flujo, reservas y boletas pendientes.', 'Click any card to inspect your cash flow, reserves, and pending bills.'),
          [
            {
              icon: 'activity',
              tone: scopedMonthNet >= 0 ? 'is-positive' : 'is-danger',
              title: `${trText('Flujo neto', 'Net cash flow')} (${anchorYm})`,
              kpi: `${scopedMonthNet >= 0 ? '+' : ''}${formatMoney(scopedMonthNet)}`,
              pct: scopedMonthIncome > 0 ? Math.max(8, Math.min(100, Math.abs(walletSavingsRate) + 15)) : 20,
              meta: `${trText('Entró', 'In')} ${formatMoney(scopedMonthIncome)} · ${trText('Salió', 'Out')} ${formatMoney(scopedMonthExpense)}`,
              explain: trText('Diferencia entre ingresos reales y egresos registrados en el mes.', 'Difference between actual income and expenses logged this month.'),
              explanation:
                scopedMonthNet >= 0
                  ? trText(
                      `Generaste un excedente de ${formatMoney(scopedMonthNet)} (${walletSavingsRate}% de tasa de ahorro sobre tus ingresos del período).`,
                      `You generated a surplus of ${formatMoney(scopedMonthNet)} (${walletSavingsRate}% savings rate on period income).`
                    )
                  : trText(
                      `Tus egresos superaron los ingresos del período por ${formatMoney(Math.abs(scopedMonthNet))}.`,
                      `Your expenses exceeded period income by ${formatMoney(Math.abs(scopedMonthNet))}.`
                    ),
              formula: trText('Fórmula: Ingresos del mes − Gastos del mes (excluye transferencias internas)', 'Formula: Monthly income − Monthly expenses (excludes internal transfers)'),
              items: [
                { label: trText('Ingresos del período', 'Period income'), amountCents: scopedMonthIncome, color: '#34D399', pct: totalFlowMonth > 0 ? Math.round((scopedMonthIncome / totalFlowMonth) * 100) : 0 },
                { label: trText('Egresos del período', 'Period expenses'), amountCents: scopedMonthExpense, color: '#F87171', pct: totalFlowMonth > 0 ? Math.round((scopedMonthExpense / totalFlowMonth) * 100) : 0 },
              ],
            },
            {
              icon: 'receipt',
              tone: oblPendingList.length > 0 ? 'is-warning' : 'is-positive',
              title: trText('Servicios e impuestos pendientes', 'Pending bills & taxes'),
              kpi: formatMoney(oblPendingCents),
              pct: oblScopedActive.length > 0 ? Math.max(8, Math.round((oblPendingList.length / oblScopedActive.length) * 100)) : 0,
              meta:
                oblPendingList.length > 0
                  ? trText(
                      `${oblPendingList.length} boleta(s) pendientes · + fijos/cuotas ${formatMoney(fixedExpenseMonthly + pendingInstallmentsMonthly)}`,
                      `${oblPendingList.length} pending bill(s) · + fixed/installments ${formatMoney(fixedExpenseMonthly + pendingInstallmentsMonthly)}`
                    )
                  : trText('Sin boletas pendientes en Impuestos y Servicios', 'No pending bills in Taxes & Bills'),
              explain: trText('Dinero que conviene reservar antes de gastar de forma discrecional.', 'Cash to set aside before discretionary spending.'),
              explanation: trText(
                `Tenés ${oblPendingList.length} boleta(s) de servicios o impuestos aún pendientes por ${formatMoney(oblPendingCents)}.`,
                `You have ${oblPendingList.length} utility or tax bill(s) pending totaling ${formatMoney(oblPendingCents)}.`
              ),
              formula: trText('Saldo disponible real sugerido = Liquidez actual − Boletas pendientes', 'Suggested true free cash = Current liquidity − Pending bills'),
              items: oblPendingList.map((o, i) => ({
                label: o.name,
                amountCents: Math.max(0, safeInt(o.amount_cents, 0)),
                color: ['#FBBF24', '#38BDF8', '#A78BFA', '#FB7185'][i % 4],
                pct: oblPendingCents > 0 ? Math.round((Math.max(0, safeInt(o.amount_cents, 0)) / oblPendingCents) * 100) : 0,
              })),
            },
            {
              icon: 'bank',
              tone: panelNwSummary.netWorthCents >= 0 ? 'is-info' : 'is-danger',
              title: trText('Patrimonio Neto Real', 'Real Net Worth'),
              kpi: formatMoney(panelNwSummary.netWorthCents),
              pct: panelNwSummary.assetsCents > 0 ? Math.max(10, Math.min(100, Math.round((Math.max(0, panelNwSummary.netWorthCents) / Math.max(1, panelNwSummary.assetsCents)) * 100))) : 20,
              meta: `${trText('Activos', 'Assets')} ${formatMoney(panelNwSummary.assetsCents)} − ${trText('Pasivos', 'Debts')} ${formatMoney(panelNwSummary.liabilitiesCents)}`,
              explain: trText('Activos (billeteras + inversiones) menos Pasivos financieros reales (préstamos, cuotas pendientes y deudas).', 'Assets (wallets + investments) minus financial liabilities (loans, unpaid installments, and IOUs).'),
              explanation: trText(
                `Tu patrimonio neto asciende a ${formatMoney(panelNwSummary.netWorthCents)} (${formatMoney(panelNwSummary.assetsCents)} en activos menos ${formatMoney(panelNwSummary.liabilitiesCents)} en deudas${panelNwSummary.pendingBillsCents > 0 ? `, más ${formatMoney(panelNwSummary.pendingBillsCents)} en boletas pendientes` : ''}).`,
                `Your net worth is ${formatMoney(panelNwSummary.netWorthCents)} (${formatMoney(panelNwSummary.assetsCents)} assets minus ${formatMoney(panelNwSummary.liabilitiesCents)} debts).`
              ),
              formula: trText('Fórmula: (Liquidez + Inversiones) − (Préstamos + Cuotas + Debo)', 'Formula: (Cash + Investments) − (Loans + Installments + IOUs)'),
              items: subAccounts
                .map((a, i) => ({
                  label: a.name,
                  amountCents: Math.max(0, safeInt(accountBalances[a.id], 0)),
                  color: a.color || ['#38BDF8', '#34D399', '#A78BFA', '#FBBF24'][i % 4],
                  pct: totalBalance > 0 ? Math.round((Math.max(0, safeInt(accountBalances[a.id], 0)) / Math.max(1, totalBalance)) * 100) : 0,
                }))
                .filter((x) => x.amountCents > 0),
            },
          ]
        );
      }
      return _cachedExplain;
    };

    const refreshWallet = () => renderTreasuryModule(container, tabParams);

    if (expLevel === 'low') {
      const essentialBlocks = organizeFoldableFinanceBlocks(
        [
          { id: 'wallet_overview', icon: 'activity', color: '#38BDF8', title: trText('Resumen de Salud Financiera', 'Financial Health Summary'), kpi: formatMoney(scopedLiquidityCents), node: getWalletExplainStrip() },
        ],
        refreshWallet
      );
      mountTreasurySubView(heroStrip, ...essentialBlocks);
      return;
    }

    const currentYm = todayIsoDate().slice(0, 7);
    const defaultFormAcc = _selectedAccountFilter !== 'all' ? _selectedAccountFilter : subAccounts[0]?.id || 'Ahorro';
    let _cachedLedger = null;
    const getLedgerCard = () => {
      if (!_cachedLedger) {
        _cachedLedger = buildLedgerSection(tr, accountScopedTx, subAccounts, container, {
          quickIncomeAction: () => openEditTxModal(null, { kind: 'income', category: defaultIncCat, account: defaultNewAcc }),
        });
      }
      return _cachedLedger;
    };
    let _cachedContacts = null;
    const getContactsSection = () => {
      if (!_cachedContacts) {
        _cachedContacts = renderFrequentContactsSection(tr, defaultNewAcc, defaultExpCat);
      }
      return _cachedContacts;
    };
    let _cachedInvestments = undefined;
    const getInvestmentsSection = () => {
      if (_cachedInvestments === undefined) {
        _cachedInvestments =
          expLevel === 'high'
            ? renderInvestmentsPortfolioSection(tr, subAccounts, allInvestments, scopedInvestments, container, tabParams)
            : null;
      }
      return _cachedInvestments;
    };
    let _cachedFixedParts = null;
    const getFixedParts = () => {
      if (!_cachedFixedParts) {
        _cachedFixedParts = renderFixedAndInstallmentsSection(
          tr,
          allTx,
          subAccounts,
          allRecurring,
          scopedRecurring,
          allInstallments,
          scopedInstallments,
          defaultFormAcc,
          currentYm,
          { asParts: true }
        );
      }
      return _cachedFixedParts;
    };

    const savingsRatePct =
      scopedMonthIncome > 0 ? Math.round(((scopedMonthIncome - scopedMonthExpense) / scopedMonthIncome) * 100) : 0;

    // ---------------------------------------------------------------------
    // SECCIÓN DEDICADA: MOVIMIENTOS (Movimientos y Cuentas | Sueldo e Ingresos)
    // ---------------------------------------------------------------------
    if (_activeFinanceTab === 'movements') {
      const movementsSubNav = buildFinance3dSubNavBar(
        [
          { id: 'ledger', icon: 'wallet', label: 'Movimientos y Cuentas', labelEn: 'Transactions & Accounts' },
          { id: 'salary', icon: 'receipt', label: 'Sueldo e Ingresos', labelEn: 'Salary & Income' },
        ],
        _activeMovementsSubView === 'salary' ? 'salary' : 'ledger',
        (nextSv) => {
          if (_activeMovementsSubView === nextSv) return;
          _activeMovementsSubView = nextSv;
          scheduleTreasuryRender(container, { ...tabParams, subTab: 'movements', movementsTab: nextSv });
        },
        {
          ariaLabel: trText('Subsecciones de Movimientos', 'Movements Subsections'),
          dataWrap: 'movements',
          dataTabAttr: 'data-movements-subtab',
        }
      );

      if (_activeMovementsSubView === 'salary') {
        const variableEnabledOp = Boolean(store.commandState?.operator?.variable_income_enabled);
        const totalFixedForWorkDays =
          fixedExpenseMonthly +
          oblScopedActive.reduce((s, o) => s + Math.max(0, safeInt(o.amount_cents, 0)), 0);
        const salaryHubNode = buildSalaryAndIncomeHub({
          tr,
          subAccounts,
          defaultAcc: defaultNewAcc,
          anchorYm,
          allTransactions: accountScopedTx,
          classifiedIncome: classifiedMonthIncome,
          totalFixedCommittedCents: totalFixedForWorkDays,
          isReligious: isReligiousOp,
          variableIncomeEnabled: variableEnabledOp,
          formatMoney,
          formatCompactAxis,
          onOpenPayslip: () => openPayslipCalculatorModal({ defaultAccountId: defaultNewAcc }),
          onOpenProfilePrefs: () => window.__aegisOpenProfileModal?.(),
          onRefresh: () => scheduleTreasuryRender(container, { ...tabParams, subTab: 'movements', movementsTab: 'salary' }),
        });
        mountTreasurySubView(heroStrip, movementsSubNav, salaryHubNode);
        return;
      }

      const sharedDebtsNode = buildSharedDebtsCard({
        tr,
        accounts: subAccounts,
        categories: getExpenseCategories(tr),
        onRefresh: () => scheduleTreasuryRender(container, { ...tabParams, subTab: 'movements', movementsTab: 'ledger' }),
      });
      const movFilterBar = h(
        'div',
        { class: 'fin-view-segmented-bar', role: 'tablist', 'aria-label': trText('Vista de Movimientos', 'Movements view'), 'data-movements-view-selector': '1' },
        ...[
          ['all', trText('Todo', 'All')],
          ['ledger', trText('Billeteras y Libro Diario', 'Wallets & Ledger')],
          ['shared', trText('Me deben / Debo', 'Owed to me / I owe')],
          ['fixed', trText('Fijos y Tarjetas', 'Fixed & Cards')],
        ].map(([fid, flbl]) =>
          h(
            'button',
            {
              type: 'button',
              class: `fin-view-seg-btn${_activeMovementsViewFilter === fid ? ' is-active' : ''}`,
              role: 'tab',
              'aria-selected': _activeMovementsViewFilter === fid ? 'true' : 'false',
              'data-movements-filter': fid,
              onClick: () => {
                if (_activeMovementsViewFilter === fid) return;
                _activeMovementsViewFilter = fid;
                scheduleTreasuryRender(container, { ...tabParams, subTab: 'movements', movementsTab: 'ledger' });
              },
            },
            flbl
          )
        )
      );

      const fixedPartsMov = getFixedParts();
      const cardsControlMoves = buildCreditCardsControlSection(tr, subAccounts, accountBalances);
      const isLowAndAll = expLevel === 'low' && _activeMovementsViewFilter === 'all';
      const movementsEntries = [
        _activeMovementsViewFilter === 'all' || _activeMovementsViewFilter === 'ledger'
          ? { id: 'wallet_wallets', icon: 'wallet', color: '#38BDF8', title: trText('Billeteras y Cuentas', 'Wallets & Accounts'), kpi: `${subAccounts.length}`, node: getBankSelector() }
          : null,
        _activeMovementsViewFilter === 'all' || _activeMovementsViewFilter === 'ledger'
          ? { id: 'wallet_ledger', icon: 'book', color: '#34D399', title: trText('Movimientos del Mes', 'Monthly Ledger'), kpi: `+${formatMoney(scopedMonthIncome)}`, node: getLedgerCard() }
          : null,
        _activeMovementsViewFilter === 'all' || _activeMovementsViewFilter === 'shared'
          ? { id: 'wallet_shared_debts', fullWidth: _activeMovementsViewFilter === 'shared', icon: 'coin', color: '#34D399', title: trText('Me deben / Debo y Vaquitas', 'Owed to me / I owe & Splits'), node: sharedDebtsNode }
          : null,
        !isLowAndAll && (_activeMovementsViewFilter === 'all' || _activeMovementsViewFilter === 'fixed')
          ? { id: 'wallet_credit_cards', icon: 'credit', color: '#F472B6', title: trText('Control de Tarjetas de Crédito', 'Credit Cards Control'), node: cardsControlMoves }
          : null,
        !isLowAndAll && (_activeMovementsViewFilter === 'all' || _activeMovementsViewFilter === 'fixed')
          ? { id: 'wallet_recurring', icon: 'repeat', color: '#F59E0B', title: trText('Gastos e Ingresos Fijos', 'Fixed Expenses & Income'), kpi: formatMoney(fixedExpenseMonthly), node: fixedPartsMov.recurringCard }
          : null,
      ].filter(Boolean);
      const moveBlocks = organizeFoldableFinanceBlocks(
        movementsEntries,
        refreshWallet,
        {
          // Equilibrio simétrico 2 columnas arriba; Contactos Frecuentes ocupa ancho completo (3 columnas) abajo
          leftIds: ['wallet_wallets', 'wallet_recurring'],
          rightIds: ['wallet_ledger', 'wallet_credit_cards', 'wallet_shared_debts'],
        }
      );
      const openingStripNode =
        _activeMovementsViewFilter === 'all' || _activeMovementsViewFilter === 'ledger'
          ? buildCurrentMonthOpeningStrip({
              tr,
              subAccounts,
              anchorYm,
              formatMoney,
              privacy: Boolean(store.privacyMode),
              onOpenArchive: () => switchFinanceSubTab('archive', container, tabParams),
            })
          : null;
      mountTreasurySubView(heroStrip, movementsSubNav, movFilterBar, openingStripNode, ...moveBlocks);
      return;
    }

    // ---------------------------------------------------------------------
    // SUB-BARRA 3D EN PANEL FINANCIERO: Panel Financiero | BI Personal
    // ---------------------------------------------------------------------
    const walletSubNav = buildFinance3dSubNavBar(
      [
        { id: 'panel', icon: 'bank', label: 'Panel Financiero', labelEn: 'Finance Dashboard' },
        { id: 'bi', icon: 'bar-chart', label: 'BI Personal', labelEn: 'Personal BI' },
      ],
      _activeWalletSubView,
      (nextSv) => {
        if (_activeWalletSubView === nextSv) return;
        _activeWalletSubView = nextSv;
        scheduleTreasuryRender(container, { ...tabParams, subTab: 'wallet', walletTab: nextSv });
      },
      {
        ariaLabel: trText('Subsecciones del Panel Financiero', 'Finance Dashboard Subsections'),
        dataWrap: 'wallet',
        dataTabAttr: 'data-wallet-subtab',
      }
    );

    if (_activeWalletSubView === 'bi') {
      mountTreasurySubView(
        heroStrip,
        walletSubNav,
        renderBiPersonalView(
          tr,
          accountScopedTx,
          subAccounts,
          accountBalances,
          scopedLiquidityCents,
          scopedInvestments,
          scopedRecurring,
          scopedInstallments,
          () => scheduleTreasuryRender(container, { ...tabParams, subTab: 'wallet', walletTab: 'bi' })
        )
      );
      return;
    }

    // ---------------------------------------------------------------------
    // MODO BENTO EN PANEL FINANCIERO: Apex vNext Orgánico (Paridad 100% con totales)
    // ---------------------------------------------------------------------
    if (layoutMode === 'bento') {
      const vnextDashboardNode = buildFinanceVNextOverview({
        tr,
        subAccounts,
        accountBalances,
        accountScopedTx,
        scopedLiquidityCents,
        scopedMonthIncome,
        scopedMonthExpense,
        scopedMonthNet,
        scopedPortfolioCents,
        fixedExpenseMonthly,
        pendingInstallmentsMonthly,
        anchorYm,
        formatMoney,
        onNewTx: () => openEditTxModal(null, { kind: 'expense', category: defaultExpCat, account: defaultNewAcc }),
        onAddAccount: () => openAccountsManagerModal(),
        onSelectAccount: (accId) => {
          _selectedAccountFilter = accId || 'all';
          scheduleTreasuryRender(container, tabParams);
        },
        onOpenGoalsModal: () => switchFinanceSubTab('budgets', container, tabParams),
        onOpenMovementsDense: () => {
          try {
            window.localStorage.setItem('apex_capsule_dense_fin_recent_overview', '1');
          } catch {
            // ignore
          }
          switchFinanceSubTab('movements', container, { ...tabParams, movementsTab: 'ledger', dense: true });
        },
        onOpenBudgets: () => switchFinanceSubTab('budgets', container, tabParams),
        onOpenDebts: () => {
          _activeObligationsSubView = 'debts';
          switchFinanceSubTab('obligations', container, { ...tabParams, obligationsTab: 'debts' });
        },
        onOpenBills: () => {
          _activeObligationsSubView = 'bills';
          switchFinanceSubTab('obligations', container, { ...tabParams, obligationsTab: 'bills' });
        },
        onOpenStock: () => switchFinanceSubTab('stock', container, { ...tabParams, subTab: 'stock' }),
        onRefresh: () => scheduleTreasuryRender(container, { ...tabParams, subTab: 'wallet', walletTab: 'panel' }),
      });
      mountTreasurySubView(heroStrip, walletSubNav, vnextDashboardNode);
      return;
    }

    // ---------------------------------------------------------------------
    // MODO INTERCAMBIABLE B (Ejecutivo clásico): jerarquía visual limpia, 2 gráficos simétricos y tabla abajo
    // ---------------------------------------------------------------------
    if (layoutMode === 'executive') {
      const ctExec = getActiveChartTheme();
      const execMonths = [];
      const nowExec = new Date();
      for (let off = -5; off <= 0; off += 1) {
        const d = new Date(nowExec.getFullYear(), nowExec.getMonth() + off, 1);
        execMonths.push({
          ym: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`,
          inc: 0,
          exp: 0,
        });
      }
      const execMap = new Map(execMonths.map((m) => [m.ym, m]));
      for (const tx of accountScopedTx) {
        if (tx.deleted_at || tx.kind === 'transfer') continue;
        const m = execMap.get(String(tx.date || '').slice(0, 7));
        if (!m) continue;
        if (tx.kind === 'income') m.inc += safeInt(tx.amount_cents, 0);
        else if (tx.kind === 'expense') m.exp += safeInt(tx.amount_cents, 0);
      }
      const incSpark = execMonths.map((m) => m.inc);
      const expSpark = execMonths.map((m) => m.exp);
      const netSpark = execMonths.map((m) => m.inc - m.exp);
      let runBal = scopedOpeningCents;
      const balSpark = execMonths.map((m) => {
        runBal += m.inc - m.exp;
        return runBal;
      });
      const prevM = execMonths[execMonths.length - 2] || { inc: 0, exp: 0 };
      const incDelta = prevM.inc > 0 ? Math.round(((scopedMonthIncome - prevM.inc) / prevM.inc) * 100) : null;
      const expDelta = prevM.exp > 0 ? Math.round(((scopedMonthExpense - prevM.exp) / prevM.exp) * 100) : null;

      const execSummaryCards = [
        {
          icon: 'wallet',
          label: trText('Saldo Disponible', 'Available Cash'),
          val: formatMoney(scopedLiquidityCents),
          sub: trText(`${subAccounts.length} billeteras activas`, `${subAccounts.length} active wallets`),
          color: scopedLiquidityCents >= 0 ? 'var(--text-primary)' : ctExec.expense,
          spark: balSpark,
          sparkColor: ctExec.primary,
          delta: scopedMonthIncome > 0 ? `${savingsRatePct >= 0 ? '+' : ''}${savingsRatePct}%` : null,
          deltaTone: savingsRatePct >= 0 ? 'is-pos' : 'is-neg',
          help: {
            title: trText('Saldo Disponible', 'Available Cash'),
            icon: 'wallet',
            summary: trText('Es el total de plata que tienes hoy para usar en tus cuentas.', 'Total cash currently available across your accounts.'),
            note: trText('Ej: si tienes $80.000 en Banco y $20.000 en Efectivo, aquí ves $100.000.', 'Ex: $800 in Bank + $200 in Cash shows $1,000 here.'),
          },
        },
        {
          icon: 'trending',
          label: `${trText('Ingresos', 'Income')} (${anchorYm})`,
          val: formatMoney(scopedMonthIncome),
          sub: trText('Entradas reales del mes', 'Monthly cash inflow'),
          color: ctExec.income,
          spark: incSpark,
          sparkColor: ctExec.income,
          delta: incDelta !== null ? `${incDelta >= 0 ? '+' : ''}${incDelta}%` : null,
          deltaTone: incDelta !== null && incDelta >= 0 ? 'is-pos' : 'is-neg',
          help: {
            title: trText('Ingresos del Mes', 'Monthly Income'),
            icon: 'trending',
            summary: trText('Todo el dinero que entró por sueldo, ventas o cobros este mes.', 'All money received from salary, sales, or payments this month.'),
            note: trText('Las transferencias entre tus propias cuentas no inflan este número.', 'Transfers between your own wallets never inflate this number.'),
          },
        },
        {
          icon: 'receipt',
          label: `${trText('Gastos', 'Expenses')} (${anchorYm})`,
          val: formatMoney(scopedMonthExpense),
          sub: oblPendingList.length > 0 ? trText(`+${oblPendingList.length} boletas por vencer`, `+${oblPendingList.length} pending bills`) : trText('Salidas reales del mes', 'Monthly cash outflow'),
          color: ctExec.expense,
          spark: expSpark,
          sparkColor: ctExec.expense,
          delta: expDelta !== null ? `${expDelta >= 0 ? '+' : ''}${expDelta}%` : null,
          deltaTone: expDelta !== null && expDelta <= 0 ? 'is-pos' : 'is-neg',
          help: {
            title: trText('Gastos del Mes', 'Monthly Expenses'),
            icon: 'receipt',
            summary: trText('Suma de compras, pagos y boletas ya abonadas este mes.', 'Total purchases, services, and paid bills logged this month.'),
            note: trText('Ej: supermercado + alquiler + servicios marcados como pagados.', 'Ex: groceries + rent + bills marked paid.'),
          },
        },
        {
          icon: 'piggy',
          label: `${trText('Balance del Mes', 'Monthly Net')} (${anchorYm})`,
          val: formatMoney(scopedMonthNet),
          sub: scopedMonthIncome > 0 ? trText(`Tasa de ahorro: ${savingsRatePct}%`, `Savings rate: ${savingsRatePct}%`) : trText('Diferencia entradas vs salidas', 'Inflow minus outflow'),
          color: scopedMonthNet >= 0 ? ctExec.income : ctExec.expense,
          spark: netSpark,
          sparkColor: scopedMonthNet >= 0 ? ctExec.income : ctExec.expense,
          delta: scopedMonthIncome > 0 ? `${savingsRatePct}%` : null,
          deltaTone: scopedMonthNet >= 0 ? 'is-pos' : 'is-neg',
          help: {
            title: trText('Balance del Mes', 'Monthly Net Balance'),
            icon: 'piggy',
            summary: trText('Muestra cuánto te quedó a favor luego de restar tus gastos de tus ingresos del mes.', 'Shows how much remains after subtracting monthly expenses from income.'),
            note: trText('Ej: ingresos $1.000 menos gastos $750 = +$250 netos.', 'Ex: income $1,000 minus expenses $750 = +$250 net.'),
          },
        },
      ];
      if (expLevel === 'high') {
        execSummaryCards.push(
          {
            icon: 'calendar',
            label: trText('Fijos + Cuotas / mes', 'Fixed + Inst. / mo'),
            val: formatMoney(fixedExpenseMonthly + pendingInstallmentsMonthly),
            sub: trText(`${oblPendingList.length} boletas pendientes`, `${oblPendingList.length} pending bills`),
            color: ctExec.warning,
            spark: expSpark.map((v) => Math.max(fixedExpenseMonthly, v * 0.45)),
            sparkColor: ctExec.warning,
            delta: scopedMonthIncome > 0 ? `${Math.round(((fixedExpenseMonthly + pendingInstallmentsMonthly) / Math.max(1, scopedMonthIncome)) * 100)}%` : null,
            deltaTone: 'is-warn',
            help: {
              title: trText('Compromisos del Mes', 'Monthly Commitments'),
              icon: 'calendar',
              summary: trText('Total que ya sabes que sale todos los meses entre alquileres, servicios fijos y cuotas.', 'Fixed monthly outflows already committed for rent, bills, and installments.'),
              note: trText('Reservar este monto al cobrar evita quedarte corto a fin de mes.', 'Setting this aside on payday keeps end-of-month surprises away.'),
            },
          },
          {
            icon: 'bank',
            label: trText('Patrimonio Neto Real', 'Real Net Worth'),
            val: formatMoney(panelNwSummary.netWorthCents),
            sub: `${trText('Activos', 'Assets')} ${formatMoney(panelNwSummary.assetsCents)} · ${trText('Deudas', 'Debts')} −${formatMoney(panelNwSummary.liabilitiesCents)}`,
            color: ctExec.secondary,
            spark: balSpark.map((v) => v + scopedPortfolioCents - panelNwSummary.liabilitiesCents),
            sparkColor: ctExec.secondary,
            delta: panelNwSummary.liabilitiesCents > 0 ? `−${Math.round((panelNwSummary.liabilitiesCents / Math.max(1, panelNwSummary.assetsCents)) * 100)}% deuda` : (scopedPortfolioCents > 0 ? `+${Math.round((scopedPortfolioCents / Math.max(1, Math.abs(scopedLiquidityCents) + scopedPortfolioCents)) * 100)}% inv` : null),
            deltaTone: panelNwSummary.liabilitiesCents > 0 ? 'is-neg' : 'is-pos',
            help: {
              title: trText('Patrimonio Neto (Activos − Pasivos)', 'Net Worth (Assets − Debts)'),
              icon: 'bank',
              summary: trText('Resta tus deudas pendientes (préstamos, cuotas e IOU) de tus activos totales (liquidez + inversiones).', 'Subtracts unpaid debts (loans, installments, IOUs) from total assets (cash + investments).'),
              note: `${formatMoney(panelNwSummary.assetsCents)} − ${formatMoney(panelNwSummary.liabilitiesCents)} = ${formatMoney(panelNwSummary.netWorthCents)}`,
            },
          }
        );
      }

      const jslpsStatusStrip = h(
        'div',
        { class: 'fin-jslps-status-strip' },
        h('span', { class: 'fin-jslps-pill is-info' }, financeIconSvg('wallet', 12), `${subAccounts.length} ${trText('billeteras activas', 'active wallets')}`),
        h(
          'span',
          { class: `fin-jslps-pill ${oblPendingList.length > 0 ? 'is-warn' : 'is-pos'}` },
          financeIconSvg('receipt', 12),
          oblPendingList.length > 0 ? `${oblPendingList.length} ${trText('boletas pendientes', 'pending bills')}` : trText('Boletas al día', 'Bills up to date')
        ),
        h(
          'span',
          { class: `fin-jslps-pill ${savingsRatePct >= 15 ? 'is-pos' : 'is-warn'}` },
          financeIconSvg('trending', 12),
          `${trText('Ahorro:', 'Savings:')} ${scopedMonthIncome > 0 ? `${savingsRatePct}%` : '—'}`
        ),
        h('span', { class: 'fin-jslps-pill is-neutral' }, financeIconSvg('sliders', 12), `${trText('Nivel:', 'Tier:')} ${expLevel === 'high' ? trText('Avanzado', 'Advanced') : trText('Medio', 'Balanced')}`)
      );

      const execSummaryRow = h(
        'div',
        { class: 'fin-jslps-top-wrap' },
        jslpsStatusStrip,
        h(
          'section',
          { class: 'fin-exec-summary-grid fin-jslps-kpi-grid', 'data-fin-exec-summary': '1', 'data-fin-exp-scope': expLevel },
          ...execSummaryCards.map((card) =>
            h(
              'article',
              { class: 'fin-exec-kpi-card fin-jslps-kpi-card', 'data-chart-theme-style': ctExec.style },
              h(
                'div',
                { class: 'fin-jslps-kpi-top' },
                h(
                  'div',
                  { class: 'fin-jslps-kpi-ident' },
                  h('span', { class: 'fin-jslps-kpi-ico', style: { background: `${card.sparkColor}22`, color: card.sparkColor, border: `1px solid ${card.sparkColor}44` } }, financeIconSvg(card.icon, 13)),
                  h('span', { class: 'fin-exec-kpi-label' }, card.label)
                ),
                h(
                  'div',
                  { class: 'fin-jslps-kpi-badges' },
                  card.delta ? h('span', { class: `fin-jslps-delta-pill ${card.deltaTone || ''}` }, card.delta) : null,
                  buildHelpQBtn(card.help)
                )
              ),
              h(
                'div',
                { class: 'fin-jslps-kpi-body' },
                h(
                  'div',
                  { class: 'fin-jslps-kpi-nums' },
                  h('strong', { class: 'fin-exec-kpi-value mono', style: { color: card.color } }, card.val),
                  h('span', { class: 'fin-exec-kpi-sub' }, card.sub)
                ),
                buildKpiSparklineSvg(card.spark, card.sparkColor)
              )
            )
          )
        )
      );

      const execThreeCharts = h(
        'section',
        { class: 'fin-exec-charts-2col fin-jslps-analytics-3col is-sym-2x2', 'data-fin-exec-charts': '1' },
        buildDailyFlowChart(accountScopedTx, container, tabParams, { humanTitle: true }),
        buildInteractiveDonutCard(
          accountScopedTx,
          _txCategoryFilter,
          (nextCat) => {
            _txCategoryFilter = nextCat;
            renderTreasuryModule(container, tabParams);
          },
          container,
          tabParams,
          { humanTitle: true }
        ),
        buildAccountsComparisonCard(subAccounts, accountBalances, formatMoney, ctExec),
        buildCompositionChart(subAccounts, accountBalances, scopedInvestments, _selectedAccountFilter)
      );

      const execBiChartsLink =
        expLevel === 'high'
          ? h(
              'div',
              { class: 'fin-exec-bi-cta-bar' },
              h(
                'span',
                { class: 'sub-hint' },
                trText(
                  '¿Querés ver los 10 gráficos completos (Burn Rate, Pareto, Tendencia 6 meses y Evolución Patrimonial)?',
                  'Want to explore all 10 full charts (Burn Rate, Pareto, 6M Trend & Net Worth)?'
                )
              ),
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-soft btn-sm',
                  'data-fin-exec-open-bi-charts': '1',
                  onClick: () => {
                    _biActiveSection = 'charts';
                    switchFinanceSubTab('bi', container, tabParams);
                  },
                },
                financeIconSvg('bar-chart', 13),
                trText('Ver gráficos en BI', 'Open BI Charts')
              )
            )
          : null;

      const execEntries = [
        {
          id: 'wallet_kpis',
          icon: 'activity',
          color: ctExec.primary,
          title: trText('1. Indicadores Clave del Mes', '1. Monthly Key Indicators'),
          kpi: formatMoney(scopedLiquidityCents),
          node: execSummaryRow,
        },
        {
          id: 'wallet_charts',
          isChart: true,
          icon: 'bar-chart-2',
          color: ctExec.secondary,
          title: trText('2. Análisis de Flujo, Cuentas y Gastos', '2. Flow, Accounts & Spend Analysis'),
          node: h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
            execThreeCharts,
            getFixedParts().chartsNode,
            execBiChartsLink
          ),
        },
      ];

      const execFoldableBlocks = organizeFoldableFinanceBlocks(execEntries, refreshWallet);
      mountTreasurySubView(heroStrip, ...execFoldableBlocks);
      return;
    }

    // ---------------------------------------------------------------------
    // MODO INTERCAMBIABLE C (Terminal Analítica / Dashboard Total): grilla modular densa
    // ---------------------------------------------------------------------
    const marketStrip = buildLiveMarketTickerStrip(container, tabParams);
    const highKpiStrip = h(
      'div',
      { class: 'fin-kpi-strip', 'data-fin-exp-scope': expLevel },
      expLevel === 'high'
        ? h(
            'div',
            { class: 'fin-kpi-card fin-card-elevated-kpi' },
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', width: '100%' } },
              h('span', { class: 'fin-exec-kpi-label' }, `${trText('Portafolio', 'Portfolio')} (${scopedInvestments.length})`),
              buildHelpQBtn({
                title: trText('Portafolio de Inversiones', 'Investment Portfolio'),
                icon: 'trending',
                summary: trText('Suma el valor actualizado de todas tus inversiones activas (como Plazo fijo, CEDEARs o FCI) separado de tu liquidez diaria.', 'Combined current value of your active investments (term deposits, CEDEARs, yield funds) separate from daily cash.'),
                note: trText('Muestra cuánto capital tienes invertido rindiendo hoy según la última valuación.', 'Reflects total invested capital working for you at current valuation.'),
              })
            ),
            h('strong', { class: 'fin-exec-kpi-value mono', style: { color: INK_CYAN } }, formatMoney(scopedPortfolioCents))
          )
        : null,
      h(
        'div',
        { class: 'fin-kpi-card fin-card-elevated-kpi' },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', width: '100%' } },
          h('span', { class: 'fin-exec-kpi-label' }, expLevel === 'high' ? trText('Patrimonio Neto Real', 'Real Net Worth') : trText('Saldo Disponible', 'Available Cash')),
          buildHelpQBtn({
            title: expLevel === 'high' ? trText('Patrimonio Neto (Activos − Pasivos)', 'Real Net Worth (Assets − Debts)') : trText('Saldo Disponible', 'Available Cash'),
            icon: 'bank',
            summary: expLevel === 'high'
              ? trText('Suma tu liquidez + inversiones y descuenta tus deudas pendientes (préstamos y cuotas).', 'Combines cash + investments and subtracts active loans/installment debts.')
              : trText('Suma disponible en todas tus billeteras activas hoy.', 'Total liquid balance across active wallets today.'),
            note: expLevel === 'high'
              ? `${formatMoney(panelNwSummary.assetsCents)} − ${formatMoney(panelNwSummary.liabilitiesCents)} = ${formatMoney(panelNwSummary.netWorthCents)}`
              : `${trText('Liquidez actual:', 'Current cash:')} ${formatMoney(scopedLiquidityCents)}`,
          })
        ),
        h('strong', { class: 'fin-exec-kpi-value mono', style: { color: expLevel === 'high' && panelNwSummary.netWorthCents < 0 ? INK_ROSE : INK_EMERALD } }, formatMoney(expLevel === 'high' ? panelNwSummary.netWorthCents : scopedLiquidityCents))
      ),
      h(
        'div',
        { class: 'fin-kpi-card fin-card-elevated-kpi' },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', width: '100%' } },
          h('span', { class: 'fin-exec-kpi-label' }, trText('Fijos + Cuotas / mes', 'Fixed + Installments / mo')),
          buildHelpQBtn({
            title: trText('Compromisos del Mes', 'Monthly Commitments'),
            icon: 'calendar',
            summary: trText('Total que ya sabes que sale todos los meses entre alquileres, servicios fijos y cuotas.', 'Fixed monthly outflows already committed for rent, bills, and installments.'),
            note: trText('Reservar este monto al cobrar evita quedarte corto a fin de mes.', 'Setting this aside on payday keeps end-of-month surprises away.'),
          })
        ),
        h('strong', { class: 'fin-exec-kpi-value mono', style: { color: INK_AMBER } }, formatMoney(fixedExpenseMonthly + pendingInstallmentsMonthly))
      ),
      h(
        'div',
        { class: 'fin-kpi-card fin-card-elevated-kpi' },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', width: '100%' } },
          h('span', { class: 'fin-exec-kpi-label' }, `${trText('Tasa de ahorro', 'Savings rate')} (${anchorYm})`),
          buildHelpQBtn({
            title: trText('Tasa de Ahorro', 'Savings Rate'),
            icon: 'piggy',
            summary: trText('Mide qué porcentaje de tus ingresos mensuales conservas sin gastar al cierre del período.', 'Shows the percentage of monthly income you retain unspent at period close.'),
            note: trText('Un margen positivo indica capacidad real para crear reserva o invertir cada mes.', 'A positive margin reflects real capacity to build reserves or invest each month.'),
          })
        ),
        h(
          'strong',
          { class: 'fin-exec-kpi-value mono', style: { color: savingsRatePct >= 0 ? INK_EMERALD : INK_DANGER } },
          scopedMonthIncome > 0 ? `${savingsRatePct}%` : '—'
        )
      )
    );

    const terminalCharts = h(
      'div',
      { class: 'fin-charts-2x2 fin-terminal-charts', 'data-fin-terminal-charts': '1' },
      buildDailyFlowChart(accountScopedTx, container, tabParams),
      expLevel === 'high' ? buildCompositionChart(subAccounts, accountBalances, scopedInvestments, _selectedAccountFilter) : null,
      buildInteractiveDonutCard(
        accountScopedTx,
        _txCategoryFilter,
        (nextCat) => {
          _txCategoryFilter = nextCat;
          renderTreasuryModule(container, tabParams);
        },
        container,
        tabParams
      ),
      expLevel === 'high'
        ? buildPatrimonyEvolutionChart(
            accountScopedTx,
            scopedOpeningCents,
            scopedInvestments,
            _selectedAccountFilter,
            subAccounts,
            tr
          )
        : null,
      buildMonthlyNetSavingsChart(accountScopedTx),
      buildQuickSavingsProjectionCard(tr, scopedMonthIncome, scopedMonthExpense, scopedLiquidityCents)
    );

    const budgetPaceOverviewCard = buildBudgetTrafficLightCard(
      accountScopedTx,
      safeInt(tr.monthly_budget_cents, 0),
      tr.category_budgets || {}
    );

    const terminalEntries = [
      {
        id: 'wallet_kpis',
        slot: 'top',
        icon: 'activity',
        color: '#38BDF8',
        title: trText('1. Indicadores Clave y Panorama', '1. Key Indicators & Highlights'),
        kpi: formatMoney(expLevel === 'high' ? scopedLiquidityCents + scopedPortfolioCents : scopedLiquidityCents),
        node: expLevel === 'high' ? h('div', { class: 'fin-terminal-top-stack' }, highKpiStrip, getWalletExplainStrip()) : highKpiStrip,
      },
      {
        id: 'wallet_market',
        icon: 'dollar',
        color: '#34D399',
        title: trText('2. Mercado & Cotizaciones', '2. Market & FX'),
        node: marketStrip,
      },
      {
        id: 'wallet_budget_pace',
        icon: 'sliders',
        color: '#FBBF24',
        title: trText('3. Semáforo de Presupuesto', '3. Budget Pace Overview'),
        node: budgetPaceOverviewCard,
      },
      {
        id: 'wallet_charts',
        fullWidth: true,
        isChart: true,
        icon: 'bar-chart-2',
        color: '#38BDF8',
        title: trText('4. Gráficos de Flujo y Evolución', '4. Flow & Evolution Charts'),
        node: terminalCharts,
      },
      {
        id: 'wallet_projected_load',
        fullWidth: true,
        isChart: true,
        icon: 'calendar',
        color: '#A78BFA',
        title: trText('5. Carga Proyectada (6 Meses) & Distribución', '5. Projected Load (6 Months) & Mix'),
        node: getFixedParts().chartsNode,
      },
    ];

    const terminalBlocks = organizeFoldableFinanceBlocks(terminalEntries, refreshWallet);
    mountTreasurySubView(heroStrip, ...terminalBlocks);
    return;
  });
  } finally {
    endTreasuryRenderCache();
    _softRefreshActive = false;
    if (!_kineticsQueued) {
      _kineticsQueued = true;
      queueMicrotask(() => {
        _kineticsQueued = false;
        if (!container || !container.isConnected) return;
        animateCountUpTree(container);
        attachLiveTelemetryEffects(container);
        attachInteractive3dTilt(container);
      });
    }
  }
}
