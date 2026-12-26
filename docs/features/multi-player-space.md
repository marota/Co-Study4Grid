# Several players on one Space (multi-player gateway)

Several people can play the Game Mode on one HuggingFace Space at the same time,
each on their own network, settings and analysis. The backend
(`expert_backend.main`) still holds one study per process, in module-level
singletons. The **multi-player gateway** (`expert_backend/gateway/`) runs one such
process per player and routes each browser tab to its own process.

Design, measurements and the options it was chosen over (in-process sessions,
per-session state on a shared network, a fleet of Spaces):
[`../architecture/multi-player-space-design.md`](../architecture/multi-player-space-design.md).

## What a player sees

- **Their own game.** Players can be on different sets, networks and settings.
  Nothing one player does (study load, Settings, analysis, overflow graph)
  reaches another. The Space used to share one study between everyone, so a
  second player's study load replaced the first player's game
  (`scripts/game_mode/repro_two_player_interference.py`).
- **The seats left, on the start screen.** Under *Start session*,
  `GameSeatsLine` shows the seats left for the selected set
  ("🪑 3 seats left for this set (2 players on the server)"), re-read every 15 s.
  When none is left, the line turns red and suggests retrying later or
  *Duplicate this Space*.
- **A full server.** A study load that does not fit answers `503 SERVER_FULL`.
  The game shows its message on the load-failure screen, with **Retry**.
- **A seat that ends mid-study.** A seat can end on inactivity, a server
  restart, or the player's process running out of memory. The game then
  reloads the current study with the time that was left on the timer, and
  says so in a banner (`GameSeatNotice`). The simulated and starred actions
  are gone with the process, so the banner asks to redo them.

On the free tier (2 vCPU / 16 GB): up to **8** players on the French grids (High,
France 2025), **2** on the pan-European grid (Medium), or a mix (e.g. 1 European
+ 4 French).

## How it works

```
 browser tab (VITE_MULTI_SESSION=1)          Space container, port 7860
 ──────────────────────────────────          ───────────────────────────────────────────
 API_BASE_URL = "/s/<session id>"   ──HTTP─▶ gateway: python -m expert_backend.gateway
   /s/<sid>/api/…                              ├─ /                       built SPA
   /s/<sid>/results/pdf/… (iframe)             ├─ /gw/status              players, memory
   /s/<sid>/gw/heartbeat|release|seats         ├─ /s/<sid>/gw/*           seat keep-alive / release / seats
                                               ├─ /s/<sid>/api/game/*     shared solution base (one writer)
                                               ├─ /s/<sid>/api/user-config  this player's settings (in memory)
                                               ├─ /s/<sid>/api/config-file-path  read-only
                                               └─ /s/<sid>/<anything else> ──▶ that player's worker
                                                    = uvicorn expert_backend.main:app on a Unix socket,
                                                      own Overflow_Graph/, LOCKDOWN, MALLOC_ARENA_MAX=2
                                                  + one warm spare worker (imports done, no study)
```

### The session id

- `frontend/src/utils/playerSession.ts` makes a random v4 UUID at each page
  load, kept in memory only. A duplicated tab (which copies `sessionStorage`)
  gets its own seat, and a reload starts the game over anyway.
- `api.ts` puts every request under `/s/<id>/`, the overflow viewer's iframe
  included. It travels in the URL path, not a cookie, so it also works inside
  the huggingface.co iframe, where third-party cookies are blocked.
- The gateway accepts only lowercase UUIDs (`400` otherwise). Every response
  carries `Referrer-Policy: same-origin`, so the id never leaves the site.

### Seats and workers (`gateway/pool.py`)

- **A seat** binds a session id to one worker process. It is taken at the
  tab's first `POST /api/config`.
- **A fresh worker at every study load.** `/api/config` wipes the study anyway,
  and a backend process's memory only grows from study to study (+1.9 GB over
  six French studies) until the process ends.
  - The gateway binds a warm spare **before** forwarding the request: the
    Context tab polls `/api/context-map` while `/api/config` runs.
  - It starts the next spare.
  - It stops the previous worker once its in-flight responses are done (at
    most 120 s).
- **Before its first study**, a tab's GETs are answered by a warm worker, as a
  fresh backend would answer them (e.g. a 404 "no study yet" for the Context
  tab's early poll). Its other requests get `410`.
- **A seat ends** in any of these cases:
  - the tab is closed (`navigator.sendBeacon` to `gw/release` on `pagehide`);
  - no request or heartbeat arrives for `COSTUDY4GRID_IDLE_TIMEOUT_S` (300 s);
  - its worker died;
  - its worker uses more than 1.5× its reservation.

  The housekeeping sweep runs every 30 s. A request from an ended seat gets
  `410 SESSION_EXPIRED`. Stateless `GET /api/models` is still answered, by a
  warm worker.
- **Workers raise their own `oom_score_adj`** (`gateway/worker.py`). Under
  memory pressure the kernel kills one player's worker, never the gateway.

### Capacity (`gateway/capacity.py`)

- **Budget** = the container's memory limit (cgroup v2 `memory.max`, else
  cgroup v1, else the RAM, else 16 GB), minus `COSTUDY4GRID_MEMORY_HEADROOM_MB`
  (1536), minus 400 MB per warm worker.
- **A player's reservation** = 265 MB per MiB of their network file (a zipped
  one counted ×10), at least 1.8 GB. That gives 1.8 GB for the French grids
  and 5.8 GB for the pan-European one, which covers the worst study peaks
  measured.
- A study load is admitted while the other seats' reservations plus its own
  fit in the budget, and while `COSTUDY4GRID_MAX_PLAYERS` (if set) allows it.
- `GET /s/<sid>/gw/seats?network_path=…` → `{players, seats_left, seated}`
  (`WorkerPool.seats_left`). It counts the asking tab's own seat as free,
  because its next study load replaces it.

### Errors

| Status / code | When | The game |
|---|---|---|
| `503 SERVER_FULL` | a study load that does not fit | load-failure screen + Retry |
| `410 SESSION_EXPIRED` | a request from a seat that ended, or whose worker cannot be reached | reloads the study, timer resumed |
| `500 INTERNAL` | a worker that could not start | load-failure screen + Retry |
| `400 BAD_REQUEST` | a malformed session id | — |
| `404 NOT_FOUND` | `/api/*` or `/results/*` without the `/s/<sid>/` prefix | (a frontend built without `VITE_MULTI_SESSION`) |

Gateway errors carry `Cache-Control: no-store`: browsers may cache a 404 or a
410, and a cached "no study yet" once hid the Context tab.

### Frontend

- **`api.ts`**
  - `MULTI_SESSION` comes from `VITE_MULTI_SESSION=1`, and `API_BASE_URL`
    ends in `/s/<id>`.
  - An axios interceptor and the three `fetch` calls (base NAD text, step-2
    stream, simulate-and-diagram stream) call `signalSessionExpired()` on a
    `410`.
  - A successful `updateConfig` calls `noteSessionSeated()`, which re-arms
    the signal.
  - `getSeats(networkPath)` returns null outside a multi-player build.
- **`utils/playerSession.ts`**: `startSessionKeepAlive` (started in
  `main.tsx`) handles the heartbeat.
  - It sends a heartbeat every 60 s, and at once when the tab comes back into
    view.
  - A tab hidden for more than 15 min stops sending them, so its seat can go
    to someone else.
  - It sends the release beacon on `pagehide` (not for the back/forward
    cache).
  - A heartbeat answering `seated: false` after a seat signals the expiry.
- **`game/useGameSession.ts`** listens with `onSessionExpired`. While a study
  is playing, it:
  - reloads the study with `loadStudyAt(index, secondsLeft)`: the timer
    resumes, and the study keeps its start time;
  - keeps that time for a Retry after a failed reload;
  - clears the stale error toast;
  - sets `seatNotice`.

  `GameShell` shows `GameSeatNotice` until it is dismissed, the next study
  starts or the game is quit. The banner lives in the game shell because
  every study load clears the workspace's own info toasts.
- **Interaction log**: `game_study_started` carries
  `reload_reason: 'session_expired'` on such a reload (null otherwise).
- **`game/GameConfigScreen.tsx`** passes the first study's network to
  `GameSeatsLine`, or the graded set's network in France THT / Matpower mode.

## Settings

| Variable | Default | Effect |
|---|---|---|
| `VITE_MULTI_SESSION` (frontend build) | unset | `1`: session prefix, keep-alive, seats line. Set in the `Dockerfile` |
| `COSTUDY4GRID_MAX_PLAYERS` | `0` (memory decides) | hard cap on seats |
| `COSTUDY4GRID_WARM_WORKERS` | `1` | workers started ahead (~0.4 GB each), so a study load does not wait the ~3 s a worker takes to start |
| `COSTUDY4GRID_IDLE_TIMEOUT_S` | `300` | a seat with no request or heartbeat for this long ends |
| `COSTUDY4GRID_MEMORY_BUDGET_MB` | the container's limit | memory the players share |
| `COSTUDY4GRID_MEMORY_HEADROOM_MB` | `1536` | kept free for the system and the variance between studies |
| `COSTUDY4GRID_PLAYER_RESERVATION_MB` | from the network file size | one fixed reservation for every player |
| `COSTUDY4GRID_GATEWAY_RUN_DIR` | a fresh `/tmp/cs4g-*`, removed on stop | worker sockets and overflow folders (keep the path short: Unix sockets are limited to 108 bytes) |
| `COSTUDY4GRID_FRONTEND_DIST` | `frontend/dist` | the SPA the gateway serves |

Each worker also gets `COSTUDY4GRID_LOCKDOWN=1`, its own
`COSTUDY4GRID_OVERFLOW_DIR`, and, unless set, `MALLOC_ARENA_MAX=2`,
`EXPERT_OP4GRID_REASSESSMENT_PARALLEL=0` and `COSTUDY4GRID_SIMULATION_HELPERS=0`:
the processes that simulate actions beside a backend
([`parallel-action-simulation.md`](../performance/parallel-action-simulation.md))
are not in a player's memory reservation.

## Running it

On the Space, the `Dockerfile` builds the frontend with `VITE_MULTI_SESSION=1`
and its `CMD` is `python -m expert_backend.gateway --port $PORT`. Locally, from
the repo root:

```bash
(cd frontend && VITE_MULTI_SESSION=1 VITE_API_BASE_URL="" VITE_GAME_MODE=1 npx vite build)
COSTUDY4GRID_FRONTEND_DIST=frontend/dist COSTUDY4GRID_MEMORY_BUDGET_MB=16384 \
  python -m expert_backend.gateway --host 127.0.0.1 --port 7860
```

At start, the gateway copies `config.default.json` to the repo-root
`config.json` if it is missing. After that, nothing a player does writes it:
each player's Settings stay in the gateway's memory. Workers write their
overflow graphs under the run directory, removed with them.

`GET /gw/status` reports the players, the warm workers and the reserved /
available memory. The gateway logs each seat (`seat 1a2b3c4d… → worker …`,
`released`, `freed: idle`) and each worker start / stop.

To serve a single player without the gateway, as before, run
`uvicorn expert_backend.main:app` and build without `VITE_MULTI_SESSION`.
Local dev and the desktop app never use the gateway.

## Tests

- **Backend**
  - `expert_backend/tests/test_gateway.py`: stub workers in process (routing,
    a fresh worker per study, isolation of two players, seats, sweep,
    watchdog, gateway-served routes), plus a live gateway with real worker
    processes on Unix sockets (NDJSON relayed as it comes, gzip,
    Accept-Encoding).
  - `test_gateway_failures.py`: workers that never start, die mid-request,
    ignore SIGTERM; draining, housekeeping, the bounded memory of ended
    seats; settings, run directory, SPA mount, entry points.
  - `test_gateway_support.py`: budget detection, reservations, the
    per-worker overflow folder, atomic writes, `oom_score_adj`.
- **Frontend**
  - `utils/playerSession.test.ts`: session id, keep-alive, expiry signal.
  - `api.multiSession.test.ts`: the session prefix, the seats call, and the
    `410` from axios and from the `fetch` calls, re-armed by a study load.
  - `game/GameSeatsLine.test.tsx`, plus the seats cases in
    `GameConfigScreen.test.tsx`.
  - `game/useGameSession.test.ts`: reload with the time left, Retry, banner
    lifetime.
  - `game/GameShell.test.tsx`: the banner.
- **Real backend**:
  `python scripts/game_mode/repro_two_player_interference.py --url http://127.0.0.1:7860 --session-prefix`
  must exit 0 (two players on different contingencies, interleaved).
- **Measurements**: `benchmarks/bench_multi_player.py` (K players, one backend
  each, pinned to 2 CPUs).

## Limits

- **Load test pending.** The latency figures for a full server use a ×1.7
  per-vCPU estimate of the Space against a laptop; the
  `docker run --cpus 2 --memory 16g` load test is still to do.
- **No per-client cap.** One visitor can take several seats. Players at one
  event often share one public IP, so a per-IP cap would lock them out.
- **The seats line is an estimate.** It is based on the session's first
  network; a set that mixes grids may need more memory later.
- **Closing a tab in the Claude desktop app's browser pane** sent no release
  beacon in testing (navigating away did). That seat ends after the idle
  timeout instead.
