// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { api } from '../api';
import type { ActionDetail, ActionOverviewFilters, DiagramData, FlowDelta, MetadataIndex, OverflowGraph, OverflowGraphLayer, ViewBox } from '../types';
import { usePanZoom } from '../hooks/usePanZoom';
import type { OverflowPinActions } from '../hooks/useOverflowIframe';
import { colors, radius, space, text } from '../styles/tokens';
import { interactionLogger } from '../utils/interactionLogger';
import { prepareDimmedNad } from '../utils/svg/dimmedNad';
import { getIdMap, invalidateIdMapCache } from '../utils/svg/idMap';
import { readBranchGeometry } from '../utils/svg/branchLabels';
import { applyActionOverviewPins, readPinBaseRadius, rescaleActionOverviewPins } from '../utils/svg/actionPinRender';
import { attachVlInteractions } from '../utils/svg/vlInteractions';
import { computeEquipmentFitRect } from '../utils/svg/fitRect';
import {
    belowThreshold, dimmedByLayers, overflowFileOf, overflowGeoFitRect, overflowPinsToMapPins, routeOverflowGraph,
    unplacedEdges,
} from '../utils/svg/overflowGeo';
import { applyOverflowGeoDimming, applyOverflowGeoLayer, rescaleOverflowGeoLayer, unitsPerPx } from '../utils/svg/overflowGeoRender';
import type { OverflowPin } from '../utils/svg/overflowPinPayload';
import BranchLabelLayer from './BranchLabelLayer';
import OverflowGeoLayersPanel from './OverflowGeoLayersPanel';

interface OverflowGeoViewProps {
    /** The overflow HTML the hierarchical view shows (`/results/pdf/<file>`). */
    pdfUrl: string;
    n1Diagram: DiagramData | null;
    n1MetaIndex: MetadataIndex | null;
    /** The tab is on screen in Geo mode (gates pan / zoom listeners). */
    active: boolean;
    monitoringFactor: number;
    displayName?: (id: string) => string;
    /** Double-click on a voltage level: its SLD. */
    onVlOpen?: (vlId: string) => void;
    pins?: ReadonlyArray<OverflowPin>;
    pinsEnabled?: boolean;
    onPinsToggle?: (enabled: boolean) => void;
    pinActions?: OverflowPinActions;
    actions?: Record<string, ActionDetail> | null;
    selectedActionIds?: Set<string>;
    rejectedActionIds?: Set<string>;
    /** The Remedial action overview's filters: `pins` already follow them;
     *  the panel sets their *Show unsimulated* / *Combined only*. */
    overviewFilters?: ActionOverviewFilters;
    onOverviewFiltersChange?: (next: ActionOverviewFilters) => void;
}

// The overlay would vanish under the canvas gesture proxy (it draws the
// network only), as the Action overview's pins would.
const GEO_PZ_OPTIONS = { gestureProxy: false };
const EMPTY_SET: ReadonlySet<string> = new Set();

const zoomButton: CSSProperties = {
    width: '28px', height: '28px', border: `1px solid ${colors.border}`, borderRadius: radius.sm,
    background: colors.surface, color: colors.textPrimary, cursor: 'pointer', fontWeight: 700,
};

/**
 * The Overflow Analysis tab's Geo view: the overflow graph drawn over the
 * N-1 network diagram, so the operator reads it on the map the state tabs
 * show. The NAD is the N-1 tab's, dimmed (as the Action overview); each
 * line of the graph follows its branch, coloured by the sign of its report
 * (the Impacts palette), as wide as the square root of it, arrowed along
 * the flow, labelled by BranchLabelLayer; an overload under the orange
 * halo, the constrained path on a dark casing; each node ringed on its
 * voltage-level disk (production / consumption), a hub in a diamond.
 * Pan / zoom, the voltage levels' hover name, click (zoom on it) and
 * double-click (SLD), and the action pins, work as on the other tabs.
 * The graph comes from GET /api/overflow-graph — the same file the
 * hierarchical view serves.
 */
export default function OverflowGeoView({
    pdfUrl, n1Diagram, n1MetaIndex, active, monitoringFactor, displayName, onVlOpen,
    pins, pinsEnabled, onPinsToggle, pinActions, actions, selectedActionIds, rejectedActionIds,
    overviewFilters, onOverviewFiltersChange,
}: OverflowGeoViewProps) {
    const containerRef = useRef<HTMLDivElement>(null);
    const file = overflowFileOf(pdfUrl);
    const [fetched, setFetched] = useState<{ file: string; graph: OverflowGraph | null; error: string | null } | null>(null);
    const graph = fetched?.file === file ? fetched.graph : null;
    const error = fetched?.file === file ? fetched.error : null;
    const [ticked, setTicked] = useState<{ graph: OverflowGraph | null; keys: ReadonlySet<string> }>({ graph: null, keys: EMPTY_SET });
    const [threshold, setThreshold] = useState(0);

    useEffect(() => {
        if (!file) return;
        let cancelled = false;
        api.getOverflowGraph(file).then(
            g => { if (!cancelled) setFetched({ file, graph: g, error: null }); },
            (e: unknown) => {
                if (!cancelled) setFetched({ file, graph: null, error: e instanceof Error ? e.message : String(e) });
            },
        );
        return () => { cancelled = true; };
    }, [file]);

    // Every layer ticked for a new graph, as the hierarchical viewer starts.
    const tickedKeys = useMemo<ReadonlySet<string>>(
        () => (graph && ticked.graph !== graph ? new Set(graph.layers.map(l => l.key)) : ticked.keys),
        [graph, ticked],
    );
    const setTickedKeys = useCallback((keys: ReadonlySet<string>) => setTicked({ graph, keys }), [graph]);

    const svgSource = n1Diagram?.svg ?? null;
    const fullViewBox = n1Diagram?.originalViewBox ?? null;
    const preparedSvg = useMemo(() => prepareDimmedNad(svgSource, fullViewBox), [svgSource, fullViewBox]);

    // Mounted before usePanZoom caches its svg (declared first on purpose,
    // as in ActionOverviewDiagram).
    useLayoutEffect(() => {
        const container = containerRef.current;
        if (!container) return;
        if (preparedSvg) container.replaceChildren(preparedSvg);
        else container.replaceChildren();
        invalidateIdMapCache(container);
    }, [preparedSvg]);

    const initialViewBox = useMemo<ViewBox | null>(() => {
        if (graph && n1MetaIndex) {
            const fit = overflowGeoFitRect(graph, n1MetaIndex);
            if (fit) return fit;
        }
        return n1Diagram?.originalViewBox ?? null;
    }, [graph, n1MetaIndex, n1Diagram?.originalViewBox]);
    const pz = usePanZoom(containerRef, initialViewBox, active && !!preparedSvg, GEO_PZ_OPTIONS);

    // Draw the graph on the mounted NAD once both are in hand.
    useEffect(() => {
        const container = containerRef.current;
        const svg = container?.querySelector<SVGSVGElement>(':scope > svg');
        if (!container || !svg || !graph || !n1MetaIndex) return;
        const routed = routeOverflowGraph(graph, readBranchGeometry(container, n1MetaIndex), n1MetaIndex);
        // A disk as drawn: large grids boost them with a transform, which
        // the `r` attribute does not tell.
        const idMap = getIdMap(container);
        const u = unitsPerPx(svg);
        const diskRadiusOf = (id: string) => {
            const svgId = n1MetaIndex.nodesByEquipmentId.get(id)?.svgId;
            const disk = svgId ? idMap.get(svgId)?.querySelector('circle') : null;
            const w = disk?.getBoundingClientRect().width ?? 0;
            return u !== null && w > 0 ? (w / 2) * u : null;
        };
        applyOverflowGeoLayer(container, routed, readPinBaseRadius(svg), diskRadiusOf);
    }, [preparedSvg, graph, n1MetaIndex]);

    const dimmed = useMemo(() => {
        if (!graph) return { nodes: EMPTY_SET, edges: EMPTY_SET };
        const byLayers = dimmedByLayers(graph, tickedKeys);
        const below = belowThreshold(graph, threshold);
        return {
            nodes: new Set([...byLayers.nodes, ...below.nodes]),
            edges: new Set([...byLayers.edges, ...below.edges]),
        };
    }, [graph, tickedKeys, threshold]);
    useEffect(() => {
        applyOverflowGeoDimming(containerRef.current, dimmed.nodes, dimmed.edges);
    }, [dimmed, preparedSvg, graph, n1MetaIndex]);

    // The reports, as the "change" BranchLabelLayer writes on each branch
    // (the Impacts reading); a dimmed line keeps its stroke, not its label.
    const labelDiagram = useMemo<DiagramData | null>(() => {
        if (!n1Diagram || !graph) return null;
        const flowDeltas: Record<string, FlowDelta> = {};
        for (const e of graph.edges) {
            if (!e.line || e.report === null || dimmed.edges.has(e.id)) continue;
            flowDeltas[e.line] = { delta: e.report, category: e.report > 0 ? 'positive' : e.report < 0 ? 'negative' : 'grey' };
        }
        return { ...n1Diagram, flow_deltas: flowDeltas, loading_deltas: undefined };
    }, [n1Diagram, graph, dimmed]);

    // Action pins, where the Action overview puts them.
    const mapPins = useMemo(
        () => (n1MetaIndex && pinsEnabled && pins ? overflowPinsToMapPins(pins, actions, n1MetaIndex) : null),
        [n1MetaIndex, pinsEnabled, pins, actions],
    );
    useEffect(() => {
        const container = containerRef.current;
        if (!container || !preparedSvg) return;
        const substation = (id: string) => mapPins?.substationOf.get(id) ?? '';
        applyActionOverviewPins(
            container, mapPins?.pins ?? [],
            (id, screen) => pinActions?.click(id, screen.x, screen.y),
            id => pinActions?.doubleClick(id, substation(id)),
            {
                selectedActionIds, rejectedActionIds,
                combinedPins: mapPins?.combinedPins ?? [],
                unsimulatedPins: mapPins?.unsimulatedPins ?? [],
                onUnsimulatedPinDoubleClick: id => pinActions?.simulate(id),
            },
        );
        rescaleActionOverviewPins(container);
    }, [mapPins, preparedSvg, pinActions, selectedActionIds, rejectedActionIds]);

    // Arrows, names and pins at a constant screen size whatever the zoom:
    // usePanZoom writes the viewBox directly, so watch the attribute.
    useEffect(() => {
        const container = containerRef.current;
        const svg = container?.querySelector('svg');
        if (!active || !container || !svg) return;
        let raf: number | null = null;
        const rescale = () => {
            if (raf !== null) return;
            raf = requestAnimationFrame(() => {
                raf = null;
                rescaleOverflowGeoLayer(container);
                rescaleActionOverviewPins(container);
            });
        };
        rescale();
        const observer = new MutationObserver(rescale);
        observer.observe(svg, { attributes: true, attributeFilter: ['viewBox'] });
        return () => {
            observer.disconnect();
            if (raf !== null) cancelAnimationFrame(raf);
        };
    }, [active, preparedSvg, graph, mapPins]);

    // Voltage levels as on the state tabs: hover name, click zooms on
    // it, double-click opens its SLD.
    const latest = useRef({ pz, onVlOpen, n1MetaIndex });
    useLayoutEffect(() => { latest.current = { pz, onVlOpen, n1MetaIndex }; });
    useEffect(() => {
        const container = containerRef.current;
        if (!container || !preparedSvg || !n1MetaIndex) return;
        return attachVlInteractions(container, n1MetaIndex, {
            displayName,
            onSelect: vlId => {
                const fit = computeEquipmentFitRect(latest.current.n1MetaIndex, vlId);
                if (fit) latest.current.pz.setViewBox(fit);
            },
            onOpenSld: vlId => {
                latest.current.onVlOpen?.(vlId);
                interactionLogger.record('overflow_node_double_clicked', { name: vlId });
            },
        });
    }, [preparedSvg, n1MetaIndex, displayName]);

    const toggleLayer = useCallback((layer: OverflowGraphLayer, visible: boolean) => {
        const next = new Set(tickedKeys);
        if (visible) next.add(layer.key); else next.delete(layer.key);
        setTickedKeys(next);
        interactionLogger.record('overflow_layer_toggled', { key: layer.key, label: layer.label, visible });
    }, [tickedKeys, setTickedKeys]);
    const toggleAll = useCallback((visible: boolean) => {
        setTickedKeys(new Set(visible && graph ? graph.layers.map(l => l.key) : []));
        interactionLogger.record('overflow_select_all_layers', { visible });
    }, [graph, setTickedKeys]);
    const togglePins = useCallback((enabled: boolean) => {
        onPinsToggle?.(enabled);
        interactionLogger.record('overflow_pins_toggled', { enabled });
    }, [onPinsToggle]);
    // Logged as the overview's own checkboxes.
    const toggleUnsimulated = useCallback((enabled: boolean) => {
        if (!overviewFilters || !onOverviewFiltersChange) return;
        interactionLogger.record('overview_unsimulated_toggled', { enabled });
        onOverviewFiltersChange({ ...overviewFilters, showUnsimulated: enabled });
    }, [overviewFilters, onOverviewFiltersChange]);
    const toggleCombinedOnly = useCallback((enabled: boolean) => {
        if (!overviewFilters || !onOverviewFiltersChange) return;
        interactionLogger.record('overview_filter_changed', { kind: 'combined_only', enabled });
        onOverviewFiltersChange({ ...overviewFilters, showCombinedOnly: enabled });
    }, [overviewFilters, onOverviewFiltersChange]);
    const filtersEditable = !!overviewFilters && !!onOverviewFiltersChange;
    const zoom = (factor: number) => {
        const vb = pz.viewBox;
        if (!vb) return;
        pz.setViewBox({ x: vb.x + (vb.w * (1 - factor)) / 2, y: vb.y + (vb.h * (1 - factor)) / 2, w: vb.w * factor, h: vb.h * factor });
    };

    const unplaced = useMemo(() => (graph && n1MetaIndex ? unplacedEdges(graph, n1MetaIndex) : 0), [graph, n1MetaIndex]);
    const maxReport = useMemo(() => (graph ? Math.max(0, ...graph.edges.map(e => Math.abs(e.report ?? 0))) : 0), [graph]);
    const status = !n1Diagram?.svg
        ? 'The N-1 network diagram is not loaded yet.'
        : error ? `Overflow graph unavailable: ${error}` : !graph ? 'Loading the overflow graph…' : null;

    return (
        <div data-testid="overflow-geo-view" style={{ position: 'absolute', inset: 0, background: colors.diagramSurface }}>
            <div
                ref={containerRef}
                className="svg-container nad-overflow-geo-container nad-hide-vl-labels"
                style={{ position: 'absolute', inset: 0, overflow: 'hidden' }}
            />
            <BranchLabelLayer
                containerRef={containerRef}
                diagram={labelDiagram}
                metaIndex={n1MetaIndex}
                mode="delta"
                metric="p"
                monitoringFactor={monitoringFactor}
                displayName={displayName}
            />
            {graph && (
                <OverflowGeoLayersPanel
                    layers={graph.layers}
                    ticked={tickedKeys}
                    onToggle={toggleLayer}
                    onAll={toggleAll}
                    threshold={threshold}
                    maxReport={maxReport}
                    onThreshold={setThreshold}
                    pinsEnabled={pinsEnabled}
                    pinsAvailable={!!pins?.length}
                    onPinsToggle={onPinsToggle ? togglePins : undefined}
                    showUnsimulated={overviewFilters?.showUnsimulated}
                    onShowUnsimulated={filtersEditable ? toggleUnsimulated : undefined}
                    combinedOnly={overviewFilters?.showCombinedOnly}
                    onCombinedOnly={filtersEditable ? toggleCombinedOnly : undefined}
                    unplaced={unplaced}
                />
            )}
            <div style={{ position: 'absolute', right: space[2], bottom: space[2], zIndex: 30, display: 'flex', gap: space[1] }}>
                <button type="button" style={zoomButton} onClick={() => zoom(0.7)} title="Zoom in">+</button>
                <button type="button" style={zoomButton} onClick={() => zoom(1 / 0.7)} title="Zoom out">−</button>
                <button type="button" style={zoomButton} onClick={() => initialViewBox && pz.setViewBox(initialViewBox)} title="Fit the overflow graph">⟲</button>
            </div>
            {status && (
                <div data-testid="overflow-geo-status" style={{
                    position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%, -50%)', zIndex: 30,
                    background: colors.surface, color: colors.textSecondary, padding: `${space[2]} ${space[3]}`,
                    borderRadius: radius.md, border: `1px solid ${colors.border}`, fontSize: text.sm,
                }}>{status}</div>
            )}
        </div>
    );
}
