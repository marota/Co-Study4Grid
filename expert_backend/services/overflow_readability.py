# Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
# This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
# If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
# you can obtain one at http://mozilla.org/MPL/2.0/.
# SPDX-License-Identifier: MPL-2.0

"""Readability controls of the overflow viewer, injected with the overlay.

* The SVG text takes the app's font; a report label gets an outline of the
  canvas colour so it reads across the strokes it sits on.
* **Dim reports under N MW** — a slider over |report|: an edge under the
  threshold is dimmed (an overload never is), and so is a node whose every
  edge is.
* **Fold passive chains** — a run of passive nodes (no production or
  consumption above 1 MW, not a hub, exactly two edges in the same
  direction) between two others reads as one line: the chain's own strokes
  joined, its first report, and a ``+k`` badge listing the folded nodes;
  a click on the badge unfolds that chain. Folded elements are hidden with
  ``visibility`` so the pin overlay still measures them.
* **A selection wins** (a node's neighbourhood, a reconnection loop): what it
  lights stays lit under the threshold, and a folded chain follows it — lit
  with one of its lines, dimmed with the rest otherwise.
* **An unticked layer takes its members off**, as in the app's Geo view —
  the viewer lit an element while ONE of its layers was ticked, so
  unticking Negative left the constrained path's negative lines lit. A line
  now stays lit only while every layer it belongs to is ticked; a node
  while one of its lines is and its node layers (hubs, production,
  consumption) are ticked. Re-applied after the viewer's own handler.
* **Evacuation antennas, unticked, leave the drawing** — the viewer's layer
  toggle only dims, and an antenna's nodes stay drawn through their
  production / consumption layers, so the antenna kept the view as wide.
  Unticked, its edges are hidden (one also on a ticked structural path
  stays), then every node left without a visible edge, and the view fits
  what remains — its ⟲ too; ticked again, the whole graph is back. The
  pin overlay skips what is hidden.

The script reads the upstream viewer's ``MODEL`` (adjacency, node
attributes, layers) and its layer checkboxes; ``expose_view_hook`` gives it
the viewer's pan / zoom state.
"""
from __future__ import annotations

# Flow redispatch drawn in the NAD's Impacts palette (tokens.css
# --signal-delta-positive / --signal-delta-negative, the same in both
# themes): a flow that grows reads orange, one that drops blue, in every
# tab. test_overflow_overlay pins them to tokens.css.
DELTA_POSITIVE = "#ff9800"
DELTA_NEGATIVE = "#2196f3"

STYLE_ID = "cs4g-readability-style"
SCRIPT_ID = "cs4g-readability-script"

# alphaDeesp 0.3.4's layer of the evacuation antennas
# expert_op4grid_recommender stamps (``in_evacuation_antenna``).
ANTENNA_LAYER = "semantic:in_evacuation_antenna"

FONT_STACK = "Inter, system-ui, Avenir, Helvetica, Arial, sans-serif"
CANVAS_LIGHT = "#ffffff"
CANVAS_DARK = "#0c0f13"
TEXT_LIGHT = "#111111"
TEXT_DARK = "#e6e8eb"

_STYLE = """<style id="__STYLE_ID__">
  #stage svg text { font-family: __FONT__ !important; }
  #stage svg g.edge text, #stage svg g.cs4g-fold text {
    paint-order: stroke; stroke: __CANVAS_LIGHT__; stroke-width: 3px;
    stroke-linejoin: round;
  }
  html[data-cs4g-theme="dark"] #stage svg g.edge text,
  html[data-cs4g-theme="dark"] #stage svg g.cs4g-fold text {
    stroke: __CANVAS_DARK__;
  }
  #stage svg g.cs4g-fold text { fill: __TEXT_LIGHT__; font-size: 10px; }
  html[data-cs4g-theme="dark"] #stage svg g.cs4g-fold text.cs4g-fold-report { fill: __TEXT_DARK__; }
  #stage svg .cs4g-below { opacity: var(--dim-opacity, 0.12); }
  #stage svg g.graph.has-selection .cs4g-below.hl { opacity: 1; }
  #stage svg g.graph.has-selection g.cs4g-fold:not(.hl) { opacity: var(--dim-opacity, 0.12); }
  #stage svg .cs4g-folded { visibility: hidden; pointer-events: none; }
  #stage svg .cs4g-hidden { visibility: hidden; pointer-events: none; }
  #stage svg g.cs4g-fold .cs4g-fold-badge { cursor: pointer; }
  #stage svg g.cs4g-fold .cs4g-fold-badge circle {
    fill: __CANVAS_LIGHT__; stroke-width: 2px;
  }
  html[data-cs4g-theme="dark"] #stage svg g.cs4g-fold .cs4g-fold-badge circle { fill: __CANVAS_DARK__; }
  #stage svg g.cs4g-fold .cs4g-fold-badge text { font-weight: 600; stroke-width: 0; }
  html[data-cs4g-theme="dark"] #stage svg g.cs4g-fold .cs4g-fold-badge text { fill: __TEXT_DARK__; }
  #cs4g-readability .row {
    display: flex; align-items: center; gap: 6px;
    margin-bottom: 6px; font-size: 12px; flex-wrap: wrap;
  }
  #cs4g-readability .row-label { flex-basis: 100%; }
  #cs4g-readability input[type=range] { flex: 1; min-width: 90px; }
  #cs4g-readability [data-threshold-value] {
    min-width: 52px; text-align: right; font-variant-numeric: tabular-nums;
  }
  #cs4g-readability label.toggle {
    display: inline-flex; align-items: center; gap: 4px;
    cursor: pointer; user-select: none;
  }
  #cs4g-readability label.toggle.disabled { opacity: 0.45; cursor: default; }
</style>
"""

_SCRIPT = """<script id="__SCRIPT_ID__">
(function() {
  if (typeof MODEL === 'undefined') return;
  const svg = document.querySelector('#stage svg');
  const sidebar = document.getElementById('sidebar');
  if (!svg || !sidebar) return;
  const root = svg.querySelector('g.graph') || svg;
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const PASSIVE_FLOOR_MW = 1.0;
  const PALETTE = { coral: '__DELTA_POSITIVE__', blue: '__DELTA_NEGATIVE__' };
  const flag = function(v) { return String(v).toLowerCase() === 'true'; };

  const edgeEls = {};
  root.querySelectorAll('g.edge').forEach(function(g) { edgeEls[g.id] = g; });
  const nodeEls = {};
  root.querySelectorAll('g.node').forEach(function(g) {
    const name = g.getAttribute('data-name');
    if (name) nodeEls[name] = g;
  });
  const nodeAttrs = {};
  (MODEL.nodes || []).forEach(function(n) { nodeAttrs[n.name] = n.attrs || {}; });
  const edgeModel = {};
  (MODEL.edges || []).forEach(function(e) { edgeModel[e.id] = e; });
  const adjacency = MODEL.adjacency || {};

  function report(g) {
    const v = parseFloat(g.getAttribute('data-attr-capacity'));
    return isFinite(v) ? Math.abs(v) : null;
  }

  // ---- Dim reports under a threshold -------------------------------
  let threshold = 0;
  let maxReport = 0;
  Object.keys(edgeEls).forEach(function(id) {
    const r = report(edgeEls[id]);
    if (r !== null && r > maxReport) maxReport = r;
  });
  function isBelow(id) {
    const g = edgeEls[id];
    if (!g || threshold <= 0 || flag(g.getAttribute('data-attr-is_overload'))) return false;
    const r = report(g);
    return r !== null && r < threshold;
  }
  function applyThreshold() {
    Object.keys(edgeEls).forEach(function(id) {
      edgeEls[id].classList.toggle('cs4g-below', isBelow(id));
    });
    Object.keys(nodeEls).forEach(function(name) {
      const adj = adjacency[name] || [];
      const dim = threshold > 0 && adj.length > 0 && adj.every(function(a) { return isBelow(a.edge); });
      nodeEls[name].classList.toggle('cs4g-below', dim);
    });
    folds.forEach(function(f) {
      if (f.group) f.group.classList.toggle('cs4g-below', isBelow(f.edges[0]));
    });
  }

  // ---- Fold passive chains -------------------------------------------
  function isPassive(name) {
    const a = nodeAttrs[name] || {};
    if (!nodeEls[name] || flag(a.is_hub) || a.shape === 'point' || a.shape === 'diamond') return false;
    const v = parseFloat(a.value);
    if (isFinite(v) && Math.abs(v) >= PASSIVE_FLOOR_MW) return false;
    const adj = adjacency[name] || [];
    if (adj.length !== 2 || adj[0].node === adj[1].node) return false;
    // A swapped-flow edge is drawn as polygons, no stroke to join.
    return adj.every(function(x) {
      const e = edgeModel[x.edge];
      return e && edgeEls[x.edge] && mainPath(edgeEls[x.edge]) && !flag((e.attrs || {}).is_overload);
    });
  }
  const passive = new Set(Object.keys(nodeAttrs).filter(isPassive));
  const seen = new Set();
  function walk(from, step) {
    const edges = [step.edge];
    const nodes = [];
    let cur = step.node;
    while (passive.has(cur) && !seen.has(cur)) {
      seen.add(cur);
      nodes.push(cur);
      const last = edges[edges.length - 1];
      const next = adjacency[cur].find(function(x) { return x.edge !== last; });
      edges.push(next.edge);
      cur = next.node;
    }
    return { edges: edges, nodes: nodes, end: cur };
  }
  // Each chain oriented along its flow: edges[i] runs from nodes[i - 1]
  // (from = nodes[-1]) to nodes[i] (to = nodes[k]).
  const folds = [];
  passive.forEach(function(start) {
    if (seen.has(start)) return;
    seen.add(start);
    const adj = adjacency[start];
    const left = walk(start, adj[0]);
    const right = walk(start, adj[1]);
    let from = left.end, to = right.end;
    if (from === to || passive.has(from) || passive.has(to)) return;
    let nodes = left.nodes.slice().reverse().concat([start], right.nodes);
    let edges = left.edges.slice().reverse().concat(right.edges);
    const chain = [from].concat(nodes, [to]);
    const forward = edges.every(function(id, i) { return edgeModel[id].source === chain[i]; });
    const backward = edges.every(function(id, i) { return edgeModel[id].target === chain[i]; });
    if (!forward && !backward) return;
    if (backward) {
      nodes = nodes.reverse(); edges = edges.reverse();
      const t = from; from = to; to = t;
    }
    folds.push({ from: from, to: to, nodes: nodes, edges: edges, group: null });
  });

  function mainPath(g) { return g.querySelector('path:not(.cs4g-halo)'); }
  function nodeCentre(name) {
    const shape = nodeEls[name] && nodeEls[name].querySelector('ellipse, polygon');
    if (!shape) return null;
    if (shape.tagName.toLowerCase() === 'ellipse') {
      return { x: parseFloat(shape.getAttribute('cx')), y: parseFloat(shape.getAttribute('cy')) };
    }
    const b = shape.getBBox();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  }
  function nodeLabel(name) {
    const a = nodeAttrs[name] || {};
    const label = a.label && a.label !== '\\\\N' ? a.label : name;
    return String(label).replace(/\\\\n/g, ' ');
  }
  function el(tag, attrs) {
    const e = document.createElementNS(SVG_NS, tag);
    Object.keys(attrs).forEach(function(k) { e.setAttribute(k, attrs[k]); });
    return e;
  }

  function fold(f) {
    if (f.group) return;
    const paths = f.edges.map(function(id) { return mainPath(edgeEls[id]); });
    if (paths.some(function(p) { return !p; })) return;
    const d = paths.map(function(p, i) {
      const di = p.getAttribute('d') || '';
      return i === 0 ? di : di.replace(/^\\s*M/, 'L');
    }).join(' ');
    const first = paths[0];
    const raw = first.getAttribute('stroke') || '';
    const stroke = PALETTE[raw] || raw;
    const width = first.getAttribute('stroke-width') || '1';
    const group = el('g', { 'class': 'cs4g-fold' });
    group.appendChild(el('path', { d: d, fill: 'none', stroke: stroke, 'stroke-width': width }));
    const head = edgeEls[f.edges[f.edges.length - 1]].querySelector('polygon');
    if (head) {
      const h = head.cloneNode(true);
      h.setAttribute('fill', stroke); h.setAttribute('stroke', stroke);
      group.appendChild(h);
    }
    const firstLabel = edgeEls[f.edges[0]].querySelector('text');
    if (firstLabel) {
      const t = firstLabel.cloneNode(true);
      t.setAttribute('class', 'cs4g-fold-report');
      t.removeAttribute('fill');
      group.appendChild(t);
    }
    const centre = nodeCentre(f.nodes[Math.floor(f.nodes.length / 2)]);
    if (centre) {
      const badge = el('g', { 'class': 'cs4g-fold-badge' });
      const title = el('title', {});
      title.textContent = 'Folded: ' + f.nodes.map(nodeLabel).join(', ') + ' (click to unfold)';
      badge.appendChild(title);
      badge.appendChild(el('circle', { cx: centre.x, cy: centre.y, r: 9, stroke: stroke }));
      const t = el('text', { x: centre.x, y: centre.y + 3.5, 'text-anchor': 'middle' });
      t.textContent = '+' + f.nodes.length;
      badge.appendChild(t);
      badge.addEventListener('click', function(ev) { ev.stopPropagation(); unfold(f); });
      group.appendChild(badge);
    }
    f.edges.forEach(function(id) { edgeEls[id].classList.add('cs4g-folded'); });
    f.nodes.forEach(function(n) { nodeEls[n].classList.add('cs4g-folded'); });
    root.appendChild(group);
    f.group = group;
    group.classList.toggle('cs4g-below', isBelow(f.edges[0]));
    group.classList.toggle('cs4g-hidden', edgeEls[f.edges[0]].classList.contains('cs4g-hidden'));
    syncFoldSelection();
  }
  function unfold(f) {
    if (!f.group) return;
    f.group.remove();
    f.group = null;
    f.edges.forEach(function(id) { edgeEls[id].classList.remove('cs4g-folded'); });
    f.nodes.forEach(function(n) { nodeEls[n].classList.remove('cs4g-folded'); });
  }
  // The viewer's selection (``has-selection`` on the graph, ``hl`` on what
  // it lights) reaches the folded chains: lit with one of their lines.
  function syncFoldSelection() {
    const selecting = root.classList.contains('has-selection');
    folds.forEach(function(f) {
      if (!f.group) return;
      f.group.classList.toggle('hl', selecting && f.edges.some(function(id) {
        return edgeEls[id].classList.contains('hl');
      }));
    });
  }
  new MutationObserver(syncFoldSelection).observe(root, { attributes: true, attributeFilter: ['class'] });

  // ---- Sidebar section -----------------------------------------------
  const folded = folds.reduce(function(n, f) { return n + f.nodes.length; }, 0);
  const max = Math.max(1, Math.ceil(maxReport));
  const section = document.createElement('section');
  section.id = 'cs4g-readability';
  section.innerHTML =
    '<h2>Readability</h2>'
    + '<div class="row" title="Dim the edges whose report is under this value (overloads stay)">'
    +   '<span class="row-label">Dim reports under</span>'
    +   '<input type="range" min="0" max="' + max + '" step="' + (max > 200 ? 5 : 1) + '" value="0" data-threshold />'
    +   '<span data-threshold-value>0 MW</span>'
    + '</div>'
    + '<div class="row">'
    +   '<label class="toggle' + (folds.length ? '' : ' disabled') + '"'
    +     ' title="Draw each run of passive nodes (no production or consumption, two edges) as one line">'
    +     '<input type="checkbox" data-fold' + (folds.length ? '' : ' disabled') + ' />'
    +     '<span>Fold passive chains (' + folded + ' nodes)</span>'
    +   '</label>'
    + '</div>';
  const selectionHeader = Array.prototype.find.call(
    sidebar.querySelectorAll('h2'),
    function(h) { return h.textContent.trim().toLowerCase() === 'selection'; });
  if (selectionHeader) sidebar.insertBefore(section, selectionHeader);
  else sidebar.appendChild(section);

  const slider = section.querySelector('input[data-threshold]');
  const value = section.querySelector('[data-threshold-value]');
  slider.addEventListener('input', function() {
    threshold = parseFloat(slider.value) || 0;
    value.textContent = threshold + ' MW';
    applyThreshold();
  });
  section.querySelector('input[data-fold]').addEventListener('change', function(ev) {
    folds.forEach(ev.target.checked ? fold : unfold);
  });

  // ---- An unticked layer takes its members off -------------------------
  // The viewer lights an element while ONE of its layers is ticked:
  // unticking Negative left the constrained path's negative lines lit.
  // The app's Geo view rule (overflowGeo.ts dimmedByLayers), applied after
  // the viewer's own: a line stays lit only while every layer it belongs to
  // is ticked; a node while one of its lines is and its node layers (hubs,
  // production, consumption: layers of nodes only) are ticked; a node
  // without a line by its layers, as a line.
  const allLayers = MODEL.layers || [];
  function layerBox(l) {
    return document.getElementById('layer-' + l.key.replace(/[^a-z0-9]/gi, '-'));
  }
  function applyLayers() {
    const boxes = allLayers.map(layerBox);
    if (!boxes.length || boxes.some(function(b) { return !b; })) return;
    const allOn = boxes.every(function(b) { return b.checked; });
    const offEdges = new Set(), heldEdges = new Set(), offNodes = new Set(), heldNodes = new Set();
    const offHeldNodes = new Set();
    allLayers.forEach(function(l, i) {
      const off = !boxes[i].checked;
      const nodeLayer = !(l.edges || []).length;
      (l.edges || []).forEach(function(id) { heldEdges.add(id); if (off) offEdges.add(id); });
      (l.nodes || []).forEach(function(id) {
        heldNodes.add(id);
        if (off) offHeldNodes.add(id);
        if (off && nodeLayer) offNodes.add(id);
      });
    });
    function edgeOff(id) { return !allOn && (offEdges.has(id) || !heldEdges.has(id)); }
    Object.keys(edgeEls).forEach(function(id) { edgeEls[id].classList.toggle('layer-off', edgeOff(id)); });
    Object.keys(nodeEls).forEach(function(name) {
      const adj = adjacency[name] || [];
      const stranded = adj.length
        ? adj.every(function(a) { return edgeOff(a.edge); })
        : !heldNodes.has(name) || offHeldNodes.has(name);
      nodeEls[name].classList.toggle('layer-off', !allOn && (stranded || offNodes.has(name)));
    });
    folds.forEach(function(f) {
      if (f.group) f.group.classList.toggle('layer-off', edgeOff(f.edges[0]));
    });
  }
  // After the viewer's own handlers (on the box, on the buttons); a chain
  // folded later takes its first line's state.
  document.addEventListener('change', function(ev) {
    const t = ev.target;
    if (t && t.id && t.id.indexOf('layer-') === 0) applyLayers();
  });
  document.addEventListener('click', function(ev) {
    const t = ev.target;
    if (t && (t.id === 'layers-select-all' || t.id === 'layers-select-none')) applyLayers();
  });
  section.querySelector('input[data-fold]').addEventListener('change', applyLayers);

  // ---- An unticked evacuation antenna leaves the drawing ---------------
  const antenna = (MODEL.layers || []).find(function(l) { return l.key === '__ANTENNA_LAYER__'; });
  if (!antenna) return;
  const paths = MODEL.layers.filter(function(l) {
    return l !== antenna && !!l.section && l.section === antenna.section;
  });
  const antennaNodes = new Set(antenna.nodes || []);
  function checkbox(l) {
    return document.getElementById('layer-' + l.key.replace(/[^a-z0-9]/gi, '-'));
  }
  const wholeGraph = (svg.getAttribute('viewBox') || '').trim().split(/[\\s,]+/).map(Number);
  let antennaOff = false;

  function applyAntenna() {
    const box = checkbox(antenna);
    const off = !!box && !box.checked;
    if (!off && !antennaOff) return;
    // What a ticked structural path (constrained path, red loops) holds stays.
    const keptNodes = new Set(), keptEdges = new Set();
    paths.forEach(function(l) {
      const b = checkbox(l);
      if (!b || !b.checked) return;
      (l.nodes || []).forEach(function(n) { keptNodes.add(n); });
      (l.edges || []).forEach(function(e) { keptEdges.add(e); });
    });
    const hidden = new Set();
    if (off) (antenna.edges || []).forEach(function(id) { if (!keptEdges.has(id)) hidden.add(id); });
    Object.keys(edgeEls).forEach(function(id) { edgeEls[id].classList.toggle('cs4g-hidden', hidden.has(id)); });
    Object.keys(nodeEls).forEach(function(name) {
      const adj = adjacency[name] || [];
      const stranded = adj.length
        ? adj.every(function(a) { return hidden.has(a.edge); })
        : antennaNodes.has(name);
      nodeEls[name].classList.toggle('cs4g-hidden', off && stranded && !keptNodes.has(name));
    });
    folds.forEach(function(f) {
      if (f.group) f.group.classList.toggle('cs4g-hidden', hidden.has(f.edges[0]));
    });
    // The pin overlay drops the pins of what is hidden.
    window.dispatchEvent(new Event('cs4g:graph-visibility'));
    if (off !== antennaOff) {
      antennaOff = off;
      fitView(off ? visibleBox() : wholeGraph);
    }
  }

  // The box of what is drawn, in the <svg>'s user space (the viewBox's).
  function visibleBox() {
    try {
      const base = root.getCTM().inverse();
      const rootTransform = root === svg ? null : root.transform.baseVal.consolidate();
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      root.querySelectorAll('g.node, g.edge, g.cs4g-fold').forEach(function(g) {
        if (g.classList.contains('cs4g-hidden') || g.classList.contains('cs4g-folded')) return;
        const b = g.getBBox();
        if (!(b.width || b.height)) return;
        let m = base.multiply(g.getCTM());
        if (rootTransform) m = rootTransform.matrix.multiply(m);
        [[b.x, b.y], [b.x + b.width, b.y], [b.x, b.y + b.height], [b.x + b.width, b.y + b.height]]
          .forEach(function(p) {
            const x = m.a * p[0] + m.c * p[1] + m.e, y = m.b * p[0] + m.d * p[1] + m.f;
            x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
          });
      });
      if (!isFinite(x0) || !isFinite(y0)) return null;
      const pad = Math.max(x1 - x0, y1 - y0) * 0.04 + 8;
      return [x0 - pad, y0 - pad, x1 - x0 + 2 * pad, y1 - y0 + 2 * pad];
    } catch (e) {
      return null;
    }
  }
  // Through the viewer's own pan / zoom state (``expose_view_hook``), as
  // its home too: a box written on the <svg> would be undone by the next
  // wheel or drag.
  function fitView(target) {
    if (!target || target.length !== 4 || !target.every(isFinite)) return;
    if (typeof window.__cs4gSetView === 'function') window.__cs4gSetView(target, true);
  }

  // After the viewer's own handlers (on the box, on the buttons).
  document.addEventListener('change', function(ev) {
    const t = ev.target;
    if (t && t.id && t.id.indexOf('layer-') === 0) applyAntenna();
  });
  document.addEventListener('click', function(ev) {
    const t = ev.target;
    if (t && (t.id === 'layers-select-all' || t.id === 'layers-select-none')) applyAntenna();
  });
})();
</script>
"""

READABILITY_BLOCK = (
    (_STYLE + _SCRIPT)
    .replace("__STYLE_ID__", STYLE_ID)
    .replace("__SCRIPT_ID__", SCRIPT_ID)
    .replace("__FONT__", FONT_STACK)
    .replace("__CANVAS_LIGHT__", CANVAS_LIGHT)
    .replace("__CANVAS_DARK__", CANVAS_DARK)
    .replace("__TEXT_LIGHT__", TEXT_LIGHT)
    .replace("__TEXT_DARK__", TEXT_DARK)
    .replace("__DELTA_POSITIVE__", DELTA_POSITIVE)
    .replace("__DELTA_NEGATIVE__", DELTA_NEGATIVE)
    .replace("__ANTENNA_LAYER__", ANTENNA_LAYER)
)

# The viewer's pan / zoom keeps its box in a closure (``vb``, and the
# ``initial`` box its ⟲ button goes back to): a box written on the <svg> from
# outside is undone by the next wheel or drag. The hook, spliced after that
# line of the viewer's script, sets both.
VIEW_ANCHOR = "const initial = vb.slice();"
VIEW_HOOK = (
    " /* cs4g-view-hook */ window.__cs4gSetView = function(box, home) {"
    " vb = box.slice(); if (home) initial.splice(0, 4, box[0], box[1], box[2], box[3]); setVB(); };"
)


def expose_view_hook(html: str) -> str:
    """Give the readability script the viewer's pan / zoom state
    (``window.__cs4gSetView(box, home)``). Unchanged when the viewer's
    script differs (no refit then) or already has the hook."""
    if "/* cs4g-view-hook */" in html or VIEW_ANCHOR not in html:
        return html
    return html.replace(VIEW_ANCHOR, VIEW_ANCHOR + VIEW_HOOK, 1)


__all__ = [
    "ANTENNA_LAYER", "DELTA_NEGATIVE", "DELTA_POSITIVE", "READABILITY_BLOCK", "SCRIPT_ID", "STYLE_ID",
    "VIEW_ANCHOR", "VIEW_HOOK", "expose_view_hook",
]
