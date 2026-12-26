// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study. 

import React, { useState, useMemo, useCallback, type RefObject } from 'react';
import { interactionLogger } from '../utils/interactionLogger';
import type { ActionDetail, DiagramData, AnalysisResult, TabId, VlOverlay, SldTab, MetadataIndex, ActionOverviewFilters, UnsimulatedActionScoreInfo, FeedRevealState, FlowMetric, BranchLabelControls } from '../types';
import MemoizedSvgContainer from './MemoizedSvgContainer';
import SldOverlay from './SldOverlay';
import DetachableTabHost from './DetachableTabHost';
import ActionCardPopover from './ActionCardPopover';
import OverflowGeoView from './OverflowGeoView';
import DiagramLegend from './DiagramLegend';
import FlowViewToggles, { ValuesSwitch } from './FlowViewToggles';
import ContingencyActionPins from './ContingencyActionPins';
import BranchLabelLayer from './BranchLabelLayer';
import VlLabelLayer from './VlLabelLayer';
import DiagramLabelToggles from './DiagramLabelToggles';
import ZoomControls from './ZoomControls';
import InspectSearchField from './InspectSearchField';
import { filterInspectables } from '../utils/inspectables';
import { stateLabel } from '../utils/stateTables';
import DetachedPlaceholder from './DetachedPlaceholder';
import VisualizationTabBar, { ACTION_TAB_LABEL, OVERFLOW_TAB_LABEL } from './VisualizationTabBar';
import ContextMapView from './ContextMapView';
import type { ContextMapState } from '../hooks/useContextMap';
import type { DetachedTabsMap } from '../hooks/useDetachedTabs';
import type { TabTables } from '../hooks/useStateTable';
import type { PZInstance } from '../hooks/useTiedTabsSync';
import { useOverflowIframe } from '../hooks/useOverflowIframe';
import { API_BASE_URL } from '../api';
import { colors } from '../styles/tokens';
import {
    computePopoverStyle,
    POPOVER_WIDTH,
    POPOVER_MAX_HEIGHT,
} from '../utils/popoverPlacement';

// Module-level stable references so React.memo children don't
// break referential equality on every parent render.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const NOOP_ACTION_SELECT = (_id: string | null) => { /* intentional no-op */ };
const EMPTY_STRING_ARRAY: readonly string[] = [];

/**
 * Interactive SLD topology-edit wiring, grouped into one cohesive prop
 * (D4) instead of ~22 individual props. Optional as a whole — when absent
 * the SLD overlay renders without the Edit affordance (legacy behaviour).
 * App builds it from the `useManualSimulation` / `useSldTopologyEdit`
 * facade; see `App.tsx`.
 */
export interface SldEditControls {
    sldEditMode?: boolean;
    onSldEditModeChange?: (next: boolean) => void;
    sldEditPendingSwitches?: Record<string, boolean>;
    sldEditPendingChanges?: import('../hooks/useSldTopologyEdit').SwitchToggleEntry[];
    onSldSwitchClick?: (equipmentId: string) => void;
    sldEditPendingInjections?: Record<string, number>;
    sldEditInjectionChanges?: import('../hooks/useSldTopologyEdit').InjectionChangeEntry[];
    onSldInjectionStage?: (equipmentId: string, targetP: number) => void;
    onSldInjectionRemove?: (equipmentId: string) => void;
    onSldEditSimulate?: () => void;
    onSldEditReset?: () => void;
    sldEditBusy?: boolean;
    sldEditCombinedWithActionId?: string | null;
    sldPreviewSvg?: string | null;
    sldPreviewMetadata?: string | null;
    sldPreviewLoading?: boolean;
    sldFocusedSwitchId?: string | null;
    onSldSwitchFocus?: (equipmentId: string | null) => void;
    onSldSwitchRemove?: (equipmentId: string) => void;
    onSldSwitchRemoveMany?: (equipmentIds: string[]) => void;
    /** Navigate the SLD overlay to a branch extremity's voltage level. */
    onSldNavigateToVl?: (vlId: string) => void;
}

/**
 * Detached-tabs wiring, grouped (D4). Optional as a whole — call sites /
 * tests that don't use the detach feature omit it. Built by App from
 * `useDetachedTabs` / `useTiedTabsSync`.
 */
export interface DetachControls {
    /** Map of tabs currently living in a secondary browser window. */
    detachedTabs?: DetachedTabsMap;
    onDetachTab?: (tab: TabId) => void;
    onReattachTab?: (tab: TabId) => void;
    onFocusDetachedTab?: (tab: TabId) => void;
    /** True iff the given tab is currently "tied" to the main window's activeTab. */
    isTabTied?: (tab: TabId) => boolean;
    onToggleTabTie?: (tab: TabId) => void;
}

/**
 * Overflow Analysis & Actions tab wiring, grouped (D4): the hierarchical/geo
 * layout toggle plus the action-pin controls. Optional as a whole.
 */
export interface OverflowControls {
    overflowLayoutMode?: 'hierarchical' | 'geo';
    onOverflowLayoutChange?: (mode: 'hierarchical' | 'geo') => void;
    /** Single click on an overflow-graph action pin — focus the feed card. */
    onOverflowPinPreview?: (actionId: string) => void;
    /** Double-click on an action pin (either view, or the Contingency tab's) — route to the post-action SLD; `fromTab`: the pin's tab. */
    onOverflowPinDoubleClick?: (actionId: string, substation: string, fromTab?: TabId) => void;
    /** Pre-computed pin descriptors posted to the overflow-graph iframe (their substation serves Geo too). */
    overflowPins?: ReadonlyArray<import('../utils/svg/overflowPinPayload').OverflowPin>;
    /** The pins, on both views — on by default. */
    overflowPinsEnabled?: boolean;
    onOverflowPinsToggle?: (enabled: boolean) => void;
}

/**
 * Action-overview wiring, grouped (D4): the pin-interaction handlers,
 * selection/rejection sets, filter state, and un-simulated pin metadata
 * the Overflow Analysis & Actions tab's Geo view (the former Remedial
 * action overview) reads. Optional as a whole.
 */
export interface ActionOverviewControls {
    n1MetaIndex?: MetadataIndex | null;
    onActionSelect?: (actionId: string | null) => void;
    onActionFavorite?: (actionId: string) => void;
    onActionReject?: (actionId: string) => void;
    selectedActionIds?: Set<string>;
    rejectedActionIds?: Set<string>;
    onPinPreview?: (actionId: string) => void;
    onOverviewPzChange?: (pz: PZInstance) => void;
    monitoringFactor?: number;
    displayName?: (id: string) => string;
    overviewFilters?: ActionOverviewFilters;
    onOverviewFiltersChange?: (next: ActionOverviewFilters) => void;
    sidebarCollapsed?: boolean;
    hasActions?: boolean;
    unsimulatedActionIds?: readonly string[];
    unsimulatedActionInfo?: Readonly<Record<string, UnsimulatedActionScoreInfo>>;
    onSimulateUnsimulatedAction?: (actionId: string) => void;
    /** Progressive reveal of the suggestions in the feed: badge listed pins, fade hidden ones. */
    feedReveal?: FeedRevealState;
    /** The action pins on the Contingency tab too — the setting, or its Pins switch — and that switch. */
    contingencyPins?: boolean;
    onContingencyPinsToggle?: (enabled: boolean) => void;
}

interface VisualizationPanelProps {
    activeTab: TabId;
    /** Context tab (Carte-Front situation map) — absent in isolated tests; no tab when unavailable. */
    contextMap?: ContextMapState;
    /** The N-1 diagram is ready but not yet seen (the contingency opened on Context): its tab glows. */
    n1Attention?: boolean;
    /** An action simulated from Overflow Analysis & Actions, not yet looked at: the Remedial action tab glows. */
    actionAttention?: boolean;
    configLoading: boolean;
    onTabChange: (tab: TabId) => void;
    nDiagram: DiagramData | null;
    n1Diagram: DiagramData | null;
    n1Loading: boolean;
    actionDiagram: DiagramData | null;
    actionDiagramLoading: boolean;
    selectedActionId: string | null;
    result: AnalysisResult | null;
    /**
     * The actions the pins show — ``result.actions`` without the
     * suggestions that repeat an action the operator simulated
     * (``utils/actionTwins``). Defaults to ``result.actions``.
     */
    pinActions?: Record<string, ActionDetail>;
    analysisLoading: boolean;
    nSvgContainerRef: RefObject<HTMLDivElement | null>;
    n1SvgContainerRef: RefObject<HTMLDivElement | null>;
    actionSvgContainerRef: RefObject<HTMLDivElement | null>;
    uniqueVoltages: number[];
    voltageRange: [number, number];
    onVoltageRangeChange: (range: [number, number]) => void;
    actionViewMode: 'network' | 'delta';
    /** The SLD's N-1 sub-tab in its Overflow graph mode (the graph's reports), and its switch. */
    sldOverflowGraph?: boolean;
    onSldOverflowGraphChange?: (on: boolean) => void;
    /** The main window's MW / Loading % metric — the SLD overlay follows it, as it follows `actionViewMode`. */
    flowMetric?: FlowMetric;
    onViewModeChange: (mode: 'network' | 'delta') => void;
    /**
     * Resolves the Flow/Impacts view mode for a specific tab. A
     * detached tab has its own view mode independent of the main
     * window's `actionViewMode` — see App.tsx's `detachedViewModes`.
     */
    viewModeForTab?: (tab: TabId) => 'network' | 'delta';
    /**
     * Per-tab Flow/Impacts toggle handler. Routes the change into
     * either the main-window `actionViewMode` or the detached
     * tab's entry in `detachedViewModes` based on whether the tab
     * is currently detached.
     */
    onViewModeChangeForTab?: (tab: TabId, mode: 'network' | 'delta') => void;
    /** Flows / Impacts of the SLD shown in a detached tab's window (`hostTab`) — null: the main window's (`actionViewMode`, the default). */
    sldViewModeFor?: (hostTab: TabId | null) => 'network' | 'delta';
    /** Flows / Impacts switched from the SLD overlay — the mode of the window it shows in (`hostTab`; null: the main one). Without it the overlay only shows it. */
    onSldViewModeChange?: (tab: SldTab, mode: 'network' | 'delta', hostTab?: TabId | null) => void;
    /** MW / Loading % switched from the SLD overlay — the metric of the window it shows in. Without it the overlay only shows it. */
    onSldFlowMetricChange?: (tab: SldTab, metric: FlowMetric, hostTab?: TabId | null) => void;
    /** Active power vs loading rate of a tab, and its toggle handler —
     *  window-scoped like the view mode. Without them: MW, no toggle effect. */
    flowMetricForTab?: (tab: TabId) => FlowMetric;
    onFlowMetricChangeForTab?: (tab: TabId, metric: FlowMetric) => void;
    /** The readable flow labels (BranchLabelLayer): each tab's metadata index, the value labels toggle. */
    branchLabels?: BranchLabelControls;
    /** Overflow Analysis tab wiring (layout toggle + action pins), grouped (D4). See OverflowControls. */
    overflow?: OverflowControls;
    /** The tabs' Table buttons (`useStateTable`). */
    tables?: TabTables;
    inspectQuery: string;
    onInspectQueryChange: (query: string) => void;
    /**
     * Same as `onInspectQueryChange` but records which tab the
     * auto-zoom should target — used by per-tab overlays rendered
     * inside a detached popup so they zoom their own tab instead of
     * the main-window activeTab.
     */
    onInspectQueryChangeFor?: (targetTab: TabId, query: string) => void;
    inspectableItems: string[];
    onResetView: (targetTab?: TabId) => void;
    onZoomIn: (targetTab?: TabId) => void;
    onZoomOut: (targetTab?: TabId) => void;
    hasBranches: boolean;
    /** Currently APPLIED contingency (list of element IDs disconnected). */
    selectedContingency: string[];
    /** Overloads kept in the Overloads panel — narrows the SLD's N-1 halos as on the NAD. */
    selectedOverloads?: Set<string>;
    vlOverlay: VlOverlay | null;
    onOverlayClose: () => void;
    onOverlaySldTabChange: (tab: SldTab) => void;
    /** Interactive SLD topology-edit wiring, grouped (D4). See SldEditControls. */
    sldEdit?: SldEditControls;
    voltageLevels: string[];
    /** Open a VL's SLD — `fromTab`: the tab of the gesture; a detached one's window shows it. */
    onVlOpen: (vlName: string, fromTab?: TabId) => void;
    networkPath: string;
    layoutPath: string;
    onOpenSettings: (tab?: 'recommender' | 'configurations' | 'paths') => void;
    /** Detached-tabs wiring, grouped (D4). See DetachControls. */
    detach?: DetachControls;
    /** Action-overview wiring (pins, selection, filters), grouped (D4). See ActionOverviewControls. */
    actionOverview?: ActionOverviewControls;
    /**
     * When false, voltage-level labels rendered by pypowsybl inside the
     * NAD's `<foreignObject class="nad-text-nodes">` are hidden via CSS.
     * The VL name remains accessible as a native `<title>` tooltip on
     * hover over each bus-node group. Default is true.
     */
    showVoltageLevelNames?: boolean;
    onToggleVoltageLevelNames?: (show: boolean) => void;
}


const VisualizationPanel: React.FC<VisualizationPanelProps> = ({
    activeTab,
    contextMap,
    configLoading,
    onTabChange,
    nDiagram,
    n1Diagram,
    n1Loading,
    n1Attention = false,
    actionAttention = false,
    actionDiagram,
    actionDiagramLoading,
    selectedActionId,
    result,
    pinActions = result?.actions,
    analysisLoading,
    nSvgContainerRef,
    n1SvgContainerRef,
    actionSvgContainerRef,
    uniqueVoltages,
    voltageRange,
    onVoltageRangeChange,
    actionViewMode,
    sldOverflowGraph,
    onSldOverflowGraphChange,
    flowMetric,
    onViewModeChange,
    inspectQuery,
    onInspectQueryChange,
    inspectableItems,
    onResetView,
    onZoomIn,
    onZoomOut,
    hasBranches,
    selectedContingency,
    selectedOverloads,
    vlOverlay,
    onOverlayClose,
    onOverlaySldTabChange,
    sldEdit,
    detach,
    overflow,
    tables,
    actionOverview,
    voltageLevels,
    onVlOpen,
    networkPath,
    layoutPath,
    onOpenSettings,
    onInspectQueryChangeFor,
    viewModeForTab,
    onViewModeChangeForTab,
    sldViewModeFor,
    onSldViewModeChange,
    onSldFlowMetricChange,
    flowMetricForTab,
    onFlowMetricChangeForTab,
    branchLabels,
    showVoltageLevelNames = true,
    onToggleVoltageLevelNames,
}) => {
    // Unpack the grouped SLD-edit controls (D4) so the body below keeps
    // referring to the individual fields unchanged.
    const {
        sldEditMode,
        onSldEditModeChange,
        sldEditPendingSwitches,
        sldEditPendingChanges,
        onSldSwitchClick,
        sldEditPendingInjections,
        sldEditInjectionChanges,
        onSldInjectionStage,
        onSldInjectionRemove,
        onSldEditSimulate,
        onSldEditReset,
        sldEditBusy,
        sldEditCombinedWithActionId,
        sldPreviewSvg,
        sldPreviewMetadata,
        sldPreviewLoading,
        sldFocusedSwitchId,
        onSldSwitchFocus,
        onSldSwitchRemove,
        onSldSwitchRemoveMany,
        onSldNavigateToVl,
    } = sldEdit ?? {};
    // Detached-tabs / overflow / action-overview controls, grouped (D4) —
    // unpacked here so the body below keeps referring to the individual
    // fields unchanged (defaults preserved from the former props).
    const {
        detachedTabs = {},
        onDetachTab,
        onReattachTab,
        onFocusDetachedTab,
        isTabTied,
        onToggleTabTie,
    } = detach ?? {};
    const {
        overflowLayoutMode,
        onOverflowLayoutChange,
        onOverflowPinPreview,
        onOverflowPinDoubleClick,
        overflowPins,
        overflowPinsEnabled = true,
        onOverflowPinsToggle,
    } = overflow ?? {};
    const {
        n1MetaIndex,
        onActionSelect,
        onActionFavorite,
        onActionReject,
        selectedActionIds,
        rejectedActionIds,
        onPinPreview,
        onOverviewPzChange,
        monitoringFactor,
        displayName,
        overviewFilters,
        onOverviewFiltersChange,
        sidebarCollapsed,
        hasActions,
        unsimulatedActionIds,
        unsimulatedActionInfo,
        onSimulateUnsimulatedAction,
        feedReveal,
        contingencyPins = false,
        onContingencyPinsToggle,
    } = actionOverview ?? {};

    // No-op fallbacks so conditional branches don't need to guard.
    const detachTabCb = onDetachTab ?? (() => {});
    const reattachTabCb = onReattachTab ?? (() => {});
    const focusDetachedTabCb = onFocusDetachedTab ?? (() => {});
    const inspectQueryChangeForCb = onInspectQueryChangeFor
        ?? ((_tab: TabId, q: string) => onInspectQueryChange(q));
    // When the per-tab view mode hooks are not wired up (older call
    // sites / tests) we fall back to the global `actionViewMode`
    // state passed in as a prop. That preserves backward compatibility.
    const viewModeForTabFn = viewModeForTab ?? (() => actionViewMode);
    const viewModeChangeForTabCb = onViewModeChangeForTab ?? ((_tab: TabId, mode: 'network' | 'delta') => onViewModeChange(mode));
    const flowMetricForTabFn = flowMetricForTab ?? ((): FlowMetric => 'p');
    const flowMetricChangeForTabCb = onFlowMetricChangeForTab ?? (() => {});
    const isTabTiedFn = isTabTied ?? (() => false);
    const toggleTabTieCb = onToggleTabTie ?? (() => {});

    // Stable fallbacks for the OverflowGeoView props so that
    // React.memo on the child doesn't break on every parent render.
    const actionSelectCb = onActionSelect ?? NOOP_ACTION_SELECT;
    const overloadedLinesMemo = React.useMemo(
        () => n1Diagram?.lines_overloaded ?? result?.lines_overloaded ?? EMPTY_STRING_ARRAY,
        [n1Diagram?.lines_overloaded, result?.lines_overloaded],
    );
    // The voltage levels the names (VlLabelLayer) set first: both ends of the
    // contingency and of each overloaded line.
    const emphasisBranches = React.useMemo(
        () => [...selectedContingency, ...overloadedLinesMemo],
        [selectedContingency, overloadedLinesMemo],
    );
    // Pins exist once an analysis or a manual simulation has given actions:
    // the Contingency tab's Pins switch only shows then.
    const hasPins = !!hasActions || !!unsimulatedActionIds?.length;
    const [warningDismissed, setWarningDismissed] = useState(false);
    const [voltageFilterExpanded, setVoltageFilterExpanded] = useState(false);

    const hasAnyDiagram = !!(nDiagram?.svg || n1Diagram?.svg || actionDiagram?.svg);
    const showPathWarning = !warningDismissed && !hasAnyDiagram;

    // The SLD openers of the Overflow Analysis & Actions and Contingency
    // tabs say which tab the gesture came from: a detached one's window
    // shows the SLD. Stable, for the memoised OverflowGeoView.
    const overflowVlOpen = useCallback((vlId: string) => onVlOpen(vlId, 'overflow'), [onVlOpen]);
    const pinDoubleClickFrom = useMemo(() => {
        const from = (fromTab: TabId) => onOverflowPinDoubleClick
            && ((actionId: string, substation: string) => onOverflowPinDoubleClick(actionId, substation, fromTab));
        return { overflow: from('overflow'), contingency: from('contingency') };
    }, [onOverflowPinDoubleClick]);

    // Overflow Analysis & Actions shows Geo unless asked for the
    // hierarchical graph — which needs an analysis' overflow file.
    const overflowGeo = overflowLayoutMode !== 'hierarchical' || !result?.pdf_url;

    // Overflow-graph iframe ↔ parent-window plumbing (handshake,
    // pin / filter / node messages, popover state with outside-click
    // dismissal, pin & filter broadcasts). See useOverflowIframe.
    const {
        overflowIframeMounted,
        overflowIframeRef,
        overflowPopoverRef,
        overflowPopoverPin,
        setOverflowPopoverPin,
        overflowPopoverViewport,
        setOverflowPopoverViewport,
    } = useOverflowIframe({
        pdfUrl: result?.pdf_url,
        shown: !overflowGeo,
        overflowPinsEnabled,
        overflowPins,
        overviewFilters,
        overflowGraphTime: result?.overflow_graph_time ?? null,
        onOverflowPinPreview,
        onOverflowPinDoubleClick: pinDoubleClickFrom.overflow,
        onSimulateUnsimulatedAction,
        onOverviewFiltersChange,
        onOverflowPinsToggle,
        onVlOpen: overflowVlOpen,
        detachedWindow: detachedTabs['overflow']?.window ?? null,
    });

    const filteredInspectables = useMemo(
        () => filterInspectables(inspectableItems, inspectQuery, displayName, 50),
        [inspectableItems, inspectQuery, displayName],
    );

    // Tab label adapts to the size of the applied contingency: N-1 for
    // a single disconnected element, N-2 / N-K for multi-element
    // studies, and a bare "Contingency" while no element is committed.
    const contingencyTabLabel = stateLabel('contingency', selectedContingency);

    const actionTabTitle = selectedActionId ? `Remedial Action: ${selectedActionId}` : ACTION_TAB_LABEL;
    // The selected action's ✕ (tab chip, detached header): close it and go
    // back to the actions overview.
    const closeAction = () => {
        onActionSelect?.(null);
        if (!detachedTabs['overflow']) onTabChange('overflow');
    };

    // When a tab is portaled into a secondary window we inject a small
    // floating header with a Reattach button. This is the ONLY thing the
    // popup-specific wrapper adds on top of the regular tab content — the
    // rest of the layout (MemoizedSvgContainer, warning banners, etc.)
    // is the exact same React tree that lives in the main window, which
    // is why refs and zoom state survive the detach/reattach round-trip.
    const renderDetachedHeader = (tabId: TabId, label: string, accentColor: string, onDeselect?: () => void) => (
        <div style={{
            position: 'absolute', top: 8, left: '50%', transform: 'translateX(-50%)',
            zIndex: 400, display: 'flex', alignItems: 'center', gap: '8px',
            padding: '4px 10px', background: colors.surface,
            border: `1px solid ${accentColor}`, borderRadius: '14px',
            boxShadow: '0 2px 8px rgba(0,0,0,0.15)', fontSize: '12px', fontWeight: 600,
            color: colors.textPrimary, pointerEvents: 'auto',
        }}>
            <span style={{ color: accentColor }}>●</span>
            <span>{label}</span>
            {/* Close chip — shown when an action is focused so the
                operator can go back to the actions overview without
                reattaching the tab first. */}
            {onDeselect && (
                <button
                    data-testid="detached-action-deselect"
                    onClick={onDeselect}
                    title={`Close this action — back to ${OVERFLOW_TAB_LABEL}`}
                    style={{
                        display: 'inline-flex', alignItems: 'center', gap: 4,
                        border: '1.5px solid var(--signal-action-target-strong)', background: 'var(--signal-action-target-soft)',
                        color: 'var(--signal-action-target-darker)', borderRadius: '10px',
                        padding: '2px 10px', fontSize: '11px', fontWeight: 700, cursor: 'pointer',
                    }}
                >
                    {'\u2715 Close'}
                </button>
            )}
            <button
                onClick={() => reattachTabCb(tabId)}
                title="Reattach this tab to the main window"
                style={{
                    border: `1px solid ${accentColor}`, background: colors.surface,
                    color: accentColor, borderRadius: '10px',
                    padding: '2px 10px', fontSize: '11px', fontWeight: 700, cursor: 'pointer',
                }}
            >
                {'\u21A9 Reattach'}
            </button>
        </div>
    );

    // Renders the per-tab control overlay (zoom in/out/reset, inspect
    // search, Flow/Impacts toggle, and the "tie" button for detached
    // tabs). This lives INSIDE each DetachableTabHost's children so
    // that when the tab is relocated into a popup the controls move
    // with it — which is how the operator gets zoom / asset focus /
    // flow-impacts interactions inside the detached window.
    //
    // Note that every tab renders its own copy of the overlay, but
    // only the currently-visible one (active-in-main-window OR
    // detached) is visible, because the tab container's home
    // placeholder carries `visibility: hidden` when neither applies.
    const renderTabOverlay = (tabId: TabId, supportsViewMode: boolean) => {
        if (tabId === 'overflow') return null;
        const isDetachedTab = !!detachedTabs[tabId];
        const hasDiagramForTab =
            (tabId === 'n' && !!nDiagram?.svg) ||
            (tabId === 'contingency' && !!n1Diagram?.svg) ||
            (tabId === 'action' && !!actionDiagram?.svg);
        const tied = isTabTiedFn(tabId);
        // Per-tab view mode: each detached popup tracks its own
        // Flow/Impacts state, independent of the main window — so
        // the toggle inside the popup only affects the popup, and
        // vice versa.
        const tabViewMode = viewModeForTabFn(tabId);
        const tabDiagram = tabId === 'n' ? nDiagram : tabId === 'contingency' ? n1Diagram : actionDiagram;
        const tabContainerRef = tabId === 'n' ? nSvgContainerRef : tabId === 'contingency' ? n1SvgContainerRef : actionSvgContainerRef;

        return (
            <>
                {hasDiagramForTab && (
                    <BranchLabelLayer containerRef={tabContainerRef} diagram={tabDiagram} metaIndex={branchLabels?.metaIndexes[tabId] ?? null}
                        mode={tabViewMode} metric={flowMetricForTabFn(tabId)} monitoringFactor={monitoringFactor ?? 0.95} displayName={displayName}
                        values={branchLabels?.showValues ?? true} voltageFilter={branchLabels?.voltageFilter} />
                )}
                {/* The voltage-level names, readable on a large grid (a smaller one keeps pypowsybl's own). */}
                {hasDiagramForTab && (
                    <VlLabelLayer containerRef={tabContainerRef} metaIndex={branchLabels?.metaIndexes[tabId] ?? null}
                        displayName={displayName} nominalVoltages={branchLabels?.nominalVoltages}
                        voltageFilter={branchLabels?.voltageFilter} emphasis={tabId === 'n' ? undefined : emphasisBranches} />
                )}
                {/* Top-right cluster: MW / Loading %, Flows / Impacts
                    and the value labels' switch. Only rendered when
                    the tab actually has a diagram so we don't clutter
                    empty tabs. The Tie button lives DOWN in the
                    bottom-left cluster next to the controls it
                    actually synchronises (zoom / inspect), not here. */}
                {hasDiagramForTab && supportsViewMode && (
                    <FlowViewToggles
                        tabId={tabId}
                        viewMode={tabViewMode}
                        onViewModeChange={viewModeChangeForTabCb}
                        metric={flowMetricForTabFn(tabId)}
                        onMetricChange={flowMetricChangeForTabCb}
                        impacts={tabId !== 'n'}
                        values={branchLabels?.showValues ?? true}
                        onValuesChange={branchLabels?.onToggleValues}
                        pins={contingencyPins}
                        onPinsChange={tabId === 'contingency' && hasPins ? onContingencyPinsToggle : undefined}
                    />
                )}

                {/* Bottom-left cluster: Tie (detached only) + zoom
                    controls + inspect search. The Tie button sits
                    directly above the zoom + inspect row so it's
                    visually associated with the interactions it
                    actually synchronises — pan/zoom and asset
                    focus. It is deliberately NOT grouped with the
                    Flow/Impacts toggle in the top-right because
                    view mode is per-window and never tied. */}
                {hasDiagramForTab && (
                    <div style={{
                        position: 'absolute',
                        bottom: '12px',
                        left: '12px',
                        zIndex: 100,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '6px',
                        alignItems: 'flex-start',
                    }}>
                        {isDetachedTab && (
                            <button
                                onClick={() => toggleTabTieCb(tabId)}
                                title={tied
                                    ? 'Untie: pan/zoom and asset focus no longer mirror between this window and the main window'
                                    : 'Tie: pan/zoom and asset focus will be mirrored between this window and the main window\'s active tab'}
                                style={{
                                    padding: '4px 10px', border: `1px solid ${tied ? colors.brand : colors.border}`,
                                    borderRadius: '6px', cursor: 'pointer',
                                    backgroundColor: tied ? colors.brandSoft : colors.surface,
                                    color: tied ? colors.brand : colors.textSecondary,
                                    fontSize: '12px', fontWeight: 600,
                                    boxShadow: '0 2px 5px rgba(0,0,0,0.15)',
                                }}
                            >
                                {tied ? '\u{1F517} Tied' : '\u{26D3} Tie'}
                            </button>
                        )}
                        <ZoomControls
                            onZoomIn={() => onZoomIn(tabId)}
                            onReset={() => onResetView(tabId)}
                            onZoomOut={() => onZoomOut(tabId)}
                            resetTitle="Reset view to the whole diagram"
                        />
                        {hasBranches && (
                            <div style={{ display: 'flex', gap: '4px', alignItems: 'center', position: 'relative' }}>
                                <InspectSearchField
                                    tabId={tabId}
                                    inspectQuery={inspectQuery}
                                    onChangeQuery={inspectQueryChangeForCb}
                                    filteredInspectables={filteredInspectables}
                                    displayName={displayName}
                                />
                                <DiagramLabelToggles
                                    showVlNames={showVoltageLevelNames} onToggleVlNames={onToggleVoltageLevelNames}
                                />
                                {inspectQuery && voltageLevels.includes(inspectQuery) && (
                                    <button
                                        onClick={() => onVlOpen(inspectQuery, tabId)}
                                        style={{
                                            background: colors.successSoft, color: colors.successText, border: 'none',
                                            borderRadius: '4px', padding: '4px 8px', cursor: 'pointer',
                                            fontSize: '12px', boxShadow: '0 2px 5px rgba(0,0,0,0.15)',
                                            fontWeight: 600
                                        }}
                                        title="Open Single Line Diagram"
                                    >
                                        📄 SLD
                                    </button>
                                )}
                                {inspectQuery && (
                                    <button
                                        onClick={() => inspectQueryChangeForCb(tabId, '')}
                                        style={{
                                            background: colors.danger, color: 'white', border: 'none',
                                            borderRadius: '4px', padding: '4px 8px', cursor: 'pointer',
                                            fontSize: '12px', boxShadow: '0 2px 5px rgba(0,0,0,0.15)',
                                        }}
                                        title="Clear"
                                    >
                                        X
                                    </button>
                                )}
                            </div>
                        )}
                    </div>
                )}
            </>
        );
    };

    // Placeholder shown in the main window in place of a detached tab's
    // content. The tab's DOM lives in a popup — we show a friendly
    // "click to focus" indicator so the main-window user can find it.
    const renderDetachedPlaceholder = (tabId: TabId, label: string, accentColor: string) => (
        <DetachedPlaceholder
            tabId={tabId}
            label={label}
            accentColor={accentColor}
            onFocusDetachedTab={focusDetachedTabCb}
            onReattachTab={reattachTabCb}
        />
    );

    // SLD Overlay — floating panel for a voltage level's Single Line
    // Diagram, in the main window or in the detached window it was opened
    // from (`vlOverlay.hostTab`, see useSldOverlay): rendered inside that
    // tab's container, it moves with the tab into its popup, and reads and
    // switches that window's Flows / Impacts and MW / Loading %. Each call
    // site renders it only when it is its window.
    // key={vlOverlay.vlName} ensures position/zoom resets automatically
    // when a different VL is selected.
    const sldHostTab: TabId | null = vlOverlay?.hostTab && detachedTabs[vlOverlay.hostTab] ? vlOverlay.hostTab : null;
    const renderSldOverlay = (hostTab: TabId | null) => vlOverlay && hostTab === sldHostTab && (
        <SldOverlay
            key={vlOverlay.vlName}
            vlOverlay={vlOverlay}
            inDetachedWindow={!!hostTab}
            actionViewMode={sldViewModeFor ? sldViewModeFor(hostTab) : actionViewMode}
            overflowGraphMode={sldOverflowGraph}
            onOverflowGraphModeChange={onSldOverflowGraphChange}
            onViewModeChange={onSldViewModeChange && ((tab, mode) => onSldViewModeChange(tab, mode, hostTab))}
            onFlowMetricChange={onSldFlowMetricChange && ((tab, metric) => onSldFlowMetricChange(tab, metric, hostTab))}
            flowMetric={hostTab ? flowMetricForTabFn(hostTab) : flowMetric}
            onOverlayClose={onOverlayClose}
            onOverlaySldTabChange={onOverlaySldTabChange}
            n1Diagram={n1Diagram}
            actionDiagram={actionDiagram}
            selectedContingency={selectedContingency}
            result={result}
            selectedOverloads={selectedOverloads}
            monitoringFactor={monitoringFactor}
            editMode={sldEditMode}
            onEditModeChange={onSldEditModeChange}
            pendingSwitches={sldEditPendingSwitches}
            pendingChanges={sldEditPendingChanges}
            onSwitchClick={onSldSwitchClick}
            pendingInjections={sldEditPendingInjections}
            injectionChanges={sldEditInjectionChanges}
            onInjectionStage={onSldInjectionStage}
            onInjectionRemove={onSldInjectionRemove}
            onSimulateEdit={onSldEditSimulate}
            onResetEdit={onSldEditReset}
            editSimulationBusy={sldEditBusy}
            editCombinedWithActionId={sldEditCombinedWithActionId}
            previewSvg={sldPreviewSvg}
            previewMetadata={sldPreviewMetadata}
            previewLoading={sldPreviewLoading}
            focusedSwitchId={sldFocusedSwitchId}
            onSwitchFocus={onSldSwitchFocus}
            onSwitchRemove={onSldSwitchRemove}
            onSwitchRemoveMany={onSldSwitchRemoveMany}
            onNavigateToVl={onSldNavigateToVl}
            displayName={displayName}
        />
    );

    return (
        <>
            <VisualizationTabBar
                activeTab={activeTab}
                onTabChange={onTabChange}
                available={{
                    context: !!contextMap?.data,
                    n: !!nDiagram?.svg,
                    contingency: !!n1Diagram?.svg,
                    // The Geo view shows the N-1 network and the pins before any graph.
                    overflow: !!n1Diagram?.svg || !!result?.pdf_url,
                    action: !!selectedActionId || !!actionDiagram?.svg,
                }}
                hideContext={!contextMap || contextMap.available === false}
                contingencyTabLabel={contingencyTabLabel}
                selectedActionId={selectedActionId}
                onCloseAction={closeAction}
                n1Attention={n1Attention}
                actionAttention={actionAttention}
                detachedTabs={detachedTabs}
                onDetachTab={detachTabCb}
                onReattachTab={reattachTabCb}
                onFocusDetachedTab={focusDetachedTabCb}
                tables={tables}
                filterRings={sidebarCollapsed && hasActions && overviewFilters && onOverviewFiltersChange
                    ? { filters: overviewFilters, onFiltersChange: onOverviewFiltersChange } : null}
            />

            {/* Content area */}
            {/* `--kv-filter-w`: the kV filter strip on the right edge, which the diagram controls keep clear of.
                `visualization-content`: where the table windows open (FloatingWindow). */}
            <div data-testid="visualization-content" style={{
                flex: 1, position: 'relative', overflow: 'hidden',
                '--kv-filter-w': uniqueVoltages.length < 2 ? '0px'
                    : voltageFilterExpanded ? 'var(--kv-filter-open-w)' : 'var(--kv-filter-closed-w)',
            } as React.CSSProperties}>
                {/* Flow/Impacts, zoom, inspect and tie controls now
                    live INSIDE each tab container (see renderTabOverlay).
                    That way they move with the tab into a detached
                    popup window. */}

                {/* Path Warning Banner */}
                {!nDiagram?.svg && !configLoading && showPathWarning && (
                    <div style={{
                        position: 'absolute',
                        top: '10px',
                        left: '50%',
                        transform: 'translateX(-50%)',
                        zIndex: 150,
                        backgroundColor: colors.warningSoft,
                        color: colors.warningText,
                        padding: '12px 20px',
                        borderRadius: '8px',
                        border: `1px solid ${colors.warningBorder}`,
                        boxShadow: '0 4px 12px rgba(0,0,0,0.1)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '8px',
                        maxWidth: '80%',
                        fontSize: '13px'
                    }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                            <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: '6px' }}>
                                <span>⚠️</span> Configuration Paths
                            </div>
                            <button
                                onClick={() => setWarningDismissed(true)}
                                style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0, fontSize: '16px', color: colors.warningText }}
                            >✕</button>
                        </div>
                        <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            <strong>Layout Path:</strong> {layoutPath || 'Not set'}
                        </div>
                        <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            <strong>Output Folder:</strong> {networkPath ? networkPath.substring(0, networkPath.lastIndexOf('/')) : 'Not set'}
                        </div>
                        <div style={{ marginTop: '4px' }}>
                            <a
                                href="#"
                                onClick={(e) => { e.preventDefault(); onOpenSettings('paths'); }}
                                style={{ color: colors.brandStrong, textDecoration: 'underline', fontWeight: 500 }}
                            >
                                Change in settings
                            </a>
                        </div>
                    </div>
                )}

                {/* Overflow Analysis & Actions — always rendered via DetachableTabHost
                    so its sub-tree stays mounted across detach/reattach. Geo (the
                    default) is the N-1 network with the actions pinned on it and,
                    once an analysis has built one, the overflow graph over it;
                    Hierarchical is the recommender's graph in its iframe. */}
                <DetachableTabHost
                    detachedMountNode={detachedTabs['overflow']?.mountNode ?? null}
                    homeStyle={{
                        width: '100%', height: '100%',
                        position: 'absolute', top: 0, left: 0,
                        backgroundColor: 'white',
                        zIndex: !detachedTabs['overflow'] && activeTab === 'overflow' ? 20 : -1,
                        visibility: !detachedTabs['overflow'] && activeTab === 'overflow' ? 'visible' : 'hidden',
                        pointerEvents: !detachedTabs['overflow'] && activeTab === 'overflow' ? 'auto' : 'none',
                    }}
                >
                    <div style={{
                        width: '100%', height: '100%',
                        position: 'absolute', top: 0, left: 0,
                        backgroundColor: 'white',
                    }}>
                        {detachedTabs['overflow'] && renderDetachedHeader('overflow', OVERFLOW_TAB_LABEL, colors.success)}
                        {/* Hierarchical / Geo — the Flows / Impacts pill's look. Only
                            with an overflow file; Geo draws on the N-1 diagram. Under
                            it in Geo, the Values switch: the graph's line values, with
                            the pins on top, can crowd a region. */}
                        {result?.pdf_url && onOverflowLayoutChange && (
                            <div style={{
                                position: 'absolute', top: '10px', right: '10px', zIndex: 100,
                                display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '6px',
                            }}>
                                <div style={{
                                    display: 'flex',
                                    borderRadius: '6px', overflow: 'hidden', border: `1px solid ${colors.border}`,
                                    boxShadow: '0 2px 5px rgba(0,0,0,0.15)', fontSize: '12px', fontWeight: 600, backgroundColor: colors.surface,
                                }}>
                                    {(['geo', 'hierarchical'] as const).map(mode => {
                                        const enabled = mode === 'hierarchical' || !!n1Diagram?.svg;
                                        const on = (mode === 'geo') === overflowGeo;
                                        return (
                                            <button
                                                key={mode}
                                                type="button"
                                                onClick={() => onOverflowLayoutChange(mode)}
                                                disabled={!enabled}
                                                aria-pressed={on}
                                                title={mode === 'hierarchical' ? 'The overflow graph laid out by the recommender'
                                                    : enabled ? 'The overflow graph and the actions on the N-1 network diagram'
                                                        : 'Select a contingency first — Geo draws on its N-1 diagram'}
                                                style={{
                                                    padding: '4px 12px', border: 'none', borderLeft: mode === 'hierarchical' ? `1px solid ${colors.border}` : 'none',
                                                    cursor: enabled ? 'pointer' : 'not-allowed', transition: 'all 0.15s ease',
                                                    backgroundColor: on ? colors.brand : colors.surface,
                                                    color: on ? colors.textOnBrand : (enabled ? colors.textSecondary : colors.borderStrong),
                                                }}
                                            >
                                                {mode === 'geo' ? 'Geo' : 'Hierarchical'}
                                            </button>
                                        );
                                    })}
                                </div>
                                {overflowGeo && branchLabels?.onToggleValues && (
                                    <ValuesSwitch tabId="overflow" on={branchLabels.showValues} onChange={branchLabels.onToggleValues} />
                                )}
                            </div>
                        )}
                        {result?.pdf_url && overflowIframeMounted ? (
                            <iframe
                                ref={overflowIframeRef}
                                src={`${API_BASE_URL}${result.pdf_url}`}
                                key={result.pdf_url}
                                style={{ width: '100%', height: '100%', border: 'none', display: overflowGeo ? 'none' : 'block' }}
                                title="Overflow Graph"
                            />
                        ) : null}
                        <OverflowGeoView
                            pdfUrl={result?.pdf_url ?? null} n1Diagram={n1Diagram} n1MetaIndex={n1MetaIndex ?? null}
                            values={branchLabels?.showValues ?? true}
                            visible={overflowGeo && (activeTab === 'overflow' || !!detachedTabs['overflow'])}
                            actions={pinActions} monitoringFactor={monitoringFactor ?? 1} displayName={displayName} onVlOpen={overflowVlOpen}
                            onActionSelect={actionSelectCb} onActionFavorite={onActionFavorite} onActionReject={onActionReject}
                            selectedActionIds={selectedActionIds} rejectedActionIds={rejectedActionIds} onPinPreview={onPinPreview}
                            contingency={selectedContingency.length > 0 ? selectedContingency.join('+') : null}
                            overloadedLines={overloadedLinesMemo} inspectableItems={inspectableItems}
                            onPzChange={onOverviewPzChange} isTied={isTabTiedFn('overflow')}
                            onToggleTie={() => toggleTabTieCb('overflow')} isDetached={!!detachedTabs['overflow']}
                            filters={overviewFilters} onFiltersChange={onOverviewFiltersChange}
                            unsimulatedActionIds={unsimulatedActionIds} unsimulatedActionInfo={unsimulatedActionInfo}
                            onSimulateUnsimulatedAction={onSimulateUnsimulatedAction} feedReveal={feedReveal}
                            pinsEnabled={overflowPinsEnabled} onPinsToggle={onOverflowPinsToggle}
                            onPinDoubleClick={pinDoubleClickFrom.overflow} overflowPins={overflowPins}
                            analysisLoading={analysisLoading}
                        />
                        {overflowGeo && n1Diagram?.svg && (
                            <DiagramLegend tabId="overflow" uniqueVoltages={uniqueVoltages} vlNamesHidden={!showVoltageLevelNames} />
                        )}
                        {/* The hierarchical view's pin card, the Geo view's own one's twin. */}
                        {!overflowGeo && overflowPopoverPin && pinActions?.[overflowPopoverPin.id] && (
                            <ActionCardPopover
                                popoverRef={overflowPopoverRef}
                                testId="overflow-pin-popover"
                                extraDataAttributes={{
                                    'data-place-above': overflowPopoverPin.placeAbove ? 'true' : 'false',
                                    'data-horizontal-align': overflowPopoverPin.horizontalAlign,
                                }}
                                actionId={overflowPopoverPin.id}
                                details={pinActions[overflowPopoverPin.id]}
                                index={Object.keys(pinActions).indexOf(overflowPopoverPin.id) + 1}
                                style={{
                                    ...computePopoverStyle(overflowPopoverPin, overflowPopoverViewport ?? undefined),
                                    width: POPOVER_WIDTH,
                                    maxHeight: POPOVER_MAX_HEIGHT,
                                    overflowY: 'auto',
                                }}
                                linesOverloaded={overloadedLinesMemo}
                                monitoringFactor={monitoringFactor ?? 1}
                                metaIndex={n1MetaIndex ?? null}
                                selectedActionIds={selectedActionIds}
                                rejectedActionIds={rejectedActionIds}
                                onActivateAction={(id) => {
                                    setOverflowPopoverPin(null);
                                    setOverflowPopoverViewport(null);
                                    if (onActionSelect) onActionSelect(id);
                                }}
                                onActionFavorite={onActionFavorite}
                                onActionReject={onActionReject}
                                onClose={() => {
                                    interactionLogger.record('overflow_popover_closed', { reason: 'close_button' });
                                    setOverflowPopoverPin(null);
                                    setOverflowPopoverViewport(null);
                                }}
                                displayName={displayName}
                            />
                        )}
                        {renderSldOverlay('overflow')}
                    </div>
                </DetachableTabHost>
                {activeTab === 'overflow' && detachedTabs['overflow'] && renderDetachedPlaceholder('overflow', OVERFLOW_TAB_LABEL, colors.success)}

                {/* Context Container — the situation map (not detachable). */}
                {contextMap && (
                    <div
                        data-testid="context-tab-container"
                        style={{
                            width: '100%', height: '100%', position: 'absolute', top: 0, left: 0,
                            zIndex: activeTab === 'context' ? 10 : -1,
                            display: activeTab === 'context' ? 'block' : 'none',
                        }}
                    >
                        {/* Keyed by the network capture: a new study's map opens
                            on its defaults (frame, layers), not the last one's. */}
                        <ContextMapView key={contextMap.data?.capture_id ?? 'none'} state={contextMap} />
                    </div>
                )}

                {/* Inactive, non-detached SVG tabs use `display: none` (not
                    `visibility: hidden`) so their tens-of-thousands-of-node
                    SVG subtrees are excluded from Blink's layout & paint
                    passes. With `visibility: hidden`, every Layout still
                    walked the union of all three tab SVGs (~610k nodes on
                    large grids); with `display: none` only the active tab's
                    SVG participates. The React subtree and DetachableTabHost
                    portal target stay mounted, so refs, viewBox state and
                    the auto-zoom effect survive tab switches. */}
                <DetachableTabHost
                    detachedMountNode={detachedTabs['n']?.mountNode ?? null}
                    homeStyle={{
                        width: '100%', height: '100%',
                        position: 'absolute', top: 0, left: 0,
                        zIndex: !detachedTabs['n'] && activeTab === 'n' ? 10 : -1,
                        display: !detachedTabs['n'] && activeTab === 'n' ? 'block' : 'none',
                        pointerEvents: !detachedTabs['n'] && activeTab === 'n' ? 'auto' : 'none',
                    }}
                >
                    <div style={{
                        width: '100%', height: '100%',
                        position: 'absolute', top: 0, left: 0,
                    }}>
                        {detachedTabs['n'] && renderDetachedHeader('n', 'Network (N)', colors.brand)}
                        {/* Always mounted — see comment on N-1 container below. */}
                        <MemoizedSvgContainer svg={nDiagram?.svg || ''} containerRef={nSvgContainerRef} display="block" tabId="n" hideVlLabels={!showVoltageLevelNames} />
                        {configLoading && (
                            <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: colors.textTertiary, background: colors.diagramVeil, zIndex: 20 }}>
                                Loading configuration...
                            </div>
                        )}
                        {!configLoading && !nDiagram?.svg && (
                            <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: colors.textTertiary, background: colors.diagramSurface }}>
                                Load configuration to see diagram
                            </div>
                        )}
                        {renderTabOverlay('n', true)}
                        {nDiagram?.svg && (
                            <DiagramLegend tabId="n" uniqueVoltages={uniqueVoltages} vlNamesHidden={!showVoltageLevelNames} flowMetric={flowMetricForTabFn('n')} />
                        )}
                        {renderSldOverlay('n')}
                    </div>
                </DetachableTabHost>
                {activeTab === 'n' && detachedTabs['n'] && renderDetachedPlaceholder('n', 'Network (N)', colors.brand)}

                {/* N-1 Container — always mounted, but `display: none` when
                    inactive so its SVG does not enter Blink's layout tree.
                    See the comment on the N tab above for the full rationale. */}
                <DetachableTabHost
                    detachedMountNode={detachedTabs['contingency']?.mountNode ?? null}
                    homeStyle={{
                        width: '100%', height: '100%',
                        position: 'absolute', top: 0, left: 0,
                        zIndex: !detachedTabs['contingency'] && activeTab === 'contingency' ? 10 : -1,
                        display: !detachedTabs['contingency'] && activeTab === 'contingency' ? 'block' : 'none',
                        pointerEvents: !detachedTabs['contingency'] && activeTab === 'contingency' ? 'auto' : 'none',
                    }}
                >
                    <div style={{
                        width: '100%', height: '100%',
                        position: 'absolute', top: 0, left: 0,
                    }}>
                        {detachedTabs['contingency'] && renderDetachedHeader('contingency', contingencyTabLabel, colors.danger)}
                        {/* Convergence warning banner */}
                        {n1Diagram && n1Diagram.lf_converged === false && (
                            <div style={{
                                position: 'absolute', top: 0, left: 0, right: 0, zIndex: 30,
                                background: colors.warningSoft, color: colors.warningText, padding: '6px 12px',
                                fontSize: '0.8rem', borderBottom: `1px solid ${colors.warning}`,
                                textAlign: 'center', pointerEvents: 'none',
                            }}>
                                AC load flow: {n1Diagram.lf_status || 'did not converge'} — voltage values may be missing or approximate
                            </div>
                        )}
                        {/* MemoizedSvgContainer ALWAYS mounted to avoid unmount/remount
                            cycles when n1Diagram flips from null to loaded.  Remounting
                            would cause StrictMode to double-invoke its layout effect,
                            and the second DOM injection would overwrite the auto-zoom
                            viewBox that was applied between the two invocations. */}
                        <MemoizedSvgContainer svg={n1Diagram?.svg || ''} containerRef={n1SvgContainerRef} display="block" tabId="contingency" hideVlLabels={!showVoltageLevelNames} />
                        {n1Loading && (
                            <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: colors.textTertiary, background: colors.diagramVeil, zIndex: 20 }}>
                                Generating N-1 Diagram...
                            </div>
                        )}
                        {!n1Loading && !n1Diagram?.svg && (
                            <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: colors.textTertiary, fontStyle: 'italic', textAlign: 'center', padding: '40px', background: colors.diagramSurface }}>
                                Select a contingency element from the dropdown to view the N-1 state.
                            </div>
                        )}
                        <ContingencyActionPins
                            containerRef={n1SvgContainerRef} svg={n1Diagram?.svg}
                            visible={activeTab === 'contingency' || !!detachedTabs['contingency']} enabled={contingencyPins}
                            actions={pinActions} n1MetaIndex={n1MetaIndex ?? null} monitoringFactor={monitoringFactor ?? 1}
                            filters={overviewFilters} unsimulatedActionIds={unsimulatedActionIds} unsimulatedActionInfo={unsimulatedActionInfo}
                            feedReveal={feedReveal} selectedActionIds={selectedActionIds} rejectedActionIds={rejectedActionIds}
                            overloadedLines={overloadedLinesMemo} displayName={displayName}
                            onActionSelect={actionSelectCb} onActionFavorite={onActionFavorite} onActionReject={onActionReject}
                            onPinPreview={onPinPreview} onPinDoubleClick={pinDoubleClickFrom.contingency} overflowPins={overflowPins}
                            onSimulateUnsimulatedAction={onSimulateUnsimulatedAction}
                        />
                        {renderTabOverlay('contingency', true)}
                        {n1Diagram?.svg && (
                            <DiagramLegend tabId="contingency" uniqueVoltages={uniqueVoltages} vlNamesHidden={!showVoltageLevelNames} flowMetric={flowMetricForTabFn('contingency')} />
                        )}
                        {renderSldOverlay('contingency')}
                    </div>
                </DetachableTabHost>
                {activeTab === 'contingency' && detachedTabs['contingency'] && renderDetachedPlaceholder('contingency', contingencyTabLabel, colors.danger)}

                {/* Action Variant Container — always mounted, but `display: none`
                    when inactive so its SVG does not enter Blink's layout tree.
                    See the comment on the N tab above for the full rationale. */}
                <DetachableTabHost
                    detachedMountNode={detachedTabs['action']?.mountNode ?? null}
                    homeStyle={{
                        width: '100%', height: '100%',
                        position: 'absolute', top: 0, left: 0,
                        zIndex: !detachedTabs['action'] && activeTab === 'action' ? 10 : -1,
                        display: !detachedTabs['action'] && activeTab === 'action' ? 'block' : 'none',
                        pointerEvents: !detachedTabs['action'] && activeTab === 'action' ? 'auto' : 'none',
                    }}
                >
                    <div style={{
                        width: '100%', height: '100%',
                        position: 'absolute', top: 0, left: 0,
                    }}>
                        {detachedTabs['action'] && renderDetachedHeader('action', actionTabTitle, 'var(--signal-action-target)', selectedActionId ? closeAction : undefined)}
                        {/* Convergence warning banner */}
                        {actionDiagram && actionDiagram.lf_converged === false && (
                            <div style={{
                                position: 'absolute', top: 0, left: 0, right: 0, zIndex: 30,
                                background: colors.warningSoft, color: colors.warningText, padding: '6px 12px',
                                fontSize: '0.8rem', borderBottom: `1px solid ${colors.warning}`,
                                textAlign: 'center', pointerEvents: 'none',
                            }}>
                                AC load flow: {actionDiagram.lf_status || 'did not converge'} — voltage values may be missing or approximate
                            </div>
                        )}
                        {/* Always mounted — see comment on N-1 container. */}
                        <MemoizedSvgContainer svg={actionDiagram?.svg || ''} containerRef={actionSvgContainerRef} display="block" tabId="action" hideVlLabels={!showVoltageLevelNames} />
                        {actionDiagramLoading && (
                            <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: colors.textTertiary, background: colors.diagramVeil, zIndex: 20 }}>
                                Generating Action Variant Diagram...
                            </div>
                        )}
                        {!actionDiagramLoading && !actionDiagram?.svg && selectedActionId && (
                            <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: colors.textTertiary, background: colors.diagramSurface }}>
                                Failed to load diagram for action {selectedActionId}
                            </div>
                        )}
                        {/* Focused on one action: none selected, say where to pick one. */}
                        {!selectedActionId && !actionDiagramLoading && (
                            <div data-testid="action-tab-empty" style={{
                                position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                                gap: '12px', color: colors.textTertiary, background: colors.diagramSurface, textAlign: 'center', padding: '40px',
                            }}>
                                <span style={{ fontStyle: 'italic', maxWidth: '460px' }}>
                                    No remedial action selected. Click an action card in the feed, or a pin&rsquo;s card on {OVERFLOW_TAB_LABEL}, to see the network after it.
                                </span>
                                {n1Diagram?.svg && (
                                    <button
                                        type="button"
                                        data-testid="action-tab-open-overflow"
                                        onClick={() => onTabChange('overflow')}
                                        style={{
                                            padding: '6px 14px', borderRadius: '6px', cursor: 'pointer', fontSize: '13px', fontWeight: 600,
                                            border: `1px solid ${colors.border}`, background: colors.surface, color: colors.textPrimary,
                                        }}
                                    >
                                        {`\u{1F4CD} See the actions on ${OVERFLOW_TAB_LABEL}`}
                                    </button>
                                )}
                            </div>
                        )}
                        {renderTabOverlay('action', true)}
                        {actionDiagram?.svg && (
                            <DiagramLegend tabId="action" uniqueVoltages={uniqueVoltages} vlNamesHidden={!showVoltageLevelNames} flowMetric={flowMetricForTabFn('action')} />
                        )}
                        {renderSldOverlay('action')}
                    </div>
                </DetachableTabHost>
                {activeTab === 'action' && detachedTabs['action'] && renderDetachedPlaceholder('action', actionTabTitle, 'var(--signal-action-target)')}

                {/* Voltage Range Sidebar — collapsed by default, toggle to expand */}
                {uniqueVoltages.length > 1 && (() => {
                    const minV = uniqueVoltages[0];
                    const maxV = uniqueVoltages[uniqueVoltages.length - 1];
                    const logMin = Math.log(minV);
                    const logMax = Math.log(maxV);
                    const logScale = (kv: number) => ((Math.log(kv) - logMin) / (logMax - logMin)) * 100;
                    const pctLow = logScale(voltageRange[0]);
                    const pctHigh = logScale(voltageRange[1]);
                    if (!voltageFilterExpanded) {
                        return (
                            <button
                                className="voltage-sidebar-toggle"
                                onClick={() => setVoltageFilterExpanded(true)}
                                title="Show voltage filter"
                            >
                                <span style={{ writingMode: 'vertical-rl', fontSize: '11px', letterSpacing: '1px' }}>kV ▸</span>
                            </button>
                        );
                    }
                    return (
                        <div className="voltage-sidebar">
                            <button
                                onClick={() => setVoltageFilterExpanded(false)}
                                title="Hide voltage filter"
                                style={{
                                    alignSelf: 'flex-end', background: 'none', border: 'none',
                                    cursor: 'pointer', fontSize: '14px', color: colors.textTertiary,
                                    padding: '0 4px', lineHeight: 1,
                                }}
                            >✕</button>
                            <span className="vs-label">kV Filter</span>
                            <span className="vs-range-label">
                                {voltageRange[1]}<br />{voltageRange[0]}
                            </span>
                            <div className="voltage-slider-container">
                                <div className="voltage-slider-track" />
                                <div className="voltage-slider-range" style={{ bottom: pctLow + '%', top: (100 - pctHigh) + '%' }} />
                                {/* When both handles collapse at maxV, the default (high on
                                    top) pins the range: the high handle can't move up
                                    (already at max) and hides the low handle that could
                                    still be dragged down. Raise the low handle so the user
                                    can grab it to expand the range again. */}
                                {(() => {
                                    const collapsedAtMax = voltageRange[0] === voltageRange[1] && voltageRange[1] === maxV;
                                    const lowZ = collapsedAtMax ? 5 : 3;
                                    return (
                                        <>
                                            <input type="range"
                                                min={logMin} max={logMax} step="any"
                                                value={Math.log(voltageRange[0])}
                                                onChange={e => {
                                                    const logV = parseFloat(e.target.value);
                                                    const snapped = uniqueVoltages.reduce((best, uv) =>
                                                        Math.abs(Math.log(uv) - logV) < Math.abs(Math.log(best) - logV) ? uv : best
                                                    );
                                                    if (snapped <= voltageRange[1]) onVoltageRangeChange([snapped, voltageRange[1]]);
                                                }}
                                                style={{ zIndex: lowZ, height: '100%' }}
                                            />
                                            <input type="range"
                                                min={logMin} max={logMax} step="any"
                                                value={Math.log(voltageRange[1])}
                                                onChange={e => {
                                                    const logV = parseFloat(e.target.value);
                                                    const snapped = uniqueVoltages.reduce((best, uv) =>
                                                        Math.abs(Math.log(uv) - logV) < Math.abs(Math.log(best) - logV) ? uv : best
                                                    );
                                                    if (snapped >= voltageRange[0]) onVoltageRangeChange([voltageRange[0], snapped]);
                                                }}
                                                style={{ zIndex: 4, height: '100%' }}
                                            />
                                        </>
                                    );
                                })()}
                                <div className="voltage-slider-ticks">
                                    {uniqueVoltages.map(kv => (
                                        <span key={kv} style={{ bottom: logScale(kv) + '%' }}>
                                            {kv === 25 ? '<25' : kv}
                                        </span>
                                    ))}
                                </div>
                            </div>
                        </div>
                    );
                })()}

                {/* SLD Overlay in the main window — unless a detached tab's
                    window shows it (see renderSldOverlay). */}
                {renderSldOverlay(null)}

                {/* (Zoom, inspect, Flow/Impacts and Tie controls are
                    rendered INSIDE each tab container via
                    renderTabOverlay so they follow detached tabs
                    into their popup windows.) */}
            </div>
        </>
    );
};

export default React.memo(VisualizationPanel);
