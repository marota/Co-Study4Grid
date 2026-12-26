# CLAUDE.md - Co-Study4Grid

## Project Overview

Co-Study4Grid is a full-stack web application for **power grid contingency analysis and N-1 planning**. It provides an interface to the `expert_op4grid_recommender` library, allowing operators to simulate element disconnections, visualize network overflow graphs, and receive prioritized remedial action recommendations.

## Architecture

**Monorepo** with two main components plus a standalone HTML mirror:

```
Co-Study4Grid/
├── CLAUDE.md                  # This file — project overview + standalone parity audit
├── README.md                  # User-facing project description + quick start
├── CHANGELOG.md               # Per-release changelog (current: 0.9.0)
├── CONTRIBUTING.md            # Contributor setup, code-quality gate
├── pyproject.toml             # Python project metadata + ruff config (E9/F ruleset)
├── pytest.ini                 # Pytest config (testpaths = expert_backend/tests)
├── expert_backend/            # Python FastAPI backend
│   ├── CLAUDE.md              # Backend-scoped guide (singletons, mixins, lifecycle)
│   ├── main.py                # FastAPI app: endpoints, CORS, NDJSON streaming
│   ├── context_map_api.py     # Context tab routes (/api/context-map[/elements])
│   ├── state_table_api.py     # The tabs' tables (/api/state-table)
│   ├── gateway/               # Multi-player gateway (the Space's CMD): one
│   │                          # expert_backend.main process per player, fresh at
│   │                          # each study load, routed by /s/<session id>/ —
│   │                          # capacity / workers / pool / proxy / app
│   ├── test_backend.py        # Ad-hoc integration script (not part of pytest)
│   ├── recommenders/          # Pluggable recommendation-model registry: registry.py,
│   │   │                      # random_basic / random_overflow canonical examples,
│   │   │                      # overflow_path_filter + network_existence sampling
│   │   │                      # filters, synthetic_actions builders. Models are
│   │   │                      # registered at package import; the service integration
│   │   │                      # is EXPLICIT composition (RecommenderService inherits
│   │   │                      # ModelSelectionMixin; AnalysisMixin.run_analysis_step2
│   │   │                      # consumes the registry — no import-time patching).
│   │   │                      # Full reference: docs/backend/recommender_models.md
│   ├── services/
│   │   ├── network_service.py     # pypowsybl Network singleton + metadata queries
│   │   ├── recommender_service.py # Analysis orchestrator (composes the 5 mixins below)
│   │   ├── diagram_mixin.py       # NAD/SLD orchestrator — delegates to services/diagram/
│   │   ├── analysis_mixin.py      # Two-step analysis orchestrator (model-aware step-2
│   │   │                          # dispatch through the recommenders registry) —
│   │   │                          # delegates to services/analysis/
│   │   ├── simulation_mixin.py    # Manual-action + superposition orchestrator
│   │   ├── model_selection_mixin.py # Active recommender model + overflow-graph toggle
│   │   ├── state_table_mixin.py   # The Table of the N / N-1 / action states:
│   │   │                          # positions the variants — rows in state_tables/
│   │   ├── simulation_helpers.py  # Stateless helpers extracted from simulation_mixin (PR #104)
│   │   ├── overflow_overlay.py    # Pin / filter overlay injector for the interactive
│   │   │                          # HTML overflow viewer (PR #116, 0.7.0)
│   │   ├── overflow_labels.py     # Overflow-graph nodes labelled by the display
│   │   │                          # names, when the HTML is served
│   │   ├── overflow_relayout.py   # Hierarchical overflow graph laid out again
│   │   │                          # with dot from the viewer's MODEL: display
│   │   │                          # names, NAD voltage rings, sqrt widths,
│   │   │                          # constrained-path backbone, overload halo
│   │   ├── overflow_readability.py # Viewer sidebar: report threshold + passive-
│   │   │                          # chain folding; app font, label outlines
│   │   ├── overflow_palette.py    # The viewer in the app's colours: Impacts
│   │   │                          # redispatch, legend swatches as the Geo view's
│   │   ├── overflow_selection.py  # Back to the whole graph after selecting a
│   │   │                          # node: empty space, Show all; a pan is no click
│   │   ├── overflow_graph_model.py # The overflow graph as data (nodes, lines +
│   │   │                          # reports + flags, layers) for the Geo view —
│   │   │                          # GET /api/overflow-graph (overflow_graph_api.py)
│   │   ├── context_map/           # Context tab — the Carte-Front situation map,
│   │   │                          # ported: snapshot (captured at /api/config),
│   │   │                          # aggregate (RTE-region mesh via regionCvg, else
│   │   │                          # countries; mix / consumption / transfers),
│   │   │                          # nuclear (units layer, as Carte-Front),
│   │                          # sites (the production sites of every other
│   │                          # type — the nuclear drawing, ringed in the
│   │                          # type's colour, from the operator's capacity
│   │                          # threshold; Pmax, else the plant database's,
│   │                          # else the output),
│   │   │                          # consignations (the Carte-Front consignation rule on
│   │   │                          # a situation: no current at either end + isolated at
│   │   │                          # both voltage levels) + network_layers (the 400/225 kV
│   │   │                          # outline — liseré — and the consignation payload),
│   │   │                          # plants (power_plants.json — real plants
│   │   │                          # matched onto untyped PyPSA generators),
│   │   │                          # situation (situation.json — the real hour
│   │   │                          # a rebuilt PyPSA network reproduces),
│   │   │                          # regions (RTE regions of a France-only
│   │   │                          # network without regionCvg: RTE line codes,
│   │   │                          # else nearest RTE substations —
│   │   │                          # resources/rte_region_points.json, built by
│   │   │                          # scripts/build_rte_region_points.py),
│   │   │                          # georef (substationPosition, else layout),
│   │   │                          # geography + Natural Earth basemap, builder,
│   │   │                          # service. See docs/features/context-tab.md
│   │   ├── state_tables/          # The rows of the tabs' tables: places (names,
│   │   │                          # voltage, region, country), branch_rows (flow and
│   │   │                          # loading of every branch), injection_rows (every
│   │   │                          # production and consumption), consignation_rows,
│   │   │                          # context_tables (the Context tab's two, from its
│   │   │                          # snapshot). See docs/features/state-tables.md
│   │   ├── injections.py          # Generators, batteries and loads as one table, in
│   │   │                          # the operator's signs (state tables + Context snapshot)
│   │   ├── parallel_simulation/   # Processes beside the server that simulate the
│   │   │                          # suggested actions with it, same results —
│   │   │                          # docs/performance/parallel-action-simulation.md
│   │   ├── gzip_response.py       # Per-endpoint gzip helpers (_maybe_gzip_*)
│   │   ├── game_solutions.py      # Game Mode shared solution base (per-context
│   │   │                          # JSON records, novelty/bonus + usage
│   │   │                          # frequencies; root via COSTUDY4GRID_DATA_DIR)
│   │   ├── game_sessions.py       # Game Mode session records — one JSON per
│   │   │                          # game (interaction log + session log),
│   │   │                          # rewritten at each commit, final on results
│   │   ├── sanitize.py            # NumPy → native-Python recursive coercion
│   │   ├── atomic_io.py           # write_json_atomic — data files several
│   │   │                          # players' worker processes read
│   │   ├── element_names.py       # Display-name rule every view shares: a raw
│   │   │                          # OSM id (way/…, merged_way/…) reads by its
│   │   │                          # end substations — contingency list, SLD
│   │   │                          # feeders, Context tab; a stretch between two
│   │   │                          # taps by its corridor (Tronçon A — B)
│   │   ├── study_gc.py            # The loaded study kept out of the garbage
│   │   │                          # collector's way (frozen at the end of
│   │   │                          # /api/config, until reset())
│   │   ├── analysis/              # PR #104 decomposition — action_enrichment,
│   │   │                          # action_cards (the card of one action),
│   │   │                          # step2_actions (a card per action as it is
│   │   │                          # assessed: `stream_actions`),
│   │   │                          # mw_start_scoring, analysis_runner, pdf_watcher,
│   │   │                          # overflow_cut (the lines the overflow graph cut,
│   │   │                          # disconnected: a step-2 card)
│   │   └── diagram/               # PR #104 decomposition — layout_cache, nad_params,
│   │                              # nad_render, sld_render, overloads, flows, deltas,
│   │                              # obs_prewarm (post-contingency obs cache prewarm
│   │                              # that lets run_analysis_step1 skip the LF),
│   │                              # action_patch (extracted action-variant patch
│   │                              # pipeline — keeps diagram_mixin under the LoC
│   │                              # ceiling)
│   └── tests/                 # pytest suite — see tests/CLAUDE.md for the mock layer
├── frontend/                  # React 19 + TypeScript 5.9 + Vite 7 frontend
│   ├── CLAUDE.md              # Frontend-scoped guide (App.tsx hub, hooks, SVG levers)
│   ├── package.json, vite.config.ts, vite.config.standalone.ts,
│   │                          # eslint.config.js, tsconfig*.json
│   └── src/
│       ├── App.tsx                # State orchestration hub (~1400 lines)
│       ├── api.ts                 # Axios HTTP client (base URL: 127.0.0.1:8000)
│       ├── types.ts               # All TypeScript interfaces (one file)
│       ├── styles/                # Design-token palette (PR #120, 0.7.0):
│       │                          # tokens.css (CSS custom properties) +
│       │                          # tokens.ts (typed colors / space / text /
│       │                          # radius / pinColors* constants). Single
│       │                          # source of truth for the entire UI; the
│       │                          # code-quality gate enforces zero hex
│       │                          # literals outside these two files.
│       ├── hooks/                 # useSettings / useActions / useAnalysis / useDiagrams /
│       │                          # useSession / useDetachedTabs / useTiedTabsSync /
│       │                          # usePanZoom / useSldOverlay / useSldFlowVisuals (the
│       │                          # SLD's values in the diagrams' view) /
│       │                          # useContingencyFetch (svgPatch fast-
│       │                          # path + full fallback) / useDiagramHighlights (per-tab
│       │                          # highlight pipeline, the inspected element's outline
│       │                          # included, + Flow/Impacts view-mode state) /
│       │                          # useOverflowIframe (PR #116 — iframe lifecycle, layer
│       │                          # toggles, postMessage bridge, pin overlay payload) /
│       │                          # useOverflowGraph (the graph as data: the Geo
│       │                          # view, the SLD's N-1 Overflow graph mode) /
│       │                          # useOverflowGeoGraph / useOverviewPins /
│       │                          # usePinPopover / useActionPinLayer (the Overflow
│       │                          # Analysis & Actions tab's Geo view: graph layer,
│       │                          # action pins, pin card — the pin layer shared with
│       │                          # the Contingency tab's optional pins) /
│       │                          # useSldTopologyEdit (interactive SLD switch-edit →
│       │                          # manual action, 0.8.0) / useTheme (light/dark theme
│       │                          # toggle + persistence, 0.8.0) / useContextMap
│       │                          # (Context tab: situation map read while /api/config
│       │                          # still runs + contingency/overload highlights) /
│       │                          # useClickOrDoubleClick (a click told from a
│       │                          # double-click: the action rings, the Context
│       │                          # legend's choice of the units to show) /
│       │                          # useStateTable (the tabs' tables: which state is
│       │                          # open, the action following the card on view, the
│       │                          # element marked from one state to the next, what a
│       │                          # row's click does) / useDetachedWindow (one
│       │                          # element in a window of its own — the tables') /
│       │                          # useSidebarNotices (the header pill's notices)
│       ├── components/            # ContextMapView + ContextMapLayers (Context tab —
│       │                          # leftmost, the Carte-Front situation map in SVG),
│       │                          # Header, ActionFeed, ActionCard, ActionCardPopover,
│       │                          # AnalysisStatusSlot (the feed during an
│       │                          # analysis: actions assessed, "Show
│       │                          # prioritized actions" from the first one),
│       │                          # ActionSearchDropdown (editable Δ MW column
│       │                          # for redispatch in score table),
│       │                          # ActionName (an action's card title in the
│       │                          # Manual Selection / Combine Actions tables),
│       │                          # ActionTypeFilterChips,
│       │                          # ActionFilterRings (shared severity + action-type +
│       │                          # Max-loading ring strip, 0.8.0), ActionTypeIcon /
│       │                          # SeverityIcon (action-type + severity pictograms),
│       │                          # AdditionalLinesPicker,
│       │                          # VisualizationTabBar (Context | N | Contingency |
│       │                          # Overflow Analysis & Actions | Remedial action, the
│       │                          # attention glow, each tab's ▤ Table), StateTableWindow
│       │                          # (that table: StateSwitcher — the states, in its
│       │                          # title —, FlowsTable / InjectionsTable /
│       │                          # ConsignationsTable over DataTable, the generic
│       │                          # filtered, windowed table), OverflowGeoView +
│       │                          # OverflowGeoLayersPanel (the Overflow Analysis &
│       │                          # Actions tab's Geo view, its default: the actions
│       │                          # pinned on the N-1 NAD — the former Remedial action
│       │                          # overview — and the overflow graph over it),
│       │                          # ContingencyActionPins + PinCardPopover (the
│       │                          # same pins on the N-1 tab: setting + Pins switch),
│       │                          # AppSidebar (collapsible
│       │                          # shell — readability-feed PR), SidebarSummary
│       │                          # (sticky strip — hosts Clear button + overload
│       │                          # info bubble that absorbed the legacy
│       │                          # OverloadPanel affordances),
│       │                          # NotificationHost (typed toast store —
│       │                          # severity/dismiss/aria-live, PR D5),
│       │                          # VisualizationPanel, OverloadPanel
│       │                          # (kept on disk for unit-test backwards-compat;
│       │                          # no longer rendered from App.tsx),
│       │                          # ActionComparisonModal (Compare Actions:
│       │                          # the feed's cards side by side, select /
│       │                          # reject per row, more suggestions revealed
│       │                          # from its footer),
│       │                          # CombinedActionsModal, ComputedPairsTable,
│       │                          # ExplorePairsTab, SldOverlay, SldEditPanel
│       │                          # (interactive maneuver list, 0.8.0),
│       │                          # SldInjectionPopover (SLD load/gen active-
│       │                          # power editor bubble), SldViewSwitches (its
│       │                          # header's MW | Loading % and Flows | Impacts —
│       │                          # the network views' toggles), DetachableTabHost,
│       │                          # MemoizedSvgContainer, ErrorBoundary, NoticesPanel
│       │                          # (PR #122 tier system), DiagramLegend (PR #122),
│       │                          # InspectSearchField + DetachedPlaceholder (PR #116
│       │                          # — extracted from VisualizationPanel),
│       │                          # BranchLabelLayer (readable CSS-px flow
│       │                          # labels + branch hover tooltip),
│       │                          # VlLabelLayer (readable CSS-px VL names
│       │                          # on a large grid, by rank, click → SLD),
│       │                          # FlowViewToggles (MW / Loading % ×
│       │                          # Flows / Impacts + the Values switch),
│       │                          # DiagramLabelToggles (🏷 VL),
│       │                          # ZoomControls (the + / 🔍 Unzoom / -
│       │                          # row every map shares, bottom-left)
│       │                          # + modals/ (SettingsModal, ReloadSessionModal,
│       │                          #            ConfirmationDialog)
│       ├── game/                  # Timed, scored Game Mode (0.8.0; active only
│       │                          # with ?game=1) — GameShell / useGameSession /
│       │                          # gameBridge / GameConfigScreen / GameHud /
│       │                          # GameResults / GameNoveltyToast /
│       │                          # GameHintsPanel (beginner assistance:
│       │                          # community's most-used levers) / scoring /
│       │                          # gameLog / solutionLog (solution
│       │                          # capitalisation: levers + novelty bonus +
│       │                          # usage-frequency feedback) / presets /
│       │                          # GameSeatsLine (seats left on a multi-player
│       │                          # server) / GameSeatNotice (study reloaded after
│       │                          # the seat ended) / types.
│       │                          # See docs/features/game-mode-codabench.md
│       └── utils/                 # svgUtils (barrel re-exporting utils/svg/*),
│                                  # svgPatch (DOM-recycling patch applier),
│                                  # suggestionMerge (suggestions joining the displayed
│                                  # ones, one by one or together),
│                                  # overloadHighlights, sessionUtils, interactionLogger,
│                                  # popoverPlacement, mergeAnalysisResult, actionTypes
│                                  # (classifyActionType + DEFAULT_ACTION_OVERVIEW_FILTERS),
│                                  # inspectables (filterInspectables — match an element
│                                  # by its displayed name, not just its raw id),
│                                  # stateTables + dataTable (the tabs' tables: their
│                                  # states and views; filters, sort, CSV — pure) +
│                                  # placeColumns / branchTable / injectionTable /
│                                  # consignationTable (each view's columns),
│                                  # ndjsonStream (single NDJSON reader, D5),
│                                  # notifications (typed toast store, D5),
│                                  # playerSession (multi-player Space: the tab's
│                                  # session id, heartbeat / release, expiry signal),
│                                  # embedding (in another site's frame —
│                                  # the HF Space page — no detachable tab),
│                                  # fileRegistry (structure regression guard)
│           └── svg/               # PR #104 decomposition — idMap, metadataIndex,
│                                  # svgBoost, fitRect, deltaVisuals, actionPinData,
│                                  # actionPinRender, highlights, vlInteractions (VL-disk
│                                  # hover name / click-to-inspect / dbl-click SLD),
│                                  # overflowPinPayload, canvasProxy (pan/zoom
│                                  # gesture proxy — the default 'canvas' mode;
│                                  # + canvasProxyShapes / canvasProxyText:
│                                  # geometry, and the flow values + VL labels
│                                  # it draws once readable)
│                                  # + overflowOverlayRender + pinGlyph (PR #116 —
│                                  # iframe-overlay pin pipeline)
│                                  # + overflowGeo / overflowGeoRender (the Geo
│                                  # view: lines along their NAD branch, rings,
│                                  # layers) + dimmedNad (its dimmed N-1 copy)
│                                  # + loadingVisuals (Loading % colours) +
│                                  # branchLabels (label geometry / texts /
│                                  # placement / hover index) + sldFlowVisuals
│                                  # (the SLD in MW / Loading % × Flows /
│                                  # Impacts) — see
│                                  # docs/features/loading-view-and-flow-labels.md
├── standalone_interface_legacy.html  # DECOMMISSIONED 2026-04-20 — hand-maintained
│                              # single-file mirror frozen at its last version and
│                              # tracked here for reference only. Replaced by the
│                              # auto-generated `frontend/dist-standalone/standalone.html`
│                              # (`npm run build:standalone`). New UI changes land ONLY
│                              # in `frontend/src/` — do NOT edit this file further.
├── docs/                      # Design docs — organized into features/, performance/
│                              # (+ history/), architecture/, proposals/, data/.
│                              # See `docs/README.md` for the index.
├── data/                      # Sample grids: bare_env_small_grid_test, pypsa_eur_fr400,
│                              # pypsa_eur_fr225_400 (France 225/400 kV — its large
│                              # network ships compressed as network.xiidm.zip,
│                              # auto-decompressed by network_service on load)
├── benchmarks/                # Perf scripts (bench_load_study, _bench_common)
├── Overflow_Graph/            # Generated PDFs (created at runtime)
├── overrides.txt              # Pinned versions for transitive Python deps
├── requirements_py310.txt     # Python 3.10-pinned requirements superset
├── scripts/                   # Integration / parity / build helpers —
│                              # `check_standalone_parity.py`,
│                              # `check_session_fidelity.py`,
│                              # `check_gesture_sequence.py`,
│                              # `check_invariants.py`, `check_code_quality.py`,
│                              # `check_openapi_contract.py` (D2 — diffs the live
│                              # app.openapi() against expert_backend/openapi.snapshot.json),
│                              # `code_quality_report.py`, `profile_diagram_perf.py`,
│                              # `test_code_quality_report.py`,
│                              # `test_estimation_vs_simulation_small_grid.py`,
│                              # `pypsa_eur/` (full PyPSA-EUR → XIIDM pipeline
│                              # with its own pytest coverage; `build_pipeline.py`
│                              # writes a per-bundle provenance.json, D8), and
│                              # `game_mode/` (`e2e_game_session.py` — real-backend
│                              # Game Mode replay; `scoring_program/score.py` —
│                              # in-repo Codabench scorer twin of scoring.ts,
│                              # pinned to `scoring_golden.json` by test_score.py
│                              # + scoring.test.ts for cross-language parity, D8)
├── Dockerfile                 # Single-container HuggingFace Docker Space image —
│                              # same-origin SPA + FastAPI on :7860, game mode on
├── .dockerignore
├── deploy/                    # HuggingFace Space README + step-by-step SETUP.md
├── config.default.json        # Bundled first-run settings (fr225_400 grid +
│                              # per-action-type recommender minima)
├── .editorconfig              # Cross-editor indent / EOL defaults
├── .env.example               # Template for backend env vars (CORS, …)
├── .gitattributes             # Git LFS tracking for *.zip / *.png / *.jpg(eg)
│                              # (HuggingFace Space git endpoint requires LFS)
└── .gitignore                 # Excludes __pycache__/, *.pyc, *.pyo, node_modules/
```

### Per-subtree docs

| File | Scope |
|------|-------|
| `CLAUDE.md` (this file) | Project overview, API table, conventions, parity-audit pointer |
| `frontend/PARITY_AUDIT.md` | Full standalone-parity audit: feature inventory, mirror-status table, Layer 1–4 conformity findings, gap-priority list, deltas. Split out of this file 2026-04-20. |
| `expert_backend/CLAUDE.md` | Backend internals: singletons, mixin composition, state lifecycle, NDJSON streaming, gzip helpers, layout cache invariants, NAD prefetch |
| `expert_backend/tests/CLAUDE.md` | Test conventions, the `conftest.py` mock layer for `pypowsybl` / `expert_op4grid_recommender`, frontend Vitest patterns |
| `frontend/CLAUDE.md` | Frontend internals: hook split, data flow, state reset, SVG performance levers, detached/tied tabs, interaction logger contract |
| `docs/README.md` | Index of design/feature/perf/architecture/proposal docs. Start here for any `docs/**` lookup. |
| `docs/user-guide/README.md` | Printable getting-started guide (French + English PDFs, 21 pages) and its scripted capture / build pipeline — regenerate it after a UI change |
| `docs/features/save-results.md` | Save / reload session contract (JSON schema, reload flow, regression-guard matrix) |
| `docs/features/adding-action-type.md` | Cross-cutting checklist for adding/upgrading a remedial-action type (lib → backend → frontend → save/log/reload triad → regression specs) |
| `docs/features/interaction-logging.md` | Replay-ready event log contract |
| `docs/features/sld-topology-edit.md` | Interactive SLD topology edit → manual action card |
| `docs/features/sld-diagram-feeder-labels.md` | SLD feeders relabelled by far-end VL name (+ parallel index); generators / loads / busbars / switches / the title by display name (ids on hover / copy); overload-halo friendly-name↔IIDM-id bridge; the charging-current annotation explaining the "after" loading of a line opened at one end |
| `docs/features/loading-view-and-flow-labels.md` | NAD views MW / Loading % × Flows / Impacts (none on N): per-end `branch_loading` against each end's limit, `loading_deltas`, the colour scale, readable CSS-px flow labels (`BranchLabelLayer`: mid-branch zoomed out, per end zoomed in, voltage-coloured outline), the `Values` switch under the view toggles, branch hover tooltip; the SLD overlay in the same view (each branch feeder's end loading, its change in Impacts) |
| `docs/features/vl-name-labels.md` | Readable voltage-level names on a large NAD (≥ 500 VLs): `VlLabelLayer` sets 11 px CSS-px names under the disks by rank (contingency / overload ends first, then kV, then branch count), none over another, hidden during gestures; a click opens the SLD (found by position: the layer takes no pointer events); the underline instead of a pointer cursor (a cursor flip costs ~85 ms on the European grid); performance |
| `docs/features/state-tables.md` | The Table (▤) of every tab but Overflow Analysis & Actions, and of an action card: every branch's flow and loading, every production and consumption, in N, N → N-1 or N-1 → after the action; the situation's injections and consigned lines on the Context tab; one window (`StateTableWindow`) that goes from one state to the next in its title (`StateSwitcher`), a filter under each header, what a click on a row / a substation does, the element inspected outlined in every state, `POST /api/state-table`, how a column is added |
| `docs/features/table-windows.md` | The table windows (the state tables, Manual Selection once scored, Combine Actions): beside the app — the free part of its screen, else the other screen (*Tables beside the app*), else floating non-modal over the visualisation's full height (`FloatingWindow`) |
| `docs/features/action-card.md` | Remedial-action card: title = the names of what the action acts on, pictograms with tooltips (type, severity, loading, source), description under the title, max loading + overloads after grouped, raw id on hover / copy; the same titles name the actions of the Manual Selection and Combine Actions tables; the Compare Actions table (right of the *Remedial Actions* title) lists the feed's cards with the contingency's overload still the most loaded and the max loading, selects / rejects each one and reveals more suggestions |
| `docs/features/multi-player-space.md` | Several Game Mode players on one HuggingFace Space: the multi-player gateway (one backend process per player, fresh at each study load, `/s/<session id>/` routing), seats by memory, the start screen's seats line, the reload of a study whose seat ended, routes / errors / settings / tests. Design record + measurements: `docs/architecture/multi-player-space-design.md` |
| `docs/features/context-tab.md` | Context tab (leftmost): the Carte-Front situation map ported in — region mesh (`regionCvg`) else countries, mix pies / consumption rings / transfers / neighbour badges, contingency + overload highlights, snapshot at `/api/config` + early read, layout georeferencing |
| `docs/performance/canvas-gesture-proxy.md` | Default pan/zoom renderer on large grids: canvas gesture proxy design, time budget on the European grid, decision log (never restyle the canvas, pointer capture, settle on a pause), next levers, probes |
| `docs/features/vl-disk-interactions.md` | Interactive VL disks on the NAD (hover name / click → Inspect / double-click → SLD) + delegation performance contract |
| `docs/features/game-mode-codabench.md` | Timed, scored Game Mode (`?game=1`) + Codabench benchmark bundle |
| `deploy/huggingface/` | HuggingFace Docker Space deployment (Space README + `SETUP.md`) |

## Tech Stack

### Backend
- **Python** with **FastAPI** + **Uvicorn**
- **pypowsybl** - Power system network loading, load flow, and diagram generation
- **expert_op4grid_recommender** - Domain-specific grid optimization recommendations
- **grid2op** / **pandapower** / **lightsim2grid** - Grid simulation backends

### Frontend
- **React 19** with **TypeScript 5.9**
- **Vite 7** - Build tool and dev server
- **axios** - HTTP client
- **react-select** - Searchable dropdown for branch selection
- **vite-plugin-singlefile** - Auto-generated single-file standalone bundle
- **Vitest** + **React Testing Library** - Unit / integration tests

## Development Workflow

### Running the Backend

```bash
# From the project root:
python -m expert_backend.main
# Or:
uvicorn expert_backend.main:app --host 0.0.0.0 --port 8000
```

The backend serves on `http://localhost:8000`. It expects `pypowsybl` and `expert_op4grid_recommender` to be available in the Python environment.

### Running the Frontend

```bash
cd frontend
npm install
npm run dev      # Start Vite dev server with HMR
```

The frontend dev server proxies API calls to `http://localhost:8000` (hardcoded in `frontend/src/api.ts`).

### Build & Lint

```bash
cd frontend
npm run build    # TypeScript compilation (tsc -b) + Vite production build
npm run lint     # ESLint
npm run preview  # Preview production build
```

### Running Tests

Backend unit tests use `pytest` and run against the in-repo mock layer
(no live pypowsybl required):

```bash
pytest                                   # Full backend suite
pytest expert_backend/tests/test_foo.py  # Single file
```

Ad-hoc integration scripts live in `scripts/` (and `scripts/pypsa_eur/`
for the PyPSA-EUR → XIIDM pipeline). The pipeline scripts carry their
own pytest coverage (`scripts/pypsa_eur/test_*.py`) alongside the
backend suite; the rest require a running backend with real data:

```bash
pytest scripts/pypsa_eur                           # Pipeline unit tests
python scripts/pypsa_eur/test_pipeline.py          # End-to-end smoke test
python scripts/pypsa_eur/test_n1_calibration.py    # N-1 flow calibration check
python scripts/pypsa_eur/test_grid_layout.py       # Layout loading sanity check
python scripts/profile_diagram_perf.py             # NAD rendering profiler
```

Frontend unit tests use Vitest:

```bash
cd frontend
npm run test         # Run Vitest test suite
```

### Code-Quality Checks (continuous reporting)

```bash
# Generate a full JSON + Markdown report (backend + frontend metrics)
python scripts/code_quality_report.py --output reports/code-quality.json \
                                      --markdown reports/code-quality.md

# Gate a pull request: non-zero exit on threshold violation
python scripts/check_code_quality.py
```

Both scripts run in CI (`.github/workflows/code-quality.yml`). The gate
guards the reductions documented in
[`docs/architecture/code-quality-analysis.md`](docs/architecture/code-quality-analysis.md)
(no new `print()` / bare except, module-size ceilings, no `any` /
`@ts-ignore` in frontend source).

## API Endpoints

| Method | Path | Description |
|--------|------|-------------|
| GET  | `/api/user-config` | Read persisted user configuration (paths, recommender params) |
| POST | `/api/user-config` | Persist user configuration |
| GET  | `/api/config-file-path` | Get the current user-config file path |
| POST | `/api/config-file-path` | Set a custom user-config file path |
| POST | `/api/config` | Set network path, action file path, and all recommender parameters (incl. `model` and `compute_overflow_graph`) |
| GET  | `/api/models` | List registered recommendation models with their `params_spec()` and capability flags |
| POST | `/api/recommender-model` | Lightweight swap of the active recommender model (no network reload) — fired by the model dropdowns in Settings and above Analyze & Suggest |
| GET  | `/api/branches` | List disconnectable elements (lines + 2-winding transformers); its `name_map` gives the display names of the branches AND the generators / loads (`network_service.get_display_names`) — a raw-named line by its ends, a stretch between two taps on one corridor by that corridor once (`Tronçon A — B`, numbered when several: `equipment_names.branch_names`) |
| GET  | `/api/voltage-levels` | List voltage levels in the network; its `name_map` gives their display names — a nameless bus (PyPSA virtual bus) by the substations it ties (`Piquage EMALES(LES) / RANVILLE 225kV`); two taps on one line read alike but for a number (`… (2)`), and the line between them reads by its corridor instead (`Tronçon …`, `/api/branches`) |
| GET  | `/api/nominal-voltages` | Map voltage level IDs to nominal voltages (kV) |
| GET  | `/api/element-voltage-levels` | Resolve equipment ID to its voltage level IDs |
| GET  | `/api/voltage-level-substations` | Map voltage level IDs to their parent substation IDs (used by the SLD overlay and overflow pin pipeline) |
| POST | `/api/run-analysis` | Run full N-1 contingency analysis (streaming NDJSON, legacy) |
| POST | `/api/run-analysis-step1` | Two-step analysis Part 1: detect overloads |
| POST | `/api/run-analysis-step2` | Two-step analysis Part 2: resolve with actions (streaming NDJSON); with an overflow graph, the lines it cut, disconnected, join the suggestions as a card (origin `overflow_analysis`). `stream_actions: true` (the frontend's) adds an `action` event per action as it is assessed — its card, how many are done — before the same `result` event |
| GET  | `/api/network-diagram` | Get N-state network SVG diagram (NAD), with `branch_loading` (each branch's loading at each end, % of that end's permanent limit) |
| POST | `/api/contingency-diagram` | Get post-contingency N-1 diagram with flow deltas, `branch_loading` and `loading_deltas` (vs N) |
| POST | `/api/contingency-diagram-patch` | SVG-less per-branch delta for DOM-recycling fast path (PR #108), with `branch_loading` / `loading_deltas` |
| POST | `/api/action-variant-diagram` | Get network state after applying a remedial action, with `branch_loading` / `loading_deltas` (vs N-1) |
| POST | `/api/action-variant-diagram-patch` | Per-branch delta + VL-subtree splice for action DOM recycling, with `branch_loading` / `loading_deltas` |
| POST | `/api/state-table` | The *Table* of a tab (▤), or of an action card. `state` `n` / `contingency` / `action`, `view` `flows` — every branch (lines, 2-winding transformers, phase shifters told apart, 3-winding transformers, tie lines, boundary (dangling) lines, HVDC lines): its end-1 active flow and its loading — or `injections` — every generator, battery, load and exchange: its active power, status, set point and limits —, beside the state it is compared with (N for the contingency, N-1 for an action) and their changes; `state` `context`, the situation's `injections` and `consignations`, from the Context snapshot (no network lock). Each row with its voltage level(s), nominal voltage, RTE region and country (the Context tab's zoning) — `services/state_tables/`; `ACTION_RESULT_UNAVAILABLE` as the action diagram |
| POST | `/api/focused-diagram` | Generate NAD sub-diagram focused on a specific element |
| POST | `/api/action-variant-focused-diagram` | Focused NAD for specific VL in post-action state |
| POST | `/api/n-sld` | Single Line Diagram for voltage level in N state. Response includes `switch_states` (per-switch open/closed map), `injections` (per-load/generator active-power baseline) used by the interactive SLD-edit feature, `feeder_labels` (per-feeder `{name, other_vl, label, kind}` — a branch's `label` = far-end VL name + parallel index, used to relabel feeders and bridge friendly-named overloads to the SLD cell; a generator / load / busbar's = its display name) **and** `switch_labels` (per-switch display name, `disjoncteur ATTAQL61MANDA`, read by the maneuver list). `branch_loading` (per end, the voltage level's branches) gives the SLD its Loading % view. |
| POST | `/api/contingency-sld` | Single Line Diagram in N-1 state (with flow deltas + `switch_states` + `injections` + `feeder_labels` + `switch_labels` + `branch_loading` / `loading_deltas` vs N for the Loading % view). |
| POST | `/api/action-variant-sld` | SLD in post-action state (with flow deltas, `changed_switches`, `switch_states`, `injections`, `feeder_labels`, `switch_labels`, `branch_loading` / `loading_deltas` vs N-1). |
| POST | `/api/sld-topology-preview` | Target-topology preview SLD for the interactive SLD-edit feature: applies staged switch overrides on a throwaway variant and re-renders with topological colouring (no load flow; `stale_flows: true`). |
| GET  | `/api/actions` | Return all available action IDs and descriptions |
| GET  | `/api/overflow-graph?file=` | The overflow graph of an overflow HTML as data — voltage-level nodes, lines with their report and flags, the viewer's layers — that the Overflow Analysis & Actions tab's Geo view draws over the N-1 NAD, under the action pins |
| POST | `/api/simulate-manual-action` | Simulate a specific action against a contingency. Accepts an optional `voltage_level_id` field used to auto-name switch-only user actions (interactive SLD-edit feature). |
| POST | `/api/simulate-and-variant-diagram` | NDJSON stream: `{type:"metrics"}` then `{type:"diagram"}` so sidebar updates ahead of the SVG |
| POST | `/api/compute-superposition` | Compute combined effect of two actions (superposition theorem) |
| GET  | `/api/context-map` | Context tab situation map: zones (RTE regions via `regionCvg`, else countries) with production mix / consumption, inter-zone transfers, neighbour exchanges, European basemap — projected, built from the snapshot taken at `/api/config` (no network lock; served while the NAD is still generating; `capture_id` tells studies apart) |
| GET  | `/api/context-map/sites?min_mw=` | Context tab production sites of every type but nuclear — the generators of one type in one substation, from `min_mw` MW (200 by default, the Settings threshold) of installed capacity — in the shapes of the nuclear layer, each with its type, capacity and how it was identified (Pmax / plant database / output). Apart from the map so the threshold never rebuilds it |
| GET  | `/api/context-map/network` | Context tab network outline (Carte-Front's *liseré*): the 400 / 225 kV circuits as segments in the map's frame, parallel circuits melted — optional and heavier than the map, read once when the operator ticks it (the consignations ride in `/api/context-map`) |
| POST | `/api/context-map/elements` | Map position (voltage-level points, else zone points) of the elements the Context tab highlights — the contingency and its overloads |
| POST | `/api/game/log-solution` | Capitalise a Game Mode retained proposition into the shared solution base; returns the novelty verdict (+bonus points) and per-action usage frequencies |
| GET  | `/api/game/lever-stats` | Most-used unitary levers of a (network, contingency) context in the shared solution base — the Game Mode beginner-assistance hints (top-N, tagged voltage_level / branch / generation / load) |
| POST | `/api/game/session-record` | Store the latest version of a recorded Game Mode session (📼 Start-screen option, off by default, imposed by France 2025) — the game's interaction log compiled over every committed study + its Codabench session log — under `<data root>/game_sessions/<player>/`; saved at each Next / timeout and, final, when the results screen opens. An older `version` than the stored one is dropped (`stored: false`) |
| GET  | `/api/game/player-sessions` | Distinct sessions a player already recorded in the shared base — `session_count` + the concrete `session_names` (sorted). Seeds the default session name / index on the Game Mode config screen (first free index) and blocks a colliding name before Start |
| POST | `/api/save-session` | Save session folder with JSON snapshot + PDF copy |
| GET  | `/api/list-sessions` | List available session folders in a directory |
| POST | `/api/load-session` | Load session JSON and restore PDFs |
| POST | `/api/restore-analysis-context` | Restore analysis context from saved session |
| GET  | `/api/pick-path` | Open native OS file/directory picker (tkinter subprocess) |
| GET  | `/results/pdf/{filename}` | Serve generated overflow-graph files from `Overflow_Graph/` — HTML (interactive viewer, current default via `config.VISUALIZATION_FORMAT="html"`) or PDF (legacy sessions). URL path kept for backward compatibility. |
| GET  | `/gw/status` | **Gateway only** (multi-player Space): players, reserved / available memory |
| GET  | `/s/{sid}/gw/seats?network_path=…` | **Gateway only**: seats left for a player about to study that grid (`{players, seats_left, seated}`) — the Game Mode start screen |
| POST | `/s/{sid}/gw/heartbeat`, `/s/{sid}/gw/release` | **Gateway only**: keep / free a tab's seat (its backend process). Every route above is served under `/s/{sid}/` by the gateway — to that player's own process, except the Game Mode routes and `/api/user-config`, which the gateway answers itself |

## Key Patterns & Conventions

### Backend
- **Singleton services**: `network_service` and `recommender_service` are module-level singleton instances
- **Streaming responses**: Analysis uses `StreamingResponse` with NDJSON (`application/x-ndjson`), yielding `{"type": "pdf", ...}` then `{"type": "result", ...}` events
- **AC/DC fallback**: Analysis first tries AC load flow; falls back to DC if AC does not converge
- **Threaded analysis**: `run_analysis` runs the computation in a background thread and polls for PDF generation
- **JSON sanitization**: NumPy types are recursively converted to native Python types via `sanitize_for_json()`
- **Unified error contract (D2, 2026-07)**: every error is `{"detail", "code"}` produced in one place (`services/api_errors.py`, `install_error_handlers(app)`). Raise a plain `HTTPException` (code derived from status: 400/404/409/422/500) or `AppHTTPException(status, detail, code)` when the frontend branches on the failure (e.g. `ACTION_RESULT_UNAVAILABLE`, `STUDY_BUSY`). Uncaught exceptions → generic logged 500 (never `str(e)` — it leaks paths). The frontend reads it via `frontend/src/utils/apiError.ts`.
- **Machine-checked API contract (D2, 2026-07)**: `app.openapi()` is snapshotted to `expert_backend/openapi.snapshot.json` and diffed in CI (`scripts/check_openapi_contract.py`, `test_openapi_contract.py`). Regenerate on any deliberate endpoint / model / status change: `python scripts/check_openapi_contract.py --write`.
- **Concurrency ownership (D3, 2026-07)**: a service-level re-entrant lock (`services/service_lock.py`, `@with_network_lock[_stream]`) serializes the variant-switching entry points on the shared `Network`; overlapping study mutations (config load / analysis) get **HTTP 409**. See [`docs/architecture/shared-network-concurrency.md`](docs/architecture/shared-network-concurrency.md).
- **Mixin → helper-package decomposition (PR #104 / #106)**: `DiagramMixin`, `AnalysisMixin` and `SimulationMixin` are thin orchestrators. Pure numerics live in `services/diagram/`, `services/analysis/` and `services/simulation_helpers.py` respectively — dependency-injected so existing `@patch` tests keep working.
- **SVG DOM recycling (PR #108)**: patch endpoints (`/api/contingency-diagram-patch`, `/api/action-variant-diagram-patch`) return per-branch deltas + optional VL-subtree splices so the frontend can clone the already-mounted N-state SVG instead of re-downloading the full NAD (~80 % faster tab switches on large grids).
- **Interactive overflow viewer (PR #116, 0.7.0)**: `services/overflow_overlay.py` injects a Co-Study4Grid pin / filter overlay (`<style>` + `<script>` block) into the upstream `expert_op4grid_recommender` HTML viewer before serving it from `/results/pdf/{filename}`. The Geo view is not served: the frontend draws the graph (`GET /api/overflow-graph`) over the N-1 NAD (`OverflowGeoView`); the former server-side geo SVG transform is retired.
- **Shared diagram helpers**: `RecommenderService` uses `_load_network()`, `_load_layout()`, `_default_nad_parameters()`, and `_generate_diagram()` to deduplicate diagram generation logic across endpoints
- **Focused diagrams**: The `/api/focused-diagram` endpoint resolves an element to its voltage levels and generates a sub-diagram with configurable depth, useful for inspecting specific parts of large grids
- **Ruff-gated**: `pyproject.toml` configures a narrow `E9` + `F` ruleset (real bugs only); stylistic rules deliberately off

### Frontend
- **Strict TypeScript**: `strict: true`, `noUnusedLocals`, `noUnusedParameters`, `noFallthroughCasesInSwitch`
- **Functional components** with React hooks; no external state management library
- **Inline styles**: Components use inline `style` objects rather than CSS modules or utility classes
- **Design tokens (PR #120, 0.7.0)**: every colour / spacing / typography / radius value lives in `frontend/src/styles/tokens.{css,ts}`. Inline `style` objects import the typed `colors` / `space` / `text` / `radius` constants from `tokens.ts`; stylesheet rules use `var(--…)` from `tokens.css`. Raw SVG attribute setters (`element.setAttribute('fill', …)`) import the hex-valued `pinColors` / `pinChrome` constants because browsers don't reliably resolve `var(--…)` inside SVG presentation attributes. **The code-quality gate enforces zero hex literals outside the two token files.**
- **Light / dark theme (0.8.0)**: theming is a token swap, not per-component overrides — the `useTheme` hook flips a theme attribute that re-points the `tokens.css` custom properties, with a tiny pre-mount script to avoid the first-paint flash. A legibility pass covers the pypowsybl NAD / SLD chrome and the injected overflow-viewer overlay. See [`docs/features/dark-mode.md`](docs/features/dark-mode.md).
- **Component architecture (Phase 2 hook extraction, PR #109)**:
  - `App.tsx` (~1400 lines) is the **state orchestration hub** — it wires all hooks together and handles cross-hook logic (e.g., `handleApplySettings`). It should NOT contain large JSX blocks.
  - **Presentational components** live in `components/` and `components/modals/`. They receive data and callbacks via typed props; all business logic stays in `App.tsx` or in hooks.
  - `hooks/useContingencyFetch.ts` owns the N-1 diagram fetch pipeline (svgPatch fast-path + `/api/contingency-diagram` fallback + contingency-change confirm routing).
  - `hooks/useDiagramHighlights.ts` owns the per-tab SVG highlight pipeline (overload halos, contingency highlight, action targets, the inspected element's outline, delta visuals) + per-tab Flow/Impacts view-mode state.
  - `hooks/useOverflowIframe.ts` (PR #116, 0.7.0) owns the interactive overflow viewer — iframe lifecycle, layer-toggle state, postMessage bridge to the host, the action-pin overlay payload and its pin gestures (`overflowPinActions`). The Geo / Hierarchical switch (`useOverflowLayout`, **Geo by default**) is a view change: Geo is `components/OverflowGeoView.tsx` — the actions pinned on the N-1 NAD (the former Remedial action overview: `useOverviewPins`, `usePinPopover`) and the overflow graph drawn over it (`useOverflowGeoGraph`), shown from the moment the N-1 diagram exists.
  - **Tabs** (`components/VisualizationTabBar.tsx`): Context | Network (N) | Contingency (N-1) | **Overflow Analysis & Actions** (`'overflow'`) | **Remedial action** (`'action'`, focused on the selected action; an empty state without one). A simulation that lands while the operator is on Overflow Analysis & Actions selects the action without leaving it and makes the Remedial action tab glow (`useDiagrams.actionAttention`, the `.tab-attention` the N-1 tab gets) until visited; a click on an action card still opens it. See `docs/features/action-overview-diagram.md` § Where it lives. Each tab but Overflow Analysis & Actions has its state's **Table** (▤, the action card's pictogram): `hooks/useStateTable.ts` + `components/StateTableWindow.tsx`, `docs/features/state-tables.md`.
  - `hooks/useSldTopologyEdit.ts` (0.8.0) owns the interactive SLD edit flow — `editMode` (implicit while the SLD is open — no toggle button; read-only on close), staged `pendingStates` (switch toggles) + `pendingInjections` (load / generator active-power retunes), `toggle` / `removeSwitch(es)` / `setInjection` / `removeInjection` / `focusedSwitchId` — that turns clicked breakers AND injection retunes into one manual action card (`SldInjectionPopover` is the active-power editor bubble). See [`docs/features/sld-topology-edit.md`](docs/features/sld-topology-edit.md).
  - `useSettings.ts` exposes `SettingsState` (all settings values + setters), which is passed wholesale to `SettingsModal` to avoid 30+ prop-drilling.
- **SVG DOM recycling (PR #108)**: `utils/svgPatch.ts` clones the already-mounted N-state `SVGSVGElement` and patches only per-branch deltas on N-1 / action tab switches, saving a 12–28 MB SVG re-download and re-parse.
- **Props-based data flow**: State lifted to `App.tsx`, passed down via props
- **ESLint**: Flat config (v9+) with `typescript-eslint`, `react-hooks`, and `react-refresh` plugins
- **Unit tests** use Vitest + React Testing Library. Isolated component tests (no backend mocking needed) live alongside their components as `*.test.tsx` files.

### Data Flow
1. User sets network path + action file path -> `POST /api/config` loads the network
   (and snapshots it for the Context tab, whose map `GET /api/context-map` serves
   before `/api/config` even answers — the first thing the operator sees)
2. Frontend fetches disconnectable branches -> `GET /api/branches`
3. User selects a contingency branch -> N-1 diagram fetched with overload highlighting
4. User runs analysis (two-step flow):
   - Step 1: `POST /api/run-analysis-step1` detects overloads in N-1 state
   - User selects which overloads to resolve
   - Step 2: `POST /api/run-analysis-step2` streams PDF event + action results
5. Frontend opens the Overflow Analysis & Actions tab on its Geo view (the graph over the N-1 NAD); "Show prioritized actions" pins the action cards of the ActionFeed panel there
6. User can star/reject actions, manually simulate others, compute combined pairs
7. Action selection triggers `POST /api/action-variant-diagram` -> post-action diagram on the Remedial action tab
8. Session save captures full snapshot to `session.json` + overflow PDF copy

### Session Save/Load
- **Save**: `buildSessionResult()` in `sessionUtils.ts` serializes all state (config, contingency, actions with status tags, combined pairs) -> `POST /api/save-session` writes to disk
- **Load**: `POST /api/load-session` reads `session.json` -> frontend restores all state without re-simulating actions
- **Output folder**: `<output_folder>/costudy4grid_session_<contingency>_<timestamp>/` contains `session.json` + overflow PDF
- **Interaction logging**: Every user interaction is logged as a timestamped, replay-ready event via `interactionLogger`. Saved as `interaction_log.json` alongside `session.json`.
- See `docs/features/save-results.md` for session save/load, `docs/features/interaction-logging.md` for the replay contract, and `docs/features/action-overview-diagram.md` for the actions overview (pins on the N-1 network — the Overflow Analysis & Actions tab's Geo view)

### SVG Visualization
Both the React frontend and the auto-generated
`frontend/dist-standalone/standalone.html` render pypowsybl
NAD/SLD payloads:
- **Dynamic text scaling** (`utils/svgUtils.ts:boostSvgForLargeGrid` /
  standalone `boostSvgForLargeGrid`): font sizes for node labels, edge
  info, and legends scale proportionally to diagram size via
  `sqrt(diagramSize / referenceSize)`, so text is readable when zoomed
  in and naturally invisible at full zoom-out. Engaged for grids
  ≥ 500 voltage levels.
- **Bus / transformer scaling**: circle radii for bus nodes and
  transformer windings are boosted proportionally.
- **Edge-info scaling**: flow values and arrow glyphs are scaled via
  transform groups so they remain proportional to the line on which
  they sit.
- **ViewBox zoom**: auto-centers on selected contingency targets with
  adjustable padding.
- **Pan/zoom**: the `usePanZoom` hook writes the SVG `viewBox`
  directly (rAF-batched, cached CTM) — no pan/zoom library — in both
  the React dev build and the auto-generated standalone (they share
  the same source tree). The default `'canvas'` mode
  (`utils/svg/canvasProxy.ts`, since 2026-11-15) draws a light canvas copy
  of the network — with its flow values and VL labels once they are
  readable — during the gesture and writes the viewBox once, when the
  operator pauses ("Classic" per-frame repaint stays selectable) — see
  `frontend/CLAUDE.md` and `docs/performance/canvas-gesture-proxy.md`.

## Dependencies

### Backend (`pyproject.toml` + `overrides.txt`)
- `fastapi`, `uvicorn`, `python-multipart`
- `pypowsybl`, `expert_op4grid_recommender` (expected in venv)
- `pandas>=2.2.2`, `numpy>=2.0.0`, `grid2op>=1.12.2`, `pandapower>=2.14.0`
- `lightsim2grid>=0.12.0`, `matplotlib>=3.10.6`, `scipy>=1.16.0`
- `lxml>=6.0.0`, `contourpy>=1.2.0`, `tqdm>=4.65.0`

### Frontend (`frontend/package.json`)
- See `dependencies` and `devDependencies` in `frontend/package.json`

## File Conventions

- Network data files: `.xiidm` format (loaded by pypowsybl)
- Action definitions: `.json` files with action IDs mapping to descriptions
- Generated outputs: PDF files in `Overflow_Graph/` directory
- Network layouts: `grid_layout.json` (node ID -> [x, y] coordinates)

## Notes for AI Assistants

- The backend API base URL defaults to `http://127.0.0.1:8000` in `frontend/src/api.ts` (`API_BASE_URL`), overridable at build time via `VITE_API_BASE_URL` — set it to `""` for **same-origin** hosting where the backend serves the SPA (the HuggingFace Docker Space), so requests become relative `/api/...`
- CORS defaults to the local Vite dev/preview origins on loopback (`localhost`/`127.0.0.1` on `:5173` / `:4173`); a wildcard is explicit opt-in and any other set is configurable via the `CORS_ALLOWED_ORIGINS` env var (see `.env.example`)
- **Frontend architecture (Phase 2 hook extraction, PR #109)**: `App.tsx` is the state orchestration hub; it must NOT contain large inline JSX blocks. Extracted presentational components live in `components/` and `components/modals/`; cross-cutting state pipelines live in `hooks/` (notably `useContingencyFetch` and `useDiagramHighlights`). When adding new UI sections, create a new component file (or hook for stateful pipelines) and wire it in `App.tsx`.
- **`useSettings` hook**: Exposes a `SettingsState` object with all settings fields + setters. This is passed wholesale to `SettingsModal` to avoid excessive prop drilling. Adding a new setting means: (1) add to `useSettings.ts`, (2) add to `SettingsModal.tsx`. No manual standalone mirror is required — the legacy hand-maintained file has been decommissioned and the auto-generated bundle inherits from the React source automatically.
- **Standalone bundle (auto-generated)**: `npm run build:standalone` in `frontend/` produces `frontend/dist-standalone/standalone.html` — a single-file HTML with React + CSS inlined via `vite-plugin-singlefile`. This is the canonical distribution artifact replacing the former `standalone_interface.html`. The legacy file remains on disk as `standalone_interface_legacy.html` (tracked as a frozen snapshot — do NOT edit).
- **Online deployment (HuggingFace Docker Space, 0.8.0)**: `Dockerfile` builds the SPA with `VITE_API_BASE_URL=""` + `VITE_GAME_MODE=1` and serves it **same-origin** with the FastAPI backend on port 7860. `main.py` optionally mounts the built SPA via `COSTUDY4GRID_FRONTEND_DIST` (mounted LAST, after every `/api/*` and `/results/*` route; inert when the dist is absent, so local dev is unaffected). See `deploy/huggingface/`.
- **Several players per Space (multi-player gateway)**: the backend holds ONE study in module-level singletons, so the `Dockerfile` runs `python -m expert_backend.gateway` instead of uvicorn on `main:app`. The gateway (`expert_backend/gateway/`) serves the SPA and gives each browser tab its own `expert_backend.main` process on a Unix socket — a **fresh one at every `POST /api/config`** (a process's memory grows study after study and only comes back when it ends) — admitted while that grid's memory reservation fits (`503 SERVER_FULL` otherwise; `410 SESSION_EXPIRED` for a seat freed by inactivity, release or a dead worker). The frontend, built with `VITE_MULTI_SESSION=1`, sends everything under `/s/<session id>/` (`api.ts` `API_BASE_URL`, `utils/playerSession.ts`: a random UUID per page load + heartbeat + release beacon). Game Mode shows the seats left on its start screen (`game/GameSeatsLine.tsx`) and, when a seat ends mid-study (a `410`, or a heartbeat that finds no seat), reloads the study with the time left (`useGameSession`, `game/GameSeatNotice.tsx`). The gateway itself answers the Game Mode routes (one writer process for the shared solution base), each player's `/api/user-config` and `/gw/*`. Players may be on different networks and settings. Local dev / desktop are unchanged (no gateway, no prefix). Reference: `docs/features/multi-player-space.md`; design and measurements: `docs/architecture/multi-player-space-design.md`; acceptance test: `scripts/game_mode/repro_two_player_interference.py --url … --session-prefix` must exit 0.
- **Deployment lockdown (D7, 2026-07)**: the `Dockerfile` sets `COSTUDY4GRID_LOCKDOWN=1`, which disables the desktop-era filesystem RPCs (custom config-file path, session save/list/load, native file picker) with a `403 {code: LOCKED_DOWN}` — they assume a local operator and would otherwise expose the container filesystem to an anonymous Space visitor. The read-only app config stays available so the SPA boots; unset locally so dev is unaffected. The HF deploy is **test-gated** (`workflow_run` on a green Tests run) and **tags each deploy** on origin (`space-deploy-*`) as the rollback pointer. See [`docs/architecture/deployment-trust.md`](docs/architecture/deployment-trust.md).
- **Game Mode (0.8.0)**: a timed, scored session shell in `frontend/src/game/`, **additive and inert unless `?game=1`** — `main.tsx` mounts `GameShell` instead of `App`; App integration is three `gameBridge.isGameMode()`-guarded touch points. See `docs/features/game-mode-codabench.md`.
- **Binary assets via Git LFS + transparent network decompression (0.8.0)**: `.gitattributes` tracks `*.zip` / `*.png` / `*.jpg` via Git LFS (the HuggingFace Space git endpoint rejects non-LFS binaries); the large France 225/400 kV grid ships as `network.xiidm.zip` and `network_service._resolve_network_file` / `_extract_network_zip` decompress it transparently on load.
- **CI pipelines**: GitHub Actions only (`.github/workflows/`: `code-quality.yml`, `parity.yml`, `test.yml`, `canary.yml`, `deploy-huggingface.yml`) run the code-quality gate, ruff, the pytest + Vitest suites, the data-pipeline + scorer-parity slice, and the parity scripts. CircleCI was removed (QW23 — GitHub Actions is a strict superset). The backend test + the `Dockerfile` install `expert_op4grid_recommender` from **`recommender-pin.txt`** — one pinned, exact version (QW8) so an upstream release can't silently break a PR or a rebuild; the weekly `canary.yml` floats to the latest release and flags regressions, so upgrades are a deliberate bump of that file.
- Root `.gitignore` excludes `__pycache__/`, `*.pyc`, `*.pyo`; `frontend/.gitignore` handles frontend build artifacts
- Integration helpers and parity scripts live under `scripts/`. They are NOT part of the pytest suite — invoke them directly. The PyPSA-EUR pipeline scripts under `scripts/pypsa_eur/` DO carry pytest coverage (`test_build_pipeline.py`, `test_calibrate_thermal_limits.py`, `test_generate_n1_overloads.py`, `test_regenerate_grid_layout.py`, `test_match_power_plants.py`, `test_build_situation.py` — which also covers `fetch_energy_charts.py` and `fetch_entsoe_units.py`). `match_power_plants.py` (pipeline step 7, `--plants`) writes `power_plants.json` beside a bundle's network — powerplantmatching plants (CC BY 4.0) matched onto its synthetic untyped generators, read by the Context tab; the network itself is untouched. `fetch_energy_charts.py` + `fetch_entsoe_units.py` + `build_situation.py` rebuild a bundle on a REAL hour (Energy-Charts data, CC BY 4.0; ENTSO-E unit-by-unit outputs — `--units`, matched through the EIC codes `power_plants.json` records; the API token comes from `--token-file` / `ENTSOE_API_KEY`, travels in a header and must never be committed) as extra networks under `<bundle>/situations/<hour>_<dispatch>/` — real loads, one generator per (bus, fuel) tagged `carrier`, nuclear unit by unit, each measured plant at its own output, exchanges the grid leaves out as FICTITIOUS loads tagged `neighbour` (a country alone in its bundle — `pypsa_eur_fr225_400` — takes them in where the AC lines it cut at each border land, by capacity), `situation.json` beside; both PyPSA bundles ship 14 Jan + 1 Jul 2025 in their optimal dispatch (`--dispatch observed` builds the observed one, not shipped: it overloads nearly every contingency); `--dispatch opf` solves a PyPSA optimal dispatch (`dispatch_opf.py`) in its OWN environment (`--opf-python`: PyPSA pulls pandas 3, never install it into the backend's env). Then `calibrate_thermal_limits.py --chunk-size 1000` + `generate_n1_overloads.py --chunk-size 1000` (a pan-European N-1 table exceeds the GraalVM heap). See `docs/data/pypsa-eur-osm-to-xiidm.md`.
- `overrides.txt` contains pinned versions for transitive Python dependencies that need to be forced to specific versions
- **Frontend unit tests** use Vitest + React Testing Library. Isolated component tests live as `*.test.tsx` files next to their component. Run with `cd frontend && npm run test`. No backend mocking is needed for component tests since they only use mocked props.
- The two-step analysis flow (step1: detect overloads, step2: resolve) is the primary user workflow; the single-step `/api/run-analysis` is a legacy alternative
- Session save/load is documented in `docs/features/save-results.md`
- **`grid_layout.json` coordinate scale (2026-05-08)**: the on-disk layout MUST be in raw Mercator metres (span ≈ 1.4–1.6 M for the French grid). pypowsybl emits VL outer circles at a *fixed* `r = 27.5` user-space units, so any layout squashed below ~500 000 units forces overlap on dense regions (Paris/Lyon). `scripts/pypsa_eur/regenerate_grid_layout.py` defaults to raw metres; the legacy `--target-width 8000` flag is preserved but warns. Full rationale + operator-vs-PyPSA comparison in [`docs/data/grid-layout-coordinate-scale.md`](docs/data/grid-layout-coordinate-scale.md).
- **Voltage levels missing from `grid_layout.json` (2026-11)**: a layout older than the network leaves voltage levels without a fixed position; pypowsybl's GEOGRAPHICAL layout then puts them on its own scale or at NaN, and the NAD root viewBox turns NaN. `services/diagram/layout_completion.py` positions them first (substation siblings, else electrical neighbours) and spreads the voltage levels the layout stacks on one point (zero-length edges, also drawn with NaN), one boosted disk + 30 % apart (cached on `_completed_layout_cache`), `nad_render` recomputes a NaN root viewBox, and the frontend (`processSvg`, boost, halo width) rejects non-finite values. See the same doc, § "Voltage levels the layout misses".

---

## Contributing & Pull Requests

- **Upstream is `ainetus`; `marota` is the working fork.** Development branches
  are pushed to `marota/Co-Study4Grid`, but **pull requests are opened directly
  against the upstream `ainetus/Co-Study4Grid`** (base = its default branch,
  head = `marota:<branch>`) — *not* against `marota`. The sibling library
  `Expert_op4grid_recommender` follows the same rule against
  `ainetus/Expert_op4grid_recommender`.
- **Load `ainetus` as an initial source.** A cross-fork PR into `ainetus` can
  only be created from a session/tool context that has the `ainetus` repo in
  scope, so a new working session should be started with
  **`ainetus/Co-Study4Grid` and `ainetus/Expert_op4grid_recommender` as the
  initial sources** (they should always be auto-loaded). A session rooted only
  at `marota` cannot target `ainetus` (cross-tier adds are blocked) and the PR
  step fails with an access-denied error.
- **Sync `marota` with `ainetus` before starting new work.** PRs merge into
  `ainetus/main`, but development happens on `marota`, so `marota/main` drifts
  behind `ainetus/main` after every merged PR (this applies to **both** repos —
  Co-Study4Grid and Expert_op4grid_recommender). **At the start of a dev session,
  bring `marota/main` up to date with `ainetus/main`** — GitHub "Sync fork", or
  locally `git fetch ainetus main && git merge --ff-only ainetus/main` then push
  `marota/main` — and branch from there. Skipping this makes a new branch collide
  with the already-merged revisions when it is PR'd into `ainetus`. If the sync
  was missed and the PR already shows conflicts, merge `ainetus/main` into the
  branch (or rebase onto it) and resolve, then force-with-lease push.
- **DCO sign-off is required on every commit.** The `ainetus` repos enforce the
  [Developer Certificate of Origin](https://developercertificate.org/): every
  commit must carry a `Signed-off-by: <Name> <amarot91@gmail.com>` trailer, and
  because the DCO check matches the sign-off against the commit **author**, the
  commit must also be *authored* under that same identity (author email =
  `amarot91@gmail.com`):

  ```bash
  git config user.name  "<Name>"
  git config user.email "amarot91@gmail.com"
  git commit -s -m "..."          # -s appends the Signed-off-by trailer
  ```

  To sign off commits already made under a different identity, re-author and add
  the trailer (`git rebase --exec 'git commit --amend --no-edit --reset-author \
  -s' <base>`), then force-with-lease push.

---

## Standalone Interface Parity Audit

The detailed audit — feature inventory, mirror-status table, Layer
1–4 conformity findings, regression-guard matrix, gap-priority list
and delta-vs-previous commits — lives in
[`frontend/PARITY_AUDIT.md`](frontend/PARITY_AUDIT.md). That
document is the working record of the parity project and is
updated as fixes land.

Quick status summary (2026-05-05):

- Canonical distribution is now the auto-generated
  `frontend/dist-standalone/standalone.html`
  (`npm run build:standalone`). The hand-maintained
  `standalone_interface.html` has been decommissioned and
  renamed to `standalone_interface_legacy.html` — committed as
  a frozen snapshot of its last version (commit `5d2b9d1` content),
  do NOT edit further. Regenerate UI from `frontend/src/` via
  `npm run build:standalone` instead. The standalone versioned
  snapshot was bumped to v0.7 on `adae7ac` to include references
  to the new `/api/*-diagram-patch` endpoints.
- Four parity layers run against the React source + the
  standalone of choice:
  - **Layer 1 — static parity** (`scripts/check_standalone_parity.py`)
  - **Layer 2 — session-reload fidelity** (`scripts/check_session_fidelity.py`)
  - **Layer 3a — gesture-sequence static proxy** (`scripts/check_gesture_sequence.py`)
  - **Layer 3b — behavioural E2E** (`scripts/parity_e2e/e2e_parity.spec.ts`)
  - **Layer 4 — user-observable invariants** (`scripts/check_invariants.py`)
- All parity scripts accept `COSTUDY4GRID_STANDALONE_PATH` to
  re-target any artifact; they default to the auto-gen bundle
  and fall back to the legacy file when the auto-gen is not
  built.

See [`frontend/PARITY_AUDIT.md`](frontend/PARITY_AUDIT.md) for
the full gap list, the session-fidelity regression record, the
honest-gap report of what each layer catches and misses, and the
2026-04-20 delta that documents the `/api/restore-analysis-context`
one-way API drift (now resolved) and the auto-generated-standalone
viability confirmation.
