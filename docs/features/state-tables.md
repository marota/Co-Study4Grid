# State tables — every flow and every injection, from each tab

Every visualization tab but *Overflow Analysis & Actions* has a **Table**: the
ranked-bars pictogram (▤) beside its name, the one of the action card. It
lists the whole network in the tab's state — each branch's flow and loading,
each production and consumption — beside the state it is compared with, or,
on the Context tab, the situation's injections and its consigned lines.

| Tab | The table reads | Beside | Opens on | Its other view |
|---|---|---|---|---|
| **Context** | the situation, as the network file gives it (what the map shows) | — | **Injections** | **Consigned lines** |
| **Network (N)** | the N state, after its load flow | — | **Flows** | **Injections** |
| **Contingency (N-1)** | the state after the contingency | N | **Flows** | **Injections** |
| **Remedial action** | the state after the selected action | the contingency | **Flows** | **Injections** |

An action card's ▤ opens the same table as the Remedial action tab's, on its
own action ([`action-card.md`](action-card.md#the-table--every-flow-and-every-injection-before-and-after-the-action)).

## The window

**One window for every state.** A tab's ▤ opens it on that tab's state and
brings the tab into view (unless the tab has a window of its own); pressed
again, it closes it. The pictogram is lit on the tab whose table is open. It
shows on a tab once the tab has something to read: a study, a contingency, a
selected action.

**Its title says the state, and goes to the others.** `Context | Network (N) |
Contingency (N-1) | Remedial action`, named as the tabs: the state on view is
raised, in the app's blue, over its tab's accent; under the title, what it is
compared with (`N → N-1 (BATZEL61REICH)`). Pressing a state reads its table
and brings its tab into view, so that the rows, the diagram beside them and
what a click does are always of one state — ▤ on another tab does the same. A
state with nothing to read yet is greyed, and its tooltip says what it waits
for. *Remedial action* goes back to the action whose table was read last when
no card is on view. A network without a Context map has no *Context*.

It is a [table window](table-windows.md): in a browser window of its own
beside the app — whose title then names the state too, for the taskbar —, else
floating, non-modal, over the network visualisation. The two views are tabs
under the title.

**It stays until the operator closes it** (its ✕, or its own window closed) —
not Escape, not a click elsewhere. It closes by itself only when its state
goes: another study, the contingency cleared, the action out of the feed.
Clicking on another tab leaves it on its state — its title still says which:
the operator can read N's table beside the N-1 diagram.

- On an **action**, it follows the card on view: another card shows that
  action's table. With no card on view it keeps the last action. An action
  simulated again is read again.
- On the **contingency**, another contingency is read in its place.
- Meanwhile the last rows stay, dimmed under *Reading the state now on
  view…*.

**The filters outlive the window**: each view keeps its own from one state to
the next and from one opening to the next, so that going from N to N-1 to an
action keeps the same look at the grid. Another study starts them anew. The
sort lasts as long as the window is open. So does the view the operator picked
or worked in (a row clicked, a filter, a sort): it stays from one state to the
next where the state has it, so that a production clicked on the Context tab is
looked for among N's *Injections*, not its *Flows*.

## What a click does

| State | A row | A substation's name |
|---|---|---|
| Context | shows the element on the map ([below](#on-the-context-map)), then on the network state opened next | opens its single-line diagram, in N |
| Network (N) | zooms the N diagram on it | opens it in N |
| Contingency (N-1) | zooms the N-1 diagram on it | opens it after the contingency |
| Remedial action | zooms the action's diagram on it | opens it after the action |

The row stays marked and the table open. The network diagrams draw no
injection: a click on one zooms on its voltage level. The name is a button
too, the keyboard's way in. While the table floats, the element is framed in
the part of the diagram it leaves in sight (`utils/diagramOcclusion.ts`); the
SLD comes in front of the table, and a click on the table brings it back.

**Each click frames the element again**, the one already inspected included:
after a pan, in another state, and on an action's diagram as soon as it is
drawn (`useDiagrams.setInspectQueryForTab`: a request, served once).

**The element is followed from one state to the next.**

- In the tables, its row stays marked, and in sight as another state opens —
  each sorts it elsewhere. A card's ▤ asks what its action does: that table
  opens on the largest changes, the row marked wherever it is. Another
  contingency, or the window closed, forgets it.
- On the diagrams, it is **outlined in blue** in every state, for as long as
  the Inspect field reads it: *Unzoom*, the field emptied or another element
  take the outline off. That holds for every way to inspect one: a row, a name
  in the sidebar or on a card, a voltage level's disk, the field itself.

The outline (`applyInspectedOutline` in `utils/svg/highlights.ts`, drawn last
by `useDiagramHighlights`) is two strokes beneath the element: a blue rim and a
core in the diagram's background, so that the element keeps its voltage,
loading or impact colour. It is narrower than an overload's halo and than the
contingency's, which still show around it; around a voltage level or a
transformer's windings it is a ring. The legend names it *Inspected element*.

## Flows — every branch

The backend reads lines, 2-winding transformers — phase shifters (with a
phase tap changer) told apart —, 3-winding transformers (one row, the third
leg on end 2), tie lines (one row for their two paired boundary lines),
unpaired boundary (dangling) lines — end 2 is the boundary, often the border
with a neighbouring grid — and HVDC lines between their converter stations
(no current limit, so no loading). On the project's grids: fr225_400 1 861
lines + 129 transformers; the RTE7000 grids add their phase shifters and 35
boundary lines; a real RTE snapshot its 51 phase shifters and 6 HVDC lines.

| Column | Reads |
|---|---|
| Branch | its display name (`branch_names`, else the network's own), the id on hover; a chip when there is something to say of its connection: *contingency*, *opened* / *closed* (by the contingency or the action), *open one end*, *out* |
| Type | `Line`, `TR`, `PST`, `3W`, `Tie`, `Bnd` (boundary line), `HVDC` — the kind in full on hover |
| kV | the nominal voltage of its ends, `400/225` for a transformer, `400/225/63` for a 3-winding one |
| End 1 / End 2 — Substation, Region, Ctry | each end's voltage level (display name, id on hover), its RTE region and its country (name on hover) — the Context tab's zoning. *Region* only when the zoning has regions (a French grid with `regionCvg`, or the regions `context_map/regions` infers for a France-only PyPSA grid), *Ctry* only when the grid spans two countries or more. A 3-winding transformer's end 2 reads both other legs (`B · C`); a boundary line's, `Boundary <X-node>` |
| Active flow (MW) — before, after, Δ | the active power at end 1, its direction by an arrow (→ from end 1 to end 2, ← back), `⇄` when it reverses. Δ is the diagrams' Impacts change (terminal-aware: positive, the flow grows in its main direction — a reversal changes by the sum of both) |
| Loading — before, after, Δ pt | the larger end's loading, % of its permanent limit, tinted as the card's (above the monitoring factor red, within 5 points of it orange); `—` without a limit; Δ in percentage points |

*Before* and *after* carry the states' names: `N` and `N-1` (`N-2` for a
contingency on two elements), or `N-1` and `After`. In N, with nothing to
compare with, the table has one *Flow (MW)* and one *Loading* column.

It opens on the most loaded branches; for an action, on the largest loading
changes, whatever their sign. The rows shown are summed up by kind (`1,861
lines · 129 transformers`).

## Injections — every production and consumption

Generators, batteries, loads, and the exchanges a rebuilt situation models as
fixed loads (`neighbour`).

| Column | Reads |
|---|---|
| Injection | its display name, the id on hover (and in the filter: an RTE unit has no name of its own, its id is the one the operator knows) |
| Type | a unit's generation type, in the Context map's colours; a load, a fictitious or auxiliary load, an exchange, a battery. The network's own type (`genreCvg`, `carrier`, `energy_source`); without one, that of the power plants matched onto it, marked `≈`; else *Type not given* |
| Substation, Region, Ctry, kV | where it is, as for a branch's end |
| Status | *In service*, *Lost* or *Back in service* (against the state it is compared with), *Disconnected*, *Off voltage* (connected, but nothing feeds its substation) |
| Active power (MW) — before, after, Δ | as an operator reads it: a production or a consumption is positive; a unit that pumps, a battery that charges, negative; an exchange, positive when exported. One *Power (MW)* column in N and in the situation |
| Set point, Pmin, Pmax, % Pmax | what it is asked for and what it can do, as the file gives them. A bound that stands for "none" (±30 000 MW on the RTE grids) is left out; no *% Pmax* while pumping |

**Which figure is read.** A disconnected injection reads 0 MW. A connected one
without a flow means something different in each state:

- after a load flow, its substation is **off voltage** — the contingency or
  the action cut the pocket it was fed from: 0 MW, and its change is the MW
  lost;
- after a load flow that did not converge, nothing is known: `—`;
- in the situation as loaded, its **set point**, in italics, as the map counts
  it — so the table's totals are the map's.

A change under 0.05 MW reads 0.0: a load flow spreads the losses over the
units, and an action on no injection would otherwise list them all.

It opens on the largest changes, a state on its own on the largest powers. The
toolbar keeps one family at a time — **All / Production / Consumption** (/
**Exchanges**, when the grid has some) — and sums the rows shown up as the map
does, a pumping unit counted as a consumption: `production 67,582 → 66,282 MW ·
consumption 69,415 MW`.

**The situation and N do not read the same production.** The Context tab reads
the file as it came; the N state is a load flow, which balances the file's
production with its consumption and losses, and leaves without power the loads
nothing feeds. On an RTE grid: 65,811 MW in the situation, 67,581 MW in N.

## Consigned lines — the Context tab

The 400 / 225 kV lines and transformers the situation takes out: the map's
consignations, by the same rule
([`context-tab.md`](context-tab.md#the-consignations)).

| Column | Reads |
|---|---|
| Consigned, Type, kV, End 1 / End 2 | as for a branch |
| Rating — MVA, A | what it could carry in service: the lower of its two ends' permanent current limits, in MVA at the nominal voltage; `—` without one (99 999 A stands for "none") |
| Circuits left | `1 / 2`: of the circuits between the same two substations at the same voltage, those still in service. `0`, in red: the whole corridor is out |

It opens on the largest ratings, summed up as `20 at 400 kV · 51 at 225 kV ·
21 with no circuit left`. The four RTE7000 grids have 26 to 71 of them; the
PyPSA-EUR grids none, and the table says so.

## Filters, sort, export — alike in the three views

**How many rows.** The toolbar says it first: `1,990 branches`, and once the
filters keep some only `11 of 1,990 branches`, tinted — followed by the rows
shown, summed up, and the sort (`sorted by |Δ loading| ▼`).

**A filter under each column's header**, so that it always says which values
it reads:

| Under | Filter |
|---|---|
| a name, a substation | text: every word typed must be in the name or the id (accents aside) — the focus is in the first one when the window opens |
| Type, kV, Region, Ctry, Status, Circuits left | the values picked; a branch stays when one of its voltages is |
| a figure | a threshold: `50` keeps 50 or more either way (an amplitude), `+5` 5 or more (a rise, or a flow from end 1 to end 2), `-5` -5 or less, `<20` under 20 either way; a decimal comma reads as a point, an invalid entry is outlined red and filters nothing, a row without the figure fails it |

A picker (`ColumnPicker`) is a compact button — `All`, the value picked, `2
picked` — over a menu of the column's values, a checkbox each with its count,
that stays open while several are picked (a search past eight values, *Show
all* to clear); Escape or a click elsewhere closes it. A filter in use is
tinted.

The toolbar carries what belongs to no single column: the injections'
families; for the branches and the consigned lines, **End filters match either
end** — end 1 / end 2 is only the branch's own orientation, so with it an
end's filter (substation, region, country) keeps a branch when either end
matches, whichever end's column it is set under, and its picker lists both
ends' values — and **Cross-border only** (multi-country grids: the two ends in
different countries); *N filters on*, **Reset filters** and **Export CSV**.

**Sort.** A header sorts by its column: the first click on a figure puts the
largest first (flows, powers and changes by their amplitude), on a text A → Z;
a second click flips it. Rows without the figure stay last either way.

Each Δ carries a data bar in the left part of its cell, tinted by its sign
(the Impacts orange for a rise, its blue for a drop) and scaled on the whole
grid's largest change, so the bars read alike whatever the filters.

**Export CSV** downloads the rows shown (RFC 4180): every column of the view
plus the ids, flows signed from end 1 to end 2, injections with the table's
signs — `flows_n.csv`, `flows_n1_<elements>.csv`, `flows_after_<action>.csv`,
`injections_situation.csv`, `consignations.csv`…

**Scale.** The body draws only the rows in sight (fixed-height rows, two
spacers; the rows' drawn height is measured so the window never drifts, and
re-measured when the panel or its window is resized): the European grid's
10 494 injections cost no more to scroll than fr225_400's 3 500.

A load flow that did not converge is said above the table: its figures are
not reliable. An action whose simulated state the backend no longer holds (a
reloaded session) asks to open its card first, with **Retry**.

## On the Context map

A row of the Context tab's table frames its element on the map and marks it in
the app's blue — a band along a line, a ring around a place — with a card
*From the table: <name>* under the summary. The network state opened next is
framed on it too. The mark stays until its ✕ or another row, also once the
table is closed. It is drawn under the consigned lines and the studied
elements, so that a consigned line keeps its own colours on its band. Without a
georeference the mark links the zones the element touches, or rings its zone,
as the contingency's does.

## Contract

`POST /api/state-table` (gzipped):

```
{ state: 'context' | 'n' | 'contingency' | 'action',
  view?: 'flows' | 'injections' | 'consignations',   // the state's first when left out
  disconnected_elements?: string[],                  // the contingency state's
  action_id?: string }                               // the action state's
```

→ `{ state, view, reference: null | 'n' | 'contingency', action_id,
contingency, zone_mesh, countries, lf_converged, lf_status, non_convergence,
rows }`. The three load-flow fields are null for the situation; `countries`
names the ISO codes the rows use. The rows' types are `BranchTableRow`,
`InjectionRow` and `ConsignationRow` (`frontend/src/utils/branchTable.ts`,
`injectionTable.ts`, `consignationTable.ts`).

| Error | When |
|---|---|
| 400 | a view the state has no table for, a contingency without elements, an action without its id |
| 400 `ACTION_RESULT_UNAVAILABLE` | the backend holds no simulated state of the action, as for its diagram |
| 404 | no study loaded |
| 422 | an unknown state or view |

The N, N-1 and action tables are read under the network lock from the variants
the diagrams use — no load flow of their own, unless the state was never
computed — and each variant is restored. The Context tab's come from the
snapshot `/api/config` took ([`context-tab.md`](context-tab.md)), so they wait
behind no diagram.

Reading a table takes 0.05–0.1 s on fr225_400 (1 990 branches, 3 500
injections: 0.9–1.5 MB, 0.1 MB gzipped) and 0.2–0.3 s on the European grid
(7 853 and 10 494: 4–4.8 MB, 0.3–0.5 MB gzipped); the first one of a state no
diagram has computed yet adds its load flow (0.1–0.6 s).

## Code

| Side | Files |
|---|---|
| Backend | `state_table_api.py` (the route), `services/state_table_mixin.py` (positions the variants), `services/state_tables/` — `places.py` (names, voltage, region, country), `branch_rows.py`, `injection_rows.py`, `consignation_rows.py`, `context_tables.py` (the Context tab's two, from its snapshot) —, `services/injections.py` (generators, batteries and loads as one table, in the operator's signs; shared with the Context snapshot) |
| Frontend | `hooks/useStateTable.ts` (which state is open, the element marked, what a click does), `components/StateTableWindow.tsx` (the window: reading, views, filters, logging), `StateSwitcher.tsx` (the states, in its title), `FlowsTable.tsx`, `InjectionsTable.tsx`, `ConsignationsTable.tsx` over `DataTable.tsx` / `DataTableCells.tsx` / `ColumnPicker.tsx`; `utils/stateTables.ts` (states, views, names), `dataTable.ts` (filters, sort, CSV — pure), `placeColumns.ts`, `branchTable.ts`, `injectionTable.ts`, `consignationTable.ts` (each view's columns); the element on the diagrams: `useDiagrams.ts` (`inspectedElement`), `useDiagramHighlights.ts`, `utils/svg/highlights.ts` |
| Tests | `test_state_tables.py`, `test_state_table_api.py`; `StateTableWindow.test.tsx`, `VisualizationTabBar.test.tsx`, `App.stateTables.test.tsx`, `useStateTable.test.ts`, `dataTable.test.ts`, `stateTables.test.ts`, `branchTable.test.ts`, `injectionTable.test.ts`, `consignationTable.test.ts`, the *action card's Table* block of `ActionFeed.test.tsx`, the *located* specs of `useContextMap.test.ts` / `ContextMapView.test.tsx`; the element on the diagrams: the *framed on its tab* block of `useDiagrams.test.ts`, the *outline* block of `useDiagramHighlights.test.ts`, `highlights.test.ts`; row factories in `src/test/stateTables.ts` |

A view's columns are declared once, in its `TableSpec` (header, width, sort
value, filter, CSV); `DataTable` draws any of them. To add a column: a field in
the backend's row builder, one in the row's type, one entry in the spec, its
cell in the view.

The window records `state_table_opened`, `state_table_state_changed`,
`state_table_view_changed`, `state_table_detached` / `_attached`,
`state_table_sorted`, `state_table_filtered`, `state_table_exported` and
`state_table_closed`; a row's click is an `asset_clicked`
([`interaction-logging.md`](interaction-logging.md)).

## Limits

- The consigned lines are those of the file's instant; they follow neither the
  contingency nor an action.
- Only the active power is listed: the reactive power of a feeder reads on
  its single-line diagram.
- A row's click on an injection of the network diagrams frames its voltage
  level, not the injection itself.
