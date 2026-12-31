/**
 * AEGIS // TERMINAL — Cliente seguro QWebChannel con timeouts y respuestas uniformes.
 */

let _bridgeObj = null;
let _readyPromise = null;
let _mediaBaseUrl = '';
let _marketSignalBound = false;
let _marketReqSeq = 0;
const _pendingMarketReqs = new Map();

export function setMediaBaseUrl(baseUrl) {
  if (typeof baseUrl === 'string' && baseUrl.trim()) {
    _mediaBaseUrl = baseUrl.trim().replace(/\/+$/, '');
  }
}

function _captureMediaBaseFromFileUrl(fileUrl, relPath) {
  if (typeof fileUrl !== 'string' || typeof relPath !== 'string') return;
  const cleanRel = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
  const idxMedia = cleanRel.indexOf('media/');
  if (idxMedia < 0 || cleanRel.includes('..')) return;
  const filename = cleanRel.slice(idxMedia + 'media/'.length);
  const idx = fileUrl.lastIndexOf('/' + filename);
  if (idx > 0) {
    _mediaBaseUrl = fileUrl.slice(0, idx);
  }
}

/**
 * Resuelve una ruta relativa ("data/media/<archivo>") o URI local segura a URL cargable por WebEngine.
 * Rechaza esquemas remotos y path traversal.
 */
export function resolveMediaSrc(relPath) {
  const raw = typeof relPath === 'string' ? relPath.trim() : '';
  if (!raw) return '';
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(raw)) return raw;
  const normalized = raw.replace(/\\/g, '/');
  if (normalized.includes('..')) return '';
  const schemeMatch = /^([a-z][a-z0-9+.-]*):/i.exec(normalized);
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase();
    if (scheme === 'file') {
      return (normalized.includes('/data/media/') || normalized.includes('/media/')) ? normalized : '';
    }
    return '';
  }
  const clean = normalized.replace(/^\/+/, '');
  if (!clean.startsWith('data/media/')) return '';
  const tail = clean.slice('data/media/'.length);
  if (!tail || tail.includes('/')) return '';
  if (_mediaBaseUrl) {
    return `${_mediaBaseUrl}/${encodeURIComponent(tail)}`;
  }
  return `../${clean}`;
}

export class BridgeError extends Error {
  constructor(code, message) {
    super(message || 'Error de comunicación local.');
    this.name = 'BridgeError';
    this.code = code || 'BRIDGE_ERROR';
  }
}

export function initBridgeClient(timeoutMs = 8000) {
  if (_readyPromise) return _readyPromise;

  _readyPromise = new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(new BridgeError('CHANNEL_TIMEOUT', 'Tiempo agotado al conectar QWebChannel.'));
    }, timeoutMs);

    if (typeof window.QWebChannel === 'undefined' || !window.qt || !window.qt.webChannelTransport) {
      window.clearTimeout(timer);
      reject(new BridgeError('CHANNEL_UNAVAILABLE', 'Transporte nativo QWebChannel no disponible.'));
      return;
    }

    new window.QWebChannel(window.qt.webChannelTransport, (channel) => {
      window.clearTimeout(timer);
      if (!channel || !channel.objects || !channel.objects.bridge) {
        reject(new BridgeError('BRIDGE_MISSING', 'Objeto bridge no registrado en el canal.'));
        return;
      }
      _bridgeObj = channel.objects.bridge;
      resolve(_bridgeObj);
    });
  });

  return _readyPromise;
}

function invokeSlot(slotInvoker, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer =
      timeoutMs > 0
        ? window.setTimeout(() => {
            if (!settled) {
              settled = true;
              reject(new BridgeError('CALL_TIMEOUT', 'La operación local superó el tiempo límite.'));
            }
          }, timeoutMs)
        : null;

    try {
      slotInvoker((rawJson) => {
        if (settled) return;
        settled = true;
        if (timer !== null) window.clearTimeout(timer);
        try {
          const parsed = JSON.parse(rawJson);
          if (parsed && parsed.ok === true) {
            resolve(parsed.data);
          } else {
            const err = (parsed && parsed.error) || {};
            reject(new BridgeError(err.code || 'BACKEND_ERROR', err.message || 'Operación rechazada.'));
          }
        } catch (_err) {
          reject(new BridgeError('PARSE_ERROR', 'Respuesta malformada del backend.'));
        }
      });
    } catch (_err) {
      if (!settled) {
        settled = true;
        if (timer !== null) window.clearTimeout(timer);
        reject(new BridgeError('INVOKE_ERROR', 'Fallo al invocar el canal nativo.'));
      }
    }
  });
}

export async function callBootstrap() {
  const b = await initBridgeClient();
  const data = await invokeSlot((cb) => b.bootstrap(cb), 10000);
  const mediaUrl = data?.paths?.media_base_url || data?.config?.media_base_url || '';
  if (mediaUrl) setMediaBaseUrl(mediaUrl);
  return data;
}

export async function callDispatch(action, payload = {}, timeoutMs = 12000) {
  const b = await initBridgeClient();
  const serialized = JSON.stringify(payload || {});
  return invokeSlot((cb) => b.dispatch(String(action), serialized, cb), timeoutMs);
}

export async function callWindow(action) {
  const b = await initBridgeClient();
  return invokeSlot((cb) => b.window_action(String(action), cb), 4000);
}

export async function callDialog(action) {
  const b = await initBridgeClient();
  // Sin timeout corto porque el usuario interactúa con QFileDialog nativo
  return invokeSlot((cb) => b.dialog_action(String(action), cb), 0);
}

export async function callDeleteBackup(filename) {
  const b = await initBridgeClient();
  return invokeSlot((cb) => b.delete_backup(String(filename), cb), 8000);
}

export async function callPruneBackups(keepLatest = 5) {
  const b = await initBridgeClient();
  return invokeSlot((cb) => b.prune_backups(Number(keepLatest), cb), 8000);
}

export async function callToggleFullscreen() {
  const b = await initBridgeClient();
  return invokeSlot((cb) => b.toggle_fullscreen(cb), 4000);
}

/**
 * Copia texto al portapapeles nativo (QApplication.clipboard) con limpieza condicional
 * a los 45s cuando `sensitive = true` (alias/CBU, teléfono, claves de recuperación).
 */
export async function callCopyToClipboard(text, sensitive = false) {
  const cleanText = String(text ?? '');
  try {
    const b = await initBridgeClient();
    if (b && typeof b.copy_to_clipboard === 'function') {
      return await invokeSlot((cb) => b.copy_to_clipboard(cleanText, Boolean(sensitive), cb), 5000);
    }
    return await callDispatch('clipboard.copy', { text: cleanText, sensitive: Boolean(sensitive) }, 5000);
  } catch (_err) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(cleanText);
      return { copied: true, sensitive: Boolean(sensitive), auto_clear_seconds: 0 };
    }
    throw _err;
  }
}

export async function callCopyImageToClipboard(dataUrl) {
  const b = await initBridgeClient();
  if (b && typeof b.copy_image_to_clipboard === 'function') {
    return await invokeSlot((cb) => b.copy_image_to_clipboard(String(dataUrl || ''), cb), 8000);
  }
  throw new Error('copy_image_to_clipboard no disponible.');
}

export async function callSaveImageFile(dataUrl, suggestedName = 'apex_resumen.png') {
  const b = await initBridgeClient();
  if (b && typeof b.save_image_file === 'function') {
    return await invokeSlot((cb) => b.save_image_file(String(dataUrl || ''), String(suggestedName || 'apex_resumen.png'), cb), 30000);
  }
  throw new Error('save_image_file no disponible.');
}

/**
 * Sincroniza el color de fondo nativo de Qt/WebEngine con el tema activo
 * para evitar flashes negros durante render o redimensionado.
 */
export async function callSetWindowTheme(themeId = 'theme-obsidian') {
  try {
    const b = await initBridgeClient();
    if (!b || typeof b.set_window_theme !== 'function') {
      return null;
    }
    return await invokeSlot((cb) => b.set_window_theme(String(themeId || 'theme-obsidian'), cb), 3000);
  } catch (_err) {
    return null;
  }
}

export async function callDeleteBackupsBatch(filenames) {
  const b = await initBridgeClient();
  const list = Array.isArray(filenames) ? filenames.map((f) => String(f)) : [];
  const serialized = JSON.stringify({ filenames: list });
  return invokeSlot((cb) => b.delete_backups_batch(serialized, cb), 8000);
}

/**
 * Abre QFileDialog nativo en Python y copia la imagen/GIF elegida a data/media/<uuid>.<ext>.
 * Retorna { cancelled, kind, rel_path, file_url, mime, size_bytes }.
 */
export async function callPickAndSaveMedia(kind = 'general') {
  const b = await initBridgeClient();
  const res = await invokeSlot((cb) => b.pick_and_save_media(String(kind || 'general'), cb), 0);
  _captureMediaBaseFromFileUrl(res?.file_url, res?.rel_path);
  return res;
}

export async function callPickStockAttachment(itemId = '') {
  const b = await initBridgeClient();
  return invokeSlot((cb) => b.pick_stock_attachment(String(itemId || ''), cb), 0);
}

export async function callOpenStockAttachment(relPath = '') {
  const b = await initBridgeClient();
  return invokeSlot((cb) => b.open_stock_attachment(String(relPath || ''), cb), 10000);
}

export async function callPickBankStatementFile() {
  const b = await initBridgeClient();
  if (!b || typeof b.pick_bank_statement_file !== 'function') {
    throw new Error('pick_bank_statement_file no disponible.');
  }
  return invokeSlot((cb) => b.pick_bank_statement_file(cb), 0);
}

export async function callPickVaultDocFile() {
  const b = await initBridgeClient();
  if (!b || typeof b.pick_vault_doc_file !== 'function') {
    throw new Error('pick_vault_doc_file no disponible.');
  }
  return invokeSlot((cb) => b.pick_vault_doc_file(cb), 0);
}

export async function callOpenVaultDocFile(relPath = '') {
  const b = await initBridgeClient();
  if (!b || typeof b.open_vault_doc_file !== 'function') {
    throw new Error('open_vault_doc_file no disponible.');
  }
  return invokeSlot((cb) => b.open_vault_doc_file(String(relPath || ''), cb), 10000);
}

/**
 * Fallback para drag-and-drop: guarda imagen/GIF (hasta 50MB) en data/media/<uuid>.<ext>.
 * payload: { kind?: string, data_url?: string, data_base64?: string }
 */
export async function callSaveMediaFile(payload = {}) {
  const b = await initBridgeClient();
  const serialized = JSON.stringify(payload || {});
  const res = await invokeSlot((cb) => b.save_media_file(serialized, cb), 30000);
  _captureMediaBaseFromFileUrl(res?.file_url, res?.rel_path);
  return res;
}

/**
 * Lee una imagen ya guardada en data/media/ como data:image/* seguro para el recortador Canvas sin taint CORS.
 */
export async function callReadMediaCropDataUrl(relOrUrl) {
  const b = await initBridgeClient();
  if (!b || typeof b.read_media_crop_data_url !== 'function') {
    return { crop_data_url: '' };
  }
  return invokeSlot((cb) => b.read_media_crop_data_url(String(relOrUrl || ''), cb), 10000);
}

/**
 * Motor de mercado en tiempo real + Wikipedia vía Python urllib con caché offline persistente.
 * Usa fetch_market_data_async cuando está disponible para no bloquear el hilo GUI de Qt.
 * query: { kind: 'dollars'|'inflation'|'arg_cedears'|'arg_stocks'|'arg_bonds'|'usa_stocks'|'yahoo'|'crypto'|'wikipedia', ... }
 */
function _ensureMarketSignalBound(b) {
  if (_marketSignalBound || !b || !b.marketDataResult || typeof b.marketDataResult.connect !== 'function') {
    return;
  }
  _marketSignalBound = true;
  b.marketDataResult.connect((reqId, rawJson) => {
    const pending = _pendingMarketReqs.get(String(reqId || ''));
    if (!pending) return;
    _pendingMarketReqs.delete(String(reqId || ''));
    if (pending.timer !== null) window.clearTimeout(pending.timer);
    try {
      const parsed = JSON.parse(rawJson);
      if (parsed && parsed.ok === true) {
        pending.resolve(parsed.data);
      } else {
        const err = (parsed && parsed.error) || {};
        pending.reject(new BridgeError(err.code || 'BACKEND_ERROR', err.message || 'Operación rechazada.'));
      }
    } catch (_err) {
      pending.reject(new BridgeError('PARSE_ERROR', 'Respuesta malformada del backend.'));
    }
  });
}

export async function callFetchMarketData(query = {}, timeoutMs = 15000) {
  const b = await initBridgeClient();
  const serialized = JSON.stringify(query || {});
  let res;
  if (typeof b.fetch_market_data_async === 'function' && b.marketDataResult && typeof b.marketDataResult.connect === 'function') {
    _ensureMarketSignalBound(b);
    const reqId = `mkt_${++_marketReqSeq}`;
    res = await new Promise((resolve, reject) => {
      const timer =
        timeoutMs > 0
          ? window.setTimeout(() => {
              if (_pendingMarketReqs.has(reqId)) {
                _pendingMarketReqs.delete(reqId);
                reject(new BridgeError('CALL_TIMEOUT', 'La consulta de mercado superó el tiempo límite.'));
              }
            }, timeoutMs)
          : null;
      _pendingMarketReqs.set(reqId, { resolve, reject, timer });
      try {
        b.fetch_market_data_async(reqId, serialized);
      } catch (_err) {
        if (_pendingMarketReqs.has(reqId)) {
          _pendingMarketReqs.delete(reqId);
          if (timer !== null) window.clearTimeout(timer);
          reject(new BridgeError('INVOKE_ERROR', 'Fallo al iniciar consulta asíncrona.'));
        }
      }
    });
  } else {
    res = await invokeSlot((cb) => b.fetch_market_data(serialized, cb), timeoutMs);
  }
  _captureMediaBaseFromFileUrl(res?.image_url, res?.image_rel_path);
  return res;
}

export async function callPreloadSubApp(appId = 'strata') {
  const b = await initBridgeClient();
  if (!b || typeof b.preload_sub_app !== 'function') {
    return { ok: false, fallback: true };
  }
  return invokeSlot((cb) => b.preload_sub_app(String(appId || ''), cb), 15000);
}

export async function callOpenSubApp(appId = 'strata') {
  const b = await initBridgeClient();
  if (!b || typeof b.open_sub_app !== 'function') {
    return { ok: false, error: 'El shell nativo actual no expone open_sub_app.' };
  }
  return invokeSlot((cb) => b.open_sub_app(String(appId || ''), cb), 15000);
}

export async function callToggleSubApp(appId = 'strata') {
  const b = await initBridgeClient();
  if (!b || typeof b.toggle_sub_app !== 'function') {
    return { ok: false, error: 'El shell nativo actual no expone toggle_sub_app.' };
  }
  return invokeSlot((cb) => b.toggle_sub_app(String(appId || 'strata'), cb), 8000);
}

export async function callRunSubAppTutorial(appId = 'strata', startStep = 0) {
  const b = await initBridgeClient();
  if (!b || typeof b.run_sub_app_tutorial !== 'function') {
    return { ok: false, error: 'El shell nativo actual no expone run_sub_app_tutorial.' };
  }
  return invokeSlot((cb) => b.run_sub_app_tutorial(String(appId || ''), Number(startStep || 0), cb), 15000);
}

export async function callGetCacheStats() {
  const b = await initBridgeClient();
  if (!b || typeof b.get_cache_stats !== 'function') {
    return { total_bytes: 0, data_bytes: 0, backups_bytes: 0, media_bytes: 0, cache_bytes: 0, backup_count: 0, media_count: 0 };
  }
  return invokeSlot((cb) => b.get_cache_stats(cb), 8000);
}

export async function callClearAppCache(options = {}) {
  const b = await initBridgeClient();
  if (!b || typeof b.clear_app_cache !== 'function') {
    return { freed_bytes: 0, pruned_backups: 0, stats: null };
  }
  const serialized = JSON.stringify(options || {});
  return invokeSlot((cb) => b.clear_app_cache(serialized, cb), 10000);
}

export async function callGetDisplayPrefs() {
  const b = await initBridgeClient();
  if (!b || typeof b.get_display_prefs !== 'function') {
    return { display_prefs: { version: 1, gpu_mode: 'standard_stable' } };
  }
  return invokeSlot((cb) => b.get_display_prefs(cb), 5000);
}

export async function callSaveDisplayPrefs(prefs = {}) {
  const b = await initBridgeClient();
  if (!b || typeof b.save_display_prefs !== 'function') {
    return { display_prefs: { version: 1, gpu_mode: 'standard_stable', ...prefs }, restart_required: false };
  }
  const serialized = JSON.stringify(prefs || {});
  return invokeSlot((cb) => b.save_display_prefs(serialized, cb), 5000);
}

export async function callRestartApplication() {
  const b = await initBridgeClient();
  if (!b || typeof b.restart_application !== 'function') {
    return { restarting: false };
  }
  return invokeSlot((cb) => b.restart_application(cb), 5000);
}

let _importProgressBound = false;
const _importProgressListeners = new Set();

export function onImportProgress(listener) {
  if (typeof listener !== 'function') return () => {};
  _importProgressListeners.add(listener);
  void initBridgeClient().then((b) => {
    if (_importProgressBound || !b || !b.importProgress || typeof b.importProgress.connect !== 'function') return;
    _importProgressBound = true;
    b.importProgress.connect((msg) => {
      for (const fn of [..._importProgressListeners]) {
        try {
          fn(String(msg || ''));
        } catch (_) {}
      }
    });
  });
  return () => _importProgressListeners.delete(listener);
}
