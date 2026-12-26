// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

import { describe, expect, it } from 'vitest';
import {
    EITHER_END, NO_FILTERS, activeFilterCount, amplitude, byAmplitude, filterRows, firstSortDir, foldText, maxAmplitude,
    parseThreshold, pickOptions, resetFilters, shownSort, sortRows, toCsv, type TableFilters, type TableSpec,
} from './dataTable';

interface Link {
    id: string;
    name: string;
    from: string;
    to: string;
    tags: string[];
    mw: number | null;
}

const link = (id: string, patch: Partial<Link> = {}): Link => ({ id, name: id, from: 'A', to: 'B', tags: [], mw: 0, ...patch });

const TABLE: TableSpec<Link> = {
    columns: [
        {
            key: 'name', label: 'Name', noun: 'name', width: 100, sortValue: r => foldText(r.name),
            filter: { kind: 'text', of: r => `${r.name} ${r.id}`, placeholder: 'Name' },
        },
        { key: 'from', label: 'From', noun: 'origin', width: 50, sortValue: r => r.from, otherEnd: 'to', filter: { kind: 'pick', of: r => [r.from] } },
        { key: 'to', label: 'To', noun: 'end', width: 50, sortValue: r => r.to, otherEnd: 'from', filter: { kind: 'pick', of: r => [r.to] } },
        {
            key: 'tags', label: 'Tags', noun: 'tags', width: 50, sortValue: r => r.tags[0] ?? null,
            filter: { kind: 'pick', of: r => r.tags, label: t => t.toUpperCase(), order: (a, b) => b.localeCompare(a) },
        },
        {
            key: 'mw', label: 'MW', noun: 'power', width: 50, numeric: true, largestFirst: true, sortValue: r => amplitude(r.mw),
            filter: { kind: 'threshold', of: r => r.mw, placeholder: '≥ MW' },
        },
    ],
    options: [
        { key: EITHER_END, label: 'Either end', tip: '' },
        { key: 'moves', label: 'Moves', tip: '', keeps: r => r.from !== r.to },
    ],
    choice: {
        key: 'size', label: 'Size', of: r => (Math.abs(r.mw ?? 0) >= 100 ? 'big' : 'small'),
        options: [{ value: 'big', label: 'Big', tip: '' }, { value: 'small', label: 'Small', tip: '' }],
    },
    defaultSort: { key: 'mw', dir: 'desc' },
    tieBreak: (a, b) => a.name.localeCompare(b.name),
    csv: [['id', r => r.id], ['name', r => r.name], ['mw', r => r.mw]],
};
const column = (key: string) => TABLE.columns.find(c => c.key === key)!;

const filters = (patch: Partial<TableFilters>): TableFilters => ({ ...NO_FILTERS, ...patch });
const ids = (rows: readonly Link[]) => rows.map(r => r.id);

describe('parseThreshold', () => {
    it('reads an amplitude, a signed bound and an upper bound', () => {
        expect(parseThreshold('50')).toEqual({ op: 'abs', value: 50 });
        expect(parseThreshold(' ≥ 12,5 ')).toEqual({ op: 'abs', value: 12.5 });
        expect(parseThreshold('>=3')).toEqual({ op: 'abs', value: 3 });
        expect(parseThreshold('+5')).toEqual({ op: 'ge', value: 5 });
        expect(parseThreshold('-5')).toEqual({ op: 'le', value: 5 });
        expect(parseThreshold('−5')).toEqual({ op: 'le', value: 5 });
        expect(parseThreshold('<20')).toEqual({ op: 'below', value: 20 });
    });

    it('is null when empty and invalid when not a number', () => {
        expect(parseThreshold('')).toBeNull();
        expect(parseThreshold(undefined)).toBeNull();
        expect(parseThreshold('abc')).toBe('invalid');
        expect(parseThreshold('5-')).toBe('invalid');
    });
});

describe('filterRows', () => {
    const rows = [
        link('one', { from: 'FR', to: 'FR', tags: ['x'], mw: 120 }),
        link('two', { from: 'FR', to: 'CH', tags: ['x', 'y'], mw: -80 }),
        link('Échalas', { from: 'DE', to: 'FR', mw: 3 }),
        link('none', { from: 'IT', to: 'IT', mw: null }),
    ];

    it('keeps every row without a filter — nor for one the table does not show', () => {
        expect(filterRows(rows, TABLE, NO_FILTERS)).toHaveLength(4);
        expect(filterRows(rows, TABLE, filters({
            text: { gone: 'x' }, picks: { gone: ['x'] }, thresholds: { gone: '5' }, options: ['gone'],
        }))).toHaveLength(4);
    });

    it('asks a text for every word typed, accents and case aside', () => {
        expect(ids(filterRows(rows, TABLE, filters({ text: { name: 'echalas' } })))).toEqual(['Échalas']);
        expect(ids(filterRows(rows, TABLE, filters({ text: { name: 'LAS é' } })))).toEqual(['Échalas']);
        expect(filterRows(rows, TABLE, filters({ text: { name: 'echalas two' } }))).toEqual([]);
        expect(filterRows(rows, TABLE, filters({ text: { name: '  ' } }))).toHaveLength(4);
    });

    it('keeps the rows with one of the values picked, the columns\' filters all applying', () => {
        expect(ids(filterRows(rows, TABLE, filters({ picks: { from: ['FR', 'IT'] } })))).toEqual(['one', 'two', 'none']);
        expect(ids(filterRows(rows, TABLE, filters({ picks: { tags: ['y'] } })))).toEqual(['two']);
        expect(ids(filterRows(rows, TABLE, filters({ picks: { from: ['FR'], to: ['FR'] } })))).toEqual(['one']);
        expect(filterRows(rows, TABLE, filters({ picks: { from: [] } }))).toHaveLength(4);
    });

    it('applies a threshold, a row without the figure failing it — an invalid one filters nothing', () => {
        const kept = (raw: string) => ids(filterRows(rows, TABLE, filters({ thresholds: { mw: raw } })));
        expect(kept('50')).toEqual(['one', 'two']);
        expect(kept('+50')).toEqual(['one']);
        expect(kept('-50')).toEqual(['two']);
        expect(kept('<50')).toEqual(['Échalas']);
        expect(kept('0')).toEqual(['one', 'two', 'Échalas']);
        expect(kept('abc')).toHaveLength(4);
    });

    it('matches a column\'s filter at the row\'s other end when asked', () => {
        const picks = { to: ['CH', 'DE'] };
        expect(ids(filterRows(rows, TABLE, filters({ picks })))).toEqual(['two']);
        expect(ids(filterRows(rows, TABLE, filters({ picks, options: [EITHER_END] })))).toEqual(['two', 'Échalas']);
        // A column with no other end reads the same.
        expect(ids(filterRows(rows, TABLE, filters({ text: { name: 'two' }, options: [EITHER_END] })))).toEqual(['two']);
    });

    it('applies the toolbar\'s choice and options', () => {
        expect(ids(filterRows(rows, TABLE, filters({ picks: { size: ['big'] } })))).toEqual(['one']);
        expect(ids(filterRows(rows, TABLE, filters({ options: ['moves'] })))).toEqual(['two', 'Échalas']);
    });
});

describe('the filters on', () => {
    const on = filters({
        text: { name: ' x ', gone: 'x' }, picks: { from: ['FR'], to: [], size: ['big'] },
        thresholds: { mw: '5' }, options: [EITHER_END, 'moves'],
    });

    it('are counted one each — a blank text, an empty pick, an invalid threshold, how the others read are none', () => {
        expect(activeFilterCount(TABLE, NO_FILTERS)).toBe(0);
        expect(activeFilterCount(TABLE, on)).toBe(5);
        expect(activeFilterCount(TABLE, filters({ text: { name: ' ' }, thresholds: { mw: 'abc' }, options: [EITHER_END] }))).toBe(0);
    });

    it('go off together, but how the others read stays as set', () => {
        const reset = resetFilters(TABLE, on);
        expect(reset).toEqual({ ...NO_FILTERS, options: [EITHER_END] });
        expect(activeFilterCount(TABLE, reset)).toBe(0);
    });
});

describe('sortRows', () => {
    const rows = [link('b', { mw: 10 }), link('drop', { mw: -60 }), link('none', { mw: null }), link('a', { mw: 10 }), link('Été', { mw: 30 })];

    it('sorts by the column, two rows alike by the table\'s own order', () => {
        expect(ids(sortRows(rows, TABLE, { key: 'mw', dir: 'desc' }))).toEqual(['drop', 'Été', 'a', 'b', 'none']);
        expect(ids(sortRows(rows, TABLE, { key: 'name', dir: 'asc' }))).toEqual(['a', 'b', 'drop', 'Été', 'none']);
        // The rows given are left as they are.
        expect(ids(rows)[0]).toBe('b');
    });

    it('keeps the rows without the figure last in both directions', () => {
        expect(ids(sortRows(rows, TABLE, { key: 'mw', dir: 'asc' }))).toEqual(['a', 'b', 'Été', 'drop', 'none']);
    });

    it('opens a figure largest first and a text A → Z', () => {
        expect(firstSortDir(column('mw'))).toBe('desc');
        expect(firstSortDir(column('name'))).toBe('asc');
    });

    it('falls back on the table\'s own sort when it does not show the operator\'s column', () => {
        expect(shownSort(TABLE, { key: 'name', dir: 'asc' })).toEqual({ key: 'name', dir: 'asc' });
        expect(shownSort(TABLE, { key: 'gone', dir: 'asc' })).toBe(TABLE.defaultSort);
        expect(shownSort(TABLE, null)).toBe(TABLE.defaultSort);
    });
});

describe('pickOptions', () => {
    const rows = [link('1', { from: 'FR', to: 'CH', tags: ['x', 'y'] }), link('2', { from: 'FR', to: 'FR', tags: ['x'] }), link('3', { from: 'DE', to: 'FR' })];

    it('lists the values of the column with how many rows show each, A → Z', () => {
        expect(pickOptions(rows, TABLE, column('from'), [])).toEqual([
            { value: 'DE', label: 'DE', count: 1 }, { value: 'FR', label: 'FR', count: 2 },
        ]);
        expect(pickOptions(rows, TABLE, column('name'), [])).toEqual([]);
    });

    it('uses the column\'s own names and order', () => {
        expect(pickOptions(rows, TABLE, column('tags'), [])).toEqual([
            { value: 'y', label: 'Y', count: 1 }, { value: 'x', label: 'X', count: 2 },
        ]);
    });

    it('lists both ends\' values, a row once each, when the filters match either end', () => {
        expect(pickOptions(rows, TABLE, column('from'), [EITHER_END]).map(o => [o.value, o.count]))
            .toEqual([['CH', 1], ['DE', 1], ['FR', 3]]);
    });
});

describe('amplitudes', () => {
    it('compare whatever the sign, a missing figure last', () => {
        expect(amplitude(-4)).toBe(4);
        expect(amplitude(null)).toBeNull();
        expect([1, null, -9, 0].sort(byAmplitude)).toEqual([-9, 1, 0, null]);
        expect(maxAmplitude([link('a', { mw: 3 }), link('b', { mw: -7 }), link('c', { mw: null })], r => r.mw)).toBe(7);
        expect(maxAmplitude([], (r: Link) => r.mw)).toBe(0);
    });
});

describe('toCsv', () => {
    it('writes a header and one line per row, quoted as needed, nothing for a missing figure', () => {
        expect(toCsv([link('1', { name: 'A, "B"', mw: -12.5 }), link('2', { mw: null })], TABLE.csv))
            .toBe('id,name,mw\n1,"A, ""B""",-12.5\n2,2,\n');
    });
});
