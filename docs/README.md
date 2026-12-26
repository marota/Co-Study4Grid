# Co-Study4Grid — Documentation

This folder holds design docs, feature specs, performance retrospectives,
architectural proposals, and data-pipeline references for the project.
The root `CLAUDE.md` is the canonical project overview; everything here
drills into specific subsystems.

## Layout

```
docs/
├── features/        Active feature / behavior reference docs
├── performance/     Current perf reference + history/ of shipped & rejected PR writeups
├── backend/         Backend-scoped reference (recommender models, etc.)
├── architecture/    Refactoring plans, code-quality audits
├── proposals/       Not-yet-implemented ideas, brainstorm decks, rejected designs
├── data/            External data pipelines (OSM → XIIDM conversion, etc.)
└── user-guide/      Printable getting-started guide (French + English PDFs) and its capture pipeline
```

## When to look where

| I want to… | Go to |
|------------|-------|
| Understand how a shipped feature is supposed to behave | `features/` |
| Diagnose a perf regression or see what's been tuned | `performance/` (and `performance/history/` for retrospectives) |
| Find an ongoing refactoring plan or quality audit | `architecture/` |
| Evaluate or revive a rejected / proposed design | `proposals/` |
| Regenerate a grid dataset | `data/` |
| Hand an operator a printed guide, or update it after a UI change | `user-guide/` |

## Active feature docs (`features/`)

| File | Topic |
|------|-------|
| [`save-results.md`](features/save-results.md) | Session save/reload contract + regression-guard matrix. |
| [`interaction-logging.md`](features/interaction-logging.md) | Replay-ready event log contract. |
| [`action-overview-diagram.md`](features/action-overview-diagram.md) | Map-pin overlay on N-1 NAD + the interactive overflow viewer; filter chips + un-simulated pin pipeline. |
| [`interactive-overflow-analysis.md`](features/interactive-overflow-analysis.md) | Iframe overflow viewer (0.7.0): layer toggles, hierarchical ↔ geo layout, pin overlay injection, postMessage envelope. |
| [`detachable-viz-tabs.md`](features/detachable-viz-tabs.md) | Pop viz tabs into standalone windows; tied/detached sync. |
| [`combined-actions.md`](features/combined-actions.md) | Dual-action simulation via superposition (fast) + full sim (exact). |
| [`state-reset-and-confirmation-dialogs.md`](features/state-reset-and-confirmation-dialogs.md) | State-reset guards when switching contingencies / reloading. |
| [`actions-topology.md`](features/actions-topology.md) | Action formats + topology algorithms (switch → set_bus, Union-Find cache). |
| [`sld-topology-edit.md`](features/sld-topology-edit.md) | Interactive SLD topology edit → manual action card: target-topology preview (`/api/sld-topology-preview`), maneuver list, combined-card canonicalisation, six interaction events. |
| [`action-card.md`](features/action-card.md) | Remedial-action card: readable names (title = what the action acts on, ids on hover / copy), pictograms with tooltips, description under the title, max loading + overloads after grouped. The same titles name the actions of the Manual Selection and Combine Actions tables. |
| [`state-tables.md`](features/state-tables.md) | The Table (▤) of the Context, N, N-1 and Remedial action tabs — and of an action card: every branch's flow and loading, every production and consumption, beside the state it is compared with; the situation's injections and consigned lines on the Context tab; filters under each header, CSV, what a click on a row or a substation does, `POST /api/state-table`. |
| [`table-windows.md`](features/table-windows.md) | Table windows — the state tables, Manual Selection (scored), Combine Actions: beside the app — the free part of its screen, else the other screen (Settings' *Tables beside the app*, Window Management API), else floating non-modal over the network visualisation's whole height; ⧉ own window / back, the zoom kept clear of them, front order with the SLD. |
| [`sld-diagram-feeder-labels.md`](features/sld-diagram-feeder-labels.md) | SLD readability: feeders by far-end VL, generators / loads / busbars / switches / title by name, overload halo bridge, half-open charging current. |
| [`sld-halos.md`](features/sld-halos.md) | SLD halos with the NAD's colours and meaning: contingency, N-1 overloads (before any analysis), post-action overloads, action targets; the lists shared with the NAD, the bay-clone technique, targets of another voltage level. |
| [`vl-disk-interactions.md`](features/vl-disk-interactions.md) | Interactive VL disks on the NAD: hover name (labels hidden), single-click → Inspect/zoom, double-click → SLD. Delegation-based performance contract + the pointer-events click-retarget fix. |
| [`vl-name-labels.md`](features/vl-name-labels.md) | Readable voltage-level names on a large NAD: 11 px CSS-px names set under each disk by rank (contingency / overload ends, voltage, branch count), none over another, hidden during gestures, a click opens the SLD (found by position — the layer takes no pointer events), the underline instead of a pointer cursor (measured: a cursor flip restyles ~85 ms on the European grid), performance. |
| [`curtailment-loadshedding-pst-actions.md`](features/curtailment-loadshedding-pst-actions.md) | Renewable curtailment, load shedding, PST tap actions. |
| [`adding-action-type.md`](features/adding-action-type.md) | Cross-cutting checklist to integrate / upgrade a remedial-action type (lib → backend → frontend → save/log/reload triad → regression specs). Read before adding a family or touching session persistence. |
| [`frontend-ui-improvements.md`](features/frontend-ui-improvements.md) | Voltage filter, run-button placement, color codes, always-visible tabs. |
| [`game-mode-codabench.md`](features/game-mode-codabench.md) | Timed, scored Game Mode wrapper (`?game=1`) + Codabench benchmark bundle: session config, timer, ≤3-action cap, JSON/CSV log export, shared scoring, local E2E. |
| [`game-mode-rte7000-tht.md`](features/game-mode-rte7000-tht.md) | France THT scenario family: 656 N-1 cases on reconstructed French THT snapshots, graded easy/medium/hard by expert-model solvability; opening-page difficulty + count picker, sampler, hidden dates, bundled data. |
| [`game-mode-matpower.md`](features/game-mode-matpower.md) | France RTE Matpower scenario family (offline pipeline): NODE_BREAKER rebuild of the public MATPOWER RTE cases so the recommender gets coupler / node-splitting levers, Rosetta identity match onto real RTE substations for the France layout and busbar structure, N-1 screen + difficulty grading. |
| [`context-tab.md`](features/context-tab.md) | Context tab (leftmost): the Carte-Front situation map ported in — RTE-region mesh (`regionCvg`) else countries, production mix pies, consumption rings, transfers and neighbour badges on a European basemap; contingency (yellow) + overloads (orange); snapshot at `/api/config` + early read so it shows seconds before the N NAD; layout georeferencing; its table (injections, consigned lines) and the mark a row leaves on the map. |
| [`loading-view-and-flow-labels.md`](features/loading-view-and-flow-labels.md) | The NAD tabs' MW / Loading % × Flows / Impacts views (no Impacts on N): per-end loading against each end's own limit, the colour scale, readable labels in CSS px (mid-branch zoomed out, per end zoomed in, coloured first, no overlap, outlined in the voltage colour), the `Values` switch under the view toggles, the branch hover tooltip, the SLD overlay in the same view (each branch feeder's end loading, its change in Impacts), the data contract and its tests. |
| [`dark-mode.md`](features/dark-mode.md) | Light/dark theme: design-token source of truth, `useTheme` hook + pre-mount script, the "soft-background" trap, NAD/SLD diagram + overflow-viewer theming, tests. |
| [`multi-player-space.md`](features/multi-player-space.md) | Several Game Mode players on one HuggingFace Space: the multi-player gateway (`expert_backend/gateway`) — one backend process per player, fresh at each study load, routed by `/s/<session id>/`; seats by memory (up to 8 French / 2 European on the free tier), the start screen's seats line, a seat that ends mid-study reloading the study with the time left; routes, errors, settings, how to run it, tests. |

## Performance (`performance/`)

Top-level performance reference docs (the ones that still describe
current behavior, not historical retrospectives):

| File | Topic |
|------|-------|
| [`rendering-optimization-plan.md`](performance/rendering-optimization-plan.md) | Critical CSS + SVG rendering tricks (`vector-effect: non-scaling-stroke`, etc.) with regression risks. |
| [`performance-profiling.md`](performance/performance-profiling.md) | Benchmark table + methodology. |
| [`nad-profile-bare-env.md`](performance/nad-profile-bare-env.md) | Baseline measurements for N-state NAD generation. |
| [`walkthrough-network-rendering-profiling.md`](performance/walkthrough-network-rendering-profiling.md) | End-to-end profiling trace (14 MB SVG, 26 s cold path). |
| [`canvas-gesture-proxy.md`](performance/canvas-gesture-proxy.md) | The default pan/zoom renderer: a canvas copy of the network — its flow values and VL labels too, once readable — drawn during gestures, the live SVG baked once on a pause. Design and contracts, time budget on the European grid, decision log with the measurements behind each rule, tunables, next levers, how to measure (matrix + probes). |
| [`large-grid-interaction-audit-2026-11.md`](performance/large-grid-interaction-audit-2026-11.md) | Pan / zoom / navigation fluidity on the full European grid (98,960-node NAD) driven with real input events: where the time goes (main-thread style / layout / layerization, gesture-boundary restyles, wheel / drag bugs), measured prototypes, the canvas gesture proxy (`'canvas'` pan/zoom mode) and a ranked fix list. |
| [`overflow-graph-step-audit-2026-12.md`](performance/overflow-graph-step-audit-2026-12.md) | The *Overflow analysis* stage of Analyze & Suggest (`expert_op4grid_recommender` + ExpertOp4Grid), 3 to 7 times faster with 0.3.6.post1 of both libraries: where its time went on five grids, the contingency that froze the backend for 34 minutes, what each change brings, how the graphs were checked to be the same, what is left to gain (no layout in the stage, the Hierarchical view laid out on demand) and what was rejected. |
| [`action-simulation-2026-12.md`](performance/action-simulation-2026-12.md) | The simulations of the actions, the longest stage of Analyze & Suggest: what was made lighter with the same results, the cards displayed as they are assessed, how the answers were compared, and the faster ways that would change results. |
| [`parallel-action-simulation.md`](performance/parallel-action-simulation.md) | The suggested actions simulated several at a time, by up to three processes beside the server (`services/parallel_simulation/`): step 2 in 1.7 to 2.5 times less, same results. Who does what, how the answers were compared, times and costs (memory, a click right after the analysis), how many processes (`COSTUDY4GRID_SIMULATION_HELPERS`), what happens when one fails, what was ruled out. |

Historical PR writeups — one file per shipped / rejected change —
live under [`performance/history/`](performance/history/). See that
folder's index for the full list.

## Backend reference (`backend/`)

| File | Topic |
|------|-------|
| [`README.md`](backend/README.md) | Backend overview — singletons, mixin composition, NDJSON streaming. |
| [`recommender_models.md`](backend/recommender_models.md) | Pluggable recommendation models: registry, built-in random examples, three-layer filter chain, **execution-time breakdown** (step 1 / overflow / prediction / assessment / enrichment + wall-clock), post-contingency obs pre-warm + `prebuilt_obs_simu_defaut` fast path. |

## Architecture (`architecture/`)

| File | Topic |
|------|-------|
| [`2026-07-full-repo-review.md`](architecture/2026-07-full-repo-review.md) | Full-repository review (2026-07): 12-dimension audit (architecture, API contract, UX, perf, docs, delivery, security + data pipeline / Game Mode / deployment gaps) with adversarially verified findings, a sequenced deep-revision roadmap (D1–D9), and 25 quick wins. Progress tracked inline in Part V. |
| [`api-contract-machine-check.md`](architecture/api-contract-machine-check.md) | Deep revision **D2**: the unified `{detail, code}` error envelope, the `openapi.snapshot.json` machine-check + CI diff, the single frontend error extractor, and the tracked follow-ups (response models on the gzipped endpoints, `types.ts` generation, blanket-handler removal). |
| [`shared-network-concurrency.md`](architecture/shared-network-concurrency.md) | Deep revision **D3**: concurrency ownership for the shared pypowsybl `Network` — the service-level re-entrant lock over the ~13 variant-switching entry points, the HTTP-409 study-mutation busy gate, the bounded contingency-variant LRU, and the lock-ordering fix vs the NAD-prefetch drain. |
| [`notifications-and-streaming.md`](architecture/notifications-and-streaming.md) | Deep revision **D5**: one NDJSON reader (`utils/ndjsonStream.ts`) replacing five drifted parser copies, the typed notification store (`utils/notifications.ts` + `NotificationHost` — severity/sticky/dismiss/aria-live) replacing the dual toast channels + `'SUCCESS'` protocol, and cancellable analysis (AbortController + visible Cancel). |
| [`deployment-trust.md`](architecture/deployment-trust.md) | Deep revision **D7**: the lockdown profile (`COSTUDY4GRID_LOCKDOWN` disables the desktop-era filesystem RPCs with a `403 LOCKED_DOWN` on the hosted Space), the test-gated deploy + per-deploy rollback tag, and the tracked reproducible-Python-closure follow-up. |
| [`multi-player-space-design.md`](architecture/multi-player-space-design.md) | Design record of the multi-player Space (2026-12): memory / CPU per player measured on fr225_400 and the pan-European grid, the two-player interference reproduced (`scripts/game_mode/repro_two_player_interference.py`), the options compared (process per player, in-process sessions, per-session state on a shared network, a fleet of Spaces) and why a gateway with one process per player, recycled per study, was chosen. Shipped behaviour: `features/multi-player-space.md`. |
| [`followups.md`](architecture/followups.md) | In-repo issue log for deferred work (GitHub Issues are disabled on the fork). FU-1: split the deeply-coupled `useDiagrams` core. FU-2: physically replay the exported Game Mode session log. |
| [`app-refactoring-plan.md`](architecture/app-refactoring-plan.md) | Historical: Phase 1 + Phase 2 hook extraction from `App.tsx` (shipped). |
| [`phase2-state-management-optimization.md`](architecture/phase2-state-management-optimization.md) | Memoize wrapper functions with `useCallback` (shipped 0.5.0). |
| [`code-quality-analysis.md`](architecture/code-quality-analysis.md) | Continuous audit; latest deltas (§14–15) cover the 0.7.0 release + the function-LoC ceiling, postMessage envelope, FastAPI return-type follow-ups. |
| [`development-cycle.md`](architecture/development-cycle.md) | Chronological retrospective covering the four development phases through 0.7.0 (minimal end-to-end → features → consolidation → PyPSA-EUR + interactive overflow). |
| [`simulation-pipeline.md`](architecture/simulation-pipeline.md) | End-to-end backend simulation pipeline: state lifecycle, two-step analysis, manual-action flow, superposition, available modes, hypotheses, UI → config mapping. Companion to the lib's `docs/architecture/simulation-pipeline.md` (physical / numerical layer). |
| [`ronci-beon-reproducibility.md`](architecture/ronci-beon-reproducibility.md) | Calibration case `P.SAOL31RONCI` → `BEON L31CPVAN` overload: reference values per grid (reduced 98.75 % / full 96.1 %), the Hades2 SecurityAnalysis recipe, fast/slow modes, the full-grid slow-mode divergence (20→100 outer-iter fix) and the `CHALOY631` remedial action. Reproduced by `scripts/reproduce_ronci_overload.py`. |

## Proposals (`proposals/`)

Unimplemented ideas and rejected designs kept for reference.

| File | Topic |
|------|-------|
| [`rendering-lod-strategies.md`](proposals/rendering-lod-strategies.md) | **Consolidated** LoD rendering history + current plan. Supersedes `nad_optimization.md`, `network_rendering_profiling_recommendations.md`, and `spatial_lod_architecture_proposal.md`. |
| [`new-features-brainstorm-mars26.md`](proposals/new-features-brainstorm-mars26.md) | Brainstorm of 12 candidate features (batch N-1, heatmap, Cmd+K, shortcuts, …). French text. |
| [`ui-design-critique.md`](proposals/ui-design-critique.md) | UI critique (2026-05-01, code + screenshot review): consistency, hierarchy, NAD halo sizing, a11y, ActionCard density. Prioritizes design tokens + ActionCard redesign + halo cap + warning-tier + diagram legend. |
| [`decompose-ceiling-riders.md`](proposals/decompose-ceiling-riders.md) | **Tracked for next release** (deferred code-quality target #4). Files riding their tightened size/complexity ceilings (`simulation_mixin.py` 1110/1150, `VisualizationPanel.tsx` 1407/1450, …) with current margins + a concrete extraction candidate per target. |

## Data (`data/`)

| File | Topic |
|------|-------|
| [`pypsa-eur-osm-to-xiidm.md`](data/pypsa-eur-osm-to-xiidm.md) | PyPSA-Eur OSM → XIIDM 3-script conversion pipeline. |
| [`grid-layout-coordinate-scale.md`](data/grid-layout-coordinate-scale.md) | Why `grid_layout.json` MUST be raw Mercator metres (~1.4–1.6 M span) and not the legacy 8 000-unit rescale. Operator-vs-PyPSA comparison + the 2026-05-08 fix. Also the voltage levels a layout misses (NaN NAD viewBox): layout completion, root repair, frontend guards. |
| [`voltage-level-separation.md`](data/voltage-level-separation.md) | Why co-located 225/400 kV VL disks overlapped (node boost + collocated OSM buses) and the two-part fix: `svgBoost` `60×` ceiling + `separate_voltage_levels.py` layout post-processing. |

---

## Editing conventions

- Prefer editing an existing doc over creating a new one.
- If you write a new perf retrospective, drop it under
  `performance/history/` using a short kebab-case filename (no
  `perf-` prefix — the folder already conveys it).
- If you write a new active feature doc, put it in `features/` and
  add a row to the table above.
- Keep proposals small and self-contained; once implemented, either
  (a) rewrite into a `features/` doc and delete the proposal, or
  (b) move to `performance/history/` if it was a perf change.
