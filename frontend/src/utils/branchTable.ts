// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

/**
 * The *Flows* view of the state tables (`components/FlowsTable`): every
 * branch, its active flow and its loading in the state on view — beside the
 * state it is compared with, and the changes, when there is one.
 */

import { amplitude, byAmplitude, foldText, type CsvColumn, type DataColumn, type TableSpec } from './dataTable';
import { END_CSV, endColumns, endOptions, endVoltages, kvColumn, type EndPlaces } from './placeColumns';
import { comparedColumns, stateNames, type StateTableData } from './stateTables';

/** A branch's connection: every end connected, none, or some only. */
export type BranchStatus = 'closed' | 'open' | 'half';

/** Every element that carries power between two places of the grid. */
export type BranchKind = 'line' | 'transformer' | 'pst' | 'transformer3' | 'tie_line' | 'dangling' | 'hvdc';

/** Each kind: its name in the Type picker, one / several in a count, its
 *  tag in the Type column and that tag's tooltip. */
export const BRANCH_KINDS: Record<BranchKind, { label: string; one: string; plural: string; tag: string; tip: string }> = {
    line: { label: 'Line', one: 'line', plural: 'lines', tag: 'Line', tip: 'AC line' },
    transformer: { label: 'Transformer', one: 'transformer', plural: 'transformers', tag: 'TR', tip: '2-winding transformer' },
    pst: { label: 'Phase shifter', one: 'phase shifter', plural: 'phase shifters', tag: 'PST', tip: 'Phase-shifting transformer' },
    transformer3: { label: '3-winding transformer', one: '3-winding transformer', plural: '3-winding transformers', tag: '3W', tip: '3-winding transformer — its third leg rides on end 2' },
    tie_line: { label: 'Tie line', one: 'tie line', plural: 'tie lines', tag: 'Tie', tip: 'Tie line — two boundary lines paired at an X-node' },
    dangling: { label: 'Boundary line', one: 'boundary line', plural: 'boundary lines', tag: 'Bnd', tip: 'Boundary (dangling) line — its end 2 is the boundary, often the border with a neighbouring grid' },
    hvdc: { label: 'HVDC line', one: 'HVDC line', plural: 'HVDC lines', tag: 'HVDC', tip: 'HVDC line between its converter stations — no current limit, so no loading' },
};
const KIND_ORDER = Object.keys(BRANCH_KINDS) as BranchKind[];

/**
 * One branch. `p_*` is the active power at end 1 in MW, positive from end 1
 * to end 2; `p_delta` the Impacts view's terminal-aware change (positive:
 * the flow grows in its main direction). `loading_*` is the larger end's, in
 * % of its permanent limit (null without one); `loading_delta` in points.
 * Without a state to compare with, `*_before` and `*_delta` are null.
 */
export interface BranchTableRow extends EndPlaces {
    id: string;
    name: string;
    kind: BranchKind;
    p_before: number | null;
    p_after: number | null;
    p_delta: number | null;
    loading_before: number | null;
    loading_after: number | null;
    loading_delta: number | null;
    status_before: BranchStatus | null;
    status_after: BranchStatus;
}

const TIPS = {
    flow: 'Active power at end 1, in MW — the arrow gives its direction: → from end 1 to end 2, ← from end 2 to end 1',
    flowDelta: 'Change of the flow in its main direction (as the diagrams\' Impacts view): positive, the flow grows; negative, it shrinks. A flow that reverses changes by the sum of both. Sorted by amplitude',
    loading: 'Loading of the more loaded end, in % of its permanent current limit — none without a limit',
    loadingDelta: 'Change of the loading, in percentage points. Sorted by amplitude',
};

/** The Type column, for the tables of branches and of consigned circuits. */
export const kindColumn = <Row extends { kind: BranchKind }>(tip: string): DataColumn<Row> => ({
    key: 'kind', label: 'Type', tip, width: 58, noun: 'type',
    sortValue: r => BRANCH_KINDS[r.kind]?.label ?? r.kind,
    filter: {
        kind: 'pick', of: r => [r.kind], label: k => BRANCH_KINDS[k as BranchKind]?.label ?? k,
        order: (a, b) => KIND_ORDER.indexOf(a as BranchKind) - KIND_ORDER.indexOf(b as BranchKind),
    },
});

/** What the *Flows* table declares, for the state `data` reads. */
export const branchTable = (data: StateTableData<BranchTableRow>): TableSpec<BranchTableRow> => {
    const names = stateNames(data);
    const compared = comparedColumns(names);
    const before = names.before ?? '';
    const alone = names.before == null;
    const flowGroup = alone ? undefined : { label: 'Active flow (MW)', tip: TIPS.flow };
    const loadingGroup = alone ? undefined : { label: 'Loading', tip: TIPS.loading };
    const flow = (key: 'p_before' | 'p_after' | 'p_delta', label: string, noun: string): DataColumn<BranchTableRow> => ({
        key, label, noun, group: flowGroup, numeric: true, largestFirst: true,
        tip: key === 'p_delta' ? TIPS.flowDelta : TIPS.flow,
        width: key === 'p_delta' ? 90 : 78,
        sortValue: r => amplitude(r[key]),
        filter: { kind: 'threshold', of: r => r[key], placeholder: key === 'p_delta' ? '≥ |Δ|' : '≥ MW' },
    });
    const loading = (key: 'loading_before' | 'loading_after' | 'loading_delta', label: string, noun: string): DataColumn<BranchTableRow> => ({
        key, label, noun, group: loadingGroup, numeric: true, largestFirst: true,
        tip: key === 'loading_delta' ? TIPS.loadingDelta : TIPS.loading,
        width: key === 'loading_delta' ? 90 : 74,
        sortValue: r => (key === 'loading_delta' ? amplitude(r[key]) : r[key]),
        filter: { kind: 'threshold', of: r => r[key], placeholder: key === 'loading_delta' ? '≥ |Δ|' : '≥ %' },
    });
    const csv = (header: string, of: (r: BranchTableRow) => string | number | null): CsvColumn<BranchTableRow> => [header, of];
    const ends = endColumns(data);
    return {
        columns: [
            {
                key: 'name', label: 'Branch', tip: 'Its name', noun: 'name', width: 200,
                sortValue: r => foldText(r.name),
                filter: { kind: 'text', of: r => `${r.name} ${r.id}`, placeholder: 'Name or id…' },
            },
            kindColumn('Kind of branch'),
            kvColumn(endVoltages, 'Nominal voltage of its ends'),
            ...ends,
            ...compared(flow('p_before', before, `|flow| ${before}`)),
            flow('p_after', alone ? 'Flow (MW)' : names.after, alone ? '|flow|' : `|flow| ${names.after}`),
            ...compared(flow('p_delta', 'Δ', '|Δ flow|')),
            ...compared(loading('loading_before', before, `loading ${before}`)),
            loading('loading_after', alone ? 'Loading' : names.after, alone ? 'loading' : `loading ${names.after}`),
            ...compared(loading('loading_delta', 'Δ pt', '|Δ loading|')),
        ],
        options: endOptions(ends),
        // A state opens on its most loaded branches, an action on what it
        // changes the most, whatever the sign.
        defaultSort: { key: data.state === 'action' ? 'loading_delta' : 'loading_after', dir: 'desc' },
        tieBreak: (a, b) => byAmplitude(a.loading_delta, b.loading_delta)
            || byAmplitude(a.p_delta, b.p_delta)
            || a.name.localeCompare(b.name),
        csv: [
            csv('id', r => r.id), csv('name', r => r.name), csv('kind', r => r.kind),
            ...END_CSV,
            csv('end3_voltage_level', r => r.vl3 ?? null), csv('end3_name', r => r.vl3_name ?? null), csv('end3_kv', r => r.kv3 ?? null),
            ...compared(csv(`p_${names.csvBefore}_mw`, r => r.p_before)),
            csv(`p_${names.csvAfter}_mw`, r => r.p_after),
            ...compared(csv('p_delta_mw', r => r.p_delta), csv(`loading_${names.csvBefore}_pct`, r => r.loading_before)),
            csv(`loading_${names.csvAfter}_pct`, r => r.loading_after),
            ...compared(csv('loading_delta_pt', r => r.loading_delta), csv(`status_${names.csvBefore}`, r => r.status_before)),
            csv(`status_${names.csvAfter}`, r => r.status_after),
        ],
    };
};

/** `9 lines · 2 transformers` — the rows by kind. */
export const kindSummary = (rows: readonly { kind: BranchKind }[]): string => {
    const counts = new Map<BranchKind, number>();
    for (const r of rows) counts.set(r.kind, (counts.get(r.kind) ?? 0) + 1);
    return KIND_ORDER.filter(k => counts.has(k)).map(k => {
        const n = counts.get(k) ?? 0;
        return `${n.toLocaleString('en')} ${n === 1 ? BRANCH_KINDS[k].one : BRANCH_KINDS[k].plural}`;
    }).join(' · ');
};
