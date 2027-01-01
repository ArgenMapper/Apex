/**
 * AEGIS — Módulo 04: Wiki / Códice Profundo (Estilo Arknights PRTS + Paradox Ledger)
 * - 4 Vistas Superiores Conmutables:
 *   1. [ ▦ Galería de Retratos / Tarjetas ] (Catálogo visual PRTS filtrable por Facción, Clase/Tipo, Era y Rareza ★)
 *   2. [ 📄 Expediente + Infobox ] (Lectura por pestañas Resumen/Historia/Notas/Habilidades + Infobox completa integrada con Roster de Facción)
 *   3. [ ☊ Mapa de Relaciones (Grafo Interactivo) ] (Nodos con retrato y flechas dirigidas)
 *   4. [ 📊 Anuario / Tabla Comparativa (Ledger) ] (Tabla ordenable estilo Paradox Ledger)
 * - Plantillas Automáticas al crear una entidad (Operador, Facción, Lugar, Concepto, Evento).
 */

import { area3dIconSvg, clear, h, iconSvg, text, withPreservedScroll } from '../dom.js';
import { mountParticleMorph } from '../components/kinetics.js';
import { callDialog, callFetchMarketData, callPickAndSaveMedia, resolveMediaSrc } from '../bridge-client.js';
import { bus, dispatchAction, formatRelativeAge, isProMode, store, term } from '../state.js';
import { openContextMenu } from '../components/contextmenu.js';
import { closeModal, confirmModal, openModal } from '../components/modal.js';
import { openHelpModal } from '../components/help.js';
import { hideTooltip, showTooltip } from '../components/tooltip.js';
import { showToast } from '../components/toast.js';
import { mountCodexGraph } from '../components/graph.js';

const tr = (es, en) => ((store.config?.ui_prefs?.language || 'es') === 'en' ? en : es);

const ENTITY_TYPE_COLORS = Object.freeze({
  character: 'var(--accent-cyan, #38BDF8)',
  faction: 'var(--accent-amber, #FBBF24)',
  location: 'var(--accent-emerald, #34D399)',
  lore: 'var(--accent-indigo, #818CF8)',
  event: 'var(--accent-danger, #FB7185)',
});

function getEntityTypeColor(type) {
  return ENTITY_TYPE_COLORS[type] || 'var(--accent-indigo, #818CF8)';
}

function getEntityTypeIcon(type) {
  switch (type) {
    case 'character':
      return 'user';
    case 'faction':
      return 'shield';
    case 'location':
      return 'globe';
    case 'event':
      return 'flame';
    default:
      return 'book';
  }
}

function getCategoryIconSpec(label, fallbackType = 'lore') {
  const low = String(label || '').toLowerCase();
  if (low === 'all' || low === 'todas') {
    return { icon: 'sparkles', color: 'var(--accent-indigo, #818CF8)' };
  }
  if (/jugador|personaj|persona|autor|referent|player|character|person|author/.test(low)) {
    return { icon: 'user', color: ENTITY_TYPE_COLORS.character };
  }
  if (/club|facci|organi|grupo|equipo|team|faction|org|group/.test(low)) {
    return { icon: 'shield', color: ENTITY_TYPE_COLORS.faction };
  }
  if (/lugar|estadio|ciudad|sede|place|location|stadium|city/.test(low)) {
    return { icon: 'globe', color: ENTITY_TYPE_COLORS.location };
  }
  if (/torneo|evento|proyecto|hito|parcial|trabajo|event|project|tournament|milestone/.test(low)) {
    return { icon: 'flame', color: ENTITY_TYPE_COLORS.event };
  }
  if (/materia|tema|concept|ficha|nota|referencia|subject|topic|concept|note/.test(low)) {
    return { icon: 'book', color: ENTITY_TYPE_COLORS.lore };
  }
  return { icon: getEntityTypeIcon(fallbackType), color: getEntityTypeColor(fallbackType) };
}

function colorIcon(name, size = 13, color = 'var(--accent-cyan, #38BDF8)', extraClass = '') {
  return h(
    'span',
    {
      class: `wiki-color-icon ${extraClass}`.trim(),
      style: {
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        color,
        flexShrink: '0',
        lineHeight: '1',
      },
    },
    iconSvg(name, size)
  );
}

function openWikiHelpModal({ title, summary, tips = [] }) {
  openHelpModal({
    title,
    sectionLabel: tr('Wiki / Códice · Guía rápida', 'Wiki / Codex · Quick guide'),
    summary,
    bullets: tips,
  });
}

function buildWikiHelpBtn(topicKey) {
  const specs = {
    wikipedia: {
      title: tr('Traer artículos completos de Wikipedia', 'Import full Wikipedia articles'),
      summary: tr(
        'Ahorra horas de tipeo: escribe cualquier tema (por ejemplo: "Albert Einstein", "Revolución Industrial" o "Python") y AEGIS descarga el artículo completo, sus secciones, la foto y los datos clave automáticamente.',
        'Save hours of typing: enter any topic (like "Albert Einstein", "Solar System", or "Python") and AEGIS downloads the full article, sections, photo, and key facts for you.'
      ),
      tips: [
        tr(
          '1. Escribe el nombre exacto del tema y toca "Autocompletar con Wikipedia". Puedes traer artículos largos de más de 20.000 caracteres sin cortes.',
          '1. Type the topic name and click "Autofill with Wikipedia". Even long articles well over 20,000 characters are imported without cutting off.'
        ),
        tr(
          '2. Toda la información queda guardada en tu computadora para leerla o editarla incluso sin internet.',
          '2. Everything is saved offline on your computer so you can read or edit it anytime without internet.'
        ),
        tr(
          '3. Los datos de resumen (fechas, lugar, categoría...) llenan solos la columna derecha para consultarlos rápido.',
          '3. Key summary details (dates, location, category...) fill the right-side card automatically.'
        ),
      ],
    },
    templates: {
      title: tr('¿Qué es la Wiki y cómo empezar una ficha?', 'What is the Wiki & how to start an entry'),
      summary: tr(
        'Tu Wiki es tu enciclopedia personal: sirve para guardar apuntes de estudio, personajes de una historia, ideas de proyectos o resúmenes de libros, todos conectados entre sí.',
        'Your Wiki is your personal encyclopedia for study notes, story characters, project ideas, or book summaries, all linked together.'
      ),
      tips: [
        tr(
          '1. Haz clic en "+ Nueva ficha" arriba o en el menú izquierdo para crear tu primera página (manual o desde Wikipedia).',
          '1. Click "+ New entry" at the top or left menu to create your first page (by hand or from Wikipedia).'
        ),
        tr(
          '2. Puedes usar "Plantillas" para que la ficha ya venga armada con campos útiles según el tema (Persona, Lugar, Concepto, etc.).',
          '2. Use "Templates" to pre-fill helpful fields for people, places, concepts, and more.'
        ),
        tr(
          '3. Doble clic sobre cualquier artículo ya abierto activa el modo de edición rápida sin ventanas extras.',
          '3. Double-click any open article to edit right on the page without extra popups.'
        ),
      ],
    },
    wikilinks: {
      title: tr('Cómo conectar fichas con [[Corchetes]]', 'How to connect entries with [[Brackets]]'),
      summary: tr(
        'Si mientras escribes mencionas otra ficha entre corchetes dobles, por ejemplo [[Segunda Guerra Mundial]], se vuelve un enlace azul clicable igual que en Wikipedia.',
        'Mention another entry inside double brackets while writing — for example [[World War II]] — to turn it into a clickable link just like Wikipedia.'
      ),
      tips: [
        tr(
          'Ejemplo: escribe "Fue discípulo de [[Aristóteles]]" para saltar entre ambos con 1 clic o ver un resumen al pasar el mouse.',
          'Example: write "Studied under [[Aristotle]]" to jump between pages in 1 click or preview on hover.'
        ),
        tr(
          'Si enlazas una ficha que todavía no creaste, aparecerá con "+" para crearla en el momento sin perder lo que estabas escribiendo.',
          'Linking a page you haven’t written yet marks it with "+" so you can create it right on the spot.'
        ),
        tr(
          'Formato fácil: usa **negrita** para resaltar palabras y ## Subtítulo para dividir tu texto en capítulos.',
          'Easy formatting: use **bold** to highlight words and ## Heading to split your note into sections.'
        ),
      ],
    },
    graph: {
      title: tr('Mapa visual de conexiones', 'Visual Connection Map'),
      summary: tr(
        'Muestra todas tus fichas como puntos conectados por líneas para ver cómo se relaciona una idea, persona o tema con los demás.',
        'Shows all your Wiki pages as connected dots so you can see how ideas, people, and topics link together.'
      ),
      tips: [
        tr(
          'Haz un clic sobre un círculo para ver su resumen rápido a la derecha; haz doble clic para abrir la ficha completa.',
          'Single-click any dot for a quick summary on the right; double-click to open the full article.'
        ),
        tr(
          'Arrastra cualquier círculo con el mouse para acomodar tu mapa a gusto (su posición queda guardada).',
          'Drag any dot around to organize your map how you like (positions are saved automatically).'
        ),
        tr(
          'Para unir dos fichas en el mapa, agrega enlaces [[Nombre]] en el texto o usa "Vínculos" en la barra derecha.',
          'To link two entries on the map, either mention [[Name]] in the text or use "Links" on the right panel.'
        ),
      ],
    },
  };
  const cfg = specs[topicKey] || specs.templates;
  return h(
    'button',
    {
      type: 'button',
      class: 'fin-help-q-btn wiki-help-q-btn',
      title: cfg.title,
      'aria-label': cfg.title,
      onClick: (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        openWikiHelpModal(cfg);
      },
    },
    '?'
  );
}

function createPortraitImg(rawPortrait, className, altText, options = {}) {
  const src = resolveMediaSrc(rawPortrait || '');
  if (!src) return null;
  const contain = options.contain !== false;
  const img = h('img', {
    class: contain ? `${className} wiki-hero-img-contain`.trim() : className,
    alt: altText || '',
    decoding: 'async',
    style: contain
      ? {
          objectFit: 'contain',
          objectPosition: 'center center',
          maxWidth: '100%',
          maxHeight: options.maxHeight || '304px',
          width: 'auto',
          height: 'auto',
          display: 'block',
        }
      : undefined,
  });
  img.addEventListener('error', () => {
    img.style.display = 'none';
    if (typeof options.onError === 'function') {
      options.onError(img);
    } else if (img.parentElement && !img.parentElement.querySelector('.wiki-img-error-fallback')) {
      img.parentElement.appendChild(
        h(
          'div',
          {
            class: 'wiki-img-error-fallback',
            style: {
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '4px',
              padding: '8px',
              color: 'var(--text-muted)',
              fontSize: '11px',
              textAlign: 'center',
            },
          },
          colorIcon('image', 18, 'var(--text-muted)'),
          options.compactFallback ? null : h('span', null, tr('Imagen no disponible', 'Image unavailable'))
        )
      );
    }
  });
  img.src = src;
  return img;
}

function resolveFirstSafeMedia(candidates = []) {
  for (const cand of candidates) {
    const raw =
      typeof cand === 'string'
        ? cand.trim()
        : cand && typeof cand === 'object' && typeof cand.source === 'string'
          ? cand.source.trim()
          : '';
    if (!raw) continue;
    if (resolveMediaSrc(raw)) return raw;
  }
  return '';
}

function buildWikipediaImportPayload(res, fallbackTerm = '') {
  const wikiTitle = String(res?.title || fallbackTerm || '').trim();
  const wikiDesc = String(res?.description || '').trim();
  const rawExtract = String(res?.extract || res?.summary || '').trim();
  const rawSections = Array.isArray(res?.sections) ? res.sections : [];

  const cleanSections = rawSections
    .map((sec) => ({
      title: String(sec?.title || '').trim(),
      content: String(sec?.content || '').trim(),
    }))
    .filter((sec) => sec.content);

  const normalizeParaBlock = (txt) =>
    String(txt || '')
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean)
      .join('\n\n');

  const leadBlock = normalizeParaBlock(rawExtract);
  const bodyParts = [];
  if (leadBlock) {
    bodyParts.push(leadBlock);
  }
  for (const sec of cleanSections) {
    const secBody = normalizeParaBlock(sec.content);
    if (!secBody) continue;
    if (leadBlock && secBody === leadBlock) continue;
    if (sec.title) {
      bodyParts.push(`## ${sec.title}\n\n${secBody}`);
    } else {
      bodyParts.push(secBody);
    }
  }

  const sourceLine = `**${tr('Fuente', 'Source')}:** Wikipedia (${wikiTitle})`;
  const markdownBody = bodyParts.length > 0 ? `${bodyParts.join('\n\n')}\n\n${sourceLine}` : '';

  const seenAttrKeys = new Set();
  const cleanAttrs = [];
  if (Array.isArray(res?.attributes)) {
    for (const item of res.attributes) {
      const k = String(item?.key || '').trim();
      const v = String(item?.value || '').trim();
      if (!k || !v) continue;
      const low = k.toLowerCase();
      if (seenAttrKeys.has(low)) continue;
      seenAttrKeys.add(low);
      cleanAttrs.push({ key: k, value: v });
    }
  }

  // Fallback si el payload vino sin tabla de atributos (resumen corto / modo offline)
  const isSeededOffline = Boolean(res?.seeded);
  if (cleanAttrs.length === 0 && !isSeededOffline && (leadBlock || cleanSections.length > 0)) {
    if (wikiDesc) {
      cleanAttrs.push({ key: tr('Descripción', 'Description'), value: wikiDesc.slice(0, 180) });
    }
    cleanAttrs.push({ key: tr('Fuente', 'Source'), value: 'Wikipedia' });
  }

  const firstSentence = rawExtract.split(/\.\s+/)[0]?.trim() || '';
  const suggestedSubtitle = (wikiDesc || firstSentence || tr('Artículo enciclopédico', 'Encyclopedic article')).slice(
    0,
    140
  );

  const localPortrait = resolveFirstSafeMedia([
    res?.image_rel_path,
    res?.image_url,
    res?.originalimage,
    res?.thumbnail,
  ]);

  return {
    title: wikiTitle,
    description: wikiDesc,
    summaryText: rawExtract,
    markdownBody,
    sectionsCount: cleanSections.length,
    attributes: cleanAttrs,
    suggestedSubtitle,
    localPortrait,
    isSeededOffline,
  };
}

function mergeImportedAttributes(existingRows = [], importedAttrs = [], { isEdit = false, defaultRows = [] } = {}) {
  if (!Array.isArray(importedAttrs) || importedAttrs.length === 0) {
    return existingRows;
  }
  const importedMap = new Map();
  const merged = [];
  for (const attr of importedAttrs) {
    const k = String(attr.key || '').trim();
    const v = String(attr.value || '').trim();
    if (!k || !v) continue;
    const low = k.toLowerCase();
    if (importedMap.has(low)) continue;
    importedMap.set(low, true);
    merged.push({ key: k, value: v });
  }

  const defaultLookup = new Map(
    (defaultRows || []).map((r) => [String(r.key || '').trim().toLowerCase(), String(r.value || '').trim()])
  );

  for (const row of existingRows || []) {
    const k = String(row.key || '').trim();
    const v = String(row.value || '').trim();
    if (!k) continue;
    const low = k.toLowerCase();
    if (importedMap.has(low)) continue;
    if (!isEdit) {
      const defVal = defaultLookup.get(low);
      const isBlankPlaceholder = !v || v === '—' || v === '-' || v === defVal;
      if (isBlankPlaceholder) continue;
    }
    merged.push({ key: k, value: v });
  }
  return merged;
}

export const ENTITY_TYPE_LABELS = Object.freeze({
  character: 'Personaje',
  faction: 'Club / Organización',
  location: 'Lugar',
  lore: 'Concepto',
  event: 'Proyecto / Hito',
});

export const WIKI_SCHEMA_PRESETS = Object.freeze({
  deportes: {
    id: 'deportes',
    label: 'Deportes / Clubes',
    labelEn: 'Sports / Clubs',
    categories: ['Jugadores', 'Clubes', 'Estadios', 'Torneos'],
    categoriesEn: ['Players', 'Clubs', 'Stadiums', 'Tournaments'],
    customFields: [
      { key: 'Posición', label: 'Posición', default_value: 'Mediocampista' },
      { key: 'Valoración', label: 'Valoración', default_value: '85' },
      { key: 'País', label: 'País', default_value: 'Argentina' },
      { key: 'Estado', label: 'Estado', default_value: 'Titular' },
    ],
  },
  universidad: {
    id: 'universidad',
    label: 'Universidad / Estudio',
    labelEn: 'University / Study',
    categories: ['Materias', 'Autores / Referentes', 'Temas Clave', 'Parciales / Trabajos'],
    categoriesEn: ['Courses', 'Authors / Scholars', 'Key Topics', 'Exams / Assignments'],
    customFields: [
      { key: 'Cuatrimestre', label: 'Cuatrimestre', default_value: '1C' },
      { key: 'Estado', label: 'Estado', default_value: 'Cursando' },
      { key: 'Carga Horaria', label: 'Carga Horaria', default_value: '6h/sem' },
      { key: 'Bibliografía', label: 'Bibliografía', default_value: '' },
    ],
  },
  gaming: {
    id: 'gaming',
    label: 'Gaming / Lore / Worldbuilding',
    labelEn: 'Gaming / Lore / Worldbuilding',
    categories: ['Personajes', 'Facciones', 'Lugares', 'Eventos', 'Conceptos'],
    categoriesEn: ['Characters', 'Factions', 'Locations', 'Events', 'Concepts'],
    customFields: [
      { key: 'Rareza', label: 'Rareza', default_value: '★ 5' },
      { key: 'Clase', label: 'Clase', default_value: 'Estratega' },
      { key: 'Rol', label: 'Rol', default_value: 'Principal' },
      { key: 'Estado', label: 'Estado', default_value: 'Activo' },
    ],
  },
  custom: {
    id: 'custom',
    label: 'Personalizada',
    labelEn: 'Custom',
    categories: ['Fichas', 'Grupos', 'Referencias', 'Notas'],
    categoriesEn: ['Entries', 'Groups', 'References', 'Notes'],
    customFields: [
      { key: 'Etiqueta', label: 'Etiqueta', default_value: 'General' },
      { key: 'Estado', label: 'Estado', default_value: 'Activo' },
    ],
  },
});

function getPresetDisplayLabel(preset) {
  if (!preset) return '';
  return tr(preset.label, preset.labelEn || preset.label);
}

function getPresetDisplayCategories(preset) {
  if (!preset) return [];
  return (store.config?.ui_prefs?.language || 'es') === 'en' && Array.isArray(preset.categoriesEn)
    ? preset.categoriesEn
    : preset.categories;
}

export function getCodexCategories(codex = store.activeCodex) {
  if (codex && Array.isArray(codex.categories) && codex.categories.length > 0) {
    return codex.categories;
  }
  return (store.config?.ui_prefs?.language || 'es') === 'en'
    ? ['Character', 'Club / Organization', 'Location', 'Concept', 'Project / Milestone']
    : ['Personaje', 'Club / Organización', 'Lugar', 'Concepto', 'Proyecto / Hito'];
}

export function getCodexCustomFields(codex = store.activeCodex) {
  if (codex && Array.isArray(codex.custom_fields) && codex.custom_fields.length > 0) {
    return codex.custom_fields;
  }
  return [];
}

export function getEntityDisplayCategory(entity) {
  if (!entity) return tr('Concepto', 'Concept');
  if (entity.category && String(entity.category).trim()) return entity.category;
  return getTypeLabelForMode(entity.type, isProMode());
}

export const ENTITY_TYPE_FOLDERS = Object.freeze({
  character: 'Personajes',
  faction: 'Clubes y Organizaciones',
  location: 'Lugares',
  lore: 'Conceptos',
  event: 'Proyectos / Hitos',
});

const TYPE_TAG_CLASS = Object.freeze({
  character: 'tag tag-cyan',
  faction: 'tag tag-amber',
  location: 'tag tag-emerald',
  lore: 'tag tag-indigo',
  event: 'tag tag-danger',
});

/**
 * Plantillas Automáticas humanas y estructuradas por Categoría de Ficha Wiki
 */
const ENTITY_TEMPLATES = Object.freeze({
  character: {
    codePrefix: 'PER',
    subtitle: 'Referente / Persona Clave',
    attributes:
      'Rol = Referente principal\nEspecialidad = Análisis y estrategia\nAfiliación = Independiente\nOrigen = —\nEstado = Activo',
    stats: 'Dominio = 85\nImpacto = 82\nConstancia = 80',
    classified:
      'Notas biográficas y aprendizajes clave.\n[HABILIDADES]\n• Criterio Estructural: Descompone problemas complejos en decisiones claras.\n• Visión de Largo Plazo: Prioriza acciones sostenibles de alto impacto.',
  },
  faction: {
    codePrefix: 'ORG',
    subtitle: 'Club, Institución o Equipo',
    attributes:
      'Tipo = Club / Organización\nSede = —\nFundación = —\nReferente = —\nEstado = Activo',
    stats: 'Estructura = 85\nAlcance = 82\nCohesión = 88',
    classified:
      'Historia institucional, principios y vínculos.\n[HABILIDADES]\n• Red de Colaboración: Estructura de trabajo coordinado y mejora continua.',
  },
  location: {
    codePrefix: 'LUG',
    subtitle: 'Ciudad, Espacio o Entorno',
    attributes:
      'Región = —\nTipo de espacio = Ciudad / Sede\nAcceso = Público / Abierto\nNotas clave = —',
    stats: 'Capacidad = 85\nAccesibilidad = 85\nEquipamiento = 80',
    classified:
      'Contexto geográfico, logística e inventario del lugar.\n[HABILIDADES]\n• Entorno Preparado: Condiciones óptimas para su propósito principal.',
  },
  lore: {
    codePrefix: 'CON',
    subtitle: 'Marco Teórico o Concepto Clave',
    attributes:
      'Disciplina = Sistemas y Conocimiento\nComplejidad = Intermedia\nAplicación = Práctica y análisis\nFuentes = Documentación de referencia',
    stats: 'Claridad = 90\nImpacto = 88\nVigencia = 85',
    classified:
      'Definición operativa, ejemplos y conexiones.\n[HABILIDADES]\n• Síntesis Relacional: Conecta conceptos con casos reales mediante [[Enlaces]].',
  },
  event: {
    codePrefix: 'PRO',
    subtitle: 'Proyecto, Torneo o Hito Clave',
    attributes:
      'Periodo = Actual\nImpacto = Alto\nParticipantes = Equipo principal\nResultado = En curso',
    stats: 'Relevancia = 90\nExigencia = 84\nAprendizaje = 92',
    classified:
      'Objetivos, hitos alcanzados y retrospectiva.\n[HABILIDADES]\n• Lecciones Consolidadas: Documenta hallazgos replicables para futuros proyectos.',
  },
});

const ENTITY_TEMPLATES_EN = Object.freeze({
  character: {
    codePrefix: 'PER',
    subtitle: 'Key Person / Figure',
    attributes:
      'Role = Lead Figure\nSpecialty = Analysis & Strategy\nAffiliation = Independent\nOrigin = —\nStatus = Active',
    stats: 'Mastery = 85\nImpact = 82\nConsistency = 80',
    classified:
      'Biographical notes and key takeaways.\n[HABILIDADES]\n• Structural Judgment: Breaks down complex problems into clear decisions.\n• Long-Term Vision: Prioritizes sustainable, high-impact actions.',
  },
  faction: {
    codePrefix: 'ORG',
    subtitle: 'Club, Institution or Team',
    attributes:
      'Type = Club / Organization\nHQ = —\nFounded = —\nLead = —\nStatus = Active',
    stats: 'Structure = 85\nReach = 82\nCohesion = 88',
    classified:
      'Institutional history, principles, and alliances.\n[HABILIDADES]\n• Collaboration Network: Coordinated workflow and continuous improvement.',
  },
  location: {
    codePrefix: 'LOC',
    subtitle: 'City, Space or Environment',
    attributes:
      'Region = —\nSpace Type = City / Venue\nAccess = Public / Open\nKey Notes = —',
    stats: 'Capacity = 85\nAccessibility = 85\nEquipment = 80',
    classified:
      'Geographic context, logistics, and site inventory.\n[HABILIDADES]\n• Prepared Environment: Optimal conditions for its primary purpose.',
  },
  lore: {
    codePrefix: 'CON',
    subtitle: 'Theoretical Framework or Key Concept',
    attributes:
      'Discipline = Systems & Knowledge\nComplexity = Intermediate\nApplication = Practice & Analysis\nSources = Reference documentation',
    stats: 'Clarity = 90\nImpact = 88\nRelevance = 85',
    classified:
      'Operational definition, examples, and connections.\n[HABILIDADES]\n• Relational Synthesis: Connects concepts with real cases via [[Links]].',
  },
  event: {
    codePrefix: 'PRJ',
    subtitle: 'Key Project, Tournament or Milestone',
    attributes:
      'Period = Current\nImpact = High\nParticipants = Core Team\nOutcome = Ongoing',
    stats: 'Relevance = 90\nDemand = 84\nLearning = 92',
    classified:
      'Objectives, milestones achieved, and retrospective.\n[HABILIDADES]\n• Consolidated Lessons: Documents repeatable findings for future projects.',
  },
});

function getEntityTemplate(typeKey) {
  const isEn = (store.config?.ui_prefs?.language || 'es') === 'en';
  const map = isEn ? ENTITY_TEMPLATES_EN : ENTITY_TEMPLATES;
  return map[typeKey] || map.character;
}

let _typeFilter = 'all';
let _factionFilter = '';
let _eraFilter = '';
let _rarityFilter = '';
let _searchQuery = '';
let _graphFactionFilter = '';
let _ledgerSortCol = 'avgStat';
let _ledgerSortAsc = false;
let _worldsDrawerOpen = false;
let _filtersDrawerOpen = false;
let _activeGraphController = null;
let _inlineEditingEntityId = null;
let _inlineEditDraft = null;
let _inlineWikiSearchOpen = false;
let _lastRenderedEntityId = null;
let _activeCodexContainer = null;
let _activeCodexTabParams = null;
const _dossierTabByEntity = new Map();

function formatPortraitMediaLabel(rawPortrait) {
  const val = String(rawPortrait || '').trim();
  if (!val) return tr('Sin imagen asignada (PNG, JPG, WEBP o GIF).', 'No image assigned (PNG, JPG, WEBP or GIF).');
  if (val.startsWith('data:')) {
    const approxKb = Math.max(1, Math.round((val.length * 0.75) / 1024));
    return tr(`Imagen integrada lista (~${approxKb} KB)`, `Embedded image ready (~${approxKb} KB)`);
  }
  return val.length > 52 ? `…${val.slice(-48)}` : val;
}

function parseSkillLineToObj(line) {
  const raw = String(line || '').trim();
  const colonIdx = raw.indexOf(':');
  if (colonIdx > 0 && colonIdx < 60) {
    return { title: raw.slice(0, colonIdx).trim(), desc: raw.slice(colonIdx + 1).trim() };
  }
  return { title: tr('Capacidad / Rasgo', 'Capability / Trait'), desc: raw };
}

function initInlineEditDraft(entity, codexSlug) {
  const rawClassified = String(entity?.tabs?.classified || '');
  const habIdx = rawClassified.indexOf('[HABILIDADES]');
  const classifiedClean = habIdx >= 0 ? rawClassified.slice(0, habIdx).trim() : rawClassified.trim();
  const hasExplicitSkills = habIdx >= 0;
  const extractedSkills = hasExplicitSkills ? extractEntitySkills(entity) : [];
  return {
    codexSlug: codexSlug || '',
    id: entity.id,
    code: entity.code || '',
    type: entity.type || 'character',
    category: entity.category || getEntityDisplayCategory(entity),
    name: entity.name || '',
    subtitle: entity.subtitle || '',
    era: entity.era || '',
    faction_id: entity.faction_id || '',
    portrait: entity.portrait || '',
    tabs: {
      summary: String(entity?.tabs?.summary || ''),
      history: String(entity?.tabs?.history || ''),
      classifiedClean,
    },
    skills: extractedSkills.map(parseSkillLineToObj),
    attributes: (entity.attributes || []).map((a) => ({
      key: String(a.key || ''),
      value: String(a.value || ''),
    })),
    stats: (entity.stats || []).map((s) => ({
      label: String(s.label || ''),
      value: Number(s.value) || 0,
    })),
  };
}

async function commitInlineEditDraft(sourceEntity) {
  if (!_inlineEditDraft || !store.activeCodex) return;
  const cleanName = String(_inlineEditDraft.name || '').trim();
  if (!cleanName) {
    showToast(tr('El nombre de la ficha no puede estar vacío.', 'Entry name cannot be empty.'), 'error');
    return;
  }

  const validSkills = (_inlineEditDraft.skills || [])
    .map((s) => ({ title: String(s.title || '').trim(), desc: String(s.desc || '').trim() }))
    .filter((s) => s.title || s.desc);
  const cleanNotes = String(_inlineEditDraft.tabs?.classifiedClean || '').trim();
  const skillsBlock =
    validSkills.length > 0
      ? `[HABILIDADES]\n${validSkills
          .map(
            (s) =>
              `• ${s.title || tr('Capacidad', 'Capability')}: ${s.desc || tr('Sin descripción', 'No description')}`
          )
          .join('\n')}`
      : '';
  const classifiedFull = [cleanNotes, skillsBlock].filter(Boolean).join('\n\n');

  const cleanedAttrs = (_inlineEditDraft.attributes || [])
    .map((a) => ({ key: String(a.key || '').trim(), value: String(a.value || '').trim() }))
    .filter((a) => a.key);

  const cleanedStats = (_inlineEditDraft.stats || [])
    .map((s) => ({
      label: String(s.label || '').trim(),
      value: Math.max(0, Math.min(100, Math.round(Number(s.value) || 0))),
    }))
    .filter((s) => s.label);

  const preservedDocTab = _dossierTabByEntity.get(sourceEntity.id) || _activeCodexTabParams?.dossierTab || 'summary';
  try {
    const res = await dispatchAction(
      'codex.entity.save',
      {
        codex_slug: store.activeCodex.slug,
        entity: {
          id: sourceEntity.id,
          code: _inlineEditDraft.code || sourceEntity.code,
          type: _inlineEditDraft.type || sourceEntity.type,
          category:
            _inlineEditDraft.category ||
            getTypeLabelForMode(_inlineEditDraft.type, isProMode()) ||
            sourceEntity.category,
          name: cleanName,
          subtitle: String(_inlineEditDraft.subtitle || '').trim(),
          era: String(_inlineEditDraft.era || '').trim(),
          faction_id: _inlineEditDraft.faction_id || null,
          portrait: String(_inlineEditDraft.portrait || ''),
          tabs: {
            summary: String(_inlineEditDraft.tabs?.summary || ''),
            history: String(_inlineEditDraft.tabs?.history || ''),
            classified: classifiedFull,
          },
          attributes: cleanedAttrs,
          stats: cleanedStats,
          relations: Array.isArray(sourceEntity.relations) ? sourceEntity.relations : [],
        },
      },
      { emitEvent: 'codex.entity.updated' }
    );
    const savedId = res?.entity?.id || sourceEntity.id;
    store.selectedCodexEntityId = savedId;
    _inlineEditingEntityId = null;
    _inlineEditDraft = null;
    _inlineWikiSearchOpen = false;
    _dossierTabByEntity.set(savedId, preservedDocTab);
    showToast(tr('Cambios guardados en la Wiki.', 'Changes saved to Wiki.'), 'success', 1800);
    if (_activeCodexContainer) {
      const params = _activeCodexTabParams || {};
      params.viewMode = 'entity';
      params.entityId = savedId;
      params.dossierTab = preservedDocTab;
      params.softUpdate = true;
      renderCodexModule(_activeCodexContainer, params);
    }
  } catch (err) {
    showToast(err.message || tr('No se pudieron guardar los cambios.', 'Could not save changes.'), 'error');
  }
}

function getTypeLabelForMode(type, pro = isProMode()) {
  if (pro) {
    if (type === 'character') return tr('Persona', 'Person');
    if (type === 'faction') return tr('Organización', 'Organization');
  }
  switch (type) {
    case 'character':
      return tr('Personaje', 'Character');
    case 'faction':
      return tr('Club / Organización', 'Club / Organization');
    case 'location':
      return tr('Lugar', 'Location');
    case 'lore':
      return tr('Concepto', 'Concept');
    case 'event':
      return tr('Proyecto / Hito', 'Project / Milestone');
    default:
      return ENTITY_TYPE_LABELS[type] || type || tr('Ficha', 'Entry');
  }
}

function getEntityEditorialBadge(entity, pro = isProMode()) {
  if (!pro) {
    return {
      text: extractEntityRarity(entity),
      className: 'tag tag-amber rpg-only',
    };
  }
  const attrs = entity?.attributes || [];
  const statusAttr = attrs.find(
    (a) =>
      a.key.toLowerCase() === 'estado' ||
      a.key.toLowerCase() === 'prioridad' ||
      a.key.toLowerCase() === 'status' ||
      a.key.toLowerCase() === 'priority'
  );
  const rawStatus = statusAttr ? String(statusAttr.value || '').trim() : '';
  const cleanStatus = rawStatus && !rawStatus.includes('★') ? rawStatus : '';
  const avg = computeEntityAvgStat(entity);
  if (avg >= 88) {
    return {
      text: cleanStatus
        ? `${tr('Prioridad Alta', 'High Priority')} · ${cleanStatus}`
        : tr('Prioridad Alta · Activo', 'High Priority · Active'),
      className: 'tag tag-cyan wiki-editorial-badge',
    };
  }
  if (avg >= 78) {
    return {
      text: cleanStatus ? `${tr('Referencia', 'Reference')} · ${cleanStatus}` : tr('Referencia', 'Reference'),
      className: 'tag wiki-editorial-badge',
    };
  }
  return {
    text: cleanStatus || tr('Archivo', 'Archive'),
    className: 'tag wiki-editorial-badge',
  };
}

export function cleanupCodexGraph() {
  if (_activeGraphController) {
    _activeGraphController.destroy();
    _activeGraphController = null;
  }
}

export function getActiveEntities() {
  if (!store.activeCodex || !Array.isArray(store.activeCodex.entities)) return [];
  return store.activeCodex.entities.filter((e) => !e.deleted_at);
}

function resolveWikiTarget(rawTarget, entities) {
  const needle = rawTarget.trim().toLowerCase();
  if (!needle) return null;
  return (
    entities.find((e) => e.name.toLowerCase() === needle || e.code.toLowerCase() === needle) || null
  );
}

export function initialsFromName(name) {
  const parts = String(name || 'WK')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return String(parts[0] || 'WK').slice(0, 2).toUpperCase();
}

function extractEntityRarity(entity) {
  const attrs = entity?.attributes || [];
  const rarityAttr = attrs.find(
    (a) =>
      a.key.toLowerCase().includes('rareza') ||
      a.key.toLowerCase().includes('rango') ||
      a.key.toLowerCase().includes('rarity') ||
      a.key.toLowerCase().includes('rank') ||
      a.value.includes('★')
  );
  if (rarityAttr && rarityAttr.value) return rarityAttr.value.trim();
  const avg = computeEntityAvgStat(entity);
  if (avg >= 88) return '★ 6';
  if (avg >= 78) return '★ 5';
  return '★ 4';
}

function extractEntityClassRole(entity) {
  const attrs = entity?.attributes || [];
  const roleAttr = attrs.find(
    (a) =>
      a.key.toLowerCase().includes('clase') ||
      a.key.toLowerCase().includes('rol') ||
      a.key.toLowerCase().includes('disciplina') ||
      a.key.toLowerCase().includes('tipo') ||
      a.key.toLowerCase().includes('role') ||
      a.key.toLowerCase().includes('type')
  );
  return roleAttr ? roleAttr.value : getTypeLabelForMode(entity.type, isProMode());
}

function computeEntityAvgStat(entity) {
  const stats = entity?.stats || [];
  if (stats.length === 0) return 0;
  const total = stats.reduce((acc, s) => acc + (Number(s.value) || 0), 0);
  return Math.round(total / stats.length);
}

function extractEntitySkills(entity) {
  const raw = String(entity?.tabs?.classified || '');
  const idx = raw.indexOf('[HABILIDADES]');
  if (idx >= 0) {
    const block = raw.slice(idx + '[HABILIDADES]'.length).trim();
    const lines = block
      .split('\n')
      .map((l) => l.replace(/^[•\-*]\s*/, '').trim())
      .filter(Boolean);
    if (lines.length > 0) return lines;
  }
  const attrs = (entity?.attributes || []).filter(
    (a) =>
      a.key.toLowerCase().includes('especialidad') ||
      a.key.toLowerCase().includes('doctrina') ||
      a.key.toLowerCase().includes('aplicación') ||
      a.key.toLowerCase().includes('rol') ||
      a.key.toLowerCase().includes('specialty') ||
      a.key.toLowerCase().includes('role')
  );
  if (attrs.length > 0) {
    return attrs.map((a) => `${a.key}: ${a.value}`);
  }
  return [tr('Especialización general registrada en el expediente principal.', 'General specialization recorded in the main entry.')];
}

function appendInlineWikiTokens(parentEl, rawSegment, entities, onNavigateEntity, onCreateMissingEntity) {
  const segment = String(rawSegment || '');
  const tokenRegex = /(\[\[[^[\]\n]{1,180}\]\]|\*\*[^*\n]{1,180}\*\*)/g;
  let lastIdx = 0;
  let match;

  while ((match = tokenRegex.exec(segment)) !== null) {
    if (match.index > lastIdx) {
      parentEl.appendChild(text(segment.slice(lastIdx, match.index)));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      parentEl.appendChild(h('strong', null, token.slice(2, -2)));
    } else if (token.startsWith('[[') && token.endsWith(']]')) {
      const inner = token.slice(2, -2);
      const [targetRaw, aliasRaw] = inner.split('|');
      const targetName = (targetRaw || '').trim();
      const displayLabel = (aliasRaw || targetName).trim();
      const targetEntity = resolveWikiTarget(targetName, entities);

      if (targetEntity) {
        const linkSpan = h(
          'span',
          {
            class: 'wikilink',
            tabindex: '0',
            role: 'link',
            onMouseEnter: (e) => {
              const pro = isProMode();
              const badge = getEntityEditorialBadge(targetEntity, pro);
              const excerpt = (targetEntity.tabs?.summary || '')
                .replace(/\[\[|\]\]|\*\*|^#{1,3}\s*/gm, '')
                .slice(0, 150);
              showTooltip(
                h(
                  'div',
                  { style: { display: 'flex', flexDirection: 'column', gap: '4px' } },
                  h(
                    'div',
                    { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
                    h('span', { class: 'code-pill' }, targetEntity.code),
                    h(
                      'span',
                      { class: TYPE_TAG_CLASS[targetEntity.type] || 'tag' },
                      getTypeLabelForMode(targetEntity.type, pro)
                    ),
                    h('span', { class: badge.className }, badge.text)
                  ),
                  h('div', { style: { fontWeight: '600', color: 'var(--text-primary)' } }, targetEntity.name),
                  targetEntity.subtitle
                    ? h('div', { style: { color: 'var(--text-secondary)', fontSize: '11.5px' } }, targetEntity.subtitle)
                    : null,
                  excerpt
                    ? h(
                        'div',
                        { style: { marginTop: '2px', color: 'var(--text-secondary)', fontSize: '11.5px' } },
                        `${excerpt}…`
                      )
                    : null
                ),
                e.clientX,
                e.clientY
              );
            },
            onMouseLeave: () => hideTooltip(),
            onClick: (e) => {
              e.preventDefault();
              hideTooltip();
              onNavigateEntity(targetEntity.id, {
                newTab: true,
                background: Boolean(e.ctrlKey || e.metaKey),
              });
            },
            onAuxClick: (e) => {
              if (e.button === 1) {
                e.preventDefault();
                hideTooltip();
                onNavigateEntity(targetEntity.id, { newTab: true, background: true });
              }
            },
            onKeydown: (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                hideTooltip();
                onNavigateEntity(targetEntity.id, { newTab: true, background: false });
              }
            },
          },
          displayLabel
        );
        parentEl.appendChild(linkSpan);
      } else {
        const brokenSpan = h(
          'span',
          {
            class: 'wikilink broken',
            tabindex: '0',
            role: 'button',
            onMouseEnter: (e) => {
              showTooltip(
                h(
                  'div',
                  null,
                  h(
                    'div',
                    { style: { color: 'var(--accent-amber)', fontWeight: '500', fontSize: '11.5px' } },
                    tr('Ficha aún no creada', 'Entry not created yet')
                  ),
                  h(
                    'div',
                    { style: { color: 'var(--text-secondary)', fontSize: '11.5px' } },
                    tr(`Haz clic para crear "${targetName}" con plantilla.`, `Click to create "${targetName}" from template.`)
                  )
                ),
                e.clientX,
                e.clientY
              );
            },
            onMouseLeave: () => hideTooltip(),
            onClick: () => {
              hideTooltip();
              onCreateMissingEntity(targetName);
            },
          },
          `${displayLabel} +`
        );
        parentEl.appendChild(brokenSpan);
      }
    }
    lastIdx = tokenRegex.lastIndex;
  }

  if (lastIdx < segment.length) {
    parentEl.appendChild(text(segment.slice(lastIdx)));
  }
}

/**
 * Tokenizador seguro de texto plano / Markdown -> Nodos DOM (CERO innerHTML).
 * Soporta ## Secciones, ### Subsecciones, listas (- / • / *), **negritas** y [[WikiLinks]].
 */
export function renderSafeWikiContent(rawText, entities, onNavigateEntity, onCreateMissingEntity) {
  const frag = document.createDocumentFragment();
  const safeStr = typeof rawText === 'string' ? rawText : '';
  if (!safeStr.trim()) {
    frag.appendChild(
      h(
        'p',
        { style: { color: 'var(--text-muted)', fontStyle: 'italic' } },
        tr(
          'Sin contenido en esta sección. Haz clic en "Modo Edición" para redactar.',
          'No content in this section yet. Click "Edit Mode" to start writing.'
        )
      )
    );
    return frag;
  }

  const lines = safeStr.replace(/\r\n/g, '\n').split('\n');
  let paraBuffer = [];
  let listEl = null;

  const flushPara = () => {
    if (paraBuffer.length === 0) return;
    const pEl = h('p', { class: 'dossier-paragraph selectable' });
    appendInlineWikiTokens(pEl, paraBuffer.join('\n'), entities, onNavigateEntity, onCreateMissingEntity);
    frag.appendChild(pEl);
    paraBuffer = [];
  };

  const flushList = () => {
    if (!listEl) return;
    frag.appendChild(listEl);
    listEl = null;
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushPara();
      flushList();
      continue;
    }

    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      flushPara();
      flushList();
      const level = headingMatch[1].length;
      const headingText = headingMatch[2].trim();
      const isH3 = level >= 3;
      const headingEl = h(isH3 ? 'h3' : 'h2', {
        class: isH3 ? 'wiki-prose-h3 selectable' : 'wiki-prose-h2 selectable',
        style: isH3
          ? {
              margin: '14px 0 6px',
              fontSize: '14.5px',
              fontWeight: '650',
              color: 'var(--text-primary)',
              lineHeight: '1.35',
            }
          : {
              margin: '20px 0 8px',
              fontSize: '17px',
              fontWeight: '700',
              color: 'var(--text-primary)',
              lineHeight: '1.3',
              paddingBottom: '5px',
              borderBottom: '1px solid var(--border-hairline)',
            },
      });
      appendInlineWikiTokens(headingEl, headingText, entities, onNavigateEntity, onCreateMissingEntity);
      frag.appendChild(headingEl);
      continue;
    }

    const bulletMatch = /^\s*(?:•|-|\*)\s+(.+)$/.exec(rawLine);
    if (bulletMatch) {
      flushPara();
      if (!listEl) {
        listEl = h('ul', {
          class: 'wiki-prose-list selectable',
          style: {
            margin: '0 0 12px 0',
            paddingLeft: '20px',
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
          },
        });
      }
      const liEl = h('li', { style: { lineHeight: '1.6', color: 'var(--text-primary)' } });
      appendInlineWikiTokens(liEl, bulletMatch[1].trim(), entities, onNavigateEntity, onCreateMissingEntity);
      listEl.appendChild(liEl);
      continue;
    }

    flushList();
    paraBuffer.push(rawLine);
  }

  flushPara();
  flushList();
  return frag;
}

export function openCodexSchemaModal() {
  const codex = store.activeCodex;
  if (!codex) return;

  const currPreset = codex.schema_preset || 'custom';
  const currCats = getCodexCategories(codex);
  const currFields = getCodexCustomFields(codex);

  const selPreset = h(
    'select',
    { class: 'select' },
    ...Object.values(WIKI_SCHEMA_PRESETS).map((p) =>
      h('option', { value: p.id, selected: currPreset === p.id }, getPresetDisplayLabel(p))
    )
  );
  const inCats = h('input', {
    type: 'text',
    class: 'input',
    value: currCats.join(', '),
    placeholder: tr('Ej. Jugadores, Clubes, Estadios', 'e.g. Players, Clubs, Stadiums'),
  });
  const taFields = h(
    'textarea',
    {
      class: 'textarea mono',
      style: { minHeight: '95px' },
      placeholder: tr('Campo = Valor por defecto (uno por línea)', 'Field = Default value (one per line)'),
    },
    currFields.map((f) => `${f.label} = ${f.default_value || ''}`).join('\n')
  );

  selPreset.addEventListener('change', () => {
    const p = WIKI_SCHEMA_PRESETS[selPreset.value];
    if (p) {
      inCats.value = getPresetDisplayCategories(p).join(', ');
      taFields.value = p.customFields.map((f) => `${f.label} = ${f.default_value || ''}`).join('\n');
    }
  });

  openModal({
    title: tr(`Configurar Categorías y Campos · ${codex.title}`, `Configure Categories & Fields · ${codex.title}`),
    width: '540px',
    body: h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
      h(
        'label',
        { class: 'inspector-field' },
        h(
          'span',
          { class: 'inspector-label', style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
          tr('Plantilla de Esquema', 'Schema Template'),
          buildWikiHelpBtn('templates')
        ),
        selPreset
      ),
      h(
        'label',
        { class: 'inspector-field' },
        h('span', { class: 'inspector-label' }, tr('Categorías de fichas (separadas por coma)', 'Entry categories (comma-separated)')),
        inCats
      ),
      h(
        'label',
        { class: 'inspector-field' },
        h(
          'span',
          { class: 'inspector-label' },
          tr('Campos personalizados sugeridos (Nombre = Valor por defecto)', 'Suggested custom fields (Name = Default value)')
        ),
        taFields
      )
    ),
    footer: [
      h('button', { type: 'button', class: 'btn', onClick: () => closeModal() }, tr('Cancelar', 'Cancel')),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-primary',
          onClick: async () => {
            const categories = inCats.value
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean);
            const customFields = taFields.value
              .split('\n')
              .map((l) => l.trim())
              .filter(Boolean)
              .map((line) => {
                const idx = line.indexOf('=');
                const lbl = (idx >= 0 ? line.slice(0, idx) : line).trim();
                const def = idx >= 0 ? line.slice(idx + 1).trim() : '';
                return { key: lbl, label: lbl, default_value: def };
              })
              .filter((f) => f.label);
            if (categories.length === 0) {
              showToast(tr('Define al menos una categoría.', 'Define at least one category.'), 'error');
              return;
            }
            try {
              await dispatchAction('codex.manage', {
                op: 'update_schema',
                slug: codex.slug,
                schema_preset: selPreset.value,
                categories,
                custom_fields: customFields,
              });
              _typeFilter = 'all';
              _rarityFilter = '';
              closeModal();
              showToast(tr('Categorías y campos de la Wiki guardados.', 'Wiki categories and fields saved.'), 'success', 2200);
            } catch (err) {
              showToast(err.message, 'error');
            }
          },
        },
        tr('Guardar esquema', 'Save schema')
      ),
    ],
  });
}

function slugifyCodexTitle(rawTitle) {
  return String(rawTitle || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
}

export function openCodexDbModal(mode = 'create', targetCodex = null) {
  const codex = targetCodex || store.activeCodex;
  const isRename = mode === 'rename';
  const isDup = mode === 'duplicate';

  const inTitle = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '200',
    value: isRename && codex ? codex.title : '',
    placeholder: tr('Ej. Liga Profesional / Apuntes Facultad', 'e.g. Pro League / Study Notes'),
  });
  const inSlug = h('input', {
    type: 'text',
    class: 'input mono',
    maxlength: '60',
    value: isDup && codex ? `${codex.slug}_${tr('copia', 'copy')}` : '',
    placeholder: tr('identificador_archivo (letras, números, _)', 'file_identifier (letters, numbers, _)'),
  });
  let slugManuallyEdited = false;
  inSlug.addEventListener('input', () => {
    slugManuallyEdited = true;
  });
  if (!isRename && !isDup) {
    inTitle.addEventListener('input', () => {
      if (!slugManuallyEdited) {
        inSlug.value = slugifyCodexTitle(inTitle.value);
      }
    });
  }
  const inDesc = h(
    'textarea',
    { class: 'textarea', maxlength: '2000', placeholder: tr('Descripción de la Wiki...', 'Wiki description...') },
    isRename && codex ? codex.description || '' : ''
  );

  const defaultPreset = WIKI_SCHEMA_PRESETS.deportes;
  const selPreset = h(
    'select',
    { class: 'select' },
    ...Object.values(WIKI_SCHEMA_PRESETS).map((p) =>
      h('option', { value: p.id, selected: p.id === defaultPreset.id }, getPresetDisplayLabel(p))
    )
  );
  const inPresetCats = h('input', {
    type: 'text',
    class: 'input',
    value: getPresetDisplayCategories(defaultPreset).join(', '),
    placeholder: tr('Categorías separadas por coma', 'Comma-separated categories'),
  });
  selPreset.addEventListener('change', () => {
    const p = WIKI_SCHEMA_PRESETS[selPreset.value];
    if (p) inPresetCats.value = getPresetDisplayCategories(p).join(', ');
  });

  openModal({
    title: isRename
      ? tr(`Editar Wiki · ${codex?.title || ''}`, `Edit Wiki · ${codex?.title || ''}`)
      : isDup
        ? tr('Duplicar Wiki', 'Duplicate Wiki')
        : tr('Crear Nueva Wiki', 'Create New Wiki'),
    width: '520px',
    body: h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
      !isDup
        ? h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Título de la Wiki', 'Wiki Title')), inTitle)
        : null,
      !isRename
        ? h(
            'label',
            { class: 'inspector-field' },
            h('span', { class: 'inspector-label' }, tr('Identificador (.codex.json)', 'Identifier (.codex.json)')),
            inSlug
          )
        : null,
      !isRename && !isDup
        ? h(
            'label',
            { class: 'inspector-field' },
            h(
              'span',
              { class: 'inspector-label', style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
              tr('Plantilla de Categorías y Campos', 'Category & Field Template'),
              buildWikiHelpBtn('templates')
            ),
            selPreset
          )
        : null,
      !isRename && !isDup
        ? h(
            'label',
            { class: 'inspector-field' },
            h('span', { class: 'inspector-label' }, tr('Categorías iniciales', 'Initial categories')),
            inPresetCats
          )
        : null,
      !isDup
        ? h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Descripción', 'Description')), inDesc)
        : null
    ),
    footer: [
      h('button', { type: 'button', class: 'btn', onClick: () => closeModal() }, tr('Cancelar', 'Cancel')),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-primary',
          onClick: async () => {
            try {
              if (isRename) {
                if (!inTitle.value.trim()) {
                  showToast(tr('El título de la Wiki es obligatorio.', 'Wiki title is required.'), 'error');
                  return;
                }
                await dispatchAction('codex.manage', {
                  op: 'rename',
                  slug: codex.slug,
                  title: inTitle.value,
                  description: inDesc.value,
                });
              } else if (isDup) {
                await dispatchAction('codex.manage', {
                  op: 'duplicate',
                  slug: codex.slug,
                  new_slug: inSlug.value,
                });
              } else {
                if (!inTitle.value.trim()) {
                  showToast(tr('El título de la Wiki es obligatorio.', 'Wiki title is required.'), 'error');
                  return;
                }
                const derivedSlug = inSlug.value.trim() || slugifyCodexTitle(inTitle.value) || `wiki_${Date.now()}`;
                const preset = WIKI_SCHEMA_PRESETS[selPreset.value] || WIKI_SCHEMA_PRESETS.custom;
                const categories = inPresetCats.value
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean);
                await dispatchAction('codex.manage', {
                  op: 'create',
                  title: inTitle.value,
                  slug: derivedSlug,
                  description: inDesc.value,
                  schema_preset: preset.id,
                  categories: categories.length > 0 ? categories : getPresetDisplayCategories(preset),
                  custom_fields: preset.customFields,
                });
                _typeFilter = 'all';
                _factionFilter = '';
                _eraFilter = '';
                _rarityFilter = '';
                _searchQuery = '';
                _graphFactionFilter = '';
                _filtersDrawerOpen = false;
                store.selectedCodexEntityId = null;
              }
              closeModal();
              showToast(tr('Wiki actualizada.', 'Wiki updated.'), 'success', 2000);
            } catch (err) {
              showToast(err.message, 'error');
            }
          },
        },
        tr('Guardar', 'Save')
      ),
    ],
  });
}

export function openImportCodexModal() {
  openModal({
    title: tr('Importar archivo .codex.json', 'Import .codex.json file'),
    body: h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '10px', color: 'var(--text-secondary)', fontSize: '12.5px' } },
      h('p', { style: { margin: '0' } }, tr('Elige cómo deseas integrar el archivo externo validado:', 'Choose how to integrate the validated external file:')),
      h(
        'div',
        null,
        tr(
          '• Cargar como nueva base activa: importa el archivo como códice independiente.',
          '• Load as new active base: imports the file as a standalone Wiki.'
        )
      ),
      h(
        'div',
        null,
        tr(
          '• Fusionar en la base actual: incorpora sus fichas resolviendo conflictos de ID automáticamente.',
          '• Merge into current base: adds its entries while automatically resolving ID conflicts.'
        )
      )
    ),
    footer: [
      h('button', { type: 'button', class: 'btn', onClick: () => closeModal() }, tr('Cancelar', 'Cancel')),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-cyan',
          onClick: async () => {
            closeModal();
            try {
              const res = await callDialog('import_codex:merge');
              if (res.cancelled) return;
              store.activeCodex = res.codex;
              store.codexList = res.codex_list;
              store.config = { ...store.config, ...res.config };
              bus.emit('state.updated', { action: 'codex.imported', result: res });
              showToast(tr('Códice fusionado correctamente.', 'Wiki merged successfully.'), 'success');
            } catch (err) {
              showToast(err.message, 'error');
            }
          },
        },
        tr('Fusionar en actual', 'Merge into current')
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-primary',
          onClick: async () => {
            closeModal();
            try {
              const res = await callDialog('import_codex:replace');
              if (res.cancelled) return;
              store.activeCodex = res.codex;
              store.codexList = res.codex_list;
              store.config = { ...store.config, ...res.config };
              const first = res.codex.entities.find((e) => !e.deleted_at);
              store.selectedCodexEntityId = first ? first.id : null;
              bus.emit('state.updated', { action: 'codex.imported', result: res });
              showToast(tr('Códice importado y activado.', 'Wiki imported and activated.'), 'success');
            } catch (err) {
              showToast(err.message, 'error');
            }
          },
        },
        tr('Cargar base', 'Load base')
      ),
    ],
  });
}

export async function exportActiveCodex(entityId = null) {
  try {
    const cmd = entityId ? `export_codex:${entityId}` : 'export_codex';
    const res = await callDialog(cmd);
    if (!res.cancelled) {
      showToast(tr('Archivo .codex.json exportado.', '.codex.json file exported.'), 'success', 2200);
    }
  } catch (err) {
    showToast(err.message, 'error');
  }
}

/**
 * Modal de creación / edición de entidad con Plantillas Automáticas por Categoría.
 */
export function openEntityEditorModal(existing = null, prefillName = '') {
  if (!store.activeCodex) return;
  const isEdit = Boolean(existing);
  const pro = isProMode();
  const entities = getActiveEntities();
  const factions = entities.filter((e) => e.type === 'faction');
  const defaultType = isEdit ? existing.type : 'character';
  const defaultTpl = getEntityTemplate(defaultType);

  let draftPortrait = isEdit ? (existing.portrait || '') : '';

  const inCode = h('input', {
    type: 'text',
    class: 'input mono',
    maxlength: '32',
    value: isEdit
      ? existing.code
      : `${defaultTpl.codePrefix}-${String(entities.length + 1).padStart(2, '0')}`,
  });

  const wikiCats = getCodexCategories(store.activeCodex);
  const wikiFields = getCodexCustomFields(store.activeCodex);
  const defaultCategory = isEdit
    ? getEntityDisplayCategory(existing)
    : wikiCats.includes(_typeFilter)
      ? _typeFilter
      : wikiCats[0];

  const selType = h(
    'select',
    { class: 'select' },
    ...Object.keys(ENTITY_TYPE_LABELS).map((k) =>
      h('option', { value: k, selected: k === defaultType }, getTypeLabelForMode(k, pro))
    )
  );
  const selCategory = h(
    'select',
    { class: 'select' },
    ...wikiCats.map((cat) => h('option', { value: cat, selected: cat === defaultCategory }, cat))
  );

  const inName = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '200',
    value: isEdit ? existing.name : prefillName,
    placeholder: tr('Nombre de la ficha...', 'Entry name...'),
  });
  const inSub = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '200',
    value: isEdit ? existing.subtitle : defaultTpl.subtitle,
    placeholder: tr('Subtítulo, cargo o especialidad...', 'Subtitle, role or specialty...'),
  });
  const inEra = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '100',
    value: isEdit ? existing.era : store.activeCodex.eras[0] || '',
    placeholder: tr('Etapa o periodo...', 'Era or period...'),
  });
  const existingYearVal =
    existing?.year ??
    (existing?.attributes || []).find((a) => /^(año|year)$/i.test(String(a?.key || '').trim()))?.value ??
    '';
  const inYear = h('input', {
    type: 'text',
    class: 'input mono',
    maxlength: '24',
    'data-wiki-year-input': '1',
    value: isEdit ? String(existingYearVal || '') : '',
    placeholder: tr('Ej: 1999 o -300', 'E.g. 1999 or -300'),
  });
  const selFaction = h(
    'select',
    { class: 'select' },
    h('option', { value: '' }, tr('Sin club u organización', 'No club or organization')),
    ...factions.map((f) =>
      h('option', { value: f.id, selected: isEdit && existing.faction_id === f.id }, `${f.code} · ${f.name}`)
    )
  );

  const taSummary = h(
    'textarea',
    {
      class: 'textarea',
      style: { minHeight: '96px' },
      maxlength: '250000',
      placeholder: tr(
        'Escribe usando [[Nombre de Ficha]] para enlazar entradas y **texto** para resaltar...',
        'Write using [[Entry Name]] to link entries and **text** for bold...'
      ),
    },
    isEdit ? existing.tabs.summary : ''
  );
  const taHistory = h(
    'textarea',
    {
      class: 'textarea',
      style: { minHeight: '76px' },
      maxlength: '250000',
      placeholder: tr('Archivo 1: Historia, trayectoria y contexto...', 'Archive 1: History, background and context...'),
    },
    isEdit ? existing.tabs.history : ''
  );
  const taClassified = h(
    'textarea',
    {
      class: 'textarea',
      style: { minHeight: '84px' },
      maxlength: '250000',
      placeholder: tr('Archivo 2: Notas y bloque [HABILIDADES]...', 'Archive 2: Notes and [HABILIDADES] block...'),
    },
    isEdit ? existing.tabs.classified : defaultTpl.classified
  );

  const customDefaultAttrs =
    wikiFields.length > 0 ? wikiFields.map((f) => `${f.label} = ${f.default_value || ''}`).join('\n') : defaultTpl.attributes;
  const attrsStr = isEdit
    ? (existing.attributes || []).map((a) => `${a.key} = ${a.value}`).join('\n')
    : customDefaultAttrs;
  const taAttrs = h(
    'textarea',
    { class: 'textarea mono', style: { minHeight: '82px' }, placeholder: tr('Clave = Valor (una por línea)', 'Key = Value (one per line)') },
    attrsStr
  );

  const statsStr = isEdit
    ? (existing.stats || []).map((s) => `${s.label} = ${s.value}`).join('\n')
    : defaultTpl.stats;
  const taStats = h(
    'textarea',
    { class: 'textarea mono', style: { minHeight: '82px' }, placeholder: tr('Parámetro = 85 (0 a 100)', 'Indicator = 85 (0 to 100)') },
    statsStr
  );

  const mediaPreviewBox = h('div', {
    class: 'wiki-media-preview wiki-hero-frame',
    style: {
      width: '64px',
      height: '64px',
      padding: '3px',
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      boxSizing: 'border-box',
    },
  });
  const btnRemoveMedia = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-sm btn-ghost',
      onClick: () => {
        draftPortrait = '';
        refreshMediaPreview();
      },
    },
    colorIcon('trash', 12, 'var(--accent-danger, #FB7185)'),
    tr('Quitar imagen', 'Remove image')
  );
  const mediaStatusLabel = h('span', { class: 'sub-hint', style: { overflowWrap: 'anywhere' } }, '');

  function refreshMediaPreview() {
    clear(mediaPreviewBox);
    const imgEl = createPortraitImg(
      draftPortrait,
      'wiki-media-thumb',
      inName.value || tr('Imagen de ficha', 'Entry image'),
      { contain: true, compactFallback: true, maxHeight: '56px' }
    );
    if (imgEl) {
      mediaPreviewBox.appendChild(imgEl);
      mediaStatusLabel.textContent = formatPortraitMediaLabel(draftPortrait);
      mediaStatusLabel.title = draftPortrait.startsWith('data:') ? '' : draftPortrait;
      btnRemoveMedia.style.display = '';
    } else {
      mediaPreviewBox.appendChild(colorIcon('image', 20, 'var(--accent-cyan, #38BDF8)'));
      mediaStatusLabel.textContent = formatPortraitMediaLabel('');
      mediaStatusLabel.title = '';
      btnRemoveMedia.style.display = 'none';
    }
  }
  refreshMediaPreview();

  const btnUploadMedia = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-sm wiki-media-upload-btn',
      onClick: async () => {
        btnUploadMedia.disabled = true;
        try {
          const res = await callPickAndSaveMedia('codex');
          if (!res || res.cancelled) return;
          draftPortrait = res.rel_path || '';
          refreshMediaPreview();
          showToast(tr('Imagen / GIF guardada localmente.', 'Image / GIF saved locally.'), 'success', 1800);
        } catch (err) {
          showToast(err.message || tr('No se pudo cargar la imagen.', 'Could not load image.'), 'error');
        } finally {
          btnUploadMedia.disabled = false;
        }
      },
    },
    colorIcon('image', 13, 'var(--accent-cyan, #38BDF8)'),
    tr('Subir Imagen / GIF', 'Upload Image / GIF')
  );

  const mediaRow = h(
    'div',
    { class: 'wiki-media-row' },
    mediaPreviewBox,
    h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '4px', flex: '1', minWidth: '0' } },
      h('span', { class: 'inspector-label' }, tr('Imagen / Escudo / GIF', 'Image / Crest / GIF')),
      mediaStatusLabel
    ),
    btnUploadMedia,
    btnRemoveMedia
  );

  let syncAttrRowsFromText = () => {};
  let syncStatRowsFromText = () => {};
  let attrRows = [];
  let statRows = [];

  const parseKvLines = (txt) =>
    String(txt || '')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.includes('='))
      .map((l) => {
        const i = l.indexOf('=');
        return { key: l.slice(0, i).trim(), value: l.slice(i + 1).trim() };
      })
      .filter((r) => r.key || r.value);

  const serializeKvRows = (rows) =>
    rows
      .filter((r) => r.key.trim())
      .map((r) => `${r.key.trim()} = ${r.value.trim()}`)
      .join('\n');

  const defaultAttrRows = parseKvLines(customDefaultAttrs);

  const inWikiQuery = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '160',
    value: isEdit ? existing.name : prefillName,
    placeholder: tr(
      'Término en Wikipedia (ej. Boca Juniors, Alan Turing, París...)',
      'Wikipedia term (e.g. Alan Turing, Paris,FC Barcelona...)'
    ),
  });
  let wikiQueryTouched = false;
  inWikiQuery.addEventListener('input', () => {
    wikiQueryTouched = true;
  });
  inName.addEventListener('input', () => {
    if (!wikiQueryTouched) inWikiQuery.value = inName.value;
  });

  const btnWikiAutofill = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-sm btn-soft wiki-autofill-btn',
      onClick: async () => {
        const searchTerm = (inWikiQuery.value || inName.value).trim();
        if (!searchTerm) {
          showToast(tr('Escribe un nombre o término para consultar Wikipedia.', 'Enter a name or term to query Wikipedia.'), 'info');
          inWikiQuery.focus();
          return;
        }
        btnWikiAutofill.disabled = true;
        const labelSpan = btnWikiAutofill.querySelector('.wiki-autofill-label');
        if (labelSpan) labelSpan.textContent = tr('Consultando Wikipedia...', 'Fetching Wikipedia...');
        try {
          const res = await callFetchMarketData({
            kind: 'wikipedia',
            term: searchTerm,
            lang: store.config?.ui_prefs?.language || 'es',
          });
          const imported = buildWikipediaImportPayload(res, searchTerm);
          if (!imported.markdownBody && !imported.localPortrait && imported.attributes.length === 0) {
            showToast(tr(`No se encontró un artículo claro para "${searchTerm}".`, `No clear article found for "${searchTerm}".`), 'info');
            return;
          }
          if (!inName.value.trim() || (!isEdit && inName.value.trim().toLowerCase() === searchTerm.toLowerCase())) {
            inName.value = imported.title;
          }
          if (imported.markdownBody) {
            if (!isEdit || !inSub.value.trim() || inSub.value === defaultTpl.subtitle) {
              inSub.value = imported.suggestedSubtitle;
            }
            taSummary.value = imported.markdownBody;
          }
          if (imported.attributes.length > 0) {
            const currentRows = parseKvLines(taAttrs.value);
            const merged = mergeImportedAttributes(currentRows, imported.attributes, {
              isEdit,
              defaultRows: defaultAttrRows,
            });
            taAttrs.value = serializeKvRows(merged);
            syncAttrRowsFromText();
          }
          if (imported.localPortrait) {
            draftPortrait = imported.localPortrait;
            refreshMediaPreview();
          }
          const secMsg =
            imported.sectionsCount > 0
              ? tr(`${imported.sectionsCount} secciones`, `${imported.sectionsCount} sections`)
              : tr('resumen', 'summary');
          const attrMsg =
            imported.attributes.length > 0
              ? tr(` · ${imported.attributes.length} props Infobox`, ` · ${imported.attributes.length} Infobox props`)
              : '';
          showToast(
            tr(
              `Wikipedia: "${imported.title}" (${secMsg}${attrMsg}) importado.`,
              `Wikipedia: "${imported.title}" (${secMsg}${attrMsg}) imported.`
            ),
            'success',
            2600
          );
        } catch (err) {
          showToast(err.message || tr('Error al consultar Wikipedia desde Python.', 'Failed to fetch Wikipedia from Python.'), 'error');
        } finally {
          btnWikiAutofill.disabled = false;
          if (labelSpan) labelSpan.textContent = tr('Autocompletar con Wikipedia', 'Autofill with Wikipedia');
        }
      },
    },
    colorIcon('globe', 13, 'var(--accent-cyan, #38BDF8)'),
    h('span', { class: 'wiki-autofill-label' }, tr('Autocompletar con Wikipedia', 'Autofill with Wikipedia'))
  );

  const wikiAutofillBar = h(
    'div',
    { class: 'wiki-autofill-bar' },
    inWikiQuery,
    btnWikiAutofill,
    buildWikiHelpBtn('wikipedia')
  );

  function applyCategoryTemplate(typeKey) {
    const tpl = getEntityTemplate(typeKey);
    if (!isEdit) {
      inCode.value = `${tpl.codePrefix}-${String(entities.length + 1).padStart(2, '0')}`;
      inSub.value = tpl.subtitle;
    }
    taAttrs.value = tpl.attributes;
    taStats.value = tpl.stats;
    taClassified.value = tpl.classified;
    syncAttrRowsFromText();
    syncStatRowsFromText();
  }

  selType.addEventListener('change', () => {
    if (!isEdit) {
      applyCategoryTemplate(selType.value);
    }
  });

  const btnApplyTpl = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-sm btn-ghost',
      title: tr('Cargar campos sugeridos según el Tipo Base', 'Load suggested fields for Base Type'),
      onClick: () => {
        applyCategoryTemplate(selType.value);
        showToast(tr(`Plantilla de ${getTypeLabelForMode(selType.value)} aplicada.`, `${getTypeLabelForMode(selType.value)} template applied.`), 'info', 1600);
      },
    },
    colorIcon('sparkle', 12, 'var(--accent-amber, #FBBF24)'),
    tr('Plantilla', 'Template')
  );

  // =========================================================================
  // EDITOR ORGANIZADO EN 3 PESTAÑAS LIMPIAS (Identidad · Contenido · Ficha)
  // =========================================================================
  let activeEditorTab = 'identity';
  let activeContentPane = 'summary';
  let rawAttrsMode = false;
  let rawStatsMode = false;

  taSummary.style.minHeight = '210px';
  taHistory.style.minHeight = '210px';
  taClassified.style.minHeight = '210px';
  taAttrs.style.minHeight = '140px';
  taStats.style.minHeight = '120px';

  const getActiveTextarea = () =>
    activeContentPane === 'history' ? taHistory : activeContentPane === 'classified' ? taClassified : taSummary;

  const applySnippetToActiveTextarea = (before, after, placeholder) => {
    const ta = getActiveTextarea();
    const start = Number.isInteger(ta.selectionStart) ? ta.selectionStart : ta.value.length;
    const end = Number.isInteger(ta.selectionEnd) ? ta.selectionEnd : ta.value.length;
    const selected = ta.value.slice(start, end) || placeholder;
    const nextVal = `${ta.value.slice(0, start)}${before}${selected}${after}${ta.value.slice(end)}`;
    ta.value = nextVal;
    ta.focus();
    const caret = start + before.length + selected.length + after.length;
    if (typeof ta.setSelectionRange === 'function') {
      ta.setSelectionRange(caret, caret);
    }
  };

  const tabIdentityPane = h(
    'div',
    { class: 'wiki-editor-pane', style: { display: 'flex', flexDirection: 'column', gap: '10px' } },
    wikiAutofillBar,
    mediaRow,
    h(
      'div',
      {
        style: {
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1fr) minmax(130px, 165px) minmax(120px, 150px) auto',
          gap: '8px',
          alignItems: 'end',
        },
      },
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Nombre', 'Name')), inName),
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Categoría', 'Category')), selCategory),
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Tipo Base', 'Base Type')), selType),
      h('div', { style: { display: 'inline-flex', alignItems: 'center', gap: '5px' } }, btnApplyTpl, buildWikiHelpBtn('templates'))
    ),
    h(
      'div',
      { style: { display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '8px' } },
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Subtítulo', 'Subtitle')), inSub),
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Etapa / Periodo', 'Era / Period')), inEra),
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Año (Cronología)', 'Year (Timeline)')), inYear),
      h(
        'label',
        { class: 'inspector-field' },
        h('span', { class: 'inspector-label' }, pro ? tr('Organización', 'Organization') : tr('Club / Organización', 'Club / Organization')),
        selFaction
      )
    )
  );

  const contentSubTabs = h('div', { class: 'seg-group', style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } });
  const contentToolbar = h(
    'div',
    { class: 'wiki-editor-toolbar', style: { display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap' } },
    h(
      'button',
      { type: 'button', class: 'btn btn-xs btn-ghost', title: tr('Negrita', 'Bold'), onClick: () => applySnippetToActiveTextarea('**', '**', tr('texto', 'text')) },
      h('strong', null, 'B')
    ),
    h(
      'button',
      { type: 'button', class: 'btn btn-xs btn-ghost', title: tr('Subtítulo de sección', 'Section heading'), onClick: () => applySnippetToActiveTextarea('\n## ', '\n', tr('Subtítulo', 'Heading')) },
      'H2'
    ),
    h(
      'button',
      { type: 'button', class: 'btn btn-xs btn-ghost', title: tr('Viñeta', 'Bullet list'), onClick: () => applySnippetToActiveTextarea('\n- ', '', tr('Punto clave', 'Key point')) },
      tr('• Lista', '• List')
    ),
    h(
      'button',
      { type: 'button', class: 'btn btn-xs btn-ghost', title: tr('Enlazar otra ficha Wiki', 'Link another Wiki entry'), onClick: () => applySnippetToActiveTextarea('[[', ']]', tr('Nombre de Ficha', 'Entry Name')) },
      tr('[[Enlace]]', '[[Link]]')
    ),
    buildWikiHelpBtn('wikilinks'),
    h(
      'button',
      {
        type: 'button',
        class: 'btn btn-xs btn-ghost',
        title: tr('Insertar bloque de Habilidades / Rasgos', 'Insert Skills / Capabilities block'),
        onClick: () => {
          activeContentPane = 'classified';
          refreshContentSubUI();
          applySnippetToActiveTextarea('\n[HABILIDADES]\n- ', '\n', tr('Competencia destacada: detalle', 'Key capability: detail'));
        },
      },
      tr('+ [HABILIDADES]', '+ [SKILLS]')
    )
  );

  function refreshContentSubUI() {
    clear(contentSubTabs);
    const defs = [
      { id: 'summary', label: tr('Resumen principal', 'Main summary') },
      { id: 'history', label: tr('Historia y contexto', 'History & context') },
      { id: 'classified', label: tr('Notas y Habilidades', 'Notes & Skills') },
    ];
    for (const d of defs) {
      contentSubTabs.appendChild(
        h(
          'button',
          {
            type: 'button',
            class: `seg-btn${activeContentPane === d.id ? ' active' : ''}`,
            onClick: () => {
              activeContentPane = d.id;
              refreshContentSubUI();
            },
          },
          d.label
        )
      );
    }
    taSummary.style.display = activeContentPane === 'summary' ? '' : 'none';
    taHistory.style.display = activeContentPane === 'history' ? '' : 'none';
    taClassified.style.display = activeContentPane === 'classified' ? '' : 'none';
  }
  refreshContentSubUI();

  const tabContentPane = h(
    'div',
    { class: 'wiki-editor-pane', style: { display: 'none', flexDirection: 'column', gap: '8px' } },
    h(
      'div',
      { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' } },
      contentSubTabs,
      contentToolbar
    ),
    taSummary,
    taHistory,
    taClassified
  );

  // Tab 3: Ficha Técnica e Indicadores (constructor visual sincronizado con taAttrs y taStats)
  attrRows = parseKvLines(taAttrs.value);
  statRows = parseKvLines(taStats.value).map((r) => ({
    key: r.key,
    value: String(Math.max(0, Math.min(100, Number.parseInt(r.value, 10) || 50))),
  }));

  const attrListWrap = h('div', { class: 'wiki-kv-list' });
  const statListWrap = h('div', { class: 'wiki-kv-list' });
  taAttrs.style.display = 'none';
  taStats.style.display = 'none';

  const drawAttrRows = () => {
    clear(attrListWrap);
    attrListWrap.style.display = rawAttrsMode ? 'none' : 'flex';
    taAttrs.style.display = rawAttrsMode ? '' : 'none';
    if (rawAttrsMode) return;
    if (attrRows.length === 0) {
      attrListWrap.appendChild(h('span', { class: 'sub-hint' }, tr('Sin propiedades aún. Usa "+ Propiedad" para agregar.', 'No properties yet. Click "+ Property" to add.')));
      return;
    }
    attrRows.forEach((row, idx) => {
      const kIn = h('input', {
        type: 'text',
        class: 'input input-sm',
        placeholder: tr('Campo (ej. País, Rol)', 'Field (e.g. Country, Role)'),
        value: row.key,
        onInput: () => {
          attrRows[idx].key = kIn.value;
          taAttrs.value = serializeKvRows(attrRows);
        },
      });
      const vIn = h('input', {
        type: 'text',
        class: 'input input-sm',
        placeholder: tr('Valor', 'Value'),
        value: row.value,
        onInput: () => {
          attrRows[idx].value = vIn.value;
          taAttrs.value = serializeKvRows(attrRows);
        },
      });
      attrListWrap.appendChild(
        h(
          'div',
          { class: 'wiki-kv-row' },
          kIn,
          vIn,
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost btn-icon btn-xs',
              title: tr('Quitar propiedad', 'Remove property'),
              onClick: () => {
                attrRows.splice(idx, 1);
                taAttrs.value = serializeKvRows(attrRows);
                drawAttrRows();
              },
            },
            iconSvg('win-close', 11)
          )
        )
      );
    });
  };

  const drawStatRows = () => {
    clear(statListWrap);
    statListWrap.style.display = rawStatsMode ? 'none' : 'flex';
    taStats.style.display = rawStatsMode ? '' : 'none';
    if (rawStatsMode) return;
    if (statRows.length === 0) {
      statListWrap.appendChild(h('span', { class: 'sub-hint' }, tr('Sin indicadores numéricos. Usa "+ Indicador" para agregar.', 'No numeric indicators. Click "+ Indicator" to add.')));
      return;
    }
    statRows.forEach((row, idx) => {
      const badgeVal = h('span', { class: 'tag mono', style: { minWidth: '38px', textAlign: 'center' } }, row.value);
      const lIn = h('input', {
        type: 'text',
        class: 'input input-sm',
        placeholder: tr('Parámetro (ej. Impacto)', 'Indicator (e.g. Impact)'),
        value: row.key,
        onInput: () => {
          statRows[idx].key = lIn.value;
          taStats.value = serializeKvRows(statRows);
        },
      });
      const rangeIn = h('input', {
        type: 'range',
        min: '0',
        max: '100',
        value: row.value,
        onInput: () => {
          statRows[idx].value = rangeIn.value;
          badgeVal.textContent = rangeIn.value;
          taStats.value = serializeKvRows(statRows);
        },
      });
      statListWrap.appendChild(
        h(
          'div',
          { class: 'wiki-stat-row' },
          lIn,
          rangeIn,
          badgeVal,
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost btn-icon btn-xs',
              title: tr('Quitar indicador', 'Remove indicator'),
              onClick: () => {
                statRows.splice(idx, 1);
                taStats.value = serializeKvRows(statRows);
                drawStatRows();
              },
            },
            iconSvg('win-close', 11)
          )
        )
      );
    });
  };

  syncAttrRowsFromText = () => {
    attrRows = parseKvLines(taAttrs.value);
    drawAttrRows();
  };
  syncStatRowsFromText = () => {
    statRows = parseKvLines(taStats.value).map((r) => ({
      key: r.key,
      value: String(Math.max(0, Math.min(100, Number.parseInt(r.value, 10) || 50))),
    }));
    drawStatRows();
  };
  drawAttrRows();
  drawStatRows();

  const tabSpecsPane = h(
    'div',
    { class: 'wiki-editor-pane', style: { display: 'none', flexDirection: 'column', gap: '12px' } },
    h(
      'div',
      { class: 'wiki-spec-section' },
      h(
        'div',
        { class: 'wiki-spec-head' },
        h(
          'span',
          { class: 'inspector-label', style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
          colorIcon('sliders', 12, 'var(--accent-indigo, #818CF8)'),
          tr('Propiedades Infobox', 'Infobox Properties'),
          buildWikiHelpBtn('templates')
        ),
        h(
          'div',
          { style: { display: 'flex', gap: '6px' } },
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-xs btn-soft',
              onClick: () => {
                rawAttrsMode = false;
                attrRows.push({ key: '', value: '' });
                drawAttrRows();
              },
            },
            colorIcon('plus', 11, 'var(--accent-emerald, #34D399)'),
            tr('Propiedad', 'Property')
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-xs btn-ghost',
              onClick: () => {
                if (rawAttrsMode) syncAttrRowsFromText();
                rawAttrsMode = !rawAttrsMode;
                drawAttrRows();
              },
            },
            tr('Texto', 'Raw Text')
          )
        )
      ),
      attrListWrap,
      taAttrs
    ),
    h(
      'div',
      { class: 'wiki-spec-section' },
      h(
        'div',
        { class: 'wiki-spec-head' },
        h(
          'span',
          { class: 'inspector-label', style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
          colorIcon('activity', 12, 'var(--accent-cyan, #38BDF8)'),
          tr('Indicadores Numéricos (0–100)', 'Numeric Indicators (0–100)')
        ),
        h(
          'div',
          { style: { display: 'flex', gap: '6px' } },
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-xs btn-soft',
              onClick: () => {
                rawStatsMode = false;
                statRows.push({ key: '', value: '75' });
                taStats.value = serializeKvRows(statRows);
                drawStatRows();
              },
            },
            colorIcon('plus', 11, 'var(--accent-emerald, #34D399)'),
            tr('Indicador', 'Indicator')
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-xs btn-ghost',
              onClick: () => {
                if (rawStatsMode) syncStatRowsFromText();
                rawStatsMode = !rawStatsMode;
                drawStatRows();
              },
            },
            tr('Texto', 'Raw Text')
          )
        )
      ),
      statListWrap,
      taStats
    )
  );

  const editorNavTabs = h('div', { class: 'seg-group wiki-editor-tabs', style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } });
  const refreshEditorTabs = () => {
    clear(editorNavTabs);
    const tabs = [
      { id: 'identity', label: tr('1. Identidad y Portada', '1. Identity & Cover'), icon: 'user', color: 'var(--accent-cyan, #38BDF8)' },
      { id: 'content', label: tr('2. Contenido', '2. Content'), icon: 'file-text', color: 'var(--accent-indigo, #818CF8)' },
      { id: 'specs', label: tr('3. Ficha e Indicadores', '3. Infobox & Indicators'), icon: 'sliders', color: 'var(--accent-emerald, #34D399)' },
    ];
    for (const t of tabs) {
      editorNavTabs.appendChild(
        h(
          'button',
          {
            type: 'button',
            class: `seg-btn${activeEditorTab === t.id ? ' active' : ''}`,
            style: { display: 'inline-flex', alignItems: 'center', gap: '6px' },
            onClick: () => {
              activeEditorTab = t.id;
              refreshEditorTabs();
            },
          },
          colorIcon(t.icon, 13, t.color),
          t.label
        )
      );
    }
    tabIdentityPane.style.display = activeEditorTab === 'identity' ? 'flex' : 'none';
    tabContentPane.style.display = activeEditorTab === 'content' ? 'flex' : 'none';
    tabSpecsPane.style.display = activeEditorTab === 'specs' ? 'flex' : 'none';
  };
  refreshEditorTabs();

  openModal({
    title: isEdit ? tr(`Editar ficha · ${existing.name}`, `Edit entry · ${existing.name}`) : tr('Nueva ficha Wiki', 'New Wiki Entry'),
    wide: true,
    body: h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
      editorNavTabs,
      tabIdentityPane,
      tabContentPane,
      tabSpecsPane
    ),
    footer: [
      h('button', { type: 'button', class: 'btn', onClick: () => closeModal() }, tr('Cancelar', 'Cancel')),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-primary',
          onClick: async () => {
            if (!inName.value.trim()) {
              showToast(tr('El nombre de la ficha es obligatorio.', 'Entry name is required.'), 'error');
              return;
            }
            const parsedAttrs = taAttrs.value
              .split('\n')
              .map((line) => line.trim())
              .filter((line) => line.includes('='))
              .map((line) => {
                const idx = line.indexOf('=');
                return { key: line.slice(0, idx).trim(), value: line.slice(idx + 1).trim() };
              })
              .filter((a) => a.key);

            const parsedStats = taStats.value
              .split('\n')
              .map((line) => line.trim())
              .filter((line) => line.includes('='))
              .map((line) => {
                const idx = line.indexOf('=');
                const val = Number.parseInt(line.slice(idx + 1).trim(), 10);
                return {
                  label: line.slice(0, idx).trim(),
                  value: Number.isNaN(val) ? 50 : Math.max(0, Math.min(100, val)),
                };
              })
              .filter((s) => s.label);

            const cleanYear = String(inYear.value || '').trim();
            const filteredAttrs = parsedAttrs.filter((a) => !/^(año|year)$/i.test(String(a.key || '').trim()));
            if (cleanYear) {
              filteredAttrs.unshift({ key: 'Año', value: cleanYear });
            }

            try {
              const res = await dispatchAction(
                'codex.entity.save',
                {
                  codex_slug: store.activeCodex.slug,
                  entity: {
                    id: isEdit ? existing.id : undefined,
                    code: inCode.value,
                    type: selType.value,
                    category: selCategory.value,
                    name: inName.value,
                    subtitle: inSub.value,
                    era: inEra.value,
                    year: cleanYear,
                    faction_id: selFaction.value || null,
                    portrait: draftPortrait,
                    tabs: {
                      summary: taSummary.value,
                      history: taHistory.value,
                      classified: taClassified.value,
                    },
                    attributes: filteredAttrs,
                    stats: parsedStats,
                    relations: isEdit ? existing.relations : [],
                  },
                },
                { emitEvent: 'codex.entity.updated' }
              );
              store.selectedCodexEntityId = res.entity.id;
              closeModal();
              bus.emit('codex.open_tab', { entityId: res.entity.id, background: false });
              showToast(isEdit ? tr('Ficha actualizada.', 'Entry updated.') : tr('Ficha creada.', 'Entry created.'), 'success', 2000);
            } catch (err) {
              showToast(err.message, 'error');
            }
          },
        },
        tr('Guardar ficha', 'Save entry')
      ),
    ],
  });
}

function openAddRelationModal(entity) {
  const others = getActiveEntities().filter((e) => e.id !== entity.id);
  if (others.length === 0) {
    showToast(tr('Crea al menos otra ficha para vincular una relación.', 'Create at least one more entry to link a relationship.'), 'info');
    return;
  }

  const selTarget = h(
    'select',
    { class: 'select' },
    ...others.map((o) => h('option', { value: o.id }, `${o.code} · ${o.name}`))
  );
  const selPreset = h(
    'select',
    { class: 'select' },
    h('option', { value: tr('Aliado', 'Ally') }, tr('Aliado', 'Ally')),
    h('option', { value: tr('Subordinado', 'Subordinate') }, tr('Subordinado', 'Subordinate')),
    h('option', { value: tr('Conflicto', 'Conflict') }, tr('Conflicto', 'Conflict')),
    h('option', { value: tr('Origen', 'Origin') }, tr('Origen', 'Origin')),
    h('option', { value: '__custom__' }, tr('Personalizado...', 'Custom...'))
  );
  const inCustomType = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '60',
    placeholder: tr('Tipo de vínculo...', 'Link type...'),
    disabled: true,
  });
  selPreset.addEventListener('change', () => {
    inCustomType.disabled = selPreset.value !== '__custom__';
    if (!inCustomType.disabled) inCustomType.focus();
  });
  const inNote = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '200',
    placeholder: tr('Nota opcional...', 'Optional note...'),
  });

  openModal({
    title: tr(`Nueva relación · ${entity.name}`, `New relationship · ${entity.name}`),
    body: h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Ficha destino', 'Target entry')), selTarget),
      h(
        'div',
        { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' } },
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Vínculo', 'Relationship')), selPreset),
        h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Personalizado', 'Custom')), inCustomType)
      ),
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, tr('Detalle', 'Details')), inNote)
    ),
    footer: [
      h('button', { type: 'button', class: 'btn', onClick: () => closeModal() }, tr('Cancelar', 'Cancel')),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-primary',
          onClick: async () => {
            const relType = selPreset.value === '__custom__' ? inCustomType.value.trim() : selPreset.value;
            if (!relType) {
              showToast(tr('Indica el tipo de relación.', 'Specify the relationship type.'), 'error');
              return;
            }
            const nextRelations = [
              ...(entity.relations || []).filter((r) => r.target_id !== selTarget.value),
              { target_id: selTarget.value, type: relType, note: inNote.value.trim() },
            ];
            try {
              await dispatchAction(
                'codex.entity.save',
                {
                  codex_slug: store.activeCodex.slug,
                  entity: { ...entity, relations: nextRelations },
                },
                { emitEvent: 'codex.entity.updated' }
              );
              closeModal();
              showToast(tr('Relación añadida.', 'Relationship added.'), 'success', 1800);
            } catch (err) {
              showToast(err.message, 'error');
            }
          },
        },
        tr('Vincular', 'Link')
      ),
    ],
  });
}

export async function deleteEntityWithConfirm(entity) {
  const ok = await confirmModal({
    title: tr('Eliminar ficha Wiki', 'Delete Wiki entry'),
    message: tr(`¿Eliminar "${entity.name}" (${entity.code})?`, `Delete "${entity.name}" (${entity.code})?`),
    confirmLabel: tr('Eliminar', 'Delete'),
    cancelLabel: tr('Cancelar', 'Cancel'),
    danger: true,
  });
  if (!ok) return;
  try {
    await dispatchAction('codex.entity.delete', {
      codex_slug: store.activeCodex.slug,
      id: entity.id,
    });
    if (store.selectedCodexEntityId === entity.id) {
      const rem = getActiveEntities();
      store.selectedCodexEntityId = rem[0] ? rem[0].id : null;
    }
    bus.emit('codex.entity.deleted', { id: entity.id });
    showToast(tr('Ficha eliminada.', 'Entry deleted.'), 'info', { undoable: true });
  } catch (err) {
    showToast(err.message, 'error');
  }
}

/**
 * Renderiza la Infobox completa de la Ficha seleccionada (tanto en el Sidebar Derecho como integrada en el Expediente):
 * - Retrato enmarcado sin recortes (.wiki-hero-img-contain) + Rareza ★
 * - Tabla de atributos clave
 * - Barras de estadísticas propias de la entidad
 * - Lista de integrantes automática (si la entidad es una Facción)
 * - Lista de relaciones directas
 */
export function renderCodexInfoboxInspector(container, entityIdOverride = null) {
  clear(container);
  const codex = store.activeCodex;
  if (!codex) {
    container.appendChild(
      h('div', { style: { color: 'var(--text-muted)', fontSize: '12px' } }, tr('Sin base Wiki activa.', 'No active Wiki base.'))
    );
    return;
  }

  const allEntities = getActiveEntities();
  const byId = new Map(allEntities.map((e) => [e.id, e]));
  const targetId = entityIdOverride || store.selectedCodexEntityId;
  const entity = (targetId && byId.get(targetId)) || allEntities[0] || null;

  if (!entity) {
    container.appendChild(
      h(
        'div',
        { style: { color: 'var(--text-muted)', fontSize: '12px', lineHeight: '1.5' } },
        tr(
          'Selecciona o abre una ficha de la Wiki para consultar su retrato, atributos clave y relaciones.',
          'Select or open a Wiki entry to view its image, key attributes, and relationships.'
        )
      )
    );
    return;
  }

  const pro = isProMode();
  const isInlineEditing =
    Boolean(_inlineEditingEntityId && _inlineEditDraft && _inlineEditingEntityId === entity.id && _inlineEditDraft.id === entity.id);
  const activePortrait = isInlineEditing ? _inlineEditDraft.portrait : entity.portrait;
  const displayName = isInlineEditing ? _inlineEditDraft.name || entity.name : entity.name;
  const portraitImgEl = activePortrait
    ? createPortraitImg(activePortrait, 'infobox-portrait-img', displayName, { contain: true, maxHeight: '304px' })
    : null;
  const portraitBox = portraitImgEl
    ? h(
        'div',
        {
          class: 'infobox-portrait-box wiki-hero-frame',
          style: {
            aspectRatio: 'auto',
            height: 'auto',
            minHeight: '110px',
            maxHeight: '320px',
            width: '100%',
            padding: '8px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: '0',
            overflow: 'hidden',
            boxSizing: 'border-box',
          },
        },
        portraitImgEl
      )
    : null;

  const rerenderInlineCodex = () => {
    if (_activeCodexContainer) {
      const params = _activeCodexTabParams || {};
      params.viewMode = 'entity';
      params.entityId = entity.id;
      params.softUpdate = true;
      renderCodexModule(_activeCodexContainer, params);
    } else {
      renderCodexInfoboxInspector(container, entity.id);
    }
  };

  const saveInlineAttributes = async (nextAttrs) => {
    try {
      await dispatchAction('codex.entity.save', {
        codex_slug: codex.slug,
        entity: { ...entity, attributes: nextAttrs },
      });
      showToast(tr('Infobox actualizada.', 'Infobox updated.'), 'success', 1400);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const attrsList = isInlineEditing
    ? (_inlineEditDraft.attributes || []).map((a, idx) => {
        const keyInput = h('input', {
          type: 'text',
          class: 'infobox-inline-key-input',
          placeholder: tr('Propiedad', 'Property'),
          value: a.key || '',
          maxlength: '80',
        });
        const valInput = h('input', {
          type: 'text',
          class: 'infobox-inline-input',
          placeholder: tr('Valor...', 'Value...'),
          value: a.value || '',
          maxlength: '200',
        });
        keyInput.addEventListener('input', () => {
          _inlineEditDraft.attributes[idx].key = keyInput.value;
        });
        valInput.addEventListener('input', () => {
          _inlineEditDraft.attributes[idx].value = valInput.value;
        });
        return h(
          'div',
          { class: 'infobox-inline-row is-editing' },
          h(
            'div',
            { class: 'infobox-inline-edit-head' },
            keyInput,
            h(
              'button',
              {
                type: 'button',
                class: 'btn btn-ghost btn-xs wiki-inline-row-del',
                title: tr('Quitar propiedad', 'Remove property'),
                onClick: () => {
                  _inlineEditDraft.attributes.splice(idx, 1);
                  rerenderInlineCodex();
                },
              },
              iconSvg('win-close', 9)
            )
          ),
          valInput
        );
      })
    : (entity.attributes || []).map((a, idx) => {
        const valInput = h('input', {
          type: 'text',
          class: 'infobox-inline-input',
          value: a.value || '',
          maxlength: '200',
        });
        const commit = () => {
          const nextVal = valInput.value.trim();
          if (nextVal === (a.value || '')) return;
          const nextAttrs = (entity.attributes || []).map((item, j) =>
            j === idx ? { ...item, value: nextVal || '—' } : item
          );
          saveInlineAttributes(nextAttrs);
        };
        valInput.addEventListener('blur', commit);
        valInput.addEventListener('keydown', (ev) => {
          if (ev.key === 'Enter') {
            ev.preventDefault();
            valInput.blur();
          }
        });
        return h(
          'div',
          { class: 'infobox-inline-row' },
          h('span', { style: { fontSize: '10.5px', color: 'var(--text-muted)', overflowWrap: 'anywhere' } }, a.key),
          valInput
        );
      });

  const computeDraftAvgStat = () => {
    const list = _inlineEditDraft?.stats || [];
    if (list.length === 0) return 0;
    return Math.round(list.reduce((acc, s) => acc + (Number(s.value) || 0), 0) / list.length);
  };

  const badge = getEntityEditorialBadge(entity, pro);
  const avgStat = isInlineEditing ? computeDraftAvgStat() : computeEntityAvgStat(entity);
  const avgIndicatorPill = h(
    'span',
    { class: 'code-pill' },
    pro ? `${tr('Índice', 'Index')} ${avgStat}` : `${tr('Media', 'Avg')} ${avgStat}`
  );

  const statsRows = isInlineEditing
    ? (_inlineEditDraft.stats || []).map((s, idx) => {
        const clamped = Math.max(0, Math.min(100, Number(s.value) || 0));
        const fill = h('div', { class: 'progress-fill cyan' });
        fill.style.transform = `scaleX(${(clamped / 100).toFixed(2)})`;
        const valSpan = h(
          'span',
          { class: 'mono wiki-inline-stat-val', style: { color: 'var(--text-primary)', fontSize: '11px', fontWeight: '600' } },
          `${clamped}/100`
        );
        const keyInput = h('input', {
          type: 'text',
          class: 'infobox-inline-key-input',
          placeholder: tr('Indicador', 'Indicator'),
          value: s.label || '',
          maxlength: '60',
        });
        keyInput.addEventListener('input', () => {
          _inlineEditDraft.stats[idx].label = keyInput.value;
        });
        const rangeInput = h('input', {
          type: 'range',
          class: 'wiki-inline-stat-slider',
          min: '0',
          max: '100',
          value: String(clamped),
        });
        rangeInput.addEventListener('input', () => {
          const nextVal = Math.max(0, Math.min(100, Number.parseInt(rangeInput.value, 10) || 0));
          _inlineEditDraft.stats[idx].value = nextVal;
          fill.style.transform = `scaleX(${(nextVal / 100).toFixed(2)})`;
          valSpan.textContent = `${nextVal}/100`;
          const liveAvg = computeDraftAvgStat();
          avgIndicatorPill.textContent = pro ? `${tr('Índice', 'Index')} ${liveAvg}` : `${tr('Media', 'Avg')} ${liveAvg}`;
        });
        return h(
          'div',
          { class: 'wiki-inline-stat-row' },
          h(
            'div',
            { class: 'infobox-inline-edit-head' },
            keyInput,
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', gap: '4px', flexShrink: '0' } },
              valSpan,
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-ghost btn-xs wiki-inline-row-del',
                  title: tr('Quitar indicador', 'Remove indicator'),
                  onClick: () => {
                    _inlineEditDraft.stats.splice(idx, 1);
                    rerenderInlineCodex();
                  },
                },
                iconSvg('win-close', 9)
              )
            )
          ),
          h('div', { class: 'wiki-inline-stat-track-wrap' }, h('div', { class: 'progress-track' }, fill), rangeInput)
        );
      })
    : (entity.stats || []).map((s) => {
        const fill = h('div', { class: 'progress-fill cyan' });
        fill.style.transform = `scaleX(${(Math.max(0, Math.min(100, s.value)) / 100).toFixed(2)})`;
        return h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: '3px' } },
          h(
            'div',
            { style: { display: 'flex', justifyContent: 'space-between', fontSize: '11.5px', gap: '8px' } },
            h('span', { style: { color: 'var(--text-secondary)', minWidth: '0', overflowWrap: 'anywhere' } }, s.label),
            h('span', { class: 'mono', style: { color: 'var(--text-primary)', fontSize: '11px', fontWeight: '600', flexShrink: '0' } }, `${s.value}/100`)
          ),
          h('div', { class: 'progress-track' }, fill)
        );
      });

  const factionMembers =
    entity.type === 'faction'
      ? allEntities.filter((e) => e.faction_id === entity.id && e.id !== entity.id)
      : [];

  const relRows = (entity.relations || []).map((rel, relIdx) => {
    const targetEnt = byId.get(rel.target_id);
    if (!targetEnt) return null;
    const isConflict =
      rel.type.toLowerCase().includes('conflicto') || rel.type.toLowerCase().includes('conflict');
    return h(
      'div',
      {
        style: {
          padding: '7px 9px',
          background: 'var(--bg-elevated)',
          border: '1px solid var(--border-subtle)',
          borderRadius: '6px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '6px',
        },
      },
      h(
        'div',
        {
          style: { minWidth: '0', cursor: 'pointer', flex: '1' },
          onClick: () => {
            store.selectedCodexEntityId = targetEnt.id;
            bus.emit('codex.open_tab', { entityId: targetEnt.id, background: false });
          },
          onAuxClick: (e) => {
            if (e.button === 1) {
              bus.emit('codex.open_tab', { entityId: targetEnt.id, background: true });
            }
          },
        },
        h(
          'div',
          { style: { display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' } },
          h('span', { class: isConflict ? 'tag tag-danger' : 'tag tag-cyan' }, rel.type),
          h('span', { style: { fontWeight: '500', fontSize: '12px', color: 'var(--text-primary)' } }, targetEnt.name)
        ),
        rel.note
          ? h('div', { style: { fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' } }, rel.note)
          : null
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-ghost btn-icon btn-sm',
          title: tr('Quitar vínculo', 'Remove link'),
          onClick: async () => {
            const nextRels = entity.relations.filter((_, i) => i !== relIdx);
            try {
              await dispatchAction('codex.entity.save', {
                codex_slug: codex.slug,
                entity: { ...entity, relations: nextRels },
              });
            } catch (err) {
              showToast(err.message, 'error');
            }
          },
        },
        iconSvg('win-close', 9)
      )
    );
  });

  const rsbSections = [
    h(
      'div',
      { class: 'rsb-section' },
      h(
        'div',
        { class: 'rsb-sec-head', style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' } },
        h(
          'span',
          { class: 'rsb-sec-title', style: { display: 'inline-flex', alignItems: 'center', gap: '6px', minWidth: '0', flex: '1' } },
          colorIcon(getEntityTypeIcon(entity.type), 13, getEntityTypeColor(entity.type)),
          h('span', { style: { overflowWrap: 'anywhere' } }, displayName)
        ),
        h(
          'div',
          { style: { display: 'flex', gap: '5px', alignItems: 'center', flexWrap: 'wrap', flexShrink: '0' } },
          h('span', { class: badge.className }, badge.text),
          h('span', { class: 'code-pill' }, entity.code)
        )
      ),
      portraitBox,
      isInlineEditing && activePortrait
        ? h('div', { class: 'sub-hint', style: { fontSize: '11px', overflowWrap: 'anywhere' } }, formatPortraitMediaLabel(activePortrait))
        : null,
      h(
        'div',
        { style: { display: 'flex', gap: '6px' } },
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-sm wiki-media-upload-btn',
            style: { flex: '1' },
            onClick: async () => {
              try {
                const res = await callPickAndSaveMedia('codex');
                if (!res || res.cancelled) return;
                if (isInlineEditing) {
                  _inlineEditDraft.portrait = res.rel_path || '';
                  rerenderInlineCodex();
                  showToast(tr('Imagen lista en borrador.', 'Image ready in draft.'), 'success', 1600);
                } else {
                  await dispatchAction('codex.entity.save', {
                    codex_slug: codex.slug,
                    entity: { ...entity, portrait: res.rel_path || '' },
                  });
                  showToast(tr('Imagen / GIF actualizada.', 'Image / GIF updated.'), 'success', 1800);
                }
              } catch (err) {
                showToast(err.message, 'error');
              }
            },
          },
          colorIcon('image', 12, 'var(--accent-cyan, #38BDF8)'),
          activePortrait ? tr('Cambiar imagen', 'Change image') : tr('Subir imagen / GIF', 'Upload image / GIF')
        ),
        activePortrait
          ? h(
              'button',
              {
                type: 'button',
                class: 'btn btn-sm btn-ghost',
                onClick: async () => {
                  if (isInlineEditing) {
                    _inlineEditDraft.portrait = '';
                    rerenderInlineCodex();
                    return;
                  }
                  try {
                    await dispatchAction('codex.entity.save', {
                      codex_slug: codex.slug,
                      entity: { ...entity, portrait: '' },
                    });
                  } catch (err) {
                    showToast(err.message, 'error');
                  }
                },
              },
              tr('Quitar', 'Remove')
            )
          : null
      )
    ),
    h(
      'div',
      { class: 'rsb-section' },
      h(
        'div',
        { class: 'rsb-sec-head' },
        h(
          'span',
          { class: 'rsb-sec-title', style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
          colorIcon('sliders', 12, 'var(--accent-indigo, #818CF8)'),
          pro ? tr('Ficha técnica', 'Specifications') : tr('Atributos', 'Attributes'),
          buildWikiHelpBtn('templates')
        ),
        isInlineEditing
          ? h(
              'button',
              {
                type: 'button',
                id: 'wiki-inline-add-attr-btn',
                class: 'btn btn-ghost btn-sm',
                title: tr('Añadir propiedad', 'Add property'),
                onClick: () => {
                  _inlineEditDraft.attributes.push({ key: '', value: '' });
                  rerenderInlineCodex();
                },
              },
              colorIcon('plus', 11, 'var(--accent-emerald, #34D399)'),
              tr('Propiedad', 'Property')
            )
          : h(
              'button',
              {
                type: 'button',
                class: 'btn btn-ghost btn-sm',
                title: tr('Modo Edición en Wiki', 'Wiki Edit Mode'),
                onClick: () => {
                  _inlineEditingEntityId = entity.id;
                  _inlineEditDraft = initInlineEditDraft(entity, codex.slug);
                  _inlineWikiSearchOpen = false;
                  rerenderInlineCodex();
                },
              },
              colorIcon('edit', 11, 'var(--accent-cyan, #38BDF8)')
            )
      ),
      attrsList.length > 0
        ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: isInlineEditing ? '4px' : '0' } }, ...attrsList)
        : h('div', { style: { fontSize: '11.5px', color: 'var(--text-muted)' } }, tr('Sin propiedades registradas.', 'No properties recorded.'))
    ),
    isInlineEditing || statsRows.length > 0
      ? h(
          'div',
          { class: 'rsb-section' },
          h(
            'div',
            { class: 'rsb-sec-head' },
            h(
              'span',
              { class: 'rsb-sec-title', style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
              colorIcon('activity', 12, 'var(--accent-emerald, #34D399)'),
              pro ? tr('Indicadores', 'Indicators') : tr('Parámetros', 'Stats')
            ),
            avgIndicatorPill
          ),
          statsRows.length > 0
            ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } }, statsRows)
            : h('div', { style: { fontSize: '11.5px', color: 'var(--text-muted)' } }, tr('Sin indicadores definidos.', 'No indicators defined.')),
          isInlineEditing
            ? h(
                'button',
                {
                  type: 'button',
                  id: 'wiki-inline-add-stat-btn',
                  class: 'btn btn-ghost btn-sm',
                  style: { width: '100%', marginTop: '6px' },
                  onClick: () => {
                    _inlineEditDraft.stats.push({ label: tr('Nuevo indicador', 'New indicator'), value: 75 });
                    rerenderInlineCodex();
                  },
                },
                colorIcon('plus', 11, 'var(--accent-emerald, #34D399)'),
                tr('Añadir indicador', 'Add indicator')
              )
            : null
        )
      : null,
    entity.type === 'faction'
      ? h(
          'div',
          { class: 'rsb-section' },
          h(
            'div',
            { class: 'rsb-sec-head' },
            h(
              'span',
              { class: 'rsb-sec-title', style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
              colorIcon('shield', 12, 'var(--accent-amber, #FBBF24)'),
              pro ? tr('Miembros', 'Members') : tr('Integrantes', 'Roster')
            ),
            h('span', { class: 'code-pill' }, `${factionMembers.length}`)
          ),
          factionMembers.length > 0
            ? h(
                'div',
                { style: { display: 'flex', flexDirection: 'column', gap: '4px' } },
                ...factionMembers.map((member) =>
                  h(
                    'div',
                    {
                      style: {
                        padding: '5px 8px',
                        background: 'var(--bg-surface)',
                        borderBottom: '1px solid var(--border-hairline)',
                        borderRadius: '5px',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '8px',
                        cursor: 'pointer',
                      },
                      onClick: () => {
                        store.selectedCodexEntityId = member.id;
                        bus.emit('codex.open_tab', { entityId: member.id, background: false });
                      },
                    },
                    h(
                      'div',
                      { style: { display: 'flex', alignItems: 'center', gap: '6px', minWidth: '0' } },
                      h('span', { class: 'code-pill' }, member.code),
                      h('span', { style: { fontSize: '12px', fontWeight: '500', color: 'var(--text-primary)' } }, member.name)
                    ),
                    h('span', { class: 'tag tag-cyan' }, getTypeLabelForMode(member.type, pro))
                  )
                )
              )
            : h('div', { style: { fontSize: '11.5px', color: 'var(--text-muted)' } }, tr('Sin miembros asignados.', 'No assigned members.'))
        )
      : null,
  ];
  container.append(...rsbSections.filter(Boolean));
  container.append(
    h(
      'div',
      { class: 'rsb-section' },
      h(
        'div',
        { class: 'rsb-sec-head' },
        h(
          'span',
          { class: 'rsb-sec-title', style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
          colorIcon('graph', 12, 'var(--accent-cyan, #38BDF8)'),
          pro ? tr('Vínculos', 'Links') : tr('Relaciones directas', 'Direct relations')
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-sm btn-ghost',
            onClick: () => openAddRelationModal(entity),
          },
          colorIcon('plus', 11, 'var(--accent-emerald, #34D399)'),
          tr('Añadir', 'Add')
        )
      ),
      h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: '5px' } },
        relRows.filter(Boolean).length > 0
          ? relRows
          : h('div', { style: { fontSize: '11.5px', color: 'var(--text-muted)' } }, tr('Sin vínculos directos.', 'No direct links.'))
      )
    )
  );
}

function getWorldEntries(codex = store.activeCodex, allEntities = getActiveEntities()) {
  if (Array.isArray(store.codexList) && store.codexList.length > 0) {
    return store.codexList.map((cx) => ({
      ...cx,
      entity_count: codex && cx.slug === codex.slug ? allEntities.length : Number(cx.entity_count) || 0,
      description: codex && cx.slug === codex.slug ? codex.description || cx.description || '' : cx.description || '',
    }));
  }
  if (!codex) return [];
  return [
    {
      id: codex.id,
      slug: codex.slug,
      title: codex.title,
      description: codex.description || '',
      entity_count: allEntities.length,
      updated_at: codex.updated_at || '',
    },
  ];
}

async function switchActiveCodex(slug, tabParams = null) {
  if (!slug || store.activeCodex?.slug === slug) return;
  try {
    await dispatchAction('codex.manage', { op: 'select', slug }, { recordUndo: false });
    _typeFilter = 'all';
    _factionFilter = '';
    _eraFilter = '';
    _rarityFilter = '';
    _searchQuery = '';
    _graphFactionFilter = '';
    _filtersDrawerOpen = false;
    const ents = getActiveEntities();
    store.selectedCodexEntityId = ents[0]?.id || null;
    if (tabParams) {
      tabParams.codexSlug = slug;
      tabParams.entityId = store.selectedCodexEntityId;
    }
    showToast(tr(`Wiki activa: ${store.activeCodex?.title || slug}`, `Active Wiki: ${store.activeCodex?.title || slug}`), 'success', 1600);
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function deleteCodexWithConfirm(targetCodex = null) {
  const codexToDelete = targetCodex || store.activeCodex;
  if (!codexToDelete) return;
  if ((store.codexList || []).length <= 1) {
    showToast(tr('Debe permanecer al menos una Wiki activa.', 'At least one active Wiki must remain.'), 'info');
    return;
  }
  const ok = await confirmModal({
    title: tr('Eliminar Wiki', 'Delete Wiki'),
    message: tr(
      `¿Eliminar "${codexToDelete.title || codexToDelete.slug}"? Se guardará una copia de respaldo automática.`,
      `Delete "${codexToDelete.title || codexToDelete.slug}"? An automatic backup will be saved.`
    ),
    confirmLabel: tr('Eliminar', 'Delete'),
    danger: true,
  });
  if (!ok) return;
  try {
    await dispatchAction('codex.manage', { op: 'delete', slug: codexToDelete.slug });
    _typeFilter = 'all';
    _factionFilter = '';
    _eraFilter = '';
    _rarityFilter = '';
    _searchQuery = '';
    _graphFactionFilter = '';
    _filtersDrawerOpen = false;
    const ents = getActiveEntities();
    store.selectedCodexEntityId = ents[0]?.id || null;
    showToast(
      tr(`Wiki "${codexToDelete.title || codexToDelete.slug}" eliminada.`, `Wiki "${codexToDelete.title || codexToDelete.slug}" deleted.`),
      'info',
      2200
    );
  } catch (err) {
    showToast(err.message, 'error');
  }
}

/**
 * Tarjetas limpias de todas las Wikis para el sidebar izquierdo (.codex-sidebar-wikis).
 * Permite saltar de una Wiki a otra en 1 clic desde cualquier vista.
 */
export function buildCodexSidebarWikis(onAfterSelect = null) {
  const codex = store.activeCodex;
  if (!codex) return null;
  const entries = getWorldEntries(codex);

  return h(
    'div',
    { class: 'codex-sidebar-wikis' },
    h(
      'div',
      { class: 'codex-sidebar-wikis-head' },
      h('span', { class: 'lsb-section-label', style: { margin: '0' } }, `Wikis (${entries.length})`),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-xs btn-ghost',
          title: tr('Crear nueva Wiki', 'Create new Wiki'),
          onClick: () => openCodexDbModal('create'),
        },
        colorIcon('plus', 11, 'var(--accent-emerald, #10B981)'),
        tr('Nueva', 'New')
      )
    ),
    h(
      'div',
      { class: 'codex-sidebar-wikis-list' },
      ...entries.map((cx) => {
        const isCurrent = cx.slug === codex.slug;
        const countNum = Number(cx.entity_count) || 0;
        const countWord = tr(countNum === 1 ? 'ficha' : 'fichas', countNum === 1 ? 'entry' : 'entries');
        return h(
          'button',
          {
            type: 'button',
            class: `codex-sidebar-wiki-card${isCurrent ? ' active' : ''}`,
            title: cx.description || `${cx.title || cx.slug} · ${countNum} ${countWord}`,
            onClick: async () => {
              if (isCurrent) return;
              await switchActiveCodex(cx.slug);
              if (typeof onAfterSelect === 'function') onAfterSelect(cx.slug);
            },
          },
          h(
            'span',
            {
              class: 'codex-sidebar-wiki-icon',
              style: {
                display: 'inline-flex',
                alignItems: 'center',
                color: isCurrent ? 'var(--accent-indigo, #818CF8)' : 'var(--accent-cyan, #38BDF8)',
                flexShrink: '0',
              },
            },
            iconSvg(isCurrent ? 'crest-wiki' : 'book', 13)
          ),
          h(
            'span',
            { class: 'codex-sidebar-wiki-info', style: { display: 'flex', flexDirection: 'column', minWidth: '0', flex: '1', gap: '1px' } },
            h('span', { class: 'codex-sidebar-wiki-name', style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--text-primary)' } }, cx.title || cx.slug),
            h('span', { class: 'codex-sidebar-wiki-meta', style: { fontSize: '10.5px', color: 'var(--text-muted)' } }, `${countNum} ${countWord}`)
          ),
          isCurrent ? h('span', { class: 'wiki-pill-active-badge' }, tr('Activa', 'Active')) : null
        );
      })
    )
  );
}

/**
 * Franja horizontal siempre visible de Wikis existentes (.wiki-switcher-bar) +
 * Panel desplegable "Directorio de Wikis" accesible desde cualquier vista.
 */
function buildWikiSwitcherBar(container, tabParams, allEntities) {
  const codex = store.activeCodex;
  const worldEntries = getWorldEntries(codex, allEntities);
  const canDelete = worldEntries.length > 1;

  return h(
    'div',
    { class: `wiki-switcher-bar${worldEntries.length <= 1 ? ' is-single-world' : ''}`, role: 'region', 'aria-label': tr('Explorador de Wikis', 'Wiki Explorer') },
    worldEntries.length > 1
      ? h(
          'div',
          { class: 'wiki-switcher-rail' },
          ...worldEntries.map((cx) => {
            const isCurrent = cx.slug === codex.slug;
            const countNum = Number(cx.entity_count) || 0;
            const countWord = tr(countNum === 1 ? 'ficha' : 'fichas', countNum === 1 ? 'entry' : 'entries');
            return h(
              'button',
              {
                type: 'button',
                class: `wiki-switcher-pill${isCurrent ? ' active' : ''}`,
                'aria-pressed': isCurrent ? 'true' : 'false',
                title: cx.description ? `${cx.title || cx.slug} — ${cx.description}` : `${cx.title || cx.slug} (${countNum} ${countWord})`,
                onClick: async () => {
                  if (isCurrent) return;
                  await switchActiveCodex(cx.slug, tabParams);
                },
              },
              colorIcon(isCurrent ? 'crest-wiki' : 'book', 14, isCurrent ? 'var(--accent-indigo, #818CF8)' : 'var(--accent-cyan, #38BDF8)', 'wiki-pill-icon'),
              h('span', { class: 'wiki-pill-title' }, cx.title || cx.slug),
              h('span', { class: 'wiki-pill-count' }, String(countNum))
            );
          })
        )
      : h('span', { class: 'sub-hint mono', style: { fontSize: '11px' } }, tr('Gestión de archivos Wiki', 'Wiki archive management')),
    h(
      'div',
      { class: 'wiki-switcher-actions' },
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-sm btn-soft wiki-switcher-new-btn',
          title: tr('Crear nueva Wiki', 'Create new Wiki'),
          onClick: () => openCodexDbModal('create'),
        },
        colorIcon('plus', 12, 'var(--accent-emerald, #10B981)'),
        tr('Nueva', 'New')
      ),
      h(
        'button',
        {
          type: 'button',
          class: `btn btn-sm btn-ghost wiki-directory-toggle${_worldsDrawerOpen ? ' active' : ''}`,
          'aria-expanded': _worldsDrawerOpen ? 'true' : 'false',
          title: tr(`Ver todas las Wikis (${worldEntries.length})`, `View all Wikis (${worldEntries.length})`),
          onClick: () => {
            _worldsDrawerOpen = !_worldsDrawerOpen;
            renderCodexModule(container, tabParams);
          },
        },
        colorIcon('layers', 12, 'var(--accent-cyan, #38BDF8)'),
        `(${worldEntries.length})`,
        iconSvg(_worldsDrawerOpen ? 'chevron-up' : 'chevron-down', 11)
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-sm btn-ghost btn-icon',
          title: tr('Editar título o descripción de la Wiki activa', 'Edit active Wiki title or description'),
          onClick: () => openCodexDbModal('rename', codex),
        },
        colorIcon('edit', 12, 'var(--accent-amber, #FBBF24)')
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-sm btn-ghost btn-icon',
          title: tr('Configurar categorías y campos de la Wiki activa', 'Configure active Wiki categories and fields'),
          onClick: () => openCodexSchemaModal(),
        },
        colorIcon('sliders', 12, 'var(--accent-indigo, #818CF8)')
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-sm btn-ghost btn-icon',
          disabled: !canDelete,
          title: canDelete
            ? tr('Eliminar la Wiki activa', 'Delete active Wiki')
            : tr('Debe quedar al menos una Wiki', 'At least one Wiki must remain'),
          onClick: () => deleteCodexWithConfirm(codex),
        },
        colorIcon('trash', 12, canDelete ? 'var(--accent-rose, #FB7185)' : 'var(--text-muted)')
      )
    )
  );
}

function buildWikiDirectoryPanel(container, tabParams, allEntities) {
  if (!_worldsDrawerOpen) return null;
  const codex = store.activeCodex;
  const worldEntries = getWorldEntries(codex, allEntities);
  const canDelete = worldEntries.length > 1;

  return h(
    'div',
    { class: 'wiki-directory-panel' },
    h(
      'div',
      { class: 'wiki-directory-head', style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' } },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
        colorIcon('book', 14, 'var(--accent-indigo, #818CF8)'),
        h('strong', { style: { fontSize: '13px', color: 'var(--text-primary)' } }, tr('Directorio de Wikis', 'Wiki Directory')),
        h('span', { class: 'tag' }, `${worldEntries.length} ${worldEntries.length === 1 ? 'Wiki' : 'Wikis'}`),
        buildWikiHelpBtn('templates')
      ),
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
        h(
          'button',
          { type: 'button', class: 'btn btn-sm btn-ghost', onClick: () => openImportCodexModal() },
          colorIcon('upload', 12, 'var(--accent-cyan, #38BDF8)'),
          tr('Importar .codex', 'Import .codex')
        ),
        h(
          'button',
          { type: 'button', class: 'btn btn-sm btn-ghost', onClick: () => exportActiveCodex(null) },
          colorIcon('download', 12, 'var(--accent-emerald, #10B981)'),
          tr('Exportar activa', 'Export active')
        ),
        h(
          'button',
          { type: 'button', class: 'btn btn-sm btn-ghost', onClick: () => openCodexDbModal('duplicate', codex) },
          tr('Duplicar activa', 'Duplicate active')
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-sm btn-ghost',
            title: tr('Cerrar directorio', 'Close directory'),
            onClick: () => {
              _worldsDrawerOpen = false;
              renderCodexModule(container, tabParams);
            },
          },
          iconSvg('win-close', 11)
        )
      )
    ),
    h(
      'div',
      { class: 'world-shelf-grid' },
      ...worldEntries.map((cx) => {
        const isCurrent = cx.slug === codex.slug;
        const countNum = Number(cx.entity_count) || 0;
        const countWord = tr(countNum === 1 ? 'ficha' : 'fichas', countNum === 1 ? 'entry' : 'entries');
        const entryWord = tr(countNum === 1 ? 'entrada' : 'entradas', countNum === 1 ? 'entry' : 'entries');
        return h(
          'div',
          { class: `world-cover-card${isCurrent ? ' active' : ''}` },
          h(
            'button',
            {
              type: 'button',
              class: 'world-cover-main',
              style: { background: 'transparent', border: 'none', padding: '0', textAlign: 'left', color: 'inherit', width: '100%' },
              onClick: async () => {
                if (!isCurrent) {
                  await switchActiveCodex(cx.slug, tabParams);
                }
              },
            },
            h(
              'div',
              { class: 'world-cover-top', style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', width: '100%' } },
              h(
                'span',
                { class: 'world-cover-title-wrap', style: { display: 'inline-flex', alignItems: 'center', gap: '7px', minWidth: '0', flex: '1', color: 'var(--text-primary)' } },
                colorIcon(isCurrent ? 'crest-wiki' : 'book', 15, isCurrent ? 'var(--accent-indigo, #818CF8)' : 'var(--accent-cyan, #38BDF8)'),
                h('strong', { class: 'world-cover-title', style: { fontSize: '13.5px', fontWeight: '600', color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, cx.title || cx.slug)
              ),
              isCurrent
                ? h('span', { class: 'wiki-pill-active-badge' }, tr('Activa', 'Active'))
                : h('span', { class: 'tag' }, `${countNum} ${countWord}`)
            ),
            h(
              'span',
              { class: 'world-cover-desc', style: { fontSize: '11.5px', color: 'var(--text-secondary)', lineHeight: '1.4', textAlign: 'left' } },
              cx.description ? cx.description : `${countNum} ${entryWord} · ${cx.slug}`
            )
          ),
          h(
            'div',
            { class: 'world-cover-actions' },
            h(
              'span',
              { class: 'sub-hint' },
              isCurrent ? `${countNum} ${countWord}` : formatRelativeAge(cx.updated_at) || tr('Disponible', 'Available')
            ),
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', gap: '4px' } },
              !isCurrent
                ? h(
                    'button',
                    {
                      type: 'button',
                      class: 'btn btn-xs btn-soft',
                      onClick: () => switchActiveCodex(cx.slug, tabParams),
                    },
                    tr('Abrir', 'Open')
                  )
                : null,
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-xs btn-ghost',
                  title: tr('Editar nombre o descripción', 'Edit name or description'),
                  onClick: async () => {
                    if (!isCurrent) {
                      await switchActiveCodex(cx.slug, tabParams);
                    }
                    openCodexDbModal('rename', store.activeCodex);
                  },
                },
                colorIcon('edit', 11, 'var(--accent-amber, #FBBF24)'),
                tr('Editar', 'Edit')
              ),
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-xs btn-ghost',
                  disabled: !canDelete,
                  title: canDelete
                    ? tr('Eliminar Wiki', 'Delete Wiki')
                    : tr('Debe permanecer al menos una Wiki', 'At least one Wiki must remain'),
                  onClick: () => deleteCodexWithConfirm(cx),
                },
                colorIcon('trash', 11, canDelete ? 'var(--accent-rose, #FB7185)' : 'var(--text-muted)')
              )
            )
          )
        );
      })
    )
  );
}

/**
 * Construye la cabecera superior del Códice:
 * 1) Franja horizontal siempre visible de Wikis (.wiki-switcher-bar)
 * 2) Panel opcional "Directorio de Wikis" (.wiki-directory-panel)
 * 3) Barra de 4 Vistas Conmutables (.codex-view-switcher)
 */
function buildWikiAtlasHeader(container, tabParams, allEntities, { compact = true } = {}) {
  const counts = { character: 0, faction: 0, location: 0, lore: 0, event: 0 };
  for (const e of allEntities) {
    const k = counts[e.type] !== undefined ? e.type : 'lore';
    counts[k] += 1;
  }
  const total = Math.max(1, allEntities.length);
  const typeSegments = [
    { key: 'character', label: tr('Personajes', 'Characters'), color: '#38BDF8', count: counts.character },
    { key: 'faction', label: tr('Organizaciones', 'Factions'), color: '#FBBF24', count: counts.faction },
    { key: 'location', label: tr('Lugares', 'Locations'), color: '#34D399', count: counts.location },
    { key: 'lore', label: tr('Conceptos', 'Concepts'), color: '#818CF8', count: counts.lore },
    { key: 'event', label: tr('Eventos', 'Events'), color: '#FB7185', count: counts.event },
  ];

  return h(
    'section',
    { class: `wiki-bento-atlas-header${compact ? ' is-inline' : ''}`, 'data-wiki-atlas-header': '1' },
    h(
      'div',
      { class: 'wiki-atlas-inline-meta' },
      h(
        'div',
        { class: 'wiki-atlas-dist-bar', title: tr('Distribución por tipo de ficha', 'Entry type distribution') },
        ...typeSegments.map((seg) =>
          h('span', {
            class: 'wiki-atlas-dist-seg',
            style: { width: `${Math.max(seg.count > 0 ? 6 : 2, Math.round((seg.count / total) * 100))}%`, background: seg.color },
            title: `${seg.label}: ${seg.count}`,
          })
        )
      ),
      h(
        'div',
        { class: 'wiki-atlas-chips' },
        ...typeSegments.map((seg) =>
          h(
            'span',
            { class: 'wiki-atlas-type-pill' },
            h('span', { class: 'wiki-atlas-dot', style: { background: seg.color } }),
            `${seg.label} `,
            h('strong', { class: 'mono' }, String(seg.count))
          )
        )
      )
    )
  );
}

function buildCodexTopSwitcher(container, tabParams, activeViewMode, allEntities) {
  const codex = store.activeCodex;
  const views = [
    { id: 'gallery', label: tr('Mosaico Bento', 'Bento Mosaic'), icon: 'grid', color: 'var(--accent-cyan, #38BDF8)' },
    { id: 'entity', label: tr('Expediente Dual', 'Dual Dossier'), icon: 'file-text', color: 'var(--accent-emerald, #10B981)' },
    { id: 'graph', label: tr('Constelación / Grafo', 'Constellation Graph'), icon: 'graph', color: 'var(--accent-indigo, #818CF8)' },
    { id: 'timeline', label: tr('Línea de Tiempo', 'Timeline / Eras'), icon: 'clock', color: 'var(--accent-danger, #FB7185)' },
    { id: 'ledger', label: tr('Anuario Comparativo', 'Comparative Ledger'), icon: 'table', color: 'var(--accent-amber, #FBBF24)' },
  ];

  const wikiQuickInput = h('input', {
    type: 'search',
    class: 'input codex-quick-wiki-input',
    placeholder: tr('Traer artículo de Wikipedia…', 'Quick-fetch Wikipedia article…'),
  });
  const quickFetchBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-sm btn-ghost codex-quick-wiki-btn',
      title: tr('Crear ficha automáticamente desde Wikipedia', 'Create entry automatically from Wikipedia'),
      onClick: async () => {
        const termVal = String(wikiQuickInput.value || '').trim();
        if (!termVal) {
          showToast(tr('Escribe un tema para buscar en Wikipedia.', 'Enter a topic to fetch from Wikipedia.'), 'info');
          return;
        }
        quickFetchBtn.disabled = true;
        try {
          const res = await callFetchMarketData({ kind: 'wikipedia', query: termVal });
          const imported = buildWikipediaImportPayload(res, termVal);
          const created = await dispatchAction('codex.entity.save', {
            codex_slug: store.activeCodex?.slug || '',
            entity: {
              name: imported.title || termVal,
              type: 'lore',
              subtitle: imported.subtitle || 'Wikipedia',
              tabs: {
                summary: imported.summary || '',
                history: '',
                classified: '',
              },
              attributes: Array.isArray(imported.attributes) ? imported.attributes : [],
            },
          });
          showToast(tr(`Ficha creada desde Wikipedia: ${imported.title}`, `Entry created from Wikipedia: ${imported.title}`), 'success');
          wikiQuickInput.value = '';
          if (created?.entity?.id) {
            tabParams.entityId = created.entity.id;
            tabParams.viewMode = 'entity';
          }
          renderCodexModule(container, tabParams);
        } catch (err) {
          showToast(err?.message || tr('No se pudo importar desde Wikipedia.', 'Could not import from Wikipedia.'), 'error');
        } finally {
          quickFetchBtn.disabled = false;
        }
      },
    },
    colorIcon('search', 12, 'var(--accent-cyan, #38BDF8)'),
    tr('Wikipedia', 'Wikipedia')
  );

  const entriesWord = tr(allEntities.length === 1 ? 'ficha' : 'fichas', allEntities.length === 1 ? 'entry' : 'entries');
  const headerTopRow = h(
    'div',
    { class: 'codex-header-row-top' },
    h(
      'div',
      { class: 'codex-active-identity' },
      colorIcon('crest-wiki', 19, 'var(--accent-indigo, #818CF8)'),
      h('h1', { class: 'codex-active-title' }, codex?.title || tr('Códice', 'Codex')),
      h('span', { class: 'tag mono' }, `${allEntities.length} ${entriesWord}`)
    ),
    h(
      'div',
      { class: 'codex-header-actions' },
      h('div', { class: 'codex-quick-wiki-group' }, wikiQuickInput, quickFetchBtn),
      h(
        'button',
        { type: 'button', class: 'btn btn-sm btn-ghost', 'data-codex-import': '1', onClick: () => openImportCodexModal() },
        colorIcon('upload', 12, 'var(--accent-cyan, #38BDF8)'),
        tr('Importar', 'Import')
      ),
      h(
        'button',
        { type: 'button', class: 'btn btn-sm btn-ghost', 'data-codex-export': '1', onClick: () => exportActiveCodex(null) },
        colorIcon('download', 12, 'var(--accent-emerald, #10B981)'),
        tr('Exportar', 'Export')
      ),
      h(
        'button',
        { type: 'button', class: 'btn btn-sm btn-ghost', onClick: () => openCodexDbModal('duplicate', codex) },
        tr('Duplicar', 'Duplicate')
      ),
      buildWikiHelpBtn('templates'),
      h(
        'button',
        { type: 'button', class: 'btn btn-sm btn-primary', 'data-codex-new-entry': '1', onClick: () => openEntityEditorModal(null) },
        iconSvg('plus', 11),
        tr('Nueva ficha', 'New Entry')
      )
    )
  );

  const viewsBar = h(
    'div',
    { class: 'codex-view-switcher is-editorial codex-header-row-sub' },
    h(
      'div',
      { class: 'codex-view-tabs-group' },
      ...views.map((v) => {
        const isActive =
          (v.id === 'gallery' && (activeViewMode === 'index' || activeViewMode === 'gallery')) ||
          activeViewMode === v.id;
        return h(
          'button',
          {
            type: 'button',
            class: isActive ? 'codex-view-btn active' : 'codex-view-btn',
            'data-codex-view': v.id,
            style: { display: 'inline-flex', alignItems: 'center', gap: '6px' },
            onClick: () => {
              tabParams.viewMode = v.id === 'gallery' ? 'index' : v.id;
              if (v.id === 'entity' && !tabParams.entityId) {
                tabParams.entityId = store.selectedCodexEntityId || allEntities[0]?.id || null;
              }
              renderCodexModule(container, tabParams);
            },
          },
          colorIcon(v.icon, 13, v.color),
          v.label
        );
      })
    ),
    buildWikiAtlasHeader(container, tabParams, allEntities, { compact: true })
  );

  // Barra de vínculo 1:1 con archivos .strata (cada .strata tiene su propia Wiki)
  const strataProjects = Array.isArray(store.strataProjects) ? store.strataProjects : [];
  const activeStrataProj =
    strataProjects.find((p) => p.codex_slug === codex?.slug) ||
    store.activeStrataProject ||
    strataProjects[0] ||
    null;

  const strataSelect = h(
    'select',
    {
      class: 'input input-sm strata-wiki-link-select',
      'data-strata-wiki-switcher': '1',
      'aria-label': tr('Cambiar de proyecto .strata (y su Wiki)', 'Switch .strata project (and its Wiki)'),
      onChange: async (ev) => {
        const chosenPath = String(ev.target.value || '').trim();
        if (!chosenPath) return;
        try {
          const res = await dispatchAction('strata.wiki.bind', { file_path: chosenPath }, { recordUndo: false, silent: true });
          if (res?.codex) {
            store.activeCodex = res.codex;
            if (Array.isArray(res.codex_list)) store.codexList = res.codex_list;
            if (res.config) store.config = res.config;
          }
          if (res?.active_project) store.activeStrataProject = res.active_project;
          if (Array.isArray(res?.projects)) store.strataProjects = res.projects;
          store.selectedCodexEntityId = getActiveEntities()[0]?.id || null;
          tabParams.codexSlug = store.activeCodex?.slug || '';
          showToast(tr(`Wiki cambiada a: ${res?.title || 'Proyecto .strata'}`, `Wiki switched to: ${res?.title || '.strata project'}`), 'success', 1600);
          renderCodexModule(container, tabParams);
        } catch (err) {
          showToast(err?.message || tr('No se pudo cambiar la Wiki del proyecto.', 'Could not switch project Wiki.'), 'error');
        }
      },
    },
    ...(strataProjects.length > 0
      ? strataProjects.map((p) =>
          h(
            'option',
            { value: p.file_path, selected: Boolean(activeStrataProj && p.file_path === activeStrataProj.file_path) },
            `${p.title} (${p.file_name}) · ${p.wiki_entities_count || 0} fichas`
          )
        )
      : [h('option', { value: '' }, activeStrataProj ? `${activeStrataProj.title} (${activeStrataProj.file_name})` : tr('Cargando proyectos .strata…', 'Loading .strata projects…'))])
  );

  if (strataProjects.length === 0 && !window.__strataWikiListFetching) {
    window.__strataWikiListFetching = true;
    void dispatchAction('strata.projects.list', {}, { recordUndo: false, silent: true })
      .then((res) => {
        if (Array.isArray(res?.projects)) store.strataProjects = res.projects;
        if (res?.active_project) store.activeStrataProject = res.active_project;
        if (container && container.isConnected && Array.isArray(res?.projects) && res.projects.length > 0) {
          renderCodexModule(container, tabParams);
        }
      })
      .catch(() => {})
      .finally(() => {
        window.__strataWikiListFetching = false;
      });
  }

  const strataConnectedBar = h(
    'div',
    { class: 'strata-wiki-link-bar', 'data-strata-wiki-bar': '1' },
    h(
      'div',
      { class: 'strata-wiki-link-left' },
      h('span', { class: 'strata-wiki-link-pill' }, tr('📂 Archivo .strata', '📂 .strata File')),
      strataSelect
    ),
    h(
      'div',
      { class: 'strata-wiki-link-actions' },
      activeStrataProj?.file_path
        ? h(
            'button',
            {
              type: 'button',
              class: 'btn btn-primary btn-xs',
              'data-strata-wiki-open-editor': '1',
              onClick: () => window.__aegisNavigateToApp?.('strata', 'strata-editor', { filePath: activeStrataProj.file_path }),
            },
            iconSvg('edit', 12),
            h('span', null, tr('Abrir en Editor', 'Open in Editor'))
          )
        : null,
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-soft btn-xs',
          onClick: () => window.__aegisNavigateToApp?.('strata', 'strata-home'),
        },
        iconSvg('layers', 12),
        h('span', null, tr('Todos los .strata', 'All .strata'))
      )
    )
  );

  return h(
    'div',
    { class: 'codex-top-header codex-unified-header' },
    strataConnectedBar,
    headerTopRow,
    buildWikiSwitcherBar(container, tabParams, allEntities),
    buildWikiDirectoryPanel(container, tabParams, allEntities),
    viewsBar
  );
}

/**
 * Renderiza el módulo Wiki / Códice según la vista activa:
 * - 'graph'            -> [ ☊ Mapa de Relaciones (Grafo Interactivo) ]
 * - 'entity'           -> [ 📄 Expediente + Infobox ] (Lectura por pestañas + Infobox integrada lateral)
 * - 'ledger'           -> [ 📊 Anuario / Tabla Comparativa (Ledger) ]
 * - 'index' / 'gallery'-> [ ▦ Galería de Retratos / Tarjetas ] (Catálogo visual PRTS)
 */
export function renderCodexModule(container, tabParams = {}) {
  cleanupCodexGraph();

  const codex = store.activeCodex;
  if (!codex) {
    clear(container);
    return;
  }

  _activeCodexContainer = container;
  _activeCodexTabParams = tabParams;
  if (_inlineEditDraft && _inlineEditDraft.codexSlug && _inlineEditDraft.codexSlug !== codex.slug) {
    _inlineEditingEntityId = null;
    _inlineEditDraft = null;
    _inlineWikiSearchOpen = false;
  }

  const allEntities = getActiveEntities();
  const byId = new Map(allEntities.map((e) => [e.id, e]));
  const factions = allEntities.filter((e) => e.type === 'faction');

  const viewMode = tabParams.viewMode || (tabParams.entityId ? 'entity' : 'index');
  if (viewMode !== 'entity') {
    _lastRenderedEntityId = null;
    if (_inlineEditingEntityId) {
      _inlineEditingEntityId = null;
      _inlineEditDraft = null;
      _inlineWikiSearchOpen = false;
    }
  }

  // =========================================================================
  // VISTA 3: [ ☊ Mapa de Relaciones (Grafo Interactivo SVG) ]
  // =========================================================================
  if (viewMode === 'graph') {
    clear(container);
    const graphHost = h('div', { class: 'codex-graph-stage' });

    const factionFilterSel = h(
      'select',
      {
        class: 'select btn-sm',
        style: { height: '25px', padding: '0 8px' },
        onChange: () => {
          _graphFactionFilter = factionFilterSel.value;
          if (_activeGraphController) {
            _activeGraphController.setFactionFilter(_graphFactionFilter);
          }
        },
      },
      h('option', { value: '', selected: _graphFactionFilter === '' }, tr('Todas las organizaciones', 'All organizations')),
      ...factions.map((f) =>
        h('option', { value: f.id, selected: _graphFactionFilter === f.id }, `${f.code} · ${f.name}`)
      )
    );

    const recenterBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-sm btn-ghost',
        onClick: () => {
          if (_activeGraphController) _activeGraphController.recenter();
        },
      },
      colorIcon('center', 12, 'var(--accent-cyan, #38BDF8)'),
      tr('Centrar Vista', 'Center View')
    );

    const reheatBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-sm btn-ghost',
        onClick: () => {
          if (_activeGraphController) {
            _activeGraphController.reheat();
          }
        },
      },
      colorIcon('shuffle', 12, 'var(--accent-indigo, #818CF8)'),
      tr('Reordenar Distribución', 'Re-layout Graph')
    );

    const topBar = buildCodexTopSwitcher(container, tabParams, 'graph', allEntities);

    const graphStage = h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', width: '100%', height: '100%', overflow: 'hidden' } },
      h('div', { style: { padding: '12px 18px 0 18px', flexShrink: '0' } }, topBar),
      h(
        'div',
        { class: 'codex-graph-view', style: { flex: '1', minHeight: '0' } },
        graphHost,
        h(
          'div',
          {
            class: 'graph-hud',
            style: { flexWrap: 'wrap', maxWidth: 'calc(100% - 28px)', boxSizing: 'border-box', gap: '8px' },
          },
          factionFilterSel,
          recenterBtn,
          reheatBtn,
          buildWikiHelpBtn('graph'),
          h(
            'span',
            { style: { fontSize: '11.5px', color: 'var(--text-muted)', marginLeft: '2px', lineHeight: '1.35' } },
            tr(
              'Mapa interactivo SVG: arrastra cualquier nodo · Clic: inspeccionar · Doble clic: abrir ficha',
              'Interactive SVG Map: drag any node · Click: inspect · Double-click: open entry'
            )
          )
        )
      )
    );

    container.appendChild(graphStage);

    _activeGraphController = mountCodexGraph(graphHost, {
      entities: allEntities,
      savedPositions: codex.node_positions || null,
      relationsFilterFactionId: _graphFactionFilter,
      onPositionCommit: async (positionsMap) => {
        try {
          await dispatchAction(
            'codex.manage',
            {
              op: 'save_positions',
              slug: codex.slug,
              node_positions: positionsMap,
            },
            { recordUndo: false }
          );
        } catch (_err) {
          // Ignorar silenciosamente si aún no sincroniza
        }
      },
      onSelectEntity: (entityId) => {
        store.selectedCodexEntityId = entityId;
        store.rightSidebarTab = 'inspector';
        bus.emit('inspector.updated', { kind: 'codex', entityId });
      },
      onOpenEntity: (entityId) => {
        store.selectedCodexEntityId = entityId;
        tabParams.entityId = entityId;
        tabParams.viewMode = 'entity';
        renderCodexModule(container, tabParams);
      },
    });
    return;
  }

  withPreservedScroll(container, () => {
    clear(container);
    const pro = isProMode();

  // =========================================================================
  // VISTA 2: [ 📄 Expediente + Infobox ] (Lectura + Infobox Completa Integrada)
  // =========================================================================
  if (viewMode === 'entity') {
    const targetEntityId = tabParams.entityId || store.selectedCodexEntityId || allEntities[0]?.id;
    const selectedEntity = targetEntityId && byId.has(targetEntityId) ? byId.get(targetEntityId) : allEntities[0];

    if (selectedEntity) {
      store.selectedCodexEntityId = selectedEntity.id;
      tabParams.entityId = selectedEntity.id;

      const softRender = Boolean(tabParams.softUpdate);
      tabParams.softUpdate = false;
      const shouldAnimateArticle = !softRender && _lastRenderedEntityId !== selectedEntity.id;
      _lastRenderedEntityId = selectedEntity.id;

      const isInlineEditing = Boolean(
        _inlineEditingEntityId &&
          _inlineEditDraft &&
          _inlineEditingEntityId === selectedEntity.id &&
          _inlineEditDraft.id === selectedEntity.id
      );

      const enterInlineEdit = () => {
        _inlineEditingEntityId = selectedEntity.id;
        _inlineEditDraft = initInlineEditDraft(selectedEntity, codex.slug);
        _inlineWikiSearchOpen = false;
        tabParams.softUpdate = true;
        renderCodexModule(container, tabParams);
      };

      const exitInlineEdit = () => {
        _inlineEditingEntityId = null;
        _inlineEditDraft = null;
        _inlineWikiSearchOpen = false;
        tabParams.softUpdate = true;
        renderCodexModule(container, tabParams);
      };

      const activeDocTab = tabParams.dossierTab || _dossierTabByEntity.get(selectedEntity.id) || 'summary';
      _dossierTabByEntity.set(selectedEntity.id, activeDocTab);
      tabParams.dossierTab = activeDocTab;
      const docTabsMeta = [
        { id: 'summary', label: tr('Resumen', 'Summary') },
        { id: 'history', label: tr('Historia', 'History') },
        { id: 'classified', label: tr('Notas', 'Notes') },
        { id: 'skills', label: pro ? tr('Capacidades', 'Capabilities') : tr('Habilidades', 'Skills') },
      ];

      const factionEnt = selectedEntity.faction_id ? byId.get(selectedEntity.faction_id) : null;
      const entityQuickSelector = h(
        'select',
        {
          class: 'select btn-sm',
          style: { maxWidth: '220px' },
          onChange: (e) => {
            _inlineEditingEntityId = null;
            _inlineEditDraft = null;
            _inlineWikiSearchOpen = false;
            tabParams.entityId = e.currentTarget.value;
            store.selectedCodexEntityId = e.currentTarget.value;
            renderCodexModule(container, tabParams);
          },
        },
        ...allEntities.map((ent) =>
          h('option', { value: ent.id, selected: ent.id === selectedEntity.id }, `${ent.code} · ${ent.name}`)
        )
      );

      const editorialBadge = getEntityEditorialBadge(selectedEntity, pro);

      let metaLeftNode;
      let metaRightNode;
      let inlineAutofillNode = null;
      let titleNode;
      let subtitleNode;

      if (isInlineEditing) {
        const typeSel = h(
          'select',
          {
            class: 'select btn-sm wiki-inline-meta-select',
            title: tr('Tipo base', 'Base type'),
            onChange: () => {
              _inlineEditDraft.type = typeSel.value;
              _inlineEditDraft.category = getTypeLabelForMode(typeSel.value, pro);
            },
          },
          ...Object.keys(ENTITY_TYPE_LABELS).map((k) =>
            h('option', { value: k, selected: _inlineEditDraft.type === k }, getTypeLabelForMode(k, pro))
          )
        );
        const eraInput = h('input', {
          type: 'text',
          class: 'input btn-sm wiki-inline-meta-input',
          placeholder: tr('Etapa / Era...', 'Era / Period...'),
          maxlength: '80',
          value: _inlineEditDraft.era || '',
        });
        eraInput.addEventListener('input', () => {
          _inlineEditDraft.era = eraInput.value;
        });
        const factionSel = h(
          'select',
          {
            class: 'select btn-sm wiki-inline-meta-select',
            title: pro ? tr('Organización', 'Organization') : tr('Facción', 'Faction'),
            onChange: () => {
              _inlineEditDraft.faction_id = factionSel.value || '';
            },
          },
          h('option', { value: '', selected: !_inlineEditDraft.faction_id }, pro ? tr('Sin organización', 'No organization') : tr('Sin facción', 'No faction')),
          ...factions
            .filter((f) => f.id !== selectedEntity.id)
            .map((f) => h('option', { value: f.id, selected: _inlineEditDraft.faction_id === f.id }, `${f.code} · ${f.name}`))
        );

        metaLeftNode = h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
          h('span', { class: 'code-pill' }, selectedEntity.code),
          h('span', { class: 'tag tag-amber wiki-editing-pill' }, tr('Modo Edición', 'Edit Mode')),
          typeSel,
          eraInput,
          factionSel
        );

        metaRightNode = h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
          h(
            'button',
            {
              type: 'button',
              class: _inlineWikiSearchOpen ? 'btn btn-sm btn-soft' : 'btn btn-sm btn-ghost',
              title: tr('Importar secciones, infobox e imagen desde Wikipedia', 'Import sections, infobox & image from Wikipedia'),
              onClick: () => {
                _inlineWikiSearchOpen = !_inlineWikiSearchOpen;
                tabParams.softUpdate = true;
                renderCodexModule(container, tabParams);
              },
            },
            colorIcon('globe', 12, 'var(--accent-cyan, #38BDF8)'),
            'Wikipedia'
          ),
          buildWikiHelpBtn('wikipedia'),
          h(
            'button',
            {
              type: 'button',
              id: 'wiki-inline-cancel-btn',
              class: 'btn btn-sm btn-ghost',
              onClick: exitInlineEdit,
            },
            tr('Cancelar', 'Cancel')
          ),
          h(
            'button',
            {
              type: 'button',
              id: 'wiki-inline-save-btn',
              class: 'btn btn-sm btn-primary wiki-inline-save-btn',
              onClick: () => commitInlineEditDraft(selectedEntity),
            },
            colorIcon('check', 12, '#ffffff'),
            tr('Guardar en Wiki', 'Save to Wiki')
          )
        );

        if (_inlineWikiSearchOpen) {
          const wikiQueryInput = h('input', {
            type: 'text',
            class: 'input btn-sm',
            placeholder: tr('Buscar artículo en Wikipedia (ej: Nikola Tesla)...', 'Search Wikipedia article (e.g. Nikola Tesla)...'),
            value: _inlineEditDraft.name || '',
            maxlength: '120',
          });
          const btnFetchWiki = h(
            'button',
            {
              type: 'button',
              class: 'btn btn-sm btn-soft',
              onClick: async () => {
                const termQuery = wikiQueryInput.value.trim() || _inlineEditDraft.name.trim();
                if (!termQuery) {
                  showToast(tr('Escribe un término para buscar en Wikipedia.', 'Enter a term to search Wikipedia.'), 'info');
                  return;
                }
                btnFetchWiki.disabled = true;
                const prevLabel = btnFetchWiki.textContent;
                btnFetchWiki.textContent = tr('Consultando...', 'Querying...');
                try {
                  const res = await callFetchMarketData({ kind: 'wikipedia', term: termQuery });
                  const imported = buildWikipediaImportPayload(res, termQuery);
                  if (!imported.markdownBody && !imported.localPortrait && imported.attributes.length === 0) {
                    showToast(
                      tr(`No se encontró artículo para "${termQuery}".`, `No article found for "${termQuery}".`),
                      'info'
                    );
                    return;
                  }
                  if (!_inlineEditDraft.name.trim()) _inlineEditDraft.name = imported.title;
                  if (imported.suggestedSubtitle && !_inlineEditDraft.subtitle.trim()) {
                    _inlineEditDraft.subtitle = imported.suggestedSubtitle;
                  }
                  if (imported.markdownBody) {
                    _inlineEditDraft.tabs.summary = imported.markdownBody;
                  }
                  if (imported.attributes.length > 0) {
                    _inlineEditDraft.attributes = mergeImportedAttributes(
                      _inlineEditDraft.attributes || [],
                      imported.attributes,
                      { isEdit: true }
                    );
                  }
                  if (imported.localPortrait) {
                    _inlineEditDraft.portrait = imported.localPortrait;
                  }
                  _inlineWikiSearchOpen = false;
                  tabParams.softUpdate = true;
                  renderCodexModule(container, tabParams);
                  const extras = [
                    imported.sectionsCount > 0 ? tr(`${imported.sectionsCount} secciones`, `${imported.sectionsCount} sections`) : '',
                    imported.attributes.length > 0 ? tr(`${imported.attributes.length} datos Infobox`, `${imported.attributes.length} Infobox fields`) : '',
                  ]
                    .filter(Boolean)
                    .join(' · ');
                  showToast(
                    tr(
                      `Datos importados de Wikipedia (${imported.title})${extras ? `: ${extras}` : ''}.`,
                      `Imported from Wikipedia (${imported.title})${extras ? `: ${extras}` : ''}.`
                    ),
                    'success',
                    2600
                  );
                } catch (err) {
                  showToast(err.message || tr('Error al consultar Wikipedia.', 'Error querying Wikipedia.'), 'error');
                } finally {
                  btnFetchWiki.disabled = false;
                  btnFetchWiki.textContent = prevLabel;
                }
              },
            },
            tr('Importar al artículo', 'Import to Article')
          );
          inlineAutofillNode = h(
            'div',
            { class: 'wiki-inline-autofill-bar' },
            colorIcon('globe', 14, 'var(--accent-cyan, #38BDF8)'),
            wikiQueryInput,
            btnFetchWiki,
            buildWikiHelpBtn('wikipedia'),
            h(
              'button',
              {
                type: 'button',
                class: 'btn btn-sm btn-ghost',
                onClick: () => {
                  _inlineWikiSearchOpen = false;
                  tabParams.softUpdate = true;
                  renderCodexModule(container, tabParams);
                },
              },
              iconSvg('win-close', 10)
            )
          );
        }

        const titleInput = h('input', {
          type: 'text',
          id: 'wiki-inline-title-input',
          class: 'wiki-inline-title-input',
          placeholder: tr('Título de la entrada Wiki...', 'Wiki entry title...'),
          maxlength: '160',
          value: _inlineEditDraft.name || '',
        });
        titleInput.addEventListener('input', () => {
          _inlineEditDraft.name = titleInput.value;
        });
        titleInput.addEventListener('keydown', (ev) => {
          if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') {
            ev.preventDefault();
            commitInlineEditDraft(selectedEntity);
          }
        });

        const subInput = h('input', {
          type: 'text',
          id: 'wiki-inline-subtitle-input',
          class: 'wiki-inline-subtitle-input',
          placeholder: tr('Subtítulo, rol o síntesis breve...', 'Subtitle, role, or brief summary...'),
          maxlength: '240',
          value: _inlineEditDraft.subtitle || '',
        });
        subInput.addEventListener('input', () => {
          _inlineEditDraft.subtitle = subInput.value;
        });
        subInput.addEventListener('keydown', (ev) => {
          if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') {
            ev.preventDefault();
            commitInlineEditDraft(selectedEntity);
          }
        });

        titleNode = titleInput;
        subtitleNode = subInput;
      } else {
        metaLeftNode = h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
          h('span', { class: 'code-pill' }, selectedEntity.code),
          h('span', { class: editorialBadge.className }, editorialBadge.text),
          h('span', { class: TYPE_TAG_CLASS[selectedEntity.type] || 'tag' }, getTypeLabelForMode(selectedEntity.type, pro)),
          selectedEntity.era ? h('span', { class: 'tag' }, selectedEntity.era) : null,
          factionEnt
            ? h(
                'button',
                {
                  type: 'button',
                  class: 'tag tag-cyan',
                  style: { cursor: 'pointer' },
                  onClick: () => {
                    tabParams.entityId = factionEnt.id;
                    renderCodexModule(container, tabParams);
                  },
                },
                `${pro ? tr('Organización', 'Organization') : tr('Facción', 'Faction')}: ${factionEnt.name}`
              )
            : null
        );
        metaRightNode = h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
          entityQuickSelector,
          h(
            'button',
            {
              type: 'button',
              id: 'wiki-inline-edit-toggle',
              class: 'btn btn-sm btn-primary wiki-mode-edit-btn',
              title: tr('Editar directamente sobre la vista de la Wiki', 'Edit directly inline in Wiki view'),
              onClick: enterInlineEdit,
            },
            colorIcon('edit', 12, '#ffffff'),
            tr('Modo Edición', 'Edit Mode')
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-sm btn-ghost',
              title: tr('Más opciones', 'More options'),
              onClick: (e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                openContextMenu(rect.left, rect.bottom + 4, [
                  {
                    label: tr('Modo Edición en Wiki', 'Inline Wiki Edit Mode'),
                    icon: 'edit',
                    onSelect: enterInlineEdit,
                  },
                  {
                    label: tr('Editar en ventana clásica', 'Edit in classic modal'),
                    onSelect: () => openEntityEditorModal(selectedEntity),
                  },
                  {
                    label: tr('Duplicar ficha', 'Duplicate entry'),
                    onSelect: async () => {
                      try {
                        const res = await dispatchAction('codex.entity.duplicate', {
                          codex_slug: codex.slug,
                          id: selectedEntity.id,
                        });
                        bus.emit('codex.open_tab', { entityId: res.entity.id, background: false });
                        showToast(tr('Ficha duplicada.', 'Entry duplicated.'), 'success');
                      } catch (err) {
                        showToast(err.message, 'error');
                      }
                    },
                  },
                  {
                    label: tr('Exportar ficha (.codex.json)', 'Export entry (.codex.json)'),
                    onSelect: () => exportActiveCodex(selectedEntity.id),
                  },
                  { separator: true },
                  {
                    label: tr('Eliminar ficha', 'Delete entry'),
                    danger: true,
                    onSelect: () => deleteEntityWithConfirm(selectedEntity),
                  },
                ]);
              },
            },
            iconSvg('more', 13)
          )
        );
        titleNode = h(
          'h1',
          {
            class: 'wiki-article-title selectable',
            title: tr('Doble clic para activar Modo Edición', 'Double-click to enable Edit Mode'),
            onDblClick: enterInlineEdit,
          },
          selectedEntity.name
        );
        subtitleNode = selectedEntity.subtitle
          ? h(
              'div',
              {
                class: 'wiki-article-subtitle selectable',
                title: tr('Doble clic para activar Modo Edición', 'Double-click to enable Edit Mode'),
                onDblClick: enterInlineEdit,
              },
              selectedEntity.subtitle
            )
          : null;
      }

      const articleHeader = h(
        'header',
        { class: 'wiki-article-header' },
        h(
          'div',
          { class: 'wiki-article-meta-bar', style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' } },
          metaLeftNode,
          metaRightNode
        ),
        inlineAutofillNode,
        titleNode,
        subtitleNode
      );

      const docTabsBar = h(
        'nav',
        { class: 'wiki-doc-tabs' },
        ...docTabsMeta.map((t) =>
          h(
            'button',
            {
              type: 'button',
              class: activeDocTab === t.id ? 'wiki-doc-tab active' : 'wiki-doc-tab',
              onClick: () => {
                _dossierTabByEntity.set(selectedEntity.id, t.id);
                tabParams.dossierTab = t.id;
                tabParams.softUpdate = true;
                renderCodexModule(container, tabParams);
              },
            },
            t.label
          )
        )
      );

      let tabBodyNode;
      if (isInlineEditing) {
        if (activeDocTab === 'skills') {
          const skillCards = (_inlineEditDraft.skills || []).map((sk, idx) => {
            const titleIn = h('input', {
              type: 'text',
              class: 'input btn-sm wiki-inline-skill-title',
              placeholder: tr('Título de la capacidad o rasgo...', 'Capability or trait title...'),
              maxlength: '80',
              value: sk.title || '',
            });
            const descTa = h(
              'textarea',
              {
                class: 'textarea wiki-inline-skill-desc',
                rows: '2',
                maxlength: '600',
                placeholder: tr('Descripción o efecto detallado...', 'Detailed description or effect...'),
              },
              sk.desc || ''
            );
            titleIn.addEventListener('input', () => {
              _inlineEditDraft.skills[idx].title = titleIn.value;
            });
            descTa.addEventListener('input', () => {
              _inlineEditDraft.skills[idx].desc = descTa.value;
            });
            return h(
              'div',
              { class: 'wiki-skill-row is-editing' },
              h(
                'span',
                { class: 'mono', style: { fontSize: '11px', fontWeight: '700', color: 'var(--accent-cyan)', flexShrink: '0', marginTop: '6px' } },
                String(idx + 1).padStart(2, '0')
              ),
              h(
                'div',
                { style: { display: 'flex', flexDirection: 'column', gap: '6px', flex: '1', minWidth: '0' } },
                titleIn,
                descTa
              ),
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-ghost btn-xs wiki-inline-row-del',
                  title: tr('Eliminar capacidad', 'Remove capability'),
                  onClick: () => {
                    _inlineEditDraft.skills.splice(idx, 1);
                    tabParams.softUpdate = true;
                    renderCodexModule(container, tabParams);
                  },
                },
                iconSvg('win-close', 10)
              )
            );
          });
          tabBodyNode = h(
            'div',
            { class: 'wiki-skills-editor-list', style: { display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '8px' } },
            skillCards.length > 0
              ? skillCards
              : h('div', { style: { fontSize: '12.5px', color: 'var(--text-muted)', padding: '12px 0' } }, tr('No hay capacidades añadidas todavía.', 'No capabilities added yet.')),
            h(
              'button',
              {
                type: 'button',
                id: 'wiki-inline-add-skill-btn',
                class: 'btn btn-sm btn-soft',
                style: { alignSelf: 'flex-start', marginTop: '4px' },
                onClick: () => {
                  _inlineEditDraft.skills.push({ title: '', desc: '' });
                  tabParams.softUpdate = true;
                  renderCodexModule(container, tabParams);
                },
              },
              colorIcon('plus', 11, 'var(--accent-emerald, #10B981)'),
              pro ? tr('Añadir capacidad', 'Add capability') : tr('Añadir habilidad', 'Add skill')
            )
          );
        } else {
          const proseKey = activeDocTab === 'classified' ? 'classifiedClean' : activeDocTab;
          const livePreviewBody = h('div', { class: 'wiki-prose wiki-inline-live-preview-body' });
          const renderLivePreview = (raw) => {
            clear(livePreviewBody);
            livePreviewBody.appendChild(
              renderSafeWikiContent(
                raw,
                allEntities,
                (targetId, opts = {}) => {
                  bus.emit('codex.open_tab', {
                    entityId: targetId,
                    background: Boolean(opts.background),
                  });
                },
                () => {}
              )
            );
          };
          renderLivePreview(_inlineEditDraft.tabs[proseKey] || '');

          const proseTa = h(
            'textarea',
            {
              id: 'wiki-inline-prose-textarea',
              class: 'wiki-inline-prose-editor',
              maxlength: '250000',
              placeholder: tr(
                'Redacta directamente como se verá en la Wiki. Usa **negrita**, ## Subtítulos y [[Nombre de Ficha]] para enlazar otras entradas...',
                'Write directly as it will appear in the Wiki. Use **bold**, ## Headings, and [[Entry Name]] to link other entries...'
              ),
            },
            _inlineEditDraft.tabs[proseKey] || ''
          );

          const syncTextareaHeight = () => {
            proseTa.style.height = 'auto';
            proseTa.style.height = `${Math.max(190, proseTa.scrollHeight + 6)}px`;
          };

          const insertSnippet = (before, after, placeholder) => {
            const start = Number.isInteger(proseTa.selectionStart) ? proseTa.selectionStart : proseTa.value.length;
            const end = Number.isInteger(proseTa.selectionEnd) ? proseTa.selectionEnd : proseTa.value.length;
            const selected = proseTa.value.slice(start, end) || placeholder;
            proseTa.value = `${proseTa.value.slice(0, start)}${before}${selected}${after}${proseTa.value.slice(end)}`;
            _inlineEditDraft.tabs[proseKey] = proseTa.value;
            renderLivePreview(proseTa.value);
            syncTextareaHeight();
            proseTa.focus();
            const caret = start + before.length + selected.length + after.length;
            if (typeof proseTa.setSelectionRange === 'function') {
              proseTa.setSelectionRange(caret, caret);
            }
          };

          proseTa.addEventListener('input', () => {
            _inlineEditDraft.tabs[proseKey] = proseTa.value;
            renderLivePreview(proseTa.value);
            syncTextareaHeight();
          });
          proseTa.addEventListener('keydown', (ev) => {
            if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') {
              ev.preventDefault();
              commitInlineEditDraft(selectedEntity);
            }
          });
          requestAnimationFrame(syncTextareaHeight);

          const otherEntities = allEntities.filter((ent) => ent.id !== selectedEntity.id);
          const linkPicker = h(
            'select',
            {
              class: 'select btn-sm wiki-inline-link-picker',
              onChange: () => {
                const chosen = linkPicker.value;
                if (!chosen) return;
                insertSnippet('[[', ']]', chosen);
                linkPicker.selectedIndex = 0;
              },
            },
            h('option', { value: '' }, tr('+ Insertar [[Enlace Wiki]]', '+ Insert [[Wiki Link]]')),
            ...otherEntities.map((ent) => h('option', { value: ent.name }, `${ent.code} · ${ent.name}`))
          );

          const toolbar = h(
            'div',
            { class: 'wiki-inline-prose-toolbar' },
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap' } },
              h('button', { type: 'button', class: 'btn btn-xs btn-ghost', title: tr('Negrita', 'Bold'), onClick: () => insertSnippet('**', '**', tr('texto', 'text')) }, h('strong', null, 'B')),
              h('button', { type: 'button', class: 'btn btn-xs btn-ghost', title: tr('Subtítulo', 'Heading'), onClick: () => insertSnippet('\n## ', '\n', tr('Subtítulo', 'Heading')) }, 'H2'),
              h('button', { type: 'button', class: 'btn btn-xs btn-ghost', title: tr('Viñeta', 'Bullet list'), onClick: () => insertSnippet('\n• ', '', tr('Elemento', 'Item')) }, tr('• Lista', '• List')),
              linkPicker,
              buildWikiHelpBtn('wikilinks')
            ),
            h('span', { class: 'sub-hint', style: { fontSize: '11px' } }, tr('Ctrl+S para guardar', 'Ctrl+S to save'))
          );

          tabBodyNode = h(
            'div',
            { class: 'wiki-prose-editor-wrap' },
            toolbar,
            proseTa,
            h(
              'div',
              { class: 'wiki-inline-live-preview' },
              h('div', { class: 'wiki-inline-live-preview-head' }, tr('Vista previa en vivo como en la Wiki', 'Live preview as shown in Wiki')),
              livePreviewBody
            )
          );
        }
      } else if (activeDocTab === 'skills') {
        const skillsList = extractEntitySkills(selectedEntity);
        tabBodyNode = h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '8px' } },
          ...skillsList.map((sk, idx) => {
            const colonIdx = sk.indexOf(':');
            const hasHeading = colonIdx > 0 && colonIdx < 48;
            const headText = hasHeading ? sk.slice(0, colonIdx).trim() : '';
            const bodyText = hasHeading ? sk.slice(colonIdx + 1).trim() : sk;
            return h(
              'div',
              {
                class: 'wiki-skill-row',
                style: {
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '12px',
                  padding: '10px 12px',
                  borderLeft: '2px solid var(--accent-cyan)',
                  borderBottom: '1px solid var(--border-hairline)',
                  background: 'var(--bg-surface)',
                  borderRadius: '6px',
                },
              },
              h(
                'span',
                { class: 'mono', style: { fontSize: '11px', fontWeight: '700', color: 'var(--accent-cyan)', flexShrink: '0', marginTop: '2px' } },
                String(idx + 1).padStart(2, '0')
              ),
              h(
                'div',
                { style: { fontSize: '13px', color: 'var(--text-primary)', lineHeight: '1.5', minWidth: '0', flex: '1' } },
                hasHeading ? h('strong', { style: { marginRight: '6px' } }, `${headText}:`) : null,
                bodyText
              )
            );
          })
        );
      } else {
        const rawTabText =
          activeDocTab === 'classified'
            ? String(selectedEntity.tabs.classified || '').split('[HABILIDADES]')[0].trim()
            : selectedEntity.tabs[activeDocTab] || '';
        const proseFragment = renderSafeWikiContent(
          rawTabText,
          allEntities,
          (targetId, opts = {}) => {
            bus.emit('codex.open_tab', {
              entityId: targetId,
              background: Boolean(opts.background),
            });
          },
          (missingName) => {
            openEntityEditorModal(null, missingName);
          }
        );
        tabBodyNode = h('div', { class: 'wiki-prose', onDblClick: enterInlineEdit }, proseFragment);
      }

      // Columna derecha integrada: Infobox completa en la misma pantalla del Expediente
      const inlineInfoboxCol = h('aside', { class: 'dossier-infobox-col wiki-infobox-panel' });
      renderCodexInfoboxInspector(inlineInfoboxCol, selectedEntity.id);

      const layoutClass = [
        'dossier-split-layout',
        shouldAnimateArticle && !document.body?.classList.contains('is-reactive-update') ? 'wiki-article-enter' : '',
        isInlineEditing ? 'is-editing-inline' : '',
      ]
        .filter(Boolean)
        .join(' ');

      const buildBacklinksPanel = () => {
        const myId = String(selectedEntity?.id || '');
        const myName = String(selectedEntity?.name || '').trim();
        const myCode = String(selectedEntity?.code || '').trim();
        if (!myName) return null;
        const nameLow = myName.toLowerCase();
        const codeLow = myCode.toLowerCase();
        const backlinks = [];

        for (const other of allEntities || []) {
          if (!other || String(other.id) === myId || other.deleted_at) continue;
          const bodyParts = [
            other.summary || '',
            other.lore || '',
            other.description || '',
            other.notes || '',
            other.content || '',
            ...(Array.isArray(other.sections) ? other.sections.map((s) => `${s?.title || ''} ${s?.body || s?.content || ''}`) : []),
            ...(Array.isArray(other.blocks) ? other.blocks.map((b) => `${b?.title || ''} ${b?.text || b?.content || ''}`) : []),
            ...(Array.isArray(other.custom_fields) ? other.custom_fields.map((f) => `${f?.label || ''} ${f?.value || ''}`) : []),
          ];
          const fullText = bodyParts.join(' ');
          const textLow = fullText.toLowerCase();
          const hasRel = Array.isArray(other.relations) && other.relations.some((r) => r && String(r.target_id) === myId);
          const hasBracket = textLow.includes(`[[${nameLow}]]`);
          const hasWordMention = nameLow.length >= 3 && textLow.includes(nameLow);
          const hasCodeMention = codeLow.length >= 3 && textLow.includes(codeLow);
          if (hasRel || hasBracket || hasWordMention || hasCodeMention) {
            let snippet = '';
            const idx = textLow.indexOf(nameLow);
            if (idx >= 0) {
              const start = Math.max(0, idx - 45);
              const end = Math.min(fullText.length, idx + myName.length + 70);
              snippet = `${start > 0 ? '…' : ''}${fullText.slice(start, end).replace(/\s+/g, ' ').trim()}${end < fullText.length ? '…' : ''}`;
            } else if (hasRel) {
              snippet = tr('Vinculado desde sus relaciones directas.', 'Linked via direct relations.');
            }
            backlinks.push({ other, snippet });
          }
        }

        return h(
          'section',
          {
            class: 'vnext-card codex-backlinks-panel',
            'data-codex-backlinks': '1',
            style: {
              marginTop: '22px',
              padding: '14px 16px',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
            },
          },
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' } },
            h(
              'strong',
              { style: { fontSize: '13px', display: 'inline-flex', alignItems: 'center', gap: '6px' } },
              colorIcon('graph', 13, 'var(--accent-cyan, #38BDF8)'),
              tr('Menciones entrantes (Backlinks)', 'Incoming Mentions (Backlinks)')
            ),
            h('span', { class: 'tag tag-cyan', style: { fontSize: '11px' } }, String(backlinks.length))
          ),
          backlinks.length > 0
            ? h(
                'div',
                { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: '8px' } },
                ...backlinks.map(({ other, snippet }) =>
                  h(
                    'button',
                    {
                      type: 'button',
                      class: 'btn btn-ghost',
                      'data-codex-backlink-id': other.id,
                      style: {
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'flex-start',
                        gap: '4px',
                        padding: '10px 12px',
                        textAlign: 'left',
                        borderRadius: '11px',
                        background: 'var(--bg-surface-2, rgba(255,255,255,0.04))',
                        height: 'auto',
                      },
                      onClick: () => {
                        store.selectedCodexEntityId = other.id;
                        if (tabParams) tabParams.entityId = other.id;
                        renderCodexModule(container, { ...(tabParams || {}), viewMode: 'entity', entityId: other.id });
                      },
                    },
                    h('strong', { style: { fontSize: '12.5px', color: 'var(--text-primary)' } }, other.name || other.id),
                    snippet
                      ? h('span', { class: 'sub-hint', style: { fontSize: '11px', lineHeight: '1.35', whiteSpace: 'normal' } }, snippet)
                      : null
                  )
                )
              )
            : h(
                'span',
                { class: 'apex-inline-hint' },
                tr(
                  'Ninguna otra ficha del Códice menciona todavía este título (podés citarla por nombre o con [[Nombre]]).',
                  'No other Codex entry mentions this title yet (mention it by name or with [[Name]]).'
                )
              )
        );
      };

      container.appendChild(
        h(
          'div',
          { class: 'editorial-scroll' },
          h(
            'div',
            { class: 'editorial-container wide' },
            buildCodexTopSwitcher(container, tabParams, 'entity', allEntities),
            h(
              'div',
              { class: layoutClass },
              h('article', { class: 'wiki-article-body', style: { minWidth: '0' } }, articleHeader, docTabsBar, tabBodyNode, buildBacklinksPanel()),
              inlineInfoboxCol
            )
          )
        )
      );
      return;
    }

    container.appendChild(
      h(
        'div',
        { class: 'editorial-scroll' },
        h(
          'div',
          { class: 'editorial-container wide' },
          buildCodexTopSwitcher(container, tabParams, 'entity', allEntities),
          h(
            'div',
            { class: 'visual-section-card', style: { padding: '28px', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '10px' } },
            h(
              'strong',
              { style: { fontSize: '15px', color: 'var(--text-primary)' } },
              tr(`${codex.title} aún no tiene fichas`, `${codex.title} has no entries yet`)
            ),
            h(
              'span',
              { style: { fontSize: '12.5px', color: 'var(--text-secondary)' } },
              tr('Crea la primera ficha manualmente o autocomplétala desde Wikipedia.', 'Create your first entry manually or auto-fill it from Wikipedia.')
            ),
            h(
              'button',
              { type: 'button', class: 'btn btn-primary btn-sm', onClick: () => openEntityEditorModal(null) },
              colorIcon('plus', 12, '#ffffff'),
              tr('Crear primera ficha', 'Create First Entry')
            )
          )
        )
      )
    );
    return;
  }

  // =========================================================================
  // VISTA 4 (Nueva): [ ⏳ Línea de Tiempo / Eras ]
  // =========================================================================
  if (viewMode === 'timeline') {
    clear(container);
    const campaigns = Array.isArray(store.commandState?.campaigns?.items)
      ? store.commandState.campaigns.items.filter((c) => !c.deleted_at)
      : [];
    const items = [];
    const parseChronoYear = (rawStr) => {
      const s = String(rawStr || '').trim();
      if (!s) return null;
      const isBce = /(a\.c\.?|bce|bc)\b/i.test(s);
      const m = s.match(/(-?\d{1,6})/);
      if (!m) return null;
      let num = Number.parseInt(m[1], 10);
      if (!Number.isFinite(num)) return null;
      if (isBce && num > 0) num = -num;
      return num;
    };

    for (const ent of allEntities) {
      const attrYear = (ent.attributes || []).find((a) => /^(año|year)$/i.test(String(a?.key || '').trim()))?.value || '';
      const rawYear = String(ent.year || attrYear || '').trim();
      const parsedYr = parseChronoYear(rawYear || ent.era || ent.created_at);
      if (rawYear || ent.type === 'event' || ent.era) {
        const displayYear = rawYear || (parsedYr !== null ? String(parsedYr) : '');
        items.push({
          id: ent.id,
          yearNum: parsedYr !== null ? parsedYr : 999999,
          yearLabel: displayYear || tr('Sin año', 'No year'),
          sortKey: String(rawYear || ent.era || ent.created_at || '2026'),
          era: ent.era || tr('Hito del Códice', 'Codex Milestone'),
          title: ent.name,
          sub: ent.summary || ent.subtitle || getTypeLabelForMode(ent.type, pro),
          type: ent.type,
          rels: (ent.relations || []).length,
          onOpen: () => {
            store.selectedCodexEntityId = ent.id;
            tabParams.entityId = ent.id;
            tabParams.viewMode = 'entity';
            renderCodexModule(container, tabParams);
          },
        });
      }
    }
    for (const c of campaigns) {
      const yr = parseChronoYear(c.target_date || c.created_at || '2026');
      items.push({
        id: c.id,
        yearNum: yr !== null ? yr : 2026,
        yearLabel: String(c.target_date || (yr !== null ? yr : '2026')),
        sortKey: String(c.target_date || c.created_at || '2026'),
        era: c.target_date || tr('Objetivo', 'Goal'),
        title: c.title || tr('Proyecto', 'Project'),
        sub: tr('Hito vinculado desde Desarrollo Personal', 'Milestone linked from Personal Growth'),
        type: 'event',
        rels: 0,
        onOpen: () => window.__aegisNavigateToApp?.('growth', 'missions', { campaignId: c.id }),
      });
    }
    items.sort((a, b) => (a.yearNum !== b.yearNum ? a.yearNum - b.yearNum : a.sortKey.localeCompare(b.sortKey)));

    container.appendChild(
      h(
        'div',
        { class: 'editorial-scroll' },
        h(
          'div',
          { class: 'editorial-container wide' },
          buildCodexTopSwitcher(container, tabParams, 'timeline', allEntities),
          h(
            'div',
            { class: 'wiki-timeline-shell', 'data-wiki-timeline': '1' },
            h(
              'header',
              { class: 'wiki-timeline-head' },
              area3dIconSvg('hourglass', 32),
              h(
                'div',
                { style: { flex: '1', minWidth: '0' } },
                h('h2', { style: { margin: 0, fontSize: '17px' } }, tr('Línea de Tiempo Cronológica por Año', 'Chronological Timeline by Year')),
                h('span', { class: 'sub-hint' }, tr('Ordena automáticamente tus fichas Wiki por su campo Año (ej: -300, 1984, 2026), Eventos y metas.', 'Sorts all Wiki entries chronologically by their Year field (e.g. -300, 1984, 2026), Events & goals.'))
              ),
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-primary btn-sm',
                  'data-timeline-add-btn': '1',
                  onClick: () => openEntityEditorModal(null, { defaultType: 'event' }),
                },
                iconSvg('plus', 13),
                tr('Nuevo Hito / Año', 'New Milestone / Year')
              )
            ),
            items.length > 0
              ? h(
                  'div',
                  { class: 'wiki-timeline-track' },
                  ...items.map((it) =>
                    h(
                      'article',
                      { class: 'wiki-timeline-node', 'data-timeline-year': it.yearLabel, onClick: it.onOpen },
                      h('span', { class: 'wiki-timeline-dot', style: { background: getEntityTypeColor(it.type) } }),
                      h(
                        'div',
                        { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' } },
                        h('span', { class: 'tag tag-amber mono', style: { fontWeight: '700' } }, `${tr('Año:', 'Year:')} ${it.yearLabel}`),
                        h('span', { class: 'mono wiki-timeline-era' }, it.era)
                      ),
                      h('h3', { class: 'wiki-timeline-title' }, it.title),
                      h('p', { class: 'wiki-timeline-desc' }, String(it.sub || '').slice(0, 140)),
                      h(
                        'span',
                        { class: 'tag', style: { display: 'inline-flex', alignItems: 'center', gap: '4px' } },
                        it.rels > 0 ? iconSvg('link', 11) : null,
                        it.rels > 0 ? `${it.rels} ${tr('vínculos', 'links')}` : getTypeLabelForMode(it.type, pro)
                      )
                    )
                  )
                )
              : h(
                  'div',
                  { class: 'visual-section-card', style: { padding: '24px', textAlign: 'center', color: 'var(--text-muted)' } },
                  tr('Asigna un "Año" o una "Era" en cualquier ficha Wiki para construir la cronología ordenada.', 'Add a "Year" or "Era" field on any Wiki entry to populate the chronological timeline.')
                )
          )
        )
      )
    );
    return;
  }

  // =========================================================================
  // VISTA 5: [ 📊 Anuario / Tabla Comparativa (Ledger) ] (Paradox Ledger)
  // =========================================================================
  if (viewMode === 'ledger') {
    const sorted = [...allEntities].sort((a, b) => {
      let va;
      let vb;
      if (_ledgerSortCol === 'code') {
        va = a.code;
        vb = b.code;
      } else if (_ledgerSortCol === 'name') {
        va = a.name;
        vb = b.name;
      } else if (_ledgerSortCol === 'type') {
        va = getTypeLabelForMode(a.type, pro);
        vb = getTypeLabelForMode(b.type, pro);
      } else if (_ledgerSortCol === 'faction') {
        va = (a.faction_id && byId.get(a.faction_id)?.name) || '—';
        vb = (b.faction_id && byId.get(b.faction_id)?.name) || '—';
      } else if (_ledgerSortCol === 'era') {
        va = a.era || '';
        vb = b.era || '';
      } else if (_ledgerSortCol === 'rarity') {
        va = extractEntityRarity(a);
        vb = extractEntityRarity(b);
      } else if (_ledgerSortCol === 'relations') {
        va = (a.relations || []).length;
        vb = (b.relations || []).length;
      } else {
        va = computeEntityAvgStat(a);
        vb = computeEntityAvgStat(b);
      }
      if (typeof va === 'number' && typeof vb === 'number') {
        return _ledgerSortAsc ? va - vb : vb - va;
      }
      return _ledgerSortAsc
        ? String(va).localeCompare(String(vb))
        : String(vb).localeCompare(String(va));
    });

    const columns = [
      { id: 'code', label: tr('Código', 'Code') },
      { id: 'name', label: tr('Ficha', 'Entry') },
      { id: 'type', label: tr('Categoría', 'Category') },
      { id: 'rarity', label: pro ? tr('Prioridad / Estado', 'Priority / Status') : tr('Rareza / Rango', 'Rarity / Rank') },
      { id: 'faction', label: pro ? tr('Organización', 'Organization') : tr('Facción', 'Faction') },
      { id: 'era', label: tr('Etapa', 'Era') },
      { id: 'avgStat', label: pro ? tr('Índice', 'Index') : tr('Media Stats', 'Avg Stats') },
      { id: 'relations', label: tr('Vínculos', 'Links') },
    ];

    const ledgerTable = h(
      'div',
      { class: 'ledger-table-wrap' },
      h(
        'table',
        { class: 'ledger-table' },
        h(
          'thead',
          null,
          h(
            'tr',
            null,
            ...columns.map((col) =>
              h(
                'th',
                null,
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'ledger-th-btn',
                    onClick: () => {
                      if (_ledgerSortCol === col.id) {
                        _ledgerSortAsc = !_ledgerSortAsc;
                      } else {
                        _ledgerSortCol = col.id;
                        _ledgerSortAsc = false;
                      }
                      renderCodexModule(container, tabParams);
                    },
                  },
                  col.label,
                  _ledgerSortCol === col.id ? (_ledgerSortAsc ? ' ▲' : ' ▼') : ''
                )
              )
            )
          )
        ),
        h(
          'tbody',
          null,
          ...sorted.map((ent) => {
            const fac = ent.faction_id ? byId.get(ent.faction_id) : null;
            const avg = computeEntityAvgStat(ent);
            const badge = getEntityEditorialBadge(ent, pro);
            return h(
              'tr',
              {
                style: { cursor: 'pointer' },
                onClick: () => {
                  store.selectedCodexEntityId = ent.id;
                  tabParams.entityId = ent.id;
                  tabParams.viewMode = 'entity';
                  renderCodexModule(container, tabParams);
                },
              },
              h('td', null, h('span', { class: 'code-pill' }, ent.code)),
              h(
                'td',
                null,
                h('div', { style: { fontWeight: '600', color: 'var(--text-primary)' } }, ent.name),
                ent.subtitle ? h('div', { style: { fontSize: '11px', color: 'var(--text-muted)' } }, ent.subtitle) : null
              ),
              h('td', null, h('span', { class: TYPE_TAG_CLASS[ent.type] || 'tag' }, getTypeLabelForMode(ent.type, pro))),
              h('td', null, h('span', { class: badge.className }, badge.text)),
              h('td', { style: { color: 'var(--text-secondary)' } }, fac ? fac.name : tr('Independiente', 'Independent')),
              h('td', { style: { color: 'var(--text-secondary)' } }, ent.era || '—'),
              h(
                'td',
                null,
                h('span', { class: 'mono', style: { fontWeight: '600', color: 'var(--accent-cyan)' } }, `${avg} pts`)
              ),
              h('td', { class: 'mono', style: { color: 'var(--text-secondary)' } }, `${(ent.relations || []).length}`)
            );
          })
        )
      )
    );

    const ledgerCountWord = tr(sorted.length === 1 ? 'ficha' : 'fichas', sorted.length === 1 ? 'entry' : 'entries');
    container.appendChild(
      h(
        'div',
        { class: 'editorial-scroll' },
        h(
          'div',
          { class: 'editorial-container wide' },
          buildCodexTopSwitcher(container, tabParams, 'ledger', allEntities),
          h(
            'header',
            { class: 'today-header', style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' } },
            h(
              'h1',
              { class: 'today-greeting', style: { margin: '0', display: 'inline-flex', alignItems: 'center', gap: '8px' } },
              colorIcon('table', 18, 'var(--accent-amber, #FBBF24)'),
              `${tr('Tabla Comparativa', 'Comparison Table')} · ${codex.title}`
            ),
            h('span', { class: 'tag' }, `${sorted.length} ${ledgerCountWord}`)
          ),
          ledgerTable
        )
      )
    );
    return;
  }

  // =========================================================================
  // VISTA 1 (Por Defecto): [ ▦ Galería de Tarjetas ] (Categorías y Campos Dinámicos por Wiki)
  // =========================================================================
  const wikiCats = getCodexCategories(codex);
  const dynamicCatFilters = [
    { id: 'all', label: tr('Todas', 'All'), icon: 'grid', color: 'var(--accent-cyan, #38BDF8)' },
    ...wikiCats.map((c) => {
      const spec = getCategoryIconSpec(c, 'lore');
      return { id: c, label: c, icon: spec.icon, color: spec.color };
    }),
  ];
  const primaryCustomField = getCodexCustomFields(codex)[0]?.label || null;
  const fieldFilterKey =
    primaryCustomField ||
    (allEntities[0]?.attributes && allEntities[0].attributes[0]?.key) ||
    tr('Estado', 'Status');
  const fieldValuesSet = new Set();
  for (const ent of allEntities) {
    for (const a of ent.attributes || []) {
      if (a.key.toLowerCase() === fieldFilterKey.toLowerCase() && String(a.value || '').trim()) {
        fieldValuesSet.add(String(a.value).trim());
      }
    }
  }
  const fieldValues = [...fieldValuesSet].slice(0, 12);

  const qLower = _searchQuery.trim().toLowerCase();
  const filteredEntities = allEntities.filter((e) => {
    const dispCat = getEntityDisplayCategory(e);
    if (_typeFilter !== 'all' && dispCat !== _typeFilter && e.type !== _typeFilter) return false;
    if (_factionFilter && e.faction_id !== _factionFilter && e.id !== _factionFilter) return false;
    if (_eraFilter && e.era !== _eraFilter) return false;
    if (_rarityFilter) {
      const hasAttr = (e.attributes || []).some(
        (a) => a.key.toLowerCase() === fieldFilterKey.toLowerCase() && String(a.value || '').trim() === _rarityFilter
      );
      if (!hasAttr) return false;
    }
    if (qLower) {
      const hay = `${e.name} ${e.subtitle} ${dispCat} ${e.tabs.summary}`.toLowerCase();
      if (!hay.includes(qLower)) return false;
    }
    return true;
  });

  if (!store.selectedCodexEntityId || !byId.has(store.selectedCodexEntityId)) {
    store.selectedCodexEntityId = filteredEntities[0]?.id || allEntities[0]?.id || null;
  }

  let _codexSearchTimer = 0;
  const searchInput = h('input', {
    type: 'search',
    class: 'input codex-search-input',
    style: { width: '190px', height: '30px' },
    placeholder: tr('Buscar ficha...', 'Search entries...'),
    value: _searchQuery,
    onInput: () => {
      _searchQuery = searchInput.value;
      const caret = searchInput.selectionStart;
      if (_codexSearchTimer) window.clearTimeout(_codexSearchTimer);
      _codexSearchTimer = window.setTimeout(() => {
        _codexSearchTimer = 0;
        renderCodexModule(container, tabParams);
        const nextSearch = container.querySelector('.codex-search-input');
        if (nextSearch) {
          nextSearch.focus();
          if (typeof caret === 'number') {
            nextSearch.setSelectionRange(caret, caret);
          }
        }
      }, 170);
    },
  });

  const secondarySelects = [
    factions.length > 0
      ? h(
          'select',
          {
            class: 'select btn-sm codex-filter-select',
            'aria-label': tr('Filtrar por grupo', 'Filter by group'),
            onChange: (e) => {
              _factionFilter = e.currentTarget.value;
              renderCodexModule(container, tabParams);
            },
          },
          h('option', { value: '', selected: _factionFilter === '' }, tr('Todos los grupos', 'All groups')),
          ...factions.map((f) => h('option', { value: f.id, selected: _factionFilter === f.id }, f.name))
        )
      : null,
    fieldValues.length > 0
      ? h(
          'select',
          {
            class: 'select btn-sm codex-filter-select',
            'aria-label': tr(`Filtrar por ${fieldFilterKey}`, `Filter by ${fieldFilterKey}`),
            onChange: (e) => {
              _rarityFilter = e.currentTarget.value;
              renderCodexModule(container, tabParams);
            },
          },
          h('option', { value: '', selected: _rarityFilter === '' }, `${fieldFilterKey}: ${tr('Todos', 'All')}`),
          ...fieldValues.map((val) => h('option', { value: val, selected: _rarityFilter === val }, val))
        )
      : null,
    (codex.eras || []).length > 0
      ? h(
          'select',
          {
            class: 'select btn-sm codex-filter-select',
            'aria-label': tr('Filtrar por etapa', 'Filter by era'),
            onChange: (e) => {
              _eraFilter = e.currentTarget.value;
              renderCodexModule(container, tabParams);
            },
          },
          h('option', { value: '', selected: _eraFilter === '' }, tr('Todas las etapas', 'All eras')),
          ...(codex.eras || []).map((era) => h('option', { value: era, selected: _eraFilter === era }, era))
        )
      : null,
  ].filter(Boolean);

  const activeSecondaryCount = [_factionFilter, _rarityFilter, _eraFilter].filter(Boolean).length;
  const hasAnyFilter = Boolean(_typeFilter !== 'all' || activeSecondaryCount > 0 || _searchQuery.trim());
  const showAdvFilters = secondarySelects.length > 0 && _filtersDrawerOpen;

  const filterRow = h(
    'div',
    { class: 'codex-filter-wrap', style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
    h(
      'div',
      { class: 'codex-filter-bar', style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' } },
      h(
        'div',
        { class: 'codex-pill-filters', role: 'group', 'aria-label': tr('Filtrar por categoría', 'Filter by category') },
        ...dynamicCatFilters.map((tf) =>
          h(
            'button',
            {
              type: 'button',
              class: _typeFilter === tf.id ? 'codex-filter-pill active' : 'codex-filter-pill',
              style: { display: 'inline-flex', alignItems: 'center', gap: '5px' },
              onClick: () => {
                _typeFilter = tf.id;
                renderCodexModule(container, tabParams);
              },
            },
            colorIcon(tf.icon, 11, tf.color),
            tf.label
          )
        )
      ),
      h(
        'div',
        { class: 'codex-filter-controls', style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
        searchInput,
        secondarySelects.length > 0
          ? h(
              'button',
              {
                type: 'button',
                class: `btn btn-sm btn-ghost codex-filters-toggle${showAdvFilters || activeSecondaryCount > 0 ? ' active' : ''}`,
                'aria-expanded': showAdvFilters ? 'true' : 'false',
                onClick: () => {
                  _filtersDrawerOpen = !_filtersDrawerOpen;
                  renderCodexModule(container, tabParams);
                },
              },
              colorIcon('sliders', 12, 'var(--accent-indigo, #818CF8)'),
              activeSecondaryCount > 0 ? `${tr('Filtros', 'Filters')} (${activeSecondaryCount})` : tr('Filtros', 'Filters')
            )
          : null,
        hasAnyFilter
          ? h(
              'button',
              {
                type: 'button',
                class: 'btn btn-sm btn-ghost',
                onClick: () => {
                  _typeFilter = 'all';
                  _factionFilter = '';
                  _eraFilter = '';
                  _rarityFilter = '';
                  _searchQuery = '';
                  _filtersDrawerOpen = false;
                  renderCodexModule(container, tabParams);
                },
              },
              tr('Limpiar', 'Clear')
            )
          : null
      )
    ),
    showAdvFilters
      ? h(
          'div',
          {
            class: 'codex-adv-filters',
            style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' },
          },
          ...secondarySelects
        )
      : null
  );

  const prtsCards = filteredEntities.map((ent) => {
    const catLabel = getEntityDisplayCategory(ent);
    const fac = ent.faction_id ? byId.get(ent.faction_id) : null;
    const explicitRole = (ent.attributes || [])
      .find((a) => {
        const k = String(a.key || '').toLowerCase();
        return (
          k.includes('clase') ||
          k.includes('rol') ||
          k.includes('disciplina') ||
          k.includes('especialidad') ||
          k.includes('role') ||
          k.includes('specialty')
        );
      })
      ?.value?.trim();
    const groupName = fac && fac.id !== ent.id ? fac.name : '';
    const rawSub = explicitRole || groupName || ent.subtitle || '';
    const cardSub =
      rawSub && rawSub.toLowerCase() !== catLabel.toLowerCase() ? rawSub : '';

    const typeIconName = getEntityTypeIcon(ent.type);
    const typeColor = getEntityTypeColor(ent.type);
    const avatarEl = h('div', {
      class: `wiki-card-avatar type-${ent.type || 'lore'}`,
      style: {
        width: '50px',
        height: '50px',
        borderRadius: '10px',
        padding: ent.portrait ? '3px' : '0',
        boxSizing: 'border-box',
        overflow: 'hidden',
        flexShrink: '0',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      },
    });
    const avatarImg = ent.portrait
      ? createPortraitImg(ent.portrait, 'wiki-card-avatar-img', ent.name, {
          contain: true,
          compactFallback: true,
          maxHeight: '44px',
          onError: () => {
            avatarEl.replaceChildren(colorIcon(typeIconName, 20, typeColor));
          },
        })
      : null;
    avatarEl.appendChild(avatarImg || area3dIconSvg(typeIconName, 36));
    const relCount = Array.isArray(ent.relations) ? ent.relations.length : 0;
    const summaryExcerpt = String(ent.summary || '').trim().slice(0, 88);
    const isInspectorFocus = (store.selectedCodexEntityId || filteredEntities[0]?.id) === ent.id;

    return h(
      'div',
      {
        class: `wiki-dossier-card ${isInspectorFocus ? 'is-split-selected' : ''}`,
        tabindex: '0',
        onClick: () => {
          store.selectedCodexEntityId = ent.id;
          tabParams.entityId = ent.id;
          renderCodexModule(container, { ...tabParams, viewMode: 'index' });
        },
        onDblClick: () => {
          store.selectedCodexEntityId = ent.id;
          store.rightSidebarTab = 'inspector';
          tabParams.entityId = ent.id;
          tabParams.viewMode = 'entity';
          renderCodexModule(container, tabParams);
        },
        onAuxClick: (e) => {
          if (e.button === 1) {
            e.preventDefault();
            bus.emit('codex.open_tab', { entityId: ent.id, background: true });
          }
        },
        onContextMenu: (e) => {
          e.preventDefault();
          openContextMenu(e.clientX, e.clientY, [
            {
              label: tr('Abrir ficha', 'Open entry'),
              icon: 'file',
              onSelect: () => {
                tabParams.entityId = ent.id;
                tabParams.viewMode = 'entity';
                renderCodexModule(container, tabParams);
              },
            },
            { separator: true },
            { label: tr('Editar ficha', 'Edit entry'), icon: 'edit', onSelect: () => openEntityEditorModal(ent) },
            {
              label: tr('Duplicar ficha', 'Duplicate entry'),
              onSelect: async () => {
                try {
                  const res = await dispatchAction('codex.entity.duplicate', {
                    codex_slug: codex.slug,
                    id: ent.id,
                  });
                  bus.emit('codex.open_tab', { entityId: res.entity.id, background: false });
                } catch (err) {
                  showToast(err.message, 'error');
                }
              },
            },
            {
              label: tr('Exportar ficha (.codex.json)', 'Export entry (.codex.json)'),
              icon: 'download',
              onSelect: () => exportActiveCodex(ent.id),
            },
            { separator: true },
            {
              label: tr('Eliminar ficha', 'Delete entry'),
              danger: true,
              onSelect: () => deleteEntityWithConfirm(ent),
            },
          ]);
        },
      },
      h(
        'div',
        { class: 'wiki-card-top' },
        avatarEl,
        h(
          'div',
          { class: 'wiki-card-meta' },
          h(
            'div',
            { class: 'wiki-card-head', style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', minWidth: '0' } },
            h('strong', { class: 'wiki-card-title', style: { flex: '1', minWidth: '0' } }, ent.name),
            h('span', { class: `${TYPE_TAG_CLASS[ent.type] || 'tag'} wiki-card-cat`, style: { flexShrink: '0' } }, catLabel)
          ),
          cardSub ? h('span', { class: 'wiki-card-sub' }, cardSub) : null,
          summaryExcerpt ? h('span', { class: 'wiki-card-excerpt' }, `${summaryExcerpt}${ent.summary?.length > 88 ? '…' : ''}`) : null,
          h('span', { class: 'wiki-card-links-chip mono' }, iconSvg('link', 11), ` ${relCount} ${tr('vínculos', 'links')}`)
        )
      )
    );
  });

  const activeInspectorEnt = byId.get(store.selectedCodexEntityId) || filteredEntities[0] || allEntities[0] || null;
  const splitInspectorPanel = h(
    'aside',
    { class: 'wiki-split-inspector', 'data-wiki-split-inspector': '1' },
    activeInspectorEnt
      ? h(
          'div',
          { class: 'wiki-split-inspector-card' },
          h(
            'div',
            { class: 'wiki-split-inspector-head' },
            area3dIconSvg(getEntityTypeIcon(activeInspectorEnt.type), 34),
            h(
              'div',
              { style: { minWidth: '0', flex: '1' } },
              h('div', { class: 'mono', style: { fontSize: '10.5px', color: 'var(--text-muted)' } }, `${activeInspectorEnt.code || 'DOC'} · ${getEntityDisplayCategory(activeInspectorEnt)}`),
              h('h3', { style: { margin: '2px 0 0', fontSize: '16px', color: 'var(--text-primary)' } }, activeInspectorEnt.name)
            )
          ),
          activeInspectorEnt.summary
            ? h('p', { class: 'wiki-split-summary' }, activeInspectorEnt.summary)
            : h('p', { class: 'wiki-split-summary', style: { color: 'var(--text-muted)' } }, tr('Sin resumen registrado aún.', 'No summary recorded yet.')),
          Array.isArray(activeInspectorEnt.attributes) && activeInspectorEnt.attributes.length > 0
            ? h(
                'div',
                { class: 'wiki-split-attrs' },
                ...activeInspectorEnt.attributes.slice(0, 6).map((a) =>
                  h('div', { class: 'wiki-split-attr-row' }, h('span', null, a.key), h('strong', null, a.value))
                )
              )
            : null,
          h(
            'div',
            { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: 'auto', paddingTop: '10px' } },
            h(
              'button',
              {
                type: 'button',
                class: 'btn btn-sm btn-primary',
                style: { flex: '1' },
                onClick: () => {
                  tabParams.entityId = activeInspectorEnt.id;
                  tabParams.viewMode = 'entity';
                  renderCodexModule(container, tabParams);
                },
              },
              tr('Abrir Expediente Dual', 'Open Full Dossier')
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'btn btn-sm btn-ghost',
                onClick: () => openEntityEditorModal(activeInspectorEnt),
              },
              tr('Editar', 'Edit')
            )
          )
        )
      : h('div', { class: 'wiki-split-inspector-card', style: { color: 'var(--text-muted)' } }, tr('Selecciona una ficha para inspeccionarla.', 'Select an entry to inspect it.'))
  );

  container.appendChild(
    h(
      'div',
      { class: 'editorial-scroll' },
      h(
        'div',
        { class: 'editorial-container' },
        buildCodexTopSwitcher(container, tabParams, 'gallery', allEntities),
        filterRow,
        prtsCards.length > 0
          ? h('div', { class: 'wiki-split-layout' }, h('div', { class: 'prts-gallery-grid' }, prtsCards), splitInspectorPanel)
          : h(
              'div',
              { class: 'visual-section-card', style: { padding: '28px', textAlign: 'center', color: 'var(--text-muted)' } },
              tr('No se encontraron fichas con los filtros seleccionados.', 'No entries matched the selected filters.')
            )
      )
    )
  );
  });
}
