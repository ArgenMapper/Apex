/**
 * AEGIS — Paneles extendidos de Preferencias de Strata Studio.
 * Mantiene simetría visual con settings.js y sincroniza en vivo con embedded Strata.
 */

export const STRATA_PREF_DEFAULTS = Object.freeze({
  uiMode: 'atelier',
  paperMode: 'theme',
  liveSpell: true,
  paperFont: 'Georgia',
  lineHeight: '1.8',
  language: 'es',
  defaultPaper: 'a4',
  defaultMargin: 'normal',
  autoPagination: true,
  defaultViewMode: 'pages',
  fontSize: 17,
  defaultZoom: 100,
  showHomeOnStartup: false,
  sanitizePaste: true,
  emDash: true,
  sceneDivider: true,
  autosaveEnabled: true,
  streakGoalWords: 250,
});

function clampInt(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

/**
 * Normaliza los 18 campos de preferencias de Strata respetando el esquema de config.
 */
export function normalizeStrataPrefs(raw = {}, fallbackLang = 'es') {
  const src = raw && typeof raw === 'object' ? raw : {};
  const zoomChoices = [80, 90, 100, 110, 125];
  const rawZoom = Number(src.defaultZoom);
  return {
    uiMode: ['atelier', 'bento', 'ribbon'].includes(src.uiMode) ? src.uiMode : STRATA_PREF_DEFAULTS.uiMode,
    paperMode: ['theme', 'light'].includes(src.paperMode) ? src.paperMode : STRATA_PREF_DEFAULTS.paperMode,
    liveSpell: typeof src.liveSpell === 'boolean' ? src.liveSpell : STRATA_PREF_DEFAULTS.liveSpell,
    paperFont: typeof src.paperFont === 'string' && src.paperFont.trim() ? src.paperFont.trim() : STRATA_PREF_DEFAULTS.paperFont,
    lineHeight: typeof src.lineHeight === 'string' && src.lineHeight.trim() ? src.lineHeight.trim() : STRATA_PREF_DEFAULTS.lineHeight,
    language: ['es', 'en'].includes(src.language) ? src.language : (fallbackLang === 'en' ? 'en' : 'es'),
    defaultPaper: ['a4', 'letter', 'oficio', 'book'].includes(src.defaultPaper) ? src.defaultPaper : STRATA_PREF_DEFAULTS.defaultPaper,
    defaultMargin: ['narrow', 'normal', 'apa', 'wide'].includes(src.defaultMargin) ? src.defaultMargin : STRATA_PREF_DEFAULTS.defaultMargin,
    autoPagination: typeof src.autoPagination === 'boolean' ? src.autoPagination : STRATA_PREF_DEFAULTS.autoPagination,
    defaultViewMode: ['pages', 'continuous'].includes(src.defaultViewMode) ? src.defaultViewMode : STRATA_PREF_DEFAULTS.defaultViewMode,
    fontSize: clampInt(src.fontSize, 12, 24, STRATA_PREF_DEFAULTS.fontSize),
    defaultZoom: zoomChoices.includes(rawZoom) ? rawZoom : STRATA_PREF_DEFAULTS.defaultZoom,
    showHomeOnStartup: typeof src.showHomeOnStartup === 'boolean' ? src.showHomeOnStartup : STRATA_PREF_DEFAULTS.showHomeOnStartup,
    sanitizePaste: typeof src.sanitizePaste === 'boolean' ? src.sanitizePaste : STRATA_PREF_DEFAULTS.sanitizePaste,
    emDash: typeof src.emDash === 'boolean' ? src.emDash : STRATA_PREF_DEFAULTS.emDash,
    sceneDivider: typeof src.sceneDivider === 'boolean' ? src.sceneDivider : STRATA_PREF_DEFAULTS.sceneDivider,
    autosaveEnabled: typeof src.autosaveEnabled === 'boolean' ? src.autosaveEnabled : STRATA_PREF_DEFAULTS.autosaveEnabled,
    streakGoalWords: clampInt(src.streakGoalWords, 50, 5000, STRATA_PREF_DEFAULTS.streakGoalWords),
  };
}

function buildToggleCard(ctx, { active, icon, title, desc, activeLabel, inactiveLabel, onToggle }) {
  const { h, iconSvg, t } = ctx;
  return h(
    'button',
    {
      type: 'button',
      class: `settings-mode-card${active ? ' active' : ''}`,
      'aria-pressed': active ? 'true' : 'false',
      onClick: onToggle,
    },
    h(
      'div',
      { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' } },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '7px' } },
        iconSvg(icon, 15),
        h('strong', { style: { fontSize: '12.5px', color: 'var(--text-primary)' } }, title)
      ),
      h(
        'span',
        { class: active ? 'tag tag-emerald' : 'tag', style: { fontSize: '10px' } },
        active ? (activeLabel || t('Activo', 'Active')) : (inactiveLabel || t('Inactivo', 'Off'))
      )
    ),
    h(
      'span',
      { style: { fontSize: '11.5px', color: 'var(--text-secondary)', textAlign: 'left', lineHeight: '1.35' } },
      desc
    )
  );
}

/**
 * Construye los paneles extendidos de configuración de Strata Studio.
 */
export function buildExtendedStrataPanels({
  h,
  t,
  iconSvg,
  helpBtn,
  strataPrefs,
  updateStrataPrefs,
  openStrata,
  showToast,
}) {
  const ctx = { h, iconSvg, t };
  const paperSizes = [
    { id: 'a4', label: 'A4 (21 × 29.7 cm)' },
    { id: 'letter', label: t('Carta (21.6 × 27.9 cm)', 'Letter (8.5 × 11 in)') },
    { id: 'oficio', label: t('Oficio (21.6 × 33 cm)', 'Legal (21.6 × 33 cm)') },
    { id: 'book', label: t('Libro 6×9" (15.2 × 22.9 cm)', 'Trade 6×9" (15.2 × 22.9 cm)') },
  ];
  const marginPresets = [
    { id: 'narrow', label: t('Estrecho (1.2 cm)', 'Narrow (1.2 cm)') },
    { id: 'normal', label: t('Normal (2.0 cm)', 'Normal (2.0 cm)') },
    { id: 'apa', label: 'APA (2.54 cm)' },
    { id: 'wide', label: t('Amplio (3.2 cm)', 'Wide (3.2 cm)') },
  ];
  const viewModes = [
    { id: 'pages', label: t('Hojas reales', 'Real sheets') },
    { id: 'continuous', label: t('Rollo continuo', 'Continuous scroll') },
  ];
  const zoomOptions = [80, 90, 100, 110, 125];
  const goalPresets = [150, 250, 500, 1000, 1500];

  const pagePaginationPanel = h(
    'section',
    { class: 'settings-panel', id: 'settings-strata-page-panel' },
    h(
      'div',
      { class: 'rsb-sec-head', style: { flexWrap: 'wrap' } },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
        iconSvg('file-text', 16),
        h('h2', { class: 'rsb-sec-title', style: { margin: '0' } }, t('Hoja, Papel y Paginación Automática', 'Sheet, Paper & Auto Pagination')),
        helpBtn(
          t('Paginación real y compatibilidad Word', 'Real pagination and Word compatibility'),
          t(
            'Define el tamaño físico de tus páginas y activa los saltos automáticos para que cada hoja respete márgenes y medidas reales al exportar a Word (.docx) o PDF.',
            'Set physical sheet dimensions and enable automatic page breaks so every sheet matches real margins and size when exporting to Word (.docx) or PDF.'
          ),
          [
            t('Cada bloque u oración que excede el alto real pasa automáticamente a la hoja siguiente.', 'Blocks or lines exceeding real page height flow automatically to the next sheet.'),
            t('Ctrl + Enter inserta un salto manual que el paginador siempre respeta.', 'Ctrl + Enter inserts a manual page break that auto-pagination always preserves.'),
          ]
        )
      ),
      h('span', { class: 'tag' }, 'DOCX / PDF')
    ),
    h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
      h(
        'div',
        { class: 'inspector-field' },
        h('span', { class: 'inspector-label' }, t('Tamaño de papel por defecto', 'Default paper size')),
        h(
          'div',
          { class: 'seg-group', style: { display: 'flex', flexWrap: 'wrap', gap: '6px' } },
          ...paperSizes.map((p) =>
            h(
              'button',
              {
                type: 'button',
                class: `seg-btn${strataPrefs.defaultPaper === p.id ? ' active' : ''}`,
                onClick: () =>
                  strataPrefs.defaultPaper !== p.id &&
                  updateStrataPrefs({ defaultPaper: p.id }, `${t('Papel por defecto', 'Default paper')}: ${p.label}`),
              },
              p.label
            )
          )
        )
      ),
      h(
        'div',
        { class: 'inspector-field' },
        h('span', { class: 'inspector-label' }, t('Márgenes de hoja', 'Page margins')),
        h(
          'div',
          { class: 'seg-group', style: { display: 'flex', flexWrap: 'wrap', gap: '6px' } },
          ...marginPresets.map((m) =>
            h(
              'button',
              {
                type: 'button',
                class: `seg-btn${strataPrefs.defaultMargin === m.id ? ' active' : ''}`,
                onClick: () =>
                  strataPrefs.defaultMargin !== m.id &&
                  updateStrataPrefs({ defaultMargin: m.id }, `${t('Márgenes Strata', 'Strata margins')}: ${m.label}`),
              },
              m.label
            )
          )
        )
      ),
      h(
        'div',
        { class: 'inspector-field' },
        h('span', { class: 'inspector-label' }, t('Modo de vista del manuscrito', 'Manuscript view mode')),
        h(
          'div',
          { class: 'seg-group', style: { display: 'flex', flexWrap: 'wrap', gap: '6px' } },
          ...viewModes.map((vm) =>
            h(
              'button',
              {
                type: 'button',
                class: `seg-btn${strataPrefs.defaultViewMode === vm.id ? ' active' : ''}`,
                onClick: () =>
                  strataPrefs.defaultViewMode !== vm.id &&
                  updateStrataPrefs({ defaultViewMode: vm.id }, `${t('Vista Strata', 'Strata view')}: ${vm.label}`),
              },
              vm.label
            )
          )
        )
      ),
      h(
        'div',
        { class: 'settings-mode-grid' },
        buildToggleCard(ctx, {
          active: strataPrefs.autoPagination,
          icon: 'layers',
          title: t('Salto de página automático', 'Automatic pagination'),
          desc: t(
            'Divide y refluye hojas reales automáticamente al escribir o borrar, igual que Word.',
            'Automatically splits and reflows real sheets while typing or deleting, just like Word.'
          ),
          onToggle: () =>
            updateStrataPrefs(
              { autoPagination: !strataPrefs.autoPagination },
              strataPrefs.autoPagination
                ? t('Paginación automática desactivada', 'Auto pagination disabled')
                : t('Paginación automática activada', 'Auto pagination enabled')
            ),
        }),
        buildToggleCard(ctx, {
          active: strataPrefs.showHomeOnStartup,
          icon: 'home',
          title: t('Mostrar inicio al entrar', 'Show home on entry'),
          desc: t(
            'Abre el panel de proyectos recientes antes de entrar al editor de hojas.',
            'Shows the recent projects dashboard before entering the sheet editor.'
          ),
          onToggle: () =>
            updateStrataPrefs(
              { showHomeOnStartup: !strataPrefs.showHomeOnStartup },
              strataPrefs.showHomeOnStartup
                ? t('Apertura directa al editor activada', 'Direct editor startup enabled')
                : t('Pantalla de inicio al abrir activada', 'Startup home screen enabled')
            ),
        })
      )
    )
  );

  const fontAndZoomPanel = h(
    'section',
    { class: 'settings-panel', id: 'settings-strata-scale-panel' },
    h(
      'div',
      { class: 'rsb-sec-head', style: { flexWrap: 'wrap' } },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
        iconSvg('sliders', 16),
        h('h2', { class: 'rsb-sec-title', style: { margin: '0' } }, t('Escala Tipográfica y Zoom Inicial', 'Base Font Size & Default Zoom'))
      ),
      h('span', { class: 'tag' }, `${strataPrefs.fontSize}px · ${strataPrefs.defaultZoom}%`)
    ),
    h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
      h(
        'div',
        { class: 'inspector-field' },
        h('span', { class: 'inspector-label' }, t('Tamaño de letra del cuerpo (12 – 24 px)', 'Body font size (12 – 24 px)')),
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' } },
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost btn-sm',
              disabled: strataPrefs.fontSize <= 12,
              onClick: () =>
                strataPrefs.fontSize > 12 &&
                updateStrataPrefs({ fontSize: strataPrefs.fontSize - 1 }, `${t('Tamaño base', 'Base size')}: ${strataPrefs.fontSize - 1}px`),
            },
            '−'
          ),
          h(
            'strong',
            { style: { minWidth: '48px', textAlign: 'center', fontSize: '13px', color: 'var(--text-primary)' } },
            `${strataPrefs.fontSize} px`
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost btn-sm',
              disabled: strataPrefs.fontSize >= 24,
              onClick: () =>
                strataPrefs.fontSize < 24 &&
                updateStrataPrefs({ fontSize: strataPrefs.fontSize + 1 }, `${t('Tamaño base', 'Base size')}: ${strataPrefs.fontSize + 1}px`),
            },
            '+'
          ),
          ...[14, 16, 17, 18, 20].map((sz) =>
            h(
              'button',
              {
                type: 'button',
                class: `seg-btn${strataPrefs.fontSize === sz ? ' active' : ''}`,
                onClick: () =>
                  strataPrefs.fontSize !== sz &&
                  updateStrataPrefs({ fontSize: sz }, `${t('Tamaño base Strata', 'Strata base size')}: ${sz}px`),
              },
              `${sz}px`
            )
          )
        )
      ),
      h(
        'div',
        { class: 'inspector-field' },
        h('span', { class: 'inspector-label' }, t('Zoom predeterminado del lienzo', 'Default canvas zoom')),
        h(
          'div',
          { class: 'seg-group', style: { display: 'flex', flexWrap: 'wrap', gap: '6px' } },
          ...zoomOptions.map((z) =>
            h(
              'button',
              {
                type: 'button',
                class: `seg-btn${strataPrefs.defaultZoom === z ? ' active' : ''}`,
                onClick: () =>
                  strataPrefs.defaultZoom !== z &&
                  updateStrataPrefs({ defaultZoom: z }, `${t('Zoom inicial Strata', 'Default Strata zoom')}: ${z}%`),
              },
              `${z}%`
            )
          )
        )
      )
    )
  );

  const streakGoalInput = h('input', {
    type: 'number',
    min: '50',
    max: '5000',
    step: '25',
    class: 'input input-sm',
    style: { width: '110px' },
    value: String(strataPrefs.streakGoalWords),
  });
  const applyCustomGoal = () => {
    const clamped = clampInt(streakGoalInput.value, 50, 5000, strataPrefs.streakGoalWords);
    streakGoalInput.value = String(clamped);
    if (clamped !== strataPrefs.streakGoalWords) {
      updateStrataPrefs({ streakGoalWords: clamped }, `${t('Meta diaria de racha', 'Daily streak goal')}: ${clamped} ${t('palabras', 'words')}`);
    }
  };
  streakGoalInput.addEventListener('change', applyCustomGoal);

  const assistanceAndStreakPanel = h(
    'section',
    { class: 'settings-panel', id: 'settings-strata-assist-panel' },
    h(
      'div',
      { class: 'rsb-sec-head', style: { flexWrap: 'wrap' } },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
        iconSvg('sparkles', 16),
        h('h2', { class: 'rsb-sec-title', style: { margin: '0' } }, t('Asistencia de Escritura, Racha y Guardado', 'Writing Assistance, Streak & Saving'))
      ),
      h('span', { class: 'tag tag-emerald' }, `${strataPrefs.streakGoalWords} ${t('pal./día', 'w/day')}`)
    ),
    h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
      h(
        'div',
        { class: 'settings-mode-grid' },
        buildToggleCard(ctx, {
          active: strataPrefs.sanitizePaste,
          icon: 'clipboard',
          title: t('Pegado limpio inteligente', 'Smart clean paste'),
          desc: t('Elimina estilos sucios de Word o web al pegar manteniendo negritas y cursivas.', 'Strips messy Word or web styling on paste while keeping bold and italic.'),
          onToggle: () =>
            updateStrataPrefs(
              { sanitizePaste: !strataPrefs.sanitizePaste },
              strataPrefs.sanitizePaste ? t('Pegado limpio desactivado', 'Clean paste disabled') : t('Pegado limpio activado', 'Clean paste enabled')
            ),
        }),
        buildToggleCard(ctx, {
          active: strataPrefs.emDash,
          icon: 'edit-3',
          title: t('Raya tipográfica (-- → —)', 'Em-dash conversion (-- → —)'),
          desc: t('Convierte guiones dobles en raya editorial para diálogos literarios.', 'Converts double hyphens into editorial em-dashes for dialogue.'),
          onToggle: () =>
            updateStrataPrefs(
              { emDash: !strataPrefs.emDash },
              strataPrefs.emDash ? t('Raya automática desactivada', 'Em-dash disabled') : t('Raya automática activada', 'Em-dash enabled')
            ),
        }),
        buildToggleCard(ctx, {
          active: strataPrefs.sceneDivider,
          icon: 'minus',
          title: t('Divisor de escena (*** / ---)', 'Scene divider (*** / ---)'),
          desc: t('Transforma *** o --- en un separador centrado de escena al pulsar Enter.', 'Transforms *** or --- into a centered scene break on Enter.'),
          onToggle: () =>
            updateStrataPrefs(
              { sceneDivider: !strataPrefs.sceneDivider },
              strataPrefs.sceneDivider ? t('Divisor de escena desactivado', 'Scene divider disabled') : t('Divisor de escena activado', 'Scene divider enabled')
            ),
        }),
        buildToggleCard(ctx, {
          active: strataPrefs.autosaveEnabled,
          icon: 'save',
          title: t('Autoguardado continuo', 'Continuous autosave'),
          desc: t('Guarda cambios de manuscrito, racha y fichas automáticamente en segundo plano.', 'Automatically saves manuscript edits, streak, and sheets in the background.'),
          onToggle: () =>
            updateStrataPrefs(
              { autosaveEnabled: !strataPrefs.autosaveEnabled },
              strataPrefs.autosaveEnabled ? t('Autoguardado pausado', 'Autosave paused') : t('Autoguardado activado', 'Autosave enabled')
            ),
        })
      ),
      h(
        'div',
        { class: 'inspector-field' },
        h('span', { class: 'inspector-label' }, t('Meta diaria de palabras para la racha (50 – 5000)', 'Daily word goal for writing streak (50 – 5000)')),
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
          streakGoalInput,
          ...goalPresets.map((g) =>
            h(
              'button',
              {
                type: 'button',
                class: `seg-btn${strataPrefs.streakGoalWords === g ? ' active' : ''}`,
                onClick: () =>
                  strataPrefs.streakGoalWords !== g &&
                  updateStrataPrefs({ streakGoalWords: g }, `${t('Meta diaria de racha', 'Daily streak goal')}: ${g} ${t('palabras', 'words')}`),
              },
              `${g}`
            )
          )
        )
      )
    )
  );

  const cloudAndActionsPanel = h(
    'section',
    { class: 'settings-panel', id: 'settings-strata-cloud-panel' },
    h(
      'div',
      { class: 'rsb-sec-head', style: { flexWrap: 'wrap' } },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
        iconSvg('cloud', 16),
        h('h2', { class: 'rsb-sec-title', style: { margin: '0' } }, t('Plan Nube, Compartir Documentos y Acciones', 'Cloud Plan, Document Sharing & Actions'))
      ),
      h('span', { class: 'tag' }, t('Validación en la nube', 'Cloud validated'))
    ),
    h(
      'p',
      { style: { margin: '0', fontSize: '12.5px', color: 'var(--text-secondary)', lineHeight: '1.5' } },
      t(
        'La suscripción Pro y la función para compartir manuscritos a pequeña escala (hasta 5 colaboradores con rol lector, comentarista o editor) se validan exclusivamente en el servidor de la nube de tu cuenta. No existen activadores locales en el equipo; los amigos y comunidad vivirán en el perfil general de AEGIS.',
        'The Pro subscription and small-scale manuscript sharing (up to 5 collaborators with viewer, commenter, or editor role) are validated strictly against your cloud account server. There are no local activation switches; friends and social features belong in the global AEGIS profile.'
      )
    ),
    h(
      'div',
      { style: { display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' } },
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-primary btn-sm',
          onClick: () => openStrata && openStrata(),
        },
        iconSvg('feather', 14),
        h('span', {}, t('Abrir Strata Studio', 'Open Strata Studio'))
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-ghost btn-sm',
          onClick: () => {
            updateStrataPrefs({ ...STRATA_PREF_DEFAULTS }, t('Preferencias de Strata restauradas.', 'Strata preferences reset to defaults.'));
            if (showToast) showToast(t('Valores por defecto aplicados.', 'Default settings applied.'), 'info', 1400);
          },
        },
        iconSvg('rotate-ccw', 14),
        h('span', {}, t('Restaurar valores por defecto', 'Reset Strata defaults'))
      )
    )
  );

  return [pagePaginationPanel, fontAndZoomPanel, assistanceAndStreakPanel, cloudAndActionsPanel];
}
