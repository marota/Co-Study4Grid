// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import OverflowGeoView from './OverflowGeoView';
import type { DiagramData, MetadataIndex, OverflowGraph } from '../types';
import { interactionLogger } from '../utils/interactionLogger';
import { DEFAULT_ACTION_OVERVIEW_FILTERS } from '../utils/actionTypes';

const getOverflowGraph = vi.fn();
vi.mock('../api', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../api')>();
    return { ...actual, api: { ...actual.api, getOverflowGraph: (file: string) => getOverflowGraph(file) } };
});

// VL_A (0,0) — VL_B (100,0); branch L_AB drawn in two halves.
const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-10 -10 120 20">
  <g class="nad-vl-nodes"><g id="n1"><circle r="5"/></g><g id="n2"><circle r="5"/></g></g>
  <g class="nad-branch-edges"><g id="e1">
    <polyline class="nad-edge-path" points="0,0 50,0"/><polyline class="nad-edge-path" points="100,0 50,0"/>
  </g></g>
</svg>`;

const META = (): MetadataIndex => {
    const nodes = [
        { equipmentId: 'VL_A', svgId: 'n1', x: 0, y: 0 },
        { equipmentId: 'VL_B', svgId: 'n2', x: 100, y: 0 },
    ];
    const edges = [{ equipmentId: 'L_AB', svgId: 'e1', node1: 'n1', node2: 'n2' }];
    return {
        nodesByEquipmentId: new Map(nodes.map(n => [n.equipmentId, n])),
        nodesBySvgId: new Map(nodes.map(n => [n.svgId, n])),
        edgesByEquipmentId: new Map(edges.map(e => [e.equipmentId, e])),
        edgesByNode: new Map(),
        textNodesBySvgId: new Map(),
    } as unknown as MetadataIndex;
};

const GRAPH: OverflowGraph = {
    nodes: [
        { id: 'VL_A', name: 'Alpha 225kV', prod_or_load: 'prod', value: 50, on_constrained_path: true, in_red_loop: false, in_evacuation_antenna: false, is_hub: false },
        { id: 'VL_B', name: 'Beta 225kV', prod_or_load: 'load', value: -20, on_constrained_path: true, in_red_loop: false, in_evacuation_antenna: false, is_hub: true },
    ],
    edges: [{
        id: 'edge1', source: 'VL_A', target: 'VL_B', line: 'L_AB', report: -40, color: 'blue', style: null,
        loading_before: null, loading_after: null, on_constrained_path: true, in_red_loop: false,
        in_evacuation_antenna: false, is_overload: false, is_monitored: false, is_extra_cut: false,
    }],
    layers: [
        { key: 'semantic:on_constrained_path', label: 'Constrained path', section: 'Structural Paths', swatch: 'constrained-path', nodes: ['VL_A', 'VL_B'], edges: ['edge1'] },
        { key: 'color:blue', label: 'Negative', section: 'Flow redispatch values', swatch: 'blue', nodes: ['VL_A', 'VL_B'], edges: ['edge1'] },
    ],
};

const N1: DiagramData = { svg: SVG, metadata: null };

const renderView = (props: Partial<React.ComponentProps<typeof OverflowGeoView>> = {}) => render(
    <OverflowGeoView
        pdfUrl="/results/pdf/Overflow_Graph_x.html"
        n1Diagram={N1}
        n1MetaIndex={META()}
        active
        monitoringFactor={0.95}
        {...props}
    />,
);

describe('OverflowGeoView', () => {
    beforeEach(() => {
        getOverflowGraph.mockReset();
        getOverflowGraph.mockResolvedValue(GRAPH);
        interactionLogger.clear();
    });

    it('reads the graph of the file the hierarchical view shows, and draws it on the NAD', async () => {
        const { container } = renderView();
        await waitFor(() => expect(container.querySelector('[data-edge-id="edge1"]')).not.toBeNull());
        expect(getOverflowGraph).toHaveBeenCalledWith('Overflow_Graph_x.html');
        const line = container.querySelector('[data-edge-id="edge1"] .nad-overflow-edge__line');
        // Along the branch, both halves joined, A → B.
        expect(line?.getAttribute('d')).toBe('M0.00,0.00 L50.00,0.00 L100.00,0.00');
        expect(container.querySelector('[data-edge-id="edge1"]')?.getAttribute('class')).toContain('--negative');
        expect(container.querySelector('[data-node-id="VL_A"]')?.getAttribute('class')).toContain('--prod');
        expect(container.querySelector('[data-node-id="VL_B"] .nad-overflow-node__hub')).not.toBeNull();
        // The NAD under it is dimmed.
        expect(container.querySelector('.nad-overview-dim-rect')).not.toBeNull();
    });

    it('lists the recommender layers; unticking one dims what it alone holds, and is logged', async () => {
        const { container } = renderView();
        await screen.findByTestId('overflow-geo-layers');
        expect(screen.getByText('Constrained path')).toBeInTheDocument();
        fireEvent.click(container.querySelector('input[data-layer="color:blue"]') as HTMLInputElement);
        // Still on the constrained path: not dimmed.
        expect(container.querySelector('[data-edge-id="edge1"]')?.classList.contains('is-dimmed')).toBe(false);
        fireEvent.click(container.querySelector('input[data-layer="semantic:on_constrained_path"]') as HTMLInputElement);
        expect(container.querySelector('[data-edge-id="edge1"]')?.classList.contains('is-dimmed')).toBe(true);
        const toggles = interactionLogger.getLog().filter(e => e.type === 'overflow_layer_toggled');
        expect(toggles.at(-1)?.details).toEqual({ key: 'semantic:on_constrained_path', label: 'Constrained path', visible: false });
        fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
        expect(container.querySelectorAll('.is-dimmed')).toHaveLength(0);
        expect(interactionLogger.getLog().some(e => e.type === 'overflow_select_all_layers')).toBe(true);
    });

    it('dims the reports under the threshold', async () => {
        const big = { ...GRAPH.edges[0], id: 'edge2', source: 'VL_B', target: 'VL_A', line: null, report: 300 };
        getOverflowGraph.mockResolvedValue({ ...GRAPH, edges: [...GRAPH.edges, big] });
        const { container } = renderView();
        await screen.findByTestId('overflow-geo-layers');
        fireEvent.change(screen.getByLabelText('Dim reports under (MW)'), { target: { value: '41' } });
        expect(container.querySelector('[data-edge-id="edge1"]')?.classList.contains('is-dimmed')).toBe(true);
        expect(container.querySelector('[data-edge-id="edge2"]')?.classList.contains('is-dimmed')).toBe(false);
        expect(screen.getByText('41 MW')).toBeInTheDocument();
    });

    it('shows the action pins when asked, and toggles them like the hierarchical view', async () => {
        const onPinsToggle = vi.fn();
        const pins = [{ actionId: 'act1', substation: 'VL_B', nodeCandidates: ['VL_B'], label: '90%', severity: 'green' as const, isSelected: false, isRejected: false }];
        const { container, rerender } = renderView({ pins, pinsEnabled: false, onPinsToggle });
        await screen.findByTestId('overflow-geo-layers');
        expect(container.querySelector('.nad-action-overview-pins')).toBeNull();
        fireEvent.click(screen.getByTestId('overflow-geo-pins-toggle'));
        expect(onPinsToggle).toHaveBeenCalledWith(true);
        expect(interactionLogger.getLog().find(e => e.type === 'overflow_pins_toggled')?.details).toEqual({ enabled: true });
        rerender(
            <OverflowGeoView pdfUrl="/results/pdf/Overflow_Graph_x.html" n1Diagram={N1} n1MetaIndex={META()}
                active monitoringFactor={0.95} pins={pins} pinsEnabled onPinsToggle={onPinsToggle} />,
        );
        await waitFor(() => expect(container.querySelector('.nad-action-overview-pins')).not.toBeNull());
    });

    it('sets the shared Show unsimulated / Combined only filters, as the overview does, only while the pins are on', async () => {
        const onOverviewFiltersChange = vi.fn();
        const pins = [{ actionId: 'act1', substation: 'VL_B', nodeCandidates: ['VL_B'], label: '90%', severity: 'green' as const, isSelected: false, isRejected: false }];
        const overviewFilters = { ...DEFAULT_ACTION_OVERVIEW_FILTERS, showCombinedOnly: true };
        const { rerender } = renderView({ pins, pinsEnabled: false, onPinsToggle: vi.fn(), overviewFilters, onOverviewFiltersChange });
        expect(await screen.findByTestId('overflow-geo-show-unsimulated')).toBeDisabled();
        expect(screen.getByTestId('overflow-geo-combined-only')).toBeChecked();
        rerender(
            <OverflowGeoView pdfUrl="/results/pdf/Overflow_Graph_x.html" n1Diagram={N1} n1MetaIndex={META()}
                active monitoringFactor={0.95} pins={pins} pinsEnabled onPinsToggle={vi.fn()}
                overviewFilters={overviewFilters} onOverviewFiltersChange={onOverviewFiltersChange} />,
        );
        fireEvent.click(screen.getByTestId('overflow-geo-show-unsimulated'));
        expect(onOverviewFiltersChange).toHaveBeenLastCalledWith({ ...overviewFilters, showUnsimulated: true });
        fireEvent.click(screen.getByTestId('overflow-geo-combined-only'));
        expect(onOverviewFiltersChange).toHaveBeenLastCalledWith({ ...overviewFilters, showCombinedOnly: false });
        const log = interactionLogger.getLog();
        expect(log.find(e => e.type === 'overview_unsimulated_toggled')?.details).toEqual({ enabled: true });
        expect(log.find(e => e.type === 'overview_filter_changed')?.details).toEqual({ kind: 'combined_only', enabled: false });
    });

    it('greys the pins toggle while there is no action to pin', async () => {
        renderView({ pins: [], onPinsToggle: vi.fn() });
        expect(await screen.findByTestId('overflow-geo-pins-toggle')).toBeDisabled();
    });

    it('says why the map is empty', async () => {
        getOverflowGraph.mockRejectedValue(new Error('No overflow graph in this file'));
        renderView();
        expect(await screen.findByText(/Overflow graph unavailable: No overflow graph/)).toBeInTheDocument();
        renderView({ n1Diagram: null, pdfUrl: '/results/pdf/other.html' });
        expect(screen.getByText('The N-1 network diagram is not loaded yet.')).toBeInTheDocument();
    });
});
