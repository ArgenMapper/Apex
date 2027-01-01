/**
 * AEGIS — Submódulo de Finanzas: Clasificación estricta de ingresos, reglas de cómputo
 * (Sueldo Laboral, Presupuesto Base, Cobertura de Fijos, Diezmo) y cobertura segura de fijos.
 */

import { h } from '../../dom.js';
import { dispatchAction, formatCents, store } from '../../state.js';
import { showToast } from '../../components/toast.js';
import { buildHelpQBtn } from './explain.js';
import { financeIconSvg, safeInt, trText } from './icons.js';

let _incomeRulesCollapsibleOpen = false;

export const INCOME_CLASSES = [
  {
    id: 'fixed_salary',
    label: 'Sueldo (Relación de Dependencia)',
    labelEn: 'Salary (Payroll)',
    hint: 'Recibo de sueldo, haberes netos mensuales, quincena laboral',
    hintEn: 'Payslip, monthly payroll net salary',
    color: '#34D399',
    icon: 'bank',
  },
  {
    id: 'other_fixed_income',
    label: 'Otros Ingresos Fijos',
    labelEn: 'Other Fixed Income',
    hint: 'Alquiler cobrado, jubilación/pensión, beca, cuota alimentaria, renta fija',
    hintEn: 'Rent collected, pension, scholarship, fixed monthly retainer',
    color: '#FBBF24',
    icon: 'repeat',
  },
  {
    id: 'variable_activity',
    label: 'Ingresos Variables / Actividad Independiente',
    labelEn: 'Variable Income / Independent Work',
    hint: 'Uber, Kiosco, Comercio, Freelance, Horas extra, Comisiones',
    hintEn: 'Uber, Shop/Kiosk, Commerce, Freelance, Overtime, Commissions',
    color: '#38BDF8',
    icon: 'trending',
  },
  {
    id: 'extraordinary',
    label: 'Extraordinarios / No laborales',
    labelEn: 'Extraordinary / Non-labor',
    hint: 'Aguinaldo (SAC), reintegros, regalos, devoluciones de préstamos, venta de usados',
    hintEn: 'Bonus/SAC, reimbursements, gifts, loan repayments, used sales',
    color: '#A78BFA',
    icon: 'gift',
  },
];

export const DEFAULT_INCOME_RULES = Object.freeze({
  fixed_salary: { labor_salary: true, base_budget: true, fixed_coverage: true, tithe: true, tithe_basis: 'net' },
  other_fixed_income: { labor_salary: false, base_budget: true, fixed_coverage: true, tithe: true, tithe_basis: 'net' },
  variable_activity: { labor_salary: true, base_budget: true, fixed_coverage: true, tithe: true, tithe_basis: 'net' },
  extraordinary: { labor_salary: false, base_budget: false, fixed_coverage: false, tithe: false, tithe_basis: 'net' },
  category_overrides: {},
});

const EXTRAORDINARY_HINTS = [
  'aguinaldo',
  'sac',
  'reintegro',
  'devolucion',
  'devolución',
  'regalo',
  'prestamo',
  'préstamo',
  'venta usado',
  'ajuste de saldo',
  'redondeo',
  'reembolso',
  'cashback',
];

const VARIABLE_HINTS = [
  'uber',
  'didi',
  'cabify',
  'kiosco',
  'comercio',
  'freelance',
  'changa',
  'extra',
  'comision',
  'comisión',
  'venta',
  'caja diaria',
  'reparto',
  'pedidosya',
  'rappi',
];

const FIXED_SALARY_HINTS = ['sueldo', 'salario', 'recibo', 'haberes', 'nomina', 'nómina', 'salary', 'payslip'];
const OTHER_FIXED_HINTS = ['alquiler cobrado', 'jubilacion', 'jubilación', 'pension', 'pensión', 'beca', 'renta fija', 'cuota alimentaria', 'mensualidad'];

export function getNormalizedIncomeRules(tr) {
  const raw = tr && typeof tr.income_rules === 'object' ? tr.income_rules : {};
  const migratedV2 = Boolean(tr?.migrations?.income_rules_v2);
  const out = {
    fixed_salary: { ...DEFAULT_INCOME_RULES.fixed_salary, ...(raw.fixed_salary || {}) },
    other_fixed_income: { ...DEFAULT_INCOME_RULES.other_fixed_income, ...(raw.other_fixed_income || {}) },
    variable_activity: { ...DEFAULT_INCOME_RULES.variable_activity, ...(raw.variable_activity || {}) },
    extraordinary: { ...DEFAULT_INCOME_RULES.extraordinary, ...(raw.extraordinary || {}) },
    category_overrides: {},
  };
  if (!migratedV2) {
    out.other_fixed_income.base_budget = true;
    out.other_fixed_income.fixed_coverage = true;
  }
  if (raw.category_overrides && typeof raw.category_overrides === 'object') {
    for (const [k, v] of Object.entries(raw.category_overrides)) {
      if (v && typeof v === 'object') {
        out.category_overrides[k] = { ...v };
      }
    }
  }
  return out;
}

export function getIncomeClassLabel(clsId) {
  const found = INCOME_CLASSES.find((c) => c.id === clsId);
  if (!found) return trText('Sueldo / Fijo', 'Salary / Fixed');
  return trText(found.label, found.labelEn);
}

/**
 * Determina la clase de ingreso (fixed_salary | variable_activity | extraordinary) de una transacción o categoría.
 * Nunca clasifica transferencias internas como ingreso.
 */
export function resolveTxIncomeClass(tx, tr = null) {
  if (!tx || tx.kind !== 'income') return null;
  if (tx.is_reimbursement) return 'extraordinary';
  if (tx.income_class && INCOME_CLASSES.some((c) => c.id === tx.income_class)) {
    return tx.income_class;
  }
  const catId = String(tx.category || '').trim();
  const cats = Array.isArray(tr?.categories) ? tr.categories : [];
  const catObj = cats.find((c) => c.id === catId || (tx.custom_category && c.name === tx.custom_category));
  if (catObj?.income_class && INCOME_CLASSES.some((c) => c.id === catObj.income_class)) {
    return catObj.income_class;
  }
  if (catId === 'salary') return 'fixed_salary';
  if (catId === 'variable_work') return 'variable_activity';
  if (catId === 'extraordinary_inc') return 'extraordinary';

  const hay = `${catId} ${tx.custom_category || ''} ${tx.concept || ''}`.toLowerCase();
  if (EXTRAORDINARY_HINTS.some((kw) => hay.includes(kw))) return 'extraordinary';
  if (VARIABLE_HINTS.some((kw) => hay.includes(kw))) return 'variable_activity';
  if (FIXED_SALARY_HINTS.some((kw) => hay.includes(kw))) return 'fixed_salary';
  if (OTHER_FIXED_HINTS.some((kw) => hay.includes(kw))) return 'other_fixed_income';
  return 'other_fixed_income';
}

export function isTxReimbursement(tx) {
  if (!tx) return false;
  if (tx.is_reimbursement) return true;
  const hay = `${tx.concept || ''} ${tx.custom_category || ''}`.toLowerCase();
  return hay.includes('reintegro') || hay.includes('reembolso') || hay.includes('devolucion') || hay.includes('devolución');
}

export function evaluateTxIncomeFlags(tx, tr) {
  if (!tx || tx.deleted_at || tx.kind !== 'income') {
    return {
      incomeClass: null,
      labor_salary: false,
      base_budget: false,
      fixed_coverage: false,
      tithe: false,
      excludedReason: tx?.kind === 'transfer' ? trText('Transferencia interna', 'Internal transfer') : '',
    };
  }
  const rules = getNormalizedIncomeRules(tr);
  const incomeClass = resolveTxIncomeClass(tx, tr) || 'fixed_salary';
  const baseFlags = rules[incomeClass] || DEFAULT_INCOME_RULES.fixed_salary;
  const catKey = String(tx.category || '').trim();
  const ov = rules.category_overrides?.[catKey] || null;
  const merged = {
    labor_salary: typeof ov?.labor_salary === 'boolean' ? ov.labor_salary : Boolean(baseFlags.labor_salary),
    base_budget: typeof ov?.base_budget === 'boolean' ? ov.base_budget : Boolean(baseFlags.base_budget),
    fixed_coverage: typeof ov?.fixed_coverage === 'boolean' ? ov.fixed_coverage : Boolean(baseFlags.fixed_coverage),
    tithe: typeof ov?.tithe === 'boolean' ? ov.tithe : Boolean(baseFlags.tithe),
    tithe_basis: baseFlags.tithe_basis === 'gross' ? 'gross' : 'net',
  };
  if (isTxReimbursement(tx)) {
    merged.tithe = false;
    merged.labor_salary = false;
  }
  return {
    incomeClass,
    ...merged,
    excludedReason: isTxReimbursement(tx)
      ? trText('Reintegro / devolución excluido', 'Reimbursement excluded')
      : !merged.tithe
        ? `${getIncomeClassLabel(incomeClass)} (${trText('no marcado para Diezmo', 'not enabled for Tithe')})`
        : '',
  };
}

/**
 * Resuelve el monto base (Neto vs. Bruto) de un ingreso para Diezmo según configuración de la clase.
 */
export function resolveTxTitheAmounts(tx, tr, incomeClass, titheBasis = 'net') {
  const walletAmt = Math.max(0, safeInt(tx?.amount_cents, 0));
  const basis = titheBasis === 'gross' ? 'gross' : 'net';
  let netC = walletAmt;
  let grossC = Math.max(walletAmt, safeInt(tx?.gross_amount_cents, 0));

  if (tx?.cashflow_log_id && Array.isArray(tr?.daily_cashflow_logs)) {
    const cf = tr.daily_cashflow_logs.find((l) => l && l.id === tx.cashflow_log_id);
    if (cf) {
      netC = Math.max(0, safeInt(cf.net_cents, walletAmt));
      grossC = Math.max(netC, safeInt(cf.gross_cents, walletAmt));
    }
  } else if (incomeClass === 'fixed_salary') {
    const txYm = String(tx?.date || '').slice(0, 7);
    const pay = txYm && tr?.payslip_history && typeof tr.payslip_history === 'object' ? tr.payslip_history[txYm] : null;
    if (pay) {
      const payTotalGross = Math.max(0, safeInt(pay.gross_cents, 0) + safeInt(pay.non_rem_cents, 0));
      if (tx?.recurring_id === 'rec-payslip-main' || walletAmt === safeInt(pay.net_cents, -1)) {
        if (payTotalGross > 0) grossC = Math.max(grossC, payTotalGross);
        if (safeInt(pay.net_cents, 0) > 0) netC = safeInt(pay.net_cents, walletAmt);
      }
    }
  } else if (tx?.recurring_id && Array.isArray(tr?.recurring_items)) {
    const rec = tr.recurring_items.find((r) => r && r.id === tx.recurring_id);
    if (rec && safeInt(rec.gross_amount_cents, 0) > 0) {
      grossC = Math.max(grossC, safeInt(rec.gross_amount_cents, 0));
    }
  }

  return {
    netCents: netC,
    grossCents: grossC,
    titheBasis: basis,
    resolvedCents: basis === 'gross' ? grossC : netC,
  };
}

/**
 * Clasifica estrictamente todos los ingresos de un período YYYY-MM excluyendo siempre transferencias internas.
 */
export function computeClassifiedMonthIncomes(transactions, tr, ym) {
  const safeTx = Array.isArray(transactions) ? transactions : [];
  const res = {
    ym,
    totalGrossIncomeCents: 0,
    fixedSalaryCents: 0,
    otherFixedIncomeCents: 0,
    variableActivityCents: 0,
    extraordinaryCents: 0,
    laborSalaryTotalCents: 0,
    baseBudgetIncomeCents: 0,
    fixedCoverageIncomeCents: 0,
    titheBaseIncomeCents: 0,
    titheByClass: {
      fixed_salary: 0,
      other_fixed_income: 0,
      variable_activity: 0,
      extraordinary: 0,
    },
    titheIncludedItems: [],
    titheExcludedItems: [],
    internalTransfersExcludedCount: 0,
    byClassItems: {
      fixed_salary: [],
      other_fixed_income: [],
      variable_activity: [],
      extraordinary: [],
    },
  };

  for (const tx of safeTx) {
    if (!tx || tx.deleted_at) continue;
    if (ym && !String(tx.date || '').startsWith(ym)) continue;
    if (tx.kind === 'transfer') {
      res.internalTransfersExcludedCount += 1;
      res.titheExcludedItems.push({
        tx,
        amount_cents: safeInt(tx.amount_cents, 0),
        reason: trText('Transferencia entre cuentas propias (siempre excluida)', 'Internal transfer between own accounts (always excluded)'),
      });
      continue;
    }
    if (tx.kind !== 'income') continue;

    const amt = Math.max(0, safeInt(tx.amount_cents, 0));
    const flags = evaluateTxIncomeFlags(tx, tr);
    const cls = flags.incomeClass || 'other_fixed_income';

    res.totalGrossIncomeCents += amt;
    if (cls === 'fixed_salary') res.fixedSalaryCents += amt;
    else if (cls === 'other_fixed_income') res.otherFixedIncomeCents += amt;
    else if (cls === 'variable_activity') res.variableActivityCents += amt;
    else res.extraordinaryCents += amt;

    if (res.byClassItems[cls]) res.byClassItems[cls].push(tx);

    if (flags.labor_salary) res.laborSalaryTotalCents += amt;
    if (flags.base_budget) res.baseBudgetIncomeCents += amt;
    if (flags.fixed_coverage) res.fixedCoverageIncomeCents += amt;
    if (flags.tithe) {
      const titheResolved = resolveTxTitheAmounts(tx, tr, cls, flags.tithe_basis);
      const tAmt = titheResolved.resolvedCents;
      res.titheBaseIncomeCents += tAmt;
      if (cls in res.titheByClass) res.titheByClass[cls] += tAmt;
      res.titheIncludedItems.push({
        tx,
        amount_cents: tAmt,
        wallet_amount_cents: amt,
        gross_amount_cents: titheResolved.grossCents,
        net_amount_cents: titheResolved.netCents,
        tithe_basis: titheResolved.titheBasis,
        incomeClass: cls,
      });
    } else {
      res.titheExcludedItems.push({
        tx,
        amount_cents: amt,
        incomeClass: cls,
        reason: flags.excludedReason || trText('Categoría no marcada para Diezmo', 'Category excluded from Tithe'),
      });
    }
  }
  return res;
}

/**
 * Fórmula segura y auditada para Cobertura vs. Gastos Fijos:
 * - 0% si no hay ingresos computables
 * - % real cubierto + déficit exacto ($ y -%) si ingresos < fijos
 * - 100% + margen libre (+$) si ingresos >= fijos
 */
export function computeFixedCoverageMetrics(computableIncomeCents, totalFixedCommittedCents, formatMoney = (c) => formatCents(c)) {
  const inc = Math.max(0, safeInt(computableIncomeCents, 0));
  const fijos = Math.max(0, safeInt(totalFixedCommittedCents, 0));

  if (fijos <= 0 && inc <= 0) {
    return {
      status: 'empty',
      tone: 'is-info',
      coveragePct: 0,
      kpiText: '0%',
      headline: trText('0% · Sin gastos fijos ni ingresos registrados', '0% · No fixed bills or income logged'),
      deficitCents: 0,
      deficitPct: 0,
      surplusCents: 0,
      fixedSharePct: 0,
    };
  }

  if (inc <= 0) {
    return {
      status: 'no_income',
      tone: 'is-danger',
      coveragePct: 0,
      kpiText: '0%',
      headline: trText(`0% cubierto · Faltan ${formatMoney(fijos)} (sin ingresos computables)`, `0% covered · Short ${formatMoney(fijos)} (no computable income)`),
      deficitCents: fijos,
      deficitPct: 100,
      surplusCents: 0,
      fixedSharePct: 100,
    };
  }

  if (fijos <= 0) {
    return {
      status: 'covered',
      tone: 'is-positive',
      coveragePct: 100,
      kpiText: '100%',
      headline: trText(`100% cubierto · Margen libre +${formatMoney(inc)}`, `100% covered · Free margin +${formatMoney(inc)}`),
      deficitCents: 0,
      deficitPct: 0,
      surplusCents: inc,
      fixedSharePct: 0,
    };
  }

  if (inc < fijos) {
    const pct = Math.max(0, Math.min(99, Math.round((inc / fijos) * 100)));
    const deficitCents = fijos - inc;
    const deficitPct = 100 - pct;
    return {
      status: 'deficit',
      tone: 'is-danger',
      coveragePct: pct,
      kpiText: `${pct}%`,
      headline: trText(
        `${pct}% cubierto · Faltan ${formatMoney(deficitCents)} (-${deficitPct}%)`,
        `${pct}% covered · Short ${formatMoney(deficitCents)} (-${deficitPct}%)`
      ),
      deficitCents,
      deficitPct,
      surplusCents: 0,
      fixedSharePct: Math.round((fijos / inc) * 100),
    };
  }

  const surplusCents = inc - fijos;
  const fixedSharePct = Math.round((fijos / inc) * 100);
  return {
    status: 'covered',
    tone: fixedSharePct > 75 ? 'is-warning' : 'is-positive',
    coveragePct: 100,
    kpiText: '100%',
    headline: trText(
      `100% cubierto · Margen libre +${formatMoney(surplusCents)} (fijos = ${fixedSharePct}%)`,
      `100% covered · Free margin +${formatMoney(surplusCents)} (fixed = ${fixedSharePct}%)`
    ),
    deficitCents: 0,
    deficitPct: 0,
    surplusCents,
    fixedSharePct,
  };
}

/**
 * Componente reutilizable de matriz de checkboxes para configurar qué tipos de ingreso
 * computan en Sueldo Laboral, Presupuesto Base, Cobertura de Fijos y Diezmo.
 */
export function buildIncomeRulesConfigPanel(tr, { onSaved = null, compact = false, isReligious = false, collapsible = false } = {}) {
  const rules = getNormalizedIncomeRules(tr);
  const cols = [
    {
      key: 'labor_salary',
      label: trText('¿Es Sueldo / Trabajo?', 'Is it Salary / Work?'),
      hint: trText('Calcula tu valor hora', 'Sets hourly work value'),
      helpTitle: trText('¿Es Sueldo / Trabajo?', 'Is it Salary / Work?'),
      helpSummary: trText(
        'Marcá solo los ingresos que provienen de tu trabajo (sueldo o actividad independiente). Se usan para calcular cuánto vale tu hora y cuántos días de trabajo cuesta cada gasto.',
        'Check only work-related income. Used to compute your hourly wage and work-days per expense.'
      ),
    },
    {
      key: 'base_budget',
      label: trText('¿Suma a tu mes?', 'Counts in Month?'),
      hint: trText('Entra en Fórmula del Mes', 'Included in Month Formula'),
      helpTitle: trText('¿Suma a tu mes?', 'Counts in Monthly Formula?'),
      helpSummary: trText(
        'Define qué ingresos se suman como dinero disponible en "Resultado del Mes" (Ingresos Computables − Ya Pagado − Falta Pagar).',
        'Controls which income classes count as computable monthly income in your Month Formula.'
      ),
    },
    {
      key: 'fixed_coverage',
      label: trText('¿Paga tus fijos?', 'Covers Fixed Bills?'),
      hint: trText('Cubre alquiler y boletas', 'Counts for fixed coverage'),
      helpTitle: trText('¿Paga tus fijos?', 'Covers Fixed Expenses?'),
      helpSummary: trText(
        'Indica si contás con este tipo de ingreso para pagar tus gastos fijos mensuales (alquiler, servicios, impuestos) en el indicador de Cobertura de Fijos.',
        'Indicates whether this income class counts toward covering your monthly fixed expenses.'
      ),
    },
    ...(isReligious
      ? [
          {
            key: 'tithe',
            label: trText('¿Aplica Diezmo 10%?', 'Applies 10% Tithe?'),
            hint: trText('Base para el 10%', 'Base for 10% tithe'),
            helpTitle: trText('¿Aplica Diezmo 10%?', 'Applies 10% Tithe?'),
            helpSummary: trText(
              'Elige qué categorías forman la base sobre la que se calcula el 10% sugerido en Iglesia y Diezmo. Las transferencias entre tus cuentas y los reintegros siempre quedan excluidos.',
              'Chooses which income categories form the base for your suggested 10% tithe. Transfers and reimbursements are always excluded.'
            ),
          },
        ]
      : []),
  ];

  const persistRules = async () => {
    try {
      if (store.commandState?.treasury) {
        store.commandState.treasury.income_rules = JSON.parse(JSON.stringify(rules));
      }
      await dispatchAction('treasury.config', { income_rules: rules }, { recordUndo: false, silent: typeof onSaved === 'function' });
      showToast(trText('Reglas de clasificación de ingresos guardadas.', 'Income classification rules saved.'), 'success', 1600);
      if (typeof onSaved === 'function') onSaved(rules);
    } catch (err) {
      showToast(err?.message || trText('No se pudieron guardar las reglas.', 'Could not save rules.'), 'error');
    }
  };

  const tableBlock = h(
    'div',
    { style: { overflowX: 'auto', marginTop: collapsible ? '10px' : '0' } },
    h(
      'table',
      { class: 'tx-table fin-income-rules-table', style: { width: '100%', fontSize: '12px' } },
      h(
        'thead',
        null,
        h(
          'tr',
          null,
          h('th', { style: { textAlign: 'left', verticalAlign: 'top' } }, trText('Tipo de Ingreso', 'Income Type')),
          ...cols.map((c) => {
            const colHelp = buildHelpQBtn({
              title: c.helpTitle,
              summary: c.helpSummary,
              tooltip: c.helpTitle,
            });
            colHelp.setAttribute('data-income-rule-col-help', c.key);
            return h(
              'th',
              { style: { textAlign: 'center', verticalAlign: 'top', minWidth: '120px' }, 'data-income-rule-col-head': c.key },
              h(
                'div',
                { style: { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '5px' } },
                h('span', { style: { fontWeight: '700', color: 'var(--text-primary)' } }, c.label),
                colHelp
              ),
              h('div', { class: 'sub-hint', style: { fontSize: '10px', fontWeight: '500', marginTop: '2px', whiteSpace: 'normal' } }, c.hint)
            );
          })
        )
      ),
      h(
        'tbody',
        null,
        ...INCOME_CLASSES.map((cls) =>
          h(
            'tr',
            { 'data-income-rule-row': cls.id },
            h(
              'td',
              null,
              h(
                'div',
                { style: { display: 'flex', alignItems: 'center', gap: '7px' } },
                h('span', { style: { width: '8px', height: '8px', borderRadius: '99px', background: cls.color, flexShrink: '0' } }),
                h(
                  'div',
                  null,
                  h('strong', { style: { fontSize: '12px', color: 'var(--text-primary)' } }, trText(cls.label, cls.labelEn)),
                  !compact ? h('div', { class: 'sub-hint', style: { fontSize: '10.5px' } }, trText(cls.hint, cls.hintEn)) : null
                )
              )
            ),
            ...cols.map((col) => {
              const chk = h('input', {
                type: 'checkbox',
                checked: Boolean(rules[cls.id]?.[col.key]),
                'data-rule-cls': cls.id,
                'data-rule-col': col.key,
                onChange: () => {
                  rules[cls.id][col.key] = Boolean(chk.checked);
                  void persistRules();
                },
              });
              if (col.key === 'tithe' && cls.id !== 'extraordinary') {
                const curBasis = rules[cls.id]?.tithe_basis === 'gross' ? 'gross' : 'net';
                const mkBasisBtn = (basisVal, lbl) =>
                  h(
                    'button',
                    {
                      type: 'button',
                      class: `btn btn-xs ${curBasis === basisVal ? 'btn-primary' : 'btn-ghost'}`,
                      style: { fontSize: '10px', padding: '2px 6px' },
                      'data-rule-tithe-cls': cls.id,
                      'data-rule-tithe-basis': basisVal,
                      onClick: () => {
                        rules[cls.id].tithe_basis = basisVal;
                        void persistRules();
                      },
                    },
                    lbl
                  );
                return h(
                  'td',
                  { style: { textAlign: 'center' } },
                  h(
                    'div',
                    { style: { display: 'inline-flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', justifyContent: 'center' } },
                    chk,
                    h('div', { style: { display: 'inline-flex', gap: '2px' } }, mkBasisBtn('net', 'Neto'), mkBasisBtn('gross', 'Bruto'))
                  )
                );
              }
              return h('td', { style: { textAlign: 'center' } }, chk);
            })
          )
        )
      )
    )
  );

  const rulesHelpBtn = buildHelpQBtn({
    title: trText('Reglas de Cómputo de Ingresos', 'Income Computation Rules'),
    icon: 'sliders',
    summary: trText(
      'Elegí con precisión qué tipos de ingresos cuentan para cada cálculo sin mezclar todo como "Sueldo": Ingreso Laboral (valor hora), Presupuesto Base (Fórmula del Mes), Cubre Fijos' +
        (isReligious ? ' y Base Diezmo (sobre qué categorías se calcula el 10%).' : '.'),
      'Choose exactly which income types count toward Labor Income, Base Budget, Fixed Coverage' +
        (isReligious ? ', and 10% Tithe Base.' : '.')
    ),
    note: trText(
      'Las transferencias entre cuentas propias y los reintegros ("Me deben" devueltos) se excluyen automáticamente para no inflar ingresos ni diezmo.',
      'Internal transfers and reimbursements are automatically excluded so they never inflate income or tithe.'
    ),
    tooltip: trText('¿Cómo funcionan las Reglas de Cómputo de Ingresos?', 'How do Income Computation Rules work?'),
  });
  rulesHelpBtn.setAttribute('data-income-rules-help', '1');

  if (collapsible) {
    let isOpen = Boolean(_incomeRulesCollapsibleOpen);
    const bodyWrap = h('div', { style: { display: isOpen ? 'block' : 'none' } }, tableBlock);
    const toggleBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-ghost btn-sm',
        'data-income-rules-toggle': '1',
        onClick: () => {
          isOpen = !isOpen;
          _incomeRulesCollapsibleOpen = isOpen;
          bodyWrap.style.display = isOpen ? 'block' : 'none';
          toggleBtn.textContent = isOpen ? trText('Ocultar reglas', 'Hide rules') : trText('Personalizar reglas', 'Customize rules');
        },
      },
      isOpen ? trText('Ocultar reglas', 'Hide rules') : trText('Personalizar reglas', 'Customize rules')
    );
    return h(
      'section',
      {
        class: 'fin-bento-card fin-income-rules-panel',
        'data-income-rules-panel': '1',
        style: compact ? { padding: '10px 12px', gap: '8px' } : undefined,
      },
      h(
        'div',
        { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' } },
        h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: '2px', minWidth: '0', flex: '1' } },
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: '7px' } },
            h('span', { style: { color: 'var(--accent-primary)', display: 'inline-flex' } }, financeIconSvg('sliders', 14)),
            h('strong', { style: { fontSize: '13px', color: 'var(--text-primary)' } }, trText('Reglas de Cómputo de Ingresos', 'Income Computation Rules')),
            rulesHelpBtn
          ),
          h(
            'span',
            { class: 'sub-hint', style: { fontSize: '11px' } },
            trText(
              'Opcional: configurá qué ingresos cuentan en tu presupuesto o diezmo (transferencias y reintegros siempre excluidos).',
              'Optional: choose which inflows count toward budget or tithe (transfers & reimbursements always excluded).'
            )
          )
        ),
        toggleBtn
      ),
      bodyWrap
    );
  }

  return h(
    'section',
    {
      class: 'fin-income-rules-panel fin-bento-subtile',
      'data-income-rules-panel': '1',
      style: {
        display: 'flex',
        flexDirection: 'column',
        gap: compact ? '8px' : '10px',
        padding: compact ? '12px 14px' : '14px 16px',
      },
    },
    h(
      'div',
      { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '7px' } },
        h('span', { style: { color: 'var(--accent-primary)', display: 'inline-flex' } }, financeIconSvg('sliders', 14)),
        h('strong', { style: { fontSize: '13px', color: 'var(--text-primary)' } }, trText('Reglas de Cómputo de Ingresos', 'Income Computation Rules')),
        rulesHelpBtn
      ),
      h('span', { class: 'sub-hint', style: { fontSize: '11px' } }, trText('Transferencias entre cuentas propias y reintegros excluidos automáticamente.', 'Internal transfers and reimbursements excluded automatically.'))
    ),
    tableBlock
  );
}
