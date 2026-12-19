// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

import type { ActionDetail } from '../types';

/** A line still overloaded after an action, with its loading (per-unit) when the card has a figure for it. */
export interface OverloadAfter {
    line: string;
    rho: number | null;
    /** Already overloaded in the N base case, not caused by the contingency. */
    preExisting: boolean;
}

/**
 * The lines still overloaded once the action is applied, most loaded first:
 * what the action card counts when several remain. The names come from the
 * backend's `lines_overloaded_after` (every monitored line, so a line the
 * action newly overloads is in it); without it (an older session) they are
 * rebuilt from the figures the card has. Each loading is read from the
 * contingency's overloads (`rho_after`, aligned with `linesOverloaded`) or
 * from the max loading, and the lines the action newly overloads from
 * `lines_overloaded_after_rho` (aligned with `lines_overloaded_after`); a line
 * known by name only (a session saved before that field) carries `null`. A line the
 * action leaves open at one end is left out — its loading is charging
 * current, not a residual overload.
 */
export function overloadsAfterAction(
    details: Pick<ActionDetail,
        'rho_after' | 'max_rho' | 'max_rho_line' | 'lines_overloaded_after' | 'lines_overloaded_after_rho'
        | 'half_open_overloads' | 'persistent_n_overloads'>,
    linesOverloaded: readonly string[],
    monitoringFactor: number,
): OverloadAfter[] {
    const rhoOf = new Map<string, number>();
    (details.rho_after ?? []).forEach((rho, i) => {
        const line = linesOverloaded[i];
        if (line !== undefined && rho != null) rhoOf.set(line, rho);
    });
    if (details.max_rho != null && details.max_rho_line) rhoOf.set(details.max_rho_line, details.max_rho);
    // The lines the action newly overloads: no figure in `rho_after`, which only covers the contingency's own.
    (details.lines_overloaded_after ?? []).forEach((line, i) => {
        const rho = details.lines_overloaded_after_rho?.[i];
        if (rho != null && !rhoOf.has(line)) rhoOf.set(line, rho);
    });

    const named = details.lines_overloaded_after?.length
        ? details.lines_overloaded_after
        : [...rhoOf].filter(([, rho]) => rho > monitoringFactor).map(([line]) => line);

    const halfOpen = details.half_open_overloads ?? {};
    const preExisting = new Set(details.persistent_n_overloads ?? []);
    return [...new Set(named)]
        .filter(line => !(line in halfOpen))
        .map(line => ({ line, rho: rhoOf.get(line) ?? null, preExisting: preExisting.has(line) }))
        .sort((a, b) => (b.rho ?? -Infinity) - (a.rho ?? -Infinity));
}

/** The hover text of the count: one line per overload, its loading first. */
export function overloadsTooltip(overloads: readonly OverloadAfter[], displayName: (id: string) => string): string {
    const rows = overloads.map(o =>
        `${o.rho === null ? '—' : `${(o.rho * 100).toFixed(1)}%`}  ${displayName(o.line)}${o.preExisting ? ' (already overloaded in N)' : ''}`);
    return [`${overloads.length} line${overloads.length === 1 ? '' : 's'} still overloaded after this action:`, ...rows].join('\n');
}
