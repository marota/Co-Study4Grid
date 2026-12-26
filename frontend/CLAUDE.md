# CLAUDE.md — `frontend/`

React 19 + TypeScript 5.9 + Vite 7 single-page app for Co-Study4Grid.
Talks to the FastAPI backend at `http://127.0.0.1:8000` (hardcoded in
`src/api.ts`). Renders pypowsybl NAD/SLD diagrams with pan/zoom and
runs the two-step contingency analysis workflow.

For the project-wide overview see the root `CLAUDE.md`. For backend
internals see `expert_backend/CLAUDE.md`. Test conventions for
Vitest are listed in `expert_backend/tests/CLAUDE.md` (the frontend
section).

## Layout

```
frontend/
├── README.md
├── index.html                # Vite HTML entry point
├── package.json              # React 19, Vite 7, vitest, axios, react-select,
│                             # vite-plugin-singlefile
├── vite.config.ts            # Vite + Vitest plugin (jsdom env)
├── eslint.config.js          # Flat config (v9+) — typescript-eslint,
│                             # react-hooks, react-refresh
├── tsconfig.json             # Root project refs
├── tsconfig.app.json         # App config (strict TS, noUnusedLocals/Params,
│                             # noFallthroughCasesInSwitch)
├── tsconfig.node.json        # Vite/config TypeScript config
├── public/
└── src/
    ├── main.tsx              # React entry (StrictMode). Mounts GameShell
    │                         # instead of App when ?game=1 (gameBridge.isGameMode())
    ├── App.tsx               # State orchestration hub (~1400 lines)
    ├── App.*.test.tsx        # App-level integration tests by domain
    ├── App.css / index.css   # Global + app styles
    ├── api.ts                # Axios HTTP client. API_BASE_URL =
    │                         # VITE_API_BASE_URL ?? http://127.0.0.1:8000 — set to
    │                         # "" for same-origin (Docker Space) hosting
    ├── api.test.ts
    ├── types.ts              # All TypeScript interfaces (one file)
    ├── test/setup.ts         # Vitest global setup (jest-dom matchers)
    ├── test/stateTables.ts   # Row / payload factories of the state tables' tests
    ├── game/                 # Timed, scored Game Mode (0.8.0; active only with
    │                         # ?game=1). GameShell / useGameSession / gameBridge /
    │                         # GameConfigScreen / GameHud / GameResults /
    │                         # GameNoveltyToast / GameHintsPanel (beginner
    │                         # assistance: community's most-used levers per
    │                         # contingency) / scoring / gameLog / solutionLog
    │                         # (solution capitalisation: levers + novelty bonus +
    │                         # usage frequencies) / presets / GameSeatsLine
    │                         # (seats left on a multi-player server) /
    │                         # GameSeatNotice (study reloaded after its seat
    │                         # ended) / types. See the Game Mode section below +
    │                         # docs/features/game-mode-codabench.md
    ├── hooks/                # Custom hooks owning a slice of state
    │   ├── useSettings.ts          # All settings + setters → SettingsState
    │   ├── useActions.ts           # Action selection / favorite / reject
    │   ├── useSuggestionReveal.ts  # Progressive reveal of the suggestions in
    │   │                           # the feed (first N cards, Show N more /
    │   │                           # Show all) + the feed scroll target and
    │   │                           # pin-preview handler; as a FeedRevealState
    │   │                           # it badges (listed) / fades (hidden) the
    │   │                           # pins of Overflow Analysis & Actions
    │   │                           # (docs/features/action-overview-diagram.md)
    │   ├── useAnalysis.ts          # Two-step analysis flow (step1/step2)
    │   ├── useDiagrams.ts          # NAD fetching + tab management (thin-ish
    │   │                           # orchestrator; composes the two D4 sub-
    │   │                           # hooks below behind the DiagramsState facade)
    │   ├── useOverflowLayout.ts    # D4 sub-hook of useDiagrams — overflow-graph
    │   │                           # Geo / Hierarchical switch (a view change;
    │   │                           # Geo — OverflowGeoView over the N-1 NAD —
    │   │                           # by default: DEFAULT_OVERFLOW_LAYOUT)
    │   ├── useOverflowGraph.ts     # GET /api/overflow-graph for an analysis'
    │   │                           # file — the Geo view's graph, and the SLD's
    │   │                           # N-1 Overflow graph mode (read while on N-1)
    │   ├── useOverflowGeoGraph.ts  # The Geo view's graph layer: GET
    │   │                           # /api/overflow-graph, layers, threshold,
    │   │                           # drawn while on screen (none before an analysis)
    │   ├── useOverviewPins.ts      # The Geo view's action pins (the former
    │   │                           # Remedial action overview's): three-pass
    │   │                           # build under the shared ActionOverviewFilters
    │   ├── usePinPopover.ts        # The pin card next to a clicked pin
    │   │                           # (placement, Escape / outside-click close)
    │   ├── useActionPinLayer.ts    # The pin layer in a mounted NAD: drawn,
    │   │                           # kept at screen size, click / double-click
    │   │                           # — shared by the Geo view and the
    │   │                           # Contingency tab's pins
    │   ├── useActionDiagramCache.ts # D4 sub-hook of useDiagrams — prime-then-
    │   │                           # paint action-variant NAD cache (cleared on
    │   │                           # contingency change)
    │   ├── useManualSimulation.ts  # D4 — the operator "simulate now" flows
    │   │                           # (pin double-click + interactive SLD edit +
    │   │                           # handleSimulateLever for a coupling lever
    │   │                           # hint) sharing one streamSimulateToCard
    │   │                           # helper, plus the shared SLD-edit state
    │   ├── useLeverInteraction.ts  # Game-Mode beginner-assistance wiring:
    │   │                           # registers the gameBridge lever handler —
    │   │                           # single-click locate+inspect (VL resolve +
    │   │                           # SLD open), double-click simulate (branch
    │   │                           # disco/reco + injection default-delta +
    │   │                           # coupling maneuver)
    │   ├── usePanZoom.ts           # ViewBox state, zoom-to-element
    │   ├── useSldOverlay.ts        # Single-Line-Diagram overlay: N / N-1 /
    │   │                           # action sub-tabs + the window it shows
    │   │                           # in (hostTab: the detached tab it was
    │   │                           # opened from, the setting permitting)
    │   ├── useSldFlowVisuals.ts    # The SLD's values in the diagrams' view
    │   │                           # (MW / Loading % × Flows / Impacts):
    │   │                           # a self-gated layout effect over
    │   │                           # utils/svg/sldFlowVisuals — over the
    │   │                           # maneuver preview too, until Simulate
    │   ├── useSldTopologyEdit.ts    # Interactive SLD edit (switches +
    │   │                            # load/gen active power): editMode
    │   │                            # (implicit while open, read-only on
    │   │                            # close) + pendingStates +
    │   │                            # pendingInjections + toggle /
    │   │                            # removeSwitch(es) / setInjection /
    │   │                            # removeInjection / focusedSwitchId
    │   │                            # (see docs/features/sld-topology-edit.md)
    │   ├── useSession.ts           # Session save / restore
    │   ├── useDetachedTabs.ts      # Detached visualization windows
    │   ├── useTiedTabsSync.ts      # Mirror viewBox between detached + main
    │   ├── useContingencyFetch.ts           # N-1 diagram fetch (svgPatch fast-path
    │   │                           # + full /api/contingency-diagram fallback);
    │   │                           # with a Context tab (`contextFirst`) a new
    │   │                           # contingency opens THERE and
    │   │                           # useDiagrams.n1Attention makes the N-1 tab
    │   │                           # glow (.tab-attention) until visited — as
    │   │                           # actionAttention does the Remedial action
    │   │                           # tab for an action simulated without leaving
    │   │                           # Overflow Analysis & Actions
    │   ├── useDiagramHighlights.ts # Per-tab SVG highlight pipeline
    │   │                           # (overload halos, contingency highlight,
    │   │                           # action targets, delta / loading visuals,
    │   │                           # the outline of the inspected element —
    │   │                           # useDiagrams.inspectedElement — in every
    │   │                           # state)
    │   │                           # + the per-tab Flow/Impacts view-mode and
    │   │                           # MW / Loading % metric state
    │   ├── useOverflowIframe.ts    # Interactive overflow viewer: iframe
    │   │                           # lifecycle, layer toggles, postMessage
    │   │                           # bridge, pin overlay; its pin gestures
    │   │                           # (overflowPinActions) serve the Geo view too
    │   ├── useTheme.ts             # Light/dark theme toggle + persistence
    │   │                           # (0.8.0; see docs/features/dark-mode.md)
    │   ├── useContextMap.ts        # Context tab data: the situation map, read
    │   │                           # EARLY (polled from the moment /api/config
    │   │                           # is sent, new study told by capture_id),
    │   │                           # confirmed on useSettings.studyGeneration;
    │   │                           # contingency + overload highlights with ρ;
    │   │                           # `available` (null while read, false = no
    │   │                           # tab: the network places < 2 zones on the
    │   │                           # map) + contextUnavailableNotice + the
    │   │                           # lazy network outline (`requestNetwork`,
    │   │                           # read once when a legend box is ticked)
    │   │                           # + the production `sites` of the
    │   │                           # Settings threshold (`siteMinMw`: read at
    │   │                           # the first sight of a map, again once the
    │   │                           # threshold rests; never another map's)
    │   │                           # + `locate` / `located`: the element a row
    │   │                           # of the tab's table shows on the map
    │   │                           # (docs/features/context-tab.md)
    │   ├── useStateTable.ts        # The tabs' tables (▤): which state the one
    │   │                           # window shows (`tabs` for the tab bar,
    │   │                           # `openAction` for the cards), the action
    │   │                           # following the card on view, closing when its
    │   │                           # state goes; `states` for the switcher in its
    │   │                           # title; `marked`, the element last clicked,
    │   │                           # from one state to the next; what a row's
    │   │                           # click and a substation's do on that state's
    │   │                           # tab (docs/features/state-tables.md)
    │   ├── useDetachedWindow.ts    # One element in a browser window of its own
    │   │                           # (the table windows'), its title kept up to
    │   │                           # date
    │   ├── useSidebarNotices.tsx   # The header pill's notices (`NoticesPanel`)
    │   │                           # and their dismissals: action dictionary,
    │   │                           # monitoring coverage, recommender thresholds,
    │   │                           # additional lines, no Context map
    │   ├── useClickOrDoubleClick.ts # A click told from a double-click on a
    │   │                           # row of targets: the click's action waits
    │   │                           # one 220 ms window, a second click on the
    │   │                           # same target cancels it — the action
    │   │                           # rings' severity buttons, the Context
    │   │                           # legend's filter on the units by type
    │   ├── useSldFeederRelabel.ts  # Relabel SLD branch feeders with the far-
    │   │                           # end VL name + wrap EVERY long feeder name
    │   │                           # (generators / loads / unmatched branches)
    │   │                           # so extremity names stop overlapping (Issue
    │   │                           # 1; render-every-time self-gate, delegates
    │   │                           # the DOM swap to feederLabels
    │   │                           # .applyFeederRelabels + .applyFeederLabelWrap)
    │   ├── useSldFeederNav.ts       # Click a relabelled feeder name → open the
    │   │                           # far-end VL's SLD (reads data-feeder-nav;
    │   │                           # capture-phase, keeps the current sub-tab so
    │   │                           # the overload stays visible from both ends)
    │   └── useSldInjectionNameButtons.ts # Render editable-injection NAME
    │                               # buttons on the SLD (extracted from
    │                               # SldOverlay to keep it under the LoC ceiling)
    ├── components/           # Presentational components (no API calls)
    │   ├── Header.tsx, ActionFeed.tsx, OverloadPanel.tsx,
    │   ├── VisualizationPanel.tsx, ActionCard.tsx, ActionCardPopover.tsx,
    │   ├── VisualizationTabBar.tsx # The tabs: Context | Network (N) |
    │   │                           # Contingency (N-1) | Overflow Analysis &
    │   │                           # Actions | Remedial action; the selected
    │   │                           # action's ✕ chip; the attention glow; each
    │   │                           # tab's ▤ (its state's table) but Overflow
    │   │                           # Analysis & Actions'
    │   ├── OverflowGeoView.tsx, OverflowGeoLayersPanel.tsx  # Overflow
    │   │                           # Analysis & Actions tab's Geo view (its
    │   │                           # default): the actions pinned on the dimmed
    │   │                           # N-1 NAD — the former Remedial action
    │   │                           # overview: popover, filters, fit, inspect,
    │   │                           # Tie — and the overflow graph over it
    │   │                           # (utils/svg/overflowGeo*.ts, dimmedNad.ts),
    │   │                           # docs/features/action-overview-diagram.md +
    │   │                           # docs/features/interactive-overflow-analysis.md § 4
    │   ├── ContingencyActionPins.tsx # The same pins on the Contingency (N-1)
    │   │                           # tab — on as they appear (the setting,
    │   │                           # useContingencyPinsArrival), else its
    │   │                           # Pins switch (useDiagrams
    │   │                           # .contingencyPinsShown); not dimmed. PinCardPopover.tsx: the card a
    │   │                           # clicked pin opens (both views)
    │   ├── ActionSearchDropdown.tsx,
    │   ├── ActionTypeIcon.tsx, SeverityIcon.tsx,   # action-type + severity
    │   │                               # pictograms (shared by cards / rings / pins)
    │   ├── Glyph.tsx               # monochrome UI pictograms (loading, source,
    │   │                           # location, copy, star / cross, warning…) —
    │   │                           # the tooltip lives on the element carrying it
    │   ├── CopyIdButton.tsx        # copy a raw id (SLD title, card footer):
    │   │                           # names on screen, ids one click away
    │   ├── ActionName.tsx          # an action as the tables read it (Manual
    │   │                           # Selection, Combine Actions): its card
    │   │                           # title as text, the id on hover + copy
    │   ├── ContextMapView.tsx      # Context tab (leftmost, not detachable):
    │   │                           # Carte-Front situation map — pan/zoom,
    │   │                           # summary + legend cards (opens on the
    │   │                           # overview, no unit: the colour key shows
    │   │                           # the units by type — click / double-click /
    │   │                           # Select all — and a slider on the fill
    │   │                           # ramp by load), hover tooltips, "Zoom to
    │   │                           # contingency", the element its table asked
    │   │                           # for (framed, named by a card, ✕)
    │   ├── ContextMapLayers.tsx    # Its SVG layers: basemap, transfer arrows,
    │   │                           # neighbour badges, pies + consumption
    │   │                           # rings, `ProductionSites` (nuclear plants
    │   │                           # AND the production sites of every other
    │   │                           # type: unit dots in a fine pastel outline of
    │   │                           # the type's colour), consignations, the network
    │   │                           # outline (liseré), contingency / overload
    │   │                           # highlights, the table's mark (`LocatedMark`)
    │   ├── DiagramLegend.tsx, AdditionalLinesPicker.tsx,
    │   ├── FlowViewToggles.tsx     # Top-right diagram toggles, stacked:
    │   │                           # MW / Loading %, then Flows / Impacts
    │   │                           # (not on the N tab, the reference
    │   │                           # state); per tab, per window —
    │   │                           # useDiagramHighlights; then the
    │   │                           # `Values` switch (the branch value
    │   │                           # labels, sliding knob, every window);
    │   │                           # on the Contingency tab, once there
    │   │                           # are pins, the `Pins` switch
    │   ├── DiagramLabelToggles.tsx # `🏷 VL` names toggle beside the
    │   │                           # Inspect field
    │   ├── ZoomControls.tsx        # The zoom row every map shares —
    │   │                           # `+` / `🔍 Unzoom` / `-`, bottom-left:
    │   │                           # the NAD tabs, the Overflow Geo view,
    │   │                           # the Context tab (its legend then
    │   │                           # bottom-right, as DiagramLegend)
    │   ├── VlLabelLayer.tsx        # Readable voltage-level names over each
    │   │                           # NAD tab of a large grid (≥ 500 VLs), in
    │   │                           # CSS px (pypowsybl's own, ~4 px specks,
    │   │                           # hidden by `data-vl-labels`): by rank
    │   │                           # (contingency / overload ends, kV, branch
    │   │                           # count), under each disk, none over
    │   │                           # another; laid out on settle, hidden
    │   │                           # mid-gesture; takes no pointer events —
    │   │                           # a click on a name is found by position
    │   │                           # (`vlLabelHits`) and opens the SLD; the
    │   │                           # hovered name is underlined (a cursor
    │   │                           # flip would restyle the whole diagram)
    │   ├── BranchLabelLayer.tsx    # Readable flow labels over each NAD tab,
    │   │                           # in CSS px (pypowsybl's user-unit values
    │   │                           # are hidden by `data-branch-labels`):
    │   │                           # mid-branch when short on screen, per end
    │   │                           # when long, coloured first (only those in
    │   │                           # Loading % and in Impacts), outlined in
    │   │                           # the voltage's colour (MW Flows: text
    │   │                           # too, + a pointer on the side the power
    │   │                           # runs to), no overlap;
    │   │                           # laid out on settle, hidden mid-gesture
    │   │                           # (so the canvas proxy draws no values);
    │   │                           # + the branch hover tooltip (both ends:
    │   │                           # VL, MW, loading, Impacts change)
    │   ├── ActionFilterRings.tsx       # Shared sidebar strip: severity ring
    │   │                               # (4 colour-coded pictogram toggles
    │   │                               # with single-click toggle + double-
    │   │                               # click solo), action-type ring (7
    │   │                               # uncoloured pictogram toggles with
    │   │                               # single-select toggle-off), AND the
    │   │                               # compact Max-loading threshold
    │   │                               # spinner. Drives the shared
    │   │                               # ActionOverviewFilters object the
    │   │                               # Action Feed, the Overflow Geo view's pins,
    │   │                               # Manual Selection modal, Combine
    │   │                               # Actions modal and the Overflow
    │   │                               # Analysis iframe all read from.
    │   ├── ActionTypeFilterChips.tsx   # Legacy chip row — kept for the
    │   │                               # Explore Pairs surface (PR #109)
    │   ├── NoticesPanel.tsx,           # Sidebar-header pill that opens an
    │   │                               # inline panel listing every active
    │   │                               # notice (action-dict, monitoring
    │   │                               # coverage, recommender thresholds).
    │   │                               # Manual dismiss only — no auto-
    │   │                               # hide on analysis lifecycle.
    │   ├── ActionComparisonModal.tsx # Compare Actions: the feed's cards in one
    │   │                           # table — the contingency's overload still the
    │   │                           # most loaded (+ how many it resolves) + the
    │   │                           # max loading, with their lines, + the lines
    │   │                           # left overloaded; sortable (utils/actionComparison.ts);
    │   │                           # a Decision column selects / rejects each
    │   │                           # action (the card's star / cross handlers);
    │   │                           # its footer reveals more suggestions (the
    │   │                           # feed's SuggestionRevealBar).
    │   │                           # Opened by Compare, right of the Remedial
    │   │                           # Actions title (docs/features/action-card.md)
    │   ├── FloatingWindow.tsx      # The table windows' frame (the state tables, Manual
    │   │                           # Selection, Combine): floating non-modal over the network
    │   │                           # visualisation's full height, or its own window —
    │   │                           # at once beside the app — the free part of its
    │   │                           # screen, else the other screen (utils/screens,
    │   │                           # Settings' *Tables beside the app*); drag, resize,
    │   │                           # front order, the zoom's no-go rectangle
    │   │                           # (docs/features/table-windows.md)
    │   ├── StateTableWindow.tsx    # The table of a state — Context, N, N-1, after
    │   │                           # the action — opened by its tab's ▤ or an
    │   │                           # action card's: ONE window (FloatingWindow), its
    │   │                           # views as tabs (Flows | Injections; Injections |
    │   │                           # Consigned lines on Context). Reads
    │   │                           # /api/state-table — the last rows dimmed until
    │   │                           # the next state's land —, keeps each view's
    │   │                           # filters from one state and one opening to the
    │   │                           # next, and the view worked in from one state to
    │   │                           # the next, logs `state_table_*`
    │   │                           # (docs/features/state-tables.md)
    │   ├── StateSwitcher.tsx       # Its title: the state on view among those it
    │   │                           # goes to, named as their tabs
    │   ├── FlowsTable.tsx,         # Its three views, each a `TableSpec`
    │   ├── InjectionsTable.tsx,    # (utils/branchTable, injectionTable,
    │   ├── ConsignationsTable.tsx  # consignationTable) + its cells
    │   ├── DataTable.tsx           # The table they share: a toolbar (row count,
    │   │                           # sum, options, Reset filters, Export CSV) over
    │   │                           # sortable columns, each with its filter under
    │   │                           # its header; draws only the rows in sight.
    │   │                           # DataTableCells.tsx: the cells they share
    │   │                           # (name, substation → SLD, Δ with its bar)
    │   ├── ColumnPicker.tsx        # A column's value picker (compact button, a
    │   │                           # menu of checkboxes with their counts)
    │   ├── ResolvedConstraintsPill.tsx # `✓ 1/2`: how many of the contingency's
    │   │                           # constraints an action resolves, the others
    │   │                           # before → after on hover (card + Compare;
    │   │                           # utils/loadingEvolution.priorConstraints)
    │   ├── CombinedActionsModal.tsx, ComputedPairsTable.tsx,
    │   ├── ExplorePairsTab.tsx        # Explore Pairs tab: editable MW
    │   │                           # setpoint for injection rows (LS,
    │   │                           # curtailment, redispatch) — local
    │   │                           # editMw state, per-row input with
    │   │                           # type-aware bounds, threaded to
    │   │                           # onSimulateSingle as targetMw
    │   ├── DetachableTabHost.tsx, ErrorBoundary.tsx,
    │   ├── MemoizedSvgContainer.tsx, SldOverlay.tsx,
    │   ├── SldEditPanel.tsx        # Interactive maneuver list under
    │   │                           # the SLD overlay — switch toggles +
    │   │                           # injection retunes, focus on row
    │   │                           # click, ✕ per row, checkbox +
    │   │                           # Remove selected (N), Reset,
    │   │                           # Simulate action. Mirrors
    │   │                           # manoeuvre_ihm's seq_delete /
    │   │                           # seq_delete_many. See
    │   │                           # docs/features/sld-topology-edit.md.
    │   ├── SldInjectionPopover.tsx # Floating load/gen active-power
    │   │                           # editor bubble (current P, Pmin/Pmax,
    │   │                           # clamp) opened by clicking an
    │   │                           # injection on the SLD in edit mode.
    │   ├── SldViewSwitches.tsx     # The SLD header's MW | Loading % and
    │   │                           # Flows | Impacts switches — the main
    │   │                           # window's toggles, in the overlay;
    │   │                           # on N-1, `Overflow graph`: the graph's
    │   │                           # reports, the two others greyed
    │   ├── AppSidebar.tsx          # Sidebar layout shell (summary +
    │   │                           # contingency picker + children).
    │   │                           # Collapsible to a 32-px strip via
    │   │                           # the `collapsed` / `onToggleCollapsed`
    │   │                           # props; hides the picker when
    │   │                           # `hideContingencyPicker` is on
    │   │                           # (readability-feed PR).
    │   ├── SidebarSummary.tsx      # Sticky top strip — contingency
    │   │                           # zoom shortcut + Clear button +
    │   │                           # N-1 overload jumps (double-click
    │   │                           # to toggle monitoring) + overload
    │   │                           # info bubble (popover hosts N-state
    │   │                           # overloads, per-N-1 monitoring
    │   │                           # checkboxes, monitor-deselected
    │   │                           # switch, monitoring-coverage hint).
    │   ├── SuggestionRevealBar.tsx # "N of M shown · Show N more · Show all"
    │   │                           # bar under the Suggested Actions list
    │   │                           # and in the Compare Actions footer
    │   ├── ActionTwinNotes.tsx     # The feed's notices about an operator
    │   │                           # action a model suggested too: the
    │   │                           # hint over Selected Actions, the "N
    │   │                           # suggestion(s) already simulated by you,
    │   │                           # not repeated" note (utils/actionTwins)
    │   ├── NotificationHost.tsx    # Renders the typed notification store
    │   │                           # (D5) as dismissible bottom-right toasts
    │   │                           # in an aria-live region (severity =
    │   │                           # error/success/info). Replaced the old
    │   │                           # StatusToasts dual error/info banners.
    │   └── modals/
    │       ├── SettingsModal.tsx          # 3-tab settings dialog
    │       ├── ReloadSessionModal.tsx     # Session reload list
    │       └── ConfirmationDialog.tsx     # Shared confirmation (contingency / reload)
    └── utils/                # Pure helpers (no React, no axios)
        ├── svgUtils.ts                # Barrel re-exporting every utils/svg/* module
        ├── svg/                       # PR #104 decomposition of the original
        │   ├── idMap.ts               # 1807-line svgUtils into 8 focused modules:
        │   ├── metadataIndex.ts       # - idMap: cached WeakMap<container,id→Element>
        │   ├── svgBoost.ts            # - metadataIndex: O(1) equipment-metadata lookup
        │   ├── fitRect.ts             # - svgBoost: dynamic font/radius scale for big grids
        │   ├── deltaVisuals.ts        # - fitRect: bounding-box auto-zoom
        │   ├── loadingVisuals.ts      #   (+ loadingVisuals: Loading % view —
        │   │                          #   colour scale, % / Δ% labels, and
        │   │                          #   resetFlowVisuals for SVG clones)
        │   ├── branchLabels.ts        #   (+ branchLabels: BranchLabelLayer's
        │   │                          #   geometry read, per-view texts, label
        │   │                          #   placement, hover index)
        │   ├── vlLabels.ts            #   (+ vlLabels / vlLabelHits: VlLabelLayer's
        │   │                          #   items + rank, native names, layout,
        │   │                          #   hit test, and the container → hit registry
        │   │                          #   the click layer asks first)
        │   ├── actionPinData.ts       # - deltaVisuals: flow-delta colouring
        │   ├── actionPinRender.ts     # - actionPin{Data,Render}: overview pin layer
        │   ├── highlights.ts          # - highlights: contingency / overload halos,
        │   │                          #   the inspected element's outline
        │   ├── edgeInfoDeclutter.ts   # - flow-value de-collision (slide along edge;
        │   │                          #   load-time pass invoked by svgBoost §6)
        │   ├── canvasProxy.ts         # - canvas gesture proxy: grouped Path2D copy
        │   │                          #   of the NAD drawn during 'canvas' pan/zoom
        │   ├── canvasProxyShapes.ts   #   its transforms, geometry, shape styles
        │   ├── canvasProxyText.ts     #   its flow values + VL labels (text runs)
        │   ├── feederLabels.ts        # - SLD feeder relabel + friendly-name↔IIDM-id
        │   │                          #   overload bridge (see useSldFeederRelabel +
        │   │                          #   docs/features/sld-diagram-feeder-labels.md)
        │   └── sldFlowVisuals.ts      # - the SLD's flow values: MW Impacts, Loading %
        │                              #   (each branch feeder's end, its change), and
        │                              #   the overflow graph's reports (N-1 mode)
        ├── contextMapGeometry.ts      # Context tab geometry: Carte-Front point
        │                              # sizing (pies, arrows), matplotlib arc3
        │                              # arrows, pie slices, highlight box,
        │                              # the legend filter's pure parts
        ├── stateTables.ts             # The tabs' tables (/api/state-table): states,
        │                              # views, headers, CSV names, payload types
        ├── dataTable.ts               # Their engine, pure: filters (words, picked
        │                              # values, thresholds, either end), sort, CSV —
        │                              # over the `TableSpec` each view declares
        ├── placeColumns.ts, branchTable.ts,  # Those specs: the columns saying
        ├── injectionTable.ts, consignationTable.ts  # where a row is, then each view's
        ├── playerSession.ts           # Multi-player Space (VITE_MULTI_SESSION=1):
        │                              # the tab's session id (random UUID per page
        │                              # load — api.ts puts every request under
        │                              # /s/<id>/) + heartbeat / release beacon
        ├── studyLoadSignal.ts         # 'start' / 'loaded' / 'failed' around
        │                              # api.updateConfig — lets the Context tab
        │                              # read its map before /api/config answers
        ├── svgPatch.ts                # SVG DOM recycling: clone N-state SVG
        │                              # and patch per-branch deltas on N-1 / action
        │                              # tab switches (PR #108). Used by useContingencyFetch.
        ├── actionTypes.ts             # classifyActionType + matchesActionTypeFilter
        │                              # + DEFAULT_ACTION_OVERVIEW_FILTERS — shared
        │                              # by every filter UI surface (PR #109)
        ├── actionLabels.ts            # What an action card names: title targets
        │                              # (what it acts on), location chips, the
        │                              # description with ids read by name
        │                              # (humanizeIds); the same title as text for
        │                              # the action tables, read from the id when
        │                              # not simulated (actionTitle) —
        │                              # docs/features/action-card.md
        ├── injectionActions.ts        # Multi-element injection actions (evacuation-
        │                              # antenna aggregates, recommender 0.3.4+): MW
        │                              # totals the editors show / send (the backend
        │                              # spreads them pro rata) + an aggregate's
        │                              # content from the score params
        ├── overloadHighlights.ts      # N-1 overload classification
        ├── popoverPlacement.ts        # Pin-popover positioning
        ├── voltageFilter.ts           # The kV filter's rule in one place: vlInRangeTest /
        │                              # branchInRange — useDiagrams hides the NAD elements
        │                              # with it, BranchLabelLayer leaves the same branches
        │                              # without value labels / hover
        ├── overloadsAfter.ts          # Lines still overloaded after an action (names from
        │                              # lines_overloaded_after + their loading) — the action
        │                              # card's count pill and its hover list
        ├── inspectables.ts            # filterInspectables — match an element by its
        │                              # displayed name OR raw id; shared by every
        │                              # inspect surface (N / N-1 / action + overview)
        ├── sessionUtils.ts            # buildSessionResult snapshot
        ├── feedEntries.ts             # Action-feed ordering + filter predicate
        │                              # shared by ActionFeed and
        │                              # useSuggestionReveal, + the reveal-window
        │                              # maths (revealWindow / nextRevealCount)
        ├── actionTwins.ts             # A suggestion that repeats an operator
        │                              # action under another id (SLD coupling
        │                              # opening vs open_coupler_*), matched on
        │                              # action_topology; App drops it from the
        │                              # feed / reveal / pins (feedActions) and
        │                              # tags the operator card — derived, never
        │                              # stored — docs/features/action-card.md
        ├── interactionLogger.ts       # Singleton replay-ready event log
        ├── apiError.ts                # D2 (2026-07) — single reader for the
        │                              # backend's unified {detail, code} error
        │                              # envelope: extractApiError /
        │                              # apiErrorMessage / hasErrorCode. Replaces
        │                              # scattered err?.response?.data?.detail reads;
        │                              # hasErrorCode branches on codes like
        │                              # ACTION_RESULT_UNAVAILABLE / STUDY_BUSY /
        │                              # LOCKED_DOWN (D7 hosted-deploy guard).
        ├── ndjsonStream.ts            # D5 (2026-07) — parseNdjsonStream: the ONE
        │                              # NDJSON reader (buffer carry-over, trailing
        │                              # flush, AbortSignal) replacing five drifted
        │                              # reader-loop copies.
        ├── embedding.ts               # In another site's frame (the Hugging
        │                              # Face Space page)? isInCrossOriginFrame +
        │                              # ownTabUrl + notifyDetachNeedsOwnTab —
        │                              # no detachable tab there (COOP)
        ├── notifications.ts           # D5 (2026-07) — typed notification store
        │                              # singleton (severity/sticky/dismiss/de-dupe)
        │                              # + useNotifications() + notifyError/Info/
        │                              # Success. Rendered by NotificationHost;
        │                              # replaced the dual error/info toast channels
        │                              # and the 'SUCCESS' string protocol.
        ├── mergeAnalysisResult.ts     # Merge step1 + step2 fields
        ├── fileRegistry.ts            # Structure-regression guard (tracks expected
        │                              # source-tree layout; fails the Vitest suite
        │                              # when a file disappears unexpectedly)
        └── *.test.ts                  # Co-located unit tests
```

## Architecture in one paragraph

`App.tsx` is the **state orchestration hub** — it instantiates the
custom hooks (`useSettings`, `useActions`, `useAnalysis`,
`useDiagrams`, `useSession`, `useDetachedTabs`, `useTiedTabsSync`,
`useContingencyFetch`, `useDiagramHighlights`, `useOverflowIframe`,
`useSldTopologyEdit`, `useTheme`), wires them together, and
routes state into presentational components. It MUST NOT contain
large inline JSX blocks — when adding UI sections, create a new
component under `components/` or `components/modals/` and pass
props down. Hooks own state by domain (e.g. `useActions` owns
`selectedActionIds` / `manuallyAddedIds` / `rejectedActionIds`)
and expose typed setters + handlers. Cross-hook logic
(`handleApplySettings`, `resetAllState`, `wrappedRunAnalysis`) lives
in `App.tsx` because it needs multiple hook instances at once.

## Hook conventions

- Each hook returns a typed `*State` interface — e.g.
  `useSettings(): SettingsState`. The interface includes both values
  AND setters AND derived handlers (e.g. `pickSettingsPath`).
- Pass the entire state object wholesale into deeply-nested modals
  to avoid prop-drilling 30+ individual props (see how
  `<SettingsModal settings={settings} />` consumes the whole
  `SettingsState`).
- Refs intended to survive renders (e.g.
  `committedBranchRef`, `restoringSessionRef`,
  `actionSyncSourceRef`) live on the hook that owns them and are
  re-exported through the `*State` interface — not on `App.tsx`.
- Adding a new setting requires three places:
  1. `hooks/useSettings.ts` — field on `SettingsState` + a `useState`
     pair in `useSettings()`.
  2. `components/modals/SettingsModal.tsx` — input wired to the
     setter.
  3. ~~Manual mirror in `standalone_interface.html`~~ — no longer
     required. The legacy file has been decommissioned; the
     auto-generated `frontend/dist-standalone/standalone.html`
     inherits the field on the next `npm run build:standalone`.

  A setting persisted *like the recommender settings* also goes through
  `useSettings`'s user-config load / save (`applyLoadedConfig`,
  `configToSave`, `UserConfig` in `api.ts`) and Settings-cancel backup
  (`createCurrentBackup` / `handleCloseSettings`), the session
  `configuration` (`sessionUtils.ts` + `useSession.ts` + App's
  `saveParams` / `restoreContext`), App's `buildConfigInteractionDetails`
  and the replay specs (`specConformance.test.ts`,
  `scripts/check_standalone_parity.py`, `scripts/check_session_fidelity.py`).
  `n_initial_suggestions` (Suggestions Shown at First) is a worked example
  of a display-only one — persisted everywhere, never sent to `/api/config`.

Adding a new **remedial-action type** (a new action family + its
`*_details` payload) is broader than a setting — it threads through the
library, backend, classification, ActionCard rendering, and the
**save / interaction-log / reload triad** (`sessionUtils.ts`,
`App.tsx` `buildConfigInteractionDetails`, `useSession.ts`) plus the
two `scripts/check_*.py` regression specs. Follow the full checklist in
[`docs/features/adding-action-type.md`](../docs/features/adding-action-type.md);
the §3.5 "save/log/reload triad" table is the part that regresses
silently (the `redispatch_details` save-drop bug).

## Data flow (happy path)

1. **Boot**: `App.tsx` first effect calls `api.getUserConfig()` →
   hydrates `useSettings` from `config.json`. The settings modal
   opens automatically if `networkPath` / `actionPath` are missing.
2. **Apply settings / Load study**: `applySettingsImmediate` calls
   `resetAllState()` → `api.updateConfig(buildConfigRequest())` →
   parallel `Promise.all` of `getBranches` + `getVoltageLevels` +
   `getNominalVoltages` + `getNetworkDiagram` (the slow NAD overlaps
   with the fast metadata calls — see
   `docs/performance/history/loading-parallel.md`). `resetAllState()`
   lands on the **Context** tab, whose situation map
   (`useContextMap`) is read while `/api/config` still runs — seconds
   before the N NAD (see `docs/features/context-tab.md`).
3. **Select contingency**: typing in the contingency input fires the
   N-1 useEffect when the value matches a valid branch. If analysis
   state already exists, a confirmation dialog appears
   (`hasAnalysisState()` / `committedBranchRef.current`). On
   confirm, fetches `/api/contingency-diagram` and stores it on
   `diagrams.n1Diagram`.
4. **Run analysis**: two-step flow. `runAnalysisStep1` returns the
   list of overloads; user selects which to resolve;
   `runAnalysisStep2Stream` streams a `pdf` event then a `result`
   event with prioritized actions.
5. **Action interactions**: star/reject/manually-add/re-simulate.
   Selecting an action triggers `/api/action-variant-diagram` →
   stored as `diagrams.actionDiagram`.
6. **Session save**: `buildSessionResult()` in
   `utils/sessionUtils.ts` serializes EVERYTHING (paths, settings,
   contingency, action statuses, combined pairs, interaction log).
   `api.saveSession()` writes to disk. See `docs/features/save-results.md`.

## State reset & confirmation dialogs

`resetAllState()` (in `App.tsx`) clears every per-study piece of
React state. It is called on Apply Settings AND on Load Study. The
backend mirrors this with `recommender_service.reset()` —
`docs/features/state-reset-and-confirmation-dialogs.md` is the contract for
both sides. Adding a new piece of analysis state? Reset it here
AND make sure the backend mixin clears whatever cache shadows it.

The view resets too: `diagrams.resetViewDefaults()` brings back
`VIEW_DEFAULTS` (Flows, MW, Values, VL names — and, via
`viewResetGeneration`, the detached windows' own view) and logs the
`view_state` a study opens in; the action filters go back to
`DEFAULT_ACTION_OVERVIEW_FILTERS` and `ContextMapView` remounts per
capture. A new view setting belongs in `VIEW_DEFAULTS` (and in
`view_state`); a display preference that should outlive a study (theme,
pan/zoom rendering, sidebar) is not reset but is logged in `view_state`.

Confirmation dialog flow lives in `App.tsx`:
- `confirmDialog` state: `{ type: 'contingency' | 'loadStudy' |
  'applySettings' | 'changeNetwork' | 'clearSuggested', pendingBranch?:
  string, pendingNetworkPath?: string } | null`.
- `<ConfirmationDialog />` is the shared modal — used for all
  contingency-loss-warning gestures (picker-driven *and* the new
  sticky-banner Clear shortcut, see below).

## Sidebar visibility & banner Clear shortcut

`App.tsx` flips two visibility gates the moment the operator commits
a contingency (`selectedContingency.length > 0`):
- `hideContingencyPicker` is passed to `AppSidebar` so the "Select
  Contingency" card folds away — the sticky banner already echoes
  the contingency label and the `Clear` button (see below) replaces
  the picker's affordance.
- The `ActionFeed` is rendered only inside the same gate. Pre-trigger
  the sidebar shows only the picker; post-trigger it shows the feed.

The sticky banner (`SidebarSummary`) hosts:
- a `Clear` button (`requestClearContingency`) that routes through
  `<ConfirmationDialog type="contingency">` when `hasAnalysisState()`
  would otherwise be lost, and clears in place otherwise;
- a `?` info bubble next to the Overloads label whose popover lists
  N-state pre-existing overloads, hosts the per-N-1 monitoring
  checkboxes (`onToggleOverload`), the `monitorDeselected` switch,
  and the monitoring-coverage hint — i.e. every affordance that
  used to live in the now-retired `OverloadPanel` card.

`AppSidebar` accepts a `collapsed` flag; when set, the shell shrinks
to a 32-px strip with an expand caret. The `VisualizationPanel`
mirrors this by hosting an inline copy of `ActionFilterRings` on the
left of its tab row (`VisualizationTabBar`) (testid `viz-panel-overview-filters`) so the
filter remains reachable without re-expanding the sidebar.

Interaction-log events emitted by this flow:
`sidebar_collapsed_toggled { collapsed }`,
`contingency_clear_requested { had_analysis_state }`. Both are
mirrored in `scripts/check_standalone_parity.py`'s `SPEC_DETAILS`.

## SVG handling

The frontend deals with multi-MB pypowsybl SVG payloads. Five
performance levers are applied today:

- **`api.getNetworkDiagram` uses `format=text`** (`getNetworkDiagram` in `api.ts`):
  fetches a JSON-header + raw-SVG-body response so the browser
  doesn't `JSON.parse` a 25 MB string. Saves ~500 ms on large grids.
- **Element-adoption ingestion** (`utils/svg/svgBoost.ts`
  `boostSvgToElement` + `processSvg`, D6): `processSvg` parses the raw
  pypowsybl SVG **once** into a live `SVGSVGElement`, applies the
  large-grid boost in place (no `XMLSerializer`), and returns that
  element. `MemoizedSvgContainer` adopts it via
  `replaceChildren(element)` instead of re-parsing a serialized string
  through `innerHTML` — removing the serialize + re-parse round-trip
  full-NAD loads used to pay. This is the same element rail the
  svgPatch fast-path already rides (`applyPatchToClone` returns an
  `SVGSVGElement`). `processSvg` falls back to the raw **string** (and
  `MemoizedSvgContainer` to `innerHTML`) when the SVG fails to parse or
  its root is not SVG-namespaced; SLD overlays (`SldOverlay`) keep
  their own string→`innerHTML` path. The `boostSvgForLargeGrid(string)
  → string` wrapper is retained for the serialized-SVG unit tests.
- **`getIdMap(container)`** (`utils/svg/idMap.ts`): cached
  `WeakMap<HTMLElement, Map<id, Element>>` so highlight passes don't
  re-scan `[id]` selectors. Invalidate via `invalidateIdMapCache`
  whenever the SVG content changes.
- **`boostSvgForLargeGrid`** (`utils/svg/svgBoost.ts`): dynamic
  font/node-radius scaling for grids ≥ 500 voltage levels so labels
  stay readable at high zoom.
- **Flow-value de-cluttering** (`utils/svg/edgeInfoDeclutter.ts`,
  invoked as `svgBoost` §6): pypowsybl places both branch flow values
  ~22 % from each terminal with NO label de-collision, so values
  fanning out of a busy substation overprint into a blob. This pass
  slides each *overlapping* value further along its OWN edge — oriented
  toward mid-segment (away from its nearest VL node, from the `vlOuter`
  set §2) and capped at ~the distance to mid — so every flow stays
  visible and on its line. It is a **load-time, one-shot** pass (runs
  inside `processSvg`, never per frame) and **zoom-invariant** (the
  values are vector `<text>` that scale with the viewBox, so a single
  user-space solve is correct at every zoom), hence **zero pan/zoom
  gesture cost** — the gesture culls `.nad-edge-infos` anyway. ~16 k
  labels resolve in ~30 ms parse + ~70 ms relax (8 passes) thanks to a
  flat-`Float64Array` + numeric-keyed linked-list spatial hash. The
  ultra-dense urban core (e.g. Paris, ~50 substations in a tiny area)
  stays busy — a physical limit of "show *all* flows" by sliding on
  very short edges.
 - **VL-names toggle** (`useDiagrams.showVoltageLevelNames`, default
  on): a `🏷 VL` button next to the bottom-left Inspect field flips
  the `nad-hide-vl-labels` class on each `MemoizedSvgContainer`. The
  CSS rule (`App.css`) hides every shape pypowsybl uses for VL
  labels — `foreignObject.nad-text-nodes`, inline `<text>` under
  `.nad-vl-nodes` / `.nad-label-nodes`, and root-level
  `.nad-label-box` divs — with `!important` to beat the inline
  `<style>` block pypowsybl appends after App.css. When labels are
  hidden the VL name is still reachable on hover via a lightweight
  floating tooltip injected by `attachVlInteractions`
  (`utils/svg/vlInteractions.ts`) — see the **VL-disk interactions**
  entry below. The toggle emits a `vl_names_toggled { show }`
  interaction event (declared in both `spec
 - **VL-disk interactions** (`utils/svg/vlInteractions.ts`,
  `attachVlInteractions`): the voltage-level disks on every NAD tab are
  interactive — **hover** shows the VL name (only while the static
  labels are hidden), **single-click** selects the VL (drives the
  Inspect field + auto-zoom, same as typing it in the box) and
  **double-click** opens its SLD overlay. Wired from `App.tsx` via one
  delegated effect, re-bound on each diagram / metadata refresh.
  Performance is the design constraint: a fixed handful of delegated
  listeners on the container (never one-per-node), **no `mousemove` /
  per-frame work**, the pointer-cursor affordance is a static
  `.nad-vl-nodes { cursor: pointer }` CSS rule, and during pan/zoom the
  existing `.svg-interacting` rule disables SVG hit-testing so no
  handler resolves a node mid-gesture. A click is told apart from a pan
  by pointer travel (`CLICK_SLOP_PX`, shared with `usePanZoom`, which
  starts no gesture within it); the single-click action is deferred
  `VL_SINGLE_CLICK_DELAY_MS` so a double-click pre-empts it. The disks
  are the first thing in the SVG, so the flow arrows, branch lines and
  label connectors are painted over them (on a large grid the boosted
  arrows pile up on the disk): those three groups take
  `pointer-events: none` (`App.css`), so the pointer is on the disk
  beneath and its cursor / hover / clicks hold over its whole surface
  (and `BranchLabelLayer`'s branch tooltip stays off it). The press
  only climbs from its target: the paint-stack fallback for a disk
  under anything else (`elementsFromPoint` of the container's own
  document, a hit test of the whole NAD — ~33 ms on the European grid)
  waits until the press is a click, so a pan never pays it. A VL name
  box is a target too (click → SLD); `applyVlNameBoxes` finds it in both
  pypowsybl shapes (id on the box, up to 1.14 / on a `foreignObject`
  around it, 1.15). A glyph a view draws itself says which voltage level
  it stands on (`data-vl-disk` / `data-vl-name`, `VL_DISK_ATTR` /
  `VL_NAME_ATTR`) and answers like the disk / the name box — the overflow
  graph's ring, diamond and name in the Geo view (the layer is inert; those
  opt back in in `App.css`, a dimmed node does not) — and the names of
  `VlLabelLayer` are found by position (`vlLabelAt`, asked first on a
  press). Full
  write-up: [`docs/features/vl-disk-interactions.md`](../docs/features/vl-disk-interactions.md),
  names of a large grid: [`docs/features/vl-name-labels.md`](../docs/features/vl-name-labels.md).
  **Never flip the pointer cursor (or any inherited property) on a
  diagram container for a hover**: it restyles the whole subtree (~85 ms
  on the European grid's 104 000 SVG nodes) — set a class on the one
  element instead.
- **SVG DOM recycling** (`utils/svgPatch.ts`, PR #108): on N-1 /
  action tab switches the N-state `SVGSVGElement` is cloned and
  patched with per-branch deltas from the new
  `/api/contingency-diagram-patch` and `/api/action-variant-diagram-patch`
  endpoints instead of being re-fetched and re-parsed. ~80 % faster
  on the ~12 MB French NAD. Falls back to the full NAD on any
  unsupported edge case.

Pan/zoom is implemented directly by `usePanZoom` — it writes the SVG
`viewBox` on the container (rAF-batched, cached CTM), with no pan/zoom
library. Zoom state is owned by `usePanZoom` per tab (`nPZ`, `n1PZ`,
`actionPZ`, plus `overviewPz` for the Overflow Analysis & Actions tab's
Geo view — the tie map's `'overflow'` slot). The `useTiedTabsSync` hook
mirrors viewBox changes from the active tab to any "tied" detached tab.

**Zoom-adaptive overload/action/contingency halo width.** The line
halos are screen-space (`vector-effect: non-scaling-stroke`), so their
`stroke-width` is rendered px. `usePanZoom.applyViewBox` writes a
**continuous** `--nad-halo-w` CSS var on the container from the zoom
ratio (`computeHaloWidthPx`): thin (~24px — a clean trace of the
branch) across the whole zoomed-in range, growing toward a still-modest
~50px marker only past the overview boundary, with **no `data-zoom-tier`
step** (the old discrete 24px-vs-120px snap looked jarring + coarse at
deep zoom). App.css binds `stroke-width: var(--nad-halo-w, 24px)` on the
three halo classes (thin default if JS hasn't set it) — the contingency
halo at 1.7 × that width and inserted first in `#nad-background-layer`, so
an overload on its twin circuit leaves a yellow band around the orange
(`docs/features/context-tab.md`). The inspected element's outline
(`.nad-inspected`: a blue rim at 0.75 × that width, a core in the diagram's
background at 0.42 ×, inserted last) sits inside them; never name a class
`.nad-highlight`, which pypowsybl's own `<style>` fades to 20 % opacity after
App.css. The var is only
written when the rounded px value changes, so it's free during a pan and
re-evaluated on each settle. **It is registered as not inherited** (`@property`
in App.css) and handed down (`--nad-halo-w: inherit`) to the root, the two halo
layers (`#nad-background-layer`, `.nad-overview-highlight-layer`) and the
`.nad-highlight-clone`s alone — inherited, each write restyled the ~100k
elements of a large grid (120 ms, on Unzoom, Inspect and the end of a zoom). A
new halo layer must join that list. Guarded by the
`nad_overload_halo_zoom_adaptive` Layer-4 invariant +
`uxConsistency.test.tsx`.

Pan/zoom rendering is a 4-mode `utils/smoothPanZoom.ts` singleton
(`'canvas' | 'off' | 'gpu' | 'bitmap'`, read by `usePanZoom` at gesture
start; **Pan/zoom rendering** selector in Settings → Configurations).
**The default is `'canvas'`** since 2026-11-15 (`DEFAULT_PAN_ZOOM_MODE`); an
explicit stored choice — including `'off'`, shown as "Classic" — is kept.
Reference for the canvas mode (design, time budget, decision log, next
levers): `docs/performance/canvas-gesture-proxy.md`. Background
measurements: the November 2026 audit on the full European grid,
`docs/performance/large-grid-interaction-audit-2026-11.md` (real input
events on an Intel laptop; the June study,
`docs/performance/history/interaction-paint-culling.md`, used synthetic
events on an M4 Pro). Harness and probes:
`benchmarks/interaction_paint/AUDIT_HARNESS.md`.

Gesture input handling, shared by every mode:
- **A drag's last delta is applied on `mouseup`** (`applyDragDelta`) —
  only cancelling the pending rAF dropped the end of every fast drag.
- **Wheel zoom follows the delta magnitude** (`wheelZoomFactor`): 10 % per
  100 px (`deltaMode` lines / pages converted), at least one step for a
  notched wheel (≥ 40 px), proportional for trackpads, at most 10 steps per
  event. Chrome coalesces the wheel events queued behind a busy main thread
  and sums their deltas, so a fixed step per event lost up to half of a
  fast zoom.
- **Drag scale honours the `xMidYMid meet` letterbox**
  (`max(vb.w / W, vb.h / H)` user units per px): the map stays under the
  cursor whatever the panel's aspect ratio.
- **`user-select: none` on `.svg-container`**: a drag no longer runs the
  text-selection machinery or starts a drag-and-drop of a selection.
- **A press takes over a pending wheel settle** (and the debounced settle
  never fires while a button is down), so a drag right after a wheel zoom is
  not baked / un-culled mid-drag.

Modes:
- **`'canvas'` (default)** (`utils/svg/canvasProxy.ts`) — the gesture never
  touches the live SVG. `buildCanvasProxy` reads the live NAD once, on idle, into
  grouped `Path2D`s: one per resolved style (computed fill / stroke / width
  / dash) × 8×8 grid cell, in DOM paint order, `vector-effect:
  non-scaling-stroke` emulated by dividing the line width by the scale, the
  overload / action / contingency halos and the inspected element's outline
  drawn at the width `computeHaloWidthPx` gives the live `--nad-halo-w` for the
  frame's zoom (each times its factor in App.css: 1.7 for the contingency halo),
  plus an overview cache bitmap (2× the panel, ≤ 8 MP) blitted when zoomed
  out. During a gesture `usePanZoom` only redraws that canvas, stacked over
  the SVG — no `.svg-interacting` toggle, no viewBox write. The gesture
  settles 400 ms after the last input, wheel or drag (`CANVAS_SETTLE_MS`), so
  notch-by-notch zooming and successive drags stay on the proxy: it then
  writes the live viewBox ONCE (skipped if the view did not move) and clears
  the canvas two frames later, so the SVG repaint never shows. A drag only
  starts the proxy once the pointer travels more than `CLICK_SLOP_PX` (6 px,
  from the press point) — a click, even a shaky one (VL select, SLD), draws
  nothing and leaves the diagram answering the next press, e.g. the second
  click of a double-click — and a new press takes over a pending settle.
  - **The canvas never changes style once mounted**: composited
    (`will-change: transform`), click-through (`pointer-events: none`),
    shown by drawing an opaque frame and hidden by clearing to transparent.
    On the European grid any style change on it re-layerizes the whole
    diagram (50–90 ms at region zoom; a `pointer-events` flip also
    repaints it), and toggling `display` re-rasterised the layer holding
    the live SVG (~3 s). Being click-through, a drag **captures the
    pointer** once it moves, or every mousemove would hit-test the live
    SVG (20–40 ms each). Wheel events mostly reuse their target within a
    burst, yet a 12-notch burst still pays ~4 expensive hit tests (~150 ms)
    — a lever, with hover and drag starts (reference doc §7).
  - While it covers the diagram the container carries
    **`data-gesture-proxy`** (`GESTURE_PROXY_ATTR`): the live SVG
    underneath is still at the gesture's start viewBox, so `vlInteractions`
    ignores hover and presses until the settle. No CSS reads the attribute,
    so setting it restyles nothing.
  - Rebuilt on idle once the live SVG has been quiet for 600 ms after a
    MutationObserver hit (highlights, deltas, voltage filter) or a theme
    change — run at once, the ~0.1 s build competed with the frames that
    show the change (seen on Inspect jumps); the canvas size and overview
    cache follow the panel on idle (ResizeObserver), never mid-gesture; a
    generation token drops builds queued before a dispose (tab hidden,
    diagram replaced). Owner-window rAF / idle callbacks, so detached
    windows work.
  - **On the NAD tabs the flow values are the `BranchLabelLayer`'s** (CSS-px
    labels, hidden during a gesture; pypowsybl's own text is hidden by
    `data-branch-labels`), so the proxy draws their arrows and the VL labels,
    not the values — see `docs/features/loading-view-and-flow-labels.md`.
  - **Flow values and VL labels are drawn too, once readable**
    (`utils/svg/canvasProxyText.ts`, `TEXT_MIN_PX` = 4 px on screen): they
    stay on screen through the gesture and the settle instead of coming back
    ~0.7 s after the operator stops. Flow `<text>` keeps its `translate ·
    scale · rotate`, anchor, `dominant-baseline: middle` (x-height / 2) and
    the white halo painted first; the HTML label boxes take their exact
    inline `left` / `top`, their size and line boxes from the live layout,
    and their font metrics from the proxy's own context (the engine that
    laid them out). The flow layer follows the live tier rule (`tierOf`:
    hidden at the overview tier, as App.css), arrows and connectors wait
    until they are 4 px across on screen and a label's background until its
    font is (`LOD_MIN_PX`: the arrows come with their flow values, the
    backgrounds with their text — drawn earlier, thousands of them cost zoom
    bursts and detail pans 9–20 % fps, on the GPU side), and the legend's
    label toggle
    (`nad-hide-vl-labels` on the container, observed by usePanZoom)
    rebuilds the proxy. Those layers — two thirds of the NAD's nodes — are
    read in idle slices of ≤ 40 ms after the network itself (`step()`),
    paused during gestures; the overview cache re-bakes once they are in.
    The proxy maps the viewBox with the live SVG's fractional box
    (`getBoundingClientRect`): the panel's integer `clientHeight` put it
    ~0.3 px off at the edges — invisible on lines, a visible 1 px jump on
    text at the swap.
  - The pins are not drawn, so the Overflow Geo view (`OverflowGeoView`)
    opts out (`usePanZoom(..., { gestureProxy: false })`): its pins, graph
    and dimming are the point of that view.
  - Falls back to the classic path for a gesture when no proxy can be drawn:
    no `Path2D` / 2D context (jsdom — `usePanZoom.test.tsx` pins `'off'` for
    the classic cases), or a build that throws (not retried until the diagram
    changes).
- **`'off'` ("Classic") — interaction paint culling.** While a gesture is
  active (`usePanZoom` adds `.svg-interacting`), `App.css` hides the
  expensive `<foreignObject>` VL labels + `.nad-edge-infos` so each
  viewBox-repaint frame is cheaper. GPU-independent; safe everywhere, but
  every frame still restyles and re-lays out the whole SVG: 2–5 fps on the
  European grid (98,960 nodes).
- **`'gpu'`** — replaces the per-frame viewBox rewrite with a
  compositor-only CSS transform on the live `<svg>`, baking back on
  settle. Only ~1.2–1.5× over the default though: Chrome RE-RASTERS the
  ~100k-node vector layer on every transform.
- **`'bitmap'`** (`utils/svg/bitmapSnapshot.ts`) — rasterise the NAD to a
  dpr-scaled `<canvas>` ONCE at gesture start and transform that bitmap
  (compositor-only, no vector re-raster), baking back to the live SVG on
  settle. ~3× the fps of off/gpu on an M4 Pro (50 ms → 16.7 ms/frame on the
  5247-VL grid), but it does not engage in time on the Intel laptop of the
  November audit: Chrome rejects `createImageBitmap()` for an SVG blob, so
  the snapshot decodes through `new Image()` ON THE MAIN THREAD (0.4–3 s
  per gesture on the European grid) and the gesture runs on the viewBox
  fallback meanwhile — prefer `'canvas'` on large grids. Prerequisites
  baked in: strip `<foreignObject>` (canvas taint), inline the App.css
  halo/delta rules + theme tokens + base non-scaling-stroke into the
  clone (so N-1/Action halos/deltas survive the isolated raster), set the
  current `data-zoom-tier` AND re-declare the live `--nad-halo-w` on the
  snapshot root (the isolated SVG has no JS, so the var-bound halo width would
  otherwise snap to its 24px fallback), and an analytic cursor→user mapping for
  the wheel zoom (the live SVG is `visibility:hidden`, so `getScreenCTM` is
  stale). A generation token discards a slow async raster from a settled
  gesture.
  - **Responsive start.** Serialising the 9 MB SVG costs ~250 ms — far too
    much to run in the `mousedown` handler (it froze the pan start). So the
    viewBox-INDEPENDENT serialisation is **cached** (`serializeStrippedSvg`),
    **pre-warmed on idle** (`requestIdleCallback`) and **invalidated by a
    MutationObserver** on the live SVG (highlight/delta class + childList
    changes — viewBox writes are NOT observed, so per-frame pans don't churn
    it). Each gesture only re-composes the cheap `<svg>` header + `<style>`
    (`composeSnapshotMarkup`) before the decode. If the cache is still cold
    at gesture start, the gesture stays on the responsive viewBox fallback
    and the bitmap engages from the next gesture — the start is never
    blocked by the serialisation.
  - **No ghost on settle.** The target viewBox is baked onto the still-hidden
    live SVG and the bitmap is kept on top for ~2 frames before the swap, so
    the SVG layer's stale base-zoom paint never flashes during its repaint.

## Loading view and readable flow labels

The NAD tabs read in **MW | Loading %** × **Flows | Impacts** (no Impacts on
the N tab, the reference state), per tab and per window
(`useDiagramHighlights`). Their values are written by `BranchLabelLayer` in
CSS px over the diagram — one label mid-branch when zoomed out, one per end
when zoomed in, coloured branches first, no overlap, outlined in the voltage
colour — and hovering a branch tells both its ends. The `Values` switch,
under the view toggles (and under `Geo | Hierarchical` on the overflow
graph's Geo view), hides the labels. The backend sends `branch_loading` (per end, against each end's own
limit) and `loading_deltas` with every NAD. The SLD overlay follows the toggles
of the window it shows in (`useSldFlowVisuals`) — and its header's `MW | Loading %` /
`Flows | Impacts` switches (`SldViewSwitches`) are that window's toggles
(`useDiagramHighlights.sldViewModeFor` / `handleSldFlowMetricChange` /
`handleSldViewModeChange`, the ones on Overflow Analysis & Actions): in Loading %, each branch feeder reads
its end's loading (Flows) or the branch's change (Impacts); loads and
generators, with no limit, read `—` (their MW are in the MW view). Hovering a
feeder (`SldFeederHover`, `utils/svg/sldFeederReading.ts`) tells its P / Q and,
for a branch, the loading of both ends (+ the changes on N-1 / action), in any
view. Full reference:
[`docs/features/loading-view-and-flow-labels.md`](../docs/features/loading-view-and-flow-labels.md).

## Detached tabs

`useDetachedTabs` opens diagram tabs in popup windows
(`window.open`). When popups are blocked, the error surfaces via
`onPopupBlocked` callback. In another site's frame (the Hugging Face Space
page, COOP same-origin) no window the app opens can be reached, so detach
does not try: it raises a toast linking to the app in its own tab
(`utils/embedding.ts`). The detached tab gets its own
`usePanZoom` viewBox state; `useTiedTabsSync` keeps the
viewBoxes in sync. An SLD opened from a detached window (a VL disk or a pin
double-click, `📄 SLD`, an overflow-graph node) shows in it: each opener passes
its tab (`fromTab`), `useSldOverlay` sets `VlOverlay.hostTab` when that tab is
detached, and `VisualizationPanel.renderSldOverlay` renders the overlay inside
that tab's container — in the popup, on that tab's sub-tab, in that window's
view — until the tab is reattached. The setting *Single-line diagrams in the
detached window they are opened from* (`sld_in_detached_window`, on by
default) keeps every SLD in the main window. See
`docs/features/detachable-viz-tabs.md`.

## Interaction logging

Every meaningful user gesture is recorded by the
`interactionLogger` singleton in `utils/interactionLogger.ts`.
Entries have a sequence number, ISO timestamp, typed `type` (see
the long `InteractionType` union in `types.ts`), free-form
`details`, optional `correlation_id`, and optional `duration_ms`
for async operations.

The log is replay-ready: each event must carry ALL inputs the
agent would need to redo the gesture (paths, threshold values,
selected branch, …). Saved as `interaction_log.json` alongside
`session.json` on session save. See `docs/features/interaction-logging.md`.

Scope: one log per study in the workspace (`startStudyScope()` on
Load Study / Apply), one log per game in Game Mode (`startSession`
clears it and `holdScope(true)` keeps it across studies; the results
screen downloads it — **⬇ Interaction log**). Load Session restores
the saved log (`restore`).

Elements by name: log ids as they are — the logger rewrites every id
of the study's name map (set through `useElementNames`) to its display
name (one per branch from the backend; a name still shared indexed) and keeps the way back in the entry's
`ids`; `toReplayLog` gives the log back by id for a replay.

When adding a new gesture:
1. Add a new variant to the `InteractionType` union in
   `types.ts`.
2. Call `interactionLogger.record('your_event_type', { ... })` at
   the gesture site — never inside a state updater (StrictMode runs
   it twice), and with an object literal without nested braces (the
   spec walker reads it: build arrays / template strings first).
3. For async (start/complete) pairs, capture the correlation_id
   from `record()` and pass it to `recordCompletion()`.
4. Add its row to `SPEC` in `utils/specConformance.test.ts`, to
   `SPEC_DETAILS` in `scripts/check_standalone_parity.py`, and to
   the contract tables of `docs/features/interaction-logging.md`.

## Game Mode (`?game=1`)

`src/game/` is a timed, scored wrapper around the study workspace,
**additive and inert unless `?game=1`** is on the URL (or the build sets
`VITE_GAME_MODE=1`). `main.tsx` mounts `<GameShell>` instead of `<App>` when
`gameBridge.isGameMode()` is true; otherwise the bare workspace renders
exactly as before.

- **`gameBridge.ts`** is the decoupling singleton (mirrors
  `interactionLogger`): `App` registers a study loader and publishes its
  physical snapshot `{ baselineMaxRho, chosenActions, simulatedActionIds }`
  (`simulatedActionIds` = every materialised action id, so the hints panel
  can mark a lever "simulated"); `GameShell` /
  `useGameSession` drive study loads, read results, and enforce the
  ≤ 3-action cap — so **`App.tsx` keeps only three `isGameMode()`-guarded
  touch points** (`loadGameStudy`, the publish effect, and the
  star-cap on `wrappedActionFavorite`) and never imports game internals.
- **`scoring.ts`** is the in-browser twin of the Codabench Python scorer
  (`60·R + 25·R·A + 15·R·T`), locked to it by unit tests on both sides —
  edit the two together.
- **`solutionLog.ts`** is the solution-capitalisation client: at every study
  commit the retained proposition is logged to the shared solution base
  (`POST /api/game/log-solution`) under the required player name. It computes
  the magnitude-free levers (`buildActionLevers` — injections sign as
  `redispatch:<gen>` / `ls:<load>` / … without MW, manual maneuvers as
  per-switch levers) and `buildChosenActionRecord`, which the App.tsx publish
  effect delegates to. Novelty feedback surfaces as the in-play
  `GameNoveltyToast` (+bonus pts on top of the twin-locked score) and the
  usage-frequency section of `GameResults`. Logging is fire-and-forget: a
  failed POST never blocks the game.
- **Terminate** (HUD, beside *Next study →*) ends the session early:
  `GameShell` opens `GameTerminateDialog` (state = the study index it was
  opened on, reset while rendering when the timer moves on / the session
  ends), and on confirm `useGameSession.terminate()` commits the current
  study like `advance()` (`game_study_committed { trigger: 'terminate' }`)
  then ends the session through the shared `finishSession('terminated')`.
  No log-schema change (`config.nStudies` vs the studies played); hidden on
  the last study.
- **Session record** (`useGameSession.saveRecord`, payload built by
  `gameLog.buildSessionRecordRequest`): the game's interaction log + session
  log are stored server-side (`POST /api/game/session-record`) after every
  committed study that another follows (Next / timeout) and, final, from
  `finishSession` (completed / terminated / finished_early) — only when
  `config.recordSession` (the 📼 Start-screen option, off by default; France
  2025 imposes it via `imposed.recordSession`), never before the first commit
  (`resultsRef` empty). One `session_id` (UUID) per Start,
  `version` counting the saves; fire-and-forget, the backend keeps the highest
  version. A solution feedback landing after the end re-saves the final one
  (`endingRef`). See `docs/features/game-mode-codabench.md` § Session records.
- **`GameHintsPanel.tsx`** is the beginner assistance (config-screen
  checkbox, default on): a collapsible in-play panel listing the 5 levers
  most used by all players on the current contingency
  (`GET /api/game/lever-stats`), tagged voltage level / branch /
  generation / load. Best-effort like the solution log — no data or no
  backend hides the panel. A lever is actionable: **single-click** locates &
  inspects it (fills the Inspect field, centers the NAD — resolving an
  injection / coupling switch to its home VL via `/api/element-voltage-levels`
  — and opens that substation's SLD), **double-click** simulates the mapped
  action (a catalogue branch disco/reco, an **injection** — redispatch /
  load-shedding / curtailment — run with the backend's default incremental
  delta via its dynamic-action id, or a coupling maneuver at the resolved VL;
  only PST / raw `gen_p:` / `load_p:` levers still degrade to inspect). The
  panel shows a per-lever **⏳ simulating… → ✓ simulated** transition and
  **blocks a redundant re-run** — "simulated" is read from the App-published
  `simulatedActionIds` snapshot set (so a lever also flips ✓ when its action
  arrives through the recommender's suggestions, and a failed run self-clears),
  with a local fallback for coupling maneuvers whose fresh id the snapshot
  can't match. The game side turns a lever signature into a workspace-agnostic
  `LeverInteraction` (`buildLeverInteraction` in `solutionLog.ts` — injection
  signatures map to the dynamic-action id) and routes it through the
  `gameBridge.registerLeverHandler` / `requestLeverInteraction` pair (awaitable,
  so the panel can drive the simulating→simulated transition); the App
  handler lives in the `useLeverInteraction` hook (single-click deferred so a
  double-click pre-empts it), so App.tsx still never imports game internals
  beyond the bridge/solutionLog helpers.
- **`presets.ts`** lists curated **solvable** fr225_400 contingencies; keep
  them winnable (the `scripts/game_mode/e2e_game_session.py` backend replay
  verifies `can_proceed=True`).

- **Several players on one server** (multi-player build, see "Deployment
  build" below): `GameSeatsLine` shows the seats left for the selected set
  under *Start session* (`api.getSeats`, null outside a multi-player build).
  `useGameSession` listens to `onSessionExpired`: a seat that ends mid-study
  reloads the current study with the time that was left
  (`loadStudyAt(index, resumeSeconds)`, also used by Retry after a failed
  reload) and sets `seatNotice`, which `GameShell` shows as `GameSeatNotice`
  until it is dismissed, the next study starts or the game is quit. The
  reload's `game_study_started` carries `reload_reason: 'session_expired'`.
  Reference: [`docs/features/multi-player-space.md`](../docs/features/multi-player-space.md).

When you touch the workspace, do NOT special-case game mode inside
components — route it through `gameBridge` so the bare app stays oblivious.
Full contract: [`docs/features/game-mode-codabench.md`](../docs/features/game-mode-codabench.md).

## Deployment build (same-origin SPA)

`api.ts` reads `API_BASE_URL = import.meta.env.VITE_API_BASE_URL ??
'http://127.0.0.1:8000'`. The `Dockerfile` builds with `VITE_API_BASE_URL=""`
(relative `/api/...`) and `VITE_GAME_MODE=1`, and the FastAPI backend serves
the built `dist/` same-origin (see `expert_backend/CLAUDE.md` → static SPA
mount). Local dev and the Vitest suite leave the env unset, so they keep
hitting the standalone backend at `:8000`. Don't hardcode the origin
anywhere — always go through `API_BASE_URL`.

The Space also builds with `VITE_MULTI_SESSION=1`: several players share it,
each with their own backend process behind the multi-player gateway
(`expert_backend/gateway`). `API_BASE_URL` then ends in `/s/<session id>`
(`utils/playerSession.ts`: a random UUID per page load, never stored, so a
duplicated tab gets its own seat), and `main.tsx` starts the seat's heartbeat
(every minute, paused after 15 minutes in the background) and its release
beacon on `pagehide`. Every request, the overflow-viewer iframe included,
already goes through `API_BASE_URL`, so nothing else knows about sessions.
`SERVER_FULL` (no seat left) reaches the player through the Game Mode
load-failure screen and its Retry button. The start screen shows the seats left
for the selected set (`game/GameSeatsLine.tsx`, `api.getSeats`, null outside a
multi-player build). A seat that ended (`410 SESSION_EXPIRED` on any request,
or a heartbeat answering `seated: false` after a seat) calls
`signalSessionExpired()` (once per seat, re-armed by the next `/api/config`).
`useGameSession` then reloads the current study with the time that was left,
clears the stale error toast and shows `GameSeatNotice`. The banner lives in the
game shell because every study load clears the workspace's info toasts.
Reference: [`docs/features/multi-player-space.md`](../docs/features/multi-player-space.md).

## Testing (Vitest + React Testing Library)

```bash
cd frontend
npm run test         # one-shot
npm run test:watch   # watch mode
```

- Tests live next to source files as `*.test.ts` / `*.test.tsx`.
- `src/test/setup.ts` registers `@testing-library/jest-dom` matchers.
- jsdom is the test environment (vite.config.ts).
- Heavy mocking: `vi.mock('../api')`, `vi.mock('../utils/svgUtils')`.
  No backend round-trips in component tests.
- App-level integration tests are split by domain:
  `App.contingency.test.tsx`, `App.session.test.tsx`,
  `App.settings.test.tsx`, `App.stateManagement.test.tsx`,
  `App.datalist.test.tsx`, `App.import.test.tsx`,
  `App.stateTables.test.tsx`.
- Pattern for new component tests: build `defaultProps`, override
  the fields under test, `render(<X {...props} />)`, query the DOM
  via `screen`, assert.

## Adding a new backend endpoint to the frontend

1. Add the axios method to `api.ts` (mirror the URL exactly).
2. Add response types to `types.ts` if they're new. The backend commits
   an `openapi.snapshot.json` that machine-checks the wire contract — keep
   `types.ts` consistent with it (generating `types.ts` from the snapshot
   is a tracked D2 follow-up in `docs/architecture/api-contract-machine-check.md`).
3. Call from the right hook (settings → `useSettings`, analysis →
   `useAnalysis`, diagrams → `useDiagrams`, session → `useSession`).
4. Handle errors through `utils/apiError.ts` — `apiErrorMessage(e, fallback)`
   for the human string, `hasErrorCode(e, 'CODE')` when you must branch on
   the specific failure (e.g. `ACTION_RESULT_UNAVAILABLE`). Do NOT re-read
   `e.response.data.detail` inline.
5. Wire any new state through to presentational components via
   typed props.
6. ~~Mirror the call in `standalone_interface.html`~~ — no longer
   required. The auto-generated `frontend/dist-standalone/standalone.html`
   inherits the new endpoint automatically after `npm run build:standalone`.

## Code style

- **Strict TypeScript**: `strict: true`, `noUnusedLocals`,
  `noUnusedParameters`, `noFallthroughCasesInSwitch`. `any` only
  with a comment explaining why.
- **Functional components + hooks**. No external state
  management library — context only when prop-drilling becomes
  unbearable.
- **Inline `style` objects** are the convention here (no CSS modules
  or utility-class framework). Match the surrounding component.
- **Design tokens** — use `colors` / `space` / `text` / `radius` from
  `src/styles/tokens.ts` for inline styles, and `var(--…)` from
  `src/styles/tokens.css` for stylesheet rules. For raw SVG attribute
  values (`element.setAttribute('fill', …)`), import the hex-valued
  `pinColors` / `pinColorsDimmed` / `pinColorsHighlighted` /
  `pinChrome` constants from `tokens.ts` — browsers don't reliably
  resolve `var(--…)` inside SVG presentation attributes, and a few
  unit tests assert on the resolved hex via `getAttribute('fill')`.
  Do not introduce hex literals anywhere outside the token files; the
  code-quality gate enforces zero. See
  `docs/proposals/ui-design-critique.md` recommendation #1.
- **Memoize at the right level**: `useCallback` for handlers passed
  as props, `useMemo` for derived data passed to large children.
  Don't memoize cheap inline objects on small leaf components.
- **No comments explaining what** — well-named identifiers do that.
  Comment WHY only when the answer is non-obvious (subtle race,
  pypowsybl quirk, performance trade-off, browser bug).
- **Lint**: `npm run lint` is `eslint .` against the flat config in
  `eslint.config.js`. Run before committing.

## Build & dev

```bash
cd frontend
npm install
npm run dev      # Vite dev server with HMR (default port 5173)
npm run build    # tsc -b + vite build → dist/
npm run preview  # Preview the production build
```

`api.ts` hardcodes `http://127.0.0.1:8000` — start
`uvicorn expert_backend.main:app --port 8000` first.

## File-size rule of thumb

If a component crosses ~600 lines, look for an extractable concern:
a sub-component, a hook, or a helper in `utils/`. `App.tsx` is the
single intentional exception — it's a state orchestration hub by
design, but even it should not grow large inline JSX blocks.

## Standalone bundle (auto-generated)

The single-file HTML distribution is now auto-generated from this
React source tree by `npm run build:standalone` in `frontend/` (see
`frontend/vite.config.standalone.ts`). Output:
`frontend/dist-standalone/standalone.html` — a ~1 MB single file
with React + CSS inlined, favicon inlined as a data URI, no
external network dependencies. This artifact replaces the former
hand-maintained `standalone_interface.html` (renamed to
`standalone_interface_legacy.html` at the project root, committed
as a frozen snapshot of its last version — do NOT edit further).

Consequence for day-to-day dev: **no manual mirroring is required**
when you add a component, setting, endpoint, or gesture. Land the
change in `frontend/src/`, run the tests, and the standalone
inherits it on the next build.

## Parity audit

The working record of the standalone-vs-React parity effort —
feature inventory, mirror-status table, Layer 1–4 conformity
findings, gap-priority list, regression-guard matrix and deltas
— lives in [`frontend/PARITY_AUDIT.md`](./PARITY_AUDIT.md) (split
out of the root `CLAUDE.md` on 2026-04-20). Regenerate the
machine-authored tables with:

```bash
python scripts/check_standalone_parity.py --emit-markdown
python scripts/check_session_fidelity.py --json
python scripts/check_gesture_sequence.py --json
python scripts/check_invariants.py --json
```

All four scripts accept `COSTUDY4GRID_STANDALONE_PATH=<path>` to
re-target any artifact, and default to `dist-standalone/standalone.html`
with a fallback to the legacy file when the auto-gen is not built.

## How to make a UI change today

1. Edit the React source in `src/` — components, hooks, styles.
2. Run `npm run test` — the Vitest suite covers session
   save/reload, SLD highlights, action card re-simulation,
   settings logging, datalist clamping, and ~930 other specs.
3. Run `npm run build:standalone` — produces the single-file
   `dist-standalone/standalone.html` artifact. This is what ships
   as the standalone distribution.
4. Optionally run the parity scripts in `scripts/` if the change
   touches an interaction gesture, a settings field, an API
   endpoint, or a session-JSON field — those are the four
   contract surfaces each layer guards.

## App.tsx refactor history

Running record of the App.tsx size-reduction effort. `App.tsx` was
1575 lines after PR #108 (svg-dom-recycling); the list below tracks
what has been extracted and what remains deferred.

### Landed (2026-04-22)

| Extraction | Target | Lines out of App.tsx |
|---|---|---|
| Sticky contingency/N-1 summary strip | `components/SidebarSummary.tsx` | ~90 |
| Sidebar layout shell (summary + contingency selector + children slot) | `components/AppSidebar.tsx` | ~160 |
| Error / info floating toasts | `components/StatusToasts.tsx` (later superseded by `NotificationHost.tsx`, D5) | ~25 |
| N-1 diagram fetch effect (svgPatch fast-path + `/api/contingency-diagram` fallback + contingency-change confirm routing) | `hooks/useContingencyFetch.ts` | ~120 |
| `applyHighlightsForTab` + driving effect + per-tab `detachedViewModes` state + `viewModeForTab` / `handleViewModeChangeForTab` | `hooks/useDiagramHighlights.ts` | ~155 |

Net: **1575 → ~1150 lines** at PR #109. App.tsx remains the state
orchestration hub (wires hooks together, routes cross-hook handlers)
— the extractions removed only pure presentational JSX and two
self-contained effect pipelines. Subsequent 0.7.0 work
(`useOverflowIframe`, the `cs4g:overflow-*` postMessage envelope
wiring, design-token migration glue, and the action-pin overflow
handlers) brought App.tsx back up to ~1400 lines; it remains exempt
from the component-size ceiling and is still the state-orchestration
hub. In December 2026 the sidebar's notices moved out in turn
(`hooks/useSidebarNotices.tsx`, ~150 lines).

### Deferred

These were scoped and rejected for the same PR. Land them as
follow-ups when the boundary stabilises — each is a bigger
architectural bet than Option 1+2 was.

- **Option 3 — orchestrator hooks for settings & session.** Absorb
  `confirmDialog`, `applySettingsImmediate`, `handleLoadConfig`,
  `handleApplySettingsClick`, `handleLoadStudyClick`,
  `requestNetworkPathChange`, `handleConfirmDialog` into a
  `useSettingsOrchestration` hook (~220 lines); move `saveParams`,
  `wrappedSaveResults`, `restoreContext`, `wrappedRestoreSession` into
  a `useSaveLoadSession` hook (~80 lines); move
  `clearContingencyState` / `resetForAnalysisRun` / `resetAllState`
  into a `useStateReset` hook (~95 lines). **Saves** another ~400
  lines. **Tradeoff:** each new hook has 8–12 cross-hook dependencies
  (`settings`, `diagrams`, `analysis`, `actionsHook`, `session`), so
  orchestration logic moves but doesn't disappear — watch for the
  parameter-threading cost crossing the readability break-even.
- **Option 4 — AppContext provider.** Convert `App.tsx` into a thin
  `<AppProvider>{…sidebar + panel…}</AppProvider>` shell; children
  consume context directly instead of receiving 20+ props. **Saves**
  the prop-drilling in `<VisualizationPanel>` / `<ActionFeed>` /
  `<Header>`. **Tradeoff:** re-render surface area grows (any
  provider-state change re-renders every consumer unless selectors
  are added); explicitly flagged as "context only when prop-drilling
  becomes unbearable" in the Code-style section. Not recommended as
  the next step.
- ~~**`handleSimulateUnsimulatedAction` NDJSON parser (~90 lines).**~~
  ✅ **Done (D5.1, 2026-07)** — all five reader-loop copies now consume
  the shared `utils/ndjsonStream.ts` generator; see
  [`docs/architecture/notifications-and-streaming.md`](../docs/architecture/notifications-and-streaming.md).

### ESLint exceptions

The reattach-prune effect in `useDiagramHighlights.ts` (drops a
reattached tab's detached view-mode / flow-metric entry) used to need
an `eslint-disable-next-line react-hooks/set-state-in-effect`. Since
both maps go through a shared `prune()` helper whose stale check guards
each `setState`, the rule no longer fires and the suppression is gone.

No manual mirror in any separate HTML file. The React source is
the single source of truth.
