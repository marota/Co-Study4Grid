// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import type { TableStates } from '../hooks/useStateTable';
import { colors, radius, text } from '../styles/tokens';
import type { ActionDetail } from '../types';
import { apiErrorMessage, hasErrorCode } from '../utils/apiError';
import { NO_FILTERS, type TableFilters, type TableSort } from '../utils/dataTable';
import { interactionLogger } from '../utils/interactionLogger';
import {
    STATE_TIPS, STATE_VIEWS, VIEW_LABELS, contingencyName, csvFileName, stateLabel, viewOf,
    type LocatedRow, type MarkedElement, type StateTable, type TableState, type TableTarget, type TableView,
} from '../utils/stateTables';
import ActionName from './ActionName';
import ConsignationsTable from './ConsignationsTable';
import type { StateTableProps } from './DataTable';
import FloatingWindow, { WindowToggleButton, type FloatingShell } from './FloatingWindow';
import FlowsTable from './FlowsTable';
import { Glyph } from './Glyph';
import InjectionsTable from './InjectionsTable';
import StateSwitcher from './StateSwitcher';

interface StateTableWindowProps {
    /** The state whose tables are open; null: closed. */
    target: TableTarget | null;
    /** The states it goes to, from its title bar. */
    states: TableStates;
    /** The element whose row was clicked last, in whichever state. */
    marked: MarkedElement | null;
    /** The committed contingency (ids) — the N-1 state's. */
    contingency: readonly string[];
    /** The target action, as last simulated: read again when it changes. */
    details: ActionDetail | null;
    actionScores?: Record<string, object> | null;
    displayName: (id: string) => string;
    monitoringFactor: number;
    /** Another study: the filters start anew. */
    studyGeneration: number;
    onClose: () => void;
    onLocate: (row: LocatedRow) => void;
    onOpenSld: (voltageLevelId: string) => void;
}

/** What a view last read, and what it was asked for. */
interface Load {
    request: object;
    table: StateTable | null;
    error: { message: string; unavailable: boolean } | null;
}

/** What one opening holds — a closed window keeps no grid-sized table. */
interface Opening {
    /** The view the operator picked, or worked in — clicked a row, filtered, sorted; null: the state's first. */
    view: TableView | null;
    loads: Partial<Record<TableView, Load>>;
    sorts: Partial<Record<TableView, TableSort>>;
}

const TITLE_ID = 'state-table-title';
const CLOSED: Opening = { view: null, loads: {}, sorts: {} };
const NO_ELEMENTS: readonly string[] = [];

/** A filter change is logged once the operator pauses typing. */
const FILTER_LOG_DELAY_MS = 800;

const downloadCsv = (name: string, csv: string) => {
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
};

/** What a state's table reads, and what it is read beside. */
const subtitleOf = (state: TableState, contingency: readonly string[], displayName: (id: string) => string): string => {
    const n1 = `${contingencyName(contingency)}${contingency.length ? ` (${contingency.map(displayName).join(' + ')})` : ''}`;
    switch (state) {
        case 'context': return 'The situation as the network file gives it, before any load flow';
        case 'n': return 'The reference state, before any contingency';
        case 'contingency': return `N → ${n1}`;
        case 'action': return `${n1} → after the action`;
    }
};

const DIVERGED: Record<TableState, string> = {
    context: '', n: 'in N', contingency: 'after this contingency', action: 'after this action',
};

/**
 * The table window of the network states: one window for the Context, N,
 * Contingency and Remedial action tabs, opened by the ▤ of each tab — or an
 * action card's. Its title says which state it shows and goes to the others
 * (`StateSwitcher`). Its views are tabs: *Flows* and *Injections* of a state,
 * *Injections* and *Consigned lines* of the situation. It floats over the
 * diagrams (moved by its title bar, resized from its corner) or stands in a
 * window of its own; the operator closes it.
 *
 * Each view keeps its filters from one state to the next, and from one
 * opening to the next: going from N to N-1 to an action, the operator keeps
 * the same look at the grid — the view they work in where the state has it,
 * and the element last clicked marked.
 */
const StateTableWindow: React.FC<StateTableWindowProps> = ({
    target, states, marked, contingency, details, actionScores, displayName, monitoringFactor, studyGeneration, onClose, onLocate, onOpenSld,
}) => {
    const [opening, setOpening] = useState<Opening>(CLOSED);
    const [filters, setFilters] = useState<Partial<Record<TableView, TableFilters>>>({});
    const [study, setStudy] = useState(studyGeneration);
    const [attempt, setAttempt] = useState(0);
    if (!target && opening !== CLOSED) setOpening(CLOSED);
    if (study !== studyGeneration) {
        setStudy(studyGeneration);
        setFilters({});
    }

    const state = target?.state ?? null;
    const actionId = target?.actionId ?? null;
    const view = state && viewOf(state, opening.view);
    // What the views read: they do again when it changes — another state,
    // another contingency, the action simulated again, *Retry*.
    const elements = state === 'contingency' ? contingency : NO_ELEMENTS;
    const request = useMemo(
        () => state && { state, elements, actionId, details, attempt },
        [state, elements, actionId, details, attempt],
    );

    // The rows on screen stay, dimmed, until the next state's arrive.
    const load = view ? opening.loads[view] : undefined;
    const fresh = request != null && load?.request === request;
    const table = load?.table ?? null;
    useEffect(() => {
        if (!request || !view || fresh) return;
        let live = true;
        const land = (result: Pick<Load, 'table' | 'error'>) => {
            if (live) setOpening(o => ({ ...o, loads: { ...o.loads, [view]: { request, ...result } } }));
        };
        api.getStateTable({ state: request.state, view, contingency: request.elements, actionId: request.actionId })
            .then(read => land({ table: read, error: null }))
            .catch(err => land({
                table: null,
                error: { message: apiErrorMessage(err), unavailable: hasErrorCode(err, 'ACTION_RESULT_UNAVAILABLE') },
            }));
        return () => { live = false; };
    }, [request, view, fresh]);

    // Logged on real transitions — the window mounts closed.
    const loggedRef = useRef<{ state: TableState; view: TableView; actionId: string | null } | null>(null);
    useEffect(() => {
        const was = loggedRef.current;
        loggedRef.current = state && view ? { state, view, actionId } : null;
        if (!state || !view) {
            if (was) interactionLogger.record('state_table_closed', { state: was.state, view: was.view, action_id: was.actionId });
        } else if (!was) {
            interactionLogger.record('state_table_opened', { state, view, action_id: actionId });
        } else if (was.state !== state || was.actionId !== actionId) {
            interactionLogger.record('state_table_state_changed', { state, view, action_id: actionId });
        } else if (was.view !== view) {
            interactionLogger.record('state_table_view_changed', { state, view, action_id: actionId });
        }
    }, [state, view, actionId]);

    // A filter change is logged once the typing pauses, not per keystroke.
    const viewFilters = (view && filters[view]) ?? NO_FILTERS;
    const loggedFilters = useRef<Partial<Record<TableView, TableFilters>>>({});
    useEffect(() => { loggedFilters.current = {}; }, [studyGeneration]);
    useEffect(() => {
        if (!state || !view || viewFilters === (loggedFilters.current[view] ?? NO_FILTERS)) return;
        const timer = setTimeout(() => {
            loggedFilters.current[view] = viewFilters;
            interactionLogger.record('state_table_filtered', {
                state, view, action_id: actionId,
                text: viewFilters.text, picks: viewFilters.picks, thresholds: viewFilters.thresholds, options: viewFilters.options,
            });
        }, FILTER_LOG_DELAY_MS);
        return () => clearTimeout(timer);
    }, [viewFilters, state, view, actionId]);

    // The focus goes to the name filter when the window opens — not when it
    // changes state: the operator is clicking on the tabs or the cards.
    const contentRef = useRef<HTMLDivElement>(null);
    const focusPending = useRef(true);
    useEffect(() => {
        if (!state) focusPending.current = true;
        else if (table && focusPending.current) {
            focusPending.current = false;
            contentRef.current?.querySelector<HTMLInputElement>('[data-name-filter]')?.focus();
        }
    }, [state, table]);

    const content = (shell: FloatingShell) => {
        if (!state || !view) return null;
        const subtitle = subtitleOf(state, table?.state === state ? table.contingency : contingency, displayName);
        const keepView = () => setOpening(o => (o.view === view ? o : { ...o, view }));
        const shared: StateTableProps = {
            filters: viewFilters,
            onFiltersChange: next => {
                keepView();
                setFilters(f => ({ ...f, [view]: next }));
            },
            sort: opening.sorts[view] ?? null,
            onSortChange: next => {
                interactionLogger.record('state_table_sorted', { state, view, action_id: actionId, column: next.key, direction: next.dir });
                setOpening(o => ({ ...o, view, sorts: { ...o.sorts, [view]: next } }));
            },
            onExport: (csv, nRows) => {
                if (!table) return;
                downloadCsv(csvFileName(table), csv);
                interactionLogger.record('state_table_exported', { state, view, action_id: actionId, n_rows: nRows });
            },
            marked,
            onLocate: row => {
                keepView();
                onLocate(row);
            },
            onOpenSld,
            locateTip: STATE_TIPS[state].locate,
            sldTip: STATE_TIPS[state].sld,
            dimmed: !fresh,
            detached: shell.detached,
        };
        return (
            <div ref={contentRef} data-testid="state-table-content" style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', background: colors.surface, color: colors.textPrimary }}>
                {/* Title bar — the handle that moves the floating window. */}
                <div
                    data-testid="state-table-titlebar"
                    {...shell.dragHandleProps}
                    style={{
                        padding: '8px 12px 6px 16px', display: 'flex', alignItems: 'center',
                        gap: '12px', background: colors.surfaceRaised, ...shell.dragHandleProps.style,
                    }}
                >
                    <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <Glyph kind="ranked" size={16} />
                            <StateSwitcher states={states} state={state} contingency={contingency} titleId={TITLE_ID} />
                        </div>
                        <div style={{ display: 'flex', alignItems: 'baseline', flexWrap: 'wrap', gap: '0 10px', marginTop: '4px', fontSize: text.xs, color: colors.textTertiary }}>
                            {state === 'action' && actionId && (
                                <span style={{ fontWeight: 600, color: colors.textSecondary, fontSize: text.sm }}>
                                    <ActionName id={actionId} displayName={displayName} details={details} actionScores={actionScores} testId="state-table-action" />
                                </span>
                            )}
                            <span data-testid="state-table-subtitle">{subtitle}</span>
                        </div>
                    </div>
                    <WindowToggleButton shell={shell} testId="state-table-window" />
                    <button type="button" data-testid="state-table-close" onClick={onClose} aria-label="Close the table" title="Close the table"
                        style={{ border: 'none', background: 'none', fontSize: '22px', lineHeight: 1, cursor: 'pointer', color: colors.textTertiary }}>&times;</button>
                </div>

                <div role="tablist" aria-label="What the table lists" className="state-table__views" style={{ background: colors.surfaceRaised }}>
                    {STATE_VIEWS[state].map(v => (
                        <button key={v} type="button" role="tab" aria-selected={v === view} data-testid={`state-table-view-${v}`} title={VIEW_LABELS[v].tip}
                            className="state-table__view" onClick={() => setOpening(o => ({ ...o, view: v }))}>
                            {VIEW_LABELS[v].label}
                        </button>
                    ))}
                </div>

                {fresh && table?.lf_converged === false && (
                    <div data-testid="state-table-divergent" style={{ padding: '5px 16px', fontSize: text.xs, background: colors.warningSoft, color: colors.warningText, display: 'flex', gap: '6px', alignItems: 'center' }}>
                        <Glyph kind="warning" size={12} />
                        The load flow did not converge {DIVERGED[state]}{table.non_convergence ? ` (${table.non_convergence})` : ''}: its figures are not reliable.
                    </div>
                )}
                {!fresh && table && (
                    <div data-testid="state-table-updating" style={{ padding: '5px 16px', fontSize: text.xs, background: colors.infoSoft, color: colors.infoText }}>
                        Reading the state now on view…
                    </div>
                )}
                {!table && !load?.error && (
                    <div style={{ padding: '40px', textAlign: 'center', color: colors.textTertiary, fontStyle: 'italic' }}>Reading the table…</div>
                )}
                {load?.error && (
                    <div data-testid="state-table-error" style={{ padding: '32px', textAlign: 'center', color: colors.textSecondary, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px' }}>
                        <span>
                            {load.error.unavailable
                                ? 'The simulated state of this action is not in memory (a reloaded session?): open its card to simulate it again, then retry.'
                                : `The table could not be read: ${load.error.message}`}
                        </span>
                        <button type="button" onClick={() => {
                            setOpening(o => ({ ...o, loads: { ...o.loads, [view]: undefined } }));
                            setAttempt(a => a + 1);
                        }}
                            style={{ padding: '6px 16px', borderRadius: radius.sm, border: `1px solid ${colors.border}`, background: colors.surface, color: colors.textPrimary, cursor: 'pointer' }}>
                            Retry
                        </button>
                    </div>
                )}

                {/* Keyed by the state it reads: another one starts at the top,
                    or on the marked element. */}
                {table?.view === 'flows' && <FlowsTable key={table.state} data={table} monitoringFactor={monitoringFactor} {...shared} />}
                {table?.view === 'injections' && <InjectionsTable key={table.state} data={table} {...shared} />}
                {table?.view === 'consignations' && <ConsignationsTable key={table.state} data={table} {...shared} />}
            </div>
        );
    };

    // Mounted closed too, so it reopens where it was left.
    return (
        <FloatingWindow
            open={target != null}
            name="costudy4grid_state_table"
            title={state ? `${stateLabel(state, contingency)} — table` : 'Table'}
            testId="state-table-panel"
            labelledBy={TITLE_ID}
            onClose={onClose}
            onWindowChange={(detached, auto) => {
                if (detached) interactionLogger.record('state_table_detached', { state, view, action_id: actionId, auto });
                else interactionLogger.record('state_table_attached', { state, view, action_id: actionId });
            }}
        >
            {content}
        </FloatingWindow>
    );
};

export default StateTableWindow;
