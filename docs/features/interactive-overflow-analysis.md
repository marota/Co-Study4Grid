# Interactive Overflow Analysis

The **Overflow Analysis & Actions** tab — between Contingency (N-1) and
Remedial action — shows the recommender's overflow graph two ways. Its
default, **Geo** (§ 4), is the actions overview: the N-1 network diagram
with the remedial actions pinned on it and, once an analysis has built
one, the graph drawn over it ([action-overview-diagram.md](action-overview-diagram.md)).
**Hierarchical** embeds the upstream alphaDeesp HTML viewer in an iframe
and augments it with Co-Study4Grid–specific behaviour: semantic layer
toggles, action pins synchronised with the Geo view's, drill-down to the
SLD on double-click, and a per-pin filter widget that mirrors the shared
action filters.

This document is the contract for that feature. It collects every
moving part — upstream tags, geo-transform behaviour, overlay
wire-format, click semantics, filter sync — so the next person
debugging or extending the tab does not have to reverse-engineer it
from the code.

---

## 1. Architecture overview

```
┌─────────────────── Co-Study4Grid React frontend ─────────────────────┐
│ VisualizationPanel + App: build OverflowPin[] from result.actions +  │
│ n1MetaIndex + vlToSubstation + overviewFilters and post them to the  │
│ iframe. The pins on/off state lives in `overflowPinsEnabled` (default │
│ OFF); the canonical toggle is now INSIDE the iframe (§6.9 / §7.3) —   │
│ the former 📌 Pins toolbar button was retired (0.8.0).               │
└─────────────────────┬─────────────────────────────────────────────┬──┘
                      │ window.postMessage                          │
        cs4g:pins ▼   │   ▲ cs4g:pin-clicked                       │
        cs4g:filters ▼│   ▲ cs4g:pin-double-clicked                 │
                      │   ▲ cs4g:overflow-pins-toggled              │
                      │   ▲ cs4g:overflow-filter-changed            │
                      │   ▲ cs4g:overflow-layer-toggled             │
                      │   ▲ cs4g:overflow-node-double-clicked       │
                      │   ▲ cs4g:overlay-ready                      │
┌─────────────────────▼──────────────────────────────────────────────┐
│ Backend dynamic GET /results/pdf/{filename}: replaces the static    │
│ mount, reads the upstream HTML produced by the recommender, and     │
│ splices a <style>+<script> block before </body> via                  │
│ ``expert_backend.services.overflow_overlay.inject_overlay``.         │
└─────────────────────┬──────────────────────────────────────────────┘
                      │ HTML + injected overlay JS
                      ▼
┌─────────────────────────────────────────────────────────────────────┐
│ Upstream alphaDeesp ``interactive_html.py`` viewer:                 │
│  • ``data-attr-*`` flags on nodes / edges (sourced from explicit    │
│    attributes set by the recommender) drive the LAYER toggles.      │
│  • Layers grouped into 3 sections (Structural Paths / Individual    │
│    entities properties / Flow redispatch values), with a            │
│    Select-all / Unselect-all row, and a *dim*-instead-of-hide       │
│    toggle behaviour (`opacity 0.12`).                               │
│ Co-Study4Grid overlay JS (the inlined block):                       │
│  • Renders action pins on top of the SVG inside ``g.graph``.        │
│  • Adds an "Action pins filters" section to the sidebar.            │
│  • Forwards click / double-click / layer-toggle events back to      │
│    the parent.                                                      │
└─────────────────────────────────────────────────────────────────────┘
```

Phase split:
- **Phase A (upstream)** — `expert_op4grid_recommender` /
  `alphaDeesp` get the source-of-truth tagging.
- **Phase B (Co-Study4Grid backend)** — overflow HTML serving, the
  overlay injector, the relayout, the graph as JSON for the Geo view.
- **Phase C (Co-Study4Grid frontend)** — pin payload, popover,
  message routing (incl. the in-iframe pins toggle via
  `cs4g:overflow-pins-toggled`), filter sync.

---

## 2. Source-of-truth attribute tagging (upstream)

The recommender sets these explicit boolean flags on the overflow
graph it produces. The interactive viewer simply scans them — no
heuristic re-derivation from colours / shapes.

### 2.1 Node attributes

| Attribute              | Set by                                  | Drives                       |
|------------------------|------------------------------------------|------------------------------|
| `is_hub=True`          | `set_hubs_shape(...)` (auto)            | `Hubs` layer                 |
| `in_red_loop=True`     | `tag_red_loops(lines, nodes)`            | `Red-loop paths` layer       |
| `on_constrained_path=True` | `tag_constrained_path(lines, nodes)` | `Constrained path` layer     |
| `prod_or_load="prod"` + `value`  | `build_nodes` (auto)              | `Production nodes` layer (≥ 1 MW floor) |
| `prod_or_load="load"` + `value`  | `build_nodes` (auto)              | `Consumption nodes` layer (≥ 1 MW floor) |
| `in_evacuation_antenna=True` (+ `antenna_id`, `antenna_type`, `is_antenna_attachment`) | `tag_structural_antennas` (recommender ≥ 0.3.4) | `Evacuation antennas` layer (expertop4grid ≥ 0.3.4) |

Hubs are auto-tagged with `in_red_loop` AND `on_constrained_path`
so they always show up under those layers regardless of how the
recommender's lists are built.

`prod_or_load` is written on **every** node by upstream `build_nodes`
(see `alphaDeesp/core/graphs/power_flow_graph.py` and the
simulator-specific `build_nodes_v2` helpers in
`alphaDeesp/core/{grid2op,powsybl,pypownet}/*Simulation.py`). The
sign of `prod_minus_load` decides the kind:

* `prod_minus_load > 0` → `prod_or_load="prod"`, fillcolor `coral`
* `prod_minus_load < 0` → `prod_or_load="load"`, fillcolor `lightblue`
* `prod_minus_load == 0` → `prod_or_load="load"`, fillcolor `#ffffed`
  (the white "passive substation" placeholder — every node carries
  this even when it has neither prod nor load)

The viewer therefore filters on `abs(value) >= _PROD_LOAD_VALUE_FLOOR_MW`
(1 MW by default) when populating the Production / Consumption layers
so the placeholder zero-balance nodes don't flood the Consumption
toggle. Bumping the floor is an
`alphaDeesp/core/interactive_html.py` knob.

### 2.2 Edge attributes

| Attribute              | Set by                                  | Drives                       |
|------------------------|------------------------------------------|------------------------------|
| `is_overload=True`     | `highlight_significant_line_loading`    | `Overloads` layer            |
| `is_monitored=True`    | `highlight_significant_line_loading`    | `Low margin lines` layer     |
| `in_red_loop=True`     | `tag_red_loops(lines, nodes)`            | `Red-loop paths` layer       |
| `on_constrained_path=True` | `tag_constrained_path(lines, nodes)` | `Constrained path` layer     |
| `in_evacuation_antenna=True` | `tag_structural_antennas` (recommender ≥ 0.3.4) | `Evacuation antennas` layer |
| `reconnection_loops="L1 L2"` | the null-flow step (expertop4grid ≥ 0.3.6) | a click on the line lights its reconnection loop |

`is_overload` is a strict subset of `is_monitored` — every overload
is also a low-margin line; the inverse is not true.

**Evacuation antennas** (recommender 0.3.4 + expertop4grid 0.3.4) are
parts of the grid tied to the constrained path through one node,
whose production leaves through it. Their report is ~0, so their
branches are gray and the reduced graph used to prune them: it now
keeps them, drawn in ochre with their report, and the viewer lists
them under *Structural Paths*. Nothing on the Co-Study4Grid side
filters layers, so the new layer shows up as is. The analysis
`result` event also forwards the detected antennas as
`structural_antennas` (`antenna_id`, `antenna_type`,
`attachment_sub_name`, `export_mw`, …), and their generators become
curtailment / redispatch levers — see
[`curtailment-loadshedding-pst-actions.md`](curtailment-loadshedding-pst-actions.md) § 8.

**Reconnection loops** (expertop4grid 0.3.6). A null-flow path carries no
report until its open line is reconnected, so it is drawn at the width
floor and reads like every other zero-report line. The null-flow step
tags each of its lines with `reconnection_loops`: the open lines whose
reconnection makes the path a loop, space-separated (those cutting it;
an open line beside a line in service does not). A click on such a line
lights the loop — the dashed open line its own, any other line every loop
it is on — and dims the rest: in the viewer (both layouts' iframe, which
names it in the selection chip, § 4d) and in the Geo view (§ 4), whose
`/api/overflow-graph` lists them on each line. Graphs drawn before 0.3.6
carry no tag: nothing to click.

### 2.3 Recommender wiring

`make_overflow_graph_visualization` (in
`expert_op4grid_recommender.graph_analysis.visualization`) accepts
the four lists (constrained-path lines/nodes, red-loop lines/nodes)
and the overloads list, then calls `tag_constrained_path`,
`tag_red_loops`, and `highlight_significant_line_loading` on the
graph before serialising.

---

## 3. Layer-toggle UI (upstream `interactive_html.py`)

The viewer's sidebar groups layers into three labelled sections:

| Section                          | Layers                                                                                                       |
|----------------------------------|--------------------------------------------------------------------------------------------------------------|
| **Structural Paths**             | Constrained path, Red-loop paths, Evacuation antennas (expertop4grid ≥ 0.3.4)                                |
| **Individual entities properties** | Reconnectable, Non-reconnectable, Swapped flow, Overloads, Low margin lines, Hubs, Production nodes, Consumption nodes |
| **Flow redispatch values**       | Positive, Negative, Null                                                                                     |

Production / Consumption nodes carry no edges — they are pure
node-only filters driven by `prod_or_load` + `value`. The sidebar
swatch is a small filled circle in the matching node fillcolor
(coral for prod, lightblue for load) so the visual mapping
between the swatch and the actual nodes on the canvas is direct.

### Section ordering

`_LAYER_SECTIONS` (Python dict in `interactive_html.py`) maps each
canonical layer key to its section. `_SECTION_ORDER` is the
top-to-bottom render order. Layers without a section assignment are
dropped entirely (e.g. the historical `color:black`, `color:gray`,
`color:darkred` buckets — replaced by the explicit `is_overload` /
`is_monitored` flags).

Each layer in the JSON model carries a `section` field; the JS
template emits one `<h3 class="layer-section-header">` whenever the
section name changes between consecutive layers.

### Dim-instead-of-hide

Toggling a layer off applies a `.layer-off` class to its claimed
nodes AND edges. The CSS rule is:

```css
.graph .layer-off { opacity: 0.12; }
```

(*not* `display: none` — pointer-events stay live, and the operator
can still see the topology). The one exception is **Evacuation
antennas**: unticked, the antenna leaves the drawing and the view fits
the rest — see § 4d.

### Membership-based dim model

Each node/edge knows the set of layers that claim it. The upstream
viewer lit an element while **at least one of its claiming layers** was
checked — so unticking *Negative* left lit every negative line that the
constrained path or a red loop also claimed, and unticking *Positive*
the positive ones (2026-12). Co-Study4Grid re-applies `.layer-off` after
the viewer's own handler with the Geo view's rule
(`overflow_readability.py`, `overflowGeo.ts` `dimmedByLayers`):

- **An unticked layer takes its members off, whatever else holds them**: a
  line stays lit only while **every** layer it belongs to is ticked.
- **A node goes by its lines**: the lines' layers list their ends among
  their nodes, so a node stays lit while one of its lines does — and while
  its own node layers (hubs, production, consumption: layers of nodes only)
  are ticked. A node without a line (an antenna's lone node) goes by its
  layers, as a line does.
- Every layer ticked: nothing dims. What no layer holds dims as soon as one
  is unticked.

So to look at one kind of line, untick the others: *Unselect all* then a
single tick shows only what that layer alone holds.

### Endpoint-node inclusion

For colour layers, style layers, and the edge-only semantic layers
(Overloads, Low margin lines), the layer's `nodes` list is augmented
with the bbox-endpoint nodes of every claimed edge. Toggling
"Overloads" alone keeps the substations the overload connects
visible — no floating edges in dimmed space.

### Select-all / Unselect-all

A "Select all · Unselect all" link row sits above the layer
checkboxes; both flip every layer at once and dispatch the same
`change` event the individual checkboxes do.

### Edge-id alignment regression guard

`_align_edge_ids_with_svg()` walks the SVG `<title>` strings and
re-keys the JSON edge model so SVG `id="edgeN"` and JSON edge index
agree on `(src, dst)` endpoints. Without it, graphviz's two output
streams (SVG vs JSON) drift in independent orderings and the
`data-source` / `data-target` attributes on `<g class="edge">`
collide with their `<title>` content. This was a critical bug that
made the layer membership for some edges flat-out wrong.

---

## 4. The Geo view: the graph and the actions on the N-1 network diagram

Geo is where the tab opens (`useOverflowLayout`, `DEFAULT_OVERFLOW_LAYOUT
= 'geo'`, back to it at each new contingency) and, since 2026-12, the
**actions overview** too: the Remedial action tab's former overview merged
into it ([action-overview-diagram.md § Where it lives](action-overview-diagram.md#where-it-lives)).
Before any graph exists — no analysis yet, or manual actions only — it
shows the N-1 diagram and the pins, its panel reduced to the pins and no
Hierarchical / Geo toggle (that needs an overflow file); while the
analysis runs a notice says its graph will be drawn there.

Geo used to be a server-side SVG transform moving graphviz's ellipses to
geographic coordinates (`overflow_geo_transform.py`, retired 2026-12): a
second map, with its own scale, shapes and pan / zoom. It is now drawn by
the frontend **over the N-1 NAD itself**, the map the operator reads on
the state tabs (`components/OverflowGeoView.tsx`):

- **Data.** `GET /api/overflow-graph?file=<overflow html>`
  (`overflow_graph_api.py` → `services/overflow_graph_model.py`) reads the
  model the recommender's viewer embeds: voltage-level nodes (display
  name, production / consumption, flags), lines (`line` = the branch id
  the NAD draws, the report, colour, style, the flags the layers read, an
  overload's loadings) and the layers with their members. It reads the
  file the hierarchical view serves, so a reloaded session works too.
- **Background.** The N-1 tab's SVG, cloned and dimmed
  (`utils/svg/dimmedNad.ts`), the contingency and overloads haloed as on
  the N-1 tab; with a graph the NAD's own VL labels are hidden (the layer
  names the graph's nodes).
- **Lines** (`utils/svg/overflowGeo.ts` → `overflowGeoRender.ts`): each
  follows its branch's polyline (`readBranchGeometry`), oriented along the
  flow — by voltage-level ids, else by the power printed at end 1; a line
  the NAD lacks is a straight segment between its voltage levels, else
  counted as off the map. Colour from the recommender's: + orange / −
  blue (Impacts palette), null grey, antenna ochre, the overloaded line
  black in both themes (cut, out of the computation) — **black counts as
  the overload even without `is_overload`**. Width `2 + 10·sqrt(|report| / max)` screen px
  (`non-scaling-stroke`), a chevron along the flow at mid-length, the
  NAD's brick-orange halo under an overload (denser than the others,
  0.85), yellow under a low-margin line, a dark casing under the
  constrained path, dashes / dots for reconnectable
  / non-reconnectable lines.
- **Reports** are written by `BranchLabelLayer`, fed the reports as
  `flow_deltas`: the Impacts reading (`-48`), its hover tooltip (both
  ends, MW, loading, ΔP). The `Values` switch under `Geo | Hierarchical`
  hides them for a lighter map — the switch of the NAD tabs, one state for
  all (`branchLabels.showValues`, `value_labels_toggled`); the colours,
  widths and the hover stay.
- **Nodes**: a ring hugging the voltage level's disk as drawn (large
  grids boost the disks by a transform: measured on screen), at least 7 px
  — coral for production, blue for consumption (from 1 MW), grey
  otherwise; a diamond for a hub; the name under it, placed by rank (hub,
  constrained path, |production − consumption|) and left out when it
  would overlap a placed one. **Click a name: the voltage level's SLD**, as
  on the state tabs; the ring answers like a disk (click zooms on it,
  double-click opens the SLD). The graph layer is inert (its lines let the
  NAD under them answer), so the ring, diamond and name opt back in
  (`pointer-events` + pointer cursor in `App.css`, `data-vl-disk` /
  `data-vl-name` for the click layer — [vl-disk-interactions.md § Names and
  rings a view draws itself](vl-disk-interactions.md)); a dimmed node stays
  inert. (The Hierarchical view's nodes open the SLD on a double-click.)
- **Reconnection loops** (`useOverflowGeoGraph`, `loopSelectionOf`): a
  line carrying `reconnection_loops` (§ 2.2) gets a 14 px transparent
  stroke over it (`nad-overflow-edge__hit`, inert when dimmed). A click on
  it lights the loop — a dashed open line its own, any other line every
  loop it is on — whatever the layers and the report threshold, and dims
  the rest; its labels alone stay. A chip at the top names it (display
  names) with the count of its lines and a **✕ Show all** button. Show
  all, Esc, a second click on the line or a click on empty space (not a
  graph node, not a pin) let it go; a pan is no click (`CLICK_SLOP_PX`);
  a new graph drops it. Logged as `overflow_loop_selected` (`line`,
  `loops`) and `overflow_loop_cleared` (`reason`).
- **Layers panel** (`OverflowGeoLayersPanel.tsx`, top-left): the
  viewer's layers by section with their counts and the layer rule of the
  hierarchical view (§ 3, Membership-based dim model: an unticked layer
  dims every line it holds, whatever else holds it; a node dims with its
  lines or its own node layer), *Select all / Unselect all*, *Dim reports under N MW* (an
  overload never), then the **📌 Action pins** toggle (on by default,
  greyed while there is nothing to pin) with the pin counter, the feed
  badge's legend and the two filters — *Show unsimulated* and *Combined
  only*, the shared `overviewFilters` the action feed and the iframe
  sidebar also read (inactive while the pins are off) — and the count of
  lines off the map. Each layer has the chip of what it draws: Positive
  orange, Negative blue; *Constrained path* black and blue, the colours of
  its lines (the overload, the negative reports); *Overloads* black within
  the constraint's brick orange. Without a graph only the pins' part shows. Logged as in the iframe:
  `overflow_layer_toggled`, `overflow_select_all_layers`,
  `overflow_pins_toggled`; the two filters as on the overview
  (`overview_unsimulated_toggled`, `overview_filter_changed` with
  `kind: 'combined_only'`).
- **As on the other tabs**: pan / zoom (`usePanZoom`, no canvas proxy —
  the layer would vanish under it), +, *Unzoom* (the fit: contingency,
  overloads, pins and graph) and −, the asset focus field, the legend and,
  detached, the Tie (the tied-tabs sync's `'overflow'` slot); a voltage
  level's hover name, click (zoom on it) and double-click (its SLD,
  `overflow_node_double_clicked`).
- **Action pins** (`hooks/useOverviewPins.ts`, the overview's filtered
  three-pass build; `applyActionOverviewPins`): click → the action's card
  next to the pin (`usePinPopover`; a click on the card opens the action
  on the Remedial action tab), double-click → its substation's
  post-action SLD (the substation from the hierarchical view's pin
  payload; the action itself when unknown), double-click on an
  un-simulated pin → its simulation, the operator staying on the tab and
  the Remedial action tab glowing until visited. Logged as the overview
  was (`overview_*`), the SLD double-click as the iframe's
  (`overflow_pin_double_clicked`).
- **Switching** (`useOverflowLayout`) is a view change. The iframe is
  mounted the first time its view is opened on a graph — the server lays
  it out then, not after each analysis — and kept, hidden, so the
  hierarchical view keeps its state. Geo needs the N-1 diagram (the
  button says so when it is missing), no `grid_layout.json`.

---

## 4b. Node names and redispatch colours (both layouts)

- **Display names.** `GET /results/pdf/{filename}` runs
  `relabel_overflow_nodes(html, overflow_node_names(network_service))`
  (`expert_backend/services/overflow_labels.py`) before the overlay: a
  node whose `data-name` (a voltage level id) has a display name
  (`network_service.get_voltage_level_names()`, the `VoltageLevelNames`
  rule every view shares — `Piquage GIEN / TABARDERIE 225kV`, not
  `virtual_way_86345552_1-225 225kV`) is labelled by it, and
  `data-attr-label` carries it (the viewer's tooltip and selection panel
  list it). Graphviz sized the node for its old label: a longer name is
  set smaller (ratio of lengths), on two lines — split after the ` / `
  nearest the middle — when it is under 75 % of it, never under 60 % of
  the font (cut with `…` past that). A node with no display name, or a
  label graphviz already split, is left alone; nothing changes when no
  network is loaded.
- **Search by name.** The upstream search matches `data-name` only (the
  raw id); the overlay adds a second `input` listener that also matches
  `data-attr-label`.
- **Impacts palette.** Upstream draws the flow redispatch coral (+) and
  blue (−). The overlay CSS repaints the **edges** (paths, arrowheads,
  tapered bodies) and their legend swatches with the NAD's Impacts colours
  (`DELTA_POSITIVE` / `DELTA_NEGATIVE` = tokens.css
  `--signal-delta-positive` / `--signal-delta-negative`, pinned by
  `test_redispatch_colours_are_the_nads_impacts_palette`). Nodes keep
  their coral production / light-blue consumption fills.

## 4c. The hierarchical layout, laid out again for the app

The recommender lays the graph out once, with graphviz `dot`, in its own
vocabulary (Times 10 pt, raw ids, 2 px voltage border, edge widths linear
in the report up to 15 px, an overload as three parallel 15 px strokes,
a constrained path that zig-zags). `GET /results/pdf/{filename}` serves a
overflow file through
`relayout_for_network` (`expert_backend/services/overflow_relayout.py`)
before the relabel and the overlay:

- **Rebuilt from the viewer's own model.** The upstream HTML embeds
  `const MODEL = {…}` — every node and edge with its graphviz attributes.
  `build_dot_graph` turns it back into a `pydot` digraph (layout outputs
  `pos` / `width` / `height` / `lp` dropped; the flags the layers read
  kept), and the upstream `build_interactive_html` runs `dot` again — the
  viewer, its layers, its `data-*` attributes and the SVG ↔ model edge-id
  alignment stay the recommender's own.
- **Nodes**: labelled by the display name (two lines, `\n`, split after
  the ` / ` nearest the middle, past 26 characters) so `dot` sizes them
  for it; laid out in Helvetica (the only sans font `dot` measures) and
  shown in the app's stack (`Inter, system-ui, …`, overlay CSS); a 3.5 px
  ring in the NAD's colour for the voltage (pypowsybl's default
  `.nad-vl<low>to<high>` palette — 400 kV `#d32f2f`, 225 kV `#2e7d32`, …),
  from `get_nominal_voltages()` else the `…kV` ending the label.
- **Edges**: width `8 · sqrt(|report| / max |report|)`, at least 1.2 px, so
  small reports stay readable without the large ones saturating (and the
  arrowhead scaled back so it does not balloon with the stroke); reports
  read `+29 MW` / `-62 MW` (an overload's HTML label likewise).
- **Backbone**: the constrained-path nodes form one `dot` `group` — the
  path is drawn as a straight vertical spine.
- **Overload / low margin**: the `X:yellow:X` compound colour becomes a
  single stroke; `add_halos` slides a translucent stroke under it — the
  NAD's overload brick orange (`#d65616`, opacity 0.85) under an
  overload, yellow under a low-margin line (0.55; class `cs4g-halo`).
  Black counts as the overload even without the flag; it stays black on
  the dark canvas, its arrowhead outlined in the brick orange. The
  sidebar keys them as the Geo view's panel does (`overflow_palette.py`,
  with the Impacts colours of the redispatch): *Constrained path* black
  and blue, *Overloads* black within the brick orange.
- **Once per file**: `relayout_overflow_file` caches on the file's path,
  mtime, size and number of display names (a network loaded later lays it
  out again); `<!-- cs4g-relayout:1 -->` marks the result so it is never
  laid out twice. Without a model, or when `dot` fails, the recommender's
  layout is served unchanged (the § 4b relabel still names it).
## 4d. Readability controls (iframe sidebar)

`services/overflow_readability.py` ships a `<style>` + `<script>` block the
overlay injects with its own (`READABILITY_BLOCK`). A **Readability**
section sits above *Selection*. The script also re-applies the layer rule
after the viewer's own handler (§ 3, Membership-based dim model): an
unticked layer dims every line it holds, whatever else holds it.

- **Dim reports under N MW** — a slider from 0 to the largest |report|: an
  edge under it is dimmed (`cs4g-below`, the viewer's dim opacity), an
  overload never; a node whose every edge is dimmed is too.
- **Fold passive chains (k nodes)** — a passive node has under 1 MW of
  production or consumption (`value`), is not a hub, and has exactly two
  edges, drawn as strokes (a swapped-flow edge is polygons) and not an
  overload. A run of them between two other nodes, edges all in one
  direction, folds into one line: the chain's own strokes joined (each
  following `M` turned into `L`), the last arrowhead, the first report,
  and a `+k` badge on the middle node whose tooltip lists the folded
  names; a click on the badge unfolds that chain, unticking unfolds all.
  Folded elements are hidden with `visibility` so the pin overlay can
  still measure them. The PyPSA grids put a load on every bus, so they
  rarely have passive chains; RTE grids have many.
- **Evacuation antennas, unticked, leave the drawing.** An antenna is a
  side branch: dimmed like the other layers, its nodes stayed fully drawn
  (they are also production / consumption nodes) and kept the view as
  wide as before. Unticked (`semantic:in_evacuation_antenna`), its edges
  are hidden (`cs4g-hidden`, with `visibility`) — one also on a ticked
  constrained path or red loop stays —, then every node left without a
  visible edge (an antenna node without edges too; a node on a ticked
  structural path stays), and the view fits what is left, 4 % + 8 units of
  margin. The viewer's ⟲ then goes back to that fit. Ticked again — or
  *Select all* —, the whole graph is back, in view and as ⟲. The pin
  overlay skips hidden nodes and edges and redraws on the script's
  `cs4g:graph-visibility` event, so their pins go with them.
  The viewer keeps its pan / zoom box in a closure, and a box written on
  the `<svg>` from outside would be undone by the next wheel or drag, so
  `inject_overlay` splices a hook into the viewer's script
  (`expose_view_hook`: `window.__cs4gSetView(box, home)` right after
  `const initial = vb.slice();`). Another viewer, without that line, is
  served unchanged: the antenna still leaves, the view stays.
- Edge labels get an outline of the canvas colour (`paint-order: stroke`),
  dark in the dark theme.
- **A selection wins** — a node's neighbourhood or a reconnection loop
  (§ 2.2): what it lights stays lit under the threshold
  (`.has-selection .cs4g-below.hl`), and a folded chain follows it: lit
  with one of its lines, dimmed with the rest otherwise (the folded lines
  themselves are hidden, so the chain shows their state).

### Back to the whole graph after a selection

A click on a node lights it and its neighbours and dims the rest. The
viewer clears that on Esc — only while its frame has the focus — or on a
click on the `<svg>` itself, which Graphviz covers with a white background
`<polygon>`: a click on empty space never reached it, and nothing on screen
brought the whole graph back. `services/overflow_selection.py`
(`SELECTION_BLOCK`, injected after the readability block):

- **a click on empty space** clears the selection (not one on an edge, a
  fold or a pin), and so does **the selected node clicked again**, or the
  line whose reconnection loop is selected (§ 2.2);
- while a node or a reconnection loop is selected, a chip at the graph's
  top left names it (a node by its label, not its id; a loop by its open
  lines, `Reconnection loop: …`) with a **✕ Show all** button, and the
  sidebar's *Selection* section has a **Clear selection** one; the chip
  follows the viewer's classes (`has-selection`, `selected`), so Esc hides
  it too;
- **a drag is a pan, not a click** (over 4 px of travel, `CLICK_SLOP_PX`):
  it neither selects nor clears — the viewer cleared whenever a pan ended
  on another element than it started on — nor opens a pin;
- the viewer's hint lists every way back, and the click on a line of a
  null-flow path when the graph has some.

The script clears as the viewer's own `clearSelection` does (the classes,
*Nothing selected.*), which its closure keeps out of reach.

---

## 5. Overlay injection

> **Same-origin serving (0.8.0).** The overflow-graph HTML is served
> **same-origin** with the backend (via the dynamic
> `GET /results/pdf/{filename}` route in `main.py`), so the iframe
> works in the one-container HuggingFace Docker Space as well as in
> local dev. `pinGlyph.js` is shipped alongside the backend in that
> image, so `inject_overlay` never 500s on a missing shared module.

`expert_backend/services/overflow_overlay.py:inject_overlay(html)`
splices a single `<style>` + `<script>` block (with deterministic
`id` attributes) before the closing `</body>` tag. Idempotent — a
re-injection on the same file replaces the previous block.

The `<script>` body is built from a Python f-string that interleaves:
1. The full content of the **shared module**
   `frontend/src/utils/svg/pinGlyph.js` (read at request time, with
   ESM `export` keywords stripped via regex). Both this script
   AND the React Action Overview pin renderer (`actionPinRender.ts`)
   call into the same `createPinGlyph` factory — visual contract,
   colour palette, status symbols all in one place.
2. The Co-Study4Grid–specific overlay code (filters panel, pin
   layer, click handlers).

A regression test (`test_injected_script_parses_as_valid_js`) asserts
the resulting script parses cleanly. A duplicate `const SVG_NS`
between `pinGlyph.js` and the overlay IIFE silently disabled every
listener once — guarded since.

---

## 6. Action-pin overlay

### 6.1 Pin payload (parent → iframe)

```ts
interface OverflowPin {
    actionId: string;
    /** Primary anchor: substation id (overflow node `data-name`). */
    substation: string;
    /** Fallback node anchors when the graph is keyed by VL ids. */
    nodeCandidates?: string[];
    /** Edge anchors — pin lands at the midpoint of the matching edge. */
    lineNames?: string[];
    label: string;            // e.g. "92%", "DIV", "ISL"
    severity: 'green' | 'orange' | 'red' | 'grey';
    isSelected: boolean;
    isRejected: boolean;
}
```

Posted as `{ type: 'cs4g:pins', visible, pins: OverflowPin[] }`.

### 6.2 Anchor priority (mirrors `actionPinData.resolveActionAnchor`)

`buildOverflowPinPayload` in
`frontend/src/utils/svg/overflowPinPayload.ts` resolves each action
to an anchor in this priority order:

1. **Load-shedding / curtailment** → VL node directly (early
   return; never carries `lineNames`).
2. **Primary line targets** (`getActionTargetLines`) → emits
   `lineNames=[…]`; overlay anchors at edge midpoint.
3. **Voltage-level targets** (`getActionTargetVoltageLevels`) → VL
   node anchor.
4. **`max_rho_line` fallback** — only used when neither (2) nor (3)
   produced anything; emitted as the single `lineNames` entry.

This mimics `resolveActionAnchor` for the Action Overview NAD.
Coupler / node-merging / generic VL actions therefore land on their
substation node, NOT on their incidental `max_rho_line`.

### 6.3 Pin rendering — shared glyph factory

`frontend/src/utils/svg/pinGlyph.js` is plain ES JavaScript with
two consumers:

- **React/TS bundle**: imported by `actionPinRender.ts` for the
  Action Overview NAD pin layer.
- **Iframe overlay**: read as text by the Python backend, ESM
  `export` keywords stripped, body inlined into the overlay
  `<script>` block.

The factory returns an `<g class="cs4g-pin">` element with:
- Teardrop bubble (half-circle on top, tip at the anchor (0, 0))
  drawn by a single `<path>` whose fill follows the severity
  palette (`SEVERITY_FILL` / `_DIMMED` / `_HIGHLIGHTED`).
- White chrome circle behind the loading-rate label.
- Status symbol above the bubble: gold star when selected, red cross
  when rejected.
- Same colour palette as the React `pinColors*` design tokens (a
  `pinGlyph.test.ts` assertion enforces parity).

### 6.4 Anchoring math (overlay-side)

`overflow_overlay.py` provides four helpers:

- `projectToLayer(node, layer, lx, ly)` — composes
  `layer.getCTM().inverse() × node.getCTM()` to map a point from a
  node's local coordinate space into the pin layer's space. The pin
  layer is appended INSIDE `<g class="graph">` so it inherits
  graphviz's translate / scale; without the CTM math, `getBBox()`
  returned coordinates that don't include the node's own
  `translate(...)` and every pin landed at (0, 0) of `g.graph`.
- `nodeCentre(names, layer)` — walks the candidate list against
  `[data-name="<name>"]`; when a match exists, returns the node's
  *top-edge* centre (so the pin tip touches the node and the body
  floats above the label).
- `edgeCentre(lineNames, layer)` — looks up
  `[data-attr-name="<line>"]` and prefers the **visual mid-arc of
  the rendered Bézier path** via `path.getTotalLength()` +
  `path.getPointAtLength(len/2)`, projected back into the layer's
  coord system. Falls back to the bbox-midpoint of the
  `data-source` / `data-target` node pair when the SVG length APIs
  are unavailable. Tried BEFORE `nodeCentre` when the pin payload
  carries `lineNames`. (The geometric midpoint between endpoint
  nodes was off-curve for any edge graphviz draws as a curve —
  parallel transformers, lines bowing around obstacles — and put
  pins like ``reco_CHALOL31LOUHA`` on a different line entirely.)
- `spreadPins(anchors, baseR)` + `setPinOffset(…)` — final pass,
  shared with the Action Overview (`frontend/src/utils/svg/pinGlyph.js`):
  pins whose footprints overlap — same anchor or merely nearby ones,
  combined pins included — are regrouped in rows just above their
  anchors, each with a thin leader line back to a dot on its anchor,
  so every pin stays visible and clickable. See
  `docs/features/action-overview-diagram.md#overlapping-pins`.

### 6.5 Pin radius

`basePinRadius(layer)` samples the first `.node` group's bbox and
multiplies by 0.55, then scales the result through the layer CTM so
the radius is in the same coordinate space as the centres. Cached
per render pass (`cachedR`) — every node in a graphviz dot output
shares the same shape size class.

### 6.6 Click semantics

The pin's `<g>` listens for both `click` and `dblclick`:

- **Single click** — debounced via 250 ms `setTimeout`. If the
  timer fires (no double click follows) the overlay posts
  `cs4g:pin-clicked` with the pin's
  `getBoundingClientRect()` (in iframe-screen pixels).
- **Double click** — clears the pending single-click timer and
  posts `cs4g:pin-double-clicked` with `{ actionId, substation }`.

The debounce is a structural requirement: without it the first click
fires `onActionSelect` (which switches the active main tab), and the
follow-up `dblclick` can no longer drill into the SLD.

### 6.7 Parent-side handlers

| Message | Parent handler | Effect |
|---|---|---|
| `cs4g:pin-clicked` | `onOverflowPinPreview(actionId)` + opens `ActionCardPopover` anchored on the pin | Feed scrolls to the matching card AND a floating popover (the SAME `ActionCardPopover` the Action Overview uses) opens around the pin. NO tab switch. |
| `cs4g:pin-double-clicked` | `handleOverflowPinDoubleClick(actionId, substation)` | Closes the popover, opens the SLD overlay with `forceTab='action'` for that substation. |

The popover translates iframe-screen coordinates to parent-screen
coordinates via `iframe.getBoundingClientRect()` and uses the same
`decidePopoverPlacement` / `computePopoverStyle` helpers as the
Action Overview pin.

### 6.8 SLD overlay action sub-tab

`SldOverlay`'s tab filter previously gated the action sub-tab on
`actionDiagram` (the *main-window* NAD action variant). When opened
via overflow-pin double-click, that's null. The filter is now:

```ts
if (tabMode === 'action') return !!actionDiagram || !!vlOverlay.actionId;
```

— so the action sub-tab is offered whenever the SLD overlay is
scoped to an action, regardless of whether the main NAD is on the
action variant.

### 6.8b The overflow analysis's state: its card

The overflow graph is the change of the flows when the lines it cuts —
the overloads kept for it (`lines_overloaded_ids_kept`), then the
operator's extra lines to cut (`extra_lines_to_cut_ids`) — are
disconnected from the N-1 state. That state is a card among the
suggestions.

- After the discovery, step 2 simulates the disconnection of those lines
  as a manual action (the step-1 observations, the operator's overloads —
  `AnalysisMixin._simulate_overflow_cut`, helpers in
  `expert_backend/services/analysis/overflow_cut.py`), registered in
  `_last_result` for its variant diagrams, and adds it to the suggestions
  (`overflow_cut.add_to_suggestions`): `disco_<line>` joined by `+`,
  sorted like every combined id, so a reload or a Game Mode lever reads it
  part by part; a `disco_<line>` the action dictionary lacks is added to it
  first, and the combined id leaves the dictionary again at once — the
  next discovery reads it and must not take the cut for a candidate. A
  recommender suggestion with the same id becomes that card, without a
  second simulation.
- Its `origin` is `overflow_analysis` (the card's source row reads
  *Overflow analysis*) and its description starts with `Overflow
  analysis:`. It is sorted with the other suggestions — by max loading,
  usually low in the list, since cutting the overloads moves their flow
  onto other lines. None without an overflow graph, in antenna mode, or
  when its simulation failed (the suggestions are then left as they are).
  Simulated in AC like the other cards, its flows can differ a little from
  a graph built in DC (`USE_DC_FOR_OVERFLOW_GRAPH`). The Combine Actions
  modal does not list it among its computed pairs (the operator combined
  nothing), and the action-type filter reads each of its parts by its id.
- The graph's reports themselves read on the N-1 SLD (§ 6.8c): the state
  the operator edits and acts from. (An *OVERFLOW* sub-tab drawing this
  card's state in the SLD was tried first; the N-1 Overflow graph mode
  replaced it.)

### 6.8c The graph's reports on the N-1 SLD

The N-1 state is the one the operator edits and acts from, so its SLD can
read the overflow graph: its header's **Overflow graph** switch
(`sld-overflow-graph-toggle`, N-1 sub-tab only, once `GET /api/overflow-graph`
gave the graph of `result.pdf_url`) turns every branch feeder into its line's
report — `+16` / `-25`, whole MW — in the graph's colours (the line's role,
`overflowGeo.edgeRole`: positive, negative, overload, antenna, null), and the
feeders the graph leaves out into a grey dash (`utils/svg/sldFlowVisuals`,
`paintOverflowReports`; `overflowGeo.overflowReportsOf` maps the graph's lines
by branch id). It is a mode of its own: the MW / Loading % and Flows / Impacts
switches are greyed while it is on, and come back as they were. It shows the
whole graph, whatever the Geo view's layers or threshold. The fetch is
`hooks/useOverflowGraph` (the Geo view's too), run while the SLD is on N-1.
The switch is a view setting: `useDiagrams.sldOverflowGraph`, off at each
study (`view_state.sld_overflow_graph`), logged as `sld_overflow_graph_toggled`.
Each opening of an SLD sets it from where the SLD comes from
(`useDiagrams.handleVlDoubleClick`): on from the Overflow Analysis & Actions
tab — a graph node, a VL of the Geo view, a pin — so the SLD reads as the
graph it was opened from; off from another tab, which the SLD then reads in
its own values. Moving the open SLD keeps it (`useDiagrams.reopenSld`: a
feeder name followed, an action simulated from the SLD).

### 6.9 Pins toggle UI

**The standalone `📌 Pins` toolbar button in `VisualizationPanel`
was retired in 0.8.0.** The canonical pins on/off toggle now lives
**inside the iframe**, in the header of the "Action pins filters"
section (📌 + checkbox). That section is always visible — see §7.3 —
so the operator can enable pins before any have been requested; when
the toggle is off the section dims its remaining inputs.

Flipping the in-iframe toggle posts `cs4g:overflow-pins-toggled
{ enabled }` up to the parent, which flips `overflowPinsEnabled` and
re-broadcasts the pin payload + on/off state via the existing
`cs4g:pins` envelope so the iframe UI re-syncs.

State + posting:
- `App.tsx` owns `overflowPinsEnabled: boolean` (default `true`, back
  on with each study; it drives the Geo view's pins too),
  `overflowPinsAvailable: !!result.actions`, `overflowPins:
  OverflowPin[]` (memoised; rebuilt when actions / metaIndex /
  vlToSubstation / monitoringFactor / selectedIds / rejectedIds /
  overviewFilters change), `overflowUnsimulatedPins: OverflowPin[]`
  (memoised; gated on `overviewFilters?.showUnsimulated`), and
  `allOverflowPins = [...overflowPins, ...overflowUnsimulatedPins]`
  which is the actual payload posted to the iframe.
- `VisualizationPanel` posts `cs4g:pins` (payload + on/off state) on
  every relevant change, after the `cs4g:overlay-ready` handshake,
  AND in response to a `cs4g:overflow-pins-toggled` message from the
  iframe.

### 6.10 Un-simulated pin layer

Mirrors the Action Overview's "Show unsimulated" behaviour: when
the operator ticks **Show unsimulated** (parent OR iframe sidebar),
every action that has a recommender score but no simulation result
yet is rendered as a dashed grey "?" pin so it can be discovered and
double-clicked into a manual simulation.

#### Payload builder

`buildOverflowUnsimulatedPinPayload` in `overflowPinPayload.ts` mirrors
the simulated-pin builder but:

- Walks `actionsScoreInfo` (the score table) instead of
  `result.actions`.
- Skips any action already present in the simulated set
  (`simulatedIds`).
- Sets `unsimulated: true` on the resulting `OverflowPin`.
- Resolves the same anchor priority (load-shed / curtail → VL,
  primary lines → edge midpoint, VL targets → VL node,
  `max_rho_line` last resort); an id that resolves none of them — an
  injection's, naming a generator / load — falls back on the voltage
  level it was scored on (`scoreInfo[id].substation`, from the score
  params), mapped to its substation through `vlToSubstation`, the
  voltage level itself as node candidate.
- Populates the `title` field with `buildUnsimulatedPinTitle(id,
  scoreInfo)` — the SAME helper consumed by the Action Overview pin
  layer (exported from `actionPinData.ts` for cross-module reuse).
  Multi-line content: `"<id> — not yet simulated (double-click to
  run)\nType: …\nScore: … — rank N of M (max …)\nMW start: …\n…"`.
- Accepts the same optional `overviewFilters` argument as the
  simulated builder. When `overviewFilters.actionType !== 'all'`
  ids that don't match the active type chip are skipped before
  anchor resolution — mirroring the Geo view's
  `unsimulatedPins` memo (`hooks/useOverviewPins.ts`).
  The match precedence is identical: prefer `scoreInfo[id].type`
  when supplied, fall back to id-based heuristics in
  `classifyActionType`. Without this the Overflow Analysis tab's
  ACTION PINS FILTERS chip row would appear inert because the
  unsimulated layer is usually the dominant pin set on the graph
  (regression fix 2026-05-05).

#### Wire-format addition

The `OverflowPin` interface gains two optional fields:

```ts
interface OverflowPin {
    /* …existing fields… */
    /** True for score-only pins from buildOverflowUnsimulatedPinPayload. */
    unsimulated?: boolean;
    /** Multi-line tooltip; falls back to actionId in the overlay. */
    title?: string;
}
```

#### Overlay rendering (`overflow_overlay.py`)

When `pin.unsimulated === true` the overlay:

- Calls `createPinGlyph({ ..., dimmed: true })` from the shared
  factory so the body fill follows the dimmed severity palette.
- Sets `data-unsimulated="true"` on the pin `<g>` (CSS hook + test
  selector).
- Applies a dashed stroke (`stroke-dasharray="3,3"`) AND
  `opacity: 0.5` to the bubble — visual parity with Action Overview.
- Reads `pin.title` (with fallback to `pin.actionId`) and emits a
  `<title>` child on the pin so the browser's native hover tooltip
  shows the multi-line score / rank / MW-start string.

#### Distinct double-click route

A double-click on an unsimulated pin posts
`cs4g:overflow-unsimulated-pin-double-clicked` (NOT the regular
`cs4g:pin-double-clicked`). The parent's `VisualizationPanel`
message router calls `onSimulateUnsimulatedAction(actionId)` —
the same `handleSimulateUnsimulatedAction` already used by the
Action Overview unsimulated-pin path. The popover is closed first
to mirror the simulated-pin double-click cleanup.

Single click is unchanged: `cs4g:pin-clicked` still triggers the
feed-focus + popover behaviour, which works for unsimulated pins
because `ActionCardPopover` accepts a "score-only" descriptor.

### 6.11 Combined-action pins + `dimmedByFilter` constituents

Combined-action entries — actions whose id contains ``+`` (e.g.
``disco_BEON L31P.SAO+reco_GEN.PY762``) — are rendered as a
**dashed Bézier connector** between the two unitary halves with a
combined glyph (severity-coloured ``+`` badge) at the curve
midpoint. Identical visual contract to ``CombinedPinInfo`` /
``renderCombinedPin`` on the Action Overview NAD.

#### Wire-format addition

```ts
interface OverflowPin {
    /* …existing fields… */
    /** Combined pair: place pin at the midpoint of a curve. */
    isCombined?: boolean;
    action1Id?: string;
    action2Id?: string;
    /** Unitary pin failed the filter but kept as a constituent
     *  of a passing combined pin — render dimmed. */
    dimmedByFilter?: boolean;
}
```

#### Three-pass payload pipeline (`buildOverflowPinPayload`)

Mirrors ``ActionOverviewDiagram`` (the ``pins`` / ``combinedPins``
memos at component.tsx:285-380) byte-for-byte:

1. **Build every unitary anchor UNFILTERED** so combined pins
   always have endpoints to anchor on, even when one half would
   fail the active severity / threshold / action-type chip on its
   own.
2. **Determine which combined actions pass the filter**. A
   combined pair passes the *type chip* if EITHER constituent
   matches (combined actions are inherently multi-type and hiding
   the pair because one side doesn't match would surprise the
   operator). The constituent ids of every passing combined pin
   form the ``protectedIds`` set.
3. **Re-filter the unitary list**:
     - passes filter            → emit at full strength,
     - fails but in protectedIds → emit with ``dimmedByFilter: true``,
     - fails and unprotected     → drop entirely.
4. **Emit combined-pin descriptors** for the passing combined
   actions. The overlay JS computes their midpoint client-side
   from the constituent positions.

This is the difference between "combined pin disappears as soon
as one constituent fails the threshold" (the wrong UX, fixed) and
"combined pin survives, the failing constituent is shown dimmed
as context for the combined glyph" (the Action-Overview rule).

#### Overlay rendering (combined connector)

For each ``isCombined`` pin the overlay:

- Looks up the two constituent anchors (the curve joins anchors;
  ``spreadPins`` only offsets the glyphs).
- Calls ``combinedCurveMidpoint(p1, p2, 0.3)`` — quadratic-Bézier
  control point offset perpendicular to the chord by
  ``dist * 0.3`` (identical math to ``curveMidpoint`` in
  ``actionPinData.ts``).
- Draws a dashed ``<path class="cs4g-overflow-combined-curve">``
  between the constituents using the combined pin's severity
  colour at ``opacity: 0.85``.
- Renders the combined pin at the curve midpoint via the shared
  ``buildPin`` factory, then appends a ``+`` badge above the
  bubble (severity-filled circle + white "+" text).

For each ``dimmedByFilter`` unitary pin the overlay sets
``opacity: 0.35`` + ``data-dimmed-by-filter="true"`` on the pin
``<g>`` — same contract as the ``dimmedByFilter`` branch in
``frontend/src/utils/svg/actionPinRender.ts``.

The combined-pin loop (and the unitary loop) are wrapped in
``try / catch`` so a single malformed descriptor cannot abort
``render()`` — every passing pin still draws.

#### What the overlay does NOT do

- **Auto-dim every constituent** of any combined pair. Dimming is
  driven exclusively by the active filter (severity / threshold /
  action-type) — same rule the React Action Overview applies. A
  constituent the operator explicitly kept above their loading
  threshold reads at full strength.

---

## 7. Action-pin filter sync

### 7.1 Filter contract

The same `ActionOverviewFilters` object drives:
- the Action Feed's card visibility,
- the Action Overview NAD's pin filtering,
- the overflow graph's pin filtering.

```ts
interface ActionOverviewFilters {
    categories: { green: boolean; orange: boolean; red: boolean; grey: boolean };
    threshold: number;          // 0–3 (max-loading rate)
    showUnsimulated: boolean;
    actionType: 'all' | 'disco' | 'reco' | 'ls' | 'rc' | 'open' | 'close' | 'pst';
    /** Pin-only — restricts both the NAD overview AND the overflow
     *  iframe to combined pins + their two constituents (dimmed). */
    showCombinedOnly: boolean;
}
```

The default is `DEFAULT_ACTION_OVERVIEW_FILTERS` in
`frontend/src/utils/actionTypes.ts`.

### 7.2 Filter application (parent → pins)

`buildOverflowPinPayload` accepts an optional `overviewFilters`
parameter. When passed, each action is dropped if either:
- `actionPassesOverviewFilter(details, monitoringFactor, categories,
  threshold)` returns false, OR
- `matchesActionTypeFilter(actionType, actionId, description, null)`
  returns false.

`App.tsx` always passes `overviewFilters` to the builder, so the
overflow pin set is filtered identically to the Action Overview pin
set.

**Unsimulated pins honour the same chip.** `buildOverflowUnsimulatedPinPayload`
also receives `overviewFilters` and applies the action-type chip
before anchor resolution — mirroring the Action Overview's
`unsimulatedPins` memo. Without this, the iframe's chip row would
filter only the simulated layer while the (typically larger)
unsimulated layer stayed on screen, making the chip appear inert
(regression fix 2026-05-05). The `App.tsx` memo therefore tracks
the full `overviewFilters` object in its dependency array so an
`actionType` change triggers a rebuild + re-broadcast to the iframe.

The `showUnsimulated` field is the **gate** for the un-simulated
pin layer (§6.10): when `true`, `App.tsx` invokes
`buildOverflowUnsimulatedPinPayload` and concatenates its result with
the simulated payload before posting; when `false`, only the
simulated pins are posted. Toggling the field from EITHER side
(parent overview chip or iframe sidebar checkbox) drives the same
re-broadcast through `cs4g:filters` / `cs4g:overflow-filter-changed`,
keeping the two surfaces in lockstep.

**`showCombinedOnly` — combined-only pin filter.** A pin-scoped
checkbox in both the React filter header and the iframe sidebar
restricts the overflow graph to combined-action pins + their two
constituents (the constituents come through with `dimmedByFilter:
true` so the overlay renders them at reduced opacity, matching the
"context for the pair glyph" treatment of the Action Overview NAD).
When the flag is on, `buildOverflowPinPayload`:

1. Drops every unitary pin whose id is NOT in `protectedIds` (i.e.
   not referenced by any passing combined pair).
2. Marks the surviving constituents with `dimmedByFilter: true`
   regardless of whether their own severity / threshold filter
   would have passed — they are emitted as context only.
3. Combined pins themselves still go through the normal severity /
   threshold / action-type chip; a pair that fails its own filter
   disappears, taking its constituents with it.

`buildOverflowUnsimulatedPinPayload` short-circuits to `[]` when
`showCombinedOnly` is on — un-simulated actions can never be in a
computed pair.

The flag is **pin-scoped on purpose**: the Action Feed cards do not
consult it (the feed already exposes the explore-pairs surface for
combined-action triage). Only the two pin layers are gated.

### 7.3 Iframe sidebar filter panel

The overlay injects an **Action pins filters** section appended at
the BOTTOM of the upstream sidebar (separated from the layer
toggles by a top border). The section is **always visible** — its
header hosts the canonical pins on/off toggle (📌 + checkbox), so
the operator needs to reach it before any pin has been requested.
When the toggle is off the section dims itself
(`data-pins-enabled="false"` drives the CSS opacity + the
`disabled` attribute on each remaining input).

The panel keeps only the pin-scoped controls that don't live in the
parent React app's `<ActionFilterRings>` strip:
- The **pins on/off toggle** (📌 + checkbox in the panel header).
  Posts `cs4g:overflow-pins-toggled { enabled }`; the parent flips
  `overflowPinsEnabled` and re-broadcasts via the existing
  `cs4g:pins` envelope so the iframe UI re-syncs.
- `Show unsimulated` checkbox.
- `Combined only` checkbox — restricts the graph to combined-action
  pins plus their two constituents (dimmed for context). Wired both
  ways through the `cs4g:filters` envelope: clicking it posts
  `{ ..., showCombinedOnly: true }` to the parent, and a parent-side
  toggle (Action Overview NAD) re-syncs the iframe checkbox.
- A `📌 N` pin counter in the section header. When pins are on
  the counter shows the number of pins currently *rendered*
  (post-anchor-resolution); when pins are off it falls back to the
  displayable count (`lastPins.length`) so the operator sees at a
  glance whether enabling the overlay is worth the visual cost.

The severity (action-card colour) category chips, the bulk-select
pills, the `ALL DISCO RECO LS RC OPEN CLOSE PST` action-type chip
row and the **Max-loading threshold** input were removed from the
iframe — they live in the parent React app's `<ActionFilterRings>`
sidebar strip, which is the canonical edit surface for the whole
UI (Action Feed, Action Overview, Manual Selection, Combine
Actions, Overflow Analysis pins all consume the same
`ActionOverviewFilters` object). The iframe still receives the
threshold + category + action-type filters through the
`cs4g:filters` envelope and applies them to the pin payload, but
no longer renders widgets for them inside its own sidebar.

**Chip visual** — mirrors the React `CategoryToggle` component
(`frontend/src/components/ActionOverviewDiagram.tsx:1265`): no
blue solid fill on the *selected* chip; visual differentiation
comes from dimming the *unselected* ones (`opacity: 0.65`,
muted-grey background) and tinting the active chip's border to
its swatch colour (palette matches `pinGlyph.js:SEVERITY_FILL`
exactly so the chip family reads with the pin glyph). Replaces
the legacy `background: #1d4ed8; color: #fff` solid-fill rule —
the iframe sidebar and the React Action-Overview filter row now
read identically.

### 7.4 Bidirectional sync

| Direction | Wire format | Purpose |
|---|---|---|
| Parent → iframe | `{ type: 'cs4g:filters', filters: ActionOverviewFilters }` | Re-emit on every change to `overviewFilters` so the iframe pin pipeline applies the latest threshold / categories / action-type. The iframe stores the value in its local `filterState` but no longer renders a control for it. |
| Parent → iframe | `{ type: 'cs4g:pins', pins, visible }` | Pushes the pin payload + the on/off state. The iframe re-renders the pins layer and re-syncs the in-header pins toggle. |
| Iframe → parent | `{ type: 'cs4g:overflow-filter-changed', filters: ActionOverviewFilters }` | Operator flipped a remaining iframe control (Show unsimulated / Combined only); parent calls `onOverviewFiltersChange(msg.filters)` so the rings + feed + Action Overview pins follow suit. |
| Iframe → parent | `{ type: 'cs4g:overflow-pins-toggled', enabled }` | Operator flipped the canonical pins on/off toggle inside the iframe filter panel; parent flips `overflowPinsEnabled` and re-broadcasts `cs4g:pins`. |

Both ends are eventually consistent — the parent is the single
source of truth; the iframe just renders the remaining chips +
on/off toggle and posts changes.

---

## 8. Forwarded interaction events

The overlay forwards these gestures from inside the iframe to the
parent React app, where they're recorded by `interactionLogger`
(replay-ready event log):

| Wire-format type                   | Interaction event                | Payload fields              |
|------------------------------------|----------------------------------|-----------------------------|
| `cs4g:overlay-ready`               | (handshake — not logged)         | —                           |
| `cs4g:pin-clicked`                 | `overflow_pin_clicked`           | `actionId`                  |
| `cs4g:pin-double-clicked`          | `overflow_pin_double_clicked`    | `actionId`, `substation`    |
| `cs4g:overflow-unsimulated-pin-double-clicked` | `overview_unsimulated_pin_simulated` | `action_id` |
| `cs4g:overflow-layer-toggled`      | `overflow_layer_toggled`         | `key`, `label`, `visible`   |
| `cs4g:overflow-select-all-layers`  | `overflow_select_all_layers`     | `visible`                   |
| `cs4g:overflow-node-double-clicked`| `overflow_node_double_clicked`   | `name`                      |
| `cs4g:overflow-filter-changed`     | `overview_filter_changed`        | `kind: 'overflow_iframe'`   |
| `cs4g:overflow-pins-toggled`       | `overflow_pins_toggled`          | `enabled`                   |
| (parent layout control)            | `overflow_layout_mode_toggled`   | `to`                        |

Parent-only emitter:
- `overflow_pin_double_clicked` is logged only when
  `result.actions[actionId]` exists — stale double-clicks are
  silently dropped.

The `specConformance.test.ts` and
`scripts/check_standalone_parity.py` `_SPEC_DETAILS` table both
enforce these field sets.

---

## 9. File map

| File | Role |
|---|---|
| `expert_op4grid_recommender/graph_analysis/visualization.py` | Calls the four taggers on the graph before serialising. |
| `alphaDeesp/core/graphs/overflow_graph.py` | `set_hubs_shape`, `tag_red_loops`, `tag_constrained_path`, `highlight_significant_line_loading`. |
| `alphaDeesp/core/interactive_html.py` | Layer-index builder, section grouping, JS template, CTM-safe SVG-edge-id alignment. |
| `expert_backend/main.py` | Dynamic `GET /results/pdf/{filename}` route + path-traversal guard. |
| `expert_backend/services/overflow_overlay.py` | `inject_overlay` + the entire overlay JS payload (filters panel, pin layer, click handlers, message router). |
| `expert_backend/overflow_graph_api.py`, `expert_backend/services/overflow_graph_model.py` | `GET /api/overflow-graph`: the graph as data for the Geo view (§ 4). |
| `frontend/src/components/OverflowGeoView.tsx`, `OverflowGeoLayersPanel.tsx` | The Geo view over the N-1 NAD — graph and action pins — and its panel (§ 4). |
| `frontend/src/hooks/useOverflowGeoGraph.ts`, `useOverviewPins.ts`, `usePinPopover.ts` | The Geo view's graph layer (fetch, layers, threshold, draw), its pins (shared filters), its pin popover (§ 4). |
| `frontend/src/utils/svg/overflowGeo.ts`, `overflowGeoRender.ts`, `dimmedNad.ts` | Routing / dimming (pure), the drawn layer, the dimmed N-1 copy (§ 4). |
| `expert_backend/services/overflow_labels.py` | Nodes labelled by the app's display names when served (§ 4b). |
| `expert_backend/services/overflow_relayout.py` | The hierarchical graph laid out again with `dot`: names, font, NAD voltage rings, sqrt widths, backbone, halos (§ 4c). |
| `expert_backend/services/overflow_readability.py` | The layer rule (an unticked layer takes its members off, § 3), report threshold, passive-chain folding, unticked evacuation antennas leaving the drawing (+ the view hook), app font and label outlines in the iframe (§ 4d); the Impacts palette constants. |
| `expert_backend/services/analysis/overflow_cut.py` | The overflow analysis as a card: the lines the graph cut, the `disco_` id, the dictionary entries it lacks, the step-2 card (§ 6.8b). |
| `expert_backend/services/overflow_selection.py` | Back to the whole graph after selecting a node or a reconnection loop: empty space, the selected node or line again, *Show all* chip, *Clear selection*; a pan is not a click (§ 4d). |
| `frontend/src/utils/svg/pinGlyph.js` | **SHARED** plain-JS pin-glyph factory, consumed by both `actionPinRender.ts` and the iframe overlay. |
| `frontend/src/utils/svg/pinGlyph.d.ts` | TypeScript declarations for the shared module. |
| `frontend/src/utils/svg/actionPinRender.ts` | Action Overview NAD pin renderer; calls the shared `createPinGlyph`. |
| `frontend/src/utils/svg/overflowPinPayload.ts` | `buildOverflowPinPayload` + `buildOverflowUnsimulatedPinPayload` — anchor priority, filter application, and unsimulated-pin payload (with multi-line `title`). |
| `frontend/src/utils/svg/actionPinData.ts` | Exports the shared `buildUnsimulatedPinTitle(id, scoreInfo)` helper consumed by both the Action Overview and the overflow unsimulated payload builder. |
| `frontend/src/components/VisualizationPanel.tsx` | Iframe ref + message router (incl. `cs4g:overflow-pins-toggled`), popover state, pin payload + on/off rebroadcast via `cs4g:pins`. The standalone `📌 Pins` toolbar button was retired in 0.8.0. |
| `frontend/src/components/SldOverlay.tsx` | Sub-tab visibility logic (`actionDiagram` OR `vlOverlay.actionId`); the N-1 Overflow graph mode (§ 6.8c). |
| `frontend/src/hooks/useSldOverlay.ts` | `handleVlDoubleClick(actionId, vlName, forceTab?)` — forceTab path used by the pin double-click. |
| `frontend/src/App.tsx` | Wires `overflowPinsEnabled`, `overflowPins`, `handlePinPreview`, `handleOverflowPinDoubleClick`, `overviewFilters` flow. |

---

## 10. Tests

### Backend (`expert_backend/tests/`)

- `test_overflow_overlay.py` — overlay injection idempotency, pin
  click/dblclick listener presence, single-click debounce sentinel,
  shared-glyph inlining, no duplicate `const SVG_NS`, pin layer
  parented inside `g.graph`, action pins filter section appended
  at the END of the sidebar, pin counter API present, **unsimulated
  pins get dashed stroke + dim opacity**, **unsimulated dblclick
  routes through `cs4g:overflow-unsimulated-pin-double-clicked`**,
  **`pin.title` is consumed when present (fallback to actionId
  otherwise)**.
- `test_overflow_graph_api.py` — the graph as data (display names, no
  grid source, lines with report / flags / loadings, layers' members),
  the route's path guard and 404s.
- `test_overflow_labels.py` — display-name relabel (one line smaller,
  two lines, untouched nodes, names source).
- `test_overflow_relayout.py` — graph rebuilt from the model (labels,
  voltage colours, sqrt widths, backbone group, HTML labels, ids with a
  colon), halos, two-line labels flattened, fallbacks, once-per-file
  cache, names from the network.
- `test_overflow_relayout_dot.py` (graphviz CI lane) — the real `dot` run:
  straight backbone, names and rings, one-stroke overload under its halo,
  layer membership and SVG ↔ model edge ids unchanged.
- `test_overflow_readability.py` — block injected once, font parity with
  `index.css`, threshold / fold rules, JS parses (`node --check`); the view
  hook spliced once; the layer rule in jsdom, on a page carrying the
  viewer's own rule (an unticked layer dims a line another ticked layer
  holds, a node layer its nodes only, a node without a line by its layers,
  *Unselect all* then one tick, *Select all* back to nothing; the viewer's
  rule alone, then overridden; a folded chain dimmed with its lines, folded
  before or after the untick; a folded chain lit with a selected line of its
  own, back when the selection ends, lit when folded during one); an unticked
  antenna run in jsdom (skipped without
  `frontend/node_modules`): its edges and stranded nodes hidden, an edge on
  a ticked red loop kept, the fitted box and ⟲, everything back on
  *Select all*.
- `test_overflow_selection.py` — block injected once after the readability
  one, JS parses; in jsdom, on a page carrying the viewer's own selection
  code: the chip names the selected node, empty space (the background
  polygon), the node again, *Show all*, *Clear selection* and Esc clear it,
  another node moves it, an edge or a pin keeps it, and a pan — over empty
  space, ending on the graph group, starting on a node — neither clears
  nor selects; on a page with reconnection loops, the chip names the loop
  of a line clicked, the line again, empty space and *Show all* clear it,
  and the hint offers the click.
- `test_overflow_cut.py` — the overflow analysis's card (§ 6.8b): the
  lines the graph cut (kept overloads, then extras; none in antenna mode),
  the sorted `disco_` id, the disconnections the dictionary lacks, the
  card (origin, description), simulated on the step-1 contingency against
  the operator's overloads with its combined id out of the dictionary
  again, not simulated again when the recommender suggested it, one card
  then, a failed simulation giving none. `test_model_composition.py` — the
  card simulated after the discovery, in the result event's suggestions and
  in `_last_result`; none without the graph.
- `test_overflow_html_dim_logic.py` — section grouping, member-
  ship-based dim model, edge-id alignment guard, `is_overload ⊂
  is_monitored` semantics.

### Frontend (`frontend/src`)

- `utils/svg/pinGlyph.test.ts` — palette parity vs design tokens,
  star / cross paths, glyph variants.
- `utils/svg/overflowPinPayload.test.ts` — anchor resolution,
  load-shed / curtail early-return, line-name vs VL fallback,
  `nodeCandidates` carry-through, plus **`buildOverflowUnsimulatedPinPayload`
  coverage**: simulated-id skip, null `metaIndex` short-circuit,
  empty score table, dedupe by `actionId`, anchor-priority parity
  with the simulated builder, multi-line `title` populated from
  `buildUnsimulatedPinTitle`, fallback to `actionId` when no score
  info is present.
- `components/VisualizationPanel.test.tsx` — toolbar toggle gating
  (Geo needs the N-1 diagram, not a layout file; Geo listed first), both
  views mounted, one shown at a time, the tab available with the N-1
  diagram alone, message-router behaviour, popover state.
- `utils/svg/overflowGeo.test.ts`, `overflowGeoRender.test.ts`,
  `dimmedNad.test.ts`, `components/OverflowGeoView.test.tsx` — the Geo
  view: routing along branches and orientation, roles (black = overload),
  widths, layers / threshold dimming, fit, the drawn layer (halo / casing
  / arrow, rings, names placed without overlap), the dimmed copy, the
  panel and its logging, pins by default, the view before any graph, the
  reconnection loop a click lights (`loopSelectionOf`, the hit stroke, the
  chip, the four ways back, the threshold overridden, the logging).
- `components/OverflowGeoView.pins.test.tsx` — the actions overview it
  absorbed (pins, popover, filters, fit, inspect, logging).
- `hooks/useOverflowLayout.test.ts` — Geo by default.
- `hooks/useSldOverlay.test.ts` — `forceTab` override.
- `components/SldOverlay.test.tsx` § *N-1 in the Overflow graph mode* —
  offered on N-1 once the graph is read, the reports in the graph's
  colours with the other switches greyed, nothing on N or without a graph;
  `utils/svg/sldFlowVisuals.test.ts` § *Overflow graph*,
  `utils/svg/overflowGeo.test.ts` (`overflowReportsOf`),
  `hooks/useDiagrams.test.ts` (the mode's toggle, log and reset) — § 6.8c.
- `hooks/useAnalysis.test.ts`, `components/ActionCard.test.tsx`,
  `utils/sessionUtils.test.ts`, `components/CombinedActionsModal.test.tsx`,
  `utils/feedEntries.test.ts` — the card's origin through the display, its
  source row, saved with it, kept out of the computed pairs, the type
  filter on its parts.
- `utils/specConformance.test.ts` — every wire-format event has its
  required fields documented.
- `scripts/check_standalone_parity.py` — auto-generated standalone
  inherits the same gestures.

---

## 11. Reset / lifecycle invariants

- **Apply Settings / Load Study** clears `result`, which clears
  `overflowPinsAvailable` (the toggle greys); `overflowPinsEnabled`
  goes back on, and the layout back to Geo (also at each new
  contingency).
- **URL change on the iframe** (a fresh Step-2 PDF event) resets `overlayReady` (re-armed by the
  iframe's `cs4g:overlay-ready` handshake) AND drops any open
  popover.
- **Overflow layout cache** — backend
  `_overflow_layout_cache` and `_overflow_layout_mode` are cleared
  on `reset()` and on each fresh `run_analysis_step2`.
- **Filter state survives** the iframe re-load (it's owned by the
  React parent); the parent re-broadcasts `cs4g:filters` after
  every `overlay-ready`.

---

## 12. Verification

After any change in this feature:

```bash
# Backend
pytest expert_backend/tests/test_overflow_overlay.py
pytest expert_backend/tests/test_overflow_graph_api.py
pytest expert_backend/tests/test_overflow_html_dim_logic.py

# Frontend
cd frontend
npm run test
npm run build:standalone

# Parity gates
python scripts/check_standalone_parity.py
python scripts/check_invariants.py
python scripts/check_session_fidelity.py
python scripts/check_gesture_sequence.py

# Sanity-check the injected JS still parses (no duplicate `const`,
# no f-string brace mishap).
python -c "from expert_backend.services.overflow_overlay import inject_overlay; print(len(inject_overlay('<html><body></body></html>')))"
```

Manual smoke (small grid):
1. Load `data/bare_env_small_grid_test`, pick contingency
   `P.SAOL31RONCI`, run analysis to completion.
2. Open Overflow Analysis & Actions — it opens on Geo (the graph over
   the N-1 diagram, the actions pinned on it); switch to Hierarchical —
   verify three layer sections plus a Select-all / Unselect-all row
   above them, dim-instead-of-hide behaviour.
3. The pins are on by default (the iframe's "Action pins filters"
   header 📌 checkbox toggles them, as the Geo panel's) → action pins:
   - line actions at edge midpoints, VL actions on substations,
   - severity colours match the Action Overview palette,
   - `📌 N` counter in the new "Action pins filters" section reflects
     the count.
4. Click a pin once → feed scrolls to the card AND a popover opens
   around the pin (no tab switch).
5. Double-click the same pin → popover closes, SLD overlay opens
   with the action sub-tab selected and showing the post-action
   variant for that substation.
6. Toggle a category chip in the iframe sidebar → the Geo view's
   pins and Action Feed cards filter in lock-step.
7. Tick **Show unsimulated** (parent overview OR iframe sidebar) →
   dashed grey "?" pins appear on top of the simulated set; hovering
   one reveals the multi-line tooltip (`<id> — not yet simulated …`,
   `Type:`, `Score: … rank …`, `MW start: …`); double-clicking kicks
   off the manual simulation flow (`overview_unsimulated_pin_simulated`
   appears in the interaction log).
8. Untick **Show unsimulated** → the dashed pins disappear immediately
   on both surfaces.
9. Switch to Geo layout → swapped-flow lines keep their tapered
   body AND arrowhead.
