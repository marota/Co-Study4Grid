# Table windows — beside the app, or floating over the visualisation

Three tables open as **table windows** (`components/FloatingWindow.tsx`):

| Window | Opened by | Name (own window / logs) |
|---|---|---|
| The **state tables** (`StateTableWindow`) — every branch and every injection of the Context, N, N-1 or after-action state ([`state-tables.md`](state-tables.md)) | the ▤ pictogram of a tab, or of an action card | `costudy4grid_state_table` |
| **Manual Selection**, once the analysis has scored actions (`ActionSearchDropdown`, `wide`) — the score tables per action type | *+ Manual Selection* | `costudy4grid_manual_selection` / `manual_selection` |
| **Combine Actions** (`CombinedActionsModal`) — Computed / Explore Pairs | *++ Combine* | `costudy4grid_combine` / `combine` |

The plain catalogue search of *+ Manual Selection* (before an analysis: type
an id, Enter) stays a dropdown under the button, closed by a click outside.

## Where they open

With the Settings' *Tables beside the app* on (the default,
`tables_beside_app` in the user config), a table window opens at once in a
browser window of its own beside the app — the network visualisation keeps
the app's window whole:

1. **In the free part of the app's screen**, when the app's window leaves
   one large enough (`MIN_FREE_AREA`, 640 × 420 px): a large screen, the
   app not maximised. The window fills the largest strip left, right, above
   or below the app (`freeAreaBesideApp`, from `screen.avail*` and the app's
   `screenX` / `outerWidth`…) — no question asked, even with a second
   screen: the table stays on the screen in use.
2. **Else on another screen**, when the desktop spans more than one
   (`screen.isExtended`), filling the screen the app is not on. The
   screens' places come from the Window Management API
   (`getScreenDetails`): the browser asks the operator once to let the app
   place windows on the screens. Read ahead at start when already allowed
   (`primeOtherScreen`), the window opens there straight away; the first
   time, it opens from the click itself (a browser lets only a click open a
   window) and moves onto the other screen once the operator has answered
   (`useDetachedWindow.place`). Refused, or in a browser without the API, it
   opens in a window on the app's screen, for the operator to drag across.

Closing that window closes the table. Its title names what it shows, and
follows a state table from one state to the next (`Co-Study4Grid — Contingency
(N-1) — table`).

Whatever the window's size, the table inside takes its whole height —
Combine's Computed Pairs table and Explore Pairs list included (the list
beside the selection chips and the Estimate / Simulate buttons); a short
window keeps a few rows in sight and scrolls the rest.

**Else floating over the network visualisation.** With the app filling its
only screen, or with the setting off, it floats over the visualisation — its whole height
and width under the tab bar (`[data-testid="visualization-content"]`), the
action feed beside it in sight. Never modal: no backdrop, the diagrams, the
feed and the cards stay live behind it; only its ✕ / *Close* closes it (not
Escape, not a click elsewhere). Its title bar moves it (some of it always
stays on screen), its bottom-right corner resizes it, and it reopens where
it was left. **⧉ Own window** moves it into a window of its own and **⇲ Back
into the app** brings it back — the content mounted once and moved between
the two (`DetachableTabHost`), never re-read.

## Beside the diagrams

- While one floats, every zoom on an element (a state table's row, a card's
  line, the Inspect field) frames it in the largest part of the diagram the
  floating windows leave in sight (`utils/diagramOcclusion.ts`,
  `useDiagrams.zoomToElement`; on the Context map, `ContextMapView`'s own
  framing).
- The floating windows and the SLD overlay come in front when touched:
  the one touched last above the others (`bringToFront`; z-index 2000,
  2002 for the front window, 2003 for the SLD) — under the modals (Settings,
  confirmations) and the toasts.
- A tooltip of the Manual Selection score tables shows in the window it was
  hovered in.

## Logs

`state_table_detached` / `state_table_attached` (`auto: true` when it
opened beside the app by itself) and `table_window_moved` (`window`,
`detached`, `auto`) for Manual Selection and Combine; `view_state` carries
`tables_beside_app` and `other_screen`
([`interaction-logging.md`](interaction-logging.md)).

## Code

`components/FloatingWindow.tsx` (the frame: geometry, title-bar drag, own
window, the zoom's no-go rectangle, front order; `WindowToggleButton`),
`hooks/useDetachedWindow.ts` (the popup document — the viz tabs' detach,
for one element), `utils/screens.ts` (the free area beside the app, the other screen, the preference),
`utils/diagramOcclusion.ts`. Tests: `FloatingWindow.test.tsx`,
`screens.test.ts`, `diagramOcclusion.test.ts`, and each table's own.
