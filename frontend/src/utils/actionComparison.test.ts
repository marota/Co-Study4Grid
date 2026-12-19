// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

import { describe, it, expect } from 'vitest';
import type { ActionDetail } from '../types';
import {
    buildComparisonRows,
    DEFAULT_COMPARISON_SORT,
    residualOverload,
    sortComparisonRows,
    type ComparisonRow,
} from './actionComparison';

const detail = (over: Partial<ActionDetail>): ActionDetail => ({
    description_unitaire: 'd',
    rho_before: null,
    rho_after: null,
    max_rho: null,
    max_rho_line: '',
    is_rho_reduction: true,
    ...over,
});

describe('residualOverload', () => {
    it('picks the contingency overload still the most loaded after the action, with its N-1 loading', () => {
        const o = residualOverload(detail({ rho_before: [1.3, 1.1], rho_after: [0.82, 0.97] }), ['L_A', 'L_B']);
        expect(o).toEqual({ line: 'L_B', rho: 0.97, rhoBefore: 1.1 });
    });

    it('keeps the first line on a tie, and names a line past the list by its index (as the card does)', () => {
        expect(residualOverload(detail({ rho_after: [0.9, 0.9] }), ['L_A', 'L_B'])?.line).toBe('L_A');
        expect(residualOverload(detail({ rho_after: [0.5, 0.9] }), ['L_A'])).toEqual({ line: 'line 1', rho: 0.9, rhoBefore: null });
    });

    it('reads every constraint the backend gives, those left out of the analysis too', () => {
        // The analysis kept L_A; L_B, deselected, is still the most loaded after the action.
        const o = residualOverload(detail({
            rho_before: [1.3], rho_after: [0.82],
            loading_evolution: {
                max_line: null, most_increased: null, most_decreased: null,
                constraints: [
                    { line: 'L_A', rho_before: 1.3, rho_after: 0.82 },
                    { line: 'L_B', rho_before: 1.1, rho_after: 0.97 },
                ],
            },
        }), ['L_A']);
        expect(o).toEqual({ line: 'L_B', rho: 0.97, rhoBefore: 1.1 });
    });

    it('skips missing / non-finite figures and gives null without any', () => {
        const after = [null, Number.NaN, 0.7] as unknown as number[];
        expect(residualOverload(detail({ rho_after: after }), ['L_A', 'L_B', 'L_C'])?.line).toBe('L_C');
        expect(residualOverload(detail({ rho_after: null }), ['L_A'])).toBeNull();
        expect(residualOverload(detail({ rho_after: [] }), ['L_A'])).toBeNull();
    });
});

describe('buildComparisonRows', () => {
    it('gives each action its residual overload, its max loading and whether it is a fault', () => {
        const rows = buildComparisonRows([
            { id: 'a', status: 'selected', details: detail({ rho_after: [0.9], max_rho: 1.02, max_rho_line: 'L_X' }) },
            { id: 'b', status: 'rejected', details: detail({ rho_after: [0.6], max_rho: 0.6, max_rho_line: '' }) },
            { id: 'c', status: 'suggested', details: detail({ non_convergence: 'diverged' }) },
        ], ['L_A'], 0.95);
        expect(rows.map(r => [r.id, r.status, r.overload?.line ?? null, r.max, r.isFault])).toEqual([
            ['a', 'selected', 'L_A', { line: 'L_X', rho: 1.02 }, false],
            ['b', 'rejected', 'L_A', { line: null, rho: 0.6 }, false],
            ['c', 'suggested', null, null, true],
        ]);
    });

    it('gives each action its constraints resolved and its lines still overloaded', () => {
        const [row] = buildComparisonRows([
            { id: 'a', status: 'selected', details: detail({ rho_before: [1.3, 1.1], rho_after: [0.82, 0.97], max_rho: 1.04, max_rho_line: 'L_X' }) },
        ], ['L_A', 'L_B'], 0.95);
        expect(row.priors).toMatchObject({ resolved: 1, total: 2, shown: { line: 'L_B', after: 0.97 } });
        expect(row.priors.others.map(o => o.line)).toEqual(['L_A']);
        expect(row.overloadsLeft.map(o => o.line)).toEqual(['L_X', 'L_B']);
    });

    it('counts an islanding as a fault and drops an entry without details', () => {
        const rows = buildComparisonRows([
            { id: 'i', status: 'suggested', details: detail({ is_islanded: true, max_rho: 0.4, max_rho_line: 'L_A' }) },
            { id: 'x', status: 'suggested', details: undefined as unknown as ActionDetail },
        ], ['L_A'], 0.95);
        expect(rows).toHaveLength(1);
        expect(rows[0].isFault).toBe(true);
    });
});

describe('sortComparisonRows', () => {
    const row = (id: string, overload: number | null, max: number | null, isFault = false): ComparisonRow => ({
        id,
        details: detail({}),
        status: 'suggested',
        overload: overload == null ? null : { line: 'L_A', rho: overload, rhoBefore: null },
        max: max == null ? null : { line: 'L_X', rho: max },
        isFault,
    });
    const ids = (rows: ComparisonRow[]) => rows.map(r => r.id);

    it('opens on the feed order: the lowest max loading first', () => {
        expect(DEFAULT_COMPARISON_SORT).toEqual({ key: 'max', dir: 'asc' });
        const rows = [row('high', 0.5, 1.1), row('low', 0.9, 0.8), row('mid', 0.7, 0.95)];
        expect(ids(sortComparisonRows(rows, DEFAULT_COMPARISON_SORT))).toEqual(['low', 'mid', 'high']);
    });

    it('sorts by the overload loading either way, the max loading breaking a tie', () => {
        const rows = [row('a', 0.9, 1.0), row('b', 0.7, 0.9), row('c', 0.9, 0.8)];
        expect(ids(sortComparisonRows(rows, { key: 'overload', dir: 'asc' }))).toEqual(['b', 'c', 'a']);
        expect(ids(sortComparisonRows(rows, { key: 'overload', dir: 'desc' }))).toEqual(['a', 'c', 'b']);
    });

    it('puts faults, then rows without a figure, last whatever the direction', () => {
        const rows = [row('fault', 0.1, 0.1, true), row('none', null, null), row('x', 0.5, 0.5), row('y', 0.6, 0.6)];
        expect(ids(sortComparisonRows(rows, { key: 'max', dir: 'asc' }))).toEqual(['x', 'y', 'none', 'fault']);
        expect(ids(sortComparisonRows(rows, { key: 'max', dir: 'desc' }))).toEqual(['y', 'x', 'none', 'fault']);
    });

    it('leaves the input untouched', () => {
        const rows = [row('b', 0.9, 0.9), row('a', 0.1, 0.1)];
        sortComparisonRows(rows, DEFAULT_COMPARISON_SORT);
        expect(ids(rows)).toEqual(['b', 'a']);
    });
});
