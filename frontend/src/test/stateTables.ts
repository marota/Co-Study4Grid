// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

/** Rows and answers of `/api/state-table`, for the state tables' tests. */

import type { BranchTableRow } from '../utils/branchTable';
import type { ConsignationRow } from '../utils/consignationTable';
import type { InjectionRow } from '../utils/injectionTable';
import type { StateTableData, TableState, TableView, ViewRows } from '../utils/stateTables';

const ends = (id: string) => ({
    vl1: `${id}_A`, vl2: `${id}_B`, vl1_name: `${id} A`, vl2_name: `${id} B`,
    kv1: 400, kv2: 400, region1: null, region2: null, country1: null, country2: null,
});

/** A 400 kV line, at 100 MW and 50 % in both states. */
export const branchRow = (id: string, patch: Partial<BranchTableRow> = {}): BranchTableRow => ({
    id, name: id, kind: 'line', ...ends(id),
    p_before: 100, p_after: 100, p_delta: 0,
    loading_before: 50, loading_after: 50, loading_delta: 0,
    status_before: 'closed', status_after: 'closed',
    ...patch,
});

/** A 400 kV unit, at 100 MW out of 200 in both states. */
export const injectionRow = (id: string, patch: Partial<InjectionRow> = {}): InjectionRow => ({
    id, name: id, kind: 'generator', type: 'nuclear', type_estimated: false,
    vl: `${id}_VL`, vl_name: `${id} VL`, kv: 400, region: null, country: null,
    p_before: 100, p_after: 100, p_delta: 0,
    target: 100, p_min: 0, p_max: 200, p_share: 50, at_set_point: false,
    status_before: 'connected', status_after: 'connected',
    ...patch,
});

/** A load: its Pmin, Pmax and share are nobody's business. */
export const loadRow = (id: string, patch: Partial<InjectionRow> = {}): InjectionRow =>
    injectionRow(id, { kind: 'load', type: 'load', p_min: null, p_max: null, p_share: null, ...patch });

/** A 400 kV line taken out, one circuit of the two still in service. */
export const consignationRow = (id: string, patch: Partial<ConsignationRow> = {}): ConsignationRow => ({
    id, name: id, kind: 'line', voltage: '400 kV', ...ends(id),
    rating_mva: 1000, limit_a: 1443, circuits: 2, circuits_in_service: 1,
    ...patch,
});

/** What a branch, an injection has not in a state with nothing to compare with. */
export const BRANCH_ALONE = { p_before: null, p_delta: null, loading_before: null, loading_delta: null, status_before: null };
export const INJECTION_ALONE = { p_before: null, p_delta: null, status_before: null };

const REFERENCES: Record<TableState, StateTableData<unknown>['reference']> = {
    context: null, n: null, contingency: 'n', action: 'contingency',
};

/** One view of one state, as the backend answers it. */
export const stateTable = <V extends TableView>(
    state: TableState, view: V, rows: ViewRows[V][], patch: Partial<StateTableData<ViewRows[V]>> = {},
): StateTableData<ViewRows[V]> & { view: V } => ({
    state, reference: REFERENCES[state],
    action_id: state === 'action' ? 'act_1' : null,
    contingency: state === 'contingency' || state === 'action' ? ['CONT'] : [],
    zone_mesh: null, countries: {},
    lf_converged: state === 'context' ? null : true,
    lf_status: state === 'context' ? null : 'CONVERGED',
    non_convergence: null,
    rows, ...patch, view,
});
