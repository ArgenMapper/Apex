/**
 * AEGIS // OS — Orquestador Super-App Launcher (sin pestañas tipo navegador).
 * Zonas: Backdrop Temático SVG + Topbar Ligero (#os-topbar) + Sidebar Contextual (#left-sidebar, oculto en Hub) + Lienzo (#viewport).
 */

import { clear, h, hub3dIconSvg, area3dIconSvg, layout3dIconSvg, iconSvg, sanitizeUrl, svg, withPreservedScroll } from './dom.js';
import Motion from './core/motion.js';
import { lucideIcon } from './components/capsule-list.js';
import { initLottieEngine, lottieIcon, pruneDetachedLottieIcons, resolveLottieKeyForSemanticIcon } from './components/lottie-icon.js';
import { installSafeSelectEngine } from './components/safe-select.js';
import { hydrateArHolidaysList } from './modules/finances/calendar-math.js';
import { renderBentoHub } from './modules/hub-bento.js';
import { initUsageTracker, notifyUsageModuleChanged } from './core/usage-tracker.js';
import { openContactsDrawer } from './components/contacts-drawer.js';
import { openUnifiedCalendarModal } from './modules/unified-calendar.js';
import { openUnifiedArchiveModal } from './modules/unified-archive.js';
import {
  getOppositePolarityTheme,
  rememberThemePolarity,
  runThemeWaveTransition,
} from './core/theme-transition.js';
import { initAutoLockGuard } from './modules/security-ui.js';
import {
  animateCountUpTree,
  attachInteractive3dTilt,
  attachLiveTelemetryEffects,
  computeO2Saturation,
  mountParticleMorph,
} from './components/kinetics.js';
import { loadMediaTrackerItems, saveMediaTrackerItems } from './modules/atlas.js';
import {
  callOpenSubApp,
  callPickAndSaveMedia,
  callPreloadSubApp,
  callReadMediaCropDataUrl,
  callSaveMediaFile,
  callSetWindowTheme,
  callToggleFullscreen,
  callToggleSubApp,
  callWindow,
  resolveMediaSrc,
} from './bridge-client.js';
import {
  ANIMATION_MODES,
  APP_MODULES,
  BRANCH_THEMES,
  PLAYER_EMBLEMS,
  RPG_FIXED_LEVEL_TIERS,
  SUPER_APPS,
  THEMES,
  applyAnimations,
  applyTheme,
  applyUiPrefs,
  bus,
  computeProfileTitles,
  computeStrategyTelemetry,
  dispatchAction,
  formatCents,
  getAppLanguage,
  getAttributeLabel,
  getEquippedTitleMeta,
  getGeneralAppStreakDays,
  getGlobalLevelProgress,
  getHubPrimaryModule,
  getModuleCatalog,
  getSuperAppById,
  getSuperAppIdForView,
  getThemeMeta,
  getUiPrefs,
  getVisibleSuperApps,
  initializeStore,
  isBentoLayout,
  isDirectorLayout,
  isDockLayout,
  isModuleEnabled,
  isProMode,
  loadLastOpenedModule,
  parseMoneyInputToCents,
  performRedo,
  performUndo,
  registerSuperApp,
  saveLastOpenedModule,
  setAppMode,
  setHubPrimaryModule,
  setModuleEnabled,
  setUiLayout,
  store,
  t,
  term,
  togglePrivacyMode,
} from './state.js';
import { closeContextMenu, openContextMenu } from './components/contextmenu.js';
import { hideTooltip } from './components/tooltip.js';
import { closeModal, isModalOpen, openModal } from './components/modal.js';
import { setToastUndoHandler, showToast } from './components/toast.js';
import { attachHelpTooltip, closeHelpPopover, openHelpModal, buildHelpQBtn as buildSharedHelpQBtn } from './components/help.js';
import { openOperatorEditModal as openProfileModalV2 } from './components/profile-modal.js';

// ============================================================================
// Carga diferida (Lazy Loading) de Módulos Pesados para Arranque Rápido y menor RAM
// ============================================================================
const _moduleLoadPromises = new Map();
const _loadedModules = new Map();

function loadFeatureModule(key, importer) {
  if (_loadedModules.has(key)) return Promise.resolve(_loadedModules.get(key));
  if (!_moduleLoadPromises.has(key)) {
    const promise = importer()
      .then((mod) => {
        _loadedModules.set(key, mod);
        return mod;
      })
      .catch((err) => {
        _moduleLoadPromises.delete(key);
        throw err;
      });
    _moduleLoadPromises.set(key, promise);
  }
  return _moduleLoadPromises.get(key);
}

const loadCommandModule = () => loadFeatureModule('command', () => import('./modules/command.js'));
const loadArchiveModule = () => loadFeatureModule('archive', () => import('./modules/unified-archive.js'));
const loadStrataHubModule = () => loadFeatureModule('strata-hub', () => import('./modules/strata-hub.js'));
const loadMissionsModule = () => loadFeatureModule('missions', () => import('./modules/missions.js'));
const loadTreasuryModule = () => loadFeatureModule('treasury', () => import('./modules/treasury.js'));
const loadCodexModule = () => {
  if (store.paths?.wiki_installed === false) {
    promptInstallOptionalModule('wiki');
    return Promise.resolve(null);
  }
  return loadFeatureModule('codex', () => import('./modules/codex.js'));
};
const loadSettingsModule = () => loadFeatureModule('settings', () => import('./modules/settings.js'));
const loadTutorialModule = () => loadFeatureModule('tutorial', () => import('./modules/tutorial.js'));
const loadOnboardingModule = () => loadFeatureModule('onboarding', () => import('./modules/onboarding.js'));
const loadTourModule = () => loadFeatureModule('tour', () => import('./modules/tour.js'));

function launchApexOnboardingWizard({ force = false, startStep = null } = {}) {
  void loadOnboardingModule().then((m) =>
    m.openOnboardingWizard({
      force,
      startStep,
      onRefreshShell: () => {
        buildTopbar();
        buildLeftSidebar();
        void renderActiveViewport({ preserveScroll: false });
      },
      onStartTour: () => {
        void loadTourModule().then((tm) => tm.startCoreTour({ force: true }));
      },
      onOpenCloudLogin: () => {
        navigateToView('settings');
      },
    })
  );
}

function launchApexInteractiveTour({ force = true, moduleId = '' } = {}) {
  void loadTourModule().then((tm) => {
    const activeApp = String(document.body?.dataset?.activeApp || '');
    const rawTarget = moduleId || (activeApp && activeApp !== 'hub' && activeApp !== 'settings' ? activeApp : '');
    const targetMod = rawTarget === 'hub' ? '' : rawTarget;
    if (targetMod) {
      void tm.startModuleMiniTour(targetMod, { force: true });
    } else {
      void tm.startCoreTour({ force: true });
    }
  });
}

if (typeof window !== 'undefined') {
  window.__aegisOpenOnboarding = (opts = {}) => launchApexOnboardingWizard(opts);
  window.__aegisStartTour = (opts = {}) => launchApexInteractiveTour(opts);
}
const loadAtlasModule = () => loadFeatureModule('atlas', () => import('./modules/atlas.js'));

const ENTITY_TYPE_LABELS_MAP = Object.freeze({
  character: 'Personaje',
  faction: 'Club / Organización',
  location: 'Lugar',
  lore: 'Concepto',
  event: 'Proyecto / Hito',
});

function getActiveCampaignLocal(campaignIdOverride = null) {
  const camps = store.commandState?.campaigns;
  if (!camps || !Array.isArray(camps.items)) return null;
  const items = camps.items.filter((c) => !c.deleted_at);
  if (campaignIdOverride) {
    const found = items.find((c) => c.id === campaignIdOverride);
    if (found) return found;
  }
  return items.find((c) => c.id === camps.active_campaign_id) || items[0] || null;
}

function getActiveEntitiesLocal() {
  if (!store.activeCodex || !Array.isArray(store.activeCodex.entities)) return [];
  return store.activeCodex.entities.filter((e) => !e.deleted_at);
}

// ============================================================================
// Registro Modular Extensible de Renderers (Super-Apps + Vistas)
// ============================================================================
const MODULE_RENDERERS = new Map([
  ['hub', renderHubModule],
]);

const LAZY_VIEW_SPECS = new Map([
  ['today', { moduleKey: 'command', loader: loadCommandModule, render: (m, vp, p) => m.renderCommandModule(vp, p) }],
  ['command', { moduleKey: 'command', loader: loadCommandModule, render: (m, vp, p) => m.renderCommandModule(vp, p) }],
  ['habits', { moduleKey: 'command', loader: loadCommandModule, render: (m, vp, p) => m.renderHabitsModule(vp, p) }],
  ['growth-contacts', { moduleKey: 'command', loader: loadCommandModule, render: (m, vp, p) => m.renderContactsModule(vp, p) }],
  ['growth-calendar', { moduleKey: 'command', loader: loadCommandModule, render: (m, vp, p) => m.renderGrowthCalendar(vp, p) }],
  ['growth-workspace', { moduleKey: 'command', loader: loadCommandModule, render: (m, vp, p) => m.renderContactsModule(vp, p) }],
  ['growth-cv', { moduleKey: 'cv', loader: () => import('./modules/growth/cv-builder.js'), render: (m, vp, p) => m.renderCvStudioModule(vp, p) }],
  ['missions', { moduleKey: 'missions', loader: loadMissionsModule, render: (m, vp, p) => m.renderMissionsModule(vp, p) }],
  [
    'treasury',
    {
      moduleKey: 'treasury',
      loader: loadTreasuryModule,
      render: (m, vp, p) => m.renderTreasuryModule(vp, p),
    },
  ],
  [
    'shop',
    {
      moduleKey: 'treasury',
      loader: loadTreasuryModule,
      render: (m, vp, p) => m.renderTreasuryModule(vp, { ...p, subTab: 'shop' }),
    },
  ],
  ['codex-index', { moduleKey: 'codex', loader: loadCodexModule, render: (m, vp, p) => m.renderCodexModule(vp, p) }],
  ['codex-entity', { moduleKey: 'codex', loader: loadCodexModule, render: (m, vp, p) => m.renderCodexModule(vp, p) }],
  ['codex', { moduleKey: 'codex', loader: loadCodexModule, render: (m, vp, p) => m.renderCodexModule(vp, p) }],
  ['strata-hub', { moduleKey: 'strata-hub', loader: loadStrataHubModule, render: (m, vp, p) => m.renderStrataHubModule(vp, p) }],
  ['atlas', { moduleKey: 'atlas', loader: loadAtlasModule, render: (m, vp, p) => m.renderAtlasModule(vp, p) }],
  ['archive', { moduleKey: 'archive', loader: loadArchiveModule, render: (m, vp, p) => m.renderArchiveModule(vp, p) }],
  ['settings', { moduleKey: 'settings', loader: loadSettingsModule, render: (m, vp, p) => m.renderSettingsModule(vp, p) }],
]);

function isViewModuleLoaded(viewType) {
  if (viewType === 'hub' || MODULE_RENDERERS.has(viewType)) return true;
  const spec = LAZY_VIEW_SPECS.get(viewType);
  return !spec || _loadedModules.has(spec.moduleKey);
}

export { registerSuperApp };

export function registerModuleRenderer(key, renderFn) {
  if (typeof key === 'string' && typeof renderFn === 'function') {
    MODULE_RENDERERS.set(key, renderFn);
  }
}

// ============================================================================
// Router Single-App OS (sin pestañas tipo navegador, con memoria de scroll e historial)
// ============================================================================
let _activeRoute = {
  appId: 'hub',
  viewType: 'hub',
  viewId: 'hub',
  params: {},
};

let _settingsReturnTarget = null;

export function getSettingsReturnLabel() {
  if (_settingsReturnTarget?.type === 'subapp' && _settingsReturnTarget.app === 'strata') {
    return t('Volver a Strata', 'Back to Strata');
  }
  if (_settingsReturnTarget?.type === 'route') {
    const appId = _settingsReturnTarget.appId;
    if (appId === 'finance') return t('Volver a Finanzas', 'Back to Finance');
    if (appId === 'growth') return t('Volver a Desarrollo', 'Back to Growth');
    if (appId === 'wiki') return t('Volver a Wiki', 'Back to Wiki');
    if (appId === 'hub') return t('Volver al Hub', 'Back to Hub');
  }
  return t('Volver', 'Back');
}

export async function returnFromSettings() {
  const target = _settingsReturnTarget;
  _settingsReturnTarget = null;
  if (target && target.type === 'subapp' && target.app === 'strata') {
    try {
      const res = await callOpenSubApp('strata');
      if (res?.ok) return;
    } catch (_err) {
      // fallback al hub si falló abrir subapp
    }
    navigateToView('hub', {}, { viewId: 'hub', skipSplash: true, animate: true });
    return;
  }
  if (target && target.type === 'route' && target.viewType && target.viewType !== 'settings') {
    navigateToView(target.viewType, target.params || {}, {
      viewId: target.viewId || target.viewType,
      skipSplash: true,
      animate: true,
    });
    return;
  }
  navigateToView('hub', {}, { viewId: 'hub', skipSplash: true, animate: true });
}

const _viewScrollPositions = new Map();
const _navHistory = [];
let _navIndex = -1;
let _suppressHistoryPush = false;
let _appEnterTimer = 0;
let _splashRafId = 0;
let _splashFadeTimer = 0;
let _splashRemoveTimer = 0;
let _splashWorkTimer = 0;
let _splashStageTimers = [];
let _activeSplashEl = null;
let _lastWindowThemeSynced = '';

let _saveDotPill = null;
let _lastKnownDateStr = '';

function syncWindowTheme(themeId) {
  const resolved = getThemeMeta(themeId || store.config?.theme).id;
  if (resolved === _lastWindowThemeSynced) return;
  _lastWindowThemeSynced = resolved;
  void callSetWindowTheme(resolved);
}

function getAppSplashMeta(appId, custom = {}) {
  const pro = isProMode();
  if (appId === 'settings') {
    return {
      id: 'settings',
      crest: 'crest-settings',
      tone: 'tone-amber',
      appClass: 'app-settings',
      eyebrow: custom.fromSubApp ? 'FUSIÓN STRATA ↔ AEGIS' : 'SISTEMA CENTRAL AEGIS',
      name: custom.title || 'Ajustes y Estudio',
      subtitle:
        custom.subtitle ||
        (custom.fromSubApp
          ? 'Sincronizando temas globales, copias de seguridad e integraciones sin congelamientos…'
          : 'Temas cromáticos, modos de operación y copias locales'),
      stages: [
        [22, 'Liberando lienzo editorial de Strata…'],
        [54, 'Cargando preferencias globales y paleta de temas…'],
        [84, 'Verificando copias locales y módulos conectados…'],
        [100, 'Configuración lista'],
      ],
    };
  }
  if (appId === 'hub' || appId === 'dashboard') {
    return {
      id: 'hub',
      crest: 'crest-hub',
      tone: 'tone-cyan',
      appClass: 'app-growth',
      eyebrow: custom.fromSubApp ? t('REGRESO DESDE STRATA', 'RETURNING FROM STRATA') : t('HUB CENTRAL AEGIS', 'AEGIS CENTRAL HUB'),
      name: custom.title || t('Hub Central AEGIS', 'AEGIS Central Hub'),
      subtitle: custom.subtitle || t('Sincronizando módulos operativos, finanzas, wiki y metas…', 'Syncing operational modules, finance, wiki, and goals…'),
      stages: [
        [25, t('Sincronizando estado de aplicaciones…', 'Syncing app state…')],
        [60, t('Recalculando indicadores del tablero…', 'Recalculating dashboard indicators…')],
        [88, t('Preparando tarjetas interactivas…', 'Preparing interactive cards…')],
        [100, t('Hub listo', 'Hub ready')],
      ],
    };
  }
  if (appId === 'strata') {
    return {
      id: 'strata',
      crest: 'crest-wiki',
      tone: 'tone-indigo',
      appClass: 'app-wiki',
      eyebrow: t('ESTUDIO EDITORIAL INTEGRADO', 'INTEGRATED EDITORIAL STUDIO'),
      name: 'AEGIS Strata Studio',
      subtitle: t('Inicializando mesa de arquitectura, diccionario ortográfico y sistema de capas…', 'Initializing architecture board, spellchecker, and layer system…'),
      stages: [
        [20, t('Iniciando servidor editorial local…', 'Starting local editorial server…')],
        [52, t('Cargando diccionario inteligente y modos Atelier / Bento…', 'Loading smart dictionary and Atelier / Bento modes…')],
        [86, t('Sincronizando tema activo de Apex y proyectos recientes…', 'Syncing active AEGIS theme and recent projects…')],
        [100, t('Estudio listo para escribir', 'Studio ready to write')],
      ],
    };
  }
  const app = getSuperAppById(appId);
  const coreAppClasses = new Set(['growth', 'finance', 'entertainment', 'wiki']);
  const name = app ? (pro ? app.proLabel : app.rpgLabel) : 'AEGIS';
  return {
    id: appId,
    crest: app?.crest || app?.icon || 'crest-hub',
    tone: app?.tone || 'tone-cyan',
    appClass: coreAppClasses.has(appId) ? `app-${appId}` : 'app-custom',
    eyebrow: t('APLICACIÓN AEGIS', 'AEGIS APPLICATION'),
    name,
    subtitle: app ? (pro ? app.proDesc || '' : app.rpgDesc || '') : t('Preparando espacio de trabajo…', 'Preparing workspace…'),
    stages: [
      [24, t(`Inicializando módulo ${name}…`, `Initializing ${name} module…`)],
      [58, t('Pre-renderizando tarjetas, métricas y vistas…', 'Pre-rendering cards, metrics, and views…')],
      [88, t('Aplicando animaciones y esquema cromático…', 'Applying animations and color scheme…')],
      [100, t(`${name} listo`, `${name} ready`)],
    ],
  };
}

function clearAppSplash() {
  if (_splashRafId) {
    window.cancelAnimationFrame(_splashRafId);
    _splashRafId = 0;
  }
  if (_splashFadeTimer) {
    window.clearTimeout(_splashFadeTimer);
    _splashFadeTimer = 0;
  }
  if (_splashRemoveTimer) {
    window.clearTimeout(_splashRemoveTimer);
    _splashRemoveTimer = 0;
  }
  if (_splashWorkTimer) {
    window.clearTimeout(_splashWorkTimer);
    _splashWorkTimer = 0;
  }
  for (const tid of _splashStageTimers) {
    window.clearTimeout(tid);
  }
  _splashStageTimers = [];
  if (_activeSplashEl && _activeSplashEl.parentNode) {
    _activeSplashEl.remove();
  }
  _activeSplashEl = null;
  document.querySelectorAll('.app-splash-overlay').forEach((el) => el.remove());
}

function finishAppSplashNow(overlay, onBeforeLeave = null) {
  if (!overlay || _activeSplashEl !== overlay) return;
  if (_splashRafId) {
    window.cancelAnimationFrame(_splashRafId);
    _splashRafId = 0;
  }
  if (_splashFadeTimer) {
    window.clearTimeout(_splashFadeTimer);
    _splashFadeTimer = 0;
  }
  if (_splashRemoveTimer) {
    window.clearTimeout(_splashRemoveTimer);
    _splashRemoveTimer = 0;
  }
  for (const tid of _splashStageTimers) {
    window.clearTimeout(tid);
  }
  _splashStageTimers = [];

  const fillEl = overlay.querySelector('.app-splash-fill');
  const pctEl = overlay.querySelector('.app-splash-pct');
  const stageEl = overlay.querySelector('.app-splash-stage');
  if (fillEl) {
    fillEl.style.transition = 'none';
    fillEl.style.transform = 'scaleX(1)';
  }
  if (pctEl) pctEl.textContent = '100%';
  if (stageEl && overlay._doneStageText) stageEl.textContent = overlay._doneStageText;

  const finalize = async () => {
    if (_activeSplashEl !== overlay) return;
    if (typeof onBeforeLeave === 'function') {
      try {
        await onBeforeLeave();
      } catch (err) {
        console.warn('Splash transition hook error:', err);
      }
    }
    if (_activeSplashEl !== overlay) return;
    const reduced = store.animations === 'reduced';
    const fadeMs = window.__aegisFastSplash === true ? 70 : reduced ? 100 : 210;
    overlay.classList.add('is-leaving');
    _splashRemoveTimer = window.setTimeout(() => {
      if (overlay.parentNode) {
        overlay.remove();
      }
      if (_activeSplashEl === overlay) {
        _activeSplashEl = null;
      }
    }, fadeMs);
  };
  void finalize();
}

function mountAppSplashOverlay(appId, options = {}) {
  if (!appId || !document.body) return null;
  if ((appId === 'hub' || appId === 'dashboard') && !options.force) return null;
  if (getUiPrefs().splash_speed === 'off' && window.__aegisFastSplash !== true && !options.forceSplash) {
    clearAppSplash();
    return null;
  }
  clearAppSplash();

  const meta = getAppSplashMeta(appId, options);
  const stages = Array.isArray(meta.stages) && meta.stages.length ? meta.stages : [[100, 'Listo']];
  const fillEl = h('div', { class: 'app-splash-fill', style: 'transform: scaleX(0); transition: none;' });
  const stageEl = h('span', { class: 'app-splash-stage' }, stages[0][1]);
  const pctEl = h('span', { class: 'app-splash-pct' }, '0%');
  const skipBtn = h(
    'button',
    {
      type: 'button',
      class: 'app-splash-skip-btn',
      hidden: true,
    },
    'Continuar ahora ↵'
  );

  const overlay = h(
    'div',
    {
      class: `app-splash-overlay ${meta.appClass} ${meta.tone}${options.immediate ? ' is-immediate' : ''}`,
      dataset: { appId: meta.id },
      role: 'status',
      'aria-live': 'polite',
      'aria-label': `Cargando ${meta.name}`,
    },
    h(
      'div',
      { class: `app-splash-card ${meta.appClass} ${meta.tone}` },
      h('div', { class: 'app-splash-eyebrow' }, meta.eyebrow || 'AEGIS // TERMINAL'),
      h('div', { class: `app-splash-crest ${meta.tone}` }, iconSvg(meta.crest, 42)),
      h('div', { class: 'app-splash-title' }, meta.name),
      meta.subtitle ? h('div', { class: 'app-splash-sub' }, meta.subtitle) : null,
      h('div', { class: 'app-splash-stage-row' }, stageEl, pctEl),
      h('div', { class: 'app-splash-bar', 'aria-hidden': 'true' }, fillEl),
      skipBtn
    )
  );
  overlay._splashMeta = meta;
  overlay._doneStageText = stages[stages.length - 1][1];

  document.body.appendChild(overlay);
  _activeSplashEl = overlay;
  void overlay.offsetWidth;
  overlay.classList.add('is-active');
  return overlay;
}

const _warmedInternalApps = new Set(['hub', 'settings']);

function scheduleAppSplashDismiss(overlay, options = {}) {
  if (!overlay || _activeSplashEl !== overlay) return;
  const fast = window.__aegisFastSplash === true;
  const reduced = store.animations === 'reduced';
  const splashSpeed = getUiPrefs().splash_speed;

  if (!fast && splashSpeed === 'off' && !options.holdMs && !options.forceSplash) {
    finishAppSplashNow(overlay, options.onBeforeLeave);
    return;
  }

  const speedDuration = splashSpeed === 'normal' ? 220 : 140;
  const minVisualHold = fast ? 50 : reduced ? 60 : 90;
  const defaultHold = fast ? 60 : reduced ? 80 : speedDuration;
  const durationMs = Math.max(minVisualHold, Number(options.holdMs || defaultHold));
  const stages = overlay._splashMeta?.stages || [[30, 'Cargando…'], [70, 'Preparando vista…'], [100, 'Listo']];
  const fillEl = overlay.querySelector('.app-splash-fill');
  const stageEl = overlay.querySelector('.app-splash-stage');
  const pctEl = overlay.querySelector('.app-splash-pct');
  const skipBtn = overlay.querySelector('.app-splash-skip-btn');

  if (fillEl) {
    fillEl.style.transition = 'none';
  }

  if (skipBtn) {
    skipBtn.addEventListener('click', () => finishAppSplashNow(overlay, options.onBeforeLeave), { once: true });
    if (!fast && durationMs >= 1200) {
      _splashStageTimers.push(
        window.setTimeout(() => {
          if (_activeSplashEl !== overlay) return;
          skipBtn.hidden = false;
          skipBtn.classList.add('is-ready');
        }, Math.round(durationMs * 0.45))
      );
    }
  }

  let startTs = 0;
  let lastStageIdx = -1;
  const waitPromise = options.waitForPromise && typeof options.waitForPromise.then === 'function' ? options.waitForPromise : null;
  let asyncSettled = !waitPromise;
  if (waitPromise) {
    Promise.resolve(waitPromise).finally(() => {
      asyncSettled = true;
    });
  }

  const tick = (nowTs) => {
    if (_activeSplashEl !== overlay) {
      _splashRafId = 0;
      return;
    }
    if (!startTs) startTs = nowTs;
    const elapsed = Math.max(0, nowTs - startTs);
    const rawT = Math.min(1, elapsed / durationMs);
    const visualT = !asyncSettled && rawT >= 0.88 ? 0.88 + Math.min(0.08, (elapsed - durationMs * 0.88) / 8000) : rawT;
    const eased = 1 - Math.pow(1 - visualT, 3);

    if (fillEl) {
      fillEl.style.transform = `scaleX(${eased.toFixed(4)})`;
    }
    if (pctEl) {
      pctEl.textContent = `${Math.min(asyncSettled ? 100 : 96, Math.round(eased * 100))}%`;
    }
    if (stageEl && stages.length > 0) {
      const stageIdx = Math.min(stages.length - 1, Math.floor(visualT * stages.length));
      if (stageIdx !== lastStageIdx) {
        lastStageIdx = stageIdx;
        stageEl.textContent = stages[stageIdx][1];
      }
    }

    if (rawT < 1 || !asyncSettled) {
      _splashRafId = window.requestAnimationFrame(tick);
    } else {
      _splashRafId = 0;
      finishAppSplashNow(overlay, options.onBeforeLeave);
    }
  };

  _splashRafId = window.requestAnimationFrame(tick);
}

function currentLocalDateStr(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function moduleKeyForViewType(viewType) {
  switch (viewType) {
    case 'hub':
      return 'hub';
    case 'today':
    case 'command':
    case 'habits':
    case 'growth-contacts':
    case 'growth-calendar':
    case 'growth-workspace':
      return 'command';
    case 'growth-cv':
      return 'cv';
    case 'missions':
      return 'missions';
    case 'treasury':
    case 'shop':
      return 'treasury';
    case 'codex-index':
    case 'codex-entity':
    case 'codex':
      return 'codex';
    case 'archive':
    case 'archive-years':
      return 'archive';
    case 'settings':
      return 'settings';
    default: {
      const custom = APP_MODULES.find((m) => m.viewType === viewType || m.id === viewType);
      return custom ? custom.id : 'hub';
    }
  }
}

function routeKeyFor(route) {
  if (!route) return 'hub';
  const p = route.params || {};
  if (route.viewType === 'treasury') return `treasury:${p.subTab || 'wallet'}`;
  if (route.viewType === 'codex-index') return `codex-index:${p.viewMode || 'index'}:${p.codexSlug || ''}`;
  if (route.viewType === 'codex-entity') return `codex-entity:${p.entityId || ''}`;
  if (route.viewType === 'missions') return `missions:${p.campaignId || ''}`;
  return route.viewType || 'hub';
}

function routeMatches(a, b) {
  return routeKeyFor(a) === routeKeyFor(b);
}

function shallowParamsEqual(a, b) {
  const pa = a && typeof a === 'object' ? a : {};
  const pb = b && typeof b === 'object' ? b : {};
  const keysA = Object.keys(pa).filter((k) => pa[k] !== undefined && pa[k] !== '');
  const keysB = Object.keys(pb).filter((k) => pb[k] !== undefined && pb[k] !== '');
  if (keysA.length !== keysB.length) return false;
  return keysA.every((k) => pa[k] === pb[k]);
}

const VIEW_SCROLL_SELECTOR =
  '.settings-u-main, .hub-bento-scroll, .hub-carbon-scroll, .view-scroll, .editorial-scroll, .hub-os-home, .media-stage, .atlas-stage, .bg-stage, .arch-scroll, .archive-scroll, .strata-home-main, .fin-shell-body, .fin-content-scroll';

function captureCurrentViewScroll() {
  const viewport = document.getElementById('viewport');
  if (!viewport) return;
  const scroller = viewport.querySelector(VIEW_SCROLL_SELECTOR) || viewport;
  const top = scroller.scrollTop || viewport.scrollTop || 0;
  const left = scroller.scrollLeft || viewport.scrollLeft || 0;
  _viewScrollPositions.set(routeKeyFor(_activeRoute), { top, left });
}

function restoreViewScroll(key) {
  const viewport = document.getElementById('viewport');
  if (!viewport || !key) return;
  const saved = _viewScrollPositions.get(key);
  if (!saved) return;
  const apply = () => {
    const scroller = viewport.querySelector(VIEW_SCROLL_SELECTOR) || viewport;
    scroller.scrollTop = saved.top;
    scroller.scrollLeft = saved.left;
  };
  apply();
  window.requestAnimationFrame(() => {
    apply();
    window.requestAnimationFrame(apply);
  });
}

function triggerAppEnterTransition(shouldAnimate) {
  if (!shouldAnimate || store.animations === 'reduced') return;
  if (document.body?.classList.contains('is-reactive-update')) return;
  const viewport = document.getElementById('viewport');
  const sidebar = document.getElementById('left-sidebar');
  if (viewport) {
    viewport.classList.add('is-app-entering');
  }
  if (sidebar && !sidebar.hidden) {
    sidebar.classList.add('is-app-entering');
  }
  if (_appEnterTimer) {
    window.clearTimeout(_appEnterTimer);
  }
  _appEnterTimer = window.setTimeout(() => {
    if (viewport) viewport.classList.remove('is-app-entering');
    if (sidebar) sidebar.classList.remove('is-app-entering');
  }, 260);
}

function recordHistoryEntry(route) {
  if (_suppressHistoryPush || !route) return;
  const snap = {
    appId: route.appId,
    viewType: route.viewType,
    viewId: route.viewId,
    params: structuredClone(route.params || {}),
  };
  const current = _navHistory[_navIndex];
  if (current && routeMatches(current, snap)) {
    return;
  }
  _navHistory.splice(_navIndex + 1);
  _navHistory.push(snap);
  if (_navHistory.length > 50) {
    _navHistory.shift();
  }
  _navIndex = _navHistory.length - 1;
}

function syncActiveAppAttributes(appId) {
  const shell = document.getElementById('app-shell');
  const sidebar = document.getElementById('left-sidebar');
  const isHub = appId === 'hub';
  const classicLayout = (getUiPrefs().ui_layout || 'bento') === 'standard';
  if (document.body) {
    document.body.dataset.activeApp = appId;
    document.body.dataset.superApp = appId;
  }
  if (shell) {
    shell.dataset.activeApp = appId;
    shell.classList.toggle('is-hub-home', isHub);
  }
  if (sidebar) {
    // En el Hub SIEMPRE mostramos el rail lateral compacto (estilo Dashboard Carbon).
    // Bento vs Clásica aplica únicamente dentro de cada módulo.
    const hideSidebar = isHub ? false : !classicLayout;
    sidebar.hidden = hideSidebar;
    sidebar.setAttribute('aria-hidden', hideSidebar ? 'true' : 'false');
  }
}

export function navigateToView(viewType, params = {}, options = {}) {
  Motion.notifyRouteChange(2500);
  closeHelpPopover();
  if (_splashWorkTimer) {
    window.clearTimeout(_splashWorkTimer);
    _splashWorkTimer = 0;
  }
  const cleanParams = params && typeof params === 'object' ? { ...params } : {};
  let nextType = viewType || 'hub';
  if (nextType === 'growth-contacts') {
    openContactsDrawer();
    return;
  }
  if (nextType === 'growth-calendar') {
    openUnifiedCalendarModal({
      context: 'growth',
      onNavigate: (modId, vId) => navigateToSuperApp(modId, vId),
    });
    return;
  }
  if (nextType === 'treasury' && cleanParams.movementsTab === 'calendar') {
    openUnifiedCalendarModal({
      context: 'finance',
      onNavigate: (modId, vId) => navigateToSuperApp(modId, vId),
    });
    return;
  }
  if (
    (nextType === 'codex-index' || nextType === 'codex-entity' || nextType === 'codex') &&
    store.paths?.wiki_installed === false
  ) {
    promptInstallOptionalModule('wiki');
    return;
  }
  if (isProMode() && ((nextType === 'treasury' && cleanParams.subTab === 'shop') || nextType === 'shop')) {
    nextType = 'treasury';
    cleanParams.subTab = 'wallet';
  }

  const prev = _activeRoute;
  const nextAppId = getSuperAppIdForView(nextType, cleanParams);
  const nextRoute = {
    appId: nextAppId,
    viewType: nextType,
    viewId: options.viewId || nextType,
    params: cleanParams,
  };

  const sameRoute = routeMatches(prev, nextRoute);
  const sameExactParams = sameRoute && shallowParamsEqual(prev.params, cleanParams);
  const prevAppId = prev.appId || 'hub';
  const switchedApp = prevAppId !== nextAppId;

  if (switchedApp && !window.__apexTourNavigating && (window.__apexTourActive || document.querySelector('[data-tour-overlay], .driver-overlay, [data-tour-popover="1"]'))) {
    document.querySelectorAll('[data-tour-overlay]').forEach((el) => el.remove());
    void loadTourModule().then((tm) => tm?.stopActiveTour?.()).catch(() => {});
  }

  let splashOverlay = null;
  const needsAsyncWarmup = switchedApp && !isViewModuleLoaded(nextType);
  if (
    store.ready &&
    options.skipSplash !== true &&
    (options.forceSplash === true || needsAsyncWarmup)
  ) {
    splashOverlay = mountAppSplashOverlay(nextAppId, {
      ...options,
      immediate: options.immediate === true || needsAsyncWarmup,
    });
  } else if (!options.preserveSplash) {
    clearAppSplash();
  }

  hideTooltip();
  closeContextMenu();

  // Si ya estamos en la misma ruta exacta y el lienzo ya está renderizado, evitar limpiar/reconstruir el DOM
  const viewportEl = document.getElementById('viewport');
  if (
    store.ready &&
    sameExactParams &&
    !options.forceRender &&
    viewportEl &&
    viewportEl.childElementCount > 0
  ) {
    if (nextType === 'hub' && typeof viewportEl._directorResetToPanorama === 'function') {
      viewportEl._directorResetToPanorama({ instant: true });
    }
    if (options.refreshChrome === true) {
      buildTopbar();
      buildLeftSidebar();
    }
    if (splashOverlay) clearAppSplash();
    return;
  }

  if (!sameRoute) {
    captureCurrentViewScroll();
    if (_loadedModules.has('codex') && prev.viewType === 'codex-index' && prev.params?.viewMode === 'graph') {
      _loadedModules.get('codex').cleanupCodexGraph?.();
    }
    // Al cambiar de super-app, liberar nodos/gráficos previos del lienzo antes de montar el nuevo módulo
    if (switchedApp && viewportEl) {
      clear(viewportEl);
    }
  }

  if (nextType === 'settings') {
    if (options.fromSubApp === 'strata' || cleanParams.fromSubApp === 'strata') {
      _settingsReturnTarget = { type: 'subapp', app: 'strata' };
    } else if (prev.viewType && prev.viewType !== 'settings') {
      _settingsReturnTarget = {
        type: 'route',
        appId: prev.appId || 'hub',
        viewType: prev.viewType,
        viewId: prev.viewId || prev.viewType,
        params: structuredClone(prev.params || {}),
      };
    }
  }

  _activeRoute = nextRoute;
  store.activeSuperApp = nextAppId;
  store.activeModule = moduleKeyForViewType(nextType);
  store.activeView = nextType;
  store.activeViewParams = cleanParams;
  notifyUsageModuleChanged(nextAppId);

  if (nextType === 'codex-entity' && cleanParams.entityId) {
    store.selectedCodexEntityId = cleanParams.entityId;
  }

  const commitViewRender = async () => {
    _warmedInternalApps.add(nextAppId);
    syncActiveAppAttributes(nextAppId);
    recordHistoryEntry(nextRoute);
    buildTopbar();
    buildLeftSidebar();
    if (!switchedApp || sameRoute) {
      await runWithReactiveUpdateGuard(() => renderActiveViewport({ preserveScroll: sameRoute }));
    } else {
      await renderActiveViewport({ preserveScroll: false });
    }
    if (!sameRoute) {
      restoreViewScroll(routeKeyFor(nextRoute));
      triggerAppEnterTransition(!splashOverlay && switchedApp && options.animate === true);
    }
    bus.emit('module.changed', {
      module: store.activeModule,
      appId: nextAppId,
      viewType: nextType,
      params: cleanParams,
    });
  };

  if (splashOverlay && window.__aegisFastSplash !== true) {
    const viewReadyPromise = new Promise((resolve) => {
      window.requestAnimationFrame(async () => {
        try {
          await commitViewRender();
        } finally {
          window.requestAnimationFrame(resolve);
        }
      });
    });
    scheduleAppSplashDismiss(splashOverlay, { ...options, waitForPromise: viewReadyPromise });
    return;
  }

  void commitViewRender().finally(() => {
    if (splashOverlay) {
      scheduleAppSplashDismiss(splashOverlay, options);
    }
  });
}

function goHistory(delta) {
  const nextIdx = _navIndex + delta;
  if (nextIdx < 0 || nextIdx >= _navHistory.length) return;
  _navIndex = nextIdx;
  const snap = _navHistory[_navIndex];
  _suppressHistoryPush = true;
  try {
    navigateToView(snap.viewType, snap.params || {}, { viewId: snap.viewId });
  } finally {
    _suppressHistoryPush = false;
  }
}

function promptInstallOptionalModule(appId, onDone = null, desiredEnable = true) {
  const catalog = getModuleCatalog();
  const meta = catalog.find((m) => m.id === appId) || {
    id: appId,
    label: appId === 'strata' ? 'Strata Studio' : appId,
    accent: '#8B5CF6',
    icon: 'layers',
  };

  if (desiredEnable === false) {
    void setModuleEnabled(appId, false).then(() => {
      buildTopbar();
      buildLeftSidebar();
      showToast(
        t(`${meta.label} desactivado. Tus datos se conservan intactos.`, `${meta.label} disabled. Your data stays safe.`),
        'info',
        2600
      );
      if (typeof onDone === 'function') onDone();
      else void renderActiveViewport({ preserveScroll: false });
    });
    return;
  }

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const ringSvg = document.createElementNS(SVG_NS, 'svg');
  ringSvg.setAttribute('viewBox', '0 0 88 88');
  ringSvg.setAttribute('width', '88');
  ringSvg.setAttribute('height', '88');
  ringSvg.setAttribute('class', 'vnext-activate-ring');
  const bgCircle = document.createElementNS(SVG_NS, 'circle');
  bgCircle.setAttribute('cx', '44');
  bgCircle.setAttribute('cy', '44');
  bgCircle.setAttribute('r', '38');
  bgCircle.setAttribute('class', 'vnext-activate-ring-bg');
  const fgCircle = document.createElementNS(SVG_NS, 'circle');
  fgCircle.setAttribute('cx', '44');
  fgCircle.setAttribute('cy', '44');
  fgCircle.setAttribute('r', '38');
  fgCircle.setAttribute('class', 'vnext-activate-ring-fg');
  const circumference = 2 * Math.PI * 38;
  fgCircle.style.strokeDasharray = `${circumference}`;
  fgCircle.style.strokeDashoffset = `${circumference}`;
  fgCircle.style.stroke = meta.accent;
  ringSvg.append(bgCircle, fgCircle);

  const badgeWrap = h(
    'div',
    {
      class: 'vnext-activate-orb is-grayscale',
      style: { '--mod-clr': meta.accent },
      'data-module-activate-orb': appId,
    },
    ringSvg,
    h('span', { class: 'vnext-activate-ico' }, lucideIcon(meta.icon || 'layers', 28))
  );

  const statusText = h(
    'p',
    { class: 'vnext-activate-status' },
    t(
      `${meta.label} figura como "No instalado". Activalo en 1 clic de forma 100% offline: si ya tenías información cargada, sigue intacta.`,
      `${meta.label} is currently "Not installed". Activate it in 1 click 100% offline — any existing data stays intact.`
    )
  );

  const installBtn = h(
    'button',
    {
      type: 'button',
      class: 'vnext-pill-btn is-accent',
      'data-module-activate-confirm': appId,
      onClick: async () => {
        installBtn.disabled = true;
        statusText.textContent = t(`Activando ${meta.label}…`, `Activating ${meta.label}…`);
        const isOff = Motion.getLevel() === 'off';
        if (isOff) {
          fgCircle.style.strokeDashoffset = '0';
          badgeWrap.classList.remove('is-grayscale');
        } else if (window.gsap) {
          await new Promise((resolve) => {
            window.gsap.to(fgCircle, {
              strokeDashoffset: 0,
              duration: 0.45,
              ease: 'power2.out',
              onComplete: resolve,
            });
          });
          badgeWrap.classList.remove('is-grayscale');
          await new Promise((r) => window.setTimeout(r, 140));
        } else {
          fgCircle.style.strokeDashoffset = '0';
          badgeWrap.classList.remove('is-grayscale');
        }

        // Si el binario externo falta físicamente (Strata/Wiki omitidos del Setup), ofrecer instalador como fallback
        if ((appId === 'strata' && store.paths?.strata_installed === false) || (appId === 'wiki' && store.paths?.wiki_installed === false)) {
          try {
            await dispatchAction('window.launch_setup', { component: appId }, { recordUndo: false });
          } catch {
            // ignore
          }
        }

        await setModuleEnabled(appId, true);
        closeModal();
        buildTopbar();
        buildLeftSidebar();
        showToast(t(`${meta.label} activado correctamente.`, `${meta.label} activated successfully.`), 'success', 2000);
        if (typeof onDone === 'function') onDone();
        else void renderActiveViewport({ preserveScroll: false });
      },
    },
    lucideIcon('check', 14),
    h('span', null, t('Instalar / Activar módulo', 'Install / Activate module'))
  );

  openModal({
    title: t(`${meta.label} — No instalado`, `${meta.label} — Not installed`),
    width: '440px',
    body: h(
      'div',
      { class: 'vnext-activate-card', 'data-module-activate-card': appId },
      badgeWrap,
      statusText,
      h(
        'div',
        { class: 'vnext-activate-actions' },
        h('button', { type: 'button', class: 'vnext-pill-btn', onClick: () => closeModal() }, t('Cancelar', 'Cancel')),
        installBtn
      )
    ),
  });
}

function openModulesQuickSheet() {
  const buildSheetBody = () => {
    const catalog = getModuleCatalog();
    const primary = getHubPrimaryModule();
    return h(
      'div',
      { class: 'vnext-mod-sheet', 'data-modules-catalog-sheet': '1' },
      h(
        'p',
        { class: 'sub-hint', style: { margin: '0 0 10px' } },
        t(
          'Activá o desactivá módulos al instante sin borrar tus datos. También podés elegir el planeta central del Hub Director.',
          'Toggle modules offline without deleting data, or pick the primary center planet for the Director Hub.'
        )
      ),
      h(
        'div',
        { class: 'vnext-mod-sheet-list' },
        ...catalog.map((m) =>
          h(
            'div',
            { class: `vnext-mod-sheet-row${m.enabled ? '' : ' is-disabled'}` },
            h('span', { class: 'vnext-mod-sheet-dot', style: { background: m.enabled ? m.accent : '#6F778A' } }),
            h(
              'div',
              { style: { flex: '1', minWidth: '0' } },
              h('strong', null, m.label),
              h('div', { class: 'sub-hint', style: { fontSize: '11px' } }, m.enabled ? t('Activo', 'Active') : t('No instalado (datos conservados)', 'Not installed (data kept)'))
            ),
            h(
              'button',
              {
                type: 'button',
                class: `vnext-pill-btn${primary === m.id ? ' is-active' : ''}`,
                title: t('Planeta principal en el Hub Director', 'Primary planet in Director Hub'),
                onClick: async () => {
                  await setHubPrimaryModule(m.id);
                  closeModal();
                  openModulesQuickSheet();
                  if (_activeRoute.viewType === 'hub') void renderActiveViewport({ preserveScroll: false });
                },
              },
              primary === m.id ? t('Principal', 'Primary') : t('Centrar', 'Center')
            ),
            h(
              'button',
              {
                type: 'button',
                class: `vnext-pill-btn${m.enabled ? '' : ' is-accent'}`,
                'data-mod-toggle-id': m.id,
                onClick: async () => {
                  await setModuleEnabled(m.id, !m.enabled);
                  buildTopbar();
                  buildLeftSidebar();
                            closeModal();
                  openModulesQuickSheet();
                  if (_activeRoute.viewType === 'hub') void renderActiveViewport({ preserveScroll: false });
                },
              },
              m.enabled ? t('Desactivar', 'Disable') : t('Activar', 'Activate')
            )
          )
        )
      ),
      h(
        'div',
        { style: { display: 'flex', justifyContent: 'space-between', marginTop: '14px' } },
        h(
          'button',
          {
            type: 'button',
            class: 'vnext-pill-btn',
            onClick: () => {
              closeModal();
              openProfileModalV2();
            },
          },
          lucideIcon('sparkles', 14),
          h('span', null, t('Editar perfil', 'Edit profile'))
        ),
        h('button', { type: 'button', class: 'vnext-pill-btn is-accent', onClick: () => closeModal() }, t('Listo', 'Done'))
      )
    );
  };

  openModal({
    title: t('Perfil y Catálogo de Módulos', 'Profile & Module Catalog'),
    width: '540px',
    body: buildSheetBody(),
  });
}

export function navigateToSuperApp(appId, viewId = null, extraParams = {}) {
  if (!appId || appId === 'hub') {
    navigateToView('hub', {}, { viewId: 'hub', animate: true });
    return;
  }
  if (appId === 'settings') {
    navigateToView('settings', {}, { viewId: 'settings', animate: true });
    return;
  }
  if (appId === 'wiki') {
    appId = 'strata';
    if (viewId === 'codex-graph') {
      viewId = 'strata-wiki';
      extraParams = { ...extraParams, viewMode: 'graph' };
    } else if (viewId === 'codex-timeline') {
      viewId = 'strata-wiki';
      extraParams = { ...extraParams, viewMode: 'timeline' };
    } else {
      viewId = 'strata-wiki';
    }
  }
  if (appId === 'strata' && (viewId === 'strata-graph' || viewId === 'strata-timeline')) {
    extraParams = { ...extraParams, viewMode: viewId === 'strata-graph' ? 'graph' : 'timeline' };
    viewId = 'strata-wiki';
  }
  if (appId === 'strata' && viewId === 'strata-editor') {
    const targetFilePath = String(extraParams?.filePath || store.activeStrataProject?.file_path || '').trim();
    const openEditorNow = async () => {
      try {
        const res = await dispatchAction('strata.editor.open', { file_path: targetFilePath }, { recordUndo: false, silent: true });
        if (res?.codex) {
          store.activeCodex = res.codex;
          if (Array.isArray(res.codex_list)) store.codexList = res.codex_list;
        }
        if (res?.file_path) {
          store.activeStrataProject = {
            ...(store.activeStrataProject || {}),
            file_path: res.file_path,
            file_name: res.file_name || '',
            title: res.title || store.activeStrataProject?.title || '',
            codex_slug: res.slug || '',
          };
        }
      } catch (err) {
        showToast(err?.message || 'No se pudo abrir el Editor de Strata.', 'error', 4200);
      }
    };
    const isAlreadyLive = Boolean(store.subAppSessions?.strata?.loaded);
    if (isAlreadyLive) {
      void openEditorNow();
      return;
    }
    const overlay = mountAppSplashOverlay('strata', { forceSplash: true, immediate: true });
    if (!overlay) {
      void openEditorNow();
      return;
    }
    const pctEl = overlay.querySelector('.app-splash-pct');
    const fillEl = overlay.querySelector('.app-splash-fill');
    if (pctEl) pctEl.textContent = '';
    if (fillEl) fillEl.style.transform = 'scaleX(0.65)';
    void openEditorNow().finally(() => clearAppSplash());
    return;
  }
  if (viewId === 'entertainment-watching') {
    viewId = 'entertainment-media';
    extraParams = { ...extraParams, subcat: 'watching_queue' };
  } else if (viewId === 'entertainment-favorites') {
    viewId = 'entertainment-media';
    extraParams = { ...extraParams, subcat: 'watched_fav' };
  }
  if (viewId === 'growth-contacts') {
    openContactsDrawer();
    return;
  }
  if (viewId === 'calendar' || viewId === 'growth-calendar') {
    openUnifiedCalendarModal({
      context: appId === 'finance' ? 'finance' : 'growth',
      onNavigate: (modId, vId) => navigateToSuperApp(modId, vId),
    });
    return;
  }
  if (!isModuleEnabled(appId)) {
    promptInstallOptionalModule(appId);
    return;
  }
  saveLastOpenedModule(appId);
  const app = getVisibleSuperApps().find((a) => a.id === appId) || getSuperAppById(appId);
  if (app && app.nativeSubApp) {
    const subAppId = app.nativeSubApp;
    const openSubAppDirect = async () => {
      try {
        const res = await callOpenSubApp(subAppId);
        if (!res?.ok) {
          showToast(res?.error || 'No se pudo abrir la aplicación embebida.', 'error', 4500);
        }
      } catch (err) {
        showToast(err?.message || 'No se pudo abrir Strata Studio.', 'error', 4500);
      }
    };
    const isAlreadyLive = Boolean(store.subAppSessions?.[subAppId]?.loaded);
    if (isAlreadyLive) {
      void openSubAppDirect();
      return;
    }
    const overlay = mountAppSplashOverlay(subAppId, { forceSplash: true, immediate: true });
    if (!overlay) {
      void openSubAppDirect();
      return;
    }
    const pctEl = overlay.querySelector('.app-splash-pct');
    const fillEl = overlay.querySelector('.app-splash-fill');
    if (pctEl) pctEl.textContent = '';
    if (fillEl) fillEl.style.transform = 'scaleX(0.65)';
    (async () => {
      try {
        const res = await callOpenSubApp(subAppId);
        if (res && !res.ok) {
          showToast(res.error || 'Strata Studio no está disponible en esta instalación.', 'info', 4000);
        }
      } catch (err) {
        showToast(err?.message || 'No se pudo abrir Strata Studio.', 'error', 4500);
      } finally {
        clearAppSplash();
      }
    })();
    return;
  }
  if (!app || !Array.isArray(app.views) || app.views.length === 0) {
    navigateToModule(appId);
    return;
  }
  const targetView =
    (viewId && app.views.find((v) => v.id === viewId)) ||
    app.views.find((v) => v.id === app.defaultViewId) ||
    app.views[0];
  if (!targetView) return;

  const vType = targetView.viewType || targetView.id;
  const mergedParams = { ...(targetView.params || {}), ...(extraParams && typeof extraParams === 'object' ? extraParams : {}) };
  if (vType === 'strata-editor') {
    const targetFilePath = String(mergedParams.filePath || store.activeStrataProject?.file_path || '').trim();
    const openEditorNow = async () => {
      try {
        const res = await dispatchAction('strata.editor.open', { file_path: targetFilePath }, { recordUndo: false, silent: true });
        if (res?.codex) {
          store.activeCodex = res.codex;
          if (Array.isArray(res.codex_list)) store.codexList = res.codex_list;
        }
        if (res?.file_path) {
          store.activeStrataProject = {
            ...(store.activeStrataProject || {}),
            file_path: res.file_path,
            file_name: res.file_name || '',
            title: res.title || store.activeStrataProject?.title || '',
            codex_slug: res.slug || '',
          };
        }
      } catch (err) {
        showToast(err?.message || 'No se pudo abrir el Editor de Strata.', 'error', 4200);
      }
    };
    const isAlreadyLive = Boolean(store.subAppSessions?.strata?.loaded);
    if (isAlreadyLive) {
      void openEditorNow();
      return;
    }
    const overlay = mountAppSplashOverlay('strata', { forceSplash: true, immediate: true });
    if (!overlay) {
      void openEditorNow();
      return;
    }
    const pctEl = overlay.querySelector('.app-splash-pct');
    const fillEl = overlay.querySelector('.app-splash-fill');
    if (pctEl) pctEl.textContent = '';
    if (fillEl) fillEl.style.transform = 'scaleX(0.65)';
    void openEditorNow().finally(() => clearAppSplash());
    return;
  }
  if (vType === 'missions') {
    const camp = getActiveCampaignLocal();
    navigateToView('missions', { ...mergedParams, campaignId: camp?.id }, { viewId: targetView.id });
  } else if (vType === 'codex-index') {
    const desiredPath = String(mergedParams.filePath || store.activeStrataProject?.file_path || '').trim();
    const bindSeq = (window.__aegisWikiBindSeq = (window.__aegisWikiBindSeq || 0) + 1);
    const expectedApp = _activeRoute?.appId || appId;
    const bindAndNavigate = async () => {
      try {
        const res = await dispatchAction('strata.wiki.bind', { file_path: desiredPath }, { recordUndo: false, silent: true });
        if (res?.codex) {
          store.activeCodex = res.codex;
          if (Array.isArray(res.codex_list)) store.codexList = res.codex_list;
          if (res.config) store.config = res.config;
        }
        if (res?.active_project) store.activeStrataProject = res.active_project;
        if (Array.isArray(res?.projects)) store.strataProjects = res.projects;
      } catch (_) {}
      if (window.__aegisWikiBindSeq !== bindSeq || (_activeRoute?.appId && _activeRoute.appId !== expectedApp)) {
        return;
      }
      navigateToView(
        'codex-index',
        { viewMode: 'index', ...mergedParams, codexSlug: store.activeCodex?.slug || '' },
        { viewId: targetView.id }
      );
    };
    void bindAndNavigate();
  } else {
    navigateToView(vType, mergedParams, { viewId: targetView.id });
  }
  // Disparar mini-tour del módulo la primera vez que entra tras completar el Tour Núcleo
  if (appId && ['finance', 'growth', 'entertainment', 'wiki', 'strata'].includes(appId)) {
    window.setTimeout(() => {
      if (_activeRoute?.appId !== appId) return;
      if (window.__apexTourActive) return;
      if (!document.querySelector('[data-onboarding-overlay="1"], .driver-overlay, [data-tour-popover="1"], [data-tour-overlay]')) {
        void loadTourModule().then((tm) => tm.maybeStartModuleMiniTour(appId));
      }
    }, 450);
  }
}

export function navigateToModule(moduleKey) {
  if (!moduleKey || moduleKey === 'hub') {
    navigateToView('hub', {}, { viewId: 'hub', animate: true });
    return;
  }
  if (SUPER_APPS.some((a) => a.id === moduleKey)) {
    navigateToSuperApp(moduleKey);
    return;
  }
  const mod = APP_MODULES.find((m) => m.id === moduleKey || m.route === moduleKey);
  if (!mod) return;
  if (isProMode() && mod.rpgOnly) {
    navigateToView('treasury', { subTab: 'wallet' });
    return;
  }
  const vType = mod.viewType || mod.id;
  if (vType === 'missions') {
    const camp = getActiveCampaignLocal();
    navigateToView('missions', { ...(mod.params || {}), campaignId: camp?.id });
  } else if (vType === 'codex-index') {
    navigateToView('codex-index', {
      viewMode: 'index',
      ...(mod.params || {}),
      codexSlug: store.activeCodex?.slug || '',
    });
  } else {
    navigateToView(vType, { ...(mod.params || {}) });
  }
}

function syncShellCollapseClasses() {
  const shell = document.getElementById('app-shell');
  if (!shell) return;
  shell.classList.toggle('left-collapsed', Boolean(store.leftCollapsed));
}

function toggleLeftSidebar() {
  if (store.activeSuperApp === 'hub') return;
  store.leftCollapsed = !store.leftCollapsed;
  syncShellCollapseClasses();
  buildTopbar();
}

let _lastFullscreenToggleAt = 0;
async function handleToggleFullscreen() {
  const now = Date.now();
  if (now - _lastFullscreenToggleAt < 180) return;
  _lastFullscreenToggleAt = now;
  try {
    const res = await callToggleFullscreen();
    const isFs = Boolean(res?.fullscreen);
    document.documentElement.classList.toggle('is-fullscreen', isFs);
    const fsBtn = document.querySelector('.topbar-fullscreen-btn');
    if (fsBtn) {
      fsBtn.classList.toggle('active', isFs);
      fsBtn.title = isFs ? 'Salir de pantalla completa (F11)' : 'Pantalla completa (F11)';
    }
  } catch (err) {
    showToast(err.message || 'No se pudo cambiar a pantalla completa.', 'error');
  }
}

let _activeThemeQuickPopCleanup = null;

async function selectThemeById(themeId, { event = null, originEl = null, originCoords = null } = {}) {
  const meta = getThemeMeta(themeId);
  const prevTheme = getThemeMeta(store.config?.theme).id;
  const domTheme = document.documentElement?.getAttribute('data-theme') || '';
  if (prevTheme === meta.id && domTheme === meta.id && document.body?.classList?.contains(meta.id)) {
    return;
  }
  try {
    rememberThemePolarity(meta.id);
    await runThemeWaveTransition(
      () => {
        applyTheme(meta.id);
      },
      { event, originEl, originCoords }
    );
    const themeBtnEl = document.querySelector('[data-topbar-theme-btn="1"]');
    if (themeBtnEl) {
      themeBtnEl.title = t(
        `Elegir entre 23 temas · Activo: ${meta.displayName || meta.name}`,
        `Choose from 23 themes · Active: ${meta.displayName || meta.name}`
      );
    }
    window.requestAnimationFrame(() => {
      window.__aegisRefreshChartsTheme?.();
    });
    await dispatchAction('settings.update', { theme: meta.id }, { recordUndo: false, silent: true });
    showToast(t(`Tema activo: ${meta.displayName || meta.name}`, `Active theme: ${meta.displayName || meta.name}`), 'info', 1800);
  } catch (err) {
    applyTheme(prevTheme);
    showToast(err.message || t('No se pudo cambiar el tema.', 'Could not switch theme.'), 'error');
  }
}

const SAO_COLOR_THEME_IDS = new Set([
  'theme-victorian',
  'theme-synthwave',
  'theme-aurora',
  'theme-toolnova',
  'theme-nexora',
  'theme-midnight-cyan',
  'theme-noir-violet',
  'theme-forest-dark',
  'theme-sao-aincrad',
]);

const SAO_LIGHT_THEME_IDS = new Set([
  'theme-paper',
  'theme-slate-hybrid',
  'theme-arctic-frost',
  'theme-daylight',
  'theme-sepia',
  'theme-sand-mauve',
  'theme-mint-sage',
]);

export function categorizeThemesForSao(list = THEMES) {
  const color = [];
  const dark = [];
  const light = [];
  for (const item of list) {
    if (SAO_LIGHT_THEME_IDS.has(item.id) || item.mode === 'light') light.push(item);
    else if (SAO_COLOR_THEME_IDS.has(item.id)) color.push(item);
    else dark.push(item);
  }
  return { color, dark, light };
}

function getSaoCategoryForTheme(themeId) {
  if (SAO_LIGHT_THEME_IDS.has(themeId)) return 'light';
  if (SAO_COLOR_THEME_IDS.has(themeId)) return 'color';
  return 'dark';
}

function openThemeQuickMenu(anchorEl) {
  if (!anchorEl) return;
  const wasOpen = Boolean(document.querySelector('[data-theme-quick-pop]'));
  if (typeof _activeThemeQuickPopCleanup === 'function') {
    _activeThemeQuickPopCleanup();
  }
  closeHelpPopover();
  document.querySelectorAll('[data-theme-quick-pop]').forEach((el) => el.remove());
  // Comportamiento toggle limpio: si ya estaba abierto al tocar el mismo botón, cerrar y salir
  if (wasOpen) return;

  const rect = anchorEl.getBoundingClientRect();
  const activeId = getThemeMeta(store.config?.theme).id;
  const cats = categorizeThemesForSao(THEMES);
  let activeCat = getSaoCategoryForTheme(activeId);

  let closed = false;
  let bindTimer = 0;
  const closePop = () => {
    if (closed) return;
    closed = true;
    if (bindTimer) window.clearTimeout(bindTimer);
    if (pop.isConnected) pop.remove();
    document.querySelectorAll('[data-theme-quick-pop]').forEach((el) => el.remove());
    document.removeEventListener('pointerdown', onOutside, true);
    document.removeEventListener('keydown', onEsc, true);
    if (_activeThemeQuickPopCleanup === closePop) {
      _activeThemeQuickPopCleanup = null;
    }
  };
  _activeThemeQuickPopCleanup = closePop;

  const onOutside = (ev) => {
    if (!pop.isConnected) {
      _activeThemeQuickPopCleanup?.();
      return;
    }
    const target = ev.target;
    const isThemeBtn = Boolean(target?.closest?.('[data-topbar-theme-btn]'));
    if (!pop.contains(target) && !anchorEl.contains(target) && !isThemeBtn) {
      _activeThemeQuickPopCleanup?.();
    }
  };
  const onEsc = (ev) => {
    if (ev.key === 'Escape') {
      ev.stopPropagation();
      _activeThemeQuickPopCleanup?.();
    }
  };

  let previewingThemeId = null;
  const applyLiveThemePreview = (themeId) => {
    if (!themeId) return;
    const meta = getThemeMeta(themeId);
    previewingThemeId = meta.id;
    if (document.documentElement) {
      document.documentElement.setAttribute('data-theme', meta.id);
      document.documentElement.dataset.themeMode = meta.mode;
    }
    if (document.body) {
      for (const cls of [...document.body.classList]) {
        if (cls.startsWith('theme-')) document.body.classList.remove(cls);
      }
      document.body.classList.add(meta.id);
    }
    const vp = document.getElementById('viewport');
    if (vp && typeof vp._directorUpdateLive === 'function') {
      vp._directorUpdateLive({ theme: true });
    }
  };
  const restoreRealThemeIfPreviewing = () => {
    if (!previewingThemeId) return;
    const realId = getThemeMeta(store.config?.theme).id;
    previewingThemeId = null;
    if (document.documentElement?.getAttribute('data-theme') !== realId) {
      applyLiveThemePreview(realId);
      previewingThemeId = null;
    }
  };

  const baseClosePop = closePop;
  const closePopWithRevert = () => {
    restoreRealThemeIfPreviewing();
    baseClosePop();
  };
  _activeThemeQuickPopCleanup = closePopWithRevert;

  const renderThemeItem = (themeItem, idx = 0) => {
    const isSel = activeId === themeItem.id;
    const swatch = (Array.isArray(themeItem.swatches) && (themeItem.swatches[2] || themeItem.swatches[0])) || 'var(--accent-primary)';
    const swatchBg = (Array.isArray(themeItem.swatches) && themeItem.swatches[0]) || 'var(--bg-2)';
    return h(
      'button',
      {
        type: 'button',
        class: `aegis-theme-pop-item sao-theme-pill-item sao-cascade-item${isSel ? ' active' : ''}`,
        style: { '--sao-idx': String(idx), '--sao-swatch': swatch },
        'data-quick-theme-id': themeItem.id,
        onClick: (ev) => {
          ev.stopPropagation();
          previewingThemeId = null;
          const clickedEl = ev.currentTarget;
          const rect = clickedEl?.getBoundingClientRect?.();
          const originCoords =
            typeof ev.clientX === 'number' && (ev.clientX > 0 || ev.clientY > 0)
              ? { x: ev.clientX, y: ev.clientY }
              : rect
                ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
                : null;
          baseClosePop();
          void selectThemeById(themeItem.id, { originCoords });
        },
      },
      h(
        'span',
        { class: 'sao-item-orb', style: { background: `radial-gradient(circle at 35% 35%, ${swatch}, ${swatchBg})` } },
        h('span', { class: 'sao-item-diamond', 'aria-hidden': 'true' })
      ),
      h('span', { class: 'aegis-theme-pop-name' }, t(themeItem.displayName || themeItem.name, themeItem.nameEn || themeItem.displayName || themeItem.name)),
      isSel ? h('span', { class: 'sao-item-active-tag' }, iconSvg('check', 12)) : null
    );
  };

  let activeFilter = activeCat || 'dark';
  const saoStage = h('div', {
    class: 'sao-theme-selector sao-floating-cascade',
    'data-sao-theme-menu': '1',
    onPointerleave: () => restoreRealThemeIfPreviewing(),
  });
  const renderSaoBody = () => {
    clear(saoStage);
    const orbSpecs = [
      { id: 'dark', label: t('Oscuros', 'Dark'), ico: 'sao-dark', list: cats.dark },
      { id: 'light', label: t('Claros', 'Light'), ico: 'sao-light', list: cats.light },
      { id: 'color', label: t('Color', 'Color'), ico: 'sao-color', list: cats.color },
      { id: 'all', label: t('Todos', 'All'), ico: 'palette', list: THEMES },
    ];
    const currentOrb = orbSpecs.find((o) => o.id === activeFilter) || orbSpecs[0];
    saoStage.append(
      h(
        'div',
        { class: 'sao-vertical-rail', role: 'tablist', 'aria-label': t('Categorías de temas', 'Theme categories') },
        h('div', { class: 'sao-rail-spine', 'aria-hidden': 'true' }),
        ...orbSpecs.map((orb) => {
          const isAct = activeFilter === orb.id;
          return h(
            'button',
            {
              type: 'button',
              role: 'tab',
              class: `sao-cat-orb vnext-theme-tab-btn${isAct ? ' active' : ''}`,
              'data-sao-cat': orb.id,
              'data-theme-filter': orb.id,
              'aria-selected': isAct ? 'true' : 'false',
              title: `${orb.label} (${orb.list.length})`,
              onClick: (ev) => {
                ev.stopPropagation();
                activeFilter = orb.id;
                renderSaoBody();
              },
            },
            h('span', { class: 'sao-orb-ring', 'aria-hidden': 'true' }),
            area3dIconSvg(orb.ico, 22),
            h('span', { class: 'sao-orb-label' }, orb.label),
            h('span', { class: 'sao-orb-count mono' }, String(orb.list.length))
          );
        })
      ),
      h(
        'div',
        { class: 'sao-cascade-col' },
        h(
          'div',
          { class: 'sao-cascade-head' },
          h('span', { class: 'sao-cascade-kicker' }, t('MENÚ RÁPIDO DE TEMAS', 'QUICK THEME MENU')),
          h('strong', { class: 'sao-cascade-title' }, currentOrb.label)
        ),
        h(
          'div',
          { class: 'sao-theme-list sao-cascade-list is-popover' },
          ...currentOrb.list.map((item, idx) => renderThemeItem(item, idx))
        )
      )
    );
  };
  renderSaoBody();

  const pop = h(
    'div',
    {
      class: 'ctx-menu aegis-theme-quick-pop sao-theme-quick-pop',
      'data-theme-quick-pop': '1',
      role: 'dialog',
      'aria-label': t('Menú Rápido de Temas', 'Quick Theme Menu'),
      onPointerdown: (e) => e.stopPropagation(),
      onClick: (e) => e.stopPropagation(),
    },
    saoStage,
    h(
      'div',
      { class: 'aegis-theme-pop-anim-row' },
      h('span', { class: 'aegis-theme-pop-head', style: { margin: '0' } }, t('Animaciones', 'Motion')),
      h(
        'div',
        { class: 'aegis-theme-pop-anim-pills' },
        ...ANIMATION_MODES.map((am) =>
          h(
            'button',
            {
              type: 'button',
              class: `aegis-theme-pop-anim-btn${(store.animations || 'full') === am.id ? ' active' : ''}`,
              onClick: async () => {
                applyAnimations(am.id);
                closePop();
                try {
                  await dispatchAction('settings.update', { animations: am.id }, { recordUndo: false });
                } catch (_err) {
                  /* local fallback */
                }
              },
            },
            t(am.label, am.labelEn || am.label)
          )
        )
      )
    )
  );

  document.body.appendChild(pop);
  const popRect = pop.getBoundingClientRect();
  const left = Math.max(10, Math.min(rect.left, window.innerWidth - popRect.width - 12));
  const top = Math.max(10, Math.min(rect.bottom + 6, window.innerHeight - popRect.height - 12));
  pop.style.left = `${Math.round(left)}px`;
  pop.style.top = `${Math.round(top)}px`;

  bindTimer = window.setTimeout(() => {
    if (closed || !pop.isConnected) return;
    document.addEventListener('pointerdown', onOutside, true);
    document.addEventListener('keydown', onEsc, true);
  }, 0);
}
if (typeof window !== 'undefined') {
  window.__aegisOpenThemeQuickMenu = (anchorEl = null) =>
    openThemeQuickMenu(anchorEl || document.querySelector('[data-topbar-theme-btn="1"]'));
}

// ============================================================================
// Capa Decorativa SVG por Tema (#app-theme-Backdrop) — 100% local
// ============================================================================
function renderThemeBackdrop() {
  const host = document.getElementById('app-theme-Backdrop');
  if (!host) return;

  const themeId = getThemeMeta(store.config?.theme).id;
  const fxEnabled = Boolean(getUiPrefs().bg_effects);
  const backdropKey = `${themeId}|${fxEnabled ? '1' : '0'}`;
  if (host.dataset.backdropKey === backdropKey && (host.childElementCount > 0 || !fxEnabled)) {
    host.dataset.theme = themeId;
    return;
  }

  host.dataset.backdropKey = backdropKey;
  host.dataset.theme = themeId;
  clear(host);

  if (!fxEnabled) {
    return;
  }

  const baseSvgAttrs = {
    class: `theme-backdrop-svg backdrop-${themeId.replace('theme-', '')}`,
    viewBox: '0 0 1440 900',
    preserveAspectRatio: 'xMidYMid slice',
    fill: 'none',
    'aria-hidden': 'true',
  };

  if (themeId === 'theme-victorian') {
    host.appendChild(
      svg(
        'svg',
        baseSvgAttrs,
        // Marco barroco doble de latón con esquineros florales y medalla astral victoriana
        svg('rect', { x: '16', y: '50', width: '1408', height: '834', rx: '4', stroke: '#D4AF37', 'stroke-width': '1.05', 'stroke-opacity': '0.26' }),
        svg('rect', { x: '24', y: '58', width: '1392', height: '818', rx: '2', stroke: '#D4AF37', 'stroke-width': '0.65', 'stroke-opacity': '0.16', 'stroke-dasharray': '10 4' }),
        // Filigranas barrocas en las 4 esquinas + medallones
        svg('path', {
          d: 'M24 126C24 80 56 58 106 58M24 98C52 98 68 82 68 58M36 70L54 88M1416 126C1416 80 1384 58 1334 58M1416 98C1388 98 1372 82 1372 58M1404 70L1386 88M24 808C24 854 56 876 106 876M24 836C52 836 68 852 68 876M36 864L54 846M1416 808C1416 854 1384 876 1334 876M1416 836C1388 836 1372 852 1372 876M1404 864L1386 846',
          stroke: '#E5C158',
          'stroke-width': '1.4',
          'stroke-opacity': '0.36',
          'stroke-linecap': 'round',
        }),
        svg('circle', { cx: '40', cy: '74', r: '4.5', stroke: '#D4AF37', 'stroke-width': '1', 'stroke-opacity': '0.35' }),
        svg('circle', { cx: '1400', cy: '74', r: '4.5', stroke: '#D4AF37', 'stroke-width': '1', 'stroke-opacity': '0.35' }),
        svg('circle', { cx: '40', cy: '860', r: '4.5', stroke: '#D4AF37', 'stroke-width': '1', 'stroke-opacity': '0.35' }),
        svg('circle', { cx: '1400', cy: '860', r: '4.5', stroke: '#D4AF37', 'stroke-width': '1', 'stroke-opacity': '0.35' }),
        // Crest superior centrado estilo reloj de bolsillo / ex-libris
        svg('path', { d: 'M620 58H820M680 58L720 42L760 58M702 58L720 49L738 58', stroke: '#D4AF37', 'stroke-width': '1.1', 'stroke-opacity': '0.30' }),
        // Rosa astrolabio meridional victoriana con arcos armónicos
        svg(
          'g',
          { class: 'backdrop-astrolabe-spin' },
          svg('circle', { cx: '720', cy: '465', r: '275', stroke: '#D4AF37', 'stroke-width': '0.95', 'stroke-opacity': '0.13', 'stroke-dasharray': '5 7' }),
          svg('circle', { cx: '720', cy: '465', r: '220', stroke: '#D4AF37', 'stroke-width': '0.7', 'stroke-opacity': '0.10' }),
          svg('circle', { cx: '720', cy: '465', r: '165', stroke: '#E5C158', 'stroke-width': '0.7', 'stroke-opacity': '0.11', 'stroke-dasharray': '2 6' }),
          svg('polygon', { points: '720,210 744,441 975,465 744,489 720,720 696,489 465,465 696,441', stroke: '#D4AF37', 'stroke-width': '0.9', 'stroke-opacity': '0.13' }),
          svg('polygon', { points: '720,305 734,451 880,465 734,479 720,625 706,479 560,465 706,451', transform: 'rotate(45 720 465)', stroke: '#D4AF37', 'stroke-width': '0.7', 'stroke-opacity': '0.10' })
        ),
        svg('circle', { cx: '720', cy: '465', r: '115', class: 'backdrop-astrolabe-counter', stroke: '#D4AF37', 'stroke-width': '0.8', 'stroke-opacity': '0.14', 'stroke-dasharray': '6 9' })
      )
    );
    return;
  }

  if (themeId === 'theme-synthwave') {
    const gridLines = [];
    for (let x = -420; x <= 1860; x += 95) {
      gridLines.push(
        svg('line', {
          x1: '720',
          y1: '520',
          x2: String(x),
          y2: '900',
          stroke: 'currentColor',
          'stroke-width': '0.95',
          'stroke-opacity': '0.22',
        })
      );
    }
    for (const y of [560, 600, 650, 710, 780, 860]) {
      gridLines.push(
        svg('line', {
          x1: '0',
          y1: String(y),
          x2: '1440',
          y2: String(y),
          stroke: 'currentColor',
          'stroke-width': '0.9',
          'stroke-opacity': '0.20',
        })
      );
    }
    host.appendChild(
      svg(
        'svg',
        baseSvgAttrs,
        svg(
          'g',
          { class: 'backdrop-synth-sun' },
          svg('circle', { cx: '720', cy: '430', r: '150', stroke: 'var(--accent-rose)', 'stroke-width': '1.35', 'stroke-opacity': '0.32', fill: 'var(--accent-rose)', 'fill-opacity': '0.08' })
        ),
        svg('line', { x1: '0', y1: '520', x2: '1440', y2: '520', stroke: 'var(--accent-cyan)', 'stroke-width': '1.4', 'stroke-opacity': '0.32' }),
        svg('g', { class: 'backdrop-synth-grid-flow' }, ...gridLines)
      )
    );
    return;
  }

  if (themeId === 'theme-sepia') {
    host.appendChild(
      svg(
        'svg',
        baseSvgAttrs,
        svg('line', { x1: '56', y1: '48', x2: '56', y2: '880', stroke: 'currentColor', 'stroke-width': '0.7', 'stroke-opacity': '0.14' }),
        svg(
          'g',
          { class: 'backdrop-compass-spin' },
          svg('circle', { cx: '1220', cy: '230', r: '140', stroke: 'currentColor', 'stroke-width': '0.8', 'stroke-opacity': '0.11', 'stroke-dasharray': '3 6' }),
          svg('circle', { cx: '1220', cy: '230', r: '92', stroke: 'currentColor', 'stroke-width': '0.7', 'stroke-opacity': '0.09' }),
          svg('path', { d: 'M1220 75V385M1065 230H1375M1140 150L1300 310M1300 150L1140 310', stroke: 'currentColor', 'stroke-width': '0.65', 'stroke-opacity': '0.10' })
        )
      )
    );
    return;
  }

  if (themeId === 'theme-sao-aincrad') {
    const constellationEdges = [
      [110, 120, 195, 175],
      [195, 175, 290, 140],
      [290, 140, 240, 245],
      [195, 175, 145, 270],
      [1140, 110, 1225, 165],
      [1225, 165, 1320, 135],
      [1225, 165, 1270, 255],
      [110, 710, 185, 760],
      [185, 760, 275, 725],
      [185, 760, 220, 835],
      [1135, 710, 1215, 770],
      [1215, 770, 1335, 745],
      [1215, 770, 1265, 845],
    ];
    const starNodes = Array.from({ length: 44 }, (_, idx) => ({
      cx: ((idx * 197 + 61) % 1380) + 30,
      cy: ((idx * 131 + 47) % 820) + 40,
      r: idx % 5 === 0 ? 2.4 : idx % 2 === 0 ? 1.5 : 1.0,
      clr: idx % 7 === 0 ? '#FFB020' : idx % 3 === 0 ? '#38E8FF' : '#C8D8EC',
      op: idx % 5 === 0 ? 0.42 : 0.24,
    }));
    host.appendChild(
      svg(
        'svg',
        baseSvgAttrs,
        svg(
          'defs',
          null,
          svg(
            'radialGradient',
            { id: 'stellarNebulaA', cx: '50%', cy: '50%', r: '50%' },
            svg('stop', { offset: '0%', 'stop-color': '#38E8FF', 'stop-opacity': '0.16' }),
            svg('stop', { offset: '60%', 'stop-color': '#6366F1', 'stop-opacity': '0.06' }),
            svg('stop', { offset: '100%', 'stop-color': '#070D17', 'stop-opacity': '0' })
          ),
          svg(
            'radialGradient',
            { id: 'stellarNebulaB', cx: '50%', cy: '50%', r: '50%' },
            svg('stop', { offset: '0%', 'stop-color': '#FFB020', 'stop-opacity': '0.14' }),
            svg('stop', { offset: '65%', 'stop-color': '#A78BFA', 'stop-opacity': '0.05' }),
            svg('stop', { offset: '100%', 'stop-color': '#070D17', 'stop-opacity': '0' })
          )
        ),
        svg('circle', { cx: '260', cy: '220', r: '320', fill: 'url(#stellarNebulaA)' }),
        svg('circle', { cx: '1190', cy: '680', r: '340', fill: 'url(#stellarNebulaB)' }),
        svg('circle', { cx: '720', cy: '450', r: '420', fill: 'url(#stellarNebulaA)', opacity: '0.65' }),
        ...constellationEdges.map(([x1, y1, x2, y2]) =>
          svg('line', {
            x1: String(x1),
            y1: String(y1),
            x2: String(x2),
            y2: String(y2),
            stroke: '#38E8FF',
            'stroke-width': '0.75',
            'stroke-opacity': '0.18',
            'stroke-dasharray': '3 4',
          })
        ),
        ...starNodes.map((st) =>
          svg('circle', {
            cx: String(st.cx),
            cy: String(st.cy),
            r: String(st.r),
            fill: st.clr,
            'fill-opacity': String(st.op),
          })
        ),
        // Planeta anillado en el espacio profundo superior derecho
        svg(
          'g',
          { transform: 'translate(1235 165) rotate(-18)' },
          svg('ellipse', { cx: '0', cy: '0', rx: '54', ry: '13', stroke: '#FFB020', 'stroke-width': '1.2', 'stroke-opacity': '0.26' }),
          svg('circle', { cx: '0', cy: '0', r: '22', fill: '#1A3254', stroke: '#38E8FF', 'stroke-width': '1', 'stroke-opacity': '0.32' }),
          svg('path', { d: 'M-52 2 A54 13 0 0 0 52 2', stroke: '#38E8FF', 'stroke-width': '1.1', 'stroke-opacity': '0.35' })
        ),
        // Órbitas armónicas de pantalla completa
        svg(
          'g',
          { class: 'backdrop-sao-rings' },
          svg('circle', { cx: '720', cy: '450', r: '620', stroke: '#C8D8EC', 'stroke-width': '0.7', 'stroke-opacity': '0.07', 'stroke-dasharray': '4 12' }),
          svg('circle', { cx: '720', cy: '450', r: '485', stroke: '#38E8FF', 'stroke-width': '0.9', 'stroke-opacity': '0.12', 'stroke-dasharray': '16 10 4 10' }),
          svg('circle', { cx: '720', cy: '450', r: '350', stroke: '#FFB020', 'stroke-width': '0.8', 'stroke-opacity': '0.11', 'stroke-dasharray': '6 14' })
        ),
        svg('polygon', { points: '720,44 730,60 720,76 710,60', fill: '#FFB020', 'fill-opacity': '0.30' }),
        svg('polygon', { points: '720,824 730,840 720,856 710,840', fill: '#38E8FF', 'fill-opacity': '0.24' })
      )
    );
    return;
  }

  if (themeId === 'theme-daylight') {
    host.appendChild(
      svg(
        'svg',
        baseSvgAttrs,
        svg('circle', { cx: '1240', cy: '140', r: '220', class: 'backdrop-orb-float', stroke: 'currentColor', 'stroke-width': '0.8', 'stroke-opacity': '0.10' }),
        svg('circle', { cx: '1240', cy: '140', r: '140', class: 'backdrop-orb-float', stroke: 'currentColor', 'stroke-width': '0.7', 'stroke-opacity': '0.08' }),
        svg('path', { d: 'M0 780Q480 710 960 760T1440 720', class: 'backdrop-wave-drift', stroke: 'currentColor', 'stroke-width': '0.9', 'stroke-opacity': '0.10' })
      )
    );
    return;
  }

  if (themeId === 'theme-linen') {
    host.appendChild(
      svg(
        'svg',
        baseSvgAttrs,
        svg('circle', {
          cx: '1210',
          cy: '165',
          r: '195',
          class: 'backdrop-orb-float',
          stroke: '#D45562',
          'stroke-width': '0.95',
          'stroke-opacity': '0.16',
          fill: '#D45562',
          'fill-opacity': '0.06',
        }),
        svg('circle', {
          cx: '250',
          cy: '690',
          r: '150',
          class: 'backdrop-orb-float',
          stroke: '#ECEFF4',
          'stroke-width': '0.7',
          'stroke-opacity': '0.06',
          fill: '#D45562',
          'fill-opacity': '0.03',
        }),
        svg('path', {
          d: 'M-40 735C320 655 660 795 1040 710C1240 665 1360 690 1480 670',
          class: 'backdrop-linen-wave backdrop-wave-drift',
          stroke: '#D45562',
          'stroke-width': '1.35',
          'stroke-opacity': '0.22',
        }),
        svg('path', {
          d: 'M-40 795C340 735 720 835 1100 765C1280 733 1390 751 1480 735',
          class: 'backdrop-linen-wave',
          stroke: '#ECEFF4',
          'stroke-width': '0.95',
          'stroke-opacity': '0.10',
        }),
        svg('path', {
          d: 'M-40 205C260 150 580 245 960 180C1180 142 1350 175 1480 155',
          class: 'backdrop-wave-drift',
          stroke: '#D45562',
          'stroke-width': '0.9',
          'stroke-opacity': '0.14',
        })
      )
    );
    return;
  }

  if (themeId === 'theme-aurora') {
    host.appendChild(
      svg(
        'svg',
        baseSvgAttrs,
        svg(
          'defs',
          null,
          svg(
            'linearGradient',
            { id: 'aurora-crimson-grad', x1: '0%', y1: '0%', x2: '100%', y2: '100%' },
            svg('stop', { offset: '0%', 'stop-color': '#FB3758', 'stop-opacity': '0.52' }),
            svg('stop', { offset: '55%', 'stop-color': '#FF6B6B', 'stop-opacity': '0.38' }),
            svg('stop', { offset: '100%', 'stop-color': '#FBBF24', 'stop-opacity': '0.28' })
          ),
          svg(
            'linearGradient',
            { id: 'aurora-rose-grad', x1: '100%', y1: '0%', x2: '0%', y2: '100%' },
            svg('stop', { offset: '0%', 'stop-color': '#F43F5E', 'stop-opacity': '0.44' }),
            svg('stop', { offset: '60%', 'stop-color': '#FB3758', 'stop-opacity': '0.26' }),
            svg('stop', { offset: '100%', 'stop-color': '#FF6B6B', 'stop-opacity': '0.12' })
          )
        ),
        // Halos ambientales vivos
        svg('circle', { cx: '260', cy: '200', r: '230', class: 'backdrop-aurora-glow backdrop-orb-float', fill: '#FB3758', 'fill-opacity': '0.07' }),
        svg('circle', { cx: '1160', cy: '260', r: '260', class: 'backdrop-aurora-glow', fill: '#FF6B6B', 'fill-opacity': '0.06' }),
        // Estelas aurora multicapa
        svg('path', {
          d: 'M-60 280C220 120 520 340 840 190C1080 78 1280 185 1500 120',
          class: 'backdrop-aurora-wave',
          stroke: 'url(#aurora-crimson-grad)',
          'stroke-width': '2.2',
        }),
        svg('path', {
          d: 'M-60 520C280 390 580 610 920 460C1150 355 1320 440 1500 375',
          class: 'backdrop-aurora-wave-alt',
          stroke: 'url(#aurora-rose-grad)',
          'stroke-width': '1.8',
        }),
        svg('path', {
          d: 'M-40 760C300 660 660 820 1040 690C1250 618 1380 675 1500 630',
          class: 'backdrop-aurora-wave backdrop-wave-drift',
          stroke: 'url(#aurora-crimson-grad)',
          'stroke-width': '1.5',
        }),
        // Anillos orbitales contrarrotantes
        svg(
          'g',
          { class: 'backdrop-aurora-orbit' },
          svg('circle', { cx: '1120', cy: '250', r: '156', stroke: '#FB3758', 'stroke-width': '1.1', 'stroke-opacity': '0.26', 'stroke-dasharray': '10 12' }),
          svg('circle', { cx: '1120', cy: '250', r: '215', stroke: '#FBBF24', 'stroke-width': '0.75', 'stroke-opacity': '0.18', 'stroke-dasharray': '4 14' })
        ),
        svg(
          'g',
          { class: 'backdrop-aurora-orbit-rev' },
          svg('circle', { cx: '1120', cy: '250', r: '108', stroke: '#FF6B6B', 'stroke-width': '1', 'stroke-opacity': '0.28', 'stroke-dasharray': '6 8' }),
          svg('circle', { cx: '310', cy: '660', r: '132', stroke: '#F43F5E', 'stroke-width': '0.9', 'stroke-opacity': '0.22', 'stroke-dasharray': '5 10' })
        ),
        // Nodos telemétricos pulsantes
        svg('circle', { cx: '1120', cy: '250', r: '6', class: 'backdrop-aurora-pulse', fill: '#FB3758', 'fill-opacity': '0.85' }),
        svg('circle', { cx: '1120', cy: '250', r: '18', class: 'backdrop-aurora-pulse', stroke: '#FB3758', 'stroke-width': '1.1', 'stroke-opacity': '0.45' }),
        svg('circle', { cx: '310', cy: '660', r: '4.5', class: 'backdrop-aurora-pulse', fill: '#FBBF24', 'fill-opacity': '0.85' }),
        svg('circle', { cx: '840', cy: '190', r: '4', class: 'backdrop-aurora-pulse', fill: '#FF6B6B', 'fill-opacity': '0.85' }),
        // Destellos / partículas flotantes
        svg('circle', { cx: '190', cy: '150', r: '2.6', class: 'backdrop-aurora-particle', fill: '#FB3758', 'fill-opacity': '0.78' }),
        svg('circle', { cx: '460', cy: '320', r: '2.2', class: 'backdrop-aurora-particle', fill: '#FBBF24', 'fill-opacity': '0.72' }),
        svg('circle', { cx: '680', cy: '140', r: '2.8', class: 'backdrop-aurora-particle', fill: '#FF6B6B', 'fill-opacity': '0.75' }),
        svg('circle', { cx: '970', cy: '410', r: '2.4', class: 'backdrop-aurora-particle', fill: '#F43F5E', 'fill-opacity': '0.75' }),
        svg('circle', { cx: '1290', cy: '540', r: '3', class: 'backdrop-aurora-particle', fill: '#FBBF24', 'fill-opacity': '0.7' }),
        svg('circle', { cx: '580', cy: '740', r: '2.5', class: 'backdrop-aurora-particle', fill: '#FB3758', 'fill-opacity': '0.74' })
      )
    );
    return;
  }

  if (themeId === 'theme-frosted') {
    host.appendChild(
      svg(
        'svg',
        { ...baseSvgAttrs, fill: 'none' },
        svg(
          'defs',
          {},
          svg(
            'radialGradient',
            { id: 'frosted-arctic-glow', cx: '28%', cy: '22%', r: '48%' },
            svg('stop', { offset: '0%', 'stop-color': '#7DD3FC', 'stop-opacity': '0.24' }),
            svg('stop', { offset: '60%', 'stop-color': '#818CF8', 'stop-opacity': '0.10' }),
            svg('stop', { offset: '100%', 'stop-color': '#0D1522', 'stop-opacity': '0' })
          ),
          svg(
            'radialGradient',
            { id: 'frosted-mint-glow', cx: '78%', cy: '74%', r: '44%' },
            svg('stop', { offset: '0%', 'stop-color': '#67E8F9', 'stop-opacity': '0.18' }),
            svg('stop', { offset: '55%', 'stop-color': '#C084FC', 'stop-opacity': '0.09' }),
            svg('stop', { offset: '100%', 'stop-color': '#0D1522', 'stop-opacity': '0' })
          )
        ),
        svg('rect', { x: '0', y: '0', width: '1440', height: '900', fill: 'url(#frosted-arctic-glow)' }),
        svg('rect', { x: '0', y: '0', width: '1440', height: '900', fill: 'url(#frosted-mint-glow)' }),
        svg('path', {
          d: 'M-40 240C280 150 560 320 880 210C1140 120 1320 190 1480 145',
          class: 'backdrop-wave-drift',
          stroke: '#BAE6FD',
          'stroke-width': '1.2',
          'stroke-opacity': '0.22',
        }),
        svg('path', {
          d: 'M-40 640C290 560 640 710 980 590C1210 510 1360 570 1480 535',
          stroke: '#A5B4FC',
          'stroke-width': '1.1',
          'stroke-opacity': '0.18',
        }),
        svg('circle', { cx: '1120', cy: '230', r: '185', fill: 'none', stroke: '#7DD3FC', 'stroke-width': '0.9', 'stroke-opacity': '0.16', 'stroke-dasharray': '8 14' }),
        svg('circle', { cx: '320', cy: '660', r: '140', fill: 'none', stroke: '#C4B5FD', 'stroke-width': '0.8', 'stroke-opacity': '0.14', 'stroke-dasharray': '6 12' })
      )
    );
    return;
  }

  if (themeId === 'theme-dusk') {
    host.appendChild(
      svg(
        'svg',
        baseSvgAttrs,
        svg('circle', { cx: '1180', cy: '210', r: '210', class: 'backdrop-orb-float', stroke: 'currentColor', 'stroke-width': '0.8', 'stroke-opacity': '0.10' }),
        svg('path', { d: 'M0 720C360 660 1080 780 1440 690', class: 'backdrop-wave-drift', stroke: 'currentColor', 'stroke-width': '0.9', 'stroke-opacity': '0.11' })
      )
    );
    return;
  }

  if (themeId === 'theme-midnight-cyan') {
    host.appendChild(
      svg(
        'svg',
        { ...baseSvgAttrs, fill: 'none' },
        svg(
          'defs',
          {},
          svg(
            'radialGradient',
            { id: 'midnight-cyan-halo', cx: '72%', cy: '18%', r: '48%' },
            svg('stop', { offset: '0%', 'stop-color': '#22D3EE', 'stop-opacity': '0.18' }),
            svg('stop', { offset: '100%', 'stop-color': '#07131E', 'stop-opacity': '0' })
          )
        ),
        svg('rect', { x: '0', y: '0', width: '1440', height: '900', fill: 'url(#midnight-cyan-halo)' }),
        svg('path', { d: 'M32 76H68M32 76V112M1408 76H1372M1408 76V112M32 858H68M32 858V822M1408 858H1372M1408 858V822', stroke: '#22D3EE', 'stroke-width': '1.2', 'stroke-opacity': '0.32' }),
        svg('path', { d: 'M0 640C360 560 720 710 1080 610C1280 555 1380 585 1440 570', stroke: '#22D3EE', 'stroke-width': '1.1', 'stroke-opacity': '0.18' }),
        svg('circle', { cx: '1190', cy: '200', r: '190', stroke: '#22D3EE', 'stroke-width': '0.9', 'stroke-opacity': '0.16', 'stroke-dasharray': '5 11' }),
        svg('circle', { cx: '1190', cy: '200', r: '120', stroke: '#38BDF8', 'stroke-width': '0.7', 'stroke-opacity': '0.14', 'stroke-dasharray': '2 8' })
      )
    );
    return;
  }

  if (themeId === 'theme-slate-hybrid' || themeId === 'theme-slate-hybrid-dark' || themeId === 'theme-arctic-frost') {
    const isDarkAero = themeId === 'theme-slate-hybrid-dark';
    const pri = isDarkAero ? '#7DD3FC' : '#0284C7';
    const sec = isDarkAero ? '#38BDF8' : '#0F2942';
    host.appendChild(
      svg(
        'svg',
        { ...baseSvgAttrs, fill: 'none' },
        svg('path', { d: 'M0 110C420 50 920 170 1440 85', stroke: pri, 'stroke-width': '1.2', 'stroke-opacity': isDarkAero ? '0.22' : '0.16' }),
        svg('path', { d: 'M-20 760C360 700 840 810 1460 715', stroke: sec, 'stroke-width': '1.0', 'stroke-opacity': isDarkAero ? '0.20' : '0.12' }),
        svg('rect', { x: '1110', y: '105', width: '240', height: '140', rx: '22', stroke: pri, 'stroke-width': '1', 'stroke-opacity': isDarkAero ? '0.22' : '0.14' }),
        svg('rect', { x: '1155', y: '145', width: '215', height: '130', rx: '20', stroke: pri, 'stroke-width': '0.8', 'stroke-opacity': isDarkAero ? '0.16' : '0.10' })
      )
    );
    return;
  }

  if (themeId === 'theme-obsidian-gold') {
    host.appendChild(
      svg(
        'svg',
        { ...baseSvgAttrs, fill: 'none' },
        svg(
          'defs',
          {},
          svg(
            'radialGradient',
            { id: 'obsidian-gold-halo', cx: '80%', cy: '16%', r: '45%' },
            svg('stop', { offset: '0%', 'stop-color': '#E5B869', 'stop-opacity': '0.15' }),
            svg('stop', { offset: '100%', 'stop-color': '#121212', 'stop-opacity': '0' })
          )
        ),
        svg('rect', { x: '0', y: '0', width: '1440', height: '900', fill: 'url(#obsidian-gold-halo)' }),
        svg('circle', { cx: '1220', cy: '200', r: '185', stroke: '#E5B869', 'stroke-width': '0.9', 'stroke-opacity': '0.20', 'stroke-dasharray': '4 9' }),
        svg('circle', { cx: '1220', cy: '200', r: '132', stroke: '#F5EFE6', 'stroke-width': '0.6', 'stroke-opacity': '0.12' }),
        svg('path', { d: 'M1220 45V355M1065 200H1375', stroke: '#E5B869', 'stroke-width': '0.6', 'stroke-opacity': '0.14' })
      )
    );
    return;
  }

  if (themeId === 'theme-sand-mauve' || themeId === 'theme-mint-sage' || themeId === 'theme-forest-dark') {
    const isForest = themeId === 'theme-forest-dark';
    const isMint = themeId === 'theme-mint-sage';
    const c1 = isForest ? '#34D399' : isMint ? '#047857' : '#6E596E';
    const c2 = isForest ? '#FBBF24' : isMint ? '#0D9488' : '#68B0AB';
    host.appendChild(
      svg(
        'svg',
        { ...baseSvgAttrs, fill: 'none' },
        svg('ellipse', { cx: '1240', cy: '190', rx: '210', ry: '145', transform: 'rotate(-16 1240 190)', stroke: c1, 'stroke-width': '1.0', 'stroke-opacity': isForest ? '0.20' : '0.16' }),
        svg('ellipse', { cx: '1240', cy: '190', rx: '145', ry: '95', transform: 'rotate(20 1240 190)', stroke: c2, 'stroke-width': '0.85', 'stroke-opacity': isForest ? '0.18' : '0.14' }),
        svg('path', { d: 'M-40 760C280 650 640 830 1060 700C1250 640 1370 675 1480 640', stroke: c2, 'stroke-width': '1.1', 'stroke-opacity': isForest ? '0.18' : '0.15' })
      )
    );
    return;
  }

  if (themeId === 'theme-noir-violet') {
    host.appendChild(
      svg(
        'svg',
        { ...baseSvgAttrs, fill: 'none' },
        svg('polygon', { points: '1220,70 1345,142 1345,286 1220,358 1095,286 1095,142', stroke: '#A855F7', 'stroke-width': '1.0', 'stroke-opacity': '0.22' }),
        svg('polygon', { points: '1220,115 1305,164 1305,264 1220,313 1135,264 1135,164', stroke: '#C084FC', 'stroke-width': '0.8', 'stroke-opacity': '0.16', 'stroke-dasharray': '5 7' }),
        svg('polygon', { points: '220,580 315,635 315,745 220,800 125,745 125,635', stroke: '#38BDF8', 'stroke-width': '0.85', 'stroke-opacity': '0.14' })
      )
    );
    return;
  }

  if (themeId === 'theme-toolnova' || themeId === 'theme-nexora') {
    const isNexora = themeId === 'theme-nexora';
    const pri = isNexora ? '#38BDF8' : '#2563EB';
    const sec = isNexora ? '#22D3EE' : '#EF4444';
    host.appendChild(
      svg(
        'svg',
        { ...baseSvgAttrs, fill: 'none' },
        svg(
          'defs',
          null,
          svg(
            'radialGradient',
            { id: `${themeId}-glow`, cx: '74%', cy: '22%', r: '52%' },
            svg('stop', { offset: '0%', 'stop-color': pri, 'stop-opacity': '0.18' }),
            svg('stop', { offset: '100%', 'stop-color': '#050811', 'stop-opacity': '0' })
          )
        ),
        svg('rect', { x: '0', y: '0', width: '1440', height: '900', fill: `url(#${themeId}-glow)` }),
        svg('path', { d: 'M36 92H148L188 132H340M1404 92H1276L1236 132H1080', stroke: pri, 'stroke-width': '1.2', 'stroke-opacity': '0.28' }),
        svg('path', { d: 'M0 720C280 650 560 760 880 640C1140 545 1290 595 1440 540', stroke: isNexora ? pri : sec, 'stroke-width': '1.3', 'stroke-opacity': '0.22' }),
        svg('circle', { cx: '188', cy: '132', r: '3.5', fill: pri, 'fill-opacity': '0.55' }),
        svg('circle', { cx: '1236', cy: '132', r: '3.5', fill: sec, 'fill-opacity': '0.55' })
      )
    );
    return;
  }

  // theme-obsidian
  host.appendChild(
    svg(
      'svg',
      baseSvgAttrs,
      svg('path', { d: 'M36 90H88M62 64V116M1352 820H1404M1378 794V846', class: 'backdrop-wave-drift', stroke: 'currentColor', 'stroke-width': '0.9', 'stroke-opacity': '0.14' }),
      svg('circle', { cx: '1260', cy: '190', r: '160', class: 'backdrop-orb-float', stroke: 'currentColor', 'stroke-width': '0.7', 'stroke-opacity': '0.09', 'stroke-dasharray': '2 7' })
    )
  );
}

// ============================================================================
// Perfil de Operador (Imagen y Banner Fijos + Galería de Títulos Sin Cortes)
// ============================================================================
function getEmblemMeta(avatarCode) {
  return PLAYER_EMBLEMS.find((e) => e.id === avatarCode) || PLAYER_EMBLEMS[0];
}

const ALLOWED_PROFILE_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif']);

function readDroppedImageAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error('No se detectó ningún archivo.'));
      return;
    }
    const mime = String(file.type || '').toLowerCase();
    const name = String(file.name || '').toLowerCase();
    const extOk = /\.(png|jpe?g|webp|gif)$/.test(name);
    if (!ALLOWED_PROFILE_IMAGE_MIMES.has(mime) && !extOk) {
      reject(new Error('Formato no permitido. Usa PNG, JPG, WebP o GIF.'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer el archivo seleccionado.'));
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!result.startsWith('data:image/')) {
        reject(new Error('Archivo de imagen inválido o bloqueado por seguridad.'));
        return;
      }
      resolve(result);
    };
    reader.readAsDataURL(file);
  });
}

function attachMediaDropzone(el, kind, onDroppedDataUrl) {
  if (!el) return;
  el.classList.add('media-dropzone');
  el.addEventListener('dragover', (e) => {
    e.preventDefault();
    e.stopPropagation();
    el.classList.add('is-dragover');
  });
  el.addEventListener('dragleave', (e) => {
    e.preventDefault();
    el.classList.remove('is-dragover');
  });
  el.addEventListener('drop', async (e) => {
    e.preventDefault();
    e.stopPropagation();
    el.classList.remove('is-dragover');
    const file = e.dataTransfer?.files && e.dataTransfer.files[0];
    if (!file) return;
    try {
      const dataUrl = await readDroppedImageAsDataUrl(file);
      onDroppedDataUrl(dataUrl);
    } catch (err) {
      showToast(err.message || 'No se pudo cargar el archivo.', 'error');
    }
  });
}

async function resolveCropSafeImageSrc(rawSrc) {
  const src = String(rawSrc || '').trim();
  if (!src) return '';
  if (src.startsWith('data:image/')) return src;
  try {
    const res = await callReadMediaCropDataUrl(src);
    if (res?.crop_data_url && String(res.crop_data_url).startsWith('data:image/')) {
      return res.crop_data_url;
    }
  } catch (_err) {
    // Sin fetch() para respetar CSP estricta connect-src 'none'
  }
  return src;
}

export function openProfileImageCropModal({
  src,
  aspectRatio = 1,
  targetW = 256,
  targetH = 256,
  isCircle = false,
  title = t('Recortar imagen', 'Crop image'),
  onApply,
}) {
  const cleanSrc = sanitizeUrl(src);
  if (!cleanSrc) {
    showToast(t('No hay una imagen válida para recortar.', 'No valid image to crop.'), 'error');
    return;
  }

  document.querySelectorAll('#crop-modal-backdrop, .cropper-dialog-backdrop, .crop-modal-backdrop').forEach((el) => el.remove());

  const prevActiveEl = document.activeElement;
  let zoom = 1;
  let dx = 0;
  let dy = 0;
  let natW = 0;
  let natH = 0;
  let imageLoaded = false;
  let applying = false;

  const stageW = isCircle ? 276 : 512;
  const stageH = isCircle ? 276 : Math.round(512 / aspectRatio);

  const imgEl = h('img', {
    class: 'cropper-dialog-img',
    alt: title,
    draggable: 'false',
    style: {
      position: 'absolute',
      left: '0px',
      top: '0px',
      maxWidth: 'none',
      maxHeight: 'none',
      transform: 'none',
      pointerEvents: 'none',
      userSelect: 'none',
      opacity: '0',
    },
    onDragstart: (e) => e.preventDefault(),
  });

  const maskEl = h('div', {
    class: `cropper-dialog-mask${isCircle ? ' is-circle' : ''}`,
    'aria-hidden': 'true',
  });

  const stageEl = h(
    'div',
    {
      class: `cropper-dialog-stage ${isCircle ? 'is-avatar' : 'is-banner'}`,
      style: {
        width: `${stageW}px`,
        maxWidth: '100%',
        aspectRatio: isCircle ? '1 / 1' : `${targetW} / ${targetH}`,
        position: 'relative',
        overflow: 'hidden',
        cursor: 'grab',
        touchAction: 'none',
        userSelect: 'none',
      },
    },
    imgEl,
    maskEl
  );

  const zoomSlider = h('input', {
    type: 'range',
    min: '1',
    max: '3',
    step: '0.01',
    value: '1',
    class: 'cropper-dialog-zoom-input',
    'aria-label': 'Zoom de recorte',
  });
  const zoomValueEl = h('span', { class: 'mono', style: { fontSize: '12px', minWidth: '42px', textAlign: 'right' } }, '1.00x');

  const getStageBox = () => {
    const w = stageEl.clientWidth > 20 ? stageEl.clientWidth : stageW;
    const hVal = stageEl.clientHeight > 20 ? stageEl.clientHeight : stageH;
    return { w, h: hVal };
  };

  const clampAndRender = () => {
    if (!imageLoaded || !natW || !natH) return;
    const box = getStageBox();
    const baseScale = Math.max(box.w / natW, box.h / natH);
    const dispW = natW * baseScale * zoom;
    const dispH = natH * baseScale * zoom;
    const maxDx = Math.max(0, (dispW - box.w) / 2);
    const maxDy = Math.max(0, (dispH - box.h) / 2);
    dx = Math.max(-maxDx, Math.min(maxDx, dx));
    dy = Math.max(-maxDy, Math.min(maxDy, dy));

    const left = box.w / 2 - dispW / 2 + dx;
    const top = box.h / 2 - dispH / 2 + dy;
    imgEl.style.width = `${dispW}px`;
    imgEl.style.height = `${dispH}px`;
    imgEl.style.left = `${left}px`;
    imgEl.style.top = `${top}px`;
    imgEl.style.opacity = '1';
    zoomSlider.value = zoom.toFixed(2);
    zoomValueEl.textContent = `${zoom.toFixed(2)}x`;
  };

  let dragging = false;
  let dragPointerId = null;
  let dragStartX = 0;
  let dragStartY = 0;
  let dragOriginDx = 0;
  let dragOriginDy = 0;

  stageEl.addEventListener('pointerdown', (e) => {
    if (!imageLoaded) return;
    e.preventDefault();
    dragging = true;
    dragPointerId = e.pointerId;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    dragOriginDx = dx;
    dragOriginDy = dy;
    stageEl.style.cursor = 'grabbing';
    try {
      stageEl.setPointerCapture(e.pointerId);
    } catch (_err) {
      // Ignorar si no soporta captura
    }
  });

  stageEl.addEventListener('pointermove', (e) => {
    if (!dragging || e.pointerId !== dragPointerId) return;
    const box = getStageBox();
    const rect = stageEl.getBoundingClientRect();
    const scaleX = rect.width > 10 ? box.w / rect.width : 1;
    const scaleY = rect.height > 10 ? box.h / rect.height : 1;
    dx = dragOriginDx + (e.clientX - dragStartX) * scaleX;
    dy = dragOriginDy + (e.clientY - dragStartY) * scaleY;
    clampAndRender();
  });

  const endDrag = (e) => {
    if (!dragging || (e && dragPointerId !== null && e.pointerId !== dragPointerId)) return;
    dragging = false;
    dragPointerId = null;
    stageEl.style.cursor = 'grab';
  };
  stageEl.addEventListener('pointerup', endDrag);
  stageEl.addEventListener('pointercancel', endDrag);

  stageEl.addEventListener(
    'wheel',
    (e) => {
      if (!imageLoaded) return;
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.1 : -0.1;
      zoom = Math.max(1, Math.min(3, Number((zoom + delta).toFixed(2))));
      clampAndRender();
    },
    { passive: false }
  );

  zoomSlider.addEventListener('input', () => {
    zoom = Math.max(1, Math.min(3, Number(zoomSlider.value) || 1));
    clampAndRender();
  });

  const centerBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-sm btn-soft',
      onClick: () => {
        dx = 0;
        dy = 0;
        clampAndRender();
      },
    },
    t('Centrar', 'Center')
  );

  const fitBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-sm btn-soft',
      onClick: () => {
        zoom = 1;
        dx = 0;
        dy = 0;
        clampAndRender();
      },
    },
    t('Ajustar', 'Fit')
  );

  let resizeObs = null;
  const closeCropModal = () => {
    if (resizeObs) {
      resizeObs.disconnect();
      resizeObs = null;
    }
    backdrop.remove();
    if (prevActiveEl && typeof prevActiveEl.focus === 'function' && prevActiveEl.isConnected) {
      prevActiveEl.focus();
    }
  };

  const applyBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-primary',
      disabled: true,
      onClick: async () => {
        if (!imageLoaded || applying) return;
        applying = true;
        applyBtn.disabled = true;
        try {
          const box = getStageBox();
          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            throw new Error(t('No se pudo inicializar el lienzo de recorte.', 'Could not initialize crop canvas.'));
          }
          const exportBaseScale = Math.max(targetW / natW, targetH / natH);
          const exportW = natW * exportBaseScale * zoom;
          const exportH = natH * exportBaseScale * zoom;
          const exportLeft = targetW / 2 - exportW / 2 + (dx / box.w) * targetW;
          const exportTop = targetH / 2 - exportH / 2 + (dy / box.h) * targetH;
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          if (!isCircle) {
            ctx.fillStyle = '#0B0F19';
            ctx.fillRect(0, 0, targetW, targetH);
          }
          ctx.drawImage(imgEl, exportLeft, exportTop, exportW, exportH);
          const dataUrl = isCircle ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.92);
          if (typeof onApply === 'function') {
            await onApply(dataUrl);
          }
          closeCropModal();
        } catch (err) {
          applying = false;
          applyBtn.disabled = false;
          showToast(err?.message || t('No se pudo recortar la imagen.', 'Could not crop the image.'), 'error');
        }
      },
    },
    iconSvg('check', 13),
    t('Aplicar recorte', 'Apply crop')
  );

  const closeBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-ghost btn-icon btn-sm',
      'aria-label': t('Cerrar recorte', 'Close crop'),
      onClick: () => closeCropModal(),
    },
    iconSvg('win-close', 12)
  );

  const dialog = h(
    'div',
    {
      class: 'modal-dialog cropper-dialog-modal',
      style: { width: isCircle ? '440px' : '600px', maxWidth: '94vw' },
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': title,
      onClick: (e) => e.stopPropagation(),
    },
    h('div', { class: 'modal-header' }, h('h3', { class: 'modal-title' }, title), closeBtn),
    h(
      'div',
      { class: 'modal-body cropper-dialog-body' },
      h(
        'span',
        { style: { fontSize: '12px', color: 'var(--text-secondary)', textAlign: 'center' } },
        t('Arrastra la imagen para encuadrar y usa el zoom para ajustar la zona visible.', 'Drag the image to frame it and use zoom to adjust the visible area.')
      ),
      stageEl,
      h(
        'div',
        { class: 'cropper-dialog-controls' },
        h(
          'label',
          { class: 'cropper-dialog-zoom' },
          h('span', { style: { fontSize: '12px', color: 'var(--text-secondary)', fontWeight: '600' } }, t('Zoom', 'Zoom')),
          zoomSlider,
          zoomValueEl
        ),
        h('div', { class: 'cropper-dialog-actions' }, centerBtn, fitBtn)
      )
    ),
    h(
      'div',
      { class: 'modal-footer' },
      h('button', { type: 'button', class: 'btn', onClick: () => closeCropModal() }, t('Cancelar', 'Cancel')),
      applyBtn
    )
  );

  const backdrop = h(
    'div',
    {
      id: 'crop-modal-backdrop',
      class: 'modal-backdrop cropper-dialog-backdrop crop-modal-backdrop aegis-crop-backdrop',
      style: { zIndex: '12000' },
      onClick: () => closeCropModal(),
    },
    dialog
  );
  backdrop._closeCropper = closeCropModal;

  document.body.appendChild(backdrop);

  if (typeof ResizeObserver !== 'undefined') {
    resizeObs = new ResizeObserver(() => clampAndRender());
    resizeObs.observe(stageEl);
  }

  void resolveCropSafeImageSrc(cleanSrc).then((safeSrc) => {
    if (!backdrop.isConnected) return;
    imgEl.onload = () => {
      natW = imgEl.naturalWidth || targetW;
      natH = imgEl.naturalHeight || targetH;
      imageLoaded = true;
      applyBtn.disabled = false;
      clampAndRender();
      applyBtn.focus();
    };
    imgEl.onerror = () => {
      showToast(t('No se pudo cargar la imagen para recortar.', 'Could not load image for cropping.'), 'error');
      closeCropModal();
    };
    imgEl.src = safeSrc || cleanSrc;
  });
}

export { openProfileImageCropModal as openImageCropModal };
if (typeof window !== 'undefined') {
  window.__aegisOpenImageCropModal = openProfileImageCropModal;
}

let _reactiveUpdateRaf = 0;
function runWithReactiveUpdateGuard(fn) {
  if (typeof document !== 'undefined' && document.body) {
    document.body.classList.add('is-reactive-update');
  }
  try {
    fn();
  } finally {
    if (_reactiveUpdateRaf) {
      cancelAnimationFrame(_reactiveUpdateRaf);
      _reactiveUpdateRaf = 0;
    }
    _reactiveUpdateRaf = requestAnimationFrame(() => {
      _reactiveUpdateRaf = requestAnimationFrame(() => {
        document.body?.classList.remove('is-reactive-update');
        _reactiveUpdateRaf = 0;
      });
    });
  }
}
if (typeof window !== 'undefined') {
  window.__aegisRunReactiveUpdate = runWithReactiveUpdateGuard;
}

export function openContextHelpModal(opts = {}) {
  return openHelpModal(opts);
}

export function buildHelpQBtn(specOrTitle, summary = '', bullets = [], ariaLabel = '') {
  return buildSharedHelpQBtn(specOrTitle, summary, bullets, ariaLabel);
}

if (typeof window !== 'undefined') {
  window.__aegisOpenContextHelp = openContextHelpModal;
  window.__aegisBuildHelpQBtn = buildHelpQBtn;
}

function openOperatorEditModal() {
  const op = store.commandState.operator;
  const econ = store.economy;
  const tel = computeStrategyTelemetry();
  const lvlStats = getGlobalLevelProgress(econ.total_xp);
  const pro = isProMode();
  const titleGallery = computeProfileTitles();

  let selectedCode = PLAYER_EMBLEMS.some((p) => p.id === op.avatar_code)
    ? op.avatar_code
    : PLAYER_EMBLEMS[0].id;
  let selectedTitleId = titleGallery.equippedId;
  let selectedTitleLabel = titleGallery.equippedTitle;
  let savedAvatarPath = String(op.avatar_data_url || store.config?.profile?.avatar_data_url || '').trim();
  let savedBannerPath = String(op.banner_data_url || store.config?.profile?.banner_data_url || '').trim();
  let draftAvatarDataUrl = savedAvatarPath;
  let draftBannerDataUrl = savedBannerPath;
  const FIXED_MEDIA_CROP = { x: 50, y: 50, zoom: 1 };
  const FIXED_IMG_STYLE = {
    width: '100%',
    height: '100%',
    objectFit: 'cover',
    objectPosition: 'center',
    transform: 'none',
  };
  const currentEmblem = () => getEmblemMeta(selectedCode);

  const mainShieldEl = h('div', { class: `rpg-shield-big nv-player-emblem is-avatar tone-${currentEmblem().tone}` });
  const emblemNameLabel = h('span', { class: 'tag tag-cyan' }, t(currentEmblem().label, currentEmblem().labelEn || currentEmblem().label));
  const equippedTitlePreview = h('span', { class: pro ? 'tag' : 'tag tag-amber' }, selectedTitleLabel);
  const emblemPicker = h('div', { class: 'rpg-emblem-picker' });
  const removeAvatarBtn = h('button', { type: 'button', class: 'btn btn-sm btn-soft' }, t('Quitar', 'Remove'));

  const bannerPreviewBox = h('div', { class: 'rpg-profile-banner media-dropzone is-banner' });
  const removeBannerBtn = h('button', { type: 'button', class: 'btn btn-sm btn-soft' }, t('Quitar', 'Remove'));

  const inName = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '60',
    value: op.name,
    placeholder: term(t('Nombre de usuario', 'Username'), t('Tu nombre en Apex', 'Your name in AEGIS')),
    style: { width: '100%' },
  });

  const saveMediaSelection = async (kindLabel) => {
    const cleanName = inName.value.trim() || op.name;
    try {
      await dispatchAction('operator.update', {
        name: cleanName,
        rank: selectedTitleLabel || term(t('Perfil Ejecutivo', 'Executive Profile'), t('Iniciado de Aegis', 'Aegis Initiate')),
        equipped_title_id: selectedTitleId,
        avatar_code: selectedCode,
        avatar_data_url: draftAvatarDataUrl,
        banner_data_url: draftBannerDataUrl,
        avatar_crop: FIXED_MEDIA_CROP,
        banner_crop: FIXED_MEDIA_CROP,
        daily_goal: op.streak.daily_goal || 2,
      });
      savedAvatarPath = draftAvatarDataUrl;
      savedBannerPath = draftBannerDataUrl;
      renderBannerPreview();
      renderEmblems();
      showToast(t(`${kindLabel} guardado en el perfil.`, `${kindLabel} saved to profile.`), 'success', 2000);
    } catch (err) {
      showToast(err.message || t('No se pudo guardar la imagen.', 'Could not save image.'), 'error');
    }
  };

  const commitCroppedDraft = async (kind, croppedDataUrl) => {
    let nextValue = croppedDataUrl;
    try {
      const saved = await callSaveMediaFile({ kind, data_url: croppedDataUrl });
      if (saved && saved.crop_data_url && saved.crop_data_url.startsWith('data:image/')) {
        nextValue = saved.crop_data_url;
      }
    } catch (_err) {
      // Fallback directo al data URL recortado si el guardado en disco falla
    }
    if (kind === 'avatar') {
      draftAvatarDataUrl = nextValue;
      renderEmblems();
      showToast(t('Avatar recortado. Pulsa "Guardar" para aplicarlo.', 'Avatar cropped. Click "Save" to apply.'), 'info', 2200);
    } else {
      draftBannerDataUrl = nextValue;
      renderBannerPreview();
      showToast(t('Banner recortado. Pulsa "Guardar" para aplicarlo.', 'Banner cropped. Click "Save" to apply.'), 'info', 2200);
    }
  };

  const openCropperForKind = (kind, rawSrc) => {
    const isAvatar = kind === 'avatar';
    openProfileImageCropModal({
      src: rawSrc,
      aspectRatio: isAvatar ? 1 : 16 / 5,
      targetW: isAvatar ? 256 : 960,
      targetH: isAvatar ? 256 : 300,
      isCircle: isAvatar,
      title: isAvatar
        ? t('Recortar foto de perfil (1:1)', 'Crop profile picture (1:1)')
        : t('Recortar banner de perfil (16:5)', 'Crop profile banner (16:5)'),
      onApply: (croppedDataUrl) => commitCroppedDraft(kind, croppedDataUrl),
    });
  };

  const pickAvatarMedia = async () => {
    try {
      const res = await callPickAndSaveMedia('avatar');
      if (!res || res.cancelled) return;
      const src = res.crop_data_url || res.file_url || resolveMediaSrc(res.rel_path);
      if (src) {
        openCropperForKind('avatar', src);
      }
    } catch (err) {
      showToast(err.message || t('No se pudo seleccionar la imagen.', 'Could not pick image.'), 'error');
    }
  };

  const pickBannerMedia = async () => {
    try {
      const res = await callPickAndSaveMedia('banner');
      if (!res || res.cancelled) return;
      const src = res.crop_data_url || res.file_url || resolveMediaSrc(res.rel_path);
      if (src) {
        openCropperForKind('banner', src);
      }
    } catch (err) {
      showToast(err.message || t('No se pudo seleccionar el banner.', 'Could not pick banner.'), 'error');
    }
  };

  const renderBannerPreview = () => {
    clear(bannerPreviewBox);
    const resolvedBanner = sanitizeUrl(resolveMediaSrc(draftBannerDataUrl));
    const bannerDirty = draftBannerDataUrl !== savedBannerPath;
    if (resolvedBanner) {
      bannerPreviewBox.classList.add('has-image');
      const bannerImgEl = h('img', {
        src: resolvedBanner,
        alt: t('Banner del perfil', 'Profile banner'),
        class: 'rpg-profile-banner-img',
        style: FIXED_IMG_STYLE,
        draggable: 'false',
        onDragstart: (e) => e.preventDefault(),
        onError: () => {
          draftBannerDataUrl = '';
          renderBannerPreview();
        },
      });
      bannerPreviewBox.appendChild(bannerImgEl);
      removeBannerBtn.style.display = '';
    } else {
      bannerPreviewBox.classList.remove('has-image');
      bannerPreviewBox.appendChild(
        h('span', { class: 'rpg-banner-placeholder' }, t('Banner superior (arrastra o sube PNG, JPG, WebP o GIF)', 'Top banner (drag or upload PNG, JPG, WebP, or GIF)'))
      );
      removeBannerBtn.style.display = 'none';
    }
    bannerPreviewBox.appendChild(
      h(
        'div',
        {
          class: 'rpg-banner-actions',
          style: {
            position: 'absolute',
            right: '10px',
            bottom: '10px',
            display: 'flex',
            gap: '6px',
            zIndex: '2',
          },
        },
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-sm btn-soft',
            onClick: () => pickBannerMedia(),
          },
          iconSvg('upload', 12),
          resolvedBanner ? t('Cambiar banner', 'Change banner') : t('Subir banner', 'Upload banner')
        ),
        resolvedBanner
          ? h(
              'button',
              {
                type: 'button',
                class: 'btn btn-sm btn-soft',
                onClick: () => openCropperForKind('banner', resolvedBanner),
              },
              iconSvg('edit', 12),
              t('Recortar', 'Crop')
            )
          : null,
        resolvedBanner || bannerDirty
          ? h(
              'button',
              {
                type: 'button',
                class: `btn btn-sm ${bannerDirty ? 'btn-primary' : 'btn-soft'}`,
                onClick: () => saveMediaSelection('Banner'),
              },
              iconSvg('check', 12),
              t('Guardar', 'Save')
            )
          : null,
        removeBannerBtn
      )
    );
  };

  removeBannerBtn.addEventListener('click', () => {
    draftBannerDataUrl = '';
    renderBannerPreview();
  });

  removeAvatarBtn.addEventListener('click', () => {
    draftAvatarDataUrl = '';
    renderEmblems();
  });

  const avatarActionsWrap = h('div', {
    style: { display: 'flex', flexWrap: 'wrap', gap: '6px', justifyContent: 'center' },
  });

  const renderEmblems = () => {
    const em = currentEmblem();
    mainShieldEl.className = `rpg-shield-big nv-player-emblem media-dropzone is-avatar tone-${em.tone}`;
    clear(mainShieldEl);
    const resolvedAvatar = sanitizeUrl(resolveMediaSrc(draftAvatarDataUrl));
    const avatarDirty = draftAvatarDataUrl !== savedAvatarPath;
    if (resolvedAvatar) {
      mainShieldEl.classList.add('has-image');
      const avatarImgEl = h('img', {
        src: resolvedAvatar,
        alt: op.name,
        class: 'rpg-avatar-img',
        style: FIXED_IMG_STYLE,
        draggable: 'false',
        onDragstart: (e) => e.preventDefault(),
        onError: () => {
          draftAvatarDataUrl = '';
          renderEmblems();
        },
      });
      mainShieldEl.appendChild(avatarImgEl);
      emblemNameLabel.textContent = t('Imagen local', 'Local image');
      removeAvatarBtn.style.display = '';
    } else {
      mainShieldEl.classList.remove('has-image');
      mainShieldEl.appendChild(iconSvg(em.icon, 36));
      emblemNameLabel.textContent = t(em.label, em.labelEn || em.label);
      removeAvatarBtn.style.display = 'none';
    }

    clear(avatarActionsWrap);
    avatarActionsWrap.append(
      ...[
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-sm btn-soft',
            onClick: () => pickAvatarMedia(),
          },
          iconSvg('image', 12),
          draftAvatarDataUrl ? t('Cambiar foto / GIF', 'Change photo / GIF') : t('Subir foto / GIF', 'Upload photo / GIF')
        ),
        resolvedAvatar
          ? h(
              'button',
              {
                type: 'button',
                class: 'btn btn-sm btn-soft',
                onClick: () => openCropperForKind('avatar', resolvedAvatar),
              },
              iconSvg('edit', 12),
              t('Recortar', 'Crop')
            )
          : null,
        resolvedAvatar || avatarDirty
          ? h(
              'button',
              {
                type: 'button',
                class: `btn btn-sm ${avatarDirty ? 'btn-primary' : 'btn-soft'}`,
                onClick: () => saveMediaSelection('Avatar'),
              },
              iconSvg('check', 12),
              t('Guardar', 'Save')
            )
          : null,
        removeAvatarBtn,
      ].filter(Boolean)
    );

    clear(emblemPicker);
    for (const preset of PLAYER_EMBLEMS) {
      emblemPicker.appendChild(
        h(
          'button',
          {
            type: 'button',
            class: `rpg-emblem-opt ${!draftAvatarDataUrl && selectedCode === preset.id ? 'active' : ''}`,
            onClick: () => {
              selectedCode = preset.id;
              draftAvatarDataUrl = '';
              renderEmblems();
            },
          },
          iconSvg(preset.icon, 15),
          t(preset.label, preset.labelEn || preset.label)
        )
      );
    }
  };

  attachMediaDropzone(bannerPreviewBox, 'banner', (dataUrl) => {
    openCropperForKind('banner', dataUrl);
  });
  attachMediaDropzone(mainShieldEl, 'avatar', (dataUrl) => {
    openCropperForKind('avatar', dataUrl);
  });

  renderBannerPreview();
  renderEmblems();

  const xpFill = h('div', { class: 'nv-player-xp-fill' });
  xpFill.style.width = `${lvlStats.pct}%`;

  const streakCount = getGeneralAppStreakDays();
  const completedCount = Number(tel.completedNodesCount) || 0;
  const totalNodesCount = Number(tel.totalNodesCount) || 0;

  const summaryStatStyle = {
    padding: '8px 10px',
    borderRadius: '9px',
    background: 'rgba(127, 127, 127, 0.08)',
    border: '1px solid var(--border-subtle)',
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
  };
  const summaryLabelStyle = { fontSize: '10.5px', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' };
  const summaryValStyle = { fontSize: '14px', color: 'var(--text-primary)' };
  const summarySubStyle = { fontSize: '11px', color: 'var(--text-secondary)' };

  const summaryStrip = h(
    'div',
    { class: 'rpg-stats-summary' },
    !pro
      ? h(
          'div',
          { class: 'rpg-only', style: summaryStatStyle },
          h('span', { style: summaryLabelStyle }, t('Nivel Global', 'Global Level')),
          h('strong', { class: 'mono', style: summaryValStyle }, t(`Nivel ${lvlStats.level}`, `Level ${lvlStats.level}`)),
          h('span', { style: summarySubStyle }, t(`${lvlStats.totalXp} XP totales`, `${lvlStats.totalXp} total XP`))
        )
      : h(
          'div',
          { style: summaryStatStyle },
          h('span', { style: summaryLabelStyle }, t('Entradas Wiki', 'Wiki Entries')),
          h('strong', { class: 'mono', style: summaryValStyle }, t(`${tel.codexEntitiesCount || 0} fichas`, `${tel.codexEntitiesCount || 0} entries`)),
          h('span', { style: summarySubStyle }, t('Base de conocimiento', 'Knowledge base'))
        ),
    h(
      'div',
      { style: summaryStatStyle },
      h('span', { style: summaryLabelStyle }, term(t('Constancia', 'Consistency'), t('Racha Activa', 'Active Streak'))),
      h('strong', { class: 'mono', style: summaryValStyle }, `${streakCount} ${streakCount === 1 ? t('día', 'day') : t('días', 'days')}`),
      h(
        'span',
        { style: summarySubStyle },
        pro
          ? t(`Meta diaria: ${op.streak?.daily_goal || 2} tareas`, `Daily goal: ${op.streak?.daily_goal || 2} tasks`)
          : t(`${Number(op.streak?.shields) || 0} escudos protectores`, `${Number(op.streak?.shields) || 0} protective shields`)
      )
    ),
    h(
      'div',
      { style: summaryStatStyle },
      h('span', { style: summaryLabelStyle }, term(t('Objetivos', 'Objectives'), t('Metas Completadas', 'Completed Goals'))),
      h('strong', { class: 'mono', style: summaryValStyle }, `${completedCount} / ${totalNodesCount}`),
      h('span', { style: summarySubStyle }, t(`${tel.totalDoneTasks || 0} tareas completadas`, `${tel.totalDoneTasks || 0} completed tasks`))
    )
  );

  const unlockedCount = titleGallery.items.filter((i) => i.unlocked).length;
  const titleGalleryGrid = h('div', { class: 'title-gallery-grid' });

  const renderTitleGallery = () => {
    clear(titleGalleryGrid);
    equippedTitlePreview.textContent = selectedTitleLabel;

    for (const item of titleGallery.items) {
      const isEquipped = item.id === selectedTitleId;
      const fillEl = h('div', { class: 'title-badge-progress-fill' });
      fillEl.style.width = `${Math.max(4, item.pct)}%`;

      const actionEl = item.unlocked
        ? isEquipped
          ? h('span', { class: pro ? 'tag tag-cyan' : 'tag tag-amber' }, iconSvg('check', 11), t('Activa', 'Active'))
          : h(
              'button',
              {
                type: 'button',
                class: 'btn btn-sm btn-soft title-equip-btn',
                onClick: () => {
                  selectedTitleId = item.id;
                  selectedTitleLabel = item.title;
                  renderTitleGallery();
                },
              },
              term(t('Seleccionar', 'Select'), t('Equipar', 'Equip'))
            )
        : h('span', { class: 'tag tag-muted' }, iconSvg('lock', 11), t('Bloqueado', 'Locked'));

      titleGalleryGrid.appendChild(
        h(
          'div',
          {
            class: `title-badge-card ${item.unlocked ? 'unlocked' : 'locked'} ${isEquipped ? 'equipped' : ''}`,
          },
          h(
            'div',
            { class: 'title-badge-head' },
            h(
              'span',
              { class: `nv-nav-icon ${item.unlocked ? `tone-${item.tone}` : ''}` },
              iconSvg(item.unlocked ? item.icon : 'lock', 15)
            ),
            h(
              'div',
              { class: 'title-badge-meta' },
              h(
                'strong',
                {
                  class: 'title-badge-name',
                  style: { whiteSpace: 'normal', overflow: 'visible', textOverflow: 'unset', wordBreak: 'break-word' },
                },
                item.title
              ),
              h('span', { class: 'title-badge-cat' }, item.category)
            )
          ),
          h('div', { class: 'title-badge-desc' }, item.desc),
          h(
            'div',
            { class: 'title-badge-progress' },
            h('div', { class: 'title-badge-progress-track' }, fillEl),
            h(
              'div',
              {
                class: 'title-badge-foot',
                style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' },
              },
              h('span', { class: 'mono title-badge-req' }, item.requirementText),
              actionEl
            )
          )
        )
      );
    }
  };
  renderTitleGallery();

  const branchBars = !pro
    ? h(
        'div',
        { class: 'rpg-only', style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
        ...Object.entries(BRANCH_THEMES).map(([key, theme]) => {
          const info = tel.attributeLevels[key] || { level: 1, pct: 0, xp: 0 };
          const fill = h('div', { class: 'attr-visual-fill' });
          fill.style.width = `${Math.max(6, info.pct || 0)}%`;
          fill.style.background = theme.gradient;
          return h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: '4px' } },
            h(
              'div',
              { style: { display: 'flex', justifyContent: 'space-between', fontSize: '12px' } },
              h('span', { style: { color: 'var(--text-primary)', fontWeight: '600' } }, getAttributeLabel(key)),
              h('span', { class: 'mono', style: { color: theme.color, fontSize: '11.5px' } }, `${t('Nv.', 'Lv.')} ${info.level} · ${info.xp} XP`)
            ),
            h('div', { class: 'attr-visual-bar' }, fill)
          );
        })
      )
    : null;

  const leftCol = h(
    'div',
    { class: 'rpg-shield-showcase' },
    mainShieldEl,
    h('div', { style: { fontSize: '16px', fontWeight: '700', color: 'var(--text-primary)' } }, op.name),
    equippedTitlePreview,
    emblemNameLabel,
    avatarActionsWrap,
  );

  const rightCol = h(
    'div',
    { style: { display: 'flex', flexDirection: 'column', gap: '14px', minWidth: '0' } },
    summaryStrip,
    h('div', { class: 'form-field', style: { width: '100%' } }, h('label', { class: 'form-label' }, t('Nombre', 'Name')), inName),
    h(
      'div',
      { class: 'form-field' },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' } },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '6px' } },
          h('label', { class: 'form-label', style: { margin: '0' } }, term(t('Credenciales Desbloqueadas', 'Unlocked Credentials'), t('Galería de Títulos Desbloqueables', 'Unlockable Title Gallery'))),
          buildHelpQBtn(
            t('Títulos y Credenciales de Perfil', 'Profile Titles & Credentials'),
            t(
              'Los títulos se desbloquean automáticamente según tu constancia, metas, finanzas y entradas en la Wiki.',
              'Titles unlock automatically from your streaks, objectives, finances, and Wiki entries.'
            ),
            [
              t('Haz clic en "Equipar" o "Seleccionar" sobre cualquier tarjeta desbloqueada para mostrarla junto a tu perfil.', 'Click "Equip" or "Select" on any unlocked badge to display it on your profile.'),
              t('Puedes subir o recortar tu avatar y banner con el botón "Subir" o arrastrando una imagen sobre ellos.', 'Upload or crop your avatar and banner using Upload or by dragging an image onto them.'),
            ]
          )
        ),
        h('span', { class: 'code-pill' }, t(`${unlockedCount} / ${titleGallery.items.length} disponibles`, `${unlockedCount} / ${titleGallery.items.length} unlocked`))
      ),
      titleGalleryGrid
    ),
    h('div', { class: 'form-field' }, h('label', { class: 'form-label' }, term(t('Emblema de Perfil', 'Profile Emblem'), t('Escudo del Jugador', 'Player Crest'))), emblemPicker),
    branchBars ? h('div', { class: 'form-field rpg-only' }, h('label', { class: 'form-label' }, t('Dominio por Rama', 'Branch Mastery')), branchBars) : null
  );

  const modalBody = h(
    'div',
    { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
    bannerPreviewBox,
    h('div', { class: 'rpg-profile-layout' }, leftCol, rightCol)
  );

  openModal({
    title: term(t('Perfil y Credenciales', 'Profile & Credentials'), t('Perfil de Jugador', 'Player Profile')),
    wide: true,
    width: '820px',
    dialogClass: 'profile-modal-dialog',
    body: modalBody,
    footer: [
      h('button', { type: 'button', class: 'btn', onClick: () => closeModal() }, t('Cancelar', 'Cancel')),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-primary',
          onClick: async () => {
            const cleanName = inName.value.trim();
            if (!cleanName) {
              showToast(t('El nombre es obligatorio.', 'Name is required.'), 'error');
              return;
            }
            try {
              await dispatchAction('operator.update', {
                name: cleanName,
                rank: selectedTitleLabel || term(t('Perfil Ejecutivo', 'Executive Profile'), t('Iniciado de Aegis', 'Aegis Initiate')),
                equipped_title_id: selectedTitleId,
                avatar_code: selectedCode,
                avatar_data_url: draftAvatarDataUrl,
                banner_data_url: draftBannerDataUrl,
                avatar_crop: FIXED_MEDIA_CROP,
                banner_crop: FIXED_MEDIA_CROP,
                daily_goal: op.streak.daily_goal || 2,
              });
              closeModal();
              showToast(t('Perfil actualizado.', 'Profile updated.'), 'success', 2000);
            } catch (err) {
              showToast(err.message, 'error');
            }
          },
        },
        t('Guardar Perfil', 'Save Profile')
      ),
    ],
  });
}

// ============================================================================
// Hub Central OS (.hub-os-home) — Estructura Bento OS Asimétrica + Íconos 3D
// ============================================================================
function renderHubModule(container, params = {}) {
  clear(container);

  // Nuevo Hub Bento liviano (HTML/CSS/JS puro, compatible con Bento Superior y Sidebar Clásica)
  renderBentoHub(container, {
    onLaunchModule: (modId, viewId = null, extraParams = {}) => navigateToSuperApp(modId, viewId, extraParams),
    onActivateModule: (modId, cb, enableFlag = true) => promptInstallOptionalModule(modId, cb, enableFlag),
    onOpenSettings: () => navigateToView('settings'),
    onOpenSearch: () => openQuickSearchModal(),
    onOpenProfileModules: () => openModulesQuickSheet(),
    onOpenProfile: () => openProfileModalV2(),
    onRefresh: () => renderHubModule(container, params),
  });
  return;
}

export { renderHubModule as renderHubView };

/**
 * Acción Rápida (QoL) desde el botón `+` del rail del Hub:
 * permite cargar un gasto/ingreso en lenguaje natural ("$4500 café", "+150000 sueldo"),
 * una tarea rápida ("t: llamar al médico") o saltar en 1 clic a Ocio / Strata.
 */
function openQuickAddHubModal() {
  const inputEl = h('input', {
    type: 'text',
    class: 'input',
    'data-hub-quick-add-input': '1',
    placeholder: t('Ej: "$4500 café", "+120000 sueldo" o "t: estudiar historia"', 'e.g. "$4500 coffee", "+120000 salary", or "t: study history"'),
    style: { width: '100%', fontSize: '14px' },
  });
  const hintEl = h(
    'div',
    { class: 'sub-hint', style: { fontSize: '12px', marginTop: '6px' } },
    t('Detecta automáticamente gasto, ingreso (+) o tarea diaria (t:).', 'Auto-detects expense, income (+), or daily task (t:).')
  );

  const submitQuick = async () => {
    const raw = String(inputEl.value || '').trim();
    if (!raw) return;
    try {
      if (/^t[:\s]/i.test(raw)) {
        const title = raw.replace(/^t[:\s]+/i, '').trim();
        if (!title) return;
        await dispatchAction('task.create', { title, category: 'daily', difficulty: 'medium', attribute: 'discipline' });
        closeModal();
        showToast(t(`Tarea agregada: ${title}`, `Task added: ${title}`), 'success', 2000);
        return;
      }
      const isInc = raw.startsWith('+');
      const cleaned = raw.replace(/^[+-]\s*/, '');
      const m = cleaned.match(/\$?\s*(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)/);
      if (m) {
        const cents = parseMoneyInputToCents(m[1]);
        if (Number.isFinite(cents) && cents > 0) {
          const concept = cleaned.replace(m[0], '').trim() || (isInc ? t('Ingreso rápido', 'Quick income') : t('Gasto rápido', 'Quick expense'));
          const defAcc = (store.commandState?.treasury?.sub_accounts || [])[0]?.id || null;
          await dispatchAction('treasury.save_tx', {
            kind: isInc ? 'income' : 'expense',
            amount_cents: cents,
            category: isInc ? 'salary' : 'general',
            concept,
            date: currentLocalDateStr(),
            account_id: defAcc,
          });
          closeModal();
          showToast(t(`${isInc ? 'Ingreso' : 'Gasto'} registrado: ${concept}`, `${isInc ? 'Income' : 'Expense'} saved: ${concept}`), 'success', 2000);
          return;
        }
      }
      // Si no tiene monto, crear como tarea del día
      await dispatchAction('task.create', { title: raw, category: 'daily', difficulty: 'medium', attribute: 'discipline' });
      closeModal();
      showToast(t(`Tarea agregada: ${raw}`, `Task added: ${raw}`), 'success', 2000);
    } catch (err) {
      showToast(err?.message || t('No se pudo registrar la acción rápida.', 'Quick action failed.'), 'error');
    }
  };

  inputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void submitQuick();
    }
  });

  openModal({
    title: t('⚡ Acción rápida', '⚡ Quick Add'),
    width: '480px',
    body: h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
      inputEl,
      hintEl,
      h(
        'div',
        { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', paddingTop: '4px' } },
        h('button', { type: 'button', class: 'vnext-pill-btn', onClick: () => { closeModal(); navigateToSuperApp('finance', 'movements'); } }, '💳 Finanzas'),
        h('button', { type: 'button', class: 'vnext-pill-btn', onClick: () => { closeModal(); navigateToSuperApp('entertainment', 'entertainment-media'); } }, '🎬 Entretenimiento'),
        h('button', { type: 'button', class: 'vnext-pill-btn', onClick: () => { closeModal(); navigateToSuperApp('strata', 'strata-home'); } }, '📝 Nuevo .strata')
      )
    ),
    footer: [
      h('button', { type: 'button', class: 'vnext-pill-btn', onClick: () => closeModal() }, t('Cancelar', 'Cancel')),
      h('button', { type: 'button', class: 'vnext-pill-btn is-accent', 'data-hub-quick-add-submit': '1', onClick: () => void submitQuick() }, t('Guardar', 'Save')),
    ],
  });
  window.setTimeout(() => inputEl.focus(), 40);
}

// ============================================================================
// Paleta de Comandos Mejorada (Ctrl+K): Apps + Temas + Acciones + Datos
// ============================================================================
function openQuickSearchModal() {
  const searchInput = h('input', {
    type: 'search',
    class: 'input',
    'data-cmd-palette-input': '1',
    placeholder: t('Escribí "$4500 comida kiosco", "+120000 sueldo", "tarea repasar mañana" o buscá…', 'Type "$4500 food kiosk", "+120000 salary", "tarea study tomorrow" or search…'),
    style: { width: '100%' },
  });
  const resultsBox = h('div', { class: 'cmd-palette-list' });
  let selectedIndex = 0;

  function parseNaturalQuickEntry(raw) {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return null;

    // 1. Entrada rápida financiera: "$4500 comida kiosco" | "-4500 comida" | "+120000 sueldo"
    const finMatch = trimmed.match(/^([+-])?\s*\$?\s*(\d+(?:[.,]\d{1,2})?)\s+(.+)$/);
    if (finMatch && (trimmed.startsWith('$') || trimmed.startsWith('+') || trimmed.startsWith('-'))) {
      const sign = finMatch[1] || '-';
      const rawAmt = Number(String(finMatch[2]).replace(',', '.'));
      const rest = String(finMatch[3] || '').trim();
      if (Number.isFinite(rawAmt) && rawAmt > 0 && rest) {
        const isIncome = sign === '+';
        const amountCents = Math.round(rawAmt * 100);
        const tokens = rest.split(/\s+/);
        const firstLow = tokens[0].toLowerCase();
        const catMap = {
          comida: { id: 'survival', label: 'Comida' },
          super: { id: 'survival', label: 'Supermercado' },
          almuerzo: { id: 'survival', label: 'Comida' },
          cena: { id: 'survival', label: 'Comida' },
          cafe: { id: 'survival', label: 'Comida' },
          transporte: { id: 'survival', label: 'Transporte' },
          nafta: { id: 'survival', label: 'Transporte' },
          ocio: { id: 'leisure', label: 'Ocio' },
          cine: { id: 'leisure', label: 'Ocio' },
          juego: { id: 'leisure', label: 'Ocio' },
          estudio: { id: 'study', label: 'Estudio' },
          libro: { id: 'study', label: 'Estudio' },
          sueldo: { id: 'salary', label: 'Sueldo' },
          salario: { id: 'salary', label: 'Sueldo' },
          cobro: { id: 'salary', label: 'Ingreso' },
          freelance: { id: 'extraordinary_inc', label: 'Freelance' },
        };
        const hitCat = catMap[firstLow] || (isIncome ? { id: 'salary', label: 'Ingreso' } : { id: 'general', label: 'General' });
        const concept = (catMap[firstLow] && tokens.length > 1 ? tokens.slice(1).join(' ') : rest).slice(0, 120);
        const fmtAmt = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 }).format(rawAmt);
        const todayIso = currentLocalDateStr();
        return {
          section: t('Entrada rápida (Enter)', 'Quick Entry (Enter)'),
          icon: 'wallet',
          title: isIncome
            ? `Crear ingreso $ ${fmtAmt} · Categoría: ${hitCat.label} · ${concept}`
            : `Crear gasto $ ${fmtAmt} · Categoría: ${hitCat.label} · Comercio/Concepto: ${concept}`,
          meta: t('Presioná Enter para registrar al instante en Finanzas → Movimientos', 'Press Enter to log immediately in Finance → Ledger'),
          badge: isIncome ? t('Ingreso', 'Income') : t('Gasto', 'Expense'),
          onPick: async () => {
            try {
              const accId = store.commandState?.treasury?.sub_accounts?.[0]?.id || undefined;
              await dispatchAction(
                'treasury.save_tx',
                {
                  kind: isIncome ? 'income' : 'expense',
                  amount_cents: amountCents,
                  category: hitCat.id,
                  concept,
                  account_id: accId,
                  date: todayIso,
                },
                { recordUndo: false }
              );
              showToast(
                isIncome ? `✓ Ingreso $ ${fmtAmt} registrado (${concept}).` : `✓ Gasto $ ${fmtAmt} registrado (${concept}).`,
                'success',
                2400
              );
              renderActiveViewport();
            } catch (err) {
              showToast(err?.message || t('Error registrando movimiento rápido.', 'Quick movement failed.'), 'error');
            }
          },
        };
      }
    }

    // 2. Entrada rápida de tarea: "tarea repasar finanzas mañana" | "t: estudiar para parcial"
    const taskMatch = trimmed.match(/^(?:tarea|t:)\s+(.+)$/i);
    if (taskMatch) {
      let bodyText = String(taskMatch[1] || '').trim();
      if (bodyText) {
        let isTomorrow = false;
        if (/\b(mañana|manana|tomorrow)\b/i.test(bodyText)) {
          isTomorrow = true;
          bodyText = bodyText.replace(/\b(mañana|manana|tomorrow)\b/gi, '').replace(/\s{2,}/g, ' ').trim();
        }
        const cleanTitle = (bodyText || taskMatch[1].trim()).slice(0, 120);
        const dt = new Date();
        if (isTomorrow) dt.setDate(dt.getDate() + 1);
        const dueIso = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
        return {
          section: t('Entrada rápida (Enter)', 'Quick Entry (Enter)'),
          icon: 'plus',
          title: `Crear tarea: "${cleanTitle}" (${isTomorrow ? t('Mañana / Semana', 'Tomorrow / Week') : t('Hoy', 'Today')})`,
          meta: t('Presioná Enter para agregar directo a Desarrollo → Hoy / Semana', 'Press Enter to add directly to Growth → Today / Week'),
          badge: isTomorrow ? t('Semana', 'Week') : t('Hoy', 'Today'),
          onPick: async () => {
            try {
              await dispatchAction(
                'task.create',
                {
                  title: cleanTitle,
                  category: isTomorrow ? 'weekly' : 'daily',
                  difficulty: 'medium',
                  attribute: /finanz|pago|sueldo|banco|tarjet|gasto/i.test(cleanTitle) ? 'finance' : 'discipline',
                  due_date: dueIso,
                },
                { recordUndo: false }
              );
              showToast(`✓ Tarea creada: "${cleanTitle}".`, 'success', 2400);
              renderActiveViewport();
            } catch (err) {
              showToast(err?.message || t('Error creando tarea rápida.', 'Quick task failed.'), 'error');
            }
          },
        };
      }
    }
    return null;
  }

  function collectResults(rawQuery) {
    const q = rawQuery.trim().toLowerCase();
    const items = [];
    const quickParsed = parseNaturalQuickEntry(rawQuery);
    if (quickParsed) {
      items.push(quickParsed);
    }
    const secApps = t('Aplicaciones', 'Applications');
    const secActions = t('Acciones', 'Actions');
    const secThemes = t('Temas', 'Themes');
    const secWiki = 'Wiki';
    const secWikiItems = t('Fichas Wiki', 'Wiki Entries');
    const secGoals = t('Objetivos', 'Objectives');
    const secTasks = t('Tareas', 'Tasks');
    const secFinance = t('Finanzas', 'Finance');

    // 1. Lanzador de Super-Apps y Vistas
    const navCommands = [
      { section: secApps, icon: 'crest-hub', title: t('Hub Central', 'Central Hub'), meta: t('Inicio del sistema', 'System home'), badge: 'Ctrl+0', onPick: () => navigateToView('hub') },
      { section: secApps, icon: 'calendar', title: t('Desarrollo Personal · Hoy & Enfoque', 'Personal Growth · Today & Focus'), meta: t('Tareas, hábitos y Pomodoro', 'Tasks, habits, and Pomodoro'), badge: 'Ctrl+1', onPick: () => navigateToSuperApp('growth', 'command') },
      { section: secApps, icon: 'tree', title: t('Desarrollo Personal · Mapa de Objetivos', 'Personal Growth · Objective Map'), meta: t('Árbol táctico por ramas', 'Branch-based tactical tree'), badge: 'Ctrl+2', onPick: () => navigateToSuperApp('growth', 'missions') },
      { section: secApps, icon: 'calendar', title: t('Calendario Unificado (Personal, Finanzas, Bóveda y Feriados)', 'Unified Calendar (Personal, Finance, Vault & Holidays)'), meta: t('Vista Mes, Semana y Timeline con capas por color + Radar', 'Month, Week & Timeline views with color layers + Radar'), badge: 'Global', onPick: () => openUnifiedCalendarModal({ context: 'hub', onNavigate: (modId, vId) => navigateToSuperApp(modId, vId) }) },
      { section: secApps, icon: 'folder', title: t('Archivero Mensual y Anual (Apex Wrapped)', 'Monthly & Annual Archive (Apex Wrapped)'), meta: t('Cierres mensuales, obras, hábitos, enfoque y exportación PNG', 'Monthly/annual unified summary & PNG export'), badge: 'Global', onPick: () => openUnifiedArchiveModal() },
      { section: secApps, icon: 'file-text', title: t('Desarrollo Personal · Currículum / CV', 'Personal Growth · Resume / CV Studio'), meta: t('Constructor de CV, versiones, ATS Harvard, PDF A4 y DOCX', 'CV Studio, versions, ATS Harvard, A4 PDF & DOCX'), badge: 'CV', onPick: () => navigateToSuperApp('growth', 'growth-cv') },
      { section: secApps, icon: 'crest-finance', title: t('Finanzas · Panel Financiero', 'Finance · Finance Dashboard'), meta: t('Saldo disponible, fórmula del mes y gráficos Bento', 'Balance, monthly formula & Bento charts'), badge: 'Ctrl+3', onPick: () => navigateToSuperApp('finance', 'wallet', { walletTab: 'panel' }) },
      { section: secApps, icon: 'trending', title: t('Finanzas · BI Personal (Diagnóstico en 3 frases)', 'Finance · Personal BI'), meta: t('Diagnóstico automático, Pareto, Burn-Rate y Evolución Patrimonial', 'Automated insights, Pareto, Burn-Rate & Net Worth'), badge: secFinance, onPick: () => navigateToSuperApp('finance', 'wallet', { walletTab: 'bi' }) },
      { section: secApps, icon: 'wallet', title: t('Finanzas · Movimientos y Cuentas', 'Finance · Transactions & Accounts'), meta: t('Billeteras, tarjetas de crédito y libro diario', 'Wallets, credit cards & ledger'), badge: secFinance, onPick: () => navigateToSuperApp('finance', 'movements', { movementsTab: 'ledger' }) },
      { section: secApps, icon: 'calendar', title: t('Finanzas · Calendario Financiero', 'Finance · Calendar'), meta: t('Vencimientos, cuotas, fijos y flujo mensual', 'Due dates, installments, bills, and monthly cashflow'), badge: secFinance, onPick: () => navigateToSuperApp('finance', 'movements', { movementsTab: 'calendar' }) },
      { section: secApps, icon: 'receipt', title: t('Finanzas · Sueldo e Ingresos (Valor Hora / SAC)', 'Finance · Salary & Income (Hourly / Bonus)'), meta: t('Recibo mes a mes, valor de tu hora, aguinaldo y simulador +X%', 'Monthly payslip, hourly work rate, bonus & raise simulator'), badge: secFinance, onPick: () => navigateToSuperApp('finance', 'movements', { movementsTab: 'salary' }) },
      { section: secApps, icon: 'receipt', title: t('Finanzas · Pagos y Deudas (Servicios)', 'Finance · Bills & Debts'), meta: t('Boletas, vencimientos, luz, educación, salud e impuestos', 'Bills, due dates, utilities, education, health & taxes'), badge: secFinance, onPick: () => navigateToSuperApp('finance', 'obligations', { obligationsTab: 'bills' }) },
      { section: secApps, icon: 'credit-card', title: t('Finanzas · Deudas, Cuotas y Préstamos (UVA / Plan Auto)', 'Finance · Debts, Installments & Loans (UVA / Auto)'), meta: t('Compras en cuotas, préstamos bancarios, hipotecarios UVA y planes de ahorro', 'Installment purchases, personal, UVA mortgages & auto savings plans'), badge: secFinance, onPick: () => navigateToSuperApp('finance', 'obligations', { obligationsTab: 'debts' }) },
      { section: secApps, icon: 'trending', title: t('Finanzas · Inversiones y Ahorro', 'Finance · Investments & Savings'), meta: t('Plazo fijo, FCI, CEDEARs, acciones, cripto y reserva de ahorro', 'Term deposits, funds, stocks, crypto & savings portfolio'), badge: secFinance, onPick: () => navigateToSuperApp('finance', 'obligations', { obligationsTab: 'investments' }) },
      { section: secApps, icon: 'pantry', title: t('Finanzas · Despensa y Stock', 'Finance · Pantry & Stock'), meta: t('Consumibles, Colección conectada a Entretenimiento y Bienes Durables', 'Consumables, Collection linked to Entertainment & Durable Goods'), badge: secFinance, onPick: () => navigateToSuperApp('finance', 'stock') },
      { section: secApps, icon: 'target', title: t('Finanzas · Presupuesto y Metas', 'Finance · Budgets & Goals'), meta: t('Límites mensuales y simulador de metas', 'Monthly limits and goal simulator'), badge: secFinance, onPick: () => navigateToSuperApp('finance', 'budget') },
      { section: secApps, icon: 'percent', title: t('Finanzas · Inflación (IPC)', 'Finance · Inflation (CPI)'), meta: t('IPC oficial por API y ajuste por inflación', 'Official API CPI and inflation adjustment'), badge: secFinance, onPick: () => navigateToSuperApp('finance', 'inflation', { inflationTab: 'ipc' }) },
      { section: secApps, icon: 'dollar-sign', title: t('Finanzas · Dólar (Blue, MEP, Tarjeta y Sueldo en USD)', 'Finance · USD (Blue, MEP, Card & Salary in USD)'), meta: t('Cotizaciones Argentina en vivo, brecha y comparador MEP vs. Tarjeta', 'Live Argentina FX quotes, spread & MEP vs. Card advisor'), badge: secFinance, onPick: () => navigateToSuperApp('finance', 'inflation', { inflationTab: 'dollar' }) },
      { section: secApps, icon: 'film', title: t('Entretenimiento (Películas, Series, Libros y Juegos)', 'Entertainment (Movies, Series, Books & Games)'), meta: t('Catálogo visual, pósters y estadísticas', 'Visual catalog, posters & analytics'), badge: 'Ctrl+8', onPick: () => navigateToSuperApp('entertainment', 'entertainment-media') },
      { section: secApps, icon: 'crest-wiki', title: t('Wiki / Códice', 'Wiki / Codex'), meta: t('Enciclopedia relacional', 'Relational encyclopedia'), badge: 'Ctrl+5', onPick: () => navigateToSuperApp('wiki', 'codex') },
      { section: secApps, icon: 'graph', title: t('Wiki · Grafo Relacional', 'Wiki · Relation Graph'), meta: t('Mapa de conexiones', 'Connections map'), badge: t('Grafo', 'Graph'), onPick: () => navigateToSuperApp('wiki', 'codex-graph') },
      { section: secApps, icon: 'crest-strata', title: 'Strata Studio', meta: t('Estudio editorial y novelas por capas (.strata)', 'Layered editorial and novel studio (.strata)'), badge: t('Escritura', 'Writing'), onPick: () => navigateToSuperApp('strata') },
      { section: secApps, icon: 'crest-settings', title: t('Ajustes', 'Settings'), meta: t('Temas, idioma, animaciones y respaldos', 'Themes, language, animations, and backups'), badge: 'Ctrl+6', onPick: () => navigateToView('settings') },
    ];
    if (!isProMode()) {
      navCommands.splice(4, 0, {
        section: secApps,
        icon: 'gift',
        title: t('Desarrollo Personal · Recompensas', 'Personal Growth · Rewards'),
        meta: t('Tienda de premios (RPG)', 'Reward shop (RPG)'),
        badge: 'Ctrl+4',
        onPick: () => navigateToSuperApp('growth', 'shop'),
      });
    }
    for (const cmd of navCommands) {
      if (!q || `${cmd.title} ${cmd.meta}`.toLowerCase().includes(q)) {
        items.push(cmd);
      }
    }

    // 2. Acciones rápidas y Anotadores instantáneos (Ctrl+K)
    const openScorer = (mode) => {
      window.__apexBoardGamesJump = { tab: 'scorer', scorerMode: mode };
      navigateToSuperApp('entertainment', 'entertainment-boardgames');
    };
    const quickActions = [
      { section: secActions, icon: 'wallet', title: t('+ Nuevo movimiento', '+ New movement'), meta: t('Registrar gasto o ingreso en Finanzas', 'Log expense or income in Finance'), badge: secFinance, onPick: () => void loadTreasuryModule().then((m) => m.openEditTxModal(null)) },
      { section: secActions, icon: 'plus', title: t('+ Nueva tarea', '+ New task'), meta: t('Crear en Agenda de Hoy', 'Create in Today Agenda'), badge: 'Ctrl+N', onPick: () => void loadCommandModule().then((m) => m.openTaskModal(null, 'daily')) },
      { section: secActions, icon: 'sparkles', title: t('Revisión Semanal guiada (5 min)', 'Guided Weekly Review (5 min)'), meta: t('Tareas vencidas, hábitos, despensa y pagos fijos pendientes', 'Overdue tasks, habits, pantry restock & pending fixed bills'), badge: t('Hoy', 'Today'), onPick: () => void loadCommandModule().then((m) => m.openWeeklyReviewModal()) },
      { section: secActions, icon: 'trophy', title: t('+ Registrar partida', '+ Log board game match'), meta: t('Modal ágil de 5s en Juegos de mesa', '5s quick match modal in Board Games'), badge: t('Mesa', 'Tabletop'), onPick: () => void import('./modules/boardgames.js').then((m) => m.openQuickMatchModal()) },
      { section: secActions, icon: 'receipt', title: t('+ Dividir cuenta (Vaquita)', '+ Split bill (Vaquita)'), meta: t('Repartir gasto con Contactos Amistosos y Me deben', 'Split expense with Friend contacts & Owed to me'), badge: secFinance, onPick: () => void import('./modules/contacts.js').then((m) => m.openVaquitaModal()) },
      {
        section: secActions,
        icon: 'calendar',
        title: t('Abrir Radar de Vencimientos (30 días)', 'Open 30-Day Expiration Radar'),
        meta: t('Servicios impagos, tarjetas, seguros/garantías y despensa por vencer', 'Unpaid bills, cards, insurance/warranties & expiring pantry'),
        badge: secFinance,
        onPick: () => void import('./modules/radar.js').then((m) => m.openUnifiedRadarModal()),
      },
      {
        section: secActions,
        icon: 'calendar',
        title: t('Abrir Cierre del mes', 'Open Monthly Closing'),
        meta: t('Resumen mensual minimalista en ARS y USD', 'Minimalist monthly closing in ARS & USD'),
        badge: secFinance,
        onPick: () => {
          if (typeof window.__aegisOpenMonthlyClosing === 'function') {
            window.__aegisOpenMonthlyClosing();
          } else {
            void import('./modules/finances/vnext-overview.js').then((m) => m.openMonthlyClosingModal());
          }
        },
      },
      {
        section: secActions,
        icon: 'sparkles',
        title: t('Abrir Cierre Anual (Apex Wrapped)', 'Open Annual Summary (Apex Wrapped)'),
        meta: t('Resumen general del año: finanzas, enfoque, libros/series, Strata y juegos de mesa', 'General year-end summary: finances, focus, media, Strata & board games'),
        badge: t('Anual', 'Annual'),
        onPick: () => {
          void import('./modules/finances/vnext-overview.js').then((m) =>
            m.openAnnualWrappedModal({
              year: new Date().getMonth() === 0 ? new Date().getFullYear() - 1 : new Date().getFullYear(),
              privacy: Boolean(store.privacyMode),
            })
          );
        },
      },
      { section: secActions, icon: 'gamepad', title: t('Anotador de Truco (Fósforos SVG)', 'Truco Scorer (SVG Matchsticks)'), meta: t('Abrir directo el anotador de Truco (A 15 / A 30)', 'Jump straight to Truco scorer'), badge: t('Anotador', 'Scorer'), onPick: () => openScorer('truco') },
      { section: secActions, icon: 'gamepad', title: t('Anotador de Generala (2–6 jug.)', 'Generala Scorer (2–6 players)'), meta: t('Abrir directo la grilla clásica de Generala', 'Jump straight to Generala score sheet'), badge: t('Anotador', 'Scorer'), onPick: () => openScorer('generala') },
      { section: secActions, icon: 'gamepad', title: t('Anotador de Puntos (Genérico)', 'Generic Points Scorer'), meta: t('Abrir anotador de puntos por rondas', 'Jump straight to Points scorer'), badge: t('Anotador', 'Scorer'), onPick: () => openScorer('points') },
      {
        section: secActions,
        icon: store.privacyMode ? 'eye' : 'eye-off',
        title: t('Alternar Privacidad', 'Toggle Privacy'),
        meta: store.privacyMode ? t('Mostrar montos financieros', 'Show financial amounts') : t('Ocultar montos (••••)', 'Hide amounts (••••)'),
        badge: store.privacyMode ? t('Oculto', 'Hidden') : t('Visible', 'Visible'),
        onPick: () => togglePrivacyMode(),
      },
      {
        section: secActions,
        icon: 'sparkles',
        title: t('Repetir onboarding', 'Replay onboarding'),
        meta: t('Reabrir asistente inicial de configuración', 'Reopen initial setup wizard'),
        badge: t('Guía', 'Guide'),
        onPick: () => launchApexOnboardingWizard({ force: true }),
      },
      { section: secActions, icon: 'file-text', title: t('+ Nueva ficha Wiki', '+ New Wiki entry'), meta: t('Crear en Códice activo', 'Create in active Codex'), badge: secWiki, onPick: () => void loadCodexModule().then((m) => m.openEntityEditorModal(null)) },
      { section: secActions, icon: 'user', title: t('Abrir Perfil', 'Open Profile'), meta: t('Modo lectura, estadísticas y logros', 'Read-only view, stats & achievements'), badge: t('Perfil', 'Profile'), onPick: () => openProfileModalV2() },
      {
        section: secActions,
        icon: 'save',
        title: t('Crear respaldo automático ahora', 'Create daily backup now'),
        meta: t('Copia rotativa en backups/YYYY-MM-DD/', 'Rotating copy in backups/YYYY-MM-DD/'),
        badge: 'Ctrl+S',
        onPick: async () => {
          await dispatchAction('backups.daily.create', {}, { recordUndo: false });
          showToast(t('Respaldo automático creado.', 'Daily backup created.'), 'success', 2000);
        },
      },
    ];
    for (const act of quickActions) {
      if (!q || `${act.title} ${act.meta} ${act.badge}`.toLowerCase().includes(q)) {
        items.push(act);
      }
    }

    // 2B. Búsqueda cruzada real: Contactos Amistosos (abre ficha unificada) y Comerciales
    const secContacts = t('Contactos', 'Contacts');
    const unifiedContacts = Array.isArray(store.commandState?.contacts) ? store.commandState.contacts : [];
    for (const c of unifiedContacts) {
      if (!c || !c.name) continue;
      const hayC = `${c.name} ${c.nickname || ''} ${c.category || ''} ${c.alias_or_cbu || ''}`.toLowerCase();
      if (q && hayC.includes(q)) {
        const isFriend = c.kind === 'friend';
        items.push({
          section: secContacts,
          icon: 'users',
          title: c.nickname ? `${c.name} ("${c.nickname}")` : c.name,
          meta: isFriend
            ? t('Amistoso · Abrir ficha (saldo, préstamos y partidas)', 'Friend · Open profile (balance, loans & matches)')
            : `${t('Comercial', 'Business')}${c.category ? ` · ${c.category}` : ''}`,
          badge: isFriend ? t('Amistoso', 'Friend') : t('Comercial', 'Business'),
          onPick: () => {
            if (isFriend) {
              void import('./modules/contacts.js').then((m) => m.openFriendProfileModal(c));
            } else {
              navigateToSuperApp('growth', 'growth-contacts');
            }
          },
        });
      }
    }

    // 2C. Búsqueda cruzada real: Despensa y Stock (ej. "Ramen", "CIF", Colección, Bienes Durables)
    const secStock = t('Despensa y Stock', 'Pantry & Stock');
    const stockItems = Array.isArray(store.commandState?.treasury?.stock_inventory?.items)
      ? store.commandState.treasury.stock_inventory.items
      : [];
    for (const sit of stockItems) {
      if (!sit || (sit.status && sit.status !== 'active')) continue;
      const hayS = `${sit.name || ''} ${sit.category || ''} ${sit.notes || ''}`.toLowerCase();
      if (q && hayS.includes(q)) {
        const k = sit.kind || 'consumable';
        const kindLbl = k === 'collection' ? t('Colección', 'Collection') : k === 'durable' ? t('Bien Durable', 'Durable') : t('Despensa', 'Pantry');
        items.push({
          section: secStock,
          icon: 'pantry',
          title: sit.name,
          meta: `${kindLbl} · ${sit.category || ''}`,
          badge: sit.mode === 'percent' ? `${Math.round(Number(sit.remaining_pct ?? 100))}%` : `${sit.remaining_qty ?? 0} ${sit.unit_label || ''}`,
          onPick: () => {
            window.__apexStockJump = { kind: k, query: sit.name };
            navigateToSuperApp('finance', 'stock');
          },
        });
      }
    }

    // 2D. Búsqueda cruzada real: Juegos de mesa (incluyendo reglas caseras) y Catálogo de Entretenimiento
    const secEnt = t('Entretenimiento y Juegos', 'Entertainment & Games');
    const bgItems = Array.isArray(store.commandState?.board_games?.items) ? store.commandState.board_games.items : [];
    for (const bg of bgItems) {
      if (!bg || !bg.name) continue;
      const hayBg = `${bg.name} ${bg.mechanic || ''} ${bg.expansions || ''} ${bg.house_rules || ''} ${bg.notes || ''} ${bg.lent_to || ''}`.toLowerCase();
      if (q && hayBg.includes(q)) {
        const matchedRules = Boolean(bg.house_rules && String(bg.house_rules).toLowerCase().includes(q));
        items.push({
          section: secEnt,
          icon: 'gamepad',
          title: bg.name,
          meta: matchedRules
            ? t(`Reglas / Notas: "${String(bg.house_rules).slice(0, 72)}"`, `Rules / Notes: "${String(bg.house_rules).slice(0, 72)}"`)
            : t(`Juego de mesa · ${bg.min_players || 2}–${bg.max_players || 4} jug. · ${bg.duration_min || 45}m`, `Board game · ${bg.min_players || 2}–${bg.max_players || 4}p · ${bg.duration_min || 45}m`),
          badge: matchedRules ? t('Reglas', 'Rules') : t('Juego de mesa', 'Board game'),
          onPick: () => {
            window.__apexBoardGamesJump = { tab: 'collection', search: bg.name };
            navigateToSuperApp('entertainment', 'entertainment-boardgames');
          },
        });
      }
    }

    // 2E. Bóveda Documental y Garantías (búsqueda por título, categoría, número y notas)
    const secVault = t('Bóveda Documental', 'Document Vault');
    const vaultDocs = Array.isArray(store.commandState?.vault_documents) ? store.commandState.vault_documents : [];
    for (const vd of vaultDocs) {
      if (!vd || !vd.title) continue;
      const hayVd = `${vd.title} ${vd.category || ''} ${vd.doc_number || ''} ${vd.notes || ''} ${vd.attachment_name || ''}`.toLowerCase();
      if (q && hayVd.includes(q)) {
        items.push({
          section: secVault,
          icon: 'shield',
          title: vd.title,
          meta: `${vd.category || t('Documento', 'Document')}${vd.expires_at ? ` · ${t('Vence', 'Exp')} ${vd.expires_at}` : ''}`,
          badge: vd.attachment_rel ? t('Adjunto', 'File') : t('Bóveda', 'Vault'),
          onPick: () => {
            window.__apexStockJump = { kind: 'documents', query: vd.title };
            navigateToSuperApp('finance', 'stock');
          },
        });
      }
    }
    const mediaItems = Array.isArray(store.commandState?.media_tracker?.items) ? store.commandState.media_tracker.items : [];
    for (const mi of mediaItems) {
      if (!mi || !mi.title || mi.kind === 'boardgame') continue;
      const hayM = `${mi.title} ${mi.platform || ''} ${mi.genre || ''}`.toLowerCase();
      if (q && hayM.includes(q)) {
        items.push({
          section: secEnt,
          icon: 'film',
          title: mi.title,
          meta: `${mi.kind || 'media'}${mi.platform ? ` · ${mi.platform}` : ''}`,
          badge: mi.status === 'watching' ? t('En curso', 'Active') : t('Catálogo', 'Catalog'),
          onPick: () => navigateToSuperApp('entertainment', 'entertainment-media'),
        });
      }
    }

    // 3. Cambio instantáneo de los Temas
    const activeTheme = getThemeMeta(store.config?.theme).id;
    for (const themeItem of THEMES) {
      const themeName = t(themeItem.name, themeItem.nameEn || themeItem.name);
      const themeShort = t(themeItem.shortName, themeItem.shortNameEn || themeItem.shortName);
      const themeDesc = t(themeItem.desc, themeItem.descEn || themeItem.desc);
      if (!q || `tema theme ${themeName} ${themeShort} ${themeDesc}`.toLowerCase().includes(q)) {
        items.push({
          section: secThemes,
          icon: themeItem.mode === 'light' ? 'sun' : themeItem.id === 'theme-synthwave' || themeItem.id === 'theme-aurora' ? 'sparkles' : 'palette',
          title: t(`Tema: ${themeName}`, `Theme: ${themeName}`),
          meta: themeDesc,
          badge: activeTheme === themeItem.id ? t('Activo', 'Active') : t('Aplicar', 'Apply'),
          onPick: () => selectThemeById(themeItem.id),
        });
      }
    }

    // 4. Bases Wiki y Fichas
    for (const cdb of store.codexList || []) {
      const hayDb = `${cdb.title} ${cdb.slug}`.toLowerCase();
      if (!q || hayDb.includes(q)) {
        items.push({
          section: secWiki,
          icon: 'book',
          title: t(`Base Wiki: ${cdb.title}`, `Wiki Base: ${cdb.title}`),
          meta: t('Cambiar enciclopedia activa', 'Switch active encyclopedia'),
          badge: t(`${cdb.count || 0} fichas`, `${cdb.count || 0} entries`),
          onPick: async () => {
            if (store.activeCodex?.slug !== cdb.slug) {
              await dispatchAction('codex.manage', { op: 'select', slug: cdb.slug }, { recordUndo: false });
            }
            navigateToView('codex-index', { viewMode: 'index', codexSlug: cdb.slug });
          },
        });
      }
    }

    for (const ent of getActiveEntitiesLocal()) {
      const bodyStr = [
        ent.summary || '',
        ent.lore || '',
        ent.description || '',
        ent.notes || '',
        ent.content || '',
        ...(Array.isArray(ent.sections) ? ent.sections.map((s) => `${s?.title || ''} ${s?.body || s?.content || ''}`) : []),
        ...(Array.isArray(ent.blocks) ? ent.blocks.map((b) => `${b?.title || ''} ${b?.text || b?.content || ''}`) : []),
      ].join(' ');
      const hay = `${ent.code || ''} ${ent.name || ''} ${ent.subtitle || ''} ${ent.category || ''} ${bodyStr}`.toLowerCase();
      if (!q || hay.includes(q)) {
        const titleMatched = !q || `${ent.code || ''} ${ent.name || ''} ${ent.subtitle || ''}`.toLowerCase().includes(q);
        items.push({
          section: secWikiItems,
          icon: 'file-text',
          title: ent.name,
          meta: !titleMatched && q
            ? `Wiki · ${t('Coincidencia en cuerpo de ficha', 'Body text match')}`
            : `Wiki · ${ent.category || ENTITY_TYPE_LABELS_MAP[ent.type] || ent.type}`,
          badge: t('Ficha', 'Entry'),
          onPick: () => {
            store.selectedCodexEntityId = ent.id;
            navigateToView('codex-entity', { entityId: ent.id });
          },
        });
      }
    }

    // 5. Árbol de Objetivos
    for (const camp of store.commandState.campaigns.items.filter((c) => !c.deleted_at)) {
      for (const node of camp.nodes.filter((n) => !n.deleted_at)) {
        if (!q || `${camp.name} ${node.title}`.toLowerCase().includes(q)) {
          items.push({
            section: secGoals,
            icon: 'tree',
            title: node.title,
            meta: `${camp.name}`,
            badge: isProMode() ? (node.completed ? t('Hecho', 'Done') : t('Meta', 'Goal')) : `+${node.reward_xp} XP`,
            onPick: async () => {
              if (store.commandState.campaigns.active_campaign_id !== camp.id) {
                await dispatchAction('campaign.action', { op: 'select', id: camp.id }, { recordUndo: false });
              }
              store.selectedMissionNodeId = node.id;
              navigateToView('missions', { campaignId: camp.id, nodeId: node.id });
            },
          });
        }
      }
    }

    // 6. Tareas (título + notas) y Movimientos recientes
    for (const task of store.commandState.tasks.filter((tItem) => !tItem.deleted_at)) {
      const hayTask = `${task.title || ''} ${task.notes || ''}`.toLowerCase();
      if (!q || hayTask.includes(q)) {
        const matchedNote = Boolean(q && task.notes && String(task.notes).toLowerCase().includes(q) && !String(task.title || '').toLowerCase().includes(q));
        items.push({
          section: secTasks,
          icon: 'calendar',
          title: task.title,
          meta: matchedNote
            ? `${t('Nota:', 'Note:')} ${String(task.notes).slice(0, 72)}`
            : `${t('Hoy', 'Today')} · ${getAttributeLabel(task.attribute)}`,
          badge: task.category,
          onPick: () => navigateToView('today', { category: task.category }),
        });
      }
    }

    const txs = (store.commandState.treasury?.transactions || []).filter((tx) => !tx.deleted_at);
    for (const tx of txs.slice().reverse().slice(0, 20)) {
      const hayTx = `${tx.concept} ${tx.custom_category || tx.category} ${tx.date}`.toLowerCase();
      if (!q || hayTx.includes(q)) {
        items.push({
          section: secFinance,
          icon: 'wallet',
          title: tx.concept,
          meta: `${tx.date} · ${tx.custom_category || tx.category}`,
          badge: formatCents(tx.amount_cents),
          onPick: () => navigateToView('treasury', { subTab: 'wallet' }),
        });
      }
    }

    return items.slice(0, 32);
  }

  let currentMatches = [];

  function syncActiveItem() {
    const btns = resultsBox.querySelectorAll('.cmd-palette-item');
    btns.forEach((btn, idx) => {
      btn.classList.toggle('is-active', idx === selectedIndex);
      if (idx === selectedIndex) {
        btn.scrollIntoView({ block: 'nearest' });
      }
    });
  }

  function renderList() {
    clear(resultsBox);
    currentMatches = collectResults(searchInput.value);
    if (selectedIndex >= currentMatches.length) selectedIndex = 0;

    if (currentMatches.length === 0) {
      resultsBox.appendChild(
        h(
          'div',
          { style: { padding: '18px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '12px' } },
          t('Sin coincidencias.', 'No matches found.')
        )
      );
      if (searchInput.value.trim()) {
        const rawName = searchInput.value.trim();
        resultsBox.appendChild(
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-primary',
              onClick: () => {
                closeModal();
                void loadCodexModule().then((m) => m.openEntityEditorModal(null, rawName));
              },
            },
            iconSvg('plus', 12),
            t(`Crear ficha Wiki "${rawName}"`, `Create Wiki entry "${rawName}"`)
          )
        );
      }
      return;
    }

    let lastSection = '';
    currentMatches.forEach((m, idx) => {
      if (m.section && m.section !== lastSection) {
        lastSection = m.section;
        resultsBox.appendChild(h('div', { class: 'cmd-palette-section' }, m.section));
      }
      resultsBox.appendChild(
        h(
          'button',
          {
            type: 'button',
            class: `cmd-palette-item ${idx === selectedIndex ? 'is-active' : ''}`,
            onMouseenter: () => {
              selectedIndex = idx;
              syncActiveItem();
            },
            onClick: () => {
              closeModal();
              m.onPick();
            },
          },
          h(
            'span',
            { class: 'lsb-nav-lead' },
            iconSvg(m.icon, 14),
            h(
              'span',
              { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: '500' } },
              m.title
            ),
            h('span', { style: { color: 'var(--text-muted)', fontSize: '11px' } }, `· ${m.meta}`)
          ),
          h('span', { class: 'code-pill' }, m.badge)
        )
      );
    });
  }

  searchInput.addEventListener('input', () => {
    selectedIndex = 0;
    renderList();
  });

  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (currentMatches.length > 0) {
        selectedIndex = (selectedIndex + 1) % currentMatches.length;
        syncActiveItem();
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (currentMatches.length > 0) {
        selectedIndex = (selectedIndex - 1 + currentMatches.length) % currentMatches.length;
        syncActiveItem();
      }
    } else if (e.key === 'Enter') {
      const target = currentMatches[selectedIndex];
      if (target) {
        e.preventDefault();
        closeModal();
        target.onPick();
      }
    }
  });

  renderList();
  openModal({
    title: t('Paleta de Comandos (Ctrl+K)', 'Command Palette (Ctrl+K)'),
    width: '600px',
    body: h('div', { class: 'cmd-palette-wrap', 'data-cmd-palette': '1' }, searchInput, resultsBox),
  });
}
window.__aegisOpenQuickSearch = openQuickSearchModal;

// ============================================================================
// ZONA 1: Barra Superior Ligera OS (#os-topbar, 1 sola fila limpia)
// ============================================================================
function buildTopbar() {
  const topbar = document.getElementById('os-topbar');
  if (!topbar || !store.ready) return;
  clear(topbar);
  const dockActive = isDockLayout();
  topbar.classList.toggle('is-dock-topbar', dockActive);

  const op = store.commandState.operator;
  const econ = store.economy;
  const tel = computeStrategyTelemetry();
  const lvlStats = getGlobalLevelProgress(econ.total_xp);
  const streakDays = getGeneralAppStreakDays();
  const pro = isProMode();
  const themeMeta = getThemeMeta(store.config?.theme);
  const currentAppId = store.activeSuperApp || 'hub';
  const isHub = currentAppId === 'hub';
  document.body.classList.toggle('is-hub-active', isHub);

  _saveDotPill = h(
    'span',
    {
      class: 'save-dot-pill',
      dataset: { state: store.saveStatus },
      title: `${t('Guardado local', 'Local save')}: ${store.saveStatus}`,
    },
    h('span', { class: 'save-dot' })
  );

  const curLayout = getUiPrefs().ui_layout || 'bento';
  const makeLayoutBtn = (layoutId, ariaLabel, labelText, iconName, helpSpec) => {
    const btn = h(
      'button',
      {
        type: 'button',
        class: `vnext-layout-seg-btn ${curLayout === layoutId ? 'active' : ''}`,
        dataset: { uiLayout: layoutId },
        'aria-label': ariaLabel,
        'aria-pressed': curLayout === layoutId ? 'true' : 'false',
        onClick: () => {
          window._suppressLayoutHelpUntil = Date.now() + 2000;
          closeHelpPopover();
          setUiLayout(layoutId)
            .then(() => {
              buildTopbar();
              buildLeftSidebar();
                    // No desmontar ni resetear la cámara 3D del Hub Solar al cambiar estructura interna
              if (_activeRoute.viewType !== 'hub') {
                void renderActiveViewport({ preserveScroll: false });
              }
            })
            .catch(() => {});
        },
      },
      iconSvg(iconName, 13),
      h('span', { class: 'vnext-layout-seg-lbl' }, labelText)
    );
    attachHelpTooltip(btn, helpSpec, {
      canShow: () => Date.now() > (window._suppressLayoutHelpUntil || 0) && !document.querySelector('[data-theme-quick-pop]'),
    });
    return btn;
  };

  const layoutSwitch = h(
    'div',
    {
      id: 'ui-layout-switch',
      class: 'topbar-mode-switch mode-switch-group aegis-layout-3d-capsule vnext-layout-switch',
      'data-ui-layout-switch': '1',
      role: 'group',
      'aria-label': t('Estructura de interfaz', 'Interface structure'),
    },
    makeLayoutBtn('bento', t('Estructura Bento Superior', 'Top Bento structure'), 'Bento', 'grid', {
      title: t('Estructura Bento Superior', 'Top Bento Structure'),
      sectionLabel: t('DISEÑO MODULAR', 'MODULAR LAYOUT'),
      icon: 'grid',
      summary: t(
        'Navegación superior en cápsulas limpias dentro de cada módulo, aprovechando todo el ancho horizontal para tarjetas y gráficos.',
        'Top capsule pill navigation inside each module, freeing full horizontal width for cards and charts.'
      ),
      bullets: [
        t('Ideal para pantallas panorámicas y trabajo visual.', 'Ideal for wide screens and visual dashboards.'),
        t('Píldoras de módulos y herramientas globales en la cabecera superior.', 'Module pills and global tools right in the top bar.'),
      ],
    }),
    makeLayoutBtn('standard', t('Sidebar Clásica', 'Classic Sidebar'), t('Clásica', 'Classic'), 'panel-left', {
      title: t('Sidebar Clásica', 'Classic Sidebar Structure'),
      sectionLabel: t('BARRA LATERAL COMPACTA', 'CLASSIC SIDEBAR'),
      icon: 'panel-left',
      summary: t(
        'Rail lateral compacto en el Hub (estilo icono limpio) y barra lateral contextual dentro de cada módulo con Ajustes al pie.',
        'Compact icon rail on the Hub and contextual left sidebar inside each module with Settings at the bottom.'
      ),
      bullets: [
        t('Puede contraerse con Ctrl + B dentro de módulos.', 'Can be collapsed anytime with Ctrl + B inside modules.'),
        t('Compatible al 100% con el Hub Bento.', '100% compatible with the Bento Hub.'),
      ],
    })
  );

  const calendarToolBtn = h(
    'button',
    {
      type: 'button',
      class: 'topbar-circle-tool-btn',
      'data-topbar-calendar-btn': '1',
      'aria-label': t('Abrir Calendario Unificado', 'Open Unified Calendar'),
      title: t('Calendario Unificado', 'Unified Calendar'),
      onClick: (e) => {
        e.stopPropagation();
        const calCtx = currentAppId === 'finance' ? 'finance' : currentAppId === 'growth' ? 'growth' : 'hub';
        openUnifiedCalendarModal({
          context: calCtx,
          onNavigate: (modId, vId) => navigateToSuperApp(modId, vId),
        });
      },
    },
    lucideIcon('calendar', 15)
  );

  const contactsToolBtn = h(
    'button',
    {
      type: 'button',
      class: 'topbar-circle-tool-btn',
      'data-topbar-contacts-btn': '1',
      'aria-label': t('Abrir Contactos', 'Open Contacts'),
      title: t('Contactos y Vaquitas', 'Contacts & Split bills'),
      onClick: (e) => {
        e.stopPropagation();
        openContactsDrawer({
          onChanged: () => {
            if (_activeRoute.viewType === 'hub') {
              void renderActiveViewport({ preserveScroll: true });
            }
          },
        });
      },
    },
    iconSvg('users', 15)
  );

  const vaultToolBtn = h(
    'button',
    {
      type: 'button',
      class: `topbar-circle-tool-btn${currentAppId === 'archive' ? ' is-active' : ''}`,
      'data-topbar-vault-btn': '1',
      'aria-label': t('Abrir módulo Archivero', 'Open Archive module'),
      title: t('Archivero (Año por Año y Mes por Mes)', 'Archive (Year by Year & Month by Month)'),
      onClick: (e) => {
        e.stopPropagation();
        navigateToSuperApp('archive', 'archive-years');
      },
    },
    lucideIcon('folder', 15)
  );

  const privacyCircleBtn = h(
    'button',
    {
      type: 'button',
      class: `topbar-circle-tool-btn${store.privacyMode ? ' is-active' : ''}`,
      'data-topbar-privacy-btn': '1',
      'aria-label': store.privacyMode ? t('Mostrar montos', 'Show amounts') : t('Ocultar montos (Privacidad)', 'Hide amounts (Privacy)'),
      title: store.privacyMode ? t('Mostrar montos', 'Show amounts') : t('Modo Privacidad (ocultar montos)', 'Privacy Mode (hide amounts)'),
      onClick: () => togglePrivacyMode(),
    },
    lucideIcon(store.privacyMode ? 'eye-off' : 'eye', 15)
  );

  const themeBtn = h(
    'button',
    {
      type: 'button',
      class: 'topbar-circle-tool-btn topbar-theme-btn',
      'data-topbar-theme-btn': '1',
      'aria-label': t('Selector de 23 temas', '23-theme selector'),
      title: t(`Elegir entre 23 temas · Activo: ${themeMeta.displayName || themeMeta.name}`, `Choose from 23 themes · Active: ${themeMeta.displayName || themeMeta.name}`),
      onClick: (e) => {
        e.stopPropagation();
        openThemeQuickMenu(e.currentTarget);
      },
    },
    iconSvg('palette', 15)
  );

  const searchBtn = h(
    'button',
    {
      type: 'button',
      class: 'topbar-search-btn topbar-ghost-btn',
      title: t('Paleta de comandos y búsqueda (Ctrl+K)', 'Command palette & search (Ctrl+K)'),
      onClick: () => openQuickSearchModal(),
    },
    lottieIcon('search', { size: 15, trigger: 'hover' }),
    isHub ? h('span', null, t('Buscar…', 'Search…')) : null,
    h('span', { class: 'topbar-kbd' }, 'Ctrl+K')
  );

  const isFsActive = document.documentElement.classList.contains('is-fullscreen');
  const winControls = h(
    'div',
    { class: 'win-controls' },
    h(
      'button',
      {
        type: 'button',
        class: 'win-btn',
        'aria-label': t('Minimizar ventana', 'Minimize window'),
        onClick: () => callWindow('minimize'),
      },
      iconSvg('win-min', 12)
    ),
    h(
      'button',
      {
        type: 'button',
        class: 'win-btn',
        'aria-label': t('Maximizar o restaurar ventana', 'Maximize or restore window'),
        onClick: () => callWindow('toggle_maximize'),
      },
      iconSvg('win-max', 12)
    ),
    h(
      'button',
      {
        type: 'button',
        class: `win-btn topbar-fullscreen-btn ${isFsActive ? 'active' : ''}`,
        title: isFsActive ? t('Salir de pantalla completa (F11)', 'Exit fullscreen (F11)') : t('Pantalla completa (F11)', 'Fullscreen (F11)'),
        'aria-label': t('Pantalla completa', 'Fullscreen'),
        onClick: () => handleToggleFullscreen(),
      },
      iconSvg('fullscreen', 12)
    ),
    h(
      'button',
      {
        type: 'button',
        class: 'win-btn close',
        'aria-label': t('Cerrar aplicación', 'Close application'),
        onClick: () => callWindow('close'),
      },
      iconSvg('win-close', 12)
    )
  );

  const strataSession = store.subAppSessions?.strata;
  const strataLivePill = strataSession?.loaded
    ? h(
        'button',
        {
          type: 'button',
          id: 'topbar-strata-session-pill',
          class: `topbar-session-pill ${strataSession.dirty ? 'is-dirty' : ''}`,
          title: `${t('Volver a Strata', 'Return to Strata')} (Ctrl+Tab · ${strataSession.doc_title || t('Manuscrito', 'Manuscript')})${strataSession.dirty ? t(' · Cambios guardándose', ' · Active edits') : t(' · Abierto en segundo plano', ' · Open in background')}`,
          onClick: () => navigateToSuperApp('strata'),
        },
        iconSvg('book', 12),
        h('span', { class: 'topbar-session-label' }, `Strata · ${(strataSession.doc_title || t('Manuscrito', 'Manuscript')).slice(0, 18)}`),
        h('span', { class: 'topbar-session-dot', 'aria-hidden': 'true' })
      )
    : null;

  // Avatar circular con foto de perfil siempre visible y clickeable en barra superior derecha (Hub + todos los módulos)
  const cloudUser = store.cloudAuth?.user || null;
  const avatarResolved = sanitizeUrl(resolveMediaSrc(op.avatar_data_url || store.config?.profile?.avatar_data_url || cloudUser?.avatar || ''));
  const avatarMini = avatarResolved
    ? h('img', {
        src: avatarResolved,
        alt: op.name || t('Perfil', 'Profile'),
        class: 'topbar-avatar-mini',
        onError: (e) => {
          const img = e.currentTarget;
          if (img && img.parentNode) {
            img.replaceWith(iconSvg('user', 13));
          }
        },
      })
    : iconSvg('user', 13);

  const topbarProfileLabel = String(op.name || cloudUser?.name || t('Perfil', 'Profile')).trim();
  const topbarProfileBtn = h(
    'button',
    {
      type: 'button',
      class: 'topbar-profile-btn topbar-ghost-btn',
      'data-profile-trigger': '1',
      'data-topbar-profile-avatar': '1',
      title: cloudUser
        ? t(`Conectado en Supabase: ${cloudUser.email || cloudUser.name}`, `Signed in to Supabase: ${cloudUser.email || cloudUser.name}`)
        : t('Perfil, estadísticas y configuración', 'Profile, stats & settings'),
      onClick: () => openProfileModalV2(),
    },
    avatarMini,
    h('span', null, topbarProfileLabel)
  );

  if (isHub) {
    // TOPBAR DASHBOARD UNIFICADO EN HUB (Bento/Clásica queda SOLO dentro de cada módulo).
    const syncTitle = cloudUser
      ? t(`Sincronizado en la nube (${cloudUser.email || cloudUser.name}) · ${store.saveStatus}`, `Cloud synced (${cloudUser.email || cloudUser.name}) · ${store.saveStatus}`)
      : `${t('Guardado local', 'Local save')}: ${store.saveStatus}`;
    if (_saveDotPill) _saveDotPill.title = syncTitle;

    const todayShortLabel = (() => {
      try {
        const lang = getAppLanguage() === 'en' ? 'en-US' : 'es-AR';
        const dStr = new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short' }).format(new Date());
        return `${t('Hoy', 'Today')}, ${dStr}`;
      } catch {
        return t('Hoy', 'Today');
      }
    })();

    const hubSearchPill = h(
      'button',
      {
        type: 'button',
        class: 'topbar-hub-search-bar',
        'data-topbar-search-btn': '1',
        title: t('Buscador rápido global (Ctrl+K)', 'Global quick search (Ctrl+K)'),
        onClick: () => openQuickSearchModal(),
      },
      lucideIcon('search', 14),
      h('span', { class: 'topbar-hub-search-ph' }, t('Buscar en Apex…', 'Search Apex…')),
      h('kbd', { class: 'topbar-hub-search-kbd vnext-num' }, 'Ctrl+K')
    );

    const hubDatePill = h(
      'button',
      {
        type: 'button',
        class: 'topbar-hub-date-pill',
        'data-hub-topbar-date': '1',
        title: t('Abrir Calendario Unificado', 'Open Unified Calendar'),
        onClick: () =>
          openUnifiedCalendarModal({
            context: 'hub',
            onNavigate: (modId, viewId) => navigateToSuperApp(modId, viewId),
          }),
      },
      lucideIcon('calendar', 13),
      h('span', { class: 'vnext-num' }, todayShortLabel)
    );

    const leftSide = h(
      'div',
      { class: 'topbar-left' },
      h(
        'div',
        { class: 'topbar-brand vnext-topbar-brand is-carbon-hub', title: 'Apex · Core Ag-47' },
        h('strong', { class: 'vnext-brand-wordmark is-dashboard-title' }, t('Panel', 'Dashboard')),
        h(
          'span',
          {
            class: `vnext-topbar-sync-chip${cloudUser ? ' is-cloud' : ''}`,
            'data-topbar-sync-indicator': '1',
            title: syncTitle,
          },
          _saveDotPill,
          cloudUser ? h('span', { class: 'vnext-sync-cloud-ico', 'aria-hidden': 'true' }, '☁') : null
        )
      ),
      store.freshTestMode
        ? h('span', { class: 'topbar-fresh-badge', 'data-fresh-test-badge': '1', title: t('Perfil temporal aislado — No modifica tu cuenta real', 'Isolated temporary profile — Your real account stays untouched') }, t('MODO PRUEBA LIMPIA', 'FRESH TEST MODE'))
        : null,
      strataLivePill
    );

    const centerSide = h(
      'div',
      { class: 'topbar-hub-center-search' },
      hubSearchPill
    );

    const rightSide = h(
      'div',
      { class: 'topbar-right vnext-topbar-right' },
      h(
        'div',
        { class: 'topbar-global-tools', 'data-topbar-global-tools': '1' },
        contactsToolBtn,
        privacyCircleBtn,
        themeBtn
      ),
      hubDatePill,
      topbarProfileBtn,
      winControls
    );

    topbar.classList.add('is-vnext-topbar', 'is-slim-topbar', 'is-hub-carbon-topbar');
    topbar.append(leftSide, centerSide, rightSide);
  } else {
    // TOPBAR DENTRO DE UNA APP: [ ← Hub ] + toggle sidebar (Clásica) + indicador (Clásica) + Strata
    const bentoNavActive = isBentoLayout();
    const activeAppMeta =
      currentAppId === 'settings'
        ? { id: 'settings', crest: 'crest-settings', proLabel: t('Ajustes y Estudio', 'Settings & Studio'), rpgLabel: t('Ajustes y Estudio', 'Settings & Studio') }
        : getSuperAppById(currentAppId);
    const activeAppName = activeAppMeta ? (pro ? activeAppMeta.proLabel : activeAppMeta.rpgLabel) : 'Apex';

    const isSettingsView = currentAppId === 'settings';
    const leftSide = h(
      'div',
      { class: 'topbar-left' },
      h(
        'button',
        {
          type: 'button',
          id: 'hub-back-btn',
          class: 'topbar-hub-btn topbar-ghost-btn',
          title: isSettingsView
            ? getSettingsReturnLabel()
            : currentAppId === 'strata' && _activeRoute.viewType !== 'strata-hub'
              ? t('Volver al inicio de Strata', 'Back to Strata home')
              : t('Volver al Hub Central (Ctrl+0)', 'Back to Central Hub (Ctrl+0)'),
          onClick: () => {
            if (isSettingsView) {
              returnFromSettings();
            } else if (currentAppId === 'strata' && _activeRoute.viewType !== 'strata-hub') {
              navigateToSuperApp('strata', 'strata-home');
            } else {
              navigateToView('hub');
            }
          },
        },
        iconSvg('arrow-left', 13),
        h(
          'span',
          null,
          isSettingsView
            ? getSettingsReturnLabel()
            : currentAppId === 'strata' && _activeRoute.viewType !== 'strata-hub'
              ? 'Strata'
              : 'Hub'
        )
      ),
      !bentoNavActive
        ? h(
            'button',
            {
              type: 'button',
              class: 'topbar-ghost-btn btn-icon',
              title: store.leftCollapsed ? t('Mostrar barra lateral (Ctrl+B)', 'Show sidebar (Ctrl+B)') : t('Ocultar barra lateral (Ctrl+B)', 'Hide sidebar (Ctrl+B)'),
              'aria-label': t('Alternar barra lateral', 'Toggle sidebar'),
              onClick: () => toggleLeftSidebar(),
            },
            iconSvg('panel-left', 13)
          )
        : null,
      curLayout === 'standard'
        ? h(
            'div',
            { class: 'topbar-app-pill topbar-breadcrumb' },
            iconSvg(activeAppMeta?.crest || 'crest-hub', 15),
            h('span', { class: 'topbar-crumb-item' }, activeAppName),
            _activeRoute.viewId && _activeRoute.viewId !== activeAppMeta?.defaultViewId
              ? h('span', { class: 'topbar-crumb-sep' }, '/')
              : null,
            _activeRoute.viewId && _activeRoute.viewId !== activeAppMeta?.defaultViewId
              ? h('span', { class: 'topbar-crumb-item is-active' }, String(_activeRoute.params?.subTab || _activeRoute.viewId))
              : null
          )
        : h(
            'div',
            { class: 'topbar-context-pill', 'data-topbar-context': currentAppId },
            h('span', { class: 'topbar-context-sep', 'aria-hidden': 'true' }, '/'),
            h('span', { class: 'topbar-context-name' }, activeAppName)
          ),
      store.freshTestMode
        ? h('span', { class: 'topbar-fresh-badge', 'data-fresh-test-badge': '1', title: t('Perfil temporal aislado — No modifica tu cuenta real', 'Isolated temporary profile — Your real account stays untouched') }, t('MODO PRUEBA LIMPIA', 'FRESH TEST MODE'))
        : null,
      strataLivePill
    );

    const quickAppActions = [];
    if (_activeRoute.viewType === 'today' || _activeRoute.viewType === 'growth-calendar') {
      quickAppActions.push(
        h(
          'button',
          { type: 'button', class: 'topbar-ghost-btn', title: t('Nueva tarea (Ctrl+N)', 'New task (Ctrl+N)'), onClick: () => void loadCommandModule().then((m) => m.openTaskModal(null, 'daily')) },
          iconSvg('plus', 12),
          t('Tarea', 'Task')
        )
      );
    } else if (_activeRoute.viewType === 'habits') {
      quickAppActions.push(
        h(
          'button',
          { type: 'button', class: 'topbar-ghost-btn', title: t('Crear nuevo hábito', 'Create new habit'), onClick: () => void loadCommandModule().then((m) => (m.openHabitModal ? m.openHabitModal(null) : m.openTaskModal(null, 'habit'))) },
          iconSvg('repeat', 12),
          t('Hábito', 'Habit')
        )
      );
    } else if (_activeRoute.viewType === 'missions') {
      quickAppActions.push(
        h(
          'button',
          {
            type: 'button',
            class: 'topbar-ghost-btn',
            title: term(t('Nuevo objetivo', 'New objective'), t('Nuevo hito', 'New milestone')),
            onClick: () => void loadMissionsModule().then((m) => m.createNewMissionNodeQuick(getActiveCampaignLocal(_activeRoute.params?.campaignId))),
          },
          iconSvg('plus', 12),
          term(t('Objetivo', 'Objective'), t('Hito', 'Milestone'))
        )
      );
    } else if (_activeRoute.viewType === 'codex-entity' || _activeRoute.viewType === 'codex-index') {
      const isGraph = _activeRoute.viewType === 'codex-index' && _activeRoute.params?.viewMode === 'graph';
      quickAppActions.push(
        h(
          'button',
          {
            type: 'button',
            class: 'topbar-ghost-btn',
            title: isGraph ? t('Ver Enciclopedia', 'View Encyclopedia') : t('Ver Grafo Relacional', 'View Relation Graph'),
            onClick: () =>
              navigateToView('codex-index', {
                viewMode: isGraph ? 'index' : 'graph',
                codexSlug: store.activeCodex?.slug || '',
              }),
          },
          iconSvg(isGraph ? 'book' : 'graph', 12),
          isGraph ? t('Índice', 'Index') : t('Grafo', 'Graph')
        ),
        h(
          'button',
          { type: 'button', class: 'topbar-ghost-btn', title: t('Nueva ficha Wiki', 'New Wiki entry'), onClick: () => void loadCodexModule().then((m) => m.openEntityEditorModal(null)) },
          iconSvg('plus', 12),
          t('Ficha', 'Entry')
        )
      );
    } else if (_activeRoute.viewType === 'treasury' && _activeRoute.params?.subTab !== 'shop') {
      quickAppActions.push(
        h(
          'button',
          {
            type: 'button',
            class: `topbar-ghost-btn btn-icon ${store.privacyMode ? 'active' : ''}`,
            title: store.privacyMode ? t('Mostrar montos', 'Show amounts') : t('Ocultar montos', 'Hide amounts'),
            'aria-label': t('Privacidad de montos', 'Amount privacy'),
            onClick: () => togglePrivacyMode(),
          },
          iconSvg(store.privacyMode ? 'eye-off' : 'eye', 13)
        )
      );
    }

    // Barra de ventana minimalista (36px): las pestañas 3D expandibles del módulo viven limpiamente
    // en su propia barra flotante dentro del módulo (.app-bento-nav-bar) sin amontonar la barra superior.
    const moduleTutorialBtn = h(
      'button',
      {
        type: 'button',
        class: 'topbar-tutorial-btn topbar-ghost-btn',
        'data-tutorial-trigger': '1',
        'data-app-mode-tutorial-btn': currentAppId,
        title: t(`Abrir guía de ${activeAppName}`, `Open ${activeAppName} guide`),
        'aria-label': t('Tutorial', 'Tutorial'),
        onClick: () => launchApexInteractiveTour({ force: true, moduleId: isSettingsView ? 'settings' : currentAppId }),
      },
      lottieIcon('sparkles', { size: 15, trigger: 'hover' }),
      h('span', null, t('Tutorial', 'Tutorial'))
    );

    const moduleSettingsBtn = !isSettingsView
      ? h(
          'button',
          {
            type: 'button',
            class: 'topbar-ghost-btn btn-icon vnext-top-icon-btn',
            'data-topbar-settings-btn': '1',
            'data-bento-settings-btn': '1',
            title: t('Ajustes del Sistema (Ctrl+6)', 'System Settings (Ctrl+6)'),
            'aria-label': t('Ajustes', 'Settings'),
            onClick: () => navigateToView('settings'),
          },
          lottieIcon('gear_color', { size: 17, trigger: 'hover' })
        )
      : null;

    const topbarPrivacyBtn = h(
      'button',
      {
        type: 'button',
        class: `topbar-ghost-btn btn-icon vnext-top-icon-btn ${store.privacyMode ? 'active' : ''}`,
        'data-topbar-privacy-btn': '1',
        title: store.privacyMode ? t('Mostrar montos', 'Show amounts') : t('Ocultar montos (Privacidad)', 'Hide amounts (Privacy)'),
        'aria-label': t('Privacidad de montos', 'Amount privacy'),
        onClick: () => togglePrivacyMode(),
      },
      lottieIcon('visibility', { size: 16, trigger: 'hover' })
    );

    // Evitar botón duplicado de privacidad en quickAppActions (ya vive único en topbarPrivacyBtn)
    const filteredQuickActions = quickAppActions.filter(
      (el) => !(el?.getAttribute?.('aria-label')?.includes('Privacidad') || el?.getAttribute?.('aria-label')?.includes('privacy'))
    );

    const rightSide = h(
      'div',
      { class: 'topbar-right vnext-topbar-right' },
      ...filteredQuickActions,
      searchBtn,
      h(
        'div',
        { class: 'topbar-global-tools', 'data-topbar-global-tools': '1' },
        calendarToolBtn,
        contactsToolBtn,
        privacyCircleBtn,
        themeBtn
      ),
      layoutSwitch,
      moduleSettingsBtn,
      moduleTutorialBtn,
      topbarProfileBtn,
      winControls
    );

    topbar.classList.add('is-vnext-topbar', 'is-slim-topbar');
    topbar.append(leftSide, h('div', { class: 'topbar-center-spacer' }), rightSide);
  }

  topbar.onmousedown = (e) => {
    if (e.button !== 0) return;
    if (document.documentElement.classList.contains('is-fullscreen')) return;
    if (e.target.closest('button, input, select, textarea, a')) return;
    callWindow('start_move');
  };
  topbar.ondblclick = (e) => {
    if (document.documentElement.classList.contains('is-fullscreen')) return;
    if (e.target.closest('button, input, select, textarea, a')) return;
    callWindow('toggle_maximize');
  };
}

// ============================================================================
// ZONA 2: Sidebar Contextual de App (#left-sidebar, oculto en Hub)
// ============================================================================
function buildLeftSidebar() {
  const sidebar = document.getElementById('left-sidebar');
  if (!sidebar || !store.ready) return;
  clear(sidebar);

  const currentAppId = store.activeSuperApp || 'hub';
  const curLayout = getUiPrefs().ui_layout || 'bento';
  const classicLayout = curLayout === 'standard';
  const isHubRail = currentAppId === 'hub';
  sidebar.classList.toggle('is-classic-orbs', !isHubRail && classicLayout);
  const orbCls = !isHubRail && classicLayout ? ' classic-nav-orb' : '';

  // En el Hub SIEMPRE mostramos el rail lateral compacto de íconos (estilo Carbon Dashboard).
  // Dentro de cada módulo, Bento oculta el sidebar y Clásica muestra el sidebar contextual.
  if (!isHubRail && !classicLayout) {
    sidebar.hidden = true;
    sidebar.classList.remove('is-compact-rail');
    document.body.classList.remove('has-hub-rail');
    return;
  }
  sidebar.hidden = false;

  sidebar.classList.toggle('is-compact-rail', isHubRail);
  document.body.classList.toggle('has-hub-rail', isHubRail);

  const op = store.commandState.operator;
  const econ = store.economy;
  const lvlStats = getGlobalLevelProgress(econ.total_xp);
  const emblem = getEmblemMeta(op.avatar_code);
  const pro = isProMode();
  const equippedTitle = getEquippedTitleMeta();

  if (isHubRail) {
    const railTop = h(
      'div',
      { class: 'apex-rail-top' },
      h(
        'button',
        {
          type: 'button',
          class: 'apex-rail-btn is-hub-brand',
          'data-rail-app': 'hub-brand',
          title: 'Apex · Core Ag-47',
          'aria-label': 'Apex',
          onClick: () => navigateToView('hub'),
        },
        iconSvg('crest-hub', 20)
      )
    );

    const railApps = [
      { id: 'hub', label: t('Inicio (Panel)', 'Home (Dashboard)'), icon: 'home', active: true, onClick: () => navigateToView('hub') },
      { id: 'finance', label: t('Finanzas', 'Finances'), icon: 'wallet', onClick: () => navigateToSuperApp('finance', 'wallet') },
      { id: 'growth', label: t('Desarrollo', 'Growth'), icon: 'target', onClick: () => navigateToSuperApp('growth', 'command') },
      { id: 'entertainment', label: t('Entretenimiento', 'Entertainment'), icon: 'film', onClick: () => navigateToSuperApp('entertainment', 'entertainment-media') },
      ...(store.paths?.strata_installed !== false
        ? [{ id: 'strata', label: t('Strata y Wiki', 'Strata & Wiki'), icon: 'layers', onClick: () => navigateToSuperApp('strata', 'strata-home') }]
        : []),
      { id: 'archive', label: t('Archivero', 'Archive'), icon: 'folder', onClick: () => navigateToSuperApp('archive', 'archive-years') },
    ];

    const railMid = h(
      'nav',
      { class: 'apex-rail-mid', 'aria-label': t('Módulos de Apex', 'Apex Modules') },
      ...railApps.map((item) =>
        h(
          'button',
          {
            type: 'button',
            class: `apex-rail-btn${item.active ? ' is-active' : ''}`,
            'data-rail-app': item.id,
            title: item.label,
            'aria-label': item.label,
            onClick: item.onClick,
          },
          lucideIcon(item.icon, 19)
        )
      )
    );

    const railBottom = h(
      'div',
      { class: 'apex-rail-bottom' },
      h(
        'button',
        {
          type: 'button',
          class: 'apex-rail-btn',
          'data-rail-app': 'tutorial',
          'data-tutorial-trigger': '1',
          title: t('Tour interactivo guiado de Apex', 'Apex guided interactive tour'),
          'aria-label': t('Tutorial guiado', 'Guided tutorial'),
          onClick: () => launchApexInteractiveTour({ force: true, moduleId: '' }),
        },
        lucideIcon('sparkles', 18)
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'apex-rail-btn',
          'data-rail-app': 'settings',
          'data-topbar-settings-btn': '1',
          title: t('Ajustes (Ctrl+6)', 'Settings (Ctrl+6)'),
          'aria-label': t('Ajustes', 'Settings'),
          onClick: () => navigateToView('settings'),
        },
        lucideIcon('settings', 19)
      )
    );

    sidebar.append(railTop, railMid, railBottom);
    return;
  }

  const footer = h(
    'div',
    { class: 'nv-sidebar-footer' },
    h(
      'button',
      {
        type: 'button',
        class: `nv-settings-btn ${_activeRoute.viewType === 'settings' ? 'active' : ''}`,
        onClick: () => navigateToView('settings'),
      },
      h('span', { class: `nv-nav-icon tone-indigo${orbCls}` }, iconSvg('crest-settings', 15)),
      h('span', null, t('Ajustes', 'Settings'))
    )
  );

  if (currentAppId === 'settings') {
    const settingsHeader = h(
      'div',
      { class: 'lsb-app-header' },
      h('span', { class: `nv-nav-icon tone-indigo${orbCls}` }, iconSvg('crest-settings', 20)),
      h(
        'div',
        { style: { minWidth: '0', flex: '1' } },
        h('strong', { style: { display: 'block', fontSize: '13px', color: 'var(--text-primary)' } }, t('Ajustes', 'Settings')),
        h('span', { style: { display: 'block', fontSize: '11px', color: 'var(--text-muted)' } }, t('Temas, idioma, modos y copias', 'Themes, language, modes & backups'))
      )
    );
    const settingsNav = h(
      'nav',
      { class: 'nv-nav-list', 'aria-label': t('Ajustes', 'Settings') },
      h(
        'button',
        {
          type: 'button',
          class: 'nv-nav-btn',
          onClick: () => returnFromSettings(),
        },
        h('span', { class: `nv-nav-icon tone-amber${orbCls}` }, iconSvg('arrow-left', 16)),
        h('span', null, getSettingsReturnLabel())
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'nv-nav-btn active',
          onClick: () => navigateToView('settings'),
        },
        h('span', { class: `nv-nav-icon tone-indigo${orbCls}` }, iconSvg('crest-settings', 16)),
        h('span', null, t('Panel de Sistema', 'System Panel'))
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'nv-nav-btn',
          onClick: () => openProfileModalV2(),
        },
        h('span', { class: `nv-nav-icon tone-cyan${orbCls}` }, iconSvg('user', 16)),
        h('span', null, term(t('Perfil y Logros', 'Profile & Achievements'), t('Perfil y Logros', 'Profile & Achievements')))
      )
    );
    sidebar.append(settingsHeader, settingsNav, footer);
    return;
  }

  const currentApp = getSuperAppById(currentAppId);
  const appLabel = currentApp ? (pro ? currentApp.proLabel : currentApp.rpgLabel) : 'App';
  const computeModuleSidebarSubtitle = () => {
    if (currentAppId === 'growth') {
      const pendingToday = (store.commandState?.tasks || []).filter(
        (tk) => tk && !tk.deleted_at && !tk.completed && tk.category !== 'habit'
      ).length;
      return pendingToday === 0
        ? t('Al día hoy', 'All caught up today')
        : pendingToday === 1
          ? t('1 pendiente hoy', '1 pending today')
          : t(`${pendingToday} pendientes hoy`, `${pendingToday} pending today`);
    }
    if (currentAppId === 'entertainment') {
      const mtItems = Array.isArray(store.commandState?.media_tracker?.items)
        ? store.commandState.media_tracker.items.filter((x) => x && x.kind !== 'boardgame')
        : [];
      const watching = mtItems.filter((x) => x.status === 'watching').length;
      const bgCount = Array.isArray(store.commandState?.board_games?.items)
        ? store.commandState.board_games.items.length
        : 0;
      return t(`${watching} en curso · ${bgCount} juegos`, `${watching} active · ${bgCount} games`);
    }
    if (currentAppId === 'wiki') {
      const entCount = Array.isArray(store.activeCodex?.entities) ? store.activeCodex.entities.length : 0;
      return t(`${entCount} fichas en códice`, `${entCount} codex entries`);
    }
    if (currentAppId === 'finance') {
      const balCents = Number(store.economy?.balance_cents ?? 0);
      return balCents >= 0 ? t('Balance positivo', 'Positive balance') : t('Atención al saldo', 'Watch balance');
    }
    return pro ? t('Estudio', 'Workspace') : `${t('Nv.', 'Lv.')}${lvlStats.level}`;
  };

  const appHeader = h(
    'div',
    { class: 'lsb-app-header' },
    h(
      'span',
      { class: `nv-nav-icon ${currentApp?.tone || 'tone-cyan'}${orbCls}` },
      iconSvg(currentApp?.crest || currentApp?.icon || 'crest-hub', 20)
    ),
    h(
      'div',
      { style: { minWidth: '0', flex: '1' } },
      h('strong', { style: { display: 'block', fontSize: '13px', color: 'var(--text-primary)' } }, appLabel),
      h(
        'span',
        {
          style: { display: 'block', fontSize: '11px', color: 'var(--text-muted)' },
          'data-sidebar-module-subtitle': currentAppId,
        },
        computeModuleSidebarSubtitle()
      )
    )
  );

  const appViews = getFilteredAppViews(currentAppId);
  const viewsNav = h(
    'nav',
    { class: 'nv-nav-list', 'aria-label': t(`Vistas de ${appLabel}`, `${appLabel} views`) },
    ...appViews.map((v) => {
      const isViewActive = isAppViewActive(v);
      const viewLabel = pro ? (v.proLabel || v.label || v.id) : (v.rpgLabel || v.label || v.id);
      const viewIcon = v.icon || currentApp.crest || 'grid';
      const viewTone = v.tone || currentApp.tone || 'tone-cyan';

      return h(
        'button',
        {
          type: 'button',
          class: `nv-nav-btn ${isViewActive ? 'active' : ''} ${v.rpgOnly ? 'rpg-only' : ''}`.trim(),
          dataset: { viewId: v.id, subTab: v.params?.subTab || '' },
          onClick: () => navigateToSuperApp(currentApp.id, v.id),
        },
        h('span', { class: `nv-nav-icon ${viewTone}${orbCls}` }, iconSvg(viewIcon, 17)),
        h('span', null, viewLabel)
      );
    })
  );

  // Contexto exclusivo de la Super-App actual
  let contextSection = null;
  if (currentAppId === 'growth') {
    const activeTasks = (store.commandState.tasks || []).filter((tItem) => !tItem.deleted_at);
    const pendingToday = activeTasks.filter((tItem) => tItem.category === 'daily' && !tItem.completed_cycle).length;
    contextSection = h(
      'div',
      { class: 'lsb-context-section' },
      h('div', { class: 'lsb-section-label' }, t('Atajos', 'Shortcuts')),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-sm btn-soft',
          style: { width: '100%', justifyContent: 'flex-start' },
          onClick: () => void loadCommandModule().then((m) => m.openTaskModal(null, 'daily')),
        },
        iconSvg('plus', 13),
        t('Nueva tarea', 'New task')
      ),
      h(
        'div',
        { style: { fontSize: '11.5px', color: 'var(--text-muted)', padding: '2px 4px' } },
        t(`${pendingToday} pendientes hoy`, `${pendingToday} pending today`)
      )
    );
  } else if (currentAppId === 'strata' && (_activeRoute.viewType === 'codex-index' || _activeRoute.viewType === 'codex-entity')) {
    const activeEntities = getActiveEntitiesLocal();
    const entities = activeEntities.slice(0, 7);
    const activeSlug = store.activeCodex?.slug || '';
    const wikisList =
      Array.isArray(store.codexList) && store.codexList.length > 0
        ? store.codexList
        : store.activeCodex
          ? [{ slug: activeSlug, title: store.activeCodex.title || activeSlug, entity_count: activeEntities.length }]
          : [];
    const sidebarWikis = h(
      'div',
      { class: 'codex-sidebar-wikis', 'aria-label': t('Wikis disponibles', 'Available Wikis') },
      h('div', { class: 'codex-sidebar-wikis-head' }, h('span', null, t('Tus Wikis', 'Your Wikis')), h('span', { class: 'code-pill' }, String(wikisList.length))),
      ...wikisList.map((cx) => {
        const isCurrent = cx.slug === activeSlug;
        const countNum = isCurrent ? activeEntities.length : Number(cx.entity_count ?? cx.count ?? 0);
        return h(
          'button',
          {
            type: 'button',
            class: `codex-sidebar-wiki-card ${isCurrent ? 'active' : ''}`.trim(),
            onClick: async () => {
              if (isCurrent) return;
              try {
                await dispatchAction('codex.manage', { op: 'select', slug: cx.slug }, { recordUndo: false });
                store.selectedCodexEntityId = getActiveEntitiesLocal()[0]?.id || null;
              } catch (err) {
                showToast(err.message, 'error');
              }
            },
          },
          h(
            'span',
            { class: 'lsb-nav-lead' },
            iconSvg('book', 13),
            h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, cx.title || cx.name || cx.slug)
          ),
          h('span', { class: 'code-pill' }, String(countNum))
        );
      })
    );
    contextSection = h(
      'div',
      { class: 'lsb-context-section' },
      sidebarWikis,
      h('div', { class: 'lsb-section-label' }, t('Fichas y Acciones', 'Entries & Actions')),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-sm btn-soft',
          style: { width: '100%', justifyContent: 'flex-start' },
          onClick: () => void loadCodexModule().then((m) => m.openEntityEditorModal(null)),
        },
        iconSvg('plus', 13),
        t('Nueva ficha', 'New entry')
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-sm btn-ghost',
          style: { width: '100%', justifyContent: 'flex-start' },
          onClick: () => void loadCodexModule().then((m) => m.openImportCodexModal()),
        },
        iconSvg('upload', 13),
        t('Importar .codex', 'Import .codex')
      ),
      ...entities.map((ent) =>
        h(
          'button',
          {
            type: 'button',
            class: `lsb-nav-item ${store.selectedCodexEntityId === ent.id ? 'active' : ''}`,
            onClick: () => navigateToView('codex-entity', { entityId: ent.id }),
          },
          h(
            'span',
            { class: 'lsb-nav-lead' },
            iconSvg('file-text', 12),
            h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, ent.name)
          )
        )
      )
    );
  }

  sidebar.append(...[appHeader, viewsNav, contextSection, footer].filter(Boolean));
}

// ============================================================================
// ZONA 3: Lienzo Central (#viewport) con preservación global de scroll
// ============================================================================
function getFilteredAppViews(appId) {
  const pro = isProMode();
  const isReligious = Boolean(store.commandState?.operator?.is_religious);
  const currentApp = getSuperAppById(appId);
  const rawViews = (currentApp?.views || []).filter((v) => {
    if (pro && v.rpgOnly) return false;
    if (v.requiresReligious && !isReligious) return false;
    return true;
  });
  if (appId !== 'finance') return rawViews;
  // Inflación y Dólar (%) siempre disponible junto al resto de secciones de Finanzas en todos los niveles
  const finExpLevel = String(store.commandState?.treasury?.experience_level || 'medium').toLowerCase();
  const allowedFinanceViewIds =
    finExpLevel === 'low'
      ? new Set(['wallet', 'movements', 'budget', 'obligations', 'inflation', 'church', 'stock'])
      : finExpLevel === 'medium'
        ? new Set(['wallet', 'movements', 'budget', 'obligations', 'inflation', 'church', 'stock'])
        : null;
  return allowedFinanceViewIds ? rawViews.filter((v) => allowedFinanceViewIds.has(v.id)) : rawViews;
}

function isAppViewActive(v) {
  const isShopActive = _activeRoute.viewType === 'treasury' && _activeRoute.params?.subTab === 'shop';
  const activeSubTab = _activeRoute.params?.subTab || 'wallet';
  const vType = v.viewType || v.tab || v.id;
  if (v.id === 'shop') return isShopActive;
  if (v.id === 'calendar' && vType === 'treasury') return _activeRoute.viewType === 'treasury' && !isShopActive && activeSubTab === 'calendar';
  if (vType === 'treasury' && v.params?.subTab) return _activeRoute.viewType === 'treasury' && !isShopActive && activeSubTab === v.params.subTab;
  if (v.id === 'treasury') return _activeRoute.viewType === 'treasury' && !isShopActive;
  if (v.id === 'strata-home') return _activeRoute.viewType === 'strata-hub';
  if (v.id === 'strata-editor') return _activeRoute.viewType === 'strata-editor';
  if (v.id === 'strata-graph' || v.id === 'codex-graph') return _activeRoute.viewType === 'codex-index' && _activeRoute.params?.viewMode === 'graph';
  if (v.id === 'strata-timeline' || v.id === 'codex-timeline') return _activeRoute.viewType === 'codex-index' && _activeRoute.params?.viewMode === 'timeline';
  if (v.id === 'strata-wiki' || v.id === 'codex') return (_activeRoute.viewType === 'codex-index' && _activeRoute.params?.viewMode !== 'graph' && _activeRoute.params?.viewMode !== 'timeline') || _activeRoute.viewType === 'codex-entity';
  if (v.id === 'entertainment-boardgames') return _activeRoute.viewType === 'atlas' && _activeRoute.params?.status === 'boardgames';
  if (v.id === 'entertainment-roulette') return _activeRoute.viewType === 'atlas' && _activeRoute.params?.status === 'roulette';
  if (v.id === 'entertainment-media') return _activeRoute.viewType === 'atlas' && !['boardgames', 'roulette'].includes(_activeRoute.params?.status);
  if (v.id === 'calendar' && vType === 'growth-calendar') return _activeRoute.viewType === 'growth-calendar';
  return _activeRoute.viewType === vType;
}

function buildAppBentoNavHeader(appId) {
  if (!appId || appId === 'hub' || !isBentoLayout()) return null;
  const pro = isProMode();
  const dockMode = isDockLayout();
  const currentApp =
    appId === 'settings'
      ? { id: 'settings', crest: 'crest-settings', proLabel: t('Ajustes del Sistema', 'System Settings'), rpgLabel: t('Ajustes del Sistema', 'System Settings') }
      : getSuperAppById(appId);
  if (!currentApp) return null;
  const appLabel = pro ? (currentApp.proLabel || currentApp.label || appId) : (currentApp.rpgLabel || currentApp.label || appId);
  const views = appId === 'settings' ? [] : getFilteredAppViews(appId);
  const op = store.commandState?.operator || {};
  const resolveViewLabel = (v) => (pro ? (v.proLabel || v.label || v.id) : (v.rpgLabel || v.label || v.id));

  const isExpandable3dNav = true;
  const navSigParts = views.map((v) => v.id).join(',');

  // Barra flotante limpia de pestañas 3D + Lottie dentro del módulo (sin duplicar Tutorial/Ajustes que viven en topbar)
  return h(
    'header',
    {
      class: `app-bento-nav-bar is-module-floating-tabs ${dockMode ? 'is-dock-pill-header' : ''} ${isExpandable3dNav ? 'is-finance-3d-nav' : ''}`.trim(),
      'data-app-bento-nav': appId,
      'data-expandable-3d-nav': isExpandable3dNav ? '1' : '0',
      'data-nav-sig': `${appId}|${dockMode ? 1 : 0}|${pro ? 1 : 0}|${getAppLanguage()}|${navSigParts}`,
    },
    h(
      'div',
      { class: 'app-bento-nav-main-row is-centered-tabs' },
      views.length > 0
        ? h(
            'nav',
            {
              class: `app-bento-pill-tabs ${dockMode ? 'dock-top-pill-nav' : ''} ${isExpandable3dNav ? 'fin-expandable-3d-tabs' : ''}`.trim(),
              role: 'tablist',
              'aria-label': appLabel,
            },
            ...views.map((v) => {
              const active = isAppViewActive(v);
              const viewLabel = resolveViewLabel(v);
              const lottieKey = resolveLottieKeyForSemanticIcon(v.icon || v.id);
              const tabIco = lottieKey
                ? lottieIcon(lottieKey, {
                    size: 19,
                    trigger: lottieKey === 'fire' ? 'loop' : 'hover',
                  })
                : area3dIconSvg(v.icon || 'bank', 20);
              if (isExpandable3dNav) {
                return h(
                  'button',
                  {
                    type: 'button',
                    role: 'tab',
                    class: `app-bento-pill-tab fin-nav-3d-pill ${active ? 'active' : ''}`.trim(),
                    'aria-selected': active ? 'true' : 'false',
                    'aria-label': viewLabel,
                    title: viewLabel,
                    dataset: { viewId: v.id, subTab: v.params?.subTab || '' },
                    onClick: () => navigateToSuperApp(appId, v.id),
                  },
                  h('span', { class: `fin-nav-3d-ico${lottieKey ? ' is-lottie-ico' : ''}`, 'aria-hidden': 'true' }, tabIco),
                  h('span', { class: 'fin-nav-pill-label' }, viewLabel)
                );
              }
              return h(
                'button',
                {
                  type: 'button',
                  role: 'tab',
                  class: `app-bento-pill-tab ${active ? 'active' : ''}`,
                  'aria-selected': active ? 'true' : 'false',
                  dataset: { viewId: v.id, subTab: v.params?.subTab || '' },
                  onClick: () => navigateToSuperApp(appId, v.id),
                },
                viewLabel
              );
            })
          )
        : null
    )
  );
}

function syncAppBentoNavBar() {
  const cw = document.getElementById('center-workspace');
  const vp = document.getElementById('viewport');
  if (!cw || !vp) return;
  const existing = cw.querySelector(':scope > .app-bento-nav-bar');
  const currentAppId = store.activeSuperApp || 'hub';
  const showModuleBar =
    store.ready &&
    isBentoLayout() &&
    currentAppId !== 'hub' &&
    currentAppId !== 'settings' &&
    currentAppId !== 'strata' &&
    _activeRoute.viewType !== 'settings';
  if (!showModuleBar) {
    if (existing) existing.remove();
    return;
  }
  const freshBar = buildAppBentoNavHeader(currentAppId);
  if (!freshBar) {
    if (existing) existing.remove();
    return;
  }
  if (existing) {
    existing.replaceWith(freshBar);
  } else {
    cw.insertBefore(freshBar, vp);
  }
}

let _viewportRenderSeq = 0;
let _lastRenderedViewSig = '';

export async function renderActiveViewport({ preserveScroll = true } = {}) {
  const viewport = document.getElementById('viewport');
  if (!viewport || !store.ready) return;

  const seq = ++_viewportRenderSeq;
  const viewType = _activeRoute.viewType || 'hub';
  const params = _activeRoute.params || {};
  const viewSig = `${viewType}|${params?.subTab || ''}`;
  const isViewChange = viewSig !== _lastRenderedViewSig;

  if (isProMode() && viewType === 'treasury' && params.subTab === 'shop') {
    params.subTab = 'wallet';
  }

  syncAppBentoNavBar();

  const renderFn = (renderAction) => {
    if (isViewChange) Motion.pauseForViewSwitch();
    if (preserveScroll) {
      withPreservedScroll(viewport, renderAction);
    } else {
      renderAction();
    }
    try {
      pruneDetachedLottieIcons();
      window.__aegisDisposeDetachedCharts?.();
    } catch (_) {}
    _lastRenderedViewSig = viewSig;
    queueMicrotask(() => {
      if (isViewChange) {
        Motion.resumeAfterViewSwitch();
        Motion.animateViewEntrance(viewport);
        Motion.animateKineticTitles(viewport);
      }
      animateCountUpTree(viewport);
      attachLiveTelemetryEffects(viewport);
      attachInteractive3dTilt(viewport);
    });
  };

  const cleanupDirectorIfActive = () => {
    if (typeof viewport._directorCleanup === 'function') {
      try {
        viewport._directorCleanup();
      } catch (_) {}
      viewport._directorCleanup = null;
    }
  };

  if (viewType === 'hub') {
    renderFn(() => renderHubModule(viewport, params));
    return;
  }

  // Cargar el módulo lazy ANTES de desmontar el Hub Solar para un intercambio atómico sin pantalla negra intermedia
  const spec = LAZY_VIEW_SPECS.get(viewType);
  if (spec) {
    let mod = _loadedModules.get(spec.moduleKey);
    if (!mod) {
      mod = await spec.loader();
      if (seq !== _viewportRenderSeq || !store.ready || (_activeRoute.viewType || 'hub') !== viewType) {
        return;
      }
    }
    renderFn(() => {
      cleanupDirectorIfActive();
      spec.render(mod, viewport, _activeRoute.params || {});
    });
    return;
  }

  if (MODULE_RENDERERS.has(viewType)) {
    renderFn(() => {
      cleanupDirectorIfActive();
      MODULE_RENDERERS.get(viewType)(viewport, params);
    });
  }
}

// ============================================================================
// Grips de Redimensionado y Atajos de Teclado
// ============================================================================
function wireResizeGrips() {
  document.querySelectorAll('.resize-grip').forEach((grip) => {
    grip.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      const edge = grip.dataset.resizeEdge;
      if (edge) {
        callWindow(`start_resize:${edge}`);
      }
    });
  });
}

function wireKeyboardShortcuts() {
  if (document.body && !document.body.hasAttribute('tabindex')) {
    document.body.tabIndex = -1;
  }

  let _aegisCtrlAltChordArmed = false;
  window.addEventListener('keyup', (e) => {
    if ((e.key === 'Control' || e.key === 'Alt') && _aegisCtrlAltChordArmed) {
      _aegisCtrlAltChordArmed = false;
      const isAltGr = typeof e.getModifierState === 'function' && e.getModifierState('AltGraph');
      if (!isAltGr && e.code !== 'AltRight') {
        e.preventDefault();
        void callToggleSubApp('strata').catch(() => {});
      }
    }
  }, true);

  window.addEventListener('keydown', async (e) => {
    const isAltGr = typeof e.getModifierState === 'function' && e.getModifierState('AltGraph');
    const code = String(e.code || '');
    const keyLower = String(e.key || '').toLowerCase();
    if ((e.key === 'Control' || e.key === 'Alt') && e.ctrlKey && e.altKey && !e.metaKey && !isAltGr && code !== 'AltRight') {
      _aegisCtrlAltChordArmed = true;
    } else if (e.key !== 'Control' && e.key !== 'Alt' && e.key !== 'Shift') {
      _aegisCtrlAltChordArmed = false;
    }

    const isStrataToggle =
      (e.ctrlKey && !e.metaKey && !isAltGr && (e.key === 'Tab' || (e.altKey && keyLower === 's'))) ||
      (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === '`' || e.code === 'Backquote'));
    if (isStrataToggle) {
      _aegisCtrlAltChordArmed = false;
      e.preventDefault();
      e.stopPropagation();
      void callToggleSubApp('strata').catch(() => {});
      return;
    }

    if (e.key === 'F11') {
      e.preventDefault();
      handleToggleFullscreen();
      return;
    }

    if (e.key === 'Escape') {
      closeContextMenu();
      hideTooltip();
      const helpOverlay = document.getElementById('aegis-help-modal-backdrop');
      if (helpOverlay) {
        e.preventDefault();
        helpOverlay.remove();
        return;
      }
      const rpgLevelsOverlay = document.getElementById('rpg-levels-modal-backdrop');
      if (rpgLevelsOverlay) {
        e.preventDefault();
        rpgLevelsOverlay.remove();
        return;
      }
      const cropOverlay = document.querySelector('#crop-modal-backdrop, .crop-modal-backdrop, .cropper-dialog-backdrop');
      if (cropOverlay) {
        e.preventDefault();
        if (typeof cropOverlay._closeCropper === 'function') {
          cropOverlay._closeCropper();
        } else {
          cropOverlay.remove();
        }
        return;
      }
      if (isModalOpen()) {
        e.preventDefault();
        closeModal();
        return;
      }
      // Si no hay modal ni inspector ni foco en campo de texto, Esc abre el Hub Director global
      const tagEsc = String(document.activeElement?.tagName || '').toLowerCase();
      const inInput = tagEsc === 'input' || tagEsc === 'textarea' || tagEsc === 'select' || document.activeElement?.isContentEditable;
      const hasSideInspector = Boolean(document.querySelector('[data-gtl-inspector]'));
      if (!inInput && !hasSideInspector && _activeRoute.viewType !== 'hub') {
        e.preventDefault();
        navigateToView('hub', { forceDirector: true }, { viewId: 'hub', animate: true });
      }
      return;
    }

    if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && (e.key === 'P' || e.key === 'p')) {
      e.preventDefault();
      togglePrivacyMode();
      return;
    }

    if (e.altKey && e.key === 'ArrowLeft') {
      e.preventDefault();
      goHistory(-1);
      return;
    }
    if (e.altKey && e.key === 'ArrowRight') {
      e.preventDefault();
      goHistory(1);
      return;
    }

    const ctrl = e.ctrlKey || e.metaKey;
    if (!ctrl) return;

    const lower = e.key.toLowerCase();

    if (e.key === '0') {
      e.preventDefault();
      navigateToView('hub');
      return;
    }

    if (e.key >= '1' && e.key <= '6') {
      e.preventDefault();
      const target = APP_MODULES[Number(e.key) - 1];
      if (target) navigateToModule(target.id);
      return;
    }

    if (lower === 'k') {
      e.preventDefault();
      openQuickSearchModal();
      return;
    }

    if (lower === 'b') {
      e.preventDefault();
      toggleLeftSidebar();
      return;
    }

    if (lower === 'n') {
      e.preventDefault();
      void loadCommandModule().then((m) => m.openTaskModal(null, 'daily'));
      return;
    }

    if (lower === 's') {
      e.preventDefault();
      try {
        await dispatchAction('backup.create', {}, { recordUndo: false });
        showToast(t('Guardado y copia de seguridad creados (Ctrl+S).', 'Saved and backup created (Ctrl+S).'), 'success', 2000);
      } catch (err) {
        showToast(err.message, 'error');
      }
      return;
    }

    const inEditable =
      document.activeElement &&
      (document.activeElement.tagName === 'INPUT' ||
        document.activeElement.tagName === 'TEXTAREA' ||
        document.activeElement.isContentEditable);

    if (!inEditable && lower === 'z' && !e.shiftKey) {
      e.preventDefault();
      try {
        const ok = await performUndo();
        if (ok) showToast(t('Acción deshecha (Undo).', 'Action undone.'), 'info', 1600);
      } catch (err) {
        showToast(err.message, 'error');
      }
      return;
    }

    if (!inEditable && (lower === 'y' || (lower === 'z' && e.shiftKey))) {
      e.preventDefault();
      try {
        const ok = await performRedo();
        if (ok) showToast(t('Acción rehecha (Redo).', 'Action redone.'), 'info', 1600);
      } catch (err) {
        showToast(err.message, 'error');
      }
    }
  });
}

// ============================================================================
// Arranque Principal de Apex // OS
// ============================================================================
function mountBootLoadingOverlay() {
  if (typeof document === 'undefined' || !document.body) return null;
  const existing = document.getElementById('aegis-loading-overlay');
  if (existing) {
    const fillEl = existing.querySelector('.app-splash-fill');
    const stageEl = existing.querySelector('.app-splash-stage');
    const pctEl = existing.querySelector('.app-splash-pct');
    if (fillEl) {
      fillEl.classList.remove('is-boot-init');
      fillEl.style.transition = 'transform 180ms ease';
      fillEl.style.transform = 'scaleX(0.24)';
    }
    if (stageEl) stageEl.textContent = t('Inicializando espacio de trabajo…', 'Initializing workspace…');
    if (pctEl) pctEl.textContent = '24%';
    existing._setProgress = (pct, label) => {
      const clamped = Math.max(0, Math.min(100, Math.round(pct)));
      if (fillEl) fillEl.style.transform = `scaleX(${(clamped / 100).toFixed(2)})`;
      if (pctEl) pctEl.textContent = `${clamped}%`;
      if (label && stageEl) stageEl.textContent = label;
    };
    return existing;
  }

  const fillEl = h('div', { class: 'app-splash-fill', style: { transform: 'scaleX(0.22)', transition: 'transform 180ms ease' } });
  const stageEl = h('span', { class: 'app-splash-stage' }, t('Inicializando espacio de trabajo…', 'Initializing workspace…'));
  const pctEl = h('span', { class: 'app-splash-pct' }, '22%');

  const overlay = h(
    'div',
    {
      id: 'aegis-loading-overlay',
      class: 'app-splash-overlay is-active is-immediate',
      dataset: { state: 'loading' },
      role: 'status',
      'aria-live': 'polite',
      'aria-label': t('Cargando AEGIS // OS', 'Loading AEGIS // OS'),
    },
    h(
      'div',
      { class: 'app-splash-card app-growth tone-cyan is-static' },
      h('div', { class: 'app-splash-eyebrow' }, 'AEGIS // OS'),
      h('div', { class: 'app-splash-crest tone-cyan' }, iconSvg('crest-hub', 44)),
      h('div', { class: 'app-splash-title' }, 'AEGIS'),
      h('div', { class: 'app-splash-sub' }, t('Preparando módulos, caché visual y estudio editorial…', 'Preparing modules, visual cache, and editorial studio…')),
      h('div', { class: 'app-splash-stage-row' }, stageEl, pctEl),
      h('div', { class: 'app-splash-bar', 'aria-hidden': 'true' }, fillEl)
    )
  );
  overlay._setProgress = (pct, label) => {
    const clamped = Math.max(0, Math.min(100, Math.round(pct)));
    fillEl.style.transform = `scaleX(${(clamped / 100).toFixed(2)})`;
    pctEl.textContent = `${clamped}%`;
    if (label) stageEl.textContent = label;
  };
  document.body.appendChild(overlay);
  return overlay;
}

async function dismissBootLoadingOverlay(overlay) {
  if (!overlay) return;
  try {
    overlay._setProgress?.(100, t('AEGIS listo', 'AEGIS ready'));
    await new Promise((resolve) => window.requestAnimationFrame(resolve));
    overlay.dataset.state = 'done';
    overlay.classList.add('is-leaving');
    const reduced = store.animations === 'reduced' || window.__aegisFastSplash === true;
    const waitMs = reduced ? 40 : 80;
    await new Promise((resolve) => window.setTimeout(resolve, waitMs));
  } finally {
    if (overlay.parentNode) overlay.remove();
  }
}

async function bootApp() {
  const bootOverlay = mountBootLoadingOverlay();
  wireResizeGrips();
  wireKeyboardShortcuts();

  bus.on('save.status', ({ status }) => {
    if (_saveDotPill) {
      _saveDotPill.dataset.state = status;
      _saveDotPill.title = `${t('Guardado local', 'Local save')}: ${status}`;
    }
  });

  bus.on('theme.changed', ({ theme } = {}) => {
    renderThemeBackdrop();
    syncWindowTheme(theme || store.config?.theme);
    if (store.ready) {
      buildTopbar();
      if (_activeRoute.viewType === 'hub') {
        const vp = document.getElementById('viewport');
        if (vp && typeof vp._directorUpdateLive === 'function' && vp._directorUpdateLive({ theme: true })) {
          return;
        }
      }
      if (['hub', 'treasury', 'today', 'habits', 'atlas', 'growth-atlas', 'codex-index'].includes(_activeRoute.viewType)) {
        runWithReactiveUpdateGuard(() => renderActiveViewport({ preserveScroll: true }));
      }
    }
  });

  bus.on('animations.changed', () => {
    // Las animaciones se aplican directamente vía clases body.anim-* sin re-render destructivo.
  });

  bus.on('ui_prefs.changed', ({ languageChanged } = {}) => {
    if (!store.ready) return;
    if (window.__apexTourActive) {
      _pendingViewportRefresh = true;
      return;
    }
    renderThemeBackdrop();
    syncActiveAppAttributes(_activeRoute.appId || 'hub');
    buildLeftSidebar();
    if (languageChanged) {
      buildTopbar();
      runWithReactiveUpdateGuard(() => renderActiveViewport({ preserveScroll: true }));
    }
  });

  bus.on('app_mode.changed', () => {
    if (!store.ready) return;
    if (isProMode() && _activeRoute.viewType === 'treasury' && _activeRoute.params?.subTab === 'shop') {
      _activeRoute.params = { ...(_activeRoute.params || {}), subTab: 'wallet' };
    }
    buildTopbar();
    buildLeftSidebar();
    if (_activeRoute.appId === 'hub') {
      runWithReactiveUpdateGuard(() => renderActiveViewport({ preserveScroll: true }));
    }
  });

  bus.on('treasury.subtab', ({ subTab, skipRender } = {}) => {
    if (!store.ready || !subTab) return;
    if (_activeRoute.viewType !== 'treasury' || _activeRoute.params?.subTab !== subTab) {
      if (skipRender && _activeRoute.viewType === 'treasury') {
        const nextParams = { ...(_activeRoute.params || {}), subTab };
        _activeRoute = { ..._activeRoute, viewId: subTab, params: nextParams };
        store.activeViewParams = nextParams;
        recordHistoryEntry(_activeRoute);
        buildLeftSidebar();
        return;
      }
      runWithReactiveUpdateGuard(() => {
        navigateToView('treasury', { ...(_activeRoute.params || {}), subTab }, { viewId: subTab });
      });
    }
  });

  bus.on('navigate.view', ({ viewType, params, options } = {}) => {
    if (!store.ready || !viewType) return;
    navigateToView(viewType, params || {}, options || {});
  });

  let _pendingViewportRefresh = false;

  const isTypingOrMenuActive = () => {
    const ae = document.activeElement;
    const viewport = document.getElementById('viewport');
    const nonTextTypes = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file']);
    const isTextInput =
      ae &&
      (ae.tagName === 'TEXTAREA' ||
        ae.isContentEditable ||
        (ae.tagName === 'INPUT' && !nonTextTypes.has(String(ae.type || 'text').toLowerCase())));
    const inViewportInput = Boolean(ae && viewport && viewport.contains(ae) && isTextInput);
    const hasOpenMenu = Boolean(document.querySelector('.context-menu, .aegis-context-menu, .dropdown-menu.open'));
    return inViewportInput || hasOpenMenu;
  };

  document.addEventListener('focusout', () => {
    if (_pendingViewportRefresh && store.ready && !isModalOpen()) {
      window.setTimeout(() => {
        if (_pendingViewportRefresh && store.ready && !isModalOpen() && !isTypingOrMenuActive()) {
          _pendingViewportRefresh = false;
          runWithReactiveUpdateGuard(() => renderActiveViewport({ preserveScroll: true }));
        }
      }, 60);
    }
  });

  bus.on('ui.modal.changed', ({ open } = {}) => {
    if (!open && _pendingViewportRefresh && store.ready) {
      _pendingViewportRefresh = false;
      runWithReactiveUpdateGuard(() => renderActiveViewport({ preserveScroll: true }));
    }
  });

  bus.on('state.updated', ({ action, payload } = {}) => {
    if (
      action === 'cloud.sync.auto' ||
      action === 'cloud.sync.push' ||
      action === 'state.flush' ||
      action === 'security.status' ||
      action === 'data.audit.scan' ||
      action === 'cloud.auth.status' ||
      action === 'cloud.strata.list_shared' ||
      action === 'cloud.strata.fetch_readonly' ||
      action === 'cloud.mobile.snapshot'
    ) {
      return;
    }
    if (window.__apexTourActive) {
      _pendingViewportRefresh = true;
      return;
    }
    // Privacidad o cambio de estructura interna sobre el Hub Solar: actualizar DOM en vivo SIN resetear la cámara 3D
    if (action === 'privacy.toggle' || action === 'ui_layout.changed') {
      buildTopbar();
      if (_activeRoute.viewType === 'hub') {
        const vp = document.getElementById('viewport');
        if (vp && typeof vp._directorUpdateLive === 'function') {
          vp._directorUpdateLive({ privacy: action === 'privacy.toggle' });
          return;
        }
      }
      if (action === 'ui_layout.changed') return;
    }
    if (action === 'settings.update' && payload && typeof payload === 'object') {
      const keys = Object.keys(payload);
      const isVisualPrefOnly =
        keys.length > 0 && keys.every((k) => k === 'theme' || k === 'animations' || k === 'ui_prefs' || k === 'strata_prefs');
      if (isVisualPrefOnly) {
        buildTopbar();
        return;
      }
    }
    if (action === 'operator.update') {
      buildTopbar();
      buildLeftSidebar();
      if (_activeRoute.viewType === 'hub') {
        const vp = document.getElementById('viewport');
        if (vp && typeof vp._directorUpdateLive === 'function') {
          vp._directorUpdateLive({ profile: true });
          return;
        }
      }
      if (_activeRoute.viewType !== 'hub' && _activeRoute.viewType !== 'command') {
        return;
      }
      if (isModalOpen() || isTypingOrMenuActive()) {
        _pendingViewportRefresh = true;
        return;
      }
      runWithReactiveUpdateGuard(() => renderActiveViewport({ preserveScroll: true }));
      return;
    }
    const isAuthAction = String(action || '').startsWith('cloud.auth.');
    if (!isAuthAction && isTypingOrMenuActive()) {
      _pendingViewportRefresh = true;
      return;
    }
    buildTopbar();
    buildLeftSidebar();
    if (isModalOpen()) {
      _pendingViewportRefresh = true;
      return;
    }
    runWithReactiveUpdateGuard(() => renderActiveViewport({ preserveScroll: true }));
    if (isAuthAction) {
      window.requestAnimationFrame(() => {
        if (document.body && (!document.activeElement || !document.activeElement.isConnected)) {
          document.body.tabIndex = -1;
          try { document.body.focus({ preventScroll: true }); } catch { document.body.focus(); }
        }
      });
    }
  });

  bus.on('superapps.changed', () => {
    if (!store.ready) return;
    buildTopbar();
    buildLeftSidebar();
    if (_activeRoute.appId === 'hub') {
      runWithReactiveUpdateGuard(() => renderActiveViewport({ preserveScroll: true }));
    }
  });

  bus.on('modules.changed', () => {
    if (!store.ready) return;
    buildLeftSidebar();
    if (_activeRoute.appId === 'hub') {
      runWithReactiveUpdateGuard(() => renderActiveViewport({ preserveScroll: true }));
    }
  });

  bus.on('inspector.updated', () => {
    buildLeftSidebar();
  });

  async function openCodexEntityFromBridge({ entityId, codexSlug }) {
    if (store.paths?.wiki_installed === false) {
      promptInstallOptionalModule('wiki');
      return;
    }
    if (!entityId) return;
    if (codexSlug && store.activeCodex?.slug !== codexSlug) {
      try {
        await dispatchAction('codex.manage', { op: 'select', slug: codexSlug }, { recordUndo: false });
      } catch (err) {
        showToast(err.message || 'No se pudo abrir la base Wiki vinculada.', 'error');
        return;
      }
    }
    store.selectedCodexEntityId = entityId;
    navigateToView('codex-entity', { entityId });
  }

  bus.on('codex.open_tab', (payload) => {
    openCodexEntityFromBridge(payload || {});
  });

  bus.on('codex.navigate', (payload) => {
    openCodexEntityFromBridge(payload || {});
  });

  window.addEventListener('aegis:open-codex-entity', (e) => {
    openCodexEntityFromBridge(e?.detail || {});
  });

  bus.on('codex.entity.deleted', ({ id }) => {
    if (_activeRoute.viewType === 'codex-entity' && _activeRoute.params?.entityId === id) {
      navigateToView('codex-index', { viewMode: 'index', codexSlug: store.activeCodex?.slug || '' });
    }
  });

  bus.on('campaign.opened', ({ campaign }) => {
    if (!campaign) return;
    navigateToView('missions', { campaignId: campaign.id });
  });

  try {
    setToastUndoHandler(() => performUndo());
    const bootData = await initializeStore();
    if (Array.isArray(bootData?.ar_holidays)) {
      window.__aegisArHolidays = bootData.ar_holidays;
      hydrateArHolidaysList(bootData.ar_holidays);
    }
    if (bootData?.sub_app_sessions && typeof bootData.sub_app_sessions === 'object') {
      store.subAppSessions = bootData.sub_app_sessions;
    }
    _lastKnownDateStr = currentLocalDateStr();

    applyUiPrefs(store.config?.ui_prefs);
    Motion.init({ animations: store.config?.animations, displayPrefs: store.displayPrefs });
    initLottieEngine();
    installSafeSelectEngine();
    initAutoLockGuard();
    syncWindowTheme(store.config?.theme);
    syncShellCollapseClasses();
    renderThemeBackdrop();
    bootOverlay?._setProgress?.(64, t('Pre-renderizando vistas y caché…', 'Pre-rendering views & cache…'));

    _suppressHistoryPush = true;
    const startView = getUiPrefs().start_view || 'hub';
    const lastMod = startView === 'last' ? loadLastOpenedModule() : null;
    if (lastMod && isModuleEnabled(lastMod)) {
      navigateToSuperApp(lastMod);
    } else if (startView === 'missions') {
      const camp = getActiveCampaignLocal();
      navigateToView('missions', { campaignId: camp?.id }, { viewId: 'missions', skipSplash: true });
    } else if (startView === 'codex-index' && store.paths?.wiki_installed !== false) {
      navigateToView(
        'codex-index',
        { viewMode: 'index', codexSlug: store.activeCodex?.slug || '' },
        { viewId: 'codex-index', skipSplash: true }
      );
    } else if (startView === 'treasury') {
      navigateToView('treasury', { subTab: 'wallet' }, { viewId: 'treasury', skipSplash: true });
    } else if (startView === 'today') {
      navigateToView('today', {}, { viewId: 'today', skipSplash: true });
    } else {
      navigateToView('hub', {}, { viewId: 'hub', skipSplash: true });
    }
    _suppressHistoryPush = false;

    // Pre-calentar selectores puros en memoria antes de retirar el overlay (Strata y módulos pesados se cargan bajo demanda)
    try {
      computeStrategyTelemetry();
      computeProfileTitles();
      getGlobalLevelProgress(store.economy?.total_xp || 0);
      getVisibleSuperApps();
      getActiveEntitiesLocal();
      getActiveCampaignLocal();
    } catch (_warmErr) {
      // No bloquear arranque si un selector auxiliar falla
    }

    const openFromSubAppWithSplash = (targetView) => {
      if (_splashWorkTimer) {
        window.clearTimeout(_splashWorkTimer);
        _splashWorkTimer = 0;
      }
      clearAppSplash();
      navigateToView(targetView, {}, { viewId: targetView, skipSplash: true });
    };
    window.__aegisNavigateHub = () => openFromSubAppWithSplash('hub');
    window.__aegisNavigateToApp = (appId, viewId = '', extraParams = {}) => {
      const clean = String(appId || 'hub').trim().toLowerCase() || 'hub';
      if (clean === 'hub') {
        navigateToView('hub', {}, { viewId: 'hub', skipSplash: true, animate: true });
        return;
      }
      navigateToSuperApp(clean, viewId || null, extraParams);
    };
    window.__aegisOpenFinanceFromDesktop = ({ openNewTx = false } = {}) => {
      navigateToSuperApp('finance', 'wallet');
      if (openNewTx) {
        let tries = 0;
        const attemptClick = () => {
          const btn = document.querySelector('[data-fin-new-tx="1"]');
          if (btn instanceof HTMLElement) {
            btn.click();
            return;
          }
          if (tries < 15) {
            tries += 1;
            window.setTimeout(attemptClick, 120);
          }
        };
        window.setTimeout(attemptClick, 180);
      }
    };
    window.__aegisOpenTodayFromDesktop = () => {
      navigateToSuperApp('growth', 'today');
    };
    window.__aegisSyncExternalState = async () => {
      try {
        const res = await dispatchAction('state.flush', {}, { recordUndo: false, silent: true });
        if (res?.command_state) {
          store.commandState = res.command_state;
        }
        if (res?.economy) {
          store.economy = res.economy;
        }
        void renderActiveViewport({ preserveScroll: true });
      } catch (_) {}
    };
    // Verificar una vez al día vencimientos críticos del Radar y enviar notificación nativa Windows
    window.setTimeout(() => {
      void import('./modules/radar.js')
        .then((m) => m.maybeNotifyCriticalRadarEvents?.(store.commandState))
        .catch(() => {});
    }, 3500);
    window.__apexNotifyStrataWords = (wordsToday) => {
      const val = Math.max(0, Math.round(Number(wordsToday || 0)));
      if (val < 1) return;
      void dispatchAction(
        'habits.trigger.evaluate',
        { source: 'strata', value: val },
        { recordUndo: false, silent: true }
      )
        .then((res) => {
          const list = Array.isArray(res?.triggered_habits) ? res.triggered_habits : [];
          if (list.length > 0) {
            showToast(
              t(
                `✓ Hábito auto-completado por Strata: ${list.map((x) => x.title).join(', ')}`,
                `✓ Strata habit auto-checked: ${list.map((x) => x.title).join(', ')}`
              ),
              'success',
              2800
            );
          }
        })
        .catch(() => {});
    };
    window.__aegisSyncSubAppSessions = (sessions) => {
      if (sessions && typeof sessions === 'object') {
        store.subAppSessions = sessions;
        buildTopbar();
        const wordsToday = Number(sessions?.strata?.words_today || sessions?.strata?.word_count || 0);
        if (wordsToday > 0) {
          window.__apexNotifyStrataWords(wordsToday);
        }
      }
    };
    window.__aegisReturnFromSettings = () => returnFromSettings();
    window.__aegisGetSettingsReturnLabel = () => getSettingsReturnLabel();
    window.__aegisOpenSettings = (opts = {}) => {
      const fromSubApp = typeof opts?.fromSubApp === 'string' && opts.fromSubApp ? opts.fromSubApp : '';
      const navParams = {};
      if (typeof opts?.section === 'string' && opts.section) {
        navParams.section = opts.section;
      } else if (fromSubApp === 'strata') {
        navParams.section = 'strata';
      }
      return navigateToView('settings', navParams, {
        viewId: 'settings',
        skipSplash: true,
        animate: true,
        fromSubApp,
      });
    };
    window.__aegisSetThemeFromSubApp = (themeId) => {
      if (themeId) void selectThemeById(themeId);
    };
    window.__aegisHubRafActive = () => false;
    window.__aegisOpenTutorial = (opts = {}) => void loadTutorialModule().then((m) => m.openOnboardingTutorialModal(opts));
    window.__aegisOpenProfileModal = (opts = {}) => openProfileModalV2(opts);
    window.__aegisRebuildSidebar = () => {
      buildLeftSidebar();
      syncAppBentoNavBar();
    };
    window.__aegisAnimateCategorySwap = (el) => {
      if (el) Motion.animateViewEntrance(el, { isCategorySwap: true });
    };
    recordHistoryEntry(_activeRoute);

    if (Array.isArray(bootData.recovery_notices)) {
      for (const msg of bootData.recovery_notices) {
        showToast(msg, 'error', 6500);
      }
    }

    // Vigilante de cruce de medianoche local con la app abierta
    window.setInterval(async () => {
      const todayNow = currentLocalDateStr();
      if (_lastKnownDateStr && todayNow !== _lastKnownDateStr) {
        _lastKnownDateStr = todayNow;
        try {
          const res = await dispatchAction('cycle.check', {}, { recordUndo: false });
          if (res.changed) {
            showToast('Nuevo ciclo diario detectado: tareas y energía actualizadas.', 'info', 4000);
          }
        } catch (_err) {
          // Ignorar silenciosamente
        }
      }
    }, 15000);

    console.info('AEGIS_SHELL_READY', store.config.theme, store.activeModule, store.appMode);
  } catch (err) {
    const viewport = document.getElementById('viewport');
    if (viewport) {
      clear(viewport);
      viewport.appendChild(
        h(
          'div',
          { style: { padding: '32px', color: 'var(--accent-danger)', fontFamily: 'var(--font-mono)' } },
          `${t('ERROR CRÍTICO DE ARRANQUE', 'CRITICAL BOOT ERROR')} // ${err.message || err}`
        )
      );
    }
  } finally {
    await dismissBootLoadingOverlay(bootOverlay);
    // Los módulos pesados (Finanzas, Desarrollo, Ajustes, Entretenimiento, Wiki) se cargan estrictamente bajo demanda al entrar (menor RAM en arranque)
    if (store.ready) {
      window.setTimeout(() => {
        if (!document.querySelector('[data-onboarding-overlay="1"]') && !document.querySelector('.tutorial-modal-shell') && !isModalOpen()) {
          void loadOnboardingModule().then(async (m) => {
            const shouldOpen = await m.shouldAutoLaunchOnboarding();
            if (shouldOpen) {
              launchApexOnboardingWizard({ force: false });
            }
          });
        }
      }, 240);
    }
  }
}

function initGlobalShellZoomGuard() {
  if (window.__aegisShellZoomGuardBound) return;
  window.__aegisShellZoomGuardBound = true;
  document.addEventListener(
    'wheel',
    (e) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      if (!e.target?.closest?.('#tree-canvas-scroll, .tree-canvas-scroll')) {
        e.preventDefault();
      }
    },
    { passive: false, capture: true }
  );
  document.addEventListener(
    'keydown',
    (e) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      if (e.key === '+' || e.key === '=' || e.key === '-' || e.key === '0') {
        e.preventDefault();
      }
    },
    true
  );
}

function initGlobalCustomSelectPopover() {
  if (window.__aegisCustomSelectBound) return;
  window.__aegisCustomSelectBound = true;

  let activePop = null;
  let activeSelect = null;
  let cleanupFns = [];

  const closeActive = () => {
    cleanupFns.forEach((fn) => {
      try { fn(); } catch (_e) {}
    });
    cleanupFns = [];
    if (activePop && activePop.parentNode) {
      activePop.remove();
    }
    activePop = null;
    activeSelect = null;
  };

  const openForSelect = (sel) => {
    if (!sel || !sel.isConnected || sel.disabled || sel.multiple || (sel.size && sel.size > 1)) return;
    const prevSame = activeSelect === sel;
    closeActive();
    if (prevSame) return;

    const rect = sel.getBoundingClientRect();
    const pop = h('div', {
      class: 'aegis-select-popover',
      'data-aegis-select-popover': '1',
      role: 'listbox',
    });

    const addOptionBtn = (opt) => {
      const isSelected = opt.value === sel.value;
      const btn = h(
        'button',
        {
          type: 'button',
          role: 'option',
          'aria-selected': isSelected ? 'true' : 'false',
          disabled: Boolean(opt.disabled),
          class: `aegis-select-opt${isSelected ? ' is-selected' : ''}${opt.disabled ? ' is-disabled' : ''}`,
          'data-select-val': opt.value,
          onMouseDown: (ev) => ev.preventDefault(),
          onClick: (ev) => {
            ev.stopPropagation();
            if (opt.disabled) return;
            sel.value = opt.value;
            Array.from(sel.options).forEach((o) => {
              o.selected = o.value === opt.value;
            });
            closeActive();
            sel.dispatchEvent(new Event('input', { bubbles: true }));
            sel.dispatchEvent(new Event('change', { bubbles: true }));
          },
        },
        h('span', { class: 'aegis-select-opt-label' }, opt.textContent || opt.label || opt.value || ''),
        isSelected ? iconSvg('check', 12) : null
      );
      pop.appendChild(btn);
    };

    for (const child of Array.from(sel.children)) {
      if (child.tagName === 'OPTGROUP') {
        if (child.label) {
          pop.appendChild(h('div', { class: 'aegis-select-group-label' }, child.label));
        }
        for (const subOpt of Array.from(child.children)) {
          if (subOpt.tagName === 'OPTION') addOptionBtn(subOpt);
        }
      } else if (child.tagName === 'OPTION') {
        addOptionBtn(child);
      }
    }

    if (pop.childElementCount === 0) {
      pop.appendChild(h('div', { class: 'aegis-select-empty' }, t('Sin opciones disponibles', 'No options available')));
    }

    const popWidth = Math.min(window.innerWidth - 16, Math.max(Math.round(rect.width), 200));
    pop.style.minWidth = `${popWidth}px`;
    pop.style.maxWidth = `${Math.min(window.innerWidth - 16, Math.max(popWidth, 340))}px`;
    document.body.appendChild(pop);

    const measured = pop.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom - 10;
    const spaceAbove = rect.top - 10;
    let top = rect.bottom + 4;
    if (spaceBelow < Math.min(measured.height, 180) && spaceAbove > spaceBelow) {
      top = Math.max(10, rect.top - measured.height - 4);
    } else {
      top = Math.max(10, Math.min(top, window.innerHeight - measured.height - 10));
    }
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - measured.width - 8));
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;

    const selItem = pop.querySelector('.aegis-select-opt.is-selected');
    if (selItem && typeof selItem.scrollIntoView === 'function') {
      selItem.scrollIntoView({ block: 'nearest' });
    }

    activePop = pop;
    activeSelect = sel;

    const onOutside = (ev) => {
      if (!pop.contains(ev.target) && ev.target !== sel && !sel.contains(ev.target)) {
        closeActive();
      }
    };
    const onEsc = (ev) => {
      if (ev.key === 'Escape') {
        ev.stopPropagation();
        closeActive();
        sel.focus();
      }
    };
    const onScrollOrResize = (ev) => {
      if (ev?.type === 'scroll' && pop.contains(ev.target)) return;
      closeActive();
    };

    window.setTimeout(() => {
      if (activePop !== pop) return;
      document.addEventListener('pointerdown', onOutside, true);
      document.addEventListener('keydown', onEsc, true);
      window.addEventListener('resize', onScrollOrResize, true);
      document.addEventListener('scroll', onScrollOrResize, true);
      cleanupFns.push(
        () => document.removeEventListener('pointerdown', onOutside, true),
        () => document.removeEventListener('keydown', onEsc, true),
        () => window.removeEventListener('resize', onScrollOrResize, true),
        () => document.removeEventListener('scroll', onScrollOrResize, true)
      );
    }, 0);
  };

  document.addEventListener(
    'mousedown',
    (e) => {
      if (e.button !== 0) return;
      const sel = e.target?.closest?.('select');
      if (!sel || sel.disabled || sel.multiple || (sel.size && sel.size > 1)) return;
      e.preventDefault();
      sel.focus();
      openForSelect(sel);
    },
    true
  );

  document.addEventListener(
    'keydown',
    (e) => {
      const sel = document.activeElement;
      if (!sel || sel.tagName !== 'SELECT' || sel.disabled || sel.multiple || (sel.size && sel.size > 1)) return;
      if (e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (!activePop || activeSelect !== sel) {
          e.preventDefault();
          openForSelect(sel);
        }
      }
    },
    true
  );
}

initGlobalShellZoomGuard();
initUsageTracker(() => store.activeSuperApp || 'hub');
bootApp();
