# CLAUDE.md — `expert_backend/`

FastAPI backend for Co-Study4Grid. Wraps `pypowsybl` (network +
diagrams) and `expert_op4grid_recommender` (analysis + remedial-action
recommendation) behind a stateless HTTP interface consumed by the
React frontend at `http://localhost:8000`.

For the project-wide overview see the root `CLAUDE.md`. For test
conventions and the mock layer that lets the suite run without
`pypowsybl` / `expert_op4grid_recommender` installed see
`expert_backend/tests/CLAUDE.md`.

## Layout

```
expert_backend/
├── __init__.py
├── main.py                    # FastAPI app: endpoints, CORS, gzip helpers,
│                              # config-file persistence, NDJSON streaming
├── context_map_api.py         # Context tab routes (GET /api/context-map,
│                              # GET /api/context-map/network — the liseré —,
│                              # GET /api/context-map/sites?min_mw= — the
│                              # production sites —,
│                              # POST /api/context-map/elements), registered via
│                              # install_context_map_routes(app). No network lock:
│                              # served from the snapshot taken at /api/config.
│                              # See docs/features/context-tab.md
├── state_table_api.py         # POST /api/state-table — the Table of each tab —,
│                              # registered via install_state_table_routes(app).
│                              # See docs/features/state-tables.md
├── game_api.py                # Game Mode routes (log-solution / lever-stats /
│                              # player-sessions / session-record),
│                              # registered via install_game_routes(app[, prefix]) —
│                              # split out of main.py for the size ceiling
├── gateway/                   # Multi-player gateway (the Space's CMD) — see
│   ├── __main__.py            # "Multi-player gateway" below.
│   ├── app.py                 # - FastAPI app: /s/{sid}/… routing, SPA, game
│   │                          #   routes, per-player user-config, /gw/*
│   ├── pool.py                # - seats, warm spares, fresh worker per study,
│   │                          #   idle eviction, memory watchdog
│   ├── workers.py             # - one expert_backend.main process on a Unix socket
│   ├── worker.py              # - that process's entry point (oom_score_adj)
│   ├── capacity.py            # - memory budget + per-grid reservation
│   └── proxy.py               # - streaming pass-through (NDJSON, gzip)
├── test_backend.py            # Ad-hoc integration script (not part of pytest)
├── services/
│   ├── __init__.py
│   ├── network_service.py         # NetworkService singleton — pypowsybl Network
│   │                              # loading (transparently decompresses a zipped
│   │                              # network via _resolve_network_file /
│   │                              # _extract_network_zip), branch / VL / nominal-
│   │                              # voltage queries
│   ├── recommender_service.py     # RecommenderService singleton — orchestrates
│   │                              # analysis. Composes the five mixins below.
│   ├── diagram_mixin.py           # NAD/SLD orchestrator — delegates pure
│   │                              # numerics to services/diagram/ helpers
│   ├── diagram/                   # PR #104 decomposition (ex-diagram_mixin):
│   │   ├── layout_cache.py        # - (path, mtime)-keyed grid_layout.json loader
│   │   ├── layout_completion.py   # - positions for the VLs the layout misses
│   │   │                          #   (substation siblings, else electrical
│   │   │                          #   neighbours; isolated VLs parked) and
│   │   │                          #   spreads the VLs it stacks on one point,
│   │   │                          #   one boosted disk + 30 % apart; cached
│   │   │                          #   per layout version + network fingerprint
│   │   ├── nad_params.py          # - default NadParameters factory
│   │   ├── nad_render.py          # - NAD generation + NaN-element stripping
│   │   │                          #   + NaN root viewBox/size recomputed from
│   │   │                          #   the finite metadata nodes
│   │   ├── sld_render.py          # - SLD SVG + metadata with fallbacks
│   │   │                          #   + extract_vl_switch_states (per-VL
│   │   │                          #   operable-switch baseline) AND
│   │   │                          #   extract_vl_injections (per-VL load/
│   │   │                          #   generator active-power baseline) used
│   │   │                          #   by the interactive SLD-edit feature,
│   │   │                          #   see docs/features/sld-topology-edit.md)
│   │   ├── overloads.py           # - overload filtering, element-currents,
│   │   │                          #   branch loading per end against each
│   │   │                          #   end's own limit (side_limits,
│   │   │                          #   get_branch_loading — the Loading view)
│   │   ├── flows.py               # - branch + asset flow extractors (vectorised)
│   │   ├── deltas.py              # - terminal-aware flow-delta math (pure)
│   │   ├── obs_prewarm.py         # - post-contingency obs prewarm helper
│   │   │                          #   (build_prewarmed_obs) — drives the
│   │   │                          #   _cached_obs_n1 cache that lets
│   │   │                          #   run_analysis_step1 skip the LF
│   │   └── action_patch.py        # - /api/action-variant-diagram-patch
│   │                              #   pipeline (PR #108): snapshot capture,
│   │                              #   VL topology diff, focused-NAD subtree
│   │                              #   extraction, payload orchestrator.
│   │                              #   compute_vl_topology_diff +
│   │                              #   get_disconnected_branches_from_snapshot
│   │                              #   stay re-exported as static methods on
│   │                              #   DiagramMixin for test backwards-compat.
│   ├── analysis_mixin.py          # Two-step orchestrator — delegates pure
│   │                              # numerics to services/analysis/ helpers
│   ├── analysis/                  # PR #104 decomposition (ex-analysis_mixin):
│   │   ├── action_enrichment.py   # - LS / curtail / redispatch / PST / topology
│   │   │                          #   details (compute_redispatch_details, 0.8.0)
│   │   ├── mw_start_scoring.py    # - MW-at-start dispatcher + per-type math
│   │   │                          #   (incl. the `redispatch` classify tag, 0.8.0)
│   │   ├── analysis_runner.py     # - AC→DC fallback worker, PDF-polling stream
│   │   ├── overflow_cut.py        # - the lines the overflow graph cut, as a step-2
│   │   │                          #   card (`disco_` ids, origin overflow_analysis)
│   │   └── pdf_watcher.py         # - overflow PDF glob + mtime filter
│   ├── parallel_simulation/       # The suggested actions simulated several at a time,
│   │   │                          # by processes beside the server that hold the same
│   │   │                          # study (`context["simulate_actions"]` of the
│   │   │                          # recommender) — same results, see
│   │   │                          # docs/performance/parallel-action-simulation.md
│   │   ├── helpers.py             # - SimulationHelpers: started at the first
│   │   │                          #   contingency, shares the actions out, takes back
│   │   │                          #   what a process cannot do; stopped by reset()
│   │   ├── channel.py             # - one process seen from the server (pickles on
│   │   │                          #   its standard input / output)
│   │   ├── helper_process.py      # - what it runs: load the study, follow the
│   │   │                          #   contingency, simulate
│   │   ├── helper_count.py        # - how many: processors, memory, grid, or
│   │   │                          #   COSTUDY4GRID_SIMULATION_HELPERS (0 for a player
│   │   │                          #   of the gateway, and in the tests)
│   │   └── variants.py            # - their states solved on the server's network after
│   │                              #   the result event, for the diagrams
│   ├── simulation_mixin.py        # Manual-action + superposition orchestrator
│   ├── simulation_helpers.py      # PR #104 decomposition — stateless helpers
│   │                              # (setpoint math incl. redispatch, PST parsing,
│   │                              # care mask, metrics, result serialisation,
│   │                              # is_injection_action for the GST path,
│   │                              # split_target_mw: an action's MW total
│   │                              # spread pro rata over its elements, …)
│   ├── antenna_aggregates.py      # Evacuation-antenna aggregates (recommender
│   │                              # 0.3.4+): curtail_/redispatch_<antenna_id>
│   │                              # name their antenna, not a generator — rebuilt
│   │                              # and described from the analysis' score params
│   │                              # (docs/features/curtailment-loadshedding-pst-
│   │                              # actions.md § 8)
│   ├── model_selection_mixin.py   # Active recommender model + overflow-graph
│   │                              # toggle. A regular base class of
│   │                              # RecommenderService (explicit composition);
│   │                              # update_config / reset call
│   │                              # _apply_model_settings / _reset_model_settings
│   ├── state_table_mixin.py       # The Table of the N / N-1 / action states:
│   │                              # get_state_table positions the variants (N, the
│   │                              # contingency's, the action's) under the network
│   │                              # lock and restores them; state_tables/ builds
│   │                              # the rows
│   ├── state_tables/              # The rows of the tabs' tables, pure:
│   │   ├── places.py              # - TableMeta: display names, nominal voltages,
│   │   │                          #   RTE region / country of a voltage level (the
│   │   │                          #   Context tab's zoning), types of the plants
│   │   │                          #   matched onto untyped generators
│   │   ├── branch_rows.py         # - Flows: every branch of a state (lines, 2WT,
│   │   │                          #   PST, 3WT, tie / boundary lines, HVDC), its flow
│   │   │                          #   at end 1 and its loading, + their changes
│   │   ├── injection_rows.py      # - Injections: every generator, battery, load and
│   │   │                          #   exchange, its MW, status, set point, limits; what
│   │   │                          #   a connected one without a flow means per state
│   │   ├── consignation_rows.py   # - Consigned lines: the Context snapshot's, their
│   │   │                          #   rating, the circuits left beside them
│   │   └── context_tables.py      # - the Context tab's two tables, from its snapshot
│   │                              #   (no variant, no lock). One-way: context_map
│   │                              #   never imports this package
│   ├── injections.py              # Generators, batteries and loads as one table
│   │                              # (injection_frame / read_injections), in the
│   │                              # operator's signs — a production and a consumption
│   │                              # positive. Read by the state tables and by the
│   │                              # Context snapshot; imports neither
│   ├── service_lock.py            # D3 (2026-07) — concurrency ownership for
│   │                              # the shared Network: @with_network_lock /
│   │                              # @with_network_lock_stream decorators over
│   │                              # the variant-switching entry points. See the
│   │                              # "Concurrency ownership" section below.
│   ├── study_gc.py                # freeze_study (end of /api/config) /
│   │                              # unfreeze_study (reset()): the loaded study
│   │                              # kept out of the garbage collector's way
│   ├── api_errors.py              # D2 (2026-07) — unified {detail, code} error
│   │                              # envelope: AppHTTPException + the three
│   │                              # FastAPI exception handlers installed by
│   │                              # install_error_handlers(app). Uncaught
│   │                              # exceptions → generic logged 500 (no str(e)
│   │                              # path leak). See "API error contract" below.
│   ├── overflow_labels.py         # Overflow-graph nodes labelled by the display
│   │                              # names (VoltageLevelNames) when
│   │                              # /results/pdf/{filename} serves the HTML —
│   │                              # both layouts; a longer name set smaller,
│   │                              # on two lines
│   ├── overflow_relayout.py       # The hierarchical overflow HTML rebuilt from
│   │                              # its embedded MODEL and run through dot
│   │                              # again (upstream build_interactive_html):
│   │                              # display names, NAD voltage rings, sqrt
│   │                              # widths, constrained-path group, overload
│   │                              # halo. Served once per file (cache); raw
│   │                              # layout if dot fails
│   ├── overflow_graph_model.py    # The overflow graph as data for the Geo view
│   │                              # (GET /api/overflow-graph, overflow_graph_api.py)
│   ├── overflow_readability.py    # <style>+<script> the overlay injects:
│   │                              # report threshold, passive-chain folding,
│   │                              # app font, label outlines; DELTA_* palette
│   ├── overflow_palette.py        # <style> the overlay injects: the viewer in
│   │                              # the app's colours — redispatch in the
│   │                              # Impacts palette, the legend's Constrained
│   │                              # path / Overloads swatches as the Geo view's
│   ├── overflow_selection.py      # <style>+<script> the overlay injects: back
│   │                              # to the whole graph after a node selection
│   │                              # (empty space, the node again, Show all chip,
│   │                              # Clear selection); a pan is not a click
│   ├── overflow_overlay.py        # PR #116 (0.7.0) — pin / filter overlay
│   │                              # injector for the interactive HTML overflow
│   │                              # viewer. `inject_overlay(html)` grafts the
│   │                              # cs4g `<style>` + `<script>` block (and
│   │                              # pinGlyph.js) before `</body>` of the
│   │                              # upstream alphaDeesp viewer. The injected
│   │                              # "Action pins filters" sidebar section
│   │                              # is always visible and hosts the canonical
│   │                              # pins on/off toggle + Show-unsimulated /
│   │                              # Combined-only checkboxes only; severity
│   │                              # / action-type / Max-loading widgets were
│   │                              # moved to the React-side ActionFilterRings
│   │                              # strip and travel via `cs4g:filters`.
│   │                              # Its pins mirror the Geo view's (the
│   │                              # Overflow Analysis & Actions tab's default).
│   ├── context_map/               # Context tab — the Carte-Front situation map,
│   │                              # PORTED (no Carte-Front dependency):
│   │   ├── snapshot.py            # - capture_snapshot: pypowsybl tables read once
│   │   │                          #   at /api/config (regionCvg / genreCvg are
│   │   │                          #   property columns), before the NAD prefetch;
│   │   │                          #   keeps every injection for the tab's table
│   │   ├── aggregate.py           # - mesh (RTE regions, else countries), production
│   │   │                          #   by type, consumption, inter-zone transfers
│   │   ├── nuclear.py             # - nuclear units layer (plants at real coords,
│   │   │                          #   RTE site → plant, level P / maxP)
│   │   ├── sites.py               # - production sites of every type but nuclear
│   │   │                          #   (generators of one type per substation, from
│   │   │                          #   a capacity threshold): Pmax, else plants.py's
│   │   │                          #   installed capacity, else the output; per
│   │   │                          #   threshold via service.sites(min_mw)
│   │   ├── consignations.py       # - the consignation rule (Carte-Front, on a
│   │   │                          #   situation): 400/225 kV line or 2WT with no
│   │   │                          #   current at either end (I NaN / < 0.5 A) AND
│   │   │                          #   isolated at both VLs (TOPO read per candidate
│   │   │                          #   VL from get_node_breaker_topology; alone, or
│   │   │                          #   with node wiring / other consigned circuits).
│   │   │                          #   Run by capture_snapshot (inside the network lock)
│   │   ├── network_layers.py      # - payloads of the network layers: the 400/225 kV
│   │   │                          #   outline (liseré, parallel circuits melted, own
│   │   │                          #   route) and the consignations (in the map payload)
│   │   ├── plants.py              # - power_plants.json beside an untyped network
│   │   │                          #   (PyPSA-EUR; scripts/pypsa_eur/
│   │   │                          #   match_power_plants.py): types each zone's
│   │   │                          #   untyped MW by its matched fleet's typical
│   │   │                          #   output (capacity × load factor)
│   │   ├── situation.py           # - situation.json beside a PyPSA-EUR network
│   │   │                          #   rebuilt on a real hour (scripts/pypsa_eur/
│   │   │                          #   build_situation.py): the hour, its dispatch
│   │   │                          #   and the sources the map credits
│   │   ├── georef.py              # - VL lon/lat: substationPosition, else layout
│   │   │                          #   (op4grid-plan calibration / Mercator fit)
│   │   ├── geography.py           # - ported constants (region pivots, badges),
│   │   │                          #   basemap, projection
│   │   ├── builder.py             # - payload assembly + element geometry
│   │   ├── service.py             # - context_map_service singleton (capture /
│   │   │                          #   lazy build / capture_id / elements)
│   │   └── resources/europe_countries.geojson  # Natural Earth outlines
│   ├── gzip_response.py           # Per-endpoint gzip helpers (moved out of
│   │                              # main.py for the size ceiling; re-imported there
│   │                              # as _maybe_gzip_json / _maybe_gzip_svg_text)
│   ├── game_solutions.py          # Game Mode solution capitalisation store —
│   │                              # shared per-(network, contingency) JSON base
│   │                              # (novelty/bonus + usage frequencies) behind
│   │                              # POST /api/game/log-solution + player-session
│   │                              # count (player_session_count). Pure file IO,
│   │                              # no pypowsybl; root resolved per call:
│   │                              # COSTUDY4GRID_GAME_SOLUTIONS_DIR →
│   │                              # COSTUDY4GRID_DATA_DIR/game_solutions →
│   │                              # repo-local game_solutions/ (gitignored).
│   │                              # _effective_base_dir probes writability and
│   │                              # falls back to repo-local when the configured
│   │                              # mount (e.g. an HF bucket) isn't writable, so
│   │                              # a bad mount never 500s a retention.
│   ├── game_sessions.py           # Game Mode session records — one JSON per game
│   │                              # (its interaction log + Codabench session log)
│   │                              # under <root>/game_sessions/<player>/, rewritten
│   │                              # at each commit (POST /api/game/session-record),
│   │                              # an older version never overwriting a newer.
│   │                              # Root: COSTUDY4GRID_GAME_SESSIONS_DIR →
│   │                              # COSTUDY4GRID_DATA_DIR/game_sessions → repo-local
│   │                              # (gitignored); same writable_dir fallback.
│   │                              # See docs/features/game-mode-codabench.md.
│   ├── game_solution_models.py    # Pydantic wire models of the two game
│   │                              # endpoints — kept out of main.py so it
│   │                              # stays under the module-size ceiling
│   ├── element_names.py           # Display-name rule every view shares: a raw
│   │                              # OSM id (way/…, merged_way/…, virtual_…)
│   │                              # reads by its end substations (get_element_names,
│   │                              # SLD feeder labels, Context tab snapshot); a
│   │                              # generator / load by its name, else its
│   │                              # matched plant, else "Load — <VL>" (a name
│   │                              # shared at several VLs, e.g. the
│   │                              # situations' "Exchange with GB", gets
│   │                              # " — <VL>"); a switch
│   │                              # by the feeder its bay serves; a nameless bus
│   │                              # by the substations it ties ("Piquage A / B");
│   │                              # a line between two that tie the same ones
│   │                              # by that corridor once ("Tronçon A — B");
│   │                              # branch_side: where a branch lies, to tell
│   │                              # apart branches of one name ("côté A",
│   │                              # "entre piquages", "entre A et B")
│   ├── equipment_names.py         # Network readers applying those rules:
│   │                              # VoltageLevelNames (nameless buses — PyPSA
│   │                              # virtual buses — walked to their nearest real
│   │                              # substations, the walk stopping at three and
│   │                              # skipped when no VL is named; built once per
│   │                              # network, under a lock, by
│   │                              # network_service.voltage_level_namer — the
│   │                              # Context tab snapshot reads that one),
│   │                              # branch_names (→ get_element_names and the
│   │                              # Context tab): one name per branch — those
│   │                              # that would read alike (the stretches PyPSA
│   │                              # cut a line into at its taps, one name at
│   │                              # 225 and 400 kV, parallel circuits) told
│   │                              # apart by their voltage, else their side
│   │                              # ("BATZEL61MARL6 côté MARLENHEIM"), else
│   │                              # numbered in id order, "(1)", "(2)", as a
│   │                              # corridor's stretches are,
│   │                              # injection_names (→ get_display_names → the
│   │                              # /api/branches name map), busbar_names,
│   │                              # switch_names (node-breaker bay walk),
│   │                              # manual_action_names (describe_manual_action).
│   │                              # See docs/features/sld-diagram-feeder-labels.md § 4
│   ├── atomic_io.py               # write_json_atomic: temp file + os.replace,
│                                  # for data files several players' worker
│                                  # processes read (the auto-generated disco_
│                                  # action file)
│   └── sanitize.py                # NumPy → native-Python recursive coercion
│                                  # (`sanitize_for_json`)
├── recommenders/               # Pluggable recommendation-model subsystem:
│   ├── __init__.py                # registers the built-in models (expert /
│   │                              # random / random_overflow) at import —
│   │                              # pure registration, NO service patching
│   ├── registry.py                # register / unregister / build_recommender /
│   │                              # list_models (drives GET /api/models)
│   ├── random_basic.py            # RandomRecommender (canonical example)
│   ├── random_overflow.py         # RandomOverflowRecommender (3-layer chain)
│   ├── overflow_path_filter.py    # Path-based candidate narrowing (layer 2)
│   ├── network_existence.py       # Drop actions targeting unknown elements (layer 3)
│   └── synthetic_actions.py       # Synthetic reco / shed / curtail builders
├── openapi.snapshot.json       # D2 (2026-07) — committed app.openapi() dump.
│                              # scripts/check_openapi_contract.py diffs the
│                              # live spec against it; test_openapi_contract.py
│                              # gates it in CI. Regenerate on a deliberate
│                              # endpoint / model / status change:
│                              #   python scripts/check_openapi_contract.py --write
└── tests/                     # pytest suite — see tests/CLAUDE.md
```

## Architecture in one paragraph

`main.py` is a thin HTTP layer. All domain state lives on **two
module-level singletons**: `network_service` (raw pypowsybl Network +
metadata queries) and `recommender_service` (everything that needs
analysis state — base network, action dictionary, observation cache,
last-result, NAD prefetch, layout cache, …). `RecommenderService`
inherits from five mixins (`DiagramMixin`, `AnalysisMixin`,
`SimulationMixin`, `StateTableMixin`, `ModelSelectionMixin`) each owning a
slice of behaviour but operating on the same `self`. The composition is
intentional: state lifecycle (`__init__`, `reset`, `update_config`)
stays in `recommender_service.py` and the mixins reach into it through
`self`. Treat the mixins as one class split across files for
readability. The pluggable-recommender subsystem in `recommenders/`
plugs in through that same composition: `ModelSelectionMixin` holds
the active model + overflow-graph toggle, and
`AnalysisMixin.run_analysis_step2` builds the recommender from
`recommenders/registry.py` at dispatch time (full reference:
`docs/backend/recommender_models.md`). There is deliberately NO
import-time monkey-patching anywhere in this integration — the former
`recommenders/_service_integration.py` module that rewrote the service
class at import was removed in the 2026-07 D1 revision after it
shipped two mirror-drift bugs.

**Mixin → helper-package decomposition (PR #104 / #106).** Each
mixin is now a **thin orchestrator** that delegates stateless pure
numerics to sibling packages: `services/diagram/` (7 modules),
`services/analysis/` (8 modules), and `services/simulation_helpers.py`
(14 free functions). The split keeps the mixins manageable while
preserving `@patch` compatibility — helpers that need service
collaborators (`get_virtual_line_flow`, `run_analysis`, …) accept
them as optional callables and the mixin reads those from its own
module namespace at call time, so legacy
`@patch('expert_backend.services.analysis_mixin.*')` tests keep
working unchanged.

## Singletons & shared state

- `network_service` (the module-level `NetworkService()` singleton in
  `services/network_service.py`) — owns the
  `pypowsybl.network.Network` returned by `pn.load()`. Read-only
  consumers (frontend `/api/branches`, `/api/voltage-levels`, …) go
  through it.
- `recommender_service` (the module-level `RecommenderService()` singleton in
  `services/recommender_service.py`) — owns
  analysis state. `_get_base_network()` MUTUALISES the same Network
  object loaded by `network_service` to avoid re-parsing the .xiidm
  twice (~3-5 s on the PyPSA-EUR France grid). See
  `docs/performance/history/grid2op-shared-network.md`.

The shared Network is safe because:
1. `network_service` only reads (no variant switching).
2. `recommender_service` switches variants inside
   `_get_n_variant` / `_get_n1_variant` but always restores the
   original variant in a `try/finally`.
3. **Concurrent** callers are serialized by a service-level re-entrant
   lock — see "Concurrency ownership" below.

`pn.load()` is called WITHOUT `allow_variant_multi_thread_access=True`
on purpose — see the long `allow_variant_multi_thread_access` comment in `network_service.py` for
why enabling that is unsafe for the FastAPI thread pool today.

## Concurrency ownership (D3, 2026-07)

The single-user, single-flight assumption above no longer holds
(FastAPI threadpool + frontend `Promise.all` batches; the HuggingFace Space
once shared one process between its visitors, and now runs one process per
player behind the gateway, see "Multi-player gateway" below). Three primitives in
`services/service_lock.py` restore ownership — full rationale in
[`docs/architecture/shared-network-concurrency.md`](../docs/architecture/shared-network-concurrency.md):

1. **`self._network_lock`** (a re-entrant `RLock`) serializes every
   entry point that variant-switches the shared Network. Decorate a
   sync entry point with `@with_network_lock`; a streaming one with
   `@with_network_lock_stream` (holds the lock per resumption, not
   across `yield`s — and acquires/releases inside one `__next__` so
   Starlette's per-`next()` threadpool hopping is safe). **Any new
   method that switches variants MUST wear one of these** — the analysis
   too: its observations are variants of the shared Network.
   `test_service_concurrency.py` checks every method a route calls.
   `/api/config` additionally wraps its `reset → load → update`
   sequence in `recommender_service.network_lock()`.
2. **Study-mutation busy gate** (`try_begin_study_mutation` /
   `end_study_mutation`, a plain `Lock`): `/api/config` + the three
   analysis entry points claim it non-blocking and return **HTTP 409**
   on conflict instead of queueing a second multi-second mutation.
   Streaming endpoints release it in the generator's `finally`.
3. **Contingency-variant LRU** (`_touch_contingency_variant`, cap
   `MAX_CONTINGENCY_VARIANTS`): bounds the variant set the shared
   Network accumulates within a session; eviction calls
   `remove_variant` + drops the `_lf_status_by_variant` entry.

**Lock-ordering caveat**: the NAD-prefetch worker takes the same
`_network_lock`, so `reset()` must NOT join it (deadlock). Staleness is
handled by the `_prefetch_generation` counter instead; the drain is a
no-op when the lock is present.

## Multi-player gateway

The singletons above hold ONE study per process. On the HuggingFace Space
several people play at once, so the `Dockerfile` runs
`python -m expert_backend.gateway`, which starts one `expert_backend.main`
process (a *worker*) per player. Feature reference (routes, errors,
settings, how to run it): [`docs/features/multi-player-space.md`](../docs/features/multi-player-space.md);
design, measurements and the options it was chosen over:
[`docs/architecture/multi-player-space-design.md`](../docs/architecture/multi-player-space-design.md).

- **Routing.** A `VITE_MULTI_SESSION=1` frontend sends everything under
  `/s/<session id>/` (a random UUID per page load). The gateway forwards it to
  that session's worker (`proxy.forward`: raw bytes, streamed, so step 2's
  early `pdf` event and gzipped diagrams pass through unchanged). The
  gateway answers these itself: `/s/{sid}/api/game/*` (one writer process for
  the shared solution base), `/s/{sid}/api/user-config` (each player's copy of
  the bundled settings), `/s/{sid}/api/config-file-path` (read-only) and
  `/gw/*` (`gw/seats?network_path=` = `WorkerPool.seats_left`, the seats a
  player about to study that grid would find, their own seat counted free). Before its first study, a tab's GETs are answered by a warm
  worker, as a fresh backend would answer them (the Context tab polls
  `/api/context-map` while `/api/config` runs and expects its "no study yet"
  404). A seat that ended (idle, released, dead worker) gets
  `410 SESSION_EXPIRED`. Gateway errors carry `Cache-Control: no-store`:
  browsers may cache a 404 / 410, and a cached "no study yet" hid the
  Context tab in the first end-to-end run.
- **A fresh worker at every `POST /api/config`.** That request wipes the
  study anyway, and a process's memory only grows from study to study
  (`MALLOC_ARENA_MAX=2` slows it). `WorkerPool.bind` binds a warm spare
  **before** forwarding (the Context tab polls `/api/context-map` while
  `/api/config` runs) and stops the previous worker once its in-flight
  responses end.
- **Admission.** `capacity.Capacity`: the budget is the container's memory
  limit minus headroom and the warm spares. A player's reservation is
  265 MB per MiB of network file, at least 1.8 GB (1.8 GB French, 5.8 GB
  European). Over budget → `503 SERVER_FULL`.
- **Cleanup** (`WorkerPool.sweep`, every 30 s): seats idle for
  `COSTUDY4GRID_IDLE_TIMEOUT_S` (the frontend heartbeats every minute while
  the tab is open), dead workers, and workers over 1.5× their reservation.
  Workers raise their own `oom_score_adj`, so the kernel kills a worker
  before the gateway.
- **Per-worker env**: `COSTUDY4GRID_LOCKDOWN=1`, its own
  `COSTUDY4GRID_OVERFLOW_DIR` (overflow graphs are named after the
  contingency and picked as "the newest file in the folder", so a shared
  folder mixes players), `MALLOC_ARENA_MAX=2`.
- **Inside a worker nothing changes**: the singletons, the network lock,
  the busy gate and `reset()` all work as documented above, for that
  worker's one player. Any NEW per-study state still belongs on the
  service and in `reset()`. Data files several workers read must be
  written atomically (`services/atomic_io.write_json_atomic`).
- Tests: `tests/test_gateway.py` (stub workers in process + a live gateway
  with real worker processes), `tests/test_gateway_failures.py` (workers that
  never start, die mid-request or ignore SIGTERM; draining, housekeeping,
  entry points), `tests/test_gateway_support.py`; real-backend acceptance: `scripts/game_mode/repro_two_player_interference.py --url …
  --session-prefix` (exit 0).

## API error contract (D2, 2026-07)

Every error the API returns has ONE shape: `{"detail": <human string>,
"code": <STABLE_SLUG>}`, produced in ONE place (`services/api_errors.py`,
installed once via `install_error_handlers(app)`). Full rationale +
follow-ups in
[`docs/architecture/api-contract-machine-check.md`](../docs/architecture/api-contract-machine-check.md).

- Raise a plain `HTTPException` for the common case — the handler derives
  a `code` from the status (`400→BAD_REQUEST`, `404→NOT_FOUND`,
  `409→STUDY_BUSY`, `410→SESSION_EXPIRED`, `422→VALIDATION`,
  `500→INTERNAL`, `503→SERVER_FULL`). `detail` is
  unchanged, so `code` is purely additive.
- Raise `AppHTTPException(status, detail, code)` when a client **branches
  on the specific failure** — today that's the post-reload
  `action-variant-diagram` 400 (`code=ACTION_RESULT_UNAVAILABLE`, which
  the frontend uses to fall back to a live simulation), the 409
  study-busy gate (`code=STUDY_BUSY`), and the 403
  `code=LOCKED_DOWN` raised by `_reject_when_locked_down()` on a
  locked-down deployment (see "Deployment lockdown" below).
- **Never** put `str(exception)` in a client-visible detail for an
  UNEXPECTED error — it leaks absolute server paths. Uncaught exceptions
  are turned into a generic `500` (`"Internal server error."`,
  `code=INTERNAL`) with the real traceback only `logger.exception`-logged.
  The frontend reads all of this through one extractor,
  `frontend/src/utils/apiError.ts`.
- **Machine-check**: the OpenAPI contract is snapshotted to
  `openapi.snapshot.json` and diffed in CI (`test_openapi_contract.py` /
  `scripts/check_openapi_contract.py`). Any endpoint / request-model /
  response-model / status change fails the check until you regenerate the
  snapshot (`--write`). When you add or change an endpoint, run the
  regenerate command and review the diff — it mirrors what `types.ts`
  must track.

## State lifecycle: load → reset → reload

- **First load** (`/api/config` POST): sets `network_service.network`
  via `network_service.load_network()`, then calls
  `recommender_service.update_config(settings)` which:
  1. Updates `expert_op4grid_recommender.config` globals
     (`ENV_PATH`, `LAYOUT_FILE_PATH`, `MIN_*`, monitoring config, …).
  2. Calls `prefetch_base_nad_async()` — kicks a background thread
     that pre-computes the base NAD so the subsequent
     `/api/network-diagram` XHR is a near-instant cache hit. See
     `docs/performance/history/nad-prefetch.md` and
     `docs/performance/history/nad-prefetch-earlier-spawn.md`.
  3. Loads the action dictionary (`load_actions` +
     `enrich_actions_lazy`). Auto-generates `disco_*` actions for
     every line if the file lacks them.
  4. Pre-builds a `SimulationEnvironment` cached on
     `_cached_env_context` — saves ~4-8 s per
     `/api/run-analysis-step1` call.

- **Context-tab snapshot**: between `network_service.load_network()` and
  `recommender_service.update_config()`, `/api/config` calls
  `context_map_service.capture(network, layout_path, network_path)` (after a
  `context_map_service.reset()` alongside `recommender_service.reset()`). It
  never raises; the map itself is built lazily by the first
  `GET /api/context-map`, which may arrive while `update_config` is still
  running (the frontend polls early and tells studies apart by `capture_id`).
  See `docs/features/context-tab.md`.

- **Re-load** (any subsequent `/api/config`): `recommender_service.reset()`
  is called BEFORE the new network is loaded. `reset()` MUST clear
  every per-study cache on the service. The full list (also
  documented at `docs/features/state-reset-and-confirmation-dialogs.md`):
  `_last_result`, `_is_running`, `_generator`, `_base_network`,
  `_simulation_env`, `_last_disconnected_element`, `_dict_action`,
  `_analysis_context`, `_saved_computed_pairs`, `_cached_obs_n*`,
  `_cached_env_context`, `_initial_pst_taps`,
  `_lf_status_by_variant`, `_layout_cache`, `_completed_layout_cache`,
  `_prefetched_base_nad*`, `_overflow_layout_mode` (back to
  `"hierarchical"`), `_overflow_layout_cache` (empty dict),
  `_last_step2_context`, `_last_step2_signature`. Adding a new instance-level cache?
  Add it here too — otherwise it WILL leak across studies (see the
  `_layout_cache` regression fixed on
  `claude/fix-grid-layout-reset-8TYEV`).

- **Garbage collector**: `/api/config` ends with `freeze_study()`
  (`services/study_gc.py`): the study leaves the collector's view, which
  would walk its several hundred thousand objects at every full collection.
  `reset()` starts with `unfreeze_study()`: what is frozen and holds itself
  in a cycle, the network included, is not freed before that. So whatever a
  study replaces along the way (an analysis, a diagram) belongs after the
  load, as it does today.

- **Drain order matters**: `reset()` calls
  `_drain_pending_base_nad_prefetch()` FIRST so a still-running
  prefetch thread cannot finish after reset and write into the next
  study's cache.

## API surface (one-liners; root `CLAUDE.md` has the full table)

Diagram & topology:
- `GET  /api/branches` / `/api/voltage-levels` / `/api/nominal-voltages`
  — read-only metadata.
- `GET  /api/network-diagram` — base-state NAD. Serves the
  prefetched diagram when available (saves ~5-6 s on large grids).
  Supports `?format=text` to return a JSON header + raw SVG body
  (saves ~500 ms of `JSON.parse` on 25 MB SVG strings — see
  `docs/performance/history/loading-parallel.md`).
- `POST /api/contingency-diagram` / `/api/action-variant-diagram` /
  `/api/focused-diagram` / `/api/action-variant-focused-diagram`
- `POST /api/contingency-diagram-patch` / `/api/action-variant-diagram-patch`
  — **SVG-less per-branch deltas** for the frontend DOM-recycling
  fast path (PR #108). Return the same flow / contingency / topology
  metadata as the full endpoints but omit the multi-MB SVG body. The
  frontend's `utils/svgPatch.ts` clones the already-mounted N-state
  SVG and patches it with this delta — ~80 % faster tab switches on
  the ~12 MB French NAD. See
  `docs/performance/history/svg-dom-recycling.md`.
- `POST /api/n-sld` / `/api/contingency-sld` / `/api/action-variant-sld`
  — each response now carries a `switch_states` map (per-VL
  operable-switch booleans) AND an `injections` map (per-VL load /
  generator active-power baseline: `kind`, `p`, gen `min_p` / `max_p` /
  `energy_source`), driving the interactive SLD-edit baseline, AND a
  `feeder_labels` map (`build_feeder_labels` — per-feeder
  `{name, other_vl, label, kind}`: a branch's `label` = far-end VL name +
  parallel index for feeder relabelling, `name` = friendly/operator name
  bridging friendly-named overloads to the IIDM-id-keyed SLD cell; a
  generator / load / busbar's `label` = its display name), AND a
  `switch_labels` map (`switch_names` — `disjoncteur ATTAQL61MANDA`, read by
  the maneuver list). See `docs/features/sld-diagram-feeder-labels.md`.
  Each also carries `branch_loading` (and, N-1 / action, `loading_deltas`)
  for the SLD's Loading % view — read grid-wide like the NAD's, narrowed to
  the voltage level's branches (`_keep_sld_branches`).
- `POST /api/state-table` — the Table of a tab, or of an action card
  (`state_table_api.py`): every branch (`flows`) or every injection
  (`injections`) of N, of the contingency beside N, of an action beside its
  contingency (`StateTableMixin.get_state_table`, network lock); the
  situation's `injections` / `consignations` for the Context tab
  (`services/state_tables/context_tables.py`, from its snapshot, no lock). See
  `docs/features/state-tables.md`.
- `POST /api/sld-topology-preview` — re-renders the VL SLD with the
  user's staged switch overrides applied on a throwaway variant
  (topological-colouring, NO load flow). Response carries
  `stale_flows: true`. See `docs/features/sld-topology-edit.md`.

Analysis:
- `POST /api/run-analysis-step1` — detect overloads (returns once).
- `POST /api/run-analysis-step2` — resolve, **streaming** NDJSON.
  Caches the overflow graph by an input signature
  (`_last_step2_signature`); a re-run with an identical signature
  skips the graph rebuild and re-executes only action discovery — the
  model-swap fast path. Its results do not replace the actions already
  simulated on the contingency in `_last_result` (each entry records its
  `contingency`): a first guess keeps its variant diagrams, NAD and SLD
  (`_with_earlier_simulations`). With `stream_actions`, an `action` event per
  action comes before `result`, as soon as it is assessed
  (`services/analysis/step2_actions.py`): the action joins `_last_result`
  first, since a click on its card asks for its diagram. The network lock is
  held up to each event, free between two.
- `POST /api/run-analysis` — single-step legacy NDJSON stream.
- `GET  /api/models` — list registered recommender models.
- `POST /api/recommender-model` — lightweight swap of the active
  recommender model (`_apply_model_settings`); no network reload, no
  action-dictionary rebuild. Leaves `_last_step2_signature` intact so
  the overflow-graph cache is reused across a model swap.
- `GET /api/overflow-graph?file=` — the overflow graph of an overflow
  HTML as data (`overflow_graph_api.py` →
  `services/overflow_graph_model.py`): voltage-level nodes (display name,
  production / consumption, flags), lines (`line` = the branch id the
  NAD draws, report, colour, style, flags, loadings of an overload) and
  the viewer's layers with their members. The Overflow Analysis &
  Actions tab's Geo view (frontend `OverflowGeoView`, the tab's default)
  draws it over the N-1 NAD, under the action pins; it reads the
  file, so it serves a reloaded session too. Replaces the server-side
  geo SVG transform (`/api/regenerate-overflow-graph`, retired).
- `POST /api/simulate-manual-action` — one-off simulation. Optional
  `voltage_level_id` field used to auto-name user-built manual actions in
  display names (`describe_manual_action`: `"Manoeuvre manuelle sur
  MANDARINS 400kV: disjoncteur MANDAL71WARAN ouvert"`, raw ids without a
  loaded network).
- `POST /api/simulate-and-variant-diagram` — combined NDJSON stream
  emitting `{type:"metrics"}` then `{type:"diagram"}` so the
  sidebar can update ahead of the SVG.
- `POST /api/compute-superposition` — combined-pair effect.

Session & user config:
- `POST /api/save-session`, `GET /api/list-sessions`,
  `POST /api/load-session`, `POST /api/restore-analysis-context`.
- `GET/POST /api/user-config`, `GET/POST /api/config-file-path`.

Game Mode:
- `POST /api/game/log-solution` — capitalise a retained proposition into
  the shared solution base (`services/game_solutions.py`); returns the
  novelty verdict (+bonus points) and per-action usage frequencies. Pure
  file IO — no network lock / busy gate; the store serializes its own
  read-modify-write with a module-level lock and writes records
  atomically (temp file + `os.replace`).
- `GET /api/game/lever-stats` — top-N most-used unitary levers of a
  (network, contingency) context, tagged by equipment family
  (`voltage_level` / `branch` / `generation` / `load` / `other`).
  Read-only store scan; feeds the Game Mode beginner-assistance panel.
- `GET /api/game/player-sessions` — distinct sessions a player already
  recorded in the shared base (`player_session_count`): `session_count` +
  the concrete `session_names` (sorted, case-insensitive). Seeds the default
  session name (first FREE `<player> — session <n>` index) AND lets the config
  screen block a colliding name before Start — a count-plus-one heuristic
  re-suggests a taken name when the recorded indices have gaps. Read-only.
- `POST /api/game/session-record` — store the latest version of a game's
  session record (`services/game_sessions.py`): the interaction log compiled
  over every committed study + the Codabench session log, saved by the
  frontend at each Next / timeout and, final, on the results screen. One file
  per game, atomically rewritten; a `version` not above the stored one is
  dropped (`stored: false`). 400 on a non-UUID `session_id` or a record over
  16 MB; 422 before the first committed study (`n_studies_committed ≥ 1`).

OS pickers & static:
- `GET  /api/pick-path?type=file|dir` — spawns a tkinter subprocess.
- Static mount at `/results/pdf/` → `Overflow_Graph/`.
- **Deployment lockdown (D7, 2026-07)**: the desktop-era filesystem RPCs
  (`POST /api/config-file-path`, `POST /api/save-session`,
  `GET /api/list-sessions`, `POST /api/load-session`, `GET /api/pick-path`)
  each call `_reject_when_locked_down()` first, which raises
  `403 {code: LOCKED_DOWN}` when `COSTUDY4GRID_LOCKDOWN` is truthy
  (`main._LOCKDOWN`, set in the `Dockerfile` for the public Space). The
  read-only app config (`GET /api/user-config`, `GET /api/config-file-path`)
  stays open so the SPA boots. Unset locally → unchanged. Any NEW
  filesystem-touching RPC MUST wear the guard. See
  [`docs/architecture/deployment-trust.md`](../docs/architecture/deployment-trust.md).
- **Optional same-origin SPA mount (0.8.0)**: when `COSTUDY4GRID_FRONTEND_DIST`
  (default `frontend/dist/`) holds an `index.html`, the built React app is
  mounted at `/` via `StaticFiles(html=True)`. Mounted **last** so every
  `/api/*` and `/results/*` route declared above keeps priority over the
  catch-all; inert when the dist is absent, so local dev is unaffected. This
  lets the HuggingFace Docker Space serve UI + API from one uvicorn process
  (port 7860). See `deploy/huggingface/` + the root `Dockerfile`.

## Streaming responses (NDJSON)

`/api/run-analysis`, `/api/run-analysis-step2`, and
`/api/simulate-and-variant-diagram` use FastAPI `StreamingResponse`
with `application/x-ndjson`. Events are JSON lines:
- `{"type":"pdf", "pdf_url":..., "pdf_path":...}` — overflow graph
  file ready (delivered EARLY so the UI can show it before results).
  Event / field names kept for session-schema backward compatibility;
  the referenced file is now an interactive `.html` viewer by default
  (`config.VISUALIZATION_FORMAT="html"` set in
  `recommender_service.update_config`) and `.pdf` on legacy installs.
- `{"type":"result", ...}` or `{"type":"metrics", ...}` /
  `{"type":"diagram", ...}` — final payloads.
- `{"type":"error", "message":...}` — failure event; stream closes.

Do NOT route streaming endpoints through `_maybe_gzip_*`. The
per-endpoint gzip helper is for non-streaming responses only —
wrapping NDJSON in gzip buffers events until a flush, breaking the
early-PDF guarantee. This was the root cause behind the global
`GZipMiddleware` rollback (see the rollback note atop `main.py`,
`docs/performance/history/per-endpoint-gzip.md`).

## Per-endpoint gzip

Two helpers in `services/gzip_response.py`, imported by `main.py` under
their historical names:
- `_maybe_gzip_json(payload, request)` — wraps any JSON-serialisable
  payload, gzips when ≥ 10 KB and the client signals
  `Accept-Encoding: gzip`.
- `_maybe_gzip_svg_text(diagram, request)` — JSON header + raw SVG
  body (for `/api/network-diagram?format=text`). Skips the
  client-side `JSON.parse` on the multi-MB SVG string.

Both set `Vary: Accept-Encoding`. Threshold and compression level are
tunable via the `GZIP_MIN_BYTES` / `GZIP_LEVEL` constants in
`services/gzip_response.py`.

## NumPy → JSON sanitization

pypowsybl returns NumPy scalars / arrays inside dicts that FastAPI's
default JSON encoder rejects. `services/sanitize.py:sanitize_for_json`
recursively coerces them to native Python types and is called in every
endpoint payload. Don't return raw NumPy from a service method —
either call `sanitize_for_json` at the boundary or convert inside the
service itself.

## Variants & load flow

`_get_n_variant()` and `_get_n1_variant(contingency)` clone from a
clean N-state baseline (NEVER from the current working variant — that
could inherit modifications from a prior action simulation). They run
the AC load flow with `_run_ac_with_fallback`, which retries in slow
mode if `PYPOWSYBL_FAST_MODE` is on and AC fails, then gives its flow to a
transformer with both ends on one node (the recommender's
`complete_loop_flows`: the load flow leaves it out, which reads as 0 %).
How each variant's load flow ended — N's included — is kept in
`self._lf_status_by_variant` (`_keep_lf_status`), so `get_n1_diagram` and
the state tables read it (`_lf_status_for_variant`) without re-running the
load flow.

`_ensure_n_state_ready()` and `_ensure_n1_state_ready()` are guards
called at the entry of analysis / simulation endpoints. They join any
in-flight NAD prefetch thread (so it can't race on variant changes)
and pin the working variant. Add them to any new entry point that
operates on the shared network.

## Layout cache (`_layout_cache`)

`DiagramMixin._load_layout()` parses `grid_layout.json` into a pandas
DataFrame and caches it on the service keyed by `(path, mtime)`. Used
as `fixed_positions` for NAD generation. Two invariants:
1. `reset()` MUST clear `_layout_cache` (see "State lifecycle"
   above) — otherwise the previous study's layout leaks into the new
   grid's NAD.
2. The `(path, mtime)` key auto-invalidates when the file changes,
   so warm-process workflow stays fast.

A layout is often older than the network: `_generate_diagram` passes
`_load_layout_for(network)`, the layout plus a position for every voltage
level it misses, with the voltage levels it stacks on one point spread apart
(`services/diagram/layout_completion.py`), cached on
`_completed_layout_cache` per layout frame + network fingerprint (cleared
by `reset()` too). Without it pypowsybl's GEOGRAPHICAL layout puts those
voltage levels on its own scale or at NaN, and the root viewBox turns NaN;
`nad_render` also recomputes a NaN root viewBox from the finite nodes. See
[`docs/data/grid-layout-coordinate-scale.md`](../docs/data/grid-layout-coordinate-scale.md)
§ "Voltage levels the layout misses".

## NAD prefetch

`prefetch_base_nad_async()` is called from `update_config()` right
after `LAYOUT_FILE_PATH` is set. It:
1. Pre-warms `self._base_network` in the main thread (so the worker
   sees an O(1) attribute access — no lazy-init race).
2. Spawns a daemon thread named `NADPrefetch` that calls
   `self.get_network_diagram()`.
3. Stores the result on `_prefetched_base_nad`, errors on
   `_prefetched_base_nad_error`, completion on
   `_prefetched_base_nad_event`.

`/api/network-diagram` calls `get_prefetched_base_nad(timeout=60)`
which blocks on the event then either returns the cached diagram or
re-raises the worker exception. Falls through to a fresh compute if
no prefetch was ever started (e.g. tests bypassing `update_config`).

## Adding endpoints

1. Add the Pydantic request model at the top of `main.py` near the
   existing models.
2. Add the route. Import any service method via the singleton
   (`network_service` / `recommender_service`).
3. Wrap non-streaming JSON responses in `_maybe_gzip_json(payload,
   http_request)` if the payload can grow large (≥ 10 KB).
4. Mirror the path in `frontend/src/api.ts` (axios method) and the
   master table in the root `CLAUDE.md` (and add a row to the API
   table there).
5. Add a test under `expert_backend/tests/` — see
   `tests/CLAUDE.md` for the mock layer that lets it run without
   `pypowsybl` installed.
6. **Regenerate the OpenAPI contract snapshot** — the new route (and any
   request/response model) changes `app.openapi()`, so
   `test_openapi_contract.py` will fail until you run
   `python scripts/check_openapi_contract.py --write` and commit the
   updated `openapi.snapshot.json`. Review that diff — it's the record of
   the contract change. If the response is a small, stable, NumPy-free
   dict, prefer declaring a `response_model` (see the D2 seed models) so
   the response shape is machine-checked too; large gzipped payloads keep
   returning a bespoke `Response` and are covered structurally by the
   snapshot only.
7. Errors: raise a plain `HTTPException` (the handler adds the `code`), or
   `AppHTTPException(status, detail, code)` when the frontend must branch
   on the failure — see "API error contract" above. Never `str(e)` an
   unexpected error into the client detail.

## Loading view data (`branch_loading`, `_side_limits_cache`)

Every NAD response carries `branch_loading` — `{branch: [end1 %, end2 %]}`,
each end's current against that end's permanent limit (a line's single-side
limit holds for both ends; a transformer's unlimited side is `null`) — and,
from the N-1 / action diagrams, `loading_deltas` (the larger end's change vs
N / vs N-1, categorised like the flow deltas). Reading the limits costs
~0.2 s on the RTE grid; they do not change with the variant, so
`DiagramMixin._side_limits_for` caches them per network object
(`_side_limits_cache`, a weak reference + the table; cleared by `reset()`).
The action patch snapshots the action variant's loading with its flows,
before the variant switch. The three SLD endpoints carry the same tables
for the voltage level's branches (the SLD overlay follows the Loading view).
See
[`docs/features/loading-view-and-flow-labels.md`](../docs/features/loading-view-and-flow-labels.md).

## Adding a new per-study cache

1. Initialise the field in `RecommenderService.__init__` — keep
   them grouped by purpose with a short comment.
2. **Clear it in `reset()`** — same group / order as `__init__`.
3. Document it in the "What `reset()` clears" list in
   `docs/features/state-reset-and-confirmation-dialogs.md`.
4. If the field holds a thread / future / event, drain or cancel it
   inside `_drain_pending_*` helpers BEFORE clearing the field —
   look at `_drain_pending_base_nad_prefetch` for the pattern.

## Conventions

- **Logging**: `logger = logging.getLogger(__name__)`. Use it
  (no `print`, no `traceback.print_exc()`) for new code — the
  code-quality gate enforces this (PR #104).
- **Ruff** is configured in `pyproject.toml` with a narrow
  `E9` + `F` ruleset (real bugs only — no stylistic rules). Run
  `ruff check expert_backend` before committing.
- **Error handling at the API boundary**: services raise standard
  exceptions; `main.py` translates them to `HTTPException` with a
  meaningful detail message. Internal validation that "can't fail"
  shouldn't be there — trust the caller.
- **No backwards-compatibility shims**: when a feature changes,
  update the consumers in the same commit (frontend, tests).
- **Auto-generated standalone**: no manual mirroring is required.
  `npm run build:standalone` regenerates
  `frontend/dist-standalone/standalone.html` from the React source
  tree; the legacy hand-maintained `standalone_interface.html` has
  been decommissioned (PR #101).

## Running

```bash
# From project root
python -m expert_backend.main
# Or
uvicorn expert_backend.main:app --host 0.0.0.0 --port 8000
```

CORS defaults to the local Vite dev/preview origins on loopback
(`localhost` / `127.0.0.1` on `:5173` and `:4173`) so the dev frontend
can hit the backend cross-origin without opening it to every web page.
A wildcard (`allow_origins=["*"]`) is now explicit opt-in via
`CORS_ALLOWED_ORIGINS="*"`; a comma-separated list overrides the default
for a specific deployment (see `.env.example`). The same-origin
HuggingFace Space needs no entry (same-origin requests don't trigger
CORS).
