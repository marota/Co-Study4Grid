// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

import React, { useCallback, useMemo } from 'react';
import { colors, contextFiliereColors, contextMapPalette, radius } from '../styles/tokens';
import { maxAmplitude } from '../utils/dataTable';
import {
    INJECTION_TYPES, STANDINGS, injectionTable, powerSummary, standingOf,
    type InjectionRow, type InjectionStanding, type InjectionType,
} from '../utils/injectionTable';
import { kvLabel } from '../utils/placeColumns';
import type { StateTableData } from '../utils/stateTables';
import DataTable, { type StateTableProps } from './DataTable';
import { DeltaCell, FigureCell, NameCell, SubstationCell, TextCell } from './DataTableCells';

interface InjectionsTableProps extends StateTableProps {
    data: StateTableData<InjectionRow>;
}

/** The Context map's colours: its generation types, its consumption ring. */
const TYPE_COLORS: Record<InjectionType, string> = {
    ...contextFiliereColors,
    untyped: contextFiliereColors.other, battery: contextFiliereColors.storage,
    load: contextMapPalette.consumption, load_fictitious: contextMapPalette.consumption, load_auxiliary: contextMapPalette.consumption,
    exchange: contextMapPalette.export,
};

const MINUS = '−';
const mw = (v: number): string => `${v < 0 ? MINUS : ''}${Math.abs(v).toFixed(1)}`;

const TypeCell: React.FC<{ type: InjectionType; estimated: boolean; testId: string }> = ({ type, estimated, testId }) => {
    const label = INJECTION_TYPES[type] ?? type;
    return (
        <td data-testid={testId} title={estimated ? `${label} — estimated: the type of the power plants matched onto it, the network gives none` : label}>
            <span style={{ display: 'flex', alignItems: 'center', gap: '5px', minWidth: 0 }}>
                <span aria-hidden className="data-table__swatch" style={{ background: TYPE_COLORS[type] }} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: colors.textSecondary }}>
                    {estimated ? '≈ ' : ''}{label}
                </span>
            </span>
        </td>
    );
};

const STANDING_TONES: Partial<Record<InjectionStanding, { fg: string; bg: string }>> = {
    lost: { fg: colors.dangerText, bg: colors.dangerSoft },
    back: { fg: colors.successText, bg: colors.successSoft },
    off_voltage: { fg: colors.warningText, bg: colors.warningSoft },
};

const StandingCell: React.FC<{ row: InjectionRow; testId: string }> = ({ row, testId }) => {
    const standing = standingOf(row);
    const tone = STANDING_TONES[standing];
    const tip = row.status_after === 'off_voltage' ? 'Connected, but nothing feeds its substation'
        : row.status_after === 'disconnected' ? 'Disconnected' : undefined;
    return (
        <td data-testid={testId} title={tip} style={{ whiteSpace: 'nowrap', color: colors.textTertiary }}>
            <span style={tone && { color: tone.fg, background: tone.bg, borderRadius: radius.sm, padding: '1px 5px', fontWeight: 600 }}>
                {STANDINGS[standing]}
            </span>
        </td>
    );
};

/**
 * The *Injections* view: every generator, battery, load and exchange, its
 * active power in the state on view, its set point and its limits, whether
 * it is in service — and the change when there is a state to compare with.
 */
const InjectionsTable: React.FC<InjectionsTableProps> = ({ data, onLocate, onOpenSld, sldTip, ...shared }) => {
    const table = useMemo(() => injectionTable(data), [data]);
    const max = useMemo(() => maxAmplitude(data.rows, r => r.p_delta), [data]);
    const compared = data.reference != null;
    const summary = useCallback((rows: readonly InjectionRow[]) => powerSummary(rows, compared), [compared]);

    const cell = (r: InjectionRow, column: string) => {
        const row = `injection-row-${r.id}`;
        const testId = `${row}-${column}`;
        switch (column) {
            case 'name': return <NameCell key={column} id={r.id} name={r.name} testId={testId} locateTip={shared.locateTip} />;
            case 'type': return <TypeCell key={column} type={r.type} estimated={r.type_estimated} testId={testId} />;
            case 'vl_name':
                return <SubstationCell key={column} vl={r.vl} name={r.vl_name} testId={`${row}-vl`} tip={sldTip} onOpenSld={onOpenSld} />;
            case 'region': return <TextCell key={column} value={r.region} title={r.region ?? undefined} />;
            case 'country': return <TextCell key={column} value={r.country} title={r.country ? data.countries[r.country] ?? r.country : undefined} />;
            case 'kv': return <TextCell key={column} value={kvLabel(r.kv == null ? [] : [r.kv])} />;
            case 'p_before':
            case 'p_after': {
                const v = r[column];
                const setPoint = column === 'p_after' && r.at_set_point && v != null;
                const status = column === 'p_before' ? r.status_before : r.status_after;
                return (
                    <FigureCell key={column} testId={testId} muted={status !== 'connected'}
                        title={setPoint ? 'The file carries no flow for it: its set point, as the Context map counts it' : undefined}
                        value={v == null ? null : setPoint ? <em>{mw(v)}</em> : mw(v)} />
                );
            }
            case 'p_delta': return <DeltaCell key={column} value={r.p_delta} max={max} testId={testId} />;
            case 'target':
            case 'p_min':
            case 'p_max': {
                const v = r[column];
                return <FigureCell key={column} testId={testId} value={v == null ? null : mw(v)} />;
            }
            case 'p_share': return <FigureCell key={column} testId={testId} value={r.p_share == null ? null : `${r.p_share.toFixed(1)}%`} />;
            default: return <StandingCell key={column} row={r} testId={testId} />;
        }
    };

    return (
        <DataTable
            {...shared}
            name="injection"
            nouns={['injection', 'injections']}
            rows={data.rows}
            table={table}
            summary={summary}
            cell={cell}
            onLocate={onLocate}
            emptyText="The network has no injection."
            exportTip="Download the rows shown as CSV (MW: a production or a consumption positive, an export positive)"
        />
    );
};

export default InjectionsTable;
