/**
 * APEX vNext — Motor Unificado de Tutoriales Interactivos sobre `Driver.js` (100% Offline).
 * - Usa `ui/vendor/driver/driver.js.iife.js` + `driver.css` estilizado con tokens del tema activo (sin blur).
 * - Navegación completa por teclado (`allowKeyboardControl: true`: `ArrowRight`, `ArrowLeft`, `Esc`) + `Paso X de N` + pista `← → Navegar · Esc Salir`.
 * - Transiciones async deterministas (`prepareAndWaitTarget`): cambia de pestaña/sub-vista si hace falta y espera con `MutationObserver` + doble `requestAnimationFrame` a que el objetivo tenga `width > 0 && height > 0` antes de mover el spotlight.
 * - Guiones profundos sin recorte artificial en Hub, Finanzas (incl. BI Personal), Desarrollo, Entretenimiento (incl. Juegos de mesa y Ruleta), Wiki, Strata y Ajustes.
 */

import { h } from '../dom.js';
import { callDispatch } from '../bridge-client.js';
import { applyUiPrefs, getAppLanguage, getUiPrefs, isModuleEnabled, store } from '../state.js';
import Motion from '../core/motion.js';

const tr = (es, en) => (getAppLanguage() === 'en' ? en : es);

let _activeTourCleanup = null;

function getTourProgress() {
  const tp = getUiPrefs().tour_progress;
  const base = tp && typeof tp === 'object' ? tp : {};
  return {
    core_done: Boolean(base.core_done),
    core_step: Number.isInteger(base.core_step) ? base.core_step : 0,
    modules_done: { ...(base.modules_done || {}) },
  };
}

async function saveTourProgress(patch = {}) {
  const curPrefs = getUiPrefs();
  const prev = getTourProgress();
  const nextProgress = {
    ...prev,
    ...patch,
    modules_done: {
      ...(prev.modules_done || {}),
      ...(patch.modules_done || {}),
    },
  };
  const completedNow = Boolean(patch.core_done || patch.tour_completed);
  const nextPrefs = {
    ...curPrefs,
    tour_progress: nextProgress,
    tour_completed: completedNow ? true : Boolean(curPrefs.tour_completed),
    tutorial_completed: completedNow ? true : Boolean(curPrefs.tutorial_completed),
  };
  if (store.config) store.config.ui_prefs = nextPrefs;
  if (typeof window === 'undefined' || !window.__apexTourActive) {
    applyUiPrefs(nextPrefs);
  }
  try {
    await callDispatch('settings.update', { ui_prefs: nextPrefs }, { recordUndo: false });
  } catch {
    // non-fatal offline fallback
  }
}

function isElementVisible(el) {
  if (!el || !el.isConnected) return false;
  const cs = window.getComputedStyle(el);
  if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false;
  const r = el.getBoundingClientRect();
  return r.width >= 6 && r.height >= 6;
}

function isTooBigFullViewport(el) {
  if (!el || typeof el.getBoundingClientRect !== 'function') return false;
  const r = el.getBoundingClientRect();
  const vw = window.innerWidth || 1280;
  const vh = window.innerHeight || 720;
  return r.width >= vw * 0.94 && r.height >= vh * 0.84;
}

function queryFirstVisible(selectorList, { allowFullViewport = false } = {}) {
  const list = Array.isArray(selectorList) ? selectorList : [selectorList];
  let fallbackBig = null;
  for (const sel of list) {
    if (!sel) continue;
    try {
      const nodes = document.querySelectorAll(sel);
      for (const el of nodes) {
        if (!isElementVisible(el)) continue;
        if (!allowFullViewport && isTooBigFullViewport(el)) {
          if (!fallbackBig) fallbackBig = el;
          continue;
        }
        return el;
      }
    } catch {
      /* ignore invalid selector */
    }
  }
  return allowFullViewport ? fallbackBig : null;
}

function nextDoubleRaf() {
  return new Promise((resolve) => {
    window.requestAnimationFrame(() => window.requestAnimationFrame(resolve));
  });
}

function sleepMs(ms) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

/**
 * Espera de forma determinista (MutationObserver + doble rAF + verificación de tamaño real)
 * a que el objetivo del paso esté montado y visible en pantalla.
 */
export function waitForTourTarget(selectorList, timeoutMs = 1500, opts = {}) {
  const list = Array.isArray(selectorList) ? selectorList.filter(Boolean) : selectorList ? [selectorList] : [];
  if (!list.length) return Promise.resolve(null);
  const allowFullViewport = Boolean(opts.allowFullViewport);

  return new Promise((resolve) => {
    let settled = false;
    let observer = null;
    let pollTimer = null;
    let timeoutId = null;

    const finish = (el) => {
      if (settled) return;
      settled = true;
      if (observer) {
        try {
          observer.disconnect();
        } catch {}
      }
      if (pollTimer) window.clearInterval(pollTimer);
      if (timeoutId) window.clearTimeout(timeoutId);
      resolve(el || null);
    };

    const tryResolveNow = async () => {
      const cand = queryFirstVisible(list, { allowFullViewport });
      if (!cand) return false;
      await nextDoubleRaf();
      if (isElementVisible(cand)) {
        finish(cand);
        return true;
      }
      return false;
    };

    void tryResolveNow().then((found) => {
      if (found || settled) return;
      observer = new MutationObserver(() => {
        if (!settled) void tryResolveNow();
      });
      if (document.body) {
        observer.observe(document.body, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['class', 'style', 'hidden', 'data-active-app', 'aria-selected'],
        });
      }
      pollTimer = window.setInterval(() => {
        if (!settled) void tryResolveNow();
      }, 65);
      timeoutId = window.setTimeout(() => {
        finish(queryFirstVisible(list, { allowFullViewport }));
      }, Math.max(250, timeoutMs));
    });
  });
}

/**
 * Ejecuta `step.prepare()` si existe, espera a que el objetivo tenga dimensiones reales,
 * lo centra instantáneamente con `scrollIntoView` y espera un breve settle post-layout.
 */
export async function prepareAndWaitTarget(step) {
  if (!step) return null;
  const prepFn = typeof step.prepare === 'function' ? step.prepare : typeof step.onBeforeStep === 'function' ? step.onBeforeStep : null;
  if (prepFn) {
    try {
      await prepFn();
    } catch {
      /* ignore prepare failure */
    }
    await nextDoubleRaf();
  }
  const allowFullViewport = Boolean(step.allowFullViewport);
  const el = await waitForTourTarget(step.selectors, step.timeoutMs || 1500, { allowFullViewport });
  if (el) {
    try {
      el.scrollIntoView({ behavior: 'instant', block: 'center', inline: 'nearest' });
    } catch {
      try {
        el.scrollIntoView(false);
      } catch {}
    }
    await nextDoubleRaf();
    await sleepMs(90);
    if (isElementVisible(el)) return el;
  }
  return queryFirstVisible(step.selectors, { allowFullViewport });
}

// Helpers deterministas para transiciones entre módulos/sub-vistas (espera activa a que la pestaña esté .active)
async function waitNavTabActive(appId, viewId, maxMs = 700) {
  const sel = `[data-app-bento-nav="${appId}"] [data-view-id="${viewId}"].active, #left-sidebar [data-view-id="${viewId}"].active`;
  const started = Date.now();
  while (Date.now() - started < maxMs) {
    if (document.querySelector(sel)) {
      await nextDoubleRaf();
      return true;
    }
    await sleepMs(45);
  }
  return Boolean(document.querySelector(sel));
}

async function ensureHubSolarView() {
  const settingsVisible = Boolean(
    document.body?.dataset?.activeApp === 'settings' ||
    isElementVisible(document.querySelector('#settings-view, .settings-studio-shell, [data-settings-section]'))
  );
  const hubReady = Boolean(
    !settingsVisible &&
    document.body?.dataset?.activeApp === 'hub' &&
    isElementVisible(document.querySelector('[data-bento-hub="1"], [data-director-hub="1"]'))
  );
  if (hubReady) {
    return true;
  }
  if (typeof window !== 'undefined') {
    window.__apexTourNavigating = true;
    try {
      if (typeof window.__aegisNavigateHub === 'function') {
        window.__aegisNavigateHub();
      } else {
        const backBtn = document.querySelector('#hub-back-btn, #settings-return-btn');
        if (backBtn instanceof HTMLElement) backBtn.click();
      }
      await waitForTourTarget(
        ['[data-bento-hub="1"]', '[data-director-hub="1"]'],
        2800,
        { allowFullViewport: true }
      );
      await nextDoubleRaf();
      await sleepMs(140);
    } finally {
      window.__apexTourNavigating = false;
    }
  }
  return Boolean(
    document.body?.dataset?.activeApp === 'hub' &&
    isElementVisible(document.querySelector('[data-bento-hub="1"], [data-director-hub="1"]'))
  );
}

async function ensureFinanceSubView(viewId, subTab) {
  const alreadyOnView = Boolean(
    document.body?.dataset?.activeApp === 'finance' &&
    (document.body?.dataset?.activeView === viewId ||
      document.querySelector(`[data-app-bento-nav="finance"] [data-view-id="${viewId}"].active, #left-sidebar [data-view-id="${viewId}"].active`))
  );
  if (!alreadyOnView && typeof window.__aegisNavigateToApp === 'function') {
    window.__apexTourNavigating = true;
    try {
      window.__aegisNavigateToApp('finance', viewId);
      await waitNavTabActive('finance', viewId, 750);
      await sleepMs(160);
    } finally {
      window.__apexTourNavigating = false;
    }
  }
  if (viewId === 'stock') {
    await waitForTourTarget(['[data-fin-stock-view="1"]', '[data-stock-kpis="1"]'], 1100);
    if (subTab && ['consumable', 'collection', 'durable'].includes(subTab)) {
      const subBtn = await waitForTourTarget([`[data-stock-subtab="${subTab}"]`], 800);
      if (subBtn && !subBtn.classList.contains('active')) {
        subBtn.click();
        await sleepMs(180);
      }
    }
    await sleepMs(140);
  } else if (subTab === 'bi') {
    const biBtn = await waitForTourTarget(['[data-wallet-subtab="bi"]', '[data-overview-tab="bi"]', '[data-finance-subtab="bi"]'], 1100);
    if (biBtn && !biBtn.classList.contains('active')) {
      biBtn.click();
      await sleepMs(300);
    }
  } else if (subTab === 'panel') {
    const panBtn = await waitForTourTarget(['[data-wallet-subtab="panel"]', '[data-overview-tab="panel"]', '[data-finance-subtab="panel"]'], 700);
    if (panBtn && !panBtn.classList.contains('active')) {
      panBtn.click();
      await sleepMs(220);
    }
  }
}

async function ensureGrowthView(viewId) {
  const canonicalId = viewId === 'today' ? 'command' : viewId;
  const alreadyOnView = Boolean(
    document.body?.dataset?.activeApp === 'growth' &&
    (store.activeView === viewId ||
      store.activeView === canonicalId ||
      document.querySelector(
        `[data-app-bento-nav="growth"] [data-view-id="${canonicalId}"].active, #left-sidebar [data-view-id="${canonicalId}"].active`
      ))
  );
  if (!alreadyOnView && typeof window.__aegisNavigateToApp === 'function') {
    window.__apexTourNavigating = true;
    try {
      window.__aegisNavigateToApp('growth', canonicalId);
      await waitNavTabActive('growth', canonicalId, 750);
      await sleepMs(150);
    } finally {
      window.__apexTourNavigating = false;
    }
  }
}

async function ensureEntertainmentView(viewId) {
  const alreadyOnView = Boolean(
    document.body?.dataset?.activeApp === 'entertainment' &&
    (document.body?.dataset?.activeView === viewId ||
      document.querySelector(`[data-app-bento-nav="entertainment"] [data-view-id="${viewId}"].active, #left-sidebar [data-view-id="${viewId}"].active`))
  );
  if (!alreadyOnView && typeof window.__aegisNavigateToApp === 'function') {
    window.__apexTourNavigating = true;
    try {
      window.__aegisNavigateToApp('entertainment', viewId);
      await waitNavTabActive('entertainment', viewId, 750);
      await sleepMs(150);
    } finally {
      window.__apexTourNavigating = false;
    }
  }
}

async function ensureSettingsSection(sectionId) {
  const existingTab = document.querySelector(`[data-settings-section="${sectionId}"]`);
  if (!existingTab && typeof window.__aegisOpenSettings === 'function') {
    window.__apexTourNavigating = true;
    try {
      window.__aegisOpenSettings({ section: sectionId });
      await sleepMs(260);
    } finally {
      window.__apexTourNavigating = false;
    }
    return;
  }
  if (existingTab && !existingTab.classList.contains('active')) {
    existingTab.click();
    await sleepMs(220);
  }
}

// ============================================================================
// GUIONES PROFUNDOS COMPLETOS (SIN RECORTES ARTIFICIALES)
// ============================================================================

export function getCoreTourSteps() {
  return [
    {
      id: 'core.solar',
      allowFullViewport: true,
      moduleLabel: tr('Hub Apex · Centro de Mando', 'Apex Hub · Command Center'),
      selectors: ['[data-hub-carbon-grid="1"]', '[data-bento-hub="1"]'],
      title: tr('Tu Hub Apex unificado y siempre vivo', 'Your Unified Live Apex Hub'),
      body: tr(
        'Desde el Hub controlás tu Tiempo de uso, tu Saldo Total Actual con Cupo diario, tu Meta principal, los 5 módulos y tu tabla de Agenda y Entretenimiento en una sola pantalla limpia.',
        'From the Hub you monitor App Usage, your Current Total Balance & daily allowance, your main Goal, all 5 modules, and your Schedule & Entertainment table on one clean screen.'
      ),
      prepare: () => ensureHubSolarView(),
    },
    {
      id: 'core.emblems',
      moduleLabel: tr('Saldo Total Actual', 'Current Total Balance'),
      selectors: ['[data-hub-balance-card="1"]', '[data-hero-balance-card="1"]'],
      title: tr('Saldo Total Actual, Cupo Diario y Sub-cuentas', 'Current Balance, Daily Cap & Sub-Accounts'),
      body: tr(
        'Ves siempre tu saldo acumulado real (sin distorsiones mensuales), el cupo seguro de hoy y compromisos pendientes. Alterná con las flechas entre todas tus cuentas con soporte 100% para Modo Privacidad.',
        'Always see your true cumulative balance, today’s safe daily cap, and pending bills. Cycle through every account with full Privacy Mode support.'
      ),
      prepare: () => ensureHubSolarView(),
    },
    {
      id: 'core.planets',
      moduleLabel: tr('Accesos rápidos', 'Quick Apps'),
      selectors: ['[data-hub-apps-strip="1"]', '[data-hub-app-tile="finance"]'],
      title: tr('Accesos directos a tus 5 módulos', 'Direct Shortcuts to All 5 Modules'),
      body: tr(
        'Saltá en 1 clic a Finanzas, Desarrollo, Entretenimiento, Strata (con su Wiki integrada) y Archivero con métricas siempre al día.',
        'Jump in 1 click to Finances, Growth, Entertainment, Strata (with integrated Wiki), and Archive with live metrics.'
      ),
      prepare: () => ensureHubSolarView(),
    },
    {
      id: 'core.header',
      moduleLabel: tr('Agenda & Tiempo de uso', 'Schedule & Usage Time'),
      selectors: ['[data-hub-agenda-card="1"]', '[data-hub-usage-card="1"]'],
      title: tr('Agenda, Entretenimiento en curso y Tiempo de uso', 'Schedule, Watching Now & App Usage'),
      body: tr(
        'Alterná entre Agenda (Día, Semana, Mes) y tus series/películas En curso con +1 rápido, o desplegá tu curva de Tiempo de uso por Día, Semana, Mes y Año.',
        'Switch between Schedule (Day, Week, Month) and Watching Now with quick +1, or expand your App Usage curve across Day, Week, Month, and Year.'
      ),
      prepare: () => ensureHubSolarView(),
    },
    {
      id: 'core.dock',
      moduleLabel: tr('Herramientas globales', 'Global Tools'),
      selectors: ['[data-topbar-global-tools="1"]', '[data-topbar-theme-btn="1"]'],
      title: tr('Contactos, Privacidad, Temas y Calendario Unificado', 'Contacts, Privacy, Themes & Unified Calendar'),
      body: tr(
        'Desde la barra superior abrís Contactos, Modo Privacidad (Ctrl+Shift+P), los 23 temas con onda radial y la píldora de fecha que abre el Calendario Unificado.',
        'From the top bar open Contacts, Privacy Mode (Ctrl+Shift+P), all 23 themes with a radial wave, and the date pill to launch the Unified Calendar.'
      ),
      prepare: () => ensureHubSolarView(),
    },
    {
      id: 'core.search',
      moduleLabel: tr('Paleta Global', 'Global Palette'),
      selectors: ['[data-topbar-search-btn="1"]', '.topbar-hub-search-bar', '#os-topbar'],
      title: tr('Búsqueda cruzada y lanzador de acciones (Ctrl + K)', 'Cross-Module Search & Action Launcher (Ctrl + K)'),
      body: tr(
        'Escribí "$4500 comida kiosco" o "+120000 sueldo" para crear un movimiento al instante, "tarea repasar mañana" para crear una tarea en Desarrollo, o buscá amigos, Despensa, "Truco", "Generala" y Radar de Vencimientos con teclado.',
        'Type "$4500 food kiosk" or "+120000 salary" for instant transactions, "tarea study tomorrow" for a quick task, or search friends, Pantry, "Truco", "Generala" & 30-Day Radar.'
      ),
      prepare: () => ensureHubSolarView(),
    },
    {
      id: 'core.themes',
      moduleLabel: tr('Estudio Visual · Selector Rápido', 'Visual Studio · Quick Picker'),
      selectors: ['[data-topbar-theme-btn="1"]', '.topbar-theme-btn'],
      title: tr('23 Temas con transición de onda radial', '23 Themes with Radial Wave Transition'),
      body: tr(
        'Abrí el menú de temas organizados en Oscuros, Claros y Color. Cada tema adapta toda la app (Hub, tarjetas, gráficos, barras, Ajustes y Strata) con una transición fluida de onda.',
        'Open the theme menu grouped into Dark, Light, and Color. Every theme adapts the entire app (Hub, cards, charts, scrollbars, Settings, and Strata) with a smooth wave transition.'
      ),
      prepare: () => ensureHubSolarView(),
    },
    {
      id: 'core.settings',
      moduleLabel: tr('Ajustes y Tutoriales', 'Settings & Tours'),
      selectors: ['[data-rail-app="settings"]', '[data-rail-app="tutorial"]', '[data-topbar-settings-btn="1"]'],
      title: tr('Ajustes limpios, Apex Móvil v2 y Tutoriales', 'Clean Settings, Apex Mobile v2 & Tours'),
      body: tr(
        'Desde la barra lateral accedés a Ajustes (Ctrl + 6) —con Perfil, Apariencia, Datos, Cuenta/Nube + Apex Móvil v2 y Rendimiento— y a este botón de Tutorial interactivo cuando quieras repasarlo.',
        'From the side rail open Settings (Ctrl + 6) —with Profile, Appearance, Data, Cloud Account + Apex Mobile v2, and Performance— or relaunch this interactive Tour anytime.'
      ),
      prepare: () => ensureHubSolarView(),
    },
  ];
}

export function getModuleMiniTourSteps(modId) {
  if (modId === 'finance') {
    const steps = [
      {
        id: 'finance.nav',
        moduleLabel: tr('Finanzas · Navegación', 'Finances · Navigation'),
        selectors: ['[data-app-bento-nav="finance"] .app-bento-nav-main-row', '[data-app-bento-nav="finance"]', '#left-sidebar'],
        title: tr('7 secciones integradas de Finanzas', '7 Integrated Finance Sections'),
        body: tr(
          'Esta barra flotante sigue el orden natural de tu flujo financiero: Panel Financiero, Movimientos y Cuentas, Pagos y Deudas, Despensa y Stock, Diezmo, Presupuesto e Inflación y Dólar.',
          'This floating bar follows your natural financial workflow: Financial Dashboard, Ledger & Accounts, Bills & Debts, Pantry & Stock, Tithe, Budgets, and Inflation & USD.'
        ),
        prepare: () => ensureFinanceSubView('wallet', 'panel'),
      },
      {
        id: 'finance.hero',
        moduleLabel: tr('Finanzas · Acciones y Cierre del mes', 'Finances · Actions & Month Close'),
        selectors: ['[data-fin-monthly-closing-btn="1"]', '.fin-vnext-top-actions', '[data-fin-new-tx="1"]'],
        title: tr('Movimientos rápidos y Cierre del Mes minimalista', 'Quick Movements & Minimalist Month Close'),
        body: tr(
          'Cargá movimientos al instante y tocá "Cierre del mes" para ver un resumen limpio de ingresos, gasto real (incl. consumo de despensa), ahorro neto y patrimonio en ARS/USD listo para copiar.',
          'Log transactions instantly and open "Month close" for a clean summary of income, real spend (incl. pantry), net savings, and ARS/USD net worth ready to copy.'
        ),
        prepare: () => ensureFinanceSubView('wallet', 'panel'),
      },
      {
        id: 'finance.kpis',
        moduleLabel: tr('Panel Financiero · KPIs', 'Dashboard · KPIs'),
        selectors: ['.fin-vnext-kpi-row', '[data-fin-kpi-id="balance"]', '[data-fin-bento-hero="1"]', '.fin-kpi-strip'],
        title: tr('Patrimonio total, ingresos y flujo del mes', 'Total Net Worth, Income & Monthly Cashflow'),
        body: tr(
          'Las tarjetas resumen tu patrimonio disponible, ingresos, gastos del período y tasa de ahorro con variaciones claras.',
          'Summary cards show your liquid net worth, monthly inflows, expenses, and savings rate with clear deltas.'
        ),
        prepare: () => ensureFinanceSubView('wallet', 'panel'),
      },
      {
        id: 'finance.chart',
        moduleLabel: tr('Panel Financiero · Evolución', 'Dashboard · Evolution'),
        selectors: ['.fin-vnext-area-host', '.fin-vnext-charts-grid', '[data-fin-bento-inflow="1"]', '[data-fin-exec-charts="1"]', '.fin-chart-card'],
        title: tr('Curva de evolución patrimonial interactiva', 'Interactive Net Worth Evolution Chart'),
        body: tr(
          'Pasá el cursor sobre la curva para inspeccionar el saldo exacto día por día o mes por mes y comparar ingresos vs egresos.',
          'Hover along the curve to inspect exact balances per period and compare income against spending.'
        ),
        prepare: () => ensureFinanceSubView('wallet', 'panel'),
      },
      {
        id: 'finance.bi.diagnosis',
        moduleLabel: tr('BI Personal · 1/4 Solvencia y Patrimonio', 'Personal BI · 1/4 Solvency & Net Worth'),
        selectors: ['[data-bi-solvency-strip="1"]', '.fin-bi-vnext-section', '[data-wallet-subtab="bi"]'],
        title: tr('BI Personal: 3 KPIs de Solvencia y Patrimonio Real', 'Personal BI: 3 Real Solvency & Net Worth KPIs'),
        body: tr(
          'Consultá tu Patrimonio Financiero Neto Real (descontando deudas y fijos), tu Patrimonio Total Real (con bienes valuados por USD/IPC) y la Carga de Pasivos con semáforo Holgado / Atención / Exigido.',
          'Track Real Net Financial Worth (after debts & bills), Real Total Net Worth (with USD/CPI assets), and Liability Load with a clear Comfortable / Watch / Strained status.'
        ),
        prepare: () => ensureFinanceSubView('wallet', 'bi'),
      },
      {
        id: 'finance.bi.burnrate',
        moduleLabel: tr('BI Personal · 2/4 Burn-Rate', 'Personal BI · 2/4 Burn-Rate'),
        selectors: ['[data-bi-burn-rate="1"]', '.bi-chart-card', '[data-bi-charts-grid="1"]'],
        title: tr('Burn-Rate y Autonomía financiera', 'Burn-Rate & Financial Runway'),
        body: tr(
          'Calcula tu gasto diario promedio y cuántos días o meses cubriría tu liquidez actual si dejaras de percibir ingresos hoy.',
          'Measures your average daily burn and how many days or months your liquid savings cover without new income.'
        ),
        prepare: () => ensureFinanceSubView('wallet', 'bi'),
      },
      {
        id: 'finance.bi.trend6m',
        moduleLabel: tr('BI Personal · 3/4 Tendencia', 'Personal BI · 3/4 Trend'),
        selectors: ['[data-bi-six-months="1"]', '[data-bi-charts-grid="1"] .bi-chart-card:last-child', '[data-bi-charts-grid="1"]'],
        title: tr('Tendencia de los últimos 6 meses', '6-Month Trend Comparison'),
        body: tr(
          'Compara evolución de ingresos, egresos y ahorro neto semestre a semestre para detectar meses atípicos de un vistazo.',
          'Compare income, expenses, and net savings across the last 6 months to spot outlier periods at a glance.'
        ),
        prepare: () => ensureFinanceSubView('wallet', 'bi'),
      },
      {
        id: 'finance.bi.fixed',
        moduleLabel: tr('BI Personal · 4/4 Estructura', 'Personal BI · 4/4 Structure'),
        selectors: ['[data-bi-fixed-runway-card="1"]', '.fin-bi-vnext-section', '[data-bi-3-sentences="1"]'],
        title: tr('Gastos fijos comprometidos vs ingresos', 'Fixed Commitments vs Income'),
        body: tr(
          'Te indica qué porcentaje de tus ingresos queda comprometido en obligaciones fijas antes de empezar el mes y cuánto margen libre conservás.',
          'Shows what share of your income is committed to recurring bills before the month starts and your true discretionary margin.'
        ),
        prepare: () => ensureFinanceSubView('wallet', 'bi'),
      },
      {
        id: 'finance.ledger.accounts',
        moduleLabel: tr('Movimientos y Cuentas · Cuentas', 'Ledger & Accounts · Wallets'),
        selectors: ['.fin-account-pills-strip', '.fin-account-pills', '.fin-account-pills-head', '[data-app-bento-nav="finance"] [data-view-id="movements"]'],
        title: tr('Tus cuentas, bancos y billeteras', 'Your Accounts, Banks & Wallets'),
        body: tr(
          'Administrá efectivo, cajas de ahorro, billeteras virtuales y cuentas en dólares con saldo independiente y consolidación automática.',
          'Manage cash, bank accounts, digital wallets, and USD accounts with automatic consolidated totals.'
        ),
        prepare: () => ensureFinanceSubView('movements'),
      },
      {
        id: 'finance.ledger.filters',
        moduleLabel: tr('Movimientos y Cuentas · Filtros', 'Ledger & Accounts · Filters'),
        selectors: ['[data-fin-ledger-filters="1"]', '[data-ledger-view-toggle="1"]', '.fin-hero-strip'],
        title: tr('Filtros precisos por cuenta, categoría y fecha', 'Exact Filters by Account, Category & Date'),
        body: tr(
          'Combiná búsqueda de texto, cuenta, categoría, mes o vista agrupada para auditar cualquier consumo o ingreso en segundos.',
          'Combine text search, account, category, month, or grouped view to audit any expense or income in seconds.'
        ),
        prepare: () => ensureFinanceSubView('movements'),
      },
      {
        id: 'finance.movements',
        moduleLabel: tr('Movimientos y Cuentas · Libro', 'Ledger & Accounts · Entries'),
        selectors: ['[data-ledger-grouped="1"]', '.fin-ledger-cat-card', '.fin-table', '.visual-section-card'],
        title: tr('Libro completo editable y exportable', 'Full Editable & Exportable Ledger'),
        body: tr(
          'Cada movimiento puede editarse, duplicarse o eliminarse con deshacer seguro (Ctrl + Z) y respaldo automático en disco.',
          'Every entry can be edited, duplicated, or deleted with safe undo (Ctrl + Z) and automatic local backups.'
        ),
        prepare: () => ensureFinanceSubView('movements'),
      },
      {
        id: 'finance.obligations.bills',
        moduleLabel: tr('Pagos y Deudas · Vencimientos', 'Bills & Debts · Due Dates'),
        selectors: ['.fin-obligations-grid', '.fin-section-wrap', '[data-app-bento-nav="finance"] [data-view-id="obligations"]'],
        title: tr('Pagos fijos, servicios compartidos y cuotas', 'Recurring Bills, Shared Services & Installments'),
        body: tr(
          'Controlá vencimientos del mes, servicios compartidos entre varias personas (tipo Vaquita) y compras en cuotas; al marcar pagado se imputa directo en tu cuenta.',
          'Track recurring bills, shared multi-person services (split-bill mode), and installment plans; marking paid logs straight to your account.'
        ),
        prepare: () => ensureFinanceSubView('obligations'),
      },
      {
        id: 'finance.obligations.investments',
        moduleLabel: tr('Pagos y Deudas · Inversiones', 'Bills & Debts · Investments'),
        selectors: ['.fin-inv-card', '.asset-portfolio-card', '.fin-section-wrap:nth-of-type(2)', '[data-app-bento-nav="finance"] [data-view-id="obligations"]'],
        title: tr('Cartera de inversiones, CEDEARs y rendimientos', 'Investments, ETFs & Yield Portfolio'),
        body: tr(
          'Seguí tus tenencias, rendimientos de billeteras remuneradas y activos locales o USD integrados a tu patrimonio financiero.',
          'Track holdings, yield accounts, and local or USD assets rolled straight into your financial net worth.'
        ),
        prepare: () => ensureFinanceSubView('obligations'),
      },
      {
        id: 'finance.radar',
        moduleLabel: tr('Finanzas · Radar 30 días', 'Finance · 30-Day Radar'),
        selectors: ['[data-open-radar-btn="1"]', '[data-fin-monthly-closing-btn="1"]'],
        title: tr('Radar Unificado de Vencimientos (30 días)', 'Unified 30-Day Expiration Radar'),
        body: tr(
          'Reúne en orden cronológico servicios impagos, tarjetas, pólizas/garantías/services de Bienes Durables y productos de Despensa por vencer, con acciones directas y "+ Sumar a Hoy".',
          'Collects unpaid recurring bills, credit cards, Durable asset policies/warranties/maintenance, and expiring Pantry items with 1-click actions and "+ Add to Today".'
        ),
        prepare: () => ensureFinanceSubView('wallet', 'panel'),
      },
      {
        id: 'finance.stock.nav',
        moduleLabel: tr('Despensa y Stock · 1/7 Sub-vistas', 'Pantry & Stock · 1/7 Sub-views'),
        selectors: ['[data-stock-subnav="1"]', '[data-app-bento-nav="finance"] [data-view-id="stock"]', '[data-stock-header="1"]'],
        title: tr('Despensa y Stock dividido en 4 sub-vistas', 'Pantry & Stock Split into 4 Sub-Views'),
        body: tr(
          'Separá limpiamente tus Consumibles, tu Colección y Ocio (conectada con Entretenimiento), tus Bienes Durables y tu guardarropa en Ropa y Calzado.',
          'Keep Consumables, Collection & Leisure (linked with Entertainment), Durable Goods, and Clothing & Footwear cleanly separated.'
        ),
        prepare: () => ensureFinanceSubView('stock', 'consumable'),
      },
      {
        id: 'finance.stock.kpis',
        moduleLabel: tr('Despensa y Stock · 2/6 KPIs y Gráficos', 'Pantry & Stock · 2/6 KPIs & Charts'),
        selectors: ['[data-stock-kpis="1"]', '[data-stock-toggle-charts="1"]', '[data-fin-stock-view="1"]'],
        title: tr('KPIs dinámicos y Gráficos ocultables arriba', 'Dynamic KPIs & Toggleable Top Charts'),
        body: tr(
          'Al elegir una sub-vista o píldora de categoría, los 4 KPIs y los gráficos se recalculan al instante solo para esa selección. Podés mostrar u ocultar el panel de gráficos arriba en 1 clic.',
          'Picking any sub-view or category pill instantly recalculates all 4 KPIs and charts for that exact filter. Toggle the top charts drawer open or closed in 1 click.'
        ),
        prepare: () => ensureFinanceSubView('stock', 'consumable'),
      },
      {
        id: 'finance.stock.modes',
        moduleLabel: tr('Despensa y Stock · 3/6 Consumibles', 'Pantry & Stock · 3/6 Consumables'),
        selectors: ['[data-stock-items-grid="1"]', '[data-stock-inventory-section="1"]', '[data-fin-stock-view="1"]'],
        title: tr('Unidades (−1 / +1), Nivel % y Vista Compacta', 'Units (−1 / +1), % Level & Compact List'),
        body: tr(
          'Alterná entre Tarjetas y Lista compacta para ver 15+ productos de un vistazo. Los ítems por nivel (%) permiten deslizar consumo y al bajar del mínimo pasan directo a Por reponer.',
          'Switch between Cards and Compact List to scan 15+ items at once. Level (%) items slide smoothly and automatically appear in To Restock when below minimum.'
        ),
        prepare: () => ensureFinanceSubView('stock', 'consumable'),
      },
      {
        id: 'finance.stock.restock',
        moduleLabel: tr('Despensa y Stock · 4/6 Reposición', 'Pantry & Stock · 4/6 Restock'),
        selectors: ['[data-stock-restock-section="1"]', '[data-fin-stock-view="1"]'],
        title: tr('Por reponer con recarga 100% o envase cerrado', 'To Restock with 100% Refill or Sealed Spare'),
        body: tr(
          'Al tocar Reponer en consumibles por nivel podés recargar al 100% con el nuevo precio o sumar un envase de repuesto cerrado (+1), además de copiar la lista al portapapeles.',
          'Clicking Restock on % items lets you refill to 100% at the latest price or add a sealed spare unit (+1), plus copy the full shopping list in 1 click.'
        ),
        prepare: () => ensureFinanceSubView('stock', 'consumable'),
      },
      {
        id: 'finance.stock.collection',
        moduleLabel: tr('Despensa y Stock · 5/6 Colección', 'Pantry & Stock · 5/6 Collection'),
        selectors: ['[data-stock-subtab="collection"]', '[data-stock-import-ent="1"]', '[data-fin-stock-view="1"]'],
        title: tr('Colección y Ocio conectado a Entretenimiento', 'Collection & Leisure Linked to Entertainment'),
        body: tr(
          'Registrá libros, mangas, juegos de mesa y videojuegos con estado físico, préstamo ("Prestado a...") e importación directa desde tu catálogo de Entretenimiento sin duplicar carga.',
          'Track books, manga, board games, and video games with physical condition, lending tracking, and 1-click import/link with your Entertainment catalog.'
        ),
        prepare: () => ensureFinanceSubView('stock', 'collection'),
      },
      {
        id: 'finance.stock.durable',
        moduleLabel: tr('Despensa y Stock · 6/6 Bienes Durables', 'Pantry & Stock · 6/6 Durable Goods'),
        selectors: ['[data-stock-subtab="durable"]', '[data-stock-kpis="1"]', '[data-fin-stock-view="1"]'],
        title: tr('Bienes Durables, Seguros, IPC/USD y Mantenimiento', 'Durable Goods, Insurance, USD/CPI & Maintenance'),
        body: tr(
          'Seguí tecnología, muebles o vehículos con valuación manual, anclada a USD o ajustada por IPC (sin amortización forzada), control de pólizas de seguro, garantía, adjuntos y gastos de mantenimiento.',
          'Track tech, furniture, or vehicles with manual, USD-pegged, or CPI-adjusted valuation (no forced depreciation), insurance alerts, warranty, local receipts, and maintenance logs.'
        ),
        prepare: () => ensureFinanceSubView('stock', 'durable'),
      },
      {
        id: 'finance.stock.clothing',
        moduleLabel: tr('Despensa y Stock · 7/7 Ropa y Calzado', 'Pantry & Stock · 7/7 Clothing & Footwear'),
        selectors: ['[data-stock-subtab="clothing"]', '[data-stock-kpis="1"]', '[data-fin-stock-view="1"]'],
        title: tr('Guardarropa: Ropa y Calzado con talle, temporada y valuación', 'Wardrobe: Clothing & Footwear with Size, Season & Valuation'),
        body: tr(
          'Registrá prendas por tipo, talle, temporada y estado (incluyendo Para donar/vender), valuación IPC/USD/Manual y baja (Vendido/Donado/Descartado). Suma al Patrimonio Total Real sin tocar tu Liquidez.',
          'Track garments by type, size, season, and condition (including To donate/sell), CPI/USD/Manual valuation, and retire flow. Included in Real Total Net Worth without affecting Liquidity.'
        ),
        prepare: () => ensureFinanceSubView('stock', 'clothing'),
      },
    ];

    if (store.config?.ui_prefs?.religious_mode !== false && document.querySelector('[data-view-id="church"]')) {
      steps.push({
        id: 'finance.church',
        moduleLabel: tr('Diezmo · Iglesia y Ofrendas', 'Tithe & Church'),
        selectors: ['[data-fin-church-section="1"]', '.fin-church-section', '.visual-section-card'],
        title: tr('Seguimiento dedicado de Diezmo y Ofrendas', 'Dedicated Tithe & Offerings Tracking'),
        body: tr(
          'Calcula automáticamente el porcentaje sugerido sobre tus ingresos y registra diezmos y ofrendas de forma privada.',
          'Automatically calculates the suggested percentage on income and tracks tithes and offerings privately.'
        ),
        prepare: () => ensureFinanceSubView('church'),
      });
    }

    steps.push(
      {
        id: 'finance.budget.limits',
        moduleLabel: tr('Presupuesto · Topes', 'Budgets · Limits'),
        selectors: ['[data-budgets-compact-grid="1"]', '.fin-budgets-grid', '.fin-budget-list', '.fin-section-wrap'],
        title: tr('Presupuestos mensuales por categoría', 'Monthly Category Budgets'),
        body: tr(
          'Definí topes por rubro (comida, transporte, ocio) y visualizá cuánto consumiste antes de pasarte del límite.',
          'Set monthly caps per category and watch progress bars fill cleanly before overspending.'
        ),
        prepare: () => ensureFinanceSubView('budget'),
      },
      {
        id: 'finance.budget.goals',
        moduleLabel: tr('Presupuesto · Metas', 'Budgets · Goals'),
        selectors: ['.fin-goals-grid', '.fin-goal-card', '.fin-section-wrap:last-of-type', '[data-app-bento-nav="finance"] [data-view-id="budget"]'],
        title: tr('Metas de ahorro y reemplazo con aportes directos', 'Savings & Replacement Goals'),
        body: tr(
          'Creá objetivos (fondo de emergencia, viaje o reemplazo de bienes) y registrá aportes para seguir tu cumplimiento real.',
          'Create targets (emergency fund, travel, or asset replacement) and log contributions to track real completion.'
        ),
        prepare: () => ensureFinanceSubView('budget'),
      },
      {
        id: 'finance.inflation',
        moduleLabel: tr('Inflación y Dólar · Mercado', 'Inflation & USD · Market'),
        selectors: ['#fin-inflation-calc-section', '.visual-section-card', '[data-app-bento-nav="finance"] [data-view-id="inflation"]'],
        title: tr('Cotizaciones del dólar e inflación acumulada', 'FX Rates & Inflation Tracker'),
        body: tr(
          'Consultá dólar oficial, MEP, CCL y blue, compará la evolución contra inflación y proyectá tu poder adquisitivo real.',
          'Compare FX rates against cumulative inflation and project your real purchasing power.'
        ),
        prepare: () => ensureFinanceSubView('inflation'),
      }
    );

    steps.push({
      id: 'finance.privacy',
      moduleLabel: tr('Finanzas · Privacidad', 'Finances · Privacy'),
      selectors: ['[data-topbar-privacy-btn="1"]', '.topbar-search-btn'],
      title: tr('Ocultá todos los montos en 1 clic', 'Hide All Balances in 1 Click'),
      body: tr(
        'Cuando compartas pantalla o trabajes en público, tocá el ícono de privacidad (o Ctrl + Shift + P) para enmascarar al instante todos los importes.',
        'When screen-sharing or working in public, click the privacy icon (or press Ctrl + Shift + P) to mask every currency amount immediately.'
      ),
      prepare: () => ensureFinanceSubView('wallet', 'panel'),
    });

    return steps;
  }

  if (modId === 'growth') {
    return [
      {
        id: 'growth.nav',
        moduleLabel: tr('Desarrollo · Navegación', 'Growth · Navigation'),
        selectors: ['[data-app-bento-nav="growth"] .app-bento-nav-main-row', '[data-app-bento-nav="growth"]', '#left-sidebar'],
        title: tr('4 pilares de Desarrollo Personal', '4 Personal Growth Pillars'),
        body: tr(
          'Alterná entre Hoy / Enfoque, Timeline | Mes, Hábitos y Objetivos desde esta barra flotante.',
          'Switch cleanly between Today / Focus, Timeline | Month, Habits, and Objectives from this floating bar.'
        ),
        prepare: () => ensureGrowthView('today'),
      },
      {
        id: 'growth.today.header',
        moduleLabel: tr('Hoy / Enfoque · Cabecera', 'Today / Focus · Header'),
        selectors: ['.day-hero-header', '.agenda-header-row1'],
        title: tr('Tu panel de ejecución diaria', 'Your Daily Execution Board'),
        body: tr(
          'Muestra tus tareas prioritarias del día, el avance completado y el acceso rápido "+ Tarea" (Ctrl + N) para capturar pendientes al vuelo.',
          'Shows today’s priority tasks, completion pace, and quick "+ Task" capture (Ctrl + N).'
        ),
        prepare: () => ensureGrowthView('today'),
      },
      {
        id: 'growth.today.pomo',
        moduleLabel: tr('Hoy / Enfoque · Temporizador conectado', 'Today / Focus · Connected Timer'),
        selectors: ['.focus-stage-row', '.focus-ring-wrap', '[data-growth-panel-id="growth_pomodoro"]'],
        title: tr('Sesión de Enfoque conectada a tus tareas', 'Focus Session Linked to Your Tasks'),
        body: tr(
          'Elegí una tarea y corré bloques de 25m / 50m / 15m o Libre: al completar o detener, los minutos reales se acumulan automáticamente en la tarea (⏱ Xm invertidos) y en su objetivo.',
          'Link a task and run 25m / 50m / 15m or Free sessions: real elapsed minutes automatically accumulate on the task card and its linked objective.'
        ),
        prepare: () => ensureGrowthView('today'),
      },
      {
        id: 'growth.today.list',
        moduleLabel: tr('Hoy / Enfoque · Agenda y Sugerencias', 'Today / Focus · Agenda & Suggestions'),
        selectors: ['.agenda-card-shell', '.day-task-list', '[data-growth-panel-id="growth_agenda"]'],
        title: tr('Agenda de Hoy con sugerencias financieras accionables', 'Today Agenda with Actionable Financial Suggestions'),
        body: tr(
          'Desde "Sugerencias" podés sumar en 1 clic vencimientos próximos de Finanzas, seguros por vencer, ítems críticos de Despensa y el recordatorio de cierre mensual.',
          'From "Suggestions", pull upcoming Finance bills, expiring insurance, low Pantry items, and monthly closing reminders into Today in 1 click.'
        ),
        prepare: () => ensureGrowthView('today'),
      },
      {
        id: 'growth.calendar.nav',
        moduleLabel: tr('Timeline | Mes · Vista', 'Timeline | Month · View'),
        selectors: ['.gtl-header', '.gtl-mode-switch', '[data-app-bento-nav="growth"] [data-view-id="calendar"]'],
        title: tr('Agenda visual en Timeline y Calendario mensual', 'Visual Timeline & Monthly Calendar'),
        body: tr(
          'Visualizá entregas, bloques y vencimientos en línea de tiempo o grilla mensual para planificar tu semana con claridad.',
          'View deadlines, blocks, and milestones on a timeline or monthly grid to plan ahead cleanly.'
        ),
        prepare: () => ensureGrowthView('calendar'),
      },
      {
        id: 'growth.calendar.detail',
        moduleLabel: tr('Timeline | Mes · Filtros y Pista', 'Timeline | Month · Filters & Track'),
        selectors: ['.gtl-filter-bar', '.gtl-axis-months', '.gtl-header'],
        title: tr('Creá o editá eventos sobre cualquier día', 'Create or Edit Events on Any Day'),
        body: tr(
          'Filtrá por área o búsqueda, arrastrá en la pista temporal o elegí cualquier fecha para crear tareas o recordatorios exactos.',
          'Filter by area or search, drag on the timeline track, or click any date to add exact tasks or reminders.'
        ),
        prepare: () => ensureGrowthView('calendar'),
      },
      {
        id: 'growth.habits.header',
        moduleLabel: tr('Hábitos · Fuego vivo', 'Habits · Live Streak'),
        selectors: ['.day-hero-header', '.habit-week-card', '[data-app-bento-nav="growth"] [data-view-id="habits"]'],
        title: tr('Hábitos diarios y rachas consistentes', 'Daily Habits & Streaks'),
        body: tr(
          'Creá rutinas recurrentes con "+ Nuevo hábito" y seguí tu cumplimiento diario y media de 14 días en tiempo real.',
          'Create recurring routines with "+ New habit" and track daily completion and 14-day averages.'
        ),
        prepare: () => ensureGrowthView('habits'),
      },
      {
        id: 'growth.habits.matrix',
        moduleLabel: tr('Hábitos · Matriz semanal', 'Habits · Weekly Matrix'),
        selectors: ['.habit-week-card', '.habit-week-grid', '[data-habit-month-chart="1"]'],
        title: tr('Matriz semanal de 7 días y gráficos', '7-Day Consistency Matrix & Charts'),
        body: tr(
          'Marcá cada día cumplido en la matriz semanal para sostener tus rachas y analizar tu tendencia de constancia por área.',
          'Tick completed days in the 7-day grid to maintain streaks and analyze consistency by life area.'
        ),
        prepare: () => ensureGrowthView('habits'),
      },
      {
        id: 'growth.objectives.tree',
        moduleLabel: tr('Objetivos · Árbol de metas', 'Objectives · Goal Tree'),
        selectors: ['.tree-topbar', '.tree-branch-balance-strip', '.tree-stage'],
        title: tr('Objetivos estratégicos e hitos medibles', 'Strategic Objectives & Milestones'),
        body: tr(
          'Desglosá proyectos grandes en hitos concretos con progreso visual para conectar tus tareas diarias con metas de largo plazo.',
          'Break ambitious goals into concrete milestones with visual progress linking daily tasks to long-term outcomes.'
        ),
        prepare: () => ensureGrowthView('missions'),
      },
      {
        id: 'growth.contacts',
        moduleLabel: tr('Contactos · Amistosos y Comerciales', 'Contacts · Friends & Businesses'),
        selectors: ['[data-unified-contacts="1"]', '[data-contacts-kind-tabs="1"]', '[data-contacts-add-btn="1"]'],
        title: tr('Base unificada de Contactos (Amistosos vs. Comerciales)', 'Unified Contacts (Friends vs. Businesses)'),
        body: tr(
          'Tocá cualquier contacto Amistoso para abrir su ficha cruzada con saldo pendiente (Me debe/Debo), ítems prestados y partidas de Juegos de mesa. Los Comerciales quedan separados para gastos de Finanzas.',
          'Click any Friend contact to open their cross-module profile with pending balances, lent items, and Board Game matches. Businesses stay strictly separate for Finance.'
        ),
        prepare: () => ensureGrowthView('growth-contacts'),
      },
      {
        id: 'growth.cv.studio',
        moduleLabel: tr('Currículum / CV · Banco Maestro y Versiones', 'Resume / CV · Master Bank & Versions'),
        selectors: ['[data-tour="growth.cv.topbar"]', '[data-cv-version-select="1"]', '[data-cv-studio-root="1"]'],
        title: tr('Constructor de CV: 1 banco maestro, múltiples versiones', 'CV Studio: 1 Master Bank, Multiple Versions'),
        body: tr(
          'Cargá tu educación, experiencia, proyectos y cursos una sola vez en el banco maestro y creá distintas versiones de CV tildando qué ítems salen en cada postulación.',
          'Maintain one master bank of education, experience, projects, and courses, then create tailored CV versions by toggling which items appear.'
        ),
        prepare: () => ensureGrowthView('growth-cv'),
      },
      {
        id: 'growth.cv.templates',
        moduleLabel: tr('Currículum / CV · Plantillas y Checklist ATS', 'Resume / CV · Templates & ATS Checklist'),
        selectors: ['[data-tour="growth.cv.templates"]', '[data-cv-ats-btn="1"]', '[data-cv-export-pdf="1"]'],
        title: tr('3 Plantillas A4 en vivo, Checklist ATS y PDF vectorial', '3 Live A4 Templates, Local ATS Checklist & Vector PDF'),
        body: tr(
          'Cambiá al instante entre ATS Harvard, Moderno Editorial y Ejecutivo 2 Col, validá tu extensión y formato con el Checklist ATS 100% offline, y exportá PDF vectorial A4 o Word (.docx).',
          'Switch live between ATS Harvard, Modern Editorial, and Executive 2-Col, run the 100% offline ATS Checklist, and export clean A4 vector PDF or Word (.docx).'
        ),
        prepare: () => ensureGrowthView('growth-cv'),
      },
      {
        id: 'growth.objectives.add',
        moduleLabel: tr('Objetivos · Acción rápida', 'Objectives · Quick Add'),
        selectors: ['#os-topbar .topbar-ghost-btn:not(.vnext-top-icon-btn):not(.topbar-hub-btn)', '.topbar-search-btn'],
        title: tr('Captura rápida desde la barra superior', 'Quick Capture from Topbar'),
        body: tr(
          'En cada vista de Desarrollo, la barra superior te ofrece el botón contextual directo (+ Tarea, + Hábito o + Objetivo).',
          'In each Growth view, the topbar surfaces the exact contextual quick-add button (+ Task, + Habit, or + Objective).'
        ),
        prepare: () => ensureGrowthView('today'),
      },
    ];
  }

  if (modId === 'entertainment') {
    return [
      {
        id: 'entertainment.nav',
        moduleLabel: tr('Entretenimiento · 3 espacios', 'Entertainment · 3 Spaces'),
        selectors: ['[data-app-bento-nav="entertainment"] .app-bento-nav-main-row', '[data-app-bento-nav="entertainment"]', '#left-sidebar'],
        title: tr('3 espacios claros: Catálogo, Juegos de mesa y Ruleta', '3 Clean Spaces: Catalog, Board Games & Roulette'),
        body: tr(
          'Todo tu catálogo (General, Para ver y En curso, Vistas y favoritas) vive unificado en subcategorías dentro de Catálogo, junto a Juegos de mesa y Ruleta.',
          'Your entire library (General, Watchlist & Watching, Watched & Favorites) lives cleanly as subcategories inside Catalog, alongside Board Games and Roulette.'
        ),
        prepare: () => ensureEntertainmentView('entertainment-media'),
      },
      {
        id: 'entertainment.catalog',
        moduleLabel: tr('Catálogo · Lista y Tarjetas', 'Catalog · List & Cards'),
        selectors: ['[data-media-subcat-bar="1"]', '[data-media-list-view="1"]', '[data-media-add-btn="1"]'],
        title: tr('Lista agrupada ordenable por columnas + Fecha vista opcional', 'Sortable Grouped List + Optional Watched Date'),
        body: tr(
          'Cambiá entre Lista limpia agrupada por estado y Tarjetas con póster, ordená en 1 clic tocando Obra, Nota, Progreso, Tipo o Fecha, y registrá opcionalmente cuándo viste cada serie o película.',
          'Switch between clean status-grouped List and poster Cards, sort by clicking Title, Score, Progress, Type, or Date, and optionally log when you watched each title.'
        ),
        prepare: () => ensureEntertainmentView('entertainment-media'),
      },
      {
        id: 'entertainment.stats',
        moduleLabel: tr('Estadísticas instantáneas', 'Instant Date-Filtered Stats'),
        selectors: ['[data-media-charts-toggle="1"]', '[data-media-more-btn="1"]'],
        title: tr('Estadísticas rápidas con filtro por fecha y menú Más', 'Instant Date-Filtered Stats & Clean More Menu'),
        body: tr(
          'Tocá "Estadísticas" para ver tus métricas al instante por Todo, Año, Mes, Semana u Hoy; en "Más" tenés Filtros avanzados, Selección múltiple para borrar varias obras, Importar listas, Plataformas y Categorías.',
          'Click "Stats" for instant metrics by All, Year, Month, Week, or Today; open "More" for Advanced filters, Multi-select delete, List Import, Platforms, and Categories.'
        ),
        prepare: () => ensureEntertainmentView('entertainment-media'),
      },
      {
        id: 'entertainment.boardgames',
        moduleLabel: tr('Juegos de mesa · Reglas y Noche de juegos', 'Board Games · Rules & Game Night'),
        selectors: ['[data-bg-gamenight-bar="1"]', '[data-bg-subtabs="1"]', '[data-bg-add-btn="1"]'],
        title: tr('Reglas numeradas por variantes, Noche de juegos y 3 Anotadores', 'Numbered Rule Sets, Game Night & 3 Scorers'),
        body: tr(
          'Abrí cualquier juego para escribir múltiples sets de reglas ordenadas (1, 2, 3…), filtrá rápido por jugadores o minutos (o escribí cualquier número) en Noche de juegos, y llevá el puntaje en Puntos, Truco o Generala.',
          'Open any board game to write multiple ordered rule sets (1, 2, 3…), filter quickly by players or minutes (or type any custom number) in Game Night, and track scores in Points, Truco, or Generala.'
        ),
        prepare: () => ensureEntertainmentView('entertainment-boardgames'),
      },
      {
        id: 'entertainment.roulette',
        moduleLabel: tr('Ruleta · spin-wheel', 'Roulette · spin-wheel'),
        selectors: ['[data-roulette-stage="1"]', '[data-roulette-spin-btn="1"]'],
        title: tr('Ruleta interactiva 100% offline', 'Physics-Powered Offline Roulette'),
        body: tr(
          'Girá sobre tus listas de Catálogo, juegos compatibles de Noche de juegos o listas personalizadas guardadas en disco, con modo sorteo para eliminar ganadores.',
          'Spin across Catalog presets, compatible Game Night picks, or persistent custom lists with optional winner elimination.'
        ),
        prepare: () => ensureEntertainmentView('entertainment-roulette'),
      },
    ];
  }

  if (modId === 'wiki' || modId === 'strata') {
    return [
      {
        id: 'strata.workspace',
        moduleLabel: tr('Strata Studio · Proyectos .strata', 'Strata Studio · .strata Projects'),
        selectors: ['[data-strata-hub="1"]', '[data-strata-sidebar="1"]', '#viewport'],
        title: tr('Strata Studio: todos tus .strata, accesos rápidos y metas', 'Strata Studio: All Your .strata Files, Quick Access & Goals'),
        body: tr(
          'Desde la barra lateral navegás entre Mis proyectos, Recientes, Fijados, Plantillas y la categoría Wiki (Enciclopedia, Grafo y Cronología). Elegí qué proyectos aparecen en Acceso rápido y definí metas de palabras por proyecto.',
          'Use the left sidebar to switch between My projects, Recent, Pinned, Templates, and Wiki (Encyclopedia, Graph, Timeline). Customize Quick Access folders and set per-project word goals.'
        ),
      },
      {
        id: 'strata.wiki_link',
        moduleLabel: tr('Strata ↔ Wiki 1:1', 'Strata ↔ 1:1 Wiki'),
        selectors: ['[data-strata-side-wiki-group="1"]', '[data-strata-open-wiki="1"]', '[data-strata-wiki-bar="1"]'],
        title: tr('Cada archivo .strata tiene su propia Wiki independiente', 'Every .strata File Has Its Own Dedicated Wiki'),
        body: tr(
          'Al crear o elegir un .strata, Apex enlaza automáticamente su propia Enciclopedia, Grafo relacional y Cronología sin mezclar fichas entre obras. Desde Wiki volvés a Strata en 1 clic con "← Strata".',
          'Creating or selecting any .strata file automatically links its own Encyclopedia, Relation Graph, and Timeline without mixing entries across projects. Return anytime with "← Strata".'
        ),
      },
      {
        id: 'strata.editor',
        moduleLabel: tr('Strata · Editor por capas', 'Strata · Layer Editor'),
        selectors: ['[data-strata-open-editor="1"]', '[data-strata-quick-access="1"]', '#viewport'],
        title: tr('Editor de Capas y salto instantáneo (Ctrl + Tab)', 'Layer Editor & Instant Switch (Ctrl + Tab)'),
        body: tr(
          'Hacé clic en "Continuar escribiendo" o doble clic en cualquier proyecto para abrir el Editor por Capas, con autoguardado local, temas sincronizados y regreso directo al inicio de Strata.',
          'Click "Continue writing" or double-click any project to launch the Layer Editor with local autosave, synced themes, and 1-click return to Strata home.'
        ),
      },
      {
        id: 'strata.backup',
        moduleLabel: tr('Strata · Portabilidad', 'Strata · Portability'),
        selectors: ['[data-topbar-settings-btn="1"]', '#os-topbar'],
        title: tr('Tus archivos .strata son 100% tuyos', 'Your .strata Files Are 100% Yours'),
        body: tr(
          'Exportá copias de seguridad o documentos en cualquier momento desde Ajustes → Módulos y copias locales.',
          'Export backups or documents anytime from Settings → Modules & local backups.'
        ),
      },
    ];
  }

  if (modId === 'settings') {
    return [
      {
        id: 'settings.bar',
        moduleLabel: tr('Ajustes · 5 bloques', 'Settings · 5 Blocks'),
        selectors: ['[data-settings-3d-bar="1"]', '.settings-expandable-3d-bar'],
        title: tr('Ajustes ordenados en 5 secciones limpias', 'Settings Organized Into 5 Clean Sections'),
        body: tr(
          'Esta barra central con íconos animados agrupa toda la configuración de Apex sin repetir menús: Perfil y General, Apariencia, Módulos, Cuenta y Nube, y Rendimiento.',
          'This centered animated-icon bar organizes all Apex settings with zero duplicates: Profile & General, Appearance, Modules, Account & Cloud, and Performance.'
        ),
        prepare: () => ensureSettingsSection('general'),
      },
      {
        id: 'settings.general',
        moduleLabel: tr('Ajustes · 1/5 Perfil y General', 'Settings · 1/5 Profile & General'),
        selectors: ['[data-settings-section="general"]', '.settings-panel'],
        title: tr('1. Perfil, Idioma, Moneda y Seguridad', '1. Profile, Language, Currency & Security'),
        body: tr(
          'Configurá tu nombre, avatar, moneda principal, idioma (ES/EN), planeta principal del Hub Solar y bloqueo opcional por PIN.',
          'Configure your name, avatar, primary currency, language (ES/EN), primary Solar Hub planet, and optional PIN lock.'
        ),
        prepare: () => ensureSettingsSection('general'),
      },
      {
        id: 'settings.appearance',
        moduleLabel: tr('Ajustes · 2/5 Apariencia', 'Settings · 2/5 Appearance'),
        selectors: ['[data-settings-themes-split="1"]', '[data-settings-section="appearance"]'],
        title: tr('2. Estudio Visual de Temas y Modo Privacidad', '2. Visual Theme Studio & Privacy Mode'),
        body: tr(
          'Un único selector visual de paletas (Color, Oscuros y Claros), nivel de Animaciones, escala de interfaz y botón de Privacidad sin controles repetidos.',
          'One unified palette studio (Color, Dark, Light), Motion level, UI scale, and Privacy toggle with zero duplicated controls.'
        ),
        prepare: () => ensureSettingsSection('appearance'),
      },
      {
        id: 'settings.modules',
        moduleLabel: tr('Ajustes · 3/5 Bóveda, Espejo y Auditoría', 'Settings · 3/5 Vault, Mirror & Audit'),
        selectors: ['[data-vault-mirror-panel="1"]', '[data-data-audit-panel="1"]', '[data-daily-backups-card="1"]'],
        title: tr('3. Bóveda .apexvault, Carpeta Espejo y Auditar datos', '3. .apexvault, External Mirror & Data Audit'),
        body: tr(
          'Exportá o restaurá tu bóveda cifrada .apexvault, configurá una Carpeta Espejo externa (rotación 7 días, protegida contra desinstalación) y fusioná contactos duplicados en 1 clic.',
          'Export/restore encrypted .apexvault backups, configure a 7-day external mirror folder (uninstall-safe), and merge duplicate contacts in 1 click.'
        ),
        prepare: () => ensureSettingsSection('modules_data'),
      },
      {
        id: 'settings.account',
        moduleLabel: tr('Ajustes · 4/5 Seguridad E2EE y Nube', 'Settings · 4/5 E2EE Security & Cloud'),
        selectors: ['[data-security-e2ee-panel="1"]', '[data-cloud-account-panel]', '[data-settings-section="account"]'],
        title: tr('4. PIN + Recovery Key, Auto-bloqueo y Nube E2EE', '4. PIN + Recovery Key, Auto-Lock & E2EE Cloud'),
        body: tr(
          'Activá bloqueo por PIN con AES-256-GCM y Clave de Recuperación única, configurá auto-bloqueo, revisá tu bitácora local y sincronizá tu snapshot unificado cifrado E2EE en la nube.',
          'Enable AES-256-GCM PIN lock with a one-time Recovery Key, tune auto-lock, review the local audit log, and sync an E2EE unified snapshot to the cloud.'
        ),
        prepare: () => ensureSettingsSection('account'),
      },
      {
        id: 'settings.perf',
        moduleLabel: tr('Ajustes · 5/5 Rendimiento', 'Settings · 5/5 Performance'),
        selectors: ['[data-settings-fps-hud-btn="1"]', '[data-settings-section="system_perf"]'],
        title: tr('5. Rendimiento GPU, Caché y Atajos', '5. GPU Performance, Cache & Shortcuts'),
        body: tr(
          'Ajustá el modo de renderizado (Estándar / Seguro por software), limpiá caché local, activá el HUD de FPS (Ctrl + Shift + F) y consultá todos los atajos de teclado.',
          'Tune rendering mode (Standard / Software Safe), clear local cache, toggle the FPS HUD (Ctrl + Shift + F), and browse all keyboard shortcuts.'
        ),
        prepare: () => ensureSettingsSection('system_perf'),
      },
      {
        id: 'settings.return',
        moduleLabel: tr('Ajustes · Volver', 'Settings · Return'),
        selectors: ['#hub-back-btn', '#settings-return-btn'],
        title: tr('Volvé al instante donde estabas trabajando', 'Jump Right Back Where You Were'),
        body: tr(
          'Al cerrar Ajustes volvés directamente al módulo anterior con todos tus cambios aplicados en vivo.',
          'Closing Settings takes you straight back to your previous module with all changes applied live.'
        ),
        prepare: () => ensureSettingsSection('general'),
      },
    ];
  }

  return [];
}

// ============================================================================
// MOTOR DRIVER.JS CON TRANSICIONES ASYNC DETERMINISTAS Y TECLADO COMPLETO
// ============================================================================

export function stopActiveTour() {
  if (typeof _activeTourCleanup === 'function') {
    const fn = _activeTourCleanup;
    _activeTourCleanup = null;
    fn();
  }
}

export async function runSpotlightTour({
  tourId = 'core',
  steps = [],
  startIndex = 0,
  onStepChange = null,
  onComplete = null,
  onExit = null,
} = {}) {
  stopActiveTour();
  if (!Array.isArray(steps) || steps.length === 0) return false;

  const driverFactory = window.driver?.js?.driver;
  if (typeof driverFactory !== 'function') {
    return false;
  }

  const initialIdx = Math.max(0, Math.min(steps.length - 1, Number(startIndex) || 0));
  let currentIdx = initialIdx;
  let isTransitioning = false;
  let destroyed = false;
  let completedByUser = false;

  if (typeof window !== 'undefined') {
    window.__apexTourActive = true;
  }

  // Preparar el paso inicial UNA sola vez antes de levantar Driver.js para cero flash ni saltos rotos
  const firstEl = await prepareAndWaitTarget(steps[initialIdx]);

  const driverSteps = steps.map((st, idx) => ({
    element: idx === initialIdx ? firstEl || undefined : undefined,
    _apexStep: st,
    _apexTargetFound: idx === initialIdx ? Boolean(firstEl) : false,
    popover: {
      title: st.title,
      description: st.body,
      side: st.side || 'bottom',
      align: 'center',
    },
  }));

  let driverObj = null;

  const finalizeAndCloseTour = () => {
    if (destroyed) return;
    completedByUser = true;
    try {
      driverObj?.destroy?.();
    } catch {}
  };

  const advanceToIndex = async (targetIdx) => {
    if (destroyed || isTransitioning || !driverObj) return;
    if (targetIdx < 0) return;
    if (targetIdx >= steps.length) {
      finalizeAndCloseTour();
      return;
    }
    isTransitioning = true;
    try {
      const stepSpec = steps[targetIdx];
      const foundEl = await prepareAndWaitTarget(stepSpec);
      if (destroyed) return;
      driverSteps[targetIdx].element = foundEl || undefined;
      driverSteps[targetIdx]._apexTargetFound = Boolean(foundEl);
      currentIdx = targetIdx;
      onStepChange?.(currentIdx);
      driverObj.moveTo(targetIdx);
    } finally {
      isTransitioning = false;
    }
  };

  const onKeyDown = (ev) => {
    if (destroyed || !driverObj?.isActive?.()) return;
    if (ev.key === 'ArrowRight') {
      ev.preventDefault();
      ev.stopPropagation();
      if (!driverObj.hasNextStep() || currentIdx >= steps.length - 1) {
        finalizeAndCloseTour();
        return;
      }
      void advanceToIndex(currentIdx + 1);
    } else if (ev.key === 'ArrowLeft') {
      ev.preventDefault();
      ev.stopPropagation();
      if (currentIdx > 0) void advanceToIndex(currentIdx - 1);
    } else if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      driverObj.destroy();
    }
  };

  const cleanupListeners = () => {
    document.removeEventListener('keydown', onKeyDown, true);
    if (typeof window !== 'undefined') {
      window.__apexTourActive = false;
      window.__apexTourNavigating = false;
    }
  };

  driverObj = driverFactory({
    animate: Motion.getLevel() !== 'off',
    smoothScroll: false,
    allowClose: true,
    allowKeyboardControl: false,
    overlayColor: document.body.classList.contains('theme-paper') || document.body.classList.contains('theme-daylight') ? '#181e1c' : '#05070e',
    overlayOpacity: 0.72,
    stagePadding: 10,
    stageRadius: 16,
    popoverClass: 'apex-driver-popover',
    showProgress: true,
    progressText: tr('Paso {{current}} de {{total}}', 'Step {{current}} of {{total}}'),
    nextBtnText: tr('Siguiente →', 'Next →'),
    prevBtnText: tr('← Anterior', '← Back'),
    doneBtnText: tr('Finalizar ✓', 'Finish ✓'),
    steps: driverSteps,
    onNextClick: () => {
      if (destroyed || isTransitioning) return;
      if (!driverObj?.hasNextStep?.() || currentIdx >= steps.length - 1) {
        finalizeAndCloseTour();
        return;
      }
      void advanceToIndex(currentIdx + 1);
    },
    onPrevClick: () => {
      if (destroyed || isTransitioning) return;
      if (currentIdx > 0) void advanceToIndex(currentIdx - 1);
    },
    onCloseClick: () => {
      driverObj.destroy();
    },
    onDestroyStarted: () => {
      if (!driverObj?.hasNextStep?.() || currentIdx >= steps.length - 1) {
        completedByUser = true;
      }
      if (!destroyed) {
        driverObj.destroy();
      }
    },
    onPopoverRender: (popover, { state }) => {
      const idx = typeof state?.activeIndex === 'number' ? state.activeIndex : currentIdx;
      const dStep = driverSteps[idx];
      const spec = dStep?._apexStep || steps[idx];
      const wrapper = popover?.wrapper;
      if (wrapper && spec) {
        wrapper.setAttribute('data-tour-popover', '1');
        wrapper.setAttribute('data-tour-engine', 'driver.js');
        wrapper.setAttribute('data-tour-id', tourId);
        wrapper.setAttribute('data-tour-step-id', spec.id || String(idx));
        wrapper.setAttribute('data-tour-target-found', dStep?._apexTargetFound ? '1' : '0');
      }
      if (popover?.progress) {
        popover.progress.setAttribute('data-tour-counter', '1');
      }
      if (popover?.title && spec?.moduleLabel) {
        const existingBadge = popover.wrapper.querySelector('[data-tour-module-kicker="1"]');
        if (existingBadge) existingBadge.remove();
        const kicker = h('div', { class: 'apex-driver-kicker', 'data-tour-module-kicker': '1' }, spec.moduleLabel);
        popover.title.parentNode?.insertBefore(kicker, popover.title);
      }
      if (popover?.footer) {
        const oldHint = popover.footer.querySelector('[data-tour-kbd-hint="1"]');
        if (oldHint) oldHint.remove();
        const kbdHint = h(
          'div',
          { class: 'tour-kbd-hint apex-driver-kbd-hint', 'data-tour-kbd-hint': '1' },
          tr('← → Navegar · Esc Salir', '← → Navigate · Esc Exit')
        );
        popover.footer.appendChild(kbdHint);
      }
    },
    onDestroyed: () => {
      if (destroyed) return;
      destroyed = true;
      cleanupListeners();
      if (_activeTourCleanup) _activeTourCleanup = null;
      if (completedByUser) {
        void onComplete?.();
      } else {
        void onExit?.(currentIdx);
      }
    },
  });

  document.addEventListener('keydown', onKeyDown, true);

  _activeTourCleanup = () => {
    if (destroyed) return;
    destroyed = true;
    cleanupListeners();
    try {
      driverObj?.destroy?.();
    } catch {}
  };

  onStepChange?.(currentIdx);
  driverObj.drive(initialIdx);
  return true;
}

// ============================================================================
// APIs públicas: Tour Núcleo y Tours Completos por Módulo
// ============================================================================

export async function startCoreTour({ force = false, onFinish = null } = {}) {
  await ensureHubSolarView();
  const prog = getTourProgress();
  const startIndex = force ? 0 : prog.core_done ? 0 : prog.core_step;
  return runSpotlightTour({
    tourId: 'core',
    steps: getCoreTourSteps(),
    startIndex,
    onStepChange: (i) => {
      void saveTourProgress({ core_step: i });
    },
    onExit: (i) => {
      void saveTourProgress({ core_step: i });
    },
    onComplete: async () => {
      await saveTourProgress({ core_done: true, tour_completed: true, core_step: 0 });
      onFinish?.();
    },
  });
}

export async function startModuleMiniTour(modId, { force = false } = {}) {
  if (!modId) return false;
  if (modId !== 'settings' && !isModuleEnabled(modId)) return false;
  const prog = getTourProgress();
  if (!force && prog.modules_done?.[modId]) return false;
  const steps = getModuleMiniTourSteps(modId);
  if (!steps.length) return false;
  return runSpotlightTour({
    tourId: `module:${modId}`,
    steps,
    startIndex: 0,
    onExit: async () => {
      await saveTourProgress({ modules_done: { [modId]: true } });
    },
    onComplete: async () => {
      await saveTourProgress({ modules_done: { [modId]: true } });
    },
  });
}

export async function maybeStartModuleMiniTour(modId) {
  const prefs = getUiPrefs();
  const prog = getTourProgress();
  if (!prog.core_done) return false;
  if (prefs.onboarding_profile?.tutorial_hint_dismissed && !prog.core_done) return false;
  return startModuleMiniTour(modId, { force: false });
}
