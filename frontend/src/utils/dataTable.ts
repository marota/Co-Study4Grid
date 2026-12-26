// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

/**
 * The state tables' engine (`components/DataTable`), pure: which rows the
 * column filters keep, in which order, which values a picker lists, and the
 * CSV of what is shown. The tables themselves — flows (`branchTable`),
 * injections (`injectionTable`), consigned lines (`consignationTable`) — only
 * declare their columns, so a filter reads alike in each.
 */

/** How a typed threshold compares a figure. */
export interface Threshold {
    /** `abs`: |v| ≥ value; `ge`: v ≥ value; `le`: v ≤ -value; `below`: |v| < value. */
    op: 'abs' | 'ge' | 'le' | 'below';
    value: number;
}

/**
 * A threshold as typed: `50` keeps |v| ≥ 50 (an amplitude, either sign),
 * `+5` keeps v ≥ 5 (a rise, a flow from end 1 to end 2), `-5` keeps
 * v ≤ -5, `<20` keeps |v| < 20; `≥` / `>=` are read as nothing, a decimal
 * comma as a point. `null` when empty, `'invalid'` when not a number.
 */
export const parseThreshold = (raw: string | undefined): Threshold | null | 'invalid' => {
    const text = (raw ?? '').trim().replace(/\s+/g, '').replace(',', '.').replace('−', '-');
    if (!text) return null;
    const match = /^(<|>=|≥|\+|-)?(\d+(?:\.\d*)?|\.\d+)$/.exec(text);
    if (!match) return 'invalid';
    const value = Number(match[2]);
    const op = match[1] === '+' ? 'ge' : match[1] === '-' ? 'le' : match[1] === '<' ? 'below' : 'abs';
    return { op, value };
};

const passes = (v: number | null, t: Threshold): boolean => {
    if (v == null) return false;
    switch (t.op) {
        case 'ge': return v >= t.value;
        case 'le': return v <= -t.value;
        case 'below': return Math.abs(v) < t.value;
        default: return Math.abs(v) >= t.value;
    }
};

/** Lower case, accents off: `Échalas` is found by `echalas`. */
export const foldText = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const words = (raw: string | undefined): string[] => foldText(raw ?? '').split(/\s+/).filter(Boolean);

/** A column's filter, under its header. */
export type ColumnFilter<Row> =
    /** Words typed: the column must contain them all. */
    | { kind: 'text'; of: (r: Row) => string; placeholder: string }
    /** Values picked in a list; a row may carry several (a transformer's voltages). */
    | {
        kind: 'pick';
        of: (r: Row) => readonly string[];
        label?: (value: string) => string;
        /** The list's order; A → Z without. */
        order?: (a: string, b: string) => number;
    }
    /** A threshold typed (`parseThreshold`). */
    | { kind: 'threshold'; of: (r: Row) => number | null; placeholder: string };

export interface DataColumn<Row> {
    key: string;
    /** Its header. */
    label: string;
    tip?: string;
    /** The header it shares with its neighbours of the same group. */
    group?: { label: string; tip?: string };
    /** Fixed, so the columns hold still while the rows in sight change. */
    width: number;
    /** A figure: its header and its filter sit on the right, over it. */
    numeric?: boolean;
    /** The column in a sentence: `sorted by …`, `Filter …`. */
    noun: string;
    /** What it sorts by; a row without the figure (null) stays last either way. */
    sortValue: (r: Row) => number | string | null;
    /** The first click sorts the largest first, not A → Z. */
    largestFirst?: boolean;
    filter: ColumnFilter<Row>;
    /** The same column at the row's other end: with the `either_end` option
     *  on, its filter matches either. */
    otherEnd?: string;
}

/** A checkbox of the toolbar: a filter no single column owns. */
export interface TableOption<Row> {
    key: string;
    label: string;
    tip: string;
    /** The rows it keeps; without, it changes how the other filters read. */
    keeps?: (r: Row) => boolean;
}

/** A segmented control of the toolbar: one family of rows at a time, or all.
 *  Its value sits among the picked ones, under `key`. */
export interface TableChoice<Row> {
    key: string;
    label: string;
    options: readonly { value: string; label: string; tip: string }[];
    of: (r: Row) => string;
}

export interface TableSort {
    key: string;
    dir: 'asc' | 'desc';
}

/** A CSV column: its header and its value. */
export type CsvColumn<Row> = readonly [string, (r: Row) => string | number | null];

/** Everything a table declares; `DataTable` draws it. */
export interface TableSpec<Row> {
    columns: readonly DataColumn<Row>[];
    options: readonly TableOption<Row>[];
    choice?: TableChoice<Row>;
    /** How it opens. */
    defaultSort: TableSort;
    /** The order of two rows alike in the sorted column. */
    tieBreak: (a: Row, b: Row) => number;
    csv: readonly CsvColumn<Row>[];
}

/** What the operator filters: a value per column key — words, picked values
 *  or a threshold — and the toolbar's options on. A key the table on screen
 *  does not show filters nothing. */
export interface TableFilters {
    text: Record<string, string>;
    picks: Record<string, string[]>;
    thresholds: Record<string, string>;
    options: string[];
}

export const NO_FILTERS: TableFilters = { text: {}, picks: {}, thresholds: {}, options: [] };

/** An end's filter (substation, region, country) keeps a row when either end
 *  matches it, whichever end's column it is set under — the end numbering is
 *  the branch's own orientation, not a geography. */
export const EITHER_END = 'either_end';

type Test<Row> = (r: Row) => boolean;

/** What the filter set under `key` asks of a row read through `filter` — the
 *  column's own, or its twin's at the other end; null when it is off (an
 *  invalid threshold filters nothing). */
const filterTest = <Row>(filter: ColumnFilter<Row>, key: string, filters: TableFilters): Test<Row> | null => {
    switch (filter.kind) {
        case 'text': {
            const needed = words(filters.text[key]);
            return needed.length === 0 ? null : r => {
                const text = foldText(filter.of(r));
                return needed.every(w => text.includes(w));
            };
        }
        case 'pick': {
            const picked = filters.picks[key] ?? [];
            return picked.length === 0 ? null : r => filter.of(r).some(v => picked.includes(v));
        }
        case 'threshold': {
            const threshold = parseThreshold(filters.thresholds[key]);
            return threshold === null || threshold === 'invalid' ? null : r => passes(filter.of(r), threshold);
        }
    }
};

/** The column at the other end that `column`'s filter reads too, if any. */
const twinOf = <Row>(table: TableSpec<Row>, column: DataColumn<Row>, options: readonly string[]): DataColumn<Row> | undefined =>
    (column.otherEnd && options.includes(EITHER_END)
        ? table.columns.find(c => c.key === column.otherEnd)
        : undefined);

/** One test per filter on: the columns shown, the toolbar's. */
const activeTests = <Row>(table: TableSpec<Row>, filters: TableFilters): Test<Row>[] => {
    const tests: Test<Row>[] = [];
    for (const column of table.columns) {
        const own = filterTest(column.filter, column.key, filters);
        if (!own) continue;
        const twin = twinOf(table, column, filters.options);
        const other = twin ? filterTest(twin.filter, column.key, filters) : null;
        tests.push(other ? r => own(r) || other(r) : own);
    }
    const { choice } = table;
    const chosen = choice ? filters.picks[choice.key] ?? [] : [];
    if (choice && chosen.length) tests.push(r => chosen.includes(choice.of(r)));
    for (const option of table.options) {
        if (option.keeps && filters.options.includes(option.key)) tests.push(option.keeps);
    }
    return tests;
};

/** The rows every filter keeps. */
export const filterRows = <Row>(rows: readonly Row[], table: TableSpec<Row>, filters: TableFilters): Row[] => {
    const tests = activeTests(table, filters);
    return rows.filter(r => tests.every(test => test(r)));
};

/** How many filters are on: a threshold that parses, a picker with a value, a
 *  text with a word, the toolbar's — one each. */
export const activeFilterCount = <Row>(table: TableSpec<Row>, filters: TableFilters): number =>
    activeTests(table, filters).length;

/** Every filter off; how the others read (`either_end`) stays as set. */
export const resetFilters = <Row>(table: TableSpec<Row>, filters: TableFilters): TableFilters => ({
    ...NO_FILTERS,
    options: filters.options.filter(key => !table.options.find(o => o.key === key)?.keeps),
});

/** The first click on a figure sorts the largest first, on a text A → Z. */
export const firstSortDir = <Row>(column: DataColumn<Row>): TableSort['dir'] => (column.largestFirst ? 'desc' : 'asc');

/** Sorted (a copy) by the column `sort` names — the table's own default when
 *  the table on screen does not show it. */
export const sortRows = <Row>(rows: readonly Row[], table: TableSpec<Row>, sort: TableSort): Row[] => {
    const column = table.columns.find(c => c.key === sort.key);
    if (!column) return [...rows].sort(table.tieBreak);
    const sign = sort.dir === 'asc' ? 1 : -1;
    // Each value read once: a text one folds its accents.
    return rows
        .map(row => ({ row, value: column.sortValue(row) }))
        .sort((a, b) => {
            if (a.value == null || b.value == null) {
                if (a.value != null) return -1;
                if (b.value != null) return 1;
            } else if (a.value !== b.value) {
                return (typeof a.value === 'number' && typeof b.value === 'number'
                    ? a.value - b.value
                    : String(a.value).localeCompare(String(b.value))) * sign;
            }
            return table.tieBreak(a.row, b.row);
        })
        .map(({ row }) => row);
};

/** The sort on screen: the operator's, when the table shows its column. */
export const shownSort = <Row>(table: TableSpec<Row>, sort: TableSort | null): TableSort =>
    (sort && table.columns.some(c => c.key === sort.key) ? sort : table.defaultSort);

/** A value a picker lists. */
export interface PickOption {
    value: string;
    label: string;
    /** Rows with that value — shown beside it in the menu. */
    count: number;
}

/** The values a picked column takes, with how many rows show each — at
 *  either end with `either_end` among the options on (what its filter then
 *  matches). */
export const pickOptions = <Row>(
    rows: readonly Row[], table: TableSpec<Row>, column: DataColumn<Row>, options: readonly string[],
): PickOption[] => {
    const { filter } = column;
    if (filter.kind !== 'pick') return [];
    const twin = twinOf(table, column, options)?.filter;
    const counts = new Map<string, number>();
    for (const r of rows) {
        const values = twin?.kind === 'pick' ? [...filter.of(r), ...twin.of(r)] : filter.of(r);
        for (const v of new Set(values)) counts.set(v, (counts.get(v) ?? 0) + 1);
    }
    return [...counts.keys()]
        .sort(filter.order ?? ((a, b) => a.localeCompare(b)))
        .map(value => ({ value, label: filter.label?.(value) ?? value, count: counts.get(value) ?? 0 }));
};

/** What a flow or a change sorts by: its sign is a direction. */
export const amplitude = (v: number | null): number | null => (v == null ? null : Math.abs(v));

/** Breaks a tie: the larger amplitude first, a row without the figure last. */
export const byAmplitude = (a: number | null, b: number | null): number => (amplitude(b) ?? -1) - (amplitude(a) ?? -1);

/** The largest |value| of a column — the scale of its data bars. */
export const maxAmplitude = <Row>(rows: readonly Row[], of: (r: Row) => number | null): number =>
    rows.reduce((max, r) => Math.max(max, Math.abs(of(r) ?? 0)), 0);

const csvCell = (v: string | number | null): string => {
    if (v == null) return '';
    const s = String(v);
    return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** The rows as CSV (RFC 4180, a point for decimals). */
export const toCsv = <Row>(rows: readonly Row[], columns: readonly CsvColumn<Row>[]): string =>
    [columns.map(([header]) => header).join(','), ...rows.map(r => columns.map(([, of]) => csvCell(of(r))).join(','))]
        .join('\n') + '\n';
