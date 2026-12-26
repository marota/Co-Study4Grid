// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

import { useLayoutEffect } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, act } from '@testing-library/react';
import MemoizedSvgContainer from '../components/MemoizedSvgContainer';
import { useDiagrams } from './useDiagrams';

const WHOLE = '0 0 1000 800';

vi.mock('../api', () => ({
    api: {
        getActionVariantDiagram: vi.fn(async (id: string) => ({ svg: `<svg id="${id}" viewBox="0 0 1000 800"></svg>`, metadata: null })),
        getActionVariantDiagramPatch: vi.fn().mockResolvedValue({ patchable: false, reason: 'no_base' }),
    },
}));

/**
 * What the browser would paint after each commit of the Remedial action tab:
 * a layout effect declared after the hook's own, the new diagram mounted.
 */
function renderActionTab() {
    const painted: string[] = [];
    const latest: { current?: ReturnType<typeof useDiagrams> } = {};
    function Tab() {
        const diagrams = useDiagrams([], [], [], {});
        const { actionDiagram, actionSvgContainerRef } = diagrams;
        useLayoutEffect(() => {
            latest.current = diagrams;
            const svg = actionSvgContainerRef.current?.querySelector('svg');
            if (svg) painted.push(`${svg.id} ${svg.getAttribute('viewBox')}`);
        });
        return <MemoizedSvgContainer svg={actionDiagram?.svg ?? ''} containerRef={actionSvgContainerRef} display="block" tabId="action" />;
    }
    render(<Tab />);
    return { painted, latest };
}

describe('useDiagrams — a new diagram is painted once, as framed', () => {
    it('shows the next action in the view the operator had, never whole first', async () => {
        const { painted, latest } = renderActionTab();
        const select = (id: string) => act(async () => {
            await latest.current!.handleActionSelect(id, null, '', 0, vi.fn(), vi.fn());
        });
        await select('act_1');
        expect(painted.at(-1)).toBe(`act_1 ${WHOLE}`);
        act(() => { latest.current!.actionPZ.setViewBox({ x: 10, y: 20, w: 50, h: 40 }); });

        painted.length = 0;
        await select('act_2');
        expect([...new Set(painted)]).toEqual(['act_2 10 20 50 40']);
    });
});
