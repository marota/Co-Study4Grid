// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

/**
 * The tables of the network states (`/api/state-table`): which state each tab
 * reads, which views it has, and how its columns are called. One module per
 * view declares its columns: `branchTable`, `injectionTable`,
 * `consignationTable`.
 */

import { colors } from '../styles/tokens';
import type { TabId } from '../types';
import type { BranchTableRow } from './branchTable';
import type { ConsignationRow } from './consignationTable';
import type { InjectionRow } from './injectionTable';

/** A network state with tables: every tab but Overflow Analysis & Actions. */
export type TableState = Exclude<TabId, 'overflow'>;

/** The states, in their tabs' order. */
export const TABLE_STATES: readonly TableState[] = ['context', 'n', 'contingency', 'action'];

/** Their tabs' names and accents, in the tab bar and in the table window. */
export const STATE_LABELS: Record<TableState, string> = {
    context: 'Context', n: 'Network (N)', contingency: 'Contingency', action: 'Remedial action',
};
export const STATE_ACCENTS: Record<TableState, string> = {
    context: colors.accent, n: colors.brand, contingency: colors.danger, action: 'var(--signal-action-target)',
};

/** The rows of each view. */
export interface ViewRows {
    flows: BranchTableRow;
    injections: InjectionRow;
    consignations: ConsignationRow;
}

export type TableView = keyof ViewRows;

/** The views of each state, the one it opens on first. */
export const STATE_VIEWS: Record<TableState, readonly TableView[]> = {
    context: ['injections', 'consignations'],
    n: ['flows', 'injections'],
    contingency: ['flows', 'injections'],
    action: ['flows', 'injections'],
};

export const VIEW_LABELS: Record<TableView, { label: string; tip: string }> = {
    flows: { label: 'Flows', tip: 'Every branch: its active flow and its loading' },
    injections: { label: 'Injections', tip: 'Every production and every consumption, with its set point and its limits' },
    consignations: { label: 'Consigned lines', tip: 'The 400 and 225 kV lines and transformers taken out in this situation' },
};

/** What a click on a row, on a substation's name does on each state's tab. */
export const STATE_TIPS: Record<TableState, { locate: string; sld: string }> = {
    context: { locate: 'Click the row: show it on the map', sld: 'Click: open its single-line diagram, in N' },
    n: { locate: 'Click the row: zoom the N diagram on it', sld: 'Click: open its single-line diagram, in N' },
    contingency: { locate: 'Click the row: zoom the diagram after the contingency on it', sld: 'Click: open its single-line diagram, after the contingency' },
    action: { locate: 'Click the row: zoom the diagram after the action on it', sld: 'Click: open its single-line diagram, after the action' },
};

/** The state the table is open on — the action's, of one action. */
export interface TableTarget {
    state: TableState;
    actionId: string | null;
}

/** `/api/state-table` — one view of one state, beside the state it is
 *  compared with. */
export interface StateTableData<Row> {
    state: TableState;
    view: TableView;
    /** Where the *before* figures are read: N for a contingency, the
     *  contingency for an action; null: nothing to compare with. */
    reference: 'n' | 'contingency' | null;
    action_id: string | null;
    /** What the contingency disconnects (ids). */
    contingency: string[];
    /** The Context tab's zone mesh; null without a zoning. */
    zone_mesh: 'region' | 'country' | null;
    /** ISO code → country name, for the codes the rows use. */
    countries: Record<string, string>;
    /** The load flow behind the state; null for the situation as loaded. */
    lf_converged: boolean | null;
    lf_status: string | null;
    non_convergence: string | null;
    rows: Row[];
}

/** What `/api/state-table` answers: the rows of the view it was asked for. */
export type StateTable = { [V in TableView]: StateTableData<ViewRows[V]> & { view: V } }[TableView];

/** What it is asked. */
export interface StateTableRequest {
    state: TableState;
    view: TableView;
    /** The ids the contingency disconnects — the N-1 state's; none for another. */
    contingency: readonly string[];
    /** The action whose result is read — the action state's. */
    actionId: string | null;
}

/** What a click on a row shows on the state's tab, by the name it reads. */
export interface LocatedRow {
    id: string;
    name: string;
    /** The voltage level of an injection: the network diagrams draw no injection. */
    vl?: string;
}

/** The element whose row was clicked last. */
export interface MarkedElement {
    id: string;
    /** The tables open with its row in sight, not on their first rows. */
    inSight: boolean;
}

/** How a table names the two states it compares, in its headers, and in its CSV. */
export interface StateNames {
    /** The *before* column; null when the state has nothing to compare with. */
    before: string | null;
    /** The *after* column. */
    after: string;
    csvBefore: string;
    csvAfter: string;
}

/** `N-1` — or `N-2`… for a contingency on several elements, as its tab says. */
export const contingencyName = (contingency: readonly string[]): string => `N-${contingency.length || 1}`;

/** A state as its tab names it — the contingency's says how many elements it
 *  takes out, once there is one: `Contingency (N-2)`. */
export const stateLabel = (state: TableState, contingency: readonly string[]): string =>
    (state === 'contingency' && contingency.length > 0 ? `${STATE_LABELS[state]} (${contingencyName(contingency)})` : STATE_LABELS[state]);

export const stateNames = ({ state, contingency }: Pick<StateTableData<unknown>, 'state' | 'contingency'>): StateNames => {
    const n1 = contingencyName(contingency);
    switch (state) {
        case 'context': return { before: null, after: 'Situation', csvBefore: '', csvAfter: 'situation' };
        case 'n': return { before: null, after: 'N', csvBefore: '', csvAfter: 'n' };
        case 'contingency': return { before: 'N', after: n1, csvBefore: 'n', csvAfter: 'n1' };
        case 'action': return { before: n1, after: 'After', csvBefore: 'n1', csvAfter: 'after' };
    }
};

/** The columns that need another state to compare with — none without one. */
export const comparedColumns = ({ before }: StateNames) => <T>(...columns: T[]): T[] => (before == null ? [] : columns);

/** A country as its picker lists it: `FR — France`. */
export const countryLabel = (countries: Record<string, string>) => (code: string): string => {
    const name = countries[code];
    return name && name !== code ? `${code} — ${name}` : code;
};

/** The view shown: the one picked, when the state has it, else its first. */
export const viewOf = (state: TableState, picked: TableView | null): TableView =>
    (picked && STATE_VIEWS[state].includes(picked) ? picked : STATE_VIEWS[state][0]);

/** `flows_after_<action>.csv`, `injections_n.csv`, `consignations.csv`… */
export const csvFileName = ({ state, view, action_id, contingency }: StateTableData<unknown>): string => {
    const parts: Record<TableState, string[]> = {
        context: view === 'consignations' ? [] : ['situation'],
        n: ['n'],
        contingency: ['n1', ...contingency],
        action: ['after', action_id ?? ''],
    };
    return `${[view, ...parts[state]].filter(Boolean).join('_').replace(/[^\w.-]+/g, '_')}.csv`;
};
