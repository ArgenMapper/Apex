/**
 * AEGIS — Submódulo de Finanzas: Perfiles Financieros Independientes
 * Permite llevar libros separados (ej. "Personal", "Hogar", "Emprendimiento")
 * conservando intacto el perfil principal del usuario.
 */

import { clear, h } from '../../dom.js';
import { dispatchAction, isReducedAnim } from '../../state.js';
import { closeModal, confirmModal, openModal } from '../../components/modal.js';
import { showToast } from '../../components/toast.js';
import { financeIconSvg, safeInt, trText } from './icons.js';
import { buildHelpQBtn } from './explain.js';

const PROFILE_COLORS = ['#34D399', '#38BDF8', '#A78BFA', '#F59E0B', '#F472B6', '#FB923C'];
const PROFILE_ICONS = ['wallet', 'user', 'users', 'briefcase', 'home', 'star'];

let _consolidatedProfilesActive = false;

export function isConsolidatedFinanceActive() {
  return Boolean(_consolidatedProfilesActive);
}

export function setConsolidatedFinanceActive(val) {
  _consolidatedProfilesActive = Boolean(val);
}

/**
 * Une en una vista consolidada de solo lectura las cuentas, movimientos, fijos, cuotas y metas de TODOS los perfiles.
 */
export function buildConsolidatedTreasurySnapshot(cmdState) {
  const baseTr = cmdState?.treasury || {};
  const tp = cmdState?.treasury_profiles;
  const items = Array.isArray(tp?.items) ? tp.items : [];
  if (items.length <= 1) return baseTr;
  const activeId = String(tp.active_id || items[0].id || 'default');
  const merged = {
    ...baseTr,
    sub_accounts: [],
    transactions: [],
    recurring_items: [],
    installments: [],
    savings_goals: [],
    goals: [],
    loans: [],
    shared_debts: [],
    tithe_reserves: [],
    daily_cashflow_logs: [],
    investments: [],
    obligations: [],
    credit_cards: [],
    categories: Array.isArray(baseTr.categories) ? [...baseTr.categories] : [],
    category_budgets: {},
    monthly_budget_cents: 0,
    opening_balance_cents: 0,
  };
  const seenCat = new Set(merged.categories.map((c) => c?.id));
  for (const prof of items) {
    const src = prof.id === activeId ? baseTr : (prof.data || {});
    const tagPrefix = `[${prof.name || 'Perfil'}]`;
    merged.opening_balance_cents += safeInt(src.opening_balance_cents, 0);
    merged.monthly_budget_cents += safeInt(src.monthly_budget_cents, 0);
    for (const acc of src.sub_accounts || []) {
      if (acc) merged.sub_accounts.push({ ...acc, id: `${prof.id}::${acc.id}`, name: `${acc.name || acc.id} (${prof.name || ''})` });
    }
    for (const tx of src.transactions || []) {
      if (tx) {
        merged.transactions.push({
          ...tx,
          account_id: tx.account_id ? `${prof.id}::${tx.account_id}` : tx.account_id,
          target_account_id: tx.target_account_id ? `${prof.id}::${tx.target_account_id}` : tx.target_account_id,
          concept: tx.concept ? `${tagPrefix} ${tx.concept}` : tagPrefix,
        });
      }
    }
    for (const r of src.recurring_items || []) {
      if (r) merged.recurring_items.push({ ...r, title: `${r.title || r.concept || ''} (${prof.name || ''})` });
    }
    for (const i of src.installments || []) {
      if (i) merged.installments.push({ ...i, title: `${i.title || ''} (${prof.name || ''})` });
    }
    for (const g of src.savings_goals || src.goals || []) {
      if (g) {
        const gMerged = { ...g, title: `${g.title || g.name || ''} (${prof.name || ''})`, name: `${g.name || g.title || ''} (${prof.name || ''})` };
        merged.savings_goals.push(gMerged);
        merged.goals.push(gMerged);
      }
    }
    for (const ln of src.loans || []) {
      if (ln) merged.loans.push({ ...ln, entity: `${ln.entity || ''} (${prof.name || ''})` });
    }
    for (const sd of src.shared_debts || []) {
      if (sd) merged.shared_debts.push({ ...sd, concept: `${sd.concept || ''} (${prof.name || ''})` });
    }
    for (const trs of src.tithe_reserves || []) {
      if (trs) merged.tithe_reserves.push({ ...trs });
    }
    for (const dc of src.daily_cashflow_logs || []) {
      if (dc) merged.daily_cashflow_logs.push({ ...dc });
    }
    for (const inv of src.investments || []) {
      if (inv) merged.investments.push({ ...inv, name: `${inv.name || ''} (${prof.name || ''})` });
    }
    for (const ob of src.obligations || []) {
      if (ob) merged.obligations.push({ ...ob, name: `${ob.name || ''} (${prof.name || ''})` });
    }
    for (const cc of src.credit_cards || []) {
      if (cc) merged.credit_cards.push({ ...cc, name: `${cc.name || ''} (${prof.name || ''})` });
    }
    for (const c of src.categories || []) {
      if (c && !seenCat.has(c.id)) {
        seenCat.add(c.id);
        merged.categories.push(c);
      }
    }
    for (const [ck, cv] of Object.entries(src.category_budgets || {})) {
      merged.category_budgets[ck] = (merged.category_budgets[ck] || 0) + safeInt(cv, 0);
    }
  }
  return merged;
}

/**
 * Devuelve la lista normalizada de perfiles financieros y el perfil activo.
 */
export function getFinanceProfilesMeta(cmdState) {
  const tp = cmdState?.treasury_profiles;
  if (!tp || !Array.isArray(tp.items) || tp.items.length === 0) {
    return {
      activeId: 'default',
      items: [
        {
          id: 'default',
          name: trText('Mis Finanzas', 'My Finances'),
          icon: 'wallet',
          color: '#34D399',
          is_default: true,
          txCount: Array.isArray(cmdState?.treasury?.transactions)
            ? cmdState.treasury.transactions.filter((t) => !t.deleted_at).length
            : 0,
        },
      ],
    };
  }
  const activeId = String(tp.active_id || tp.items[0].id || 'default');
  return {
    activeId,
    items: tp.items.map((p) => ({
      id: p.id,
      name: p.name || trText('Perfil', 'Profile'),
      icon: p.icon || 'wallet',
      color: p.color || '#38BDF8',
      is_default: Boolean(p.is_default),
      txCount: Array.isArray((p.id === activeId ? cmdState?.treasury?.transactions : p.data?.transactions))
        ? (p.id === activeId ? cmdState.treasury.transactions : p.data.transactions).filter((t) => !t.deleted_at).length
        : 0,
    })),
  };
}

/**
 * Modal de gestión completa de Perfiles Financieros (crear, renombrar, cambiar color/ícono, eliminar).
 */
export function openFinanceProfilesModal({ cmdState, onAfterChange = null } = {}) {
  const meta = getFinanceProfilesMeta(cmdState);
  let editingId = null;
  let selectedIcon = 'wallet';
  let selectedColor = '#38BDF8';
  let cloneMode = false;

  const listWrap = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } });
  const inName = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '60',
    placeholder: trText('Ej: Personal, Hogar, Emprendimiento...', 'Ex: Personal, Household, Business...'),
  });
  const formHeading = h(
    'strong',
    { style: { fontSize: '12.5px', color: 'var(--text-primary)' } },
    trText('Crear nuevo perfil financiero', 'Create new finance profile')
  );
  const chkClone = h('input', { type: 'checkbox', checked: false });
  chkClone.addEventListener('change', () => {
    cloneMode = Boolean(chkClone.checked);
  });
  const cloneRow = h(
    'label',
    { style: { display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: 'var(--text-secondary)', cursor: 'pointer' } },
    chkClone,
    trText('Copiar cuentas y categorías actuales (sin clonarlo empieza en $ 0)', 'Copy current accounts & categories (unchecked starts clean at $ 0)')
  );

  const iconRow = h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '6px' } });
  const colorRow = h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '6px' } });

  const renderPickers = () => {
    clear(iconRow);
    PROFILE_ICONS.forEach((ic) => {
      const active = selectedIcon === ic;
      iconRow.appendChild(
        h(
          'button',
          {
            type: 'button',
            class: `btn btn-sm${active ? ' btn-primary' : ''}`,
            onClick: () => {
              selectedIcon = ic;
              renderPickers();
            },
          },
          financeIconSvg(ic, 13)
        )
      );
    });
    clear(colorRow);
    PROFILE_COLORS.forEach((col) => {
      const active = selectedColor.toUpperCase() === col.toUpperCase();
      colorRow.appendChild(
        h('button', {
          type: 'button',
          'aria-label': col,
          style: {
            width: '24px',
            height: '24px',
            borderRadius: '999px',
            background: col,
            border: active ? '2px solid #fff' : '1px solid var(--border-subtle)',
            boxShadow: active ? `0 0 0 2px ${col}` : 'none',
            cursor: 'pointer',
          },
          onClick: () => {
            selectedColor = col;
            renderPickers();
          },
        })
      );
    });
  };
  renderPickers();

  const btnCancelEdit = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-sm',
      style: { display: 'none' },
      onClick: () => {
        editingId = null;
        inName.value = '';
        formHeading.textContent = trText('Crear nuevo perfil financiero', 'Create new finance profile');
        cloneRow.style.display = 'flex';
        btnCancelEdit.style.display = 'none';
      },
    },
    trText('Cancelar edición', 'Cancel edit')
  );

  const renderList = (profilesMeta) => {
    clear(listWrap);
    profilesMeta.items.forEach((prof) => {
      const isActive = prof.id === profilesMeta.activeId;
      const itemRow = h(
        'div',
        {
          style: {
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            padding: '10px 12px',
            borderRadius: '10px',
            background: isActive ? 'color-mix(in srgb, ' + prof.color + ' 11%, var(--bg-elevated))' : 'var(--bg-inset)',
            border: isActive ? `1px solid ${prof.color}` : '1px solid var(--border-hairline)',
          },
        },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '10px', minWidth: '0', flex: '1 1 auto' } },
          h(
            'span',
            {
              style: {
                width: '30px',
                height: '30px',
                borderRadius: '8px',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: `${prof.color}22`,
                color: prof.color,
                flexShrink: '0',
              },
            },
            financeIconSvg(prof.icon, 15)
          ),
          h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: '2px', minWidth: '0' } },
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
              h('strong', { style: { fontSize: '13px', color: 'var(--text-primary)' } }, prof.name),
              isActive
                ? h('span', { class: 'tag tag-emerald', style: { fontSize: '10px' } }, trText('Activo', 'Active'))
                : null
            ),
            h(
              'span',
              { style: { fontSize: '11px', color: 'var(--text-muted)' } },
              trText(`${safeInt(prof.txCount, 0)} movimientos registrados`, `${safeInt(prof.txCount, 0)} transactions`)
            )
          )
        ),
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '6px', flexShrink: '0' } },
          !isActive
            ? h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-primary btn-sm',
                  onClick: async () => {
                    try {
                      await dispatchAction('treasury.profile.switch', { id: prof.id }, { recordUndo: false });
                      closeModal();
                      if (typeof onAfterChange === 'function') onAfterChange();
                      showToast(trText(`Perfil activo: ${prof.name}`, `Active profile: ${prof.name}`), 'success', { durationMs: 1800 });
                    } catch (err) {
                      showToast(err.message, 'error');
                    }
                  },
                },
                trText('Usar', 'Use')
              )
            : null,
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost btn-icon btn-sm',
              title: trText('Editar nombre y color', 'Edit name & color'),
              onClick: () => {
                editingId = prof.id;
                inName.value = prof.name;
                selectedIcon = prof.icon || 'wallet';
                selectedColor = prof.color || '#38BDF8';
                formHeading.textContent = trText(`Editando "${prof.name}"`, `Editing "${prof.name}"`);
                cloneRow.style.display = 'none';
                btnCancelEdit.style.display = 'inline-flex';
                renderPickers();
                inName.focus();
              },
            },
            financeIconSvg('edit', 13)
          ),
          profilesMeta.items.length > 1
            ? h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-ghost btn-icon btn-sm',
                  title: trText('Eliminar perfil', 'Delete profile'),
                  onClick: async () => {
                    const ok = await confirmModal({
                      title: trText('Eliminar perfil financiero', 'Delete finance profile'),
                      message: trText(
                        `¿Eliminar "${prof.name}" y todos los movimientos guardados dentro de este perfil?`,
                        `Delete "${prof.name}" and all financial data stored inside this profile?`
                      ),
                      confirmLabel: trText('Eliminar perfil', 'Delete profile'),
                      danger: true,
                    });
                    if (!ok) return;
                    try {
                      await dispatchAction('treasury.profile.delete', { id: prof.id }, { recordUndo: false });
                      closeModal();
                      if (typeof onAfterChange === 'function') onAfterChange();
                      showToast(trText(`Perfil "${prof.name}" eliminado.`, `Profile "${prof.name}" deleted.`), 'info');
                    } catch (err) {
                      showToast(err.message, 'error');
                    }
                  },
                },
                financeIconSvg('trash', 13)
              )
            : null
        )
      );
      listWrap.appendChild(itemRow);
    });
  };

  renderList(meta);

  const btnSaveProfile = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-primary btn-sm',
      onClick: async () => {
        const cleanName = String(inName.value || '').trim();
        if (!cleanName) {
          showToast(trText('Escribí un nombre para el perfil.', 'Enter a profile name.'), 'error');
          inName.focus();
          return;
        }
        try {
          await dispatchAction(
            'treasury.profile.save',
            {
              ...(editingId ? { id: editingId } : {}),
              name: cleanName,
              icon: selectedIcon,
              color: selectedColor,
              clone_current: cloneMode,
              switch_to: !editingId,
            },
            { recordUndo: false }
          );
          closeModal();
          if (typeof onAfterChange === 'function') onAfterChange();
          showToast(
            editingId
              ? trText(`Perfil "${cleanName}" actualizado.`, `Profile "${cleanName}" updated.`)
              : trText(`Perfil "${cleanName}" creado y activado.`, `Profile "${cleanName}" created and active.`),
            'success'
          );
        } catch (err) {
          showToast(err.message, 'error');
        }
      },
    },
    financeIconSvg('check', 13),
    trText('Guardar perfil', 'Save profile')
  );

  const body = h(
    'div',
    { style: { display: 'flex', flexDirection: 'column', gap: '14px' } },
    h(
      'div',
      { style: { fontSize: '12.5px', color: 'var(--text-secondary)', lineHeight: '1.45' } },
      trText(
        'Cada perfil mantiene sus propias cuentas, movimientos, contactos, presupuestos, inversiones y fijos sin mezclar saldos ni métricas.',
        'Each profile keeps isolated accounts, transactions, contacts, budgets, investments, and fixed obligations without mixing balances.'
      )
    ),
    listWrap,
    h(
      'div',
      {
        style: {
          padding: '12px',
          borderRadius: '10px',
          background: 'var(--bg-inset)',
          border: '1px solid var(--border-hairline)',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
        },
      },
      h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' } }, formHeading, btnCancelEdit),
      h('label', { class: 'inspector-field' }, h('span', { class: 'inspector-label' }, trText('Nombre del perfil', 'Profile name')), inName),
      h(
        'div',
        { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '10px' } },
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: '5px' } }, h('span', { class: 'inspector-label' }, trText('Ícono', 'Icon')), iconRow),
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: '5px' } }, h('span', { class: 'inspector-label' }, trText('Color', 'Color')), colorRow)
      ),
      cloneRow,
      h('div', { style: { display: 'flex', justifyContent: 'flex-end' } }, btnSaveProfile)
    )
  );

  openModal({
    title: trText('Perfiles de Finanzas', 'Finance Profiles'),
    body,
    actions: [{ label: trText('Cerrar', 'Close'), class: 'btn' }],
    animated: !isReducedAnim(),
  });
}

/**
 * Barra compacta para el hero de Finanzas: muestra el perfil activo, accesos rápidos y gestor.
 */
export function buildFinanceProfileBar({ cmdState, onAfterSwitch = null } = {}) {
  const meta = getFinanceProfilesMeta(cmdState);
  return h(
    'div',
    {
      class: 'fin-profile-bar',
      style: {
        display: 'flex',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '6px',
        padding: '6px 10px',
        borderRadius: '10px',
        background: 'var(--bg-inset)',
        border: '1px solid var(--border-hairline)',
      },
    },
    h(
      'span',
      {
        style: {
          fontSize: '11px',
          fontWeight: '700',
          color: 'var(--text-muted)',
          textTransform: 'uppercase',
          letterSpacing: '0.04em',
          display: 'inline-flex',
          alignItems: 'center',
          gap: '5px',
          marginRight: '2px',
        },
      },
      financeIconSvg('users', 12),
      trText('Perfil:', 'Profile:')
    ),
    ...meta.items.map((prof) => {
      const isActive = !_consolidatedProfilesActive && prof.id === meta.activeId;
      return h(
        'button',
        {
          type: 'button',
          class: `fin-profile-pill${isActive ? ' active' : ''}`,
          'data-fin-profile-id': prof.id,
          style: {
            display: 'inline-flex',
            alignItems: 'center',
            gap: '5px',
            padding: '4px 10px',
            borderRadius: '999px',
            fontSize: '11.5px',
            fontWeight: isActive ? '700' : '600',
            cursor: 'pointer',
            border: isActive ? `1px solid ${prof.color}` : '1px solid var(--border-hairline)',
            background: isActive ? `${prof.color}22` : 'var(--bg-elevated)',
            color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
          },
          onClick: async () => {
            if (!_consolidatedProfilesActive && isActive) return;
            _consolidatedProfilesActive = false;
            try {
              if (prof.id !== meta.activeId) {
                await dispatchAction('treasury.profile.switch', { id: prof.id }, { recordUndo: false });
              }
              if (typeof onAfterSwitch === 'function') onAfterSwitch();
              showToast(trText(`Perfil activo: ${prof.name}`, `Active profile: ${prof.name}`), 'success', { durationMs: 1700 });
            } catch (err) {
              showToast(err.message, 'error');
            }
          },
        },
        h('span', { style: { color: prof.color, display: 'inline-flex' } }, financeIconSvg(prof.icon, 12)),
        prof.name
      );
    }),
    meta.items.length > 1
      ? h(
          'button',
          {
            type: 'button',
            class: `fin-profile-pill${_consolidatedProfilesActive ? ' active' : ''}`,
            'data-fin-profile-consolidated': '1',
            title: trText('Une saldos, movimientos y métricas de todos tus perfiles financieros en una vista consolidada', 'Combine balances, transactions & metrics across all finance profiles'),
            style: {
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '4px 10px',
              borderRadius: '999px',
              fontSize: '11.5px',
              fontWeight: _consolidatedProfilesActive ? '700' : '600',
              cursor: 'pointer',
              border: _consolidatedProfilesActive ? '1px solid #38BDF8' : '1px solid var(--border-hairline)',
              background: _consolidatedProfilesActive ? 'rgba(56, 189, 248, 0.22)' : 'var(--bg-elevated)',
              color: _consolidatedProfilesActive ? 'var(--text-primary)' : 'var(--text-secondary)',
            },
            onClick: () => {
              _consolidatedProfilesActive = !_consolidatedProfilesActive;
              if (typeof onAfterSwitch === 'function') onAfterSwitch();
              showToast(
                _consolidatedProfilesActive
                  ? trText('Vista consolidada activa (Todos los perfiles)', 'Consolidated view active (All profiles)')
                  : trText('Regresaste al perfil individual activo', 'Returned to active profile'),
                'info',
                1800
              );
            },
          },
          h('span', { style: { color: '#38BDF8', display: 'inline-flex' } }, financeIconSvg('layers', 12)),
          trText('Todos', 'All')
        )
      : null,
    h(
      'button',
      {
        type: 'button',
        class: 'btn btn-sm',
        'data-fin-manage-profiles': '1',
        style: { padding: '4px 9px', fontSize: '11.5px' },
        onClick: () => openFinanceProfilesModal({ cmdState, onAfterChange: onAfterSwitch }),
      },
      financeIconSvg('plus', 12),
      trText('Perfiles', 'Profiles')
    ),
    buildHelpQBtn({
      title: trText('¿Para qué sirven los Perfiles de Finanzas?', 'What are Finance Profiles for?'),
      explanation: trText(
        'Te permiten separar completamente tus finanzas personales de las de tu hogar, pareja, proyecto o emprendimiento sin mezclar saldos ni movimientos.',
        'They let you cleanly separate personal finances from household, shared, or business ledgers without mixing balances or entries.'
      ),
      formula: trText(
        'Al cambiar de perfil se guarda automáticamente todo lo del perfil actual y se carga el libro del perfil elegido.',
        'Switching profiles automatically saves your current ledger and loads the selected profile.'
      ),
    })
  );
}
