// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study. 

export interface ConfigRequest {
    network_path: string;
    action_file_path: string;
    min_line_reconnections: number;
    min_close_coupling: number;
    min_open_coupling: number;
    min_line_disconnections: number;
    min_pst?: number;
    min_load_shedding?: number;
    min_renewable_curtailment_actions?: number;
    min_redispatch?: number;
    allowed_action_types?: string[];
    n_prioritized_actions: number;
    lines_monitoring_path?: string;
    monitoring_factor: number;
    pre_existing_overload_threshold?: number;
    ignore_reconnections?: boolean;
    pypowsybl_fast_mode?: boolean;
    layout_path?: string;
    // Pluggable recommender selection. ``model`` is the registry key
    // (e.g. "expert", "random", "random_overflow" or a third-party
    // plugin name); ``compute_overflow_graph`` toggles the (expensive)
    // step-2 graph build for models that don't strictly require it.
    model?: string;
    compute_overflow_graph?: boolean;
}

export interface AnalysisRequest {
    /**
     * Ordered list of element IDs to disconnect simultaneously. A
     * single-item list is the legacy N-1 case; longer lists drive
     * N-K (multi-element) contingency studies.
     */
    disconnected_elements: string[];
}

export interface ActionTopology {
    lines_ex_bus: Record<string, number>;
    lines_or_bus: Record<string, number>;
    gens_bus: Record<string, number>;
    loads_bus: Record<string, number>;
    pst_tap?: Record<string, number>;
    substations?: Record<string, unknown>;
    switches?: Record<string, unknown>;
    loads_p?: Record<string, number>;
    gens_p?: Record<string, number>;
    // Backend-supplied VoltageLevelId hint surfaced from the
    // dict_action entry for pypowsybl switch-based / coupling
    // actions. Highest-priority signal for the Action Overview pin
    // anchor and the ActionCard VL chip.
    voltage_level_id?: string;
}

export interface LoadSheddingDetail {
    load_name: string;
    voltage_level_id: string | null;
    shedded_mw: number;
}
export interface CurtailmentDetail {
    gen_name: string;
    voltage_level_id: string | null;
    curtailed_mw: number;
}
export interface PstDetail {
    pst_name: string;
    tap_position: number;
    low_tap: number | null;
    high_tap: number | null;
    /** The N-state tap before the action (absent when the backend could not
     *  read it, and on sessions saved before it was sent). */
    tap_start?: number | null;
}
export interface RedispatchDetail {
    gen_name: string;
    voltage_level_id: string | null;
    // Signed MW change applied to the generator: > 0 raises production,
    // < 0 lowers it.
    delta_mw: number;
    // Resulting production magnitude (MW) after the redispatch.
    target_mw: number;
    direction: 'up' | 'down';
    // Current production (MW) before the redispatch.
    current_mw?: number;
    // Maximum further raise / lower (MW) bounded by the generator's
    // [min_p, max_p] active-power limits. Null when unknown.
    max_raise_mw?: number | null;
    max_lower_mw?: number | null;
}

/** A line's loading in N-1 and after the action, on `max_rho`'s scale; `null` where unknown. */
export interface LoadingChange { line: string; rho_before: number | null; rho_after: number | null }

/** See {@link ActionDetail.loading_evolution}. */
export interface LoadingEvolution {
    /** The action's most loaded line (`max_rho_line`), with its N-1 loading. */
    max_line: LoadingChange | null;
    /** The largest rise among the monitored lines the action leaves at or above 80 %. */
    most_increased: LoadingChange | null;
    /** The largest drop among the monitored lines at or above 80 % in N-1, still in service after. */
    most_decreased: LoadingChange | null;
    /** Every N-1 overload, those left out of the analysis too (absent: read `rho_before` / `rho_after`). */
    constraints?: LoadingChange[];
    /** Each line of `lines_overloaded_after`, with its N-1 loading too: the new constraints. */
    overloads_after?: LoadingChange[];
}

export interface ActionDetail {
    description_unitaire: string;
    rho_before: number[] | null;
    rho_after: number[] | null;
    max_rho: number | null;
    max_rho_line: string;
    is_rho_reduction: boolean;
    estimated_max_rho?: number | null;
    estimated_max_rho_line?: string;
    is_manual?: boolean;
    is_estimated?: boolean;
    is_islanded?: boolean;
    n_components?: number;
    disconnected_mw?: number;
    non_convergence?: string | null;
    action_topology?: ActionTopology;
    lines_overloaded_after?: string[];
    /**
     * Loading (per-unit, on `max_rho`'s scale) after the action of each line of
     * `lines_overloaded_after`, same order; `null` where unknown. `rho_after`
     * only covers the contingency's own overloads — this gives the rate of a
     * line the action newly overloads too (the action card's overload count
     * lists them). Absent from actions saved before it existed.
     */
    lines_overloaded_after_rho?: (number | null)[];
    /**
     * Monitored lines already overloaded in the N base case that this action did
     * not influence and that stay overloaded after it — pre-existing constraints
     * the contingency didn't cause and a remedial action can't be expected to
     * clear. Surfaced so the UI can explain a line staying red the player can't act on.
     */
    persistent_n_overloads?: string[];
    /**
     * ``{line_name: live_end_reactive_mvar}`` for still-"overloaded" lines the
     * action leaves open at ONE end with a loading above ~1 %. Such a line is
     * out of service for active power (the SLD / NAD show p = 0) but its
     * capacitance draws reactive charging current from the live end, so its
     * current-based loading stays non-zero (the reported ~33 %). The ActionCard
     * annotates the loading with the reactive amount so it reads as charging
     * current, not a residual overload. Backend: ``half_open_branch_reactive_from_obs``.
     */
    half_open_overloads?: Record<string, number>;
    /** The loadings N-1 → after the action (backend ``compute_loading_evolution``): the viewing
     *  card's figures. Absent from older actions, `null` when the observations were unreadable. */
    loading_evolution?: LoadingEvolution | null;
    /**
     * The branches (lines, 2-winding transformers) the action connected or
     * disconnected at either end, compared with the N-1 state. A breaker opened
     * in the SLD reaches the action as a switch — this names the line it cut, so
     * the action tab highlights it. Backend: ``switched_branches_from_obs``.
     */
    switched_branches?: string[];
    load_shedding_details?: LoadSheddingDetail[];
    curtailment_details?: CurtailmentDetail[];
    redispatch_details?: RedispatchDetail[];
    pst_details?: PstDetail[];
    /**
     * Provenance of the action card — distinct from `is_manual`, which
     * is an overloaded UI-state flag (it's also stamped `true` when the
     * operator stars a recommender suggestion). `origin` records where
     * the action *came from* and never changes after creation:
     *   - `"user"`      — the operator simulated it themselves (manual
     *                     search dropdown, "Make a first guess").
     *   - `<model id>`  — produced / scored by a recommender model
     *                     (e.g. `"expert"`, `"random_overflow"`); this
     *                     is the `active_model` echoed by the step-2
     *                     `result` event, and also covers an
     *                     unsimulated pin the operator materialised
     *                     (it was scored by that model).
     * Optional for backward compat: legacy sessions that predate the
     * field get an `origin` derived from their saved status flags on
     * reload (see `useSession.handleRestoreSession`).
     */
    origin?: string;
}

export interface CombinedAction {
    action1_id: string;
    action2_id: string;
    betas: number[];
    p_or_combined: number[];
    max_rho: number;
    max_rho_line: string;
    is_rho_reduction: boolean;
    description: string;
    rho_after: number[];
    rho_before: number[];
    is_islanded?: boolean;
    disconnected_mw?: number;
    estimated_max_rho?: number | null;
    estimated_max_rho_line?: string;
    target_max_rho?: number | null;
    target_max_rho_line?: string;
    error?: string;
}

export interface AnalysisResult {
    pdf_path: string | null;
    pdf_url: string | null;
    actions: Record<string, ActionDetail>;
    action_scores?: Record<string, { scores: Record<string, number>; mw_start?: Record<string, number | null>; tap_start?: Record<string, { pst_name: string; tap: number; low_tap: number | null; high_tap: number | null } | null> }>;
    lines_overloaded: string[];
    combined_actions?: Record<string, CombinedAction>;
    message: string;
    dc_fallback: boolean;
    lines_we_care_about?: string[];
    computed_pairs?: Record<string, unknown>;
    // Identifier of the recommender model that produced the
    // suggestions in this result (e.g. "expert", "random",
    // "random_overflow", or a third-party plugin name). Echoed by
    // the backend in every `result` SSE event from
    // `/api/run-analysis-step2`; persisted in the saved session so
    // a reload shows which model was active for the run.
    active_model?: string;
    // Whether the step-2 overflow-graph build actually ran for this
    // analysis. True when the chosen model declares
    // `requires_overflow_graph=true` OR the operator opted in via
    // the Compute Overflow Graph toggle.
    compute_overflow_graph?: boolean;
    // Per-stage execution times (seconds), reported by the backend.
    // `overflow_graph_time` is null when the active model does not
    // consume the overflow graph (no time was spent building it); it is
    // 0.0 on a cached re-run, so a model swap can be distinguished from
    // a fresh run. Used by the ActionFeed reminder and the iframe's
    // header to show the operator how long each stage took.
    overflow_graph_time?: number | null;
    action_prediction_time?: number;
    assessment_time?: number;
    // Step 1 (contingency simulation + overload detection) ran in a
    // separate HTTP call before step 2. The backend echoes its
    // wall-clock here so the breakdown can show the full pipeline.
    step1_time?: number | null;
    // Co-Study4Grid post-processing after assessment (action enrichment
    // + combined-pair target_max_rho augmentation + MW-start scoring).
    enrichment_time?: number;
    // Frontend wall-clock from the "Analyze & Suggest" click until the
    // result event arrives ("Display N prioritized actions" appears).
    // Captures backend stages + network round-trip + NDJSON streaming
    // overhead. Difference vs. the sum of the per-stage timings above
    // is the "transit" overhead.
    wall_clock_time?: number;
    // Present only when the contingency islands a radial ("antenne")
    // pocket: the overflow graph is a synthetic downstream graph of the
    // disconnected zone and recommendations are injection-only (load
    // shedding / curtailment / redispatch). Null/absent otherwise.
    antenna_meta?: AntennaMeta | null;
}

// Describes the disconnected radial pocket of an islanded-contingency
// ("antenne") analysis. Mirrors the recommender's antenna_meta dict.
export interface AntennaMeta {
    constraint_line_name: string;
    root_sub_name: string;
    antenna_sub_names: string[];
    n_subs: number;
    total_prod_mw: number;
    total_load_mw: number;
    net_mw: number;
    // "producer" (net export → curtailment / redispatch-down) or
    // "consumer" (net import → load shedding / redispatch-up).
    direction: 'producer' | 'consumer';
}

export interface BranchResponse {
    branches: string[];
    /** Optional mapping from element ID to human-readable display name. */
    name_map?: Record<string, string>;
}

/**
 * Mapping from element/VL ID to a human-readable display name.
 * Used throughout the UI to show real substation/circuit names.
 */
export type NameMap = Record<string, string>;

export interface DiagramData {
    svg: string | SVGSVGElement;
    metadata: unknown;
    lf_converged?: boolean;
    lf_status?: string;
    action_id?: string;
    flow_deltas?: Record<string, FlowDelta>;
    reactive_flow_deltas?: Record<string, FlowDelta>;
    asset_deltas?: Record<string, AssetDelta>;
    originalViewBox?: ViewBox | null;
    lines_overloaded?: string[];
    lines_overloaded_rho?: number[];
    /** N-1 diagrams: each overload's loading in N (before the contingency),
     *  parallel to `lines_overloaded`; null where unknown. */
    lines_overloaded_rho_before?: (number | null)[];
    /** Loading of each end of every branch with a permanent current limit,
     *  in % of that end's limit — the Loading view. */
    branch_loading?: Record<string, BranchLoading>;
    /** Loading change vs the reference state (N for N-1, N-1 for an
     *  action), in percentage points — the Loading view in Impacts mode. */
    loading_deltas?: Record<string, FlowDelta>;
}

/** Loading of a branch's two ends, in % of each end's permanent limit;
 *  null for an end without one (a transformer's unlimited side). */
export type BranchLoading = [number | null, number | null];

/** The readable flow labels over the NAD tabs (components/BranchLabelLayer.tsx). */
export interface BranchLabelControls {
    /** Each NAD tab's metadata index. */
    metaIndexes: Partial<Record<TabId, MetadataIndex | null>>;
    /** The value labels on the branches; off for a lighter reading (colours and hover stay). */
    showValues: boolean;
    onToggleValues: (show: boolean) => void;
    /** The kV filter's test (utils/voltageFilter.ts): the branches it hides carry no label and no hover. Null while it hides nothing. */
    voltageFilter?: ((vlId: string) => boolean) | null;
    /** Voltage level → nominal voltage (kV): the rank of the voltage-level names (components/VlLabelLayer.tsx). */
    nominalVoltages?: Readonly<Record<string, number>>;
}

/** Flows (absolute state) or Impacts (change vs the reference state). */
export type ViewMode = 'network' | 'delta';
/** What the branch labels and colours measure: active power or loading rate. */
export type FlowMetric = 'p' | 'loading';

export interface FlowDelta {
    delta: number;
    category: 'positive' | 'negative' | 'grey';
    flip_arrow?: boolean;
}

export interface AssetDelta {
    delta_p: number;
    delta_q: number;
    category: 'positive' | 'negative' | 'grey';
    category_p?: 'positive' | 'negative' | 'grey';
    category_q?: 'positive' | 'negative' | 'grey';
}

export interface ViewBox {
    x: number;
    y: number;
    w: number;
    h: number;
}

export interface NodeMeta {
    equipmentId: string;
    svgId: string;
    x: number;
    y: number;
    legendSvgId?: string;
    legendEdgeSvgId?: string;
    [key: string]: unknown;
}

export interface EdgeInfoMeta {
    svgId: string;
    infoType?: string;
    direction?: string;
    externalLabel?: string;
}

export interface EdgeMeta {
    equipmentId: string;
    svgId: string;
    node1: string;
    node2: string;
    edgeInfo1?: EdgeInfoMeta;
    edgeInfo2?: EdgeInfoMeta;
    [key: string]: unknown;
}

export interface MetadataIndex {
    nodesByEquipmentId: Map<string, NodeMeta>;
    nodesBySvgId: Map<string, NodeMeta>;
    edgesByEquipmentId: Map<string, EdgeMeta>;
    edgesByNode: Map<string, EdgeMeta[]>;
    /** VL text-label (name box) svgId → its VL NodeMeta, so the label box can
     *  be interactive (open the SLD) exactly like the VL disk. Optional because
     *  the many hand-built MetadataIndex test fixtures omit it. */
    textNodesBySvgId?: Map<string, NodeMeta>;
}

export interface DiagramPatch {
    patchable: boolean;
    reason?: string;
    contingency_id?: string;
    action_id?: string;
    lf_converged: boolean;
    lf_status: string;
    non_convergence?: string | null;
    disconnected_edges?: string[];
    absolute_flows?: {
        p1: Record<string, number>;
        p2: Record<string, number>;
        q1: Record<string, number>;
        q2: Record<string, number>;
        vl1: Record<string, string>;
        vl2: Record<string, string>;
    };
    lines_overloaded?: string[];
    lines_overloaded_rho?: number[];
    lines_overloaded_rho_before?: (number | null)[];
    flow_deltas?: Record<string, FlowDelta>;
    reactive_flow_deltas?: Record<string, FlowDelta>;
    asset_deltas?: Record<string, AssetDelta>;
    branch_loading?: Record<string, BranchLoading>;
    loading_deltas?: Record<string, FlowDelta>;
    vl_subtrees?: Record<string, {
        node_svg: string;
        node_sub_svg_id: string;
        edge_fragments?: Record<string, { svg: string; sub_svg_id: string }>;
    }>;
    meta?: {
        base_state?: 'N' | 'contingency';
        elapsed_ms?: number;
    };
}

export type TabId = 'context' | 'n' | 'contingency' | 'action' | 'overflow';

// ===== Overflow graph (Geo view over the N-1 NAD) =====

/** A node of the overflow graph: a voltage level (GET /api/overflow-graph). */
export interface OverflowGraphNode {
    id: string;
    /** Display name (the app's rule), else the recommender's label. */
    name: string;
    prod_or_load: 'prod' | 'load' | null;
    /** Production − consumption, MW. */
    value: number | null;
    on_constrained_path: boolean;
    in_red_loop: boolean;
    in_evacuation_antenna: boolean;
    is_hub: boolean;
}

/** An edge of the overflow graph: a line, oriented along the flow, with its report. */
export interface OverflowGraphEdge {
    id: string;
    source: string;
    target: string;
    /** The branch id the NAD draws. */
    line: string | null;
    /** Flow redispatched on the line, MW (signed). */
    report: number | null;
    /** The recommender's colour: coral (+), blue (−), dimgray (null), black (overload), darkgoldenrod (antenna). */
    color: string | null;
    /** dashed (reconnectable), dotted (non-reconnectable), tapered (swapped flow). */
    style: string | null;
    loading_before: number | null;
    loading_after: number | null;
    /** On a line of a null-flow path: the open lines whose reconnection makes it a loop (alphaDeesp ≥ 0.3.6). */
    reconnection_loops?: string[];
    on_constrained_path: boolean;
    in_red_loop: boolean;
    in_evacuation_antenna: boolean;
    is_overload: boolean;
    is_monitored: boolean;
    is_extra_cut: boolean;
}

/** One of the recommender viewer's layers, with its members. */
export interface OverflowGraphLayer {
    key: string;
    label: string;
    section: string | null;
    swatch: string | null;
    nodes: string[];
    edges: string[];
}

export interface OverflowGraph {
    nodes: OverflowGraphNode[];
    edges: OverflowGraphEdge[];
    layers: OverflowGraphLayer[];
}

// ===== Context tab (Carte-Front situation map) =====
// Payload of GET /api/context-map — see expert_backend/services/context_map.
// Every position is already projected into the drawing frame (SVG user
// space, y downward); `bounds` is the [x, y, w, h] the map opens on.

/** Generation types, in pie order (Carte-Front `FILIERE_COLORS`). */
export type ContextFiliere =
    | 'nuclear' | 'gas' | 'coal' | 'oil' | 'hydro' | 'wind' | 'solar'
    | 'biomass' | 'storage' | 'other';

export interface ContextMapZone {
    id: string;
    label: string;
    /** `region` (inside home), `neighbor` (badge around it) or `country`. */
    kind: 'region' | 'neighbor' | 'country';
    country: string;
    production: Partial<Record<ContextFiliere, number>>;
    production_total: number;
    consumption: number;
    /** Net export over the drawn transfers (MW, + = exports). */
    net_export: number;
    label_side: 'below' | 'above' | 'left' | 'right';
    placed: boolean;
    x?: number;
    y?: number;
    /** Neighbour badge position, when Carte-Front anchors that country. */
    badge?: [number, number];
}

export interface ContextMapFlow {
    from: string;
    to: string;
    mw: number;
    circuits: number;
    kind: 'inter_zone' | 'border';
    /** Arc curvature (matplotlib `arc3` rad). */
    rad: number;
    label: [number, number];
    /** Border flows only, from the home country's point of view. */
    direction?: 'import' | 'export';
}

export interface ContextMapCountry {
    iso: string;
    name: string;
    /** Country with zones in the network (drawn in the light home fill). */
    active: boolean;
    rings: [number, number][][];
}

/** A nuclear unit (Carte-Front's nuclear layer): one dot on its plant's ring. */
export interface ContextMapNuclearUnit {
    id: string;
    /** Display name (a matched plant's unit, e.g. "Gravelines 3"); else the id is shown. */
    name?: string | null;
    /** Id of its plant in `plants`. */
    plant: string;
    x: number;
    y: number;
    running: boolean;
    /** Output (MW, 0 when stopped) and its share of `pmax`, 0–1. */
    p: number;
    pmax: number | null;
    level: number;
}

export interface ContextMapNuclearPlant {
    id: string;
    name: string;
    x: number;
    y: number;
    /** Outline radius, in the frame's units. */
    r: number;
    units: number;
    running: number;
    production: number;
    capacity: number;
    /**
     * Matched from a plant database onto an untyped network
     * (`plant_source`): real units and capacity, output ESTIMATED as its
     * share of its zone's production.
     */
    matched?: boolean;
}

/** How the capacity of a production site was identified (see `ContextMapSite`). */
export type ContextCapacitySource = 'pmax' | 'database' | 'output';

/**
 * A production site of any type but nuclear (`GET /api/context-map/sites`):
 * the generators of one type in one substation, drawn as the nuclear plants
 * are — a ring of unit dots in an outline — the outline a pastel of the colour
 * of its type. Same shape as a nuclear plant, plus its type and where its
 * capacity comes from.
 */
export interface ContextMapSite extends ContextMapNuclearPlant {
    filiere: ContextFiliere;
    /**
     * `pmax`: the sum of its units' Pmax; `database`: the plant database's
     * installed capacity (an untyped, synthetic network); `output`: Pmax
     * missing for at least one unit — the capacity is AT LEAST what they
     * produce now.
     */
    capacity_source: ContextCapacitySource;
}

/** The production sites of a capacity threshold, as the backend draws them. */
export interface ContextMapSites {
    /** The threshold (MW) these sites reach. */
    min_mw: number;
    /** How many sites reach it — more than `plants` when the drawing is bounded. */
    total: number;
    capture_id?: number;
    plants: ContextMapSite[];
    units: ContextMapNuclearUnit[];
}

/** The extra-high-voltage classes the network layers are drawn in. */
export type ContextVoltage = '400 kV' | '225 kV';

/**
 * A consigned circuit (Carte-Front's rule: no current at either end and
 * isolated at both substations): drawn between its two ends, a transformer —
 * whose ends coincide — as a point.
 */
export interface ContextMapConsignation {
    id: string;
    name: string;
    voltage: ContextVoltage;
    kind: 'line' | 'transformer';
    points: [[number, number], [number, number]];
    /** The names of the two voltage levels it joins. */
    vls: [string, string];
}

/** GET /api/context-map/network — Carte-Front's *liseré*: segments `[x1, y1, x2, y2]` per voltage. */
export interface ContextMapNetwork {
    capture_id?: number;
    segments: Partial<Record<ContextVoltage, [number, number, number, number][]>>;
}

export interface ContextMapData {
    /** A network that meets the map's prerequisite (see `ContextMapUnavailable`). */
    available?: true;
    mesh: 'region' | 'country';
    home: string | null;
    frame: 'geo';
    bounds: [number, number, number, number];
    georef: 'substation_position' | 'op4grid_plan' | 'layout' | null;
    flows_available: boolean;
    case_date?: string | null;
    /** Stamp of the network capture this map was built from. */
    capture_id?: number;
    basemap: ContextMapCountry[];
    country_labels: { text: string; x: number; y: number }[];
    zones: ContextMapZone[];
    flows: ContextMapFlow[];
    nuclear?: { plants: ContextMapNuclearPlant[]; units: ContextMapNuclearUnit[] };
    /** The circuits the situation takes out: those the map can place, and how many it holds. */
    consignations?: { items: ContextMapConsignation[]; total: number };
    /**
     * The plant database the network's untyped generators were typed from
     * (`power_plants.json` beside the network) — credited on the map.
     */
    plant_source?: { name: string; url: string; licence: string } | null;
    /**
     * The real hour a rebuilt PyPSA-EUR situation reproduces
     * (`situation.json` beside the network): its dispatch — the observed
     * one, or a PyPSA optimal dispatch — and the data it was built from.
     */
    situation?: {
        at_utc: string;
        dispatch: 'observed' | 'opf' | string;
        /** `licence` null where the source states none (ENTSO-E's unit outputs). */
        sources: { name: string; url: string; licence: string | null }[];
    } | null;
    totals: { production: number; consumption: number; net_export: number | null };
}

/**
 * GET /api/context-map for a network without a situation map: it must place
 * at least two zones on the ground — substations tagged with their country
 * (a grid spanning countries) or, in France, with their RTE region
 * (`regionCvg`). The frontend then shows no Context tab.
 */
export interface ContextMapUnavailable {
    available: false;
    /** The prerequisite the network misses, in words. */
    unavailable_reason: string;
    mesh?: 'region' | 'country';
    case_date?: string | null;
    capture_id?: number;
}

/** A studied element drawn on the Context map, with its role in the study. */
export interface ContextMapHighlight {
    element: ContextMapElement;
    role: 'contingency' | 'overload';
    /** Loading (ρ, 1 = 100 %) when known. */
    rho?: number;
    /** Overloads: the loading before the contingency (N state), when known. */
    rhoBefore?: number;
}

/** POST /api/context-map/elements — where a studied element sits. */
export interface ContextMapElement {
    id: string;
    name: string;
    kind: 'branch' | 'injection';
    zones: (string | null)[];
    /** Voltage-level positions; null when the map is not georeferenced. */
    points: [number, number][] | null;
    /** Positions of the zones it touches (fallback drawing). */
    zone_points: ([number, number] | null)[];
}

export interface SettingsBackup {
    networkPath?: string;
    actionPath?: string;
    outputFolderPath?: string;
    minLineReconnections: number;
    minCloseCoupling: number;
    minOpenCoupling: number;
    minLineDisconnections: number;
    minLoadShedding: number;
    minRenewableCurtailmentActions: number;
    minRedispatch: number;
    allowedActionTypes: string[];
    nPrioritizedActions: number;
    nInitialSuggestions?: number;
    requireFirstGuess?: boolean;
    showPinsOnContingency?: boolean;
    sldInDetachedWindow?: boolean;
    tablesBesideApp?: boolean;
    contextSiteMinMw?: number;
    linesMonitoringPath: string;
    monitoringFactor: number;
    preExistingOverloadThreshold: number;
    ignoreReconnections?: boolean;
    pypowsyblFastMode?: boolean;
    layoutPath?: string;
}

export interface RecommenderDisplayConfig {
    minLineReconnections: number;
    minCloseCoupling: number;
    minOpenCoupling: number;
    minLineDisconnections: number;
    minPst: number;
    minLoadShedding: number;
    minRenewableCurtailmentActions: number;
    minRedispatch: number;
    nPrioritizedActions: number;
    ignoreReconnections: boolean;
}

export interface AvailableAction {
    id: string;
    description: string;
    type?: string;
}

export type SldTab = 'n' | 'contingency' | 'action';

export interface SldFeederNode {
    id: string;
    equipmentId: string;
    componentType?: string;
    direction?: string;
    /** A branch end's side (`ONE` / `TWO`) on its feeder infos (the P / Q arrows). */
    side?: string;
}

/**
 * Baseline descriptor for one editable active-power injection (a load or
 * generator) on the displayed SLD. Drives the interactive injection-edit
 * bubble in ``useSldTopologyEdit`` / ``SldInjectionPopover``: the operator
 * retunes ``p`` and the user-built action sends back the absolute setpoint
 * as ``{loads_p|gens_p: {id: MW}}``. Backend populates this on every SLD
 * endpoint via ``extract_vl_injections``.
 */
export interface VlInjection {
    kind: 'generator' | 'load';
    /** Current active-power setpoint (MW): ``target_p`` (gen) / ``p0`` (load). */
    p: number | null;
    /** Generator active-power capability bounds (MW); absent for loads. */
    min_p?: number | null;
    max_p?: number | null;
    /** Generator energy source (e.g. ``WIND`` / ``NUCLEAR``); absent for loads. */
    energy_source?: string;
}

/**
 * Identity + display label for one branch feeder on the displayed SLD.
 * Backend populates this on every SLD endpoint via ``build_feeder_labels``.
 *
 * ``label`` is the **name of the voltage level at the OTHER end** of the
 * branch (+ a parallel-circuit index when several branches of this VL reach
 * the same far-end VL) — far more interpretable than pypowsybl's default raw
 * IIDM branch id. ``name`` carries the branch's friendly / operator name
 * (e.g. ``MARSIL61PRAGN``) so an overloaded line reported by friendly name
 * can be mapped back to its IIDM-id-keyed SLD cell for the overload halo.
 */
export interface FeederLabel {
    /** Branch friendly (operator / grid2op) name; ``null`` when none. */
    name: string | null;
    /** Voltage-level id at the far end of the branch; ``null`` when unknown. */
    other_vl: string | null;
    /** Display label (far-end VL name + index for a branch, the display name
     *  of a generator / load / busbar); ``null`` → keep the default id. */
    label: string | null;
    /** What the label names — a busbar label is never wrapped. */
    kind?: 'branch' | 'generator' | 'load' | 'busbar' | null;
}

export interface VlOverlay {
    vlName: string;
    actionId: string | null;
    svg: string | null;
    sldMetadata: string | null;
    loading: boolean;
    error: string | null;
    tab: SldTab;
    /**
     * The detached tab whose window shows the SLD — the one it was opened
     * from (see `useSldOverlay`). Absent / null: the main window.
     */
    hostTab?: TabId | null;
    flow_deltas?: Record<string, FlowDelta>;
    reactive_flow_deltas?: Record<string, FlowDelta>;
    asset_deltas?: Record<string, AssetDelta>;
    changed_switches?: Record<string, { from_open: boolean; to_open: boolean }>;
    /**
     * Branch feeder identities + relabel targets for the displayed VL, keyed
     * by IIDM equipment id. Drives the feeder relabelling (other-end VL name)
     * and the friendly-name → IIDM-id resolution that lets the overload halo
     * land on the right cell. Backend populates via ``build_feeder_labels``.
     */
    feeder_labels?: Record<string, FeederLabel>;
    /**
     * Baseline switch states for the displayed VL (``{switch_id:
     * is_open}``). Drives the interactive SLD-edit feature in
     * ``useSldTopologyEdit``: only switches present in this map are
     * editable, and a toggle is computed as ``user_state !== baseline``.
     * Backend populates this on every SLD endpoint via
     * ``extract_vl_switch_states``.
     */
    switch_states?: Record<string, boolean>;
    /**
     * Baseline active-power injections (loads + generators) for the
     * displayed VL, keyed by equipment id. Drives the interactive
     * injection-edit bubble: only equipment present here is editable, and
     * a staged change is computed as ``user_setpoint !== baseline.p``.
     * Backend populates this on every SLD endpoint via
     * ``extract_vl_injections``.
     */
    injections?: Record<string, VlInjection>;
    /**
     * Switch display names for the displayed VL (``disjoncteur
     * ATTAQL61MANDA``) — the maneuver list reads them; the action the
     * operator builds is described with the same names (backend
     * ``switch_names``).
     */
    switch_labels?: Record<string, string>;
    /**
     * The Loading view of the SLD: the loading of the displayed VL's branches
     * in this state, per end (``[end1 %, end2 %]``, as on the NAD), and on
     * N-1 / action their change vs N / vs N-1 (categorised grid-wide, as on
     * the NAD).
     */
    branch_loading?: Record<string, BranchLoading>;
    loading_deltas?: Record<string, FlowDelta>;
}

// ===== Session Save =====

export interface SavedActionStatus {
    is_selected: boolean;
    is_suggested: boolean;
    is_rejected: boolean;
    is_manually_simulated: boolean;
}

export interface SavedActionEntry {
    description_unitaire: string;
    rho_before: number[] | null;
    rho_after: number[] | null;
    max_rho: number | null;
    max_rho_line: string;
    is_rho_reduction: boolean;
    is_estimated?: boolean;
    estimated_max_rho?: number | null;
    estimated_max_rho_line?: string;
    is_islanded?: boolean;
    n_components?: number;
    disconnected_mw?: number;
    non_convergence?: string | null;
    action_topology?: ActionTopology;
    lines_overloaded_after?: string[];
    lines_overloaded_after_rho?: (number | null)[];
    /**
     * Monitored lines already overloaded in the N base case that this action did
     * not influence and that stay overloaded after it — pre-existing constraints
     * the contingency didn't cause and a remedial action can't be expected to
     * clear. Surfaced so the UI can explain a line staying red the player can't act on.
     */
    persistent_n_overloads?: string[];
    /**
     * ``{line_name: live_end_reactive_mvar}`` for still-"overloaded" lines the
     * action leaves open at ONE end with a loading above ~1 %. Such a line is
     * out of service for active power (the SLD / NAD show p = 0) but its
     * capacitance draws reactive charging current from the live end, so its
     * current-based loading stays non-zero (the reported ~33 %). The ActionCard
     * annotates the loading with the reactive amount so it reads as charging
     * current, not a residual overload. Backend: ``half_open_branch_reactive_from_obs``.
     */
    half_open_overloads?: Record<string, number>;
    /** See {@link ActionDetail.loading_evolution}. */
    loading_evolution?: LoadingEvolution | null;
    /**
     * The branches (lines, 2-winding transformers) the action connected or
     * disconnected at either end, compared with the N-1 state. A breaker opened
     * in the SLD reaches the action as a switch — this names the line it cut, so
     * the action tab highlights it. Backend: ``switched_branches_from_obs``.
     */
    switched_branches?: string[];
    load_shedding_details?: LoadSheddingDetail[];
    curtailment_details?: CurtailmentDetail[];
    redispatch_details?: RedispatchDetail[];
    pst_details?: PstDetail[];
    /**
     * Provenance of the action — `"user"` or a recommender model id.
     * Mirrors `ActionDetail.origin`. Optional: legacy session dumps
     * that predate the field get an `origin` derived from the saved
     * status flags + `analysis.active_model` on reload.
     */
    origin?: string;
    status: SavedActionStatus;
}

export interface SavedCombinedAction {
    action1_id: string;
    action2_id: string;
    betas: number[];
    max_rho: number;
    max_rho_line: string;
    is_rho_reduction: boolean;
    description: string;
    estimated_max_rho?: number | null;
    estimated_max_rho_line?: string;
    is_islanded?: boolean;
    disconnected_mw?: number;
    simulated_max_rho?: number | null;
    simulated_max_rho_line?: string;
    is_simulated: boolean;
}

export interface SessionResult {
    saved_at: string;
    configuration: {
        network_path: string;
        action_file_path: string;
        layout_path: string;
        min_line_reconnections: number;
        min_close_coupling: number;
        min_open_coupling: number;
        min_line_disconnections: number;
        min_pst: number;
        min_load_shedding: number;
        min_renewable_curtailment_actions?: number;
        min_redispatch?: number;
        allowed_action_types?: string[];
        n_prioritized_actions: number;
        // Suggested cards the action feed shows at first (display
        // setting, absent from sessions saved before it existed).
        n_initial_suggestions?: number;
        // Gate on "Show prioritized actions" (absent from older sessions).
        require_first_guess?: boolean;
        lines_monitoring_path: string;
        monitoring_factor: number;
        pre_existing_overload_threshold: number;
        ignore_reconnections: boolean;
        pypowsybl_fast_mode: boolean;
        // Registry key of the recommender model selected at the time
        // the session was saved (e.g. "expert", "random",
        // "random_overflow"). Persisted so a reload shows which model
        // produced the suggestions.
        model?: string;
        // Whether the operator had the Compute Overflow Graph toggle
        // on at save time. For models with
        // `requires_overflow_graph=true` this is always effectively
        // true; for opt-in models it captures the user choice.
        compute_overflow_graph?: boolean;
    };
    contingency: {
        disconnected_elements: string[];
        disconnected_element?: string;
        selected_overloads: string[];
        monitor_deselected: boolean;
        additional_lines_to_cut?: string[];
    };
    overloads: {
        n_overloads: string[];
        n1_overloads: string[];
        resolved_overloads: string[];
        n_overloads_rho?: number[];
        n1_overloads_rho?: number[];
    };
    overflow_graph: {
        pdf_url: string | null;
        pdf_path: string | null;
    } | null;
    analysis: {
        message: string;
        dc_fallback: boolean;
        action_scores: Record<string, Record<string, unknown>> | undefined;
        actions: Record<string, SavedActionEntry>;
        combined_actions: Record<string, SavedCombinedAction>;
        lines_we_care_about?: string[] | null;
        computed_pairs?: Record<string, unknown> | null;
        // Model that produced this analysis result. Mirrors
        // `configuration.model` but captured from the result event
        // (= the model the backend actually executed, which may
        // differ from the configured one when an unknown name
        // silently falls back to the default).
        active_model?: string | null;
        // Whether step-2 overflow graph was actually computed for
        // this run. Useful when reloading a session to know whether
        // the Overflow Analysis tab will have content.
        compute_overflow_graph?: boolean | null;
        // Per-stage execution times (seconds), captured at run time.
        // Optional for backward compatibility with sessions saved before
        // the breakdown was added.
        overflow_graph_time?: number | null;
        action_prediction_time?: number | null;
        assessment_time?: number | null;
        step1_time?: number | null;
        enrichment_time?: number | null;
        wall_clock_time?: number | null;
    } | null;
    interaction_log?: InteractionLogEntry[];
}

// ===== Interaction Logging =====

export type InteractionType =
    | 'config_loaded'
    | 'settings_opened'
    | 'settings_tab_changed'
    | 'settings_applied'
    | 'settings_cancelled'
    | 'path_picked'
    | 'contingency_selected'
    | 'contingency_confirmed'
    | 'contingency_element_added'
    | 'contingency_element_removed'
    | 'contingency_applied'
    | 'analysis_step1_started'
    | 'analysis_step1_completed'
    | 'overload_toggled'
    | 'additional_line_to_cut_toggled'
    | 'recommender_model_changed'
    | 'suggested_actions_cleared'
    | 'analysis_step2_started'
    | 'analysis_step2_completed'
    | 'prioritized_actions_displayed'
    | 'suggestions_show_more'
    | 'suggestions_show_all'
    | 'action_selected'
    | 'action_deselected'
    | 'action_favorited'
    | 'action_unfavorited'
    | 'action_rejected'
    | 'action_unrejected'
    | 'manual_action_simulated'
    | 'action_mw_resimulated'
    | 'pst_tap_resimulated'
    | 'combine_modal_opened'
    | 'combine_modal_closed'
    | 'combine_pair_toggled'
    | 'combine_pair_estimated'
    | 'combine_pair_simulated'
    | 'compare_modal_opened'
    | 'compare_modal_closed'
    | 'compare_modal_sorted'
    | 'state_table_opened'
    | 'state_table_state_changed' | 'state_table_view_changed'
    | 'state_table_detached'
    | 'state_table_attached'
    | 'table_window_moved'
    | 'state_table_closed'
    | 'state_table_sorted'
    | 'state_table_filtered'
    | 'state_table_exported'
    | 'diagram_tab_changed'
    | 'tab_detached'
    | 'tab_reattached'
    | 'tab_tied'
    | 'tab_untied'
    | 'view_mode_changed'
    | 'flow_metric_changed'
    | 'overflow_layout_mode_toggled'
    | 'overflow_pins_toggled'
    | 'contingency_pins_toggled'
    | 'sld_overflow_graph_toggled'
    | 'overflow_pin_clicked'
    | 'overflow_pin_double_clicked'
    | 'overflow_layer_toggled'
    | 'overflow_select_all_layers'
    | 'overflow_node_double_clicked'
    | 'overflow_loop_selected' | 'overflow_loop_cleared'
    | 'voltage_range_changed'
    | 'asset_clicked'
    | 'zoom_in'
    | 'zoom_out'
    | 'zoom_reset'
    | 'inspect_query_changed'
    | 'vl_names_toggled'
    | 'value_labels_toggled'
    | 'sld_overlay_opened'
    | 'sld_overlay_tab_changed'
    | 'sld_overlay_closed'
    | 'sld_edit_mode_toggled'
    | 'sld_switch_toggled'
    | 'sld_maneuver_removed'
    | 'sld_maneuver_focused'
    | 'sld_edit_reset'
    | 'sld_injection_staged'
    | 'sld_injection_removed'
    | 'sld_topology_simulated'
    | 'overview_shown'
    | 'overview_hidden'
    | 'overview_pin_clicked'
    | 'overview_pin_double_clicked'
    | 'overview_popover_closed'
    | 'overview_zoom_in'
    | 'overview_zoom_out'
    | 'overview_zoom_fit'
    | 'overview_inspect_changed'
    | 'overview_filter_changed'
    | 'overview_unsimulated_toggled'
    | 'overview_unsimulated_pin_simulated'
    | 'session_saved'
    | 'session_reload_modal_opened'
    | 'session_reloaded'
    | 'sidebar_collapsed_toggled'
    | 'contingency_clear_requested'
    | 'theme_toggled'
    | 'smooth_pan_zoom_toggled'
    | 'action_favorite_blocked'
    | 'diagram_view_settled'
    | 'view_state'
    | 'overview_view_settled'
    | 'analysis_cancelled'
    | 'action_feed_tab_changed'
    | 'manual_search_toggled'
    | 'manual_action_requested'
    | 'combine_modal_tab_changed'
    | 'combine_selection_cleared'
    | 'combine_single_simulated'
    | 'network_path_changed'
    | 'config_file_path_changed'
    | 'compute_overflow_graph_toggled'
    | 'monitor_deselected_toggled'
    | 'confirmation_cancelled'
    | 'sld_feeder_navigated'
    | 'overflow_popover_closed'
    // Context tab
    | 'context_layer_toggled'
    | 'context_filter_changed'
    | 'context_view_changed' | 'context_mark_cleared'
    // Game Mode (?game=1) — one log spans the whole game session
    | 'game_session_started'
    | 'game_study_started'
    | 'game_study_ready'
    | 'game_study_load_failed'
    | 'game_study_committed'
    | 'game_solution_logged'
    | 'game_session_finished'
    | 'game_session_quit'
    | 'game_log_exported'
    | 'game_hints_shown'
    | 'game_hints_panel_toggled'
    | 'game_hint_lever_activated';

export interface InteractionLogEntry {
    seq: number;
    timestamp: string;
    type: InteractionType;
    details: Record<string, unknown>;
    correlation_id?: string;
    duration_ms?: number;
    /**
     * The elements the details name (log name → element id): the log reads
     * them by display name, a replay maps them back (`toReplayLog`).
     * Absent when the details name none — and in logs from before 2026-12.
     */
    ids?: Record<string, string>;
}

// ===== Action Overview Filters =====

export type ActionSeverityCategory = 'green' | 'orange' | 'red' | 'grey';

export type ActionTypeFilterToken = 'all' | 'disco' | 'reco' | 'ls' | 'rc' | 'redispatch' | 'open' | 'close' | 'pst';

export interface ActionOverviewFilters {
    categories: Record<ActionSeverityCategory, boolean>;
    threshold: number;
    showUnsimulated: boolean;
    actionType: ActionTypeFilterToken;
    showCombinedOnly: boolean;
}

/**
 * Progressive reveal of the suggestions in the action feed, as the pin
 * layers (Remedial action overview + overflow graph) read it: a listed
 * suggestion's pin carries the feed badge, a hidden one is drawn
 * translucent. Pins in neither set (starred, rejected, un-simulated, …)
 * keep their own look.
 */
export interface FeedRevealState {
    /** Suggestions whose card the Suggested Actions list shows. */
    displayedIds: ReadonlySet<string>;
    /** Suggestions still hidden behind "Show N more". */
    hiddenIds: ReadonlySet<string>;
}

export interface UnsimulatedActionScoreInfo {
    type: string;
    score: number;
    mwStart?: number | null;
    tapStart?: {
        pst_name: string;
        tap: number;
        low_tap: number | null;
        high_tap: number | null;
    } | null;
    rankInType: number;
    countInType: number;
    maxScoreInType: number;
    /**
     * The recommender's node for the action (`action_scores[type].params[id].substation`):
     * a voltage-level id on pypowsybl grids. Where an injection's pin sits —
     * its id (`redispatch_<generator>`, `load_shedding_<load>`) names no voltage level.
     */
    substation?: string | null;
}

// =====================================================================
// Overflow-iframe postMessage envelope
// =====================================================================

export interface OverflowIframeScreenRect {
    left: number;
    top: number;
    width: number;
    height: number;
}

export type IframeToParentMessage =
    | { type: 'cs4g:overlay-ready' }
    | {
        type: 'cs4g:pin-clicked';
        actionId: string;
        screenRect?: OverflowIframeScreenRect;
    }
    | {
        type: 'cs4g:pin-double-clicked';
        actionId: string;
        substation: string;
    }
    | {
        type: 'cs4g:overflow-unsimulated-pin-double-clicked';
        actionId: string;
    }
    | {
        type: 'cs4g:overflow-filter-changed';
        filters: ActionOverviewFilters;
    }
    | {
        type: 'cs4g:overflow-layer-toggled';
        key: string;
        label: string;
        visible: boolean;
    }
    | {
        type: 'cs4g:overflow-select-all-layers';
        visible: boolean;
    }
    | {
        type: 'cs4g:overflow-node-double-clicked';
        name: string;
    }
    | {
        type: 'cs4g:overflow-pins-toggled';
        enabled: boolean;
    };

export type IframeToParentMessageType = IframeToParentMessage['type'];

export type ParentToIframeMessage =
    | {
        type: 'cs4g:pins';
        visible: boolean;
        pins: ReadonlyArray<unknown>;
    }
    | {
        type: 'cs4g:filters';
        filters: ActionOverviewFilters;
    }
    | {
        // Total execution time (seconds) for creating + generating the
        // overflow analysis graph. Posted by the React parent once the
        // step-2 ``result`` event arrives — the overlay JS renders it
        // as a subtitle just below the sidebar ``<h1>`` so the operator
        // can see how long the graph took to produce.
        type: 'cs4g:overflow-meta';
        overflowGraphTime: number | null;
    }
    | {
        // Light/dark theme of the host app. Posted on overlay-ready and
        // whenever the parent's `<html data-theme>` flips, so the
        // embedded overflow viewer can match the surrounding chrome.
        type: 'cs4g:theme';
        theme: 'light' | 'dark';
    };

// ---------------------------------------------------------------------
// Game Mode solution capitalisation — POST /api/game/log-solution wire
// contract (snake_case mirrors expert_backend/main.py models; the
// game-module camelCase views live in frontend/src/game/types.ts).
// ---------------------------------------------------------------------

export interface GameSolutionActionWire {
    action_id: string;
    description?: string | null;
    action_type?: string | null;
    levers: string[];
    effective: boolean;
}

export interface LogGameSolutionRequest {
    player?: string | null;
    session_name?: string | null;
    study_id?: string | null;
    study_label?: string | null;
    network_path: string;
    contingency_id: string;
    solved: boolean;
    final_max_rho?: number | null;
    baseline_max_rho?: number | null;
    actions: GameSolutionActionWire[];
}

/** Equipment family a Game-Mode lever acts on. */
export type LeverCategory = 'voltage_level' | 'branch' | 'generation' | 'load' | 'other';

export interface GameLeverStatWire {
    signature: string;
    label: string;
    category: LeverCategory;
    count: number;
    share: number;
    sample_description?: string | null;
}

/**
 * How a Game-Mode lever hint should drive the workspace when clicked. The
 * game layer computes this from a lever signature (see
 * `game/solutionLog.ts#buildLeverInteraction`) so the App handler stays
 * oblivious to lever-signature semantics: it just inspects / simulates.
 */
export interface LeverInteraction {
    /** Element id/name to show in the Inspect field and center the NAD on. */
    inspectQuery: string;
    /** Equipment family — drives whether inspect also opens the substation SLD. */
    category: LeverCategory;
    /**
     * Fully-specified action to run on a double-click, when the lever maps to
     * one. Absent for magnitude-free injection / PST levers, which fall back to
     * inspect (the operator sets the amount in the SLD themselves).
     */
    simulate?: {
        /** Catalogue action id (branch disconnection / reconnection). */
        actionId?: string;
        /** Coupling maneuver: switch id → target open-state. */
        switches?: Record<string, boolean>;
    };
}

export interface GameLeverStatsResponse {
    context_key: string;
    total_retentions: number;
    levers: GameLeverStatWire[];
}

export interface PlayerSessionsResponse {
    player: string;
    /** Distinct sessions this player already recorded in the shared base. */
    session_count: number;
    /**
     * The concrete distinct session names (sorted, case-insensitive). The
     * config screen suggests the first free `session <n>` index over these
     * and blocks a name that already exists (a count-plus-one heuristic
     * re-suggests a taken name when the recorded indices have gaps).
     */
    session_names: string[];
}

/**
 * One version of a game's session record (POST /api/game/session-record):
 * the interaction log compiled over every study played up to the last
 * commit, with the session log of the studies committed. Rewritten at each
 * Next / timeout, final once the results screen opens.
 */
export interface SaveGameSessionRecordRequest {
    /** crypto.randomUUID() drawn at "Start session". */
    session_id: string;
    player?: string | null;
    session_name: string;
    /** Numbers the game's saves from 1: the store keeps the highest. */
    version: number;
    status: import('./game/types').GameSessionStatus;
    n_studies_committed: number;
    n_studies_total: number;
    session_log: import('./game/types').GameSessionLog;
    interaction_log: InteractionLogEntry[];
}

export interface SaveGameSessionRecordResponse {
    /** False when the store already held a newer version. */
    stored: boolean;
    /** `<player>/<session>__<session_id>.json` under the store root. */
    record_key: string;
    version: number;
    final: boolean;
}

export interface LogGameSolutionResponse {
    stored: boolean;
    duplicate: boolean;
    context_key: string;
    signature: string;
    novelty: {
        new_proposition: boolean;
        new_levers: string[];
        effective: boolean;
        bonus_points: number;
    };
    frequencies: Array<{
        action_id: string;
        description?: string | null;
        signatures: string[];
        count: number;
        total: number;
        share: number;
    }>;
    context_stats: {
        distinct_propositions: number;
        total_retentions: number;
    };
}
