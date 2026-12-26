// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study. 

import { describe, it, expect } from 'vitest';
import { mergeDisplayedSuggestions, settleDisplayedSuggestions, stampSuggestions } from './suggestionMerge';
import type { ActionDetail, AnalysisResult } from '../types';

const card = (maxRho: number, over: Partial<ActionDetail> = {}): ActionDetail => ({
    description_unitaire: 'Ouverture', rho_before: [1.2], rho_after: [maxRho],
    max_rho: maxRho, max_rho_line: 'L1', is_rho_reduction: true, ...over,
});
const resultOf = (actions: Record<string, ActionDetail>, over: Partial<AnalysisResult> = {}): AnalysisResult => ({
    pdf_path: null, pdf_url: null, actions, lines_overloaded: ['L1'], message: '', dc_fallback: false, ...over,
});
const NONE: ReadonlySet<string> = new Set();

/** "Show prioritized actions" pressed once the analysis is over. */
const atTheEnd = (before: Record<string, ActionDetail>, raw: Record<string, ActionDetail>) =>
    mergeDisplayedSuggestions(resultOf(before), resultOf(stampSuggestions(raw, before, 'expert')), NONE);

/** Pressed after the first card: the others join one by one, `meanwhile` happens, the result settles. */
const during = (
    before: Record<string, ActionDetail>, streamed: Record<string, ActionDetail>, raw: Record<string, ActionDetail>,
    meanwhile: (r: AnalysisResult) => AnalysisResult = r => r,
) => {
    const shown = stampSuggestions(streamed, before, 'expert');
    const live = meanwhile(mergeDisplayedSuggestions(resultOf(before), resultOf(shown), NONE));
    return settleDisplayedSuggestions(live, resultOf(stampSuggestions(raw, before, 'expert')), shown, before, NONE);
};

describe('suggestions displayed during the analysis', () => {
    const before = {
        mine: card(0.95, { is_manual: true, origin: 'user' }),
        kept: card(0.97, { is_manual: false, origin: 'random', estimated_max_rho: 0.5 }),
    };
    const raw = { a: card(0.9), kept: card(0.8), mine: card(0.7), cut: card(0.6) };

    it('end up exactly as when displayed once it is over', () => {
        const complete = { ...raw, cut: { ...raw.cut, origin: 'overflow_analysis', description_unitaire: 'Overflow analysis: Ouverture' } };
        const settled = during(before, raw, complete);
        expect(settled).toEqual(atTheEnd(before, complete));
        expect(settled.actions.cut.origin).toBe('overflow_analysis');
        expect(settled.actions.mine).toEqual(before.mine);
    });

    it('keep a star given meanwhile, on the complete card', () => {
        const settled = during({}, raw, { ...raw, cut: { ...raw.cut, description_unitaire: 'Complete' } }, r => ({
            ...r, actions: { ...r.actions, cut: { ...r.actions.cut, is_manual: true } },
        }));
        expect(settled.actions.cut).toMatchObject({ is_manual: true, description_unitaire: 'Complete' });
        expect(settled.actions.a.is_manual).toBe(false);
    });

    it('keep the values of a card re-simulated meanwhile, and an action added', () => {
        const settled = during({}, raw, raw, r => ({
            ...r, actions: {
                ...r.actions,
                a: card(0.42, { is_manual: false, origin: 'expert' }),
                added: card(0.3, { is_manual: true, origin: 'user' }),
            },
        }));
        expect(settled.actions.a.max_rho).toBe(0.42);
        expect(settled.actions.added.origin).toBe('user');
    });
});
