// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

import React from 'react';
import { colors, radius, text } from '../styles/tokens';
import { resolvedConstraintsTooltip, type PriorConstraints } from '../utils/loadingEvolution';
import { Glyph } from './Glyph';

interface ResolvedConstraintsPillProps {
    priors: PriorConstraints;
    monitoringFactor: number;
    displayName: (id: string) => string;
    testId: string;
}

/**
 * How many of the contingency's constraints the action resolves — `✓ 1/2` —
 * green when all, red when none; on hover, the loading before → after of
 * each constraint but the one put forward. Shared by the action card and the
 * Compare Actions table.
 */
const ResolvedConstraintsPill: React.FC<ResolvedConstraintsPillProps> = ({ priors, monitoringFactor, displayName, testId }) => {
    const tip = resolvedConstraintsTooltip(priors, displayName, monitoringFactor);
    const [bg, fg, border] = priors.resolved === priors.total
        ? [colors.successSoft, colors.successText, colors.success]
        : priors.resolved === 0
            ? [colors.dangerSoft, colors.dangerText, colors.danger]
            : [colors.warningSoft, colors.warningText, colors.warningStrong];
    return (
        <span
            data-testid={testId}
            title={tip}
            aria-label={tip}
            role="img"
            style={{
                display: 'inline-flex', alignItems: 'center', gap: '3px', cursor: 'help', whiteSpace: 'nowrap',
                fontSize: text.xs, fontWeight: 700, color: fg, background: bg,
                border: `1px solid ${border}`, borderRadius: radius.lg, padding: '0 6px',
                fontVariantNumeric: 'tabular-nums',
            }}
        >
            <Glyph kind="check" size={11} />
            {`${priors.resolved}/${priors.total}`}
        </span>
    );
};

export default ResolvedConstraintsPill;
