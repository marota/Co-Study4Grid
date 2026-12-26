// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ActionDetail, SldTab, TabId } from '../types';
import { TABLE_STATES, type LocatedRow, type MarkedElement, type TableState, type TableTarget } from '../utils/stateTables';

/** What the tab bar takes: which tabs offer their table, which is open. */
export interface TabTables {
    available: Record<TableState, boolean>;
    open: TableState | null;
    /** A tab's Table button: open its table, or close it. */
    onToggle: (tab: TableState) => void;
}

/** What the open window takes: the states it goes to. */
export interface TableStates {
    /** Those the study has a tab for, in the tabs' order. */
    shown: readonly TableState[];
    /** Those with a table to read — the action's: the one on view, else the
     *  last one read. */
    available: Record<TableState, boolean>;
    /** Go to a state: its table, its tab in view. */
    onSelect: (state: TableState) => void;
}

export interface StateTableControls {
    /** The state on view in the table window; null: closed. */
    target: TableTarget | null;
    /** Marked in every state, as long as the window and the contingency last. */
    marked: MarkedElement | null;
    /** The target action's details, as last simulated. */
    details: ActionDetail | null;
    tabs: TabTables;
    states: TableStates;
    /** An action card's Table button: its table, the action on view. */
    openAction: (actionId: string) => void;
    onClose: () => void;
    onLocate: (row: LocatedRow) => void;
    onOpenSld: (voltageLevelId: string) => void;
}

/**
 * Which state the table window (`StateTableWindow`) shows, and what its
 * rows do.
 *
 * - A tab's ▤ opens the window on the tab's state, bringing the tab into
 *   view (unless it is, or has a window of its own); on the state already
 *   open, it closes it. An action card's ▤ opens the action's and views the
 *   action. The window's own switcher goes from one state to another the same
 *   way: the table and the diagram beside it show the same state.
 * - On an action, it follows the card on view: viewing another card shows
 *   that action's table; leaving every card keeps the last, which the
 *   switcher views again.
 * - The operator closes it; it also closes when its state goes — another
 *   study, the contingency cleared, the action out of the feed.
 * - A row shows its element on the state's tab — an injection by its
 *   voltage level, the only thing the network diagrams draw of it; the
 *   Context map places both, and the network state opened next frames it.
 *   A substation opens its single-line diagram.
 * - The element stays marked, and in sight from one state to another: each
 *   sorts it elsewhere. A card's ▤ asks what its action does: it opens on the
 *   largest changes. Another contingency is another question: no mark.
 */
export function useStateTable({
    actions, selectedActionId, contingency, hasContextTab, hasContext, hasN, activeTab, detachedTabs,
    onTabChange, onActionSelect, onAssetClick, onLocateOnMap, onInspect, onVlOpen,
}: {
    /** The feed's actions; none before a simulation. */
    actions?: Record<string, ActionDetail>;
    selectedActionId: string | null;
    /** The committed contingency; empty: none. */
    contingency: readonly string[];
    /** The network has a situation map — or may: it is being read. */
    hasContextTab: boolean;
    /** The situation and the N diagram are there to read. */
    hasContext: boolean;
    hasN: boolean;
    activeTab: TabId;
    detachedTabs: Partial<Record<TabId, unknown>>;
    onTabChange: (tab: TabId) => void;
    onActionSelect: (actionId: string | null) => void;
    onAssetClick: (actionId: string, assetName: string, tab: SldTab) => void;
    onLocateOnMap: (row: LocatedRow) => void;
    /** The diagrams' Inspect field. */
    onInspect: (tab: TabId, assetName: string) => void;
    onVlOpen: (actionId: string, vlName: string, forceTab: SldTab) => void;
}): StateTableControls {
    const [target, setTarget] = useState<TableTarget | null>(null);
    const [marked, setMarked] = useState<MarkedElement | null>(null);
    const [markedIn, setMarkedIn] = useState(contingency);
    const [followed, setFollowed] = useState(selectedActionId);
    // The last action whose table was read, while the feed has it.
    const [lastActionId, setLastActionId] = useState<string | null>(null);
    const hasContingency = contingency.length > 0;
    const inFeed = (id: string | null): boolean => id != null && actions?.[id] != null;
    const hasAction = inFeed(selectedActionId);
    if (selectedActionId !== followed) {
        setFollowed(selectedActionId);
        if (target?.state === 'action' && selectedActionId != null) setTarget({ state: 'action', actionId: selectedActionId });
    }
    const gone = target && (target.state === 'action'
        ? !inFeed(target.actionId)
        : !{ context: hasContext, n: hasN, contingency: hasContingency }[target.state]);
    if (gone) setTarget(null);
    if (contingency !== markedIn) setMarkedIn(contingency);
    if (marked && (!target || contingency !== markedIn)) setMarked(null);
    const lastRead = target?.actionId ?? lastActionId;
    const last = inFeed(lastRead) ? lastRead : null;
    if (last !== lastActionId) setLastActionId(last);
    const tableAction = hasAction ? selectedActionId : last;

    // Latest values for the stable callbacks (the memoised cards take one).
    const props = {
        target, selectedActionId, tableAction, activeTab, detachedTabs,
        onTabChange, onActionSelect, onAssetClick, onLocateOnMap, onInspect, onVlOpen,
    };
    const latest = useRef(props);
    useLayoutEffect(() => { latest.current = props; });

    /** Bring a tab into view, unless it already is. */
    const show = useCallback((tab: TableState) => {
        const { activeTab: active, detachedTabs: detached, onTabChange: activate } = latest.current;
        if (tab !== active && !detached[tab]) activate(tab);
    }, []);
    const showAction = useCallback((actionId: string) => {
        setTarget({ state: 'action', actionId });
        // Viewing an action opens its tab; the one on view would fold.
        if (actionId !== latest.current.selectedActionId) latest.current.onActionSelect(actionId);
        else show('action');
    }, [show]);
    const openAction = useCallback((actionId: string) => {
        setMarked(m => m && { ...m, inSight: false });
        showAction(actionId);
    }, [showAction]);
    const onSelect = useCallback((state: TableState) => {
        const { tableAction: actionId } = latest.current;
        setMarked(m => m && { ...m, inSight: true });
        if (state !== 'action') {
            setTarget({ state, actionId: null });
            show(state);
        } else if (actionId != null) showAction(actionId);
    }, [showAction, show]);
    const onToggle = useCallback((tab: TableState) => {
        if (latest.current.target?.state === tab) setTarget(null);
        else onSelect(tab);
    }, [onSelect]);
    const onClose = useCallback(() => setTarget(null), []);

    const onLocate = useCallback((row: LocatedRow) => {
        const { target: open, onLocateOnMap: onMap, onInspect: inspect, onAssetClick: zoom } = latest.current;
        const drawn = row.vl ?? row.id;
        setMarked({ id: row.id, inSight: true });
        if (open?.state === 'context') {
            show('context');
            onMap(row);
            // The network state opened next frames it.
            inspect('context', drawn);
        } else if (open) {
            zoom(open.actionId ?? '', drawn, open.state);
        }
    }, [show]);
    const onOpenSld = useCallback((voltageLevelId: string) => {
        const { target: open, selectedActionId: selected, onVlOpen: openSld } = latest.current;
        // The action on view goes along: the overlay's Action sub-tab needs it.
        if (open) openSld(open.actionId ?? selected ?? '', voltageLevelId, open.state === 'context' ? 'n' : open.state);
    }, []);

    const open = target?.state ?? null;
    const tabs = useMemo(() => ({
        available: { context: hasContext, n: hasN, contingency: hasContingency, action: hasAction }, open, onToggle,
    }), [hasContext, hasN, hasContingency, hasAction, open, onToggle]);
    const states = useMemo(() => ({
        shown: hasContextTab ? TABLE_STATES : TABLE_STATES.filter(state => state !== 'context'),
        available: { ...tabs.available, action: tableAction != null }, onSelect,
    }), [hasContextTab, tabs.available, tableAction, onSelect]);
    return {
        target, marked,
        details: target?.actionId ? actions?.[target.actionId] ?? null : null,
        tabs, states, openAction, onClose, onLocate, onOpenSld,
    };
}
