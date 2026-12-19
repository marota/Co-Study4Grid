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

type EvolutionDetails = Pick<ActionDetail, 'rho_before' | 'rho_after' | 'max_rho_line' | 'loading_evolution'>;

/** One of the contingency's constraints on the card: its loading N-1 → after the action. */
export interface ConstraintRow {
    line: string;
    before: number | null;
    after: number;
}

/** What the viewing action card reads of how the action moved the loadings, N-1 → after it. */
export interface LoadingEvolutionView {
    /** The N-1 loading of a line, when the card has it (`null` otherwise). */
    before: (line: string) => number | null;
    /**
     * Every line the contingency overloads, most loaded before the action
     * first — those left out of the analysis too, when the backend gave them.
     */
    constraints: ConstraintRow[];
    /** The contingency's overload that was the most loaded before the action (N-1). */
    worstOverload: string | null;
    /** The line the action loads the most among those it leaves at or above the threshold. */
    rise: LoadingChange | null;
    /** The line the action relieves the most among those at or above the threshold in N-1. */
    drop: LoadingChange | null;
}

/**
 * The contingency's constraints, N-1 → after the action: the backend's
 * `loading_evolution.constraints` (every N-1 overload, the ones the operator
 * left out of the analysis included), else — a payload that predates it —
 * the analysed overloads, from `rho_before` / `rho_after` (aligned with
 * `linesOverloaded`). Most loaded before the action first.
 */
function constraintRows(details: EvolutionDetails, linesOverloaded: readonly string[]): ConstraintRow[] {
    const given = details.loading_evolution?.constraints;
    const rows = given?.length
        ? given.map(c => ({ line: c.line, before: c.rho_before, after: c.rho_after }))
        : linesOverloaded.map((line, i) => ({
            line, before: details.rho_before?.[i] ?? null, after: details.rho_after?.[i] ?? null,
        }));
    return rows
        .filter((r): r is ConstraintRow => r.after != null)
        .sort((a, b) => (b.before ?? -Infinity) - (a.before ?? -Infinity));
}

/**
 * The N-1 → after-action figures of an action card. The N-1 loading of a line
 * comes from the contingency's constraints (see `constraintRows`) or from the
 * backend's `loading_evolution` (the max line, the rise, the drop, the lines
 * still overloaded after the action); a session
 * saved before `loading_evolution` existed has the analysed overloads only,
 * and no rise / drop.
 */
export function loadingEvolutionView(details: EvolutionDetails, linesOverloaded: readonly string[]): LoadingEvolutionView {
    const evolution = details.loading_evolution ?? null;
    const constraints = constraintRows(details, linesOverloaded);
    const beforeOf = new Map<string, number>();
    for (const c of constraints) {
        if (c.before != null) beforeOf.set(c.line, c.before);
    }
    (details.rho_before ?? []).forEach((rho, i) => {
        const line = linesOverloaded[i];
        if (line !== undefined && rho != null && !beforeOf.has(line)) beforeOf.set(line, rho);
    });
    for (const change of [evolution?.max_line, evolution?.most_increased, evolution?.most_decreased, ...(evolution?.overloads_after ?? [])]) {
        if (change && change.rho_before != null && !beforeOf.has(change.line)) beforeOf.set(change.line, change.rho_before);
    }

    const known = (change: LoadingChange | null | undefined): LoadingChange | null =>
        change && change.rho_after != null ? change : null;
    return {
        before: (line: string) => beforeOf.get(line) ?? null,
        constraints,
        worstOverload: constraints[0]?.before != null ? constraints[0].line : null,
        rise: known(evolution?.most_increased),
        drop: known(evolution?.most_decreased),
    };
}

/** The contingency's constraints once the action is applied — the card's and the Compare table's. */
export interface PriorConstraints {
    /** The one still the most loaded after the action: the one put forward. */
    shown: ConstraintRow | null;
    /** All the others, most loaded after the action first. */
    others: ConstraintRow[];
    /** How many of them all the action resolves: at or below the monitoring factor after it. */
    resolved: number;
    total: number;
}

/** See {@link PriorConstraints}; the constraints as {@link loadingEvolutionView} reads them. */
export function priorConstraints(
    details: EvolutionDetails, linesOverloaded: readonly string[], monitoringFactor: number,
): PriorConstraints {
    const rows = [...loadingEvolutionView(details, linesOverloaded).constraints].sort((a, b) => b.after - a.after);
    return {
        shown: rows[0] ?? null,
        others: rows.slice(1),
        resolved: rows.filter(r => r.after <= monitoringFactor).length,
        total: rows.length,
    };
}

/**
 * The hover text of the resolved-constraints indicator: how many the action
 * resolves, then each constraint but the one put forward, before → after.
 */
export function resolvedConstraintsTooltip(
    p: PriorConstraints, displayName: (id: string) => string, monitoringFactor: number,
): string {
    const head = `${p.resolved} of the ${p.total} constraint${p.total === 1 ? '' : 's'} before this action resolved by it`
        + ` (${formatLoading(monitoringFactor)} or below after it)`;
    if (p.others.length === 0) return head;
    const rows = p.others.map(o => `${formatLoading(o.before)} → ${formatLoading(o.after)}  ${displayName(o.line)}`
        + (o.after <= monitoringFactor ? ' — resolved' : ' — still overloaded'));
    return [head, `${p.shown ? `Besides ${displayName(p.shown.line)}` : 'The constraints'}, before (N-1) → after:`, ...rows].join('\n');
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
