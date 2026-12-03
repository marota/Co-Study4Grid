// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0

import React, { useState } from 'react';
import type { OverflowGraphLayer } from '../types';
import { colors, radius, space, text } from '../styles/tokens';

interface OverflowGeoLayersPanelProps {
    layers: readonly OverflowGraphLayer[];
    ticked: ReadonlySet<string>;
    onToggle: (layer: OverflowGraphLayer, visible: boolean) => void;
    onAll: (visible: boolean) => void;
    /** Reports under it are dimmed (MW); `maxReport` bounds the slider. */
    threshold: number;
    maxReport: number;
    onThreshold: (mw: number) => void;
    pinsEnabled?: boolean;
    /** Actions to pin (the analysis' suggestions are shown): else the toggle is greyed. */
    pinsAvailable?: boolean;
    onPinsToggle?: (enabled: boolean) => void;
    /** The pins' two filters, shared with the Remedial action overview and
     *  the hierarchical view's sidebar; inactive while the pins are off. */
    showUnsimulated?: boolean;
    onShowUnsimulated?: (enabled: boolean) => void;
    combinedOnly?: boolean;
    onCombinedOnly?: (enabled: boolean) => void;
    /** Lines of the graph the NAD does not draw (left out of the map). */
    unplaced: number;
}

/** A layer's chip, in the Geo view's colours (App.css `.nad-overflow-*`). */
const swatchStyle = (layer: OverflowGraphLayer): React.CSSProperties => {
    const base: React.CSSProperties = {
        display: 'inline-block', width: '14px', height: '10px', borderRadius: '2px', flex: 'none',
        border: `1px solid ${colors.border}`, background: colors.surface,
    };
    switch (layer.key) {
        case 'color:coral': return { ...base, background: 'var(--signal-delta-positive)' };
        case 'color:blue': return { ...base, background: 'var(--signal-delta-negative)' };
        case 'color:dimgray': return { ...base, background: 'var(--signal-delta-neutral)' };
        case 'semantic:is_overload': return { ...base, background: 'var(--signal-overflow-overload-line)', boxShadow: '0 0 0 2px var(--signal-overload)' };
        case 'semantic:is_monitored': return { ...base, boxShadow: 'inset 0 0 0 3px var(--signal-overflow-low-margin)' };
        case 'semantic:on_constrained_path': return { ...base, background: colors.textPrimary };
        case 'semantic:in_evacuation_antenna': return { ...base, background: 'var(--signal-overflow-antenna)' };
        case 'node:prod': return { ...base, borderRadius: '50%', width: '10px', border: '2px solid var(--signal-overflow-prod)' };
        case 'node:load': return { ...base, borderRadius: '50%', width: '10px', border: '2px solid var(--signal-overflow-load)' };
        case 'semantic:is_hub': return { ...base, width: '9px', height: '9px', transform: 'rotate(45deg)', border: `2px solid ${colors.textPrimary}` };
        default: return base;
    }
};

const sectionsOf = (layers: readonly OverflowGraphLayer[]) => {
    const order: string[] = [];
    const bySection = new Map<string, OverflowGraphLayer[]>();
    for (const layer of layers) {
        const section = layer.section ?? '';
        if (!bySection.has(section)) { bySection.set(section, []); order.push(section); }
        bySection.get(section)?.push(layer);
    }
    return order.map(section => ({ section, layers: bySection.get(section) ?? [] }));
};

const linkButton: React.CSSProperties = {
    background: 'none', border: 'none', padding: 0, cursor: 'pointer',
    color: colors.brand, fontSize: text.xs, textDecoration: 'underline',
};

/**
 * The Geo view's controls, floating over the map: the recommender viewer's
 * layers (same sections, labels and members as the hierarchical view's
 * sidebar), the report threshold, the action pins toggle and its
 * *Show unsimulated* / *Combined only* filters.
 */
export default function OverflowGeoLayersPanel({
    layers, ticked, onToggle, onAll, threshold, maxReport, onThreshold, pinsEnabled, pinsAvailable = true, onPinsToggle,
    showUnsimulated, onShowUnsimulated, combinedOnly, onCombinedOnly, unplaced,
}: OverflowGeoLayersPanelProps) {
    const [open, setOpen] = useState(true);
    const max = Math.max(1, Math.ceil(maxReport));
    const pinsOn = !!pinsEnabled && pinsAvailable;
    const pinFilter = (testId: string, label: string, title: string, checked: boolean | undefined, onChange: (enabled: boolean) => void) => (
        <label title={title} style={{
            display: 'flex', alignItems: 'center', gap: space[1], paddingLeft: space[4],
            cursor: pinsOn ? 'pointer' : 'default', opacity: pinsOn ? 1 : 0.5,
        }}>
            <input type="checkbox" checked={!!checked} disabled={!pinsOn} onChange={e => onChange(e.target.checked)} data-testid={testId} />
            <span>{label}</span>
        </label>
    );
    return (
        <div data-testid="overflow-geo-layers" style={{
            position: 'absolute', top: space[2], left: space[2], zIndex: 30, width: '240px',
            maxHeight: 'calc(100% - 16px)', overflowY: 'auto',
            background: colors.surface, color: colors.textPrimary, border: `1px solid ${colors.border}`,
            borderRadius: radius.md, boxShadow: '0 2px 8px rgba(0,0,0,0.15)', fontSize: text.xs,
        }}>
            <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} style={{
                width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                padding: `${space[1]} ${space[2]}`, border: 'none', background: 'none', cursor: 'pointer',
                color: colors.textPrimary, fontWeight: 700, fontSize: text.xs, textTransform: 'uppercase',
            }}>
                <span>Overflow layers</span><span aria-hidden>{open ? '▾' : '▸'}</span>
            </button>
            {open && (
                <div style={{ padding: `0 ${space[2]} ${space[2]}` }}>
                    <div style={{ display: 'flex', gap: space[2], marginBottom: space[1] }}>
                        <button type="button" style={linkButton} onClick={() => onAll(true)}>Select all</button>
                        <button type="button" style={linkButton} onClick={() => onAll(false)}>Unselect all</button>
                    </div>
                    {sectionsOf(layers).map(({ section, layers: members }) => (
                        <div key={section} style={{ marginBottom: space[1] }}>
                            {section && (
                                <div style={{ color: colors.textSecondary, fontWeight: 600, margin: `${space[1]} 0 2px` }}>{section}</div>
                            )}
                            {members.map(layer => (
                                <label key={layer.key} style={{ display: 'flex', alignItems: 'center', gap: space[1], cursor: 'pointer', padding: '1px 0' }}>
                                    <input
                                        type="checkbox"
                                        checked={ticked.has(layer.key)}
                                        onChange={e => onToggle(layer, e.target.checked)}
                                        data-layer={layer.key}
                                    />
                                    <span style={swatchStyle(layer)} />
                                    <span style={{ flex: 1 }}>{layer.label}</span>
                                    <span style={{ color: colors.textTertiary }}>{layer.nodes.length + layer.edges.length}</span>
                                </label>
                            ))}
                        </div>
                    ))}
                    <div style={{ borderTop: `1px solid ${colors.borderSubtle}`, marginTop: space[1], paddingTop: space[1] }}>
                        <div title="Dim the lines whose report is under this value (overloads stay)">Dim reports under</div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: space[1] }}>
                            <input
                                type="range" min={0} max={max} step={max > 200 ? 5 : 1} value={threshold}
                                onChange={e => onThreshold(Number(e.target.value))}
                                aria-label="Dim reports under (MW)" style={{ flex: 1 }}
                            />
                            <span style={{ minWidth: '48px', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{threshold} MW</span>
                        </div>
                    </div>
                    {onPinsToggle && (
                        <label
                            title={pinsAvailable ? 'The actions on the map, as on the Remedial action overview' : 'No action to pin yet — show the analysis suggestions first'}
                            style={{ display: 'flex', alignItems: 'center', gap: space[1], cursor: pinsAvailable ? 'pointer' : 'default', marginTop: space[1], opacity: pinsAvailable ? 1 : 0.5 }}
                        >
                            <input type="checkbox" checked={!!pinsEnabled} disabled={!pinsAvailable} onChange={e => onPinsToggle(e.target.checked)} data-testid="overflow-geo-pins-toggle" />
                            <span>📌 Action pins</span>
                        </label>
                    )}
                    {onPinsToggle && onShowUnsimulated && pinFilter(
                        'overflow-geo-show-unsimulated', 'Show unsimulated',
                        'Show scored-but-not-yet-simulated actions as dimmed pins. Double-click a dimmed pin to run its simulation.',
                        showUnsimulated, onShowUnsimulated,
                    )}
                    {onPinsToggle && onCombinedOnly && pinFilter(
                        'overflow-geo-combined-only', 'Combined only',
                        'Show only pins related to combined actions (computed pairs). Constituents stay on the map dimmed for context.',
                        combinedOnly, onCombinedOnly,
                    )}
                    {unplaced > 0 && (
                        <div style={{ marginTop: space[1], color: colors.textTertiary, fontStyle: 'italic' }}>
                            {unplaced} line{unplaced > 1 ? 's' : ''} of the graph not on this network diagram.
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
