/**
 * APEX vNext — Bóveda Documental y Garantías
 * - Categorías: Identidad, Garantía / Factura, Contrato / Alquiler, Seguro / Póliza, Académico / Certificado, Otro.
 * - Archivos locales en `%APPDATA%\Apex\vault_docs\` validados por magic bytes (PDF/PNG/JPG) vía Python.
 * - Copiado sensible con limpieza automática a 45s (`callCopyToClipboard(val, true)`).
 * - Vínculo opcional a un Bien en Despensa y Stock o un ítem de CV Studio.
 * - Estándar Apex vNext: tarjetas flex uniformes, modal 3 zonas con divulgación progresiva.
 */

import { clear, h } from '../../dom.js';
import { dispatchAction, getAppLanguage, store } from '../../state.js';
import { callCopyToClipboard, callOpenVaultDocFile, callPickVaultDocFile } from '../../bridge-client.js';
import { closeModal, openModal } from '../../components/modal.js';
import { showToast } from '../../components/toast.js';
import { lucideIcon } from '../../components/capsule-list.js';

const trText = (es, en) => (getAppLanguage() === 'en' ? en : es);

export const VAULT_DOC_CATEGORIES = Object.freeze([
  'Identidad',
  'Garantía / Factura',
  'Contrato / Alquiler',
  'Seguro / Póliza',
  'Académico / Certificado',
  'Otro',
]);

let _vaultCatFilter = 'all';
let _vaultQuery = '';

function todayIsoLocal() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function daysUntilVaultDate(isoDate) {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(String(isoDate).slice(0, 10))) return null;
  const t = new Date(`${todayIsoLocal()}T00:00:00`).getTime();
  const target = new Date(`${String(isoDate).slice(0, 10)}T00:00:00`).getTime();
  return Math.round((target - t) / 86400000);
}

export function getVaultDocuments(cs = store.commandState) {
  return Array.isArray(cs?.vault_documents) ? cs.vault_documents.filter((d) => d && typeof d === 'object') : [];
}

export function getVaultDocsLinkedToStock(stockId, cs = store.commandState) {
  const sid = String(stockId || '').trim();
  if (!sid) return [];
  return getVaultDocuments(cs).filter((d) => String(d.linked_stock_id || '') === sid);
}

export function getVaultDocsLinkedToCvItem(cvItemId, cs = store.commandState) {
  const cid = String(cvItemId || '').trim();
  if (!cid) return [];
  return getVaultDocuments(cs).filter((d) => String(d.linked_cv_item_id || '') === cid);
}

function collectCvLinkOptions() {
  const mp = store.commandState?.cv_studio?.master_profile || {};
  const out = [];
  for (const [sec, label, nameKey] of [
    ['education', trText('Estudio', 'Education'), 'degree'],
    ['certifications', trText('Certificación', 'Certification'), 'name'],
    ['experience', trText('Experiencia', 'Experience'), 'role'],
    ['projects', trText('Proyecto', 'Project'), 'name'],
  ]) {
    const arr = Array.isArray(mp[sec]) ? mp[sec] : [];
    for (const it of arr) {
      if (!it || !it.id) continue;
      const title = String(it[nameKey] || it.institution || it.company || it.id).trim();
      if (title) out.push({ id: String(it.id), label: `${label}: ${title}` });
    }
  }
  return out;
}

function collectStockLinkOptions() {
  const items = Array.isArray(store.commandState?.treasury?.stock_inventory?.items)
    ? store.commandState.treasury.stock_inventory.items
    : [];
  return items
    .filter((it) => it && (!it.status || it.status === 'active'))
    .map((it) => ({
      id: String(it.id),
      label: `${it.name || it.id}${it.kind === 'durable' ? ` (${trText('Bien', 'Asset')})` : ''}`,
    }));
}

export function openVaultDocModal({
  doc = null,
  prefillStockId = '',
  prefillCvItemId = '',
  prefillCategory = '',
  prefillTitle = '',
  onSaved = null,
} = {}) {
  const isEdit = Boolean(doc && doc.id);
  const state = {
    title: doc?.title || prefillTitle || '',
    category: doc?.category || prefillCategory || (prefillStockId ? 'Garantía / Factura' : prefillCvItemId ? 'Académico / Certificado' : 'Identidad'),
    doc_number: doc?.doc_number || '',
    issued_at: doc?.issued_at || '',
    expires_at: doc?.expires_at || '',
    notes: doc?.notes || '',
    attachment_rel: doc?.attachment_rel || '',
    attachment_name: doc?.attachment_name || '',
    attachment_mime: doc?.attachment_mime || '',
    linked_stock_id: doc?.linked_stock_id || prefillStockId || '',
    linked_cv_item_id: doc?.linked_cv_item_id || prefillCvItemId || '',
  };

  const titleInput = h('input', {
    type: 'text',
    class: 'input',
    maxlength: '160',
    placeholder: trText('Ej: DNI, Garantía Notebook, Contrato Alquiler...', 'e.g. National ID, Laptop Warranty, Lease...'),
    value: state.title,
    'data-vdoc-title': '1',
  });
  const catSelect = h(
    'select',
    { class: 'input', 'data-vdoc-category': '1' },
    ...VAULT_DOC_CATEGORIES.map((c) => h('option', { value: c }, c))
  );
  catSelect.value = VAULT_DOC_CATEGORIES.includes(state.category) ? state.category : 'Otro';

  const numberInput = h('input', {
    type: 'text',
    class: 'input mono',
    maxlength: '120',
    placeholder: trText('Nº de póliza, DNI, serie, matrícula...', 'Policy #, ID #, serial...'),
    value: state.doc_number,
    'data-vdoc-number': '1',
  });
  const expiresInput = h('input', {
    type: 'date',
    class: 'input',
    value: state.expires_at,
    'data-vdoc-expires': '1',
  });

  // Adjunto local validado por magic bytes
  const attStatusNode = h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } });
  const renderAttStatus = () => {
    clear(attStatusNode);
    if (state.attachment_rel) {
      attStatusNode.append(
        h('span', { class: 'tag tag-emerald', style: { fontSize: '11px' } }, state.attachment_name || state.attachment_rel),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-ghost btn-xs',
            onClick: async () => {
              try {
                await callOpenVaultDocFile(state.attachment_rel);
              } catch (err) {
                showToast(err?.message || trText('No se pudo abrir el adjunto.', 'Could not open attachment.'), 'error');
              }
            },
          },
          trText('Abrir', 'Open')
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-ghost btn-xs',
            onClick: () => {
              state.attachment_rel = '';
              state.attachment_name = '';
              state.attachment_mime = '';
              renderAttStatus();
            },
          },
          trText('Quitar', 'Remove')
        )
      );
    } else {
      attStatusNode.append(
        h('span', { class: 'apex-inline-hint' }, trText('Sin archivo adjunto (opcional · PDF, PNG o JPG validado).', 'No file attached (optional · PDF, PNG or JPG).'))
      );
    }
  };
  renderAttStatus();

  const pickAttBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-soft btn-sm',
      'data-vdoc-pick-file': '1',
      onClick: async () => {
        try {
          const res = await callPickVaultDocFile();
          if (res && !res.cancelled && res.attachment_rel) {
            state.attachment_rel = res.attachment_rel;
            state.attachment_name = res.attachment_name || '';
            state.attachment_mime = res.attachment_mime || '';
            renderAttStatus();
            showToast(trText('Archivo verificado y guardado en la Bóveda.', 'File verified and stored in Vault.'), 'success', 2200);
          }
        } catch (err) {
          showToast(err?.message || trText('Archivo rechazado por seguridad.', 'File rejected by security check.'), 'error');
        }
      },
    },
    lucideIcon('upload', 13),
    trText('Adjuntar PDF / PNG / JPG', 'Attach PDF / PNG / JPG')
  );

  // Campos avanzados (acordeón colapsable por defecto)
  const issuedInput = h('input', {
    type: 'date',
    class: 'input',
    value: state.issued_at,
  });
  const stockOptions = collectStockLinkOptions();
  const stockSelect = h(
    'select',
    { class: 'input' },
    h('option', { value: '' }, trText('— Sin vínculo a Despensa/Stock —', '— Not linked to Stock —')),
    ...stockOptions.map((o) => h('option', { value: o.id }, o.label))
  );
  stockSelect.value = state.linked_stock_id;

  const cvOptions = collectCvLinkOptions();
  const cvSelect = h(
    'select',
    { class: 'input' },
    h('option', { value: '' }, trText('— Sin vínculo a CV Studio —', '— Not linked to CV Studio —')),
    ...cvOptions.map((o) => h('option', { value: o.id }, o.label))
  );
  cvSelect.value = state.linked_cv_item_id;

  const notesInput = h('textarea', {
    class: 'input',
    rows: '3',
    maxlength: '2000',
    placeholder: trText('Cobertura, condiciones de renovación, dónde está el original físico...', 'Coverage, renewal terms, physical location...'),
  });
  notesInput.value = state.notes;

  const advCount = [state.issued_at, state.linked_stock_id, state.linked_cv_item_id, state.notes].filter(Boolean).length;

  const submit = async () => {
    const cleanTitle = String(titleInput.value || '').trim();
    if (!cleanTitle) {
      showToast(trText('Ingresá un título para el documento.', 'Enter a title for the document.'), 'warning');
      titleInput.focus();
      return;
    }
    try {
      const payload = {
        ...(isEdit ? { id: doc.id } : {}),
        title: cleanTitle,
        category: catSelect.value,
        doc_number: String(numberInput.value || '').trim(),
        issued_at: String(issuedInput.value || '').trim(),
        expires_at: String(expiresInput.value || '').trim(),
        notes: String(notesInput.value || '').trim(),
        attachment_rel: state.attachment_rel || null,
        attachment_name: state.attachment_name || null,
        attachment_mime: state.attachment_mime || null,
        linked_stock_id: stockSelect.value || null,
        linked_cv_item_id: cvSelect.value || null,
      };
      const res = await dispatchAction('vault.doc.save', payload, { recordUndo: true });
      closeModal();
      showToast(
        isEdit ? trText('Documento actualizado.', 'Document updated.') : trText('Documento guardado en la Bóveda.', 'Document saved to Vault.'),
        'success',
        2200
      );
      if (typeof onSaved === 'function') onSaved(res?.document);
    } catch (err) {
      showToast(err?.message || trText('No se pudo guardar el documento.', 'Could not save document.'), 'error');
    }
  };

  const body = h(
    'div',
    { style: { display: 'flex', flexDirection: 'column', gap: '14px' }, 'data-vdoc-modal': '1' },
    h(
      'div',
      { class: 'apex-form-grid-2' },
      h('label', { class: 'field-group' }, h('span', { class: 'field-label' }, trText('Título *', 'Title *')), titleInput),
      h('label', { class: 'field-group' }, h('span', { class: 'field-label' }, trText('Categoría', 'Category')), catSelect),
      h(
        'label',
        { class: 'field-group' },
        h('span', { class: 'field-label' }, trText('Número / Identificador', 'Number / Identifier')),
        numberInput,
        h('span', { class: 'apex-inline-hint' }, trText('Copiable en 1 clic con limpieza automática a los 45s.', '1-click copy with 45s clipboard auto-clear.'))
      ),
      h(
        'label',
        { class: 'field-group' },
        h('span', { class: 'field-label' }, trText('Fecha de vencimiento (opcional)', 'Expiry date (optional)')),
        expiresInput,
        h('span', { class: 'apex-inline-hint' }, trText('Si vence en ≤ 30 días aparece automáticamente en el Radar.', 'Appears in 30-day Radar when expiring within 30 days.'))
      )
    ),
    h(
      'div',
      {
        style: {
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
          flexWrap: 'wrap',
          padding: '10px 12px',
          borderRadius: '12px',
          background: 'var(--bg-surface-2, rgba(255,255,255,0.04))',
        },
      },
      attStatusNode,
      pickAttBtn
    ),
    h(
      'details',
      { class: 'apex-advanced-accordion', open: advCount > 0 ? undefined : undefined },
      h(
        'summary',
        null,
        h('span', null, trText('Opciones avanzadas (emisión, vínculos y notas)', 'Advanced options (issue date, links & notes)')),
        advCount > 0 ? h('span', { class: 'apex-advanced-badge' }, `${advCount}`) : null
      ),
      h(
        'div',
        { class: 'apex-advanced-body', style: { display: 'flex', flexDirection: 'column', gap: '10px' } },
        h(
          'div',
          { class: 'apex-form-grid-2' },
          h('label', { class: 'field-group' }, h('span', { class: 'field-label' }, trText('Fecha de emisión', 'Issue date')), issuedInput),
          h('label', { class: 'field-group' }, h('span', { class: 'field-label' }, trText('Vincular a Bien en Despensa/Stock', 'Link to Pantry/Stock asset')), stockSelect)
        ),
        h('label', { class: 'field-group' }, h('span', { class: 'field-label' }, trText('Vincular a ítem de CV Studio', 'Link to CV Studio item')), cvSelect),
        h('label', { class: 'field-group' }, h('span', { class: 'field-label' }, trText('Notas', 'Notes')), notesInput)
      )
    )
  );

  openModal({
    title: isEdit ? trText('Editar Documento de Bóveda', 'Edit Vault Document') : trText('Nuevo Documento / Garantía', 'New Document / Warranty'),
    width: '660px',
    body,
    footer: [
      h('button', { type: 'button', class: 'btn btn-ghost', onClick: () => closeModal() }, trText('Cancelar', 'Cancel')),
      h('button', { type: 'button', class: 'btn btn-primary', 'data-vdoc-save': '1', onClick: () => void submit() }, trText('Guardar', 'Save')),
    ],
  });
}

export function buildVaultDocumentsSubView({ onRefresh = null } = {}) {
  const host = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '14px' }, 'data-vault-docs-view': '1' });

  const renderInner = () => {
    clear(host);
    const docs = getVaultDocuments();
    const stockItems = Array.isArray(store.commandState?.treasury?.stock_inventory?.items)
      ? store.commandState.treasury.stock_inventory.items
      : [];
    const stockById = new Map(stockItems.filter((it) => it && it.id).map((it) => [String(it.id), it]));
    const cvById = new Map(collectCvLinkOptions().map((o) => [o.id, o.label]));

    const expiringCount = docs.filter((d) => {
      const rem = daysUntilVaultDate(d.expires_at);
      return rem !== null && rem <= 30;
    }).length;

    const q = _vaultQuery.trim().toLowerCase();
    const filtered = docs
      .filter((d) => {
        if (_vaultCatFilter !== 'all' && d.category !== _vaultCatFilter) return false;
        if (q) {
          const hay = `${d.title || ''} ${d.category || ''} ${d.doc_number || ''} ${d.notes || ''} ${d.attachment_name || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const da = daysUntilVaultDate(a.expires_at) ?? 99999;
        const db = daysUntilVaultDate(b.expires_at) ?? 99999;
        if (da !== db) return da - db;
        return String(a.title || '').localeCompare(String(b.title || ''));
      });

    // Barra superior de controles
    const searchInput = h('input', {
      type: 'search',
      class: 'input',
      style: { minWidth: '220px', flex: '1' },
      placeholder: trText('Buscar por título, número, notas...', 'Search by title, number, notes...'),
      value: _vaultQuery,
      onInput: (ev) => {
        _vaultQuery = ev.target.value;
        renderInner();
      },
    });

    const headerBar = h(
      'div',
      {
        class: 'vnext-card',
        style: {
          padding: '14px 16px',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
        },
      },
      h(
        'div',
        { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' } },
        h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: '2px' } },
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
            lucideIcon('shield', 16),
            h('strong', { style: { fontSize: '15px' } }, trText('Bóveda Documental y Garantías', 'Document & Warranty Vault')),
            h('span', { class: 'tag tag-cyan', style: { fontSize: '11px' } }, `${docs.length}`),
            expiringCount > 0
              ? h('span', { class: 'tag tag-amber', style: { fontSize: '11px' } }, trText(`${expiringCount} próximo(s) a vencer`, `${expiringCount} expiring soon`))
              : null
          ),
          h(
            'span',
            { class: 'apex-inline-hint' },
            trText(
              'Respaldado automáticamente en .apexvault, backups diarios y carpeta espejo. Adjuntos verificados por magic bytes (PDF/PNG/JPG).',
              'Automatically included in .apexvault, daily backups & mirror folder. Attachments verified via magic bytes.'
            )
          )
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-primary btn-sm',
            'data-vdoc-new-btn': '1',
            onClick: () => openVaultDocModal({ onSaved: () => { renderInner(); onRefresh?.(); } }),
          },
          '+ ',
          trText('Nuevo documento', 'New document')
        )
      ),
      h(
        'div',
        { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } },
        searchInput,
        h(
          'div',
          { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } },
          ...[
            ['all', trText('Todos', 'All')],
            ...VAULT_DOC_CATEGORIES.map((c) => [c, c]),
          ].map(([cid, clabel]) =>
            h(
              'button',
              {
                type: 'button',
                class: `vnext-pill-btn${_vaultCatFilter === cid ? ' is-accent' : ''}`,
                style: { fontSize: '11.5px', padding: '5px 10px' },
                onClick: () => {
                  _vaultCatFilter = cid;
                  renderInner();
                },
              },
              clabel
            )
          )
        )
      )
    );

    host.appendChild(headerBar);

    if (!filtered.length) {
      host.appendChild(
        h(
          'div',
          {
            class: 'vnext-card',
            style: { padding: '26px', textAlign: 'center', display: 'flex', flexDirection: 'column', gap: '8px', alignItems: 'center' },
          },
          h('strong', null, trText('Sin documentos en esta vista', 'No documents in this view')),
          h(
            'span',
            { class: 'sub-hint' },
            trText(
              'Guardá acá tus garantías, facturas, DNI/pasaporte, contratos, pólizas y certificados con alertas automáticas en el Radar de 30 días.',
              'Store warranties, receipts, IDs, contracts, insurance policies and certificates with automatic 30-day Radar alerts.'
            )
          )
        )
      );
      return;
    }

    const cardsGrid = h(
      'div',
      {
        style: {
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))',
          gap: '12px',
          alignItems: 'stretch',
        },
        'data-vdoc-grid': '1',
      },
      ...filtered.map((doc) => {
        const expDays = daysUntilVaultDate(doc.expires_at);
        let expBadge = null;
        if (expDays !== null) {
          if (expDays < 0) {
            expBadge = h('span', { class: 'stock-exp-badge is-crit' }, trText(`Vencido hace ${Math.abs(expDays)}d`, `Expired ${Math.abs(expDays)}d ago`));
          } else if (expDays <= 30) {
            expBadge = h('span', { class: 'stock-exp-badge is-warn' }, expDays === 0 ? trText('Vence hoy', 'Expires today') : trText(`Vence en ${expDays}d`, `Expires in ${expDays}d`));
          } else {
            expBadge = h('span', { class: 'stock-cat-chip vnext-num' }, `${trText('Vence', 'Exp')} ${doc.expires_at}`);
          }
        }
        const linkedAsset = doc.linked_stock_id ? stockById.get(String(doc.linked_stock_id)) : null;
        const linkedCvLabel = doc.linked_cv_item_id ? cvById.get(String(doc.linked_cv_item_id)) : null;

        return h(
          'article',
          {
            class: 'vnext-card',
            'data-vdoc-id': doc.id,
            style: {
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
              padding: '14px 16px',
              height: '100%',
            },
          },
          h(
            'div',
            { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' } },
            h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', gap: '4px', minWidth: '0' } },
              h('strong', { style: { fontSize: '14px', wordBreak: 'break-word' } }, doc.title),
              h(
                'div',
                { style: { display: 'flex', flexWrap: 'wrap', gap: '5px' } },
                h('span', { class: 'stock-cat-chip' }, doc.category),
                expBadge
              )
            )
          ),
          doc.doc_number
            ? h(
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
                h('span', { class: 'mono', style: { fontSize: '12px', overflow: 'hidden', textOverflow: 'ellipsis' } }, store.privacyMode ? '••••••••' : doc.doc_number),
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'btn btn-ghost btn-xs',
                    title: trText('Copiar identificador (limpia en 45s)', 'Copy ID (auto-clears in 45s)'),
                    'data-vdoc-copy': doc.id,
                    onClick: async () => {
                      await callCopyToClipboard(doc.doc_number, true);
                      showToast(trText('✓ Identificador copiado (se limpia en 45s).', '✓ ID copied (auto-clears in 45s).'), 'success', 2400);
                    },
                  },
                  trText('Copiar', 'Copy')
                )
              )
            : null,
          linkedAsset || linkedCvLabel
            ? h(
                'div',
                { style: { display: 'flex', flexWrap: 'wrap', gap: '6px' } },
                linkedAsset ? h('span', { class: 'tag tag-cyan', style: { fontSize: '10.5px' } }, `${trText('Bien:', 'Asset:')} ${linkedAsset.name}`) : null,
                linkedCvLabel ? h('span', { class: 'tag tag-emerald', style: { fontSize: '10.5px' } }, `CV · ${linkedCvLabel}`) : null
              )
            : null,
          doc.notes
            ? h('p', { class: 'sub-hint', style: { margin: '0', fontSize: '12px', lineHeight: '1.45', display: '-webkit-box', WebkitLineClamp: '2', WebkitBoxOrient: 'vertical', overflow: 'hidden' } }, doc.notes)
            : null,
          h(
            'div',
            {
              style: {
                marginTop: 'auto',
                paddingTop: '8px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '6px',
                flexWrap: 'wrap',
              },
            },
            doc.attachment_rel
              ? h(
                  'button',
                  {
                    type: 'button',
                    class: 'btn btn-soft btn-xs',
                    'data-vdoc-open-att': doc.id,
                    onClick: async () => {
                      try {
                        await callOpenVaultDocFile(doc.attachment_rel);
                      } catch (err) {
                        showToast(err?.message || trText('No se pudo abrir el archivo.', 'Could not open file.'), 'error');
                      }
                    },
                  },
                  lucideIcon('file-text', 12),
                  trText('Abrir archivo', 'Open file')
                )
              : h('span', { class: 'apex-inline-hint' }, doc.issued_at ? `${trText('Emitido', 'Issued')} ${doc.issued_at}` : ''),
            h(
              'div',
              { style: { display: 'flex', gap: '4px' } },
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-ghost btn-xs',
                  onClick: () => openVaultDocModal({ doc, onSaved: () => { renderInner(); onRefresh?.(); } }),
                },
                trText('Editar', 'Edit')
              ),
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-ghost btn-xs',
                  onClick: async () => {
                    await dispatchAction('vault.doc.delete', { id: doc.id }, { recordUndo: true });
                    showToast(trText('Documento eliminado.', 'Document deleted.'), 'info', 2000);
                    renderInner();
                    onRefresh?.();
                  },
                },
                trText('Eliminar', 'Delete')
              )
            )
          )
        );
      })
    );

    host.appendChild(cardsGrid);
  };

  renderInner();
  return host;
}

export function openVaultDocsStandaloneModal({ onChanged = null } = {}) {
  const view = buildVaultDocumentsSubView({ onRefresh: onChanged });
  openModal({
    title: trText('Bóveda Documental y Garantías', 'Document & Warranty Vault'),
    width: '920px',
    body: view,
    footer: [
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-ghost',
          onClick: () => {
            closeModal();
            window.__apexStockJump = { kind: 'documents', query: '' };
            window.__aegisNavigateToApp?.('finance', 'stock');
          },
        },
        trText('Ir a Despensa → Documentos', 'Go to Stock → Documents')
      ),
      h('button', { type: 'button', class: 'btn btn-primary', onClick: () => closeModal() }, trText('Cerrar', 'Close')),
    ],
  });
}
