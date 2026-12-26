# Interaction Logging & Session Replay

## Overview

Co-Study4Grid logs every user interaction during a session as a timestamped, **replay-ready** event log. The log contains enough data for an automated agent (e.g. browser automation) to deterministically reproduce the exact same session — same clicks, same selections, same analysis runs — without human input.

The log is saved as a dedicated `interaction_log.json` file alongside `session.json` when saving results. In Game Mode one log covers the whole game: a recorded session (📼 on the Start screen, imposed by France 2025) has the server store it at every committed study (the latest version kept), and the results screen downloads it (**⬇ Interaction log**). See [Log scope](#log-scope).

---

## Design Principles

1. **Self-contained events**: Each event carries all input parameters needed to replay the action, not just a label. An agent reading the log should never need to infer missing data.
2. **Deterministic ordering**: Events are strictly ordered by timestamp. Async completions are logged as separate events with a `correlation_id` linking them to their trigger.
3. **Wait-for-completion semantics**: Events that trigger async work (API calls, streaming) log both a `*_started` and `*_completed` event. A replay agent must wait for the completion event's conditions (API response received) before proceeding to the next action.
4. **UI-level actions**: Log what the user did (clicked, selected, toggled), not internal React state changes. Each event maps to a specific UI gesture that a browser automation agent can reproduce.
5. **Sequence numbering**: Each event gets a monotonically increasing `seq` number for unambiguous ordering, even if timestamps collide.

---

## Event Format

Each entry in `interaction_log.json` follows this structure:

```typescript
interface InteractionLogEntry {
  seq: number;                     // Monotonic sequence number (0-based)
  timestamp: string;               // ISO 8601
  type: InteractionType;           // Event type (see below)
  details: Record<string, unknown>;// Type-specific replay payload
  correlation_id?: string;         // Links async start/complete pairs
  duration_ms?: number;            // For *_completed events: wall-clock duration
  ids?: Record<string, string>;    // Log name → element id of the elements `details` names
}
```

### Elements by name

The log reads network elements by the names the operator sees, not by their raw ids: `"ATTAQUE — MANDARINS"`, not `"relation_5674744-225"`. Each entry keeps the way back in `ids`, so a replay recovers the exact ids (since 2026-12).

- **What is named**: every element of the loaded study's name map (`/api/branches` + `/api/voltage-levels` `name_map`): lines and transformers, generators, loads, voltage levels. The logger (`setElementNames`, fed by `useElementNames` the moment App sets its `nameMap`) replaces each such id it meets in `details`: a string value, an array item, an object key (`injections: { "Generator — MANDARINS 225kV": 120 }`), and each part of a multi-element contingency (`"relation_1-225+relation_2-225"` → `"ATTAQUE — MANDARINS + PONTEAU — REALTOR 1"`).
- **Unique names**: the branches come from the backend with one name each (`equipment_names.branch_names`: parallel circuits `PONTEAU — REALTOR (1)` / `(2)`, the stretches of a line cut at a tap `BATZEL61MARL6 côté MARLENHEIM` / `côté BATZENDORF`, a corridor's `Tronçon A — B (1)` / `(2)`), so they need no index. A name the map still holds twice — an element of another kind reading like a branch — takes a 1-based index in id order in the log (`X 1` / `X 2`), so a log name always maps back to one id.
- **The way back**: `ids` maps each log name of the entry to its id (`{ "PONTEAU — REALTOR 1": "relation_1-225" }`); it is absent when the entry names no element. `toReplayLog(log)` / `withElementIds(entry)` (`utils/interactionLogger.ts`) give the log back by id, exactly — what a replay feeds the app and the backend. Outside the app, the same is a few lines:

  ```python
  def with_ids(value, ids):
      if isinstance(value, str):
          if value in ids: return ids[value]
          parts = [p.strip() for p in value.split("+")]
          return "+".join(ids.get(p, p) for p in parts) if len(parts) > 1 and any(p in ids for p in parts) else value
      if isinstance(value, list): return [with_ids(v, ids) for v in value]
      if isinstance(value, dict): return {with_ids(k, ids): with_ids(v, ids) for k, v in value.items()}
      return value

  replay_log = [{**e, "details": with_ids(e["details"], e.get("ids", {}))} for e in log]
  ```
- **What stays an id**: what the name map does not hold. That covers action ids (`disco_relation_…` — catalogue keys; the card titles name what they act on), switch ids (SLD edits), substation ids (overflow pins), the Game Mode lever signatures, and an element of another study (a Game Mode `game_study_started` is recorded before its network loads, hence its `contingency_label`). Logs from before 2026-12 hold ids only, and `toReplayLog` leaves them as they are.
- **Inspect**: a typed query is logged as typed; a query that is an id is logged by name. Replayed by name it still matches, since Inspect matches display names; replayed through `toReplayLog`, it is the id again.

### Event Types

The authoritative list is the `InteractionType` union in `frontend/src/types.ts`; every `record()` call site is checked against the replay contract below by `frontend/src/utils/specConformance.test.ts` (and its Python twin `SPEC_DETAILS` in `scripts/check_standalone_parity.py`).

```typescript
type InteractionType =
  // === Configuration & Study Loading ===
  | 'config_loaded'                // A study was loaded (Load Study, Apply, Game Mode study) — the config actually sent
  | 'settings_opened'              // User opened settings modal
  | 'settings_tab_changed'         // User switched tab within settings modal
  | 'settings_applied'             // User clicked Apply in settings (all params captured)
  | 'settings_cancelled'           // User cancelled/closed settings without applying
  | 'path_picked'                  // User used native file/dir picker
  | 'network_path_changed'         // User committed a new network path in the Header field
  | 'config_file_path_changed'     // User pointed Settings at another config file
  | 'compute_overflow_graph_toggled' // User flipped "Compute overflow graph" (pushed to the backend at once)
  // === Contingency Selection ===
  | 'contingency_element_added'    // User added an element to the pending contingency (multi-select)
  | 'contingency_element_removed'  // User removed an element from the pending contingency
  | 'contingency_applied'          // The pending contingency was committed (Apply, or a Game Mode study)
  | 'contingency_confirmed'        // User clicked OK in a confirmation dialog
  | 'confirmation_cancelled'       // User clicked Cancel in a confirmation dialog
  | 'contingency_selected'         // LEGACY — no longer emitted (replaced by the three contingency_* above)
  // === Two-Step Analysis ===
  | 'analysis_step1_started'       // Step 1 launched (detect overloads)
  | 'analysis_step1_completed'     // Step 1 finished (overloads detected)
  | 'analysis_cancelled'           // User clicked Cancel while the analysis ran
  | 'overload_toggled'             // User toggled an overload checkbox
  | 'monitor_deselected_toggled'   // User flipped "monitor deselected overloads"
  | 'additional_line_to_cut_toggled'  // User added/removed an extra "line to cut"
  | 'analysis_step2_started'       // Step 2 launched (resolve overloads)
  | 'analysis_step2_completed'     // Step 2 finished (actions received)
  | 'prioritized_actions_displayed'// User clicked "Show prioritized actions"
  | 'suggestions_show_more'        // User revealed the next batch of suggested cards ("Show N more")
  | 'suggestions_show_all'         // User revealed every remaining suggested card ("Show all")
  | 'recommender_model_changed'    // User picked a different recommender model
  | 'suggested_actions_cleared'    // User cleared the un-touched suggestions ("Clear")
  // === Action Interactions ===
  | 'action_feed_tab_changed'      // User switched Suggested / Rejected under the feed
  | 'action_selected'              // User clicked an action card
  | 'action_deselected'            // User clicked away / deselected action
  | 'action_favorited'             // User starred an action
  | 'action_rejected'              // User rejected an action (or removed a starred one)
  | 'action_favorite_blocked'      // Game Mode refused a star: the per-study action cap is reached
  | 'action_unfavorited'           // LEGACY — no longer emitted (no gesture un-stars in place)
  | 'action_unrejected'            // LEGACY — no longer emitted (starring a rejected card logs action_favorited)
  | 'manual_search_toggled'        // User opened / closed the Manual Selection dropdown
  | 'manual_action_requested'      // User clicked Simulate on an action of the Manual Selection (with its MW / tap)
  | 'manual_action_simulated'      // A simulated action's card landed in the feed (every simulate path)
  | 'action_mw_resimulated'        // User edited Target MW on a load-shedding / curtailment card and clicked Re-simulate
  | 'pst_tap_resimulated'          // User edited Target Tap on a PST action card and clicked Re-simulate
  // === Combined Actions ===
  | 'combine_modal_opened'         // User opened Combine Actions modal
  | 'combine_modal_closed'         // User closed Combine Actions modal
  | 'combine_modal_tab_changed'    // User switched Computed Pairs / Explore Pairs
  | 'combine_pair_toggled'         // User toggled an action in pair selection
  | 'combine_selection_cleared'    // User cleared the pair selection
  | 'combine_pair_estimated'       // Superposition estimation computed
  | 'combine_pair_simulated'       // Full simulation of combined pair
  | 'combine_single_simulated'     // Simulation of ONE action from Explore Pairs (editable MW)
  // === Compare Actions ===
  | 'compare_modal_opened'         // User opened the Compare Actions table
  | 'compare_modal_closed'         // User closed the Compare Actions table
  | 'compare_modal_sorted'         // User sorted the Compare Actions table by a loading column
  // === State tables (the ▤ of the tabs and of the action cards) ===
  | 'state_table_opened'           // User opened the table of a state (Context, N, N-1, action)
  | 'state_table_state_changed'    // The open table now reads another state, or another action
  | 'state_table_view_changed'     // User switched its view: Flows / Injections / Consigned lines
  | 'state_table_detached'         // The table moved into a window of its own
  | 'state_table_attached'         // User brought it back into the app (floating)
  | 'state_table_closed'           // User closed it, or its state went away
  | 'state_table_sorted'           // User sorted it by a column
  | 'state_table_filtered'         // User changed its filters (logged once the typing pauses)
  | 'state_table_exported'         // User exported the rows shown as CSV
  | 'table_window_moved'           // Manual Selection / Combine moved into its own window, or back
  // === Visualization ===
  | 'diagram_tab_changed'          // User switched tab (context / n / contingency / overflow / action)
  | 'tab_detached'                 // User detached a viz tab into its own browser window
  | 'tab_reattached'               // User reattached a detached viz tab back into the main window
  | 'tab_tied'                     // User tied a detached tab's viewBox to the main window
  | 'tab_untied'                   // User untied a previously-tied detached tab
  | 'view_mode_changed'            // User switched Flows/Impacts mode
  | 'flow_metric_changed'          // User switched MW / Loading % (active power vs loading rate)
  | 'voltage_range_changed'        // User adjusted voltage filter slider
  | 'asset_clicked'                // User clicked a line/asset badge to zoom
  | 'zoom_in'                      // User clicked zoom-in button
  | 'zoom_out'                     // User clicked zoom-out button
  | 'zoom_reset'                   // User clicked zoom reset button
  | 'diagram_view_settled'         // A wheel / drag pan-zoom on an NAD tab settled on a new view
  | 'view_state'                   // The view a study opens in (defaults + kept display preferences)
  | 'inspect_query_changed'        // User typed in search/inspect box (or clicked a VL disk)
  | 'vl_names_toggled'             // User toggled the 🏷 VL labels visibility on an NAD tab
  | 'value_labels_toggled'         // User toggled the Values switch (the branch value labels) on the NAD tabs
  | 'theme_toggled'                // User switched light / dark theme
  | 'smooth_pan_zoom_toggled'      // User changed the Pan/zoom rendering mode (Settings → Configurations)
  // === Context tab ===
  | 'context_layer_toggled'        // User ticked / unticked a legend layer (consignations, 400/225 kV outline)
  | 'context_filter_changed'       // User chose which units (nuclear plants, production sites) the legend draws — by type, and by least load
  | 'context_view_changed'         // User moved the situation map (buttons, wheel, drag, double-click, Zoom to contingency)
  | 'context_mark_cleared'         // User removed the mark a row of the tab's table left on the map
  // === Action Overview Diagram ===
  | 'overview_shown'               // The actions overview (Overflow Analysis & Actions, Geo) became visible
  | 'overview_hidden'              // The actions overview hidden (tab switched / Hierarchical)
  | 'overview_pin_clicked'         // Single-click on a pin → popover opened
  | 'overview_pin_double_clicked'  // Double-click on a pin with no known substation → action drill-down
  | 'overview_popover_closed'      // Popover dismissed (✕ / Escape / outside-click / drill-down)
  | 'overview_zoom_in'             // User clicked overview zoom-in button
  | 'overview_zoom_out'            // User clicked overview zoom-out button
  | 'overview_zoom_fit'            // User clicked overview "Fit" button
  | 'overview_view_settled'        // A wheel / drag pan-zoom on the overview settled on a new view
  | 'overview_inspect_changed'     // User focused or cleared an asset in the overview inspect search
  | 'overview_filter_changed'      // User changed a severity / threshold / action-type filter (any surface)
  | 'overview_unsimulated_toggled' // User toggled the "Show unsimulated" checkbox
  | 'overview_unsimulated_pin_simulated' // User double-clicked an unsimulated pin to kick off its manual simulation
  // === Overflow Analysis Tab ===
  | 'overflow_layout_mode_toggled' // User flipped the Hierarchical / Geo layout switch
  | 'overflow_pins_toggled'        // User flipped the pins toggle (inside the iframe's Action-pins-filters header)
  | 'contingency_pins_toggled'     // User flipped the Contingency tab's Pins switch (action pins on the N-1 NAD)
  | 'sld_overflow_graph_toggled'   // User flipped the SLD's Overflow graph switch (its N-1 sub-tab: the graph's reports)
  | 'overflow_pin_clicked'         // Single-click on an action pin inside the overflow iframe
  | 'overflow_pin_double_clicked'  // Double-click on an action pin → SLD drill-down on the action sub-tab
  | 'overflow_popover_closed'      // The pin's action-card popover was dismissed
  | 'overflow_layer_toggled'       // Layer-toggle gesture inside the overflow iframe sidebar
  | 'overflow_select_all_layers'   // Select-all / Unselect-all link in the overflow iframe sidebar
  | 'overflow_node_double_clicked' // Double-click on an overflow-graph node (either view), or a click on its name / a double-click on its ring in the Geo view → SLD drill-down on its VL
  | 'overflow_loop_selected'       // Click on a line of a null-flow path in the Geo view → its reconnection loop lit, the rest dimmed
  | 'overflow_loop_cleared'        // The selected reconnection loop let go (Show all, Esc, its line again, empty space)
  // === SLD Overlay ===
  | 'sld_overlay_opened'           // An SLD opened (VL double-click, pin, overflow node, feeder name, lever…)
  | 'sld_overlay_tab_changed'      // User switched SLD tab (n / n-1 / action)
  | 'sld_overlay_closed'           // User closed SLD overlay
  | 'sld_feeder_navigated'         // User clicked a feeder name → the far-end VL's SLD
  // === Interactive SLD topology edit (→ manual action) ===
  | 'sld_edit_mode_toggled'        // Edit mode turned on / off (implicit with the SLD opening / closing)
  | 'sld_switch_toggled'           // User clicked a switch to stage an open/close
  | 'sld_injection_staged'         // User staged a load / generator active-power retune
  | 'sld_injection_removed'        // User dropped a staged retune
  | 'sld_maneuver_removed'         // User removed one or more staged maneuvers
  | 'sld_maneuver_focused'         // User focused a single staged switch (maneuver-list row)
  | 'sld_edit_reset'               // User dropped every staged change (Reset)
  | 'sld_topology_simulated'       // The staged topology was simulated → manual-action card
  // === Sidebar / Contingency ===
  | 'sidebar_collapsed_toggled'    // User collapsed / expanded the sidebar shell
  | 'contingency_clear_requested'  // User clicked Clear on the contingency banner
  // === Session Management ===
  | 'session_saved'                // User saved session
  | 'session_reload_modal_opened'  // User opened reload modal
  | 'session_reloaded'             // User selected a session to reload
  // === Game Mode (?game=1) — one log spans the whole game ===
  | 'game_session_started'         // Player clicked ▶ Start session (the log restarts here)
  | 'game_study_started'           // A study starts loading (its start/complete pair opens)
  | 'game_study_ready'             // …loaded: the timer starts (completion)
  | 'game_study_load_failed'       // …failed to load (completion)
  | 'game_study_committed'         // Player clicked Next study → or Terminate (or the timer ran out)
  | 'game_solution_logged'         // The shared solution base answered (novelty / bonus) (completion)
  | 'game_session_finished'        // Last study committed, Terminate, or "Finish with N results"
  | 'game_session_quit'            // Quit (HUD / loading screen) or ↺ New session (results screen)
  | 'game_log_exported'            // Player downloaded a results file (JSON / CSV / interaction log)
  | 'game_hints_shown'             // The beginner-assistance levers shown for the study
  | 'game_hints_panel_toggled'     // Player collapsed / expanded the 💡 hints panel
  | 'game_hint_lever_activated';   // Player clicked (inspect) / double-clicked (simulate) a lever hint
```

---

## Replay Contract: Required Details Per Event Type

Each event's `details` field contains **all parameters needed to replay** the user action. The element fields below (`element`, `overloads_found`, `asset_name`, `vl_name`, `voltage_level_id`, …) are element ids in the app; the log writes them by name, with the ids in the entry's `ids` (see [Elements by name](#elements-by-name)).

### Configuration & Study Loading

| Event | Details | Replay Action |
|-------|---------|---------------|
| `config_loaded` | `{ network_path, action_file_path, layout_path, output_folder_path, min_line_reconnections, min_close_coupling, min_open_coupling, min_line_disconnections, min_pst, min_load_shedding, min_renewable_curtailment_actions, min_redispatch, allowed_action_types, n_prioritized_actions, lines_monitoring_path, monitoring_factor, pre_existing_overload_threshold, ignore_reconnections, pypowsybl_fast_mode, model, compute_overflow_graph, n_initial_suggestions? }` — the config request **actually sent** to `/api/config` (plus `output_folder_path` and `n_initial_suggestions`, which it does not carry). Built from that request, not from the Settings form: a config file loaded in the same gesture, or a Game Mode study, has not reached the React state yet (before 2026-11 the event could log the previous study's paths). Recorded once the study is loaded. | Click "Load Study" with these config values |
| `settings_opened` | `{ tab: 'paths'\|'recommender'\|'configurations' }` | Click gear icon |
| `settings_tab_changed` | `{ from_tab: 'paths'\|'recommender'\|'configurations', to_tab: 'paths'\|'recommender'\|'configurations' }` — only emitted when `from_tab !== to_tab` | Click tab in settings modal |
| `settings_applied` | Same payload as `config_loaded` (full settings snapshot, including `model` and `compute_overflow_graph`). Treated as a wait-point: the replay agent must wait for the network reload to finish before proceeding. | Fill all fields → click Apply |
| `settings_cancelled` | `{}` | Click Cancel / close settings |
| `path_picked` | `{ type: 'file'\|'dir', path: string }` — the setter (network/action/layout/output/monitoring) is implicit from the preceding UI sequence (the settings modal field focused before the picker opened). | Click file picker → select path |
| `network_path_changed` | `{ path: string }` — the Header's network-path field committed (blur or 📄 picker); logged once per new path. A study already loaded then opens the "Change Network?" dialog (`contingency_confirmed` / `confirmation_cancelled`). | Type a path in the Header field → leave it |
| `config_file_path_changed` | `{ path: string }` — Settings → Configurations pointed at another config file; every setting is reloaded from it. Logged only when the path changes. | Edit the config-file path → leave it (or pick a file) |
| `compute_overflow_graph_toggled` | `{ enabled: boolean }` — the Recommender tab's "Compute overflow graph" box. Pushed to the backend at once with the model (`POST /api/recommender-model`), Apply or not. | Tick / untick the box |

> **Note on new recommender thresholds**: `min_load_shedding` and `min_renewable_curtailment_actions` were introduced alongside the new `loads_p` / `gens_p` power-reduction action format. They MUST be present in both `config_loaded` and `settings_applied` details so a replay agent can set the thresholds before loading the study. Older logs that predate these fields will be replayed with the backend defaults (`0.0`).

> **Note on `n_initial_suggestions`** (optional): how many suggested cards the action feed lists after "Show prioritized actions" — the progressive reveal of the suggestions, see `docs/features/action-overview-diagram.md`. A display setting (never sent to `/api/config`), but part of both payloads so a replay starts from the same number of listed cards. Older logs that predate it replay with the agent's own setting (default `3`).

> **Note on `require_first_guess`** (optional): whether "Show prioritized actions" stays locked until the operator has added an action of their own (a "first guess"). A display setting (never sent to `/api/config`), part of both payloads so a replay knows it must make a first guess before `prioritized_actions_displayed`. Older logs that predate it replay with the agent's own setting (default off). The Game Mode's per-session lock is not part of the payload — it is the session's, not the operator's setting.

> **Note on pluggable recommender model**: `model` (the string id of the selected recommender, e.g. `"expert"`, `"random"`, `"random_overflow"`) and `compute_overflow_graph` (boolean — whether step 1 must regenerate the overflow analysis graph) were added with the pluggable recommendation model feature. Both fields are now part of every `config_loaded` and `settings_applied` payload so a replay agent can reproduce the exact model + step-1 configuration the operator chose. Older logs that predate these fields fall back to `"expert"` and `true` respectively on replay (matching the historical hard-coded behaviour). See [`docs/backend/recommender_models.md`](../backend/recommender_models.md) for the full model contract and how to plug a third-party model.

### Contingency Selection

| Event | Details | Replay Action |
|-------|---------|---------------|
| `contingency_element_added` | `{ element: string }` — an element added to the pending (multi-element, N-K) contingency. | Pick an element in the contingency selector |
| `contingency_element_removed` | `{ element: string }` | Remove an element from the selector |
| `contingency_applied` | `{ elements: string[], source?: 'game' }` — the pending contingency committed. `source: 'game'` when a Game Mode study arms it (no gesture: it comes with `game_study_started`). | Click Apply under the selector |
| `contingency_confirmed` | `{ type: 'contingency'\|'loadStudy'\|'applySettings'\|'changeNetwork', pending_branch?: string, pending_network_path?: string }` — `type` identifies which confirmation dialog the user clicked OK on (contingency-change / reload-study / apply-settings / change-network-path). `pending_branch` is only populated for `type: 'contingency'`, `pending_network_path` for `type: 'changeNetwork'`. | Click OK in confirmation dialog |
| `confirmation_cancelled` | `{ type }` — same `type` as above (and `'clearSuggested'`): the user backed out. A `changeNetwork` cancel restores the loaded study's path in the Header. | Click Cancel in confirmation dialog |
| `contingency_selected` | *Legacy, no longer emitted* — `{ element: string }`. Replaced by `contingency_element_added` / `_removed` + `contingency_applied` with the multi-element contingency. Kept in the union to read older logs. | — |

### Two-Step Analysis

| Event | Details | Replay Action |
|-------|---------|---------------|
| `analysis_step1_started` | `{ element: string }` | Click "Detect Overloads" |
| `analysis_step1_completed` | `{ element, overloads_found: string[], can_proceed: bool, message: string }` — also recorded when `can_proceed` is false (the run stops there, `message` says why). A start with no completion means the run was cancelled (`analysis_cancelled`) or failed. (Until 2026-11 the event carried only `{ can_proceed, overloads_detected }`.) | *(wait point — agent waits for API response)* |
| `analysis_cancelled` | `{}` — the Cancel button while step 1 or step 2 runs; no `*_completed` follows. | Click Cancel under Analyze & Suggest |
| `overload_toggled` | `{ overload: string, selected: bool }` | Click checkbox for overload (or double-click the overload in the sticky summary) |
| `monitor_deselected_toggled` | `{ enabled: boolean }` — the "monitor deselected overloads" switch of the overload info bubble; the value also rides in the next `analysis_step2_started`. | Flip the switch in the overloads ? bubble |
| `additional_line_to_cut_toggled` | `{ line: string, selected: bool }` | Add/remove an extra "line to cut" beyond the detected overloads |
| `analysis_step2_started` | `{ element, selected_overloads: string[], all_overloads: string[], monitor_deselected: bool, additional_lines_to_cut?: string[] }` | Click "Resolve Selected Overloads" |
| `analysis_step2_completed` | `{ n_actions: number, action_ids: string[], dc_fallback: bool, message: string, pdf_url: string\|null, active_model: string\|null, compute_overflow_graph: boolean\|null }` — `active_model` echoes the recommender id that actually produced the action set on the backend; `compute_overflow_graph` echoes whether the overflow analysis graph was generated for this run. Both are sourced from the final `result` event of the step-2 NDJSON stream, `pdf_url` from it or the earlier `pdf` event. (Until 2026-11 the event carried only `n_actions`.) | *(wait point)* |
| `prioritized_actions_displayed` | `{ n_actions: number }` — the number of actions found (the subtitle under the button). Pressed while step 2 still runs, the number assessed so far: the event then precedes `analysis_step2_completed`, whose `action_ids` are those on display once the run ends. A replay that waits for the completion before clicking ends on the same display | Click the **📊 Show prioritized actions** button (labelled "Display N prioritized actions" before the progressive reveal) |
| `suggestions_show_more` | `{ step: number, n_shown: number }` — the Suggested Actions list reveals its cards progressively (first `n_initial_suggestions` cards after the display). `step` is the batch the button reveals (the **Suggestions Shown at First** setting); `n_shown` is the number of suggested cards listed after the click. A pin click / selection that reveals one hidden card logs no event of its own: it follows from `overview_pin_clicked` / `overflow_pin_clicked` / `action_selected`. | Click **Show N more** under the Suggested Actions list (or in the Compare Actions table's footer — same handler) |
| `suggestions_show_all` | `{ n_shown: number }` — every suggested card is listed after the click. | Click **Show all** under the Suggested Actions list (or in the Compare Actions table's footer — same handler) |
| `recommender_model_changed` | `{ model: string, source?: 'action_feed' \| 'settings' }` — `model` is the new recommender registry id the operator selected. `source` identifies which dropdown changed: the selector above the Analyze & Suggest button (`'action_feed'`) or the Settings → Recommender tab (`'settings'` — logged since 2026-11 only; older logs have no event for that dropdown). The change is pushed to the backend via `POST /api/recommender-model` so the **next** analysis run uses it — replay must therefore emit this event *before* the following `analysis_step2_started`. | Pick a model in the dropdown above Analyze & Suggest, or in Settings → Recommender |
| `suggested_actions_cleared` | `{ n_cleared: number }` — `n_cleared` is the count of recommender suggestions removed from the feed (those the operator had NOT starred / rejected / manually added — those are kept). Fired only after the operator confirms the "Clear Suggestions?" dialog. Does not re-run the analysis on its own. | Click the **Clear** button under the Suggested Actions tab header → confirm the dialog |

### Action Interactions

| Event | Details | Replay Action |
|-------|---------|---------------|
| `action_feed_tab_changed` | `{ tab: 'prioritized' \| 'rejected' }` | Click Suggested Actions / Rejected Actions under the feed |
| `action_selected` | `{ action_id: string }` | Click action card |
| `action_deselected` | `{ previous_action_id: string }` | Click elsewhere / select null |
| `action_favorited` | `{ action_id: string }` | Click star icon (or the star on the action's row of the Compare Actions table — same handler) |
| `action_rejected` | `{ action_id: string }` — the ✕ of a card: rejects a suggestion, or removes a starred action from the selection (it then sits with the rejected ones). | Click reject icon (or the cross on the action's row of the Compare Actions table — same handler) |
| `action_favorite_blocked` | `{ action_id: string, max_actions: number }` — Game Mode refused the star: the study's action cap is reached (the player is told to un-star one first). | Click star icon past the cap |
| `action_unfavorited` / `action_unrejected` | *Legacy, no longer emitted* — the card hides the star once starred and the ✕ once rejected; starring a rejected card logs `action_favorited`, removing a starred one logs `action_rejected`. Kept in the union to read older logs. | — |
| `manual_search_toggled` | `{ open: boolean }` — the **+ Manual Selection** dropdown / score table opened or closed (button, ✕, outside click). | Click + Manual Selection |
| `manual_action_requested` | `{ action_id: string, target_mw: number\|null, target_tap: number\|null }` — the Simulate click in the Manual Selection, with the MW / tap the score table lets the operator set first (`null` = the backend default). Wait-point: `manual_action_simulated` follows once the card is in; none follows when the simulation fails. | Search action (or edit its Δ MW / tap) → click Simulate |
| `manual_action_simulated` | `{ action_id: string, origin?: string, max_rho?: number\|null, max_rho_line?: string\|null }` — a simulated action's card landed in the feed. Emitted by **every** simulate path once it succeeds (Manual Selection, un-simulated pin double-click, SLD edit, Game Mode lever), after the gesture's own event (`manual_action_requested`, `overview_unsimulated_pin_simulated`, `sld_topology_simulated`, `game_hint_lever_activated`). `origin` is the card's provenance (`'user'` or the recommender model id that scored it), `max_rho` / `max_rho_line` its outcome. | *(wait point — informational)* |
| `action_mw_resimulated` | `{ action_id: string, target_mw: number }` — the raw user-entered MW value (backend may clamp). Wait-point: the action card updates with new `rho_after`, `load_shedding_details` / `curtailment_details`. The action stays in its current bucket (suggested vs. manual). | Edit Target MW input on a load-shedding or curtailment card → click Re-simulate |
| `pst_tap_resimulated` | `{ action_id: string, target_tap: number }` — the raw user-entered tap integer. Backend clamps to `[low_tap, high_tap]`. Wait-point: same as MW re-simulation but the `pst_details.tap_position` is updated instead. | Edit Target Tap input on a PST card → click Re-simulate |

### Combined Actions

| Event | Details | Replay Action |
|-------|---------|---------------|
| `combine_modal_opened` | `{}` | Click "Combine Actions" button |
| `combine_modal_closed` | `{}` | Close modal |
| `combine_modal_tab_changed` | `{ tab: 'computed' \| 'explore' }` | Click Computed Pairs / Explore Pairs |
| `combine_pair_toggled` | `{ action_id: string, selected: bool }` | Toggle checkbox in pair selection |
| `combine_selection_cleared` | `{}` | Click Clear selection in Explore Pairs |
| `combine_pair_estimated` | `{ action1_id, action2_id, estimated_max_rho: number, estimated_max_rho_line: string }` | *(auto after pair selected — wait point)* |
| `combine_pair_simulated` | `{ combined_id: string, action1_id, action2_id, simulated_max_rho: number\|null }` | Click "Simulate" on pair row |
| `combine_single_simulated` | `{ action_id: string, target_mw: number\|null, simulated_max_rho: number\|null }` — one action of the Explore Pairs table simulated alone, with its editable MW (before 2026-11 it was logged as a `combine_pair_simulated` with no `action2_id`). | Edit the MW of a row → click Simulate |

### Compare Actions

| Event | Details | Replay Action |
|-------|---------|---------------|
| `compare_modal_opened` | `{ n_actions: number }` — the rows the table lists: the feed's selected cards, the suggestions revealed so far and the rejected ones. | Click **Compare** on the right of the *Remedial Actions* title |
| `compare_modal_closed` | `{}` — ✕, Close, Escape or a click on the backdrop. | Close the table |
| `compare_modal_sorted` | `{ column: 'overload' \| 'max', direction: 'asc' \| 'desc' }` — the table sorted by the loading of the contingency's overloaded line still the most loaded (`overload`) or by the max loading (`max`); a first click sorts ascending, a second one flips it. Each opening starts sorted by `max` ascending, the feed's own order — a sort does not carry over to the next opening. | Click the column's *Loading* header |

### State tables (the ▤ of the tabs and of the action cards)

One window reads the state of a tab ([`state-tables.md`](state-tables.md)).
Every event says which one is on screen: `state` ∈ `context`, `n`,
`contingency`, `action`; `view` ∈ `flows`, `injections`, `consignations`
(the Context tab's *Consigned lines*); `action_id`, the action whose result
is read, `null` for the other states — written `…` below.

| Event | Details | Replay Action |
|-------|---------|---------------|
| `state_table_opened` | `{ state, view, action_id }` — the table opens on that state: a tab's **Table** pictogram, which brings the tab into view, or an action card's, which views the card. `view` is the state's first one (`flows`; `injections` for `context`). | Click **▤** on the tab, or in the action card's rail |
| `state_table_state_changed` | `{ state, view, action_id }` — the open table now reads that state: the one pressed in its title, ▤ of another tab or of another card, or, on an action, the card now on view. `view` stays the one the operator picked or worked in where the state has it, else it is the state's first. | Press the state in the table's title, or view that action's card |
| `state_table_view_changed` | `{ state, view, action_id }` — the other view of the same state. | Click **Flows** / **Injections** / **Consigned lines** |
| `state_table_detached` | `{ …, auto: bool }` — **⧉ Own window**: the table moves into a browser window of its own (another screen, beside the app). `auto: true` — no gesture: it opened there by itself, *Tables beside the app* on (the free part of the app's screen, else the other screen). | Click **⧉ Own window** (none with `auto`) |
| `state_table_attached` | `{ … }` — **⇲ Back into the app**: the table floats over the network visualisation again. | Click **⇲ Back into the app** |
| `state_table_closed` | `{ … }` — ✕ in its title bar, the tab's ▤ again, its own window closed, or its state gone (another study, the contingency cleared, the action out of the feed). A row click does not close it: it shows the element on the state's tab, logged as an `asset_clicked`. | Close the table |
| `state_table_sorted` | `{ …, column: string, direction: 'asc' \| 'desc' }` — `column` ∈, for `flows`: `name`, `kind`, `kv`, `vl1_name`, `region1`, `country1`, `vl2_name`, `region2`, `country2`, `p_before`, `p_after`, `p_delta`, `loading_before`, `loading_after`, `loading_delta`; for `injections`: `name`, `type`, `vl_name`, `region`, `country`, `kv`, `status`, `p_before`, `p_after`, `p_delta`, `target`, `p_min`, `p_max`, `p_share`; for `consignations`: `flows`' down to `country2`, then `rating_mva`, `limit_a`, `circuits`. A first click sorts a figure largest first (flows, powers and changes by their amplitude), a text A → Z; a second one flips it. Each opening starts on the view's own sort: `loading_delta` for an action's flows, `loading_after` for another state's; `p_delta` for injections beside another state's, `p_after` for a state on its own; `rating_mva` — all `desc`. | Click the column's header |
| `state_table_filtered` | `{ …, text: { [column]: string }, picks: { [column]: string[] }, thresholds: { [column]: string }, options: string[] }` — the whole filter state of the view, logged once the operator pauses (0.8 s), not per keystroke: the words typed under *Branch* / *Injection* / *Consigned* and a *Substation*; the values picked under the other columns — *Type* (`line`, `transformer`, `pst`, `transformer3`, `tie_line`, `dangling`, `hvdc`; an injection's `nuclear`, `gas`, …, `load`), *kV*, *Region*, *Ctry*, *Status* (`in_service`, `lost`, `back`, `disconnected`, `off_voltage`), *Circuits left* —, and under `family` the injections' All / Production / Consumption / Exchanges (none, or one of `production`, `consumption`, `exchange`); the threshold under a figure — `50`, `+5`, `-5`, `<20`, see [`state-tables.md`](state-tables.md#filters-sort-export--alike-in-the-three-views); and the toolbar's boxes ticked: `either_end` (*End filters match either end*), `cross_border` (*Cross-border only*). The filters of a view carry over to the next state and the next opening, until another study. | Set the filters to this state |
| `state_table_exported` | `{ …, n_rows: number }` — the rows shown, downloaded as CSV. | Click **Export CSV** |

**Older logs** (21–22 December 2026) name the action card's Table alone, with
`branch_table_*` events: replay each as the `state_table_*` one of the same
name with `state: 'action'`, `view: 'flows'` — `branch_table_action_changed` as
`state_table_state_changed`. In `branch_table_filtered`, `kinds`, `voltages`
and `zones` are today's `picks` (`kind`, `kv` as strings, `region1`…), and
`either_end` / `cross_border` its `options`.

### Table windows (Manual Selection, Combine Actions)

| Event | Details | Replay Action |
|-------|---------|---------------|
| `table_window_moved` | `{ window: 'manual_selection' \| 'combine', detached: bool, auto: bool }` — the Manual Selection table window (once the analysis has scored actions) or Combine Actions moved into a browser window of its own (`detached: true`, **⧉ Own window**) or back into the app (`false`, **⇲ Back into the app**). `auto: true` — no gesture: it opened there by itself, *Tables beside the app* on (the free part of the app's screen, else the other screen). Their opening and closing keep their own events (`manual_search_toggled`, `combine_modal_opened` / `_closed`). | Click the window's **⧉ Own window** / **⇲ Back into the app** (none with `auto`) |

### Visualization

| Event | Details | Replay Action |
|-------|---------|---------------|
| `diagram_tab_changed` | `{ tab: TabId }` — the destination tab the user clicked (`'context' \| 'n' \| 'contingency' \| 'overflow' \| 'action'`, in the tab bar's order: `'overflow'` is **Overflow Analysis & Actions**, `'action'` **Remedial action**). Also logged by the selected action's ✕ chip (`'overflow'`, after closing the action) and the Remedial action tab's empty-state button. **Older logs** (before 2026-12): `{ tab: 'action' }` while no action was selected opened the Remedial action overview, now the Overflow Analysis & Actions tab's Geo view — replay it as `{ tab: 'overflow' }`; with an action selected it still means the Remedial action tab. | Click tab button |
| `tab_detached` | `{ tab: TabId }` — the tab moved into a secondary browser window. Wait-point: the popup must be open and the portal target mounted before the next event can be replayed. Replay agents that cannot script a real popup should skip this event and keep the content in the main window. | Click the "Detach" button on a tab header |
| `tab_reattached` | `{ tab: TabId }` | Click the "Reattach" badge in the popup (or "Reattach" in the main window placeholder) |
| `tab_tied` | `{ tab: TabId }` — starts mirroring the detached tab's viewBox one-way into the main window's active tab. | Click "Tie" on a detached tab header |
| `tab_untied` | `{ tab: TabId }` — stops mirroring. Also fired automatically when a tied tab is reattached. | Click "Untie" on a detached tab header |
| `view_mode_changed` | `{ mode: 'network'\|'delta', tab: TabId, scope: 'main'\|'detached'\|'sld' }` — Flow/Impacts is now per-tab AND per-window: toggling in a detached popup only affects that popup's tab. `scope: 'sld'`: switched from the SLD overlay's header (`tab` = its sub-tab, `contingency` or `action`) — the mode of the window the SLD shows in, whatever the tab: `window` names the detached tab whose window it is (its own mode — a Network (N) window's too, which only its SLD reads), `null` the main window. Never for the N tab, which has no Impacts (the reference state). (Before 2026-12 an SLD always showed in the main window, and these carried no `window`.) | Click Flows/Impacts toggle (`sld-view-mode-*` in the SLD) |
| `flow_metric_changed` | `{ metric: 'p'\|'loading', tab: TabId, scope: 'main'\|'detached'\|'sld' }` — active power (MW) vs loading rate (% of the permanent limit), orthogonal to Flows/Impacts and scoped the same way (per tab, per window). `scope: 'sld'`: switched from the SLD overlay's header (`tab` = its sub-tab, `n` included) — the metric of the window the SLD shows in, whatever the tab (`window`: the detached tab whose window it is, `null` the main one). | Click MW / Loading % toggle (`sld-flow-metric-*` in the SLD) |
| `voltage_range_changed` | `{ min: number, max: number }` (kV) | Drag voltage slider |
| `asset_clicked` | `{ action_id: string, asset_name: string, tab: 'context'\|'n'\|'contingency'\|'action' }` — `tab` is the destination tab for the zoom. When the click comes from the sticky contingency / overloads sidebar (`handleZoomOnActiveTab`), `tab` is set to the **currently active** diagram tab and `action_id` is the empty string — meaning "zoom this asset in place without switching tabs". A row of a state table logs it too, `tab` its state: an injection by its voltage level (`asset_name`) on the network diagrams; on the map (`tab: 'context'`), by its own id, its mark staying until another row or its ✕ — and the network tab opened next is framed on it (on its voltage level for an injection). | Click a rho-line badge, a sticky contingency / overload link, or the row of a state table |
| `zoom_in` | `{ tab: TabId }` | Click + button |
| `zoom_out` | `{ tab: TabId }` | Click - button |
| `zoom_reset` | `{ tab: TabId }` | Click reset button |
| `view_state` | `{ view_mode: 'network', sld_overflow_graph: false, flow_metric: 'p', show_values: true, show_vl_names: true, theme: 'light' \| 'dark', pan_zoom_mode: 'canvas'\|'off'\|'gpu'\|'bitmap', sidebar_collapsed: boolean, detached_tabs: TabId[], contingency_pins: boolean, sld_in_detached_window?: boolean, tables_beside_app?: boolean, other_screen?: boolean }` — not a gesture: the view a study opens in, recorded when a study load (or a session reload) resets the view to its defaults (`diagrams.resetViewDefaults` — Flows, MW, Values, VL names, the SLD's N-1 sub-tab out of its Overflow graph mode, the detached windows' own view; the action filters and the Context map's layers reset with it) together with the display preferences that outlive a study — `contingency_pins` is the setting *Action pins on the Contingency tab as they appear* (on by default): whenever pins appear (`result.actions` or scored un-simulated actions, from none), the tab's Pins switch goes back to it, without a log entry — a replay applies the same rule; `sld_in_detached_window` is the setting *Single-line diagrams in the detached window they are opened from* (on by default; absent from older logs). `tables_beside_app` is the setting *Tables beside the app* (on by default: the table windows open in the free part of the app's screen, else on another screen) and `other_screen` whether the desktop has a second screen (`screen.isExtended`) (both absent before 2026-12-22). It heads each study's log (just after `settings_applied` on Apply), so a replay sets that view up before anything else. | Set the view and preferences to these values |
| `diagram_view_settled` | `{ tab: 'n'\|'contingency'\|'action', x, y, w, h }` — the viewBox (user units, rounded to 0.01) a wheel / drag pan-zoom leaves, once it settles (the canvas proxy's pause, or the wheel debounce / mouse-up). One event per gesture; none when the gesture ends where it started, none for programmatic views (buttons, auto-zoom, Inspect — they have their own events). | Wheel / drag the NAD to that viewBox |
| `inspect_query_changed` | `{ query: string, target_tab?: TabId, source?: 'vl_disk' }` — `target_tab` names the tab the query zooms (the Inspect field of the diagram panel always sends it). `source: 'vl_disk'` when a click on a voltage-level disk set it. | Type in search box (or click the VL disk) |
| `vl_names_toggled` | `{ show: boolean }` — new visibility state of the `🏷 VL` toggle (default ON). Toggles the `nad-hide-vl-labels` CSS class on every NAD tab; while hidden, the labels remain reachable via the per-disk hover tooltip injected by `attachVlInteractions` (`utils/svg/vlInteractions.ts`). On a large grid the readable names `VlLabelLayer` draws follow the same switch ([`vl-name-labels.md`](vl-name-labels.md)). | Click `🏷 VL` next to the bottom-left Inspect field. |
| `theme_toggled` | `{ theme: 'light' \| 'dark' }` | Click the theme toggle in the Header |
| `smooth_pan_zoom_toggled` | `{ enabled: boolean, mode: 'canvas'\|'off'\|'gpu'\|'bitmap' }` — `enabled` is `mode !== 'off'`. | Settings → Configurations → Pan/zoom rendering |
| `value_labels_toggled` | `{ show: boolean }` — new state of the `Values` switch (default ON): the value labels the branch-label layer writes on the branches. Off, none at all (a lighter reading): the colours and the hover tooltip stay. Every NAD tab and window alike. | Flip the `Values` switch under the top-right view toggles. |

### Context tab

| Event | Details | Replay Action |
|-------|---------|---------------|
| `context_layer_toggled` | `{ layer: 'consignations' \| 'network', voltage?: '400 kV' \| '225 kV', visible: boolean }` — a legend box of the situation map. Ticking a `network` voltage also reads the outline once (`GET /api/context-map/network`). (`'nuclear'` and `'sites'` were boxes of earlier builds: the units are now filtered from the colour key, below.) | Tick / untick the box in the bottom-left legend |
| `context_filter_changed` | `{ kind: 'toggle' \| 'solo' \| 'select_all' \| 'unselect_all' \| 'min_load', filiere?: ContextFiliere, shown: ContextFiliere[], min_load: number }` — a gesture on the legend that picks which units (nuclear plants and production sites) the map draws. The map opens on the overview, no unit drawn. `toggle` = a click on a type's row (show it, or hide it again), `solo` = a double-click (that type alone, or every type when it already was), `select_all` / `unselect_all` = the links above the key, `min_load` = the slider under the key — the least load, output over capacity, a site must have to be drawn (a drag is logged once, 400 ms after its last move); `filiere` is the row's type (absent for the links and the slider). `shown` is the set of types shown once the gesture is done (in the pies' order) and `min_load` the slider's value in % (0–100), so a replay sets the whole filter whatever the state before. | Click / double-click the type's row, the *Select all* / *Unselect all* link, or drag the slider, in the bottom-left legend |
| `context_view_changed` | `{ gesture: 'zoom_in' \| 'zoom_out' \| 'reset' \| 'wheel' \| 'drag' \| 'focus_highlights', x, y, w, h }` — the map's viewBox after the gesture (its own frame, rounded to 0.01). `reset` = the 🔍 Unzoom button or a double-click on the map; `focus_highlights` = **Zoom to contingency**; a wheel burst is logged once it pauses (400 ms), a drag on release. The automatic framing on a new contingency is not logged. | Use that control, or wheel / drag the map to that viewBox |
| `context_mark_cleared` | `{}` — the ✕ of *From the table: …*, the element a row of the tab's [table](state-tables.md#on-the-context-map) marked on the map (that click is an `asset_clicked` with `tab: 'context'`; the framing it does is not logged apart). | Click the ✕ of the card under the summary |

### Action Overview Diagram

The actions overview is the **Overflow Analysis & Actions tab's Geo view** (its default) since 2026-12 — before, the Remedial action tab showed it while no action was selected. Its events kept their names and details; a replay of an older log drives them on the Geo view (see `diagram_tab_changed`).

| Event | Details | Replay Action |
|-------|---------|---------------|
| `overview_shown` | `{ has_pins: boolean, pin_count: number }` — the overview became visible. `pin_count` is 0 before the first analysis runs (or with the pins off). | Switch to Overflow Analysis & Actions in Geo (older logs: the Remedial action tab with no card selected). |
| `overview_hidden` | `{}` — the overview went off screen: another tab, or Hierarchical. | Switch tab / layout (older logs: select an action card). |
| `overview_pin_clicked` | `{ action_id: string }` — a single click opened the floating ActionCard popover next to the pin. | Click a pin once (popover preview). |
| `overview_pin_double_clicked` | `{ action_id: string }` — a double-click on a pin whose substation is unknown opened the action on the Remedial action tab (drill-down). A pin with a known substation opens its post-action SLD instead, logged `overflow_pin_double_clicked` (before 2026-12 every overview double-click drilled down). Cancels any pending single-click popover. | Double-click a pin. |
| `overview_popover_closed` | `{ reason: 'close_button' \| 'escape' \| 'outside_click' }` — the popover was dismissed. A pin double-click or a click on the popover's card (`action_selected`) closes it without this event. | Close the popover via ✕, Escape, or clicking outside. |
| `overview_zoom_in` | `{}` | Click the overview `+` zoom button. |
| `overview_zoom_out` | `{}` | Click the overview `-` zoom button. |
| `overview_zoom_fit` | `{}` — resets the viewBox to the auto-fit rectangle (contingency + overloads + pins + the overflow graph). | Click the overview `Unzoom` button. |
| `overview_view_settled` | `{ x, y, w, h }` — as `diagram_view_settled`, for the overview's own pan/zoom. | Wheel / drag the overview to that viewBox |
| `overview_inspect_changed` | `{ query: string, action: 'focus' \| 'cleared' }` — `focus` means the typed query matched an exact equipment id and the view zoomed onto it. `cleared` means the query was emptied and the view returned to the fit rectangle. Intermediate keystrokes that don't match are not logged. | Type in the overview inspect field or clear it. |
| `overview_filter_changed` | `{ kind: 'category' \| 'category_solo' \| 'threshold' \| 'action_type' \| 'combined_only' \| 'overflow_iframe', category?: ActionSeverityCategory, enabled?: boolean, threshold?: number, action_type?: ActionTypeFilterToken, filters?: ActionOverviewFilters, scope?: 'manual_search' \| 'combine_modal' }` — the discriminator `kind` says which control changed. On the severity ring (`ActionFilterRings`) a **single click solos** a category (`category_solo` + `category`: only that outcome, or all of them back when it was already alone — derived from the state, so no flag) and a **double click toggles** it (`kind: 'category'` + `category` + `enabled`). `threshold` = the Max-loading spinner, `action_type` = the action-type ring, `combined_only` (+ `enabled`) = the Combined-only checkbox of the overview or of the Overflow tab's Geo layers panel, `overflow_iframe` (+ `filters`, the whole new filter set to apply as is) = any change inside the Overflow Analysis iframe sidebar. `scope` is set when the rings drive a **local** filter — the Manual Selection dropdown (`manual_search`) or the Combine Actions modal (`combine_modal`): a replay applies it there, NOT to the shared filters of the feed and the pins (absent = shared). `categories_bulk` is documented by older logs only. (Before 2026-11 `overflow_iframe` carried no `filters`, and local rings were indistinguishable from the shared ones.) | Click a severity / action-type pictogram, edit the Max-loading input, click Combined only, OR change any of those in the Overflow Analysis iframe sidebar / the Manual Selection / the Combine modal. |
| `overview_unsimulated_toggled` | `{ enabled: boolean }` — new state of the **Show unsimulated** checkbox. Drives the dashed grey "?" pin layer on both the Action Overview NAD and (gated on the same flag) the Overflow Analysis iframe. | Click the **Show unsimulated** checkbox in the Action Overview filters, the iframe filters panel or the Overflow tab's Geo layers panel. |
| `overview_unsimulated_pin_simulated` | `{ action_id: string }` — the action a double-click kicked off a manual simulation for. Emitted by both views of the Overflow Analysis & Actions tab — Geo, and the hierarchical iframe (which forwards the gesture via `cs4g:overflow-unsimulated-pin-double-clicked`). Wait-point: the simulated action eventually appears in the Action Feed and replaces the dashed pin with a coloured one; the operator stays on the tab (its action selected, the Remedial action tab glowing until visited — no `diagram_tab_changed`). | Double-click an unsimulated pin on either view. |

### Overflow Analysis Tab

The Overflow Analysis & Actions tab (Overflow Analysis before 2026-12). Its hierarchical iframe forwards user gestures to the parent React app via `postMessage`, where they are recorded as the events below. See `docs/features/interactive-overflow-analysis.md` §8 for the full message-routing contract.

| Event | Details | Replay Action |
|-------|---------|---------------|
| `overflow_layout_mode_toggled` | `{ to: 'hierarchical' \| 'geo' }` — Geo is where the tab opens (and comes back to at each new contingency), so older logs, from before 2026-12, started from Hierarchical; the corresponding `_completed` event carries `{ to, cached: boolean }` (or `{ to, error: string }` on failure). Wait-point: the iframe URL refreshes once the backend regenerates / serves the requested layout. | Click the Hierarchical / Geo layout switch on the Overflow Analysis tab. |
| `overflow_pins_toggled` | `{ enabled: boolean }` — new state of the canonical pins toggle. The toggle lives in the **iframe's Action-pins-filters header** (the standalone `📌 Pins` toolbar button was retired); the iframe posts `cs4g:overflow-pins-toggled` to the parent, which flips `overflowPinsEnabled` and re-broadcasts the `cs4g:pins` payload. When `enabled === true` the action pin layer becomes visible AND the threshold / show-unsim / combined-only inputs lose their disabled styling. Disabled while there is no action to pin; default ON since 2026-12 (OFF before), back on with each study. The Geo view's panel has the same toggle. | Click the pins on/off checkbox inside the iframe's "Action pins filters" header on the Overflow Analysis tab. |
| `sld_overflow_graph_toggled` | `{ enabled: boolean }` — the SLD's N-1 sub-tab in its **Overflow graph** mode (header switch, offered once the analysis has an overflow graph): each branch feeder reads its line's report in the graph — the flow it takes over (`+`) or sheds (`−`) when the lines the graph cut are cut — in the graph's colours, the MW / Loading % and Flows / Impacts switches greyed meanwhile. Not logged when an SLD opening sets it (see `sld_overlay_opened`); kept until switched off, the next opening or the next study (`view_state.sld_overflow_graph`). | Click *Overflow graph* in the SLD header (N-1). |
| `contingency_pins_toggled` | `{ enabled: boolean }` — the action pins on the Contingency (N-1) tab, shown or hidden by its **Pins** switch (top right, under Values), which appears once there are pins (an analysis, a manual simulation). It overrides the setting *Action pins on the Contingency tab as they appear* (`view_state.contingency_pins`) until pins appear again (from none: a new contingency's analysis, a reload) or the next study. The pins themselves log as on the Geo view (`overview_pin_clicked`, `overview_pin_double_clicked`, `overview_unsimulated_pin_simulated`, `overview_popover_closed`). | Click the Pins switch on the Contingency tab. |
| `overflow_pin_clicked` | `{ actionId: string }` — single click on an action pin inside the iframe. The Action Feed scrolls to the matching card AND a floating `ActionCardPopover` opens anchored on the pin. Does NOT switch the active main tab. | Click a pin once on the Overflow Analysis tab. |
| `overflow_popover_closed` | `{ reason: 'close_button' \| 'escape' \| 'outside_click' }` — the action-card popover a pin click opened was dismissed (activating its action logs `action_selected` instead). | Close the popover |
| `overflow_pin_double_clicked` | `{ actionId: string, substation: string }` — double-click on an action pin. Closes any open popover and opens the SLD overlay scoped to that substation with `forceTab='action'`. Logged ONLY when `result.actions[actionId]` exists — stale double-clicks (action evicted by re-analysis) are silently dropped. | Double-click an action pin. |
| `overflow_layer_toggled` | `{ key: string, label: string, visible: boolean }` — `key` is the canonical layer key (e.g. `"semantic:is_hub"`, `"color:coral"`); `label` is the human-readable sidebar label; `visible` is the new checkbox state (dim-instead-of-hide membership recomputed from this). | Tick / untick a layer checkbox in the iframe sidebar. |
| `overflow_select_all_layers` | `{ visible: boolean }` — bulk-flip of every layer checkbox via the **Select all · Unselect all** link row above the layer list. | Click **Select all** or **Unselect all** in the iframe sidebar. |
| `overflow_node_double_clicked` | `{ name: string }` — substation / VL name of the overflow-graph node whose SLD was opened. The parent's `onVlOpen` handler routes to the SLD overlay using the same path as a NAD VL double-click. (The event name predates the Geo view's name click: in Geo, **one click on a node's name** opens the SLD and logs it too, as does a double-click on its ring — a single click on the ring only zooms, logged by the view's own events. The replay re-opens the SLD either way.) | Double-click a node in the overflow graph (Hierarchical or Geo); in Geo, click a node's name. |
| `overflow_loop_selected` | `{ line: string, loops: string[] }` — the Geo view: a click on a line of a null-flow path (a dashed reconnectable line, or a line on its way), which carries `reconnection_loops` (alphaDeesp ≥ 0.3.6). `line` is the line clicked, `loops` the open lines whose reconnection loops it lights: the clicked open line's own, else every loop the line is on. The loop's lines and voltage levels stay lit, layers and report threshold aside; the rest of the graph dims and a chip names the loop. | Click a dashed line of the overflow graph, or a line of its path (Geo view). |
| `overflow_loop_cleared` | `{ reason: 'show_all' \| 'escape' \| 'same_line' \| 'empty_space' }` — the selected loop let go: the chip's **Show all**, Esc, a second click on the line clicked, or a click on empty space (not a graph node, not a pin). The layers and the threshold dim again. | Click **✕ Show all**, press Esc, click the line again or empty space. |

### SLD Overlay

| Event | Details | Replay Action |
|-------|---------|---------------|
| `sld_overlay_opened` | `{ vl_name: string, action_id: string\|null, forced_tab?: SldTab\|null, from_tab?: TabId\|null, window?: TabId\|null }` — the currently-selected action ID (may be empty) is always carried through, even when the active tab is N / N-1, so the SLD's internal sub-tab buttons can switch to the action view without a backend lookup error. `forced_tab` is the sub-tab the SLD opens on when the caller imposes one (`'action'` from an overflow pin or a simulated SLD edit, the current one on a feeder jump); `null` = the active diagram tab's. Every opener logs it: VL-disk double-click, overflow node / pin, feeder name, Game Mode lever. `from_tab`: the diagram tab the gesture came from — the VL disk, pin or `📄 SLD` button of that tab, `overflow` for an overflow-graph node or pin, the SLD's own window for a feeder name or a simulated SLD edit, `null` for none (an action card, a lever); an unforced sub-tab follows it rather than the main window's active tab. `window`: the detached tab whose window shows the SLD — `from_tab` when that tab is detached and the setting *Single-line diagrams in the detached window they are opened from* (`view_state.sld_in_detached_window`) is on — `null`: the main window. A replay agent that cannot open popups shows it in the main window. (Both absent before 2026-12: the main window.) The opening also sets the SLD's Overflow graph mode, without a `sld_overflow_graph_toggled`: on when the SLD comes from the Overflow Analysis & Actions tab (`from_tab`, else the main window's active tab, is `overflow`), off otherwise — except after a `sld_feeder_navigated` or a simulated SLD edit, which move the open SLD and keep its mode. A replay applies the same rule. | Double-click VL node |
| `sld_overlay_tab_changed` | `{ tab: SldTab, vl_name: string }` — the destination SLD sub-tab. | Click tab in SLD overlay |
| `sld_overlay_closed` | `{}` | Click close on SLD overlay |
| `sld_feeder_navigated` | `{ from_vl: string, to_vl: string }` — a click on a (relabelled) feeder name jumps to the far-end VL's SLD, on the same sub-tab; a `sld_overlay_opened` follows. | Click the feeder name on the SLD |

### Interactive SLD Topology Edit

These events drive the interactive SLD switch-edit → manual-action flow. See [`docs/features/sld-topology-edit.md`](sld-topology-edit.md) for the full feature contract.

| Event | Details | Replay Action |
|-------|---------|---------------|
| `sld_edit_mode_toggled` | `{ enabled: boolean }` — new state of the SLD-edit mode. Only emitted when the mode actually changes. Edit mode is implicit now: it turns on with an editable SLD opening and off with its closing (no button), so the event is informational. | *(follows `sld_overlay_opened` / `sld_overlay_closed`)* |
| `sld_switch_toggled` | `{ equipment_id: string }` — the `equipmentId` of the switch the user clicked. Toggles its staged open/closed target; a tap that returns the switch to its baseline drops the staged change. Silently ignored for non-operable / non-baseline switches (no event). | Click an operable switch on the SLD while in edit mode |
| `sld_injection_staged` | `{ equipment_id: string, kind: 'load' \| 'generator', target_mw: number }` — a load / generator active-power retune staged from the SLD's injection popover. | Click the injection on the SLD → set the MW → Apply |
| `sld_injection_removed` | `{ equipment_id: string }` | Remove the retune (popover or maneuver list) |
| `sld_maneuver_removed` | `{ equipment_ids: string[] }` — the staged maneuver(s) removed (single `×` → one-element array; **Remove selected (N)** block delete → multiple). | Click `×` on a maneuver row, or check rows → **Remove selected (N)** |
| `sld_maneuver_focused` | `{ equipment_id: string }` — the single switch now isolated on the diagram (only its outline stays). Emitted only when focusing (not when clearing focus). | Click a maneuver-list row |
| `sld_edit_reset` | `{}` — no payload; drops every staged change. Emitted only when there was at least one staged change to clear. | Click **Reset** in the SLD edit panel |
| `sld_topology_simulated` | `{ voltage_level_id: string, switches: Record<string, boolean>, injections?: Record<string, number>, combined_with?: string, source?: 'game_lever' }` — `switches` is the staged `{ switch_id: target_open }` override map sent to the backend, `injections` the staged `{ equipment_id: target_mw }` retunes; `combined_with` is the base action id (present only when the edit was done on a post-action SLD, producing a combined card). `source: 'game_lever'` when a Game Mode coupling-lever hint ran the maneuver (no SLD edit involved). Wait-point: a manual-action card appears in the Action Feed and the SLD auto-focuses its `action` tab. | Click **Simulate action** in the SLD edit panel |

### Sidebar / Contingency

| Event | Details | Replay Action |
|-------|---------|---------------|
| `sidebar_collapsed_toggled` | `{ collapsed: boolean }` — new collapsed state of the sidebar shell (true = shrunk to the 32-px strip). | Click the sidebar collapse / expand caret |
| `contingency_clear_requested` | `{ had_analysis_state: boolean }` — `true` when analysis state (actions / overloads / result) would be lost by clearing, in which case the gesture routes through the `<ConfirmationDialog type="contingency">` first; `false` clears in place. | Click the **Clear** button on the contingency banner |

### Session Management

| Event | Details | Replay Action |
|-------|---------|---------------|
| `session_saved` | `{ output_folder: string }` | Click "Save Results" |
| `session_reload_modal_opened` | `{}` — the list of available sessions is fetched async and is not part of the event payload. | Click "Reload Session" |
| `session_reloaded` | `{ session_name: string }` | Click session in list |

### Game Mode

Game Mode (`?game=1`, see [`game-mode-codabench.md`](game-mode-codabench.md)) drives the same workspace, so every event above is logged during a game too. These add the game's own frame. One log spans the **whole game** (see [Log scope](#log-scope)), so a study's events sit between its `game_study_started` and its `game_study_committed`.

| Event | Details | Replay Action |
|-------|---------|---------------|
| `game_session_started` | `{ session_name, player: string\|null, timer_seconds, max_actions, assistance: boolean, record_session: boolean, studies: [{ study_id, label, contingency, network_path }] }` — the game configuration as started; `record_session`: the session is recorded on the server (📼, see [Game Mode export](#game-mode-export); absent before 2026-12). The log restarts here. | Fill the config screen → ▶ Start session |
| `game_study_started` | `{ study_id, study_index, label, contingency, network_path, contingency_label?, reload_reason? }` — a study starts loading; opens a start/complete pair. Its `config_loaded` and `contingency_applied { source: 'game' }` follow. `reload_reason: 'session_expired'` when a multi-player server ended the player's seat mid-study and the study is reloaded, its timer resuming where it was (null otherwise). | *(automatic: Start, or the previous study's commit)* |
| `game_study_ready` | `{ study_id, timer_seconds }` — completion: the study is loaded, its timer starts now. | *(wait point)* |
| `game_study_load_failed` | `{ study_id, error }` — completion: the load failed; the player can Retry (a new `game_study_started`), Finish with the results so far, or Quit. | *(wait point)* |
| `game_study_committed` | `{ study_id, study_index, trigger: 'next' \| 'timeout' \| 'terminate', duration_ms, chosen_action_ids, baseline_max_rho, final_max_rho, solved }` — the study's result as the game records it (the starred actions, capped at `max_actions`). Opens a pair with `game_solution_logged`. | Click **Next study →** (`trigger: 'next'`), confirm **Terminate** (`trigger: 'terminate'`: the study is committed as it stands, then the session ends), or let the timer run out |
| `game_solution_logged` | `{ study_id, new_proposition, new_levers, effective, bonus_points }` — completion: the shared solution base's verdict on the retained proposition (async: it may land after the next study started, or after the end). Absent when no action was retained or the base was unreachable. | *(informational)* |
| `game_session_finished` | `{ reason: 'completed' \| 'finished_early' \| 'terminated', n_studies_played, n_studies_total }` — the results screen opens: last study committed (`completed`), **Finish with N results** after a load failure (`finished_early`), or the player's confirmed **Terminate** (`terminated`: the current study was just committed, the remaining ones are skipped — `n_studies_played` < `n_studies_total`). Opening the Terminate confirmation and cancelling it change nothing and are not logged. | *(automatic / click Finish with N results / confirm Terminate)* |
| `game_session_quit` | `{ phase: 'loading' \| 'playing' \| 'results', study_index, n_studies_played, n_studies_total }` — back to the config screen: Quit in the HUD or on the loading screen, or **↺ New session** on the results screen (`phase: 'results'`). | Click Quit / ↺ New session |
| `game_log_exported` | `{ format: 'json' \| 'csv' \| 'interaction_log' }` — a results-screen download. Recorded before the file is built, so the exported interaction log ends with its own export. | Click ⬇ JSON (Codabench) / ⬇ CSV / ⬇ Interaction log |
| `game_hints_shown` | `{ study_id, levers: string[], total_retentions }` — the beginner-assistance levers (signatures, most used first) shown for the study. | *(automatic, with assistance on)* |
| `game_hints_panel_toggled` | `{ open: boolean }` | Collapse the 💡 panel / reopen it from the pill |
| `game_hint_lever_activated` | `{ signature, category, mode: 'inspect' \| 'simulate', action_id?: string\|null, status?: 'idle' \| 'simulating' \| 'simulated' }` — single click (`inspect`: locate, Inspect, open the SLD — after the double-click window) or double click (`simulate`) on a lever hint. On a simulate, `action_id` is the mapped action (`null` for a coupling maneuver or a magnitude-free lever) and `status` the lever's state at the click: anything but `idle` means the double-click was ignored (already simulated / in flight). The workspace's own events follow (`inspect_query_changed` is not logged for a lever: its `sld_overlay_opened` / `manual_action_simulated` / `sld_topology_simulated { source: 'game_lever' }` are). | Click / double-click the lever in the 💡 panel |

---

## Log scope

The logger is a page-lifetime singleton; what one log covers is set by two calls (`frontend/src/utils/interactionLogger.ts`):

- **Bare workspace — one log per study.** `startStudyScope()` clears the log when a new study is loaded: **Load Study** (`handleLoadConfig`) and **Apply** in Settings (`applySettingsImmediate`), right before `settings_applied` / `config_loaded`. The study's reset to the default view then records `view_state`. A saved session (`session.json` + `interaction_log.json`) therefore carries the events of its own study, starting with `view_state` + `config_loaded` (Load Study) or `settings_applied` + `view_state` + `config_loaded` (Apply). Changing the contingency, re-running the analysis or reloading a session does not restart it. (Until 2026-11 nothing ever cleared the log: a save carried every study loaded since the page opened.)
- **The view is part of the scope.** Every study opens in the default view (Flows, MW, Values, VL names, the default action filters, the Context map's default layers), whatever the previous one showed, and `view_state` records it with the preferences that do carry over (theme, pan/zoom rendering, sidebar, detached windows). A log read from its start thus always knows the view.
- **Game Mode — one log per game.** `▶ Start session` clears the log and `holdScope(true)` keeps it across the game's studies — `startStudyScope()` is then a no-op, so even a Load Study / Apply in the workspace mid-game keeps it — until the next Start. In a recorded session each committed study stores it server-side and the results screen its final version; the results screen exports it (**⬇ Interaction log**, see [Game Mode export](#game-mode-export)).

## Replay Agent Contract

### Event Processing Loop

```
for each event in interaction_log (ordered by seq):
  1. Wait for app to be idle (no pending API calls, no loading spinners)
  2. Execute the UI action described by event.type + event.details
  3. If event has a correlation_id and is a *_started event:
     - Execute the action
     - Wait for the matching *_completed event's conditions to be met
     - (The completed event is informational — the agent doesn't "replay" it,
        it waits for the app to produce that state naturally)
  4. Proceed to next event
```

### Wait Points (Async Operations)

These events trigger async API calls. The replay agent must wait for the operation to complete before proceeding:

| Trigger Event | Wait Condition |
|---------------|----------------|
| `config_loaded` | Network loaded, branches list populated. The selected `model` is honoured backend-side — if the model requires the overflow analysis graph, `compute_overflow_graph` is forced to `true` regardless of what was logged. |
| `analysis_step1_started` | Loading spinner gone, overload list populated |
| `analysis_step2_started` | Streaming complete, action cards visible, `lines_overloaded_rho` populated on the N-1 payload for the sidebar sticky header. The `active_model` carried by the completion event must match the requested `model` (or the recorded fallback if the requested model was unknown). |
| `action_selected` | Action diagram loaded (or simulation fallback complete) |
| `manual_action_requested` | Action card appears in feed (`manual_action_simulated`) — or the error toast when the simulation fails |
| `sld_topology_simulated` | A manual-action card appears in the feed and the SLD focuses its `action` tab |
| `combine_single_simulated` | Simulation values appear in the Explore Pairs row |
| `action_mw_resimulated` | Action card updates with new `rho_after` and refreshed `load_shedding_details` / `curtailment_details`; the card stays in its current bucket |
| `pst_tap_resimulated` | Action card updates with new `rho_after` and refreshed `pst_details.tap_position`; the card stays in its current bucket |
| `combine_pair_estimated` | Estimation values appear in modal |
| `combine_pair_simulated` | Simulation values appear in modal |
| `session_reloaded` | Full session state restored (see "Session reload fidelity" below) |
| `settings_applied` | Network reloaded, branches refreshed. Same `model` / `compute_overflow_graph` semantics as `config_loaded`. |
| `tab_detached` | Popup opened, React portal target mounted — or the event is skipped if the runner can't open real popups |
| `tab_reattached` | Popup closed, content re-rendered in the main window |
| `overflow_layout_mode_toggled` | The Overflow tab shows the requested view: the hierarchical iframe, or the Geo view drawn over the N-1 NAD (no server call, no `_completed` event). |
| `overview_unsimulated_pin_simulated` | The dashed `?` pin is replaced by a coloured pin once the manual simulation lands in `result.actions`. |
| `compute_overflow_graph_toggled` | As `recommender_model_changed`: pushed with the model via `POST /api/recommender-model` before the next analysis |
| `network_path_changed` / `config_file_path_changed` | The Header field reflects the path / every setting is reloaded from the new config file |
| `game_study_started` | `game_study_ready` (the study is loaded, the timer runs) — or `game_study_load_failed` |
| `game_study_committed` | The next `game_study_started` — or `game_session_finished` after the last study |
| `game_hint_lever_activated` (`simulate`) | The lever's action card appears in the feed (`manual_action_simulated`) |
| `recommender_model_changed` | The model is pushed to the running backend via `POST /api/recommender-model` (a lightweight swap — no network reload). The replay agent must let that POST settle before the next `analysis_step2_started`, otherwise the run uses the previous model. |

### Handling `*_completed` Events

Completed events are **informational checkpoints**, not actions to replay. They serve two purposes:

1. **Verification**: The agent can compare actual app state against the logged `details` to detect divergence (e.g., different number of overloads found → data changed)
2. **Timing**: The `duration_ms` field gives realistic timing for the original session

### Correlation IDs

Async start/complete pairs share a `correlation_id` (UUID). This allows the agent to:
- Match starts with completions
- Handle nested async operations (e.g., analysis running while diagrams load)
- Detect interrupted operations (start without matching complete = user cancelled/errored)

---

## Pluggable recommender model

The `model` and `compute_overflow_graph` fields surfaced in `config_loaded`, `settings_applied` and `analysis_step2_completed` map directly to the pluggable recommendation model contract documented in [`docs/backend/recommender_models.md`](../backend/recommender_models.md).

- `model` is the **registry id** of the selected recommender. Built-in ids are `"expert"` (default, equivalent to the legacy hard-coded pipeline), `"random"` and `"random_overflow"` (canonical examples shipped under `expert_backend/recommenders/`). Third-party models registered by external packages add their own ids.
- `compute_overflow_graph` is the **operator-level toggle** for the overflow analysis graph generated by step 1. It is independent of the model choice **unless** the active recommender declares `requires_overflow_graph = True`, in which case the toggle is locked to `true` in the UI and forced to `true` on the backend. The Random model is the canonical test example of a model that does NOT require the graph but can still benefit from it when the operator opts in.
- On the backend, the final `result` event of the step-2 NDJSON stream echoes `active_model` (the recommender that actually ran — may differ from the requested `model` if it was unknown, in which case the backend falls back to `"expert"`) and `compute_overflow_graph` (whether the overflow analysis graph was generated for this run). The replay logger forwards both into `analysis_step2_completed` details.

A replay agent that wants to faithfully reproduce a session MUST honour both fields when restoring settings before clicking "Load Study" / "Apply". Older logs that predate the feature lack these fields and replay against the default `"expert"` / `true` pair — which matches the historical hard-coded behaviour byte-for-byte.

### Mid-session model swaps

The model can also be changed **without** re-opening Settings — via the dropdown directly above the **Analyze & Suggest** button (a mirror of the Settings → Recommender selector). Every change to either dropdown emits a `recommender_model_changed` event and is pushed to the running `RecommenderService` through the lightweight `POST /api/recommender-model` endpoint (no network reload, no action-dictionary rebuild). The next `analysis_step2_started` then runs against the new model.

The companion **Clear** button under the Suggested Actions tab header wipes the recommender suggestions the operator has not triaged (un-starred, un-rejected, not manually added) and emits `suggested_actions_cleared`. It is confirmation-gated (shared `<ConfirmationDialog/>`, `type: 'clearSuggested'`) and does **not** re-run the analysis — the operator clears, optionally swaps the model, then presses Analyze & Suggest. A replay agent reproducing a "swap model and re-run" sequence will therefore see, in order: `suggested_actions_cleared` → `recommender_model_changed` → `analysis_step1_started` → `analysis_step2_started`.

Neither event needs separate session persistence: the model choice survives a reload through `configuration.model` / `analysis.active_model` (see [Session reload fidelity](#session-reload-fidelity)), and the *effect* of a clear is captured in the saved action set + status flags. They are pure replay-log gestures.

---

## Session reload fidelity

**The log comes back with the session.** Load Session restores the saved `interaction_log` as the current log (`interactionLogger.restore`), names and ids included; the reload's own events (its `view_state`, `session_reloaded`) follow it, renumbered. The study's history therefore goes on, and a later save holds all of it. A session saved before the log was embedded keeps the current log. Before 2026-12 a reload left the earlier log in place, and a later save lost the reloaded session's history.

The `session_reloaded` wait-point above is only meaningful if the saved session actually contains everything the UI needs. Because several features have been added to `session.json` incrementally, this section documents exactly what is persisted and restored so replay agents and downstream tools know which fields are trustworthy on reload.

### Configuration

Every field listed in `config_loaded` / `settings_applied` is persisted under `session.configuration` and restored by `useSession.handleRestoreSession`. This includes:

- `min_load_shedding` and `min_renewable_curtailment_actions` — required for the new `loads_p` / `gens_p` power-reduction format. Older session dumps that predate these fields fall back to `0.0` on reload.
- `model` and `compute_overflow_graph` — the operator's recommender model id and overflow-graph toggle at save time (pluggable recommendation model feature). Older session dumps that predate these fields fall back to `"expert"` and `true` on reload, matching the historical hard-coded behaviour. See `docs/features/save-results.md` for the full persistence contract (configuration vs. analysis split).
- `n_initial_suggestions` — the number of suggested cards the action feed lists at first. Older session dumps that predate it keep the operator's own setting on reload.

On restore, `committedNetworkPathRef` is set to the restored `network_path`. This is important: it's what gates the "Change Network?" confirmation dialog when the user subsequently edits the Header network input. Without this update the dialog would either misfire (empty ref) or fire against a stale previous value.

### Overloads & sticky header ratios

`session.overloads` now contains:

- `n_overloads: string[]`, `n1_overloads: string[]`, `resolved_overloads: string[]` — as before.
- `n_overloads_rho?: number[]`, `n1_overloads_rho?: number[]` — the per-element loading ratios (`max|i|/permanent_limit`) that feed the sticky sidebar summary (PR #88). Persisted only when their length matches the element-name array; otherwise omitted to avoid misaligned percentages. Older session dumps that predate the sticky header simply don't have these arrays.

After reload, the sidebar sticky header renders percentages for these overloaded lines without requiring a fresh analysis run. The live `n1Diagram.lines_overloaded_rho` that fills the in-memory state comes from the re-fetched N-1 diagram (after `setSelectedBranch` fires), so the persisted arrays are primarily useful for inspection of standalone `session.json` dumps and for replay agents that don't actually re-run the backend.

### Action enrichment fields

Saved `SavedActionEntry` objects carry the enrichment fields added by PRs #73, #78 and #83:

- `lines_overloaded_after: string[]` — post-action overload list, used by SLD / NAD highlight clones on the Remedial Action tab.
- `load_shedding_details: LoadSheddingDetail[]` — per-load MW values for the load-shedding editor card.
- `curtailment_details: CurtailmentDetail[]` — per-generator MW values for the curtailment editor card.
- `pst_details: PstDetail[]` — `{ pst_name, tap_position, low_tap, high_tap, tap_start? }` for the PST editor card (`tap_start`: the N-state tap before the action).

All four are now **restored** into the live `ActionDetail` objects by `handleRestoreSession`. Previously they were dropped on reload, which caused:

- The PST / load-shedding / curtailment editor cards to render empty until the user re-ran analysis.
- The Remedial Action tab to lose its post-action overload halos (`.nad-overloaded` clones) because `lines_overloaded_after` was gone.

If a replay agent depends on any of those post-load side effects, the reload path is now sufficient — no re-analysis required.

### Action status flags

`SavedActionStatus` (`is_selected`, `is_suggested`, `is_rejected`, `is_manually_simulated`) is persisted and restored as before. No changes to this contract.

### What is NOT persisted

- **Per-card edit state** (`cardEditMw`, `cardEditTap`): these are the raw, uncommitted values in the action card inputs. Only the committed, re-simulated result survives — persisted as `pst_details.tap_position` / `load_shedding_details[].shedded_mw` / `curtailment_details[].curtailed_mw`. A replay agent that wants to reproduce edit keystrokes must consume the `action_mw_resimulated` / `pst_tap_resimulated` events from `interaction_log.json` instead.
- **Detached / tied tab state** (PR #84/#85): `detachedTabs` and the tied-tab registry are deliberately ephemeral. Detaching a tab does not change any analysis result, so reload intentionally starts with all tabs attached to the main window. A replay that needs to reproduce detach / reattach / tie / untie must stream the matching events from `interaction_log.json`.
- **Progressive-reveal state** of the Suggested Actions list (cards revealed by **Show N more** / **Show all** / a pin click): a reloaded session lists the first `n_initial_suggestions` cards again. A replay must stream `suggestions_show_more` / `suggestions_show_all` (and the pin clicks) to list the same cards.
- **Overflow Analysis & Actions tab UI state**: `overflowPinsEnabled` (on by default), `overflowLayoutMode` (Geo by default), the layer-toggle checkboxes (Geo panel, iframe) and the shared `overviewFilters` (category chips / threshold / action-type / Show unsimulated / Combined only) are intentionally not in `session.json` — they reset on reload. A replay must stream `overflow_pins_toggled` / `overflow_layout_mode_toggled` / `overflow_layer_toggled` / `overflow_select_all_layers` / `overview_filter_changed` / `overview_unsimulated_toggled` from `interaction_log.json` to reach the same operator state.

---

## Output Structure

After saving, the session folder contains:

```
<output_folder>/
  costudy4grid_session_LINE_XYZ_2026-03-18T10-30-00/
    session.json            ← full state snapshot
    interaction_log.json    ← replay-ready event log
    overflow_abc123.pdf     ← overflow graph copy
```

`session.json` also embeds the same array as its `interaction_log` field — the only copy when no output folder is set and the session downloads as a single `<session>.json` from the browser (the case of the locked-down HuggingFace Space, where `/api/save-session` answers 403).

### Game Mode export

A game has no session folder: its results screen offers **⬇ Interaction log** next to ⬇ JSON (Codabench) and ⬇ CSV. It downloads `costudy4grid_game_<session-slug>_interaction_log.json` — the same array format as `interaction_log.json` (so the same replay / analysis tools read it), covering the whole game from `game_session_started` to the export itself (`game_log_exported`), every study's workspace events included. The download is client-side (no backend call), so it works on the HuggingFace Space too — see `GameResults.tsx`.

A **recorded** session — the **📼 Record this session** option on the Start screen, off by default, imposed by France 2025 — also keeps the game's log on the server, with nothing more for the player to do: the **session record** (`POST /api/game/session-record`, stored under `<data root>/game_sessions/<player>/`). Each **Next study →** or timer out rewrites it with the log as it stands — every study played so far, up to that study's `game_study_committed` — and the results screen with the final version (up to `game_session_finished`; the results-screen exports come after it and are not in it). No record exists before the first study is committed. See [`game-mode-codabench.md` § Session records](game-mode-codabench.md#session-records).

### Example `interaction_log.json`

```json
[
  {
    "seq": 0,
    "timestamp": "2026-03-18T10:20:01.123Z",
    "type": "config_loaded",
    "correlation_id": "a1b2c3d4",
    "details": {
      "network_path": "/data/network.xiidm",
      "action_file_path": "/data/actions.json",
      "layout_path": "/data/grid_layout.json",
      "min_line_reconnections": 2.0,
      "min_close_coupling": 3.0,
      "min_open_coupling": 2.0,
      "min_line_disconnections": 3.0,
      "min_pst": 1.0,
      "min_load_shedding": 0.0,
      "min_renewable_curtailment_actions": 0.0,
      "min_redispatch": 0.0,
      "allowed_action_types": [],
      "n_prioritized_actions": 10,
      "lines_monitoring_path": "",
      "monitoring_factor": 0.95,
      "pre_existing_overload_threshold": 0.02,
      "ignore_reconnections": false,
      "pypowsybl_fast_mode": true,
      "model": "expert",
      "compute_overflow_graph": true,
      "output_folder_path": "/data/output",
      "n_initial_suggestions": 3
    }
  },
  {
    "seq": 1,
    "timestamp": "2026-03-18T10:20:15.456Z",
    "type": "contingency_applied",
    "correlation_id": "e5f6a7b8",
    "details": { "elements": ["ATTAQUE — MANDARINS"] },
    "ids": { "ATTAQUE — MANDARINS": "relation_5674744-225" }
  },
  {
    "seq": 2,
    "timestamp": "2026-03-18T10:20:30.789Z",
    "type": "analysis_step1_started",
    "correlation_id": "c9d0e1f2",
    "details": { "element": "LINE_XYZ" }
  },
  {
    "seq": 3,
    "timestamp": "2026-03-18T10:20:45.012Z",
    "type": "analysis_step1_completed",
    "correlation_id": "c9d0e1f2",
    "details": {
      "element": "LINE_XYZ",
      "overloads_found": ["LINE_A", "LINE_B", "LINE_C"],
      "can_proceed": true,
      "message": "Detected 3 overloads."
    },
    "duration_ms": 14223
  },
  {
    "seq": 4,
    "timestamp": "2026-03-18T10:21:00.345Z",
    "type": "overload_toggled",
    "correlation_id": "d3e4f5a6",
    "details": { "overload": "LINE_C", "selected": false }
  },
  {
    "seq": 5,
    "timestamp": "2026-03-18T10:21:05.678Z",
    "type": "analysis_step2_started",
    "correlation_id": "b7c8d9e0",
    "details": {
      "element": "LINE_XYZ",
      "selected_overloads": ["LINE_A", "LINE_B"],
      "all_overloads": ["LINE_A", "LINE_B", "LINE_C"],
      "monitor_deselected": false
    }
  },
  {
    "seq": 6,
    "timestamp": "2026-03-18T10:21:30.901Z",
    "type": "analysis_step2_completed",
    "correlation_id": "b7c8d9e0",
    "details": {
      "n_actions": 5,
      "action_ids": ["disco_42", "reco_17", "topo_03", "pst_01", "disco_88"],
      "dc_fallback": false,
      "message": "Found 5 prioritized actions",
      "pdf_url": "/results/pdf/overflow_abc123.pdf",
      "active_model": "expert",
      "compute_overflow_graph": true
    },
    "duration_ms": 25123
  },
  {
    "seq": 7,
    "timestamp": "2026-03-18T10:21:35.000Z",
    "type": "prioritized_actions_displayed",
    "correlation_id": "f1a2b3c4",
    "details": { "n_actions": 5 }
  },
  {
    "seq": 8,
    "timestamp": "2026-03-18T10:22:00.234Z",
    "type": "action_selected",
    "correlation_id": "a5b6c7d8",
    "details": { "action_id": "disco_42" }
  },
  {
    "seq": 9,
    "timestamp": "2026-03-18T10:22:10.567Z",
    "type": "action_favorited",
    "correlation_id": "e9f0a1b2",
    "details": { "action_id": "disco_42" }
  },
  {
    "seq": 10,
    "timestamp": "2026-03-18T10:22:20.890Z",
    "type": "diagram_tab_changed",
    "correlation_id": "c3d4e5f6",
    "details": { "tab": "action" }
  },
  {
    "seq": 11,
    "timestamp": "2026-03-18T10:23:00.123Z",
    "type": "action_rejected",
    "correlation_id": "a7b8c9d0",
    "details": { "action_id": "reco_17" }
  },
  {
    "seq": 12,
    "timestamp": "2026-03-18T10:25:00.456Z",
    "type": "session_saved",
    "correlation_id": "e1f2a3b4",
    "details": { "output_folder": "/data/output" }
  }
]
```

---

## Implementation

### Frontend Architecture

The logger is a **singleton class** (not React state) to avoid unnecessary re-renders. It lives in `frontend/src/utils/interactionLogger.ts`:

```typescript
class InteractionLogger {
  private log: InteractionLogEntry[] = [];
  private seq = 0;

  record(type, details, correlationId?): string  // returns correlation_id
  recordCompletion(type, correlationId, details, startTimestamp): void
  getLog(): InteractionLogEntry[]                 // returns copy
  clear(): void                                   // resets log + seq
  startStudyScope(): void                         // clear(), unless the scope is held
  holdScope(held: boolean): void                  // Game Mode: keep the log across studies
}

export const interactionLogger = new InteractionLogger();
```

- `record()` returns a `correlation_id` so callers can pass it to `recordCompletion()` for async pairs.
- `startStudyScope()` is called when a new study is loaded; Game Mode calls `clear()` + `holdScope(true)` at Start instead — see [Log scope](#log-scope).
- Uses `crypto.randomUUID()` for correlation IDs (no external dependency).

### Instrumented Handlers

User-facing handlers call `interactionLogger.record()` across `App.tsx`, the components (`ActionFeed`, `ActionFilterRings`, `ActionOverviewDiagram`, `CombinedActionsModal`, `ContextMapView`, `SldEditPanel`, `VisualizationPanel`, `modals/SettingsModal`), the hooks (`useActions`, `useAnalysis`, `useDiagrams` — with `usePanZoom`'s `onGestureSettled` —, `useDiagramHighlights`, `useManualSimulation`, `useOverflowIframe`, `useOverflowLayout`, `useSession`, `useSettings`, `useSldOverlay`, `useSldTopologyEdit`, `useSuggestionReveal`, `useTheme`, `useTiedTabsSync`), `utils/smoothPanZoom.ts` and Game Mode (`game/useGameSession`, `GameHintsPanel`, `GameResults` — the game side imports the logger directly; App stays oblivious of game internals). The rule of thumb is: **log where the user gesture is handled, not inside downstream reducers**. Re-simulation events are a good example — they used to be logged from the `useActions` hook but now live in `ActionFeed.handleResimulate` / `handleResimulateTap` because that's the only place where the user-edited `target_mw` / `target_tap` values are in scope. Async handlers use the start/complete pattern:

```typescript
const handleRunAnalysis = useCallback(async () => {
  const corrId = interactionLogger.record('analysis_step1_started', {
    element: selectedBranch,
  });
  const startTs = new Date().toISOString();
  try {
    const step1 = await api.runAnalysisStep1(selectedBranch);
    interactionLogger.recordCompletion('analysis_step1_completed', corrId, {
      element: selectedBranch,
      overloads_found: step1.lines_overloaded,
      // ...
    }, startTs);
  } catch (e) { /* ... */ }
}, [selectedBranch]);
```

The `config_loaded` and `settings_applied` payloads are built by `App.tsx`'s `buildConfigInteractionDetails(request)` from the config request — the one actually sent for `config_loaded` (a config file loaded in the same gesture, or a Game Mode study, has not reached the React state yet), the form's `buildConfigRequest()` for `settings_applied` — plus `output_folder_path` and `n_initial_suggestions`. So `model` and `compute_overflow_graph` are always there.

Never record inside a React state updater (`setX(prev => { record(…); … })`): StrictMode runs updaters twice in development, logging the gesture twice — compute what to log outside, as `useSldTopologyEdit.setEditMode` does.

### Deliberately not logged

Gestures that change nothing a replay or an analysis of the session needs: hovers (VL-disk names, branch tooltips, SLD feeder tooltips, Context-map tooltips), copying an id (`CopyIdButton`), opening the Notices panel or dismissing a notice / toast, opening the overload ? bubble (its switch is logged), focusing a detached window, the keystrokes of the Manual Selection search (the action finally simulated is logged), the Game Mode config-screen fields (`game_session_started` carries the final configuration) and the novelty toast's dismissal. Known gap: the SLD overlay's own pan/zoom (wheel / drag inside the SLD) is not logged.

### Save Flow

1. `handleSaveResults` passes `interactionLogger.getLog()` to `buildSessionResult()`, which embeds it in `session.json` as `interaction_log`
2. The log is also sent as a separate `interaction_log` string field in the API call
3. Backend writes `interaction_log.json` alongside `session.json` in the session folder
4. Without an output folder, the browser downloads `session.json` alone — the embedded copy is then the log
5. **Load Session** restores that embedded log ([Session reload fidelity](#session-reload-fidelity)); a replay maps its names back with `toReplayLog`

Game Mode does not save sessions: its log is exported from the results screen ([Game Mode export](#game-mode-export)).

### API Change

`POST /api/save-session` accepts an optional `interaction_log` string field:

```python
class SaveSessionRequest(BaseModel):
    session_name: str
    json_content: str
    pdf_path: str | None = None
    output_folder_path: str
    interaction_log: str | None = None
```

---

## Testing

### Unit Tests (`interactionLogger.test.ts`)

- `record()` appends entries with correct timestamp, type, and incrementing seq
- `record()` returns a correlation_id
- `recordCompletion()` links to the same correlation_id and includes duration_ms
- `getLog()` returns a copy (not a reference)
- `clear()` empties the log and resets seq counter
- Multiple records maintain insertion order

- `startStudyScope()` restarts the log; it keeps it while `holdScope(true)`
- Elements by name: the unique log names (parallel circuits indexed), ids named in strings / arrays / keys / `A+B`, the `ids` map, the exact round trip through `toReplayLog`, older logs left as they are
- `restore()` puts a saved log back, followed by the reload's own events (and keeps a held Game Mode log)
- `useSession.test.ts` — Load Session brings the saved log back

### Spec conformance (`specConformance.test.ts` + `scripts/check_standalone_parity.py`)

Walks every `interactionLogger.record('type', { … })` call site and checks its `details` keys against the `SPEC` table (required + optional) — the TypeScript twin of the Python `SPEC_DETAILS`. A new event, or a new key, needs a row in both and in this document. The walker reads object literals without nested braces: build an array or a template string before the call (see `game_session_started`, `context_layer_toggled`). Completion events (`recordCompletion`) are listed but not walked — their payloads are pinned by the hook tests below.

### Hook / component tests

- `useAnalysis.test.ts` — step-1 / step-2 completion payloads (also when `can_proceed` is false), correlation ids, `analysis_cancelled`
- `useActions.test.ts` — `manual_action_simulated` with `origin` / `max_rho`
- `useGameSession.test.ts` — one log per game (kept across studies and a workspace study load), the study start/ready and commit/solution pairs, load failure, finish-early, quit
- `GameHintsPanel.test.tsx` — levers shown, inspect / simulate activations, panel toggle
- `GameResults.test.tsx` — the ⬇ Interaction log download (file name, content ending with its own export) and the JSON / CSV export events

### Session Tests (`sessionUtils.test.ts`)

- `buildSessionResult` includes `interaction_log` when provided
- `interaction_log` is empty array when no interactions recorded
