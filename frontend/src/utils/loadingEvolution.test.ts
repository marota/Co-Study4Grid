// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

import { describe, it, expect } from 'vitest';
import { formatLoading, loadingChangeTooltip, loadingEvolutionView, priorConstraints, resolvedConstraintsTooltip } from './loadingEvolution';

describe('loadingEvolutionView', () => {
    const evolution = {
        max_line: { line: 'MAX', rho_before: 0.852, rho_after: 0.971 },
        most_increased: { line: 'UP', rho_before: 0.7, rho_after: 0.85 },
        most_decreased: { line: 'DOWN', rho_before: 0.9, rho_after: 0.6 },
    };

    it('reads the N-1 loading of the contingency overloads and of the backend figures', () => {
        const view = loadingEvolutionView(
            { rho_before: [1.18, 1.02], rho_after: [0.95, 0.9], max_rho_line: 'MAX', loading_evolution: evolution }, ['OVL_1', 'OVL_2']);
        expect(view.before('OVL_1')).toBe(1.18);
        expect(view.before('OVL_2')).toBe(1.02);
        expect(view.before('MAX')).toBe(0.852);
        expect(view.before('UP')).toBe(0.7);
        expect(view.before('DOWN')).toBe(0.9);
        expect(view.before('ELSEWHERE')).toBeNull();
        const withAfter = loadingEvolutionView({
            rho_before: [], rho_after: [], max_rho_line: 'MAX',
            loading_evolution: { ...evolution, overloads_after: [{ line: 'NEW', rho_before: 0.88, rho_after: 1.05 }] },
        }, []);
        expect(withAfter.before('NEW')).toBe(0.88);
        expect(view.rise).toEqual(evolution.most_increased);
        expect(view.drop).toEqual(evolution.most_decreased);
    });

    it('names the contingency overload that was the most loaded in N-1', () => {
        const view = loadingEvolutionView({
            rho_before: [1.02, null as unknown as number, 1.18], rho_after: [0.9, 0.8, 0.95],
            max_rho_line: 'X', loading_evolution: null,
        }, ['A', 'B', 'C']);
        expect(view.worstOverload).toBe('C');
        expect(loadingEvolutionView({ rho_before: null, rho_after: null, max_rho_line: 'X' }, []).worstOverload).toBeNull();
    });

    it('gives every constraint of the contingency, those left out of the analysis too, most loaded first', () => {
        // The analysis kept OVL_A only (rho_before / rho_after); the backend
        // gives the deselected OVL_B as well.
        const view = loadingEvolutionView({
            rho_before: [1.02], rho_after: [0.9], max_rho_line: 'MAX',
            loading_evolution: {
                ...evolution,
                constraints: [
                    { line: 'OVL_A', rho_before: 1.02, rho_after: 0.9 },
                    { line: 'OVL_B', rho_before: 1.15, rho_after: 1.01 },
                ],
            },
        }, ['OVL_A']);
        expect(view.constraints).toEqual([
            { line: 'OVL_B', before: 1.15, after: 1.01 },
            { line: 'OVL_A', before: 1.02, after: 0.9 },
        ]);
        expect(view.worstOverload).toBe('OVL_B');
        expect(view.before('OVL_B')).toBe(1.15);
    });

    it('without the backend\'s constraints: the analysed overloads, from rho_before / rho_after', () => {
        const view = loadingEvolutionView(
            { rho_before: [1.02, 1.15], rho_after: [0.9, null as unknown as number], max_rho_line: 'X', loading_evolution: evolution },
            ['OVL_A', 'OVL_B']);
        // OVL_B has no loading after the action: no row.
        expect(view.constraints).toEqual([{ line: 'OVL_A', before: 1.02, after: 0.9 }]);
    });

    it('a session saved before loading_evolution: the overloads alone, no rise nor drop', () => {
        const view = loadingEvolutionView({ rho_before: [1.05], rho_after: [0.85], max_rho_line: 'LINE_A' }, ['LINE_A']);
        expect(view.before('LINE_A')).toBe(1.05);
        expect(view.rise).toBeNull();
        expect(view.drop).toBeNull();
    });

    it('the contingency\'s own figure wins over the backend\'s for an overload', () => {
        const view = loadingEvolutionView({
            rho_before: [1.05], rho_after: [0.9], max_rho_line: 'LINE_A',
            loading_evolution: { ...evolution, max_line: { line: 'LINE_A', rho_before: 1.049, rho_after: 0.9 } },
        }, ['LINE_A']);
        expect(view.before('LINE_A')).toBe(1.05);
    });
});

describe('loadingChangeTooltip / formatLoading', () => {
    it('says both loadings and the change in points', () => {
        expect(loadingChangeTooltip('Line A', 0.852, 0.971))
            .toBe('Line A: 85.2% before this action (N-1) → 97.1% after it (+11.9 pts)');
        expect(loadingChangeTooltip('Line A', 0.9, 0.6))
            .toBe('Line A: 90.0% before this action (N-1) → 60.0% after it (-30.0 pts)');
    });

    it('leaves the change out when a loading is unknown', () => {
        expect(loadingChangeTooltip('Line A', null, 0.6)).toBe('Line A: — before this action (N-1) → 60.0% after it');
        expect(formatLoading(null)).toBe('—');
    });
});

describe('priorConstraints / resolvedConstraintsTooltip', () => {
    const details = {
        rho_before: [1.18, 1.02], rho_after: [0.95, 0.9], max_rho_line: 'MAX',
        loading_evolution: {
            max_line: null, most_increased: null, most_decreased: null,
            constraints: [
                { line: 'OVL_1', rho_before: 1.18, rho_after: 0.95 },
                { line: 'OVL_2', rho_before: 1.02, rho_after: 0.9 },
                { line: 'OVL_3', rho_before: 1.25, rho_after: 1.04 },
            ],
        },
    };

    it('puts forward the constraint still the most loaded after the action and counts those resolved', () => {
        const p = priorConstraints(details, ['OVL_1', 'OVL_2'], 0.95);
        expect(p.shown).toEqual({ line: 'OVL_3', before: 1.25, after: 1.04 });
        expect(p.others.map(o => o.line)).toEqual(['OVL_1', 'OVL_2']);
        // At or below the monitoring factor: resolved (OVL_1 at 95.0 % included).
        expect(p).toMatchObject({ resolved: 2, total: 3 });
    });

    it('lists the others before → after, resolved or not', () => {
        const p = priorConstraints({ ...details, loading_evolution: { ...details.loading_evolution, constraints: [
            { line: 'A', rho_before: 1.2, rho_after: 0.8 }, { line: 'B', rho_before: 1.1, rho_after: 1.0 },
            { line: 'C', rho_before: 1.05, rho_after: 0.99 },
        ] } }, [], 0.95);
        expect(resolvedConstraintsTooltip(p, id => `name ${id}`, 0.95).split('\n')).toEqual([
            '1 of the 3 constraints before this action resolved by it (95.0% or below after it)',
            'Besides name B, before (N-1) → after:',
            '105.0% → 99.0%  name C — still overloaded',
            '120.0% → 80.0%  name A — resolved',
        ]);
    });

    it('no constraint: nothing shown, nothing counted', () => {
        expect(priorConstraints({ rho_before: null, rho_after: null, max_rho_line: '' }, [], 0.95))
            .toEqual({ shown: null, others: [], resolved: 0, total: 0 });
    });
});
