/**
 * AEGIS — Submódulo de Finanzas: Utilidades Diarias (Rondas 22 & 23)
 * - Tope Diario Seguro ("¿Cuánto puedo gastar hoy?") con ciclos configurables (cycle_mode / custom_pay_day) y botón `?` EU5.
 * - "Me deben / Debo" + modalidad "Dividir cuenta / Vaquita" (Pagué yo -> me deben | Pagó otro -> debo) con Deshacer real (5s).
 * - Alerta condicional "Vencimiento antes del cobro" solo ante descalce real.
 */

import { h } from '../../dom.js';
import { dispatchAction, formatCents, store } from '../../state.js';
import { showToast } from '../../components/toast.js';
import { buildHelpQBtn } from './explain.js';
import { financeIconSvg, safeInt, trText } from './icons.js';
import { diffMonthsYm, listRecurringDatesForYm } from './calendar-math.js';
import { getFriendContacts, openVaquitaModal } from '../contacts.js';

/**
 * Calcula "Falta Pagar este mes" unificado para Fórmula del Mes, Saldo Libre Real Hoy y Tope Diario Seguro.
 * Deduplica resúmenes/boletas de tarjeta vs. cuotas de tarjeta estrictamente por clave (card_id + período), jamás por monto.
 */
export function computeTotalPendingMonthCommitmentsCents({
  ym = '',
  obligations = [],
  recurring = [],
  installments = [],
  loans = [],
  transactions = [],
  subAccounts = [],
  resolveDueState = null,
} = {}) {
  const _nowDt = new Date();
  const _localYm = `${_nowDt.getFullYear()}-${String(_nowDt.getMonth() + 1).padStart(2, '0')}`;
  const activeYm = /^\d{4}-\d{2}$/.test(String(ym || ''))
    ? String(ym)
    : _localYm;

  const safeTx = Array.isArray(transactions) ? transactions : [];
  const monthTx = safeTx.filter((t) => t && !t.deleted_at && String(t.date || '').startsWith(activeYm));

  const matchedRecDates = new Set();
  const matchedRecIds = new Set();
  const matchedRecConcepts = new Set();
  const matchedOblIds = new Set();
  const matchedLoanIds = new Set();

  for (const tx of monthTx) {
    if (tx.recurring_id && tx.date) matchedRecDates.add(`${tx.recurring_id}::${String(tx.date).slice(0, 10)}`);
    if (tx.recurring_id) matchedRecIds.add(String(tx.recurring_id));
    if (tx.concept) matchedRecConcepts.add(`${tx.kind}::${String(tx.concept).trim().toLowerCase()}`);
    if (tx.obligation_id) matchedOblIds.add(String(tx.obligation_id));
    if (tx.loan_id) matchedLoanIds.add(String(tx.loan_id));
  }

  const creditCardAccIds = new Set(
    (Array.isArray(subAccounts) ? subAccounts : [])
      .filter((a) => a && a.is_credit_card)
      .map((a) => String(a.id))
  );

  // 1. Boletas y Servicios pendientes del mes + boletas Adeudadas (pago único) sin pagar
  const cardStatementKeys = new Set();
  let pendingOblCents = 0;
  let pendingOverdueOblCents = 0;

  for (const ob of Array.isArray(obligations) ? obligations : []) {
    if (!ob || ob.deleted_at) continue;
    const termYm = String(ob.terminated_after_ym || '').trim().slice(0, 7);
    if (termYm && activeYm > termYm) continue;
    if (Array.isArray(ob.skipped_months) && ob.skipped_months.includes(activeYm)) continue;
    const isOverdueOnce = Boolean(ob.is_overdue_once);
    const isPaid =
      (typeof resolveDueState === 'function' ? Boolean(resolveDueState(ob)?.isPaid) : false) ||
      String(ob.paid_ym || '') === activeYm ||
      (isOverdueOnce && ob.status === 'paid') ||
      (ob.status === 'paid' && !ob.paid_ym) ||
      matchedOblIds.has(String(ob.id));
    if (isPaid) continue;

    const amt = Math.max(0, safeInt(ob.amount_cents, 0));
    if (amt <= 0) continue;

    if (isOverdueOnce) {
      pendingOverdueOblCents += amt;
    } else {
      pendingOblCents += amt;
    }

    const catLow = String(ob.category || '').toLowerCase();
    const cardKey = String(ob.card_id || (creditCardAccIds.has(String(ob.account_id || '')) ? ob.account_id : '') || '');
    if (cardKey && (catLow.includes('tarjeta') || catLow.includes('card') || creditCardAccIds.has(cardKey) || Boolean(ob.card_id))) {
      cardStatementKeys.add(`${cardKey}::${activeYm}`);
    }
  }

  // 2. Gastos Fijos recurrentes del mes aún no aplicados/pagados ni omitidos
  let pendingRecurringCents = 0;
  for (const rec of Array.isArray(recurring) ? recurring : []) {
    if (!rec || rec.deleted_at || rec.kind === 'income') continue;
    const amt = Math.max(0, safeInt(rec.amount_cents, 0));
    if (amt <= 0) continue;
    const scheduledDates = listRecurringDatesForYm(rec, activeYm);
    const skippedSet = new Set(Array.isArray(rec.skipped_dates) ? rec.skipped_dates : []);
    const conceptKey = `expense::${String(rec.concept || rec.title || '').trim().toLowerCase()}`;

    let remCount = 0;
    for (const dt of scheduledDates) {
      if (skippedSet.has(dt)) continue;
      if (matchedRecDates.has(`${rec.id}::${dt}`)) continue;
      if (scheduledDates.length === 1 && (matchedRecIds.has(String(rec.id)) || matchedRecConcepts.has(conceptKey))) continue;
      if (rec.last_applied_date === dt || (scheduledDates.length === 1 && rec.last_applied_month === activeYm)) continue;
      remCount += 1;
    }
    pendingRecurringCents += amt * remCount;
  }

  // 3. Compras en Cuotas pendientes del mes — deduplicando estrictamente por clave (card_id + período)
  let pendingInstallmentsCents = 0;
  let deduplicatedCardInstallmentsCount = 0;
  for (const inst of Array.isArray(installments) ? installments : []) {
    if (!inst || inst.deleted_at) continue;
    const totalC = Math.max(1, safeInt(inst.total_cuotas, 1));
    const paidC = Math.max(0, Math.min(totalC, safeInt(inst.paid_cuotas, 0)));
    if (paidC >= totalC) continue;
    const startYm = /^\d{4}-\d{2}$/.test(String(inst.start_ym || '')) ? String(inst.start_ym) : activeYm;
    const mDiff = diffMonthsYm(startYm, activeYm);
    if (mDiff < 0 || mDiff >= totalC) continue;
    const cuotaNum = mDiff + 1;
    if (cuotaNum <= paidC) continue;

    const instCardKey = String(inst.card_id || (creditCardAccIds.has(String(inst.account_id || '')) ? inst.account_id : '') || '');
    if (instCardKey && cardStatementKeys.has(`${instCardKey}::${activeYm}`)) {
      deduplicatedCardInstallmentsCount += 1;
      continue;
    }
    pendingInstallmentsCents += Math.max(0, safeInt(inst.cuota_cents, 0));
  }

  // 4. Cuotas mensuales de préstamos activos c/cuotas no pagadas aún en activeYm
  let pendingLoansCents = 0;
  for (const ln of Array.isArray(loans) ? loans : []) {
    if (!ln || ln.deleted_at || ln.status === 'paid_off') continue;
    const isFlex = Boolean(ln.flexible_no_installments) || ln.amortization_system === 'flexible' || safeInt(ln.total_installments, 0) === 0;
    if (isFlex) continue;
    const remInst = safeInt(ln.remaining_installments ?? ln.cuotas_restantes, 0);
    if (remInst <= 0) continue;
    if (matchedLoanIds.has(String(ln.id)) || String(ln.last_paid_ym || '') === activeYm) continue;
    const cuotaCents = Math.max(0, safeInt(ln.monthly_payment_cents ?? ln.monthly_installment_cents ?? ln.installment_cents ?? ln.cuota_cents, 0));
    pendingLoansCents += cuotaCents;
  }

  const totalPendingCents =
    pendingOblCents + pendingOverdueOblCents + pendingRecurringCents + pendingInstallmentsCents + pendingLoansCents;

  return {
    totalPendingCents,
    pendingOblCents,
    pendingOverdueOblCents,
    pendingRecurringCents,
    pendingInstallmentsCents,
    pendingLoansCents,
    deduplicatedCardInstallmentsCount,
  };
}

function parseAmountToCents(raw) {
  const s = String(raw || '').trim().replace(/\s+/g, '');
  if (!s) return 0;
  let normalized = s;
  if (normalized.includes(',') && normalized.includes('.')) {
    if (normalized.lastIndexOf(',') > normalized.lastIndexOf('.')) {
      normalized = normalized.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = normalized.replace(/,/g, '');
    }
  } else if (normalized.includes(',')) {
    const parts = normalized.split(',');
    if (parts.length === 2 && parts[1].length <= 2) {
      normalized = `${parts[0].replace(/\./g, '')}.${parts[1]}`;
    } else {
      normalized = normalized.replace(/,/g, '');
    }
  } else if (normalized.includes('.')) {
    if (/^\d{1,3}(?:\.\d{3})+$/.test(normalized)) {
      normalized = normalized.replace(/\./g, '');
    }
  }
  const num = Number(normalized);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.round(num * 100);
}

function normalizeCycleMode(raw) {
  const v = String(raw || 'end_of_month').trim().toLowerCase();
  if (v === 'weekly') return 'weekly';
  if (v === 'biweekly') return 'biweekly';
  if (v === 'custom_day' || v === 'payday') return 'custom_day';
  return 'end_of_month';
}

function isoFromDateObj(dt) {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function resolveDueIsoInMonth(dueDay, ymStr) {
  const _nowR = new Date();
  const _localYmR = `${_nowR.getFullYear()}-${String(_nowR.getMonth() + 1).padStart(2, '0')}`;
  const safeYm = /^\d{4}-\d{2}$/.test(String(ymStr || '')) ? String(ymStr) : _localYmR;
  const [yy, mm] = safeYm.split('-').map((n) => Number(n));
  const maxDay = new Date(yy, mm, 0).getDate();
  const dd = Math.max(1, Math.min(maxDay, safeInt(dueDay, 10)));
  return `${safeYm}-${String(dd).padStart(2, '0')}`;
}

/**
 * Calcula los días restantes del ciclo elegido SIEMPRE incluyendo el día de hoy (>= 1), junto con fecha inicio/fin ISO.
 */
export function computeRemainingDaysInCycle(cycleMode = 'end_of_month', customPayDay = 1, now = new Date()) {
  const mode = normalizeCycleMode(cycleMode);
  const year = now.getFullYear();
  const month = now.getMonth(); // 0..11
  const today = now.getDate();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const safePayday = Math.max(1, Math.min(31, Number(customPayDay) || 1));
  const startIso = isoFromDateObj(new Date(year, month, today));

  if (mode === 'weekly') {
    const dow = now.getDay(); // 0=Dom..6=Sáb
    const rem = dow === 0 ? 1 : 8 - dow; // incluye hoy hasta el domingo inclusive
    const endDt = new Date(year, month, today + rem - 1);
    return {
      days: Math.max(1, rem),
      label: trText('hasta el domingo', 'until Sunday'),
      startIso,
      endIso: isoFromDateObj(endDt),
    };
  }
  if (mode === 'biweekly') {
    if (today <= 15) {
      return {
        days: Math.max(1, 15 - today + 1),
        label: trText('hasta el día 15', 'until the 15th'),
        startIso,
        endIso: isoFromDateObj(new Date(year, month, 15)),
      };
    }
    return {
      days: Math.max(1, daysInMonth - today + 1),
      label: trText('hasta fin de quincena', 'until end of month'),
      startIso,
      endIso: isoFromDateObj(new Date(year, month, daysInMonth)),
    };
  }
  if (mode === 'custom_day') {
    const targetThisMonth = Math.min(safePayday, daysInMonth);
    if (today <= targetThisMonth) {
      return {
        days: Math.max(1, targetThisMonth - today + 1),
        label: trText(`hasta el día ${targetThisMonth} (cobro)`, `until day ${targetThisMonth} (payday)`),
        startIso,
        endIso: isoFromDateObj(new Date(year, month, targetThisMonth)),
      };
    }
    const nextMonthDays = new Date(year, month + 2, 0).getDate();
    const targetNextMonth = Math.min(safePayday, nextMonthDays);
    const rem = (daysInMonth - today + 1) + targetNextMonth;
    return {
      days: Math.max(1, rem),
      label: trText(`hasta el ${targetNextMonth} del próximo mes`, `until day ${targetNextMonth} next month`),
      startIso,
      endIso: isoFromDateObj(new Date(year, month + 1, targetNextMonth)),
    };
  }
  // end_of_month (default)
  return {
    days: Math.max(1, daysInMonth - today + 1),
    label: trText('hasta fin de mes', 'until month end'),
    startIso,
    endIso: isoFromDateObj(new Date(year, month, daysInMonth)),
  };
}

/**
 * Calcula flujo esperado exacto dentro de la ventana [startIso..endIso] del ciclo elegido:
 * suma ingresos fijos recurrentes aún no acreditados cuyas fechas caen dentro del ciclo
 * y resta únicamente compromisos/boletas exigibles antes o dentro del ciclo.
 */
export function computeCycleSafeCapWindow({
  tr = null,
  cycleMode = 'end_of_month',
  customPayDay = 1,
  liquidCents = 0,
  reservedTitheCents = 0,
  fullMonthPendingCents = 0,
  includeFixedIncome = true,
  obligations = null,
  recurring = null,
  installments = null,
  loans = null,
  transactions = null,
  subAccounts = null,
  resolveDueState = null,
  now = new Date(),
} = {}) {
  const { days: remainingDays, label: cycleLabel, startIso, endIso } = computeRemainingDaysInCycle(cycleMode, customPayDay, now);
  const startYm = startIso.slice(0, 7);
  const endYm = endIso.slice(0, 7);
  const ymsInWindow = startYm === endYm ? [startYm] : [startYm, endYm];

  const safeTx = Array.isArray(transactions) ? transactions : (Array.isArray(tr?.transactions) ? tr.transactions : []);
  const recList = Array.isArray(recurring) ? recurring : (Array.isArray(tr?.recurring_items) ? tr.recurring_items : []);
  const oblList = Array.isArray(obligations) ? obligations : (Array.isArray(tr?.obligations) ? tr.obligations : []);
  const instList = Array.isArray(installments) ? installments : (Array.isArray(tr?.installments) ? tr.installments : []);
  const loanList = Array.isArray(loans) ? loans : (Array.isArray(tr?.loans) ? tr.loans : []);
  const accList = Array.isArray(subAccounts) ? subAccounts : (Array.isArray(tr?.accounts) ? tr.accounts : []);

  const matchedRecDates = new Set();
  const matchedRecIdsByYm = new Set();
  const matchedOblIds = new Set();
  const matchedLoanIds = new Set();

  for (const tx of safeTx) {
    if (!tx || tx.deleted_at) continue;
    const txDate = String(tx.date || '').slice(0, 10);
    const txYm = txDate.slice(0, 7);
    if (!ymsInWindow.includes(txYm)) continue;
    if (tx.recurring_id && txDate) matchedRecDates.add(`${tx.recurring_id}::${txDate}`);
    if (tx.recurring_id && txYm) matchedRecIdsByYm.add(`${tx.recurring_id}::${txYm}`);
    if (tx.obligation_id) matchedOblIds.add(String(tx.obligation_id));
    if (tx.loan_id) matchedLoanIds.add(String(tx.loan_id));
  }

  // 1. Ingresos Fijos esperados dentro del ciclo (ej. sueldo semanal/quincenal/mensual) aún no acreditados
  let upcomingFixedIncomeCents = 0;
  for (const rec of recList) {
    if (!rec || rec.deleted_at || rec.kind !== 'income') continue;
    const amt = Math.max(0, safeInt(rec.amount_cents, 0));
    if (amt <= 0) continue;
    const skippedSet = new Set(Array.isArray(rec.skipped_dates) ? rec.skipped_dates : []);
    for (const ymKey of ymsInWindow) {
      const dates = listRecurringDatesForYm(rec, ymKey);
      for (const dt of dates) {
        if (dt < startIso || dt > endIso) continue;
        if (skippedSet.has(dt)) continue;
        if (matchedRecDates.has(`${rec.id}::${dt}`)) continue;
        if (dates.length === 1 && matchedRecIdsByYm.has(`${rec.id}::${ymKey}`)) continue;
        if (rec.last_applied_date === dt || (dates.length === 1 && rec.last_applied_month === ymKey)) continue;
        upcomingFixedIncomeCents += amt;
      }
    }
  }

  // 2. Compromisos (boletas, gastos fijos, cuotas y préstamos c/cuota) que vencen dentro del ciclo [<= endIso]
  const creditCardAccIds = new Set(
    accList.filter((a) => a && a.is_credit_card).map((a) => String(a.id))
  );
  const cardStatementKeys = new Set();
  let cycleOblCents = 0;

  for (const ob of oblList) {
    if (!ob || ob.deleted_at) continue;
    const obYms = startYm !== endYm ? [startYm, endYm] : [startYm];
    const isOverdueOnce = Boolean(ob.is_overdue_once);
    const amt = Math.max(0, safeInt(ob.amount_cents, 0));
    if (amt <= 0) continue;
    let countedForOb = false;
    for (const ymKey of obYms) {
      const termYm = String(ob.terminated_after_ym || '').trim().slice(0, 7);
      if (termYm && ymKey > termYm) continue;
      if (Array.isArray(ob.skipped_months) && ob.skipped_months.includes(ymKey)) continue;
      const isPaid =
        (typeof resolveDueState === 'function' ? Boolean(resolveDueState(ob, now, ymKey)?.isPaid) : false) ||
        String(ob.paid_ym || '') === ymKey ||
        (isOverdueOnce && ob.status === 'paid') ||
        (ob.status === 'paid' && !ob.paid_ym) ||
        (ymKey === startYm && matchedOblIds.has(String(ob.id)));
      if (isPaid) continue;
      const dueIso = resolveDueIsoInMonth(safeInt(ob.due_day, 10), ymKey);
      if (isOverdueOnce || (dueIso <= endIso && (ymKey === startYm || dueIso >= startIso)) || cycleMode === 'end_of_month') {
        if (!countedForOb) {
          cycleOblCents += amt;
          countedForOb = true;
        }
      }
      const catLow = String(ob.category || '').toLowerCase();
      const cardKey = String(ob.card_id || (creditCardAccIds.has(String(ob.account_id || '')) ? ob.account_id : '') || '');
      if (cardKey && (catLow.includes('tarjeta') || catLow.includes('card') || creditCardAccIds.has(cardKey) || Boolean(ob.card_id))) {
        cardStatementKeys.add(`${cardKey}::${ymKey}`);
      }
    }
  }

  let cycleRecExpCents = 0;
  for (const rec of recList) {
    if (!rec || rec.deleted_at || rec.active === false || rec.kind === 'income') continue;
    const amt = Math.max(0, safeInt(rec.amount_cents, 0));
    if (amt <= 0) continue;
    const skippedSet = new Set(Array.isArray(rec.skipped_dates) ? rec.skipped_dates : []);
    for (const ymKey of ymsInWindow) {
      const dates = listRecurringDatesForYm(rec, ymKey);
      for (const dt of dates) {
        if (dt > endIso) continue;
        if (skippedSet.has(dt)) continue;
        if (matchedRecDates.has(`${rec.id}::${dt}`)) continue;
        if (dates.length === 1 && matchedRecIdsByYm.has(`${rec.id}::${ymKey}`)) continue;
        if (rec.last_applied_date === dt || (dates.length === 1 && rec.last_applied_month === ymKey)) continue;
        if (dt < startIso && ymKey !== startYm) continue;
        cycleRecExpCents += amt;
      }
    }
  }

  let cycleInstCents = 0;
  if (cycleMode === 'end_of_month' || cycleMode === 'custom_day' || now.getDate() <= 15) {
    for (const inst of instList) {
      if (!inst || inst.deleted_at) continue;
      const totalC = Math.max(1, safeInt(inst.total_cuotas ?? inst.total_installments, 1));
      const paidC = Math.max(0, Math.min(totalC, safeInt(inst.paid_cuotas ?? inst.paid_installments, 0)));
      if (paidC >= totalC) continue;
      const instCardKey = String(inst.card_id || (creditCardAccIds.has(String(inst.account_id || '')) ? inst.account_id : '') || '');
      if (instCardKey && cardStatementKeys.has(`${instCardKey}::${startYm}`)) continue;
      const startInstYm = /^\d{4}-\d{2}$/.test(String(inst.start_ym || '')) ? String(inst.start_ym) : startYm;
      const mDiff = diffMonthsYm(startInstYm, startYm);
      if (mDiff >= 0 && mDiff < totalC && mDiff + 1 > paidC) {
        cycleInstCents += Math.max(0, safeInt(inst.cuota_cents ?? inst.installment_cents, 0));
      }
    }
  }

  let cycleLoanCents = 0;
  for (const ln of loanList) {
    if (!ln || ln.deleted_at || ln.status === 'paid_off') continue;
    const isFlex = Boolean(ln.flexible_no_installments) || ln.amortization_system === 'flexible' || safeInt(ln.total_installments, 0) === 0;
    const remLn = safeInt(ln.remaining_installments ?? ln.cuotas_restantes, 0);
    if (isFlex || remLn <= 0) continue;
    if (matchedLoanIds.has(String(ln.id)) || String(ln.last_paid_ym || '') === startYm) continue;
    cycleLoanCents += Math.max(0, safeInt(ln.monthly_payment_cents ?? ln.monthly_installment_cents ?? ln.installment_cents ?? ln.cuota_cents, 0));
  }

  const cycleCommitmentsCents =
    cycleMode === 'end_of_month' && fullMonthPendingCents > 0
      ? Math.max(fullMonthPendingCents, cycleOblCents + cycleRecExpCents)
      : cycleOblCents + cycleRecExpCents + cycleInstCents + cycleLoanCents;

  const addedIncomeCents = includeFixedIncome ? upcomingFixedIncomeCents : 0;
  const availableCycleCents = safeInt(liquidCents, 0) + addedIncomeCents - cycleCommitmentsCents - Math.max(0, safeInt(reservedTitheCents, 0));
  const dailyCapCents = Math.floor(Math.max(0, availableCycleCents) / Math.max(1, remainingDays));

  return {
    remainingDays,
    cycleLabel,
    startIso,
    endIso,
    liquidCents: safeInt(liquidCents, 0),
    upcomingFixedIncomeCents,
    addedIncomeCents,
    cycleCommitmentsCents,
    reservedTitheCents: Math.max(0, safeInt(reservedTitheCents, 0)),
    availableCycleCents,
    dailyCapCents,
  };
}

/**
 * Tarjeta Bento: "¿Cuánto puedo gastar hoy?" (Tope Diario Seguro).
 */
export function buildDailySafeCapCard({
  tr,
  freeCashTodayCents = 0,
  obligationsPendingCents = 0,
  liquidCents = 0,
  reservedTitheCents = 0,
  subAccounts = [],
  transactions = [],
  resolveDueState = null,
  onRefresh = null,
} = {}) {
  const cfg = tr?.daily_cap_config && typeof tr.daily_cap_config === 'object' ? tr.daily_cap_config : {};
  let activeCycle = normalizeCycleMode(cfg.cycle_mode || cfg.cycle);
  const defaultPayday = Number(cfg.custom_pay_day || cfg.custom_payday || tr?.salary_profile?.payday || 1);
  let activePayday = Math.max(1, Math.min(31, Number.isFinite(defaultPayday) ? defaultPayday : 1));
  let includeFixedIncome = cfg.include_fixed_income !== false;

  const host = h('section', {
    class: 'fin-bento-card fin-daily-cap-card',
    'data-fin-panel-id': 'panel_daily_cap',
    'data-daily-safe-cap': '1',
  });

  const saveCycle = async (nextCycle, nextPayday = activePayday, nextIncFixed = includeFixedIncome) => {
    const cleanMode = normalizeCycleMode(nextCycle);
    const cleanDay = Math.max(1, Math.min(31, Number(nextPayday) || 1));
    const cleanIncFixed = Boolean(nextIncFixed);
    activeCycle = cleanMode;
    activePayday = cleanDay;
    includeFixedIncome = cleanIncFixed;
    if (store.commandState?.treasury) {
      store.commandState.treasury.daily_cap_config = {
        cycle_mode: cleanMode,
        custom_pay_day: cleanDay,
        include_fixed_income: cleanIncFixed,
      };
    }
    renderInner();
    try {
      await dispatchAction(
        'treasury.config',
        {
          daily_cap_config: {
            cycle_mode: cleanMode,
            custom_pay_day: cleanDay,
            include_fixed_income: cleanIncFixed,
          },
        },
        { recordUndo: false, silent: true }
      );
    } catch (err) {
      showToast(err?.message || trText('No se pudo guardar el ciclo.', 'Could not save cycle.'), 'error');
    }
  };

  const renderInner = () => {
    host.replaceChildren();
    const hasRichCycleData =
      tr && (Array.isArray(tr.recurring_items) || Array.isArray(tr.obligations));
    const win = hasRichCycleData
      ? computeCycleSafeCapWindow({
          tr,
          cycleMode: activeCycle,
          customPayDay: activePayday,
          liquidCents,
          reservedTitheCents,
          fullMonthPendingCents: obligationsPendingCents,
          includeFixedIncome,
          transactions,
          subAccounts,
          resolveDueState,
        })
      : (() => {
          const base = computeRemainingDaysInCycle(activeCycle, activePayday);
          const safeFree = safeInt(freeCashTodayCents, 0);
          return {
            remainingDays: base.days,
            cycleLabel: base.label,
            startIso: base.startIso,
            endIso: base.endIso,
            liquidCents: safeInt(liquidCents, 0),
            upcomingFixedIncomeCents: 0,
            addedIncomeCents: 0,
            cycleCommitmentsCents: safeInt(obligationsPendingCents, 0),
            reservedTitheCents: Math.max(0, safeInt(reservedTitheCents, 0)),
            availableCycleCents: safeFree,
            dailyCapCents: Math.floor(Math.max(0, safeFree) / Math.max(1, base.days)),
          };
        })();

    const remainingDays = win.remainingDays;
    const cycleLabel = win.cycleLabel;
    const safeFreeCents = Math.max(0, safeInt(win.availableCycleCents, 0));
    const isTight = win.availableCycleCents <= 0;
    const dailyCapCents = win.dailyCapCents;

    const helpBtn = buildHelpQBtn({
      title: trText('Tope Diario Seguro ("¿Cuánto puedo gastar hoy?")', 'Safe Daily Cap ("How much can I spend today?")'),
      icon: 'calculator',
      summary: trText(
        `Divide tu disponible real del ciclo (${formatCents(win.availableCycleCents)}) entre los ${remainingDays} días restantes (${cycleLabel}, hoy incluido) = ${formatCents(dailyCapCents)} / día.`,
        `Divides your real cycle budget (${formatCents(win.availableCycleCents)}) across ${remainingDays} remaining days (${cycleLabel}, incl. today) = ${formatCents(dailyCapCents)} / day.`
      ),
      note: trText(
        `Cuenta exacta del ciclo: Liquidez hoy (${formatCents(win.liquidCents)})${win.addedIncomeCents > 0 ? ` + Ingresos fijos por cobrar en el ciclo (${formatCents(win.addedIncomeCents)})` : ''} − Compromisos del ciclo (${formatCents(win.cycleCommitmentsCents)}) = ${formatCents(win.availableCycleCents)} ÷ ${remainingDays} días.`,
        `Exact cycle math: Cash today (${formatCents(win.liquidCents)})${win.addedIncomeCents > 0 ? ` + Upcoming cycle fixed income (${formatCents(win.addedIncomeCents)})` : ''} − Cycle bills (${formatCents(win.cycleCommitmentsCents)}) = ${formatCents(win.availableCycleCents)} ÷ ${remainingDays} days.`
      ),
      tooltip: trText('Ver fórmula con tus números reales', 'See formula with your real numbers'),
    });
    helpBtn.setAttribute('data-daily-cap-help', '1');

    const cycles = [
      { id: 'end_of_month', label: trText('Fin de mes', 'Month end') },
      { id: 'weekly', label: trText('Semanal', 'Weekly') },
      { id: 'biweekly', label: trText('Quincenal', 'Biweekly') },
      { id: 'custom_day', label: trText('Día de cobro', 'Payday') },
    ];

    const chkIncludeFixed = h('input', {
      type: 'checkbox',
      checked: includeFixedIncome,
      'data-daily-cap-include-fixed': '1',
      onChange: () => void saveCycle(activeCycle, activePayday, Boolean(chkIncludeFixed.checked)),
    });

    const paydaySelect =
      activeCycle === 'custom_day'
        ? h(
            'label',
            { style: { display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '11px', color: 'var(--text-muted)', paddingLeft: '4px' } },
            trText('Día:', 'Day:'),
            h(
              'select',
              {
                class: 'input',
                'data-daily-payday-select': '1',
                style: { width: '58px', padding: '3px 6px', fontSize: '11.5px' },
                value: String(activePayday),
                onChange: (e) => void saveCycle('custom_day', Number(e.target.value) || 1, includeFixedIncome),
              },
              ...Array.from({ length: 31 }, (_, i) => i + 1).map((d) =>
                h('option', { value: String(d), selected: d === activePayday }, String(d))
              )
            )
          )
        : null;

    host.append(
      h(
        'div',
        { class: 'fin-daily-cap-head' },
        h(
          'div',
          { class: 'fin-daily-cap-title-wrap' },
          h('span', { class: 'fin-daily-cap-icon' }, financeIconSvg('calculator', 15)),
          h('strong', { class: 'fin-daily-cap-title' }, trText('¿Cuánto puedo gastar hoy?', 'How much can I spend today?')),
          helpBtn
        ),
        h(
          'div',
          { class: 'fin-daily-cap-cycles', role: 'group', 'aria-label': trText('Ciclo del tope diario', 'Daily cap cycle') },
          ...cycles.map((c) =>
            h(
              'button',
              {
                type: 'button',
                class: `fin-daily-cycle-pill ${activeCycle === c.id ? 'is-active' : ''}`,
                'data-daily-cycle': c.id,
                'aria-pressed': activeCycle === c.id ? 'true' : 'false',
                onClick: () => {
                  if (activeCycle !== c.id) void saveCycle(c.id, activePayday, includeFixedIncome);
                },
              },
              c.label
            )
          ),
          paydaySelect
        )
      ),
      h(
        'div',
        { class: 'fin-daily-cap-body' },
        h(
          'div',
          { class: 'fin-daily-cap-amount-block' },
          h(
            'span',
            {
              class: `fin-daily-cap-value mono ${isTight ? 'is-tight' : ''}`,
              'data-daily-cap-value': String(dailyCapCents),
            },
            formatCents(dailyCapCents)
          ),
          h('span', { class: 'fin-daily-cap-unit' }, trText('/ día', '/ day'))
        ),
        h(
          'div',
          { class: 'fin-daily-cap-meta' },
          isTight
            ? h(
                'span',
                { class: 'fin-daily-cap-warning' },
                trText(
                  `Compromisos del ciclo (${formatCents(win.cycleCommitmentsCents)}) cubren tu disponible (${formatCents(win.liquidCents + win.addedIncomeCents)}).`,
                  `Cycle bills (${formatCents(win.cycleCommitmentsCents)}) exceed cycle funds (${formatCents(win.liquidCents + win.addedIncomeCents)}).`
                )
              )
            : h(
                'span',
                { class: 'fin-daily-cap-sub' },
                win.addedIncomeCents > 0
                  ? trText(
                      `${formatCents(safeFreeCents)} (incl. +${formatCents(win.addedIncomeCents)} de ingresos fijos del ciclo) ÷ ${remainingDays} días (${cycleLabel}).`,
                      `${formatCents(safeFreeCents)} (incl. +${formatCents(win.addedIncomeCents)} scheduled fixed income) ÷ ${remainingDays} days (${cycleLabel}).`
                    )
                  : trText(
                      `${formatCents(safeFreeCents)} libres ÷ ${remainingDays} ${remainingDays === 1 ? 'día restante' : 'días restantes'} (${cycleLabel}, hoy incluido).`,
                      `${formatCents(safeFreeCents)} free ÷ ${remainingDays} ${remainingDays === 1 ? 'day left' : 'days left'} (${cycleLabel}, incl. today).`
                    )
              ),
          win.upcomingFixedIncomeCents > 0
            ? h(
                'label',
                {
                  style: {
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    fontSize: '11px',
                    color: 'var(--text-muted)',
                    marginTop: '4px',
                    cursor: 'pointer',
                  },
                },
                chkIncludeFixed,
                trText(
                  `Incluir ingresos fijos esperados en el ciclo (+${formatCents(win.upcomingFixedIncomeCents)})`,
                  `Include upcoming fixed income in this cycle (+${formatCents(win.upcomingFixedIncomeCents)})`
                )
              )
            : null
        )
      )
    );
  };

  renderInner();
  return host;
}

/**
 * Propuesta #3: Alerta condicional "Vencimiento antes del cobro".
 * Solo se renderiza cuando existe un descalce real entre fecha de cobro y un vencimiento impago.
 */
export function buildPaydayMismatchAlert({ tr, obligations = [], cards = [], now = new Date() } = {}) {
  const payday = Number(
    tr?.daily_cap_config?.custom_pay_day ||
      tr?.daily_cap_config?.custom_payday ||
      tr?.salary_profile?.payday ||
      0
  );
  if (!Number.isFinite(payday) || payday < 1 || payday > 31) return null;

  const today = now.getDate();
  const year = now.getFullYear();
  const month = now.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const effPayday = Math.min(payday, daysInMonth);

  if (today >= effPayday) return null;

  const mismatches = [];
  const curYmAlert = `${year}-${String(month + 1).padStart(2, '0')}`;
  (obligations || []).forEach((ob) => {
    if (!ob || ob.deleted_at || ob.done || ob.paid) return;
    if (ob.status === 'paid' && (!ob.paid_ym || ob.paid_ym === curYmAlert)) return;
    if (Array.isArray(ob.skipped_months) && ob.skipped_months.includes(curYmAlert)) return;
    const termYm = String(ob.terminated_after_ym || '').trim().slice(0, 7);
    if (termYm && curYmAlert > termYm) return;
    const dueIso = resolveObligationDueDateForYm(ob, curYmAlert);
    const dueDay = Number((dueIso || '').slice(8, 10) || ob.due_day || 0);
    if (dueDay >= today && dueDay < effPayday) {
      mismatches.push({
        label: String(ob.title || ob.name || trText('Servicio / Factura', 'Bill')),
        dueDay,
        amountCents: safeInt(ob.amount_cents, 0),
      });
    }
  });
  (cards || []).forEach((card) => {
    if (!card || card.archived) return;
    const dueDay = Number(card.due_day || 0);
    const balance = safeInt(card.statement_cents || card.current_balance_cents, 0);
    if (dueDay >= today && dueDay < effPayday && balance > 0) {
      mismatches.push({
        label: `${trText('Tarjeta', 'Card')} ${card.name || ''}`.trim(),
        dueDay,
        amountCents: balance,
      });
    }
  });

  if (mismatches.length === 0) return null;
  mismatches.sort((a, b) => a.dueDay - b.dueDay);
  const totalMismatchCents = mismatches.reduce((acc, m) => acc + m.amountCents, 0);
  const preview = mismatches
    .slice(0, 2)
    .map((m) => `${m.label} (día ${m.dueDay})`)
    .join(', ');
  const extra = mismatches.length > 2 ? ` +${mismatches.length - 2}` : '';

  return h(
    'div',
    {
      class: 'fin-payday-mismatch-alert',
      'data-payday-mismatch-alert': '1',
      role: 'status',
    },
    h('span', { class: 'fin-payday-mismatch-icon' }, financeIconSvg('alert-circle', 15)),
    h(
      'div',
      { class: 'fin-payday-mismatch-copy' },
      h(
        'strong',
        null,
        trText(`Vencimiento antes del cobro (día ${effPayday})`, `Due before payday (day ${effPayday})`)
      ),
      h(
        'span',
        null,
        trText(
          `${preview}${extra} vencen antes de tu cobro por ${formatCents(totalMismatchCents)}. Reservá ese margen en tu saldo.`,
          `${preview}${extra} fall due before payday totaling ${formatCents(totalMismatchCents)}. Keep that buffer ready.`
        )
      )
    )
  );
}

/**
 * Tarjeta Bento: "Me deben / Debo" + "Dividir cuenta (Vaquita)" (soporta Pagué yo -> Me deben Y Pagó otro -> Debo).
 * Incluye Deshacer real de 5 segundos llamando a treasury.shared_debt.unsettle.
 */
export function buildSharedDebtsCard({
  tr,
  accounts = [],
  categories = [],
  onRefresh = null,
  compact = false,
} = {}) {
  const debts = Array.isArray(tr?.shared_debts) ? tr.shared_debts : [];
  const pending = debts.filter((d) => d && d.status !== 'settled');
  const settled = debts.filter((d) => d && d.status === 'settled');

  const owedToMeCents = pending
    .filter((d) => d.direction === 'owed_to_me')
    .reduce((acc, d) => acc + safeInt(d.amount_cents, 0), 0);
  const iOweCents = pending
    .filter((d) => d.direction === 'i_owe')
    .reduce((acc, d) => acc + safeInt(d.amount_cents, 0), 0);

  const activeAccounts = (accounts || []).filter((a) => a && !a.archived);
  const defaultAccId =
    (tr?.last_used_account_id && activeAccounts.some((a) => a.id === tr.last_used_account_id)
      ? tr.last_used_account_id
      : activeAccounts[0]?.id) || '';

  const expenseCats = (categories || []).filter((c) => c && c.kind !== 'income');
  const defaultCatId =
    expenseCats.find((c) => c.id === 'leisure' || c.id === 'survival' || c.id === 'general')?.id ||
    expenseCats[0]?.id ||
    'general';

  let formMode = null; // null | 'single' | 'vaquita'
  let vaquitaPayerMode = 'me'; // 'me' (pagué yo -> me deben) | 'other' (pagó otro -> debo)
  let showSettled = false;

  const host = h('section', {
    class: `fin-bento-card fin-shared-debts-card ${compact ? 'is-compact' : ''}`.trim(),
    'data-fin-panel-id': compact ? 'panel_shared_debts' : 'wallet_shared_debts',
    'data-shared-debts-card': '1',
  });

  const renderCard = () => {
    host.replaceChildren();

    const header = h(
      'div',
      { class: 'fin-shared-debts-head' },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
        h('span', { class: 'fin-daily-cap-icon' }, financeIconSvg('coin', 15)),
        h('strong', { style: { fontSize: '14px', color: 'var(--text-primary)' } }, trText('Me deben / Debo', 'Owed to me / I owe')),
        h(
          'span',
          { class: 'fin-shared-summary-pill is-owed mono' },
          `${trText('Me deben:', 'Owed:')} ${formatCents(owedToMeCents)}`
        ),
        h(
          'span',
          { class: 'fin-shared-summary-pill is-owe mono' },
          `${trText('Debo:', 'I owe:')} ${formatCents(iOweCents)}`
        )
      ),
      h(
        'div',
        { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } },
        h(
          'button',
          {
            type: 'button',
            class: `btn btn-xs ${formMode === 'single' ? 'btn-primary' : 'btn-soft'}`,
            'data-shared-debt-add-btn': '1',
            onClick: () => {
              formMode = formMode === 'single' ? null : 'single';
              renderCard();
            },
          },
          trText('+ Anotar', '+ Record')
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-xs btn-soft',
            'data-shared-debt-vaquita-btn': '1',
            onClick: () => {
              openVaquitaModal({
                onSaved: () => {
                  if (typeof onRefresh === 'function') onRefresh();
                },
              });
            },
          },
          trText('Dividir cuenta (Vaquita)', 'Split bill')
        )
      )
    );
    host.appendChild(header);

    // Formulario individual
    if (formMode === 'single') {
      const friendsList = getFriendContacts();
      let selectedFriendId = null;
      const dirSel = h(
        'select',
        { class: 'input', style: { flex: '1 1 130px' } },
        h('option', { value: 'owed_to_me' }, trText('Me deben (presté)', 'Owed to me (lent)')),
        h('option', { value: 'i_owe' }, trText('Debo (me prestaron)', 'I owe (borrowed)'))
      );
      const personInput = h('input', {
        type: 'text',
        class: 'input',
        placeholder: trText('Nombre (ej. Lucas)', 'Name (e.g. Lucas)'),
        style: { flex: '1.2 1 140px' },
        onInput: () => {
          selectedFriendId = null;
        },
      });
      const amountInput = h('input', {
        type: 'text',
        inputmode: 'decimal',
        class: 'input mono',
        placeholder: trText('Monto (ej. 8500)', 'Amount (e.g. 8500)'),
        style: { flex: '1 1 110px' },
      });
      const conceptInput = h('input', {
        type: 'text',
        class: 'input',
        placeholder: trText('Motivo (ej. Asado, fotocopias)', 'Note (e.g. Dinner, copies)'),
        style: { flex: '1.4 1 160px' },
      });
      const accSel = h(
        'select',
        { class: 'input', style: { flex: '1 1 130px' } },
        ...activeAccounts.map((a) =>
          h('option', { value: a.id, selected: a.id === defaultAccId }, a.name || a.id)
        )
      );
      const recordInitialChk = h('input', { type: 'checkbox', checked: false });

      const saveBtn = h(
        'button',
        {
          type: 'button',
          class: 'btn btn-primary btn-xs',
          onClick: async () => {
            const person = personInput.value.trim();
            const cents = parseAmountToCents(amountInput.value);
            if (!person || cents <= 0) {
              showToast(trText('Ingresá nombre y monto mayor a 0.', 'Enter name and amount > 0.'), 'error');
              return;
            }
            saveBtn.disabled = true;
            try {
              await dispatchAction(
                'treasury.shared_debt.add',
                {
                  direction: dirSel.value,
                  person,
                  contact_id: selectedFriendId || undefined,
                  amount_cents: cents,
                  concept: conceptInput.value.trim(),
                  account_id: accSel.value || defaultAccId || undefined,
                  debit_wallet: Boolean(recordInitialChk.checked),
                },
                { recordUndo: false }
              );
              formMode = null;
              showToast(trText('Registro guardado en Me deben / Debo.', 'Saved to Owed to me / I owe.'), 'success', 2200);
              if (typeof onRefresh === 'function') onRefresh();
            } catch (err) {
              showToast(err?.message || trText('Error al guardar.', 'Failed to save.'), 'error');
            } finally {
              saveBtn.disabled = false;
            }
          },
        },
        trText('Guardar', 'Save')
      );

      const friendQuickChips =
        friendsList.length > 0
          ? h(
              'div',
              { class: 'uc-preset-chips', style: { marginBottom: '6px' } },
              ...friendsList.slice(0, 8).map((f) =>
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'uc-chip',
                    onClick: () => {
                      selectedFriendId = f.id;
                      personInput.value = f.name;
                    },
                  },
                  f.name
                )
              )
            )
          : null;

      host.appendChild(
        h(
          'div',
          { class: 'fin-bento-subtile fin-shared-debt-form' },
          friendQuickChips,
          h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '8px' } }, dirSel, personInput, amountInput, conceptInput, activeAccounts.length ? accSel : null),
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginTop: '8px' } },
            h(
              'label',
              { style: { display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '11.5px', color: 'var(--text-muted)', cursor: 'pointer' } },
              recordInitialChk,
              trText('Descontar ahora de la billetera (sin inflar gastos ni presupuesto)', 'Debit wallet now (without inflating spending or budget)')
            ),
            saveBtn
          )
        )
      );
    }

    // Formulario Vaquita / Dividir cuenta (Pagué yo vs. Pagó otra persona)
    if (formMode === 'vaquita') {
      const payerToggle = h(
        'div',
        { class: 'fin-daily-cap-cycles', role: 'group', style: { alignSelf: 'flex-start', marginBottom: '4px' } },
        h(
          'button',
          {
            type: 'button',
            class: `fin-daily-cycle-pill ${vaquitaPayerMode === 'me' ? 'is-active' : ''}`,
            'data-vaquita-payer-mode': 'me',
            onClick: () => {
              if (vaquitaPayerMode !== 'me') {
                vaquitaPayerMode = 'me';
                renderCard();
              }
            },
          },
          trText('Pagué yo (me deben)', 'I paid (owed to me)')
        ),
        h(
          'button',
          {
            type: 'button',
            class: `fin-daily-cycle-pill ${vaquitaPayerMode === 'other' ? 'is-active' : ''}`,
            'data-vaquita-payer-mode': 'other',
            onClick: () => {
              if (vaquitaPayerMode !== 'other') {
                vaquitaPayerMode = 'other';
                renderCard();
              }
            },
          },
          trText('Pagó otra persona (debo)', 'Someone else paid (I owe)')
        )
      );

      const totalInput = h('input', {
        type: 'text',
        inputmode: 'decimal',
        class: 'input mono',
        placeholder:
          vaquitaPayerMode === 'me'
            ? trText('Total pagado (ej. 24000)', 'Total paid (e.g. 24000)')
            : trText('Total de la cuenta o tu parte (ej. 24000)', 'Total bill or your share'),
        style: { flex: '1 1 150px' },
      });
      const conceptInput = h('input', {
        type: 'text',
        class: 'input',
        placeholder: trText('Concepto (ej. Pizza con amigos)', 'Concept (e.g. Pizza night)'),
        style: { flex: '1.3 1 170px' },
      });
      const catSel = h(
        'select',
        { class: 'input', style: { flex: '1 1 130px' } },
        ...expenseCats.map((c) =>
          h('option', { value: c.id, selected: c.id === defaultCatId }, c.name || c.id)
        )
      );
      const accSel = h(
        'select',
        { class: 'input', style: { flex: '1 1 130px' } },
        ...activeAccounts.map((a) =>
          h('option', { value: a.id, selected: a.id === defaultAccId }, a.name || a.id)
        )
      );

      // Campos según quién pagó
      const friendsInput = h('input', {
        type: 'text',
        class: 'input',
        placeholder: trText('Participantes (separados por coma, ej: Lucas, Sofi, Nico)', 'Friends (comma-separated, e.g. Alex, Sam)'),
        style: { flex: '2 1 260px' },
      });
      const payerNameInput = h('input', {
        type: 'text',
        class: 'input',
        placeholder: trText('¿Quién pagó? (ej. Lucas)', 'Who paid? (e.g. Lucas)'),
        style: { flex: '1.4 1 180px' },
      });
      const splitCountInput = h('input', {
        type: 'number',
        min: '1',
        max: '30',
        value: '2',
        class: 'input mono',
        title: trText('Cantidad de personas (poné 1 si ya escribiste solo tu parte)', 'People count (set 1 if you already entered your own share)'),
        style: { width: '92px' },
      });
      const previewEl = h('div', { style: { fontSize: '11.5px', color: 'var(--text-muted)', marginTop: '4px' } });

      const updatePreview = () => {
        const totalCents = parseAmountToCents(totalInput.value);
        if (vaquitaPayerMode === 'other') {
          const peopleCount = Math.max(1, Math.min(30, parseInt(splitCountInput.value, 10) || 1));
          const payer = payerNameInput.value.trim() || trText('quien pagó', 'payer');
          if (totalCents <= 0) {
            previewEl.textContent = trText(
              'Anotá quién pagó y entre cuántas personas se divide (o poné 1 si cargás directo tu parte). Quedará en "Debo" y se descontará de tu billetera cuando marques ✓ Pagado.',
              'Enter who paid and how many split the bill (or 1 if entering your exact share). Logged under "I owe" until you click ✓ Paid.'
            );
            return;
          }
          const myShare = Math.round(totalCents / peopleCount);
          previewEl.textContent = trText(
            `Tu parte a pagar a ${payer}: ${formatCents(myShare)} (${peopleCount === 1 ? 'monto directo' : `${formatCents(totalCents)} ÷ ${peopleCount} personas`}). Se agregará a "Debo".`,
            `Your share owed to ${payer}: ${formatCents(myShare)}. Will be added under "I owe".`
          );
          return;
        }
        const friends = friendsInput.value
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        if (totalCents <= 0 || friends.length === 0) {
          previewEl.textContent = trText(
            'Tu parte se registra como gasto real en la categoría elegida; la parte de tus amigos queda como "Me deben" sin inflar tu gasto mensual.',
            'Your share logs as a real category expense; friends’ shares log as "Owed to me" without inflating your monthly spending.'
          );
          return;
        }
        const totalPeople = friends.length + 1;
        const perPerson = Math.round(totalCents / totalPeople);
        const ownCents = Math.max(0, totalCents - perPerson * friends.length);
        previewEl.textContent = trText(
          `División equitativa (${totalPeople} personas): Tu gasto real = ${formatCents(ownCents)} · Cada amigo te debe = ${formatCents(perPerson)} (reembolsable, no suma a tu gasto).`,
          `Equal split (${totalPeople} people): Your real expense = ${formatCents(ownCents)} · Each friend owes = ${formatCents(perPerson)} (reimbursable, excluded from your spending).`
        );
      };
      totalInput.addEventListener('input', updatePreview);
      friendsInput.addEventListener('input', updatePreview);
      payerNameInput.addEventListener('input', updatePreview);
      splitCountInput.addEventListener('input', updatePreview);
      updatePreview();

      const saveVaquitaBtn = h(
        'button',
        {
          type: 'button',
          class: 'btn btn-primary btn-xs',
          onClick: async () => {
            const totalCents = parseAmountToCents(totalInput.value);
            if (vaquitaPayerMode === 'other') {
              const payer = payerNameInput.value.trim();
              const peopleCount = Math.max(1, Math.min(30, parseInt(splitCountInput.value, 10) || 1));
              const myShare = Math.round(totalCents / peopleCount);
              if (!payer || myShare <= 0) {
                showToast(trText('Indicá quién pagó y un monto mayor a 0.', 'Enter who paid and an amount > 0.'), 'error');
                return;
              }
              saveVaquitaBtn.disabled = true;
              try {
                await dispatchAction(
                  'treasury.shared_debt.add',
                  {
                    split_mode: true,
                    paid_by_other: true,
                    payer_name: payer,
                    own_share_cents: myShare,
                    concept: conceptInput.value.trim() || trText('Vaquita / Cuenta compartida', 'Shared bill'),
                    category: catSel.value || defaultCatId,
                    account_id: accSel.value || defaultAccId || undefined,
                  },
                  { recordUndo: false }
                );
                formMode = null;
                showToast(
                  trText(`Anotado en "Debo": ${formatCents(myShare)} a ${payer}.`, `Logged under "I owe": ${formatCents(myShare)} to ${payer}.`),
                  'success',
                  2600
                );
                if (typeof onRefresh === 'function') onRefresh();
              } catch (err) {
                showToast(err?.message || trText('No se pudo guardar la vaquita.', 'Failed to save split bill.'), 'error');
              } finally {
                saveVaquitaBtn.disabled = false;
              }
              return;
            }

            const friends = friendsInput.value
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean);
            if (totalCents <= 0 || friends.length === 0) {
              showToast(trText('Ingresá el total pagado y al menos 1 persona.', 'Enter total amount and at least 1 friend.'), 'error');
              return;
            }
            const totalPeople = friends.length + 1;
            const perPerson = Math.round(totalCents / totalPeople);
            const ownCents = Math.max(0, totalCents - perPerson * friends.length);
            saveVaquitaBtn.disabled = true;
            try {
              await dispatchAction(
                'treasury.shared_debt.add',
                {
                  split_mode: true,
                  concept: conceptInput.value.trim() || trText('Vaquita / Cuenta compartida', 'Shared bill'),
                  own_share_cents: ownCents,
                  category: catSel.value || defaultCatId,
                  account_id: accSel.value || defaultAccId || undefined,
                  participants: friends.map((name) => ({ person: name, amount_cents: perPerson })),
                },
                { recordUndo: false }
              );
              formMode = null;
              showToast(
                trText(
                  `Vaquita registrada: ${formatCents(ownCents)} como gasto propio y ${friends.length} cobro(s) en "Me deben".`,
                  `Bill split saved: ${formatCents(ownCents)} own expense & ${friends.length} "Owed to me" item(s).`
                ),
                'success',
                2800
              );
              if (typeof onRefresh === 'function') onRefresh();
            } catch (err) {
              showToast(err?.message || trText('No se pudo guardar la vaquita.', 'Failed to save split bill.'), 'error');
            } finally {
              saveVaquitaBtn.disabled = false;
            }
          },
        },
        trText('Registrar Vaquita', 'Save Split')
      );

      host.appendChild(
        h(
          'div',
          { class: 'fin-bento-subtile fin-shared-debt-form', 'data-vaquita-form': '1' },
          payerToggle,
          h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '8px' } }, totalInput, conceptInput, catSel, activeAccounts.length ? accSel : null),
          vaquitaPayerMode === 'other'
            ? h(
                'div',
                { style: { display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '8px', alignItems: 'center' } },
                payerNameInput,
                h(
                  'label',
                  { style: { display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '11.5px', color: 'var(--text-muted)' } },
                  trText('Entre personas:', 'Split by:'),
                  splitCountInput
                ),
                saveVaquitaBtn
              )
            : h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '8px', alignItems: 'center' } }, friendsInput, saveVaquitaBtn),
          previewEl
        )
      );
    }

    // Lista de pendientes
    if (pending.length === 0) {
      host.appendChild(
        h(
          'div',
          { class: 'fin-shared-empty' },
          trText('Sin cuentas pendientes con terceros. Usá "+ Anotar" o "Dividir cuenta (Vaquita)" cuando compartas un gasto.', 'No pending IOUs. Use "+ Record" or "Split bill" whenever you share a bill.')
        )
      );
    } else {
      const list = h('div', { class: 'fin-shared-debt-list' });
      const visiblePending = compact ? pending.slice(0, 4) : pending;
      visiblePending.forEach((item) => {
        const isOwed = item.direction === 'owed_to_me';
        const settleBtn = h(
          'button',
          {
            type: 'button',
            class: 'btn btn-xs btn-soft',
            'data-shared-debt-settle': item.id,
            onClick: async () => {
              settleBtn.disabled = true;
              try {
                await dispatchAction(
                  'treasury.shared_debt.settle',
                  {
                    id: item.id,
                    account_id: item.account_id || defaultAccId || undefined,
                  },
                  { recordUndo: false }
                );
                if (typeof onRefresh === 'function') onRefresh();
                showToast(
                  isOwed
                    ? trText(`Cobrado ${formatCents(item.amount_cents)} de ${item.person} (sin inflar sueldo ni diezmo).`, `Settled ${formatCents(item.amount_cents)} from ${item.person}.`)
                    : trText(`Pagado ${formatCents(item.amount_cents)} a ${item.person}.`, `Paid ${formatCents(item.amount_cents)} to ${item.person}.`),
                  'success',
                  {
                    durationMs: 5000,
                    undoable: true,
                    undoLabel: trText('↺ Deshacer', '↺ Undo'),
                    onUndo: async () => {
                      await dispatchAction('treasury.shared_debt.unsettle', { id: item.id }, { recordUndo: false });
                      if (typeof onRefresh === 'function') onRefresh();
                      return true;
                    },
                  }
                );
              } catch (err) {
                showToast(err?.message || trText('No se pudo saldar.', 'Failed to settle.'), 'error');
                settleBtn.disabled = false;
              }
            },
          },
          isOwed ? trText('✓ Cobrado', '✓ Received') : trText('✓ Pagado', '✓ Paid')
        );

        const delBtn = h(
          'button',
          {
            type: 'button',
            class: 'btn btn-xs btn-ghost',
            title: trText('Eliminar', 'Delete'),
            'aria-label': trText('Eliminar', 'Delete'),
            onClick: async () => {
              try {
                await dispatchAction('treasury.shared_debt.delete', { id: item.id }, { recordUndo: false });
                if (typeof onRefresh === 'function') onRefresh();
              } catch (err) {
                showToast(err?.message || trText('No se pudo eliminar.', 'Failed to delete.'), 'error');
              }
            },
          },
          '×'
        );

        list.appendChild(
          h(
            'div',
            { class: 'fin-shared-debt-row fin-bento-subtile', 'data-shared-debt-id': item.id },
            h(
              'div',
              { class: 'fin-shared-debt-main' },
              h('span', { class: `fin-shared-dir-dot ${isOwed ? 'is-owed' : 'is-owe'}` }),
              h(
                'div',
                { style: { display: 'flex', flexDirection: 'column', gap: '1px', minWidth: 0 } },
                h('strong', { style: { fontSize: '12.5px', color: 'var(--text-primary)' } }, item.person || '—'),
                h(
                  'span',
                  { style: { fontSize: '11px', color: 'var(--text-muted)' } },
                  `${isOwed ? trText('Me debe', 'Owes me') : trText('Le debo', 'I owe')}${item.concept ? ` · ${item.concept}` : ''}${item.date ? ` · ${item.date}` : ''}`
                )
              )
            ),
            h(
              'div',
              { class: 'fin-shared-debt-right' },
              h('span', { class: `mono fin-shared-debt-amt ${isOwed ? 'is-owed' : 'is-owe'}` }, formatCents(item.amount_cents)),
              settleBtn,
              delBtn
            )
          )
        );
      });
      host.appendChild(list);
    }

    if (settled.length > 0 && !compact) {
      host.appendChild(
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '6px' } },
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost btn-xs',
              onClick: () => {
                showSettled = !showSettled;
                renderCard();
              },
            },
            showSettled
              ? trText(`Ocultar saldados (${settled.length})`, `Hide settled (${settled.length})`)
              : trText(`Ver historial saldado (${settled.length})`, `Show settled history (${settled.length})`)
          )
        )
      );
      if (showSettled) {
        const sList = h('div', { class: 'fin-shared-debt-list is-settled' });
        settled.slice(0, 8).forEach((item) => {
          sList.appendChild(
            h(
              'div',
              { class: 'fin-shared-debt-row fin-bento-subtile is-settled' },
              h(
                'div',
                { class: 'fin-shared-debt-main' },
                h('strong', { style: { fontSize: '12px', color: 'var(--text-muted)' } }, item.person || '—'),
                h('span', { style: { fontSize: '11px', color: 'var(--text-muted)' } }, item.concept || '')
              ),
              h('span', { class: 'mono', style: { fontSize: '12px', color: 'var(--text-muted)' } }, formatCents(item.amount_cents))
            )
          );
        });
        host.appendChild(sList);
      }
    }
  };

  renderCard();
  return host;
}
