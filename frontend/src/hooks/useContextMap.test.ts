// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useContextMap } from './useContextMap';
import { interactionLogger } from '../utils/interactionLogger';
import { signalStudyLoad } from '../utils/studyLoadSignal';
import type { AnalysisResult, ContextMapData, ContextMapElement, ContextMapSites, DiagramData } from '../types';

vi.mock('../api', () => ({
    api: {
        getContextMap: vi.fn(),
        getContextMapElements: vi.fn(),
        getContextMapNetwork: vi.fn(),
        getContextMapSites: vi.fn(),
    },
}));
import { api } from '../api';

const mockApi = api as unknown as {
    getContextMap: ReturnType<typeof vi.fn>;
    getContextMapElements: ReturnType<typeof vi.fn>;
    getContextMapNetwork: ReturnType<typeof vi.fn>;
    getContextMapSites: ReturnType<typeof vi.fn>;
};

const sitesOf = (captureId: number, minMw: number): ContextMapSites => ({
    capture_id: captureId, min_mw: minMw, total: 0, plants: [], units: [],
});

const map = (captureId: number): ContextMapData => ({
    mesh: 'region', home: 'FR', frame: 'geo', bounds: [0, -52, 11, 11], georef: null,
    flows_available: true, capture_id: captureId, basemap: [], country_labels: [],
    zones: [], flows: [], totals: { production: 0, consumption: 0, net_export: 0 },
});

const element = (id: string): ContextMapElement => ({
    id, name: `name ${id}`, kind: 'branch', zones: ['LYON', 'LYON'],
    points: [[1, -45], [2, -46]], zone_points: [[1, -45], [1, -45]],
});

interface Args {
    studyGeneration: number;
    selectedContingency: string[];
    result: AnalysisResult | null;
    n1Diagram: DiagramData | null;
    selectedOverloads: Set<string>;
    siteMinMw?: number;
}
const args = (over: Partial<Args> = {}): Args => ({
    studyGeneration: 0, selectedContingency: [], result: null, n1Diagram: null,
    selectedOverloads: new Set(), ...over,
});

describe('useContextMap', () => {
    beforeEach(() => {
        vi.useRealTimers();
        mockApi.getContextMap.mockReset();
        mockApi.getContextMapElements.mockReset();
        mockApi.getContextMapNetwork.mockReset();
        mockApi.getContextMapSites.mockReset();
        mockApi.getContextMapSites.mockImplementation(async (minMw: number) => sitesOf(1, minMw));
        mockApi.getContextMapElements.mockImplementation(async (ids: string[]) => ids.map(element));
    });
    afterEach(() => vi.useRealTimers());

    it('stays empty before any study is loaded', () => {
        const { result } = renderHook(() => useContextMap(args()));
        expect(result.current.data).toBeNull();
        // No study, no Context tab.
        expect(result.current.available).toBe(false);
        expect(mockApi.getContextMap).not.toHaveBeenCalled();
    });

    it('fetches the map once /api/config has answered', async () => {
        mockApi.getContextMap.mockResolvedValue(map(1));
        const { result } = renderHook(() => useContextMap(args({ studyGeneration: 1 })));
        // Unknown while it is read: the tab stays until the answer.
        expect(result.current.available).toBeNull();
        await waitFor(() => expect(result.current.data?.capture_id).toBe(1));
        expect(result.current.loading).toBe(false);
        expect(result.current.available).toBe(true);
        expect(result.current.unavailableReason).toBeNull();
    });

    it('says why a network has no map — and no tab', async () => {
        mockApi.getContextMap.mockResolvedValue({
            available: false, capture_id: 3,
            unavailable_reason: 'it covers a single zone (France): the map compares at least 2',
        });
        const { result } = renderHook(() => useContextMap(args({ studyGeneration: 1 })));
        await waitFor(() => expect(result.current.available).toBe(false));
        expect(result.current.data).toBeNull();
        expect(result.current.unavailableReason).toMatch(/single zone \(France\)/);
        expect(result.current.highlights).toEqual([]);
    });

    it('reports a failed fetch', async () => {
        mockApi.getContextMap.mockRejectedValue(new Error('down'));
        const { result } = renderHook(() => useContextMap(args({ studyGeneration: 1 })));
        await waitFor(() => expect(result.current.error).toBe('down'));
        expect(result.current.data).toBeNull();
        expect(result.current.available).toBe(false);
    });

    it('reads the map early, while /api/config runs, skipping the previous study', async () => {
        mockApi.getContextMap.mockResolvedValueOnce(map(1));
        const { result, rerender } = renderHook((a: Args) => useContextMap(a), {
            initialProps: args({ studyGeneration: 1 }),
        });
        await waitFor(() => expect(result.current.data?.capture_id).toBe(1));

        // Next study: the backend still serves capture 1, then capture 2.
        mockApi.getContextMap
            .mockResolvedValueOnce(map(1))
            .mockResolvedValueOnce(map(2));
        act(() => signalStudyLoad('start'));
        expect(result.current.data).toBeNull();
        expect(result.current.loading).toBe(true);
        await waitFor(() => expect(result.current.data?.capture_id).toBe(2), { timeout: 3000 });
        expect(result.current.loading).toBe(false);

        // /api/config answers: the confirmation fetch returns the same map —
        // nothing is replaced.
        const shown = result.current.data;
        mockApi.getContextMap.mockResolvedValue(map(2));
        act(() => signalStudyLoad('loaded'));
        rerender(args({ studyGeneration: 2 }));
        await waitFor(() => expect(mockApi.getContextMap).toHaveBeenCalledTimes(4));
        expect(result.current.data).toBe(shown);
    });

    it('stops the early read when the study load fails', async () => {
        mockApi.getContextMap.mockRejectedValue(new Error('404'));
        const { result } = renderHook(() => useContextMap(args()));
        act(() => signalStudyLoad('start'));
        expect(result.current.loading).toBe(true);
        act(() => signalStudyLoad('failed'));
        expect(result.current.loading).toBe(false);
        const calls = mockApi.getContextMap.mock.calls.length;
        await new Promise(r => setTimeout(r, 900));
        expect(mockApi.getContextMap.mock.calls.length).toBe(calls);
    });

    it('resolves the contingency and its overloads, with their loading', async () => {
        mockApi.getContextMap.mockResolvedValue(map(1));
        const n1Diagram = {
            svg: '', metadata: null, lines_overloaded: ['OVL_A', 'OVL_B'], lines_overloaded_rho: [1.08, 1.02],
            lines_overloaded_rho_before: [0.81, null],
        } as DiagramData;
        const { result } = renderHook(() => useContextMap(args({
            studyGeneration: 1, selectedContingency: ['CONT'], n1Diagram,
            selectedOverloads: new Set(['OVL_A']), monitoringFactor: 0.95,
        })));
        await waitFor(() => expect(result.current.highlights).toHaveLength(2));
        // Loading after the contingency, and before it (N) when the diagram knows it.
        expect(result.current.highlights.map(h => [h.element.id, h.role, h.rho, h.rhoBefore])).toEqual([
            ['CONT', 'contingency', undefined, undefined],
            ['OVL_A', 'overload', 1.08, 0.81],
        ]);
        expect(result.current.monitoringFactor).toBe(0.95);
        expect(mockApi.getContextMapElements).toHaveBeenCalledWith(['CONT', 'OVL_A']);
    });

    it('caches element geometry per study', async () => {
        mockApi.getContextMap.mockResolvedValue(map(1));
        const { result, rerender } = renderHook((a: Args) => useContextMap(a), {
            initialProps: args({ studyGeneration: 1, selectedContingency: ['A'] }),
        });
        await waitFor(() => expect(result.current.highlights).toHaveLength(1));
        rerender(args({ studyGeneration: 1, selectedContingency: ['B'] }));
        await waitFor(() => expect(result.current.highlights[0]?.element.id).toBe('B'));
        rerender(args({ studyGeneration: 1, selectedContingency: ['A'] }));
        await waitFor(() => expect(result.current.highlights[0]?.element.id).toBe('A'));
        expect(mockApi.getContextMapElements).toHaveBeenCalledTimes(2);
    });

    describe('an element asked for from the tab\'s table', () => {
        const row = { id: 'GEN', name: 'Civaux 2', vl: 'GEN_VL' };
        const ready = async (over: Partial<Args> = {}) => {
            mockApi.getContextMap.mockResolvedValue(map(1));
            const hook = renderHook((a: Args) => useContextMap(a), { initialProps: args({ studyGeneration: 1, ...over }) });
            await waitFor(() => expect(hook.result.current.data).not.toBeNull());
            return hook;
        };

        it('is placed on the map, under the name its row has', async () => {
            interactionLogger.clear();
            const { result } = await ready();
            expect(result.current.located).toBeNull();
            act(() => result.current.locate(row));
            await waitFor(() => expect(result.current.located?.element).toEqual({ ...element('GEN'), name: 'Civaux 2' }));
            expect(mockApi.getContextMapElements).toHaveBeenCalledWith(['GEN']);
            // Neither the contingency nor an overload.
            expect(result.current.highlights).toEqual([]);
            expect(interactionLogger.getLog().map(e => [e.type, e.details]))
                .toEqual([['asset_clicked', { action_id: '', asset_name: 'GEN', tab: 'context' }]]);
            act(() => result.current.locate(null));
            expect(result.current.located).toBeNull();
            expect(interactionLogger.getLog().map(e => e.type)).toEqual(['asset_clicked', 'context_mark_cleared']);
        });

        it('asked for again is a new request, read once: the map frames it again', async () => {
            const { result } = await ready();
            act(() => result.current.locate(row));
            await waitFor(() => expect(result.current.located).not.toBeNull());
            const first = result.current.located;
            act(() => result.current.locate(row));
            expect(result.current.located).not.toBe(first);
            expect(result.current.located).toEqual(first);
            expect(mockApi.getContextMapElements).toHaveBeenCalledTimes(1);
        });

        it('stays the same request while the overloads change around it', async () => {
            const { result, rerender } = await ready();
            act(() => result.current.locate(row));
            await waitFor(() => expect(result.current.located).not.toBeNull());
            const first = result.current.located;
            rerender(args({ studyGeneration: 1, selectedContingency: ['CONT'] }));
            await waitFor(() => expect(result.current.highlights).toHaveLength(1));
            expect(result.current.located).toBe(first);
        });

        it('goes with the study', async () => {
            const { result, rerender } = await ready();
            act(() => result.current.locate(row));
            await waitFor(() => expect(result.current.located).not.toBeNull());
            mockApi.getContextMap.mockResolvedValue(map(2));
            rerender(args({ studyGeneration: 2 }));
            await waitFor(() => expect(result.current.data?.capture_id).toBe(2));
            expect(result.current.located).toBeNull();
        });
    });

    describe('network outline', () => {
        const outline = (captureId: number) => ({ capture_id: captureId, segments: { '400 kV': [[0, 0, 1, 1]] } });

        it('is read once, when asked for, and only for a loaded map', async () => {
            mockApi.getContextMap.mockResolvedValue(map(1));
            mockApi.getContextMapNetwork.mockResolvedValue(outline(1));
            const { result } = renderHook(() => useContextMap(args({ studyGeneration: 1 })));
            // No map yet: nothing to ask the backend about.
            act(() => result.current.requestNetwork?.());
            expect(mockApi.getContextMapNetwork).not.toHaveBeenCalled();
            await waitFor(() => expect(result.current.data?.capture_id).toBe(1));
            expect(result.current.network).toBeNull();
            act(() => result.current.requestNetwork?.());
            act(() => result.current.requestNetwork?.());
            await waitFor(() => expect(result.current.network?.capture_id).toBe(1));
            expect(mockApi.getContextMapNetwork).toHaveBeenCalledTimes(1);
            expect(result.current.networkLoading).toBe(false);
        });

        it('is dropped with the study and read again for the next one', async () => {
            mockApi.getContextMap.mockResolvedValue(map(1));
            mockApi.getContextMapNetwork.mockResolvedValue(outline(1));
            const { result, rerender } = renderHook((a: Args) => useContextMap(a), { initialProps: args({ studyGeneration: 1 }) });
            await waitFor(() => expect(result.current.data?.capture_id).toBe(1));
            act(() => result.current.requestNetwork?.());
            await waitFor(() => expect(result.current.network).not.toBeNull());
            mockApi.getContextMap.mockResolvedValue(map(2));
            mockApi.getContextMapNetwork.mockResolvedValue(outline(2));
            rerender(args({ studyGeneration: 2 }));
            await waitFor(() => expect(result.current.data?.capture_id).toBe(2));
            expect(result.current.network).toBeNull();
            act(() => result.current.requestNetwork?.());
            await waitFor(() => expect(result.current.network?.capture_id).toBe(2));
            expect(mockApi.getContextMapNetwork).toHaveBeenCalledTimes(2);
        });

        it('can be asked for again after a failure', async () => {
            mockApi.getContextMap.mockResolvedValue(map(1));
            mockApi.getContextMapNetwork.mockRejectedValueOnce(new Error('down')).mockResolvedValue(outline(1));
            const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
            const { result } = renderHook(() => useContextMap(args({ studyGeneration: 1 })));
            await waitFor(() => expect(result.current.data).not.toBeNull());
            act(() => result.current.requestNetwork?.());
            await waitFor(() => expect(warn).toHaveBeenCalled());
            await waitFor(() => expect(result.current.networkLoading).toBe(false));
            expect(result.current.network).toBeNull();
            act(() => result.current.requestNetwork?.());
            await waitFor(() => expect(result.current.network?.capture_id).toBe(1));
            warn.mockRestore();
        });
    });

    describe('production sites', () => {
        it('are read as soon as the map is there, for the default threshold', async () => {
            mockApi.getContextMap.mockResolvedValue(map(1));
            const { result } = renderHook(() => useContextMap(args({ studyGeneration: 1 })));
            expect(result.current.sites).toBeNull();
            await waitFor(() => expect(result.current.sites?.min_mw).toBe(200));
            expect(mockApi.getContextMapSites).toHaveBeenCalledWith(200);
        });

        it('follow the operator\'s threshold, once it has rested, without reloading the map', async () => {
            mockApi.getContextMap.mockResolvedValue(map(1));
            const { result, rerender } = renderHook((a: Args) => useContextMap(a), {
                initialProps: args({ studyGeneration: 1, siteMinMw: 200 }),
            });
            await waitFor(() => expect(result.current.sites?.min_mw).toBe(200));
            // Retyped digit by digit: only the last value is read.
            rerender(args({ studyGeneration: 1, siteMinMw: 1 }));
            rerender(args({ studyGeneration: 1, siteMinMw: 15 }));
            rerender(args({ studyGeneration: 1, siteMinMw: 150 }));
            await waitFor(() => expect(result.current.sites?.min_mw).toBe(150));
            expect(mockApi.getContextMapSites.mock.calls.map(c => c[0])).toEqual([200, 150]);
            expect(mockApi.getContextMap).toHaveBeenCalledTimes(1);
        });

        it('fall back on the default while the threshold is not a number', async () => {
            mockApi.getContextMap.mockResolvedValue(map(1));
            const { result } = renderHook(() => useContextMap(args({ studyGeneration: 1, siteMinMw: Number.NaN })));
            await waitFor(() => expect(result.current.sites).not.toBeNull());
            expect(mockApi.getContextMapSites).toHaveBeenCalledWith(200);
        });

        it('of another map are never shown', async () => {
            mockApi.getContextMap.mockResolvedValue(map(2));
            // The backend answers with the sites of capture 1 (the previous study).
            mockApi.getContextMapSites.mockResolvedValue(sitesOf(1, 200));
            const { result } = renderHook(() => useContextMap(args({ studyGeneration: 1 })));
            await waitFor(() => expect(mockApi.getContextMapSites).toHaveBeenCalled());
            await waitFor(() => expect(result.current.data?.capture_id).toBe(2));
            expect(result.current.sites).toBeNull();
        });

        it('are dropped with the study and read again for the next one', async () => {
            mockApi.getContextMap.mockResolvedValue(map(1));
            const { result, rerender } = renderHook((a: Args) => useContextMap(a), { initialProps: args({ studyGeneration: 1 }) });
            await waitFor(() => expect(result.current.sites?.capture_id).toBe(1));
            mockApi.getContextMap.mockResolvedValue(map(2));
            mockApi.getContextMapSites.mockImplementation(async (minMw: number) => sitesOf(2, minMw));
            rerender(args({ studyGeneration: 2 }));
            await waitFor(() => expect(result.current.sites?.capture_id).toBe(2));
            expect(mockApi.getContextMapSites).toHaveBeenCalledTimes(2);
        });

        it('a failed read leaves the map as it is', async () => {
            mockApi.getContextMap.mockResolvedValue(map(1));
            mockApi.getContextMapSites.mockRejectedValue(new Error('down'));
            const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
            const { result } = renderHook(() => useContextMap(args({ studyGeneration: 1 })));
            await waitFor(() => expect(warn).toHaveBeenCalled());
            expect(result.current.sites).toBeNull();
            expect(result.current.data?.capture_id).toBe(1);
            warn.mockRestore();
        });
    });
});
