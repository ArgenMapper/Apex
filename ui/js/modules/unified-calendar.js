/**
 * APEX vNext — Calendario Unificado (Overlay / Modal inspirado en MarketVista Calendar)
 * - Fuente única de eventos para el Hub Bento y el Calendario expandido.
 * - 6 capas activables por color con persistencia:
 *   Finanzas · Personal y Estudio · Contactos · Bóveda y Garantías · Entretenimiento · Feriados.
 * - Apertura contextual inteligente (desde Finanzas, Desarrollo o Hub).
 * - Absorbe el Radar de 30 días en "Próximos eventos / Radar" debajo de las capas.
 * - 100% offline-first, sin crear un 6.º módulo ni pestañas en el Hub.
 */

import { clear, h } from '../dom.js';
import { formatCents, getAppLanguage, store } from '../state.js';
import { lucideIcon } from '../components/capsule-list.js';
import {
  ARGENTINA_HOLIDAYS_2026_2027,
  formatRecurringScheduleLabel,
  listRecurringDatesForYm,
  resolveObligationDueDateForYm,
  todayIsoDate,
} from './finances/calendar-math.js';
import { computeUnifiedRadarEvents } from './radar.js';
import { openContactsDrawer } from '../components/contacts-drawer.js';
import { loadMediaTrackerItems } from './atlas.js';

const trText = (es, en) => (getAppLanguage() === 'en' ? en : es);

const LAYERS_STORAGE_KEY = 'apex_unified_calendar_layers_v1';

export const CALENDAR_LAYERS = Object.freeze([
  { id: 'finance', label: 'Finanzas', labelEn: 'Finances', color: '#10B981' },
  { id: 'personal', label: 'Personal y Estudio', labelEn: 'Personal & Study', color: '#8B5CF6' },
  { id: 'contacts', label: 'Contactos', labelEn: 'Contacts', color: '#38BDF8' },
  { id: 'vault', label: 'Bóveda y Garantías', labelEn: 'Vault & Warranties', color: '#F59E0B' },
  { id: 'entertainment', label: 'Entretenimiento', labelEn: 'Entertainment', color: '#F97316' },
  { id: 'holidays', label: 'Feriados', labelEn: 'Holidays', color: '#EC4899' },
]);

const LAYER_MAP = new Map(CALENDAR_LAYERS.map((l) => [l.id, l]));

const AR_HOLIDAY_NAMES = Object.freeze({
  '01-01': 'Año Nuevo',
  '02-16': 'Carnaval',
  '02-17': 'Carnaval',
  '02-08': 'Carnaval',
  '02-09': 'Carnaval',
  '03-24': 'Día Nacional de la Memoria',
  '04-02': 'Día del Veterano y Caídos en Malvinas',
  '04-03': 'Viernes Santo',
  '03-26': 'Viernes Santo',
  '05-01': 'Día del Trabajador',
  '05-25': 'Día de la Revolución de Mayo',
  '06-15': 'Paso a la Inmortalidad de Güemes',
  '06-20': 'Paso a la Inmortalidad de Belgrano',
  '07-09': 'Día de la Independencia',
  '08-17': 'Paso a la Inmortalidad de San Martín',
  '10-12': 'Día del Respeto a la Diversidad Cultural',
  '11-23': 'Día de la Soberanía Nacional',
  '12-08': 'Inmaculada Concepción de María',
  '12-25': 'Navidad',
});

const DEFAULT_FALLBACK_HOLIDAYS = Object.freeze([
  '2026-01-01', '2026-02-16', '2026-02-17', '2026-03-24', '2026-04-02', '2026-04-03',
  '2026-05-01', '2026-05-25', '2026-06-15', '2026-06-20', '2026-07-09', '2026-08-17',
  '2026-10-12', '2026-11-23', '2026-12-08', '2026-12-25',
  '2027-01-01', '2027-02-08', '2027-02-09', '2027-03-24', '2027-03-26', '2027-04-02',
  '2027-05-01', '2027-05-25', '2027-06-20', '2027-07-09', '2027-08-16', '2027-10-11',
  '2027-11-22', '2027-12-08', '2027-12-25',
]);

const MONTH_NAMES_ES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];
const MONTH_NAMES_EN = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const WEEKDAYS_SHORT_ES = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const WEEKDAYS_SHORT_EN = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

let _activeModalRoot = null;
let _escListener = null;

function safeInt(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : fallback;
}

function pad2(n) {
  return String(Math.max(0, Math.trunc(Number(n) || 0))).padStart(2, '0');
}

function toIsoDate(dt) {
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
}

function parseIsoDate(raw) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(raw || '').trim());
  if (!m) return null;
  const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(dt.getTime()) ? null : dt;
}

function diffDaysIso(targetIso, refIso = todayIsoDate()) {
  const a = parseIsoDate(targetIso);
  const b = parseIsoDate(refIso);
  if (!a || !b) return 0;
  return Math.round((a.getTime() - b.getTime()) / 86400000);
}

function addDays(dt, delta) {
  return new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + delta);
}

function clampDay(year, month1, day) {
  const last = new Date(year, month1, 0).getDate();
  return Math.max(1, Math.min(last, safeInt(day, 1)));
}

export function getPersistedCalendarLayers() {
  const defaults = {};
  for (const l of CALENDAR_LAYERS) defaults[l.id] = true;
  try {
    const raw = window.localStorage?.getItem(LAYERS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      for (const l of CALENDAR_LAYERS) {
        if (typeof parsed[l.id] === 'boolean') defaults[l.id] = parsed[l.id];
      }
    }
  } catch {
    // ignore
  }
  return defaults;
}

export function setPersistedCalendarLayers(map) {
  const clean = {};
  for (const l of CALENDAR_LAYERS) {
    clean[l.id] = Boolean(map?.[l.id]);
  }
  try {
    window.localStorage?.setItem(LAYERS_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // ignore
  }
  return clean;
}

function resolveBirthdayIsoForYear(rawDate, year) {
  const s = String(rawDate || '').trim();
  if (!s) return null;
  let mo = 0;
  let dy = 0;
  const mIso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  const mDm = /^(\d{1,2})\/(\d{1,2})/.exec(s);
  if (mIso) {
    mo = Number(mIso[2]);
    dy = Number(mIso[3]);
  } else if (mDm) {
    dy = Number(mDm[1]);
    mo = Number(mDm[2]);
  } else {
    return null;
  }
  if (mo < 1 || mo > 12 || dy < 1 || dy > 31) return null;
  return `${year}-${pad2(mo)}-${pad2(clampDay(year, mo, dy))}`;
}

function listYearMonthsInRange(startIso, endIso) {
  const a = parseIsoDate(startIso);
  const b = parseIsoDate(endIso);
  if (!a || !b) return [];
  const out = [];
  let y = a.getFullYear();
  let m = a.getMonth() + 1;
  const endY = b.getFullYear();
  const endM = b.getMonth() + 1;
  let guard = 0;
  while ((y < endY || (y === endY && m <= endM)) && guard < 24) {
    out.push({ year: y, month: m, ym: `${y}-${pad2(m)}` });
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
    guard += 1;
  }
  return out;
}

/**
 * Fuente unificada de eventos de todo Apex para el rango [startIso, endIso].
 * Alimenta tanto al Calendario Unificado como al bloque compacto de Agenda del Hub Bento.
 */
export function collectUnifiedCalendarEvents(
  commandState = store.commandState,
  {
    startIso = null,
    endIso = null,
    activeLayers = null,
  } = {}
) {
  const cs = commandState || {};
  const tr = cs.treasury || {};
  const todayIso = todayIsoDate();
  const todayDt = parseIsoDate(todayIso) || new Date();
  const rangeStart = startIso || toIsoDate(addDays(todayDt, -7));
  const rangeEnd = endIso || toIsoDate(addDays(todayDt, 35));
  const layers = activeLayers || getPersistedCalendarLayers();
  const yms = listYearMonthsInRange(rangeStart, rangeEnd);
  const years = [...new Set(yms.map((x) => x.year))];

  const events = [];
  const seen = new Set();

  const pushEvent = (ev) => {
    if (!ev || !ev.dateIso || !layers[ev.layer]) return;
    if (ev.dateIso < rangeStart || ev.dateIso > rangeEnd) return;
    const dedupe = `${ev.layer}|${ev.dateIso}|${ev.id}`;
    if (seen.has(dedupe)) return;
    seen.add(dedupe);
    const layerMeta = LAYER_MAP.get(ev.layer) || CALENDAR_LAYERS[0];
    events.push({
      ...ev,
      color: ev.color || layerMeta.color,
      layerLabel: trText(layerMeta.label, layerMeta.labelEn),
      daysLeft: diffDaysIso(ev.dateIso, todayIso),
    });
  };

  // --------------------------------------------------------------------------
  // 1. CAPA FINANZAS: obligaciones, ventana 7 días por confirmar, fijos, cobros, cuotas y préstamos
  // --------------------------------------------------------------------------
  if (layers.finance) {
    const obligations = Array.isArray(tr.obligations) ? tr.obligations : [];
    for (const ob of obligations) {
      if (!ob || ob.deleted_at || ob.active === false) continue;
      for (const { ym } of yms) {
        if (ob.terminated_after_ym && ym > String(ob.terminated_after_ym)) continue;
        let dueIso = '';
        try {
          dueIso = resolveObligationDueDateForYm(ob, ym);
        } catch {
          dueIso = '';
        }
        if (!dueIso) {
          const [yy, mm] = ym.split('-').map(Number);
          dueIso = `${ym}-${pad2(clampDay(yy, mm, ob.due_day || 10))}`;
        }
        const dl = diffDaysIso(dueIso, todayIso);
        const isPaid = ob.status === 'paid' && String(ob.paid_ym || '') === ym;
        const graceDays =
          ob.grace_days === undefined || ob.grace_days === null || ob.grace_days === ''
            ? 3
            : Math.max(0, Math.min(30, safeInt(ob.grace_days, 3)));
        const inGrace = !isPaid && dl < 0 && graceDays > 0 && Math.abs(dl) <= graceDays;
        const pendingConfirm = !isPaid && dl >= 0 && dl <= 7;
        pushEvent({
          id: `ob:${ob.id}:${ym}`,
          layer: 'finance',
          kind: pendingConfirm ? 'finance_confirm_window' : 'obligation',
          title: String(ob.name || ob.title || trText('Servicio / Pago fijo', 'Fixed bill')),
          subtitle: isPaid
            ? trText('Pagado este mes', 'Paid this month')
            : inGrace
              ? trText(`En período de gracia (${graceDays - Math.abs(dl)}d rest.)`, `Grace period (${graceDays - Math.abs(dl)}d left)`)
              : pendingConfirm
                ? trText('Por confirmar (ventana 7d)', 'Confirm window (7d)')
                : trText('Vencimiento fijo', 'Fixed due date'),
          dateIso: dueIso,
          amountCents: Math.max(0, safeInt(ob.amount_cents, 0)),
          isPaid,
          inGrace,
          pendingConfirm,
          targetApp: 'finance',
          targetView: 'obligations',
        });
      }
    }

    const recurring = Array.isArray(tr.recurring_items) ? tr.recurring_items : [];
    for (const rec of recurring) {
      if (!rec || rec.deleted_at || rec.active === false) continue;
      const isIncome = rec.kind === 'income';
      const schedLbl = formatRecurringScheduleLabel(rec);
      for (const { year, month, ym } of yms) {
        let occDates = [];
        try {
          occDates = listRecurringDatesForYm(rec, ym);
        } catch {
          occDates = [];
        }
        if (occDates.length === 0 && !['bimonthly', 'quarterly', 'yearly'].includes(rec.schedule_type)) {
          occDates = [`${ym}-${pad2(clampDay(year, month, rec.day_of_month || rec.due_day || 1))}`];
        }
        for (const dueIso of occDates) {
          pushEvent({
            id: `rec:${rec.id}:${dueIso}`,
            layer: 'finance',
            kind: isIncome ? 'payday' : 'recurring',
            title: String(rec.title || rec.name || rec.concept || (isIncome ? trText('Cobro / Sueldo', 'Payday') : trText('Gasto recurrente', 'Recurring'))),
            subtitle: `${isIncome ? trText('Ingreso fijo', 'Fixed income') : trText('Gasto fijo', 'Fixed expense')} · ${schedLbl}`,
            dateIso: dueIso,
            amountCents: Math.max(0, safeInt(rec.amount_cents, 0)),
            isIncome,
            targetApp: 'finance',
            targetView: isIncome ? 'wallet' : 'recurring',
          });
        }
      }
    }

    const installments = Array.isArray(tr.installments) ? tr.installments : [];
    for (const inst of installments) {
      if (!inst || inst.deleted_at) continue;
      const totalC = safeInt(inst.total_cuotas, 0);
      const paidC = safeInt(inst.paid_cuotas, 0);
      if (totalC > 0 && paidC >= totalC) continue;
      for (const { year, month, ym } of yms) {
        const dueIso = `${ym}-${pad2(clampDay(year, month, inst.due_day || 10))}`;
        pushEvent({
          id: `inst:${inst.id}:${ym}`,
          layer: 'finance',
          kind: 'installment',
          title: `${inst.title || inst.name || trText('Cuota', 'Installment')} (${paidC + 1}/${totalC || '?'})`,
          subtitle: trText('Cuota pendiente', 'Pending installment'),
          dateIso: dueIso,
          amountCents: Math.max(0, safeInt(inst.cuota_cents, 0)),
          targetApp: 'finance',
          targetView: 'obligations',
        });
      }
    }

    const loans = Array.isArray(tr.loans) ? tr.loans : [];
    for (const ln of loans) {
      if (!ln || ln.status === 'paid' || ln.deleted_at) continue;
      for (const { year, month, ym } of yms) {
        const dueIso = `${ym}-${pad2(clampDay(year, month, ln.due_day || 10))}`;
        pushEvent({
          id: `loan:${ln.id}:${ym}`,
          layer: 'finance',
          kind: 'loan',
          title: String(ln.title || ln.lender || trText('Cuota de préstamo', 'Loan installment')),
          subtitle: trText('Préstamo activo', 'Active loan'),
          dateIso: dueIso,
          amountCents: Math.max(0, safeInt(ln.installment_cents || ln.remaining_cents, 0)),
          targetApp: 'finance',
          targetView: 'obligations',
        });
      }
    }
  }

  // --------------------------------------------------------------------------
  // 2. CAPA PERSONAL Y ESTUDIO: tareas con fecha, bloques de Timeline y horario cursada/prácticas
  // --------------------------------------------------------------------------
  if (layers.personal) {
    const tasks = Array.isArray(cs.tasks) ? cs.tasks : [];
    for (const tk of tasks) {
      if (!tk || tk.deleted_at || tk.category === 'habit') continue;
      const done = Boolean(tk.completed || tk.completed_cycle);
      const rawDue = String(tk.due_date || '').slice(0, 10);
      const dateIso = /^\d{4}-\d{2}-\d{2}$/.test(rawDue)
        ? rawDue
        : tk.category === 'daily' && !done
          ? todayIso
          : '';
      if (!dateIso) continue;
      pushEvent({
        id: `task:${tk.id}`,
        layer: 'personal',
        kind: 'task',
        title: String(tk.title || trText('Tarea', 'Task')),
        subtitle: done
          ? trText('Completada', 'Completed')
          : tk.start_time
            ? `${tk.start_time}${tk.end_time ? ` – ${tk.end_time}` : ''}`
            : trText('Tarea / Estudio', 'Task / Study'),
        dateIso,
        timeLabel: tk.start_time || '',
        isCompleted: done,
        targetApp: 'growth',
        targetView: 'command',
      });
    }

    // Bloques de Timeline / horarios de cursada o prácticas guardados en commandState o localStorage
    const timelineBlocks = [
      ...(Array.isArray(cs.timeline_blocks) ? cs.timeline_blocks : []),
      ...(Array.isArray(cs.growth_timeline?.blocks) ? cs.growth_timeline.blocks : []),
      ...(Array.isArray(cs.schedule_blocks) ? cs.schedule_blocks : []),
    ];
    for (const blk of timelineBlocks) {
      if (!blk || blk.deleted_at) continue;
      const dIso = String(blk.date || blk.date_iso || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dIso)) continue;
      pushEvent({
        id: `tl:${blk.id || blk.title}:${dIso}`,
        layer: 'personal',
        kind: 'timeline_block',
        title: String(blk.title || blk.label || trText('Bloque de estudio', 'Study block')),
        subtitle: blk.start_time ? `${blk.start_time}${blk.end_time ? ` – ${blk.end_time}` : ''}` : trText('Bloque Timeline', 'Timeline block'),
        dateIso: dIso,
        timeLabel: blk.start_time || '',
        targetApp: 'growth',
        targetView: 'command',
      });
    }

    // Horarios recurrentes de cursada/prácticas en localStorage (si el usuario cargó en Timeline/Estudio)
    try {
      const rawSched = window.localStorage?.getItem('apex_study_schedule_v1');
      if (rawSched) {
        const parsed = JSON.parse(rawSched);
        if (Array.isArray(parsed)) {
          const startDt = parseIsoDate(rangeStart) || todayDt;
          const endDt = parseIsoDate(rangeEnd) || addDays(todayDt, 31);
          for (let cur = new Date(startDt); cur <= endDt; cur = addDays(cur, 1)) {
            const dowMon0 = (cur.getDay() + 6) % 7;
            const dIso = toIsoDate(cur);
            for (const item of parsed) {
              if (!item || Number(item.weekday) !== dowMon0) continue;
              pushEvent({
                id: `study:${item.id || item.title}:${dIso}`,
                layer: 'personal',
                kind: 'study_class',
                title: String(item.title || trText('Cursada / Práctica', 'Class / Practice')),
                subtitle: item.time ? String(item.time) : trText('Horario académico', 'Study schedule'),
                dateIso: dIso,
                timeLabel: String(item.time || ''),
                targetApp: 'growth',
                targetView: 'command',
              });
            }
          }
        }
      }
    } catch {
      // ignore
    }
  }

  // --------------------------------------------------------------------------
  // 3. CAPA CONTACTOS: cumpleaños y alertas de préstamos de juegos / bienes
  // --------------------------------------------------------------------------
  if (layers.contacts) {
    const contacts = Array.isArray(cs.contacts) ? cs.contacts : [];
    for (const c of contacts) {
      if (!c || c.deleted_at || !c.birthday) continue;
      for (const yr of years) {
        const bIso = resolveBirthdayIsoForYear(c.birthday, yr);
        if (!bIso) continue;
        pushEvent({
          id: `bday:${c.id}:${yr}`,
          layer: 'contacts',
          kind: 'birthday',
          title: `🎂 ${trText('Cumpleaños de', 'Birthday:')} ${c.name}`,
          subtitle: c.group || trText('Contacto', 'Contact'),
          dateIso: bIso,
          contactId: c.id,
          targetApp: 'contacts_drawer',
        });
      }
    }

    // Préstamos activos en Juegos de Mesa y Bienes/Colección
    const bgItems = Array.isArray(cs.board_games?.items) ? cs.board_games.items : [];
    for (const bg of bgItems) {
      if (!bg || !bg.lent_to_name && !bg.loaned_to && !bg.lent_contact_id) continue;
      const dIso = String(bg.lent_return_date || bg.return_date || bg.lent_at || todayIso).slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dIso)) continue;
      pushEvent({
        id: `bgloan:${bg.id}`,
        layer: 'contacts',
        kind: 'loan_alert',
        title: `${trText('Préstamo:', 'Lent:')} ${bg.name || bg.title || trText('Juego', 'Game')}`,
        subtitle: `${trText('A', 'To')} ${bg.lent_to_name || bg.loaned_to || trText('Amigo', 'Friend')}`,
        dateIso: dIso,
        contactId: bg.lent_contact_id || null,
        targetApp: 'contacts_drawer',
      });
    }

    const stockItems = Array.isArray(tr.stock_inventory?.items) ? tr.stock_inventory.items : [];
    for (const stItem of stockItems) {
      if (!stItem || (!stItem.loaned_to && !stItem.lent_to_contact_id)) continue;
      const dIso = String(stItem.loan_return_date || stItem.loaned_at || todayIso).slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dIso)) continue;
      pushEvent({
        id: `stkloan:${stItem.id}`,
        layer: 'contacts',
        kind: 'loan_alert',
        title: `${trText('Bien prestado:', 'Lent item:')} ${stItem.name || trText('Artículo', 'Item')}`,
        subtitle: `${trText('A', 'To')} ${stItem.loaned_to || trText('Contacto', 'Contact')}`,
        dateIso: dIso,
        contactId: stItem.lent_to_contact_id || null,
        targetApp: 'contacts_drawer',
      });
    }
  }

  // --------------------------------------------------------------------------
  // 4. CAPA BÓVEDA Y GARANTÍAS: vencimientos de documentos, seguros y garantías
  // --------------------------------------------------------------------------
  if (layers.vault) {
    const docs = Array.isArray(cs.vault_documents) ? cs.vault_documents : [];
    for (const d of docs) {
      if (!d || !d.expires_at) continue;
      const expIso = String(d.expires_at).slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(expIso)) continue;
      pushEvent({
        id: `vdoc:${d.id}`,
        layer: 'vault',
        kind: 'vault_doc',
        title: `${trText('Vence:', 'Expires:')} ${d.title || trText('Documento', 'Document')}`,
        subtitle: d.category || trText('Bóveda de documentos', 'Document vault'),
        dateIso: expIso,
        targetApp: 'vault_docs',
      });
    }

    const stockItems = Array.isArray(tr.stock_inventory?.items) ? tr.stock_inventory.items : [];
    for (const stItem of stockItems) {
      if (!stItem) continue;
      if (stItem.insurance_expires_at) {
        const dIso = String(stItem.insurance_expires_at).slice(0, 10);
        if (/^\d{4}-\d{2}-\d{2}$/.test(dIso)) {
          pushEvent({
            id: `ins:${stItem.id}`,
            layer: 'vault',
            kind: 'insurance',
            title: `${trText('Seguro:', 'Insurance:')} ${stItem.name || trText('Bien', 'Asset')}`,
            subtitle: stItem.insurance_company || trText('Vencimiento de póliza', 'Policy expiration'),
            dateIso: dIso,
            targetApp: 'finance',
            targetView: 'stock',
          });
        }
      }
      if (stItem.warranty_expires_at) {
        const dIso = String(stItem.warranty_expires_at).slice(0, 10);
        if (/^\d{4}-\d{2}-\d{2}$/.test(dIso)) {
          pushEvent({
            id: `war:${stItem.id}`,
            layer: 'vault',
            kind: 'warranty',
            title: `${trText('Garantía:', 'Warranty:')} ${stItem.name || trText('Bien', 'Asset')}`,
            subtitle: trText('Fin de garantía', 'Warranty ends'),
            dateIso: dIso,
            targetApp: 'finance',
            targetView: 'stock',
          });
        }
      }
    }
  }

  // --------------------------------------------------------------------------
  // 5. CAPA ENTRETENIMIENTO: partidas, series/obras vistas con fecha real y estrenos
  //    (estricto: solo si existe fecha válida YYYY-MM-DD; sin fecha NO figura)
  // --------------------------------------------------------------------------
  if (layers.entertainment) {
    const matches = Array.isArray(cs.board_games?.matches) ? cs.board_games.matches : [];
    const bgById = new Map((Array.isArray(cs.board_games?.items) ? cs.board_games.items : []).map((g) => [g.id, g]));
    for (const mt of matches) {
      if (!mt || !mt.date) continue;
      const dIso = String(mt.date).slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dIso)) continue;
      const g = bgById.get(mt.game_id);
      pushEvent({
        id: `bgmatch:${mt.id}`,
        layer: 'entertainment',
        kind: 'boardgame_match',
        title: `🎲 ${g?.name || mt.game_name || trText('Partida de juego de mesa', 'Board game session')}`,
        subtitle: Array.isArray(mt.players) && mt.players.length > 0
          ? `${mt.players.length} ${trText('jugadores', 'players')}`
          : trText('Partida registrada', 'Logged session'),
        dateIso: dIso,
        targetApp: 'entertainment',
        targetView: 'entertainment-boardgames',
      });
    }

    // Series y obras vistas por fecha exacta desde consumption_log (agrupadas por obra + día)
    const consumptionLog = Array.isArray(cs.media_tracker?.consumption_log) ? cs.media_tracker.consumption_log : [];
    const mediaItems = loadMediaTrackerItems();
    const mediaById = new Map(mediaItems.map((m) => [String(m.id || ''), m]));
    const watchedByDayKey = new Map();
    const loggedMediaDayKeys = new Set();

    for (const entry of consumptionLog) {
      if (!entry || !entry.date) continue;
      const dIso = String(entry.date).slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dIso)) continue;
      const mediaObj = entry.media_id ? mediaById.get(String(entry.media_id)) : null;
      const title = String(entry.title || mediaObj?.title || '').trim();
      if (!title) continue;
      const key = `${dIso}::${entry.media_id || title.toLowerCase()}`;
      const cur = watchedByDayKey.get(key) || {
        id: `media_log:${key}`,
        dateIso: dIso,
        title,
        platform: String(entry.platform_name || mediaObj?.platform || trText('Entretenimiento', 'Entertainment')),
        amount: 0,
        unit: String(entry.unit || 'ep'),
      };
      cur.amount += Math.max(1, safeInt(entry.amount, 1));
      watchedByDayKey.set(key, cur);
      loggedMediaDayKeys.add(`${dIso}::${title.toLowerCase()}`);
    }

    for (const w of watchedByDayKey.values()) {
      const amtSuffix = w.amount > 1 ? ` (+${w.amount} ${w.unit})` : ` (+1 ${w.unit})`;
      pushEvent({
        id: w.id,
        layer: 'entertainment',
        kind: 'media_watched',
        title: `▶ ${w.title}${amtSuffix}`,
        subtitle: `${w.platform} · ${trText('Visto', 'Watched')}`,
        dateIso: w.dateIso,
        targetApp: 'entertainment',
        targetView: 'entertainment-media',
      });
    }

    // Obras con fecha explícita válida (completedAt / watchedDate / releaseDate / targetDate)
    for (const mi of mediaItems) {
      if (!mi) continue;
      const title = String(mi.title || '').trim();
      if (!title) continue;

      const watchedIso = String(mi.completedAt || mi.watchedDate || '').slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(watchedIso) && !loggedMediaDayKeys.has(`${watchedIso}::${title.toLowerCase()}`)) {
        pushEvent({
          id: `media_done:${mi.id}:${watchedIso}`,
          layer: 'entertainment',
          kind: 'media_watched',
          title: `${mi.status === 'completed' ? '✓' : '▶'} ${title}`,
          subtitle: `${mi.platform || trText('Entretenimiento', 'Entertainment')} · ${mi.status === 'completed' ? trText('Terminada', 'Completed') : trText('Vista', 'Watched')}`,
          dateIso: watchedIso,
          targetApp: 'entertainment',
          targetView: 'entertainment-media',
        });
      }

      const relDate = String(mi.releaseDate || mi.targetDate || '').slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(relDate)) {
        pushEvent({
          id: `media:${mi.id}`,
          layer: 'entertainment',
          kind: 'media_date',
          title: `🎬 ${title}`,
          subtitle: mi.platform || trText('Estreno / Fecha', 'Release date'),
          dateIso: relDate,
          targetApp: 'entertainment',
          targetView: 'entertainment-media',
        });
      }
    }
  }

  // --------------------------------------------------------------------------
  // 6. CAPA FERIADOS: feriados nacionales
  // --------------------------------------------------------------------------
  if (layers.holidays) {
    const holidaySet = ARGENTINA_HOLIDAYS_2026_2027.size > 0
      ? ARGENTINA_HOLIDAYS_2026_2027
      : new Set(DEFAULT_FALLBACK_HOLIDAYS);
    for (const hIso of holidaySet) {
      const mmdd = String(hIso).slice(5, 10);
      const label = AR_HOLIDAY_NAMES[mmdd] || trText('Feriado nacional', 'National holiday');
      pushEvent({
        id: `hol:${hIso}`,
        layer: 'holidays',
        kind: 'holiday',
        title: label,
        subtitle: trText('Feriado nacional', 'Public holiday'),
        dateIso: hIso,
        targetApp: null,
      });
    }
  }

  events.sort((a, b) => {
    const cmp = a.dateIso.localeCompare(b.dateIso);
    if (cmp !== 0) return cmp;
    return String(a.timeLabel || '99:99').localeCompare(String(b.timeLabel || '99:99'));
  });

  return events;
}

export function closeUnifiedCalendarModal() {
  if (_escListener) {
    document.removeEventListener('keydown', _escListener, true);
    _escListener = null;
  }
  if (!_activeModalRoot) return;
  const root = _activeModalRoot;
  _activeModalRoot = null;
  const reduced =
    document.body?.classList?.contains('anim-reduced') ||
    document.documentElement?.getAttribute('data-motion') === 'off';
  if (reduced) {
    root.remove();
    return;
  }
  root.classList.remove('is-open');
  window.setTimeout(() => {
    if (root.isConnected) root.remove();
  }, 220);
}

/**
 * Abre el Overlay de Calendario Unificado (fiel a MarketVista Calendar).
 * Apertura contextual inteligente:
 * - context === 'finance': abre mostrando la capa Finanzas activa (1 clic para encender las demás).
 * - context === 'growth': abre mostrando Personal y Estudio + Feriados.
 * - context === 'hub': muestra todas las capas activas persistidas del usuario.
 */
export function openUnifiedCalendarModal({
  context = 'hub',
  initialDate = null,
  initialView = 'month',
  onNavigate = null,
} = {}) {
  if (_activeModalRoot && _activeModalRoot.isConnected) {
    _activeModalRoot.remove();
    _activeModalRoot = null;
  }

  const todayIso = todayIsoDate();
  const baseDate = parseIsoDate(initialDate || todayIso) || new Date();
  let viewYear = baseDate.getFullYear();
  let viewMonth = baseDate.getMonth(); // 0-11
  let selectedIso = toIsoDate(baseDate);
  let activeView = ['month', 'week', 'timeline'].includes(initialView) ? initialView : 'month';

  const persistedLayers = getPersistedCalendarLayers();
  let activeLayers = { ...persistedLayers };
  let isContextualScoped = false;

  if (context === 'finance') {
    isContextualScoped = true;
    activeLayers = Object.fromEntries(CALENDAR_LAYERS.map((l) => [l.id, l.id === 'finance']));
  } else if (context === 'growth') {
    isContextualScoped = true;
    activeLayers = Object.fromEntries(
      CALENDAR_LAYERS.map((l) => [l.id, l.id === 'personal' || l.id === 'holidays'])
    );
  }

  const privacy = Boolean(store.privacyMode);
  const fmt = (cents) => (privacy ? '••••' : formatCents(cents));

  const mainStageHost = h('div', { class: 'ucal-main-stage' });
  const sideColHost = h('aside', { class: 'ucal-right-col' });
  const titleEl = h('h2', { class: 'ucal-period-title' }, '');
  const viewSwitchHost = h('div', { class: 'ucal-view-switch', role: 'tablist' });

  const handleEventClick = (ev) => {
    if (!ev || !ev.targetApp) return;
    closeUnifiedCalendarModal();
    if (ev.targetApp === 'contacts_drawer') {
      openContactsDrawer({ focusContactId: ev.contactId || null });
      return;
    }
    if (ev.targetApp === 'vault_docs') {
      void import('./finances/vault-docs.js').then((m) => m.openVaultDocsStandaloneModal());
      return;
    }
    if (typeof onNavigate === 'function') {
      onNavigate(ev.targetApp, ev.targetView || null);
      return;
    }
    window.__aegisNavigateToApp?.(ev.targetApp, ev.targetView || null);
  };

  const getMonthBounds = (yr, mo0) => {
    const first = new Date(yr, mo0, 1);
    const firstDowMon0 = (first.getDay() + 6) % 7;
    const gridStart = addDays(first, -firstDowMon0);
    const gridEnd = addDays(gridStart, 41);
    return { first, gridStart, gridEnd };
  };

  const getWeekBounds = (iso) => {
    const dt = parseIsoDate(iso) || new Date();
    const dowMon0 = (dt.getDay() + 6) % 7;
    const mon = addDays(dt, -dowMon0);
    return { weekStart: mon, weekEnd: addDays(mon, 6) };
  };

  const formatMonthYear = (yr, mo0) => {
    const names = getAppLanguage() === 'en' ? MONTH_NAMES_EN : MONTH_NAMES_ES;
    return `${names[mo0]} ${yr}`;
  };

  const formatRelDay = (daysLeft) => {
    if (daysLeft < -1) return trText(`Hace ${Math.abs(daysLeft)}d`, `${Math.abs(daysLeft)}d ago`);
    if (daysLeft === -1) return trText('Ayer', 'Yesterday');
    if (daysLeft === 0) return trText('Hoy', 'Today');
    if (daysLeft === 1) return trText('Mañana', 'Tomorrow');
    return trText(`En ${daysLeft}d`, `In ${daysLeft}d`);
  };

  const renderAll = () => {
    const { gridStart, gridEnd } = getMonthBounds(viewYear, viewMonth);
    const allMonthEvents = collectUnifiedCalendarEvents(store.commandState, {
      startIso: toIsoDate(gridStart),
      endIso: toIsoDate(gridEnd),
      activeLayers: Object.fromEntries(CALENDAR_LAYERS.map((l) => [l.id, true])),
    });
    const visibleMonthEvents = allMonthEvents.filter((e) => Boolean(activeLayers[e.layer]));

    const byDate = new Map();
    for (const ev of visibleMonthEvents) {
      if (!byDate.has(ev.dateIso)) byDate.set(ev.dateIso, []);
      byDate.get(ev.dateIso).push(ev);
    }

    const layerCounts = new Map();
    for (const ev of allMonthEvents) {
      layerCounts.set(ev.layer, (layerCounts.get(ev.layer) || 0) + 1);
    }

    titleEl.textContent = formatMonthYear(viewYear, viewMonth);

    // Conmutador Mes / Semana / Timeline
    clear(viewSwitchHost);
    const viewSpecs = [
      { id: 'month', label: trText('Mes', 'Month') },
      { id: 'week', label: trText('Semana', 'Week') },
      { id: 'timeline', label: trText('Timeline', 'Timeline') },
    ];
    for (const vs of viewSpecs) {
      viewSwitchHost.appendChild(
        h(
          'button',
          {
            type: 'button',
            role: 'tab',
            class: `ucal-view-btn${activeView === vs.id ? ' is-active' : ''}`,
            'aria-selected': activeView === vs.id ? 'true' : 'false',
            'data-ucal-view': vs.id,
            onClick: () => {
              activeView = vs.id;
              renderAll();
            },
          },
          vs.label
        )
      );
    }

    // ------------------------------------------------------------------------
    // ZONA PRINCIPAL: Mes / Semana / Timeline
    // ------------------------------------------------------------------------
    clear(mainStageHost);
    const wkLabels = getAppLanguage() === 'en' ? WEEKDAYS_SHORT_EN : WEEKDAYS_SHORT_ES;

    if (activeView === 'month') {
      const headRow = h(
        'div',
        { class: 'ucal-month-weekdays' },
        ...wkLabels.map((lbl) => h('span', { class: 'ucal-wd-cell' }, lbl))
      );

      const cells = [];
      for (let i = 0; i < 42; i += 1) {
        const curDt = addDays(gridStart, i);
        const curIso = toIsoDate(curDt);
        const inMonth = curDt.getMonth() === viewMonth;
        const isToday = curIso === todayIso;
        const isSelected = curIso === selectedIso;
        const dayEvs = byDate.get(curIso) || [];

        cells.push(
          h(
            'div',
            {
              class: `ucal-day-cell${inMonth ? '' : ' is-outside'}${isToday ? ' is-today' : ''}${isSelected ? ' is-selected' : ''}`,
              'data-ucal-day': curIso,
              onClick: () => {
                selectedIso = curIso;
                if (!inMonth) {
                  viewYear = curDt.getFullYear();
                  viewMonth = curDt.getMonth();
                }
                renderAll();
              },
            },
            h(
              'div',
              { class: 'ucal-day-num-row' },
              h('span', { class: 'ucal-day-num vnext-num' }, pad2(curDt.getDate()))
            ),
            h(
              'div',
              { class: 'ucal-day-events' },
              ...dayEvs.slice(0, 3).map((ev) =>
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'ucal-ev-pill',
                    style: { '--ev-color': ev.color },
                    title: `${ev.title}${ev.amountCents > 0 ? ` · ${fmt(ev.amountCents)}` : ''} (${ev.layerLabel})`,
                    onClick: (e) => {
                      e.stopPropagation();
                      handleEventClick(ev);
                    },
                  },
                  h('span', { class: 'ucal-ev-pill-txt' }, ev.title)
                )
              ),
              dayEvs.length > 3
                ? h('span', { class: 'ucal-ev-more vnext-num' }, `+${dayEvs.length - 3} ${trText('más', 'more')}`)
                : null
            )
          )
        );
      }

      mainStageHost.append(headRow, h('div', { class: 'ucal-month-grid' }, ...cells));
    } else if (activeView === 'week') {
      const { weekStart } = getWeekBounds(selectedIso);
      const weekCols = [];
      for (let i = 0; i < 7; i += 1) {
        const d = addDays(weekStart, i);
        const iso = toIsoDate(d);
        const isToday = iso === todayIso;
        const isSel = iso === selectedIso;
        const dayEvs = collectUnifiedCalendarEvents(store.commandState, {
          startIso: iso,
          endIso: iso,
          activeLayers,
        });
        weekCols.push(
          h(
            'div',
            {
              class: `ucal-week-col${isToday ? ' is-today' : ''}${isSel ? ' is-selected' : ''}`,
              onClick: () => {
                selectedIso = iso;
                viewYear = d.getFullYear();
                viewMonth = d.getMonth();
                renderAll();
              },
            },
            h(
              'div',
              { class: 'ucal-week-col-head' },
              h('span', { class: 'ucal-week-dow' }, wkLabels[i]),
              h('strong', { class: 'ucal-week-num vnext-num' }, pad2(d.getDate()))
            ),
            h(
              'div',
              { class: 'ucal-week-col-body' },
              ...(dayEvs.length > 0
                ? dayEvs.map((ev) =>
                    h(
                      'button',
                      {
                        type: 'button',
                        class: 'ucal-week-card',
                        style: { '--ev-color': ev.color },
                        onClick: (e) => {
                          e.stopPropagation();
                          handleEventClick(ev);
                        },
                      },
                      h('strong', { class: 'ucal-week-card-title' }, ev.title),
                      h(
                        'span',
                        { class: 'ucal-week-card-sub vnext-num' },
                        ev.amountCents > 0 ? fmt(ev.amountCents) : ev.subtitle
                      )
                    )
                  )
                : [h('span', { class: 'ucal-week-empty' }, '—')])
            )
          )
        );
      }
      mainStageHost.appendChild(h('div', { class: 'ucal-week-grid' }, ...weekCols));
    } else {
      // Vista Timeline cronológica del mes
      const monthStartIso = `${viewYear}-${pad2(viewMonth + 1)}-01`;
      const monthEndIso = `${viewYear}-${pad2(viewMonth + 1)}-${pad2(new Date(viewYear, viewMonth + 1, 0).getDate())}`;
      const tlEvents = visibleMonthEvents.filter((e) => e.dateIso >= monthStartIso && e.dateIso <= monthEndIso);

      if (tlEvents.length === 0) {
        mainStageHost.appendChild(
          h(
            'div',
            { class: 'ucal-tl-empty' },
            lucideIcon('calendar', 28),
            h('strong', null, trText('Sin eventos en las capas activas este mes', 'No events in active layers this month')),
            h('span', null, trText('Activá más capas a la derecha o navegá a otro mes.', 'Enable more layers on the right or switch months.'))
          )
        );
      } else {
        const grouped = new Map();
        for (const ev of tlEvents) {
          if (!grouped.has(ev.dateIso)) grouped.set(ev.dateIso, []);
          grouped.get(ev.dateIso).push(ev);
        }
        const tlList = h('div', { class: 'ucal-tl-list' });
        for (const [dIso, list] of grouped.entries()) {
          const dt = parseIsoDate(dIso);
          const dowIdx = dt ? (dt.getDay() + 6) % 7 : 0;
          const isToday = dIso === todayIso;
          tlList.appendChild(
            h(
              'div',
              { class: `ucal-tl-day-group${isToday ? ' is-today' : ''}` },
              h(
                'div',
                { class: 'ucal-tl-date-col' },
                h('span', { class: 'ucal-tl-dow' }, wkLabels[dowIdx]),
                h('strong', { class: 'ucal-tl-day vnext-num' }, dIso.slice(8, 10))
              ),
              h(
                'div',
                { class: 'ucal-tl-items-col' },
                ...list.map((ev) =>
                  h(
                    'button',
                    {
                      type: 'button',
                      class: 'ucal-tl-bar',
                      style: { '--ev-color': ev.color },
                      onClick: () => handleEventClick(ev),
                    },
                    h(
                      'div',
                      { class: 'ucal-tl-bar-left' },
                      h('strong', null, ev.title),
                      h('span', null, `${ev.layerLabel} · ${ev.subtitle}`)
                    ),
                    h(
                      'span',
                      { class: 'ucal-tl-bar-right vnext-num' },
                      ev.amountCents > 0 ? fmt(ev.amountCents) : formatRelDay(ev.daysLeft)
                    )
                  )
                )
              )
            )
          );
        }
        mainStageHost.appendChild(tlList);
      }
    }

    // ------------------------------------------------------------------------
    // COLUMNA DERECHA (MarketVista): 1. Mini-calendario · 2. Capas · 3. Próximos eventos / Radar
    // ------------------------------------------------------------------------
    clear(sideColHost);

    // 1) Mini-calendario mensual
    const miniCells = [];
    for (let i = 0; i < 42; i += 1) {
      const d = addDays(gridStart, i);
      const iso = toIsoDate(d);
      const inM = d.getMonth() === viewMonth;
      const isSel = iso === selectedIso;
      const isTod = iso === todayIso;
      const hasEv = (byDate.get(iso)?.length || 0) > 0;
      miniCells.push(
        h(
          'button',
          {
            type: 'button',
            class: `ucal-mini-day vnext-num${inM ? '' : ' is-out'}${isSel ? ' is-selected' : ''}${isTod ? ' is-today' : ''}${hasEv ? ' has-ev' : ''}`,
            onClick: () => {
              selectedIso = iso;
              if (!inM) {
                viewYear = d.getFullYear();
                viewMonth = d.getMonth();
              }
              renderAll();
            },
          },
          String(d.getDate())
        )
      );
    }

    const miniCard = h(
      'section',
      { class: 'ucal-side-card ucal-mini-card', 'data-ucal-mini': '1' },
      h(
        'div',
        { class: 'ucal-mini-head' },
        h(
          'div',
          { class: 'ucal-mini-nav' },
          h(
            'button',
            {
              type: 'button',
              class: 'ucal-mini-nav-btn',
              'aria-label': trText('Mes anterior', 'Previous month'),
              onClick: () => {
                viewMonth -= 1;
                if (viewMonth < 0) { viewMonth = 11; viewYear -= 1; }
                renderAll();
              },
            },
            lucideIcon('chevron-left', 13)
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'ucal-mini-nav-btn is-accent',
              'aria-label': trText('Mes siguiente', 'Next month'),
              onClick: () => {
                viewMonth += 1;
                if (viewMonth > 11) { viewMonth = 0; viewYear += 1; }
                renderAll();
              },
            },
            lucideIcon('chevron-right', 13)
          )
        ),
        h('strong', { class: 'ucal-mini-title' }, formatMonthYear(viewYear, viewMonth))
      ),
      h(
        'div',
        { class: 'ucal-mini-wds' },
        ...wkLabels.map((w) => h('span', null, w.slice(0, 2)))
      ),
      h('div', { class: 'ucal-mini-grid' }, ...miniCells)
    );

    // 2) Capas activables por color ("Calendarios")
    const allEnabledNow = CALENDAR_LAYERS.every((l) => Boolean(activeLayers[l.id]));
    const layersCard = h(
      'section',
      { class: 'ucal-side-card ucal-layers-card', 'data-ucal-layers': '1' },
      h(
        'div',
        { class: 'ucal-side-head' },
        h('h3', null, trText('Calendarios', 'Calendars')),
        !allEnabledNow
          ? h(
              'button',
              {
                type: 'button',
                class: 'ucal-layers-all-btn',
                'data-ucal-enable-all': '1',
                onClick: () => {
                  isContextualScoped = false;
                  activeLayers = Object.fromEntries(CALENDAR_LAYERS.map((l) => [l.id, true]));
                  setPersistedCalendarLayers(activeLayers);
                  renderAll();
                },
              },
              trText('Todas', 'All')
            )
          : null
      ),
      h(
        'div',
        { class: 'ucal-layers-list' },
        ...CALENDAR_LAYERS.map((layer) => {
          const on = Boolean(activeLayers[layer.id]);
          const cnt = layerCounts.get(layer.id) || 0;
          return h(
            'button',
            {
              type: 'button',
              class: `ucal-layer-toggle${on ? ' is-on' : ''}`,
              style: { '--layer-color': layer.color },
              'data-ucal-layer': layer.id,
              'aria-pressed': on ? 'true' : 'false',
              onClick: () => {
                activeLayers = { ...activeLayers, [layer.id]: !on };
                if (!isContextualScoped) {
                  setPersistedCalendarLayers(activeLayers);
                }
                renderAll();
              },
            },
            h('span', { class: 'ucal-layer-ring', 'aria-hidden': 'true' }),
            h('span', { class: 'ucal-layer-name' }, trText(layer.label, layer.labelEn)),
            cnt > 0 ? h('span', { class: 'ucal-layer-count vnext-num' }, String(cnt)) : null
          );
        })
      )
    );

    // 3) Próximos eventos / Radar (hoy + próximos 30 días, respetando capas activas)
    const upcomingEnd = toIsoDate(addDays(parseIsoDate(todayIso) || new Date(), 30));
    const upcomingEvents = collectUnifiedCalendarEvents(store.commandState, {
      startIso: todayIso,
      endIso: upcomingEnd,
      activeLayers,
    });
    // Complementar con alertas críticas del Radar de 30 días si hubiese ítems vencidos recientes
    let radarExtra = [];
    try {
      const rAll = computeUnifiedRadarEvents(store.commandState, { scope: 'all' });
      radarExtra = (Array.isArray(rAll) ? rAll : [])
        .filter((e) => e && typeof e.daysLeft === 'number' && e.daysLeft < 0 && e.daysLeft >= -7)
        .slice(0, 3)
        .map((e) => ({
          id: `radar:${e.id || e.title}`,
          layer: e.module === 'finance' ? 'finance' : 'personal',
          color: '#EF4444',
          title: String(e.title || ''),
          subtitle: trText('Vencido reciente (Radar)', 'Recently overdue'),
          daysLeft: e.daysLeft,
          amountCents: safeInt(e.amountCents, 0),
          targetApp: e.module === 'finance' ? 'finance' : 'growth',
          targetView: e.module === 'finance' ? 'obligations' : 'command',
        }))
        .filter((e) => Boolean(activeLayers[e.layer]));
    } catch {
      radarExtra = [];
    }

    const combinedUpcoming = [...radarExtra, ...upcomingEvents].slice(0, 8);

    const radarCard = h(
      'section',
      { class: 'ucal-side-card ucal-radar-card', 'data-ucal-radar': '1' },
      h(
        'div',
        { class: 'ucal-side-head' },
        h('h3', null, trText('Próximos eventos · Radar', 'Upcoming · Radar')),
        h('span', { class: 'ucal-side-badge vnext-num' }, String(combinedUpcoming.length))
      ),
      combinedUpcoming.length > 0
        ? h(
            'div',
            { class: 'ucal-upcoming-list' },
            ...combinedUpcoming.map((ev) =>
              h(
                'button',
                {
                  type: 'button',
                  class: 'ucal-upcoming-row',
                  style: { '--ev-color': ev.color },
                  onClick: () => handleEventClick(ev),
                },
                h('span', { class: 'ucal-upcoming-dot', 'aria-hidden': 'true' }),
                h(
                  'div',
                  { class: 'ucal-upcoming-meta' },
                  h('strong', null, ev.title),
                  h(
                    'span',
                    { class: 'vnext-num' },
                    ev.amountCents > 0
                      ? `${formatRelDay(ev.daysLeft)} · ${fmt(ev.amountCents)}`
                      : `${formatRelDay(ev.daysLeft)} · ${ev.subtitle}`
                  )
                )
              )
            )
          )
        : h(
            'span',
            { class: 'ucal-upcoming-empty' },
            trText('Sin eventos próximos en los próximos 30 días.', 'No upcoming events in the next 30 days.')
          )
    );

    sideColHost.append(miniCard, layersCard, radarCard);
  };

  const stepPeriod = (delta) => {
    if (activeView === 'week') {
      const nextDt = addDays(parseIsoDate(selectedIso) || new Date(), delta * 7);
      selectedIso = toIsoDate(nextDt);
      viewYear = nextDt.getFullYear();
      viewMonth = nextDt.getMonth();
    } else {
      viewMonth += delta;
      if (viewMonth < 0) { viewMonth = 11; viewYear -= 1; }
      else if (viewMonth > 11) { viewMonth = 0; viewYear += 1; }
    }
    renderAll();
  };

  const dialog = h(
    'div',
    {
      class: 'ucal-dialog',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': trText('Calendario Unificado de Apex', 'Apex Unified Calendar'),
      onClick: (ev) => ev.stopPropagation(),
    },
    h(
      'div',
      { class: 'ucal-main-col' },
      h(
        'header',
        { class: 'ucal-header' },
        h(
          'div',
          { class: 'ucal-header-left' },
          h('h1', { class: 'ucal-brand-title' }, trText('Calendario', 'Calendar')),
          context === 'finance'
            ? h('span', { class: 'ucal-context-pill' }, trText('Enfoque: Finanzas', 'Scope: Finances'))
            : context === 'growth'
              ? h('span', { class: 'ucal-context-pill' }, trText('Enfoque: Personal', 'Scope: Personal'))
              : null
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'ucal-close-btn',
            'aria-label': trText('Cerrar calendario', 'Close calendar'),
            onClick: () => closeUnifiedCalendarModal(),
          },
          lucideIcon('x', 16)
        )
      ),
      h(
        'div',
        { class: 'ucal-toolbar' },
        h(
          'div',
          { class: 'ucal-toolbar-left' },
          h(
            'div',
            { class: 'ucal-step-group' },
            h(
              'button',
              {
                type: 'button',
                class: 'ucal-step-btn',
                'aria-label': trText('Período anterior', 'Previous period'),
                onClick: () => stepPeriod(-1),
              },
              lucideIcon('chevron-left', 14)
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'ucal-step-btn is-accent',
                'aria-label': trText('Período siguiente', 'Next period'),
                onClick: () => stepPeriod(1),
              },
              lucideIcon('chevron-right', 14)
            )
          ),
          titleEl,
          h(
            'button',
            {
              type: 'button',
              class: 'ucal-today-btn',
              onClick: () => {
                const now = new Date();
                viewYear = now.getFullYear();
                viewMonth = now.getMonth();
                selectedIso = toIsoDate(now);
                renderAll();
              },
            },
            trText('Hoy', 'Today')
          )
        ),
        viewSwitchHost
      ),
      mainStageHost
    ),
    sideColHost
  );

  const backdrop = h(
    'div',
    {
      class: 'ucal-backdrop',
      'data-unified-calendar': '1',
      'data-ucal-context': context,
      onClick: () => closeUnifiedCalendarModal(),
    },
    dialog
  );

  renderAll();
  document.body.appendChild(backdrop);
  _activeModalRoot = backdrop;

  _escListener = (ev) => {
    if (ev.key === 'Escape') {
      ev.stopPropagation();
      closeUnifiedCalendarModal();
    }
  };
  document.addEventListener('keydown', _escListener, true);

  window.requestAnimationFrame(() => {
    if (backdrop.isConnected) backdrop.classList.add('is-open');
  });

  return backdrop;
}
