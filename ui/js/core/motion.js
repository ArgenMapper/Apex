/**
 * APEX vNext — Motor Central de Movimiento (GSAP + data-motion="live|subtle|off")
 * - Único ticker central pausable al 100% cuando la ventana está oculta, minimizada, sin foco o en cambio de vista.
 * - Acoplado con Paso 0 (display_prefs.json: gpu_mode === "software_safe" y prefers-reduced-motion).
 * - Coreografía GSAP en `live`, degradación limpia en `subtle`, corte instantáneo en `off`.
 * - HUD liviano de rendimiento activable con Ctrl+Shift+F (FPS, p95 ms y nivel data-motion).
 */

const FRAME_WINDOW = 90;

class ApexMotionEngine {
  constructor() {
    this._initialized = false;
    this._requestedLevel = 'live'; // 'live' | 'subtle' | 'off'
    this._effectiveLevel = 'live';
    this._gpuMode = 'standard_stable';
    this._reducedMedia = false;

    this._docHidden = false;
    this._hostHidden = false;
    this._hostMinimized = false;
    this._hostFocused = true;
    this._viewPaused = false;
    this._tickerRunning = false;

    this._subscribers = new Set();
    this._gsap = null;
    this._tickerBound = (time, deltaRatio, frame) => this._onTick(time, deltaRatio, frame);
    this._rafId = 0;

    // Telemetría de cuadros
    this._lastTs = 0;
    this._frameTimes = [];
    this._totalFrames = 0;
    this._framesWhileHidden = 0;
    this._currentFps = 0;
    this._currentP95 = 0;

    // HUD Ctrl+Shift+F
    this._hudEl = null;
    this._hudVisible = false;
    this._hudLastPaint = 0;

    // Delegación única de puntero para brillo radial sin parpadeo
    this._activeGlowEl = null;
    this._glowRafPending = false;
    this._glowPendingX = 0;
    this._glowPendingY = 0;
  }

  init({ animations = 'full', displayPrefs = null } = {}) {
    if (typeof window === 'undefined' || typeof document === 'undefined') return this;

    this._gsap = window.gsap || null;
    if (this._gsap && window.ScrollTrigger) {
      try {
        this._gsap.registerPlugin(window.ScrollTrigger);
      } catch {
        // Ya registrado
      }
    }

    if (displayPrefs && typeof displayPrefs.gpu_mode === 'string') {
      this._gpuMode = displayPrefs.gpu_mode;
    }

    try {
      const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      this._reducedMedia = Boolean(mq.matches);
      if (!this._initialized && typeof mq.addEventListener === 'function') {
        mq.addEventListener('change', (ev) => {
          this._reducedMedia = Boolean(ev.matches);
          this._recomputeEffectiveLevel();
        });
      }
    } catch {
      this._reducedMedia = false;
    }

    this.syncFromAppPrefs(animations, displayPrefs);

    if (this._initialized) return this;
    this._initialized = true;
    this._ensureAmbientLightLayer();

    this._docHidden = Boolean(document.hidden);

    document.addEventListener('visibilitychange', () => {
      this._docHidden = Boolean(document.hidden);
      this._syncTickerState();
    });

    window.addEventListener('blur', () => {
      this._hostFocused = false;
      this._syncTickerState();
    });

    window.addEventListener('focus', () => {
      this._hostFocused = true;
      this._hostMinimized = false;
      this._hostHidden = false;
      this._syncTickerState();
    });

    window.addEventListener('keydown', (ev) => {
      if (ev.ctrlKey && ev.shiftKey && !ev.altKey && (ev.key === 'F' || ev.key === 'f')) {
        ev.preventDefault();
        this.toggleHud();
      }
    });

    // Delegación liviana para brillo radial (--mx / --my) y botones elásticos
    document.addEventListener('pointermove', (ev) => this._handlePointerMove(ev), { passive: true });
    document.addEventListener('pointerdown', (ev) => this._handleElasticDown(ev), { passive: true });
    document.addEventListener('pointerup', (ev) => this._handleElasticUp(ev), { passive: true });
    document.addEventListener('pointercancel', (ev) => this._handleElasticUp(ev), { passive: true });

    // Hooks globales consumidos por main.py y state.js
    window.__aegisMotionHostVisibility = (payload = {}) => {
      if (typeof payload.hidden === 'boolean') this._hostHidden = payload.hidden;
      if (typeof payload.minimized === 'boolean') this._hostMinimized = payload.minimized;
      if (typeof payload.focused === 'boolean') this._hostFocused = payload.focused;
      this._syncTickerState();
    };

    window.__aegisSetMotionHidden = (hidden) => {
      const isHidden = Boolean(hidden);
      this._hostHidden = isHidden;
      if (isHidden) {
        this._hostFocused = false;
      } else {
        this._hostMinimized = false;
        this._hostFocused = true;
      }
      this._syncTickerState();
    };

    window.__aegisMotionSyncLevel = (animMode, dPrefs) => {
      this.syncFromAppPrefs(animMode, dPrefs);
    };

    window.__aegisMotionDebug = () => this.getStats();
    window.ApexMotion = this;

    // Pausar GSAP ticker por defecto hasta que haya necesidad activa
    if (this._gsap?.ticker) {
      this._gsap.ticker.lagSmoothing(500, 33);
    }
    this._syncTickerState();
    return this;
  }

  mapAppAnimToMotion(animLevel) {
    if (animLevel === 'off' || animLevel === 'reduced') return 'off';
    if (animLevel === 'subtle') return 'subtle';
    return 'live';
  }

  syncFromAppPrefs(animLevel, displayPrefs = null) {
    if (animLevel) {
      this._requestedLevel = this.mapAppAnimToMotion(animLevel);
    }
    if (displayPrefs && typeof displayPrefs.gpu_mode === 'string') {
      this._gpuMode = displayPrefs.gpu_mode;
    }
    this._recomputeEffectiveLevel();
  }

  setLevel(level) {
    if (level === 'live' || level === 'subtle' || level === 'off') {
      this._requestedLevel = level;
      this._recomputeEffectiveLevel();
    }
  }

  getLevel() {
    return this._effectiveLevel;
  }

  _recomputeEffectiveLevel() {
    let eff = this._requestedLevel;
    if (this._reducedMedia) {
      eff = 'off';
    }
    this._effectiveLevel = eff;
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.setAttribute('data-motion', eff);
    }
    if (eff === 'off' && this._gsap) {
      try {
        this._gsap.globalTimeline.timeScale(100);
      } catch {
        // ignore
      }
    } else if (this._gsap) {
      try {
        this._gsap.globalTimeline.timeScale(1);
      } catch {
        // ignore
      }
    }
    this._syncTickerState();
    if (typeof document !== 'undefined' && document.body) {
      document.body.classList.toggle('is-window-hidden', this.isWindowHiddenOrInactive());
    }
    this._updateHudDom();
  }

  isPaused() {
    return (
      this._docHidden ||
      this._hostHidden ||
      this._hostMinimized ||
      !this._hostFocused ||
      this._viewPaused ||
      (this._effectiveLevel === 'off' && !this._hudVisible)
    );
  }

  isWindowHiddenOrInactive() {
    return this._docHidden || this._hostHidden || this._hostMinimized || !this._hostFocused;
  }

  pauseForViewSwitch() {
    this._viewPaused = true;
    this._syncTickerState();
  }

  resumeAfterViewSwitch() {
    this._viewPaused = false;
    this._syncTickerState();
  }

  subscribe(fn) {
    if (typeof fn !== 'function') return () => {};
    this._subscribers.add(fn);
    this._syncTickerState();
    return () => {
      this._subscribers.delete(fn);
      this._syncTickerState();
    };
  }

  _needsTicker() {
    if (this.isPaused()) return false;
    if (this._hudVisible) return true;
    if (this._subscribers.size > 0) return true;
    return false;
  }

  _syncTickerState() {
    const shouldRun = this._needsTicker();
    const hiddenNow = this.isWindowHiddenOrInactive();

    if (typeof document !== 'undefined' && document.documentElement) {
      const nextPausedAttr = hiddenNow ? '1' : '0';
      if (document.documentElement.dataset.motionPaused !== nextPausedAttr) {
        document.documentElement.dataset.motionPaused = nextPausedAttr;
        try {
          window.dispatchEvent(new CustomEvent('aegis:motion-visibility', { detail: { paused: hiddenNow } }));
        } catch {
          // ignore
        }
      }
    }

    if (this._gsap) {
      try {
        if (hiddenNow || this._viewPaused) {
          this._gsap.globalTimeline.pause();
          this._gsap.ticker.sleep();
        } else {
          this._gsap.globalTimeline.resume();
          if (shouldRun) {
            this._gsap.ticker.wake();
          }
        }
      } catch {
        // ignore
      }
    }

    if (shouldRun && !this._tickerRunning) {
      this._tickerRunning = true;
      this._lastTs = 0;
      if (this._gsap?.ticker) {
        this._gsap.ticker.add(this._tickerBound);
      } else if (typeof requestAnimationFrame === 'function') {
        const step = () => {
          if (!this._tickerRunning) return;
          this._onTick(performance.now() / 1000, 1, this._totalFrames);
          this._rafId = requestAnimationFrame(step);
        };
        this._rafId = requestAnimationFrame(step);
      }
    } else if (!shouldRun && this._tickerRunning) {
      this._tickerRunning = false;
      this._lastTs = 0;
      if (this._gsap?.ticker) {
        this._gsap.ticker.remove(this._tickerBound);
      }
      if (this._rafId && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(this._rafId);
        this._rafId = 0;
      }
    }
    if (typeof document !== 'undefined' && document.body) {
      document.body.classList.toggle('is-window-hidden', this.isWindowHiddenOrInactive());
    }
    this._updateHudDom();
  }

  _onTick(time, deltaRatio, frame) {
    if (this.isWindowHiddenOrInactive() || this._viewPaused) {
      this._syncTickerState();
      return;
    }
    const now = performance.now();
    this._totalFrames += 1;
    if (this._docHidden || this._hostHidden || this._hostMinimized) {
      this._framesWhileHidden += 1;
    }
    if (this._lastTs > 0) {
      const dt = Math.min(250, Math.max(0.5, now - this._lastTs));
      this._frameTimes.push(dt);
      if (this._frameTimes.length > FRAME_WINDOW) {
        this._frameTimes.shift();
      }
      if (now - this._hudLastPaint >= 250) {
        this._recomputeFpsMetrics();
        this._hudLastPaint = now;
        if (typeof document !== 'undefined' && document.body) {
      document.body.classList.toggle('is-window-hidden', this.isWindowHiddenOrInactive());
    }
    this._updateHudDom();
      }
    }
    this._lastTs = now;

    for (const cb of this._subscribers) {
      try {
        cb(time, deltaRatio, frame);
      } catch {
        // Aislar fallos de suscriptores
      }
    }
  }

  _recomputeFpsMetrics() {
    if (this._frameTimes.length === 0) return;
    const sum = this._frameTimes.reduce((acc, v) => acc + v, 0);
    const avg = sum / this._frameTimes.length;
    this._currentFps = avg > 0 ? Math.round(1000 / avg) : 0;
    const sorted = [...this._frameTimes].sort((a, b) => a - b);
    const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));
    this._currentP95 = Number(sorted[idx].toFixed(1));

    // Guardián p95 calibrado:
    // - Ignora 2.5s de gracia tras cambiar de módulo/pestaña (evita picos de montaje inicial).
    // - Dispara solo si p95 > 32 ms sostenidos durante 3s reales en reposo/interacción.
    const nowMs = performance.now();
    if (this._routeGraceUntil && nowMs < this._routeGraceUntil) {
      this._p95HighSince = 0;
      return;
    }
    if (this._effectiveLevel === 'live' && !this._p95AlertDismissed && this._totalFrames >= 60 && this._frameTimes.length >= 36) {
      if (this._currentP95 > 32) {
        if (!this._p95HighSince) this._p95HighSince = nowMs;
        if (nowMs - this._p95HighSince >= 3000 && !this._p95ToastEl) {
          this._showP95GuardianToast();
        }
      } else {
        this._p95HighSince = 0;
      }
    }
  }

  notifyRouteChange(graceMs = 2500) {
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this._routeGraceUntil = nowMs + Math.max(0, Number(graceMs) || 2500);
    this._p95HighSince = 0;
    this._frameTimes = [];
  }

  _ensureAmbientLightLayer() {
    if (typeof document === 'undefined' || !document.body) return;
    if (!document.querySelector('.vnext-ambient-light')) {
      const amb = document.createElement('div');
      amb.className = 'vnext-ambient-light';
      amb.setAttribute('aria-hidden', 'true');
      document.body.prepend(amb);
    }
  }

  _showP95GuardianToast() {
    if (typeof document === 'undefined' || !document.body || this._p95ToastEl) return;
    const toast = document.createElement('div');
    toast.className = 'vnext-p95-toast';
    toast.setAttribute('data-p95-guardian', '1');
    toast.setAttribute('role', 'status');

    const msg = document.createElement('span');
    msg.textContent = `Rendimiento ajustado (p95 ${this._currentP95} ms). ¿Pasar animaciones a Sutiles?`;

    const btnYes = document.createElement('button');
    btnYes.type = 'button';
    btnYes.className = 'vnext-pill-btn is-accent';
    btnYes.textContent = 'Usar Sutiles';
    btnYes.addEventListener('click', () => {
      this.setLevel('subtle');
      this._p95AlertDismissed = true;
      toast.remove();
      this._p95ToastEl = null;
    });

    const btnClose = document.createElement('button');
    btnClose.type = 'button';
    btnClose.className = 'vnext-pill-btn';
    btnClose.textContent = '✕';
    btnClose.setAttribute('aria-label', 'Descartar aviso');
    btnClose.addEventListener('click', () => {
      this._p95AlertDismissed = true;
      toast.remove();
      this._p95ToastEl = null;
    });

    toast.append(msg, btnYes, btnClose);
    document.body.appendChild(toast);
    this._p95ToastEl = toast;
  }

  resetHiddenFrameCounter() {
    this._framesWhileHidden = 0;
  }

  getStats() {
    return {
      motionLevel: this._effectiveLevel,
      requestedLevel: this._requestedLevel,
      gpuMode: this._gpuMode,
      paused: this.isPaused(),
      tickerRunning: this._tickerRunning,
      docHidden: this._docHidden,
      hostHidden: this._hostHidden,
      hostMinimized: this._hostMinimized,
      hostFocused: this._hostFocused,
      totalFrames: this._totalFrames,
      framesWhileHidden: this._framesWhileHidden,
      fps: this._currentFps,
      p95Ms: this._currentP95,
      hudVisible: this._hudVisible,
      gsapLoaded: Boolean(this._gsap),
      scrollTriggerLoaded: Boolean(typeof window !== 'undefined' && window.ScrollTrigger),
    };
  }

  // --------------------------------------------------------------------------
  // Coreografía GSAP (degrada limpio: live -> subtle -> off)
  // --------------------------------------------------------------------------

  animateViewEntrance(rootEl, { isCategorySwap = false } = {}) {
    if (!rootEl || this._effectiveLevel === 'off' || this.isWindowHiddenOrInactive()) return;
    // El Hub gestiona su propia entrada 3D escalonada + curva SVG + anillo
    if (!isCategorySwap && rootEl.querySelector('[data-bento-hub="1"]')) return;

    const isLive = this._effectiveLevel === 'live';

    // 1. Cabecera del módulo o categoría entra suavemente desde arriba
    const headerEl = rootEl.querySelector(
      '.today-header, .media-header, .bg-header, .arch-mod-head, .strata-top-search-bar, .fin-head, .codex-header'
    );
    if (headerEl && headerEl.offsetParent !== null && typeof headerEl.animate === 'function') {
      try {
        headerEl.animate(
          [
            { opacity: 0, transform: 'translate3d(0, -6px, 0)' },
            { opacity: 1, transform: 'translate3d(0, 0, 0)' },
          ],
          {
            duration: isLive ? 280 : 180,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            fill: 'backwards',
          }
        );
      } catch {
        // ignore
      }
    }

    // 2. Tarjetas y bloques principales: entrada 3D en cascada (estilo video Concured)
    const candidates = Array.from(
      rootEl.querySelectorAll(
        '[data-motion-card], .vnext-card, .gtl-shell, .bento-card, .kpi-card, .hub-bento-card, .hub-carbon-card, .growth-cal-panel, .vnext-capsule-wrap, .panel, .settings-panel, .settings-section-card, .arch-year-card, .arch-month-card, .arch-kpi-card, .arch-detail-card, .strata-hero-card, .strata-folder-card, .strata-bento-card, .strata-tpl-card, .media-list-group, .bg-game-card, .fin-kpi-card, .fin-bento-card, .wallet-hero-card, .hero-balance-card'
      )
    );
    // Evitar animar tarjetas anidadas dentro de otra tarjeta ya seleccionada
    const deduped = candidates.filter((el) => {
      if (el.offsetParent === null) return false;
      let parent = el.parentElement;
      while (parent && parent !== rootEl) {
        if (candidates.includes(parent)) return false;
        parent = parent.parentElement;
      }
      return true;
    });
    const visible = deduped.slice(0, 12);
    if (visible.length === 0) return;

    const staggerMs = isLive ? (isCategorySwap ? 34 : 44) : 20;
    const durationMs = isLive ? (isCategorySwap ? 360 : 450) : 210;
    const offsetY = isLive ? (isCategorySwap ? 14 : 20) : 6;
    const tiltDeg = isLive ? (isCategorySwap ? 7 : 10) : 0;

    // WAAPI GPU-only (perspective + rotateX + translate3d + scale + opacity)
    visible.forEach((el, idx) => {
      if (typeof el.animate === 'function') {
        try {
          el.animate(
            [
              {
                opacity: 0,
                transform: tiltDeg > 0
                  ? `perspective(1000px) translate3d(0, ${offsetY}px, 0) rotateX(${tiltDeg}deg) scale(0.968)`
                  : `translate3d(0, ${offsetY}px, 0) scale(0.988)`,
              },
              {
                opacity: 1,
                transform: tiltDeg > 0
                  ? 'perspective(1000px) translate3d(0, 0, 0) rotateX(0deg) scale(1)'
                  : 'translate3d(0, 0, 0) scale(1)',
              },
            ],
            {
              duration: durationMs,
              delay: idx * staggerMs,
              easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
              fill: 'backwards',
            }
          );
        } catch {
          // Fallback silencioso
        }
      }
    });

    // 3. Barras de gráficos comparativos (ej. Archivero 12 meses / Strata volumen) crecen de abajo hacia arriba
    if (isLive) {
      const bars = Array.from(rootEl.querySelectorAll('.arch-chart-bar, .strata-vol-bar-fill')).slice(0, 24);
      bars.forEach((bar, i) => {
        if (typeof bar.animate === 'function') {
          try {
            bar.animate(
              [
                { transform: 'scaleY(0)', transformOrigin: 'bottom center' },
                { transform: 'scaleY(1)', transformOrigin: 'bottom center' },
              ],
              {
                duration: 420,
                delay: 90 + Math.min(i, 12) * 24,
                easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
                fill: 'backwards',
              }
            );
          } catch {
            // ignore
          }
        }
      });
    }
  }

  animateKineticTitles(rootEl) {
    if (!rootEl || this._effectiveLevel !== 'live' || this.isWindowHiddenOrInactive()) return;
    const gsap = this._gsap;
    if (!gsap) return;
    const titles = Array.from(rootEl.querySelectorAll('[data-kinetic-title]')).slice(0, 4);
    for (const el of titles) {
      if (el.dataset.kineticDone === '1') continue;
      const text = (el.textContent || '').trim();
      if (!text || el.children.length > 0) continue;
      el.dataset.kineticDone = '1';
      const words = text.split(/\s+/);
      el.textContent = '';
      const spans = [];
      words.forEach((word, i) => {
        const span = document.createElement('span');
        span.className = 'vnext-kword';
        span.textContent = i < words.length - 1 ? `${word}\u00A0` : word;
        el.appendChild(span);
        spans.push(span);
      });
      try {
        gsap.fromTo(
          spans,
          { opacity: 0, y: 8 },
          {
            opacity: 1,
            y: 0,
            duration: 0.28,
            stagger: 0.04,
            ease: 'power2.out',
            clearProps: 'transform,opacity',
          }
        );
      } catch {
        // ignore
      }
    }
  }

  moveTabIndicatorFLIP(navEl, activeBtn) {
    if (!navEl || !activeBtn) return;
    let pill = navEl.querySelector(':scope > .vnext-tab-indicator');
    if (!pill) {
      pill = document.createElement('span');
      pill.className = 'vnext-tab-indicator';
      pill.setAttribute('aria-hidden', 'true');
      navEl.insertBefore(pill, navEl.firstChild);
    }
    const navRect = navEl.getBoundingClientRect();
    const btnRect = activeBtn.getBoundingClientRect();
    if (navRect.width <= 0 || btnRect.width <= 0) return;

    const targetX = btnRect.left - navRect.left + navEl.scrollLeft;
    const targetY = btnRect.top - navRect.top;
    const targetW = btnRect.width;
    const targetH = btnRect.height;

    const gsap = this._gsap;
    if (this._effectiveLevel === 'off' || !gsap || pill.dataset.ready !== '1') {
      pill.dataset.ready = '1';
      pill.style.width = `${targetW}px`;
      pill.style.height = `${targetH}px`;
      pill.style.transform = `translate3d(${targetX}px, ${targetY}px, 0)`;
      return;
    }

    const dur = this._effectiveLevel === 'live' ? 0.22 : 0.14;
    try {
      gsap.to(pill, {
        x: targetX,
        y: targetY,
        width: targetW,
        height: targetH,
        duration: dur,
        ease: 'power3.out',
        overwrite: 'auto',
      });
    } catch {
      pill.style.width = `${targetW}px`;
      pill.style.height = `${targetH}px`;
      pill.style.transform = `translate3d(${targetX}px, ${targetY}px, 0)`;
    }
  }

  _handleElasticDown(ev) {
    if (this._effectiveLevel === 'off') return;
    const btn = ev.target?.closest?.(
      '.btn, .vnext-pill-btn, .gtl-mode-btn, .gtl-zoom-btn, .app-bento-pill-tab'
    );
    if (!btn || btn.disabled) return;
    const gsap = this._gsap;
    if (gsap && this._effectiveLevel === 'live') {
      gsap.to(btn, { scale: 0.97, duration: 0.08, ease: 'power2.out', overwrite: 'auto' });
    } else {
      btn.style.transform = 'scale(0.985)';
    }
  }

  _handleElasticUp(ev) {
    if (this._effectiveLevel === 'off') return;
    const btn = ev.target?.closest?.(
      '.btn, .vnext-pill-btn, .gtl-mode-btn, .gtl-zoom-btn, .app-bento-pill-tab'
    );
    if (!btn) return;
    const gsap = this._gsap;
    if (gsap && this._effectiveLevel === 'live') {
      gsap.to(btn, {
        scale: 1,
        duration: 0.28,
        ease: 'elastic.out(1, 0.55)',
        clearProps: 'transform',
        overwrite: 'auto',
      });
    } else {
      btn.style.transform = '';
    }
  }

  _handlePointerMove(ev) {
    if (this._effectiveLevel === 'off' || this.isWindowHiddenOrInactive()) return;
    const card = ev.target?.closest?.('[data-glow="1"], .vnext-card, .vnext-capsule');
    if (!card) return;
    this._activeGlowEl = card;
    this._glowPendingX = ev.clientX;
    this._glowPendingY = ev.clientY;
    if (this._glowRafPending) return;
    this._glowRafPending = true;
    queueMicrotask(() => {
      this._glowRafPending = false;
      const el = this._activeGlowEl;
      if (!el || !el.isConnected) return;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return;
      el.style.setProperty('--mx', `${Math.round(this._glowPendingX - r.left)}px`);
      el.style.setProperty('--my', `${Math.round(this._glowPendingY - r.top)}px`);
    });
  }

  // --------------------------------------------------------------------------
  // HUD de rendimiento liviano (Ctrl+Shift+F)
  // --------------------------------------------------------------------------

  toggleHud(forceState = null) {
    this._hudVisible = typeof forceState === 'boolean' ? forceState : !this._hudVisible;
    if (this._hudVisible) {
      this._ensureHudDom();
      this._hudEl.hidden = false;
    } else if (this._hudEl) {
      this._hudEl.hidden = true;
    }
    this._syncTickerState();
    if (typeof document !== 'undefined' && document.body) {
      document.body.classList.toggle('is-window-hidden', this.isWindowHiddenOrInactive());
    }
    this._updateHudDom();
    return this._hudVisible;
  }

  _ensureHudDom() {
    if (this._hudEl && this._hudEl.isConnected) return;
    const hud = document.createElement('aside');
    hud.id = 'apex-motion-hud';
    hud.className = 'vnext-motion-hud';
    hud.setAttribute('aria-label', 'HUD de rendimiento Motion');

    const head = document.createElement('div');
    head.className = 'vnext-hud-head';
    const title = document.createElement('strong');
    title.textContent = 'MOTION HUD';
    const badge = document.createElement('span');
    badge.className = 'vnext-hud-badge';
    badge.dataset.hudLevel = '1';
    badge.textContent = this._effectiveLevel;
    head.append(title, badge);

    const grid = document.createElement('div');
    grid.className = 'vnext-hud-grid';
    const rows = [
      ['FPS', 'hudFps', '--'],
      ['p95', 'hudP95', '-- ms'],
      ['Ticker', 'hudState', 'idle'],
    ];
    for (const [label, key, initial] of rows) {
      const lbl = document.createElement('span');
      lbl.textContent = label;
      const val = document.createElement('strong');
      val.className = 'vnext-num';
      val.dataset[key] = '1';
      val.textContent = initial;
      grid.append(lbl, val);
    }

    hud.append(head, grid);
    document.body.appendChild(hud);
    this._hudEl = hud;
  }

  _updateHudDom() {
    if (!this._hudEl || !this._hudVisible) return;
    const lvl = this._hudEl.querySelector('[data-hud-level]');
    const fps = this._hudEl.querySelector('[data-hud-fps]');
    const p95 = this._hudEl.querySelector('[data-hud-p95]');
    const st = this._hudEl.querySelector('[data-hud-state]');
    if (lvl) lvl.textContent = this._effectiveLevel;
    if (fps) fps.textContent = this._tickerRunning ? `${this._currentFps || 60}` : '0';
    if (p95) p95.textContent = this._tickerRunning ? `${this._currentP95 || 16.7} ms` : '0 ms';
    if (st) st.textContent = this.isPaused() ? 'paused' : this._tickerRunning ? 'active' : 'idle';
  }
}

export const Motion = new ApexMotionEngine();
export default Motion;
