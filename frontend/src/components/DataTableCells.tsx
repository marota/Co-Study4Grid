// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

import React from 'react';
import { colors, radius } from '../styles/tokens';
import { BRANCH_KINDS, type BranchKind } from '../utils/branchTable';
import { endVoltages, kvLabel, type EndPlaces } from '../utils/placeColumns';

/** The `<td>`s the state tables share (`DataTable`). */

const MINUS = '−';
const ELLIPSIS: React.CSSProperties = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };
const NUM: React.CSSProperties = { textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' };

/** A name over its id, for a tooltip — the id once. */
const nameTip = (name: string, id: string): string => (name !== id ? `${name}\n${id}` : name);

/** A remark on a row, beside its name. */
export interface RowChip {
    label: string;
    tip: string;
    fg: string;
    bg: string;
}

/** The row's name — a button for the keyboard: its click is the row's. */
export const NameCell: React.FC<{ id: string; name: string; locateTip: string; testId: string; chip?: RowChip | null }> = ({
    id, name, locateTip, testId, chip,
}) => (
    <td style={{ ...ELLIPSIS, padding: '0 6px' }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: '5px', minWidth: 0 }}>
            <button type="button" className="data-table__name" data-testid={testId} title={`${nameTip(name, id)}\n${locateTip}`}>
                {name}
            </button>
            {chip && (
                <span title={chip.tip} style={{ flexShrink: 0, fontSize: '10px', fontWeight: 600, padding: '0 5px', borderRadius: radius.lg, color: chip.fg, background: chip.bg, cursor: 'help' }}>
                    {chip.label}
                </span>
            )}
        </span>
    </td>
);

/** The kind of branch, as a tag. */
export const KindCell: React.FC<{ kind: BranchKind; testId: string }> = ({ kind, testId }) => (
    <td data-testid={testId} title={BRANCH_KINDS[kind]?.tip}>
        <span className={`data-table__kind is-${kind}`}>{BRANCH_KINDS[kind]?.tag ?? kind}</span>
    </td>
);

/** A secondary text: a region, a country, a voltage. */
export const TextCell: React.FC<{ value: React.ReactNode; title?: string }> = ({ value, title }) => (
    <td style={{ ...ELLIPSIS, color: colors.textSecondary }} title={title}>{value ?? '—'}</td>
);

/** A figure, right-aligned; `—` without one, `title` saying why. */
export const FigureCell: React.FC<{ value: React.ReactNode; title?: string; muted?: boolean; testId?: string }> = ({
    value, title, muted = false, testId,
}) => (
    <td style={{ ...NUM, color: muted || value == null ? colors.textTertiary : undefined }} title={title} data-testid={testId}>
        {value ?? '—'}
    </td>
);

/** A change: signed, over a bar of its share of the table's largest one. */
export const DeltaCell: React.FC<{ value: number | null; max: number; testId: string }> = ({ value, max, testId }) => {
    if (value == null) return <FigureCell value={null} testId={testId} />;
    const size = Math.abs(value);
    const share = max > 0 ? Math.min(1, size / max) : 0;
    const sign = value > 0 ? '+' : value < 0 ? MINUS : '';
    return (
        <td style={{ ...NUM, position: 'relative' }} data-testid={testId}>
            {share > 0 && (
                <span aria-hidden className={`data-table__bar ${value > 0 ? 'is-rise' : 'is-drop'}`} style={{ width: `${share * 45}%` }} />
            )}
            <span style={{ position: 'relative', fontWeight: size >= 0.1 ? 600 : 400, color: size < 0.1 ? colors.textTertiary : colors.textPrimary }}>
                {sign}{size.toFixed(1)}
            </span>
        </td>
    );
};

interface SubstationProps {
    vl: string;
    name: string;
    testId: string;
    tip: string;
    onOpenSld: (voltageLevelId: string) => void;
}

/** A substation's name: it opens its single-line diagram (not the row's own
 *  click). A boundary has a name, no voltage level: plain. */
const Substation: React.FC<SubstationProps> = ({ vl, name, testId, tip, onOpenSld }) => (vl
    ? (
        <button type="button" className="data-table__vl" data-testid={testId}
            onClick={e => { e.stopPropagation(); onOpenSld(vl); }} title={`${nameTip(name, vl)}\n${tip}`}>
            {name}
        </button>
    )
    : <span title={name}>{name}</span>);

export const SubstationCell: React.FC<SubstationProps & { third?: { vl: string; name: string; testId: string } | null }> = ({
    third, ...place
}) => (
    <td style={{ ...ELLIPSIS, ...(place.vl ? {} : { color: colors.textTertiary, fontStyle: 'italic' }) }}>
        <Substation {...place} />
        {third && <>{' · '}<Substation {...place} {...third} /></>}
    </td>
);

/**
 * A cell of a row's two ends, by its column's key (`utils/placeColumns`):
 * voltage, substation, region, country. A 3-winding transformer's third leg
 * rides on end 2.
 */
export const EndCell: React.FC<{
    row: EndPlaces & { id: string };
    column: string;
    /** `branch-row-<id>`. */
    testId: string;
    countries: Record<string, string>;
    sldTip: string;
    onOpenSld: (voltageLevelId: string) => void;
}> = ({ row, column, testId, countries, sldTip, onOpenSld }) => {
    const country = (code: string | null) => <TextCell value={code} title={code ? countries[code] ?? code : undefined} />;
    switch (column) {
        case 'kv': return <TextCell value={kvLabel(endVoltages(row))} />;
        case 'region1': return <TextCell value={row.region1} title={row.region1 ?? undefined} />;
        case 'region2': return <TextCell value={row.region2} title={row.region2 ?? undefined} />;
        case 'country1': return country(row.country1);
        case 'country2': return country(row.country2);
        case 'vl1_name':
            return <SubstationCell vl={row.vl1} name={row.vl1_name} testId={`${testId}-vl1`} tip={sldTip} onOpenSld={onOpenSld} />;
        default:
            return (
                <SubstationCell vl={row.vl2} name={row.vl2_name} testId={`${testId}-vl2`} tip={sldTip} onOpenSld={onOpenSld}
                    third={row.vl3 ? { vl: row.vl3, name: row.vl3_name ?? row.vl3, testId: `${testId}-vl3` } : null} />
            );
    }
};
