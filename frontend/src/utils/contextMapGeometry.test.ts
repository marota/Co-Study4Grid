// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

import { describe, it, expect } from 'vitest';
import type {
    ContextFiliere, ContextMapData, ContextMapHighlight, ContextMapNuclearPlant, ContextMapSite, ContextMapSites,
} from '../types';
import {
    FIGURE_WIDTH_PT, PROD_REF_MW, RENDER_SIZE,
    arcControl, arrowHead, arrowWidthPt, drawnUnits, formatMw, frameView, highlightBox, pastelColor, pieSlices, polylineMidpoint,
    productionMix, ptUnit, rampColor, renderScale, separateCoincident, siteLoad, soloFiliere, toggleFiliere, trimmedArc, unitFilieres,
    volumeRadiusPt, type Point,
} from './contextMapGeometry';

const length = (pts: Point[]) =>
    pts.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0);

describe('Carte-Front sizing', () => {
    it('one point is the view width over the 649-pt map axes', () => {
        expect(ptUnit([0, 0, 649, 100])).toBe(1);
        expect(ptUnit([0, 0, 100, 1298])).toBe(1298 / FIGURE_WIDTH_PT);
    });

    it('pie radius: area ∝ MW, clipped between 0.5 and 1.5 inch diameters', () => {
        expect(volumeRadiusPt(PROD_REF_MW)).toBeCloseTo(0.75 * 72);
        expect(volumeRadiusPt(10 * PROD_REF_MW)).toBeCloseTo(0.75 * 72);
        expect(volumeRadiusPt(0)).toBeCloseTo(0.25 * 72);
        expect(volumeRadiusPt(PROD_REF_MW / 4)).toBeCloseTo(0.375 * 72);
        expect(volumeRadiusPt(PROD_REF_MW, PROD_REF_MW, 0.5)).toBeCloseTo(0.375 * 72);
    });

    it('arrow width grows with √(|value| / vmax) from 1.4 to 8.5 pt', () => {
        expect(arrowWidthPt(0, 100)).toBeCloseTo(1.4);
        expect(arrowWidthPt(-100, 100)).toBeCloseTo(8.5);
        expect(arrowWidthPt(25, 100)).toBeCloseTo(1.4 + 7.1 * 0.5);
        expect(arrowWidthPt(10, 0)).toBeCloseTo(1.4);
    });
});

describe('arc3 arrows', () => {
    it('bends a positive rad to the same visual side as matplotlib (SVG y down)', () => {
        // Left → right with rad > 0, matplotlib (y up) puts the control point
        // below the chord: cy = y12 − rad·dx. Below is a LARGER y in SVG.
        const [cx, cy] = arcControl([0, 0], [10, 0], 0.2);
        expect(cx).toBeCloseTo(5);
        expect(cy).toBeCloseTo(2);
        expect(arcControl([0, 0], [10, 0], 0)).toEqual([5, 0]);
    });

    it('trims the curve by the requested lengths at both ends', () => {
        const full = trimmedArc([0, 0], [10, 0], 0, 0, 0)!;
        const cut = trimmedArc([0, 0], [10, 0], 0, 2, 3)!;
        expect(length(full)).toBeCloseTo(10);
        expect(cut[0][0]).toBeCloseTo(2);
        expect(cut[cut.length - 1][0]).toBeCloseTo(7);
        expect(trimmedArc([0, 0], [10, 0], 0, 6, 6)).toBeNull();
    });

    it('finds the point halfway along a polyline, by length', () => {
        // Where a transfer value sits on the country mesh: mid VISIBLE arrow.
        expect(polylineMidpoint([[0, 0], [2, 0], [2, 6]])).toEqual([2, 2]);
        const cut = trimmedArc([0, 0], [10, 0], 0, 1, 5)!;
        expect(polylineMidpoint(cut)[0]).toBeCloseTo(3);
        expect(polylineMidpoint([[4, 4]])).toEqual([4, 4]);
    });

    it('stops the shaft at the head base, the head pointing at the tip', () => {
        const { shaft, head } = arrowHead([[0, 0], [5, 0], [10, 0]], 2, 1);
        expect(shaft[shaft.length - 1][0]).toBeCloseTo(8);
        expect(head[0]).toEqual([10, 0]);
        expect(head[1][0]).toBeCloseTo(8);
        expect(Math.abs(head[1][1] - head[2][1])).toBeCloseTo(2);
    });
});

describe('pies', () => {
    it('slices clockwise from the top, skipping empty types', () => {
        const slices = pieSlices(0, 0, 1, [['nuclear', 50], ['gas', 0], ['hydro', 50]]);
        expect(slices.map(s => s.key)).toEqual(['nuclear', 'hydro']);
        // The first half ends at the bottom (x≈0, y≈1): clockwise from the top.
        expect(slices[0].d).toMatch(/^M0,0L0,-1A1,1 0 0 1 /);
        expect(slices[0].d).toMatch(/,1Z$/);
    });

    it('a single type is a full circle', () => {
        expect(pieSlices(0, 0, 1, [['solar', 10]])).toEqual([{ key: 'solar', d: '', full: true }]);
        expect(pieSlices(0, 0, 1, [['solar', 0]])).toEqual([]);
    });
});

describe('mix and nuclear levels', () => {
    it('sums the national mix over the pies, not the neighbour badges, largest first', () => {
        const zone = (kind: string, production: Record<string, number>) => ({ kind, production });
        const data = { zones: [
            zone('region', { nuclear: 100, wind: 10 }),
            zone('region', { nuclear: 50, hydro: 30 }),
            zone('neighbor', { gas: 999 }),
        ] } as unknown as ContextMapData;
        expect(productionMix(data)).toEqual([
            { filiere: 'nuclear', mw: 150 }, { filiere: 'hydro', mw: 30 }, { filiere: 'wind', mw: 10 },
        ]);
    });

    it('ramps a unit colour from Pmin to Pmax through the middle stop', () => {
        const stops = ['#000000', '#808080', '#ffffff'] as const;
        expect(rampColor(stops, 0)).toBe('rgb(0, 0, 0)');
        expect(rampColor(stops, 0.5)).toBe('rgb(128, 128, 128)');
        expect(rampColor(stops, 1)).toBe('rgb(255, 255, 255)');
        expect(rampColor(stops, 7)).toBe('rgb(255, 255, 255)');
    });
});

describe('labels and highlights', () => {
    it('formats MW with thousands separators, unsigned', () => {
        expect(formatMw(12345.6)).toBe('12 346 MW');
        expect(formatMw(-980)).toBe('980 MW');
    });

    it('frames every highlighted element, falling back on zone positions', () => {
        const data = { bounds: [0, 0, 10, 5] } as unknown as ContextMapData;
        const k = renderScale(data.bounds);
        expect(k).toBe(RENDER_SIZE / 10);
        const hl = (points: [number, number][] | null, zone_points: [number, number][]): ContextMapHighlight => ({
            role: 'overload',
            element: { id: 'x', name: 'x', kind: 'branch', zones: ['A'], points, zone_points },
        });
        const box = highlightBox(data, [hl([[1, 1], [2, 3]], []), hl(null, [[4, 2]])]);
        expect(box).toEqual({ x: 1 * k, y: 1 * k, w: 3 * k, h: 2 * k });
        expect(highlightBox(data, [])).toBeNull();
    });
});

describe('frameView', () => {
    const base = { x: 0, y: 0, w: 1000, h: 500 };
    const tab = { width: 800, height: 400 };
    const whole = { x: 0, y: 0, w: 800, h: 400 };
    const box = { x: 390, y: 195, w: 20, h: 10 };
    /** Where a point of the map shows in the tab, in px. */
    const onScreen = (view: ReturnType<typeof frameView>, x: number, y: number) => {
        const scale = Math.min(tab.width / view.w, tab.height / view.h);
        return [(x - view.x - view.w / 2) * scale + tab.width / 2, (y - view.y - view.h / 2) * scale + tab.height / 2];
    };

    it('centres the box, padded, in the map\'s own aspect ratio', () => {
        expect(frameView(box, base, tab, whole, 0, 2)).toEqual({ x: 380, y: 190, w: 40, h: 20 });
        // A tall box: its height decides.
        expect(frameView({ x: 0, y: 0, w: 10, h: 100 }, base, tab, whole, 0, 1)).toMatchObject({ w: 200, h: 100 });
    });

    it('stays a share of the map wide, for context', () => {
        expect(frameView(box, base, tab, whole, 0.3, 1)).toMatchObject({ w: 300, h: 150 });
    });

    it('shows the box whole in the band a table window leaves in sight', () => {
        const band = { x: 500, y: 0, w: 300, h: 400 };
        const view = frameView(box, base, tab, band, 0, 1);
        const [cx, cy] = onScreen(view, 400, 200);
        expect(cx).toBeCloseTo(650);
        expect(cy).toBeCloseTo(200);
        expect(onScreen(view, 390, 195)[0]).toBeGreaterThanOrEqual(band.x - 1e-6);
        expect(onScreen(view, 410, 205)[0]).toBeLessThanOrEqual(band.x + band.w + 1e-6);
        expect(view.w / view.h).toBeCloseTo(2);
    });

    it('ignores the band of a tab without a size yet', () => {
        expect(frameView(box, base, { width: 0, height: 0 }, { x: 0, y: 0, w: 0, h: 0 }, 0, 2)).toEqual({ x: 380, y: 190, w: 40, h: 20 });
    });
});

describe('separateCoincident — twin lines pulled apart', () => {
    const A: Point = [0, 0];
    const B: Point = [100, 0];

    it('a contingency and its overload on a twin circuit become a lens, both visible', () => {
        // Same substations, the overload's line digitised the other way round.
        const [cont, over] = separateCoincident([[A, B], [[100.5, 0.4], [0.3, -0.2]]], 2, 6);
        // Each keeps its own end points…
        expect(cont!.points[0]).toEqual(A);
        expect(cont!.points[3]).toEqual(B);
        expect(over!.points[0]).toEqual([100.5, 0.4]);
        expect(over!.points[3]).toEqual([0.3, -0.2]);
        // The sides point away from each other — where each one's label goes.
        expect(cont!.side![1] * over!.side![1]).toBeLessThan(0);
        expect(Math.sign(over!.side![1])).toBe(Math.sign(over!.points[1][1] - cont!.points[1][1]));
    });

    it('twin lines run parallel, `gap` apart, between their shared ends', () => {
        const [one, two] = separateCoincident([[A, B], [B, A]], 2, 6);
        expect(Math.abs(one!.points[1][1] - two!.points[2][1])).toBeCloseTo(6);
        expect(one!.points[2][1]).toBeCloseTo(one!.points[1][1]);
        expect(two!.points[2][1]).toBeCloseTo(two!.points[1][1]);
        expect(two!.points[0]).toEqual(B);
        expect(two!.points[3]).toEqual(A);
    });

    it('the first-listed line keeps the middle of an odd group', () => {
        const [first, second, third] = separateCoincident([[A, B], [A, B], [B, A]], 2, 6);
        expect(first!.side).toBeNull();
        expect(first!.points[1][1]).toBeCloseTo(0);
        expect(Math.abs(second!.points[1][1])).toBeCloseTo(6);
        expect(third!.points[1][1]).toBeCloseTo(-second!.points[1][1]);
    });

    it('leaves alone lines that do not coincide, and shapes that are not segments', () => {
        const C: Point = [0, 50];
        const out = separateCoincident([[A, B], [A, C], [[10, 10]], null], 2, 6);
        expect(out[0]).toEqual({ points: [A, B], side: null });
        expect(out[1]).toEqual({ points: [A, C], side: null });
        expect(out[2]).toBeNull();
        expect(out[3]).toBeNull();
    });
});

describe('pastelColor', () => {
    it('is the colour itself at 0 and white at 1', () => {
        expect(pastelColor('#26c6da', 0)).toBe('rgb(38, 198, 218)');
        expect(pastelColor('#26c6da', 1)).toBe('rgb(255, 255, 255)');
    });

    it('lightens each channel toward white, keeping the colour\'s hue order', () => {
        // Half way: each channel moves half of what is left to 255.
        expect(pastelColor('#ef5350', 0.5)).toBe('rgb(247, 169, 168)');
        const [r, g, b] = (pastelColor('#1e88e5', 0.4).match(/\d+/g) ?? []).map(Number);
        // A blue stays a blue: lighter, not another colour.
        expect(b).toBeGreaterThan(g);
        expect(g).toBeGreaterThan(r);
        expect(r).toBeGreaterThan(0x1e);
    });

    it('keeps the share between 0 and 1', () => {
        expect(pastelColor('#4d4d4d', -3)).toBe(pastelColor('#4d4d4d', 0));
        expect(pastelColor('#4d4d4d', 7)).toBe('rgb(255, 255, 255)');
    });
});

describe('the legend\'s filter on the units', () => {
    const site = (id: string, filiere: ContextFiliere, production = 50, capacity = 250): ContextMapSite => ({
        id, name: id, filiere, x: 1, y: -45, r: 0.1, units: 1, running: production > 0 ? 1 : 0, production, capacity,
        capacity_source: 'pmax',
    });
    // 20 % loaded, 80 %, and stopped: two wind sites and a gas one.
    const sites: ContextMapSites = {
        min_mw: 200, total: 3,
        plants: [site('a|wind', 'wind', 50), site('b|gas', 'gas', 200), site('c|wind', 'wind', 0)],
        units: ['a|wind', 'b|gas', 'c|wind'].map(plant => ({
            id: `${plant}#1`, plant, x: 1, y: -45, running: true, p: 50, pmax: 250, level: 0.2,
        })),
    };
    const bugey: ContextMapNuclearPlant = {
        id: 'Bugey', name: 'Bugey', x: 1, y: -45, r: 0.1, units: 1, running: 1, production: 900, capacity: 900,
    };
    const nuclear = {
        plants: [bugey],
        units: [{ id: 'U1', plant: 'Bugey', x: 1, y: -45, running: true, p: 900, pmax: 900, level: 1 }],
    };
    const data = (over: Partial<ContextMapData> = {}) => ({ zones: [], ...over }) as unknown as ContextMapData;
    const types = (...filieres: ContextFiliere[]) => new Set<ContextFiliere>(filieres);

    it('can show the types that have units on the map: nuclear plants and production sites', () => {
        expect(unitFilieres(data({ nuclear }), sites)).toEqual(types('nuclear', 'wind', 'gas'));
        expect(unitFilieres(data(), sites)).toEqual(types('wind', 'gas'));
        expect(unitFilieres(data({ nuclear }), null)).toEqual(types('nuclear'));
        expect(unitFilieres(data({ nuclear: { plants: [], units: [] } }), null).size).toBe(0);
    });

    describe('siteLoad', () => {
        it('is the output over the capacity', () => {
            expect(siteLoad({ production: 600, capacity: 1000 })).toBeCloseTo(0.6, 10);
            expect(siteLoad({ production: 0, capacity: 1000 })).toBe(0);
            expect(siteLoad({ production: 1000, capacity: 1000 })).toBe(1);
        });

        it('takes a capacity that is missing, or short of the output, for the output: an upper bound', () => {
            expect(siteLoad({ production: 800, capacity: 0 })).toBe(1);
            expect(siteLoad({ production: 600, capacity: 500 })).toBe(1);
        });

        it('is nil for a site with neither output nor capacity', () => {
            expect(siteLoad({ production: 0, capacity: 0 })).toBe(0);
        });
    });

    describe('drawnUnits', () => {
        const ids = (plants: { id: string }[] | undefined) => (plants ?? []).map(p => p.id);

        it('draws no unit while no type is shown: the overview', () => {
            const drawn = drawnUnits(data({ nuclear }), sites, types(), 0);
            expect(drawn.nuclear).toBeNull();
            expect(drawn.sites?.plants).toEqual([]);
            expect(drawn.sites?.units).toEqual([]);
            expect(drawn).toMatchObject({ of: 0, drawn: 0 });
        });

        it('draws the sites and the dots of the types shown, and the nuclear plants with the nuclear type', () => {
            const drawn = drawnUnits(data({ nuclear }), sites, types('wind', 'nuclear'), 0);
            expect(ids(drawn.sites?.plants)).toEqual(['a|wind', 'c|wind']);
            expect(drawn.sites?.units.map(u => u.plant)).toEqual(['a|wind', 'c|wind']);
            expect(ids(drawn.nuclear?.plants)).toEqual(['Bugey']);
            expect(drawn.nuclear?.units.map(u => u.id)).toEqual(['U1']);
            expect(drawn).toMatchObject({ of: 3, drawn: 3 });
            // What the drawing says of itself is the sites'.
            expect(drawn.sites).toMatchObject({ min_mw: 200, total: 3 });
        });

        it('draws neither the nuclear plants nor the sites of a type that is not shown', () => {
            expect(drawnUnits(data({ nuclear }), sites, types('gas'), 0).nuclear).toBeNull();
            expect(drawnUnits(data(), null, types('gas', 'nuclear'), 0)).toEqual({ nuclear: null, sites: null, of: 0, drawn: 0 });
        });

        it('keeps the sites loaded at least the share, with their dots, and counts them of those of the types shown', () => {
            const drawn = drawnUnits(data({ nuclear }), sites, types('wind', 'gas', 'nuclear'), 0.5);
            // 20 % and 0 % go; the gas site (80 %) and the plant (100 %) stay.
            expect(ids(drawn.sites?.plants)).toEqual(['b|gas']);
            expect(drawn.sites?.units.map(u => u.plant)).toEqual(['b|gas']);
            expect(ids(drawn.nuclear?.plants)).toEqual(['Bugey']);
            expect(drawn).toMatchObject({ of: 4, drawn: 2 });
        });

        it('draws every site at 0, the stopped ones included, and drops them as soon as the share is above it', () => {
            expect(ids(drawnUnits(data(), sites, types('wind'), 0).sites?.plants)).toEqual(['a|wind', 'c|wind']);
            expect(ids(drawnUnits(data(), sites, types('wind'), 0.05).sites?.plants)).toEqual(['a|wind']);
        });

        it('keeps a site exactly at the share, whatever its ratio rounds to', () => {
            // 0.3 − 0.1 is 0.19999999999999998 in floats: a hair under the 20 % the slider says.
            const edge: ContextMapSites = { ...sites, plants: [site('d|wind', 'wind', 0.3 - 0.1, 1), site('e|wind', 'wind', 600, 1000)] };
            expect(ids(drawnUnits(data(), edge, types('wind'), 0.2).sites?.plants)).toEqual(['d|wind', 'e|wind']);
            expect(ids(drawnUnits(data(), edge, types('wind'), 0.6).sites?.plants)).toEqual(['e|wind']);
            expect(ids(drawnUnits(data(), edge, types('wind'), 0.65).sites?.plants)).toEqual([]);
        });

        it('does not modify the sites it was given', () => {
            const before = JSON.stringify(sites);
            drawnUnits(data({ nuclear }), sites, types('gas'), 0.5);
            expect(JSON.stringify(sites)).toBe(before);
        });
    });

    it('a click shows a type, or hides it again, without touching the set it was given', () => {
        const none = types();
        const wind = toggleFiliere(none, 'wind');
        expect(wind).toEqual(types('wind'));
        expect(none.size).toBe(0);
        expect(toggleFiliere(wind, 'gas')).toEqual(types('wind', 'gas'));
        expect(toggleFiliere(wind, 'wind').size).toBe(0);
    });

    it('a double-click shows one type alone, whatever was shown before', () => {
        const all: ContextFiliere[] = ['nuclear', 'wind', 'gas'];
        expect(soloFiliere(types(), 'wind', all)).toEqual(types('wind'));
        expect(soloFiliere(types('wind', 'gas'), 'wind', all)).toEqual(types('wind'));
        expect(soloFiliere(types('nuclear', 'wind'), 'gas', all)).toEqual(types('gas'));
    });

    it('a double-click on the only type shown brings every type back', () => {
        const all: ContextFiliere[] = ['nuclear', 'wind', 'gas'];
        expect(soloFiliere(types('wind'), 'wind', all)).toEqual(types('nuclear', 'wind', 'gas'));
        // A type shown for an earlier study, no longer on the map, does not count against it.
        expect(soloFiliere(types('wind', 'coal'), 'wind', all)).toEqual(types('nuclear', 'wind', 'gas'));
    });
});
