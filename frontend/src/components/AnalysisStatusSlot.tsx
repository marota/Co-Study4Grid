// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study. 

import type { AssessmentProgress } from '../utils/suggestionMerge';
import { colors } from '../styles/tokens';

/** Why "Show prioritized actions" is locked while a first guess is required. */
const FIRST_GUESS_REQUIRED_HINT = 'Make a first guess to unlock the recommendations.';

/** Subtitle of the "Show prioritized actions" button. */
const foundLabel = (n: number): string =>
    n === 0 ? 'No prioritized action found' : `${n} prioritized action${n === 1 ? '' : 's'} found`;

const captionStyle: React.CSSProperties = {
    color: colors.textTertiary, fontStyle: 'italic', fontSize: '13px', margin: '6px 0 0 0', textAlign: 'center',
};

interface AnalysisStatusSlotProps {
    /** The analysis is running. Otherwise its suggestions await display. */
    analysisLoading: boolean;
    /** The actions assessed so far; `null` before the first one. */
    assessment?: AssessmentProgress | null;
    /** How many suggestions await display once the analysis is over. */
    nFound: number;
    /** A first guess is required and not made yet. */
    displayLocked: boolean;
    onDisplayPrioritizedActions: () => void;
    onCancelAnalysis?: () => void;
}

/**
 * What the feed says of an analysis under way, then of the suggestions that
 * await display. The suggestions can be displayed as soon as one is assessed;
 * the others join them, and the ranking settles with the last one.
 */
export default function AnalysisStatusSlot({
    analysisLoading, assessment, nFound, displayLocked, onDisplayPrioritizedActions, onCancelAnalysis,
}: AnalysisStatusSlotProps) {
    const canDisplay = analysisLoading ? !!assessment && !assessment.displayed && assessment.ready > 0 : true;
    return (
        <>
            {analysisLoading && (
                <button disabled style={{
                    width: '100%', padding: '10px 16px', marginBottom: canDisplay ? '6px' : 0,
                    background: colors.warningSoft, color: colors.warningText,
                    border: `1px solid ${colors.warningBorder}`, borderRadius: '8px',
                    cursor: 'not-allowed', fontSize: '14px', fontWeight: 700,
                    boxShadow: '0 2px 8px rgba(0,0,0,0.05)',
                }}>
                    ⚙️ Analyzing…{assessment ? ` ${assessment.done}/${assessment.total} actions assessed` : ''}
                </button>
            )}
            {canDisplay && (
                <button
                    data-testid="display-prioritized-actions"
                    onClick={onDisplayPrioritizedActions}
                    disabled={displayLocked}
                    title={displayLocked ? FIRST_GUESS_REQUIRED_HINT : undefined}
                    style={{
                        width: '100%', padding: '10px 16px',
                        background: displayLocked ? colors.disabled : colors.success,
                        color: colors.textOnBrand, border: 'none', borderRadius: '8px',
                        cursor: displayLocked ? 'not-allowed' : 'pointer', fontSize: '14px', fontWeight: 700,
                        boxShadow: displayLocked ? 'none' : '0 2px 8px rgba(39,174,96,0.3)', transition: 'transform 0.1s',
                    }}
                    onMouseEnter={(e) => { if (!displayLocked) (e.target as HTMLButtonElement).style.transform = 'scale(1.02)'; }}
                    onMouseLeave={(e) => (e.target as HTMLButtonElement).style.transform = 'scale(1)'}
                >
                    {displayLocked ? '🔒' : '📊'} Show prioritized actions
                </button>
            )}
            {canDisplay && displayLocked && (
                <p
                    data-testid="first-guess-required-hint"
                    style={{ color: colors.warningText, fontSize: '13px', fontWeight: 600, margin: '6px 0 0 0', textAlign: 'center' }}
                >
                    {FIRST_GUESS_REQUIRED_HINT}
                </p>
            )}
            {/* How many were found, as an informative subtitle: the feed does
                not list them all at once ("Show N more"). */}
            {!analysisLoading && (
                <p data-testid="prioritized-actions-found" style={captionStyle}>{foundLabel(nFound)}</p>
            )}
            {analysisLoading && assessment && assessment.ready > 0 && (
                <p data-testid="provisional-ranking" style={captionStyle}>
                    The ranking may still change until every action is assessed.
                </p>
            )}
            {analysisLoading && onCancelAnalysis && (
                <button
                    data-testid="cancel-analysis"
                    onClick={onCancelAnalysis}
                    style={{
                        width: '100%', marginTop: '6px', padding: '8px 16px',
                        background: 'transparent', color: colors.danger,
                        border: `1px solid ${colors.danger}`, borderRadius: '8px',
                        cursor: 'pointer', fontSize: '13px', fontWeight: 600,
                    }}
                >
                    ✕ Cancel
                </button>
            )}
        </>
    );
}
