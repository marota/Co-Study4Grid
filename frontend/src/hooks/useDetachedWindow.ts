// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { buildMountNode, cloneStylesIntoPopup, mirrorTheme, type DetachedTabEntry } from './useDetachedTabs';
import { isInCrossOriginFrame, notifyDetachNeedsOwnTab } from '../utils/embedding';
import { notifyError } from '../utils/notifications';
import { popupFeatures, type ScreenArea } from '../utils/screens';

const POPUP_SIZE = { width: 1400, height: 760 };
const windowTitle = (title: string): string => `Co-Study4Grid — ${title}`;

export interface DetachedWindow {
    /** The popup's mount node while detached, else null — hand it to a
     *  `DetachableTabHost`, which moves its content there and back without
     *  unmounting it. */
    mountNode: HTMLElement | null;
    /** Open the popup (or focus it) — over `area`, a screen's, when given;
     *  false when the browser blocked it or the app runs in another site's
     *  frame (a toast says why). */
    detach: (area?: ScreenArea | null) => boolean;
    /** Move the open popup over `area` (another screen's, read after it
     *  opened: it had to open from the click itself). */
    place: (area: ScreenArea) => void;
    /** Fold the content back into the app, then close the popup. */
    attach: () => void;
}

/**
 * One piece of UI in a browser window of its own — the viz tabs' detach
 * (`useDetachedTabs`) for a single, non-tab element: same popup document
 * (the app's stylesheets cloned, its theme mirrored live), same
 * stable-portal move. Closing the popup from the window manager calls
 * `onClosedByUser`; `attach` closes it without.
 */
export function useDetachedWindow({ name, title, onClosedByUser }: {
    /** The window's name: a second `detach` focuses the same window. */
    name: string;
    /** Its title, kept up to date while it is open. */
    title: string;
    onClosedByUser?: () => void;
}): DetachedWindow {
    const [entry, setEntry] = useState<DetachedTabEntry | null>(null);
    const entryRef = useRef<DetachedTabEntry | null>(null);
    const onClosedRef = useRef(onClosedByUser);
    const titleRef = useRef(title);
    // Closed only once the content has moved back (see useDetachedTabs).
    const pendingCloseRef = useRef<Window | null>(null);
    useLayoutEffect(() => {
        entryRef.current = entry;
        onClosedRef.current = onClosedByUser;
        titleRef.current = title;
    });

    const gone = useCallback((popup: Window) => {
        if (entryRef.current?.window !== popup) return;
        entryRef.current = null;
        setEntry(null);
        onClosedRef.current?.();
    }, []);

    const detach = useCallback((area?: ScreenArea | null): boolean => {
        const open = entryRef.current;
        if (open && !open.window.closed) {
            try { open.window.focus(); } catch { /* ignore */ }
            return true;
        }
        if (isInCrossOriginFrame()) {
            notifyDetachNeedsOwnTab();
            return false;
        }
        const popup = window.open('', name, popupFeatures(area ?? null, POPUP_SIZE));
        if (!popup) {
            notifyError('Popup blocked by the browser. Please allow popups for this site to open the table in its own window.');
            return false;
        }
        popup.document.open();
        popup.document.write('<!DOCTYPE html><html><head><meta charset="utf-8"></head><body></body></html>');
        popup.document.close();
        popup.document.title = windowTitle(titleRef.current);
        cloneStylesIntoPopup(popup.document);
        mirrorTheme(popup.document);
        const next: DetachedTabEntry = { window: popup, mountNode: buildMountNode(popup.document) };
        popup.addEventListener('pagehide', () => gone(popup));
        popup.addEventListener('beforeunload', () => gone(popup));
        entryRef.current = next;
        setEntry(next);
        return true;
    }, [name, gone]);

    const place = useCallback((area: ScreenArea) => {
        const open = entryRef.current;
        if (!open || open.window.closed) return;
        try {
            open.window.moveTo(area.left, area.top);
            open.window.resizeTo(area.width, area.height);
        } catch { /* the browser keeps it where it is */ }
    }, []);

    const attach = useCallback(() => {
        const open = entryRef.current;
        if (!open) return;
        entryRef.current = null;
        pendingCloseRef.current = open.window;
        setEntry(null);
    }, []);

    // After the content's host moved back into the app (its layout effect
    // runs first), close the popup we folded.
    useEffect(() => {
        const popup = pendingCloseRef.current;
        if (!popup) return;
        pendingCloseRef.current = null;
        try { if (!popup.closed) popup.close(); } catch { /* ignore */ }
    }, [entry]);

    // While detached: mirror live theme toggles, and catch a popup closed
    // without a pagehide (seen on tab crashes).
    useEffect(() => {
        if (!entry) return;
        const observer = new MutationObserver(() => {
            if (!entry.window.closed) mirrorTheme(entry.window.document);
        });
        observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
        const poll = window.setInterval(() => { if (entry.window.closed) gone(entry.window); }, 1000);
        return () => {
            observer.disconnect();
            window.clearInterval(poll);
        };
    }, [entry, gone]);

    useEffect(() => {
        const open = entryRef.current;
        if (open && !open.window.closed) open.window.document.title = windowTitle(title);
    }, [title]);

    // The app going away takes its popup with it.
    useEffect(() => () => {
        const open = entryRef.current;
        if (open && !open.window.closed) {
            try { open.window.close(); } catch { /* ignore */ }
        }
    }, []);

    return { mountNode: entry?.mountNode ?? null, detach, place, attach };
}
