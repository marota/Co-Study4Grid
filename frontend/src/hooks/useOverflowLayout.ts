// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0

// Overflow-graph layout-toggle domain, extracted from useDiagrams (D4,
// 2026-07). useDiagrams composes it and re-exposes its members through
// the DiagramsState facade unchanged.
//
// Geo — the default — is the Overflow Analysis & Actions tab's map: the
// N-1 network diagram with the remedial actions pinned on it and the
// overflow graph drawn over it by the frontend (OverflowGeoView, from
// GET /api/overflow-graph); Hierarchical is the recommender's graph in its
// iframe, asked of the server the first time it is shown (useOverflowIframe).

import { useState, useCallback, type Dispatch, type SetStateAction } from 'react';
import { interactionLogger } from '../utils/interactionLogger';

export type OverflowLayoutMode = 'hierarchical' | 'geo';

/** Where the tab opens, and comes back to with each new contingency. */
export const DEFAULT_OVERFLOW_LAYOUT: OverflowLayoutMode = 'geo';

export interface OverflowLayoutState {
    overflowLayoutMode: OverflowLayoutMode;
    setOverflowLayoutMode: Dispatch<SetStateAction<OverflowLayoutMode>>;
    handleOverflowLayoutChange: (mode: OverflowLayoutMode) => void;
}

export function useOverflowLayout(): OverflowLayoutState {
    const [overflowLayoutMode, setOverflowLayoutMode] = useState<OverflowLayoutMode>(DEFAULT_OVERFLOW_LAYOUT);
    const handleOverflowLayoutChange = useCallback((mode: OverflowLayoutMode) => {
        interactionLogger.record('overflow_layout_mode_toggled', { to: mode });
        setOverflowLayoutMode(mode);
    }, []);

    return { overflowLayoutMode, setOverflowLayoutMode, handleOverflowLayoutChange };
}
