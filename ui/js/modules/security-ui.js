/**
 * APEX vNext — Seguridad E2EE, PIN + Recovery Key, Auto-Bloqueo,
 * Bóveda portable .apexvault, Carpeta Espejo Externa y Bitácora Local.
 * - Cero innerHTML, cero bordes duros 1px, cero clip-path, cero blur sobre scroll.
 * - 100% offline en runtime.
 */

import { clear, h } from '../dom.js';
import { callCopyToClipboard } from '../bridge-client.js';
import { dispatchAction, getAppLanguage, store } from '../state.js';
import { closeModal, openModal } from '../components/modal.js';
import { showToast } from '../components/toast.js';
import { lucideIcon } from '../components/capsule-list.js';
import { daysUntilVaultDate, getVaultDocuments, openVaultDocsStandaloneModal } from './finances/vault-docs.js';

const t = (es, en) => (getAppLanguage() === 'en' ? en : es);

function formatAuditTime(iso) {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso).slice(0, 19);
    return d.toLocaleString(getAppLanguage() === 'en' ? 'en-US' : 'es-AR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch (_) {
    return String(iso).slice(0, 16);
  }
}

export function showRecoveryKeyOnceModal(recoveryKey) {
  const copyLabel = h('span', null, t('Copiar clave (limpia en 45s)', 'Copy key (clears in 45s)'));
  const copyBtn = h(
    'button',
    {
      type: 'button',
      class: 'vnext-pill-btn is-accent',
      'data-sec-copy-recovery': '1',
      onClick: async () => {
        try {
          await callCopyToClipboard(recoveryKey, true);
          copyLabel.textContent = t('✓ Copiada', '✓ Copied');
          showToast(t('✓ Clave de recuperación copiada (se limpiará en 45s).', '✓ Recovery key copied (clears in 45s).'), 'success', 2600);
          window.setTimeout(() => {
            copyLabel.textContent = t('Copiar clave (limpia en 45s)', 'Copy key (clears in 45s)');
          }, 2000);
        } catch (_) {
          showToast(t('No se pudo copiar la clave.', 'Could not copy key.'), 'error');
        }
      },
    },
    lucideIcon('check', 14),
    copyLabel
  );

  const exportTxtBtn = h(
    'button',
    {
      type: 'button',
      class: 'vnext-pill-btn',
      'data-sec-export-recovery': '1',
      onClick: async () => {
        try {
          const res = await dispatchAction('security.recovery.export_txt', { recovery_key: recoveryKey }, { recordUndo: false, timeoutMs: 0 });
          if (!res?.canceled) {
            showToast(t('Clave guardada en archivo .txt.', 'Recovery key saved to .txt file.'), 'success', 2500);
          }
        } catch (err) {
          showToast(err?.message || t('Error exportando archivo .txt.', 'Error exporting .txt file.'), 'error');
        }
      },
    },
    t('Exportar .txt', 'Export .txt')
  );

  openModal({
    title: t('Guardá esta Clave de Recuperación una sola vez', 'Save this Recovery Key once'),
    width: '540px',
    body: h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '14px' } },
      h(
        'p',
        { class: 'sub-hint', style: { margin: '0', lineHeight: '1.5' } },
        t(
          'Esta clave única envuelve tu Master Key AES-256-GCM por separado del PIN. Si olvidás tu PIN, solo con esta clave podrás recuperar tu bóveda local sin perder ningún dato.',
          'This unique key wraps your AES-256-GCM Master Key separately from your PIN. If you forget your PIN, only this key can recover your local vault.'
        )
      ),
      h('div', { class: 'sec-recovery-box', 'data-sec-recovery-key-value': recoveryKey }, recoveryKey),
      h(
        'div',
        { style: { display: 'flex', gap: '10px', flexWrap: 'wrap', justifyContent: 'center' } },
        copyBtn,
        exportTxtBtn
      )
    ),
    footer: [
      h(
        'button',
        { type: 'button', class: 'vnext-pill-btn is-accent', onClick: () => closeModal() },
        t('Ya la guardé en un lugar seguro', 'I saved it safely')
      ),
    ],
  });
}

export function openEnablePinModal({ onEnabled } = {}) {
  const pinInput = h('input', {
    type: 'password',
    class: 'fc-search-input',
    style: { maxWidth: '100%', width: '100%' },
    placeholder: t('PIN o clave maestra (mín. 4 caracteres)', 'PIN or master passphrase (min 4 chars)'),
    'data-sec-pin-input': '1',
  });
  const confirmInput = h('input', {
    type: 'password',
    class: 'fc-search-input',
    style: { maxWidth: '100%', width: '100%' },
    placeholder: t('Repetí tu PIN o clave maestra', 'Confirm PIN or master passphrase'),
    'data-sec-pin-confirm': '1',
  });
  let selectedAutoLock = store.securityStatus?.auto_lock || '15m';
  if (selectedAutoLock === 'never') selectedAutoLock = '15m';
  const lockModes = [
    { id: 'never', label: t('Nunca', 'Never') },
    { id: '5m', label: '5 min' },
    { id: '15m', label: '15 min' },
    { id: 'minimize', label: t('Al minimizar', 'On minimize') },
  ];
  const modeBtns = {};
  const modeRow = h(
    'div',
    { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } },
    ...lockModes.map((m) => {
      const b = h(
        'button',
        {
          type: 'button',
          class: `vnext-pill-btn ${selectedAutoLock === m.id ? 'is-accent' : ''}`,
          onClick: () => {
            selectedAutoLock = m.id;
            Object.entries(modeBtns).forEach(([id, btn]) => btn.classList.toggle('is-accent', id === selectedAutoLock));
          },
        },
        m.label
      );
      modeBtns[m.id] = b;
      return b;
    })
  );
  const errBox = h('div', { class: 'apex-pin-lock-error' }, '');

  const submit = async () => {
    const p1 = String(pinInput.value || '').trim();
    const p2 = String(confirmInput.value || '').trim();
    if (p1.length < 4) {
      errBox.textContent = t('El PIN debe tener al menos 4 caracteres.', 'PIN must be at least 4 characters.');
      return;
    }
    if (p1 !== p2) {
      errBox.textContent = t('Los PIN ingresados no coinciden.', 'Entered PINs do not match.');
      return;
    }
    try {
      const res = await dispatchAction('security.pin.enable', { pin: p1, auto_lock: selectedAutoLock }, { recordUndo: false });
      closeModal();
      showToast(t('Protección E2EE con PIN activada.', 'PIN E2EE protection enabled.'), 'success', 2400);
      if (res?.recovery_key) {
        showRecoveryKeyOnceModal(res.recovery_key);
      }
      if (typeof onEnabled === 'function') onEnabled(res);
    } catch (err) {
      errBox.textContent = err?.message || t('No se pudo activar el PIN.', 'Could not enable PIN.');
    }
  };

  openModal({
    title: t('Activar PIN y bóveda cifrada E2EE', 'Enable PIN & E2EE vault'),
    width: '480px',
    body: h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
      h(
        'p',
        { class: 'sub-hint', style: { margin: '0' } },
        t(
          'Cifra contactos y tesorería con AES-256-GCM (PBKDF2 310.000 iteraciones) y genera una Clave de Recuperación única.',
          'Encrypts contacts and treasury with AES-256-GCM (PBKDF2 310,000 iterations) and creates a one-time Recovery Key.'
        )
      ),
      pinInput,
      confirmInput,
      h('div', { class: 'sub-hint', style: { fontWeight: '600' } }, t('Auto-bloqueo por inactividad:', 'Auto-lock timer:')),
      modeRow,
      errBox
    ),
    footer: [
      h('button', { type: 'button', class: 'vnext-pill-btn', onClick: () => closeModal() }, t('Cancelar', 'Cancel')),
      h('button', { type: 'button', class: 'vnext-pill-btn is-accent', 'data-sec-pin-submit': '1', onClick: () => void submit() }, t('Activar protección', 'Enable protection')),
    ],
  });
}

export function openExportApexVaultModal({ onExported } = {}) {
  const passInput = h('input', {
    type: 'password',
    class: 'fc-search-input',
    style: { maxWidth: '100%', width: '100%' },
    placeholder: t('Contraseña de cifrado .apexvault (mín. 4 caracteres)', '.apexvault passphrase (min 4 chars)'),
  });
  const passConfirm = h('input', {
    type: 'password',
    class: 'fc-search-input',
    style: { maxWidth: '100%', width: '100%' },
    placeholder: t('Confirmá la contraseña', 'Confirm passphrase'),
  });
  const errBox = h('div', { class: 'apex-pin-lock-error' }, '');

  const doExport = async () => {
    const p1 = String(passInput.value || '').trim();
    const p2 = String(passConfirm.value || '').trim();
    if (p1.length < 4) {
      errBox.textContent = t('Elegí una contraseña de al menos 4 caracteres.', 'Choose a passphrase of at least 4 characters.');
      return;
    }
    if (p1 !== p2) {
      errBox.textContent = t('Las contraseñas no coinciden.', 'Passphrases do not match.');
      return;
    }
    try {
      const res = await dispatchAction('vault.export', { passphrase: p1 }, { recordUndo: false, timeoutMs: 0 });
      if (res?.canceled) return;
      closeModal();
      showToast(
        t(`✓ Bóveda .apexvault exportada (${res?.files_count || 0} archivos).`, `✓ .apexvault exported (${res?.files_count || 0} files).`),
        'success',
        3000
      );
      if (typeof onExported === 'function') onExported(res);
    } catch (err) {
      errBox.textContent = err?.message || t('Error exportando bóveda.', 'Vault export failed.');
    }
  };

  openModal({
    title: t('Exportar bóveda cifrada (.apexvault)', 'Export encrypted vault (.apexvault)'),
    width: '480px',
    body: h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
      h(
        'p',
        { class: 'sub-hint', style: { margin: '0' } },
        t(
          'Incluye Finanzas, Despensa/Stock, Contactos, Desarrollo, Entretenimiento, Wiki, Ajustes y Strata cifrados con AES-256-GCM.',
          'Includes Finance, Pantry/Stock, Contacts, Growth, Entertainment, Wiki, Settings, and Strata encrypted with AES-256-GCM.'
        )
      ),
      passInput,
      passConfirm,
      errBox
    ),
    footer: [
      h('button', { type: 'button', class: 'vnext-pill-btn', onClick: () => closeModal() }, t('Cancelar', 'Cancel')),
      h('button', { type: 'button', class: 'vnext-pill-btn is-accent', onClick: () => void doExport() }, t('Elegir destino y exportar', 'Choose location & export')),
    ],
  });
}

export function openRestoreApexVaultModal({ onRestored } = {}) {
  const passInput = h('input', {
    type: 'password',
    class: 'fc-search-input',
    style: { maxWidth: '100%', width: '100%' },
    placeholder: t('Contraseña de la bóveda .apexvault', '.apexvault passphrase'),
    'data-vault-restore-pass': '1',
  });
  const errBox = h('div', { class: 'apex-pin-lock-error' }, '');

  const doRestore = async () => {
    const p1 = String(passInput.value || '').trim();
    if (p1.length < 4) {
      errBox.textContent = t('Ingresá la contraseña de la bóveda.', 'Enter the vault passphrase.');
      return;
    }
    try {
      const res = await dispatchAction('vault.restore', { passphrase: p1 }, { recordUndo: false, timeoutMs: 0 });
      if (res?.canceled) return;
      closeModal();
      showToast(
        t('✓ Bóveda restaurada con verificación SHA-256 (se guardó un pre_restore).', '✓ Vault restored with SHA-256 verification (pre_restore created).'),
        'success',
        3200
      );
      if (typeof onRestored === 'function') onRestored(res);
    } catch (err) {
      errBox.textContent = err?.message || t('Contraseña incorrecta o archivo .apexvault alterado.', 'Wrong passphrase or tampered .apexvault file.');
    }
  };

  openModal({
    title: t('Restaurar desde bóveda (.apexvault)', 'Restore from vault (.apexvault)'),
    width: '480px',
    body: h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
      h(
        'p',
        { class: 'sub-hint', style: { margin: '0' } },
        t(
          'Antes de aplicar los datos se verificará la autenticidad AES-256-GCM y se guardará un respaldo preventivo local.',
          'AES-256-GCM integrity is verified and a safety local backup is created before applying.'
        )
      ),
      passInput,
      errBox
    ),
    footer: [
      h('button', { type: 'button', class: 'vnext-pill-btn', onClick: () => closeModal() }, t('Cancelar', 'Cancel')),
      h('button', { type: 'button', class: 'vnext-pill-btn is-accent', onClick: () => void doRestore() }, t('Elegir .apexvault y restaurar', 'Pick .apexvault & restore')),
    ],
  });
}

export function buildSecurityPinAndAuditPanel({ onChanged } = {}) {
  const host = h('section', { class: 'settings-section-card', 'data-security-e2ee-panel': '1' });
  let auditRows = [];

  const renderInner = () => {
    clear(host);
    const st = store.securityStatus || { pin_enabled: false, unlocked: true, auto_lock: 'never', audit_count: 0 };
    const pinActive = Boolean(st.pin_enabled);

    const lockModes = [
      { id: 'never', label: t('Nunca', 'Never') },
      { id: '5m', label: '5 min' },
      { id: '15m', label: '15 min' },
      { id: 'minimize', label: t('Al minimizar', 'On minimize') },
    ];

    const auditListEl = h(
      'div',
      { class: 'sec-audit-list', 'data-sec-audit-list': '1' },
      ...(auditRows.length > 0
        ? auditRows.slice(0, 20).map((row) =>
            h(
              'div',
              { class: 'sec-audit-row' },
              h(
                'div',
                { style: { display: 'flex', flexDirection: 'column', gap: '2px', minWidth: '0' } },
                h('strong', { style: { fontSize: '12px' } }, String(row.event || 'evento')),
                h('span', { class: 'sub-hint', style: { fontSize: '11px' } }, String(row.detail || ''))
              ),
              h(
                'div',
                { style: { display: 'inline-flex', alignItems: 'center', gap: '8px', flexShrink: '0' } },
                h(
                  'span',
                  { class: `sec-audit-badge ${row.status === 'blocked' ? 'is-blocked' : row.status === 'warn' ? 'is-warn' : ''}` },
                  String(row.status || 'ok')
                ),
                h('span', { class: 'mono sub-hint', style: { fontSize: '10.5px' } }, formatAuditTime(row.ts))
              )
            )
          )
        : [
            h(
              'div',
              { class: 'sub-hint', style: { padding: '8px 10px' } },
              t('Aún no hay eventos registrados en security_audit.json.', 'No events recorded in security_audit.json yet.')
            ),
          ])
    );

    host.append(
      h(
        'div',
        { class: 'sec-row' },
        h(
          'div',
          null,
          h('h3', { class: 'settings-panel-title', style: { margin: '0' } }, t('Seguridad E2EE, PIN y Bitácora', 'E2EE Security, PIN & Audit Log')),
          h(
            'div',
            { class: 'sub-hint' },
            t('Cifrado offline AES-256-GCM · PBKDF2-HMAC-SHA256 (310.000 iter.) · Anti-fuerza bruta progresivo.', 'Offline AES-256-GCM · PBKDF2-HMAC-SHA256 (310,000 iter.) · Progressive brute-force protection.')
          )
        ),
        h(
          'span',
          { class: `sec-audit-badge ${pinActive ? '' : 'is-warn'}`, 'data-sec-pin-badge': pinActive ? 'active' : 'off' },
          pinActive ? t('Bóveda protegida', 'Vault protected') : t('Sin PIN activo', 'No PIN set')
        )
      ),
      h(
        'div',
        { class: 'sec-card-grid' },
        h(
          'div',
          { class: 'sec-panel-box' },
          h('strong', null, t('Bloqueo por PIN y Clave de Recuperación', 'PIN Lock & Recovery Key')),
          h(
            'div',
            { class: 'sub-hint' },
            pinActive
              ? t('Tu bóveda local (vault_protected.bin) está sellada con AES-256-GCM.', 'Your local vault (vault_protected.bin) is sealed with AES-256-GCM.')
              : t('Activá un PIN o clave maestra para cifrar contactos y finanzas en disco.', 'Enable a PIN or passphrase to encrypt contacts and finance on disk.')
          ),
          h(
            'div',
            { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
            !pinActive
              ? h(
                  'button',
                  {
                    type: 'button',
                    class: 'vnext-pill-btn is-accent',
                    'data-sec-enable-pin-btn': '1',
                    onClick: () =>
                      openEnablePinModal({
                        onEnabled: () => {
                          void refreshStatus();
                          if (typeof onChanged === 'function') onChanged();
                        },
                      }),
                  },
                  t('Activar PIN + Clave de Recuperación', 'Enable PIN + Recovery Key')
                )
              : h(
                  'button',
                  {
                    type: 'button',
                    class: 'vnext-pill-btn is-accent',
                    'data-sec-lock-now-btn': '1',
                    onClick: async () => {
                      await dispatchAction('security.pin.lock', {}, { recordUndo: false });
                      showPinLockOverlay();
                    },
                  },
                  t('Bloquear ahora', 'Lock now')
                ),
            pinActive
              ? h(
                  'button',
                  {
                    type: 'button',
                    class: 'vnext-pill-btn',
                    'data-sec-disable-pin-btn': '1',
                    onClick: () => {
                      const secInp = h('input', {
                        type: 'password',
                        class: 'fc-search-input',
                        style: { maxWidth: '100%', width: '100%' },
                        placeholder: t('Ingresá tu PIN o Clave de Recuperación', 'Enter your PIN or Recovery Key'),
                      });
                      const errEl = h('div', { class: 'apex-pin-lock-error' }, '');
                      openModal({
                        title: t('Desactivar protección por PIN', 'Disable PIN protection'),
                        width: '440px',
                        body: h('div', { style: { display: 'flex', flexDirection: 'column', gap: '10px' } }, secInp, errEl),
                        footer: [
                          h('button', { type: 'button', class: 'vnext-pill-btn', onClick: () => closeModal() }, t('Cancelar', 'Cancel')),
                          h(
                            'button',
                            {
                              type: 'button',
                              class: 'vnext-pill-btn is-accent',
                              onClick: async () => {
                                try {
                                  await dispatchAction('security.pin.disable', { secret: secInp.value }, { recordUndo: false });
                                  closeModal();
                                  showToast(t('Protección por PIN desactivada.', 'PIN protection disabled.'), 'info');
                                  void refreshStatus();
                                  if (typeof onChanged === 'function') onChanged();
                                } catch (err) {
                                  errEl.textContent = err?.message || t('Clave incorrecta.', 'Invalid key.');
                                }
                              },
                            },
                            t('Confirmar desactivación', 'Confirm disable')
                          ),
                        ],
                      });
                    },
                  },
                  t('Desactivar PIN', 'Disable PIN')
                )
              : null
          )
        ),
        h(
          'div',
          { class: 'sec-panel-box' },
          h('strong', null, t('Auto-bloqueo configurable', 'Configurable Auto-Lock')),
          h('div', { class: 'sub-hint' }, t('Bloquea la ventana sin perder tu trabajo abierto:', 'Locks the window without losing open UI state:')),
          h(
            'div',
            { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } },
            ...lockModes.map((m) =>
              h(
                'button',
                {
                  type: 'button',
                  class: `vnext-pill-btn ${st.auto_lock === m.id ? 'is-accent' : ''}`,
                  'data-sec-autolock': m.id,
                  onClick: async () => {
                    try {
                      await dispatchAction('security.autolock.set', { mode: m.id }, { recordUndo: false });
                      showToast(t(`Auto-bloqueo: ${m.label}.`, `Auto-lock: ${m.label}.`), 'success', 1800);
                      void refreshStatus();
                    } catch (err) {
                      showToast(err?.message || t('Error configurando auto-bloqueo.', 'Auto-lock update failed.'), 'error');
                    }
                  },
                },
                m.label
              )
            )
          )
        )
      ),
      h(
        'div',
        { class: 'sec-panel-box' },
        h(
          'div',
          { class: 'sec-row' },
          h('strong', null, t('Bitácora local de seguridad (últimos 100 eventos)', 'Local security audit log (latest 100 events)')),
          h(
            'button',
            { type: 'button', class: 'vnext-pill-btn', onClick: () => void refreshStatus() },
            t('Actualizar', 'Refresh')
          )
        ),
        auditListEl
      )
    );
  };

  let refreshing = false;
  const refreshStatus = async () => {
    if (refreshing) return;
    refreshing = true;
    try {
      const res = await dispatchAction('security.status', {}, { recordUndo: false, silent: true });
      if (res?.security_status) store.securityStatus = res.security_status;
      if (Array.isArray(res?.audit_log)) auditRows = res.audit_log;
    } catch (_) {
      // ignore offline/transient read error
    } finally {
      refreshing = false;
    }
    if (host.isConnected) {
      renderInner();
    }
  };

  const onSecUpdated = () => {
    if (!host.isConnected) {
      window.removeEventListener('apex:security-updated', onSecUpdated);
      return;
    }
    void refreshStatus();
  };
  window.addEventListener('apex:security-updated', onSecUpdated);

  renderInner();
  queueMicrotask(() => {
    if (host.isConnected) void refreshStatus();
  });
  return host;
}

export function buildApexVaultAndMirrorPanel({ onChanged } = {}) {
  const host = h('section', { class: 'settings-section-card', 'data-vault-mirror-panel': '1' });

  const renderInner = () => {
    clear(host);
    const st = store.securityStatus || {};
    const mirrorPath = String(st.mirror_folder || '');
    const suggested = String(st.suggested_mirror_folder || 'Documentos\\Apex_Respaldos');
    const lastSync = st.mirror_last_sync_at ? formatAuditTime(st.mirror_last_sync_at) : t('Sin sincronizar aún', 'Not synced yet');

    host.append(
      h(
        'div',
        { class: 'sec-row' },
        h(
          'div',
          null,
          h('h3', { class: 'settings-panel-title', style: { margin: '0' } }, t('Bóveda portable .apexvault y Carpeta Espejo Externa', 'Portable .apexvault & External Mirror Folder')),
          h(
            'div',
            { class: 'sub-hint' },
            t(
              'Protección anti-desinstalación: desinstalar Apex nunca borra %APPDATA%\\Apex ni tu carpeta espejo externa.',
              'Anti-uninstall protection: uninstalling Apex never deletes %APPDATA%\\Apex or your external mirror folder.'
            )
          )
        )
      ),
      h(
        'div',
        { class: 'sec-card-grid' },
        h(
          'div',
          { class: 'sec-panel-box' },
          h('strong', null, t('Bóveda cifrada portable (.apexvault)', 'Portable encrypted vault (.apexvault)')),
          h(
            'div',
            { class: 'sub-hint' },
            t('Un solo archivo cifrado AES-256-GCM con TODO Apex y validación anti-Zip-Slip.', 'One AES-256-GCM encrypted file with ALL of Apex and anti-Zip-Slip validation.')
          ),
          h(
            'div',
            { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
            h(
              'button',
              {
                type: 'button',
                class: 'vnext-pill-btn is-accent',
                'data-vault-export-btn': '1',
                onClick: () => openExportApexVaultModal({ onExported: () => { renderInner(); if (typeof onChanged === 'function') onChanged(); } }),
              },
              t('Exportar bóveda (.apexvault)', 'Export vault (.apexvault)')
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'vnext-pill-btn',
                'data-vault-restore-btn': '1',
                onClick: () => openRestoreApexVaultModal({ onRestored: () => { renderInner(); if (typeof onChanged === 'function') onChanged(); } }),
              },
              t('Restaurar desde .apexvault', 'Restore from .apexvault')
            )
          )
        ),
        (() => {
          const vdocs = getVaultDocuments();
          const expCount = vdocs.filter((d) => {
            const rem = daysUntilVaultDate(d.expires_at);
            return rem !== null && rem <= 30;
          }).length;
          return h(
            'div',
            { class: 'sec-panel-box', 'data-sec-vault-docs-shortcut': '1' },
            h('strong', null, t('Bóveda Documental y Garantías', 'Document & Warranty Vault')),
            h(
              'div',
              { class: 'sub-hint' },
              t(
                `${vdocs.length} documento(s) guardado(s)${expCount > 0 ? ` · ${expCount} próximo(s) a vencer` : ''}. Incluidos en .apexvault, backups diarios y carpeta espejo.`,
                `${vdocs.length} document(s) stored${expCount > 0 ? ` · ${expCount} expiring soon` : ''}. Included in .apexvault, daily backups & mirror.`
              )
            ),
            h(
              'div',
              { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
              h(
                'button',
                {
                  type: 'button',
                  class: 'vnext-pill-btn is-accent',
                  'data-sec-open-vault-docs': '1',
                  onClick: () => openVaultDocsStandaloneModal({ onChanged: () => { renderInner(); if (typeof onChanged === 'function') onChanged(); } }),
                },
                lucideIcon('shield', 13),
                t('Abrir Bóveda Documental', 'Open Document Vault')
              )
            )
          );
        })(),
        h(
          'div',
          { class: 'sec-panel-box' },
          h('strong', null, t('Carpeta Espejo Externa (rotación 7 días)', 'External Mirror Folder (7-day rotation)')),
          h(
            'div',
            { class: 'sub-hint mono', style: { wordBreak: 'break-all' }, 'data-mirror-path-display': mirrorPath || 'none' },
            mirrorPath ? `${mirrorPath} · ${lastSync}` : t(`Sugerida: ${suggested}`, `Suggested: ${suggested}`)
          ),
          h(
            'div',
            { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
            h(
              'button',
              {
                type: 'button',
                class: 'vnext-pill-btn is-accent',
                'data-mirror-pick-btn': '1',
                onClick: async () => {
                  try {
                    const pick = await dispatchAction('vault.mirror.pick', { current_folder: mirrorPath || suggested }, { recordUndo: false, timeoutMs: 0 });
                    if (pick?.canceled || !pick?.folder_path) return;
                    await dispatchAction('vault.mirror.set', { folder_path: pick.folder_path }, { recordUndo: false });
                    await dispatchAction('vault.mirror.sync', {}, { recordUndo: false });
                    showToast(t('✓ Carpeta espejo configurada y sincronizada.', '✓ Mirror folder configured & synced.'), 'success', 2600);
                    renderInner();
                  } catch (err) {
                    showToast(err?.message || t('No se pudo configurar la carpeta espejo.', 'Mirror configuration failed.'), 'error');
                  }
                },
              },
              t('Elegir carpeta espejo', 'Choose mirror folder')
            ),
            !mirrorPath
              ? h(
                  'button',
                  {
                    type: 'button',
                    class: 'vnext-pill-btn',
                    'data-mirror-use-suggested': '1',
                    onClick: async () => {
                      try {
                        await dispatchAction('vault.mirror.set', { folder_path: suggested }, { recordUndo: false });
                        await dispatchAction('vault.mirror.sync', {}, { recordUndo: false });
                        showToast(t('✓ Carpeta espejo creada en Documentos\\Apex_Respaldos.', '✓ Mirror folder created in Documents\\Apex_Respaldos.'), 'success', 2600);
                        renderInner();
                      } catch (err) {
                        showToast(err?.message || t('Error configurando espejo.', 'Mirror setup failed.'), 'error');
                      }
                    },
                  },
                  t('Usar Documentos\\Apex_Respaldos', 'Use Documents\\Apex_Respaldos')
                )
              : h(
                  'button',
                  {
                    type: 'button',
                    class: 'vnext-pill-btn',
                    'data-mirror-sync-now': '1',
                    onClick: async () => {
                      try {
                        const res = await dispatchAction('vault.mirror.sync', {}, { recordUndo: false });
                        showToast(t(`✓ Espejo actualizado (${res?.file_name || '.apexvault'}).`, `✓ Mirror updated (${res?.file_name || '.apexvault'}).`), 'success', 2400);
                        renderInner();
                      } catch (err) {
                        showToast(err?.message || t('No se pudo sincronizar el espejo.', 'Mirror sync failed.'), 'error');
                      }
                    },
                  },
                  t('Sincronizar espejo ahora', 'Sync mirror now')
                )
          )
        )
      )
    );
  };

  renderInner();
  return host;
}

// =============================================================================
// Pantalla de Bloqueo PIN + Auto-Bloqueo (inactividad / minimizar)
// =============================================================================

let _autoLockTimer = null;
let _autoLockBound = false;

export function showPinLockOverlay() {
  if (!store.securityStatus?.pin_enabled) return;
  if (document.getElementById('apex-pin-lock-overlay')) return;

  let recoveryMode = false;
  const overlay = h('div', { id: 'apex-pin-lock-overlay', role: 'dialog', 'aria-modal': 'true' });
  const card = h('div', { class: 'apex-pin-lock-card' });
  overlay.appendChild(card);

  const renderCard = () => {
    clear(card);
    const errEl = h('div', { class: 'apex-pin-lock-error', 'data-pin-lock-error': '1' }, '');

    if (!recoveryMode) {
      const pinInp = h('input', {
        type: 'password',
        class: 'apex-pin-lock-input',
        placeholder: t('Ingresá tu PIN o clave maestra', 'Enter your PIN or master passphrase'),
        'data-pin-unlock-input': '1',
      });
      const submitUnlock = async () => {
        errEl.textContent = '';
        try {
          const res = await dispatchAction('security.pin.verify', { pin: pinInp.value }, { recordUndo: false });
          if (res?.ok) {
            overlay.remove();
            resetAutoLockTimer();
            window.dispatchEvent(new CustomEvent('apex:security-updated'));
            showToast(t('Bóveda desbloqueada.', 'Vault unlocked.'), 'success', 1600);
          } else {
            errEl.textContent = res?.error || t('PIN incorrecto.', 'Incorrect PIN.');
            pinInp.value = '';
            pinInp.focus();
          }
        } catch (err) {
          errEl.textContent = err?.message || t('No se pudo verificar el PIN.', 'Could not verify PIN.');
        }
      };
      pinInp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') void submitUnlock();
      });

      card.append(
        h('div', { style: { fontSize: '28px' } }, '🔒'),
        h('h2', { style: { margin: '0', fontSize: '20px' } }, t('Apex bloqueado', 'Apex locked')),
        h('p', { class: 'sub-hint', style: { margin: '0' } }, t('Tu sesión sigue intacta debajo. Ingresá tu PIN para continuar.', 'Your open session is preserved underneath. Enter your PIN to continue.')),
        pinInp,
        errEl,
        h(
          'button',
          { type: 'button', class: 'vnext-pill-btn is-accent', style: { justifyContent: 'center', height: '42px' }, 'data-pin-unlock-btn': '1', onClick: () => void submitUnlock() },
          t('Desbloquear', 'Unlock')
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'vnext-pill-btn',
            style: { justifyContent: 'center' },
            'data-pin-use-recovery': '1',
            onClick: () => {
              recoveryMode = true;
              renderCard();
            },
          },
          t('Usar Clave de Recuperación', 'Use Recovery Key')
        )
      );
      window.setTimeout(() => pinInp.focus(), 40);
    } else {
      const recInp = h('input', {
        type: 'text',
        class: 'apex-pin-lock-input',
        style: { letterSpacing: '0.06em', fontSize: '13.5px' },
        placeholder: 'APEX-XXXX-XXXX-XXXX-XXXX-XXXX',
        'data-pin-recovery-input': '1',
      });
      const newPinInp = h('input', {
        type: 'password',
        class: 'apex-pin-lock-input',
        placeholder: t('Nuevo PIN (mín. 4 caracteres)', 'New PIN (min 4 chars)'),
        'data-pin-recovery-newpin': '1',
      });
      const submitRecover = async () => {
        errEl.textContent = '';
        try {
          const res = await dispatchAction(
            'security.pin.recover',
            { recovery_key: recInp.value, new_pin: newPinInp.value },
            { recordUndo: false }
          );
          if (res?.ok) {
            overlay.remove();
            resetAutoLockTimer();
            showToast(t('✓ Acceso recuperado y nuevo PIN establecido.', '✓ Access recovered and new PIN set.'), 'success', 2600);
          }
        } catch (err) {
          errEl.textContent = err?.message || t('Clave de Recuperación inválida.', 'Invalid Recovery Key.');
        }
      };

      card.append(
        h('div', { style: { fontSize: '28px' } }, '🔑'),
        h('h2', { style: { margin: '0', fontSize: '19px' } }, t('Recuperar acceso', 'Recover access')),
        h('p', { class: 'sub-hint', style: { margin: '0' } }, t('Ingresá tu Clave de Recuperación única y definí un nuevo PIN.', 'Enter your one-time Recovery Key and choose a new PIN.')),
        recInp,
        newPinInp,
        errEl,
        h(
          'button',
          { type: 'button', class: 'vnext-pill-btn is-accent', style: { justifyContent: 'center', height: '42px' }, onClick: () => void submitRecover() },
          t('Restablecer PIN y desbloquear', 'Reset PIN & unlock')
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'vnext-pill-btn',
            style: { justifyContent: 'center' },
            onClick: () => {
              recoveryMode = false;
              renderCard();
            },
          },
          t('Volver al PIN', 'Back to PIN')
        )
      );
      window.setTimeout(() => recInp.focus(), 40);
    }
  };

  renderCard();
  document.body.appendChild(overlay);
}

export function resetAutoLockTimer() {
  if (_autoLockTimer !== null) {
    window.clearTimeout(_autoLockTimer);
    _autoLockTimer = null;
  }
  const st = store.securityStatus;
  if (!st || !st.pin_enabled || document.getElementById('apex-pin-lock-overlay')) return;
  const ms = st.auto_lock === '5m' ? 5 * 60_000 : st.auto_lock === '15m' ? 15 * 60_000 : 0;
  if (ms > 0) {
    _autoLockTimer = window.setTimeout(async () => {
      try {
        await dispatchAction('security.pin.lock', {}, { recordUndo: false });
      } catch (_) {}
      showPinLockOverlay();
    }, ms);
  }
}

export function initAutoLockGuard() {
  if (_autoLockBound) {
    resetAutoLockTimer();
    return;
  }
  _autoLockBound = true;
  const bump = () => resetAutoLockTimer();
  window.addEventListener('pointerdown', bump, { passive: true });
  window.addEventListener('keydown', bump, { passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && store.securityStatus?.pin_enabled && store.securityStatus?.auto_lock === 'minimize') {
      void dispatchAction('security.pin.lock', {}, { recordUndo: false }).catch(() => {});
      showPinLockOverlay();
    }
  });
  resetAutoLockTimer();
  if (store.securityStatus?.pin_enabled && store.securityStatus?.unlocked === false) {
    showPinLockOverlay();
  }
}

// =============================================================================
// Auditoría y Fusión de Duplicados (Ajustes -> Módulos y Datos)
// =============================================================================

export function buildDataAuditPanel({ onChanged } = {}) {
  const host = h('section', { class: 'settings-section-card', 'data-data-audit-panel': '1' });
  let auditData = null;
  let scanning = false;

  const runScan = async () => {
    if (scanning) return;
    scanning = true;
    renderInner();
    try {
      const res = await dispatchAction('data.audit.scan', {}, { recordUndo: false, silent: true });
      auditData = res?.audit || null;
    } catch (err) {
      showToast(err?.message || t('Error ejecutando auditoría.', 'Audit failed.'), 'error');
    } finally {
      scanning = false;
      if (host.isConnected) renderInner();
    }
  };

  const renderInner = () => {
    clear(host);
    const dups = Array.isArray(auditData?.duplicate_contacts) ? auditData.duplicate_contacts : [];
    const orphans = Array.isArray(auditData?.orphan_attachments) ? auditData.orphan_attachments : [];
    const uncatCount = Number(auditData?.uncategorized_count || 0);

    host.append(
      h(
        'div',
        { class: 'sec-row' },
        h(
          'div',
          null,
          h('h3', { class: 'settings-panel-title', style: { margin: '0' } }, t('Auditar y limpiar datos', 'Audit & Clean Data')),
          h(
            'div',
            { class: 'sub-hint' },
            t(
              'Detecta contactos duplicados (fusión en 1 clic preservando movimientos, deudas, préstamos y partidas), gastos sin categoría y adjuntos huérfanos.',
              'Detects duplicate contacts (1-click merge reassigning ledger, debts, loans & matches), uncategorized transactions, and orphan attachments.'
            )
          )
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'vnext-pill-btn is-accent',
            disabled: scanning,
            'data-audit-run-btn': '1',
            onClick: () => void runScan(),
          },
          scanning ? t('Analizando…', 'Scanning…') : t('Auditar ahora', 'Scan now')
        )
      )
    );

    if (!auditData) return;

    const totalIssues = Number(auditData.total_issues || 0);
    if (totalIssues === 0) {
      host.appendChild(
        h(
          'div',
          { class: 'sec-panel-box', 'data-audit-clean-state': '1' },
          h('strong', null, t('✓ Base de datos impecable', '✓ Database is clean')),
          h('span', { class: 'sub-hint' }, t('Sin contactos duplicados, sin movimientos huérfanos y sin adjuntos sobrantes.', 'No duplicate contacts, uncategorized transactions, or orphan files found.'))
        )
      );
      return;
    }

    host.appendChild(
      h(
        'div',
        { class: 'sec-card-grid', 'data-audit-results': '1' },
        h(
          'div',
          { class: 'sec-panel-box' },
          h('strong', null, `${t('Contactos duplicados', 'Duplicate contacts')} (${dups.length})`),
          dups.length > 0
            ? h(
                'div',
                { class: 'sec-audit-list' },
                ...dups.map((pair) =>
                  h(
                    'div',
                    { class: 'sec-audit-row', 'data-audit-dup-pair': `${pair.primary.id}:${pair.secondary.id}` },
                    h(
                      'div',
                      { style: { display: 'flex', flexDirection: 'column', gap: '2px', minWidth: '0' } },
                      h('strong', { style: { fontSize: '12px' } }, `${pair.primary.name} ↔ ${pair.secondary.name}`),
                      h('span', { class: 'sub-hint', style: { fontSize: '11px' } }, pair.reason)
                    ),
                    h(
                      'button',
                      {
                        type: 'button',
                        class: 'vnext-pill-btn is-accent',
                        'data-audit-merge-btn': `${pair.primary.id}:${pair.secondary.id}`,
                        onClick: async () => {
                          try {
                            const res = await dispatchAction(
                              'data.audit.merge_contacts',
                              { primary_id: pair.primary.id, secondary_id: pair.secondary.id },
                              { recordUndo: false }
                            );
                            auditData = res?.audit || auditData;
                            showToast(t(`✓ Contactos fusionados en "${pair.primary.name}".`, `✓ Merged into "${pair.primary.name}".`), 'success', 2400);
                            renderInner();
                            onChanged?.();
                          } catch (err) {
                            showToast(err?.message || t('Error al fusionar contactos.', 'Merge failed.'), 'error');
                          }
                        },
                      },
                      t('Fusionar', 'Merge')
                    )
                  )
                )
              )
            : h('span', { class: 'sub-hint' }, t('Sin duplicados detectados.', 'No duplicates found.'))
        ),
        h(
          'div',
          { class: 'sec-panel-box' },
          h('strong', null, `${t('Movimientos y Adjuntos', 'Ledger & Attachments')}`),
          h(
            'div',
            { class: 'sub-hint' },
            `${t('Movimientos sin categoría', 'Uncategorized movements')}: ${uncatCount} · ${t('Adjuntos huérfanos', 'Orphan attachments')}: ${orphans.length}`
          ),
          orphans.length > 0
            ? h(
                'button',
                {
                  type: 'button',
                  class: 'vnext-pill-btn',
                  'data-audit-clean-orphans': '1',
                  onClick: async () => {
                    try {
                      const res = await dispatchAction('data.audit.cleanup_orphans', {}, { recordUndo: false });
                      auditData = res?.audit || auditData;
                      showToast(t(`✓ ${res?.cleaned?.removed_count || 0} archivo(s) huérfano(s) eliminados.`, `✓ ${res?.cleaned?.removed_count || 0} orphan file(s) removed.`), 'success', 2200);
                      renderInner();
                    } catch (err) {
                      showToast(err?.message || t('Error limpiando huérfanos.', 'Cleanup failed.'), 'error');
                    }
                  },
                },
                t(`Limpiar ${orphans.length} huérfano(s)`, `Clean ${orphans.length} orphan(s)`)
              )
            : null,
          uncatCount > 0
            ? h(
                'button',
                {
                  type: 'button',
                  class: 'vnext-pill-btn',
                  onClick: () => window.__aegisNavigateToApp?.('finance', 'movements'),
                },
                t('Revisar en Movimientos →', 'Review in Ledger →')
              )
            : null
        )
      )
    );
  };

  renderInner();
  return host;
}
