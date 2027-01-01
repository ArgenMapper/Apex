/**
 * APEX vNext — Constructor de CV en Desarrollo Personal (6ª pestaña)
 * - Plantilla por defecto: Editorial Moderno (referencia asimétrica 64% / 36%, cabecera con barra
 *   vertical izquierda y bloque de contacto con líneas finas), más ATS Harvard y Ejecutivo Clásico.
 * - Banco maestro reutilizable (`master_profile`) + múltiples versiones de CV (`versions`).
 * - Reordenamiento libre (`↑ / ↓` + arrastrar y soltar) y orden por fecha en experiencias/estudios/proyectos/cursos.
 * - Filtro estricto contra tarjetas vacías (nunca imprime "Puesto" ni "Actualidad" fantasma).
 * - Exportación 100% offline a PDF vectorial A4 (`printToPdf`), DOCX editable y Copiar texto plano.
 */

import { clear, h, svg } from '../../dom.js';
import { callCopyToClipboard, callOpenVaultDocFile } from '../../bridge-client.js';
import { dispatchAction, getAppLanguage, store } from '../../state.js';
import { closeModal, confirmModal, openModal } from '../../components/modal.js';
import { showToast } from '../../components/toast.js';
import { lucideIcon } from '../../components/capsule-list.js';
import { lottieIcon } from '../../components/lottie-icon.js';
import { getVaultDocsLinkedToCvItem, openVaultDocModal } from '../finances/vault-docs.js';

const tr = (es, en) => (getAppLanguage() === 'en' ? en : es);

const DEFAULT_SECTION_ORDER = ['summary', 'experience', 'education', 'projects', 'certifications', 'skills', 'languages'];
const DEFAULT_COLUMN_MAP = {
  summary: 'left',
  experience: 'left',
  projects: 'left',
  certifications: 'left',
  education: 'right',
  skills: 'right',
  languages: 'right',
};

const SECTION_LABELS = {
  summary: { es: 'Resumen Profesional', en: 'Professional Summary' },
  experience: { es: 'Experiencia Laboral', en: 'Work Experience' },
  education: { es: 'Educación', en: 'Education' },
  projects: { es: 'Proyectos', en: 'Projects' },
  certifications: { es: 'Cursos y Certificaciones', en: 'Certifications' },
  skills: { es: 'Habilidades', en: 'Skills' },
  languages: { es: 'Idiomas', en: 'Languages' },
};

const TEMPLATE_OPTIONS = [
  { id: 'modern_editorial', labelEs: 'Editorial Moderno', labelEn: 'Modern Editorial' },
  { id: 'ats_harvard', labelEs: 'ATS Harvard', labelEn: 'ATS Harvard' },
  { id: 'executive_two_col', labelEs: 'Ejecutivo Clásico', labelEn: 'Classic Executive' },
];

const ACCENT_PRESETS = [
  { hex: '#111827', labelEs: 'Negro Editorial', labelEn: 'Editorial Black' },
  { hex: '#1E3A5F', labelEs: 'Azul Marino', labelEn: 'Navy Blue' },
  { hex: '#1F4D45', labelEs: 'Verde Grafito', labelEn: 'Slate Green' },
  { hex: '#7F1D1D', labelEs: 'Bordo', labelEn: 'Burgundy' },
];

const DATE_LAYOUT_OPTIONS = [
  { id: 'inline', labelEs: 'Inline (Empresa | Fecha · Lugar)', labelEn: 'Inline (Company | Date · Location)' },
  { id: 'right', labelEs: 'Fecha alineada a la derecha', labelEn: 'Right-aligned date' },
  { id: 'stacked', labelEs: 'Empresa y fecha en dos líneas', labelEn: 'Stacked company & date' },
];

let _activeEditorTab = 'profile';
let _previewZoom = 'fit'; // '75' | '100' | 'fit'
let _saveDebounceTimer = null;
const _collapsedCardIds = new Set();

function newLocalId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function makeDefaultVersion(id = 'cv-main', name = 'CV Principal') {
  return {
    id,
    name,
    template: 'modern_editorial',
    accent_color: '#111827',
    show_photo: false,
    photo_grayscale: true,
    show_location: true,
    date_layout: 'inline',
    column_map: { ...DEFAULT_COLUMN_MAP },
    section_order: [...DEFAULT_SECTION_ORDER],
    selected_ids: {
      education: [],
      experience: [],
      projects: [],
      certifications: [],
      skills: [],
      languages: [],
    },
    custom_headline: '',
    custom_summary: '',
    updated_at: new Date().toISOString(),
  };
}

function ensureClientCvStudio() {
  const cs = store.commandState || {};
  if (!cs.cv_studio || typeof cs.cv_studio !== 'object') {
    cs.cv_studio = {
      active_version_id: 'cv-main',
      master_profile: {
        full_name: String(cs.operator?.name || ''),
        headline: '',
        email: '',
        phone: '',
        location: '',
        links: [],
        photo_b64: '',
        summary: '',
        education: [],
        experience: [],
        projects: [],
        certifications: [],
        skills: [],
        languages: [],
      },
      versions: [makeDefaultVersion()],
    };
  }
  const cvs = cs.cv_studio;
  if (!Array.isArray(cvs.versions) || cvs.versions.length === 0) {
    cvs.versions = [makeDefaultVersion()];
  }
  cvs.versions.forEach((v) => {
    if (!v || typeof v !== 'object') return;
    if (v.photo_grayscale === undefined) v.photo_grayscale = true;
    if (!['inline', 'right', 'stacked'].includes(v.date_layout)) v.date_layout = 'inline';
    if (!v.column_map || typeof v.column_map !== 'object') {
      v.column_map = { ...DEFAULT_COLUMN_MAP };
    } else {
      for (const [k, defCol] of Object.entries(DEFAULT_COLUMN_MAP)) {
        if (v.column_map[k] !== 'left' && v.column_map[k] !== 'right') {
          v.column_map[k] = defCol;
        }
      }
    }
    if (!Array.isArray(v.section_order) || !v.section_order.length) {
      v.section_order = [...DEFAULT_SECTION_ORDER];
    }
  });
  if (!cvs.active_version_id || !cvs.versions.some((v) => v.id === cvs.active_version_id)) {
    cvs.active_version_id = cvs.versions[0].id;
  }
  return cvs;
}

function getActiveVersion(cvs) {
  return cvs.versions.find((v) => v.id === cvs.active_version_id) || cvs.versions[0];
}

function schedulePersistCvStudio(cvs) {
  const ver = getActiveVersion(cvs);
  if (ver) ver.updated_at = new Date().toISOString();
  if (_saveDebounceTimer) window.clearTimeout(_saveDebounceTimer);
  _saveDebounceTimer = window.setTimeout(() => {
    _saveDebounceTimer = null;
    void dispatchAction('cv.save', { cv_studio: cvs }, { recordUndo: false, silent: true }).catch(() => {});
  }, 260);
}

async function persistCvStudioNow(cvs) {
  if (_saveDebounceTimer) {
    window.clearTimeout(_saveDebounceTimer);
    _saveDebounceTimer = null;
  }
  const ver = getActiveVersion(cvs);
  if (ver) ver.updated_at = new Date().toISOString();
  await dispatchAction('cv.save', { cv_studio: cvs }, { recordUndo: false, silent: true });
}

export function isCvItemRenderable(secKey, item) {
  if (!item || typeof item !== 'object') return false;
  if (secKey === 'experience') return Boolean(String(item.role || '').trim() || String(item.company || '').trim());
  if (secKey === 'education') return Boolean(String(item.degree || '').trim() || String(item.institution || '').trim());
  if (secKey === 'projects' || secKey === 'certifications') return Boolean(String(item.name || '').trim());
  if (secKey === 'skills') return Boolean(String(item.items || '').trim());
  if (secKey === 'languages') return Boolean(String(item.name || '').trim());
  return true;
}

function formatItemDates(it) {
  const start = String(it?.start_date || '').trim();
  const end = it?.is_current ? tr('Actualidad', 'Present') : String(it?.end_date || '').trim();
  return [start, end].filter(Boolean).join(' – ');
}

function parseSortableDateScore(raw) {
  const txt = String(raw || '').trim().toLowerCase();
  if (!txt) return 0;
  if (/(actual|present|curso|hoy|now|current)/.test(txt)) return 999999;
  const m = txt.match(/(\d{4})(?:[^\d]+(\d{1,2}))?/);
  if (!m) return 0;
  const yr = Number(m[1] || 0);
  const mo = Math.min(12, Math.max(0, Number(m[2] || 0)));
  return yr * 100 + mo;
}

function sortBankListByDateDesc(list) {
  list.sort((a, b) => {
    const scoreA = a?.is_current ? 999999 : Math.max(parseSortableDateScore(a?.end_date || a?.date), parseSortableDateScore(a?.start_date));
    const scoreB = b?.is_current ? 999999 : Math.max(parseSortableDateScore(b?.end_date || b?.date), parseSortableDateScore(b?.start_date));
    return scoreB - scoreA;
  });
}

function resolveVersionData(cvs, { applyPrivacyMask = false } = {}) {
  const mp = cvs.master_profile || {};
  const ver = getActiveVersion(cvs);
  const sel = ver.selected_ids || {};
  const pick = (key) => {
    const arr = Array.isArray(mp[key]) ? mp[key] : [];
    const allowed = Array.isArray(sel[key]) ? new Set(sel[key]) : null;
    const filtered = allowed ? arr.filter((it) => allowed.has(it.id)) : arr;
    return filtered.filter((it) => isCvItemRenderable(key, it));
  };
  const mask = (v) => (applyPrivacyMask && v ? '••••' : String(v || ''));
  return {
    version: ver,
    template: ver.template || 'modern_editorial',
    accent_color: ver.accent_color || '#111827',
    show_photo: Boolean(ver.show_photo),
    photo_grayscale: ver.photo_grayscale !== false,
    show_location: ver.show_location !== false,
    date_layout: ver.date_layout || 'inline',
    column_map: ver.column_map && typeof ver.column_map === 'object' ? { ...DEFAULT_COLUMN_MAP, ...ver.column_map } : { ...DEFAULT_COLUMN_MAP },
    section_order: Array.isArray(ver.section_order) && ver.section_order.length ? ver.section_order : [...DEFAULT_SECTION_ORDER],
    full_name: String(mp.full_name || ''),
    headline: String(ver.custom_headline || mp.headline || ''),
    email: mask(mp.email),
    phone: mask(mp.phone),
    location: ver.show_location !== false ? mask(mp.location) : '',
    raw_email: String(mp.email || ''),
    raw_phone: String(mp.phone || ''),
    raw_location: String(mp.location || ''),
    links: Array.isArray(mp.links) ? mp.links.filter((l) => l && (l.label || l.url)) : [],
    photo_b64: ver.show_photo && /^data:image\/(png|jpeg|jpg|webp);base64,/i.test(String(mp.photo_b64 || '')) ? mp.photo_b64 : '',
    summary: String(ver.custom_summary || mp.summary || ''),
    education: pick('education'),
    experience: pick('experience'),
    projects: pick('projects'),
    certifications: pick('certifications'),
    skills: pick('skills'),
    languages: pick('languages'),
  };
}

function buildPlainTextCv(data) {
  const lines = [];
  if (data.full_name) lines.push(data.full_name.toUpperCase());
  if (data.headline) lines.push(data.headline);
  const contact = [data.raw_email, data.raw_phone, data.show_location ? data.raw_location : '', ...data.links.map((l) => l.url || l.label)].filter(Boolean);
  if (contact.length) lines.push(contact.join(' | '));
  lines.push('');

  for (const sec of data.section_order) {
    if (sec === 'summary' && data.summary.trim()) {
      lines.push('RESUMEN PROFESIONAL', data.summary.trim(), '');
    } else if (sec === 'experience' && data.experience.length) {
      lines.push('EXPERIENCIA LABORAL');
      data.experience.forEach((it) => {
        const dt = formatItemDates(it);
        lines.push(`${it.role || it.company || ''}${it.role && it.company ? ` — ${it.company}` : ''}${dt ? ` (${dt})` : ''}`);
        String(it.bullets || '').split('\n').filter((l) => l.trim()).forEach((b) => lines.push(`• ${b.trim().replace(/^[•\-*]\s*/, '')}`));
      });
      lines.push('');
    } else if (sec === 'education' && data.education.length) {
      lines.push('EDUCACIÓN');
      data.education.forEach((it) => {
        const dt = formatItemDates(it);
        lines.push(`${it.degree || it.institution || ''}${it.degree && it.institution ? ` — ${it.institution}` : ''}${dt ? ` (${dt})` : ''}`);
        if (it.details) lines.push(`  ${it.details}`);
      });
      lines.push('');
    } else if (sec === 'projects' && data.projects.length) {
      lines.push('PROYECTOS');
      data.projects.forEach((it) => {
        const dt = it.is_current && !String(it.date || '').trim() ? 'Actualidad' : String(it.date || '').trim();
        lines.push(`${it.name || ''}${dt ? ` (${dt})` : ''}${it.url ? ` — ${it.url}` : ''}`);
        if (it.description) lines.push(`  ${it.description}`);
      });
      lines.push('');
    } else if (sec === 'certifications' && data.certifications.length) {
      lines.push('CURSOS Y CERTIFICACIONES');
      data.certifications.forEach((it) => lines.push(`• ${it.name || ''}${it.issuer ? ` — ${it.issuer}` : ''}${it.date ? ` (${it.date})` : ''}`));
      lines.push('');
    } else if (sec === 'skills' && data.skills.length) {
      lines.push('HABILIDADES');
      data.skills.forEach((it) => lines.push(`• ${it.category || 'General'}: ${it.items || ''}`));
      lines.push('');
    } else if (sec === 'languages' && data.languages.length) {
      lines.push('IDIOMAS');
      lines.push(data.languages.map((l) => (l.level ? `${l.name} (${l.level})` : l.name)).join(' · '), '');
    }
  }
  return lines.join('\n').trim();
}

function evaluateAtsChecklist(data, sheetHeightPx = 900) {
  const checks = [];
  const exceedsOnePage = sheetHeightPx > 1135;
  checks.push({
    ok: !exceedsOnePage,
    title: tr('Extensión del CV', 'Resume length'),
    detail: exceedsOnePage
      ? tr('Supera 1 hoja A4: considerá sintetizar logros o desmarcar ítems menos relevantes para esta versión.', 'Exceeds 1 A4 page: consider trimming less relevant items for this version.')
      : tr('Extensión ideal de 1 hoja A4 (óptimo para filtros ATS y reclutadores).', 'Ideal 1 A4 page length (optimal for ATS and recruiters).'),
  });

  const hasContact = Boolean(data.full_name.trim() && data.raw_email.trim() && data.raw_phone.trim());
  checks.push({
    ok: hasContact,
    title: tr('Datos de contacto completos', 'Complete contact details'),
    detail: hasContact
      ? tr('Nombre, email y teléfono cargados.', 'Name, email, and phone are present.')
      : tr('Completá Nombre completo, Email y Teléfono en "Datos y Resumen".', 'Fill Full name, Email, and Phone in "Profile & Summary".'),
  });

  const sumLen = data.summary.trim().length;
  const sumOk = sumLen >= 40 && sumLen <= 460;
  checks.push({
    ok: sumOk,
    title: tr('Resumen profesional breve', 'Concise professional summary'),
    detail:
      sumLen === 0
        ? tr('Agregá un resumen breve (2–3 líneas) orientado al puesto.', 'Add a concise 2–3 line summary tailored to the role.')
        : sumLen > 460
          ? tr(`Tu resumen tiene ${sumLen} caracteres (ideal: menos de 450).`, `Summary is ${sumLen} chars (recommended < 450).`)
          : tr(`Resumen claro y conciso (${sumLen} caracteres).`, `Clear and concise summary (${sumLen} chars).`),
  });

  const datedItems = [...data.experience, ...data.education];
  const missingDates = datedItems.filter((it) => !String(it.start_date || '').trim()).length;
  checks.push({
    ok: datedItems.length > 0 && missingDates === 0,
    title: tr('Fechas consistentes', 'Consistent dates'),
    detail:
      datedItems.length === 0
        ? tr('Cargá al menos 1 experiencia o estudio con fecha.', 'Add at least 1 experience or education item with dates.')
        : missingDates > 0
          ? tr(`${missingDates} ítem(s) de Experiencia/Educación sin fecha de inicio.`, `${missingDates} Experience/Education item(s) missing start date.`)
          : tr('Todas las experiencias y estudios tienen fechas cargadas.', 'All experience & education entries include dates.'),
  });

  const allBlocks = [
    ...data.experience.map((e) => String(e.bullets || '')),
    ...data.projects.map((p) => String(p.description || '')),
  ];
  const longBlock = allBlocks.some((txt) => txt.split('\n').some((ln) => ln.trim().length > 220));
  checks.push({
    ok: !longBlock,
    title: tr('Bloques de texto escaneables', 'Scannable text blocks'),
    detail: longBlock
      ? tr('Hay viñetas o párrafos de más de 220 caracteres; dividilos en 1–2 líneas por logro.', 'Some bullets exceed 220 chars; split into crisp 1–2 line achievements.')
      : tr('Viñetas cortas y fáciles de leer en 6 segundos.', 'Short bullets easy to scan in 6 seconds.'),
  });

  const joinedExp = allBlocks.join(' ');
  const hasMetricsOrVerbs =
    /(\d+%|\$\s?\d|\+\d+|\b(lider[ée]|diseñ[ée]|optimic[ée]|reduje|implement[ée]|desarroll[ée]|aument[ée]|automatic[ée]|gestion[ée]|cre[ée]|coordin[ée]|logr[ée]|led|built|reduced|improved|launched|designed|managed)\b)/i.test(
      joinedExp
    );
  checks.push({
    ok: hasMetricsOrVerbs,
    title: tr('Verbos de acción y métricas', 'Action verbs & metrics'),
    detail: hasMetricsOrVerbs
      ? tr('Se detectaron verbos de acción y/o métricas cuantificables.', 'Action verbs and/or quantifiable metrics detected.')
      : tr('Sugerencia: iniciá cada logro con un verbo de acción ("Coordiné...", "Optimicé...") e incluí números/porcentajes.', 'Tip: start bullets with action verbs ("Led...", "Reduced...") and include numbers/%.'),
  });

  return { checks, passed: checks.filter((c) => c.ok).length, total: checks.length };
}

function buildContactMiniSvg(kind) {
  if (kind === 'phone') {
    return svg('svg', { class: 'cv-ed-ico', viewBox: '0 0 16 16', 'aria-hidden': 'true' },
      svg('path', { fill: 'currentColor', d: 'M3.2 1.5h2.5l1.1 3-1.4 1.2a9.8 9.8 0 0 0 4.9 4.9l1.2-1.4 3 1.1v2.5a1.5 1.5 0 0 1-1.6 1.5C6.8 14 2 9.2 1.7 3.1A1.5 1.5 0 0 1 3.2 1.5Z' })
    );
  }
  if (kind === 'mail') {
    return svg('svg', { class: 'cv-ed-ico', viewBox: '0 0 16 16', 'aria-hidden': 'true' },
      svg('path', { fill: 'currentColor', d: 'M2 3.2h12a1 1 0 0 1 1 1v7.6a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1V4.2a1 1 0 0 1 1-1Zm6 5.3L13.5 5H2.5L8 8.5Z' })
    );
  }
  if (kind === 'loc') {
    return svg('svg', { class: 'cv-ed-ico', viewBox: '0 0 16 16', 'aria-hidden': 'true' },
      svg('path', { fill: 'currentColor', d: 'M8 1.5A4.5 4.5 0 0 1 12.5 6c0 3.3-4.5 8.5-4.5 8.5S3.5 9.3 3.5 6A4.5 4.5 0 0 1 8 1.5Zm0 2.7a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6Z' })
    );
  }
  return svg('svg', { class: 'cv-ed-ico', viewBox: '0 0 16 16', 'aria-hidden': 'true' },
    svg('circle', { cx: '8', cy: '8', r: '6.2', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.4' }),
    svg('path', { d: 'M2 8h12M8 2a9 9 0 0 1 0 12M8 2a9 9 0 0 0 0 12', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.1' })
  );
}

function buildEntryHeadNodes(titleStr, orgStr, datesStr, locStr, dateLayout) {
  const metaTail = [datesStr, locStr].filter(Boolean).join(' · ');
  if (dateLayout === 'right') {
    return [
      h('div', { class: 'cv-a4-item-head' }, h('strong', null, titleStr), datesStr ? h('span', { class: 'cv-a4-date' }, datesStr) : null),
      orgStr || locStr ? h('div', { class: 'cv-a4-sub' }, [orgStr, locStr].filter(Boolean).join(' · ')) : null,
    ].filter(Boolean);
  }
  if (dateLayout === 'stacked') {
    return [
      h('div', { class: 'cv-a4-item-head' }, h('strong', null, titleStr)),
      orgStr ? h('div', { class: 'cv-a4-org' }, orgStr) : null,
      metaTail ? h('div', { class: 'cv-a4-sub' }, metaTail) : null,
    ].filter(Boolean);
  }
  const inlineSub = [orgStr, metaTail].filter(Boolean).join(' | ');
  return [
    h('div', { class: 'cv-a4-item-head' }, h('strong', null, titleStr)),
    inlineSub ? h('div', { class: 'cv-a4-sub' }, inlineSub) : null,
  ].filter(Boolean);
}

function buildA4PreviewSectionNode(secId, data) {
  const isEd = data.template === 'modern_editorial';
  const dl = data.date_layout || 'inline';

  if (secId === 'summary') {
    if (!data.summary.trim()) return null;
    return h(
      'section',
      { class: 'cv-a4-sec cv-a4-sec-summary' },
      h('h3', null, isEd ? tr('RESUMEN', 'SUMMARY') : tr('Perfil Profesional', 'Professional Summary')),
      h('p', { class: 'cv-a4-p cv-a4-summary-txt' }, data.summary)
    );
  }
  if (secId === 'experience') {
    if (!data.experience.length) return null;
    return h(
      'section',
      { class: 'cv-a4-sec' },
      h('h3', null, isEd ? tr('EXPERIENCIA LABORAL', 'WORK EXPERIENCE') : tr('Experiencia', 'Experience')),
      ...data.experience.map((it) => {
        const titleStr = String(it.role || it.company || '').trim();
        const orgStr = it.role ? String(it.company || '').trim() : '';
        const bullets = String(it.bullets || '').split('\n').map((l) => l.trim().replace(/^[•\-*]\s*/, '')).filter(Boolean);
        return h(
          'div',
          { class: 'cv-a4-item', 'data-cv-rendered-item': it.id },
          ...buildEntryHeadNodes(titleStr, orgStr, formatItemDates(it), String(it.location || '').trim(), dl),
          bullets.length ? h('ul', { class: 'cv-a4-bullets' }, ...bullets.map((b) => h('li', null, b))) : null
        );
      })
    );
  }
  if (secId === 'education') {
    if (!data.education.length) return null;
    return h(
      'section',
      { class: 'cv-a4-sec' },
      h('h3', null, isEd ? tr('EDUCACIÓN', 'EDUCATION') : tr('Educación', 'Education')),
      ...data.education.map((it) => {
        const titleStr = String(it.degree || it.institution || '').trim();
        const orgStr = it.degree ? String(it.institution || '').trim() : '';
        return h(
          'div',
          { class: 'cv-a4-item', 'data-cv-rendered-item': it.id },
          ...buildEntryHeadNodes(titleStr, orgStr, formatItemDates(it), String(it.location || '').trim(), dl),
          it.details ? h('p', { class: 'cv-a4-p' }, it.details) : null
        );
      })
    );
  }
  if (secId === 'projects') {
    if (!data.projects.length) return null;
    return h(
      'section',
      { class: 'cv-a4-sec' },
      h('h3', null, isEd ? tr('PROYECTOS', 'PROJECTS') : tr('Proyectos', 'Projects')),
      ...data.projects.map((it) => {
        const lines = String(it.description || '').split('\n').map((l) => l.trim().replace(/^[•\-*]\s*/, '')).filter(Boolean);
        const dt = it.is_current && !String(it.date || '').trim() ? tr('Actualidad', 'Present') : String(it.date || '').trim();
        return h(
          'div',
          { class: 'cv-a4-item', 'data-cv-rendered-item': it.id },
          ...buildEntryHeadNodes(String(it.name || '').trim(), [it.role, it.url].filter(Boolean).join(' · '), dt, '', dl),
          lines.length ? h('ul', { class: 'cv-a4-bullets' }, ...lines.map((b) => h('li', null, b))) : null
        );
      })
    );
  }
  if (secId === 'certifications') {
    if (!data.certifications.length) return null;
    return h(
      'section',
      { class: 'cv-a4-sec' },
      h('h3', null, isEd ? tr('CURSOS Y CERTIFICACIONES', 'CERTIFICATIONS') : tr('Cursos y Certificaciones', 'Certifications')),
      ...data.certifications.map((it) =>
        h(
          'div',
          { class: 'cv-a4-item is-compact', 'data-cv-rendered-item': it.id },
          ...buildEntryHeadNodes(String(it.name || '').trim(), [it.issuer, it.credential].filter(Boolean).join(' · '), String(it.date || '').trim(), '', dl)
        )
      )
    );
  }
  if (secId === 'skills') {
    if (!data.skills.length) return null;
    return h(
      'section',
      { class: 'cv-a4-sec' },
      h('h3', null, isEd ? tr('HABILIDADES', 'SKILLS') : tr('Habilidades', 'Skills')),
      ...data.skills.map((it) => {
        const raw = String(it.items || '');
        if (isEd) {
          const tokens = raw
            .split(/[,;\n•]+/)
            .map((t) => t.replace(/^[\s•-]+|[\s•-]+$/g, ''))
            .filter(Boolean);
          if (!tokens.length) return null;
          return h(
            'div',
            { class: 'cv-a4-ed-skill-group' },
            h('div', { class: 'cv-a4-ed-skill-cat' }, it.category || 'General'),
            h(
              'ul',
              { class: 'cv-a4-bullets cv-a4-skill-bullets' },
              ...tokens.map((tok) => h('li', null, tok))
            )
          );
        }
        return h('div', { class: 'cv-a4-skill-row' }, h('strong', null, `${it.category || 'General'}: `), h('span', null, raw));
      }).filter(Boolean)
    );
  }
  if (secId === 'languages') {
    if (!data.languages.length) return null;
    if (isEd) {
      return h(
        'section',
        { class: 'cv-a4-sec' },
        h('h3', null, tr('IDIOMAS', 'LANGUAGES')),
        h(
          'ul',
          { class: 'cv-a4-bullets cv-a4-skill-bullets' },
          ...data.languages.map((l) =>
            h('li', null, h('strong', null, l.name || ''), l.level ? h('span', { class: 'cv-a4-lang-lvl' }, `: ${l.level}`) : null)
          )
        )
      );
    }
    return h(
      'section',
      { class: 'cv-a4-sec' },
      h('h3', null, tr('Idiomas', 'Languages')),
      h(
        'div',
        { class: 'cv-a4-lang-list' },
        ...data.languages.map((l) =>
          h('div', { class: 'cv-a4-skill-row' }, h('strong', null, l.name || ''), l.level ? h('span', { class: 'cv-a4-lang-lvl' }, ` · ${l.level}`) : null)
        )
      )
    );
  }
  return null;
}

function escCvHtml(raw, maxLen = 2000) {
  return String(raw || '')
    .trim()
    .slice(0, maxLen)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeCvAccent(raw) {
  const s = String(raw || '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(s) ? s : '#111827';
}

function safeCvPhoto(raw) {
  const s = String(raw || '').trim();
  return /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]{16,1200000}$/i.test(s) ? s : '';
}

function cvContactIconSvgStr(kind) {
  if (kind === 'phone') {
    return "<svg class='cv-ico' viewBox='0 0 16 16' aria-hidden='true'><path fill='currentColor' d='M3.2 1.5h2.5l1.1 3-1.4 1.2a9.8 9.8 0 0 0 4.9 4.9l1.2-1.4 3 1.1v2.5a1.5 1.5 0 0 1-1.6 1.5C6.8 14 2 9.2 1.7 3.1A1.5 1.5 0 0 1 3.2 1.5Z'/></svg>";
  }
  if (kind === 'mail') {
    return "<svg class='cv-ico' viewBox='0 0 16 16' aria-hidden='true'><path fill='currentColor' d='M2 3.2h12a1 1 0 0 1 1 1v7.6a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1V4.2a1 1 0 0 1 1-1Zm6 5.3L13.5 5H2.5L8 8.5Z'/></svg>";
  }
  if (kind === 'loc') {
    return "<svg class='cv-ico' viewBox='0 0 16 16' aria-hidden='true'><path fill='currentColor' d='M8 1.5A4.5 4.5 0 0 1 12.5 6c0 3.3-4.5 8.5-4.5 8.5S3.5 9.3 3.5 6A4.5 4.5 0 0 1 8 1.5Zm0 2.7a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6Z'/></svg>";
  }
  return "<svg class='cv-ico' viewBox='0 0 16 16' aria-hidden='true'><circle cx='8' cy='8' r='6.2' fill='none' stroke='currentColor' stroke-width='1.4'/><path d='M2 8h12M8 2a9 9 0 0 1 0 12M8 2a9 9 0 0 0 0 12' fill='none' stroke='currentColor' stroke-width='1.1'/></svg>";
}

function buildIsolatedEntryHeaderHtml(titleS, orgS, datesS, locS, dateLayout) {
  const dateAndLoc = [datesS, locS].filter(Boolean).join(' · ');
  if (dateLayout === 'stacked') {
    return (
      `<div class='cv-item-head'><strong>${titleS}</strong></div>` +
      (orgS ? `<div class='cv-item-org'>${orgS}</div>` : '') +
      (dateAndLoc ? `<div class='cv-item-sub'>${dateAndLoc}</div>` : '')
    );
  }
  if (dateLayout === 'inline') {
    const subParts = [orgS, dateAndLoc].filter(Boolean).join(' | ');
    return (
      `<div class='cv-item-head'><strong>${titleS}</strong></div>` +
      (subParts ? `<div class='cv-item-sub'>${subParts}</div>` : '')
    );
  }
  return (
    `<div class='cv-item-head'><strong>${titleS}</strong><span class='cv-date'>${dateAndLoc}</span></div>` +
    (orgS ? `<div class='cv-item-sub'>${orgS}</div>` : '')
  );
}

function buildIsolatedBulletsHtml(raw) {
  const lines = String(raw || '')
    .split(/\r?\n/)
    .map((l) => l.replace(/^[\s•\-\*]+/, '').trim())
    .filter(Boolean);
  if (!lines.length) return '';
  return `<ul class='cv-bullets'>${lines.map((l) => `<li>${escCvHtml(l, 500)}</li>`).join('')}</ul>`;
}

function buildIsolatedSectionHtml(secId, data) {
  const isEd = data.template === 'modern_editorial';
  const dl = data.date_layout || 'inline';
  if (secId === 'summary') {
    const txt = escCvHtml(data.summary, 2400);
    if (!txt) return '';
    const heading = isEd ? tr('RESUMEN', 'SUMMARY') : tr('Perfil Profesional', 'Professional Summary');
    return `<section class='cv-sec cv-sec-summary'><h2>${heading}</h2><p class='cv-summary'>${txt}</p></section>`;
  }
  if (secId === 'experience') {
    const items = (data.experience || []).filter((it) => isCvItemRenderable('experience', it));
    if (!items.length) return '';
    const blocks = items.map((it) => {
      const titleS = escCvHtml(it.role || it.company || '', 160);
      const orgS = it.role ? escCvHtml(it.company || '', 140) : '';
      const datesS = escCvHtml(formatItemDates(it), 64);
      const locS = escCvHtml(it.location || '', 100);
      return `<div class='cv-item'>${buildIsolatedEntryHeaderHtml(titleS, orgS, datesS, locS, dl)}${buildIsolatedBulletsHtml(it.bullets)}</div>`;
    });
    const heading = isEd ? tr('EXPERIENCIA LABORAL', 'WORK EXPERIENCE') : tr('Experiencia', 'Experience');
    return `<section class='cv-sec'><h2>${heading}</h2>${blocks.join('')}</section>`;
  }
  if (secId === 'education') {
    const items = (data.education || []).filter((it) => isCvItemRenderable('education', it));
    if (!items.length) return '';
    const blocks = items.map((it) => {
      const titleS = escCvHtml(it.degree || it.institution || '', 160);
      const orgS = it.degree ? escCvHtml(it.institution || '', 140) : '';
      const datesS = escCvHtml(formatItemDates(it), 64);
      const locS = escCvHtml(it.location || '', 100);
      const det = String(it.details || '').trim() ? `<p class='cv-detail'>${escCvHtml(it.details, 1200)}</p>` : '';
      return `<div class='cv-item'>${buildIsolatedEntryHeaderHtml(titleS, orgS, datesS, locS, dl)}${det}</div>`;
    });
    const heading = isEd ? tr('EDUCACIÓN', 'EDUCATION') : tr('Educación', 'Education');
    return `<section class='cv-sec'><h2>${heading}</h2>${blocks.join('')}</section>`;
  }
  if (secId === 'projects') {
    const items = (data.projects || []).filter((it) => isCvItemRenderable('projects', it));
    if (!items.length) return '';
    const blocks = items.map((it) => {
      const titleS = escCvHtml(it.name || '', 160);
      const subOrg = [escCvHtml(it.role || '', 120), escCvHtml(it.url || '', 300)].filter(Boolean).join(' · ');
      const datesS = it.is_current && !String(it.date || '').trim() ? tr('Actualidad', 'Present') : escCvHtml(it.date || '', 40);
      return `<div class='cv-item'>${buildIsolatedEntryHeaderHtml(titleS, subOrg, datesS, '', dl)}${buildIsolatedBulletsHtml(it.description)}</div>`;
    });
    const heading = isEd ? tr('PROYECTOS', 'PROJECTS') : tr('Proyectos', 'Projects');
    return `<section class='cv-sec'><h2>${heading}</h2>${blocks.join('')}</section>`;
  }
  if (secId === 'certifications') {
    const items = (data.certifications || []).filter((it) => isCvItemRenderable('certifications', it));
    if (!items.length) return '';
    const blocks = items.map((it) => {
      const titleS = escCvHtml(it.name || '', 160);
      const subOrg = [escCvHtml(it.issuer || '', 120), escCvHtml(it.credential || '', 200)].filter(Boolean).join(' · ');
      const datesS = escCvHtml(it.date || '', 40);
      return `<div class='cv-item cv-item-compact'>${buildIsolatedEntryHeaderHtml(titleS, subOrg, datesS, '', dl)}</div>`;
    });
    const heading = isEd ? tr('CURSOS Y CERTIFICACIONES', 'CERTIFICATIONS') : tr('Cursos y Certificaciones', 'Certifications');
    return `<section class='cv-sec'><h2>${heading}</h2>${blocks.join('')}</section>`;
  }
  if (secId === 'skills') {
    const items = (data.skills || []).filter((it) => isCvItemRenderable('skills', it));
    if (!items.length) return '';
    const rows = items
      .map((it) => {
        const cat = escCvHtml(it.category || 'General', 80);
        const raw = String(it.items || '');
        if (isEd) {
          const tokens = raw
            .split(/[,;\n•]+/)
            .map((t) => t.replace(/^[\s•-]+|[\s•-]+$/g, ''))
            .filter(Boolean);
          if (!tokens.length) return '';
          return `<div class='cv-ed-skill-group'><div class='cv-ed-skill-cat'>${cat}</div><ul class='cv-bullets cv-skill-bullets'>${tokens.map((t) => `<li>${escCvHtml(t, 120)}</li>`).join('')}</ul></div>`;
        }
        const vals = escCvHtml(raw, 600);
        return vals ? `<div class='cv-skill-row'><strong>${cat}:</strong> ${vals}</div>` : '';
      })
      .filter(Boolean);
    if (!rows.length) return '';
    const heading = isEd ? tr('HABILIDADES', 'SKILLS') : tr('Habilidades', 'Skills');
    return `<section class='cv-sec'><h2>${heading}</h2>${rows.join('')}</section>`;
  }
  if (secId === 'languages') {
    const items = (data.languages || []).filter((it) => isCvItemRenderable('languages', it));
    if (!items.length) return '';
    const heading = isEd ? tr('IDIOMAS', 'LANGUAGES') : tr('Idiomas', 'Languages');
    if (isEd) {
      const lis = items
        .map(
          (l) =>
            `<li><strong>${escCvHtml(l.name || '', 60)}</strong>${String(l.level || '').trim() ? `: <span class='cv-lang-lvl'>${escCvHtml(l.level, 60)}</span>` : ''}</li>`
        )
        .join('');
      return `<section class='cv-sec'><h2>${heading}</h2><ul class='cv-bullets cv-skill-bullets'>${lis}</ul></section>`;
    }
    const chips = items
      .map(
        (l) =>
          `<div class='cv-lang-row'><strong>${escCvHtml(l.name || '', 60)}</strong>${String(l.level || '').trim() ? ` <span class='cv-lang-lvl'>· ${escCvHtml(l.level, 60)}</span>` : ''}</div>`
      )
      .join('');
    return `<section class='cv-sec'><h2>${heading}</h2><div class='cv-lang-list'>${chips}</div></section>`;
  }
  return '';
}

export function buildIsolatedCvHtml(data) {
  const template = data.template || 'modern_editorial';
  const accent = safeCvAccent(data.accent_color);
  const fullName = escCvHtml(data.full_name || tr('Tu Nombre Completo', 'Your Full Name'), 120);
  const headline = escCvHtml(data.headline || '', 180);
  const photoSrc = data.photo_b64 ? safeCvPhoto(data.photo_b64) : '';
  const photoCls = data.photo_grayscale ? 'cv-photo is-bw' : 'cv-photo';
  const photoHtml = photoSrc ? `<img class='${photoCls}' src='${photoSrc}' alt='Foto' />` : '';

  const contactRows = [];
  if (data.phone) contactRows.push({ kind: 'phone', text: escCvHtml(data.phone, 60) });
  if (data.email) contactRows.push({ kind: 'mail', text: escCvHtml(data.email, 140) });
  (data.links || []).forEach((l) => {
    const lbl = escCvHtml(l.label || '', 80);
    const url = escCvHtml(l.url || '', 300);
    const val = lbl && url && lbl !== url ? `${lbl}: ${url}` : url || lbl;
    if (val) contactRows.push({ kind: 'web', text: val });
  });
  if (data.location) contactRows.push({ kind: 'loc', text: escCvHtml(data.location, 120) });

  const order = Array.isArray(data.section_order) ? data.section_order : DEFAULT_SECTION_ORDER;
  const cmap = data.column_map || DEFAULT_COLUMN_MAP;
  let bodyInner = '';

  if (template === 'modern_editorial') {
    const cleanName = String(data.full_name || tr('TU NOMBRE COMPLETO', 'YOUR FULL NAME')).trim();
    const parts = cleanName.split(/\s+/);
    const firstPart = parts.length > 1 ? escCvHtml(parts[0].toUpperCase(), 60) : '';
    const restPart = escCvHtml((parts.length > 1 ? parts.slice(1).join(' ') : cleanName).toUpperCase(), 100);
    const nameHtml = firstPart
      ? `<span class='cv-ed-first'>${firstPart}</span><strong class='cv-ed-last'>${restPart}</strong>`
      : `<strong class='cv-ed-last'>${restPart}</strong>`;
    const contactBlock = contactRows
      .map((c) => `<div class='cv-ed-contact-row'>${cvContactIconSvgStr(c.kind)}<span class='cv-ed-contact-val'>${c.text}</span></div>`)
      .join('');
    const leftSections = order
      .filter((s) => (cmap[s] || DEFAULT_COLUMN_MAP[s]) === 'left')
      .map((s) => buildIsolatedSectionHtml(s, data))
      .join('');
    const rightSections = order
      .filter((s) => (cmap[s] || DEFAULT_COLUMN_MAP[s]) === 'right')
      .map((s) => buildIsolatedSectionHtml(s, data))
      .join('');
    bodyInner =
      "<div class='cv-ed-edge-bar' aria-hidden='true'></div>" +
      `<header class='cv-ed-header'><div class='cv-ed-title-box'><h1>${nameHtml}</h1>` +
      (headline ? `<div class='cv-ed-role'>${headline.toUpperCase()}</div>` : '') +
      `</div><div class='cv-ed-contacts'>${contactBlock}</div></header>` +
      `<div class='cv-ed-grid'><main class='cv-ed-left'>${leftSections}</main><aside class='cv-ed-right'>${photoHtml}${rightSections}</aside></div>`;
  } else if (template === 'executive_two_col') {
    const leftSections = order
      .filter((s) => (cmap[s] || DEFAULT_COLUMN_MAP[s]) === 'left')
      .map((s) => buildIsolatedSectionHtml(s, data))
      .join('');
    const rightSections = order
      .filter((s) => (cmap[s] || DEFAULT_COLUMN_MAP[s]) === 'right')
      .map((s) => buildIsolatedSectionHtml(s, data))
      .join('');
    bodyInner =
      `<div class='cv-exec-grid'><aside class='cv-exec-side'>${photoHtml}<div class='cv-side-contact'><h2>${tr('Contacto', 'Contact')}</h2>` +
      contactRows.map((c) => `<div class='cv-side-line'>${c.text}</div>`).join('') +
      `</div>${rightSections}</aside><main class='cv-exec-main'><header class='cv-head'><h1>${fullName}</h1>` +
      (headline ? `<div class='cv-headline'>${headline}</div>` : '') +
      `</header>${leftSections}</main></div>`;
  } else {
    const contactLine = contactRows.map((c) => c.text).join('  |  ');
    const secHtml = order.map((s) => buildIsolatedSectionHtml(s, data)).join('');
    bodyInner =
      `<header class='cv-head${photoHtml ? ' has-photo' : ''}'><div class='cv-head-copy'><h1>${fullName}</h1>` +
      (headline ? `<div class='cv-headline'>${headline}</div>` : '') +
      (contactLine ? `<div class='cv-contact'>${contactLine}</div>` : '') +
      `</div>${photoHtml}</header>${secHtml}`;
  }

  let cssHref = 'cv-document.css';
  try {
    if (typeof window !== 'undefined' && window.location?.href) {
      cssHref = new URL('cv-document.css', window.location.href).href;
    }
  } catch {}

  return `<!DOCTYPE html><html lang='es'><head><meta charset='utf-8'/><title>${fullName} - CV</title><link rel='stylesheet' href='${escCvHtml(cssHref, 600)}'/></head><body><div class='cv-sheet tpl-${template}' data-cv-inner-sheet='1'>${bodyInner}</div></body></html>`;
}

export function renderCvStudioModule(container) {
  const cvs = ensureClientCvStudio();
  clear(container);

  const scrollWrap = h('div', { class: 'editorial-scroll', 'data-cv-studio-root': '1' });
  const shell = h('div', { class: 'editorial-container cv-studio-shell' });
  scrollWrap.appendChild(shell);
  container.appendChild(scrollWrap);

  const previewHost = h('div', { class: 'cv-preview-paper-host' });
  const pageBreakBadge = h('span', { class: 'code-pill vnext-num', 'data-cv-page-badge': '1' }, tr('1 hoja A4', '1 A4 page'));
  const atsPillScore = h('span', { class: 'code-pill vnext-num', 'data-cv-ats-score': '1' }, '0/6');
  let lastSheetHeight = 1123;

  const paintA4Preview = () => {
    clear(previewHost);
    const privacy = Boolean(store.privacyMode);
    const data = resolveVersionData(cvs, { applyPrivacyMask: privacy });
    const htmlDoc = buildIsolatedCvHtml(data);

    const computeScale = () => {
      if (_previewZoom === '75') return 0.72;
      if (_previewZoom === '100') return 1.0;
      const hostW = previewHost.clientWidth || 600;
      return Math.min(0.88, Math.max(0.54, (hostW - 32) / 794));
    };
    const initialScale = computeScale();

    const iframe = h('iframe', {
      class: 'cv-a4-preview-iframe',
      'data-cv-preview-iframe': '1',
      'data-cv-preview-sheet': '1',
      'data-cv-template': data.template,
      sandbox: 'allow-same-origin',
      title: tr('Vista previa A4 del CV', 'A4 CV Preview'),
      srcdoc: htmlDoc,
      style: {
        width: '794px',
        height: '1123px',
        border: '0',
        display: 'block',
        background: '#FFFFFF',
        borderRadius: '4px',
        boxShadow: '0 22px 60px rgba(0, 0, 0, 0.45)',
      },
    });

    const scaleInner = h(
      'div',
      { style: { width: '794px', transform: `scale(${initialScale})`, transformOrigin: 'top left' } },
      iframe
    );
    const zoomFrame = h(
      'div',
      {
        class: 'cv-a4-zoom-frame',
        'data-cv-zoom-frame': '1',
        style: {
          width: `${Math.round(794 * initialScale)}px`,
          height: `${Math.round(1123 * initialScale)}px`,
          margin: '0 auto',
          position: 'relative',
          overflow: 'hidden',
        },
      },
      scaleInner
    );
    if (privacy) {
      previewHost.appendChild(
        h(
          'div',
          { class: 'cv-privacy-banner', 'data-cv-privacy-banner': '1' },
          tr('Modo Privacidad activo en pantalla: contacto enmascarado con •••• (el PDF exportará tus datos reales).', 'Privacy Mode active on screen: contact masked with •••• (PDF exports real data).')
        )
      );
    }
    previewHost.appendChild(zoomFrame);

    const syncFrameMetrics = () => {
      const s = computeScale();
      scaleInner.style.transform = `scale(${s})`;
      zoomFrame.style.width = `${Math.round(794 * s)}px`;
      let hPx = 1123;
      try {
        const doc = iframe.contentDocument;
        if (doc?.documentElement) {
          doc.documentElement.style.setProperty('--cv-accent', safeCvAccent(data.accent_color));
        }
        const innerSheet = doc?.querySelector('[data-cv-inner-sheet="1"]');
        if (innerSheet) {
          hPx = Math.max(1123, innerSheet.scrollHeight || 1123);
          const exceeds = hPx > 1135;
          innerSheet.classList.toggle('has-page-break', exceeds);
        }
      } catch {}
      iframe.style.height = `${hPx}px`;
      zoomFrame.style.height = `${Math.round(hPx * s)}px`;
      lastSheetHeight = hPx;
      const exceeds = hPx > 1135;
      pageBreakBadge.textContent = exceeds ? tr('⚠ Supera 1 hoja A4', '⚠ Over 1 A4 page') : tr('1 hoja A4 (ideal)', '1 A4 page (ideal)');
      const ats = evaluateAtsChecklist(data, hPx);
      atsPillScore.textContent = `${ats.passed}/${ats.total}`;
    };

    iframe.addEventListener('load', () => {
      window.requestAnimationFrame(syncFrameMetrics);
    });
    window.requestAnimationFrame(syncFrameMetrics);
  };

  const openAtsChecklistModal = () => {
    const data = resolveVersionData(cvs, { applyPrivacyMask: false });
    const ats = evaluateAtsChecklist(data, lastSheetHeight);
    openModal({
      title: tr(`Checklist ATS local (${ats.passed}/${ats.total})`, `Local ATS Checklist (${ats.passed}/${ats.total})`),
      width: '560px',
      body: h(
        'div',
        { class: 'sec-audit-list', style: { maxHeight: '420px' }, 'data-cv-ats-modal': '1' },
        ...ats.checks.map((c) =>
          h(
            'div',
            { class: 'sec-audit-row' },
            h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', gap: '2px' } },
              h('strong', { style: { fontSize: '12.5px' } }, c.title),
              h('span', { class: 'sub-hint', style: { fontSize: '11.5px' } }, c.detail)
            ),
            h('span', { class: `sec-audit-badge ${c.ok ? '' : 'is-warn'}` }, c.ok ? 'OK' : tr('Revisar', 'Review'))
          )
        )
      ),
      footer: [h('button', { type: 'button', class: 'vnext-pill-btn is-accent', onClick: () => closeModal() }, tr('Entendido', 'Got it'))],
    });
  };

  const openImportFromGoalsModal = () => {
    const campaigns = Array.isArray(store.commandState?.campaigns) ? store.commandState.campaigns.filter((c) => c && !c.deleted_at) : [];
    const nodes = [];
    campaigns.forEach((c) => {
      nodes.push({ title: c.title || c.name || 'Objetivo', desc: c.description || '' });
      (c.nodes || []).forEach((n) => {
        if (n && !n.deleted_at && n.title) {
          nodes.push({ title: n.title, desc: n.description || n.notes || '' });
        }
      });
    });
    if (!nodes.length) {
      showToast(tr('Aún no tenés objetivos cargados en el Mapa de Objetivos.', 'No objectives found in Objective Map yet.'), 'info');
      return;
    }
    openModal({
      title: tr('Importar desde Mapa de Objetivos', 'Import from Objective Map'),
      width: '540px',
      body: h(
        'div',
        { class: 'sec-audit-list', style: { maxHeight: '360px' } },
        ...nodes.slice(0, 30).map((nd) =>
          h(
            'div',
            { class: 'sec-audit-row' },
            h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', gap: '2px' } },
              h('strong', { style: { fontSize: '12.5px' } }, nd.title),
              nd.desc ? h('span', { class: 'sub-hint', style: { fontSize: '11px' } }, nd.desc.slice(0, 120)) : null
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'vnext-pill-btn is-accent',
                onClick: () => {
                  const id = newLocalId('prj');
                  cvs.master_profile.projects.push({
                    id,
                    name: String(nd.title).slice(0, 160),
                    role: '',
                    date: new Date().toISOString().slice(0, 7),
                    is_current: false,
                    url: '',
                    description: String(nd.desc || '').slice(0, 1600),
                  });
                  const ver = getActiveVersion(cvs);
                  ver.selected_ids.projects = [...(ver.selected_ids.projects || []), id];
                  schedulePersistCvStudio(cvs);
                  closeModal();
                  _activeEditorTab = 'projects';
                  showToast(tr(`✓ "${nd.title}" importado como proyecto de CV.`, `✓ "${nd.title}" imported as CV project.`), 'success');
                  renderAll();
                },
              },
              tr('Importar', 'Import')
            )
          )
        )
      ),
      footer: [h('button', { type: 'button', class: 'vnext-pill-btn', onClick: () => closeModal() }, tr('Cerrar', 'Close'))],
    });
  };

  const renderAll = () => {
    clear(shell);
    const ver = getActiveVersion(cvs);
    const mp = cvs.master_profile;

    const verSelect = h(
      'select',
      {
        class: 'cv-select',
        'data-cv-version-select': '1',
        onChange: (e) => {
          cvs.active_version_id = e.target.value;
          schedulePersistCvStudio(cvs);
          renderAll();
        },
      },
      ...cvs.versions.map((v) => h('option', { value: v.id, selected: v.id === ver.id }, v.name))
    );

    const topBar = h(
      'header',
      { class: 'cv-topbar vnext-card', 'data-tour': 'growth.cv.topbar' },
      h(
        'div',
        { class: 'cv-topbar-row' },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' } },
          lottieIcon('cv_doc', { size: 24, trigger: 'hover' }),
          h('strong', { style: { fontSize: '15px' } }, tr('Constructor de CV', 'CV Studio')),
          verSelect,
          h(
            'button',
            {
              type: 'button',
              class: 'vnext-pill-btn',
              'data-cv-new-version': '1',
              onClick: () => {
                const nameInp = h('input', {
                  type: 'text',
                  class: 'fc-search-input',
                  style: { width: '100%', maxWidth: '100%' },
                  placeholder: tr('Ej. CV Comercial / CV Administración / CV Técnico', 'e.g. Sales CV / Tech CV'),
                });
                openModal({
                  title: tr('Nueva versión de CV', 'New CV Version'),
                  width: '420px',
                  body: nameInp,
                  footer: [
                    h('button', { type: 'button', class: 'vnext-pill-btn', onClick: () => closeModal() }, tr('Cancelar', 'Cancel')),
                    h(
                      'button',
                      {
                        type: 'button',
                        class: 'vnext-pill-btn is-accent',
                        onClick: () => {
                          const nm = nameInp.value.trim() || `CV ${cvs.versions.length + 1}`;
                          const nv = {
                            ...makeDefaultVersion(newLocalId('cv'), nm.slice(0, 120)),
                            template: ver.template || 'modern_editorial',
                            accent_color: ver.accent_color || '#111827',
                            show_photo: Boolean(ver.show_photo),
                            photo_grayscale: ver.photo_grayscale !== false,
                            date_layout: ver.date_layout || 'inline',
                            column_map: { ...DEFAULT_COLUMN_MAP, ...(ver.column_map || {}) },
                            selected_ids: {
                              education: mp.education.map((x) => x.id),
                              experience: mp.experience.map((x) => x.id),
                              projects: mp.projects.map((x) => x.id),
                              certifications: mp.certifications.map((x) => x.id),
                              skills: mp.skills.map((x) => x.id),
                              languages: mp.languages.map((x) => x.id),
                            },
                          };
                          cvs.versions.push(nv);
                          cvs.active_version_id = nv.id;
                          schedulePersistCvStudio(cvs);
                          closeModal();
                          renderAll();
                        },
                      },
                      tr('Crear versión', 'Create version')
                    ),
                  ],
                });
              },
            },
            tr('+ Nueva versión', '+ New version')
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'vnext-pill-btn',
              onClick: () => {
                const copyVer = JSON.parse(JSON.stringify(ver));
                copyVer.id = newLocalId('cv');
                copyVer.name = `${ver.name} (copia)`.slice(0, 120);
                copyVer.updated_at = new Date().toISOString();
                cvs.versions.push(copyVer);
                cvs.active_version_id = copyVer.id;
                schedulePersistCvStudio(cvs);
                showToast(tr('Versión duplicada.', 'Version duplicated.'), 'success', 1800);
                renderAll();
              },
            },
            tr('Duplicar', 'Duplicate')
          ),
          cvs.versions.length > 1
            ? h(
                'button',
                {
                  type: 'button',
                  class: 'vnext-pill-btn',
                  onClick: async () => {
                    const ok = await confirmModal({
                      title: tr('Eliminar versión', 'Delete version'),
                      message: tr(`¿Eliminar la versión "${ver.name}"? (Tu banco maestro no se borra).`, `Delete version "${ver.name}"?`),
                      confirmLabel: tr('Eliminar', 'Delete'),
                      danger: true,
                    });
                    if (!ok) return;
                    cvs.versions = cvs.versions.filter((v) => v.id !== ver.id);
                    cvs.active_version_id = cvs.versions[0].id;
                    schedulePersistCvStudio(cvs);
                    renderAll();
                  },
                },
                tr('Eliminar', 'Delete')
              )
            : null
        ),
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
          h(
            'button',
            {
              type: 'button',
              class: 'vnext-pill-btn',
              'data-cv-ats-btn': '1',
              'data-tour': 'growth.cv.ats',
              onClick: () => openAtsChecklistModal(),
            },
            lucideIcon('check', 13),
            h('span', null, tr('Checklist ATS', 'ATS Checklist')),
            atsPillScore
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'vnext-pill-btn is-accent',
              'data-cv-export-pdf': '1',
              'data-tour': 'growth.cv.export',
              onClick: async () => {
                try {
                  await persistCvStudioNow(cvs);
                  const res = await dispatchAction(
                    'cv.export.pdf',
                    { cv_studio: cvs, version_id: ver.id, default_filename: `CV_${mp.full_name || ver.name}.pdf` },
                    { recordUndo: false, timeoutMs: 0 }
                  );
                  if (!res?.canceled) {
                    showToast(tr('✓ PDF vectorial A4 exportado.', '✓ Vector A4 PDF exported.'), 'success', 2600);
                  }
                } catch (err) {
                  showToast(err?.message || tr('Error exportando PDF.', 'PDF export failed.'), 'error');
                }
              },
            },
            tr('Exportar PDF', 'Export PDF')
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'vnext-pill-btn',
              'data-cv-export-docx': '1',
              onClick: async () => {
                try {
                  await persistCvStudioNow(cvs);
                  const res = await dispatchAction(
                    'cv.export.docx',
                    { cv_studio: cvs, version_id: ver.id, default_filename: `CV_${mp.full_name || ver.name}.docx` },
                    { recordUndo: false, timeoutMs: 0 }
                  );
                  if (!res?.canceled) {
                    showToast(tr('✓ Documento Word (.docx) exportado.', '✓ Word (.docx) exported.'), 'success', 2600);
                  }
                } catch (err) {
                  showToast(err?.message || tr('Error exportando DOCX.', 'DOCX export failed.'), 'error');
                }
              },
            },
            tr('Exportar DOCX', 'Export DOCX')
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'vnext-pill-btn',
              'data-cv-copy-text': '1',
              onClick: async () => {
                try {
                  const plain = buildPlainTextCv(resolveVersionData(cvs, { applyPrivacyMask: false }));
                  await callCopyToClipboard(plain, false);
                  showToast(tr('✓ Texto plano del CV copiado al portapapeles.', '✓ Plain-text CV copied to clipboard.'), 'success', 2200);
                } catch (_) {
                  showToast(tr('No se pudo copiar el texto.', 'Copy failed.'), 'error');
                }
              },
            },
            tr('Copiar texto', 'Copy text')
          )
        )
      ),
      h(
        'div',
        { class: 'cv-topbar-row', style: { paddingTop: '6px' } },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }, 'data-tour': 'growth.cv.templates' },
          h('span', { class: 'sub-hint', style: { fontWeight: '600' } }, tr('Plantilla:', 'Template:')),
          ...TEMPLATE_OPTIONS.map((tpl) =>
            h(
              'button',
              {
                type: 'button',
                class: `vnext-pill-btn ${ver.template === tpl.id ? 'is-accent' : ''}`,
                'data-cv-tpl-btn': tpl.id,
                onClick: () => {
                  ver.template = tpl.id;
                  schedulePersistCvStudio(cvs);
                  renderAll();
                },
              },
              tr(tpl.labelEs, tpl.labelEn)
            )
          )
        ),
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
          h(
            'button',
            {
              type: 'button',
              class: `vnext-pill-btn ${ver.show_photo ? 'is-accent' : ''}`,
              'data-cv-toggle-photo': '1',
              onClick: () => {
                ver.show_photo = !ver.show_photo;
                schedulePersistCvStudio(cvs);
                renderAll();
              },
            },
            ver.show_photo ? tr('Foto: Sí', 'Photo: Yes') : tr('Foto: No', 'Photo: No')
          ),
          ver.show_photo
            ? h(
                'button',
                {
                  type: 'button',
                  class: 'vnext-pill-btn',
                  'data-cv-photo-bw': '1',
                  onClick: () => {
                    ver.photo_grayscale = ver.photo_grayscale === false;
                    schedulePersistCvStudio(cvs);
                    renderAll();
                  },
                },
                ver.photo_grayscale !== false ? tr('Foto: Blanco y Negro', 'Photo: B&W') : tr('Foto: Color', 'Photo: Color')
              )
            : null,
          pageBreakBadge
        )
      )
    );

    const editorTabs = [
      { id: 'profile', label: tr('Datos y Resumen', 'Profile & Summary') },
      { id: 'experience', label: `${tr('Experiencia', 'Experience')} (${mp.experience.length})` },
      { id: 'education', label: `${tr('Educación', 'Education')} (${mp.education.length})` },
      { id: 'projects', label: `${tr('Proyectos', 'Projects')} (${mp.projects.length})` },
      { id: 'certifications', label: `${tr('Cursos', 'Courses')} (${mp.certifications.length})` },
      { id: 'skills', label: tr('Habilidades e Idiomas', 'Skills & Langs') },
      { id: 'design', label: tr('Orden y Diseño', 'Order & Design') },
    ];

    const editorTabBar = h(
      'div',
      { class: 'cv-editor-tabs', role: 'tablist' },
      ...editorTabs.map((tb) =>
        h(
          'button',
          {
            type: 'button',
            role: 'tab',
            class: `vnext-pill-btn ${_activeEditorTab === tb.id ? 'is-accent' : ''}`,
            'data-cv-editor-tab': tb.id,
            onClick: () => {
              _activeEditorTab = tb.id;
              renderAll();
            },
          },
          tb.label
        )
      )
    );

    const editorBody = h('div', { class: 'cv-editor-body' });

    const makeTextField = (label, value, onVal, { placeholder = '', textarea = false, maxLen = 400, disabled = false, rows = 3, fullWidth = false } = {}) => {
      const inp = textarea
        ? h('textarea', {
            class: 'cv-textarea',
            rows: String(rows),
            maxLength: maxLen,
            placeholder,
            disabled,
            onInput: (e) => {
              onVal(e.target.value);
              schedulePersistCvStudio(cvs);
              paintA4Preview();
            },
          })
        : h('input', {
            type: 'text',
            class: 'cv-input',
            value: String(value || ''),
            maxLength: maxLen,
            placeholder,
            disabled,
            onInput: (e) => {
              onVal(e.target.value);
              schedulePersistCvStudio(cvs);
              paintA4Preview();
            },
          });
      if (textarea) inp.value = String(value || '');
      return h('label', { class: `cv-field ${fullWidth ? 'is-full' : ''}` }, h('span', { class: 'cv-label' }, label), inp);
    };

    const toggleItemInVersion = (listKey, itemId, checked) => {
      const cur = new Set(ver.selected_ids[listKey] || []);
      if (checked) cur.add(itemId);
      else cur.delete(itemId);
      ver.selected_ids[listKey] = Array.from(cur);
      schedulePersistCvStudio(cvs);
      paintA4Preview();
    };

    const summarizeBankItem = (listKey, it) => {
      if (listKey === 'experience') {
        return [it.role || tr('Nueva experiencia', 'New experience'), it.company, formatItemDates(it)].filter(Boolean).join(' · ');
      }
      if (listKey === 'education') {
        return [it.degree || tr('Nuevo estudio', 'New education'), it.institution, formatItemDates(it)].filter(Boolean).join(' · ');
      }
      if (listKey === 'projects') {
        return [it.name || tr('Nuevo proyecto', 'New project'), it.role, it.is_current ? tr('Actualidad', 'Present') : it.date].filter(Boolean).join(' · ');
      }
      if (listKey === 'certifications') {
        return [it.name || tr('Nuevo curso', 'New course'), it.issuer, it.date].filter(Boolean).join(' · ');
      }
      if (listKey === 'skills') {
        return `${it.category || 'General'}: ${(it.items || '').slice(0, 48)}`;
      }
      return [it.name || tr('Idioma', 'Language'), it.level].filter(Boolean).join(' · ');
    };

    let dragItemKey = null;
    let dragFromIdx = -1;

    const renderBankListEditor = (listKey, itemTemplate, buildBodyFn, addLabel, { extraTopBtn = null, sortableByDate = false } = {}) => {
      const list = mp[listKey];
      const selectedSet = new Set(ver.selected_ids[listKey] || []);

      editorBody.appendChild(
        h(
          'div',
          { class: 'sec-row' },
          h('span', { class: 'sub-hint' }, tr('Reordená con ↑ / ↓ o arrastrando ⋮⋮, y tildá qué ítems incluir.', 'Reorder via ↑ / ↓ or drag ⋮⋮, and check items to include.')),
          h(
            'div',
            { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
            sortableByDate && list.length > 1
              ? h(
                  'button',
                  {
                    type: 'button',
                    class: 'vnext-pill-btn',
                    'data-cv-sort-dates': listKey,
                    onClick: () => {
                      sortBankListByDateDesc(list);
                      schedulePersistCvStudio(cvs);
                      renderAll();
                    },
                  },
                  tr('Ordenar por fecha', 'Sort by date')
                )
              : null,
            extraTopBtn,
            h(
              'button',
              {
                type: 'button',
                class: 'vnext-pill-btn is-accent',
                'data-cv-add-item': listKey,
                onClick: () => {
                  const fresh = { id: newLocalId(listKey.slice(0, 3)), ...itemTemplate };
                  list.unshift(fresh);
                  _collapsedCardIds.delete(fresh.id);
                  ver.selected_ids[listKey] = [...(ver.selected_ids[listKey] || []), fresh.id];
                  schedulePersistCvStudio(cvs);
                  renderAll();
                },
              },
              addLabel
            )
          )
        )
      );

      if (!list.length) {
        editorBody.appendChild(
          h('div', { class: 'sub-hint', style: { padding: '14px', borderRadius: '14px', background: 'var(--bg-2, var(--bg-inset))' } }, tr('Sin ítems cargados aún. Usá el botón superior para agregar el primero.', 'No items yet. Use the button above to add one.'))
        );
        return;
      }

      const moveBankItem = (fromIdx, toIdx) => {
        if (toIdx < 0 || toIdx >= list.length || fromIdx === toIdx) return;
        const [moved] = list.splice(fromIdx, 1);
        list.splice(toIdx, 0, moved);
        schedulePersistCvStudio(cvs);
        renderAll();
      };

      list.forEach((it, idx) => {
        const isChecked = selectedSet.has(it.id);
        const isCollapsed = _collapsedCardIds.has(it.id);
        const card = h('div', {
          class: `cv-bank-card ${isChecked ? 'is-selected' : ''} ${isCollapsed ? 'is-collapsed' : ''}`,
          'data-cv-bank-item': it.id,
          draggable: 'true',
          onDragstart: (e) => {
            dragItemKey = listKey;
            dragFromIdx = idx;
            e.dataTransfer?.setData('text/plain', it.id);
            card.classList.add('is-dragging');
          },
          onDragend: () => {
            card.classList.remove('is-dragging');
          },
          onDragover: (e) => {
            if (dragItemKey === listKey) e.preventDefault();
          },
          onDrop: (e) => {
            if (dragItemKey !== listKey) return;
            e.preventDefault();
            moveBankItem(dragFromIdx, idx);
            dragItemKey = null;
            dragFromIdx = -1;
          },
        });

        const headerRow = h(
          'div',
          { class: 'cv-bank-card-head' },
          h(
            'div',
            { class: 'cv-bank-head-left' },
            h('span', { class: 'cv-drag-handle', title: tr('Arrastrar para reordenar', 'Drag to reorder') }, '⋮⋮'),
            h('input', {
              type: 'checkbox',
              checked: isChecked,
              title: tr('Incluir en esta versión', 'Include in this version'),
              onChange: (e) => {
                toggleItemInVersion(listKey, it.id, e.target.checked);
                card.classList.toggle('is-selected', e.target.checked);
              },
            }),
            h(
              'button',
              {
                type: 'button',
                class: 'cv-collapse-summary-btn',
                onClick: () => {
                  if (isCollapsed) _collapsedCardIds.delete(it.id);
                  else _collapsedCardIds.add(it.id);
                  renderAll();
                },
              },
              summarizeBankItem(listKey, it)
            )
          ),
          h(
            'div',
            { class: 'cv-bank-head-actions' },
            h('button', { type: 'button', class: 'vnext-pill-btn', 'data-cv-move-up': it.id, disabled: idx === 0, title: tr('Subir', 'Move up'), onClick: () => moveBankItem(idx, idx - 1) }, '↑'),
            h('button', { type: 'button', class: 'vnext-pill-btn', 'data-cv-move-down': it.id, disabled: idx === list.length - 1, title: tr('Bajar', 'Move down'), onClick: () => moveBankItem(idx, idx + 1) }, '↓'),
            h(
              'button',
              {
                type: 'button',
                class: 'vnext-pill-btn',
                title: isCollapsed ? tr('Expandir', 'Expand') : tr('Plegar', 'Collapse'),
                onClick: () => {
                  if (isCollapsed) _collapsedCardIds.delete(it.id);
                  else _collapsedCardIds.add(it.id);
                  renderAll();
                },
              },
              isCollapsed ? '▸' : '▾'
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'vnext-pill-btn',
                onClick: () => {
                  mp[listKey] = mp[listKey].filter((x) => x.id !== it.id);
                  cvs.versions.forEach((v) => {
                    if (Array.isArray(v.selected_ids?.[listKey])) {
                      v.selected_ids[listKey] = v.selected_ids[listKey].filter((id) => id !== it.id);
                    }
                  });
                  schedulePersistCvStudio(cvs);
                  renderAll();
                },
              },
              tr('Quitar', 'Remove')
            )
          )
        );

        card.appendChild(headerRow);
        if (!isCollapsed) {
          card.appendChild(buildBodyFn(it));
          if (['education', 'certifications', 'experience', 'projects'].includes(listKey)) {
            const linkedDocs = getVaultDocsLinkedToCvItem(it.id);
            card.appendChild(
              h(
                'div',
                { style: { display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center', marginTop: '8px' } },
                ...linkedDocs.map((vd) =>
                  h(
                    'button',
                    {
                      type: 'button',
                      class: 'vnext-pill-btn',
                      style: { fontSize: '11px', padding: '3px 9px' },
                      onClick: async () => {
                        if (vd.attachment_rel) {
                          try {
                            await callOpenVaultDocFile(vd.attachment_rel);
                            return;
                          } catch (err) {
                            showToast(err?.message || tr('No se pudo abrir el documento.', 'Could not open document.'), 'error');
                          }
                        }
                        openVaultDocModal({ doc: vd, onSaved: () => renderAll() });
                      },
                    },
                    lucideIcon('file-text', 11),
                    vd.title
                  )
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'vnext-pill-btn',
                    style: { fontSize: '11px', padding: '3px 9px' },
                    'data-cv-link-vdoc': it.id,
                    onClick: () =>
                      openVaultDocModal({
                        prefillCvItemId: it.id,
                        prefillCategory: 'Académico / Certificado',
                        prefillTitle: summarizeBankItem(listKey, it).slice(0, 120),
                        onSaved: () => renderAll(),
                      }),
                  },
                  '+ ',
                  tr('Vincular certificado / doc', 'Link certificate / doc')
                )
              )
            );
          }
        }
        editorBody.appendChild(card);
      });
    };

    if (_activeEditorTab === 'profile') {
      const photoFileInput = h('input', {
        type: 'file',
        accept: 'image/png,image/jpeg,image/webp',
        style: { display: 'none' },
        onChange: (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          const reader = new FileReader();
          reader.onload = () => {
            if (typeof reader.result === 'string' && reader.result.length < 1_100_000) {
              mp.photo_b64 = reader.result;
              ver.show_photo = true;
              schedulePersistCvStudio(cvs);
              renderAll();
            } else {
              showToast(tr('Imagen demasiado pesada (máx 1 MB).', 'Image too large (max 1 MB).'), 'error');
            }
          };
          reader.readAsDataURL(f);
        },
      });

      editorBody.append(
        h(
          'div',
          { class: 'sec-row' },
          h('strong', null, tr('Banco Maestro — Datos Personales', 'Master Profile — Personal Details')),
          h(
            'div',
            { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
            h(
              'button',
              {
                type: 'button',
                class: 'vnext-pill-btn',
                'data-cv-fill-profile': '1',
                onClick: () => {
                  const op = store.commandState?.operator || {};
                  if (op.name) mp.full_name = String(op.name);
                  const cloudEmail = store.cloudAuth?.user?.email;
                  if (cloudEmail && !mp.email) mp.email = String(cloudEmail);
                  if (op.avatar_data_url && /^data:image\/(png|jpeg|jpg|webp);base64,/i.test(op.avatar_data_url)) {
                    mp.photo_b64 = op.avatar_data_url;
                  }
                  schedulePersistCvStudio(cvs);
                  showToast(tr('✓ Datos completados desde tu Perfil de Apex.', '✓ Filled from your Apex Profile.'), 'success', 2000);
                  renderAll();
                },
              },
              tr('Completar desde mi Perfil', 'Fill from my Profile')
            ),
            h(
              'button',
              { type: 'button', class: 'vnext-pill-btn', onClick: () => photoFileInput.click() },
              mp.photo_b64 ? tr('Cambiar foto', 'Change photo') : tr('Subir foto (opcional)', 'Upload photo')
            ),
            photoFileInput
          )
        ),
        h(
          'div',
          { class: 'cv-row-2col' },
          makeTextField(tr('Nombre completo', 'Full name'), mp.full_name, (v) => { mp.full_name = v; }, { placeholder: 'Ej. María Gómez', maxLen: 120 }),
          makeTextField(tr('Titular / Puesto objetivo', 'Headline / Target role'), mp.headline, (v) => { mp.headline = v; }, { placeholder: 'Ej. Especialista en Operaciones', maxLen: 180 }),
          makeTextField('Email', mp.email, (v) => { mp.email = v; }, { placeholder: 'nombre@ejemplo.com', maxLen: 140 }),
          makeTextField(tr('Teléfono', 'Phone'), mp.phone, (v) => { mp.phone = v; }, { placeholder: '+54 9 11 ...', maxLen: 60 }),
          makeTextField(tr('Ubicación (ciudad, país)', 'Location'), mp.location, (v) => { mp.location = v; }, { placeholder: 'Buenos Aires, Argentina', maxLen: 120, fullWidth: true })
        ),
        makeTextField(tr('Resumen profesional (2–3 líneas recomendadas)', 'Professional summary (2–3 lines)'), mp.summary, (v) => { mp.summary = v; }, { textarea: true, rows: 3, maxLen: 2000, placeholder: tr('Perfil orientado a resultados con experiencia comprobable en…', 'Results-driven specialist with proven experience in…'), fullWidth: true }),
        h(
          'div',
          { class: 'sec-panel-box' },
          h(
            'div',
            { class: 'sec-row' },
            h('strong', { style: { fontSize: '13px' } }, tr('Enlaces (LinkedIn, Portfolio, Web)', 'Links (LinkedIn, Portfolio, Web)')),
            h(
              'button',
              {
                type: 'button',
                class: 'vnext-pill-btn',
                onClick: () => {
                  mp.links.push({ id: newLocalId('lnk'), label: 'LinkedIn', url: '' });
                  schedulePersistCvStudio(cvs);
                  renderAll();
                },
              },
              tr('+ Enlace', '+ Link')
            )
          ),
          ...mp.links.map((lk) =>
            h(
              'div',
              { style: { display: 'grid', gridTemplateColumns: '1fr 1.6fr auto', gap: '8px', alignItems: 'center' } },
              h('input', {
                type: 'text',
                class: 'cv-input',
                value: lk.label || '',
                placeholder: 'LinkedIn',
                onInput: (e) => { lk.label = e.target.value; schedulePersistCvStudio(cvs); paintA4Preview(); },
              }),
              h('input', {
                type: 'text',
                class: 'cv-input',
                value: lk.url || '',
                placeholder: 'linkedin.com/in/tu-usuario',
                onInput: (e) => { lk.url = e.target.value; schedulePersistCvStudio(cvs); paintA4Preview(); },
              }),
              h(
                'button',
                {
                  type: 'button',
                  class: 'vnext-pill-btn',
                  onClick: () => {
                    mp.links = mp.links.filter((x) => x.id !== lk.id);
                    schedulePersistCvStudio(cvs);
                    renderAll();
                  },
                },
                '×'
              )
            )
          )
        )
      );
    } else if (_activeEditorTab === 'experience') {
      renderBankListEditor(
        'experience',
        { company: '', role: '', start_date: '', end_date: '', is_current: false, location: '', bullets: '' },
        (it) =>
          h(
            'div',
            { class: 'cv-card-form-stack', 'data-cv-exp-form': it.id },
            h(
              'div',
              { class: 'cv-row-2col' },
              makeTextField(tr('Puesto / Rol', 'Role'), it.role, (v) => { it.role = v; }, { placeholder: 'Ej. Analista Senior / Coordinador', maxLen: 160 }),
              makeTextField(tr('Empresa / Organización', 'Company'), it.company, (v) => { it.company = v; }, { placeholder: 'Ej. Estudio Digital', maxLen: 140 })
            ),
            h(
              'div',
              { class: 'cv-row-exp-dates' },
              makeTextField(tr('Ubicación / Modalidad', 'Location / Mode'), it.location, (v) => { it.location = v; }, { placeholder: 'Remoto / CABA', maxLen: 100 }),
              makeTextField(tr('Inicio', 'Start'), it.start_date, (v) => { it.start_date = v; }, { placeholder: '2023-03', maxLen: 32 }),
              makeTextField(tr('Fin', 'End'), it.is_current ? tr('Actualidad', 'Present') : it.end_date, (v) => { it.end_date = v; }, { placeholder: '2025-11', maxLen: 32, disabled: Boolean(it.is_current) }),
              h(
                'label',
                { class: 'cv-current-check' },
                h('input', {
                  type: 'checkbox',
                  'data-cv-current-chk': it.id,
                  checked: Boolean(it.is_current),
                  onChange: (e) => {
                    it.is_current = e.target.checked;
                    if (it.is_current) it.end_date = '';
                    schedulePersistCvStudio(cvs);
                    renderAll();
                  },
                }),
                h('span', null, tr('Actualidad', 'Current'))
              )
            ),
            makeTextField(
              tr('Logros y responsabilidades (1 viñeta por línea)', 'Achievements & responsibilities (1 bullet per line)'),
              it.bullets,
              (v) => { it.bullets = v; },
              {
                textarea: true,
                rows: 4,
                fullWidth: true,
                maxLen: 2500,
                placeholder: tr('Ej. Coordiné procesos clave reduciendo demoras operativas en un 25%.', 'e.g. Coordinated core operations reducing turnaround times by 25%.'),
              }
            )
          ),
        tr('+ Agregar experiencia', '+ Add experience'),
        { sortableByDate: true }
      );
    } else if (_activeEditorTab === 'education') {
      renderBankListEditor(
        'education',
        { institution: '', degree: '', start_date: '', end_date: '', is_current: false, location: '', details: '' },
        (it) =>
          h(
            'div',
            { class: 'cv-card-form-stack' },
            h(
              'div',
              { class: 'cv-row-2col' },
              makeTextField(tr('Carrera / Título', 'Degree'), it.degree, (v) => { it.degree = v; }, { placeholder: 'Ej. Lic. en Administración', maxLen: 160 }),
              makeTextField(tr('Institución', 'Institution'), it.institution, (v) => { it.institution = v; }, { placeholder: 'Ej. Universidad Nacional', maxLen: 140 })
            ),
            h(
              'div',
              { class: 'cv-row-exp-dates' },
              makeTextField(tr('Ubicación', 'Location'), it.location, (v) => { it.location = v; }, { placeholder: 'Buenos Aires', maxLen: 100 }),
              makeTextField(tr('Inicio', 'Start'), it.start_date, (v) => { it.start_date = v; }, { placeholder: '2020', maxLen: 32 }),
              makeTextField(tr('Fin', 'End'), it.is_current ? tr('En curso', 'Ongoing') : it.end_date, (v) => { it.end_date = v; }, { placeholder: '2025', maxLen: 32, disabled: Boolean(it.is_current) }),
              h(
                'label',
                { class: 'cv-current-check' },
                h('input', {
                  type: 'checkbox',
                  checked: Boolean(it.is_current),
                  onChange: (e) => {
                    it.is_current = e.target.checked;
                    if (it.is_current) it.end_date = '';
                    schedulePersistCvStudio(cvs);
                    renderAll();
                  },
                }),
                h('span', null, tr('En curso', 'Ongoing'))
              )
            ),
            makeTextField(tr('Detalles (promedio, menciones, tesis)', 'Details'), it.details, (v) => { it.details = v; }, { textarea: true, rows: 2, fullWidth: true, maxLen: 1200 })
          ),
        tr('+ Agregar educación', '+ Add education'),
        { sortableByDate: true }
      );
    } else if (_activeEditorTab === 'projects') {
      renderBankListEditor(
        'projects',
        { name: '', role: '', date: '', is_current: false, url: '', description: '' },
        (it) =>
          h(
            'div',
            { class: 'cv-card-form-stack' },
            h(
              'div',
              { class: 'cv-row-2col' },
              makeTextField(tr('Nombre del proyecto', 'Project name'), it.name, (v) => { it.name = v; }, { placeholder: 'Ej. Rediseño de procesos / Portal interno', maxLen: 160 }),
              makeTextField(tr('Rol / Contexto', 'Role / Context'), it.role, (v) => { it.role = v; }, { placeholder: 'Líder de proyecto', maxLen: 120 })
            ),
            h(
              'div',
              { class: 'cv-row-exp-dates' },
              makeTextField(tr('URL / Enlace (opcional)', 'URL (optional)'), it.url, (v) => { it.url = v; }, { placeholder: 'portfolio.ejemplo.com', maxLen: 300 }),
              makeTextField(tr('Fecha / Año', 'Date / Year'), it.is_current ? tr('Actualidad', 'Present') : it.date, (v) => { it.date = v; }, { placeholder: '2026', maxLen: 40, disabled: Boolean(it.is_current) }),
              h('div'),
              h(
                'label',
                { class: 'cv-current-check' },
                h('input', {
                  type: 'checkbox',
                  checked: Boolean(it.is_current),
                  onChange: (e) => {
                    it.is_current = e.target.checked;
                    if (it.is_current) it.date = '';
                    schedulePersistCvStudio(cvs);
                    renderAll();
                  },
                }),
                h('span', null, tr('Actualidad', 'Current'))
              )
            ),
            makeTextField(tr('Descripción / Impacto (1 línea por viñeta)', 'Description / Impact'), it.description, (v) => { it.description = v; }, { textarea: true, rows: 3, fullWidth: true, maxLen: 1600 })
          ),
        tr('+ Agregar proyecto', '+ Add project'),
        {
          sortableByDate: true,
          extraTopBtn: h(
            'button',
            { type: 'button', class: 'vnext-pill-btn', 'data-cv-import-goals': '1', onClick: () => openImportFromGoalsModal() },
            tr('Importar desde Mapa de Objetivos', 'Import from Objective Map')
          ),
        }
      );
    } else if (_activeEditorTab === 'certifications') {
      renderBankListEditor(
        'certifications',
        { name: '', issuer: '', date: '', credential: '' },
        (it) =>
          h(
            'div',
            { class: 'cv-row-2col' },
            makeTextField(tr('Curso / Certificación', 'Course / Certification'), it.name, (v) => { it.name = v; }, { placeholder: 'Ej. Gestión de Proyectos / Cloud', maxLen: 160 }),
            makeTextField(tr('Institución', 'Issuer'), it.issuer, (v) => { it.issuer = v; }, { placeholder: 'Coursera / Universidad / AWS', maxLen: 120 }),
            makeTextField(tr('Año / Fecha', 'Date'), it.date, (v) => { it.date = v; }, { placeholder: '2025', maxLen: 40 }),
            makeTextField(tr('Credencial / ID (opcional)', 'Credential ID'), it.credential, (v) => { it.credential = v; }, { maxLen: 200 })
          ),
        tr('+ Agregar curso', '+ Add course'),
        { sortableByDate: true }
      );
    } else if (_activeEditorTab === 'skills') {
      renderBankListEditor(
        'skills',
        { category: 'Habilidades técnicas', items: '' },
        (it) =>
          h(
            'div',
            { class: 'cv-row-2col' },
            makeTextField(tr('Grupo / Categoría', 'Category'), it.category, (v) => { it.category = v; }, { placeholder: 'Técnicas / Profesionales', maxLen: 80 }),
            makeTextField(tr('Habilidades (separadas por coma)', 'Skills (comma-separated)'), it.items, (v) => { it.items = v; }, { placeholder: 'Análisis de datos, Negociación, Excel avanzado', maxLen: 600 })
          ),
        tr('+ Agregar grupo de habilidades', '+ Add skill group')
      );
      renderBankListEditor(
        'languages',
        { name: '', level: '' },
        (it) =>
          h(
            'div',
            { class: 'cv-row-2col' },
            makeTextField(tr('Idioma', 'Language'), it.name, (v) => { it.name = v; }, { placeholder: 'Ej. Inglés', maxLen: 60 }),
            makeTextField(tr('Nivel', 'Level'), it.level, (v) => { it.level = v; }, { placeholder: 'Ej. C1 Avanzado / Nativo', maxLen: 60 })
          ),
        tr('+ Agregar idioma', '+ Add language')
      );
    } else if (_activeEditorTab === 'design') {
      const order = ver.section_order || [...DEFAULT_SECTION_ORDER];
      const moveSec = (idx, delta) => {
        const nextIdx = idx + delta;
        if (nextIdx < 0 || nextIdx >= order.length) return;
        const copy = [...order];
        const [moved] = copy.splice(idx, 1);
        copy.splice(nextIdx, 0, moved);
        ver.section_order = copy;
        schedulePersistCvStudio(cvs);
        renderAll();
      };

      const isTwoCol = ver.template === 'modern_editorial' || ver.template === 'executive_two_col';

      editorBody.append(
        h(
          'div',
          { class: 'sec-panel-box' },
          h('strong', null, tr('Ubicación de fechas y lugar en la hoja', 'Date & location format')),
          h(
            'div',
            { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
            ...DATE_LAYOUT_OPTIONS.map((dl) =>
              h(
                'button',
                {
                  type: 'button',
                  class: `vnext-pill-btn ${(ver.date_layout || 'inline') === dl.id ? 'is-accent' : ''}`,
                  'data-cv-date-layout': dl.id,
                  onClick: () => {
                    ver.date_layout = dl.id;
                    schedulePersistCvStudio(cvs);
                    renderAll();
                  },
                },
                tr(dl.labelEs, dl.labelEn)
              )
            )
          )
        ),
        h(
          'div',
          { class: 'sec-panel-box' },
          h('strong', null, tr('Orden y columna de secciones', 'Section order & column')),
          ...order.map((secId, idx) => {
            const curCol = (ver.column_map && ver.column_map[secId]) || DEFAULT_COLUMN_MAP[secId] || 'left';
            return h(
              'div',
              { class: 'sec-audit-row', 'data-cv-order-sec': secId },
              h('strong', { style: { fontSize: '12.5px' } }, `${idx + 1}. ${tr(SECTION_LABELS[secId]?.es || secId, SECTION_LABELS[secId]?.en || secId)}`),
              h(
                'div',
                { style: { display: 'inline-flex', gap: '6px', alignItems: 'center' } },
                isTwoCol
                  ? h(
                      'button',
                      {
                        type: 'button',
                        class: 'vnext-pill-btn',
                        'data-cv-col-toggle': secId,
                        title: tr('Cambiar entre columna izquierda y derecha', 'Toggle left/right column'),
                        onClick: () => {
                          ver.column_map = { ...DEFAULT_COLUMN_MAP, ...(ver.column_map || {}) };
                          ver.column_map[secId] = curCol === 'left' ? 'right' : 'left';
                          schedulePersistCvStudio(cvs);
                          renderAll();
                        },
                      },
                      curCol === 'left' ? tr('Col: Izq', 'Col: Left') : tr('Col: Der', 'Col: Right')
                    )
                  : null,
                h('button', { type: 'button', class: 'vnext-pill-btn', disabled: idx === 0, onClick: () => moveSec(idx, -1) }, '↑'),
                h('button', { type: 'button', class: 'vnext-pill-btn', disabled: idx === order.length - 1, onClick: () => moveSec(idx, 1) }, '↓')
              )
            );
          })
        ),
        h(
          'div',
          { class: 'sec-panel-box' },
          h('strong', null, tr('Color de acento y visibilidad', 'Accent color & visibility')),
          h(
            'div',
            { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' } },
            ...ACCENT_PRESETS.map((ac) =>
              h(
                'button',
                {
                  type: 'button',
                  class: `vnext-pill-btn ${ver.accent_color === ac.hex ? 'is-accent' : ''}`,
                  'data-cv-accent-preset': ac.hex,
                  onClick: () => {
                    ver.accent_color = ac.hex;
                    schedulePersistCvStudio(cvs);
                    renderAll();
                  },
                },
                h('span', { class: 'cv-swatch-dot', style: { background: ac.hex } }),
                h('span', null, tr(ac.labelEs, ac.labelEn))
              )
            ),
            h(
              'label',
              { class: 'vnext-pill-btn', style: { cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px' } },
              h('span', null, tr('Personalizado', 'Custom')),
              h('input', {
                type: 'color',
                'data-cv-color-picker': '1',
                value: /^#[0-9A-F]{6}$/i.test(ver.accent_color || '') ? ver.accent_color : '#111827',
                style: { width: '22px', height: '22px', border: 'none', background: 'transparent', cursor: 'pointer', padding: '0' },
                onInput: (e) => {
                  ver.accent_color = e.target.value;
                  schedulePersistCvStudio(cvs);
                  paintA4Preview();
                },
              })
            ),
            h(
              'button',
              {
                type: 'button',
                class: `vnext-pill-btn ${ver.show_location !== false ? 'is-accent' : ''}`,
                onClick: () => {
                  ver.show_location = ver.show_location === false;
                  schedulePersistCvStudio(cvs);
                  renderAll();
                },
              },
              ver.show_location !== false ? tr('Ubicación: Visible', 'Location: Shown') : tr('Ubicación: Oculta', 'Location: Hidden')
            )
          ),
          makeTextField(tr('Titular personalizado solo para esta versión (opcional)', 'Custom headline for this version only'), ver.custom_headline, (v) => { ver.custom_headline = v; }, { placeholder: mp.headline || '', fullWidth: true }),
          makeTextField(tr('Resumen personalizado solo para esta versión (opcional)', 'Custom summary for this version only'), ver.custom_summary, (v) => { ver.custom_summary = v; }, { textarea: true, rows: 3, maxLen: 2000, placeholder: mp.summary || '', fullWidth: true })
        )
      );
    }

    const leftPanel = h('section', { class: 'vnext-card cv-editor-panel', 'data-tour': 'growth.cv.editor' }, editorTabBar, editorBody);

    const zoomBtns = [
      { id: '75', label: '75%' },
      { id: 'fit', label: tr('Ajustar', 'Fit') },
      { id: '100', label: '100%' },
    ];
    const rightPanel = h(
      'section',
      { class: 'vnext-card cv-preview-panel', 'data-tour': 'growth.cv.preview' },
      h(
        'div',
        { class: 'sec-row', style: { marginBottom: '10px' } },
        h('strong', { style: { fontSize: '13.5px' } }, tr('Vista Previa A4 en vivo', 'Live A4 Preview')),
        h(
          'div',
          { style: { display: 'inline-flex', gap: '6px' } },
          ...zoomBtns.map((z) =>
            h(
              'button',
              {
                type: 'button',
                class: `vnext-pill-btn ${_previewZoom === z.id ? 'is-accent' : ''}`,
                'data-cv-zoom': z.id,
                onClick: () => {
                  _previewZoom = z.id;
                  renderAll();
                },
              },
              z.label
            )
          )
        )
      ),
      previewHost
    );

    shell.append(topBar, h('div', { class: 'cv-split-grid' }, leftPanel, rightPanel));
    paintA4Preview();
  };

  renderAll();
}

/**
 * Puente Estudiante / Mapa de Objetivos -> CV Studio:
 * Abre un modal pre-llenado para promover una práctica profesional, horas extracurriculares
 * o un nodo completado de objetivos directamente al Banco Maestro de CV Studio.
 */
export function openPromoteToCvModal({
  defaultSection = 'experience',
  prefill = {},
  onPromoted = null,
} = {}) {
  const validSections = ['experience', 'projects', 'certifications', 'education'];
  let activeSec = validSections.includes(defaultSection) ? defaultSection : 'experience';

  const secSelect = h(
    'select',
    { class: 'input', 'data-promote-cv-section': '1' },
    h('option', { value: 'experience' }, tr('Experiencia / Práctica Profesional', 'Experience / Internship')),
    h('option', { value: 'projects' }, tr('Proyecto / Logro de Objetivo', 'Project / Goal Achievement')),
    h('option', { value: 'certifications' }, tr('Curso / Certificado / Extracurricular', 'Certification / Extracurricular')),
    h('option', { value: 'education' }, tr('Educación / Formación', 'Education'))
  );
  secSelect.value = activeSec;

  const titleInput = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '160',
    value: String(prefill.title || prefill.role || prefill.name || '').trim(),
    placeholder: tr('Ej: Practicante de Ingeniería, Proyecto Apex...', 'e.g. Engineering Intern, Project...'),
    'data-promote-cv-title': '1',
  });
  const orgInput = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '140',
    value: String(prefill.org || prefill.company || prefill.institution || prefill.issuer || '').trim(),
    placeholder: tr('Empresa, Facultad o Institución', 'Company, University or Issuer'),
  });
  const dateInput = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '40',
    value: String(prefill.date || prefill.start_date || new Date().toISOString().slice(0, 7)).trim(),
    placeholder: tr('Ej: 2026-03 o Mar 2026', 'e.g. 2026-03'),
  });
  const detailsInput = h('textarea', {
    class: 'input',
    rows: '4',
    maxlength: '1600',
    placeholder: tr('Logros medibles, horas cumplidas o tareas clave...', 'Measurable outcomes, hours logged or key highlights...'),
  });
  detailsInput.value = String(prefill.details || prefill.description || prefill.bullets || '').trim();

  const submit = async () => {
    const sec = secSelect.value;
    const titleVal = String(titleInput.value || '').trim();
    if (!titleVal) {
      showToast(tr('Completá el título o rol para guardarlo en tu CV.', 'Enter a title or role to save to your CV.'), 'warning');
      titleInput.focus();
      return;
    }
    const orgVal = String(orgInput.value || '').trim();
    const dateVal = String(dateInput.value || '').trim();
    const detVal = String(detailsInput.value || '').trim();

    try {
      const cvs = ensureClientCvStudio();
      const mp = cvs.master_profile;
      const newId = newLocalId(sec.slice(0, 3));

      let created = null;
      if (sec === 'experience') {
        created = { id: newId, role: titleVal, company: orgVal, start_date: dateVal, end_date: '', is_current: false, location: '', bullets: detVal };
      } else if (sec === 'education') {
        created = { id: newId, degree: titleVal, institution: orgVal, start_date: dateVal, end_date: '', is_current: false, location: '', details: detVal };
      } else if (sec === 'certifications') {
        created = { id: newId, name: titleVal, issuer: orgVal, date: dateVal, credential: detVal.slice(0, 200) };
      } else {
        created = { id: newId, name: titleVal, role: orgVal, date: dateVal, is_current: false, url: '', description: detVal };
      }

      const existingItems = Array.isArray(mp[sec]) ? mp[sec] : [];
      mp[sec] = [created, ...existingItems];
      const activeVer = cvs.versions.find((v) => v.id === cvs.active_version_id) || cvs.versions[0];
      if (activeVer) {
        activeVer.selected_ids = activeVer.selected_ids || {};
        const prevIds = Array.isArray(activeVer.selected_ids[sec])
          ? activeVer.selected_ids[sec]
          : existingItems.map((it) => it?.id).filter(Boolean);
        activeVer.selected_ids[sec] = [newId, ...prevIds];
        activeVer.updated_at = new Date().toISOString().slice(0, 19);
      }

      await dispatchAction('cv.save', { cv_studio: cvs }, { recordUndo: true });
      closeModal();
      showToast(tr('✓ Promovido al Banco Maestro de CV Studio.', '✓ Promoted to CV Studio Master Bank.'), 'success', 2600);
      if (typeof onPromoted === 'function') onPromoted(created, sec);
    } catch (err) {
      showToast(err?.message || tr('No se pudo guardar en CV Studio.', 'Could not save to CV Studio.'), 'error');
    }
  };

  openModal({
    title: tr('Promover al CV Studio', 'Promote to CV Studio'),
    width: '620px',
    body: h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '12px' }, 'data-promote-cv-modal': '1' },
      h(
        'div',
        { class: 'apex-form-grid-2' },
        h('label', { class: 'field-group' }, h('span', { class: 'field-label' }, tr('Sección destino en CV', 'Target CV section')), secSelect),
        h('label', { class: 'field-group' }, h('span', { class: 'field-label' }, tr('Fecha / Período', 'Date / Period')), dateInput),
        h('label', { class: 'field-group' }, h('span', { class: 'field-label' }, tr('Rol / Título / Logro *', 'Role / Title / Achievement *')), titleInput),
        h('label', { class: 'field-group' }, h('span', { class: 'field-label' }, tr('Empresa / Facultad / Institución', 'Company / University / Issuer')), orgInput)
      ),
      h(
        'label',
        { class: 'field-group' },
        h('span', { class: 'field-label' }, tr('Descripción / Puntos clave', 'Description / Highlights')),
        detailsInput,
        h('span', { class: 'apex-inline-hint' }, tr('Se guardará en tu Banco Maestro y se activará en tu versión de CV actual.', 'Saved to your Master Bank and enabled in your active CV version.'))
      )
    ),
    footer: [
      h('button', { type: 'button', class: 'btn btn-ghost', onClick: () => closeModal() }, trTextLocal('Cancelar', 'Cancel')),
      h('button', { type: 'button', class: 'btn btn-primary', 'data-promote-cv-submit': '1', onClick: () => void submit() }, tr('Guardar en CV Studio', 'Save to CV Studio')),
    ],
  });
}

function trTextLocal(es, en) {
  return tr(es, en);
}
