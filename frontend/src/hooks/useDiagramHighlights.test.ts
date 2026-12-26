// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useDiagramHighlights } from './useDiagramHighlights';
import type { AnalysisResult, DiagramData, MetadataIndex } from '../types';
import type { DiagramsState } from './useDiagrams';
import { buildMetadataIndex } from '../utils/svg/metadataIndex';

vi.mock('../utils/svgUtils', () => ({
    applyContingencyHighlight: vi.fn(),
    applyDeltaVisuals: vi.fn(),
    applyLoadingVisuals: vi.fn(),
    applyOverloadedHighlights: vi.fn(),
    applyActionTargetHighlights: vi.fn(),
}));

vi.mock('../utils/overloadHighlights', async () => {
    // The post-action list (`computeActionOverloadHighlights`) is pure and
    // shared with the action SLD: it comes through unmodified.
    const actual = await vi.importActual<typeof import('../utils/overloadHighlights')>('../utils/overloadHighlights');
    return {
        ...actual,
        computeN1OverloadHighlights: vi.fn((analysisOverloads: string[], n1Overloads: string[] | undefined) => {
            if (analysisOverloads && analysisOverloads.length > 0) return analysisOverloads;
            return n1Overloads ?? [];
        }),
    };
});

import {
    applyContingencyHighlight,
    applyDeltaVisuals,
    applyLoadingVisuals,
    applyOverloadedHighlights,
    applyActionTargetHighlights,
} from '../utils/svgUtils';

const makeContainer = (): { current: HTMLElement } => ({
    current: document.createElement('div'),
});

const makeMetaIndex = (): MetadataIndex => ({
    nodesByEquipmentId: new Map(),
    nodesBySvgId: new Map(),
    edgesByEquipmentId: new Map(),
    edgesByNode: new Map(),
} as MetadataIndex);

const makeDiagramsState = (overrides: Partial<DiagramsState> = {}): DiagramsState => {
    const n1Diagram = { svg: '<svg></svg>', lines_overloaded: ['OVL_LINE'] } as unknown as DiagramData;
    const actionDiagram = { svg: '<svg></svg>' } as unknown as DiagramData;
    const base = {
        activeTab: 'contingency',
        nDiagram: { svg: '<svg></svg>' } as unknown as DiagramData,
        n1Diagram,
        actionDiagram,
        actionDiagramLoading: false,
        selectedActionId: null,
        actionViewMode: 'network',
        nMetaIndex: makeMetaIndex(),
        n1MetaIndex: makeMetaIndex(),
        actionMetaIndex: makeMetaIndex(),
        nSvgContainerRef: makeContainer(),
        n1SvgContainerRef: makeContainer(),
        actionSvgContainerRef: makeContainer(),
        setActionViewMode: vi.fn(),
        flowMetric: 'p',
        setFlowMetric: vi.fn(),
        showValues: true,
        setShowValues: vi.fn(),
        viewResetGeneration: 0,
        voltageRange: [0, 400],
        uniqueVoltages: [],
        nominalVoltageMap: {},
    } as unknown as DiagramsState;
    return { ...base, ...overrides } as DiagramsState;
};

// Regression: the call order drives the DOM append order in
// `#nad-background-layer`, which in turn drives visual stacking —
// later-appended = drawn on top. The product spec is
// "action halo > overload halo > contingency halo" (bottom to top).
// Before the fix, the hook invoked overload → contingency on N-1 and
// overload → action → contingency on the Remedial Action tab, which
// placed the yellow contingency halo on top of the pink action halo.
describe('useDiagramHighlights — halo call order matches product spec', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('N-1 tab invokes contingency BEFORE overload (so overload draws on top)', () => {
        const result = {
            lines_overloaded: ['OVL_LINE'],
            actions: {},
            action_scores: {},
        } as unknown as AnalysisResult;
        const diagrams = makeDiagramsState({ activeTab: 'contingency' });

        renderHook(() => useDiagramHighlights({
            diagrams,
            result,
            selectedBranch: 'CONT_LINE',
            selectedOverloads: new Set<string>(),
            monitoringFactor: 0.95,
            detachedTabs: {},
        }));

        const contingencyOrder = (applyContingencyHighlight as unknown as { mock: { invocationCallOrder: number[] } })
            .mock.invocationCallOrder[0];
        const overloadOrder = (applyOverloadedHighlights as unknown as { mock: { invocationCallOrder: number[] } })
            .mock.invocationCallOrder[0];
        const deltaOrder = (applyDeltaVisuals as unknown as { mock: { invocationCallOrder: number[] } })
            .mock.invocationCallOrder[0];

        expect(contingencyOrder).toBeDefined();
        expect(overloadOrder).toBeDefined();
        expect(deltaOrder).toBeDefined();
        // Contingency first (bottom), overload next (top), deltas last
        // (decorate originals, don't affect the clone cascade).
        expect(contingencyOrder).toBeLessThan(overloadOrder);
        expect(overloadOrder).toBeLessThan(deltaOrder);
    });

    it('Remedial Action tab invokes contingency → overload → action (bottom → top)', () => {
        const actionDetail = {
            description_unitaire: "Ouvrir 'ACT_LINE'",
            action_topology: { lines_ex_bus: { ACT_LINE: -1 } },
            max_rho: 1.2,
            lines_overloaded_after: ['OVL_LINE'],
        };
        const result = {
            lines_overloaded: ['OVL_LINE'],
            actions: { 'act-1': actionDetail },
            action_scores: {},
        } as unknown as AnalysisResult;
        const diagrams = makeDiagramsState({
            activeTab: 'action',
            selectedActionId: 'act-1',
        });

        renderHook(() => useDiagramHighlights({
            diagrams,
            result,
            selectedBranch: 'CONT_LINE',
            selectedOverloads: new Set<string>(),
            monitoringFactor: 0.95,
            detachedTabs: {},
        }));

        const contingencyOrder = (applyContingencyHighlight as unknown as { mock: { invocationCallOrder: number[] } })
            .mock.invocationCallOrder[0];
        const overloadOrder = (applyOverloadedHighlights as unknown as { mock: { invocationCallOrder: number[] } })
            .mock.invocationCallOrder[0];
        const actionOrder = (applyActionTargetHighlights as unknown as { mock: { invocationCallOrder: number[] } })
            .mock.invocationCallOrder[0];

        expect(contingencyOrder).toBeDefined();
        expect(overloadOrder).toBeDefined();
        expect(actionOrder).toBeDefined();
        // Bottom → top.
        expect(contingencyOrder).toBeLessThan(overloadOrder);
        expect(overloadOrder).toBeLessThan(actionOrder);
    });
});

// QW14: the highlight pipeline used to re-run on every pan/zoom settle because
// applyHighlightsForTab depended on the whole `diagrams` object, whose identity
// churns when the per-tab pan/zoom (nPZ/n1PZ/actionPZ) changes. Narrowing that
// dependency to the specific members the callback reads (the two container refs
// + two metaIndexes) makes a settle a no-op for highlighting.
describe('useDiagramHighlights — no re-run on pan/zoom settle (QW14)', () => {
    const callCount = (fn: unknown) =>
        (fn as unknown as { mock: { calls: unknown[] } }).mock.calls.length;

    beforeEach(() => vi.clearAllMocks());

    it('does not re-invoke the highlight helpers when only the diagrams object identity changes', () => {
        const diagrams = makeDiagramsState({ activeTab: 'contingency' });
        const result = {
            lines_overloaded: ['OVL_LINE'], actions: {}, action_scores: {},
        } as unknown as AnalysisResult;
        // Hoisted so ONLY the `diagrams` object identity changes on rerender —
        // otherwise a fresh Set / {} each render would trip other effect deps.
        const selectedOverloads = new Set<string>();
        const detachedTabs = {};
        const props = (d: DiagramsState) => ({
            diagrams: d,
            result,
            selectedBranch: 'CONT_LINE',
            selectedOverloads,
            monitoringFactor: 0.95,
            detachedTabs,
        });

        const { rerender } = renderHook(
            (p: ReturnType<typeof props>) => useDiagramHighlights(p),
            { initialProps: props(diagrams) },
        );
        // Initial pass ran the pipeline.
        expect(callCount(applyContingencyHighlight)).toBeGreaterThan(0);
        vi.clearAllMocks();

        // Simulate a pan/zoom settle: a NEW `diagrams` object identity, but every
        // member (container refs, metaIndexes, the three diagrams) is the SAME
        // reference. With the narrowed deps this must not re-run the pipeline.
        rerender(props({ ...diagrams }));

        expect(callCount(applyContingencyHighlight)).toBe(0);
        expect(callCount(applyOverloadedHighlights)).toBe(0);
        expect(callCount(applyDeltaVisuals)).toBe(0);
    });
});

describe('useDiagramHighlights — active power vs loading rate', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    const render = (diagrams: DiagramsState, detachedTabs: Partial<Record<string, unknown>> = {}) =>
        renderHook(() => useDiagramHighlights({
            diagrams,
            result: null,
            selectedContingency: [],
            selectedOverloads: new Set<string>(),
            monitoringFactor: 0.9,
            detachedTabs,
        }));

    it('Loading % in Impacts mode: the P deltas stay off, the loading pass gets the view mode', () => {
        const diagrams = makeDiagramsState({ activeTab: 'contingency', actionViewMode: 'delta', flowMetric: 'loading' });
        render(diagrams);
        expect(applyDeltaVisuals).toHaveBeenCalledWith(
            diagrams.n1SvgContainerRef.current, diagrams.n1Diagram, diagrams.n1MetaIndex, false);
        expect(applyLoadingVisuals).toHaveBeenCalledWith(
            diagrams.n1SvgContainerRef.current, diagrams.n1Diagram, diagrams.n1MetaIndex, 'delta', 0.9);
    });

    it('MW: the loading pass only clears, and the N tab is decorated too', () => {
        const diagrams = makeDiagramsState({ activeTab: 'n' });
        render(diagrams);
        expect(applyLoadingVisuals).toHaveBeenCalledWith(
            diagrams.nSvgContainerRef.current, diagrams.nDiagram, diagrams.nMetaIndex, null, 0.9);
    });

    it('toggles the value labels for every tab, and logs it', async () => {
        const { interactionLogger } = await import('../utils/interactionLogger');
        const record = vi.spyOn(interactionLogger, 'record');
        const diagrams = makeDiagramsState({ activeTab: 'n' });
        const { result } = render(diagrams);
        expect(result.current.branchLabels.showValues).toBe(true);
        act(() => result.current.branchLabels.onToggleValues(false));
        // The state lives in useDiagrams (so a new study resets it).
        expect(diagrams.setShowValues).toHaveBeenCalledWith(false);
        expect(record).toHaveBeenCalledWith('value_labels_toggled', { show: false });
        expect(result.current.branchLabels.metaIndexes.n).toBeDefined();
    });

    it('a new study drops the detached windows\' own view (back to the main window\'s)', () => {
        let diagrams = makeDiagramsState({ activeTab: 'n' });
        const detached = { action: {} };
        const { result, rerender } = renderHook(
            ({ d }) => useDiagramHighlights({
                diagrams: d, result: null, selectedContingency: [], selectedOverloads: new Set<string>(),
                monitoringFactor: 0.9, detachedTabs: detached,
            }),
            { initialProps: { d: diagrams } },
        );
        act(() => result.current.handleFlowMetricChangeForTab('action', 'loading'));
        act(() => result.current.handleViewModeChangeForTab('action', 'delta'));
        expect(result.current.flowMetricForTab('action')).toBe('loading');
        expect(result.current.viewModeForTab('action')).toBe('delta');

        diagrams = { ...diagrams, viewResetGeneration: 1 };
        rerender({ d: diagrams });
        expect(result.current.flowMetricForTab('action')).toBe('p');
        expect(result.current.viewModeForTab('action')).toBe('network');
    });

    it('keeps the N tab in Flows: it is the reference the Impacts compare against', () => {
        const diagrams = makeDiagramsState({ activeTab: 'n', actionViewMode: 'delta' });
        const { result } = render(diagrams);
        expect(result.current.viewModeForTab('n')).toBe('network');
        expect(result.current.viewModeForTab('contingency')).toBe('delta');
        act(() => result.current.handleViewModeChangeForTab('n', 'delta'));
        expect(diagrams.setActionViewMode).not.toHaveBeenCalled();
    });

    it('the SLD\'s switch in the main window sets its mode, the tab of the SLD detached or not', async () => {
        const { interactionLogger } = await import('../utils/interactionLogger');
        const record = vi.spyOn(interactionLogger, 'record');
        const diagrams = makeDiagramsState({ activeTab: 'overflow' });
        // The overlay is in the main window: a detached N-1 tab keeps its own mode.
        const { result } = render(diagrams, { contingency: {} });
        act(() => result.current.handleSldViewModeChange('contingency', 'delta'));
        expect(diagrams.setActionViewMode).toHaveBeenCalledWith('delta');
        expect(record).toHaveBeenCalledWith('view_mode_changed', { mode: 'delta', tab: 'contingency', scope: 'sld', window: null });
        expect(result.current.viewModeForTab('contingency')).toBe('network');

        act(() => result.current.handleSldViewModeChange('n', 'delta'));
        expect(diagrams.setActionViewMode).toHaveBeenCalledTimes(1);
    });

    it('the SLD\'s MW / Loading % switch in the main window sets its metric, on N too', async () => {
        const { interactionLogger } = await import('../utils/interactionLogger');
        const record = vi.spyOn(interactionLogger, 'record');
        const diagrams = makeDiagramsState({ activeTab: 'overflow' });
        const { result } = render(diagrams, { contingency: {} });
        act(() => result.current.handleSldFlowMetricChange('n', 'loading'));
        expect(diagrams.setFlowMetric).toHaveBeenCalledWith('loading');
        expect(record).toHaveBeenCalledWith('flow_metric_changed', { metric: 'loading', tab: 'n', scope: 'sld', window: null });
        // A detached N-1 tab keeps its own metric.
        expect(result.current.flowMetricForTab('contingency')).toBe('p');
    });

    it('an SLD in a detached window reads and switches that window\'s view — an N window\'s too, which only its SLD reads', async () => {
        const { interactionLogger } = await import('../utils/interactionLogger');
        const record = vi.spyOn(interactionLogger, 'record');
        const diagrams = makeDiagramsState({ activeTab: 'overflow', actionViewMode: 'delta' });
        const { result } = render(diagrams, { contingency: {}, n: {} });
        expect(result.current.sldViewModeFor(null)).toBe('delta');
        expect(result.current.sldViewModeFor('contingency')).toBe('network');

        act(() => result.current.handleSldViewModeChange('contingency', 'delta', 'contingency'));
        act(() => result.current.handleSldFlowMetricChange('contingency', 'loading', 'contingency'));
        expect(diagrams.setActionViewMode).not.toHaveBeenCalled();
        expect(diagrams.setFlowMetric).not.toHaveBeenCalled();
        expect(result.current.viewModeForTab('contingency')).toBe('delta');
        expect(result.current.flowMetricForTab('contingency')).toBe('loading');
        expect(record).toHaveBeenCalledWith('view_mode_changed', { mode: 'delta', tab: 'contingency', scope: 'sld', window: 'contingency' });
        expect(record).toHaveBeenCalledWith('flow_metric_changed', { metric: 'loading', tab: 'contingency', scope: 'sld', window: 'contingency' });

        // In the N window, its N-1 sub-tab: the network diagram stays in Flows.
        act(() => result.current.handleSldViewModeChange('contingency', 'delta', 'n'));
        expect(result.current.sldViewModeFor('n')).toBe('delta');
        expect(result.current.viewModeForTab('n')).toBe('network');
        // A window gone: the main one's.
        expect(result.current.sldViewModeFor('action')).toBe('delta');
    });

    it('routes the toggle to the main window, or to the detached tab only', () => {
        const diagrams = makeDiagramsState({ activeTab: 'n' });
        const { result } = render(diagrams, { action: {} });

        act(() => result.current.handleFlowMetricChangeForTab('n', 'loading'));
        expect(diagrams.setFlowMetric).toHaveBeenCalledWith('loading');

        act(() => result.current.handleFlowMetricChangeForTab('action', 'loading'));
        expect(diagrams.setFlowMetric).toHaveBeenCalledTimes(1);
        expect(result.current.flowMetricForTab('action')).toBe('loading');
        expect(result.current.flowMetricForTab('n')).toBe('p');
    });

    it("hands the kV filter's test to the value labels, null while the range hides nothing", () => {
        const known = { uniqueVoltages: [225, 400], nominalVoltageMap: { VL400: 400, VL225: 225 } };
        const open = render(makeDiagramsState({ ...known, voltageRange: [0, 400] }));
        expect(open.result.current.branchLabels.voltageFilter).toBeNull();

        const narrowed = render(makeDiagramsState({ ...known, voltageRange: [400, 400] }));
        const test = narrowed.result.current.branchLabels.voltageFilter!;
        expect(test('VL400')).toBe(true);
        expect(test('VL225')).toBe(false);
    });

    it("hands the nominal voltages to the voltage-level names, which rank by them", () => {
        const nominalVoltageMap = { VL400: 400, VL225: 225 };
        const { result } = render(makeDiagramsState({ uniqueVoltages: [225, 400], nominalVoltageMap }));
        expect(result.current.branchLabels.nominalVoltages).toEqual(nominalVoltageMap);
    });
});

describe("useDiagramHighlights — the inspected element's outline", () => {
    const META = buildMetadataIndex({
        nodes: [{ equipmentId: 'VLA', svgId: '0', x: 0, y: 0 }, { equipmentId: 'VLB', svgId: '1', x: 9, y: 0 }],
        edges: ['LINE_X', 'LINE_Y'].map((equipmentId, i) => ({ equipmentId, svgId: `1${i}`, node1: '0', node2: '1' })),
    });
    const container = () => {
        const div = document.createElement('div');
        div.innerHTML = '<svg><g id="10"><path d="M0 0H9"/></g><g id="11"><path d="M0 5H9"/></g></svg>';
        return { current: div };
    };
    const study = makeDiagramsState({
        activeTab: 'n', nMetaIndex: META, n1MetaIndex: META, actionMetaIndex: META,
        nSvgContainerRef: container(), n1SvgContainerRef: container(), actionSvgContainerRef: container(), inspectedElement: null,
    });
    const setup = (overrides: Partial<DiagramsState>, detachedTabs: Record<string, unknown> = {}) => {
        const diagrams = {
            ...study, nSvgContainerRef: container(), n1SvgContainerRef: container(), actionSvgContainerRef: container(), ...overrides,
        };
        const args = { result: null, selectedContingency: [], selectedOverloads: new Set<string>(), monitoringFactor: 0.95, detachedTabs };
        const { rerender } = renderHook(({ d }: { d: DiagramsState }) => useDiagramHighlights({ ...args, diagrams: d }), { initialProps: { d: diagrams } });
        const outlined = () => Object.fromEntries((['n', 'n1', 'action'] as const).map(t => {
            const parts = diagrams[`${t}SvgContainerRef`].current!.querySelectorAll('.nad-inspected');
            return [t, parts.length === 2 ? parts[0].querySelector('path')!.getAttribute('d') : parts.length];
        }));
        let shown = diagrams;
        return { outlined, show: (next: Partial<DiagramsState>) => { shown = { ...shown, ...next }; rerender({ d: shown }); } };
    };

    beforeEach(() => { vi.clearAllMocks(); });

    it('follows the element on the tab on view and in each window, without colouring the diagrams again', () => {
        const { outlined, show } = setup({}, { contingency: {} });
        expect(outlined()).toEqual({ n: 0, n1: 0, action: 0 });
        const passes = vi.mocked(applyDeltaVisuals).mock.calls.length;
        show({ inspectedElement: 'LINE_X' });
        expect(outlined()).toEqual({ n: 'M0 0H9', n1: 'M0 0H9', action: 0 });
        show({ inspectedElement: 'LINE_Y' });
        expect(outlined()).toEqual({ n: 'M0 5H9', n1: 'M0 5H9', action: 0 });
        show({ inspectedElement: null });
        expect(outlined()).toEqual({ n: 0, n1: 0, action: 0 });
        expect(applyDeltaVisuals).toHaveBeenCalledTimes(passes);
    });

    it('is on the element in the state opened next, and gone there too once nothing is inspected', async () => {
        const { outlined, show } = setup({ inspectedElement: 'LINE_X' });
        show({ activeTab: 'contingency' });
        await waitFor(() => expect(outlined()).toEqual({ n: 'M0 0H9', n1: 'M0 0H9', action: 0 }));
        show({ inspectedElement: null });
        // Out of sight, N keeps its own until it is opened.
        expect(outlined()).toEqual({ n: 'M0 0H9', n1: 0, action: 0 });
        show({ activeTab: 'n' });
        await waitFor(() => expect(outlined()).toEqual({ n: 0, n1: 0, action: 0 }));
    });

    it('is drawn again on a new diagram of the state', () => {
        const { outlined, show } = setup({ inspectedElement: 'LINE_X' });
        const fresh = container();
        show({ nSvgContainerRef: fresh, nDiagram: { svg: '<svg></svg>' } as unknown as DiagramData });
        expect(fresh.current.querySelectorAll('.nad-inspected')).toHaveLength(2);
        expect(outlined().n).toBe('M0 0H9');
    });
});
