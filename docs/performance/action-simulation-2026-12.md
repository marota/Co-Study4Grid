# Action simulations — lighter, and shown as they come (2026-12)

**Status:** in the app; the recommender's part, which the cards one by one
need too, comes with `expert_op4grid_recommender` 0.3.7.
**Scope:** what follows the overflow graph in step 2 of Analyze & Suggest
(prediction, assessment, cards), and `POST /api/simulate-manual-action`. The
graph itself: [`overflow-graph-step-audit-2026-12.md`](overflow-graph-step-audit-2026-12.md).

## TL;DR

- **The assessment is 63 to 82 % of step 2**: one load flow per suggested
  action, one after the other. That count and those load flows are unchanged
  here; only the work around them is lighter.
- **The first analysis of a contingency takes 0 to 22 % less time, a manual
  simulation 5 to 44 % less**, for the same results.
- **The first card is ready after 8 to 39 % of the time that follows the
  graph**, instead of all of it. This is what the operator notices.

## 1. What changed

| Where | Before | Now |
|---|---|---|
| Recommender, observation of a simulated state | whole tables of lines, transformers, buses, loads, generators | the columns it uses; the voltage levels of the lines from memory |
| Recommender, switch actions | the grid's switches listed for each action | listed once per study |
| App, first cards of a study | a second `SimulationEnvironment`, with its load flow (0.4 to 0.7 s) | the study's own, when it would answer the same (`_study_env`) |
| App, name of a manual action | the voltage level of every switch of the grid (23 to 32 ms) | of the action's switches (0.4 ms) |
| App, lines open at one end | a Python loop over every branch | the rows picked on the columns |
| App, display | the cards all together, after the last simulation | one by one (`stream_actions`) |

`_study_env` refuses the study's environment when it is in DC, on another
network, on another monitoring factor, or when its limits come from a file
beside the grid. The app then builds its own, as before.

## 2. The cards one by one

`POST /api/run-analysis-step2` with `stream_actions: true` yields an `action`
event per assessed action before the `result` event
([`simulation-pipeline.md`](../architecture/simulation-pipeline.md) § 4.2).
There is no thread: the recommender's `iter_analysis_step2_discovery` is a
generator, and the network lock is free between two actions, so a diagram or a
manual simulation is served meanwhile. The first version did not take that
lock at all, and a diagram opened during the analysis could change the cards
([`shared-network-concurrency.md`](../architecture/shared-network-concurrency.md)
§ "Step 2 without the lock").

The feed sorts the cards by max loading, and the model does not return them in
that order. **The ranking is therefore provisional until the last one**; the
feed says so. The `result` event is the same with and without the option, and
it settles the display, except for what the operator changed meanwhile.

With the recommender's parallel reassessment, the first card only comes once
all the actions are simulated. The app has its own way to simulate several at a
time, which keeps the cards one by one:
[`parallel-action-simulation.md`](parallel-action-simulation.md).

## 3. Same results

Every answer of the app was compared, old code against new, on three
contingencies per grid: the N-1 and action diagrams' data, both steps of the
analysis, manual simulations, a combined pair. The old code run twice served
as a control.

| Grid | Values compared | Different |
|---|---|---|
| France 225/400 kV | 276,923 | 0 |
| France THT, RTE7000 | 337,809 | 4,741, by 1e-9 MW at most (1e-13 on a loading) |
| France, MATPOWER RTE | 782,091 | 0 |
| Europe 220–400 kV | 1,072,782 | 0 |
| France, RTE (1 contingency) | 502,612 | 0 |

The differences on France THT come from the study's environment alone: the
second one solved the base case again, from its own solution, which moved its
last digits. Without that reuse, there is none. They only show on the first
contingency, far below the load flow's own tolerance.

The same requests made between two actions (diagrams, another contingency,
manual simulations, tables) change nothing on France 225/400 kV
and MATPOWER RTE. On France THT the last digits move, exactly as when the same
analysis is run twice in a row, before this change too.

## 4. Times

CPU time, old and new code side by side, four runs of each analysis (minimum
of the last three for *next runs*). The machine was busy with other work:
the ratios hold, not durations.

| Grid (suggested actions) | First run | Next runs, after the graph | First card, share of the time after the graph |
|---|---|---|---|
| France 225/400 kV (16 / 10) | −15 % / +3 % | −15 % / −2 % | 10 % / 14 % |
| France THT, RTE7000 (16 / 15) | −7 % / −1 % | −7 % / +1 % | 8 % / 10 % |
| France, MATPOWER RTE (3 / 12) | −22 % / +1 % | −10 % / −15 % | 33 % / 39 % |
| Europe 220–400 kV (8 / 16) | −15 % / −12 % | −11 % / −6 % | 25 % / 13 % |
| France, RTE (15) | −11 % | +5 % | 10 % |

Differences of a few percent are within the noise.

## 5. Faster, but the results would change

- **Several actions in one security analysis.** Assessed again on 2026-12-25,
  now that the app simulates several actions at a time
  ([`parallel-action-simulation.md`](parallel-action-simulation.md)). Time of
  the assessment, summed over the contingencies; for the batch, its load flows
  alone, without reading their results:

  | Grid (contingencies) | One by one | Three helpers | One batch | Batch against one by one |
  |---|---|---|---|---|
  | France 225/400 kV (4) | 3.9 s | 1.1 s | 0.5 s | within 0.3 point, 0 verdict of 40 |
  | France THT, RTE7000 (4) | 8.7 s | 3.0 s | 1.4 s | within 0.24 point, 0 verdict of 61 |
  | France, MATPOWER RTE (4) | 25.0 s | 10.0 s | 5.4 s | within 0.05 point but for one action, 1 verdict of 49 |
  | Europe 220–400 kV (4) | 29.4 s | 9.6 s | 3.8 s | within 0.2 point, 0 verdict of 55 |
  | France, RTE (1) | 15.5 s | 5.4 s | 4.1 s | 7.4 points on one line, 2 verdicts of 14 |

  - *A verdict*: which branches are overloaded, and whether the action relieves
    the contingency's overloads.
  - **What is left to gain over three helpers**: 16 % (France, RTE) to 34 %
    (Europe) of step 2 at most. The cards would all come together at the end
    instead of one after the other, so the first one later than today. Where
    there is no room for helpers, the online Space first, the assessment would
    be 4 to 8 times shorter, for no memory.
  - **The 7.4 points come from the on-load tap changers**, which the load flow
    moves after the generators' voltages (today's setting): where they stop
    depends on the state the computation starts from, and a batch does not start
    from the same one. With the tap changers solved along with the generators
    (`WITH_GENERATOR_VOLTAGE_CONTROL`), batch and one by one agree to 0.005
    point, but the N state itself moves by up to 16 points on that grid. The
    four others regulate no transformer.
  - **On the one MATPOWER action, the batch is right.** It merges the two nodes
    of a voltage level that a phase shifter ties: the phase shifter is then
    short-circuited and carries a loop current of twice its limit. The load flow
    of one action leaves out a branch whose two ends are on one node, and the
    app read 0 %. Since `expert_op4grid_recommender` 0.3.8.post1 it computes
    that current, and the verdict is the same. What is left, 1 point on the
    phase shifter and 5.4 on the line next to it, is the reactive power the loop
    consumes, which the load flow of one action does not get.
  - **To build it**: a redispatch has to be given relative to the unit's output
    in N-1 and stopped at its limits. The first measurement let a unit go below
    zero, hence 1.5 point on its line; stopped at zero, both agree.
  - It needs two decisions that are not technical: the tap changers' setting,
    and a card that may differ by a few tenths of a point from the same action
    simulated by hand.
- **Looser load-flow settings, or DC**: other loadings, by construction.
