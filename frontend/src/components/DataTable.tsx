// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { colors, text } from '../styles/tokens';
import {
    activeFilterCount,
    filterRows,
    firstSortDir,
    parseThreshold,
    pickOptions,
    resetFilters,
    shownSort,
    sortRows,
    toCsv,
    type DataColumn,
    type TableFilters,
    type TableSort,
    type TableSpec,
} from '../utils/dataTable';
import type { LocatedRow, MarkedElement } from '../utils/stateTables';
import ColumnPicker from './ColumnPicker';

/** What the state window hands to each of its tables. */
export interface StateTableProps {
    filters: TableFilters;
    onFiltersChange: (next: TableFilters) => void;
    /** The operator's sort; null: the table's own. */
    sort: TableSort | null;
    onSortChange: (next: TableSort) => void;
    onExport: (csv: string, nRows: number) => void;
    /** The element whose row was clicked last. */
    marked: MarkedElement | null;
    /** Show a row's element on its tab's diagram. */
    onLocate: (row: LocatedRow) => void;
    /** What a click on a row does, in its tooltip. */
    locateTip: string;
    /** Open a voltage level's single-line diagram in the state on view. */
    onOpenSld: (voltageLevelId: string) => void;
    sldTip: string;
    /** The rows are the last state's, the next one's are being read. */
    dimmed: boolean;
    /** In a browser window of its own. */
    detached: boolean;
}

interface DataTableProps<Row> extends Omit<StateTableProps, 'onLocate' | 'onOpenSld' | 'sldTip'> {
    /** Prefix of its test ids: `branch` → `branch-table-…`, `branch-row-…`. */
    name: string;
    /** One row, several: `['branch', 'branches']`. */
    nouns: readonly [string, string];
    rows: readonly Row[];
    table: TableSpec<Row>;
    /** The rows shown, summed up beside their count. */
    summary: (rows: readonly Row[]) => string;
    /** A row's `<td>` in a column. */
    cell: (row: Row, column: string) => React.ReactNode;
    onLocate: (row: Row) => void;
    /** Read instead of the table when the state has no row at all. */
    emptyText: string;
    /** What the CSV holds, in its button's tooltip. */
    exportTip: string;
}

/** Fixed row height: the body draws only the rows in sight (a European
 *  grid has some ten thousand of them). */
const ROW_H = 30;
const OVERSCAN = 12;

const TIPS = {
    text: 'Words the column must all contain (its id too) — accents aside',
    threshold: 'Threshold — 50: at least 50 either way (amplitude); +5: at least +5 (a rise, or the positive direction); -5: at most -5; <20: under 20 either way',
};

/** Consecutive columns under one header; a column of its own without. */
const groupsOf = <Row,>(columns: readonly DataColumn<Row>[]): DataColumn<Row>[][] => {
    const groups: DataColumn<Row>[][] = [];
    for (const column of columns) {
        const last = groups.at(-1);
        if (column.group && last?.[0].group?.label === column.group.label) last.push(column);
        else groups.push([column]);
    }
    return groups;
};

/**
 * A table of the network: a toolbar — how many rows, summed up, the options
 * no single column owns, *Reset filters*, *Export CSV* — over a sortable
 * table with each column's filter under its header. The columns come from a
 * `TableSpec`, the cells from the caller; only the rows in sight are drawn.
 */
function DataTable<Row extends { id: string }>({
    name, nouns, rows, table, summary, cell, emptyText, exportTip,
    filters, onFiltersChange, sort: pickedSort, onSortChange, onExport, marked, onLocate, locateTip, dimmed, detached,
}: DataTableProps<Row>) {
    const sort = shownSort(table, pickedSort);
    const { key: sortKey, dir: sortDir } = sort;
    const visibleRows = useMemo(
        () => sortRows(filterRows(rows, table, filters), table, { key: sortKey, dir: sortDir }),
        [rows, table, filters, sortKey, sortDir],
    );
    // Each picker lists its own column's values, with their counts.
    const options = useMemo(
        () => new Map(table.columns.map(c => [c.key, pickOptions(rows, table, c, filters.options)])),
        [rows, table, filters.options],
    );
    const shownSummary = useMemo(() => summary(visibleRows), [summary, visibleRows]);
    // ---- Windowed body ------------------------------------------------
    const bodyRef = useRef<HTMLDivElement>(null);
    // `rowH`: the rows' drawn height, read off the first one — the spacers
    // must match it to the pixel, or thousands of rows down the window drifts.
    const [view, setView] = useState({ top: 0, height: 0, rowH: ROW_H });
    const readView = useCallback(() => {
        const el = bodyRef.current;
        if (!el) return;
        const drawn = el.querySelector('tr[data-table-row]')?.getBoundingClientRect().height;
        setView({ top: el.scrollTop, height: el.clientHeight, rowH: drawn && drawn > 0 ? drawn : ROW_H });
    }, []);
    const isEmpty = rows.length === 0;
    // Re-measured when the window — the app's or the table's own — or the
    // panel itself is resized.
    useLayoutEffect(() => {
        readView();
        const el = bodyRef.current;
        const win = (el?.ownerDocument.defaultView ?? window) as Window & typeof globalThis;
        win.addEventListener('resize', readView);
        const observer = el && win.ResizeObserver ? new win.ResizeObserver(readView) : null;
        if (el && observer) observer.observe(el);
        return () => {
            win.removeEventListener('resize', readView);
            observer?.disconnect();
        };
    }, [readView, detached, isEmpty]);
    // The marked row, when the table opens on it: brought into sight if it
    // is further down than the first screen.
    const [opensAt] = useState(() => (marked?.inSight ? visibleRows.findIndex(row => row.id === marked.id) : -1));
    useLayoutEffect(() => {
        const el = bodyRef.current;
        const line = el?.querySelector('tr[data-table-row]')?.getBoundingClientRect().height;
        if (!el || !line || opensAt < 0) return;
        const room = el.clientHeight - (el.querySelector('thead')?.getBoundingClientRect().height ?? 0);
        if ((opensAt + 1) * line <= room) return;
        el.scrollTop = (opensAt + 0.5) * line - room / 2;
        readView();
    }, [opensAt, readView]);
    const { rowH } = view;
    const viewHeight = view.height || 600; // jsdom measures nothing
    const first = Math.max(0, Math.floor(view.top / rowH) - OVERSCAN);
    const last = Math.min(visibleRows.length, Math.ceil((view.top + viewHeight) / rowH) + OVERSCAN);

    if (isEmpty) {
        return (
            <div data-testid={`${name}-table-empty`} style={{ flex: 1, padding: '40px', textAlign: 'center', color: colors.textSecondary }}>
                {emptyText}
            </div>
        );
    }

    /** A new filter or sort starts back at the top. */
    const toTop = () => {
        if (bodyRef.current) bodyRef.current.scrollTop = 0;
        setView(v => ({ ...v, top: 0 }));
    };
    const changeFilters = (next: TableFilters) => { toTop(); onFiltersChange(next); };
    const setPicks = (key: string, values: string[]) => changeFilters({ ...filters, picks: { ...filters.picks, [key]: values } });
    const sortBy = (column: DataColumn<Row>) => {
        toTop();
        onSortChange(sortKey === column.key
            ? { key: column.key, dir: sortDir === 'asc' ? 'desc' : 'asc' }
            : { key: column.key, dir: firstSortDir(column) });
    };
    const { choice, columns } = table;
    const groups = groupsOf(columns);
    const nFilters = activeFilterCount(table, filters);
    const chosen = choice ? filters.picks[choice.key]?.[0] ?? null : null;
    const filtered = visibleRows.length !== rows.length;
    const sorted = columns.find(c => c.key === sortKey);
    const [one, many] = nouns;
    const noun = rows.length === 1 ? one : many;

    // ---- Headers ------------------------------------------------------
    const sortHeader = (column: DataColumn<Row>, rowSpan: number) => {
        const active = sortKey === column.key;
        return (
            <th key={column.key} rowSpan={rowSpan} aria-sort={active ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
                style={{ textAlign: column.numeric ? 'right' : 'left', whiteSpace: 'nowrap' }}>
                <button
                    type="button"
                    data-testid={`${name}-table-sort-${column.key}`}
                    onClick={() => sortBy(column)}
                    title={`${column.tip ? `${column.tip}\n` : ''}Sort by ${column.noun}`}
                    className="data-table__sort"
                    style={{ justifyContent: column.numeric ? 'flex-end' : 'flex-start' }}
                >
                    {column.label}
                    <span aria-hidden style={{ color: active ? colors.brand : colors.textTertiary, fontSize: '10px' }}>
                        {active ? (sortDir === 'asc' ? '▲' : '▼') : '↕'}
                    </span>
                </button>
            </th>
        );
    };

    const filterCell = (column: DataColumn<Row>, index: number) => {
        const { key, filter } = column;
        const testId = `${name}-table-filter-${key}`;
        if (filter.kind === 'pick') {
            return (
                <th key={key}>
                    <ColumnPicker testId={testId} label={column.noun} options={options.get(key) ?? []}
                        value={filters.picks[key] ?? []} onChange={values => setPicks(key, values)} />
                </th>
            );
        }
        if (filter.kind === 'text') {
            return (
                <th key={key}>
                    <input
                        type="search"
                        // The state window puts the focus there as it opens.
                        data-name-filter={index === 0 ? '' : undefined}
                        data-testid={testId}
                        value={filters.text[key] ?? ''}
                        onChange={e => changeFilters({ ...filters, text: { ...filters.text, [key]: e.target.value } })}
                        placeholder={filter.placeholder}
                        title={TIPS.text}
                        aria-label={`Filter ${column.noun}`}
                        className="data-table__filter"
                    />
                </th>
            );
        }
        const raw = filters.thresholds[key] ?? '';
        const invalid = parseThreshold(raw) === 'invalid';
        return (
            <th key={key}>
                <input
                    data-testid={testId}
                    value={raw}
                    onChange={e => changeFilters({ ...filters, thresholds: { ...filters.thresholds, [key]: e.target.value } })}
                    placeholder={filter.placeholder}
                    title={TIPS.threshold}
                    aria-label={`Threshold on ${column.noun}`}
                    aria-invalid={invalid}
                    className="data-table__filter is-number"
                    style={{ borderColor: invalid ? colors.danger : undefined }}
                />
            </th>
        );
    };

    const spacer = (height: number) => (
        <tr aria-hidden style={{ height }}><td colSpan={columns.length} style={{ padding: 0, border: 'none' }} /></tr>
    );

    return (
        <>
            {/* What the table shows — how many rows, summed up — and what no
                single column owns. */}
            <div data-testid={`${name}-table-toolbar`} style={{ padding: '6px 16px', borderBottom: `1px solid ${colors.borderSubtle}`, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px 16px', fontSize: text.xs }}>
                {choice && (
                    <span className="data-table__choice" role="group" aria-label={choice.label} data-testid={`${name}-table-choice`}>
                        <button type="button" aria-pressed={chosen == null} onClick={() => setPicks(choice.key, [])}>All</button>
                        {choice.options.map(o => (
                            <button key={o.value} type="button" title={o.tip} aria-pressed={chosen === o.value} onClick={() => setPicks(choice.key, [o.value])}>
                                {o.label}
                            </button>
                        ))}
                    </span>
                )}
                <span data-testid={`${name}-table-count`} className={`data-table__count${filtered ? ' is-filtered' : ''}`}
                    title={filtered ? `Rows the filters keep, of all the ${many}` : undefined}>
                    {filtered
                        ? <><strong>{visibleRows.length.toLocaleString('en')}</strong> of {rows.length.toLocaleString('en')} {noun}</>
                        : <><strong>{rows.length.toLocaleString('en')}</strong> {noun}</>}
                </span>
                {/* One line whatever the filters keep, or the headers under
                    the pointer would move. Short of room, the sort goes
                    first — its column's header shows it too. */}
                <span style={{ flex: '1 1 160px', minWidth: 0, height: '1.5em', lineHeight: 1.5, overflow: 'hidden', display: 'flex', flexWrap: 'wrap', gap: '0 16px' }}>
                    <span data-testid={`${name}-table-summary`} title={shownSummary}
                        style={{ maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: colors.textSecondary }}>
                        {shownSummary || '—'}
                    </span>
                    {sorted && <span style={{ whiteSpace: 'nowrap', color: colors.textTertiary }}>sorted by {sorted.noun} {sortDir === 'desc' ? '▼' : '▲'}</span>}
                </span>
                <span style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap', color: colors.textSecondary }}>
                    {table.options.map(o => (
                        <label key={o.key} title={o.tip} style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', cursor: 'pointer' }}>
                            <input type="checkbox" data-testid={`${name}-table-option-${o.key}`} checked={filters.options.includes(o.key)}
                                onChange={e => changeFilters({
                                    ...filters,
                                    options: e.target.checked ? [...filters.options, o.key] : filters.options.filter(key => key !== o.key),
                                })} />
                            {o.label}
                        </label>
                    ))}
                    {nFilters > 0 && <span style={{ color: colors.textTertiary }}>{`${nFilters} filter${nFilters === 1 ? '' : 's'} on`}</span>}
                    <button type="button" className="data-table__button" data-testid={`${name}-table-reset`} disabled={nFilters === 0}
                        onClick={() => changeFilters(resetFilters(table, filters))}>
                        Reset filters
                    </button>
                    <button type="button" className="data-table__button" data-testid={`${name}-table-export`} disabled={visibleRows.length === 0}
                        onClick={() => onExport(toCsv(visibleRows, table.csv), visibleRows.length)} title={exportTip}>
                        Export CSV
                    </button>
                </span>
            </div>

            <div ref={bodyRef} data-testid={`${name}-table-body`} onScroll={readView}
                style={{ flex: 1, overflow: 'auto', minHeight: 0, opacity: dimmed ? 0.45 : 1, transition: 'opacity 0.15s ease' }}>
                {/* A fixed layout takes its columns' widths from here, never
                    from the cells in sight; a wider panel spreads the room left. */}
                <table className="action-table data-table" data-testid={`${name}-table`} aria-rowcount={visibleRows.length + 3}
                    style={{ tableLayout: 'fixed', width: columns.reduce((sum, c) => sum + c.width, 0), minWidth: '100%' }}>
                    <colgroup>
                        {columns.map(c => <col key={c.key} style={{ width: c.width }} />)}
                    </colgroup>
                    <thead>
                        <tr>
                            {groups.map(group => (group[0].group
                                ? <th key={group[0].key} colSpan={group.length} className="data-table__group" title={group[0].group.tip}>{group[0].group.label}</th>
                                : sortHeader(group[0], 2)))}
                        </tr>
                        <tr>{groups.flatMap(group => (group[0].group ? group.map(c => sortHeader(c, 1)) : []))}</tr>
                        <tr className="data-table__filters" data-testid={`${name}-table-filters`}>{columns.map(filterCell)}</tr>
                    </thead>
                    <tbody>
                        {visibleRows.length === 0 && (
                            <tr>
                                <td colSpan={columns.length} style={{ padding: '32px', textAlign: 'center', color: colors.textTertiary, fontStyle: 'italic' }}>
                                    No {one} matches these filters.
                                </td>
                            </tr>
                        )}
                        {first > 0 && spacer(first * rowH)}
                        {visibleRows.slice(first, last).map((row, i) => (
                            <tr
                                key={row.id}
                                data-testid={`${name}-row-${row.id}`}
                                data-table-row
                                aria-rowindex={first + i + 4}
                                className={`data-table__row${row.id === marked?.id ? ' selected' : ''}`}
                                onClick={() => onLocate(row)}
                                title={locateTip}
                                style={{ height: ROW_H }}
                            >
                                {columns.map(c => cell(row, c.key))}
                            </tr>
                        ))}
                        {last < visibleRows.length && spacer((visibleRows.length - last) * rowH)}
                    </tbody>
                </table>
            </div>
        </>
    );
}

export default DataTable;
