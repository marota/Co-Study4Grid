# Tests — Co-Study4Grid

## Overview

Co-Study4Grid has two test suites: **backend** (Python/pytest) and **frontend** (TypeScript/Vitest). Both run without the heavy domain packages (`pypowsybl`, `expert_op4grid_recommender`, `grid2op`) — a mock layer in `conftest.py` stubs them out.

## Running Tests

### Backend (pytest)

```bash
# From project root:
pytest                          # Run all backend tests
pytest expert_backend/tests/test_mw_start.py  # Single file
pytest -k "TestMwStart"         # By class/pattern
pytest -x                       # Stop on first failure
```

Configuration in `pytest.ini`:
- `testpaths = expert_backend/tests`
- `python_files = test_*.py`

### Frontend (Vitest)

```bash
cd frontend
npm run test                    # Run all frontend tests (Vitest)
npx vitest run                  # Non-interactive mode
npx vitest run src/components/ActionFeed.test.tsx  # Single file
```

Configuration in `frontend/vite.config.ts` (Vitest plugin).

## Backend Test Structure

### conftest.py — Shared Setup

- Installs mock modules for `pypowsybl`, `expert_op4grid_recommender`, and submodules into `sys.modules` (only when the real package is unavailable)
- Provides fixtures: `mock_network` (pypowsybl network with lines/transformers/VLs), `mock_network_service`, `recommender_service_instance`
- `reset_config` (autouse) — snapshots and restores `expert_op4grid_recommender.config` after each test
- `restore_study_state` (autouse, once per file) — unloads the study a file has loaded: `network_service`, `recommender_service`, `context_map_service` and the config are back as the file found them
- `load_study` — loads a study into the service singletons, in the sequence of `POST /api/config`
- `stub_network_variants` — a stand-in network, with its N and contingency variants

### Where a Test Gets Its Network

Every test file passes when it runs alone, and the full suite gives it nothing more: `restore_study_state` has unloaded what the files before it loaded. Without a study, `RecommenderService._get_base_network()` reads `config.ENV_PATH`, the recommender's sample grid, which its PyPI package does not ship, and fails with `FileNotFoundError: Network file not found`. So each test provides its own network:

- **A mocked simulation** (`_get_simulation_env` replaced) requests `stub_network_variants` too: `simulate_manual_action` positions the base network on the N and contingency variants before it simulates (`test_configurable_mw.py`, `test_dynamic_actions.py`).
- **A real study** is loaded once per file, by a module-scoped fixture that calls `load_study(settings)` (`test_combined_actions_integration.py`) or by a `POST /api/config` through the `TestClient` (`test_demo_scenario_small_grid.py`). `load_study` holds the network lock as the route does, then waits for the base-NAD prefetch: that thread switches the variants of the network the tests read.
- **The recommender called directly** needs `config.ENV_NAME`, `ENV_FOLDER`, `ENV_PATH` and `ACTION_FILE_PATH`, set together (`test_environment_detection.py`).

### Test Files by Domain

#### API & Service Layer
| File | Description |
|------|-------------|
| `test_api_endpoints.py` | FastAPI endpoint testing with TestClient and mocked services (covers the patch endpoints `/api/contingency-diagram-patch`, `/api/action-variant-diagram-patch`, `/api/simulate-and-variant-diagram`; plus `TestStudyMutationBusyGate` for the D3 HTTP-409 gate, `TestResponseModels` for the D2 response-model field-completeness, `TestEventLoopSafety` for the QW2 sync-`def` guard, `TestSessionPathTraversal` for the QW7 `session_name` traversal guard, `TestCorsDefault` for the QW3 loopback-default CORS + `_resolve_cors_origins`, and `TestLockdownProfile` for the D7 lockdown profile — the filesystem RPCs return `403 LOCKED_DOWN` when `COSTUDY4GRID_LOCKDOWN` is set, read-only config stays open, and everything works when unset). |
| `test_api_errors.py` | **D2 error contract** (`services/api_errors.py`): `AppHTTPException` + `_code_for` mapping, the three handlers, the security-critical "uncaught exception → generic 500, NO `str(e)` leak", the `ACTION_RESULT_UNAVAILABLE` discriminator reaching the client, and a response-validation-failure → generic-500 integration proof. |
| `test_openapi_contract.py` | **D2 machine-check**: the live `app.openapi()` must equal the committed `openapi.snapshot.json` (regenerate with `check_openapi_contract.py --write`), plus the `{detail, code}` envelope on 422 / 404. |
| `test_service_concurrency.py` | **D3 concurrency ownership** (`services/service_lock.py` + service wiring): re-entrant network lock, cross-thread study-gate release + HTTP-409 gate, `@with_network_lock[_stream]` serialization + per-`next()` lock release + no-op fallback, the contingency-variant LRU (eviction / reuse-reorder / never-evict-working / reset clears it), the NAD-prefetch `_prefetch_generation` staleness discard (the lock-ordering deadlock fix), and every service method a route calls holding the lock. |
| `test_recommender_service.py` | RecommenderService config updates and action enrichment |
| `test_network_service.py` | NetworkService initialization, loading, and element lookup |
| `test_gateway.py` | **Multi-player gateway** (`expert_backend/gateway`, see `docs/features/multi-player-space.md`): stub workers in process (`gateway_stub_worker.make_stub_app` over `httpx.ASGITransport`) — a fresh worker per study load and the old one stopped, two players on different networks never crossing, `410 SESSION_EXPIRED` / `503 SERVER_FULL` / `max_players`, idle sweep vs heartbeats, a dead worker ending only its player, the memory watchdog, gateway-served game routes and per-player user-config, the `Referrer-Policy`, the seats left per grid (`/gw/seats`), a tab without a study answered like a fresh backend vs a seat that ended (`410`, `Cache-Control: no-store`) — plus a live gateway with real worker processes on Unix sockets (`python -m expert_backend.tests.gateway_stub_worker`): own pid and overflow folder per player, the NDJSON stream relayed as it comes, gzip passed through, a released worker's process stopped. |
| `test_gateway_failures.py` | Gateway failure paths and entry points: a worker that never starts (`500`, seat freed), dies mid-request (`410`, nothing left in flight), exits while starting, ignores SIGTERM (SIGKILL after `STOP_TIMEOUT_S`); a retired worker stopped only once its requests end; the housekeeping loop surviving a failed sweep; dead spares replaced; the bounded memory of ended seats; `GatewaySettings.from_env`, the run directory (own one removed, a given one kept), the SPA mount, `/results` outside a session, bad session ids, and `python -m expert_backend.gateway` / the worker entry point. Misbehaving workers come from `gateway_stub_worker` via `CS4G_STUB_MODE=exit|ignore-term`. |
| `test_gateway_support.py` | Gateway support: cgroup v1/v2 + meminfo budget detection (unreadable files, the smaller of cgroup and RAM, the 16 GB fallback), reservation from the (zipped) network size, `COSTUDY4GRID_OVERFLOW_DIR`, `write_json_atomic`, the worker's `oom_score_adj`, the bundled `config.json` copied once, the bounded per-player config store. |

#### Analysis & Simulation
| File | Description |
|------|-------------|
| `test_recommender_simulation.py` | Real data simulation with small test grid |
| `test_split_analysis.py` | Two-step analysis workflow (step1 overload detect, step2 resolve) |
| `test_step2_keeps_earlier_simulations.py` | A new analysis keeps the actions simulated before it on its contingency (`AnalysisMixin._with_earlier_simulations`): a simulated entry records its contingency, a first guess survives step 2 (an N-2 in any order) and its ACTION-state SLD renders, another contingency's / an untagged entry goes, the fresh result wins on a shared id, a starred suggestion survives a re-run, nothing kept is suggested again — plus the same through `run_analysis_step2` (real recommender only). |
| `test_overflow_cut.py` | The overflow analysis as a step-2 card (`services/analysis/overflow_cut.py`): the lines the graph cut (kept overloads then extras, none in antenna mode), the sorted `disco_` id, the disconnections the dictionary lacks, the card's origin / description, `AnalysisMixin._simulate_overflow_cut` (simulated on the step-1 contingency, its combined id out of the action dictionary again — the next discovery reads it —, not simulated again when the recommender suggested it, a failed simulation gives no card) and `overflow_cut.add_to_suggestions` (one card with a recommender suggestion). The card simulated after the discovery, in the result event's suggestions and in `_last_result`, is in `test_model_composition.py`. |
| `test_step1_outcome_normalization.py` | `_normalize_step1_outcome` — tolerates the recommender's typed-pipeline return (single `AnalysisContext`/`AnalysisResult`) as well as the legacy `(res, context)` 2-tuple; tuple + isinstance + structural-fallback paths, plus the service short-circuit/proceed decision. Real-dataclass cases skip under the mock layer. |
| `test_combined_actions_integration.py` | Combined action workflow integration (incl. PR #114 LS/curtailment in combined pairs) |
| `test_combined_actions_scenario.py` | Real-world combined action scenarios |
| `test_stream_pdf_integration.py` | Streaming NDJSON + PDF event integration |
| `test_resimulate_regression.py` | Re-simulation correctness after action state changes |
| `test_second_contingency_reset.py` | Guards that switching contingency clears the prior N-1 variant cleanly |
| `test_get_n1_variant_clones_from_n_state.py` | `_get_n1_variant()` clones from the clean N baseline, never from a leftover action variant |

#### Load Shedding, Curtailment, PST
| File | Description |
|------|-------------|
| `test_power_reduction_format.py` | New `loads_p`/`gens_p` power reduction format + legacy `bus=-1` compat |
| `test_renewable_curtailment.py` | Curtailment detail computation and config updates |
| `test_manual_action_enrichment.py` | Manual action enrichment (topology, description, details) |
| `test_dynamic_actions.py` | On-the-fly action creation for `load_shedding_*`, `curtail_*`, `pst_*`, `reco_*` (PR #110) |
| `test_mw_start.py` | MW Start computation for scoring (line disco, PST, load shedding, open coupling) |
| `test_configurable_mw.py` | Configurable MW reduction thresholds |
| `test_antenna_aggregates.py` | Evacuation-antenna aggregates (`curtail_` / `redispatch_<antenna_id>`, recommender 0.3.4+): params lookup, descriptions, pro-rata `split_target_mw` (production / headroom / equal fallback), rebuild from the score params instead of the id, MW at start summed over the generators, card description |

#### Core Computation
| File | Description |
|------|-------------|
| `test_compute_deltas.py` | Power flow delta calculation with terminal-aware conventions |
| `test_sanitize.py` | JSON serialization of NumPy types |
| `test_overload_filtering.py` | Overload detection and line selection |
| `test_recommender_filtering.py` | Combined action filtering logic |

#### Monitoring & Network Analysis
| File | Description |
|------|-------------|
| `test_monitoring_consistency.py` | Monitoring parameter prioritization; the branches without a permanent limit left out, on the real table of the small grid |
| `test_vectorized_monitoring.py` | Vectorized monitoring with masking and operational limits |
| `test_environment_detection.py` | Non-reconnectable element detection with analysis_date |

#### Superposition
| File | Description |
|------|-------------|
| `test_superposition_accuracy.py` | Superposition vs simulation discrepancy detection |
| `test_superposition_filtering_regression.py` | Max rho filtering for heavily loaded lines |
| `test_superposition_service.py` | On-demand superposition computation, incl. the **GST** cases for injection-action pairs (topology+injection, injection-first, injection+injection, `is_injection_action`) — 0.8.0 |
| `test_superposition_monitoring_consistency.py` | Monitoring alignment between estimation and simulation |
| `test_pst_combined_actions.py` | PST tap + combined action simulation, topology preservation, fast_mode protection |

#### PR #104 decomposition — extracted helper packages
| File | Description |
|------|-------------|
| `test_simulation_helpers.py` | Tests for the stateless helpers extracted from `simulate_manual_action` + `compute_superposition` (incl. `compute_redispatch_setpoint` + `is_injection_action`, 0.8.0) |
| `test_analysis_helpers.py` | Tests for `services/analysis/` (MW-start, action enrichment incl. redispatch details, PDF watcher, analysis runner) |
| `test_diagram_helpers.py` | 39 tests for `services/diagram/` (layout cache, NAD params, NAD render, SLD render, overloads, flows, deltas) |
| `test_diagram_mixin.py` | Orchestrator-level coverage for `DiagramMixin` after the decomposition, incl. the Loading view's data: the attach helpers, the limits cache, the NAD payloads and the three SLD payloads (narrowed to the voltage level's branches, a failed read leaving the SLD without them) |
| `test_diagram_patch_helpers.py` | Patch-endpoint delta math (`/api/n1-diagram-patch`, `/api/action-variant-diagram-patch`) — PR #108. Drives the static-method wrappers on `DiagramMixin` (`_compute_vl_topology_diff`, `_get_disconnected_branches_from_snapshot`) that delegate to `services/diagram/action_patch.py`. |
| `test_action_patch_module.py` | New helpers introduced by the action-patch extraction: `_extract_convergence_status`, `_capture_action_snapshots`, `_unpatchable_response`, `extract_vl_subtrees_with_edges` (with the injected `generate_diagram` callable), plus `build_action_patch_payload` early-return contract (soft-fail when there's no analysis result or the action id is unknown). |
| `test_obs_prewarm_for_step1.py` | Post-contingency obs prewarm + reuse pipeline: `_cache_obs_for_variant` env-resolution + fallback, `RecommenderService.reset()` clears `_cached_obs_n1_elements`, `run_analysis_step1` forwards `prebuilt_obs_simu_defaut` on cache hit, omits it on miss / when `DO_RECO_MAINTENANCE=True`, falls back to slow path when the upstream library doesn't accept the kwarg. |
| `test_n1_diagram_fast_path.py` | Fast-path guards for the N-1 diagram pipeline |

#### Pluggable recommenders (rescued from the orphaned root `tests/` — 2026-07 D1)
These need the real `expert_op4grid_recommender` (the recommenders
package `__init__` imports the concrete model classes) and
`pytest.importorskip`-skip under the mock layer:

| File | Description |
|------|-------------|
| `test_recommenders_registry.py` | register / unregister / build_recommender / list_models shape + canonical three models + `params_spec()` failure resilience (a broken model degrades to an empty param list instead of 500-ing `/api/models`) |
| `test_model_composition.py` | Explicit RecommenderService ⇄ registry composition: `ModelSelectionMixin` in the MRO, no import-time wrappers, `update_config`/`reset` delegate to the mixin, model-aware `run_analysis_step2` (unknown-model error event, overflow-graph cache fast path, `antenna_meta` + `structural_antennas` pass-through regressions — step-2 and single-step `result` events) |
| `test_model_selection_mixin.py` | `ModelSelectionMixin` state defaults + `_apply_model_settings` parsing edge cases |
| `test_models_api.py` | `ConfigRequest` schema (model / compute_overflow_graph fields) + `GET /api/models` endpoint shape |
| `test_random_recommenders.py` | RandomRecommender / RandomOverflowRecommender metadata, sampling, 3-layer filter chain |
| `test_overflow_path_filter.py` | Path-based candidate narrowing incl. the `numpy.str_` regression and the underscore-in-substation-name segment scan |
| `test_network_existence.py` | Drop dict_action entries targeting elements unknown to the loaded network |
| `test_action_enrichment.py` | `extract_action_topology` backfill + `voltage_level_id` hint propagation |

#### Performance & Regression
| File | Description |
|------|-------------|
| `test_parallel_simulation.py` | **Simulation helpers** (`services/parallel_simulation`): with fake helpers, the actions in order whoever simulates them, the first one left to the server, helpers not ready / unable / dead / silent / in another N-1 state, the contingency on screen followed, an analysis closed early, idle and end-of-study stops; a real process (answers, errors, ends with its input); how many to start; the variants solved in the background; and step 2 on the small grid, the same with and without (real recommender only). |
| `test_performance_budgets.py` | Benchmarks for large observations (2000+ lines) |
| `test_recommender_regressions.py` | MW calculation and curtailment robustness |
| `test_recommender_non_convergence.py` | Power flow convergence failure handling |

#### Infrastructure
| File | Description |
|------|-------------|
| `test_cache_synchronization.py` | Observation caching for N/N-1 calls |
| `test_islanding_mw_recommender.py` | Disconnected MW calculation on islanding |
| `test_study_gc.py` | The loaded study out of the garbage collector's view (`services/study_gc.py`): `freeze_study` / `reset()` and the thresholds around them, a replaced study freed, no garbage frozen. That `/api/config` freezes last, and not after a failed load, is in `test_api_endpoints.py` (`TestConfigLoad`; its `mock_services` fixture mocks `freeze_study`). |
| `test_early_pdf_reporting.py` | PDF event delivery before result event |
| `test_direct_file_loading.py` | Direct file loading configuration |
| `test_config_persistence.py` | Configuration file persistence |
| `test_context_map_sites.py` | Context tab production sites (`sites.py`) on a hand-built pandas network: a site is one type in one substation (two types fan out), capacity = Σ Pmax with stopped units counted, a 30 000 MW placeholder / a missing Pmax falls back on the output (flagged `output`), the inclusive operator threshold, a pumping unit produces nothing, dots filled by P / Pmax, a site of many units as one dot, the `MAX_SITES` bound, no georeference → no site, the country mesh keeps foreign sites (the region mesh does not), the plant database's installed capacity for untyped synthetic generators (types summed, output = share of the zone's slice, own typing wins, nuclear left to its layer), the service (stamped `capture_id`, per-threshold cache, unavailable map) and `GET /api/context-map/sites` (404 before load, `min_mw`, 422 out of range). |
| `test_context_map.py` | Context tab (`services/context_map`) on a hand-built pandas network: region vs country mesh, production by type (`genreCvg` → `energySource` → other, `target_p` fallback, pumps as consumption), transfers (mean of both ends, HVDC, open ends, foreign↔foreign dropped), totals, France frame + placement, the nuclear units layer (RTE site → plant, name match, real coordinates, P / maxP, stopped / disconnected, home-only), matched power plants (`power_plants.json`: a zone's untyped MW typed by its fleet's typical output, network typing wins, zone without plants stays other, nuclear plant unit by unit at real capacity adding up to the pie, source credited, unreadable / foreign-schema file ignored), real hours rebuilt by `build_situation.py` (fuel typed from the `carrier` tag, FICTITIOUS `neighbour` loads kept out of consumption and drawn towards named neighbour badges — an inner HVDC link counted once —, nuclear units grouped by their `plant` tag on its site, `situation.json` read and credited), element geometry with zone fallback, layout georeferencing (Mercator fit, op4grid-plan calibration, partial-network rejection), the service (lazy build, `capture_id`, never-raising capture, the voltage-level names handed over read, not rebuilt, a stretch between two taps named and numbered as in the contingency list, two stretches of one named line read apart by their side) and the two routes (404 before load, gzip, bound). |
| `test_context_map_consignations.py` | Context tab network layers: the consignation rule on a hand-built pandas network with a fake node-breaker topology (no current at both ends vs a charging current at one end, the 0.5 A threshold, shared node with a live line, busbar / `fict_` wiring ignored, open switch and internal connection, a group of consigned circuits tied together, bus-breaker fallback on the connection, extra-high-voltage perimeter and 380/220 → 400/225 classes, transformers, current rebuilt from P/Q, a file without flows says nothing, an unreadable topology), the snapshot (voltages, kinds, a failing detection leaves the layer out), the payload (`consignations`: items / total, points, a transformer as a point, unplaced circuits counted), the outline (parallel circuits melted, per voltage, 400 first, no kind column) and `GET /api/context-map/network` (404 before load, stamped `capture_id`). |
| `test_state_tables.py` | The rows of the tabs' tables (`services/state_tables`, `services/injections`, `StateTableMixin`): branches (flow / loading changes, a reversal, a missing limit, every kind — phase shifter, 3-winding, tie, boundary, HVDC —, a state on its own), injections (operator's signs, exchanges, types from the network then from the matched plants, what no flow means after a load flow, a divergent one and in the situation, placeholder bounds, the losses' noise read 0.0, sums to the W), consigned lines (weaker end's rating, circuits left), regions / countries, which variants each state reads and their restoration, the Context tab's two tables (totals and places = the map's); one test on a real pypowsybl network. |
| `test_state_table_api.py` | `POST /api/state-table`: the state and view asked for, the default view, the Context tables served without the recommender, the requests that name no table (400 / 422), no study (404), `ACTION_RESULT_UNAVAILABLE`, gzip. |
| `test_sld_highlight.py` | SLD highlight and switch change computation |
| `test_equipment_names.py` | Readable names (`services/equipment_names.py`): generator / load names (own name → matched plant → `Generator — <VL>`, numbering, a name shared at several voltage levels read with each one's — the situations' exchanges), busbar and switch names on a node-breaker bay layout (feeder breaker, busbar selector, coupling), `power_plants.json` main plant, the cached `network_service.get_display_names`, the named manual description (`describe_manual_action`, raw-id fallback), `name_switches_in` on step-2 descriptions, the SLD payload's `switch_labels` + injection / busbar labels, and the nameless buses (`VoltageLevelNames`: PyPSA virtual-bus taps, chains, numbering, `seen_from` line ends, `rewrite`, the SLD far end, a line between two taps on one corridor read by it once — `branch_names`: `Tronçon A — B`, stretches and parallel circuits numbered in id order, own name kept, taps on two corridors, a grid without names; branches that carry one name told apart — `TestBranchesToldApart`: by voltage, by side (`côté A`, `entre piquages`, `entre A et B`), else numbered, on taps, chains, parallel circuits, transformers, a grid without names and 200 seeded random grids with no two alike, through `get_display_names` and the SLD fallback label; the walk bounded at three substations gives the unbounded walk's names and `_pick` with any substation left out — ties, a substation at two voltages, far taps, 200 seeded random grids — and is skipped on a grid without names; `network_service.voltage_level_namer` built once by racing requests, never served for a replaced network). See `docs/features/sld-diagram-feeder-labels.md` § 4. |
| `test_sld_topology_edit.py` | Interactive SLD-edit feature — `extract_vl_switch_states` filters, `extract_vl_injections` (load/gen baseline: VL filter, non-finite coercion, attribute fallback), auto-description for switch + injection user-built actions (`build_manual_action_description`), `get_topology_preview_sld` (clones / applies / removes / restores), `_require_action` canonical-id alias, SLD endpoints stamp `switch_states` + `injections`, `/api/sld-topology-preview` HTTP-boundary (skipped when `expert_op4grid_recommender.models` is unavailable). See `docs/features/sld-topology-edit.md`. |

## Frontend Test Structure

Tests live next to their source file as `*.test.ts` / `*.test.tsx`.
Run `cd frontend && npm run test` for the full suite (~1000 specs as
of 0.6.5). Key test groups:

### App-level integration (`frontend/src/App.*.test.tsx`)

App-integration files split by domain: `App.contingency` (step1 →
step2 flow), `App.session` (save/reload), `App.settings`,
`App.stateManagement`, `App.datalist`, `App.import` (module-import
sanity), `App.stateTables` (a tab's ▤ and a card's, from the button to the
request and back to the diagrams).

### Components (`frontend/src/components/**/*.test.tsx`)

Every presentational component has a colocated test file —
`ActionCard`, `ActionCardPopover`, `ActionFeed`, `ActionFilterRings`,
`ActionSearchDropdown`, `ActionTypeIcon`,
`AdditionalLinesPicker`, `AppSidebar`, `CombinedActionsModal`,
`BranchLabelLayer`, `ComputedPairsTable`, `DetachableTabHost`,
`DiagramLabelToggles`, `DiagramLegend`, `FlowViewToggles`,
`ErrorBoundary`, `ExplorePairsTab`, `Header`, `MemoizedSvgContainer`,
`NoticesPanel`, `NotificationHost`, `OverflowGeoView` (+ `.pins.test.tsx`, the actions overview it absorbed), `OverloadPanel`, `SeverityIcon`,
`SidebarSummary`, `SldEditPanel`, `SldOverlay`, `StateTableWindow` (the
tabs' tables: the three views, filters, sort, export, following an action,
its own window), `VisualizationPanel`, `VisualizationTabBar`,
plus the three modals (`SettingsModal`, `ReloadSessionModal`,
`ConfirmationDialog`).

### Hooks (`frontend/src/hooks/*.test.ts[x]`)

One test file per hook — `useActions`, `useAnalysis`, `useDetachedTabs`,
`useDiagramHighlights`, `useDiagrams`, `useOverflowIframe`, `usePanZoom`,
`useSession`, `useSettings`, `useSidebarNotices`, `useSldFlowVisuals`, `useSldOverlay`, `useSldTopologyEdit`,
`useStateTable`, `useTheme`, `useTiedTabsSync`, plus the D4-extracted hooks
`useManualSimulation`, `useOverflowLayout`, `useActionDiagramCache`.
`useContingencyFetch` is covered transitively by `useDiagrams` + the
App-integration suite.

### Utilities (`frontend/src/utils/**/*.test.ts`)

| File | Description |
|------|-------------|
| `svgUtils.test.ts` | Barrel-level regression guards (halo layering, composite target detection, highlight ordering) |
| `svg/*.test.ts` | Unit tests for each PR #104 submodule (`idMap`, `metadataIndex`, `svgBoost`, `fitRect`, `actionPinData`, `actionPinRender`), and for the Loading view's: `loadingVisuals` (scale, formatters, printed numbers), `branchLabels` (geometry, texts, placement, hover index), `sldFlowVisuals` (the SLD in MW / Loading % × Flows / Impacts) |
| `svgPatch.test.ts` | DOM-recycling patch applier (PR #108): clone, dashed-class toggling, VL-subtree splicing, stale-response guard |
| `actionTypes.test.ts` | `classifyActionType` + `matchesActionTypeFilter` coverage |
| `sessionUtils.test.ts` | Session snapshot building + interaction-log serialization |
| `interactionLogger.test.ts` | Singleton event-log contract (sequence numbers, correlation IDs) |
| `mergeAnalysisResult.test.ts` | Step1+step2 field merging |
| `overloadHighlights.test.ts` | N-1 overload classification |
| `popoverPlacement.test.ts` | Pin-popover positioning |
| `dataTable.test.ts` | The tables' engine: thresholds, text / picked / threshold filters, either end, choice and options, sort and its ties, picker values and counts, CSV |
| `stateTables.test.ts`, `branchTable.test.ts`, `injectionTable.test.ts`, `consignationTable.test.ts` | What each state and view of the tabs' tables declares: headers per state, columns shown, default sort, summaries, CSV headers and file names. Row factories: `src/test/stateTables.ts` |
| `playerSession.test.ts` | Multi-player Space session (`utils/playerSession.ts`): the per-load UUID (and its `getRandomValues` fallback), the expiry signal (once per seat, re-armed by a study load), the keep-alive (heartbeat every minute, at once on coming back into view, paused after 15 min hidden, failed / error heartbeats ignored, `seated: false` after a seat → expiry) and the release beacon on `pagehide` (not for the back/forward cache, no crash without `sendBeacon`). |
| `frontend/src/api.multiSession.test.ts` | `api.ts` in a multi-player build (re-imported with `VITE_MULTI_SESSION` stubbed, a stub axios adapter): the `/s/<id>/gw/seats` call, a `410` from axios or from the three `fetch` calls signalling the ended seat once until `updateConfig` re-arms it, other errors left alone, and nothing of it in a single-player build. |
| `apiError.test.ts` | The D2 unified-error extractor (`utils/apiError.ts`): axios `{detail, code}` envelope, the `ACTION_RESULT_UNAVAILABLE` / `STUDY_BUSY` discriminators, FastAPI 422 `detail`-array flattening, and the fallback chain (axios message → provided fallback → plain `Error`). |
| `ndjsonStream.test.ts` | The D5 single NDJSON reader (`utils/ndjsonStream.ts`): chunk splitting + cross-chunk carry-over, trailing unterminated-line flush, blank/malformed-line skipping, null body, and abort (pre-aborted → nothing; mid-stream → stops without flushing the partial). |
| `notifications.test.ts` | The D5 typed notification store (`utils/notifications.ts`): severity/sticky defaults, de-dupe, dismiss / clear / clearSeverity, subscriber notification, snapshot-reference stability (for `useSyncExternalStore`), and auto-expiry under fake timers. |
| `fileRegistry.test.ts` | Structure-regression guard — fails if an expected source file disappears |
| `specConformance.test.ts` | Layer-4 spec contracts for interaction-log events |
| `userObservableInvariants.test.ts` | Runtime Vitest twin of `scripts/check_invariants.py` |

### Game Mode (`frontend/src/game/*.test.ts`)

`scoring.test.ts` (scoring formula + log/CSV export — the twin lock against
the Codabench Python scorer), `presets.test.ts`, and `useGameSession.test.ts`
cover the timed-session state machine (the latter mocks `../api` and also
covers the per-commit solution log: payload shape, skip-when-empty, async
feedback merge into the derived session log, novelty toast, fail-soft on a
rejected POST). `solutionLog.test.ts` covers the lever/signature computation
(MW-agnostic injection levers, manual-maneuver decomposition, catalogue
fallback) + the `buildLeverInteraction` mapping (injection levers →
dynamic-action id) + wire payload/feedback mapping + bonus summation;
`GameResults.test.tsx` covers the novelty-bonus / usage-frequency rendering;
`GameConfigScreen.test.tsx` covers the landing (incl. the first-free session
index over the recorded `session_names`, the duplicate-name Start block, and
the seats asked for the first study's network — the graded set's in France THT
mode); `GameSeatsLine.test.tsx` the seats line (seats left, full, nothing on a
single-player server / a failed read / no network yet, re-read every 15 s);
`useGameSession.test.ts` also the reload of a study whose seat ended (timer
resumed, Retry keeping the time, stale error cleared, `reload_reason` logged,
the banner until dismissed / next study / quit) and `GameShell.test.tsx` the
`GameSeatNotice` banner;
`GameHintsPanel.test.tsx` covers the beginner-assistance lever hints
(category tags, collapse/reopen, hidden on empty base / failed fetch, the
simulating→simulated feedback, the re-run block, cross-marking from the
`simulatedActionIds` snapshot, and the injection-lever default-delta simulate).
The backend twin is `expert_backend/tests/test_game_solutions.py` (store,
novelty, dedup, frequencies, lever stats + categories, player session names,
endpoints), with `test_game_sessions.py` for the session records (versions,
stale drops, path safety, fallback, endpoint). The real-backend replay lives in
`scripts/game_mode/e2e_game_session.py` (not part of the Vitest suite; needs
pypowsybl + `expert_op4grid_recommender`).

## Common Testing Patterns

### Backend
- **Heavy mocking**: `unittest.mock.MagicMock`, `@patch` decorators
- **Fixtures**: `@pytest.fixture` for service instances, environments, mock observations
- **MockAction class**: Simulates grid2op action objects with `loads_bus`, `gens_bus`, `loads_p`, `gens_p` attributes
- **Observation mocks**: NumPy arrays for `rho`, `load_p`, `gen_p`, `p_or` with `name_line`/`name_load`/`name_gen` lists
- **Pattern**: Create service -> inject mock context -> call method -> assert fields

### Frontend
- **Component testing**: React Testing Library (`render`, `screen`, `fireEvent`, `waitFor`)
- **Mock modules**: `vi.mock('../api')`, `vi.mock('../utils/svgUtils')`
- **Props-based**: Construct `defaultProps` -> override specific fields -> render -> assert DOM
- **Async assertions**: `await screen.findByText()` for dynamic content
- **Pattern**: Build props with test data -> `render(<Component {...props} />)` -> query DOM

## Key Data Structures in Tests

```typescript
// ActionTopology (frontend)
{ lines_ex_bus: {}, lines_or_bus: {}, gens_bus: {}, loads_bus: {},
  loads_p?: { LOAD_1: 0.0 }, gens_p?: { WIND_1: 0.0 } }

// LoadSheddingDetail
{ load_name: 'LOAD_1', voltage_level_id: 'VL_ALPHA', shedded_mw: 42.5 }

// CurtailmentDetail
{ gen_name: 'WIND_1', voltage_level_id: 'VL_WIND', curtailed_mw: 80.0 }
```

```python
# Backend action content — new power reduction format
{"set_load_p": {"LOAD_1": 0.0}}
{"set_gen_p": {"WIND_1": 0.0}}

# Backend action content — legacy bus disconnection format
{"set_bus": {"loads_id": {"LOAD_1": -1}}}
{"set_bus": {"generators_id": {"WIND_1": -1}}}

# Action topology (new format)
{"loads_p": {"LOAD_1": 0.0}, "gens_p": {"WIND_1": 0.0}}

# Action topology (legacy format)
{"loads_bus": {"LOAD_1": -1}, "gens_bus": {"WIND_1": -1}}
```

## Notes

- Backend tests run without `pypowsybl` or `expert_op4grid_recommender` installed — `conftest.py` stubs them
- Some integration tests (e.g., `test_recommender_simulation.py`, `test_stream_pdf_integration.py`) use real test data from the `expert_op4grid_recommender` package when available
- Frontend tests require `npm install` in the `frontend/` directory
- `expert_backend/test_backend.py` is an ad-hoc integration script that requires a running backend — it is NOT part of the pytest suite. Invoke directly with `python expert_backend/test_backend.py`.
- `scripts/pypsa_eur/` carries its own pytest coverage for the
  PyPSA-EUR → XIIDM pipeline (`test_build_pipeline.py`,
  `test_calibrate_thermal_limits.py`, `test_generate_n1_overloads.py`,
  `test_regenerate_grid_layout.py`). Run with `pytest scripts/pypsa_eur`.
- **Removed** (by PR #103 / PR #104): `test_ui_regressions.py` (its
  assertions targeted strings in the decommissioned
  `standalone_interface.html`; equivalent coverage now lives in the
  four parity scripts under `scripts/` and in the Vitest
  `userObservableInvariants.test.ts` + `specConformance.test.ts`
  files), and the frontend `standaloneInterface.test.ts` /
  `cssRegression.test.ts` files.
