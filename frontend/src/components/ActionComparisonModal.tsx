// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { colors, radius, text } from '../styles/tokens';
import { interactionLogger } from '../utils/interactionLogger';
import { useModalKeyboard } from '../hooks/useModalKeyboard';
import { severityFromMaxRho } from '../utils/actionTypes';
import { idTooltip } from '../utils/actionLabels';
import { overloadsTooltip } from '../utils/overloadsAfter';
import {
    DEFAULT_COMPARISON_SORT,
    sortComparisonRows,
    type ComparisonRow,
    type ComparisonSort,
    type ComparisonSortKey,
    type ComparisonStatus,
} from '../utils/actionComparison';
import ActionName from './ActionName';
import ResolvedConstraintsPill from './ResolvedConstraintsPill';
import { Glyph, type GlyphKind } from './Glyph';
import SuggestionRevealBar, { type SuggestionRevealBarProps } from './SuggestionRevealBar';

interface ActionComparisonModalProps {
    isOpen: boolean;
    onClose: () => void;
    /** The actions the feed lists (Selected, Suggested, Rejected). */
    rows: ComparisonRow[];
    monitoringFactor: number;
    /** The action whose diagram is open — its row is marked. */
    viewingActionId?: string | null;
    /** The analysis' score table: names an action by its score type. */
    actionScores?: Record<string, object> | null;
    displayName?: (id: string) => string;
    /** The card's star and cross: select an action, or reject it (a
     *  selected one then leaves the selection). */
    onActionFavorite: (actionId: string) => void;
    onActionReject: (actionId: string) => void;
    /** The feed's "Show N more / Show all" while its progressive reveal still
     *  hides suggestions: the ones revealed join the table. */
    reveal?: SuggestionRevealBarProps | null;
}

/** What the two column groups give — their header's tooltip. */
const TIPS = {
    overload: 'Of the lines the contingency overloads — those left out of the analysis too — the one still the most loaded after the action: its loading and its name; how many of them the action resolves (the others on hover)',
    resolved: 'How many of the lines the contingency overloads the action resolves (at or below the monitoring factor after it) — the others, before → after, on hover',
    left: 'How many lines are still overloaded after the action — their list on hover',
    max: 'The highest line loading in the network after the action: its loading and its line',
    halfOpen: 'Line open at one end — this loading is its capacitive charging current (reactive power), not active power flow',
    decision: 'Select or reject each action here, as with the star and the cross of its card',
};

type Decision = 'select' | 'reject';

/** A row's two decisions — the card rail's star and cross, pictograms only.
 *  The decision taken shows pressed (tinted, the star filled); the other one
 *  changes it. A suggestion has none. */
const DECISION: Record<Decision, {
    glyph: GlyphKind; status: ComparisonStatus; tint: string; bg: string; border: string;
}> = {
    select: { glyph: 'star', status: 'selected', tint: colors.warningStrong, bg: colors.warningSoft, border: colors.warningBorder },
    reject: { glyph: 'cross', status: 'rejected', tint: colors.danger, bg: colors.dangerSoft, border: colors.danger },
};

/** The button's tooltip and accessible name — it carries no text. */
const decisionTip = (decision: Decision, status: ComparisonStatus): string => {
    if (decision === 'select') return status === 'selected' ? 'Selected — the cross takes it out of the selection' : 'Select this action';
    if (status === 'rejected') return 'Rejected — the star brings it back';
    return status === 'selected' ? 'Remove from selected — it moves to the rejected actions' : 'Reject this action';
};

const pct = (rho: number) => `${(rho * 100).toFixed(1)}%`;

/**
 * The shared `.action-table` rule lets any cell break anywhere — for the long
 * ids of the Combine tables. Here the headers, loadings and line ids stay
 * whole: breaking anywhere makes a column's narrowest width one character, so
 * the table squeezed the short columns ("Loadin / g", "MANDAL71WAR / AN")
 * while the action names took the room. Names still wrap at their spaces.
 */
const WHOLE: React.CSSProperties = { overflowWrap: 'normal', wordBreak: 'normal' };

const pillStyle = (bg: string, fg: string): React.CSSProperties => ({
    display: 'inline-flex', alignItems: 'center', gap: '3px', whiteSpace: 'nowrap',
    fontSize: text.xs, fontWeight: 600, padding: '0 6px', borderRadius: radius.lg, background: bg, color: fg,
});

/**
 * The actions of the feed side by side: for each, the contingency's
 * overloaded line still the most loaded after it, and the most loaded line
 * of the network after it — sortable by either loading — and the place to
 * select or reject them with that overview in sight, and to reveal more of
 * the suggestions without going back to the feed.
 */
const ActionComparisonModal: React.FC<ActionComparisonModalProps> = ({
    isOpen,
    onClose,
    rows,
    monitoringFactor,
    viewingActionId = null,
    actionScores,
    displayName = (id: string) => id,
    onActionFavorite,
    onActionReject,
    reveal = null,
}) => {
    const [sort, setSort] = useState<ComparisonSort>(DEFAULT_COMPARISON_SORT);
    // A closed table forgets its sort: each opening starts on the max
    // loading, lowest first, whatever the last look sorted by.
    if (!isOpen && sort !== DEFAULT_COMPARISON_SORT) setSort(DEFAULT_COMPARISON_SORT);
    const sortedRows = useMemo(() => sortComparisonRows(rows, sort), [rows, sort]);

    // Logged on a real transition only — the modal mounts closed, and
    // StrictMode re-runs the effect.
    const wasOpenRef = useRef(false);
    useEffect(() => {
        const wasOpen = wasOpenRef.current;
        wasOpenRef.current = isOpen;
        if (isOpen && !wasOpen) interactionLogger.record('compare_modal_opened', { n_actions: rows.length });
        if (!isOpen && wasOpen) interactionLogger.record('compare_modal_closed');
    }, [isOpen, rows.length]);

    // Escape closes, focus stays in the modal and returns on close. Called
    // before the early return so the hook order stays stable.
    const { containerRef, dialogProps } = useModalKeyboard({ isOpen, onClose });

    if (!isOpen) return null;

    // A first click sorts ascending, a second one flips the direction.
    const sortBy = (key: ComparisonSortKey) => {
        const next: ComparisonSort = sort.key === key
            ? { key, dir: sort.dir === 'asc' ? 'desc' : 'asc' }
            : { key, dir: 'asc' };
        interactionLogger.record('compare_modal_sorted', { column: next.key, direction: next.dir });
        setSort(next);
    };

    const loadingBadge = (rho: number, testId: string, title?: string) => {
        const severity = severityFromMaxRho(rho, monitoringFactor);
        const [bg, fg] = severity === 'red'
            ? [colors.dangerSoft, colors.dangerText]
            : severity === 'orange' ? [colors.warningSoft, colors.warningText] : [colors.successSoft, colors.successStrong];
        return (
            <span data-testid={testId} className="metric-badge" title={title}
                style={{ background: bg, color: fg, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                {pct(rho)}
            </span>
        );
    };

    const sortHeader = (key: ComparisonSortKey) => {
        const active = sort.key === key;
        return (
            <th aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'} style={WHOLE}>
                <button
                    type="button"
                    data-testid={`compare-sort-${key}`}
                    onClick={() => sortBy(key)}
                    title={`Sort by this loading${active ? ` (${sort.dir === 'asc' ? 'lowest' : 'highest'} first)` : ''}`}
                    style={{
                        display: 'inline-flex', alignItems: 'center', gap: '4px', padding: 0, whiteSpace: 'nowrap',
                        background: 'none', border: 'none', font: 'inherit', color: 'inherit', cursor: 'pointer',
                    }}
                >
                    Loading
                    <span aria-hidden style={{ color: active ? colors.brand : colors.textTertiary, fontSize: '10px' }}>
                        {active ? (sort.dir === 'asc' ? '▲' : '▼') : '↕'}
                    </span>
                </button>
            </th>
        );
    };

    const groupHeader = (glyph: GlyphKind, label: string, tip: string, span = 2) => (
        <th colSpan={span} title={tip} style={{ ...WHOLE, textAlign: 'center', cursor: 'help' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                <Glyph kind={glyph} />{label}
            </span>
        </th>
    );

    const lineCell = (line: string | null, testId: string, halfOpenMvar?: number) => (
        <td data-testid={testId} title={line ? idTooltip(line, displayName) : undefined} style={{ ...WHOLE, fontSize: '12px' }}>
            {line ? displayName(line) : '—'}
            {halfOpenMvar != null && (
                <span title={TIPS.halfOpen} style={{ ...pillStyle(colors.surfaceMuted, colors.textSecondary), marginLeft: '6px', cursor: 'help' }}>
                    <Glyph kind="openEnd" size={11} />
                    {`open one end · ${halfOpenMvar.toFixed(1)} MVAr`}
                </span>
            )}
        </td>
    );

    // How many lines stay overloaded — the card's count pill, at 1 too; the
    // list on hover.
    const overloadsLeftCell = (id: string, left: ComparisonRow['overloadsLeft']) => {
        const tip = left.length ? overloadsTooltip(left, displayName) : 'No line overloaded after this action';
        return (
            <span data-testid={`compare-row-${id}-left`} title={tip} aria-label={tip} role="img"
                style={{
                    ...(left.length ? pillStyle(colors.dangerSoft, colors.dangerText) : pillStyle(colors.successSoft, colors.successText)),
                    cursor: 'help', fontVariantNumeric: 'tabular-nums',
                }}>
                <Glyph kind={left.length ? 'warning' : 'check'} size={11} />
                {left.length}
            </span>
        );
    };

    const decisionButton = (decision: Decision, id: string, status: ComparisonStatus) => {
        const d = DECISION[decision];
        const done = status === d.status;
        const tip = decisionTip(decision, status);
        return (
            <button
                type="button"
                data-testid={`compare-row-${id}-${decision}`}
                aria-pressed={done}
                aria-label={tip}
                disabled={done}
                title={tip}
                onClick={() => (decision === 'select' ? onActionFavorite : onActionReject)(id)}
                style={{
                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: '3px', lineHeight: 0,
                    borderRadius: radius.sm, border: `1px solid ${done ? d.border : colors.border}`,
                    background: done ? d.bg : colors.surface, color: d.tint,
                    cursor: done ? 'default' : 'pointer',
                }}
            >
                <Glyph kind={d.glyph} size={14} filled={done && decision === 'select'} />
            </button>
        );
    };

    return (
        <div
            data-testid="compare-modal"
            onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
            style={{
                position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, zIndex: 10000,
                backgroundColor: 'rgba(0,0,0,0.5)',
                display: 'flex', alignItems: 'flex-start', justifyContent: 'center',
            }}
        >
            <div
                ref={containerRef}
                {...dialogProps}
                aria-labelledby="compare-modal-title"
                style={{
                    background: colors.surface, borderRadius: '12px', width: 'min(1100px, 95vw)',
                    marginTop: '7.5vh', maxHeight: '85vh', display: 'flex', flexDirection: 'column',
                    boxShadow: '0 10px 25px rgba(0,0,0,0.25)', overflow: 'hidden', outline: 'none',
                }}
            >
                <div style={{ padding: '15px 24px', borderBottom: `1px solid ${colors.borderSubtle}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '16px', background: colors.surfaceRaised }}>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: '12px', flexWrap: 'wrap' }}>
                        <h2 id="compare-modal-title" style={{ margin: 0, fontSize: '1.25rem' }}>Compare Actions</h2>
                        <span style={{ fontSize: '12px', color: colors.textTertiary, fontStyle: 'italic' }}>
                            {rows.length} action{rows.length === 1 ? '' : 's'} — loading after each action
                        </span>
                    </div>
                    <button onClick={onClose} aria-label="Close" style={{ border: 'none', background: 'none', fontSize: '24px', cursor: 'pointer', color: colors.textTertiary }}>&times;</button>
                </div>

                <div data-testid="compare-modal-body" style={{ flex: 1, overflow: 'auto', padding: '0 24px 16px', minWidth: 0 }}>
                    <table className="action-table" data-testid="compare-table">
                        <thead style={{ position: 'sticky', top: 0, zIndex: 1 }}>
                            <tr>
                                <th rowSpan={2}>Action</th>
                                {groupHeader('after', 'Contingency overload', TIPS.overload, 3)}
                                {groupHeader('gauge', 'Max loading', TIPS.max)}
                                <th rowSpan={2} title={TIPS.left} style={{ ...WHOLE, textAlign: 'center', cursor: 'help' }}>
                                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                                        <Glyph kind="warning" />Overloads left
                                    </span>
                                </th>
                                <th rowSpan={2} title={TIPS.decision} style={{ ...WHOLE, textAlign: 'center', cursor: 'help' }}>Decision</th>
                            </tr>
                            <tr>
                                {sortHeader('overload')}
                                <th style={WHOLE}>Line</th>
                                <th title={TIPS.resolved} style={{ ...WHOLE, cursor: 'help' }}>Resolved</th>
                                {sortHeader('max')}
                                <th style={WHOLE}>Line</th>
                            </tr>
                        </thead>
                        <tbody>
                            {sortedRows.length === 0 ? (
                                <tr>
                                    <td colSpan={8} style={{ padding: '40px', textAlign: 'center', color: colors.textTertiary, fontStyle: 'italic' }}>
                                        No action to compare yet — simulate an action or show the suggestions first.
                                    </td>
                                </tr>
                            ) : sortedRows.map(({ id, details, status, overload, max, priors, overloadsLeft, isFault }) => (
                                <tr key={id} data-testid={`compare-row-${id}`} data-status={status}
                                    className={id === viewingActionId ? 'selected' : undefined}>
                                    <td style={{ fontSize: '12px', fontWeight: 600 }}>
                                        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '4px 8px' }}>
                                            <ActionName id={id} displayName={displayName} details={details}
                                                actionScores={actionScores} testId={`compare-row-${id}-name`} />
                                            {isFault && (
                                                <span
                                                    title={details.non_convergence ?? `${details.disconnected_mw?.toFixed(1) ?? '?'} MW disconnected`}
                                                    style={{ ...pillStyle(colors.danger, colors.textOnBrand), cursor: 'help' }}
                                                >
                                                    {details.non_convergence ? 'divergent' : 'islanded'}
                                                </span>
                                            )}
                                        </div>
                                    </td>
                                    <td>
                                        {overload
                                            ? loadingBadge(overload.rho, `compare-row-${id}-overload-rho`,
                                                overload.rhoBefore != null ? `${pct(overload.rhoBefore)} in N-1 → ${pct(overload.rho)} after the action` : undefined)
                                            : '—'}
                                    </td>
                                    {lineCell(overload?.line ?? null, `compare-row-${id}-overload-line`,
                                        overload ? details.half_open_overloads?.[overload.line] : undefined)}
                                    <td>
                                        {priors.total > 0
                                            ? <ResolvedConstraintsPill priors={priors} monitoringFactor={monitoringFactor}
                                                displayName={displayName} testId={`compare-row-${id}-resolved`} />
                                            : '—'}
                                    </td>
                                    <td>{max ? loadingBadge(max.rho, `compare-row-${id}-max-rho`) : '—'}</td>
                                    {lineCell(max?.line ?? null, `compare-row-${id}-max-line`)}
                                    <td style={{ textAlign: 'center' }}>{isFault ? '—' : overloadsLeftCell(id, overloadsLeft)}</td>
                                    <td>
                                        <div style={{ display: 'flex', justifyContent: 'center', gap: '6px' }}>
                                            {decisionButton('select', id, status)}
                                            {decisionButton('reject', id, status)}
                                        </div>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>

                <div style={{ padding: '12px 24px', borderTop: `1px solid ${colors.borderSubtle}`, display: 'flex', alignItems: 'center', gap: '16px', background: colors.surfaceRaised }}>
                    {/* The feed's own bar: the suggestions it reveals join the
                        table, sorted in, without going back to the feed. */}
                    {reveal && <SuggestionRevealBar {...reveal} testIdPrefix="compare-" style={{ margin: 0, gap: '6px 12px' }} />}
                    <button onClick={onClose} style={{ marginLeft: 'auto', padding: '8px 20px', background: colors.surface, border: `1px solid ${colors.border}`, borderRadius: '6px', cursor: 'pointer', fontWeight: 500, color: colors.textTertiary }}>Close</button>
                </div>
            </div>
        </div>
    );
};

export default ActionComparisonModal;
