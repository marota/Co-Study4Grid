# Voltage-level disk interactions (NAD)

The voltage-level (VL) disks drawn by pypowsybl on the Network Area
Diagram are directly interactive on every NAD tab — **Network (N)**,
**Contingency** and **Remedial Action**. Three gestures are wired onto
each disk:

| Gesture | Effect |
|---------|--------|
| **Hover** | Shows the VL name in a small floating tooltip — but only while the on-diagram VL labels are hidden (the `🏷 VL` toggle), or for a PyPSA virtual bus, which is never labelled. When the labels are visible the name is already drawn, so the tooltip stays out of the way. |
| **Single-click (disk)** | Selects the VL: fills the bottom-left **Inspect** field with the VL id, auto-zooms on it, outlines it in blue in every state ([state-tables.md](state-tables.md#what-a-click-does)), and surfaces the `📄 SLD` shortcut — exactly as typing the name into the Inspect box would. |
| **Single-click (name box)** | Opens the VL's Single Line Diagram overlay directly — the name label next to the disk is a second, larger click target for the SLD. On a large grid the name is `VlLabelLayer`'s ([vl-name-labels.md](vl-name-labels.md)); in the Overflow Geo view it is the overflow graph's own name (§ *Names and rings a view draws itself*). |
| **Double-click (disk or name box)** | Opens the VL's Single Line Diagram overlay (the same entry point as the `📄 SLD` button / `onVlOpen`). |

This is the disk-driven complement to the **Inspect** search field: the
field finds an asset by name; the disk finds it by pointing at it.

### The whole disk is a target, even under a branch

The disks are the FIRST thing pypowsybl writes in the NAD SVG: the branch
lines, the flow arrows (`.nad-edge-infos`) and the label connectors
(`.nad-text-edges`) are all painted over them. On a large grid it is worse —
`boostSvgForLargeGrid` scales the disks and the arrows by the same factor,
but pypowsybl puts each arrow a few hundred native units from the disk's
centre (on `pypsa_eur_fr225_400`, all 3 980 arrows lie inside the boosted
disk of their nearest voltage level: a median 113 units from its centre, for
a 1 641-unit radius), so the arrows of all the lines arriving at a
substation pile up **on its disk**, and the lines run across it. With a pointer of their own
they took the cursor, the hover and the click away from the part of the disk
they cover — and the branch tooltip (`BranchLabelLayer`) answered there
instead of the voltage level: a substation that read as partly a line.

So **those three groups take no pointer events** (`pointer-events: none` in
`App.css`, a static rule, no per-frame cost). The pointer lands on the disk
beneath them: the pointer cursor, the hover and the clicks hold over its
whole surface, and the branch tooltip stays off a disk. Nothing needs them
as targets — `BranchLabelLayer` finds a hovered branch by geometry
(`BranchIndex`), not by hit test — and a hit test of the diagram has that
many fewer candidates.

What can still cover a disk is a *name box* — of its own VL, or of a
neighbour's: on a boosted grid the labels are larger than the disks. A name
box is a target too, and the one painted on top wins: what you see is what
you click.

When the direct hit-test still lands on something that is not a VL, the
handlers fall back to the container's own `document.elementsFromPoint`
(the popup window's, for a detached tab — the main document knows nothing of
its coordinates) and take the **first VL disk / name box in the paint stack**
under the cursor. The fallback only runs on discrete pointer events — a
click / double-click (resolved once per press), hover while the labels are
hidden — never per frame, so the performance contract below is unchanged.
It is a hit test of the whole diagram (~33 ms on the 99k-node European
NAD), so a press does not run it: a press off a disk usually starts a pan,
and a pan never needs it (see *The click-vs-pan subtlety*).

### The name box is resolved through the metadata

pypowsybl renders each VL name as a `<div class="nad-label-box">`, in one of
two shapes that carry the NAD metadata **text-node** svgId differently:

- up to 1.14, `<div class="nad-label-box" id="…">` inside ONE root-level
  `<foreignObject class="nad-text-nodes">`;
- from 1.15, a `<foreignObject id="…">` of its own around each box, in a
  `<g class="nad-text-nodes">` (the box has no id).

The id is the one the metadata index (`metaIndex.textNodesBySvgId`, built
from `metadata.textNodes` via each entry's `vlNode` link / `equipmentId`)
maps to the same VL `NodeMeta` the disk resolves to. A delegated handler
climbs from the click target to the first ancestor whose `id` is a known
disk **or** text-node svgId — so both shapes click through. So does
`applyVlNameBoxes`, which hides a virtual bus's box (the whole
`foreignObject` in the 1.15 shape) and its connector, and writes a display
name on the box's first line: it found the id on the box only, and under
1.15 left all the virtual buses' labels on the diagram.

### Names and rings a view draws itself

Two views put their own voltage-level glyphs over the NAD, and the click
layer answers them as it answers the NAD's own:

- **The overflow graph's nodes** (Geo view of the Overflow tab,
  `overflowGeoRender.ts`): a ring (and a hub's diamond) carries
  `data-vl-disk="<vl id>"` — it answers like the **disk** (click zooms on it,
  double-click opens its SLD) — and the name under it
  `data-vl-name="<vl id>"` — it answers like a **name box** (one click opens
  the SLD). The graph layer itself takes no pointer events (its lines let the
  NAD under them answer), so `App.css` gives the ring, diamond and name
  `pointer-events: visiblePainted` and the pointer cursor, and a **dimmed**
  node (its layer unticked) none. `resolveDirect` reads the attributes while it
  climbs, next to the NAD's ids; the hover tooltip is skipped over a name (it
  already says it); `BranchLabelLayer`'s branch tooltip stays off a node. Before
  this, the whole layer was inert: a click on one of the graph's names did
  nothing.
- **The names of a large NAD** (`VlLabelLayer`, see
  [vl-name-labels.md](vl-name-labels.md)): no hit-test target at all (a press on
  one must still pan, the wheel zoom), so `attachVlInteractions` asks
  `vlLabelAt(container, x, y)` (`vlLabelHits.ts`) first on a press — a name
  drawn over a disk wins — and opens the SLD on a click, like a name box.

## Where it lives

- **`frontend/src/utils/svg/vlInteractions.ts`** — `attachVlInteractions(container, metaIndex, handlers)`.
  The whole behaviour is one function returning a teardown.
- **`frontend/src/App.tsx`** — a single effect binds the three NAD
  containers, mapping each gesture to the existing handlers:
  - `onSelect(vlId)` → `handleInspectQueryChangeFor(tab, vlId)` (drives
    the per-tab Inspect query + auto-zoom in `useDiagrams`). Fired by a
    single-click on the **disk**.
  - `onOpenSld(vlId)` → `handleVlOpen(vlId, tab)` → `useSldOverlay.handleVlDoubleClick`.
    Fired by a **double-click** on the disk / name box **and** by a
    single-click on the **name box**. The tab opens the SLD on its sub-tab
    and, detached, in its window (see `detachable-viz-tabs.md` § "SLD in the
    detached window it is opened from").
  The callbacks are held in refs (`vlSelectRef` / `vlOpenSldRef` /
  `vlDisplayNameRef`) so the listeners re-bind **only** when a diagram
  or its metadata index changes — never on an unrelated render, which
  would needlessly tear down the listeners and cancel an in-flight
  single-click timer.
- **`frontend/src/App.css`** — `.svg-container .nad-vl-nodes, .svg-container
  .nad-label-box { cursor: pointer }` is the (static) pointer-cursor
  affordance on both the disk and the name box.

`onSelect` / `onOpenSld` reuse pre-existing interaction events
(`inspect_query_changed`, `sld_overlay_opened`), so the replay log stays
complete with no new event types.

## How a disk is resolved

pypowsybl renders each VL under `<g class="nad-vl-nodes">` as a group
`<g id="{svgId}"><circle r="27.5"/>…</g>`. The diagram metadata index
(`metaIndex.nodesBySvgId`) maps that `svgId` to the VL's `equipmentId`
(the VL id used everywhere else — `voltageLevels`, the SLD endpoints, the
zoom-to-element lookup). A delegated handler climbs from the event target
up to the first ancestor whose `id` is a known node `svgId`, yielding the
VL.

## Performance contract (do not regress)

Pan/zoom fluidity is the hard constraint — the NAD can carry ~5 000 VLs /
~100 k DOM nodes. The design is built around touching nothing per frame:

- **Event delegation.** A fixed handful of listeners on the container
  (`mouseover`, `mouseout`, `mousedown`, `click`, `dblclick`), never one
  per node. A 5 000-VL grid costs the same to wire as a 5-VL one.
- **No `mousemove` / no per-frame work.** The tooltip is positioned once
  on `mouseover`; the cursor is a static CSS rule.
- **Idle during gestures.** `usePanZoom` adds `.svg-interacting` during a
  pan/zoom, which sets `pointer-events: none` on every SVG child
  (`App.css`), so none of the disk handlers fire mid-gesture. Pan/zoom is
  a direct `viewBox` rewrite (no React re-render per frame), and this
  layer adds nothing to it.
- **Name boxes, once per bind.** When it binds, the layer labels
  substations only (`applyVlNameBoxes`): a PyPSA virtual bus — a point on a
  line — has its name box and connector hidden and its name
  (`Piquage ECHALAS / RIVIERE (LA) 225kV`) shown on hover even while the
  labels are on; a substation OSM never named reads its display name. One
  pass over the text nodes, a write only for those few boxes; the canvas
  proxy skips the hidden ones and picks the new text up on its next
  rebuild. See [`sld-diagram-feeder-labels.md`](sld-diagram-feeder-labels.md) § 4.

### The click-vs-pan subtlety (regression-tested)

Because `.svg-interacting` flips `pointer-events: none` on SVG children
the instant a press starts, by the time `mouseup` fires the disk is
transparent and the browser **retargets the resulting `click` /
`dblclick` to the container** (the common ancestor of the disk-mousedown
and the container-mouseup). Resolving the VL from `click.target` would
therefore always miss — this is exactly the bug where hover worked but
clicks did nothing.

The fix: **capture the VL on `mousedown`**, whose hit-test still lands on
the live disk (the browser fixes the event target before any handler runs,
so the cull class set by usePanZoom's handler does not change it), and use
the captured node in the click / double-click handlers. A press is told
apart from a pan by pointer travel (`CLICK_SLOP_PX`, 6 px), and the
single-click action is deferred `VL_SINGLE_CLICK_DELAY_MS` (250 ms) so a
double-click pre-empts it.

**A click is not a drag — on both sides.** `CLICK_SLOP_PX` is shared with
`usePanZoom`: in the 'canvas' mode a press starts no gesture until the
pointer has travelled farther than that from where it went down. It used to
start at the first pixel, and a hand cannot hold a mouse still — the first
click of a double-click on a substation routinely drifts one or two. That
drift put the canvas proxy up (`data-gesture-proxy`), the press that opens
the double-click's second half arrived while it was up and was ignored, and
`dblclick` then cancelled the pending single-click on top: **neither a select
nor the SLD** — silently, whenever the first click drifted, while a perfectly
steady double-click worked. The press point stays the origin of the drag, so
the first frame past the slop catches up with the whole travel: no pixel is
lost, the pan just starts 6 px late.

Only the cheap part — climbing from the `mousedown` target — runs on the
press. The paint-stack fallback (a press on an edge drawn over the disk, or
on empty space) is owed until the press turns out to be a click, and then
runs once at the press point, shared by the `click` and a following
`dblclick`. Nothing has moved under that point by then: a click does not
start a 'canvas' gesture, and the classic path drops `.svg-interacting` on
`mouseup`, before the `click`. Run on the press, the fallback cost every pan
that started off a disk ~33 ms before its first frame on the European grid,
and found nothing whenever usePanZoom's own `mousedown` handler had already
set the cull class — the two handlers' order depends on which effect bound
last.

## Tests

- **`frontend/src/utils/svg/vlInteractions.test.ts`** — unit coverage for
  the module: single-click → `onSelect`, double-click → `onOpenSld` (and
  single-click suppression), the **container-retargeted** click / dbl-click
  (the real-world `pointer-events` cull), the drag guard, hover-tooltip
  gating on `nad-hide-vl-labels`, `displayName` fallback, same-group
  mouseout, single-tooltip reuse, nested-child resolution, multi-VL
  disambiguation, teardown (listeners + tooltip + pending timer), and the
  no-op guards; the paint-stack fallback: never run for a pan, run once on
  the click at the press point, shared by a double-click, still finding the
  disk when the press made the diagram transparent (classic path), never
  owed for a press on the disk itself; the click slop (a click that drifts
  `CLICK_SLOP_PX` is a click, one pixel more a pan); the paint stack read
  from the container's own document (a detached window); the name boxes of
  both pypowsybl shapes (id on the box / on a `foreignObject` around it):
  virtual bus hidden, display name written on the box's line, click → SLD;
  the glyphs a view draws itself (`data-vl-name` → one click opens the SLD,
  `data-vl-disk` → select / double-click, an unknown voltage level ignored, no
  tooltip over a name) and the names `VlLabelLayer` draws (a click on one wins
  over a disk beneath, a drag does not click, nothing while the proxy covers
  the diagram).
- **`OverflowGeoView.test.tsx`, `overflowGeoRender.test.ts`** — the graph's
  ring / diamond / name carry the voltage level; a click on a name opens its
  SLD, a double-click on a ring too (`overflow_node_double_clicked` logged).
- **`frontend/src/hooks/usePanZoom.test.tsx`** (canvas proxy mode) — a click
  that drifts within the slop starts no gesture (no proxy, no attribute, no
  viewBox write), and a drag past it carries the whole travel since the
  press.
- **`frontend/src/uxConsistency.test.tsx`** — the CSS contract: the arrows,
  branch lines and label connectors take no pointer events; the disks and
  name boxes keep their pointer cursor; the overflow graph's ring, diamond and
  name take the pointer (a dimmed node does not).
- **`frontend/src/App.stateManagement.test.tsx`** (`Voltage-level disk
  interaction wiring`) — captures the handlers App passes to
  `attachVlInteractions` and invokes them, asserting `onSelect` flows into
  the shared Inspect query and `onOpenSld` opens the SLD overlay for the
  VL.

## History

Supersedes the former native `<title>` tooltip injector
(`utils/svg/vlTitles.ts`, `applyVlTitles`, removed): the native title only
delivered hover-name; the unified layer delivers hover + click + double-
click with an immediate, theme-aware tooltip and no double tooltip.
