// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

import { describe, it, expect } from 'vitest';
import { formatLoading, loadingChangeTooltip, loadingEvolutionView } from './loadingEvolution';

describe('loadingEvolutionView', () => {
    const evolution = {
        max_line: { line: 'MAX', rho_before: 0.852, rho_after: 0.971 },
        most_increased: { line: 'UP', rho_before: 0.7, rho_after: 0.85 },
        most_decreased: { line: 'DOWN', rho_before: 0.9, rho_after: 0.6 },
    };

    it('reads the N-1 loading of the contingency overloads and of the backend figures', () => {
        const view = loadingEvolutionView(
            { rho_before: [1.18, 1.02], max_rho_line: 'MAX', loading_evolution: evolution }, ['OVL_1', 'OVL_2']);
        expect(view.before('OVL_1')).toBe(1.18);
        expect(view.before('OVL_2')).toBe(1.02);
        expect(view.before('MAX')).toBe(0.852);
        expect(view.before('UP')).toBe(0.7);
        expect(view.before('DOWN')).toBe(0.9);
        expect(view.before('ELSEWHERE')).toBeNull();
        expect(view.rise).toEqual(evolution.most_increased);
        expect(view.drop).toEqual(evolution.most_decreased);
    });

    it('names the contingency overload that was the most loaded in N-1', () => {
        const view = loadingEvolutionView(
            { rho_before: [1.02, null as unknown as number, 1.18], max_rho_line: 'X', loading_evolution: null }, ['A', 'B', 'C']);
        expect(view.worstOverload).toBe('C');
        expect(loadingEvolutionView({ rho_before: null, max_rho_line: 'X' }, []).worstOverload).toBeNull();
    });

    it('a session saved before loading_evolution: the overloads alone, no rise nor drop', () => {
        const view = loadingEvolutionView({ rho_before: [1.05], max_rho_line: 'LINE_A' }, ['LINE_A']);
        expect(view.before('LINE_A')).toBe(1.05);
        expect(view.rise).toBeNull();
        expect(view.drop).toBeNull();
    });

    it('the contingency\'s own figure wins over the backend\'s for an overload', () => {
        const view = loadingEvolutionView({
            rho_before: [1.05], max_rho_line: 'LINE_A',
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
