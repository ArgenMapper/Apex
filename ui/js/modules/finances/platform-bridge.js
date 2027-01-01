/**
 * APEX vNext — Registro Compartido de Plataformas (`shared_platforms`) y Puente Entretenimiento ↔ Finanzas
 * - Vinculación por ID real (`platform_id`) con retrocompatibilidad por nombre (`linked_platform`).
 * - Registro automático bidireccional y log de consumo (`media_tracker.consumption_log`).
 * - Cálculo en vivo de costo mensual, costo por uso real del mes, usos en los últimos 30 días
 *   y alerta discreta si lleva > 30–45 días sin uso registrado.
 */

import { dispatchAction, store } from '../../state.js';

export const KNOWN_ENTERTAINMENT_PLATFORMS = Object.freeze([
  { name: 'Netflix', aliases: ['netflix'] },
  { name: 'Max', aliases: ['hbo max', 'hbomax', 'hbo', 'max streaming'] },
  { name: 'Disney+', aliases: ['disney+', 'disney plus', 'disney'] },
  { name: 'Prime Video', aliases: ['prime video', 'amazon prime', 'primevideo'] },
  { name: 'Crunchyroll', aliases: ['crunchyroll'] },
  { name: 'Apple TV+', aliases: ['apple tv+', 'apple tv', 'appletv'] },
  { name: 'Paramount+', aliases: ['paramount+', 'paramount plus', 'paramount'] },
  { name: 'Star+', aliases: ['star+', 'star plus'] },
  { name: 'MUBI', aliases: ['mubi'] },
  { name: 'Spotify', aliases: ['spotify'] },
  { name: 'YouTube Premium', aliases: ['youtube premium', 'yt premium', 'youtube music'] },
  { name: 'Apple Music', aliases: ['apple music'] },
  { name: 'Deezer', aliases: ['deezer'] },
  { name: 'Tidal', aliases: ['tidal'] },
  { name: 'Xbox Game Pass', aliases: ['game pass', 'gamepass', 'xbox game pass', 'xbox live'] },
  { name: 'PlayStation Plus', aliases: ['playstation plus', 'ps plus', 'psplus', 'psn'] },
  { name: 'Nintendo Switch Online', aliases: ['nintendo switch online', 'nintendo online'] },
  { name: 'Steam', aliases: ['steam'] },
  { name: 'EA Play', aliases: ['ea play'] },
  { name: 'Ubisoft+', aliases: ['ubisoft+', 'ubisoft plus'] },
  { name: 'GeForce Now', aliases: ['geforce now'] },
  { name: 'Kindle Unlimited', aliases: ['kindle unlimited', 'kindle'] },
  { name: 'Audible', aliases: ['audible'] },
  { name: 'Viki', aliases: ['rakuten viki', 'viki'] },
  { name: 'Plex', aliases: ['plex pass', 'plex'] },
  { name: 'Flow', aliases: ['cablevision flow', 'personal flow', 'flow'] },
  { name: 'DGO', aliases: ['directv go', 'dgo'] },
]);

function normalizeText(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function slugifyPlatformId(name) {
  const slug = normalizeText(name)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return `plat-${slug || 'service'}`;
}

/**
 * Devuelve el catálogo unificado de plataformas (`shared_platforms` primero,
 * completado con `media_tracker.platforms` y el catálogo conocido).
 */
export function getSharedPlatforms(commandState = store.commandState) {
  const cs = commandState || {};
  const byId = new Map();
  const byNormName = new Map();

  const addEntry = (id, name, source = 'shared') => {
    const cleanName = String(name || '').trim();
    if (!cleanName) return;
    const norm = normalizeText(cleanName);
    if (!norm || ['cine', 'fisico', 'otro', 'local', 'web', 'tv'].includes(norm)) return;
    const cleanId = String(id || '').trim() || slugifyPlatformId(cleanName);
    if (byId.has(cleanId) || byNormName.has(norm)) return;
    const rec = { id: cleanId, name: cleanName, source };
    byId.set(cleanId, rec);
    byNormName.set(norm, rec);
  };

  for (const p of Array.isArray(cs.shared_platforms) ? cs.shared_platforms : []) {
    if (p && typeof p === 'object') addEntry(p.id, p.name, 'shared');
  }
  for (const pName of Array.isArray(cs.media_tracker?.platforms) ? cs.media_tracker.platforms : []) {
    addEntry(null, pName, 'media');
  }
  for (const k of KNOWN_ENTERTAINMENT_PLATFORMS) {
    addEntry(null, k.name, 'preset');
  }

  return [...byId.values()];
}

export function findSharedPlatform(commandState = store.commandState, { platformId = null, platformName = null } = {}) {
  const list = getSharedPlatforms(commandState);
  const pid = String(platformId || '').trim();
  if (pid) {
    const byId = list.find((p) => p.id === pid);
    if (byId) return byId;
  }
  const pNorm = normalizeText(platformName);
  if (pNorm) {
    const byName = list.find((p) => normalizeText(p.name) === pNorm);
    if (byName) return byName;
  }
  return null;
}

/**
 * Detecta si el nombre de un servicio/obligación corresponde a una plataforma de Entretenimiento.
 */
export function detectPlatformFromServiceName(serviceName, userPlatforms = []) {
  const norm = normalizeText(serviceName);
  if (!norm || norm.length < 3) return null;

  const sharedPlats = Array.isArray(store.commandState?.shared_platforms) ? store.commandState.shared_platforms : [];
  for (const sp of sharedPlats) {
    const pClean = String(sp?.name || '').trim();
    const pNorm = normalizeText(pClean);
    if (!pNorm || pNorm.length < 3) continue;
    if (norm === pNorm || norm.includes(pNorm) || (norm.length >= 4 && pNorm.includes(norm))) {
      return pClean;
    }
  }

  for (const rawPlat of Array.isArray(userPlatforms) ? userPlatforms : []) {
    const pClean = String(rawPlat || '').trim();
    const pNorm = normalizeText(pClean);
    if (!pNorm || pNorm.length < 3) continue;
    if (['cine', 'fisico', 'otro', 'local', 'web', 'tv'].includes(pNorm)) continue;
    if (norm === pNorm || norm.includes(pNorm) || (norm.length >= 4 && pNorm.includes(norm))) {
      return pClean;
    }
  }

  for (const entry of KNOWN_ENTERTAINMENT_PLATFORMS) {
    for (const alias of entry.aliases) {
      if (alias.length <= 3) {
        const re = new RegExp(`(^|[^a-z0-9])${alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`);
        if (re.test(norm)) return entry.name;
      } else if (norm.includes(alias)) {
        return entry.name;
      }
    }
  }
  return null;
}

/**
 * Extrae todas las suscripciones de Entretenimiento activas desde Finanzas
 * priorizando el vínculo por ID real (`platform_id`) y con retrocompatibilidad por nombre.
 */
export function extractFinanceEntertainmentSubscriptions(commandState) {
  const cs = commandState || {};
  const tr = cs.treasury || {};
  const userPlatforms = Array.isArray(cs.media_tracker?.platforms) ? cs.media_tracker.platforms : [];
  const _nowPb = new Date();
  const currYm = `${_nowPb.getFullYear()}-${String(_nowPb.getMonth() + 1).padStart(2, '0')}`;
  const results = [];
  const seen = new Set();

  const pushSub = (item) => {
    const key = `${item.platformId || normalizeText(item.platform)}|${normalizeText(item.serviceName)}`;
    if (seen.has(key)) return;
    seen.add(key);
    results.push(item);
  };

  for (const ob of Array.isArray(tr.obligations) ? tr.obligations : []) {
    if (!ob || ob.deleted_at || ob.active === false) continue;
    const byId = ob.platform_id ? findSharedPlatform(cs, { platformId: ob.platform_id }) : null;
    const explicit = byId?.name || String(ob.linked_platform || '').trim();
    const detected = explicit || detectPlatformFromServiceName(ob.name || ob.title || '', userPlatforms);
    if (!detected) continue;
    const resolvedPid = ob.platform_id || byId?.id || slugifyPlatformId(detected);
    pushSub({
      id: String(ob.id || ''),
      sourceType: 'obligation',
      serviceName: String(ob.name || ob.title || detected).trim(),
      platform: detected,
      platformId: resolvedPid,
      monthlyCents: Math.max(0, Number(ob.amount_cents || 0)),
      dueDay: Number(ob.due_day || 0) || null,
      isPaid: ob.status === 'paid' && String(ob.paid_ym || '') === currYm,
      linkedExplicit: Boolean(explicit || ob.platform_id),
      autoDetected: !(explicit || ob.platform_id),
    });
  }

  for (const rec of Array.isArray(tr.recurring_items) ? tr.recurring_items : []) {
    if (!rec || rec.deleted_at || rec.active === false || rec.kind === 'income') continue;
    const byId = rec.platform_id ? findSharedPlatform(cs, { platformId: rec.platform_id }) : null;
    const explicit = byId?.name || String(rec.linked_platform || '').trim();
    const detected = explicit || detectPlatformFromServiceName(rec.title || rec.name || rec.concept || '', userPlatforms);
    if (!detected) continue;
    const resolvedPid = rec.platform_id || byId?.id || slugifyPlatformId(detected);
    pushSub({
      id: String(rec.id || ''),
      sourceType: 'recurring',
      serviceName: String(rec.title || rec.name || rec.concept || detected).trim(),
      platform: detected,
      platformId: resolvedPid,
      monthlyCents: Math.max(0, Number(rec.amount_cents || 0)),
      dueDay: Number(rec.day_of_month || rec.due_day || 0) || null,
      isPaid: String(rec.last_applied_month || '') === currYm,
      linkedExplicit: Boolean(explicit || rec.platform_id),
      autoDetected: !(explicit || rec.platform_id),
    });
  }

  return results;
}

/**
 * Calcula estadísticas reales de consumo para una plataforma por `platformId` (o nombre):
 * - sesiones / unidades últimos 30 días y mes actual
 * - costo por uso real del mes
 * - días desde último uso y alerta discreta de inactividad (> 30 días sin uso)
 */
export function computePlatformConsumptionStats(
  commandState = store.commandState,
  { platformId = null, platformName = '', monthlyCents = 0, days = 30 } = {}
) {
  const cs = commandState || {};
  const pid = String(platformId || (platformName ? slugifyPlatformId(platformName) : '')).trim();
  const pNorm = normalizeText(platformName);
  const log = Array.isArray(cs.media_tracker?.consumption_log) ? cs.media_tracker.consumption_log : [];

  const now = new Date();
  const todayMid = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const currYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const cutoff30 = new Date(todayMid.getTime() - days * 86400000);

  let sessionsLast30d = 0;
  let unitsLast30d = 0;
  let sessionsThisMonth = 0;
  let unitsThisMonth = 0;
  let totalAllTime = 0;
  let lastUsedDate = null;

  for (const entry of log) {
    if (!entry || !entry.date) continue;
    const ePid = String(entry.platform_id || '').trim();
    const eNorm = normalizeText(entry.platform_name || '');
    const matched =
      (pid && ePid && pid === ePid) ||
      (pNorm && eNorm && (eNorm === pNorm || eNorm.includes(pNorm) || pNorm.includes(eNorm)));
    if (!matched) continue;

    const amt = Math.max(1, Number(entry.amount || 1));
    totalAllTime += amt;
    const dStr = String(entry.date).slice(0, 10);
    if (!lastUsedDate || dStr > lastUsedDate) lastUsedDate = dStr;

    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dStr);
    if (m) {
      const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
      if (dt >= cutoff30) {
        sessionsLast30d += 1;
        unitsLast30d += amt;
      }
    }
    if (dStr.startsWith(currYm)) {
      sessionsThisMonth += 1;
      unitsThisMonth += amt;
    }
  }

  let daysSinceLastUse = null;
  if (lastUsedDate) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(lastUsedDate);
    if (m) {
      const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
      daysSinceLastUse = Math.max(0, Math.round((todayMid.getTime() - dt.getTime()) / 86400000));
    }
  }

  const costPerUseCents =
    monthlyCents > 0 && unitsThisMonth > 0
      ? Math.round(monthlyCents / unitsThisMonth)
      : null;

  const inactiveWarning =
    (daysSinceLastUse !== null && daysSinceLastUse >= 30) ||
    (unitsLast30d === 0 && totalAllTime === 0);

  return {
    platformId: pid,
    sessionsLast30d,
    unitsLast30d: Math.round(unitsLast30d),
    sessionsThisMonth,
    unitsThisMonth: Math.round(unitsThisMonth),
    lastUsedDate,
    daysSinceLastUse,
    costPerUseCents,
    inactiveWarning,
  };
}

/**
 * Registra en vivo una acción de consumo (+1 episodio/capítulo/hora o completado)
 * en memoria inmediata y la persiste en `media_tracker.consumption_log` + `shared_platforms`.
 */
export function recordMediaConsumption({
  mediaItem = null,
  amount = 1,
  unit = 'ep',
  platformName = '',
  platformId = null,
  dateIso = null,
} = {}) {
  const now = new Date();
  const dIso =
    dateIso ||
    `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const pName = String(platformName || mediaItem?.platform || '').trim();
  const pId = String(platformId || mediaItem?.platform_id || (pName ? slugifyPlatformId(pName) : '')).trim() || null;

  const payload = {
    date: dIso,
    amount: Math.max(0.1, Number(amount) || 1),
    unit: String(unit || 'ep').slice(0, 32),
    platform_id: pId,
    platform_name: pName || null,
    media_id: mediaItem?.id ? String(mediaItem.id).slice(0, 64) : null,
    title: mediaItem?.title ? String(mediaItem.title).slice(0, 160) : null,
  };

  // Actualización optimista local inmediata para 60 FPS
  if (store.commandState) {
    if (!store.commandState.media_tracker) store.commandState.media_tracker = {};
    if (!Array.isArray(store.commandState.media_tracker.consumption_log)) {
      store.commandState.media_tracker.consumption_log = [];
    }
    store.commandState.media_tracker.consumption_log.push({
      id: `mlog-local-${Date.now().toString(36)}`,
      ...payload,
    });
    if (pName) {
      if (!Array.isArray(store.commandState.shared_platforms)) store.commandState.shared_platforms = [];
      const exists = store.commandState.shared_platforms.some(
        (sp) => sp && (sp.id === pId || normalizeText(sp.name) === normalizeText(pName))
      );
      if (!exists) {
        store.commandState.shared_platforms.push({ id: pId || slugifyPlatformId(pName), name: pName, kind: 'entertainment' });
      }
    }
  }

  void dispatchAction('media.log_consumption', payload, { recordUndo: false, silent: true }).catch(() => {});
  return payload;
}

/**
 * Cuenta cuántas obras de Entretenimiento corresponden a una plataforma dada (por ID o nombre).
 */
export function countMediaTitlesForPlatform(commandState, platformName, platformId = null) {
  const pid = String(platformId || '').trim();
  const pNorm = normalizeText(platformName);
  if (!pid && !pNorm) return { total: 0, watching: 0 };
  const items = Array.isArray(commandState?.media_tracker?.items) ? commandState.media_tracker.items : [];
  let total = 0;
  let watching = 0;
  for (const it of items) {
    if (!it || it.deleted_at) continue;
    const itPid = String(it.platform_id || '').trim();
    const itPlat = normalizeText(it.platform);
    const hit =
      (pid && itPid && pid === itPid) ||
      (pNorm && itPlat && (itPlat === pNorm || itPlat.includes(pNorm) || pNorm.includes(itPlat)));
    if (hit) {
      total += 1;
      if (it.status === 'watching') watching += 1;
    }
  }
  return { total, watching };
}

/**
 * Devuelve la lista de plataformas sugeridas (shared_platforms + Entretenimiento + catálogo conocido).
 */
export function getAllSuggestedPlatforms(commandState) {
  return getSharedPlatforms(commandState).map((p) => p.name);
}
