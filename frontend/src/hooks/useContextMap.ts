// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { apiErrorMessage } from '../utils/apiError';
import { siteMinMw } from '../utils/contextMapGeometry';
import { interactionLogger } from '../utils/interactionLogger';
import { computeN1OverloadHighlights } from '../utils/overloadHighlights';
import type { LocatedRow } from '../utils/stateTables';
import { onStudyLoad } from '../utils/studyLoadSignal';
import type { Notice } from '../components/NoticesPanel';
import type {
    AnalysisResult, ContextMapData, ContextMapElement, ContextMapHighlight, ContextMapNetwork, ContextMapSites,
    ContextMapUnavailable, DiagramData,
} from '../types';

type ContextMapPayload = ContextMapData | ContextMapUnavailable;

export interface ContextMapState {
    data: ContextMapData | null;
    loading: boolean;
    error: string | null;
    /**
     * Whether the loaded study has a situation map — its network places at
     * least two zones on the ground — `null` while that is being read. The
     * Context tab is shown only when this is not `false`.
     */
    available: boolean | null;
    /** The prerequisite the loaded network misses, when it has no map. */
    unavailableReason: string | null;
    /** The contingency and its overloads, resolved on the map. */
    highlights: ContextMapHighlight[];
    /** Carte-Front's network outline (liseré), once asked for with `requestNetwork`. */
    network?: ContextMapNetwork | null;
    networkLoading?: boolean;
    /** Read the network outline of the loaded study (once; a no-op when already asked for). */
    requestNetwork?: () => void;
    /** Share of a line's limit from which it counts as overloaded (the
     *  study's monitoring factor) — named in the overloads' hover card. */
    monitoringFactor?: number;
    /** The production sites of the operator's capacity threshold (every type
     *  but nuclear), once read for the map on screen. */
    sites?: ContextMapSites | null;
    /** The element the operator asked to see, from the tab's table — a new
     *  object at each request: asked for again, it is framed again. */
    located: { element: ContextMapElement } | null;
    /** Show a row's element on the map, under the name it has in the table; null: no longer. */
    locate: (row: LocatedRow | null) => void;
}

/** Early read while /api/config runs: retry cadence and budget (~60 s). */
const EARLY_POLL_MS = 400;
const EARLY_POLL_MAX = 150;
/** A capacity threshold retyped digit by digit is read once it rests this long. */
const SITES_DEBOUNCE_MS = 300;

interface UseContextMapArgs {
    /** Bumped on every successful `/api/config` (see `useSettings`). */
    studyGeneration: number;
    selectedContingency: readonly string[];
    result: AnalysisResult | null;
    n1Diagram: DiagramData | null;
    selectedOverloads: Set<string>;
    monitoringFactor?: number;
    /** From which capacity (MW) the production sites are drawn (the setting). */
    siteMinMw?: number;
}

/**
 * Overloads to show, with their loading when the N-1 diagram reported it —
 * the same source priority and selection filter as the N-1 tab's orange
 * halos (`computeN1OverloadHighlights`), so both tabs agree.
 */
const overloadsWithRho = (
    result: AnalysisResult | null, n1Diagram: DiagramData | null, selected: Set<string>,
): { id: string; rho?: number; rhoBefore?: number }[] => {
    const rho = new Map<string, number>();
    const rhoBefore = new Map<string, number>();
    (n1Diagram?.lines_overloaded ?? []).forEach((id, i) => {
        const value = n1Diagram?.lines_overloaded_rho?.[i];
        if (value !== undefined) rho.set(id, value);
        const before = n1Diagram?.lines_overloaded_rho_before?.[i];
        if (before !== undefined && before !== null) rhoBefore.set(id, before);
    });
    return computeN1OverloadHighlights(result?.lines_overloaded, n1Diagram?.lines_overloaded, selected)
        .map(id => ({ id, rho: rho.get(id), rhoBefore: rhoBefore.get(id) }));
};

/** The sidebar notice telling why a study has no Context tab. */
export const contextUnavailableNotice = (reason: string, onDismiss: () => void): Notice => ({
    id: 'context-tab-unavailable',
    severity: 'info',
    title: 'No Context tab for this network',
    body: `The situation map needs at least two zones on the ground: substations tagged with their `
        + `country (a grid spanning countries) or, in France, with their RTE region (regionCvg). `
        + `Here ${reason}.`,
    onDismiss,
});

/**
 * Owns the Context tab's data: the situation map of the loaded study and
 * the map position of the elements it highlights.
 *
 * The backend builds the map from a snapshot taken right after the network
 * is parsed, so it is read EARLY: as soon as `/api/config` is sent
 * (`studyLoadSignal`), while the backend is still loading the action space,
 * and well before the base NAD — the operator sees the situation first.
 * `studyGeneration` (bumped by `useSettings.applyConfigResponse` once the
 * config answered, on every load path) confirms it, or fetches it when the
 * early read could not run. A network the map cannot draw answers why
 * (`ContextMapUnavailable`): `available` turns false and the tab goes away.
 *
 * The contingency, its overloads and the element asked for from the tab's
 * table (`locate`) are resolved to map geometry lazily and cached per
 * study: re-highlighting a known element is free.
 */
export function useContextMap({
    studyGeneration, selectedContingency, result, n1Diagram, selectedOverloads, monitoringFactor,
    siteMinMw: siteSetting,
}: UseContextMapArgs): ContextMapState {
    const [payload, setPayload] = useState<ContextMapPayload | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [geometry, setGeometry] = useState<Record<string, ContextMapElement | null>>({});
    const [network, setNetwork] = useState<ContextMapNetwork | null>(null);
    const [networkLoading, setNetworkLoading] = useState(false);
    const [sites, setSites] = useState<ContextMapSites | null>(null);
    const [asked, setAsked] = useState<LocatedRow | null>(null);
    /** The capture whose production sites were read, `{}` until one was. */
    const sitesCaptureRef = useRef<{ capture?: number } | null>(null);
    /** The capture whose outline was asked for — `{}` once per map, `null` while none was. */
    const networkAskedRef = useRef<{ capture?: number } | null>(null);
    const generationRef = useRef(studyGeneration);
    const payloadRef = useRef<ContextMapPayload | null>(null);
    /** Token of the live early read; bumping it stops that read. */
    const pollRef = useRef(0);

    const showMap = useCallback((next: ContextMapPayload) => {
        const current = payloadRef.current;
        if (current?.capture_id !== undefined && current.capture_id === next.capture_id) return;
        payloadRef.current = next;
        setPayload(next);
        setGeometry({});
        setAsked(null);
        networkAskedRef.current = null;
        setNetwork(null);
        setSites(null);
        setError(null);
    }, []);

    // Early read: from the moment /api/config is sent, poll until the
    // backend serves the NEW study's map — a capture_id other than the one
    // on screen (the previous map is served until the backend resets).
    useEffect(() => onStudyLoad(phase => {
        if (phase !== 'start') {
            pollRef.current++;
            if (phase === 'failed' && !payloadRef.current) setLoading(false);
            return;
        }
        const token = ++pollRef.current;
        const stale = payloadRef.current?.capture_id;
        payloadRef.current = null;
        setPayload(null);
        setGeometry({});
        setAsked(null);
        networkAskedRef.current = null;
        setNetwork(null);
        setSites(null);
        setError(null);
        setLoading(true);
        let attempts = 0;
        const poll = () => {
            if (token !== pollRef.current || attempts++ >= EARLY_POLL_MAX) return;
            api.getContextMap()
                .then(next => {
                    if (token !== pollRef.current) return;
                    if (next && next.capture_id !== stale) {
                        pollRef.current++;
                        showMap(next);
                        setLoading(false);
                    } else {
                        setTimeout(poll, EARLY_POLL_MS);
                    }
                })
                .catch(() => { if (token === pollRef.current) setTimeout(poll, EARLY_POLL_MS); });
        };
        poll();
    }), [showMap]);

    // /api/config answered: make sure the map is the loaded study's (a
    // no-op when the early read already showed it).
    useEffect(() => {
        generationRef.current = studyGeneration;
        if (studyGeneration <= 0) return;
        pollRef.current++;
        if (!payloadRef.current) setLoading(true);
        api.getContextMap()
            .then(next => {
                if (generationRef.current === studyGeneration && next) showMap(next);
            })
            .catch(err => {
                if (generationRef.current === studyGeneration && !payloadRef.current) setError(apiErrorMessage(err));
            })
            .finally(() => {
                if (generationRef.current === studyGeneration) setLoading(false);
            });
    }, [studyGeneration, showMap]);

    const requestNetwork = useCallback(() => {
        const current = payloadRef.current;
        if (!current || current.available === false || networkAskedRef.current) return;
        const asked = { capture: current.capture_id };
        networkAskedRef.current = asked;
        setNetworkLoading(true);
        api.getContextMapNetwork()
            .then(next => { if (networkAskedRef.current === asked) setNetwork(next); })
            .catch(err => {
                console.warn('Context map: network outline failed', err);
                if (networkAskedRef.current === asked) networkAskedRef.current = null;
            })
            .finally(() => { if (networkAskedRef.current === asked || networkAskedRef.current === null) setNetworkLoading(false); });
    }, []);

    const data = payload && payload.available !== false ? payload : null;

    // The production sites of the operator's threshold: apart from the map,
    // so retyping the threshold never rebuilds it. The first read of a map is
    // immediate; a threshold retyped digit by digit waits for a pause.
    const threshold = siteMinMw(siteSetting);
    useEffect(() => {
        if (!data) {
            sitesCaptureRef.current = null;
            return;
        }
        let cancelled = false;
        const again = sitesCaptureRef.current !== null && sitesCaptureRef.current.capture === data.capture_id;
        const timer = setTimeout(() => {
            sitesCaptureRef.current = { capture: data.capture_id };
            api.getContextMapSites(threshold)
                .then(next => { if (!cancelled) setSites(next); })
                .catch(err => console.warn('Context map: production sites failed', err));
        }, again ? SITES_DEBOUNCE_MS : 0);
        return () => { cancelled = true; clearTimeout(timer); };
    }, [data, threshold]);
    // Sites of another map (the study was reloaded meanwhile) are not this map's.
    const shownSites = sites && (sites.capture_id === undefined || sites.capture_id === data?.capture_id) ? sites : null;

    const unavailableReason = payload && payload.available === false ? payload.unavailable_reason : null;
    const available = payload ? payload.available !== false : loading ? null : false;

    const overloads = useMemo(
        () => overloadsWithRho(result, n1Diagram, selectedOverloads),
        [result, n1Diagram, selectedOverloads],
    );
    const placedIds = useMemo(
        () => [...new Set([...selectedContingency, ...overloads.map(o => o.id), ...(asked ? [asked.id] : [])])],
        [selectedContingency, overloads, asked],
    );
    const idsKey = placedIds.join('\u0000');
    useEffect(() => {
        if (!data) return;
        const missing = idsKey ? idsKey.split('\u0000').filter(id => !(id in geometry)) : [];
        if (missing.length === 0) return;
        const generation = generationRef.current;
        api.getContextMapElements(missing)
            .then(found => {
                if (generationRef.current !== generation) return;
                setGeometry(prev => {
                    const next = { ...prev };
                    for (const id of missing) next[id] = null;
                    for (const el of found) next[el.id] = el;
                    return next;
                });
            })
            .catch(err => console.warn('Context map: element lookup failed', err));
    }, [data, idsKey, geometry]);

    const highlights = useMemo<ContextMapHighlight[]>(() => {
        const out: ContextMapHighlight[] = [];
        for (const id of selectedContingency) {
            const element = geometry[id];
            if (element) out.push({ element, role: 'contingency' });
        }
        for (const { id, rho, rhoBefore } of overloads) {
            const element = geometry[id];
            if (element && !selectedContingency.includes(id)) out.push({ element, role: 'overload', rho, rhoBefore });
        }
        return out;
    }, [selectedContingency, overloads, geometry]);

    const locate = useCallback((row: LocatedRow | null) => {
        if (row) interactionLogger.record('asset_clicked', { action_id: '', asset_name: row.id, tab: 'context' });
        else interactionLogger.record('context_mark_cleared', {});
        setAsked(row && { id: row.id, name: row.name });
    }, []);
    const askedElement = asked ? geometry[asked.id] ?? null : null;
    const located = useMemo(
        () => (asked && askedElement ? { element: { ...askedElement, name: asked.name } } : null),
        [asked, askedElement],
    );

    return {
        data, loading, error, available, unavailableReason, highlights, monitoringFactor,
        network, networkLoading, requestNetwork, sites: shownSites, located, locate,
    };
}
