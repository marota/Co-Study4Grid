// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

import React, { useMemo } from 'react';
import { colors } from '../styles/tokens';
import { consignationSummary, consignationTable, type ConsignationRow } from '../utils/consignationTable';
import type { StateTableData } from '../utils/stateTables';
import DataTable, { type StateTableProps } from './DataTable';
import { EndCell, FigureCell, KindCell, NameCell } from './DataTableCells';

interface ConsignationsTableProps extends StateTableProps {
    data: StateTableData<ConsignationRow>;
}

const whole = (v: number | null): string | null => (v == null ? null : Math.round(v).toLocaleString('en'));

/** `1 / 2` — the circuits still in service out of the corridor's; none left stands out. */
const CircuitsCell: React.FC<{ row: ConsignationRow; testId: string }> = ({ row, testId }) => {
    const { circuits, circuits_in_service: left } = row;
    const tip = left === 0
        ? `No circuit left between its two substations at ${row.voltage}${circuits > 1 ? `: all ${circuits} are out` : ''}`
        : `${left} of the ${circuits} circuits between its two substations at ${row.voltage} still in service`;
    return (
        <FigureCell testId={testId} title={tip} value={left > 0 ? `${left} / ${circuits}` : (
            <span style={{ color: colors.dangerText, background: colors.dangerSoft, borderRadius: '3px', padding: '1px 5px', fontWeight: 700 }}>
                {left} / {circuits}
            </span>
        )} />
    );
};

/**
 * The *Consigned lines* view of the Context tab: the 400 and 225 kV lines
 * and transformers the situation takes out — the map's consignations — with
 * what each could carry and what is left between its two substations.
 */
const ConsignationsTable: React.FC<ConsignationsTableProps> = ({ data, onLocate, onOpenSld, sldTip, ...shared }) => {
    const table = useMemo(() => consignationTable(data), [data]);

    const cell = (r: ConsignationRow, column: string) => {
        const row = `consignation-row-${r.id}`;
        const testId = `${row}-${column}`;
        switch (column) {
            case 'name': return <NameCell key={column} id={r.id} name={r.name} testId={testId} locateTip={shared.locateTip} />;
            case 'kind': return <KindCell key={column} kind={r.kind} testId={testId} />;
            case 'rating_mva':
            case 'limit_a':
                return <FigureCell key={column} testId={testId} value={whole(r[column])} title={r[column] == null ? 'No permanent limit' : undefined} />;
            case 'circuits': return <CircuitsCell key={column} row={r} testId={testId} />;
            default:
                return <EndCell key={column} row={r} column={column} testId={row} countries={data.countries} sldTip={sldTip} onOpenSld={onOpenSld} />;
        }
    };

    return (
        <DataTable
            {...shared}
            name="consignation"
            nouns={['consigned circuit', 'consigned circuits']}
            rows={data.rows}
            table={table}
            summary={consignationSummary}
            cell={cell}
            onLocate={onLocate}
            emptyText="No 400 / 225 kV line or transformer is consigned in this situation."
            exportTip="Download the rows shown as CSV"
        />
    );
};

export default ConsignationsTable;
