/* Paginación automática real según tamaño de hoja y márgenes activos. */
window.StrataPagination = (() => {
  let timer = null;
  let running = false;
  let hooked = false;

  function isEnabled() {
    if (typeof state === "undefined" || !state?.config?.page) return false;
    if (state.ui?.homeOpen || state.ui?.planningView) return false;
    if (state.config.page.view_mode !== "pages") return false;
    return state.config.page.auto_pagination !== false;
  }

  function isEditorialProtected(node) {
    return Boolean(
      node &&
        node.nodeType === 1 &&
        (node.classList.contains("footnotes-section") ||
          node.classList.contains("strata-manual-break") ||
          node.dataset.manualBreak === "true")
    );
  }

  function getFlowChildren(ed) {
    return Array.from(ed.childNodes).filter((node) => {
      if (node.nodeType === 3) return node.textContent.length > 0;
      if (node.nodeType !== 1) return false;
      if (node.classList.contains("footnotes-section")) return false;
      return true;
    });
  }

  function normalizeLooseTextNodes(ed) {
    for (const node of Array.from(ed.childNodes)) {
      if (node.nodeType === 3 && node.textContent.length > 0) {
        const p = document.createElement("p");
        ed.insertBefore(p, node);
        p.appendChild(node);
      }
    }
  }

  function getScaleRatio(ed) {
    if (!ed || !ed.clientHeight) return 1;
    const rect = ed.getBoundingClientRect();
    const ratio = rect.height / ed.clientHeight;
    return ratio > 0.1 && Number.isFinite(ratio) ? ratio : 1;
  }

  function getUsableBottom(ed) {
    const cs = getComputedStyle(ed);
    const padB = parseFloat(cs.paddingBottom) || 0;
    return Math.max(40, ed.clientHeight - padB);
  }

  function editorOverflows(ed) {
    if (!ed || !ed.isConnected) return false;
    const cols = parseInt(getComputedStyle(ed).columnCount, 10) || 1;
    if (cols > 1) {
      return ed.scrollWidth > ed.clientWidth + 2 || ed.scrollHeight > ed.clientHeight + 2;
    }
    const blocks = Array.from(ed.children).filter(
      (el) => !el.classList.contains("footnotes-section") && !el.classList.contains("strata-manual-break")
    );
    if (!blocks.length) return false;
    const limit = getUsableBottom(ed);
    const last = blocks[blocks.length - 1];
    return last.offsetTop + last.offsetHeight > limit + 1;
  }

  function countEditorLength(ed) {
    let total = 0;
    const walker = document.createTreeWalker(ed, NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        if (n.parentElement?.closest('[contenteditable="false"], .footnotes-section')) {
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    let node;
    while ((node = walker.nextNode())) {
      total += node.data.length;
    }
    return total;
  }

  function getPointCharOffset(ed, targetNode, targetOffset) {
    if (!ed.contains(targetNode)) return 0;
    const r = document.createRange();
    r.selectNodeContents(ed);
    try {
      r.setEnd(targetNode, targetOffset);
    } catch (_e) {
      return 0;
    }
    const frag = r.cloneContents();
    frag.querySelectorAll?.('[contenteditable="false"], .footnotes-section').forEach((n) => n.remove());
    return (frag.textContent || "").length;
  }

  function captureSheetSelection() {
    const sel = window.getSelection();
    const editors = Array.from(document.querySelectorAll("#pages-stack .page-editor"));
    const activeEl = document.activeElement;
    const focused = Boolean(activeEl && activeEl.closest?.("#pages-stack .page-editor"));
    if (!sel || sel.rangeCount === 0) return { focused, start: null, end: null };
    const range = sel.getRangeAt(0);
    const startEd = (range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement)?.closest?.(".page-editor");
    const endEd = (range.endContainer.nodeType === 1 ? range.endContainer : range.endContainer.parentElement)?.closest?.(".page-editor");
    if (!startEd || !editors.includes(startEd)) return { focused, start: null, end: null };

    let startTotal = 0;
    for (const ed of editors) {
      if (ed === startEd) {
        startTotal += getPointCharOffset(ed, range.startContainer, range.startOffset);
        break;
      }
      startTotal += countEditorLength(ed);
    }

    let endTotal = startTotal;
    if (!range.collapsed && endEd && editors.includes(endEd)) {
      endTotal = 0;
      for (const ed of editors) {
        if (ed === endEd) {
          endTotal += getPointCharOffset(ed, range.endContainer, range.endOffset);
          break;
        }
        endTotal += countEditorLength(ed);
      }
    }
    return { focused, start: startTotal, end: endTotal };
  }

  function resolveCharPosition(editors, charTotal) {
    let remaining = Math.max(0, charTotal);
    let lastValid = null;
    for (let i = 0; i < editors.length; i++) {
      const ed = editors[i];
      const walker = document.createTreeWalker(ed, NodeFilter.SHOW_TEXT, {
        acceptNode(n) {
          if (n.parentElement?.closest('[contenteditable="false"], .footnotes-section')) {
            return NodeFilter.FILTER_REJECT;
          }
          return NodeFilter.FILTER_ACCEPT;
        },
      });
      let node;
      while ((node = walker.nextNode())) {
        const len = node.data.length;
        if (remaining <= len) {
          return { ed, pageIdx: i, node, offset: remaining };
        }
        remaining -= len;
        lastValid = { ed, pageIdx: i, node, offset: len };
      }
    }
    if (lastValid) return lastValid;
    const first = editors[0];
    return first ? { ed: first, pageIdx: 0, node: first, offset: 0 } : null;
  }

  function restoreSheetSelection(snap) {
    if (!snap || snap.start === null) return;
    const editors = Array.from(document.querySelectorAll("#pages-stack .page-editor"));
    if (!editors.length) return;
    const p1 = resolveCharPosition(editors, snap.start);
    const p2 = snap.end === snap.start ? p1 : resolveCharPosition(editors, snap.end);
    if (!p1 || !p2) return;
    try {
      if (snap.focused && document.activeElement !== p1.ed) {
        p1.ed.focus({ preventScroll: true });
      }
      const range = document.createRange();
      range.setStart(p1.node, p1.offset);
      range.setEnd(p2.node, p2.offset);
      const sel = window.getSelection();
      if (sel) {
        sel.removeAllRanges();
        sel.addRange(range);
      }
      if (typeof lastCaretRange !== "undefined") {
        lastCaretRange = range.cloneRange();
      }
      if (state?.ui) {
        state.ui.activePageIndex = p1.pageIdx;
      }
      const targetBlock = p1.node.nodeType === 1 ? p1.node : p1.node.parentElement;
      if (snap.focused && targetBlock?.scrollIntoView) {
        targetBlock.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
    } catch (_e) {}
  }

  function ensureNextPageEditor(editors, idx) {
    if (idx + 1 < editors.length) return editors[idx + 1];
    const stack = document.getElementById("pages-stack");
    const sheet = typeof getActiveSheet === "function" ? getActiveSheet() : null;
    if (!stack || !sheet) return null;

    const templatePage = stack.querySelector(".a4-page");
    if (!templatePage) return null;

    const newPage = document.createElement("div");
    newPage.className = "a4-page";
    newPage.dataset.pageIndex = String(idx + 1);

    const meta = document.createElement("div");
    meta.className = "page-meta";
    const metaLabel = document.createElement("span");
    metaLabel.textContent = sheet.title || "Capítulo";
    meta.appendChild(metaLabel);

    const ed = document.createElement("div");
    ed.className = "page-editor rich-editor";
    ed.contentEditable = "true";
    ed.spellcheck = Boolean(state?.config?.editor?.live_spell !== false);
    ed.dataset.pageIndex = String(idx + 1);
    const firstEd = editors[0];
    if (firstEd) {
      ed.lang = firstEd.lang || state?.config?.language || "es";
    }

    const foot = document.createElement("div");
    foot.className = "page-foot";
    const numSpan = document.createElement("span");
    numSpan.className = "page-num";
    foot.appendChild(numSpan);

    newPage.append(meta, ed, foot);
    stack.appendChild(newPage);
    if (typeof bindRichEditorEvents === "function") {
      bindRichEditorEvents(ed);
    }
    editors.push(ed);
    return ed;
  }

  function moveManualBreaksForward(ed, nextGetter) {
    const breakEl = ed.querySelector(":scope > .page-break");
    if (!breakEl) return false;
    const after = [];
    let cur = breakEl.nextSibling;
    while (cur) {
      const nxt = cur.nextSibling;
      if (!(cur.nodeType === 1 && cur.classList.contains("footnotes-section"))) {
        after.push(cur);
      }
      cur = nxt;
    }
    breakEl.remove();
    const nextEd = nextGetter();
    if (!nextEd) return false;
    const marker = document.createElement("div");
    marker.className = "strata-manual-break";
    marker.dataset.manualBreak = "true";
    marker.contentEditable = "false";
    const anchor = nextEd.firstChild;
    nextEd.insertBefore(marker, anchor);
    for (const node of after) {
      nextEd.insertBefore(node, anchor);
    }
    if (!ed.querySelector("p, h1, h2, h3, ul, ol, blockquote, pre, table, figure, img")) {
      const p = document.createElement("p");
      p.innerHTML = "<br>";
      ed.appendChild(p);
    }
    return true;
  }

  function splitSingleOversizedParagraph(ed, block, nextEd) {
    if (!block || !["P", "DIV"].includes(block.tagName)) return false;
    if (block.querySelector("table, img, figure, .editorial-cover, .strata-manual-break")) return false;

    const textNodes = [];
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    let n;
    let totalLen = 0;
    while ((n = walker.nextNode())) {
      if (n.data.length > 0) {
        textNodes.push({ node: n, start: totalLen, end: totalLen + n.data.length });
        totalLen += n.data.length;
      }
    }
    if (totalLen < 12) return false;

    const fullText = textNodes.map((t) => t.node.data).join("");
    const limitPx = getUsableBottom(ed);
    const edTop = ed.getBoundingClientRect().top;
    const scale = getScaleRatio(ed);

    function fitsAtOffset(charOff) {
      if (charOff <= 0) return true;
      const hit = textNodes.find((t) => charOff <= t.end) || textNodes[textNodes.length - 1];
      const localOff = Math.max(0, Math.min(hit.node.data.length, charOff - hit.start));
      const r = document.createRange();
      r.setStart(textNodes[0].node, 0);
      r.setEnd(hit.node, localOff);
      const rects = r.getClientRects();
      if (!rects.length) return true;
      const bottomRect = rects[rects.length - 1].bottom;
      return (bottomRect - edTop) / scale <= limitPx;
    }

    let lo = 1;
    let hi = totalLen - 1;
    let best = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (fitsAtOffset(mid)) {
        best = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    if (best < 4) return false;

    // Retroceder al último espacio para no partir una palabra por la mitad
    let splitAt = best;
    const prevSpace = fullText.lastIndexOf(" ", best);
    if (prevSpace > 4 && best - prevSpace < 48) {
      splitAt = prevSpace + 1;
    }
    if (splitAt >= totalLen - 1) return false;

    const hit = textNodes.find((t) => splitAt <= t.end) || textNodes[textNodes.length - 1];
    const localOff = Math.max(0, Math.min(hit.node.data.length, splitAt - hit.start));

    const tailRange = document.createRange();
    tailRange.setStart(hit.node, localOff);
    tailRange.setEnd(block, block.childNodes.length);
    const frag = tailRange.extractContents();
    if (!frag.textContent && !frag.querySelector("*")) return false;

    const tailP = document.createElement("p");
    tailP.dataset.splitCont = "1";
    tailP.appendChild(frag);
    if (!tailP.textContent && !tailP.querySelector("*")) {
      tailP.innerHTML = "<br>";
    }

    // Conservar compatibilidad si la página siguiente comenzaba con un salto manual
    const firstNext = nextEd.firstElementChild;
    const insertBeforeNode =
      firstNext && firstNext.dataset.manualBreak === "true" ? firstNext.nextSibling : nextEd.firstChild;
    nextEd.insertBefore(tailP, insertBeforeNode);
    return true;
  }

  function mergeSplitPairIfFits(ed, nextEd) {
    const last = ed.lastElementChild;
    const first = nextEd.firstElementChild;
    if (!last || !first) return false;
    if (first.dataset.manualBreak === "true") return false;
    if (last.tagName !== "P" || first.tagName !== "P" || first.dataset.splitCont !== "1") return false;
    const moved = Array.from(first.childNodes);
    const prevLen = last.childNodes.length;
    moved.forEach((cn) => last.appendChild(cn));
    if (!editorOverflows(ed)) {
      first.remove();
      return true;
    }
    // Revertir si se desborda al reunir todo; también es seguro dejar split
    while (last.childNodes.length > prevLen) {
      first.appendChild(last.childNodes[prevLen]);
    }
    return false;
  }

  function isEditorEffectivelyEmpty(ed) {
    if (!ed) return true;
    if (ed.querySelector("img, table, figure, hr, .strata-manual-break")) return false;
    return !(ed.textContent || "").replace(/\u200b|\u00a0/g, "").trim();
  }

  function updatePageNumbersAndSync(editors) {
    const pageCount = editors.length;
    const pages = document.querySelectorAll("#pages-stack .a4-page");
    pages.forEach((pg, idx) => {
      pg.dataset.pageIndex = String(idx);
      const ed = pg.querySelector(".page-editor");
      if (ed) ed.dataset.pageIndex = String(idx);
      const num = pg.querySelector(".page-foot .page-num");
      if (num) num.textContent = `Página ${idx + 1} de ${pageCount}`;
    });
    if (typeof syncDOMPagesToState === "function") {
      syncDOMPagesToState();
    }
    if (typeof window.StrataV8?.chrome === "function") {
      window.StrataV8.chrome();
    }
  }

  function paginateNow() {
    if (running || !isEnabled()) return false;
    const stack = document.getElementById("pages-stack");
    if (!stack || stack.classList.contains("continuous")) return false;
    const initialEditors = Array.from(stack.querySelectorAll(".page-editor"));
    if (!initialEditors.length) return false;

    running = true;
    const caretSnap = captureSheetSelection();
    const initialCount = initialEditors.length;
    let changed = false;

    try {
      const editors = Array.from(stack.querySelectorAll(".page-editor"));

      // Fase 1: desbordamientos hacia adelante + saltos manuales
      let guard = 0;
      for (let i = 0; i < editors.length && guard < 240; i++) {
        const ed = editors[i];
        normalizeLooseTextNodes(ed);

        if (moveManualBreaksForward(ed, () => ensureNextPageEditor(editors, i))) {
          changed = true;
        }

        while (editorOverflows(ed) && guard < 240) {
          guard++;
          const flow = getFlowChildren(ed).filter((n) => !isEditorialProtected(n));
          if (!flow.length) break;
          const nextEd = ensureNextPageEditor(editors, i);
          if (!nextEd) break;

          if (flow.length > 1) {
            const tail = flow[flow.length - 1];
            const firstNext = nextEd.firstElementChild;
            const anchor =
              firstNext && firstNext.dataset.manualBreak === "true" ? firstNext.nextSibling : nextEd.firstChild;
            nextEd.insertBefore(tail, anchor);
            changed = true;
          } else {
            if (!splitSingleOversizedParagraph(ed, flow[0], nextEd)) break;
            changed = true;
          }
        }
      }

      // Fase 2: reflujo hacia atrás si el usuario borró texto y quedó lugar libre
      for (let i = 0; i < editors.length - 1 && guard < 360; i++) {
        const ed = editors[i];
        const nextEd = editors[i + 1];
        if (!ed || !nextEd) continue;
        if (nextEd.firstElementChild?.dataset?.manualBreak === "true") continue;

        normalizeLooseTextNodes(nextEd);
        let pulling = true;
        while (pulling && guard < 360) {
          guard++;
          const firstNext = nextEd.firstElementChild;
          if (!firstNext || isEditorialProtected(firstNext)) break;

          if (firstNext.dataset.splitCont === "1" && mergeSplitPairIfFits(ed, nextEd)) {
            changed = true;
            continue;
          }

          ed.appendChild(firstNext);
          if (!editorOverflows(ed)) {
            if (firstNext.dataset?.splitCont === "1") delete firstNext.dataset.splitCont;
            changed = true;
          } else {
            nextEd.insertBefore(firstNext, nextEd.firstChild);
            pulling = false;
          }
        }
      }

      // Fase 3: eliminar páginas vacías sobrantes al final (salvo si contienen el cursor actual)
      while (editors.length > 1) {
        const lastIdx = editors.length - 1;
        const lastEd = editors[lastIdx];
        if (!isEditorEffectivelyEmpty(lastEd)) break;
        const prevChars = editors.slice(0, lastIdx).reduce((acc, e) => acc + countEditorLength(e), 0);
        if (caretSnap.focused && caretSnap.start !== null && caretSnap.start > prevChars && lastIdx === initialCount - 1) {
          break;
        }
        lastEd.closest(".a4-page")?.remove();
        editors.pop();
        changed = true;
      }

      if (changed || editors.length !== initialCount) {
        updatePageNumbersAndSync(editors);
        restoreSheetSelection(caretSnap);
        if (typeof scheduleProjectSave === "function") {
          scheduleProjectSave();
        }
      }
    } finally {
      running = false;
    }
    return changed;
  }

  function schedule(delayMs = 70, immediate = false) {
    clearTimeout(timer);
    if (!isEnabled()) return;
    if (immediate) {
      requestAnimationFrame(() => paginateNow());
      return;
    }
    timer = setTimeout(() => {
      requestAnimationFrame(() => paginateNow());
    }, delayMs);
  }

  function init() {
    if (hooked) return;
    hooked = true;
    if (typeof window.renderPagesStack === "function") {
      const origRender = window.renderPagesStack;
      window.renderPagesStack = function (...args) {
        const out = origRender.apply(this, args);
        if (!running) schedule(35);
        return out;
      };
    }
    if (window.StrataV8 && typeof window.StrataV8.applyPageLayout === "function") {
      const origLayout = window.StrataV8.applyPageLayout;
      window.StrataV8.applyPageLayout = function (...args) {
        const out = origLayout.apply(this, args);
        if (!running) schedule(50);
        return out;
      };
    }
    if (typeof window.changeZoom === "function") {
      const origZoom = window.changeZoom;
      window.changeZoom = function (...args) {
        const out = origZoom.apply(this, args);
        if (!running) schedule(50);
        return out;
      };
    }
    setTimeout(() => paginateNow(), 180);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

  return { init, schedule, paginateNow, isEnabled };
})();
