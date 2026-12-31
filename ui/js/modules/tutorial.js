/**
 * AEGIS + STRATA — Tutorial Interactivo Real Ampliado (~10 pasos prácticos por módulo)
 * Fondo sólido #0D121C, foco externo con 0px de solapamiento, selector rápido por bloque y salto vivo a Strata.
 */

import { clear, h, iconSvg } from '../dom.js';
import { callRunSubAppTutorial } from '../bridge-client.js';
import { dispatchAction, getAppLanguage, store } from '../state.js';
import { closeModal } from '../components/modal.js';
import { showToast } from '../components/toast.js';

const trText = (es, en) => (getAppLanguage() === 'en' ? en : es);

let _activeCleanup = null;

export function getTutorialTracks() {
  const uiLayout = store.config?.ui_prefs?.ui_layout || 'bento';
  const finLayout = String(store.commandState?.treasury?.layout_mode || 'bento').toLowerCase();

  const layoutMeta =
    uiLayout === 'dock'
      ? {
          badge: trText('Estructura: Dock Minimalista', 'Layout: Minimalist Dock'),
          navLabel: trText('Hub Dock', 'Dock Hub'),
          step1Title: trText('1. Apex Core Silver — Hub Dock Minimalista Redondeado', '1. Apex Core Silver — Rounded Minimalist Dock Hub'),
          step1Selector: '.hub-dock-ops-grid, [data-hub-dock-workspace], .floating-capsule-dock, .hub-os-home',
          step1Line1: trText('En Estructura Dock cambias entre módulos desde la cápsula flotante izquierda y trabajas sobre 4 mesas redondeadas en vivo: Agenda, Hábitos, Pulso Financiero y Cultura.', 'In Dock Layout you switch modules from the floating left capsule and operate directly inside 4 rounded capsules: Agenda, Habits, Financial Pulse & Culture.'),
          step1Line2: trText('Cero cajas repetidas: todo está diseñado con bordes circulares minimalistas para actuar al instante.', 'Zero duplicate launchers: sculpted in soft minimalist pills so every daily action takes one click.'),
          step2Nav: trText('Cápsula', 'Capsule'),
          step2Title: trText('2. Cabecera Cápsula & Barra Flotante de Módulos', '2. Capsule Header & Floating Dock Navigation'),
          step2Selector: '.hub-command-banner.is-dock-command, .floating-capsule-dock, .topbar-tutorial-btn',
          step2Line1: trText('Arriba tienes las 4 píldoras rápidas de Saldo, Enfoque, Entretenimiento y Nivel/Wiki sincronizadas en vivo.', 'At the top, 4 rounded live pills summarize Balance, Daily Focus, Entertainment, and Codex/RPG progress.'),
          step2Line2: trText('El Tutorial siempre sigue disponible en el botón Tutorial superior o desde tu Perfil.', 'Reopen this Tour anytime from the top Tutorial button or Settings.'),
        }
      : uiLayout === 'standard'
        ? {
            badge: trText('Estructura: Clásica Lateral', 'Layout: Classic Sidebar'),
            navLabel: trText('Hub Clásico', 'Classic Hub'),
            step1Title: trText('1. Apex Core Silver — Hub Clásico Operativo & Barra Lateral', '1. Apex Core Silver — Operational Classic Hub & Sidebar'),
            step1Selector: '.hub-classic-op-row, .hub-classic-agenda-card, #left-sidebar, .hub-os-home',
            step1Line1: trText('En Estructura Clásica tienes la Barra Lateral a la izquierda para cambiar de app y en el centro tu Estación de Foco 92x92, Pulso Financiero y Cronograma del Día.', 'In Classic Layout your permanent left sidebar switches apps while the center workspace pairs the 92x92 Focus Station, Financial Pulse, and Daily Schedule.'),
            step1Line2: trText('Los lanzadores no se duplican en cuadros extra: todo el centro está dedicado a ejecutar tu día.', 'No duplicated module tiles clutter the view — every card focuses cleanly on daily execution.'),
            step2Nav: trText('Panel Lat.', 'Side Rail'),
            step2Title: trText('2. Widgets Laterales (Hábitos, Códice & Ritmo) y Barra Superior', '2. Side Widgets (Habits, Codex & Momentum) & Topbar'),
            step2Selector: '.hub-classic-rail, .hub-classic-toolbar, .topbar-tutorial-btn',
            step2Line1: trText('A la derecha sigues tu Racha y Hábitos, Códice & Cultura con acceso rápido y tu curva de Ritmo Semanal.', 'On the right rail track Habits Streak, Codex & Culture quick jumps, and the Weekly Momentum wave.'),
            step2Line2: trText('Abre el Tutorial desde cualquier pantalla o tema mediante el botón Tutorial superior.', 'Launch this interactive Tour from any screen or theme using the topbar Tutorial button.'),
          }
        : {
            badge: trText('Estructura: Hub Apex', 'Layout: Apex Hub'),
            navLabel: trText('Hub Apex', 'Apex Hub'),
            step1Title: trText('1. Apex — Hub unificado y siempre vivo', '1. Apex — Unified Live Hub'),
            step1Selector: '[data-hub-carbon-grid="1"], [data-hub-balance-card="1"], [data-hub-apps-strip="1"]',
            step1Line1: trText('En el Hub tenés tu Saldo Total Actual con Cupo Diario, Meta con anillo, Tiempo de uso, accesos a los 5 módulos y la tabla de Agenda y Entretenimiento.', 'On the Hub you have your Current Total Balance with Daily Cap, Goal Ring, App Usage, shortcuts to all 5 modules, and your Schedule & Entertainment table.'),
            step1Line2: trText('Usá Ctrl+K en cualquier pantalla para buscar o cargar gastos y tareas rápido; Bento y Clásica viven dentro de cada módulo.', 'Use Ctrl+K anywhere for fast search or quick capture; Bento and Classic live inside each module.'),
            step2Nav: trText('Herramientas', 'Global tools'),
            step2Title: trText('2. Herramientas globales y 23 temas con onda radial', '2. Global tools & 23 themes with radial wave'),
            step2Selector: '[data-topbar-global-tools="1"], [data-topbar-theme-btn="1"], [data-topbar-search-btn="1"]',
            step2Line1: trText('Arriba tenés buscador rápido (Ctrl+K), Contactos, Modo Privacidad, selector de 23 temas y la píldora de fecha hacia el Calendario Unificado.', 'At the top you have quick search (Ctrl+K), Contacts, Privacy Mode, 23-theme selector, and the date pill opening the Unified Calendar.'),
            step2Line2: trText('Cada tema adapta toda la app (Hub, tarjetas, gráficos, scrollbars, Ajustes y Strata) con fluidez.', 'Every theme adapts the entire app (Hub, cards, charts, scrollbars, Settings, and Strata) smoothly.'),
          };

  const finModeLabel =
    finLayout === 'terminal'
      ? trText('Terminal Pro', 'Pro Terminal')
      : finLayout === 'executive'
        ? trText('Ejecutivo 2x2', 'Executive 2x2')
        : trText('Bento Visual', 'Visual Bento');

  return [
    {
      id: 'hub',
      label: trText('Hub Silver', 'Silver Hub'),
      layoutBadge: layoutMeta.badge,
      icon: 'crest-hub',
      color: '#38BDF8',
      steps: [
        {
          id: 'hub-grid',
          navLabel: layoutMeta.navLabel,
          title: layoutMeta.step1Title,
          selector: layoutMeta.step1Selector,
          navigate: () => window.__aegisNavigateHub?.(),
          line1: layoutMeta.step1Line1,
          line2: layoutMeta.step1Line2,
        },
        {
          id: 'hub-banner',
          navLabel: layoutMeta.step2Nav,
          title: layoutMeta.step2Title,
          selector: layoutMeta.step2Selector,
          navigate: () => window.__aegisNavigateHub?.(),
          line1: layoutMeta.step2Line1,
          line2: layoutMeta.step2Line2,
        },
        {
          id: 'hub-search',
          navLabel: trText('Ctrl+K', 'Ctrl+K'),
          title: trText('3. Búsqueda Global Ctrl + K y Privacidad', '3. Global Search Ctrl + K & Privacy'),
          selector: '.topbar-search-btn, [data-topbar-privacy-btn="1"]',
          navigate: () => window.__aegisNavigateHub?.(),
          line1: trText('Busca cualquier ficha Wiki, tarea o vista financiera con Ctrl+K, y oculta tus montos al instante desde el ícono de ojo.', 'Search any Wiki dossier, task, or finance view via Ctrl+K, and hide monetary amounts instantly with the eye toggle.'),
          line2: trText('Ideal para saltar directo entre pantallas sin navegar menú por menú.', 'The fastest way to jump directly between modules without clicking through menus.'),
        },
        {
          id: 'hub-theme',
          navLabel: trText('Temas', 'Themes'),
          title: trText('4. Selector Circular de Temas: Color, Oscuros y Claros', '4. Circular Theme Selector: Color, Dark & Light'),
          selector: '.topbar-theme-btn',
          navigate: () => window.__aegisNavigateHub?.(),
          line1: trText('Elige entre 20 temas (incluyendo Órbita Estelar, Victoriano, Retro 80s, Bosque y Claros) que cambian arquitectura, bordes, gráficos y Strata.', 'Choose across 20 themes (including Stellar Orbit, Victorian, 80s Retro, Forest & Light) that adapt architecture, charts, and Strata.'),
          line2: trText('Strata hereda automáticamente tu tema elegido en cuanto cambias de paleta.', 'Strata Studio automatically inherits your selected visual theme on switch.'),
        },
        {
          id: 'hub-help',
          navLabel: trText('Ayuda ?', 'Help ?'),
          title: trText('5. Ayudas Interactivas "?"', '5. Interactive "?" Help'),
          selector: '#topbar .fin-help-q-btn, .fin-help-q-btn',
          navigate: () => window.__aegisNavigateHub?.(),
          line1: trText('Acerca el cursor a cualquier "?" para abrir su guía y déjalo 1.2s para fijar la tarjeta.', 'Hover any "?" to reveal its guide and hold ~1.2s to pin the card in place.'),
          line2: trText('Pasa el mouse sobre las palabras resaltadas dentro de la ayuda para abrir conceptos encadenados.', 'Hover highlighted keywords inside a tooltip to chain nested definitions beside it.'),
        },
        {
          id: 'hub-profile',
          navLabel: trText('Perfil', 'Profile'),
          title: trText('6. Perfil y Vitrina de Logros estilo Videojuego', '6. Profile & Game-Style Trophy Showcase'),
          selector: '[data-profile-trigger], .topbar-profile-btn',
          navigate: () => window.__aegisNavigateHub?.(),
          line1: trText('Abre tu perfil para ver tu rango de coleccionista, trofeos Mítico/Épico/Raro/Común y próximo logro en mira.', 'Open your Profile for collector rank, Mythic/Epic/Rare/Common trophy counters & Next Unlock spotlight.'),
          line2: trText('Usa Editar dentro del modal para recortar avatar o banner en alta nitidez sin errores.', 'Click Edit inside the dialog to crop avatar or banner cleanly without broken links.'),
        },
        {
          id: 'hub-layout',
          navLabel: trText('Estructura', 'Layout'),
          title: trText('6b. Selector 3D de Estructura (Bento / Dock / Clásica)', '6b. 3D Layout Switcher (Bento / Dock / Classic)'),
          selector: '#ui-layout-switch, [data-ui-layout-switch]',
          navigate: () => window.__aegisNavigateHub?.(),
          line1: trText('Cambia mediante los íconos 3D entre Bento OS, Dock lateral flotante (con mesa operativa en el Hub) o barra Clásica.', 'Click the 3D layout icons to toggle Bento OS, Floating Dock (with Live Hub workspace), or Classic sidebar.'),
          line2: trText('Todas las sub-vistas de cada módulo se muestran de forma directa sin ocultar pestañas.', 'All module sub-views remain directly selectable with zero hidden overflow menus.'),
        },
        {
          id: 'hub-strata',
          navLabel: trText('Strata', 'Strata'),
          title: trText('7. Escritorio Editorial Strata (Ctrl+Tab)', '7. Built-in Strata Editorial Studio (Ctrl+Tab)'),
          selector: '[data-app-id="strata"], .hub-strata-cta, .hub-primary-modules-grid',
          navigate: () => window.__aegisNavigateHub?.(),
          line1: trText('Abre Strata con sus 3 tarjetas simétricas superiores (Obra, Racha, Pulso Semanal) y barra horizontal de captura.', 'Launch Strata with its 3 symmetric top cards (Resume, Streak, Weekly Pulse) and wide quick-capture bar.'),
          line2: trText('Presiona Ctrl + Tab en cualquier momento para alternar al instante entre Apex y Strata.', 'Press Ctrl + Tab anytime to switch instantaneously between Apex and Strata.'),
        },
        {
          id: 'hub-account',
          navLabel: trText('Ajustes', 'Settings'),
          title: trText('8. Estudio Visual, Temas y Nube', '8. Visual Studio, Themes & Cloud'),
          selector: '[data-settings-themes-split], .sao-theme-selector, .settings-nav-pills',
          navigate: () => window.__aegisOpenSettings?.({ section: 'appearance' }),
          line1: trText('Explora el selector circular de temas por categorías (Color, Oscuros, Claros), crea respaldos ZIP o sincroniza en la Nube sin perder tu progreso local.', 'Explore the circular theme selector by category (Color, Dark, Light), create ZIP backups, or sync with Cloud without losing local guest progress.'),
          line2: trText('Si trabajaste sin iniciar sesión, al loguearte puedes importar todo tu avance local (Finanzas, Wiki y Strata) en 1 clic.', 'If you worked before signing in, logging in lets you adopt all local progress (Finances, Wiki & Strata) in 1 click.'),
        },
      ],
    },
    {
      id: 'growth',
      label: trText('Desarrollo', 'Growth'),
      icon: 'crest-growth',
      color: '#34D399',
      steps: [
        {
          id: 'growth-new',
          navLabel: trText('1. Crear', '1. Create'),
          title: trText('1. Botón "+ Nueva tarea" (Hoy & Enfoque)', '1. "+ New task" (Today & Focus)'),
          selector: '[data-agenda-new-btn], .agenda-card-shell',
          navigate: () => window.__aegisNavigateToApp?.('growth', 'command'),
          line1: trText('Crea tareas diarias o metas semanales desde Hoy & Enfoque con área de foco y prioridad.', 'Create daily tasks or weekly goals inside Today & Focus with area and priority tags.'),
          line2: trText('Para rutinas recurrentes usa "+ Nuevo hábito" en la barra superior o en Hábitos & Gráficos.', 'For recurring routines use "+ New habit" in the top bar or inside Habits & Charts.'),
        },
        {
          id: 'growth-tabs',
          navLabel: trText('2. Vistas', '2. Views'),
          title: trText('2. Hoy, Enfoque Semanal y Bloques Plegables', '2. Today, Weekly Focus & Foldables'),
          selector: '.agenda-header-row2, .agenda-card-shell',
          navigate: () => window.__aegisNavigateToApp?.('growth', 'command'),
          line1: trText('En Hoy & Enfoque gestionas tus tareas diarias y metas de la semana sin mezclar los formularios de hábitos.', 'Inside Today & Focus, manage daily tasks and weekly goals cleanly without mixing habit forms.'),
          line2: trText('Al completar una tarea se marca con aviso para deshacer rápidamente ante cualquier toque accidental.', 'Checking off tasks includes instant undo toast protection.'),
        },
        {
          id: 'growth-foldables',
          navLabel: trText('Plegar', 'Fold'),
          title: trText('2b. Bloques Plegables en su Lugar', '2b. In-Place Foldable Panels'),
          selector: '[data-growth-fold-btn], .growth-foldable-bar, .agenda-card-shell',
          navigate: () => window.__aegisNavigateToApp?.('growth', 'command'),
          line1: trText('Pulsa el botón Plegar en cualquier bloque (Agenda, Hábitos, Enfoque o Espacios) para despejar la pantalla.', 'Click Fold on any block (Agenda, Habits, Focus Timer, or Workspaces) to keep your view clean.'),
          line2: trText('El bloque se repliega ahí mismo mostrando solo su barra de título para reabrirlo con 1 clic.', 'Each folded panel collapses cleanly into its own title bar right in place until reopened.'),
        },
        {
          id: 'growth-guide',
          navLabel: trText('3. Guía', '3. Guide'),
          title: trText('3. Buscador "Guía de áreas"', '3. Smart "Area Guide" Helper'),
          selector: '[data-agenda-guide-btn], .agenda-header-row1-left',
          navigate: () => window.__aegisNavigateToApp?.('growth', 'command'),
          line1: trText('¿Dudas dónde clasificar algo (ej. preparar diapositivas o entrenar)? Abre la Guía de áreas.', 'Unsure which area fits a task like slides or training? Open the interactive Area Guide.'),
          line2: trText('Escribe tu actividad y te recomienda el área ideal con ejemplos reales.', 'Type your activity to highlight the best matching area with concrete examples.'),
        },
        {
          id: 'growth-batch',
          navLabel: trText('4. Lote', '4. Batch'),
          title: trText('4. Selección Múltiple y Limpieza', '4. Multi-Select & Cleanup'),
          selector: '[data-agenda-multiselect-toggle], .agenda-header-row2-right, .agenda-card-shell',
          navigate: () => window.__aegisNavigateToApp?.('growth', 'command'),
          line1: trText('Activa Selección múltiple cuando necesites completar o archivar varias tareas juntas.', 'Enable Multi-select whenever you want to batch-complete or clean multiple items.'),
          line2: trText('Mientras está apagado, la lista se mantiene despejada para lectura rápida.', 'When toggled off, the agenda stays uncluttered for fast scanning.'),
        },
        {
          id: 'growth-habits',
          navLabel: trText('5. Hábitos', '5. Habits'),
          title: trText('5. Hábitos Exclusivos, Categorías y Gráficos', '5. Dedicated Habits, Categories & Charts'),
          selector: '[data-habits-window], [data-habits-14d-chart], .habit-week-card',
          navigate: async () => {
            window.__aegisNavigateToApp?.('growth', 'habits');
            await new Promise((r) => window.setTimeout(r, 50));
          },
          line1: trText('Crea hábitos desde su propio modal con categorías dedicadas (Salud, Mente, Productividad o personalizadas), frecuencia y horario.', 'Create habits from their own dedicated modal with custom habit categories, frequency, and time of day.'),
          line2: trText('Visualiza tu tendencia de 14 días, avance por área y matriz semanal interactiva.', 'Inspect your 14-day consistency trend, area balance, and interactive weekly checklist.'),
        },
        {
          id: 'growth-contacts',
          navLabel: trText('5b. Contactos', '5b. Contacts'),
          title: trText('5b. Contactos Clave y Cumpleaños al Calendario', '5b. Key Contacts & Auto-Synced Birthdays'),
          selector: '[data-contacts-view], [data-contacts-cat-tabs], .visual-section-card',
          navigate: async () => {
            window.__aegisNavigateToApp?.('growth', 'growth-contacts');
            await new Promise((r) => window.setTimeout(r, 50));
          },
          line1: trText('Organiza amigos, socios y contactos clave con pestañas por categoría que puedes crear libremente.', 'Organize friends, partners, and key contacts using switchable user-created category tabs.'),
          line2: trText('Cada cumpleaños guardado se registra automáticamente en tu Calendario con cuenta regresiva.', 'Saved birthdays automatically appear on your monthly Calendar with countdown alerts.'),
        },
        {
          id: 'growth-pomo',
          navLabel: trText('6. Enfoque', '6. Focus'),
          title: trText('6. Temporizador de Foco (Pomodoro)', '6. Deep Focus Timer'),
          selector: '.focus-pomodoro-card, .day-panel-right',
          navigate: () => window.__aegisNavigateToApp?.('growth', 'command'),
          line1: trText('Asocia un bloque de concentración cronometrado a cualquier objetivo pendiente.', 'Pair a timed deep-work Pomodoro sprint directly with any active task.'),
          line2: trText('Registra tus minutos reales de concentración sin depender de apps externas.', 'Logs your focused minutes without leaving AEGIS.'),
        },
        {
          id: 'growth-areas',
          navLabel: trText('7. Áreas', '7. Areas'),
          title: trText('7. Filtro Rápido por Áreas', '7. Clickable Area Filters'),
          selector: '.attr-visual-grid, .day-panel-right',
          navigate: () => window.__aegisNavigateToApp?.('growth', 'command'),
          line1: trText('Haz clic en cualquiera de las 6 tarjetas para filtrar la agenda al instante por esa dimensión.', 'Click any of the 6 area cards to filter your task list by that life pillar.'),
          line2: trText('Equilibra tu progreso visual en el hexágono lateral sin esfuerzo.', 'Track balance across all 6 dimensions on the radar hexagon.'),
        },
        {
          id: 'growth-cal',
          navLabel: trText('8. Agenda', '8. Schedule'),
          title: trText('8. Agenda Rápida en Calendario', '8. Inline Calendar Scheduler'),
          selector: '[data-cal-agenda-quick], .growth-cal-detail',
          navigate: () => window.__aegisNavigateToApp?.('growth', 'calendar'),
          line1: trText('Haz clic en cualquier fecha del mes y agenda eventos con hora exacta desde aquí.', 'Pick any day on the monthly grid and schedule timed events right here.'),
          line2: trText('Muestra sincronizados tus hábitos cumplidos, fechas límite y citas guardadas.', 'Shows daily habit logs, goal deadlines, and saved calendar events together.'),
        },
        {
          id: 'growth-media-note',
          navLabel: trText('8b. Entretenimiento', '8b. Entertainment'),
          title: trText('8b. Nuevo Módulo Independiente: Entretenimiento', '8b. New Standalone Module: Entertainment'),
          selector: '.media-tracker-header, [data-media-tracker], .media-charts-section',
          navigate: () => window.__aegisNavigateToApp?.('entertainment', 'entertainment-media'),
          line1: trText('Entretenimiento ahora tiene su propio módulo y planeta en el Hub, separado de Desarrollo Personal para mantener tu agenda laboral y tu tiempo libre limpios.', 'Entertainment now lives in its own standalone module and Hub planet, separated from Personal Growth.'),
          line2: trText('Incluye pósters amplios, películas, series, anime, videojuegos, libros y gráficos animados en vivo.', 'Includes large cover posters for movies, series, anime, video games, books, and live animated charts.'),
        },
        {
          id: 'growth-tree-add',
          navLabel: trText('9. Árbol +', '9. Tree +'),
          title: trText('9. Crear Nodos y Conectar Pasos en el Árbol', '9. Create Nodes & Link Steps in Tree'),
          selector: '[data-tree-new-node], .tree-node-slim, .tree-toolbar',
          navigate: () => window.__aegisNavigateToApp?.('growth', 'missions'),
          line1: trText('Pulsa "+" arriba de una rama para crear una meta o el "+" debajo de una tarjeta para encadenar su siguiente paso.', 'Click "+" on a branch header or beneath a card to link sequential milestones.'),
          line2: trText('Las flechas muestran de qué objetivo previo depende cada tarjeta.', 'Arrows show which prerequisite each goal builds upon.'),
        },
        {
          id: 'growth-tree-steps',
          navLabel: trText('10. Sub-pasos', '10. Steps'),
          title: trText('10. Tildar Sub-pasos Directo en la Tarjeta', '10. Tick Sub-steps Inline on Cards'),
          selector: '.tree-node-steps-list, .tree-node-slim, .tree-canvas-wrap, .tree-toolbar',
          navigate: () => window.__aegisNavigateToApp?.('growth', 'missions'),
          line1: trText('Marca las casillas de cada sub-paso directo sobre la tarjeta sin abrir ventanas extra.', 'Check off sub-steps right inside each compact goal card without extra dialogs.'),
          line2: trText('La barra inferior calcula automáticamente tu porcentaje completado.', 'The bottom progress bar updates automatically as you check steps off.'),
        },
        {
          id: 'growth-tree-colors',
          navLabel: trText('11. Colores', '11. Colors'),
          title: trText('11. Colores Propios de Sub-rama y Flechas', '11. Sub-branch Colors & Arrows'),
          selector: '.tree-node-slim, .tree-branch-header, .tree-toolbar',
          navigate: () => window.__aegisNavigateToApp?.('growth', 'missions'),
          line1: trText('Haz clic en una tarjeta para abrir su detalle y elegir un color propio para esa sub-rama.', 'Click any card to open its popover and assign a custom color to that sub-branch.'),
          line2: trText('Todas las flechas y tarjetas descendientes heredan ese color para distinguir caminos.', 'Downstream arrows and child steps inherit that color to clarify paths.'),
        },
        {
          id: 'growth-tree-branches',
          navLabel: trText('12. Ramas', '12. Branches'),
          title: trText('12. Crear Árboles y Columnas de Rama', '12. Create Trees & Branch Columns'),
          selector: '.tree-topbar-left, .tree-topbar',
          navigate: () => window.__aegisNavigateToApp?.('growth', 'missions'),
          line1: trText('Crea varios árboles independientes (ej. Idiomas, Carrera, Proyecto) y agrega columnas de Rama.', 'Maintain multiple independent goal trees and add custom Branch columns anytime.'),
          line2: trText('Puedes renombrar o editar cada columna con su color e ícono desde su cabecera.', 'Rename or style any branch column right from its header controls.'),
        },
        {
          id: 'growth-tree-phases',
          navLabel: trText('13. Fases', '13. Phases'),
          title: trText('13. Filtrar y Editar Fases / Niveles', '13. Filter & Edit Tree Phases'),
          selector: '.tree-era-pills, .tree-topbar',
          navigate: () => window.__aegisNavigateToApp?.('growth', 'missions'),
          line1: trText('Organiza tu avance por etapas (Fundamentos, Desarrollo, Consolidación, Dominio) usando estas píldoras.', 'Organize progress by tiers (Foundations, Development, Mastery) via these pills.'),
          line2: trText('Personaliza los nombres de cada fase desde el botón Fases en la barra superior.', 'Customize phase names from the Phases button in the top bar.'),
        },
        {
          id: 'growth-tree-tools',
          navLabel: trText('14. Vista', '14. Layout'),
          title: trText('14. Orientación Vertical/Horizontal y Plantillas', '14. Orientation, Reorder & Templates'),
          selector: '.tree-topbar-right, .tree-topbar',
          navigate: () => window.__aegisNavigateToApp?.('growth', 'missions'),
          line1: trText('Alterna orientación Vertical u Horizontal, haz zoom, reordena ramas o carga Plantillas listas.', 'Switch Vertical/Horizontal view, zoom cleanly, reorder branches, or load Templates.'),
          line2: trText('Cada plantilla crea un árbol completo en segundos sin tocar tus proyectos actuales.', 'Templates build a ready-to-use tree in seconds without altering existing ones.'),
        },
      ],
    },
    {
      id: 'finance',
      label: trText('Finanzas', 'Finance'),
      icon: 'crest-finance',
      color: '#FBBF24',
      steps: [
        {
          id: 'fin-level',
          navLabel: trText('1. Perfil', '1. Profile'),
          title: trText('1. Perfil Estudiante / Profesional y Personalizar Vista', '1. Student / Professional Profile & Customize View'),
          selector: '[data-customize-fin-view-btn], [data-active-finance-profile], .fin-bento-top-controls',
          navigate: () => window.__aegisNavigateToApp?.('finance', 'wallet'),
          line1: trText('Cambiá entre Perfil Estudiante o Profesional y presets (Esencial, Medio, Avanzado) desde "Personalizar vista" o tu Perfil.', 'Switch between Student or Professional profiles and detail presets (Essential, Balanced, Advanced) inside "Customize view" or Profile.'),
          line2: trText('Alternar perfil o nivel nunca borra tus datos: si hay activos ocultos verás la píldora "+N activos ocultos — Ver".', 'Switching profile or level never deletes data: hidden loans/investments show a discrete "+N hidden active — View" pill.'),
        },
        {
          id: 'fin-layout',
          navLabel: trText('2. Panel', '2. Dashboard'),
          title: trText('2. Panel Financiero Bento, Patrimonio Neto y Tope Diario', '2. Bento Dashboard, Real Net Worth & Safe Daily Cap'),
          selector: '[data-daily-safe-cap], [data-fin-networth-strip], .fin-excel-formula-banner, [data-fin-bento-dashboard]',
          navigate: () => window.__aegisNavigateToApp?.('finance', 'wallet'),
          line1: trText('Calculá "¿Cuánto puedo gastar hoy?" considerando ingresos fijos y compromisos reales del ciclo (Semanal, Quincenal, Fin de mes o Cobro).', 'Check "How much can I spend today?" factoring scheduled fixed income and cycle bills (Weekly, Biweekly, Month-end, or Payday).'),
          line2: trText('Tu Patrimonio Neto Real descuenta automáticamente tus deudas y muestra píldoras rápidas hacia Deudas y Boletas Pendientes + exportación Excel (.xlsx).', 'Your Real Net Worth subtracts unpaid debts with instant shortcut pills to Debts & Pending Bills plus 1-click Excel (.xlsx) export.'),
        },
        {
          id: 'fin-wallets',
          navLabel: trText('3. Diezmo', '3. Tithe'),
          title: trText('3. Perfiles, Mercado Pago Rendimientos e Iglesia / Diezmo (Bruto vs. Neto)', '3. Profiles, Wallet Yields & Church / Tithe (Gross vs. Net)'),
          selector: '[data-church-tithe-basis-bar], [data-fin-goto-tab], .fin-hero-main',
          navigate: () => window.__aegisNavigateToApp?.('finance', 'wallet'),
          line1: trText('Activá Modo Religioso para llevar Apartado vs. Entregado y elegir en Iglesia y Diezmo si el 10% se calcula sobre Neto o Bruto para Sueldo, Fijos y Variables.', 'Enable Religious Mode to separate Reserved vs. Delivered and toggle Gross vs. Net 10% basis independently for Salary, Fixed, and Variable inflows.'),
          line2: trText('Configurá TFA/rendimientos automáticos en tus billeteras remuneradas (ej. Mercado Pago) con estimación diaria y mensual.', 'Configure annual yields (TNA) on interest-bearing wallets (e.g. Mercado Pago) for live daily and monthly yield previews.'),
        },
        {
          id: 'fin-newtx',
          navLabel: trText('4. Anotar', '4. Entry'),
          title: trText('4. "+ Movimiento" Rápido, Categorías Colapsables y Deshacer (5s)', '4. Fast "+ Entry", Grouped Categories & 5s Undo'),
          selector: '[data-fin-adjust-balance], [data-fin-new-tx], [data-fin-panel-id="wallet_ledger"]',
          navigate: () => window.__aegisNavigateToApp?.('finance', 'movements'),
          line1: trText('Los Movimientos del Mes ahora se agrupan por categoría (clic para desplegar el detalle sin saturar la pantalla), con scroll táctil horizontal fluido en pantallas chicas.', 'Monthly Movements group cleanly by category (click any row to expand details) with smooth horizontal touchpad scroll on compact screens.'),
          line2: trText('Al borrar un movimiento o saldar una cuenta disponés de 5 segundos de "Deshacer" real desde el aviso inferior.', 'Deleting a transaction or settling an obligation offers a real 5-second "Undo" button in the toast.'),
        },
        {
          id: 'fin-ledger',
          navLabel: trText('5. Vaquita', '5. Split Bill'),
          title: trText('5. "Me deben / Debo" y Vaquita Bidireccional (Pagué yo / Pagó otro)', '5. "Owed / I Owe" & Bidirectional Split Bill'),
          selector: '[data-movements-view-selector], [data-shared-debts-card], [data-fin-panel-id="wallet_ledger"]',
          navigate: () => window.__aegisNavigateToApp?.('finance', 'movements'),
          line1: trText('Usá las 4 sub-vistas de Movimientos (Movimientos y Cuentas, Sueldo y Caja, Calendario, Tarjetas y Fijos) mediante la sub-barra de íconos 3D.', 'Switch across all 4 Movements views (Accounts & Ledger, Salary & Cashflow, Calendar, Cards & Fixed) using the 3D icon sub-bar.'),
          line2: trText('En "Dividir cuenta (Vaquita)" elegí si pagaste vos ("Me deben" por las partes ajenas) o si pagó un amigo ("Debo" por tu parte) sin duplicar gastos.', 'In Split Bill, pick whether you paid ("Owed to me") or someone else covered it ("I owe") cleanly without double-counting expenses.'),
        },
        {
          id: 'fin-payslip',
          navLabel: trText('6. Sueldo', '6. Salary'),
          title: trText('6. Sueldo e Ingresos (Valor Hora, SAC y Simulador)', '6. Salary & Income (Hourly Rate, Bonus & Raise)'),
          minFinLevel: 'medium',
          selector: '[data-salary-income-hub], [data-salary-open-payslip], [data-open-payslip-calc]',
          navigate: () => window.__aegisNavigateToApp?.('finance', 'movements', { movementsTab: 'salary' }),
          line1: trText('Actualizá tu sueldo mes a mes, calculá el Valor de tu Hora de Trabajo y simulá aumentos (+X%) con gráficos animados.', 'Update salary monthly, calculate your Hourly Work Rate, and simulate raises (+X%) with animated charts.'),
          line2: trText('Si activás Actividad Variable en tu Perfil, aquí también vive tu Caja Diaria (Uber, Kiosco, Freelance).', 'Enable Variable Income in Profile to also access Daily Cashflow right here.'),
        },
        {
          id: 'fin-recurring',
          navLabel: trText('7. Fijos', '7. Fixed'),
          title: trText('7. Ingresos Fijos Separados, Gastos Fijos y Edición en Modal', '7. Separate Fixed Income, Fixed Bills & Modal Editing'),
          minFinLevel: 'medium',
          selector: '[data-fin-panel-id="wallet_recurring"], [data-fin-section="wallet_recurring"]',
          navigate: () => window.__aegisNavigateToApp?.('finance', 'movements', { movementsTab: 'cards' }),
          line1: trText('Tus Ingresos Fijos se muestran en su propio bloque separado de los Gastos Fijos, con edición directa en modal limpio sin saltos de pantalla.', 'Fixed Income sits in its own dedicated block separated from Fixed Expenses, with instant modal editing and zero scroll jumps.'),
          line2: trText('También podés registrar un Bruto opcional para ingresos fijos si querés calcular el Diezmo sobre Bruto.', 'Optionally specify a Gross amount on fixed incomes when computing Tithe on Gross basis.'),
        },
        {
          id: 'fin-installments',
          navLabel: trText('8. Cuotas', '8. Plans'),
          title: trText('8. Compras en Cuotas dentro de Deudas y Préstamos', '8. Installment Purchases inside Debts & Loans'),
          minFinLevel: 'medium',
          selector: '[data-fin-panel-id="wallet_installments"], [data-obligations-subtab="debts"]',
          navigate: () => window.__aegisNavigateToApp?.('finance', 'obligations', { obligationsTab: 'debts' }),
          line1: trText('Centralizada dentro de "Pagos, Deudas e Inv. → Deudas y Préstamos" sin repetirse en Movimientos.', 'Centralized inside "Bills, Debts & Inv. → Debts & Loans" without duplicating inside Movements.'),
          line2: trText('Se suma a la curva de extinción de deuda a 12 meses y al impacto porcentual sobre tu ingreso laboral.', 'Feeds into your 12-month debt payoff curve and % share of labor income.'),
        },
        {
          id: 'fin-cards',
          navLabel: trText('9. Tarjetas', '9. Cards'),
          title: trText('9. Control y Cupo de Tarjetas de Crédito', '9. Credit Card Limits & Usage'),
          minFinLevel: 'medium',
          selector: '[data-credit-cards-control], [data-fin-panel-id="wallet_credit_cards"]',
          navigate: () => window.__aegisNavigateToApp?.('finance', 'movements'),
          line1: trText('Visualiza el cupo total, consumido, cuotas futuras retenidas y disponible real de cada tarjeta.', 'Track total limit, consumed balance, pending installments, and true available credit per card.'),
          line2: trText('Recibe alertas si el consumo supera el umbral saludable antes del cierre.', 'Shows utilization alerts before your statement closes.'),
        },
        {
          id: 'fin-investments',
          navLabel: trText('10. Ahorro', '10. Invest'),
          title: trText('10. Inversiones y Ahorro (Sub-barra 3D)', '10. Investments & Savings (3D Sub-Bar)'),
          minFinLevel: 'high',
          selector: '[data-fin-panel-id="wallet_investments"], [data-obligations-subtab="investments"]',
          navigate: () => window.__aegisNavigateToApp?.('finance', 'obligations', { obligationsTab: 'investments' }),
          line1: trText('Abre el tercer ícono 3D de "Pagos, Deudas e Inv." para gestionar Plazo Fijo, CEDEARs, FCI y Cripto con gráficos propios.', 'Open the third 3D icon in "Bills, Debts & Inv." to track Term Deposits, CEDEARs, Funds & Crypto with dedicated charts.'),
          line2: trText('Compara Capital Invertido vs. Valuación Actual y suma tu portafolio al Patrimonio Total.', 'Compare Invested Capital vs. Current Value and include your portfolio in Total Net Worth.'),
        },
        {
          id: 'fin-budget',
          navLabel: trText('11. 50/30/20', '11. 50/30/20'),
          title: trText('11. Presupuestos y Regla 50/30/20', '11. Budgets & 50/30/20 Rule'),
          minFinLevel: 'medium',
          selector: '[data-budget-503020-btn], [data-budget-rule-panel], [data-budget-adjust-inflation]',
          navigate: () => window.__aegisNavigateToApp?.('finance', 'budget'),
          line1: trText('Aplica la regla 50% Necesidades / 30% Deseos / 20% Ahorro sobre tus ingresos del mes en 1 clic.', 'Apply the 50% Needs / 30% Wants / 20% Savings rule across your monthly income in 1 click.'),
          line2: trText('Visualiza barras en vivo por bloque, semáforo de ritmo diario y ajuste directo por inflación.', 'See live bucket progress bars, daily spending pace, and direct CPI indexing.'),
        },
        {
          id: 'fin-sim',
          navLabel: trText('12. Simulador', '12. Simulator'),
          title: trText('12. Metas de Ahorro y Simulador', '12. Savings Goals & Simulator'),
          minFinLevel: 'medium',
          selector: '.goal-sim-card .fin-form-grid, .goal-sim-card',
          navigate: () => window.__aegisNavigateToApp?.('finance', 'budget'),
          line1: trText('Compara en cuántos meses alcanzas una meta ahorrando quieto vs invirtiendo con rendimiento anual.', 'Compare how many months a goal takes via cash saving vs annual yield compounding.'),
          line2: trText('Puedes convertir el resultado en una Meta real con 1 clic.', 'Turn any simulation directly into a tracked Savings Goal in 1 click.'),
        },
        {
          id: 'fin-cal',
          navLabel: trText('13. Calendario', '13. Calendar'),
          title: trText('13. Calendario Financiero (Sub-barra 3D de Movimientos)', '13. Financial Payment Calendar (Movements 3D Sub-Bar)'),
          selector: '.fin-cal-shell > :first-child, .fin-cal-layout > :first-child, .fin-cal-shell',
          navigate: () => window.__aegisNavigateToApp?.('finance', 'movements', { movementsTab: 'calendar' }),
          line1: trText('Visualiza día por día tus cobros, gastos fijos, cuotas y vencimientos de boletas en un calendario real.', 'Inspect day-by-day inflows, recurring bills, installments, and due dates on one calendar.'),
          line2: trText('Anticipa días pesados antes de quedarte corto de liquidez.', 'Spot heavy outflow dates early before cash gets tight.'),
        },
        {
          id: 'fin-obligations',
          navLabel: trText('14. Pagos', '14. Bills'),
          title: trText('14. Pagos, Deudas e Inv. — Sub-barra 3D', '14. Bills, Debts & Inv. — 3D Sub-Bar'),
          minFinLevel: 'medium',
          selector: '[data-obligations-3d-subnav], .fin-obligations-grid > :first-child, .fin-obligations-grid',
          navigate: () => window.__aegisNavigateToApp?.('finance', 'obligations', { obligationsTab: 'bills' }),
          line1: trText('Usa los 3 íconos 3D centrados para cambiar entre Impuestos y Servicios, Deudas y Préstamos, e Inversiones y Ahorro.', 'Use the 3 centered 3D icons to switch cleanly between Taxes & Utilities, Debts & Loans, and Investments & Savings.'),
          line2: trText('Registra boletas con alertas de vencimiento y filtros rápidos para Pendientes, Pagadas o Terminadas.', 'Track bills with due alerts and instant filters for Pending, Paid, or Completed items.'),
        },
        {
          id: 'fin-loans',
          navLabel: trText('15. Préstamos', '15. Loans'),
          title: trText('15. Deudas c/ Cuotas, Sin Cuotas (Libre) e Hipotecario UVA', '15. Loans, No-Installment Flexible Debt & UVA Mortgages'),
          minFinLevel: 'medium',
          selector: '[data-loans-section], [data-debts-overview], [data-fin-panel-id="obl_loans"]',
          navigate: () => window.__aegisNavigateToApp?.('finance', 'obligations', { obligationsTab: 'debts' }),
          line1: trText('Elegí Bancario/Personal (Francés, Alemán o Americano con botón "?" explicativo), Hipotecario UVA (BCRA), Plan Auto o "Sin cuotas / Pagar libre".', 'Choose Personal/Bank (with "?" guides on French/German/American), UVA Mortgage (BCRA), Auto Plan, or "Flexible / No Installments" paid anytime.'),
          line2: trText('Visualizá KPIs y gráficos mejorados (Pagado vs. Pendiente por deuda + curva de liberación 12m) y registrá abonos parciales al instante.', 'Inspect upgraded KPIs and charts (Paid vs. Remaining per debt + 12-month relief curve) and record flexible partial payments anytime.'),
        },
        {
          id: 'fin-bi',
          navLabel: trText('16. BI', '16. BI'),
          title: trText('16. BI Personal — Diagnóstico en 3 Frases y Gráficos', '16. Personal BI — 3-Sentence Diagnosis & Charts'),
          minFinLevel: 'high',
          selector: '[data-bi-3-sentences], .fin-bi-subtabs, [data-bi-charts-grid] > :first-child',
          navigate: () => window.__aegisNavigateToApp?.('finance', 'wallet', { walletTab: 'bi' }),
          line1: trText('Accedé desde la sub-barra 3D de Panel Financiero: leé tu Diagnóstico en 3 frases claras y explorá donuts, Burn-Rate, Pareto y Evolución Patrimonial.', 'Switch via the Finance Dashboard 3D sub-bar to read your 3-sentence diagnosis and explore category donuts, Burn Rate, Pareto & Net Worth.'),
          line2: trText('Cada gráfico cuenta con botón "?" interactivo y vista Ampliar con tarjetas de detalle.', 'Every chart includes an interactive "?" guide button and Expand modal with summary stats.'),
        },
        {
          id: 'fin-ipc',
          navLabel: trText('17. IPC / USD', '17. CPI / USD'),
          title: trText('17. Inflación (IPC) y Dólar en Vivo (Sub-barra 3D)', '17. Inflation (CPI) & Live USD (3D Sub-Bar)'),
          minFinLevel: 'high',
          selector: '[data-fin-3d-subnav="inflation"], .inf-calc-results, [data-dollar-hub]',
          navigate: () => window.__aegisNavigateToApp?.('finance', 'inflation', { inflationTab: 'ipc' }),
          line1: trText('Alterna con la sub-barra 3D entre Inflación (IPC por sector) y Dólar (Blue, MEP, Oficial, Tarjeta, Sueldo en USD y comparador MEP vs. Tarjeta).', 'Switch via the 3D sub-bar between Inflation (sector CPI) and USD (Blue, MEP, Official, Card, Net Salary in USD & MEP vs. Card advisor).'),
          line2: trText('Todos los datos se consultan vía backend seguro con caché local offline.', 'All quotes fetch safely via backend with automatic local offline cache.'),
        },
      ],
    },
    {
      id: 'entertainment',
      label: trText('Entretenimiento', 'Entertainment'),
      icon: 'film',
      color: '#C084FC',
      steps: [
        {
          id: 'ent-catalog',
          navLabel: trText('1. Catálogo', '1. Catalog'),
          title: trText('1. Catálogo Unificado (Lista ordenable + Tarjetas)', '1. Unified Catalog (Sortable List + Cards)'),
          selector: '[data-media-subcat-bar="1"], [data-media-list-view="1"], [data-media-add-btn="1"]',
          navigate: () => window.__aegisNavigateToApp?.('entertainment', 'entertainment-media'),
          line1: trText('Catálogo general, Para ver y En curso, y Vistas y favoritas viven como subcategorías limpias. Hacé clic en Obra, Nota, Progreso, Tipo o Fecha para ordenar al instante.', 'General Catalog, Watchlist & Watching, and Watched & Favorites live as clean subcategories. Click Title, Score, Progress, Type, or Date to sort instantly.'),
          line2: trText('Podés registrar opcionalmente la fecha en que viste cada serie o película y consultar Estadísticas instantáneas por período (Todo, Año, Mes, Semana, Hoy).', 'Optionally set the date you watched each movie or series and open instant date-filtered Stats (All, Year, Month, Week, Today).'),
        },
        {
          id: 'ent-boardgames',
          navLabel: trText('2. Juegos de mesa', '2. Board Games'),
          title: trText('2. Juegos de mesa, Reglas numeradas y Noche de juegos', '2. Board Games, Ordered Rules & Game Night'),
          selector: '[data-bg-gamenight-bar="1"], [data-bg-subtabs="1"], [data-bg-add-btn="1"]',
          navigate: () => window.__aegisNavigateToApp?.('entertainment', 'entertainment-boardgames'),
          line1: trText('Abrí cualquier juego para crear múltiples sets de reglas numeradas (1, 2, 3…) y usá los 3 anotadores integrados (Puntos, Truco y Generala).', 'Open any game to create multiple numbered rule sets (1, 2, 3…) and use the 3 built-in scorers (Points, Truco, Generala).'),
          line2: trText('En Noche de juegos elegí atajos rápidos o escribí el número exacto de jugadores y minutos para enviar los compatibles directo a la Ruleta.', 'In Game Night use quick presets or type any custom player count and minutes to send compatible games straight to Roulette.'),
        },
        {
          id: 'ent-roulette',
          navLabel: trText('3. Ruleta', '3. Roulette'),
          title: trText('3. Ruleta interactiva offline', '3. Interactive Offline Roulette'),
          selector: '[data-roulette-stage="1"], [data-roulette-spin-btn="1"]',
          navigate: () => window.__aegisNavigateToApp?.('entertainment', 'entertainment-roulette'),
          line1: trText('Decidí qué ver o jugar girando sobre tu catálogo o sobre listas personalizadas guardadas localmente.', 'Decide what to watch or play by spinning from your catalog or saved custom lists.'),
          line2: trText('Activá "Eliminar ganador del siguiente giro" para sorteos por eliminación.', 'Enable "Remove winner from next spin" for elimination draws.'),
        },
      ],
    },
    {
      id: 'strata',
      label: trText('Strata & Wiki', 'Strata & Wiki'),
      icon: 'crest-strata',
      color: '#A78BFA',
      steps: [
        {
          id: 'strata-hub',
          navLabel: trText('1. Proyectos', '1. Projects'),
          title: trText('1. Gestor Strata Studio, Accesos rápidos y Metas', '1. Strata Studio Hub, Quick Access & Goals'),
          selector: '[data-strata-hub="1"], [data-strata-sidebar="1"]',
          navigate: () => window.__aegisNavigateToApp?.('strata', 'strata-home'),
          line1: trText('Gestioná todos tus archivos .strata desde la barra lateral (Mis proyectos, Recientes, Fijados, Plantillas), buscá al instante y elegí qué carpetas ver en Acceso rápido.', 'Manage all your .strata files from the left sidebar (My projects, Recent, Pinned, Templates), search live, and choose your Quick Access folders.'),
          line2: trText('Tocá los anillos de avance o el botón de Meta para definir un objetivo de palabras individual para cada proyecto.', 'Click any progress ring or Goal button to set an individual word target for each project.'),
        },
        {
          id: 'strata-wiki',
          navLabel: trText('2. Wiki 1:1', '2. 1:1 Wiki'),
          title: trText('2. Wiki conectada 1:1 a cada archivo .strata', '2. Dedicated 1:1 Wiki per .strata File'),
          selector: '[data-strata-wiki-bar="1"], .codex-top-header',
          navigate: () => window.__aegisNavigateToApp?.('strata', 'strata-wiki'),
          line1: trText('Cada archivo .strata tiene su propia Wiki independiente con Enciclopedia, Grafo Relacional y Cronología, sin mezclar fichas entre obras.', 'Every .strata file gets its own independent Wiki with Encyclopedia, Relation Graph, and Timeline without mixing entries across projects.'),
          line2: trText('Cambiá de .strata desde la barra superior de la Wiki o volvé al inicio de Strata en 1 clic con "← Strata".', 'Switch .strata files from the top Wiki bar or return to Strata home in 1 click with "← Strata".'),
        },
        {
          id: 'strata-archive',
          navLabel: trText('3. Archivero', '3. Archive'),
          title: trText('3. Archivero Año por Año y Mes por Mes', '3. Year & Month Unified Archive'),
          selector: '.arch-mod-shell, .arch-mod-header',
          navigate: () => window.__aegisNavigateToApp?.('archive', 'archive-years'),
          line1: trText('Explorá tu historial anual y mensual completo de Finanzas, Entretenimiento, Hábitos, Strata y Tiempo de uso con gráfico comparativo de 12 meses.', 'Explore your full annual and monthly archive across Finances, Entertainment, Habits, Strata, and App Usage with a 12-month chart.'),
          line2: trText('Guardá tu bitácora del mes, sellá instantáneas y exportá reportes en PNG, Markdown (.md) o JSON.', 'Save monthly journal reflections, seal snapshots, and export reports in PNG, Markdown (.md), or JSON.'),
        },
      ],
    },
  ];
}

export function getTutorialSteps() {
  return getTutorialTracks().flatMap((trk) =>
    trk.steps.map((st) => ({
      ...st,
      trackId: trk.id,
      trackLabel: trk.label,
      layoutBadge: trk.layoutBadge || '',
      icon: st.icon || trk.icon,
      color: st.color || trk.color,
    }))
  );
}

export async function markOnboardingTutorialCompleted({ silent = true } = {}) {
  try {
    const prevUi = store.config?.ui_prefs && typeof store.config.ui_prefs === 'object'
      ? store.config.ui_prefs
      : {};
    await dispatchAction(
      'settings.update',
      { ui_prefs: { ...prevUi, tutorial_completed: true } },
      { recordUndo: false }
    );
  } catch (err) {
    if (!silent) showToast(err?.message || trText('No se pudo guardar el estado del tutorial.', 'Could not save tutorial state.'), 'error');
  }
}

const nextRaf = () => new Promise((resolve) => window.requestAnimationFrame(() => resolve()));

function getFinExpRank(lvl) {
  const k = String(lvl || 'medium').toLowerCase();
  if (k === 'low') return 0;
  if (k === 'high') return 2;
  return 1;
}

function isStepEligible(step) {
  if (!step || !step.minFinLevel) return true;
  const curFinLvl = store.commandState?.treasury?.experience_level || 'medium';
  return getFinExpRank(curFinLvl) >= getFinExpRank(step.minFinLevel);
}

function isDomElementVisible(el) {
  if (!el || !el.isConnected) return false;
  const cs = window.getComputedStyle(el);
  if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity || '1') <= 0) {
    return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0 && el.getClientRects().length > 0;
}

async function waitAndMeasureTarget(selector) {
  const candidates = String(selector || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  for (let attempt = 0; attempt < 22; attempt += 1) {
    await nextRaf();
    for (const sel of candidates) {
      const el = document.querySelector(sel);
      if (isDomElementVisible(el)) {
        try {
          const preRect = el.getBoundingClientRect();
          const vhPre = window.innerHeight || 800;
          el.scrollIntoView({ behavior: 'instant', block: preRect.height > vhPre * 0.55 ? 'start' : 'center', inline: 'nearest' });
        } catch {
          el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
        await nextRaf();
        await nextRaf();
        if (!isDomElementVisible(el)) continue;
        const finalRect = el.getBoundingClientRect();
        const vh = window.innerHeight || 800;
        const vw = window.innerWidth || 1200;
        if (
          finalRect.width > 0 &&
          finalRect.height > 0 &&
          finalRect.bottom > 4 &&
          finalRect.top < vh - 4 &&
          finalRect.right > 4 &&
          finalRect.left < vw - 4
        ) {
          return { el, rect: finalRect };
        }
      }
    }
    await new Promise((r) => window.setTimeout(r, 28));
  }
  return { el: null, rect: null };
}

export function openOnboardingTutorialModal({ onFinish = null, initialTrackId = '', onlyTrackId = '' } = {}) {
  if (typeof _activeCleanup === 'function') {
    _activeCleanup();
  }
  closeModal();

  const allTracks = getTutorialTracks();
  const cleanOnly = String(onlyTrackId || '').trim().toLowerCase();
  const tracks =
    cleanOnly && allTracks.some((t) => t.id === cleanOnly)
      ? allTracks.filter((t) => t.id === cleanOnly)
      : allTracks;
  const flatSteps = [];
  for (const trk of tracks) {
    trk.steps.forEach((st, idxInTrack) => {
      flatSteps.push({
        ...st,
        trackId: trk.id,
        trackLabel: trk.label,
        trackTotal: trk.steps.length,
        trackIndex: idxInTrack,
        icon: st.icon || trk.icon,
        color: st.color || trk.color,
        layoutBadge: trk.layoutBadge || '',
        nativeStrataBlock: Boolean(trk.nativeStrataBlock),
      });
    });
  }

  let stepIdx = 0;
  if (initialTrackId) {
    const foundIdx = flatSteps.findIndex((s) => s.trackId === initialTrackId);
    if (foundIdx >= 0) stepIdx = foundIdx;
  }

  let handledCompletion = false;
  let disposed = false;

  const overlay = h('div', {
    class: 'aegis-spotlight-overlay',
    'data-tutorial-spotlight': '1',
    role: 'dialog',
    'aria-modal': 'true',
    'aria-label': trText('Recorrido Guiado de Apex', 'Apex Interactive Guided Tour'),
  });
  const focusRing = h('div', { class: 'aegis-spotlight-ring', 'data-spotlight-ring': '1' });
  const card = h('div', { class: 'aegis-spotlight-card tutorial-modal-shell' });

  overlay.append(focusRing, card);
  document.body.appendChild(overlay);

  const cleanup = () => {
    disposed = true;
    window.removeEventListener('resize', handleReposition);
    window.removeEventListener('scroll', handleReposition, true);
    window.removeEventListener('keydown', handleKeyDown);
    if (overlay.parentNode) overlay.remove();
    _activeCleanup = null;
  };
  _activeCleanup = cleanup;

  const completeAndClose = async (skipped = false) => {
    if (handledCompletion) return;
    handledCompletion = true;
    cleanup();
    await markOnboardingTutorialCompleted({ silent: true });
    showToast(
      skipped
        ? trText('Recorrido cerrado. Puedes reabrirlo desde Hub o Ajustes.', 'Tour closed. Reopen anytime from Hub or Settings.')
        : trText('¡Recorrido completado! Ya conoces toda la suite.', 'Tour complete! You are ready to roll.'),
      skipped ? 'info' : 'success',
      2600
    );
    if (typeof onFinish === 'function') onFinish({ skipped });
  };

  let lastMatchedEl = null;

  const rectsIntersect = (a, b) => !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
  const clampNum = (val, min, max) => Math.max(min, Math.min(max, val));

  const measureElementSpotlightRect = (el) => {
    if (!el || !isDomElementVisible(el)) return null;
    const raw = el.getBoundingClientRect();
    if (!raw || raw.width <= 0 || raw.height <= 0) return null;
    let left = raw.left;
    let top = raw.top;
    let right = raw.right;
    let bottom = raw.bottom;
    // Recortar al contenedor scrollable visible si el elemento está parcialmente fuera del scroll
    let anc = el.parentElement;
    while (anc && anc !== document.body) {
      const st = window.getComputedStyle(anc);
      if (/(auto|scroll|hidden|clip)/.test(st.overflowY || '') && anc.clientHeight > 0 && anc.clientWidth > 0) {
        const ar = anc.getBoundingClientRect();
        if (ar.width > 0 && ar.height > 0) {
          left = Math.max(left, ar.left);
          top = Math.max(top, ar.top);
          right = Math.min(right, ar.right);
          bottom = Math.min(bottom, ar.bottom);
        }
      }
      anc = anc.parentElement;
    }
    if (right - left <= 8 || bottom - top <= 8) return raw;
    return {
      left,
      top,
      right,
      bottom,
      width: right - left,
      height: bottom - top,
    };
  };

  const positionSpotlight = (rect) => {
    const gap = 14;
    const margin = 12;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    const isInViewport =
      rect &&
      rect.width > 10 &&
      rect.height > 10 &&
      rect.bottom > 2 &&
      rect.top < vh - 2 &&
      rect.right > 2 &&
      rect.left < vw - 2;

    if (isInViewport) {
      const padX = clampNum(Math.round(rect.width * 0.04), 4, 8);
      const padY = clampNum(Math.round(rect.height * 0.10), 3, 6);
      const maxFocusH = Math.min(vh - 8, Math.round(vh * 0.72));
      const left = clampNum(rect.left - padX, 3, vw - 28);
      const top = clampNum(rect.top - padY, 3, vh - 28);
      const right = clampNum(rect.right + padX, left + 20, vw - 3);
      const bottom = clampNum(Math.min(rect.bottom + padY, top + maxFocusH), top + 20, vh - 3);
      const width = Math.max(20, right - left);
      const height = Math.max(20, bottom - top);
      const ringBox = {
        left,
        top,
        width,
        height,
        right: left + width,
        bottom: top + height,
      };

      focusRing.style.display = 'block';
      focusRing.style.left = `${Math.round(ringBox.left)}px`;
      focusRing.style.top = `${Math.round(ringBox.top)}px`;
      focusRing.style.width = `${Math.round(ringBox.width)}px`;
      focusRing.style.height = `${Math.round(ringBox.height)}px`;

      const cardRect = card.getBoundingClientRect();
      const cw = Math.ceil(cardRect.width || 420);
      const ch = Math.ceil(cardRect.height || 245);

      const belowCands = [
        { left: clampNum(ringBox.left + (ringBox.width - cw) * 0.5, margin, vw - cw - margin), top: ringBox.bottom + gap },
        { left: clampNum(ringBox.right - cw, margin, vw - cw - margin), top: ringBox.bottom + gap },
        { left: clampNum(ringBox.left, margin, vw - cw - margin), top: ringBox.bottom + gap },
      ];
      const sideCands = [
        { left: ringBox.right + gap, top: clampNum(ringBox.top + (ringBox.height - ch) * 0.5, margin, vh - ch - margin) },
        { left: ringBox.left - cw - gap, top: clampNum(ringBox.top + (ringBox.height - ch) * 0.5, margin, vh - ch - margin) },
      ];
      const rawCandidates = [
        ...(ringBox.top < 110 ? belowCands : []),
        ...sideCands,
        ...(ringBox.top >= 110 ? belowCands : []),
        { left: clampNum(ringBox.left + (ringBox.width - cw) * 0.5, margin, vw - cw - margin), top: ringBox.top - ch - gap },
        { left: ringBox.right + gap, top: margin },
        { left: ringBox.left - cw - gap, top: margin },
        { left: ringBox.right + gap, top: vh - ch - margin },
        { left: ringBox.left - cw - gap, top: vh - ch - margin },
        { left: margin, top: ringBox.bottom + gap },
        { left: vw - cw - margin, top: ringBox.bottom + gap },
        { left: margin, top: ringBox.top - ch - gap },
        { left: vw - cw - margin, top: ringBox.top - ch - gap },
        { left: margin, top: margin },
        { left: vw - cw - margin, top: margin },
        { left: margin, top: vh - ch - margin },
        { left: vw - cw - margin, top: vh - ch - margin },
      ];

      const overlapAreaOf = (box, r) => {
        const ox = Math.max(0, Math.min(box.right, r.right) - Math.max(box.left, r.left));
        const oy = Math.max(0, Math.min(box.bottom, r.bottom) - Math.max(box.top, r.top));
        return ox * oy;
      };

      let chosen = null;
      let bestArea = Infinity;
      for (const c of rawCandidates) {
        if (c.left < margin || c.top < margin || c.left + cw > vw - margin || c.top + ch > vh - margin) continue;
        const box = { left: c.left, top: c.top, right: c.left + cw, bottom: c.top + ch };
        if (!rectsIntersect(box, ringBox)) {
          chosen = c;
          break;
        }
        const area = overlapAreaOf(box, ringBox);
        if (area < bestArea) {
          bestArea = area;
          chosen = c;
        }
      }

      if (!chosen) {
        chosen = {
          left: margin,
          top: vh - ch - margin,
        };
      }

      card.style.left = `${Math.round(clampNum(chosen.left, margin, vw - cw - margin))}px`;
      card.style.top = `${Math.round(clampNum(chosen.top, margin, vh - ch - margin))}px`;
    } else {
      focusRing.style.display = 'none';
      const cw = Math.min(420, vw - 32);
      card.style.left = `${Math.round((vw - cw) / 2)}px`;
      card.style.top = `${Math.max(40, Math.round((vh - 260) / 2))}px`;
    }
  };

  function handleReposition() {
    if (disposed) return;
    const rect = lastMatchedEl && lastMatchedEl.isConnected ? measureElementSpotlightRect(lastMatchedEl) : null;
    positionSpotlight(rect);
  }

  function findNextEligibleStep(fromIdx, dir = 1, skipSet = null) {
    const stepDir = dir < 0 ? -1 : 1;
    let idx = fromIdx;
    while (idx >= 0 && idx < flatSteps.length) {
      const candidate = flatSteps[idx];
      if ((!skipSet || !skipSet.has(idx)) && isStepEligible(candidate)) {
        return idx;
      }
      idx += stepDir;
    }
    return -1;
  }

  function handleKeyDown(ev) {
    if (disposed) return;
    if (ev.key === 'Escape') {
      ev.preventDefault();
      void completeAndClose(true);
    } else if (ev.key === 'ArrowRight') {
      ev.preventDefault();
      const nextIdx = findNextEligibleStep(stepIdx + 1, 1);
      if (nextIdx >= 0) {
        stepIdx = nextIdx;
        void renderCurrentStep(1);
      } else {
        void completeAndClose(false);
      }
    } else if (ev.key === 'ArrowLeft' && stepIdx > 0) {
      ev.preventDefault();
      const prevIdx = findNextEligibleStep(stepIdx - 1, -1);
      if (prevIdx >= 0) {
        stepIdx = prevIdx;
        void renderCurrentStep(-1);
      }
    }
  }

  window.addEventListener('resize', handleReposition);
  window.addEventListener('scroll', handleReposition, true);
  window.addEventListener('keydown', handleKeyDown);

  const launchStrataLiveTour = async () => {
    try {
      const res = await callRunSubAppTutorial('strata', 0);
      if (res && res.ok) {
        cleanup();
        return;
      }
    } catch {
      // fallback toast below if native subapp not mounted
    }
    showToast(trText('Abre Strata Studio desde el Hub para recorrer sus 10 pasos en vivo.', 'Open Strata Studio from Hub to explore its 10 live steps.'), 'info', 2800);
  };

  const renderCurrentStep = async (dir = 1, visited = null) => {
    if (disposed) return;
    const stepDir = dir < 0 ? -1 : 1;
    const seen = visited || new Set();

    if (!isStepEligible(flatSteps[stepIdx])) {
      const eligibleIdx = findNextEligibleStep(stepIdx, stepDir, seen);
      if (eligibleIdx >= 0) {
        stepIdx = eligibleIdx;
      } else {
        await completeAndClose(false);
        return;
      }
    }

    const myStepIdx = stepIdx;
    seen.add(myStepIdx);
    const cur = flatSteps[stepIdx] || flatSteps[0];
    const nextEligibleAfter = findNextEligibleStep(stepIdx + 1, 1);
    const prevEligibleBefore = findNextEligibleStep(stepIdx - 1, -1);
    const isFirst = prevEligibleBefore < 0;
    const isLast = nextEligibleAfter < 0;
    const currentTrackSteps = flatSteps
      .map((st, globalIdx) => ({ st, globalIdx }))
      .filter(({ st }) => st.trackId === cur.trackId && isStepEligible(st));

    focusRing.style.borderColor = cur.color;
    focusRing.dataset.spotlightStep = 'loading';
    focusRing.style.opacity = '0.25';
    clear(card);

    card.append(
      ...[
        h(
        'div',
        { class: 'aegis-spotlight-tracks', role: 'tablist', 'aria-label': trText('Módulos del tutorial', 'Tutorial modules') },
        ...tracks.map((trk) => {
          const isCurTrack = trk.id === cur.trackId;
          const firstGlobalIdx = flatSteps.findIndex((s) => s.trackId === trk.id && isStepEligible(s));
          const eligibleCount = flatSteps.filter((s) => s.trackId === trk.id && isStepEligible(s)).length;
          return h(
            'button',
            {
              type: 'button',
              role: 'tab',
              'aria-selected': isCurTrack ? 'true' : 'false',
              class: `aegis-spotlight-track-btn${isCurTrack ? ' is-active' : ''}`,
              'data-tutorial-track': trk.id,
              onClick: () => {
                if (trk.id === 'strata') {
                  void launchStrataLiveTour();
                  return;
                }
                if (firstGlobalIdx >= 0) {
                  stepIdx = firstGlobalIdx;
                  void renderCurrentStep(1);
                }
              },
            },
            `${trk.label} (${trk.nativeStrataBlock ? 10 : eligibleCount})`
          );
        })
      ),
      h(
        'div',
        { class: 'aegis-spotlight-dots', 'data-tutorial-mockup': cur.id },
        ...currentTrackSteps.map(({ st, globalIdx }) =>
          h(
            'button',
            {
              type: 'button',
              class: `aegis-spotlight-dot${globalIdx === stepIdx ? ' is-active' : globalIdx < stepIdx ? ' is-done' : ''}`,
              title: st.navLabel,
              onClick: () => {
                stepIdx = globalIdx;
                void renderCurrentStep(1);
              },
            }
          )
        ),
        h(
          'span',
          { class: 'aegis-spotlight-badge mono' },
          `${cur.trackLabel} · ${Math.max(1, currentTrackSteps.findIndex((x) => x.globalIdx === stepIdx) + 1)} / ${Math.max(1, currentTrackSteps.length)}`
        ),
        cur.layoutBadge
          ? h('span', { class: 'aegis-spotlight-badge mono', 'data-tutorial-layout-badge': '1', style: { marginLeft: 'auto', opacity: '0.92' } }, cur.layoutBadge)
          : null
      ),
      h(
        'div',
        { class: 'aegis-spotlight-head' },
        h('span', { class: 'aegis-spotlight-ico' }, iconSvg(cur.icon, 20)),
        h('h3', { class: 'aegis-spotlight-title' }, cur.title)
      ),
      h(
        'div',
        { class: 'aegis-spotlight-copy' },
        h('p', { class: 'aegis-spotlight-line' }, cur.line1),
        h('p', { class: 'aegis-spotlight-line' }, cur.line2)
      ),
      cur.nativeStrataBlock
        ? h(
            'button',
            {
              type: 'button',
              id: 'tutorial-open-strata-btn',
              class: 'btn btn-primary btn-sm',
              style: { alignSelf: 'flex-start' },
              onClick: () => void launchStrataLiveTour(),
            },
            iconSvg('crest-strata', 14),
            trText('Abrir tour en vivo de 10 pasos en Strata', 'Launch 10-step Live Strata Tour')
          )
        : null,
      h(
        'div',
        { class: 'aegis-spotlight-actions' },
        h(
          'button',
          {
            type: 'button',
            id: 'tutorial-skip-btn',
            class: 'btn btn-ghost btn-sm',
            onClick: () => void completeAndClose(true),
          },
          trText('Omitir', 'Skip')
        ),
        h(
          'div',
          { style: { display: 'inline-flex', alignItems: 'center', gap: '8px' } },
          !isFirst
            ? h(
                'button',
                {
                  type: 'button',
                  id: 'tutorial-prev-btn',
                  class: 'btn btn-ghost btn-sm',
                  onClick: () => {
                    const prevIdx = findNextEligibleStep(stepIdx - 1, -1);
                    if (prevIdx >= 0) {
                      stepIdx = prevIdx;
                      void renderCurrentStep(-1);
                    }
                  },
                },
                iconSvg('arrow-left', 12),
                trText('Anterior', 'Back')
              )
            : null,
          h(
            'button',
            {
              type: 'button',
              id: isLast ? 'tutorial-finish-btn' : 'tutorial-next-btn',
              class: 'btn btn-primary btn-sm',
              onClick: () => {
                if (isLast) {
                  void completeAndClose(false);
                } else {
                  const nextIdx = findNextEligibleStep(stepIdx + 1, 1);
                  if (nextIdx >= 0) {
                    stepIdx = nextIdx;
                    void renderCurrentStep(1);
                  } else {
                    void completeAndClose(false);
                  }
                }
              },
            },
            isLast ? trText('¡Listo!', 'Finish!') : trText('Siguiente', 'Next'),
            !isLast ? iconSvg('chevron-right', 13) : iconSvg('check', 13)
          )
        )
      )
      ].filter(Boolean)
    );

    try {
      if (typeof cur.navigate === 'function') {
        await cur.navigate();
      }
      if (typeof cur.onBeforeStep === 'function') {
        await cur.onBeforeStep();
        await nextRaf();
        await nextRaf();
      }
    } catch {
      // ignore navigation fallback
    }

    const { el, rect } = await waitAndMeasureTarget(cur.selector);
    if (disposed || stepIdx !== myStepIdx) return;

    // Si el elemento objetivo no está visible en el DOM actual (ej. oculto por nivel), saltar al siguiente paso visible.
    if (!el && !cur.nativeStrataBlock) {
      const nextVisible = findNextEligibleStep(stepIdx + stepDir, stepDir, seen);
      if (nextVisible >= 0) {
        stepIdx = nextVisible;
        void renderCurrentStep(stepDir, seen);
        return;
      }
    }

    lastMatchedEl = el;
    await nextRaf();
    if (disposed || stepIdx !== myStepIdx) return;
    positionSpotlight(lastMatchedEl && isDomElementVisible(lastMatchedEl) ? measureElementSpotlightRect(lastMatchedEl) : rect);
    focusRing.dataset.spotlightStep = cur.id;
    focusRing.style.opacity = el ? '1' : '0';
    window.setTimeout(() => {
      if (!disposed && stepIdx === myStepIdx) handleReposition();
    }, 220);
  };

  void renderCurrentStep(1);
}
