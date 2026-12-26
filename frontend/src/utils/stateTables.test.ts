// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

import { describe, expect, it } from 'vitest';
import { stateTable } from '../test/stateTables';
import { STATE_VIEWS, TABLE_STATES, contingencyName, countryLabel, csvFileName, stateLabel, stateNames, viewOf } from './stateTables';

describe('the views of a state', () => {
    it('are the injections and the consigned lines of the situation, the flows and the injections of the others', () => {
        expect(STATE_VIEWS.context).toEqual(['injections', 'consignations']);
        for (const state of ['n', 'contingency', 'action'] as const) expect(STATE_VIEWS[state]).toEqual(['flows', 'injections']);
    });

    it('open on the state\'s first, and stay on the operator\'s where the state has it', () => {
        expect(viewOf('context', null)).toBe('injections');
        expect(viewOf('n', null)).toBe('flows');
        expect(viewOf('action', 'injections')).toBe('injections');
        expect(viewOf('n', 'consignations')).toBe('flows');
        expect(viewOf('context', 'flows')).toBe('injections');
    });
});

describe('the names of the states', () => {
    it('count what the contingency disconnects, as its tab does', () => {
        expect(contingencyName(['A'])).toBe('N-1');
        expect(contingencyName(['A', 'B'])).toBe('N-2');
        expect(contingencyName([])).toBe('N-1');
        expect(stateNames({ state: 'contingency', contingency: ['A', 'B'] })).toMatchObject({ before: 'N', after: 'N-2' });
        expect(stateNames({ state: 'action', contingency: ['A'] })).toMatchObject({ before: 'N-1', after: 'After' });
    });

    it('are their tabs\'', () => {
        expect(TABLE_STATES.map(state => stateLabel(state, ['A', 'B']))).toEqual(['Context', 'Network (N)', 'Contingency (N-2)', 'Remedial action']);
        expect(stateLabel('contingency', [])).toBe('Contingency');
    });

    it('have none before a state on its own', () => {
        expect(stateNames({ state: 'context', contingency: [] }).before).toBeNull();
        expect(stateNames({ state: 'n', contingency: [] }).before).toBeNull();
    });
});

describe('countryLabel', () => {
    it('reads a code with its name, alone without one', () => {
        const label = countryLabel({ FR: 'France', XX: 'XX' });
        expect(label('FR')).toBe('FR — France');
        expect(label('XX')).toBe('XX');
        expect(label('CH')).toBe('CH');
    });
});

describe('csvFileName', () => {
    it('says what the file holds: the view, the state, the contingency or the action', () => {
        expect(csvFileName(stateTable('context', 'injections', []))).toBe('injections_situation.csv');
        expect(csvFileName(stateTable('context', 'consignations', []))).toBe('consignations.csv');
        expect(csvFileName(stateTable('n', 'flows', []))).toBe('flows_n.csv');
        expect(csvFileName(stateTable('contingency', 'flows', [], { contingency: ['A.B', 'way/12'] }))).toBe('flows_n1_A.B_way_12.csv');
        expect(csvFileName(stateTable('action', 'injections', [], { action_id: 'disco X/1' }))).toBe('injections_after_disco_X_1.csv');
    });
});
