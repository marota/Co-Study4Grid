// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

import type { ActionDetail, LoadingChange } from '../types';

/**
 * Loading (per-unit, on `max_rho`'s scale) from which a line takes part in the
 * rise / drop figures — the backend's `LOADING_EVOLUTION_THRESHOLD`, which
 * picks them; the card only names it.
 */
export const LOADING_EVOLUTION_THRESHOLD = 0.8;

type EvolutionDetails = Pick<ActionDetail, 'rho_before' | 'max_rho_line' | 'loading_evolution'>;

/** What the viewing action card reads of how the action moved the loadings, N-1 → after it. */
export interface LoadingEvolutionView {
    /** The N-1 loading of a line, when the card has it (`null` otherwise). */
    before: (line: string) => number | null;
    /** The contingency's overload that was the most loaded before the action (N-1). */
    worstOverload: string | null;
    /** The line the action loads the most among those it leaves at or above the threshold. */
    rise: LoadingChange | null;
    /** The line the action relieves the most among those at or above the threshold in N-1. */
    drop: LoadingChange | null;
}

/**
 * The N-1 → after-action figures of an action card. The N-1 loading of a line
 * comes from the backend's `loading_evolution` (the max line, the rise, the
 * drop) or from `rho_before` for the contingency's overloads (aligned with
 * `linesOverloaded`); a session saved before `loading_evolution` existed
 * still has the latter, and no rise / drop.
 */
export function loadingEvolutionView(details: EvolutionDetails, linesOverloaded: readonly string[]): LoadingEvolutionView {
    const evolution = details.loading_evolution ?? null;
    const beforeOf = new Map<string, number>();
    (details.rho_before ?? []).forEach((rho, i) => {
        const line = linesOverloaded[i];
        if (line !== undefined && rho != null) beforeOf.set(line, rho);
    });
    for (const change of [evolution?.max_line, evolution?.most_increased, evolution?.most_decreased]) {
        if (change && change.rho_before != null && !beforeOf.has(change.line)) beforeOf.set(change.line, change.rho_before);
    }

    let worstOverload: string | null = null;
    let worstRho = -Infinity;
    const rhoBefore = details.rho_before ?? [];
    for (let i = 0; i < rhoBefore.length; i++) {
        const line = linesOverloaded[i];
        const rho = rhoBefore[i];
        if (line !== undefined && rho != null && rho > worstRho) {
            worstOverload = line;
            worstRho = rho;
        }
    }

    const known = (change: LoadingChange | null | undefined): LoadingChange | null =>
        change && change.rho_after != null ? change : null;
    return {
        before: (line: string) => beforeOf.get(line) ?? null,
        worstOverload,
        rise: known(evolution?.most_increased),
        drop: known(evolution?.most_decreased),
    };
}

/** A loading in percent, one decimal — `—` when unknown. */
export const formatLoading = (rho: number | null): string => (rho == null ? '—' : `${(rho * 100).toFixed(1)}%`);

/** The hover text of a before → after figure: `LINE: 85.2% → 97.1% (+11.9 pts)`. */
export function loadingChangeTooltip(line: string, before: number | null, after: number | null): string {
    const delta = before != null && after != null ? (after - before) * 100 : null;
    const sign = delta != null && delta >= 0 ? '+' : '';
    return `${line}: ${formatLoading(before)} before this action (N-1) → ${formatLoading(after)} after it`
        + (delta != null ? ` (${sign}${delta.toFixed(1)} pts)` : '');
}
