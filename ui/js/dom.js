/**
 * AEGIS // TERMINAL — Safe DOM & Inline SVG Builders + URL Sanitizer + ProGate.
 * Prohibido innerHTML / insertAdjacentHTML con datos de usuario.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';
const SAFE_DATA_IMAGE_RE = /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/;
const SAFE_REL_ASSET_RE = /^[a-zA-Z0-9_./-]+$/;
const SAFE_REL_MEDIA_RE = /^\.\.\/data\/media\/[a-zA-Z0-9_.%-]+$/;

let _featureFlags = Object.freeze({});

export function setFeatureFlagsSnapshot(flagsObj) {
  const copy = {};
  if (flagsObj && typeof flagsObj === 'object') {
    for (const [k, v] of Object.entries(flagsObj)) {
      copy[k] = v === true;
    }
  }
  _featureFlags = Object.freeze(copy);
}

export function isFeatureEnabled(featureName) {
  if (typeof featureName !== 'string') return false;
  return _featureFlags[featureName] === true;
}

/**
 * Componente funcional <ProGate>: si la feature está en False (v1.0),
 * devuelve null sin renderizar nodos, huecos, candados ni insignias.
 */
export function ProGate(featureName, factoryFn) {
  if (!isFeatureEnabled(featureName)) {
    return null;
  }
  return typeof factoryFn === 'function' ? factoryFn() : null;
}

class ProGateElement extends HTMLElement {
  connectedCallback() {
    const feat = this.getAttribute('feature') || '';
    if (!isFeatureEnabled(feat)) {
      this.remove();
    }
  }
}

if (typeof customElements !== 'undefined' && !customElements.get('pro-gate')) {
  customElements.define('pro-gate', ProGateElement);
}

export function sanitizeUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('data:text/') ||
    lower.startsWith('data:image/svg') ||
    lower.startsWith('http:') ||
    lower.startsWith('https:') ||
    lower.startsWith('ws:') ||
    lower.startsWith('wss:') ||
    lower.startsWith('ftp:')
  ) {
    return '';
  }
  if (SAFE_DATA_IMAGE_RE.test(trimmed)) {
    return trimmed;
  }
  if (lower.startsWith('file://')) {
    const norm = trimmed.replace(/\\/g, '/');
    if (
      !norm.includes('..') &&
      !norm.includes('<') &&
      !norm.includes('>') &&
      (
        /\/data\/media\/[^/?#]+$/i.test(norm) ||
        /\/media\/[a-zA-Z0-9_.-]+\.(png|jpe?g|webp|gif)$/i.test(norm) ||
        /\/posters\/[a-zA-Z0-9_.%-]+\.(png|jpe?g|webp|gif)$/i.test(norm)
      )
    ) {
      return trimmed;
    }
    return '';
  }
  if (SAFE_REL_MEDIA_RE.test(trimmed)) {
    return trimmed;
  }
  if (trimmed.startsWith('#') && !trimmed.includes('<') && !trimmed.includes('>')) {
    return trimmed;
  }
  if (!trimmed.includes(':') && !trimmed.includes('..') && SAFE_REL_ASSET_RE.test(trimmed)) {
    return trimmed;
  }
  return '';
}

export function text(value) {
  return document.createTextNode(value === null || value === undefined ? '' : String(value));
}

export function clear(node) {
  if (node) {
    node.replaceChildren();
  }
  return node;
}

/**
 * Preserva scrollTop/scrollLeft del contenedor y de contenedores scrolleables padre/internos
 * (#main-content, #viewport, .view-scroll, .editorial-scroll) antes de re-renderizar,
 * restaurándolos síncronamente y en el siguiente requestAnimationFrame.
 */
export function withPreservedScroll(container, renderFn) {
  const savedNodes = [];
  const seen = new Set();
  const addTarget = (el) => {
    if (!el || seen.has(el)) return;
    seen.add(el);
    savedNodes.push({ el, top: el.scrollTop || 0, left: el.scrollLeft || 0 });
  };

  const scrollSelectors = [
    '.settings-u-main',
    '.settings-u-sidebar',
    '.hub-bento-scroll',
    '.hub-carbon-scroll',
    '.view-scroll',
    '.editorial-scroll',
    '#main-content',
    '.hub-shell',
    '.hub-os-home',
    '.treasury-table-wrap',
    '.fin-shell-body',
    '.fin-content-scroll',
    '.fin-stage',
    '.media-stage',
    '.atlas-stage',
    '.bg-stage',
    '.arch-scroll',
    '.archive-scroll',
    '.strata-home-main',
    '.strata-home-scroll',
  ];
  const savedSelectors = [];

  if (container && typeof container === 'object') {
    addTarget(container);
    if (typeof container.querySelector === 'function') {
      for (const sel of scrollSelectors) {
        const inner = container.querySelector(sel);
        if (inner) {
          addTarget(inner);
          savedSelectors.push({ sel, top: inner.scrollTop || 0, left: inner.scrollLeft || 0 });
        }
      }
      container.querySelectorAll('[data-preserve-scroll]').forEach(addTarget);
    }
    let cur = container.parentElement;
    while (cur && cur !== document.documentElement) {
      if (
        cur.id === 'viewport' ||
        cur.id === 'main-content' ||
        cur.classList.contains('view-scroll') ||
        cur.classList.contains('editorial-scroll') ||
        cur.scrollHeight > cur.clientHeight ||
        cur.scrollTop > 0
      ) {
        addTarget(cur);
      }
      cur = cur.parentElement;
    }
  }

  addTarget(document.getElementById('viewport'));
  addTarget(document.getElementById('main-content'));
  addTarget(document.scrollingElement || document.documentElement);
  document
    .querySelectorAll('.settings-u-main, .hub-bento-scroll, .view-scroll, .editorial-scroll, .media-stage, .arch-scroll, .strata-home-main')
    .forEach(addTarget);

  const restore = () => {
    for (const item of savedNodes) {
      if (item.el && item.el.isConnected !== false) {
        item.el.scrollTop = item.top;
        item.el.scrollLeft = item.left;
      }
    }
    if (container && typeof container.querySelector === 'function') {
      for (const item of savedSelectors) {
        const nextEl = container.querySelector(item.sel);
        if (nextEl && !seen.has(nextEl)) {
          nextEl.scrollTop = item.top;
          nextEl.scrollLeft = item.left;
        }
      }
    }
  };

  const result = typeof renderFn === 'function' ? renderFn() : undefined;
  if (result && typeof result.then === 'function') {
    return result.then(
      (val) => {
        restore();
        window.requestAnimationFrame(restore);
        return val;
      },
      (err) => {
        restore();
        window.requestAnimationFrame(restore);
        throw err;
      }
    );
  }
  restore();
  window.requestAnimationFrame(restore);
  return result;
}

function appendChildren(parent, children) {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if (Array.isArray(child)) {
      appendChildren(parent, child);
    } else if (child instanceof Node) {
      parent.appendChild(child);
    } else {
      parent.appendChild(document.createTextNode(String(child)));
    }
  }
}

export function h(tag, attrs = null, ...children) {
  const el = document.createElement(tag);
  if (attrs && typeof attrs === 'object') {
    for (const [key, val] of Object.entries(attrs)) {
      if (val === null || val === undefined || val === false) continue;
      if (key === 'class' || key === 'className') {
        el.className = Array.isArray(val) ? val.filter(Boolean).join(' ') : String(val);
      } else if (key === 'dataset' && typeof val === 'object') {
        for (const [dk, dv] of Object.entries(val)) {
          if (dv !== null && dv !== undefined) {
            el.dataset[dk] = String(dv);
          }
        }
      } else if (key === 'style') {
        // Prohibido setAttribute('style') por CSP estricta; aplicar vía CSSOM únicamente
        if (typeof val === 'string') {
          for (const decl of val.split(';')) {
            const idx = decl.indexOf(':');
            if (idx > 0) {
              const p = decl.slice(0, idx).trim();
              const v = decl.slice(idx + 1).trim();
              if (p && v) el.style.setProperty(p, v);
            }
          }
        } else if (typeof val === 'object') {
          for (const [sk, sv] of Object.entries(val)) {
            if (sv !== null && sv !== undefined) {
              if (sk.startsWith('--')) {
                el.style.setProperty(sk, String(sv));
              } else {
                el.style[sk] = String(sv);
              }
            }
          }
        }
      } else if (key.startsWith('on') && typeof val === 'function') {
        const evt = key.slice(2).toLowerCase();
        el.addEventListener(evt, val);
      } else if (key === 'href' || key === 'src') {
        const safe = sanitizeUrl(String(val));
        if (safe) {
          el.setAttribute(key, safe);
        }
      } else if (key === 'checked' || key === 'disabled' || key === 'selected' || key === 'readOnly') {
        el[key] = Boolean(val);
      } else if (key === 'value' && (tag === 'input' || tag === 'textarea' || tag === 'select')) {
        el.value = String(val);
      } else {
        el.setAttribute(key, val === true ? '' : String(val));
      }
    }
  }
  appendChildren(el, children);
  return el;
}

export function svg(tag, attrs = null, ...children) {
  const el = document.createElementNS(SVG_NS, tag);
  if (attrs && typeof attrs === 'object') {
    for (const [key, val] of Object.entries(attrs)) {
      if (val === null || val === undefined || val === false) continue;
      if (key === 'class' || key === 'className') {
        el.setAttribute('class', Array.isArray(val) ? val.filter(Boolean).join(' ') : String(val));
      } else if (key === 'dataset' && typeof val === 'object') {
        for (const [dk, dv] of Object.entries(val)) {
          if (dv !== null && dv !== undefined) {
            el.dataset[dk] = String(dv);
          }
        }
      } else if (key === 'style') {
        // Prohibido setAttribute('style') por CSP estricta; aplicar vía CSSOM únicamente
        if (typeof val === 'string') {
          for (const decl of val.split(';')) {
            const idx = decl.indexOf(':');
            if (idx > 0) {
              const p = decl.slice(0, idx).trim();
              const v = decl.slice(idx + 1).trim();
              if (p && v) el.style.setProperty(p, v);
            }
          }
        } else if (typeof val === 'object') {
          for (const [sk, sv] of Object.entries(val)) {
            if (sv !== null && sv !== undefined) {
              if (sk.startsWith('--')) {
                el.style.setProperty(sk, String(sv));
              } else {
                el.style[sk] = String(sv);
              }
            }
          }
        }
      } else if (key.startsWith('on') && typeof val === 'function') {
        el.addEventListener(key.slice(2).toLowerCase(), val);
      } else {
        el.setAttribute(key, String(val));
      }
    }
  }
  appendChildren(el, children);
  return el;
}

export function normalizeMediaCrop(raw) {
  const obj = raw && typeof raw === 'object' ? raw : {};
  const rawX = Number(obj.x);
  const rawY = Number(obj.y);
  const rawZoom = Number(obj.zoom);
  const x = Number.isFinite(rawX) ? Math.max(0, Math.min(100, Math.round(rawX * 10) / 10)) : 50;
  const y = Number.isFinite(rawY) ? Math.max(0, Math.min(100, Math.round(rawY * 10) / 10)) : 50;
  const zoom = Number.isFinite(rawZoom) ? Math.max(1, Math.min(3, Math.round(rawZoom * 100) / 100)) : 1;
  return { x, y, zoom };
}

export function applyMediaCropStyle(imgEl, rawCrop) {
  const crop = normalizeMediaCrop(rawCrop);
  if (!imgEl || !imgEl.style) return crop;
  imgEl.style.objectFit = 'cover';
  imgEl.style.objectPosition = `${crop.x}% ${crop.y}%`;
  imgEl.style.transformOrigin = `${crop.x}% ${crop.y}%`;
  imgEl.style.transform = crop.zoom > 1 ? `scale(${crop.zoom})` : 'none';
  return crop;
}

/**
 * Iconografía vectorial táctica propia + Escudos y Monogramas Originales AEGIS.
 * Geometría simétrica, trazos limpios 1.6-1.8 y acentos sutiles de doble capa.
 */
const ICON_TONE_MAP = Object.freeze({
  // Cyan / Telemetry / AI / Search
  hub: 'cyan',
  search: 'cyan',
  compass: 'cyan',
  terminal: 'cyan',
  activity: 'cyan',
  radar: 'cyan',
  layers: 'cyan',
  cpu: 'cyan',
  sparkles: 'cyan',
  // Emerald / Progress / Discipline / Health / Check
  check: 'emerald',
  target: 'emerald',
  calendar: 'emerald',
  clock: 'emerald',
  shield: 'emerald',
  leaf: 'emerald',
  trending: 'emerald',
  // Amber / Gold / XP / Streaks / Rewards / Trophies
  flame: 'amber',
  trophy: 'gold',
  crown: 'gold',
  star: 'gold',
  award: 'gold',
  coins: 'gold',
  dollar: 'gold',
  receipt: 'amber',
  bolt: 'amber',
  zap: 'amber',
  // Indigo / Purple / Knowledge / Codex / Settings
  book: 'indigo',
  codex: 'indigo',
  library: 'indigo',
  settings: 'indigo',
  palette: 'purple',
  sliders: 'indigo',
  globe: 'cyan',
  user: 'indigo',
  users: 'indigo',
  // Rose / Alerts / Danger
  heart: 'rose',
  trash: 'danger',
  alert: 'danger',
  x: 'rose',
});

function resolveMicroIconMotion(name) {
  const k = String(name || '').toLowerCase();
  if (/settings|gear|refresh|loader|clock|compass|sun/.test(k)) return 'micro-ico-spin';
  if (/flame|star|sparkles|trophy|heart|zap|bell|shield|crown|crest/.test(k)) return 'micro-ico-pulse';
  if (/arrow|trending|check|plus|play|rocket|target|send/.test(k)) return 'micro-ico-nudge';
  return 'micro-ico-float';
}

export function iconSvg(name, size = 14, extraClass = '') {
  const tone = ICON_TONE_MAP[name] || '';
  const toneClass = tone ? `icon-tone-${tone}` : '';
  const microMotion = resolveMicroIconMotion(name);
  const mergedClass = `aegis-icon aegis-micro-ico ${microMotion} ${toneClass} ${extraClass}`.trim();
  const baseAttrs = {
    width: size,
    height: size,
    viewBox: '0 0 16 16',
    fill: 'none',
    class: mergedClass,
    'data-icon': name,
    ...(tone ? { 'data-icon-tone': tone } : {}),
    'aria-hidden': 'true',
  };
  const crestAttrs = {
    width: size,
    height: size,
    viewBox: '0 0 20 20',
    fill: 'none',
    class: `aegis-icon aegis-crest aegis-micro-ico ${microMotion} ${toneClass} ${extraClass}`.trim(),
    'data-icon': name,
    ...(tone ? { 'data-icon-tone': tone } : {}),
    'aria-hidden': 'true',
  };

  switch (name) {
    case 'aegis-logo':
    case 'crest-hub':
      // Nuevo logo Apex: Cumbre geométrica minimalista ('A') con capa Strata y destello de cima
      return svg(
        'svg',
        crestAttrs,
        svg('path', {
          d: 'M10 2.2L17.4 16.4H14.1L10 8.2L5.9 16.4H2.6L10 2.2Z',
          fill: 'currentColor',
        }),
        svg('path', {
          d: 'M10 2.2L17.4 16.4H14.1L10 8.2Z',
          fill: 'var(--vnext-accent, var(--accent, #6366f1))',
          'fill-opacity': '0.48',
        }),
        svg('path', {
          d: 'M6.8 13.6H13.2L14.2 15.8H5.8L6.8 13.6Z',
          fill: 'var(--vnext-accent, var(--accent, #6366f1))',
        }),
        svg('polygon', {
          points: '10,1.1 11.1,2.6 10,4.1 8.9,2.6',
          fill: 'var(--vnext-accent, var(--accent, #6366f1))',
        })
      );

    case 'crest-growth':
      // Estandarte / Rosa de los Vientos simétrica de Desarrollo Personal
      return svg(
        'svg',
        crestAttrs,
        svg('path', {
          d: 'M4.5 2.4H15.5L17 4.4V12.2L10 18.2L3 12.2V4.4L4.5 2.4Z',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          'stroke-linejoin': 'round',
          fill: 'currentColor',
          'fill-opacity': '0.10',
        }),
        svg('polygon', {
          points: '10,4.7 11.5,8.5 15.3,10 11.5,11.5 10,15.3 8.5,11.5 4.7,10 8.5,8.5',
          stroke: 'currentColor',
          'stroke-width': '1.4',
          'stroke-linejoin': 'round',
          fill: 'currentColor',
          'fill-opacity': '0.24',
        }),
        svg('circle', { cx: '10', cy: '10', r: '1.35', fill: 'currentColor' })
      );

    case 'crest-missions':
      // Emblema Táctico de Objetivos: escudo octogonal con diana concéntrica y norte
      return svg(
        'svg',
        crestAttrs,
        svg('path', {
          d: 'M10 2L17 5.2V11.4C17 14.9 13.9 17.3 10 18.4C6.1 17.3 3 14.9 3 11.4V5.2L10 2Z',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          'stroke-linejoin': 'round',
          fill: 'currentColor',
          'fill-opacity': '0.10',
        }),
        svg('circle', {
          cx: '10',
          cy: '10',
          r: '4.1',
          stroke: 'currentColor',
          'stroke-width': '1.35',
          'stroke-opacity': '0.78',
        }),
        svg('polygon', {
          points: '10,7.1 12.4,10 10,12.9 7.6,10',
          fill: 'currentColor',
          'fill-opacity': '0.88',
        })
      );

    case 'crest-finance':
    case 'crest-treasury':
      // Balanza Arquitectónica / Bóveda Financiera simétrica de doble capa
      return svg(
        'svg',
        crestAttrs,
        svg('path', {
          d: 'M10 2.4L16.8 5.8H3.2L10 2.4Z',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          'stroke-linejoin': 'round',
          fill: 'currentColor',
          'fill-opacity': '0.18',
        }),
        svg('path', {
          d: 'M10 5.8V16.8M4.8 16.8H15.2M4.2 8.4H15.8',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          'stroke-linecap': 'round',
        }),
        svg('path', {
          d: 'M4.2 8.4L2.4 12.8H6L4.2 8.4ZM15.8 8.4L14 12.8H17.6L15.8 8.4Z',
          stroke: 'currentColor',
          'stroke-width': '1.25',
          'stroke-linejoin': 'round',
          fill: 'currentColor',
          'fill-opacity': '0.24',
        })
      );

    case 'crest-wiki':
    case 'crest-codex':
      // Folio Editorial Abierto + Compás simétrico de Códice
      return svg(
        'svg',
        crestAttrs,
        svg('path', {
          d: 'M2.6 4.2C4.8 3.2 7.5 3.4 10 4.8C12.5 3.4 15.2 3.2 17.4 4.2V15.8C15.2 14.8 12.5 15 10 16.4C7.5 15 4.8 14.8 2.6 15.8V4.2Z',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          'stroke-linejoin': 'round',
          fill: 'currentColor',
          'fill-opacity': '0.10',
        }),
        svg('path', {
          d: 'M10 4.8V16.4M5 7.6H7.8M5 10.6H7.8',
          stroke: 'currentColor',
          'stroke-width': '1.2',
          'stroke-linecap': 'round',
          'stroke-opacity': '0.68',
        }),
        svg('path', {
          d: 'M13.8 7.3L11.9 12.6M13.8 7.3L15.7 12.6M12.5 10.7H15.1',
          stroke: 'currentColor',
          'stroke-width': '1.25',
          'stroke-linecap': 'round',
        }),
        svg('circle', { cx: '13.8', cy: '6.8', r: '1.05', fill: 'currentColor' })
      );

    case 'crest-strata':
      // Estratos Arquitectónicos de Manuscrito (capas simétricas con acento superior)
      return svg(
        'svg',
        crestAttrs,
        svg('path', {
          d: 'M10 3L17.4 6.7L10 10.4L2.6 6.7L10 3Z',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          'stroke-linejoin': 'round',
          fill: 'currentColor',
          'fill-opacity': '0.16',
        }),
        svg('path', {
          d: 'M3.2 10.1L10 13.5L16.8 10.1',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
        }),
        svg('path', {
          d: 'M3.2 13.5L10 16.9L16.8 13.5',
          stroke: 'currentColor',
          'stroke-width': '1.5',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
          'stroke-opacity': '0.68',
        })
      );

    case 'crest-settings':
      // Astrolabio Octagonal de Sistema con dial simétrico de precisión
      return svg(
        'svg',
        crestAttrs,
        svg('polygon', {
          points: '6.9,2.2 13.1,2.2 17.8,6.9 17.8,13.1 13.1,17.8 6.9,17.8 2.2,13.1 2.2,6.9',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          'stroke-linejoin': 'round',
          fill: 'currentColor',
          'fill-opacity': '0.10',
        }),
        svg('circle', {
          cx: '10',
          cy: '10',
          r: '3.2',
          stroke: 'currentColor',
          'stroke-width': '1.5',
          fill: 'currentColor',
          'fill-opacity': '0.18',
        }),
        svg('path', {
          d: 'M10 4.1V6.2M10 13.8V15.9M4.1 10H6.2M13.8 10H15.9',
          stroke: 'currentColor',
          'stroke-width': '1.35',
          'stroke-linecap': 'round',
          'stroke-opacity': '0.78',
        })
      );

    case 'crest-tutorial':
      return svg(
        'svg',
        crestAttrs,
        svg('circle', {
          cx: '10',
          cy: '10',
          r: '7.6',
          stroke: 'currentColor',
          'stroke-width': '1.5',
          fill: 'currentColor',
          'fill-opacity': '0.12',
        }),
        svg('polygon', {
          points: '10,4.2 12.2,9.8 10,15.8 7.8,9.8',
          fill: 'currentColor',
          stroke: 'currentColor',
          'stroke-width': '0.9',
          'stroke-linejoin': 'round',
        }),
        svg('circle', { cx: '10', cy: '10', r: '1.3', fill: 'var(--bg-canvas, #0F172A)' })
      );

    case 'crest-valor':
      return svg(
        'svg',
        crestAttrs,
        svg('polygon', {
          points: '10,2 16.6,5 15,13.5 10,18 5,13.5 3.4,5',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          'stroke-linejoin': 'round',
          fill: 'currentColor',
          'fill-opacity': '0.12',
        }),
        svg('path', {
          d: 'M10 5.4V14.4M7 8.6L10 5.4L13 8.6',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
        })
      );

    case 'crest-academy':
      return svg(
        'svg',
        crestAttrs,
        svg('polygon', {
          points: '10,2.2 17.4,8.1 14.6,17.2 5.4,17.2 2.6,8.1',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          'stroke-linejoin': 'round',
          fill: 'currentColor',
          'fill-opacity': '0.10',
        }),
        svg('polygon', {
          points: '10,5.6 14.1,13.6 5.9,13.6',
          stroke: 'currentColor',
          'stroke-width': '1.4',
          'stroke-linejoin': 'round',
          fill: 'currentColor',
          'fill-opacity': '0.24',
        })
      );

    case 'crest-craft':
      return svg(
        'svg',
        crestAttrs,
        svg('polygon', {
          points: '10,2 17,6 17,14 10,18 3,14 3,6',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          'stroke-linejoin': 'round',
          fill: 'currentColor',
          'fill-opacity': '0.10',
        }),
        svg('path', {
          d: 'M13.8 5.8C10.5 6.2 7.5 9.2 6.2 14.2L10.8 12.6C12.8 10.6 13.8 8.2 13.8 5.8Z',
          stroke: 'currentColor',
          'stroke-width': '1.45',
          'stroke-linejoin': 'round',
          fill: 'currentColor',
          'fill-opacity': '0.24',
        })
      );

    case 'crest-vital':
      return svg(
        'svg',
        crestAttrs,
        svg('path', {
          d: 'M10 2.2L16.8 4.8V10.8C16.8 14.5 13.8 16.9 10 18.2C6.2 16.9 3.2 14.5 3.2 10.8V4.8L10 2.2Z',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          'stroke-linejoin': 'round',
          fill: 'currentColor',
          'fill-opacity': '0.12',
        }),
        svg('path', {
          d: 'M5.4 10.2H7.6L9.1 6.8L11.1 13.4L12.5 10.2H14.6',
          stroke: 'currentColor',
          'stroke-width': '1.5',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
        })
      );

    case 'energy':
      return svg(
        'svg',
        baseAttrs,
        svg('polygon', {
          points: '9.1,1.6 3.6,8.7 7.6,8.7 6.9,14.4 12.4,7.3 8.4,7.3',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          fill: 'currentColor',
          'fill-opacity': '0.20',
          'stroke-linejoin': 'round',
        })
      );

    case 'credit':
      return svg(
        'svg',
        baseAttrs,
        svg('polygon', {
          points: '8,1.6 14.4,8 8,14.4 1.6,8',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          'stroke-linejoin': 'round',
          fill: 'currentColor',
          'fill-opacity': '0.10',
        }),
        svg('polygon', {
          points: '8,4.8 11.2,8 8,11.2 4.8,8',
          fill: 'currentColor',
        })
      );

    case 'shield':
      return svg(
        'svg',
        baseAttrs,
        svg('path', {
          d: 'M8 1.6L13.6 3.7V8.1C13.6 11.4 11.2 13.7 8 14.6C4.8 13.7 2.4 11.4 2.4 8.1V3.7L8 1.6Z',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          'stroke-linejoin': 'round',
          fill: 'currentColor',
          'fill-opacity': '0.12',
        }),
        svg('path', {
          d: 'M8 4.4V11.6M5.4 7.7H10.6',
          stroke: 'currentColor',
          'stroke-width': '1.25',
          'stroke-linecap': 'round',
          'stroke-opacity': '0.78',
        })
      );

    case 'palette':
      return svg(
        'svg',
        baseAttrs,
        svg('path', {
          d: 'M8 2C4.6 2 2 4.6 2 8C2 11.4 4.6 14 8 14C9 14 9.7 13.3 9.7 12.4C9.7 12 9.5 11.6 9.3 11.3C9 11 9 10.4 9.4 10.1C9.7 9.9 10 9.8 10.4 9.8H11.5C12.9 9.8 14 8.7 14 7.3C14 4.2 11.3 2 8 2Z',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          'stroke-linejoin': 'round',
          fill: 'currentColor',
          'fill-opacity': '0.12',
        }),
        svg('circle', { cx: '5.3', cy: '7.5', r: '0.95', fill: 'currentColor' }),
        svg('circle', { cx: '7.2', cy: '5', r: '0.95', fill: 'currentColor' }),
        svg('circle', { cx: '10.4', cy: '5.4', r: '0.95', fill: 'currentColor' })
      );

    case 'sparkles':
      return svg(
        'svg',
        baseAttrs,
        svg('path', {
          d: 'M6.5 2L7.7 5.3L11 6.5L7.7 7.7L6.5 11L5.3 7.7L2 6.5L5.3 5.3Z',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          'stroke-linejoin': 'round',
          fill: 'currentColor',
          'fill-opacity': '0.18',
        }),
        svg('path', {
          d: 'M12 9.4L12.7 11.3L14.6 12L12.7 12.7L12 14.6L11.3 12.7L9.4 12L11.3 11.3Z',
          stroke: 'currentColor',
          'stroke-width': '1.45',
          'stroke-linejoin': 'round',
          fill: 'currentColor',
          'fill-opacity': '0.32',
        })
      );

    case 'sparkle':
      return svg(
        'svg',
        baseAttrs,
        svg('path', {
          d: 'M8 1.9L9.5 6.5L14.1 8L9.5 9.5L8 14.1L6.5 9.5L1.9 8L6.5 6.5Z',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          'stroke-linejoin': 'round',
          fill: 'currentColor',
          'fill-opacity': '0.18',
        })
      );

    case 'target':
      return svg(
        'svg',
        baseAttrs,
        svg('circle', {
          cx: '8',
          cy: '8',
          r: '5.8',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          fill: 'currentColor',
          'fill-opacity': '0.10',
        }),
        svg('circle', {
          cx: '8',
          cy: '8',
          r: '3.2',
          stroke: 'currentColor',
          'stroke-width': '1.35',
          'stroke-opacity': '0.82',
        }),
        svg('circle', { cx: '8', cy: '8', r: '1.25', fill: 'currentColor' })
      );

    case 'compass':
      return svg(
        'svg',
        baseAttrs,
        svg('circle', {
          cx: '8',
          cy: '8',
          r: '5.8',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          fill: 'currentColor',
          'fill-opacity': '0.10',
        }),
        svg('polygon', {
          points: '10.4,5.6 9,9 5.6,10.4 7,7',
          stroke: 'currentColor',
          'stroke-width': '1.35',
          'stroke-linejoin': 'round',
          fill: 'currentColor',
          'fill-opacity': '0.28',
        }),
        svg('circle', { cx: '8', cy: '8', r: '0.85', fill: 'currentColor' })
      );

    case 'sword':
      return svg(
        'svg',
        baseAttrs,
        svg('polygon', {
          points: '13.5,2.5 10.6,3.1 5.6,8.1 7.9,10.4 12.9,5.4',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          'stroke-linejoin': 'round',
          fill: 'currentColor',
          'fill-opacity': '0.16',
        }),
        svg('path', {
          d: 'M4.4 7.1L8.9 11.6M2.8 13.2L6.6 9.4M2.4 12.4L3.6 13.6',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
        })
      );

    case 'award':
      return svg(
        'svg',
        baseAttrs,
        svg('circle', {
          cx: '8',
          cy: '6',
          r: '3.9',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          fill: 'currentColor',
          'fill-opacity': '0.14',
        }),
        svg('path', {
          d: 'M5.6 9.3L4.5 14L8 12.2L11.5 14L10.4 9.3',
          stroke: 'currentColor',
          'stroke-width': '1.55',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
        }),
        svg('circle', { cx: '8', cy: '6', r: '1.3', fill: 'currentColor', 'fill-opacity': '0.75' })
      );

    case 'flame':
      return svg(
        'svg',
        baseAttrs,
        svg('path', {
          d: 'M8 14C5.2 14 3.6 12.1 3.6 9.8C3.6 7.3 5.9 5.9 6.6 2.6C8.7 3.9 9.5 5.8 9.3 7.3C10.1 6.9 10.6 6.1 10.8 5.2C11.9 6.5 12.4 8.2 12.4 9.8C12.4 12.1 10.8 14 8 14Z',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          'stroke-linejoin': 'round',
          fill: 'currentColor',
          'fill-opacity': '0.16',
        }),
        svg('path', {
          d: 'M8 12.6C6.9 12.6 6.2 11.7 6.2 10.7C6.2 9.7 7.1 9 7.8 8.1C8.6 9 9.8 9.7 9.8 10.7C9.8 11.7 9.1 12.6 8 12.6Z',
          fill: 'currentColor',
          'fill-opacity': '0.45',
        })
      );

    case 'code':
      return svg(
        'svg',
        baseAttrs,
        svg('path', {
          d: 'M5.2 4.6L2.1 8L5.2 11.4M10.8 4.6L13.9 8L10.8 11.4M9.1 3.2L6.9 12.8',
          stroke: 'currentColor',
          'stroke-width': '1.65',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
        })
      );

    case 'chart':
      return svg(
        'svg',
        baseAttrs,
        svg('path', {
          d: 'M2.2 13.6H13.8',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          'stroke-linecap': 'round',
        }),
        svg('rect', {
          x: '3.2',
          y: '8.4',
          width: '2.2',
          height: '5.2',
          rx: '0.6',
          stroke: 'currentColor',
          'stroke-width': '1.45',
          fill: 'currentColor',
          'fill-opacity': '0.16',
        }),
        svg('rect', {
          x: '6.9',
          y: '5.5',
          width: '2.2',
          height: '8.1',
          rx: '0.6',
          stroke: 'currentColor',
          'stroke-width': '1.45',
          fill: 'currentColor',
          'fill-opacity': '0.22',
        }),
        svg('rect', {
          x: '10.6',
          y: '3.1',
          width: '2.2',
          height: '10.5',
          rx: '0.6',
          stroke: 'currentColor',
          'stroke-width': '1.45',
          fill: 'currentColor',
          'fill-opacity': '0.30',
        })
      );

    case 'clock':
      return svg(
        'svg',
        baseAttrs,
        svg('circle', {
          cx: '8',
          cy: '8',
          r: '5.8',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          fill: 'currentColor',
          'fill-opacity': '0.10',
        }),
        svg('path', {
          d: 'M8 4.5V8L10.6 9.6',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
        }),
        svg('circle', { cx: '8', cy: '8', r: '0.8', fill: 'currentColor' })
      );

    case 'star':
      return svg(
        'svg',
        baseAttrs,
        svg('polygon', {
          points: '8,2.1 9.8,5.8 13.9,6.4 10.9,9.3 11.6,13.4 8,11.4 4.4,13.4 5.1,9.3 2.1,6.4 6.2,5.8',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          'stroke-linejoin': 'round',
          fill: 'currentColor',
          'fill-opacity': '0.16',
        })
      );

    case 'zap':
      return svg(
        'svg',
        baseAttrs,
        svg('polygon', {
          points: '9.1,1.8 3.6,8.8 7.8,8.8 6.9,14.2 12.4,7.2 8.2,7.2',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          'stroke-linejoin': 'round',
          fill: 'currentColor',
          'fill-opacity': '0.18',
        })
      );

    case 'heart':
      return svg(
        'svg',
        baseAttrs,
        svg('path', {
          d: 'M8 13.6S2.4 9.9 2.4 5.8A3 3 0 0 1 8 4.1A3 3 0 0 1 13.6 5.8C13.6 9.9 8 13.6 8 13.6Z',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          'stroke-linejoin': 'round',
          fill: 'currentColor',
          'fill-opacity': '0.16',
        })
      );

    case 'crown':
      return svg(
        'svg',
        baseAttrs,
        svg('polygon', {
          points: '2.3,12.6 13.7,12.6 14,5.4 10.5,8.2 8,3.3 5.5,8.2 2,5.4',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          'stroke-linejoin': 'round',
          fill: 'currentColor',
          'fill-opacity': '0.16',
        }),
        svg('path', {
          d: 'M3.2 14.1H12.8',
          stroke: 'currentColor',
          'stroke-width': '1.35',
          'stroke-linecap': 'round',
          'stroke-opacity': '0.72',
        })
      );

    case 'flask':
      return svg(
        'svg',
        baseAttrs,
        svg('path', {
          d: 'M5.8 2.4H10.2',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          'stroke-linecap': 'round',
        }),
        svg('path', {
          d: 'M6.8 2.4V6L3.2 12.1A1.2 1.2 0 0 0 4.2 13.8H11.8A1.2 1.2 0 0 0 12.8 12.1L9.2 6V2.4',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          'stroke-linejoin': 'round',
          fill: 'currentColor',
          'fill-opacity': '0.12',
        }),
        svg('path', {
          d: 'M4.7 10.3H11.3',
          stroke: 'currentColor',
          'stroke-width': '1.35',
          'stroke-linecap': 'round',
          'stroke-opacity': '0.78',
        })
      );

    case 'rocket':
      return svg(
        'svg',
        baseAttrs,
        svg('path', {
          d: 'M8.8 2.3C11.1 2 13 2.5 13.6 3.1C14 3.5 13.9 5.5 13.6 7.4L8.5 12.5L3.5 7.5L8.6 2.4Z',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          'stroke-linejoin': 'round',
          fill: 'currentColor',
          'fill-opacity': '0.14',
        }),
        svg('path', {
          d: 'M5.6 5.4L2.6 6.2L3.5 7.5M10.6 10.4L9.8 13.4L8.5 12.5M3.3 12.7L5.1 10.9',
          stroke: 'currentColor',
          'stroke-width': '1.5',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
        }),
        svg('circle', { cx: '9.8', cy: '6.2', r: '1.15', fill: 'currentColor' })
      );

    case 'calendar':
      return svg(
        'svg',
        baseAttrs,
        svg('rect', {
          x: '2.3',
          y: '3.4',
          width: '11.4',
          height: '10.4',
          rx: '1.8',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          fill: 'currentColor',
          'fill-opacity': '0.08',
        }),
        svg('path', {
          d: 'M2.3 6.6H13.7M5.5 2V4.4M10.5 2V4.4',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          'stroke-linecap': 'round',
        }),
        svg('path', {
          d: 'M5.2 9.4H6.4M9.6 9.4H10.8M5.2 11.6H6.4',
          stroke: 'currentColor',
          'stroke-width': '1.5',
          'stroke-linecap': 'round',
          'stroke-opacity': '0.72',
        })
      );

    case 'trending':
      return svg(
        'svg',
        baseAttrs,
        svg('path', {
          d: 'M2.2 11.8L6.1 7.9L8.9 10.6L13.8 4.4',
          stroke: 'currentColor',
          'stroke-width': '1.7',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
        }),
        svg('path', {
          d: 'M10.1 4.4H13.8V8.1',
          stroke: 'currentColor',
          'stroke-width': '1.7',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
        }),
        svg('path', {
          d: 'M2.2 13.6H13.8',
          stroke: 'currentColor',
          'stroke-width': '1.1',
          'stroke-linecap': 'round',
          'stroke-opacity': '0.45',
        })
      );

    case 'wallet':
      return svg(
        'svg',
        baseAttrs,
        svg('rect', {
          x: '2.2',
          y: '4.3',
          width: '11.6',
          height: '9.2',
          rx: '1.6',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          fill: 'currentColor',
          'fill-opacity': '0.10',
        }),
        svg('path', {
          d: 'M3.2 4.3L10.8 2.4V4.3',
          stroke: 'currentColor',
          'stroke-width': '1.5',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
        }),
        svg('path', {
          d: 'M10.4 7.7H13.8V10.1H10.4A1.2 1.2 0 0 1 10.4 7.7Z',
          stroke: 'currentColor',
          'stroke-width': '1.35',
          fill: 'currentColor',
          'fill-opacity': '0.22',
        })
      );

    case 'layers':
      return svg(
        'svg',
        baseAttrs,
        svg('polygon', {
          points: '8,2.2 14,5.4 8,8.6 2,5.4',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          'stroke-linejoin': 'round',
          fill: 'currentColor',
          'fill-opacity': '0.16',
        }),
        svg('path', {
          d: 'M2.3 8.4L8 11.4L13.7 8.4',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
        }),
        svg('path', {
          d: 'M2.3 11.2L8 14.2L13.7 11.2',
          stroke: 'currentColor',
          'stroke-width': '1.5',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
          'stroke-opacity': '0.68',
        })
      );

    case 'book':
      return svg(
        'svg',
        baseAttrs,
        svg('path', {
          d: 'M2.5 3.1H6.8A1.4 1.4 0 0 1 8 4.4V13.1A1.5 1.5 0 0 0 6.8 12.1H2.5Z',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          'stroke-linejoin': 'round',
          fill: 'currentColor',
          'fill-opacity': '0.10',
        }),
        svg('path', {
          d: 'M13.5 3.1H9.2A1.4 1.4 0 0 0 8 4.4V13.1A1.5 1.5 0 0 1 9.2 12.1H13.5Z',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          'stroke-linejoin': 'round',
          fill: 'currentColor',
          'fill-opacity': '0.10',
        }),
        svg('path', {
          d: 'M4.3 6.1H6.3M9.7 6.1H11.7M4.3 8.7H6.3M9.7 8.7H11.7',
          stroke: 'currentColor',
          'stroke-width': '1.15',
          'stroke-linecap': 'round',
          'stroke-opacity': '0.65',
        })
      );

    case 'lock':
      return svg(
        'svg',
        baseAttrs,
        svg('rect', {
          x: '3.2',
          y: '7',
          width: '9.6',
          height: '7',
          rx: '1.5',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          fill: 'currentColor',
          'fill-opacity': '0.12',
        }),
        svg('path', {
          d: 'M5.2 7V4.9C5.2 3.35 6.45 2.1 8 2.1C9.55 2.1 10.8 3.35 10.8 4.9V7',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          'stroke-linecap': 'round',
        }),
        svg('circle', { cx: '8', cy: '10.4', r: '1', fill: 'currentColor' })
      );

    case 'check':
      return svg(
        'svg',
        baseAttrs,
        svg('polyline', {
          points: '2.6,8.4 6.3,12.1 13.4,4.2',
          stroke: 'currentColor',
          'stroke-width': '1.8',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
        })
      );

    case 'play':
      return svg(
        'svg',
        baseAttrs,
        svg('polygon', {
          points: '4.2,2.7 13.3,8 4.2,13.3',
          stroke: 'currentColor',
          'stroke-width': '1.4',
          'stroke-linejoin': 'round',
          fill: 'currentColor',
        })
      );

    case 'pause':
      return svg(
        'svg',
        baseAttrs,
        svg('rect', { x: '3.6', y: '2.8', width: '3', height: '10.4', rx: '0.9', fill: 'currentColor' }),
        svg('rect', { x: '9.4', y: '2.8', width: '3', height: '10.4', rx: '0.9', fill: 'currentColor' })
      );

    case 'reset':
      return svg(
        'svg',
        baseAttrs,
        svg('path', {
          d: 'M3.1 5.6A5.4 5.4 0 1 1 2.8 9.3',
          stroke: 'currentColor',
          'stroke-width': '1.65',
          'stroke-linecap': 'round',
        }),
        svg('polyline', {
          points: '2.4,2.6 2.9,6 6.3,5.5',
          stroke: 'currentColor',
          'stroke-width': '1.65',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
        })
      );

    case 'save':
      return svg(
        'svg',
        baseAttrs,
        svg('polygon', {
          points: '2.3,2.3 11.4,2.3 13.7,4.6 13.7,13.7 2.3,13.7',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          'stroke-linejoin': 'round',
          fill: 'currentColor',
          'fill-opacity': '0.10',
        }),
        svg('rect', {
          x: '5',
          y: '2.3',
          width: '5',
          height: '3.5',
          stroke: 'currentColor',
          'stroke-width': '1.2',
        }),
        svg('rect', {
          x: '4.5',
          y: '8.7',
          width: '7',
          height: '5',
          stroke: 'currentColor',
          'stroke-width': '1.2',
          fill: 'currentColor',
          'fill-opacity': '0.16',
        })
      );

    case 'plus':
      return svg(
        'svg',
        baseAttrs,
        svg('path', {
          d: 'M8 2.6V13.4M2.6 8H13.4',
          stroke: 'currentColor',
          'stroke-width': '1.8',
          'stroke-linecap': 'round',
        })
      );

    case 'trash':
      return svg(
        'svg',
        baseAttrs,
        svg('path', {
          d: 'M2.6 4.4H13.4M5.8 4.4V2.5H10.2V4.4',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
        }),
        svg('path', {
          d: 'M4.1 4.4L4.8 13.6H11.2L11.9 4.4Z',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          'stroke-linejoin': 'round',
          fill: 'currentColor',
          'fill-opacity': '0.10',
        }),
        svg('path', {
          d: 'M6.8 7V11.2M9.2 7V11.2',
          stroke: 'currentColor',
          'stroke-width': '1.2',
          'stroke-linecap': 'round',
          'stroke-opacity': '0.68',
        })
      );

    case 'edit':
      return svg(
        'svg',
        baseAttrs,
        svg('polygon', {
          points: '11.2,2.2 13.8,4.8 5.7,12.9 2.4,13.6 3.1,10.3',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          'stroke-linejoin': 'round',
          fill: 'currentColor',
          'fill-opacity': '0.12',
        }),
        svg('path', {
          d: 'M9.5 3.9L12.1 6.5',
          stroke: 'currentColor',
          'stroke-width': '1.3',
          'stroke-linecap': 'round',
          'stroke-opacity': '0.78',
        })
      );

    case 'search':
      return svg(
        'svg',
        baseAttrs,
        svg('circle', {
          cx: '7',
          cy: '7',
          r: '4.4',
          stroke: 'currentColor',
          'stroke-width': '1.65',
          fill: 'currentColor',
          'fill-opacity': '0.08',
        }),
        svg('line', {
          x1: '10.3',
          y1: '10.3',
          x2: '13.8',
          y2: '13.8',
          stroke: 'currentColor',
          'stroke-width': '1.8',
          'stroke-linecap': 'round',
        })
      );

    case 'graph':
      return svg(
        'svg',
        baseAttrs,
        svg('line', { x1: '4.2', y1: '4.2', x2: '12', y2: '6', stroke: 'currentColor', 'stroke-width': '1.45', 'stroke-opacity': '0.72' }),
        svg('line', { x1: '4.2', y1: '4.2', x2: '6', y2: '12.2', stroke: 'currentColor', 'stroke-width': '1.45', 'stroke-opacity': '0.72' }),
        svg('line', { x1: '12', y1: '6', x2: '6', y2: '12.2', stroke: 'currentColor', 'stroke-width': '1.45', 'stroke-opacity': '0.72' }),
        svg('circle', { cx: '4.2', cy: '4.2', r: '1.9', fill: 'currentColor' }),
        svg('circle', { cx: '12', cy: '6', r: '1.9', fill: 'currentColor' }),
        svg('circle', { cx: '6', cy: '12.2', r: '1.9', fill: 'currentColor' })
      );

    case 'win-min':
      return svg(
        'svg',
        baseAttrs,
        svg('line', { x1: '3', y1: '8.5', x2: '13', y2: '8.5', stroke: 'currentColor', 'stroke-width': '1.6', 'stroke-linecap': 'round' })
      );

    case 'win-max':
      return svg(
        'svg',
        baseAttrs,
        svg('rect', {
          x: '3.2',
          y: '3.2',
          width: '9.6',
          height: '9.6',
          rx: '1.2',
          stroke: 'currentColor',
          'stroke-width': '1.6',
        })
      );

    case 'win-close':
      return svg(
        'svg',
        baseAttrs,
        svg('path', {
          d: 'M3.5 3.5L12.5 12.5M12.5 3.5L3.5 12.5',
          stroke: 'currentColor',
          'stroke-width': '1.7',
          'stroke-linecap': 'round',
        })
      );

    default: {
      const lineIcon = buildLineIcon(name, baseAttrs);
      if (lineIcon) return lineIcon;
      return svg(
        'svg',
        baseAttrs,
        svg('polygon', {
          points: '8,2.2 13.8,8 8,13.8 2.2,8',
          stroke: 'currentColor',
          'stroke-width': '1.5',
          'stroke-linejoin': 'round',
        }),
        svg('circle', { cx: '8', cy: '8', r: '1.6', fill: 'currentColor' })
      );
    }
  }
}

/**
 * Iconografía de trazo limpio simétrico (stroke 1.65, extremos redondeados).
 */
const LINE_ICON_PATHS = Object.freeze({
  home: ['M2.4 7.2L8 2.5L13.6 7.2', 'M4 6.2V13.4H12V6.2', 'M6.6 13.4V9.6H9.4V13.4'],
  tree: ['M3.2 3.2H6.4V6.4H3.2Z', 'M9.6 2.4H12.8V5.6H9.6Z', 'M9.6 10.4H12.8V13.6H9.6Z', 'M6.4 4.8H8V12H9.6', 'M8 4H9.6'],
  folder: ['M2.2 4.2A1.2 1.2 0 0 1 3.4 3H6.3L7.7 4.5H12.6A1.2 1.2 0 0 1 13.8 5.7V12A1.2 1.2 0 0 1 12.6 13.2H3.4A1.2 1.2 0 0 1 2.2 12Z'],
  settings: ['M8 5.5A2.5 2.5 0 1 1 8 10.5A2.5 2.5 0 1 1 8 5.5Z', 'M8 1.8V3.4M8 12.6V14.2M1.8 8H3.4M12.6 8H14.2M3.6 3.6L4.8 4.8M11.2 11.2L12.4 12.4M3.6 12.4L4.8 11.2M11.2 4.8L12.4 3.6'],
  'chevron-right': ['M6 3.5L10.5 8L6 12.5'],
  'chevron-left': ['M10 3.5L5.5 8L10 12.5'],
  'chevron-down': ['M3.5 6L8 10.5L12.5 6'],
  'chevron-up': ['M3.5 10L8 5.5L12.5 10'],
  'arrow-left': ['M13 8H3.4', 'M7.4 4L3.4 8L7.4 12'],
  'arrow-right': ['M3 8H12.6', 'M8.6 4L12.6 8L8.6 12'],
  'arrow-up-right': ['M4.5 11.5L11.5 4.5', 'M6 4.5H11.5V10'],
  maximize: ['M3 6.5V3H6.5', 'M9.5 3H13V6.5', 'M13 9.5V13H9.5', 'M6.5 13H3V9.5', 'M6 6L3 3', 'M10 6L13 3', 'M10 10L13 13', 'M6 10L3 13'],
  'panel-left': ['M2.4 3H13.6V13H2.4Z', 'M6.2 3V13'],
  'panel-right': ['M2.4 3H13.6V13H2.4Z', 'M9.8 3V13'],
  flame: ['M8 14C5.5 14 3.9 12.3 3.9 10.1C3.9 7.6 6.4 6.3 6.6 3.1C8.7 4.3 9.4 6.1 9.2 7.5C9.9 7.1 10.4 6.3 10.5 5.5C11.6 6.7 12.1 8.3 12.1 9.8C12.1 12.3 10.5 14 8 14Z'],
  timer: ['M8 4.5A4.75 4.75 0 1 1 8 14A4.75 4.75 0 1 1 8 4.5Z', 'M8 9.25V6.8', 'M6.4 1.9H9.6', 'M12.2 4.2L13.3 3.1'],
  clock: ['M8 2.2A5.8 5.8 0 1 1 8 13.8A5.8 5.8 0 1 1 8 2.2Z', 'M8 4.6V8L10.6 9.5'],
  file: ['M3.8 2.2H9.6L12.6 5.2V13.8H3.8Z', 'M9.6 2.2V5.2H12.6', 'M5.8 8.5H10.4M5.8 11H8.9'],
  'file-text': ['M3.8 2.2H9.6L12.6 5.2V13.8H3.8Z', 'M9.6 2.2V5.2H12.6', 'M5.8 8.5H10.4M5.8 11H8.9'],
  'check-circle': ['M8 2.2A5.8 5.8 0 1 1 8 13.8A5.8 5.8 0 1 1 8 2.2Z', 'M5.4 8.2L7.2 10L10.8 6.2'],
  sun: ['M8 5.2A2.8 2.8 0 1 1 8 10.8A2.8 2.8 0 1 1 8 5.2Z', 'M8 1.6V3.2M8 12.8V14.4M1.6 8H3.2M12.8 8H14.4M3.5 3.5L4.6 4.6M11.4 11.4L12.5 12.5M3.5 12.5L4.6 11.4M11.4 4.6L12.5 3.5'],
  user: ['M8 2.5A2.7 2.7 0 1 1 8 7.9A2.7 2.7 0 1 1 8 2.5Z', 'M3 13.8C3.6 11.4 5.6 10 8 10C10.4 10 12.4 11.4 13 13.8'],
  more: ['M3.5 8H3.6M8 8H8.1M12.4 8H12.5'],
  command: ['M2.5 4.5L6 8L2.5 11.5', 'M8 12H13.5'],
  repeat: ['M3 7V6A2 2 0 0 1 5 4H12.5', 'M10.5 2L12.5 4L10.5 6', 'M13 9V10A2 2 0 0 1 11 12H3.5', 'M5.5 14L3.5 12L5.5 10'],
  download: ['M8 2.5V10', 'M4.8 7L8 10.2L11.2 7', 'M2.8 13.2H13.2'],
  upload: ['M8 10.5V3', 'M4.8 6L8 2.8L11.2 6', 'M2.8 13.2H13.2'],
  pin: ['M6 2.5H10L9.4 6.5L11.5 8.5V9.5H4.5V8.5L6.6 6.5Z', 'M8 9.5V14'],
  gamepad: ['M3 6H13A1.5 1.5 0 0 1 14.4 7.8L13.6 11.8A1.2 1.2 0 0 1 11.6 12.4L9.8 10.5H6.2L4.4 12.4A1.2 1.2 0 0 1 2.4 11.8L1.6 7.8A1.5 1.5 0 0 1 3 6Z', 'M5.2 7.5V9.5M4.2 8.5H6.2', 'M10.8 8H10.9M12.2 9H12.3'],
  coffee: ['M3 4.5H11V9.5A3 3 0 0 1 8 12.5H6A3 3 0 0 1 3 9.5Z', 'M11 5.5H12.5A1.5 1.5 0 0 1 12.5 8.5H11', 'M2.5 14H11.5'],
  moon: ['M11.8 10.6A5.2 5.2 0 0 1 5.4 4.2A5.2 5.2 0 1 0 11.8 10.6Z'],
  bag: ['M3.5 5.5H12.5L13.2 13.5H2.8Z', 'M5.8 5.5V4.2A2.2 2.2 0 0 1 10.2 4.2V5.5'],
  bank: ['M2 6L8 2.5L14 6Z', 'M3.5 6V12M6.5 6V12M9.5 6V12M12.5 6V12', 'M2 12.5H14'],
  cash: ['M2 4.5H14V11.5H2Z', 'M8 6.5A1.5 1.5 0 1 1 8 9.5A1.5 1.5 0 1 1 8 6.5Z', 'M4 7V9M12 7V9'],
  chart: ['M2.5 13.5H13.5', 'M4.5 13.5V8.5', 'M8 13.5V5.5', 'M11.5 13.5V3.5'],
  crown: ['M2.4 12.5H13.6L14 5.5L10.5 8.2L8 3.5L5.5 8.2L2 5.5Z'],
  star: ['M8 2.2L9.8 5.8L13.8 6.4L10.9 9.2L11.6 13.2L8 11.3L4.4 13.2L5.1 9.2L2.2 6.4L6.2 5.8Z'],
  compass: ['M8 2A6 6 0 1 1 8 14A6 6 0 1 1 8 2Z', 'M9.8 6.2L8.7 9.3L5.6 10.4L6.7 7.3Z'],
  'auto-layout': ['M6.5 2.5H9.5V5.5H6.5Z', 'M2.5 10.5H5.5V13.5H2.5Z', 'M10.5 10.5H13.5V13.5H10.5Z', 'M8 5.5V8M4 10.5V8H12V10.5'],
  shuffle: ['M2.5 4.5H5.5L10.5 11.5H13.5', 'M11.5 9.5L13.5 11.5L11.5 13.5', 'M2.5 11.5H5.5L7 9.4', 'M9 6.6L10.5 4.5H13.5', 'M11.5 2.5L13.5 4.5L11.5 6.5'],
  list: ['M5 4.5H13.5', 'M5 8H13.5', 'M5 11.5H13.5', 'M2.5 4.5H2.6', 'M2.5 8H2.6', 'M2.5 11.5H2.6'],
  center: ['M8 5.5A2.5 2.5 0 1 1 8 10.5A2.5 2.5 0 1 1 8 5.5Z', 'M8 1.8V3.6M8 12.4V14.2M1.8 8H3.6M12.4 8H14.2'],
  scroll: ['M4.5 2.5H12A1.5 1.5 0 0 1 13.5 4V12A1.5 1.5 0 0 1 12 13.5H4A1.5 1.5 0 0 1 2.5 12V4A1.5 1.5 0 0 1 4 2.5Z', 'M5.5 6H10.5M5.5 8.5H10.5M5.5 11H8.5'],
  table: ['M2.2 3H13.8V13H2.2Z', 'M2.2 6.4H13.8M2.2 9.7H13.8M6.2 3V13M10.2 3V13'],
  grid: ['M2.5 2.5H6.8V6.8H2.5Z', 'M9.2 2.5H13.5V6.8H9.2Z', 'M2.5 9.2H6.8V13.5H2.5Z', 'M9.2 9.2H13.5V13.5H9.2Z'],
  coin: ['M8 2.2A5.8 5.8 0 1 1 8 13.8A5.8 5.8 0 1 1 8 2.2Z', 'M8 4.8V11.2M6.3 6.4H9.2A1.1 1.1 0 0 1 9.2 8.6H6.8A1.1 1.1 0 0 0 6.8 10.2H9.6'],
  flask: ['M6 2.5H10', 'M6.8 2.5V6.2L3.3 12.1A1.2 1.2 0 0 0 4.3 13.8H11.7A1.2 1.2 0 0 0 12.7 12.1L9.2 6.2V2.5', 'M4.8 10.2H11.2'],
  zap: ['M9 1.8L3.5 9H8L7 14.2L12.5 7H8Z'],
  award: ['M8 2A3.8 3.8 0 1 1 8 9.6A3.8 3.8 0 1 1 8 2Z', 'M5.6 9L4.5 14L8 12.2L11.5 14L10.4 9'],
  gem: ['M4.5 3H11.5L14 6.5L8 13.5L2 6.5Z', 'M2 6.5H14M6 3L5.5 6.5L8 13.5L10.5 6.5L10 3'],
  cpu: ['M4.5 4.5H11.5V11.5H4.5Z', 'M6.5 6.5H9.5V9.5H6.5Z', 'M6 2V4.5M10 2V4.5M6 11.5V14M10 11.5V14M2 6H4.5M2 10H4.5M11.5 6H14M11.5 10H14'],
  globe: ['M8 2A6 6 0 1 1 8 14A6 6 0 1 1 8 2Z', 'M2.5 8H13.5', 'M8 2C9.8 3.8 9.8 12.2 8 14C6.2 12.2 6.2 3.8 8 2Z'],
  trophy: ['M4.5 2.5H11.5V6.2A3.5 3.5 0 0 1 8 9.7A3.5 3.5 0 0 1 4.5 6.2Z', 'M4.5 3.8H2.4V5.5A1.8 1.8 0 0 0 4.5 7.2', 'M11.5 3.8H13.6V5.5A1.8 1.8 0 0 1 11.5 7.2', 'M8 9.7V12.5', 'M5.2 13.5H10.8'],
  gift: ['M2.5 6.2H13.5V8.6H2.5Z', 'M3.5 8.6H12.5V13.8H3.5Z', 'M8 6.2V13.8', 'M8 6.2C6.4 6.2 5 5.2 5 4A1.4 1.4 0 0 1 7.6 3.5L8 4.4L8.4 3.5A1.4 1.4 0 0 1 11 4C11 5.2 9.6 6.2 8 6.2Z'],
  cart: ['M2 3H4L5.6 10.2H12.4L13.8 5.2H4.6', 'M6.2 12.8A.9.9 0 1 1 6.2 14.6A.9.9 0 1 1 6.2 12.8Z', 'M11.8 12.8A.9.9 0 1 1 11.8 14.6A.9.9 0 1 1 11.8 12.8Z'],
  utensils: ['M4.5 2.2V7.2M3.2 2.2V5.4A1.3 1.3 0 0 0 5.8 5.4V2.2M4.5 7.2V13.8', 'M11.2 2.2V13.8', 'M11.2 2.2C12.8 3.2 12.8 6.8 11.2 7.8'],
  car: ['M3 8.5L4.5 4.8H11.5L13 8.5V12.2H11.5V10.8H4.5V12.2H3Z', 'M2.2 8.5H13.8', 'M5 9.2H5.2M10.8 9.2H11'],
  brain: ['M8 3.2V13', 'M8 3.5A2.8 2.8 0 0 0 4.2 5.2A2.4 2.4 0 0 0 3.6 9.2A2.6 2.6 0 0 0 5.8 12.8H8', 'M8 3.5A2.8 2.8 0 0 1 11.8 5.2A2.4 2.4 0 0 1 12.4 9.2A2.6 2.6 0 0 1 10.2 12.8H8'],
  piggy: ['M3.5 8.2A4.5 3.6 0 1 1 12.5 8.2A4.5 3.6 0 1 1 3.5 8.2Z', 'M12.5 7.5H14V9H12.5', 'M5.5 11.5V13.4M10.5 11.5V13.4', 'M6.8 4.7L7.8 3.2L9.2 4.6'],
  feather: ['M13.2 2.8C9.8 3 6.2 6.2 4 11.5L2.8 13.5L4.8 12.2C9.5 10.2 12.8 6.8 13.2 2.8Z', 'M5.5 10.5L11.2 4.8'],
  eye: ['M1.8 8C3.5 4.8 5.6 3.5 8 3.5C10.4 3.5 12.5 4.8 14.2 8C12.5 11.2 10.4 12.5 8 12.5C5.6 12.5 3.5 11.2 1.8 8Z', 'M8 6A2 2 0 1 1 8 10A2 2 0 1 1 8 6Z'],
  'eye-off': ['M2 2L14 14', 'M4.5 5.3C3.3 6.1 2.4 7.1 1.8 8C3.5 11.2 5.6 12.5 8 12.5C9.2 12.5 10.3 12.1 11.4 11.4', 'M6.8 3.7C7.2 3.6 7.6 3.5 8 3.5C10.4 3.5 12.5 4.8 14.2 8C13.8 8.7 13.3 9.4 12.8 9.9'],
  sliders: ['M2.5 4.5H13.5', 'M5 3V6', 'M2.5 8H13.5', 'M10.5 6.5V9.5', 'M2.5 11.5H13.5', 'M6.8 10V13'],
  transfer: ['M3 5.5H12.5L10 3', 'M13 10.5H3.5L6 13'],
  fullscreen: ['M2.5 5.5V2.5H5.5', 'M10.5 2.5H13.5V5.5', 'M13.5 10.5V13.5H10.5', 'M5.5 13.5H2.5V10.5'],
  activity: ['M1.8 8H4.5L6.3 3.2L9.7 12.8L11.5 8H14.2'],
  heart: ['M8 13.5S2.5 9.8 2.5 5.8A3 3 0 0 1 8 4.2A3 3 0 0 1 13.5 5.8C13.5 9.8 8 13.5 8 13.5Z'],
  refresh: ['M3.2 5.5A5.3 5.3 0 1 1 2.8 9.2', 'M2.5 2.6L2.9 5.9L6.2 5.4'],
  briefcase: ['M2.5 5.5H13.5V13H2.5Z', 'M5.5 5.5V3.8A1 1 0 0 1 6.5 2.8H9.5A1 1 0 0 1 10.5 3.8V5.5', 'M2.5 8.8H13.5'],
  image: ['M2.5 3.2H13.5V12.8H2.5Z', 'M5.3 6.2A1 1 0 1 1 5.3 6.3', 'M3.2 11.8L6.5 8.5L9 10.8L11.2 8.8L13.5 11.8'],
  dollar: ['M8 2.2V13.8', 'M10.8 4.8C10.8 3.6 9.5 3 8 3C6.3 3 5.2 3.8 5.2 5C5.2 6.4 6.7 7 8 7.5C9.5 8 10.8 8.7 10.8 10.2C10.8 11.6 9.5 12.6 8 12.6C6.3 12.6 5.2 11.8 5.2 10.6'],
  x: ['M3.5 3.5L12.5 12.5', 'M12.5 3.5L3.5 12.5'],
  receipt: ['M3.5 2.2H12.5V13.8L10.8 12.6L9.2 13.8L8 12.6L6.8 13.8L5.2 12.6L3.5 13.8Z', 'M5.6 5.5H10.4', 'M5.6 8H10.4', 'M5.6 10.4H8.6'],
  help: ['M8 1.8A6.2 6.2 0 1 1 8 14.2A6.2 6.2 0 1 1 8 1.8Z', 'M6.1 6.1A2 2 0 1 1 9.5 7.7C8.4 8.4 8 9 8 10.1', 'M8 12.4H8.1'],
  'pie-chart': ['M8 2.2A5.8 5.8 0 1 0 13.8 8H8Z', 'M9.8 2.4A5.8 5.8 0 0 1 13.6 6.2H9.8Z'],
  film: ['M2.2 3.2H13.8V12.8H2.2Z', 'M5.2 3.2V12.8', 'M10.8 3.2V12.8', 'M2.2 6.4H5.2', 'M2.2 9.6H5.2', 'M10.8 6.4H13.8', 'M10.8 9.6H13.8'],
  bookmark: ['M4 2.5H12V13.8L8 11.2L4 13.8Z'],
  'alert-circle': ['M8 2A6 6 0 1 1 8 14A6 6 0 1 1 8 2Z', 'M8 5.2V8.6', 'M8 11.1H8.1'],
  'bar-chart': ['M2.4 13.6H13.6', 'M4.4 13.6V9.2', 'M8 13.6V6.2', 'M11.6 13.6V3.2'],
  'bar-chart-2': ['M2.4 13.6H13.6', 'M4.4 13.6V7.5', 'M8 13.6V3.2', 'M11.6 13.6V9.6'],
  calculator: ['M3.5 2H12.5A1 1 0 0 1 13.5 3V13A1 1 0 0 1 12.5 14H3.5A1 1 0 0 1 2.5 13V3A1 1 0 0 1 3.5 2Z', 'M4.8 4.4H11.2V6.4H4.8Z', 'M5.2 8.8H5.4M8 8.8H8.2M10.8 8.8H11M5.2 11.4H5.4M8 11.4H8.2M10.8 11.4H11'],
  cloud: ['M4.8 12.5H11.8A2.7 2.7 0 0 0 12.1 7.2A3.8 3.8 0 0 0 4.9 6.2A2.9 2.9 0 0 0 4.8 12.5Z'],
  'help-circle': ['M8 1.8A6.2 6.2 0 1 1 8 14.2A6.2 6.2 0 1 1 8 1.8Z', 'M6.1 6.1A2 2 0 1 1 9.5 7.7C8.4 8.4 8 9 8 10.1', 'M8 12.4H8.1'],
  link: ['M6.6 9.4L9.4 6.6', 'M8.8 10.4L7.2 12A2.6 2.6 0 0 1 3.6 8.4L5.2 6.8', 'M7.2 5.6L8.8 4A2.6 2.6 0 0 1 12.4 7.6L10.8 9.2'],
  mail: ['M2.4 3.8H13.6V12.2H2.4Z', 'M2.6 4.2L8 8.4L13.4 4.2'],
  percent: ['M12.2 3.8L3.8 12.2', 'M5 3.6A1.5 1.5 0 1 1 5 6.6A1.5 1.5 0 1 1 5 3.6Z', 'M11 9.4A1.5 1.5 0 1 1 11 12.4A1.5 1.5 0 1 1 11 9.4Z'],
  'rotate-ccw': ['M3.2 6.2A5.2 5.2 0 1 1 4.2 11.2', 'M2.6 3.2V6.6H6'],
  tag: ['M2.6 2.6H7.6L13.4 8.4L8.4 13.4L2.6 7.6Z', 'M5.6 5.6H5.8'],
  'trending-up': ['M2.2 11.4L6.2 7.4L8.8 10L13.8 4.8', 'M10.2 4.8H13.8V8.4'],
  'trending-down': ['M2.2 4.6L6.2 8.6L8.8 6L13.8 11.2', 'M10.2 11.2H13.8V7.6'],
  users: ['M5.8 3.2A2.3 2.3 0 1 1 5.8 7.8A2.3 2.3 0 1 1 5.8 3.2Z', 'M1.8 13.4C2.3 11.2 3.9 10 5.8 10C7.7 10 9.3 11.2 9.8 13.4', 'M10.8 3.8A2 2 0 0 1 10.8 7.6', 'M11.2 10.2C12.7 10.6 13.8 11.7 14.2 13.4'],
  bell: ['M8 2.2A3.6 3.6 0 0 1 11.6 5.8V9.2L13 11H3L4.4 9.2V5.8A3.6 3.6 0 0 1 8 2.2Z', 'M6.6 12.8A1.6 1.6 0 0 0 9.4 12.8'],
  info: ['M8 2A6 6 0 1 1 8 14A6 6 0 1 1 8 2Z', 'M8 7.2V11.2', 'M8 4.9H8.1'],
  filter: ['M2.4 3.2H13.6L9.4 8.2V12.4L6.6 13.6V8.2Z'],
  'dollar-sign': ['M8 2.2V13.8', 'M10.8 4.8C10.8 3.6 9.5 3 8 3C6.3 3 5.2 3.8 5.2 5C5.2 6.4 6.7 7 8 7.5C9.5 8 10.8 8.7 10.8 10.2C10.8 11.6 9.5 12.6 8 12.6C6.3 12.6 5.2 11.8 5.2 10.6'],
  'credit-card': ['M2 4.2H14V11.8H2Z', 'M2 7H14', 'M4.5 9.6H7.2'],
  expand: ['M9.5 2.5H13.5V6.5', 'M13.5 2.5L9 7', 'M6.5 13.5H2.5V9.5', 'M2.5 13.5L7 9'],
  minimize: ['M6.5 6.5H2.5V2.5', 'M6.5 6.5L2.5 2.5', 'M9.5 9.5H13.5V13.5', 'M9.5 9.5L13.5 13.5'],
  wallet: ['M2.2 4.5H13.2A1 1 0 0 1 14.2 5.5V12A1 1 0 0 1 13.2 13H2.8A1 1 0 0 1 1.8 12V5.5A1 1 0 0 1 2.2 4.5Z', 'M2.2 4.5L3.4 2.8H11.8', 'M10.5 8.8H14.2V10.6H10.5A0.9 0.9 0 0 1 10.5 8.8Z'],
  landmark: ['M8 1.8V4.2M6.8 3H9.2', 'M2.5 7L8 4L13.5 7Z', 'M4 7V12.5M8 7V12.5M12 7V12.5', 'M2 12.8H14'],
  pantry: ['M8 2.2L13.6 5.1V10.9L8 13.8L2.4 10.9V5.1L8 2.2Z', 'M2.4 5.1L8 8L13.6 5.1', 'M8 8V13.8', 'M5.2 3.65L10.8 6.55'],
  package: ['M8 2.2L13.6 5.1V10.9L8 13.8L2.4 10.9V5.1L8 2.2Z', 'M2.4 5.1L8 8L13.6 5.1', 'M8 8V13.8', 'M5.2 3.65L10.8 6.55'],
});

function buildLineIcon(name, baseAttrs) {
  const paths = LINE_ICON_PATHS[name];
  if (!paths) return null;
  return svg(
    'svg',
    baseAttrs,
    ...paths.map((d) =>
      svg('path', {
        d,
        stroke: 'currentColor',
        'stroke-width': name === 'more' ? '2.0' : '1.65',
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        fill: 'none',
      })
    )
  );
}

const MEDAL_PALETTES = Object.freeze({
  cyan: { primary: '#38BDF8', secondary: '#22D3EE', rim: '#7DD3FC', glow: 'rgba(56,189,248,0.28)' },
  amber: { primary: '#FBBF24', secondary: '#FB923C', rim: '#FDE68A', glow: 'rgba(251,191,36,0.28)' },
  gold: { primary: '#F59E0B', secondary: '#FDE047', rim: '#FEF08A', glow: 'rgba(245,158,11,0.32)' },
  emerald: { primary: '#34D399', secondary: '#10B981', rim: '#6EE7B7', glow: 'rgba(52,211,153,0.28)' },
  indigo: { primary: '#818CF8', secondary: '#A78BFA', rim: '#C4B5FD', glow: 'rgba(129,140,248,0.28)' },
  rose: { primary: '#FB7185', secondary: '#F43F5E', rim: '#FDA4AF', glow: 'rgba(251,113,133,0.28)' },
});

let _medalSeq = 0;

/**
 * Insignia / Medalla 3D volumétrica única por logro (bisel metálico, sombra y motivo escultórico).
 */
export function medalSvg(badgeId, size = 46, { unlocked = true, tone = 'cyan' } = {}) {
  const uid = ++_medalSeq;
  const pal = unlocked
    ? MEDAL_PALETTES[tone] || MEDAL_PALETTES.cyan
    : { primary: '#64748B', secondary: '#334155', rim: '#94A3B8', glow: 'transparent' };

  const attrs = {
    viewBox: '0 0 48 48',
    width: String(size),
    height: String(size),
    fill: 'none',
    class: `aegis-medal-svg aegis-medal-3d ${unlocked ? 'is-unlocked' : 'is-locked'}`,
    'data-medal-id': String(badgeId || 'default'),
    'aria-hidden': 'true',
  };

  const gFace = `mdl-f-${uid}`;
  const gRim = `mdl-r-${uid}`;
  const gGlow = `mdl-g-${uid}`;
  const defs = svg(
    'defs',
    null,
    svg(
      'linearGradient',
      { id: gFace, x1: '0', y1: '0', x2: '1', y2: '1' },
      svg('stop', { offset: '0%', 'stop-color': unlocked ? pal.rim : '#64748B' }),
      svg('stop', { offset: '55%', 'stop-color': pal.primary }),
      svg('stop', { offset: '100%', 'stop-color': pal.secondary })
    ),
    svg(
      'linearGradient',
      { id: gRim, x1: '0', y1: '0', x2: '0', y2: '1' },
      svg('stop', { offset: '0%', 'stop-color': pal.rim }),
      svg('stop', { offset: '100%', 'stop-color': pal.secondary })
    ),
    svg(
      'radialGradient',
      { id: gGlow, cx: '50%', cy: '46%', r: '52%' },
      svg('stop', { offset: '0%', 'stop-color': pal.glow }),
      svg('stop', { offset: '100%', 'stop-color': 'transparent' })
    )
  );

  const dropBase = [
    unlocked ? svg('circle', { cx: '24', cy: '24', r: '22', fill: `url(#${gGlow})` }) : null,
    svg('ellipse', { cx: '24', cy: '44', rx: '13', ry: '2.6', fill: '#020617', 'fill-opacity': unlocked ? '0.45' : '0.24' }),
  ].filter(Boolean);

  const motifGroup = (nodes) => [
    ...dropBase,
    svg(
      'g',
      { class: unlocked ? 'aegis-medal-3d-body' : '' },
      ...nodes,
      svg('path', {
        d: 'M13 13C18 9 29 9 35 13',
        stroke: '#FFFFFF',
        'stroke-width': '1.35',
        'stroke-opacity': unlocked ? '0.52' : '0.18',
        'stroke-linecap': 'round',
      })
    ),
  ];

  const rimShapes = {
    novice_operator: motifGroup([
      svg('polygon', { points: '24,6 39,15 39,35 24,44 9,35 9,15', fill: pal.secondary, opacity: '0.85', transform: 'translate(1.2 1.8)' }),
      svg('polygon', { points: '24,5 39,14 39,34 24,43 9,34 9,14', stroke: `url(#${gRim})`, 'stroke-width': '2', fill: `url(#${gFace})`, 'fill-opacity': unlocked ? '0.26' : '0.10' }),
      svg('polygon', { points: '24,12 27.6,20.4 36.5,24 27.6,27.6 24,36 20.4,27.6 11.5,24 20.4,20.4', fill: `url(#${gFace})`, stroke: '#FFFFFF', 'stroke-opacity': '0.75', 'stroke-width': '1.2', 'stroke-linejoin': 'round' }),
      svg('circle', { cx: '24', cy: '24', r: '3.4', fill: '#FFFFFF', 'fill-opacity': unlocked ? '0.94' : '0.42' }),
    ]),
    streak_spark: motifGroup([
      svg('circle', { cx: '25.2', cy: '25.6', r: '18', fill: pal.secondary, opacity: '0.7' }),
      svg('circle', { cx: '24', cy: '24', r: '18', stroke: `url(#${gRim})`, 'stroke-width': '2', fill: `url(#${gFace})`, 'fill-opacity': unlocked ? '0.25' : '0.10' }),
      svg('path', { d: 'M24 10C29 15.5 32 19.6 32 24.6C32 29.6 28.5 33 24 33C19.5 33 16 29.6 16 24.6C16 21 18 18 20.8 15.8C21.2 18.6 22.8 19.6 23.4 17.2C24 14.8 24 12.6 24 10Z', fill: `url(#${gFace})`, stroke: '#FFFFFF', 'stroke-opacity': '0.72', 'stroke-width': '1.2' }),
      svg('path', { d: 'M24 21.5C26 23.6 27 25.4 27 27C27 28.8 25.6 30.2 24 30.2C22.4 30.2 21 28.8 21 27C21 25 22.4 23.2 24 21.5Z', fill: '#FEF3C7' }),
    ]),
    streak_iron: motifGroup([
      svg('path', { d: 'M24 6L39 11.5V23.5C39 33.2 32.5 40.2 24 44C15.5 40.2 9 33.2 9 23.5V11.5L24 6Z', fill: pal.secondary, opacity: '0.78', transform: 'translate(1.2 1.6)' }),
      svg('path', { d: 'M24 5L39 10.5V22.5C39 32.2 32.5 39.2 24 43C15.5 39.2 9 32.2 9 22.5V10.5L24 5Z', stroke: `url(#${gRim})`, 'stroke-width': '2', fill: `url(#${gFace})`, 'fill-opacity': unlocked ? '0.28' : '0.10' }),
      svg('polygon', { points: '24,13 30,21 26.8,21 30,29 24,34 18,29 21.2,21 18,21', fill: '#FFFFFF', 'fill-opacity': unlocked ? '0.88' : '0.35' }),
    ]),
    streak_phoenix: motifGroup([
      svg('polygon', { points: '24,5 38,11 43,24 38,37 24,43 10,37 5,24 10,11', fill: pal.secondary, opacity: '0.8', transform: 'translate(1.2 1.6)' }),
      svg('polygon', { points: '24,5 38,11 43,24 38,37 24,43 10,37 5,24 10,11', stroke: `url(#${gRim})`, 'stroke-width': '2', fill: `url(#${gFace})`, 'fill-opacity': unlocked ? '0.28' : '0.10' }),
      svg('path', { d: 'M14 29C16 20 20 15 24 12C28 15 32 20 34 29L24 35Z', fill: `url(#${gFace})`, stroke: '#FFFBEB', 'stroke-width': '1.3', 'stroke-linejoin': 'round' }),
      svg('circle', { cx: '24', cy: '23', r: '3.6', fill: '#FEF08A' }),
    ]),
    streak_eternal: motifGroup([
      svg('circle', { cx: '25.2', cy: '25.6', r: '18.5', fill: pal.secondary, opacity: '0.82' }),
      svg('circle', { cx: '24', cy: '24', r: '18.5', stroke: '#FEF08A', 'stroke-width': '2.1', fill: `url(#${gFace})`, 'fill-opacity': unlocked ? '0.32' : '0.10' }),
      svg('path', { d: 'M15 16H33L24 24L33 32H15L24 24Z', fill: '#FFFBEB', 'fill-opacity': unlocked ? '0.9' : '0.35', stroke: pal.rim, 'stroke-width': '1.2', 'stroke-linejoin': 'round' }),
    ]),
    tree_pioneer: motifGroup([
      svg('circle', { cx: '25.2', cy: '25.6', r: '18', fill: pal.secondary, opacity: '0.75' }),
      svg('circle', { cx: '24', cy: '24', r: '18', stroke: `url(#${gRim})`, 'stroke-width': '2', fill: `url(#${gFace})`, 'fill-opacity': unlocked ? '0.26' : '0.10' }),
      svg('polygon', { points: '24,10 27.5,20.5 38,24 27.5,27.5 24,38 20.5,27.5 10,24 20.5,20.5', stroke: '#FFFFFF', 'stroke-opacity': '0.8', 'stroke-width': '1.2', fill: `url(#${gFace})` }),
      svg('circle', { cx: '24', cy: '24', r: '3.2', fill: '#FFFFFF' }),
    ]),
    tree_architect: motifGroup([
      svg('polygon', { points: '24,4 33,9 41,14 41,34 33,39 24,44 15,39 7,34 7,14 15,9', fill: pal.secondary, opacity: '0.82', transform: 'translate(1.2 1.6)' }),
      svg('polygon', { points: '24,4 33,9 41,14 41,34 33,39 24,44 15,39 7,34 7,14 15,9', stroke: `url(#${gRim})`, 'stroke-width': '2', fill: `url(#${gFace})`, 'fill-opacity': unlocked ? '0.28' : '0.10' }),
      svg('path', { d: 'M13 31L16 17L24 23L32 17L35 31H13Z', fill: `url(#${gFace})`, stroke: '#FFFFFF', 'stroke-width': '1.3', 'stroke-linejoin': 'round' }),
      svg('circle', { cx: '24', cy: '13', r: '2.5', fill: '#FEF9C3' }),
    ]),
    tree_sovereign: motifGroup([
      svg('polygon', { points: '24,4 40,12 43,28 32,42 16,42 5,28 8,12', fill: pal.secondary, opacity: '0.84', transform: 'translate(1.2 1.6)' }),
      svg('polygon', { points: '24,4 40,12 43,28 32,42 16,42 5,28 8,12', stroke: '#FEF08A', 'stroke-width': '2', fill: `url(#${gFace})`, 'fill-opacity': unlocked ? '0.32' : '0.10' }),
      svg('polygon', { points: '24,11 35,20 31,34 17,34 13,20', fill: `url(#${gFace})`, stroke: '#FFFBEB', 'stroke-width': '1.4', 'stroke-linejoin': 'round' }),
      svg('circle', { cx: '24', cy: '24', r: '3.6', fill: '#FFFFFF' }),
    ]),
    task_finisher: motifGroup([
      svg('path', { d: 'M12 8H36L41 24L36 40H12L7 24L12 8Z', fill: pal.secondary, opacity: '0.78', transform: 'translate(1.2 1.6)' }),
      svg('path', { d: 'M12 8H36L41 24L36 40H12L7 24L12 8Z', stroke: `url(#${gRim})`, 'stroke-width': '2', fill: `url(#${gFace})`, 'fill-opacity': unlocked ? '0.26' : '0.10' }),
      svg('path', { d: 'M15.5 24.5L21 30L33.5 17.5', stroke: '#FFFFFF', 'stroke-width': '3.5', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }),
    ]),
    task_master: motifGroup([
      svg('polygon', { points: '24,5 38,11 42,24 38,37 24,43 10,37 6,24 10,11', fill: pal.secondary, opacity: '0.8', transform: 'translate(1.2 1.6)' }),
      svg('polygon', { points: '24,5 38,11 42,24 38,37 24,43 10,37 6,24 10,11', stroke: `url(#${gRim})`, 'stroke-width': '2', fill: `url(#${gFace})`, 'fill-opacity': unlocked ? '0.28' : '0.10' }),
      svg('path', { d: 'M26 11L15 26H23L21 37L33 21H25L26 11Z', fill: '#FFFFFF', stroke: pal.rim, 'stroke-width': '1', 'stroke-linejoin': 'round' }),
    ]),
    task_titan: motifGroup([
      svg('polygon', { points: '24,5 40,14 40,34 24,43 8,34 8,14', fill: pal.secondary, opacity: '0.82', transform: 'translate(1.2 1.6)' }),
      svg('polygon', { points: '24,5 40,14 40,34 24,43 8,34 8,14', stroke: '#BAE6FD', 'stroke-width': '2', fill: `url(#${gFace})`, 'fill-opacity': unlocked ? '0.30' : '0.10' }),
      svg('polygon', { points: '24,11 34,27 28,27 31,37 17,22 23,22', fill: '#FFFFFF' }),
    ]),
    habit_devotee: motifGroup([
      svg('circle', { cx: '25.2', cy: '25.6', r: '18', fill: pal.secondary, opacity: '0.78' }),
      svg('circle', { cx: '24', cy: '24', r: '18', stroke: `url(#${gRim})`, 'stroke-width': '2', fill: `url(#${gFace})`, 'fill-opacity': unlocked ? '0.28' : '0.10' }),
      svg('path', { d: 'M24 12A12 12 0 1 1 13.6 30', stroke: '#FFFFFF', 'stroke-width': '2.6', 'stroke-linecap': 'round' }),
      svg('path', { d: 'M18.5 24.5L22.5 28.5L30.5 20', stroke: '#D1FAE5', 'stroke-width': '2.6', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }),
    ]),
    study_scholar: motifGroup([
      svg('rect', { x: '9.2', y: '9.6', width: '32', height: '32', rx: '9', fill: pal.secondary, opacity: '0.78' }),
      svg('rect', { x: '8', y: '8', width: '32', height: '32', rx: '9', stroke: `url(#${gRim})`, 'stroke-width': '2', fill: `url(#${gFace})`, 'fill-opacity': unlocked ? '0.28' : '0.10' }),
      svg('polygon', { points: '24,14 37,20.5 24,27 11,20.5', fill: '#FFFFFF', 'fill-opacity': unlocked ? '0.92' : '0.4' }),
      svg('path', { d: 'M16 25V31C16 33.5 19.6 35.5 24 35.5C28.4 35.5 32 33.5 32 31V25', stroke: '#E0E7FF', 'stroke-width': '1.8', 'stroke-linecap': 'round' }),
    ]),
    finance_positive: motifGroup([
      svg('circle', { cx: '25.2', cy: '25.6', r: '18', fill: pal.secondary, opacity: '0.78' }),
      svg('circle', { cx: '24', cy: '24', r: '18', stroke: `url(#${gRim})`, 'stroke-width': '2', fill: `url(#${gFace})`, 'fill-opacity': unlocked ? '0.26' : '0.10' }),
      svg('path', { d: 'M14 31L20 24L25 27L34 15', stroke: '#FFFFFF', 'stroke-width': '2.8', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }),
      svg('polygon', { points: '35,13 35,20 29,15', fill: '#FEF08A' }),
    ]),
    finance_tx_tracker: motifGroup([
      svg('rect', { x: '9.2', y: '9.6', width: '32', height: '32', rx: '10', fill: pal.secondary, opacity: '0.78' }),
      svg('rect', { x: '8', y: '8', width: '32', height: '32', rx: '10', stroke: `url(#${gRim})`, 'stroke-width': '2', fill: `url(#${gFace})`, 'fill-opacity': unlocked ? '0.26' : '0.10' }),
      svg('rect', { x: '15', y: '25', width: '4', height: '9', rx: '1.4', fill: '#BAE6FD' }),
      svg('rect', { x: '22', y: '20', width: '4', height: '14', rx: '1.4', fill: '#FFFFFF' }),
      svg('rect', { x: '29', y: '14', width: '4', height: '20', rx: '1.4', fill: '#6EE7B7' }),
    ]),
    finance_saver: motifGroup([
      svg('polygon', { points: '15,8 33,8 42,19 24,41 6,19', fill: pal.secondary, opacity: '0.78', transform: 'translate(1.2 1.6)' }),
      svg('polygon', { points: '15,8 33,8 42,19 24,41 6,19', stroke: `url(#${gRim})`, 'stroke-width': '2', fill: `url(#${gFace})`, 'fill-opacity': unlocked ? '0.28' : '0.10', 'stroke-linejoin': 'round' }),
      svg('path', { d: 'M6 19H42M15 8L19 19L24 41L29 19L33 8', stroke: '#FFFFFF', 'stroke-opacity': '0.68', 'stroke-width': '1.3', 'stroke-linejoin': 'round' }),
    ]),
    finance_fortress: motifGroup([
      svg('path', { d: 'M24 5L39 10.5V23.5C39 33 32.5 39.5 24 43C15.5 39.5 9 33 9 23.5V10.5Z', fill: pal.secondary, opacity: '0.82', transform: 'translate(1.2 1.6)' }),
      svg('path', { d: 'M24 5L39 10.5V23.5C39 33 32.5 39.5 24 43C15.5 39.5 9 33 9 23.5V10.5Z', stroke: '#FEF08A', 'stroke-width': '2', fill: `url(#${gFace})`, 'fill-opacity': unlocked ? '0.32' : '0.10' }),
      svg('rect', { x: '17', y: '20', width: '14', height: '11', rx: '2.5', fill: '#FFFBEB', stroke: pal.secondary, 'stroke-width': '1.2' }),
      svg('path', { d: 'M20 20V16.5C20 14.3 21.8 12.5 24 12.5C26.2 12.5 28 14.3 28 16.5V20', stroke: '#FFFBEB', 'stroke-width': '2.2' }),
    ]),
    codex_scribe: motifGroup([
      svg('rect', { x: '9.2', y: '9.6', width: '32', height: '32', rx: '10', fill: pal.secondary, opacity: '0.78' }),
      svg('rect', { x: '8', y: '8', width: '32', height: '32', rx: '10', stroke: `url(#${gRim})`, 'stroke-width': '2', fill: `url(#${gFace})`, 'fill-opacity': unlocked ? '0.26' : '0.10' }),
      svg('path', { d: 'M13 15.5C17 14 21 14.5 24 17C27 14.5 31 14 35 15.5V33C31 31.5 27 32 24 34.5C21 32 17 31.5 13 33V15.5Z', fill: '#FFFFFF', 'fill-opacity': unlocked ? '0.28' : '0.12', stroke: '#FFFFFF', 'stroke-width': '1.5', 'stroke-linejoin': 'round' }),
    ]),
    codex_archivist: motifGroup([
      svg('circle', { cx: '25.2', cy: '25.6', r: '18', fill: pal.secondary, opacity: '0.78' }),
      svg('circle', { cx: '24', cy: '24', r: '18', stroke: `url(#${gRim})`, 'stroke-width': '2', fill: `url(#${gFace})`, 'fill-opacity': unlocked ? '0.28' : '0.10' }),
      svg('path', { d: 'M14 26L19 15L24 21L29 15L34 26L24 35Z', fill: '#FFFFFF', 'fill-opacity': unlocked ? '0.36' : '0.14', stroke: '#FFFFFF', 'stroke-width': '1.5', 'stroke-linejoin': 'round' }),
      svg('circle', { cx: '24', cy: '25', r: '3.6', fill: '#FFFFFF' }),
    ]),
    apex_polymath: motifGroup([
      svg('polygon', { points: '17,7 31,7 41,17 41,31 31,41 17,41 7,31 7,17', fill: pal.secondary, opacity: '0.84', transform: 'translate(1.2 1.6)' }),
      svg('polygon', { points: '17,7 31,7 41,17 41,31 31,41 17,41 7,31 7,17', stroke: '#7DD3FC', 'stroke-width': '2', fill: `url(#${gFace})`, 'fill-opacity': unlocked ? '0.32' : '0.10' }),
      svg('polygon', { points: '24,11 34,33 24,28 14,33', fill: '#FFFFFF', stroke: '#E0F2FE', 'stroke-width': '1.2', 'stroke-linejoin': 'round' }),
      svg('circle', { cx: '24', cy: '24', r: '3.4', fill: '#38BDF8', stroke: '#FFFFFF', 'stroke-width': '1.1' }),
    ]),
  };

  const shapes = rimShapes[badgeId] || rimShapes.novice_operator;
  return svg('svg', attrs, defs, ...shapes);
}

const THEME_ICON_PALETTES = {
  victorian: { motif: 'victorian', isLight: false, pri: '#D4AF37', sec: '#9F1239', acc: '#FDE68A', surf: '#251C16', rim: '#F5E6C8', plateBot: '#130D09', plateInk: '#0F172A', shadowFill: '#020617', shadowOp: '0.42' },
  synthwave: { motif: 'synthwave', isLight: false, pri: '#00F0FF', sec: '#FF2E93', acc: '#FDE047', surf: '#1B0D36', rim: '#67E8F9', plateBot: '#0E0622', plateInk: '#0F172A', shadowFill: '#020617', shadowOp: '0.42' },
  toolnova: { motif: 'toolnova', isLight: false, pri: '#38BDF8', sec: '#EF4444', acc: '#34D399', surf: '#080E1E', rim: '#93C5FD', plateBot: '#040712', plateInk: '#0A1224', shadowFill: '#020617', shadowOp: '0.44' },
  nexora: { motif: 'nexora', isLight: false, pri: '#38BDF8', sec: '#22D3EE', acc: '#BAE6FD', surf: '#0A1328', rim: '#E0F2FE', plateBot: '#050B18', plateInk: '#09152E', shadowFill: '#020617', shadowOp: '0.42' },
  sepia: { motif: 'sepia', isLight: true, pri: '#B45309', sec: '#9A3412', acc: '#D97706', surf: '#FFF8EB', rim: '#92400E', plateBot: '#EBDAC1', plateInk: '#78350F', shadowFill: '#451A03', shadowOp: '0.14' },
  daylight: { motif: 'daylight', isLight: true, pri: '#0284C7', sec: '#2563EB', acc: '#0D9488', surf: '#FFFFFF', rim: '#0369A1', plateBot: '#DCE8F5', plateInk: '#1E3A8A', shadowFill: '#0F172A', shadowOp: '0.13' },
  'slate-hybrid': { motif: 'aero', isLight: true, pri: '#0284C7', sec: '#1D4ED8', acc: '#0EA5E9', surf: '#F8FBFF', rim: '#0F2E5A', plateBot: '#CFE1F4', plateInk: '#1E3A5F', shadowFill: '#0F233F', shadowOp: '0.16' },
  'arctic-frost': { motif: 'aero', isLight: true, pri: '#0284C7', sec: '#0369A1', acc: '#38BDF8', surf: '#F4F9FF', rim: '#0F2E5A', plateBot: '#C7DCF0', plateInk: '#163554', shadowFill: '#0F233F', shadowOp: '0.15' },
  'sand-mauve': { motif: 'sepia', isLight: true, pri: '#7E5782', sec: '#5B425E', acc: '#B45309', surf: '#FBF7FA', rim: '#4C354F', plateBot: '#E6D9E4', plateInk: '#4A364D', shadowFill: '#2E1E30', shadowOp: '0.14' },
  aurora: { motif: 'aurora', isLight: false, pri: '#F43F5E', sec: '#FB7185', acc: '#FBBF24', surf: '#1F0910', rim: '#FFE4E6', plateBot: '#100409', plateInk: '#18070E', shadowFill: '#020617', shadowOp: '0.42' },
  'noir-violet': { motif: 'violet', isLight: false, pri: '#A855F7', sec: '#6366F1', acc: '#E879F9', surf: '#161124', rim: '#F3E8FF', plateBot: '#0C0818', plateInk: '#130D24', shadowFill: '#020617', shadowOp: '0.42' },
  'forest-dark': { motif: 'forest', isLight: false, pri: '#10B981', sec: '#059669', acc: '#6EE7B7', surf: '#0F241B', rim: '#D1FAE5', plateBot: '#06150E', plateInk: '#0A1E15', shadowFill: '#020617', shadowOp: '0.42' },
  'mint-sage': { motif: 'forest', isLight: true, pri: '#059669', sec: '#0D9488', acc: '#10B981', surf: '#F3FCF8', rim: '#065F46', plateBot: '#CDECE0', plateInk: '#064E3B', shadowFill: '#064E3B', shadowOp: '0.14' },
  'obsidian-gold': { motif: 'gold', isLight: false, pri: '#EAB308', sec: '#CA8A04', acc: '#FEF08A', surf: '#171717', rim: '#FEF9C3', plateBot: '#0A0A0A', plateInk: '#171717', shadowFill: '#020617', shadowOp: '0.42' },
  'sao-aincrad': { motif: 'sao', isLight: false, pri: '#38E8FF', sec: '#FFB020', acc: '#2EE6A6', surf: '#101D30', rim: '#E2F1FF', plateBot: '#08101C', plateInk: '#0B1626', shadowFill: '#020617', shadowOp: '0.44' },
};

export function resolveActiveThemeIconStyle() {
  let raw = '';
  let bodyLight = false;
  if (typeof document !== 'undefined' && document.body) {
    raw = String(document.body.dataset?.theme || '').trim();
    if (!raw) {
      const m = String(document.body.className || '').match(/\btheme-[a-z0-9-]+/i);
      if (m) raw = m[0];
    }
    bodyLight = document.body.classList.contains('theme-light');
  }
  const key = raw.replace(/^theme-/, '').toLowerCase();
  if (THEME_ICON_PALETTES[key]) return THEME_ICON_PALETTES[key];
  if (bodyLight) {
    return { motif: 'daylight', isLight: true, pri: '#0284C7', sec: '#2563EB', acc: '#0D9488', surf: '#FFFFFF', rim: '#0F2E5A', plateBot: '#DCE8F5', plateInk: '#1E3A8A', shadowFill: '#0F172A', shadowOp: '0.13' };
  }
  return { motif: 'modern', isLight: false, pri: '#38BDF8', sec: '#6366F1', acc: '#10B981', surf: '#0F172A', rim: '#E0F2FE', plateBot: '#060B14', plateInk: '#0F172A', shadowFill: '#020617', shadowOp: '0.40' };
}

function buildThemeIconOrnament(th, box = 64) {
  const m = th?.motif || 'modern';
  if (m === 'victorian') {
    const cx = box * 0.5;
    const r = box * 0.44;
    return svg(
      'g',
      { class: 'ico3d-theme-ornament', opacity: '0.88' },
      svg('circle', { cx: String(cx), cy: String(cx), r: String(r), stroke: th.pri, 'stroke-width': '1.2', 'stroke-dasharray': '3 2.5', fill: 'none' }),
      svg('polygon', { points: `${cx},3 ${cx + 2.5},6 ${cx},9 ${cx - 2.5},6`, fill: th.pri }),
      svg('polygon', { points: `${cx},${box - 9} ${cx + 2.5},${box - 6} ${cx},${box - 3} ${cx - 2.5},${box - 6}`, fill: th.pri })
    );
  }
  if (m === 'synthwave') {
    const pad = 4;
    const k = box - pad;
    const c = 11;
    return svg(
      'g',
      { class: 'ico3d-theme-ornament', opacity: '0.78' },
      svg('polygon', {
        points: `${pad},${c} ${c},${pad} ${k - (c - pad)},${pad} ${k},${c} ${k},${k - (c - pad)} ${k - (c - pad)},${k} ${c},${k} ${pad},${k - (c - pad)}`,
        stroke: th.sec,
        'stroke-width': '1.2',
        fill: 'none',
      })
    );
  }
  if (m === 'toolnova') {
    const b = box - 4;
    return svg(
      'g',
      { class: 'ico3d-theme-ornament', opacity: '0.88' },
      svg('path', { d: 'M4,13V4H13', stroke: th.pri, 'stroke-width': '1.6', fill: 'none' }),
      svg('path', { d: `M${b - 9},4H${b}V13`, stroke: th.sec, 'stroke-width': '1.6', fill: 'none' }),
      svg('path', { d: `M4,${b - 9}V${b}H13`, stroke: th.sec, 'stroke-width': '1.6', fill: 'none' }),
      svg('path', { d: `M${b - 9},${b}H${b}V${b - 9}`, stroke: th.pri, 'stroke-width': '1.6', fill: 'none' })
    );
  }
  if (m === 'nexora') {
    const r = box * 0.45;
    return svg(
      'g',
      { class: 'ico3d-theme-ornament', opacity: '0.72' },
      svg('path', { d: `M${box * 0.22},${box * 0.16} A${r},${r} 0 0 1 ${box * 0.78},${box * 0.16}`, stroke: '#7DD3FC', 'stroke-width': '1.8', 'stroke-linecap': 'round', fill: 'none' })
    );
  }
  if (m === 'sepia' || m === 'daylight') {
    const off = 4.5;
    return svg('rect', { x: String(off), y: String(off), width: String(box - off * 2), height: String(box - off * 2), rx: m === 'sepia' ? '4' : '12', stroke: th.pri, 'stroke-opacity': '0.38', 'stroke-width': '1.1', 'stroke-dasharray': m === 'sepia' ? '4 2' : 'none', fill: 'none' });
  }
  if (m === 'sao') {
    const cx = box * 0.5;
    const r = box * 0.45;
    return svg(
      'g',
      { class: 'ico3d-theme-ornament ico3d-orbit-spin', style: `transform-origin: ${cx}px ${cx}px; transform-box: fill-box;`, opacity: '0.86' },
      svg('circle', { cx: String(cx), cy: String(cx), r: String(r), stroke: th.pri, 'stroke-width': '1.2', 'stroke-dasharray': '14 8 4 8', fill: 'none' }),
      svg('circle', { cx: String(cx), cy: String(cx), r: String(r - 3.5), stroke: th.sec, 'stroke-width': '0.9', 'stroke-dasharray': '6 16', fill: 'none' })
    );
  }
  if (m === 'aero') {
    return svg('path', { d: `M12,9 H${box - 12} Q${box * 0.5},16 12,9 Z`, fill: '#FFFFFF', 'fill-opacity': '0.28' });
  }
  return null;
}

/**
 * Ícono 3D isométrico compacto para cambiar la estructura (Bento / Dock / Clásica).
 */
export function layout3dIconSvg(layoutId = 'bento', size = 20) {
  const uid = ++_hub3dSeq;
  const s = String(size);
  const mode = String(layoutId || 'bento').toLowerCase();
  const th = resolveActiveThemeIconStyle();
  const base = {
    width: s,
    height: s,
    viewBox: '0 0 28 28',
    fill: 'none',
    class: `aegis-layout-3d-ico aegis-layout-3d-${mode}`,
    'aria-hidden': 'true',
  };
  const lgId = `l3d-${mode}-${uid}`;
  const defs = svg(
    'defs',
    null,
    svg('linearGradient', { id: lgId, x1: '0', y1: '0', x2: '1', y2: '1' }, svg('stop', { offset: '0%', 'stop-color': th.pri }), svg('stop', { offset: '100%', 'stop-color': th.sec }))
  );
  if (mode === 'director') {
    return svg(
      'svg',
      base,
      defs,
      svg('rect', { x: '3', y: '4', width: '22', height: '20', rx: '5', fill: th.surf, stroke: th.pri, 'stroke-width': '1.4' }),
      svg('ellipse', { cx: '14', cy: '14', rx: '8.5', ry: '4.2', stroke: th.rim, 'stroke-width': '1.1', 'stroke-opacity': '0.8', transform: 'rotate(-18 14 14)' }),
      svg('circle', { cx: '14', cy: '14', r: '3.6', fill: `url(#${lgId})` }),
      svg('circle', { cx: '7.5', cy: '9', r: '1.5', fill: th.rim }),
      svg('circle', { cx: '20.5', cy: '9', r: '1.5', fill: th.sec }),
      svg('circle', { cx: '7.5', cy: '19', r: '1.5', fill: th.pri }),
      svg('circle', { cx: '20.5', cy: '19', r: '1.5', fill: th.rim })
    );
  }
  if (mode === 'dock') {
    return svg(
      'svg',
      base,
      defs,
      svg('rect', { x: '3', y: '4', width: '22', height: '20', rx: '5', fill: th.surf, stroke: th.pri, 'stroke-width': '1.4' }),
      svg('rect', { x: '5.5', y: '7', width: '4', height: '14', rx: '2', fill: `url(#${lgId})` }),
      svg('rect', { x: '11.5', y: '7', width: '11', height: '3.2', rx: '1.5', fill: th.rim, 'fill-opacity': '0.85' }),
      svg('rect', { x: '11.5', y: '12', width: '11', height: '9', rx: '2.2', fill: th.pri, 'fill-opacity': '0.28', stroke: th.rim, 'stroke-width': '0.9' })
    );
  }
  if (mode === 'standard') {
    return svg(
      'svg',
      base,
      defs,
      svg('rect', { x: '3', y: '4', width: '22', height: '20', rx: '4', fill: th.surf, stroke: th.pri, 'stroke-width': '1.4' }),
      svg('rect', { x: '4.5', y: '5.5', width: '6', height: '17', rx: '2', fill: `url(#${lgId})` }),
      svg('rect', { x: '12.5', y: '6.5', width: '10', height: '6.5', rx: '1.5', fill: th.rim, 'fill-opacity': '0.24', stroke: th.rim, 'stroke-width': '0.9' }),
      svg('rect', { x: '12.5', y: '15', width: '10', height: '6.5', rx: '1.5', fill: th.pri, 'fill-opacity': '0.32' })
    );
  }
  // Bento grid 3D
  return svg(
    'svg',
    base,
    defs,
    svg('rect', { x: '3', y: '4', width: '22', height: '20', rx: '5', fill: th.surf, stroke: th.pri, 'stroke-width': '1.4' }),
    svg('rect', { x: '5.5', y: '6.5', width: '8', height: '7', rx: '2', fill: `url(#${lgId})` }),
    svg('rect', { x: '15', y: '6.5', width: '7.5', height: '7', rx: '2', fill: th.rim, 'fill-opacity': '0.34', stroke: th.pri, 'stroke-width': '0.9' }),
    svg('rect', { x: '5.5', y: '15', width: '17', height: '6.5', rx: '2', fill: th.pri, 'fill-opacity': '0.28', stroke: th.rim, 'stroke-width': '0.9' })
  );
}

let _hub3dSeq = 0;
/**
 * Renderiza un ícono 3D isométrico/volumétrico multicapa SVG adaptado por módulo Y por tema activo.
 */
export function hub3dIconSvg(appId, size = 56) {
  const uid = ++_hub3dSeq;
  const s = String(size);
  const idClean = String(appId || 'custom').toLowerCase();
  const th = resolveActiveThemeIconStyle();
  const baseAttrs = {
    width: s,
    height: s,
    viewBox: '0 0 64 64',
    fill: 'none',
    class: `hub-3d-svg hub-3d-${idClean} hub-3d-motif-${th.motif}`,
    'aria-hidden': 'true',
  };

  const makeGrad = (suffix, x1, y1, x2, y2, c1, c2, c3 = null) =>
    svg(
      'linearGradient',
      { id: `h3d-${idClean}-${suffix}-${uid}`, x1: String(x1), y1: String(y1), x2: String(x2), y2: String(y2) },
      svg('stop', { offset: '0%', 'stop-color': c1 }),
      c3 ? svg('stop', { offset: '52%', 'stop-color': c3 }) : null,
      svg('stop', { offset: '100%', 'stop-color': c2 })
    );

  const makeRadial = (suffix, cx, cy, r, c1, c2) =>
    svg(
      'radialGradient',
      { id: `h3d-${idClean}-${suffix}-${uid}`, cx: String(cx), cy: String(cy), r: String(r) },
      svg('stop', { offset: '0%', 'stop-color': c1 }),
      svg('stop', { offset: '100%', 'stop-color': c2 })
    );

  // 0. Apex Core [O-8]: Reactor Octogonal O-8 con 8 orbitales de valencia y núcleo cristalino
  if (idClean === 'entertainment' || idClean === 'media') {
    const gScr = `h3d-${idClean}-scr-${uid}`;
    const gPlay = `h3d-${idClean}-pl-${uid}`;
    const gRim = `h3d-${idClean}-rm-${uid}`;
    return svg(
      'svg',
      baseAttrs,
      svg(
        'defs',
        null,
        makeGrad('scr', 0, 0, 1, 1, '#C084FC', '#4F46E5', '#7C3AED'),
        makeGrad('pl', 0, 0, 1, 1, '#FEF08A', '#F472B6', '#FBBF24'),
        makeGrad('rm', 0, 0, 1, 1, '#F5D0FE', '#818CF8')
      ),
      svg('ellipse', { cx: '32', cy: '53', rx: '20', ry: '5', fill: '#A855F7', 'fill-opacity': '0.24' }),
      svg('rect', { x: '11', y: '16', width: '42', height: '31', rx: '8', fill: `url(#${gScr})`, stroke: `url(#${gRim})`, 'stroke-width': '1.8' }),
      svg('rect', { x: '15', y: '20', width: '34', height: '23', rx: '5', fill: '#0F172A', 'fill-opacity': '0.42' }),
      svg('polygon', { points: '28,25 41,31.5 28,38', fill: `url(#${gPlay})` }),
      svg('circle', { cx: '17', cy: '12', r: '2.2', fill: '#FDE047' }),
      svg('circle', { cx: '49', cy: '13', r: '1.8', fill: '#38BDF8' }),
      svg('path', { d: 'M18 16L22 11M27 16L31 11M36 16L40 11', stroke: '#E9D5FF', 'stroke-width': '2', 'stroke-linecap': 'round' })
    );
  }

  if (idClean === 'apex' || idClean === 'hub' || idClean === 'o8') {
    const gGlow = `h3d-apex-gl-${uid}`;
    const gBody = `h3d-apex-bd-${uid}`;
    const gCore = `h3d-apex-cr-${uid}`;
    const gPeak = `h3d-apex-pk-${uid}`;
    const valence = Array.from({ length: 8 }, (_, idx) => {
      const ang = (idx / 8) * Math.PI * 2;
      const vx = (32 + Math.cos(ang) * 20).toFixed(1);
      const vy = (31 + Math.sin(ang) * 12).toFixed(1);
      return svg('circle', { cx: vx, cy: vy, r: idx % 2 === 0 ? '2.1' : '1.6', fill: idx % 2 === 0 ? th.pri : th.acc });
    });
    return svg(
      'svg',
      baseAttrs,
      svg(
        'defs',
        null,
        makeRadial('gl', '50%', '50%', '50%', `${th.pri}55`, `${th.pri}00`),
        makeGrad('bd', 0, 0, 1, 1, th.surf, th.plateBot || '#060B14', th.surf),
        makeGrad('cr', 0, 0, 1, 1, th.rim, th.pri, th.sec),
        makeGrad('pk', 0, 0, 1, 1, '#FFFFFF', th.rim, th.pri)
      ),
      buildThemeIconOrnament(th, 64),
      svg('circle', { cx: '32', cy: '31', r: '26', class: 'ico3d-layer hub-3d-anim-pulse', fill: `url(#${gGlow})` }),
      svg('ellipse', { cx: '32', cy: '57', rx: '20', ry: '4', fill: th.shadowFill || '#020617', 'fill-opacity': th.shadowOp || '0.40' }),
      svg('polygon', { points: '22,9 42,9 54,21 54,41 42,53 22,53 10,41 10,21', fill: `url(#${gBody})`, stroke: th.pri, 'stroke-width': '1.6' }),
      svg('polygon', { points: '24,13 40,13 50,23 50,39 40,49 24,49 14,39 14,23', fill: th.isLight ? th.plateBot : '#0F172A', 'fill-opacity': th.isLight ? '0.62' : '0.55', stroke: th.rim, 'stroke-opacity': '0.35', 'stroke-width': '1' }),
      svg(
        'g',
        { class: 'ico3d-layer hub-3d-anim-spin', style: 'transform-origin: 32px 31px; transform-box: fill-box;' },
        svg('ellipse', { cx: '32', cy: '31', rx: '20', ry: '12', stroke: th.pri, 'stroke-width': '1.2', 'stroke-opacity': '0.78', fill: 'none' }),
        svg('ellipse', { cx: '32', cy: '31', rx: '12', ry: '20', transform: 'rotate(35 32 31)', stroke: th.sec, 'stroke-width': '1', 'stroke-opacity': '0.62', fill: 'none' }),
        ...valence
      ),
      svg('circle', { cx: '32', cy: '31', r: '8', fill: `url(#${gCore})`, stroke: th.rim, 'stroke-width': '1.3' }),
      svg(
        'g',
        { class: 'ico3d-layer hub-3d-anim-float' },
        svg('polygon', { points: '32,14 43,39 32,34 21,39', fill: `url(#${gPeak})`, stroke: '#FFFFFF', 'stroke-width': '1' }),
        svg('polygon', { points: '32,14 32,34 43,39', fill: th.pri, 'fill-opacity': '0.45' })
      )
    );
  }

  // 1. Desarrollo Personal: Prisma de Energía 3D con Pilares Holográficos Pulsantes y Órbita Cinética
  if (idClean === 'growth') {
    const gGlow = `h3d-growth-gl-${uid}`;
    const gBase = `h3d-growth-bs-${uid}`;
    const gPillar1 = `h3d-growth-s1-${uid}`;
    const gPillar2 = `h3d-growth-s2-${uid}`;
    const gCrystal = `h3d-growth-ar-${uid}`;
    return svg(
      'svg',
      baseAttrs,
      svg(
        'defs',
        null,
        makeRadial('gl', '50%', '48%', '50%', `${th.acc}70`, `${th.pri}00`),
        makeGrad('bs', 0, 0, 1, 1, th.surf, th.plateBot || '#061510', th.pri),
        makeGrad('s1', 0, 0, 0, 1, '#6EE7B7', '#047857', '#10B981'),
        makeGrad('s2', 0, 0, 0, 1, th.rim, th.sec, th.pri),
        makeGrad('ar', 0, 0, 1, 1, '#FEF08A', '#D97706', th.acc)
      ),
      buildThemeIconOrnament(th, 64),
      svg('circle', { cx: '32', cy: '32', r: '27', class: 'ico3d-layer hub-3d-anim-pulse', fill: `url(#${gGlow})` }),
      svg('ellipse', { cx: '32', cy: '57', rx: '21', ry: '3.8', fill: th.shadowFill || '#020617', 'fill-opacity': th.shadowOp || '0.42' }),
      // Plataforma hexagonal 3D biselada
      svg('polygon', { points: '32,37 54,45 32,53 10,45', fill: `url(#${gBase})`, stroke: th.pri, 'stroke-width': '1.3' }),
      svg('polygon', { points: '10,45 32,53 32,56.5 10,48.5', fill: th.plateBot || '#052E16' }),
      svg('polygon', { points: '54,45 32,53 32,56.5 54,48.5', fill: th.sec, 'fill-opacity': '0.82' }),
      // Anillo orbital inclinado
      svg(
        'g',
        { class: 'ico3d-layer ico3d-orbit-spin', style: 'transform-origin: 32px 35px; transform-box: fill-box;' },
        svg('ellipse', { cx: '32', cy: '35', rx: '22', ry: '7.5', stroke: th.acc, 'stroke-width': '1.2', 'stroke-dasharray': '10 6', fill: 'none', opacity: '0.82' }),
        svg('circle', { cx: '54', cy: '35', r: '2.4', fill: '#FFFFFF', stroke: th.pri, 'stroke-width': '1' })
      ),
      // 3 pilares isométricos 3D animados
      svg(
        'g',
        { class: 'ico3d-layer ico3d-bar-wave-1', style: 'transform-origin: 18px 47px; transform-box: fill-box;' },
        svg('polygon', { points: '13,34 18,32 23,34 23,46 18,48 13,46', fill: `url(#${gPillar1})`, stroke: '#D1FAE5', 'stroke-width': '0.9' }),
        svg('polygon', { points: '13,34 18,32 23,34 18,36', fill: '#ECFDF5', 'fill-opacity': '0.8' })
      ),
      svg(
        'g',
        { class: 'ico3d-layer ico3d-bar-wave-2', style: 'transform-origin: 32px 48px; transform-box: fill-box;' },
        svg('polygon', { points: '27,25 32,23 37,25 37,47 32,49 27,47', fill: `url(#${gPillar2})`, stroke: '#FFFFFF', 'stroke-width': '1' }),
        svg('polygon', { points: '27,25 32,23 37,25 32,27', fill: '#FFFFFF', 'fill-opacity': '0.85' })
      ),
      svg(
        'g',
        { class: 'ico3d-layer ico3d-bar-wave-3', style: 'transform-origin: 46px 46px; transform-box: fill-box;' },
        svg('polygon', { points: '41,17 46,15 51,17 51,45 46,47 41,45', fill: `url(#${gPillar1})`, stroke: '#FEF9C3', 'stroke-width': '1' }),
        svg('polygon', { points: '41,17 46,15 51,17 46,19', fill: '#FFFFFF', 'fill-opacity': '0.9' })
      ),
      // Cristal flotante superior con destello
      svg(
        'g',
        { class: 'ico3d-layer hub-3d-anim-float' },
        svg('polygon', { points: '32,5 38,12 32,19 26,12', fill: `url(#${gCrystal})`, stroke: '#FFFFFF', 'stroke-width': '1.1' }),
        svg('polygon', { points: '32,5 38,12 32,12', fill: '#FFFFFF', 'fill-opacity': '0.55' })
      )
    );
  }

  // 2. Finanzas: Bóveda Prismática 3D con Tarjetas Cristalinas en Abanico y Moneda Áurea Giratoria
  if (idClean === 'finance') {
    const gGlow = `h3d-finance-gl-${uid}`;
    const gCardBack = `h3d-finance-cb-${uid}`;
    const gCardFront = `h3d-finance-cf-${uid}`;
    const gCoin = `h3d-finance-cn-${uid}`;
    const gSheen = `h3d-finance-sh-${uid}`;
    return svg(
      'svg',
      baseAttrs,
      svg(
        'defs',
        null,
        makeRadial('gl', '50%', '48%', '50%', `${th.pri}72`, `${th.pri}00`),
        makeGrad('cb', 0, 0, 1, 1, '#34D399', '#065F46', '#10B981'),
        makeGrad('cf', 0, 0, 1, 1, th.rim, th.sec, th.pri),
        makeGrad('cn', 0, 0, 1, 1, '#FEF08A', '#B45309', '#F59E0B'),
        makeGrad('sh', 0, 0, 1, 1, '#FFFFFF', 'rgba(255,255,255,0)')
      ),
      buildThemeIconOrnament(th, 64),
      svg('circle', { cx: '32', cy: '31', r: '27', class: 'ico3d-layer hub-3d-anim-pulse', fill: `url(#${gGlow})` }),
      svg('ellipse', { cx: '32', cy: '57', rx: '22', ry: '3.8', fill: th.shadowFill || '#020617', 'fill-opacity': th.shadowOp || '0.42' }),
      // Tarjeta trasera flotante en abanico
      svg(
        'g',
        { class: 'ico3d-layer ico3d-card-fan-back', style: 'transform-origin: 20px 44px; transform-box: fill-box;' },
        svg('rect', { x: '9', y: '15', width: '36', height: '24', rx: '6', fill: `url(#${gCardBack})`, stroke: '#A7F3D0', 'stroke-width': '1.2' }),
        svg('rect', { x: '13', y: '20', width: '16', height: '3', rx: '1.5', fill: '#ECFDF5', 'fill-opacity': '0.8' })
      ),
      // Tarjeta frontal cristalina 3D con bisel y reflejo especular
      svg(
        'g',
        { class: 'ico3d-layer ico3d-card-fan-front', style: 'transform-origin: 22px 46px; transform-box: fill-box;' },
        svg('rect', { x: '12', y: '24', width: '38', height: '26', rx: '6.5', fill: th.plateBot || '#071120', opacity: '0.88' }),
        svg('rect', { x: '11', y: '22', width: '38', height: '26', rx: '6.5', fill: `url(#${gCardFront})`, stroke: '#FFFFFF', 'stroke-width': '1.35' }),
        svg('polygon', { points: '12,23 36,23 24,47 12,47', fill: `url(#${gSheen})`, opacity: '0.26' }),
        svg('rect', { x: '11', y: '28', width: '38', height: '5', fill: th.plateInk || '#0F172A', 'fill-opacity': '0.46' }),
        svg('rect', { x: '16', y: '37', width: '10', height: '6.5', rx: '1.8', fill: `url(#${gCoin})`, stroke: '#FEF9C3', 'stroke-width': '0.9' }),
        svg('path', { d: 'M31 40.5h12', stroke: '#FFFFFF', 'stroke-width': '2', 'stroke-linecap': 'round', opacity: '0.9' })
      ),
      // Moneda 3D metálica giratoria en esquina superior derecha
      svg(
        'g',
        { class: 'ico3d-layer ico3d-coin-spin', style: 'transform-origin: 48px 21px; transform-box: fill-box;' },
        svg('circle', { cx: '49.4', cy: '22.4', r: '10.8', fill: '#78350F' }),
        svg('circle', { cx: '47.6', cy: '20.6', r: '10.8', fill: `url(#${gCoin})`, stroke: '#FEF9C3', 'stroke-width': '1.4' }),
        svg('circle', { cx: '47.6', cy: '20.6', r: '7.8', fill: 'none', stroke: '#FFFFFF', 'stroke-opacity': '0.55', 'stroke-width': '0.8', 'stroke-dasharray': '3 2' }),
        svg('path', { d: 'M47.6 15.6v10M45.2 18.2c0-1.1 1.1-1.7 2.4-1.7s2.4.6 2.4 1.7-1.1 1.6-2.4 1.9c-1.3.3-2.4.8-2.4 1.9s1.1 1.7 2.4 1.7 2.4-.6 2.4-1.7', stroke: '#78350F', 'stroke-width': '1.65', 'stroke-linecap': 'round' })
      )
    );
  }

  // 3. Wiki / Códice: Holocrón Cristalino Octaédrico 3D con Doble Órbita y Constelación Viva
  if (idClean === 'wiki') {
    const gGlow = `h3d-wiki-gl-${uid}`;
    const gPrism = `h3d-wiki-pr-${uid}`;
    const gFacet = `h3d-wiki-fc-${uid}`;
    const gCore = `h3d-wiki-in-${uid}`;
    return svg(
      'svg',
      baseAttrs,
      svg(
        'defs',
        null,
        makeRadial('gl', '50%', '50%', '50%', `${th.pri}70`, `${th.sec}00`),
        makeGrad('pr', 0, 0, 1, 1, th.rim, th.sec, th.pri),
        makeGrad('fc', 0, 0, 1, 1, '#FFFFFF', th.pri),
        makeRadial('in', '50%', '50%', '50%', '#FFFFFF', th.acc)
      ),
      buildThemeIconOrnament(th, 64),
      svg('circle', { cx: '32', cy: '31', r: '27', class: 'ico3d-layer hub-3d-anim-pulse', fill: `url(#${gGlow})` }),
      svg('ellipse', { cx: '32', cy: '57', rx: '20', ry: '3.6', fill: th.shadowFill || '#020617', 'fill-opacity': th.shadowOp || '0.40' }),
      // Anillos giroscópicos cruzados rotando
      svg(
        'g',
        { class: 'ico3d-layer ico3d-orbit-spin', style: 'transform-origin: 32px 31px; transform-box: fill-box;' },
        svg('ellipse', { cx: '32', cy: '31', rx: '24', ry: '10', transform: 'rotate(-24 32 31)', stroke: th.pri, 'stroke-width': '1.3', 'stroke-dasharray': '12 5', fill: 'none' }),
        svg('ellipse', { cx: '32', cy: '31', rx: '24', ry: '10', transform: 'rotate(36 32 31)', stroke: th.acc, 'stroke-width': '1.1', 'stroke-dasharray': '8 7', fill: 'none', opacity: '0.85' }),
        svg('circle', { cx: '53', cy: '22', r: '2.6', fill: '#FFFFFF', stroke: th.pri, 'stroke-width': '1' }),
        svg('circle', { cx: '12', cy: '40', r: '2.3', fill: th.acc, stroke: '#FFFFFF', 'stroke-width': '0.9' })
      ),
      // Holocrón cristalino flotante 3D con facetas especulares
      svg(
        'g',
        { class: 'ico3d-layer hub-3d-anim-float' },
        svg('polygon', { points: '32,7 50,19 50,43 32,54 14,43 14,19', fill: `url(#${gPrism})`, 'fill-opacity': '0.52', stroke: '#FFFFFF', 'stroke-width': '1.5' }),
        svg('polygon', { points: '32,7 50,19 32,31 14,19', fill: `url(#${gFacet})`, 'fill-opacity': '0.45' }),
        svg('polygon', { points: '32,31 50,19 50,43 32,54', fill: th.plateBot || '#0B1120', 'fill-opacity': '0.58' }),
        svg('path', { d: 'M22 25L32 18L42 25L36 39L24 38Z', stroke: '#FFFFFF', 'stroke-width': '1.4', 'stroke-opacity': '0.88', fill: 'none' }),
        svg('circle', { cx: '32', cy: '30', r: '5.2', class: 'ico3d-layer ico3d-core-pulse', style: 'transform-origin: 32px 30px; transform-box: fill-box;', fill: `url(#${gCore})`, stroke: '#FFFFFF', 'stroke-width': '1.1' })
      )
    );
  }

  // 4. Strata Studio: Códice Editorial Flotante 3D con Capas Translúcidas y Pluma Luminosa
  if (idClean === 'strata') {
    const gGlow = `h3d-strata-gl-${uid}`;
    const gDeck = `h3d-strata-dk-${uid}`;
    const gPage = `h3d-strata-pg-${uid}`;
    const gPen = `h3d-strata-pn-${uid}`;
    return svg(
      'svg',
      baseAttrs,
      svg(
        'defs',
        null,
        makeRadial('gl', '50%', '48%', '50%', `${th.acc}68`, `${th.pri}00`),
        makeGrad('dk', 0, 0, 1, 1, th.pri, th.plateBot || '#111827', th.sec),
        makeGrad('pg', 0, 0, 1, 1, '#FFFFFF', '#CBD5E1', '#F1F5F9'),
        makeGrad('pn', 0, 0, 1, 1, '#FEF08A', '#D97706', th.acc)
      ),
      buildThemeIconOrnament(th, 64),
      svg('circle', { cx: '32', cy: '31', r: '27', class: 'ico3d-layer hub-3d-anim-pulse', fill: `url(#${gGlow})` }),
      svg('ellipse', { cx: '32', cy: '57', rx: '22', ry: '3.8', fill: th.shadowFill || '#020617', 'fill-opacity': th.shadowOp || '0.40' }),
      // Capas isométricas de manuscrito
      svg('polygon', { points: '8,39 32,48 56,39 56,47 32,56 8,47', fill: `url(#${gDeck})`, stroke: th.rim, 'stroke-width': '1.2' }),
      svg('polygon', { points: '10,30 32,38 54,30 32,22', fill: th.pri, 'fill-opacity': '0.32', stroke: '#FFFFFF', 'stroke-width': '1.1' }),
      svg('polygon', { points: '11,26 32,34 32,46 11,38', fill: `url(#${gPage})`, stroke: '#FFFFFF', 'stroke-width': '1' }),
      svg('polygon', { points: '53,26 32,34 32,46 53,38', fill: '#E2E8F0', stroke: '#FFFFFF', 'stroke-width': '1' }),
      // Página animada pasando
      svg(
        'g',
        { class: 'ico3d-layer ico3d-book-flip', style: 'transform-origin: 32px 34px; transform-box: fill-box;' },
        svg('polygon', { points: '32,33 49,15 51,30 32,42', fill: '#FFFFFF', 'fill-opacity': '0.96', stroke: th.pri, 'stroke-width': '1.2' }),
        svg('line', { x1: '36', y1: '29', x2: '46', y2: '21', stroke: th.sec, 'stroke-width': '1.3', 'stroke-linecap': 'round' })
      ),
      // Pluma estilográfica dorada flotante 3D
      svg(
        'g',
        { class: 'ico3d-layer hub-3d-anim-float' },
        svg('polygon', { points: '45,6 55,15 35,34 27,36 29,28', fill: `url(#${gPen})`, stroke: '#FFFFFF', 'stroke-width': '1.25' }),
        svg('circle', { cx: '42', cy: '18', r: '2.2', fill: '#FFFFFF' }),
        svg('circle', { cx: '26.5', cy: '36.5', r: '2', fill: th.pri, class: 'ico3d-layer ico3d-core-pulse', style: 'transform-origin: 26.5px 36.5px; transform-box: fill-box;' })
      )
    );
  }

  // 4b. Media / Películas & Series
  if (idClean === 'media' || idClean === 'cinema') {
    const gGlow = `h3d-media-gl-${uid}`;
    const gBox = `h3d-media-bx-${uid}`;
    const gPlay = `h3d-media-pl-${uid}`;
    return svg(
      'svg',
      baseAttrs,
      svg(
        'defs',
        null,
        makeRadial('gl', '50%', '50%', '50%', `${th.pri}66`, `${th.pri}00`),
        makeGrad('bx', 0, 0, 1, 1, th.pri, th.sec),
        makeGrad('pl', 0, 0, 1, 1, th.acc, '#F59E0B')
      ),
      buildThemeIconOrnament(th, 64),
      svg('circle', { cx: '32', cy: '31', r: '26', class: 'ico3d-layer hub-3d-anim-pulse', fill: `url(#${gGlow})` }),
      svg('ellipse', { cx: '32', cy: '57', rx: '21', ry: '4', fill: '#020617', 'fill-opacity': '0.38' }),
      svg('rect', { x: '10', y: '20', width: '44', height: '30', rx: '7', fill: th.surf, stroke: th.pri, 'stroke-width': '1.5' }),
      svg(
        'g',
        { class: 'ico3d-layer ico3d-card-fan-back', style: 'transform-origin: 12px 20px; transform-box: fill-box;' },
        svg('polygon', { points: '10,19 52,10 54,17 12,24', fill: `url(#${gBox})`, stroke: th.rim, 'stroke-width': '1' }),
        svg('line', { x1: '21', y1: '17', x2: '24', y2: '22', stroke: '#FFFFFF', 'stroke-width': '2' }),
        svg('line', { x1: '35', y1: '14', x2: '38', y2: '19', stroke: '#FFFFFF', 'stroke-width': '2' })
      ),
      svg(
        'g',
        { class: 'ico3d-layer ico3d-core-pulse', style: 'transform-origin: 32px 35px; transform-box: fill-box;' },
        svg('polygon', { points: '27,27 42,35 27,43', fill: `url(#${gPlay})`, stroke: '#FEF9C3', 'stroke-width': '1.2', 'stroke-linejoin': 'round' })
      )
    );
  }

  // 5. Ajustes: Consola de Control 3D (Sliders Iluminados) + Engranaje Anodizado Centrado
  if (idClean === 'settings') {
    const gGlow = `h3d-set-gl-${uid}`;
    const gDeck = `h3d-set-dk-${uid}`;
    const gMetal = `h3d-set-m-${uid}`;
    const gCore = `h3d-set-c-${uid}`;
    return svg(
      'svg',
      baseAttrs,
      svg('defs', null, makeRadial('gl', '50%', '50%', '50%', `${th.pri}55`, `${th.pri}00`), makeGrad('dk', 0, 0, 1, 1, th.surf, th.plateBot || '#060B14', th.surf), makeGrad('m', 0, 0, 1, 1, th.rim, th.pri, th.sec), makeGrad('c', 0, 0, 1, 1, th.acc, th.pri)),
      buildThemeIconOrnament(th, 64),
      svg('circle', { cx: '32', cy: '32', r: '25', class: 'ico3d-layer hub-3d-anim-pulse', fill: `url(#${gGlow})` }),
      svg('ellipse', { cx: '32', cy: '57', rx: '21', ry: '4', fill: th.shadowFill || '#020617', 'fill-opacity': th.shadowOp || '0.38' }),
      // Consola 3D de controles/sliders
      svg('rect', { x: '9', y: '11', width: '44', height: '40', rx: '11', fill: `url(#${gDeck})`, stroke: th.pri, 'stroke-width': '1.6' }),
      // Rieles de calibración (Faders)
      svg('line', { x1: '18', y1: '19', x2: '18', y2: '43', stroke: th.rim, 'stroke-opacity': '0.36', 'stroke-width': '2.4', 'stroke-linecap': 'round' }),
      svg('line', { x1: '29', y1: '19', x2: '29', y2: '43', stroke: th.rim, 'stroke-opacity': '0.36', 'stroke-width': '2.4', 'stroke-linecap': 'round' }),
      svg('line', { x1: '40', y1: '19', x2: '40', y2: '34', stroke: th.rim, 'stroke-opacity': '0.36', 'stroke-width': '2.4', 'stroke-linecap': 'round' }),
      svg(
        'g',
        { class: 'ico3d-layer hub-3d-anim-float' },
        svg('rect', { x: '14', y: '23', width: '8', height: '6', rx: '2.2', fill: `url(#${gCore})`, stroke: '#FFFFFF', 'stroke-width': '1' }),
        svg('rect', { x: '25', y: '33', width: '8', height: '6', rx: '2.2', fill: th.pri, stroke: '#FFFFFF', 'stroke-width': '1' }),
        svg('rect', { x: '36', y: '20', width: '8', height: '6', rx: '2.2', fill: th.sec, stroke: '#FFFFFF', 'stroke-width': '1' })
      ),
      // Engranaje 3D simétrico centrado exactamente en (45, 42) para rotación en su lugar
      svg('circle', { cx: '45', cy: '42', r: '12', fill: th.isLight ? th.plateBot : '#081020', stroke: th.pri, 'stroke-width': '1.2' }),
      svg(
        'g',
        { class: 'ico3d-layer ico3d-gear-spin', style: 'transform-origin: 45px 42px; transform-box: fill-box;' },
        svg('path', {
          d: 'M43 32h4l.8 2.4a8 8 0 0 1 2.2.9l2.1-1.1 2.8 2.8-1.1 2.1c.4.7.7 1.4.9 2.2L57 42v4l-2.4.8a8 8 0 0 1-.9 2.2l1.1 2.1-2.8 2.8-2.1-1.1a8 8 0 0 1-2.2.9L47 56h-4l-.8-2.4a8 8 0 0 1-2.2-.9l-2.1 1.1-2.8-2.8 1.1-2.1a8 8 0 0 1-.9-2.2L33 46v-4l2.4-.8c.2-.8.5-1.5.9-2.2l-1.1-2.1 2.8-2.8 2.1 1.1c.7-.4 1.4-.7 2.2-.9L43 32Z',
          fill: `url(#${gMetal})`,
          stroke: '#FFFFFF',
          'stroke-width': '0.9',
          'stroke-linejoin': 'round',
        }),
        svg('circle', { cx: '45', cy: '44', r: '4.2', fill: th.surf, stroke: th.pri, 'stroke-width': '1.4' })
      )
    );
  }

  // 6. Tutorial Guiado: Brújula Giroscópica Táctica 3D con Faro Dorado
  const gGlow = `h3d-tut-gl-${uid}`;
  const gRim = `h3d-tut-t-${uid}`;
  const gDial = `h3d-tut-b-${uid}`;
  return svg(
    'svg',
    baseAttrs,
    svg(
      'defs',
      null,
      makeRadial('gl', '50%', '50%', '50%', `${th.pri}55`, `${th.pri}00`),
      makeGrad('t', 0, 0, 1, 1, th.rim, th.pri, th.acc),
      makeGrad('b', 0, 0, 0, 1, th.surf, th.plateBot || '#060B14')
    ),
    buildThemeIconOrnament(th, 64),
    svg('circle', { cx: '32', cy: '31', r: '25', class: 'ico3d-layer hub-3d-anim-pulse', fill: `url(#${gGlow})` }),
    svg('ellipse', { cx: '32', cy: '57', rx: '20', ry: '4', fill: th.shadowFill || '#020617', 'fill-opacity': th.shadowOp || '0.38' }),
    svg('circle', { cx: '32', cy: '31', r: '20', fill: `url(#${gRim})`, stroke: th.rim, 'stroke-width': '1.4' }),
    svg('circle', { cx: '32', cy: '31', r: '15.5', fill: `url(#${gDial})`, stroke: th.pri, 'stroke-width': '1.1' }),
    svg(
      'g',
      { class: 'ico3d-layer ico3d-radar-sweep', style: 'transform-origin: 32px 31px; transform-box: fill-box;' },
      svg('polygon', { points: '32,16 37,31 32,28 27,31', fill: th.acc, stroke: '#FEF9C3', 'stroke-width': '0.9' }),
      svg('polygon', { points: '32,46 37,31 32,34 27,31', fill: th.pri, 'stroke-width': '0.8' })
    ),
    svg('circle', { cx: '32', cy: '31', r: '3.2', fill: '#FFFFFF' })
  );
}

let _area3dSeq = 0;

/**
 * Generador universal de íconos 3D volumétricos multicapa SVG para todas las áreas de
 * Desarrollo Personal, Finanzas, Wiki / Códice, Atlas y Móvil, con sub-capas cinéticas
 * activables en modo Animaciones = Completas (`body.anim-full`).
 */
export function area3dIconSvg(iconId, size = 34, extraClass = '') {
  const uid = ++_area3dSeq;
  const s = String(size);
  const k = String(iconId || 'atom').toLowerCase().trim();
  const th = resolveActiveThemeIconStyle();
  const cls = `aegis-3d-ico aegis-3d-${k} aegis-3d-motif-${th.motif}${extraClass ? ` ${extraClass}` : ''}`;
  const base = {
    width: s,
    height: s,
    viewBox: '0 0 48 48',
    fill: 'none',
    class: cls,
    'aria-hidden': 'true',
  };
  const lg = (tag, x1, y1, x2, y2, c1, c2) =>
    svg(
      'linearGradient',
      { id: `a3d-${k}-${tag}-${uid}`, x1: String(x1), y1: String(y1), x2: String(x2), y2: String(y2) },
      svg('stop', { offset: '0%', 'stop-color': c1 }),
      svg('stop', { offset: '100%', 'stop-color': c2 })
    );

  // 0a. Paleta / Apariencia / SAO Selector 3D Orbe Redondeado
  // 00. Iconos 3D dedicados de Navegación Financiera (Banco, Diana, Factura, Templo)
  if (/^(film|entertainment|media|clapper)$/.test(k)) {
    const g1 = `a3d-${k}-fm1-${uid}`;
    const g2 = `a3d-${k}-fm2-${uid}`;
    return svg(
      'svg',
      base,
      svg('defs', null, lg('fm1', 0, 0, 1, 1, '#C084FC', '#4F46E5'), lg('fm2', 0, 0, 1, 1, '#FEF08A', '#F472B6')),
      svg('ellipse', { cx: '24', cy: '41', rx: '15', ry: '3', fill: '#020617', 'fill-opacity': '0.32' }),
      svg('rect', { x: '7', y: '13', width: '34', height: '24', rx: '6', fill: `url(#${g1})`, stroke: '#E9D5FF', 'stroke-width': '1.3' }),
      svg('rect', { x: '10', y: '16', width: '28', height: '18', rx: '3.5', fill: '#0F172A', 'fill-opacity': '0.45' }),
      svg('polygon', { points: '20,19 32,25 20,31', fill: `url(#${g2})` }),
      svg('path', { d: 'M13 13L16 9M21 13L24 9M29 13L32 9', stroke: '#F5D0FE', 'stroke-width': '1.8', 'stroke-linecap': 'round' })
    );
  }

  if (/^(play|watching|active-media)$/.test(k)) {
    const g1 = `a3d-${k}-pl1-${uid}`;
    return svg(
      'svg',
      base,
      svg('defs', null, lg('pl1', 0, 0, 1, 1, '#38BDF8', '#2563EB')),
      svg('ellipse', { cx: '24', cy: '41', rx: '14', ry: '3', fill: '#020617', 'fill-opacity': '0.32' }),
      svg('circle', { cx: '24', cy: '23', r: '15', fill: `url(#${g1})`, stroke: '#BAE6FD', 'stroke-width': '1.3' }),
      svg('polygon', { points: '20,16 33,23 20,30', fill: '#FFFFFF' })
    );
  }

  if (/^(star|favorites|fav|trophy)$/.test(k)) {
    const g1 = `a3d-${k}-st1-${uid}`;
    return svg(
      'svg',
      base,
      svg('defs', null, lg('st1', 0, 0, 1, 1, '#FEF08A', '#D97706')),
      svg('ellipse', { cx: '24', cy: '41', rx: '13', ry: '3', fill: '#020617', 'fill-opacity': '0.32' }),
      svg('polygon', {
        points: '24,8 28.8,17.8 39.6,19.4 31.8,27 33.6,37.8 24,32.7 14.4,37.8 16.2,27 8.4,19.4 19.2,17.8',
        fill: `url(#${g1})`,
        stroke: '#FEF9C3',
        'stroke-width': '1.3',
        'stroke-linejoin': 'round',
      })
    );
  }

  if (/^(crest-wiki|book|codex|encyclopedia)$/.test(k)) {
    const g1 = `a3d-${k}-wk1-${uid}`;
    return svg(
      'svg',
      base,
      svg('defs', null, lg('wk1', 0, 0, 1, 1, '#A78BFA', '#6D28D9')),
      svg('ellipse', { cx: '24', cy: '41', rx: '15', ry: '3', fill: '#020617', 'fill-opacity': '0.32' }),
      svg('path', { d: 'M9 12C9 10.3 10.3 9 12 9H23V37H12C10.3 37 9 35.7 9 34V12Z', fill: `url(#${g1})`, stroke: '#DDD6FE', 'stroke-width': '1.2' }),
      svg('path', { d: 'M39 12C39 10.3 37.7 9 36 9H25V37H36C37.7 37 39 35.7 39 34V12Z', fill: '#E0E7FF', stroke: '#A78BFA', 'stroke-width': '1.2' }),
      svg('path', { d: 'M28 16H35M28 21H35M28 26H33', stroke: '#6D28D9', 'stroke-width': '1.6', 'stroke-linecap': 'round' })
    );
  }

  if (/^(graph|network|git-branch|share-2|codex-graph)$/.test(k)) {
    const g1 = `a3d-${k}-gr1-${uid}`;
    return svg(
      'svg',
      base,
      svg('defs', null, lg('gr1', 0, 0, 1, 1, '#F472B6', '#9333EA')),
      svg('ellipse', { cx: '24', cy: '41', rx: '14', ry: '3', fill: '#020617', 'fill-opacity': '0.32' }),
      svg('path', { d: 'M14 15L34 14L25 32L14 15ZM14 15L24 23L34 14', stroke: '#F5D0FE', 'stroke-width': '2', 'stroke-linecap': 'round' }),
      svg('circle', { cx: '14', cy: '15', r: '5', fill: `url(#${g1})`, stroke: '#FCE7F3', 'stroke-width': '1.2' }),
      svg('circle', { cx: '34', cy: '14', r: '5', fill: '#38BDF8', stroke: '#E0F2FE', 'stroke-width': '1.2' }),
      svg('circle', { cx: '25', cy: '32', r: '5.5', fill: '#34D399', stroke: '#D1FAE5', 'stroke-width': '1.2' })
    );
  }

  if (/^(bank|fin-panel|vault-bank)$/.test(k)) {
    const g1 = `a3d-${k}-bk1-${uid}`;
    const g2 = `a3d-${k}-bk2-${uid}`;
    return svg(
      'svg',
      base,
      svg('defs', null, lg('bk1', 0, 0, 1, 1, '#38BDF8', '#0369A1'), lg('bk2', 0, 0, 0, 1, '#FDE047', '#D97706')),
      svg('ellipse', { cx: '24', cy: '41', rx: '16', ry: '3', fill: '#020617', 'fill-opacity': '0.32' }),
      svg('polygon', { points: '24,8 41,17 7,17', fill: `url(#${g1})`, stroke: '#BAE6FD', 'stroke-width': '1.2', 'stroke-linejoin': 'round' }),
      svg('rect', { x: '9', y: '17', width: '30', height: '3', rx: '1', fill: '#E0F2FE' }),
      svg('rect', { x: '12', y: '20', width: '4', height: '14', rx: '1', fill: `url(#${g1})` }),
      svg('rect', { x: '22', y: '20', width: '4', height: '14', rx: '1', fill: `url(#${g1})` }),
      svg('rect', { x: '32', y: '20', width: '4', height: '14', rx: '1', fill: `url(#${g1})` }),
      svg('rect', { x: '8', y: '34', width: '32', height: '4.5', rx: '1.8', fill: `url(#${g2})`, stroke: '#FEF9C3', 'stroke-width': '1' }),
      svg('circle', { cx: '24', cy: '13.5', r: '2.1', fill: '#FEF08A' })
    );
  }

  if (/^(target|goal|diana|budget-target)$/.test(k)) {
    const g1 = `a3d-${k}-tg1-${uid}`;
    const g2 = `a3d-${k}-tg2-${uid}`;
    return svg(
      'svg',
      base,
      svg('defs', null, lg('tg1', 0, 0, 1, 1, '#FB7185', '#BE123C'), lg('tg2', 0, 0, 1, 1, '#FDE047', '#EA580C')),
      svg('ellipse', { cx: '24', cy: '41', rx: '14', ry: '3', fill: '#020617', 'fill-opacity': '0.32' }),
      svg('circle', { cx: '24', cy: '23', r: '15.5', fill: `url(#${g1})`, stroke: '#FECDD3', 'stroke-width': '1.3' }),
      svg('circle', { cx: '24', cy: '23', r: '10.5', fill: '#FFFFFF', 'fill-opacity': '0.92' }),
      svg('circle', { cx: '24', cy: '23', r: '6', fill: `url(#${g1})` }),
      svg('circle', { cx: '24', cy: '23', r: '2.4', fill: '#FEF08A' }),
      svg('path', { d: 'M24 23 37 10', stroke: `url(#${g2})`, 'stroke-width': '2.4', 'stroke-linecap': 'round' }),
      svg('polygon', { points: '34,9 39,9 39,14 35,13', fill: '#FDE047' })
    );
  }

  if (/^(receipt|invoice|bill|obligations)$/.test(k)) {
    const g1 = `a3d-${k}-rc1-${uid}`;
    const g2 = `a3d-${k}-rc2-${uid}`;
    return svg(
      'svg',
      base,
      svg('defs', null, lg('rc1', 0, 0, 1, 1, '#F8FAFC', '#CBD5E1'), lg('rc2', 0, 0, 1, 1, '#FBBF24', '#D97706')),
      svg('ellipse', { cx: '24', cy: '41', rx: '14', ry: '3', fill: '#020617', 'fill-opacity': '0.32' }),
      svg('path', {
        d: 'M12 9h24v29l-4-3-4 3-4-3-4 3-4-3-4 3V9Z',
        fill: `url(#${g1})`,
        stroke: '#94A3B8',
        'stroke-width': '1.2',
        'stroke-linejoin': 'round',
      }),
      svg('rect', { x: '16', y: '14', width: '16', height: '3.2', rx: '1.4', fill: `url(#${g2})` }),
      svg('rect', { x: '16', y: '20', width: '11', height: '2.4', rx: '1.1', fill: '#64748B' }),
      svg('rect', { x: '16', y: '25', width: '15', height: '2.4', rx: '1.1', fill: '#64748B' }),
      svg('circle', { cx: '32', cy: '29', r: '4.8', fill: '#10B981', stroke: '#D1FAE5', 'stroke-width': '1.2' }),
      svg('path', { d: 'm30 29 1.5 1.5 3-3', stroke: '#FFFFFF', 'stroke-width': '1.6', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })
    );
  }

  if (/^(pantry|stock|package|crate|despensa)$/.test(k)) {
    const g1 = `a3d-${k}-pk1-${uid}`;
    const g2 = `a3d-${k}-pk2-${uid}`;
    const g3 = `a3d-${k}-pk3-${uid}`;
    return svg(
      'svg',
      base,
      svg(
        'defs',
        null,
        lg('pk1', 0, 0, 1, 1, '#FDE68A', '#F59E0B'),
        lg('pk2', 0, 0, 1, 1, '#D97706', '#92400E'),
        lg('pk3', 0, 0, 1, 1, '#34D399', '#059669')
      ),
      svg('ellipse', { cx: '24', cy: '41', rx: '14', ry: '3', fill: '#020617', 'fill-opacity': '0.32' }),
      svg('polygon', { points: '24,8 39,15.5 24,23 9,15.5', fill: `url(#${g1})`, stroke: '#FEF3C7', 'stroke-width': '1.1', 'stroke-linejoin': 'round' }),
      svg('polygon', { points: '9,15.5 24,23 24,38.5 9,31', fill: '#E5953B', stroke: '#B45309', 'stroke-width': '1', 'stroke-linejoin': 'round' }),
      svg('polygon', { points: '24,23 39,15.5 39,31 24,38.5', fill: `url(#${g2})`, stroke: '#78350F', 'stroke-width': '1', 'stroke-linejoin': 'round' }),
      svg('polygon', { points: '19,10.5 29,15.5 24,18 14,13', fill: `url(#${g3})` }),
      svg('polygon', { points: '13,24.5 20.5,28.2 20.5,31.6 13,27.9', fill: '#FEF9C3', 'fill-opacity': '0.92' }),
      svg('polygon', { points: '28,27.2 35.5,23.5 35.5,26.8 28,30.5', fill: `url(#${g3})` })
    );
  }

  if (/^(landmark|temple|fin-church)$/.test(k)) {
    const g1 = `a3d-${k}-tp1-${uid}`;
    const g2 = `a3d-${k}-tp2-${uid}`;
    return svg(
      'svg',
      base,
      svg('defs', null, lg('tp1', 0, 0, 1, 1, '#34D399', '#047857'), lg('tp2', 0, 0, 1, 1, '#FEF08A', '#F59E0B')),
      svg('ellipse', { cx: '24', cy: '41', rx: '15', ry: '3', fill: '#020617', 'fill-opacity': '0.32' }),
      svg('path', { d: 'M24 7v6M21.2 10h5.6', stroke: `url(#${g2})`, 'stroke-width': '2.4', 'stroke-linecap': 'round' }),
      svg('polygon', { points: '24,13 38,22 10,22', fill: `url(#${g1})`, stroke: '#A7F3D0', 'stroke-width': '1.2', 'stroke-linejoin': 'round' }),
      svg('rect', { x: '12', y: '22', width: '24', height: '14', rx: '2', fill: '#0F172A', stroke: '#34D399', 'stroke-width': '1.2' }),
      svg('path', { d: 'M21 36v-7a3 3 0 0 1 6 0v7', fill: `url(#${g2})` }),
      svg('rect', { x: '9', y: '35.5', width: '30', height: '3.5', rx: '1.5', fill: `url(#${g1})` })
    );
  }

  if (/^(palette|appearance|theme|sao-color|sao-dark|sao-light)$/.test(k)) {
    const g1 = `a3d-${k}-pl1-${uid}`;
    const g2 = `a3d-${k}-pl2-${uid}`;
    const cTop = k === 'sao-light' ? '#F8FAFC' : k === 'sao-dark' ? '#1E293B' : th.pri;
    const cBot = k === 'sao-light' ? '#7DD3FC' : k === 'sao-dark' ? '#090D16' : th.sec;
    return svg(
      'svg',
      base,
      svg('defs', null, lg('pl1', 0, 0, 1, 1, cTop, cBot), lg('pl2', 0, 0, 1, 1, '#FDE047', '#EC4899')),
      svg('circle', { cx: '24', cy: '24', r: '18', fill: `url(#${g1})`, stroke: th.rim, 'stroke-width': '1.5' }),
      svg(
        'g',
        { class: 'ico3d-layer ico3d-orbit-spin', style: 'transform-origin: 24px 24px; transform-box: fill-box;' },
        svg('ellipse', { cx: '24', cy: '24', rx: '15', ry: '6', transform: 'rotate(-24 24 24)', stroke: '#FFFFFF', 'stroke-opacity': '0.6', 'stroke-width': '1.2', fill: 'none' }),
        svg('circle', { cx: '35', cy: '17', r: '3.2', fill: `url(#${g2})` }),
        svg('circle', { cx: '14', cy: '29', r: '2.6', fill: th.acc })
      ),
      svg('path', { d: 'M15 16 A11 11 0 0 1 28 13', stroke: '#FFFFFF', 'stroke-width': '2', 'stroke-linecap': 'round', opacity: '0.68' })
    );
  }

  // 0b. Películas, Series & Cultura 3D Clapperboard + Play Prism
  if (/^(media|film|movie|series|tv|cinema|clapper)$/.test(k)) {
    const g1 = `a3d-${k}-mv1-${uid}`;
    const g2 = `a3d-${k}-mv2-${uid}`;
    return svg(
      'svg',
      base,
      svg('defs', null, lg('mv1', 0, 0, 1, 1, th.pri, th.sec), lg('mv2', 0, 0, 1, 1, '#FEF08A', '#F59E0B')),
      buildThemeIconOrnament(th, 48),
      svg('ellipse', { cx: '24', cy: '41', rx: '15', ry: '3', fill: '#020617', 'fill-opacity': '0.35' }),
      svg('rect', { x: '8', y: '16', width: '32', height: '22', rx: '6', fill: th.surf, stroke: th.pri, 'stroke-width': '1.4' }),
      svg(
        'g',
        { class: 'ico3d-layer ico3d-card-fan-back', style: 'transform-origin: 10px 16px; transform-box: fill-box;' },
        svg('polygon', { points: '8,15 39,9 40,14 9,19', fill: `url(#${g1})`, stroke: th.rim, 'stroke-width': '0.9' }),
        svg('line', { x1: '16', y1: '13.5', x2: '19', y2: '17.2', stroke: '#FFFFFF', 'stroke-width': '1.8' }),
        svg('line', { x1: '26', y1: '11.5', x2: '29', y2: '15.4', stroke: '#FFFFFF', 'stroke-width': '1.8' })
      ),
      svg(
        'g',
        { class: 'ico3d-layer ico3d-core-pulse', style: 'transform-origin: 24px 27px; transform-box: fill-box;' },
        svg('polygon', { points: '20,21 31,27 20,33', fill: `url(#${g2})`, stroke: '#FEF9C3', 'stroke-width': '1.1', 'stroke-linejoin': 'round' })
      )
    );
  }

  // 0. Porcentaje / Índice / Inflación Live KPI Icons
  if (/^(percent|pct|rate)$/.test(k)) {
    const g1 = `a3d-${k}-pc1-${uid}`;
    const g2 = `a3d-${k}-pc2-${uid}`;
    return svg(
      'svg',
      base,
      svg('defs', null, lg('pc1', 0, 0, 1, 1, '#38BDF8', '#1D4ED8'), lg('pc2', 0, 0, 1, 1, '#FEF08A', '#F59E0B')),
      svg('ellipse', { cx: '24', cy: '41', rx: '14', ry: '3', fill: '#020617', 'fill-opacity': '0.35' }),
      svg('rect', { x: '8', y: '8', width: '32', height: '32', rx: '9', fill: `url(#${g1})`, stroke: '#BAE6FD', 'stroke-width': '1.3' }),
      svg(
        'g',
        { class: 'ico3d-layer ico3d-core-pulse', style: 'transform-origin: 24px 24px;' },
        svg('line', { x1: '30', y1: '17', x2: '18', y2: '31', stroke: '#FFFFFF', 'stroke-width': '2.6', 'stroke-linecap': 'round' }),
        svg('circle', { cx: '18.5', cy: '18.5', r: '3.4', fill: `url(#${g2})`, stroke: '#FEF9C3', 'stroke-width': '1' }),
        svg('circle', { cx: '29.5', cy: '29.5', r: '3.4', fill: `url(#${g2})`, stroke: '#FEF9C3', 'stroke-width': '1' })
      )
    );
  }

  if (/^(activity|ipc|pulse)$/.test(k)) {
    const g1 = `a3d-${k}-ac1-${uid}`;
    return svg(
      'svg',
      base,
      svg('defs', null, lg('ac1', 0, 0, 1, 1, '#FBBF24', '#EA580C')),
      svg('ellipse', { cx: '24', cy: '41', rx: '14', ry: '3', fill: th.shadowFill || '#020617', 'fill-opacity': th.shadowOp || '0.35' }),
      svg('rect', { x: '7', y: '9', width: '34', height: '29', rx: '7.5', fill: th.isLight ? th.surf : '#0F172A', stroke: '#F59E0B', 'stroke-width': '1.4' }),
      svg(
        'g',
        { class: 'ico3d-layer ico3d-radar-sweep', style: 'transform-origin: 24px 23px;' },
        svg('polyline', {
          points: '11,26 17,26 21,16 26,31 30,21 37,21',
          stroke: `url(#${g1})`,
          'stroke-width': '2.6',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
          fill: 'none',
        }),
        svg('circle', { cx: '37', cy: '21', r: '2.8', fill: '#FEF08A' })
      )
    );
  }

  if (/^(bar-chart|stats|columns)$/.test(k)) {
    const g1 = `a3d-${k}-bc1-${uid}`;
    const g2 = `a3d-${k}-bc2-${uid}`;
    return svg(
      'svg',
      base,
      svg('defs', null, lg('bc1', 0, 0, 0, 1, '#7DD3FC', '#0284C7'), lg('bc2', 0, 0, 0, 1, '#6EE7B7', '#059669')),
      svg('ellipse', { cx: '24', cy: '41', rx: '15', ry: '3', fill: th.shadowFill || '#020617', 'fill-opacity': th.shadowOp || '0.35' }),
      svg('polygon', { points: '8,36 24,31 40,36 24,41', fill: th.isLight ? th.surf : '#0F172A', stroke: '#38BDF8', 'stroke-width': '1.1' }),
      svg(
        'g',
        { class: 'ico3d-layer ico3d-core-pulse', style: 'transform-origin: 24px 24px;' },
        svg('rect', { x: '12', y: '23', width: '5.5', height: '13', rx: '1.8', fill: `url(#${g1})`, stroke: '#E0F2FE', 'stroke-width': '0.9' }),
        svg('rect', { x: '21', y: '17', width: '5.5', height: '19', rx: '1.8', fill: `url(#${g2})`, stroke: '#D1FAE5', 'stroke-width': '0.9' }),
        svg('rect', { x: '30', y: '11', width: '5.5', height: '25', rx: '1.8', fill: `url(#${g1})`, stroke: '#FFFFFF', 'stroke-width': '1' })
      )
    );
  }

  if (/^(trending|growth-curve|up)$/.test(k)) {
    const g1 = `a3d-${k}-tr1-${uid}`;
    return svg(
      'svg',
      base,
      svg('defs', null, lg('tr1', 0, 0, 1, 1, '#F472B6', '#7C3AED')),
      svg('ellipse', { cx: '24', cy: '41', rx: '14', ry: '3', fill: th.shadowFill || '#020617', 'fill-opacity': th.shadowOp || '0.35' }),
      svg('rect', { x: '8', y: '9', width: '32', height: '29', rx: '7.5', fill: th.isLight ? th.surf : '#0F172A', stroke: '#C084FC', 'stroke-width': '1.3' }),
      svg(
        'g',
        { class: 'ico3d-layer ico3d-card-fan-front', style: 'transform-origin: 24px 24px;' },
        svg('polyline', {
          points: '12,31 20,24 26,26 35,14',
          stroke: `url(#${g1})`,
          'stroke-width': '2.6',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
          fill: 'none',
        }),
        svg('polygon', { points: '35,13 36,20 29,14', fill: '#FDE047' })
      )
    );
  }

  if (/^(alert-circle|erosion|warning|alert)$/.test(k)) {
    const g1 = `a3d-${k}-al1-${uid}`;
    return svg(
      'svg',
      base,
      svg('defs', null, lg('al1', 0, 0, 1, 1, '#FB7185', '#BE123C')),
      svg('ellipse', { cx: '24', cy: '41', rx: '14', ry: '3', fill: '#020617', 'fill-opacity': '0.35' }),
      svg(
        'g',
        { class: 'ico3d-layer ico3d-core-pulse', style: 'transform-origin: 24px 23px;' },
        svg('polygon', { points: '24,8 40,24 24,39 8,24', fill: `url(#${g1})`, stroke: '#FECDD3', 'stroke-width': '1.4', 'stroke-linejoin': 'round' }),
        svg('line', { x1: '24', y1: '16', x2: '24', y2: '25', stroke: '#FFFFFF', 'stroke-width': '2.8', 'stroke-linecap': 'round' }),
        svg('circle', { cx: '24', cy: '30', r: '1.9', fill: '#FEF08A' })
      )
    );
  }

  // 1. Moneda / Oro / Diezmo / Inflación (giro axial 3D)
  if (/coin|gold|tithe|church|inflation|resources|money|cash|income/.test(k)) {
    const g1 = `a3d-${k}-m1-${uid}`;
    const g2 = `a3d-${k}-m2-${uid}`;
    return svg(
      'svg',
      base,
      svg('defs', null, lg('m1', 0, 0, 1, 1, '#FEF08A', '#D97706'), lg('m2', 0, 0, 1, 1, '#F59E0B', '#92400E')),
      svg('ellipse', { cx: '24', cy: '41', rx: '14', ry: '3.2', fill: '#020617', 'fill-opacity': '0.35' }),
      svg(
        'g',
        { class: 'ico3d-layer ico3d-coin-spin', style: 'transform-origin: 24px 23px;' },
        svg('ellipse', { cx: '25.5', cy: '24', rx: '14', ry: '14', fill: `url(#${g2})` }),
        svg('circle', { cx: '23.5', cy: '22.5', r: '14', fill: `url(#${g1})`, stroke: '#FEF9C3', 'stroke-width': '1.4' }),
        svg('circle', { cx: '23.5', cy: '22.5', r: '10', stroke: '#B45309', 'stroke-width': '1', 'stroke-opacity': '0.45' }),
        svg('path', { d: 'M23.5 16v13M20.2 19.8c0-1.4 1.5-2.2 3.3-2.2s3.3.8 3.3 2.2-1.5 2.1-3.3 2.5-3.3 1-3.3 2.4 1.5 2.2 3.3 2.2 3.3-.8 3.3-2.2', stroke: '#78350F', 'stroke-width': '2', 'stroke-linecap': 'round' })
      )
    );
  }

  // 2. Tarjetas / Billeteras / Presupuesto (tarjetas en abanico)
  if (/wallet|card|credit|budget|ledger|503020|expense/.test(k)) {
    const g1 = `a3d-${k}-c1-${uid}`;
    const g2 = `a3d-${k}-c2-${uid}`;
    return svg(
      'svg',
      base,
      svg('defs', null, lg('c1', 0, 0, 1, 1, '#67E8F9', '#0284C7'), lg('c2', 0, 0, 1, 1, '#34D399', '#047857')),
      svg('ellipse', { cx: '24', cy: '41', rx: '15', ry: '3', fill: '#020617', 'fill-opacity': '0.35' }),
      svg(
        'g',
        { class: 'ico3d-layer ico3d-card-fan-back', style: 'transform-origin: 18px 32px;' },
        svg('rect', { x: '9', y: '13', width: '28', height: '18', rx: '4', fill: `url(#${g2})`, stroke: '#A7F3D0', 'stroke-width': '1' })
      ),
      svg(
        'g',
        { class: 'ico3d-layer ico3d-card-fan-front', style: 'transform-origin: 18px 34px;' },
        svg('rect', { x: '11', y: '17', width: '29', height: '19', rx: '4.5', fill: `url(#${g1})`, stroke: '#E0F2FE', 'stroke-width': '1.3' }),
        svg('rect', { x: '11', y: '21.5', width: '29', height: '4', fill: '#0F172A', 'fill-opacity': '0.35' }),
        svg('rect', { x: '15.5', y: '28', width: '7', height: '4.5', rx: '1.2', fill: '#FDE047' })
      )
    );
  }

  // 3. Libros / Estudio / Intelecto / Lore / Wiki (páginas pasando)
  if (/book|study|intellect|lore|codex|doc|writing/.test(k)) {
    const g1 = `a3d-${k}-bk1-${uid}`;
    const g2 = `a3d-${k}-bk2-${uid}`;
    return svg(
      'svg',
      base,
      svg('defs', null, lg('bk1', 0, 0, 1, 1, '#818CF8', '#4F46E5'), lg('bk2', 0, 0, 1, 1, '#F8FAFC', '#C7D2FE')),
      svg('ellipse', { cx: '24', cy: '41', rx: '16', ry: '3.2', fill: '#020617', 'fill-opacity': '0.34' }),
      svg('polygon', { points: '6,21 24,26 42,21 42,35 24,40 6,35', fill: `url(#${g1})`, stroke: '#C7D2FE', 'stroke-width': '1.1' }),
      svg('polygon', { points: '8,18 24,23 24,35 8,30', fill: `url(#${g2})` }),
      svg('polygon', { points: '40,18 24,23 24,35 40,30', fill: '#E0E7FF' }),
      svg(
        'g',
        { class: 'ico3d-layer ico3d-book-flip', style: 'transform-origin: 24px 28px;' },
        svg('polygon', { points: '24,22 36,13 37,27 24,34', fill: '#FFFFFF', 'fill-opacity': '0.92', stroke: '#A5B4FC', 'stroke-width': '0.9' })
      )
    );
  }

  // 0c. Íconos 3D únicos para Desarrollo Personal (Enfoque/Rayo, Brújula/Objetivos, Calendario, Llama/Hábitos, Contactos)
  if (/^(zap|focus|today|bolt|sprint)$/.test(k)) {
    const g1 = `a3d-${k}-zp1-${uid}`;
    const g2 = `a3d-${k}-zp2-${uid}`;
    return svg(
      'svg',
      base,
      svg('defs', null, lg('zp1', 0, 0, 1, 1, '#38BDF8', '#2563EB'), lg('zp2', 0, 0, 1, 1, '#FEF08A', '#F59E0B')),
      svg('ellipse', { cx: '24', cy: '41', rx: '14', ry: '3', fill: '#020617', 'fill-opacity': '0.32' }),
      svg('circle', { cx: '24', cy: '23', r: '15.5', fill: `url(#${g1})`, stroke: '#BAE6FD', 'stroke-width': '1.3' }),
      svg('polygon', { points: '26,10 15,25 23,25 21,36 33,21 25,21', fill: `url(#${g2})`, stroke: '#FEF9C3', 'stroke-width': '1.1', 'stroke-linejoin': 'round' })
    );
  }

  if (/^(compass|objectives|missions|map|tree)$/.test(k)) {
    const g1 = `a3d-${k}-cp1-${uid}`;
    const g2 = `a3d-${k}-cp2-${uid}`;
    return svg(
      'svg',
      { ...base, class: `${base.class} ico3d-anim-compass` },
      svg('defs', null, lg('cp1', 0, 0, 1, 1, '#FBBF24', '#B45309'), lg('cp2', 0, 0, 1, 1, '#34D399', '#047857')),
      svg('ellipse', { cx: '24', cy: '41', rx: '14', ry: '3', fill: '#020617', 'fill-opacity': '0.32' }),
      svg('circle', { cx: '24', cy: '23', r: '15.5', fill: `url(#${g1})`, stroke: '#FEF3C7', 'stroke-width': '1.4' }),
      svg('circle', { cx: '24', cy: '23', r: '11.5', fill: '#0F172A', 'fill-opacity': '0.82', stroke: '#FDE68A', 'stroke-width': '1' }),
      svg(
        'g',
        { class: 'ico3d-compass-needle', style: 'transform-origin: 24px 23px; transform-box: fill-box;' },
        svg('polygon', { points: '24,13 28,23 24,25 20,23', fill: '#FB7185' }),
        svg('polygon', { points: '24,33 28,23 24,21 20,23', fill: `url(#${g2})` })
      ),
      svg('circle', { cx: '24', cy: '23', r: '2.2', fill: '#FEF9C3' })
    );
  }

  if (/^(calendar|schedule|timeline-cal)$/.test(k)) {
    const g1 = `a3d-${k}-ca1-${uid}`;
    const g2 = `a3d-${k}-ca2-${uid}`;
    return svg(
      'svg',
      { ...base, class: `${base.class} ico3d-anim-calendar` },
      svg('defs', null, lg('ca1', 0, 0, 1, 1, '#34D399', '#059669'), lg('ca2', 0, 0, 1, 1, '#F8FAFC', '#CBD5E1')),
      svg('ellipse', { cx: '24', cy: '41', rx: '15', ry: '3', fill: '#020617', 'fill-opacity': '0.32' }),
      svg('rect', { x: '8', y: '11', width: '32', height: '27', rx: '6', fill: `url(#${g2})`, stroke: '#94A3B8', 'stroke-width': '1.2' }),
      svg('path', { d: 'M8 17c0-3.3 2.7-6 6-6h20c3.3 0 6 2.7 6 6v3H8v-3Z', fill: `url(#${g1})` }),
      svg('rect', { x: '15', y: '7', width: '3.4', height: '7', rx: '1.7', fill: '#E2E8F0' }),
      svg('rect', { x: '29.6', y: '7', width: '3.4', height: '7', rx: '1.7', fill: '#E2E8F0' }),
      svg('rect', { x: '13', y: '24', width: '5', height: '4.2', rx: '1.2', fill: '#64748B' }),
      svg('rect', { class: 'ico3d-cal-today-dot', x: '21.5', y: '24', width: '5', height: '4.2', rx: '1.2', fill: '#10B981', style: 'transform-origin: 24px 26px; transform-box: fill-box;' }),
      svg('rect', { x: '30', y: '24', width: '5', height: '4.2', rx: '1.2', fill: '#64748B' }),
      svg('rect', { x: '13', y: '30.5', width: '5', height: '4.2', rx: '1.2', fill: '#64748B' }),
      svg('rect', { x: '21.5', y: '30.5', width: '5', height: '4.2', rx: '1.2', fill: '#64748B' })
    );
  }

  if (/^(flame|habits|streak|repeat)$/.test(k)) {
    const g1 = `a3d-${k}-fl1-${uid}`;
    const g2 = `a3d-${k}-fl2-${uid}`;
    return svg(
      'svg',
      { ...base, class: `${base.class} ico3d-anim-flame`, 'data-living-flame': '1' },
      svg('defs', null, lg('fl1', 0, 0, 0, 1, '#FB923C', '#DC2626'), lg('fl2', 0, 0, 0, 1, '#FEF08A', '#F59E0B')),
      svg('ellipse', { cx: '24', cy: '41', rx: '13', ry: '3', fill: '#020617', 'fill-opacity': '0.32' }),
      svg('path', {
        class: 'ico3d-flame-outer',
        style: 'transform-origin: 24px 37px; transform-box: fill-box;',
        d: 'M24 7c3.5 5.2 11 10.6 11 19a11 11 0 1 1-22 0c0-4.6 2.3-8.6 5.2-11.8.4 2.7 1.8 4.4 3.4 4.8-.6-4.1.6-8.4 2.4-12Z',
        fill: `url(#${g1})`,
        stroke: '#FED7AA',
        'stroke-width': '1.2',
        'stroke-linejoin': 'round',
      }),
      svg('path', {
        class: 'ico3d-flame-mid',
        style: 'transform-origin: 24px 35px; transform-box: fill-box;',
        d: 'M24 19c2.6 3.2 5.8 6 5.8 10a5.8 5.8 0 1 1-11.6 0c0-2.8 2-6 5.8-10Z',
        fill: `url(#${g2})`,
      }),
      svg('path', {
        class: 'ico3d-flame-core',
        style: 'transform-origin: 24px 34px; transform-box: fill-box;',
        d: 'M24 25c1.3 1.7 2.8 3.2 2.8 5.3a2.8 2.8 0 1 1-5.6 0c0-1.6 1-3.3 2.8-5.3Z',
        fill: '#FFFBEB',
      })
    );
  }

  if (/^(roulette|wheel|spinner|dice)$/.test(k)) {
    const g1 = `a3d-${k}-rl1-${uid}`;
    return svg(
      'svg',
      { ...base, class: `${base.class} ico3d-anim-roulette` },
      svg('defs', null, lg('rl1', 0, 0, 1, 1, '#F8FAFC', '#94A3B8')),
      svg('ellipse', { cx: '24', cy: '41', rx: '14', ry: '3', fill: '#020617', 'fill-opacity': '0.32' }),
      svg(
        'g',
        { class: 'ico3d-roulette-wheel', style: 'transform-origin: 24px 23px; transform-box: fill-box;' },
        svg('circle', { cx: '24', cy: '23', r: '15.5', fill: '#0F172A', stroke: `url(#${g1})`, 'stroke-width': '2' }),
        svg('path', { d: 'M24 23 L24 9 A14 14 0 0 1 36.1 16 Z', fill: '#8B5CF6' }),
        svg('path', { d: 'M24 23 L36.1 16 A14 14 0 0 1 36.1 30 Z', fill: '#38BDF8' }),
        svg('path', { d: 'M24 23 L36.1 30 A14 14 0 0 1 24 37 Z', fill: '#34D399' }),
        svg('path', { d: 'M24 23 L24 37 A14 14 0 0 1 11.9 30 Z', fill: '#F59E0B' }),
        svg('path', { d: 'M24 23 L11.9 30 A14 14 0 0 1 11.9 16 Z', fill: '#FB7185' }),
        svg('path', { d: 'M24 23 L11.9 16 A14 14 0 0 1 24 9 Z', fill: '#6366F1' }),
        svg('circle', { cx: '24', cy: '23', r: '4.2', fill: '#F8FAFC', stroke: '#0F172A', 'stroke-width': '1.2' })
      ),
      svg('polygon', { points: '24,11 20.8,5.5 27.2,5.5', fill: '#FDE047', stroke: '#78350F', 'stroke-width': '0.8' })
    );
  }

  if (/^(users|contacts|friends|people)$/.test(k)) {
    const g1 = `a3d-${k}-us1-${uid}`;
    const g2 = `a3d-${k}-us2-${uid}`;
    return svg(
      'svg',
      base,
      svg('defs', null, lg('us1', 0, 0, 1, 1, '#38BDF8', '#0284C7'), lg('us2', 0, 0, 1, 1, '#A78BFA', '#6D28D9')),
      svg('ellipse', { cx: '24', cy: '41', rx: '15', ry: '3', fill: '#020617', 'fill-opacity': '0.32' }),
      svg('circle', { cx: '31', cy: '17', r: '5.2', fill: `url(#${g2})`, stroke: '#DDD6FE', 'stroke-width': '1.1' }),
      svg('path', { d: 'M24 35c0-4.8 3.2-8.2 7.5-8.2S39 30.2 39 35v2H24v-2Z', fill: `url(#${g2})`, stroke: '#DDD6FE', 'stroke-width': '1.1' }),
      svg('circle', { cx: '18', cy: '16', r: '6', fill: `url(#${g1})`, stroke: '#E0F2FE', 'stroke-width': '1.2' }),
      svg('path', { d: 'M8 36c0-5.5 4.2-9.5 10-9.5s10 4 10 9.5v2H8v-2Z', fill: `url(#${g1})`, stroke: '#E0F2FE', 'stroke-width': '1.2' })
    );
  }

  // 4. Relojes / Reloj de arena / Disciplina / Línea de tiempo (giro real + arena)
  if (/clock|hourglass|discipline|event|timer|chrono/.test(k)) {
    const g1 = `a3d-${k}-cl1-${uid}`;
    return svg(
      'svg',
      base,
      svg('defs', null, lg('cl1', 0, 0, 1, 1, '#C4B5FD', '#6D28D9')),
      svg('ellipse', { cx: '24', cy: '41', rx: '14', ry: '3', fill: th.shadowFill || '#020617', 'fill-opacity': th.shadowOp || '0.35' }),
      svg(
        'g',
        { class: 'ico3d-layer ico3d-hourglass-turn', style: 'transform-origin: 24px 23px;' },
        svg('circle', { cx: '24', cy: '23', r: '15.5', fill: `url(#${g1})`, stroke: '#EDE9FE', 'stroke-width': '1.4' }),
        svg('circle', { cx: '24', cy: '23', r: '11.5', fill: th.isLight ? th.plateInk : '#0F172A', 'fill-opacity': th.isLight ? '0.68' : '0.45', stroke: '#A78BFA', 'stroke-width': '1' }),
        svg('path', { d: 'M19 16.5h10l-4 5.5 4 5.5H19l4-5.5-4-5.5Z', fill: '#FDE047', 'fill-opacity': '0.9' }),
        svg('line', { x1: '24', y1: '23', x2: '29', y2: '19', stroke: '#FFFFFF', 'stroke-width': '1.8', 'stroke-linecap': 'round' })
      )
    );
  }

  // 5. Bóvedas / Engranajes / Impuestos / BI / Estrategia (rotación mecánica)
  if (/vault|gear|taxes|bi|strategy|settings|shield|lock/.test(k)) {
    const g1 = `a3d-${k}-gr1-${uid}`;
    const g2 = `a3d-${k}-gr2-${uid}`;
    return svg(
      'svg',
      base,
      svg('defs', null, lg('gr1', 0, 0, 1, 1, '#94A3B8', '#334155'), lg('gr2', 0, 0, 1, 1, '#38BDF8', '#0284C7')),
      svg('ellipse', { cx: '24', cy: '41', rx: '14', ry: '3', fill: th.shadowFill || '#020617', 'fill-opacity': th.shadowOp || '0.36' }),
      svg('rect', { x: '9', y: '9', width: '30', height: '30', rx: '8', fill: th.isLight ? th.surf : '#0F172A', stroke: th.isLight ? th.pri : '#475569', 'stroke-width': '1.4' }),
      svg(
        'g',
        { class: 'ico3d-layer ico3d-gear-spin', style: 'transform-origin: 24px 24px;' },
        svg('path', {
          d: 'M22 12h4l1 3a9 9 0 0 1 2.7 1.1l2.6-1.4 2.8 2.8-1.4 2.6c.4.8.8 1.7 1.1 2.7l3 1v4l-3 1a9 9 0 0 1-1.1 2.7l1.4 2.6-2.8 2.8-2.6-1.4a9 9 0 0 1-2.7 1.1l-1 3h-4l-1-3a9 9 0 0 1-2.7-1.1l-2.6 1.4-2.8-2.8 1.4-2.6a9 9 0 0 1-1.1-2.7l-3-1v-4l3-1c.3-1 .7-1.9 1.1-2.7l-1.4-2.6 2.8-2.8 2.6 1.4a9 9 0 0 1 2.7-1.1l1-3Z',
          fill: `url(#${g1})`,
          stroke: '#E2E8F0',
          'stroke-width': '1',
        })
      ),
      svg('circle', { cx: '24', cy: '24', r: '5.5', fill: `url(#${g2})`, stroke: '#E0F2FE', 'stroke-width': '1.2' })
    );
  }

  // 6. Mancuernas / Vitalidad / Fuerza / Hábitos / Energía (latido de núcleo)
  if (/vitality|strength|health|habit|flame|heart|energy|fitness/.test(k)) {
    const g1 = `a3d-${k}-vt1-${uid}`;
    return svg(
      'svg',
      base,
      svg('defs', null, lg('vt1', 0, 0, 1, 1, '#34D399', '#059669')),
      svg('ellipse', { cx: '24', cy: '41', rx: '14', ry: '3', fill: '#020617', 'fill-opacity': '0.35' }),
      svg(
        'g',
        { class: 'ico3d-layer ico3d-core-pulse', style: 'transform-origin: 24px 23px;' },
        svg('rect', { x: '9', y: '17', width: '6', height: '12', rx: '2.5', fill: `url(#${g1})`, stroke: '#D1FAE5', 'stroke-width': '1.1' }),
        svg('rect', { x: '33', y: '17', width: '6', height: '12', rx: '2.5', fill: `url(#${g1})`, stroke: '#D1FAE5', 'stroke-width': '1.1' }),
        svg('rect', { x: '15', y: '21', width: '18', height: '4.5', rx: '2', fill: '#E2E8F0' }),
        svg('circle', { cx: '24', cy: '23', r: '5', fill: '#FDE047', stroke: '#FEF9C3', 'stroke-width': '1.1' })
      )
    );
  }

  // 7. Lupas / Búsqueda / Escaneo / Insights (lupa con barrido radar)
  if (/search|scan|radar|inspect|wikipedia|filter/.test(k)) {
    const g1 = `a3d-${k}-sr1-${uid}`;
    return svg(
      'svg',
      base,
      svg('defs', null, lg('sr1', 0, 0, 1, 1, '#38BDF8', '#0369A1')),
      svg('ellipse', { cx: '24', cy: '41', rx: '14', ry: '3', fill: '#020617', 'fill-opacity': '0.35' }),
      svg(
        'g',
        { class: 'ico3d-layer ico3d-radar-sweep', style: 'transform-origin: 21px 21px;' },
        svg('circle', { cx: '21', cy: '21', r: '12', fill: `url(#${g1})`, 'fill-opacity': '0.35', stroke: '#7DD3FC', 'stroke-width': '2.2' }),
        svg('line', { x1: '21', y1: '21', x2: '30', y2: '16', stroke: '#38BDF8', 'stroke-width': '2', 'stroke-linecap': 'round' }),
        svg('circle', { cx: '21', cy: '21', r: '3', fill: '#E0F2FE' })
      ),
      svg('line', { x1: '30', y1: '30', x2: '39', y2: '39', stroke: '#94A3B8', 'stroke-width': '4', 'stroke-linecap': 'round' })
    );
  }

  // 8. Nodos orbitales / Creatividad / Social / Atlas / Geografía / Facciones / O-8
  const g1 = `a3d-${k}-ob1-${uid}`;
  const g2 = `a3d-${k}-ob2-${uid}`;
  return svg(
    'svg',
    base,
    svg('defs', null, lg('ob1', 0, 0, 1, 1, '#38BDF8', '#2563EB'), lg('ob2', 0, 0, 1, 1, '#F472B6', '#7C3AED')),
    svg('ellipse', { cx: '24', cy: '41', rx: '14', ry: '3', fill: '#020617', 'fill-opacity': '0.35' }),
    svg(
      'g',
      { class: 'ico3d-layer ico3d-orbit-spin', style: 'transform-origin: 24px 23px;' },
      svg('ellipse', { cx: '24', cy: '23', rx: '16', ry: '7', transform: 'rotate(-26 24 23)', stroke: '#7DD3FC', 'stroke-width': '1.4', fill: 'none' }),
      svg('ellipse', { cx: '24', cy: '23', rx: '16', ry: '7', transform: 'rotate(26 24 23)', stroke: '#C084FC', 'stroke-width': '1.2', fill: 'none' }),
      svg('circle', { cx: '38', cy: '17', r: '2.4', fill: '#FDE047' }),
      svg('circle', { cx: '10', cy: '29', r: '2.2', fill: '#38BDF8' })
    ),
    svg('circle', { cx: '24', cy: '23', r: '7.5', fill: `url(#${g1})`, stroke: '#E0F2FE', 'stroke-width': '1.4' }),
    svg('circle', { cx: '24', cy: '23', r: '3.2', fill: `url(#${g2})` })
  );
}
