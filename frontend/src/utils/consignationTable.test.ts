// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

import { describe, expect, it } from 'vitest';
import { consignationRow, stateTable } from '../test/stateTables';
import { circuitsLeft, consignationSummary, consignationTable, type ConsignationRow } from './consignationTable';
import { NO_FILTERS, filterRows, pickOptions, sortRows, toCsv, type TableFilters } from './dataTable';

const ROWS = [
    consignationRow('L225', { voltage: '225 kV', kv1: 225, kv2: 225, rating_mva: 400, limit_a: 1026, circuits: 1, circuits_in_service: 0, region1: 'Lyon' }),
    consignationRow('L400', { name: 'AVOINL71DISTR', rating_mva: 2300, limit_a: 3320, circuits: 3, circuits_in_service: 2 }),
    consignationRow('T761', { kind: 'transformer', kv2: 225, rating_mva: null, limit_a: null }),
];
const TABLE = consignationTable(stateTable('context', 'consignations', ROWS));
const kept = (patch: Partial<TableFilters>) => filterRows(ROWS, TABLE, { ...NO_FILTERS, ...patch }).map(r => r.id);

describe('consignationTable', () => {
    it('says what each consigned line links, could carry, and what is left beside it', () => {
        expect(TABLE.columns.map(c => (c.group ? `${c.group.label} › ${c.label}` : c.label))).toEqual([
            'Consigned', 'Type', 'kV', 'End 1 › Substation', 'End 1 › Region', 'End 2 › Substation', 'End 2 › Region',
            'Rating › MVA', 'Rating › A', 'Circuits left',
        ]);
    });

    it('opens on what could carry the most, those without a limit last', () => {
        expect(sortRows(ROWS, TABLE, TABLE.defaultSort).map(r => r.id)).toEqual(['L400', 'L225', 'T761']);
    });

    it('filters by name, kind, voltage, rating and circuits left', () => {
        expect(kept({ text: { name: 'avoin' } })).toEqual(['L400']);
        expect(kept({ picks: { kind: ['transformer'] } })).toEqual(['T761']);
        expect(kept({ picks: { kv: ['225'] } })).toEqual(['L225', 'T761']);
        expect(kept({ thresholds: { rating_mva: '1000' } })).toEqual(['L400']);
        expect(kept({ picks: { circuits: ['0'] } })).toEqual(['L225']);
        const circuits = TABLE.columns.find(c => c.key === 'circuits')!;
        expect(pickOptions(ROWS, TABLE, circuits, []).map(o => o.label)).toEqual(['None left', '1 left', '2 left']);
        expect(circuitsLeft(0)).toBe('None left');
    });

    it('sums up the rows shown: by voltage, and the corridors wholly out', () => {
        expect(consignationSummary(ROWS)).toBe('2 at 400 kV · 1 at 225 kV · 1 with no circuit left');
        expect(consignationSummary(ROWS.slice(1))).toBe('2 at 400 kV');
        expect(consignationSummary([])).toBe('');
    });

    it('exports the ratings and the circuits, nothing for a missing limit', () => {
        const lines = toCsv<ConsignationRow>(ROWS.slice(2), TABLE.csv).trim().split('\n');
        expect(lines[0].split(',').slice(-4)).toEqual(['rating_mva', 'limit_a', 'circuits', 'circuits_in_service']);
        expect(lines[1].split(',').slice(-4)).toEqual(['', '', '2', '1']);
    });
});
