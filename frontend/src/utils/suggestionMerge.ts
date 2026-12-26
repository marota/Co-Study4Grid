// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study. 

import type { ActionDetail, AnalysisResult } from '../types';

type Actions = Record<string, ActionDetail>;

const NO_IDS: ReadonlySet<string> = new Set();

/** The actions of the analysis under way, assessed one by one by step 2. */
export interface AssessmentProgress {
  done: number;
  total: number;
  /** Cards ready to be displayed. */
  ready: number;
  /** The operator displays them: the next ones join the feed as they come. */
  displayed: boolean;
}

/**
 * The recommender's cards with the flags the feed reads, whether they come one
 * by one (`action` events) or all together (`result` event).
 *
 * Provenance: the `model` the backend actually ran. An existing `origin` is
 * preserved, so a "first guess" the operator added before the analysis keeps
 * its `"user"` provenance even when the model re-emits the same id. The
 * overflow analysis's card comes stamped `overflow_analysis` by the backend.
 */
export function stampSuggestions(actions: Actions, existing: Actions | undefined, model: string): Actions {
  const stamped: Actions = {};
  for (const [id, data] of Object.entries(actions)) {
    const known: Partial<ActionDetail> = existing?.[id] ?? {};
    stamped[id] = {
      ...data,
      is_manual: false,
      origin: known.origin ?? data.origin ?? model,
      is_islanded: known.is_islanded ?? data.is_islanded,
      estimated_max_rho: known.estimated_max_rho ?? data.max_rho,
      estimated_max_rho_line: known.estimated_max_rho_line ?? data.max_rho_line,
    };
  }
  return stamped;
}

/**
 * The displayed result once `incoming` suggestions join it: on "Show
 * prioritized actions", then for each action assessed after that.
 *
 * The operator's own entries win over their suggested twins: the `is_manual`
 * ones ("first guess", starred suggestions — read from the flag rather than
 * from `selectedActionIds` alone, which a re-run trims) and the `keptIds`.
 */
export function mergeDisplayedSuggestions(
  prev: AnalysisResult | null,
  incoming: AnalysisResult,
  selectedActionIds: ReadonlySet<string>,
  keptIds: ReadonlySet<string> = NO_IDS,
): AnalysisResult {
  const own: Actions = {};
  for (const [id, data] of Object.entries(prev?.actions ?? {})) {
    if (data.is_manual || selectedActionIds.has(id)) own[id] = { ...data, is_manual: true };
    else if (keptIds.has(id)) own[id] = data;
  }
  const merged: Actions = {};
  for (const [id, data] of Object.entries(incoming.actions)) {
    const known: Partial<ActionDetail> = prev?.actions?.[id] ?? {};
    merged[id] = {
      ...data,
      is_islanded: known.is_islanded ?? data.is_islanded,
      estimated_max_rho: known.estimated_max_rho ?? data.estimated_max_rho,
      estimated_max_rho_line: known.estimated_max_rho_line ?? data.estimated_max_rho_line,
      origin: known.origin ?? data.origin,
    };
  }
  return { ...prev, ...incoming, actions: { ...merged, ...own } };
}

/**
 * The displayed result once the analysis is over, its suggestions having been
 * displayed one by one: exactly what "Show prioritized actions" would display
 * now, plus what the operator did meanwhile.
 *
 * The `complete` card replaces the `shown` one — it can say more, such as the
 * overflow analysis's mention — unless the operator re-simulated it since,
 * which brings it a new `rho_after`. `before` holds the actions displayed
 * before the first of them.
 */
export function settleDisplayedSuggestions(
  prev: AnalysisResult | null,
  complete: AnalysisResult,
  shown: Actions,
  before: Actions,
  selectedActionIds: ReadonlySet<string>,
): AnalysisResult {
  const actions: Actions = { ...prev?.actions };
  const resimulated = new Set<string>();
  const starred: string[] = [];
  for (const [id, card] of Object.entries(shown)) {
    const now = actions[id];
    if (!now) continue;
    if (now.rho_after !== card.rho_after) {
      resimulated.add(id);
      continue;
    }
    if (now.is_manual) starred.push(id);
    if (before[id]) actions[id] = before[id];
    else delete actions[id];
  }
  const settled = mergeDisplayedSuggestions(
    { ...prev, actions } as AnalysisResult, complete, selectedActionIds, resimulated);
  for (const id of starred) {
    if (settled.actions[id]) settled.actions[id] = { ...settled.actions[id], is_manual: true };
  }
  return settled;
}
