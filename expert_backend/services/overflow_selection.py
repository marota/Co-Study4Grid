# Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
# This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
# If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
# you can obtain one at http://mozilla.org/MPL/2.0/.
# SPDX-License-Identifier: MPL-2.0

"""Getting back to the whole overflow graph after selecting a node.

The viewer clears a selection on Esc (while its frame has the focus) or on a
click on the ``<svg>`` itself, but Graphviz paints a white background
``<polygon>`` over the whole graph, so a click on empty space never reached
the ``<svg>``: once a node was selected, nothing on screen brought the graph
back. Injected with the overlay:

* a click on empty space clears the selection, and so does a second click on
  the selected node, or on the line whose reconnection loop is selected;
* a drag is a pan, not a click: it neither selects nor clears (it used to,
  whenever it ended on another element than it started on);
* while a node or a reconnection loop is selected, a chip on the graph names
  it with a **Show all** button, and the sidebar's Selection section has a
  **Clear selection** one.

The viewer keeps its selection in classes (``has-selection`` on the graph,
``selected`` / ``hl`` on the elements); clearing them as its own
``clearSelection`` does, the chip follows them. A click on a line of a
null-flow path selects the loop its reconnection closes (alphaDeesp >= 0.3.6:
the line carries ``reconnection_loops``, the viewer marks it ``selected``);
the hint mentions it when the graph has such lines.
"""
from __future__ import annotations

STYLE_ID = "cs4g-selection-style"
SCRIPT_ID = "cs4g-selection-script"

# Pointer travel, in screen px, past which a press is a pan, not a click.
CLICK_SLOP_PX = 4

_STYLE = """<style id="__STYLE_ID__">
  #cs4g-selection-chip {
    position: absolute; top: 10px; left: 10px; z-index: 5;
    display: flex; align-items: center; gap: 8px; max-width: 60%;
    padding: 3px 3px 3px 10px; font-size: 12px;
    background: var(--panel, #ffffff); color: var(--text, #111111);
    border: 1px solid var(--border, #d0d7de); border-radius: 14px;
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.15);
  }
  #cs4g-selection-chip[hidden] { display: none; }
  #cs4g-selection-chip [data-selection-name] {
    font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  #cs4g-selection-chip button {
    flex-shrink: 0; border: none; border-radius: 11px; padding: 3px 9px;
    background: var(--accent, #0969da); color: #ffffff; font-size: 12px; cursor: pointer;
  }
  #cs4g-selection-chip button:hover { filter: brightness(1.1); }
  #cs4g-selection-controls[hidden] { display: none; }
</style>
"""

_SCRIPT = """<script id="__SCRIPT_ID__">
(function() {
  const svg = document.querySelector('#stage svg');
  const stage = document.getElementById('stage');
  const sidebar = document.getElementById('sidebar');
  if (!svg || !stage) return;
  const root = svg.querySelector('g.graph') || svg;
  const info = document.getElementById('info');
  const SLOP = __CLICK_SLOP_PX__;

  function closest(target, selector) {
    return target && target.closest ? target.closest(selector) : null;
  }
  function selecting() { return root.classList.contains('has-selection'); }
  // As the viewer's own clearSelection.
  function clearSelection() {
    root.classList.remove('has-selection');
    root.querySelectorAll('.hl, .selected').forEach(function(el) { el.classList.remove('hl', 'selected'); });
    if (info) info.textContent = 'Nothing selected.';
  }

  // ---- Show all: a chip on the graph, a button in the sidebar ----------
  const chip = document.createElement('div');
  chip.id = 'cs4g-selection-chip';
  chip.hidden = true;
  chip.innerHTML = '<span data-selection-name></span>'
    + '<button type="button" data-clear-selection title="Show the whole graph (Esc)">\\u2715 Show all</button>';
  stage.appendChild(chip);
  const chipName = chip.querySelector('[data-selection-name]');

  let controls = null;
  const header = sidebar && Array.prototype.find.call(
    sidebar.querySelectorAll('h2'),
    function(h) { return h.textContent.trim().toLowerCase() === 'selection'; });
  if (header) {
    controls = document.createElement('div');
    controls.id = 'cs4g-selection-controls';
    controls.className = 'layer-controls';
    controls.hidden = true;
    controls.innerHTML = '<button type="button" data-clear-selection title="Show the whole graph (Esc)">Clear selection</button>';
    header.parentNode.insertBefore(controls, header.nextSibling);
  }
  const hint = sidebar && sidebar.querySelector('.hint');
  if (hint && hint.textContent.indexOf('Esc clears selection') !== -1) {
    const loops = !!root.querySelector('g.edge[data-attr-reconnection_loops]');
    hint.textContent = 'Click a node to highlight its neighbourhood'
      + (loops ? ', a dashed line or a line of its path to light the loop its reconnection closes' : '')
      + '; click it again, click empty space or press Esc to show the whole graph. Wheel to zoom, drag to pan.';
  }
  document.querySelectorAll('[data-clear-selection]').forEach(function(b) {
    b.addEventListener('click', function(ev) { ev.stopPropagation(); clearSelection(); });
  });

  // The loop(s) a line shows, by the viewer's rule (selectLoops): an open
  // line its own, any other line every loop it is on.
  function loopLabel(edge) {
    const loops = (edge.getAttribute('data-attr-reconnection_loops') || '').split(/\\s+/).filter(Boolean);
    const name = edge.getAttribute('data-attr-name') || '';
    const open = loops.indexOf(name) !== -1 ? [name] : loops;
    return 'Reconnection loop' + (open.length > 1 ? 's' : '') + ': ' + open.join(', ');
  }
  function nodeLabel(node) {
    const lines = Array.prototype.map.call(node.querySelectorAll('text'), function(t) {
      return t.textContent.trim();
    }).filter(Boolean);
    return lines.length ? lines.join(' ') : (node.getAttribute('data-name') || '');
  }
  // Whoever clears or sets the selection (the viewer, Esc, this script).
  function sync() {
    const node = selecting() ? root.querySelector('.node.selected') : null;
    const edge = selecting() && !node ? root.querySelector('.edge.selected') : null;
    chip.hidden = !node && !edge;
    chipName.textContent = node ? nodeLabel(node) : edge ? loopLabel(edge) : '';
    chip.title = chipName.textContent;
    if (controls) controls.hidden = !node && !edge;
  }
  new MutationObserver(sync).observe(root, { attributes: true, attributeFilter: ['class'] });
  sync();

  // ---- Clicks: a pan is none; the selected node or empty space clears ----
  let down = null;
  svg.addEventListener('mousedown', function(ev) {
    down = ev.button === 0 ? { x: ev.clientX, y: ev.clientY } : null;
  }, true);
  function panned(ev) {
    return !!down && Math.abs(ev.clientX - down.x) + Math.abs(ev.clientY - down.y) > SLOP;
  }
  // Capture: before the viewer selects the node, or the pin overlay opens a pin.
  svg.addEventListener('click', function(ev) {
    const pan = panned(ev);
    down = null;
    if (pan) { ev.stopImmediatePropagation(); return; }
    const picked = closest(ev.target, 'g.node, g.edge');
    if (picked && picked.classList.contains('selected') && selecting()) {
      ev.stopImmediatePropagation();
      clearSelection();
    }
  }, true);
  svg.addEventListener('click', function(ev) {
    if (!selecting() || closest(ev.target, 'g.node, g.edge, g.cs4g-fold, g.cs4g-pin-layer')) return;
    clearSelection();
  });
})();
</script>
"""

SELECTION_BLOCK = (
    (_STYLE + _SCRIPT)
    .replace("__STYLE_ID__", STYLE_ID)
    .replace("__SCRIPT_ID__", SCRIPT_ID)
    .replace("__CLICK_SLOP_PX__", str(CLICK_SLOP_PX))
)

__all__ = ["CLICK_SLOP_PX", "SCRIPT_ID", "SELECTION_BLOCK", "STYLE_ID"]
