// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0

import { describe, it, expect, beforeEach } from 'vitest';
import type { OverflowGraphEdge, OverflowGraphNode } from '../../types';
import type { RoutedEdge, RoutedGraph } from './overflowGeo';
import {
    OVERFLOW_GEO_LAYER_CLASS, applyOverflowGeoDimming, applyOverflowGeoLayer, rescaleOverflowGeoLayer,
} from './overflowGeoRender';
import { VL_DISK_ATTR, VL_NAME_ATTR } from './vlInteractions';

const SVG_NS = 'http://www.w3.org/2000/svg';

const edge = (id: string, extra: Partial<OverflowGraphEdge> = {}): OverflowGraphEdge => ({
    id, source: 'A', target: 'B', line: `L_${id}`, report: 10, color: 'coral', style: null,
    loading_before: null, loading_after: null, on_constrained_path: false, in_red_loop: false,
    in_evacuation_antenna: false, is_overload: false, is_monitored: false, is_extra_cut: false, ...extra,
});
const routedEdge = (e: OverflowGraphEdge, role: RoutedEdge['role'] = 'positive'): RoutedEdge => ({
    edge: e, role, points: [[0, 0], [100, 0]], onBranch: true, widthPx: 4, mid: [50, 0], angle: 0,
});
const node = (id: string, extra: Partial<OverflowGraphNode> = {}): OverflowGraphNode => ({
    id, name: `${id} 225kV`, prod_or_load: null, value: null,
    on_constrained_path: false, in_red_loop: false, in_evacuation_antenna: false, is_hub: false, ...extra,
});

const ROUTED: RoutedGraph = {
    edges: [
        routedEdge(edge('e1', { is_overload: true, on_constrained_path: true }), 'overload'),
        routedEdge(edge('e2', { is_monitored: true, style: 'dashed' })),
        routedEdge(edge('e3', { color: 'blue', report: -3 }), 'negative'),
    ],
    nodes: [
        { node: node('A', { prod_or_load: 'prod', value: 40 }), at: [0, 0] },
        { node: node('B', { prod_or_load: 'load', value: 0.2, is_hub: true }), at: [100, 0] },
    ],
    unplaced: 0,
};

let container: HTMLDivElement;

beforeEach(() => {
    container = document.createElement('div');
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.appendChild(document.createElementNS(SVG_NS, 'g'));
    const pins = document.createElementNS(SVG_NS, 'g');
    pins.setAttribute('class', 'nad-action-overview-pins');
    svg.appendChild(pins);
    container.appendChild(svg);
});

describe('applyOverflowGeoLayer', () => {
    it('lays a wide transparent stroke over a line of a null-flow path, for the click on its loop', () => {
        const routed: RoutedGraph = {
            ...ROUTED,
            edges: [routedEdge(edge('e4', { style: 'dashed', reconnection_loops: ['L_e4'] }), 'null'), routedEdge(edge('e5'))],
        };
        applyOverflowGeoLayer(container, routed, 10);
        const open = container.querySelector('[data-edge-id="e4"]');
        expect(Array.from(open?.children ?? []).map(c => c.getAttribute('class'))).toEqual([
            'nad-overflow-edge__line nad-overflow-edge__line--dashed',
            'nad-overflow-edge__hit',
            'nad-overflow-edge__arrow',
        ]);
        expect(open?.querySelector('.nad-overflow-edge__hit')?.getAttribute('style')).toBe('stroke-width:14.0px');
        expect(open?.querySelector('.nad-overflow-edge__hit')?.getAttribute('d')).toBe('M0.00,0.00 L100.00,0.00');
        expect(container.querySelector('[data-edge-id="e5"] .nad-overflow-edge__hit')).toBeNull();
    });

    it('draws each line: halo, casing, then the stroke, and an arrow along the flow', () => {
        applyOverflowGeoLayer(container, ROUTED, 10);
        const overload = container.querySelector('[data-edge-id="e1"]');
        expect(overload?.getAttribute('class')).toBe('nad-overflow-edge nad-overflow-edge--overload');
        expect(overload?.getAttribute('data-line')).toBe('L_e1');
        const classes = Array.from(overload?.children ?? []).map(c => c.getAttribute('class'));
        expect(classes).toEqual([
            'nad-overflow-edge__halo nad-overflow-edge__halo--overload',
            'nad-overflow-edge__casing',
            'nad-overflow-edge__line',
            'nad-overflow-edge__arrow',
        ]);
        expect(overload?.querySelector('.nad-overflow-edge__line')?.getAttribute('style')).toBe('stroke-width:4.0px');
        expect(overload?.querySelector('.nad-overflow-edge__halo')?.getAttribute('style')).toBe('stroke-width:18.0px');
        expect(overload?.querySelector('.nad-overflow-edge__line')?.getAttribute('d')).toBe('M0.00,0.00 L100.00,0.00');

        const lowMargin = container.querySelector('[data-edge-id="e2"]');
        expect(lowMargin?.querySelector('.nad-overflow-edge__halo--low-margin')).not.toBeNull();
        expect(lowMargin?.querySelector('.nad-overflow-edge__line--dashed')).not.toBeNull();
        expect(container.querySelector('[data-edge-id="e3"]')?.getAttribute('class')).toContain('--negative');
    });

    it('rings each node on its voltage level: production, consumption (1 MW floor), hub', () => {
        applyOverflowGeoLayer(container, ROUTED, 10);
        const a = container.querySelector('[data-node-id="A"]');
        expect(a?.getAttribute('class')).toBe('nad-overflow-node nad-overflow-node--prod');
        expect(a?.querySelector('circle')?.getAttribute('data-r')).toBe('13');
        expect(a?.querySelector('text')?.textContent).toBe('A 225kV');
        const b = container.querySelector('[data-node-id="B"]');
        expect(b?.getAttribute('class')).toBe('nad-overflow-node nad-overflow-node--none nad-overflow-node--hub');
        expect(b?.querySelector('.nad-overflow-node__hub')).not.toBeNull();
    });

    it('tags each ring, diamond and name with the voltage level it stands on, for the click layer', () => {
        applyOverflowGeoLayer(container, ROUTED, 10);
        const b = container.querySelector('[data-node-id="B"]');
        expect(b?.querySelector('.nad-overflow-node__ring')?.getAttribute(VL_DISK_ATTR)).toBe('B');
        expect(b?.querySelector('.nad-overflow-node__hub')?.getAttribute(VL_DISK_ATTR)).toBe('B');
        expect(b?.querySelector('.nad-overflow-node__label')?.getAttribute(VL_NAME_ATTR)).toBe('B');
    });

    it('sits under the action pins and is redrawn, not stacked', () => {
        applyOverflowGeoLayer(container, ROUTED, 10);
        applyOverflowGeoLayer(container, ROUTED, 10);
        const svg = container.querySelector('svg');
        expect(svg?.querySelectorAll(`.${OVERFLOW_GEO_LAYER_CLASS}`)).toHaveLength(1);
        expect(svg?.lastElementChild?.getAttribute('class')).toBe('nad-action-overview-pins');
    });
});

describe('rescaleOverflowGeoLayer', () => {
    it('keeps arrows, rings and names at screen size', () => {
        applyOverflowGeoLayer(container, ROUTED, 10);
        const svg = container.querySelector('svg') as SVGSVGElement;
        // 2 user units per screen px.
        (svg as unknown as { getScreenCTM: () => DOMMatrix }).getScreenCTM = () => ({ a: 0.5, b: 0 }) as DOMMatrix;
        rescaleOverflowGeoLayer(container);
        const arrow = container.querySelector('[data-edge-id="e1"] .nad-overflow-edge__arrow');
        expect(arrow?.getAttribute('transform')).toBe('translate(50 0) rotate(0) scale(19.200)');
        const label = container.querySelector<SVGTextElement>('[data-node-id="B"] text');
        expect(label?.getAttribute('font-size')).toBe('22.000');
        expect(label?.style.display).toBe('');
        // The ring keeps the disk's size while it is larger than 7 px…
        expect(container.querySelector('[data-node-id="A"] circle')?.getAttribute('r')).toBe('14.000');
        // …and stays 7 px once zoomed far out (20 units per px).
        (svg as unknown as { getScreenCTM: () => DOMMatrix }).getScreenCTM = () => ({ a: 0.05, b: 0 }) as DOMMatrix;
        rescaleOverflowGeoLayer(container);
        expect(container.querySelector('[data-node-id="A"] circle')?.getAttribute('r')).toBe('140.000');
    });

    it('leaves out a name that would overlap a higher-ranked one', () => {
        // A and B 100 units apart: 50 px at 2 units per px — "A 225kV" and
        // "B 225kV" (~51 px boxes) overlap; at 1 unit per px they do not.
        applyOverflowGeoLayer(container, ROUTED, 10);
        const svg = container.querySelector('svg') as SVGSVGElement;
        (svg as unknown as { getScreenCTM: () => DOMMatrix }).getScreenCTM = () => ({ a: 0.5, b: 0 }) as DOMMatrix;
        rescaleOverflowGeoLayer(container);
        const shown = () => Array.from(container.querySelectorAll<SVGTextElement>('.nad-overflow-node__label'))
            .filter(t => t.style.display !== 'none').map(t => t.textContent);
        // B is the hub: it wins.
        expect(shown()).toEqual(['B 225kV']);
        (svg as unknown as { getScreenCTM: () => DOMMatrix }).getScreenCTM = () => ({ a: 1, b: 0 }) as DOMMatrix;
        rescaleOverflowGeoLayer(container);
        expect(shown()).toEqual(['A 225kV', 'B 225kV']);
    });

    it('leaves the arrows alone when the view has no scale', () => {
        const svg = container.querySelector('svg') as SVGSVGElement;
        (svg as unknown as { getScreenCTM: () => DOMMatrix | null }).getScreenCTM = () => null;
        applyOverflowGeoLayer(container, ROUTED, 10);
        rescaleOverflowGeoLayer(container);
        expect(container.querySelector('.nad-overflow-edge__arrow')?.getAttribute('transform')).toBeNull();
    });
});

describe('applyOverflowGeoDimming', () => {
    it('dims the listed edges and nodes, and only those', () => {
        applyOverflowGeoLayer(container, ROUTED, 10);
        applyOverflowGeoDimming(container, new Set(['B']), new Set(['e2']));
        expect(container.querySelectorAll('.is-dimmed')).toHaveLength(2);
        expect(container.querySelector('[data-edge-id="e2"]')?.classList.contains('is-dimmed')).toBe(true);
        applyOverflowGeoDimming(container, new Set(), new Set());
        expect(container.querySelectorAll('.is-dimmed')).toHaveLength(0);
    });
});
