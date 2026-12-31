/**
 * APEX vNext — Tarjeta Protagonista de Saldo (estética de tarjeta bancaria metálica).
 * - Reutilizable en Hub Bento y Finanzas -> Panel Financiero.
 * - Chip EMV metálico dorado + ondas contactless NFC + número enmascarado de cuenta + titular + selector de cuentas.
 * - Muestra Liquidez Total, Patrimonio Financiero y cada Sub-cuenta activa con flechas discretas ‹ ›.
 * - Respeta al 100% el Modo Privacidad (••••••).
 */

import { clear, h, svg } from '../dom.js';
import { formatCents, getAppLanguage, store } from '../state.js';
import { lucideIcon } from './capsule-list.js';

const trText = (es, en) => (getAppLanguage() === 'en' ? en : es);

let _persistedSlideIndex = 0;

function safeInt(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : fallback;
}

function deriveCardLast4(seedStr) {
  const s = String(seedStr || 'apex');
  let hash = 4701;
  for (let i = 0; i < s.length; i += 1) {
    hash = ((hash * 31) + s.charCodeAt(i)) % 10000;
  }
  return String(Math.abs(hash)).padStart(4, '0');
}

/**
 * Calcula los saldos en vivo de Liquidez Total, Patrimonio Financiero y cada sub-cuenta activa
 * usando la misma matemática exacta que Finanzas (`treasury.js` / `vnext-overview.js`).
 */
export function computeBalanceCardSlides({
  tr = store.commandState?.treasury || {},
  scopedLiquidityCents = null,
  scopedPortfolioCents = null,
  debtsCents = null,
  physicalTotalCents = 0,
  netWorthMode = 'financial',
} = {}) {
  const hasExplicitAccounts =
    (Array.isArray(tr?.sub_accounts) && tr.sub_accounts.length > 0) ||
    (Array.isArray(tr?.accounts) && tr.accounts.length > 0);
  const rawAccounts =
    Array.isArray(tr?.sub_accounts) && tr.sub_accounts.length > 0
      ? tr.sub_accounts
      : Array.isArray(tr?.accounts) && tr.accounts.length > 0
        ? tr.accounts
        : [
            { id: 'Banco', name: trText('Banco / MercadoPago', 'Bank / Wallet'), icon: 'bank', initial_cents: safeInt(tr?.opening_balance_cents, 0) },
            { id: 'Efectivo', name: trText('Efectivo', 'Cash'), icon: 'cash', initial_cents: 0 },
            { id: 'Ahorro', name: trText('Ahorro / Inversión', 'Savings / Investments'), icon: 'piggy', initial_cents: 0 },
          ];
  const activeAccounts = rawAccounts.filter((a) => a && !a.archived && !a.deleted_at);
  const txs = (Array.isArray(tr?.transactions) ? tr.transactions : []).filter((t) => t && !t.deleted_at);

  // Misma resolución exacta de cuenta que treasury.js (`extractTxAccount`)
  const accById = new Map();
  const accByLower = new Map();
  const accountBalances = new Map();
  for (const acc of activeAccounts) {
    const init = safeInt(acc.initial_cents ?? acc.initial_balance_cents ?? acc.opening_balance_cents, 0);
    accById.set(acc.id, acc);
    accByLower.set(String(acc.id || '').toLowerCase(), acc);
    if (acc.name) accByLower.set(String(acc.name).toLowerCase(), acc);
    accountBalances.set(acc.id, init);
  }
  const firstAccId = activeAccounts[0]?.id || 'Banco';

  const resolveTxAccId = (tx) => {
    if (tx?.account_id) {
      const found = accById.get(tx.account_id);
      return found ? found.id : tx.account_id;
    }
    const raw = String(tx?.concept || '').trim();
    const m = raw.match(/^\[([^\]]+)\]\s*(.*)$/);
    if (m) {
      const keyLow = m[1].trim().toLowerCase();
      const found = accByLower.get(keyLow);
      return found ? found.id : m[1].trim();
    }
    if (tx?.category === 'investment') {
      const sav = accById.get('Ahorro');
      return sav ? sav.id : firstAccId;
    }
    return firstAccId;
  };

  for (const t of txs) {
    const amt = safeInt(t.amount_cents, 0);
    const accId = resolveTxAccId(t);
    if (t.kind === 'transfer') {
      accountBalances.set(accId, (accountBalances.get(accId) || 0) - amt);
      if (t.target_account_id) {
        accountBalances.set(t.target_account_id, (accountBalances.get(t.target_account_id) || 0) + amt);
      }
    } else if (t.kind === 'income') {
      accountBalances.set(accId, (accountBalances.get(accId) || 0) + amt);
    } else {
      accountBalances.set(accId, (accountBalances.get(accId) || 0) - amt);
    }
  }

  let computedLiquidity = 0;
  for (const bal of accountBalances.values()) {
    computedLiquidity += bal;
  }
  if (!hasExplicitAccounts && activeAccounts.length === 0) {
    computedLiquidity = safeInt(tr?.opening_balance_cents, 0);
  }

  const subSlides = [];
  for (const acc of activeAccounts) {
    const bal = accountBalances.get(acc.id) || 0;
    subSlides.push({
      id: `acc:${acc.id}`,
      kind: 'account',
      badge: String(acc.currency || store.config?.regional?.currency || 'ARS').toUpperCase(),
      label: String(acc.name || trText('Sub-cuenta', 'Account')),
      amountCents: bal,
      last4: deriveCardLast4(acc.id || acc.name),
      subtitle:
        acc.icon === 'bank' || acc.type === 'bank'
          ? trText('Cuenta bancaria', 'Bank account')
          : acc.icon === 'wallet' || acc.type === 'wallet'
            ? trText('Billetera virtual', 'Digital wallet')
            : acc.icon === 'cash' || acc.type === 'cash'
              ? trText('Efectivo', 'Cash')
              : acc.icon === 'piggy' || acc.type === 'investment'
                ? trText('Ahorro / Inversión', 'Savings / Investment')
                : trText('Cuenta activa', 'Active account'),
      accountId: acc.id,
    });
  }

  const finalLiquidity =
    typeof scopedLiquidityCents === 'number' ? safeInt(scopedLiquidityCents, 0) : computedLiquidity;

  const computedPortfolio =
    typeof scopedPortfolioCents === 'number'
      ? safeInt(scopedPortfolioCents, 0)
      : (Array.isArray(tr?.investments) ? tr.investments : []).reduce(
          (acc, inv) => acc + Math.max(0, safeInt(inv?.current_value_cents, 0)),
          0
        );

  let computedDebts = typeof debtsCents === 'number' ? safeInt(debtsCents, 0) : 0;
  if (typeof debtsCents !== 'number') {
    for (const inst of Array.isArray(tr?.installments) ? tr.installments : []) {
      if (!inst) continue;
      const rem = Math.max(0, safeInt(inst.total_cuotas, 0) - safeInt(inst.paid_cuotas, 0));
      computedDebts += rem * Math.max(0, safeInt(inst.cuota_cents, 0));
    }
    for (const loan of Array.isArray(tr?.loans) ? tr.loans : []) {
      if (!loan || loan.status === 'paid') continue;
      const rem = Math.max(0, safeInt(loan.total_installments, 0) - safeInt(loan.paid_installments, 0));
      if (rem > 0 && safeInt(loan.installment_cents, 0) > 0) {
        computedDebts += rem * safeInt(loan.installment_cents, 0);
      } else if (safeInt(loan.remaining_cents, 0) > 0) {
        computedDebts += safeInt(loan.remaining_cents, 0);
      }
    }
    for (const sd of Array.isArray(tr?.shared_debts) ? tr.shared_debts : []) {
      if (sd && sd.status === 'pending' && sd.direction === 'i_owe') {
        computedDebts += Math.max(0, safeInt(sd.amount_cents, 0));
      }
    }
  }

  const financialNetWorth = finalLiquidity + computedPortfolio - computedDebts;
  const totalWithPhysical = financialNetWorth + safeInt(physicalTotalCents, 0);

  const primaryNetWorth = netWorthMode === 'total' ? totalWithPhysical : financialNetWorth;
  const primaryNetLabel =
    netWorthMode === 'total'
      ? trText('Patrimonio Total', 'Total Net Worth')
      : trText('Patrimonio Financiero', 'Financial Net Worth');

  const slides = [
    {
      id: 'liquidity',
      kind: 'liquidity',
      badge: trText('DÉBITO · LIQUIDEZ', 'LIQUID'),
      label: trText('Liquidez Total', 'Total Liquidity'),
      amountCents: finalLiquidity,
      last4: '4701',
      subtitle:
        activeAccounts.length > 0
          ? `${activeAccounts.length} ${activeAccounts.length === 1 ? trText('cuenta activa', 'active account') : trText('cuentas activas', 'active accounts')}`
          : trText('Saldo disponible inmediato', 'Immediately available funds'),
    },
    {
      id: 'networth',
      kind: 'networth',
      badge: trText('PATRIMONIO', 'NET WORTH'),
      label: primaryNetLabel,
      amountCents: primaryNetWorth,
      last4: '4799',
      subtitle:
        computedPortfolio > 0
          ? `${trText('Portafolio', 'Portfolio')} + ${trText('Liquidez', 'Liquidity')}`
          : trText('Balance patrimonial consolidado', 'Consolidated net worth'),
    },
    ...subSlides,
  ];

  return {
    slides,
    liquidityCents: finalLiquidity,
    portfolioCents: computedPortfolio,
    debtsCents: computedDebts,
    financialNetWorthCents: financialNetWorth,
    totalWithPhysicalCents: totalWithPhysical,
    accountCount: activeAccounts.length,
  };
}

let _chipGradSeq = 0;

function buildMetallicEmvChip() {
  _chipGradSeq += 1;
  const gradId = `apexEmvGold_${_chipGradSeq}`;
  return svg(
    'svg',
    {
      class: 'apex-card-chip-svg',
      width: '40',
      height: '30',
      viewBox: '0 0 40 30',
      fill: 'none',
      'aria-hidden': 'true',
    },
    svg(
      'defs',
      null,
      svg(
        'linearGradient',
        { id: gradId, x1: '0', y1: '0', x2: '40', y2: '30', gradientUnits: 'userSpaceOnUse' },
        svg('stop', { offset: '0%', 'stop-color': '#F7E3A8' }),
        svg('stop', { offset: '45%', 'stop-color': '#D7AE54' }),
        svg('stop', { offset: '78%', 'stop-color': '#EED286' }),
        svg('stop', { offset: '100%', 'stop-color': '#B68934' })
      )
    ),
    svg('rect', {
      x: '1',
      y: '1',
      width: '38',
      height: '28',
      rx: '6',
      fill: `url(#${gradId})`,
      stroke: 'rgba(255,255,255,0.42)',
      'stroke-width': '0.9',
    }),
    svg('path', {
      d: 'M1 10.5H13.5M26.5 10.5H39M1 19.5H13.5M26.5 19.5H39M13.5 1V29M26.5 1V29M13.5 15H26.5',
      stroke: 'rgba(65, 45, 10, 0.42)',
      'stroke-width': '1.05',
    }),
    svg('rect', {
      x: '14.5',
      y: '9.5',
      width: '11',
      height: '11',
      rx: '2.5',
      fill: 'rgba(255, 245, 210, 0.25)',
      stroke: 'rgba(65, 45, 10, 0.36)',
      'stroke-width': '0.95',
    })
  );
}

function buildContactlessIcon() {
  return svg(
    'svg',
    {
      class: 'apex-card-nfc-svg',
      width: '18',
      height: '18',
      viewBox: '0 0 24 24',
      fill: 'none',
      'aria-hidden': 'true',
    },
    svg('path', {
      d: 'M8.5 8.5a5 5 0 0 1 0 7',
      stroke: 'currentColor',
      'stroke-width': '1.8',
      'stroke-linecap': 'round',
      opacity: '0.68',
    }),
    svg('path', {
      d: 'M12 6a8.5 8.5 0 0 1 0 12',
      stroke: 'currentColor',
      'stroke-width': '1.8',
      'stroke-linecap': 'round',
      opacity: '0.82',
    }),
    svg('path', {
      d: 'M15.5 3.5a12 12 0 0 1 0 17',
      stroke: 'currentColor',
      'stroke-width': '1.8',
      'stroke-linecap': 'round',
      opacity: '0.95',
    })
  );
}

function buildCardArcsPattern() {
  return svg(
    'svg',
    {
      class: 'apex-bcard-arcs',
      viewBox: '0 0 240 160',
      fill: 'none',
      'aria-hidden': 'true',
    },
    svg('circle', { cx: '210', cy: '24', r: '78', stroke: 'currentColor', 'stroke-width': '1', opacity: '0.09' }),
    svg('circle', { cx: '210', cy: '24', r: '114', stroke: 'currentColor', 'stroke-width': '1', opacity: '0.06' }),
    svg('circle', { cx: '210', cy: '24', r: '150', stroke: 'currentColor', 'stroke-width': '1', opacity: '0.04' })
  );
}

/**
 * Construye la Tarjeta Protagonista de Saldo (compatible con Hub Bento y Finanzas).
 */
export function buildHeroBalanceCard({
  tr = store.commandState?.treasury || {},
  scopedLiquidityCents = null,
  scopedPortfolioCents = null,
  debtsCents = null,
  physicalTotalCents = 0,
  netWorthMode = 'financial',
  defaultSlide = 'liquidity', // 'liquidity' | 'networth'
  operatorName = '',
  formatMoney = formatCents,
  privacy = Boolean(store.privacyMode),
  deltaNode = null,
  sparkNode = null,
  extraFooterNode = null,
  onPrimaryClick = null,
  variant = 'hub', // 'hub' | 'finance'
  datasetAttrs = {},
} = {}) {
  const data = computeBalanceCardSlides({
    tr,
    scopedLiquidityCents,
    scopedPortfolioCents,
    debtsCents,
    physicalTotalCents,
    netWorthMode,
  });

  const opName =
    String(operatorName || store.commandState?.operator?.name || '').trim() ||
    trText('Operador', 'Operator');

  const initialIdx =
    variant === 'finance' && defaultSlide === 'networth'
      ? 1
      : Math.min(_persistedSlideIndex, Math.max(0, data.slides.length - 1));

  let activeIdx = initialIdx;
  let isPrivacy = Boolean(privacy);

  const fmt = (cents) => (isPrivacy ? '••••••' : formatMoney(safeInt(cents, 0)));

  const slideLabelEl = h('span', { class: 'apex-bcard-label' }, '');
  const slideBadgeEl = h('span', { class: 'apex-bcard-badge' }, '');
  const amountEl = h('strong', { class: 'apex-bcard-amount vnext-num', 'data-bcard-amount': '1' }, '');
  const cardNumberEl = h('div', { class: 'apex-bcard-number vnext-num', 'aria-hidden': 'true' }, '');
  const subtitleEl = h('span', { class: 'apex-bcard-sub vnext-num' }, '');
  const counterEl = h('span', { class: 'apex-bcard-counter vnext-num' }, '');
  const dotsWrap = h('div', { class: 'apex-bcard-dots', 'aria-hidden': 'true' });

  const renderSlide = (animateDir = 0) => {
    const slide = data.slides[activeIdx] || data.slides[0];
    if (!slide) return;
    slideLabelEl.textContent = slide.label;
    slideBadgeEl.textContent = slide.badge;
    amountEl.textContent = fmt(slide.amountCents);
    cardNumberEl.textContent = isPrivacy
      ? '••••   ••••   ••••   ••••'
      : `••••   ••••   ••••   ${slide.last4 || '4701'}`;
    subtitleEl.textContent =
      slide.id === 'networth'
        ? `${trText('Liquidez disponible', 'Available cash')}: ${fmt(data.liquidityCents)}`
        : slide.id === 'liquidity'
          ? `${trText('Patrimonio', 'Net worth')}: ${fmt(data.financialNetWorthCents)} · ${slide.subtitle}`
          : slide.subtitle;
    counterEl.textContent = `${activeIdx + 1}/${data.slides.length}`;

    cardEl.dataset.bcardSlide = slide.id;
    cardEl.dataset.finKpiCents = String(slide.amountCents);

    clear(dotsWrap);
    const maxDots = Math.min(data.slides.length, 6);
    for (let i = 0; i < maxDots; i += 1) {
      dotsWrap.appendChild(
        h('span', { class: `apex-bcard-dot${i === activeIdx ? ' is-active' : ''}` })
      );
    }

    if (animateDir !== 0 && !document.body?.classList?.contains('anim-reduced')) {
      amountEl.classList.remove('is-slide-next', 'is-slide-prev');
      void amountEl.offsetWidth;
      amountEl.classList.add(animateDir > 0 ? 'is-slide-next' : 'is-slide-prev');
    }
  };

  const stepSlide = (delta, ev) => {
    ev?.stopPropagation?.();
    if (data.slides.length <= 1) return;
    activeIdx = (activeIdx + delta + data.slides.length) % data.slides.length;
    if (variant === 'hub') _persistedSlideIndex = activeIdx;
    renderSlide(delta);
  };

  const prevBtn = h(
    'button',
    {
      type: 'button',
      class: 'apex-bcard-arrow',
      'data-bcard-prev': '1',
      title: trText('Cuenta o vista anterior', 'Previous account or view'),
      'aria-label': trText('Cuenta anterior', 'Previous account'),
      onClick: (ev) => stepSlide(-1, ev),
    },
    lucideIcon('chevron-left', 14)
  );

  const nextBtn = h(
    'button',
    {
      type: 'button',
      class: 'apex-bcard-arrow',
      'data-bcard-next': '1',
      title: trText('Siguiente cuenta o vista', 'Next account or view'),
      'aria-label': trText('Siguiente cuenta', 'Next account'),
      onClick: (ev) => stepSlide(1, ev),
    },
    lucideIcon('chevron-right', 14)
  );

  const cardEl = h(
    'article',
    {
      class: `apex-hero-balance-card is-variant-${variant}${onPrimaryClick ? ' is-clickable' : ''}`,
      'data-hero-balance-card': '1',
      'data-motion-card': '1',
      ...datasetAttrs,
      onClick: (ev) => {
        if (!onPrimaryClick) return;
        if (ev.target.closest('button, a, input, select')) return;
        onPrimaryClick(data.slides[activeIdx] || data.slides[0]);
      },
    },
    h('div', { class: 'apex-bcard-glow', 'aria-hidden': 'true' }),
    h('div', { class: 'apex-bcard-sheen', 'aria-hidden': 'true' }),
    buildCardArcsPattern(),
    h(
      'div',
      { class: 'apex-bcard-top' },
      h(
        'div',
        { class: 'apex-bcard-top-left' },
        buildMetallicEmvChip(),
        buildContactlessIcon(),
        slideBadgeEl
      ),
      h(
        'div',
        { class: 'apex-bcard-top-right' },
        deltaNode,
        h(
          'div',
          { class: 'apex-bcard-brand-mark', 'aria-hidden': 'true' },
          h('span', { class: 'apex-bcard-brand-word' }, 'APEX'),
          h(
            'div',
            { class: 'apex-bcard-brand-circles' },
            h('span', { class: 'apex-bcard-c1' }),
            h('span', { class: 'apex-bcard-c2' })
          )
        )
      )
    ),
    h(
      'div',
      { class: 'apex-bcard-mid' },
      h('div', { class: 'apex-bcard-mid-head' }, slideLabelEl, sparkNode),
      amountEl,
      cardNumberEl,
      subtitleEl
    ),
    extraFooterNode ? h('div', { class: 'apex-bcard-extra' }, extraFooterNode) : null,
    h(
      'div',
      { class: 'apex-bcard-footer' },
      h(
        'div',
        { class: 'apex-bcard-holder' },
        h('span', { class: 'apex-bcard-holder-kicker' }, trText('TITULAR', 'CARDHOLDER')),
        h('strong', { class: 'apex-bcard-holder-name' }, opName.toUpperCase())
      ),
      h(
        'div',
        { class: 'apex-bcard-pager' },
        dotsWrap,
        counterEl,
        h('div', { class: 'apex-bcard-arrows' }, prevBtn, nextBtn)
      )
    )
  );

  renderSlide(0);

  cardEl._setPrivacy = (nextPrivacy) => {
    isPrivacy = Boolean(nextPrivacy);
    renderSlide(0);
  };

  return cardEl;
}
