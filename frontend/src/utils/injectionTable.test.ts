// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

import { describe, expect, it } from 'vitest';
import { INJECTION_ALONE, injectionRow, loadRow, stateTable } from '../test/stateTables';
import { NO_FILTERS, filterRows, pickOptions, sortRows, toCsv, type TableFilters } from './dataTable';
import {
    injectionTable, injectionTotals, powerSummary, standingOf, type InjectionRow, type InjectionStatus,
} from './injectionTable';
import type { StateTableData, TableState } from './stateTables';

const injections = (rows: InjectionRow[], state: TableState = 'contingency', patch: Partial<StateTableData<InjectionRow>> = {}) =>
    stateTable(state, 'injections', rows, patch);
const kept = (rows: InjectionRow[], patch: Partial<TableFilters>) =>
    filterRows(rows, injectionTable(injections(rows)), { ...NO_FILTERS, ...patch }).map(r => r.id);
const headers = (state: TableState, rows = [injectionRow('G')]) =>
    injectionTable(injections(rows, state)).columns.map(c => (c.group ? `${c.group.label} › ${c.label}` : c.label));

const exchangeRow = (id: string, patch: Partial<InjectionRow> = {}): InjectionRow =>
    loadRow(id, { kind: 'exchange', type: 'exchange', ...patch });

describe('the columns of the injections', () => {
    const limits = ['Set point', 'Pmin', 'Pmax', '% Pmax'].map(c => `Set point and limits (MW) › ${c}`);

    it('are the state\'s own power for a state with nothing to compare with', () => {
        for (const state of ['context', 'n'] as const) {
            expect(headers(state)).toEqual(['Injection', 'Type', 'Substation', 'kV', 'Status', 'Power (MW)', ...limits]);
        }
    });

    it('are both states\' and the change for a contingency, for an action', () => {
        const power = (before: string, after: string) => [before, after, 'Δ'].map(c => `Active power (MW) › ${c}`);
        expect(headers('contingency').slice(5)).toEqual([...power('N', 'N-1'), ...limits]);
        expect(headers('action').slice(5)).toEqual([...power('N-1', 'After'), ...limits]);
    });

    it('add the region when some are known, the country of a grid that spans several', () => {
        const rows = [injectionRow('A', { region: 'Lyon', country: 'FR' }), injectionRow('B', { country: 'CH' })];
        expect(headers('n', rows).slice(2, 5)).toEqual(['Substation', 'Region', 'Ctry']);
        expect(headers('n', rows.slice(0, 1)).slice(2, 5)).toEqual(['Substation', 'Region', 'kV']);
    });
});

describe('standingOf', () => {
    const standing = (status_before: InjectionStatus | null, status_after: InjectionStatus) => standingOf({ status_before, status_after });

    it('says where an injection stands in a state on its own', () => {
        expect(standing(null, 'connected')).toBe('in_service');
        expect(standing(null, 'disconnected')).toBe('disconnected');
        expect(standing(null, 'off_voltage')).toBe('off_voltage');
    });

    it('says what became of it beside another state', () => {
        expect(standing('connected', 'connected')).toBe('in_service');
        expect(standing('connected', 'disconnected')).toBe('lost');
        expect(standing('connected', 'off_voltage')).toBe('lost');
        expect(standing('disconnected', 'connected')).toBe('back');
        expect(standing('off_voltage', 'connected')).toBe('back');
        expect(standing('disconnected', 'disconnected')).toBe('disconnected');
    });
});

describe('the power of the rows', () => {
    const rows = [
        injectionRow('G', { p_before: 900, p_after: 0 }),
        injectionRow('PUMP', { type: 'storage', p_before: -200, p_after: -150 }),
        injectionRow('BATT', { kind: 'battery', type: 'battery', p_before: 10, p_after: 10 }),
        injectionRow('OFF', { p_before: null, p_after: null }),
        loadRow('L', { p_before: 500, p_after: 480 }),
        exchangeRow('X', { p_before: -300, p_after: -300 }),
    ];

    it('counts what units pump as a consumption, as the Context map does', () => {
        expect(injectionTotals(rows, 'p_after')).toEqual({ production: 10, consumption: 630, exchange: -300 });
        expect(injectionTotals(rows, 'p_before')).toEqual({ production: 910, consumption: 700, exchange: -300 });
    });

    it('is summed up by family, with what each was when it changed', () => {
        expect(powerSummary(rows, true)).toBe('production 910 → 10 MW · consumption 700 → 630 MW · net import 300 MW');
        expect(powerSummary(rows, false)).toBe('production 10 MW · consumption 630 MW · net import 300 MW');
        expect(powerSummary([exchangeRow('X', { p_after: 1250 })], false)).toBe('net export 1,250 MW');
    });

    it('names the families shown only', () => {
        expect(powerSummary([loadRow('L')], true)).toBe('consumption 100 MW');
        expect(powerSummary([injectionRow('G')], true)).toBe('production 100 MW');
        expect(powerSummary([], true)).toBe('');
    });
});

describe('the filters of the injections', () => {
    const rows = [
        injectionRow('N1', { vl_name: 'CIVAUX 400kV', p_after: 0, p_delta: -100, status_after: 'disconnected' }),
        injectionRow('W1', { type: 'wind', kv: 63, p_share: 20, p_delta: 0.4 }),
        loadRow('L1', { name: 'Load — ATTAQUES', p_after: 40, kv: 225 }),
        loadRow('L2', { type: 'load_fictitious', p_after: 0, status_before: 'off_voltage', status_after: 'off_voltage' }),
    ];

    it('keep one family at a time — the exchanges offered when the grid has some', () => {
        expect(kept(rows, { picks: { family: ['production'] } })).toEqual(['N1', 'W1']);
        expect(kept(rows, { picks: { family: ['consumption'] } })).toEqual(['L1', 'L2']);
        const offered = (some: InjectionRow[]) => injectionTable(injections(some)).choice!.options.map(o => o.label);
        expect(offered(rows)).toEqual(['Production', 'Consumption']);
        expect(offered([...rows, exchangeRow('X')])).toEqual(['Production', 'Consumption', 'Exchanges']);
        expect(kept([...rows, exchangeRow('X')], { picks: { family: ['exchange'] } })).toEqual(['X']);
    });

    it('keep the types, the voltages, what became of each', () => {
        expect(kept(rows, { picks: { type: ['wind', 'load'] } })).toEqual(['W1', 'L1']);
        expect(kept(rows, { picks: { kv: ['225', '63'] } })).toEqual(['W1', 'L1']);
        expect(kept(rows, { picks: { status: ['lost'] } })).toEqual(['N1']);
        const table = injectionTable(injections(rows));
        const listed = (key: string) => pickOptions(rows, table, table.columns.find(c => c.key === key)!, []).map(o => o.label);
        expect(listed('type')).toEqual(['Nuclear', 'Wind', 'Load', 'Fictitious load']);
        expect(listed('status')).toEqual(['In service', 'Lost', 'Off voltage']);
    });

    it('find an injection by its name or its id, a substation by its own, a figure by its threshold', () => {
        expect(kept(rows, { text: { name: 'attaques' } })).toEqual(['L1']);
        expect(kept(rows, { text: { name: 'l1' } })).toEqual(['L1']);
        expect(kept(rows, { text: { vl_name: 'civaux' } })).toEqual(['N1']);
        expect(kept(rows, { thresholds: { p_delta: '1' } })).toEqual(['N1']);
        // A load has no share of a Pmax.
        expect(kept(rows, { thresholds: { p_share: '<30' } })).toEqual(['W1']);
    });
});

describe('the order of the injections', () => {
    const rows = [
        injectionRow('small', { p_delta: 2, p_after: 5 }), injectionRow('big', { p_after: 900 }),
        injectionRow('lost', { p_delta: -80, p_after: 0 }), injectionRow('pump', { p_after: -950 }),
        injectionRow('off', { p_after: null, p_delta: null }),
    ];
    const sorted = (state: TableState, patch: Partial<InjectionRow> = {}) => {
        const of = rows.map(r => ({ ...r, ...patch }));
        const table = injectionTable(injections(of, state));
        return sortRows(of, table, table.defaultSort).map(r => r.id);
    };

    it('starts with what changed the most, then with the largest', () => {
        expect(sorted('contingency')).toEqual(['lost', 'small', 'pump', 'big', 'off']);
    });

    it('starts with the largest in a state on its own, whichever way the power runs', () => {
        expect(sorted('context', INJECTION_ALONE)).toEqual(['pump', 'big', 'small', 'lost', 'off']);
    });
});

describe('the CSV of the injections', () => {
    const csv = (state: TableState, row: InjectionRow) => {
        const [header, line] = toCsv([row], injectionTable(injections([row], state)).csv).trim().split('\n').map(l => l.split(','));
        return Object.fromEntries(header.map((h, i) => [h, line[i]]));
    };

    it('names the states it compares', () => {
        expect(csv('action', injectionRow('G', { p_after: 40, p_delta: -60 }))).toMatchObject({
            id: 'G', type: 'nuclear', type_estimated: 'false', p_n1_mw: '100', p_after_mw: '40', p_delta_mw: '-60',
            set_point_mw: '100', p_max_mw: '200', status_n1: 'connected', status_after: 'connected',
        });
    });

    it('tells a set point from a flow in the situation, the one state that may have none', () => {
        const situation = csv('context', injectionRow('G', { ...INJECTION_ALONE, at_set_point: true }));
        expect(situation).toMatchObject({ p_situation_mw: '100', at_set_point: 'true', status_situation: 'connected' });
        expect(situation).not.toHaveProperty('p_delta_mw');
        expect(csv('n', injectionRow('G', INJECTION_ALONE))).not.toHaveProperty('at_set_point');
    });
});
