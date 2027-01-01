/**
 * APEX — Strata Studio Hub (Google Drive + Smart Dashboard, 0 lag)
 * - Barra lateral izquierda con emojis (sin barra duplicada arriba) y categoría Wiki con sus 3 subcategorías.
 * - Buscador instantáneo sin pérdida de foco y vistas diferenciadas para Mis proyectos / Recientes / Fijados / Plantillas.
 * - Accesos rápidos elegibles por el usuario y metas de palabras configurables por proyecto .strata.
 */

import { clear, h, iconSvg, svg } from '../dom.js';
import { dispatchAction, store } from '../state.js';
import { closeModal, confirmModal, openModal } from '../components/modal.js';
import { showToast } from '../components/toast.js';

const tr = (es, en) => ((store.config?.ui_prefs?.language || 'es') === 'en' ? en : es);
const QUICK_ACCESS_KEY = 'apex_strata_quick_access_v1';

function fmtNum(n) {
  return Math.max(0, Math.round(Number(n) || 0)).toLocaleString('es-AR');
}

function fmtShortDate(raw) {
  if (!raw) return '—';
  const dt = new Date(raw);
  if (Number.isNaN(dt.getTime())) return String(raw).slice(0, 10) || '—';
  return dt.toLocaleDateString('es-AR', { day: '2-digit', month: 'short', year: 'numeric' });
}

function fmtRelativeTime(mtimeSec) {
  const ms = Number(mtimeSec || 0) * 1000;
  if (!ms) return '—';
  const diffMin = Math.max(0, Math.floor((Date.now() - ms) / 60000));
  if (diffMin < 2) return tr('Recién', 'Just now');
  if (diffMin < 60) return tr(`Hace ${diffMin} min`, `${diffMin}m ago`);
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return tr(`Hace ${diffH} h`, `${diffH}h ago`);
  const diffD = Math.floor(diffH / 24);
  if (diffD === 1) return tr('Ayer', 'Yesterday');
  if (diffD < 7) return tr(`Hace ${diffD} días`, `${diffD}d ago`);
  return fmtShortDate(new Date(ms).toISOString());
}

function loadQuickAccessPaths() {
  try {
    const raw = window.localStorage.getItem(QUICK_ACCESS_KEY);
    const arr = raw ? JSON.parse(raw) : null;
    return Array.isArray(arr) ? arr.filter((x) => typeof x === 'string' && x.trim()) : null;
  } catch (_) {
    return null;
  }
}

function saveQuickAccessPaths(paths) {
  try {
    if (!paths) window.localStorage.removeItem(QUICK_ACCESS_KEY);
    else window.localStorage.setItem(QUICK_ACCESS_KEY, JSON.stringify(paths));
  } catch (_) {}
}

function buildRingSvg(pct, size = 64) {
  const clamped = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
  const r = 24;
  const cx = 32;
  const cy = 32;
  const circ = 2 * Math.PI * r;
  const offset = circ * (1 - clamped / 100);
  return svg(
    'svg',
    { width: String(size), height: String(size), viewBox: '0 0 64 64', class: 'strata-ring-svg', 'aria-hidden': 'true' },
    svg('circle', { cx: String(cx), cy: String(cy), r: String(r), fill: 'none', stroke: 'var(--strata-ring-track)', 'stroke-width': '5.5' }),
    svg('circle', {
      cx: String(cx),
      cy: String(cy),
      r: String(r),
      fill: 'none',
      stroke: 'var(--strata-accent)',
      'stroke-width': '5.5',
      'stroke-linecap': 'round',
      'stroke-dasharray': circ.toFixed(2),
      'stroke-dashoffset': offset.toFixed(2),
      transform: `rotate(-90 ${cx} ${cy})`,
    }),
    svg(
      'text',
      { x: String(cx), y: '36', 'text-anchor': 'middle', fill: 'var(--text-primary)', 'font-size': '13', 'font-weight': '800' },
      `${clamped}%`
    )
  );
}

/** Iconos vectoriales nítidos y temáticos para cada plantilla de Strata */
function buildTemplateIconBadge(tplId, tplTitle = '') {
  const key = `${String(tplId || '')} ${String(tplTitle || '')}`.toLowerCase();
  let tone = 'is-blue';
  let paths = ['M6 3h9l4 4v14H6z', 'M15 3v4h4', 'M9 12h6M9 16h4'];
  if (/novel|ficc|histori|cuento|libro|fantasy|fantas/.test(key)) {
    tone = 'is-violet';
    paths = ['M4 5.5A2.5 2.5 0 0 1 6.5 3H20v17H6.5A2.5 2.5 0 0 0 4 22z', 'M4 5.5V22', 'M9 8h7M9 12h5'];
  } else if (/acad|tesis|investig|paper|cient|estud/.test(key)) {
    tone = 'is-cyan';
    paths = ['M2 9l10-5 10 5-10 5-10-5z', 'M6 11.5v5.5c0 1.8 2.7 3 6 3s6-1.2 6-3v-5.5', 'M22 9v6'];
  } else if (/guion|script|cine|teatro|escena/.test(key)) {
    tone = 'is-rose';
    paths = ['M4 6h16v13H4z', 'M4 10h16', 'M8 6l2 4M14 6l2 4'];
  } else if (/informe|report|estrat|negoc|ejecut|ensay|anal/.test(key)) {
    tone = 'is-emerald';
    paths = ['M4 19h16', 'M7 16v-5', 'M12 16V7', 'M17 16v-8'];
  } else if (/diario|bitacor|nota|journal|mundo|world/.test(key)) {
    tone = 'is-amber';
    paths = ['M12 2l2.4 6.6L21 11l-6.6 2.4L12 20l-2.4-6.6L3 11l6.6-2.4z'];
  }
  return h(
    'span',
    { class: `strata-tpl-badge ${tone}`, 'aria-hidden': 'true' },
    svg(
      'svg',
      { width: '22', height: '22', viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.9', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' },
      ...paths.map((d) => svg('path', { d }))
    )
  );
}

const LIST_GLYPH = () =>
  svg(
    'svg',
    { width: '14', height: '14', viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true' },
    svg('path', { d: 'M2.5 4H13.5M2.5 8H13.5M2.5 12H13.5', stroke: 'currentColor', 'stroke-width': '1.6', 'stroke-linecap': 'round' })
  );

const GRID_GLYPH = () =>
  svg(
    'svg',
    { width: '14', height: '14', viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true' },
    svg('rect', { x: '2', y: '2', width: '5', height: '5', rx: '1.2', stroke: 'currentColor', 'stroke-width': '1.5' }),
    svg('rect', { x: '9', y: '2', width: '5', height: '5', rx: '1.2', stroke: 'currentColor', 'stroke-width': '1.5' }),
    svg('rect', { x: '2', y: '9', width: '5', height: '5', rx: '1.2', stroke: 'currentColor', 'stroke-width': '1.5' }),
    svg('rect', { x: '9', y: '9', width: '5', height: '5', rx: '1.2', stroke: 'currentColor', 'stroke-width': '1.5' })
  );

export function renderStrataHubModule(container, tabParams = {}) {
  clear(container);

  const stage = h('div', { class: 'view-scroll strata-hub-scroll' });
  const root = h('div', { class: 'strata-drive-shell', 'data-strata-hub': '1' });
  stage.appendChild(root);
  container.appendChild(stage);

  let navSection = tabParams.section || 'all'; // 'all' | 'recent' | 'pinned' | 'templates'
  let filesViewMode = 'list'; // 'list' | 'grid'
  let searchQuery = '';
  let loading = !(Array.isArray(store.strataProjects) && store.strataProjects.length > 0);
  let projects = Array.isArray(store.strataProjects) ? store.strataProjects : [];
  let activeProject = store.activeStrataProject || projects[0] || null;
  let templates = Array.isArray(store.strataTemplates) ? store.strataTemplates : [];
  let quickAccessPaths = loadQuickAccessPaths();
  let wikiSubOpen = true;
  let searchDebounce = null;

  const sidebarHost = h('aside', { class: 'strata-drive-sidebar', 'data-strata-sidebar': '1' });
  const mainCol = h('main', { class: 'strata-drive-main' });
  const contentHost = h('div', { class: 'strata-drive-content' });

  // Input de búsqueda persistente (nunca pierde el foco al escribir)
  const searchClearBtn = h(
    'button',
    {
      type: 'button',
      class: 'strata-search-clear-btn',
      hidden: true,
      title: tr('Limpiar búsqueda', 'Clear search'),
      onClick: () => {
        searchQuery = '';
        searchInp.value = '';
        searchClearBtn.hidden = true;
        paintContent();
        searchInp.focus();
      },
    },
    '✕'
  );
  const searchInp = h('input', {
    type: 'text',
    class: 'strata-drive-search-inp',
    'data-strata-search': '1',
    placeholder: tr('Buscar proyecto .strata, extracto o archivo…', 'Search .strata project, excerpt, or file…'),
    onInput: (e) => {
      searchQuery = String(e.target.value || '');
      searchClearBtn.hidden = searchQuery.trim().length === 0;
      if (searchDebounce) window.clearTimeout(searchDebounce);
      searchDebounce = window.setTimeout(() => {
        searchDebounce = null;
        paintContent();
      }, 90);
    },
  });

  const viewToggleHost = h('div', { class: 'strata-drive-topbar-right' });
  const topBar = h(
    'header',
    { class: 'strata-drive-topbar' },
    h('div', { class: 'strata-drive-search-wrap' }, iconSvg('search', 14), searchInp, searchClearBtn),
    viewToggleHost
  );

  mainCol.append(topBar, contentHost);
  root.append(sidebarHost, mainCol);

  const syncStoreFromRes = (res) => {
    if (!res) return;
    if (Array.isArray(res.projects)) {
      projects = res.projects;
      store.strataProjects = projects;
    }
    if (res.active_project) {
      activeProject = res.active_project;
      store.activeStrataProject = activeProject;
    } else if (res.file_path && projects.length > 0) {
      const hit = projects.find((p) => String(p.file_path || '').toLowerCase() === String(res.file_path).toLowerCase());
      if (hit) {
        activeProject = hit;
        store.activeStrataProject = hit;
      }
    } else if (!activeProject && projects.length > 0) {
      activeProject = projects[0];
      store.activeStrataProject = activeProject;
    }
    if (Array.isArray(res.templates)) {
      templates = res.templates;
      store.strataTemplates = templates;
    }
    if (res.codex) {
      store.activeCodex = res.codex;
      if (Array.isArray(res.codex_list)) store.codexList = res.codex_list;
      if (res.config) store.config = res.config;
      if (activeProject && res.slug && activeProject.codex_slug === res.slug) {
        const cnt = (res.codex.entities || []).filter((e) => !e.deleted_at).length;
        activeProject.wiki_entities_count = cnt;
      }
    }
  };

  const refreshProjects = async () => {
    try {
      const res = await dispatchAction('strata.projects.list', {}, { recordUndo: false, silent: true });
      syncStoreFromRes(res);
    } catch (err) {
      showToast(err?.message || tr('No se pudieron listar los proyectos .strata.', 'Could not load .strata projects.'), 'error');
    } finally {
      loading = false;
      paintAll();
    }
  };

  // Selección instantánea (0 lag: actualiza UI inmediatamente y sincroniza backend en segundo plano)
  const selectProject = async (proj, { openWiki = false, wikiMode = 'index', openEditor = false } = {}) => {
    if (!proj?.file_path) return;
    activeProject = proj;
    store.activeStrataProject = proj;
    if (openEditor) {
      window.__aegisNavigateToApp?.('strata', 'strata-editor', { filePath: proj.file_path });
      return;
    }
    if (openWiki) {
      window.__aegisNavigateToApp?.('strata', 'strata-wiki', { filePath: proj.file_path, viewMode: wikiMode });
      return;
    }
    paintAll();
    try {
      const res = await dispatchAction(
        'strata.project.select',
        { file_path: proj.file_path, title: proj.title || '', include_projects: false },
        { recordUndo: false, silent: true }
      );
      syncStoreFromRes(res);
      paintContent();
    } catch (err) {
      showToast(err?.message || tr('No se pudo sincronizar el proyecto.', 'Could not sync project.'), 'error');
    }
  };

  const openGoalModal = (proj) => {
    if (!proj?.file_path) return;
    const curGoal = Number(proj.target_words || 0);
    const inp = h('input', {
      type: 'number',
      class: 'input',
      min: '0',
      max: '10000000',
      step: '500',
      value: String(curGoal || 5000),
      'data-strata-goal-input': '1',
    });
    const presets = [
      { n: 1500, lbl: '1.5k (Cuento)' },
      { n: 5000, lbl: '5k (Ensayo)' },
      { n: 15000, lbl: '15k (Tesis / Novela corta)' },
      { n: 50000, lbl: '50k (Novela)' },
      { n: 80000, lbl: '80k (Libro extenso)' },
      { n: 0, lbl: tr('Sin meta', 'No goal') },
    ];
    const saveGoal = async () => {
      const val = Math.max(0, Number.parseInt(inp.value, 10) || 0);
      try {
        const res = await dispatchAction(
          'strata.project.set_target',
          { file_path: proj.file_path, target_words: val },
          { recordUndo: false, silent: true }
        );
        syncStoreFromRes(res);
        closeModal();
        showToast(
          val > 0
            ? tr(`Meta guardada: ${fmtNum(val)} palabras para "${proj.title}".`, `Goal saved: ${fmtNum(val)} words for "${proj.title}".`)
            : tr('Meta eliminada para este proyecto.', 'Goal removed for this project.'),
          'success',
          1800
        );
        paintAll();
      } catch (err) {
        showToast(err?.message || tr('No se pudo guardar la meta.', 'Could not save goal.'), 'error');
      }
    };

    openModal({
      title: tr(`🎯 Meta de palabras · ${proj.title}`, `🎯 Word goal · ${proj.title}`),
      width: '480px',
      body: h(
        'div',
        { class: 'strata-new-modal-body' },
        h('p', { class: 'sub-hint', style: { margin: '0' } }, tr(`Actualmente llevás ${fmtNum(proj.words)} palabras escritas en este archivo .strata.`, `You currently have ${fmtNum(proj.words)} words written in this .strata file.`)),
        h(
          'div',
          { class: 'strata-goal-presets' },
          ...presets.map((pr) =>
            h(
              'button',
              {
                type: 'button',
                class: 'vnext-pill-btn',
                onClick: () => {
                  inp.value = String(pr.n);
                },
              },
              pr.lbl
            )
          )
        ),
        h('label', { class: 'media-form-field' }, tr('Objetivo de palabras personalizado', 'Custom word goal'), inp)
      ),
      footer: [
        h('button', { type: 'button', class: 'btn btn-ghost', onClick: () => closeModal() }, tr('Cancelar', 'Cancel')),
        h('button', { type: 'button', class: 'btn btn-primary', 'data-strata-goal-save': '1', onClick: () => void saveGoal() }, tr('Guardar meta', 'Save goal')),
      ],
    });
  };

  const openQuickAccessPickerModal = () => {
    const currentSet = new Set(
      quickAccessPaths && quickAccessPaths.length > 0
        ? quickAccessPaths
        : projects.slice(0, 4).map((p) => p.file_path)
    );
    const listWrap = h('div', { class: 'strata-qa-picker-list', 'data-strata-qa-modal': '1' });
    const renderChecks = () => {
      clear(listWrap);
      listWrap.append(
        ...projects.map((p) => {
          const checked = currentSet.has(p.file_path);
          return h(
            'label',
            { class: `strata-qa-picker-row${checked ? ' is-checked' : ''}` },
            h('input', {
              type: 'checkbox',
              checked,
              onChange: (ev) => {
                if (ev.target.checked) currentSet.add(p.file_path);
                else currentSet.delete(p.file_path);
                renderChecks();
              },
            }),
            h(
              'div',
              { class: 'strata-qa-picker-info' },
              h('strong', null, p.title),
              h('span', { class: 'sub-hint' }, `${p.file_name} · ${fmtNum(p.words)} pal · 📚 ${p.wiki_entities_count || 0}`)
            )
          );
        })
      );
    };
    renderChecks();

    openModal({
      title: tr('Elegir proyectos en Acceso rápido', 'Choose Quick Access projects'),
      width: '500px',
      body: h(
        'div',
        { class: 'strata-new-modal-body' },
        h('p', { class: 'sub-hint', style: { margin: '0' } }, tr('Marcá qué archivos .strata querés ver siempre arriba en las carpetas de Acceso rápido.', 'Check which .strata files you always want featured in Quick Access.')),
        listWrap
      ),
      footer: [
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-ghost',
            onClick: () => {
              quickAccessPaths = null;
              saveQuickAccessPaths(null);
              closeModal();
              paintContent();
              showToast(tr('Acceso rápido restablecido a automático.', 'Quick Access reset to automatic.'), 'info', 1500);
            },
          },
          tr('Automático', 'Auto')
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-primary',
            'data-strata-qa-save': '1',
            onClick: () => {
              quickAccessPaths = [...currentSet];
              saveQuickAccessPaths(quickAccessPaths);
              closeModal();
              paintContent();
              showToast(tr('Accesos rápidos actualizados.', 'Quick Access updated.'), 'success', 1500);
            },
          },
          tr('Guardar selección', 'Save selection')
        ),
      ],
    });
  };

  const openNewProjectModal = (presetTemplateId = 'blank', presetLabel = '') => {
    const titleInp = h('input', {
      type: 'text',
      class: 'input',
      'data-strata-new-title': '1',
      placeholder: tr('Ej: Crónicas de Aethelgard, Tesis 2026…', 'E.g. Chronicles of Aethelgard, Thesis 2026…'),
    });
    const tplSel = h(
      'select',
      { class: 'input', 'data-strata-new-template': '1' },
      h('option', { value: 'blank', selected: presetTemplateId === 'blank' }, tr('Proyecto en blanco (.strata)', 'Blank project (.strata)')),
      ...templates.map((tpl) =>
        h('option', { value: tpl.id, selected: tpl.id === presetTemplateId }, tpl.title || tpl.name || tpl.id)
      )
    );
    const openNowChk = h('input', { type: 'checkbox', checked: false });

    const submitCreate = async () => {
      const cleanTitle = String(titleInp.value || '').trim() || presetLabel || tr('Nuevo Proyecto', 'New Project');
      try {
        const res = await dispatchAction(
          'strata.project.create',
          { title: cleanTitle, template_id: tplSel.value || 'blank', open_editor: Boolean(openNowChk.checked) },
          { recordUndo: false, silent: true }
        );
        syncStoreFromRes(res);
        closeModal();
        showToast(tr(`Proyecto "${cleanTitle}.strata" y su Wiki creados.`, `Project "${cleanTitle}.strata" and its Wiki created.`), 'success', 2000);
        paintAll();
      } catch (err) {
        showToast(err?.message || tr('No se pudo crear el archivo .strata.', 'Could not create .strata file.'), 'error');
      }
    };

    titleInp.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        void submitCreate();
      }
    });

    openModal({
      title: tr('Nuevo proyecto .strata + Wiki conectada', 'New .strata Project + Connected Wiki'),
      width: '500px',
      body: h(
        'div',
        { class: 'strata-new-modal-body' },
        h('p', { class: 'sub-hint', style: { margin: '0' } }, tr('Cada archivo .strata crea automáticamente su propia Wiki independiente para personajes, lugares, apuntes y grafo.', 'Every .strata file automatically gets its own dedicated Wiki for characters, places, notes, and graph.')),
        h('label', { class: 'media-form-field' }, tr('Nombre del proyecto', 'Project title'), titleInp),
        h('label', { class: 'media-form-field' }, tr('Plantilla inicial', 'Starter template'), tplSel),
        h('label', { class: 'strata-check-inline' }, openNowChk, h('span', null, tr('Abrir directamente en el Editor de Capas', 'Open directly in the Layer Editor')))
      ),
      footer: [
        h('button', { type: 'button', class: 'btn btn-ghost', onClick: () => closeModal() }, tr('Cancelar', 'Cancel')),
        h('button', { type: 'button', class: 'btn btn-primary', 'data-strata-create-confirm': '1', onClick: () => void submitCreate() }, tr('Crear .strata', 'Create .strata')),
      ],
    });
    window.setTimeout(() => titleInp.focus(), 40);
  };

  const openRenameModal = (proj) => {
    const inp = h('input', { type: 'text', class: 'input', value: proj.title || '' });
    const saveRename = async () => {
      const next = String(inp.value || '').trim();
      if (!next) return;
      try {
        const res = await dispatchAction('strata.project.rename', { file_path: proj.file_path, title: next }, { recordUndo: false, silent: true });
        syncStoreFromRes(res);
        closeModal();
        showToast(tr('Proyecto y Wiki renombrados.', 'Project and Wiki renamed.'), 'success', 1600);
        paintAll();
      } catch (err) {
        showToast(err?.message || tr('Error al renombrar.', 'Rename failed.'), 'error');
      }
    };
    openModal({
      title: tr('Renombrar proyecto .strata', 'Rename .strata project'),
      width: '440px',
      body: h('label', { class: 'media-form-field' }, tr('Nuevo título', 'New title'), inp),
      footer: [
        h('button', { type: 'button', class: 'btn btn-ghost', onClick: () => closeModal() }, tr('Cancelar', 'Cancel')),
        h('button', { type: 'button', class: 'btn btn-primary', onClick: () => void saveRename() }, tr('Guardar', 'Save')),
      ],
    });
    window.setTimeout(() => inp.focus(), 40);
  };

  const paintSidebar = () => {
    clear(sidebarHost);
    const curProj = activeProject || projects[0] || null;
    const pinnedCount = projects.filter((p) => p.is_pinned).length;
    const totalWords = projects.reduce((s, p) => s + Number(p.words || 0), 0);
    const totalWiki = projects.reduce((s, p) => s + Number(p.wiki_entities_count || 0), 0);
    const combinedTarget = Math.max(10000, projects.reduce((s, p) => s + Math.max(2500, Number(p.target_words || 0)), 0));
    const wordsPct = Math.min(100, Math.round((totalWords / combinedTarget) * 100));
    const wikiPct = Math.min(100, Math.round((totalWiki / Math.max(10, projects.length * 8)) * 100));

    const navItems = [
      { id: 'all', emoji: '📁', label: tr('Mis proyectos', 'My projects'), badge: String(projects.length) },
      { id: 'recent', emoji: '🕒', label: tr('Recientes', 'Recent') },
      { id: 'pinned', emoji: '⭐', label: tr('Fijados', 'Pinned'), badge: pinnedCount ? String(pinnedCount) : '' },
      { id: 'templates', emoji: '✨', label: tr('Plantillas', 'Templates') },
    ];

    sidebarHost.append(
      h(
        'div',
        { class: 'strata-drive-brand' },
        h('span', { class: 'strata-drive-brand-ico' }, iconSvg('crest-strata', 19)),
        h('strong', null, 'Strata Studio')
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'strata-drive-cta-btn',
          'data-strata-new-btn': '1',
          onClick: () => openNewProjectModal('blank'),
        },
        iconSvg('plus', 15),
        h('span', null, tr('Nuevo .strata', 'New .strata'))
      ),
      h(
        'nav',
        { class: 'strata-drive-nav', 'aria-label': tr('Secciones de Strata', 'Strata sections') },
        ...navItems.map((it) =>
          h(
            'button',
            {
              type: 'button',
              class: `strata-drive-nav-item${navSection === it.id && !searchQuery.trim() ? ' is-active' : ''}`,
              'data-strata-nav': it.id,
              onClick: () => {
                navSection = it.id;
                searchQuery = '';
                searchInp.value = '';
                searchClearBtn.hidden = true;
                paintAll();
                window.requestAnimationFrame(() => {
                  if (typeof window.__aegisAnimateCategorySwap === 'function') {
                    window.__aegisAnimateCategorySwap(contentHost);
                  }
                });
              },
            },
            h('span', { class: 'strata-nav-emoji', 'aria-hidden': 'true' }, it.emoji),
            h('span', { class: 'strata-drive-nav-lbl' }, it.label),
            it.badge ? h('span', { class: 'strata-drive-nav-badge vnext-num' }, it.badge) : null
          )
        ),
        h('div', { class: 'strata-drive-nav-sep' }),
        // Categoría Wiki con sus 3 subcategorías (Enciclopedia, Grafo, Cronología)
        h(
          'button',
          {
            type: 'button',
            class: 'strata-drive-nav-item strata-wiki-group-toggle',
            'data-strata-side-wiki-group': '1',
            'aria-expanded': wikiSubOpen ? 'true' : 'false',
            onClick: () => {
              wikiSubOpen = !wikiSubOpen;
              paintSidebar();
            },
          },
          h('span', { class: 'strata-nav-emoji', 'aria-hidden': 'true' }, '📚'),
          h('span', { class: 'strata-drive-nav-lbl' }, tr('Wiki', 'Wiki')),
          h('span', { class: 'strata-drive-nav-badge vnext-num' }, String(curProj?.wiki_entities_count ?? 0)),
          h('span', { class: 'strata-nav-caret' }, wikiSubOpen ? '▾' : '▸')
        ),
        wikiSubOpen
          ? h(
              'div',
              { class: 'strata-wiki-subnav', 'data-strata-wiki-subnav': '1' },
              h(
                'button',
                {
                  type: 'button',
                  class: 'strata-wiki-sub-item',
                  'data-strata-wiki-sub': 'index',
                  onClick: () => window.__aegisNavigateToApp?.('strata', 'strata-wiki', { filePath: curProj?.file_path || '', viewMode: 'index' }),
                },
                h('span', { class: 'strata-nav-emoji', 'aria-hidden': 'true' }, '📖'),
                h('span', null, tr('Enciclopedia', 'Encyclopedia'))
              ),
              h(
                'button',
                {
                  type: 'button',
                  class: 'strata-wiki-sub-item',
                  'data-strata-wiki-sub': 'graph',
                  onClick: () => window.__aegisNavigateToApp?.('strata', 'strata-wiki', { filePath: curProj?.file_path || '', viewMode: 'graph' }),
                },
                h('span', { class: 'strata-nav-emoji', 'aria-hidden': 'true' }, '🌐'),
                h('span', null, tr('Grafo relacional', 'Relation graph'))
              ),
              h(
                'button',
                {
                  type: 'button',
                  class: 'strata-wiki-sub-item',
                  'data-strata-wiki-sub': 'timeline',
                  onClick: () => window.__aegisNavigateToApp?.('strata', 'strata-wiki', { filePath: curProj?.file_path || '', viewMode: 'timeline' }),
                },
                h('span', { class: 'strata-nav-emoji', 'aria-hidden': 'true' }, '⏳'),
                h('span', null, tr('Cronología', 'Timeline'))
              )
            )
          : null,
        h('div', { class: 'strata-drive-nav-sep' }),
        h(
          'button',
          {
            type: 'button',
            class: 'strata-drive-nav-item',
            'data-strata-open-disk': '1',
            onClick: async () => {
              try {
                const res = await dispatchAction('strata.project.open_dialog', {}, { recordUndo: false, silent: true, timeoutMs: 0 });
                if (!res?.cancelled) {
                  syncStoreFromRes(res);
                  showToast(tr('Proyecto .strata cargado y Wiki conectada.', '.strata project loaded and Wiki connected.'), 'success', 2000);
                  paintAll();
                }
              } catch (err) {
                showToast(err?.message || tr('No se pudo abrir el archivo.', 'Could not open file.'), 'error');
              }
            },
          },
          h('span', { class: 'strata-nav-emoji', 'aria-hidden': 'true' }, '📂'),
          h('span', { class: 'strata-drive-nav-lbl' }, tr('Abrir archivo…', 'Open file…'))
        )
      ),
      h(
        'div',
        { class: 'strata-drive-storage' },
        h('div', { class: 'strata-drive-storage-title' }, tr('RESUMEN DEL ESTUDIO', 'STUDIO SUMMARY')),
        h(
          'div',
          { class: 'strata-drive-meter' },
          h('div', { class: 'strata-drive-meter-head' }, h('span', null, tr('Palabras escritas', 'Words written')), h('strong', { class: 'vnext-num' }, fmtNum(totalWords))),
          h('div', { class: 'strata-drive-meter-track' }, h('div', { class: 'strata-drive-meter-fill', style: { width: `${Math.max(6, wordsPct)}%` } }))
        ),
        h(
          'div',
          { class: 'strata-drive-meter' },
          h('div', { class: 'strata-drive-meter-head' }, h('span', null, tr('Fichas en Wikis', 'Wiki entries')), h('strong', { class: 'vnext-num' }, fmtNum(totalWiki))),
          h('div', { class: 'strata-drive-meter-track' }, h('div', { class: 'strata-drive-meter-fill is-alt', style: { width: `${Math.max(6, wikiPct)}%` } }))
        )
      )
    );
  };

  const paintTopBarRight = () => {
    clear(viewToggleHost);
    viewToggleHost.append(
      h(
        'div',
        { class: 'media-view-switch' },
        h(
          'button',
          {
            type: 'button',
            class: `media-view-switch-btn${filesViewMode === 'list' ? ' is-active' : ''}`,
            title: tr('Vista en lista', 'List view'),
            onClick: () => {
              filesViewMode = 'list';
              paintTopBarRight();
              paintContent();
            },
          },
          LIST_GLYPH()
        ),
        h(
          'button',
          {
            type: 'button',
            class: `media-view-switch-btn${filesViewMode === 'grid' ? ' is-active' : ''}`,
            title: tr('Vista en cuadrícula', 'Grid view'),
            onClick: () => {
              filesViewMode = 'grid';
              paintTopBarRight();
              paintContent();
            },
          },
          GRID_GLYPH()
        )
      )
    );
  };

  const buildFolderCard = (p, curProj) => {
    const isAct = curProj && p.file_path === curProj.file_path;
    return h(
      'article',
      {
        class: `strata-folder-card${isAct ? ' is-featured' : ''}`,
        'data-strata-folder': p.file_name,
        onClick: (ev) => {
          if (ev.target.closest('button')) return;
          void selectProject(p);
        },
        onDblclick: () => void selectProject(p, { openEditor: true }),
      },
      h('div', { class: 'strata-folder-tab' }),
      h(
        'div',
        { class: 'strata-folder-body' },
        h(
          'div',
          { class: 'strata-folder-top' },
          h('span', { class: 'strata-folder-tag' }, p.is_pinned ? '★ .STRATA' : '.STRATA'),
          h('span', { class: 'strata-folder-wiki-pill vnext-num' }, `📚 ${p.wiki_entities_count || 0}`)
        ),
        h('h3', { class: 'strata-folder-name', title: p.title }, p.title),
        h(
          'span',
          { class: 'strata-folder-meta vnext-num' },
          `${p.sheets_count || 1} cap · ${fmtNum(p.words)} pal${p.target_words > 0 ? ` / ${fmtNum(p.target_words)}` : ''}`
        ),
        h(
          'div',
          { class: 'strata-folder-actions' },
          h(
            'button',
            {
              type: 'button',
              class: 'strata-folder-btn',
              onClick: (ev) => {
                ev.stopPropagation();
                void selectProject(p, { openEditor: true });
              },
            },
            tr('✍️ Editor', '✍️ Editor')
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'strata-folder-btn',
              onClick: (ev) => {
                ev.stopPropagation();
                void selectProject(p, { openWiki: true });
              },
            },
            tr('📚 Wiki', '📚 Wiki')
          )
        )
      )
    );
  };

  const buildFilesTable = (list, curProj) =>
    h(
      'div',
      { class: 'strata-files-table', 'data-strata-files-table': '1' },
      h(
        'div',
        { class: 'strata-files-head' },
        h('span', null, tr('NOMBRE', 'NAME')),
        h('span', { class: 'is-center' }, tr('CAPÍTULOS', 'CHAPTERS')),
        h('span', { class: 'is-center' }, tr('WIKI', 'WIKI')),
        h('span', { class: 'is-center' }, tr('PALABRAS', 'WORDS')),
        h('span', { class: 'is-center' }, tr('MODIFICADO', 'MODIFIED')),
        h('span', { class: 'is-right' }, tr('ACCIONES', 'ACTIONS'))
      ),
      ...list.map((p) => {
        const isAct = curProj && p.file_path === curProj.file_path;
        return h(
          'div',
          {
            class: `strata-file-row${isAct ? ' is-selected' : ''}`,
            'data-strata-file-row': p.file_name,
            onClick: (ev) => {
              if (ev.target.closest('button')) return;
              void selectProject(p);
            },
            onDblclick: () => void selectProject(p, { openEditor: true }),
          },
          h(
            'div',
            { class: 'strata-file-name-col' },
            h('span', { class: `strata-file-ico${isAct ? ' is-active' : ''}` }, iconSvg('crest-strata', 15)),
            h(
              'div',
              { class: 'strata-file-name-txt' },
              h('strong', null, p.title),
              h('span', { class: 'sub-hint' }, p.file_name)
            )
          ),
          h('div', { class: 'strata-file-cell is-center vnext-num' }, String(p.sheets_count || 1)),
          h(
            'div',
            { class: 'strata-file-cell is-center' },
            h(
              'button',
              {
                type: 'button',
                class: 'strata-wiki-chip-btn vnext-num',
                title: tr(`Abrir Wiki exclusiva de ${p.title}`, `Open dedicated Wiki for ${p.title}`),
                onClick: (ev) => {
                  ev.stopPropagation();
                  void selectProject(p, { openWiki: true });
                },
              },
              `📚 ${p.wiki_entities_count || 0}`
            )
          ),
          h(
            'div',
            { class: 'strata-file-cell is-center vnext-num', title: tr(`Lectura estimada: ~${Math.max(1, Math.round(Number(p.words || 0) / 220))} min`, `Est. read: ~${Math.max(1, Math.round(Number(p.words || 0) / 220))} min`) },
            h('span', null, p.target_words > 0 ? `${fmtNum(p.words)} / ${fmtNum(p.target_words)}` : fmtNum(p.words)),
            Number(p.words || 0) > 0
              ? h('span', { class: 'sub-hint', style: { display: 'block', fontSize: '10.5px', opacity: '0.78' } }, `~${Math.max(1, Math.round(Number(p.words || 0) / 220))} min`)
              : null
          ),
          h('div', { class: 'strata-file-cell is-center sub-hint' }, fmtShortDate(p.updated_at)),
          h(
            'div',
            { class: 'strata-file-actions' },
            h(
              'button',
              {
                type: 'button',
                class: 'btn btn-soft btn-xs',
                title: tr('Abrir en Editor de Capas', 'Open in Layer Editor'),
                onClick: (ev) => {
                  ev.stopPropagation();
                  void selectProject(p, { openEditor: true });
                },
              },
              tr('Editor', 'Editor')
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'btn btn-ghost btn-xs',
                title: tr('Configurar meta de palabras', 'Set word goal'),
                onClick: (ev) => {
                  ev.stopPropagation();
                  openGoalModal(p);
                },
              },
              iconSvg('target', 13)
            ),
            h(
              'button',
              {
                type: 'button',
                class: `btn btn-ghost btn-xs${p.is_pinned ? ' is-fav-on' : ''}`,
                title: p.is_pinned ? tr('Desfijar', 'Unpin') : tr('Fijar', 'Pin'),
                onClick: async (ev) => {
                  ev.stopPropagation();
                  const res = await dispatchAction('strata.project.pin', { file_path: p.file_path }, { recordUndo: false, silent: true });
                  syncStoreFromRes(res);
                  paintAll();
                },
              },
              iconSvg('star', 13)
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'btn btn-ghost btn-xs',
                title: tr('Renombrar', 'Rename'),
                onClick: (ev) => {
                  ev.stopPropagation();
                  openRenameModal(p);
                },
              },
              iconSvg('edit', 13)
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'btn btn-ghost btn-xs',
                title: tr('Quitar de la lista', 'Remove from list'),
                onClick: async (ev) => {
                  ev.stopPropagation();
                  const ok = await confirmModal({
                    title: tr('Quitar de recientes', 'Remove from recents'),
                    message: tr(`¿Quitar "${p.title}" de la lista reciente? (El archivo y su Wiki se conservan seguros).`, `Remove "${p.title}" from recent list? (The file and its Wiki remain safe).`),
                    confirmLabel: tr('Quitar', 'Remove'),
                  });
                  if (!ok) return;
                  const res = await dispatchAction('strata.project.delete', { file_path: p.file_path, from_disk: false }, { recordUndo: false, silent: true });
                  syncStoreFromRes(res);
                  paintAll();
                },
              },
              iconSvg('trash', 13)
            )
          )
        );
      })
    );

  const paintContent = () => {
    clear(contentHost);
    const opName = String(store.commandState?.operator?.name || store.config?.profile?.name || 'Escritor').trim();
    const curProj = activeProject || projects[0] || null;
    const q = searchQuery.trim().toLowerCase();

    // -----------------------------------------------------------------------
    // MODO BÚSQUEDA EN VIVO (resultados instantáneos arriba del todo!)
    // -----------------------------------------------------------------------
    if (q) {
      const matched = projects.filter((p) =>
        `${p.title || ''} ${p.file_name || ''} ${p.excerpt || ''}`.toLowerCase().includes(q)
      );
      contentHost.append(
        h(
          'section',
          { class: 'strata-drive-section', 'data-strata-search-results': '1' },
          h(
            'div',
            { class: 'strata-sec-head' },
            h('h2', { class: 'strata-sec-title' }, tr(`RESULTADOS PARA "${searchQuery.trim()}"`, `RESULTS FOR "${searchQuery.trim()}"`)),
            h('span', { class: 'code-pill vnext-num' }, String(matched.length))
          ),
          matched.length > 0
            ? filesViewMode === 'grid'
              ? h('div', { class: 'strata-folders-grid' }, ...matched.map((p) => buildFolderCard(p, curProj)))
              : buildFilesTable(matched, curProj)
            : h(
                'div',
                { class: 'strata-empty-box' },
                h('p', null, tr('No se encontró ningún proyecto .strata con ese texto.', 'No .strata project matched that search.'))
              )
        )
      );
      return;
    }

    // -----------------------------------------------------------------------
    // VISTA: PLANTILLAS (Galería dedicada con iconos SVG limpios)
    // -----------------------------------------------------------------------
    if (navSection === 'templates') {
      contentHost.append(
        h(
          'section',
          { class: 'strata-drive-section', 'data-strata-templates-view': '1' },
          h(
            'div',
            { class: 'strata-sec-head' },
            h('h2', { class: 'strata-sec-title' }, tr('PLANTILLAS DE PROYECTO .STRATA', '.STRATA PROJECT TEMPLATES')),
            h('span', { class: 'sub-hint' }, tr('Cada plantilla crea un archivo .strata y su propia Wiki independiente', 'Each template creates a .strata file and its own dedicated Wiki'))
          ),
          h(
            'div',
            { class: 'strata-templates-grid' },
            h(
              'button',
              { type: 'button', class: 'strata-tpl-card', onClick: () => openNewProjectModal('blank', tr('Nuevo Proyecto', 'New Project')) },
              buildTemplateIconBadge('blank', 'Blanco'),
              h('strong', null, tr('Proyecto en blanco', 'Blank project')),
              h('span', { class: 'sub-hint' }, tr('Lienzo limpio listo para escribir con capas y una Wiki vacía.', 'Clean canvas ready for layered writing and a fresh Wiki.'))
            ),
            ...templates.map((tpl) =>
              h(
                'button',
                { type: 'button', class: 'strata-tpl-card', onClick: () => openNewProjectModal(tpl.id, tpl.title || tpl.name) },
                buildTemplateIconBadge(tpl.id, tpl.title || tpl.name),
                h('strong', null, tpl.title || tpl.name || tpl.id),
                h('span', { class: 'sub-hint' }, tpl.description || tpl.subtitle || tr('Estructura editorial lista para usar.', 'Ready-to-use editorial structure.'))
              )
            )
          )
        )
      );
      return;
    }

    // -----------------------------------------------------------------------
    // VISTA: RECIENTES (Línea de actividad cronológica distinta a Mis proyectos)
    // -----------------------------------------------------------------------
    if (navSection === 'recent') {
      const sorted = [...projects].sort((a, b) => Number(b.mtime || 0) - Number(a.mtime || 0));
      const nowMs = Date.now();
      const dayMs = 86400 * 1000;
      const groups = [
        { label: tr('Editados hoy', 'Edited today'), items: [] },
        { label: tr('Últimos 7 días', 'Last 7 days'), items: [] },
        { label: tr('Este mes', 'This month'), items: [] },
        { label: tr('Anteriores', 'Earlier'), items: [] },
      ];
      for (const p of sorted) {
        const age = Math.max(0, nowMs - Number(p.mtime || 0) * 1000);
        if (age < dayMs) groups[0].items.push(p);
        else if (age < 7 * dayMs) groups[1].items.push(p);
        else if (age < 31 * dayMs) groups[2].items.push(p);
        else groups[3].items.push(p);
      }
      const nonEmpty = groups.filter((g) => g.items.length > 0);

      contentHost.append(
        h(
          'section',
          { class: 'strata-drive-section', 'data-strata-recent-view': '1' },
          h(
            'div',
            { class: 'strata-sec-head' },
            h('h2', { class: 'strata-sec-title' }, tr('ACTIVIDAD RECIENTE EN TUS .STRATA', 'RECENT .STRATA ACTIVITY')),
            h('span', { class: 'code-pill vnext-num' }, String(sorted.length))
          ),
          ...(nonEmpty.length > 0
            ? nonEmpty.map((grp) =>
                h(
                  'div',
                  { class: 'strata-recent-group' },
                  h('div', { class: 'strata-recent-group-title' }, grp.label),
                  h(
                    'div',
                    { class: 'strata-recent-timeline' },
                    ...grp.items.map((p) =>
                      h(
                        'article',
                        {
                          class: `strata-recent-card${curProj?.file_path === p.file_path ? ' is-selected' : ''}`,
                          onClick: (ev) => {
                            if (ev.target.closest('button')) return;
                            void selectProject(p);
                          },
                          onDblclick: () => void selectProject(p, { openEditor: true }),
                        },
                        h('div', { class: 'strata-recent-time vnext-num' }, fmtRelativeTime(p.mtime)),
                        h(
                          'div',
                          { class: 'strata-recent-main' },
                          h('strong', null, p.title),
                          h('p', { class: 'sub-hint strata-recent-excerpt' }, p.excerpt || p.file_name),
                          h('span', { class: 'strata-recent-meta vnext-num' }, `${p.sheets_count || 1} cap · ${fmtNum(p.words)} pal · 📚 ${p.wiki_entities_count || 0}`)
                        ),
                        h(
                          'div',
                          { class: 'strata-recent-actions' },
                          h('button', { type: 'button', class: 'btn btn-primary btn-xs', onClick: () => void selectProject(p, { openEditor: true }) }, tr('✍️ Continuar', '✍️ Resume')),
                          h('button', { type: 'button', class: 'btn btn-soft btn-xs', onClick: () => void selectProject(p, { openWiki: true }) }, tr('📚 Wiki', '📚 Wiki'))
                        )
                      )
                    )
                  )
                )
              )
            : [h('div', { class: 'strata-empty-box' }, tr('Todavía no editaste ningún proyecto .strata.', 'No recent .strata edits yet.'))])
        )
      );
      return;
    }

    // -----------------------------------------------------------------------
    // VISTA: FIJADOS (Vitrina exclusiva de favoritos)
    // -----------------------------------------------------------------------
    if (navSection === 'pinned') {
      const pinnedList = projects.filter((p) => p.is_pinned);
      contentHost.append(
        h(
          'section',
          { class: 'strata-drive-section', 'data-strata-pinned-view': '1' },
          h(
            'div',
            { class: 'strata-sec-head' },
            h('h2', { class: 'strata-sec-title' }, tr('PROYECTOS FIJADOS ⭐', 'PINNED PROJECTS ⭐')),
            h('span', { class: 'code-pill vnext-num' }, String(pinnedList.length))
          ),
          pinnedList.length > 0
            ? h('div', { class: 'strata-folders-grid' }, ...pinnedList.map((p) => buildFolderCard(p, curProj)))
            : h(
                'div',
                { class: 'strata-empty-box' },
                h('p', null, tr('No tenés proyectos fijados todavía. Tocá la estrella ★ en cualquier archivo .strata desde "Mis proyectos" para destacar tus obras principales acá.', 'No pinned projects yet. Click the ★ star on any .strata file in "My projects" to pin it here.')),
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'btn btn-soft btn-sm',
                    onClick: () => {
                      navSection = 'all';
                      paintAll();
                    },
                  },
                  tr('Ir a Mis proyectos', 'Go to My projects')
                )
              )
        )
      );
      return;
    }

    // -----------------------------------------------------------------------
    // VISTA PRINCIPAL: MIS PROYECTOS (Hero + Acceso rápido elegible + Bento + Tabla)
    // -----------------------------------------------------------------------
    const totalWords = projects.reduce((s, p) => s + Number(p.words || 0), 0);
    const curTarget = Number(curProj?.target_words || 0);
    const curGoalTxt = curTarget > 0 ? ` · 🎯 ${Math.min(100, Math.round((Number(curProj?.words || 0) / curTarget) * 100))}% de ${fmtNum(curTarget)}` : '';

    const heroCard = h(
      'section',
      { class: 'strata-hero-card', 'data-strata-hero': '1' },
      h(
        'div',
        { class: 'strata-hero-left' },
        h('span', { class: 'strata-hero-eyebrow' }, tr(`Hola, ${opName} · Proyecto .strata activo`, `Hello, ${opName} · Active .strata project`)),
        h('h1', { class: 'strata-hero-title' }, curProj ? curProj.title : tr('Crea tu primer archivo .strata', 'Create your first .strata file')),
        h(
          'p',
          { class: 'strata-hero-sub' },
          curProj
            ? `${curProj.file_name} · ${curProj.sheets_count || 1} ${tr('capítulos', 'chapters')} · ${fmtNum(curProj.words)} ${tr('palabras', 'words')}${curGoalTxt} · ${curProj.wiki_entities_count || 0} ${tr('fichas Wiki', 'Wiki entries')}`
            : tr('Cada archivo .strata gestiona su manuscrito por capas y su propia Wiki enciclopédica conectada.', 'Every .strata file manages its layered manuscript and its own connected encyclopedic Wiki.')
        ),
        h(
          'div',
          { class: 'strata-hero-actions' },
          curProj
            ? h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-primary btn-sm',
                  'data-strata-open-editor': '1',
                  onClick: () => void selectProject(curProj, { openEditor: true }),
                },
                iconSvg('edit', 14),
                h('span', null, tr('Continuar escribiendo', 'Continue writing'))
              )
            : h(
                'button',
                { type: 'button', class: 'btn btn-primary btn-sm', onClick: () => openNewProjectModal('blank') },
                iconSvg('plus', 14),
                h('span', null, tr('Crear proyecto .strata', 'Create .strata project'))
              ),
          curProj
            ? h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-soft btn-sm',
                  'data-strata-open-wiki': '1',
                  onClick: () => void selectProject(curProj, { openWiki: true }),
                },
                iconSvg('book', 14),
                h('span', null, tr('Abrir Wiki de este .strata', 'Open Wiki for this .strata'))
              )
            : null,
          curProj
            ? h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-ghost btn-sm',
                  'data-strata-hero-goal': '1',
                  onClick: () => openGoalModal(curProj),
                },
                iconSvg('target', 14),
                h('span', null, curTarget > 0 ? tr(`Meta: ${fmtNum(curTarget)}`, `Goal: ${fmtNum(curTarget)}`) : tr('Definir meta', 'Set goal'))
              )
            : null
        )
      ),
      h(
        'div',
        { class: 'strata-hero-badge-box' },
        h('div', { class: 'strata-hero-kpi' }, h('strong', { class: 'vnext-num' }, String(projects.length)), h('span', null, tr('Proyectos .strata', '.strata projects'))),
        h('div', { class: 'strata-hero-kpi' }, h('strong', { class: 'vnext-num' }, String(curProj?.wiki_entities_count ?? 0)), h('span', null, tr('Fichas Wiki', 'Wiki entries')))
      )
    );

    // Acceso rápido personalizable por el usuario
    const quickProjects = (() => {
      if (quickAccessPaths && quickAccessPaths.length > 0) {
        const picked = quickAccessPaths
          .map((fp) => projects.find((p) => p.file_path === fp))
          .filter(Boolean);
        if (picked.length > 0) return picked;
      }
      return projects.slice(0, 4);
    })();

    const quickAccessSection =
      projects.length > 0
        ? h(
            'section',
            { class: 'strata-drive-section', 'data-strata-quick-access': '1' },
            h(
              'div',
              { class: 'strata-sec-head' },
              h('h2', { class: 'strata-sec-title' }, tr('ACCESO RÁPIDO', 'QUICK ACCESS')),
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-ghost btn-xs',
                  'data-strata-qa-picker': '1',
                  onClick: () => openQuickAccessPickerModal(),
                },
                iconSvg('sliders', 12),
                h('span', null, tr('Elegir accesos', 'Customize'))
              )
            ),
            h('div', { class: 'strata-folders-grid' }, ...quickProjects.map((p) => buildFolderCard(p, curProj)))
          )
        : null;

    // Bento Analítica con metas editables en 1 clic
    const perfItems = [...projects].sort((a, b) => Number(b.words || 0) - Number(a.words || 0)).slice(0, 6);
    const maxPerfWords = Math.max(100, ...perfItems.map((p) => Number(p.words || 0)));
    const ringItems = quickProjects.slice(0, 4);
    const activeEntities = Array.isArray(store.activeCodex?.entities)
      ? store.activeCodex.entities.filter((e) => !e.deleted_at)
      : [];

    const bentoStatsSection =
      projects.length > 0
        ? h(
            'section',
            { class: 'strata-smart-bento', 'data-strata-smart-bento': '1' },
            h(
              'div',
              { class: 'strata-smart-card' },
              h(
                'div',
                { class: 'strata-smart-card-head' },
                h('h3', null, tr('Volumen por proyecto', 'Words by project')),
                h('span', { class: 'code-pill vnext-num' }, `${fmtNum(totalWords)} pal`)
              ),
              h(
                'div',
                { class: 'strata-perf-bars' },
                ...perfItems.map((p) => {
                  const pct = Math.max(8, Math.round((Number(p.words || 0) / maxPerfWords) * 100));
                  return h(
                    'button',
                    {
                      type: 'button',
                      class: `strata-perf-col${curProj?.file_path === p.file_path ? ' is-active' : ''}`,
                      title: `${p.title}: ${fmtNum(p.words)} palabras`,
                      onClick: () => void selectProject(p),
                    },
                    h('span', { class: 'strata-perf-val vnext-num' }, p.words >= 1000 ? `${(p.words / 1000).toFixed(1)}k` : String(p.words || 0)),
                    h('div', { class: 'strata-perf-track' }, h('div', { class: 'strata-perf-fill', style: { height: `${pct}%` } })),
                    h('span', { class: 'strata-perf-lbl' }, String(p.title || '').slice(0, 11))
                  );
                })
              )
            ),
            h(
              'div',
              { class: 'strata-smart-card' },
              h(
                'div',
                { class: 'strata-smart-card-head' },
                h('h3', null, tr('Metas por proyecto', 'Project goals')),
                h('span', { class: 'sub-hint' }, tr('Clic para editar meta', 'Click to edit goal'))
              ),
              h(
                'div',
                { class: 'strata-rings-grid' },
                ...ringItems.map((p) => {
                  const target = Number(p.target_words || 0) > 0 ? Number(p.target_words) : 5000;
                  const pct = Math.min(100, Math.round((Number(p.words || 0) / target) * 100));
                  return h(
                    'button',
                    {
                      type: 'button',
                      class: 'strata-ring-tile',
                      'data-strata-goal-ring': p.file_name,
                      title: tr(`Clic para cambiar meta · ${p.title}: ${fmtNum(p.words)} / ${fmtNum(target)} palabras`, `Click to set goal · ${p.title}: ${fmtNum(p.words)} / ${fmtNum(target)} words`),
                      onClick: () => openGoalModal(p),
                    },
                    buildRingSvg(pct, 62),
                    h('span', { class: 'strata-ring-name' }, p.title),
                    h('span', { class: 'strata-ring-sub vnext-num' }, `${fmtNum(p.words)} / ${fmtNum(target)}`)
                  );
                })
              )
            ),
            h(
              'div',
              { class: 'strata-smart-card' },
              h(
                'div',
                { class: 'strata-smart-card-head' },
                h('h3', null, tr('Wiki del .strata activo', 'Active .strata Wiki')),
                h('span', { class: 'code-pill vnext-num' }, String(curProj?.wiki_entities_count ?? activeEntities.length))
              ),
              curProj
                ? h(
                    'div',
                    { class: 'strata-wiki-preview-list' },
                    ...(store.activeCodex?.slug === curProj.codex_slug && activeEntities.length > 0
                      ? activeEntities.slice(0, 4).map((ent) =>
                          h(
                            'button',
                            {
                              type: 'button',
                              class: 'strata-wiki-preview-row',
                              onClick: () => window.__aegisNavigateToApp?.('strata', 'strata-wiki', { filePath: curProj.file_path, entityId: ent.id }),
                            },
                            h('span', { class: 'strata-wiki-preview-dot' }),
                            h('strong', null, ent.name),
                            h('span', { class: 'sub-hint' }, ent.category || ent.type || 'Ficha')
                          )
                        )
                      : [
                          h(
                            'p',
                            { class: 'sub-hint', style: { margin: '4px 0 8px' } },
                            tr(
                              `La Wiki exclusiva de "${curProj.title}" está lista. Abrila para crear personajes, lugares, conceptos y su grafo.`,
                              `The dedicated Wiki for "${curProj.title}" is ready. Open it to add characters, places, notes, and its relation graph.`
                            )
                          ),
                        ]),
                    h(
                      'button',
                      {
                        type: 'button',
                        class: 'btn btn-soft btn-sm',
                        style: { marginTop: 'auto', justifyContent: 'center' },
                        onClick: () => void selectProject(curProj, { openWiki: true }),
                      },
                      iconSvg('book', 13),
                      h('span', null, tr('Abrir Wiki completa →', 'Open full Wiki →'))
                    )
                  )
                : h('span', { class: 'sub-hint' }, tr('Seleccioná un proyecto .strata.', 'Select a .strata project.'))
            )
          )
        : null;

    const allFilesSection = h(
      'section',
      { class: 'strata-drive-section', 'data-strata-files-section': '1' },
      h(
        'div',
        { class: 'strata-sec-head' },
        h('h2', { class: 'strata-sec-title' }, tr('TODOS LOS ARCHIVOS .STRATA', 'ALL .STRATA FILES')),
        h('span', { class: 'code-pill vnext-num' }, String(projects.length))
      ),
      loading && projects.length === 0
        ? h('div', { class: 'strata-empty-box' }, tr('Cargando proyectos .strata…', 'Loading .strata projects…'))
        : projects.length === 0
          ? h(
              'div',
              { class: 'strata-empty-box' },
              h('p', null, tr('Todavía no tenés archivos .strata.', 'No .strata files yet.')),
              h('button', { type: 'button', class: 'btn btn-primary btn-sm', onClick: () => openNewProjectModal('blank') }, tr('+ Crear nuevo .strata', '+ Create new .strata'))
            )
          : filesViewMode === 'grid'
            ? h('div', { class: 'strata-folders-grid' }, ...projects.map((p) => buildFolderCard(p, curProj)))
            : buildFilesTable(projects, curProj)
    );

    contentHost.append(...[heroCard, quickAccessSection, bentoStatsSection, allFilesSection].filter(Boolean));
  };

  const paintAll = () => {
    paintSidebar();
    paintTopBarRight();
    paintContent();
  };

  paintAll();
  void refreshProjects();
}
