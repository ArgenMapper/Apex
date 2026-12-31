/**
 * AEGIS — Hexágono Regular Simétrico de 6 Vértices SVG (Animado e Interactivo).
 * Adapta al instante etiquetas y paleta entre Modo Profesional y Modo Estrategia (RPG).
 */

import { h, svg } from '../dom.js';
import { ATTRIBUTE_LABELS, BRANCH_THEMES, bus, isProMode, store } from '../state.js';
import { getActiveChartTheme } from '../modules/finances/chart-themes.js';
import { hideTooltip, moveTooltip, showTooltip } from './tooltip.js';

const isEn = () => (store.config?.ui_prefs?.language || 'es') === 'en';
const tr = (es, en) => (isEn() ? en : es);

export const HEX_ATTR_KEYS = Object.freeze([
  'intellect',
  'strategy',
  'finance',
  'discipline',
  'creativity',
  'vitality',
]);

const PRO_RADAR_META = Object.freeze({
  intellect: { label: 'Conocimiento', labelEn: 'Knowledge', color: '#38BDF8', fullLabel: 'Conocimiento', fullLabelEn: 'Knowledge' },
  strategy: { label: 'Foco', labelEn: 'Focus', color: '#818CF8', fullLabel: 'Foco estratégico', fullLabelEn: 'Strategic focus' },
  finance: { label: 'Finanzas', labelEn: 'Finance', color: '#34D399', fullLabel: 'Finanzas', fullLabelEn: 'Finance' },
  discipline: { label: 'Ejecución', labelEn: 'Execution', color: '#60A5FA', fullLabel: 'Ejecución', fullLabelEn: 'Execution' },
  creativity: { label: 'Balance', labelEn: 'Balance', color: '#2DD4BF', fullLabel: 'Balance creativo', fullLabelEn: 'Creative balance' },
  vitality: { label: 'Constancia', labelEn: 'Consistency', color: '#A78BFA', fullLabel: 'Constancia diaria', fullLabelEn: 'Daily consistency' },
});

const RPG_RADAR_META = Object.freeze({
  intellect: { label: 'Intelecto', labelEn: 'Intellect', color: '#38BDF8', fullLabel: 'Intelecto', fullLabelEn: 'Intellect' },
  strategy: { label: 'Estrategia', labelEn: 'Strategy', color: '#FBBF24', fullLabel: 'Estrategia', fullLabelEn: 'Strategy' },
  finance: { label: 'Finanzas', labelEn: 'Finance', color: '#34D399', fullLabel: 'Finanzas', fullLabelEn: 'Finance' },
  discipline: { label: 'Disciplina', labelEn: 'Discipline', color: '#A78BFA', fullLabel: 'Disciplina', fullLabelEn: 'Discipline' },
  creativity: { label: 'Creatividad', labelEn: 'Creativity', color: '#FB7185', fullLabel: 'Creatividad', fullLabelEn: 'Creativity' },
  vitality: { label: 'Vitalidad', labelEn: 'Vitality', color: '#2DD4BF', fullLabel: 'Vitalidad / Constancia', fullLabelEn: 'Vitality / Consistency' },
});

const PRO_PALETTE = Object.freeze({
  stroke: 'var(--accent-cyan, #38BDF8)',
  stops: [
    { offset: '0%', color: '#38BDF8', opacity: '0.26' },
    { offset: '52%', color: '#818CF8', opacity: '0.18' },
    { offset: '100%', color: '#2DD4BF', opacity: '0.24' },
  ],
  outerStroke: 'var(--border-strong)',
  outerFill: 'rgba(96, 165, 250, 0.04)',
  labelFill: 'var(--text-secondary)',
});

const RPG_PALETTE = Object.freeze({
  stroke: 'var(--accent-amber, #FBBF24)',
  stops: [
    { offset: '0%', color: '#FBBF24', opacity: '0.32' },
    { offset: '52%', color: '#38BDF8', opacity: '0.24' },
    { offset: '100%', color: '#34D399', opacity: '0.30' },
  ],
  outerStroke: 'var(--border-strong)',
  outerFill: 'rgba(251, 191, 36, 0.05)',
  labelFill: 'var(--text-primary)',
});

const CX = 180;
const CY = 154;
const RADIUS = 76;
const LABEL_RADIUS = 104;
const RING_STEPS = [0.2, 0.4, 0.6, 0.8, 1.0];

let _gradSeq = 0;

function safeFinite(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function currentProFlag() {
  return typeof isProMode === 'function' ? isProMode() : false;
}

function getAttrLabel(key, pro = currentProFlag()) {
  const en = isEn();
  if (pro) {
    const meta = PRO_RADAR_META[key];
    return (meta && (en ? meta.labelEn : meta.label)) || key;
  }
  if (RPG_RADAR_META[key]) {
    return en ? RPG_RADAR_META[key].labelEn : RPG_RADAR_META[key].label;
  }
  return (ATTRIBUTE_LABELS && ATTRIBUTE_LABELS[key]) || key;
}

function getAttrTooltipLabel(key, pro = currentProFlag()) {
  const en = isEn();
  if (pro) {
    const meta = PRO_RADAR_META[key];
    return (meta && (en ? meta.fullLabelEn : meta.fullLabel)) || getAttrLabel(key, true);
  }
  const meta = RPG_RADAR_META[key];
  return (meta && (en ? meta.fullLabelEn : meta.fullLabel)) || getAttrLabel(key, false);
}

function getActiveRadarPalette(pro = currentProFlag()) {
  const ct = getActiveChartTheme();
  if (ct && ct.isColorTheme) {
    return {
      stroke: ct.primary,
      stops: [
        { offset: '0%', color: ct.primary, opacity: '0.34' },
        { offset: '52%', color: ct.secondary, opacity: '0.24' },
        { offset: '100%', color: ct.income, opacity: '0.30' },
      ],
      outerStroke: 'var(--border-strong)',
      outerFill: `${ct.primary}0D`,
      labelFill: pro ? 'var(--text-secondary)' : 'var(--text-primary)',
    };
  }
  return pro ? PRO_PALETTE : RPG_PALETTE;
}

function getAttrColor(key, pro = currentProFlag()) {
  const ct = getActiveChartTheme();
  if (ct && ct.isColorTheme) {
    const idx = Math.max(0, HEX_ATTR_KEYS.indexOf(key));
    return ct.series[idx % ct.series.length];
  }
  if (pro) {
    return (PRO_RADAR_META[key] && PRO_RADAR_META[key].color) || '#60A5FA';
  }
  return (
    (BRANCH_THEMES && BRANCH_THEMES[key] && BRANCH_THEMES[key].color) ||
    (RPG_RADAR_META[key] && RPG_RADAR_META[key].color) ||
    '#38BDF8'
  );
}

function polarPoint(index, ratio, radius = RADIUS) {
  const angle = -Math.PI / 2 + (index * 2 * Math.PI) / HEX_ATTR_KEYS.length;
  const r = safeFinite(radius, RADIUS) * Math.max(0, safeFinite(ratio, 0));
  const x = CX + r * Math.cos(angle);
  const y = CY + r * Math.sin(angle);
  return [Number(x.toFixed(2)), Number(y.toFixed(2))];
}

function computeRatios(attributesObj) {
  const vals = HEX_ATTR_KEYS.map((k) => Math.max(0, safeFinite(attributesObj && attributesObj[k], 0)));
  const maxVal = Math.max(0, ...vals);
  if (maxVal <= 0) {
    return vals.map(() => 0);
  }
  const scaleTop = Math.max(150, maxVal);
  return vals.map((v) => (v <= 0 ? 0.08 : Math.max(0.18, Math.min(1.0, v / scaleTop))));
}

function getAttrStats(key, attributesObj, attributeLevels) {
  const vals = HEX_ATTR_KEYS.map((k) => Math.max(0, safeFinite(attributesObj && attributesObj[k], 0)));
  const totalSum = vals.reduce((acc, v) => acc + v, 0);
  const rawVal = Math.max(0, Math.round(safeFinite(attributesObj && attributesObj[key], 0)));
  const sharePct = totalSum > 0 ? Math.round((rawVal / totalSum) * 100) : Math.round(100 / HEX_ATTR_KEYS.length);

  const lvlInfo = attributeLevels && attributeLevels[key];
  if (lvlInfo && Number.isFinite(Number(lvlInfo.xp))) {
    return {
      xp: Math.max(0, Math.round(Number(lvlInfo.xp))),
      level: Math.max(1, safeFinite(lvlInfo.level, 1)),
      inLevelXp: Math.max(0, safeFinite(lvlInfo.inLevelXp, 0)),
      nextLevelXp: Math.max(1, safeFinite(lvlInfo.nextLevelXp, 150)),
      sharePct,
    };
  }
  return {
    xp: rawVal,
    level: Math.max(1, 1 + Math.floor(rawVal / 150)),
    inLevelXp: rawVal % 150,
    nextLevelXp: 150,
    sharePct,
  };
}

function buildAxisTooltipNode(key, stats, isSelected) {
  const pro = currentProFlag();
  const color = getAttrColor(key, pro);
  const label = getAttrTooltipLabel(key, pro);

  return h(
    'div',
    {
      style: {
        display: 'flex',
        flexDirection: 'column',
        gap: '5px',
        minWidth: '188px',
        maxWidth: '240px',
      },
    },
    h(
      'div',
      {
        style: {
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
        },
      },
      h('strong', { style: { color, fontSize: '12.5px', lineHeight: '1.25' } }, label),
      h(
        'span',
        {
          class: 'mono',
          style: {
            color: 'var(--text-primary)',
            fontSize: '11px',
            fontWeight: '700',
            whiteSpace: 'nowrap',
            flexShrink: '0',
          },
        },
        pro ? tr(`${stats.sharePct}% foco`, `${stats.sharePct}% focus`) : tr(`Nv. ${stats.level}`, `Lv. ${stats.level}`)
      )
    ),
    h(
      'div',
      {
        class: 'mono',
        style: { fontSize: '11px', color: 'var(--text-secondary)', lineHeight: '1.35' },
      },
      pro
        ? tr(`Dedicación acumulada: ${stats.xp} pts`, `Accumulated focus: ${stats.xp} pts`)
        : tr(`${stats.xp} XP totales (${stats.inLevelXp}/${stats.nextLevelXp})`, `${stats.xp} total XP (${stats.inLevelXp}/${stats.nextLevelXp})`)
    ),
    h(
      'div',
      {
        style: {
          fontSize: '10.5px',
          color: isSelected ? 'var(--accent-amber)' : 'var(--text-muted)',
          lineHeight: '1.3',
        },
      },
      isSelected
        ? pro
          ? tr('Clic para ver todos los objetivos', 'Click to show all goals')
          : tr('Clic para ver todas las misiones', 'Click to show all missions')
        : pro
          ? tr('Clic para filtrar por área', 'Click to filter by area')
          : tr('Clic para filtrar por rama', 'Click to filter by branch')
    )
  );
}

function buildLabelTextElement(key, idx, selectedAttribute, pro) {
  const [lx, ly] = polarPoint(idx, 1.0, LABEL_RADIUS);
  let anchor = 'middle';
  let dyOffset = 0;

  if (idx === 0) {
    anchor = 'middle';
    dyOffset = -5;
  } else if (idx === 3) {
    anchor = 'middle';
    dyOffset = 6;
  } else if (idx === 1 || idx === 2) {
    anchor = 'start';
  } else {
    anchor = 'end';
  }

  const labelText = getAttrLabel(key, pro);
  const isSelected = selectedAttribute === key;
  const color = getAttrColor(key, pro);
  const palette = getActiveRadarPalette(pro);
  const baseY = Number((ly + dyOffset).toFixed(2));

  const attrs = {
    x: lx,
    y: baseY,
    'text-anchor': anchor,
    'dominant-baseline': 'middle',
    class: `hex-radar-label hex-axis-label${isSelected ? ' active' : ''}`,
    'data-attr': key,
    role: 'button',
    tabindex: '0',
    'aria-pressed': isSelected ? 'true' : 'false',
    fill: isSelected ? color : palette.labelFill,
    'font-size': '11.5',
    'font-family': 'var(--font-ui)',
    'font-weight': isSelected ? '700' : '600',
  };

  const textEl = svg('text', attrs, labelText);
  textEl.style.cursor = 'pointer';
  return textEl;
}

function applyPaletteToSvg(rootSvg, stateRef, pro = currentProFlag()) {
  const palette = getActiveRadarPalette(pro);
  const gradStops = rootSvg.querySelectorAll('.radar-grad-stop');
  palette.stops.forEach((st, idx) => {
    const el = gradStops[idx];
    if (el) {
      el.setAttribute('stop-color', st.color);
      el.setAttribute('stop-opacity', st.opacity);
    }
  });

  const dataPoly = rootSvg.querySelector('.radar-data-poly');
  if (dataPoly) {
    dataPoly.setAttribute('stroke', palette.stroke);
  }

  const outerRing = rootSvg.querySelector('.radar-outer-ring');
  if (outerRing) {
    outerRing.setAttribute('fill', palette.outerFill);
    outerRing.setAttribute('stroke', palette.outerStroke);
  }

  const axisTips = rootSvg.querySelectorAll('.hex-axis-tip');
  const labels = rootSvg.querySelectorAll('.hex-axis-label');
  const axisHits = rootSvg.querySelectorAll('.hex-axis-hit');
  const hits = rootSvg.querySelectorAll('.hex-vertex-hit');

  HEX_ATTR_KEYS.forEach((key, idx) => {
    const color = getAttrColor(key, pro);
    const labelText = getAttrLabel(key, pro);
    const isSelected = stateRef.selectedAttribute === key;
    if (axisTips[idx]) {
      axisTips[idx].setAttribute('fill', color);
    }
    if (labels[idx]) {
      labels[idx].textContent = labelText;
      labels[idx].setAttribute('fill', isSelected ? color : palette.labelFill);
    }
    if (axisHits[idx]) {
      axisHits[idx].setAttribute('aria-label', tr(`Filtrar por ${labelText}`, `Filter by ${labelText}`));
    }
    if (hits[idx]) {
      hits[idx].setAttribute('aria-label', tr(`Filtrar por ${labelText}`, `Filter by ${labelText}`));
    }
  });
}

function applyCoordsToSvg(rootSvg, coords, stateRef) {
  const pro = currentProFlag();
  const palette = getActiveRadarPalette(pro);
  const poly = rootSvg.querySelector('.radar-data-poly');
  if (poly) {
    poly.setAttribute('points', coords.map((p) => `${p[0]},${p[1]}`).join(' '));
  }

  const halos = rootSvg.querySelectorAll('.hex-vertex-halo');
  const dots = rootSvg.querySelectorAll('.hex-vertex-dot');
  const hits = rootSvg.querySelectorAll('.hex-vertex-hit');
  const axisLines = rootSvg.querySelectorAll('.hex-axis-line');
  const axisHits = rootSvg.querySelectorAll('.hex-axis-hit');
  const labels = rootSvg.querySelectorAll('.hex-axis-label');

  HEX_ATTR_KEYS.forEach((key, idx) => {
    const [x, y] = coords[idx];
    const color = getAttrColor(key, pro);
    const isSelected = stateRef.selectedAttribute === key;

    if (halos[idx]) {
      halos[idx].setAttribute('cx', String(x));
      halos[idx].setAttribute('cy', String(y));
      halos[idx].setAttribute('fill', color);
      halos[idx].setAttribute('fill-opacity', isSelected ? '0.24' : '0');
    }
    if (dots[idx]) {
      dots[idx].setAttribute('cx', String(x));
      dots[idx].setAttribute('cy', String(y));
      dots[idx].setAttribute('r', isSelected ? '5.8' : '4.2');
      dots[idx].setAttribute('fill', isSelected ? color : 'var(--bg-elevated)');
      dots[idx].setAttribute('stroke', color);
    }
    if (hits[idx]) {
      hits[idx].setAttribute('cx', String(x));
      hits[idx].setAttribute('cy', String(y));
      hits[idx].setAttribute('aria-pressed', isSelected ? 'true' : 'false');
    }
    if (axisLines[idx]) {
      axisLines[idx].setAttribute('stroke', isSelected ? color : 'var(--border-subtle)');
      axisLines[idx].setAttribute('stroke-width', isSelected ? '1.8' : '1');
      axisLines[idx].setAttribute('stroke-opacity', isSelected ? '0.9' : '0.82');
    }
    if (axisHits[idx]) {
      axisHits[idx].setAttribute('aria-pressed', isSelected ? 'true' : 'false');
    }
    if (labels[idx]) {
      labels[idx].classList.toggle('active', isSelected);
      labels[idx].setAttribute('fill', isSelected ? color : palette.labelFill);
      labels[idx].setAttribute('font-weight', isSelected ? '700' : '600');
      labels[idx].setAttribute('aria-pressed', isSelected ? 'true' : 'false');
    }
  });
}

export function createRadarChart(attributesObj = {}, options = {}) {
  const gradId = `hex-radar-grad-${++_gradSeq}`;
  const pro = currentProFlag();
  const palette = getActiveRadarPalette(pro);
  const initialCoords = HEX_ATTR_KEYS.map((_, i) => polarPoint(i, 0));
  const stateRef = {
    attributesObj: attributesObj || {},
    selectedAttribute: options.selectedAttribute || null,
    onSelectAttribute: typeof options.onSelectAttribute === 'function' ? options.onSelectAttribute : null,
    attributeLevels: options.attributeLevels || null,
    currentCoords: initialCoords,
    animFrame: null,
  };

  const defs = svg(
    'defs',
    null,
    svg(
      'linearGradient',
      { id: gradId, x1: '0%', y1: '0%', x2: '100%', y2: '100%' },
      ...palette.stops.map((st) =>
        svg('stop', {
          class: 'radar-grad-stop',
          offset: st.offset,
          'stop-color': st.color,
          'stop-opacity': st.opacity,
        })
      )
    )
  );

  const gridGroup = svg('g', { class: 'radar-grid' });
  RING_STEPS.forEach((step, ringIdx) => {
    const pts = HEX_ATTR_KEYS.map((_, i) => polarPoint(i, step).join(',')).join(' ');
    const isOuter = step === 1.0;
    gridGroup.appendChild(
      svg('polygon', {
        class: isOuter ? 'radar-outer-ring' : 'radar-inner-ring',
        points: pts,
        fill: isOuter ? palette.outerFill : 'none',
        stroke: isOuter ? palette.outerStroke : 'var(--border-subtle)',
        'stroke-width': isOuter ? '1.3' : '1',
        'stroke-opacity': isOuter ? '0.92' : String((0.4 + ringIdx * 0.12).toFixed(2)),
      })
    );
    const [tx, ty] = polarPoint(0, step);
    gridGroup.appendChild(
      svg(
        'text',
        {
          x: String(tx + 4),
          y: String(ty + 9),
          fill: 'var(--text-muted)',
          'font-size': '8.5',
          'font-weight': '600',
          'opacity': '0.68',
          'pointer-events': 'none',
        },
        `${Math.round(step * 100)}%`
      )
    );
  });

  const axesGroup = svg('g', { class: 'radar-axes' });
  const labelsGroup = svg('g', { class: 'radar-labels' });
  const dotsGroup = svg('g', { class: 'radar-dots' });

  const dataPoly = svg('polygon', {
    class: 'radar-data-poly',
    points: initialCoords.map((p) => p.join(',')).join(' '),
    fill: `url(#${gradId})`,
    stroke: palette.stroke,
    'stroke-width': '2',
    'stroke-linejoin': 'round',
  });

  const handleToggle = (key) => {
    hideTooltip();
    if (stateRef.onSelectAttribute) {
      stateRef.onSelectAttribute(key);
    }
  };

  const attachInteractiveHandlers = (el, key, onHoverChange = null) => {
    el.addEventListener('mouseenter', (e) => {
      const stats = getAttrStats(key, stateRef.attributesObj, stateRef.attributeLevels);
      const isSelected = stateRef.selectedAttribute === key;
      if (onHoverChange) onHoverChange(true);
      showTooltip(e.clientX, e.clientY, buildAxisTooltipNode(key, stats, isSelected));
    });
    el.addEventListener('mousemove', (e) => {
      moveTooltip(e.clientX, e.clientY);
    });
    el.addEventListener('mouseleave', () => {
      if (onHoverChange) onHoverChange(false);
      hideTooltip();
    });
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      handleToggle(key);
    });
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        handleToggle(key);
      }
    });
  };

  HEX_ATTR_KEYS.forEach((key, idx) => {
    const [ox, oy] = polarPoint(idx, 1.0);
    const color = getAttrColor(key, pro);
    const labelText = getAttrLabel(key, pro);

    const axisLine = svg('line', {
      x1: CX,
      y1: CY,
      x2: ox,
      y2: oy,
      class: 'hex-axis-line',
      'data-attr': key,
      stroke: 'var(--border-subtle)',
      'stroke-width': '1',
    });
    axesGroup.appendChild(axisLine);

    const axisHit = svg('line', {
      x1: CX,
      y1: CY,
      x2: ox,
      y2: oy,
      class: 'hex-axis-hit',
      'data-attr': key,
      stroke: 'transparent',
      'stroke-width': '12',
      role: 'button',
      tabindex: '-1',
      'aria-label': tr(`Filtrar por ${labelText}`, `Filter by ${labelText}`),
    });
    axisHit.style.cursor = 'pointer';
    axesGroup.appendChild(axisHit);

    axesGroup.appendChild(
      svg('circle', {
        class: 'hex-axis-tip',
        cx: ox,
        cy: oy,
        r: '2',
        fill: color,
        'fill-opacity': '0.58',
      })
    );

    const halo = svg('circle', {
      class: 'hex-vertex-halo',
      'data-attr': key,
      r: '9',
      fill: color,
      'fill-opacity': '0',
    });
    const dot = svg('circle', {
      class: 'hex-radar-vertex hex-vertex-dot',
      'data-attr': key,
      r: '4.2',
      fill: 'var(--bg-elevated)',
      stroke: color,
      'stroke-width': '2',
    });
    const hit = svg('circle', {
      class: 'hex-radar-vertex hex-vertex-hit',
      'data-attr': key,
      r: '14',
      fill: 'transparent',
      role: 'button',
      tabindex: '0',
      'aria-label': tr(`Filtrar por ${labelText}`, `Filter by ${labelText}`),
      'aria-pressed': 'false',
    });
    hit.style.cursor = 'pointer';

    const setHoverVisual = (hovered) => {
      const isSelected = stateRef.selectedAttribute === key;
      dot.setAttribute('r', hovered || isSelected ? '5.8' : '4.2');
      halo.setAttribute('fill-opacity', hovered ? '0.3' : isSelected ? '0.24' : '0');
    };

    attachInteractiveHandlers(axisHit, key, setHoverVisual);
    attachInteractiveHandlers(hit, key, setHoverVisual);
    dotsGroup.appendChild(halo);
    dotsGroup.appendChild(dot);
    dotsGroup.appendChild(hit);

    const labelEl = buildLabelTextElement(key, idx, stateRef.selectedAttribute, pro);
    attachInteractiveHandlers(labelEl, key, setHoverVisual);
    labelsGroup.appendChild(labelEl);
  });

  const rootSvg = svg(
    'svg',
    {
      viewBox: '-28 -14 416 336',
      width: '100%',
      class: 'hex-radar-svg',
      role: 'img',
      'aria-label': tr('Gráfico hexagonal de 6 áreas', '6-area hexagon chart'),
    },
    defs,
    gridGroup,
    axesGroup,
    dataPoly,
    dotsGroup,
    labelsGroup
  );

  rootSvg.style.width = '100%';
  rootSvg.style.minWidth = '280px';
  rootSvg.style.minHeight = '264px';
  rootSvg.style.maxWidth = '352px';
  rootSvg.style.height = 'auto';
  rootSvg.style.display = 'block';
  rootSvg.style.margin = '0 auto';
  rootSvg.style.overflow = 'visible';

  rootSvg._hexState = stateRef;

  const unsubMode = bus.on('app_mode.changed', ({ isPro }) => {
    if (!rootSvg.isConnected) {
      unsubMode();
      return;
    }
    applyPaletteToSvg(rootSvg, stateRef, Boolean(isPro));
    // Pulso suave de transición al alternar Pro <-> Estrategia
    stateRef.currentCoords = HEX_ATTR_KEYS.map((_, i) => {
      const ratios = computeRatios(stateRef.attributesObj);
      return polarPoint(i, Math.max(0.14, ratios[i] * 0.92));
    });
    updateRadarChart(rootSvg, stateRef.attributesObj, { animate: true });
  });

  const unsubTheme = bus.on('theme.changed', () => {
    if (!rootSvg.isConnected) {
      unsubTheme();
      return;
    }
    applyPaletteToSvg(rootSvg, stateRef, currentProFlag());
  });

  const unsubPrefs = bus.on('ui_prefs.changed', () => {
    if (!rootSvg.isConnected) {
      unsubPrefs();
      return;
    }
    rootSvg.setAttribute('aria-label', tr('Gráfico hexagonal de 6 áreas', '6-area hexagon chart'));
    applyPaletteToSvg(rootSvg, stateRef, currentProFlag());
  });

  updateRadarChart(rootSvg, attributesObj, { ...options, animate: true });
  return rootSvg;
}

export function updateRadarChart(rootSvg, attributesObj = {}, options = {}) {
  if (!rootSvg) return;
  const stateRef = rootSvg._hexState || {};
  stateRef.attributesObj = attributesObj || {};
  if ('selectedAttribute' in options) {
    stateRef.selectedAttribute = options.selectedAttribute || null;
  }
  if ('attributeLevels' in options) {
    stateRef.attributeLevels = options.attributeLevels || null;
  }
  if (typeof options.onSelectAttribute === 'function') {
    stateRef.onSelectAttribute = options.onSelectAttribute;
  }

  applyPaletteToSvg(rootSvg, stateRef, currentProFlag());

  const ratios = computeRatios(stateRef.attributesObj);
  const targetCoords = ratios.map((r, i) => polarPoint(i, r));

  if (stateRef.animFrame) {
    window.cancelAnimationFrame(stateRef.animFrame);
    stateRef.animFrame = null;
  }

  const shouldAnimate = options.animate !== false && typeof window.requestAnimationFrame === 'function';
  const startCoords = Array.isArray(stateRef.currentCoords)
    ? stateRef.currentCoords.map((p) => [p[0], p[1]])
    : targetCoords;

  if (!shouldAnimate) {
    stateRef.currentCoords = targetCoords;
    applyCoordsToSvg(rootSvg, targetCoords, stateRef);
    return;
  }

  const duration = 300;
  const startTs = performance.now();

  const step = (now) => {
    const t = Math.min(1, Math.max(0, (now - startTs) / duration));
    const eased = 1 - Math.pow(1 - t, 3);
    const frameCoords = targetCoords.map((tgt, idx) => {
      const src = startCoords[idx] || tgt;
      const x = Number((src[0] + (tgt[0] - src[0]) * eased).toFixed(2));
      const y = Number((src[1] + (tgt[1] - src[1]) * eased).toFixed(2));
      return [x, y];
    });
    stateRef.currentCoords = frameCoords;
    applyCoordsToSvg(rootSvg, frameCoords, stateRef);
    if (t < 1) {
      stateRef.animFrame = window.requestAnimationFrame(step);
    } else {
      stateRef.animFrame = null;
    }
  };

  stateRef.animFrame = window.requestAnimationFrame(step);
}
