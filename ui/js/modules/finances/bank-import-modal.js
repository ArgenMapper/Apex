/**
 * APEX vNext — Importador Offline de Resúmenes Bancarios y Billeteras (CSV / XLSX / PDF)
 * - 100% offline: usa QFileDialog nativo vía Python (`callPickBankStatementFile`).
 * - Mapeador de columnas reutilizable con plantillas guardadas por banco (`treasury.bank_import_templates`).
 * - Reglas automáticas editables (`treasury.categorization_rules`) aplicadas en vivo a la vista previa.
 * - Detección automática de duplicados por fecha y monto contra el Libro Mayor.
 * - Estándar Apex vNext: modal 3 zonas (sticky header/footer), grilla simétrica 2 cols, divulgación progresiva.
 */

import { clear, h } from '../../dom.js';
import { dispatchAction, formatCents, getAppLanguage, store } from '../../state.js';
import { callPickBankStatementFile } from '../../bridge-client.js';
import { closeModal, openModal } from '../../components/modal.js';
import { showToast } from '../../components/toast.js';
import { financeIconSvg } from './icons.js';

const trText = (es, en) => (getAppLanguage() === 'en' ? en : es);

const TX_CATEGORY_OPTIONS = Object.freeze([
  { id: 'survival', es: 'Hogar / Fijos / Transporte', en: 'Essentials / Transport' },
  { id: 'general', es: 'Compras generales', en: 'General' },
  { id: 'leisure', es: 'Ocio y Entretenimiento', en: 'Leisure' },
  { id: 'study', es: 'Estudio y Formación', en: 'Study' },
  { id: 'investment', es: 'Ahorro e Inversión', en: 'Investment' },
  { id: 'salary', es: 'Sueldo / Haberes', en: 'Salary' },
  { id: 'variable_work', es: 'Trabajo variable / Freelance', en: 'Variable income' },
  { id: 'extraordinary_inc', es: 'Ingreso extraordinario / Reintegro', en: 'Extraordinary / Refund' },
  { id: 'diezmo', es: 'Diezmo', en: 'Tithe' },
  { id: 'ofrendas', es: 'Ofrendas', en: 'Offerings' },
]);

function categoryLabel(catId) {
  const hit = TX_CATEGORY_OPTIONS.find((c) => c.id === catId);
  return hit ? trText(hit.es, hit.en) : String(catId || 'general');
}

export function openBankImportModal({ tr, subAccounts = [], formatMoney = formatCents, onImported = null } = {}) {
  const accounts = Array.isArray(subAccounts) && subAccounts.length
    ? subAccounts
    : Array.isArray(store.commandState?.treasury?.sub_accounts)
      ? store.commandState.treasury.sub_accounts
      : [];

  let state = {
    fileName: '',
    fileType: '',
    delimiter: '',
    headers: [],
    rawRows: [],
    mapping: {
      date_col: '',
      desc_col: '',
      amount_col: '',
      debit_col: '',
      credit_col: '',
      amount_mode: 'single',
      skip_rows: 0,
    },
    accountId: accounts[0]?.id || '',
    rows: [],
    summary: null,
    loading: false,
    importing: false,
    skipDuplicates: true,
    selectedTemplateId: '',
  };

  const getTemplates = () =>
    Array.isArray(store.commandState?.treasury?.bank_import_templates)
      ? store.commandState.treasury.bank_import_templates
      : Array.isArray(tr?.bank_import_templates)
        ? tr.bank_import_templates
        : [];

  const getRules = () =>
    Array.isArray(store.commandState?.treasury?.categorization_rules)
      ? store.commandState.treasury.categorization_rules
      : Array.isArray(tr?.categorization_rules)
        ? tr.categorization_rules
        : [];

  const bodyRoot = h('div', {
    class: 'apex-bank-import-root',
    style: { display: 'flex', flexDirection: 'column', gap: '14px' },
    'data-bank-import-modal': '1',
  });

  const applyBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-primary',
      disabled: true,
      'data-bank-import-apply': '1',
      onClick: () => void handleApplyImport(),
    },
    financeIconSvg('check', 14),
    trText('Importar seleccionados', 'Import selected')
  );

  const updateFooterState = () => {
    const selectedCount = state.rows.filter((r) => r.selected).length;
    applyBtn.disabled = state.importing || state.loading || selectedCount === 0;
    clear(applyBtn);
    applyBtn.appendChild(financeIconSvg('check', 14));
    applyBtn.appendChild(
      document.createTextNode(
        state.importing
          ? trText('Importando...', 'Importing...')
          : selectedCount > 0
            ? trText(`Importar ${selectedCount} movimiento(s)`, `Import ${selectedCount} transaction(s)`)
            : trText('Importar seleccionados', 'Import selected')
      )
    );
  };

  async function refreshPreview() {
    if (!state.headers.length || !state.rawRows.length) return;
    state.loading = true;
    renderBody();
    try {
      const res = await dispatchAction(
        'treasury.bank_import.preview',
        {
          headers: state.headers,
          raw_rows: state.rawRows,
          mapping: state.mapping,
          account_id: state.accountId || null,
        },
        { recordUndo: false, silent: true }
      );
      if (res?.preview) {
        state.mapping = { ...state.mapping, ...(res.preview.mapping || {}) };
        state.rows = Array.isArray(res.preview.rows) ? res.preview.rows : [];
        state.summary = res.preview.summary || null;
      }
    } catch (err) {
      showToast(err?.message || trText('Error recalculando vista previa.', 'Error rebuilding preview.'), 'error');
    } finally {
      state.loading = false;
      renderBody();
    }
  }

  async function handlePickFile() {
    state.loading = true;
    renderBody();
    try {
      const res = await callPickBankStatementFile();
      if (!res || res.cancelled) {
        state.loading = false;
        renderBody();
        return;
      }
      state.fileName = String(res.file_name || '');
      state.fileType = String(res.file_type || '').toUpperCase();
      state.delimiter = String(res.delimiter || '');
      state.headers = Array.isArray(res.headers) ? res.headers : [];
      state.rawRows = Array.isArray(res.raw_rows) ? res.raw_rows : [];
      const pv = res.preview || {};
      state.mapping = {
        date_col: pv.mapping?.date_col || '',
        desc_col: pv.mapping?.desc_col || '',
        amount_col: pv.mapping?.amount_col || '',
        debit_col: pv.mapping?.debit_col || '',
        credit_col: pv.mapping?.credit_col || '',
        amount_mode: pv.mapping?.amount_mode || 'single',
        skip_rows: Number(pv.mapping?.skip_rows || 0),
      };
      state.rows = Array.isArray(pv.rows) ? pv.rows : [];
      state.summary = pv.summary || null;
      if (state.rows.length === 0) {
        showToast(
          trText(
            'Archivo leído, pero no se detectaron filas válidas. Ajustá el mapeo de columnas.',
            'File loaded, no valid rows detected. Adjust column mapping.'
          ),
          'warning',
          3200
        );
      }
    } catch (err) {
      showToast(err?.message || trText('No se pudo leer el archivo seleccionado.', 'Could not read selected file.'), 'error');
    } finally {
      state.loading = false;
      renderBody();
    }
  }

  async function handleApplyImport() {
    const selectedRows = state.rows.filter((r) => r.selected);
    if (!selectedRows.length) return;
    state.importing = true;
    updateFooterState();
    try {
      const res = await dispatchAction(
        'treasury.bank_import.apply',
        {
          rows: selectedRows,
          account_id: state.accountId || null,
          skip_duplicates: state.skipDuplicates,
        },
        { recordUndo: true }
      );
      const count = Number(res?.imported_count || 0);
      const skipped = Number(res?.skipped_duplicates || 0);
      closeModal();
      showToast(
        trText(
          `✓ ${count} movimiento(s) importado(s)${skipped > 0 ? ` (${skipped} duplicado(s) omitido(s))` : ''}.`,
          `✓ Imported ${count} transaction(s)${skipped > 0 ? ` (${skipped} duplicate(s) skipped)` : ''}.`
        ),
        'success',
        3400
      );
      if (typeof onImported === 'function') onImported(res);
    } catch (err) {
      showToast(err?.message || trText('Error al importar movimientos.', 'Error importing transactions.'), 'error');
      state.importing = false;
      updateFooterState();
    }
  }

  function makeColumnSelect(currentVal, onChange) {
    const sel = h(
      'select',
      {
        class: 'input',
        style: { width: '100%' },
        onChange: (ev) => onChange(ev.target.value),
      },
      h('option', { value: '' }, trText('— Sin asignar —', '— Unassigned —')),
      ...state.headers.map((hdr) =>
        h('option', { value: hdr, selected: hdr === currentVal ? 'selected' : undefined }, hdr)
      )
    );
    sel.value = currentVal || '';
    return sel;
  }

  function buildRulesAccordion() {
    const rules = getRules();
    const patInput = h('input', {
      type: 'text',
      class: 'input',
      placeholder: trText('Ej: YPF, Carrefour, Netflix...', 'e.g. Shell, Uber, Netflix...'),
      'data-bank-rule-pattern': '1',
    });
    const catSelect = h(
      'select',
      { class: 'input', 'data-bank-rule-category': '1' },
      ...TX_CATEGORY_OPTIONS.map((c) => h('option', { value: c.id }, trText(c.es, c.en)))
    );
    catSelect.value = 'survival';

    const addRuleBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-soft btn-sm',
        'data-bank-rule-add': '1',
        onClick: async () => {
          const pat = String(patInput.value || '').trim();
          if (!pat) {
            showToast(trText('Escribí un texto a buscar en la descripción.', 'Enter text to match in description.'), 'warning');
            return;
          }
          try {
            await dispatchAction(
              'treasury.bank_rule.save',
              { pattern: pat, match_type: 'contains', category: catSelect.value, kind: 'any', active: true },
              { recordUndo: false, silent: true }
            );
            patInput.value = '';
            showToast(trText(`Regla guardada: "${pat}" → ${categoryLabel(catSelect.value)}`, `Rule saved: "${pat}" → ${categoryLabel(catSelect.value)}`), 'success', 2200);
            if (state.headers.length) await refreshPreview();
            else renderBody();
          } catch (err) {
            showToast(err?.message || trText('No se pudo guardar la regla.', 'Could not save rule.'), 'error');
          }
        },
      },
      '+ ',
      trText('Agregar regla', 'Add rule')
    );

    const rulesList = rules.length
      ? h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '8px' } },
          ...rules.map((r) =>
            h(
              'div',
              {
                style: {
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                  padding: '6px 10px',
                  borderRadius: '10px',
                  background: 'var(--bg-surface-2, rgba(255,255,255,0.04))',
                },
              },
              h(
                'span',
                { style: { fontSize: '12px', color: 'var(--text-primary)' } },
                trText('Si contiene ', 'If contains '),
                h('strong', { class: 'mono' }, `"${r.pattern}"`),
                ' → ',
                h('span', { class: 'tag tag-cyan', style: { fontSize: '11px' } }, categoryLabel(r.category))
              ),
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-ghost btn-xs',
                  title: trText('Eliminar regla', 'Delete rule'),
                  onClick: async () => {
                    await dispatchAction('treasury.bank_rule.delete', { id: r.id }, { recordUndo: false, silent: true });
                    if (state.headers.length) await refreshPreview();
                    else renderBody();
                  },
                },
                financeIconSvg('trash', 12)
              )
            )
          )
        )
      : h(
          'div',
          { class: 'apex-inline-hint', style: { marginTop: '6px' } },
          trText(
            'Todavía no definiste reglas propias. Ejemplo: si descripción contiene "YPF" → Hogar / Fijos / Transporte.',
            'No custom rules yet. Example: if description contains "YPF" → Essentials / Transport.'
          )
        );

    const det = h(
      'details',
      { class: 'apex-advanced-accordion', 'data-bank-rules-accordion': '1' },
      h(
        'summary',
        null,
        h('span', null, trText('Reglas automáticas de categorización', 'Automatic Categorization Rules')),
        h('span', { class: 'apex-advanced-badge' }, `${rules.length}`)
      ),
      h(
        'div',
        { class: 'apex-advanced-body', style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
        h(
          'div',
          { class: 'apex-form-grid-2' },
          h(
            'label',
            { class: 'field-group' },
            h('span', { class: 'field-label' }, trText('Si descripción contiene', 'If description contains')),
            patInput
          ),
          h(
            'label',
            { class: 'field-group' },
            h('span', { class: 'field-label' }, trText('Asignar categoría', 'Assign category')),
            catSelect
          )
        ),
        h('div', { style: { display: 'flex', justifyContent: 'flex-end' } }, addRuleBtn),
        rulesList
      )
    );
    return det;
  }

  function renderBody() {
    clear(bodyRoot);
    const templates = getTemplates();

    // 1. Selector de archivo y cuenta destino (grilla simétrica 2 cols)
    const accSelect = h(
      'select',
      {
        class: 'input',
        style: { width: '100%' },
        'data-bank-import-account': '1',
        onChange: (ev) => {
          state.accountId = ev.target.value;
          state.rows.forEach((r) => {
            r.account_id = state.accountId || null;
          });
        },
      },
      h('option', { value: '' }, trText('Cuenta por defecto', 'Default account')),
      ...accounts.map((a) =>
        h('option', { value: a.id, selected: a.id === state.accountId ? 'selected' : undefined }, a.name || a.id)
      )
    );
    accSelect.value = state.accountId || '';

    const topGrid = h(
      'div',
      { class: 'apex-form-grid-2' },
      h(
        'div',
        { class: 'field-group' },
        h('span', { class: 'field-label' }, trText('Archivo de resumen (100% offline)', 'Statement file (100% offline)')),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-primary',
            style: { width: '100%', justifyContent: 'center' },
            disabled: state.loading,
            'data-bank-pick-file': '1',
            onClick: () => void handlePickFile(),
          },
          financeIconSvg('upload', 14),
          state.fileName
            ? `${state.fileName} (${state.fileType})`
            : trText('Elegir CSV, XLSX o PDF...', 'Choose CSV, XLSX or PDF...')
        ),
        h(
          'span',
          { class: 'apex-inline-hint' },
          trText(
            'Compatible con Mercado Pago, bancos locales (Galicia, Santander, BBVA, Macro, Nación, Brubank) y planillas propias.',
            'Works with local banks, digital wallets (Mercado Pago) and custom CSV/XLSX/PDF statements.'
          )
        )
      ),
      h(
        'label',
        { class: 'field-group' },
        h('span', { class: 'field-label' }, trText('Cuenta destino en Apex', 'Target Apex account')),
        accSelect,
        h(
          'span',
          { class: 'apex-inline-hint' },
          trText(
            'Los movimientos importados impactarán en esta cuenta sin duplicar registros existentes.',
            'Imported transactions will be posted to this account while skipping duplicates.'
          )
        )
      )
    );
    bodyRoot.appendChild(topGrid);

    // Plantillas guardadas por banco (si existen)
    if (templates.length > 0 && state.headers.length > 0) {
      const tplBar = h(
        'div',
        { style: { display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' } },
        h('span', { class: 'sub-hint', style: { fontSize: '11.5px', fontWeight: '600' } }, trText('Plantillas guardadas:', 'Saved bank templates:')),
        ...templates.map((tpl) =>
          h(
            'div',
            { style: { display: 'inline-flex', alignItems: 'center', gap: '2px' } },
            h(
              'button',
              {
                type: 'button',
                class: `vnext-pill-btn${state.selectedTemplateId === tpl.id ? ' is-accent' : ''}`,
                style: { fontSize: '11.5px', padding: '4px 10px' },
                onClick: () => {
                  state.selectedTemplateId = tpl.id;
                  state.mapping = {
                    date_col: tpl.date_col || state.mapping.date_col,
                    desc_col: tpl.desc_col || state.mapping.desc_col,
                    amount_col: tpl.amount_col || state.mapping.amount_col,
                    debit_col: tpl.debit_col || '',
                    credit_col: tpl.credit_col || '',
                    amount_mode: tpl.amount_mode || 'single',
                    skip_rows: Number(tpl.skip_rows || 0),
                  };
                  if (tpl.account_id) state.accountId = tpl.account_id;
                  void refreshPreview();
                },
              },
              tpl.name
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'btn btn-ghost btn-xs',
                title: trText('Eliminar plantilla', 'Delete template'),
                onClick: async () => {
                  await dispatchAction('treasury.bank_template.delete', { id: tpl.id }, { recordUndo: false, silent: true });
                  renderBody();
                },
              },
              '×'
            )
          )
        )
      );
      bodyRoot.appendChild(tplBar);
    }

    // 2. Mapeador de columnas (colapsable cuando ya hay filas válidas, abierto si falló)
    if (state.headers.length > 0) {
      const modeSel = h(
        'select',
        {
          class: 'input',
          style: { width: '100%' },
          onChange: (ev) => {
            state.mapping.amount_mode = ev.target.value;
            renderBody();
          },
        },
        h('option', { value: 'single' }, trText('Columna única (+/-)', 'Single amount column (+/-)')),
        h('option', { value: 'debit_credit' }, trText('Dos columnas (Débito / Crédito)', 'Two columns (Debit / Credit)'))
      );
      modeSel.value = state.mapping.amount_mode || 'single';

      const tplNameInput = h('input', {
        type: 'text',
        class: 'input',
        placeholder: trText('Nombre de plantilla (ej: Mercado Pago)', 'Template name (e.g. Bank X)'),
      });

      const mapDetails = h(
        'details',
        { class: 'apex-advanced-accordion', open: state.rows.length === 0 ? true : undefined },
        h(
          'summary',
          null,
          h('span', null, trText('Mapeo de columnas y plantillas por banco', 'Column Mapping & Bank Templates')),
          h('span', { class: 'apex-advanced-badge' }, `${state.headers.length} cols`)
        ),
        h(
          'div',
          { class: 'apex-advanced-body', style: { display: 'flex', flexDirection: 'column', gap: '10px' } },
          h(
            'div',
            { class: 'apex-form-grid-2' },
            h('label', { class: 'field-group' }, h('span', { class: 'field-label' }, trText('Columna Fecha', 'Date column')), makeColumnSelect(state.mapping.date_col, (v) => { state.mapping.date_col = v; })),
            h('label', { class: 'field-group' }, h('span', { class: 'field-label' }, trText('Columna Descripción', 'Description column')), makeColumnSelect(state.mapping.desc_col, (v) => { state.mapping.desc_col = v; })),
            h('label', { class: 'field-group' }, h('span', { class: 'field-label' }, trText('Formato de montos', 'Amount mode')), modeSel),
            state.mapping.amount_mode === 'debit_credit'
              ? h('label', { class: 'field-group' }, h('span', { class: 'field-label' }, trText('Columna Débito (Egreso)', 'Debit column')), makeColumnSelect(state.mapping.debit_col, (v) => { state.mapping.debit_col = v; }))
              : h('label', { class: 'field-group' }, h('span', { class: 'field-label' }, trText('Columna Monto', 'Amount column')), makeColumnSelect(state.mapping.amount_col, (v) => { state.mapping.amount_col = v; })),
            state.mapping.amount_mode === 'debit_credit'
              ? h('label', { class: 'field-group' }, h('span', { class: 'field-label' }, trText('Columna Crédito (Ingreso)', 'Credit column')), makeColumnSelect(state.mapping.credit_col, (v) => { state.mapping.credit_col = v; }))
              : h('div', null),
            h(
              'div',
              { class: 'field-group', style: { justifyContent: 'flex-end' } },
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-soft btn-sm',
                  onClick: () => void refreshPreview(),
                },
                trText('Aplicar mapeo a vista previa', 'Apply mapping to preview')
              )
            )
          ),
          h(
            'div',
            { class: 'apex-form-grid-2', style: { alignItems: 'end' } },
            h('label', { class: 'field-group' }, h('span', { class: 'field-label' }, trText('Guardar como plantilla reutilizable', 'Save as reusable bank template')), tplNameInput),
            h(
              'button',
              {
                type: 'button',
                class: 'btn btn-ghost btn-sm',
                onClick: async () => {
                  const name = String(tplNameInput.value || '').trim();
                  if (!name) {
                    showToast(trText('Ingresá un nombre para la plantilla del banco.', 'Enter a bank template name.'), 'warning');
                    return;
                  }
                  const saved = await dispatchAction(
                    'treasury.bank_template.save',
                    {
                      name,
                      delimiter: state.delimiter,
                      ...state.mapping,
                      account_id: state.accountId || null,
                    },
                    { recordUndo: false, silent: true }
                  );
                  if (saved?.template?.id) state.selectedTemplateId = saved.template.id;
                  showToast(trText(`Plantilla "${name}" guardada.`, `Template "${name}" saved.`), 'success', 2200);
                  renderBody();
                },
              },
              trText('Guardar plantilla', 'Save template')
            )
          )
        )
      );
      bodyRoot.appendChild(mapDetails);
    }

    // 3. Reglas automáticas editables
    bodyRoot.appendChild(buildRulesAccordion());

    // 4. Vista previa de movimientos detectados
    if (state.rows.length > 0) {
      const selCount = state.rows.filter((r) => r.selected).length;
      const dupCount = state.rows.filter((r) => r.is_duplicate).length;
      const incTotal = state.rows.filter((r) => r.selected && r.kind === 'income').reduce((a, b) => a + b.amount_cents, 0);
      const expTotal = state.rows.filter((r) => r.selected && r.kind === 'expense').reduce((a, b) => a + b.amount_cents, 0);

      const summaryStrip = h(
        'div',
        {
          style: {
            display: 'grid',
            gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
            gap: '8px',
          },
        },
        ...[
          [trText('Detectados', 'Detected'), String(state.rows.length), 'var(--text-primary)'],
          [trText('Seleccionados', 'Selected'), `${selCount}${dupCount ? ` (${dupCount} dup.)` : ''}`, '#38BDF8'],
          [trText('Ingresos', 'Income'), `+${formatMoney(incTotal)}`, '#34D399'],
          [trText('Gastos', 'Expenses'), `-${formatMoney(expTotal)}`, '#FB7185'],
        ].map(([lbl, val, col]) =>
          h(
            'div',
            {
              style: {
                padding: '10px 12px',
                borderRadius: '12px',
                background: 'var(--bg-surface-2, rgba(255,255,255,0.04))',
                display: 'flex',
                flexDirection: 'column',
                gap: '2px',
              },
            },
            h('span', { class: 'sub-hint', style: { fontSize: '11px' } }, lbl),
            h('strong', { class: 'mono', style: { fontSize: '13.5px', color: col } }, val)
          )
        )
      );
      bodyRoot.appendChild(summaryStrip);

      const selectBar = h(
        'div',
        { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
        h(
          'div',
          { style: { display: 'flex', gap: '6px' } },
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost btn-xs',
              onClick: () => {
                state.rows.forEach((r) => { r.selected = !r.is_duplicate; });
                renderBody();
              },
            },
            trText('Seleccionar nuevos', 'Select new only')
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost btn-xs',
              onClick: () => {
                state.rows.forEach((r) => { r.selected = false; });
                renderBody();
              },
            },
            trText('Deseleccionar todos', 'Unselect all')
          )
        ),
        h(
          'label',
          { style: { display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '11.5px', color: 'var(--text-secondary)', cursor: 'pointer' } },
          h('input', {
            type: 'checkbox',
            checked: state.skipDuplicates ? 'checked' : undefined,
            onChange: (ev) => {
              state.skipDuplicates = Boolean(ev.target.checked);
            },
          }),
          trText(
            'Omitir duplicados exactos (fecha, monto y concepto)',
            'Skip exact duplicates (date, amount & concept)'
          )
        )
      );
      bodyRoot.appendChild(selectBar);

      const previewList = h(
        'div',
        {
          style: {
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
            maxHeight: '300px',
            overflowY: 'auto',
            paddingRight: '4px',
          },
          'data-bank-import-preview-list': '1',
        },
        ...state.rows.slice(0, 250).map((row) => {
          const cb = h('input', {
            type: 'checkbox',
            checked: row.selected ? 'checked' : undefined,
            onChange: (ev) => {
              row.selected = Boolean(ev.target.checked);
              updateFooterState();
              const selNodes = bodyRoot.querySelectorAll('.apex-import-summary-val');
              if (selNodes && selNodes.length >= 3) {
                const chosen = state.rows.filter((r) => r.selected);
                selNodes[0].textContent = String(chosen.length);
              }
            },
          });
          cb.checked = Boolean(row.selected);

          const catSel = h(
            'select',
            {
              class: 'input',
              style: { fontSize: '11.5px', padding: '4px 6px', maxWidth: '175px' },
              onChange: (ev) => {
                row.category = ev.target.value;
              },
            },
            ...TX_CATEGORY_OPTIONS.map((c) => h('option', { value: c.id }, trText(c.es, c.en)))
          );
          catSel.value = row.category || 'general';

          return h(
            'div',
            {
              style: {
                display: 'grid',
                gridTemplateColumns: '24px 86px minmax(0, 1fr) 175px 110px',
                alignItems: 'center',
                gap: '8px',
                padding: '8px 10px',
                borderRadius: '11px',
                background: row.is_duplicate
                  ? 'rgba(245, 158, 11, 0.08)'
                  : 'var(--bg-surface-2, rgba(255,255,255,0.035))',
                opacity: row.is_duplicate && !row.selected ? '0.68' : '1',
              },
            },
            cb,
            h('span', { class: 'mono', style: { fontSize: '11.5px', color: 'var(--text-secondary)' } }, row.date),
            h(
              'div',
              { style: { minWidth: '0', display: 'flex', flexDirection: 'column', gap: '2px' } },
              h(
                'span',
                { style: { fontSize: '12.5px', fontWeight: '500', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } },
                row.concept
              ),
              row.is_duplicate || row.matched_rule_id
                ? h(
                    'div',
                    { style: { display: 'flex', gap: '5px', flexWrap: 'wrap' } },
                    row.is_duplicate
                      ? h('span', { class: 'tag tag-amber', style: { fontSize: '10px', padding: '1px 6px' } }, trText('Duplicado detectado', 'Duplicate detected'))
                      : null,
                    row.matched_rule_id
                      ? h('span', { class: 'tag tag-emerald', style: { fontSize: '10px', padding: '1px 6px' } }, trText('Regla auto', 'Auto rule'))
                      : null
                  )
                : null
            ),
            catSel,
            h(
              'strong',
              {
                class: 'mono',
                style: {
                  fontSize: '12.5px',
                  textAlign: 'right',
                  color: row.kind === 'income' ? '#34D399' : '#FB7185',
                },
              },
              `${row.kind === 'income' ? '+' : '-'}${formatMoney(row.amount_cents)}`
            )
          );
        })
      );
      bodyRoot.appendChild(previewList);
      if (state.rows.length > 250) {
        bodyRoot.appendChild(
          h(
            'div',
            { class: 'apex-inline-hint' },
            trText(
              `Mostrando los primeros 250 de ${state.rows.length} movimientos detectados (todos los seleccionados se importarán).`,
              `Showing first 250 of ${state.rows.length} detected rows (all selected rows will be imported).`
            )
          )
        );
      }
    }

    updateFooterState();
  }

  renderBody();

  openModal({
    title: trText('Importar Resumen Bancario / Billetera (Offline)', 'Offline Bank & Wallet Statement Importer'),
    width: '880px',
    body: bodyRoot,
    footer: [
      h('button', { type: 'button', class: 'btn btn-ghost', onClick: () => closeModal() }, trText('Cancelar', 'Cancel')),
      applyBtn,
    ],
  });
}
