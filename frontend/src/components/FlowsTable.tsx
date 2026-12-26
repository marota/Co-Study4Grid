// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

import React, { useMemo } from 'react';
import { colors } from '../styles/tokens';
import { branchTable, kindSummary, type BranchTableRow } from '../utils/branchTable';
import { maxAmplitude } from '../utils/dataTable';
import type { StateTableData } from '../utils/stateTables';
import DataTable, { type StateTableProps } from './DataTable';
import { DeltaCell, EndCell, FigureCell, KindCell, NameCell, type RowChip } from './DataTableCells';

interface FlowsTableProps extends StateTableProps {
    data: StateTableData<BranchTableRow>;
    monitoringFactor: number;
}

/** Under this, a flow has no direction to reverse. */
const MIN_FLOW_MW = 0.5;

/** The branch's connection in the state on view, when there is something to
 *  say; `cause`: what leads to that state, the action or the contingency. */
const statusChip = (r: BranchTableRow, inContingency: boolean, cause: string): RowChip | null => {
    if (inContingency) return { label: 'contingency', tip: 'Disconnected by the contingency', fg: colors.textSecondary, bg: colors.surfaceMuted };
    const was = r.status_before ?? r.status_after;
    if (was !== 'open' && r.status_after === 'open') return { label: 'opened', tip: `The ${cause} opens this branch`, fg: colors.dangerText, bg: colors.dangerSoft };
    if (was === 'open' && r.status_after !== 'open') return { label: 'closed', tip: `The ${cause} closes this branch`, fg: colors.successText, bg: colors.successSoft };
    if (r.status_after === 'half') return { label: 'open one end', tip: 'Open at one end — its loading is its charging current', fg: colors.warningText, bg: colors.warningSoft };
    if (r.status_after === 'open') return { label: 'out', tip: 'Out of service', fg: colors.textTertiary, bg: colors.surfaceMuted };
    return null;
};

const reverses = (from: number | null, to: number | null): boolean =>
    from != null && to != null && Math.abs(from) >= MIN_FLOW_MW && Math.abs(to) >= MIN_FLOW_MW && Math.sign(from) !== Math.sign(to);

/** Against the monitoring threshold: red above it, amber within 5 points under. */
const loadingTone = (loading: number, monitoringFactor: number): { bg: string; fg: string } | null => {
    const rho = loading / 100;
    if (rho > monitoringFactor) return { bg: colors.dangerSoft, fg: colors.dangerText };
    return rho > monitoringFactor - 0.05 ? { bg: colors.warningSoft, fg: colors.warningText } : null;
};

/**
 * The *Flows* view: every branch of the network — lines, transformers, phase
 * shifters, 3-winding transformers, tie / boundary lines, HVDC — with its
 * flow and its loading in the state on view, and their changes when it has
 * one to compare with.
 */
const FlowsTable: React.FC<FlowsTableProps> = ({ data, monitoringFactor, onLocate, onOpenSld, sldTip, ...shared }) => {
    const table = useMemo(() => branchTable(data), [data]);
    const contingency = useMemo(() => new Set(data.contingency), [data]);
    // Bars scale on the whole grid's largest change: they read alike whatever the filters.
    const max = useMemo(() => ({
        p: maxAmplitude(data.rows, r => r.p_delta),
        loading: maxAmplitude(data.rows, r => r.loading_delta),
    }), [data]);
    const cause = data.state === 'action' ? 'action' : 'contingency';

    const flow = (r: BranchTableRow, key: 'p_before' | 'p_after', testId: string) => {
        const v = r[key];
        const isOpen = (key === 'p_before' ? r.status_before : r.status_after) === 'open';
        if (v == null || isOpen) return <FigureCell key={key} value={null} testId={testId} />;
        return (
            <FigureCell key={key} testId={testId} value={(
                <>
                    {key === 'p_after' && reverses(r.p_before, v) && (
                        <span title={`The ${cause} reverses this flow`} style={{ color: colors.warningText, marginRight: '3px', cursor: 'help' }}>⇄</span>
                    )}
                    <span aria-hidden style={{ color: colors.textTertiary, marginRight: '3px' }}>{v >= 0 ? '→' : '←'}</span>
                    {Math.abs(v).toFixed(1)}
                </>
            )} />
        );
    };

    const loading = (r: BranchTableRow, key: 'loading_before' | 'loading_after', testId: string) => {
        const v = r[key];
        if (v == null) {
            return <FigureCell key={key} value={null} testId={testId} title={r.kind === 'hvdc' ? 'An HVDC line has no current limit' : 'No permanent limit'} />;
        }
        const tone = loadingTone(v, monitoringFactor);
        return (
            <FigureCell key={key} testId={testId} value={(
                <span style={{ background: tone?.bg, color: tone?.fg, borderRadius: '3px', padding: '1px 4px', fontWeight: tone ? 700 : 400 }}>
                    {v.toFixed(1)}%
                </span>
            )} />
        );
    };

    const cell = (r: BranchTableRow, column: string) => {
        const row = `branch-row-${r.id}`;
        const testId = `${row}-${column}`;
        switch (column) {
            case 'name':
                return <NameCell key={column} id={r.id} name={r.name} testId={testId} locateTip={shared.locateTip} chip={statusChip(r, contingency.has(r.id), cause)} />;
            case 'kind': return <KindCell key={column} kind={r.kind} testId={testId} />;
            case 'p_before':
            case 'p_after': return flow(r, column, testId);
            case 'p_delta': return <DeltaCell key={column} value={r.p_delta} max={max.p} testId={testId} />;
            case 'loading_before':
            case 'loading_after': return loading(r, column, testId);
            case 'loading_delta': return <DeltaCell key={column} value={r.loading_delta} max={max.loading} testId={testId} />;
            default:
                return <EndCell key={column} row={r} column={column} testId={row} countries={data.countries} sldTip={sldTip} onOpenSld={onOpenSld} />;
        }
    };

    return (
        <DataTable
            {...shared}
            name="branch"
            nouns={['branch', 'branches']}
            rows={data.rows}
            table={table}
            summary={kindSummary}
            cell={cell}
            onLocate={onLocate}
            emptyText="The network has no branch."
            exportTip="Download the rows shown as CSV (flows signed from end 1 to end 2)"
        />
    );
};

export default FlowsTable;
