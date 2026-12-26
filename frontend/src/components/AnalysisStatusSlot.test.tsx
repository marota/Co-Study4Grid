// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study. 

import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import AnalysisStatusSlot from './AnalysisStatusSlot';

const props = {
    analysisLoading: true, assessment: null, nFound: 0, displayLocked: false,
    onDisplayPrioritizedActions: vi.fn(), onCancelAnalysis: vi.fn(),
};
const progress = { done: 4, total: 15, ready: 4, displayed: false };

describe('AnalysisStatusSlot', () => {
    it('only says the analysis runs before the first action is assessed', () => {
        render(<AnalysisStatusSlot {...props} />);
        expect(screen.getByText('⚙️ Analyzing…')).toBeDisabled();
        expect(screen.queryByTestId('display-prioritized-actions')).toBeNull();
        expect(screen.getByTestId('cancel-analysis')).toBeInTheDocument();
    });

    it('offers the actions assessed so far, their ranking being provisional', () => {
        render(<AnalysisStatusSlot {...props} assessment={progress} />);
        expect(screen.getByText('⚙️ Analyzing… 4/15 actions assessed')).toBeInTheDocument();
        expect(screen.getByTestId('provisional-ranking')).toBeInTheDocument();
        fireEvent.click(screen.getByTestId('display-prioritized-actions'));
        expect(props.onDisplayPrioritizedActions).toHaveBeenCalledOnce();
    });

    it('keeps the progress and the cancellation once they are displayed', () => {
        render(<AnalysisStatusSlot {...props} assessment={{ ...progress, displayed: true }} />);
        expect(screen.queryByTestId('display-prioritized-actions')).toBeNull();
        expect(screen.getByTestId('provisional-ranking')).toBeInTheDocument();
        expect(screen.getByTestId('cancel-analysis')).toBeInTheDocument();
    });

    it('stays locked until the first guess, during the analysis too', () => {
        render(<AnalysisStatusSlot {...props} assessment={progress} displayLocked />);
        expect(screen.getByTestId('display-prioritized-actions')).toBeDisabled();
        expect(screen.getByTestId('first-guess-required-hint')).toBeInTheDocument();
    });

    it('says how many were found once the analysis is over', () => {
        render(<AnalysisStatusSlot {...props} analysisLoading={false} nFound={15} />);
        expect(screen.getByTestId('prioritized-actions-found')).toHaveTextContent('15 prioritized actions found');
        expect(screen.queryByTestId('cancel-analysis')).toBeNull();
    });
});
