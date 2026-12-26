// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import OverflowGeoView from './OverflowGeoView';
import type { ActionDetail, DiagramData, MetadataIndex, OverflowGraph } from '../types';
import { interactionLogger } from '../utils/interactionLogger';
import { DEFAULT_ACTION_OVERVIEW_FILTERS } from '../utils/actionTypes';

const labelLayerProps = vi.hoisted(() => [] as Array<{ values?: boolean }>);
vi.mock('./BranchLabelLayer', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./BranchLabelLayer')>()),
    default: (props: { values?: boolean }) => { labelLayerProps.push(props); return null; },
}));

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

// A load shedding at VL_B: pinned on its voltage level.
const ACTIONS: Record<string, ActionDetail> = {
    act1: {
        description_unitaire: 'shed', rho_before: null, rho_after: null, max_rho: 0.9, max_rho_line: 'L_AB', is_rho_reduction: true,
        load_shedding_details: [{ load_name: 'LOAD_B', voltage_level_id: 'VL_B', shedded_mw: 10 }],
    } as ActionDetail,
};

const baseProps = (): React.ComponentProps<typeof OverflowGeoView> => ({
    pdfUrl: '/results/pdf/Overflow_Graph_x.html',
    n1Diagram: N1,
    n1MetaIndex: META(),
    visible: true,
    monitoringFactor: 0.95,
    onActionSelect: vi.fn(),
    contingency: null,
    overloadedLines: [],
    inspectableItems: [],
});

const renderView = (props: Partial<React.ComponentProps<typeof OverflowGeoView>> = {}) => render(
    <OverflowGeoView {...baseProps()} {...props} />,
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

    it('lists the recommender layers; unticking one dims what it holds, whatever else does, and is logged', async () => {
        const { container } = renderView();
        // The panel shows the pins before the graph: wait for the graph's layers.
        expect(await screen.findByText('Constrained path')).toBeInTheDocument();
        const edge1 = () => container.querySelector('[data-edge-id="edge1"]')?.classList.contains('is-dimmed');
        fireEvent.click(container.querySelector('input[data-layer="color:blue"]') as HTMLInputElement);
        // On the constrained path, still ticked: dimmed all the same.
        expect(edge1()).toBe(true);
        fireEvent.click(container.querySelector('input[data-layer="color:blue"]') as HTMLInputElement);
        expect(edge1()).toBe(false);
        fireEvent.click(container.querySelector('input[data-layer="semantic:on_constrained_path"]') as HTMLInputElement);
        expect(edge1()).toBe(true);
        const toggles = interactionLogger.getLog().filter(e => e.type === 'overflow_layer_toggled');
        expect(toggles.at(-1)?.details).toEqual({ key: 'semantic:on_constrained_path', label: 'Constrained path', visible: false });
        fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
        expect(container.querySelectorAll('.is-dimmed')).toHaveLength(0);
        expect(interactionLogger.getLog().some(e => e.type === 'overflow_select_all_layers')).toBe(true);
    });

    it('keys the constrained path in the colours of its lines: the overload black, the negative reports blue', async () => {
        const { container } = renderView();
        await screen.findByText('Constrained path');
        const swatch = container.querySelector('input[data-layer="semantic:on_constrained_path"] + span') as HTMLElement;
        expect(swatch.getAttribute('style')).toContain(
            'linear-gradient(90deg, var(--signal-overflow-overload-line) 50%, var(--signal-delta-negative) 50%)',
        );
    });

    it('opens the SLD of a voltage level from its name (one click) or its ring (double-click)', async () => {
        const onVlOpen = vi.fn();
        const { container } = renderView({ onVlOpen });
        await waitFor(() => expect(container.querySelector('[data-node-id="VL_B"] .nad-overflow-node__label')).not.toBeNull());
        const name = container.querySelector('[data-node-id="VL_B"] .nad-overflow-node__label') as Element;
        fireEvent.mouseDown(name);
        fireEvent.click(name);
        expect(onVlOpen).toHaveBeenCalledTimes(1);
        expect(onVlOpen).toHaveBeenLastCalledWith('VL_B');
        // The ring answers as the disk: a click selects (zooms), a double-click opens the SLD.
        const ring = container.querySelector('[data-node-id="VL_A"] .nad-overflow-node__ring') as Element;
        fireEvent.mouseDown(ring);
        fireEvent.doubleClick(ring);
        expect(onVlOpen).toHaveBeenCalledTimes(2);
        expect(onVlOpen).toHaveBeenLastCalledWith('VL_A');
        const opened = interactionLogger.getLog().filter(e => e.type === 'overflow_node_double_clicked');
        expect(opened.map(e => e.details)).toEqual([{ name: 'VL_B' }, { name: 'VL_A' }]);
    });

    it('labels the graph\'s lines unless the Values switch is off', () => {
        const { rerender } = render(<OverflowGeoView {...baseProps()} />);
        expect(labelLayerProps.at(-1)?.values).toBe(true);
        rerender(<OverflowGeoView {...baseProps()} values={false} />);
        expect(labelLayerProps.at(-1)?.values).toBe(false);
    });

    it('dims the reports under the threshold', async () => {
        const big = { ...GRAPH.edges[0], id: 'edge2', source: 'VL_B', target: 'VL_A', line: null, report: 300 };
        getOverflowGraph.mockResolvedValue({ ...GRAPH, edges: [...GRAPH.edges, big] });
        const { container } = renderView();
        fireEvent.change(await screen.findByLabelText('Dim reports under (MW)'), { target: { value: '41' } });
        expect(container.querySelector('[data-edge-id="edge1"]')?.classList.contains('is-dimmed')).toBe(true);
        expect(container.querySelector('[data-edge-id="edge2"]')?.classList.contains('is-dimmed')).toBe(false);
        expect(screen.getByText('41 MW')).toBeInTheDocument();
    });

    it('lights the reconnection loop of a line of a null-flow path, dims the rest, and lets it go', async () => {
        const open = {
            ...GRAPH.edges[0], id: 'edge2', source: 'VL_B', target: 'VL_A', line: 'OPEN_BA', report: 0,
            color: 'coral', style: 'dashed', on_constrained_path: false, reconnection_loops: ['OPEN_BA'],
        };
        getOverflowGraph.mockResolvedValue({ ...GRAPH, edges: [...GRAPH.edges, open] });
        const { container } = renderView({ displayName: (id: string) => (id === 'OPEN_BA' ? 'Beta — Alpha' : id) });
        const hit = await waitFor(() => {
            const el = container.querySelector('[data-edge-id="edge2"] .nad-overflow-edge__hit');
            expect(el).not.toBeNull();
            return el as Element;
        });
        // A line on no loop has no hit stroke.
        expect(container.querySelector('[data-edge-id="edge1"] .nad-overflow-edge__hit')).toBeNull();
        const dimmed = (id: string) => container.querySelector(`[data-edge-id="${id}"]`)?.classList.contains('is-dimmed');
        const chip = () => screen.queryByTestId('overflow-geo-loop-chip');
        const click = (el: Element) => { fireEvent.mouseDown(el); fireEvent.click(el); };

        // Its report (0 MW) is under the threshold, yet a selected loop stays lit.
        fireEvent.change(await screen.findByLabelText('Dim reports under (MW)'), { target: { value: '10' } });
        click(hit);
        expect(dimmed('edge2')).toBe(false);
        expect(dimmed('edge1')).toBe(true);
        expect(chip()).toHaveTextContent('Reconnection loop: Beta — Alpha · 1 line');
        expect(interactionLogger.getLog().find(e => e.type === 'overflow_loop_selected')?.details)
            .toEqual({ line: 'OPEN_BA', loops: ['OPEN_BA'] });

        fireEvent.click(screen.getByTestId('overflow-geo-loop-clear'));
        expect(chip()).toBeNull();
        expect(dimmed('edge2')).toBe(true);   // the threshold again
        click(hit);
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(chip()).toBeNull();
        click(hit);
        click(hit);   // a second click on the line
        expect(chip()).toBeNull();
        click(hit);
        click(container.querySelector('.nad-overview-dim-rect') as Element);   // empty space
        expect(chip()).toBeNull();
        expect(interactionLogger.getLog().filter(e => e.type === 'overflow_loop_cleared').map(e => e.details))
            .toEqual([{ reason: 'show_all' }, { reason: 'escape' }, { reason: 'same_line' }, { reason: 'empty_space' }]);
    });

    it('pins the actions by default, and toggles them like the hierarchical view', async () => {
        const onPinsToggle = vi.fn();
        const { container, rerender } = renderView({ actions: ACTIONS, onPinsToggle });
        await screen.findByTestId('overflow-geo-layers');
        expect(container.querySelector('.nad-action-overview-pin[data-action-id="act1"]')).not.toBeNull();
        rerender(<OverflowGeoView {...baseProps()} actions={ACTIONS} pinsEnabled={false} onPinsToggle={onPinsToggle} />);
        expect(container.querySelector('.nad-action-overview-pin')).toBeNull();
        fireEvent.click(screen.getByTestId('overflow-geo-pins-toggle'));
        expect(onPinsToggle).toHaveBeenCalledWith(true);
        expect(interactionLogger.getLog().find(e => e.type === 'overflow_pins_toggled')?.details).toEqual({ enabled: true });
    });

    it('sets the shared Show unsimulated / Combined only filters, as the overview did, only while the pins are on', async () => {
        const onFiltersChange = vi.fn();
        const filters = { ...DEFAULT_ACTION_OVERVIEW_FILTERS, showCombinedOnly: true };
        const input = (testId: string) => screen.getByTestId(testId).querySelector('input') as HTMLInputElement;
        const { rerender } = renderView({ actions: ACTIONS, pinsEnabled: false, onPinsToggle: vi.fn(), filters, onFiltersChange });
        await screen.findByTestId('overflow-geo-layers');
        expect(input('filter-show-unsimulated')).toBeDisabled();
        expect(input('filter-combined-only')).toBeChecked();
        rerender(<OverflowGeoView {...baseProps()} actions={ACTIONS} onPinsToggle={vi.fn()} filters={filters} onFiltersChange={onFiltersChange} />);
        fireEvent.click(input('filter-show-unsimulated'));
        expect(onFiltersChange).toHaveBeenLastCalledWith({ ...filters, showUnsimulated: true });
        fireEvent.click(input('filter-combined-only'));
        expect(onFiltersChange).toHaveBeenLastCalledWith({ ...filters, showCombinedOnly: false });
        const log = interactionLogger.getLog();
        expect(log.find(e => e.type === 'overview_unsimulated_toggled')?.details).toEqual({ enabled: true });
        expect(log.find(e => e.type === 'overview_filter_changed')?.details).toEqual({ kind: 'combined_only', enabled: false });
    });

    it('pins a scored injection on the voltage level it was scored on, and simulates it on a double-click', () => {
        const onSimulateUnsimulatedAction = vi.fn();
        const { container } = renderView({
            pdfUrl: null, actions: ACTIONS,
            filters: { ...DEFAULT_ACTION_OVERVIEW_FILTERS, showUnsimulated: true },
            unsimulatedActionIds: ['redispatch_G_A_1'],
            unsimulatedActionInfo: { redispatch_G_A_1: { type: 'redispatch', score: 0.08, rankInType: 6, countInType: 6, maxScoreInType: 1, substation: 'VL_A' } },
            onSimulateUnsimulatedAction,
        });
        const pin = container.querySelector('.nad-action-overview-pin[data-action-id="redispatch_G_A_1"]');
        expect(pin?.getAttribute('data-unsimulated')).toBe('true');
        expect(screen.getByTestId('overview-pin-counter').textContent).toBe('1 (+1)');
        fireEvent.doubleClick(pin as Element);
        expect(onSimulateUnsimulatedAction).toHaveBeenCalledWith('redispatch_G_A_1');
    });

    it('greys the pins toggle while there is no action to pin', async () => {
        renderView({ actions: {}, onPinsToggle: vi.fn() });
        expect(await screen.findByTestId('overflow-geo-pins-toggle')).toBeDisabled();
    });

    it('before any analysis: the N-1 network and the pins, no graph, the panel reduced to the pins', () => {
        const { container } = renderView({ pdfUrl: null, actions: ACTIONS });
        expect(getOverflowGraph).not.toHaveBeenCalled();
        expect(container.querySelector('.nad-overview-dim-rect')).not.toBeNull();
        expect(container.querySelector('.nad-action-overview-pin[data-action-id="act1"]')).not.toBeNull();
        const panel = screen.getByTestId('overflow-geo-layers');
        expect(panel.textContent).toContain('Action pins');
        expect(panel.querySelector('input[data-layer]')).toBeNull();
        expect(screen.queryByLabelText('Dim reports under (MW)')).toBeNull();
        expect(screen.queryByTestId('overflow-geo-status')).toBeNull();
    });

    it('says the analysis is running until its graph comes, and what to do before', () => {
        renderView({ pdfUrl: null, actions: {}, analysisLoading: true });
        expect(screen.getByTestId('overflow-geo-status').textContent).toMatch(/Processing analysis/);
        cleanup();
        renderView({ pdfUrl: null, actions: {} });
        expect(screen.getByTestId('overflow-geo-status').textContent).toMatch(/Run .Analyze & Suggest/);
    });

    it('says why the map is empty', async () => {
        getOverflowGraph.mockRejectedValue(new Error('No overflow graph in this file'));
        renderView();
        expect(await screen.findByText(/Overflow graph unavailable: No overflow graph/)).toBeInTheDocument();
        renderView({ n1Diagram: null, pdfUrl: '/results/pdf/other.html' });
        expect(screen.getByText(/Trigger a contingency to see its N-1 network/)).toBeInTheDocument();
    });
});
