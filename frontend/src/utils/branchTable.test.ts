// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

import { describe, expect, it } from 'vitest';
import { BRANCH_ALONE, branchRow, stateTable } from '../test/stateTables';
import { NO_FILTERS, filterRows, pickOptions, sortRows, toCsv, type TableFilters } from './dataTable';
import { branchTable, kindSummary, type BranchTableRow } from './branchTable';
import type { StateTableData, TableState } from './stateTables';

const flows = (rows: BranchTableRow[], state: TableState = 'action', patch: Partial<StateTableData<BranchTableRow>> = {}) =>
    stateTable(state, 'flows', rows, patch);
const kept = (rows: BranchTableRow[], patch: Partial<TableFilters>) =>
    filterRows(rows, branchTable(flows(rows)), { ...NO_FILTERS, ...patch }).map(r => r.id);
const sorted = (rows: BranchTableRow[], sort?: { key: string; dir: 'asc' | 'desc' }, state: TableState = 'action') => {
    const table = branchTable(flows(rows, state));
    return sortRows(rows, table, sort ?? table.defaultSort).map(r => r.id);
};
const options = (rows: BranchTableRow[], key: string, on: string[] = [], patch: Partial<StateTableData<BranchTableRow>> = {}) => {
    const table = branchTable(flows(rows, 'action', patch));
    return pickOptions(rows, table, table.columns.find(c => c.key === key)!, on);
};
/** Its columns, as `group › header` — what the operator reads. */
const headers = (state: TableState, rows = [branchRow('A')], patch: Partial<StateTableData<BranchTableRow>> = {}) =>
    branchTable(flows(rows, state, patch)).columns.map(c => (c.group ? `${c.group.label} › ${c.label}` : c.label));

describe('the columns of the flows', () => {
    it('are the state\'s own figures in N, with nothing to compare with', () => {
        expect(headers('n')).toEqual(['Branch', 'Type', 'kV', 'End 1 › Substation', 'End 2 › Substation', 'Flow (MW)', 'Loading']);
    });

    it('are both states\' and the change for a contingency, for an action', () => {
        const figures = (before: string, after: string) => [
            ...[before, after, 'Δ'].map(c => `Active flow (MW) › ${c}`), ...[before, after, 'Δ pt'].map(c => `Loading › ${c}`),
        ];
        expect(headers('contingency').slice(5)).toEqual(figures('N', 'N-1'));
        expect(headers('action').slice(5)).toEqual(figures('N-1', 'After'));
        // Two elements out: an N-2.
        expect(headers('contingency', undefined, { contingency: ['A', 'B'] }).slice(5)).toEqual(figures('N', 'N-2'));
    });

    it('add the regions when some are known, the countries of a grid that spans several', () => {
        const place = { region1: 'Lyon', region2: 'Lyon', country1: 'FR', country2: 'FR' };
        expect(headers('n', [branchRow('A', place)]).slice(3, 7))
            .toEqual(['End 1 › Substation', 'End 1 › Region', 'End 2 › Substation', 'End 2 › Region']);
        expect(headers('n', [branchRow('A', { ...place, region2: null, country2: 'CH' })]).slice(3, 9)).toEqual([
            'End 1 › Substation', 'End 1 › Region', 'End 1 › Ctry', 'End 2 › Substation', 'End 2 › Region', 'End 2 › Ctry',
        ]);
    });
});

describe('the filters of the flows', () => {
    const rows = [
        branchRow('A', { region1: 'Lyon', region2: 'Lyon', country1: 'FR', country2: 'FR', loading_delta: 12, p_delta: -40 }),
        branchRow('T', { kind: 'transformer', kv2: 225, region1: 'Lyon', region2: 'Lyon', country1: 'FR', country2: 'FR', loading_delta: -8 }),
        branchRow('X', { kv1: 225, kv2: 225, region1: 'Lyon', region2: null, country1: 'FR', country2: 'CH', loading_delta: 3, loading_after: null }),
        branchRow('Échalas', { vl1_name: 'ÉCHALAS 225kV', kv1: 63, kv2: 63, loading_delta: null }),
    ];

    it('keep a branch with either end at a picked voltage', () => {
        expect(kept(rows, { picks: { kv: ['225'] } })).toEqual(['T', 'X']);
        expect(kept(rows, { picks: { kv: ['400', '63'] } })).toEqual(['A', 'T', 'Échalas']);
    });

    it('read a zone at its own end, or at either end when asked', () => {
        expect(kept(rows, { picks: { country2: ['CH'] } })).toEqual(['X']);
        expect(kept(rows, { picks: { country1: ['CH'] } })).toEqual([]);
        expect(kept(rows, { picks: { country1: ['CH'] }, options: ['either_end'] })).toEqual(['X']);
        expect(kept(rows, { picks: { region2: ['Lyon'] } })).toEqual(['A', 'T']);
        expect(kept(rows, { picks: { region2: ['Lyon'] }, options: ['either_end'] })).toEqual(['A', 'T', 'X']);
    });

    it('keep the cross-border branches only — offered when the grid spans several countries', () => {
        expect(kept(rows, { options: ['cross_border'] })).toEqual(['X']);
        const offered = (some: BranchTableRow[]) => branchTable(flows(some)).options.map(o => o.key);
        expect(offered(rows)).toEqual(['either_end', 'cross_border']);
        expect(offered(rows.slice(0, 2))).toEqual(['either_end']);
    });

    it('apply each threshold to its own figure', () => {
        expect(kept(rows, { thresholds: { loading_delta: '5' } })).toEqual(['A', 'T']);
        expect(kept(rows, { thresholds: { loading_delta: '-5' } })).toEqual(['T']);
        expect(kept(rows, { thresholds: { p_delta: '30', loading_delta: '10' } })).toEqual(['A']);
        expect(kept(rows, { thresholds: { loading_after: '0' } })).toEqual(['A', 'T', 'Échalas']);
    });

    it('find a branch by its name or its id, a substation by its own', () => {
        expect(kept(rows, { text: { name: 'echalas' } })).toEqual(['Échalas']);
        expect(kept(rows, { text: { vl1_name: 'echalas 225KV' } })).toEqual(['Échalas']);
        expect(kept(rows, { text: { vl2_name: 'x_b' } })).toEqual(['X']);
        // The branch's own name is not an end's.
        expect(kept(rows, { text: { vl2_name: 'echalas 225kv' } })).toEqual([]);
        expect(kept(rows, { text: { vl2_name: 'echalas 225kv' }, options: ['either_end'] })).toEqual(['Échalas']);
        // Either end never widens the branch-name filter.
        expect(kept(rows, { text: { name: 'x_a' }, options: ['either_end'] })).toEqual([]);
    });
});

describe('the order of the flows', () => {
    const rows = [
        branchRow('small', { loading_delta: 2, p_delta: 10, loading_after: 90 }),
        branchRow('drop', { loading_delta: -15, p_delta: -60 }),
        branchRow('none', { loading_delta: null, p_delta: 90, loading_before: null, loading_after: null }),
        branchRow('rise', { loading_delta: 9, p_delta: 5, p_after: -300, loading_after: 60 }),
        branchRow('tie', { loading_delta: 2, p_delta: 40, loading_after: 55 }),
    ];

    it('opens an action on what it changes the most, whatever the sign, then on the flow change', () => {
        expect(sorted(rows)).toEqual(['drop', 'rise', 'tie', 'small', 'none']);
    });

    it('opens a state on its most loaded branches', () => {
        const order = ['small', 'rise', 'tie', 'drop', 'none'];
        expect(sorted(rows, undefined, 'contingency')).toEqual(order);
        expect(sorted(rows.map(r => ({ ...r, ...BRANCH_ALONE })), undefined, 'n')).toEqual(order);
    });

    it('takes flows by their amplitude', () => {
        expect(sorted(rows, { key: 'p_after', dir: 'desc' })[0]).toBe('rise');
        expect(sorted(rows, { key: 'loading_before', dir: 'asc' }).at(-1)).toBe('none');
    });
});

describe('the pickers of the flows', () => {
    const rows = [
        branchRow('A'),
        branchRow('T', { kv2: 225, country1: 'FR', country2: 'DE' }),
        branchRow('B', { kv1: 225, kv2: 225, country1: 'FR', country2: 'FR' }),
    ];

    it('list the voltages highest first, a branch once at each of its ends\' voltages', () => {
        expect(options(rows, 'kv')).toEqual([{ value: '400', label: '400', count: 2 }, { value: '225', label: '225', count: 2 }]);
    });

    it('list the countries by code and name, at either end when the filters read so', () => {
        const countries = { FR: 'France', DE: 'Germany' };
        expect(options(rows, 'country1', [], { countries })).toEqual([{ value: 'FR', label: 'FR — France', count: 2 }]);
        expect(options(rows, 'country1', ['either_end'], { countries }).map(o => [o.label, o.count]))
            .toEqual([['DE — Germany', 1], ['FR — France', 2]]);
    });
});

describe('every kind of branch', () => {
    const rows = [
        branchRow('L'),
        branchRow('T', { kind: 'transformer', kv2: 225 }),
        branchRow('P', { kind: 'pst' }),
        branchRow('T3', { kind: 'transformer3', kv2: 225, kv3: 63, vl3: 'T3_C', vl3_name: 'LOW 63kV' }),
        branchRow('H', { kind: 'hvdc' }),
        branchRow('H2', { kind: 'hvdc' }),
    ];

    it('is filtered, listed and sorted by kind', () => {
        expect(kept(rows, { picks: { kind: ['hvdc', 'pst'] } })).toEqual(['P', 'H', 'H2']);
        expect(options(rows, 'kind').map(o => `${o.label} ${o.count}`))
            .toEqual(['Line 1', 'Transformer 1', 'Phase shifter 1', '3-winding transformer 1', 'HVDC line 2']);
        expect(sorted(rows, { key: 'kind', dir: 'asc' })[0]).toBe('T3');
    });

    it('reads a 3-winding transformer\'s third leg in the voltage and end-2 filters', () => {
        expect(kept(rows, { picks: { kv: ['63'] } })).toEqual(['T3']);
        expect(kept(rows, { text: { vl2_name: 'low 63' } })).toEqual(['T3']);
    });

    it('is counted by kind, in the kinds\' order', () => {
        expect(kindSummary(rows)).toBe('1 line · 1 transformer · 1 phase shifter · 1 3-winding transformer · 2 HVDC lines');
        expect(kindSummary([])).toBe('');
    });
});

describe('the CSV of the flows', () => {
    const csv = (state: TableState, row: BranchTableRow) => {
        const [header, line] = toCsv([row], branchTable(flows([row], state)).csv).trim().split('\n').map(l => l.split(','));
        return Object.fromEntries(header.map((h, i) => [h, line[i]]));
    };

    it('names the states it compares', () => {
        const row = branchRow('L1', { p_before: -12.5, loading_delta: null, vl3_name: 'LOW 63kV' });
        expect(csv('action', row)).toMatchObject({
            id: 'L1', kind: 'line', end3_name: 'LOW 63kV', p_n1_mw: '-12.5', p_after_mw: '100', p_delta_mw: '0',
            loading_n1_pct: '50', loading_after_pct: '50', loading_delta_pt: '', status_n1: 'closed', status_after: 'closed',
        });
        expect(csv('contingency', row)).toMatchObject({ p_n_mw: '-12.5', p_n1_mw: '100', loading_n_pct: '50', status_n: 'closed' });
    });

    it('has the state\'s own figures alone without another state', () => {
        const columns = Object.keys(csv('n', branchRow('L1', BRANCH_ALONE)));
        expect(columns.slice(-3)).toEqual(['p_n_mw', 'loading_n_pct', 'status_n']);
        expect(columns.some(c => c.includes('delta'))).toBe(false);
    });
});
