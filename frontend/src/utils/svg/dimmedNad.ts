// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0

import type { ViewBox } from '../../types';
import { resetFlowVisuals } from './loadingVisuals';
import { removeActionPinLayers } from './actionPinRender';
import { removeInspectedOutline } from './highlights';

/**
 * A copy of the N-1 network diagram, dimmed, for a view that draws over
 * it — the Action overview's pins, the Overflow tab's Geo graph.
 *
 * `svgSource` is the N-1 tab's SVG: a string, or the element the tab has
 * mounted (svgPatch DOM recycling) — cloned then, never adopted, without
 * the tab's Impacts / Loading decoration nor its inspected element's
 * outline. The mounted element carries the tab's current zoom in its
 * `viewBox` (usePanZoom writes it there, zoomed on the contingency): pass the
 * diagram's own `fullViewBox` so the clone gets it back and the dimming
 * covers the whole network, not that zoom.
 *
 * The dimming is a semi-transparent `<rect class="nad-overview-dim-rect">`
 * appended after the NAD content (10 % beyond the viewBox for pan
 * overshoot) rather than `opacity` on the content: per-child opacity
 * makes Chrome composite each child on its own (~25-31 s on large grids).
 * Back to front: anything inserted at the start, the NAD, the rect, then
 * the layers appended after it.
 */
export const prepareDimmedNad = (
    svgSource: string | SVGSVGElement | null | undefined,
    fullViewBox?: ViewBox | null,
): SVGSVGElement | null => {
    if (!svgSource) return null;
    let svg: SVGSVGElement | null;
    if (typeof svgSource === 'string') {
        const doc = new DOMParser().parseFromString(svgSource, 'image/svg+xml');
        svg = doc.querySelector('svg');
    } else {
        svg = svgSource.cloneNode(true) as SVGSVGElement;
        resetFlowVisuals(svg);
        // The Contingency tab's own pins: this view draws its own.
        removeActionPinLayers(svg);
        removeInspectedOutline(svg);
    }
    if (!svg || svg.nodeName !== 'svg') return null;
    if (fullViewBox) {
        svg.setAttribute('viewBox', `${fullViewBox.x} ${fullViewBox.y} ${fullViewBox.w} ${fullViewBox.h}`);
    }

    // Fill the container; the viewBox is all usePanZoom moves.
    svg.setAttribute('width', '100%');
    svg.setAttribute('height', '100%');
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    // jsdom's DOMParser elements lack `.style`; browsers always have it.
    if (svg.style) {
        svg.style.width = '100%';
        svg.style.height = '100%';
    }

    const parts = (svg.getAttribute('viewBox') ?? '').split(/[\s,]+/).map(Number);
    if (parts.length === 4 && parts.every(Number.isFinite)) {
        const dimRect = svg.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'rect');
        dimRect.setAttribute('class', 'nad-overview-dim-rect');
        const margin = Math.max(parts[2], parts[3]) * 0.1;
        dimRect.setAttribute('x', String(parts[0] - margin));
        dimRect.setAttribute('y', String(parts[1] - margin));
        dimRect.setAttribute('width', String(parts[2] + 2 * margin));
        dimRect.setAttribute('height', String(parts[3] + 2 * margin));
        dimRect.setAttribute('fill', 'white');
        dimRect.setAttribute('opacity', '0.65');
        // Clicks pass through to the layers above or the NAD below.
        dimRect.setAttribute('pointer-events', 'none');
        svg.appendChild(dimRect);
    }
    svg.classList.add('nad-overview-dimmed');
    return svg;
};
