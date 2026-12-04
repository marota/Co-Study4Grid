// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import SldOverlay from './SldOverlay';
import type { VlOverlay, SldTab, DiagramData, AnalysisResult } from '../types';

vi.mock('../utils/svgUtils', () => ({
    isCouplingAction: vi.fn(() => false),
}));

describe('SldOverlay', () => {
    const baseVlOverlay: VlOverlay = {
        vlName: 'VL_400',
        actionId: null,
        svg: '<svg><rect width="100" height="100"/></svg>',
        sldMetadata: null,
        loading: false,
        error: null,
        tab: 'n' as SldTab,
    };

    const defaultProps = {
        vlOverlay: baseVlOverlay,
        actionViewMode: 'network' as const,
        onOverlayClose: vi.fn(),
        onOverlaySldTabChange: vi.fn(),
        n1Diagram: null as DiagramData | null,
        actionDiagram: null as DiagramData | null,
        selectedContingency: [],
        result: null as AnalysisResult | null,
    };

    it('renders the voltage level name in the header', () => {
        render(<SldOverlay {...defaultProps} />);
        expect(screen.getByText('VL_400')).toBeInTheDocument();
    });

    it('titles the overlay with the voltage level display name, its id on hover and to copy', () => {
        const writeText = vi.fn(() => Promise.resolve());
        Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
        render(<SldOverlay {...defaultProps} displayName={(id) => (id === 'VL_400' ? 'MANDARINS 400kV' : id)} />);
        const title = screen.getByTestId('sld-overlay-title');
        expect(title).toHaveTextContent('MANDARINS 400kV');
        expect(title).toHaveAttribute('title', 'Voltage level VL_400');
        fireEvent.click(screen.getByTestId('sld-overlay-copy-id'));
        expect(writeText).toHaveBeenCalledWith('VL_400');
    });

    it('renders the close button', () => {
        render(<SldOverlay {...defaultProps} />);
        expect(screen.getByTitle('Close')).toBeInTheDocument();
    });

    it('calls onOverlayClose when close button is clicked', () => {
        const onOverlayClose = vi.fn();
        render(<SldOverlay {...defaultProps} onOverlayClose={onOverlayClose} />);
        fireEvent.click(screen.getByTitle('Close'));
        expect(onOverlayClose).toHaveBeenCalled();
    });

    it('renders N tab button', () => {
        render(<SldOverlay {...defaultProps} />);
        expect(screen.getByText('N')).toBeInTheDocument();
    });

    it('calls onOverlaySldTabChange when a tab button is clicked', () => {
        const onOverlaySldTabChange = vi.fn();
        render(<SldOverlay {...defaultProps} onOverlaySldTabChange={onOverlaySldTabChange} />);
        fireEvent.click(screen.getByText('N'));
        expect(onOverlaySldTabChange).toHaveBeenCalledWith('n');
    });

    it('shows N-1 tab when n1Diagram exists', () => {
        const n1Diagram: DiagramData = { svg: '<svg/>', metadata: null };
        render(<SldOverlay {...defaultProps} n1Diagram={n1Diagram} />);
        expect(screen.getByText('N-1')).toBeInTheDocument();
    });

    it('does not show N-1 tab when n1Diagram is null', () => {
        render(<SldOverlay {...defaultProps} n1Diagram={null} />);
        expect(screen.queryByText('N-1')).not.toBeInTheDocument();
    });

    it('shows ACTION tab when actionDiagram exists', () => {
        const actionDiagram: DiagramData = { svg: '<svg/>', metadata: null };
        render(<SldOverlay {...defaultProps} actionDiagram={actionDiagram} />);
        expect(screen.getByText('ACTION')).toBeInTheDocument();
    });

    it('does not show ACTION tab when actionDiagram is null', () => {
        render(<SldOverlay {...defaultProps} actionDiagram={null} />);
        expect(screen.queryByText('ACTION')).not.toBeInTheDocument();
    });

    it('shows loading message when vlOverlay.loading is true', () => {
        const loadingOverlay = { ...baseVlOverlay, svg: null, loading: true };
        render(<SldOverlay {...defaultProps} vlOverlay={loadingOverlay} />);
        expect(screen.getByText(/Generating diagram/)).toBeInTheDocument();
    });

    it('shows error message when vlOverlay.error is set', () => {
        const errorOverlay = { ...baseVlOverlay, svg: null, error: 'Failed to load' };
        render(<SldOverlay {...defaultProps} vlOverlay={errorOverlay} />);
        expect(screen.getByText('Failed to load')).toBeInTheDocument();
    });

    it('renders SVG content when svg is available', () => {
        render(<SldOverlay {...defaultProps} />);
        // SVG is rendered via dangerouslySetInnerHTML; check that the container renders
        expect(screen.getByText('VL_400')).toBeInTheDocument();
    });

    it('shows mode indicator as "Flows" in network mode', () => {
        render(<SldOverlay {...defaultProps} actionViewMode="network" />);
        expect(screen.getByText('Flows')).toBeInTheDocument();
    });

    it('shows mode indicator as "Impacts" in delta mode', () => {
        render(<SldOverlay {...defaultProps} vlOverlay={{ ...baseVlOverlay, tab: 'contingency' }} actionViewMode="delta" />);
        expect(screen.getByText('Impacts')).toBeInTheDocument();
    });

    it('shows "Flows" on the N tab in delta mode — the Impacts compare against N', () => {
        render(<SldOverlay {...defaultProps} actionViewMode="delta" />);
        expect(screen.getByTestId('sld-overlay-view-mode')).toHaveTextContent('Flows');
    });

    describe('Flows / Impacts switch', () => {
        it('switches the mode from the header on N-1 and on an action', () => {
            const onViewModeChange = vi.fn();
            render(<SldOverlay {...defaultProps} vlOverlay={{ ...baseVlOverlay, tab: 'contingency' }}
                actionViewMode="network" onViewModeChange={onViewModeChange} />);
            expect(screen.getByTestId('sld-view-mode-network')).toHaveAttribute('aria-pressed', 'true');
            expect(screen.getByTestId('sld-view-mode-delta')).toHaveAttribute('aria-pressed', 'false');
            fireEvent.click(screen.getByTestId('sld-view-mode-delta'));
            expect(onViewModeChange).toHaveBeenCalledWith('contingency', 'delta');
            // The mode already on: nothing to switch.
            fireEvent.click(screen.getByTestId('sld-view-mode-network'));
            expect(onViewModeChange).toHaveBeenCalledTimes(1);
        });

        it('follows the mode it is given — the network views\' toggle', () => {
            const props = { ...defaultProps, vlOverlay: { ...baseVlOverlay, tab: 'action' as SldTab, actionId: 'act-1' }, onViewModeChange: vi.fn() };
            const { rerender } = render(<SldOverlay {...props} actionViewMode="network" />);
            rerender(<SldOverlay {...props} actionViewMode="delta" />);
            expect(screen.getByTestId('sld-view-mode-delta')).toHaveAttribute('aria-pressed', 'true');
        });

        it('does not drag the overlay when the switch is pressed', () => {
            render(<SldOverlay {...defaultProps} vlOverlay={{ ...baseVlOverlay, tab: 'contingency' }}
                actionViewMode="network" onViewModeChange={vi.fn()} />);
            const overlay = screen.getByTestId('sld-overlay');
            const before = overlay.style.left;
            fireEvent.mouseDown(screen.getByTestId('sld-view-mode-delta'), { clientX: 10, clientY: 10 });
            fireEvent.mouseMove(window, { clientX: 80, clientY: 60 });
            fireEvent.mouseUp(window);
            expect(overlay.style.left).toBe(before);
        });

        it('stays a label on N, and without a handler', () => {
            const { rerender } = render(<SldOverlay {...defaultProps} actionViewMode="delta" onViewModeChange={vi.fn()} />);
            expect(screen.queryByTestId('sld-view-mode-delta')).toBeNull();
            expect(screen.getByTestId('sld-overlay-view-mode')).toHaveTextContent('Flows');
            rerender(<SldOverlay {...defaultProps} vlOverlay={{ ...baseVlOverlay, tab: 'contingency' }} actionViewMode="delta" />);
            expect(screen.queryByTestId('sld-view-mode-delta')).toBeNull();
            expect(screen.getByTestId('sld-overlay-view-mode')).toHaveTextContent('Impacts');
        });
    });

    describe('Loading % (the diagram toggle)', () => {
        const loadingOverlay = (): VlOverlay => ({
            ...baseVlOverlay,
            tab: 'action' as SldTab,
            actionId: 'act-1',
            svg: '<svg xmlns="http://www.w3.org/2000/svg">'
                + '<g class="sld-extern-cell" id="cell_L1">'
                + '<g class="sld-feeder-info sld-in sld-active-power" id="L1_P"><text class="sld-label">-19</text></g>'
                + '<g class="sld-feeder-info sld-out sld-reactive-power" id="L1_Q"><text class="sld-label">3</text></g>'
                + '</g></svg>',
            sldMetadata: JSON.stringify({ feederInfos: [
                { id: 'L1_P', equipmentId: 'L1', side: 'TWO', componentType: 'ARROW_ACTIVE' },
                { id: 'L1_Q', equipmentId: 'L1', side: 'TWO', componentType: 'ARROW_REACTIVE' },
            ] }),
            branch_loading: { L1: [70.2, 81.6] },
            loading_deltas: { L1: { delta: -9.6, category: 'negative' } },
            flow_deltas: { L1: { delta: 5.5, category: 'positive', flip_arrow: false } },
        });
        const pLabel = (c: HTMLElement) => c.querySelector('#L1_P .sld-label')!;

        it('reads the branch feeders as their loading and says so in the header', () => {
            const { container } = render(<SldOverlay {...defaultProps} vlOverlay={loadingOverlay()} flowMetric="loading" />);
            expect(pLabel(container).textContent).toBe('81%');
            expect(container.querySelector('#L1_Q')!.classList.contains('sld-loading-hidden')).toBe(true);
            expect(screen.getByTestId('sld-overlay-metric')).toHaveTextContent('Loading %');
        });

        it('follows the toggles: Impacts, then back to MW', () => {
            const overlay = loadingOverlay();
            const { container, rerender } = render(
                <SldOverlay {...defaultProps} vlOverlay={overlay} flowMetric="loading" actionViewMode="delta" />);
            expect(pLabel(container).textContent).toBe('-10%');
            expect(pLabel(container).classList.contains('sld-delta-text-negative')).toBe(true);

            rerender(<SldOverlay {...defaultProps} vlOverlay={overlay} flowMetric="p" actionViewMode="delta" />);
            expect(pLabel(container).textContent).toBe('Δ +5.5');

            rerender(<SldOverlay {...defaultProps} vlOverlay={overlay} flowMetric="p" actionViewMode="network" />);
            expect(pLabel(container).textContent).toBe('-19');
            expect(screen.queryByTestId('sld-overlay-metric')).toBeNull();
        });

        it('stays in MW when the SLD carries no loading', () => {
            const { container } = render(
                <SldOverlay {...defaultProps} vlOverlay={{ ...loadingOverlay(), branch_loading: undefined }} flowMetric="loading" />);
            expect(pLabel(container).textContent).toBe('-19');
            expect(screen.queryByTestId('sld-overlay-metric')).toBeNull();
        });

        it('switches MW / Loading % from the header, on N too', () => {
            const onFlowMetricChange = vi.fn();
            const { rerender } = render(<SldOverlay {...defaultProps} vlOverlay={{ ...loadingOverlay(), tab: 'n' }}
                flowMetric="p" onFlowMetricChange={onFlowMetricChange} />);
            expect(screen.getByTestId('sld-flow-metric-p')).toHaveAttribute('aria-pressed', 'true');
            fireEvent.click(screen.getByTestId('sld-flow-metric-loading'));
            expect(onFlowMetricChange).toHaveBeenCalledWith('n', 'loading');
            // The metric already on: nothing to switch.
            fireEvent.click(screen.getByTestId('sld-flow-metric-p'));
            expect(onFlowMetricChange).toHaveBeenCalledTimes(1);
            // It follows the metric it is given — the network views' toggle.
            rerender(<SldOverlay {...defaultProps} vlOverlay={{ ...loadingOverlay(), tab: 'n' }}
                flowMetric="loading" onFlowMetricChange={onFlowMetricChange} />);
            expect(screen.getByTestId('sld-flow-metric-loading')).toHaveAttribute('aria-pressed', 'true');
        });

        it('offers no Loading % switch when the SLD carries no loading', () => {
            render(<SldOverlay {...defaultProps} vlOverlay={{ ...loadingOverlay(), branch_loading: undefined }}
                flowMetric="p" onFlowMetricChange={vi.fn()} />);
            expect(screen.queryByTestId('sld-flow-metric-loading')).toBeNull();
        });

        it('does not drag the overlay when the switch is pressed', () => {
            render(<SldOverlay {...defaultProps} vlOverlay={loadingOverlay()} flowMetric="p" onFlowMetricChange={vi.fn()} />);
            const overlay = screen.getByTestId('sld-overlay');
            const before = overlay.style.left;
            fireEvent.mouseDown(screen.getByTestId('sld-flow-metric-loading'), { clientX: 10, clientY: 10 });
            fireEvent.mouseMove(window, { clientX: 80, clientY: 60 });
            fireEvent.mouseUp(window);
            expect(overlay.style.left).toBe(before);
        });
    });

    describe('hovering a feeder (the SLD\'s branch tooltip)', () => {
        const hoverOverlay = (): VlOverlay => ({
            ...baseVlOverlay,
            tab: 'action' as SldTab,
            actionId: 'act-1',
            svg: '<svg xmlns="http://www.w3.org/2000/svg">'
                + '<g class="sld-extern-cell" id="cell_L1">'
                + '<g class="sld-feeder-info sld-in sld-active-power" id="L1_P"><text class="sld-label">-19</text></g>'
                + '<g class="sld-feeder-info sld-out sld-reactive-power" id="L1_Q"><text class="sld-label">3</text></g>'
                + '</g></svg>',
            sldMetadata: JSON.stringify({ feederInfos: [
                { id: 'L1_P', equipmentId: 'L1', side: 'TWO', componentType: 'ARROW_ACTIVE' },
                { id: 'L1_Q', equipmentId: 'L1', side: 'TWO', componentType: 'ARROW_REACTIVE' },
            ] }),
            branch_loading: { L1: [70.2, 81.6] },
        });

        it('tells the flows and the loading whichever view the diagram is in', () => {
            const { container } = render(<SldOverlay {...defaultProps} vlOverlay={hoverOverlay()} flowMetric="loading" />);
            // The Loading view hides the MW behind the percentage: the tooltip has both.
            expect(container.querySelector('#L1_P .sld-label')!.textContent).toBe('81%');
            fireEvent.mouseMove(container.querySelector('#L1_P')!, { clientX: 30, clientY: 20 });
            const tip = screen.getByTestId('sld-feeder-tooltip');
            expect(tip).toHaveTextContent('P-19 MW');
            // Side TWO: the end drawn here is the second.
            expect(tip).toHaveTextContent('Loading · VL_40081.6 %');
        });

        it('is off over the topology preview, whose flows are stale', () => {
            const { container } = render(
                <SldOverlay {...defaultProps} vlOverlay={hoverOverlay()} previewSvg={hoverOverlay().svg} />);
            fireEvent.mouseMove(container.querySelector('#L1_P')!, { clientX: 30, clientY: 20 });
            expect(screen.queryByTestId('sld-feeder-tooltip')).toBeNull();
        });
    });

    describe('post-action overload highlight (Bug 2)', () => {
        // Minimal SVG + metadata so the cell-lookup machinery inside the
        // SldOverlay highlight effect can resolve an equipment id to a
        // DOM element and clone it with the `sld-highlight-overloaded`
        // class.
        // IDs must be unique — duplicate ids break both querySelector and
        // the elMap built inside SldOverlay's highlight effect. We only
        // need one id'd element per equipment; the highlight clone will
        // be inserted as a sibling and the original element gets tagged
        // with an `-original` class.
        const buildHighlightOverlay = (tab: SldTab): VlOverlay => ({
            vlName: 'VL_400',
            actionId: 'action_1',
            svg:
                '<svg xmlns="http://www.w3.org/2000/svg">'
                + '<g><rect id="cell_resolved" width="10" height="10"/></g>'
                + '<g><rect id="cell_new" width="10" height="10"/></g>'
                + '<g><rect id="cell_n1" width="10" height="10"/></g>'
                + '</svg>',
            sldMetadata: JSON.stringify({
                nodes: [
                    { id: 'cell_resolved', equipmentId: 'LINE_RESOLVED' },
                    { id: 'cell_new', equipmentId: 'LINE_NEW' },
                    { id: 'cell_n1', equipmentId: 'LINE_N1' },
                ],
            }),
            loading: false,
            error: null,
            tab,
        });

        const baseActionDetail = {
            description_unitaire: 'test action',
            rho_before: null,
            rho_after: null,
            // Above the default monitoringFactor (0.95) so the "Solved —
            // low margin" gate added in 2026-04-20 does NOT suppress the
            // halo these tests assert on. A realistic "Still overloaded"
            // action that hasn't fully resolved the N-1 overload would
            // carry `lines_overloaded_after` alongside a red-card max_rho.
            max_rho: 1.05,
            max_rho_line: 'LINE_NEW',
            is_rho_reduction: true,
        };

        // When the SLD overlay is showing the ACTION tab, an overload that
        // existed in the N-1 state but was RESOLVED by the action must not
        // be highlighted — only the overloads that persist or newly appear
        // (lines_overloaded_after) should be highlighted.
        it('highlights post-action overloads on the ACTION tab, not stale N-1 overloads', () => {
            const vlOverlay = buildHighlightOverlay('action');
            const result = {
                actions: {
                    action_1: {
                        ...baseActionDetail,
                        lines_overloaded_after: ['LINE_NEW'],
                    },
                },
                lines_overloaded: ['LINE_RESOLVED'],
                pdf_path: null,
                pdf_url: null,
                message: '',
                dc_fallback: false,
            } as unknown as AnalysisResult;

            const { container } = render(
                <SldOverlay {...defaultProps} vlOverlay={vlOverlay} result={result} selectedContingency={["L_FAULTY"]} />,
            );

            const highlights = container.querySelectorAll('.sld-highlight-overloaded');
            // Exactly one highlight clone, for the post-action overload,
            // NOT for the pre-action N-1 overload.
            expect(highlights.length).toBe(1);
            // The ORIGINAL element also gets tagged with an `-original`
            // class so it can be cleaned up on the next render pass.
            const tagged = container.querySelectorAll('.sld-highlight-overloaded-original');
            expect(tagged.length).toBe(1);
            // Confirm it is LINE_NEW that was highlighted, not LINE_RESOLVED.
            expect(container.querySelector('#cell_new.sld-highlight-overloaded-original')).toBeTruthy();
            expect(container.querySelector('#cell_resolved.sld-highlight-overloaded-original')).toBeNull();
        });

        // Regression guard: on the N-1 tab the overload list still comes
        // from result.lines_overloaded (N-1 state), independent of any
        // action's lines_overloaded_after.
        it('still highlights N-1 overloads on the N-1 tab', () => {
            const vlOverlay = buildHighlightOverlay('contingency');
            const result = {
                actions: {},
                lines_overloaded: ['LINE_N1'],
                pdf_path: null,
                pdf_url: null,
                message: '',
                dc_fallback: false,
            } as unknown as AnalysisResult;

            const { container } = render(
                <SldOverlay {...defaultProps} vlOverlay={vlOverlay} result={result} selectedContingency={["L_FAULTY"]} />,
            );

            expect(container.querySelector('#cell_n1.sld-highlight-overloaded-original')).toBeTruthy();
        });

        // Regression: a persistent overload (the N-1 overloaded line is
        // STILL overloaded after the action — its equipment id is in
        // BOTH `result.lines_overloaded` and
        // `actionDetail.lines_overloaded_after`) must get a
        // `sld-highlight-overloaded` clone on the ACTION tab.
        it('highlights a persistent overload on the ACTION tab', () => {
            const vlOverlay = buildHighlightOverlay('action');
            const result = {
                actions: {
                    action_1: {
                        ...baseActionDetail,
                        // LINE_N1 was overloaded in N-1 and stays overloaded
                        // after the action.
                        lines_overloaded_after: ['LINE_N1'],
                    },
                },
                lines_overloaded: ['LINE_N1'],
                pdf_path: null,
                pdf_url: null,
                message: '',
                dc_fallback: false,
            } as unknown as AnalysisResult;

            const { container } = render(
                <SldOverlay {...defaultProps} vlOverlay={vlOverlay} result={result} selectedContingency={["L_FAULTY"]} />,
            );

            expect(
                container.querySelector('#cell_n1.sld-highlight-overloaded-original'),
            ).toBeTruthy();
            expect(
                container.querySelectorAll('.sld-highlight-clone.sld-highlight-overloaded').length,
            ).toBe(1);
        });

        // Regression: when the action creates MULTIPLE post-action
        // overloads — a mix of persistent and brand-new ones — ALL of
        // them must be highlighted on the ACTION tab.
        it('highlights a mix of persistent and newly-created overloads on the ACTION tab', () => {
            const vlOverlay = buildHighlightOverlay('action');
            const result = {
                actions: {
                    action_1: {
                        ...baseActionDetail,
                        // LINE_N1 was in N-1 and stays overloaded.
                        // LINE_NEW is a new overload the action created.
                        lines_overloaded_after: ['LINE_N1', 'LINE_NEW'],
                    },
                },
                // LINE_RESOLVED was in N-1 but is resolved by the action
                // — it must NOT get a highlight on the ACTION tab.
                lines_overloaded: ['LINE_N1', 'LINE_RESOLVED'],
                pdf_path: null,
                pdf_url: null,
                message: '',
                dc_fallback: false,
            } as unknown as AnalysisResult;

            const { container } = render(
                <SldOverlay {...defaultProps} vlOverlay={vlOverlay} result={result} selectedContingency={["L_FAULTY"]} />,
            );

            expect(container.querySelector('#cell_n1.sld-highlight-overloaded-original')).toBeTruthy();
            expect(container.querySelector('#cell_new.sld-highlight-overloaded-original')).toBeTruthy();
            // The resolved overload must NOT be highlighted.
            expect(container.querySelector('#cell_resolved.sld-highlight-overloaded-original')).toBeNull();
            expect(
                container.querySelectorAll('.sld-highlight-clone.sld-highlight-overloaded').length,
            ).toBe(2);
        });

        // When the action solves ALL overloads (lines_overloaded_after is
        // empty, max_rho back under the monitoring factor) no
        // `sld-highlight-overloaded` clones are added at all.
        it('adds no overload clones when the action solves every overload', () => {
            const vlOverlay = buildHighlightOverlay('action');
            const result = {
                actions: {
                    action_1: {
                        ...baseActionDetail,
                        max_rho: 0.9,
                        max_rho_line: 'LINE_RESOLVED',
                        lines_overloaded_after: [],
                    },
                },
                lines_overloaded: ['LINE_RESOLVED'],
                pdf_path: null,
                pdf_url: null,
                message: '',
                dc_fallback: false,
            } as unknown as AnalysisResult;

            const { container } = render(
                <SldOverlay {...defaultProps} vlOverlay={vlOverlay} result={result} selectedContingency={["L_FAULTY"]} />,
            );
            expect(container.querySelectorAll('.sld-highlight-overloaded').length).toBe(0);
        });

        // NAD parity: a "Still overloaded" card whose enrichment left
        // `lines_overloaded_after` empty still halos its `max_rho_line`
        // on the action NAD (useDiagramHighlights) — the SLD must too.
        it('falls back to max_rho_line, like the NAD, when lines_overloaded_after is empty', () => {
            const vlOverlay = buildHighlightOverlay('action');
            const result = {
                actions: {
                    action_1: { ...baseActionDetail, lines_overloaded_after: [] },
                },
                lines_overloaded: ['LINE_RESOLVED'],
                pdf_path: null,
                pdf_url: null,
                message: '',
                dc_fallback: false,
            } as unknown as AnalysisResult;

            const { container } = render(
                <SldOverlay {...defaultProps} vlOverlay={vlOverlay} result={result} selectedContingency={["L_FAULTY"]} />,
            );
            expect(container.querySelector('#cell_new.sld-highlight-overloaded-original')).toBeTruthy();
            expect(container.querySelector('#cell_resolved.sld-highlight-overloaded-original')).toBeNull();
        });
    });

    // The SLD halos carry the same meaning as the NAD's: on the N-1 tab
    // the tripped branch (yellow) and the N-1 overloads (orange) — known
    // from the N-1 diagram as soon as the contingency is applied, long
    // before "Analyze & Suggest" fills `result` — narrowed to the
    // operator's selection in the Overloads panel.
    describe('N-1 halos match the NAD before any analysis', () => {
        // pypowsybl shape: a feeder node (metadata id) inside its bay
        // cell — the halo clones the whole bay, wire included.
        const bay = (name: string) =>
            `<g class="sld-extern-cell" id="bay_${name}"><g id="feeder_${name}"><rect width="10" height="10"/></g></g>`;
        const overlay = (tab: SldTab): VlOverlay => ({
            vlName: 'VL_400',
            actionId: null,
            svg: `<svg xmlns="http://www.w3.org/2000/svg">${bay('trip')}${bay('ol_a')}${bay('ol_b')}</svg>`,
            sldMetadata: JSON.stringify({
                nodes: [
                    { id: 'feeder_trip', equipmentId: 'LINE_TRIPPED' },
                    { id: 'feeder_ol_a', equipmentId: 'LINE_OL_A' },
                    { id: 'feeder_ol_b', equipmentId: 'LINE_OL_B' },
                ],
            }),
            loading: false,
            error: null,
            tab,
        });
        const n1Diagram: DiagramData = {
            svg: '<svg/>', metadata: null, lines_overloaded: ['LINE_OL_A', 'LINE_OL_B'],
        };
        const isHaloed = (container: HTMLElement, name: string, kind: string) =>
            container.querySelector(`#bay_${name}.sld-highlight-${kind}-original`) !== null;

        it('halos the contingency and the N-1 diagram overloads with no analysis result', () => {
            const { container } = render(
                <SldOverlay {...defaultProps} vlOverlay={overlay('contingency')} n1Diagram={n1Diagram}
                    result={null} selectedContingency={['LINE_TRIPPED']} />,
            );
            expect(isHaloed(container, 'trip', 'contingency')).toBe(true);
            expect(isHaloed(container, 'ol_a', 'overloaded')).toBe(true);
            expect(isHaloed(container, 'ol_b', 'overloaded')).toBe(true);
            // One clone per halo, behind its original cell.
            expect(container.querySelectorAll('.sld-highlight-clone.sld-highlight-contingency')).toHaveLength(1);
            expect(container.querySelectorAll('.sld-highlight-clone.sld-highlight-overloaded')).toHaveLength(2);
        });

        it('keeps only the overloads the operator selected, as the N-1 NAD does', () => {
            const { container } = render(
                <SldOverlay {...defaultProps} vlOverlay={overlay('contingency')} n1Diagram={n1Diagram}
                    selectedContingency={['LINE_TRIPPED']} selectedOverloads={new Set(['LINE_OL_B'])} />,
            );
            expect(isHaloed(container, 'ol_a', 'overloaded')).toBe(false);
            expect(isHaloed(container, 'ol_b', 'overloaded')).toBe(true);
            expect(isHaloed(container, 'trip', 'contingency')).toBe(true);
        });

        it('adds the overload halos when the N-1 diagram arrives after the SLD', () => {
            const props = {
                ...defaultProps, vlOverlay: overlay('contingency'), selectedContingency: ['LINE_TRIPPED'],
            };
            const { container, rerender } = render(<SldOverlay {...props} n1Diagram={null} />);
            expect(isHaloed(container, 'ol_a', 'overloaded')).toBe(false);
            rerender(<SldOverlay {...props} n1Diagram={n1Diagram} />);
            expect(isHaloed(container, 'ol_a', 'overloaded')).toBe(true);
            expect(container.querySelectorAll('.sld-highlight-clone.sld-highlight-overloaded')).toHaveLength(2);
        });

        it('draws no halo on the N tab (no contingency applied there)', () => {
            const { container } = render(
                <SldOverlay {...defaultProps} vlOverlay={overlay('n')} n1Diagram={n1Diagram}
                    selectedContingency={['LINE_TRIPPED']} />,
            );
            expect(container.querySelectorAll('.sld-highlight-clone')).toHaveLength(0);
        });

        it('keeps the contingency halo on the ACTION tab', () => {
            const vlOverlay = { ...overlay('action'), actionId: 'act' };
            const result = {
                actions: { act: { description_unitaire: 'x', rho_before: null, rho_after: null, max_rho: 0.8, max_rho_line: 'LINE_OL_A', is_rho_reduction: true } },
                lines_overloaded: ['LINE_OL_A'],
            } as unknown as AnalysisResult;
            const { container } = render(
                <SldOverlay {...defaultProps} vlOverlay={vlOverlay} n1Diagram={n1Diagram} result={result}
                    selectedContingency={['LINE_TRIPPED']} />,
            );
            expect(isHaloed(container, 'trip', 'contingency')).toBe(true);
            // The action solved the overloads (max_rho under the factor).
            expect(container.querySelectorAll('.sld-highlight-clone.sld-highlight-overloaded')).toHaveLength(0);
        });
    });

    // When the user pans or zooms the SLD overlay, React reconciles the
    // <div dangerouslySetInnerHTML> wrapper, which in some cases wipes
    // out the highlight clones that were imperatively inserted as svg
    // siblings. The previous implementation only re-applied highlights
    // when a dep in its dep array changed, so a pan would leave the
    // user looking at a diagram with no highlights until they switched
    // tabs. The new implementation uses a self-gating layout effect
    // that runs after every render and re-plants the clones whenever
    // the DOM has lost them.
    describe('highlight persistence across pan/re-render (regression)', () => {
        const buildOverlay = (): VlOverlay => ({
            vlName: 'VL_400',
            actionId: null,
            svg:
                '<svg xmlns="http://www.w3.org/2000/svg">'
                + '<g><rect id="cell_n1" width="10" height="10"/></g>'
                + '</svg>',
            sldMetadata: JSON.stringify({
                nodes: [{ id: 'cell_n1', equipmentId: 'LINE_N1' }],
            }),
            loading: false,
            error: null,
            tab: 'contingency' as SldTab,
        });

        const result = {
            actions: {},
            lines_overloaded: ['LINE_N1'],
            pdf_path: null,
            pdf_url: null,
            message: '',
            dc_fallback: false,
        } as unknown as AnalysisResult;

        it('replants highlight clones after they are wiped from the DOM', () => {
            const vlOverlay = buildOverlay();
            const { container, rerender } = render(
                <SldOverlay {...defaultProps} vlOverlay={vlOverlay} result={result} selectedContingency={["L_FAULTY"]} />,
            );
            // Initial render plants exactly one overload clone for cell_n1.
            expect(container.querySelectorAll('.sld-highlight-clone.sld-highlight-overloaded').length).toBe(1);

            // Simulate what React's reconciliation does during a pan: it
            // reinjects the SVG into its wrapper, blowing away the
            // clones we planted.
            container.querySelectorAll('.sld-highlight-clone').forEach(el => el.remove());
            expect(container.querySelectorAll('.sld-highlight-clone').length).toBe(0);

            // A subsequent render (e.g. from the pan transform state
            // updating) must replant the clones, even though no
            // highlight-relevant prop changed.
            rerender(
                <SldOverlay {...defaultProps} vlOverlay={vlOverlay} result={result} selectedContingency={["L_FAULTY"]} />,
            );
            expect(container.querySelectorAll('.sld-highlight-clone.sld-highlight-overloaded').length).toBe(1);
            expect(container.querySelector('#cell_n1.sld-highlight-overloaded-original')).toBeTruthy();
        });

        it('does not duplicate clones when a render fires but nothing changed', () => {
            const vlOverlay = buildOverlay();
            const { container, rerender } = render(
                <SldOverlay {...defaultProps} vlOverlay={vlOverlay} result={result} selectedContingency={["L_FAULTY"]} />,
            );
            // Multiple rerenders with no DOM wipeout must NOT stack up
            // additional clones — the signature guard keeps the effect
            // idempotent.
            rerender(<SldOverlay {...defaultProps} vlOverlay={vlOverlay} result={result} selectedContingency={["L_FAULTY"]} />);
            rerender(<SldOverlay {...defaultProps} vlOverlay={vlOverlay} result={result} selectedContingency={["L_FAULTY"]} />);
            rerender(<SldOverlay {...defaultProps} vlOverlay={vlOverlay} result={result} selectedContingency={["L_FAULTY"]} />);
            expect(container.querySelectorAll('.sld-highlight-clone.sld-highlight-overloaded').length).toBe(1);
        });
    });

    // =====================================================================
    // LS / curtailment / PST highlight fallback (regression for the missing
    // load-shedding highlight on manually-simulated / re-simulated actions).
    //
    // The SLD highlight pass used to gate load/gen target collection behind
    // `if (topo) { if (!isCoupling) { ... } }`. That silently skipped
    // highlights whenever `action_topology` was empty — which happens for
    // manually-simulated load_shedding_/curtail_ actions whose grid2op
    // Action objects don't expose the `loads_p` / `gens_p` fields as
    // public attributes. The fix hoists the non-coupling block out of the
    // topo gate and ALWAYS consumes `load_shedding_details[].load_name`,
    // `curtailment_details[].gen_name`, and `pst_details[].pst_name` as
    // additional highlight sources. The signature cache was also extended
    // to include the LS/curtail/PST magnitudes so an in-place re-simulation
    // (same actionId, bumped MW / tap) invalidates stale clones.
    // =====================================================================
    describe('LS / curtailment / PST highlight fallback (regression)', () => {
        const makeOverlay = (): VlOverlay => ({
            vlName: 'VL_BEON',
            actionId: 'act_ls',
            svg:
                '<svg xmlns="http://www.w3.org/2000/svg">'
                + '<g><rect id="cell_load" width="10" height="10"/></g>'
                + '<g><rect id="cell_gen" width="10" height="10"/></g>'
                + '<g><rect id="cell_pst" width="10" height="10"/></g>'
                + '</svg>',
            sldMetadata: JSON.stringify({
                nodes: [
                    { id: 'cell_load', equipmentId: 'LOAD_X' },
                    { id: 'cell_gen', equipmentId: 'GEN_Y' },
                    { id: 'cell_pst', equipmentId: 'PST_Z' },
                ],
            }),
            loading: false,
            error: null,
            tab: 'action' as SldTab,
        });

        const makeResult = (actionDetail: Record<string, unknown>) => ({
            actions: { act_ls: actionDetail },
            lines_overloaded: [],
            pdf_path: null,
            pdf_url: null,
            message: '',
            dc_fallback: false,
        } as unknown as AnalysisResult);

        it('highlights a shed load even when action_topology.loads_p is empty (manual-sim fallback)', () => {
            const detail = {
                description_unitaire: 'Shed LOAD_X',
                rho_before: [1.1],
                rho_after: [0.9],
                max_rho: 0.9,
                max_rho_line: 'X',
                is_rho_reduction: true,
                action_topology: {},  // <- the bug trigger
                load_shedding_details: [{ load_name: 'LOAD_X', voltage_level_id: 'VL_BEON', shedded_mw: 3.4 }],
            };
            const { container } = render(
                <SldOverlay {...defaultProps} vlOverlay={makeOverlay()} result={makeResult(detail)} />,
            );
            // Load cell must now carry the action-target class even
            // though topology was empty — supplied via the details
            // fallback.
            expect(container.querySelector('#cell_load.sld-highlight-action-original')).toBeTruthy();
        });

        it('highlights a curtailed generator via curtailment_details fallback', () => {
            const detail = {
                description_unitaire: 'Curtail GEN_Y',
                rho_before: [1.1],
                rho_after: [0.85],
                max_rho: 0.85,
                max_rho_line: 'X',
                is_rho_reduction: true,
                action_topology: {},
                curtailment_details: [{ gen_name: 'GEN_Y', voltage_level_id: 'VL_BEON', curtailed_mw: 12 }],
            };
            const { container } = render(
                <SldOverlay {...defaultProps} vlOverlay={makeOverlay()} result={makeResult(detail)} />,
            );
            expect(container.querySelector('#cell_gen.sld-highlight-action-original')).toBeTruthy();
        });

        it('highlights a PST via pst_details fallback', () => {
            const detail = {
                description_unitaire: 'Move PST_Z tap',
                rho_before: [1.1],
                rho_after: [0.95],
                max_rho: 0.95,
                max_rho_line: 'X',
                is_rho_reduction: true,
                action_topology: {},
                pst_details: [{ pst_name: 'PST_Z', tap_position: 5, low_tap: -16, high_tap: 16 }],
            };
            const { container } = render(
                <SldOverlay {...defaultProps} vlOverlay={makeOverlay()} result={makeResult(detail)} />,
            );
            expect(container.querySelector('#cell_pst.sld-highlight-action-original')).toBeTruthy();
        });

        it('highlights BOTH the generator and the load of a combined injection action', () => {
            // The user's combined manual action sets set_gen_p AND set_load_p;
            // the backend now back-fills action_topology with both, so the SLD
            // must highlight the generator AND the load feeders — not just one.
            const detail = {
                description_unitaire: 'Manoeuvre manuelle sur VL_BEON: GEN_Y P=24.0 MW, LOAD_X P=3.0 MW',
                rho_before: [1.1],
                rho_after: [0.9],
                max_rho: 0.9,
                max_rho_line: 'X',
                is_rho_reduction: true,
                action_topology: { gens_p: { GEN_Y: 24.0 }, loads_p: { LOAD_X: 3.0 } },
            };
            const { container } = render(
                <SldOverlay {...defaultProps} vlOverlay={makeOverlay()} result={makeResult(detail)} />,
            );
            expect(container.querySelector('#cell_gen.sld-highlight-action-original')).toBeTruthy();
            expect(container.querySelector('#cell_load.sld-highlight-action-original')).toBeTruthy();
        });

        it('falls back to SVG <text> search when SLD metadata equipmentId does not match load_name', () => {
            // Regression for the case observed on `bare_env_small_grid_test`:
            // the backend's LS action carries `load_name: "P.SAO3TR311"`
            // but the SLD metadata's `equipmentId` is a different IIDM
            // form (e.g. `"P.SAO3_TR311_load"` or a UUID). The direct
            // lookup + substring fallbacks in `findCellForEquipment`
            // miss, so the highlight only appears if we ALSO scan the
            // rendered <text> labels for a prefix match and walk up to
            // the enclosing cell. Legacy standalone had this fallback
            // (`standalone_interface_legacy.html:5462-5472`) — without
            // porting it the frontend silently dropped the highlight.
            const svg = '<svg xmlns="http://www.w3.org/2000/svg">'
                + '<g class="sld-extern-cell" id="cell_for_load">'
                +   '<rect width="10" height="10"/>'
                +   '<text>P.SAO3TR311</text>'
                + '</g>'
                + '</svg>';
            const vlOverlay: VlOverlay = {
                vlName: 'P.SAOP3',
                actionId: 'load_shedding_P.SAO3TR311',
                svg,
                sldMetadata: JSON.stringify({
                    // Intentional mismatch: metadata uses a sanitised
                    // / fully-qualified form that won't pass the direct
                    // or substring lookups. The text-label fallback is
                    // the only path that can land the highlight.
                    nodes: [{ id: 'cell_for_load', equipmentId: 'IIDM_UUID_123' }],
                }),
                loading: false,
                error: null,
                tab: 'action' as SldTab,
            };
            const detail = {
                description_unitaire: 'Shed P.SAO3TR311',
                rho_before: [1.1],
                rho_after: [0.9],
                max_rho: 0.9,
                max_rho_line: 'X',
                is_rho_reduction: true,
                action_topology: {},
                load_shedding_details: [{ load_name: 'P.SAO3TR311', voltage_level_id: 'P.SAOP3', shedded_mw: 3.4 }],
            };
            const { container } = render(
                <SldOverlay
                    {...defaultProps}
                    vlOverlay={vlOverlay}
                    result={{
                        actions: { 'load_shedding_P.SAO3TR311': detail },
                        lines_overloaded: [],
                        pdf_path: null,
                        pdf_url: null,
                        message: '',
                        dc_fallback: false,
                    } as unknown as AnalysisResult}
                />,
            );
            // The highlight landed on the cell via the <text> fallback
            // even though SLD metadata's equipmentId was "IIDM_UUID_123"
            // and neither the direct nor substring lookup of "P.SAO3TR311"
            // matched.
            expect(container.querySelector('#cell_for_load.sld-highlight-action-original')).toBeTruthy();
        });

        // PyPSA-EUR ids share their first five characters ("L_way",
        // "VL_way…"), so the <text> fallback used to put a pink action
        // halo on whatever label of the displayed VL matched — e.g. the
        // bus-bar title of COURTRY for a load shed at MOISENAY.
        describe('action targets of another voltage level', () => {
            const pypsaSvg = '<svg xmlns="http://www.w3.org/2000/svg">'
                + '<g class="sld-busbar-section" id="bbs"><text>VL_way_26813222-225_BBS1</text></g>'
                + '<g class="sld-extern-cell" id="cell_local_load">'
                +   '<rect width="10" height="10"/><text>L_way_26813222-225</text>'
                + '</g>'
                + '</svg>';
            const pypsaOverlay: VlOverlay = {
                vlName: 'VL_way_26813222-225',
                actionId: 'load_shedding_L_way_106284701-225',
                svg: pypsaSvg,
                sldMetadata: JSON.stringify({
                    nodes: [
                        { id: 'bbs', equipmentId: 'VL_way_26813222-225_BBS1' },
                        { id: 'cell_local_load', equipmentId: 'L_way_26813222-225' },
                    ],
                }),
                loading: false,
                error: null,
                tab: 'action' as SldTab,
            };
            const shed = (loadName: string, vlId: string) => ({
                actions: {
                    'load_shedding_L_way_106284701-225': {
                        description_unitaire: `Shed ${loadName}`,
                        rho_before: [1.1], rho_after: [0.9], max_rho: 0.9, max_rho_line: 'X',
                        is_rho_reduction: true,
                        action_topology: { loads_p: { [loadName]: 0 } },
                        load_shedding_details: [{ load_name: loadName, voltage_level_id: vlId, shedded_mw: 12 }],
                    },
                },
                lines_overloaded: [],
            } as unknown as AnalysisResult);

            it('draws no action halo for a load shed at another voltage level', () => {
                const { container } = render(
                    <SldOverlay {...defaultProps} vlOverlay={pypsaOverlay}
                        result={shed('L_way_106284701-225', 'VL_way_106284701-225')} />,
                );
                expect(container.querySelectorAll('.sld-highlight-clone.sld-highlight-action')).toHaveLength(0);
            });

            it('never haloes a bus-bar title through the <text> fallback', () => {
                // Same VL this time, but no cell carries the load: the only
                // label sharing its prefix ("VL_wa") is the bus-bar title.
                const { container } = render(
                    <SldOverlay {...defaultProps} vlOverlay={pypsaOverlay}
                        result={shed('VL_wayX', 'VL_way_26813222-225')} />,
                );
                expect(container.querySelector('#bbs.sld-highlight-action-original')).toBeNull();
                expect(container.querySelectorAll('.sld-highlight-clone.sld-highlight-action')).toHaveLength(0);
            });

            it('still haloes a load shed on the displayed voltage level', () => {
                const { container } = render(
                    <SldOverlay {...defaultProps} vlOverlay={pypsaOverlay}
                        result={shed('L_way_26813222-225', 'VL_way_26813222-225')} />,
                );
                expect(container.querySelector('#cell_local_load.sld-highlight-action-original')).toBeTruthy();
            });
        });

        it('suppresses the post-action overloaded halo when max_rho <= monitoringFactor (Solved / low-margin regression)', () => {
            // Regression for the low-margin halo bug reported 2026-04-20.
            // Backend `simulation_mixin.py:536` flags
            // `lines_overloaded_after` on raw rho >= monitoring_factor
            // (0.95), while `analysis_mixin.py:97` uses >= 1.0. For a
            // manually-simulated action with raw rho ~0.96 (displayed
            // max_rho ~0.912), the two paths disagree: manual ships a
            // non-empty list, analysis ships []. The SLD overload
            // highlight trusted the list and drew a pink halo even
            // though the ActionCard classified the action as "Solved —
            // low margin". The fix gates the halo on
            // `max_rho <= monitoringFactor`, matching the card.
            const svg =
                '<svg xmlns="http://www.w3.org/2000/svg">'
                + '<g class="sld-extern-cell" id="cell_load">'
                +   '<rect width="10" height="10"/>'
                + '</g>'
                + '<g class="sld-extern-cell" id="cell_branch">'
                +   '<rect width="10" height="10"/>'
                + '</g>'
                + '</svg>';
            const vlOverlay: VlOverlay = {
                vlName: 'VL_400',
                actionId: 'load_shedding_A',
                svg,
                sldMetadata: JSON.stringify({
                    nodes: [
                        { id: 'cell_load', equipmentId: 'LOAD_A' },
                        { id: 'cell_branch', equipmentId: 'LINE_OLD_OVERLOAD' },
                    ],
                }),
                loading: false,
                error: null,
                tab: 'action' as SldTab,
            };
            const detail = {
                description_unitaire: 'Shed LOAD_A',
                rho_before: [1.05],
                rho_after: [0.912],
                max_rho: 0.912,                  // <= 0.95 → orange "Solved — low margin"
                max_rho_line: 'LINE_OLD_OVERLOAD',
                is_rho_reduction: true,
                action_topology: { loads_p: { LOAD_A: 3.4 } },
                // Backend (manual path) still reports the line as
                // "overloaded_after" because raw rho ≈ 0.96 ≥ 0.95.
                lines_overloaded_after: ['LINE_OLD_OVERLOAD'],
            };
            const { container } = render(
                <SldOverlay
                    {...defaultProps}
                    vlOverlay={vlOverlay}
                    result={{
                        actions: { load_shedding_A: detail },
                        lines_overloaded: ['LINE_OLD_OVERLOAD'],
                        pdf_path: null,
                        pdf_url: null,
                        message: '',
                        dc_fallback: false,
                    } as unknown as AnalysisResult}
                    monitoringFactor={0.95}
                />,
            );
            // Load cell (action target) still gets the action-target
            // class: the user needs to know which equipment the action
            // touched.
            expect(container.querySelector('#cell_load.sld-highlight-action-original')).toBeTruthy();
            // But the old overloaded line does NOT carry the
            // overloaded halo — the card says "Solved", so the SLD
            // must agree.
            expect(container.querySelector('#cell_branch.sld-highlight-overloaded-original')).toBeFalsy();
            expect(container.querySelectorAll('.sld-highlight-clone.sld-highlight-overloaded').length).toBe(0);
        });

        it('DOES highlight the overloaded line when max_rho > monitoringFactor (Still-overloaded red card)', () => {
            // Complementary guard: when the action doesn't fully solve
            // the overload (red card), the halo must still show so the
            // operator sees which line is still at risk.
            const svg =
                '<svg xmlns="http://www.w3.org/2000/svg">'
                + '<g class="sld-extern-cell" id="cell_branch">'
                +   '<rect width="10" height="10"/>'
                + '</g>'
                + '</svg>';
            const vlOverlay: VlOverlay = {
                vlName: 'VL_400',
                actionId: 'load_shedding_B',
                svg,
                sldMetadata: JSON.stringify({
                    nodes: [{ id: 'cell_branch', equipmentId: 'LINE_STILL_HOT' }],
                }),
                loading: false,
                error: null,
                tab: 'action' as SldTab,
            };
            const detail = {
                description_unitaire: 'Shed LOAD_B',
                rho_before: [1.05],
                rho_after: [1.02],
                max_rho: 1.02,                  // > 0.95 → red "Still overloaded"
                max_rho_line: 'LINE_STILL_HOT',
                is_rho_reduction: true,
                action_topology: {},
                lines_overloaded_after: ['LINE_STILL_HOT'],
            };
            const { container } = render(
                <SldOverlay
                    {...defaultProps}
                    vlOverlay={vlOverlay}
                    result={{
                        actions: { load_shedding_B: detail },
                        lines_overloaded: ['LINE_STILL_HOT'],
                        pdf_path: null,
                        pdf_url: null,
                        message: '',
                        dc_fallback: false,
                    } as unknown as AnalysisResult}
                    monitoringFactor={0.95}
                />,
            );
            expect(container.querySelector('#cell_branch.sld-highlight-overloaded-original')).toBeTruthy();
        });

        it('re-applies highlights when an in-place re-simulation bumps shedded_mw (signature invalidation)', () => {
            // Signature cache must include the LS magnitude, otherwise
            // the highlight pass short-circuits after a re-simulation
            // and the operator keeps seeing the stale clone.
            const baseDetail = {
                description_unitaire: 'Shed LOAD_X',
                rho_before: [1.1],
                rho_after: [0.95],
                max_rho: 0.95,
                max_rho_line: 'X',
                is_rho_reduction: true,
                action_topology: {},
                load_shedding_details: [{ load_name: 'LOAD_X', voltage_level_id: 'VL_BEON', shedded_mw: 2.0 }],
            };
            const { container, rerender } = render(
                <SldOverlay {...defaultProps} vlOverlay={makeOverlay()} result={makeResult(baseDetail)} />,
            );
            expect(container.querySelectorAll('.sld-highlight-clone.sld-highlight-action').length).toBe(1);

            // Simulate pan reconciliation wiping the clones.
            container.querySelectorAll('.sld-highlight-clone').forEach(el => el.remove());
            expect(container.querySelectorAll('.sld-highlight-clone').length).toBe(0);

            // User re-simulated with a new MW value. The actionId is the
            // same but the detail carries an updated shedded_mw. The
            // signature must see the change and re-plant the clones.
            const bumpedDetail = {
                ...baseDetail,
                load_shedding_details: [{ load_name: 'LOAD_X', voltage_level_id: 'VL_BEON', shedded_mw: 4.5 }],
            };
            rerender(
                <SldOverlay {...defaultProps} vlOverlay={makeOverlay()} result={makeResult(bumpedDetail)} />,
            );
            expect(container.querySelectorAll('.sld-highlight-clone.sld-highlight-action').length).toBe(1);
        });
    });

    // Regression: the delta-flow painter used to run only when a dep
    // in its useEffect's dep list changed. But React reconciles the
    // `dangerouslySetInnerHTML` wrapper during pan/zoom updates
    // (overlayTransform state changes) — re-injecting the SVG and
    // wiping every `sld-delta-*` class and `data-original-text`
    // attribute the painter had planted. None of the deps changed,
    // so the effect didn't re-run — the overlay stayed stuck on the
    // Flows rendering until a tab switch forced a re-fetch. The
    // fix converts the painter into a self-gating every-render pass
    // with a signature + DOM-presence probe (mirrors the highlight
    // layoutEffect immediately below it).
    describe('Impacts delta persistence across pan/re-render (regression)', () => {
        const buildDeltaOverlay = (): VlOverlay => ({
            vlName: 'VL_400',
            actionId: 'act-1',
            // Minimal SLD fixture: one extern-cell containing a
            // feeder group + an active-power label. Enough for the
            // painter to find the cell, tag it with
            // `sld-delta-positive`, and rewrite the numeric label.
            svg:
                '<svg xmlns="http://www.w3.org/2000/svg">'
                + '<g class="sld-extern-cell">'
                + '<g id="feeder-lineA"></g>'
                + '<g class="sld-active-power"><text class="sld-label">100</text></g>'
                + '</g>'
                + '</svg>',
            sldMetadata: JSON.stringify({
                feederInfos: [{ id: 'feeder-lineA', equipmentId: 'LINE_A' }],
            }),
            loading: false,
            error: null,
            tab: 'action' as SldTab,
            flow_deltas: {
                LINE_A: { delta: 5.5, category: 'positive', flip_arrow: false },
            },
        });

        it('paints delta classes + delta text on initial render (actionViewMode=delta)', () => {
            const overlay = buildDeltaOverlay();
            const { container } = render(
                <SldOverlay {...defaultProps} vlOverlay={overlay} actionViewMode="delta" />,
            );
            expect(container.querySelector('.sld-extern-cell.sld-delta-positive')).toBeTruthy();
            const label = container.querySelector('.sld-active-power .sld-label');
            expect(label).toBeTruthy();
            expect(label!.textContent).toMatch(/Δ/); // delta symbol "Δ"
            expect(label!.getAttribute('data-original-text')).toBe('100');
            expect(label!.classList.contains('sld-delta-text-positive')).toBe(true);
        });

        it('re-paints delta state after a pan reconciliation wipes it from the DOM', () => {
            const overlay = buildDeltaOverlay();
            const { container, rerender } = render(
                <SldOverlay {...defaultProps} vlOverlay={overlay} actionViewMode="delta" />,
            );
            // Guard: initial paint landed.
            expect(container.querySelector('.sld-delta-positive')).toBeTruthy();

            // Simulate React's reconciliation of the
            // `dangerouslySetInnerHTML` wrapper during pan — every
            // delta class & data-original-text gets dropped.
            container.querySelectorAll('.sld-delta-positive, .sld-delta-text-positive').forEach(el => {
                el.classList.remove('sld-delta-positive', 'sld-delta-text-positive');
            });
            container.querySelectorAll('[data-original-text]').forEach(el => {
                el.removeAttribute('data-original-text');
            });
            // Also restore the label text so the sig-gate can detect
            // the wipe via the DOM-presence probe.
            const lbl = container.querySelector('.sld-active-power .sld-label')!;
            lbl.textContent = '100';

            expect(container.querySelector('.sld-delta-positive')).toBeNull();

            // A pan-triggered rerender (transform state in SldOverlay
            // changes, props stay identical). The self-gating effect
            // must detect the wipe and repaint.
            rerender(
                <SldOverlay {...defaultProps} vlOverlay={overlay} actionViewMode="delta" />,
            );

            expect(container.querySelector('.sld-extern-cell.sld-delta-positive')).toBeTruthy();
            const labelAfter = container.querySelector('.sld-active-power .sld-label')!;
            expect(labelAfter.textContent).toMatch(/Δ/);
            expect(labelAfter.getAttribute('data-original-text')).toBe('100');
            expect(labelAfter.classList.contains('sld-delta-text-positive')).toBe(true);
        });

        it('clears delta state when toggling back to Flows (actionViewMode=network)', () => {
            const overlay = buildDeltaOverlay();
            const { container, rerender } = render(
                <SldOverlay {...defaultProps} vlOverlay={overlay} actionViewMode="delta" />,
            );
            expect(container.querySelector('.sld-delta-positive')).toBeTruthy();

            rerender(
                <SldOverlay {...defaultProps} vlOverlay={overlay} actionViewMode="network" />,
            );
            // Flows mode — no delta paint should remain on the cell.
            expect(container.querySelector('.sld-delta-positive')).toBeNull();
            // Original numeric label restored.
            const label = container.querySelector('.sld-active-power .sld-label')!;
            expect(label.textContent).toBe('100');
            expect(label.getAttribute('data-original-text')).toBeNull();
        });

        it('is idempotent across consecutive rerenders with identical props (no sig thrash)', () => {
            const overlay = buildDeltaOverlay();
            const { container, rerender } = render(
                <SldOverlay {...defaultProps} vlOverlay={overlay} actionViewMode="delta" />,
            );
            const originalAttr = container.querySelector('.sld-active-power .sld-label')!.getAttribute('data-original-text');
            // Consecutive re-renders must not stack up "Δ Δ Δ" prefixes
            // on the label — the painter's reset step runs before
            // every repaint, so the text stays "Δ +5.5" whatever the
            // render count is.
            rerender(<SldOverlay {...defaultProps} vlOverlay={overlay} actionViewMode="delta" />);
            rerender(<SldOverlay {...defaultProps} vlOverlay={overlay} actionViewMode="delta" />);
            rerender(<SldOverlay {...defaultProps} vlOverlay={overlay} actionViewMode="delta" />);
            const label = container.querySelector('.sld-active-power .sld-label')!;
            // Exactly one Δ prefix — no accumulation.
            const deltaCount = (label.textContent ?? '').split('Δ').length - 1;
            expect(deltaCount).toBe(1);
            // data-original-text preserved (not re-captured from the
            // already-Δ-prefixed label, which would corrupt it).
            expect(label.getAttribute('data-original-text')).toBe(originalAttr);
            expect(label.getAttribute('data-original-text')).toBe('100');
        });

        // Regression: dragging the substation glyph in the SLD with the
        // mouse fires a stream of `setOverlayTransform` updates, each
        // re-rendering the component. The user reported a visible
        // impact↔flow blink during the drag that stabilised on impact
        // only when the mouse was released. Root cause: the delta
        // painter was a `useEffect`, which runs AFTER the browser
        // paints — so each rapid re-render produced a single-frame
        // flash of the un-painted (Flows) state between commit and
        // effect-flush. Promoting it to `useLayoutEffect` runs the
        // painter synchronously between commit and paint, so the
        // browser only ever sees the post-paint impact state. This
        // test locks in the architectural choice by source-level
        // inspection (jsdom can't reproduce the real paint cycle, but
        // a future refactor flipping it back to `useEffect` would
        // also re-introduce the blink).
        it('delta painter uses useLayoutEffect, not useEffect (no blink between commit and paint)', () => {
            // eslint-disable-next-line @typescript-eslint/no-require-imports
            const fs = require('fs');
            // eslint-disable-next-line @typescript-eslint/no-require-imports
            const path = require('path');
            // The painter lives in `useSldFlowVisuals`: it MUST be a
            // `useLayoutEffect`. If anyone flips it back to `useEffect`,
            // the rapid pan re-renders will once again expose the
            // un-painted Flows state for a single frame between React's
            // commit and the post-paint effect flush.
            const src = fs.readFileSync(
                path.resolve(__dirname, '../hooks/useSldFlowVisuals.ts'),
                'utf-8',
            ) as string;
            expect(src).toMatch(/useLayoutEffect\s*\(\s*\(\)\s*=>/);
            expect(src).not.toMatch(/\buseEffect\s*\(/);
            const overlay = fs.readFileSync(path.resolve(__dirname, 'SldOverlay.tsx'), 'utf-8') as string;
            expect(overlay).toMatch(/useSldFlowVisuals\(/);
        });
    });

    // =====================================================================
    // Switch-click targeting (interactive SLD topology edit).
    //
    // pypowsybl draws breaker / disconnector glyphs as small squares, so
    // the operator reported having to click several times "around" a
    // switch before it toggled. The click handler now (a) keeps the
    // pixel-perfect hit fast-path, (b) snaps to the closest editable
    // switch within a screen-px radius on a near-miss, and (c) ignores
    // the trailing click of a pan-drag. The body cursor is the standard
    // arrow (not a hand) while editing.
    // =====================================================================
    describe('switch-click targeting (edit mode)', () => {
        const buildEditOverlay = (): VlOverlay => ({
            vlName: 'VL_400',
            actionId: null,
            svg:
                '<svg xmlns="http://www.w3.org/2000/svg">'
                + '<g id="sw_1"><rect width="6" height="6"/></g>'
                + '</svg>',
            sldMetadata: JSON.stringify({
                nodes: [{ id: 'sw_1', equipmentId: 'SWITCH_A' }],
            }),
            loading: false,
            error: null,
            tab: 'contingency' as SldTab,
            switch_states: { SWITCH_A: false },
        });

        it('toggles a switch on a pixel-perfect click (exact hit)', () => {
            const onSwitchClick = vi.fn();
            const { container } = render(
                <SldOverlay
                    {...defaultProps}
                    vlOverlay={buildEditOverlay()}
                    editMode
                    onEditModeChange={vi.fn()}
                    onSwitchClick={onSwitchClick}
                />,
            );
            fireEvent.click(container.querySelector('#sw_1')!);
            expect(onSwitchClick).toHaveBeenCalledWith('SWITCH_A');
        });

        it('snaps to the nearest switch on a near-miss click', () => {
            const onSwitchClick = vi.fn();
            const { container } = render(
                <SldOverlay
                    {...defaultProps}
                    vlOverlay={buildEditOverlay()}
                    editMode
                    onEditModeChange={vi.fn()}
                    onSwitchClick={onSwitchClick}
                />,
            );
            // jsdom returns an all-zero rect by default; give the switch
            // a real box so the distance maths has something to chew on.
            const sw = container.querySelector('#sw_1')! as Element;
            sw.getBoundingClientRect = () =>
                ({ left: 100, top: 100, right: 106, bottom: 106, width: 6, height: 6, x: 100, y: 100, toJSON: () => ({}) }) as DOMRect;

            // Click 5px to the right of the glyph — a miss, but well
            // within the snap radius.
            const body = screen.getByTestId('sld-overlay-body');
            fireEvent.click(body, { clientX: 111, clientY: 103 });
            expect(onSwitchClick).toHaveBeenCalledWith('SWITCH_A');
        });

        it('does not toggle when the near-miss click is outside the snap radius', () => {
            const onSwitchClick = vi.fn();
            const { container } = render(
                <SldOverlay
                    {...defaultProps}
                    vlOverlay={buildEditOverlay()}
                    editMode
                    onEditModeChange={vi.fn()}
                    onSwitchClick={onSwitchClick}
                />,
            );
            const sw = container.querySelector('#sw_1')! as Element;
            sw.getBoundingClientRect = () =>
                ({ left: 100, top: 100, right: 106, bottom: 106, width: 6, height: 6, x: 100, y: 100, toJSON: () => ({}) }) as DOMRect;

            // 200px away — far outside the 26px snap radius.
            const body = screen.getByTestId('sld-overlay-body');
            fireEvent.click(body, { clientX: 300, clientY: 300 });
            expect(onSwitchClick).not.toHaveBeenCalled();
        });

        it('uses the arrow cursor (not a hand) while editing, grab otherwise', () => {
            const { rerender } = render(
                <SldOverlay
                    {...defaultProps}
                    vlOverlay={buildEditOverlay()}
                    editMode={false}
                    onEditModeChange={vi.fn()}
                    onSwitchClick={vi.fn()}
                />,
            );
            expect(screen.getByTestId('sld-overlay-body')).toHaveStyle({ cursor: 'grab' });

            rerender(
                <SldOverlay
                    {...defaultProps}
                    vlOverlay={buildEditOverlay()}
                    editMode
                    onEditModeChange={vi.fn()}
                    onSwitchClick={vi.fn()}
                />,
            );
            expect(screen.getByTestId('sld-overlay-body')).toHaveStyle({ cursor: 'default' });
        });
    });

    describe('Impacts delta persistence across pan/re-render (regression) — continued', () => {
        const buildDeltaOverlay = (): VlOverlay => ({
            vlName: 'VL_400',
            actionId: 'act-1',
            svg:
                '<svg xmlns="http://www.w3.org/2000/svg">'
                + '<g class="sld-extern-cell">'
                + '<g id="feeder-lineA"></g>'
                + '<g class="sld-active-power"><text class="sld-label">100</text></g>'
                + '</g>'
                + '</svg>',
            sldMetadata: JSON.stringify({
                feederInfos: [{ id: 'feeder-lineA', equipmentId: 'LINE_A' }],
            }),
            loading: false,
            error: null,
            tab: 'action' as SldTab,
            flow_deltas: {
                LINE_A: { delta: 5.5, category: 'positive', flip_arrow: false },
            },
        });

        it('delta classes survive a sequence of pan-driven rerenders without ever vanishing', () => {
            // Behavioural complement to the source-inspection test
            // above. Even if a future refactor changed the effect
            // implementation, the delta DOM state must NEVER be
            // momentarily absent between successive renders. Mirrors
            // what happens when the operator drags the SLD: a stream
            // of `setOverlayTransform` updates → many cheap re-renders.
            const overlay = buildDeltaOverlay();
            const { container, rerender } = render(
                <SldOverlay {...defaultProps} vlOverlay={overlay} actionViewMode="delta" />,
            );
            const queryDelta = () => container.querySelector('.sld-delta-positive');
            expect(queryDelta()).toBeTruthy();
            // Re-render 8× in quick succession (any pan gesture fires
            // dozens of these per second).
            for (let i = 0; i < 8; i += 1) {
                rerender(<SldOverlay {...defaultProps} vlOverlay={overlay} actionViewMode="delta" />);
                // Probe immediately after each commit — the delta
                // class MUST still be there, never transiently null.
                expect(queryDelta()).toBeTruthy();
            }
        });
    });

    describe('Interactive injection (load / generator) edit', () => {
        const injectionOverlay = (): VlOverlay => ({
            vlName: 'VL_400',
            actionId: null,
            svg: '<svg><g id="gen_feeder_GEN_A" class="sld-extern-cell"><rect width="20" height="20"/></g></svg>',
            sldMetadata: JSON.stringify({
                nodes: [{ id: 'gen_feeder_GEN_A', equipmentId: 'GEN_A', componentType: 'GENERATOR' }],
            }),
            loading: false,
            error: null,
            tab: 'contingency' as SldTab,
            switch_states: {},
            injections: {
                GEN_A: { kind: 'generator', p: 120, min_p: 0, max_p: 200, energy_source: 'WIND' },
            },
        });

        const editProps = (over: Partial<Parameters<typeof SldOverlay>[0]> = {}) => ({
            ...defaultProps,
            vlOverlay: injectionOverlay(),
            selectedContingency: ['L_FAULTY'],
            editMode: true,
            onEditModeChange: vi.fn(),
            pendingChanges: [],
            onSimulateEdit: vi.fn(),
            onResetEdit: vi.fn(),
            onInjectionStage: vi.fn(),
            onInjectionRemove: vi.fn(),
            pendingInjections: {},
            injectionChanges: [],
            ...over,
        });

        it('opens the injection editor when a generator is clicked in edit mode', () => {
            const { container } = render(<SldOverlay {...editProps()} />);
            expect(screen.queryByTestId('sld-injection-popover')).toBeNull();
            fireEvent.click(container.querySelector('#gen_feeder_GEN_A rect')!);
            expect(screen.getByTestId('sld-injection-popover')).toBeInTheDocument();
            expect(screen.getByTestId('sld-injection-name').textContent).toBe('GEN_A');
            expect(screen.getByTestId('sld-injection-bounds')).toBeInTheDocument();
        });

        it('does NOT open the editor when edit mode is off', () => {
            const { container } = render(<SldOverlay {...editProps({ editMode: false })} />);
            fireEvent.click(container.querySelector('#gen_feeder_GEN_A rect')!);
            expect(screen.queryByTestId('sld-injection-popover')).toBeNull();
        });

        it('stages the retune from the editor through onInjectionStage', () => {
            const onInjectionStage = vi.fn();
            const { container } = render(<SldOverlay {...editProps({ onInjectionStage })} />);
            fireEvent.click(container.querySelector('#gen_feeder_GEN_A rect')!);
            fireEvent.change(screen.getByTestId('sld-injection-input'), { target: { value: '95' } });
            fireEvent.click(screen.getByTestId('sld-injection-apply'));
            expect(onInjectionStage).toHaveBeenCalledWith('GEN_A', 95);
            // Bubble dismisses after applying.
            expect(screen.queryByTestId('sld-injection-popover')).toBeNull();
        });

        it('paints a staged injection cell with the sld-user-injection outline', () => {
            const { container } = render(
                <SldOverlay {...editProps({ pendingInjections: { GEN_A: 95 } })} />,
            );
            expect(container.querySelector('.sld-user-injection')).toBeTruthy();
        });

        it('marks editable injections with the clickable cue while in edit mode', () => {
            const { container, rerender } = render(<SldOverlay {...editProps()} />);
            expect(container.querySelector('.sld-injection-editable')).toBeTruthy();
            // Cue is cleared when edit mode is off (read-only).
            rerender(<SldOverlay {...editProps({ editMode: false })} />);
            expect(container.querySelector('.sld-injection-editable')).toBeNull();
        });

        it('does NOT toggle a switch when clicking inside the injection bubble', () => {
            // Regression: the bubble is a DOM descendant of the body, whose
            // capture-phase click listener would otherwise near-miss-snap to a
            // switch under the bubble — turning "Appliquer" into a spurious
            // topology maneuver.
            const onSwitchClick = vi.fn();
            const onInjectionStage = vi.fn();
            const overlay: VlOverlay = {
                ...injectionOverlay(),
                switch_states: { SWITCH_A: false },
                svg: '<svg><g id="gen_feeder_GEN_A" class="sld-extern-cell"><rect width="20" height="20"/></g><g id="sw_1"><rect/></g></svg>',
                sldMetadata: JSON.stringify({
                    nodes: [
                        { id: 'gen_feeder_GEN_A', equipmentId: 'GEN_A' },
                        { id: 'sw_1', equipmentId: 'SWITCH_A' },
                    ],
                }),
            };
            const { container } = render(
                <SldOverlay {...editProps({ vlOverlay: overlay, onSwitchClick, onInjectionStage })} />,
            );
            fireEvent.click(container.querySelector('#gen_feeder_GEN_A rect')!);
            // Park the switch right where we'll click inside the bubble so a
            // leaked near-miss snap WOULD fire without the guard.
            const sw = container.querySelector('#sw_1')! as Element;
            sw.getBoundingClientRect = () =>
                ({ left: 50, top: 50, right: 56, bottom: 56, width: 6, height: 6, x: 50, y: 50, toJSON: () => ({}) }) as DOMRect;

            fireEvent.click(screen.getByTestId('sld-injection-input'), { clientX: 52, clientY: 52 });
            expect(onSwitchClick).not.toHaveBeenCalled();

            // Apply still stages the injection (and only the injection).
            fireEvent.change(screen.getByTestId('sld-injection-input'), { target: { value: '88' } });
            fireEvent.click(screen.getByTestId('sld-injection-apply'));
            expect(onInjectionStage).toHaveBeenCalledWith('GEN_A', 88);
            expect(onSwitchClick).not.toHaveBeenCalled();
        });

        describe('name button', () => {
            // jsdom has no getBBox — patch it on the prototype that defines it
            // so the name-button rect is injected.
            let restoreBBox: () => void;
            beforeEach(() => {
                const txt = document.createElementNS('http://www.w3.org/2000/svg', 'text');
                const bbox = { x: 10, y: 5, width: 80, height: 12, top: 5, left: 10, right: 90, bottom: 17, toJSON: () => ({}) } as DOMRect;
                let proto: object | null = null;
                let orig: PropertyDescriptor | undefined;
                for (let p = Object.getPrototypeOf(txt); p && p !== Object.prototype; p = Object.getPrototypeOf(p)) {
                    const d = Object.getOwnPropertyDescriptor(p, 'getBBox');
                    if (d) { proto = p; orig = d; break; }
                }
                if (!proto) proto = Object.getPrototypeOf(txt);
                Object.defineProperty(proto, 'getBBox', { value: () => bbox, configurable: true, writable: true });
                const patched = proto;
                restoreBBox = () => {
                    if (orig) Object.defineProperty(patched, 'getBBox', orig);
                    else Reflect.deleteProperty(patched, 'getBBox');
                };
            });
            afterEach(() => restoreBBox());

            const overlayWithName = (): VlOverlay => ({
                ...injectionOverlay(),
                svg: '<svg><text>GEN_A</text><g id="gen_feeder_GEN_A" class="sld-extern-cell"><rect width="20" height="20"/></g></svg>',
            });

            it('renders the injection name as a button (rect + recoloured label)', () => {
                const { container } = render(<SldOverlay {...editProps({ vlOverlay: overlayWithName() })} />);
                const btn = container.querySelector('.sld-injection-name-btn');
                expect(btn).toBeTruthy();
                expect(btn!.getAttribute('data-injection-equip')).toBe('GEN_A');
                expect(container.querySelector('text.sld-injection-name-label')).toBeTruthy();
            });

            it('opens the editor when the name button is clicked', () => {
                const { container } = render(<SldOverlay {...editProps({ vlOverlay: overlayWithName() })} />);
                expect(screen.queryByTestId('sld-injection-popover')).toBeNull();
                fireEvent.click(container.querySelector('.sld-injection-name-label')!);
                expect(screen.getByTestId('sld-injection-popover')).toBeInTheDocument();
            });

            it('keeps the name button on an injection relabelled with its display name', () => {
                const vlOverlay: VlOverlay = {
                    ...overlayWithName(),
                    feeder_labels: { GEN_A: { name: null, other_vl: null, label: 'MANDARINS 400kV Solar', kind: 'generator' } },
                };
                const { container } = render(<SldOverlay {...editProps({ vlOverlay })} />);
                const label = container.querySelector('text.sld-injection-name-label')!;
                // Wrapped on two <tspan> lines.
                expect(Array.from(label.querySelectorAll('tspan')).map(t => t.textContent).join(' ')).toBe('MANDARINS 400kV Solar');
                expect(label.getAttribute('data-feeder-equip')).toBe('GEN_A');
                expect(container.querySelector('.sld-injection-name-btn')!.getAttribute('data-injection-equip')).toBe('GEN_A');
                // The editor reads the name too, the id on hover.
                fireEvent.click(label);
                expect(screen.getByTestId('sld-injection-name')).toHaveTextContent('MANDARINS 400kV Solar');
                expect(screen.getByTestId('sld-injection-name')).toHaveAttribute('title', 'GEN_A');
            });

            it('renders no name button in read-only mode', () => {
                const { container } = render(<SldOverlay {...editProps({ vlOverlay: overlayWithName(), editMode: false })} />);
                expect(container.querySelector('.sld-injection-name-btn')).toBeNull();
            });

            it('places the name button on the original text, not a highlight clone', () => {
                // Regression: when the injection is an action / contingency
                // target, the highlight effect clones its cell (incl. the name
                // text) — the button must land on the ORIGINAL, which survives,
                // not the soon-to-be-removed clone.
                const overlay: VlOverlay = {
                    ...injectionOverlay(),
                    svg: '<svg>'
                        + '<g class="sld-highlight-clone"><text>GEN_A</text></g>'
                        + '<text id="orig-name">GEN_A</text>'
                        + '<g id="gen_feeder_GEN_A" class="sld-extern-cell"><rect width="20" height="20"/></g>'
                        + '</svg>',
                };
                const { container } = render(<SldOverlay {...editProps({ vlOverlay: overlay })} />);
                const labeled = container.querySelector('.sld-injection-name-label');
                expect(labeled).toBeTruthy();
                expect(labeled!.id).toBe('orig-name');
                expect(container.querySelector('.sld-highlight-clone .sld-injection-name-label')).toBeNull();
            });

            it('keeps the button glued to its text across pan / zoom re-renders', () => {
                const { container, rerender } = render(<SldOverlay {...editProps({ vlOverlay: overlayWithName() })} />);
                const btn = container.querySelector('.sld-injection-name-btn')!;
                const label = container.querySelector('.sld-injection-name-label')!;
                // Same-parent sibling immediately before the label, both inside
                // the SVG → the overlay's pan/zoom CSS transform (on the SVG
                // wrapper) moves the rect and the text as one unit.
                expect(btn.parentNode).toBe(label.parentNode);
                expect(btn.nextElementSibling).toBe(label);
                expect(btn.closest('svg')).not.toBeNull();

                // A wheel-zoom (and the re-render it triggers) must keep exactly
                // one button, still glued — the self-gating pass neither drops
                // nor duplicates it on a gesture.
                fireEvent.wheel(screen.getByTestId('sld-overlay-body'), { deltaY: -120, clientX: 40, clientY: 40 });
                rerender(<SldOverlay {...editProps({ vlOverlay: overlayWithName() })} />);
                const btns = container.querySelectorAll('.sld-injection-name-btn');
                expect(btns).toHaveLength(1);
                expect(btns[0].nextElementSibling).toBe(container.querySelector('.sld-injection-name-label'));
            });
        });
    });

    describe('Implicit edit mode (no toggle) + auto-size', () => {
        const overlay = (): VlOverlay => ({
            vlName: 'VL_400', actionId: null,
            svg: '<svg><g id="sw_1" class="sld-extern-cell"><rect/></g></svg>',
            sldMetadata: JSON.stringify({ nodes: [{ id: 'sw_1', equipmentId: 'SWITCH_A' }] }),
            loading: false, error: null, tab: 'contingency' as SldTab,
            switch_states: { SWITCH_A: false }, injections: {},
        });
        const props = (over = {}) => ({
            ...defaultProps, vlOverlay: overlay(), editMode: true,
            pendingChanges: [], onSimulateEdit: vi.fn(), onResetEdit: vi.fn(),
            onSwitchClick: vi.fn(), ...over,
        });

        it('no longer renders the in-overlay "Manual action" toggle button', () => {
            render(<SldOverlay {...props()} />);
            expect(screen.queryByTestId('sld-edit-toggle')).toBeNull();
        });

        it('keeps the edit panel collapsed until a change is staged', () => {
            const { rerender } = render(<SldOverlay {...props()} />);
            // No staged change → panel collapsed.
            expect(screen.queryByTestId('sld-edit-panel')).toBeNull();
            // Stage a switch toggle → panel appears (with no exit ✕ — read-only
            // is via closing the overlay).
            rerender(<SldOverlay {...props({
                pendingChanges: [{ switchId: 'SWITCH_A', baselineOpen: false, targetOpen: true }],
            })} />);
            expect(screen.getByTestId('sld-edit-panel')).toBeInTheDocument();
            expect(screen.queryByTestId('sld-edit-close')).toBeNull();
        });

        it('expands the panel and lists an injection retune when one is staged', () => {
            render(<SldOverlay {...props({
                injectionChanges: [{ equipmentId: 'GEN_A', kind: 'generator', baselineP: 120, targetP: 90 }],
            })} />);
            expect(screen.getByTestId('sld-edit-panel')).toBeInTheDocument();
            expect(screen.getByTestId('sld-edit-injection-GEN_A').textContent).toMatch(/120\.0 → 90\.0 MW/);
        });

        it('gives editable switches the clickable cue', () => {
            const { container } = render(<SldOverlay {...props()} />);
            expect(container.querySelector('.sld-switch-editable')).toBeTruthy();
        });

        it('auto-sizes the overlay window to fit the measured diagram', () => {
            const spy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(
                { width: 800, height: 600, left: 0, top: 0, right: 800, bottom: 600, x: 0, y: 0, toJSON: () => ({}) } as DOMRect,
            );
            try {
                render(<SldOverlay {...props()} />);
                const win = screen.getByTestId('sld-overlay') as HTMLElement;
                // Default is 440×420; a measured 800-wide SVG must grow it.
                expect(parseInt(win.style.width, 10)).toBeGreaterThan(600);
                expect(parseInt(win.style.height, 10)).toBeGreaterThan(440);
            } finally {
                spy.mockRestore();
            }
        });
    });

    describe('feeder relabelling — other-end VL name (Issue 1)', () => {
        const buildRelabelOverlay = (
            feederLabels: VlOverlay['feeder_labels'],
            tab: SldTab = 'n',
        ): VlOverlay => ({
            vlName: 'VL_PRAGN',
            actionId: null,
            svg:
                '<svg xmlns="http://www.w3.org/2000/svg">'
                + '<g class="sld-extern-cell"><text id="lbl_marsil">relation_8423569-225</text></g>'
                + '<g class="sld-extern-cell"><text id="lbl_load">L_way_207479669-225</text></g>'
                + '</svg>',
            sldMetadata: null,
            loading: false,
            error: null,
            tab,
            feeder_labels: feederLabels,
        });

        it('replaces the raw branch id with the far-end VL name', () => {
            const overlay = buildRelabelOverlay({
                'relation_8423569-225': {
                    name: 'MARSIL61PRAGN', other_vl: 'VL_MARSIL', label: 'MARSILLON 225kV',
                },
            });
            const { container } = render(<SldOverlay {...defaultProps} vlOverlay={overlay} />);
            const lbl = container.querySelector('#lbl_marsil');
            expect(lbl?.textContent).toBe('MARSILLON 225kV');
            expect(lbl?.getAttribute('data-feeder-orig')).toBe('relation_8423569-225');
        });

        it('preserves a parallel-circuit index in the label (wrapped over lines)', () => {
            const overlay = buildRelabelOverlay({
                'relation_8423569-225': {
                    name: 'LANNEL61PRAGN', other_vl: 'VL_LANNE', label: 'LANNEMEZAN 225kV 2',
                },
            });
            const { container } = render(<SldOverlay {...defaultProps} vlOverlay={overlay} />);
            const lbl = container.querySelector('#lbl_marsil')!;
            // Long labels wrap onto <tspan> lines so they don't occlude a
            // neighbouring feeder; the full label (index included) is preserved.
            const tspans = Array.from(lbl.querySelectorAll('tspan'));
            expect(tspans.length).toBeGreaterThan(1);
            expect(tspans.map(t => t.textContent).join(' ')).toBe('LANNEMEZAN 225kV 2');
        });

        it('tags a relabelled feeder for navigation to the far-end VL', () => {
            const overlay = buildRelabelOverlay({
                'relation_8423569-225': {
                    name: 'MARSIL61PRAGN', other_vl: 'VL_MARSIL', label: 'MARSILLON 225kV',
                },
            });
            const { container } = render(<SldOverlay {...defaultProps} vlOverlay={overlay} />);
            const lbl = container.querySelector('#lbl_marsil');
            expect(lbl?.getAttribute('data-feeder-nav')).toBe('VL_MARSIL');
            expect(lbl?.classList.contains('sld-feeder-navigable')).toBe(true);
        });

        it('navigates to the far-end VL when a feeder name is clicked', () => {
            const overlay = buildRelabelOverlay({
                'relation_8423569-225': {
                    name: 'MARSIL61PRAGN', other_vl: 'VL_MARSIL', label: 'MARSILLON 225kV',
                },
            });
            const onNavigateToVl = vi.fn();
            const { container } = render(
                <SldOverlay {...defaultProps} vlOverlay={overlay} onNavigateToVl={onNavigateToVl} />,
            );
            container.querySelector<SVGTextElement>('#lbl_marsil')!.dispatchEvent(
                new MouseEvent('click', { bubbles: true }),
            );
            expect(onNavigateToVl).toHaveBeenCalledWith('VL_MARSIL');
        });

        it('navigates from a feeder whose far-end VL is unnamed (label null)', () => {
            const overlay: VlOverlay = {
                ...buildRelabelOverlay({
                    CHOLEL41HERBI: { name: null, other_vl: 'CHOLEP4', label: null },
                }),
                svg:
                    '<svg xmlns="http://www.w3.org/2000/svg">'
                    + '<g class="sld-extern-cell"><g class="sld-top-feeder" id="idCHOLEL41HERBI_95_TWO">'
                    + '<text class="sld-label" id="idCHOLEL41HERBI_95_TWO_95_N_95_LABEL">CHOLE1</text>'
                    + '</g></g></svg>',
            };
            const onNavigateToVl = vi.fn();
            const { container } = render(
                <SldOverlay {...defaultProps} vlOverlay={overlay} onNavigateToVl={onNavigateToVl} />,
            );
            const lbl = container.querySelector<SVGTextElement>('#idCHOLEL41HERBI_95_TWO_95_N_95_LABEL')!;
            expect(lbl.textContent).toBe('CHOLE1');
            lbl.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            expect(onNavigateToVl).toHaveBeenCalledWith('CHOLEP4');
        });

        it('leaves the id untouched when the label is null', () => {
            const overlay = buildRelabelOverlay({
                'relation_8423569-225': { name: null, other_vl: null, label: null },
            });
            const { container } = render(<SldOverlay {...defaultProps} vlOverlay={overlay} />);
            expect(container.querySelector('#lbl_marsil')?.textContent).toBe('relation_8423569-225');
        });

        it('leaves feeders without an entry untouched', () => {
            const overlay = buildRelabelOverlay({
                'relation_8423569-225': {
                    name: 'MARSIL61PRAGN', other_vl: 'VL_MARSIL', label: 'MARSILLON 225kV',
                },
            });
            const { container } = render(<SldOverlay {...defaultProps} vlOverlay={overlay} />);
            // The load feeder has no feeder_labels entry → keep its own id label.
            expect(container.querySelector('#lbl_load')?.textContent).toBe('L_way_207479669-225');
        });

        it('does nothing when feeder_labels is absent', () => {
            const overlay = buildRelabelOverlay(undefined);
            const { container } = render(<SldOverlay {...defaultProps} vlOverlay={overlay} />);
            expect(container.querySelector('#lbl_marsil')?.textContent).toBe('relation_8423569-225');
            expect(container.querySelector('[data-feeder-relabel]')).toBeNull();
        });
    });

    describe('overload halo via friendly name (Issue 2)', () => {
        // SLD cell keyed by IIDM id; the overload is reported by the grid2op /
        // operator FRIENDLY name. Without the feeder_labels bridge the halo
        // never lands (the friendly name does not match the metadata id).
        const buildOverlay = (withFeederLabels: boolean): VlOverlay => ({
            vlName: 'VL_PRAGN',
            actionId: null,
            svg:
                '<svg xmlns="http://www.w3.org/2000/svg">'
                + '<g><rect id="cell_marsil" width="10" height="10"/></g>'
                + '</svg>',
            sldMetadata: JSON.stringify({
                nodes: [{ id: 'cell_marsil', equipmentId: 'relation_8423569-225' }],
            }),
            loading: false,
            error: null,
            tab: 'contingency',
            feeder_labels: withFeederLabels
                ? {
                    'relation_8423569-225': {
                        name: 'MARSIL61PRAGN', other_vl: 'VL_MARSIL', label: 'MARSILLON 225kV',
                    },
                }
                : undefined,
        });

        const resultWith = (overloaded: string[]) =>
            ({
                actions: {},
                lines_overloaded: overloaded,
                pdf_path: null,
                pdf_url: null,
                message: '',
                dc_fallback: false,
            } as unknown as AnalysisResult);

        it('highlights the feeder when the overload is reported by friendly name', () => {
            const { container } = render(
                <SldOverlay
                    {...defaultProps}
                    vlOverlay={buildOverlay(true)}
                    result={resultWith(['MARSIL61PRAGN'])}
                    selectedContingency={['LANNEL61PRAGN']}
                />,
            );
            expect(container.querySelector('#cell_marsil.sld-highlight-overloaded-original')).toBeTruthy();
        });

        it('does NOT highlight without the bridge (reproduces the bug)', () => {
            const { container } = render(
                <SldOverlay
                    {...defaultProps}
                    vlOverlay={buildOverlay(false)}
                    result={resultWith(['MARSIL61PRAGN'])}
                    selectedContingency={['LANNEL61PRAGN']}
                />,
            );
            expect(container.querySelector('#cell_marsil.sld-highlight-overloaded-original')).toBeNull();
        });

        it('still highlights when the overload is reported by raw IIDM id', () => {
            const { container } = render(
                <SldOverlay
                    {...defaultProps}
                    vlOverlay={buildOverlay(true)}
                    result={resultWith(['relation_8423569-225'])}
                    selectedContingency={['LANNEL61PRAGN']}
                />,
            );
            expect(container.querySelector('#cell_marsil.sld-highlight-overloaded-original')).toBeTruthy();
        });
    });
});
