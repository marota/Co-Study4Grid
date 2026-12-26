// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid.

/**
 * Runtime spec-conformance check — the Vitest mirror of
 * `scripts/check_standalone_parity.py`'s three-way diff.
 *
 * Walks every ``interactionLogger.record(...)`` call site in the
 * React sources and verifies that the `details` object-literal keys
 * match the replay contract in ``docs/features/interaction-logging.md``.
 * Runs as part of the normal ``npm run test`` suite, so spec drift
 * is caught BEFORE a PR lands — not just when the Python parity
 * script happens to be run.
 *
 * The SPEC table below is the TypeScript twin of the Python
 * ``SPEC_DETAILS`` dict in ``scripts/check_standalone_parity.py``.
 * When the replay contract changes:
 *   - update ``docs/features/interaction-logging.md`` (source of truth),
 *   - update this SPEC table,
 *   - update the Python one.
 * Keeping the two in sync is the cost of redundant enforcement; the
 * benefit is a per-test-run gate that the dev feedback loop uses.
 */

import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

interface SpecRow {
  required: ReadonlySet<string>;
  optional?: ReadonlySet<string>;
}

const CONFIG_FIELDS = new Set([
  'network_path', 'action_file_path', 'layout_path', 'output_folder_path',
  'min_line_reconnections', 'min_close_coupling', 'min_open_coupling',
  'min_line_disconnections', 'min_pst', 'min_load_shedding',
  'min_renewable_curtailment_actions', 'min_redispatch',
  'allowed_action_types', 'n_prioritized_actions',
  'lines_monitoring_path', 'monitoring_factor',
  'pre_existing_overload_threshold', 'ignore_reconnections',
  'pypowsybl_fast_mode', 'model', 'compute_overflow_graph',
]);
// Display settings added after the original contract — absent from older logs.
const CONFIG_OPTIONAL_FIELDS = new Set(['n_initial_suggestions', 'require_first_guess']);

const SPEC: Record<string, SpecRow> = {
  // --- Configuration & Study Loading ---
  config_loaded:                  { required: CONFIG_FIELDS, optional: CONFIG_OPTIONAL_FIELDS },
  settings_opened:                { required: new Set(['tab']) },
  settings_tab_changed:           { required: new Set(['from_tab', 'to_tab']) },
  settings_applied:               { required: CONFIG_FIELDS, optional: CONFIG_OPTIONAL_FIELDS },
  settings_cancelled:             { required: new Set() },
  path_picked:                    { required: new Set(['type', 'path']) },
  // --- Contingency (single + N-K multi-element) ---
  contingency_selected:           { required: new Set(['element']) },
  contingency_confirmed:          { required: new Set(['type']), optional: new Set(['pending_branch', 'pending_network_path']) },
  contingency_element_added:      { required: new Set(['element']) },
  contingency_element_removed:    { required: new Set(['element']) },
  contingency_applied:            { required: new Set(['elements']), optional: new Set(['source']) },
  confirmation_cancelled:         { required: new Set(['type']) },
  network_path_changed:           { required: new Set(['path']) },
  config_file_path_changed:       { required: new Set(['path']) },
  compute_overflow_graph_toggled: { required: new Set(['enabled']) },
  // --- Two-Step Analysis ---
  analysis_step1_started:         { required: new Set(['element']) },
  overload_toggled:               { required: new Set(['overload', 'selected']) },
  monitor_deselected_toggled:     { required: new Set(['enabled']) },
  analysis_cancelled:             { required: new Set() },
  additional_line_to_cut_toggled: { required: new Set(['line', 'selected']) },
  recommender_model_changed:      { required: new Set(['model']), optional: new Set(['source']) },
  suggested_actions_cleared:      { required: new Set(['n_cleared']) },
  analysis_step2_started:         { required: new Set(['element', 'selected_overloads', 'all_overloads', 'monitor_deselected']), optional: new Set(['additional_lines_to_cut']) },
  prioritized_actions_displayed:  { required: new Set(['n_actions']) },
  // Progressive reveal of the Suggested Actions list ("Show N more" / "Show all").
  suggestions_show_more:          { required: new Set(['step', 'n_shown']) },
  suggestions_show_all:           { required: new Set(['n_shown']) },
  action_feed_tab_changed:        { required: new Set(['tab']) },
  // --- Action ---
  action_selected:                { required: new Set(['action_id']) },
  action_deselected:              { required: new Set(['previous_action_id']) },
  action_favorited:               { required: new Set(['action_id']) },
  action_unfavorited:             { required: new Set(['action_id']) },
  action_rejected:                { required: new Set(['action_id']) },
  action_unrejected:              { required: new Set(['action_id']) },
  manual_action_simulated:        { required: new Set(['action_id']), optional: new Set(['origin', 'max_rho', 'max_rho_line']) },
  manual_action_requested:        { required: new Set(['action_id', 'target_mw', 'target_tap']) },
  manual_search_toggled:          { required: new Set(['open']) },
  action_favorite_blocked:        { required: new Set(['action_id', 'max_actions']) },
  action_mw_resimulated:          { required: new Set(['action_id', 'target_mw']) },
  pst_tap_resimulated:            { required: new Set(['action_id', 'target_tap']) },
  // --- Combined Actions ---
  combine_modal_opened:           { required: new Set() },
  combine_modal_closed:           { required: new Set() },
  combine_pair_toggled:           { required: new Set(['action_id', 'selected']) },
  combine_pair_estimated:         { required: new Set(['action1_id', 'action2_id', 'estimated_max_rho', 'estimated_max_rho_line']) },
  combine_pair_simulated:         { required: new Set(['combined_id', 'action1_id', 'action2_id', 'simulated_max_rho']) },
  combine_single_simulated:       { required: new Set(['action_id', 'target_mw', 'simulated_max_rho']) },
  combine_modal_tab_changed:      { required: new Set(['tab']) },
  combine_selection_cleared:      { required: new Set() },
  // --- Compare Actions ---
  compare_modal_opened:           { required: new Set(['n_actions']) },
  compare_modal_closed:           { required: new Set() },
  compare_modal_sorted:           { required: new Set(['column', 'direction']) },
  // --- State tables (a tab's ▤, an action card's Table) ---
  state_table_opened:             { required: new Set(['state', 'view', 'action_id']) },
  state_table_closed:             { required: new Set(['state', 'view', 'action_id']) },
  state_table_state_changed:      { required: new Set(['state', 'view', 'action_id']) },
  state_table_view_changed:       { required: new Set(['state', 'view', 'action_id']) },
  state_table_detached:           { required: new Set(['state', 'view', 'action_id', 'auto']) },
  state_table_attached:           { required: new Set(['state', 'view', 'action_id']) },
  table_window_moved:             { required: new Set(['window', 'detached', 'auto']) },
  state_table_sorted:             { required: new Set(['state', 'view', 'action_id', 'column', 'direction']) },
  state_table_filtered:           { required: new Set(['state', 'view', 'action_id', 'text', 'picks', 'thresholds', 'options']) },
  state_table_exported:           { required: new Set(['state', 'view', 'action_id', 'n_rows']) },
  // --- Visualization ---
  diagram_tab_changed:            { required: new Set(['tab']) },
  tab_detached:                   { required: new Set(['tab']) },
  tab_reattached:                 { required: new Set(['tab']) },
  tab_tied:                       { required: new Set(['tab']) },
  tab_untied:                     { required: new Set(['tab']) },
  // `window` (scope 'sld'): the detached tab whose window shows the SLD — null: the main one.
  view_mode_changed:              { required: new Set(['mode', 'tab', 'scope']), optional: new Set(['window']) },
  flow_metric_changed:            { required: new Set(['metric', 'tab', 'scope']), optional: new Set(['window']) },
  // Overflow Analysis tab layout toggle. `to` = target mode ('hierarchical' | 'geo');
  // start event only. Completion event carries `cached` or `error`.
  overflow_layout_mode_toggled:   { required: new Set(['to']) },
  // Overflow Analysis tab — Co-Study4Grid pin overlay toggle.
  overflow_pins_toggled:          { required: new Set(['enabled']) },
  contingency_pins_toggled:       { required: new Set(['enabled']) },
  sld_overflow_graph_toggled:     { required: new Set(['enabled']) },
  // Click on a pin overlaid on the overflow graph (forwarded from
  // the iframe via postMessage).
  overflow_pin_clicked:           { required: new Set(['actionId']) },
  // Double-click on an action pin in the overflow graph — drills
  // into the SLD overlay on the post-action ('action') sub-tab for
  // that pin's substation.
  overflow_pin_double_clicked:    { required: new Set(['actionId', 'substation']) },
  // Layer-toggle gesture inside the overflow-graph viewer (forwarded
  // from the iframe). `key` = layer key (e.g. "color:coral",
  // "semantic:is_hub"); `visible` = checkbox new state.
  overflow_layer_toggled:         { required: new Set(['key', 'label', 'visible']) },
  // Select-all / Unselect-all on the overflow-graph layer list.
  overflow_select_all_layers:     { required: new Set(['visible']) },
  // Double-click on a node in the overflow-graph viewer — forwarded
  // from the iframe; opens the SLD overlay for that voltage level.
  overflow_node_double_clicked:   { required: new Set(['name']) },
  // A click on a line of a null-flow path in the Geo view: `line` the line
  // clicked, `loops` the open lines whose reconnection loops it lights.
  overflow_loop_selected:         { required: new Set(['line', 'loops']) },
  // The loop let go: Show all, Esc, a second click on its line, empty space.
  overflow_loop_cleared:          { required: new Set(['reason']) },
  voltage_range_changed:          { required: new Set(['min', 'max']) },
  asset_clicked:                  { required: new Set(['action_id', 'asset_name', 'tab']) },
  zoom_in:                        { required: new Set(['tab']) },
  zoom_out:                       { required: new Set(['tab']) },
  zoom_reset:                     { required: new Set(['tab']) },
  // A wheel / drag view once it settles (rounded user-space viewBox).
  diagram_view_settled:           { required: new Set(['tab', 'x', 'y', 'w', 'h']) },
  // The view a study starts from (resetViewDefaults): defaults + kept preferences.
  view_state:                     { required: new Set(['view_mode', 'sld_overflow_graph', 'flow_metric', 'show_values', 'show_vl_names', 'theme', 'pan_zoom_mode', 'sidebar_collapsed', 'detached_tabs', 'contingency_pins']), optional: new Set(['sld_in_detached_window', 'tables_beside_app', 'other_screen']) },
  inspect_query_changed:          { required: new Set(['query']), optional: new Set(['target_tab', 'source']) },
  overflow_popover_closed:        { required: new Set(['reason']) },
  vl_names_toggled:               { required: new Set(['show']) },
  value_labels_toggled:           { required: new Set(['show']) },
  // --- Action Overview Diagram ---
  overview_shown:                 { required: new Set(['has_pins', 'pin_count']) },
  overview_hidden:                { required: new Set() },
  overview_pin_clicked:           { required: new Set(['action_id']) },
  overview_pin_double_clicked:    { required: new Set(['action_id']) },
  overview_popover_closed:        { required: new Set(['reason']) },
  overview_zoom_in:               { required: new Set() },
  overview_zoom_out:              { required: new Set() },
  overview_zoom_fit:              { required: new Set() },
  overview_view_settled:          { required: new Set(['x', 'y', 'w', 'h']) },
  overview_inspect_changed:       { required: new Set(['query', 'action']) },
  overview_filter_changed:        { required: new Set(['kind']), optional: new Set(['category', 'enabled', 'threshold', 'action_type', 'filters', 'scope']) },
  overview_unsimulated_toggled:   { required: new Set(['enabled']) },
  overview_unsimulated_pin_simulated: { required: new Set(['action_id']) },
  // --- SLD Overlay ---
  sld_overlay_opened:             { required: new Set(['vl_name', 'action_id']), optional: new Set(['forced_tab', 'from_tab', 'window']) },
  sld_feeder_navigated:           { required: new Set(['from_vl', 'to_vl']) },
  sld_overlay_tab_changed:        { required: new Set(['tab', 'vl_name']) },
  sld_overlay_closed:             { required: new Set() },
  sld_edit_mode_toggled:          { required: new Set(['enabled']) },
  sld_switch_toggled:             { required: new Set(['equipment_id']) },
  sld_maneuver_removed:           { required: new Set(['equipment_ids']) },
  sld_maneuver_focused:           { required: new Set(['equipment_id']) },
  sld_edit_reset:                 { required: new Set() },
  sld_injection_staged:           { required: new Set(['equipment_id', 'kind', 'target_mw']) },
  sld_injection_removed:          { required: new Set(['equipment_id']) },
  sld_topology_simulated:         { required: new Set(['voltage_level_id', 'switches']), optional: new Set(['combined_with', 'injections', 'source']) },
  // --- Session Management ---
  session_saved:                  { required: new Set(['output_folder']) },
  session_reload_modal_opened:    { required: new Set() },
  session_reloaded:               { required: new Set(['session_name']) },
  // --- Sidebar layout / contingency clear ---
  sidebar_collapsed_toggled:      { required: new Set(['collapsed']) },
  contingency_clear_requested:    { required: new Set(['had_analysis_state']) },
  // --- Theme ---
  theme_toggled:                  { required: new Set(['theme']) },
  // --- Smooth pan/zoom (GPU) preference ---
  smooth_pan_zoom_toggled:        { required: new Set(['enabled', 'mode']) },
  // --- Context tab ---
  context_layer_toggled:          { required: new Set(['layer', 'visible']), optional: new Set(['voltage']) },
  context_filter_changed:         { required: new Set(['kind', 'shown', 'min_load']), optional: new Set(['filiere']) },
  context_view_changed:           { required: new Set(['gesture', 'x', 'y', 'w', 'h']) },
  context_mark_cleared:           { required: new Set() },
  // --- Game Mode (one log per game session) ---
  game_session_started:           { required: new Set(['session_name', 'player', 'timer_seconds', 'max_actions', 'assistance', 'record_session', 'studies']) },
  game_study_started:             { required: new Set(['study_id', 'study_index', 'label', 'contingency', 'network_path']), optional: new Set(['contingency_label', 'reload_reason']) },
  game_study_committed:           { required: new Set(['study_id', 'study_index', 'trigger', 'duration_ms', 'chosen_action_ids', 'baseline_max_rho', 'final_max_rho', 'solved']) },
  game_session_finished:          { required: new Set(['reason', 'n_studies_played', 'n_studies_total']) },
  game_session_quit:              { required: new Set(['phase', 'study_index', 'n_studies_played', 'n_studies_total']) },
  game_log_exported:              { required: new Set(['format']) },
  game_hints_shown:               { required: new Set(['study_id', 'levers', 'total_retentions']) },
  game_hints_panel_toggled:       { required: new Set(['open']) },
  game_hint_lever_activated:      { required: new Set(['signature', 'category', 'mode']), optional: new Set(['action_id', 'status']) },
  // Completions (recordCompletion) — listed for the union, not walked:
  // game_study_ready, game_study_load_failed, game_solution_logged.
  game_study_ready:               { required: new Set(['study_id', 'timer_seconds']) },
  game_study_load_failed:         { required: new Set(['study_id', 'error']) },
  game_solution_logged:           { required: new Set(['study_id', 'new_proposition', 'new_levers', 'effective', 'bonus_points']) },
};

// ---------------------------------------------------------------------
// Source walker
// ---------------------------------------------------------------------

function collectTsSources(root: string, out: string[] = []): string[] {
  for (const entry of readdirSync(root)) {
    const full = join(root, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      collectTsSources(full, out);
    } else if (/\.(ts|tsx)$/.test(entry) && !/\.test\.tsx?$/.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

interface CallSite {
  file: string;
  line: number;
  eventType: string;
  detailKeys: Set<string>;
  isBareIdentifier: boolean;
}

// Matches: interactionLogger.record('type', { ... })
// Also tolerates a bare-identifier second arg (e.g. buildConfigInteractionDetails()).
const RECORD_RE = /interactionLogger\.record\(\s*['"]([a-z0-9_]+)['"]\s*(?:,\s*(\{[^{}]*?\}|\w+[^,)]*))?\s*[,)]/gs;

// Matches a property key at the start of an object-literal property:
//   { name: value, ... }   → name
//   { name, ... }          → name (shorthand)
//   { ...spread }          → ignored
const KEY_RE = /[{,]\s*([A-Za-z_][A-Za-z0-9_]*)\s*(?=[:,}])/g;

function extractCallSites(src: string, file: string): CallSite[] {
  const sites: CallSite[] = [];
  let m: RegExpExecArray | null;
  while ((m = RECORD_RE.exec(src)) !== null) {
    const eventType = m[1];
    const secondArg = m[2] ?? '';
    const line = src.slice(0, m.index).split('\n').length;
    const isObjectLiteral = secondArg.trim().startsWith('{');
    const detailKeys = new Set<string>();
    if (isObjectLiteral) {
      let km: RegExpExecArray | null;
      while ((km = KEY_RE.exec(secondArg)) !== null) {
        detailKeys.add(km[1]);
      }
    }
    sites.push({
      file,
      line,
      eventType,
      detailKeys,
      isBareIdentifier: !isObjectLiteral && secondArg.trim().length > 0,
    });
  }
  return sites;
}

// ---------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------

describe('interactionLogger.record — spec conformance', () => {
  // __dirname during Vitest run is `frontend/src/utils`; walk from
  // `frontend/src` downwards so the test finds every call site.
  const ROOT = join(__dirname, '..');
  const allSites: CallSite[] = collectTsSources(ROOT)
    .flatMap((file) => extractCallSites(readFileSync(file, 'utf-8'), file));

  it('walks at least one source file', () => {
    // Smoke test for the walker itself — if the directory layout
    // changes, this fails fast rather than silently passing no sites.
    expect(allSites.length).toBeGreaterThan(10);
  });

  it('every recorded event type is declared in the InteractionType union + SPEC', () => {
    const unknown = allSites
      .map((s) => s.eventType)
      .filter((t) => !(t in SPEC));
    expect(unknown, 'Add missing rows to SPEC above AND the Python SPEC_DETAILS')
      .toEqual([]);
  });

  it('the actions overview\'s events live on in the Overflow Analysis & Actions Geo view that absorbed it', () => {
    // The pin layer (gestures, card) is shared with the Contingency tab's pins.
    const geoFiles = ['components/OverflowGeoView.tsx', 'hooks/useActionPinLayer.ts', 'hooks/usePinPopover.ts'];
    const emittedByGeo = new Set(allSites
      .filter((s) => geoFiles.some((f) => s.file.endsWith(f)))
      .map((s) => s.eventType));
    for (const type of [
      'overview_shown', 'overview_hidden', 'overview_pin_clicked', 'overview_pin_double_clicked',
      'overview_popover_closed', 'overview_zoom_in', 'overview_zoom_out', 'overview_zoom_fit',
      'overview_view_settled', 'overview_inspect_changed', 'overview_filter_changed',
      'overview_unsimulated_toggled', 'overview_unsimulated_pin_simulated',
    ]) {
      expect(emittedByGeo.has(type), `${type} has no emitter in the Geo view`).toBe(true);
    }
  });

  // Each event type gets its own per-call-site conformance check —
  // Vitest reports them individually, so a single drift doesn't mask
  // all the others.
  for (const [eventType, row] of Object.entries(SPEC)) {
    const known = new Set([...row.required, ...(row.optional ?? new Set())]);
    it(`${eventType}: emitted keys match the replay contract`, () => {
      const sites = allSites.filter((s) => s.eventType === eventType && !s.isBareIdentifier);
      if (sites.length === 0) return; // event never emitted; covered by Layer-1 missing-event check

      for (const site of sites) {
        const rel = site.file.slice(site.file.indexOf('frontend/'));
        const missing = [...row.required].filter((k) => !site.detailKeys.has(k));
        const extras = [...site.detailKeys].filter((k) => !known.has(k));
        expect(
          missing,
          `${rel}:${site.line} — ${eventType} missing required key(s). Details: ${[...site.detailKeys].join(', ') || '(empty)'}`,
        ).toEqual([]);
        expect(
          extras,
          `${rel}:${site.line} — ${eventType} has extra key(s) not in required|optional: ${extras.join(', ')}`,
        ).toEqual([]);
      }
    });
  }
});
