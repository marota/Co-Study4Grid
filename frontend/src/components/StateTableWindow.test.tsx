// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    BRANCH_ALONE, INJECTION_ALONE, branchRow, consignationRow, injectionRow, loadRow, stateTable,
} from '../test/stateTables';
import type { TableStates } from '../hooks/useStateTable';
import type { ActionDetail } from '../types';
import type { BranchTableRow } from '../utils/branchTable';
import { interactionLogger } from '../utils/interactionLogger';
import { TABLE_STATES, type LocatedRow, type MarkedElement, type StateTable, type StateTableRequest, type TableState, type TableTarget } from '../utils/stateTables';
import StateTableWindow from './StateTableWindow';

const getStateTable = vi.fn<(request: StateTableRequest) => Promise<StateTable>>();
vi.mock('../api', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../api')>();
    return { ...actual, api: { ...actual.api, getStateTable: (request: StateTableRequest) => getStateTable(request) } };
});

const row = (id: string, patch: Partial<BranchTableRow> = {}): BranchTableRow =>
    branchRow(id, { name: `${id} name`, region1: 'Lyon', region2: 'Lyon', country1: 'FR', country2: 'FR', ...patch });

const FLOWS = [
    row('SMALL', { loading_delta: 1.5, p_delta: 4 }),
    row('BIG', { loading_before: 80, loading_after: 104, loading_delta: 24, p_before: 300, p_after: 390, p_delta: 90 }),
    row('DROP', { kv1: 225, kv2: 225, loading_delta: -12, p_before: -200, p_after: 60, p_delta: -260, region2: 'Marseille' }),
    row('XB', { kv1: 225, kv2: 225, country2: 'CH', region2: null, loading_delta: 3 }),
    row('CONT', { p_before: 0, p_after: 0, loading_before: 0, loading_after: 0, status_before: 'open', status_after: 'open' }),
    row('OPENED', { kind: 'transformer', kv2: 225, p_after: 0, loading_after: 0, loading_delta: -50, p_delta: -100, status_after: 'open' }),
];
const INJECTIONS = [
    injectionRow('CIVAUX', { name: 'Civaux 2', p_before: 1500, p_after: 1450.5, p_delta: -49.5, target: 1450, p_max: 1561, p_share: 92.9 }),
    injectionRow('PUMP', { type: 'storage', type_estimated: true, p_before: -200, p_after: -200, target: -200, p_min: -240, p_max: 240, p_share: null }),
    injectionRow('LOST', { type: 'gas', p_before: 300, p_after: 0, p_delta: -300, p_share: 0, status_after: 'disconnected' }),
    loadRow('CITY', { name: 'Load — CITY 225kV', kv: 225, p_before: 600, p_after: 600 }),
    loadRow('DARK', { p_before: 0, p_after: 0, status_before: 'off_voltage', status_after: 'off_voltage' }),
];
const CONSIGNATIONS = [
    consignationRow('AVOIN', { name: 'AVOINL71DISTR', rating_mva: 2300.4, limit_a: 3320 }),
    consignationRow('BASTI', { voltage: '225 kV', kv1: 225, kv2: 225, rating_mva: null, limit_a: null, circuits: 2, circuits_in_service: 0 }),
];

/** What the backend answers: a state on its own has nothing to compare with. */
const answer = ({ state, view, contingency, actionId }: StateTableRequest): StateTable => {
    const patch = {
        action_id: actionId, contingency: state === 'action' ? ['CONT'] : [...contingency],
        zone_mesh: 'region' as const, countries: { FR: 'France', CH: 'Switzerland' },
    };
    const alone = state === 'context' || state === 'n';
    switch (view) {
        case 'flows': return stateTable(state, view, FLOWS.map(r => (alone ? { ...r, ...BRANCH_ALONE } : r)), patch);
        case 'injections': return stateTable(state, view, INJECTIONS.map(r => (alone ? { ...r, ...INJECTION_ALONE } : r)), patch);
        case 'consignations': return stateTable(state, view, CONSIGNATIONS, patch);
    }
};
const withFlows = (rows: BranchTableRow[], patch: Partial<StateTable> = {}) =>
    getStateTable.mockImplementation(async request => ({ ...answer(request), rows, ...patch }) as StateTable);

const on = (state: TableState, actionId: string | null = state === 'action' ? 'act_1' : null): TableTarget => ({ state, actionId });
const ACTION = on('action');
const CONTINGENCY = ['CONT'];
const ALL_STATES: TableStates = {
    shown: TABLE_STATES, available: { context: true, n: true, contingency: true, action: true }, onSelect: () => {},
};

interface HarnessProps {
    target?: TableTarget | null;
    states?: TableStates;
    marked?: MarkedElement | null;
    contingency?: string[];
    details?: ActionDetail | null;
    studyGeneration?: number;
    onLocate?: (row: LocatedRow) => void;
    onOpenSld?: (vl: string) => void;
    onClose?: () => void;
}
const Harness = ({
    target = ACTION, states = ALL_STATES, marked = null, contingency = CONTINGENCY, details = null, studyGeneration = 1,
    onLocate = vi.fn(), onOpenSld = vi.fn(), onClose = vi.fn(),
}: HarnessProps) => (
    <StateTableWindow target={target} states={states} marked={marked} contingency={contingency} details={details} studyGeneration={studyGeneration}
        displayName={id => (id === 'CONT' ? 'Contingency line' : id)} monitoringFactor={0.95}
        onClose={onClose} onLocate={onLocate} onOpenSld={onOpenSld} />
);

const rowIds = (table = 'branch') => screen.queryAllByTestId(new RegExp(`^${table}-row-[A-Z0-9]+$`))
    .map(el => el.getAttribute('data-testid')!.slice(`${table}-row-`.length));
const count = (table = 'branch') => screen.getByTestId(`${table}-table-count`).textContent;
const cell = (id: string) => screen.getByTestId(id).textContent;
const type = (id: string, value: string) => fireEvent.change(screen.getByTestId(id), { target: { value } });
const requests = () => getStateTable.mock.calls.map(([{ state, view }]) => `${state} ${view}`);
const logged = (event: string) => interactionLogger.getLog().filter(e => e.type === event).map(e => e.details);
const headers = () => within(screen.getByRole('table')).getAllByRole('columnheader')
    .map(th => th.textContent!.replace(/[↕▲▼]/g, '')).filter(Boolean);

/** Open a column's picker and tick values (the menu stays open between them). */
const pick = (filter: string, ...labels: string[]) => {
    const picker = screen.getByTestId(filter);
    const button = within(picker).getByRole('button');
    if (button.getAttribute('aria-expanded') !== 'true') fireEvent.click(button);
    for (const label of labels) {
        fireEvent.click(within(within(picker).getByRole('option', { name: new RegExp(label) })).getByRole('checkbox'));
    }
    return button;
};

const renderReady = async (props: HarnessProps = {}, table = 'branch') => {
    const utils = render(<Harness {...props} />);
    await screen.findByTestId(`${table}-table`);
    return utils;
};
const showView = async (view: string, table: string) => {
    fireEvent.click(screen.getByTestId(`state-table-view-${view}`));
    await screen.findByTestId(`${table}-table`);
};

beforeEach(() => {
    interactionLogger.clear();
    getStateTable.mockReset();
    getStateTable.mockImplementation(async request => answer(request));
});
afterEach(() => vi.useRealTimers());

describe('StateTableWindow', () => {
    it('renders nothing while closed', () => {
        render(<Harness target={null} />);
        expect(screen.queryByTestId('state-table-panel')).toBeNull();
        expect(getStateTable).not.toHaveBeenCalled();
    });

    it('floats over the app without a backdrop, a dialog that is not modal', async () => {
        await renderReady();
        const panel = screen.getByTestId('state-table-panel');
        expect(panel).toHaveClass('floating-window');
        expect(panel.getAttribute('aria-modal')).toBe('false');
        expect(panel.style.left).not.toBe('');
        // Escape belongs to the app behind: the operator closes the table.
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(screen.getByTestId('state-table-panel')).toBeTruthy();
    });

    it('names each state, what it is read beside, and its views — the state\'s first one shown', async () => {
        const { rerender } = await renderReady({ target: on('context') }, 'injection');
        const shown = () => ({
            title: within(screen.getByTestId('state-table-states')).getByRole('button', { pressed: true }).textContent,
            subtitle: cell('state-table-subtitle'),
            views: screen.getAllByRole('tab').map(t => `${t.textContent}${t.getAttribute('aria-selected') === 'true' ? '*' : ''}`),
        });
        expect(shown()).toEqual({
            title: 'Context', subtitle: 'The situation as the network file gives it, before any load flow', views: ['Injections*', 'Consigned lines'],
        });
        rerender(<Harness target={on('n')} />);
        await screen.findByTestId('branch-table');
        expect(shown()).toEqual({
            title: 'Network (N)', subtitle: 'The reference state, before any contingency', views: ['Flows*', 'Injections'],
        });
        rerender(<Harness target={on('contingency')} />);
        await waitFor(() => expect(screen.queryByTestId('state-table-updating')).toBeNull());
        expect(shown()).toEqual({
            title: 'Contingency (N-1)', subtitle: 'N → N-1 (Contingency line)', views: ['Flows*', 'Injections'],
        });
        rerender(<Harness target={ACTION} />);
        await waitFor(() => expect(screen.queryByTestId('state-table-updating')).toBeNull());
        expect(shown()).toEqual({
            title: 'Remedial action', subtitle: 'N-1 (Contingency line) → after the action', views: ['Flows*', 'Injections'],
        });
        expect(cell('state-table-action')).toContain('act_1');
        // The state on view names the window.
        expect(screen.getByRole('dialog', { name: 'Remedial action' })).toBeTruthy();
    });

    it('goes to another state from its title, those with nothing to read apart', async () => {
        const onSelect = vi.fn();
        const available = { context: true, n: true, contingency: true, action: false };
        const { rerender } = await renderReady({ target: on('contingency'), states: { ...ALL_STATES, available, onSelect } });
        const states = () => within(screen.getByTestId('state-table-states')).getAllByRole('button');
        expect(states().map(b => b.textContent)).toEqual(['Context', 'Network (N)', 'Contingency (N-1)', 'Remedial action']);
        fireEvent.click(screen.getByText('Network (N)'));
        expect(onSelect.mock.calls).toEqual([['n']]);
        const action = screen.getByRole('button', { name: 'Remedial action' });
        expect(action).toBeDisabled();
        expect(action.title).toMatch(/^Select an action/);
        // No situation map for this network: no Context to go to.
        rerender(<Harness target={on('contingency')} contingency={['CONT', 'BIG']} states={{ ...ALL_STATES, shown: ['n', 'contingency', 'action'] }} />);
        expect(states().map(b => b.textContent)).toEqual(['Network (N)', 'Contingency (N-2)', 'Remedial action']);
        expect(screen.getByRole('button', { name: 'Remedial action' })).toBeEnabled();
    });

    it('asks for the elements of the contingency for its own state only — a list, even empty', async () => {
        const { rerender } = await renderReady({ target: on('context') }, 'injection');
        for (const state of ['n', 'contingency', 'action'] as const) {
            rerender(<Harness target={on(state)} />);
            await waitFor(() => expect(getStateTable).toHaveBeenLastCalledWith(expect.objectContaining({ state })));
        }
        expect(getStateTable.mock.calls.map(([request]) => request)).toEqual([
            { state: 'context', view: 'injections', contingency: [], actionId: null },
            { state: 'n', view: 'flows', contingency: [], actionId: null },
            { state: 'contingency', view: 'flows', contingency: ['CONT'], actionId: null },
            { state: 'action', view: 'flows', contingency: [], actionId: 'act_1' },
        ]);
    });

    it('puts the focus on the name filter as it opens, not when it changes state', async () => {
        const { rerender } = await renderReady({ target: on('n') });
        expect(document.activeElement).toBe(screen.getByTestId('branch-table-filter-name'));
        screen.getByTestId('state-table-close').focus();
        rerender(<Harness target={on('contingency')} />);
        await screen.findByTestId('branch-table-filter-p_delta');
        expect(document.activeElement).toBe(screen.getByTestId('state-table-close'));
    });

    describe('its views', () => {
        it('are read as they are opened, once each', async () => {
            await renderReady({ target: on('n') });
            await showView('injections', 'injection');
            expect(screen.queryByTestId('branch-table')).toBeNull();
            await showView('flows', 'branch');
            expect(requests()).toEqual(['n flows', 'n injections']);
            expect(logged('state_table_view_changed')).toEqual([
                { state: 'n', view: 'injections', action_id: null }, { state: 'n', view: 'flows', action_id: null },
            ]);
        });

        it('stay on the operator\'s from one state to the next, where the state has it', async () => {
            const { rerender } = await renderReady({ target: on('n') });
            await showView('injections', 'injection');
            rerender(<Harness target={on('contingency')} />);
            await screen.findByTestId('injection-table-filter-p_delta');
            rerender(<Harness target={on('context')} />);
            await showView('consignations', 'consignation');
            // The other states have no consigned lines: their first view.
            rerender(<Harness target={on('n')} />);
            await screen.findByTestId('branch-table');
            // Closed, the next opening starts afresh.
            rerender(<Harness target={null} />);
            rerender(<Harness target={on('context')} />);
            await screen.findByTestId('injection-table');
        });

        it('stay on the one the operator worked in: a row clicked, a filter, a sort', async () => {
            const { rerender } = await renderReady({ target: on('context') }, 'injection');
            // Untouched, the situation's first view gives way to N's first.
            rerender(<Harness target={on('n')} />);
            await screen.findByTestId('branch-table');
            for (const work of [
                () => fireEvent.click(screen.getByTestId('injection-row-CIVAUX')),
                () => type('injection-table-filter-name', 'civaux'),
                () => fireEvent.click(screen.getByTestId('injection-table-sort-name')),
            ]) {
                rerender(<Harness target={null} />);
                rerender(<Harness target={on('context')} />);
                await screen.findByTestId('injection-table');
                work();
                rerender(<Harness target={on('contingency')} />);
                await screen.findByTestId('injection-table-filter-p_delta');
                expect(screen.queryByTestId('branch-table')).toBeNull();
            }
        });

        it('keep their own filters from one state to the next, and from one opening to the next', async () => {
            const { rerender } = await renderReady({ target: on('n') });
            type('branch-table-filter-name', 'big');
            await showView('injections', 'injection');
            expect(rowIds('injection')).toHaveLength(5);
            type('injection-table-filter-name', 'civaux');
            rerender(<Harness target={null} />);
            rerender(<Harness target={ACTION} />);
            await screen.findByTestId('branch-table');
            expect(rowIds()).toEqual(['BIG']);
            await showView('injections', 'injection');
            expect(rowIds('injection')).toEqual(['CIVAUX']);
            // Another study: they start anew.
            rerender(<Harness target={ACTION} studyGeneration={2} />);
            expect(rowIds('injection')).toHaveLength(5);
        });

        it('forget their sort once closed', async () => {
            const { rerender } = await renderReady();
            fireEvent.click(screen.getByTestId('branch-table-sort-name'));
            expect(rowIds()[0]).toBe('BIG');
            rerender(<Harness target={null} />);
            rerender(<Harness target={ACTION} />);
            await screen.findByTestId('branch-table');
            expect(rowIds()[0]).toBe('OPENED');
        });
    });

    describe('another state', () => {
        it('opens on the marked element — each state sorts it elsewhere — unless asked for its first rows', async () => {
            const sizes = [
                vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(330),
                vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
                    return { width: 0, height: this.tagName === 'THEAD' ? 90 : 30 } as DOMRect;
                }),
            ];
            const many = Array.from({ length: 100 }, (_, i) => row(`L${i}`, { loading_after: i, loading_delta: i }));
            withFlows(many);
            const scrolled = () => screen.getByTestId('branch-table-body').scrollTop;
            const { rerender } = await renderReady({ target: on('contingency'), marked: { id: 'L98', inSight: true } });
            const shows = async (target: TableTarget, marked: MarkedElement | null) => {
                rerender(<Harness target={target} marked={marked} />);
                await waitFor(() => expect(screen.queryByTestId('state-table-updating')).toBeNull());
            };
            // On the first screen: nothing moves.
            expect(scrolled()).toBe(0);
            expect(screen.getByTestId('branch-row-L98')).toHaveClass('selected');

            // The second most loaded in N-1, the 50th row in N: the middle of the 240 px of rows.
            withFlows(many.map(r => (r.id === 'L98' ? { ...r, loading_after: 49.5, loading_delta: 49.5 } : r)));
            await shows(on('n'), { id: 'L98', inSight: true });
            expect(screen.getByTestId('branch-row-L98')).toHaveClass('selected');
            expect(scrolled()).toBe(49.5 * 30 - 120);

            await shows(ACTION, { id: 'L98', inSight: false });
            expect(scrolled()).toBe(0);
            sizes.forEach(size => size.mockRestore());
        });

        it('keeps the last rows, dimmed, until the new ones arrive', async () => {
            const { rerender } = await renderReady();
            let resolve: (d: StateTable) => void = () => {};
            getStateTable.mockImplementationOnce(() => new Promise(r => { resolve = r; }));
            rerender(<Harness target={on('action', 'act_2')} />);
            expect(screen.getByTestId('state-table-updating')).toBeTruthy();
            expect(rowIds()).toHaveLength(6);
            await act(async () => { resolve(stateTable('action', 'flows', [row('NEW')], { action_id: 'act_2' })); });
            expect(rowIds()).toEqual(['NEW']);
            expect(screen.queryByTestId('state-table-updating')).toBeNull();
            expect(logged('state_table_state_changed')).toEqual([{ state: 'action', view: 'flows', action_id: 'act_2' }]);
        });

        it('drops an answer that lands after the operator has moved on', async () => {
            const answers: ((d: StateTable) => void)[] = [];
            getStateTable.mockImplementation(() => new Promise(r => { answers.push(r); }));
            const { rerender } = render(<Harness target={on('n')} />);
            rerender(<Harness target={on('contingency')} />);
            await act(async () => { answers[1](stateTable('contingency', 'flows', [row('AFTER')])); });
            await act(async () => { answers[0](stateTable('n', 'flows', [row('BEFORE', BRANCH_ALONE)])); });
            expect(rowIds()).toEqual(['AFTER']);
        });

        it('is read again when it changes: another contingency, the action simulated again', async () => {
            const { rerender } = await renderReady({ target: on('contingency') });
            rerender(<Harness target={on('contingency')} contingency={['CONT', 'BIG']} />);
            await waitFor(() => expect(cell('state-table-subtitle')).toBe('N → N-2 (Contingency line + BIG)'));
            expect(getStateTable).toHaveBeenLastCalledWith(expect.objectContaining({ contingency: ['CONT', 'BIG'] }));
            expect(getStateTable).toHaveBeenCalledTimes(2);

            rerender(<Harness target={ACTION} />);
            await waitFor(() => expect(getStateTable).toHaveBeenCalledTimes(3));
            const details: ActionDetail = {
                description_unitaire: 'd', rho_before: [1.2], rho_after: [0.8], max_rho: 0.8, max_rho_line: 'BIG', is_rho_reduction: true,
            };
            rerender(<Harness target={ACTION} details={details} />);
            await waitFor(() => expect(getStateTable).toHaveBeenCalledTimes(4));
            // N does not depend on the contingency.
            rerender(<Harness target={on('n')} />);
            await waitFor(() => expect(getStateTable).toHaveBeenCalledTimes(5));
            rerender(<Harness target={on('n')} contingency={['BIG']} />);
            expect(getStateTable).toHaveBeenCalledTimes(5);
        });
    });

    it('moves by its title bar, not by its controls', async () => {
        await renderReady();
        const panel = screen.getByTestId('state-table-panel');
        const bar = screen.getByTestId('state-table-titlebar');
        const [x0, y0] = [parseFloat(panel.style.left), parseFloat(panel.style.top)];
        fireEvent.pointerDown(bar, { button: 0, clientX: x0 + 50, clientY: y0 + 10, pointerId: 1 });
        fireEvent.pointerMove(bar, { clientX: x0 + 10, clientY: y0 - 30, pointerId: 1 });
        fireEvent.pointerUp(bar, { pointerId: 1 });
        expect([parseFloat(panel.style.left), parseFloat(panel.style.top)]).toEqual([x0 - 40, Math.max(0, y0 - 40)]);
        fireEvent.pointerDown(screen.getByTestId('state-table-close'), { button: 0, clientX: 0, clientY: 0, pointerId: 2 });
        fireEvent.pointerMove(bar, { clientX: 400, clientY: 400, pointerId: 2 });
        expect(parseFloat(panel.style.left)).toBe(x0 - 40);
    });

    it('opens in a window of its own and comes back, without reading the table again', async () => {
        const popupDoc = document.implementation.createHTMLDocument('popup');
        const close = vi.fn();
        const popup = { document: popupDoc, closed: false, close, focus: vi.fn(), addEventListener: vi.fn() };
        const open = vi.spyOn(window, 'open').mockReturnValue(popup as unknown as Window);
        await renderReady({ target: on('n') });
        fireEvent.click(screen.getByTestId('state-table-window'));
        expect(open).toHaveBeenCalledWith('', 'costudy4grid_state_table', expect.any(String));
        expect(popupDoc.title).toBe('Co-Study4Grid — Network (N) — table');
        expect(popupDoc.querySelector('[data-testid="branch-table"]')).not.toBeNull();
        expect(screen.getByTestId('state-table-panel').style.display).toBe('none');
        const back = popupDoc.querySelector<HTMLButtonElement>('[data-testid="state-table-window"]')!;
        expect(back.textContent).toContain('Back into the app');
        // A bare document has no window for testing-library's events: a native click.
        act(() => back.click());
        await waitFor(() => expect(close).toHaveBeenCalled());
        expect(screen.getByTestId('state-table-panel').style.display).toBe('flex');
        expect(screen.getByTestId('branch-table')).toBeTruthy();
        expect(getStateTable).toHaveBeenCalledTimes(1);
        expect(logged('state_table_detached')).toEqual([{ state: 'n', view: 'flows', action_id: null, auto: false }]);
        expect(logged('state_table_attached')).toEqual([{ state: 'n', view: 'flows', action_id: null }]);
        open.mockRestore();
    });

    it('explains a missing simulated state and retries', async () => {
        getStateTable.mockRejectedValueOnce({ response: { status: 400, data: { detail: 'not found', code: 'ACTION_RESULT_UNAVAILABLE' } } });
        render(<Harness />);
        const error = await screen.findByTestId('state-table-error');
        expect(error.textContent).toMatch(/not in memory/);
        fireEvent.click(within(error).getByText('Retry'));
        await screen.findByTestId('branch-table');
        expect(getStateTable).toHaveBeenCalledTimes(2);
    });

    it('says why a table could not be read', async () => {
        getStateTable.mockRejectedValueOnce({ response: { status: 404, data: { detail: 'No study loaded', code: 'NOT_FOUND' } } });
        render(<Harness target={on('n')} />);
        expect((await screen.findByTestId('state-table-error')).textContent).toMatch(/could not be read: No study loaded/);
    });

    it('warns when the state\'s load flow did not converge', async () => {
        withFlows(FLOWS, { lf_converged: false, non_convergence: 'diverged' });
        const { rerender } = await renderReady();
        expect(cell('state-table-divergent')).toMatch(/did not converge after this action \(diverged\)/);
        rerender(<Harness target={on('contingency')} />);
        await waitFor(() => expect(cell('state-table-divergent')).toMatch(/after this contingency/));
    });

    it('closes from its ✕ and logs its opening and its closing', async () => {
        const onClose = vi.fn();
        const { rerender } = await renderReady({ onClose });
        expect(logged('state_table_opened')).toEqual([{ state: 'action', view: 'flows', action_id: 'act_1' }]);
        fireEvent.click(screen.getByTestId('state-table-close'));
        expect(onClose).toHaveBeenCalled();
        rerender(<Harness target={null} onClose={onClose} />);
        await waitFor(() => expect(logged('state_table_closed')).toEqual([{ state: 'action', view: 'flows', action_id: 'act_1' }]));
    });
});

describe('the flows of a state', () => {
    it('list the largest loading changes of an action first', async () => {
        await renderReady();
        expect(rowIds()).toEqual(['OPENED', 'BIG', 'DROP', 'XB', 'SMALL', 'CONT']);
        expect(count()).toBe('6 branches');
        expect(cell('branch-table-summary')).toBe('5 lines · 1 transformer');
    });

    it('list the most loaded branches of a contingency first, beside N', async () => {
        await renderReady({ target: on('contingency') });
        expect(rowIds()[0]).toBe('BIG');
        expect(headers()).toEqual(expect.arrayContaining(['N', 'N-1', 'Δ', 'Δ pt']));
    });

    it('show N alone, with no change to tell', async () => {
        withFlows([
            row('OUT', { ...BRANCH_ALONE, p_after: 0, loading_after: 0, status_after: 'open' }),
            row('HALF', { ...BRANCH_ALONE, loading_after: 1.5, status_after: 'half' }),
        ]);
        await renderReady({ target: on('n') });
        expect(headers()).toEqual(expect.arrayContaining(['Flow (MW)', 'Loading']));
        expect(headers()).not.toEqual(expect.arrayContaining(['Δ']));
        expect(screen.queryByTestId('branch-row-OUT-p_delta')).toBeNull();
        // Out in N already: nobody opened it.
        expect(cell('branch-row-OUT')).toContain('out');
        expect(cell('branch-row-OUT')).not.toContain('opened');
        expect(cell('branch-row-OUT-p_after')).toBe('—');
        expect(cell('branch-row-HALF')).toContain('open one end');
    });

    it('count the rows the filters keep, by kind', async () => {
        await renderReady();
        type('branch-table-filter-loading_delta', '10');
        expect(count()).toBe('3 of 6 branches');
        expect(screen.getByTestId('branch-table-count')).toHaveClass('is-filtered');
        expect(cell('branch-table-summary')).toBe('2 lines · 1 transformer');
    });

    it('show each figure: flows by direction, a reversal, signed changes, loadings by severity, the kind', async () => {
        await renderReady();
        expect(cell('branch-row-DROP-p_before')).toBe('←200.0');
        expect(cell('branch-row-DROP-p_after')).toBe('⇄→60.0');
        expect(cell('branch-row-DROP-p_delta')).toBe('−260.0');
        expect(cell('branch-row-BIG-loading_delta')).toBe('+24.0');
        const overloaded = within(screen.getByTestId('branch-row-BIG-loading_after')).getByText('104.0%');
        expect(overloaded.style.fontWeight).toBe('700');
        expect(cell('branch-row-OPENED-kind')).toBe('TR');
        expect(cell('branch-row-BIG-kind')).toBe('Line');
        expect(cell('branch-row-OPENED')).toContain('400/225');
        expect(cell('branch-row-OPENED')).toContain('opened');
        expect(cell('branch-row-CONT')).toContain('contingency');
    });

    it('show every kind of branch: a boundary line ends at the boundary, a 3-winding transformer\'s third leg rides on end 2', async () => {
        withFlows([
            row('BND', { kind: 'dangling', vl2: '', vl2_name: 'Boundary XES1', region2: null, country2: null, loading_after: null, loading_delta: null }),
            row('T3W', { kind: 'transformer3', kv2: 225, vl3: 'T3W_C', vl3_name: 'T3W C', kv3: 63 }),
            row('HV', { kind: 'hvdc', loading_before: null, loading_after: null, loading_delta: null }),
            row('PS', { kind: 'pst' }),
        ]);
        await renderReady();
        expect(cell('branch-table-summary')).toBe('1 phase shifter · 1 3-winding transformer · 1 boundary line · 1 HVDC line');
        expect(cell('branch-row-BND')).toContain('Boundary XES1');
        expect(cell('branch-row-T3W')).toContain('400/225/63');
        expect(cell('branch-row-T3W')).toContain('T3W B · T3W C');
        expect(cell('branch-row-HV-kind')).toBe('HVDC');
        expect(cell('branch-row-HV-loading_after')).toBe('—');
        pick('branch-table-filter-kind', 'HVDC line', 'Phase shifter');
        expect(rowIds().sort()).toEqual(['HV', 'PS']);
        fireEvent.click(screen.getByTestId('branch-table-reset'));
        type('branch-table-filter-vl2_name', 't3w c');
        expect(rowIds()).toEqual(['T3W']);
    });

    it('show the region and country columns the zoning gives, each with its filter', async () => {
        await renderReady();
        expect(screen.getAllByText('Region')).toHaveLength(2);
        expect(screen.getAllByText('Ctry')).toHaveLength(2);
        for (const key of ['region1', 'region2', 'country1', 'country2']) {
            expect(screen.getByTestId(`branch-table-filter-${key}`)).toBeTruthy();
        }
        expect(screen.getByTestId('branch-table-option-cross_border')).toBeTruthy();
    });

    it('put each column\'s filter right under its header', async () => {
        await renderReady();
        const filterRow = screen.getByTestId('branch-table-filters');
        const headerRows = screen.getByTestId('branch-table').querySelectorAll('thead tr');
        expect(headerRows[headerRows.length - 1]).toBe(filterRow);
        for (const key of ['name', 'kind', 'kv', 'vl1_name', 'region1', 'country2', 'p_delta', 'loading_delta']) {
            expect(within(filterRow).getByTestId(`branch-table-filter-${key}`)).toBeTruthy();
        }
        // One cell per column, in the columns' order.
        expect(filterRow.children).toHaveLength(screen.getByTestId('branch-table').querySelectorAll('col').length);
    });

    it('hide the zone columns and filters without zones', async () => {
        withFlows(FLOWS.map(r => ({ ...r, region1: null, region2: null, country1: null, country2: null })), { zone_mesh: null, countries: {} });
        await renderReady();
        expect(screen.queryByText('Region')).toBeNull();
        expect(screen.queryByText('Ctry')).toBeNull();
        expect(screen.queryByTestId('branch-table-filter-region1')).toBeNull();
        expect(screen.queryByTestId('branch-table-filter-country1')).toBeNull();
        expect(screen.queryByTestId('branch-table-option-cross_border')).toBeNull();
    });

    it('filter by voltage, cross-border and threshold, and reset', async () => {
        await renderReady();
        const kv = pick('branch-table-filter-kv', '225');
        expect(rowIds()).toEqual(['OPENED', 'DROP', 'XB']);
        fireEvent.click(within(screen.getByTestId('branch-table-filter-kv')).getByRole('checkbox', { checked: true }));
        fireEvent.keyDown(kv, { key: 'Escape' });
        expect(screen.queryByRole('listbox')).toBeNull();
        fireEvent.click(screen.getByTestId('branch-table-option-cross_border'));
        expect(rowIds()).toEqual(['XB']);
        fireEvent.click(screen.getByTestId('branch-table-option-cross_border'));

        type('branch-table-filter-loading_delta', '+10');
        expect(rowIds()).toEqual(['BIG']);
        type('branch-table-filter-p_delta', '500');
        expect(screen.getByText('No branch matches these filters.')).toBeTruthy();
        expect(count()).toBe('0 of 6 branches');
        expect(screen.getByText('2 filters on')).toBeTruthy();

        fireEvent.click(screen.getByTestId('branch-table-reset'));
        expect(rowIds()).toHaveLength(6);
    });

    it('mark an invalid threshold and filter nothing with it', async () => {
        await renderReady();
        type('branch-table-filter-loading_after', 'abc');
        expect(screen.getByTestId('branch-table-filter-loading_after').getAttribute('aria-invalid')).toBe('true');
        expect(rowIds()).toHaveLength(6);
    });

    it('filter a text column by its own values', async () => {
        await renderReady();
        type('branch-table-filter-vl2_name', 'drop_b');
        expect(rowIds()).toEqual(['DROP']);
        type('branch-table-filter-vl2_name', '');
        type('branch-table-filter-name', 'big name');
        expect(rowIds()).toEqual(['BIG']);
    });

    it('filter a zone column by its own end, or by either end', async () => {
        await renderReady();
        const button = pick('branch-table-filter-region2', 'Lyon');
        // End 2's picker lists end 2's own regions.
        expect(screen.getByRole('option', { name: /Marseille/ })).toBeTruthy();
        expect(rowIds()).toEqual(['OPENED', 'BIG', 'SMALL', 'CONT']);
        fireEvent.keyDown(button, { key: 'Escape' });
        expect(screen.queryByRole('option')).toBeNull();
        expect(within(screen.getByTestId('branch-table-filter-region2')).getByText('Lyon')).toBeTruthy();
        // Lyon at either end: DROP and XB, Lyon at end 1, join.
        fireEvent.click(screen.getByTestId('branch-table-option-either_end'));
        expect(rowIds()).toEqual(['OPENED', 'BIG', 'DROP', 'XB', 'SMALL', 'CONT']);
    });

    it('sort by a header — a figure largest first, then flipped — and log it', async () => {
        await renderReady();
        fireEvent.click(screen.getByTestId('branch-table-sort-p_delta'));
        expect(rowIds().slice(0, 3)).toEqual(['DROP', 'OPENED', 'BIG']);
        fireEvent.click(screen.getByTestId('branch-table-sort-p_delta'));
        // No flow change on either: the larger loading change breaks the tie.
        expect(rowIds().slice(0, 2)).toEqual(['XB', 'CONT']);
        fireEvent.click(screen.getByTestId('branch-table-sort-name'));
        expect(rowIds()[0]).toBe('BIG');
        const sorted = (column: string, direction: string) => ({ state: 'action', view: 'flows', action_id: 'act_1', column, direction });
        expect(logged('state_table_sorted')).toEqual([sorted('p_delta', 'desc'), sorted('p_delta', 'asc'), sorted('name', 'asc')]);
    });

    it('log the filters once the typing pauses', async () => {
        await renderReady();
        vi.useFakeTimers();
        type('branch-table-filter-name', 'd');
        type('branch-table-filter-name', 'dr');
        act(() => { vi.advanceTimersByTime(1000); });
        expect(logged('state_table_filtered')).toEqual([{
            state: 'action', view: 'flows', action_id: 'act_1', text: { name: 'dr' }, picks: {}, thresholds: {}, options: [],
        }]);
    });

    it('show the branch of a row clicked on the state\'s diagram, and stay open', async () => {
        const onLocate = vi.fn();
        const onClose = vi.fn();
        const { rerender } = await renderReady({ onLocate, onClose });
        fireEvent.click(screen.getByTestId('branch-row-BIG-kind'));
        expect(onLocate).toHaveBeenCalledWith(expect.objectContaining({ id: 'BIG', name: 'BIG name' }));
        rerender(<Harness marked={{ id: 'BIG', inSight: true }} onLocate={onLocate} onClose={onClose} />);
        expect(screen.getByTestId('branch-row-BIG')).toHaveClass('selected');
        // The name's button (the keyboard's way in) is the same click.
        fireEvent.click(screen.getByTestId('branch-row-DROP-name'));
        expect(onLocate).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'DROP' }));
        expect(onLocate).toHaveBeenCalledTimes(2);
        expect(onClose).not.toHaveBeenCalled();
        expect(screen.getByTestId('state-table-panel')).toBeTruthy();
    });

    it('open a substation\'s SLD from its name, not the row\'s zoom', async () => {
        const onLocate = vi.fn();
        const onOpenSld = vi.fn();
        withFlows([
            ...FLOWS,
            row('T3W', { kind: 'transformer3', vl3: 'T3W_C', vl3_name: 'T3W C', kv3: 63 }),
            row('BND', { kind: 'dangling', vl2: '', vl2_name: 'Boundary XES1' }),
        ]);
        await renderReady({ onLocate, onOpenSld });
        const vl = screen.getByTestId('branch-row-BIG-vl2');
        expect(vl.tagName).toBe('BUTTON');
        expect(vl.textContent).toBe('BIG B');
        expect(vl.getAttribute('title')).toMatch(/BIG_B\nClick: open its single-line diagram, after the action/);
        fireEvent.click(vl);
        expect(onOpenSld).toHaveBeenCalledWith('BIG_B');
        expect(onLocate).not.toHaveBeenCalled();
        fireEvent.click(screen.getByTestId('branch-row-T3W-vl3'));
        expect(onOpenSld).toHaveBeenLastCalledWith('T3W_C');
        // A boundary has no voltage level, so no SLD.
        expect(screen.queryByTestId('branch-row-BND-vl2')).toBeNull();
        expect(cell('branch-row-BND')).toContain('Boundary XES1');
    });

    it('export the rows shown as CSV', async () => {
        const createObjectURL = vi.fn(() => 'blob:x');
        Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
        const downloaded: string[] = [];
        const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { downloaded.push(this.download); });
        await renderReady();
        pick('branch-table-filter-kv', '225');
        fireEvent.click(screen.getByTestId('branch-table-export'));
        expect(downloaded).toEqual(['flows_after_act_1.csv']);
        expect(createObjectURL).toHaveBeenCalled();
        expect(logged('state_table_exported')).toEqual([{ state: 'action', view: 'flows', action_id: 'act_1', n_rows: 3 }]);
        click.mockRestore();
    });
});

describe('the injections of a state', () => {
    const renderInjections = async (props: HarnessProps = {}) => {
        const utils = await renderReady({ target: on('contingency'), ...props });
        await showView('injections', 'injection');
        return utils;
    };

    it('list what changed the most first, and sum up the production and the consumption', async () => {
        await renderInjections();
        expect(rowIds('injection')).toEqual(['LOST', 'CIVAUX', 'CITY', 'PUMP', 'DARK']);
        expect(count('injection')).toBe('5 injections');
        // What the unit pumps is a consumption, as on the Context map.
        expect(cell('injection-table-summary')).toBe('production 1,800 → 1,451 MW · consumption 800 MW');
    });

    it('show each figure: power, change, set point, limits, share, what became of it', async () => {
        await renderInjections();
        const figures = (id: string) => ['p_before', 'p_after', 'p_delta', 'target', 'p_min', 'p_max', 'p_share', 'status']
            .map(key => cell(`injection-row-${id}-${key}`));
        expect(figures('CIVAUX')).toEqual(['1500.0', '1450.5', '−49.5', '1450.0', '0.0', '1561.0', '92.9%', 'In service']);
        expect(figures('LOST')).toEqual(['300.0', '0.0', '−300.0', '100.0', '0.0', '200.0', '0.0%', 'Lost']);
        expect(figures('PUMP')).toEqual(['−200.0', '−200.0', '0.0', '−200.0', '−240.0', '240.0', '—', 'In service']);
        expect(figures('DARK')).toEqual(['0.0', '0.0', '0.0', '100.0', '—', '—', '—', 'Off voltage']);
        expect(cell('injection-row-CIVAUX-type')).toBe('Nuclear');
        expect(cell('injection-row-CITY-type')).toBe('Load');
        // The network does not give the type: the plants matched onto it do.
        expect(cell('injection-row-PUMP-type')).toBe('≈ Storage (pumping)');
        expect(screen.getByTestId('injection-row-PUMP-type').title).toMatch(/estimated/);
    });

    it('show one family at a time, or all', async () => {
        await renderInjections();
        const choice = within(screen.getByTestId('injection-table-choice'));
        expect(choice.getAllByRole('button').map(b => b.textContent)).toEqual(['All', 'Production', 'Consumption']);
        fireEvent.click(choice.getByText('Consumption'));
        expect(rowIds('injection')).toEqual(['CITY', 'DARK']);
        expect(cell('injection-table-summary')).toBe('consumption 600 MW');
        expect(count('injection')).toBe('2 of 5 injections');
        expect(choice.getByText('Consumption').getAttribute('aria-pressed')).toBe('true');
        fireEvent.click(choice.getByText('All'));
        expect(rowIds('injection')).toHaveLength(5);
    });

    it('filter by type, status and threshold', async () => {
        await renderInjections();
        fireEvent.keyDown(pick('injection-table-filter-type', 'Nuclear', 'Gas'), { key: 'Escape' });
        expect(rowIds('injection')).toEqual(['LOST', 'CIVAUX']);
        pick('injection-table-filter-status', 'Lost');
        expect(rowIds('injection')).toEqual(['LOST']);
        fireEvent.click(screen.getByTestId('injection-table-reset'));
        type('injection-table-filter-p_share', '90');
        expect(rowIds('injection')).toEqual(['CIVAUX']);
    });

    it('show the substation of a row clicked, and open its SLD from its name', async () => {
        const onLocate = vi.fn();
        const onOpenSld = vi.fn();
        await renderInjections({ onLocate, onOpenSld });
        fireEvent.click(screen.getByTestId('injection-row-CIVAUX'));
        expect(onLocate).toHaveBeenCalledWith(expect.objectContaining({ id: 'CIVAUX', name: 'Civaux 2', vl: 'CIVAUX_VL' }));
        fireEvent.click(screen.getByTestId('injection-row-CIVAUX-vl'));
        expect(onOpenSld).toHaveBeenCalledWith('CIVAUX_VL');
        expect(onLocate).toHaveBeenCalledTimes(1);
    });

    it('are those of the network file in the situation, the largest first — a set point where it carries no flow', async () => {
        getStateTable.mockImplementation(async request => ({
            ...answer(request),
            rows: INJECTIONS.map(r => ({ ...r, ...INJECTION_ALONE, at_set_point: r.id === 'CIVAUX' })),
        }) as StateTable);
        await renderReady({ target: on('context') }, 'injection');
        expect(headers()).toEqual(expect.arrayContaining(['Power (MW)', 'Set point', 'Pmin', 'Pmax', '% Pmax', 'Status']));
        expect(headers()).not.toEqual(expect.arrayContaining(['Δ']));
        expect(rowIds('injection').slice(0, 2)).toEqual(['CIVAUX', 'CITY']);
        const power = screen.getByTestId('injection-row-CIVAUX-p_after');
        expect(power.querySelector('em')).not.toBeNull();
        expect(power.title).toMatch(/set point, as the Context map counts it/);
        expect(screen.getByTestId('injection-row-CITY-p_after').querySelector('em')).toBeNull();
        // Disconnected in the file: nothing lost.
        expect(cell('injection-row-LOST-status')).toBe('Disconnected');
    });
});

describe('the consigned lines of the situation', () => {
    it('say what each could carry and what is left beside it, the largest first', async () => {
        await renderReady({ target: on('context') }, 'injection');
        await showView('consignations', 'consignation');
        expect(getStateTable).toHaveBeenLastCalledWith({ state: 'context', view: 'consignations', contingency: [], actionId: null });
        expect(rowIds('consignation')).toEqual(['AVOIN', 'BASTI']);
        expect(cell('consignation-table-summary')).toBe('1 at 400 kV · 1 at 225 kV · 1 with no circuit left');
        expect(cell('consignation-row-AVOIN-rating_mva')).toBe('2,300');
        expect(cell('consignation-row-AVOIN-limit_a')).toBe('3,320');
        expect(cell('consignation-row-AVOIN-circuits')).toBe('1 / 2');
        expect(cell('consignation-row-BASTI-rating_mva')).toBe('—');
        expect(cell('consignation-row-BASTI-circuits')).toBe('0 / 2');
        expect(screen.getByTestId('consignation-row-BASTI-circuits').title).toMatch(/No circuit left .* 225 kV: all 2 are out/);
        pick('consignation-table-filter-circuits', 'None left');
        expect(rowIds('consignation')).toEqual(['BASTI']);
    });

    it('are shown on the map from their row', async () => {
        const onLocate = vi.fn();
        await renderReady({ target: on('context'), onLocate }, 'injection');
        await showView('consignations', 'consignation');
        const line = screen.getByTestId('consignation-row-AVOIN');
        expect(line.title).toBe('Click the row: show it on the map');
        fireEvent.click(line);
        expect(onLocate).toHaveBeenCalledWith(expect.objectContaining({ id: 'AVOIN', name: 'AVOINL71DISTR' }));
    });

    it('say when there are none', async () => {
        getStateTable.mockImplementation(async request => ({ ...answer(request), rows: [] }) as StateTable);
        render(<Harness target={on('context')} />);
        await screen.findByTestId('injection-table-empty');
        fireEvent.click(screen.getByTestId('state-table-view-consignations'));
        expect((await screen.findByTestId('consignation-table-empty')).textContent)
            .toBe('No 400 / 225 kV line or transformer is consigned in this situation.');
    });
});
