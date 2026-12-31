/**
 * AEGIS — Modal de Perfil (Modo Lectura + Editar), Seguimiento Estadístico y Sección Separada de Logros.
 */

import { clear, h, iconSvg, medalSvg, sanitizeUrl } from '../dom.js';
import {
  callPickAndSaveMedia,
  callSaveMediaFile,
  resolveMediaSrc,
} from '../bridge-client.js';
import {
  BRANCH_THEMES,
  PLAYER_EMBLEMS,
  computeProfileTitles,
  computeStrategyTelemetry,
  dispatchAction,
  formatCents,
  getAttributeLabel,
  getGlobalLevelProgress,
  store,
  t,
  term,
} from '../state.js';
import { closeModal, openModal } from './modal.js';
import { buildHelpQBtn } from './help.js';
import { showToast } from './toast.js';

const FIXED_MEDIA_CROP = Object.freeze({ x: 50, y: 50, zoom: 1 });

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error('Archivo vacío.'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(t('No se pudo leer la imagen.', 'Could not read the image.')));
    reader.readAsDataURL(file);
  });
}

function getEmblemMeta(code) {
  return PLAYER_EMBLEMS.find((e) => e.id === code) || PLAYER_EMBLEMS[0];
}

function statTile(iconName, label, value, sub = '', toneClass = '') {
  return h(
    'div',
    { class: `profile-stat-tile ${toneClass}`.trim() },
    h(
      'div',
      { class: 'profile-stat-head' },
      iconSvg(iconName, 14),
      h('span', { class: 'profile-stat-label' }, label)
    ),
    h('strong', { class: 'profile-stat-value' }, String(value)),
    sub ? h('span', { class: 'profile-stat-sub' }, sub) : null
  );
}

function escHtmlText(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function openOperatorEditModal(options = {}) {
  const initialOp = store.commandState?.operator || {};
  let activeTab =
    options.tab === 'logros' || options.tab === 'account' || options.tab === 'friends'
      ? options.tab
      : 'summary';
  let isEditing = Boolean(options.startEditing);
  let logrosFilter = 'all'; // 'all' | 'unlocked' | 'locked'

  let friendsState = null;
  let friendsSharedDocs = [];
  let friendsLoaded = false;
  let friendsLoading = false;
  let friendsError = '';
  let friendsSearch = '';
  let shareTitleDraft = 'Documento compartido Apex';
  let shareBodyDraft = '';
  const friendShareModes = {};

  let savedName = String(initialOp.name || 'Operador');
  let savedCode = String(initialOp.avatar_code || PLAYER_EMBLEMS[0]?.id || 'OP');
  let savedAvatar = String(initialOp.avatar_data_url || '');
  let savedBanner = String(initialOp.banner_data_url || '');
  let savedReligious = Boolean(initialOp.is_religious);
  let savedVariableIncome = Boolean(initialOp.variable_income_enabled);
  let savedFinanceProfile = String(initialOp.finance_profile || 'professional') === 'student' ? 'student' : 'professional';

  let draftName = savedName;
  let draftCode = savedCode;
  let draftAvatar = savedAvatar;
  let draftBanner = savedBanner;
  let draftReligious = savedReligious;
  let draftVariableIncome = savedVariableIncome;
  let busySave = false;

  const modalRoot = h('div', { class: 'profile-v2-shell', 'data-profile-modal': '1' });

  const applyCroppedMediaToDraft = (kind, rawSrc) => {
    const isAvatar = kind === 'avatar';
    const openCrop = typeof window !== 'undefined' ? window.__aegisOpenImageCropModal : null;
    if (rawSrc && typeof openCrop === 'function') {
      openCrop({
        src: rawSrc,
        aspectRatio: isAvatar ? 1 : 16 / 5,
        targetW: isAvatar ? 256 : 960,
        targetH: isAvatar ? 256 : 300,
        isCircle: isAvatar,
        title: isAvatar ? t('Recortar foto de perfil (1:1)', 'Crop profile picture (1:1)') : t('Recortar banner (16:5)', 'Crop profile banner (16:5)'),
        onApply: async (croppedDataUrl) => {
          let finalVal = croppedDataUrl;
          try {
            const saved = await callSaveMediaFile({ kind, data_url: croppedDataUrl });
            if (saved && saved.crop_data_url && saved.crop_data_url.startsWith('data:image/')) {
              finalVal = saved.crop_data_url;
            }
          } catch (_err) {
            // fallback a dataUrl recortado
          }
          if (isAvatar) draftAvatar = finalVal;
          else draftBanner = finalVal;
          render();
          showToast(t('Recorte aplicado en borrador. Pulsa Guardar cambios.', 'Crop staged. Click Save changes.'), 'info', 2200);
        },
      });
      return true;
    }
    return false;
  };

  const handleDropMedia = async (el, kind, file) => {
    if (!file || !file.type || !file.type.startsWith('image/')) {
      showToast(t('Arrastra una imagen PNG, JPG, WEBP o GIF.', 'Drop a PNG, JPG, WEBP, or GIF image.'), 'error');
      return;
    }
    try {
      const dataUrl = await readFileAsDataUrl(file);
      if (applyCroppedMediaToDraft(kind, dataUrl)) return;
      const saved = await callSaveMediaFile({ kind, data_url: dataUrl });
      const rel = (saved?.crop_data_url && saved.crop_data_url.startsWith('data:image/'))
        ? saved.crop_data_url
        : dataUrl;
      if (kind === 'avatar') draftAvatar = rel;
      else draftBanner = rel;
      render();
      showToast(t('Imagen cargada en borrador. Pulsa Guardar cambios.', 'Image staged. Click Save changes.'), 'info', 2200);
    } catch (err) {
      showToast(err?.message || t('No se pudo guardar la imagen.', 'Could not save image.'), 'error');
    } finally {
      el.classList.remove('is-dragover');
    }
  };

  const attachDrop = (el, kind) => {
    el.addEventListener('dragover', (e) => {
      if (!isEditing) return;
      e.preventDefault();
      el.classList.add('is-dragover');
    });
    el.addEventListener('dragleave', () => el.classList.remove('is-dragover'));
    el.addEventListener('drop', (e) => {
      if (!isEditing) return;
      e.preventDefault();
      const file = e.dataTransfer?.files?.[0];
      if (file) void handleDropMedia(el, kind, file);
    });
  };

  const pickMedia = async (kind) => {
    try {
      const res = await callPickAndSaveMedia(kind);
      if (!res || res.cancelled) return;
      const cropSrc = res.crop_data_url || res.file_url || resolveMediaSrc(res.rel_path);
      if (applyCroppedMediaToDraft(kind, cropSrc)) return;
      const nextVal = res.crop_data_url || res.rel_path || res.file_url || '';
      if (!nextVal) return;
      if (kind === 'avatar') draftAvatar = nextVal;
      else draftBanner = nextVal;
      render();
    } catch (err) {
      showToast(err?.message || t('Error al abrir selector de imagen.', 'Failed to open image picker.'), 'error');
    }
  };

  const render = () => {
    clear(modalRoot);
    const cs = store.commandState || {};
    const op = cs.operator || {};
    const econ = store.economy || {};
    const tel = computeStrategyTelemetry();
    const lvlStats = getGlobalLevelProgress(econ.total_xp ?? op.xp_total ?? 0, cs);
    const titleState = computeProfileTitles();
    const cloud = store.cloudAuth || {};
    const cloudUser = cloud.user || null;

    const unlockedCount = titleState.items.filter((i) => i.unlocked).length;
    const totalAchievements = titleState.items.length;

    const currentBanner = isEditing ? draftBanner : String(op.banner_data_url || '');
    const currentAvatar = isEditing ? draftAvatar : String(op.avatar_data_url || '');
    const currentCode = isEditing ? draftCode : String(op.avatar_code || PLAYER_EMBLEMS[0].id);
    const currentName = isEditing ? draftName : String(op.name || 'Operador');

    const resolvedBanner = sanitizeUrl(resolveMediaSrc(currentBanner));
    const resolvedAvatar = sanitizeUrl(resolveMediaSrc(currentAvatar));
    const emblemMeta = getEmblemMeta(currentCode);

    // ── Header de Pestañas Separadas (Resumen+Stats | Logros | Cuenta) ─────
    const navBar = h(
      'div',
      { class: 'profile-tabs-bar', role: 'tablist' },
      h(
        'button',
        {
          type: 'button',
          role: 'tab',
          class: `profile-tab-btn${activeTab === 'summary' ? ' active' : ''}`,
          'data-profile-tab': 'summary',
          'aria-selected': activeTab === 'summary' ? 'true' : 'false',
          onClick: () => {
            activeTab = 'summary';
            render();
          },
        },
        iconSvg('user', 14),
        h('span', null, t('Resumen y Estadísticas', 'Summary & Stats'))
      ),
      h(
        'button',
        {
          type: 'button',
          role: 'tab',
          class: `profile-tab-btn${activeTab === 'logros' ? ' active' : ''}`,
          'data-profile-tab': 'logros',
          'aria-selected': activeTab === 'logros' ? 'true' : 'false',
          onClick: () => {
            activeTab = 'logros';
            isEditing = false;
            render();
          },
        },
        iconSvg('trophy', 14),
        h('span', null, t('Logros', 'Achievements')),
        h('span', { class: 'profile-tab-count', 'data-achievements-count': `${unlockedCount}/${totalAchievements}` }, `${unlockedCount}/${totalAchievements}`)
      ),
      h(
        'button',
        {
          type: 'button',
          role: 'tab',
          class: `profile-tab-btn${activeTab === 'friends' ? ' active' : ''}`,
          'data-profile-tab': 'friends',
          'aria-selected': activeTab === 'friends' ? 'true' : 'false',
          onClick: () => {
            activeTab = 'friends';
            isEditing = false;
            render();
          },
        },
        iconSvg('user', 14),
        h('span', null, t('Amigos', 'Friends')),
        h(
          'span',
          { class: 'profile-tab-count', 'data-friends-tab-badge': '1' },
          friendsState ? String((friendsState.friends || []).length) : (cloudUser?.friend_code || '0')
        )
      ),
      h(
        'button',
        {
          type: 'button',
          role: 'tab',
          class: `profile-tab-btn${activeTab === 'account' ? ' active' : ''}`,
          'data-profile-tab': 'account',
          'aria-selected': activeTab === 'account' ? 'true' : 'false',
          onClick: () => {
            activeTab = 'account';
            isEditing = false;
            render();
          },
        },
        iconSvg('shield', 14),
        h('span', null, t('Cuenta Nube', 'Cloud Account')),
        h('span', { class: `tag ${cloudUser ? 'tag-emerald' : ''}`, style: { fontSize: '10px', padding: '1px 6px' } }, cloudUser ? t('Activa', 'Signed in') : t('Local', 'Local'))
      )
    );

    modalRoot.appendChild(navBar);

    // El aviso de "Recuperar progreso local" ahora vive exclusivamente en Ajustes (con botón Descartar).

    if (activeTab === 'summary') {
      // ── Hero Card (Modo Lectura por defecto + botón explícito Editar) ──
      const bannerBox = h(
        'div',
        {
          class: `profile-hero-banner ${isEditing ? 'media-dropzone' : ''}`,
          style: resolvedBanner ? {} : { background: 'linear-gradient(125deg, rgba(56,189,248,0.18), rgba(167,139,250,0.18), rgba(16,185,129,0.12))' },
        },
        resolvedBanner
          ? h('img', {
              src: resolvedBanner,
              alt: 'Banner',
              class: 'rpg-profile-banner-img',
              onError: (e) => {
                e.currentTarget?.remove();
                bannerBox.style.background = 'linear-gradient(125deg, rgba(56,189,248,0.18), rgba(167,139,250,0.18), rgba(16,185,129,0.12))';
              },
            })
          : null,
        h(
          'div',
          { class: 'profile-hero-overlay-actions' },
          buildHelpQBtn(
            t('Perfil y Modo Lectura', 'Profile & Read-Only Mode'),
            t(
              'Tu perfil se muestra en modo lectura para mantener la vista limpia y evitar cambios accidentales.',
              'Your profile stays in read-only view to keep it tidy and prevent accidental edits.'
            ),
            [
              t('Pulsa "Editar" para cambiar nombre, avatar, banner o emblema.', 'Click "Edit" to update name, avatar, banner, or emblem.'),
              t('Los logros desbloqueables viven en su propia pestaña "Logros".', 'Unlockable badges live in their dedicated "Achievements" tab.'),
            ]
          ),
          h(
            'button',
            {
              type: 'button',
              class: `btn btn-sm ${isEditing ? 'btn-ghost' : 'btn-primary'}`,
              'data-profile-edit-toggle': '1',
              onClick: () => {
                if (isEditing) {
                  draftName = savedName;
                  draftCode = savedCode;
                  draftAvatar = savedAvatar;
                  draftBanner = savedBanner;
                  draftReligious = savedReligious;
                  isEditing = false;
                } else {
                  draftName = String(op.name || 'Operador');
                  draftCode = String(op.avatar_code || PLAYER_EMBLEMS[0].id);
                  draftAvatar = String(op.avatar_data_url || '');
                  draftBanner = String(op.banner_data_url || '');
                  draftReligious = Boolean(op.is_religious);
                  isEditing = true;
                }
                render();
              },
            },
            iconSvg(isEditing ? 'x' : 'edit', 13),
            h('span', null, isEditing ? t('Cancelar edición', 'Cancel edit') : t('Editar', 'Edit'))
          )
        )
      );
      attachDrop(bannerBox, 'banner');

      const avatarCircle = h(
        'div',
        { class: `profile-hero-avatar ${isEditing ? 'media-dropzone' : ''}` },
        resolvedAvatar
          ? h('img', {
              src: resolvedAvatar,
              alt: currentName,
              class: 'rpg-avatar-img',
              onError: () => {
                clear(avatarCircle);
                avatarCircle.appendChild(iconSvg(emblemMeta.icon || 'crest-hub', 34));
              },
            })
          : iconSvg(emblemMeta.icon || 'crest-hub', 34)
      );
      attachDrop(avatarCircle, 'avatar');

      const heroCard = h(
        'section',
        { class: 'profile-hero-card', 'data-profile-mode': isEditing ? 'edit' : 'readonly' },
        bannerBox,
        h(
          'div',
          { class: 'profile-hero-identity' },
          avatarCircle,
          h(
            'div',
            { class: 'profile-hero-text' },
            h(
              'div',
              { class: 'profile-hero-name-row' },
              h('h3', { class: 'profile-hero-name', 'data-profile-readonly-name': '1' }, currentName),
              h('span', { class: 'tag tag-cyan' }, t('Workspace Pro', 'Pro Workspace')),
              titleState.equippedItem
                ? h(
                    'span',
                    { class: 'tag tag-amber profile-equipped-medal-pill' },
                    medalSvg(titleState.equippedItem.id, 18, { unlocked: true, tone: titleState.equippedItem.tone || 'amber' }),
                    h('span', null, titleState.equippedItem.title)
                  )
                : null
            )
          )
        )
      );

      modalRoot.appendChild(heroCard);

      // ── Drawer Inline de Edición (solo visible cuando isEditing === true) ─
      if (isEditing) {
        const nameInput = h('input', {
          type: 'text',
          class: 'form-input',
          'data-profile-name-input': '1',
          maxlength: '60',
          value: draftName,
          placeholder: t('Tu nombre en Apex', 'Your name in Apex'),
          onInput: (e) => {
            draftName = e.target.value;
          },
        });

        const editDrawer = h(
          'section',
          { class: 'profile-edit-drawer', 'data-profile-edit-form': '1' },
          h(
            'div',
            { class: 'profile-edit-head' },
            iconSvg('edit', 14),
            h('strong', null, t('Editar identidad visual', 'Edit visual identity')),
            h('span', { class: 'tag tag-cyan', style: { fontSize: '10px' } }, t('Modo edición activo', 'Edit mode active'))
          ),
          h(
            'div',
            { class: 'profile-edit-grid' },
            h(
              'div',
              { class: 'form-field' },
              h('label', { class: 'form-label' }, t('Nombre mostrado', 'Display name')),
              nameInput
            ),
            h(
              'div',
              { class: 'form-field' },
              h('label', { class: 'form-label' }, t('Foto y Banner', 'Photo & Banner')),
              h(
                'div',
                { class: 'profile-media-actions' },
                h(
                  'button',
                  { type: 'button', class: 'btn btn-sm', onClick: () => void pickMedia('avatar') },
                  iconSvg('user', 12),
                  draftAvatar ? t('Cambiar foto', 'Change photo') : t('Subir foto', 'Upload photo')
                ),
                draftAvatar
                  ? h(
                      'button',
                      {
                        type: 'button',
                        class: 'btn btn-sm btn-soft',
                        onClick: () => applyCroppedMediaToDraft('avatar', resolveMediaSrc(draftAvatar)),
                      },
                      iconSvg('edit', 12),
                      t('Recortar foto', 'Crop photo')
                    )
                  : null,
                draftAvatar
                  ? h(
                      'button',
                      {
                        type: 'button',
                        class: 'btn btn-sm btn-danger',
                        onClick: () => {
                          draftAvatar = '';
                          render();
                        },
                      },
                      t('Quitar foto', 'Remove photo')
                    )
                  : null,
                h(
                  'button',
                  { type: 'button', class: 'btn btn-sm', onClick: () => void pickMedia('banner') },
                  iconSvg('sparkle', 12),
                  draftBanner ? t('Cambiar banner', 'Change banner') : t('Subir banner', 'Upload banner')
                ),
                draftBanner
                  ? h(
                      'button',
                      {
                        type: 'button',
                        class: 'btn btn-sm btn-soft',
                        onClick: () => applyCroppedMediaToDraft('banner', resolveMediaSrc(draftBanner)),
                      },
                      iconSvg('edit', 12),
                      t('Recortar banner', 'Crop banner')
                    )
                  : null,
                draftBanner
                  ? h(
                      'button',
                      {
                        type: 'button',
                        class: 'btn btn-sm btn-danger',
                        onClick: () => {
                          draftBanner = '';
                          render();
                        },
                      },
                      t('Quitar banner', 'Remove banner')
                    )
                  : null
              )
            )
          ),
          h(
            'div',
            { class: 'form-field', style: { marginTop: '8px' } },
            h('label', { class: 'form-label' }, term(t('Emblema sin foto', 'Fallback Emblem'), t('Escudo del Jugador', 'Player Crest'))),
            h(
              'div',
              { class: 'rpg-emblem-picker' },
              ...PLAYER_EMBLEMS.map((preset) =>
                h(
                  'button',
                  {
                    type: 'button',
                    class: `rpg-emblem-opt ${!draftAvatar && draftCode === preset.id ? 'active' : ''}`,
                    onClick: () => {
                      draftCode = preset.id;
                      draftAvatar = '';
                      render();
                    },
                  },
                  iconSvg(preset.icon, 14),
                  h('span', null, preset.label)
                )
              )
            )
          ),
          h(
            'div',
            { class: 'form-field', style: { marginTop: '10px' } },
            h(
              'label',
              {
                class: 'profile-religious-toggle',
                style: {
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  padding: '9px 12px',
                  borderRadius: '10px',
                  background: 'var(--bg-inset)',
                  border: '1px solid var(--border-hairline)',
                  cursor: 'pointer',
                },
              },
              h('input', {
                type: 'checkbox',
                'data-profile-religious-toggle': '1',
                checked: draftReligious,
                onChange: (e) => {
                  draftReligious = Boolean(e.target.checked);
                },
              }),
              h(
                'div',
                { style: { display: 'flex', flexDirection: 'column', gap: '2px' } },
                h('strong', { style: { fontSize: '12.5px', color: 'var(--text-primary)' } }, t('Modo Religioso (Diezmo y Ofrendas en Finanzas)', 'Religious Mode (Church & Tithe in Finance)')),
                h('span', { style: { fontSize: '11px', color: 'var(--text-muted)' } }, t('Si está apagado, oculta Iglesia y Diezmo y elimina toda mención o columna de Diezmo en Finanzas.', 'When off, hides Church & Tithe and removes all Tithe columns/mentions across Finance.'))
              )
            ),
            h(
              'label',
              {
                class: 'profile-religious-toggle',
                style: {
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  padding: '9px 12px',
                  borderRadius: '10px',
                  background: 'var(--bg-inset)',
                  border: '1px solid var(--border-hairline)',
                  cursor: 'pointer',
                  marginTop: '8px',
                },
              },
              h('input', {
                type: 'checkbox',
                'data-profile-variable-income-toggle': '1',
                checked: draftVariableIncome,
                onChange: (e) => {
                  draftVariableIncome = Boolean(e.target.checked);
                },
              }),
              h(
                'div',
                { style: { display: 'flex', flexDirection: 'column', gap: '2px' } },
                h('strong', { style: { fontSize: '12.5px', color: 'var(--text-primary)' } }, t('Actividad / Ingreso Variable (Uber, Kiosco, Freelance)', 'Variable Income / Independent Work (Uber, Shop, Freelance)')),
                h('span', { style: { fontSize: '11px', color: 'var(--text-muted)' } }, t('Activa la Caja Diaria y seguimiento de ingresos independientes dentro de Movimientos → Sueldo e Ingresos.', 'Enables Daily Cashflow tracking inside Movements → Salary & Income.'))
              )
            )
          ),
          h(
            'div',
            { class: 'profile-edit-footer' },
            h(
              'button',
              {
                type: 'button',
                class: 'btn btn-ghost btn-sm',
                onClick: () => {
                  draftName = savedName;
                  draftCode = savedCode;
                  draftAvatar = savedAvatar;
                  draftBanner = savedBanner;
                  draftReligious = savedReligious;
                  draftVariableIncome = savedVariableIncome;
                  isEditing = false;
                  render();
                },
              },
              t('Descartar', 'Discard')
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'btn btn-primary btn-sm',
                'data-profile-save-btn': '1',
                disabled: busySave,
                onClick: async () => {
                  const cleanName = String(draftName || '').trim();
                  if (!cleanName) {
                    showToast(t('El nombre es obligatorio.', 'Name is required.'), 'error');
                    return;
                  }
                  busySave = true;
                  try {
                    await dispatchAction('operator.update', {
                      name: cleanName,
                      rank: titleState.equippedItem
                        ? titleState.equippedItem.title
                        : `Nivel ${lvlStats.level} · ${lvlStats.title}`,
                      equipped_title_id: titleState.equippedId || '',
                      avatar_code: draftCode,
                      avatar_data_url: draftAvatar,
                      banner_data_url: draftBanner,
                      avatar_crop: FIXED_MEDIA_CROP,
                      banner_crop: FIXED_MEDIA_CROP,
                      daily_goal: op.streak?.daily_goal || 2,
                      is_religious: Boolean(draftReligious),
                      variable_income_enabled: Boolean(draftVariableIncome),
                    });
                    savedName = cleanName;
                    savedCode = draftCode;
                    savedAvatar = draftAvatar;
                    savedBanner = draftBanner;
                    savedReligious = Boolean(draftReligious);
                    savedVariableIncome = Boolean(draftVariableIncome);
                    if (store.cloudAuth?.user) {
                      void dispatchAction(
                        'cloud.auth.update_profile',
                        { name: cleanName, avatar: draftAvatar, banner: draftBanner },
                        { recordUndo: false }
                      ).catch(() => {});
                    }
                    isEditing = false;
                    window.__aegisRebuildSidebar?.();
                    window.__aegisOnProfileModulePrefsChanged?.({
                      isReligious: savedReligious,
                      variableIncomeEnabled: savedVariableIncome,
                    });
                    showToast(t('Perfil guardado en modo lectura.', 'Profile saved (read-only view).'), 'success', 2000);
                  } catch (err) {
                    showToast(err?.message || t('No se pudo guardar el perfil.', 'Failed to save profile.'), 'error');
                  } finally {
                    busySave = false;
                    render();
                  }
                },
              },
              iconSvg('check', 13),
              h('span', null, t('Guardar cambios', 'Save changes'))
            )
          )
        );
        modalRoot.appendChild(editDrawer);
      }

      // ── Seguimiento y Estadísticas Ampliadas ───────────────────────────
      const habitsCount = Array.isArray(cs.tasks)
        ? cs.tasks.filter((x) => !x.deleted_at && x.category === 'habit').length
        : 0;
      const focusSessions = Array.isArray(cs.ledger)
        ? cs.ledger.filter((e) => !e.deleted_at && e.source === 'sprint').length
        : 0;
      const totalFocusMins = Math.round((Number(tel.totalFocusHours || 0)) * 60);
      const streakCur = Number(op.streak?.count ?? tel.historicalStats?.streakCount ?? 0);
      const streakBest = Math.max(streakCur, Number(op.streak?.best || streakCur));
      const trSummary = econ?.treasury_summary || {};
      const netWorthCents = Number(trSummary.balance_cents ?? 0);
      const monthInc = Number(trSummary.month_income_cents ?? 0);
      const monthExp = Number(trSummary.month_expense_cents ?? 0);
      const savingsPct = monthInc > 0 ? Math.round(((monthInc - monthExp) / monthInc) * 100) : 0;

      const statsGrid = h(
        'div',
        { class: 'profile-stats-grid' },
        statTile('flame', t('Constancia diaria', 'Daily Streak'), `${streakCur} d`, t(`Mejor racha: ${streakBest} d`, `Best streak: ${streakBest} d`)),
        statTile('check', t('Tareas y Hábitos', 'Tasks & Habits'), `${tel.totalDoneTasks || 0}`, t(`${habitsCount} hábitos activos`, `${habitsCount} active habits`)),
        statTile('clock', t('Tiempo de Enfoque', 'Focus Time'), `${totalFocusMins} min`, t(`${focusSessions} sesiones Pomodoro`, `${focusSessions} focus sprints`)),
        statTile('target', t('Mapa de Objetivos', 'Goal Map'), `${tel.completedNodesCount || 0} / ${tel.totalNodesCount || 0}`, t('Hitos completados', 'Completed milestones')),
        statTile('book', t('Wiki / Conocimiento', 'Wiki Knowledge'), `${tel.codexEntitiesCount || 0}`, t('Entidades documentadas', 'Documented entities')),
        statTile('wallet', t('Balance y Ahorro', 'Balance & Savings'), formatCents(netWorthCents), t(`Tasa mensual: ${savingsPct}%`, `Monthly rate: ${savingsPct}%`)),
        statTile('trophy', t('Hitos', 'Milestones'), `${unlockedCount} / ${totalAchievements}`, t('Disponibles en pestaña Logros', 'Available in Achievements tab'))
      );

      const branchRows = Object.entries(tel.attributeLevels || {}).map(([attrKey, attrData]) => {
        const branchMeta = BRANCH_THEMES[attrKey] || {};
        const pct = Math.min(100, Math.max(0, Number(attrData?.pct ?? 0)));
        return h(
          'div',
          { class: 'profile-branch-row' },
          h(
            'div',
            { class: 'profile-branch-label' },
            h('span', { class: 'profile-branch-dot', style: { background: branchMeta.color || 'var(--accent-cyan)' } }),
            h('span', null, getAttributeLabel(attrKey)),
            h('span', { class: 'profile-branch-lvl' }, `${Math.round(pct)}%`)
          ),
          h(
            'div',
            { class: 'profile-branch-track' },
            h('div', { class: 'profile-branch-fill', style: { width: `${pct}%`, background: branchMeta.gradient || 'var(--accent-cyan)' } })
          )
        );
      });

      const earnedMedals = titleState.items.filter((it) => it.unlocked);
      const medalShowcase = h(
        'div',
        { class: 'profile-medal-showcase' },
        h(
          'div',
          { class: 'profile-branches-title', style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' } },
          h('span', null, t('Vitrina de Insignias', 'Medal Showcase')),
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost btn-sm',
              onClick: () => {
                activeTab = 'logros';
                render();
              },
            },
            t(`Ver todas (${unlockedCount}/${totalAchievements})`, `View all (${unlockedCount}/${totalAchievements})`)
          )
        ),
        earnedMedals.length > 0
          ? h(
              'div',
              { class: 'profile-medal-shelf' },
              ...earnedMedals.map((item) =>
                h(
                  'button',
                  {
                    type: 'button',
                    class: `profile-medal-pin${item.equipped ? ' is-equipped' : ''}`,
                    title: `${item.title} · ${item.desc}`,
                    onClick: () => {
                      activeTab = 'logros';
                      render();
                    },
                  },
                  medalSvg(item.id, 30, { unlocked: true, tone: item.tone || 'cyan' })
                )
              )
            )
          : h('div', { class: 'sub-hint' }, t('Completa tu primera tarea, objetivo o ficha Wiki para ganar tu primera medalla.', 'Complete your first task, goal, or Wiki entry to earn your first medal.'))
      );

      // Interruptores directos en 1 clic para preferencias de Finanzas (Modo Religioso y Actividad Variable)
      const modulePrefsCard = h(
        'section',
        {
          class: 'profile-stats-section',
          'data-profile-module-prefs': '1',
          style: { marginTop: '0', marginBottom: '12px' },
        },
        h(
          'div',
          { class: 'profile-section-head' },
          h('strong', null, t('Módulos Condicionales de Finanzas', 'Conditional Finance Modules')),
          h('span', { class: 'tag', style: { fontSize: '11px' } }, t('Guardado automático', 'Auto-saved'))
        ),
        h(
          'div',
          { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '10px' } },
          h(
            'label',
            {
              class: 'profile-religious-toggle',
              style: {
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                padding: '10px 12px',
                borderRadius: '12px',
                background: 'var(--bg-inset)',
                border: '1px solid var(--border-hairline)',
                cursor: 'pointer',
              },
            },
            h('input', {
              type: 'checkbox',
              'data-profile-quick-religious': '1',
              checked: Boolean(op.is_religious),
              onChange: async (e) => {
                const nextVal = Boolean(e.target.checked);
                savedReligious = nextVal;
                draftReligious = nextVal;
                try {
                  await dispatchAction('operator.update', { is_religious: nextVal }, { recordUndo: false });
                  window.__aegisRebuildSidebar?.();
                  window.__aegisOnProfileModulePrefsChanged?.({ isReligious: nextVal, variableIncomeEnabled: savedVariableIncome });
                  showToast(
                    nextVal
                      ? t('Modo Religioso activado (Iglesia y Diezmo visible).', 'Religious Mode enabled (Church & Tithe visible).')
                      : t('Modo Religioso desactivado (sin menciones ni pestaña de Diezmo).', 'Religious Mode disabled (all Tithe UI hidden).'),
                    'info',
                    2400
                  );
                } catch (err) {
                  showToast(err?.message || t('No se pudo actualizar la preferencia.', 'Failed to update preference.'), 'error');
                }
              },
            }),
            h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', gap: '2px' } },
              h('strong', { style: { fontSize: '12.5px', color: 'var(--text-primary)' } }, t('Modo Religioso (Diezmo y Ofrendas)', 'Religious Mode (Tithe & Offerings)')),
              h('span', { style: { fontSize: '11px', color: 'var(--text-muted)' } }, t('Oculta Iglesia y toda columna de Diezmo al apagarlo.', 'Hides Church tab & all Tithe columns when off.'))
            )
          ),
          h(
            'label',
            {
              class: 'profile-religious-toggle',
              style: {
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                padding: '10px 12px',
                borderRadius: '12px',
                background: 'var(--bg-inset)',
                border: '1px solid var(--border-hairline)',
                cursor: 'pointer',
              },
            },
            h('input', {
              type: 'checkbox',
              'data-profile-quick-variable': '1',
              checked: Boolean(op.variable_income_enabled),
              onChange: async (e) => {
                const nextVal = Boolean(e.target.checked);
                savedVariableIncome = nextVal;
                draftVariableIncome = nextVal;
                try {
                  await dispatchAction('operator.update', { variable_income_enabled: nextVal }, { recordUndo: false });
                  window.__aegisOnProfileModulePrefsChanged?.({ isReligious: savedReligious, variableIncomeEnabled: nextVal });
                  showToast(
                    nextVal
                      ? t('Actividad Variable activada en Movimientos → Sueldo e Ingresos.', 'Variable Income enabled in Movements → Salary & Income.')
                      : t('Caja Diaria / Actividad Variable ocultada.', 'Daily Cashflow / Variable Income hidden.'),
                    'info',
                    2400
                  );
                } catch (err) {
                  showToast(err?.message || t('No se pudo actualizar la preferencia.', 'Failed to update preference.'), 'error');
                }
              },
            }),
            h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', gap: '2px' } },
              h('strong', { style: { fontSize: '12.5px', color: 'var(--text-primary)' } }, t('Actividad Variable (Uber, Kiosco, Freelance)', 'Variable Income (Uber, Shop, Freelance)')),
              h('span', { style: { fontSize: '11px', color: 'var(--text-muted)' } }, t('Activa la Caja Diaria dentro de Sueldo e Ingresos.', 'Shows Daily Cashflow inside Salary & Income.'))
            )
          ),
          h(
            'div',
            {
              class: 'profile-finance-persona-box',
              'data-profile-finance-persona': '1',
              style: {
                gridColumn: '1 / -1',
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '10px',
                padding: '10px 12px',
                borderRadius: '12px',
                background: 'var(--bg-inset)',
                border: '1px solid var(--border-hairline)',
              },
            },
            h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', gap: '2px', minWidth: '200px', flex: '1 1 220px' } },
              h('strong', { style: { fontSize: '12.5px', color: 'var(--text-primary)' } }, t('Perfil Financiero (Estudiante / Profesional)', 'Financial Profile (Student / Professional)')),
              h(
                'span',
                { style: { fontSize: '11px', color: 'var(--text-muted)' } },
                savedFinanceProfile === 'student'
                  ? t('Prioriza Tope Diario, "Me deben / Debo", mesada/changas y Dólar. Tus datos profesionales se conservan intactos.', 'Prioritizes Daily Cap, Split/IOU, allowance & FX. Professional data stays intact.')
                  : t('Prioriza Recibo de Sueldo, Aguinaldo (SAC), Valor Hora, Tarjetas, UVA e Inversiones. Sin pérdida de datos al alternar.', 'Prioritizes Payslip, Bonus, Hourly Rate, Credit Cards, Loans & Investments. Zero data loss when switching.')
              )
            ),
            h(
              'div',
              {
                role: 'group',
                'aria-label': t('Perfil Financiero', 'Financial Profile'),
                style: {
                  display: 'inline-flex',
                  gap: '4px',
                  padding: '3px',
                  borderRadius: '10px',
                  background: 'var(--bg-surface)',
                  border: '1px solid var(--border-hairline)',
                },
              },
              ...[
                { id: 'student', label: t('Estudiante', 'Student') },
                { id: 'professional', label: t('Profesional', 'Professional') },
              ].map((opt) => {
                const active = (String(op.finance_profile || savedFinanceProfile) === 'student' ? 'student' : 'professional') === opt.id;
                return h(
                  'button',
                  {
                    type: 'button',
                    class: `btn btn-xs ${active ? 'btn-primary' : 'btn-ghost'}`,
                    'data-profile-finance-mode': opt.id,
                    'aria-pressed': active ? 'true' : 'false',
                    onClick: async () => {
                      if (active) return;
                      savedFinanceProfile = opt.id;
                      try {
                        await dispatchAction('operator.update', { finance_profile: opt.id }, { recordUndo: false });
                        window.__aegisOnProfileModulePrefsChanged?.({
                          isReligious: savedReligious,
                          variableIncomeEnabled: savedVariableIncome,
                          financeProfile: opt.id,
                        });
                        showToast(
                          opt.id === 'student'
                            ? t('Perfil Financiero: Estudiante (sin borrar ningún dato previo).', 'Financial Profile: Student (all previous data preserved).')
                            : t('Perfil Financiero: Profesional (herramientas completas activas).', 'Financial Profile: Professional (full tools active).'),
                          'info',
                          2400
                        );
                        render();
                      } catch (err) {
                        showToast(err?.message || t('No se pudo cambiar el perfil financiero.', 'Failed to switch financial profile.'), 'error');
                      }
                    },
                  },
                  opt.label
                );
              })
            )
          )
        )
      );

      modalRoot.appendChild(modulePrefsCard);

      modalRoot.appendChild(
        h(
          'section',
          { class: 'profile-stats-section' },
          h(
            'div',
            { class: 'profile-section-head' },
            h('strong', null, t('Seguimiento y Estadísticas', 'Tracking & Statistics')),
            h('span', { class: 'tag', style: { fontSize: '11px' } }, t('Todos los módulos', 'All modules'))
          ),
          statsGrid,
          medalShowcase,
          branchRows.length
            ? h(
                'div',
                { class: 'profile-branches-box' },
                h('div', { class: 'profile-branches-title' }, t('Distribución de Progreso por Área', 'Progress Distribution by Area')),
                ...branchRows
              )
            : null
        )
      );
    } else if (activeTab === 'logros') {
      // ── Vitrina de Trofeos & Logros Desbloqueables (Estilo Videojuego) ──
      const TIER_META = {
        common: { label: t('Común', 'Common'), cls: 'tag', xp: 100 },
        rare: { label: t('Raro', 'Rare'), cls: 'tag tag-cyan', xp: 250 },
        epic: { label: t('Épico', 'Epic'), cls: 'tag tag-indigo', xp: 500 },
        mythic: { label: t('Mítico', 'Mythic'), cls: 'tag tag-amber', xp: 1000 },
      };
      const inProgressCount = titleState.items.filter((i) => !i.unlocked && (i.pct || 0) > 0).length;
      const collectionPct = totalAchievements > 0 ? Math.round((unlockedCount / totalAchievements) * 100) : 0;
      const gamerScore = unlockedCount * 150;
      const collectorRank =
        collectionPct >= 90
          ? t('Gran Maestro Platino', 'Platinum Grandmaster')
          : collectionPct >= 60
            ? t('Cazador de Élite', 'Elite Trophy Hunter')
            : collectionPct >= 30
              ? t('Coleccionista Veterano', 'Veteran Collector')
              : t('Explorador de Trofeos', 'Trophy Seeker');

      const tierCounts = ['mythic', 'epic', 'rare', 'common'].map((tierKey) => {
        const subset = titleState.items.filter((i) => (i.tier || 'common') === tierKey);
        const un = subset.filter((i) => i.unlocked).length;
        return {
          key: tierKey,
          meta: TIER_META[tierKey],
          unlocked: un,
          total: subset.length,
        };
      });

      const nextSpotlightItem =
        [...titleState.items]
          .filter((i) => !i.unlocked)
          .sort((a, b) => (b.pct || 0) - (a.pct || 0))[0] || null;

      const filteredItems = titleState.items.filter((item) => {
        if (logrosFilter === 'unlocked') return item.unlocked;
        if (logrosFilter === 'progress') return !item.unlocked && (item.pct || 0) > 0;
        if (logrosFilter === 'locked') return !item.unlocked;
        return true;
      });

      const summaryCard = h(
        'div',
        { class: 'profile-logros-summary-card is-game-trophy-hdr' },
        h(
          'div',
          { class: 'profile-logros-summary-top' },
          h(
            'div',
            { class: 'profile-logros-summary-left' },
            medalSvg(titleState.equippedItem?.id || 'apex_polymath', 42, {
              unlocked: unlockedCount > 0,
              tone: titleState.equippedItem?.tone || 'gold',
            }),
            h(
              'div',
              { class: 'profile-logros-rank-copy' },
              h('span', { class: 'profile-logros-rank-eyebrow mono' }, collectorRank),
              h('strong', { class: 'profile-logros-title-lg' }, t('Sala de Trofeos & Logros', 'Trophy Hall & Achievements')),
              h(
                'div',
                { class: 'profile-logros-sub' },
                t(`${unlockedCount} de ${totalAchievements} desbloqueados (${collectionPct}%) · ${inProgressCount} en progreso`, `${unlockedCount} of ${totalAchievements} unlocked (${collectionPct}%) · ${inProgressCount} in progress`)
              )
            )
          ),
          h(
            'div',
            { class: 'profile-logros-gamerscore' },
            h('span', { class: 'mono profile-logros-pts-lbl' }, 'GAMERSCORE'),
            h('strong', { class: 'mono profile-logros-pts-val aegis-count-up' }, `${gamerScore} PTS`)
          )
        ),
        h(
          'div',
          { class: 'profile-logros-summary-meter' },
          h('div', { class: 'title-badge-progress-track', style: { height: '8px' } }, h('div', { class: 'title-badge-progress-fill', style: { width: `${collectionPct}%` } })),
          h('span', { class: 'mono', style: { fontSize: '12px', fontWeight: '800', color: 'var(--accent-cyan)' } }, `${collectionPct}%`)
        ),
        h(
          'div',
          { class: 'logros-rarity-strip' },
          ...tierCounts.map((tc) =>
            h(
              'div',
              { class: `logros-rarity-pill tier-${tc.key}` },
              h('span', { class: 'logros-rarity-dot', 'aria-hidden': 'true' }),
              h('span', { class: 'logros-rarity-name' }, tc.meta.label),
              h('strong', { class: 'mono' }, `${tc.unlocked}/${tc.total}`)
            )
          )
        )
      );

      const nextSpotlightBanner = nextSpotlightItem
        ? h(
            'div',
            { class: `logros-next-spotlight tier-${nextSpotlightItem.tier || 'common'}`, 'data-next-trophy-spotlight': nextSpotlightItem.id },
            medalSvg(nextSpotlightItem.id, 34, { unlocked: false, tone: nextSpotlightItem.tone || 'cyan' }),
            h(
              'div',
              { class: 'logros-next-spotlight-body' },
              h(
                'div',
                { class: 'logros-next-spotlight-head' },
                h('span', { class: 'mono logros-next-eyebrow' }, t('PRÓXIMO LOGRO EN MIRA', 'NEXT TROPHY TARGET')),
                h('span', { class: 'title-badge-xp mono' }, `+${(TIER_META[nextSpotlightItem.tier || 'common'] || TIER_META.common).xp} XP`)
              ),
              h('strong', { class: 'logros-next-title' }, nextSpotlightItem.title),
              h('span', { class: 'logros-next-req' }, nextSpotlightItem.requirementText),
              h(
                'div',
                { class: 'logros-next-bar-wrap' },
                h(
                  'div',
                  { class: 'title-badge-progress-track', style: { height: '6px' } },
                  h('div', { class: 'title-badge-progress-fill', style: { width: `${Math.min(100, Math.round(nextSpotlightItem.pct || 0))}%` } })
                ),
                h('span', { class: 'mono', style: { fontSize: '11px', fontWeight: '700' } }, `${Math.min(100, Math.round(nextSpotlightItem.pct || 0))}%`)
              )
            )
          )
        : null;

      const filterBar = h(
        'div',
        { class: 'profile-logros-toolbar' },
        h(
          'div',
          { class: 'seg-group' },
          ...[
            { id: 'all', label: t(`Todos (${totalAchievements})`, `All (${totalAchievements})`) },
            { id: 'unlocked', label: t(`Desbloqueados (${unlockedCount})`, `Unlocked (${unlockedCount})`) },
            { id: 'progress', label: t(`En progreso (${inProgressCount})`, `In progress (${inProgressCount})`) },
            { id: 'locked', label: t(`Pendientes (${Math.max(0, totalAchievements - unlockedCount)})`, `Locked (${Math.max(0, totalAchievements - unlockedCount)})`) },
          ].map((f) =>
            h(
              'button',
              {
                type: 'button',
                class: `seg-btn${logrosFilter === f.id ? ' active' : ''}`,
                onClick: () => {
                  logrosFilter = f.id;
                  render();
                },
              },
              f.label
            )
          )
        )
      );

      const cards = filteredItems.length
        ? filteredItems.map((item) => {
            const pct = Math.min(100, Math.round(((item.current || 0) / Math.max(1, item.target || 1)) * 100));
            const tierMeta = TIER_META[item.tier || 'common'] || TIER_META.common;
            return h(
              'div',
              {
                class: `title-badge-card tier-${item.tier || 'common'} ${item.unlocked ? 'unlocked' : 'locked'} ${item.equipped ? 'equipped' : ''}`,
                'data-achievement-id': item.id,
              },
              h(
                'div',
                { class: 'title-badge-head' },
                h('div', { class: `profile-medal-slot ${item.unlocked ? 'is-unlocked' : 'is-locked'}` }, medalSvg(item.id, 32, { unlocked: item.unlocked, tone: item.tone || 'cyan' })),
                h(
                  'div',
                  { class: 'title-badge-meta' },
                  h('span', { class: 'title-badge-name' }, item.title),
                  h(
                    'div',
                    { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
                    h('span', { class: 'title-badge-cat' }, item.category),
                    h('span', { class: tierMeta.cls, style: { fontSize: '9.5px', padding: '1px 6px' } }, tierMeta.label),
                    h('span', { class: 'title-badge-xp mono' }, `+${tierMeta.xp} XP`)
                  )
                ),
                item.equipped
                  ? h('span', { class: 'tag tag-amber', style: { fontSize: '10px' } }, t('Equipada', 'Equipped'))
                  : item.unlocked
                    ? h('span', { class: 'tag tag-emerald', style: { fontSize: '10px' } }, t('Obtenida', 'Unlocked'))
                    : h('span', { class: 'tag', style: { fontSize: '10px' } }, iconSvg('lock', 10), ' ', t('Bloqueada', 'Locked'))
              ),
              h('p', { class: 'title-badge-desc' }, item.desc),
              h(
                'div',
                { class: 'title-badge-progress' },
                h('div', { class: 'title-badge-progress-track' }, h('div', { class: 'title-badge-progress-fill', style: { width: `${pct}%` } })),
                h('span', { class: 'title-badge-req' }, `${item.requirementText} · ${pct}%`)
              ),
              item.unlocked && !item.equipped
                ? h(
                    'div',
                    { class: 'title-badge-foot' },
                    h(
                      'button',
                      {
                        type: 'button',
                        class: 'btn btn-sm btn-primary title-equip-btn',
                        onClick: async () => {
                          try {
                            await dispatchAction('operator.update', {
                              name: op.name || 'Operador',
                              rank: item.title,
                              equipped_title_id: item.id,
                              avatar_code: op.avatar_code || PLAYER_EMBLEMS[0].id,
                              avatar_data_url: op.avatar_data_url || '',
                              banner_data_url: op.banner_data_url || '',
                              avatar_crop: FIXED_MEDIA_CROP,
                              banner_crop: FIXED_MEDIA_CROP,
                              daily_goal: op.streak?.daily_goal || 2,
                            });
                            showToast(t(`Logro equipado: ${item.title}`, `Equipped: ${item.title}`), 'success', 1800);
                            render();
                          } catch (err) {
                            showToast(err?.message || t('No se pudo equipar el logro.', 'Could not equip achievement.'), 'error');
                          }
                        },
                      },
                      t('Equipar insignia', 'Equip badge')
                    )
                  )
                : null
            );
          })
        : [h('div', { class: 'empty-state' }, h('p', null, t('No hay logros en esta vista todavía.', 'No achievements in this filter yet.')))];

      modalRoot.appendChild(
        h(
          'section',
          { class: 'profile-logros-section', 'data-profile-logros-section': '1' },
          summaryCard,
          nextSpotlightBanner,
          filterBar,
          h('div', { class: 'title-gallery-grid' }, ...cards)
        )
      );
    } else if (activeTab === 'friends') {
      if (!friendsLoaded && store._friendsBundleCache && Date.now() - (store._friendsBundleTs || 0) < 25000) {
        friendsState = store._friendsBundleCache.friends_state || friendsState;
        friendsSharedDocs = Array.isArray(store._friendsBundleCache.shared_docs) ? store._friendsBundleCache.shared_docs : [];
        friendsLoaded = true;
      }
      const refreshFriendsData = async (force = false) => {
        if (!cloudUser || friendsLoading || (friendsLoaded && !force)) return;
        friendsLoading = true;
        friendsError = '';
        render();
        try {
          const bundle = await dispatchAction('cloud.friends.bundle', { force }, { recordUndo: false });
          friendsState = bundle?.friends_state || {
            my_code: cloudUser?.friend_code || '',
            friends: [],
            incoming_requests: [],
            outgoing_requests: [],
          };
          friendsSharedDocs = Array.isArray(bundle?.shared_docs) ? bundle.shared_docs : [];
          store._friendsBundleCache = { friends_state: friendsState, shared_docs: friendsSharedDocs };
          store._friendsBundleTs = Date.now();
          friendsLoaded = true;
        } catch (err) {
          friendsError = err?.message || t('No se pudieron cargar tus amigos desde Supabase.', 'Could not load friends from Supabase.');
        } finally {
          friendsLoading = false;
          render();
        }
      };

      if (cloudUser && !friendsLoaded && !friendsLoading && !friendsError) {
        queueMicrotask(() => {
          refreshFriendsData(false);
        });
      }

      if (!cloudUser) {
        modalRoot.appendChild(
          h(
            'section',
            { class: 'profile-account-section', 'data-profile-friends-section': 'signed-out' },
            h(
              'div',
              { class: 'profile-account-card' },
              h('h3', { style: { margin: '0 0 6px', fontSize: '15px', color: 'var(--text-primary)' } }, t('Red de Amigos y Colaboración en Vivo', 'Friends Network & Live Collaboration')),
              h('p', { style: { margin: '0 0 12px', fontSize: '12.5px', color: 'var(--text-secondary)', lineHeight: '1.5' } }, t('Inicia sesión en Supabase para obtener tu código #APEX-XXXX, agregar amigos por código o correo y compartir documentos .strata en vivo.', 'Sign in to Supabase to get your #APEX-XXXX code, add friends by code or email, and share live .strata documents.')),
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-primary btn-sm',
                  onClick: () => {
                    closeModal();
                    if (typeof window.__aegisOpenSettings === 'function') {
                      window.__aegisOpenSettings({ section: 'account' });
                    }
                  },
                },
                iconSvg('shield', 13),
                h('span', null, t('Ir a Cuenta y Nube', 'Go to Account & Cloud'))
              )
            )
          )
        );
      } else {
        const myCode = String(friendsState?.my_code || cloudUser?.friend_code || '#APEX-0000').replace(/^#?AEGIS-/i, '#APEX-');
        const friendsList = Array.isArray(friendsState?.friends) ? friendsState.friends : [];
        const incomingList = Array.isArray(friendsState?.incoming_requests) ? friendsState.incoming_requests : [];
        const outgoingList = Array.isArray(friendsState?.outgoing_requests) ? friendsState.outgoing_requests : [];

        const inSearch = h('input', {
          type: 'text',
          class: 'form-input',
          'data-friends-search-input': '1',
          placeholder: t('Código #APEX-XXXX o correo de tu amigo', '#APEX-XXXX code or friend email'),
          value: friendsSearch,
          onInput: (e) => {
            friendsSearch = e.target.value;
          },
        });

        const sendFriendReq = async (btnEl) => {
          const query = inSearch.value.trim();
          if (!query) {
            showToast(t('Escribe un código #APEX-XXXX o un correo válido.', 'Enter an #APEX-XXXX code or email.'), 'error');
            inSearch.focus();
            return;
          }
          if (btnEl) btnEl.disabled = true;
          try {
            const res = await dispatchAction('cloud.friends.request', { query }, { recordUndo: false });
            friendsState = res?.friends_state || friendsState;
            friendsSearch = '';
            showToast(t('Solicitud de amistad enviada.', 'Friend request sent.'), 'success', 2400);
            render();
          } catch (err) {
            showToast(err?.message || t('No se pudo enviar la solicitud.', 'Could not send request.'), 'error');
          } finally {
            if (btnEl) btnEl.disabled = false;
          }
        };

        const inShareTitle = h('input', {
          type: 'text',
          class: 'form-input',
          'data-friends-share-title': '1',
          placeholder: t('Título del documento .strata', '.strata document title'),
          value: shareTitleDraft,
          onInput: (e) => {
            shareTitleDraft = e.target.value;
          },
        });
        const inShareBody = h('input', {
          type: 'text',
          class: 'form-input',
          'data-friends-share-body': '1',
          placeholder: t('Nota inicial opcional para compartir (o abre Strata)', 'Optional initial note to share (or open Strata)'),
          value: shareBodyDraft,
          onInput: (e) => {
            shareBodyDraft = e.target.value;
          },
        });

        modalRoot.appendChild(
          h(
            'section',
            { class: 'profile-account-section', 'data-profile-friends-section': 'signed-in' },
            h(
              'div',
              { class: 'profile-account-card', style: { marginBottom: '12px' } },
              h(
                'div',
                { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' } },
                h(
                  'div',
                  null,
                  h('div', { style: { fontSize: '12px', color: 'var(--text-secondary)' } }, t('Tu código único de amigo', 'Your unique friend code')),
                  h('strong', { 'data-friends-my-code': myCode, style: { fontSize: '18px', letterSpacing: '0.06em', color: 'var(--accent)' } }, myCode)
                ),
                h(
                  'div',
                  { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
                  h(
                    'button',
                    {
                      type: 'button',
                      class: 'btn btn-sm',
                      onClick: async () => {
                        try {
                          await navigator.clipboard?.writeText(myCode);
                          showToast(t(`Código ${myCode} copiado.`, `Code ${myCode} copied.`), 'success', 1800);
                        } catch {
                          showToast(myCode, 'info', 2200);
                        }
                      },
                    },
                    t('Copiar código', 'Copy code')
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      class: 'btn btn-sm',
                      onClick: () => {
                        friendsError = '';
                        refreshFriendsData(true);
                      },
                    },
                    friendsLoading ? t('Actualizando...', 'Refreshing...') : t('Actualizar', 'Refresh')
                  )
                )
              ),
              h(
                'div',
                { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '12px', alignItems: 'center' } },
                h('div', { style: { flex: '1 1 240px' } }, inSearch),
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'btn btn-primary btn-sm',
                    'data-friends-send-btn': '1',
                    onClick: (e) => sendFriendReq(e.currentTarget),
                  },
                  t('Enviar solicitud', 'Send Request')
                )
              ),
              friendsError
                ? h(
                    'div',
                    { style: { marginTop: '8px', fontSize: '12px', color: '#fca5a5' } },
                    friendsError
                  )
                : null
            ),
            incomingList.length > 0 || outgoingList.length > 0
              ? h(
                  'div',
                  { class: 'profile-account-card', style: { marginBottom: '12px' } },
                  h('h4', { style: { margin: '0 0 8px', fontSize: '13.5px', color: 'var(--text-primary)' } }, t('Solicitudes pendientes', 'Pending requests')),
                  ...incomingList.map((req) =>
                    h(
                      'div',
                      { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', padding: '6px 0', borderBottom: '1px solid var(--border-subtle)', flexWrap: 'wrap' } },
                      h('span', { style: { fontSize: '12.5px', color: 'var(--text-primary)' } }, `${req.display_name || req.email || 'Operador'} (${req.friend_code || ''})`),
                      h(
                        'div',
                        { style: { display: 'flex', gap: '6px' } },
                        h(
                          'button',
                          {
                            type: 'button',
                            class: 'btn btn-primary btn-sm',
                            'data-friends-accept-btn': req.id,
                            onClick: async () => {
                              try {
                                const res = await dispatchAction('cloud.friends.accept', { target_id: req.id }, { recordUndo: false });
                                friendsState = res?.friends_state || friendsState;
                                showToast(t('Solicitud aceptada.', 'Friend added.'), 'success', 2000);
                                render();
                              } catch (err) {
                                showToast(err?.message || t('Error al aceptar solicitud.', 'Could not accept request.'), 'error');
                              }
                            },
                          },
                          t('Aceptar', 'Accept')
                        ),
                        h(
                          'button',
                          {
                            type: 'button',
                            class: 'btn btn-danger btn-sm',
                            onClick: async () => {
                              try {
                                const res = await dispatchAction('cloud.friends.remove', { target_id: req.id }, { recordUndo: false });
                                friendsState = res?.friends_state || friendsState;
                                render();
                              } catch (err) {
                                showToast(err?.message || t('No se pudo rechazar.', 'Could not decline.'), 'error');
                              }
                            },
                          },
                          t('Rechazar', 'Decline')
                        )
                      )
                    )
                  ),
                  ...outgoingList.map((req) =>
                    h(
                      'div',
                      { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', padding: '6px 0', fontSize: '12px', color: 'var(--text-secondary)' } },
                      h('span', null, `${t('Enviada a', 'Sent to')} ${req.display_name || req.email || req.friend_code || req.id}`),
                      h('span', { class: 'tag' }, t('Pendiente', 'Pending'))
                    )
                  )
                )
              : null,
            h(
              'div',
              { class: 'profile-account-card', style: { marginBottom: '12px' } },
              h(
                'div',
                { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap', marginBottom: '8px' } },
                h('h4', { style: { margin: '0', fontSize: '13.5px', color: 'var(--text-primary)' } }, `${t('Amigos conectados', 'Friends')} (${friendsList.length})`),
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'btn btn-sm',
                    onClick: () => {
                      closeModal();
                      dispatchAction('app.open_sub_app', { id: 'strata' }, { recordUndo: false });
                    },
                  },
                  t('Abrir Strata para colaborar', 'Open Strata to collaborate')
                )
              ),
              friendsList.length > 0
                ? h(
                    'div',
                    { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '8px', marginBottom: '10px' } },
                    inShareTitle,
                    inShareBody
                  )
                : null,
              friendsList.length === 0
                ? h('p', { style: { margin: '4px 0 0', fontSize: '12px', color: 'var(--text-secondary)' } }, t('Aún no tienes amigos en tu lista. Comparte tu código o agrega a alguien arriba.', 'No friends added yet. Share your code or add someone above.'))
                : h(
                    'div',
                    { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
                    ...friendsList.map((fr) => {
                      const chosenMode = friendShareModes[fr.id] || 'read_only';
                      const modeSel = h(
                        'select',
                        {
                          class: 'form-input',
                          style: { width: 'auto', minWidth: '130px', padding: '4px 8px', fontSize: '12px' },
                          'data-friend-share-mode': fr.id,
                          value: chosenMode,
                          onChange: (e) => {
                            friendShareModes[fr.id] = e.target.value;
                          },
                        },
                        h('option', { value: 'read_only' }, t('Solo lectura', 'Read only')),
                        h('option', { value: 'edit' }, t('Edición en vivo', 'Live edit'))
                      );
                      return h(
                        'div',
                        { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', padding: '8px', borderRadius: '8px', border: '1px solid var(--border-subtle)', flexWrap: 'wrap' } },
                        h(
                          'div',
                          null,
                          h('strong', { style: { fontSize: '13px', color: 'var(--text-primary)' } }, fr.display_name || fr.email || 'Amigo'),
                          h('div', { style: { fontSize: '11.5px', color: 'var(--text-secondary)' } }, `${fr.friend_code || ''} · Nivel ${fr.level ?? 0}`)
                        ),
                        h(
                          'div',
                          { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
                          modeSel,
                          h(
                            'button',
                            {
                              type: 'button',
                              class: 'btn btn-primary btn-sm',
                              'data-friend-share-btn': fr.id,
                              onClick: async (e) => {
                                const btn = e.currentTarget;
                                btn.disabled = true;
                                try {
                                  const titleText = inShareTitle.value.trim() || 'Documento compartido Apex';
                                  const bodyText = inShareBody.value.trim() || `Documento colaborativo compartido desde Apex por ${cloudUser.name || cloudUser.email}.`;
                                  const res = await dispatchAction(
                                    'cloud.strata.share_friend',
                                    {
                                      friend_id: fr.id,
                                      access_mode: modeSel.value === 'edit' ? 'edit' : 'read_only',
                                      title: titleText,
                                      doc_payload: {
                                        version: 1,
                                        plain_text: bodyText,
                                        document: {
                                          title: titleText,
                                          sheets: [
                                            {
                                              id: 'sheet-1',
                                              name: 'Hoja 1',
                                              pages: [`<p>${escHtmlText(bodyText)}</p>`],
                                            },
                                          ],
                                        },
                                      },
                                    },
                                    { recordUndo: false }
                                  );
                                  friendsSharedDocs = Array.isArray(res?.shared_docs) ? res.shared_docs : friendsSharedDocs;
                                  showToast(t(`Compartido con ${fr.display_name || fr.friend_code}.`, `Shared with ${fr.display_name || fr.friend_code}.`), 'success', 2400);
                                  render();
                                } catch (err) {
                                  showToast(err?.message || t('Error al compartir documento.', 'Share failed.'), 'error');
                                } finally {
                                  btn.disabled = false;
                                }
                              },
                            },
                            t('Compartir .strata', 'Share .strata')
                          ),
                          h(
                            'button',
                            {
                              type: 'button',
                              class: 'btn btn-danger btn-sm',
                              onClick: async () => {
                                try {
                                  const res = await dispatchAction('cloud.friends.remove', { target_id: fr.id }, { recordUndo: false });
                                  friendsState = res?.friends_state || friendsState;
                                  showToast(t('Amigo eliminado.', 'Friend removed.'), 'info', 1800);
                                  render();
                                } catch (err) {
                                  showToast(err?.message || t('No se pudo eliminar.', 'Could not remove friend.'), 'error');
                                }
                              },
                            },
                            t('Quitar', 'Remove')
                          )
                        )
                      );
                    })
                  )
            ),
            h(
              'div',
              { class: 'profile-account-card' },
              h('h4', { style: { margin: '0 0 8px', fontSize: '13.5px', color: 'var(--text-primary)' } }, t('Documentos .strata compartidos', 'Shared .strata documents')),
              friendsSharedDocs.length === 0
                ? h('p', { style: { margin: '0', fontSize: '12px', color: 'var(--text-secondary)' } }, t('No hay documentos compartidos todavía.', 'No shared documents yet.'))
                : h(
                    'div',
                    { style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
                    ...friendsSharedDocs.map((doc) =>
                      h(
                        'div',
                        { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', padding: '6px 8px', borderRadius: '8px', border: '1px solid var(--border-subtle)', flexWrap: 'wrap' } },
                        h(
                          'div',
                          null,
                          h('strong', { style: { fontSize: '12.5px', color: 'var(--text-primary)' } }, doc.title || 'Documento Strata'),
                          h('div', { style: { fontSize: '11px', color: 'var(--text-secondary)' } }, `${doc.access_mode === 'edit' ? t('Edición en vivo', 'Live edit') : t('Solo lectura', 'Read only')} · rev ${doc.revision || 1} · ${doc.id}`)
                        ),
                        h(
                          'button',
                          {
                            type: 'button',
                            class: 'btn btn-sm',
                            onClick: () => {
                              closeModal();
                              dispatchAction('app.open_sub_app', { id: 'strata' }, { recordUndo: false });
                            },
                          },
                          t('Abrir Strata', 'Open Strata')
                        )
                      )
                    )
                  )
            )
          )
        );
      }
    } else {
      // ── Sección Cuenta Global (Supabase Unificado) ─────────────────────
      const cloudTier = cloud.plan_tier || cloud.plan || cloudUser?.plan_tier || 'free';
      const cloudLevel = Number(cloud.level ?? cloudUser?.level ?? 0);
      const cloudXp = Number(cloud.xp ?? cloudUser?.xp ?? 0);
      const cloudAch = Number(cloud.achievements_count ?? cloudUser?.achievements_count ?? 0);
      modalRoot.appendChild(
        h(
          'section',
          { class: 'profile-account-section' },
          h(
            'div',
            { class: 'profile-account-card' },
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' } },
              h(
                'div',
                { style: { display: 'flex', alignItems: 'center', gap: '10px' } },
                iconSvg('shield', 22),
                h(
                  'div',
                  null,
                  h('strong', { style: { fontSize: '14px', color: 'var(--text-primary)' } }, cloudUser ? cloudUser.name : t('Espacio Local sin Sesión', 'Local Workspace (Signed Out)')),
                  h('div', { style: { fontSize: '12px', color: 'var(--text-secondary)' } }, cloudUser ? `${cloudUser.email} · Nivel ${cloudLevel} · ${cloudXp} XP · ${cloudAch} logros` : t('Inicia sesión con tu cuenta global de Apex + Strata para aislar progreso desde Nivel 0.', 'Sign in with your global AEGIS + Strata account to isolate progression from Level 0.'))
                )
              ),
              h('span', { class: `tag ${cloudTier === 'pro' || cloud.pro ? 'tag-amber' : 'tag-cyan'}` }, cloudTier === 'pro' || cloud.pro ? 'Plan Pro (Servidor)' : 'Plan Free')
            ),
            h(
              'div',
              { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '12px' } },
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-primary btn-sm',
                  onClick: () => {
                    closeModal();
                    if (typeof window.__aegisOpenSettings === 'function') {
                      window.__aegisOpenSettings({ section: 'account' });
                    }
                  },
                },
                iconSvg('sliders', 13),
                h('span', null, cloudUser ? t('Gestionar Cuenta y Sincronización', 'Manage Account & Cloud Sync') : t('Iniciar Sesión / Crear Cuenta', 'Sign In / Create Account'))
              )
            )
          )
        )
      );
    }
  };

  render();

  openModal({
    title: term(t('Perfil y Logros', 'Profile & Achievements'), t('Perfil, Estadísticas y Logros', 'Profile, Stats & Achievements')),
    wide: true,
    width: '860px',
    dialogClass: 'profile-modal-dialog',
    body: modalRoot,
    footer: [
      h('button', { type: 'button', class: 'btn', onClick: () => closeModal() }, t('Cerrar', 'Close')),
    ],
  });
}
