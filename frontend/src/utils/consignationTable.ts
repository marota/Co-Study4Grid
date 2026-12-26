// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

/**
 * The *Consigned lines* view of the Context tab's table
 * (`components/ConsignationsTable`): the 400 and 225 kV circuits the
 * situation takes out, what each could carry and what is left beside it.
 */

import { kindColumn } from './branchTable';
import { byAmplitude, foldText, type CsvColumn, type DataColumn, type TableSpec } from './dataTable';
import { END_CSV, endColumns, endOptions, endVoltages, kvColumn, type EndPlaces } from './placeColumns';
import type { StateTableData } from './stateTables';

export interface ConsignationRow extends EndPlaces {
    id: string;
    name: string;
    kind: 'line' | 'transformer';
    /** Its voltage class: `400 kV` or `225 kV`. */
    voltage: string;
    /** What it could carry: the lower of its ends' permanent limits; null without one. */
    rating_mva: number | null;
    limit_a: number | null;
    /** The circuits between its two substations at its voltage — it included —
     *  and those of them still in service. */
    circuits: number;
    circuits_in_service: number;
}

/** `20 at 400 kV · 51 at 225 kV · 21 with no circuit left` — the rows shown. */
export const consignationSummary = (rows: readonly ConsignationRow[]): string => {
    const voltages = new Map<string, number>();
    for (const r of rows) voltages.set(r.voltage, (voltages.get(r.voltage) ?? 0) + 1);
    const alone = rows.filter(r => r.circuits_in_service === 0).length;
    return [
        ...[...voltages].sort(([a], [b]) => b.localeCompare(a)).map(([voltage, n]) => `${n} at ${voltage}`),
        ...(alone ? [`${alone} with no circuit left`] : []),
    ].join(' · ');
};

/** `None left`, `1 left`… — the circuits still in service beside it. */
export const circuitsLeft = (n: number): string => (n === 0 ? 'None left' : `${n} left`);

/** What the *Consigned lines* table declares. */
export const consignationTable = (data: StateTableData<ConsignationRow>): TableSpec<ConsignationRow> => {
    const ratingGroup = { label: 'Rating', tip: 'What it could carry in service: the lower permanent limit of its two ends' };
    const rating = (key: 'rating_mva' | 'limit_a', label: string, noun: string, tip: string): DataColumn<ConsignationRow> => ({
        key, label, noun, tip, group: ratingGroup, width: 72, numeric: true, largestFirst: true,
        sortValue: r => r[key],
        filter: { kind: 'threshold', of: r => r[key], placeholder: `≥ ${label}` },
    });
    const csv = (header: string, of: (r: ConsignationRow) => string | number | null): CsvColumn<ConsignationRow> => [header, of];
    const ends = endColumns(data);
    return {
        columns: [
            {
                key: 'name', label: 'Consigned', tip: 'Its name', noun: 'name', width: 176,
                sortValue: r => foldText(r.name),
                filter: { kind: 'text', of: r => `${r.name} ${r.id}`, placeholder: 'Name or id…' },
            },
            kindColumn('Line or transformer'),
            kvColumn(endVoltages, 'Nominal voltage of its ends'),
            ...ends,
            rating('rating_mva', 'MVA', 'rating', 'At the nominal voltage'),
            rating('limit_a', 'A', 'current limit', 'Permanent current limit'),
            {
                key: 'circuits', label: 'Circuits left', noun: 'circuits left', width: 104, numeric: true,
                tip: 'Circuits still in service between the same two substations, at the same voltage, out of all of them. None: the whole corridor is out',
                sortValue: r => r.circuits_in_service,
                filter: {
                    kind: 'pick', of: r => [String(r.circuits_in_service)], label: n => circuitsLeft(Number(n)),
                    order: (a, b) => Number(a) - Number(b),
                },
            },
        ],
        options: endOptions(ends),
        defaultSort: { key: 'rating_mva', dir: 'desc' },
        tieBreak: (a, b) => byAmplitude(a.rating_mva, b.rating_mva) || a.name.localeCompare(b.name),
        csv: [
            csv('id', r => r.id), csv('name', r => r.name), csv('kind', r => r.kind), csv('voltage', r => r.voltage),
            ...END_CSV,
            csv('rating_mva', r => r.rating_mva), csv('limit_a', r => r.limit_a),
            csv('circuits', r => r.circuits), csv('circuits_in_service', r => r.circuits_in_service),
        ],
    };
};
