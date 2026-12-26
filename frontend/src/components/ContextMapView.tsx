// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
    ContextCapacitySource, ContextFiliere, ContextMapData, ContextMapElement, ContextMapHighlight, ContextMapSites,
    ContextVoltage, ViewBox,
} from '../types';
import type { ContextMapState } from '../hooks/useContextMap';
import { colors, contextFiliereColors, contextMapPalette as P, radius, space, text } from '../styles/tokens';
import {
    FILIERE_LABELS, drawnUnits, formatMw, frameView, highlightBox, productionMix, renderScale, siteLoad, soloFiliere,
    toggleFiliere, unitFilieres,
} from '../utils/contextMapGeometry';
import { getDiagramOccluder, visibleBand } from '../utils/diagramOcclusion';
import ContextMapLayers, { type ContextHover } from './ContextMapLayers';
import { interactionLogger } from '../utils/interactionLogger';
import { useClickOrDoubleClick } from '../hooks/useClickOrDoubleClick';
import ZoomControls from './ZoomControls';

const FILIERES = Object.keys(contextFiliereColors) as ContextFiliere[];
/** How the operator changed the legend's filter on the units, as the interaction log names it. */
type FilterGesture = 'toggle' | 'solo' | 'select_all' | 'unselect_all' | 'min_load';
/** The slider's step, in % of load. */
const MIN_LOAD_STEP = 5;
/** A drag of the slider is logged once, this long after its last move. */
const MIN_LOAD_LOG_SETTLE_MS = 400;
const MESH_LABELS = { region: 'RTE regions', country: 'Countries' } as const;
/** How a production site's capacity was identified, as the hover card says it. */
const CAPACITY_SOURCES: Record<ContextCapacitySource, string> = {
    pmax: 'Capacity: sum of its units\u2019 Pmax',
    database: 'Capacity: installed, from the plant database (the network gives none)',
    output: 'Pmax not given for some units: capacity is at least what they produce now',
};
/** Units a site's hover card lists (a farm of dozens would fill the screen). */
const SITE_UNITS_LISTED = 6;

/** What the map shows: RTE regions, countries — or one country alone. */
const meshLabel = (data: ContextMapData): string =>
    (data.mesh === 'country' && data.home && data.zones.find(z => z.id === data.home)?.label)
    || MESH_LABELS[data.mesh];
const ZOOM_MIN = 0.05;
const ZOOM_MAX = 3;
/** One click of the zoom buttons. */
const ZOOM_STEP = 1.4;
const WHEEL_SENSITIVITY = 0.0015;
/** A wheel burst is logged once, this long after its last notch. */
const WHEEL_LOG_SETTLE_MS = 400;

const roundUnit = (v: number) => Math.round(v * 100) / 100;
const TOOLTIP_WIDTH = 240;
const SUMMARY_WIDTH = 250;
/** Zoom-to-incident frame: at least this share of the full view, padded. */
const FOCUS_MIN_SHARE = 0.18;
const FOCUS_PAD = 1.4;
const TOOLTIP_OFFSET = 14;
const INFO_POPOVER_WIDTH = 280;
const INFO_MARGIN = 8;
/** Grace period for the pointer to travel from the `i` bubble into its popover (links). */
const INFO_HIDE_DELAY_MS = 180;

interface ContextMapViewProps {
    state: ContextMapState;
}

/** A floating card in the map's chrome (theme tokens: it flips with dark mode). */
const panel: React.CSSProperties = {
    background: colors.surface, color: colors.textPrimary,
    border: `1px solid ${colors.border}`, borderRadius: radius.lg, padding: `${space[2]} ${space[3]}`,
    boxShadow: '0 2px 8px rgba(0,0,0,0.25)', fontSize: text.sm, lineHeight: 1.45,
};
const card: React.CSSProperties = { ...panel, position: 'absolute', zIndex: 20 };

/** A legend chip: a filled square, a ring, or — `hollow` — a square drawn in outline only (a hidden type). */
const Swatch: React.FC<{ color: string; ring?: boolean; dashed?: boolean; hollow?: boolean }> = ({ color, ring, dashed, hollow }) => (
    <span aria-hidden style={{
        display: 'inline-block', width: 10, height: 10, marginRight: 6, verticalAlign: 'middle',
        borderRadius: ring ? '50%' : 2,
        background: ring || hollow ? 'transparent' : color,
        border: ring || hollow ? `2px ${dashed ? 'dashed' : 'solid'} ${color}` : 'none',
        // A hollow chip keeps the filled one's size: the rows do not shift when a type is hidden.
        boxSizing: hollow ? 'border-box' : undefined,
    }} />
);

/** Map a client point to the SVG user space (xMidYMid meet viewBox). */
const clientToUser = (svg: SVGSVGElement, vb: ViewBox, clientX: number, clientY: number) => {
    const rect = svg.getBoundingClientRect();
    const a = Math.min(rect.width / vb.w, rect.height / vb.h) || 1;
    const offX = (rect.width - a * vb.w) / 2;
    const offY = (rect.height - a * vb.h) / 2;
    return { x: vb.x + (clientX - rect.left - offX) / a, y: vb.y + (clientY - rect.top - offY) / a, a };
};

/** Loading as an operator reads it: a whole percentage of the limit. */
const pct = (rho: number) => `${Math.round(rho * 100)} %`;

const HoverCard: React.FC<{ hover: ContextHover; monitoringFactor?: number }> = ({ hover, monitoringFactor }) => {
    if (hover.kind === 'plant') {
        const { plant, units } = hover;
        return (
            <>
                <div style={{ fontWeight: 700 }}>{plant.name} — nuclear</div>
                <div>{plant.running} of {plant.units} unit{plant.units > 1 ? 's' : ''} running</div>
                <div>
                    {plant.matched ? 'Estimated output' : 'Output'}: <b>{formatMw(plant.production)}</b>
                    {plant.capacity > 0 && ` of ${formatMw(plant.capacity)} · ${pct(siteLoad(plant))}`}
                </div>
                {units.map(u => (
                    <div key={u.id} style={{
                        display: 'flex', justifyContent: 'space-between', gap: 6, paddingLeft: 8, fontSize: text.xs,
                        color: u.running ? colors.textPrimary : colors.textTertiary,
                    }}>
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{u.name ?? u.id}</span>
                        <span style={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                            {u.running ? `${formatMw(u.p)}${u.pmax ? ` · ${Math.round(u.level * 100)} %` : ''}` : 'stopped'}
                        </span>
                    </div>
                ))}
            </>
        );
    }
    if (hover.kind === 'site') {
        const { site, units } = hover;
        // Pmax missing for a unit: the capacity is only a floor, so the load is a ceiling.
        const floor = site.capacity_source === 'output';
        // A lone unit (or a database estimate, which has no unit of its own) would only repeat the site.
        const shown = units.length > 1 ? units.slice(0, SITE_UNITS_LISTED) : [];
        return (
            <>
                <div style={{ fontWeight: 700 }}>
                    <Swatch color={contextFiliereColors[site.filiere]} ring />{site.name} — {FILIERE_LABELS[site.filiere].toLowerCase()}
                </div>
                <div>{site.running} of {site.units} unit{site.units > 1 ? 's' : ''} running</div>
                <div>
                    {site.matched ? 'Estimated output' : 'Output'}: <b>{formatMw(site.production)}</b>
                    {site.capacity > 0 && ` of ${floor ? '≥ ' : ''}${formatMw(site.capacity)} · ${floor ? '≤ ' : ''}${pct(siteLoad(site))}`}
                </div>
                <div data-testid="context-map-site-capacity" style={{ color: colors.textSecondary, fontSize: text.xs }}>
                    {CAPACITY_SOURCES[site.capacity_source]}
                </div>
                {shown.map(u => (
                    <div key={u.id} style={{
                        display: 'flex', justifyContent: 'space-between', gap: 6, paddingLeft: 8, fontSize: text.xs,
                        color: u.running ? colors.textPrimary : colors.textTertiary,
                    }}>
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{u.name ?? u.id}</span>
                        <span style={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                            {u.running ? `${formatMw(u.p)}${u.pmax ? ` · ${Math.round(u.level * 100)} %` : ''}` : 'stopped'}
                        </span>
                    </div>
                ))}
                {shown.length > 0 && units.length > shown.length && (
                    <div style={{ paddingLeft: 8, fontSize: text.xs, color: colors.textTertiary }}>
                        … and {units.length - shown.length} more
                    </div>
                )}
            </>
        );
    }
    if (hover.kind === 'consignation') {
        const c = hover.consignation;
        return (
            <>
                <div style={{ fontWeight: 700 }}>Consigned: {c.name}</div>
                {c.name !== c.id && <div style={{ color: colors.textSecondary }}>{c.id}</div>}
                <div>{c.voltage} {c.kind === 'transformer' ? 'transformer' : 'line'}, out of service</div>
                <div style={{ color: colors.textSecondary }}>
                    {c.kind === 'transformer' ? c.vls[0] : c.vls.join(' – ')}
                </div>
                <div style={{ color: colors.textSecondary, fontSize: text.xs }}>
                    No current at either end, isolated at both substations
                </div>
            </>
        );
    }
    if (hover.kind === 'flow') {
        const f = hover.flow;
        return (
            <>
                <div style={{ fontWeight: 700 }}>{hover.fromLabel} → {hover.toLabel}</div>
                <div>{formatMw(f.mw)} · {f.circuits} circuit{f.circuits > 1 ? 's' : ''}</div>
            </>
        );
    }
    if (hover.kind === 'element') {
        const { element, role, rho, rhoBefore } = hover.highlight;
        return (
            <>
                <div style={{ fontWeight: 700 }}>{role === 'contingency' ? 'Contingency' : 'Overload'}: {element.name}</div>
                {element.name !== element.id && <div style={{ color: colors.textSecondary }}>{element.id}</div>}
                {rho !== undefined && (rhoBefore !== undefined
                    ? <div data-testid="context-map-tooltip-loading">
                        Loading: {pct(rhoBefore)} → <b>{pct(rho)}</b> with the contingency
                    </div>
                    : <div data-testid="context-map-tooltip-loading">Loading after contingency: <b>{pct(rho)}</b></div>)}
                {role === 'overload' && monitoringFactor !== undefined && (
                    <div style={{ color: colors.textSecondary, fontSize: text.xs }}>
                        Overloaded from {pct(monitoringFactor)} of its limit (monitoring factor)
                    </div>
                )}
                <div style={{ color: colors.textSecondary }}>
                    {[...new Set(element.zones.filter(Boolean))].join(' – ')}
                    {!element.points && ' (placed by zone: no geographic layout)'}
                </div>
            </>
        );
    }
    const z = hover.zone;
    const mix = (Object.keys(contextFiliereColors) as ContextFiliere[]).filter(f => (z.production[f] ?? 0) > 0);
    return (
        <>
            <div style={{ fontWeight: 700 }}>{z.label}</div>
            <div>Production: {formatMw(z.production_total)}</div>
            {mix.map(f => (
                <div key={f} style={{ paddingLeft: 8 }}>
                    <Swatch color={contextFiliereColors[f]} />{FILIERE_LABELS[f]}: {formatMw(z.production[f] ?? 0)}
                </div>
            ))}
            <div style={{ color: P.consumption }}>Consumption: {formatMw(z.consumption)}</div>
            <div>{z.net_export >= 0 ? 'Net export' : 'Net import'}: {formatMw(z.net_export)}</div>
        </>
    );
};

const formatShare = (share: number): string => `${(share * 100).toFixed(share < 0.1 ? 1 : 0)} %`;
/** A share is written on its bar segment from this size up (else: hover). */
const MIX_LABEL_MIN_SHARE = 0.07;

/**
 * The national mix as one stacked bar, each type's share written on its
 * segment — the pies' colours, whose key is the bottom-left legend.
 */
const MixBar: React.FC<{ mix: { filiere: ContextFiliere; mw: number }[]; total: number }> = ({ mix, total }) => (
    <div data-testid="context-map-mix-bar" role="img"
        aria-label={`Production mix: ${mix.map(m => `${FILIERE_LABELS[m.filiere]} ${formatShare(m.mw / total)}`).join(', ')}`}
        style={{ display: 'flex', height: 16, borderRadius: 4, overflow: 'hidden', margin: '4px 0' }}>
        {mix.map(({ filiere, mw }) => (
            <span key={filiere} data-testid={`context-map-mix-${filiere}`}
                title={`${FILIERE_LABELS[filiere]}: ${formatMw(mw)} (${formatShare(mw / total)})`}
                style={{
                    width: `${(100 * mw) / total}%`, background: contextFiliereColors[filiere],
                    display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
                    fontSize: 10, fontWeight: 700, lineHeight: 1, whiteSpace: 'nowrap',
                    color: P.halo, textShadow: `0 0 2px ${P.textDark}, 0 0 1px ${P.textDark}`,
                }}>
                {mw / total >= MIX_LABEL_MIN_SHARE ? `${Math.round((100 * mw) / total)} %` : ''}
            </span>
        ))}
    </div>
);

/**
 * A network whose generators carry no type at all (`genreCvg` absent,
 * `energySource` OTHER — e.g. the Game Mode pan-European PyPSA grid): a
 * one-colour "100 %" bar would read as a mix.
 */
const untyped = (mix: { filiere: ContextFiliere }[]): boolean =>
    mix.length > 0 && mix.every(m => m.filiere === 'other');

const DISPATCH_LABELS: Record<string, string> = {
    observed: 'observed dispatch',
    opf: 'optimal dispatch (PyPSA)',
};

type Situation = NonNullable<ContextMapData['situation']>;

/** A real hour rebuilt on the grid: how it was dispatched, whose data — each
 *  licence after the sources it covers (a source may state none). */
const SituationCredit: React.FC<{ situation: Situation }> = ({ situation }) => {
    const byLicence = new Map<string, typeof situation.sources>();
    for (const s of situation.sources) byLicence.set(s.licence ?? '', [...(byLicence.get(s.licence ?? '') ?? []), s]);
    return (
        <div data-testid="context-map-situation">
            <div style={{ fontWeight: 700 }}>Real hour, {DISPATCH_LABELS[situation.dispatch] ?? situation.dispatch}</div>
            <div>
                Data:{' '}
                {[...byLicence].map(([licence, sources], g) => (
                    <React.Fragment key={licence}>
                        {g > 0 && '; '}
                        {sources.map((s, i) => (
                            <React.Fragment key={s.name}>
                                {i > 0 && ', '}
                                <a href={s.url} target="_blank" rel="noreferrer" style={{ color: 'inherit' }}>{s.name}</a>
                            </React.Fragment>
                        ))}
                        {licence && ` (${licence})`}
                    </React.Fragment>
                ))}
            </div>
        </div>
    );
};

/**
 * The small `i` bubble beside the situation's name: where the hour comes from
 * and whose data it is built on. Shown on hover only — it never stays up once
 * the pointer has left the bubble and its popover (the popover's own links
 * stay reachable). It is placed `position: fixed` from the button's rect
 * because the card's column scrolls (`overflow-y: auto` would clip an
 * absolutely-placed popover).
 */
const SituationInfo: React.FC<{ situation: Situation; cardRef: React.RefObject<HTMLElement | null> }> = ({ situation, cardRef }) => {
    const [open, setOpen] = useState(false);
    const [pos, setPos] = useState<React.CSSProperties>({});
    const buttonRef = useRef<HTMLButtonElement>(null);
    const hideTimer = useRef<number | null>(null);

    const cancelHide = useCallback(() => {
        if (hideTimer.current !== null) window.clearTimeout(hideTimer.current);
        hideTimer.current = null;
    }, []);
    const scheduleHide = useCallback(() => {
        cancelHide();
        hideTimer.current = window.setTimeout(() => setOpen(false), INFO_HIDE_DELAY_MS);
    }, [cancelHide]);
    useEffect(() => cancelHide, [cancelHide]);

    const show = () => {
        cancelHide();
        // Beside the card, on the map: below the bubble it would hide the date.
        const bubble = buttonRef.current?.getBoundingClientRect();
        const card = cardRef.current?.getBoundingClientRect();
        if (bubble && card) {
            setPos({
                left: Math.max(INFO_MARGIN, Math.min(card.right + INFO_MARGIN, window.innerWidth - INFO_POPOVER_WIDTH - INFO_MARGIN)),
                top: Math.max(INFO_MARGIN, bubble.top - INFO_MARGIN),
            });
        }
        setOpen(true);
    };

    return (
        <span
            data-testid="context-map-situation-info-wrap"
            style={{ display: 'inline-flex', alignItems: 'center', marginLeft: space[1] }}
            onMouseEnter={show}
            onMouseLeave={scheduleHide}
        >
            <button
                ref={buttonRef}
                type="button"
                data-testid="context-map-situation-info"
                aria-label="Where this situation comes from"
                aria-expanded={open}
                style={{
                    background: colors.chromeSoft, color: colors.textOnBrand, border: 'none', borderRadius: '50%',
                    width: 16, height: 16, padding: 0, cursor: 'pointer', flexShrink: 0,
                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                    fontSize: 10, fontWeight: 700, fontStyle: 'italic', lineHeight: 1,
                }}
            >
                i
            </button>
            {open && (
                <div
                    data-testid="context-map-situation-popover"
                    role="dialog"
                    aria-label="Situation data origin"
                    style={{
                        ...panel, position: 'fixed', zIndex: 300, width: INFO_POPOVER_WIDTH, boxSizing: 'border-box',
                        fontSize: text.xs, fontWeight: 400, ...pos,
                    }}
                >
                    <SituationCredit situation={situation} />
                </div>
            )}
        </span>
    );
};

/** The study's date and hour, big: the first thing an operator reads on the situation. */
const SituationClock: React.FC<{ caseDate: string }> = ({ caseDate }) => {
    const [day, time] = caseDate.replace('T', ' ').slice(0, 16).split(' ');
    return (
        <div data-testid="context-map-date" style={{
            margin: `${space[1]} 0`, padding: `${space[1]} ${space[2]}`, textAlign: 'center',
            background: colors.surfaceMuted, border: `1px solid ${colors.border}`, borderRadius: radius.md,
            fontSize: text.xl, fontWeight: 700, lineHeight: 1.25, fontVariantNumeric: 'tabular-nums',
        }}>
            <time dateTime={caseDate}>{day}{time && <>{' '}{time}</>}</time>
        </div>
    );
};

/** The situation card, top-left: totals, the national mix bar, exchanges. */
const Summary: React.FC<{ data: ContextMapData }> = ({ data }) => {
    const mix = useMemo(() => productionMix(data), [data]);
    const total = mix.reduce((sum, m) => sum + m.mw, 0);
    const cardRef = useRef<HTMLDivElement>(null);
    return (
        <div ref={cardRef} data-testid="context-map-summary" style={{ ...panel, width: SUMMARY_WIDTH, boxSizing: 'border-box' }}>
            <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center' }}>
                Situation — {meshLabel(data)}
                {data.situation && <SituationInfo situation={data.situation} cardRef={cardRef} />}
            </div>
            {data.case_date && <SituationClock caseDate={data.case_date} />}
            <div>Production: <b>{formatMw(data.totals.production)}</b></div>
            {untyped(mix) ? (
                <div data-testid="context-map-mix-untyped" style={{ color: colors.textSecondary, fontSize: text.xs }}>
                    Generation types are not given in this network.
                </div>
            ) : total > 0 && <MixBar mix={mix} total={total} />}
            {data.plant_source && (
                <div data-testid="context-map-plant-source" style={{ color: colors.textSecondary, fontSize: text.xs }}>
                    Mix estimated from the typical output of the plants matched in each zone —{' '}
                    <a href={data.plant_source.url} target="_blank" rel="noreferrer" style={{ color: 'inherit' }}>
                        {data.plant_source.name}
                    </a>{' '}({data.plant_source.licence})
                </div>
            )}
            <div style={{ color: P.consumption }}>Consumption: <b>{formatMw(data.totals.consumption)}</b></div>
            {data.totals.net_export !== null && (
                <div>{data.totals.net_export >= 0 ? 'Net exports' : 'Net imports'}: <b>{formatMw(data.totals.net_export)}</b></div>
            )}
            {!data.flows_available && (
                <div style={{ color: colors.warningText, marginTop: 4 }}>
                    The network file carries no flows: transfers are not drawn.
                </div>
            )}
        </div>
    );
};

/** Bottom-left legend: generation-type colours (Carte-Front's production legend) and map symbols. */
/** What the network-layers part of the legend toggles. */
interface NetworkLayerControls {
    showConsignations: boolean;
    onShowConsignations: (show: boolean) => void;
    showNetwork: Record<ContextVoltage, boolean>;
    onShowNetwork: (voltage: ContextVoltage, show: boolean) => void;
    networkLoading: boolean;
    /** The outline cannot be drawn: the map has no georeference. */
    networkDisabled: boolean;
}

const VOLTAGE_SWATCH: Record<ContextVoltage, { outline: string; consigned: string }> = {
    '400 kV': { outline: P.network400, consigned: P.consignation400 },
    '225 kV': { outline: P.network225, consigned: P.consignation225 },
};

/** Carte-Front's network layers: the outline per voltage (off by default, it densifies the map) and the consignations. */
const NetworkLegend: React.FC<{ data: ContextMapData; controls: NetworkLayerControls }> = ({ data, controls }) => {
    const consignations = data.consignations;
    const count = consignations?.total ?? 0;
    const placed = consignations?.items.length ?? 0;
    return (
        <div data-testid="context-map-network-legend"
            style={{ marginTop: 4, borderTop: `1px solid ${colors.border}`, paddingTop: 4 }}>
            {(['400 kV', '225 kV'] as const).map(voltage => (
                <label key={voltage} style={{
                    display: 'flex', alignItems: 'center', gap: 4, fontWeight: 700,
                    cursor: controls.networkDisabled ? 'default' : 'pointer', opacity: controls.networkDisabled ? 0.55 : 1,
                }}>
                    <input type="checkbox" data-testid={`context-map-network-${voltage.split(' ')[0]}-toggle`}
                        checked={controls.showNetwork[voltage]} disabled={controls.networkDisabled}
                        onChange={e => controls.onShowNetwork(voltage, e.target.checked)} style={{ margin: 0 }} />
                    <Swatch color={VOLTAGE_SWATCH[voltage].outline} />Network {voltage}
                    {controls.showNetwork[voltage] && controls.networkLoading && (
                        <span style={{ fontWeight: 400, color: colors.textSecondary }}>loading…</span>
                    )}
                </label>
            ))}
            {consignations && (
                <label data-testid="context-map-consignation-legend" style={{
                    display: 'flex', alignItems: 'center', gap: 4, fontWeight: 700,
                    cursor: placed > 0 ? 'pointer' : 'default', opacity: placed > 0 ? 1 : 0.55,
                }}>
                    <input type="checkbox" data-testid="context-map-consignation-toggle"
                        checked={controls.showConsignations && placed > 0} disabled={placed === 0}
                        onChange={e => controls.onShowConsignations(e.target.checked)} style={{ margin: 0 }} />
                    Consignations
                    <span style={{ fontWeight: 400, color: colors.textSecondary }}>
                        {count === 0 ? 'none' : placed < count ? `${placed} of ${count} placed` : count}
                    </span>
                </label>
            )}
            {controls.showConsignations && placed > 0 && (
                <div style={{ paddingLeft: 18 }}>
                    <Swatch color={VOLTAGE_SWATCH['400 kV'].consigned} />400 kV ·{' '}
                    <Swatch color={VOLTAGE_SWATCH['225 kV'].consigned} dashed ring />225 kV
                </div>
            )}
        </div>
    );
};

/**
 * The ramp the dots are filled with — output / Pmax, amber to red, every type —
 * which is also the scale of the slider on it: the least load a site must have
 * to be drawn. What the slider leaves out is greyed on the ramp, up to its thumb.
 */
const rampTrack = (minLoad: number): React.CSSProperties => ({
    background: (minLoad > 0 ? `linear-gradient(to right, ${colors.borderSubtle} var(--cut), transparent var(--cut)), ` : '')
        + `linear-gradient(to right, ${P.nuclearLow}, ${P.nuclearMid}, ${P.nuclearHigh})`,
    '--min-load': minLoad / 100,
} as React.CSSProperties);

/**
 * The legend's reference for the dots — fill: output / Pmax on the amber → red
 * ramp, hollow: stopped — with the load slider on that ramp, and the count of
 * sites it leaves drawn of those the types shown give.
 */
const LevelKey: React.FC<{ minLoad: number; onMinLoad: (pct: number) => void; drawn: number; of: number }> = ({
    minLoad, onMinLoad, drawn, of,
}) => (
    <div data-testid="context-map-level-key" style={{ marginTop: 2 }}
        title={'Each dot is a unit: its fill is its output over its Pmax, hollow when it is stopped. '
            + 'The slider draws only the sites whose output reaches that share of their capacity.'}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: space[2] }}>
            <span data-testid="context-map-min-load-value">Load ≥ {minLoad} %</span>
            <span data-testid="context-map-sites-count" style={{ color: colors.textSecondary, fontVariantNumeric: 'tabular-nums' }}>
                {drawn} of {of} site{of === 1 ? '' : 's'}
            </span>
        </div>
        <input type="range" className="context-map-load" data-testid="context-map-min-load"
            min={0} max={100} step={MIN_LOAD_STEP} value={minLoad} style={rampTrack(minLoad)}
            aria-label="Least load of a site to draw, as a share of its capacity" aria-valuetext={`${minLoad} %`}
            onChange={e => onMinLoad(Number(e.target.value))} />
        <div>output / Pmax · <Swatch color={P.nuclearStoppedEdge} ring />stopped</div>
    </div>
);

const linkButton: React.CSSProperties = {
    background: 'none', border: 'none', padding: 0, cursor: 'pointer',
    color: colors.brand, fontSize: text.xs, textDecoration: 'underline',
};

/** What the colour key shows of the units: the types that have some on the map, the ones the operator asked for, and the load they must reach. */
interface FiliereFilter {
    filterable: ReadonlySet<ContextFiliere>;
    shown: ReadonlySet<ContextFiliere>;
    /** A press on a type's row — telling a click from a double-click is the caller's. */
    onClick: (filiere: ContextFiliere) => void;
    onAll: (all: boolean) => void;
    /** The slider (%), and how many of the `of` sites the types shown give it leaves drawn. */
    load: { minLoad: number; onMinLoad: (pct: number) => void; drawn: number; of: number };
}

/** What a row filters, for its tooltip: the plants, or the sites, of its type on the map. */
const unitsDrawn = (filiere: ContextFiliere, data: ContextMapData, sites: ContextMapSites | null): string => {
    if (filiere === 'nuclear') {
        const n = data.nuclear?.plants.length ?? 0;
        return `${n} plant${n === 1 ? '' : 's'}`;
    }
    const n = (sites?.plants ?? []).filter(p => p.filiere === filiere).length;
    return `${n} site${n === 1 ? '' : 's'} ≥ ${formatMw(sites?.min_mw ?? 0)}`;
};

/** The colour-key row of a type with units on the map: a toggle — its chip is hollow while the type is out. */
const FiliereRow: React.FC<{ filiere: ContextFiliere; shown: boolean; title: string; onClick: () => void }> = ({
    filiere, shown, title, onClick,
}) => (
    <button type="button" className="context-map-filiere" data-testid={`context-map-filiere-${filiere}`}
        aria-pressed={shown} title={title} onClick={onClick}>
        <Swatch color={contextFiliereColors[filiere]} hollow={!shown} />{FILIERE_LABELS[filiere]}
    </button>
);

const Legend: React.FC<{
    data: ContextMapData; sites?: ContextMapSites | null; filter: FiliereFilter; network: NetworkLayerControls;
}> = ({ data, sites = null, filter, network }) => {
    const { filterable, shown, load } = filter;
    const mix = productionMix(data);
    const border = data.flows.some(f => f.kind === 'border');
    // A map whose generation types are not given has nothing to pick among.
    const pickable = filterable.size > 0 && !untyped(mix);
    // The pies' colour key also names the types whose units can be shown: a type whose
    // sites all stand idle has no slice, and its ring would read as nothing. A type
    // out keeps its row — it is the way to show it.
    const keyed = [
        ...mix.map(m => m.filiere),
        ...FILIERES.filter(f => filterable.has(f) && !mix.some(m => m.filiere === f)),
    ];
    // The only type shown: a double-click on it brings the others back.
    const alone = (f: ContextFiliere) => shown.has(f) && [...filterable].every(g => g === f || !shown.has(g));
    return (
        <div data-testid="context-map-legend" style={{ ...panel, fontSize: text.xs }}>
            <div role="group" aria-label="Show the units by type" data-testid="context-map-filieres">
                {pickable && (
                    <div style={{ display: 'flex', gap: space[2], marginBottom: 2 }}>
                        <button type="button" data-testid="context-map-filieres-select-all" style={linkButton}
                            onClick={() => filter.onAll(true)}>Select all</button>
                        <button type="button" data-testid="context-map-filieres-unselect-all" style={linkButton}
                            onClick={() => filter.onAll(false)}>Unselect all</button>
                    </div>
                )}
                {untyped(mix)
                    ? <div><Swatch color={contextFiliereColors.other} />Production (type not given)</div>
                    : keyed.map(f => filterable.has(f)
                        ? <FiliereRow key={f} filiere={f} shown={shown.has(f)} onClick={() => filter.onClick(f)}
                            title={`${FILIERE_LABELS[f]} — ${unitsDrawn(f, data, sites)}. Click to ${shown.has(f) ? 'hide' : 'show'}, `
                                + `double-click to ${alone(f) ? 'show all' : `show only ${FILIERE_LABELS[f].toLowerCase()}`}.`} />
                        : <div key={f}><Swatch color={contextFiliereColors[f]} />{FILIERE_LABELS[f]}</div>)}
                {pickable && shown.size === 0 && (
                    <div data-testid="context-map-filieres-hint" style={{ color: colors.textSecondary }}>
                        Click a type to show its sites
                    </div>
                )}
            </div>
            {load.of > 0 && <LevelKey {...load} />}
            {load.of > 0 && sites && sites.plants.length < sites.total && (
                <div data-testid="context-map-sites-capped" style={{ color: colors.textSecondary }}>
                    Largest {sites.plants.length} of {sites.total} sites ≥ {formatMw(sites.min_mw)}
                </div>
            )}
            <div><Swatch color={P.consumption} ring dashed />Consumption</div>
            {data.flows.some(f => f.kind === 'inter_zone') && <div><Swatch color={P.interZone} />Transfer between zones</div>}
            {border && <div><Swatch color={P.export} />Export · <Swatch color={P.import} />Import</div>}
            <NetworkLegend data={data} controls={network} />
        </div>
    );
};

const HighlightLegend: React.FC<{ highlights: ContextMapHighlight[]; onFocus: () => void }> = ({ highlights, onFocus }) => {
    if (highlights.length === 0) return null;
    const contingency = highlights.filter(h => h.role === 'contingency');
    const overloads = highlights.filter(h => h.role === 'overload');
    return (
        <div data-testid="context-map-highlight-legend" style={{ ...panel, width: SUMMARY_WIDTH, boxSizing: 'border-box' }}>
            {contingency.length > 0 && (
                <div><Swatch color="var(--signal-contingency)" /><b>Contingency</b>: {contingency.map(h => h.element.name).join(', ')}</div>
            )}
            {overloads.length > 0 && (
                <div>
                    <Swatch color="var(--signal-overload)" /><b>Overloads</b>:{' '}
                    {overloads.map(h => h.rho !== undefined ? `${h.element.name} (${Math.round(h.rho * 100)} %)` : h.element.name).join(', ')}
                </div>
            )}
            <button type="button" data-testid="context-map-focus" onClick={onFocus} style={{
                marginTop: 4, padding: '2px 10px', borderRadius: radius.md, cursor: 'pointer', fontSize: text.xs,
                border: `1px solid ${colors.border}`, background: colors.surfaceRaised, color: colors.textPrimary,
            }}>
                Zoom to {contingency.length > 0 ? 'contingency' : 'overloads'}
            </button>
        </div>
    );
};

/** The element the tab's table asked for, by name — its mark on the map has
 *  none — until the operator is done with it. */
const LocatedLegend: React.FC<{ element: ContextMapElement; onClear: () => void }> = ({ element, onClear }) => {
    const placed = !!element.points?.length || element.zone_points.some(p => p);
    return (
        <div data-testid="context-map-located-legend" style={{
            ...panel, width: SUMMARY_WIDTH, boxSizing: 'border-box', display: 'flex', alignItems: 'baseline', gap: space[1],
        }}>
            <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }} title={element.id}>
                <Swatch color={colors.brand} ring /><b>From the table</b>: {element.name}
                {!placed && <span style={{ color: colors.textSecondary }}> — not placed on the map</span>}
            </span>
            <button type="button" data-testid="context-map-located-clear" onClick={onClear}
                aria-label="Remove the mark" title="Remove the mark"
                style={{ border: 'none', background: 'none', padding: 0, cursor: 'pointer', fontSize: text.md, lineHeight: 1, color: colors.textTertiary }}>
                &times;
            </button>
        </div>
    );
};

/**
 * The Context tab: the Carte-Front situation map of the loaded study —
 * zones with their production mix and consumption, transfers between
 * them, neighbour exchanges — plus the contingency and its overloads in
 * Co-Study's halo colours. Wheel to zoom, drag to pan, double-click to
 * reset.
 */
const ContextMapView: React.FC<ContextMapViewProps> = ({ state }) => {
    const { data, loading, error, highlights, located, locate } = state;
    const svgRef = useRef<SVGSVGElement | null>(null);
    const containerRef = useRef<HTMLDivElement | null>(null);
    const base = useMemo<ViewBox | null>(() => {
        if (!data) return null;
        const k = renderScale(data.bounds);
        return { x: data.bounds[0] * k, y: data.bounds[1] * k, w: data.bounds[2] * k, h: data.bounds[3] * k };
    }, [data]);
    const [viewBox, setViewBox] = useState<ViewBox | null>(base);
    const [hover, setHover] = useState<{ hover: ContextHover; x: number; y: number } | null>(null);
    const drag = useRef<{ x: number; y: number; vb: ViewBox; a: number; moved: boolean } | null>(null);
    const [dragging, setDragging] = useState(false);
    // What the legend asks to see of the units. None at first: the zones' pies are the overview, the
    // units (nuclear plants, production sites) the detail the operator opens, type by type — and a type
    // that turns up later (another threshold) stays out until asked for. A new study remounts the view,
    // which starts afresh. Then the least load (%) a site must have to be drawn, and the types that
    // have units on the map to pick among.
    const [shown, setShown] = useState<ReadonlySet<ContextFiliere>>(() => new Set());
    const [minLoad, setMinLoad] = useState(0);
    const sites = state.sites ?? null;
    const filterable = useMemo(() => (data ? unitFilieres(data, sites) : new Set<ContextFiliere>()), [data, sites]);
    // A map whose generation types are not given has no row to click: its units are all drawn.
    const typed = useMemo(() => !data || !untyped(productionMix(data)), [data]);
    const drawn = useMemo(
        () => (data ? drawnUnits(data, sites, typed ? shown : filterable, minLoad / 100) : null),
        [data, sites, typed, shown, filterable, minLoad]);
    // Carte-Front's defaults: the consignations drawn as soon as there are some, the outline —
    // which densifies a map whose subject is elsewhere — only when asked for.
    const [showConsignations, setShowConsignations] = useState(true);
    const [showNetwork, setShowNetwork] = useState<Record<ContextVoltage, boolean>>({ '400 kV': false, '225 kV': false });
    const { network = null, networkLoading = false, requestNetwork } = state;
    const onShowNetwork = useCallback((voltage: ContextVoltage, show: boolean) => {
        interactionLogger.record('context_layer_toggled', { layer: 'network', voltage, visible: show });
        setShowNetwork(prev => ({ ...prev, [voltage]: show }));
        if (show) requestNetwork?.();
    }, [requestNetwork]);
    // The filter's gestures read the freshest state: a click's action is deferred by a double-click window.
    const shownRef = useRef(shown);
    const filterableRef = useRef(filterable);
    const minLoadRef = useRef(minLoad);
    useEffect(() => {
        shownRef.current = shown;
        filterableRef.current = filterable;
        minLoadRef.current = minLoad;
    }, [shown, filterable, minLoad]);
    // The log carries the whole filter once the gesture is done — the types shown and the least load —
    // so a replay sets it, whatever came before.
    const logFilter = useCallback((kind: FilterGesture, types: ReadonlySet<ContextFiliere>, load: number, filiere?: ContextFiliere) => {
        interactionLogger.record('context_filter_changed', {
            kind, filiere, shown: FILIERES.filter(f => types.has(f)), min_load: load,
        });
    }, []);
    const changeFilter = useCallback((kind: FilterGesture, next: Set<ContextFiliere>, filiere?: ContextFiliere) => {
        logFilter(kind, next, minLoadRef.current, filiere);
        setShown(next);
    }, [logFilter]);
    const onToggleFiliere = useCallback((f: ContextFiliere) =>
        changeFilter('toggle', toggleFiliere(shownRef.current, f), f), [changeFilter]);
    const onSoloFiliere = useCallback((f: ContextFiliere) =>
        changeFilter('solo', soloFiliere(shownRef.current, f, filterableRef.current), f), [changeFilter]);
    const onAllFilieres = useCallback((all: boolean) =>
        changeFilter(all ? 'select_all' : 'unselect_all', new Set(all ? filterableRef.current : [])), [changeFilter]);
    // A click shows or hides a type, a double-click leaves it alone shown — told apart as the action rings do.
    const onFiliereClick = useClickOrDoubleClick<ContextFiliere>(onToggleFiliere, onSoloFiliere);
    // A drag of the slider is one entry in the log, once it pauses.
    const minLoadLogTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    useEffect(() => () => {
        if (minLoadLogTimer.current !== null) clearTimeout(minLoadLogTimer.current);
    }, []);
    const onMinLoad = useCallback((pct: number) => {
        setMinLoad(pct);
        if (minLoadLogTimer.current !== null) clearTimeout(minLoadLogTimer.current);
        minLoadLogTimer.current = setTimeout(() => {
            minLoadLogTimer.current = null;
            logFilter('min_load', shownRef.current, minLoadRef.current);
        }, MIN_LOAD_LOG_SETTLE_MS);
    }, [logFilter]);
    const onShowConsignations = useCallback((show: boolean) => {
        interactionLogger.record('context_layer_toggled', { layer: 'consignations', visible: show });
        setShowConsignations(show);
    }, []);

    // The operator's views of the map, for the interaction log: the view
    // each gesture leaves (a wheel burst once it pauses).
    const viewBoxRef = useRef(viewBox);
    useEffect(() => { viewBoxRef.current = viewBox; }, [viewBox]);
    const wheelLogTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    useEffect(() => () => {
        if (wheelLogTimer.current !== null) clearTimeout(wheelLogTimer.current);
    }, []);
    const logView = useCallback((gesture: string) => {
        const v = viewBoxRef.current;
        interactionLogger.record('context_view_changed', {
            gesture,
            x: v ? roundUnit(v.x) : null, y: v ? roundUnit(v.y) : null,
            w: v ? roundUnit(v.w) : null, h: v ? roundUnit(v.h) : null,
        });
    }, []);
    // After the state update has landed, so the logged view is the new one.
    const logViewSoon = useCallback((gesture: string) => {
        setTimeout(() => logView(gesture), 0);
    }, [logView]);

    // A new map opens on its own frame.
    useEffect(() => { setViewBox(base); }, [base]);
    /** The operator moved the map since the contingency was set: no auto-framing. */
    const movedRef = useRef(false);

    const zoomBy = useCallback((factor: number, cx?: number, cy?: number) => {
        setViewBox(vb => {
            if (!vb || !base) return vb;
            const w = Math.min(Math.max(vb.w * factor, base.w * ZOOM_MIN), base.w * ZOOM_MAX);
            const f = w / vb.w;
            const px = cx ?? vb.x + vb.w / 2;
            const py = cy ?? vb.y + vb.h / 2;
            return { x: px - (px - vb.x) * f, y: py - (py - vb.y) * f, w, h: vb.h * f };
        });
    }, [base]);

    /** A zoom button: a step about the centre, or back to the whole map (`factor` null). */
    const zoomFromButton = (gesture: 'zoom_in' | 'zoom_out' | 'reset', factor: number | null) => {
        movedRef.current = true;
        if (factor === null) setViewBox(base); else zoomBy(factor);
        logViewSoon(gesture);
    };

    // Wheel zoom around the cursor; a native listener so it can preventDefault.
    useEffect(() => {
        const svg = svgRef.current;
        if (!svg) return;
        const onWheel = (e: WheelEvent) => {
            e.preventDefault();
            movedRef.current = true;
            if (wheelLogTimer.current !== null) clearTimeout(wheelLogTimer.current);
            wheelLogTimer.current = setTimeout(() => {
                wheelLogTimer.current = null;
                logView('wheel');
            }, WHEEL_LOG_SETTLE_MS);
            setViewBox(vb => {
                if (!vb || !base) return vb;
                const p = clientToUser(svg, vb, e.clientX, e.clientY);
                const w = Math.min(Math.max(vb.w * Math.exp(e.deltaY * WHEEL_SENSITIVITY), base.w * ZOOM_MIN), base.w * ZOOM_MAX);
                const f = w / vb.w;
                return { x: p.x - (p.x - vb.x) * f, y: p.y - (p.y - vb.y) * f, w, h: vb.h * f };
            });
        };
        svg.addEventListener('wheel', onWheel, { passive: false });
        return () => svg.removeEventListener('wheel', onWheel);
    }, [base, data, logView]);

    const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
        if (!viewBox || e.button !== 0) return;
        const { a } = clientToUser(e.currentTarget, viewBox, e.clientX, e.clientY);
        drag.current = { x: e.clientX, y: e.clientY, vb: viewBox, a, moved: false };
        setDragging(true);
        setHover(null);
        e.currentTarget.setPointerCapture?.(e.pointerId);
    };
    const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
        const d = drag.current;
        if (!d) return;
        movedRef.current = true;
        d.moved = true;
        setViewBox({ ...d.vb, x: d.vb.x - (e.clientX - d.x) / d.a, y: d.vb.y - (e.clientY - d.y) / d.a });
    };
    const endDrag = () => {
        if (drag.current?.moved) logView('drag');
        drag.current = null;
        setDragging(false);
    };

    // Frame elements, at least a few regions wide for context, where no
    // floating table covers the map.
    const frame = useCallback((elements: readonly Pick<ContextMapHighlight, 'element'>[]) => {
        const box = data ? highlightBox(data, elements) : null;
        const rect = containerRef.current?.getBoundingClientRect();
        if (!box || !base || !rect) return;
        setViewBox(frameView(box, base, rect, visibleBand(rect, getDiagramOccluder()), FOCUS_MIN_SHARE, FOCUS_PAD));
    }, [data, base]);
    const focusHighlights = useCallback(() => frame(highlights), [frame, highlights]);

    // A row of the tab's table: its element comes into view, and stays there
    // whatever the contingency's overloads do next.
    useEffect(() => {
        if (!located) return;
        movedRef.current = true;
        frame([located]);
    }, [located, frame]);

    // A contingency opens framed — itself, then with its overloads once the
    // N-1 result names them — unless the operator has moved the map since.
    const contingencyKey = highlights.filter(h => h.role === 'contingency').map(h => h.element.id).join('|');
    const highlightKey = highlights.map(h => h.element.id).join('|');
    useEffect(() => { movedRef.current = false; }, [contingencyKey]);
    useEffect(() => {
        if (highlightKey && !movedRef.current) focusHighlights();
    }, [highlightKey, focusHighlights]);

    const onHover = useCallback((h: ContextHover | null, e?: React.MouseEvent) => {
        if (!h || !e || drag.current) { setHover(null); return; }
        const rect = containerRef.current?.getBoundingClientRect();
        // Keep the card inside the tab: flip it left of the cursor near the edge.
        const x = e.clientX - (rect?.left ?? 0);
        const left = rect && x + TOOLTIP_OFFSET + TOOLTIP_WIDTH > rect.width
            ? x - TOOLTIP_OFFSET - TOOLTIP_WIDTH : x + TOOLTIP_OFFSET;
        setHover({ hover: h, x: Math.max(0, left), y: e.clientY - (rect?.top ?? 0) + TOOLTIP_OFFSET });
    }, []);

    if (!data) {
        return (
            <div data-testid="context-map-placeholder" style={{
                width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center',
                color: error ? colors.dangerText : colors.textSecondary, background: colors.surface,
            }}>
                {loading ? 'Loading the situation map…' : error ? `Context map unavailable: ${error}` : 'Load a study to see its situation map.'}
            </div>
        );
    }

    const vb = viewBox ?? base!;
    return (
        <div ref={containerRef} data-testid="context-map" style={{ width: '100%', height: '100%', position: 'relative', overflow: 'hidden', background: P.sea }}>
            <svg
                ref={svgRef}
                role="img"
                aria-label={`Situation map — ${meshLabel(data)}`}
                viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
                preserveAspectRatio="xMidYMid meet"
                style={{ width: '100%', height: '100%', display: 'block', cursor: dragging ? 'grabbing' : 'grab', touchAction: 'none' }}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={endDrag}
                onPointerLeave={endDrag}
                onDoubleClick={() => { movedRef.current = true; setViewBox(base); logViewSoon('reset'); }}
            >
                <ContextMapLayers data={data} nuclear={drawn?.nuclear} sites={drawn?.sites}
                    showConsignations={showConsignations}
                    network={network} showNetwork={showNetwork} zoom={base ? vb.w / base.w : 1}
                    highlights={highlights} located={located?.element} onHover={onHover} />
            </svg>
            {/* Top-left: the situation first, then the studied elements. */}
            <div style={{
                position: 'absolute', left: space[2], top: space[2], zIndex: 20,
                display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: space[2],
                maxHeight: `calc(100% - 2 * ${space[2]})`, overflowY: 'auto',
            }}>
                <Summary data={data} />
                <HighlightLegend highlights={highlights} onFocus={() => {
                    focusHighlights();
                    logViewSoon('focus_highlights');
                }} />
                {located && <LocatedLegend element={located.element} onClear={() => locate(null)} />}
            </div>
            {/* Bottom-left: the zoom row, as on the network diagrams. */}
            <div style={{ position: 'absolute', left: space[3], bottom: space[3], zIndex: 20 }}>
                <ZoomControls
                    onZoomIn={() => zoomFromButton('zoom_in', 1 / ZOOM_STEP)}
                    onReset={() => zoomFromButton('reset', null)}
                    onZoomOut={() => zoomFromButton('zoom_out', ZOOM_STEP)}
                    resetTitle="Reset view to the whole map (or double-click it)"
                />
            </div>
            {/* Bottom-right, facing it as the diagrams' legend does: clear of the kV filter strip
                (`--kv-filter-w`). Its own scroll when the tab is short. */}
            <div style={{
                position: 'absolute', right: `calc(${space[3]} + var(--kv-filter-w, 0px))`, bottom: space[3], zIndex: 20,
                maxHeight: `calc(100% - 2 * ${space[3]})`, overflowY: 'auto',
            }}>
                <Legend data={data} sites={sites} filter={{
                    filterable, shown, onClick: onFiliereClick, onAll: onAllFilieres,
                    load: { minLoad, onMinLoad, drawn: drawn?.drawn ?? 0, of: drawn?.of ?? 0 },
                }} network={{
                    showConsignations, onShowConsignations,
                    showNetwork, onShowNetwork, networkLoading,
                    // Without a georeference no line has a place on the map.
                    networkDisabled: !data.georef,
                }} />
            </div>
            {hover && (
                <div data-testid="context-map-tooltip" style={{
                    ...card, left: hover.x, top: hover.y, pointerEvents: 'none', zIndex: 30,
                    width: TOOLTIP_WIDTH, boxSizing: 'border-box',
                }}>
                    <HoverCard hover={hover.hover} monitoringFactor={state.monitoringFactor} />
                </div>
            )}
        </div>
    );
};

export default ContextMapView;
