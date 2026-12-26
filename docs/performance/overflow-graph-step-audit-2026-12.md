# Overflow-graph step — performance audit (2026-12)

**Status:** shipped, but for one gain left as a prototype (§5). ExpertOp4Grid
and the recommender have theirs from 0.3.6.post1, which the app requires; the
app has one of its own (`services/study_gc.py`).
**Scope:** the *Overflow analysis* stage of Analyze & Suggest
(`overflow_graph_time`), from the start of step 2 to its `pdf` event. Step 1,
action prediction and assessment are other stages
([`history/analyze-suggest-2vcpu.md`](history/analyze-suggest-2vcpu.md)).
**Versions:** audited on `expert_op4grid_recommender` 0.3.4.post2 ("the
recommender" below), `expertop4grid` 0.3.4 (imported as `alphaDeesp`) and
`pypowsybl` 1.18.0. What §1 to §3 say of the code before the changes holds up
to 0.3.6 of both libraries.

## TL;DR

- **The stage takes 5 to 7 times less time on the two large grids, 3 to 5 times
  less on the others**, for the same graphs and the same recommendations.
- **It did the same work twice, or on every branch of the grid** when fewer than
  150 end up drawn. One load flow, 0.5 to 0.9 s on the large grids, is the only
  expensive part it needs.
- **One contingency of the shipped 380/400 kV grid froze the whole backend for 34
  minutes.** One line of ExpertOp4Grid was responsible. The action search that
  follows then took a minute more, for the same reason. The complete analysis
  now takes 10 to 14 s.
- **On France THT, the same study could give another graph, and other
  suggestions, after a restart.** No longer (§4).

| Grid (voltage levels / branches) | First graph | Next graphs |
|---|---|---|
| France 225/400 kV (1,196 / 1,990) | 1.9 → **0.4 s** | 1.4 → **0.35 s** |
| France THT, RTE7000 (1,464 / 2,499) | 2.3 → **0.65 s** | 2.2 → **0.65 s** |
| Europe 380/400 kV (1,922 / 2,864) | 3.0 → **0.65 s** | 2.0 → **0.6 s** |
| Europe 220–400 kV (5,247 / 7,853) | 8.6 → **1.4 s** | 6.1 → **1.25 s** |
| France, MATPOWER RTE (6,249 / 9,037) | 10.8 → **1.6 s** | 8.0 → **1.45 s** |

*First graph*: the first one a backend process builds. On the multi-player
Space every study starts a process, so every study pays it.

---

## 1. What the stage does

`AnalysisMixin.run_analysis_step2` calls the recommender's
`pipeline.run_analysis_step2_graph`, which:

1. solves the network with the contingency **and the overloads** open, to know
   whether it converges (`check_simu_overloads`); if not, switches to DC;
2. turns the change of flow on every line into a coloured graph
   (`build_overflow_graph` → `OverflowSimulator` → `alphaDeesp`'s
   `OverFlowGraph`) — solving that same state again, up to 0.3.6;
3. finds its structure: constrained path, hubs, red loops
   (`Structured_Overload_Distribution_Graph`), the open lines worth
   reconnecting (`null_flow_graph.py`), the structural antennas;
4. styles it, drops the gray lines, lays it out with graphviz `dot` and writes
   the interactive HTML (`make_overflow_graph_visualization`).

The UI opens on the Geo view, which reads the graph **as data** from that HTML
(`GET /api/overflow-graph`) and draws it over the N-1 diagram. The layout only
serves the Hierarchical view — and the app lays that one out again anyway, with
its own names and styles (`overflow_relayout.py`).

## 2. Where the time went, and where it goes now

Seconds before (0.3.5 of both libraries) → today, garbage collector counted
apart. Four contingencies per grid, each the best of three traced processes, on
the same day.

| | Europe 220–400 kV: first graph | next graphs | MATPOWER RTE: first graph | next graphs |
|---|---|---|---|---|
| Network file parsed again, twice | 1.8 → — | — → — | 3.1 → — | — → — |
| Garbage collector | 1.5 → 0.03 | 1.5 → 0.03 | 1.9 → 0.03 | 1.9 → 0.04 |
| Null-flow lines | 1.3 → 0.03 | 1.4 → 0.03 | 2.0 → 0.03 | 1.7 → 0.04 |
| AC load flows | 1.5 → 0.8 | 1.6 → 0.7 | 1.5 → 0.9 | 1.7 → 0.9 |
| Around the load flows: variants, observation, flow tables | 1.0 → 0.3 | 1.0 → 0.2 | 1.1 → 0.3 | 1.2 → 0.4 |
| The graph and its structure: paths, hubs, loops | 0.6 → 0.2 | 0.6 → 0.2 | 0.8 → 0.2 | 0.9 → 0.2 |
| Styling, antennas, drawn part | 0.5 → 0.1 | 0.4 → 0.1 | 0.4 → 0.1 | 0.5 → 0.1 |
| Graphviz and HTML | 0.06 → 0.03 | 0.1 → 0.06 | 0.09 → 0.04 | 0.2 → 0.08 |
| **Total** | **8.1 → 1.4** | **6.7 → 1.4** | **11.0 → 1.6** | **8.1 → 1.8** |

The one load flow the stage needs is now half of it.

The rest of the cost followed the size of the grid, not of the graph the
operator sees. The median graph draws 67 lines out of 7,853 on the European grid
(3 to 143), 47 out of 9,037 on MATPOWER RTE and 5 out of 1,990 on France
225/400 kV; almost every pass walked, copied or styled all of them.

## 3. The gains

Each row adds one change to the previous ones, as measured on the prototypes of
the audit: the whole stage once it is in, first graph / next graphs. §4 has the
times of the code that shipped.

| | Change | Where | Europe 220–400 kV | MATPOWER RTE |
|---|---|---|---|---|
| | *As audited* | | 7.5 / 5.3 s | 9.0 / 6.2 s |
| **G1** | Read the voltage levels from memory | recommender | 5.6 / 5.3 s | 5.9 / 6.5 s |
| **G2** | Null-flow lines: build only what matters | ExpertOp4Grid | 3.4 / 3.5 s | 4.5 / 3.9 s |
| **G3** | Solve the state after the cut once | recommender | 2.3 / 2.4 s | 3.2 / 2.8 s |
| **G4** | Keep the study out of the garbage collector's way | the app | 2.0 / 2.4 s | 2.4 / 2.3 s |
| **G5** | Filter by colour without copying the graph | ExpertOp4Grid | 1.4 / 1.7 s | 2.0 / 1.8 s |
| **G6** | Style what is drawn, plain adjacency sets, flows read once | recommender | 1.3 / 1.2 s | 1.4 / 1.4 s |
| **G7** | One `dot` run instead of three | ExpertOp4Grid | 1.2 / 1.1 s | 1.4 / 1.3 s |

**G0**, the 34-minute contingency, is not in the table: it changes nothing on
the others.

### G0 — Gather the loop nodes in one pass

`Structured_Overload_Distribution_Graph.get_dispatch_edges_nodes` turned the
list of loop paths into a set of nodes with `list(set(sum(paths, [])))`. `sum`
copies the accumulated list once per path, so the time grew with the square of
their number — and `_find_loops` lists *every* simple path between two hubs, on
purpose (`DEFAULT_LOOP_PATH_CUTOFF = None`).

| Grid | Contingencies tried / full graphs | Loop paths: median | 90th percentile | Largest |
|---|---|---|---|---|
| France 225/400 kV | 76 / 28 | 5 | 48 | 1,198 |
| France THT | 59 / 59 | 17 | 102 | 300 |
| Europe 380/400 kV | 71 / 46 | 16 | 94 | **175,609**, then 1,545 |
| Europe 220–400 kV | 41 / 26 | 7 | 124 | 414 |
| MATPOWER RTE | 60 / 55 | 3 | 19 | 100 |

The largest is `way_178441344-400`, listed in
`data/pypsa_eur_eur380_400/n1_overload_contingencies.json`. Its 175,609 paths
name 46 distinct nodes; concatenating them took 34 min 25 s of a 34 min 29 s
stage. `sum` runs in C without ever releasing the interpreter, so no other
Python thread ran meanwhile: the backend answered no request until it ended.

```python
nodes = set(itertools.chain.from_iterable(self.red_loops.Path))
```

**The action search tripped on the same list**, outside this audit's stage: it
then took 57 to 70 s of a 67 to 80 s analysis.
`_node_splitting.py::identify_node_splitting_type`, in the recommender, rebuilt
the set of loop nodes for each of 38 voltage levels, reading every path through
pandas (`red_loops.Path[loop]`). It is now built once, and only when a voltage
level is off the constrained path: 2 s, with the same scores and actions.

### G1 — Read the voltage levels from memory

`visualization.get_zone_voltage_levels` and `get_zone_voltage_level_names` each
called `pp.network.load(config.ENV_PATH)`: the network file was parsed twice to
read two columns that the loaded network holds. The result is cached per
process, so the first graph paid: **−1.9 s** on the European grid, −3.1 s on
MATPOWER RTE, −0.3 s on France 225/400 kV. The recommender now reads them from
the network in memory (`NetworkManager.get_voltage_levels`).

### G2 — Null-flow lines: build only what matters

`add_relevant_null_flow_lines_all_paths` looks for open or unloaded lines that
would complete the constrained path or a red loop. It tries four strategies.
Each one doubled the null-flow edges, copied every gray edge into a new graph,
copied each connected component of it (`_build_gray_components`), undid the
doubling — then skipped the components without a line of interest, once copied.
On a grid that is 98 % gray that is most of the graph, four times.

A path is kept when it has at most 7 voltage levels, so each of them is at most
3 lines away from an end of the path: only the voltage levels that close to the
coloured graph are built and searched now. The step takes 0.03 s on the European
grid and 0.04 s on MATPOWER RTE, and 0.3 s at most with 300 more open lines. A
search weighted by the capacities (`capacity_weighted=True`, which the
recommender does not use) follows no such limit and still reads whole
components.

It is the one change that touches the reasoning of the algorithm, so the most
tested one. Before and after, the step gives the same colours, tags and order of
the edges on 36 real graphs, and on 5,099 random ones out of 5,100. On the last
one it keeps another of two equally short paths, a choice that the former code
also made one way or the other from one process to the next. It is now always
the same (§4).

### G3 — Solve the state after the cut once

`check_simu_overloads` cloned the base variant, opened the contingency and the
overloads, ran the AC load flow, read a whole observation, and its caller kept
one boolean: did it converge. `compute_flow_changes_and_rho` then cloned the
same variant, opened the same lines and ran the same load flow.

The check now solves the state as the graph does, keeps what it read
(`SolvedCut`) and hands it over. The graph takes it only when it is the state it
wants: same observation, same lines, same load flow. Extra lines to cut, a DC
graph on an AC observation, the DC fallback and lines back from maintenance are
solved as before.

The app solves that state again after the stage, for the *overflow analysis*
card (`AnalysisMixin._simulate_overflow_cut`). Keeping the variant a little
longer would save that one too; it is not counted here.

### G4 — Keep the study out of the garbage collector's way

A loaded study keeps several hundred thousand Python objects alive (361,000 on
the European grid). Every full collection walks them all, 0.2 to 0.3 s each
time, to free none of them. There were three or four per graph as audited; the
libraries allocate less since their own changes, and one or two are left.

`/api/config` now ends with `gc.freeze()` (`services/study_gc.py`), which takes
the study out of the collector's view. `RecommenderService.reset()` undoes it,
for a desktop process that loads another study. Freezing alone is not enough:
Python runs a full collection each time the objects in view have grown by a
quarter, which comes soon when few are left in view: five or six per complete
analysis on the European grid, 0.5 to 0.7 s in the collector. So the app also
raises the first threshold, from 700 to 10,000 new objects: one full collection
at most is left there.

| Time in the collector | Before (0.3.5) | With 0.3.6.post1 | With the study frozen too |
|---|---|---|---|
| Per graph, Europe 220–400 kV | 1.2 s | 0.3 s | **0.04 s** |
| Per graph, MATPOWER RTE | 1.9 s | 0.3 s | **0.03 s** |
| Per complete analysis, Europe 220–400 kV | 2.2 s | 0.9 s | **0.2 s** |
| Per complete analysis, MATPOWER RTE | 3.0 s | 0.9 s | **0.4 s** |

On the three other grids it saves 0.1 to 0.3 s per analysis.

The memory stays the same but for the noise:

| Peak of a session | With 0.3.6.post1 | With the study frozen too | The Space reserves |
|---|---|---|---|
| Six analyses on France 225/400 kV (4 runs each) | 1.39 ± 0.05 GB | 1.43 ± 0.05 GB | 1.8 GB |
| Three on Europe 220–400 kV (9 and 8 runs) | 3.3 ± 0.3 GB | 3.4 ± 0.3 GB | 5.8 GB |

A full collection at the end of a session gives nothing back. In a process that
loads five studies in a row, each network is freed when the next one loads. The
collection adds 0.15 s to the load of France 225/400 kV; on the European grid it
is lost in the noise.

### G5 — Filter by colour without copying the graph

`delete_color_edges` copied the whole graph, then removed most of it;
`Structured_Overload_Distribution_Graph.__init__` started with another full
copy, and the class is built twice per graph. Now only the edges that stay are
copied, and the class starts from plain lists of the nodes and edges
(`GraphSnapshot`), gray ones included since two of its public views show them.
The search for the hubs reads the view of the coral lines, the only ones it
looks for. On the European grid the structure, its hubs and its loops take 0.01
to 0.02 s instead of 0.17.

### G6 — The recommender's own loops

On an idle machine:

| | Europe 220–400 kV | MATPOWER RTE |
|---|---|---|
| Flows read, nominal voltages | 267 → 23 ms | 230 → 42 ms |
| Styling, without the drawing itself | 181 → 34 ms | 210 → 39 ms |
| Structural antennas | 84 → 53 ms | 95 → 56 ms |

- `p1`, `i1` and `i2` are read alone, not with every other column of the lines;
- colours, shapes and labels are set on the drawn part, not on every voltage
  level and line before 98 % of them are dropped. A drawn voltage level keeps
  all its lines while it is styled, hidden ones included: its shape depends on
  them;
- the structural antennas are searched on plain adjacency sets, not on filtered
  networkx views.

### G7 — One `dot` run instead of three

`Printer.display_geo` ran `dot` three times in HTML mode: a PDF, deleted right
away, then the SVG and the JSON of the same layout. One run now writes the
three. The PDF stays, since ExpertOp4Grid's other users read it; without a
second layout it costs some 13 ms. **−0.1 to −0.2 s** on most graphs, −0.4 s on
the largest one timed (452 lines drawn). Over 18 real graphs the drawings are
the same, on Graphviz 2.43 and 14.1.

## 4. What shipped: times, and same graphs

The app before these changes (0.3.5 of both libraries), with 0.3.6.post1, then
with the study frozen too (G4). Best of three processes per contingency, then
the median contingency, four to six per grid; one process at a time, pinned to 2
CPUs as on the Space. The machine was slower than for the audit, hence a first
column above the first row of §3.

| Grid | First graph | Next graphs |
|---|---|---|
| France 225/400 kV | 1.9 → 0.4 → **0.4 s** | 1.4 → 0.45 → **0.35 s** |
| France THT, RTE7000 | 2.3 → 0.65 → **0.65 s** | 2.2 → 0.55 → **0.65 s** |
| Europe 380/400 kV | 3.0 → 0.75 → **0.65 s** | 2.0 → 0.6 → **0.6 s** |
| Europe 220–400 kV | 8.6 → 1.6 → **1.4 s** | 6.1 → 1.55 → **1.25 s** |
| France, MATPOWER RTE | 10.8 → 1.7 → **1.6 s** | 8.0 → 1.9 → **1.45 s** |

Two identical runs differ by 12 % in the median, so differences of 0.1 s mean
little. The contingencies that gain least are the two THT ones that end in DC
(2.3 → 1.6 s): §6 has the reason.

**Same graphs.** `overflow_step/graph_dump.py` compares the flow of every line,
the loadings after the cut, every node and line of the graph with its
attributes, the constrained path, the loop nodes, the antennas and the model
embedded in the HTML.

- **Graphs**: 28 contingencies over the five grids, the one that took 34 minutes
  included. ExpertOp4Grid's changes give 28 identical graphs, but for the choice
  between equally short paths (below), set aside with `PYTHONHASHSEED=0`. With
  the recommender's, 24 are identical and the 4 others, on France THT, differ by
  the last digits of the solver only: one load flow fewer is enough to change
  them.
  Solved from the same state, the flows and loadings after the cut are the same
  bit for bit, in AC, in DC and with a DC transfer, on four grids.
- **Complete analyses** of the same 28 contingencies, step 1 to the last
  suggestion: the same actions with the same scores, in the same order.
- **The study frozen or not**, on the packages from PyPI: the same 28 complete
  analyses again, the same scores and actions.

**France THT gave another graph from one run to the next; ExpertOp4Grid
0.3.6.post1 ends it.** To close a loop through an open line, the null-flow step
keeps the shortest path, and of two equally short ones the first it reads. It
read the ends of the paths in the order of a Python set, which changes with each
process. Over 12 processes, five of the six THT contingencies tried gave 2 to 9
different results; the 18 tried on the other grids always gave the same one. On
`MARMAL61SSVA6` and `DAMBRL72VERGE` the suggestions changed too: two complete
analyses out of four proposed to reconnect the transformers `EGUZOY761` and
`EGUZOY772`, the two others put two other actions in their place.

The step now reads the ends by name:

- **Graphs**: under three processes, each of the 28 contingencies gives the same
  one. The 22 of the four other grids are those of before.
- **Complete analyses**: the same scores and suggestions under 6 processes on
  THT, 2 or 3 on the other grids. On the four other grids nothing changes. On
  THT, each analysis is one the former code gave.
- **The two reconnections** are no longer proposed on these two contingencies.
  They added 12 to 16 points to the overload of `MARMAL61PAUDY`.
- **Studies made before** in the same process change no suggestion either: the
  six THT contingencies were also run in the reverse order. One more
  disconnection is then scored on `DAMBRL72VERGE`, far too low to be proposed.
  It comes from the app, not from the graph: the disconnection of the lines that
  a graph cuts joins the action dictionary (`ensure_disconnections`) and stays
  there for the next studies.

## 5. Left to gain

**No layout in the stage.** The prototype `no_layout`
(`benchmarks/overflow_step/prototypes.py`) writes the same model without any
`dot` run: the Geo view gets the same lines, and the Hierarchical view the same
drawing, since the app lays it out again from the model. It changes little on a
small graph and took the 452-line one from 0.64 to 0.38 s. On 3 contingencies,
up to 452 lines, the Hierarchical view draws every element at the same place;
the Geo data hold the same lines, a few of them listed in another order. Left
out: the median graph would gain 0.07 s on the European grid, and the file kept
with a saved session would open empty outside the app.

Two others are in since the audit, for the same drawings:

- **The Hierarchical view laid out on demand.** Its iframe was mounted even while
  the Geo view was shown, so the browser asked for that second layout after every
  analysis: two more `dot` runs, 0.05 to 0.25 s of server time (0.7 s for the 452
  lines), taken while action prediction ran. It is now mounted the first time the
  operator opens that view on a graph (`useOverflowIframe.ts`), which takes 0.1 to
  0.2 s.
- **The graph's lines read alone.** To lay the graph on the N-1 diagram, the Geo
  view read the position of every branch of the network: 60 ms on the European
  grid, for the 200 lines of a large graph (`readBranchGeometry`).

**Beyond this stage**, the assessment of the actions took the longest: 16 of the
23 s of a complete analysis on the European grid, 20 of the 31 s on MATPOWER
RTE, one action after the other. Several are now simulated at a time, except on
the Space ([`parallel-action-simulation.md`](parallel-action-simulation.md)).

## 6. Looked at and left out

- **DC for the flow changes** (`USE_DC_FOR_OVERFLOW_GRAPH`): no faster — the
  convergence check stays in AC and the DC runs come on top — and other
  results: loadings off by up to 0.55 p.u., two to four lines of another colour.
- **Starting the load flow from the N-1 state** instead of N: the same seven
  iterations (695 against 681 ms on the European grid).
- **Finding the loop nodes by reachability** instead of listing the paths: the
  same nodes on four grids (310 calls out of 310), but too many on France THT
  (16 calls out of 118), where unloaded lines are walked both ways. Listing the
  paths takes 17 ms at most outside the contingency above, and 0.9 s on it.
- **Limiting the length of the loop paths**: drops real loops; the library
  leaves it off for that reason.

**A load flow that diverges is run four times** before DC takes over
(`NetworkManager.run_load_flow`: two starting points, in fast then in slow mode),
0.4 s on France THT and 2.2 s on MATPOWER RTE. Counted since on 229 cuts of the
first and 196 of the second: 41 do not converge, and the slow mode recovers none
of them, for 0.07 s and 0.5 s each. It stays, for a case of another grid that its
settings cite. The second starting point recovers 3 cuts and 13 contingencies of
France THT.

## 7. Reproducing

`benchmarks/bench_overflow_graph.py` drives the app's own path (`/api/config`,
step 1, step 2 stopped at its `pdf` event) on a copy of each bundle.

```bash
git lfs pull                                   # the European network
pip install -r recommender-pin.txt             # the backend's environment, plus graphviz

python benchmarks/bench_overflow_graph.py --grid eur --cpus 0,1             # call tree of the stage
python benchmarks/bench_overflow_graph.py --grid eur --cpus 0,1 --no-tree   # times only
python benchmarks/bench_overflow_graph.py --grid eur --cpus 0,1 --compare   # against the prototype left: times and graphs
python benchmarks/bench_overflow_graph.py --grid eur380 --contingencies way_178441344-400   # the one that took 34 minutes
```
