// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0

/**
 * Draw the overflow graph (`overflowGeo.ts`) into the N-1 NAD the Geo view
 * mounts: one `<g class="nad-overflow-geo-layer">` above the dimming rect
 * and under the action pins. Strokes are `non-scaling-stroke` (screen px,
 * like the overload halos); arrows and names are rescaled to screen px
 * whenever the view changes (`rescaleOverflowGeoLayer`). Colours live in
 * App.css (`.nad-overflow-*`), from tokens.css.
 */

import type { Point } from './branchLabels';
import type { RoutedEdge, RoutedGraph } from './overflowGeo';
import { VL_DISK_ATTR, VL_NAME_ATTR } from './vlInteractions';

const SVG_NS = 'http://www.w3.org/2000/svg';
export const OVERFLOW_GEO_LAYER_CLASS = 'nad-overflow-geo-layer';
const PINS_LAYER_SELECTOR = '.nad-action-overview-pins';

/** A node's ring, as a multiple of the NAD's voltage-level disk radius. */
const RING_RATIO = 1.3;
const HUB_RATIO = 1.75;
/** Screen px: a ring never smaller (the NAD's disks shrink to dots zoomed out), the names' font. */
const RING_MIN_PX = 7;
const LABEL_PX = 11;
/** A name's box, screen px: per character, and its height (with the gap to the next). */
const LABEL_CHAR_PX = 6.4;
const LABEL_BOX_PX = 15;
/** Halo / casing, px beyond the line. */
const OVERLOAD_HALO_PX = 14;
const LOW_MARGIN_HALO_PX = 9;
const CASING_PX = 5;
/** Width of the transparent stroke that takes the clicks on a line of a null-flow path, screen px. */
const LOOP_HIT_PX = 14;

const el = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] => {
    const e = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
    return e;
};

const pathOf = (points: readonly Point[]) =>
    points.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(2)},${y.toFixed(2)}`).join(' ');

const strokePath = (d: string, cls: string, widthPx: number) =>
    el('path', { d, class: cls, style: `stroke-width:${widthPx.toFixed(1)}px` });

const drawEdge = (r: RoutedEdge): SVGGElement => {
    const { edge } = r;
    const g = el('g', {
        class: `nad-overflow-edge nad-overflow-edge--${r.role}`,
        'data-edge-id': edge.id,
        'data-line': edge.line ?? '',
    });
    const d = pathOf(r.points);
    if (r.role === 'overload') g.appendChild(strokePath(d, 'nad-overflow-edge__halo nad-overflow-edge__halo--overload', r.widthPx + OVERLOAD_HALO_PX));
    else if (edge.is_monitored) g.appendChild(strokePath(d, 'nad-overflow-edge__halo nad-overflow-edge__halo--low-margin', r.widthPx + LOW_MARGIN_HALO_PX));
    if (edge.on_constrained_path) g.appendChild(strokePath(d, 'nad-overflow-edge__casing', r.widthPx + CASING_PX));
    const style = edge.style === 'dashed' || edge.style === 'dotted' ? ` nad-overflow-edge__line--${edge.style}` : '';
    g.appendChild(strokePath(d, `nad-overflow-edge__line${style}`, r.widthPx));
    // A line of a null-flow path: a click highlights its reconnection loop
    // (useOverflowGeoGraph), on a wider transparent stroke than the line's.
    if (edge.reconnection_loops?.length) g.appendChild(strokePath(d, 'nad-overflow-edge__hit', Math.max(LOOP_HIT_PX, r.widthPx)));
    // A chevron at mid-length, pointing along the flow; sized on rescale.
    g.appendChild(el('path', {
        class: 'nad-overflow-edge__arrow',
        d: 'M -0.9 -0.8 L 0.7 0 L -0.9 0.8 Z',
        'data-x': r.mid[0], 'data-y': r.mid[1], 'data-angle': r.angle, 'data-w': r.widthPx,
    }));
    return g;
};

/**
 * (Re)draw the overflow graph in the container's `<svg>`. A node's ring
 * hugs its voltage level's disk: `diskRadiusOf(id)` (root user units),
 * else `diskRadius`.
 */
export const applyOverflowGeoLayer = (
    container: HTMLElement | null,
    routed: RoutedGraph,
    diskRadius: number,
    diskRadiusOf: (nodeId: string) => number | null = () => null,
): void => {
    const svg = container?.querySelector<SVGSVGElement>(':scope > svg');
    if (!svg) return;
    svg.querySelectorAll(`.${OVERFLOW_GEO_LAYER_CLASS}`).forEach(e => e.remove());
    const layer = el('g', { class: OVERFLOW_GEO_LAYER_CLASS });
    const edges = el('g', { class: 'nad-overflow-geo-edges' });
    routed.edges.forEach(r => edges.appendChild(drawEdge(r)));
    const nodes = el('g', { class: 'nad-overflow-geo-nodes' });
    for (const { node, at: [x, y] } of routed.nodes) {
        const disk = diskRadiusOf(node.id) ?? diskRadius;
        const ring = disk * RING_RATIO;
        const significant = node.value !== null && Math.abs(node.value) >= 1;
        const kind = significant && (node.prod_or_load === 'prod' || node.prod_or_load === 'load') ? node.prod_or_load : 'none';
        const g = el('g', {
            class: `nad-overflow-node nad-overflow-node--${kind}${node.is_hub ? ' nad-overflow-node--hub' : ''}`,
            'data-node-id': node.id,
        });
        // The ring and the name answer like the voltage level's disk and name box (vlInteractions.ts).
        g.appendChild(el('circle', {
            class: 'nad-overflow-node__ring', cx: x, cy: y, r: ring, 'data-r': ring, [VL_DISK_ATTR]: node.id,
        }));
        if (node.is_hub) {
            g.appendChild(el('path', {
                class: 'nad-overflow-node__hub', 'data-x': x, 'data-y': y, 'data-h': disk * HUB_RATIO,
                d: diamond(x, y, disk * HUB_RATIO), [VL_DISK_ATTR]: node.id,
            }));
        }
        // Names compete for room: hubs, then the constrained path, then by production / consumption.
        const rank = (node.is_hub ? 2e9 : 0) + (node.on_constrained_path ? 1e9 : 0) + Math.abs(node.value ?? 0);
        const label = el('text', {
            class: 'nad-overflow-node__label', 'text-anchor': 'middle', 'data-x': x, 'data-y': y, 'data-rank': rank,
            [VL_NAME_ATTR]: node.id,
        });
        label.textContent = node.name;
        g.appendChild(label);
        nodes.appendChild(g);
    }
    layer.append(edges, nodes);
    svg.insertBefore(layer, svg.querySelector(PINS_LAYER_SELECTOR));
    rescaleOverflowGeoLayer(container);
};

const diamond = (x: number, y: number, h: number) => `M${x},${y - h} L${x + h},${y} L${x},${y + h} L${x - h},${y} Z`;

/** User units per screen px of the mounted view (null outside a browser layout). */
export const unitsPerPx = (svg: SVGSVGElement): number | null => {
    const ctm = typeof svg.getScreenCTM === 'function' ? svg.getScreenCTM() : null;
    const scale = ctm ? Math.hypot(ctm.a, ctm.b) : 0;
    return scale > 0 ? 1 / scale : null;
};

/**
 * Screen-constant sizes for the current view: arrows, a ring at least
 * RING_MIN_PX, and the names — placed below their ring by rank, a name
 * that would overlap one already placed left out (zoom in to read it).
 */
export const rescaleOverflowGeoLayer = (container: HTMLElement | null): void => {
    const svg = container?.querySelector<SVGSVGElement>(':scope > svg');
    const layer = svg?.querySelector(`.${OVERFLOW_GEO_LAYER_CLASS}`);
    if (!svg || !layer) return;
    const u = unitsPerPx(svg);
    if (u === null) return;
    layer.querySelectorAll<SVGPathElement>('.nad-overflow-edge__arrow').forEach(a => {
        const size = (6 + Number(a.dataset.w ?? 2) * 0.9) * u;
        a.setAttribute('transform', `translate(${a.dataset.x} ${a.dataset.y}) rotate(${a.dataset.angle}) scale(${size.toFixed(3)})`);
    });
    const ringOf = new Map<Element, number>();
    layer.querySelectorAll<SVGCircleElement>('.nad-overflow-node__ring').forEach(c => {
        const r = Math.max(Number(c.dataset.r ?? 0), RING_MIN_PX * u);
        c.setAttribute('r', r.toFixed(3));
        if (c.parentElement) ringOf.set(c.parentElement, r);
    });
    layer.querySelectorAll<SVGPathElement>('.nad-overflow-node__hub').forEach(h => {
        const ring = ringOf.get(h.parentElement as Element) ?? 0;
        const size = Math.max(Number(h.dataset.h ?? 0), ring * (HUB_RATIO / RING_RATIO));
        h.setAttribute('d', diamond(Number(h.dataset.x), Number(h.dataset.y), size));
    });
    const labels = Array.from(layer.querySelectorAll<SVGTextElement>('.nad-overflow-node__label'))
        .sort((a, b) => Number(b.dataset.rank ?? 0) - Number(a.dataset.rank ?? 0));
    const placed: [number, number, number, number][] = [];
    for (const t of labels) {
        const ring = ringOf.get(t.parentElement as Element) ?? 0;
        // In screen px (any origin): the box under the ring.
        const cx = Number(t.dataset.x) / u;
        const top = (Number(t.dataset.y) + ring) / u + 2;
        const half = ((t.textContent ?? '').length * LABEL_CHAR_PX) / 2 + 3;
        const box: [number, number, number, number] = [cx - half, top, cx + half, top + LABEL_BOX_PX];
        const free = placed.every(([x0, y0, x1, y1]) => box[2] <= x0 || box[0] >= x1 || box[3] <= y0 || box[1] >= y1);
        t.style.display = free ? '' : 'none';
        if (!free) continue;
        placed.push(box);
        t.setAttribute('x', String(t.dataset.x));
        t.setAttribute('y', String(Number(t.dataset.y) + ring + (LABEL_PX + 2) * u));
        t.setAttribute('font-size', (LABEL_PX * u).toFixed(3));
        t.setAttribute('stroke-width', (3 * u).toFixed(3));
    }
};

/** Dim the edges / nodes a layer or the report threshold leaves out. */
export const applyOverflowGeoDimming = (
    container: HTMLElement | null,
    dimmedNodes: ReadonlySet<string>,
    dimmedEdges: ReadonlySet<string>,
): void => {
    const layer = container?.querySelector(`.${OVERFLOW_GEO_LAYER_CLASS}`);
    if (!layer) return;
    layer.querySelectorAll<SVGGElement>('.nad-overflow-edge').forEach(g => {
        g.classList.toggle('is-dimmed', dimmedEdges.has(g.dataset.edgeId ?? ''));
    });
    layer.querySelectorAll<SVGGElement>('.nad-overflow-node').forEach(g => {
        g.classList.toggle('is-dimmed', dimmedNodes.has(g.dataset.nodeId ?? ''));
    });
};
