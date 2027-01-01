/**
 * APEX vNext — Onboarding Guiado del Cuaderno (Paso 0 -> Pantallas 1..4)
 * - Cuadros flotantes sólidos sobre el Hub oscurecido (CERO backdrop-filter: blur).
 * - Progreso guardado paso a paso (si se cierra con Esc o X, retoma exactamente donde quedó).
 * - Migración segura para usuarios existentes: si %APPDATA%\AEGIS ya tiene datos previos,
 *   NO interrumpe al abrir y queda disponible como "Repetir onboarding" en Ajustes.
 * - Efectos reales declarados en Paso 2 (Estudiante / Actividad) + miniaturas reales en Paso 1
 *   + prueba rápida de ~1s de animaciones en Paso 3 + opción "Cargar datos de ejemplo" en Paso 4.
 */

import { clear, h } from '../dom.js';
import { callDispatch } from '../bridge-client.js';
import {
  applyAnimations,
  applyTheme,
  applyUiPrefs,
  getAppLanguage,
  getUiPrefs,
  setUiLayout,
  store,
} from '../state.js';
import { lucideIcon } from '../components/capsule-list.js';
import { openRestoreApexVaultModal } from './security-ui.js';
import Motion from '../core/motion.js';

const tr = (es, en) => (getAppLanguage() === 'en' ? en : es);

const STEP_COUNT = 5; // Paso 0 + Pantallas 1, 2, 3, 4

// --------------------------------------------------------------------------
// Detección segura de usuarios existentes (migración sin interrumpir datos previos)
// --------------------------------------------------------------------------

export function hasExistingUserData() {
  const prefs = getUiPrefs();
  if (prefs.onboarding_completed === true || prefs.tutorial_completed === true) return true;
  const cs = store.commandState || {};
  const txs = (cs.treasury?.transactions || []).filter((t) => t && !t.deleted_at);
  if (txs.length > 0) return true;
  const rawCamps = Array.isArray(cs.campaigns?.items) ? cs.campaigns.items : [];
  const customCamps = rawCamps.filter((c) => c && !c.deleted_at && !c.is_default && !c.is_seed);
  if (customCamps.length >= 2) return true;
  const tasks = (cs.tasks || []).filter((t) => t && !t.deleted_at);
  if (tasks.some((t) => Boolean(t.completed_cycle))) return true;
  if (tasks.length >= 3) return true;
  const codexEntries = Object.values(store.codex?.entities || {}).filter((e) => e && !e.deleted_at);
  if (codexEntries.length > 0) return true;
  const opName = String(cs.operator?.name || '').trim().toLowerCase();
  if (opName && !['operador', 'operator', 'usuario', 'user', ''].includes(opName)) return true;
  return false;
}

export async function shouldAutoLaunchOnboarding() {
  const prefs = getUiPrefs();
  if (prefs.onboarding_completed === true) return false;
  // Si el usuario tiene datos reales previos en %APPDATA%\AEGIS, migrar silenciosamente sin mostrar onboarding
  if (hasExistingUserData()) {
    try {
      await persistOnboardingPrefs({ onboarding_completed: true, tutorial_completed: true });
    } catch {
      // ignore
    }
    return false;
  }
  return true;
}

async function persistOnboardingPrefs(patch = {}) {
  const cur = getUiPrefs();
  const next = {
    ...cur,
    ...patch,
    module_states: {
      ...(cur.module_states || {}),
      ...(patch.module_states || {}),
    },
    onboarding_profile: {
      ...(cur.onboarding_profile || {}),
      ...(patch.onboarding_profile || {}),
    },
  };
  if (store.config) store.config.ui_prefs = next;
  applyUiPrefs(next);
  try {
    await callDispatch('settings.update', { ui_prefs: next });
  } catch {
    // ignore in offline/test fallback
  }
  return next;
}

// --------------------------------------------------------------------------
// Prueba rápida de ~1 segundo para recomendar nivel de animaciones
// --------------------------------------------------------------------------

function runQuickPerfProbe() {
  return new Promise((resolve) => {
    const isSoftwareSafe =
      store.displayPrefs?.gpu_mode === 'software_safe' ||
      Boolean(document.body?.classList?.contains('gpu-software-safe'));
    if (isSoftwareSafe) {
      resolve({
        recommended: 'subtle',
        fps: 30,
        reason: tr('Sutiles (Motor Gráfico Seguro activo)', 'Subtle (Safe Software GPU active)'),
      });
      return;
    }
    const times = [];
    const start = performance.now();
    let last = start;
    const step = (now) => {
      const dt = now - last;
      last = now;
      if (dt > 2 && dt < 180) times.push(dt);
      if (now - start < 920 && times.length < 56) {
        window.requestAnimationFrame(step);
      } else {
        const avg = times.length ? times.reduce((a, b) => a + b, 0) / times.length : 16.7;
        const fps = Math.round(1000 / Math.max(1, avg));
        if (fps >= 45) {
          resolve({
            recommended: 'live',
            fps,
            reason: tr(`Vivas (${fps} FPS estables en tu equipo)`, `Live (${fps} steady FPS on your machine)`),
          });
        } else if (fps >= 26) {
          resolve({
            recommended: 'subtle',
            fps,
            reason: tr(`Sutiles (${fps} FPS medidos)`, `Subtle (${fps} FPS measured)`),
          });
        } else {
          resolve({
            recommended: 'off',
            fps,
            reason: tr(`Desactivadas (${fps} FPS medidos)`, `Off (${fps} FPS measured)`),
          });
        }
      }
    };
    window.requestAnimationFrame(step);
  });
}

// --------------------------------------------------------------------------
// Aplicar efectos reales del perfil (Estudiante / Actividades / Datos de ejemplo)
// --------------------------------------------------------------------------

async function applyProfileSideEffects(draft) {
  const opName = String(draft.name || '').trim();
  if (opName) {
    try {
      await callDispatch('operator.update', { name: opName });
      if (store.commandState?.operator) store.commandState.operator.name = opName;
    } catch {
      // ignore
    }
  }

  // Moneda base
  if (draft.currency) {
    try {
      await callDispatch('settings.update', { regional: { currency: draft.currency } });
    } catch {
      // ignore
    }
  }

  // Si es estudiante -> crear proyecto/tarea "Estudio / Materias" y categoría "Universidad / Apuntes"
  if (draft.isStudent) {
    try {
      const existingTasks = (store.commandState?.tasks || []).filter((t) => t && !t.deleted_at);
      if (!existingTasks.some((t) => /estudio|materias/i.test(String(t.title || '')))) {
        await callDispatch('task.create', {
          title: tr('Organizar cursada · Estudio / Materias', 'Organize coursework · Study / Classes'),
          category: 'daily',
          difficulty: 'medium',
          attribute: 'intellect',
          notes: tr('Creado automáticamente desde tu perfil de estudiante en Onboarding.', 'Created automatically from your student onboarding profile.'),
        });
      }
      await callDispatch('category.save', {
        name: tr('Universidad / Apuntes', 'University / Notes'),
        kind: 'expense',
        color: '#8B5CF6',
      });
    } catch {
      // ignore
    }
  }

  // Actividades -> precargar categorías reales de ingresos/gastos acordes
  const activityCats = {
    work: { name: tr('Sueldo / Trabajo', 'Salary / Job'), kind: 'income', color: '#34D399' },
    freelance: { name: tr('Honorarios Freelance', 'Freelance Income'), kind: 'income', color: '#38BDF8' },
    entrepreneur: { name: tr('Ingresos Emprendimiento', 'Business Revenue'), kind: 'income', color: '#F5B544' },
    other: { name: tr('Proyectos Personales', 'Personal Projects'), kind: 'income', color: '#A78BFA' },
  };
  for (const act of draft.activities || []) {
    const spec = activityCats[act];
    if (!spec) continue;
    try {
      await callDispatch('category.save', spec);
    } catch {
      // ignore
    }
  }
}

function syncStoreFromDispatchRes(res) {
  if (!res || typeof res !== 'object') return;
  if (res.command_state && typeof res.command_state === 'object') {
    store.commandState = res.command_state;
  } else if (res.state && typeof res.state === 'object') {
    store.commandState = res.state;
  }
  if (res.economy && typeof res.economy === 'object') {
    store.economy = res.economy;
  }
}

async function seedSampleDataFromOnboarding() {
  const today = new Date();
  const isoOffset = (daysAgo) => {
    const d = new Date(today.getTime() - daysAgo * 86400000);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  try {
    syncStoreFromDispatchRes(
      await callDispatch('treasury.config', {
        opening_balance_cents: 25000000,
        monthly_savings_goal_cents: 40000000,
        savings_goals: [
          {
            id: `sample-goal-${Date.now()}`,
            title: tr('Fondo de Reserva (ejemplo)', 'Reserve Fund (sample)'),
            target_cents: 480000000,
            saved_cents: 120000000,
          },
        ],
      })
    );
    const samples = [
      { kind: 'income', amount_cents: 65000000, concept: tr('Ingreso principal (ejemplo)', 'Main income (sample)'), category: 'general', date: isoOffset(12) },
      { kind: 'expense', amount_cents: 18000000, concept: tr('Vivienda y servicios (ejemplo)', 'Housing & bills (sample)'), category: 'general', date: isoOffset(9) },
      { kind: 'expense', amount_cents: 7400000, concept: tr('Supermercado (ejemplo)', 'Groceries (sample)'), category: 'general', date: isoOffset(4) },
      { kind: 'expense', amount_cents: 3200000, concept: tr('Transporte y ocio (ejemplo)', 'Transit & leisure (sample)'), category: 'general', date: isoOffset(1) },
    ];
    for (const tx of samples) {
      syncStoreFromDispatchRes(await callDispatch('treasury.transaction.create', tx));
    }
    syncStoreFromDispatchRes(
      await callDispatch('task.create', {
        title: tr('Revisar presupuesto mensual (ejemplo)', 'Review monthly budget (sample)'),
        category: 'daily',
        difficulty: 'medium',
        attribute: 'finance',
        start_date: isoOffset(1),
        due_date: isoOffset(0),
        progress: 40,
      })
    );
    syncStoreFromDispatchRes(
      await callDispatch('task.create', {
        title: tr('Planificar objetivos de la semana (ejemplo)', 'Plan weekly goals (sample)'),
        category: 'daily',
        difficulty: 'high',
        attribute: 'strategy',
        start_date: isoOffset(0),
        due_date: isoOffset(-3),
        is_milestone: true,
        progress: 20,
      })
    );
  } catch {
    // ignore
  }
}

// --------------------------------------------------------------------------
// Banner descartable único si el usuario eligió "Ahora no" en el tutorial
// --------------------------------------------------------------------------

export function mountDismissibleTutorialHint(onStartTour) {
  if (document.querySelector('[data-onb-tutorial-hint="1"]')) return;
  const prefs = getUiPrefs();
  if (prefs.tutorial_completed || prefs.onboarding_profile?.tutorial_hint_dismissed) return;

  const pill = h(
    'aside',
    { class: 'onb-tutorial-hint', 'data-onb-tutorial-hint': '1', role: 'status' },
    lucideIcon('sparkles', 15),
    h('span', null, tr('¿Querés hacer el recorrido guiado de 3 min?', 'Want to take the 3-min guided tour?')),
    h(
      'button',
      {
        type: 'button',
        class: 'onb-hint-btn is-primary',
        onClick: () => {
          pill.remove();
          onStartTour?.();
        },
      },
      tr('Iniciar', 'Start')
    ),
    h(
      'button',
      {
        type: 'button',
        class: 'onb-hint-btn',
        'aria-label': tr('Descartar sugerencia', 'Dismiss hint'),
        onClick: async () => {
          pill.remove();
          await persistOnboardingPrefs({
            onboarding_profile: { ...(getUiPrefs().onboarding_profile || {}), tutorial_hint_dismissed: true },
          });
        },
      },
      lucideIcon('x', 14)
    )
  );
  document.body.appendChild(pill);
}

// --------------------------------------------------------------------------
// Asistente de Onboarding Completo (Paso 0 -> Pantallas 1..4)
// --------------------------------------------------------------------------

export function openOnboardingWizard({
  force = false,
  startStep = null,
  onComplete = null,
  onStartTour = null,
  onOpenCloudLogin = null,
  onRefreshShell = null,
} = {}) {
  const existing = document.querySelector('[data-onboarding-overlay="1"]');
  if (existing) existing.remove();

  const prefs = getUiPrefs();
  const savedProfile = prefs.onboarding_profile || {};
  let step = typeof startStep === 'number' ? Math.max(0, Math.min(STEP_COUNT - 1, startStep)) : force ? 0 : (prefs.onboarding_step || 0);

  const detectedCurrency = String(savedProfile.currency || store.commandState?.treasury?.currency || 'ARS').toUpperCase();
  const detectedLocale = String(savedProfile.locale || (getAppLanguage() === 'en' ? 'en-US' : 'es-AR'));

  const draft = {
    modules: {
      finance: prefs.module_states?.finance !== false,
      growth: prefs.module_states?.growth !== false,
      entertainment: prefs.module_states?.entertainment !== false,
      wiki: prefs.module_states?.wiki !== false,
      strata: prefs.module_states?.strata !== false,
    },
    layout: prefs.ui_layout === 'standard' ? 'standard' : 'bento',
    authMode: 'local',
    name: String(store.commandState?.operator?.name || savedProfile.name || '').trim(),
    avatarColor: savedProfile.avatarColor || '#8B5CF6',
    pin: '',
    pinRecovery: savedProfile.pinRecovery || '',
    isStudent: Boolean(savedProfile.isStudent),
    activities: Array.isArray(savedProfile.activities) ? [...savedProfile.activities] : [],
    currency: detectedCurrency,
    locale: detectedLocale,
    theme: String(store.config?.theme || 'theme-night'),
    motion: Motion.getLevel() || 'live',
    loadSamples: false,
    probeResult: null,
  };

  const overlay = h('div', {
    class: 'onb-backdrop',
    'data-onboarding-overlay': '1',
    role: 'dialog',
    'aria-modal': 'true',
    'aria-label': tr('Configuración inicial de Apex', 'Apex Initial Setup'),
  });

  const dialog = h('div', { class: 'onb-dialog', 'data-onboarding-dialog': '1' });
  overlay.appendChild(dialog);
  document.body.appendChild(overlay);

  const closeAndSaveProgress = async (completed = false) => {
    window.removeEventListener('keydown', onKeydown, true);
    overlay.remove();
    await persistOnboardingPrefs({
      onboarding_step: completed ? 0 : step,
      onboarding_completed: completed ? true : prefs.onboarding_completed,
      module_states: draft.modules,
      ui_layout: draft.layout,
      onboarding_profile: {
        name: draft.name,
        avatarColor: draft.avatarColor,
        pinConfigured: Boolean(draft.pin),
        pinRecovery: draft.pinRecovery,
        isStudent: draft.isStudent,
        activities: draft.activities,
        currency: draft.currency,
        locale: draft.locale,
      },
    });
    onRefreshShell?.();
  };

  const onKeydown = (ev) => {
    if (!overlay.isConnected) {
      window.removeEventListener('keydown', onKeydown, true);
      return;
    }
    if (ev.key === 'Escape') {
      ev.preventDefault();
      void closeAndSaveProgress(false);
    }
  };
  window.addEventListener('keydown', onKeydown, true);

  const activeModuleCount = () => Object.values(draft.modules).filter(Boolean).length;

  const isLightThemeNow = () =>
    draft.theme === 'theme-paper' ||
    draft.theme === 'theme-daylight' ||
    document.body.classList.contains('theme-paper');

  const saveStepProgress = async () => {
    await persistOnboardingPrefs({
      onboarding_step: step,
      module_states: draft.modules,
      ui_layout: draft.layout,
      onboarding_profile: {
        name: draft.name,
        avatarColor: draft.avatarColor,
        isStudent: draft.isStudent,
        activities: draft.activities,
        currency: draft.currency,
        locale: draft.locale,
      },
    });
  };

  const renderStep = () => {
    clear(dialog);

    // Cabecera común con puntos de progreso y botón cerrar (guarda avance)
    const dots = h(
      'div',
      { class: 'onb-dots', 'aria-hidden': 'true' },
      ...Array.from({ length: STEP_COUNT }, (_, idx) =>
        h('span', { class: `onb-dot${idx === step ? ' is-active' : idx < step ? ' is-done' : ''}` })
      )
    );

    const header = h(
      'div',
      { class: 'onb-head' },
      h('div', { class: 'onb-step-kicker vnext-num' }, `${tr('Paso', 'Step')} ${step + 1} ${tr('de', 'of')} ${STEP_COUNT}`),
      dots,
      h(
        'button',
        {
          type: 'button',
          class: 'onb-close-btn',
          title: tr('Guardar y salir (Esc)', 'Save & exit (Esc)'),
          'aria-label': tr('Cerrar onboarding', 'Close onboarding'),
          onClick: () => void closeAndSaveProgress(false),
        },
        lucideIcon('x', 16)
      )
    );

    const body = h('div', { class: 'onb-body', 'data-onb-step': String(step) });

    // ========================================================================
    // PASO 0 — SELECCIÓN DE MÓDULOS (4 fichas grandes + Strata discreta)
    // ========================================================================
    if (step === 0) {
      const allSelected = activeModuleCount() === 5;
      const mediaCodexSelected = draft.modules.entertainment && draft.modules.wiki;

      const toggleTile = (kind) => {
        if (kind === 'all') {
          const nextVal = !allSelected;
          draft.modules.finance = true;
          draft.modules.growth = nextVal;
          draft.modules.entertainment = nextVal;
          draft.modules.wiki = nextVal;
          draft.modules.strata = nextVal;
        } else if (kind === 'media_codex') {
          const nextVal = !mediaCodexSelected;
          draft.modules.entertainment = nextVal;
          draft.modules.wiki = nextVal;
        } else {
          draft.modules[kind] = !draft.modules[kind];
        }
        // Garantizar mínimo 1 módulo seleccionado
        if (activeModuleCount() === 0) draft.modules.finance = true;
        renderStep();
      };

      const tiles = [
        {
          id: 'finance',
          icon: 'wallet',
          title: tr('Finanzas', 'Finance'),
          desc: tr('Cuentas, gastos, ahorro, dólar y BI personal', 'Accounts, spend, savings, FX & personal BI'),
          selected: draft.modules.finance,
          accent: '#34D399',
        },
        {
          id: 'media_codex',
          icon: 'film',
          title: tr('Películas / Códice', 'Movies / Codex'),
          desc: tr('Entretenimiento (series, juegos, libros) + Wiki', 'Entertainment tracker + local Wiki / Codex'),
          selected: mediaCodexSelected,
          accent: '#38BDF8',
        },
        {
          id: 'growth',
          icon: 'target',
          title: tr('Desarrollo', 'Personal Growth'),
          desc: tr('Timeline, tareas, hábitos y metas', 'Timeline, tasks, habits & goals'),
          selected: draft.modules.growth,
          accent: '#A78BFA',
        },
        {
          id: 'all',
          icon: 'sparkles',
          title: tr('Todos', 'All modules'),
          desc: tr('Activar la suite completa de 5 mundos Apex', 'Enable the full 5-module Apex suite'),
          selected: allSelected,
          accent: '#F5B544',
        },
      ];

      body.append(
        h('h2', { class: 'onb-title' }, tr('¿Qué módulos querés activar ahora?', 'Which modules do you want to enable?')),
        h(
          'p',
          { class: 'onb-sub' },
          tr(
            'Podés instalar el resto cuando quieras. Los módulos inactivos aparecerán en gris con candado hasta que decidas activarlos.',
            'You can install the rest anytime. Inactive modules appear grayscale with a lock until you activate them.'
          )
        ),
        h(
          'div',
          { class: 'onb-module-grid' },
          ...tiles.map((tile) =>
            h(
              'button',
              {
                type: 'button',
                class: `onb-module-tile${tile.selected ? ' is-selected' : ''}`,
                style: { '--tile-accent': tile.accent },
                'data-onb-module-tile': tile.id,
                'aria-pressed': tile.selected ? 'true' : 'false',
                onClick: () => toggleTile(tile.id),
              },
              h('span', { class: 'onb-tile-ico' }, lucideIcon(tile.icon, 24)),
              h('strong', { class: 'onb-tile-title' }, tile.title),
              h('span', { class: 'onb-tile-desc' }, tile.desc),
              h('span', { class: 'onb-tile-check', 'aria-hidden': 'true' }, tile.selected ? lucideIcon('check', 14) : null)
            )
          )
        ),
        h(
          'div',
          { class: 'onb-module-footer-row' },
          h(
            'button',
            {
              type: 'button',
              class: `onb-strata-chip${draft.modules.strata ? ' is-selected' : ''}`,
              'data-onb-module-tile': 'strata',
              'aria-pressed': draft.modules.strata ? 'true' : 'false',
              onClick: () => toggleTile('strata'),
            },
            lucideIcon('pen-line', 14),
            h('span', null, tr('Incluir Strata Studio (escritura por capas)', 'Include Strata Studio (layered writing)')),
            draft.modules.strata ? lucideIcon('check', 13) : null
          ),
          h(
            'span',
            { class: 'onb-counter-pill vnext-num', 'data-onb-active-count': String(activeModuleCount()) },
            `${activeModuleCount()} ${tr('de 5 activos', 'of 5 active')}`
          )
        ),
        h(
          'div',
          { style: { display: 'flex', justifyContent: 'center', marginTop: '10px' } },
          h(
            'button',
            {
              type: 'button',
              class: 'vnext-pill-btn',
              'data-onb-restore-vault': '1',
              onClick: () =>
                openRestoreApexVaultModal({
                  onRestored: () => {
                    overlay.remove();
                    if (typeof onComplete === 'function') onComplete();
                  },
                }),
            },
            tr('¿Ya tenés una copia? Restaurar desde .apexvault', 'Already have a backup? Restore from .apexvault')
          )
        )
      );
    }

    // ========================================================================
    // PANTALLA 1 — TIPO DE ESTRUCTURA (Bento Superior y Sidebar Clásica)
    // ========================================================================
    if (step === 1) {
      const themeSuffix = isLightThemeNow() ? 'paper' : 'night';
      const layouts = [
        {
          id: 'bento',
          title: tr('Bento Superior', 'Top Bento'),
          img: `assets/previews/bento-${themeSuffix}.jpg`,
          forWho: tr('Barra flotante 3D arriba dentro de cada módulo, máximo espacio horizontal.', 'Floating 3D pill bar inside modules, maximum horizontal width.'),
        },
        {
          id: 'standard',
          title: tr('Sidebar Clásica', 'Classic Sidebar'),
          img: `assets/previews/standard-${themeSuffix}.jpg`,
          forWho: tr('Menú lateral fijo tradicional dentro de cada módulo, sin barras duplicadas.', 'Traditional fixed left sidebar inside modules, zero duplicate bars.'),
        },
      ];

      body.append(
        h('h2', { class: 'onb-title' }, tr('¿Cómo preferís navegar dentro de cada módulo?', 'How do you prefer navigating inside modules?')),
        h(
          'p',
          { class: 'onb-sub' },
          tr(
            'Tu inicio es el Hub Bento interactivo. Esta opción define si navegás con píldoras en la cabecera superior o con la barra lateral compacta.',
            'Your home is the interactive Bento Hub. This choice sets whether you navigate with top header pills or the compact left sidebar.'
          )
        ),
        h(
          'div',
          { class: 'onb-layout-grid' },
          ...layouts.map((lt) =>
            h(
              'button',
              {
                type: 'button',
                class: `onb-layout-card${draft.layout === lt.id ? ' is-selected' : ''}`,
                'data-onb-layout': lt.id,
                'aria-pressed': draft.layout === lt.id ? 'true' : 'false',
                onClick: async () => {
                  draft.layout = lt.id;
                  await setUiLayout(lt.id, { persist: true });
                  onRefreshShell?.();
                  renderStep();
                },
              },
              h(
                'div',
                { class: 'onb-layout-thumb-wrap' },
                h('img', {
                  src: lt.img,
                  alt: lt.title,
                  class: 'onb-layout-thumb',
                })
              ),
              h(
                'div',
                { class: 'onb-layout-meta' },
                h('strong', null, lt.title),
                h('span', null, lt.forWho)
              )
            )
          )
        ),
        h('div', { class: 'onb-notice-line' }, tr('Se puede cambiar después en Ajustes → Interfaz.', 'Can be changed anytime in Settings → Interface.'))
      );
    }

    // ========================================================================
    // PANTALLA 2 — DEFINÍ TU PERFIL (Login o Perfil local + Estudiante + Actividad + Moneda)
    // ========================================================================
    if (step === 2) {
      const nameInput = h('input', {
        type: 'text',
        class: 'onb-input',
        value: draft.name,
        placeholder: tr('Tu nombre o apodo (ej. Alex)', 'Your name or nickname (e.g. Alex)'),
        'data-onb-name': '1',
        onInput: (ev) => {
          draft.name = ev.target.value;
        },
      });

      const pinInput = h('input', {
        type: 'password',
        class: 'onb-input',
        value: draft.pin,
        maxLength: 8,
        placeholder: tr('PIN opcional (4–8 dígitos)', 'Optional PIN (4–8 digits)'),
        onInput: (ev) => {
          draft.pin = ev.target.value;
        },
      });

      const recoveryInput = h('input', {
        type: 'text',
        class: 'onb-input',
        value: draft.pinRecovery,
        placeholder: tr('Pista de recuperación opcional', 'Optional recovery hint'),
        onInput: (ev) => {
          draft.pinRecovery = ev.target.value;
        },
      });

      const currencySelect = h(
        'select',
        {
          class: 'onb-input',
          'data-onb-currency': '1',
          onChange: (ev) => {
            draft.currency = ev.target.value;
          },
        },
        ...['ARS', 'USD', 'EUR', 'MXN', 'CLP', 'COP'].map((code) =>
          h('option', { value: code, selected: draft.currency === code }, code)
        )
      );

      const activityOptions = [
        { id: 'work', label: tr('Trabajo', 'Job') },
        { id: 'freelance', label: 'Freelance' },
        { id: 'entrepreneur', label: tr('Emprendimiento', 'Business') },
        { id: 'other', label: tr('Otra', 'Other') },
      ];

      const avatarColors = ['#8B5CF6', '#34D399', '#38BDF8', '#F5B544', '#FB7185'];

      body.append(
        h('h2', { class: 'onb-title' }, tr('Definí tu perfil', 'Set up your profile')),
        h(
          'div',
          { class: 'onb-auth-switch' },
          h(
            'button',
            {
              type: 'button',
              class: `onb-seg-btn${draft.authMode === 'local' ? ' is-active' : ''}`,
              onClick: () => {
                draft.authMode = 'local';
                renderStep();
              },
            },
            tr('Perfil local (100% offline)', 'Local profile (100% offline)')
          ),
          h(
            'button',
            {
              type: 'button',
              class: `onb-seg-btn${draft.authMode === 'cloud' ? ' is-active' : ''}`,
              onClick: () => {
                if (typeof onOpenCloudLogin === 'function') {
                  onOpenCloudLogin();
                } else {
                  draft.authMode = 'cloud';
                  renderStep();
                }
              },
            },
            tr('Iniciar sesión con cuenta Apex', 'Sign in with Apex account')
          )
        ),
        h(
          'div',
          { class: 'onb-form-grid' },
          h('label', { class: 'onb-field' }, h('span', null, tr('Nombre', 'Name')), nameInput),
          h('label', { class: 'onb-field' }, h('span', null, tr('Moneda principal', 'Primary currency')), currencySelect)
        ),
        h(
          'div',
          { class: 'onb-avatar-row' },
          h('span', { class: 'onb-field-lbl' }, tr('Color de avatar:', 'Avatar color:')),
          ...avatarColors.map((clr) =>
            h('button', {
              type: 'button',
              class: `onb-swatch${draft.avatarColor === clr ? ' is-selected' : ''}`,
              style: { background: clr },
              'aria-label': clr,
              onClick: () => {
                draft.avatarColor = clr;
                renderStep();
              },
            })
          )
        ),
        h(
          'div',
          { class: 'onb-question-card' },
          h(
            'div',
            { class: 'onb-q-row' },
            h('strong', null, tr('¿Sos estudiante?', 'Are you a student?')),
            h(
              'div',
              { class: 'onb-yesno' },
              h(
                'button',
                {
                  type: 'button',
                  class: `onb-chip${draft.isStudent ? ' is-active' : ''}`,
                  'data-onb-student': 'yes',
                  onClick: () => {
                    draft.isStudent = true;
                    renderStep();
                  },
                },
                tr('Sí', 'Yes')
              ),
              h(
                'button',
                {
                  type: 'button',
                  class: `onb-chip${!draft.isStudent ? ' is-active' : ''}`,
                  'data-onb-student': 'no',
                  onClick: () => {
                    draft.isStudent = false;
                    renderStep();
                  },
                },
                'No'
              )
            )
          ),
          h(
            'div',
            { class: 'onb-effect-note' },
            tr(
              'Esto activa: proyecto «Estudio / Materias» en Desarrollo y categoría «Universidad / Apuntes» en Finanzas.',
              'This enables: "Study / Classes" project in Growth and "University / Notes" category in Finance.'
            )
          )
        ),
        h(
          'div',
          { class: 'onb-question-card' },
          h('strong', null, tr('¿Tenés otra actividad?', 'Do you have another activity?')),
          h(
            'div',
            { class: 'onb-chips-wrap' },
            ...activityOptions.map((act) => {
              const active = draft.activities.includes(act.id);
              return h(
                'button',
                {
                  type: 'button',
                  class: `onb-chip${active ? ' is-active' : ''}`,
                  'data-onb-activity': act.id,
                  onClick: () => {
                    if (active) draft.activities = draft.activities.filter((x) => x !== act.id);
                    else draft.activities = [...draft.activities, act.id];
                    renderStep();
                  },
                },
                act.label
              );
            })
          ),
          h(
            'div',
            { class: 'onb-effect-note' },
            tr(
              'Esto activa: categorías iniciales de ingresos/gastos y accesos rápidos acordes a tu actividad.',
              'This enables: starter income/expense categories and widgets tailored to your activity.'
            )
          )
        ),
        h(
          'details',
          { class: 'onb-optional-pin' },
          h('summary', null, tr('Seguridad opcional: configurar PIN local y recuperación', 'Optional security: local PIN & recovery')),
          h('div', { class: 'onb-form-grid', style: { marginTop: '8px' } }, pinInput, recoveryInput)
        )
      );
    }

    // ========================================================================
    // PANTALLA 3 — TEMA Y ANIMACIONES (siempre antes del tutorial + prueba de ~1s)
    // ========================================================================
    if (step === 3) {
      const themes = [
        { id: 'theme-night', label: 'Night', swatch: '#0B0C10', accent: '#8B5CF6' },
        { id: 'theme-paper', label: 'Paper', swatch: '#EAE8E0', accent: '#2F6F5E' },
        { id: 'theme-obsidian', label: 'Obsidian', swatch: '#07080D', accent: '#38BDF8' },
        { id: 'theme-noir-violet', label: 'Noir Violet', swatch: '#0F0B1A', accent: '#A855F7' },
        { id: 'theme-daylight', label: 'Daylight', swatch: '#F5F7FB', accent: '#2563EB' },
      ];

      const motions = [
        { id: 'live', label: tr('Vivas', 'Live'), animPref: 'full', desc: tr('Órbitas 3D fluidas, gráficos animados y transiciones completas.', 'Fluid 3D orbits, animated charts & full transitions.') },
        { id: 'subtle', label: tr('Sutiles', 'Subtle'), animPref: 'reduced', desc: tr('Transiciones breves sin bucles continuos en segundo plano.', 'Brief transitions with zero continuous background loops.') },
        { id: 'off', label: tr('Desactivadas', 'Off'), animPref: 'off', desc: tr('Respuesta instantánea sin animaciones (máximo ahorro).', 'Instant response with zero animations (maximum battery).') },
      ];

      const probeBox = h(
        'div',
        { class: 'onb-probe-box', 'data-onb-probe': '1' },
        lucideIcon('activity', 15),
        h(
          'span',
          null,
          draft.probeResult
            ? `${tr('Recomendado para tu equipo:', 'Recommended for your machine:')} ${draft.probeResult.reason}`
            : tr('Midiendo rendimiento gráfico de tu equipo (~1s)...', 'Measuring graphics performance (~1s)...')
        )
      );

      if (!draft.probeResult) {
        void runQuickPerfProbe().then((res) => {
          draft.probeResult = res;
          if (probeBox.isConnected) {
            clear(probeBox);
            probeBox.append(
              lucideIcon('check-circle-2', 15),
              h('span', null, `${tr('Recomendado para tu equipo:', 'Recommended for your machine:')} ${res.reason}`)
            );
          }
        });
      }

      body.append(
        h('h2', { class: 'onb-title' }, tr('Elegí tu tema y animaciones', 'Choose your theme & motion')),
        h(
          'p',
          { class: 'onb-sub' },
          tr('Los cambios se aplican en vivo detrás de este cuadro para que los pruebes antes del recorrido.', 'Changes apply live behind this dialog so you can preview them before the tour.')
        ),
        h(
          'div',
          { class: 'onb-theme-row' },
          ...themes.map((th) =>
            h(
              'button',
              {
                type: 'button',
                class: `onb-theme-chip${draft.theme === th.id ? ' is-selected' : ''}`,
                'data-onb-theme': th.id,
                onClick: async () => {
                  draft.theme = th.id;
                  applyTheme(th.id);
                  try {
                    await callDispatch('settings.update', { theme: th.id });
                  } catch {
                    // ignore
                  }
                  renderStep();
                },
              },
              h('span', { class: 'onb-theme-swatch', style: { background: th.swatch, borderColor: th.accent } }),
              h('span', null, th.label)
            )
          )
        ),
        h(
          'div',
          { class: 'onb-motion-grid' },
          ...motions.map((m) =>
            h(
              'button',
              {
                type: 'button',
                class: `onb-motion-card${draft.motion === m.id ? ' is-selected' : ''}`,
                'data-onb-motion': m.id,
                onClick: async () => {
                  draft.motion = m.id;
                  applyAnimations(m.animPref);
                  try {
                    await callDispatch('settings.update', { animations: m.animPref });
                  } catch {
                    // ignore
                  }
                  renderStep();
                },
              },
              h('div', { class: `onb-motion-sample is-${m.id}` }, h('span', { class: 'onb-sample-dot' })),
              h('strong', null, m.label),
              h('span', { class: 'onb-motion-desc' }, m.desc)
            )
          )
        ),
        probeBox
      );
    }

    // ========================================================================
    // PANTALLA 4 — ¿DESEA REALIZAR EL TUTORIAL? (✓ Sí ~3 min / ✗ Ahora no + Datos de ejemplo)
    // ========================================================================
    if (step === 4) {
      const sampleToggle = h(
        'label',
        { class: 'onb-sample-check' },
        h('input', {
          type: 'checkbox',
          checked: draft.loadSamples,
          'data-onb-load-samples': '1',
          onChange: (ev) => {
            draft.loadSamples = Boolean(ev.target.checked);
          },
        }),
        h('span', null, tr('Cargar datos de ejemplo (movimientos y tareas de prueba)', 'Load sample data (starter movements & tasks)'))
      );

      const finishOnboarding = async (wantsTour) => {
        await applyProfileSideEffects(draft);
        if (draft.loadSamples) {
          await seedSampleDataFromOnboarding();
        }
        await persistOnboardingPrefs({
          onboarding_completed: true,
          onboarding_step: 0,
          tutorial_completed: !wantsTour,
          module_states: draft.modules,
          ui_layout: draft.layout,
        });
        window.removeEventListener('keydown', onKeydown, true);
        overlay.remove();
        onRefreshShell?.();
        onComplete?.({ wantsTour, draft });
        if (wantsTour) {
          window.setTimeout(() => onStartTour?.(), 260);
        } else {
          window.setTimeout(() => mountDismissibleTutorialHint(onStartTour), 400);
        }
      };

      body.append(
        h('h2', { class: 'onb-title' }, tr('¿Deseás realizar el tutorial interactivo?', 'Would you like to take the interactive tour?')),
        h(
          'p',
          { class: 'onb-sub' },
          tr(
            'Te mostramos en ~3 minutos tu Hub, la búsqueda rápida Ctrl+K, Ajustes y un mini-recorrido la primera vez que entres a cada módulo activo.',
            'In ~3 minutes we walk you through your Hub, Ctrl+K search, Settings, and a short mini-tour the first time you open each active module.'
          )
        ),
        h(
          'div',
          { class: 'onb-final-choices' },
          h(
            'button',
            {
              type: 'button',
              class: 'onb-final-btn is-yes',
              'data-onb-choice': 'yes',
              onClick: () => void finishOnboarding(true),
            },
            lucideIcon('check', 20),
            h('strong', null, tr('✓ Sí (~3 min)', '✓ Yes (~3 min)')),
            h('span', null, tr('Recorrido guiado punto por punto', 'Point-by-point interactive tour'))
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'onb-final-btn is-no',
              'data-onb-choice': 'no',
              onClick: () => void finishOnboarding(false),
            },
            lucideIcon('x', 20),
            h('strong', null, tr('✗ Ahora no', '✗ Not now')),
            h('span', null, tr('Ir directo al Hub (puedes verlo después)', 'Go straight to Hub (available anytime)'))
          )
        ),
        sampleToggle
      );
    }

    // Pie con Atrás / Siguiente (para pasos 0..3)
    const footer =
      step < 4
        ? h(
            'div',
            { class: 'onb-foot' },
            step > 0
              ? h(
                  'button',
                  {
                    type: 'button',
                    class: 'onb-btn-ghost',
                    'data-onb-prev': '1',
                    onClick: async () => {
                      step -= 1;
                      await saveStepProgress();
                      renderStep();
                    },
                  },
                  lucideIcon('chevron-left', 15),
                  h('span', null, tr('Atrás', 'Back'))
                )
              : h('span', null),
            h(
              'button',
              {
                type: 'button',
                class: 'onb-btn-primary',
                'data-onb-next': '1',
                onClick: async () => {
                  if (step === 2) await applyProfileSideEffects(draft);
                  step += 1;
                  await saveStepProgress();
                  renderStep();
                },
              },
              h('span', null, tr('Siguiente', 'Next')),
              lucideIcon('chevron-right', 15)
            )
          )
        : h(
            'div',
            { class: 'onb-foot' },
            h(
              'button',
              {
                type: 'button',
                class: 'onb-btn-ghost',
                'data-onb-prev': '1',
                onClick: async () => {
                  step -= 1;
                  await saveStepProgress();
                  renderStep();
                },
              },
              lucideIcon('chevron-left', 15),
              h('span', null, tr('Atrás', 'Back'))
            ),
            h('span', null)
          );

    dialog.append(header, body, footer);
  };

  renderStep();
}
