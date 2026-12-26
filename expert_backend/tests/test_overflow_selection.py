# Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
# This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
# If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
# you can obtain one at http://mozilla.org/MPL/2.0/.
# SPDX-License-Identifier: MPL-2.0

"""Back to the whole overflow graph after selecting a node: empty space, the
selected node again, Show all, Clear selection, Esc; a pan is not a click."""
from __future__ import annotations

import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

from expert_backend.services.overflow_overlay import inject_overlay
from expert_backend.services.overflow_selection import (
    CLICK_SLOP_PX,
    SCRIPT_ID,
    SELECTION_BLOCK,
    STYLE_ID,
)

_JSDOM = Path(__file__).resolve().parents[2] / "frontend" / "node_modules" / "jsdom"
_NEEDS_JSDOM = pytest.mark.skipif(
    shutil.which("node") is None or not _JSDOM.is_dir(), reason="node / jsdom not installed")

_BASE_HTML = (
    '<!doctype html><html><head><title>x</title></head>'
    '<body><div id="stage"><svg></svg></div></body></html>'
)


def test_injected_once_after_the_readability_block() -> None:
    out = inject_overlay(inject_overlay(_BASE_HTML))
    assert out.count(f'<style id="{STYLE_ID}">') == 1
    assert out.count(f'<script id="{SCRIPT_ID}">') == 1
    assert out.index('<script id="cs4g-readability-script">') < out.index(f'<script id="{SCRIPT_ID}">')


def test_every_placeholder_is_filled() -> None:
    assert not re.search(r"__[A-Z_]+__", SELECTION_BLOCK)
    assert f"const SLOP = {CLICK_SLOP_PX};" in SELECTION_BLOCK


@pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")
def test_script_parses_as_javascript(tmp_path: Path) -> None:
    path = tmp_path / "selection.js"
    path.write_text(re.search(rf'<script id="{SCRIPT_ID}">([\s\S]*?)</script>', SELECTION_BLOCK).group(1),
                    encoding="utf-8")
    result = subprocess.run(["node", "--check", str(path)], capture_output=True, text=True)
    assert result.returncode == 0, result.stderr


# The upstream viewer (alphaDeesp interactive_html.py), reduced to its
# selection: a click on a node selects it and its neighbours (the root's
# listener, which stops the click there); a click on the <svg> or the graph
# group clears; Esc clears. Graphviz paints a background polygon first.
_VIEWER = r"""<!doctype html><html><head><title>x</title></head><body>
<aside id="sidebar">
  <div class="hint">Click a node to highlight its neighbourhood. Wheel to zoom, drag to pan. Esc clears selection.</div>
  <h2>Selection</h2><div id="info">Nothing selected.</div>
</aside>
<section id="stage"><svg viewBox="0 0 400 300"><g id="graph0" class="graph">
  <polygon id="bg" fill="white" points="0,0 400,0 400,300 0,300"/>
  <g class="node" data-name="A"><title>A</title><ellipse/><text id="tA">ALPHA</text><text>400kV</text></g>
  <g class="node" data-name="B"><title>B</title><ellipse/><text id="tB">BETA 225kV</text></g>
  <g class="node" data-name="C"><title>C</title><ellipse/><text>GAMMA 225kV</text></g>
  <g class="edge" id="eAB"><path id="pAB"/></g>
  <g class="edge" id="eBC"><path/></g>
  <g class="cs4g-pin-layer"><g class="cs4g-pin"><circle id="pin"/></g></g>
</g></svg></section>
<script>
const MODEL = { adjacency: {
  A: [{ node: 'B', edge: 'eAB' }],
  B: [{ node: 'A', edge: 'eAB' }, { node: 'C', edge: 'eBC' }],
  C: [{ node: 'B', edge: 'eBC' }] } };
(function(){
  const svg = document.querySelector('#stage svg');
  const root = svg.querySelector('g.graph');
  const info = document.getElementById('info');
  function clearSelection() {
    root.classList.remove('has-selection');
    root.querySelectorAll('.hl, .selected').forEach(el => el.classList.remove('hl', 'selected'));
    info.textContent = 'Nothing selected.';
  }
  function selectNode(name) {
    clearSelection();
    const node = root.querySelector('.node[data-name="' + name + '"]');
    root.classList.add('has-selection');
    node.classList.add('selected', 'hl');
    for (const n of MODEL.adjacency[name] || []) {
      root.querySelector('.node[data-name="' + n.node + '"]').classList.add('hl');
      document.getElementById(n.edge).classList.add('hl');
    }
    info.innerHTML = '<b>' + name + '</b>';
  }
  root.addEventListener('click', (e) => {
    const g = e.target.closest('.node'); if (!g) return;
    e.stopPropagation();
    selectNode(g.getAttribute('data-name'));
  });
  svg.addEventListener('click', (e) => { if (e.target === svg || e.target === root) clearSelection(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') clearSelection(); });
})();
</script></body></html>"""

_HARNESS = r"""
const { JSDOM } = require(process.argv[2]);
const html = require('fs').readFileSync(process.argv[3], 'utf8');
const dom = new JSDOM(html, { runScripts: 'dangerously', beforeParse(window) {
  window.SVGElement.prototype.getBBox = function() { return { x: 0, y: 0, width: 1, height: 1 }; };
  window.SVGElement.prototype.getCTM = function() {
    return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0, inverse() { return this; }, multiply(m) { return m; } };
  };
} });
const { window } = dom, doc = window.document;
const $ = sel => doc.querySelector(sel);
const flush = () => new Promise(r => setTimeout(r, 0));
// A press and its click, the pointer `travel` px further.
async function click(el, travel) {
  const at = { bubbles: true, cancelable: true, button: 0, clientX: 50, clientY: 50 };
  el.dispatchEvent(new window.MouseEvent('mousedown', at));
  el.dispatchEvent(new window.MouseEvent('click', Object.assign({}, at, { clientX: 50 + (travel || 0) })));
  await flush();
}
function state() {
  const chip = doc.getElementById('cs4g-selection-chip');
  return {
    selected: Array.from(doc.querySelectorAll('.selected')).map(g => g.getAttribute('data-name')),
    lit: Array.from(doc.querySelectorAll('.hl')).map(g => g.getAttribute('data-name') || g.id).sort(),
    chip: chip.hidden ? null : chip.querySelector('[data-selection-name]').textContent,
    clearButton: !doc.getElementById('cs4g-selection-controls').hidden,
    info: doc.getElementById('info').textContent,
  };
}
(async () => {
  const out = {};
  await flush();
  out.initial = state();
  out.hint = $('#sidebar .hint').textContent;
  const title = Array.from(doc.querySelectorAll('#sidebar h2')).find(h => h.textContent === 'Selection');
  out.underTitle = [title.nextElementSibling.id, title.nextElementSibling.nextElementSibling.id];
  await click($('#tA'));
  out.selected = state();
  await click($('#bg'));
  out.emptySpace = state();
  await click($('#tA')); await click($('#tA'));
  out.again = state();
  await click($('#tA')); await click($('#tB'));
  out.other = state();
  await click($('#pAB')); await click($('#pin'));
  out.edgeAndPin = state();
  await click($('#bg'), 30);
  out.panBackground = state();
  await click($('g.graph'), 30);
  out.panGraph = state();
  await click($('#tA'), 30);
  out.panFromNode = state();
  await click($('#tB'), 30);
  out.panFromSelected = state();
  $('#cs4g-selection-chip button').click(); await flush();
  out.showAll = state();
  await click($('#tA'));
  $('#cs4g-selection-controls button').click(); await flush();
  out.clearSelection = state();
  await click($('#tA'));
  doc.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await flush();
  out.escape = state();
  console.log(JSON.stringify(out));
})();
"""


def _run(tmp_path: Path) -> dict:
    page = tmp_path / "viewer.html"
    page.write_text(inject_overlay(_VIEWER), encoding="utf-8")
    script = tmp_path / "harness.js"
    script.write_text(_HARNESS, encoding="utf-8")
    result = subprocess.run(["node", str(script), str(_JSDOM), str(page)], capture_output=True, text=True)
    assert result.returncode == 0, result.stderr
    return json.loads(result.stdout.strip().splitlines()[-1])


_NOTHING = {"selected": [], "lit": [], "chip": None, "clearButton": False, "info": "Nothing selected."}


@_NEEDS_JSDOM
def test_a_selection_is_named_on_the_graph_and_cleared_from_there(tmp_path: Path) -> None:
    out = _run(tmp_path)
    assert out["initial"] == _NOTHING
    # The hint tells every way back; the button sits under the Selection title.
    assert "click it again, click empty space or press Esc" in out["hint"]
    # No line of a null-flow path to click: the hint does not offer one.
    assert "reconnection" not in out["hint"]
    assert out["underTitle"] == ["cs4g-selection-controls", "info"]

    # A node selected: its neighbourhood lit, the chip names it (its label,
    # not its id), the sidebar offers to clear.
    assert out["selected"] == {"selected": ["A"], "lit": ["A", "B", "eAB"], "chip": "ALPHA 400kV",
                               "clearButton": True, "info": "A"}
    # Empty space — Graphviz's background polygon, not the <svg> the viewer
    # waits for — brings the whole graph back.
    assert out["emptySpace"] == _NOTHING
    # So does the selected node clicked again.
    assert out["again"] == _NOTHING
    # Another node moves the selection; an edge or a pin keeps it.
    assert out["other"]["selected"] == ["B"] and out["other"]["chip"] == "BETA 225kV"
    assert out["edgeAndPin"] == out["other"]
    # Show all on the graph, Clear selection in the sidebar, Esc.
    assert out["showAll"] == _NOTHING
    assert out["clearSelection"] == _NOTHING
    assert out["escape"] == _NOTHING


@_NEEDS_JSDOM
def test_a_pan_neither_clears_nor_selects(tmp_path: Path) -> None:
    out = _run(tmp_path)
    selected_b = {"selected": ["B"], "lit": ["A", "B", "C", "eAB", "eBC"], "chip": "BETA 225kV",
                  "clearButton": True, "info": "B"}
    # Over empty space, or ending on the graph group the viewer clears on.
    assert out["panBackground"] == selected_b
    assert out["panGraph"] == selected_b
    # Started on another node, or on the selected one.
    assert out["panFromNode"] == selected_b
    assert out["panFromSelected"] == selected_b


# The upstream viewer's reconnection loops (alphaDeesp >= 0.3.6), reduced: a
# line of a null-flow path carries ``reconnection_loops``; a click on one
# selects its loop — the clicked line ``selected``, the loop's lines and
# nodes ``hl``. OPEN is the open (dashed) line, SHARED a line on its way.
_LOOP_VIEWER = r"""<!doctype html><html><head><title>x</title></head><body>
<aside id="sidebar">
  <div class="hint">Click a node to highlight its neighbourhood, a reconnectable (dashed) line or a line of its path to highlight the loop its reconnection closes. Wheel to zoom, drag to pan. Esc clears selection.</div>
  <h2>Selection</h2><div id="info">Nothing selected.</div>
</aside>
<section id="stage"><svg viewBox="0 0 400 300"><g id="graph0" class="graph">
  <polygon id="bg" fill="white" points="0,0 400,0 400,300 0,300"/>
  <g class="node" data-name="A"><title>A</title><ellipse/><text>ALPHA</text></g>
  <g class="node" data-name="B"><title>B</title><ellipse/><text>BETA</text></g>
  <g class="node" data-name="C"><title>C</title><ellipse/><text>GAMMA</text></g>
  <g class="edge" id="eShared" data-source="A" data-target="B" data-attr-name="SHARED" data-attr-reconnection_loops="OPEN"><path id="pShared"/></g>
  <g class="edge" id="eOpen" data-source="B" data-target="C" data-attr-name="OPEN" data-attr-reconnection_loops="OPEN"><path id="pOpen"/></g>
  <g class="edge" id="eOther" data-source="A" data-target="C" data-attr-name="OTHER"><path id="pOther"/></g>
</g></svg></section>
<script>
(function(){
  const svg = document.querySelector('#stage svg');
  const root = svg.querySelector('g.graph');
  const info = document.getElementById('info');
  const loopsOf = el => (el.getAttribute('data-attr-reconnection_loops') || '').split(/\s+/).filter(Boolean);
  function clearSelection() {
    root.classList.remove('has-selection');
    root.querySelectorAll('.hl, .selected').forEach(el => el.classList.remove('hl', 'selected'));
    info.textContent = 'Nothing selected.';
  }
  function selectLoops(edge) {
    clearSelection();
    const name = edge.getAttribute('data-attr-name');
    const open = loopsOf(edge).includes(name) ? [name] : loopsOf(edge);
    root.classList.add('has-selection');
    edge.classList.add('selected');
    root.querySelectorAll('.edge').forEach(ed => {
      if (!loopsOf(ed).some(l => open.includes(l))) return;
      ed.classList.add('hl');
      for (const end of [ed.getAttribute('data-source'), ed.getAttribute('data-target')]) {
        root.querySelector('.node[data-name="' + end + '"]').classList.add('hl');
      }
    });
    info.textContent = 'Reconnection loop: ' + open.join(', ');
  }
  root.addEventListener('click', (e) => {
    const ed = e.target.closest('.edge');
    if (!ed || !loopsOf(ed).length) return;
    e.stopPropagation();
    selectLoops(ed);
  });
  svg.addEventListener('click', (e) => { if (e.target === svg || e.target === root) clearSelection(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') clearSelection(); });
})();
</script></body></html>"""

_LOOP_HARNESS = _HARNESS.split("(async () => {", 1)[0] + r"""
function loopState() {
  const chip = doc.getElementById('cs4g-selection-chip');
  return {
    selected: Array.from(doc.querySelectorAll('.selected')).map(g => g.id),
    lit: Array.from(doc.querySelectorAll('.hl')).map(g => g.getAttribute('data-name') || g.id).sort(),
    chip: chip.hidden ? null : chip.querySelector('[data-selection-name]').textContent,
    clearButton: !doc.getElementById('cs4g-selection-controls').hidden,
  };
}
(async () => {
  const out = {};
  await flush();
  out.hint = $('#sidebar .hint').textContent;
  await click($('#pOpen'));
  out.open = loopState();
  await click($('#pOpen'));
  out.again = loopState();
  await click($('#pShared'));
  out.fromPath = loopState();
  await click($('#pOther'));
  out.untagged = loopState();
  await click($('#bg'));
  out.emptySpace = loopState();
  await click($('#pOpen'));
  $('#cs4g-selection-chip button').click(); await flush();
  out.showAll = loopState();
  console.log(JSON.stringify(out));
})();
"""


@_NEEDS_JSDOM
def test_a_reconnection_loop_is_named_on_the_graph_and_cleared_from_there(tmp_path: Path) -> None:
    page = tmp_path / "viewer.html"
    page.write_text(inject_overlay(_LOOP_VIEWER), encoding="utf-8")
    script = tmp_path / "harness.js"
    script.write_text(_LOOP_HARNESS, encoding="utf-8")
    result = subprocess.run(["node", str(script), str(_JSDOM), str(page)], capture_output=True, text=True)
    assert result.returncode == 0, result.stderr
    out = json.loads(result.stdout.strip().splitlines()[-1])
    nothing = {"selected": [], "lit": [], "chip": None, "clearButton": False}

    # The graph has lines to click: the hint says what a click on one does.
    assert "a dashed line or a line of its path to light the loop its reconnection closes" in out["hint"]
    # The open line: its loop lit, named on the graph, clearable from the sidebar.
    assert out["open"] == {"selected": ["eOpen"], "lit": ["A", "B", "C", "eOpen", "eShared"],
                           "chip": "Reconnection loop: OPEN", "clearButton": True}
    # Clicked again, it lets the loop go.
    assert out["again"] == nothing
    # A line on its way shows the same loop.
    assert out["fromPath"]["selected"] == ["eShared"] and out["fromPath"]["chip"] == "Reconnection loop: OPEN"
    # A line on no loop keeps the selection, as an edge did; empty space and Show all clear it.
    assert out["untagged"] == out["fromPath"]
    assert out["emptySpace"] == nothing
    assert out["showAll"] == nothing
