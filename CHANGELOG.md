# Changelog

All notable changes to **Co-Study4Grid** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and the project (informally) follows [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Fixes — an action judged on its own state, and on lines that have a limit

- **A line without a breaker stayed in service after its opening**, as an
  action or as the contingency: pypowsybl only operates breakers, and none
  marked fictitious since its 1.16. The app then showed the N state — no
  overload, or a loading unchanged. The switches the line has are now opened,
  on the N-1 diagram as in the analysis. A reconnection closes both ends, too.
  - Only the detailed grids are concerned: 13 branches of the small test grid,
    136 of the RTE 7000 one, where two contingencies of the Game Mode had
    nothing to solve. No result changes elsewhere.
  - Needs `expert_op4grid_recommender` 0.3.8.
- **A phase shifter showed 0 % when an action short-circuited it.** Merging the
  two nodes of a voltage level puts both ends of a phase shifter that ties them
  on one node. The load flow leaves it out then, and the action seemed to relieve
  it. It carries a loop current instead, often beyond its limit, which the card,
  the diagrams, the tables and the combined pairs now show: 203 % instead of 0 %
  on the case that showed it, 109 % before the action.
  - Only the grids with a phase shifter, or another transformer, inside a voltage
    level are concerned: MATPOWER RTE and the full French one. No other result
    changes.
  - The reactive power the loop consumes is not returned to the load flow. The
    loading of the phase shifter is right within 0.4 point up to its limit, and
    at most 5 % too high up to three times it; the lines next to it can be off by
    2 points in the first case, 30 in the second.
  - Needs `expert_op4grid_recommender` 0.3.8.post1, now the pinned version.
- **Loadings at 0 % after some analyses.** When the grid does not converge once
  the overloads are cut, the overflow graph is computed in DC, and the study
  stayed in DC after it, where no current is known. An action simulated
  afterwards showed 0 %, as did the card of the lines the graph cut, and the
  analysis suggested no load shedding, curtailment or redispatching. The study
  is now back in AC as soon as the graph is drawn.
  - One contingency out of ten on the two grids where it was measured (RTE 7000
    and MATPOWER RTE). The graph does not change, nor the loadings of the
    actions suggested before and after.
  - The analysis is shorter there: 10.8 s to 7.5 s on MATPOWER RTE, with four
    more suggestions.
- **A diagram opened during an analysis could change its result** — the
  loadings on the cards, or the suggestions themselves when it was opened while
  the overflow graph was computed: the analysis did not reserve the study's
  network, which the diagram switched to another state. It now does, up to
  each card; the diagram is drawn between two.
- **An action's max loading could be read on a branch without a limit** (a
  generator's transformer, for instance), against a placeholder. It happened
  to the actions simulated before the analysis and to the combined pairs.
  These branches are now left out, as in the analysis.
- See [`docs/architecture/shared-network-concurrency.md`](docs/architecture/shared-network-concurrency.md).

### Features — the suggested actions as they are assessed

- **"Show prioritized actions" from the first assessed action**, instead of
  after the last one: the feed says how far the analysis is (*Analyzing…
  4/15 actions assessed*), and once displayed, the next actions join the feed
  and the network's pins on their own. The feed keeps its order — lowest max
  loading first — so **the ranking may change until the last one**, and it says
  so. The final suggestions are the same as before.
- A card displayed during the analysis is a card: its diagram opens, it can be
  selected, rejected or re-simulated. What the operator does meanwhile stays
  when the analysis ends. *Cancel* keeps the cards displayed.
- Changing the contingency abandons the analysis under way, whose result used
  to arrive on the next one.
- Comes from `expert_op4grid_recommender` 0.3.7
  (`iter_analysis_step2_discovery`). With an older one, the suggestions still
  come all together.

### Performance — the suggested actions simulated several at a time

- Up to three processes beside the backend simulate the suggested actions with
  it, on the grids of 1,000 branches and more. **Step 2 takes 1.7 to 2.5 times
  less**, with the same results: 8.7 s to 4.6 s on the European grid, 19 s to
  7.6 s on the detailed French one. The first card takes up to 0.3 s more.
- They start with the first contingency of a study and are ready 3 to 8 s
  later: an analysis started before then gains less, or takes up to 0.4 s
  more. They take **0.5 to 1 GB each**, within a quarter of the machine's memory.
  `COSTUDY4GRID_SIMULATION_HELPERS=0` does without; so does the multi-player
  Space.
- A card clicked within seconds of the end of the analysis can take one
  simulation longer to open.
- Needs `expert_op4grid_recommender` 0.3.8.
- See [`docs/performance/parallel-action-simulation.md`](docs/performance/parallel-action-simulation.md).

### Performance — the overflow graph laid out once per analysis

- The *Hierarchical* view is asked of the server when it is first opened (0.1 to
  0.2 s), no longer after each analysis: 0.05 to 0.25 s of computing time given
  back to the simulation of the actions.
- The *Geo* view reads the position of the graph's lines, no longer of every
  branch of the network: drawn 50 ms sooner on the European grid.
- See [`docs/performance/overflow-graph-step-audit-2026-12.md`](docs/performance/overflow-graph-step-audit-2026-12.md).

### Performance — Unzoom and Inspect, two to three times faster on a large grid

- *Unzoom*, *Inspect* and the end of a zoom that crosses half of the network no
  longer restyle the whole diagram for the width of a few halos. On the European
  grid: *Unzoom* 148 ms to 51 ms, *Inspect* 197 ms to 67 ms, the end of the zoom
  202 ms to 105 ms. The picture is the same.
- The gestures themselves were measured again and left as they are: about 60
  images per second, with or without a graphics card. See
  [`docs/performance/canvas-gesture-proxy.md`](docs/performance/canvas-gesture-proxy.md) § 7.

### Performance — a click on an action card, faster on a large grid

- The new diagram is drawn once, in the view the operator had. It was drawn
  whole first, then again as framed.
- The answer is no longer converted twice before it is sent, and only the
  columns shown are read. The N-1 diagram and the tables gain from it too.
- On the European grid: 1.3 s to 1.0 s for the first card (2.4 s to 1.1 s when
  the N-1 tab had not been opened), 1.0 s to 0.7 s for the next ones. Same
  values, same view.

### Performance — lighter action simulations, same results

- The assessment of an action reads the columns it uses rather than whole
  tables of the network, and the switches of the grid are listed once per
  study (in the recommender, 0.3.7).
- The first cards of a study no longer wait for a second simulation
  environment, built like the study's own: that one serves.
- A manual simulation looks up its own switches instead of the grid's, and
  finds the lines open at one end without a pass over every branch.
- See [`docs/performance/action-simulation-2026-12.md`](docs/performance/action-simulation-2026-12.md).

### Features — a Table on each tab: the flows and the injections of its state

- **▤ on the tabs**: the action card's Table opens from the tabs too — the
  same pictogram, beside the name of every tab but *Overflow Analysis &
  Actions* — on the tab's own state: **Network (N)** on its own,
  **Contingency (N-1)** beside N, **Remedial action** beside the contingency
  (the card's table), **Context** on the situation as loaded. One window for
  all of them: another tab's ▤ moves it to that state, the same one closes it.
- **From one state to another, in the table's title**: `Context | Network (N) |
  Contingency (N-1) | Remedial action`, the one on view raised over its tab's
  accent. Pressing a state reads its table and brings its tab into view. The
  row last clicked stays marked, and in sight as each state opens; the view it
  was clicked in stays too. In a window of its own, the window's title names
  the state.
- **A row clicked again frames its element again** — in another state, after a
  pan, on an action's diagram still being drawn — where only another element
  used to move the view. Clicked on the Context tab, it is framed on the
  network state opened next as well.
- **The element inspected is outlined in blue**, in every state and whatever it
  was picked from — a row, a name in the sidebar or on a card, a voltage
  level's disk, the Inspect field — until the field reads something else
  (*Unzoom* empties it). It used to be faded instead: pypowsybl's own styles
  name a `.nad-highlight` at 20 % opacity, the class the app gave it.
- **Injections**, a second view beside *Flows*: every production, battery,
  load and exchange, its MW before, after and their change, its status (*Lost*,
  *Back in service*, *Disconnected*, *Off voltage*), its set point, Pmin / Pmax
  and share of Pmax, its type in the Context map's colours (`≈` when estimated
  from the matched power plants), its substation, voltage, region and country.
  One click keeps the production, the consumption or the exchanges, and the
  toolbar sums them up: `production 67,582 → 66,282 MW · consumption 69,415 MW`.
- **Context**: the situation's injections, whose totals are the map's, and its
  **Consigned lines** — the 400 / 225 kV circuits it takes out, with their
  voltage, ends, rating (MVA, A) and the circuits left between the same two
  substations. A row frames its element on the map and marks it in blue, named
  by a card, until its ✕.
- **Everything the Table had, in each view**: a filter under each header, end
  filters on either end, cross-border only, sort, CSV, its own window. A row
  shows its element on the tab's diagram (an injection: its voltage level), a
  substation opens its single-line diagram in that state. The filters stay
  from one state to the next, so N, N-1 and an action read through the same
  look at the grid.
- `POST /api/state-table` replaces `/api/action-branch-table`, and the
  `state_table_*` log events the `branch_table_*` ones. The N state's load-flow
  outcome is kept like the contingencies' (its table says when it did not
  converge). See `docs/features/state-tables.md`.

### Features — the reconnection loop of a null-flow line, on a click

A null-flow path carries no report until its open line is reconnected, so
the overflow graph draws it at its width floor, like every other
zero-report line: on a full-France case (overload on `CHAV5L42MERLA`), the
corridor that reconnecting `CHAV5L41HERBI` turns into a loop was there,
hairline-thin, among 22 others. expertop4grid 0.3.6 (ainetus/ExpertOp4Grid#84)
tags each line of such a path with the open lines whose reconnection makes
it a loop (`reconnection_loops`).

- **Geo view**: `/api/overflow-graph` lists `reconnection_loops` on each
  line. A click on a line carrying it (a 14 px transparent stroke over it)
  lights the loop — a dashed open line its own, any other line every loop
  it is on — whatever the layers and the report threshold, and dims the
  rest; a chip names it, with **✕ Show all**. Show all, Esc, the line
  again or a click on empty space let it go. Logged as
  `overflow_loop_selected` / `overflow_loop_cleared`.
- **Hierarchical view** (the viewer's own click, from 0.3.6): the selection
  chip and *Clear selection* follow a selected loop, the line clicked again
  lets it go, and the hint offers the click when the graph has such lines.
  Any selection now wins over *Dim reports under N MW*, and a folded
  passive chain follows it (lit with one of its lines, dimmed otherwise).
- Line widths are unchanged. Graphs drawn before 0.3.6 carry no tag:
  nothing to click, nothing else changes.

### Performance — the overflow graph takes 3 to 7 times less time

- **The *Overflow analysis* stage of Analyze & Suggest**: 8.6 → 1.4 s for the
  first graph of a study on the European 220-400 kV grid, 6.1 → 1.25 s for the
  next ones; 1.9 → 0.4 s and 1.4 → 0.35 s on France 225/400 kV. Nearly all of it
  comes from `expert_op4grid_recommender` and ExpertOp4Grid 0.3.6.post1, which
  did the same work twice, or on every branch of the grid when fewer than 150
  are drawn. Same graphs, same suggestions.
- **No contingency freezes the backend for half an hour any more**: the overflow
  graph of `way_178441344-400`, on the 380/400 kV grid, took 34 minutes, during
  which the backend answered nothing. Its complete analysis now takes 10 to 14 s.
- **A study always gives the same graph**: on the RTE grids (France THT), of two
  equally short paths the one drawn depended on the process, and with it, at
  times, the suggestions.
- **The study is kept out of the way of Python's garbage collector**
  (`services/study_gc.py`), which walked its several hundred thousand objects at
  every full collection: 0.5 to 0.7 s less per complete analysis on the two large
  grids.
- See `docs/performance/overflow-graph-step-audit-2026-12.md`; its benchmark is
  `benchmarks/bench_overflow_graph.py`.

### Fixes — Combine Actions fills its window

- The Computed Pairs table and the Explore Pairs list take the window's
  whole height (they stopped at 500 / 350 px: half of a window of its own
  stayed empty). A short window keeps a few rows in sight and scrolls the
  rest.

### Features — the table windows open beside the app, or over the whole visualisation

- **Beside the app**: the action card's Table, Manual Selection (once the
  analysis has scored actions) and Combine Actions open in a window of their
  own — in the part of the app's screen its window leaves free (a large
  screen, the app not maximised), else filling another screen when there is
  one (the browser asks once to let the app place windows on the screens).
  New setting *Tables beside the app* (on by default).
- **Else over the whole network visualisation**: floating, non-modal, at
  the visualisation's full height under the tab bar; moved, resized, sent
  to their own window and back alike (`FloatingWindow`). Manual Selection
  and Combine lose their backdrop: the diagrams stay in use beside them.
- The diagrams' zoom keeps clear of every floating table window; the one
  touched last — or the SLD — comes in front. See
  `docs/features/table-windows.md`.

### Features — the action card's Table: every branch, before and after the action

- **Table**, in each action card's rail (the ranked-bars pictogram before the
  star and the cross — the outcome summary stays in one piece), opens every
  branch of the network with its active flow and its loading in N-1 and
  after the action, and their changes — the largest loading changes first,
  whatever their sign (`POST /api/state-table`).
- **A floating panel, the network in sight**: no backdrop, the diagrams and
  the feed stay live behind it; moved by its title bar, resized from its
  corner, or moved into **a window of its own** (another screen) and back.
- **It follows the cards**: opening it views its card; while open it shows
  the action of the card on view (the last rows dimmed until the new ones
  arrive). Only the operator closes it — or its action leaving the feed.
- **A row zooms the action's diagram on its branch** — the card's own link
  to its most loaded lines — and the table stays open, the row marked. While
  the table floats, the zoom frames the branch in the part of the diagram
  left in sight, not under the panel.
- **A substation opens its SLD on the Action tab**: its name in the End 1 /
  End 2 columns is a link to the single-line diagram after the action. The
  SLD comes in front of the table; a click on the table brings it back.
- **Every kind of branch**: lines, transformers, phase shifters, 3-winding
  transformers, tie lines, boundary (dangling) lines and HVDC lines, with a
  *Type* column and its filter (the RTE7000 grids' 35 boundary lines and a
  real RTE snapshot's 6 HVDC lines were missing).
- **How many rows**: `11 of 1,990 branches` above the table, tinted once
  filtered, with the rows shown by kind (`9 lines · 2 transformers`).
- **Where each branch is**: both ends' substation, voltage, RTE region and
  country, in their own columns — the Context tab's zoning (regions only on
  the region mesh, countries only on a multi-country grid).
- **Each column filtered right under its header**: text under *Branch* and
  each end's *Substation*, a compact value picker under *Type*, *kV*,
  *Region* and *Ctry*, a threshold under each figure (`50` either way, `+5`
  rises, `-5` drops, `<20` below). *End filters match either end* (end 1 /
  end 2 is only the branch's orientation) and *Cross-border only* in the
  toolbar. The filters carry over from one action's table to the next.
- **Readable at scale**: flows with their direction (→ / ←, `⇄` reversed),
  loadings tinted by severity, changes with a data bar, a state chip
  (*opened*, *closed*, *open one end*, *contingency*); only the rows in sight
  are drawn, so a European grid scrolls like a regional one. **Export CSV**
  saves the rows shown. See `docs/features/state-tables.md`.

### Fixes — no two lines read alike

- **Every line and transformer has a name of its own.** PyPSA cuts an RTE
  line at its taps into stretches that all keep the line's name. On
  fr225_400, 130 names were shared by 300 branches: the `BATZEL61REICH`
  contingency read `Overloads: BATZEL61MARL6 (61.0% → 100.8%),
  BATZEL61MARL6 (43.9% → 106.7%)`, one line listed twice to the eye. It now
  reads `BATZEL61MARL6 côté MARLENHEIM`, `BATZEL61MARL6 côté BATZENDORF`.
- **Told apart by what differs, in this order.** Their voltage first (`Liaison
  400 kV Chooz B - Lonny 225kV` / `… 400kV`), then where each lies: its side of
  the tap (`côté MARLENHEIM`), between two taps (`entre piquages`), between two
  substations (`entre PERTAIN et TRANSLOY (LE)`). Branches nothing else
  separates are numbered in id order (`CHEVAL72WARAN (1)` / `(2)`), as a
  corridor's stretches already were. A number is the last resort because it
  does not say which branch is which.
- **One rule for every view.** The contingency list, the sidebar overloads,
  the action cards, the Context tab, the interaction log and the switch names
  of a manual action all read `equipment_names.branch_names`. An SLD feeder
  whose far end has no name reads by that name too, no longer by an operator
  name two branches share. The fr400, eur380_400 and eur220_225_380_400 grids
  have no two alike any more. The RTE grids carry no branch names and are
  unchanged.
- Details: [`docs/features/sld-diagram-feeder-labels.md`](docs/features/sld-diagram-feeder-labels.md)
  § 4, "Line / transformer that carries another one's name".
### Fixes — the islanded-pocket notice names what it describes

- **The notice reads names, not ids.** When a contingency islands a radial
  pocket, the notice above the feed (*⚠ Islanded radial pocket — injection
  actions only*) printed the recommender's raw ids. On fr225_400,
  `BATZEL61REICH` read *Disconnecting the overloaded line
  relation_9259308_c-225 … fed from VL_virtual_relation_9259308_b_1-225.
  Pocket: VL_way_136015463-225, VL_way_146402374-225, …*. The line, the
  voltage level feeding the pocket and the pocket's voltage levels now read
  by their display names (*Piquage BATZENDORF / DETTWILLER / MARLENHEIM
  225kV*, *BATZENDORF 225kV*, …). Each id stays on hover, and the voltage
  levels past the first six are named in the *+N more* tooltip
  (`AntennaNotice`, `displayName` from App).
- Details: [`docs/features/action-card.md`](docs/features/action-card.md)
  § "Where the names come from".

### Features — action card: loadings before → after the action

- **The viewing card reads each loading N-1 → after the action**:
  `85.2% → 97.1%  LINE_A` for the most loaded line and, of the constraints
  the contingency had (those left out of the analysis included), the one
  still the most loaded after the action. The hover text gives both rates
  and the change in points.
- **Resolved pill** (`✓ 1/2`): how many of the constraints the action
  resolves; on hover, each of the others before → after. On the viewing card
  (with several constraints) and in Compare Actions.
- **Compare Actions**: the contingency overload is picked among every
  constraint, a *Resolved* column, and an *Overloads left* column (the lines
  still overloaded after the action, their list on hover).
- **New constraints under the most loaded line**: the other lines the action
  overloads that the contingency did not, each before → after (warning
  pictogram). When it creates none, the most loaded line stands alone.
- **No words added — a pictogram in front of the figure, its meaning on
  hover**: a rising trend for the **largest rise** (of the lines the action
  leaves at or above 80 %, the one it loads the most), a falling trend for
  the **largest drop** (of the lines at or above 80 % in N-1 and still in
  service, the one it relieves the most). A rise / drop whose line no row
  shows gets a row of its own, led by its trend. The max row's *still the
  most loaded* words become the overloads' peak-line pictogram; of several
  overloads, the one that was the most loaded is told on hovering its figure.
- **The sidebar summary's overloads read the same way**, before → after the
  contingency: `MANDAL71WARAN (78.0% → 105.2%)` (the N rate was on hover only).
- Backend: every action — suggestion or manual simulation — carries
  `loading_evolution` (`compute_loading_evolution`: the rise / drop over the
  lines of the max loading, and every N-1 overload of step 1 — step 2 keeps
  the whole list as `lines_overloaded_names_all`), saved and restored with
  the session. At rest the card is
  unchanged.
- Details: [`docs/features/action-card.md`](docs/features/action-card.md)
  § "Layout", item 4.

### Fixes — one card for an action the operator and the model both chose; pins named as cards

- **A suggestion that repeats the operator's action under another id is no
  longer listed again.** Opening MANDARINS 400kV's coupling breaker in the SLD
  (`user_topo_…`) and the catalogue's `open_coupler_VL_way_1271288345-400` are
  one manoeuvre: the Suggested list showed it a second time (#1), with its own
  pin. The two are now compared on what they do (`action_topology`: the
  switches and setpoints, not the bus moves that follow from them —
  `utils/actionTwins.ts`); the suggestion gets no card nor pin, and the
  operator's card stands for both. Derived, never stored: either order, and
  after a session reload.
- **Said where the eye is.** Under *Suggestions produced by …*: *1 suggestion
  already simulated by you, not repeated: Coupling - MANDARINS 400kV*. On the
  operator's card, under its source: *also suggested by Expert system*. The
  *Also recommended by the recent analysis* hint over Selected Actions now
  fires for such a twin too, and names the actions instead of listing ids.
- **+ Manual Selection keeps the action's topology** (and its half-open /
  switched-branch details) on the card, as the SLD path already did.
- **The action pins read by the card's title**, on the N-1 network, the
  Overflow Geo view and the hierarchical overflow graph: `Coupling - MANDARINS
  400kV — … — max loading 70.0% on P.ORGL61RQROU` instead of
  `user_topo_VL_way_1271288345-400_1797523196224` (the hierarchical overlay
  showed the bare id). The description's ids and the max-loading line are
  named too; a pin not simulated yet is named from its id
  (`actionLabels.pinTitles`).
- Details: [`docs/features/action-card.md`](docs/features/action-card.md)
  § "One card for an action the operator and the model both chose".

### Features — Game Mode: each game's interaction log stored on the server

- **📼 Record this session**, a Start-screen option, **off by default**;
  the **France 2025** set imposes it (checked and locked, "set by this
  mode"). `game_session_started` logs it (`record_session`).
- **One record per recorded game, the latest version kept.** At each **Next study →**
  (or timer out) the game's interaction log — every study played so far — is
  stored with its Codabench session log; the results screen stores the final
  version (`status`: `completed`, `terminated` or `finished_early`). Nothing is
  stored before the first study is committed; a game abandoned later keeps the
  version of its last commit. A last solution-base answer arriving after the
  end saves the final version once more with it.
- **Backend** — `POST /api/game/session-record` → new
  `services/game_sessions.py`: `<root>/game_sessions/<player>/<session>__<id>.json`
  beside the shared solution base on the persistent root (the HuggingFace
  bucket / volume at `/data`, `COSTUDY4GRID_DATA_DIR`; override
  `COSTUDY4GRID_GAME_SESSIONS_DIR`). Atomic rewrite; an older `version` never
  overwrites a newer one; UUID session ids, 16 MB cap; served by the
  multi-player gateway itself. The writable-mount probe of the solution base is
  shared (`game_solutions.writable_dir`). OpenAPI snapshot regenerated.
- Details: [`docs/features/game-mode-codabench.md`](docs/features/game-mode-codabench.md)
  § "Session records".

### Features — more suggestions from the Compare Actions table

- **Show N more / Show all in the table.** While the feed's progressive
  reveal still hides suggestions, the Compare Actions table's footer carries
  the feed's own bar (*N of M suggestions shown*) beside *Close*: the
  suggestions it reveals join the table, sorted in, without going back to the
  feed. Same controls and log events (`suggestions_show_more` /
  `suggestions_show_all`) as under the Suggested list.
- **The star and the cross alone.** The Decision column draws the card's
  pictograms without their *Select* / *Reject* text; each keeps its tooltip
  as its accessible name, and the decision taken shows tinted, the star
  filled.
- **Each opening starts sorted by max loading**, lowest first: a sort picked
  during one look no longer carries over to the next.
- Details: [`docs/features/action-card.md`](docs/features/action-card.md)
  § "Compare Actions".

### Features — the constraint in brick orange, apart from the flows that grow

- **Overloads are haloed in a brick orange** (`--signal-overload`,
  `#d65616`, was `#ff8c00`): on the N-1 and Remedial action diagrams and
  SLDs, the Overflow Analysis & Actions tab's Geo view and hierarchical
  graph, the Context map and the N-1 tab's glow. The former orange stood a
  hair from the Impacts orange of the lines whose flow grows — the overflow
  graph's *Positive* reports — so an overload read like one more of them.
  The brick sits between that orange and the red of the 400 kV lines, apart
  from both. In the overflow graph the overloaded line stays black (it is
  cut for the computation), now in the dark theme too, which drew it red:
  its halo, denser (0.85) so the brick reads as such, keeps it in sight on
  the dark canvas.
- **SLD Impacts**: a feeder whose flow grows takes the NAD's Impacts orange;
  it took the overload colour, so an overloaded feeder read orange on orange.
- **Legend**: *Constrained path* is keyed black and blue, the colours of its
  lines — the overload and the negative reports — in the Geo view's panel
  and in the hierarchical view's sidebar, whose *Overloads* is keyed black
  within the brick orange, as in the Geo view.
### Features — the overflow graph's reports on the N-1 SLD

- **An *Overflow graph* switch in the SLD header, on N-1.** Once the analysis
  has an overflow graph, the N-1 sub-tab — the state the operator edits and
  acts from — can read it: each branch feeder shows its line's report, the
  flow it takes over (`+16`) or sheds (`-25`) when the lines the graph cut are
  cut, in the graph's colours (orange, blue, the cut overloads dark, the
  antennas gold); a feeder the graph leaves out reads a grey dash. A mode of
  its own: *MW | Loading %* and *Flows | Impacts* are greyed while it is on.
  An SLD opened from the overflow graph opens on N-1 in this mode, as the
  graph reads; one opened from another tab, in that tab's values. Off at each
  study, logged as `sld_overflow_graph_toggled`. It replaces the
  SLD's *OVERFLOW* sub-tab (the state once the cut lines are cut), tried
  first: the N-1 state is the one the operator edits and acts from.

### Features — select or reject from the Compare Actions table

- **A Decision column** ends each row of the Compare Actions table: **Select**
  and **Reject**, the card's star and cross through the same handlers — the
  operator decides with every result in sight. The decision taken shows
  pressed (*★ Selected*, *✕ Rejected*) and inert, the other button changes it
  (a selected action rejected leaves the selection, a rejected one selected
  joins it); a suggestion has neither pressed. The card moves in the feed
  behind, the row keeps its place with its new decision, and a suggestion
  decided makes room for the next one, as in the feed. It replaces the
  *Selected* / *Suggested* / *Rejected* chip, which said the same.
- **Toasts above the modals.** `NotificationHost` sat at z-index 1000, under
  every modal's backdrop (3000–10000): a refusal raised from one — Game Mode's
  action cap on a *Select* in the table — could not be read. It now sits at
  10100.
- Logged as the card's own `action_favorited` / `action_rejected` /
  `action_favorite_blocked`. Details:
  [`docs/features/action-card.md`](docs/features/action-card.md) § "Compare
  Actions".

### Features — the SLD keeps its values while maneuvers are staged

- **The flow values stay, in the active view, until *Simulate action*.**
  Staging a breaker in the SLD re-draws it as the target-topology preview,
  which greyed every value — the operator lost the flows, impacts and
  loadings steering the next maneuvers at the first one. The preview now
  reads like the SLD it replaces: Flows or Impacts, MW or Loading %, the
  feeder hover too — the values of the state before the maneuvers (no load
  flow runs before the simulation), which the edit panel recalls (*Values as
  before these maneuvers — simulate to update them*). A staged switch keeps
  its dashed outline over the view's colours.

### Features — an SLD opens in the detached window it is opened from

- **A single-line diagram opened from a detached tab's window shows in that
  window** — a double-click on a voltage level or an action pin, the 📄 SLD
  button, an overflow-graph node: it opens there, under the window's
  *Reattach* header, on that tab's sub-tab (a double-click in a detached N-1
  window used to open the sub-tab of the main window's tab), in that
  window's Flows / Impacts and MW / Loading % — its switches are that
  window's toggles. A feeder-name jump and a simulated SLD edit keep it
  there; it comes back to the main window with the tab (reattached or
  closed). An action card or a Game Mode lever still opens it in the main
  window.
- **The setting** *Single-line diagrams in the detached window they are
  opened from* (Settings → Configurations, `sld_in_detached_window` in the
  user config, **on** by default): untick it to see every SLD in the main
  window.
- Copying an id (the SLD title's, a card's) works in a detached window: it
  uses that window's clipboard.
- Interaction log: `sld_overlay_opened` gains `from_tab` and `window`; the
  SLD's `view_mode_changed` / `flow_metric_changed` carry `window`;
  `view_state` records `sld_in_detached_window`. Details:
  [`docs/features/detachable-viz-tabs.md`](docs/features/detachable-viz-tabs.md)
  § "SLD in the detached window it is opened from".

### Changes — the Context tab's zoom and legend where the diagrams keep theirs

- **The zoom row moves bottom-left, the legend bottom-right**, as on the
  network diagrams and the Overflow Geo view. The legend keeps clear of the
  kV filter strip, which used to cover the Context tab's reset button.
- **One zoom row for every map**: `+` / `🔍 Unzoom` / `-`, a new
  `ZoomControls` component the network tabs, the Overflow Geo view and the
  Context tab share. The Context tab's small `+ − ⟲` squares go; its zoom
  steps and its `context_view_changed` gestures (`zoom_in`, `zoom_out`,
  `reset`) stay the same. Details:
  [`docs/features/context-tab.md`](docs/features/context-tab.md).

### Features — Compare Actions: the action results in one table

- **Compare**, on the right of the *Remedial Actions* title, opens a table of
  the actions the feed lists (selected, the suggestions revealed so far,
  rejected): for each, its name, the loading of the line the contingency
  overloaded that is still the most loaded after it, that line, the max
  loading after it, and the line that carries it — the two figures of its
  card, in the card's colours, with a *Selected* / *Suggested* / *Rejected*
  chip. It opens sorted by max loading, lowest first (the feed's order); a
  click on either *Loading* header sorts by it, a second one flips it. The
  N-1 loading of the overloaded line shows on hover, and a line the action
  leaves open at one end says so. Greyed out while the feed lists no action.
- **+ Manual Selection and ++ Combine move to the right of *Selected
  Actions*** — the two ways to add an action, next to where it lands; the
  Manual Selection dropdown now opens under that header. In a narrow sidebar
  the title takes two lines first, the buttons drop under it last.
- New interaction-log events `compare_modal_opened` (`n_actions`),
  `compare_modal_sorted` (`column`, `direction`) and `compare_modal_closed`.
  Details: [`docs/features/action-card.md`](docs/features/action-card.md)
  § "Compare Actions".

### Fixes — the Compare table keeps its loadings and line names whole

- **At 1600 px the *Loading* headers read "Loadin / g" and the line names
  broke mid-word** ("MANDAL71WAR / AN"). The shared `.action-table` rule lets
  a cell break anywhere — for the long ids of the Combine tables — so those
  columns were one character wide at their narrowest, and the table squeezed
  them while the action names took the room. The Compare table now keeps its
  headers, loadings and line ids whole; the action names wrap at their
  spaces.

### Fixes — readable voltage-level names on a large grid, and a click on the overflow graph's names

- **The voltage-level names read at any zoom.** On a grid of 500 voltage
  levels or more, pypowsybl draws a name as big as its disk, in user units: a
  ~4 px speck at the zoom where a region is in view, beside flow values that
  read at any zoom. The Network, Contingency and Remedial action tabs now name
  the voltage levels in CSS px (`VlLabelLayer`, as `BranchLabelLayer` does for
  the flows): 11 px under each disk, laid out when the view settles, by rank —
  the ends of the contingency and of the overloaded lines first, in bold, then
  by voltage, then by number of branches — a name that would overlap one already
  placed left out (zoom in to read it), at most 600. A press on a name still
  pans and the wheel still zooms (the layer takes no pointer events); a click
  opens the SLD, as a name box did; the name under the pointer is underlined.
  pypowsybl's own names and their connectors are hidden meanwhile (so the canvas
  gesture proxy draws no name on such a grid: the names are hidden during a pan
  or zoom, as the flow values are, and come back when the view settles); a
  smaller grid keeps them. Laying out 3 635 voltage levels of the European grid takes 3–9 ms.
  Details: [`docs/features/vl-name-labels.md`](docs/features/vl-name-labels.md).
- **No pointer cursor over a name, on purpose.** The cursor is inherited:
  flipping it on the diagram container restyled its whole subtree — ~85 ms per
  flip on the European grid (104 000 SVG nodes), measured — where a class on
  the one hovered name costs under 0.5 ms.
- **Overflow Geo view: click a name → its SLD.** The overflow graph's layer let
  every pointer event through to the dimmed NAD, so a click on one of its
  names did nothing. Its ring, diamond and name now take the pointer (the lines
  still let it through): the name opens the voltage level's SLD on one click, the
  ring answers like a disk (click zooms on it, double-click opens the SLD); a
  node dimmed by the layers panel stays inert, and no branch tooltip shows over
  a node.

### Documentation — a printable getting-started guide

- **`docs/user-guide/`**: a 21-page A4-landscape guide, in French
  (`Guide_prise_en_main_Co-Study4Grid.pdf`) and English
  (`Co-Study4Grid_Getting_Started_Guide.pdf`). An overview of the screen
  numbers 14 steps, each detailed on its own page, in five phases: get to
  grips with the situation and its context, diagnose, propose your own
  remedial actions first (catalogue, SLD manoeuvre, power editor), call on
  AI assistance — a page on reading the overflow graph, the scores against
  the influences it shows, the suggestions compared with yours — and decide.
  Annexes give the colours, the action-type pictograms, the gestures and a
  glossary. One real case runs through it (fr225_400, 1 July 2025 11:00,
  loss of ATTAQL72MANDA).
- The screenshots are scripted through the Chrome DevTools protocol
  (`capture/run_all.sh`) and the pages generated (`build.py`, one layout for
  both languages), so the guide can be regenerated after a UI change; see
  `docs/user-guide/README.md`. PDFs are tracked with Git LFS (`*.pdf`).
- The root README points to it first: a line under the demo link, and a
  *Getting-started guide* section, with a preview, at the top of the
  table of contents.

### Fixes — an action simulated before the analysis keeps its SLD

- **The SLD's ACTION sub-tab of a first guess** — an action simulated
  before *Analyze & Suggest*, an SLD manoeuvre for instance — failed after
  the analysis with *Action 'user_topo_…' not found in last analysis
  result*. Step 2 replaced the backend's record of the simulated actions,
  where the variant diagrams read them, while the action feed keeps them;
  the network view only showed through the frontend's cached diagram, or
  its re-simulation fallback. Step 2 now keeps the actions already
  simulated on its contingency that it does not simulate again — first
  guesses, and the suggestions of an earlier run the operator starred —
  each recording the contingency it was simulated on: those of another
  contingency still go, and an action the analysis simulates again takes
  its new state. Their network view no longer needs that cache or a
  re-simulation either: the backend patches it.
- Tests: `test_step2_keeps_earlier_simulations.py`.
### Fixes — the substation answers over its whole disk, and a shaky double-click still opens the SLD

- **The flow arrows no longer mask the disk.** The disks are the first thing
  pypowsybl writes in the NAD, so the arrows, the branch lines and the label
  connectors are painted over them — on a large grid the arrows of all the
  lines arriving at a substation pile up on its disk. They took the pointer
  cursor, the hover and the click from the part of the disk they cover, and
  the branch tooltip answered there instead of the voltage level. They now
  take no pointer events: the pointer is on the disk wherever it is, whatever
  is drawn over it (a static `pointer-events: none`; the tooltip still finds
  a branch by geometry, away from the disks).
- **A double-click whose first click drifts opens the SLD.** In the canvas
  pan/zoom mode a press started the gesture at the first pixel of travel, and
  while it ran (the settle is 400 ms) a press on a substation was ignored: a
  double-click whose first click drifted a pixel — the usual case on a
  trackpad — did nothing, not even the select. A press now starts no gesture
  before it has travelled `CLICK_SLOP_PX` (6 px, the limit `vlInteractions`
  already took for a click); the drag keeps the whole travel since the press.
- **The paint-stack fallback of a detached tab** reads its own window's
  `document` (it read the main one, blind to the popup's coordinates).
- **pypowsybl 1.15 labels.** 1.15 puts each VL name box in a `foreignObject`
  of its own and numbers that, not the box: the virtual buses' labels (191 on
  fr225_400) stayed on the diagram, connector gone, and the display names
  (`Poste près de …`) were not written. Both shapes are found now. Clicking a
  name box opened the SLD with both and still does.

### Features — the overflow analysis's state, as a card

- **A card for the overflow analysis.** The overflow graph is the change of
  the flows when the lines it cuts — the overloads kept for it, then the
  extra lines to cut — are disconnected from the N-1 state. Step 2 now
  simulates that disconnection and adds it to the suggestions, a card like
  the others: `disco_<line>` (joined by `+` when it cuts several), its
  description starting with *Overflow analysis:*, its source *Overflow
  analysis*. It sorts with the others by max loading — usually low, since
  cutting the overloads moves their flow onto other lines — and can be
  starred, combined or edited like any card, and the session saves it with
  them. None without an overflow graph or in antenna mode; a failed
  simulation leaves the suggestions as they were.
- The Combine Actions modal keeps that card out of its computed pairs, and
  the action-type filter now reads every part of a combined action (by its
  id when it has no card), not just the first two.

### Features — the Context map opens on the overview; the legend picks the units by type and load

- **The map opens on the overview** — the zones' pies, consumption rings and
  transfers — with **no nuclear plant or production site drawn**: they are the
  second level of detail, which the operator opens from the legend. A new
  study starts on the overview again.
- **The legend's colour key shows the units** — the nuclear plants and the
  production sites. **Click** a type to show its units (its chip fills in)
  and click again to hide them; **double-click** a type to show it **alone**
  (on the one already alone, every type comes back); **Select all** /
  **Unselect all** above the key do it for every type — *Unselect all* is back
  to the overview. Until a type is shown, a line says *Click a type to show
  its sites*. The gestures are the action rings' — telling a click from a
  double-click moved into a shared hook, `useClickOrDoubleClick` — so a click
  acts one double-click window (220 ms) later.
- **A slider on the load, on the fill ramp itself.** Once units are drawn,
  the amber-to-red ramp the dots are filled with carries a slider,
  *Load ≥ N %* (0–100, by 5), that draws only the sites — nuclear plants
  included — whose output reaches that share of their capacity, to look at
  what is loaded most in the situation rather than every site; the ramp is
  greyed up to the thumb and a count says *31 of 76 sites*. A site's load is
  its output over its capacity, as the hover card now says. A capacity that
  is missing, or short of the output (*at least* in the card), counts as the
  output, so the load is a ceiling and the slider never drops a site that
  really reaches the level.
- **A fine, pastel outline.** The outline of a production site, nuclear
  plants included, is now 1 pt wide (1.8 before) and a pastel of its type's
  colour, over a soft translucent casing in the sea's colour (3.4 pt, dark and
  opaque before): the dots' fill — how loaded the site is — is what stands out,
  the outline only frames it.
- Only a type with units on the map is a row to click (*Nuclear* when there
  are plants, each type with a site from the threshold); a type seen on the
  pies only keeps its plain row. A row keeps its place whatever its state:
  it is also the pies' colour key. The pies, consumption rings and transfers
  are the zones' balance and are left alone. A row's tooltip says what it
  shows (`18 plants`, `8 sites ≥ 200 MW`). A map whose generation types are
  not given has no row to click: its units are all drawn, the slider applies.
- **A leaner legend**: the *Nuclear units* and *Production sites ≥ N MW*
  boxes — their count, *ring: type colour · dots: units* and a second copy of
  the fill scale — give way to the key's rows and **one** reference for the
  dots' fill (output / Pmax, hollow when stopped), which comes with the units.
  When the drawing is bounded, a line says *Largest N of M sites ≥ …*.
- Logged as `context_filter_changed` (`kind`: `toggle` / `solo` /
  `select_all` / `unselect_all` / `min_load`; `shown`, the types shown, and
  `min_load`, the slider in %, once the gesture is done — a drag of the slider
  is one entry, 400 ms after its last move); `context_layer_toggled` no
  longer carries `layer: 'nuclear'` / `'sites'`.
- Tests: `ContextMapView` (the overview, the gestures, the key, the slider,
  the outline, the log), `contextMapGeometry` (`siteLoad`, `drawnUnits`, the
  pure parts of the filter, `pastelColor`), `useClickOrDoubleClick`;
  `ActionFilterRings` runs on the same hook, its tests unchanged.

### Fixes — back to the whole overflow graph after selecting a node

- **A click on empty space brings the whole hierarchical graph back** after
  a node was selected, and so does a second click on the selected node.
  Graphviz covers the graph with a background shape, so the viewer's own
  "click the background" never fired, and Esc only worked while the graph
  had the focus.
- While a node is selected, a chip on the graph names it with a **✕ Show
  all** button, and the sidebar's *Selection* section has a **Clear
  selection** one.
- A drag is a pan, not a click: it no longer selects the node it starts on,
  clears the selection or opens a pin (`overflow_selection.py`).

### Fixes — an unticked overflow layer takes its lines off, whatever else holds them

- **Unticking Negative dims every negative line** of the overflow graph,
  those of the constrained path or a red loop too; unticking Positive, every
  positive one. The layers lit an element while any one of its layers was
  ticked, so a line also on a ticked structural path stayed lit. Now a line
  stays lit only while every layer it belongs to is ticked; a node while one
  of its lines does and its own node layers (hubs, production, consumption)
  are ticked; a node without a line by its layers, as a line.
- Both views: the Geo view of Overflow Analysis & Actions
  (`overflowGeo.ts` `dimmedByLayers`) and the hierarchical one, whose
  viewer's own rule the injected script overrides
  (`overflow_readability.py`).
- To look at one kind of line, untick the others: *Unselect all* then a
  single tick shows only what that layer alone holds.
### Features — the Contingency tab's action pins switch on as they appear

- **The moment there are pins** — an analysis, a first manual simulation,
  a session reload — the Contingency (N-1) tab shows them and its **Pins**
  switch is on, so you see them come and where they are. Turn it off when
  you like: it stays off until pins appear again (a new contingency's
  analysis) or the next study.
- The setting becomes *Action pins on the Contingency tab as they appear*,
  **on** by default (`contingency_pins_on_arrival` in the user config).
  It replaces `show_pins_on_contingency`, off by default, which every save
  wrote whether you had chosen it or not; a stored value of it is ignored.

### Features — the Context map draws the production sites of every type

- **Every production site of 200 MW or more is drawn as a nuclear plant
  is**: a ring of dots — one per unit, filled by output / Pmax, hollow when
  stopped — inside an outline, and the outline is a pastel of the colour of
  the site's **type** (wind, hydro, gas, solar… and nuclear, whose plants'
  outline was grey-blue and dashed), so the type reads from afar. A *site*
  is the generators of one type in one substation: a substation with gas and
  hydro gives two, side by side. On the region mesh only the home country's
  sites are drawn, as for nuclear. The legend's colour key shows them by
  type and a slider by load (see the entry above); the hover card gives the
  type, the units running, the output of the capacity and its load, where
  that capacity comes from and the units.
- **The threshold is yours**: Settings → Configurations → *Production sites
  on the Context map (MW)*, 200 by default, inclusive. Display-only
  (`context_site_min_mw` in the user config, never sent to `/api/config`):
  the map follows as you type — no study reload, only the sites are read
  again — and Close restores it.
- **Where the capacity comes from when Pmax is not given.** Per unit, in
  order: its Pmax when it is usable — above zero and under 9 000 MW: the
  non-binding 30 000 MW RTE gives the injections it models of the
  neighbouring countries (57 foreign units, measured set points, out of the
  slack) is no capacity, and a Pmax of 0 on a pump-only unit is a known zero;
  else, for an untyped synthetic generator (a
  PyPSA-EUR bundle, whose own Pmax says nothing of its plants), the
  installed capacity of the plants matched around it (`power_plants.json`:
  its wind, solar, hydro…); else what the unit produces now — a floor,
  flagged *at least* in the hover card, so such a site shows only once it
  produces. A unit no type tags is no site.
- On real data: the RTE grid of 28 Aug 2024 (Pmax given for wind and solar,
  24 and 17.5 GW) draws 58 sites from 200 MW — 24 hydro, 20 gas, 8 wind,
  5 storage, 1 solar — beside its 18 nuclear plants; the PyPSA France grid
  92, all from the plant database (37 wind); the European 14 Jan 2025 hour
  1 304 in 0.1 s.
- Code: `GET /api/context-map/sites?min_mw=` (apart from the map, so the
  threshold never rebuilds it; kept per threshold, the 2 000 largest sites at
  most — the legend says *Largest N of M sites*), `services/context_map/sites.py`, the
  snapshot's `units` table (every generator, connected or not — a stopped
  unit still counts in its site's capacity) and `PlantMatching.capacity`;
  frontend `ProductionSites` (the nuclear drawing, shared), `useContextMap`
  (`sites`, read at the first sight of a map, then once the threshold rests),
  `contextSiteMinMw` in `useSettings`.
- Tests: `test_context_map_sites.py` (capacity identification, threshold,
  placeholders, database, route), `ContextMapView`, `useContextMap`,
  `useSettings`, `SettingsModal`.

### Fixes — a line between two taps reads by its corridor, once

- **A line between two taps on one corridor no longer reads its place
  twice.** PyPSA puts taps (virtual buses) on its lines, and a tap reads by
  the real substations it ties (`Piquage Subestación Eléctrica Otero de
  Herreros / Subestación de Lastras del Pozo`). Two taps on one line tie the
  same substations, so the stretch between them read the same place at both
  ends, once with `(2)`. Two parallel circuits between those taps read
  alike, so the sidebar could not tell the contingency from the overload on
  its twin circuit. Such a stretch now reads by its corridor, once:
  `Tronçon Subestación de Lastras del Pozo — Subestación Eléctrica Otero de
  Herreros`. Several on one corridor (its successive stretches, or parallel
  circuits) are numbered in id order: `… (1)`, `… (2)`.
- The rule covers any line with no name of its own between two nameless
  buses that tie the same substations, in either order (`Piquage A / B —
  Piquage B / A`), and two unnamed substations near the same places. It is
  one function (`equipment_names.branch_names`), so the contingency list,
  the overloads, the Context tab and the interaction log read the same names
  and numbers. A line with a name of its own keeps it, and so does a grid
  without names (the RTE grid).
- On the European 380/400 kV grid, 83 lines read two alike ends and 122
  stretches now read by their corridor. On France 225/400 kV the figures
  are 10 and 17 (`Tronçon G.SOL`).
- Tests: `test_equipment_names.py`, `test_element_names.py`,
  `test_context_map.py`.
### Features — the action pins on the Contingency (N-1) tab too

- **The remedial-action pins can show on the Contingency tab**, over its
  network — not dimmed, it stays the contingency state view: the same pins
  as on Overflow Analysis & Actions' Geo view, with the same filters, feed
  badges, card on a click, SLD on a double-click and simulation of an
  un-simulated pin.
- **If you prefer**: Settings → Configurations → *Action pins on the
  Contingency tab* (off by default) shows them there.
- **A Pins switch**, under Values on the Contingency tab, shows or hides
  them once there are pins (an analysis, a manual simulation); it holds
  until the next study. Logged as `contingency_pins_toggled`; `view_state`
  records the setting.
- A simulation that lands while the Contingency tab shows its pins keeps
  you there and makes the Remedial action tab glow, as on Overflow Analysis
  & Actions.
- Code: the pin layer, its gestures and its card are shared by the Geo
  view and the Contingency tab (`useActionPinLayer`, `PinCardPopover`,
  `ContingencyActionPins`); the copies of the N-1 SVG (action-variant fast
  path, Geo view) drop its pins.

### Features — the hierarchical overflow graph without its evacuation antennas

- **Unticking Evacuation antennas removes them**, in the hierarchical
  overflow graph: their branches and the nodes they leave without a
  branch disappear (a branch or node also on a ticked constrained path or
  red loop stays), and the view fits what is left — its ⟲ too. Before,
  the layer was only dimmed and its nodes stayed fully drawn, keeping the
  view as wide. Ticking it again (or *Select all*) brings the whole graph
  back. The action pins on the hidden nodes and branches go with them.
- Code: `overflow_readability.py` (the antenna rule, the fit, and
  `expose_view_hook`, spliced into the viewer's script by
  `inject_overlay`: its pan / zoom box sits in a closure);
  `overflow_overlay.py` (pins skip what is hidden, redraw on
  `cs4g:graph-visibility`). Tests: `test_overflow_readability.py`,
  including a jsdom run of the injected script.

### Fixes — a scored injection gets its dashed pin

- **Show unsimulated now pins the scored redispatch, load shedding and
  curtailment candidates** on the voltage level the recommender scored them
  on (the score params' `substation`): their ids name a generator or a load,
  which the network diagram does not place, so their pins were dropped and
  they could not be simulated from the map. On fr225_400 with Belle-Épine –
  Domloup (`relation_8384686_g-225`), the remaining redispatch candidate now
  shows as a dashed pin; double-clicking it simulates it without leaving
  Overflow Analysis & Actions. Both views: the Geo map and the hierarchical
  graph's overlay.
- Tests: `svgUtils.test.ts`, `overflowPinPayload.test.ts`,
  `OverflowGeoView.test.tsx`.

### Fixes — a manoeuvre made in the SLD is highlighted on the action tab

- **The line a breaker cuts**: a manoeuvre staged in the SLD reaches the
  simulation as switches, which the network diagram does not draw, so the
  action tab highlighted nothing. `simulate_manual_action` now compares each
  line and transformer's ends with the N-1 state and returns the ones the
  action disconnected or reconnected (`switched_branches`); the action tab
  highlights them as it does a line opening.
- **The manoeuvred voltage level**: read off the action's id
  (`user_topo_<vl>_<timestamp>`), so a coupler opening highlights its
  substation as a coupling action from the catalogue does.
- Saved with the session. Tests: `test_switched_branches.py`,
  `svgUtils.test.ts`.
### Features — Overflow Analysis & Actions: the actions overview on the Geo map

- **The tabs follow the study's path**: Context | Network (N) | Contingency
  (N-1) | **Overflow Analysis & Actions** | **Remedial action**. The overflow
  tab moved before the Remedial action one and took its new name.
- **Overflow Analysis & Actions opens on its Geo view**, and that view is now
  the actions overview too: the N-1 network, dimmed, with the remedial
  actions pinned on it (on by default) and, once an analysis has built one,
  the overflow graph drawn over it. Everything the "Remedial action:
  overview" offered is there — the pin's card on a click, the simulation of
  an un-simulated pin on a double-click, combined-action pins, the shared
  filters (Show unsimulated / Combined only in the map's panel, with the pin
  counter and the feed badge's legend), the fit on the contingency, the
  overloads, the pins and the graph, crowded pins spread apart, the asset
  focus, the legend, the Tie of a detached tab. A double-click on a
  simulated pin opens its substation's post-action SLD, as on the
  hierarchical view. Hierarchical stays one click away.
- **Before any graph** — no analysis yet, or manual actions only — the tab
  is available as soon as the N-1 diagram is, showing the network and the
  pins, its panel reduced to them; while the analysis runs it says the
  graph is coming. **📊 Show prioritized actions** now opens this tab.
- **The Remedial action tab focuses on one action**: the selected action's
  network. Without one it says where to pick one, with a button back to the
  overview; the ✕ of the action's chip closes it and goes back there.
- **Simulating from Overflow Analysis & Actions keeps you there**: the new
  pin shows and the **Remedial action** tab glows, as the N-1 tab does,
  until you visit it. Clicking an action card (feed or pin card) still
  opens it on the Remedial action tab.
- **The Geo view has the `Values` switch**, under Geo | Hierarchical: off,
  the graph's reports go — a lighter map where they and the pins crowd —
  their colours, widths and hover stay. The same switch as the network
  tabs'.
- **MW / Loading % and Flows / Impacts from the SLD**: the SLD's header
  switches both — the network views' toggles, in the overlay, so both switch
  together. An SLD opened from Overflow Analysis & Actions, which has
  neither toggle, can read the loading and the Impacts too. `MW | Loading %`
  is on every sub-tab (Loading % reads on N), `Flows | Impacts` on N-1 and
  action. Logged as `flow_metric_changed` / `view_mode_changed` with
  `scope: 'sld'`.
- Interaction log: the overview's `overview_*` events keep their names and
  details, now emitted by the Geo view; a replay of an older log reads
  `diagram_tab_changed { tab: 'action' }` without a selected action as the
  Geo view (`'overflow'`). Session save / reload is unchanged (no tab is
  saved).
- Code: `VisualizationTabBar` (tab bar, extracted from `VisualizationPanel`),
  `OverflowGeoView` absorbing `ActionOverviewDiagram` (removed) through
  `useOverviewPins`, `usePinPopover` and `useOverflowGeoGraph`;
  `useDiagrams.actionAttention`; `useTiedTabsSync`'s `'overflow'` slot;
  `DEFAULT_OVERFLOW_LAYOUT = 'geo'`. The Layer-4 dim-rect invariant points at
  `utils/svg/dimmedNad.ts` again.
- Tests: `OverflowGeoView.pins.test.tsx` (the overview's suite, moved),
  `OverflowGeoView.test.tsx`, `VisualizationPanel.test.tsx`,
  `useDiagrams.test.ts`, `useTiedTabsSync.test.ts`,
  `useOverflowLayout.test.ts`, `useAnalysis.test.ts`,
  `uxConsistency.test.tsx`, `specConformance.test.ts`.

### Features — Manual Selection and Combine Actions read actions by name

- **Every action in the two modals reads by what it acts on, as its card
  title does**: `Coupling - MANDARINS 400kV` instead of
  `open_coupler_VL_way_1271288345-400`, `Exchange - with GB` instead of
  `load_shedding_X_GB_way_1271288345-400`, `Solar - WARANDE 400kV` instead of
  `curtail_G_way_85203486-400`. That covers the Manual Selection score tables
  and search results, the Computed Pairs columns and the Explore Pairs rows
  and selection chips. The raw id is the name's tooltip and sits behind a
  copy button. An action not simulated yet is named from its id (the element
  after the recommender's prefix, else the longest end of the id that is a
  known element), a simulated one from its details, as on its card. An
  action that names no element with a name of its own (a catalogue UUID, a
  grid without names) keeps its id.
- **The Manual Selection search also matches names**: the title, and the
  description with its ids named (now shown that way under each result, the
  raw text on hover). Searching by id still works, and so does
  *Simulate manual ID*.
- The lines of both modals already read by name (`MANDAL71WARAN` is that
  line's own name); they now give their id on hover, the Simulated Max ρ
  tooltip included.
- Sorting, the type / severity filters, the simulate and re-simulate buttons,
  the editable MW / tap columns, session save / reload and the interaction
  log are unchanged: they all keep working on ids.
- The card title and the tables share one rule: `utils/actionLabels`
  (`groupTitleTargets`, `actionTitle`, `actionIdTargets`) and the
  `ActionName` cell.
- Tests: `actionLabels.test.ts`, `ActionName.test.tsx`,
  `ActionSearchDropdown.test.tsx`, `ActionFeed.test.tsx`,
  `ComputedPairsTable.test.tsx`, `ExplorePairsTab.test.tsx`,
  `CombinedActionsModal.test.tsx`.

### Fixes — the exchanges of one country no longer share a name

- **An exchange load says where it lands when its country lands at several
  voltage levels.** A PyPSA real-hour situation adds one exchange where each
  country's cut border lines land, and names every one `Exchange with GB`.
  On the France 225/400 kV situations that is 26 loads under 6 names, so two
  shedding actions, their cards and their log entries read alike. Such a
  load now reads `Exchange with GB — MANDARINS 400kV` everywhere the name
  map reaches: the cards (`Exchange - with GB at MANDARINS 400kV`), the
  Manual Selection and Combine Actions tables, the SLD and the interaction
  log. An exchange alone of its name keeps it (`Exchange with CH`). The rule
  is general (`equipment_names.injection_names`): a name that injections of
  one kind carry at several voltage levels reads with each one's voltage
  level. The networks are unchanged, and grids without named injections
  (the RTE grid) read as before.
- Tests: `test_equipment_names.py`, `actionLabels.test.ts`.

### Overflow Analysis — Geo view drawn on the N-1 network diagram

- **Geo is the overflow graph over the NAD itself** — the map of the state
  tabs, not a second one. The server-side geo SVG transform moved graphviz's
  ellipses to geographic coordinates on their own scale; it is retired with
  `/api/regenerate-overflow-graph` (and its two quality-gate exemptions).
  The frontend (`OverflowGeoView`) now dims a copy of the N-1 diagram (as
  the Action overview does, `utils/svg/dimmedNad.ts`) and draws over it,
  from `GET /api/overflow-graph` (the graph as data):
  - each line **along its branch**, oriented along the flow, in the Impacts
    palette, width growing as the square root of the report (screen px),
    an arrow at mid-length;
  - the reports by `BranchLabelLayer` (`-48`, with its hover tooltip);
  - the overloaded line under the NAD's orange halo (black counts as the
    overload even without the flag), the constrained path on a dark casing;
  - each node ringed on its voltage-level disk (production coral,
    consumption blue), a hub in a diamond, its display name placed without
    overlap.
- **A React layers panel**: the recommender viewer's layers and rule,
  *Dim reports under N MW*, the action pins toggle with its *Show
  unsimulated* / *Combined only* filters.
- **As on the other tabs**: pan / zoom, hover name, click to zoom on a
  voltage level, double-click for its SLD. The action pins sit where the
  overview puts them and share the iframe's popover / SLD / simulate
  gestures.
- Switching Hierarchical ↔ Geo is a view change, without a server call
  and without needing a `grid_layout.json`.
- **Nodes named like everywhere else**: the served HTML labels each node by
  its display name (`Piquage GIEN / TABARDERIE 225kV`, not
  `virtual_way_86345552_1-225 225kV`), as a fallback when the relayout
  below cannot run (`services/overflow_labels.py`), and the search matches
  it.
- **Flow redispatch in the Impacts palette** in the hierarchical view too:
  positive orange, negative blue, on the edges and their legend swatches.
- Tests: `test_overflow_graph_api.py`, `overflowGeo.test.ts`,
  `overflowGeoRender.test.ts`, `dimmedNad.test.ts`,
  `OverflowGeoView.test.tsx`, `test_overflow_labels.py`, plus the toggle
  cases of `VisualizationPanel.test.tsx` / `useOverflowLayout.test.ts`.

### Overflow Analysis — a hierarchical graph that reads like the NAD

- **Laid out again with the app's codes** (`services/overflow_relayout.py`):
  the served hierarchical graph is rebuilt from the model the viewer embeds
  and run through `dot` again — nodes by display name (two lines when long,
  sized for it), the app's sans font, a thicker ring in the NAD's colour for
  the voltage, edge widths in the square root of the report (no more
  saturated 15 px strokes), reports as `+29 MW` / `-62 MW`. Cached once per
  file; the recommender's layout is served when `dot` is unavailable.
- **The constrained path is a straight backbone** (one `dot` group), and
  **an overload is one stroke under the NAD's orange halo** (a low-margin
  line under a yellow one) instead of three parallel 15 px strokes.
- **Readability controls in the viewer's sidebar**
  (`services/overflow_readability.py`): *Dim reports under N MW* (overloads
  stay), and *Fold passive chains* — runs of nodes with no production or
  consumption drawn as one line with a `+k` badge, a click unfolds. Report
  labels get an outline that reads across the strokes, in both themes.
- Tests: `test_overflow_relayout.py`, `test_overflow_relayout_dot.py`
  (graphviz lane), `test_overflow_readability.py`, plus a route case.

### Features — flow labels point the way the power runs

- **MW Flows: each value label carries a small pointer, along the branch, on
  the side the power runs to.** The middle label only shows a magnitude and
  pypowsybl's own arrows are specks at region zoom, so the direction was lost
  until the operator zoomed far in. The pointer stands out of the label's box
  (10 px, black — white in dark mode, `--color-flow-pointer` — with a
  surface-coloured edge): the pill
  and its text keep their size, so the labels stay as dense as before. An end
  label follows its own sign (positive leaves the node), the middle label the
  larger end; a value that reads `0`, and the Loading % / Impacts views (whose
  value is no flow), have none. The pointer counts in the collision grid.
- Tests: `branchLabels.test.ts` (headings, pointer geometry, footprint),
  `BranchLabelLayer.test.tsx`.

### Several Game Mode players on one HuggingFace Space

- **Each player gets their own backend process.** The Space used to hold one
  study for everyone: a second player's study load replaced the first
  player's network and analysis (reproduced by
  `scripts/game_mode/repro_two_player_interference.py`). The image now runs
  the multi-player gateway (`python -m expert_backend.gateway`). It gives
  every browser tab its own `expert_backend.main` process, fresh at each study
  load, so players can be on different networks and settings. A crash or
  out-of-memory kill ends one player's study, not the Space. Players are
  admitted while their grid's memory reservation fits: up to 8 on the French
  grids, 2 on the pan-European one on the free tier. Beyond that the study
  load answers `503 SERVER_FULL`, and the game shows it with Retry.
- **The start screen shows the seats left** for the selected set, re-read
  every 15 s.
- **A seat that ends mid-study reloads the study.** Ends happen on
  inactivity, a server restart or a worker out of memory. The game reloads
  the study with the time that was left (`game_study_started` logs
  `reload_reason: 'session_expired'`) and explains it in a banner. It notices
  from a `410` on any request, or from a heartbeat when the tab comes back
  into view.
- The frontend, built with `VITE_MULTI_SESSION=1`, sends every request under
  `/s/<session id>/` (a random UUID per page load), keeps its seat with a
  heartbeat and frees it when the tab closes. Local dev and the desktop app
  are unchanged.
- Each worker writes overflow graphs to its own folder
  (`COSTUDY4GRID_OVERFLOW_DIR`). The auto-generated `disco_*` action file is
  written atomically. The image sets `MALLOC_ARENA_MAX=2`, which cuts a
  process's memory growth from study to study by ~60 %.
- Tests:
  `test_gateway.py`, `test_gateway_failures.py`, `test_gateway_support.py`
  (99 % line coverage of the gateway package), `playerSession.test.ts`,
  `api.multiSession.test.ts`, `GameSeatsLine.test.tsx`,
  `useGameSession.test.ts`, `GameShell.test.tsx`.
- Docs: feature reference `docs/features/multi-player-space.md`; the design
  record and its measurements moved from `docs/proposals/` to
  `docs/architecture/multi-player-space-design.md`.

### Fixes — detaching a tab from the Hugging Face Space page

- **The Space page cannot detach a tab, and now says why.** It embeds the
  app in a frame from another site (`*.hf.space`) and sends
  `Cross-Origin-Opener-Policy: same-origin`: the browser then opens every
  window the frame asks for without an opener (`window.open` → `null`),
  whatever the site's popup permission. The app showed *Popup blocked by the
  browser…*. In another site's frame it no longer tries (no orphan blank
  window): the toast explains the frame and links to the app **in its own
  tab** (`utils/embedding.ts`; toasts can carry a link). The Game Mode config
  screen shows that link before the game starts, and the Space README opens
  on the direct `https://amarot-co-study4grid.hf.space` URL, where detaching
  works.
- Tests: `embedding.test.ts`, `useDetachedTabs.test.ts`,
  `NotificationHost.test.tsx`, `GameConfigScreen.test.tsx`.

### Fixes — a manual action always shows a card; the overload count tells every rate

- **A simulation the operator plays by hand is never hidden by the overview
  filter** (severity / max-loading): with the 150 % cap, an action that pushed a
  line to 165 % left no card, and the "hidden by the overview filter" hint
  counted it as a hidden suggestion — which also removed **Analyze & Suggest**.
  `actionPassesOverviewFilter` now lets `is_manual` actions through, for the
  feed, its hint and the pins alike.
- **Overload count on the action cards lists every rate.** The hover gave the
  loading of the worst line and the contingency's own overloads, but `—` for the
  lines the action *newly* overloads. The backend now sends
  `lines_overloaded_after_rho` (parallel to `lines_overloaded_after`, from the
  post-action observation, for suggestions and manual simulations), carried
  through the session save / reload.
- Tests: `svgUtils.test.ts`, `ActionFeed.test.tsx`, `ActionCard.test.tsx`,
  `overloadsAfter.test.ts`; backend `test_analysis_helpers.py`,
  `test_simulation_helpers.py`, `test_recommender_non_convergence.py`.

### Fixes and options — kV filter labels, first guess, overload count

- **kV filter**: a branch the filter hides no longer keeps its value labels
  (or its hover tooltip). `BranchLabelLayer` follows the same rule as the
  diagram (`utils/voltageFilter.ts`, shared with `useDiagrams`).
- **Make a first guess** stays on offer until the recommendations are shown
  — during the analysis and while its result awaits *Show prioritized
  actions*; it used to vanish as soon as the analysis started.
- **Require a first guess** (new, optional, off by default): *Show
  prioritized actions* stays locked (🔒 + hint) until the operator has added
  an action of their own. A setting (Settings → Recommender, `require_first_guess`
  in the user config and the saved session) and, in Game Mode, a config-screen
  toggle. The **France 2025** mode **imposes** it, with **no beginner
  assistance**: both checkboxes are locked ("set by this mode") there, and the
  player's own choices return when they leave the set.
- **Settings dialog** no longer outgrows the window: it scrolls inside, its tabs
  and **Close / Apply** stay in reach (on a short window — a Space's iframe —
  they used to be pushed off screen with no way to scroll back).
- **Action cards**: when several lines stay overloaded after the action, a
  count pill sits next to the max loading — on every card — and its hover
  lists them with their loading after the action (`utils/overloadsAfter.ts`).
- Tests: `BranchLabelLayer.test.tsx`, `voltageFilter.test.ts`,
  `ActionFeed.test.tsx`, `ActionCard.test.tsx`, `overloadsAfter.test.ts`,
  `useSettings.test.ts`, `SettingsModal.test.tsx`, the Game config / session /
  bridge / preset tests.

### Interaction log — elements by name, the log back with its session

- The interaction log reads network elements by the names the operator sees
  (`ATTAQUE — MANDARINS`, not `relation_5674744-225`). That covers lines,
  transformers, generators, loads and voltage levels, as values, keys or the
  parts of a multi-element contingency. Parallel circuits sharing a name are
  indexed as on the SLD (`PONTEAU — REALTOR 1` / `2`). Each entry keeps the
  way back in `ids` (log name → id); `toReplayLog` returns the log by id for
  a replay. Action, switch and substation ids stay ids.
- **Load Session** brings the session's interaction log back with it: the
  study's history goes on and a later save holds all of it (before, the
  reloaded session's history was lost on the next save).
- Game Mode: `game_study_started` / `game_session_started` carry the
  contingency's readable label too (they are recorded before the study's
  network, and its names, load).

### Single line diagram — hover a feeder for its flows and loading

- Hovering a feeder of the SLD (its symbol, name or P / Q arrows) opens a
  tooltip like the NAD's branch hover, **in every view** — the Loading %
  view hides the MW behind the percentages, MW hides the loading: **P** and
  **Q** as printed at the end drawn, and for a branch the **loading at both
  ends**; on an N-1 / action SLD, `ΔP`, `ΔQ` and `Δ loading`. Loads and
  generators read their P / Q (and change). The SLD draws one end of a
  branch, so the far end's MW is not shown — only its loading.
- Hollow symbols (generator circle, load rectangle, transformer windings)
  answer over their whole shape, not only their stroke.
- Tests: `sldFeederReading.test.ts`, `SldFeederHover.test.tsx`,
  `SldOverlay.test.tsx`, the CSS guard in `uxConsistency.test.tsx`. The
  metadata parsing moved to `utils/svg/sldMetadata.ts`, shared with the
  painter.

### Game Mode — a Terminate button to end the session early

- **Terminate**, beside **Next study →** in the HUD, ends the session before
  the remaining studies. The player confirms first (`GameTerminateDialog`:
  the current study is counted as it stands, the remaining ones are skipped,
  no way back; focus starts on *Keep playing*). It then commits the current
  study exactly as **Next study →** does (solution capitalisation included)
  and goes to the results. Not offered on the last study. The interaction log
  records it as `game_study_committed { trigger: 'terminate' }` then
  `game_session_finished { reason: 'terminated' }` (the session ending is now
  one `finishSession` helper behind `completed`, `finished_early` and
  `terminated`).
- The session log needs no new field: `config.nStudies` against the studies
  played says it, and the scorer averages over the studies played. The
  results screen says `Ended early — N of M scenarios played`.
- Tests: `useGameSession.test.ts` (`terminate`, its journal), `GameHud.test.tsx`,
  `GameTerminateDialog.test.tsx`, `GameShell.test.tsx` (confirm / cancel / the
  dialog closing with the timer or a quit), `GameResults.test.tsx`.

### Interaction log — reviewed across the interface, exported from Game Mode

- **Game Mode export**: the results screen gets **⬇ Interaction log** — the
  whole game's replay-ready event log (`costudy4grid_game_<session>_interaction_log.json`,
  downloaded client-side, so it works on the HuggingFace Space). One log now
  spans a game (Start → export) with the game's own events: session start /
  finish / quit, each study's load (ready / failed) and commit (next or
  timeout, chosen actions, result), the solution base's novelty verdict, the
  hints shown and each lever click, the exports, and a star refused by the
  action cap.
- **One log per study** in the workspace: Load Study / Apply now restart it, as
  documented — a saved session no longer carries every study loaded since the
  page opened.
- **Gaps filled**: the Context tab (legend layers, its pan / zoom, Zoom to
  contingency), wheel / drag pan-zoom on the network diagrams and the action
  overview (`diagram_view_settled` / `overview_view_settled`, once settled),
  the Manual Selection (open / close, the Simulate click with its MW / tap),
  Suggested / Rejected tabs, analysis Cancel, the monitor-deselected switch,
  confirmation-dialog Cancel, the Header network path, the config-file path,
  the Settings model dropdown (`source: 'settings'`) and overflow-graph box,
  the Combine modal tabs / clear / single-action simulate, SLD feeder jumps,
  the overflow pin popover close, and the VL-disk click (`source: 'vl_disk'`).
- **Contract restored**: `config_loaded` logs the config actually sent (it
  could log the previous study's paths after a config-file switch or in Game
  Mode) with `model` and `compute_overflow_graph` again;
  `analysis_step1_completed` / `analysis_step2_completed` carry their
  documented payloads again (also when the analysis cannot proceed);
  `manual_action_simulated` gains its provenance and outcome; the overflow
  iframe's filter change carries the filters; the local filter rings (Manual
  Selection, Combine modal) are told apart (`scope`). No more phantom events:
  the SLD edit-mode toggle was logged twice under React StrictMode, and every
  page load logged two `combine_modal_closed` without the modal ever opening.
- **A new study opens on the default view**: Load Study / Apply (and a Game
  Mode study, a session reload) now also bring back MW, Values, the detached
  windows' own view, the default action filters (severity, Max loading, type,
  unsimulated, combined only) and the Context map's default layers — before,
  a study could open in Loading % with red actions filtered out. Each study's
  log starts with a `view_state` event: that default view plus the
  preferences that carry over (theme, pan/zoom rendering, sidebar, detached
  windows).
- The "Change in settings" shortcut of the monitoring notice now takes the
  Settings backup Cancel restores (and logs `settings_opened`), like the other
  shortcuts. Docs: `docs/features/interaction-logging.md`.

### Diagrams — a Loading % view, readable flow labels, a branch hover

- **Views**: each network diagram (N, N-1, action) reads in **MW | Loading %**
  × **Flows | Impacts**, the two toggles stacked at the top right, per tab and
  per window. The N tab, the reference the Impacts compare against, has no
  Impacts. The toggles and the legend keep clear of the kV filter strip,
  folded or open.
- **Loading %**: each branch end's current in % of **that end's** permanent
  limit — a line's single-side limit holds for both ends; a transformer's
  unlimited side has none (RTE grids limit most transformers on side 2 only).
  A branch reads its more loaded end: grey below 50 %, five pale yellow →
  orange steps up to the monitoring factor, vivid orange at or above it. In
  **Impacts**, the change in percentage points vs N (N-1 tab) or vs N-1
  (action tab), coloured like the flow deltas (orange up, blue down).
- **Readable flow labels** (`BranchLabelLayer`): the values are written in
  11–12 px pills over the diagram whatever the zoom, instead of pypowsybl's
  user-unit text (hidden; its arrows stay). A branch short on screen gets one
  label at its middle (its larger end); a long one a label beside each arrow.
  Labelled: in Loading %, the coloured branches only; in Impacts (MW or
  Loading %), the significant changes only; in MW Flows, the branches long
  enough on screen. Coloured labels first, none over another. Every label is
  outlined in its line's voltage colour (a transformer's ends each in theirs),
  so the voltage still reads in Loading % and Impacts; MW Flows also writes
  the value in it. Loading floored (`88%`), changes rounded with their sign
  alone (`+40%`, `-58`). Laid out when the view settles (≈ 5–25 ms on the RTE
  grid), hidden during a pan / zoom gesture.
- **`Values`**, a switch under the view toggles (its knob slides right when
  on): off, no value label at all for a lighter reading — the colours and
  the hover stay. Every tab and window alike.
- **Branch hover** (within 8 px, a grid lookup — no hit test of the diagram):
  both ends' voltage level, active power and loading, plus the Impacts
  change; parallel circuits drawn over each other are all listed, the most
  loaded first.
- **Data**: every NAD response, full and patch, carries `branch_loading`
  (`{branch: [end1 %, end2 %]}`) and, for N-1 / action, `loading_deltas`. The
  limits are read once per network (~0.2 s on the RTE grid, then ~20–40 ms a
  pass). The legend explains the scale; the log records
  `flow_metric_changed { metric, tab, scope }` and
  `value_labels_toggled { show }`. Reference:
  `docs/features/loading-view-and-flow-labels.md`.
- **Fixes on the way**: the svgPatch clone of the N diagram (and the action
  overview's clone of the N-1) drops the N tab's decoration, so a decorated
  N can no longer leak its labels into the N-1 / action flows; the N-1 and
  action patch paths share one copy of the patch's data fields
  (`patchDiagramFields`).

### Single line diagram — in the Loading % view too

- The SLD overlay follows the main window's **MW | Loading %** toggle as it
  followed **Flows | Impacts**, on its N, N-1 and action sub-tabs; its header
  says `Loading %` beside `Flows` / `Impacts` (Flows on its N sub-tab, the
  Impacts' reference, as on the N tab).
- **Loading % Flows**: each branch feeder reads the loading of the end it
  draws (pypowsybl's `side`; a transformer's side without a limit reads the
  other end's), its cell in the NAD's scale, the value on a pill of that
  colour from 50 %. **Loading % Impacts**: the branch's change (`+12%`),
  coloured like the deltas. The Q arrow is hidden — one figure per end. Loads,
  generators and the other injections have no limit: they read like a branch
  without one — `—`, grey — so no MW is left beside the percentages (their MW
  and MW change are in the MW view). Each feeder reads its own value, also in
  a cell that holds several. A branch without a limit reads `—`.
- **Data**: `/api/n-sld`, `/api/contingency-sld` and `/api/action-variant-sld`
  carry `branch_loading` and, for N-1 / action, `loading_deltas`, read
  grid-wide (the NAD's Impacts categories) and narrowed to the voltage level's
  branches. The painting moved out of `SldOverlay` into
  `utils/svg/sldFlowVisuals.ts` + `hooks/useSldFlowVisuals.ts`, self-gated on
  its inputs' identity (no per-render JSON signature of the grid-wide deltas).
- **Fixes on the way**: values pypowsybl prints with their thousands grouped
  (`-1,297`) read as numbers — a 1 297 MW branch read `-1` in the NAD's MW
  labels and hover, and a ≥ 1 000 MW SLD feeder kept its flow in MW Impacts;
  a change that is exactly zero reads grey even when nothing changed at all,
  and a loading change rounds to 0.1 point like the loadings (float noise no
  longer coloured as "the largest change").

### Context tab — a consigned twin beside the highlighted circuit

- A consignation whose ends are those of the contingency or of an overload
  (parallel transformers, one consigned, the other overloaded — CANTEY762 /
  CANTEY761 on the RTE grid) was hidden under the highlight: it is now pulled
  aside into the same lens as twin contingency / overload circuits, the
  loading pill on the overload's side.

### Study load — the RTE 7000 grid loads in ~11 s again (was ~80 s)

- **Voltage-level names built once, and cheaply**: naming the nameless buses
  (`VoltageLevelNames`) walked the whole grid from each of the RTE grid's
  6 835 voltage levels — none has a name of its own — 19 s per build, built
  three times per load (the Context tab's snapshot in `/api/config`, then
  `/api/branches` and `/api/voltage-levels` racing for the cache). The walk is
  now skipped when no voltage level is named and stops at the hop that finds
  three substations; the namer is built once per network, under a lock, and
  the snapshot reads the network service's. Every name is unchanged
  (byte-identical on the PyPSA grids and the RTE grid). RTE study load
  (`/api/config`, then branches + voltage levels + N diagram): 77–82 s →
  10–11 s — `/api/config` 27–29 s → 8–10 s, `/api/branches` 50–53 s →
  0.6–2 s, `/api/voltage-levels` 49–53 s → < 0.1 s.
- See `docs/features/sld-diagram-feeder-labels.md` § 4.

### Context tab — the network outline and the consignations (Carte-Front)

- **Consignations on the map**: the extra-high-voltage circuits the situation
  takes out, by Carte-Front's rule on a situation — no current at either end
  (`I` `NaN` or < 0.5 A) **and** isolated at both voltage levels (alone on
  their node, or only with the substation's wiring and other consigned
  circuits), read from the node-breaker topology. Drawn as a greyed core in a
  casing of the voltage's colour (400 kV red and solid, 225 kV green and
  dashed), a transformer as a point, hover names the circuit. On by default
  when there are some; 26–71 on the four RTE7000 THT grids, +0.25 s on their
  load.
- **Network outline (liseré)**: a pastel 400 kV / 225 kV trace of the grid
  under the flows, two legend boxes, off by default, read from the new
  `GET /api/context-map/network` the first time one is ticked.
- See `docs/features/context-tab.md` § *Network layers*.

### Action card — SLD chips for line openings, the PST's start tap

- **Line openings get their SLD chips too**: an opened / closed line now
  offers the voltage levels at both its ends on the unfolded card, like a
  transformer or a phase shifter already did (a voltage level two lines of a
  combined action share is offered once). They appear once the diagram is
  loaded.
- **The PST card shows the tap it starts from**: `tap: [29] [0..32] start 24`
  — the N-state tap, as the *Tap Start* column of the Manual Selection table.
  The backend now sends it as `pst_details[].tap_start` (from the taps
  snapshotted at network load), so it follows the action through manual
  simulation, combined actions and session save / reload; a session saved
  before shows no start tap. See `docs/features/action-card.md`.
- **Fix — the taps snapshotted at network load were all 0**:
  `_capture_initial_pst_taps` read `tap_position` / `low_tap_position` /
  `high_tap_position`, columns pypowsybl does not have (they are `tap` /
  `low_tap` / `high_tap`), so every PST was recorded at tap 0 without bounds.
  The card's start tap showed that 0 (`.ARKA TD 661`: 0 instead of 27, as the
  Manual Selection table's *Tap Start*, which read the recommender's
  `previous tap`); the snapshot is also the fallback of that table's
  `tap_start` and of the un-simulated pin tooltip. A PST with no tap is now
  left out of the snapshot instead of being given a made-up 0.

### Action card — one title convention, the SLD chip on the unfolded card only

- **`Type - Name` in every title**: the kind of element first, then its name
  or location after a dash — `Coupling - MANDARINS 400kV`,
  `Branch - MANDAL71PEUP5`, `Load - MANDARINS 400kV`,
  `Solar - WARANDE 400kV`, `Exchange - with GB`, `Production - Blayais 1`,
  `Phase shifter - …`, `Substation - …` (a manual manoeuvre). A generator
  is typed by the carrier its name ends with (`MANDARINS 400kV Solar` →
  `Solar - MANDARINS 400kV`, same for `Reservoir`, `Wind Offshore`, …) and is
  a `Production` when its name carries none; the noun a name only restates
  (`Load — …`) is dropped. A combined action chains its parts
  (`Branch - A + Coupling - B`).
- **The SLD chip appears only on the unfolded card**: at rest a card is the
  title, the description and the max loading; the green pin chip (click:
  zoom, double-click: open the SLD) shows once the card is the one in focus,
  which is where the operator goes on to open an SLD. The name in the title
  stays a link. See `docs/features/action-card.md`.

### Action card — the SLD chip follows the description

- **The voltage-level chip moved out of the loading frame**: the green pin
  chip (click: zoom, double-click: open the SLD) now sits at the end of the
  action's description — on the same line when both fit, on the next one
  otherwise (cut with an ellipsis at rest, wrapped on the viewing card).
- **Couplers, manoeuvres and transformers get it too**: a coupling /
  manoeuvre action offers its voltage level (the title link only underlines
  on hover, so nothing said it opened an SLD), and an opened transformer or a
  tap-changed phase shifter offers the voltage levels at both its ends —
  `Ouverture du transformateur 'CRUA5 - Liaisons 225 kV…'` → `CRUA5 400kV` and
  the Piquage voltage level on its 225 kV side. A plain line opening has no
  single substation and gets none. See `docs/features/action-card.md`.

### Action card — the loading rows read alike

- **Rate first, then the line, in both rows**: the max-loading row and the
  overloads-after row now read the same way (`90.0% ATTAQL61MANDA`,
  `89.0% MANDAL71WARAN`); the second one used to put the line first.
- **No repeated overload**: when the most loaded line after the action is
  still the overloaded one (same line, same value), the overload row is left
  out and the max-loading row says *still the most loaded* (taking the
  half-open note along, when there is one). A narrow card wraps between the
  rate, the line and that mention, never inside them, and a long location
  chip wraps inside the panel. See `docs/features/action-card.md`.

### Readable names in the SLDs and on the action cards; action card redesign

- **SLDs read by name**: the title is the voltage level's name
  (`MANDARINS 400kV`, id on hover + copy button); generators and loads read by
  their own name (`MANDARINS 400kV Solar`, `Exchange with GB`), else the plant
  matched onto them in the bundle's `power_plants.json` (`Gravelines`,
  `Landivisiau`), else what and where (`Load — MANDARINS 400kV`); busbars by
  their name; the maneuver list and the injection editor by the same names
  (`disjoncteur MANDAL71WARAN: fermé → ouvert`). Every relabelled feeder keeps
  its raw id as a hover tooltip. Backend: `services/equipment_names.py`, the
  rules in `services/element_names.py`, `switch_labels` on the SLD payloads,
  generator / load names in the `/api/branches` name map.
- **PyPSA virtual buses named after the substations they tap**: the 191
  virtual buses of the French bundle (taps and junctions on lines, named by
  the pipeline after their line — `Liaison 225 kV n°2 Échalas - Le Soleil
  225kV`, `COQUAL61TOURB 225kV` — or left with a raw id) and 11 OSM
  substations never named now read by their nearest real substations —
  `Piquage EMALES(LES) / RANVILLE 225kV`, `Poste près de BEAUTOR / CAPELLE
  (LA) 225kV` — in the voltage-level and line name maps, the SLDs (title,
  far-end feeders, generators), the hover names, the Inspect search and the
  Context tab: a voltage-level label never shows a line's name. A line to a
  tap reads `RANVILLE — Piquage EMALES(LES)`. On the network diagrams only
  substations are labelled: a virtual bus (a point on a line) shows no label
  and gives its name on hover.
- **Manual actions described in names**: `Manoeuvre manuelle sur MANDARINS
  400kV: disjoncteur MANDAL71WARAN ouvert` instead of the switch's raw id; the
  dictionary's coupling descriptions drop the coupler's id (`Ouverture du
  couplage dans le poste 'MANDARINS 400kV'`).
- **Action cards redesigned**: the title names what the action acts on (the
  line, the coupled voltage level, the shed load…) instead of its id, each
  name a link (zoom; double-click a voltage level: SLD); the description sits
  right under it; max loading and the overloads after the action form one
  group; pictograms with tooltips replace the labels and emoji (type,
  severity, loading, overloads after, source, location, star / reject); the
  raw action id stays on hover and behind a copy button. Both themes. See
  `docs/features/action-card.md`.

### Context tab — date and hour made prominent, data credits in a bubble

- **The situation card's date and hour** now sit in a tile of their own, in
  large bold type, above the production / consumption / exchange figures
  (they were a small grey line).
- **The data credits move into a small `i` bubble** beside the situation's
  name: the dispatch (*Real hour, optimal dispatch (PyPSA)*) and the sources
  with their licences are shown on hover only, in a popover beside the card
  so it never hides the date. See `docs/features/context-tab.md`.

### Action feed — suggestions revealed progressively

- **The first suggestions, then more on demand**: after **📊 Show
  prioritized actions** (formerly "Display N prioritized actions" — the
  count is now its subtitle, "15 prioritized actions found") the Suggested
  Actions list shows the first 3 cards
  (new recommender setting **Suggestions Shown at First**, persisted with the
  other recommender settings and in saved sessions); **Show N more** reveals
  as many again and **Show all** the rest. Starring or rejecting a listed
  card brings the next one in.
- **Every suggestion keeps its pin**: the Remedial action overview and the
  overflow-graph overlay still pin all suggestions. Pins whose card is listed
  carry a blue card badge (counted in the overview header, "▣ 3 in feed");
  the others are drawn translucent in their own colour (not greyed like
  un-simulated actions). Clicking one reveals its card at its rank, then
  scrolls to it, as does selecting the action. The two buttons log
  `suggestions_show_more` / `suggestions_show_all`. See
  `docs/features/action-overview-diagram.md`.
- **Crowded pins stay visible**: pins whose footprints overlap — several
  actions on the same line, or on nearby voltage levels — are regrouped in
  rows just above their anchors, each with a thin leader line back to its
  anchor, on the overview (recomputed at every zoom) and on the overflow
  graph alike. It replaces the fixed fan-out, which only separated pins on
  the exact same anchor and left them overlapping at most zoom levels.

### Fixed — SLD halos match the network diagram

- **Overloads haloed on the N-1 SLD before any analysis**: a single-line
  diagram opened from the N-1 tab drew the contingency but no overload until
  "Analyze & Suggest" had run — it read the analysis result only, while the
  N-1 network diagram and the Context tab already halo the overloads the N-1
  diagram reports. The SLD now reads the same list
  (`computeN1OverloadHighlights`) and follows the overload selection of the
  Overloads panel.
- **Same post-action overloads as the action network diagram**: the list is
  now shared (`computeActionOverloadHighlights`), including the fallback on
  `max_rho_line` when a still-overloaded action carries no
  `lines_overloaded_after`.
- **No action halo on another substation's labels**: a load shed (or a
  generator curtailed / redispatched) at another voltage level no longer
  puts a pink halo on a look-alike label of the displayed one — every
  PyPSA-EUR id starts with `L_way` / `VL_way`, and a load shed at Moisenay
  lit up the Courtry bus-bar title. See `docs/features/sld-halos.md`.

### Game Mode — France 2025 set, studies picked at launch, won below the monitoring factor

- **New set, France 2025**: the French 225 / 400 kV grid on its two real 2025
  hours, with 20 minutes per study. A starter on 1 July 13:00 (Les Attaques –
  Mandarins n°2, 105 %), then seven cases on the 14 January 9:00 peak — around
  Marseille (Réaltor – Tavel n°1, Ponteau – Réaltor, Réaltor – Septèmes n°1),
  Paris (Coubert – Moisenay, Courtry – Plison n°1, Mézerolles – Yvelines-Ouest
  n°1) and Lyon (Échalas – Le Soleil n°2), 98 to 130 %. Each is winnable below
  the 95 % monitoring factor with the expert model's suggestions: one action
  clears it, except Ponteau – Réaltor and Réaltor – Septèmes n°1, which take a
  pair. Réaltor – Tavel n°1 and Coubert – Moisenay load their line between 95
  and 100 %: past the monitoring limit, so the N-1 tables (> 100 %) leave them
  out and the preset check reads them in the bundle's line list instead.
  France 2025 is a mode of its own (⚙ Configure settings → Other modes → 🇫🇷
  France 2025 — real hours), which sets the timer to 20 minutes. The Space
  image unpacks the French situations too.
- **The European set stays the default, on the README's three reference
  studies**: Pyrenees (LANNEL61PRAGN), Campania (Santa Sofia — Montecorvino)
  and Hinojosa 400 kV, on the bundle's own situation — each winnable below
  95 % with one action. The four real-hour European studies are retired for
  now.
- **A study is won below the monitoring factor, not 100 %**: the HUD's ✓, the
  score and the Codabench scorer counted a study as solved once its worst line
  was under 100 %, while the workspace flags an overload from the monitoring
  factor (95 % by default) — a line left at 97 % won. They now judge each
  study against the monitoring factor it runs with, which the session log
  records (`monitoringFactor`); a log without it is still judged at 100 %. The
  HUD shows the target and the loading to a tenth of a percent. The European
  set stays winnable with one action.
- **The High set, winnable at 95 %**: the expert model's suggestions cleared
  only 3 of its 8 studies below 95 % (5 under 100 %). Saint-Orens – Verfeil,
  Biancon, Valence, Échalas – Le Soleil and Cornier – Génissiat give way to
  five they clear, still at ~130 %: Portet-Saint-Simon – Tarascon (Toulouse),
  Néoules – Rocbaron (Toulon), Bayet – Volvic (Clermont-Ferrand), Belle-Épine –
  Domloup (Rennes) and Le Cheylas – Grande Île (Grenoble, 400 kV). Four of the
  eight take a pair. New study ids (`s9`–`s13`), so a Codabench reference
  keyed by the retired ones no longer applies; `way/1463717755` reads
  Génitoy – Villevaudé.
- **Studies picked at launch**: the landing page lists the set's studies with
  a tick box each (all ticked, All / None shortcuts); Start plays the ticked
  ones in list order.
- **Lines PyPSA merged from several OSM ways read by their ends**: their name
  is still a raw `merged_way/…` id, which the display-name rule
  (`get_element_names`) and the SLD feeder labels missed; like a plain `way/…`
  id, it now gives way to the end substations — study 3 reads
  `PONTEAU — REALTOR` instead of `merged_way/214858102-400+4`. 25 of the
  French grid's 1,861 lines, 526 of the European grid's 7,173. The Context
  tab, which showed every raw id as it was, follows the same rule: one module
  (`services/element_names.py`) now names lines for the contingency list,
  the SLD feeders and the Context tab.

### Evacuation antennas — expert_op4grid_recommender 0.3.4.post1, ExpertOp4Grid 0.3.4

- **Dependencies**: `recommender-pin.txt` and `requirements_py310.txt` move
  to `expert_op4grid_recommender==0.3.4.post1`; `ExpertOp4Grid` to `0.3.4`,
  with a `>=0.3.4` floor in `pyproject.toml` (the recommender is installed
  `--no-deps`, so this floor is the one that brings the antenna drawing).
- **Lighter analyses on large grids** (0.3.4.post1): the per-action
  reassessment no longer loads one copy of the network per worker when that
  does not pay, and the worker count is capped by the available memory. On a
  full-France RTE snapshot in slow mode, an analysis peaked at 9.2 GB and now
  stays near 3.1 GB, and the reassessment runs faster.
- **Default recommendations change where an evacuation antenna exists**
  (an evacuation antenna is a part of the grid tied to the constrained path
  through one node, whose production leaves through it). The recommender's
  antenna levers are on by default: its generators become curtailment /
  redispatch candidates, plus one MW-sized option per antenna spread pro
  rata over them (`curtail_<antenna_id>`, `redispatch_<antenna_id>`). On the
  Vendée case `MERLAL62SOULL` this brings the operator's parade (curtailing
  half the Vent des Îles park, max ρ 0.91) that no action found before.
- **Overflow graph**: the reduced view keeps the antennas, in ochre with
  their report, and the viewer gains an *Evacuation antennas* layer
  (Structural Paths) — no change needed here, the iframe shows it as is.
- **`structural_antennas`** is forwarded by the step-2 and the single-step
  `result` events (it was selected out, like `antenna_meta` once).
- **Antenna aggregates work end to end** (`services/antenna_aggregates.py`).
  Their id names the antenna, not a generator, so:
  - simulating one that was not prioritized (score table, pin, search by
    id) rebuilt a bogus `set_gen_p` on a generator named after the antenna;
    it is now rebuilt from the analysis' score params (`gen_names`,
    `target_p_MW`), and the frontend sends that content itself when the
    backend no longer holds the analysis (session reload);
  - `MW Start` was empty in the score table; it now sums the generators;
  - they had no description: `Effacement antenne '<antenna>' (…)` /
    `Redispatch hausse|baisse antenne '<antenna>' (…)`.
- **One MW value per injection action**: the action card used to render one
  MW input per element of a multi-element action, all bound to the same
  value, and the backend applied it to every element. The card, the score
  table and the Explore Pairs tab now edit the action's **total**, which the
  backend spreads pro rata (`split_target_mw`: by current production, or by
  headroom up to `Pmax` for a redispatch raise). Single-element actions
  behave as before.
- Docs: `curtailment-loadshedding-pst-actions.md` § 8 (new),
  `interactive-overflow-analysis.md` (antenna attributes and layer).

### Fixed — network diagram drawn with a layout older than the network

- **Voltage levels missing from `grid_layout.json` get a position** before
  pypowsybl draws the NAD: the mean of their substation's positioned voltage
  levels, else of their electrical neighbours, plus a small deterministic
  offset; isolated ones are parked inside the grid
  (`services/diagram/layout_completion.py`, cached per layout version and
  network). pypowsybl used to place them on its own scale or at NaN, which
  turned the root viewBox into `NaN NaN NaN NaN`: microscopic substations,
  no overload / action halos and zoom-to-VL off target. Seen on a 2026 France
  snapshot drawn with the 2024 RTE layout (60 of 5 888 voltage levels
  missing).
- **Voltage levels the layout stacks on one point are spread apart**: the
  highest voltage keeps the point, the others go round it, one frontend disk
  diameter + 30 % away (the `separate_voltage_levels.py` convention, with a
  checked mirror of the `svgBoost.ts` node boost). On the France snapshot
  140 voltage levels moved; the 8 branches pypowsybl drew with NaN between
  them are back, and the NaN-stripping pass (~0.25–0.3 s per NAD) is skipped.
- **A NaN root viewBox is recomputed** from the finite nodes, the way
  pypowsybl computes it (`nad_render._strip_nan_elements`).
- **Frontend guards**: `parseViewBox` rejects a non-finite viewBox and
  `processSvg` falls back to the content extent; the large-grid boost and
  the halo width ignore non-finite input.

### Frontend — large-grid pan/zoom: labels and flow values stay on screen

- **The canvas proxy draws the flow values and VL labels**, once they are
  readable (≥ 4 px on screen). They stay on screen through a pan or zoom and
  when it ends, instead of coming back with the live diagram: at reading zoom
  on the full European grid they showed 0.75–0.8 s after the operator stopped
  (the 400 ms pause, then a ~0.3 s bake of the whole SVG); now they are on
  the proxy's frames throughout, and the swap to the live SVG does not show
  (`utils/svg/canvasProxyText.ts`: flow `<text>` with its transforms, anchor,
  baseline and white halo; label boxes at their exact position, size and line
  box from the live layout). Gesture frames short of reading zoom cost what
  they did (interleaved A/B, median of 3); at reading zoom, where they now
  carry the text, ~8–9 % fewer fps (42–53 fps). The proxy frame now matches
  the settled diagram to 0.4 % of pixels at reading zoom (was 9.3 %).
- **No new cost before the text is readable**: the flow and label layers are
  read in idle slices of ≤ 40 ms after the network (paused during gestures —
  read at once they made a 410 ms task), the flow layer follows the live
  zoom tier (hidden at the overview), the arrows and label backgrounds come
  with their text, and hidden labels (legend toggle) are not built.
- **Exact mapping**: the proxy maps the viewBox with the live SVG's
  fractional box — the panel's integer height put it ~0.3 px off at the
  edges, a 1 px jump of the text at the swap (proxy / live pixel diff at
  reading zoom 2.2 % → 0.4 %).
- `canvasProxy.ts` split under the module-size ceiling
  (`canvasProxyShapes.ts`, `canvasProxyText.ts`); harness probes `reveal`
  and `fidelity`, reading-zoom scenarios `pan_deep` / `zoom_in_deep`; the
  reference doc gains §3.4 and rules 9–12.

### Frontend — large-grid pan/zoom: canvas gesture proxy (new default) + gesture fixes

- **New default pan/zoom mode: "Canvas proxy"** (Settings → Configurations →
  *Pan/zoom rendering*). During a pan or zoom a light canvas copy of the
  network (`utils/svg/canvasProxy.ts`: grouped `Path2D` per style and grid
  cell, computed colours, zoom-following halos, overview cache) is drawn over
  the diagram, and the live SVG's viewBox is written once, when the operator
  pauses (400 ms after the last wheel notch or drag). On the full European
  grid (98,960-node NAD, Intel laptop): 42–60 fps on every zoom and full-extent
  pan (was 3–5), ~49 fps across a multi-drag navigation and 30 fps on
  region-zoom pans (was 1–3), first feedback 24–62 ms on zooms and full-extent
  pans (was 390–560 ms), and every gesture lands where the hand stops — the
  same or better without a GPU (software raster: 40–60 fps). Flow values and
  labels reappear at the pause; clicks on the map wait for it. The former
  default is now **"Classic"** and stays selectable; an explicit earlier
  choice is kept. The Action overview keeps the classic path (its pins are
  not drawn by the proxy).
- **How it stays fast**: the proxy canvas never changes style once mounted
  (any style change re-layerizes the whole diagram: 50–110 ms; toggling
  `display` re-rasterised it for ~3 s), drags capture the pointer once they
  move (a plain click draws nothing), VL hover / clicks are ignored while the
  proxy covers the diagram (`data-gesture-proxy`), and rebuilds after
  highlight changes wait for 600 ms of quiet. Without `Path2D` / a 2D canvas,
  or if a build throws, a gesture takes the classic path.
- **Gesture fixes on every mode**: a drag's last movement is applied on
  release (fast drags stopped short); wheel zoom follows the wheel delta
  (coalesced events lost up to half of a fast zoom; trackpads zoomed 10 % per
  tiny event) and zooms in and out by the same 1.1 per notch; the drag speed
  honours the letterboxed aspect ratio (the map slid ~20 % slower than the
  cursor); the diagram panel is no longer text-selectable; a press takes over
  a pending wheel settle instead of being baked mid-drag.
- **Drags start sooner**: a press no longer hit-tests the whole diagram to
  find the voltage level under it — the paint-stack fallback for a disk
  under an edge (`vlInteractions`, ~33 ms on the European grid) waits until
  the press turns out to be a click. Region / detail-zoom drags show their
  first frame 40–60 ms sooner (interleaved against the previous build). The
  fallback also finds an occluded disk again on the Classic path, where it
  missed whenever the pan/zoom press handler had already made the diagram
  transparent.
- **Docs and tooling**: `docs/performance/canvas-gesture-proxy.md` (design,
  time budget, decision log with the measurements behind each rule, tunables,
  next levers), the audit `docs/performance/large-grid-interaction-audit-2026-11.md`
  with its CDP harness and the result files of every step
  (`benchmarks/interaction_paint/audit_*`), and `audit_probe.mjs` for the
  targeted measurements (style flips, hit tests, rebuild timing, detached
  windows, layers). The bitmap mode's docs and comments no longer claim an
  off-thread decode: Chrome decodes its SVG snapshot on the main thread.

### Contingency and overload highlights — twin circuits, loading before → after

- **A contingency no longer hides an overload on its twin circuit** (two lines
  between the same substations), nor the reverse. On the Context map such
  lines are drawn side by side, leaving and rejoining their shared substations
  (`separateCoincident`), the contingency in the middle and on top, and the
  overload's % pill sits clear of its line. On the N-1 diagram the contingency
  halo is 1.7× wider and always beneath the other halos, so a yellow band stays
  visible around the orange — during pan/zoom too (the canvas gesture proxy
  keeps the ratio).
- **Loading before → after on hover**: the Context map's % pill names the line
  and gives its loading before and after the contingency, with the threshold it
  is judged against (the monitoring factor, 95 % by default); the sidebar's
  overload percentages tell the same in their tooltip. Both N-1 endpoints
  (`/api/contingency-diagram`, `/api/contingency-diagram-patch`) now return
  `lines_overloaded_rho_before`, from the N-state currents cached with the N
  diagram (`overloads.get_n_state_loading`).

### Context tab — the Carte-Front situation map, first on screen

- **New leftmost "Context" tab**, opened after every study load: the
  Carte-Front situation map (without the congestion fronts) **ported** into
  Co-Study4Grid — no dependency on Carte-Front. Production-mix pies (area ∝ MW)
  with consumption rings, inter-zone transfer arrows, neighbour export/import
  badges, on a Natural Earth European basemap, in Carte-Front's palette and
  point sizing.
- **Mesh**: RTE regions when the network tags its French substations with
  `regionCvg` (a *PtFige*), else countries (a European PyPSA-EUR grid).
- **Fast**: snapshot taken at `/api/config` before the NAD prefetch, map built
  without the network lock, and read by the frontend *while* `/api/config` still
  runs (`capture_id` tells studies apart). On the 7 000-node French grid the map
  shows at ~2.7 s, the N NAD at ~16 s.
- **Situation card top-left** with the national production **mix bar** (shares
  written on it); **nuclear units** as in Carte-Front — one dot per unit around
  its plant's real coordinates, filled by P / Pmax, hollow when stopped,
  hideable from the legend.
- **Contingency (yellow) and overloads (orange, with ρ)** drawn on the map in
  Co-Study's halo colours, with an attention ring and *Zoom to contingency*.
  Voltage levels are located from the `substationPosition` extension, else the
  layout — Carte-Front's calibration of the RTE op4grid plan (~30 km), or a
  Mercator fit (~1 km on PyPSA grids).
- **A contingency opens on the Context tab first** when the study has one: the
  contingency framed on the map, then its overloads with their **loading after
  the contingency written beside each line**; once the N-1 diagram is ready the
  **N-1 tab glows** (pulsing orange halo, static under reduced motion) until the
  operator opens it. Without a Context tab the N-1 tab opens, as before.
- **Prerequisite**: the tab appears only for a network that places at least two
  zones on the map — substations tagged with their country (a grid spanning
  countries) or, in France, with their RTE region (`regionCvg`). Otherwise
  `GET /api/context-map` answers `available: false` with the reason, the tab is
  hidden and a sidebar notice says why (single-zone and country-less grids:
  `fr225_400`, the France EHV Matpower cases, the small test grid).
- New endpoints `GET /api/context-map`, `POST /api/context-map/elements`
  (OpenAPI snapshot regenerated). `main.py`'s gzip helpers moved to
  `services/gzip_response.py` (module-size ceiling). See
  `docs/features/context-tab.md`.
- **Real power plants on the pan-European game grid**: its synthetic,
  untyped generators are now typed by the plants of powerplantmatching
  (CC BY 4.0) matched to each substation — new pipeline step
  `scripts/pypsa_eur/match_power_plants.py` (`build_pipeline.py` step 7,
  `--plants`), writing `power_plants.json` BESIDE the network: network, flows,
  limits, N-1 list and Game Mode studies are unchanged. Every substation of that
  grid produces the same ~16 MW, so the map types each zone's production by its
  matched fleet's typical output (capacity × load factor): France 72 % nuclear,
  Europe 25 %. The 38 matched nuclear plants are drawn unit by unit (97 units) on
  their real sites at their real capacity, their estimated outputs adding up to
  the pie; the source is credited on the situation card.
- Every transfer is labelled on a dense (country) map, halfway along its
  visible arrow; reconstructed RTE7000 genres (FUEL, CCG, STEP, AUTRE) and
  Fessenheim recognised; no net-export line on a grid without neighbours; a
  network without generation types says so instead of a one-colour bar.

### PyPSA-EUR — the European grid rebuilt on real hours

- The pan-European bundle's own situation is synthetic (75 GW of load spread
  over 29 countries, every substation producing the same 14 MW). Two new
  pipeline scripts rebuild it on a **real hour**, as extra networks under
  `data/pypsa_eur_eur220_225_380_400/situations/` (the grid itself — topology,
  names, actions — unchanged): `fetch_energy_charts.py` downloads each
  country's load, production by type, physical cross-border flows and
  installed capacity from the **Energy-Charts API** (Fraunhofer ISE, CC BY 4.0);
  `build_situation.py` spreads the loads, creates one generator per (bus, fuel)
  for the matched plants (nuclear unit by unit), dispatches them, fixes the
  exchanges the grid leaves out (GB, the Nordics, Turkey, HVDC-only borders)
  as fictitious loads, balances an AC load flow and restarts the line limits
  from their OSM ratings.
- **Dispatch**: `opf` — a **PyPSA** linear optimal power flow
  (`dispatch_opf.py`, HiGHS, run in its own environment) with merit-order
  costs and line limits, nuclear / hydro / renewables capped at their real
  output. Two situations ship: **14 January 2025 9:00** (France's 2025
  consumption peak, 386 GW of load) and **1 July 2025 13:00** (heatwave
  midday, 326 GW). Every country's exchanges match the observed physical
  flows. `--dispatch observed` (each country's real output of each type)
  builds the observed dispatch for a comparison; it is not shipped — on a
  grid no market shaped it loads lines far beyond their rating (258 % in N)
  and nearly every contingency overloads.
- The **Context tab** reads them as they are: fuel types from the generators'
  `carrier` tag, nuclear units at their real output grouped by plant, exchanges
  with countries outside the grid as named neighbour badges (not consumption),
  and the hour, its dispatch and its sources credited on the situation card.
- Plant matching splits hydro (run-of-river / reservoir / pumped storage) and
  wind (onshore / offshore), records thermal efficiencies (the optimal
  dispatch's merit order) and lets offshore farms land up to 250 km away.
  `calibrate_thermal_limits.py` gains `--chunk-size` (a pan-European N-1 table
  exceeds the GraalVM heap).
- `e2e_game_session.py --grid custom` plays any network and any
  contingencies — how the real-hour Game Mode studies are checked
  remediable by the expert model.

### PyPSA-EUR — the French grid on the same real hours

- `pypsa_eur_fr225_400` (France 225 / 400 kV, synthetic too: 75 GW of load,
  every substation producing 71 MW) is rebuilt on the same two hours, in their
  optimal dispatch, under `data/pypsa_eur_fr225_400/situations/` — two
  networks (0.6 MB zipped), their `situation.json` and N-1 tables. The bundle
  gains its `power_plants.json` (3 110 plants, 99.6 % of their MW, 18 nuclear
  plants unit by unit, Flamanville 3 included).
- **Exchanges at the borders the bundle cuts**: France is alone in it, so
  `build_situation.py` takes a lone country's exchanges in where the AC lines
  the bundle cut at each border land (28 OSM lines to BE, DE, CH, IT, ES, LU;
  an end that is no bundle bus lands on the nearest bus of its voltage class),
  with the border's HVDC links (INELFE; IFA, IFA2, ElecLink), each
  neighbour's observed flow spread by capacity. A converter more than 50 km
  off the grid lands nowhere (SACOI's, in Corsica). The European situations
  are unchanged (checked injection by injection).
- January 2025 9:00: 84 GW of load, 3.7 GW imported, nuclear at 48 GW, 1.9 GW
  shed in 225 kV pockets; 28 contingencies leave an overload (38 above 95 %),
  at the outlets of Chooz B and Golfech, around Marseille, Lyon and Paris.
  July 13:00: 58 GW, 2.7 GW exported; 8 contingencies, at Penly's outlet, in
  the Maurienne valley towards Italy and at Calais – Dunkirk.
- **Context tab for France alone**: the neighbours a rebuilt situation
  exchanges with count toward the map's two zones, and a network covering
  France alone keeps Carte-Front's France frame — France one pie, its six
  exchanges at the neighbours' badges, net imports / exports on the card,
  *Situation — France* (until its regions are inferred, next point).
- **RTE regions for France alone**: a France-only network whose substations
  carry no `regionCvg` — the PyPSA France grid, its real hours, the France
  EHV Matpower cases — now draws Carte-Front's region mesh (seven pies, the
  transfers between them, each region's exchanges with the neighbours)
  instead of one pie, and the bundle's own situation gets a Context tab.
  Each substation takes the region RTE tags its RTE substation with (the
  France THT grids, `resources/rte_region_points.json`): named by the RTE
  code of its lines (`CHOO2L72LONNY`) for 716 of 1 067, else that of the
  nearest RTE substations. RTE's regions are its own — Boctois (Nogent's
  outlet) is NANCY's, Gauglin (Belleville's) NANTES' — and the names get them
  right. On 14 January 9:00, Paris region imports 12 GW, 6.4 from Nantes.

### PyPSA-EUR — every large unit at its measured output (ENTSO-E)

- A dispatch on observed figures shared each country's production of a type over its
  plants by capacity — every reactor of France at the same 80 %. New
  `fetch_entsoe_units.py` downloads the same hours **unit by unit** from the
  **ENTSO-E Transparency Platform** (*Actual Generation per Generation Unit*,
  art. 16.1.A: every unit of 100 MW or more), generation minus what it draws,
  per control area (Germany's four TSOs). The API's free token is read from a
  file or `ENTSOE_API_KEY` and travels in a request header — never in a URL,
  a log or the output.
- `match_power_plants.py` records the plants' **ENTSO-E codes** (`eic` in
  `power_plants.json`; the matching itself is unchanged): 152 French plants
  (94.5 GW), 755 in the European bundle (383 GW).
- `build_situation.py --units`: a plant whose units ENTSO-E measures keeps its
  **own output** — a reactor in outage stays off (14 January: Chinon 1,
  Civaux 1, Cruas 3, Flamanville 1, Paluel 3, Penly 2), the others at what
  they produced — and only the rest of each type's production is shared by
  capacity, so national totals stay as observed. A unit counts for the plants
  of its own country and type that list its code, on one bus: the few codes
  the database gives to plants far apart place nothing, and one code for a
  whole nuclear plant (Paks, Mochovce, Beznau) is shared among its reactors.
  The optimal dispatch inherits it — each reactor and dam capped at its own
  output.
- The situations are rebuilt on them. The European networks place 484
  of the 723 units ENTSO-E measures in January (166 of 222 GW) and 487 of 731
  in July (86 of 123 GW) — all of France's reactors; most Italian, Czech and
  Bulgarian plants have no code in the database. Real outputs put Chooz B,
  Golfech and Penly at full power, and their outlets into the French N-1
  tables; the European tables move by a few contingencies (107 in January,
  33 in July).
- The Context tab credits ENTSO-E beside Energy-Charts and powerplantmatching,
  each licence after the sources it covers.

### Game Mode — Matpower dataset re-graded after `expert_op4grid_recommender@0.3.3.post1`

- **Bumped `expert_op4grid_recommender` `0.3.0.post1` → `0.3.3.post1`** (hotfix
  for the alphaDeesp empty-`red_loops` crash, see
  ainetus/Expert_op4grid_recommender#124).
- **Re-graded the France RTE Matpower difficulty dataset** with the fix: the
  fatal traceback had hit 42 of 901 contingencies (4.7 %), truncating action
  discovery and overestimating difficulty. Re-grading moved all 42 out of
  `hard` (`hard → easy` 21, `hard → medium` 21, none the other way). Tier split
  **440/368/62 → 461/389/20** (easy/medium/hard), same 870 scenarios, identical
  ids. Player bundle (`frontend/src/game/matpowerScenarios.json`) regenerated;
  109/109 frontend tests green.

### Game Mode — unique session names + lever-simulation feedback

- **Duplicate session names are blocked.** `GET /api/game/player-sessions` now
  returns the concrete `session_names` (sorted) alongside `session_count`. The
  config screen auto-suggests the first *free* `<player> — session <n>` index
  over the recorded names (so a re-play never re-suggests an existing name —
  the old count-plus-one heuristic collided when the indices had gaps), and a
  name that already exists **disables ▶ Start** with an inline warning (the
  shared base keys retentions by session name, so a duplicate would merge two
  runs).
- **Beginner-assistance lever hints show simulation feedback.** Double-clicking
  a most-used lever now shows a per-row **⏳ simulating… → ✓ simulated**
  transition and **blocks a redundant re-run** — "simulated" is read from a new
  `simulatedActionIds` set on the game-bridge snapshot, so a lever also flips ✓
  when its action arrives through the recommender's suggestions, and a failed
  run self-clears. `gameBridge.requestLeverInteraction` is now awaitable so the
  panel can drive the transition.
- **Injection levers simulate with the default incremental delta.** Redispatch
  / load-shedding / curtailment levers (`redispatch:` / `ls:` / `rc:`) map to
  the backend dynamic-action id and simulate with no `target_mw`, so
  `_create_dynamic_actions_if_needed` applies the default incremental injection
  delta — a double-click runs them straight away instead of degrading to
  inspect. Only PST / raw `gen_p:` / `load_p:` levers still degrade (a tap /
  signed setpoint is required).

### Dependencies — lift the pypowsybl upper bound

- **`pypowsybl` is no longer capped below 1.15** (`pyproject.toml`). The earlier
  `>=1.13.0,<1.15` pin assumed pypowsybl 1.15 shifted the
  `test_independent_actions_simulation` flow deltas beyond the committed
  baseline's ±1 MW tolerance (PR #99). Re-verified against pypowsybl 1.14, 1.15
  and 1.16 on the small test grid: all three reproduce
  `expert_backend/tests/baseline_scenario.json` within tolerance (max abs delta
  0.0 MW, no COUCHY632 Q sign-flip), so the baseline needs no regeneration and
  the constraint is now `pypowsybl>=1.13.0`. The floor stays at 1.13.0 because
  the oldest supported pypowsybl also bounds the IIDM schema the shipped game
  networks may use (`scripts/game_mode/test_rte7000_game_mode.py`).

### Game Mode — France THT difficulty-graded scenario family

- **New scenario family on the opening screen** — a top-level **Mode** choice
  picks between **European grid — demo** (the existing reference studies) and
  **France THT — graded**: **656** N-1 scenarios on 4 reconstructed real French
  THT (≥ 200 kV) operating points, graded **easy (453) / medium (79) / hard
  (124)** by the expert model's solvability at the 95 % monitoring factor
  (easy = a suggested unitary action resolves; medium = a first-identified
  combination does; hard = neither). Non-antenna scenarios only.
- **Sample by level** — in France THT mode the player picks a difficulty and a
  number of cases; `sampleRte7000(difficulty, n)` draws that many across the
  graded pool, round-robined over the distinct grid snapshots. `GameStudy` data
  ships in `frontend/src/game/rte7000Scenarios.json` (imported by the small
  `rte7000Presets.ts`); a Python CLI (`scripts/game_mode/sample_rte7000.py`)
  mirrors it. See [`docs/features/game-mode-rte7000-tht.md`](docs/features/game-mode-rte7000-tht.md).
- **Dates hidden** — each grid lives under an opaque hash folder and scenario
  titles carry only month + weekday + hour-period; the real timestamp stays
  inside each `network.xiidm` `case_date` and in a private mapping. Reference
  solutions stay server-side, never in the player-facing sampler output.
- **Bundled data** — each ~8.8 MB `network.xiidm` ships as a gzip+base64 text
  file (`network.xiidm.gz.b64`, ~1.1 MB, no Git-LFS needed), decoded at image
  build (`scripts/game_mode/decode_tht_grids.py`); per-grid `grid_layout.json`
  is derived from the France-shaped RTE layout for rendering.

### Game Mode — simplified landing page, per-network preview, bucket-backed persistence

- **Config screen redesign** — the start screen now leads with a simple landing:
  **player name → auto-filled session name → beginner-assistance toggle →
  ▶ Start session**, with a summary of the configured studies and a map of the
  network to be played shown below. The per-study timer, action cap, difficulty
  and the full study editor moved behind a **⚙ Configure settings** toggle so a
  participant arriving on the HuggingFace Space can start in three fields.
- **Default session name** — auto-filled to `<player> — session <n+1>`, where
  `n` is the player's existing session count in the shared base, via the new
  `GET /api/game/player-sessions` (`player_session_count` in
  `services/game_solutions.py`). Editable; a name the player types is never
  overwritten. Falls back to `session 1` when the backend is unreachable.
- **Per-network preview maps** — the landing page shows each grid's network the
  way the "Network (N)" NAD does fully zoomed out: voltage levels positioned
  from `grid_layout.json` (north up) with the transmission lines drawn as edges,
  the ≥350 kV backbone red and lower voltages green (the colour-blind-safe
  Okabe-Ito vermillion / bluish-green pair).
  `scripts/game_mode/gen_network_previews.py` reads the line topology straight
  from `network.xiidm` (the `voltageLevelId1/2` attributes — no pypowsybl
  needed) into `frontend/public/game/preview-{medium,high}.svg`; when a grid's
  network file is an un-smudged Git-LFS pointer it falls back to a node-only
  scatter and never downgrades a committed edge map.
- **Bucket-backed shared base** — the solution base can now be persisted to a
  HuggingFace **Bucket** (or persistent storage) mounted read-write at `/data`
  with `COSTUDY4GRID_DATA_DIR=/data`. `_effective_base_dir` probes the
  configured root for writability and falls back to a container-local dir when
  the mount isn't ready, so a misconfigured/absent mount never turns a
  best-effort retention into an HTTP 500. See `deploy/huggingface/SETUP.md`.
- **Fixed: displayed network path snapping to the wrong grid.** In Game Mode
  the banner "Network Path" field (and Settings → Paths) sometimes showed the
  bundled `fr225_400` default while the study's grid was the one actually
  loaded. Cause: the async boot config hydration (`getUserConfig` →
  `applyLoadedConfig`) raced `loadGameStudy` and overwrote the study's paths
  with `config.json`'s. The hydration now skips the grid paths in Game Mode —
  the active study owns them — so the field always reflects the loaded grid.
- **Fixed: novelty bonus attributed to the global score instead of its
  scenario.** The results screen (`GameResults.tsx`) showed each solved
  study's `🌟 new +N` badge in the Result column, but the Score column next
  to it still displayed the bare per-study score — the bonus only ever
  appeared as a single lump sum tacked onto the already-averaged session
  final score ("80.5 + 60 = 140.5 with bonus"). The Score column now adds
  the bonus directly to the scenario that earned it, and the session-level
  "with bonus" figure is derived from those bonus-inclusive per-study totals
  (their mean) instead of a flat sum added after averaging. The twin-locked
  60/25/15 `scoring.ts` formula (and the Codabench-submitted JSON) are
  unchanged — this is a display-only fix.

### Game Mode — solution capitalisation: shared base, novelty bonus, usage-frequency feedback

Every remedial-action proposition a player retains (stars) at a study commit
is now **capitalised into a shared solution base**, mirroring the manoeuvre
IHM scenario base of `expert_op4grid_recommender` (per-context JSON records
under a persistent root, exact-duplicate dedup, free-text author
attribution). See `docs/features/game-mode-codabench.md` § "Solution
capitalisation".

- **Backend** — new `services/game_solutions.py` (pure file-IO store, no
  pypowsybl) + `POST /api/game/log-solution`. One record per unique
  proposition per `(network, contingency)` context; repeat retentions append
  to the record's `retentions` list. The store serializes its
  read-modify-write with a module lock and writes atomically
  (temp + `os.replace`), so concurrent commits can neither lose retentions
  nor double-award the novelty bonus. Novelty is judged on **magnitude-free
  unitary signatures**: injections contribute *levers* (`redispatch:<gen>`,
  `ls:<load>`, `rc:<gen>`, `pst:<pst>` — no MW/tap, so retuning a known
  lever is not novel but **mobilising a new lever is**), switch-operating
  actions (manual SLD maneuvers *and* catalogue couplings) decompose into
  `switch:<id>=<state>` / `load_p:` / `gen_p:` levers, and lever-less
  actions (line disco/reco) keep their `action:<id>` identity. Response carries
  the novelty verdict (**+20** bonus pts for a proposition with a never-seen
  lever, **+10** for a new combination of known actions), plus each retained
  action's past usage frequency in the base. Bonuses are **only paid when
  every retained action is effective** — it beats the baseline worst
  loading (or solves the study), and a combined `a+b` action must sit
  ≥ 1 loading-point (0.01 pu) below the best of its underlying actions;
  the frontend computes the per-action `effective` flag
  (`solutionLog.buildChosenActionRecord`), the backend gates the points
  and echoes `novelty.effective` so the UI can explain a withheld bonus. Store root:
  `COSTUDY4GRID_GAME_SOLUTIONS_DIR` → `COSTUDY4GRID_DATA_DIR/game_solutions`
  (set `COSTUDY4GRID_DATA_DIR=/data` on a Space with persistent storage) →
  repo-local `game_solutions/` fallback. Full pytest coverage in
  `test_game_solutions.py`; OpenAPI snapshot regenerated.
- **Frontend** — the game config screen now **asks for a player name**
  (required; it signs the retained solutions in the shared base, like the
  manoeuvre IHM author field). New `game/solutionLog.ts` computes the
  levers/payload (`buildActionLevers`, reusing `classifyActionType` and the
  `*_details` the App already publishes — the App.tsx publish effect now
  delegates to `buildChosenActionRecord`); `useGameSession` fires the log at
  every study commit (fire-and-forget: a failed log never blocks the game)
  and merges the async feedback into the study result — the session log is
  now *derived*, so late feedback still reaches the export. A **novelty
  toast** (`GameNoveltyToast`) tells the player right away when their
  proposition is brand new; the results screen shows the bonus **on top of**
  the (unchanged, Codabench-twin-locked) session score, per-study 🌟 badges,
  and the per-action usage-frequency feedback. CSV export gains a
  `novelty_bonus` column; the JSON schema change is additive (optional
  `solutionFeedback` per study, `schemaVersion` stays `1.0`).
- **Beginner assistance — community lever hints** — new
  `GET /api/game/lever-stats` aggregates, per (network, contingency)
  context, the unitary levers most mobilised across the stored base
  (weighted by retention events) and tags each with its equipment family
  (`voltage_level` / `branch` / `generation` / `load`). With the new
  config-screen **Beginner assistance** checkbox (default on), the
  collapsible in-play `GameHintsPanel` shows the top 5 for the current
  study — best-effort: no data or no backend simply hides the panel.
  Clicking a lever **pre-fills the Inspect field** (auto-zoom included)
  with the underlying element — catalogue `disco_`/`reco_` ids are
  stripped down to their branch id — through a new
  `gameBridge.registerInspector` / `requestInspect` pair, keeping App.tsx
  decoupled from game internals.

## [0.9.0] — 2026-07-09

Release **0.9.0** consolidates the 2026-07 full-repo-review revisions — the
de-ghosted recommender subsystem (**D1**), the API-contract machine-check +
`{detail, code}` error envelope (**D2**), shared-`Network` concurrency ownership
(**D3**), the two frontend-hub relief stages (**D4**), the single streaming +
notification pipeline (**D5**), the SVG element-adoption pipeline (**D6**),
deployment trust & reproducibility (**D7**), and the reproducible-data +
benchmark supply chain (**D8**) — and adds a follow-up pass of quick wins, the
Game-Mode session-log replay (**FU-2**), and a new docs-as-a-checked-artifact
gate (**D9**). Remaining tails are tracked in
[`docs/architecture/followups.md`](docs/architecture/followups.md).

### Backend performance & robustness (2026-07 quick wins)

- **QW11 — vectorised `_diff_switches`.** The action-vs-contingency switch diff
  ran a per-row `.loc` lookup (~85 k iterations on the France grid); it now uses
  pandas `.isin` membership + `reindex(fill_value=False)` on boolean columns.
  Guarded by `test_diff_switches.py`.
- **QW17 — single `Overflow_Graph` anchor + `reset()` completeness.** The output
  directory is now one constant (`services/paths.py::OVERFLOW_DIR`) instead of
  several ad-hoc joins, and every per-study cache added to
  `RecommenderService` is swept by `test_reset_completeness.py` so a field that
  is initialised but not cleared on reload fails a test (the class of leak that
  bit `_layout_cache`).
- **QW6 — no path leaks in error details.** The filesystem / config endpoints
  return a generic message with the real traceback `logger.exception`-logged,
  instead of `str(e)` (which leaked absolute server paths). Complements the D2
  envelope.
- **QW22 — legacy-analysis watchdog.** The legacy `/api/run-analysis` PDF-poll
  loop now has a deadline (`COSTUDY4GRID_ANALYSIS_TIMEOUT_S`, default 600 s) so a
  stuck computation can no longer pin the worker forever.

### Frontend (2026-07 quick wins)

- **QW14 — highlight pipeline no longer re-runs on every pan/zoom settle.** The
  driving effect's dependency array was narrowed from the whole `diagrams`
  object to the container refs + metadata indices it actually reads.
- **QW15 — LRU-capped action-variant diagram cache** (`ACTION_DIAGRAM_CACHE_CAP`)
  so the primed-diagram map can't grow unbounded across a long session.
- **QW19 — theme mirrored into detached popup windows**, kept in sync via a
  `MutationObserver` on the host document's theme attribute.
- **QW20 — `useModalKeyboard`** centralises Escape-to-close, a focus trap, and
  `role="dialog"` / `aria-modal`, wired into the confirmation, settings, and
  reload-session modals.
- **QW21 — frontend `console.log` ceiling** added to the code-quality gate
  (frozen at the current count and ratcheted down; D6's boost diagnostics were
  deliberately kept).

### Delivery & CI (2026-07 quick wins)

- **QW8 — per-PR recommender pin.** `recommender-pin.txt` pins
  `expert_op4grid_recommender` for the PR lanes so an upstream release can't
  silently turn a green PR red; a weekly `canary.yml` floats to latest and flags
  regressions early.
- **QW23 — single CI provider.** Removed `.circleci/config.yml`; GitHub Actions
  is the sole pipeline.
- **QW25 — Dockerfile hygiene.** Recommender pin, `HEALTHCHECK`, real `PORT`,
  dead-weight trim, and `scripts/extract_network_zip.py` that validates the
  zipped France grid is a real archive (not an unresolved Git-LFS pointer)
  before extraction.

### Game Mode — resilience + trusted replay

- **QW24 — mid-session recovery.** A study that fails to load no longer discards
  the completed ones: the loading overlay offers **Retry**, **Finish with N
  results**, and **Quit to setup**. A `presets ↔ overload-data` consistency test
  fails fast if a regenerated grid drops a preset contingency.
- **FU-2 — physically replayable session log.** `e2e_game_session.py --replay`
  re-derives trusted `finalMaxRho` / `solved` from a session log's recorded
  actions by re-driving the backend, writes a `reference.json` the Codabench
  scorer consumes, and flags divergence from self-reported numbers. Hermetic
  coverage in `scripts/game_mode/test_replay.py`.

### Docs as a checked artifact (D9)

- **`scripts/check_docs_tree.py`** gates the hand-maintained `CLAUDE.md`
  inventory: every directory-qualified path reference must resolve to a real file
  (with generated-artifact and referenced-as-removed exemptions), and rotting
  `file.py:NNN` line anchors are forbidden in favour of symbol anchors. The seven
  pre-existing stale anchors were converted; unit coverage + a real-repo
  self-guard live in `scripts/test_check_docs_tree.py`. See
  `docs/architecture/code-quality-analysis.md` §23.

### Tests + docs — coverage and reference for the 2026-07 deep revisions

- **New `test_api_errors.py`** (D2): direct coverage of the error envelope —
  `AppHTTPException`/`_code_for`, the three handlers, the security-critical
  "uncaught exception → generic 500 with NO `str(exc)` leak", the
  `ACTION_RESULT_UNAVAILABLE` discriminator reaching the client, and a
  response-validation-failure → generic-500 integration proof.
- **`test_service_concurrency.py`** (D3): added the streaming decorator's
  per-`next()` lock-release guard and the NAD-prefetch generation-staleness
  discard (the behaviour that replaced the deadlock-prone `join()`).
- **`test_api_endpoints.py::TestResponseModels`** (D2): the response models
  serialize the exact field set (no drop/add).
- **`test_overflow_path_filter.py`**: anchoring guards for the
  underscore-in-substation-name fix (segment match vs coincidental substring).
- **`apiError.test.ts`** (frontend): 409/`STUDY_BUSY` discriminator + the
  no-code (pre-envelope) fallback.
- **Docs**: `api_errors.py` / `service_lock.py` / `openapi.snapshot.json` added
  to the backend CLAUDE.md tree with an "API error contract" section + an
  updated "Adding endpoints" checklist (regenerate the snapshot); the new test
  files + `apiError.ts` documented in `tests/CLAUDE.md` and `frontend/CLAUDE.md`;
  root CLAUDE.md gains the error-contract / OpenAPI / concurrency conventions.

### Performance — QW2: `/api/run-analysis-step1` no longer blocks the event loop (2026-07 review)

- The endpoint ran seconds of synchronous pypowsybl / grid2op work inside an
  `async def`, freezing the entire event loop (every other request) for its
  duration. Changed to a sync `def` route so FastAPI dispatches it to the
  threadpool. One-keyword fix; guarded by
  `test_api_endpoints.py::TestEventLoopSafety`. The streaming analysis routes
  stay `async def` — they return a `StreamingResponse` immediately and their
  sync generators are already iterated in the threadpool.

### API contract — D2: machine-checked, one error envelope (2026-07 review, partial)

- **Unified error envelope**: `services/api_errors.py` installs FastAPI
  handlers so every error renders as `{detail, code}`. Uncaught
  exceptions become a clean `500` with a generic message (no more
  `detail=str(e)` leaking absolute server paths) + a server-side
  `logger.exception`. The post-reload `action-variant-diagram` failure
  the frontend branches on now carries an explicit
  `code="ACTION_RESULT_UNAVAILABLE"`; the 409 study-busy gate carries
  `code="STUDY_BUSY"`. `detail` is unchanged, so existing clients keep
  working — `code` is additive.
- **One frontend error extractor**: `frontend/src/utils/apiError.ts`
  (`extractApiError` / `apiErrorMessage` / `hasErrorCode`) replaced ~10
  scattered `err?.response?.data?.detail || '…'` reads across `App.tsx`,
  `useSession`, `useSldOverlay`, `ActionFeed`, `CombinedActionsModal`.
- **OpenAPI contract snapshot**: `scripts/check_openapi_contract.py`
  renders `app.openapi()` to the committed
  `expert_backend/openapi.snapshot.json`; `test_openapi_contract.py`
  diffs it in CI so any endpoint / request-/response-model / status
  change is a reviewable diff instead of silent drift from `types.ts`.
  Regenerate intentionally with `--write`.
- **Response models (seed)**: attached to the safe native-dict control
  endpoints (`recommender-model`, `restore-analysis-context`,
  `save-session`).
- Remaining (tracked in
  [`docs/architecture/api-contract-machine-check.md`](docs/architecture/api-contract-machine-check.md)):
  response models on the gzipped diagram/analysis endpoints, generating
  `types.ts` from the snapshot, and retiring the ~26 blanket
  `except Exception → 400` handlers.

### Concurrency — D3: ownership for the shared pypowsybl Network (2026-07 review)

- **Service-level re-entrant network lock** (`services/service_lock.py`)
  serializes the ~13 entry points that variant-switch the shared
  `Network` (all diagram/SLD getters + `run_analysis_step1` /
  `run_analysis` + `simulate_manual_action` / `compute_superposition`).
  Streaming endpoints hold it per-resumption via a per-`next()`
  iterator adapter so Starlette's threadpool hopping stays safe.
  `/api/config` holds it across the whole `reset → load → update`.
- **Study-mutation busy gate → HTTP 409**: `/api/config` and the three
  analysis entry points refuse a second concurrent study operation
  instead of queueing it behind seconds of work.
- **Bounded variant lifecycle**: contingency variants on the shared
  Network are now LRU-capped (`MAX_CONTINGENCY_VARIANTS`) with
  `remove_variant` on eviction — previously they grew without bound
  within a session.
- **Fixed the unguarded variant switch** in
  `diagram_mixin._get_contingency_flows` (added the missing
  try/finally) so an exception can't leave the shared handle stuck on a
  contingency variant.
- **Fixed a latent reset/prefetch deadlock**: `reset()` no longer joins
  the NAD-prefetch worker (which now takes the same network lock);
  staleness is handled by a `_prefetch_generation` counter instead.
- Full rationale in
  [`docs/architecture/shared-network-concurrency.md`](docs/architecture/shared-network-concurrency.md).
  Covered by `test_service_concurrency.py` +
  `test_api_endpoints.py::TestStudyMutationBusyGate`.

### Architecture — D1: de-ghosted the pluggable-recommender subsystem (2026-07 review)

- **Explicit composition replaces import-time monkey-patching.**
  `RecommenderService` now inherits `ModelSelectionMixin` directly;
  `update_config` / `reset` call `_apply_model_settings` /
  `_reset_model_settings` themselves; and the single, model-aware
  `run_analysis_step2` lives on `AnalysisMixin` (delegating to new
  `_run_step2_discovery` / `_enrich_step2_results` helpers). The
  `expert_backend/recommenders/_service_integration.py` module — which
  rewrote the service class as a side-effect of importing the package —
  was **deleted**, along with the shadowed ~190-line legacy step-2
  generator it had been mirroring.
- **Fixed the `antenna_meta` mirror-drift bug**: the islanded-pocket
  metadata added to the legacy generator in `2dd2ced` never made it
  into the production (monkey-patched) generator, so the frontend's
  AntennaNotice was dead in production. The unified generator emits it
  again; guarded by a regression test
  (`test_model_composition.py::test_result_event_restores_antenna_meta_from_discovery`).
- **Rescued the orphaned root `tests/` package** (8 files, 144 test
  functions — collected by no pytest config and no CI) into
  `expert_backend/tests/`, merging the `test_recommenders_registry.py`
  filename collision and rewriting `test_service_integration.py` as
  `test_model_composition.py`. The rescue immediately caught a real
  bug: the overflow-path filter's segment scan split action ids on
  `_`, so substation names *containing* underscores (`VL_LOOP`) never
  matched and UUID-prefixed coupling actions were silently dropped —
  fixed in `overflow_path_filter._action_touches_path`.
- Docs updated across both CLAUDE.md trees, `docs/backend/README.md`,
  `docs/backend/recommender_models.md` and the README file tree.

### Performance — Analyze & Suggest on the 2-vCPU Space (30 s → 75 s regression)

- **Step-2 result payload no longer ships full-grid per-branch arrays.** Each
  combined-action pair carried `p_or_combined` / `p_ex_combined` — one float per
  line of the grid (~6–8k) × ~100 pairs ≈ **29 MB** on the European grid — that
  the frontend never reads (`CombinedAction` uses only betas / max_rho /
  rho_before / rho_after; session-reload rebuilds them as `[]`). New
  `services/analysis/combined_pairs.slim_combined_actions_for_payload()` empties
  them at the step-2 API boundary. On the reported case (`eu-pyrenees`): payload
  **29 269 KiB → 267 KiB**, `sanitize_for_json` **2.57 s → 0.01 s**, and the
  "Other (network / streaming)" bucket **3.80 s → 0.51 s** — plus a proportional
  cut to the real browser transfer. Covered by
  `tests/test_combined_actions_payload_slim.py`.
- **Reassessment forced serial on the Space** via
  `EXPERT_OP4GRID_REASSESSMENT_PARALLEL=0` in the `Dockerfile`. The library's
  new container-aware detection already picks serial on 2 vCPUs; the env pin
  makes it explicit. (The 47 s assessment was ~10 worker threads over-subscribing
  2 vCPUs, each cloning a full network — see the `expert_op4grid_recommender`
  changelog.)
- **New benchmark** `benchmarks/bench_analyze_suggest.py` drives the exact
  `/api/config → step1 → step2` path via `TestClient` and prints the UI
  execution-time breakdown with "Other" decomposed (discovery-overhead /
  sanitize / transport); `--serial`, `--compare`, `--tier`, `--study`. Full
  write-up in `docs/performance/history/analyze-suggest-2vcpu.md`.
- The step-2 `result` event now also carries `reassessment_parallelism`
  (`{parallel, workers, cores_available, n_actions}`) so a client can confirm
  serial vs parallel and on how many effective cores.

### Compatibility with the `expert_op4grid_recommender` typed-pipeline refactor

- **`run_analysis_step1` now tolerates the library's new single-value return.**
  Upstream `expert_op4grid_recommender` replaced the analysis pipeline's
  `(res_step1, context)` 2-tuple with a single `AnalysisContext` (proceed) or
  `AnalysisResult` (no-overload short-circuit). `AnalysisMixin.run_analysis_step1`
  now normalises both shapes via `_normalize_step1_outcome`, so the backend
  keeps working against both the legacy and the refactored recommender releases
  (same version-tolerance pattern as `_upstream_step1_supports_prebuilt_obs`).
  The `AnalysisContext` / `AnalysisResult` dataclasses keep a dict-compatible
  view, so every `context[...]` / `result.get(...)` access in the service layer
  is unchanged.

### SLD readability & loading coherence on the PyPSA grids

Three related fixes for the Single Line Diagram on the PyPSA-EUR grids,
where equipment carries both a raw IIDM id (`relation_8423569-225`) and a
friendly operator name (`MARSIL61PRAGN`):

- **Feeders labelled by the far-end voltage level.** Branch feeders now
  show the name of the voltage level at the OTHER end of the line (e.g.
  `MARSILLON 225kV`) instead of pypowsybl's raw IIDM branch id, with a
  `1`/`2` index kept when several parallel circuits reach the same far-end
  VL. Falls back to the branch's own name, then to the raw id, so
  already-readable grids are untouched.
- **Overload halo now shows on the extremity SLD.** The N-1 overload halo
  was missing on the constrained feeder because the overload list uses
  grid2op friendly names while the SLD cells are keyed by IIDM id; the two
  are now bridged so the halo lands on the right feeder.
- **The "after" loading of a line opened at one end is now explained.**
  When an action opens the overloaded line at one end, the card showed e.g.
  33 % while the SLD / NAD drew zero flow. That is not a bug — a line open
  at one end carries no active power (what the diagrams draw) but its
  capacitance still draws real reactive charging current at the live end,
  which the current-based loading reflects. The value is kept and annotated:
  the card now adds *"open one end · 16.8 MVAr capacitive"* so it reads as
  charging current, not a residual overload.

Implementation: every SLD endpoint now returns a `feeder_labels` map
(`build_feeder_labels`); the frontend relabel + overload-bridge live in
`utils/svg/feederLabels.ts` + `hooks/useSldFeederRelabel.ts`; the charging-
current annotation is `build_half_open_reactive` / `half_open_overload_notes`
surfaced as `half_open_overloads` on the action result and rendered by
`ActionCard`. See
[`docs/features/sld-diagram-feeder-labels.md`](docs/features/sld-diagram-feeder-labels.md).

### Direct SLD editing — switches & injections without a mode toggle

The interactive Single Line Diagram editor is now reachable straight
from the opened diagram and covers loads / generators as well as
breakers:

- **No "Manual action" button.** Edit mode is implicit: an open SLD on
  an editable tab (N-1 or post-action) is always editable, and closing
  the overlay is what returns it to read-only. Breakers / disconnectors
  are clickable immediately; each modifiable load / generator has its
  NAME rendered as a dark-blue button (same look as the former "Manual
  action" button) inviting a click — branches and busbars are never
  recoloured.
- **The overlay auto-sizes to the diagram** on open, so the whole
  voltage level is visible without manual expansion (the operator can
  still shrink it; a manual resize sticks until the next diagram loads).
- **The maneuver panel stays collapsed** until the first switch or
  injection change is staged, then lists the staged switch toggles and
  injection retunes together.
- **Editable load / generator active power.** Clicking a load or
  generator opens a floating bubble showing its current setpoint and —
  for a generator — its **Pmin / Pmax** capability range and energy
  source. The operator types a new MW value (rounded to one decimal;
  generator values are clamped to the capability range) and it is staged
  alongside any switch toggles in the same maneuver panel. A combined
  retune (a generator AND a load at the same VL) now highlights **both**
  affected feeders on the SLD, not just one. **Simulate action** runs the
  combined switch + injection edit as one manual action, exactly like a
  topology maneuver.

Implementation: every SLD endpoint now stamps an `injections` baseline
(mirror of `switch_states`) via `extract_vl_injections`; the user-built
`action_content` carries `gens_p` / `loads_p` straight through the
existing `set_gen_p` / `set_load_p` simulation path, with a generalised
`build_manual_action_description` naming the combined action. New
interaction-log events `sld_injection_staged` / `sld_injection_removed`.
See [`docs/features/sld-topology-edit.md`](docs/features/sld-topology-edit.md).

### Co-located voltage-level disks no longer overlap on the NAD

Substations modelled at several voltages (225/400 kV, 380/400 kV, …) had
their voltage-level buses placed at near-identical OSM coordinates, so on
the network diagram their disks overlapped and the inter-voltage
transformer rendered as a stray "ghost" ring beside the station. Fixed in
two parts:

- **`svgBoost.ts` node-boost ceiling lowered `250 → 60`.** Continent-scale
  layouts (`eur*`) computed a ~110× boost purely from their wider extent,
  blowing the fixed `r = 27.5` busnode up to a ~6 040-unit diameter — wider
  than the median substation spacing. `60` is the largest boost confirmed
  legible (the value `fr225_400` already computes), so every France grid
  (all ≤ 60) is untouched while the European disks halve to ~3 280 units.
- **New `scripts/pypsa_eur/separate_voltage_levels.py`.** Keeps the
  highest-voltage VL anchored and pushes each lower-voltage VL into the
  largest open angular gap by one boosted disk diameter (+30 %), with the
  separation derived per network from the mirrored boost math. Regenerated
  `grid_layout.json` for `eur220_225_380_400`, `eur380_400` and
  `fr225_400` (`fr400` is single-voltage). Full write-up:
  [`docs/data/voltage-level-separation.md`](docs/data/voltage-level-separation.md).

### Interactive voltage-level disks on the network diagram

The voltage-level disks of the NAD (Network, Contingency and Remedial
Action tabs) are now directly interactive:

- **Hover** surfaces the VL name as a lightweight floating tooltip while
  the on-diagram labels are hidden (the `🏷 VL` toggle), so the name is
  recoverable without turning the labels back on.
- **Single-click** selects the VL — it fills the Inspect field and
  auto-zooms / highlights it, exactly as typing the name in the Inspect
  box would.
- **Double-click** opens the VL's Single Line Diagram overlay.

Implemented as a single delegated listener set per diagram container
(`utils/svg/vlInteractions.ts`), deliberately engineered to leave
rendering and pan/zoom fluidity untouched: no per-node or per-frame
work, a static CSS pointer-cursor affordance, and full reliance on the
existing `.svg-interacting` hit-test cull so nothing runs mid-gesture.
A click is distinguished from a pan by pointer travel, and the single-
click action is deferred briefly so a double-click pre-empts it. This
supersedes the former native `<title>` tooltip (`utils/svg/vlTitles.ts`).

### Editable MW setpoint in Manual Selection and Explore Pairs tables

Injection-based remedial actions (redispatch, load shedding, curtailment)
now expose **editable MW columns** in two previously static table surfaces:

- **Manual Selection score table** (`ActionSearchDropdown`): redispatch rows
  render a "Δ MW" column with a signed-delta input (mirroring the ActionCard
  editor), clamped to `[-max_lower_mw, +max_raise_mw]`. Computed rows
  default to the simulated `delta_mw`; non-computed rows start empty. Edits
  sync through the shared `cardEditMw` state so the ActionCard and the
  score-table row stay in lock-step. Row clicks add (with typed delta as
  `target_mw`) or re-simulate (when the delta differs from the stored value).
- **Explore Pairs tab** (`ExplorePairsTab`): all injection rows (LS,
  curtailment, redispatch) now render an editable MW input. LS/curtailment
  inputs are bounded `[0, mwStart]`; redispatch inputs use signed-delta
  bounds. The per-row Simulate button forwards the edited value as
  `targetMw` to `api.simulateManualAction` via `CombinedActionsModal`.

No backend changes required — the existing `target_mw` parameter on
`POST /api/simulate-manual-action` already handles signed deltas for
redispatch and absolute targets for LS/curtailment.

### Internal / maintainability

- **Code-quality gate hardened** — mypy now gates at 0 (via a
  `TYPE_CHECKING` shared-state base for the recommender mixins), plus
  frontend + backend test-coverage floors and backend cyclomatic-
  complexity / nesting / return-annotation ratchets. See
  `docs/architecture/code-quality-analysis.md` §§17–21.
- **Planned — decompose the "ceiling-rider" hot files.** Several modules /
  components now ride their (tightened) size/complexity ceilings with thin
  margins: `simulation_mixin.py` (1110/1150), `VisualizationPanel.tsx`
  (1407/1450), `_run_analysis_step2_with_model` (226/240). Investigated and
  scoped per target in
  [`docs/proposals/decompose-ceiling-riders.md`](docs/proposals/decompose-ceiling-riders.md)
  so the splits land deliberately rather than under gate pressure.

## [0.8.0] — 2026-06-17

Feature-rich release that broadens the **remedial-action vocabulary**
(generation redispatch, GST estimation for injection actions, interactive
SLD topology editing), consolidates the **operator UI** (light / dark theme,
a shared Action-Filter ring strip, a readability-first collapsible sidebar,
a tiered notice pill, a per-stage execution-time breakdown, inspect-by-name),
and ships two **new ways to run the tool**: a timed, scored **Game Mode**
(`?game=1`, Codabench-ready) and a one-container **online deployment**
(HuggingFace Docker Space, same-origin SPA + backend). Paired with
[`expert_op4grid_recommender`](https://github.com/marota/Expert_op4grid_recommender)
**0.2.4** (the GST / superposition tests require it); from this release on, CI
always tracks the latest published recommender release rather than a pinned
version (see `.github/workflows/test.yml` / `.circleci/config.yml`).

### Generalized Superposition Theorem (GST) for combined-pair estimation

The combined-pair **estimation** (`POST /api/compute-superposition`, Explore
Pairs tab) now supports pairs that involve an **injection** action — load
shedding, renewable curtailment, redispatch — not just topology actions. This
plugs the recommender library's GST (`compute_combined_pair_gst`) into Co-Study.

- **Backend** (`services/`):
  - `simulation_helpers.is_injection_action(action_id, dict_action, classifier)`
    — new detector (id prefix + classifier type), kept in sync with the library.
  - `simulation_mixin.compute_superposition` — computes `act1_is_injection` /
    `act2_is_injection`, no longer bails out with "cannot identify elements" for
    an injection action (they carry no topology element), and forwards the flags
    to `compute_combined_pair_superposition` (GST path). The injection action is
    returned with `beta = 1.0`, so `compute_combined_rho` /
    `_augment_superposition_result` work unchanged.
- **Frontend**:
  - `CombinedActionsModal` — `hasRestricted` is now always `false`; LS /
    curtailment / redispatch are estimable.
  - `ExplorePairsTab` — removed the "load shedding / curtailment cannot be
    combined for estimation" caveat banners.
- **Tests**: new GST cases in `expert_backend/tests/test_superposition_service.py`
  (topology+injection, injection-first, injection+injection, `is_injection_action`).
- **Diagnostic**: `scripts/gst_estimation_vs_simulation_small_grid.py` — a
  library-level (no running backend) reproduction of the GST estimate-vs-
  simulation behaviour on the small grid, including a direct-DC exactness proof
  showing the AC est-vs-sim gap is AC-nonlinearity (0 MW error in DC), not a bug.
- **Docs**: `docs/features/combined-actions.md` documents the AC-anchoring of the
  GST estimate and how to read it (trust `target_max_rho`; the off-target global
  max can flip between near-equal low-flow lines; injection+injection is
  lower-confidence, with the measured `BEON` 5.6 % est vs 38.1 % sim example),
  and points to the library's "Known larger-error cases" catalog.

### Redispatching action type

End-to-end support for **redispatching** remedial actions (raise / lower a
dispatchable generator), mirroring the renewable-curtailment pipeline but
with an editable *signed* MW delta (default ±10 MW):

- **Backend**:
  - `services/analysis/mw_start_scoring.py` — new `redispatch` tag in
    `classify_action_type` + `mw_start_redispatch` helper, dispatched from
    `get_action_mw_start`.
  - `services/analysis/action_enrichment.py` — `compute_redispatch_details`
    (per-generator signed `delta_mw`, `target_mw`, `direction`), attached to
    `redispatch_`-prefixed actions in `analysis_mixin._enrich_actions` and in
    `simulation_mixin.simulate_manual_action`.
  - `services/simulation_helpers.py` — `compute_redispatch_setpoint`
    (`current ± signed delta`, floored at 0); `redispatch_details` added to
    `serialize_action_result`.
  - `services/simulation_mixin.py` — `_create_dynamic_redispatch` branch and
    redispatch-aware `_apply_target_mw_updates` (interprets `target_mw` as the
    signed delta for `redispatch_` actions).
  - `main.py` / `recommender_service.py` — `min_redispatch` +
    `redispatch_default_delta_mw` config plumbing.
- **Frontend**:
  - `types.ts` — `RedispatchDetail` interface, `redispatch_details` on
    `ActionDetail`, `'redispatch'` added to `ActionTypeFilterToken`.
  - `utils/actionTypes.ts` — `redispatch` filter token + label +
    `classifyActionType` branch (checked before the renewable bucket).
  - `components/ActionTypeIcon.tsx` — redispatch glyph (up/down arrows);
    `components/ActionFilterRings.tsx` — token in the action-type ring.
  - `components/ActionCard.tsx` — editable signed-delta MW input (allows
    negative values) + Re-simulate, cloned from the curtailment editor.
  - `components/ActionFeed.tsx` / `api.ts` — `redispatch_details` carried
    through the simulate / re-simulate result pipeline.

### Recommender action-type restriction

A new **Restrict to action types** control in the **Settings →
Recommender** tab scopes the recommender to a chosen subset of action
families. None selected = all families (the previous behaviour);
selecting one or more makes the recommender propose **only** those.
This addresses the long-standing confusion that setting `Min = 0` on a
family does **not** exclude it (Min is a floor, not a switch).

- **Frontend**: `allowedActionTypes` threaded through `useSettings`
  (state, hydrate, persist, `buildConfigRequest`), the `SettingsModal`
  Recommender tab, the `SettingsBackup` revert-on-cancel path, the
  session snapshot (`sessionUtils.buildSessionResult`) + restore
  (`useSession` / `restore-analysis-context`), and the config
  interaction-log replay payload — so the restriction stays
  fidelity-complete across Save / Reload and Settings-cancel.
- **Backend**: `POST /api/config` `allowed_action_types` →
  `config.ALLOWED_ACTION_TYPES` on the recommender service.

### Interactive SLD topology edit → manual action card

A new gesture lets the operator build a remedial action by clicking
switches on a Single Line Diagram, mirroring the `manoeuvre_ihm` tool
in `expert_op4grid_recommender`:

- **`✎ Manual action`** button in the SLD overlay header (visible on
  N-1 and post-action SLD tabs). Clicking it enters edit mode.
- **Target-topology preview** — each staged switch toggle triggers a
  debounced `POST /api/sld-topology-preview` call (new endpoint).
  Backend clones a throwaway variant, applies the overrides, and
  re-renders the SLD with `SldParameters(topological_coloring=True)`
  (no load flow). The frontend shows the preview in place of the
  baseline with stale-flow values greyed (`.sld-preview-stale`); the
  changed breaker keeps its dashed outline so the operator always
  sees WHERE the topology changed.
- **Interactive maneuver list** (`SldEditPanel`) — focus a single
  switch by clicking its row, remove one with `×`, remove a block
  via checkbox + `Remove selected (N)`, or `Reset` all.
- **Simulate action** — streams `/api/simulate-and-variant-diagram`
  (new optional `voltage_level_id` field auto-names switch-only
  actions: `"Manoeuvre manuelle sur <vl>: SW_A ouvert, SW_B fermé"`),
  the card lands in the Action Feed and the SLD overlay auto-focuses
  on its `ACTION` tab.
- **Combined-action support** — editing on a post-action SLD produces
  a combined card `<base>+user_topo_<vl>_<ts>`; the backend
  canonicalises combined ids (`"+"`-sorted) and `_require_action`
  aliases the raw ordering onto the canonical entry so the frontend
  fetch keys never desync.
- **Action-type filter** — `classifyActionTypes` (multi-bucket) is
  introduced so a single maneuver that opens a coupling AND a line
  (comma-joined description), or a combined card that opens one
  coupling AND closes another, passes BOTH the corresponding filters
  in the Action Feed / Action Overview / Combine modal / overflow
  pins.
- **Six new interaction events** declared in both `SPEC`
  (`specConformance.test.ts`) and `SPEC_DETAILS`
  (`check_standalone_parity.py`): `sld_edit_mode_toggled`,
  `sld_switch_toggled`, `sld_maneuver_removed`,
  `sld_maneuver_focused`, `sld_edit_reset`, `sld_topology_simulated`.

Full contract + test inventory in
[`docs/features/sld-topology-edit.md`](docs/features/sld-topology-edit.md).

### Sidebar readability refresh — collapsible feed, banner Clear, overload info bubble

- **Sidebar visibility gate** — the "Select Contingency" picker card
  and the "Remedial Actions" feed (renamed from "Simulated Actions")
  now flip together at the moment a contingency is committed. The
  picker folds away and the feed mounts, so the sidebar shows only
  the affordance relevant to the current stage of the workflow.
- **Sticky-banner Clear shortcut** — `SidebarSummary` grows a red
  `Clear` button next to the contingency label that routes through
  the existing "Change Contingency?" confirmation dialog when
  analysis state would otherwise be lost (clears directly otherwise),
  then makes the picker reappear. Emits a new
  `contingency_clear_requested { had_analysis_state }` interaction
  event.
- **Overload info bubble** — a `?` icon next to the Overloads label
  opens a hover popover listing N-state pre-existing overloads,
  hosting the per-N-1 monitoring checkboxes, the
  `monitor deselected` switch, and the monitoring-coverage hint.
  Together with the restored double-click-to-toggle gesture on the
  banner overload links themselves, the popover replaces the
  inline `OverloadPanel` card (the component file is kept on disk
  for unit-test backwards-compat but is no longer rendered).
- **Collapsible sidebar** — `AppSidebar` accepts a `collapsed` prop
  that shrinks the shell to a 32-px strip with an expand caret,
  giving the visualization panel the freed width. When collapsed,
  the `ActionFilterRings` strip rides along in the
  `VisualizationPanel` tab row on the left (testid
  `viz-panel-overview-filters`) so the overview filter remains
  reachable without re-expanding the sidebar. Emits a new
  `sidebar_collapsed_toggled { collapsed }` interaction event.
- **Test coverage** — new `AppSidebar.test.tsx`, extended
  `SidebarSummary.test.tsx` (Clear button, double-click toggle,
  info-bubble popover) and `VisualizationPanel.test.tsx` (inline
  filter strip gating). App-level integration tests in
  `App.contingency.test.tsx` rewired to the Clear-driven flow.

### Execution-time breakdown for the "Suggestions produced by …" line

- **Per-stage timing** for every two-step analysis run. The backend
  measures five stages — `step1_time` (contingency simulation +
  overload detection), `overflow_graph_time` (graph build phase),
  `action_prediction_time` (model `recommend()`),
  `assessment_time` (re-simulation of prioritized actions +
  combined-pair computation), `enrichment_time` (Co-Study4Grid
  post-processing) — and echoes them on the streaming NDJSON
  `result` event. The frontend additionally stamps a
  `wall_clock_time` from the "Analyze & Suggest" click until the
  result arrives. All six fields are persisted in saved sessions
  (`analysis.*`) and restored on reload so a re-opened study shows
  the same breakdown without re-running the analysis.
- **Compact ActionFeed reminder** — replaces the inline four-column
  row with a single "Suggestions produced by **\<model\>** in
  **\<X\>s** ⓘ" line where `X` is the wall-clock total. Hovering the
  underlined number opens a native tooltip listing every stage plus
  the `Other (network / streaming)` residual.
- **Overflow Analysis subtitle** — the iframe overlay
  (`services/overflow_overlay.py`) gains a
  `cs4g:overflow-meta` postMessage handler that injects a
  `Total execution time: <X>s` subtitle right below the sidebar
  `<h1>` filename.
- **Skip the duplicate contingency load flow** — the N-1 diagram
  fetch already runs the AC load flow on a contingency variant.
  `DiagramMixin._cache_obs_for_variant` now builds a
  `PypowsyblObservation` off the converged variant and stores it in
  `_cached_obs_n1` / `_cached_obs_n1_id` / `_cached_obs_n1_elements`.
  `AnalysisMixin.run_analysis_step1` validates the cache against the
  contingency variant ID + element list and forwards the obs to the
  upstream library through the new `prebuilt_obs_simu_defaut` kwarg
  so the LF runs **once** instead of twice (saves ~1-3 s per
  analysis on the French grid). Safety gate disables the reuse path
  when `DO_RECO_MAINTENANCE=True`. `inspect.signature` introspection
  keeps Co-Study4Grid working against pre-kwarg upstream releases.
- **Skip the maintenance-line scan when no reconnections are
  attempted** — upstream
  `expert_op4grid_recommender.utils.helpers_pypowsybl.get_maintenance_timestep_pypowsybl`
  now fast-exits with an empty action when `do_reco_maintenance=False`.
  Saves ~150-300 ms per run on large grids with many pre-disconnected
  lines (the function used to scan every disconnected line and
  `print` the full list, even though the result was informational
  only when the flag was off).
- See [docs/backend/recommender_models.md § Execution-time
  breakdown](docs/backend/recommender_models.md#execution-time-breakdown)
  and [docs/features/save-results.md § analysis](docs/features/save-results.md#analysis).

### Light / dark theme

A full **dark mode** for the whole interface, toggled from a sun / moon
button in the header and persisted across reloads:

- **Single source of truth**: every colour resolves from the
  `src/styles/tokens.{css,ts}` design-token palette, so theming is a
  token-swap rather than per-component overrides. A `useTheme` hook plus
  a tiny pre-mount script (run before React hydrates) avoids the
  first-paint flash; the "soft-background" trap and the full rationale
  are documented in [`docs/features/dark-mode.md`](docs/features/dark-mode.md).
- **Diagram + viewer theming**: a legibility pass across the NAD / SLD
  chrome (flow-value labels, VL-name toggle, inactive tab titles) and
  the interactive overflow viewer (edges, flow-label chips, the
  SELECTION box, the Hierarchical / Geo toggle) so the pypowsybl-rendered
  SVG and the injected overlay stay readable on a dark backdrop.
- **Tests**: `useTheme` hook, header toggle, and overflow-CSS dark-mode
  specs.

### Internal refactor — diagram-mixin decomposition

- **`services/diagram/action_patch.py`** (new): extracted the entire
  `/api/action-variant-diagram-patch` pipeline (~510 LoC) from
  `diagram_mixin.py` — the 280-line `get_action_variant_diagram_patch`
  orchestrator, the three patch helpers (`compute_vl_topology_diff`,
  `extract_vl_subtrees_with_edges`,
  `get_disconnected_branches_from_snapshot`), plus three private
  helpers (`_extract_convergence_status`, `_capture_action_snapshots`,
  `_unpatchable_response`) that keep the orchestrator under the
  function-LoC ceiling.
- **`services/diagram/obs_prewarm.py`** (new): extracted the
  post-contingency observation pre-warm helper
  (`build_prewarmed_obs`) — the seam that drives `_cached_obs_n1`
  so `run_analysis_step1` can skip the redundant LF.
- `diagram_mixin.py`: **1220 → 769 lines** (-451, 37% reduction).
  431-line buffer below the 1200 ceiling guarded by the code-quality
  gate. Test backwards-compat preserved: `_compute_vl_topology_diff`
  and `_get_disconnected_branches_from_snapshot` remain re-exported
  as static methods on `DiagramMixin` so the existing
  `test_diagram_patch_helpers.py` suite passes unchanged.
- New test files: `test_obs_prewarm_for_step1.py` (9 tests),
  `test_action_patch_module.py` (16 tests) cover the extracted
  surfaces.

### UI consolidation — sidebar Action Filter rings

- **Severity + action-type filters → shared `<ActionFilterRings>`
  strip** in the sidebar (replaces the inline category toggles +
  `All` / `None` bulk pills + action-type chip row that used to
  stack on the Action Overview header and inside each modal). The
  rings carry colour-coded severity pictograms (one per outcome
  bucket: solves overload / low margin / still overloaded /
  divergent or islanded) with single-click toggle + double-click
  solo, and uncoloured action-type pictograms (disco / reco /
  open / close / ls / rc / pst) with single-select toggle-off.
  Same rings host the **Max-loading threshold** spinner (compact
  3-digit-tight input, no leading glyph — ⚡ is now the Contingency
  pictogram). The Manual Selection modal, the Combine Actions
  modal, the Action Overview banner and the Overflow Analysis
  iframe all consume the same `ActionOverviewFilters` state so a
  card hidden in one place is hidden everywhere.
- **Bug fix — threshold filter wiring**. The Max-loading spinner
  was a silent no-op inside the Manual Selection score table and
  the Combine Actions Computed Pairs table because
  `rowPassesActionFilters` only checked the type ring and the
  severity bucket. Added the threshold predicate (simulated
  max-ρ → estimated fallback, matching the severity bucket's
  precedence) so the slider applies consistently across every
  surface that consumes the rings.
- **Notices relocation → discrete sidebar pill (`<NoticesPanel>`)**.
  The previous stack of up to five concurrent yellow banners
  overlaying the main window was replaced by a single dismissable
  pill in the sidebar header (`⚠ Notices N`) that opens an inline
  panel listing every active notice (action-dictionary info,
  monitoring coverage, recommender thresholds, additional lines
  to cut). The auto-dismiss-on-analysis-lifecycle rules
  (action-dict cleared on first simulated action, recommender-
  thresholds cleared on Step-2 pending) were dropped — operators
  now own the dismiss gesture via the × button on each card. The
  per-study re-arm (load-study / apply-settings) is preserved.
- **Pictogram refresh**. Lightning ⚡ now stands for **Contingency**
  across the sidebar (status line + "Select Contingency" picker
  card title); the pin 📍 + em-dash separator replaces the textual
  "Actions:" label in the rings strip (the wording lives in the
  hover tooltip on the pin). The Notices warning glyph changed
  from ⚠ → 🔔 to avoid clashing with the overload-pin ⚠ used on
  the Action Overview NAD; the low-margin severity uses a
  circle-exclamation pictogram (replaces the warning-triangle
  that clashed with overloads ⚠).
- **Overflow Analysis iframe pin toggle relocated**. The standalone
  `📍 Pins` toolbar button in `<VisualizationPanel>` was retired;
  the canonical pins on/off toggle now lives inside the iframe's
  **Action pins filters** header (always visible, dims the inputs
  when off). Wire format: new `cs4g:overflow-pins-toggled` envelope
  posts the new state up to the parent, which flips
  `overflowPinsEnabled` and re-broadcasts via `cs4g:pins`. The
  iframe's severity / action-type / Max-loading threshold widgets
  were removed — they live in the shared rings strip and travel to
  the iframe through the existing `cs4g:filters` envelope for
  pin-layer filtering only.
- **Modal layout — fixed-top anchoring**. The Manual Selection
  and Combine Actions modals anchor their card to a fixed
  viewport offset (`alignItems: flex-start; marginTop: 7.5vh;
  maxHeight: 85vh`) instead of centering on 50 %. Switching
  between Computed Pairs ↔ Explore Pairs or toggling a chip filter
  no longer makes the title + filter header hop up and down as
  the body grows / shrinks.
- **Manual Selection — wide layout stickiness**. The Manual
  Selection overlay used to collapse from the wide centered modal
  back to the button-anchored dropdown when a chip filter
  produced zero scored rows, which read as the modal closing
  mid-interaction. The wide layout now sticks for as long as the
  analysis has produced **any** scored action (a chip that filters
  the table to zero rows just surfaces the existing "no relevant
  action detected" warning + raw catalogue list).
- **Action classification fixes**. Extended the `classifyActionType`
  coupling regex from `/du poste\s+['"]/` to
  `/(?:du|dans le)\s+poste\s+['"]/` so TRO-coupler actions phrased
  `Ouverture OC '…' dans le poste '…'` are bucketed as
  open-coupling instead of disco. Added `aid.startsWith('reco_')`
  / `aid.startsWith('disco_')` short-circuits so the Action
  Overview pins always classify identically to the Action Feed
  cards (the previous mismatch caused reconnection / disconnection
  pins to disappear when the corresponding chip filter was
  active).

---

### Game Mode + Codabench benchmark

A timed, scored wrapper around the study workspace, **additive and inert
unless `?game=1`** is set on the frontend URL. A *session* is an ordered
list of *studies* (grid state + N-1 contingency); the player must remediate
each one with **at most 3 actions** before a per-study timer expires, then
advances. Results export a `game_session.json` that a
[Codabench](https://www.codabench.org/) competition scores and ranks.

- **`frontend/src/game/`** — `GameShell` (config → playing → results state
  machine, hosts the unchanged `<App/>` under a fixed HUD), `useGameSession`,
  `gameBridge` (a decoupling singleton mirroring `interactionLogger`: App
  registers a study loader + publishes the physical snapshot, the shell
  drives loads / reads results / enforces the action cap), `GameConfigScreen`,
  `GameHud`, `GameResults`, `scoring` (twin of the Python scorer:
  `60·R + 25·R·A + 15·R·T`), `gameLog`, `presets` (curated **solvable**
  fr225_400 contingencies), `types`.
- **App integration** — three touch points, all guarded by
  `gameBridge.isGameMode()`: `loadGameStudy`, a publish effect pushing
  `{ baselineMaxRho, chosenActions }`, and a cap on `wrappedActionFavorite`.
- **`scripts/game_mode/e2e_game_session.py`** — drives the real backend over
  the preset studies with a greedy operator and scores the session with the
  Codabench scorer (also verifies every preset stays winnable).
- Full contract in
  [`docs/features/game-mode-codabench.md`](docs/features/game-mode-codabench.md).

### Online deployment — HuggingFace Docker Space

A one-container image that serves the **frontend SPA same-origin** with the
FastAPI backend, so the tool runs as a hosted online game with nothing to
install:

- **`Dockerfile`** (+ `.dockerignore`) — multi-stage build: `npm run build`
  with `VITE_API_BASE_URL=""` (relative `/api/...`) and `VITE_GAME_MODE=1`
  (boots into the game shell), then a Python runtime serving API + built SPA +
  bundled sample grids on port 7860.
- **`main.py`** — optional `StaticFiles` mount of the built SPA
  (`COSTUDY4GRID_FRONTEND_DIST`), mounted **last** so every `/api/*` and
  `/results/*` route keeps priority over the catch-all; inert when the dist
  isn't present (local dev unaffected).
- **`api.ts`** — `VITE_API_BASE_URL` now selects same-origin (built) vs the
  standalone `http://127.0.0.1:8000` backend (dev / Vitest).
- **Overflow viewer served same-origin** (`overflow_overlay.py`, `main.py`)
  and `pinGlyph.js` shipped to the image so the iframe overlay never 500s
  when it's missing.
- Space README + step-by-step setup under
  [`deploy/huggingface/`](deploy/huggingface/). One running Space serves one
  player at a time (module-level singletons); duplicate the Space for more.

### Inspect elements by their displayed name

The bottom-of-tab **Inspect** field (and the Remedial-action overview search)
now match the **human-readable name drawn on the diagram** (e.g.
`LESQUIVE 400kV`), not just the raw element id. `utils/inspectables.ts`
(`filterInspectables`) is shared by every inspect surface (N / N-1 / action
tabs + overview) so they stay in lock-step, and the overview and tab inspect
fields were unified onto one component.

### Binary assets via Git LFS + transparent network decompression

- **Git LFS** (`.gitattributes`) tracks `*.zip` / `*.png` / `*.jpg` /
  `*.jpeg` so the repo can be pushed to a HuggingFace Space (whose git
  endpoint rejects non-LFS binaries). The 166 k-line PyPSA-EUR France
  `network.xiidm` is now shipped **compressed** as `network.xiidm.zip`.
- **`network_service`** transparently resolves and decompresses a zipped
  network on load (`_resolve_network_file` / `_extract_network_zip`): an
  explicit `*.zip` path, a missing `foo.xiidm` whose sibling `foo.xiidm.zip`
  exists, or a directory holding only a `.zip` all Just Work — the extracted
  `.xiidm` is cached next to the archive (temp-dir fallback when read-only).

### Shipped config defaults

`config.default.json` is now bundled and seeds first-run settings: the
fr225_400 France grid + action catalogue, per-action-type recommender minima
(incl. `min_redispatch`), `n_prioritized_actions`, monitoring factor, and the
pre-existing-overload threshold — so a fresh checkout (and the deployed Space)
opens on a working study.

### Polish & fixes

- **ActionCard header reshuffle** — the severity icon moves to the left
  of the title and the star / reject controls move to the card header's
  top-right, so a dense feed reads top-down at a glance.
- **Overflow info bubble** is no longer clipped behind the visualization
  panel (sidebar overflow-popover stacking fix).
- **Step-2 perf** — the action-assessment loop caches the equipment
  tables it re-reads per action and skips the curtailment recompute for
  `redispatch_` actions, trimming the per-action cost on large grids.

## [0.7.5] — 2026-05-12

Feature + polish release headlined by the **pluggable recommendation
models** integration (paired with `expert_op4grid_recommender`
0.2.2), plus a couple of operator-reported regressions and the
new **"Combined only"** pin filter that landed on the way.

### Highlights

- **Pluggable recommendation models** (PR #145 — paired with
  `expert_op4grid_recommender` PR #90 / 0.2.2). The analysis
  pipeline no longer hardcodes the expert system: it dispatches to
  any class implementing the `RecommenderModel` ABC. Three models
  ship out of the box — `expert` (default, identical to the legacy
  behaviour), `random` (sanity-check baseline that does NOT require
  the overflow analysis graph), `random_overflow` (samples within
  the expert-reduced action space). Selecting a model is a
  one-dropdown gesture in **Settings → Recommender**; the
  parameter inputs render dynamically from each model's
  `params_spec()`, and the **Compute Overflow Graph (step 1)**
  toggle is locked-on for models that require it and editable for
  the others. See [Plug Your Own Recommendation Model](README.md#plug-your-own-recommendation-model)
  for the third-party plug-in guide.
- **"Combined only" pin filter** on the Action Overview tab and the
  Overflow Analysis iframe. Pin-scoped filter that renders combined
  pairs plus their two constituents (dimmed for context) and drops
  every other unitary / un-simulated pin; the Action Feed cards
  remain unfiltered. Round-tripped through the existing
  `cs4g:filters` postMessage envelope so both surfaces stay in
  lock-step. See `docs/features/action-overview-diagram.md`
  §Filtering and `docs/features/interactive-overflow-analysis.md`
  §7.
- **Config-modal stale-write fix**. Switching the config-file path
  + clicking Apply now sends the freshly loaded config to
  `/api/config` (was sending the previous render's closure values,
  which the auto-save effect then persisted back into the new file,
  silently undoing the operator's selection).
- **PyPSA-EUR grid layouts** now use raw Mercator metres by default;
  the previous 8 000-unit rescaling forced pypowsybl VL circles to
  overlap in dense regions like Paris.

### Added

- **Recommender model registry** (`expert_backend/recommenders/`):
  - `registry.py` — `register` decorator + `build_recommender` /
    `list_models` / `get_model_class` API.
  - `random_basic.py` — `RandomRecommender` (canonical example,
    `requires_overflow_graph=False`); augments the action dictionary
    with on-the-fly synthetic reconnection / load-shedding /
    curtailment actions.
  - `random_overflow.py` — `RandomOverflowRecommender` (canonical
    example, `requires_overflow_graph=True`); samples uniformly
    inside the three-layer reduced pool.
  - `synthetic_actions.py` — shared helper used by both random
    recommenders to surface the same `reco_*` / `load_shedding_*`
    / `curtail_*` / `pst_*` synthetic actions the operator can
    type into the manual selection box.
  - `overflow_path_filter.py` — Layer 2 of the sampling filter
    chain (`restrict_to_overflow_paths`): narrows the candidate
    set to actions touching the dispatch / constrained / loop /
    hub paths. Conservative on failure (returns input unchanged).
    Includes `_resolve_node_to_name` polymorphic helper to handle
    `int`, `numpy.integer`, `str`, `numpy.str_`, `bytes`, and
    `None` distribution-graph node IDs across legacy and current
    builds.
  - `network_existence.py` — Layer 3 (`filter_to_existing_network_elements`):
    drops actions whose `VoltageLevelId` /
    `set_bus.lines_*_id` references an element that doesn't exist
    on the loaded pypowsybl Network. Fixes the "AUBE P4 case" where
    actions for the larger grid leaked through for a smaller grid.
  - `_service_integration.py` — side-effect module that attaches
    `ModelSelectionMixin` to `RecommenderService`, wraps
    `update_config` / `reset` to remember the operator's selection,
    and replaces `run_analysis_step2` with a model-aware generator
    that computes `needs_graph = requires_overflow_graph OR get_compute_overflow_graph()`.
- **`GET /api/models` endpoint** — returns the full list of
  registered recommenders with their `params_spec()`, label and
  capability flags. Frontend `api.getModels()` powers the
  **Settings → Recommender** dropdown.
- **`ConfigRequest` fields** — `model` (string id of the selected
  recommender) and `compute_overflow_graph` (boolean, operator-
  level toggle for step 1). The final `result` event of the
  step-2 NDJSON stream echoes both as `active_model` and
  `compute_overflow_graph` so the UI / replay logger see the
  recommender that actually ran (may differ from the requested
  `model` if the backend fell back to `expert` on an unknown id).
- **Saved session model echo** — `session.analysis.active_model`
  (backend ground truth, echoed in the step-2 result event) and
  `session.configuration.model` (operator intent at save time);
  same split for `compute_overflow_graph`. Legacy-default fallbacks
  (`"expert"` / `true`) on reload of older session dumps.
- **Frontend**: `ModelDescriptor` / `ModelParamSpec` types in
  `api.ts`, `recommenderModel` / `computeOverflowGraph` /
  `availableModels` state in `useSettings` (fetched once via
  `api.getModels()`), dynamic dropdown + locked-vs-optional toggle
  states in `SettingsModal`, action-card VL chip now reads
  `action_topology.voltage_level_id` for non-disconnection
  actions (so OPEN / CLOSE coupling cards land their double-click
  zoom on the correct voltage level).
- **"Combined only" pin filter** (Action Overview + Overflow
  Analysis iframe).
- **`docs/backend/`** subfolder — new `README.md` covering
  the backend at large (mixin architecture, data flow,
  conventions, endpoints, tests) and `recommender_models.md`
  (relocated from `docs/recommender_models.md`) covering the
  app-side integration + filter chain + step-by-step guide.
- **Plug Your Own Recommendation Model** section in the root
  `README.md` — built-in model table, three-layer filter chain
  walkthrough, three-step plug-in guide, cross-links to the
  library-side contract.
- **Backend tests**:
  `tests/test_recommenders_registry.py`,
  `tests/test_random_recommenders.py`,
  `tests/test_model_selection_mixin.py`,
  `tests/test_service_integration.py`,
  `tests/test_models_api.py`,
  `tests/test_network_existence.py`,
  `tests/test_overflow_path_filter.py`,
  `tests/test_action_enrichment.py`.

### Changed

- **`extract_action_topology` robustness**
  (`expert_backend/services/analysis/action_enrichment.py`):
  backfills empty `lines_or_bus` / `lines_ex_bus` / `gens_bus` /
  `loads_bus` from `dict_action[id].content.set_bus`, surfaces
  the action's `voltage_level_id` from upstream `VoltageLevelId`,
  and tolerates numpy arrays via a new `_is_meaningful_dict`
  truthy-check. Fixes the "pins all stack on `max_rho_line`"
  rendering observed when running the Random model on the small
  grid.
- **`build_recommender_inputs` propagation**: the expert-rule
  filter result (`context["filtered_candidate_actions"]`) is now
  forwarded to the DTO so sampling models actually see the
  filtered pool. Caught a silent bypass where
  `RandomOverflowRecommender` ran against the full action
  dictionary while the filter was running upstream.
- **`overview_filter_changed` interaction-log event** now carries
  a `combined_only` discriminator (pin-scoped Combined-only
  checkbox toggle).
- **README architecture tree** now shows the
  `docs/backend/ (README.md, recommender_models.md)` subfolder.

### Fixed

- **Settings modal stale-write on config-file switch** (config
  modal Apply / `handleLoadConfig` flow): `changeConfigFilePath`
  now returns the resolved `UserConfig`, and a new
  `configRequestFromUserConfig` helper derives the request shape
  directly from it. Both call sites in `App.tsx` use the fresh
  value when a config switch just happened. Regression test in
  `frontend/src/App.configUpload.test.tsx`.
- **PyPSA-EUR grid-layout rescaling**
  (`scripts/pypsa_eur/regenerate_grid_layout.py`). Default
  behaviour is now raw Mercator metres (span ≈ 1.4 M for the
  French grid); pass `--target-width N` to reproduce the legacy
  rescaled output with a warning below 500 000.
  `data/pypsa_eur_fr225_400/grid_layout.json` and
  `data/pypsa_eur_fr400/grid_layout.json` regenerated. Old files
  saved as `.bak.8000width` siblings.
- **Action overview pin localisation** for non-disconnection
  actions (Random / Random Overflow runs): pins are now anchored
  on the action's voltage level rather than the contingency
  `max_rho_line`.
- **`numpy.str_` comparison crash** in `_resolve_node_to_name`
  on legacy distribution graphs.

### Documentation

- **`docs/features/save-results.md`** — UPDATED: `model`,
  `active_model`, `compute_overflow_graph` fields in the JSON
  example, full field reference tables, new "Recommender model
  persistence" section covering the
  `session.configuration.{model,compute_overflow_graph}` /
  `session.analysis.{active_model,compute_overflow_graph}`
  split, Implementation Details + Testing updates.
- **`docs/features/interaction-logging.md`** — UPDATED:
  `model` and `compute_overflow_graph` added to `config_loaded` /
  `settings_applied` event details; `active_model` +
  `compute_overflow_graph` added to `analysis_step2_completed`;
  example `interaction_log.json` reflects the new fields; new
  "Pluggable recommender model" section cross-referencing
  `docs/backend/recommender_models.md`.
- **`docs/backend/README.md`** — NEW: backend overview covering
  architecture, mixins, data flow, conventions, endpoints, tests.
- **`docs/backend/recommender_models.md`** — NEW (relocated from
  `docs/recommender_models.md`): app-side integration + filter
  chain + step-by-step guide for plugging a third-party model.
- **`README.md`** — NEW "Plug Your Own Recommendation Model"
  section; corrected stale `docs/recommender_models.md` link to
  the new `docs/backend/` subfolder.

### Compatibility

- **`model` and `compute_overflow_graph` fields default to
  `"expert"` and `true`** at every entry point that lacks them
  (older session dumps, missing form values, third-party callers
  that didn't update their request shape) — byte-for-byte the
  same behaviour as 0.7.0.
- **Frontend dynamic UI from `params_spec()`** — adding a model
  requires zero UI code; the dropdown and the parameter inputs
  refresh automatically.
- **Step-2 NDJSON contract unchanged** — `active_model` and
  `compute_overflow_graph` are additive fields on the existing
  `result` event.
- **Requires `expert_op4grid_recommender>=0.2.2`** (for the
  `RecommenderModel` ABC, the `RecommenderInputs` /
  `RecommenderOutput` DTOs, the reusable reassessment phase and
  the idempotent `_run_expert_action_filter` helper). Older
  versions raise an `ImportError` from
  `expert_op4grid_recommender.models.base` on backend startup.

---

## [0.7.0] — 2026-05-05

Major feature release headlined by the **interactive overflow
analysis tab**, the **PyPSA-EUR European-wide grid pipeline**, and a
full **design-token migration** of the frontend. Sixteen merged PRs
since 0.6.5 plus the inline polish landed on the
``claude/interactive-overflow-analysis`` branch.

### Highlights

- **Interactive overflow analysis tab** (PRs #116, #122–#127). The
  static overflow PDF is replaced by a same-origin HTML viewer
  produced by upstream ``alphaDeesp/core/interactive_html.py``. The
  viewer carries:
  - Layer-toggle sidebar grouped into three sections — *Structural
    Paths* (Constrained path, Red-loop), *Individual entities
    properties* (Overloads, Low-margin lines, Hubs, Reconnectable,
    Non-reconnectable, Swapped flow, **Production nodes**,
    **Consumption nodes**) and *Flow redispatch values* (Positive /
    Negative / Null).
  - Hierarchical ↔ geographic layout toggle backed by a per-study
    cache.
  - Pin overlay synced with the Action Overview filters; single-click
    pins open the same `ActionCardPopover`, double-click drills into
    the SLD overlay.
  - Double-click on a graph node opens the substation SLD overlay
    via the existing `cs4g:overflow-node-double-clicked`
    postMessage.
  - Auto-installer for the graphviz `dot` binary on package install
    (PR #126), so a fresh checkout works without a manual
    ``apt install``.
- **PyPSA-EUR European-wide grid** (PRs #112, #117). Full pipeline
  in ``scripts/pypsa_eur/`` for generating XIIDM grids from PyPSA-EUR
  data, with calibrated thermal limits, an fr225_400 dataset, and
  pytest coverage (``test_build_pipeline.py``,
  ``test_calibrate_thermal_limits.py``,
  ``test_generate_n1_overloads.py``,
  ``test_regenerate_grid_layout.py``).
- **Design-token migration** (PR #120, three phases). New
  ``frontend/src/styles/tokens.{css,ts}`` is the single source of
  truth for colour, spacing, typography and radius. Code-quality
  gate now enforces ``FRONTEND_HEX_LITERAL_MAX = 0`` outside the
  token files.
- **Tiered warning system + diagram legend** (PR #122). Structured
  notice tiers (info / warning / critical) and an in-place legend on
  the Visualization panel; satisfies UI-critique recommendations
  #4–5.
- **Progressive-disclosure ActionCard** (PR #121). Severity icons
  drive a glanceable summary; details collapse / expand on demand.
- **Voltage-level names toggle** (PR #118). New ``🏷 VL`` chip flips
  visibility of pypowsybl's VL labels with `!important` CSS rules,
  with a native `<title>` tooltip fallback so the names stay
  reachable.

### Added

- **Interactive HTML overflow viewer** (PR #116):
  ``services/overflow_overlay.py`` injects the Co-Study4Grid pin /
  popover overlay into the upstream HTML; the React panel hosts the
  iframe via ``hooks/useOverflowIframe.ts`` (extracted from
  ``VisualizationPanel.tsx`` in this release).
- **Production / Consumption node filters** (this branch +
  ExpertOp4Grid 0.3.2.post1). Two new layers ``node:prod`` /
  ``node:load`` driven by the upstream ``prod_or_load`` + ``value``
  attributes ``build_nodes`` writes on every node, with a 1 MW
  absolute-value floor so passive substations (which carry
  ``prod_or_load="load"`` + ``value="0.0"`` by convention) don't
  flood the Consumption layer. Coral / lightblue circle swatches
  match the upstream node fillcolors.
- **Layer interaction logs** (PR #125). Six new event types
  surfaced by the overflow tab — ``overflow_layer_toggled``,
  ``overflow_select_all_layers``, ``overflow_node_double_clicked``,
  ``overflow_pin_clicked``, ``overflow_pin_double_clicked``,
  ``overflow_pins_toggled``, ``overflow_layout_mode_toggled`` — all
  emitted in the canonical replay log.
- **Voltage-level names toggle** (PR #118): per-tab `showVoltageLevelNames`
  state with a native `<title>` tooltip injected by
  ``utils/svg/vlTitles.ts`` so the operator can still read the VL name
  by hovering when labels are off.
- **Tiered notice system + diagram legend** (PR #122): the sidebar
  Notices pill ranks issues by severity; the new ``DiagramLegend``
  component sits inside the visualization panel and is reused by the
  overflow tab.
- **Progressive-disclosure ActionCard** (PR #121): redesigned card
  with severity icon, glanceable summary, on-demand expand for
  topology / load-shed / curtailment details.
- **PyPSA-EUR pipeline** (PR #117): one-command pipeline driving
  ``build_pypsa_eur`` → ``calibrate_thermal_limits`` →
  ``generate_n1_overloads`` → ``regenerate_grid_layout`` for any
  European country / voltage subset.
- **Reconnect actions on the fly** (PR #110): backend auto-creates
  ``reco_*`` actions for every disconnectable line so the operator
  can compose mixed disconnect + reconnect studies without editing
  the action JSON.

### Changed

- **Frontend design tokens** (PRs #120 phases A/B/C). Components,
  modals, hooks and SVG presentation attributes now consume the
  centralised palette. Token files are exempt from the hex-literal
  ceiling; everything else is gated.
- **VisualizationPanel decomposition** (this branch). 1654 → 1342
  lines after extracting ``InspectSearchField``,
  ``DetachedPlaceholder``, and the new ``useOverflowIframe`` hook —
  satisfies the ``FRONTEND_COMPONENT_MAX = 1500`` ceiling.
- **NoticesPanel popover** (PR #123): renders via React portal and
  wraps long unbreakable strings, fixing the sidebar overflow clip.
- **ExpertOp4Grid pin** bumped to ``0.3.2.post1`` (carries the
  Production / Consumption node layers).

### Fixed

- **Halo stacking on the Remedial Action tab** (PR #111). Flow
  delta freshness + halo z-order regressions surfaced after the
  PR #109 hook extraction.
- **f-string cleanup** (PR #113). Removed unnecessary f-string
  prefixes from static strings caught by ruff F541.
- **Target max rho on user-selected overloads** (PR #114). Estimation
  pair filter now matches the simulation contract.
- **Build extras** (PR #127). Restored ``[quality]`` extra under
  ``optional-dependencies`` after the migration to PEP 621.

### CI / tests

- **Parity layers build the standalone first** (this branch). All
  four parity layers (1 + 2 + 3a + 4) now run ``npm run
  build:standalone`` before the audit so they target the freshly
  generated bundle instead of the frozen
  ``standalone_interface_legacy.html``.
- **Gesture-sequence parser recognises ``reactExports.useCallback``**
  (this branch). The vite/rollup-bundled wrapper form is now matched
  the same as the bare ``useCallback`` source form, lifting gesture
  parity to 30/30.
- **Backend tests split** (this branch). The backend job is now two
  lanes: a fast lane (~720 tests, ~15 s, no graphviz) and a
  ``test-backend-graphviz`` lane gated behind both fast jobs.
  ``awalsh128/cache-apt-pkgs-action`` caches the graphviz install,
  saving ~8 minutes of ``apt-get update`` on every run.
- **Test fixture path generalisation** (this branch). The
  ``test_overflow_html_dim_logic.py`` fixture now derives its
  reference HTML path from ``Path(__file__).resolve().parents[2]``
  so the test runs on any checkout, with a ``pytest.skip`` guard
  for fresh checkouts where the graph hasn't been generated yet.

### Documentation

- **docs/features/interactive-overflow-analysis.md**: full
  architecture, attribute-tagging contract, layer-toggle UI, and
  the Production / Consumption filter machinery.
- **docs/features/interaction-logging.md** (PR #125): six new
  overflow-tab event types with replay-contract details.
- **Development-cycle retrospective** (PR #119, three commits):
  consolidated ExpertAssist-era retrospective covering PRs #1–#65,
  reconciliation of 0.5.0 features, and six mermaid diagrams of
  the four-phase development cycle.
- **CLAUDE.md / READMEs refresh** (PR #115).

---

## [0.6.5] — 2026-04-22

Follow-up release to **0.6.0** consolidating the SVG-DOM-recycling
perf work on the N-1 / Action tabs, the Action Overview filtering &
unsimulated-pin layer, the continuous code-quality gate with five
decomposition passes, and the second round of App.tsx hook
extractions (N-1 fetch + highlight pipeline).

### Highlights

- **SVG DOM recycling** (`/api/n1-diagram-patch`,
  `/api/action-variant-diagram-patch`): ~80 % faster N-1 / action
  tab switches on large grids by cloning the already-mounted
  N-state `SVGSVGElement` and patching only the per-branch delta
  instead of re-fetching & re-parsing the full 12–28 MB NAD SVG.
  See `docs/performance/history/svg-dom-recycling.md`.
- **Action Overview filters & unsimulated pins**: severity
  category toggles (green / orange / red / grey), threshold
  slider, action-type chip filter, and a new dimmed/dashed pin
  layer for scored-but-not-yet-simulated actions — double-click
  to simulate. Filter state is shared between the overview and
  the sidebar feed so both views stay in lock-step.
- **Code-quality gate + decomposition sweep**: new continuous
  reporter (`scripts/code_quality_report.py`) and CI gate
  (`scripts/check_code_quality.py`) driving five behaviour-preserving
  decomposition passes — `simulate_manual_action` (599 → 146 LoC),
  `compute_superposition` (285 → 108), `svgUtils.ts` (1807 → 60 +
  8 focused modules), `analysis_mixin.py` (1116 → 509 + 4 modules),
  `diagram_mixin.py` (974 → 469 + 7 modules).

### Added

- **Patch endpoints for diagram recycling** (PR #108):
  `/api/n1-diagram-patch` and `/api/action-variant-diagram-patch`
  return SVG-less per-branch deltas (+ VL-subtree splices for
  topology-changing actions). Frontend `utils/svgPatch.ts` clones
  the N SVG in-place, patches dashed contingency lines, absolute
  flow labels, and concentric rings for coupling / node-merging /
  node-splitting actions. Graceful fallback to the full NAD for
  every unsupported edge case.
- **Action Overview filters** (PR #105, #107): new
  `ActionOverviewFilters` type with category toggles, threshold
  cap, unsimulated visibility flag and action-type chip. New
  `actionPassesOverviewFilter()` predicate + `classifyActionType()` /
  `matchesActionTypeFilter()` module so the overview, the feed and
  the Explore Pairs table share identical filtering logic.
- **Unsimulated action pins** (PR #105): dimmed/dashed pin layer on
  the Action Overview diagram for scored-but-not-yet-simulated
  actions, with hover tooltips showing score + ranking and
  double-click to trigger `simulate_manual_action`.
- **Shared `ActionTypeFilterChips` component** (PR #109): single
  reusable chip row driving the Manual Selection dropdown, the
  Explore Pairs tab, the Action Overview and the Action Feed.
- **Protected constituent pins**: when a combined action passes the
  filter, its constituent unitary pins remain visible (dimmed)
  even if they individually fail the filter — preserving context.
- **Dynamic `reco_` reconnection actions**: `simulate_manual_action`
  now auto-builds reconnection topology (both ends to bus 1) for
  `reco_*` action IDs that aren't in the loaded action dictionary,
  matching the existing `curtail_ / load_shedding_ / pst_` dynamic
  creation path.
- **Continuous code-quality tooling** (PR #104):
  `scripts/code_quality_report.py` (AST scan → JSON + Markdown
  metrics), `scripts/check_code_quality.py` (CI gate on LoC
  ceilings, 0 `print()` / `@ts-ignore` / `any`),
  `.github/workflows/code-quality.yml` + CircleCI job publishing
  the Markdown report to `$GITHUB_STEP_SUMMARY`.
- **Layer-4 invariants** now point at the extracted svgUtils
  modules (`pin_severity_uses_monitoringFactor`,
  `combined_pairs_filter_estimated`,
  `pin_resolver_is_topology_first`).
- **`CONTRIBUTING.md`**, **`.editorconfig`**, **`.env.example`**,
  **`pyproject.toml [tool.ruff]`** (narrow E9 / F ruleset) and
  `quality` extras group.
- **66 + 61 + 68 + 39 new unit tests** across
  `test_simulation_helpers.py`, `utils/svg/*.test.ts`,
  `test_analysis_helpers.py`, `test_diagram_helpers.py`;
  22 + 12 specs for the new svgPatch helpers and 8 new endpoint
  tests for the patch routes.

### Changed

- **App.tsx hook extraction, Phase 2** (PR #109): new
  `hooks/useN1Fetch.ts` (svgPatch fast-path + `/api/n1-diagram`
  fallback + contingency-change confirm routing) and
  `hooks/useDiagramHighlights.ts` (per-tab Flow/Impacts view-mode
  state + `applyHighlightsForTab` DOM-mutation pass). Sidebar
  extracted into `components/AppSidebar.tsx`,
  `components/SidebarSummary.tsx`, `components/StatusToasts.tsx`.
  `App.tsx`: 1575 → ~1150 lines.
- **Backend decomposition** (PR #104, #106):
  - `expert_backend/services/simulation_helpers.py` — 14
    stateless helpers extracted from `simulate_manual_action` +
    `compute_superposition`.
  - `expert_backend/services/analysis/` — `action_enrichment.py`,
    `mw_start_scoring.py`, `analysis_runner.py`, `pdf_watcher.py`.
  - `expert_backend/services/diagram/` — `layout_cache.py`,
    `nad_params.py`, `nad_render.py`, `sld_render.py`,
    `overloads.py`, `flows.py`, `deltas.py`.
  - Public API / method signatures unchanged; `@patch`
    compatibility preserved via dependency injection.
- **Frontend decomposition** (PR #104): `svgUtils.ts` 1807-line
  omnibus split into 8 focused modules under `frontend/src/utils/svg/`
  (`idMap.ts`, `metadataIndex.ts`, `svgBoost.ts`, `fitRect.ts`,
  `deltaVisuals.ts`, `actionPinData.ts`, `highlights.ts`,
  `actionPinRender.ts`) + a 60-line barrel that re-exports
  everything so no caller changed. `App.tsx` (1370 LoC) remains
  the largest non-exempt file by design.
- **Docs reorganised** (PR #103) into
  `docs/{features,performance/{,history/},architecture,proposals,data}/`
  with per-folder README indexes. Three overlapping rendering-LoD
  proposals consolidated into
  `docs/proposals/rendering-lod-strategies.md`. Obsolete
  `test_ui_regressions.py` references cleaned up across the
  backend tests, benchmarks and scripts.
- **CORS origins** now configurable via `CORS_ALLOWED_ORIGINS` env
  var (PR #104); unused `GZipMiddleware` import removed; legacy
  `print()` / `traceback.print_exc()` calls in `main.py` replaced
  with structured logging (`logger.warning` / `logger.exception`);
  one bare `except: pass` now logs the suppressed exception.
- **Frontend deps**: unused `framer-motion` and `lucide-react`
  removed from `package.json`.
- **Action-type filter unification** across Manual Selection,
  Explore Pairs, Action Feed and Action Overview (PR #109 +
  follow-up commits `025f4a0` / `e107057` / `1e53db3`): each
  surface owns its own local chip state, but all consume the
  shared `DEFAULT_ACTION_OVERVIEW_FILTERS` constant and the
  shared `classifyActionType` / `matchesActionTypeFilter`
  helpers.

### Performance

- **Patch-based N-1 diagram switching** (PR #108, benched on
  `bare_env_20240828T0100Z`, ~10 k branches, ~12 MB SVG,
  contingency `ARGIAL71CANTE`, warm median of 3):

  | Endpoint | Cold | Warm | Payload |
  |---|---|---|---|
  | `/api/n1-diagram` (full)      | 3.01 s | 2.39 s | 27.1 MB |
  | `/api/n1-diagram-patch` (new) | 0.49 s | 0.50 s |  5.5 MB |
  | **Δ** | **−83.8 %** | **−79.1 %** | 20.3 % of full |

- **Action tab switching** mirrored on
  `/api/action-variant-diagram-patch` with the same recycled-DOM
  pattern, dashed-class toggling for `disco_*` / `reco_*`, and
  VL-subtree splicing for coupling / node-merging / node-splitting.
- **Quick wins from the decomposition sweep**:
  `network_service.py::get_load_voltage_levels_bulk` was returning
  `{}` without populating the dict (now mirrors
  `get_generator_types_bulk`); 9 f-string placeholders
  auto-fixed via `ruff --fix`.

### Fixed

- **Dynamic reconnection action simulation**: reconnection actions
  generated by `expert_op4grid_recommender` but not in the loaded
  action dictionary (e.g. `reco_CAZARL72MARSI` from the Explore
  Pairs tab) no longer raise `ValueError: Action … not found in
  the loaded action dictionary or recent analysis`. The fix mirrors
  the dynamic-creation path already in place for load-shedding,
  curtailment and PST actions.
- **Line halo on combined `disco + coupling` actions** (PR #108,
  commit `b84732a`): split-on-`+` + per-part coupling check so the
  disco line in `disco_X+coupling_Y` gets its pink halo on both the
  diagram and the action card badge.
- **Blank flash + stale-response guard on svgPatch** (PR #108,
  commit `c48a0da`): the previous cloned DOM stays mounted during
  the patch-fetch window, and late patch responses arriving after
  a newer click are discarded.
- **Node-merging classifier** — "Ouverture … dans le poste" is now
  correctly classified as DISCO, not OPEN coupling (PR #105,
  commit `f356c2e`).
- **Popover viewport detection & combined-action pin protection**
  (PR #105, commit `d277597`): improved popover placement when
  near viewport edges; combined-action pins now protect their
  constituent pins from being hidden by the severity / threshold
  filters.
- **Standalone parity**: versioned snapshot bumped to v0.7 with
  patch-endpoint references (PR #107, commit `adae7ac`);
  `scripts/check_standalone_parity.py` now resolves the standalone
  path intelligently with fallback to versioned snapshots.
- **`ActionFeed` unused-prop lint error**: `onOverviewFiltersChange`
  is no longer destructured when it isn't consumed, removing the
  `@typescript-eslint/no-unused-vars` error.
- **Hidden ordering bug in `get_action_variant_sld`** (PR #104):
  `changed_switches` now captured before flow extraction so mock
  networks with missing flows still return the switch diff; switch
  diff + delta math split into independent `try/except` blocks.
- **Halo layering on N-1 / Remedial Action NADs** (commit `f7a3834`):
  contingency clone is now appended FIRST (bottom), overload halos
  SECOND, action-target halo LAST (top) on the shared
  `#nad-background-layer`. Reverses the post-`action-variant-diagram-patch`
  regression where the yellow contingency halo painted over the
  pink action halo. Code-level guard in
  `frontend/src/utils/svgUtils.test.ts::Halo layering order` +
  hook-level guard in `frontend/src/hooks/useDiagramHighlights.test.ts`.
- **Action Overview filter banner compaction** (commit `f7a3834`):
  filters laid out on a single horizontal row
  (`flex-wrap: nowrap`); the max-loading slider is replaced with a
  compact integer-percent number input (0–300 %, step 1) so the
  whole banner fits on one line.
- **No-relevant-action warning in Manual Selection** (commit `f7a3834`):
  when "Analyze & Suggest" produced action scores but the chosen
  type filter yields zero scored actions, the dropdown now surfaces
  a yellow `Warning: no relevant action detected with regards to
  overflow analysis` banner above the fallback full-action list
  instead of silently misleading the operator.
- **"Make a first guess" gating after analysis** (commit `f7a3834`):
  the pre-analysis shortcut is hidden once "Analyze & Suggest" is
  running, has produced action scores, or any action sits in the
  feed. The button only re-appears after a state reset
  (contingency change, study reload).
- **SLD Impacts persistence on pan / zoom** (commit `f7a3834`,
  follow-up `ec17587`): the SLD delta painter is now a
  `useLayoutEffect` running every render, self-gated via signature
  + DOM-presence probe. Catches the
  `dangerouslySetInnerHTML`-reconciliation wipe that used to strand
  the overlay on Flows rendering until a tab switch, AND eliminates
  the impact/flow blink during continuous drags by running between
  React's commit and the browser paint instead of after.
- **SLD action-variant flow snapshot ordering** (commits `f679646`
  + `e5c89fb`): `get_action_variant_sld` now captures
  `action_flows` / `action_assets` BEFORE switching the shared base
  network to the N-1 variant, then delegates to `_snapshot_n1_state`
  for the N-1 reference — byte-for-byte the same cadence the
  (already-correct) NAD sibling endpoint uses. The previous
  ordering read both snapshots from the N-1 variant after the
  variant flip, producing all-zero deltas with no colouring on
  every cell of the Remedial Action SLD Impacts view (operator-
  reported on `node_merging_PYMONP3` / contingency
  `P.SAOL31RONCI`). Diagnostic logging added so a future stale-flow
  regression in upstream `expert_op4grid_recommender` shows up as
  `max|Δp1|=0.00` in the backend log line.
- **Spurious f-string prefixes** (commit `46b12a4`): two assertion
  messages tagged `f""` without `{…}` placeholders tripped
  `ruff F541` on CI; cascaded into the
  "Publish report to workflow summary" step which expected
  `reports/code-quality.md` to exist.

### Documentation

- New: `docs/performance/history/svg-dom-recycling.md` — full
  retrospective with benchmarks, fallback matrix and 6 Do's/Don'ts.
- Updated: `docs/performance/rendering-optimization-plan.md` with a
  new "SVG DOM Recycling" section.
- New consolidated proposal:
  `docs/proposals/rendering-lod-strategies.md`.
- New indexes: `docs/README.md`, `docs/performance/history/README.md`.
- Refreshed: `CLAUDE.md` (root, frontend, expert_backend),
  `README.md`, `CONTRIBUTING.md`, `benchmarks/README.md`,
  `scripts/PARITY_README.md`, `frontend/PARITY_AUDIT.md`, the CI
  workflow (`parity.yml`, new `code-quality.yml`) and the CircleCI
  config.
- Updated: `docs/architecture/code-quality-analysis.md` with five
  new delta sections covering each decomposition pass and the new
  continuous-reporting tooling.
- Updated: `docs/features/action-overview-diagram.md` with the new
  filter UI and unsimulated-pin layer.

### Removed

- Obsolete rendering-LoD docs (`nad_optimization.md`,
  `spatial_lod_architecture_proposal.md`,
  `network_rendering_profiling_recommendations.md`) merged into
  the consolidated `docs/proposals/rendering-lod-strategies.md`.
- `framer-motion` and `lucide-react` from `frontend/package.json`
  (unused).

---

## [0.6.0] — 2026-04-20

Follow-up release to **0.5.0** consolidating the standalone-parity
effort, the Action Overview diagram, perf work on the inactive-tab
SVG tree, and the docs reorganisation.

### Highlights

- **Auto-generated single-file standalone** (`npm run build:standalone`)
  replaces the hand-maintained `standalone_interface.html`. The React
  source in `frontend/src/` is now the single source of truth; no
  manual mirroring required when adding a component, setting, API
  call, or gesture.
- **Layer-4 user-observable invariants** — runtime Vitest twin
  (`userObservableInvariants.test.ts`) paired with the existing
  `scripts/check_invariants.py` static check, guarding the six
  classes of regression that had previously shipped past layers 1–3.
- **Action Overview diagram** — map-pin overlay on the N-1 NAD
  showing every prioritised action with severity colouring, with
  pan/zoom-aware pin rescaling.

### Added

- **Auto-generated standalone bundle** (PR #101): React + CSS
  inlined into `frontend/dist-standalone/standalone.html` via
  `vite-plugin-singlefile`. Canonical distribution artifact. See
  `frontend/CLAUDE.md § Standalone bundle`.
- **Layer-4 parity guard** (commit `45c143e`): `scripts/check_invariants.py`
  for the standalone and a runtime Vitest twin
  (`frontend/src/utils/userObservableInvariants.test.ts`) for the
  React side.
- **Layer-3 Playwright E2E suite** (`scripts/parity_e2e/e2e_parity.spec.ts`)
  and a gesture-sequence static proxy (`scripts/check_gesture_sequence.py`).
- **Action Overview diagram** (commits `106f87a`, `4157a3e`,
  `967766a`, `3c7863b`, `d3c3b59`, `5030b6c`, `56643a8`): pin overlay
  on N-1 NAD; severity threshold parameterised by
  `monitoringFactor`; topology-first pin anchoring; combined-pair
  dashed curves; Overview backdrop dim; auto-switch to Action tab on
  "Display Prioritized". See `docs/features/action-overview-diagram.md`.
- **Detached + tied visualization tabs** brought to full Layer-1
  parity (commit `00f078f`): save-only rho arrays, tied viewBox
  sync, detach-in-Overview-mode support.
- **`/api/simulate-and-variant-diagram` streaming endpoint** — NDJSON
  `{type:"metrics"}` then `{type:"diagram"}` so the sidebar updates
  ahead of the SVG.
- **`frontend/PARITY_AUDIT.md`** — working record of the parity
  effort (feature inventory, mirror-status table, Layer 1–4
  conformity, gap list, regression-guard matrix), split out of the
  root `CLAUDE.md`.

### Changed

- **Docs reorganised** into `docs/{features,performance/{,history},
  architecture,proposals,data}/` with per-folder README indexes.
  Three overlapping rendering-LoD proposals
  (`nad_optimization.md`, `network_rendering_profiling_recommendations.md`,
  `spatial_lod_architecture_proposal.md`) merged into
  `docs/proposals/rendering-lod-strategies.md`. All in-repo
  references updated across `CLAUDE.md`s, `README.md`, benchmarks,
  scripts, tests and source comments.
- **Parity audit split** out of the root `CLAUDE.md` into
  `frontend/PARITY_AUDIT.md`.
- **`expert_backend/CLAUDE.md` / `frontend/CLAUDE.md`** refreshed
  with the post-decommission wording (single source of truth in
  `frontend/src/`).

### Performance

- **`display:none` on inactive SVG tabs** (PRs #99, #102): the
  off-screen N / N-1 / Action SVGs drop from the browser paint tree,
  cutting live DOM nodes from ~600 k to ~200 k on the French grid.
  See `docs/performance/history/svg-tab-unmount.md`.

### Fixed

- **SLD highlight** for LS / curtailment / PST targets on the
  Action tab (commit `5d2b9d1`), including a text-search fallback
  when the metadata index misses an equipment ID (commit `065e99c`).
- **Overload halo suppression** on "Solved — low margin" actions in
  both NAD and SLD (commit `894ec8c`).
- **Session reload** now refreshes the N-1 diagram and preserves
  action-bucket / combined-pair state without re-simulation
  (commit `d729725`), with `/api/restore-analysis-context` wired in
  (commit `5c9d92c`).
- **Manual re-simulate** refreshes the SLD overlay; modal content
  word-wraps correctly (commit `657af8a`).
- **Pin severity** uses `monitoringFactor − 0.05` instead of a
  hardcoded 0.9 / 1.0 cutoff, fixing the MF = 0.85 misclassification
  (commit `56643a8`).
- **Pin anchor** uses the topology target (action's disconnected
  line) rather than `max_rho_line` (commit `5030b6c`).
- **Pin coverage / Overview perf / popup pins / popover content**
  (commits `967766a`, `dbc05f8`, `d3c3b59`, `3c7863b`, `4157a3e`).
- **Rendering fidelity** for Overview, detached tabs, overflow tab,
  and action auto-zoom (commit `4157a3e`).
- **Obsolete `test_ui_regressions.py`** removed — it guarded strings
  in the now-decommissioned `standalone_interface.html`.
- **ESLint errors** in `userObservableInvariants.test.ts`
  (`@typescript-eslint/no-explicit-any`, `no-unused-vars`).

### Documentation

- New consolidated doc: `docs/proposals/rendering-lod-strategies.md`.
- New index files: `docs/README.md`,
  `docs/performance/history/README.md`.
- `docs/features/action-overview-diagram.md` added for the Action
  Overview diagram feature.
- `CLAUDE.md` (root, frontend, expert_backend) reflect the
  auto-generated standalone workflow and the new docs tree.

### Removed

- **`expert_backend/tests/test_ui_regressions.py`** — its assertions
  targeted strings in the decommissioned
  `standalone_interface.html`; equivalent coverage now lives in the
  four parity scripts (`scripts/check_*.py`) and in the Vitest
  suite.

---

## [0.5.0] — 2026-04-14

First tagged release under the **Co-Study4Grid** name. This release consolidates the
performance, workflow and UI work from PRs #57 → #91 and ships a stable, production-ready
contingency-analysis assistant for large grids.

### Highlights

- **4× faster manual-action simulation** and **~1,100× faster overload detection** on
  the full French grid (~10k branches), thanks to NumPy vectorization and observation
  caching. See `docs/performance/history/pr-perf-optimization-summary.md` and `docs/performance/performance-profiling.md`.
- **Two-step N-1 workflow** (detect → select → resolve) replaces the legacy one-shot
  analysis as the primary user path.
- **Full remedial-action catalog**: topology, PST tap adjustment, renewable curtailment,
  load shedding — individually, manually, or as superposition pairs.
- **Detachable visualization tabs** for dual-monitor workflows.
- **Replay-ready interaction logging** and **session save/reload** that exactly restore
  a study without re-simulating.

### Added

- **Rebrand**: ExpertAssist → Co-Study4Grid (PR #65), MPL-2.0 license banners on all
  code files (PR #67), `AUTHORS.txt`.
- **PST (Phase-Shifting Transformer) actions** (PR #78): tap start / target columns,
  re-simulation from the score table, target-tap sync, superposition fallback for PST
  pairs, robust key lookup for tap parameters.
- **Renewable curtailment** actions integrated end-to-end (PR #72) with the
  `set_gen_p` power-reduction format.
- **Load shedding** actions (PR #61) with configurable MW reduction (PR #73), the new
  `set_load_p` format, SLD highlighting, and score-table re-simulation.
- **Combined actions**: *Computed Pairs* and *Explore Pairs* modal, superposition
  estimation, full-simulation fallback, and UI restrictions on LS/RC combinations
  (PR #72). Pair estimations refresh on re-simulation.
- **Detachable visualization tabs** (PR #84, #86, #87, #90): pop Network N / N-1 /
  Action / Overflow tabs into a second browser window, with tie/untie, per-window
  pan/zoom preservation, bidirectional controls, and stable-portal DOM move to avoid
  unmount/remount cascades. See `docs/features/detachable-viz-tabs.md`.
- **SLD impacted-asset highlights** (PR #63): clone-behind halos for switches and
  coupling breakers, robust across pan/zoom and N-1/action state changes.
- **MW Start column** in action score tables (PR #62), with `get_virtual_line_flow`
  for open-coupling and load-shedding rows.
- **Focused sub-diagrams** (`/api/focused-diagram`, `/api/action-variant-focused-diagram`)
  with configurable depth for inspecting specific VL neighborhoods on large grids.
- **Zoom-tier level-of-detail** (PR #76): dynamic proportional boosting of labels, nodes
  and flow arrows based on `sqrt(diagramSize / referenceSize)` — mirrored in the
  standalone interface.
- **Contingency / overload auto-zoom and sticky feed** (PR #88): pinned compact summary,
  overload-click jumps to N-1 tab, VIEWING ribbon on action cards, max-rho-line zoom
  fallback when the newly overloaded line isn't a branch.
- **Save Results / Reload Session** (PR #62 family): timestamped session folders with
  `session.json`, `interaction_log.json`, and a copy of the overflow PDF. Restores
  actions, combined pairs, per-action enrichments, and sidebar loading ratios with no
  re-simulation. Documented in `docs/features/save-results.md`.
- **Replay-ready interaction logging** (PR #64): self-contained timestamped events with
  correlation IDs for async completions, suitable for deterministic browser-automation
  replay. See `docs/features/interaction-logging.md`.
- **Persistent user configuration** (PR #59) stored outside the repository, with a
  configurable config-file path.
- **Confirmation dialogs** (PR #83) before destructive state resets (switching network
  while a study is loaded; applying settings on an active study).
- **React ErrorBoundary** wrapping the app root (PR #82).
- **"Make a first guess" shortcut** in the empty Selected Actions section (PR #87),
  preserving manual actions through Analyze & Suggest.
- **Monitoring Factor Thermal Limits** parameter in Settings (PR #59).
- **User-facing documentation** under `docs/` covering performance, save/reload,
  interaction logging, combined actions, detachable tabs, curtailment/load-shedding/PST,
  and code-quality analysis.

### Changed

- **App.tsx refactor — Phase 1** (PR #74): reduced from ~2100 → ~650 lines; `App.tsx`
  is now a state-orchestration hub only. UI extracted into presentational components
  under `components/` and `components/modals/`; `useSettings` hook exposes a single
  `SettingsState` object passed wholesale to `SettingsModal` to avoid prop drilling.
- **State management — Phase 2** (PR #75): memoized cross-hook wrappers with
  `useCallback`, centralized state-reset logic, and `React.memo` on the three heaviest
  components (`VisualizationPanel`, `ActionFeed`, `OverloadPanel`).
- **Oversized components split** (PR #81): large frontend components decomposed into
  focused subcomponents with dedicated test suites.
- **Two-step analysis flow** is now the primary user path; legacy `/api/run-analysis`
  kept for compatibility.
- **Backend diagram helpers** (`_load_network`, `_load_layout`, `_default_nad_parameters`,
  `_generate_diagram`) deduplicate diagram-generation logic across endpoints.
- **CORS / network hosts**: API base URL aligned to `127.0.0.1:8000` in tests.
- **CLAUDE.md / standalone interface** kept in lock-step with the React app on every
  UI change.

### Performance

- **Vectorized `care_mask` & overload detection** (PR #66): 12.17 s → 0.01 s
  (**~1,100×** speed-up).
- **Vectorized branch flow extraction**: 0.82 s → 0.06 s (**~13×**).
- **Vectorized flow delta computation**: 0.47 s → 0.01 s (**~47×**).
- **Observation caching** in manual-action loop: 0.65 s → 0.01 s (**~65×**).
- **Total manual-action simulation latency**: ~16.5 s → ~4.0 s (**~4×**).
- **Base diagram rendering**: ~7.2 s → ~3.5 s.
- **Backend NaN stripping via `lxml`** and **gzip compression** for large SVG payloads
  (PR #70).
- **Pre-built `SimulationEnvironment` and `dict_action`** passed into
  `run-analysis-step1` to avoid rebuilding on every step (PR #70).
- **Frontend throttling**: datalist rendering throttled, zoom guard on exact matches,
  NaN fix in SVG boost (PR #70).
- **Overflow-graph display timing** fixed and covered by regression tests (PR #70).
- **Performance-budget test suite** (PR #66, #68) covering vectorized logic, cache
  invalidation and a small-grid simulation budget, with warm-up to absorb cold-start
  noise.
- **Eliminated contingency-search freeze** and restored automatic zoom on N-1
  diagrams (PR #77).

### Fixed

- **Second-contingency crash**, auto-zoom loss on contingency switch, and overload
  persistence across successive studies (PR #80).
- **`min_renewable_curtailment_actions`** missing from saved config (PR #80).
- **Auto-zoom double injection** on contingency switch — `MemoizedSvgContainer` kept
  always mounted (PR #81).
- **N-1 variant clone** now made from the clean N state, not the working variant (PR #81).
- **Action target asset dimming** in the standalone interface: force full opacity on
  originals (PR #71).
- **Contingency highlight z-ordering**: sibling insertion with solid yellow halo,
  surviving pan/zoom and SLD overlay (PR #71).
- **Overload highlight thresholds** and loading display values (PR #71).
- **Monitoring-factor scaling** restored for suggested actions (PR #71).
- **Superposition monitoring** aligned with `simulate_manual_action`, with
  overloaded lines force-included in the `eligible_mask` (PR #79).
- **PST re-simulation** preserves `_dict_action` structure; additive superposition
  fallback for PST no-op; proper element identification in `compute_superposition`
  (PR #78, #79).
- **Combined-action estimation filtering**: heavily loaded N-state lines are no longer
  incorrectly filtered out (PR #72).
- **`gen_p` / observation-sequence / legacy keys / islanding reporting** regressions in
  the backend after manual-action enrichment refactor (PR #72, #73).
- **Re-simulate double-click bug** on action cards (PR #73).
- **SLD rendering regressions**: blank screen, missing N-1 highlight,
  `ReferenceError` crash in the overlay (PR #76).
- **Grid layout functionality** restored with regression tests (PR #69).
- **Settings pickers**, action-table sync, blank diagram after pair simulation, and
  action-bucket preservation on re-simulation (PR #82 family).

### Documentation

- New docs: `PR_PERF_OPTIMIZATION.md`, `performance_profiling.md`, `nad_optimization.md`,
  `phase2-state-management-optimization.md`, `app-refactoring-plan.md`,
  `spatial_lod_architecture_proposal.md`, `network_rendering_profiling_recommendations.md`,
  `walkthrough_network_rendering_profiling.md`, `rendering-optimization-plan.md`,
  `detachable-viz-tabs.md`, `save-results.md`, `interaction-logging.md`,
  `combined-actions.md`, `curtailment-loadshedding-pst-actions.md`,
  `state-reset-and-confirmation-dialogs.md`, `frontend-ui-improvements.md`,
  `description_actions_topology.md`, `code-quality-analysis.md`.
- `CLAUDE.md` updated to reflect the Phase 1 / Phase 2 architecture, two-step flow,
  session save/load, SLD highlights, and combined actions.

---

## Earlier Development (pre-0.5.0)

Prior to the Co-Study4Grid rebrand (PR #65), the project was developed as **ExpertAssist**
with an iterative series of merged PRs (#57–#65) that built up:

- The initial FastAPI backend and React + TypeScript frontend scaffolding.
- Network loading, branch listing, N-1 contingency diagrams and the first
  single-step analysis flow.
- Progressive alignment between the React app and the `standalone_interface.html`
  single-file UI.
- Early interaction-logging, config-persistence and network-diagram fixes that paved
  the way for the 0.5.0 consolidation.

These are not enumerated here — the git history (`git log`) and GitHub PR list remain
the authoritative reference for pre-0.5.0 work.

---

[Unreleased]: https://github.com/marota/Co-Study4Grid/compare/0.9.0...HEAD
[0.9.0]: https://github.com/marota/Co-Study4Grid/releases/tag/0.9.0
[0.8.0]: https://github.com/marota/Co-Study4Grid/releases/tag/0.8.0
[0.7.5]: https://github.com/marota/Co-Study4Grid/releases/tag/0.7.5
[0.7.0]: https://github.com/marota/Co-Study4Grid/releases/tag/0.7.0
[0.6.5]: https://github.com/marota/Co-Study4Grid/releases/tag/0.6.5
[0.6.0]: https://github.com/marota/Co-Study4Grid/releases/tag/0.6.0
[0.5.0]: https://github.com/marota/Co-Study4Grid/releases/tag/0.5.0
