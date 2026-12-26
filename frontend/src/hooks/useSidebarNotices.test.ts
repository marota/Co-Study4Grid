// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { AnalysisResult } from '../types';
import type { SettingsState } from './useSettings';
import { useSidebarNotices } from './useSidebarNotices';

type Args = Parameters<typeof useSidebarNotices>[0];

const settings = (over: Partial<SettingsState> = {}) => ({
    networkPath: '/data/a.xiidm', actionPath: '/data/actions.json', actionDictFileName: 'actions.json',
    actionDictStats: { reco: 1, disco: 2, pst: 3, open_coupling: 4, close_coupling: 5, total: 15 },
    showMonitoringWarning: true, setShowMonitoringWarning: vi.fn(), monitoredLinesCount: 90, totalLinesCount: 100,
    monitoringFactor: 0.95, preExistingOverloadThreshold: 0.02, handleOpenSettings: vi.fn(), ...over,
}) as unknown as SettingsState;

const args = (over: Partial<Args> = {}): Args => ({
    settings: settings(), result: null, pendingAnalysisResult: null,
    recommenderConfig: {
        minLineReconnections: 2, minCloseCoupling: 3, minOpenCoupling: 2, minLineDisconnections: 3, minPst: 1, minLoadShedding: 0,
        minRenewableCurtailmentActions: 0, minRedispatch: 0, nPrioritizedActions: 10, ignoreReconnections: false,
    },
    additionalLinesToCut: new Set(), committedAdditionalLinesToCut: new Set(),
    displayName: (id: string) => id, contextUnavailableReason: null, ...over,
});
const open = (initialProps: Args) => {
    const hook = renderHook((a: Args) => useSidebarNotices(a), { initialProps });
    const ids = () => hook.result.current.map(n => n.id);
    return { ...hook, ids, dismiss: (id: string) => act(() => hook.result.current.find(n => n.id === id)!.onDismiss!()) };
};

describe('useSidebarNotices', () => {
    it('keeps a notice dismissed until another study is loaded', () => {
        const { ids, dismiss, rerender } = open(args({ contextUnavailableReason: 'no country' }));
        expect(ids()).toEqual(['action-dict', 'monitoring-coverage', 'recommender-thresholds', 'context-tab-unavailable']);
        dismiss('action-dict');
        dismiss('recommender-thresholds');
        dismiss('context-tab-unavailable');
        expect(ids()).toEqual(['monitoring-coverage']);
        // The same study, whatever else changes.
        rerender(args({ contextUnavailableReason: 'no country', settings: settings({ monitoringFactor: 0.9 }) }));
        expect(ids()).toEqual(['monitoring-coverage']);
        rerender(args({ contextUnavailableReason: 'no country', settings: settings({ networkPath: '/data/b.xiidm' }) }));
        expect(ids()).toEqual(['action-dict', 'monitoring-coverage', 'recommender-thresholds', 'context-tab-unavailable']);
    });

    it('leaves the monitoring notice to the settings, which every one of them opens on its own tab', () => {
        const state = settings();
        const { result, ids, dismiss, rerender } = open(args({ settings: state }));
        dismiss('monitoring-coverage');
        expect(state.setShowMonitoringWarning).toHaveBeenCalledWith(false);
        result.current.forEach(n => n.action?.onClick());
        expect(vi.mocked(state.handleOpenSettings).mock.calls.map(c => c[0])).toEqual(['paths', 'configurations', 'recommender']);
        rerender(args({ settings: settings({ showMonitoringWarning: false }) }));
        expect(ids()).toEqual(['action-dict', 'recommender-thresholds']);
    });

    it('tells the additional lines of the next analysis, then those of the current one', () => {
        const extra = (over: Partial<Args>) => args({ settings: settings({ actionDictFileName: null, showMonitoringWarning: false }), ...over });
        const { ids, rerender } = open(extra({ additionalLinesToCut: new Set(['L1']) }));
        expect(ids()).toEqual(['recommender-thresholds', 'additional-lines-to-cut']);
        rerender(extra({ additionalLinesToCut: new Set(['L1']), committedAdditionalLinesToCut: new Set(['L1']),
            result: { actions: {} } as unknown as AnalysisResult }));
        expect(ids()).toEqual(['recommender-thresholds', 'additional-lines-to-cut-committed']);
    });
});
