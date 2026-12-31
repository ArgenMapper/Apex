/**
 * APEX vNext — Radar Unificado de Vencimientos (Próximos 30 días)
 * Reúne cronológicamente:
 *  1. Servicios / gastos fijos impagos del mes y vencimientos de tarjetas de crédito.
 *  2. Pólizas de seguro, garantías y próximos mantenimientos de Bienes Durables.
 *  3. Productos de Despensa próximos a vencer (<= 14 días) o ya vencidos.
 * Acciones directas en cada fila: Marcar pagado, Ir al bien, Ver producto, + Sumar a Hoy.
 */

import { clear, h } from '../dom.js';
import { dispatchAction, formatCents, getAppLanguage, store } from '../state.js';
import { closeModal, openModal } from '../components/modal.js';
import { showToast } from '../components/toast.js';
import { lucideIcon } from '../components/capsule-list.js';
import { resolveObligationDueDateForYm } from './finances/calendar-math.js';
import { openConfirmFixedAmountModal, openMiniCalendarRescheduleModal } from './finances/obligations-hub.js';
import { callOpenVaultDocFile } from '../bridge-client.js';

const tr = (es, en) => (getAppLanguage() === 'en' ? en : es);

function todayIsoLocal() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function daysBetweenToday(isoDate) {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(String(isoDate).slice(0, 10))) return null;
  const t = new Date(`${todayIsoLocal()}T00:00:00`).getTime();
  const target = new Date(`${String(isoDate).slice(0, 10)}T00:00:00`).getTime();
  return Math.round((target - t) / 86400000);
}

function nextOccurrenceForDayOfMonth(dayOfMonth) {
  const d = new Date();
  const y = d.getFullYear();
  const m = d.getMonth();
  const clamped = Math.max(1, Math.min(28, Number(dayOfMonth) || 1));
  const cand = new Date(y, m, clamped);
  const iso = `${cand.getFullYear()}-${String(cand.getMonth() + 1).padStart(2, '0')}-${String(cand.getDate()).padStart(2, '0')}`;
  return { iso, days: daysBetweenToday(iso) };
}

export function computeUnifiedRadarEvents(commandState = store.commandState, { scope = 'all' } = {}) {
  const cs = commandState || {};
  const trState = cs.treasury || {};
  const todayIso = todayIsoLocal();
  const currYm = todayIso.slice(0, 7);
  const events = [];

  // 1a. Servicios y gastos fijos impagos del mes
  const txs = Array.isArray(trState.transactions) ? trState.transactions : [];
  const monthTxTitles = new Set(
    txs
      .filter((tx) => tx && !tx.deleted_at && String(tx.date || '').startsWith(currYm))
      .map((tx) => `${String(tx.recurring_id || '')}|${String(tx.concept || '').toLowerCase()}`)
  );
  const recurring = Array.isArray(trState.recurring_items) ? trState.recurring_items : [];
  for (const rec of recurring) {
    if (!rec || rec.deleted_at || rec.active === false) continue;
    const recId = String(rec.id || '');
    const titleLow = String(rec.title || rec.name || '').toLowerCase();
    const alreadyPaid =
      String(rec.last_applied_month || '') === currYm ||
      Array.from(monthTxTitles).some(
        (k) => (recId && k.startsWith(`${recId}|`)) || (titleLow && k.includes(titleLow))
      );
    if (alreadyPaid) continue;
    const iso = resolveObligationDueDateForYm(rec, currYm);
    const skips = Array.isArray(rec.skipped_dates) ? rec.skipped_dates : [];
    if (skips.includes(iso)) continue;
    const days = daysBetweenToday(iso);
    if (days !== null && days <= 30) {
      const pendingConfirmation = days <= 0;
      const windowLeft = pendingConfirmation ? Math.max(0, 7 + days) : null;
      events.push({
        id: `rad-rec-${recId}`,
        domain: 'finance',
        kind: 'recurring',
        itemType: 'recurring',
        txKind: rec.kind === 'income' ? 'income' : 'expense',
        sourceLabel: rec.kind === 'income' ? tr('Ingreso fijo', 'Fixed Income') : tr('Servicio / Fijo', 'Recurring Bill'),
        title: rec.title || rec.name || tr('Pago fijo', 'Fixed payment'),
        dateIso: iso,
        days,
        pendingConfirmation,
        windowLeft,
        amountCents: Math.max(0, Number(rec.amount_cents || 0)),
        raw: rec,
      });
    }
  }

  // 1a-bis. Obligaciones / servicios impagos del mes
  const obligations = Array.isArray(trState.obligations) ? trState.obligations : [];
  const paidOblIds = new Set(txs.filter((tx) => tx && !tx.deleted_at && String(tx.date || '').startsWith(currYm)).map((tx) => String(tx.obligation_id || '')).filter(Boolean));
  for (const ob of obligations) {
    if (!ob || ob.deleted_at || ob.active === false) continue;
    const obId = String(ob.id || '');
    if (paidOblIds.has(obId) || (ob.status === 'paid' && String(ob.paid_ym || '') === currYm)) continue;
    if (Array.isArray(ob.skipped_months) && ob.skipped_months.includes(currYm)) continue;
    const iso = resolveObligationDueDateForYm(ob, currYm);
    const days = daysBetweenToday(iso);
    if (days !== null && days <= 30) {
      const pendingConfirmation = days <= 0;
      const windowLeft = pendingConfirmation ? Math.max(0, 7 + days) : null;
      events.push({
        id: `rad-obl-${obId}`,
        domain: 'finance',
        kind: 'obligation',
        itemType: 'obligation',
        txKind: 'expense',
        sourceLabel: tr('Obligación / Servicio', 'Bill / Utility'),
        title: ob.name || ob.title || tr('Obligación', 'Obligation'),
        dateIso: iso,
        days,
        pendingConfirmation,
        windowLeft,
        amountCents: Math.max(0, Number(ob.amount_cents || 0)),
        raw: ob,
      });
    }
  }

  // 1b. Vencimientos de tarjetas de crédito
  const cards = Array.isArray(trState.credit_cards) ? trState.credit_cards : [];
  for (const card of cards) {
    if (!card || card.deleted_at) continue;
    const dueDay = Number(card.due_day || card.payment_day || 0);
    if (dueDay >= 1 && dueDay <= 31) {
      const { iso, days } = nextOccurrenceForDayOfMonth(dueDay);
      if (days !== null && days >= -5 && days <= 30) {
        events.push({
          id: `rad-card-${card.id || card.name}`,
          domain: 'finance',
          kind: 'credit_card',
          sourceLabel: tr('Tarjeta de crédito', 'Credit Card'),
          title: `${tr('Vencimiento', 'Due')}: ${card.name || tr('Tarjeta', 'Card')}`,
          dateIso: iso,
          days,
          amountCents: 0,
          raw: card,
        });
      }
    }
  }

  // 2 & 3. Bienes Durables (seguro, garantía, mantenimiento <= 30d) y Despensa (vencimiento <= 14d o vencido)
  const stockItems = Array.isArray(trState.stock_inventory?.items) ? trState.stock_inventory.items : [];
  for (const it of stockItems) {
    if (!it || (it.status && it.status !== 'active')) continue;
    const k = it.kind || 'consumable';
    if (k === 'durable') {
      if (it.insurance?.enabled && it.insurance?.expires_at) {
        const d = daysBetweenToday(it.insurance.expires_at);
        if (d !== null && d <= 30) {
          events.push({
            id: `rad-ins-${it.id}`,
            domain: 'finance',
            kind: 'durable',
            sourceLabel: tr('Seguro Bien Durable', 'Asset Insurance'),
            title: `${tr('Póliza', 'Policy')}: ${it.name}${it.insurance.insurer ? ` (${it.insurance.insurer})` : ''}`,
            dateIso: String(it.insurance.expires_at).slice(0, 10),
            days: d,
            amountCents: Math.round(Number(it.insurance.cost || 0) * 100),
            raw: it,
          });
        }
      }
      if (it.warranty_until) {
        const d = daysBetweenToday(it.warranty_until);
        if (d !== null && d >= -3 && d <= 30) {
          events.push({
            id: `rad-war-${it.id}`,
            domain: 'finance',
            kind: 'durable',
            sourceLabel: tr('Garantía', 'Warranty'),
            title: `${tr('Fin garantía', 'Warranty ends')}: ${it.name}`,
            dateIso: String(it.warranty_until).slice(0, 10),
            days: d,
            amountCents: 0,
            raw: it,
          });
        }
      }
      if (it.next_maintenance_at) {
        const d = daysBetweenToday(it.next_maintenance_at);
        if (d !== null && d <= 30) {
          events.push({
            id: `rad-maint-${it.id}`,
            domain: 'finance',
            kind: 'durable',
            sourceLabel: tr('Mantenimiento', 'Maintenance'),
            title: `${tr('Service / Mantenimiento', 'Maintenance')}: ${it.name}`,
            dateIso: String(it.next_maintenance_at).slice(0, 10),
            days: d,
            amountCents: 0,
            raw: it,
          });
        }
      }
    } else if (k === 'consumable' && it.expires_at) {
      const d = daysBetweenToday(it.expires_at);
      if (d !== null && d <= 14) {
        events.push({
          id: `rad-pantry-${it.id}`,
          domain: 'finance',
          kind: 'pantry',
          sourceLabel: tr('Despensa', 'Pantry'),
          title: `${it.name} (${it.category || tr('Despensa', 'Pantry')})`,
          dateIso: String(it.expires_at).slice(0, 10),
          days: d,
          amountCents: 0,
          raw: it,
        });
      }
    }
  }

  // 4. Bóveda Documental y Garantías (vencimiento <= 30 días o vencidos)
  const vaultDocs = Array.isArray(cs.vault_documents) ? cs.vault_documents : [];
  for (const doc of vaultDocs) {
    if (!doc || !doc.expires_at) continue;
    const d = daysBetweenToday(doc.expires_at);
    if (d !== null && d <= 30) {
      const catLow = String(doc.category || '').toLowerCase();
      const isPersonalDoc =
        catLow.includes('identidad') ||
        catLow.includes('acad') ||
        catLow.includes('certif') ||
        catLow.includes('identity');
      events.push({
        id: `rad-vdoc-${doc.id}`,
        domain: isPersonalDoc ? 'growth' : 'finance',
        kind: 'vault_doc',
        sourceLabel: `${tr('Bóveda', 'Vault')} · ${doc.category || tr('Documento', 'Document')}`,
        title: doc.title || tr('Documento', 'Document'),
        dateIso: String(doc.expires_at).slice(0, 10),
        days: d,
        amountCents: 0,
        raw: doc,
      });
    }
  }

  // 4b. Tareas personales con fecha límite (<= 30 días o vencidas) -> dominio Desarrollo Personal
  const allTasks = Array.isArray(cs.tasks) ? cs.tasks : [];
  for (const tk of allTasks) {
    if (!tk || tk.deleted_at || tk.completed || tk.completed_cycle || tk.is_habit || tk.category === 'habit') continue;
    const dueIso = String(tk.due_date || tk.deadline || '').slice(0, 10);
    if (!dueIso) continue;
    const d = daysBetweenToday(dueIso);
    if (d !== null && d <= 30) {
      events.push({
        id: `rad-task-${tk.id}`,
        domain: 'growth',
        kind: 'task_due',
        sourceLabel: tr('Tarea con fecha límite', 'Due Task'),
        title: tk.title || tr('Tarea', 'Task'),
        dateIso: dueIso,
        days: d,
        amountCents: 0,
        raw: tk,
      });
    }
  }

  // 5. Cumpleaños próximos en Contactos Amistosos (DD/MM o YYYY-MM-DD, <= 30 días)
  const contacts = Array.isArray(cs.contacts) ? cs.contacts : [];
  const nowDt = new Date();
  const todayMidMs = new Date(nowDt.getFullYear(), nowDt.getMonth(), nowDt.getDate()).getTime();
  for (const c of contacts) {
    if (!c || c.deleted_at || (c.kind && c.kind !== 'friend')) continue;
    const bRaw = String(c.birthday || '').trim();
    if (!bRaw) continue;
    let bMonth = 0;
    let bDay = 0;
    const mDm = bRaw.match(/^(\d{1,2})\/(\d{1,2})(?:\/\d{2,4})?$/);
    const mIso = bRaw.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (mDm) {
      bDay = Number(mDm[1]);
      bMonth = Number(mDm[2]);
    } else if (mIso) {
      bMonth = Number(mIso[2]);
      bDay = Number(mIso[3]);
    }
    if (bMonth < 1 || bMonth > 12 || bDay < 1 || bDay > 31) continue;
    let nextBday = new Date(nowDt.getFullYear(), bMonth - 1, bDay);
    if (nextBday.getTime() < todayMidMs) {
      nextBday = new Date(nowDt.getFullYear() + 1, bMonth - 1, bDay);
    }
    const d = Math.round((nextBday.getTime() - todayMidMs) / 86400000);
    if (d >= 0 && d <= 30) {
      const bIso = `${nextBday.getFullYear()}-${String(nextBday.getMonth() + 1).padStart(2, '0')}-${String(nextBday.getDate()).padStart(2, '0')}`;
      events.push({
        id: `rad-bday-${c.id || c.name}`,
        domain: 'growth',
        kind: 'birthday',
        sourceLabel: tr('Cumpleaños', 'Birthday'),
        title: `${tr('Cumpleaños de', 'Birthday:')} ${c.name || tr('Contacto', 'Contact')}`,
        dateIso: bIso,
        days: d,
        amountCents: 0,
        raw: c,
      });
    }
  }

  // 6. Préstamos prolongados (>= 14 días): Bienes/Colección en Despensa y Juegos de Mesa marcados como lent_to
  const LENT_THRESHOLD_DAYS = 14;
  for (const it of stockItems) {
    if (!it || (it.status && it.status !== 'active') || !String(it.lent_to || '').trim()) continue;
    const sinceIso = String(it.lent_at || it.updated_at || '').slice(0, 10);
    const diff = daysBetweenToday(sinceIso);
    const lentDays = diff !== null ? Math.max(0, -diff) : LENT_THRESHOLD_DAYS;
    if (lentDays >= LENT_THRESHOLD_DAYS) {
      events.push({
        id: `rad-lent-stock-${it.id}`,
        domain: 'finance',
        kind: 'lent_item',
        lentSource: 'stock',
        sourceLabel: tr(`Prestado hace ${lentDays}d`, `Lent ${lentDays}d ago`),
        title: `${it.name} → ${it.lent_to}`,
        dateIso: sinceIso || todayIso,
        days: 0,
        amountCents: 0,
        raw: it,
      });
    }
  }
  const bgItems = Array.isArray(cs.board_games?.items) ? cs.board_games.items : [];
  for (const bg of bgItems) {
    if (!bg || !String(bg.lent_to || '').trim()) continue;
    const sinceIso = String(bg.lent_at || bg.updated_at || '').slice(0, 10);
    const diff = daysBetweenToday(sinceIso);
    const lentDays = diff !== null ? Math.max(0, -diff) : LENT_THRESHOLD_DAYS;
    if (lentDays >= LENT_THRESHOLD_DAYS) {
      events.push({
        id: `rad-lent-bg-${bg.id}`,
        domain: 'growth',
        kind: 'lent_item',
        lentSource: 'boardgames',
        sourceLabel: tr(`Juego prestado hace ${lentDays}d`, `Game lent ${lentDays}d ago`),
        title: `${bg.title || bg.name || tr('Juego', 'Game')} → ${bg.lent_to}`,
        dateIso: sinceIso || todayIso,
        days: 0,
        amountCents: 0,
        raw: bg,
      });
    }
  }

  events.sort((a, b) => a.days - b.days);
  if (scope === 'finance' || scope === 'growth') {
    return events.filter((ev) => ev.domain === scope);
  }
  return events;
}

const RADAR_NOTIFY_STORAGE_KEY = 'apex_radar_native_notify_date_v1';

/**
 * Envía una notificación nativa de Windows (máximo 1 vez al día) si existen
 * vencimientos críticos vencidos o para hoy/mañana (days <= 1).
 */
export function maybeNotifyCriticalRadarEvents(cs = store.commandState) {
  try {
    if (store.config?.desktop_prefs?.native_notifications_enabled === false) return false;
    const today = todayIsoLocal();
    if (typeof window !== 'undefined' && window.localStorage?.getItem(RADAR_NOTIFY_STORAGE_KEY) === today) {
      return false;
    }
    const events = computeUnifiedRadarEvents(cs);
    const critical = events.filter((ev) => typeof ev.days === 'number' && ev.days <= 1);
    if (!critical.length) return false;
    if (typeof window !== 'undefined') {
      window.localStorage?.setItem(RADAR_NOTIFY_STORAGE_KEY, today);
    }
    const first = critical[0];
    const whenTxt =
      first.days < 0
        ? tr(`vencido hace ${Math.abs(first.days)}d`, `overdue ${Math.abs(first.days)}d`)
        : first.days === 0
          ? tr('vence hoy', 'due today')
          : tr('vence mañana', 'due tomorrow');
    const body =
      critical.length === 1
        ? `${first.title} (${whenTxt}).`
        : tr(
            `${first.title} (${whenTxt}) y ${critical.length - 1} vencimiento(s) crítico(s) más.`,
            `${first.title} (${whenTxt}) and ${critical.length - 1} more critical item(s).`
          );
    void dispatchAction(
      'desktop.notify',
      {
        title: tr('Radar de Vencimientos · Apex', 'Due Radar · Apex'),
        body,
        level: first.days <= 0 ? 'warning' : 'info',
        duration_ms: 5500,
      },
      { recordUndo: false, silent: true }
    ).catch(() => {});
    return true;
  } catch (_) {
    return false;
  }
}

function buildDaysBadge(days) {
  let cls = 'sec-audit-badge';
  let txt = tr(`En ${days} días`, `In ${days}d`);
  if (days < 0) {
    cls = 'sec-audit-badge is-blocked';
    txt = tr(`Vencido hace ${Math.abs(days)}d`, `Overdue ${Math.abs(days)}d`);
  } else if (days === 0) {
    cls = 'sec-audit-badge is-blocked';
    txt = tr('Hoy', 'Today');
  } else if (days <= 7) {
    cls = 'sec-audit-badge is-warn';
    txt = tr(`En ${days}d`, `In ${days}d`);
  }
  return h('span', { class: cls }, txt);
}

function buildRadarListNode(events, { onChanged, insideModal = false } = {}) {
  if (!events.length) {
    return h(
      'div',
      { class: 'sub-hint', style: { padding: '14px 16px', borderRadius: '12px', background: 'var(--bg-2, var(--bg-inset))' } },
      tr('Todo al día: sin vencimientos próximos en los siguientes 30 días.', 'All clear: no upcoming due dates in the next 30 days.')
    );
  }

  const privacy = Boolean(store.privacyMode);
  return h(
    'div',
    { class: 'sec-audit-list', style: { maxHeight: insideModal ? '420px' : '280px' }, 'data-radar-list': '1' },
    ...events.map((ev) => {
      const addTodayBtn = h(
        'button',
        {
          type: 'button',
          class: 'vnext-pill-btn',
          'data-radar-add-today': ev.id,
          onClick: async () => {
            try {
              await dispatchAction(
                'task.create',
                {
                  title: `${ev.sourceLabel}: ${ev.title}`.slice(0, 120),
                  category: 'daily',
                  difficulty: 'low',
                  attribute: 'finance',
                  due_date: todayIsoLocal(),
                },
                { recordUndo: false }
              );
              showToast(tr('✓ Sumado a tu Agenda de Hoy.', '✓ Added to Today Agenda.'), 'success', 2000);
              onChanged?.();
            } catch (err) {
              showToast(err?.message || tr('No se pudo crear la tarea.', 'Could not create task.'), 'error');
            }
          },
        },
        tr('+ Sumar a Hoy', '+ Add to Today')
      );

      let primaryActionBtn = null;
      let extraFixedBtns = [];
      if (ev.kind === 'recurring' || ev.kind === 'obligation') {
        const fixedItem = {
          id: String(ev.raw?.id || ''),
          itemType: ev.itemType || ev.kind,
          kind: ev.txKind || 'expense',
          title: ev.title,
          amountCents: ev.amountCents,
          accountId: ev.raw?.account_id || null,
          scheduledDate: ev.dateIso,
          ym: String(ev.dateIso || '').slice(0, 7),
        };
        primaryActionBtn = h(
          'button',
          {
            type: 'button',
            class: 'vnext-pill-btn is-accent',
            'data-radar-mark-paid': ev.id,
            onClick: () => {
              if (insideModal) closeModal();
              openConfirmFixedAmountModal({ item: fixedItem, formatMoney: formatCents, onConfirmed: onChanged });
            },
          },
          tr('Confirmar', 'Confirm')
        );
        extraFixedBtns = [
          h(
            'button',
            {
              type: 'button',
              class: 'vnext-pill-btn',
              'data-radar-reschedule': ev.id,
              onClick: () => {
                if (insideModal) closeModal();
                openMiniCalendarRescheduleModal({
                  id: fixedItem.id,
                  itemType: fixedItem.itemType,
                  title: fixedItem.title,
                  ym: fixedItem.ym,
                  currentIso: fixedItem.scheduledDate,
                  onSaved: onChanged,
                });
              },
            },
            tr('Cambiar día', 'Change day')
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'vnext-pill-btn',
              'data-radar-skip-once': ev.id,
              onClick: async () => {
                try {
                  await dispatchAction(
                    'treasury.recurring.skip_once',
                    { id: fixedItem.id, item_type: fixedItem.itemType, date: fixedItem.scheduledDate, skip: true },
                    { recordUndo: false }
                  );
                  showToast(tr(`"${ev.title}" omitido solo este mes.`, `"${ev.title}" skipped this month.`), 'info', 2000);
                  if (insideModal) closeModal();
                  onChanged?.();
                } catch (err) {
                  showToast(err?.message || tr('No se pudo omitir.', 'Could not skip.'), 'error');
                }
              },
            },
            tr('Omitir', 'Skip')
          ),
        ];
      } else if (ev.kind === 'durable') {
        primaryActionBtn = h(
          'button',
          {
            type: 'button',
            class: 'vnext-pill-btn is-accent',
            onClick: () => {
              if (insideModal) closeModal();
              window.__apexStockJump = { kind: 'durable', query: ev.raw?.name || '' };
              window.__aegisNavigateToApp?.('finance', 'stock');
            },
          },
          tr('Ir al bien', 'Open asset')
        );
      } else if (ev.kind === 'pantry') {
        primaryActionBtn = h(
          'button',
          {
            type: 'button',
            class: 'vnext-pill-btn is-accent',
            onClick: () => {
              if (insideModal) closeModal();
              window.__apexStockJump = { kind: 'consumable', query: ev.raw?.name || '' };
              window.__aegisNavigateToApp?.('finance', 'stock');
            },
          },
          tr('Ver producto', 'View item')
        );
      } else if (ev.kind === 'vault_doc') {
        primaryActionBtn = h(
          'button',
          {
            type: 'button',
            class: 'vnext-pill-btn is-accent',
            onClick: async () => {
              if (ev.raw?.attachment_rel) {
                try {
                  await callOpenVaultDocFile(ev.raw.attachment_rel);
                  return;
                } catch (_) {}
              }
              if (insideModal) closeModal();
              window.__apexStockJump = { kind: 'documents', query: ev.raw?.title || '' };
              window.__aegisNavigateToApp?.('finance', 'stock');
            },
          },
          ev.raw?.attachment_rel ? tr('Abrir documento', 'Open document') : tr('Ver en Bóveda', 'Open Vault')
        );
      } else if (ev.kind === 'task_due') {
        primaryActionBtn = h(
          'button',
          {
            type: 'button',
            class: 'vnext-pill-btn is-accent',
            'data-radar-complete-task': ev.id,
            onClick: async () => {
              try {
                await dispatchAction('task.toggle', { id: ev.raw?.id, completed: true }, { recordUndo: false });
                showToast(tr('✓ Tarea completada.', '✓ Task completed.'), 'success', 1800);
                if (insideModal) closeModal();
                onChanged?.();
              } catch (err) {
                showToast(err?.message || tr('No se pudo completar la tarea.', 'Could not complete task.'), 'error');
              }
            },
          },
          tr('Completar', 'Complete')
        );
      } else if (ev.kind === 'birthday') {
        primaryActionBtn = h(
          'button',
          {
            type: 'button',
            class: 'vnext-pill-btn is-accent',
            onClick: () => {
              if (insideModal) closeModal();
              window.__aegisNavigateToApp?.('command', 'contacts');
            },
          },
          tr('Ver contacto', 'View contact')
        );
      } else if (ev.kind === 'lent_item') {
        primaryActionBtn = h(
          'button',
          {
            type: 'button',
            class: 'vnext-pill-btn is-accent',
            onClick: () => {
              if (insideModal) closeModal();
              if (ev.lentSource === 'boardgames') {
                window.__aegisNavigateToApp?.('entertainment', 'boardgames');
              } else {
                window.__apexStockJump = { kind: ev.raw?.kind || 'durable', query: ev.raw?.name || '' };
                window.__aegisNavigateToApp?.('finance', 'stock');
              }
            },
          },
          tr('Ver préstamo', 'View loan')
        );
      } else {
        primaryActionBtn = h(
          'button',
          {
            type: 'button',
            class: 'vnext-pill-btn is-accent',
            onClick: () => {
              if (insideModal) closeModal();
              window.__aegisNavigateToApp?.('finance', 'movements');
            },
          },
          tr('Ver tarjetas', 'View cards')
        );
      }

      return h(
        'div',
        { class: 'sec-audit-row', 'data-radar-row-kind': ev.kind, style: { flexWrap: 'wrap' } },
        h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: '3px', minWidth: '0', flex: '1 1 220px' } },
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
            h('strong', { style: { fontSize: '12.5px' } }, ev.title),
            buildDaysBadge(ev.days),
            ev.pendingConfirmation
              ? h(
                  'span',
                  { class: `apex-pending-pill${(ev.windowLeft ?? 0) <= 1 ? ' is-urgent' : ''}` },
                  ev.windowLeft > 0
                    ? tr(`Confirmar (${ev.windowLeft}d)`, `Confirm (${ev.windowLeft}d)`)
                    : tr('Plazo 7d vencido', '7d passed')
                )
              : null
          ),
          h(
            'span',
            { class: 'sub-hint mono', style: { fontSize: '11px' } },
            `${ev.sourceLabel} · ${ev.dateIso}${ev.amountCents > 0 ? ` · ${privacy ? '••••' : formatCents(ev.amountCents)}` : ''}`
          )
        ),
        h(
          'div',
          { style: { display: 'inline-flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
          primaryActionBtn,
          ...extraFixedBtns,
          addTodayBtn
        )
      );
    })
  );
}

export function openUnifiedRadarModal({ scope = 'finance', onChanged } = {}) {
  const host = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '12px' }, 'data-radar-modal': '1', 'data-radar-scope': scope });
  const descText =
    scope === 'growth'
      ? tr(
          'Tareas con fecha límite, cumpleaños próximos, juegos prestados y documentos personales (30 días).',
          'Tasks with deadlines, upcoming birthdays, lent games, and personal documents (30 days).'
        )
      : scope === 'finance'
        ? tr(
            'Servicios fijos impagos, vencimientos de tarjetas, seguros/garantías/services de Bienes Durables (30 días) y Despensa próxima a vencer (14 días).',
            'Unpaid recurring bills, credit card due dates, Durable asset insurance/warranty/maintenance (30d), and Pantry items expiring within 14d.'
          )
        : tr(
            'Todos los vencimientos próximos en los siguientes 30 días.',
            'All upcoming due dates in the next 30 days.'
          );
  const titleText =
    scope === 'growth'
      ? tr('Radar Personal (Próximos 30 días)', 'Personal Radar (Next 30 Days)')
      : scope === 'finance'
        ? tr('Radar Financiero (Próximos 30 días)', 'Financial Radar (Next 30 Days)')
        : tr('Radar de Vencimientos (Próximos 30 días)', 'Expiration Radar (Next 30 Days)');

  const repaint = () => {
    clear(host);
    const events = computeUnifiedRadarEvents(store.commandState, { scope });
    host.append(
      h('p', { class: 'sub-hint', style: { margin: '0' } }, descText),
      buildRadarListNode(events, {
        insideModal: true,
        onChanged: () => {
          repaint();
          onChanged?.();
        },
      })
    );
  };
  repaint();
  openModal({
    title: titleText,
    width: '680px',
    body: host,
    footer: [
      h('button', { type: 'button', class: 'vnext-pill-btn is-accent', onClick: () => closeModal() }, tr('Cerrar', 'Close')),
    ],
  });
}

export function buildRadarPillButton({ scope = 'finance', onChanged } = {}) {
  const events = computeUnifiedRadarEvents(store.commandState, { scope });
  const urgent = events.filter((e) => e.days <= 7).length;
  return h(
    'button',
    {
      type: 'button',
      class: `vnext-pill-btn ${urgent > 0 ? 'is-accent' : ''}`,
      'data-open-radar-btn': '1',
      'data-radar-scope': scope,
      'data-tour': 'finance.radar',
      title:
        scope === 'finance'
          ? tr('Ver Radar Financiero de Vencimientos (30 días)', 'Open 30-Day Financial Expiration Radar')
          : tr('Ver Radar de Vencimientos (30 días)', 'Open 30-Day Expiration Radar'),
      onClick: () => openUnifiedRadarModal({ scope, onChanged }),
    },
    lucideIcon('bell', 14),
    h('span', null, tr('Radar 30d', '30d Radar')),
    h('span', { class: 'code-pill vnext-num', style: { marginLeft: '2px' } }, String(events.length))
  );
}

export function buildCollapsibleRadarWidget({ scope = 'growth', defaultCollapsed = false, onChanged } = {}) {
  const events = computeUnifiedRadarEvents(store.commandState, { scope });
  let expanded = defaultCollapsed ? false : events.length > 0;
  const wrap = h('section', {
    class: 'visual-section-card',
    ...(scope === 'growth' ? { 'data-growth-radar-widget': '1' } : { 'data-finance-radar-widget': '1' }),
    'data-radar-scope': scope,
    style: { gap: '10px' },
  });

  const headingTitle =
    scope === 'finance'
      ? tr('Radar Financiero (30 días)', 'Financial Radar (30 days)')
      : scope === 'growth'
        ? tr('Radar Personal (30 días)', 'Personal Radar (30 days)')
        : tr('Radar de Vencimientos (30 días)', '30-Day Expiration Radar');

  const renderInner = () => {
    clear(wrap);
    const curEvents = computeUnifiedRadarEvents(store.commandState, { scope });
    wrap.append(
      h(
        'div',
        { class: 'sec-row' },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
          lucideIcon('bell', 15),
          h('strong', { style: { fontSize: '13.5px' } }, headingTitle),
          h('span', { class: 'code-pill vnext-num' }, String(curEvents.length))
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'vnext-pill-btn',
            'data-growth-radar-toggle': '1',
            onClick: () => {
              expanded = !expanded;
              renderInner();
            },
          },
          expanded ? tr('Ocultar', 'Hide') : tr('Desplegar', 'Expand')
        )
      )
    );
    if (expanded) {
      wrap.append(
        buildRadarListNode(curEvents, {
          insideModal: false,
          onChanged: () => {
            renderInner();
            onChanged?.();
          },
        })
      );
    }
  };
  renderInner();
  return wrap;
}
