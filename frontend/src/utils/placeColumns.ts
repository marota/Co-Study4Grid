// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

/**
 * The columns that say where a row of a state table is — its substation, its
 * RTE region, its country, its voltage — alike in the three tables: once for
 * an injection, at each end for a branch or a consigned circuit.
 */

import { EITHER_END, foldText, type CsvColumn, type DataColumn, type TableOption } from './dataTable';
import { countryLabel } from './stateTables';

/** The two ends of a branch, as `/api/state-table` places them. */
export interface EndPlaces {
    vl1: string;
    vl2: string;
    vl1_name: string;
    vl2_name: string;
    kv1: number | null;
    kv2: number | null;
    /** RTE region of each end (the Context tab's region mesh only). */
    region1: string | null;
    region2: string | null;
    /** ISO country code of each end. */
    country1: string | null;
    country2: string | null;
    /** A 3-winding transformer's third leg: it rides on end 2. */
    vl3?: string;
    vl3_name?: string;
    kv3?: number | null;
}

/** Where a row is, at one end (or its only one). */
interface Place {
    name: string;
    /** What its substation filter searches: the shown name and the id. */
    search: string;
    region: string | null;
    country: string | null;
}

const WIDTH = { vl: 156, region: 92, country: 58, kv: 66 };

const endPlace = (end: 1 | 2) => (r: EndPlaces): Place => (end === 1
    ? { name: r.vl1_name, search: `${r.vl1_name} ${r.vl1}`, region: r.region1, country: r.country1 }
    : {
        name: r.vl2_name, search: `${r.vl2_name} ${r.vl2} ${r.vl3_name ?? ''} ${r.vl3 ?? ''}`,
        region: r.region2, country: r.country2,
    });

const listed = (value: string | null): readonly string[] => (value == null ? [] : [value]);

/** The zone columns worth showing: regions when some are known, countries
 *  when the grid spans two or more. */
const zonesOf = <Row>(rows: readonly Row[], places: readonly ((r: Row) => Place)[]) => {
    const countries = new Set<string>();
    let region = false;
    for (const r of rows) {
        for (const place of places) {
            const at = place(r);
            if (at.region != null) region = true;
            if (at.country != null) countries.add(at.country);
        }
    }
    return { region, country: countries.size > 1 };
};

/** `vl1_name`, `region1`… at an end; `vl_name`, `region`… of a row with one place. */
const columnKey = (field: 'vl' | 'region' | 'country', end: 1 | 2 | undefined): string =>
    (field === 'vl' ? `vl${end ?? ''}_name` : `${field}${end ?? ''}`);

const columnsAt = <Row>(
    place: (r: Row) => Place, zones: { region: boolean; country: boolean }, countries: Record<string, string>, end?: 1 | 2,
): DataColumn<Row>[] => {
    const shared = (field: 'vl' | 'region' | 'country') => ({
        key: columnKey(field, end),
        otherEnd: end && columnKey(field, end === 1 ? 2 : 1),
        group: end && { label: `End ${end}` },
        width: WIDTH[field],
    });
    const named = (what: string) => (end ? `end ${end} ${what}` : what);
    const zone = (field: 'region' | 'country', label: string, tip: string): DataColumn<Row> => ({
        ...shared(field), label, tip, noun: named(field), sortValue: r => place(r)[field],
        filter: { kind: 'pick', of: r => listed(place(r)[field]), label: field === 'country' ? countryLabel(countries) : undefined },
    });
    return [
        {
            ...shared('vl'), label: 'Substation', tip: end ? `Voltage level at end ${end}` : 'Its voltage level',
            noun: named('substation'), sortValue: r => foldText(place(r).name),
            filter: { kind: 'text', of: r => place(r).search, placeholder: 'Substation…' },
        },
        ...(zones.region ? [zone('region', 'Region', 'RTE region')] : []),
        ...(zones.country ? [zone('country', 'Ctry', 'Country')] : []),
    ];
};

/** *End 1* and *End 2* — substation, region, country. */
export const endColumns = <Row extends EndPlaces>(
    { rows, countries }: { rows: readonly Row[]; countries: Record<string, string> },
): DataColumn<Row>[] => {
    const zones = zonesOf(rows, [endPlace(1), endPlace(2)]);
    return ([1, 2] as const).flatMap(end => columnsAt<Row>(endPlace(end), zones, countries, end));
};

/** Substation, region, country of a row that has one voltage level. */
export const placeColumns = <Row extends { vl: string; vl_name: string; region: string | null; country: string | null }>(
    { rows, countries }: { rows: readonly Row[]; countries: Record<string, string> },
): DataColumn<Row>[] => {
    const place = (r: Row): Place => ({ name: r.vl_name, search: `${r.vl_name} ${r.vl}`, region: r.region, country: r.country });
    return columnsAt(place, zonesOf(rows, [place]), countries);
};

/** The nominal voltages of a branch's ends (a 3-winding transformer's three). */
export const endVoltages = (r: EndPlaces): number[] =>
    [r.kv1, r.kv2, r.kv3].filter((v): v is number => v != null);

/** `400/225` — each voltage once, `?` when none is known. */
export const kvLabel = (voltages: readonly number[]): string =>
    [...new Set(voltages.map(v => String(Math.round(v))))].join('/') || '?';

/** The *kV* column: a row stays when one of its voltages is picked. */
export const kvColumn = <Row>(voltages: (r: Row) => readonly number[], tip: string): DataColumn<Row> => ({
    key: 'kv', label: 'kV', tip, width: WIDTH.kv,
    noun: 'voltage', largestFirst: true,
    sortValue: r => (voltages(r).length ? Math.max(...voltages(r)) : null),
    // The header says kV: the values read alone, whole in the narrow column.
    filter: { kind: 'pick', of: r => voltages(r).map(String), label: v => String(Math.round(Number(v))), order: (a, b) => Number(b) - Number(a) },
});

/** The toolbar's options of a table with two ends. *Cross-border only* needs
 *  two countries — the table shows its country columns then. */
export const endOptions = <Row extends EndPlaces>(columns: readonly DataColumn<Row>[]): TableOption<Row>[] => [
    {
        key: EITHER_END, label: 'End filters match either end',
        tip: 'An end\'s filter (substation, region, country) keeps a branch when either end matches it, whichever end\'s column it is set under — end 1 / end 2 is only the branch\'s own orientation',
    },
    ...(columns.some(c => c.key === 'country1') ? [{
        key: 'cross_border', label: 'Cross-border only',
        tip: 'Only the branches whose two ends are in different countries (interconnections)',
        keeps: (r: Row) => r.country1 != null && r.country2 != null && r.country1 !== r.country2,
    }] : []),
];

/** The ends' columns of a CSV. */
export const END_CSV: readonly CsvColumn<EndPlaces>[] = [
    ['end1_voltage_level', r => r.vl1], ['end1_name', r => r.vl1_name], ['end1_kv', r => r.kv1],
    ['end1_region', r => r.region1], ['end1_country', r => r.country1],
    ['end2_voltage_level', r => r.vl2], ['end2_name', r => r.vl2_name], ['end2_kv', r => r.kv2],
    ['end2_region', r => r.region2], ['end2_country', r => r.country2],
];
