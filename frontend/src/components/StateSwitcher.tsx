// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

import React from 'react';
import type { TableStates } from '../hooks/useStateTable';
import { STATE_ACCENTS, stateLabel, type TableState } from '../utils/stateTables';

const TIPS: Record<TableState, { read: string; missing: string }> = {
    context: { read: 'The table of the situation, beside its map', missing: 'The situation is still being read' },
    n: { read: 'The table of N, beside its diagram', missing: 'The N diagram is still being drawn' },
    contingency: { read: 'The table after the contingency, beside its diagram', missing: 'Trigger a contingency to read its table' },
    action: { read: 'The table after the action, beside its diagram', missing: 'Select an action to read its table: its card, or its pin' },
};

interface StateSwitcherProps {
    states: TableStates;
    /** The state on view in the window. */
    state: TableState;
    contingency: readonly string[];
    /** The id the state on view carries: it names the window. */
    titleId: string;
}

/**
 * The table window's title: the state it shows, among those it goes to —
 * named as their tabs, the one on view raised over its tab's accent.
 * Pressing a state shows its table and brings its tab into view.
 */
const StateSwitcher: React.FC<StateSwitcherProps> = ({ states, state, contingency, titleId }) => (
    <div role="group" aria-label="State the table shows" className="state-table__states" data-testid="state-table-states">
        {states.shown.map(s => {
            const current = s === state;
            const available = states.available[s];
            return (
                <button
                    key={s}
                    id={current ? titleId : undefined}
                    type="button"
                    data-testid={`state-table-state-${s}`}
                    aria-pressed={current}
                    disabled={!available && !current}
                    title={available || current ? TIPS[s].read : TIPS[s].missing}
                    className="state-table__state"
                    style={current ? { borderBottomColor: STATE_ACCENTS[s] } : undefined}
                    onClick={() => states.onSelect(s)}
                >
                    {stateLabel(s, contingency)}
                </button>
            );
        })}
    </div>
);

export default StateSwitcher;
