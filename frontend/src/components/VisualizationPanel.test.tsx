// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study. 

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, within, act } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import VisualizationPanel from './VisualizationPanel';
import type { DiagramData, AnalysisResult, TabId, ActionOverviewFilters, MetadataIndex } from '../types';
import { DEFAULT_ACTION_OVERVIEW_FILTERS } from '../utils/actionTypes';

// The Geo view of the Overflow tab reads its graph from the backend.
vi.mock('../api', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../api')>();
    return { ...actual, api: { ...actual.api, getOverflowGraph: vi.fn().mockResolvedValue({ nodes: [], edges: [], layers: [] }) } };
});

// The voltage-level names are VlLabelLayer's own business (VlLabelLayer.test.tsx):
// here only what the panel hands it.
const vlLayerProps = vi.hoisted(() => [] as Array<Record<string, unknown>>);
vi.mock('./VlLabelLayer', () => ({
    default: (props: Record<string, unknown>) => { vlLayerProps.push(props); return null; },
}));

// D4 consolidation: VisualizationPanel groups the detached-tabs, overflow,
// and action-overview wiring into three cohesive object props (`detach`,
// `overflow`, `actionOverview`) instead of ~30 flat props. Most of the
// behavioural tests below predate that grouping and set the individual
// fields flat (e.g. `detachedTabs`, `overflowLayoutMode`, `onActionSelect`).
// Rather than nest every one by hand, `createDefaultProps` partitions any
// flat cluster key it recognises back into its grouped object — so each
// test keeps asserting on what it exercises (Tie button, layout toggle, …)
// without prop-nesting boilerplate. A test may also pass a whole
// `detach` / `overflow` / `actionOverview` object directly (see the grouped
// sldEdit tests for the same style); the flat-derived group is merged on top.
const CLUSTER_KEYS: Record<string, readonly string[]> = {
    detach: ['detachedTabs', 'onDetachTab', 'onReattachTab', 'onFocusDetachedTab', 'isTabTied', 'onToggleTabTie'],
    overflow: ['overflowLayoutMode', 'onOverflowLayoutChange', 'onOverflowPinPreview', 'onOverflowPinDoubleClick', 'overflowPins', 'overflowPinsEnabled', 'onOverflowPinsToggle'],
    actionOverview: ['n1MetaIndex', 'onActionSelect', 'onActionFavorite', 'onActionReject', 'selectedActionIds', 'rejectedActionIds', 'onPinPreview', 'onOverviewPzChange', 'monitoringFactor', 'displayName', 'overviewFilters', 'onOverviewFiltersChange', 'sidebarCollapsed', 'hasActions', 'unsimulatedActionIds', 'unsimulatedActionInfo', 'onSimulateUnsimulatedAction', 'feedReveal', 'contingencyPins', 'onContingencyPinsToggle'],
};

const groupClusterOverrides = (overrides: Record<string, unknown>) => {
    const groups: Record<string, Record<string, unknown>> = { detach: {}, overflow: {}, actionOverview: {} };
    const rest: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(overrides)) {
        const groupName = Object.keys(CLUSTER_KEYS).find(g => CLUSTER_KEYS[g].includes(key));
        if (groupName) groups[groupName][key] = value;
        else rest[key] = value;
    }
    return {
        ...rest,
        ...(Object.keys(groups.detach).length ? { detach: groups.detach } : {}),
        ...(Object.keys(groups.overflow).length ? { overflow: groups.overflow } : {}),
        ...(Object.keys(groups.actionOverview).length ? { actionOverview: groups.actionOverview } : {}),
    };
};

const createDefaultProps = (overrides: Record<string, unknown> = {}) => ({
    activeTab: 'n' as TabId,
    configLoading: false,
    onTabChange: vi.fn(),
    nDiagram: null as DiagramData | null,
    n1Diagram: null as DiagramData | null,
    n1Loading: false,
    actionDiagram: null as DiagramData | null,
    actionDiagramLoading: false,
    selectedActionId: null as string | null,
    result: null as AnalysisResult | null,
    analysisLoading: false,
    nSvgContainerRef: createRef<HTMLDivElement>(),
    n1SvgContainerRef: createRef<HTMLDivElement>(),
    actionSvgContainerRef: createRef<HTMLDivElement>(),
    uniqueVoltages: [] as number[],
    voltageRange: [0, 1000] as [number, number],
    onVoltageRangeChange: vi.fn(),
    actionViewMode: 'network' as 'network' | 'delta',
    onViewModeChange: vi.fn(),
    inspectQuery: '',
    onInspectQueryChange: vi.fn(),
    inspectableItems: [] as string[],
    onResetView: vi.fn(),
    onZoomIn: vi.fn(),
    onZoomOut: vi.fn(),
    hasBranches: false,
    selectedContingency: [],
    vlOverlay: null,
    onOverlayClose: vi.fn(),
    onOverlaySldTabChange: vi.fn(),
    voltageLevels: [] as string[],
    onVlOpen: vi.fn(),
    networkPath: '',
    layoutPath: '',
    onOpenSettings: vi.fn(),
    ...groupClusterOverrides(overrides),
});

describe('VisualizationPanel', () => {
    it('puts the Context tab first, not detachable, hosting the situation map', () => {
        const contextMap = { data: null, loading: true, error: null, available: null, unavailableReason: null, highlights: [] };
        render(<VisualizationPanel {...createDefaultProps({ activeTab: 'context', contextMap })} />);
        const tabs = screen.getAllByTestId(/^tab-button-/).map(b => b.getAttribute('data-testid'));
        expect(tabs[0]).toBe('tab-button-context');
        expect(screen.queryByTestId('tab-detach-context')).toBeNull();
        expect(screen.getByTestId('context-tab-container')).toBeVisible();
        expect(screen.getByTestId('context-map-placeholder')).toHaveTextContent('Loading the situation map');
    });

    it('shows no Context tab for a network without a situation map', () => {
        const contextMap = {
            data: null, loading: false, error: null, available: false,
            unavailableReason: 'its substations carry no country', highlights: [],
        };
        render(<VisualizationPanel {...createDefaultProps({ contextMap })} />);
        expect(screen.queryByTestId('tab-button-context')).toBeNull();
        expect(screen.getAllByTestId(/^tab-button-/)[0]).toHaveAttribute('data-testid', 'tab-button-n');
    });

    it('names the voltage levels of each NAD tab that has a diagram, the contingency and overloads first', () => {
        vlLayerProps.length = 0;
        const meta = (tag: string) => ({ tag }) as unknown as MetadataIndex;
        const [metaN, metaN1, metaAction] = [meta('n'), meta('n1'), meta('action')];
        const voltageFilter = (id: string) => id !== 'HIDDEN';
        const nominalVoltages = { A: 400 };
        const displayName = (id: string) => id;
        // As the app holds them: one state, the same references from a render to the next.
        const props = createDefaultProps({
            activeTab: 'contingency', displayName,
            nDiagram: { svg: '<svg>n</svg>', metadata: null },
            n1Diagram: { svg: '<svg>n1</svg>', metadata: null, lines_overloaded: ['OVERLOADED'] },
            selectedContingency: ['CONTINGENCY'],
            branchLabels: {
                metaIndexes: { n: metaN, contingency: metaN1, action: metaAction },
                showValues: true, onToggleValues: vi.fn(), voltageFilter, nominalVoltages,
            },
        });
        const view = render(<VisualizationPanel {...props} />);
        const last = (m: MetadataIndex) => vlLayerProps.filter(p => p.metaIndex === m).at(-1);
        // The N-1 tab: its metadata, the names, the voltages, the kV filter, and who is named first.
        expect(last(metaN1)).toMatchObject({ displayName, nominalVoltages, voltageFilter, emphasis: ['CONTINGENCY', 'OVERLOADED'] });
        // The N tab has no contingency to name first.
        expect(last(metaN)).toMatchObject({ nominalVoltages, voltageFilter });
        expect(last(metaN)?.emphasis).toBeUndefined();
        // The Remedial action tab has no diagram yet: nothing to name.
        expect(last(metaAction)).toBeUndefined();
        // Re-rendered as it is, the same list: a new one each time would lay the names out again each time.
        const emphasis = last(metaN1)?.emphasis;
        view.rerender(<VisualizationPanel {...props} />);
        expect(last(metaN1)?.emphasis).toBe(emphasis);
    });

    it('makes the N-1 tab glow while its ready diagram waits for a visit', () => {
        const n1Diagram = { svg: '<svg/>', metadata: null } as DiagramData;
        const { rerender } = render(<VisualizationPanel {...createDefaultProps({ n1Diagram, n1Attention: true })} />);
        const tab = screen.getByTestId('tab-button-contingency');
        expect(tab).toHaveAttribute('data-attention', 'true');
        expect(tab).toHaveClass('tab-attention');
        expect(tab).toHaveAttribute('title', 'The N-1 diagram is ready — open it');
        rerender(<VisualizationPanel {...createDefaultProps({ n1Diagram, n1Attention: false })} />);
        expect(screen.getByTestId('tab-button-contingency')).not.toHaveAttribute('data-attention');
        expect(screen.getByTestId('tab-button-n')).not.toHaveClass('tab-attention');
    });

    it('renders the Network (N) tab', () => {
        render(<VisualizationPanel {...createDefaultProps()} />);
        expect(screen.getByText('Network (N)')).toBeInTheDocument();
    });

    it('always renders the Contingency tab (even without branch selected)', () => {
        render(<VisualizationPanel {...createDefaultProps()} />);
        // No applied contingency yet → bare ``Contingency`` label
        // (the ``(N-K)`` suffix is appended once the user triggers).
        expect(screen.getByText('Contingency')).toBeInTheDocument();
    });

    it('renders Contingency tab as N-1 when a single branch is applied', () => {
        render(<VisualizationPanel {...createDefaultProps({ selectedContingency: ['LINE_A'] })} />);
        expect(screen.getByText('Contingency (N-1)')).toBeInTheDocument();
    });

    it('renders action tab with action ID when action is selected', () => {
        render(<VisualizationPanel {...createDefaultProps({ selectedActionId: 'action_1' })} />);
        // The label is now JSX: "Remedial Action: " + a clickable
        // chip containing the action id. Assert on the chip
        // presence + content rather than the plain-text match.
        const chip = screen.getByTestId('action-tab-deselect-chip');
        expect(chip).toBeInTheDocument();
        expect(chip.textContent).toContain('action_1');
    });

    it('renders action tab with default label when no action selected', () => {
        render(<VisualizationPanel {...createDefaultProps()} />);
        expect(screen.getByText('Remedial action')).toBeInTheDocument();
    });

    it('orders the tabs Context | N | Contingency | Overflow Analysis & Actions | Remedial action', () => {
        const contextMap = { data: null, loading: true, error: null, available: null, unavailableReason: null, highlights: [] };
        render(<VisualizationPanel {...createDefaultProps({ contextMap })} />);
        expect(screen.getAllByTestId(/^tab-button-/).map(b => b.getAttribute('data-testid'))).toEqual([
            'tab-button-context', 'tab-button-n', 'tab-button-contingency', 'tab-button-overflow', 'tab-button-action',
        ]);
    });

    it('makes the Remedial action tab glow while an action simulated from the overflow tab waits for a visit', () => {
        const n1Diagram = { svg: '<svg/>', metadata: null } as DiagramData;
        const { rerender } = render(<VisualizationPanel {...createDefaultProps({
            activeTab: 'overflow', n1Diagram, selectedActionId: 'act_1', actionAttention: true,
        })} />);
        const tab = screen.getByTestId('tab-button-action');
        expect(tab).toHaveAttribute('data-attention', 'true');
        expect(tab).toHaveClass('tab-attention');
        expect(tab.getAttribute('title')).toMatch(/simulated/);
        rerender(<VisualizationPanel {...createDefaultProps({
            activeTab: 'overflow', n1Diagram, selectedActionId: 'act_1', actionAttention: false,
        })} />);
        expect(screen.getByTestId('tab-button-action')).not.toHaveAttribute('data-attention');
    });

    it('the overflow tab is available as soon as the N-1 diagram is: its Geo view needs no analysis', () => {
        const n1Diagram = { svg: '<svg viewBox="0 0 10 10"></svg>', metadata: null } as DiagramData;
        render(<VisualizationPanel {...createDefaultProps({ activeTab: 'overflow', n1Diagram })} />);
        expect(screen.getByTestId('tab-button-overflow')).toHaveStyle({ fontStyle: 'normal' });
        expect(screen.getByTestId('overflow-geo-view')).toBeInTheDocument();
        expect(document.querySelector('iframe[title="Overflow Graph"]')).toBeNull();
        // Nothing to toggle to before a graph exists.
        expect(screen.queryByRole('button', { name: 'Hierarchical' })).toBeNull();
    });

    it('the Remedial action tab, with no action selected, says where to pick one', () => {
        const onTabChange = vi.fn();
        render(<VisualizationPanel {...createDefaultProps({
            activeTab: 'action', n1Diagram: { svg: '<svg/>', metadata: null }, onTabChange,
        })} />);
        expect(screen.getByTestId('action-tab-empty')).toHaveTextContent('No remedial action selected');
        expect(screen.queryByTestId('overview-tie-button')).toBeNull();
        fireEvent.click(screen.getByTestId('action-tab-open-overflow'));
        expect(onTabChange).toHaveBeenCalledWith('overflow');
    });

    it('always renders overflow tab (even without pdf_url)', () => {
        render(<VisualizationPanel {...createDefaultProps()} />);
        expect(screen.getByText('Overflow Analysis & Actions')).toBeInTheDocument();
    });

    it('overflow tab is always visible regardless of pdf_url', () => {
        const result: AnalysisResult = {
            pdf_path: '/tmp/graph.pdf',
            pdf_url: '/results/pdf/graph.pdf',
            actions: {},
            lines_overloaded: [],
            message: 'Done',
            dc_fallback: false,
        };
        render(<VisualizationPanel {...createDefaultProps({ result })} />);
        expect(screen.getByText('Overflow Analysis & Actions')).toBeInTheDocument();
    });

    it('calls onTabChange when N-1 tab is clicked', async () => {
        const user = userEvent.setup();
        const onTabChange = vi.fn();
        render(<VisualizationPanel {...createDefaultProps({ selectedContingency: ['LINE_A'], onTabChange })} />);

        await user.click(screen.getByText('Contingency (N-1)'));
        expect(onTabChange).toHaveBeenCalledWith('contingency');
    });

    it('shows placeholder when no diagram loaded', () => {
        render(<VisualizationPanel {...createDefaultProps()} />);
        expect(screen.getByText('Load configuration to see diagram')).toBeInTheDocument();
    });

    it('shows N-1 loading message', () => {
        render(<VisualizationPanel {...createDefaultProps({
            activeTab: 'contingency',
            selectedContingency: ['LINE_A'],
            n1Loading: true,
        })} />);
        expect(screen.getByText('Generating N-1 Diagram...')).toBeInTheDocument();
    });

    it('shows action loading message', () => {
        render(<VisualizationPanel {...createDefaultProps({
            activeTab: 'action',
            selectedActionId: 'act_1',
            actionDiagramLoading: true,
        })} />);
        expect(screen.getByText('Generating Action Variant Diagram...')).toBeInTheDocument();
    });

    it('renders zoom controls inside a tab when that tab has a diagram', () => {
        // Zoom controls now live inside each tab container and are
        // only shown when the tab has a diagram to zoom, so the test
        // must provide a diagram for the active tab.
        const nDiagram: DiagramData = { svg: '<svg>n</svg>', metadata: null };
        render(<VisualizationPanel {...createDefaultProps({ nDiagram })} />);
        expect(screen.getAllByTitle('Zoom In').length).toBeGreaterThan(0);
        expect(screen.getAllByTitle('Zoom Out').length).toBeGreaterThan(0);
    });

    it('calls zoom handlers (with target tab argument) when the per-tab buttons are clicked', async () => {
        const user = userEvent.setup();
        const onZoomIn = vi.fn();
        const onZoomOut = vi.fn();
        const onResetView = vi.fn();
        const nDiagram: DiagramData = { svg: '<svg>n</svg>', metadata: null };
        render(<VisualizationPanel {...createDefaultProps({
            nDiagram, onZoomIn, onZoomOut, onResetView,
        })} />);

        // Use getAllByTitle because each tab renders its own copy —
        // even though only the active-tab copy is visible, all four
        // are in the DOM for performance reasons. The N tab is the
        // active one in this test.
        await user.click(screen.getAllByTitle('Zoom In')[0]);
        // Per-tab click now passes the tabId as the first argument.
        expect(onZoomIn).toHaveBeenCalledWith('n');

        await user.click(screen.getAllByTitle('Zoom Out')[0]);
        expect(onZoomOut).toHaveBeenCalledWith('n');
    });

    it('shows view mode toggle when diagram is loaded', () => {
        const n1Diagram: DiagramData = {
            svg: '<svg>test</svg>',
            metadata: null,
        };
        render(<VisualizationPanel {...createDefaultProps({ activeTab: 'contingency', n1Diagram })} />);
        expect(screen.getByText('Flows')).toBeInTheDocument();
        expect(screen.getByText('Impacts')).toBeInTheDocument();
    });

    it('keeps the top-right toggles clear of the kV filter strip, folded or open', () => {
        const n1Diagram: DiagramData = { svg: '<svg>test</svg>', metadata: null };
        render(<VisualizationPanel {...createDefaultProps({
            activeTab: 'contingency', n1Diagram, uniqueVoltages: [63, 225, 400], voltageRange: [63, 400],
        })} />);
        const toggles = screen.getByTestId('flow-view-toggles-contingency');
        expect(toggles.style.right).toBe('calc(10px + var(--kv-filter-w, 0px))');
        const area = (el: HTMLElement): HTMLElement => {
            let cur: HTMLElement | null = el;
            while (cur && !cur.style.getPropertyValue('--kv-filter-w')) cur = cur.parentElement;
            return cur as HTMLElement;
        };
        expect(area(toggles).style.getPropertyValue('--kv-filter-w')).toBe('var(--kv-filter-closed-w)');
        fireEvent.click(screen.getByTitle('Show voltage filter'));
        expect(area(toggles).style.getPropertyValue('--kv-filter-w')).toBe('var(--kv-filter-open-w)');
    });

    it('offers no Flows / Impacts on the N tab, the reference state itself', () => {
        const nDiagram: DiagramData = { svg: '<svg>test</svg>', metadata: null };
        render(<VisualizationPanel {...createDefaultProps({ nDiagram })} />);
        expect(screen.getByTestId('flow-metric-toggle-n')).toBeInTheDocument();
        expect(screen.queryByTestId('view-mode-toggle-n')).toBeNull();
    });

    it('calls onViewModeChange when toggle clicked', async () => {
        const user = userEvent.setup();
        const onViewModeChange = vi.fn();
        const n1Diagram: DiagramData = {
            svg: '<svg>test</svg>',
            metadata: null,
        };
        render(<VisualizationPanel {...createDefaultProps({ activeTab: 'contingency', n1Diagram, onViewModeChange })} />);

        await user.click(screen.getByText('Impacts'));
        expect(onViewModeChange).toHaveBeenCalledWith('delta');
    });

    it('routes the MW / Loading % toggle to the tab', async () => {
        const user = userEvent.setup();
        const onFlowMetricChangeForTab = vi.fn();
        const nDiagram: DiagramData = { svg: '<svg>test</svg>', metadata: null };
        render(<VisualizationPanel {...createDefaultProps({
            nDiagram, onFlowMetricChangeForTab, flowMetricForTab: () => 'p',
        })} />);

        const toggle = screen.getByTestId('flow-metric-toggle-n');
        expect(within(toggle).getByText('MW')).toHaveAttribute('aria-pressed', 'true');
        await user.click(within(toggle).getByText('Loading %'));
        expect(onFlowMetricChangeForTab).toHaveBeenCalledWith('n', 'loading');
    });

    it('puts the value labels\' switch under the view toggles, not beside the Inspect field', async () => {
        const user = userEvent.setup();
        const onToggleValues = vi.fn();
        const n1Diagram: DiagramData = { svg: '<svg>test</svg>', metadata: null };
        render(<VisualizationPanel {...createDefaultProps({
            activeTab: 'contingency', n1Diagram,
            branchLabels: { metaIndexes: {}, showValues: true, onToggleValues },
        })} />);
        const toggles = screen.getByTestId('flow-view-toggles-contingency');
        const sw = within(toggles).getByRole('switch', { name: /Values/ });
        expect(sw).toHaveAttribute('aria-checked', 'true');
        expect(screen.queryByTestId('toggle-values')).toBeNull();
        await user.click(sw);
        expect(onToggleValues).toHaveBeenCalledWith(false);
    });

    it('shows the Pins switch on the Contingency tab once there are pins, and only there', () => {
        const onContingencyPinsToggle = vi.fn();
        const n1Diagram: DiagramData = { svg: '<svg>test</svg>', metadata: null };
        const nDiagram: DiagramData = { svg: '<svg>n</svg>', metadata: null };
        const props = (hasActions: boolean, activeTab: TabId = 'contingency') => createDefaultProps({
            activeTab, n1Diagram, nDiagram, hasActions, contingencyPins: false, onContingencyPinsToggle,
            branchLabels: { metaIndexes: {}, showValues: true, onToggleValues: vi.fn() },
        });
        const { rerender } = render(<VisualizationPanel {...props(false)} />);
        expect(screen.queryByTestId('pins-switch-contingency')).toBeNull();
        rerender(<VisualizationPanel {...props(true)} />);
        const sw = screen.getByTestId('pins-switch-contingency');
        expect(sw).toHaveAttribute('aria-checked', 'false');
        fireEvent.click(sw);
        expect(onContingencyPinsToggle).toHaveBeenCalledWith(true);
        rerender(<VisualizationPanel {...props(true, 'n')} />);
        expect(screen.queryByTestId('pins-switch-n')).toBeNull();
    });

    // Regression tests for the Tie button location (third
    // iteration). The Tie button used to be grouped in the
    // top-right cluster next to the Flow/Impacts toggle, which
    // was misleading because Tie only synchronises pan/zoom and
    // asset focus — the Flow/Impacts mode is deliberately NOT
    // tied between main and detached windows. The button now
    // lives in the bottom-left cluster, directly above the
    // zoom/inspect controls it actually mirrors.
    describe('Tie button placement and visibility', () => {
        const nDiagram: DiagramData = { svg: '<svg>n</svg>', metadata: null };

        // Helper: make a detached-tabs map whose mount node is
        // attached to `document.body` so testing-library's `within`
        // queries can reach it. Returns the mount node so tests can
        // scope their assertions to the "popup" content.
        const makeDetached = (tabId: 'n' | 'contingency' | 'action') => {
            const mountNode = document.createElement('div');
            document.body.appendChild(mountNode);
            return {
                mountNode,
                detachedTabs: { [tabId]: { window: {} as Window, mountNode } },
            };
        };

        it('does not render the Tie button when the tab is not detached', () => {
            // No detachedTabs → no popup → no Tie button visible.
            render(<VisualizationPanel {...createDefaultProps({
                activeTab: 'n',
                nDiagram,
                hasBranches: true,
                isTabTied: () => false,
                onToggleTabTie: vi.fn(),
            })} />);
            // The Tie button carries a title starting with "Tie"
            // — easy to query without confusion with similar words.
            const tieButtons = document.body.querySelectorAll('button[title^="Tie"]');
            expect(tieButtons).toHaveLength(0);
        });

        it('renders the Tie button in the bottom-left cluster when the tab is detached', () => {
            const { mountNode } = makeDetached('n');
            render(<VisualizationPanel {...createDefaultProps({
                activeTab: 'n',
                nDiagram,
                hasBranches: true,
                detachedTabs: { n: { window: {} as Window, mountNode } },
                isTabTied: () => false,
                onToggleTabTie: vi.fn(),
            })} />);

            // The Tie button lives inside the imperatively-moved
            // orphan div, which is now a descendant of the fake
            // popup's mountNode — NOT inside testing-library's
            // container. Query the mountNode directly.
            const tieButton = mountNode.querySelector('button[title^="Tie"]');
            expect(tieButton).not.toBeNull();
            document.body.removeChild(mountNode);
        });

        it('places the Tie button in the same cluster as the Zoom buttons, NOT in the top-right Flows/Impacts cluster', () => {
            const { mountNode } = makeDetached('n');
            render(<VisualizationPanel {...createDefaultProps({
                activeTab: 'n',
                nDiagram,
                hasBranches: true,
                detachedTabs: { n: { window: {} as Window, mountNode } },
                isTabTied: () => false,
                onToggleTabTie: vi.fn(),
            })} />);

            const tieButton = mountNode.querySelector('button[title^="Tie"]') as HTMLElement | null;
            const zoomInButton = mountNode.querySelector('button[title="Zoom In"]') as HTMLElement | null;
            // The N tab's top-right cluster holds the MW / Loading % toggle (no Flows / Impacts there).
            const flowsButton = Array.from(
                mountNode.querySelectorAll('button')
            ).find(b => b.textContent === 'MW') as HTMLElement | undefined;

            expect(tieButton).not.toBeNull();
            expect(zoomInButton).not.toBeNull();
            expect(flowsButton).toBeDefined();

            // Walk up from zoomIn collecting ancestors; the Tie
            // button must live in that same ancestor chain.
            const zoomAncestors = new Set<HTMLElement>();
            let cursor: HTMLElement | null = zoomInButton;
            while (cursor) {
                zoomAncestors.add(cursor);
                cursor = cursor.parentElement;
            }
            let tieCursor: HTMLElement | null = tieButton;
            let sharedWithZoom = false;
            while (tieCursor) {
                if (zoomAncestors.has(tieCursor)) { sharedWithZoom = true; break; }
                tieCursor = tieCursor.parentElement;
            }
            expect(sharedWithZoom).toBe(true);

            // And the Flow/Impacts top-right cluster must NOT
            // contain the Tie button. Walk up from Flows to the
            // absolutely-positioned cluster div and check.
            let flowsCluster: HTMLElement | null = flowsButton!.parentElement;
            while (flowsCluster && flowsCluster.style.position !== 'absolute') {
                flowsCluster = flowsCluster.parentElement;
            }
            expect(flowsCluster).not.toBeNull();
            expect(flowsCluster!.contains(tieButton)).toBe(false);

            document.body.removeChild(mountNode);
        });

        it('calls onToggleTabTie with the tab id when clicked', async () => {
            const user = userEvent.setup();
            const { mountNode } = makeDetached('n');
            const onToggleTabTie = vi.fn();
            render(<VisualizationPanel {...createDefaultProps({
                activeTab: 'n',
                nDiagram,
                hasBranches: true,
                detachedTabs: { n: { window: {} as Window, mountNode } },
                isTabTied: () => false,
                onToggleTabTie,
            })} />);

            const tieButton = mountNode.querySelector('button[title^="Tie"]') as HTMLElement;
            await user.click(tieButton);
            expect(onToggleTabTie).toHaveBeenCalledWith('n');
            document.body.removeChild(mountNode);
        });

        it('renders the "Untie" (Tied) variant when the tab is already tied', () => {
            const { mountNode } = makeDetached('n');
            render(<VisualizationPanel {...createDefaultProps({
                activeTab: 'n',
                nDiagram,
                hasBranches: true,
                detachedTabs: { n: { window: {} as Window, mountNode } },
                isTabTied: (t: TabId) => t === 'n',
                onToggleTabTie: vi.fn(),
            })} />);
            // When tied the button's title starts with "Untie".
            const untieButton = mountNode.querySelector('button[title^="Untie"]');
            expect(untieButton).not.toBeNull();
            document.body.removeChild(mountNode);
        });
    });

    // Regression tests for the Flow/Impacts mode being PER-TAB in a
    // detached popup. Before the fix, the mode was a global state
    // shared between main and popup: flipping Impacts in one
    // window automatically flipped it in the other, and Impacts
    // never rendered in the popup because the highlights effect
    // only reran for the main activeTab.
    describe('per-tab Flow/Impacts view mode (detached window)', () => {
        it('reads the per-tab view mode from viewModeForTab so each tab shows its own mode', () => {
            // Simulate a world where the 'n' tab is in delta (popup)
            // while 'contingency' is still in network (main). The per-tab
            // getter returns 'delta' for 'n' and 'network' for 'contingency'.
            const nDiagram: DiagramData = { svg: '<svg>n</svg>', metadata: null };
            const n1Diagram: DiagramData = { svg: '<svg>n1</svg>', metadata: null };
            const viewModeForTab = vi.fn((tab: TabId) => tab === 'n' ? 'delta' : 'network');

            render(<VisualizationPanel {...createDefaultProps({
                activeTab: 'n',
                nDiagram,
                n1Diagram,
                viewModeForTab,
            })} />);

            // viewModeForTab must have been invoked for each tab
            // that has a diagram (n and n-1) when their overlays
            // rendered.
            const calledTabs = viewModeForTab.mock.calls.map(c => c[0]);
            expect(calledTabs).toContain('n');
            expect(calledTabs).toContain('contingency');
        });

        it('routes the Impacts click through onViewModeChangeForTab with the tab id', async () => {
            const user = userEvent.setup();
            const onViewModeChangeForTab = vi.fn();
            const n1Diagram: DiagramData = { svg: '<svg>n1</svg>', metadata: null };
            render(<VisualizationPanel {...createDefaultProps({
                activeTab: 'contingency',
                n1Diagram,
                onViewModeChangeForTab,
                // When the per-tab getter exists, the overlay reads
                // from it rather than the global actionViewMode.
                viewModeForTab: () => 'network' as const,
            })} />);

            // Only the N-1 tab has a diagram, so its overlay holds the only Impacts button.
            const impactsButtons = screen.getAllByText('Impacts');
            await user.click(impactsButtons[0]);
            // The call must include the tab id, proving that the
            // router can dispatch to the right per-window state.
            expect(onViewModeChangeForTab).toHaveBeenCalled();
            const [firstCall] = onViewModeChangeForTab.mock.calls;
            expect(firstCall[0]).toBe('contingency');
            expect(firstCall[1]).toBe('delta');
        });
    });

    it('shows convergence warning for N-1 when AC did not converge', () => {
        const n1Diagram: DiagramData = {
            svg: '<svg>n1</svg>',
            metadata: null,
            lf_converged: false,
            lf_status: 'MAX_ITERATION_REACHED',
        };
        render(<VisualizationPanel {...createDefaultProps({
            activeTab: 'contingency',
            selectedContingency: ['LINE_A'],
            n1Diagram,
        })} />);
        expect(screen.getByText(/MAX_ITERATION_REACHED/)).toBeInTheDocument();
    });

    it('renders inspect input when branches exist and the active tab has a diagram', () => {
        // Inspect now lives inside each tab overlay and only appears
        // when the tab has a diagram AND there are branches.
        const nDiagram: DiagramData = { svg: '<svg>n</svg>', metadata: null };
        render(<VisualizationPanel {...createDefaultProps({ hasBranches: true, nDiagram })} />);
        expect(screen.getAllByPlaceholderText(/Inspect/).length).toBeGreaterThan(0);
    });

    it('does not render inspect input when there are no branches', () => {
        const nDiagram: DiagramData = { svg: '<svg>n</svg>', metadata: null };
        render(<VisualizationPanel {...createDefaultProps({ hasBranches: false, nDiagram })} />);
        expect(screen.queryByPlaceholderText(/Inspect/)).not.toBeInTheDocument();
    });

    it('inspect field does not rely on a native <datalist>', () => {
        // Regression guard for the "tied detached window hides the
        // main-window suggestions dropdown" bug: the inspect field
        // used to pair <input list=...> with a <datalist> sibling,
        // but that combo is unreliable when the overlay subtree is
        // physically relocated to a popup window via
        // DetachableTabHost. We now render a custom suggestions
        // dropdown, so there must be no <datalist> anywhere in the
        // tab overlays.
        const nDiagram: DiagramData = { svg: '<svg>n</svg>', metadata: null };
        const { container } = render(<VisualizationPanel {...createDefaultProps({
            hasBranches: true,
            nDiagram,
            inspectableItems: ['LINE_A', 'LINE_B'],
        })} />);
        expect(container.querySelectorAll('datalist').length).toBe(0);
        const inputs = screen.getAllByPlaceholderText(/Inspect/);
        inputs.forEach(input => {
            expect(input.getAttribute('list')).toBeNull();
        });
    });

    it('inspect field shows a custom suggestions dropdown when typing matches items', async () => {
        const user = userEvent.setup();
        const onInspectQueryChange = vi.fn();
        const nDiagram: DiagramData = { svg: '<svg>n</svg>', metadata: null };
        // Use an inspectQuery value that matches some items — the
        // custom dropdown shows once the field is focused and the
        // query has at least one non-exact filtered match.
        render(<VisualizationPanel {...createDefaultProps({
            hasBranches: true,
            nDiagram,
            inspectableItems: ['LINE_A', 'LINE_B', 'BUS_C'],
            inspectQuery: 'LIN',
            onInspectQueryChange,
        })} />);
        // Focus the visible inspect input (the active-tab overlay's).
        const inputs = screen.getAllByPlaceholderText(/Inspect/);
        // Focus every overlay input so the test is tolerant to which
        // of the (always-mounted) tab overlays the test environment
        // exposes first.
        for (const input of inputs) {
            await user.click(input);
        }
        // Both LINE_A and LINE_B are valid custom-dropdown rows.
        expect(screen.getAllByText('LINE_A').length).toBeGreaterThan(0);
        expect(screen.getAllByText('LINE_B').length).toBeGreaterThan(0);
    });

    it('shows analysis loading text in overflow tab with yellow theme', () => {
        render(<VisualizationPanel {...createDefaultProps({
            activeTab: 'overflow',
            n1Diagram: { svg: '<svg viewBox="0 0 10 10"></svg>', metadata: null },
            analysisLoading: true,
        })} />);
        const status = screen.getByTestId('overflow-geo-status');
        expect(status.textContent).toMatch(/Processing analysis/);
        // jsdom doesn't expand the `background:` shorthand into
        // `backgroundColor` longhand for var(--…) values.
        expect(status.style.background).toContain('var(--color-warning-soft)');
        expect(status.style.color).toContain('var(--color-warning-text)');
    });

    it('keeps overflow tab visible when result has pdf_url and activeTab is overflow', () => {
        const result: AnalysisResult = {
            pdf_path: '/tmp/graph.pdf',
            pdf_url: '/results/pdf/graph.pdf',
            actions: { act_1: { description_unitaire: 'Test', rho_before: [1.0], rho_after: [0.8], max_rho: 0.8, max_rho_line: 'L1', is_rho_reduction: true } },
            lines_overloaded: ['L1'],
            message: 'Done',
            dc_fallback: false,
        };
        render(<VisualizationPanel {...createDefaultProps({ result, activeTab: 'overflow', overflowLayoutMode: 'hierarchical' })} />);

        // Overflow tab button should be visible
        expect(screen.getByText('Overflow Analysis & Actions')).toBeInTheDocument();
        // iframe should render the PDF
        const iframe = document.querySelector('iframe[title="Overflow Graph"]');
        expect(iframe).toBeInTheDocument();
        expect(iframe?.getAttribute('src')).toContain('/results/pdf/graph.pdf');
    });

    it('shows placeholder message in overflow tab when result has no pdf_url', () => {
        const result: AnalysisResult = {
            pdf_path: null,
            pdf_url: null,
            actions: { act_1: { description_unitaire: 'Test', rho_before: [1.0], rho_after: [0.8], max_rho: 0.8, max_rho_line: 'L1', is_rho_reduction: true } },
            lines_overloaded: ['L1'],
            message: 'Done',
            dc_fallback: false,
        };
        render(<VisualizationPanel {...createDefaultProps({ result, activeTab: 'overflow' })} />);
        // Tab is always visible
        expect(screen.getByText('Overflow Analysis & Actions')).toBeInTheDocument();
        // But no iframe
        expect(document.querySelector('iframe[title="Overflow Graph"]')).not.toBeInTheDocument();
    });

    it('overflow tab remains when result is updated but pdf_url is preserved', () => {
        const result1: AnalysisResult = {
            pdf_path: '/tmp/graph.pdf',
            pdf_url: '/results/pdf/graph.pdf',
            actions: {},
            lines_overloaded: [],
            message: 'Done',
            dc_fallback: false,
        };
        const { rerender } = render(<VisualizationPanel {...createDefaultProps({ result: result1, activeTab: 'overflow', overflowLayoutMode: 'hierarchical' })} />);
        expect(screen.getByText('Overflow Analysis & Actions')).toBeInTheDocument();

        // Simulate what happens after handleDisplayPrioritizedActions with the fix:
        // result is updated with new actions but pdf_url is preserved via ...prev spread
        const result2: AnalysisResult = {
            ...result1,
            actions: { act_1: { description_unitaire: 'New', rho_before: [1.0], rho_after: [0.8], max_rho: 0.8, max_rho_line: 'L1', is_rho_reduction: true } },
        };
        rerender(<VisualizationPanel {...createDefaultProps({ result: result2, activeTab: 'overflow', overflowLayoutMode: 'hierarchical' })} />);

        // Overflow tab should still be visible
        expect(screen.getByText('Overflow Analysis & Actions')).toBeInTheDocument();
        const iframe = document.querySelector('iframe[title="Overflow Graph"]');
        expect(iframe).toBeInTheDocument();
    });

    it('overflow tab stays visible when result loses pdf_url; iframe disappears', () => {
        const result1: AnalysisResult = {
            pdf_path: '/tmp/graph.pdf',
            pdf_url: '/results/pdf/graph.pdf',
            actions: {},
            lines_overloaded: [],
            message: 'Done',
            dc_fallback: false,
        };
        const { rerender } = render(<VisualizationPanel {...createDefaultProps({ result: result1, activeTab: 'overflow', overflowLayoutMode: 'hierarchical' })} />);
        expect(screen.getByText('Overflow Analysis & Actions')).toBeInTheDocument();
        expect(document.querySelector('iframe[title="Overflow Graph"]')).toBeInTheDocument();

        // Simulate loss of pdf_url
        const resultNoPdf: AnalysisResult = {
            pdf_path: null,
            pdf_url: null,
            actions: { act_1: { description_unitaire: 'New', rho_before: [1.0], rho_after: [0.8], max_rho: 0.8, max_rho_line: 'L1', is_rho_reduction: true } },
            lines_overloaded: [],
            message: 'Done',
            dc_fallback: false,
        };
        rerender(<VisualizationPanel {...createDefaultProps({ result: resultNoPdf, activeTab: 'overflow', overflowLayoutMode: 'hierarchical' })} />);

        // Tab is always visible, but iframe is gone
        expect(screen.getByText('Overflow Analysis & Actions')).toBeInTheDocument();
        expect(document.querySelector('iframe[title="Overflow Graph"]')).not.toBeInTheDocument();
    });

    describe('SLD Overlay Delta Class Cleanup', () => {
        it('clears sld-delta-text-* classes from the rendered SVG', () => {
            const svgContent = '<svg><text id="test-text" class="sld-delta-text-positive some-other-class">100</text></svg>';
            const vlOverlay = {
                vlName: 'test-node',
                actionId: null,
                svg: svgContent,
                sldMetadata: null, // Bypasses applyDeltaVisuals, leaving only the cleanup effect
                loading: false,
                error: null,
                tab: 'n' as TabId,
            };

            const props = createDefaultProps({
                vlOverlay,
                actionViewMode: 'network', // Doesn't matter which mode, cleanup runs first always
                activeTab: 'n',
                n1Diagram: null,
                actionDiagram: null,
            });

            const { container } = render(<VisualizationPanel {...props} />);
            
            const textEl = container.querySelector('#test-text');
            expect(textEl).toBeInTheDocument();
            
            // The cleanup effect strips out sld-delta-text-* classes immediately on mount or update
            expect(textEl).not.toHaveClass('sld-delta-text-positive');
            // But it preserves unrelated classes
            expect(textEl).toHaveClass('some-other-class');
        });
    });

    describe('grouped sldEdit prop (D4 consolidation)', () => {
        it('threads the grouped SLD-edit controls down to the edit panel', () => {
            const vlOverlay = {
                vlName: 'VL_A',
                actionId: null,
                svg: '<svg><g/></svg>',
                sldMetadata: null,
                loading: false,
                error: null,
                tab: 'contingency' as TabId,
            };
            const props = createDefaultProps({
                vlOverlay,
                activeTab: 'contingency',
                // One cohesive object in place of the former ~22 sld* props.
                sldEdit: {
                    sldEditMode: true,
                    onSldEditSimulate: vi.fn(),
                    onSldEditReset: vi.fn(),
                    onSldSwitchClick: vi.fn(),
                    sldEditPendingChanges: [{ switchId: 'SW_1', baselineOpen: false, targetOpen: true }],
                },
            });

            render(<VisualizationPanel {...props} />);

            // The grouped controls reach SldOverlay → SldEditPanel: the panel
            // renders only when editMode + onSimulate + onReset + a pending
            // change are ALL present, so this proves the object was unpacked
            // and forwarded field-by-field.
            expect(screen.getByTestId('sld-edit-panel')).toBeInTheDocument();
            expect(screen.getByTestId('sld-edit-change-SW_1')).toBeInTheDocument();
        });

        it('renders the overlay without the edit panel when no sldEdit is passed', () => {
            const vlOverlay = {
                vlName: 'VL_A', actionId: null, svg: '<svg><g/></svg>',
                sldMetadata: null, loading: false, error: null, tab: 'contingency' as TabId,
            };
            render(<VisualizationPanel {...createDefaultProps({ vlOverlay, activeTab: 'contingency' })} />);
            expect(screen.queryByTestId('sld-edit-panel')).not.toBeInTheDocument();
        });

        it('switches Flows / Impacts from the SLD opened on Overflow Analysis & Actions', () => {
            const onSldViewModeChange = vi.fn();
            const vlOverlay = {
                vlName: 'VL_A', actionId: 'act_1', svg: '<svg><g/></svg>',
                sldMetadata: null, loading: false, error: null, tab: 'action' as TabId,
            };
            render(<VisualizationPanel {...createDefaultProps({
                vlOverlay, activeTab: 'overflow', actionViewMode: 'network', onSldViewModeChange,
            })} />);
            fireEvent.click(screen.getByTestId('sld-view-mode-delta'));
            expect(onSldViewModeChange).toHaveBeenCalledWith('action', 'delta', null);
        });

        it('switches MW / Loading % from the SLD', () => {
            const onSldFlowMetricChange = vi.fn();
            const vlOverlay = {
                vlName: 'VL_A', actionId: null, svg: '<svg><g/></svg>',
                sldMetadata: null, loading: false, error: null, tab: 'n' as TabId,
                branch_loading: { L1: [40, 41] },
            };
            render(<VisualizationPanel {...createDefaultProps({
                vlOverlay, activeTab: 'overflow', flowMetric: 'p', onSldFlowMetricChange,
            })} />);
            fireEvent.click(screen.getByTestId('sld-flow-metric-loading'));
            expect(onSldFlowMetricChange).toHaveBeenCalledWith('n', 'loading', null);
        });

        it('hands the overlay the main window\'s MW / Loading % metric', () => {
            const vlOverlay = {
                vlName: 'VL_A', actionId: null, svg: '<svg><g/></svg>',
                sldMetadata: null, loading: false, error: null, tab: 'contingency' as TabId,
                branch_loading: { L1: [40, 41] },
            };
            const { rerender } = render(<VisualizationPanel {...createDefaultProps({
                vlOverlay, activeTab: 'contingency', flowMetric: 'loading',
            })} />);
            expect(screen.getByTestId('sld-overlay-metric')).toHaveTextContent('Loading %');
            rerender(<VisualizationPanel {...createDefaultProps({ vlOverlay, activeTab: 'contingency', flowMetric: 'p' })} />);
            expect(screen.queryByTestId('sld-overlay-metric')).toBeNull();
        });
    });

    // An SLD opened from a detached tab's window shows in it (useSldOverlay
    // sets `vlOverlay.hostTab`): rendered in that tab's content, which lives
    // in the popup, over the tab's controls, in that window's view.
    describe('SLD in a detached window', () => {
        const nDiagram: DiagramData = { svg: '<svg>n</svg>', metadata: null };
        const overlay = (hostTab: TabId | null, tab: TabId = 'contingency') => ({
            vlName: 'VL_A', actionId: null, svg: '<svg><g/></svg>', sldMetadata: null,
            loading: false, error: null, tab, hostTab, branch_loading: { L1: [40, 41] },
        });
        let mountNode: HTMLDivElement;
        beforeEach(() => {
            mountNode = document.createElement('div');
            document.body.appendChild(mountNode);
        });
        afterEach(() => { mountNode.remove(); });

        it('renders in the popup of its tab, under its header and over its controls, in that window\'s view', () => {
            const onSldViewModeChange = vi.fn();
            const onSldFlowMetricChange = vi.fn();
            const { container } = render(<VisualizationPanel {...createDefaultProps({
                activeTab: 'n', nDiagram, vlOverlay: overlay('contingency'),
                detachedTabs: { contingency: { window: {} as Window, mountNode } },
                actionViewMode: 'network', flowMetric: 'p',
                sldViewModeFor: (host: TabId | null) => (host === 'contingency' ? 'delta' : 'network'),
                flowMetricForTab: (tab: TabId) => (tab === 'contingency' ? 'loading' : 'p'),
                onSldViewModeChange, onSldFlowMetricChange,
            })} />);
            const sld = within(mountNode).getByTestId('sld-overlay');
            expect(container.querySelector('[data-testid="sld-overlay"]')).toBeNull();
            expect(sld.style.zIndex).toBe('350');
            expect(sld.style.top).toBe('48px');
            expect(within(mountNode).getByTestId('sld-overlay-metric')).toHaveTextContent('Loading %');
            fireEvent.click(within(mountNode).getByTestId('sld-view-mode-network'));
            expect(onSldViewModeChange).toHaveBeenCalledWith('contingency', 'network', 'contingency');
            fireEvent.click(within(mountNode).getByTestId('sld-flow-metric-p'));
            expect(onSldFlowMetricChange).toHaveBeenCalledWith('contingency', 'p', 'contingency');
        });

        it('stays in the main window when its tab is not detached (any more)', () => {
            const { container } = render(<VisualizationPanel {...createDefaultProps({
                activeTab: 'n', nDiagram, vlOverlay: overlay('contingency'),
                detachedTabs: { action: { window: {} as Window, mountNode } },
            })} />);
            const sld = container.querySelector('[data-testid="sld-overlay"]') as HTMLElement;
            expect(sld).not.toBeNull();
            expect(sld.style.zIndex).toBe('45');
            expect(sld.style.top).toBe('16px');
            expect(within(mountNode).queryByTestId('sld-overlay')).toBeNull();
        });

        it('shows in a detached Overflow Analysis & Actions window', () => {
            const result = { actions: {} } as unknown as AnalysisResult;
            render(<VisualizationPanel {...createDefaultProps({
                activeTab: 'n', nDiagram, result, n1Diagram: nDiagram, vlOverlay: overlay('overflow'),
                // The overflow iframe's messages are heard in its popup too.
                detachedTabs: { overflow: { window: { addEventListener: vi.fn(), removeEventListener: vi.fn(), closed: false } as unknown as Window, mountNode } },
            })} />);
            expect(within(mountNode).getByTestId('sld-overlay')).toBeInTheDocument();
        });

        it('opens the SLD with the tab of the gesture: the 📄 SLD button, an overflow node or pin', () => {
            const onVlOpen = vi.fn();
            const onOverflowPinDoubleClick = vi.fn();
            render(<VisualizationPanel {...createDefaultProps({
                activeTab: 'n', nDiagram, hasBranches: true, inspectQuery: 'VL_A', voltageLevels: ['VL_A'],
                detachedTabs: { n: { window: {} as Window, mountNode } },
                onVlOpen, onOverflowPinDoubleClick,
            })} />);
            fireEvent.click(within(mountNode).getByTitle('Open Single Line Diagram'));
            expect(onVlOpen).toHaveBeenLastCalledWith('VL_A', 'n');

            act(() => {
                window.dispatchEvent(new MessageEvent('message', { data: { type: 'cs4g:overflow-node-double-clicked', name: 'VL_B' } }));
                window.dispatchEvent(new MessageEvent('message', { data: { type: 'cs4g:pin-double-clicked', actionId: 'act_1', substation: 'SUB_1' } }));
            });
            expect(onVlOpen).toHaveBeenLastCalledWith('VL_B', 'overflow');
            expect(onOverflowPinDoubleClick).toHaveBeenCalledWith('act_1', 'SUB_1', 'overflow');
        });
    });

    // D4 consolidation: prove the three remaining grouped props (detach /
    // overflow / actionOverview) are unpacked and forwarded when passed as a
    // whole object — and that each is safely OPTIONAL (omitting it renders
    // the panel without that affordance, the "optional as a whole" contract).
    // These pass the grouped object DIRECTLY (bypassing the flat-override
    // partition helper) so they lock the object-prop wire contract itself.
    describe('grouped detach / overflow / actionOverview props (D4 consolidation)', () => {
        const nDiagram: DiagramData = { svg: '<svg>n</svg>', metadata: null };

        it('threads a grouped detach object through to the Tie button', () => {
            const mountNode = document.createElement('div');
            document.body.appendChild(mountNode);
            const onToggleTabTie = vi.fn();
            render(<VisualizationPanel {...createDefaultProps({
                activeTab: 'n',
                nDiagram,
                hasBranches: true,
                detach: {
                    detachedTabs: { n: { window: {} as Window, mountNode } },
                    isTabTied: () => false,
                    onToggleTabTie,
                },
            })} />);
            const tieButton = mountNode.querySelector('button[title^="Tie"]') as HTMLElement | null;
            expect(tieButton).not.toBeNull();
            fireEvent.click(tieButton!);
            expect(onToggleTabTie).toHaveBeenCalledWith('n');
            document.body.removeChild(mountNode);
        });

        it('renders no Tie affordance when the detach group is omitted', () => {
            render(<VisualizationPanel {...createDefaultProps({ activeTab: 'n', nDiagram, hasBranches: true })} />);
            expect(document.body.querySelectorAll('button[title^="Tie"]')).toHaveLength(0);
        });

        it('threads a grouped overflow object through to the layout toggle', () => {
            const onOverflowLayoutChange = vi.fn();
            render(<VisualizationPanel {...createDefaultProps({
                activeTab: 'overflow',
                layoutPath: '/tmp/grid_layout.json',
                result: {
                    pdf_url: '/results/pdf/overflow_hierarchi.html',
                    pdf_path: '/tmp/Overflow_Graph/overflow_hierarchi.html',
                    actions: {}, action_scores: null, lines_overloaded: [],
                    message: '', dc_fallback: false,
                } as AnalysisResult,
                n1Diagram: { svg: '<svg></svg>', metadata: null },
                overflow: {
                    overflowLayoutMode: 'hierarchical',
                    onOverflowLayoutChange,
                },
            })} />);
            fireEvent.click(screen.getByRole('button', { name: 'Geo' }));
            expect(onOverflowLayoutChange).toHaveBeenCalledWith('geo');
        });

        it('omits the layout toggle when the overflow group is omitted', () => {
            render(<VisualizationPanel {...createDefaultProps({
                activeTab: 'overflow',
                layoutPath: '/tmp/grid_layout.json',
                result: {
                    pdf_url: '/results/pdf/overflow_hierarchi.html',
                    pdf_path: '/tmp/Overflow_Graph/overflow_hierarchi.html',
                    actions: {}, action_scores: null, lines_overloaded: [],
                    message: '', dc_fallback: false,
                } as AnalysisResult,
            })} />);
            expect(screen.queryByRole('button', { name: 'Geo' })).not.toBeInTheDocument();
        });

        it('threads a grouped actionOverview object through to the collapsed filter strip', () => {
            render(<VisualizationPanel {...createDefaultProps({
                actionOverview: {
                    overviewFilters: DEFAULT_ACTION_OVERVIEW_FILTERS as ActionOverviewFilters,
                    onOverviewFiltersChange: vi.fn(),
                    hasActions: true,
                    sidebarCollapsed: true,
                },
            })} />);
            expect(screen.getByTestId('viz-panel-overview-filters')).toBeInTheDocument();
        });

        it('renders no inline filter strip when the actionOverview group is omitted', () => {
            render(<VisualizationPanel {...createDefaultProps({})} />);
            expect(screen.queryByTestId('viz-panel-overview-filters')).not.toBeInTheDocument();
        });
    });

    // ===== Regression tests for auto-zoom double-injection fix =====
    // The N / N-1 / action diagram containers (MemoizedSvgContainer) are kept
    // ALWAYS mounted with an empty-string placeholder.  This prevents React
    // StrictMode from double-invoking the layout effect on mount, which would
    // overwrite the viewBox that the auto-zoom effect just applied.

    describe('Always-mounted SVG containers (auto-zoom preservation)', () => {
        it('keeps N container mounted even before nDiagram loads', () => {
            const { container } = render(<VisualizationPanel {...createDefaultProps()} />);
            // Container div always present
            expect(container.querySelector('#n-svg-container')).toBeInTheDocument();
            // Placeholder message shown via overlay
            expect(screen.getByText('Load configuration to see diagram')).toBeInTheDocument();
        });

        it('keeps N-1 container mounted even before n1Diagram loads', () => {
            const { container } = render(<VisualizationPanel {...createDefaultProps({
                activeTab: 'contingency',
                selectedContingency: ['LINE_A'],
            })} />);
            expect(container.querySelector('#contingency-svg-container')).toBeInTheDocument();
            // Prompt message shown as overlay
            expect(screen.getByText(/Select a contingency element/)).toBeInTheDocument();
        });

        it('keeps N-1 container mounted while n1Loading is true (overlays loading message)', () => {
            const { container } = render(<VisualizationPanel {...createDefaultProps({
                activeTab: 'contingency',
                selectedContingency: ['LINE_A'],
                n1Loading: true,
            })} />);
            // Container still present — not unmounted by loading state
            expect(container.querySelector('#contingency-svg-container')).toBeInTheDocument();
            // Loading message overlay shown
            expect(screen.getByText('Generating N-1 Diagram...')).toBeInTheDocument();
        });

        it('keeps action container mounted even before actionDiagram loads', () => {
            const { container } = render(<VisualizationPanel {...createDefaultProps({
                activeTab: 'action',
            })} />);
            expect(container.querySelector('#action-svg-container')).toBeInTheDocument();
        });

        it('keeps action container mounted while actionDiagramLoading is true', () => {
            const { container } = render(<VisualizationPanel {...createDefaultProps({
                activeTab: 'action',
                selectedActionId: 'act_1',
                actionDiagramLoading: true,
            })} />);
            expect(container.querySelector('#action-svg-container')).toBeInTheDocument();
            expect(screen.getByText('Generating Action Variant Diagram...')).toBeInTheDocument();
        });

        it('does NOT unmount N-1 container when transitioning loading → loaded', () => {
            const { container, rerender } = render(<VisualizationPanel {...createDefaultProps({
                activeTab: 'contingency',
                selectedContingency: ['LINE_A'],
                n1Loading: true,
            })} />);
            const loadingContainer = container.querySelector('#contingency-svg-container');
            expect(loadingContainer).toBeInTheDocument();

            // Simulate fetchN1 completing
            const n1Diagram: DiagramData = {
                svg: '<svg viewBox="0 0 100 100"><g/></svg>',
                metadata: null,
            };
            rerender(<VisualizationPanel {...createDefaultProps({
                activeTab: 'contingency',
                selectedContingency: ['LINE_A'],
                n1Loading: false,
                n1Diagram,
            })} />);

            // Same container div — NOT a fresh remount
            const loadedContainer = container.querySelector('#contingency-svg-container');
            expect(loadedContainer).toBeInTheDocument();
            expect(loadedContainer).toBe(loadingContainer);
            // Loading overlay gone
            expect(screen.queryByText('Generating N-1 Diagram...')).not.toBeInTheDocument();
        });

        it('does NOT unmount N container when configLoading flips false', () => {
            const { container, rerender } = render(<VisualizationPanel {...createDefaultProps({
                configLoading: true,
            })} />);
            const initialContainer = container.querySelector('#n-svg-container');
            expect(initialContainer).toBeInTheDocument();
            expect(screen.getByText('Loading configuration...')).toBeInTheDocument();

            const nDiagram: DiagramData = {
                svg: '<svg viewBox="0 0 100 100"><g/></svg>',
                metadata: null,
            };
            rerender(<VisualizationPanel {...createDefaultProps({
                configLoading: false,
                nDiagram,
            })} />);

            const afterContainer = container.querySelector('#n-svg-container');
            expect(afterContainer).toBe(initialContainer);
            expect(screen.queryByText('Loading configuration...')).not.toBeInTheDocument();
        });
    });

    describe('Action tab "back to overview" interaction', () => {
        // The "back to overview" affordance lives INSIDE the
        // action tab label as a clickable chip around the action
        // id (data-testid="action-tab-deselect-chip"). The
        // previous top-right ✕ button was removed because it
        // overlapped with the Flow/Impacts toggle.
        const actionDiagram: DiagramData = {
            svg: '<svg viewBox="0 0 100 100"><g/></svg>',
            metadata: null,
        };

        it('renders the deselect chip when a card is selected', () => {
            render(<VisualizationPanel {...createDefaultProps({
                activeTab: 'action' as TabId,
                selectedActionId: 'action_1',
                actionDiagram,
                n1Diagram: { svg: '<svg/>', metadata: null },
            })} />);
            const chip = screen.getByTestId('action-tab-deselect-chip');
            expect(chip).toBeInTheDocument();
            expect(chip.textContent).toContain('action_1');
        });

        it('does NOT render the deselect chip when no action is selected', () => {
            render(<VisualizationPanel {...createDefaultProps({
                activeTab: 'action' as TabId,
                selectedActionId: null,
                actionDiagram,
                n1Diagram: { svg: '<svg/>', metadata: null },
            })} />);
            expect(screen.queryByTestId('action-tab-deselect-chip')).not.toBeInTheDocument();
            // The default label is shown instead.
            expect(screen.getByText('Remedial action')).toBeInTheDocument();
        });

        it('clicking the chip closes the action and goes back to the overflow tab, not through the tab button', async () => {
            const onActionSelect = vi.fn();
            const onTabChange = vi.fn();
            render(<VisualizationPanel {...createDefaultProps({
                activeTab: 'action' as TabId,
                selectedActionId: 'action_1',
                actionDiagram,
                n1Diagram: { svg: '<svg/>', metadata: null },
                onActionSelect,
                onTabChange,
            })} />);
            await userEvent.click(screen.getByTestId('action-tab-deselect-chip'));
            expect(onActionSelect).toHaveBeenCalledWith(null);
            // Back to the actions overview; stopPropagation keeps the
            // parent <button> from also selecting the action tab.
            expect(onTabChange).toHaveBeenCalledTimes(1);
            expect(onTabChange).toHaveBeenCalledWith('overflow');
        });

        it('Enter / Space on the chip also deselects the action (keyboard accessibility)', () => {
            const onActionSelect = vi.fn();
            render(<VisualizationPanel {...createDefaultProps({
                activeTab: 'action' as TabId,
                selectedActionId: 'action_1',
                actionDiagram,
                n1Diagram: { svg: '<svg/>', metadata: null },
                onActionSelect,
            })} />);
            const chip = screen.getByTestId('action-tab-deselect-chip');
            chip.focus();
            // Use fireEvent.keyDown directly to exercise the
            // span's role="button" + onKeyDown handler.
            fireEvent.keyDown(chip, { key: 'Enter' });
            expect(onActionSelect).toHaveBeenCalledWith(null);
        });
    });

    describe('detached action tab deselect', () => {
        it('shows a deselect button in the detached header when an action is selected', () => {
            const mountNode = document.createElement('div');
            document.body.appendChild(mountNode);
            render(<VisualizationPanel {...createDefaultProps({
                activeTab: 'action',
                selectedActionId: 'act_42',
                n1Diagram: { svg: '<svg></svg>' },
                actionDiagram: { svg: '<svg></svg>' },
                detachedTabs: { action: { window: {} as Window, mountNode } },
                onActionSelect: vi.fn(),
            })} />);
            // The deselect button lives inside the portal target
            // (mountNode), not in testing-library's container.
            const btn = mountNode.querySelector('[data-testid="detached-action-deselect"]');
            expect(btn).not.toBeNull();
            document.body.removeChild(mountNode);
        });

        it('does NOT show a deselect button when no action is selected', () => {
            const mountNode = document.createElement('div');
            document.body.appendChild(mountNode);
            render(<VisualizationPanel {...createDefaultProps({
                activeTab: 'action',
                selectedActionId: null,
                n1Diagram: { svg: '<svg></svg>' },
                detachedTabs: { action: { window: {} as Window, mountNode } },
            })} />);
            expect(mountNode.querySelector('[data-testid="detached-action-deselect"]')).toBeNull();
            document.body.removeChild(mountNode);
        });

        it('calls onActionSelect(null) when the detached deselect button is clicked', () => {
            const mountNode = document.createElement('div');
            document.body.appendChild(mountNode);
            const onActionSelect = vi.fn();
            render(<VisualizationPanel {...createDefaultProps({
                activeTab: 'action',
                selectedActionId: 'act_42',
                n1Diagram: { svg: '<svg></svg>' },
                actionDiagram: { svg: '<svg></svg>' },
                detachedTabs: { action: { window: {} as Window, mountNode } },
                onActionSelect,
            })} />);
            const btn = mountNode.querySelector('[data-testid="detached-action-deselect"]') as HTMLElement;
            fireEvent.click(btn);
            expect(onActionSelect).toHaveBeenCalledWith(null);
            document.body.removeChild(mountNode);
        });
    });

    describe('detached overflow tab (Geo) Tie button', () => {
        // The hierarchical view listens to its iframe's messages on the popup too.
        const popupWindow = () => ({ addEventListener: vi.fn(), removeEventListener: vi.fn(), closed: false }) as unknown as Window;
        it('shows the Tie button in the detached Geo view', () => {
            const mountNode = document.createElement('div');
            document.body.appendChild(mountNode);
            render(<VisualizationPanel {...createDefaultProps({
                activeTab: 'n',
                n1Diagram: { svg: '<svg viewBox="0 0 100 100"></svg>' },
                detachedTabs: { overflow: { window: popupWindow(), mountNode } },
                isTabTied: () => false,
                onToggleTabTie: vi.fn(),
            })} />);
            // In the Geo view's control cluster (above the Unzoom button).
            const btn = mountNode.querySelector('[data-testid="overview-tie-button"]');
            expect(btn).not.toBeNull();
            expect(btn!.textContent).toContain('Tie');
            document.body.removeChild(mountNode);
        });

        it('does NOT show the Geo Tie button while the overflow tab is not detached', () => {
            render(<VisualizationPanel {...createDefaultProps({
                activeTab: 'overflow',
                n1Diagram: { svg: '<svg viewBox="0 0 100 100"></svg>' },
                isTabTied: () => false,
                onToggleTabTie: vi.fn(),
            })} />);
            expect(screen.queryByTestId('overview-tie-button')).toBeNull();
        });

        it('calls onToggleTabTie("overflow") when clicked', () => {
            const mountNode = document.createElement('div');
            document.body.appendChild(mountNode);
            const onToggleTabTie = vi.fn();
            render(<VisualizationPanel {...createDefaultProps({
                activeTab: 'n',
                n1Diagram: { svg: '<svg viewBox="0 0 100 100"></svg>' },
                detachedTabs: { overflow: { window: popupWindow(), mountNode } },
                isTabTied: () => false,
                onToggleTabTie,
            })} />);
            const btn = mountNode.querySelector('[data-testid="overview-tie-button"]') as HTMLElement;
            fireEvent.click(btn);
            expect(onToggleTabTie).toHaveBeenCalledWith('overflow');
            document.body.removeChild(mountNode);
        });
    });

    describe('Overflow Analysis tab — Hierarchical / Geo toggle', () => {
        const N1: DiagramData = { svg: '<svg></svg>', metadata: null };
        const overflowResult = {
            pdf_url: '/results/pdf/overflow_hierarchi.html',
            pdf_path: '/tmp/Overflow_Graph/overflow_hierarchi.html',
            actions: {},
            action_scores: null,
            lines_overloaded: [],
            message: '',
            dc_fallback: false,
        } as AnalysisResult;
        const propsWithOverflow = (overrides: Record<string, unknown> = {}) =>
            createDefaultProps({ activeTab: 'overflow', n1Diagram: N1, result: overflowResult, ...overrides });

        it('renders the segmented pill when pdf_url is set and handler provided', () => {
            render(<VisualizationPanel {...propsWithOverflow({
                overflowLayoutMode: 'hierarchical',
                onOverflowLayoutChange: vi.fn(),
            })} />);
            expect(screen.getByRole('button', { name: 'Hierarchical' })).toBeInTheDocument();
            expect(screen.getByRole('button', { name: 'Geo' })).toBeInTheDocument();
        });

        it('disables Geo until the N-1 diagram it draws on is loaded — no layout file needed', () => {
            render(<VisualizationPanel {...propsWithOverflow({
                n1Diagram: null,
                overflowLayoutMode: 'hierarchical',
                onOverflowLayoutChange: vi.fn(),
                layoutPath: '',
            })} />);
            const geoBtn = screen.getByRole('button', { name: 'Geo' });
            expect(geoBtn).toBeDisabled();
            expect(geoBtn).toHaveAttribute('title', expect.stringContaining('N-1 diagram') as unknown as string);
        });

        it('enables Geo without a grid_layout.json', () => {
            render(<VisualizationPanel {...propsWithOverflow({
                overflowLayoutMode: 'hierarchical',
                onOverflowLayoutChange: vi.fn(),
                layoutPath: '',
            })} />);
            expect(screen.getByRole('button', { name: 'Geo' })).toBeEnabled();
        });

        it('calls onOverflowLayoutChange with the target mode on click', () => {
            const onOverflowLayoutChange = vi.fn();
            render(<VisualizationPanel {...propsWithOverflow({
                overflowLayoutMode: 'hierarchical',
                onOverflowLayoutChange,
            })} />);
            fireEvent.click(screen.getByRole('button', { name: 'Geo' }));
            expect(onOverflowLayoutChange).toHaveBeenCalledWith('geo');
            fireEvent.click(screen.getByRole('button', { name: 'Hierarchical' }));
            expect(onOverflowLayoutChange).toHaveBeenCalledWith('hierarchical');
        });

        it('marks the active mode via aria-pressed', () => {
            const { rerender } = render(<VisualizationPanel {...propsWithOverflow({
                overflowLayoutMode: 'geo',
                onOverflowLayoutChange: vi.fn(),
            })} />);
            expect(screen.getByRole('button', { name: 'Geo' })).toHaveAttribute('aria-pressed', 'true');
            expect(screen.getByRole('button', { name: 'Hierarchical' })).toHaveAttribute('aria-pressed', 'false');
            rerender(<VisualizationPanel {...propsWithOverflow({
                overflowLayoutMode: 'hierarchical',
                onOverflowLayoutChange: vi.fn(),
            })} />);
            expect(screen.getByRole('button', { name: 'Hierarchical' })).toHaveAttribute('aria-pressed', 'true');
        });

        it('Geo draws the graph over the N-1 diagram; the hierarchical iframe stays mounted, hidden', () => {
            const { rerender } = render(<VisualizationPanel {...propsWithOverflow({
                overflowLayoutMode: 'hierarchical',
                onOverflowLayoutChange: vi.fn(),
            })} />);
            // Both stay mounted (the map keeps its zoom): one shown at a time.
            expect(screen.getByTestId('overflow-geo-view')).toHaveStyle({ display: 'none' });
            expect(screen.getByTitle('Overflow Graph')).toHaveStyle({ display: 'block' });
            rerender(<VisualizationPanel {...propsWithOverflow({
                overflowLayoutMode: 'geo',
                onOverflowLayoutChange: vi.fn(),
            })} />);
            expect(screen.getByTestId('overflow-geo-view')).toHaveStyle({ display: 'block' });
            expect(screen.getByTitle('Overflow Graph')).toHaveStyle({ display: 'none' });
        });

        it('asks the server for the hierarchical graph when its view is first opened, not before', () => {
            const graph = () => document.querySelector('iframe[title="Overflow Graph"]');
            const panel = (overflowLayoutMode: 'geo' | 'hierarchical', file: string) => (
                <VisualizationPanel {...propsWithOverflow({
                    overflowLayoutMode, onOverflowLayoutChange: vi.fn(), result: { ...overflowResult, pdf_url: `/results/pdf/${file}` },
                })} />
            );
            const { rerender } = render(panel('geo', 'first.html'));
            expect(graph()).toBeNull();
            rerender(panel('hierarchical', 'first.html'));
            const opened = graph();
            expect(opened).toHaveAttribute('src', expect.stringContaining('first.html') as unknown as string);
            // Back to Geo: the same iframe, hidden, so the view holds its state.
            rerender(panel('geo', 'first.html'));
            expect(graph()).toBe(opened);
            // Another analysis: its graph waits for the view to be opened again.
            rerender(panel('geo', 'second.html'));
            expect(graph()).toBeNull();
            rerender(panel('hierarchical', 'second.html'));
            expect(graph()).toHaveAttribute('src', expect.stringContaining('second.html') as unknown as string);
        });

        it('puts the Values switch under Geo | Hierarchical, in Geo: the graph\'s line values', () => {
            const onToggleValues = vi.fn();
            const branchLabels = { metaIndexes: {}, showValues: true, onToggleValues };
            const { rerender } = render(<VisualizationPanel {...propsWithOverflow({
                overflowLayoutMode: 'geo', onOverflowLayoutChange: vi.fn(), branchLabels,
            })} />);
            const sw = screen.getByTestId('values-switch-overflow');
            expect(sw).toHaveAttribute('aria-checked', 'true');
            fireEvent.click(sw);
            expect(onToggleValues).toHaveBeenCalledWith(false);
            // The hierarchical viewer draws its own values.
            rerender(<VisualizationPanel {...propsWithOverflow({
                overflowLayoutMode: 'hierarchical', onOverflowLayoutChange: vi.fn(), branchLabels,
            })} />);
            expect(screen.queryByTestId('values-switch-overflow')).toBeNull();
        });

        it('lists Geo first: the tab opens on it', () => {
            render(<VisualizationPanel {...propsWithOverflow({ overflowLayoutMode: 'geo', onOverflowLayoutChange: vi.fn() })} />);
            const [first, second] = screen.getAllByRole('button', { name: /^(Geo|Hierarchical)$/ });
            expect(first).toHaveTextContent('Geo');
            expect(second).toHaveTextContent('Hierarchical');
        });

        it('does not render the pill on other tabs', () => {
            render(<VisualizationPanel {...createDefaultProps({
                activeTab: 'n',
                result: {
                    pdf_url: '/results/pdf/overflow.html',
                    pdf_path: '/tmp/overflow.html',
                    actions: {},
                    action_scores: null,
                    lines_overloaded: [],
                    message: '',
                    dc_fallback: false,
                } as AnalysisResult,
                overflowLayoutMode: 'hierarchical',
                onOverflowLayoutChange: vi.fn(),
            })} />);
            // The pill is rendered inside the overflow tab only, so
            // Hierarchical / Geo buttons must not be queryable when
            // another tab is active.
            expect(screen.queryByRole('button', { name: 'Hierarchical' })).toBeNull();
            expect(screen.queryByRole('button', { name: 'Geo' })).toBeNull();
        });
    });

    describe('kV voltage filter', () => {
        // Regression guard for the collapse-at-max bug: when the user pulled
        // both handles together to maxV, the default z-order pinned the high
        // handle (it cannot move beyond maxV) and hid the low handle beneath
        // it, so the range could no longer be expanded.
        const openFilter = async () => {
            const toggle = screen.getByTitle('Show voltage filter');
            await userEvent.click(toggle);
        };
        const sliders = () =>
            document.querySelectorAll<HTMLInputElement>('.voltage-slider-container input[type=range]');

        it('puts the high handle on top by default when the range is not collapsed at maxV', async () => {
            render(<VisualizationPanel {...createDefaultProps({
                uniqueVoltages: [25, 225, 400],
                voltageRange: [25, 400] as [number, number],
            })} />);
            await openFilter();
            const [low, high] = sliders();
            expect(parseInt(low.style.zIndex, 10)).toBeLessThan(parseInt(high.style.zIndex, 10));
        });

        it('raises the low handle above the high handle when both are collapsed at maxV', async () => {
            render(<VisualizationPanel {...createDefaultProps({
                uniqueVoltages: [25, 225, 400],
                voltageRange: [400, 400] as [number, number],
            })} />);
            await openFilter();
            const [low, high] = sliders();
            expect(parseInt(low.style.zIndex, 10)).toBeGreaterThan(parseInt(high.style.zIndex, 10));
        });

        it('keeps the high handle on top when both are collapsed at minV (high can still move up)', async () => {
            render(<VisualizationPanel {...createDefaultProps({
                uniqueVoltages: [25, 225, 400],
                voltageRange: [25, 25] as [number, number],
            })} />);
            await openFilter();
            const [low, high] = sliders();
            expect(parseInt(low.style.zIndex, 10)).toBeLessThan(parseInt(high.style.zIndex, 10));
        });
    });

    // ===== readability-feed PR: ActionFilterRings ride along when the
    // sidebar is collapsed. The strip moves into the tab row on the
    // left so the operator can still tune the overview filter without
    // re-expanding the sidebar.
    describe('Overview filter strip when the sidebar is collapsed', () => {
        const filterProps = (overrides: Record<string, unknown> = {}) => createDefaultProps({
            overviewFilters: DEFAULT_ACTION_OVERVIEW_FILTERS as ActionOverviewFilters,
            onOverviewFiltersChange: vi.fn(),
            hasActions: true,
            sidebarCollapsed: true,
            ...overrides,
        });

        it('renders the inline filter strip when sidebar is collapsed and actions exist', () => {
            render(<VisualizationPanel {...filterProps()} />);
            expect(screen.getByTestId('viz-panel-overview-filters')).toBeInTheDocument();
        });

        it('hides the inline filter strip when the sidebar is expanded', () => {
            render(<VisualizationPanel {...filterProps({ sidebarCollapsed: false })} />);
            expect(screen.queryByTestId('viz-panel-overview-filters')).not.toBeInTheDocument();
        });

        it('hides the inline filter strip when there are no actions to filter', () => {
            render(<VisualizationPanel {...filterProps({ hasActions: false })} />);
            expect(screen.queryByTestId('viz-panel-overview-filters')).not.toBeInTheDocument();
        });

        it('hides the inline filter strip when no filter state is wired', () => {
            render(<VisualizationPanel {...filterProps({ overviewFilters: undefined, onOverviewFiltersChange: undefined })} />);
            expect(screen.queryByTestId('viz-panel-overview-filters')).not.toBeInTheDocument();
        });
    });
});
