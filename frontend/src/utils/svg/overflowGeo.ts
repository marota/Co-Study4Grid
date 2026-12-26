// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0

/**
 * The overflow graph placed on the N-1 network diagram (the Overflow
 * Analysis & Actions tab's Geo view, under its action pins) — pure data, no DOM:
 *
 * - each edge follows the branch the NAD draws for its line (`line` =
 *   the branch id), oriented along the flow, else a straight segment
 *   between its two voltage levels;
 * - its width grows as the square root of the report, in screen px;
 * - each node sits on its voltage level's disk;
 * - the recommender viewer's layers dim what they leave out: an unticked
 *   layer takes its members off, whatever else holds them (`dimmedByLayers`).
 *
 * Drawn by `overflowGeoRender.ts`; see docs/features/interactive-overflow-analysis.md.
 */

import type { MetadataIndex, OverflowGraph, OverflowGraphEdge, OverflowGraphNode, ViewBox } from '../../types';
import type { BranchGeometry, Point } from './branchLabels';
import { pushEquipmentPoints } from './fitRect';

export type OverflowEdgeRole = 'overload' | 'positive' | 'negative' | 'null' | 'antenna';

/** Edge width, screen px: MIN + (MAX − MIN) · sqrt(|report| / max |report|). */
export const EDGE_MIN_PX = 2;
export const EDGE_MAX_PX = 12;

export interface RoutedEdge {
    edge: OverflowGraphEdge;
    role: OverflowEdgeRole;
    /** Root user units, source → target. */
    points: Point[];
    /** Follows the NAD's branch (false: a straight segment between its voltage levels). */
    onBranch: boolean;
    widthPx: number;
    /** Half-way along the path, and the direction there (degrees, y down). */
    mid: Point;
    angle: number;
}

export interface PlacedNode {
    node: OverflowGraphNode;
    at: Point;
}

export interface RoutedGraph {
    edges: RoutedEdge[];
    nodes: PlacedNode[];
    /** Edges with neither a branch on the NAD nor both voltage levels on it. */
    unplaced: number;
}

/** `/results/pdf/<file>` → `<file>` (the name /api/overflow-graph reads). */
export const overflowFileOf = (pdfUrl: string | null | undefined): string | null => {
    if (!pdfUrl) return null;
    const tail = pdfUrl.includes('/results/pdf/') ? pdfUrl.split('/results/pdf/')[1] : pdfUrl.split('/').pop();
    return tail ? decodeURIComponent(tail) : null;
};

/** The recommender draws the overloaded line black, flagged `is_overload` or not. */
export const edgeRole = (edge: OverflowGraphEdge): OverflowEdgeRole => {
    if (edge.is_overload || edge.color === 'black') return 'overload';
    switch (edge.color) {
        case 'darkgoldenrod': return 'antenna';
        case 'coral': return 'positive';
        case 'blue': return 'negative';
        case 'dimgray': case 'gray': case 'grey': return 'null';
    }
    if (edge.report !== null && edge.report !== 0) return edge.report > 0 ? 'positive' : 'negative';
    return 'null';
};

/** A line's report in the overflow graph, and how the graph draws it. */
export interface OverflowReport {
    report: number | null;
    role: OverflowEdgeRole;
}

/** The graph's reports by the branch id each line is (the SLD's Overflow graph mode). */
export const overflowReportsOf = (graph: OverflowGraph): Record<string, OverflowReport> => {
    const reports: Record<string, OverflowReport> = {};
    for (const edge of graph.edges) {
        if (edge.line && !(edge.line in reports)) reports[edge.line] = { report: edge.report, role: edgeRole(edge) };
    }
    return reports;
};

export const edgeWidthPx = (report: number | null, maxReport: number): number => {
    if (report === null || !(maxReport > 0)) return EDGE_MIN_PX;
    const ratio = Math.min(1, Math.abs(report) / maxReport);
    return EDGE_MIN_PX + (EDGE_MAX_PX - EDGE_MIN_PX) * Math.sqrt(ratio);
};

const segLength = (a: Point, b: Point) => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** The point half-way along a polyline, and its direction there. */
export const halfWay = (points: readonly Point[]): { at: Point; angle: number } => {
    if (points.length < 2) return { at: points[0] ?? [0, 0], angle: 0 };
    const total = points.slice(1).reduce((s, p, i) => s + segLength(points[i], p), 0);
    let left = total / 2;
    for (let i = 1; i < points.length; i++) {
        const [a, b] = [points[i - 1], points[i]];
        const len = segLength(a, b);
        if (len >= left || i === points.length - 1) {
            const t = len > 0 ? Math.min(1, left / len) : 0;
            const at: Point = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
            return { at, angle: (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI };
        }
        left -= len;
    }
    return { at: points[0], angle: 0 };
};

/**
 * Place the graph on the NAD. A branch runs end 1 → end 2: it is reversed
 * when its end 1 is the edge's target (by voltage-level id), else — ids
 * that do not match — when the power printed at end 1 enters the branch.
 */
export const routeOverflowGraph = (
    graph: OverflowGraph,
    geoms: readonly BranchGeometry[],
    metaIndex: MetadataIndex,
): RoutedGraph => {
    const geomById = new Map(geoms.map(g => [g.id, g]));
    const vlOf = (nodeSvgId: string) => metaIndex.nodesBySvgId.get(nodeSvgId)?.equipmentId;
    const nodeAt = (id: string): Point | null => {
        const n = metaIndex.nodesByEquipmentId.get(id);
        return n && Number.isFinite(n.x) && Number.isFinite(n.y) ? [n.x, n.y] : null;
    };
    const maxReport = graph.edges.reduce((m, e) => Math.max(m, Math.abs(e.report ?? 0)), 0);
    const inferred = new Map<string, Point>();
    const edges: RoutedEdge[] = [];
    let unplaced = 0;

    for (const edge of graph.edges) {
        const geom = edge.line ? geomById.get(edge.line) : undefined;
        let points: Point[] | null = null;
        if (geom && geom.path.length >= 2) {
            const [end1, end2] = [vlOf(geom.nodes[0]), vlOf(geom.nodes[1])];
            let reversed: boolean;
            if (end1 === edge.source || end2 === edge.target) reversed = false;
            else if (end1 === edge.target || end2 === edge.source) reversed = true;
            else reversed = (geom.mw[0] ?? 0) < 0;
            // The two halves meet at the middle: one point there, not two.
            const path = geom.path.filter((pt, i) => i === 0 || pt[0] !== geom.path[i - 1][0] || pt[1] !== geom.path[i - 1][1]);
            points = reversed ? path.reverse() : path;
        } else {
            const [s, t] = [nodeAt(edge.source), nodeAt(edge.target)];
            if (s && t) points = [s, t];
        }
        if (!points) { unplaced++; continue; }
        if (!inferred.has(edge.source)) inferred.set(edge.source, points[0]);
        if (!inferred.has(edge.target)) inferred.set(edge.target, points[points.length - 1]);
        const { at, angle } = halfWay(points);
        edges.push({
            edge, role: edgeRole(edge), points, onBranch: !!geom,
            widthPx: edgeWidthPx(edge.report, maxReport), mid: at, angle,
        });
    }

    const nodes: PlacedNode[] = [];
    for (const node of graph.nodes) {
        const at = nodeAt(node.id) ?? inferred.get(node.id);
        if (at) nodes.push({ node, at });
    }
    return { edges, nodes, unplaced };
};

/** The reconnection loop(s) a click on a line of a null-flow path selects. */
export interface LoopSelection {
    /** The edge clicked. */
    edgeId: string;
    /** The open lines whose loops are shown. */
    lines: string[];
    /** The lines and voltage levels of those loops. */
    edges: Set<string>;
    nodes: Set<string>;
}

/**
 * The loops a click on `edgeId` shows: each line of a null-flow path names,
 * in `reconnection_loops`, the open lines whose reconnection makes that path
 * a loop. An open line shows its own loop; any other line, every loop it is
 * on. Null for a line on none.
 */
export const loopSelectionOf = (graph: OverflowGraph, edgeId: string): LoopSelection | null => {
    const clicked = graph.edges.find(e => e.id === edgeId);
    const loops = clicked?.reconnection_loops ?? [];
    if (!clicked || !loops.length) return null;
    const lines = clicked.line && loops.includes(clicked.line) ? [clicked.line] : loops;
    const edges = new Set<string>();
    const nodes = new Set<string>();
    for (const e of graph.edges) {
        if (!(e.reconnection_loops ?? []).some(l => lines.includes(l))) continue;
        edges.add(e.id);
        nodes.add(e.source);
        nodes.add(e.target);
    }
    return { edgeId, lines, edges, nodes };
};

/** Edges with neither a branch on the NAD nor both voltage levels on it (left off the map). */
export const unplacedEdges = (graph: OverflowGraph, metaIndex: MetadataIndex): number =>
    graph.edges.filter(e => !(e.line && metaIndex.edgesByEquipmentId.has(e.line))
        && !(metaIndex.nodesByEquipmentId.has(e.source) && metaIndex.nodesByEquipmentId.has(e.target))).length;

/**
 * An unticked layer takes its members off, whatever else holds them: a line
 * stays lit only while every layer it belongs to is ticked — untick Negative
 * and every negative line dims, the constrained path's too. The lines'
 * layers list their ends among their nodes, so a node goes by its lines
 * instead: it stays lit while one of them does and its own node layers
 * (hubs, production, consumption — layers of nodes only) are ticked; a node
 * without a line goes by its layers, as a line does. With every layer
 * ticked nothing dims; what no layer holds dims as soon as one is
 * unticked. The recommender's viewer lit an element while ONE of its
 * layers was ticked; the hierarchical view gets this rule too
 * (overflow_readability.py).
 */
export const dimmedByLayers = (
    graph: OverflowGraph,
    ticked: ReadonlySet<string>,
): { nodes: Set<string>; edges: Set<string> } => {
    const nodes = new Set<string>();
    const edges = new Set<string>();
    if (graph.layers.every(l => ticked.has(l.key))) return { nodes, edges };
    const offEdges = new Set<string>();
    const heldEdges = new Set<string>();
    const offNodes = new Set<string>();
    const offHeldNodes = new Set<string>();
    const heldNodes = new Set<string>();
    for (const layer of graph.layers) {
        const off = !ticked.has(layer.key);
        layer.edges.forEach(id => { heldEdges.add(id); if (off) offEdges.add(id); });
        layer.nodes.forEach(id => {
            heldNodes.add(id);
            if (off) offHeldNodes.add(id);
            if (off && layer.edges.length === 0) offNodes.add(id);
        });
    }
    const ends = new Set<string>();
    const litEnds = new Set<string>();
    for (const e of graph.edges) {
        ends.add(e.source);
        ends.add(e.target);
        if (offEdges.has(e.id) || !heldEdges.has(e.id)) {
            edges.add(e.id);
        } else {
            litEnds.add(e.source);
            litEnds.add(e.target);
        }
    }
    for (const n of graph.nodes) {
        const stranded = ends.has(n.id)
            ? !litEnds.has(n.id)
            : !heldNodes.has(n.id) || offHeldNodes.has(n.id);
        if (stranded || offNodes.has(n.id)) nodes.add(n.id);
    }
    return { nodes, edges };
};

/** Edges whose |report| is under `thresholdMw` (an overload never), and the nodes all of whose edges are. */
export const belowThreshold = (
    graph: OverflowGraph,
    thresholdMw: number,
): { nodes: Set<string>; edges: Set<string> } => {
    const edges = new Set<string>();
    const nodes = new Set<string>();
    if (!(thresholdMw > 0)) return { nodes, edges };
    for (const e of graph.edges) {
        if (edgeRole(e) !== 'overload' && e.report !== null && Math.abs(e.report) < thresholdMw) edges.add(e.id);
    }
    const kept = new Set<string>();
    for (const e of graph.edges) if (!edges.has(e.id)) { kept.add(e.source); kept.add(e.target); }
    const touched = new Set(graph.edges.flatMap(e => [e.source, e.target]));
    graph.nodes.forEach(n => { if (touched.has(n.id) && !kept.has(n.id)) nodes.add(n.id); });
    return { nodes, edges };
};

/**
 * The view framing the whole graph — its lines' branches and its voltage
 * levels on the NAD — with a margin (null: none of it on the NAD). Read
 * from the metadata, so known before the diagram is mounted.
 */
export const overflowGeoFitRect = (graph: OverflowGraph, metaIndex: MetadataIndex, padRatio = 0.08): ViewBox | null => {
    const xs: number[] = [];
    const ys: number[] = [];
    graph.edges.forEach(e => { if (e.line) pushEquipmentPoints(metaIndex, e.line, xs, ys); });
    graph.nodes.forEach(n => pushEquipmentPoints(metaIndex, n.id, xs, ys));
    if (!xs.length) return null;
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const pad = Math.max(x1 - x0, y1 - y0, 1) * padRatio;
    return { x: x0 - pad, y: y0 - pad, w: x1 - x0 + 2 * pad, h: y1 - y0 + 2 * pad };
};
