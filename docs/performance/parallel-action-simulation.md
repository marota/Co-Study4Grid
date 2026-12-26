# Actions simulated several at a time (2026-12)

**Status:** in the app; needs `expert_op4grid_recommender` 0.3.8.
**Scope:** the assessment of the suggested actions, the longest stage of
Analyze & Suggest: one load flow per action, one after the other until now
([`action-simulation-2026-12.md`](action-simulation-2026-12.md)).
**Code:** `expert_backend/services/parallel_simulation/`.

## TL;DR

- Up to three **helper processes** hold a copy of the study beside the server
  and simulate the actions it sends them. **Step 2 takes 1.7 to 2.5 times
  less**, with the same results.
- They start with the first contingency of a study and end with the study, or
  after ten minutes without work. Each one takes **0.5 to 1 GB**.
- None on the small grids, on a machine short of memory or processors, nor on
  the multi-player Space. `COSTUDY4GRID_SIMULATION_HELPERS` decides otherwise.

## 1. Who does what

1. The operator picks a contingency. The server draws it; meanwhile each helper
   loads the study, then solves the same N-1 state. The next contingencies only
   cost it that load flow.
2. Step 2 reaches the assessment. The server simulates the first action itself,
   so the first card waits for nobody, and the helpers take the next ones. Whoever
   is done takes the next action left.
3. The cards come out in the order of the server alone.
4. A helper returns the values of the state after the action (flows, loadings,
   voltages…). The diagrams of an action, though, read the server's network,
   where that state does not exist yet: the server solves it there after the
   `result` event, one action at a time, leaving the network free in between.

An analysis that starts before the helpers are ready goes on without them, and
they join in when they are.

## 2. Same results

A load flow starts from the state before it, so its last digits depend on the
path followed. A helper follows the server's: network, N load flow, contingency
load flow, action load flow. Its N-1 state is compared with the server's before
it is given an action, and it is left aside if they differ (by more than 1e-6).

Every answer of the app was compared, helpers against server alone, on the
contingencies of [`action-simulation-2026-12.md`](action-simulation-2026-12.md)
§ 3, with 3 helpers and all of them at work:

| Grid | Values compared | Different |
|---|---|---|
| Small test grid | 12,127 | 0 |
| France 225/400 kV | 276,908 | 0 |
| France, MATPOWER RTE | 782,076 | 0 |
| Europe 220–400 kV | 1,072,767 | 0 |
| France, RTE (1 contingency) | 502,607 | 0 |
| France THT, RTE7000 | 337,977 | 6,674, by 1e-9 MW at most (4e-11 on a loading) |

France THT is the grid whose last digits already move when the same analysis is
run twice in a row: as many differences, of the same size. Two results made of
these digits alone can then read otherwise, before this change as after it: the
arrow of a line that carries nothing, and the coefficients of a combined pair
already rejected as unreliable.

## 3. Times

Same session, helpers used one analysis out of two, medians of 2 to 4 runs, on a
12-core machine where other programs kept 7 to 8 cores busy.

| Grid (actions) | Step 2, server alone | With 3 helpers | First card |
|---|---|---|---|
| France 225/400 kV (10) | 0.94 s | 0.47 s | 0.19 → 0.23 s |
| France THT, RTE7000 (15) | 4.2 s | 1.75 s | 0.74 → 0.79 s |
| France, MATPOWER RTE (3) | 2.7 s | 1.6 s | 1.1 → 1.2 s |
| Europe 220–400 kV (15) | 8.7 s | 4.6 s | 1.7 → 2.0 s |
| France, RTE (15) | 19.1 s | 7.6 s | 3.05 → 3.03 s |

A helper is ready 3 s (France 225/400 kV) to 8 s (France, RTE) after the first
contingency of the study, then a fraction of a second after the next ones.

### What it costs

- **Analysis started at once**, while the helpers load the study: no gain on
  Europe (9.7 to 11 s either way), some on France, where they join in (18.8 →
  15.0 s), and a loss on MATPOWER RTE (2.1 → 2.5 s), whose three actions are done
  before they are ready. A lower priority for the helpers (`nice`) does not help:
  same times on a calm machine, and with half of the processors busy, step 2 on
  Europe goes from 4.3 to 5.3 s once they are ready.
- **A card clicked within seconds of the end** of the analysis can wait for one
  simulation more: 0.3 → 0.5 to 1.2 s on Europe, 0.5 → 1.3 to 2.2 s on France.
  The analysis itself ended 4 to 11 s earlier.
- **A machine already saturated by other programs**: four simulations share the
  processors left. On Europe, the first card then came after 4.6 s instead of
  1.6, and the last one no earlier.

## 4. How many

`helper_count`: the smallest of

- 3;
- half the processors;
- what fits in a quarter of the memory (of the container, if any), at 0.35 GB
  plus 0.1 MB per branch each: a bit more than they were seen to take (0.5 GB
  on France 225/400 kV, 0.6 on France THT, 0.9 on Europe, 1.0 on MATPOWER RTE).

None under 1,000 branches, where a simulation takes milliseconds.

| `COSTUDY4GRID_SIMULATION_HELPERS` | |
|---|---|
| unset, `auto` | the rule above |
| `0` | the server alone |
| a number | that many, on any grid |

The multi-player gateway starts each player's backend with `0`, unless the
variable is set: it admits the players on the memory of one process each, and the
Space has two processors.

## 5. When something goes wrong

The server never needs a helper: what one cannot do comes back to it.

| | |
|---|---|
| The action cannot be sent, or its simulation fails there | the server simulates it, and reports the failure if there is one |
| The process ends by itself (out of memory…) or cannot load the study | its action goes back to the server; it is not replaced before the next study |
| No answer for 60 s, the server having nothing else to do | the process is ended, its action goes back to the server |
| Its N-1 state is not the server's | it is given no action of that contingency |
| Another study is loaded, or the server stops, even killed | the helpers end: they live as long as their standard input |

The backend's log says how many actions the helpers simulated (`[helpers]` lines);
the `result` event carries it too (`reassessment_parallelism`).

## 6. Ruled out

- **Threads on the server's network**: it has one working variant for all of
  them. pypowsybl's option for one per thread only works from Python's main
  thread, and the analysis does not run there.
- **Threads, each on its own copy** (the recommender's own parallel
  reassessment): they share one Java memory, whose clean-up stops them all.
  Never faster at these numbers of actions
  (`docs/architecture/simulation-pipeline.md` of the recommender, § 6).
- **`fork`**: the Java machine inside pypowsybl does not survive it.
- **Handing the network over in binary** instead of loading the study: the N-1
  state then differs in its last digits, and so does what follows.
- **Several actions in one security analysis**: other results, see
  [`action-simulation-2026-12.md`](action-simulation-2026-12.md) § 5.
