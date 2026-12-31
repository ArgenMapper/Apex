/**
 * AEGIS // TERMINAL — Mapa de Relaciones Interactivo en SVG Animado con Tooltips.
 * Layout determinista síncrono + arrastre manual persistente + retratos circulares locales.
 */

import { clear, h, svg } from '../dom.js';
import { resolveMediaSrc } from '../bridge-client.js';
import { bus, isProMode, store } from '../state.js';
import { hideTooltip, moveTooltip, showTooltip } from './tooltip.js';

const TYPE_COLORS_VAR = {
  character: '--accent-cyan',
  faction: '--accent-amber',
  location: '--accent-emerald',
  lore: '--accent-indigo',
  event: '--accent-danger',
};

const TYPE_HUMAN_LABELS_RPG = {
  character: 'Personaje',
  faction: 'Club / Organización',
  location: 'Lugar',
  lore: 'Concepto',
  event: 'Proyecto / Hito',
};

const TYPE_HUMAN_LABELS_PRO = {
  character: 'Persona',
  faction: 'Organización',
  location: 'Lugar',
  lore: 'Concepto',
  event: 'Proyecto / Hito',
};

function getTypeLabel(type) {
  const map = typeof isProMode === 'function' && isProMode() ? TYPE_HUMAN_LABELS_PRO : TYPE_HUMAN_LABELS_RPG;
  return map[type] || type || 'Ficha';
}

let _graphSeq = 0;

function safeNum(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function resolveThemeVar(varName, fallback) {
  try {
    const val = getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
    return val || fallback;
  } catch (_e) {
    return fallback;
  }
}

function buildNodeGlyph(type, strokeColor) {
  const g = svg('g', {
    stroke: strokeColor,
    'stroke-width': '1.5',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    fill: 'none',
  });

  if (type === 'character') {
    g.append(
      svg('circle', { cx: '0', cy: '-4', r: '4' }),
      svg('path', { d: 'M -7 7 C -5.5 2.5 5.5 2.5 7 7' })
    );
  } else if (type === 'faction') {
    g.append(
      svg('path', { d: 'M 0 -8 L 7 -5 V 1 C 7 5 3.8 8 0 9 C -3.8 8 -7 5 -7 1 V -5 Z' })
    );
  } else if (type === 'location') {
    g.append(
      svg('circle', { cx: '0', cy: '0', r: '7.5' }),
      svg('path', { d: 'M -7.5 0 H 7.5 M 0 -7.5 C 2.5 -4 2.5 4 0 7.5 C -2.5 4 -2.5 -4 0 -7.5' })
    );
  } else if (type === 'event') {
    g.append(
      svg('polygon', { points: '0,-8 2.4,-2.4 8,-1.5 3.8,2.4 4.8,8 0,5.2 -4.8,8 -3.8,2.4 -8,-1.5 -2.4,-2.4' })
    );
  } else {
    g.append(
      svg('path', { d: 'M -6 -6 H -1 A 2 2 0 0 1 0 -4.5 V 6.5 A 2 2 0 0 0 -1 5 H -6 Z' }),
      svg('path', { d: 'M 6 -6 H 1 A 2 2 0 0 0 0 -4.5 V 6.5 A 2 2 0 0 1 1 5 H 6 Z' })
    );
  }
  return g;
}

export function mountCodexGraph(
  hostEl,
  { entities = [], savedPositions = null, relationsFilterFactionId = '', onOpenEntity, onSelectEntity, onPositionCommit }
) {
  const graphId = ++_graphSeq;
  let destroyed = false;
  let factionFilter = relationsFilterFactionId || '';

  let width = 820;
  let height = 560;
  let panX = 0;
  let panY = 0;
  let zoom = 1.0;

  let nodes = [];
  let edges = [];
  let draggedNode = null;
  let didDragMove = false;
  let dragOffsetX = 0;
  let dragOffsetY = 0;
  let hoveredNodeId = null;
  let hoveredEdgeIdx = -1;
  let isPanning = false;
  let panStartX = 0;
  let panStartY = 0;

  clear(hostEl);

  const svgRoot = svg('svg', {
    class: 'codex-graph-svg',
    width: '100%',
    height: '100%',
    role: 'img',
    'aria-label': 'Mapa interactivo de relaciones entre fichas Wiki',
  });

  const defs = svg(
    'defs',
    null,
    svg(
      'marker',
      {
        id: `cg-arrow-default-${graphId}`,
        viewBox: '0 0 10 10',
        refX: '9',
        refY: '5',
        markerWidth: '6',
        markerHeight: '6',
        orient: 'auto-start-reverse',
      },
      svg('path', { d: 'M 0 1.5 L 9 5 L 0 8.5 z', fill: 'var(--border-strong, #64748B)' })
    ),
    svg(
      'marker',
      {
        id: `cg-arrow-cyan-${graphId}`,
        viewBox: '0 0 10 10',
        refX: '9',
        refY: '5',
        markerWidth: '6',
        markerHeight: '6',
        orient: 'auto-start-reverse',
      },
      svg('path', { d: 'M 0 1.5 L 9 5 L 0 8.5 z', fill: 'var(--accent-cyan, #38BDF8)' })
    ),
    svg(
      'marker',
      {
        id: `cg-arrow-danger-${graphId}`,
        viewBox: '0 0 10 10',
        refX: '9',
        refY: '5',
        markerWidth: '6',
        markerHeight: '6',
        orient: 'auto-start-reverse',
      },
      svg('path', { d: 'M 0 1.5 L 9 5 L 0 8.5 z', fill: 'var(--accent-danger, #F87171)' })
    )
  );

  const clipDefs = svg('defs');
  const viewportGroup = svg('g', { class: 'codex-graph-viewport' });
  const edgesLayer = svg('g', { class: 'codex-graph-edges' });
  const nodesLayer = svg('g', { class: 'codex-graph-nodes' });
  viewportGroup.append(edgesLayer, nodesLayer);
  svgRoot.append(defs, clipDefs, viewportGroup);
  hostEl.appendChild(svgRoot);

  function runStaticLayout(targetNodes, targetEdges) {
    const nCount = targetNodes.length;
    if (nCount === 0) return;
    if (nCount === 1) {
      targetNodes[0].x = 0;
      targetNodes[0].y = 0;
      return;
    }

    const vx = new Float64Array(nCount);
    const vy = new Float64Array(nCount);
    const idxById = new Map(targetNodes.map((n, idx) => [n.id, idx]));

    for (let iter = 0; iter < 110; iter += 1) {
      const alpha = Math.max(0.08, 1 - iter / 110);
      const repulse = 4200 * alpha;

      for (let i = 0; i < nCount; i += 1) {
        for (let j = i + 1; j < nCount; j += 1) {
          let dx = targetNodes[i].x - targetNodes[j].x;
          let dy = targetNodes[i].y - targetNodes[j].y;
          let distSq = dx * dx + dy * dy;
          if (distSq < 16) {
            dx = (i % 2 === 0 ? 1 : -1) * 4;
            dy = (j % 2 === 0 ? -1 : 1) * 4;
            distSq = 32;
          }
          if (distSq > 110000) continue;
          const f = repulse / distSq;
          vx[i] += dx * f;
          vy[i] += dy * f;
          vx[j] -= dx * f;
          vy[j] -= dy * f;
        }
      }

      const desiredLen = 175;
      const springK = 0.06 * alpha;
      for (const e of targetEdges) {
        const si = idxById.get(e.source.id);
        const ti = idxById.get(e.target.id);
        if (si === undefined || ti === undefined) continue;
        const dx = targetNodes[ti].x - targetNodes[si].x;
        const dy = targetNodes[ti].y - targetNodes[si].y;
        const dist = Math.hypot(dx, dy) || 1;
        const diff = (dist - desiredLen) * springK;
        const fx = (dx / dist) * diff;
        const fy = (dy / dist) * diff;
        vx[si] += fx;
        vy[si] += fy;
        vx[ti] -= fx;
        vy[ti] -= fy;
      }

      for (let i = 0; i < nCount; i += 1) {
        vx[i] = (vx[i] - targetNodes[i].x * 0.015 * alpha) * 0.72;
        vy[i] = (vy[i] - targetNodes[i].y * 0.015 * alpha) * 0.72;
        targetNodes[i].x = Math.round((targetNodes[i].x + Math.max(-24, Math.min(24, vx[i]))) * 10) / 10;
        targetNodes[i].y = Math.round((targetNodes[i].y + Math.max(-24, Math.min(24, vy[i]))) * 10) / 10;
      }
    }
  }

  function updateTransform() {
    viewportGroup.setAttribute(
      'transform',
      `translate(${safeNum(panX).toFixed(2)}, ${safeNum(panY).toFixed(2)}) scale(${safeNum(zoom, 1).toFixed(3)})`
    );
  }

  function buildNodeTooltip(n) {
    const relCount = edges.filter((e) => e.source.id === n.id || e.target.id === n.id).length;
    const typeLabel = n.category || getTypeLabel(n.type);
    const excerpt = String(n.summary || '').replace(/\[\[|\]\]|\*\*/g, '').trim().slice(0, 140);
    return h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '5px', maxWidth: '250px' } },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' } },
        h('span', { class: 'tag tag-cyan' }, typeLabel),
        h(
          'span',
          { class: 'mono', style: { fontSize: '10.5px', color: 'var(--text-muted)', whiteSpace: 'nowrap', flexShrink: '0' } },
          `${relCount} vínculo${relCount === 1 ? '' : 's'}`
        )
      ),
      h('strong', { style: { fontSize: '13px', color: 'var(--text-primary)', lineHeight: '1.25' } }, n.name),
      n.subtitle ? h('span', { style: { fontSize: '11.5px', color: 'var(--text-secondary)', lineHeight: '1.3' } }, n.subtitle) : null,
      excerpt ? h('span', { style: { fontSize: '11px', color: 'var(--text-muted)', lineHeight: '1.35' } }, `${excerpt}…`) : null,
      h('span', { style: { fontSize: '10.5px', color: 'var(--accent-cyan)', marginTop: '2px' } }, 'Arrastra para mover · Doble clic para abrir')
    );
  }

  function buildEdgeTooltip(e) {
    return h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '4px', maxWidth: '230px' } },
      h('span', { class: 'tag tag-amber' }, e.type || 'Vínculo'),
      h('div', { style: { fontSize: '12px', color: 'var(--text-primary)', fontWeight: '600', lineHeight: '1.3' } }, `${e.source.name} → ${e.target.name}`),
      e.note ? h('span', { style: { fontSize: '11px', color: 'var(--text-secondary)', lineHeight: '1.3' } }, e.note) : null
    );
  }

  function renderSvgContent() {
    if (destroyed) return;
    clear(clipDefs);
    clear(edgesLayer);
    clear(nodesLayer);

    const accentPrimary = resolveThemeVar('--accent-primary', '#E5E7EB');
    const accentCyan = resolveThemeVar('--accent-cyan', '#38BDF8');
    const accentDanger = resolveThemeVar('--accent-danger', '#F87171');
    const borderStrong = resolveThemeVar('--border-strong', 'rgba(255,255,255,0.22)');

    // 1. Aristas curvas suaves con flecha dirigida y tooltip
    edges.forEach((e, idx) => {
      const dx = e.target.x - e.source.x;
      const dy = e.target.y - e.source.y;
      const dist = Math.hypot(dx, dy) || 1;
      const ux = dx / dist;
      const uy = dy / dist;

      const startR = 23;
      const endR = 27;
      const x1 = e.source.x + ux * startR;
      const y1 = e.source.y + uy * startR;
      const x2 = e.target.x - ux * endR;
      const y2 = e.target.y - uy * endR;

      // Curvatura sutil perpendicular para evitar solapamientos
      const curveOffset = Math.min(26, dist * 0.1);
      const cx = (x1 + x2) * 0.5 - uy * curveOffset;
      const cy = (y1 + y2) * 0.5 + ux * curveOffset;

      const tLower = String(e.type || '').toLowerCase();
      let stroke = borderStrong;
      let markerId = `cg-arrow-default-${graphId}`;
      if (tLower.includes('conflicto') || tLower.includes('rival')) {
        stroke = accentDanger;
        markerId = `cg-arrow-danger-${graphId}`;
      } else if (tLower.includes('aliado') || tLower.includes('origen') || tLower.includes('miembro')) {
        stroke = accentCyan;
        markerId = `cg-arrow-cyan-${graphId}`;
      }

      const isConnectedToActive =
        hoveredNodeId === e.source.id ||
        hoveredNodeId === e.target.id ||
        store.selectedCodexEntityId === e.source.id ||
        store.selectedCodexEntityId === e.target.id ||
        hoveredEdgeIdx === idx;

      const dAttr = `M ${safeNum(x1).toFixed(1)} ${safeNum(y1).toFixed(1)} Q ${safeNum(cx).toFixed(1)} ${safeNum(cy).toFixed(1)} ${safeNum(x2).toFixed(1)} ${safeNum(y2).toFixed(1)}`;

      const edgeGroup = svg('g', {
        class: `codex-graph-edge${isConnectedToActive ? ' is-highlighted' : ''}`,
      });

      const edgePath = svg('path', {
        d: dAttr,
        class: 'aegis-live-flow-line',
        fill: 'none',
        stroke,
        'stroke-width': isConnectedToActive ? '2.4' : '1.6',
        'stroke-opacity': isConnectedToActive ? '0.95' : '0.62',
        'marker-end': `url(#${markerId})`,
      });

      const edgeHit = svg('path', {
        d: dAttr,
        fill: 'none',
        stroke: 'transparent',
        'stroke-width': '14',
      });
      edgeHit.style.cursor = 'pointer';

      edgeHit.addEventListener('mouseenter', (ev) => {
        hoveredEdgeIdx = idx;
        edgePath.setAttribute('stroke-width', '2.6');
        edgePath.setAttribute('stroke-opacity', '1');
        showTooltip(ev.clientX, ev.clientY, buildEdgeTooltip(e));
      });
      edgeHit.addEventListener('mousemove', (ev) => moveTooltip(ev.clientX, ev.clientY));
      edgeHit.addEventListener('mouseleave', () => {
        hoveredEdgeIdx = -1;
        hideTooltip();
        renderSvgContent();
      });

      edgeGroup.append(edgePath, edgeHit);

      if (zoom >= 0.65 && edges.length <= 150) {
        const lx = 0.25 * x1 + 0.5 * cx + 0.25 * x2;
        const ly = 0.25 * y1 + 0.5 * cy + 0.25 * y2;
        const labelStr = e.type.length > 18 ? `${e.type.slice(0, 16)}…` : e.type;
        const lbl = svg(
          'text',
          {
            x: safeNum(lx).toFixed(1),
            y: safeNum(ly - 5).toFixed(1),
            'text-anchor': 'middle',
            class: 'codex-graph-edge-label',
            fill: 'var(--text-secondary)',
            'font-size': '10',
            'paint-order': 'stroke',
            stroke: 'var(--bg-canvas, #0C0C0E)',
            'stroke-width': '3.5',
            'stroke-linejoin': 'round',
          },
          labelStr
        );
        edgeGroup.appendChild(lbl);
      }

      edgesLayer.appendChild(edgeGroup);
    });

    // 2. Nodos circulares limpios (imagen o icono vectorial — cero cuadrados gigantes con 2 letras)
    for (const n of nodes) {
      const colorVar = TYPE_COLORS_VAR[n.type] || '--accent-primary';
      const strokeColor = resolveThemeVar(colorVar, accentPrimary);
      const isHovered = hoveredNodeId === n.id;
      const isSelected = store.selectedCodexEntityId === n.id;
      const r = isHovered ? 23 : 21;

      const nodeGroup = svg('g', {
        class: `codex-graph-node${isSelected ? ' is-selected' : ''}${isHovered ? ' is-hovered' : ''}`,
        transform: `translate(${safeNum(n.x).toFixed(1)}, ${safeNum(n.y).toFixed(1)})`,
        'data-entity-id': n.id,
      });
      nodeGroup.style.cursor = 'pointer';

      if (isSelected || isHovered) {
        nodeGroup.appendChild(
          svg('circle', {
            cx: '0',
            cy: '0',
            r: String(r + 6),
            fill: strokeColor,
            'fill-opacity': isSelected ? '0.16' : '0.12',
          })
        );
      }

      nodeGroup.appendChild(
        svg('circle', {
          cx: '0',
          cy: '0',
          r: String(r),
          class: 'codex-graph-node-circle',
          fill: 'var(--bg-elevated, #18181C)',
          stroke: strokeColor,
          'stroke-width': isSelected || isHovered ? '2.5' : '1.8',
        })
      );

      const portraitSrc = n.portrait ? resolveMediaSrc(n.portrait) : '';
      if (portraitSrc) {
        const clipId = `cg-clip-${graphId}-${n.id.replace(/[^a-zA-Z0-9_-]/g, '')}`;
        clipDefs.appendChild(
          svg('clipPath', { id: clipId }, svg('circle', { cx: '0', cy: '0', r: String(r - 2) }))
        );
        const imgEl = svg('image', {
          x: String(-(r - 2)),
          y: String(-(r - 2)),
          width: String((r - 2) * 2),
          height: String((r - 2) * 2),
          preserveAspectRatio: 'xMidYMid slice',
          'clip-path': `url(#${clipId})`,
        });
        imgEl.setAttribute('href', portraitSrc);
        nodeGroup.appendChild(imgEl);
      } else {
        nodeGroup.appendChild(buildNodeGlyph(n.type, strokeColor));
      }

      const displayName = String(n.name || '').length > 22 ? `${String(n.name).slice(0, 20)}…` : String(n.name || '');
      nodeGroup.appendChild(
        svg(
          'text',
          {
            x: '0',
            y: String(r + 16),
            'text-anchor': 'middle',
            class: 'codex-graph-node-label',
            fill: 'var(--text-primary)',
            'font-size': '11.5',
            'font-weight': isSelected ? '700' : '500',
            'paint-order': 'stroke',
            stroke: 'var(--bg-canvas, #0C0C0E)',
            'stroke-width': '3.5',
            'stroke-linejoin': 'round',
          },
          displayName
        )
      );

      nodeGroup.addEventListener('mousedown', (ev) => {
        if (ev.button !== 0) return;
        ev.stopPropagation();
        hideTooltip();
        const pt = screenToWorld(ev.clientX, ev.clientY);
        draggedNode = n;
        didDragMove = false;
        dragOffsetX = n.x - pt.x;
        dragOffsetY = n.y - pt.y;
        if (typeof onSelectEntity === 'function') {
          onSelectEntity(n.id);
        }
        renderSvgContent();
      });

      nodeGroup.addEventListener('dblclick', (ev) => {
        ev.stopPropagation();
        hideTooltip();
        if (typeof onOpenEntity === 'function') {
          onOpenEntity(n.id);
        }
      });

      nodeGroup.addEventListener('mouseenter', (ev) => {
        if (draggedNode) return;
        hoveredNodeId = n.id;
        showTooltip(ev.clientX, ev.clientY, buildNodeTooltip(n));
        renderSvgContent();
      });

      nodeGroup.addEventListener('mousemove', (ev) => {
        if (!draggedNode) moveTooltip(ev.clientX, ev.clientY);
      });

      nodeGroup.addEventListener('mouseleave', () => {
        if (hoveredNodeId === n.id) {
          hoveredNodeId = null;
          hideTooltip();
          renderSvgContent();
        }
      });

      nodesLayer.appendChild(nodeGroup);
    }

    updateTransform();
  }

  function rebuildGraphData(forceRelayout = false) {
    const filtered = (entities || []).filter((e) => {
      if (e.deleted_at) return false;
      if (factionFilter && e.faction_id !== factionFilter && e.id !== factionFilter) {
        return false;
      }
      return true;
    });

    const prevPos = forceRelayout ? new Map() : new Map(nodes.map((n) => [n.id, { x: n.x, y: n.y }]));
    const persisted = forceRelayout ? {} : savedPositions || store.activeCodex?.node_positions || {};
    const count = filtered.length || 1;
    const ringR = Math.min(240, Math.max(110, count * 24));
    let needsLayout = forceRelayout;

    nodes = filtered.map((ent, idx) => {
      const prev = prevPos.get(ent.id);
      const saved = persisted && persisted[ent.id];
      const angle = (idx / count) * Math.PI * 2;
      let initX = Math.cos(angle) * ringR;
      let initY = Math.sin(angle) * ringR;
      if (prev) {
        initX = prev.x;
        initY = prev.y;
      } else if (saved && typeof saved.x === 'number' && typeof saved.y === 'number') {
        initX = saved.x;
        initY = saved.y;
      } else {
        needsLayout = true;
      }
      return {
        id: ent.id,
        code: ent.code,
        name: ent.name,
        subtitle: ent.subtitle || '',
        summary: ent.tabs?.summary || '',
        portrait: ent.portrait || '',
        category: ent.category || '',
        type: ent.type,
        faction_id: ent.faction_id,
        x: initX,
        y: initY,
      };
    });

    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    const seenPairs = new Set();
    edges = [];

    for (const ent of filtered) {
      const src = nodeMap.get(ent.id);
      if (!src) continue;
      for (const rel of ent.relations || []) {
        const dst = nodeMap.get(rel.target_id);
        if (!dst) continue;
        const pairKey = src.id < dst.id ? `${src.id}|${dst.id}|${rel.type}` : `${dst.id}|${src.id}|${rel.type}`;
        if (seenPairs.has(pairKey)) continue;
        seenPairs.add(pairKey);
        edges.push({
          source: src,
          target: dst,
          type: rel.type,
          note: rel.note || '',
        });
      }
    }

    if (needsLayout) {
      runStaticLayout(nodes, edges);
    }
    renderSvgContent();
  }

  function resizeSvg() {
    if (!hostEl) return;
    const rect = hostEl.getBoundingClientRect();
    width = Math.max(240, Math.floor(rect.width) || 820);
    height = Math.max(240, Math.floor(rect.height) || 560);
    svgRoot.setAttribute('viewBox', `0 0 ${width} ${height}`);
    if (panX === 0 && panY === 0) {
      panX = width / 2;
      panY = height / 2;
    }
    updateTransform();
  }

  function screenToWorld(clientX, clientY) {
    const rect = svgRoot.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    return {
      x: (sx - panX) / zoom,
      y: (sy - panY) / zoom,
      sx,
      sy,
    };
  }

  function collectPositionsMap() {
    const out = {};
    for (const n of nodes) {
      out[n.id] = { x: Math.round(n.x * 10) / 10, y: Math.round(n.y * 10) / 10 };
    }
    return out;
  }

  const onSvgMouseDown = (e) => {
    if (e.button !== 0) return;
    isPanning = true;
    panStartX = e.clientX - panX;
    panStartY = e.clientY - panY;
    svgRoot.style.cursor = 'grabbing';
  };

  const onMouseMove = (e) => {
    if (draggedNode) {
      const pt = screenToWorld(e.clientX, e.clientY);
      draggedNode.x = Math.round((pt.x + dragOffsetX) * 10) / 10;
      draggedNode.y = Math.round((pt.y + dragOffsetY) * 10) / 10;
      didDragMove = true;
      renderSvgContent();
      return;
    }
    if (isPanning) {
      panX = e.clientX - panStartX;
      panY = e.clientY - panStartY;
      updateTransform();
    }
  };

  const onMouseUp = () => {
    const moved = draggedNode && didDragMove;
    draggedNode = null;
    didDragMove = false;
    isPanning = false;
    svgRoot.style.cursor = 'grab';
    if (moved && typeof onPositionCommit === 'function') {
      onPositionCommit(collectPositionsMap());
    }
  };

  const onWheel = (e) => {
    e.preventDefault();
    const pt = screenToWorld(e.clientX, e.clientY);
    const factor = e.deltaY < 0 ? 1.1 : 0.9;
    const nextZoom = Math.max(0.35, Math.min(2.4, zoom * factor));
    panX = pt.sx - pt.x * nextZoom;
    panY = pt.sy - pt.y * nextZoom;
    zoom = nextZoom;
    renderSvgContent();
  };

  svgRoot.style.cursor = 'grab';
  const unsubTheme = bus.on('theme.changed', () => renderSvgContent());
  const unsubMode = bus.on('app_mode.changed', () => renderSvgContent());

  svgRoot.addEventListener('mousedown', onSvgMouseDown);
  window.addEventListener('mousemove', onMouseMove);
  window.addEventListener('mouseup', onMouseUp);
  svgRoot.addEventListener('wheel', onWheel, { passive: false });
  window.addEventListener('resize', resizeSvg);

  resizeSvg();
  rebuildGraphData(false);

  return {
    recenter() {
      panX = width / 2;
      panY = height / 2;
      zoom = 1.0;
      renderSvgContent();
    },
    reheat() {
      rebuildGraphData(true);
      if (typeof onPositionCommit === 'function') {
        onPositionCommit(collectPositionsMap());
      }
    },
    setFactionFilter(fid) {
      factionFilter = fid || '';
      rebuildGraphData(false);
    },
    destroy() {
      destroyed = true;
      hideTooltip();
      unsubTheme();
      unsubMode();
      svgRoot.removeEventListener('mousedown', onSvgMouseDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      svgRoot.removeEventListener('wheel', onWheel);
      window.removeEventListener('resize', resizeSvg);
    },
  };
}
