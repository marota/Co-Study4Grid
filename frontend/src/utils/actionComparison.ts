// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

/**
 * The rows of the Compare Actions table: for each action the feed lists,
 * the line the contingency overloaded that is still the most loaded after
 * it, how many of those it resolves, the most loaded line of the network
 * after it and how many lines stay overloaded — the figures an action card
 * gives (see docs/features/action-card.md § "Compare Actions").
 */

import type { ActionDetail } from '../types';
import { priorConstraints, type PriorConstraints } from './loadingEvolution';
import { overloadsAfterAction, type OverloadAfter } from './overloadsAfter';

/** Where the action sits in the feed. */
export type ComparisonStatus = 'selected' | 'suggested' | 'rejected';

/** A loading after the action (per-unit, on `max_rho`'s scale) and its line. */
export interface LineLoading {
    line: string;
    rho: number;
}

export interface ComparisonRow {
    id: string;
    details: ActionDetail;
    status: ComparisonStatus;
    /** Of the lines the contingency overloads, the one still the most loaded
     *  after the action, with its N-1 loading. `null` without a figure. */
    overload: (LineLoading & { rhoBefore: number | null }) | null;
    /** The highest line loading in the network after the action (`max_rho`);
     *  `line` is `null` when the backend names none. */
    max: { line: string | null; rho: number } | null;
    /** The contingency's constraints after the action: how many it resolves,
     *  the others than `overload` (the card's resolved pill). */
    priors: PriorConstraints;
    /** The lines still overloaded after the action (the card's count pill). */
    overloadsLeft: OverloadAfter[];
    /** A load-flow failure or an islanding: its figures do not compare. */
    isFault: boolean;
}

const isFigure = (rho: number | null | undefined): rho is number =>
    typeof rho === 'number' && Number.isFinite(rho);

/**
 * The contingency's overloaded line still the most loaded after the action —
 * of every constraint the backend gives (`loading_evolution.constraints`, the
 * ones left out of the analysis too), else of `rho_after` / `rho_before`,
 * aligned with `linesOverloaded`, as the action card reads them.
 */
export const residualOverload = (
    details: Pick<ActionDetail, 'rho_after' | 'rho_before' | 'loading_evolution'>,
    linesOverloaded: readonly string[],
): ComparisonRow['overload'] => {
    let best: ComparisonRow['overload'] = null;
    for (const c of details.loading_evolution?.constraints ?? []) {
        if (!isFigure(c.rho_after) || (best && c.rho_after <= best.rho)) continue;
        best = { line: c.line, rho: c.rho_after, rhoBefore: isFigure(c.rho_before) ? c.rho_before : null };
    }
    if (best) return best;
    const after = details.rho_after ?? [];
    for (let i = 0; i < after.length; i++) {
        const rho = after[i];
        if (!isFigure(rho) || (best && rho <= best.rho)) continue;
        const before = details.rho_before?.[i];
        best = { line: linesOverloaded[i] || `line ${i}`, rho, rhoBefore: isFigure(before) ? before : null };
    }
    return best;
};

export const buildComparisonRows = (
    entries: readonly { id: string; details: ActionDetail; status: ComparisonStatus }[],
    linesOverloaded: readonly string[],
    monitoringFactor: number,
): ComparisonRow[] => entries.filter(e => e.details).map(({ id, details, status }) => ({
    id,
    details,
    status,
    overload: residualOverload(details, linesOverloaded),
    max: isFigure(details.max_rho) ? { line: details.max_rho_line || null, rho: details.max_rho } : null,
    priors: priorConstraints(details, linesOverloaded, monitoringFactor),
    overloadsLeft: overloadsAfterAction(details, linesOverloaded, monitoringFactor),
    isFault: !!(details.non_convergence || details.is_islanded),
}));

/** The loading column the table is sorted by. */
export type ComparisonSortKey = 'overload' | 'max';

export interface ComparisonSort {
    key: ComparisonSortKey;
    dir: 'asc' | 'desc';
}

/** The feed's own order: the lowest max loading first. */
export const DEFAULT_COMPARISON_SORT: ComparisonSort = { key: 'max', dir: 'asc' };

const figureOf = (row: ComparisonRow, key: ComparisonSortKey): number | null =>
    (key === 'max' ? row.max?.rho : row.overload?.rho) ?? null;

/**
 * Rows by the loading of the sorted column, the other column breaking a tie.
 * Faults come last whatever the direction — as in the feed — and so do the
 * rows without a figure in the column.
 */
export const sortComparisonRows = (rows: readonly ComparisonRow[], sort: ComparisonSort): ComparisonRow[] => {
    const sign = sort.dir === 'asc' ? 1 : -1;
    const keys: ComparisonSortKey[] = sort.key === 'max' ? ['max', 'overload'] : ['overload', 'max'];
    return [...rows].sort((a, b) => {
        if (a.isFault !== b.isFault) return a.isFault ? 1 : -1;
        for (const key of keys) {
            const va = figureOf(a, key);
            const vb = figureOf(b, key);
            if (va === vb) continue;
            if (va === null) return 1;
            if (vb === null) return -1;
            return (va - vb) * sign;
        }
        return 0;
    });
};
