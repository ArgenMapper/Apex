/**
 * APEX MÓVIL v2 — PWA Mobile-First Offline-First (Finanzas + Entretenimiento)
 * - 4 pestañas inferiores: Finanzas, Compras, Entretenimiento, Juegos y Anotadores.
 * - Cola offline duradera (IndexedDB + espejo localStorage) con sincronización bidireccional segura.
 * - Cero Desarrollo Personal, cero Wiki/Códice, cero Strata, cero Modo RPG.
 */
(() => {
  const SUPABASE_URL = 'https://njuwgsgzgvwprmdxyaoe.supabase.co';
  const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5qdXdnc2d6Z3Z3cHJtZHh5YW9lIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTIyOTU5MzQsImV4cCI6MjEwNzg3MTkzNH0.Rpe2rErRmNaRYt4c47hBabG9_hlkZ5i2exABA1FdFM8';
  const STORAGE_BUCKETS = ['aegis-cloud', 'strata-projects'];
  const SESSION_KEY = 'APEX_MOBILE_SESSION_V2';
  const SNAPSHOT_KEY = 'APEX_MOBILE_SNAPSHOT_V2';
  const QUEUE_KEY = 'APEX_MOBILE_QUEUE_V2';
  const PREFS_KEY = 'APEX_MOBILE_PREFS_V2';
  const IDB_NAME = 'apex_mobile_sync_db';
  const IDB_STORE = 'queue';

  // =========================================================================
  // Utilidades DOM, UUIDv4, Moneda y Lenguaje Natural
  // =========================================================================
  function el(tag, attrs = null, ...children) {
    const node = document.createElement(tag);
    if (attrs && typeof attrs === 'object') {
      for (const [k, v] of Object.entries(attrs)) {
        if (v === undefined || v === null || v === false) continue;
        if (k === 'class') node.className = String(v);
        else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
        else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
        else if (typeof v === 'boolean') {
          if (v) node.setAttribute(k, '');
          node[k] = v;
        } else {
          node.setAttribute(k, String(v));
        }
      }
    }
    for (const c of children.flat()) {
      if (c === null || c === undefined || c === false) continue;
      if (c instanceof Node) node.appendChild(c);
      else node.appendChild(document.createTextNode(String(c)));
    }
    return node;
  }

  function svgEl(tag, attrs = null, ...children) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v !== undefined && v !== null) node.setAttribute(k, String(v));
      }
    }
    for (const c of children.flat()) {
      if (c instanceof Node) node.appendChild(c);
    }
    return node;
  }

  function uuidv4() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      const v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  function todayIso() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function nowIso() {
    return new Date().toISOString();
  }

  function formatMoney(cents, currency = 'ARS', privacy = false) {
    if (privacy) return '••••';
    const num = Number(cents || 0) / 100;
    const cur = String(currency || 'ARS').toUpperCase();
    try {
      return new Intl.NumberFormat('es-AR', {
        style: 'currency',
        currency: cur === 'USD' || cur === 'EUR' || cur === 'ARS' || cur === 'MXN' || cur === 'CLP' || cur === 'UYU' ? cur : 'ARS',
        maximumFractionDigits: 2,
      }).format(num);
    } catch {
      return `$ ${num.toFixed(2)}`;
    }
  }

  function parseNaturalTx(rawText) {
    const text = String(rawText || '').trim();
    if (!text) return null;
    const isIncome = text.startsWith('+');
    const cleaned = text.replace(/^[+-]\s*/, '');
    const m = cleaned.match(/\$?\s*(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)/);
    if (!m) return null;
    let rawNum = m[1];
    if (/^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(rawNum)) {
      rawNum = rawNum.replace(/\./g, '').replace(',', '.');
    } else if (/^\d{1,3}(?:\.\d{3})+$/.test(rawNum)) {
      rawNum = rawNum.replace(/\./g, '');
    } else {
      rawNum = rawNum.replace(',', '.');
    }
    const amountCents = Math.round(parseFloat(rawNum) * 100);
    if (!Number.isFinite(amountCents) || amountCents <= 0) return null;
    const concept = cleaned.replace(m[0], '').trim() || (isIncome ? 'Ingreso rápido' : 'Gasto rápido');
    const lc = concept.toLowerCase();
    let category = isIncome ? 'Ingresos' : 'Otros';
    if (!isIncome) {
      if (/caf[eé]|alm|cena|comida|super|pan|carne|verd|pizza|emp|burger|mercado/.test(lc)) category = 'Alimentación';
      else if (/nafta|uber|subte|bondi|colectivo|taxi|peaje|estac/.test(lc)) category = 'Transporte';
      else if (/luz|gas|agua|internet|alquiler|expensa|cel|tel/.test(lc)) category = 'Servicios';
      else if (/farm|med|salud|dent/.test(lc)) category = 'Salud';
      else if (/cine|juego|steam|netflix|spotify|bar|birra|salida/.test(lc)) category = 'Entretenimiento';
    }
    return {
      kind: isIncome ? 'income' : 'expense',
      amount_cents: amountCents,
      concept,
      category,
    };
  }

  // =========================================================================
  // Cola offline duradera (IndexedDB + espejo localStorage)
  // =========================================================================
  function openIdb() {
    return new Promise((resolve) => {
      if (typeof indexedDB === 'undefined') {
        resolve(null);
        return;
      }
      try {
        const req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) {
            db.createObjectStore(IDB_STORE, { keyPath: 'op_id' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  async function saveQueueDurable(ops) {
    try {
      window.localStorage?.setItem(QUEUE_KEY, JSON.stringify(ops));
    } catch {
      // ignore
    }
    const db = await openIdb();
    if (!db) return;
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const st = tx.objectStore(IDB_STORE);
      st.clear();
      for (const op of ops) st.put(op);
    } catch {
      // ignore
    }
  }

  async function loadQueueDurable() {
    const db = await openIdb();
    if (db) {
      try {
        const rows = await new Promise((resolve) => {
          const tx = db.transaction(IDB_STORE, 'readonly');
          const req = tx.objectStore(IDB_STORE).getAll();
          req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
          req.onerror = () => resolve(null);
        });
        if (Array.isArray(rows) && rows.length > 0) return rows;
      } catch {
        // fallback localStorage
      }
    }
    try {
      const raw = window.localStorage?.getItem(QUEUE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  // =========================================================================
  // Estado global de Apex Móvil
  // =========================================================================
  function emptySnapshot() {
    return {
      schema: 'apex.mobile.v2',
      generated_at: nowIso(),
      operator: { name: 'Operador', currency: 'ARS' },
      finance: {
        currency: 'ARS',
        net_balance_cents: 0,
        monthly_income_cents: 0,
        monthly_expense_cents: 0,
        monthly_net_cents: 0,
        safe_daily_allowance_cents: 0,
        remaining_days_in_month: 15,
        accounts: [],
        recent_transactions: [],
        obligations_7d: [],
        vaquita_debts: [],
        shopping_list: [],
        pantry_items: [],
        categories: [],
      },
      contacts: [],
      shared_platforms: [],
      entertainment: {
        media: [],
        board_games: { items: [], matches: [], ranking: [] },
      },
    };
  }

  const state = {
    accessToken: '',
    refreshToken: '',
    expiresAt: 0,
    user: null,
    snapshot: null,
    queue: [],
    activeTab: 'finance', // 'finance' | 'shopping' | 'media' | 'games'
    theme: 'dark',
    privacy: false,
    heroAccountIdx: 0,
    mediaSubTab: 'watching', // 'watching' | 'pending' | 'all' | 'roulette'
    mediaSearch: '',
    mediaKindFilter: 'all',
    mediaFavOnly: false,
    rouletteSource: 'media', // 'media' | 'games'
    rouletteAngle: 0,
    rouletteSpinning: false,
    rouletteWinner: '',
    gameSubTab: 'truco', // 'truco' | 'generala' | 'points' | 'ranking'
    truco: { maxPts: 30, aName: 'Nosotros', bName: 'Ellos', aScore: 0, bScore: 0 },
    generala: {
      players: ['Jugador 1', 'Jugador 2'],
      scores: {}, // `${playerIdx}:${catId}` -> number | 'X'
    },
    points: {
      gameName: 'Partida libre',
      winCondition: 'highest',
      players: [
        { name: 'Jugador 1', score: 0 },
        { name: 'Jugador 2', score: 0 },
      ],
    },
    syncing: false,
    statusMsg: '',
    toastText: '',
    toastTimer: 0,
    openSheet: null, // 'new_tx' | 'auth' | 'reschedule'
    rescheduleOb: null,
  };

  function showToast(msg) {
    state.toastText = String(msg || '');
    if (state.toastTimer) window.clearTimeout(state.toastTimer);
    renderToastOnly();
    state.toastTimer = window.setTimeout(() => {
      state.toastText = '';
      renderToastOnly();
    }, 2400);
  }

  function renderToastOnly() {
    document.querySelectorAll('.m-toast').forEach((n) => n.remove());
    if (state.toastText) {
      document.body.appendChild(el('div', { class: 'm-toast', role: 'status' }, state.toastText));
    }
  }

  function loadPrefs() {
    try {
      const raw = window.localStorage?.getItem(PREFS_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        if (p.theme === 'light' || p.theme === 'dark') state.theme = p.theme;
        state.privacy = Boolean(p.privacy);
      }
    } catch {
      // ignore
    }
    document.documentElement.setAttribute('data-theme', state.theme);
  }

  function savePrefs() {
    try {
      window.localStorage?.setItem(PREFS_KEY, JSON.stringify({ theme: state.theme, privacy: state.privacy }));
    } catch {
      // ignore
    }
  }

  function toggleThemeWithWave(ev) {
    const next = state.theme === 'dark' ? 'light' : 'dark';
    const x = ev?.clientX || window.innerWidth - 64;
    const y = ev?.clientY || 28;
    const maxR = Math.ceil(Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y)));
    const apply = () => {
      state.theme = next;
      document.documentElement.setAttribute('data-theme', next);
      const tc = document.querySelector('meta[name="theme-color"]');
      if (tc) tc.setAttribute('content', next === 'dark' ? '#0a0d14' : '#f3f5f9');
      savePrefs();
      render();
    };
    if (typeof document.startViewTransition === 'function') {
      try {
        const vt = document.startViewTransition(apply);
        vt.ready.then(() => {
          document.documentElement.animate(
            { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${maxR}px at ${x}px ${y}px)`] },
            { duration: 540, easing: 'cubic-bezier(0.65, 0, 0.35, 1)', fill: 'both', pseudoElement: '::view-transition-new(root)' }
          );
        }).catch(() => {});
        return;
      } catch {
        // fallback
      }
    }
    apply();
  }

  function persistSnapshot() {
    try {
      if (state.snapshot) {
        window.localStorage?.setItem(SNAPSHOT_KEY, JSON.stringify(state.snapshot));
      }
    } catch {
      // ignore
    }
  }

  function loadPersistedSnapshot() {
    try {
      const raw = window.localStorage?.getItem(SNAPSHOT_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') return normalizeSnapshot(parsed);
      }
    } catch {
      // ignore
    }
    return null;
  }

  function persistSession() {
    try {
      if (!state.accessToken || !state.user?.id) {
        window.localStorage?.removeItem(SESSION_KEY);
        return;
      }
      window.localStorage?.setItem(SESSION_KEY, JSON.stringify({
        access_token: state.accessToken,
        refresh_token: state.refreshToken,
        expires_at: state.expiresAt,
        user: state.user,
      }));
    } catch {
      // ignore
    }
  }

  function loadPersistedSession() {
    try {
      const raw = window.localStorage?.getItem(SESSION_KEY) || window.localStorage?.getItem('AEGIS_MOBILE_SESSION_V1');
      if (!raw) return false;
      const s = JSON.parse(raw);
      if (s?.access_token && s?.user?.id) {
        state.accessToken = String(s.access_token);
        state.refreshToken = String(s.refresh_token || '');
        state.expiresAt = Number(s.expires_at || 0);
        state.user = s.user;
        return true;
      }
    } catch {
      // ignore
    }
    return false;
  }

  /**
   * Normaliza snapshots v2 (`apex.mobile.v2`) y legados v1 (`aegis.mobile.readonly.v1`)
   * asegurando que la UI móvil nunca quede en blanco.
   */
  function normalizeSnapshot(raw) {
    const base = emptySnapshot();
    if (!raw || typeof raw !== 'object') return base;
    if (raw.e2ee === true && !raw.finance && !raw.entertainment) return base;
    const fin = raw.finance && typeof raw.finance === 'object' ? raw.finance : {};
    const ent = raw.entertainment && typeof raw.entertainment === 'object' ? raw.entertainment : {};
    const bg = ent.board_games && typeof ent.board_games === 'object' ? ent.board_games : {};
    const cur = String(fin.currency || raw.operator?.currency || 'ARS').toUpperCase();

    return {
      schema: 'apex.mobile.v2',
      generated_at: raw.generated_at || nowIso(),
      operator: {
        name: String(raw.operator?.name || 'Operador'),
        currency: cur,
      },
      finance: {
        currency: cur,
        net_balance_cents: Number(fin.net_balance_cents ?? fin.balance_cents ?? 0),
        monthly_income_cents: Number(fin.monthly_income_cents ?? fin.income_cents ?? 0),
        monthly_expense_cents: Number(fin.monthly_expense_cents ?? fin.expense_cents ?? 0),
        monthly_net_cents: Number(fin.monthly_net_cents ?? ((fin.monthly_income_cents || 0) - (fin.monthly_expense_cents || 0))),
        safe_daily_allowance_cents: Number(fin.safe_daily_allowance_cents ?? 0),
        remaining_days_in_month: Number(fin.remaining_days_in_month ?? 15),
        accounts: Array.isArray(fin.accounts) ? fin.accounts : [],
        recent_transactions: Array.isArray(fin.recent_transactions) ? fin.recent_transactions : [],
        obligations_7d: Array.isArray(fin.obligations_7d) ? fin.obligations_7d : [],
        vaquita_debts: Array.isArray(fin.vaquita_debts) ? fin.vaquita_debts : [],
        shopping_list: Array.isArray(fin.shopping_list) ? fin.shopping_list : [],
        pantry_items: Array.isArray(fin.pantry_items) ? fin.pantry_items : [],
        categories: Array.isArray(fin.categories) ? fin.categories : [],
      },
      contacts: Array.isArray(raw.contacts) ? raw.contacts : [],
      shared_platforms: Array.isArray(raw.shared_platforms) ? raw.shared_platforms : [],
      entertainment: {
        media: Array.isArray(ent.media) ? ent.media : [],
        board_games: {
          items: Array.isArray(bg.items) ? bg.items : [],
          matches: Array.isArray(bg.matches) ? bg.matches : [],
          ranking: Array.isArray(bg.ranking) ? bg.ranking : [],
        },
      },
    };
  }

  async function enqueueOp(type, payload) {
    const op = {
      op_id: uuidv4(),
      type,
      payload,
      ts: nowIso(),
    };
    state.queue.push(op);
    await saveQueueDurable(state.queue);
    persistSnapshot();
    return op;
  }

  // =========================================================================
  // Cliente Supabase + Sincronización Bidireccional Segura
  // =========================================================================
  async function supaFetch(path, { method = 'GET', body = null, token = '', upsert = false } = {}) {
    const headers = { apikey: SUPABASE_ANON_KEY };
    headers.Authorization = `Bearer ${token || SUPABASE_ANON_KEY}`;
    if (upsert) headers['x-upsert'] = 'true';
    if (body !== null) headers['Content-Type'] = 'application/json';
    const resp = await fetch(`${SUPABASE_URL}${path}`, {
      method,
      headers,
      body: body !== null ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
    const txt = await resp.text();
    let parsed = {};
    try {
      parsed = txt ? JSON.parse(txt) : {};
    } catch {
      parsed = { message: txt };
    }
    if (!resp.ok) {
      const err = new Error(parsed.msg || parsed.error_description || parsed.message || `HTTP ${resp.status}`);
      err.status = resp.status;
      throw err;
    }
    return parsed;
  }

  async function ensureFreshToken() {
    if (!state.accessToken) return false;
    const nowSec = Math.floor(Date.now() / 1000);
    if (state.expiresAt > nowSec + 60) return true;
    if (!state.refreshToken) return true;
    try {
      const data = await supaFetch('/auth/v1/token?grant_type=refresh_token', {
        method: 'POST',
        body: { refresh_token: state.refreshToken },
      });
      if (data?.access_token) {
        state.accessToken = data.access_token;
        if (data.refresh_token) state.refreshToken = data.refresh_token;
        state.expiresAt = nowSec + Number(data.expires_in || 3600);
        if (data.user?.id) state.user = data.user;
        persistSession();
        return true;
      }
    } catch {
      // mantener modo offline si no hay red
    }
    return Boolean(state.accessToken);
  }

  async function fetchCloudMobileSnapshot() {
    if (!state.user?.id || !state.accessToken) return null;
    await ensureFreshToken();
    const uid = encodeURIComponent(state.user.id);
    // 1. Tabla user_cloud_snapshots (columna mobile_readonly contiene apex.mobile.v2)
    try {
      const rows = await supaFetch(
        `/rest/v1/user_cloud_snapshots?user_id=eq.${uid}&select=mobile_readonly,finance_summary,updated_at&limit=1`,
        { token: state.accessToken }
      );
      if (Array.isArray(rows) && rows[0]) {
        const row = rows[0];
        if (row.mobile_readonly && (row.mobile_readonly.schema === 'apex.mobile.v2' || row.mobile_readonly.finance)) {
          return normalizeSnapshot(row.mobile_readonly);
        }
        if (row.finance_summary && !row.finance_summary.e2ee) {
          return normalizeSnapshot({ finance: row.finance_summary, generated_at: row.updated_at });
        }
      }
    } catch {
      // fallback Storage
    }
    // 2. Fallback Storage: mobile_snapshot.json
    for (const bkt of STORAGE_BUCKETS) {
      try {
        const snap = await supaFetch(
          `/storage/v1/object/${encodeURIComponent(bkt)}/${uid}/mobile_snapshot.json`,
          { token: state.accessToken }
        );
        if (snap && (snap.schema === 'apex.mobile.v2' || snap.finance)) {
          return normalizeSnapshot(snap);
        }
      } catch {
        // continuar al siguiente bucket
      }
    }
    return null;
  }

  async function syncWithCloud() {
    if (state.syncing) return;
    if (!state.user?.id || !state.accessToken) {
      state.openSheet = 'auth';
      render();
      return;
    }
    state.syncing = true;
    render();
    try {
      await ensureFreshToken();
      const uid = encodeURIComponent(state.user.id);
      // 1. Subir cola offline pendiente a mobile_queue.json (fusionando con cola remota existente)
      if (state.queue.length > 0) {
        let remoteOps = [];
        for (const bkt of STORAGE_BUCKETS) {
          try {
            const rq = await supaFetch(`/storage/v1/object/${encodeURIComponent(bkt)}/${uid}/mobile_queue.json`, { token: state.accessToken });
            if (Array.isArray(rq?.ops)) {
              remoteOps = rq.ops;
              break;
            }
          } catch {
            // puede no existir aún
          }
        }
        const mergedById = new Map();
        for (const op of [...remoteOps, ...state.queue]) {
          if (op?.op_id) mergedById.set(op.op_id, op);
        }
        const payload = {
          schema: 'apex.mobile.queue.v1',
          updated_at: nowIso(),
          ops: Array.from(mergedById.values()),
        };
        let uploaded = false;
        for (const bkt of STORAGE_BUCKETS) {
          try {
            await supaFetch(`/storage/v1/object/${encodeURIComponent(bkt)}/${uid}/mobile_queue.json`, {
              method: 'POST',
              token: state.accessToken,
              body: payload,
              upsert: true,
            });
            uploaded = true;
            break;
          } catch {
            // probar siguiente bucket
          }
        }
        if (uploaded) {
          showToast(`Cola enviada (${state.queue.length} cambios). Sincronizá en Apex PC.`);
        }
      }
      // 2. Descargar snapshot más reciente desde Apex Desktop, limpiar acked_op_ids y reaplicar cola pendiente
      const latest = await fetchCloudMobileSnapshot();
      if (latest) {
        await applyDownloadedSnapshotPreservingPendingOps(latest);
        showToast('Datos actualizados desde Supabase.');
      } else {
        showToast('Conectado · Subí un Push desde Apex PC para ver tus datos.');
      }
    } catch (err) {
      showToast(err?.message || 'Sin conexión: tus cambios siguen guardados offline.');
    } finally {
      state.syncing = false;
      render();
    }
  }

  // =========================================================================
  // PESTAÑA 1: FINANZAS
  // =========================================================================
  function renderFinanceTab() {
    const snap = state.snapshot || emptySnapshot();
    const fin = snap.finance;
    const cur = fin.currency || 'ARS';
    const accs = fin.accounts || [];

    // Slides: 0 = Liquidez Total, 1..N = subcuentas
    const slides = [
      {
        id: '__total__',
        label: 'Liquidez Total',
        amount_cents: fin.net_balance_cents,
        sub: `${accs.length || 1} cuenta(s) · ${snap.operator?.name || 'Apex'}`,
      },
      ...accs.map((a) => ({
        id: a.id,
        label: a.name,
        amount_cents: a.current_cents,
        sub: a.is_credit_card ? 'Tarjeta de crédito' : 'Cuenta activa',
      })),
    ];
    const safeIdx = ((state.heroAccountIdx % slides.length) + slides.length) % slides.length;
    const activeSlide = slides[safeIdx];

    const heroCard = el(
      'section',
      { class: 'm-hero-card', 'data-mobile-hero-balance': '1' },
      el(
        'div',
        { class: 'm-hero-top' },
        el('span', { class: 'm-hero-chip' }, activeSlide.label),
        slides.length > 1
          ? el(
              'div',
              { class: 'm-hero-arrows' },
              el('button', {
                type: 'button',
                class: 'm-hero-arrow',
                'aria-label': 'Cuenta anterior',
                onClick: () => {
                  state.heroAccountIdx = (safeIdx - 1 + slides.length) % slides.length;
                  render();
                },
              }, '‹'),
              el('button', {
                type: 'button',
                class: 'm-hero-arrow',
                'aria-label': 'Siguiente cuenta',
                onClick: () => {
                  state.heroAccountIdx = (safeIdx + 1) % slides.length;
                  render();
                },
              }, '›')
            )
          : null
      ),
      el('div', { class: 'm-hero-amount m-num', 'data-mobile-balance-val': '1' }, formatMoney(activeSlide.amount_cents, cur, state.privacy)),
      el(
        'div',
        { class: 'm-hero-sub' },
        el('span', null, activeSlide.sub),
        el('span', { class: 'm-num' }, `${safeIdx + 1}/${slides.length}`)
      )
    );

    const kpiGrid = el(
      'div',
      { class: 'm-kpi-grid' },
      el(
        'div',
        { class: 'm-kpi-box', 'data-mobile-daily-allowance': '1' },
        el('span', { class: 'm-kpi-label' }, 'Cupo Diario Seguro'),
        el('strong', { class: 'm-kpi-val m-num is-pos' }, formatMoney(fin.safe_daily_allowance_cents, cur, state.privacy)),
        el('span', { class: 'm-kpi-sub m-num' }, `${fin.remaining_days_in_month || 1} días restantes`)
      ),
      el(
        'div',
        { class: 'm-kpi-box', 'data-mobile-month-net': '1' },
        el('span', { class: 'm-kpi-label' }, 'Resultado del mes'),
        el(
          'strong',
          { class: `m-kpi-val m-num ${fin.monthly_net_cents >= 0 ? 'is-pos' : 'is-neg'}` },
          formatMoney(fin.monthly_net_cents, cur, state.privacy)
        ),
        el('span', { class: 'm-kpi-sub m-num' }, `Gastos: ${formatMoney(fin.monthly_expense_cents, cur, state.privacy)}`)
      )
    );

    const addTxCta = el(
      'button',
      {
        type: 'button',
        class: 'm-btn is-primary is-block',
        'data-mobile-add-tx-btn': '1',
        onClick: () => {
          state.openSheet = 'new_tx';
          render();
        },
      },
      '＋ Movimiento rápido'
    );

    // Obligaciones fijas pendientes (ventana 7 días)
    const obs = fin.obligations_7d || [];
    const obligationsCard = el(
      'section',
      { class: 'm-card', 'data-mobile-obligations': '1' },
      el(
        'div',
        { class: 'm-card-head' },
        el('h3', { class: 'm-card-title' }, 'Obligaciones (7 días)'),
        el('span', { class: `m-pill m-num ${obs.length > 0 ? 'is-warn' : 'is-pos'}` }, obs.length > 0 ? `${obs.length} pend.` : 'Al día')
      ),
      obs.length > 0
        ? el(
            'div',
            { class: 'm-list' },
            ...obs.map((ob) => {
              const dl = Number.isFinite(Number(ob.days_left)) ? Number(ob.days_left) : 0;
              const gd = Number.isFinite(Number(ob.grace_days)) ? Number(ob.grace_days) : 3;
              const inGrace = Boolean(ob.in_grace_period || (dl < 0 && gd > 0 && Math.abs(dl) <= gd));
              const dueHint = inGrace
                ? `En gracia · ${Math.max(0, gd - Math.abs(dl))}d rest.`
                : dl < 0
                  ? `Vencido hace ${Math.abs(dl)}d`
                  : dl === 0
                    ? 'Vence hoy'
                    : `En ${dl}d`;
              return el(
                'div',
                { class: 'm-row' },
                el(
                  'div',
                  { class: 'm-row-main' },
                  el(
                    'div',
                    { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
                    el('strong', { class: 'm-row-title' }, ob.name),
                    el('span', { class: `m-pill ${inGrace || dl <= 2 ? 'is-warn' : ''}`, style: { fontSize: '10.5px', padding: '1px 7px' } }, dueHint)
                  ),
                  el('span', { class: 'm-row-sub m-num' }, `${ob.due_date} · ${formatMoney(ob.amount_cents, cur, state.privacy)}`)
                ),
                el(
                  'div',
                  { style: { display: 'flex', gap: '6px' } },
                  el('button', {
                    type: 'button',
                    class: 'm-btn is-sm',
                    title: 'Reprogramar día',
                    onClick: () => {
                      state.rescheduleOb = ob;
                      state.openSheet = 'reschedule';
                      render();
                    },
                  }, '📅'),
                  el('button', {
                    type: 'button',
                    class: 'm-btn is-sm is-pos',
                    onClick: async () => {
                      const txId = uuidv4();
                      fin.obligations_7d = fin.obligations_7d.filter((x) => x.id !== ob.id);
                      fin.net_balance_cents -= ob.amount_cents;
                      fin.monthly_expense_cents += ob.amount_cents;
                      fin.monthly_net_cents -= ob.amount_cents;
                      await enqueueOp('finance.obligation.confirm', {
                        id: ob.id,
                        amount_cents: ob.amount_cents,
                        account_id: ob.account_id,
                        date: todayIso(),
                        tx_id: txId,
                      });
                      showToast(`Confirmado: ${ob.name}`);
                      render();
                    },
                  }, 'Confirmar')
                )
              );
            })
          )
        : el('div', { class: 'm-empty' }, 'Sin vencimientos fijos pendientes en los próximos 7 días.')
    );

    // Vaquita (saldos abiertos)
    const openDebts = (fin.vaquita_debts || []).filter((d) => d.status !== 'settled');
    const vaquitaCard = el(
      'section',
      { class: 'm-card', 'data-mobile-vaquita': '1' },
      el(
        'div',
        { class: 'm-card-head' },
        el('h3', { class: 'm-card-title' }, 'Vaquita con amigos'),
        el('span', { class: 'm-pill m-num' }, `${openDebts.length}`)
      ),
      openDebts.length > 0
        ? el(
            'div',
            { class: 'm-list' },
            ...openDebts.map((d) => {
              const rem = Math.max(0, (d.amount_cents || 0) - (d.paid_cents || 0));
              const owesMe = d.direction !== 'i_owe';
              return el(
                'div',
                { class: 'm-row' },
                el(
                  'div',
                  { class: 'm-row-main' },
                  el('strong', { class: 'm-row-title' }, d.person),
                  el('span', { class: 'm-row-sub' }, `${owesMe ? 'Te debe' : 'Le debés'} · ${d.note || 'Vaquita'}`)
                ),
                el('span', { class: `m-pill m-num ${owesMe ? 'is-pos' : 'is-neg'}` }, formatMoney(rem, cur, state.privacy)),
                el('button', {
                  type: 'button',
                  class: 'm-btn is-sm',
                  onClick: async () => {
                    d.status = 'settled';
                    d.paid_cents = d.amount_cents;
                    await enqueueOp('finance.vaquita.settle', { id: d.id });
                    showToast(`Saldado con ${d.person}`);
                    render();
                  },
                }, 'Saldar')
              );
            })
          )
        : el('div', { class: 'm-empty' }, 'No hay saldos pendientes en Vaquita.')
    );

    // Últimos movimientos
    const recentTx = (fin.recent_transactions || []).slice(0, 8);
    const recentCard = el(
      'section',
      { class: 'm-card' },
      el(
        'div',
        { class: 'm-card-head' },
        el('h3', { class: 'm-card-title' }, 'Últimos movimientos'),
        el('span', { class: 'm-pill m-num' }, `${recentTx.length}`)
      ),
      recentTx.length > 0
        ? el(
            'div',
            { class: 'm-list' },
            ...recentTx.map((tx) => {
              const isInc = tx.kind === 'income';
              return el(
                'div',
                { class: 'm-row' },
                el(
                  'div',
                  { class: 'm-row-main' },
                  el('strong', { class: 'm-row-title' }, tx.concept || tx.category),
                  el('span', { class: 'm-row-sub' }, `${tx.category} · ${tx.date}`)
                ),
                el(
                  'strong',
                  { class: `m-num ${isInc ? 'is-pos' : 'is-neg'}`, style: { fontSize: '13.5px', color: isInc ? 'var(--pos)' : 'var(--neg)' } },
                  `${isInc ? '+' : '-'}${formatMoney(tx.amount_cents, cur, state.privacy)}`
                )
              );
            })
          )
        : el('div', { class: 'm-empty' }, 'Aún no registraste movimientos.')
    );

    return [heroCard, kpiGrid, addTxCta, obligationsCard, vaquitaCard, recentCard];
  }

  // =========================================================================
  // PESTAÑA 2: COMPRAS (Lista sincronizada con Despensa y Stock)
  // =========================================================================
  function renderShoppingTab() {
    const snap = state.snapshot || emptySnapshot();
    const fin = snap.finance;
    const cur = fin.currency || 'ARS';
    const items = fin.shopping_list || [];

    const addInp = el('input', {
      type: 'text',
      class: 'm-input',
      placeholder: 'Agregar producto (ej. Leche x2)…',
      'data-mobile-shop-add-inp': '1',
    });

    const addItem = async () => {
      const name = String(addInp.value || '').trim();
      if (!name) return;
      const newItem = {
        id: `shop_${uuidv4().slice(0, 8)}`,
        stock_item_id: null,
        name,
        category: 'Supermercado',
        qty: 1,
        unit: 'u',
        est_cents: 0,
        actual_cents: 0,
        checked: false,
        source: 'manual',
      };
      fin.shopping_list.unshift(newItem);
      addInp.value = '';
      await enqueueOp('shopping.item.add', newItem);
      showToast(`Agregado: ${name}`);
      render();
    };

    const addCard = el(
      'section',
      { class: 'm-card' },
      el(
        'div',
        { class: 'm-card-head' },
        el('h3', { class: 'm-card-title' }, 'Lista del Supermercado'),
        el('span', { class: 'm-pill m-num' }, `${items.length} ítems`)
      ),
      el(
        'div',
        { style: { display: 'flex', gap: '8px' } },
        addInp,
        el('button', { type: 'button', class: 'm-btn is-primary', onClick: addItem, 'data-mobile-shop-add-btn': '1' }, '＋')
      )
    );

    const checkedItems = items.filter((it) => it.checked);
    const totalCheckedCents = checkedItems.reduce((acc, it) => acc + Math.max(0, Number(it.actual_cents ?? it.est_cents ?? 0)), 0);

    const listCard = el(
      'section',
      { class: 'm-card', 'data-mobile-shop-list': '1' },
      items.length > 0
        ? el(
            'div',
            { class: 'm-list' },
            ...items.map((it) =>
              el(
                'div',
                { class: `m-shop-row${it.checked ? ' is-checked' : ''}`, 'data-shop-item-id': it.id },
                el(
                  'button',
                  {
                    type: 'button',
                    class: 'm-shop-check',
                    'aria-label': `Tildar ${it.name}`,
                    'data-shop-toggle': it.id,
                    onClick: () => {
                      it.checked = !it.checked;
                      persistSnapshot();
                      render();
                    },
                  },
                  it.checked ? '✓' : ''
                ),
                el(
                  'div',
                  { class: 'm-row-main' },
                  el('strong', { class: 'm-row-title', style: it.checked ? { textDecoration: 'line-through' } : null }, it.name),
                  el('span', { class: 'm-row-sub' }, `${it.qty || 1} ${it.unit || 'u'} · ${it.source === 'stock' ? 'Reposición despensa' : 'Lista manual'}`)
                ),
                el('input', {
                  type: 'number',
                  inputmode: 'decimal',
                  class: 'm-shop-price-inp m-num',
                  placeholder: '$ Real',
                  'data-shop-price': it.id,
                  value: (Number(it.actual_cents ?? it.est_cents ?? 0) / 100) || '',
                  onInput: (e) => {
                    const v = parseFloat(String(e.target.value || '0').replace(',', '.'));
                    it.actual_cents = Number.isFinite(v) && v >= 0 ? Math.round(v * 100) : 0;
                    persistSnapshot();
                    const totEl = document.querySelector('[data-shop-checkout-total="1"]');
                    if (totEl) {
                      const nextTot = items.filter((x) => x.checked).reduce((s, x) => s + Number(x.actual_cents || 0), 0);
                      totEl.textContent = formatMoney(nextTot, cur, state.privacy);
                    }
                  },
                })
              )
            )
          )
        : el('div', { class: 'm-empty' }, 'Tu lista está vacía. Agregá productos o reponé desde Despensa.')
    );

    const checkoutBar = checkedItems.length > 0
      ? el(
          'div',
          { class: 'm-shop-checkout', 'data-mobile-shop-checkout': '1' },
          el(
            'div',
            null,
            el('div', { class: 'm-row-sub' }, `${checkedItems.length} tildado(s)`),
            el('strong', { class: 'm-num', style: { fontSize: '18px' }, 'data-shop-checkout-total': '1' }, formatMoney(totalCheckedCents, cur, state.privacy))
          ),
          el(
            'button',
            {
              type: 'button',
              class: 'm-btn is-pos',
              'data-mobile-confirm-purchase': '1',
              onClick: async () => {
                const bought = checkedItems.map((x) => ({ ...x }));
                const tot = bought.reduce((s, x) => s + Math.max(0, Number(x.actual_cents ?? x.est_cents ?? 0)), 0);
                const txId = uuidv4();
                fin.shopping_list = items.filter((x) => !x.checked);
                if (tot > 0) {
                  fin.net_balance_cents -= tot;
                  fin.monthly_expense_cents += tot;
                  fin.monthly_net_cents -= tot;
                  fin.recent_transactions.unshift({
                    id: txId,
                    kind: 'expense',
                    amount_cents: tot,
                    category: 'Supermercado',
                    concept: `Compra supermercado (${bought.slice(0, 2).map((x) => x.name).join(', ')})`,
                    date: todayIso(),
                    account_id: fin.accounts?.[0]?.id || null,
                    updated_at: nowIso(),
                  });
                }
                await enqueueOp('shopping.confirm_purchase', {
                  items: bought,
                  total_cents: tot,
                  date: todayIso(),
                  account_id: fin.accounts?.[0]?.id || null,
                  tx_id: txId,
                });
                showToast(`Compra confirmada (${bought.length} ítems).`);
                render();
              },
            },
            'Confirmar compra'
          )
        )
      : null;

    return [addCard, listCard, checkoutBar].filter(Boolean);
  }

  // =========================================================================
  // PESTAÑA 3: ENTRETENIMIENTO (En curso +1, Para ver, Filtros y Ruleta)
  // =========================================================================
  function drawRouletteCanvas(canvas, items, angleRad) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const r = Math.min(cx, cy) - 8;
    ctx.clearRect(0, 0, w, h);

    const list = items.length > 0 ? items : ['Agregá obras o juegos'];
    const slice = (Math.PI * 2) / list.length;
    const palette = ['#6366f1', '#8b5cf6', '#0ea5e9', '#10b981', '#f59e0b', '#ec4899', '#14b8a6', '#f97316'];

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angleRad);
    list.forEach((label, i) => {
      const a0 = i * slice;
      const a1 = a0 + slice;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, r, a0, a1);
      ctx.closePath();
      ctx.fillStyle = palette[i % palette.length];
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(10,13,20,0.45)';
      ctx.stroke();

      ctx.save();
      ctx.rotate(a0 + slice / 2);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 12px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      const clean = String(label).slice(0, 18);
      ctx.fillText(clean, r - 14, 0);
      ctx.restore();
    });
    ctx.restore();

    ctx.beginPath();
    ctx.arc(cx, cy, 20, 0, Math.PI * 2);
    ctx.fillStyle = '#0f172a';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
  }

  function renderMediaTab() {
    const snap = state.snapshot || emptySnapshot();
    const allMedia = snap.entertainment?.media || [];
    const bgItems = snap.entertainment?.board_games?.items || [];

    const subTabs = [
      { id: 'watching', label: `En curso (${allMedia.filter((m) => m.status === 'watching').length})` },
      { id: 'pending', label: `Para ver (${allMedia.filter((m) => m.status === 'pending').length})` },
      { id: 'all', label: 'Catálogo' },
      { id: 'roulette', label: '🎡 Ruleta' },
    ];

    const segBar = el(
      'div',
      { class: 'm-seg' },
      ...subTabs.map((st) =>
        el('button', {
          type: 'button',
          class: `m-seg-btn${state.mediaSubTab === st.id ? ' is-active' : ''}`,
          'data-mobile-media-subtab': st.id,
          onClick: () => {
            state.mediaSubTab = st.id;
            render();
          },
        }, st.label)
      )
    );

    const filterMedia = (list) => {
      const q = state.mediaSearch.trim().toLowerCase();
      return list.filter((m) => {
        if (state.mediaFavOnly && !m.favorite) return false;
        if (state.mediaKindFilter !== 'all' && String(m.kind || '').toLowerCase() !== state.mediaKindFilter) return false;
        if (q && !String(m.title || '').toLowerCase().includes(q) && !String(m.platform || '').toLowerCase().includes(q)) return false;
        return true;
      });
    };

    if (state.mediaSubTab === 'roulette') {
      const pool = state.rouletteSource === 'games'
        ? bgItems.map((g) => g.name)
        : filterMedia(allMedia.filter((m) => m.status === 'pending' || m.status === 'watching')).map((m) => m.title);
      const canvas = el('canvas', { class: 'm-roulette-canvas', width: '280', height: '280', 'data-mobile-roulette-canvas': '1' });
      window.requestAnimationFrame(() => drawRouletteCanvas(canvas, pool.slice(0, 14), state.rouletteAngle));

      const spinWheel = () => {
        if (state.rouletteSpinning || pool.length === 0) return;
        const activePool = pool.slice(0, 14);
        state.rouletteSpinning = true;
        const startAngle = state.rouletteAngle;
        const extra = (Math.PI * 2) * (4 + Math.random() * 3) + Math.random() * Math.PI * 2;
        const duration = 2600;
        const t0 = performance.now();
        const step = (now) => {
          const p = Math.min(1, (now - t0) / duration);
          const ease = 1 - Math.pow(1 - p, 3);
          state.rouletteAngle = startAngle + extra * ease;
          drawRouletteCanvas(canvas, activePool, state.rouletteAngle);
          if (p < 1) {
            window.requestAnimationFrame(step);
          } else {
            state.rouletteSpinning = false;
            const norm = (((-Math.PI / 2 - state.rouletteAngle) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
            const idx = Math.floor(norm / ((Math.PI * 2) / activePool.length)) % activePool.length;
            state.rouletteWinner = activePool[idx] || '';
            showToast(`🎲 Salió: ${state.rouletteWinner}`);
            render();
          }
        };
        window.requestAnimationFrame(step);
      };

      return [
        segBar,
        el(
          'section',
          { class: 'm-card' },
          el(
            'div',
            { class: 'm-card-head' },
            el('h3', { class: 'm-card-title' }, 'Ruleta táctil offline'),
            el(
              'div',
              { class: 'm-chips' },
              el('button', {
                type: 'button',
                class: `m-chip${state.rouletteSource === 'media' ? ' is-active' : ''}`,
                onClick: () => { state.rouletteSource = 'media'; render(); },
              }, 'Catálogo'),
              el('button', {
                type: 'button',
                class: `m-chip${state.rouletteSource === 'games' ? ' is-active' : ''}`,
                onClick: () => { state.rouletteSource = 'games'; render(); },
              }, 'Juegos')
            )
          ),
          el(
            'div',
            { class: 'm-roulette-wrap' },
            el('div', { class: 'm-roulette-stage' }, el('div', { class: 'm-roulette-pointer' }), canvas),
            state.rouletteWinner
              ? el('div', { class: 'm-pill is-accent', style: { fontSize: '14px', padding: '6px 14px' } }, `🎯 ${state.rouletteWinner}`)
              : null,
            el('button', {
              type: 'button',
              class: 'm-btn is-primary is-block',
              'data-mobile-roulette-spin': '1',
              onClick: spinWheel,
            }, pool.length > 0 ? '🎡 Girar Ruleta' : 'Agregá ítems para girar')
          )
        ),
      ];
    }

    const searchBar = el('input', {
      type: 'search',
      class: 'm-input',
      'data-mobile-media-search': '1',
      placeholder: 'Buscar serie, anime, película o plataforma…',
      value: state.mediaSearch,
      onInput: (e) => {
        const val = e.target.value;
        const pos = e.target.selectionStart;
        state.mediaSearch = val;
        render();
        const nextInp = document.querySelector('[data-mobile-media-search="1"]');
        if (nextInp) {
          nextInp.focus();
          try {
            if (typeof pos === 'number') nextInp.setSelectionRange(pos, pos);
          } catch {}
        }
      },
    });

    const kindChips = [
      { id: 'all', lbl: 'Todas' },
      { id: 'anime', lbl: 'Anime' },
      { id: 'series', lbl: 'Serie' },
      { id: 'movie', lbl: 'Película' },
      { id: 'book', lbl: 'Libro' },
    ];
    const filtersRow = el(
      'div',
      { class: 'm-chips' },
      ...kindChips.map((k) =>
        el('button', {
          type: 'button',
          class: `m-chip${state.mediaKindFilter === k.id ? ' is-active' : ''}`,
          onClick: () => { state.mediaKindFilter = k.id; render(); },
        }, k.lbl)
      ),
      el('button', {
        type: 'button',
        class: `m-chip${state.mediaFavOnly ? ' is-active' : ''}`,
        onClick: () => { state.mediaFavOnly = !state.mediaFavOnly; render(); },
      }, '★ Favoritas')
    );

    const baseList = state.mediaSubTab === 'watching'
      ? allMedia.filter((m) => m.status === 'watching')
      : state.mediaSubTab === 'pending'
        ? allMedia.filter((m) => m.status === 'pending')
        : allMedia;
    const shown = filterMedia(baseList);

    const listCard = el(
      'section',
      { class: 'm-card', 'data-mobile-media-list': '1' },
      shown.length > 0
        ? el(
            'div',
            { class: 'm-list' },
            ...shown.slice(0, 60).map((m) => {
              const ep = Math.max(0, Number(m.episode || 0));
              const tot = Math.max(1, Number(m.totalEpisodes || 1));
              const pct = Math.min(100, Math.round((ep / tot) * 100));
              return el(
                'div',
                { class: 'm-row', 'data-mobile-media-id': m.id },
                el(
                  'div',
                  { class: 'm-row-main' },
                  el('strong', { class: 'm-row-title' }, `${m.favorite ? '★ ' : ''}${m.title}`),
                  el('span', { class: 'm-row-sub m-num' }, `${m.platform || m.kind || 'Media'} · T${m.season || 1} E${ep}/${tot} (${pct}%)`),
                  el('div', { class: 'm-prog-track' }, el('div', { class: 'm-prog-fill', style: { width: `${Math.max(4, pct)}%` } }))
                ),
                m.status === 'pending'
                  ? el('button', {
                      type: 'button',
                      class: 'm-btn is-sm is-primary',
                      'data-mobile-media-start': m.id,
                      onClick: async () => {
                        m.status = 'watching';
                        m.updatedAt = todayIso();
                        await enqueueOp('entertainment.media.update', {
                          id: m.id,
                          status: 'watching',
                          updatedAt: nowIso(),
                        });
                        showToast(`▶ Empezaste ${m.title}`);
                        render();
                      },
                    }, '▶ Empezar')
                  : el('button', {
                      type: 'button',
                      class: 'm-plus-btn m-num',
                      'data-mobile-media-plus': m.id,
                      onClick: async () => {
                        const nextEp = Math.min(tot, ep + 1);
                        m.episode = nextEp;
                        m.watchedDate = todayIso();
                        m.updatedAt = todayIso();
                        if (nextEp >= tot) {
                          m.status = 'completed';
                          m.completedAt = todayIso();
                        }
                        await enqueueOp('entertainment.media.update', {
                          id: m.id,
                          episode: nextEp,
                          status: m.status,
                          watchedDate: m.watchedDate,
                          completedAt: m.completedAt || '',
                          updatedAt: nowIso(),
                          delta_ep: 1,
                        });
                        showToast(`${m.title}: E${nextEp}/${tot}`);
                        render();
                      },
                    }, '+1')
              );
            })
          )
        : el('div', { class: 'm-empty' }, 'No hay obras en esta vista.')
    );

    return [segBar, searchBar, filtersRow, listCard];
  }

  // =========================================================================
  // PESTAÑA 4: JUEGOS DE MESA Y 3 ANOTADORES TÁCTILES (Truco, Generala, Puntos)
  // =========================================================================
  function buildMatchstickSquareSvg(count) {
    const c = Math.max(0, Math.min(5, count));
    const lines = [];
    const col = '#f59e0b';
    const head = '#ef4444';
    const drawStick = (x1, y1, x2, y2) => {
      lines.push(svgEl('line', { x1, y1, x2, y2, stroke: col, 'stroke-width': '3.5', 'stroke-linecap': 'round' }));
      lines.push(svgEl('circle', { cx: x2, cy: y2, r: '2.5', fill: head }));
    };
    if (c >= 1) drawStick(8, 36, 8, 8);
    if (c >= 2) drawStick(8, 8, 36, 8);
    if (c >= 3) drawStick(36, 8, 36, 36);
    if (c >= 4) drawStick(36, 36, 8, 36);
    if (c >= 5) drawStick(10, 34, 34, 10);
    return svgEl('svg', { width: '44', height: '44', viewBox: '0 0 44 44' }, ...lines);
  }

  function buildTrucoColumn(sideKey) {
    const t = state.truco;
    const isA = sideKey === 'a';
    const score = isA ? t.aScore : t.bScore;
    const half = t.maxPts / 2;
    const isBuenas = score > half;
    const shownPts = isBuenas ? score - half : score;
    const squares = [];
    let rem = shownPts;
    for (let i = 0; i < 3; i += 1) {
      if (rem > 0) {
        squares.push(buildMatchstickSquareSvg(Math.min(5, rem)));
        rem -= 5;
      }
    }

    return el(
      'div',
      { class: 'm-truco-col' },
      el('input', {
        type: 'text',
        class: 'm-truco-name',
        value: isA ? t.aName : t.bName,
        onInput: (e) => { if (isA) t.aName = e.target.value; else t.bName = e.target.value; },
      }),
      el('span', { class: `m-pill ${isBuenas ? 'is-pos' : 'is-warn'}` }, isBuenas ? 'Buenas' : 'Malas'),
      el('strong', { class: 'm-truco-score m-num', [`data-truco-score-${sideKey}`]: '1' }, String(score)),
      el('div', { class: 'm-truco-squares' }, ...squares),
      el(
        'div',
        { class: 'm-truco-btns' },
        el('button', {
          type: 'button',
          class: 'm-btn',
          onClick: () => {
            if (isA) t.aScore = Math.max(0, t.aScore - 1);
            else t.bScore = Math.max(0, t.bScore - 1);
            render();
          },
        }, '−'),
        el('button', {
          type: 'button',
          class: 'm-btn is-primary',
          [`data-truco-plus-${sideKey}`]: '1',
          onClick: () => {
            if (isA) t.aScore = Math.min(t.maxPts, t.aScore + 1);
            else t.bScore = Math.min(t.maxPts, t.bScore + 1);
            render();
          },
        }, '+1')
      )
    );
  }

  function renderGamesTab() {
    const snap = state.snapshot || emptySnapshot();
    const bg = snap.entertainment?.board_games || { items: [], matches: [], ranking: [] };

    const seg = el(
      'div',
      { class: 'm-seg' },
      ...[
        { id: 'truco', label: 'Truco' },
        { id: 'generala', label: 'Generala' },
        { id: 'points', label: 'Puntos' },
        { id: 'ranking', label: '🏆 Ranking' },
      ].map((s) =>
        el('button', {
          type: 'button',
          class: `m-seg-btn${state.gameSubTab === s.id ? ' is-active' : ''}`,
          'data-mobile-game-subtab': s.id,
          onClick: () => { state.gameSubTab = s.id; render(); },
        }, s.label)
      )
    );

    const saveMatchToQueue = async ({ gameName, mode, players, winCondition = 'highest' }) => {
      const maxS = Math.max(...players.map((p) => Number(p.score || 0)));
      const minS = Math.min(...players.map((p) => Number(p.score || 0)));
      const winVal = winCondition === 'lowest' ? minS : maxS;
      const finalPlayers = players.map((p) => ({
        name: String(p.name || 'Jugador').trim() || 'Jugador',
        score: Number(p.score || 0),
        is_winner: Number(p.score || 0) === winVal,
      }));
      const matchObj = {
        id: `bgm_${uuidv4().slice(0, 10)}`,
        game_id: null,
        game_name: gameName,
        date: todayIso(),
        mode,
        win_condition: winCondition,
        players: finalPlayers,
        notes: 'Registrada desde Apex Móvil',
      };
      bg.matches.unshift(matchObj);
      // Recalcular ranking en vivo
      const tally = new Map();
      for (const m of bg.matches) {
        for (const pl of m.players || []) {
          const prev = tally.get(pl.name) || { name: pl.name, wins: 0, played: 0 };
          prev.played += 1;
          if (pl.is_winner) prev.wins += 1;
          tally.set(pl.name, prev);
        }
      }
      bg.ranking = Array.from(tally.values()).sort((a, b) => b.wins - a.wins || b.played - a.played);
      await enqueueOp('boardgames.match.add', matchObj);
      showToast(`Partida de ${gameName} guardada 🏆`);
      render();
    };

    if (state.gameSubTab === 'truco') {
      const t = state.truco;
      return [
        seg,
        el(
          'section',
          { class: 'm-card', 'data-mobile-truco': '1' },
          el(
            'div',
            { class: 'm-card-head' },
            el('h3', { class: 'm-card-title' }, `Anotador de Truco (${t.maxPts})`),
            el(
              'div',
              { class: 'm-chips' },
              el('button', { type: 'button', class: `m-chip${t.maxPts === 15 ? ' is-active' : ''}`, onClick: () => { t.maxPts = 15; t.aScore = Math.min(15, t.aScore); t.bScore = Math.min(15, t.bScore); render(); } }, 'A 15'),
              el('button', { type: 'button', class: `m-chip${t.maxPts === 30 ? ' is-active' : ''}`, onClick: () => { t.maxPts = 30; render(); } }, 'A 30')
            )
          ),
          el('div', { class: 'm-truco-board' }, buildTrucoColumn('a'), buildTrucoColumn('b')),
          el(
            'div',
            { style: { display: 'flex', gap: '8px', marginTop: '14px' } },
            el('button', { type: 'button', class: 'm-btn', style: { flex: '1' }, onClick: () => { t.aScore = 0; t.bScore = 0; render(); } }, 'Reiniciar'),
            el('button', {
              type: 'button',
              class: 'm-btn is-primary',
              style: { flex: '1.6' },
              'data-truco-save': '1',
              onClick: () => saveMatchToQueue({
                gameName: `Truco a ${t.maxPts}`,
                mode: 'truco',
                players: [
                  { name: t.aName || 'Nosotros', score: t.aScore },
                  { name: t.bName || 'Ellos', score: t.bScore },
                ],
              }),
            }, 'Guardar partida')
          )
        ),
      ];
    }

    if (state.gameSubTab === 'generala') {
      const g = state.generala;
      const cats = [
        { id: '1', lbl: '1', vals: [0, 1, 2, 3, 4, 5, 'X'] },
        { id: '2', lbl: '2', vals: [0, 2, 4, 6, 8, 10, 'X'] },
        { id: '3', lbl: '3', vals: [0, 3, 6, 9, 12, 15, 'X'] },
        { id: '4', lbl: '4', vals: [0, 4, 8, 12, 16, 20, 'X'] },
        { id: '5', lbl: '5', vals: [0, 5, 10, 15, 20, 25, 'X'] },
        { id: '6', lbl: '6', vals: [0, 6, 12, 18, 24, 30, 'X'] },
        { id: 'esc', lbl: 'Escalera', vals: [0, 20, 25, 'X'] },
        { id: 'full', lbl: 'Full', vals: [0, 30, 35, 'X'] },
        { id: 'pok', lbl: 'Poker', vals: [0, 40, 45, 'X'] },
        { id: 'gen', lbl: 'Generala', vals: [0, 50, 55, 'X'] },
        { id: 'dgen', lbl: 'Doble Gen.', vals: [0, 100, 'X'] },
      ];
      const playerTotal = (pIdx) => cats.reduce((sum, c) => {
        const v = g.scores[`${pIdx}:${c.id}`];
        return sum + (typeof v === 'number' ? v : 0);
      }, 0);

      return [
        seg,
        el(
          'section',
          { class: 'm-card', 'data-mobile-generala': '1' },
          el(
            'div',
            { class: 'm-card-head' },
            el('h3', { class: 'm-card-title' }, 'Generala (2–6 jug.)'),
            el(
              'div',
              { class: 'm-chips' },
              g.players.length > 2
                ? el('button', {
              type: 'button',
              class: 'm-chip',
              onClick: () => {
                const removedIdx = g.players.length - 1;
                g.players.pop();
                if (g.scores && typeof g.scores === 'object') {
                  const prefix = `${removedIdx}:`;
                  for (const k of Object.keys(g.scores)) {
                    if (k.startsWith(prefix)) delete g.scores[k];
                  }
                }
                render();
              },
            }, '− Jug.')
                : null,
              g.players.length < 6
                ? el('button', { type: 'button', class: 'm-chip is-active', onClick: () => { g.players.push(`Jug. ${g.players.length + 1}`); render(); } }, '+ Jug.')
                : null
            )
          ),
          el(
            'div',
            { class: 'm-generala-scroll' },
            el(
              'table',
              { class: 'm-generala-table' },
              el(
                'thead',
                null,
                el(
                  'tr',
                  null,
                  el('th', null, 'Jugada'),
                  ...g.players.map((pName, idx) =>
                    el('th', null, el('input', {
                      type: 'text',
                      value: pName,
                      style: { width: '64px', border: 'none', background: 'transparent', color: 'var(--ink-1)', fontWeight: '700', textAlign: 'center', fontSize: '12px' },
                      onInput: (e) => { g.players[idx] = e.target.value; },
                    }))
                  )
                )
              ),
              el(
                'tbody',
                null,
                ...cats.map((c) =>
                  el(
                    'tr',
                    null,
                    el('td', null, c.lbl),
                    ...g.players.map((_, pIdx) => {
                      const key = `${pIdx}:${c.id}`;
                      const curVal = g.scores[key] ?? 0;
                      return el(
                        'td',
                        null,
                        el('button', {
                          type: 'button',
                          class: `m-gen-cell-btn m-num${curVal === 'X' ? ' is-cross' : curVal > 0 ? ' is-scored' : ''}`,
                          onClick: () => {
                            const pos = c.vals.indexOf(curVal);
                            g.scores[key] = c.vals[(pos + 1) % c.vals.length];
                            render();
                          },
                        }, curVal === 0 ? '—' : String(curVal))
                      );
                    })
                  )
                ),
                el(
                  'tr',
                  null,
                  el('td', null, 'TOTAL'),
                  ...g.players.map((_, pIdx) => el('td', { class: 'm-num', style: { fontWeight: '800', fontSize: '14px', color: 'var(--accent)' } }, String(playerTotal(pIdx))))
                )
              )
            )
          ),
          el(
            'div',
            { style: { display: 'flex', gap: '8px', marginTop: '12px' } },
            el('button', { type: 'button', class: 'm-btn', style: { flex: '1' }, onClick: () => { g.scores = {}; render(); } }, 'Limpiar'),
            el('button', {
              type: 'button',
              class: 'm-btn is-primary',
              style: { flex: '1.6' },
              onClick: () => saveMatchToQueue({
                gameName: 'Generala',
                mode: 'generala',
                players: g.players.map((name, idx) => ({ name, score: playerTotal(idx) })),
              }),
            }, 'Guardar partida')
          )
        ),
      ];
    }

    if (state.gameSubTab === 'points') {
      const pt = state.points;
      return [
        seg,
        el(
          'section',
          { class: 'm-card', 'data-mobile-points': '1' },
          el(
            'div',
            { class: 'm-card-head' },
            el('h3', { class: 'm-card-title' }, 'Puntos genéricos'),
            el('button', {
              type: 'button',
              class: 'm-chip is-active',
              onClick: () => {
                if (pt.players.length < 8) {
                  pt.players.push({ name: `Jugador ${pt.players.length + 1}`, score: 0 });
                  render();
                }
              },
            }, '+ Jugador')
          ),
          el('input', {
            type: 'text',
            class: 'm-input',
            style: { marginBottom: '10px' },
            placeholder: 'Nombre del juego (ej. UNO, Catan, Chinchón)…',
            value: pt.gameName,
            onInput: (e) => { pt.gameName = e.target.value; },
          }),
          el(
            'div',
            { class: 'm-list' },
            ...pt.players.map((pl, idx) =>
              el(
                'div',
                { class: 'm-row' },
                el('input', {
                  type: 'text',
                  value: pl.name,
                  style: { width: '96px', border: 'none', background: 'transparent', color: 'var(--ink-1)', fontWeight: '700', fontSize: '13.5px' },
                  onInput: (e) => { pl.name = e.target.value; },
                }),
                el('strong', { class: 'm-num', style: { fontSize: '20px', minWidth: '40px', textAlign: 'center' } }, String(pl.score)),
                el(
                  'div',
                  { style: { display: 'flex', gap: '4px' } },
                  el('button', { type: 'button', class: 'm-btn is-sm', onClick: () => { pl.score -= 1; render(); } }, '−1'),
                  el('button', { type: 'button', class: 'm-btn is-sm is-primary', onClick: () => { pl.score += 1; render(); } }, '+1'),
                  el('button', { type: 'button', class: 'm-btn is-sm is-primary', onClick: () => { pl.score += 5; render(); } }, '+5'),
                  pt.players.length > 2
                    ? el('button', { type: 'button', class: 'm-btn is-sm', onClick: () => { pt.players.splice(idx, 1); render(); } }, '✕')
                    : null
                )
              )
            )
          ),
          el(
            'div',
            { style: { display: 'flex', gap: '8px', marginTop: '12px' } },
            el('button', { type: 'button', class: 'm-btn', style: { flex: '1' }, onClick: () => { pt.players.forEach((p) => { p.score = 0; }); render(); } }, 'Cero'),
            el('button', {
              type: 'button',
              class: 'm-btn is-primary',
              style: { flex: '1.6' },
              onClick: () => saveMatchToQueue({
                gameName: pt.gameName.trim() || 'Partida de puntos',
                mode: 'points',
                winCondition: pt.winCondition,
                players: pt.players,
              }),
            }, 'Guardar partida')
          )
        ),
      ];
    }

    // Sub-tab Ranking & Historial
    const ranking = bg.ranking || [];
    const matches = bg.matches || [];
    return [
      seg,
      el(
        'section',
        { class: 'm-card', 'data-mobile-ranking': '1' },
        el('div', { class: 'm-card-head' }, el('h3', { class: 'm-card-title' }, '🏆 Ranking de victorias')),
        ranking.length > 0
          ? el(
              'div',
              { class: 'm-list' },
              ...ranking.map((r, i) =>
                el(
                  'div',
                  { class: 'm-row' },
                  el('strong', { class: 'm-num', style: { width: '28px', color: i === 0 ? 'var(--warn)' : 'var(--ink-3)' } }, `#${i + 1}`),
                  el('div', { class: 'm-row-main' }, el('strong', { class: 'm-row-title' }, r.name), el('span', { class: 'm-row-sub m-num' }, `${r.played} partidas`)),
                  el('span', { class: 'm-pill is-pos m-num' }, `${r.wins} 🏆`)
                )
              )
            )
          : el('div', { class: 'm-empty' }, 'Guardá tu primera partida para armar el ranking.')
      ),
      el(
        'section',
        { class: 'm-card' },
        el('div', { class: 'm-card-head' }, el('h3', { class: 'm-card-title' }, 'Partidas recientes')),
        matches.length > 0
          ? el(
              'div',
              { class: 'm-list' },
              ...matches.slice(0, 12).map((m) =>
                el(
                  'div',
                  { class: 'm-row' },
                  el(
                    'div',
                    { class: 'm-row-main' },
                    el('strong', { class: 'm-row-title' }, m.game_name),
                    el('span', { class: 'm-row-sub' }, `${m.date} · ${(m.players || []).map((p) => `${p.name} (${p.score ?? 0})`).join(' vs ')}`)
                  )
                )
              )
            )
          : el('div', { class: 'm-empty' }, 'Sin partidas guardadas aún.')
      ),
    ];
  }

  // =========================================================================
  // BOTTOM SHEETS (+ Movimiento, Reprogramar Obligación, Cuenta/Sync)
  // =========================================================================
  function renderSheet() {
    if (!state.openSheet) return null;
    const snap = state.snapshot || emptySnapshot();
    const fin = snap.finance;

    if (state.openSheet === 'new_tx') {
      let txKind = 'expense';
      const defaultCats = ['Alimentación', 'Supermercado', 'Transporte', 'Entretenimiento', 'Servicios', 'Salud', 'Otros'];
      let selectedCat = defaultCats[0];
      let selectedAccId = fin.accounts?.[0]?.id || null;

      const nlInp = el('input', {
        type: 'text',
        class: 'm-input',
        placeholder: 'Ej: "$4500 café" o "+150000 sueldo"',
        'data-mobile-tx-nl': '1',
      });
      const amtInp = el('input', {
        type: 'number',
        inputmode: 'decimal',
        class: 'm-input is-amount m-num',
        placeholder: '0.00',
        'data-mobile-tx-amount': '1',
      });
      const noteInp = el('input', {
        type: 'text',
        class: 'm-input',
        placeholder: 'Nota rápida (ej. Café con amigos)…',
        'data-mobile-tx-note': '1',
      });

      const catWrap = el('div', { class: 'm-chips' });
      const paintCats = () => {
        catWrap.innerHTML = '';
        const list = txKind === 'income' ? ['Sueldo', 'Freelance', 'Reintegro', 'Ingresos'] : defaultCats;
        if (!list.includes(selectedCat)) selectedCat = list[0];
        list.forEach((c) => {
          catWrap.appendChild(el('button', {
            type: 'button',
            class: `m-chip${selectedCat === c ? ' is-active' : ''}`,
            onClick: () => { selectedCat = c; paintCats(); },
          }, c));
        });
      };
      paintCats();

      const accWrap = el('div', { class: 'm-chips' });
      const paintAccs = () => {
        accWrap.innerHTML = '';
        (fin.accounts || []).forEach((a) => {
          accWrap.appendChild(el('button', {
            type: 'button',
            class: `m-chip${selectedAccId === a.id ? ' is-active' : ''}`,
            onClick: () => { selectedAccId = a.id; paintAccs(); },
          }, a.name));
        });
      };
      paintAccs();

      nlInp.addEventListener('input', () => {
        const parsed = parseNaturalTx(nlInp.value);
        if (parsed) {
          txKind = parsed.kind;
          amtInp.value = String((parsed.amount_cents / 100).toFixed(2)).replace(/\.00$/, '');
          noteInp.value = parsed.concept;
          selectedCat = parsed.category;
          paintCats();
          const segBtns = kindSeg.querySelectorAll('.m-seg-btn');
          if (segBtns.length >= 2) {
            segBtns[0].classList.toggle('is-active', txKind === 'expense');
            segBtns[1].classList.toggle('is-active', txKind === 'income');
          }
        }
      });

      const submitTx = async () => {
        const num = parseFloat(String(amtInp.value || '0').replace(',', '.'));
        const amountCents = Math.round(num * 100);
        if (!Number.isFinite(amountCents) || amountCents <= 0) {
          showToast('Ingresá un monto válido.');
          return;
        }
        const txId = uuidv4();
        const concept = String(noteInp.value || '').trim() || selectedCat;
        const txObj = {
          id: txId,
          kind: txKind,
          amount_cents: amountCents,
          category: selectedCat,
          concept,
          date: todayIso(),
          account_id: selectedAccId,
          updated_at: nowIso(),
        };
        fin.recent_transactions.unshift(txObj);
        if (txKind === 'income') {
          fin.net_balance_cents += amountCents;
          fin.monthly_income_cents += amountCents;
          fin.monthly_net_cents += amountCents;
        } else {
          fin.net_balance_cents -= amountCents;
          fin.monthly_expense_cents += amountCents;
          fin.monthly_net_cents -= amountCents;
        }
        const acc = (fin.accounts || []).find((a) => a.id === selectedAccId);
        if (acc) acc.current_cents += txKind === 'income' ? amountCents : -amountCents;

        await enqueueOp('finance.tx.add', txObj);
        state.openSheet = null;
        showToast(`${txKind === 'income' ? 'Ingreso' : 'Gasto'} guardado offline ✓`);
        render();
      };

      const kindSeg = el(
        'div',
        { class: 'm-seg' },
        el('button', { type: 'button', class: `m-seg-btn${txKind === 'expense' ? ' is-active' : ''}`, onClick: (e) => { txKind = 'expense'; e.currentTarget.classList.add('is-active'); e.currentTarget.nextSibling.classList.remove('is-active'); paintCats(); } }, 'Gasto'),
        el('button', { type: 'button', class: `m-seg-btn${txKind === 'income' ? ' is-active' : ''}`, onClick: (e) => { txKind = 'income'; e.currentTarget.classList.add('is-active'); e.currentTarget.previousSibling.classList.remove('is-active'); paintCats(); } }, 'Ingreso')
      );

      return el(
        'div',
        { class: 'm-sheet-backdrop', onClick: (e) => { if (e.target === e.currentTarget) { state.openSheet = null; render(); } } },
        el(
          'div',
          { class: 'm-sheet', 'data-mobile-tx-sheet': '1' },
          el('div', { class: 'm-sheet-handle' }),
          el('h3', { class: 'm-card-title', style: { fontSize: '17px' } }, 'Nuevo movimiento'),
          nlInp,
          kindSeg,
          amtInp,
          catWrap,
          fin.accounts?.length ? accWrap : null,
          noteInp,
          el(
            'div',
            { style: { display: 'flex', gap: '8px', marginTop: '4px' } },
            el('button', { type: 'button', class: 'm-btn', style: { flex: '1' }, onClick: () => { state.openSheet = null; render(); } }, 'Cancelar'),
            el('button', { type: 'button', class: 'm-btn is-primary', style: { flex: '1.8' }, 'data-mobile-tx-save': '1', onClick: submitTx }, 'Guardar')
          )
        )
      );
    }

    if (state.openSheet === 'reschedule' && state.rescheduleOb) {
      const ob = state.rescheduleOb;
      const dateInp = el('input', { type: 'date', class: 'm-input', value: ob.due_date || todayIso() });
      return el(
        'div',
        { class: 'm-sheet-backdrop', onClick: (e) => { if (e.target === e.currentTarget) { state.openSheet = null; render(); } } },
        el(
          'div',
          { class: 'm-sheet' },
          el('div', { class: 'm-sheet-handle' }),
          el('h3', { class: 'm-card-title' }, `Reprogramar: ${ob.name}`),
          dateInp,
          el('button', {
            type: 'button',
            class: 'm-btn is-primary is-block',
            onClick: async () => {
              const nextDate = String(dateInp.value || '').slice(0, 10);
              if (nextDate.length === 10) {
                ob.due_date = nextDate;
                await enqueueOp('finance.obligation.reschedule', { id: ob.id, due_date: nextDate });
                showToast(`Reprogramado al ${nextDate}`);
              }
              state.openSheet = null;
              render();
            },
          }, 'Guardar nueva fecha')
        )
      );
    }

    if (state.openSheet === 'auth') {
      const emailInp = el('input', { type: 'email', class: 'm-input', placeholder: 'Correo de tu cuenta Apex (Supabase)' });
      const passInp = el('input', { type: 'password', class: 'm-input', placeholder: 'Contraseña' });
      const loginBtn = el('button', {
        type: 'button',
        class: 'm-btn is-primary is-block',
        onClick: async () => {
          try {
            const data = await supaFetch('/auth/v1/token?grant_type=password', {
              method: 'POST',
              body: { email: emailInp.value.trim(), password: passInp.value },
            });
            if (data?.access_token && data?.user?.id) {
              state.accessToken = data.access_token;
              state.refreshToken = data.refresh_token || '';
              state.expiresAt = Math.floor(Date.now() / 1000) + Number(data.expires_in || 3600);
              state.user = data.user;
              persistSession();
              state.openSheet = null;
              showToast('Sesión iniciada ✓');
              await syncWithCloud();
            }
          } catch (err) {
            showToast(err?.message || 'Error al iniciar sesión.');
          }
        },
      }, 'Iniciar sesión y sincronizar');

      return el(
        'div',
        { class: 'm-sheet-backdrop', onClick: (e) => { if (e.target === e.currentTarget) { state.openSheet = null; render(); } } },
        el(
          'div',
          { class: 'm-sheet' },
          el('div', { class: 'm-sheet-handle' }),
          el('h3', { class: 'm-card-title', style: { fontSize: '17px' } }, state.user ? 'Cuenta y Sincronización' : 'Conectar con Apex Desktop'),
          state.user
            ? [
                el('div', { class: 'm-row' }, el('div', { class: 'm-row-main' }, el('strong', { class: 'm-row-title' }, state.user.email || 'Cuenta conectada'), el('span', { class: 'm-row-sub' }, `${state.queue.length} cambios offline en cola`))),
                el('button', { type: 'button', class: 'm-btn is-primary is-block', onClick: () => { state.openSheet = null; void syncWithCloud(); } }, '🔄 Sincronizar ahora'),
                el('button', {
                  type: 'button',
                  class: 'm-btn is-block',
                  onClick: () => {
                    state.accessToken = '';
                    state.refreshToken = '';
                    state.user = null;
                    state.snapshot = emptySnapshot();
                    state.queue = [];
                    persistSession();
                    try {
                      window.localStorage?.removeItem(SNAPSHOT_KEY);
                      window.localStorage?.removeItem(QUEUE_KEY);
                    } catch {}
                    try {
                      if (typeof indexedDB !== 'undefined') indexedDB.deleteDatabase(IDB_NAME);
                    } catch {}
                    state.openSheet = null;
                    showToast('Sesión cerrada y datos locales limpiados.');
                    render();
                  },
                }, 'Cerrar sesión'),
              ]
            : [
                emailInp,
                passInp,
                loginBtn,
                el('p', { class: 'm-row-sub', style: { margin: '4px 0 0', textAlign: 'center' } }, 'Podés usar Apex Móvil 100% offline y sincronizar cuando tengas conexión.'),
              ]
        )
      );
    }

    return null;
  }

  // =========================================================================
  // RENDER PRINCIPAL (Cabecera + Pestaña activa + Barra inferior de 4 pestañas)
  // =========================================================================
  function render() {
    const root = document.getElementById('app');
    if (!root) return;
    root.innerHTML = '';

    const snap = state.snapshot || emptySnapshot();
    const pendingCount = state.queue.length;

    const topbar = el(
      'header',
      { class: 'm-topbar' },
      el(
        'div',
        { class: 'm-brand' },
        el('span', { class: 'm-brand-mark' }, 'A'),
        el(
          'div',
          { class: 'm-brand-copy' },
          el('strong', null, 'Apex Móvil'),
          el('span', null, snap.operator?.name ? `${snap.operator.name} · ${pendingCount > 0 ? `${pendingCount} pend.` : 'Offline listo'}` : 'Finanzas y Ocio')
        )
      ),
      el(
        'div',
        { class: 'm-topbar-tools' },
        el(
          'button',
          {
            type: 'button',
            class: 'm-icon-btn',
            'data-mobile-sync-btn': '1',
            title: 'Sincronizar con Apex Desktop',
            onClick: () => void syncWithCloud(),
          },
          state.syncing ? '⏳' : '🔄',
          pendingCount > 0 ? el('span', { class: 'm-sync-badge m-num', 'data-mobile-queue-count': String(pendingCount) }, String(pendingCount)) : null
        ),
        el(
          'button',
          {
            type: 'button',
            class: 'm-icon-btn',
            'data-mobile-account-btn': '1',
            title: state.user ? `Cuenta: ${state.user.email || 'Conectada'}` : 'Conectar cuenta',
            onClick: () => {
              state.openSheet = 'auth';
              render();
            },
          },
          state.user ? '👤' : '🔐'
        ),
        el(
          'button',
          {
            type: 'button',
            class: `m-icon-btn${state.privacy ? ' is-active' : ''}`,
            'data-mobile-privacy-btn': '1',
            title: 'Modo Privacidad',
            onClick: () => {
              state.privacy = !state.privacy;
              savePrefs();
              render();
            },
          },
          state.privacy ? '🙈' : '👁'
        ),
        el(
          'button',
          {
            type: 'button',
            class: 'm-icon-btn',
            'data-mobile-theme-btn': '1',
            title: 'Cambiar tema Oscuro / Claro',
            onClick: (ev) => toggleThemeWithWave(ev),
          },
          state.theme === 'dark' ? '☀️' : '🌙'
        )
      )
    );

    const bodyNodes =
      state.activeTab === 'finance'
        ? renderFinanceTab()
        : state.activeTab === 'shopping'
          ? renderShoppingTab()
          : state.activeTab === 'media'
            ? renderMediaTab()
            : renderGamesTab();

    const main = el('main', { class: 'm-main', 'data-mobile-tab': state.activeTab }, ...bodyNodes);

    const navItems = [
      { id: 'finance', ico: '💳', label: 'Finanzas' },
      { id: 'shopping', ico: '🛒', label: 'Compras' },
      { id: 'media', ico: '🎬', label: 'Ocio' },
      { id: 'games', ico: '🎲', label: 'Juegos' },
    ];
    const bottomNav = el(
      'nav',
      { class: 'm-bottom-nav', role: 'tablist', 'aria-label': 'Navegación Apex Móvil' },
      ...navItems.map((it) =>
        el(
          'button',
          {
            type: 'button',
            role: 'tab',
            class: `m-nav-btn${state.activeTab === it.id ? ' is-active' : ''}`,
            'data-mobile-nav': it.id,
            'aria-selected': state.activeTab === it.id ? 'true' : 'false',
            onClick: () => {
              state.activeTab = it.id;
              render();
            },
          },
          el('span', { class: 'm-nav-ico', 'aria-hidden': 'true' }, it.ico),
          el('span', null, it.label)
        )
      )
    );

    root.append(topbar, main, bottomNav);
    const sheet = renderSheet();
    if (sheet) root.appendChild(sheet);
    renderToastOnly();
  }

  // =========================================================================
  // API pública para hidratación local / verificación E2E y arranque PWA
  // =========================================================================
  window.__apexMobileHydrate = (rawSnapshot) => {
    state.snapshot = normalizeSnapshot(rawSnapshot);
    persistSnapshot();
    render();
    return true;
  };
  window.__apexMobileGetQueue = () => [...state.queue];
  window.__apexMobileClearQueue = async () => {
    state.queue = [];
    await saveQueueDurable([]);
    render();
  };

  async function applyDownloadedSnapshotPreservingPendingOps(latest) {
    if (!latest || typeof latest !== 'object') return;
    const acked = new Set(Array.isArray(latest.acked_op_ids) ? latest.acked_op_ids.map(String) : []);
    if (acked.size > 0 && state.queue.length > 0) {
      state.queue = state.queue.filter((op) => !op?.op_id || !acked.has(String(op.op_id)));
      await saveQueueDurable(state.queue);
    }
    state.snapshot = latest;
    // Reaplicar optimísticamente operaciones pendientes aún no confirmadas por Desktop
    const fin = state.snapshot.finance;
    if (fin && Array.isArray(state.queue)) {
      for (const op of state.queue) {
        const d = op?.payload;
        if (!d) continue;
        if (op.type === 'finance.tx.add' && d.amount_cents) {
          if (!Array.isArray(fin.recent_transactions)) fin.recent_transactions = [];
          if (!fin.recent_transactions.some((tx) => tx?.id === d.id)) {
            fin.recent_transactions.unshift(d);
            const amt = Number(d.amount_cents || 0);
            if (d.kind === 'income') {
              fin.net_balance_cents = Number(fin.net_balance_cents || 0) + amt;
              fin.monthly_income_cents = Number(fin.monthly_income_cents || 0) + amt;
              fin.monthly_net_cents = Number(fin.monthly_net_cents || 0) + amt;
            } else if (d.kind === 'expense') {
              fin.net_balance_cents = Number(fin.net_balance_cents || 0) - amt;
              fin.monthly_expense_cents = Number(fin.monthly_expense_cents || 0) + amt;
              fin.monthly_net_cents = Number(fin.monthly_net_cents || 0) - amt;
            }
          }
        }
      }
    }
    persistSnapshot();
  }

  async function boot() {
    loadPrefs();
    state.queue = await loadQueueDurable();
    state.snapshot = loadPersistedSnapshot() || emptySnapshot();
    const hasSession = loadPersistedSession();
    render();

    const isAndroidLocalAsset = window.location.hostname === 'appassets.androidplatform.net';
    if (!isAndroidLocalAsset && 'serviceWorker' in navigator && (window.location.protocol === 'https:' || window.location.hostname === 'localhost')) {
      navigator.serviceWorker.register('./service-worker.js').catch(() => {});
    }
    if (hasSession && navigator.onLine) {
      const fresh = await fetchCloudMobileSnapshot();
      if (fresh) {
        await applyDownloadedSnapshotPreservingPendingOps(fresh);
        render();
      }
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => void boot());
  } else {
    void boot();
  }
})();
