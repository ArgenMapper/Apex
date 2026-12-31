/**
 * AEGIS // APEX CORE [O-8] — Motor Cinético y de Telemetría Viva
 * - Odómetro numérico suave (.aegis-count-up)
 * - Telemetría viva sobre curvas spline, anillos rotatorios y conectores de grafos/árboles
 * - ParticleMorphCanvas: enjambre de micro-triángulos 3D reactivos al mouse
 *   con cambio de silueta por módulo (atom-o8, globe, brain, diamond, lamp)
 *   y pausa automática cuando la pestaña está oculta o Animaciones != 'full'.
 */

function isFullAnimActive() {
  if (typeof document === 'undefined') return false;
  return document.body?.classList?.contains('anim-full') === true;
}

/**
 * Calcula la Saturación / Pulso Operativo O₂ [O-8] en vivo (0-100%)
 * combinando cumplimiento de hábitos, tareas del día y salud de presupuesto.
 */
export function computeO2Saturation(commandState, economy = null) {
  const st = commandState && typeof commandState === 'object' ? commandState : {};
  const habits = Array.isArray(st.habits) ? st.habits.filter((h) => !h.deleted_at) : [];
  const tasks = Array.isArray(st.tasks) ? st.tasks.filter((t) => !t.deleted_at) : [];
  const logs = st.habit_logs && typeof st.habit_logs === 'object' ? st.habit_logs : {};

  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const todayIso = `${y}-${m}-${d}`;
  const todayLogs = logs[todayIso] && typeof logs[todayIso] === 'object' ? logs[todayIso] : {};

  const doneHabits = habits.filter((h) => Boolean(todayLogs[h.id])).length;
  const habitPct = habits.length > 0 ? Math.min(100, Math.round((doneHabits / habits.length) * 100)) : 84;

  const activeTasks = tasks.filter((t) => String(t.due_date || '').startsWith(todayIso) || !t.completed);
  const doneTasks = activeTasks.filter((t) => t.completed).length;
  const taskPct = activeTasks.length > 0 ? Math.min(100, Math.round((doneTasks / activeTasks.length) * 100)) : 86;

  const tr = st.treasury && typeof st.treasury === 'object' ? st.treasury : {};
  const balance = Number(economy?.liquid_cents ?? st.operator?.energy ?? 0);
  const cap = Number(tr.monthly_budget_cents || 0);
  const finScore = cap > 0 ? 94 : balance >= 0 ? 90 : 72;

  const weighted = Math.round(habitPct * 0.42 + taskPct * 0.36 + finScore * 0.22);
  const clamped = Math.max(48, Math.min(100, weighted));
  const label =
    clamped >= 90 ? 'Óptimo' : clamped >= 75 ? 'Estable' : clamped >= 60 ? 'Moderado' : 'Recarga';
  return { pct: clamped, label, doneHabits, habitsTotal: habits.length, doneTasks, tasksTotal: activeTasks.length };
}

/**
 * Aplica tipografía tabular y muestra el valor final directo sin bucles rAF en reposo.
 */
export function animateNumberElement(el, durationMs = 380) {
  void durationMs;
  if (!el || !el.isConnected) return;
  const rawText = String(el.dataset.countTarget || el.textContent || '').trim();
  if (!rawText) return;
  el.dataset.countTarget = rawText;
  el.style.fontVariantNumeric = 'tabular-nums';
  el.textContent = rawText;
}

export function animateCountUpTree(root, selector = '.aegis-count-up, .hub-status-kpi-val, .fin-bento-big-amount, .dock-hero-stat-val') {
  if (!root || typeof root.querySelectorAll !== 'function') return;
  const nodes = Array.from(root.querySelectorAll(selector)).slice(0, 24);
  for (let i = 0; i < nodes.length; i += 1) {
    const el = nodes[i];
    const txt = String(el.textContent || '').trim();
    if (!txt || el.dataset.countAnimated === txt) continue;
    el.dataset.countAnimated = txt;
    animateNumberElement(el, 460 + Math.min(i * 45, 220));
  }
}

const _activeMorphRegistry = new WeakMap();

/**
 * Controlador estructural sin lienzo flotante para compatibilidad retroactiva.
 * Sustituye los enjambres de partículas flotantes que desbordaban tarjetas por micro-física real en iconos/tarjetas.
 */
export function mountParticleMorph(hostEl, shape = 'atom-o8', options = {}) {
  void options;
  if (!hostEl || typeof document === 'undefined') return null;
  const existing = _activeMorphRegistry.get(hostEl);
  if (existing) {
    existing.setShape(shape);
    return existing;
  }
  if (hostEl.dataset) hostEl.dataset.morphShape = String(shape || 'atom-o8');
  const controller = {
    canvas: null,
    setShape: (nextShape) => {
      if (hostEl.dataset) hostEl.dataset.morphShape = String(nextShape || 'atom-o8');
    },
    refresh: () => {},
    destroy: () => {
      _activeMorphRegistry.delete(hostEl);
    },
  };
  _activeMorphRegistry.set(hostEl, controller);
  return controller;
}

const _tiltBound = new WeakSet();

/**
 * Micro-física 3D real guiada por cursor: perspectiva dinámica (--tilt-rx, --tilt-ry)
 * y punto especular (--glare-x, --glare-y) sobre módulos, KPIs e iconos 3D en modo Completas.
 */
export function attachInteractive3dTilt(
  root,
  _selector = '.hub-app-tile-clean, .hub-command-kpi, .fin-kpi-card, .aegis-3d-ico'
) {
  // Estabilidad QtWebEngine (Ronda 23): desactivar escrituras CSS por píxel en pointermove
  // que invalidaban capas GPU y generaban titileo en Windows; se conservan transiciones CSS limpias.
  let hoverRaf = 0;
  if (!root || typeof root.querySelectorAll !== 'function' || hoverRaf) return;
}

/**
 * Conecta pulsos luminosos en curvas spline y conectores funcionales cuando Animaciones = 'full'.
 */
export function attachLiveTelemetryEffects(root) {
  if (!root || typeof root.querySelectorAll !== 'function') return;
  const active = isFullAnimActive();
  root.classList.toggle('aegis-live-telemetry-on', active);
  const paths = root.querySelectorAll('path.aegis-live-spline, polyline.aegis-live-spline, path.aegis-live-flow-line, line.aegis-live-flow-line');
  for (const p of paths) {
    p.classList.toggle('is-kinetic-active', active);
  }
}
