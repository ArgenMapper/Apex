/**
 * AEGIS — Puente Apache ECharts Offline (CSP-Safe Canvas Renderer)
 * Renderiza gráficos 3D-glossy animados con gradientes, sombras de profundidad,
 * tooltips richText (sin estilos inline bloqueados por CSP) y auto-resize simétrico.
 */

import { h } from '../../dom.js';
import { getActiveChartTheme, getChartSeriesColor } from './chart-themes.js';

const _liveInstances = new Set();
let _cleanupTimer = null;
let _visibilityHooked = false;

export function getFinanceMotionState() {
  if (typeof document === 'undefined') {
    return { level: 'live', isLive: true, isSubtle: false, isOff: false, isSoftwareSafe: false };
  }
  const bodyCls = document.body?.classList;
  const isSoftwareSafe = Boolean(bodyCls?.contains('gpu-software-safe'));
  const htmlLevel = document.documentElement?.dataset?.motion;
  let level = htmlLevel === 'live' || htmlLevel === 'subtle' || htmlLevel === 'off'
    ? htmlLevel
    : bodyCls?.contains('anim-reduced')
      ? 'off'
      : 'live';
  if (bodyCls?.contains('anim-reduced')) level = 'off';
  // data-motion="subtle" u "off" siempre desactivan el modo live (nunca los pisa chart-motion-on)
  const explicitChartOff = Boolean(bodyCls?.contains('chart-motion-off'));
  const isLive = level === 'live' && !explicitChartOff && !isSoftwareSafe;
  return {
    level,
    isLive,
    isSubtle: level === 'subtle' || (level === 'live' && (isSoftwareSafe || explicitChartOff)),
    isOff: level === 'off',
    isSoftwareSafe,
  };
}

function isReducedMotion() {
  return getFinanceMotionState().isOff;
}

function syncEChartsVisibilityPause(paused) {
  for (const entry of _liveInstances) {
    try {
      const zr = entry.chart?.getZr?.();
      if (!zr?.animation) continue;
      if (paused) zr.animation.pause();
      else zr.animation.resume();
    } catch (_) {}
  }
}

function ensureVisibilityHook() {
  if (_visibilityHooked || typeof document === 'undefined') return;
  _visibilityHooked = true;
  document.addEventListener('visibilitychange', () => {
    syncEChartsVisibilityPause(Boolean(document.hidden));
  });
  if (typeof window !== 'undefined') {
    window.addEventListener('aegis:motion-visibility', (ev) => {
      syncEChartsVisibilityPause(Boolean(ev?.detail?.paused));
    });
  }
}

function resolveCssColor(varName, fallback) {
  if (typeof document === 'undefined' || !document.body) return fallback;
  try {
    const val = window.getComputedStyle(document.body).getPropertyValue(varName).trim();
    return val || fallback;
  } catch (_) {
    return fallback;
  }
}

export function disposeDetachedECharts() {
  for (const entry of Array.from(_liveInstances)) {
    if (!entry.el || !entry.el.isConnected) {
      try {
        if (entry.idlePauseTimer) window.clearTimeout(entry.idlePauseTimer);
        if (entry.resizeTimer) window.clearTimeout(entry.resizeTimer);
      } catch (_) {}
      try {
        if (entry.onHostPointerEnter) entry.el?.removeEventListener('pointerenter', entry.onHostPointerEnter);
        if (entry.onHostPointerLeave) entry.el?.removeEventListener('pointerleave', entry.onHostPointerLeave);
      } catch (_) {}
      try {
        entry.ro?.disconnect();
      } catch (_) {}
      try {
        entry.chart?.dispose();
      } catch (_) {}
      _liveInstances.delete(entry);
    }
  }
  if (_liveInstances.size === 0 && _cleanupTimer) {
    window.clearInterval(_cleanupTimer);
    _cleanupTimer = null;
  }
}

if (typeof window !== 'undefined') {
  window.__aegisDisposeDetachedCharts = disposeDetachedECharts;
}

function scheduleInstanceSweep() {
  if (_cleanupTimer || typeof window === 'undefined') return;
  _cleanupTimer = window.setInterval(disposeDetachedECharts, 2500);
}

export function disposeAllEChartsIn(rootEl) {
  if (!rootEl) return;
  for (const entry of [..._liveInstances]) {
    if (!entry.el || rootEl.contains(entry.el) || !entry.el.isConnected) {
      try {
        if (entry.idlePauseTimer) window.clearTimeout(entry.idlePauseTimer);
        if (entry.resizeTimer) window.clearTimeout(entry.resizeTimer);
        if (entry.onHostPointerEnter) entry.el?.removeEventListener('pointerenter', entry.onHostPointerEnter);
        if (entry.onHostPointerLeave) entry.el?.removeEventListener('pointerleave', entry.onHostPointerLeave);
      } catch (_) {}
      try {
        entry.ro?.disconnect();
      } catch (_) {}
      try {
        entry.chart?.dispose();
      } catch (_) {}
      _liveInstances.delete(entry);
    }
  }
}

/**
 * Re-aplica en vivo los tokens CSS del tema activo a todos los gráficos ECharts montados
 * (ejes, grillas, leyendas y tooltips) para que el cambio de tema sea instantáneo sin titileo.
 */
export function refreshAllEChartsThemeTokens() {
  const txtPrimary = resolveCssColor('--text-primary', '#E2E8F0');
  const txtMuted = resolveCssColor('--text-secondary', '#94A3B8');
  const bgElev = resolveCssColor('--bg-elevated', '#0F172A');
  const borderSub = resolveCssColor('--border-subtle', 'rgba(148, 163, 184, 0.25)');
  const hairline = resolveCssColor('--border-hairline', 'rgba(148, 163, 184, 0.14)');

  for (const entry of [..._liveInstances]) {
    if (!entry.el || !entry.el.isConnected || !entry.chart) continue;
    try {
      const cur = entry.chart.getOption?.();
      if (!cur) continue;
      const patch = {};
      if (cur.tooltip) {
        patch.tooltip = {
          backgroundColor: bgElev,
          borderColor: borderSub,
          textStyle: { color: txtPrimary },
        };
      }
      if (Array.isArray(cur.xAxis) && cur.xAxis.length) {
        patch.xAxis = cur.xAxis.map(() => ({
          axisLabel: { color: txtMuted },
          axisLine: { lineStyle: { color: hairline } },
        }));
      }
      if (Array.isArray(cur.yAxis) && cur.yAxis.length) {
        patch.yAxis = cur.yAxis.map(() => ({
          axisLabel: { color: txtMuted },
          splitLine: { lineStyle: { color: hairline } },
        }));
      }
      if (Array.isArray(cur.legend) && cur.legend.length) {
        patch.legend = cur.legend.map(() => ({
          textStyle: { color: txtMuted },
        }));
      }
      entry.chart.setOption(patch, { lazyUpdate: true });
    } catch (_) {}
  }
}

export function makeLinearGrad(topColor, botColor, horizontal = false) {
  if (typeof window !== 'undefined' && window.echarts?.graphic?.LinearGradient) {
    return new window.echarts.graphic.LinearGradient(
      horizontal ? 0 : 0,
      0,
      horizontal ? 1 : 0,
      horizontal ? 0 : 1,
      [
        { offset: 0, color: topColor },
        { offset: 1, color: botColor },
      ]
    );
  }
  return topColor;
}

export function makeAreaGrad(hexColor, topAlpha = 0.38, botAlpha = 0.02) {
  const clean = String(hexColor || '#38BDF8').replace('#', '');
  let r = 56, g = 189, b = 248;
  if (clean.length === 6) {
    const pr = parseInt(clean.slice(0, 2), 16);
    const pg = parseInt(clean.slice(2, 4), 16);
    const pb = parseInt(clean.slice(4, 6), 16);
    if (Number.isFinite(pr) && Number.isFinite(pg) && Number.isFinite(pb)) {
      r = pr;
      g = pg;
      b = pb;
    }
  }
  return makeLinearGrad(`rgba(${r},${g},${b},${topAlpha})`, `rgba(${r},${g},${b},${botAlpha})`, false);
}

/**
 * Monta un gráfico ECharts en un contenedor responsivo con ResizeObserver y limpieza automática.
 */
export function mountEChartCanvas(option, { height = 220, className = '', onClick = null, ariaLabel = '' } = {}) {
  const host = h('div', {
    class: `aegis-echart-host ${className}`.trim(),
    role: 'img',
    'aria-label': ariaLabel || 'Gráfico interactivo',
    style: {
      width: '100%',
      height: typeof height === 'number' ? `${height}px` : String(height),
      minHeight: typeof height === 'number' ? `${height}px` : undefined,
      position: 'relative',
    },
  });

  const mState = getFinanceMotionState();
  const reduced = mState.isOff;
  ensureVisibilityHook();
  let waitRo = null;
  let waitAttempts = 0;
  const initChart = () => {
    if (!host.isConnected || typeof window === 'undefined' || !window.echarts) {
      if (waitRo) {
        waitRo.disconnect();
        waitRo = null;
      }
      return;
    }
    if (host.clientWidth < 10 || host.clientHeight < 10) {
      if (!waitRo && typeof ResizeObserver !== 'undefined') {
        waitRo = new ResizeObserver(() => {
          if (!host.isConnected) {
            waitRo?.disconnect();
            waitRo = null;
            return;
          }
          if (host.clientWidth >= 10 && host.clientHeight >= 10) {
            waitRo?.disconnect();
            waitRo = null;
            initChart();
          }
        });
        waitRo.observe(host);
      } else if (waitAttempts < 20) {
        waitAttempts += 1;
        window.requestAnimationFrame(initChart);
      }
      return;
    }
    if (waitRo) {
      waitRo.disconnect();
      waitRo = null;
    }
    const existing = window.echarts.getInstanceByDom(host);
    const baseDuration = reduced ? 0 : mState.isLive ? 520 : 240;
    const baseUpdate = reduced ? 0 : mState.isLive ? 280 : 180;
    const mergedOption = {
      backgroundColor: 'transparent',
      animation: !reduced,
      animationDuration: baseDuration,
      animationDurationUpdate: baseUpdate,
      animationEasing: 'cubicOut',
      ...option,
    };
    if (reduced) {
      mergedOption.animation = false;
      mergedOption.animationDuration = 0;
      mergedOption.animationDurationUpdate = 0;
    }

    if (existing && !existing.isDisposed?.()) {
      if (typeof window !== 'undefined') {
        window.__aegisEChartSetOptionCount = (window.__aegisEChartSetOptionCount || 0) + 1;
      }
      existing.setOption(mergedOption, true);
      return;
    }

    const chart = window.echarts.init(host, null, {
      renderer: 'canvas',
      devicePixelRatio: Math.min(window.devicePixelRatio || 1, 1.25),
      useDirtyRect: true,
    });

    if (typeof window !== 'undefined') {
      window.__aegisEChartSetOptionCount = (window.__aegisEChartSetOptionCount || 0) + 1;
    }
    chart.setOption(mergedOption, true);
    if (typeof document !== 'undefined' && document.hidden) {
      try {
        chart.getZr?.()?.animation?.pause?.();
      } catch (_) {}
    }
    if (typeof onClick === 'function') {
      chart.on('click', (params) => onClick(params));
    }

    let pointerInside = false;
    const entryRec = { el: host, chart, ro: null, resizeTimer: 0, onHostPointerEnter: null, onHostPointerLeave: null, idlePauseTimer: 0 };

    // Cooldown limpio para hover sin chart.clear() ni pausas agresivas (cero pantallazos en gráficos)
    const HOVER_REPLAY_COOLDOWN_MS = 1350;
    let lastDrawTs = performance.now();
    let hoverReplayCount = 0;
    host.dataset.chartHoverReplayCount = '0';

    const onHostPointerEnter = () => {
      pointerInside = true;
      if (!host.isConnected || chart.isDisposed?.()) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      try {
        chart.getZr?.()?.animation?.resume?.();
      } catch (_) {}
      const liveState = getFinanceMotionState();
      if (!liveState.isLive) return;
      const now = performance.now();
      if (now - lastDrawTs < HOVER_REPLAY_COOLDOWN_MS) return;
      lastDrawTs = now;
      hoverReplayCount += 1;
      host.dataset.chartHoverReplayCount = String(hoverReplayCount);
    };
    const onHostPointerLeave = () => {
      pointerInside = false;
    };
    entryRec.onHostPointerEnter = onHostPointerEnter;
    entryRec.onHostPointerLeave = onHostPointerLeave;
    host.addEventListener('pointerenter', onHostPointerEnter, { passive: true });
    host.addEventListener('pointerleave', onHostPointerLeave, { passive: true });

    let ro = null;
    let lastResizeW = host.clientWidth || 0;
    let lastResizeH = host.clientHeight || 0;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => {
        if (entryRec.resizeTimer) window.clearTimeout(entryRec.resizeTimer);
        entryRec.resizeTimer = window.setTimeout(() => {
          entryRec.resizeTimer = 0;
          const nextW = host.clientWidth || 0;
          const nextH = host.clientHeight || 0;
          if (Math.abs(nextW - lastResizeW) < 4 && Math.abs(nextH - lastResizeH) < 4) return;
          lastResizeW = nextW;
          lastResizeH = nextH;
          if (host.isConnected && !chart.isDisposed?.() && nextW > 10 && nextH > 10) {
            try {
              chart.resize({ animation: { duration: 0 } });
            } catch (_) {}
          }
        }, 110);
      });
      ro.observe(host);
    }

    entryRec.ro = ro;
    _liveInstances.add(entryRec);
    scheduleInstanceSweep();
  };

  host._updateOption = (nextOption) => {
    if (!host.isConnected || typeof window === 'undefined' || !window.echarts) return false;
    const inst = window.echarts.getInstanceByDom(host);
    if (!inst || inst.isDisposed?.()) return false;
    inst.setOption(nextOption, { notMerge: true, lazyUpdate: true });
    return true;
  };

  if (typeof window !== 'undefined') {
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(initChart);
    });
  }

  return host;
}

/**
 * Reutiliza una instancia ECharts existente en `existingHost` con `setOption`
 * o monta una nueva si todavía no existe en el DOM.
 */
export function updateOrMountEChart(existingHost, option, opts = {}) {
  if (existingHost && typeof existingHost._updateOption === 'function' && existingHost._updateOption(option)) {
    return existingHost;
  }
  return mountEChartCanvas(option, opts);
}

function getCommonChartChrome(ct) {
  const txtPrimary = resolveCssColor('--text-primary', '#F1F5F9');
  const txtMuted = resolveCssColor('--text-muted', '#94A3B8');
  const bgSurface = resolveCssColor('--bg-surface', '#0F172A');
  const borderSubtle = resolveCssColor('--border-subtle', 'rgba(148,163,184,0.22)');
  return {
    txtPrimary,
    txtMuted,
    bgSurface,
    borderSubtle,
    tooltipBase: {
      renderMode: 'richText',
      confine: true,
      backgroundColor: bgSurface,
      borderColor: ct.primary || borderSubtle,
      borderWidth: 1,
      textStyle: {
        color: txtPrimary,
        fontSize: 12,
        fontFamily: 'Inter, Segoe UI, sans-serif',
      },
    },
  };
}

/**
 * Dona 3D Glossy Interactiva con sombras, radios suaves, foco en hover y etiqueta central.
 */
export function buildEChartDonut({
  items = [],
  centerTitle = '',
  centerSub = '',
  height = 200,
  innerRadius = '56%',
  outerRadius = '82%',
  valueFormatter = null,
  onSelect = null,
  ariaLabel = '',
  theme = null,
  staticIdle = false,
} = {}) {
  const ct = theme || getActiveChartTheme();
  const chrome = getCommonChartChrome(ct);
  const reduced = isReducedMotion();
  const safeItems = (items || []).filter((it) => Number(it.value || 0) > 0);
  const data = safeItems.map((it, idx) => {
    const clr = it.color || getChartSeriesColor(idx, ct);
    return {
      name: it.label || it.name || `Item ${idx + 1}`,
      value: Number(it.value || 0),
      id: it.id,
      itemStyle: {
        color: clr,
        borderColor: chrome.bgSurface,
        borderWidth: 2,
        borderRadius: ct.style === 'sao-circular' ? 8 : ct.style === 'neon' ? 2 : 5,
        shadowBlur: ct.glow ? 12 : 8,
        shadowColor: `${clr}44`,
      },
    };
  });

  // Anillo orbital vivo alrededor de la dona para mantener movimiento continuo
  const ringData = Array.from({ length: 16 }, () => ({ value: 1 }));
  const option = {
    tooltip: {
      ...chrome.tooltipBase,
      trigger: 'item',
      formatter: (p) => {
        if (p.seriesIndex === 1) return '';
        const valTxt = typeof valueFormatter === 'function' ? valueFormatter(p.value, p) : String(p.value);
        return `${p.name}\n${valTxt} (${Math.round(p.percent || 0)}%)`;
      },
    },
    title: centerTitle
      ? {
          text: centerTitle,
          subtext: centerSub || '',
          left: 'center',
          top: centerSub ? '38%' : '44%',
          itemGap: 2,
          textStyle: {
            color: chrome.txtPrimary,
            fontSize: 14,
            fontWeight: 800,
            fontFamily: 'JetBrains Mono, Consolas, monospace',
          },
          subtextStyle: {
            color: chrome.txtMuted,
            fontSize: 10,
            fontWeight: 500,
          },
        }
      : undefined,
    series: [
      {
        type: 'pie',
        radius: [innerRadius, outerRadius],
        center: ['50%', '50%'],
        avoidLabelOverlap: true,
        padAngle: safeItems.length > 1 ? 2 : 0,
        label: { show: false },
        labelLine: { show: false },
        emphasis: {
          scale: true,
          scaleSize: 6,
          itemStyle: {
            shadowBlur: 20,
            shadowColor: `${ct.primary}66`,
          },
        },
        data: data.length > 0
          ? data
          : [{ name: 'Sin datos', value: 1, itemStyle: { color: chrome.borderSubtle } }],
      },
      {
        type: 'gauge',
        center: ['50%', '50%'],
        radius: '92%',
        startAngle: 90,
        endAngle: -270,
        silent: true,
        axisLine: { show: false },
        splitLine: { show: false },
        axisLabel: { show: false },
        pointer: { show: false },
        axisTick: {
          distance: -2,
          length: 4,
          splitNumber: 3,
          lineStyle: { color: ct.primary, width: 1.4, opacity: 0.45 },
        },
        detail: { show: false },
        data: ringData.slice(0, 1),
      },
    ],
  };

  const host = mountEChartCanvas(option, {
    height,
    className: 'aegis-echart-donut',
    ariaLabel,
    onClick: onSelect
      ? (params) => {
          if (params.seriesIndex !== 0) return;
          const item = safeItems[params.dataIndex];
          if (item) onSelect(item);
        }
      : null,
  });

  return host;
}

/**
 * Gráfico de Barras 3D-Glossy (vertical u horizontal, agrupado o apilado) con gradientes y sombras.
 */
export function buildEChartBars({
  labels = [],
  series = [],
  height = 210,
  horizontal = false,
  stacked = false,
  activeIndex = -1,
  valueFormatter = null,
  axisFormatter = null,
  onClickBar = null,
  ariaLabel = '',
  theme = null,
  staticIdle = false,
} = {}) {
  const ct = theme || getActiveChartTheme();
  const chrome = getCommonChartChrome(ct);
  const rad = ct.style === 'sao-circular' ? 99 : ct.style === 'neon' ? 2 : Math.max(3, Math.min(8, Number(ct.barRx || 5)));

  const builtSeries = (series || []).map((s, sIdx) => {
    const topClr = s.colorTop || s.color || getChartSeriesColor(sIdx, ct);
    const botClr = s.colorBot || s.color || ct.primaryBot || topClr;
    return {
      name: s.name || `Serie ${sIdx + 1}`,
      type: 'bar',
      stack: stacked ? 'total' : undefined,
      barMaxWidth: horizontal ? 16 : 28,
      showBackground: Boolean(s.showBackground || horizontal),
      backgroundStyle: {
        color: resolveCssColor('--track-bg', 'rgba(148,163,184,0.12)'),
        borderRadius: horizontal ? [0, rad, rad, 0] : [rad, rad, 2, 2],
      },
      itemStyle: {
        borderRadius: horizontal ? [0, rad, rad, 0] : [rad, rad, 2, 2],
        color: makeLinearGrad(topClr, botClr, horizontal),
        shadowBlur: ct.glow ? 10 : 6,
        shadowColor: `${topClr}38`,
        shadowOffsetY: horizontal ? 0 : 2,
      },
      emphasis: {
        focus: 'series',
        itemStyle: {
          shadowBlur: 18,
          shadowColor: `${topClr}77`,
        },
      },
      data: (s.data || []).map((val, idx) => {
        const isObj = val && typeof val === 'object';
        const num = isObj ? Number(val.value || 0) : Number(val || 0);
        const itemClr = isObj && val.color ? val.color : null;
        const isAct = activeIndex >= 0 && idx === activeIndex;
        return {
          value: num,
          itemStyle: itemClr
            ? {
                color: makeLinearGrad(itemClr, itemClr, horizontal),
                borderRadius: horizontal ? [0, rad, rad, 0] : [rad, rad, 2, 2],
                shadowBlur: 10,
                shadowColor: `${itemClr}44`,
              }
            : isAct
              ? {
                  color: makeLinearGrad(ct.primaryTop || ct.primary, ct.primaryBot || ct.primary, horizontal),
                  shadowBlur: 18,
                  shadowColor: `${ct.primary}80`,
                }
              : undefined,
          label: isAct
            ? {
                show: true,
                position: horizontal ? 'right' : 'top',
                distance: 6,
                color: chrome.txtPrimary,
                fontSize: 10,
                fontWeight: 700,
                fontFamily: 'JetBrains Mono, Consolas, monospace',
                formatter: () => (typeof valueFormatter === 'function' ? valueFormatter(num) : String(num)),
              }
            : horizontal && s.showRightValues
              ? {
                  show: true,
                  position: 'right',
                  distance: 8,
                  color: chrome.txtPrimary,
                  fontSize: 11,
                  fontWeight: 700,
                  fontFamily: 'JetBrains Mono, Consolas, monospace',
                  formatter: () => (typeof valueFormatter === 'function' ? valueFormatter(num) : String(num)),
                }
              : undefined,
        };
      }),
    };
  });

  const catAxis = {
    type: 'category',
    data: labels,
    inverse: horizontal,
    axisLine: { show: false },
    axisTick: { show: false },
    axisLabel: {
      color: chrome.txtMuted,
      fontSize: 10.5,
      interval: 0,
      width: horizontal ? 92 : undefined,
      overflow: 'truncate',
    },
  };
  let maxNumericVal = 0;
  for (const s of series || []) {
    for (const val of s.data || []) {
      const n = val && typeof val === 'object' ? Number(val.value || 0) : Number(val || 0);
      if (Number.isFinite(n) && Math.abs(n) > maxNumericVal) maxNumericVal = Math.abs(n);
    }
  }
  const allZeroData = maxNumericVal <= 0;

  const valAxis = {
    type: 'value',
    show: !horizontal,
    min: allZeroData ? 0 : undefined,
    max: allZeroData ? (typeof axisFormatter === 'function' ? 10000 : 100) : undefined,
    splitNumber: allZeroData ? 2 : 3,
    axisLine: { show: false },
    axisTick: { show: false },
    splitLine: {
      lineStyle: {
        color: chrome.borderSubtle,
        type: 'dashed',
        opacity: 0.45,
      },
    },
    axisLabel: {
      color: chrome.txtMuted,
      fontSize: 10,
      fontFamily: 'JetBrains Mono, Consolas, monospace',
      formatter: typeof axisFormatter === 'function' ? axisFormatter : undefined,
    },
  };

  // Movimiento nativo ZRender GPU en Finanzas y BI (gobernado por <html data-motion="live|subtle|off"> y software_safe)
  const mState = getFinanceMotionState();
  const allowMotion = !staticIdle && !allZeroData && mState.isLive;

  const finalSeries = builtSeries.map((bs, sIdx) => ({
    ...bs,
    animationDelay: mState.isLive ? (idx) => idx * 45 + sIdx * 35 : 0,
    animationDuration: mState.isOff ? 0 : mState.isLive ? 760 : 300,
    animationEasing: 'cubicOut',
  }));
  if (allowMotion && labels.length > 0 && builtSeries.length > 0) {
    const firstSeries = builtSeries[0];
    let peakIdx = activeIndex >= 0 && activeIndex < labels.length ? activeIndex : 0;
    let peakVal = -Infinity;
    (firstSeries.data || []).forEach((d, idx) => {
      const n = d && typeof d === 'object' ? Number(d.value || 0) : Number(d || 0);
      if (activeIndex < 0 && Number.isFinite(n) && n > peakVal) {
        peakVal = n;
        peakIdx = idx;
      }
    });
    const rawTarget = (firstSeries.data || [])[peakIdx];
    const targetVal = rawTarget && typeof rawTarget === 'object' ? Number(rawTarget.value || 0) : Number(rawTarget || 0);
    if (Number.isFinite(targetVal) && targetVal > 0) {
      finalSeries.push({
        name: '__pulse',
        type: 'effectScatter',
        showEffectOn: 'emphasis',
        coordinateSystem: 'cartesian2d',
        silent: true,
        tooltip: { show: false },
        z: 8,
        symbolSize: 7,
        rippleEffect: { brushType: 'stroke', scale: 2.6, period: 5.2 },
        itemStyle: { color: ct.primary },
        data: [horizontal ? [targetVal, labels[peakIdx]] : [labels[peakIdx], targetVal]],
      });
    }
  }

  const option = {
    tooltip: {
      ...chrome.tooltipBase,
      trigger: 'axis',
      axisPointer: { type: 'shadow', shadowStyle: { color: `${ct.primary}12` } },
      formatter: (params) => {
        const list = (Array.isArray(params) ? params : [params]).filter((p) => p.seriesType !== 'effectScatter');
        const head = list[0]?.axisValueLabel || '';
        const rows = list.map((p) => {
          const rawV = horizontal && Array.isArray(p.value) ? p.value[0] : p.value;
          const v = typeof valueFormatter === 'function' ? valueFormatter(rawV) : String(rawV);
          return `${p.seriesName}: ${v}`;
        });
        return `${head}\n${rows.join('\n')}`;
      },
    },
    grid: horizontal
      ? { top: 8, bottom: 8, left: 10, right: 86, containLabel: true }
      : { top: activeIndex >= 0 ? 28 : 14, bottom: 8, left: 8, right: 10, containLabel: true },
    xAxis: horizontal ? valAxis : catAxis,
    yAxis: horizontal ? catAxis : valAxis,
    series: finalSeries,
  };

  const host = mountEChartCanvas(option, {
    height,
    className: horizontal ? 'aegis-echart-hbar' : 'aegis-echart-bar',
    ariaLabel,
    onClick: onClickBar ? (p) => onClickBar(p.dataIndex, p) : null,
  });

  // Movimiento nativo ZRender vía effectScatter sin bucle chart.setOption() (cero titileo y cero corte de tooltips)
  const waveTick = null;
  if (waveTick) host.dataset.waveTick = '1';
  return host;
}

/**
 * Muestrea una curva cúbica monótona (Fritsch-Carlson) a partir de valores numéricos Y sobre x = 0..N-1.
 * Produce ~120+ coordenadas exactas `[xFloat, yVal]` sin sobrepasos negativos (overshoot) para que
 * tanto la serie `line` (`smooth: false`) como el pulso luminoso `lines` (`polyline: true`) compartan
 * exactamente la misma trayectoria sobre un eje X continuo (`type: 'value'`).
 */
export function sampleSmoothSpline(yValues = [], stepsPerSegment = 16) {
  const ys = (Array.isArray(yValues) ? yValues : []).map((val) => {
    if (val === null || val === undefined) return null;
    const raw = val && typeof val === 'object' ? (val.value === null || val.value === undefined ? null : Number(val.value)) : Number(val);
    return raw !== null && Number.isFinite(raw) ? raw : null;
  });
  const hasNull = ys.some((v) => v === null);
  if (hasNull) {
    return ys.map((v, idx) => [idx, v]);
  }
  const n = ys.length;
  if (n === 0) return [];
  if (n === 1) return [[0, ys[0]]];

  const steps = Math.max(4, Math.min(24, Math.round(stepsPerSegment)));
  const slopes = new Array(n - 1);
  for (let i = 0; i < n - 1; i += 1) {
    slopes[i] = ys[i + 1] - ys[i];
  }

  // Tangentes monótonas de Fritsch-Carlson (suaves en picos, sin hundirse bajo 0 en tramos planos)
  const tangents = new Array(n);
  tangents[0] = slopes[0];
  tangents[n - 1] = slopes[n - 2];
  for (let i = 1; i < n - 1; i += 1) {
    const d0 = slopes[i - 1];
    const d1 = slopes[i];
    if (d0 === 0 || d1 === 0 || (d0 > 0) !== (d1 > 0)) {
      tangents[i] = 0;
    } else {
      tangents[i] = (2 * d0 * d1) / (d0 + d1);
    }
  }

  // Clamping de monotonía
  for (let i = 0; i < n - 1; i += 1) {
    const dk = slopes[i];
    if (dk === 0) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
    } else {
      const a = tangents[i] / dk;
      const b = tangents[i + 1] / dk;
      const mag = Math.hypot(a, b);
      if (mag > 3) {
        const tau = 3 / mag;
        tangents[i] = tau * a * dk;
        tangents[i + 1] = tau * b * dk;
      }
    }
  }

  const out = [];
  for (let i = 0; i < n - 1; i += 1) {
    const y0 = ys[i];
    const y1 = ys[i + 1];
    const m0 = tangents[i];
    const m1 = tangents[i + 1];
    for (let s = 0; s < steps; s += 1) {
      const t = s / steps;
      const t2 = t * t;
      const t3 = t2 * t;
      const h00 = 2 * t3 - 3 * t2 + 1;
      const h10 = t3 - 2 * t2 + t;
      const h01 = -2 * t3 + 3 * t2;
      const h11 = t3 - t2;
      const x = i + t;
      const y = h00 * y0 + h10 * m0 + h01 * y1 + h11 * m1;
      out.push([Number(x.toFixed(4)), Number(y.toFixed(2))]);
    }
  }
  out.push([n - 1, Number(ys[n - 1].toFixed(2))]);
  return out;
}

export function interpolateSmoothLineCoords(pts, stepsPerSeg = 6) {
  if (!Array.isArray(pts) || pts.length < 2) return pts || [];
  if (pts.length === 2) return pts;
  const out = [];
  for (let i = 0; i < pts.length - 1; i += 1) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    for (let s = 0; s < stepsPerSeg; s += 1) {
      const t = s / stepsPerSeg;
      const t2 = t * t;
      const t3 = t2 * t;
      const x = p1[0] + (p2[0] - p1[0]) * t;
      const y =
        0.5 *
        (2 * p1[1] +
          (-p0[1] + p2[1]) * t +
          (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
          (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
      out.push([Number(x.toFixed(3)), Number(y.toFixed(2))]);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/**
 * Gráfico de Línea / Área Suavizada con brillo, gradiente de área y nodos interactivos.
 */
export function buildEChartLineArea({
  labels = [],
  series = [],
  height = 210,
  valueFormatter = null,
  axisFormatter = null,
  ariaLabel = '',
  theme = null,
  staticIdle = false,
} = {}) {
  const ct = theme || getActiveChartTheme();
  const chrome = getCommonChartChrome(ct);

  const nLabels = Array.isArray(labels) ? labels.length : 0;
  const stepsPerSeg = nLabels > 1 ? Math.max(6, Math.min(18, Math.round(120 / (nLabels - 1)))) : 12;

  const sampledBySeries = (series || []).map((s) => sampleSmoothSpline(s.data || [], stepsPerSeg));

  const builtSeries = (series || []).map((s, idx) => {
    const clr = s.color || getChartSeriesColor(idx, ct);
    const pts = sampledBySeries[idx] || [];
    return {
      name: s.name || `Serie ${idx + 1}`,
      type: 'line',
      smooth: false,
      symbol: 'none',
      showSymbol: false,
      lineStyle: {
        color: clr,
        width: s.width || ct.strokeWidth || 2.5,
        type: s.dashed ? 'dashed' : 'solid',
        shadowBlur: ct.glow ? 12 : 6,
        shadowColor: `${clr}55`,
      },
      itemStyle: {
        color: clr,
        borderColor: chrome.bgSurface,
        borderWidth: 2,
      },
      areaStyle: s.area !== false ? { color: makeAreaGrad(clr, ct.areaOpacity || 0.28, 0.02) } : undefined,
      emphasis: { focus: 'series' },
      data: pts,
    };
  });

  let maxLineVal = 0;
  for (const s of series || []) {
    for (const val of s.data || []) {
      const n = val && typeof val === 'object' ? Number(val.value || 0) : Number(val || 0);
      if (Number.isFinite(n) && Math.abs(n) > maxLineVal) maxLineVal = Math.abs(n);
    }
  }
  const allZeroLine = maxLineVal <= 0;

  // Pulso luminoso viajero usando EXACTAMENTE el mismo array spline muestreado sobre eje X continuo (cero desfasaje)
  const mState = getFinanceMotionState();
  const allowLineMotion = !staticIdle && !allZeroLine && mState.isLive;

  const liveOverlays = [];
  if (allowLineMotion && nLabels >= 2 && (series || []).length > 0) {
    const primary = series[0];
    const primaryClr = primary.color || getChartSeriesColor(0, ct);
    const primaryPts = sampledBySeries[0] || [];
    if (primaryPts.length >= 2) {
      liveOverlays.push({
        name: '__trail',
        type: 'lines',
        coordinateSystem: 'cartesian2d',
        polyline: true,
        silent: true,
        tooltip: { show: false },
        z: 7,
        lineStyle: { color: primaryClr, width: 0, opacity: 0 },
        effect: {
          show: true,
          period: 4.5,
          trailLength: 0.28,
          symbol: 'circle',
          symbolSize: 4,
          color: primaryClr,
        },
        data: [{ coords: primaryPts }],
      });
      const lastPt = primaryPts[primaryPts.length - 1];
      liveOverlays.push({
        name: '__head',
        type: 'effectScatter',
        coordinateSystem: 'cartesian2d',
        silent: true,
        tooltip: { show: false },
        z: 8,
        symbolSize: 7,
        rippleEffect: { brushType: 'stroke', scale: 2.8, period: 3.8 },
        itemStyle: { color: primaryClr },
        data: [lastPt],
      });
    }
  }

  const option = {
    animation: !mState.isOff,
    animationDuration: mState.isOff ? 0 : mState.isLive ? 900 : 300,
    animationDurationUpdate: mState.isOff ? 0 : mState.isLive ? 520 : 220,
    animationEasing: 'cubicOut',
    tooltip: {
      ...chrome.tooltipBase,
      trigger: 'axis',
      axisPointer: {
        type: 'line',
        lineStyle: { color: ct.primary, type: 'dashed', width: 1.2 },
      },
      formatter: (params) => {
        const list = (Array.isArray(params) ? params : [params]).filter((p) => p.seriesType === 'line');
        if (!list.length) return '';
        const xVal = Array.isArray(list[0].value) ? list[0].value[0] : 0;
        const lblIdx = Math.max(0, Math.min(nLabels - 1, Math.round(Number(xVal) || 0)));
        const head = labels[lblIdx] || '';
        const rows = list.map((p) => {
          const yRaw = Array.isArray(p.value) ? p.value[1] : p.value;
          const v = typeof valueFormatter === 'function' ? valueFormatter(yRaw) : String(yRaw);
          return `${p.seriesName}: ${v}`;
        });
        return `${head}\n${rows.join('\n')}`;
      },
    },
    grid: { top: 16, bottom: 8, left: 10, right: 14, containLabel: true },
    xAxis: {
      type: 'value',
      min: 0,
      max: Math.max(1, nLabels - 1),
      interval: nLabels <= 8 ? 1 : Math.max(1, Math.ceil((nLabels - 1) / 7)),
      axisLine: { show: false },
      axisTick: { show: false },
      splitLine: { show: false },
      axisLabel: {
        color: chrome.txtMuted,
        fontSize: 10,
        formatter: (v) => {
          const idx = Math.round(Number(v));
          return Math.abs(v - idx) < 0.05 && idx >= 0 && idx < nLabels ? String(labels[idx]) : '';
        },
      },
    },
    yAxis: {
      type: 'value',
      min: allZeroLine ? 0 : undefined,
      max: allZeroLine ? (typeof axisFormatter === 'function' ? 10000 : 100) : undefined,
      splitNumber: allZeroLine ? 2 : 3,
      axisLine: { show: false },
      axisTick: { show: false },
      splitLine: { lineStyle: { color: chrome.borderSubtle, type: 'dashed', opacity: 0.45 } },
      axisLabel: {
        color: chrome.txtMuted,
        fontSize: 10,
        fontFamily: 'JetBrains Mono, Consolas, monospace',
        formatter: typeof axisFormatter === 'function' ? axisFormatter : undefined,
      },
    },
    series: [...builtSeries, ...liveOverlays],
  };

  return mountEChartCanvas(option, { height, className: 'aegis-echart-line', ariaLabel });
}

/**
 * Gráfico de Radar Centrado con etiquetas que nunca tocan los bordes y relleno luminoso.
 */
export function buildEChartRadar({
  indicators = [],
  values = [],
  name = 'Estructura',
  height = 220,
  ariaLabel = '',
  theme = null,
  staticIdle = false,
} = {}) {
  const ct = theme || getActiveChartTheme();
  const chrome = getCommonChartChrome(ct);
  const clr = ct.primary || '#38BDF8';
  const sec = ct.secondary || '#A78BFA';

  const option = {
    tooltip: {
      ...chrome.tooltipBase,
      trigger: 'item',
    },
    radar: {
      center: ['50%', '52%'],
      radius: '64%',
      splitNumber: 4,
      axisName: {
        color: chrome.txtPrimary,
        fontSize: 11,
        fontWeight: 600,
      },
      axisNameGap: 10,
      splitLine: { lineStyle: { color: chrome.borderSubtle, opacity: 0.55 } },
      splitArea: { areaStyle: { color: ['transparent', `${clr}08`] } },
      axisLine: { lineStyle: { color: chrome.borderSubtle, opacity: 0.5 } },
      indicator: (indicators || []).map((ind) => ({
        name: ind.label || ind.name,
        max: Number(ind.max || 100),
      })),
    },
    series: [
      {
        type: 'radar',
        symbol: 'circle',
        symbolSize: 6,
        data: [
          {
            value: values,
            name,
            lineStyle: {
              color: clr,
              width: 2.3,
              shadowBlur: 10,
              shadowColor: `${clr}66`,
            },
            itemStyle: {
              color: sec,
              borderColor: '#FFFFFF',
              borderWidth: 1.5,
            },
            areaStyle: {
              color: makeAreaGrad(clr, 0.34, 0.08),
            },
          },
        ],
      },
    ],
  };

  const host = mountEChartCanvas(option, { height, className: 'aegis-echart-radar', ariaLabel });
  return host;
}

/**
 * Velocímetro Circular 3D Glossy Animado con anillo orbital rotatorio continuo.
 */
export function buildEChartGauge({
  pct = 0,
  centerTitle = '',
  centerSub = '',
  color = null,
  height = 178,
  ariaLabel = '',
  theme = null,
  tooltipText = '',
} = {}) {
  const ct = theme || getActiveChartTheme();
  const chrome = getCommonChartChrome(ct);
  const reduced = isReducedMotion();
  const safePct = Math.max(0, Math.min(100, Number(pct) || 0));
  const arcColor = color || (safePct > 70 ? ct.expense : safePct > 45 ? ct.warning : ct.income);
  const trackBg = resolveCssColor('--track-bg', 'rgba(148,163,184,0.16)');

  const option = {
    tooltip: {
      ...chrome.tooltipBase,
      trigger: 'item',
      formatter: () => tooltipText || `${centerSub || 'Nivel'}: ${centerTitle || `${Math.round(safePct)}%`}`,
    },
    series: [
      {
        type: 'gauge',
        startAngle: 205,
        endAngle: -25,
        min: 0,
        max: 100,
        center: ['50%', '56%'],
        radius: '84%',
        progress: {
          show: true,
          width: 14,
          roundCap: true,
          itemStyle: {
            color: makeLinearGrad(arcColor, ct.primary || arcColor, true),
            shadowBlur: 14,
            shadowColor: `${arcColor}66`,
          },
        },
        pointer: {
          show: true,
          icon: 'triangle',
          length: '12%',
          width: 9,
          offsetCenter: [0, '-60%'],
          itemStyle: {
            color: arcColor,
            shadowBlur: 8,
            shadowColor: `${arcColor}88`,
          },
        },
        anchor: { show: false },
        axisLine: {
          roundCap: true,
          lineStyle: { width: 14, color: [[1, trackBg]] },
        },
        axisTick: {
          distance: -22,
          splitNumber: 4,
          lineStyle: { width: 1.2, color: chrome.borderSubtle },
        },
        splitLine: {
          distance: -24,
          length: 7,
          lineStyle: { width: 1.8, color: arcColor, opacity: 0.55 },
        },
        axisLabel: { show: false },
        title: {
          show: Boolean(centerSub),
          offsetCenter: [0, '30%'],
          color: chrome.txtMuted,
          fontSize: 10.5,
        },
        detail: {
          valueAnimation: !reduced,
          offsetCenter: [0, '4%'],
          fontSize: 22,
          fontWeight: 800,
          fontFamily: 'JetBrains Mono, Consolas, monospace',
          color: chrome.txtPrimary,
          formatter: () => centerTitle || `${Math.round(safePct)}%`,
        },
        data: [{ value: safePct, name: centerSub || '' }],
      },
      {
        type: 'gauge',
        center: ['50%', '56%'],
        radius: '94%',
        startAngle: 90,
        endAngle: -270,
        silent: true,
        axisLine: { show: false },
        splitLine: { show: false },
        axisLabel: { show: false },
        pointer: { show: false },
        axisTick: {
          distance: -2,
          length: 4,
          splitNumber: 3,
          lineStyle: { color: arcColor, width: 1.3, opacity: 0.42 },
        },
        detail: { show: false },
        data: [{ value: 1 }],
      },
    ],
  };

  const host = mountEChartCanvas(option, { height, className: 'aegis-echart-gauge', ariaLabel });
  return host;
}
