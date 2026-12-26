// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { TabId } from '../types';
import type { TableState } from '../utils/stateTables';
import VisualizationTabBar from './VisualizationTabBar';

type Props = Parameters<typeof VisualizationTabBar>[0];
const ALL: Record<TabId, boolean> = { context: true, n: true, contingency: true, overflow: true, action: true };

const props = (over: Partial<Props> = {}): Props => ({
    activeTab: 'n', onTabChange: vi.fn(), available: ALL, hideContext: false, contingencyTabLabel: 'Contingency (N-1)',
    selectedActionId: 'act_1', onCloseAction: vi.fn(), n1Attention: false, actionAttention: false,
    detachedTabs: {}, onDetachTab: vi.fn(), onReattachTab: vi.fn(), onFocusDetachedTab: vi.fn(), ...over,
});
const tables = (open: TableState | null = null, over: Partial<Record<TableState, boolean>> = {}) => ({
    available: { context: true, n: true, contingency: true, action: true, ...over }, open, onToggle: vi.fn(),
});

describe('the tabs\' Table buttons', () => {
    it('sit on every tab but Overflow Analysis & Actions, with the action card\'s pictogram', () => {
        render(<VisualizationTabBar {...props({ tables: tables() })} />);
        expect(screen.getAllByTestId(/^tab-table-/).map(b => b.getAttribute('data-testid')))
            .toEqual(['tab-table-context', 'tab-table-n', 'tab-table-contingency', 'tab-table-action']);
        expect(screen.getByTestId('tab-table-n').querySelector('svg')).not.toBeNull();
        expect(screen.getByRole('button', { name: /^Table — every production and consumption of the situation, and its consigned lines/ }))
            .toBe(screen.getByTestId('tab-table-context'));
    });

    it('open their own table without changing tab themselves', () => {
        const bar = tables();
        const onTabChange = vi.fn();
        render(<VisualizationTabBar {...props({ tables: bar, onTabChange })} />);
        fireEvent.click(screen.getByTestId('tab-table-contingency'));
        expect(bar.onToggle).toHaveBeenCalledWith('contingency');
        expect(onTabChange).not.toHaveBeenCalled();
    });

    it('tell the one open, and answer a double-click once', () => {
        const bar = tables('n');
        render(<VisualizationTabBar {...props({ tables: bar })} />);
        const button = screen.getByTestId('tab-table-n');
        expect(button.getAttribute('aria-pressed')).toBe('true');
        expect(button.title).toBe('Close the table');
        expect(screen.getByTestId('tab-table-context').getAttribute('aria-pressed')).toBe('false');
        fireEvent.click(button, { detail: 1 });
        fireEvent.click(button, { detail: 2 });
        expect(bar.onToggle).toHaveBeenCalledTimes(1);
    });

    it('are not there for a state with nothing to read, nor without tables', () => {
        const { rerender } = render(<VisualizationTabBar {...props({ tables: tables(null, { action: false }) })} />);
        expect(screen.queryByTestId('tab-table-action')).toBeNull();
        rerender(<VisualizationTabBar {...props({ tables: tables(), available: { ...ALL, contingency: false } })} />);
        expect(screen.queryByTestId('tab-table-contingency')).toBeNull();
        rerender(<VisualizationTabBar {...props()} />);
        expect(screen.queryAllByTestId(/^tab-table-/)).toEqual([]);
    });
});
