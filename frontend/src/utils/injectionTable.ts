// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

/**
 * The *Injections* view of the state tables (`components/InjectionsTable`):
 * every production and every consumption of the state on view, with its set
 * point and its limits — beside the state it is compared with, and the
 * change, when there is one.
 */

import type { ContextFiliere } from '../types';
import { FILIERE_LABELS } from './contextMapGeometry';
import { amplitude, byAmplitude, foldText, type CsvColumn, type DataColumn, type TableSpec } from './dataTable';
import { kvColumn, placeColumns } from './placeColumns';
import { comparedColumns, stateNames, type StateTableData } from './stateTables';

/** An exchange: the fixed load that stands for a neighbour the grid leaves out. */
export type InjectionKind = 'generator' | 'battery' | 'load' | 'exchange';

/** `off_voltage`: connected, but nothing feeds its substation. */
export type InjectionStatus = 'connected' | 'disconnected' | 'off_voltage';

/** A generation type of the Context map — or one no map draws. */
export type InjectionType = ContextFiliere
    | 'untyped' | 'battery' | 'load' | 'load_fictitious' | 'load_auxiliary' | 'exchange';

export const INJECTION_TYPES: Record<InjectionType, string> = {
    ...FILIERE_LABELS,
    untyped: 'Type not given', battery: 'Battery',
    load: 'Load', load_fictitious: 'Fictitious load', load_auxiliary: 'Auxiliary load', exchange: 'Exchange',
};
const TYPE_ORDER = Object.keys(INJECTION_TYPES) as InjectionType[];

/**
 * One injection, in MW as an operator reads it: a production positive
 * (negative while a unit pumps or a battery charges), a consumption
 * positive, an export positive. `p_share` is the output in % of Pmax.
 * Without a state to compare with, `*_before` and `p_delta` are null.
 */
export interface InjectionRow {
    id: string;
    name: string;
    kind: InjectionKind;
    type: InjectionType;
    /** The type is that of the plants matched onto it: the network gives none. */
    type_estimated: boolean;
    vl: string;
    vl_name: string;
    kv: number | null;
    region: string | null;
    country: string | null;
    p_before: number | null;
    p_after: number | null;
    p_delta: number | null;
    target: number | null;
    p_min: number | null;
    p_max: number | null;
    p_share: number | null;
    /** The situation carries no flow for it: `p_after` is its set point. */
    at_set_point: boolean;
    status_before: InjectionStatus | null;
    status_after: InjectionStatus;
}

/** What the Status column says: the connection, or what became of it. */
export type InjectionStanding = 'in_service' | 'lost' | 'back' | 'disconnected' | 'off_voltage';

export const STANDINGS: Record<InjectionStanding, string> = {
    in_service: 'In service', lost: 'Lost', back: 'Back in service', disconnected: 'Disconnected', off_voltage: 'Off voltage',
};
const STANDING_ORDER = Object.keys(STANDINGS) as InjectionStanding[];

/** Where a row stands in the state on view: *lost* and *back* need a state
 *  to compare with. */
export const standingOf = ({ status_before: was, status_after: is }: Pick<InjectionRow, 'status_before' | 'status_after'>): InjectionStanding => {
    if (is === 'connected') return was != null && was !== 'connected' ? 'back' : 'in_service';
    return was === 'connected' ? 'lost' : is;
};

type Family = 'production' | 'consumption' | 'exchange';

const familyOf = (r: InjectionRow): Family =>
    (r.kind === 'load' ? 'consumption' : r.kind === 'exchange' ? 'exchange' : 'production');

/** The toolbar's filter key of the families (`TableChoice`). */
export const FAMILY = 'family';

/** MW of the rows, as the Context map counts them: what units pump and
 *  batteries draw is a consumption; `exchange` is a net export. */
export const injectionTotals = (rows: readonly InjectionRow[], state: 'p_before' | 'p_after'): Record<Family, number> => {
    const totals: Record<Family, number> = { production: 0, consumption: 0, exchange: 0 };
    for (const r of rows) {
        const p = r[state] ?? 0;
        const family = familyOf(r);
        if (family === 'production' && p < 0) totals.consumption -= p;
        else totals[family] += p;
    }
    return totals;
};

/** `production 67,582 → 66,282 MW · consumption 69,415 MW` — the rows shown,
 *  each family they hold, with what it was when it changed. */
export const powerSummary = (rows: readonly InjectionRow[], compared: boolean): string => {
    const now = injectionTotals(rows, 'p_after');
    const was = compared ? injectionTotals(rows, 'p_before') : now;
    const mw = (v: number) => Math.round(v).toLocaleString('en');
    const line = (label: string, from: number, to: number) =>
        `${label} ${mw(from) === mw(to) ? '' : `${mw(from)} → `}${mw(to)} MW`;
    const held = new Set(rows.map(familyOf));
    const abroad = now.exchange < 0 ? -1 : 1;
    return [
        ...(held.has('production') ? [line('production', was.production, now.production)] : []),
        ...(held.has('consumption') || was.consumption || now.consumption ? [line('consumption', was.consumption, now.consumption)] : []),
        ...(held.has('exchange') ? [line(abroad < 0 ? 'net import' : 'net export', abroad * was.exchange, abroad * now.exchange)] : []),
    ].join(' · ');
};

const TIPS = {
    power: 'Active power, in MW: a production or a consumption is positive; a unit that pumps, a battery that charges, negative; an exchange, positive when exported',
    powerDelta: 'Change of the active power, in MW. Sorted by amplitude',
    limits: 'What it is asked for and what it can do, as the network file gives them — nothing when it gives none',
};

/** What the *Injections* table declares, for the state `data` reads. */
export const injectionTable = (data: StateTableData<InjectionRow>): TableSpec<InjectionRow> => {
    const names = stateNames(data);
    const compared = comparedColumns(names);
    const before = names.before ?? '';
    const alone = names.before == null;
    const powerGroup = alone ? undefined : { label: 'Active power (MW)', tip: TIPS.power };
    const limitsGroup = { label: 'Set point and limits (MW)', tip: TIPS.limits };
    const power = (key: 'p_before' | 'p_after' | 'p_delta', label: string, noun: string): DataColumn<InjectionRow> => ({
        key, label, noun, group: powerGroup, numeric: true, largestFirst: true,
        tip: key === 'p_delta' ? TIPS.powerDelta : TIPS.power,
        width: alone ? 88 : key === 'p_delta' ? 90 : 78,
        sortValue: r => amplitude(r[key]),
        filter: { kind: 'threshold', of: r => r[key], placeholder: key === 'p_delta' ? '≥ |Δ|' : '≥ MW' },
    });
    const limit = (key: 'target' | 'p_min' | 'p_max' | 'p_share', label: string, noun: string, tip: string, width: number): DataColumn<InjectionRow> => ({
        key, label, noun, tip, width, group: limitsGroup, numeric: true, largestFirst: true,
        sortValue: r => r[key],
        filter: { kind: 'threshold', of: r => r[key], placeholder: key === 'p_share' ? '≥ %' : '≥ MW' },
    });
    const csv = (header: string, of: (r: InjectionRow) => string | number | null): CsvColumn<InjectionRow> => [header, of];
    const exchanges = data.rows.some(r => r.kind === 'exchange');
    return {
        columns: [
            {
                key: 'name', label: 'Injection', tip: 'Its name', noun: 'name', width: 186,
                sortValue: r => foldText(r.name),
                filter: { kind: 'text', of: r => `${r.name} ${r.id}`, placeholder: 'Name or id…' },
            },
            {
                key: 'type', label: 'Type', tip: 'Generation type of a unit, kind of load', noun: 'type', width: 110,
                sortValue: r => INJECTION_TYPES[r.type] ?? r.type,
                filter: {
                    kind: 'pick', of: r => [r.type], label: t => INJECTION_TYPES[t as InjectionType] ?? t,
                    order: (a, b) => TYPE_ORDER.indexOf(a as InjectionType) - TYPE_ORDER.indexOf(b as InjectionType),
                },
            },
            ...placeColumns(data),
            kvColumn(r => (r.kv == null ? [] : [r.kv]), 'Nominal voltage of its substation'),
            {
                key: 'status', label: 'Status', tip: 'In service, disconnected, or connected but off voltage', noun: 'status', width: 92,
                sortValue: r => STANDING_ORDER.indexOf(standingOf(r)), largestFirst: true,
                filter: {
                    kind: 'pick', of: r => [standingOf(r)], label: s => STANDINGS[s as InjectionStanding] ?? s,
                    order: (a, b) => STANDING_ORDER.indexOf(a as InjectionStanding) - STANDING_ORDER.indexOf(b as InjectionStanding),
                },
            },
            ...compared(power('p_before', before, `|power| ${before}`)),
            power('p_after', alone ? 'Power (MW)' : names.after, alone ? '|power|' : `|power| ${names.after}`),
            ...compared(power('p_delta', 'Δ', '|Δ power|')),
            limit('target', 'Set point', 'set point', 'The active power it is asked for', 72),
            limit('p_min', 'Pmin', 'Pmin', 'The least it can produce', 60),
            limit('p_max', 'Pmax', 'Pmax', 'The most it can produce', 62),
            limit('p_share', '% Pmax', '% of Pmax', 'Its production, in % of the most it can produce', 66),
        ],
        choice: {
            key: FAMILY, label: 'Which injections', of: familyOf,
            options: [
                { value: 'production', label: 'Production', tip: 'Generators and batteries only' },
                { value: 'consumption', label: 'Consumption', tip: 'Loads only' },
                ...(exchanges ? [{ value: 'exchange', label: 'Exchanges', tip: 'Exchanges with the neighbours the grid leaves out only' }] : []),
            ],
        },
        options: [],
        // What changed the most first; a state on its own, the largest ones.
        defaultSort: { key: names.before == null ? 'p_after' : 'p_delta', dir: 'desc' },
        tieBreak: (a, b) => byAmplitude(a.p_delta, b.p_delta)
            || byAmplitude(a.p_after, b.p_after)
            || byAmplitude(a.p_max, b.p_max)
            || a.name.localeCompare(b.name),
        csv: [
            csv('id', r => r.id), csv('name', r => r.name), csv('kind', r => r.kind),
            csv('type', r => r.type), csv('type_estimated', r => String(r.type_estimated)),
            csv('voltage_level', r => r.vl), csv('voltage_level_name', r => r.vl_name), csv('kv', r => r.kv),
            csv('region', r => r.region), csv('country', r => r.country),
            ...compared(csv(`p_${names.csvBefore}_mw`, r => r.p_before)),
            csv(`p_${names.csvAfter}_mw`, r => r.p_after),
            ...compared(csv('p_delta_mw', r => r.p_delta)),
            csv('set_point_mw', r => r.target), csv('p_min_mw', r => r.p_min), csv('p_max_mw', r => r.p_max),
            csv('p_share_pct', r => r.p_share),
            ...(data.state === 'context' ? [csv('at_set_point', r => String(r.at_set_point))] : []),
            ...compared(csv(`status_${names.csvBefore}`, r => r.status_before)),
            csv(`status_${names.csvAfter}`, r => r.status_after),
        ],
    };
};
