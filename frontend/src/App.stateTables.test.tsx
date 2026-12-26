// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import type { TabTables } from './hooks/useStateTable';
import { BRANCH_ALONE, branchRow, stateTable } from './test/stateTables';
import type { StateTableRequest } from './utils/stateTables';

// The table window's wiring: from a tab's or a card's Table button to the
// request, and from a row back to the diagrams. The window is the real one.

vi.mock('./components/VisualizationPanel', () => ({
    default: ({ activeTab, inspectQuery, tables }: { activeTab: string; inspectQuery: string; tables: TabTables }) => (
        <div data-testid="visualization-panel" data-active-tab={activeTab} data-inspect={inspectQuery}>
            {(['context', 'n', 'contingency', 'action'] as const).filter(tab => tables.available[tab]).map(tab => (
                <button key={tab} data-testid={`tab-table-${tab}`} onClick={() => tables.onToggle(tab)}>{tab}</button>
            ))}
        </div>
    ),
}));
vi.mock('./components/ActionFeed', () => ({
    default: (props: { onRunAnalysis: () => void; onDisplayPrioritizedActions: () => void; onOpenTable: (id: string) => void }) => (
        <div>
            <button onClick={props.onRunAnalysis}>analyze</button>
            <button onClick={props.onDisplayPrioritizedActions}>display</button>
            <button data-testid="card-table" onClick={() => props.onOpenTable('ACT1')}>card table</button>
        </div>
    ),
}));
vi.mock('./hooks/usePanZoom', () => ({ usePanZoom: () => ({ viewBox: null, setViewBox: vi.fn() }) }));
vi.mock('./utils/svgUtils', () => ({
    processSvg: (svg: string) => ({ svg, viewBox: { x: 0, y: 0, w: 100, h: 100 } }),
    buildMetadataIndex: () => null,
    applyOverloadedHighlights: vi.fn(), applyDeltaVisuals: vi.fn(), applyLoadingVisuals: vi.fn(),
    applyActionTargetHighlights: vi.fn(), applyContingencyHighlight: vi.fn(),
    getIdMap: () => new Map(), invalidateIdMapCache: vi.fn(), isCouplingAction: vi.fn(() => false),
    attachVlInteractions: vi.fn(() => () => {}),
}));

const DIAGRAM = { svg: '<svg></svg>', metadata: null, lines_overloaded: [] };
const mockApi = vi.hoisted(() => ({
    updateConfig: vi.fn(), getBranches: vi.fn(), getVoltageLevels: vi.fn(), getNominalVoltages: vi.fn(),
    getVoltageLevelSubstations: vi.fn(), getContextMap: vi.fn(), getContextMapElements: vi.fn(), getContextMapSites: vi.fn(),
    getNetworkDiagram: vi.fn(), getContingencyDiagram: vi.fn(), getActionVariantDiagram: vi.fn(),
    runAnalysisStep1: vi.fn(), runAnalysisStep2Stream: vi.fn(), getUserConfig: vi.fn(), getConfigFilePath: vi.fn(),
    saveUserConfig: vi.fn(), setConfigFilePath: vi.fn(), getNSld: vi.fn(), getContingencySld: vi.fn(), getActionVariantSld: vi.fn(),
    getStateTable: vi.fn(),
}));
vi.mock('./api', () => ({ api: mockApi }));

const panel = () => screen.getByTestId('visualization-panel');
const offered = () => within(panel()).getAllByRole('button').map(b => b.textContent);
const loadStudy = async () => {
    await userEvent.click(screen.getByText('🔄 Load Study'));
    await waitFor(() => expect(screen.getByTestId('tab-table-n')).toBeInTheDocument());
};
const trigger = async (branch: string) => {
    const combobox = screen.getByRole('combobox');
    await userEvent.click(combobox);
    await userEvent.type(combobox, branch);
    await userEvent.keyboard('{Enter}');
    await userEvent.click(await screen.findByRole('button', { name: /Trigger/ }));
    await waitFor(() => expect(mockApi.getContingencyDiagram).toHaveBeenCalledWith([branch]));
};

describe('App — the table window', () => {
    beforeEach(() => {
        localStorage.clear();
        Object.values(mockApi).forEach(fn => fn.mockReset().mockResolvedValue({}));
        mockApi.updateConfig.mockResolvedValue({ monitored_lines_count: 1, total_lines_count: 1 });
        mockApi.getBranches.mockResolvedValue({ branches: ['BRANCH_A'], name_map: { BRANCH_A: 'Line A' } });
        mockApi.getVoltageLevels.mockResolvedValue({ voltage_levels: ['VL1'], name_map: {} });
        mockApi.getNominalVoltages.mockResolvedValue({ mapping: {}, unique_kv: [225] });
        mockApi.getVoltageLevelSubstations.mockResolvedValue({ mapping: {} });
        mockApi.getContextMap.mockResolvedValue(null);
        mockApi.getContextMapElements.mockResolvedValue([]);
        mockApi.getNetworkDiagram.mockResolvedValue(DIAGRAM);
        mockApi.getContingencyDiagram.mockResolvedValue(DIAGRAM);
        mockApi.getActionVariantDiagram.mockResolvedValue(DIAGRAM);
        mockApi.getUserConfig.mockResolvedValue({ network_path: '/data/grid.xiidm', action_file_path: '/data/actions.json' });
        mockApi.getConfigFilePath.mockResolvedValue('/data/config.json');
        mockApi.runAnalysisStep1.mockResolvedValue({ can_proceed: true, lines_overloaded: ['LINE_OL1'] });
        mockApi.getStateTable.mockImplementation(async ({ state, actionId }: StateTableRequest) => (
            stateTable(state, 'flows', [branchRow('BRANCH_A', { name: 'Line A', vl1: 'VL1', ...(state === 'n' ? BRANCH_ALONE : {}) })], { action_id: actionId })));
    });
    afterEach(() => cleanup());

    it('opens on a tab\'s state, shows its rows on that tab, and closes with the study', async () => {
        render(<App />);
        await loadStudy();
        // No situation map here, nothing triggered, no action: N alone.
        expect(offered()).toEqual(['n']);

        fireEvent.click(screen.getByTestId('tab-table-n'));
        fireEvent.click(await screen.findByTestId('branch-row-BRANCH_A'));
        expect(mockApi.getStateTable).toHaveBeenCalledWith({ state: 'n', view: 'flows', contingency: [], actionId: null });
        expect(panel().dataset).toMatchObject({ activeTab: 'n', inspect: 'BRANCH_A' });
        fireEvent.click(screen.getByTestId('branch-row-BRANCH_A-vl1'));
        await waitFor(() => expect(mockApi.getNSld).toHaveBeenCalledWith('VL1'));

        await trigger('BRANCH_A');
        expect(offered()).toEqual(['n', 'contingency']);
        fireEvent.click(screen.getByTestId('tab-table-contingency'));
        await waitFor(() => expect(screen.getByTestId('state-table-subtitle')).toHaveTextContent('N → N-1 (Line A)'));
        expect(mockApi.getStateTable).toHaveBeenLastCalledWith({ state: 'contingency', view: 'flows', contingency: ['BRANCH_A'], actionId: null });
        expect(panel().dataset.activeTab).toBe('contingency');

        // From the window's title to N and back: the tab comes along. No
        // Context for this network; no action to read yet.
        const states = within(screen.getByTestId('state-table-states'));
        expect(states.getAllByRole('button').map(b => `${b.textContent}${(b as HTMLButtonElement).disabled ? ' (off)' : ''}`))
            .toEqual(['Network (N)', 'Contingency (N-1)', 'Remedial action (off)']);
        fireEvent.click(states.getByText('Network (N)'));
        await waitFor(() => expect(mockApi.getStateTable).toHaveBeenLastCalledWith({ state: 'n', view: 'flows', contingency: [], actionId: null }));
        expect(panel().dataset.activeTab).toBe('n');
        fireEvent.click(states.getByText('Contingency (N-1)'));
        await waitFor(() => expect(screen.getByTestId('state-table-subtitle')).toHaveTextContent('N → N-1 (Line A)'));
        expect(panel().dataset.activeTab).toBe('contingency');

        // The contingency cleared, its table has nothing left to show.
        await userEvent.click(screen.getByTestId('sidebar-summary-clear'));
        await waitFor(() => expect(screen.queryByTestId('state-table-panel')).toBeNull());
    });

    it('opens on an action from its card, which comes on view', async () => {
        const body = new ReadableStream({
            start(controller) {
                controller.enqueue(new TextEncoder().encode(`${JSON.stringify({
                    type: 'result', lines_overloaded: ['LINE_OL1'], message: 'done', dc_fallback: false,
                    actions: { ACT1: { description_unitaire: 'd', rho_before: [1.02], rho_after: [0.95], max_rho: 0.95, max_rho_line: 'LINE_OL1' } },
                })}\n`));
                controller.close();
            },
        });
        mockApi.runAnalysisStep2Stream.mockResolvedValue({ ok: true, body });
        render(<App />);
        await loadStudy();
        await trigger('BRANCH_A');
        await userEvent.click(screen.getByText('analyze'));
        await waitFor(() => expect(mockApi.runAnalysisStep2Stream).toHaveBeenCalled());
        await act(async () => { await new Promise(r => setTimeout(r, 0)); });
        await userEvent.click(screen.getByText('display'));

        fireEvent.click(screen.getByTestId('card-table'));
        await screen.findByTestId('branch-row-BRANCH_A');
        expect(mockApi.getStateTable).toHaveBeenLastCalledWith({ state: 'action', view: 'flows', contingency: [], actionId: 'ACT1' });
        await waitFor(() => expect(mockApi.getActionVariantDiagram).toHaveBeenCalledWith('ACT1'));
        expect(offered()).toEqual(['n', 'contingency', 'action']);

        // To N, then to the action again: its table, on its tab.
        fireEvent.click(screen.getByTestId('state-table-state-n'));
        expect(panel().dataset.activeTab).toBe('n');
        fireEvent.click(screen.getByTestId('state-table-state-action'));
        expect(panel().dataset.activeTab).toBe('action');
        await waitFor(() => expect(mockApi.getStateTable).toHaveBeenLastCalledWith({ state: 'action', view: 'flows', contingency: [], actionId: 'ACT1' }));
        expect(mockApi.getActionVariantDiagram).toHaveBeenCalledTimes(1);
    });
});
