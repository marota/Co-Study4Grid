# Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
# This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
# If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
# you can obtain one at http://mozilla.org/MPL/2.0/.
# SPDX-License-Identifier: MPL-2.0

"""Readability controls of the overflow viewer (font, report labels,
report threshold, passive-chain folding, unticked evacuation antennas),
injected with the overlay."""
from __future__ import annotations

import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

from expert_backend.services.overflow_overlay import inject_overlay
from expert_backend.services.overflow_readability import (
    ANTENNA_LAYER,
    DELTA_NEGATIVE,
    DELTA_POSITIVE,
    FONT_STACK,
    READABILITY_BLOCK,
    SCRIPT_ID,
    STYLE_ID,
    VIEW_ANCHOR,
    expose_view_hook,
)

_BASE_HTML = (
    '<!doctype html><html><head><title>x</title></head>'
    '<body><div id="stage"><svg></svg></div></body></html>'
)
_FRONTEND = Path(__file__).resolve().parents[2] / "frontend" / "src"
_JSDOM = Path(__file__).resolve().parents[2] / "frontend" / "node_modules" / "jsdom"


def _script() -> str:
    return re.search(rf'<script id="{SCRIPT_ID}">([\s\S]*?)</script>', READABILITY_BLOCK).group(1)


def test_injected_once_with_the_overlay() -> None:
    out = inject_overlay(inject_overlay(_BASE_HTML))
    assert out.count(f'<style id="{STYLE_ID}">') == 1
    assert out.count(f'<script id="{SCRIPT_ID}">') == 1
    assert out.index('<script id="cs4g-overlay-script">') < out.index(f'<script id="{SCRIPT_ID}">')


def test_every_placeholder_is_filled() -> None:
    assert not re.search(r"__[A-Z_]+__", READABILITY_BLOCK)
    assert f"coral: '{DELTA_POSITIVE}', blue: '{DELTA_NEGATIVE}'" in READABILITY_BLOCK


def test_svg_text_takes_the_apps_font() -> None:
    index_css = (_FRONTEND / "index.css").read_text(encoding="utf-8")
    assert f"font-family: {FONT_STACK};" in index_css
    assert f"#stage svg text {{ font-family: {FONT_STACK} !important; }}" in READABILITY_BLOCK


def test_report_labels_get_an_outline_of_the_canvas_colour() -> None:
    assert "paint-order: stroke" in READABILITY_BLOCK
    assert 'html[data-cs4g-theme="dark"] #stage svg g.edge text' in READABILITY_BLOCK


def test_threshold_dims_edges_under_it_but_never_an_overload() -> None:
    script = _script()
    assert "data-threshold" in script and "Dim reports under" in script
    assert "data-attr-capacity" in script
    assert "flag(g.getAttribute('data-attr-is_overload'))" in script
    # A node dims when every edge it has is under the threshold.
    assert "adj.every(function(a) { return isBelow(a.edge); })" in script


def test_passive_chains_fold_into_one_line_and_unfold_on_click() -> None:
    script = _script()
    # Passive: under 1 MW, not a hub, exactly two edges.
    assert "PASSIVE_FLOOR_MW = 1.0" in script
    assert "adj.length !== 2" in script
    # Hidden with visibility (the pin overlay still measures them), the
    # chain's own strokes joined.
    assert "cs4g-folded" in script
    assert "#stage svg .cs4g-folded { visibility: hidden; pointer-events: none; }" in READABILITY_BLOCK
    assert "replace(/^\\s*M/, 'L')" in script
    assert "badge.addEventListener('click'" in script and "unfold(f)" in script


def test_section_sits_above_the_selection_box() -> None:
    script = _script()
    assert "section.id = 'cs4g-readability'" in script
    assert "=== 'selection'" in script and "sidebar.insertBefore(section, selectionHeader)" in script


@pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")
def test_script_parses_as_javascript(tmp_path: Path) -> None:
    path = tmp_path / "readability.js"
    path.write_text(_script(), encoding="utf-8")
    result = subprocess.run(["node", "--check", str(path)], capture_output=True, text=True)
    assert result.returncode == 0, result.stderr


# ---- Evacuation antennas, unticked, leave the drawing -----------------

def test_view_hook_is_spliced_once_after_the_viewers_initial_box() -> None:
    viewer = "<script>let vb = [0, 0, 1, 1];\n  const initial = vb.slice();\n</script>"
    once = expose_view_hook(viewer)
    assert "window.__cs4gSetView = function(box, home)" in once
    assert once.index(VIEW_ANCHOR) < once.index("__cs4gSetView")
    assert expose_view_hook(once) == once
    # Another viewer: served as it is (no refit then).
    assert expose_view_hook("<script>let view;</script>") == "<script>let view;</script>"


def test_overlay_injection_splices_the_view_hook() -> None:
    viewer = _BASE_HTML.replace("</body>", "<script>let vb = []; const initial = vb.slice();</script></body>")
    out = inject_overlay(inject_overlay(viewer))
    assert out.count("window.__cs4gSetView = function") == 1


def test_hidden_with_visibility_and_without_pins() -> None:
    assert "#stage svg .cs4g-hidden { visibility: hidden; pointer-events: none; }" in READABILITY_BLOCK
    assert f"l.key === '{ANTENNA_LAYER}'" in _script()
    overlay = inject_overlay(_BASE_HTML)
    assert "node.classList.contains('cs4g-hidden')" in overlay
    assert "edge.classList.contains('cs4g-hidden')" in overlay
    assert "window.addEventListener('cs4g:graph-visibility', render);" in overlay


# A viewer as the upstream one builds it, reduced to what the script reads:
# A —(path)— B —(antenna)— C —(antenna)— D, an antenna node E without
# edges, and an antenna edge A — X also on a red loop. Each element's box
# rides on ``data-box`` (jsdom has no layout).
_ANTENNA_MODEL = {
    "nodes": [{"name": n, "attrs": {}} for n in "ABCDEX"],
    "edges": [
        {"id": "eAB", "source": "A", "target": "B", "attrs": {}},
        {"id": "eBC", "source": "B", "target": "C", "attrs": {}},
        {"id": "eCD", "source": "C", "target": "D", "attrs": {}},
        {"id": "eAX", "source": "A", "target": "X", "attrs": {}},
    ],
    "adjacency": {
        "A": [{"node": "B", "edge": "eAB"}, {"node": "X", "edge": "eAX"}],
        "B": [{"node": "A", "edge": "eAB"}, {"node": "C", "edge": "eBC"}],
        "C": [{"node": "B", "edge": "eBC"}, {"node": "D", "edge": "eCD"}],
        "D": [{"node": "C", "edge": "eCD"}],
        "X": [{"node": "A", "edge": "eAX"}],
    },
    "layers": [
        {"key": "semantic:on_constrained_path", "section": "Structural Paths", "label": "Constrained path",
         "nodes": ["A", "B"], "edges": ["eAB"]},
        {"key": "semantic:in_red_loop", "section": "Structural Paths", "label": "Red-loop paths",
         "nodes": ["A", "X"], "edges": ["eAX"]},
        {"key": ANTENNA_LAYER, "section": "Structural Paths", "label": "Evacuation antennas",
         "nodes": ["B", "C", "D", "E", "X"], "edges": ["eBC", "eCD", "eAX"]},
        {"key": "node:prod", "section": "Individual entities properties", "label": "Production nodes",
         "nodes": ["C", "D", "E"], "edges": []},
    ],
}
_BOXES = {
    "A": "0 0 10 10", "B": "100 0 10 10", "X": "50 40 10 10", "C": "300 200 10 10",
    "D": "380 280 10 10", "E": "200 290 10 10",
    "eAB": "10 0 90 10", "eAX": "5 10 50 30", "eBC": "110 5 190 195", "eCD": "310 210 70 70",
}


# The upstream viewer's pan / zoom and layers, reduced. Its rule lights an
# element while ONE of its layers is ticked (alphaDeesp interactive_html.py
# applyAllLayers), run by each box and by Select all / Unselect all — before
# the injected script's own listeners, on the document.
_VIEWER_JS = r"""
(function(){ const svg = document.querySelector('#stage svg');
  let vb = svg.getAttribute('viewBox').split(/\s+/).map(Number);
  const initial = vb.slice();
  function setVB() { svg.setAttribute('viewBox', vb.join(' ')); }
  document.getElementById('zoom-reset').onclick = () => { vb = initial.slice(); setVB(); };
  const boxes = Array.from(document.querySelectorAll('#layers input'));
  const member = (list, id) => MODEL.layers.map((l, i) => ((l[list] || []).includes(id) ? i : -1)).filter(i => i >= 0);
  function applyAllLayers() {
    const all = boxes.every(b => b.checked);
    const dim = idx => !all && !idx.some(i => boxes[i].checked);
    svg.querySelectorAll('.node').forEach(g => g.classList.toggle('layer-off', dim(member('nodes', g.getAttribute('data-name')))));
    svg.querySelectorAll('.edge').forEach(g => g.classList.toggle('layer-off', dim(member('edges', g.id))));
  }
  boxes.forEach(b => b.addEventListener('change', applyAllLayers));
  function setAllLayers(on) { boxes.forEach(b => { b.checked = on; }); applyAllLayers(); }
  document.getElementById('layers-select-all').addEventListener('click', () => setAllLayers(true));
  document.getElementById('layers-select-none').addEventListener('click', () => setAllLayers(false));
})();
"""


def _viewer(model: dict, drawing: str, view_box: str) -> str:
    boxes = "".join(
        f'<label><input type="checkbox" id="layer-{re.sub("[^a-z0-9]", "-", layer["key"], flags=re.I)}" checked>'
        f'</label>' for layer in model["layers"])
    return (
        '<!doctype html><html><head><title>x</title></head><body>'
        '<aside id="sidebar"><div id="layers">' + boxes + '</div>'
        '<button id="layers-select-all"></button><button id="layers-select-none"></button>'
        '<button id="zoom-reset"></button><h2>Selection</h2></aside>'
        '<div id="stage"><svg viewBox="' + view_box + '">' + drawing + '</svg></div>'
        '<script>var MODEL = ' + json.dumps(model) + ';\n' + _VIEWER_JS + '</script></body></html>'
    )


def _antenna_viewer() -> str:
    nodes = "".join(f'<g class="node" data-name="{n}" data-box="{_BOXES[n]}"></g>' for n in "ABCDEX")
    edges = "".join(f'<g class="edge" id="{e["id"]}" data-box="{_BOXES[e["id"]]}"></g>'
                    for e in _ANTENNA_MODEL["edges"])
    return _viewer(_ANTENNA_MODEL, nodes + edges, "0 0 400 300")


_HARNESS = r"""
const { JSDOM } = require(process.argv[2]);
const html = require('fs').readFileSync(process.argv[3], 'utf8');
const identity = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0,
  inverse() { return this; }, multiply(m) { return m; } };
const dom = new JSDOM(html, { runScripts: 'dangerously', beforeParse(window) {
  window.SVGElement.prototype.getBBox = function() {
    const [x, y, width, height] = (this.getAttribute('data-box') || '0 0 0 0').split(' ').map(Number);
    return { x, y, width, height };
  };
  window.SVGElement.prototype.getCTM = function() { return identity; };
} });
const { window } = dom, doc = window.document;
let redraws = 0;
window.addEventListener('cs4g:graph-visibility', () => { redraws += 1; });
const hidden = () => Array.from(doc.querySelectorAll('.cs4g-hidden'))
  .map(g => g.getAttribute('data-name') || g.id).sort();
const viewBox = () => doc.querySelector('#stage svg').getAttribute('viewBox');
const antenna = doc.getElementById('layer-semantic-in-evacuation-antenna');
const redLoop = doc.getElementById('layer-semantic-in-red-loop');
function toggle(box, on) { box.checked = on; box.dispatchEvent(new window.Event('change', { bubbles: true })); }
const out = {};
toggle(redLoop, false);
out.antennaOn = { hidden: hidden(), viewBox: viewBox(), redraws };
toggle(redLoop, true);
toggle(antenna, false);
out.off = { hidden: hidden(), viewBox: viewBox(), redraws };
doc.querySelector('#stage svg').setAttribute('viewBox', '1 2 3 4');
doc.getElementById('zoom-reset').click();
out.home = viewBox();
toggle(redLoop, false);
out.offNoLoop = hidden();
toggle(redLoop, true);
doc.getElementById('layers-select-all').click();
out.selectAll = { hidden: hidden(), viewBox: viewBox() };
doc.getElementById('zoom-reset').click();
out.homeBack = viewBox();
console.log(JSON.stringify(out));
"""


@pytest.mark.skipif(shutil.which("node") is None or not _JSDOM.is_dir(), reason="node / jsdom not installed")
def test_unticked_antenna_hides_its_edges_and_stranded_nodes_then_fits(tmp_path: Path) -> None:
    page = tmp_path / "viewer.html"
    page.write_text(inject_overlay(_antenna_viewer()), encoding="utf-8")
    harness = tmp_path / "harness.js"
    harness.write_text(_HARNESS, encoding="utf-8")
    result = subprocess.run(["node", str(harness), str(_JSDOM), str(page)], capture_output=True, text=True)
    assert result.returncode == 0, result.stderr
    out = json.loads(result.stdout.strip().splitlines()[-1])

    # Another layer unticked: the antenna's layer decides alone.
    assert out["antennaOn"] == {"hidden": [], "viewBox": "0 0 400 300", "redraws": 0}
    # Its edges hidden — eAX, on a ticked red loop, stays — then the nodes
    # left without a visible edge (C, D) and the antenna node without
    # edges (E); B keeps its constrained-path edge. The view fits A, B, X
    # and their edges (x 0 → 110, y 0 → 50, padded 4 % + 8), the pins redrawn.
    assert out["off"]["hidden"] == ["C", "D", "E", "eBC", "eCD"]
    assert out["off"]["viewBox"] == "-12.4 -12.4 134.8 74.8"
    assert out["off"]["redraws"] == 1
    # The viewer's ⟲ goes back to that fit, not to the whole graph.
    assert out["home"] == "-12.4 -12.4 134.8 74.8"
    # Red loop unticked too: its antenna edge goes, and X with it.
    assert out["offNoLoop"] == ["C", "D", "E", "X", "eAX", "eBC", "eCD"]
    # Select all: everything back, the whole graph in view and as home.
    assert out["selectAll"] == {"hidden": [], "viewBox": "0 0 400 300"}
    assert out["homeBack"] == "0 0 400 300"


# ---- An unticked layer takes its members off --------------------------

_JSDOM_PAGE = r"""
const { JSDOM } = require(process.argv[2]);
const html = require('fs').readFileSync(process.argv[3], 'utf8');
const dom = new JSDOM(html, { runScripts: 'dangerously', beforeParse(window) {
  window.SVGElement.prototype.getBBox = function() { return { x: 0, y: 0, width: 1, height: 1 }; };
  window.SVGElement.prototype.getCTM = function() {
    return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0, inverse() { return this; }, multiply(m) { return m; } };
  };
} });
const { window } = dom, doc = window.document;
const off = () => Array.from(doc.querySelectorAll('.node.layer-off, .edge.layer-off'))
  .map(g => g.getAttribute('data-name') || g.id).sort();
const box = key => doc.getElementById('layer-' + key.replace(/[^a-z0-9]/gi, '-'));
function tick(b, on) { b.checked = on; b.dispatchEvent(new window.Event('change', { bubbles: true })); }
const toggle = (key, on) => tick(box(key), on);
const out = {};
"""

_LAYERS_HARNESS = _JSDOM_PAGE + r"""
toggle('semantic:in_red_loop', false);
out.redLoopOff = off();
toggle('semantic:in_red_loop', true);
toggle('node:prod', false);
out.prodOff = off();
toggle('node:prod', true);
toggle('semantic:on_constrained_path', false);
out.pathOff = off();
doc.getElementById('layers-select-all').click();
out.selectAll = off();
toggle('semantic:in_evacuation_antenna', false);
out.antennaOff = off();
toggle('semantic:in_evacuation_antenna', true);
doc.getElementById('layers-select-none').click();
out.selectNone = off();
toggle('semantic:in_evacuation_antenna', true);
out.antennaOnly = off();
console.log(JSON.stringify(out));
"""


def _run(tmp_path: Path, html: str, harness: str) -> dict:
    page = tmp_path / "viewer.html"
    page.write_text(html, encoding="utf-8")
    script = tmp_path / "harness.js"
    script.write_text(harness, encoding="utf-8")
    result = subprocess.run(["node", str(script), str(_JSDOM), str(page)], capture_output=True, text=True)
    assert result.returncode == 0, result.stderr
    return json.loads(result.stdout.strip().splitlines()[-1])


@pytest.mark.skipif(shutil.which("node") is None or not _JSDOM.is_dir(), reason="node / jsdom not installed")
def test_an_unticked_layer_dims_its_members_whatever_else_holds_them(tmp_path: Path) -> None:
    out = _run(tmp_path, inject_overlay(_antenna_viewer()), _LAYERS_HARNESS)

    # The red loop unticked: eAX dims though the antenna layer, ticked,
    # holds it too — and X with it, its only line off; A keeps eAB.
    assert out["redLoopOff"] == ["X", "eAX"]
    # A node layer unticked: its nodes dim, their lines stay lit.
    assert out["prodOff"] == ["C", "D", "E"]
    # The constrained path unticked: eAB dims; A and B keep a lit line each.
    assert out["pathOff"] == ["eAB"]
    # Every layer ticked again: nothing dims.
    assert out["selectAll"] == []
    # The antenna unticked: its lines, eAX on the red loop too, and the
    # nodes they leave without a lit line; E, on it without a line, by
    # its layers, as a line.
    assert out["antennaOff"] == ["C", "D", "E", "X", "eAX", "eBC", "eCD"]
    # Unselect all: everything dims.
    assert out["selectNone"] == ["A", "B", "C", "D", "E", "X", "eAB", "eAX", "eBC", "eCD"]
    # Then the antenna alone ticked: eBC and eCD light, B with them; eAX,
    # also on the unticked red loop, stays off; C, D and E stay off, the
    # production nodes unticked; A and X have no lit line.
    assert out["antennaOnly"] == ["A", "C", "D", "E", "X", "eAB", "eAX"]


@pytest.mark.skipif(shutil.which("node") is None or not _JSDOM.is_dir(), reason="node / jsdom not installed")
def test_the_viewers_own_rule_runs_first_and_the_injected_one_wins(tmp_path: Path) -> None:
    # The viewer alone: an element lit while one of its layers is ticked.
    viewer = _run(tmp_path, _antenna_viewer(), _LAYERS_HARNESS)
    assert viewer["redLoopOff"] == []
    assert viewer["prodOff"] == []
    assert viewer["antennaOnly"] == ["A", "eAB"]
    # Injected, the same steps end on the app's rule (see the test above).
    ours = _run(tmp_path, inject_overlay(_antenna_viewer()), _LAYERS_HARNESS)
    assert ours["redLoopOff"] == ["X", "eAX"]
    assert ours["prodOff"] == ["C", "D", "E"]
    assert ours["antennaOnly"] == ["A", "C", "D", "E", "X", "eAB", "eAX"]


# A passive chain P → M → Q (M: two lines, no production or consumption),
# on the constrained path and in the negative layer.
_FOLD_MODEL = {
    "nodes": [{"name": n, "attrs": {}} for n in "PMQ"],
    "edges": [
        {"id": "e1", "source": "P", "target": "M", "attrs": {}},
        {"id": "e2", "source": "M", "target": "Q", "attrs": {}},
    ],
    "adjacency": {
        "P": [{"node": "M", "edge": "e1"}],
        "M": [{"node": "P", "edge": "e1"}, {"node": "Q", "edge": "e2"}],
        "Q": [{"node": "M", "edge": "e2"}],
    },
    "layers": [
        {"key": "semantic:on_constrained_path", "section": "Structural Paths", "label": "Constrained path",
         "nodes": ["P", "M", "Q"], "edges": ["e1", "e2"]},
        {"key": "color:blue", "section": "Flow redispatch values", "label": "Negative",
         "nodes": ["P", "M", "Q"], "edges": ["e1", "e2"]},
    ],
}

_FOLD_HARNESS = _JSDOM_PAGE + r"""
const chain = () => doc.querySelector('#stage svg g.cs4g-fold');
const fold = on => tick(doc.querySelector('input[data-fold]'), on);
fold(true);
out.folded = { drawn: !!chain(), off: chain().classList.contains('layer-off') };
toggle('color:blue', false);
out.negativeOff = { chain: chain().classList.contains('layer-off'), off: off() };
toggle('color:blue', true);
out.negativeOn = chain().classList.contains('layer-off');
toggle('color:blue', false);
fold(false);
fold(true);
out.refolded = chain().classList.contains('layer-off');
doc.getElementById('layers-select-all').click();
out.selectAll = chain().classList.contains('layer-off');
console.log(JSON.stringify(out));
"""


@pytest.mark.skipif(shutil.which("node") is None or not _JSDOM.is_dir(), reason="node / jsdom not installed")
def test_a_folded_chain_takes_its_lines_layer_state(tmp_path: Path) -> None:
    nodes = "".join(f'<g class="node" data-name="{n}"><ellipse cx="{x}" cy="0" rx="5" ry="5"/></g>'
                    for n, x in zip("PMQ", (0, 50, 100)))
    edges = ('<g class="edge" id="e1"><path d="M0,0 L50,0" stroke="blue" stroke-width="2"/></g>'
             '<g class="edge" id="e2"><path d="M50,0 L100,0" stroke="blue" stroke-width="2"/></g>')
    out = _run(tmp_path, inject_overlay(_viewer(_FOLD_MODEL, nodes + edges, "0 0 100 20")), _FOLD_HARNESS)

    assert out["folded"] == {"drawn": True, "off": False}
    # Negative unticked: the chain dims with its lines, though the
    # constrained path, ticked, holds them too.
    assert out["negativeOff"] == {"chain": True, "off": ["M", "P", "Q", "e1", "e2"]}
    assert out["negativeOn"] is False
    # Folded while Negative is unticked: drawn dimmed.
    assert out["refolded"] is True
    assert out["selectAll"] is False


_FOLD_SELECTION_HARNESS = _JSDOM_PAGE + r"""
(async () => {
  const flush = () => new Promise(r => setTimeout(r, 0));
  const root = doc.querySelector('#stage svg g.graph');
  const chain = () => doc.querySelector('#stage svg g.cs4g-fold');
  // The viewer's selection: the graph flagged, what it lights marked.
  function select(ids) {
    root.querySelectorAll('.hl').forEach(e => e.classList.remove('hl'));
    root.classList.toggle('has-selection', ids.length > 0);
    ids.forEach(id => doc.getElementById(id).classList.add('hl'));
  }
  tick(doc.querySelector('input[data-fold]'), true);
  select(['e1']); await flush();
  out.lineLit = chain().classList.contains('hl');
  select([]); await flush();
  out.cleared = chain().classList.contains('hl');
  tick(doc.querySelector('input[data-fold]'), false);
  select(['e2']); await flush();
  tick(doc.querySelector('input[data-fold]'), true);
  out.foldedWhileSelected = chain().classList.contains('hl');
  console.log(JSON.stringify(out));
})();
"""


@pytest.mark.skipif(shutil.which("node") is None or not _JSDOM.is_dir(), reason="node / jsdom not installed")
def test_a_folded_chain_follows_the_selection(tmp_path: Path) -> None:
    nodes = "".join(f'<g class="node" data-name="{n}"><ellipse cx="{x}" cy="0" rx="5" ry="5"/></g>'
                    for n, x in zip("PMQ", (0, 50, 100)))
    edges = ('<g class="edge" id="e1"><path d="M0,0 L50,0" stroke="coral" stroke-width="2"/></g>'
             '<g class="edge" id="e2"><path d="M50,0 L100,0" stroke="coral" stroke-width="2"/></g>')
    page = _viewer(_FOLD_MODEL, '<g class="graph">' + nodes + edges + '</g>', "0 0 100 20")
    out = _run(tmp_path, inject_overlay(page), _FOLD_SELECTION_HARNESS)
    # Lit with one of its lines (a node's neighbourhood, a reconnection loop),
    # back with the selection's end, lit when folded during it.
    assert out == {"lineLit": True, "cleared": False, "foldedWhileSelected": True}


def test_a_selection_lights_what_the_threshold_dims_and_dims_the_other_chains() -> None:
    assert "g.graph.has-selection .cs4g-below.hl { opacity: 1; }" in READABILITY_BLOCK
    assert "g.graph.has-selection g.cs4g-fold:not(.hl) { opacity: var(--dim-opacity, 0.12); }" in READABILITY_BLOCK
