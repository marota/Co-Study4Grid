// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

import React, { useEffect, useRef, useState } from 'react';
import { foldText, type PickOption } from '../utils/dataTable';

interface ColumnPickerProps {
    /** Accessible name: what the column holds (`end 1 region`). */
    label: string;
    options: PickOption[];
    /** The values picked; [] = all. */
    value: string[];
    onChange: (next: string[]) => void;
    testId?: string;
}

/** Past this many values the menu offers a search. */
const SEARCH_FROM = 9;

/**
 * A column's value filter, sized for the filter row under a table header:
 * a compact button that reads `All`, the value picked or `N picked`, over a
 * menu of the column's values — a checkbox each, with its count — that
 * stays open while several are picked. Styled by the app's stylesheet
 * (`.column-picker*`) and its own document's listeners only, so it works
 * the same in a detached window.
 */
const ColumnPicker: React.FC<ColumnPickerProps> = ({ label, options, value, onChange, testId }) => {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const rootRef = useRef<HTMLDivElement>(null);
    const picked = options.filter(o => value.includes(o.value));
    const summary = value.length === 0
        ? 'All'
        : value.length === 1 ? (picked[0]?.label ?? value[0]) : `${value.length} picked`;
    const words = foldText(query).split(/\s+/).filter(Boolean);
    const shown = words.length ? options.filter(o => words.every(w => foldText(o.label).includes(w))) : options;

    // A click anywhere else in the picker's own document closes the menu.
    useEffect(() => {
        if (!open) return;
        const doc = rootRef.current?.ownerDocument;
        if (!doc) return;
        const outside = (e: MouseEvent) => {
            if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
        };
        doc.addEventListener('mousedown', outside);
        return () => doc.removeEventListener('mousedown', outside);
    }, [open]);

    const toggle = (v: string) => onChange(value.includes(v) ? value.filter(x => x !== v) : [...value, v]);

    return (
        <div
            ref={rootRef}
            className="column-picker"
            data-testid={testId}
            onKeyDown={e => { if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); } }}
        >
            <button
                type="button"
                className={`column-picker__button${value.length ? ' is-active' : ''}`}
                aria-haspopup="listbox"
                aria-expanded={open}
                aria-label={`Filter ${label}: ${summary}`}
                title={value.length > 1 ? picked.map(o => o.label).join(', ') : undefined}
                onClick={() => { setOpen(o => !o); setQuery(''); }}
            >
                <span className="column-picker__summary">{summary}</span>
                <span aria-hidden className="column-picker__arrow">▾</span>
            </button>
            {open && (
                <div className="column-picker__menu" role="listbox" aria-multiselectable aria-label={label}>
                    {options.length >= SEARCH_FROM && (
                        <input
                            type="search"
                            className="column-picker__search"
                            value={query}
                            onChange={e => setQuery(e.target.value)}
                            placeholder="Find…"
                            aria-label={`Find a ${label}`}
                            autoFocus
                        />
                    )}
                    {shown.length === 0 && <div className="column-picker__empty">No value</div>}
                    {shown.map(o => {
                        const checked = value.includes(o.value);
                        return (
                            <label key={o.value} role="option" aria-selected={checked} className="column-picker__option">
                                <input type="checkbox" checked={checked} onChange={() => toggle(o.value)} />
                                <span className="column-picker__label">{o.label}</span>
                                <span className="column-picker__count">{o.count.toLocaleString('en')}</span>
                            </label>
                        );
                    })}
                    {value.length > 0 && (
                        <button type="button" className="column-picker__clear" onClick={() => onChange([])}>
                            Show all
                        </button>
                    )}
                </div>
            )}
        </div>
    );
};

export default ColumnPicker;
