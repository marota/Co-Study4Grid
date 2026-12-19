// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within, act } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import ActionComparisonModal from './ActionComparisonModal';
import NotificationHost from './NotificationHost';
import { notifications, notifyError } from '../utils/notifications';
import { buildComparisonRows, type ComparisonStatus } from '../utils/actionComparison';
import { interactionLogger } from '../utils/interactionLogger';
import type { ActionDetail } from '../types';

const NAMES: Record<string, string> = { L_A: 'Line A', L_B: 'Line B', L_X: 'Line X', L_Y: 'Line Y' };
const displayName = (id: string) => NAMES[id] ?? id;

const detail = (over: Partial<ActionDetail>): ActionDetail => ({
    description_unitaire: 'd',
    rho_before: [1.3, 1.1],
    rho_after: null,
    max_rho: null,
    max_rho_line: '',
    is_rho_reduction: true,
    ...over,
});

// The contingency overloads L_A and L_B.
const rows = buildComparisonRows([
    { id: 'disco_L_X', status: 'selected' as ComparisonStatus, details: detail({ rho_after: [0.82, 0.97], max_rho: 1.04, max_rho_line: 'L_X' }) },
    { id: 'disco_L_Y', status: 'suggested' as ComparisonStatus, details: detail({ rho_after: [0.88, 0.6], max_rho: 0.88, max_rho_line: 'L_A' }) },
    { id: 'disco_L_A', status: 'rejected' as ComparisonStatus, details: detail({ rho_after: [0.33, 0.7], max_rho: 0.91, max_rho_line: 'L_Y', half_open_overloads: { L_B: 12.34 } }) },
], ['L_A', 'L_B'], 0.95);

const renderModal = (over: Partial<React.ComponentProps<typeof ActionComparisonModal>> = {}) => {
    const onClose = vi.fn();
    const onActionFavorite = vi.fn();
    const onActionReject = vi.fn();
    const utils = render(
        <ActionComparisonModal isOpen onClose={onClose} rows={rows} monitoringFactor={0.95}
            displayName={displayName} onActionFavorite={onActionFavorite} onActionReject={onActionReject} {...over} />,
    );
    return { ...utils, onClose, onActionFavorite, onActionReject };
};

const rowIds = () => screen.getAllByTestId(/^compare-row-[^-]+$/).map(r => r.getAttribute('data-testid')!.replace('compare-row-', ''));

describe('ActionComparisonModal', () => {
    beforeEach(() => interactionLogger.clear());

    it('renders nothing while closed', () => {
        renderModal({ isOpen: false });
        expect(screen.queryByTestId('compare-modal')).not.toBeInTheDocument();
    });

    it('gives each action its name, the contingency overload still the most loaded and the max loading, with their lines', () => {
        renderModal();
        const table = screen.getByTestId('compare-table');
        for (const header of ['Action', 'Contingency overload', 'Max loading']) {
            expect(within(table).getByText(header)).toBeInTheDocument();
        }
        expect(within(table).getAllByText('Line', { selector: 'th' })).toHaveLength(2);

        expect(screen.getByTestId('compare-row-disco_L_X-name')).toHaveTextContent('Branch - Line X');
        expect(screen.getByTestId('compare-row-disco_L_X-overload-rho')).toHaveTextContent('97.0%');
        expect(screen.getByTestId('compare-row-disco_L_X-overload-line')).toHaveTextContent('Line B');
        expect(screen.getByTestId('compare-row-disco_L_X-max-rho')).toHaveTextContent('104.0%');
        expect(screen.getByTestId('compare-row-disco_L_X-max-line')).toHaveTextContent('Line X');
        // The raw id stays on hover.
        expect(screen.getByTestId('compare-row-disco_L_X-max-line')).toHaveAttribute('title', 'L_X');
    });

    it('recalls the N-1 loading of the overloaded line on hover', () => {
        renderModal();
        expect(screen.getByTestId('compare-row-disco_L_X-overload-rho'))
            .toHaveAttribute('title', '110.0% in N-1 → 97.0% after the action');
    });

    it('shows each decision taken as a pressed button — none on a suggestion — and marks the action on view', () => {
        renderModal({ viewingActionId: 'disco_L_Y' });
        expect(within(screen.getByTestId('compare-table')).getByText('Decision', { selector: 'th' })).toBeInTheDocument();
        const pressed = (id: string) => ['select', 'reject'].map(d => screen.getByTestId(`compare-row-${id}-${d}`).getAttribute('aria-pressed'));
        expect(pressed('disco_L_X')).toEqual(['true', 'false']);
        expect(pressed('disco_L_Y')).toEqual(['false', 'false']);
        expect(pressed('disco_L_A')).toEqual(['false', 'true']);
        expect(screen.getByTestId('compare-row-disco_L_Y')).toHaveClass('selected');
        expect(screen.getByTestId('compare-row-disco_L_X')).not.toHaveClass('selected');
    });

    it('draws each decision as the star or the cross alone, named by its tooltip — the star filled once selected', () => {
        renderModal();
        for (const id of ['disco_L_X', 'disco_L_Y', 'disco_L_A']) {
            for (const d of ['select', 'reject']) {
                const button = screen.getByTestId(`compare-row-${id}-${d}`);
                expect(button.textContent).toBe('');
                expect(button.querySelector('svg')).not.toBeNull();
                expect(button).toHaveAccessibleName(button.getAttribute('title')!);
            }
        }
        expect(screen.getByRole('button', { name: 'Selected — the cross takes it out of the selection' }))
            .toBe(screen.getByTestId('compare-row-disco_L_X-select'));
        expect(screen.getByRole('button', { name: 'Rejected — the star brings it back' }))
            .toBe(screen.getByTestId('compare-row-disco_L_A-reject'));
        expect(screen.getByTestId('compare-row-disco_L_X-select').querySelector('svg')).toHaveAttribute('fill', 'currentColor');
        expect(screen.getByTestId('compare-row-disco_L_Y-select').querySelector('svg')).toHaveAttribute('fill', 'none');
    });

    it('selects or rejects an action from its row, as the card\'s star and cross do', () => {
        const { onActionFavorite, onActionReject } = renderModal();
        fireEvent.click(screen.getByTestId('compare-row-disco_L_Y-select'));
        fireEvent.click(screen.getByTestId('compare-row-disco_L_Y-reject'));
        // A selected action rejected leaves the selection; a rejected one selected joins it.
        fireEvent.click(screen.getByTestId('compare-row-disco_L_X-reject'));
        fireEvent.click(screen.getByTestId('compare-row-disco_L_A-select'));
        expect(onActionFavorite.mock.calls).toEqual([['disco_L_Y'], ['disco_L_A']]);
        expect(onActionReject.mock.calls).toEqual([['disco_L_Y'], ['disco_L_X']]);
        expect(screen.getByTestId('compare-row-disco_L_X-reject'))
            .toHaveAttribute('title', 'Remove from selected — it moves to the rejected actions');
    });

    it('lets a refusal toast — Game Mode\'s action cap on a Select — show above its backdrop', () => {
        notifications.clear();
        render(<NotificationHost />);
        renderModal();
        act(() => { notifyError('Game Mode: at most 3 actions per study — un-star one to pick another.'); });
        const host = screen.getByTestId('notification-error').parentElement!;
        expect(Number(host.style.zIndex)).toBeGreaterThan(Number(screen.getByTestId('compare-modal').style.zIndex));
        act(() => notifications.clear());
    });

    it('leaves the decision taken inert: no second select, no second reject', () => {
        const { onActionFavorite, onActionReject } = renderModal();
        expect(screen.getByTestId('compare-row-disco_L_X-select')).toBeDisabled();
        expect(screen.getByTestId('compare-row-disco_L_A-reject')).toBeDisabled();
        fireEvent.click(screen.getByTestId('compare-row-disco_L_X-select'));
        fireEvent.click(screen.getByTestId('compare-row-disco_L_A-reject'));
        expect(onActionFavorite).not.toHaveBeenCalled();
        expect(onActionReject).not.toHaveBeenCalled();
    });

    it('notes a line left open at one end: its loading is charging current', () => {
        renderModal();
        expect(screen.getByTestId('compare-row-disco_L_A-overload-line')).toHaveTextContent('open one end · 12.3 MVAr');
        expect(screen.getByTestId('compare-row-disco_L_X-overload-line')).not.toHaveTextContent('open one end');
    });

    it('opens sorted by max loading, lowest first, and sorts by either loading column', () => {
        renderModal();
        expect(rowIds()).toEqual(['disco_L_Y', 'disco_L_A', 'disco_L_X']);

        fireEvent.click(screen.getByTestId('compare-sort-overload'));
        expect(rowIds()).toEqual(['disco_L_A', 'disco_L_Y', 'disco_L_X']);
        fireEvent.click(screen.getByTestId('compare-sort-overload'));
        expect(rowIds()).toEqual(['disco_L_X', 'disco_L_Y', 'disco_L_A']);
        expect(screen.getByTestId('compare-sort-overload').closest('th')).toHaveAttribute('aria-sort', 'descending');

        fireEvent.click(screen.getByTestId('compare-sort-max'));
        expect(rowIds()).toEqual(['disco_L_Y', 'disco_L_A', 'disco_L_X']);
        expect(screen.getByTestId('compare-sort-overload').closest('th')).toHaveAttribute('aria-sort', 'none');

        const sorted = interactionLogger.getLog().filter(e => e.type === 'compare_modal_sorted').map(e => e.details);
        expect(sorted).toEqual([
            { column: 'overload', direction: 'asc' },
            { column: 'overload', direction: 'desc' },
            { column: 'max', direction: 'asc' },
        ]);
    });

    it('starts each opening sorted by max loading, whatever the last look sorted by', () => {
        const props = { onClose: vi.fn(), rows, monitoringFactor: 0.95, displayName, onActionFavorite: vi.fn(), onActionReject: vi.fn() };
        const { rerender } = render(<ActionComparisonModal isOpen {...props} />);
        fireEvent.click(screen.getByTestId('compare-sort-overload'));
        fireEvent.click(screen.getByTestId('compare-sort-overload'));
        expect(rowIds()).toEqual(['disco_L_X', 'disco_L_Y', 'disco_L_A']);

        rerender(<ActionComparisonModal isOpen={false} {...props} />);
        rerender(<ActionComparisonModal isOpen {...props} />);
        expect(rowIds()).toEqual(['disco_L_Y', 'disco_L_A', 'disco_L_X']);
        expect(screen.getByTestId('compare-sort-max').closest('th')).toHaveAttribute('aria-sort', 'ascending');
        expect(screen.getByTestId('compare-sort-overload').closest('th')).toHaveAttribute('aria-sort', 'none');
    });

    it('offers the feed\'s Show N more / Show all in its footer while suggestions stay hidden', () => {
        const onShowMore = vi.fn();
        const onShowAll = vi.fn();
        renderModal({ reveal: { shown: 1, total: 8, step: 3, onShowMore, onShowAll } });
        const bar = screen.getByTestId('compare-suggestion-reveal-bar');
        expect(bar).toHaveTextContent('1 of 8 suggestions shown');
        // In the footer, beside Close — not scrolled away with the rows.
        expect(within(screen.getByTestId('compare-modal-body')).queryByTestId('compare-suggestion-reveal-bar')).not.toBeInTheDocument();
        expect(bar.parentElement).toContainElement(screen.getByText('Close'));
        fireEvent.click(screen.getByTestId('compare-show-more-suggestions'));
        expect(screen.getByTestId('compare-show-more-suggestions')).toHaveTextContent('Show 3 more');
        fireEvent.click(screen.getByTestId('compare-show-all-suggestions'));
        expect(onShowMore).toHaveBeenCalledTimes(1);
        expect(onShowAll).toHaveBeenCalledTimes(1);
    });

    it('offers no reveal once every suggestion is listed', () => {
        renderModal();
        expect(screen.queryByTestId('compare-suggestion-reveal-bar')).not.toBeInTheDocument();
        expect(screen.getByText('Close')).toBeInTheDocument();
    });

    it('keeps the headers, loadings and line ids whole — no break inside a word', () => {
        renderModal();
        // .action-table lets a cell break anywhere; that squeezed the short
        // columns to a few characters ("Loadin / g", "MANDAL71WAR / AN").
        for (const key of ['overload', 'max']) {
            const sort = screen.getByTestId(`compare-sort-${key}`);
            expect(sort).toHaveStyle({ whiteSpace: 'nowrap' });
            expect(sort.closest('th')).toHaveStyle({ overflowWrap: 'normal', wordBreak: 'normal' });
        }
        for (const cell of ['overload-line', 'max-line']) {
            expect(screen.getByTestId(`compare-row-disco_L_X-${cell}`)).toHaveStyle({ overflowWrap: 'normal', wordBreak: 'normal' });
        }
        expect(screen.getByTestId('compare-row-disco_L_X-max-rho')).toHaveStyle({ whiteSpace: 'nowrap' });
        for (const th of within(screen.getByTestId('compare-table')).getAllByText('Line', { selector: 'th' })) {
            expect(th).toHaveStyle({ overflowWrap: 'normal' });
        }
        expect(within(screen.getByTestId('compare-table')).getByText('Decision', { selector: 'th' })).toHaveStyle({ overflowWrap: 'normal' });
    });

    it('tells how many constraints each action resolves, the others before → after on hover', () => {
        renderModal();
        // disco_L_X: L_B still the most loaded (97 %, put forward), L_A resolved (82 %).
        const pill = screen.getByTestId('compare-row-disco_L_X-resolved');
        expect(pill).toHaveTextContent('1/2');
        expect(pill.getAttribute('title')!.split('\n')).toEqual([
            '1 of the 2 constraints before this action resolved by it (95.0% or below after it)',
            'Besides Line B, before (N-1) → after:',
            '130.0% → 82.0%  Line A — resolved',
        ]);
        expect(screen.getByTestId('compare-row-disco_L_Y-resolved')).toHaveTextContent('2/2');
        expect(screen.getByTitle(/^How many of the lines the contingency overloads the action resolves/)).toHaveTextContent('Resolved');
    });

    it('counts the lines still overloaded after each action, their list on hover', () => {
        renderModal();
        // disco_L_X leaves L_B (97 %) and its max line L_X (104 %) overloaded.
        const left = screen.getByTestId('compare-row-disco_L_X-left');
        expect(left).toHaveTextContent('2');
        expect(left.getAttribute('title')!.split('\n')[0]).toBe('2 lines still overloaded after this action:');
        const none = screen.getByTestId('compare-row-disco_L_Y-left');
        expect(none).toHaveTextContent('0');
        expect(none).toHaveAttribute('title', 'No line overloaded after this action');
        expect(screen.getByTitle(/^How many lines are still overloaded after the action/)).toHaveTextContent('Overloads left');
    });

    it('marks a fault and leaves its missing figures blank', () => {
        const faultRows = buildComparisonRows([
            { id: 'disco_L_X', status: 'suggested', details: detail({ rho_after: null, max_rho: null, non_convergence: 'diverged' }) },
        ], ['L_A', 'L_B'], 0.95);
        renderModal({ rows: faultRows });
        const row = screen.getByTestId('compare-row-disco_L_X');
        expect(within(row).getByText('divergent')).toHaveAttribute('title', 'diverged');
        expect(screen.getByTestId('compare-row-disco_L_X-overload-line')).toHaveTextContent('—');
        expect(screen.getByTestId('compare-row-disco_L_X-max-line')).toHaveTextContent('—');
    });

    it('says when there is nothing to compare', () => {
        renderModal({ rows: [] });
        expect(screen.getByText(/No action to compare yet/)).toBeInTheDocument();
    });

    it('closes on the ✕, the Close button, Escape and a click on the backdrop — not on a click inside', () => {
        const { onClose } = renderModal();
        fireEvent.click(screen.getByTestId('compare-table'));
        expect(onClose).not.toHaveBeenCalled();
        fireEvent.click(screen.getByLabelText('Close'));
        fireEvent.click(screen.getByText('Close'));
        fireEvent.keyDown(document, { key: 'Escape' });
        fireEvent.click(screen.getByTestId('compare-modal'));
        expect(onClose).toHaveBeenCalledTimes(4);
    });

    it('logs its opening (with the number of actions) and its closing on a real transition only', () => {
        const { rerender } = renderModal({ isOpen: false });
        expect(interactionLogger.getLog()).toEqual([]);
        const props = { onClose: vi.fn(), rows, monitoringFactor: 0.95, displayName, onActionFavorite: vi.fn(), onActionReject: vi.fn() };
        rerender(<ActionComparisonModal isOpen {...props} />);
        rerender(<ActionComparisonModal isOpen {...props} />);
        rerender(<ActionComparisonModal isOpen={false} {...props} />);
        expect(interactionLogger.getLog().map(e => [e.type, e.details])).toEqual([
            ['compare_modal_opened', { n_actions: 3 }],
            ['compare_modal_closed', {}],
        ]);
    });
});
