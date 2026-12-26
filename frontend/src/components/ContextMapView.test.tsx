// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import ContextMapView from './ContextMapView';
import type { ContextMapState } from '../hooks/useContextMap';
import type {
    ContextMapConsignation, ContextMapData, ContextMapHighlight, ContextMapNetwork, ContextMapSite, ContextMapSites,
} from '../types';
import { contextFiliereColors } from '../styles/tokens';
import { SITE_RING_TINT, highlightPoints, pastelColor, renderScale } from '../utils/contextMapGeometry';
import { interactionLogger } from '../utils/interactionLogger';

/** France frame, two regions, one neighbour — a trimmed real payload. */
const payload = (): ContextMapData => ({
    mesh: 'region', home: 'FR', frame: 'geo', georef: 'op4grid_plan', flows_available: true,
    case_date: '2026-01-10T17:30:00+00:00', capture_id: 1,
    bounds: [-4.05, -52, 11.54, 11.1],
    basemap: [
        { iso: 'FR', name: 'France', active: true, rings: [[[-3, -48], [5, -50], [5, -43], [-3, -43]]] },
        { iso: 'ES', name: 'Spain', active: true, rings: [[[-6, -43], [2, -43], [2, -37], [-6, -37]]] },
    ],
    country_labels: [{ text: 'Spain', x: -1.2, y: -42.15 }],
    zones: [
        { id: 'LYON', label: 'Lyon', kind: 'region', country: 'FR', production: { nuclear: 3000, hydro: 2500 },
          production_total: 5500, consumption: 5000, net_export: 300, label_side: 'left', placed: true, x: 3.3, y: -45.8 },
        { id: 'PARIS', label: 'Paris region', kind: 'region', country: 'FR', production: { nuclear: 7700 },
          production_total: 7700, consumption: 16000, net_export: -500, label_side: 'left', placed: true, x: 1.6, y: -48.6 },
        { id: 'ES', label: 'Spain', kind: 'neighbor', country: 'ES', production: {}, production_total: 0,
          consumption: 0, net_export: 200, label_side: 'below', placed: true, x: 0.2, y: -41.7, badge: [0, -41.2] },
    ],
    flows: [
        { from: 'LYON', to: 'PARIS', mw: 1622, circuits: 10, kind: 'inter_zone', rad: 0.16, label: [2.4, -47.2] },
        { from: 'ES', to: 'LYON', mw: 200, circuits: 2, kind: 'border', rad: 0.12, label: [1.7, -43.7], direction: 'import' },
    ],
    totals: { production: 13200, consumption: 21000, net_export: -200 },
});

const state = (over: Partial<ContextMapState> = {}): ContextMapState => ({
    data: payload(), loading: false, error: null, highlights: [], located: null, locate: vi.fn(), ...over,
});

/** The map opens on the zones' overview: the units (nuclear plants, production sites) are asked for from the legend. */
const showUnits = () => { fireEvent.click(screen.getByTestId('context-map-filieres-select-all')); };

const contingency: ContextMapHighlight = {
    role: 'contingency',
    element: { id: 'L1', name: 'LINE ONE', kind: 'branch', zones: ['LYON', 'LYON'],
        points: [[3.0, -45.5], [3.4, -45.9]], zone_points: [[3.3, -45.8], [3.3, -45.8]] },
};
const overload: ContextMapHighlight = {
    role: 'overload', rho: 1.08,
    element: { id: 'L2', name: 'LINE TWO', kind: 'branch', zones: ['LYON', 'PARIS'],
        points: null, zone_points: [[3.3, -45.8], [1.6, -48.6]] },
};

describe('ContextMapView', () => {
    it('shows a loading / error / idle placeholder without a map', () => {
        const { rerender } = render(<ContextMapView state={state({ data: null, loading: true })} />);
        expect(screen.getByTestId('context-map-placeholder')).toHaveTextContent('Loading the situation map');
        rerender(<ContextMapView state={state({ data: null, error: 'down' })} />);
        expect(screen.getByTestId('context-map-placeholder')).toHaveTextContent('Context map unavailable: down');
        rerender(<ContextMapView state={state({ data: null })} />);
        expect(screen.getByTestId('context-map-placeholder')).toHaveTextContent('Load a study');
    });

    it('draws the basemap, pies, transfers and the neighbour badge', () => {
        render(<ContextMapView state={state()} />);
        expect(screen.getByTestId('context-map-basemap').querySelectorAll('path')).toHaveLength(2);
        // Two slices for Lyon, a full circle for Paris (single type).
        expect(screen.getByTestId('context-map-zone-LYON').querySelectorAll('path')).toHaveLength(2);
        expect(screen.getByTestId('context-map-zone-PARIS').querySelector('circle')).not.toBeNull();
        expect(screen.queryByTestId('context-map-zone-ES')).toBeNull();
        // Spain imports into France: an "Imports" badge, its own export negated.
        // (jest-dom folds the thin no-break space of formatMw into a space.)
        expect(screen.getByTestId('context-map-badge-ES')).toHaveTextContent('Imports');
        expect(screen.getByTestId('context-map-badge-ES')).toHaveTextContent('200 MW');
        // Around France the basemap names the neighbour: the badge does not.
        expect(screen.getByTestId('context-map-badge-ES')).not.toHaveTextContent('Spain');
        expect(screen.getByTestId('context-map-flow-labels')).toHaveTextContent(/1\s622 MW/);
    });

    it('names a country the grid leaves out on its badge', () => {
        // A rebuilt PyPSA-EUR hour: Great Britain only exchanges over HVDC.
        const base = payload();
        const data: ContextMapData = {
            ...base,
            zones: [...base.zones, { id: 'GB', label: 'United Kingdom', kind: 'neighbor', country: 'GB',
                production: {}, production_total: 0, consumption: 0, net_export: 1900,
                label_side: 'below', placed: true, x: -1.5, y: -52.5 }],
            flows: [...base.flows, { from: 'GB', to: 'PARIS', mw: 1900, circuits: 3, kind: 'border', rad: 0.12,
                label: [0.0, -50.5], direction: 'import' }],
        };
        render(<ContextMapView state={state({ data })} />);
        const badge = screen.getByTestId('context-map-badge-GB');
        expect(badge).toHaveTextContent('United Kingdom');
        expect(badge).toHaveTextContent(/Imports.*1\s900 MW/);
    });

    it('names the one country a map draws alone', () => {
        // A France-only grid rebuilt on a real hour: France and its exchanges.
        const data: ContextMapData = {
            ...payload(), mesh: 'country',
            zones: [
                { id: 'FR', label: 'France', kind: 'country', country: 'FR', production: { nuclear: 52760 },
                  production_total: 52760, consumption: 56000, net_export: -3240, label_side: 'below',
                  placed: true, x: 2.4, y: -46.6 },
                ...payload().zones.filter(z => z.kind === 'neighbor'),
            ],
        };
        render(<ContextMapView state={state({ data })} />);
        expect(screen.getByTestId('context-map-summary')).toHaveTextContent('Situation — France');
    });

    it('summarises the situation and lists only the generation types present', () => {
        render(<ContextMapView state={state()} />);
        const summary = screen.getByTestId('context-map-summary');
        expect(summary).toHaveTextContent('RTE regions');
        expect(summary).toHaveTextContent('2026-01-10 17:30');
        expect(summary).toHaveTextContent('Net imports: 200 MW');
        // The national mix: one bar, each share written on its segment.
        expect(screen.getByTestId('context-map-mix-nuclear')).toHaveTextContent('81 %');
        expect(screen.getByTestId('context-map-mix-hydro')).toHaveTextContent('19 %');
        expect(screen.getByTestId('context-map-mix-bar')).toHaveAttribute('aria-label', expect.stringContaining('Nuclear 81 %'));
        // The colour key lives in the bottom-left legend.
        const legend = screen.getByTestId('context-map-legend');
        expect(legend).toHaveTextContent('Nuclear');
        expect(legend).toHaveTextContent('Hydro');
        expect(legend).not.toHaveTextContent('Solar');
    });

    it('draws the nuclear units on their plant, by output level', () => {
        const data: ContextMapData = {
            ...payload(),
            nuclear: {
                plants: [{ id: 'Bugey', name: 'Bugey', x: 3.6, y: -45.8, r: 0.09, units: 2, running: 1,
                    production: 900, capacity: 1800 }],
                units: [
                    { id: 'U1', plant: 'Bugey', x: 3.6, y: -45.75, running: true, p: 900, pmax: 900, level: 1 },
                    { id: 'U2', plant: 'Bugey', x: 3.6, y: -45.85, running: false, p: 0, pmax: 900, level: 0 },
                ],
            },
        };
        render(<ContextMapView state={state({ data })} />);
        showUnits();
        expect(screen.getByTestId('context-map-unit-U1')).toHaveAttribute('fill', 'rgb(193, 41, 10)');
        expect(screen.getByTestId('context-map-unit-U2')).toHaveAttribute('fill', 'none');
        fireEvent.mouseEnter(screen.getByTestId('context-map-plant-Bugey'), { clientX: 5, clientY: 5 });
        const tip = screen.getByTestId('context-map-tooltip');
        expect(tip).toHaveTextContent('Bugey — nuclear');
        expect(tip).toHaveTextContent('1 of 2 units running');
        expect(tip).toHaveTextContent('U2stopped');
    });

    it('labels every transfer of a dense country map, on its visible arrow', () => {
        // 14 countries on a 4×4 grid (dense: > 12 pies), one strong transfer
        // and weak ones that a strength cut-off used to leave unlabelled.
        const zones = Array.from({ length: 14 }, (_, i) => ({
            id: `C${i}`, label: `Country ${i}`, kind: 'country' as const, country: `C${i}`,
            production: { other: 1000 }, production_total: 1000, consumption: 1000, net_export: 0,
            label_side: 'below', placed: true, x: (i % 4) * 4, y: -40 - Math.floor(i / 4) * 4,
        }));
        const flows = [[0, 1, 900], [1, 2, 5], [4, 5, 12], [8, 9, 3]].map(([a, b, mw]) => ({
            from: `C${a}`, to: `C${b}`, mw, circuits: 1, kind: 'inter_zone' as const, rad: 0.1,
            // The chord midpoint the payload gives; the drawing ignores it here.
            label: [0, 0] as [number, number],
        }));
        const data: ContextMapData = {
            ...payload(), mesh: 'country', home: null, bounds: [-2, -56, 16, 18], basemap: [], country_labels: [],
            zones, flows, totals: { production: 14000, consumption: 14000, net_export: null },
        };
        render(<ContextMapView state={state({ data })} />);
        const labels = [...screen.getByTestId('context-map-flow-labels').querySelectorAll('text')];
        expect(labels.map(t => t.textContent)).toEqual(['900 MW', '5 MW', '12 MW', '3 MW']);
        // Between C0 (x = 0) and C1 (x = 4): not at the payload's (0, 0).
        const x = Number(labels[0].getAttribute('x'));
        expect(x).toBeGreaterThan(0);
        expect(x).toBeLessThan(Number(labels[1].getAttribute('x')));
    });

    it('names the units of a matched plant and flags its output as estimated', () => {
        const data: ContextMapData = {
            ...payload(),
            nuclear: {
                plants: [{ id: 'Gravelines', name: 'Gravelines', x: 2.1, y: -51.0, r: 0.1, units: 2, running: 2,
                    production: 360, capacity: 1902, matched: true }],
                units: [
                    { id: 'G_relation_1-400#1', name: 'Gravelines 1', plant: 'Gravelines', x: 2.1, y: -50.98,
                        running: true, p: 180, pmax: 951, level: 0.19 },
                    { id: 'G_relation_1-400#2', name: 'Gravelines 2', plant: 'Gravelines', x: 2.1, y: -51.02,
                        running: true, p: 180, pmax: 951, level: 0.19 },
                ],
            },
        };
        render(<ContextMapView state={state({ data })} />);
        showUnits();
        fireEvent.mouseEnter(screen.getByTestId('context-map-plant-Gravelines'), { clientX: 5, clientY: 5 });
        const tip = screen.getByTestId('context-map-tooltip');
        expect(tip).toHaveTextContent('Estimated output');
        expect(tip).toHaveTextContent(/1\s902 MW/);
        expect(tip).toHaveTextContent('Gravelines 2');
        expect(tip).not.toHaveTextContent('G_relation');
    });

    describe('production sites', () => {
        const site = (over: Partial<ContextMapSite> = {}): ContextMapSite => ({
            id: 'H.FAL|wind', name: 'H.FAL', filiere: 'wind', x: 1.2, y: -49.9, r: 0.09, units: 2, running: 1,
            production: 40, capacity: 497, capacity_source: 'pmax', ...over,
        });
        const sitesOf = (plants: ContextMapSite[], over: Partial<ContextMapSites> = {}): ContextMapSites => ({
            min_mw: 200, total: plants.length, capture_id: 1, plants,
            units: plants.flatMap(p => [
                { id: `${p.id}#1`, name: `${p.name} 1`, plant: p.id, x: p.x, y: p.y - 0.03, running: true, p: 40, pmax: 248, level: 0.16 },
                { id: `${p.id}#2`, plant: p.id, x: p.x, y: p.y + 0.03, running: false, p: 0, pmax: 249, level: 0 },
            ]),
            ...over,
        });

        it('are rings in the colour of their type, around their unit dots', () => {
            const sites = sitesOf([site(), site({ id: 'CORD5|gas', name: 'CORD5', filiere: 'gas', x: -1.3, y: -47.4 })]);
            render(<ContextMapView state={state({ sites })} />);
            showUnits();
            const wind = screen.getByTestId('context-map-site-H.FAL|wind');
            expect(wind).toHaveAttribute('data-filiere', 'wind');
            // A soft casing under the ring, a pastel of the type's colour.
            const [casing, ring] = [...wind.querySelectorAll('circle')];
            expect(ring).toHaveAttribute('stroke', pastelColor(contextFiliereColors.wind, SITE_RING_TINT));
            expect(casing).not.toHaveAttribute('stroke', pastelColor(contextFiliereColors.wind, SITE_RING_TINT));
            expect(screen.getByTestId('context-map-site-CORD5|gas').querySelectorAll('circle')[1])
                .toHaveAttribute('stroke', pastelColor(contextFiliereColors.gas, SITE_RING_TINT));
            // The dots are filled by level, hollow when stopped — the nuclear ramp, whatever the type.
            expect(screen.getByTestId('context-map-site-unit-H.FAL|wind#1')).toHaveAttribute('fill', expect.stringMatching(/^rgb\(/));
            expect(screen.getByTestId('context-map-site-unit-H.FAL|wind#2')).toHaveAttribute('fill', 'none');
        });

        it('draw the nuclear plants in their type\'s colour too', () => {
            const data: ContextMapData = {
                ...payload(),
                nuclear: {
                    plants: [{ id: 'Bugey', name: 'Bugey', x: 3.6, y: -45.8, r: 0.09, units: 1, running: 1, production: 900, capacity: 900 }],
                    units: [{ id: 'U1', plant: 'Bugey', x: 3.6, y: -45.8, running: true, p: 900, pmax: 900, level: 1 }],
                },
            };
            render(<ContextMapView state={state({ data })} />);
            showUnits();
            const ring = screen.getByTestId('context-map-plant-Bugey').querySelectorAll('circle')[1];
            expect(ring).toHaveAttribute('stroke', pastelColor(contextFiliereColors.nuclear, SITE_RING_TINT));
        });

        it('draw their outline fine and pastel, so that the dots\' fill is what stands out', () => {
            render(<ContextMapView state={state({ sites: sitesOf([site()]) })} />);
            showUnits();
            const [casing, ring] = [...screen.getByTestId('context-map-site-H.FAL|wind').querySelectorAll('circle')];
            // The type's colour lightened toward white — wind's cyan, paler — not the pies' own.
            expect(ring.getAttribute('stroke')).not.toBe(contextFiliereColors.wind);
            expect(ring.getAttribute('stroke')).toMatch(/^rgb\(/);
            // A line finer than half a dot's radius, over a translucent casing a little wider.
            const dot = Number(screen.getByTestId('context-map-site-unit-H.FAL|wind#1').getAttribute('r'));
            const [ringWidth, casingWidth] = [ring, casing].map(c => Number(c.getAttribute('stroke-width')));
            expect(ringWidth).toBeLessThan(dot / 2);
            expect(casingWidth).toBeGreaterThan(ringWidth);
            expect(casingWidth).toBeLessThan(ringWidth * 3);
            expect(Number(casing.getAttribute('stroke-opacity'))).toBeLessThanOrEqual(0.5);
        });

        it('tell their type, output, capacity and where the capacity comes from', () => {
            const sites = sitesOf([
                site(),
                site({ id: 'PH|gas', name: 'PH', filiere: 'gas', capacity: 450, production: 450, units: 1, running: 1, capacity_source: 'output' }),
                site({ id: 'POTEAU|wind', name: 'POTEAU (LE)', capacity: 350, capacity_source: 'database', matched: true }),
            ]);
            render(<ContextMapView state={state({ sites })} />);
            showUnits();
            fireEvent.mouseEnter(screen.getByTestId('context-map-site-H.FAL|wind'), { clientX: 5, clientY: 5 });
            let tip = screen.getByTestId('context-map-tooltip');
            expect(tip).toHaveTextContent('H.FAL — wind');
            expect(tip).toHaveTextContent('1 of 2 units running');
            expect(tip).toHaveTextContent(/Output: 40 MW of 497 MW · 8 %/);
            expect(tip).toHaveTextContent('sum of its units’ Pmax');
            expect(tip).toHaveTextContent('H.FAL 1');
            expect(tip).toHaveTextContent('H.FAL|wind#2stopped');  // a unit without a name reads by its id
            // Pmax missing: what the unit produces is only a floor.
            fireEvent.mouseEnter(screen.getByTestId('context-map-site-PH|gas'), { clientX: 5, clientY: 5 });
            tip = screen.getByTestId('context-map-tooltip');
            // … and so is the load, a ceiling.
            expect(tip).toHaveTextContent(/of ≥ 450 MW · ≤ 100 %/);
            expect(tip).toHaveTextContent('Pmax not given');
            // Matched from the plant database: both capacity and output are its.
            fireEvent.mouseEnter(screen.getByTestId('context-map-site-POTEAU|wind'), { clientX: 5, clientY: 5 });
            tip = screen.getByTestId('context-map-tooltip');
            expect(tip).toHaveTextContent('Estimated output');
            expect(tip).toHaveTextContent('plant database');
        });

        it('do not repeat a lone unit under the site', () => {
            const lone = site({ id: 'POTEAU|wind', name: 'POTEAU (LE)', units: 1, running: 1, capacity_source: 'database', matched: true });
            const sites = sitesOf([lone], {
                units: [{ id: 'G_way_1-225#wind', plant: 'POTEAU|wind', x: 1.2, y: -49.9, running: true, p: 81, pmax: 242, level: 0.33 }],
            });
            render(<ContextMapView state={state({ sites })} />);
            showUnits();
            fireEvent.mouseEnter(screen.getByTestId('context-map-site-POTEAU|wind'), { clientX: 5, clientY: 5 });
            const tip = screen.getByTestId('context-map-tooltip');
            expect(tip).toHaveTextContent('POTEAU (LE) — wind');
            expect(tip).not.toHaveTextContent('G_way_1-225');
        });

        it('list a few units of a site and count the rest', () => {
            const many = site({ id: 'CONST|solar', name: 'CONST', filiere: 'solar', units: 9, running: 0, production: 0 });
            const sites = sitesOf([many], {
                units: Array.from({ length: 9 }, (_, i) => ({
                    id: `C${i}`, plant: 'CONST|solar', x: 1.2, y: -49.9, running: false, p: 0, pmax: 25, level: 0,
                })),
            });
            render(<ContextMapView state={state({ sites })} />);
            showUnits();
            fireEvent.mouseEnter(screen.getByTestId('context-map-site-CONST|solar'), { clientX: 5, clientY: 5 });
            const tip = screen.getByTestId('context-map-tooltip');
            expect(tip).toHaveTextContent('C5stopped');
            expect(tip).not.toHaveTextContent('C6');
            expect(tip).toHaveTextContent('… and 3 more');
        });

        it('say in the legend only when the drawing is bounded: how many of how many', () => {
            const { rerender } = render(<ContextMapView state={state({ sites: sitesOf([site(), site({ id: 'b|wind' })]) })} />);
            showUnits();
            expect(screen.queryByTestId('context-map-sites-capped')).toBeNull();
            rerender(<ContextMapView state={state({ sites: sitesOf([site()], { total: 3500, min_mw: 20 }) })} />);
            expect(screen.getByTestId('context-map-sites-capped')).toHaveTextContent('Largest 1 of 3500 sites ≥ 20 MW');
        });

        it('are written smaller on a dense map, like the pies, and the largest lies over the small', () => {
            const sites = sitesOf([site({ id: 'big|wind', capacity: 900 }), site({ id: 'small|wind', capacity: 210 })]);
            const dotRadius = (data: ContextMapData) => {
                const { unmount } = render(<ContextMapView state={state({ data, sites })} />);
                showUnits();
                const r = Number(screen.getByTestId('context-map-site-unit-big|wind#1').getAttribute('r'));
                const order = [...screen.getByTestId('context-map-sites').children].map(c => c.getAttribute('data-testid'));
                unmount();
                return { r, order };
            };
            const sparse = dotRadius(payload());
            // 13 more pies: more than a dozen is a dense map.
            const base = payload();
            const crowd = Array.from({ length: 13 }, (_, i) => ({
                id: `C${i}`, label: `C${i}`, kind: 'country' as const, country: `C${i}`, production: { other: 100 },
                production_total: 100, consumption: 0, net_export: 0, label_side: 'below' as const, placed: true, x: i, y: -40,
            }));
            const dense = dotRadius({ ...base, mesh: 'country', zones: [...base.zones, ...crowd] });
            expect(dense.r / sparse.r).toBeCloseTo(0.6, 2);
            // Ascending capacity: the 900 MW site is drawn last, on top.
            expect(sparse.order.slice(0, 2)).toEqual(['context-map-site-small|wind', 'context-map-site-big|wind']);
        });

        it('add their type to the colour key when it has no slice on the pies (all idle)', () => {
            // Lyon and Paris produce nuclear and hydro only: a storage site (pumping, idle) is a ring with no slice.
            const sites = sitesOf([site({ id: 'VAUJA|storage', name: 'VAUJA', filiere: 'storage', production: 0, running: 0 })]);
            const { rerender } = render(<ContextMapView state={state({ sites })} />);
            const legend = screen.getByTestId('context-map-legend');
            expect(legend).toHaveTextContent('Storage (pumping)');
            expect(legend).not.toHaveTextContent('Solar');
            // A nuclear plant standing idle (no nuclear slice) is named too.
            const idle: ContextMapData = {
                ...payload(), zones: payload().zones.map(z => ({ ...z, production: { hydro: z.production_total } })),
                nuclear: {
                    plants: [{ id: 'Bugey', name: 'Bugey', x: 3.6, y: -45.8, r: 0.09, units: 1, running: 0, production: 0, capacity: 900 }],
                    units: [{ id: 'U1', plant: 'Bugey', x: 3.6, y: -45.8, running: false, p: 0, pmax: 900, level: 0 }],
                },
            };
            rerender(<ContextMapView state={state({ data: idle })} />);
            expect(screen.getByTestId('context-map-legend')).toHaveTextContent('Nuclear');
        });

        it('leave the legend alone until they are read', () => {
            render(<ContextMapView state={state()} />);
            expect(screen.queryByTestId('context-map-sites')).toBeNull();
            // Nothing to filter, no dot to read the fill of.
            expect(screen.queryByTestId('context-map-filieres-select-all')).toBeNull();
            expect(screen.queryByTestId('context-map-level-key')).toBeNull();
            expect(screen.getByTestId('context-map-legend')).toHaveTextContent('Hydro');
        });
    });

    describe('the legend\'s colour key shows the units by type, and its slider by load', () => {
        // Lyon and Paris produce nuclear and hydro: nuclear has plants on the map, hydro has no site —
        // and wind and gas have sites but no slice on the pies. Wind is 8 % loaded (40 of 497 MW), gas 80 %
        // (400 of 500 MW), the plant 100 % (900 of 900 MW).
        const wind: ContextMapSite = {
            id: 'H.FAL|wind', name: 'H.FAL', filiere: 'wind', x: 1.2, y: -49.9, r: 0.09, units: 1, running: 1,
            production: 40, capacity: 497, capacity_source: 'pmax',
        };
        const gas: ContextMapSite = {
            ...wind, id: 'CORD5|gas', name: 'CORD5', filiere: 'gas', x: -1.3, y: -47.4, production: 400, capacity: 500,
        };
        const sites: ContextMapSites = {
            min_mw: 200, total: 2, capture_id: 1, plants: [wind, gas],
            units: [wind, gas].map(p => ({ id: `${p.id}#1`, plant: p.id, x: p.x, y: p.y, running: true, p: 40, pmax: 248, level: 0.16 })),
        };
        const withUnits = (): ContextMapState => state({
            sites,
            data: {
                ...payload(),
                nuclear: {
                    plants: [{ id: 'Bugey', name: 'Bugey', x: 3.6, y: -45.8, r: 0.09, units: 1, running: 1, production: 900, capacity: 900 }],
                    units: [{ id: 'U1', plant: 'Bugey', x: 3.6, y: -45.8, running: true, p: 900, pmax: 900, level: 1 }],
                },
            },
        });
        const row = (type: string) => screen.getByTestId(`context-map-filiere-${type}`);
        // A click is told from a double-click by waiting a window: the first press acts once it has passed.
        const settle = () => act(() => { vi.advanceTimersByTime(300); });
        const click = (type: string) => { fireEvent.click(row(type)); settle(); };
        const doubleClick = (type: string) => { fireEvent.click(row(type)); fireEvent.click(row(type)); };
        const slide = (pct: number) => {
            fireEvent.change(screen.getByTestId('context-map-min-load'), { target: { value: String(pct) } });
        };
        const drawn = () => ({
            nuclear: screen.queryByTestId('context-map-plant-Bugey') !== null,
            wind: screen.queryByTestId('context-map-site-H.FAL|wind') !== null,
            gas: screen.queryByTestId('context-map-site-CORD5|gas') !== null,
        });
        const chip = (type: string) => row(type).firstElementChild as HTMLElement;

        beforeEach(() => { vi.useFakeTimers(); });

        it('opens on the overview: the pies, and no unit until a type is asked for', () => {
            render(<ContextMapView state={withUnits()} />);
            expect(drawn()).toEqual({ nuclear: false, wind: false, gas: false });
            expect(screen.queryByTestId('context-map-nuclear')).toBeNull();
            expect(screen.queryByTestId('context-map-sites')).toBeNull();
            // The zones' mix is what the map opens on.
            expect(screen.getByTestId('context-map-zone-LYON').querySelectorAll('path')).toHaveLength(2);
            // No dot to read the fill of, nothing to slide: that comes with the units.
            expect(screen.queryByTestId('context-map-level-key')).toBeNull();
        });

        it('makes a toggle of every type that has units on the map, and a plain row of the others', () => {
            render(<ContextMapView state={withUnits()} />);
            for (const type of ['nuclear', 'wind', 'gas']) expect(row(type)).toHaveAttribute('aria-pressed', 'false');
            // Hydro is on the pies only: it keeps its row in the key, with nothing to show.
            expect(screen.queryByTestId('context-map-filiere-hydro')).toBeNull();
            expect(screen.getByTestId('context-map-legend')).toHaveTextContent('Hydro');
        });

        it('says how to show the sites, until a type is shown', () => {
            render(<ContextMapView state={withUnits()} />);
            expect(screen.getByTestId('context-map-filieres-hint')).toHaveTextContent('Click a type to show its sites');
            click('wind');
            expect(screen.queryByTestId('context-map-filieres-hint')).toBeNull();
            click('wind');
            expect(screen.getByTestId('context-map-filieres-hint')).toBeInTheDocument();
        });

        it('shows the units of a type on a click, once the double-click window has passed, and hides them on the next', () => {
            render(<ContextMapView state={withUnits()} />);
            expect(chip('wind').style.background).toBe('transparent');   // hollow: not shown
            fireEvent.click(row('wind'));
            expect(drawn().wind).toBe(false);   // the window is still open: it may be a double-click
            settle();
            expect(drawn()).toEqual({ nuclear: false, wind: true, gas: false });
            expect(screen.getByTestId('context-map-site-unit-H.FAL|wind#1')).toBeInTheDocument();
            expect(row('wind')).toHaveAttribute('aria-pressed', 'true');
            expect(chip('wind').style.background).not.toBe('transparent');   // filled
            click('wind');
            expect(drawn()).toEqual({ nuclear: false, wind: false, gas: false });
            expect(screen.queryByTestId('context-map-site-unit-H.FAL|wind#1')).toBeNull();
            expect(row('wind')).toHaveAttribute('aria-pressed', 'false');
            // The row stays: it is the way back, and the pies' key.
            expect(screen.getByTestId('context-map-legend')).toHaveTextContent('Wind');
        });

        it('shows the nuclear plants from the Nuclear row', () => {
            render(<ContextMapView state={withUnits()} />);
            click('nuclear');
            expect(screen.getByTestId('context-map-nuclear')).toBeInTheDocument();
            expect(drawn()).toEqual({ nuclear: true, wind: false, gas: false });
        });

        it('shows only the type double-clicked, and brings every type back when it already is alone', () => {
            render(<ContextMapView state={withUnits()} />);
            doubleClick('wind');
            expect(drawn()).toEqual({ nuclear: false, wind: true, gas: false });
            settle();   // the click the first press had deferred never runs
            expect(drawn()).toEqual({ nuclear: false, wind: true, gas: false });
            expect(row('wind')).toHaveAttribute('aria-pressed', 'true');
            expect(row('gas')).toHaveAttribute('aria-pressed', 'false');
            doubleClick('wind');
            expect(drawn()).toEqual({ nuclear: true, wind: true, gas: true });
            // A double-click on a type that is out shows it alone.
            click('wind');
            doubleClick('wind');
            expect(drawn()).toEqual({ nuclear: false, wind: true, gas: false });
        });

        it('selects all the types, or none: back to the overview', () => {
            render(<ContextMapView state={withUnits()} />);
            fireEvent.click(screen.getByTestId('context-map-filieres-select-all'));
            expect(drawn()).toEqual({ nuclear: true, wind: true, gas: true });
            for (const type of ['nuclear', 'wind', 'gas']) expect(row(type)).toHaveAttribute('aria-pressed', 'true');
            fireEvent.click(screen.getByTestId('context-map-filieres-unselect-all'));
            expect(drawn()).toEqual({ nuclear: false, wind: false, gas: false });
            // The pies are the zones' mix: they stay.
            expect(screen.getByTestId('context-map-zone-LYON').querySelectorAll('path')).toHaveLength(2);
            click('gas');
            expect(drawn()).toEqual({ nuclear: false, wind: false, gas: true });
        });

        it('keeps out a type that turns up after the first look, until it is asked for', () => {
            const onlyWind: ContextMapSites = { ...sites, total: 1, plants: [wind], units: sites.units.slice(0, 1) };
            const { rerender } = render(<ContextMapView state={state({ sites: onlyWind })} />);
            showUnits();
            expect(drawn()).toEqual({ nuclear: false, wind: true, gas: false });
            // Another threshold brings a gas site in: it is a row to click, not a dot on the map.
            rerender(<ContextMapView state={state({ sites })} />);
            expect(drawn()).toEqual({ nuclear: false, wind: true, gas: false });
            expect(row('gas')).toHaveAttribute('aria-pressed', 'false');
        });

        it('draws every unit of a map whose generation types are not given: it has no row to click', () => {
            const production = (z: { production_total: number }) => (z.production_total ? { other: z.production_total } : {});
            const data: ContextMapData = { ...payload(), zones: payload().zones.map(z => ({ ...z, production: production(z) })) };
            render(<ContextMapView state={state({ data, sites })} />);
            expect(screen.getByTestId('context-map-legend')).toHaveTextContent('Production (type not given)');
            expect(screen.queryByTestId('context-map-filieres-select-all')).toBeNull();
            expect(screen.queryByTestId('context-map-filiere-wind')).toBeNull();
            expect(screen.queryByTestId('context-map-filieres-hint')).toBeNull();
            // Nothing to unlock them with, so they are all there — and the slider still applies.
            expect(drawn()).toEqual({ nuclear: false, wind: true, gas: true });
            slide(50);
            expect(drawn()).toEqual({ nuclear: false, wind: false, gas: true });
        });

        it('keeps one reference to the dots\' fill — output over Pmax — in place of the layers\' own boxes', () => {
            render(<ContextMapView state={withUnits()} />);
            click('wind');
            const legend = screen.getByTestId('context-map-legend');
            expect(screen.getAllByTestId('context-map-level-key')).toHaveLength(1);
            expect(screen.getByTestId('context-map-level-key')).toHaveTextContent('output / Pmax');
            expect(screen.getByTestId('context-map-level-key')).toHaveTextContent('stopped');
            // The only boxes left are the network layers' (400 kV, 225 kV — this map has no consignations).
            expect(legend.querySelectorAll('input[type="checkbox"]')).toHaveLength(2);
            expect(legend).not.toHaveTextContent('Nuclear units');
            expect(legend).not.toHaveTextContent('Production sites');
            // It goes with the units: back to the overview, nothing to read.
            fireEvent.click(screen.getByTestId('context-map-filieres-unselect-all'));
            expect(screen.queryByTestId('context-map-level-key')).toBeNull();
        });

        it('says in a row\'s tooltip what it shows and the gestures', () => {
            render(<ContextMapView state={withUnits()} />);
            expect(row('wind')).toHaveAttribute('title', expect.stringContaining('Wind — 1 site ≥ 200 MW'));
            expect(row('wind')).toHaveAttribute('title', expect.stringContaining('Click to show, double-click to show only wind'));
            expect(row('nuclear')).toHaveAttribute('title', expect.stringContaining('Nuclear — 1 plant.'));
            click('wind');
            expect(row('wind')).toHaveAttribute('title', expect.stringContaining('Click to hide'));
            // Alone among the types, a double-click brings the others back.
            doubleClick('gas');
            expect(row('gas')).toHaveAttribute('title', expect.stringContaining('double-click to show all'));
        });

        describe('the load slider', () => {
            const open = () => {
                render(<ContextMapView state={withUnits()} />);
                fireEvent.click(screen.getByTestId('context-map-filieres-select-all'));
            };

            it('sits on the ramp once units are drawn, at 0, and counts the sites drawn of those shown', () => {
                open();
                const slider = screen.getByTestId('context-map-min-load');
                expect(slider).toHaveAttribute('type', 'range');
                expect(slider).toHaveValue('0');
                expect(slider).toHaveAttribute('min', '0');
                expect(slider).toHaveAttribute('max', '100');
                expect(screen.getByTestId('context-map-min-load-value')).toHaveTextContent('Load ≥ 0 %');
                expect(screen.getByTestId('context-map-sites-count')).toHaveTextContent('3 of 3 sites');
            });

            it('draws only the sites loaded at least its value — nuclear plants too — and their dots', () => {
                open();
                slide(50);
                expect(drawn()).toEqual({ nuclear: true, wind: false, gas: true });
                expect(screen.getByTestId('context-map-min-load-value')).toHaveTextContent('Load ≥ 50 %');
                expect(screen.getByTestId('context-map-sites-count')).toHaveTextContent('2 of 3 sites');
                expect(screen.queryByTestId('context-map-site-unit-H.FAL|wind#1')).toBeNull();
                expect(screen.getByTestId('context-map-site-unit-CORD5|gas#1')).toBeInTheDocument();
                slide(90);
                expect(drawn()).toEqual({ nuclear: true, wind: false, gas: false });
                slide(100);
                expect(drawn().nuclear).toBe(true);   // at 100 % of its capacity
                slide(0);
                expect(drawn()).toEqual({ nuclear: true, wind: true, gas: true });
            });

            it('counts the sites of the types shown, not all of them', () => {
                render(<ContextMapView state={withUnits()} />);
                click('gas');
                expect(screen.getByTestId('context-map-sites-count')).toHaveTextContent('1 of 1 site');
                slide(90);
                expect(screen.getByTestId('context-map-sites-count')).toHaveTextContent('0 of 1 site');
                expect(drawn()).toEqual({ nuclear: false, wind: false, gas: false });
            });

            it('keeps its value while the units are put away and shown again', () => {
                open();
                slide(50);
                fireEvent.click(screen.getByTestId('context-map-filieres-unselect-all'));
                expect(screen.queryByTestId('context-map-min-load')).toBeNull();
                click('wind');
                click('gas');
                expect(screen.getByTestId('context-map-min-load')).toHaveValue('50');
                expect(drawn()).toEqual({ nuclear: false, wind: false, gas: true });   // wind is 8 % loaded
            });

            it('is the ramp itself: the loads it leaves out are greyed, up to its thumb', () => {
                open();
                const slider = () => screen.getByTestId('context-map-min-load');
                // Nothing left out at 0: the ramp alone.
                expect(slider().style.background.match(/linear-gradient/g)).toHaveLength(1);
                expect(slider().style.background).not.toContain('var(--cut)');
                slide(50);
                // A grey over the loads under the value, up to the thumb (the stylesheet puts `--cut` at its middle), then the ramp.
                expect(slider().style.background.match(/linear-gradient/g)).toHaveLength(2);
                expect(slider().style.background).toMatch(/^linear-gradient\(to right, var\(--color-border-subtle\) var\(--cut\), transparent var\(--cut\)\)/);
                expect(slider().style.getPropertyValue('--min-load')).toBe('0.5');
            });

            it('tells its value to assistive technology, and what it is the share of', () => {
                open();
                slide(35);
                const slider = screen.getByTestId('context-map-min-load');
                expect(slider).toHaveAttribute('aria-valuetext', '35 %');
                expect(slider).toHaveAttribute('aria-label', expect.stringContaining('capacity'));
                expect(screen.getByTestId('context-map-level-key')).toHaveAttribute('title', expect.stringContaining('capacity'));
            });

            it('tells the load of a site on its hover card', () => {
                open();
                fireEvent.mouseEnter(screen.getByTestId('context-map-site-CORD5|gas'), { clientX: 5, clientY: 5 });
                expect(screen.getByTestId('context-map-tooltip')).toHaveTextContent(/Output: 400 MW of 500 MW · 80 %/);
                fireEvent.mouseEnter(screen.getByTestId('context-map-plant-Bugey'), { clientX: 5, clientY: 5 });
                expect(screen.getByTestId('context-map-tooltip')).toHaveTextContent(/of 900 MW · 100 %/);
            });
        });

        it('logs each gesture with the types it leaves shown and the least load — the slider once it pauses', () => {
            const record = vi.spyOn(interactionLogger, 'record');
            const logged = () => record.mock.calls.filter(([type]) => type === 'context_filter_changed').map(([, details]) => details);
            render(<ContextMapView state={withUnits()} />);
            click('wind');
            doubleClick('gas');
            fireEvent.click(screen.getByTestId('context-map-filieres-select-all'));
            // A drag is one entry: the value it comes to rest on.
            slide(30);
            slide(45);
            slide(50);
            expect(logged()).toHaveLength(3);
            act(() => { vi.advanceTimersByTime(500); });
            fireEvent.click(screen.getByTestId('context-map-filieres-unselect-all'));
            expect(logged()).toEqual([
                { kind: 'toggle', filiere: 'wind', shown: ['wind'], min_load: 0 },
                { kind: 'solo', filiere: 'gas', shown: ['gas'], min_load: 0 },
                { kind: 'select_all', filiere: undefined, shown: ['nuclear', 'gas', 'wind'], min_load: 0 },
                { kind: 'min_load', filiere: undefined, shown: ['nuclear', 'gas', 'wind'], min_load: 50 },
                { kind: 'unselect_all', filiere: undefined, shown: [], min_load: 50 },
            ]);
            record.mockRestore();
        });
    });

    it('credits the plant database a typeless network was matched with', () => {
        const source = { name: 'powerplantmatching', url: 'https://github.com/PyPSA/powerplantmatching', licence: 'CC BY 4.0' };
        render(<ContextMapView state={state({ data: { ...payload(), plant_source: source } })} />);
        const credit = screen.getByTestId('context-map-plant-source');
        expect(credit).toHaveTextContent('powerplantmatching (CC BY 4.0)');
        expect(credit.querySelector('a')).toHaveAttribute('href', source.url);
        // Without a matching, no credit line.
        render(<ContextMapView state={state()} />);
        expect(screen.getAllByTestId('context-map-plant-source')).toHaveLength(1);
    });

    const realHour = (sources: { name: string; url: string; licence: string | null }[], dispatch = 'opf') =>
        ({ at_utc: '2025-01-14T08:00Z', dispatch, sources });
    const cc = 'CC BY 4.0';
    const openInfo = () => fireEvent.mouseEnter(screen.getByTestId('context-map-situation-info-wrap'));

    afterEach(() => { vi.useRealTimers(); });

    it('names the dispatch of a real hour and credits its data in the info bubble', () => {
        const situation = realHour([
            { name: 'Energy-Charts (Fraunhofer ISE)', url: 'https://www.energy-charts.info', licence: cc },
            { name: 'powerplantmatching', url: 'https://github.com/PyPSA/powerplantmatching', licence: cc },
        ]);
        render(<ContextMapView state={state({ data: { ...payload(), situation } })} />);
        // The credit no longer sits in the card: it waits behind the bubble.
        expect(screen.queryByTestId('context-map-situation')).toBeNull();
        expect(screen.getByTestId('context-map-summary')).not.toHaveTextContent('Real hour');
        openInfo();
        const credit = screen.getByTestId('context-map-situation');
        expect(screen.getByTestId('context-map-situation-popover')).toContainElement(credit);
        expect(credit).toHaveTextContent('Real hour, optimal dispatch (PyPSA)');
        expect(credit).toHaveTextContent('Energy-Charts (Fraunhofer ISE), powerplantmatching (CC BY 4.0)');
        expect(credit.querySelectorAll('a')).toHaveLength(2);
    });

    it('puts the info bubble beside the situation name, only for a real hour', () => {
        const situation = realHour([{ name: 'Energy-Charts (Fraunhofer ISE)', url: 'https://www.energy-charts.info', licence: cc }]);
        const { unmount } = render(<ContextMapView state={state({ data: { ...payload(), situation } })} />);
        const title = screen.getByText(/^Situation — /);
        expect(title).toContainElement(screen.getByTestId('context-map-situation-info'));
        unmount();
        // A situation file says nothing when absent: no bubble, nothing to open.
        render(<ContextMapView state={state()} />);
        expect(screen.queryByTestId('context-map-situation-info')).toBeNull();
    });

    it('shows the info bubble on hover only, and never keeps it up afterwards', () => {
        vi.useFakeTimers();
        const situation = realHour([{ name: 'Energy-Charts (Fraunhofer ISE)', url: 'https://www.energy-charts.info', licence: cc }]);
        render(<ContextMapView state={state({ data: { ...payload(), situation } })} />);
        const wrap = screen.getByTestId('context-map-situation-info-wrap');
        const bubble = screen.getByTestId('context-map-situation-info');
        const popover = () => screen.queryByTestId('context-map-situation-popover');

        expect(popover()).toBeNull();
        fireEvent.mouseEnter(wrap);
        expect(popover()).not.toBeNull();
        expect(bubble).toHaveAttribute('aria-expanded', 'true');
        fireEvent.mouseLeave(wrap);
        act(() => { vi.advanceTimersByTime(300); });
        expect(popover()).toBeNull();

        // A click does not pin it: the pointer is on the bubble, the popover is up, and it still goes
        // away once the pointer leaves.
        fireEvent.mouseEnter(wrap);
        fireEvent.click(bubble);
        fireEvent.mouseLeave(wrap);
        act(() => { vi.advanceTimersByTime(300); });
        expect(popover()).toBeNull();
        expect(bubble).toHaveAttribute('aria-expanded', 'false');
    });

    it('stays up while the pointer travels from the bubble into the popover', () => {
        vi.useFakeTimers();
        const situation = realHour([{ name: 'Energy-Charts (Fraunhofer ISE)', url: 'https://www.energy-charts.info', licence: cc }]);
        render(<ContextMapView state={state({ data: { ...payload(), situation } })} />);
        const wrap = screen.getByTestId('context-map-situation-info-wrap');
        fireEvent.mouseEnter(wrap);
        fireEvent.mouseLeave(wrap);
        act(() => { vi.advanceTimersByTime(50); });
        fireEvent.mouseEnter(wrap);
        act(() => { vi.advanceTimersByTime(500); });
        expect(screen.queryByTestId('context-map-situation-popover')).not.toBeNull();
    });

    it('puts each licence after the sources it covers', () => {
        const situation = realHour([
            { name: 'Energy-Charts (Fraunhofer ISE)', url: 'https://www.energy-charts.info', licence: cc },
            // The unit outputs' source states no licence: none is claimed for it.
            { name: 'ENTSO-E Transparency Platform', url: 'https://transparency.entsoe.eu', licence: null },
            { name: 'powerplantmatching', url: 'https://github.com/PyPSA/powerplantmatching', licence: cc },
        ], 'observed');
        render(<ContextMapView state={state({ data: { ...payload(), situation } })} />);
        openInfo();
        expect(screen.getByTestId('context-map-situation')).toHaveTextContent(
            'Energy-Charts (Fraunhofer ISE), powerplantmatching (CC BY 4.0); ENTSO-E Transparency Platform');
    });

    it('shows the date and hour in their own big tile above the figures', () => {
        render(<ContextMapView state={state()} />);
        const clock = screen.getByTestId('context-map-date');
        expect(clock).toHaveTextContent('2026-01-10 17:30');
        expect(clock.querySelector('time')).toHaveAttribute('datetime', '2026-01-10T17:30:00+00:00');
        // A tile of its own, ahead of production / consumption / exports in the card.
        const summary = screen.getByTestId('context-map-summary');
        expect(clock.parentElement).toBe(summary);
        expect(clock.compareDocumentPosition(screen.getByText('Production:')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(clock).not.toHaveTextContent('Production');
    });

    it('draws no date tile for a network without a case date', () => {
        render(<ContextMapView state={state({ data: { ...payload(), case_date: null } })} />);
        expect(screen.queryByTestId('context-map-date')).toBeNull();
    });

    it('says so instead of a one-colour mix bar when no generator is typed', () => {
        // The Game Mode pan-European grid: every generator energySource OTHER.
        const base = payload();
        const data: ContextMapData = {
            ...base,
            zones: base.zones.map(z => z.kind === 'neighbor' ? z : { ...z, production: { other: z.production_total } }),
        };
        render(<ContextMapView state={state({ data })} />);
        expect(screen.queryByTestId('context-map-mix-bar')).toBeNull();
        expect(screen.getByTestId('context-map-mix-untyped')).toHaveTextContent('not given in this network');
        const legend = screen.getByTestId('context-map-legend');
        expect(legend).toHaveTextContent('Production (type not given)');
        expect(legend).not.toHaveTextContent('Other');
    });

    it('warns when the network file carries no flows', () => {
        render(<ContextMapView state={state({ data: { ...payload(), flows_available: false } })} />);
        expect(screen.getByTestId('context-map-summary')).toHaveTextContent('carries no flows');
    });

    it('highlights the contingency and its overloads, their loading beside them', () => {
        render(<ContextMapView state={state({ highlights: [contingency, overload] })} />);
        expect(screen.getByTestId('context-map-highlight-L1')).toHaveAttribute('data-role', 'contingency');
        expect(screen.getByTestId('context-map-highlight-L2')).toHaveAttribute('data-role', 'overload');
        expect(screen.getByTestId('context-map-attention')).toBeInTheDocument();
        const legend = screen.getByTestId('context-map-highlight-legend');
        expect(legend).toHaveTextContent('Contingency: LINE ONE');
        expect(legend).toHaveTextContent('LINE TWO (108 %)');
        // The overload's loading is written on the map, beside its line.
        expect(screen.getByTestId('context-map-rho-L2')).toHaveTextContent('108 %');
        expect(screen.queryByTestId('context-map-rho-L1')).toBeNull();
    });

    it('draws a contingency and the overload on its twin circuit side by side, not one over the other', () => {
        // Twin circuits: the same two substations, the overload digitised the other way round.
        const twin: ContextMapHighlight = {
            role: 'overload', rho: 1.21, rhoBefore: 0.87,
            element: { ...contingency.element, id: 'L3', name: 'LINE ONE BIS',
                points: [contingency.element.points![1], contingency.element.points![0]] },
        };
        render(<ContextMapView state={state({ highlights: [contingency, twin] })} />);
        const path = (id: string) => screen.getByTestId(`context-map-highlight-${id}`).querySelector('path')!.getAttribute('d')!;
        // Each runs its own course between the shared substations…
        const middle = (d: string) => d.split('L')[1];
        expect(middle(path('L1'))).not.toEqual(middle(path('L3')));
        // …and the contingency is drawn last, on top where they still meet.
        const shapes = [...screen.getByTestId('context-map-highlights').querySelectorAll('[data-role]')];
        expect(shapes.map(s => s.getAttribute('data-role'))).toEqual(['overload', 'contingency']);
    });

    it('tells the line and its loading before → after on hovering its percentage', () => {
        const twin: ContextMapHighlight = { ...overload, rho: 1.21, rhoBefore: 0.87 };
        render(<ContextMapView state={state({ highlights: [contingency, twin], monitoringFactor: 0.95 })} />);
        fireEvent.mouseEnter(screen.getByTestId('context-map-rho-L2'), { clientX: 10, clientY: 10 });
        const tip = screen.getByTestId('context-map-tooltip');
        expect(tip).toHaveTextContent('Overload: LINE TWO');
        expect(screen.getByTestId('context-map-tooltip-loading')).toHaveTextContent('87 % → 121 % with the contingency');
        expect(tip).toHaveTextContent('Overloaded from 95 % of its limit');
        fireEvent.mouseLeave(screen.getByTestId('context-map-rho-L2'));
        expect(screen.queryByTestId('context-map-tooltip')).toBeNull();
    });

    it('falls back to the loading after the contingency when the N loading is unknown', () => {
        render(<ContextMapView state={state({ highlights: [contingency, overload] })} />);
        fireEvent.mouseEnter(screen.getByTestId('context-map-rho-L2'), { clientX: 10, clientY: 10 });
        expect(screen.getByTestId('context-map-tooltip-loading')).toHaveTextContent('Loading after contingency: 108 %');
    });

    it('frames a new contingency and its overloads, unless the map was moved', () => {
        const { rerender } = render(<ContextMapView state={state()} />);
        const svg = screen.getByRole('img', { name: /Situation map/ });
        const box = () => svg.getAttribute('viewBox')!.split(' ').map(Number);
        const base = box();
        // The contingency arrives: the map frames it.
        rerender(<ContextMapView state={state({ highlights: [contingency] })} />);
        expect(box()[2]).toBeLessThan(base[2]);
        // The operator steps back; the overloads arriving leave the view alone.
        fireEvent.doubleClick(svg);
        expect(box()).toEqual(base);
        rerender(<ContextMapView state={state({ highlights: [contingency, overload] })} />);
        expect(box()).toEqual(base);
        // The button still frames them; a new contingency frames itself again.
        fireEvent.click(screen.getByTestId('context-map-focus'));
        expect(box()[2]).toBeLessThan(base[2]);
        fireEvent.doubleClick(svg);
        const other = { ...contingency, element: { ...contingency.element, id: 'L9' } };
        rerender(<ContextMapView state={state({ highlights: [other] })} />);
        expect(box()[2]).toBeLessThan(base[2]);
    });

    describe('an element asked for from the tab\'s table', () => {
        const mark = () => screen.getByTestId('context-map-located');
        const site = { element: { ...contingency.element, id: 'GEN', name: 'Civaux 2', kind: 'injection' as const,
            zones: ['LYON'], points: [[3.3, -45.7]] as [number, number][], zone_points: [[3.3, -45.8]] as [number, number][] } };
        const line = { element: contingency.element };

        it('is ringed where it stands, a line banded along its course, under the studied elements', () => {
            const { rerender } = render(<ContextMapView state={state({ located: site })} />);
            expect(mark().querySelectorAll('circle')).toHaveLength(2);
            expect(mark().querySelector('path')).toBeNull();
            rerender(<ContextMapView state={state({ located: line, highlights: [contingency] })} />);
            expect(mark().querySelectorAll('path')).toHaveLength(2);
            expect(mark().querySelector('circle')).toBeNull();
            // It takes no pointer events: the shapes over and under it keep theirs.
            expect(mark().style.pointerEvents).toBe('none');
            const order = mark().compareDocumentPosition(screen.getByTestId('context-map-highlights'));
            expect(order & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        });

        it('falls back on its zone on a map without positions, and says when it has none', () => {
            const { rerender } = render(<ContextMapView state={state({ located: { element: { ...site.element, points: null } } })} />);
            expect(mark().querySelectorAll('circle')).toHaveLength(2);
            const legend = () => screen.getByTestId('context-map-located-legend');
            expect(legend()).not.toHaveTextContent('not placed');
            rerender(<ContextMapView state={state({ located: { element: { ...site.element, points: null, zones: [null], zone_points: [null] } } })} />);
            expect(screen.queryByTestId('context-map-located')).toBeNull();
            expect(legend()).toHaveTextContent('From the table: Civaux 2 — not placed on the map');
        });

        it('is named in a legend that removes the mark', () => {
            const locate = vi.fn();
            const { rerender } = render(<ContextMapView state={state({ located: site, locate })} />);
            expect(screen.getByTestId('context-map-located-legend')).toHaveTextContent('From the table: Civaux 2');
            fireEvent.click(screen.getByTestId('context-map-located-clear'));
            expect(locate).toHaveBeenCalledWith(null);
            rerender(<ContextMapView state={state({ locate })} />);
            expect(screen.queryByTestId('context-map-located-legend')).toBeNull();
            expect(screen.queryByTestId('context-map-located')).toBeNull();
        });

        it('comes into view, again when asked for again, and stays there when the overloads arrive', () => {
            const { rerender } = render(<ContextMapView state={state({ highlights: [contingency] })} />);
            const svg = screen.getByRole('img', { name: /Situation map/ });
            const box = () => svg.getAttribute('viewBox')!.split(' ').map(Number);
            rerender(<ContextMapView state={state({ highlights: [contingency], located: site })} />);
            const framed = box();
            const [x, y, w, h] = framed;
            const at = highlightPoints(site, renderScale(payload().bounds))[0];
            expect([x + w / 2, y + h / 2]).toEqual([expect.closeTo(at[0]), expect.closeTo(at[1])]);
            rerender(<ContextMapView state={state({ highlights: [contingency, overload], located: site })} />);
            expect(box()).toEqual(framed);
            fireEvent.doubleClick(svg);
            expect(box()).not.toEqual(framed);
            rerender(<ContextMapView state={state({ highlights: [contingency, overload], located: { ...site } })} />);
            expect(box()).toEqual(framed);
        });
    });

    it('puts the zoom row bottom-left and the legend bottom-right, as on the network diagrams', () => {
        render(<ContextMapView state={state()} />);
        const zoom = screen.getByTestId('zoom-controls');
        expect(zoom).toHaveTextContent('+🔍 Unzoom-');
        const zoomCorner = zoom.parentElement!;
        expect(zoomCorner.style.left).toBe('var(--space-3)');
        expect(zoomCorner.style.bottom).toBe('var(--space-3)');
        // The legend faces it, clear of the kV filter strip on the right edge.
        const legendCorner = screen.getByTestId('context-map-legend').parentElement!;
        expect(legendCorner.style.right).toBe('calc(var(--space-3) + var(--kv-filter-w, 0px))');
        expect(legendCorner.style.bottom).toBe('var(--space-3)');
        expect(legendCorner.style.left).toBe('');
    });

    it('zooms in, out and back to the whole map from the zoom row, logging each view', () => {
        vi.useFakeTimers();
        const record = vi.spyOn(interactionLogger, 'record');
        render(<ContextMapView state={state()} />);
        const svg = screen.getByRole('img', { name: /Situation map/ });
        const box = () => svg.getAttribute('viewBox')!.split(' ').map(Number);
        const base = box();
        fireEvent.click(screen.getByTitle('Zoom In'));
        expect(box()[2]).toBeCloseTo(base[2] / 1.4);
        fireEvent.click(screen.getByTitle('Zoom Out'));
        fireEvent.click(screen.getByTitle('Zoom Out'));
        expect(box()[2]).toBeCloseTo(base[2] * 1.4);
        fireEvent.click(screen.getByText('🔍 Unzoom'));
        expect(box()).toEqual(base);
        act(() => { vi.runAllTimers(); });
        expect(record.mock.calls.filter(([type]) => type === 'context_view_changed').map(([, d]) => d?.gesture))
            .toEqual(['zoom_in', 'zoom_out', 'zoom_out', 'reset']);
        record.mockRestore();
        vi.useRealTimers();
    });

    it('describes a zone on hover', () => {
        render(<ContextMapView state={state()} />);
        fireEvent.mouseEnter(screen.getByTestId('context-map-zone-LYON'), { clientX: 10, clientY: 10 });
        const tip = screen.getByTestId('context-map-tooltip');
        expect(tip).toHaveTextContent('Lyon');
        expect(tip).toHaveTextContent(/Hydro: 2\s500 MW/);
        expect(tip).toHaveTextContent('Net export: 300 MW');
        fireEvent.mouseLeave(screen.getByTestId('context-map-zone-LYON'));
        expect(screen.queryByTestId('context-map-tooltip')).toBeNull();
    });

    describe('consignations', () => {
        const cons = (over: Partial<ContextMapConsignation> & { id: string }): ContextMapConsignation => ({
            name: over.id, voltage: '400 kV', kind: 'line', points: [[1.6, -48.6], [3.3, -45.8]],
            vls: ['PARIS 400kV', 'LYON 400kV'], ...over,
        });
        const withConsignations = (items: ContextMapConsignation[], total = items.length): ContextMapData =>
            ({ ...payload(), consignations: { items, total } });

        it('pulls a consigned circuit aside from its overloaded twin, leaving the other consignations straight', () => {
            // Parallel transformers between the same two posts: one consigned, the other overloaded.
            const overloadedTwin: ContextMapHighlight = {
                role: 'overload', rho: 1.09,
                element: { ...contingency.element, id: 'TR_OVER', name: 'TR 761', points: [[3.4, -45.9], [3.0, -45.5]] },
            };
            const data = withConsignations([
                cons({ id: 'TR_CONS', points: [[3.0, -45.5], [3.4, -45.9]] }),
                cons({ id: 'ELSEWHERE' }),
            ]);
            render(<ContextMapView state={state({ data, highlights: [overloadedTwin] })} />);
            const pathOf = (el: HTMLElement) => el.querySelector('path')!.getAttribute('d')!;
            const consigned = pathOf(screen.getByTestId('context-map-consignation-TR_CONS'));
            const overloaded = pathOf(screen.getByTestId('context-map-highlight-TR_OVER'));
            // Each runs its own lens course between the shared ends.
            expect(consigned.split('L')).toHaveLength(4);
            expect(consigned.split('L')[1]).not.toEqual(overloaded.split('L')[1]);
            expect(pathOf(screen.getByTestId('context-map-consignation-ELSEWHERE')).split('L')).toHaveLength(2);
        });

        it('draws the consigned circuits by voltage, and can hide them', () => {
            const data = withConsignations([
                cons({ id: 'C400', name: 'PARIS — LYON' }),
                cons({ id: 'C225', voltage: '225 kV', points: [[1.6, -48.6], [2.4, -47.0]] }),
            ]);
            render(<ContextMapView state={state({ data })} />);
            const layer = screen.getByTestId('context-map-consignations');
            expect(layer.querySelectorAll('g[data-voltage]')).toHaveLength(2);
            // 400 kV: solid and wide, red casing; 225 kV: dashed and narrower, green casing.
            const [casing400, core400] = screen.getByTestId('context-map-consignation-C400').querySelectorAll('path');
            expect(casing400).toHaveAttribute('stroke', '#ff1744');
            expect(core400).toHaveAttribute('stroke', '#d5ccd1');
            expect(core400).not.toHaveAttribute('stroke-dasharray');
            const [casing225, core225] = screen.getByTestId('context-map-consignation-C225').querySelectorAll('path');
            expect(casing225).toHaveAttribute('stroke', '#00c853');
            expect(core225).toHaveAttribute('stroke-dasharray');
            expect(Number(casing225.getAttribute('stroke-width'))).toBeLessThan(Number(casing400.getAttribute('stroke-width')));
            // 225 kV beneath 400 kV, whatever the payload order.
            expect([...layer.querySelectorAll('g[data-voltage]')].map(g => g.getAttribute('data-voltage')))
                .toEqual(['225 kV', '400 kV']);
            fireEvent.click(screen.getByTestId('context-map-consignation-toggle'));
            expect(screen.queryByTestId('context-map-consignations')).toBeNull();
        });

        it('names the circuit on hover', () => {
            const data = withConsignations([cons({ id: 'ALBERL72BATHI', name: 'ALBERTVILLE — BATHIE' })]);
            render(<ContextMapView state={state({ data })} />);
            fireEvent.mouseEnter(screen.getByTestId('context-map-consignation-ALBERL72BATHI'), { clientX: 5, clientY: 5 });
            const tip = screen.getByTestId('context-map-tooltip');
            expect(tip).toHaveTextContent('Consigned: ALBERTVILLE — BATHIE');
            expect(tip).toHaveTextContent('ALBERL72BATHI');
            expect(tip).toHaveTextContent('400 kV line, out of service');
            expect(tip).toHaveTextContent('PARIS 400kV – LYON 400kV');
            expect(tip).toHaveTextContent('No current at either end, isolated at both substations');
        });

        it('draws a transformer, whose ends coincide, as a point', () => {
            const data = withConsignations([cons({ id: 'TR', kind: 'transformer', points: [[3.3, -45.8], [3.3, -45.8]] })]);
            render(<ContextMapView state={state({ data })} />);
            const tr = screen.getByTestId('context-map-consignation-TR');
            expect(tr.querySelectorAll('path')).toHaveLength(0);
            expect(tr.querySelectorAll('circle')).toHaveLength(1);
            fireEvent.mouseEnter(tr, { clientX: 5, clientY: 5 });
            expect(screen.getByTestId('context-map-tooltip')).toHaveTextContent('400 kV transformer, out of service');
        });

        it('counts them in the legend, and says when there are none or some are unplaced', () => {
            const { rerender } = render(<ContextMapView state={state({ data: withConsignations([cons({ id: 'A' })]) })} />);
            const legend = screen.getByTestId('context-map-consignation-legend');
            expect(legend).toHaveTextContent('Consignations');
            expect(legend).toHaveTextContent('1');
            expect(screen.getByTestId('context-map-network-legend')).toHaveTextContent('400 kV');
            rerender(<ContextMapView state={state({ data: withConsignations([cons({ id: 'A' })], 3) })} />);
            expect(screen.getByTestId('context-map-consignation-legend')).toHaveTextContent('1 of 3 placed');
            rerender(<ContextMapView state={state({ data: withConsignations([]) })} />);
            expect(screen.getByTestId('context-map-consignation-legend')).toHaveTextContent('none');
            expect(screen.getByTestId('context-map-consignation-toggle')).toBeDisabled();
            expect(screen.queryByTestId('context-map-consignations')).toBeNull();
            // A payload without the layer (older backend): no row.
            rerender(<ContextMapView state={state()} />);
            expect(screen.queryByTestId('context-map-consignation-legend')).toBeNull();
        });
    });

    describe('network outline', () => {
        const network: ContextMapNetwork = {
            capture_id: 1,
            segments: {
                '400 kV': [[1.6, -48.6, 3.3, -45.8], [3.3, -45.8, 2.0, -44.0]],
                '225 kV': [[1.6, -48.6, 2.4, -47.0]],
            },
        };

        it('is off until asked for, asks the backend once, and draws each voltage on its own', () => {
            const requestNetwork = vi.fn();
            const { rerender } = render(<ContextMapView state={state({ requestNetwork })} />);
            expect(screen.queryByTestId('context-map-network')).toBeNull();
            expect(screen.getByTestId('context-map-network-400-toggle')).not.toBeChecked();
            fireEvent.click(screen.getByTestId('context-map-network-400-toggle'));
            expect(requestNetwork).toHaveBeenCalledTimes(1);
            // Asked for, not yet there: the legend says so, nothing is drawn.
            rerender(<ContextMapView state={state({ requestNetwork, networkLoading: true })} />);
            expect(screen.getByTestId('context-map-network-legend')).toHaveTextContent('loading');
            // Arrived: the 400 kV trace only — the 225 kV box is still unchecked.
            rerender(<ContextMapView state={state({ requestNetwork, network })} />);
            const path400 = screen.getByTestId('context-map-network-400');
            expect(path400).toHaveAttribute('stroke', '#e08b8b');
            expect(path400.getAttribute('d')!.match(/M/g)).toHaveLength(2);
            expect(screen.queryByTestId('context-map-network-225')).toBeNull();
            fireEvent.click(screen.getByTestId('context-map-network-225-toggle'));
            expect(screen.getByTestId('context-map-network-225')).toHaveAttribute('stroke', '#7fc39a');
            fireEvent.click(screen.getByTestId('context-map-network-400-toggle'));
            expect(screen.queryByTestId('context-map-network-400')).toBeNull();
        });

        it('lies under the transfers and the zones', () => {
            render(<ContextMapView state={state({ network })} />);
            fireEvent.click(screen.getByTestId('context-map-network-225-toggle'));
            const order = [...screen.getByTestId('context-map').querySelectorAll('svg > g > g')]
                .map(g => g.getAttribute('data-testid'));
            expect(order.indexOf('context-map-network')).toBeGreaterThan(order.indexOf('context-map-basemap'));
            expect(order.indexOf('context-map-network')).toBeLessThan(order.indexOf('context-map-flows'));
            expect(order.indexOf('context-map-network')).toBeLessThan(order.indexOf('context-map-zones'));
        });

        it('cannot be drawn on a map without a georeference', () => {
            const data: ContextMapData = { ...payload(), georef: null };
            render(<ContextMapView state={state({ data })} />);
            expect(screen.getByTestId('context-map-network-400-toggle')).toBeDisabled();
            expect(screen.getByTestId('context-map-network-225-toggle')).toBeDisabled();
        });
    });
});
