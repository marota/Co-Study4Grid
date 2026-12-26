// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0

import { describe, it, expect } from 'vitest';
import type { MetadataIndex, OverflowGraph, OverflowGraphEdge, OverflowGraphNode } from '../../types';
import type { BranchGeometry } from './branchLabels';
import {
    EDGE_MAX_PX, EDGE_MIN_PX, belowThreshold, dimmedByLayers, edgeRole, edgeWidthPx, halfWay,
    loopSelectionOf, overflowFileOf, overflowGeoFitRect, overflowReportsOf, routeOverflowGraph, unplacedEdges,
} from './overflowGeo';

const node = (id: string, extra: Partial<OverflowGraphNode> = {}): OverflowGraphNode => ({
    id, name: id, prod_or_load: null, value: null,
    on_constrained_path: false, in_red_loop: false, in_evacuation_antenna: false, is_hub: false, ...extra,
});
const edge = (id: string, source: string, target: string, extra: Partial<OverflowGraphEdge> = {}): OverflowGraphEdge => ({
    id, source, target, line: null, report: null, color: null, style: null,
    loading_before: null, loading_after: null, on_constrained_path: false, in_red_loop: false,
    in_evacuation_antenna: false, is_overload: false, is_monitored: false, is_extra_cut: false, ...extra,
});

/** VL_A (0,0) — VL_B (100,0) — VL_C (100,100); branch L_AB drawn A → B, L_BC drawn C → B. */
const meta = (): MetadataIndex => {
    const nodes = [
        { equipmentId: 'VL_A', svgId: 'n1', x: 0, y: 0 },
        { equipmentId: 'VL_B', svgId: 'n2', x: 100, y: 0 },
        { equipmentId: 'VL_C', svgId: 'n3', x: 100, y: 100 },
    ];
    const edges = [
        { equipmentId: 'L_AB', svgId: 'e1', node1: 'n1', node2: 'n2' },
        { equipmentId: 'L_BC', svgId: 'e2', node1: 'n3', node2: 'n2' },
    ];
    return {
        nodesByEquipmentId: new Map(nodes.map(n => [n.equipmentId, n])),
        nodesBySvgId: new Map(nodes.map(n => [n.svgId, n])),
        edgesByEquipmentId: new Map(edges.map(e => [e.equipmentId, e])),
        edgesByNode: new Map(),
        textNodesBySvgId: new Map(),
    } as unknown as MetadataIndex;
};

const geom = (id: string, nodes: [string, string], path: [number, number][], mw: [number | null, number | null] = [null, null]): BranchGeometry => ({
    id, path, mid: path[0], anchors: [null, null], arrow: 1, mw, inks: [null, null], nodes,
});

const GEOMS = [
    geom('L_AB', ['n1', 'n2'], [[0, 0], [50, 10], [100, 0]]),
    geom('L_BC', ['n3', 'n2'], [[100, 100], [100, 0]]),
];

describe('overflowReportsOf', () => {
    it('gives each line of the graph its report and role, by the branch id', () => {
        const graph: OverflowGraph = {
            nodes: [], layers: [],
            edges: [
                edge('e1', 'VL_A', 'VL_B', { line: 'L_AB', report: 16, color: 'coral' }),
                edge('e2', 'VL_B', 'VL_C', { line: 'L_BC', report: -533, color: 'black', is_overload: true }),
                edge('e3', 'VL_C', 'VL_A', { line: null, report: 4, color: 'blue' }),
                edge('e4', 'VL_A', 'VL_B', { line: 'L_AB', report: 99, color: 'blue' }),
            ],
        };
        expect(overflowReportsOf(graph)).toEqual({
            L_AB: { report: 16, role: 'positive' },
            L_BC: { report: -533, role: 'overload' },
        });
    });
});

describe('overflowFileOf', () => {
    it('reads the file name /api/overflow-graph takes', () => {
        expect(overflowFileOf('/results/pdf/Overflow_Graph_x.html')).toBe('Overflow_Graph_x.html');
        expect(overflowFileOf('/results/pdf/a%20b.html')).toBe('a b.html');
        expect(overflowFileOf(null)).toBeNull();
    });
});

describe('edge roles and widths', () => {
    it('reads the recommender colours, an overload first', () => {
        expect(edgeRole(edge('e', 'a', 'b', { color: 'coral' }))).toBe('positive');
        expect(edgeRole(edge('e', 'a', 'b', { color: 'blue' }))).toBe('negative');
        expect(edgeRole(edge('e', 'a', 'b', { color: 'dimgray' }))).toBe('null');
        expect(edgeRole(edge('e', 'a', 'b', { color: 'darkgoldenrod' }))).toBe('antenna');
        expect(edgeRole(edge('e', 'a', 'b', { color: 'black', is_overload: true }))).toBe('overload');
        // Black without the flag: still the overloaded line.
        expect(edgeRole(edge('e', 'a', 'b', { color: 'black', report: -80 }))).toBe('overload');
        expect(edgeRole(edge('e', 'a', 'b', { report: -4 }))).toBe('negative');
    });

    it('grows as the square root of the report, in screen px', () => {
        expect(edgeWidthPx(400, 400)).toBe(EDGE_MAX_PX);
        expect(edgeWidthPx(-100, 400)).toBeCloseTo(EDGE_MIN_PX + (EDGE_MAX_PX - EDGE_MIN_PX) * 0.5);
        expect(edgeWidthPx(null, 400)).toBe(EDGE_MIN_PX);
        expect(edgeWidthPx(10, 0)).toBe(EDGE_MIN_PX);
    });

    it('finds the half-way point and direction of a polyline', () => {
        const { at, angle } = halfWay([[0, 0], [10, 0], [10, 10]]);
        expect(at).toEqual([10, 0]);
        expect(angle).toBe(0);
        expect(halfWay([[0, 0], [0, 10]]).angle).toBe(90);
    });
});

describe('routeOverflowGraph', () => {
    const graph: OverflowGraph = {
        nodes: [node('VL_A'), node('VL_B'), node('VL_C'), node('VL_X')],
        edges: [
            edge('e1', 'VL_A', 'VL_B', { line: 'L_AB', report: 400, color: 'coral' }),
            edge('e2', 'VL_B', 'VL_C', { line: 'L_BC', report: -100, color: 'blue' }),
            edge('e3', 'VL_A', 'VL_C', { line: 'L_virtual', report: 5 }),
            edge('e4', 'VL_A', 'VL_X', { line: 'L_gone', report: 5 }),
        ],
        layers: [],
    };

    it('follows each line along its branch, oriented along the flow', () => {
        const routed = routeOverflowGraph(graph, GEOMS, meta());
        const byId = new Map(routed.edges.map(r => [r.edge.id, r]));
        expect(byId.get('e1')?.points).toEqual([[0, 0], [50, 10], [100, 0]]);
        expect(byId.get('e1')?.onBranch).toBe(true);
        // L_BC is drawn C → B; the flow goes B → C.
        expect(byId.get('e2')?.points).toEqual([[100, 0], [100, 100]]);
        expect(byId.get('e2')?.angle).toBe(90);
        expect(byId.get('e1')?.widthPx).toBe(EDGE_MAX_PX);
    });

    it('draws a line the NAD lacks straight between its voltage levels, and counts the rest', () => {
        const routed = routeOverflowGraph(graph, GEOMS, meta());
        const straight = routed.edges.find(r => r.edge.id === 'e3');
        expect(straight?.points).toEqual([[0, 0], [100, 100]]);
        expect(straight?.onBranch).toBe(false);
        expect(routed.unplaced).toBe(1);
        expect(unplacedEdges(graph, meta())).toBe(1);
        expect(routed.nodes.map(n => n.node.id)).toEqual(['VL_A', 'VL_B', 'VL_C']);
    });

    it('orients by the printed flow when the graph ids are not the NAD ids', () => {
        const g: OverflowGraph = { nodes: [], layers: [], edges: [edge('e', 'x', 'y', { line: 'L_AB', report: 3 })] };
        const reversed = routeOverflowGraph(g, [geom('L_AB', ['n1', 'n2'], [[0, 0], [100, 0]], [-20, 20])], meta());
        expect(reversed.edges[0].points).toEqual([[100, 0], [0, 0]]);
        const forward = routeOverflowGraph(g, [geom('L_AB', ['n1', 'n2'], [[0, 0], [100, 0]], [20, -20])], meta());
        expect(forward.edges[0].points).toEqual([[0, 0], [100, 0]]);
    });

    it('frames the graph from the metadata', () => {
        expect(overflowGeoFitRect(graph, meta(), 0)).toEqual({ x: 0, y: 0, w: 100, h: 100 });
        expect(overflowGeoFitRect({ nodes: [], edges: [], layers: [] }, meta())).toBeNull();
    });
});

describe('dimming', () => {
    const graph: OverflowGraph = {
        nodes: [node('A'), node('B'), node('C')],
        edges: [
            edge('e1', 'A', 'B', { report: 100, is_overload: false }),
            edge('e2', 'B', 'C', { report: 5 }),
            edge('e3', 'A', 'C', { report: 2, is_overload: true }),
        ],
        layers: [
            { key: 'color:coral', label: 'Positive', section: 'Flows', swatch: 'coral', nodes: ['A', 'B'], edges: ['e1'] },
            { key: 'semantic:is_overload', label: 'Overloads', section: 'Props', swatch: 'overload', nodes: ['A', 'C'], edges: ['e3'] },
        ],
    };

    it('dims nothing with every layer ticked, everything with none, and what no layer holds', () => {
        expect(dimmedByLayers(graph, new Set(['color:coral', 'semantic:is_overload'])).edges.size).toBe(0);
        const d = dimmedByLayers(graph, new Set(['color:coral']));
        expect([...d.edges].sort()).toEqual(['e2', 'e3']);
        expect([...d.nodes]).toEqual(['C']);
        expect(dimmedByLayers(graph, new Set()).nodes.size).toBe(3);
    });

    describe('an unticked layer takes its members off, whatever else holds them', () => {
        // A —e1(neg, constrained path)— B —e2(pos, constrained path)— C —e3(neg)— D; B and D producers.
        const layered: OverflowGraph = {
            nodes: [node('A'), node('B'), node('C'), node('D')],
            edges: [edge('e1', 'A', 'B'), edge('e2', 'B', 'C'), edge('e3', 'C', 'D')],
            layers: [
                { key: 'semantic:on_constrained_path', label: 'Constrained path', section: 'Structural Paths', swatch: 'constrained-path', nodes: ['A', 'B', 'C'], edges: ['e1', 'e2'] },
                { key: 'node:prod', label: 'Production nodes', section: 'Props', swatch: 'prod-node', nodes: ['B', 'D'], edges: [] },
                { key: 'color:coral', label: 'Positive', section: 'Flow redispatch values', swatch: 'coral', nodes: ['B', 'C'], edges: ['e2'] },
                { key: 'color:blue', label: 'Negative', section: 'Flow redispatch values', swatch: 'blue', nodes: ['A', 'B', 'C', 'D'], edges: ['e1', 'e3'] },
            ],
        };
        const all = layered.layers.map(l => l.key);
        const without = (...keys: string[]) => new Set(all.filter(k => !keys.includes(k)));

        it('unticking Negative dims every negative line, the constrained path\'s too', () => {
            const d = dimmedByLayers(layered, without('color:blue'));
            expect([...d.edges].sort()).toEqual(['e1', 'e3']);
            // A and D have no lit line left; B and C keep the positive one.
            expect([...d.nodes].sort()).toEqual(['A', 'D']);
        });

        it('unticking the constrained path dims its lines, whatever their sign', () => {
            const d = dimmedByLayers(layered, without('semantic:on_constrained_path'));
            expect([...d.edges].sort()).toEqual(['e1', 'e2']);
            expect([...d.nodes].sort()).toEqual(['A', 'B']);
        });

        it('a node layer unticked dims its nodes, their lines stay', () => {
            const d = dimmedByLayers(layered, without('node:prod'));
            expect(d.edges.size).toBe(0);
            expect([...d.nodes].sort()).toEqual(['B', 'D']);
        });

        it('a node without a line goes by its layers, as a line does', () => {
            // A —e1(constrained path)— B, C —e2(antenna)— D; E on the antenna
            // without a line, F in no layer.
            const lone: OverflowGraph = {
                nodes: ['A', 'B', 'C', 'D', 'E', 'F'].map(id => node(id)),
                edges: [edge('e1', 'A', 'B'), edge('e2', 'C', 'D')],
                layers: [
                    { key: 'semantic:on_constrained_path', label: 'Constrained path', section: 'Structural Paths', swatch: 'constrained-path', nodes: ['A', 'B'], edges: ['e1'] },
                    { key: 'semantic:in_evacuation_antenna', label: 'Evacuation antennas', section: 'Structural Paths', swatch: 'antenna', nodes: ['C', 'D', 'E'], edges: ['e2'] },
                ],
            };
            const keys = lone.layers.map(l => l.key);
            expect(dimmedByLayers(lone, new Set(keys)).nodes.size).toBe(0);
            // Its layer unticked, E dims with the antenna's line; F with any.
            const antennaOff = dimmedByLayers(lone, new Set(['semantic:on_constrained_path']));
            expect([...antennaOff.edges]).toEqual(['e2']);
            expect([...antennaOff.nodes].sort()).toEqual(['C', 'D', 'E', 'F']);
            // Another layer unticked: E stays, F still dims.
            const pathOff = dimmedByLayers(lone, new Set(['semantic:in_evacuation_antenna']));
            expect([...pathOff.edges]).toEqual(['e1']);
            expect([...pathOff.nodes].sort()).toEqual(['A', 'B', 'F']);
        });
    });

    it('dims reports under the threshold, never an overload, and the nodes left with none', () => {
        const b = belowThreshold(graph, 10);
        expect([...b.edges]).toEqual(['e2']);
        expect(b.nodes.size).toBe(0);
        const all = belowThreshold({ ...graph, edges: graph.edges.slice(0, 2) }, 1000);
        expect([...all.nodes].sort()).toEqual(['A', 'B', 'C']);
        expect(belowThreshold(graph, 0).edges.size).toBe(0);
    });
});

describe('loopSelectionOf', () => {
    // Reconnecting open_1 closes A - C - B; open_2, A - C - D - B. `shared` is on both paths.
    const graph: OverflowGraph = {
        nodes: ['A', 'B', 'C', 'D'].map(id => node(id)),
        edges: [
            edge('e1', 'A', 'C', { line: 'shared', reconnection_loops: ['open_1', 'open_2'] }),
            edge('e2', 'C', 'B', { line: 'open_1', style: 'dashed', reconnection_loops: ['open_1'] }),
            edge('e3', 'C', 'D', { line: 'cd', reconnection_loops: ['open_2'] }),
            edge('e4', 'D', 'B', { line: 'open_2', style: 'dashed', reconnection_loops: ['open_2'] }),
            edge('e5', 'A', 'B', { line: 'overloaded', is_overload: true }),
        ],
        layers: [],
    };

    it('shows an open line\'s own loop', () => {
        const loop = loopSelectionOf(graph, 'e2');
        expect(loop?.lines).toEqual(['open_1']);
        expect([...loop!.edges].sort()).toEqual(['e1', 'e2']);
        expect([...loop!.nodes].sort()).toEqual(['A', 'B', 'C']);
        expect([...loopSelectionOf(graph, 'e4')!.edges].sort()).toEqual(['e1', 'e3', 'e4']);
    });

    it('shows every loop another line is on', () => {
        const loop = loopSelectionOf(graph, 'e1');
        expect(loop?.lines).toEqual(['open_1', 'open_2']);
        expect([...loop!.edges].sort()).toEqual(['e1', 'e2', 'e3', 'e4']);
    });

    it('selects nothing from a line on no loop', () => {
        expect(loopSelectionOf(graph, 'e5')).toBeNull();
        expect(loopSelectionOf(graph, 'nope')).toBeNull();
    });
});
