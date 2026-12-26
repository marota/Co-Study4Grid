# Context tab — the situation map

The **Context** tab is the leftmost visualization tab. It shows the loaded
study as a *situation map* in the style of **Carte-Front** (the congestion-front
map built in another package): production mix and consumption per zone, the
transfers between zones and the exchanges with neighbouring countries — without
the congestion-front layer. Its code is **ported** into Co-Study4Grid: there is
no dependency on Carte-Front nor on `xiidm_snapshot_io`.

It opens first after every study load because it is **much faster than the
state diagrams**: on the 7 000-node French grid (PtFige + RTE op4grid layout)
the map shows **~2.7 s** after *Load Study*, while the N-state NAD lands at
~16 s.

Once a contingency is set and its overloads identified, the map draws them in
Co-Study's halo colours — **yellow** (`--signal-contingency`) for the
contingency, **brick orange** (`--signal-overload`) for the overloads — so both read
the same way as on the N-1 diagram. A contingency and an overload on twin
circuits (the same two substations) would cover each other: such lines are
drawn side by side, leaving and rejoining their shared substations
(`separateCoincident` in `contextMapGeometry.ts`), the contingency in the
middle and on top. A consigned circuit twin of a highlighted one — parallel
transformers, one consigned and the other overloaded — is pulled aside the
same way (`useSeparatedLines` in `ContextMapLayers.tsx`); the other
consignations stay straight. On the N-1 diagram the contingency halo is the widest and
lies beneath the others, so an overload halo on its twin leaves a yellow band
visible.

## Prerequisite — when the tab appears

A situation map compares zones on the ground. The tab appears only when the
network places **at least two zones** on the European basemap
(`builder.MIN_ZONES`):

- its substations carry their **country** (IIDM `country`, ISO code) — a grid
  spanning countries (the pan-European PyPSA grid: 29 countries); or
- in France, its substations carry their **RTE region** (`regionCvg`
  property — a *PtFige*, the France THT game grids: 12 regions) — or, on a
  France-only network placed on the ground, the region RTE gives them (see
  *Mesh*: the PyPSA `pypsa_eur_fr225_400` grid and its rebuilt hours, the
  France EHV Matpower cases).

The neighbours a situation rebuilt on a real hour exchanges with count too
(FICTITIOUS loads tagged `neighbour`, see *Real hours rebuilt on the PyPSA
grid*): France alone and its six exchanges compare even on one zone.

A network that cannot (no country codes — `bare_env_small_grid_test`; a
single zone — a France-only grid without regions nor exchanges that no
layout places on the ground) gets no Context tab: `GET /api/context-map`
answers `{"available": false, "unavailable_reason": "…"}`, the frontend hides
the tab (and leaves it if it was open), and the sidebar **Notices** pill says
why (*No Context tab for this network*). While a study loads, the tab shows
*Loading the situation map…* until the backend has answered.

The rest is optional: flows in the file draw the transfers (else a warning),
generation types (`genreCvg`, a `carrier` tag, else `energySource`) the mix,
a `substationPosition` extension or the study's `grid_layout.json` the exact
place of the studied elements (else they are drawn between their zones).

## A contingency opens here first

When the operator commits a contingency and the study has a Context tab
(`useContingencyFetch`, `contextFirst`):

1. the **Context** tab opens — not the N-1 tab — with the contingency in
   yellow, framed automatically (`ContextMapView`: unless the operator moved
   the map since);
2. once the N-1 computation names the overloads, they appear in brick orange
   with their **loading after the contingency written beside each line** (a
   brick-orange pill, e.g. *112 %*, placed clear of its line). Hovering the pill names the
   line and gives its loading before → after the contingency, and the
   threshold it is judged against (the monitoring factor: a line counts as
   overloaded from 95 % of its limit by default); the sidebar's percentages
   tell the same before → after on hover. The map frames them with the
   contingency;
3. the **N-1 tab glows** (a pulsing brick-orange halo, `.tab-attention` in
   `App.css`; static under `prefers-reduced-motion`) to invite the next step,
   until the operator opens it (`useDiagrams.n1Attention`).

Without a Context tab the contingency opens on the N-1 tab, as before. A
reloaded session keeps its own tab.

## What is drawn

| Layer | Carte-Front source | Notes |
|-------|--------------------|-------|
| Basemap | `geometry.load_geometries` + `europe_neighbors.geojson` | Natural Earth outlines (public domain): Carte-Front's 50 m polygons for France and its ten neighbours, 110 m for the rest of Europe. Countries present in the study are drawn in the pale "home" fill, the others dark. |
| Pies | `camemberts._draw_pies` | Area ∝ production (`_PROD_REF_MW = 19 000`, 0.5–1.5 in diameter), sliced by generation type in `FILIERE_COLORS` order, from the top, clockwise. |
| Consumption ring | idem | Dashed violet ring on the same area scale — it overflows the pie of a net importer. |
| Zone label | idem | Name, production, consumption (violet); side per region (`REGION_LABEL_SIDE`). |
| Inter-zone arrows | `fleches._draw_inter_region_flows` | Blue, width ∝ √(MW / max), `arc3` curvature (`INTER_REGION_RAD`), stopped at the pie edge. |
| Border arrows | `fleches._draw_country_region_flows` | Dashed, teal (export) / orange (import), region ↔ neighbour anchor (`COUNTRY_BOX`). |
| Neighbour badges | `etiquettes._label_box` | "Exports / Imports / Balanced" + the home country's net exchange with that neighbour. |
| Nuclear units | `couches._draw_nuclear` | One dot per unit on a small ring around its plant, filled by output level (amber → orange-red ramp), hollow when stopped (< 1 MW); outline per plant in the nuclear colour (amber), hover for its units. Filtered from the legend's colour key (its **Nuclear** row). |
| Production sites | `couches._draw_nuclear`, for every type | The nuclear drawing — a ring of unit dots in an outline — for every other generation type: one site per type per substation from the operator's capacity threshold (200 MW by default), its outline a fine pastel of the colour of its **type**. Not drawn on opening — the map opens on the overview — they are shown from the legend's colour key, type by type, and by load with a slider. See *Production sites* and *Showing the units: by type, by load*. |
| Network outline (*liseré*) | `fond._draw_network` | A thin pastel trace of the 400 kV (red `#e08b8b`) and 225 kV (green `#7fc39a`) circuits, under the transfers and the zones — to place flows and outages on the real grid. Two independent legend boxes, **off by default**. See *Network layers*. |
| Consignations | `couches._draw_consignations` | The extra-high-voltage circuits the situation takes out: a greyed core inside a casing of the voltage's colour (400 kV red, wide and solid; 225 kV green, narrower and dashed — the second channel for colour-blind readers), a dot at each end, a transformer as a point; hover names the circuit. **On by default**; hideable from the legend. See *Network layers*. |
| Table's mark | — (Co-Study) | The element a row of the tab's table asked for: a band along a line, a ring around a place, in the app's blue, under the consigned lines and the highlights. See *The table*. |
| Highlights | — (Co-Study) | Contingency + overloads, dark casing under the signal colour, each overload's loading in a brick-orange pill beside its line, an attention ring around them, auto-framing and a *Zoom to contingency* button. |

Every drawn transfer carries its value. On the country mesh the value sits
halfway along the visible arrow (two close countries would otherwise put it
under a pie), and a dense map (> 12 pies) writes it smaller.

Symbols are sized in Carte-Front **points** on its 649-pt map axes
(`utils/contextMapGeometry.ts`) and keep that size on screen as the operator
zooms (wheel / drag / double-click to reset, or the zoom row), like
Carte-Front's zoomed views.

The **situation card** sits top-left: case date, production with the national
**mix bar** (one segment per generation type, its share written on it from 7 %
up, MW on hover), consumption and net exports; the contingency card stacks
under it. The **legend** sits bottom-right (Carte-Front's production legend),
clear of the kV filter strip, where the network diagrams keep theirs:
generation-type colours — the rows that show the units, see *Showing the
units: by type, by load* — the scale of the dots' fill with its load slider,
consumption ring, arrows, and the network layers' toggles. The **zoom row**
faces it bottom-left — `+` / `🔍 Unzoom` / `-`, the diagrams' own
(`components/ZoomControls.tsx`, shared with the network tabs and the
Overflow Geo view).

## Mesh: regions, else countries

`services/context_map/aggregate.build_zoning`:

- **Region mesh** when (most) French substations carry the IIDM property
  `regionCvg` (the Convergence region, as in a *PtFige*): a French substation
  belongs to its region, a foreign one to its **country** (its own
  `regionCvg`, e.g. `ESPAGNE`, is ignored — Carte-Front's rule). The seven RTE
  regions sit at their pivot city (`REGION_POS`, with the `REGION_PIE_POS`
  tweaks); neighbours become badges. Transfers between two foreign countries
  are not drawn.
- **Country mesh** otherwise — e.g. a European PyPSA-EUR grid: every
  substation in its country, each country a pie at its mainland centroid.
  A network that covers **France alone** keeps Carte-Front's France frame
  (`Zoning.home`): France one pie, the neighbours it exchanges with as badges
  with their names around it, the net exports on the card, *Situation —
  France* — unless its regions can be inferred (next point).
- **RTE regions inferred** (`context_map/regions.py`) for a France-only
  network whose substations carry no `regionCvg` but that the georeference
  places (the PyPSA `pypsa_eur_fr225_400` grid and its real hours, the France
  EHV Matpower cases): each French substation takes the region RTE tags its
  RTE substation with, from `resources/rte_region_points.json` — the 1 191
  substations of the France THT grids (`data/rte7000_tht`) with their
  `regionCvg`, placed by the op4grid-plan calibration
  (`scripts/build_rte_region_points.py` rebuilds it):
  1. by **name**: an RTE line code (`CHOO2L72LONNY`, Chooz – Lonny) names the
     RTE substations at its two ends, each end taking the one nearer to it,
     the lines of a substation voting. RTE's regions are its own, not
     administrative ones — Boctois (Nogent-sur-Seine's outlet) is NANCY's,
     Gauglin (Belleville's) NANTES', Cruas and Tricastin MARSEILLE's — and a
     name gets them right where geography cannot. 716 of the 1 067 PyPSA
     France substations are named so;
  2. else by **place**: the region most of the 5 nearest RTE substations
     share (the nearest one breaks a tie) — it agrees with the names on 95 %
     of the named substations.

  The map then draws the region mesh, as on an RTE grid: *Situation — RTE
  regions*, the seven pies, the transfers between them and each region's
  exchanges with the neighbours. On the 14 January 2025 hour, Paris region
  consumes 18.8 GW for 6.8 GW produced and imports 6.4 GW from Nantes,
  3.0 GW from Lille and 2.3 GW from Nancy.

Per zone (`aggregate.production_and_consumption`, `zone_transfers`):

- **production** by generation type: `genreCvg` (NUCLEAIRE, GAZ, CHARBON,
  FIOUL, TURBINAGE, POMPAGE, EOLIEN, PHOTOVOLTAIQUE — plus the reconstructed
  RTE7000 spellings FUEL → oil, CCG → gas, STEP → storage, AUTRE → other),
  else the IIDM `energySource` (NUCLEAR, THERMAL → gas, HYDRO, WIND, SOLAR),
  else *other*. A network with no typed generator at all gets no mix bar
  ("Generation types are not given in this network") and grey pies;
  `p` (IIDM sign: production < 0), falling back on `target_p`;
- **consumption**: loads `p` (else `p0`), plus generators drawing power (pumps);
- **transfers**: every branch whose ends lie in two zones — lines,
  two-winding transformers, tie lines, HVDC (converter stations' AC-side `p`)
  — contributes `(p1 − p2) / 2` (losses cancel); summed per zone pair,
  oriented, kept above 1 MW (`_SEUIL_MW`).

## Network layers: the liseré and the consignations

Two Carte-Front layers that situate the map on the grid itself
(`services/context_map/network_layers.py`, `consignations.py`).

### The network outline

Carte-Front draws, under everything but the basemap, a thin pastel trace per
voltage — rebuilt from its sold layout, one segment per pair of linked
substations, parallel circuits melted into one. Here it comes **from the
network**: every line (and tie line) between two georeferenced voltage levels
of an extra-high-voltage *class* — nominal voltage ≥ 300 kV is "400 kV", 180
to 300 kV is "225 kV" (RTE's levels and their European 380 / 220 kV
neighbours share a class; transformers, HVDC links and anything under 180 kV
are not traced) — with parallel circuits melted. The 225 kV goes under the
400 kV (five times denser, it would hide it).

It is **optional and heavy next to the map** (a few thousand segments: 1 600
on the French THT grid, ~50 kB; 2 300 on the European 380 / 400 kV grid,
~80 kB), so it has its own route, `GET /api/context-map/network`, read
**once, when the operator first ticks a box** (`useContextMap.requestNetwork`;
dropped with the study, asked again after a failure) and cached on the built
map. Off by default, as Carte-Front: it densifies a map whose subject is
elsewhere. Without a georeference there is nothing to draw and the boxes are
disabled.

### The consignations

A circuit is *consigned* — taken out for work — by Carte-Front's rule on a
situation (`maintenance.detect_consignations_via_I`, as `carte_front/situation`
applies it to a *PtFige*), **ported** to the parsed network:

1. **no current at either end** — `I` is `NaN` (the end is off voltage) or
   below **0.5 A**. `I` is pypowsybl's; without it `√(P² + Q²) / (√3·V)` at
   the nominal voltage, as Carte-Front falls back when a bus has no computed
   voltage. A line energised from one end keeps its charging current at the
   other (58 A on a 225 kV line): it is in service, not consigned;
2. **isolated at both voltage levels**, in the topology the datalake calls
   `TOPO`: a node is a component of closed switches and internal connections,
   with ALL its elements. The circuit is alone on its node, or shares it only
   with the substation's own wiring (busbar sections, `fict_…` /
   `<voltage level>_…` elements) and with **other circuits that are
   themselves consigned** — a group tied together (an antenna), none "alone".
   A circuit open at one end only is therefore not consigned. A bus-breaker
   voltage level has no switches: an end is isolated when its circuit is
   disconnected.

The perimeter is Carte-Front's: lines **and two-winding transformers** whose
two ends are extra-high voltage (the `lines` / `2wt` of the datalake). A file
that carries **no flow at all** (fewer than half of its extra-high-voltage
circuits give a current or a power) cannot say which circuits are out of
service — every one would read "without current" — so it gets none.

Carte-Front reconstitutes `I` and `TOPO` from the XIIDM; the network being
parsed already, `TOPO` is read per *candidate* voltage level from the
node-breaker topology (`get_node_breaker_topology`, ~0.35 ms each — a few
hundred reads at most). It runs in `capture_snapshot`, so inside the same
network lock as the rest of the capture, and adds ~0.25 s on the 7 000-node
French grid (nothing measurable elsewhere); a failure only leaves the layer
out. The consigned circuits ride in the map payload (`consignations`:
`items` placed on the map, `total` the situation holds — a circuit one of
whose ends the map cannot place is counted, not drawn).

On the four RTE7000 THT grids (reconstructed *recollements*): 26 to 71
consigned circuits (21–57 at 225 kV, 5–28 at 400 kV, 3–7 of them
transformers) in 0.15–0.3 s; none on the PyPSA-EUR grids, whose circuits are
all in service. Carte-Front measures 58 to 169 on the real *PtFige*.

The legend lists the count (`none` / `N of M placed` when relevant) and a
voltage key. Hover: the circuit's name and id, its voltage, the two voltage
levels it joins.

## The table

**▤** beside the tab's name lists what the map shows, in figures: every
**injection** of the situation — production and consumption, their set points
and limits, by type, substation, region, country — and its **consigned
lines**, with what each could carry and the circuits left beside it. Both are
read from the snapshot the map is built from, so their totals are the map's.
Columns, filters and export: [`state-tables.md`](state-tables.md).

A click on a row frames its element on the map and marks it, named by a *From
the table: …* card under the contingency's; the mark stays until its ✕ or
another row. The network state opened next is framed on the element too. The
map stays on it when the contingency's overloads come in, as after any move of
the operator's; the next contingency is framed as usual. The element's position
comes from `POST /api/context-map/elements`, like the contingency's
(`useContextMap.locate`).

## Nuclear units

`services/context_map/nuclear.py`, Carte-Front's `nuclear` module on a
network: units are the generators typed nuclear (`genreCvg` NUCLEAIRE, else
`energySource` NUCLEAR), **connected or not** (a stopped unit is drawn hollow).

- **Plant**: the RTE substation code (`RTE_SITE_PLANT` — gathers the units a
  model splits across substations, e.g. Cattenom's four), else the substation
  name (a plant name in it). Plants sit at their **real coordinates**
  (`PLANT_LONLAT`, the 18 French plants, plus Fessenheim — closed in 2020 but
  present in the older snapshots behind the RTE7000 grids) — Carte-Front's choice, the op4grid
  plan being ~30 km off; an unknown plant falls back on its voltage levels'
  georeferenced position, or is left out.
- **Level**: `P / maxP`, unit by unit (Carte-Front, reading a day without Pmax,
  scales on the day's strongest unit; a situation file has `maxP`). A unit
  runs from 1 MW; a disconnected unit is stopped whatever its set point; an
  unsolved file falls back on `target_p`.
- On the region mesh only the home country's units are drawn.

On the real PtFige of 2026-01-10: 18 plants, 57 units (as Carte-Front's
referential), 49 running.

## Production sites

`services/context_map/sites.py` draws, for every generation type but nuclear
(which keeps its own layer), what the nuclear layer draws for a plant — the
operator sees **where the large production is, and of which type**.

- **A site** is the generators of one type in one substation (a wind farm, a
  dam, a gas plant — a network tags no plant outside nuclear). A substation
  that connects two types gives two sites, fanned out around it. A unit no
  type tags (`genreCvg` / `carrier` / `energySource`) is no site. On the
  region mesh only the home country's sites are drawn (neighbours are
  badges) — the foreign generators of an RTE grid (`.XXXX` substations: the
  neighbours' injections, see *The 30 000 MW units of the RTE grids*) are left
  out.
- **Drawing**: an outline that is a **pastel** of the type's colour
  (`contextFiliereColors`, the pies' palette, lightened by `SITE_RING_TINT`),
  fine (1 pt), over a soft casing — the sea's colour at half opacity, which
  keeps the tint legible on the pale home fill where the dark sea needs none —
  and inside, one dot per unit on a small ring, filled by `P / Pmax` on the
  same amber → red ramp whatever the type (the ring says the type, the dot the
  level), hollow when stopped. The outline recedes on purpose: the dots' fill,
  how loaded the site is, is what the map is read for, and a marked outline
  (it was 1.8 pt over a dark 3.4 pt casing) competed with it. It is never
  smaller than its dots plus a gap (`SITE_MIN_RING_PT`): on a wide map the
  geographic ring collapses, the type's ring must not. A site of more than 24
  units is one dot. Nuclear plants wear the same ring, in the pastel of the
  nuclear colour.
- **The threshold**: *Settings → Configurations → Production sites on the
  Context map (MW)* (`context_site_min_mw`, 200 by default, inclusive;
  display-only, never sent to `/api/config`). The sites come from their own
  route, `GET /api/context-map/sites?min_mw=`, read at the first sight of a
  map and again once the threshold rests (300 ms): retyping it rebuilds
  nothing, reloads nothing (~0.1 s on the 11 000-generator European hour,
  kept per threshold, 8 at most). At most the 2 000 largest sites are drawn
  (`MAX_SITES`); the legend then says *Largest N of M sites ≥ …*.
- **Capacity** — the sum of the site's units', each identified in order:
  1. its **Pmax** (`max_p`) when the network gives a usable one: above zero
     and under `MAX_PLAUSIBLE_PMAX_MW` (9 000 MW). The 30 000 MW of RTE's
     foreign-grid injections is not a capacity (next section). A Pmax of 0 on
     a unit that produces nothing — RTE's pump-only units, the European
     hour's 842 zero-capacity solar units — is a *known* zero: it neither
     adds capacity nor flags the site; a unit with no Pmax that does produce
     contradicts it, and its output is the floor. A **stopped unit counts**:
     capacity is installed, not available (the snapshot's `units` table keeps
     every generator, connected or not);
  2. for an **untyped synthetic generator** that `power_plants.json` matched
     plants onto (see *Matched power plants*): the installed capacity of the
     plants of each type around it — how the PyPSA-EUR base grids, whose own
     Pmax says nothing of wind and solar, get their farms. Its output is the
     generator's share of its zone's untyped production, as the pies' (the
     dots add up to the pie); the tooltip says *Estimated output*. The
     network's own typing always wins over the database;
  3. else the unit's **output**: it has at least that capacity. A site whose
     capacity rests on it says so (*Pmax not given for some units: capacity
     is at least what they produce now*, and `of ≥ 450 MW`) and, since an
     output proves a floor only, shows once it produces.
- **Names**: the substation's display name (`snap.names`), else its voltage
  level's, else its id (`H.FAL`, as RTE writes it). The hover card lists the
  units of a site of two or more (six at most), by their name, else their id.

### The 30 000 MW units of the RTE grids

The RTE grid of 28 Aug 2024 (`bare_env_20240828T0100Z`) has 57 generators of
`maxP` 30 000 MW — the same 57 ids in the 25 Nov 2024 snapshot. What the files
say:

- **They are the neighbours', none is French.** Every id starts with `.`, RTE's
  mark of a foreign substation (`.CHAMT 01`, `.WEIST 1`, `.MAAST 3`): DE 16, CH
  14, ES 10, IT 8, NL 5, BE 2 and GB 2 (the `FICTIF` pair at `.ANGLP7_site`, a
  node only the HVDC links reach, `minP` -30 000). 38 are connected, 19 not
  (Spain's seven `.MUELT` units, `.BIBLT 1`…). They belong to a large model of
  the neighbours' extra-high-voltage grids — 444 foreign substations, 1 101
  loads (34 GW), 209 generators, 45 AC lines and 6 HVDC links to France — and
  sit mostly deep inside it: 5 at a border node, 12 two branches from France, 38
  three to nine, 2 behind the HVDC.
- **Their active power is a measurement, not a dispatch.** 41 carry a remote
  measurement (`rm:p`, σ 25 MW) that their `targetP` matches (0 MW median, 10.6
  MW at most, the 25 valid and connected ones): `.WEIST 1/2` 590 + 629 MW,
  `.MAAST 3/4` 261 + 260 MW, `.CHAMT 01/02` 361 + 379 MW, `.DIEMT 1` 408 MW…
- **Their limits are "none".** `maxP` 30 000 MW, and a reactive curve of ±30 000
  Mvar on 55 of the 57 (±3 000 on the two `FICTIF`), where every French unit
  has its real limits — a figure no plant has: together they add up to 1 710
  GW, 26 times the 65.6 GW of Pmax of France's 57 nuclear units in the same
  file. It is no rating of the neighbours' plants, it is *no limit*.
- **They stay out of the slack.** 53 have `participate` set, but a `droop` of
  0 — as the 152 other foreign units — where the French units that move have a
  droop of about 3 %. In the recommender's AC load flow (`distributed_slack`,
  pypowsybl's default `PROPORTIONAL_TO_GENERATION_P_MAX`) an extra 1 000 MW of
  load — French or Belgian — is carried 100 % by 158 French generators: none of
  the 57 moves, nor any other foreign unit. Other balance types (`P`,
  `REMAINING_MARGIN`, tried on a foreign load) do move some of the 152 other
  foreign units — never the 57.
- **Their type is a default.** The `T` of `.XXXXT n` (thermal) types 49 of them
  `GAZ` whatever the fuel (`.WEIST` and `.MAAST` read as Weisweiler and
  Maasvlakte, a lignite and a coal plant); `H` gives `TURBINAGE`; only
  `.BIBLT 1` (`NUCLEAIRE`) and the two links are typed otherwise.

So the 30 000 MW is the model's way of saying *no limit* on a measured
injection of another grid, not a capacity — which is why the sites layer
ignores it, and why those units, all foreign, never reach the map on the
region mesh. The RTE model's owners hold the reason it was chosen: the
repositories document no convention. (The `ov` observability tag of those units
is no border mark: `BORDER` is also on 397 French units.)

On the RTE grid of 28 Aug 2024 (6 318 generators, Pmax given for wind and
solar — 24 and 17.5 GW — but 57 at 30 000 MW): 58 sites from 200 MW (24
hydro, 20 gas, 8 wind, 5 storage, 1 solar), 132 from 100 MW, 345 from 50 MW,
beside the 18 nuclear plants. On the PyPSA France grid: 92 from 200 MW, all
from the plant database (37 wind).

## Showing the units: by type, by load

The map opens on the **overview** — the zones' pies, consumption rings and
transfers — with no unit drawn: the nuclear plants and the production sites,
the symbols of the two layers above, are the second level of detail, which the
operator opens from the legend. Until a type is shown, a muted line says
*Click a type to show its sites*.

**By type.** The legend's colour key is the control, with the gestures of the
action rings (`ActionFilterRings`: they share the `useClickOrDoubleClick` hook,
hence the same 220 ms window):

- **Click** a type: show its units (its chip fills in); click again to hide
  them. The click acts one window later, so that a double-click does not show
  the type first.
- **Double-click** a type: show it **alone**, every other type out. On the type
  that already is the only one shown, a double-click brings every type back —
  as the action rings' severity buttons flip between *only this* and *all*.
- **Select all** / **Unselect all** (the link buttons above the key): show or
  hide every type at once — *Unselect all* is back to the overview.

Only a type that has units on the map is a row to click: *Nuclear* when there
are plants, and each type with a site from the threshold. A type seen on the
pies only (no site that large) keeps its plain row — there is nothing of it to
show. A row keeps its place, shown or not (its chip is hollow when it is not):
it is the way to show the type, and the pies' colour key. The pies, the
consumption rings and the transfers are the zones' balance, not units: they are
always drawn. A row's tooltip says what it shows (`18 plants`,
`8 sites ≥ 200 MW`) and the two gestures. A map whose generation types are not
given has no row to click — its one *Production (type not given)* entry — so its
units are all drawn.

**By load.** Once some units are drawn, the ramp that fills the dots —
*output / Pmax*, amber to red — carries a **slider**, *Load ≥ N %* (0–100, by
5): only the sites whose load reaches it are drawn, with their dots — the nuclear
plants as the others — to look at what is loaded most in the situation rather
than every site. The part of the ramp under the thumb is greyed (what the
slider leaves out), and a count says how many sites it leaves of those of the
types shown (*31 of 76 sites*). A site's load is its output over its capacity —
what the hover card says (*Output: 400 MW of 500 MW · 80 %*), `siteLoad` in
`utils/contextMapGeometry.ts`. A capacity that is missing or short of the output
(a unit whose Pmax is not given: *of ≥ 450 MW* on the card) counts as the
output, so the load is a ceiling (*≤ 100 %*) and the slider never drops a site
that really reaches the level. At 0 every site is drawn, the stopped ones too.

The slider and the reference for the dots' fill come with the units: they are
drawn whenever a type is shown — and, only when the drawing is bounded, so is
the line *Largest N of M sites ≥ …*. The *Nuclear units* and *Production sites
≥ N MW* boxes (with their count and the ring's explanation) are gone: the rows
of the key replace them. The network layers' boxes (400 / 225 kV,
consignations) are unchanged.

The filter is state of `ContextMapView`: the set of the types **shown**, empty
at first — the overview, and a type that turns up later (another threshold)
stays out until asked for — and the least load. Both are remounted — emptied —
with each study (`key = capture_id`). The pure parts are `unitFilieres`,
`siteLoad`, `drawnUnits`, `toggleFiliere` and `soloFiliere`
(`utils/contextMapGeometry.ts`). Each gesture is logged as
`context_filter_changed` with the types it leaves shown and the least load (a
drag of the slider once, 400 ms after its last move).

## Matched power plants (untyped networks)

A PyPSA-EUR bundle's generators are synthetic — one per bus, untyped
(`energySource` OTHER), all at the same ~16 MW set point, the substation of
a 5.7 GW nuclear plant included. When a **`power_plants.json`** sits beside
the network file (`scripts/pypsa_eur/match_power_plants.py`, pipeline step 7
— see `docs/data/pypsa-eur-osm-to-xiidm.md`), `services/context_map/plants.py`
reads it at capture and types the situation's production:

- **by zone, not by substation**: typing each substation's 16 MW by its own
  plants cannot give a real mix (France came out at 1.5 % nuclear, every
  nuclear site weighing as much as a rural substation). Each zone's untyped
  production is typed AS A WHOLE by the **typical output of the plants matched
  in it** — installed capacity × an average load factor per fuel type
  (`CARRIER_LOAD_FACTOR`: nuclear 0.75, lignite 0.55, gas 0.30, hydro 0.35,
  wind 0.25, solar 0.12, storage ≤ 0.08…; `aggregate.matched_fleets`). On the
  European game grid: France 72 % nuclear, Germany 35 % wind / 28 % coal,
  Poland 56 % coal, Switzerland 62 % hydro / 30 % nuclear; Europe 25 %
  nuclear, 19 % gas, 17 % wind, 13 % hydro, 13 % coal, 7 % solar. Pie sizes,
  flows and totals stay the network's; a zone with no matched plant stays
  *other*; the network's own typing (`genreCvg` / `energySource`) always wins;
- **nuclear plants unit by unit**, on their real site, at their **real
  capacity** (powerplantmatching lists units: Gravelines 1–6, 951 MW each).
  A plant's output is its share of its zone's nuclear slice, split over its
  units by capacity — the dots add up to the pie. The tooltip says
  *Estimated output*. The level is low (Gravelines ~19 %) because the network's
  France produces 17 GW in all (Europe 75 GW), well under a real day;
- the situation card credits the database (powerplantmatching, CC BY 4.0).

## Real hours rebuilt on the PyPSA grid

`scripts/pypsa_eur/build_situation.py` rebuilds the European and the French
bundles on a real hour (`situations/<hour>_<dispatch>/`, see
`docs/data/pypsa-eur-osm-to-xiidm.md`): real loads, one generator per (bus,
fuel) for the matched plants, an observed or a PyPSA optimal dispatch. Such a
network needs no estimate — the map reads it as it is:

- **types** from each generator's `carrier` property (powerplantmatching's
  fuel names, `CARRIER_FILIERE`), between `genreCvg` and `energySource`:
  lignite is coal, run-of-river hydro, onshore wind wind…;
- **nuclear units** at their real output, grouped by their `plant` property
  and drawn on its real site (`plant_lon` / `plant_lat`) — no *Estimated
  output* (France at 9:00 on 14 January 2025: Gravelines 4.6 of 5.7 GW);
- **exchanges with countries the grid leaves out** (Great Britain, Norway,
  Sweden, Turkey… — and all six of France's for the French bundle) —
  FICTITIOUS loads tagged `neighbour` — are not consumption: they become
  transfers towards a **neighbour badge** named after its country (placed at
  its label point, at Carte-Front's badge anchor on the France frame); an
  HVDC link between two countries of the grid (one such load at each end)
  counts once, from its exporting end;
- `situation.json` beside the network (`situation.py`) gives the hour and its
  dispatch; a small **`i` bubble beside the situation card's name** (shown on
  hover only — it never stays up once the pointer leaves) says *Real hour,
  optimal dispatch (PyPSA)* (*observed dispatch* on a `--dispatch observed`
  build) and credits its sources — Energy-Charts, the ENTSO-E Transparency
  Platform for the unit-by-unit outputs, and powerplantmatching (CC BY 4.0
  where the source states a licence). The popover sits beside the card, so it
  never hides the date;
- the study's **date and hour** (`case_date`) get a tile of their own at the
  top of the card, above the production / consumption / exchange figures, in
  large bold type.

## Where the studied elements are

The contingency / overloads need the position of their voltage levels.
`services/context_map/georef.py`, in order:

1. the IIDM **`substationPosition`** extension (exact lon/lat);
2. the study's **`grid_layout.json`**, georeferenced:
   - a layout in the **RTE op4grid plan** frame goes through Carte-Front's own
     calibration of that plan (`OP4GRID_PLAN_AFFINE` — affine fitted on the
     French outline and 18 nuclear sites, ~30 km median error: the plan is a
     drawing, not a survey). The frame is recognised by the voltage levels
     landing inside their countries;
   - any other layout is fitted as a Web-Mercator-like drawing: one isotropic
     scale + translation, first by aligning the home country's robust box with
     its mainland outline, then refined against the outlines (scale snapped to
     1/R for a Mercator-metre layout such as PyPSA-EUR — **~1 km** off at
     nuclear sites; translation = centre of the plateau putting the most levels
     inside their own country). A network that does not fill its country
     (scales disagree) or lands outside it is rejected.
3. nothing: the element is drawn **between the zones it touches** (or as a ring
   around its zone).

When fewer than two zones can be placed on the ground, there is no map at all
(see *Prerequisite*).

## Why it is fast

- `/api/config` calls `context_map_service.capture()` right after
  `network_service.load_network()`, **inside** the network lock and **before**
  the NAD prefetch starts switching variants: a handful of pypowsybl table reads
  (~0.2 s on the French grid) into plain pandas tables, so the flows read are
  the file's, consistently.
- `GET /api/context-map` builds the map from that snapshot (no `Network`
  access, no lock, ~0.1 s — 0.2 s with a PyPSA layout fit) and caches it until
  the next capture. Payload ~100 kB, gzipped to ~25 kB.
- The frontend does not wait for `/api/config` to answer: `api.updateConfig`
  emits a study-load signal (`utils/studyLoadSignal.ts`) and `useContextMap`
  polls the map meanwhile, accepting it only once its **`capture_id`** differs
  from the map on screen (the backend keeps serving the previous study's map
  until its reset). `useSettings.studyGeneration`, bumped by
  `applyConfigResponse`, confirms it afterwards (a no-op when already shown).
- The consignations are detected in that same capture (~0.25 s more on the
  French THT grid, see *Network layers*); the network outline is built and read
  only when asked for.
- Element geometry (`POST /api/context-map/elements`) is fetched lazily for the
  contingency + overloads and cached per study.

## Contract

| Endpoint | Returns |
|----------|---------|
| `GET /api/context-map` | `ContextMapData` (`types.ts`): `available` (`true`), `mesh`, `home`, `frame`, `bounds` `[x, y, w, h]`, `georef`, `flows_available`, `case_date`, `capture_id`, `basemap`, `country_labels`, `zones`, `flows`, `nuclear`, `consignations` (`{items, total}`, see *Network layers*), `plant_source` (the plant database credited when matched types are used, else `null`), `situation` (`{at_utc, dispatch, sources}` of a rebuilt real hour, else `null`), `totals`. Every position is already projected (`x = lon·cos(lat0)`, `y = −lat`). A network without the prerequisite gets `ContextMapUnavailable`: `{available: false, unavailable_reason, mesh, case_date, capture_id}`. 404 before a study is loaded. |
| `GET /api/context-map/sites?min_mw=200` | `ContextMapSites` (`types.ts`): `{min_mw, total, capture_id, plants, units}` — the production sites of `min_mw` MW (0 – 1 000 000, default 200) of capacity or more, in the shapes of the nuclear layer: `plants` (`id` `<substation>\|<type>`, `name`, `filiere`, `x`, `y`, `r`, `units`, `running`, `production`, `capacity`, `capacity_source` `pmax` / `database` / `output`, `matched`) and `units` (`id`, `name`, `plant`, `x`, `y`, `running`, `p`, `pmax`, `level`); `total` counts them all, `plants` the 2 000 largest at most. Gzipped. 404 before a study is loaded, 422 for a threshold out of range. |
| `GET /api/context-map/network` | `ContextMapNetwork`: `{segments: {"400 kV": [[x1, y1, x2, y2], …], "225 kV": […]}, capture_id}` — the network outline in the map's frame, ~100 m precision. Gzipped. 404 before a study is loaded. |
| `POST /api/context-map/elements` `{element_ids}` | `{elements: ContextMapElement[]}` — `points` (voltage-level positions, `null` without georeference), `zone_points`, `zones`, `kind`, `name`. At most 500 ids. |

Overloads come from the same source and selection filter as the N-1 tab's
brick-orange halos (`computeN1OverloadHighlights`); their loading (ρ) comes from
`n1Diagram.lines_overloaded_rho`, and their loading before the contingency
from `n1Diagram.lines_overloaded_rho_before` (the N currents cached with the
N diagram over the permanent limits, `overloads.get_n_state_loading`; `null`
where unknown).

## Files

| Side | File |
|------|------|
| Backend | `expert_backend/services/context_map/` — `snapshot.py` (capture), `aggregate.py` (mesh + balances), `nuclear.py` (units layer), `sites.py` (the production sites of every other type, from a capacity threshold), `consignations.py` (the consignation rule), `network_layers.py` (outline + consignation payloads), `plants.py` (`power_plants.json` matching), `situation.py` (`situation.json` of a rebuilt hour), `regions.py` (RTE regions inferred for France alone, from `resources/rte_region_points.json`), `georef.py`, `geography.py` (ported constants, basemap, projection), `builder.py` (payload), `service.py` (singleton), `resources/europe_countries.geojson` |
| Backend | `expert_backend/context_map_api.py` (routes), `main.py` (`/api/config` capture), `services/state_tables/context_tables.py` (the tab's table) |
| Frontend | `hooks/useContextMap.ts`, `hooks/useClickOrDoubleClick.ts` (click vs double-click, shared with the action rings), `components/ContextMapView.tsx` (container, pan/zoom, cards, the legend and its filter), `components/ContextMapLayers.tsx` (SVG layers), `utils/contextMapGeometry.ts`, `utils/studyLoadSignal.ts`, `styles/tokens.ts` (`contextMapPalette`, `contextFiliereColors`) |
| Tests | `expert_backend/tests/test_context_map.py`, `expert_backend/tests/test_context_map_consignations.py`, `scripts/pypsa_eur/test_match_power_plants.py`, `scripts/pypsa_eur/test_build_situation.py`, `useContextMap.test.ts`, `ContextMapView.test.tsx`, `contextMapGeometry.test.ts`, `VisualizationPanel.test.tsx`, `expert_backend/tests/test_context_map_sites.py` |

## Game Mode grids

| Grid | Map |
|------|-----|
| Pan-European PyPSA (`pypsa_eur_eur220_225_380_400`, "Medium") | 29-country mesh (Mercator layout fit), every transfer labelled. The network's generators are synthetic and untyped (the OSM source is grid-only); **`power_plants.json`** beside it types them by the real plants matched to each substation (see below). 38 nuclear plants (97 units) on their real sites. Its real-hour rebuilds (`situations/`) read as they are: real mix, units at their output, neighbour badges for GB / NO / SE / TR. |
| France THT (`rte7000_tht`) | RTE region mesh (op4grid plan), full mix, 19 nuclear plants (Fessenheim included). No foreign substation: no net-export line. |
| France EHV (`rte_matpower`) | No `regionCvg`: RTE regions inferred (see *Mesh*), on the op4grid plan. |

## Limits / follow-ups

- Inferred RTE regions (France-only networks without `regionCvg`) rest on
  the France THT grids' substations, placed on a drawing (~30 km): a
  substation no RTE line code names, near a regional boundary, may land in
  the neighbouring region (about 1 in 20).
- The consignations are those of the file's instant (N state as loaded): they
  do not follow a contingency or an action, and Carte-Front's day-long
  detection (blocks of at least two steps) has no counterpart on one instant.
  The datalake's own caveat applies: a generator stopped alone on its node
  does not change a line's isolation unless it shares a de-energised busbar
  section with it.
- The outline is the *network's* lines between placed voltage levels, not
  Carte-Front's reconstruction from the sold layout: a layout older than the
  network leaves out the circuits of the voltage levels it misses.
- The tab is not detachable.
- The *Net exports* line needs a neighbour in the network: a home-only grid
  shows none.
- Flows are the network file's (N state as loaded); a file without computed
  flows draws no transfers (the summary says so).
