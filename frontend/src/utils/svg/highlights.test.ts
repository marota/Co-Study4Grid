// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0

import { describe, it, expect } from 'vitest';
import { applyContingencyHighlight, applyInspectedOutline, applyOverloadedHighlights } from './highlights';
import { buildMetadataIndex } from './metadataIndex';

const META = buildMetadataIndex({
    nodes: [{ equipmentId: 'VLA', svgId: '0', x: 0, y: 0 }, { equipmentId: 'VLB', svgId: '1', x: 100, y: 0 }],
    edges: [
        { equipmentId: 'LINE_X', svgId: '10', node1: '0', node2: '1' },
        { equipmentId: 'LINE_Y', svgId: '11', node1: '0', node2: '1' },
    ],
})!;

const diagram = (): HTMLElement => {
    const div = document.createElement('div');
    div.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg">
        <g class="nad-vl-nodes"><g id="0"><circle id="2" r="27"/></g><g id="1"><circle id="3" r="28"/></g></g>
        <g class="nad-branch-edges">
            <g id="10" class="nad-delta-positive"><polyline points="0,0 100,0"/></g>
            <g id="11" class="nad-loading-over"><polyline points="0,9 100,9"/></g>
        </g>
    </svg>`;
    return div;
};
const outline = (container: HTMLElement) => [...container.querySelectorAll('.nad-inspected')];
/** What is outlined: the shape both its strokes copy. */
const shapeOf = (container: HTMLElement) => {
    const [rim, core] = outline(container).map(el => el.innerHTML);
    expect(core).toBe(rim);
    return rim;
};

describe('applyInspectedOutline', () => {
    it('draws two strokes under the element, over the halos of a constraint and of the contingency', () => {
        const container = diagram();
        applyInspectedOutline(container, META, 'LINE_X');
        applyOverloadedHighlights(container, META, ['LINE_X']);
        applyContingencyHighlight(container, META, 'LINE_X');
        applyInspectedOutline(container, META, 'LINE_X');
        const layer = container.querySelector('svg')!.firstElementChild!;
        expect(layer.id).toBe('nad-background-layer');
        expect([...layer.children].map(el => ['nad-contingency-highlight', 'nad-overloaded', 'nad-inspected--core', 'nad-inspected']
            .find(cls => el.classList.contains(cls)))).toEqual([
            'nad-contingency-highlight', 'nad-overloaded', 'nad-inspected', 'nad-inspected--core',
        ]);
    });

    it('leaves the element as it is: the copies take neither its colours nor an id', () => {
        for (const [id, svgId] of [['LINE_X', '10'], ['LINE_Y', '11'], ['VLA', '0']]) {
            const container = diagram();
            const before = container.querySelector(`[id="${svgId}"]`)!.outerHTML;
            applyInspectedOutline(container, META, id);
            expect(container.querySelector(`[id="${svgId}"]`)!.outerHTML).toBe(before);
            expect(outline(container)).toHaveLength(2);
            for (const copy of outline(container)) {
                expect(copy.id).toBe('');
                expect(copy.querySelector('[id]')).toBeNull();
                expect(copy.getAttribute('class')).not.toMatch(/nad-(delta|loading)-/);
            }
        }
    });

    it('is one at a time: it moves to the next element, a voltage level too, and goes with it', () => {
        const container = diagram();
        applyInspectedOutline(container, META, 'LINE_X');
        expect(shapeOf(container)).toContain('0,0 100,0');
        applyInspectedOutline(container, META, 'VLB');
        expect(outline(container)).toHaveLength(2);
        expect(shapeOf(container)).toContain('r="28"');
        applyInspectedOutline(container, META, null);
        expect(outline(container)).toHaveLength(0);
    });

    it('draws nothing for an element the diagram does not have', () => {
        const container = diagram();
        applyInspectedOutline(container, META, 'LINE_X');
        applyInspectedOutline(container, META, 'GEN');
        expect(outline(container)).toHaveLength(0);
        applyInspectedOutline(container, null, 'LINE_X');
        applyInspectedOutline(null, META, 'LINE_X');
        expect(outline(container)).toHaveLength(0);
    });
});
