// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActionDetail, TabId } from '../types';
import { useStateTable } from './useStateTable';

const details = (maxRho = 0.8): ActionDetail => ({
    description_unitaire: 'd', rho_before: [1.2], rho_after: [maxRho], max_rho: maxRho, max_rho_line: 'L', is_rho_reduction: true,
});

const spies = {
    onTabChange: vi.fn(), onActionSelect: vi.fn(), onAssetClick: vi.fn(), onLocateOnMap: vi.fn(), onInspect: vi.fn(),
    onVlOpen: vi.fn(),
};
type Args = Parameters<typeof useStateTable>[0];
const CONTINGENCY = ['CONT'];
const args = (over: Partial<Args> = {}): Args => ({
    actions: { act_a: details(), act_b: details() }, selectedActionId: null, contingency: CONTINGENCY,
    hasContextTab: true, hasContext: true, hasN: true,
    activeTab: 'n' as TabId, detachedTabs: {}, ...spies, ...over,
});
const setup = (over: Partial<Args> = {}) => renderHook((a: Args) => useStateTable(a), { initialProps: args(over) });

describe('useStateTable', () => {
    beforeEach(() => Object.values(spies).forEach(spy => spy.mockReset()));

    it('offers the table of each state that is there to read', () => {
        const { result, rerender } = setup();
        expect(result.current.tabs.available).toEqual({ context: true, n: true, contingency: true, action: false });
        rerender(args({ selectedActionId: 'act_a' }));
        expect(result.current.tabs.available.action).toBe(true);
        // An action selected before its simulation has no result yet.
        rerender(args({ selectedActionId: 'not_simulated', hasContext: false, hasN: false, contingency: [] }));
        expect(result.current.tabs.available).toEqual({ context: false, n: false, contingency: false, action: false });
    });

    describe('a tab\'s button', () => {
        it('opens its state and brings the tab into view, then closes it', () => {
            const { result, rerender } = setup();
            act(() => result.current.tabs.onToggle('contingency'));
            expect(result.current.target).toEqual({ state: 'contingency', actionId: null });
            expect(result.current.tabs.open).toBe('contingency');
            expect(spies.onTabChange).toHaveBeenCalledWith('contingency');
            rerender(args({ activeTab: 'contingency' }));
            act(() => result.current.tabs.onToggle('contingency'));
            expect(result.current.target).toBeNull();
            expect(spies.onTabChange).toHaveBeenCalledTimes(1);
        });

        it('leaves the tabs alone when its own is on view, or has a window of its own', () => {
            const { result } = setup({ detachedTabs: { contingency: {} } });
            act(() => result.current.tabs.onToggle('n'));
            act(() => result.current.tabs.onToggle('contingency'));
            expect(result.current.target?.state).toBe('contingency');
            expect(spies.onTabChange).not.toHaveBeenCalled();
        });

        it('opens the action on view from the Remedial action tab', () => {
            const { result } = setup({ selectedActionId: 'act_a', activeTab: 'action' });
            act(() => result.current.tabs.onToggle('action'));
            expect(result.current.target).toEqual({ state: 'action', actionId: 'act_a' });
            expect(result.current.details).toEqual(details());
            expect(spies.onActionSelect).not.toHaveBeenCalled();
        });

        it('stays the same function from one render to the next', () => {
            const { result, rerender } = setup();
            const { tabs: { onToggle }, openAction } = result.current;
            rerender(args({ activeTab: 'context' }));
            expect(result.current.tabs.onToggle).toBe(onToggle);
            expect(result.current.openAction).toBe(openAction);
        });
    });

    describe('an action card\'s button', () => {
        it('opens its action and views it — once: a card on view is not selected again, it would fold', () => {
            const { result, rerender } = setup();
            act(() => result.current.openAction('act_a'));
            expect(result.current.target).toEqual({ state: 'action', actionId: 'act_a' });
            expect(spies.onActionSelect).toHaveBeenCalledWith('act_a');
            // Viewing it opened its tab; the operator then went to another.
            expect(spies.onTabChange).not.toHaveBeenCalled();
            rerender(args({ selectedActionId: 'act_a', activeTab: 'contingency' }));
            act(() => result.current.openAction('act_a'));
            expect(result.current.target).toEqual({ state: 'action', actionId: 'act_a' });
            expect(spies.onActionSelect).toHaveBeenCalledTimes(1);
            expect(spies.onTabChange).toHaveBeenCalledWith('action');
        });

        it('follows the card on view, keeps the last one without any, and closes when its action leaves the feed', () => {
            const { result, rerender } = setup({ selectedActionId: 'act_a' });
            act(() => result.current.openAction('act_a'));
            rerender(args({ selectedActionId: 'act_b' }));
            expect(result.current.target?.actionId).toBe('act_b');
            rerender(args({ selectedActionId: null }));
            expect(result.current.target?.actionId).toBe('act_b');
            rerender(args({ actions: { act_a: details() } }));
            expect(result.current.target).toBeNull();
        });

        it('gives the action as last simulated: the table is read again', () => {
            const { result, rerender } = setup({ selectedActionId: 'act_a' });
            act(() => result.current.openAction('act_a'));
            const again = details(0.7);
            rerender(args({ selectedActionId: 'act_a', actions: { act_a: again } }));
            expect(result.current.details).toBe(again);
        });

        it('does not take another state\'s table over when a card comes on view', () => {
            const { result, rerender } = setup();
            act(() => result.current.tabs.onToggle('n'));
            rerender(args({ selectedActionId: 'act_a' }));
            expect(result.current.target).toEqual({ state: 'n', actionId: null });
        });
    });

    describe('the window\'s own switcher', () => {
        it('goes to another state and brings its tab into view, without ever closing', () => {
            const { result, rerender } = setup({ activeTab: 'contingency' });
            act(() => result.current.tabs.onToggle('contingency'));
            act(() => result.current.states.onSelect('n'));
            expect(result.current.target).toEqual({ state: 'n', actionId: null });
            expect(result.current.tabs.open).toBe('n');
            expect(spies.onTabChange.mock.calls).toEqual([['n']]);
            rerender(args({ activeTab: 'n' }));
            act(() => result.current.states.onSelect('context'));
            // The operator left the map; the state on view brings it back.
            act(() => result.current.states.onSelect('context'));
            expect(result.current.target?.state).toBe('context');
            expect(spies.onTabChange.mock.calls).toEqual([['n'], ['context'], ['context']]);
        });

        it('leaves out the Context a network has no map for, and tells what is not there to read', () => {
            const { result, rerender } = setup({ hasContext: false, contingency: [] });
            expect(result.current.states.shown).toEqual(['context', 'n', 'contingency', 'action']);
            expect(result.current.states.available).toEqual({ context: false, n: true, contingency: false, action: false });
            rerender(args({ hasContextTab: false, hasContext: false }));
            expect(result.current.states.shown).toEqual(['n', 'contingency', 'action']);
        });

        it('goes back to the action on view, else to the last one read, viewed again — while the feed has it', () => {
            const { result, rerender } = setup({ selectedActionId: 'act_a', activeTab: 'action' });
            act(() => result.current.openAction('act_a'));
            act(() => result.current.states.onSelect('n'));
            rerender(args({ selectedActionId: null }));
            // No card on view: the tab has no table of its own to offer.
            expect(result.current.tabs.available.action).toBe(false);
            expect(result.current.states.available.action).toBe(true);
            act(() => result.current.states.onSelect('action'));
            expect(result.current.target).toEqual({ state: 'action', actionId: 'act_a' });
            expect(spies.onActionSelect).toHaveBeenLastCalledWith('act_a');

            act(() => result.current.states.onSelect('n'));
            rerender(args({ selectedActionId: 'act_b' }));
            act(() => result.current.states.onSelect('action'));
            expect(result.current.target).toEqual({ state: 'action', actionId: 'act_b' });
            expect(spies.onActionSelect).toHaveBeenCalledTimes(1);
            expect(spies.onTabChange).toHaveBeenLastCalledWith('action');

            act(() => result.current.states.onSelect('n'));
            rerender(args({ actions: {} }));
            expect(result.current.states.available.action).toBe(false);
            act(() => result.current.states.onSelect('action'));
            expect(result.current.target?.state).toBe('n');
        });
    });

    it('closes when its state goes, or from its own ✕', () => {
        const { result, rerender } = setup();
        for (const [state, gone] of [['context', { hasContext: false }], ['n', { hasN: false }], ['contingency', { contingency: [] }]] as const) {
            rerender(args());
            act(() => result.current.tabs.onToggle(state));
            expect(result.current.target?.state).toBe(state);
            rerender(args(gone));
            expect(result.current.target).toBeNull();
        }
        rerender(args());
        act(() => result.current.tabs.onToggle('n'));
        act(() => result.current.onClose());
        expect(result.current.target).toBeNull();
    });

    describe('a row', () => {
        const branch = { id: 'LINE', name: 'Line' };
        const unit = { id: 'GEN', name: 'Unit', vl: 'GEN_VL' };

        it('shows its element on the state\'s diagram — an injection by its voltage level', () => {
            const { result } = setup({ selectedActionId: 'act_a' });
            act(() => result.current.tabs.onToggle('n'));
            act(() => result.current.onLocate(branch));
            expect(spies.onAssetClick).toHaveBeenLastCalledWith('', 'LINE', 'n');
            act(() => result.current.tabs.onToggle('contingency'));
            act(() => result.current.onLocate(unit));
            expect(spies.onAssetClick).toHaveBeenLastCalledWith('', 'GEN_VL', 'contingency');
            act(() => result.current.tabs.onToggle('action'));
            act(() => result.current.onLocate(branch));
            expect(spies.onAssetClick).toHaveBeenLastCalledWith('act_a', 'LINE', 'action');
            expect(spies.onLocateOnMap).not.toHaveBeenCalled();
            expect(spies.onInspect).not.toHaveBeenCalled();
        });

        it('shows it on the Context map, brought back into view, for the situation — then on the network state opened next', () => {
            const { result, rerender } = setup({ activeTab: 'context' });
            act(() => result.current.tabs.onToggle('context'));
            rerender(args({ activeTab: 'n' }));
            act(() => result.current.onLocate(unit));
            expect(spies.onTabChange).toHaveBeenCalledWith('context');
            expect(spies.onLocateOnMap).toHaveBeenCalledWith(unit);
            expect(spies.onInspect).toHaveBeenLastCalledWith('context', 'GEN_VL');
            act(() => result.current.onLocate(branch));
            expect(spies.onInspect).toHaveBeenLastCalledWith('context', 'LINE');
            expect(spies.onAssetClick).not.toHaveBeenCalled();
        });

        it('stays marked in every state, in sight as the switcher opens them', () => {
            const { result } = setup({ selectedActionId: 'act_a' });
            act(() => result.current.tabs.onToggle('contingency'));
            expect(result.current.marked).toBeNull();
            act(() => result.current.onLocate(branch));
            for (const state of ['n', 'action', 'context'] as const) {
                act(() => result.current.states.onSelect(state));
                expect(result.current.marked).toEqual({ id: 'LINE', inSight: true });
            }
            // From a card, an action's table opens on what the action does.
            act(() => result.current.openAction('act_b'));
            expect(result.current.marked).toEqual({ id: 'LINE', inSight: false });
            act(() => result.current.states.onSelect('n'));
            expect(result.current.marked).toEqual({ id: 'LINE', inSight: true });
        });

        it('is forgotten with the contingency, and as the window closes', () => {
            const { result, rerender } = setup();
            act(() => result.current.tabs.onToggle('n'));
            act(() => result.current.onLocate(branch));
            rerender(args({ contingency: ['LINE'] }));
            expect(result.current.target?.state).toBe('n');
            expect(result.current.marked).toBeNull();
            act(() => result.current.onLocate(branch));
            act(() => result.current.onClose());
            expect(result.current.marked).toBeNull();
        });

        it('opens a substation\'s SLD in its state — in N for the situation', () => {
            const { result } = setup({ selectedActionId: 'act_a' });
            for (const [state, tab] of [['context', 'n'], ['n', 'n'], ['contingency', 'contingency'], ['action', 'action']] as const) {
                act(() => result.current.tabs.onToggle(state));
                act(() => result.current.onOpenSld('VL'));
                expect(spies.onVlOpen).toHaveBeenLastCalledWith('act_a', 'VL', tab);
            }
        });
    });
});
