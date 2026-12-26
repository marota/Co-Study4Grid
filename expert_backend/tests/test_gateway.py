# Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
# This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
# If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
# you can obtain one at http://mozilla.org/MPL/2.0/.
# SPDX-License-Identifier: MPL-2.0
"""Multi-player gateway (``expert_backend/gateway``): seats, routing, isolation.

The unit tests run the gateway in process with stub workers served through
``httpx.ASGITransport``. The last test starts real worker processes on Unix
sockets behind a live gateway, to check what only a real stream shows: the
first NDJSON event arrives before the stream ends.
"""
from __future__ import annotations

import asyncio
import http.client
import json
import os
import shutil
import socket
import sys
import tempfile
import threading
import time
import uuid
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from expert_backend.gateway.app import GatewaySettings, create_app
from expert_backend.gateway.capacity import Capacity
from expert_backend.gateway.pool import ServerFull, WorkerPool
from expert_backend.gateway.workers import ProcessWorker, Worker, WorkerStartError
from expert_backend.tests.gateway_stub_worker import make_stub_app

REPO = Path(__file__).resolve().parents[2]


def sid() -> str:
    return str(uuid.uuid4())


class FakeWorker(Worker):
    """A worker served in process; ``dead`` / ``rss`` let a test break it."""

    created = 0

    def __init__(self, ready: bool = True) -> None:
        super().__init__()
        FakeWorker.created += 1
        self.id = f"w{FakeWorker.created}"
        self.dead = False
        self.stopped = False
        self.rss: float | None = None
        app = make_stub_app(self.id)
        if not ready:
            app.router.routes = [r for r in app.router.routes if getattr(r, "path", "") != "/api/models"]
        self.client = httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://worker")

    def alive(self) -> bool:
        return not (self.dead or self.stopped)

    def rss_mb(self) -> float | None:
        return self.rss

    async def stop(self) -> None:
        self.stopped = True
        await self.client.aclose()


class Clock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


@pytest.fixture
def project_root(tmp_path: Path) -> Path:
    (tmp_path / "config.default.json").write_text(json.dumps({"monitoring_factor": 0.95, "min_pst": 1.0}))
    return tmp_path


def make_gateway(project_root: Path, *, budget_mb: int = 100_000, reservation_mb: int | None = 1000,
                 warm: int = 1, max_players: int = 0, clock: Clock | None = None,
                 workers: list[FakeWorker] | None = None) -> tuple[TestClient, WorkerPool]:
    made = workers if workers is not None else []

    def factory() -> FakeWorker:
        w = FakeWorker()
        made.append(w)
        return w

    pool = WorkerPool(
        factory,
        Capacity(budget_mb=budget_mb, headroom_mb=0, spare_mb=0, fixed_reservation_mb=reservation_mb),
        warm=warm, idle_timeout_s=300, max_players=max_players,
        **({"clock": clock} if clock else {}),
    )
    settings = GatewaySettings(project_root=project_root, frontend_dist=None, housekeeping_s=3600)
    return TestClient(create_app(settings, pool)), pool


def load_study(client: TestClient, player: str, network: str = "data/grid/network.xiidm") -> httpx.Response:
    return client.post(f"/s/{player}/api/config", json={"network_path": network, "action_file_path": "a.json"})


# -- routing ---------------------------------------------------------------------

def test_a_tab_without_a_study_reads_like_a_fresh_backend(project_root):
    client, pool = make_gateway(project_root)
    a = sid()
    with client:
        early = client.get(f"/s/{a}/api/whoami")
        assert early.status_code == 200 and early.json()["network"] is None
        assert pool.status()["players"] == 0, "a read takes no seat"
        assert client.post(f"/s/{a}/api/simulate-manual-action", json={}).json()["code"] == "SESSION_EXPIRED"


def test_a_seat_that_ended_is_told_so_and_never_cached(project_root):
    client, _ = make_gateway(project_root)
    a = sid()
    with client:
        load_study(client, a)
        client.post(f"/s/{a}/gw/release")
        r = client.get(f"/s/{a}/api/branches")
        assert client.get(f"/s/{a}/api/models").status_code == 200, "stateless reads still work"
    assert r.status_code == 410 and r.json()["code"] == "SESSION_EXPIRED"
    assert r.headers["cache-control"] == "no-store"


def test_invalid_session_id_is_rejected(project_root):
    client, _ = make_gateway(project_root)
    with client:
        r = client.get("/s/not-a-session/api/whoami")
    assert r.status_code == 400
    assert r.json()["code"] == "BAD_REQUEST"


def test_each_study_load_gets_a_fresh_worker(project_root):
    workers: list[FakeWorker] = []
    client, _ = make_gateway(project_root, workers=workers)
    a = sid()
    with client:
        first_id = load_study(client, a, "data/one/network.xiidm").json()["worker"]
        first = client.get(f"/s/{a}/api/whoami").json()
        assert (first["worker"], first["network"]) == (first_id, "data/one/network.xiidm")
        second_id = load_study(client, a, "data/two/network.xiidm").json()["worker"]
        second = client.get(f"/s/{a}/api/whoami").json()
        assert second_id != first_id
        assert (second["worker"], second["network"]) == (second_id, "data/two/network.xiidm")
        previous = next(w for w in workers if w.id == first_id)
        deadline = time.time() + 5
        while not previous.stopped and time.time() < deadline:
            time.sleep(0.02)
    assert previous.stopped, "the previous study's worker is stopped"


def test_two_players_on_different_networks_never_cross(project_root):
    client, _ = make_gateway(project_root)
    a, b = sid(), sid()
    with client:
        load_study(client, a, "data/france/network.xiidm")
        load_study(client, b, "data/europe/network.xiidm")
        wa = client.get(f"/s/{a}/api/whoami").json()
        wb = client.get(f"/s/{b}/api/whoami").json()
    assert wa["worker"] != wb["worker"]
    assert wa["network"] == "data/france/network.xiidm"
    assert wb["network"] == "data/europe/network.xiidm"


def test_worker_errors_and_bodies_pass_through(project_root):
    client, _ = make_gateway(project_root)
    a = sid()
    with client:
        load_study(client, a)
        busy = client.get(f"/s/{a}/api/busy")
        step2 = client.post(f"/s/{a}/api/run-analysis-step2", json={})
        echoed = client.get(f"/s/{a}/api/whoami", headers={"accept-encoding": "br"}).json()
    assert echoed["accept_encoding"] == "br", "the client's own Accept-Encoding reaches the worker"
    assert busy.status_code == 409 and busy.json()["code"] == "STUDY_BUSY"
    assert [json.loads(line)["type"] for line in step2.text.splitlines()] == ["pdf", "result"]


def test_models_are_answered_before_a_study(project_root):
    client, _ = make_gateway(project_root)
    with client:
        r = client.get(f"/s/{sid()}/api/models")
    assert r.status_code == 200 and r.json()["models"][0]["name"] == "expert"


def test_config_without_network_path_is_refused(project_root):
    client, pool = make_gateway(project_root)
    with client:
        r = client.post(f"/s/{sid()}/api/config", content=b"not json")
        assert pool.status()["players"] == 0
    assert r.status_code == 422 and r.json()["code"] == "VALIDATION"


def test_unprefixed_api_points_at_the_session_prefix(project_root):
    client, _ = make_gateway(project_root)
    with client:
        r = client.get("/api/branches")
    assert r.status_code == 404 and "/s/<session-id>/" in r.json()["detail"]


def test_responses_keep_the_session_id_on_site(project_root):
    client, _ = make_gateway(project_root)
    with client:
        r = client.get("/gw/status")
    assert r.headers["referrer-policy"] == "same-origin"


# -- what the gateway answers itself ---------------------------------------------

def test_user_config_is_per_player(project_root):
    client, _ = make_gateway(project_root)
    a, b = sid(), sid()
    with client:
        assert client.get(f"/s/{a}/api/user-config").json()["monitoring_factor"] == 0.95
        assert client.post(f"/s/{a}/api/user-config", json={"monitoring_factor": 0.8}).status_code == 200
        assert client.get(f"/s/{a}/api/user-config").json()["monitoring_factor"] == 0.8
        assert client.get(f"/s/{b}/api/user-config").json()["monitoring_factor"] == 0.95
    assert json.loads((project_root / "config.json").read_text())["monitoring_factor"] == 0.95, \
        "the bundled config is copied once and never rewritten by a player"


def test_config_file_path_is_read_only(project_root):
    client, _ = make_gateway(project_root)
    with client:
        assert client.get(f"/s/{sid()}/api/config-file-path").status_code == 200
        r = client.post(f"/s/{sid()}/api/config-file-path", json={"path": "/etc/passwd"})
    assert r.status_code == 403 and r.json()["code"] == "LOCKED_DOWN"


def test_game_routes_are_served_by_the_gateway(project_root, monkeypatch, tmp_path):
    monkeypatch.setenv("COSTUDY4GRID_GAME_SOLUTIONS_DIR", str(tmp_path / "solutions"))
    client, pool = make_gateway(project_root)
    with client:
        r = client.get(f"/s/{sid()}/api/game/player-sessions", params={"player": "ada"})
        assert pool.status()["players"] == 0
    assert r.status_code == 200 and r.json()["session_count"] == 0


def test_session_records_are_written_by_the_gateway(project_root, monkeypatch, tmp_path):
    monkeypatch.setenv("COSTUDY4GRID_GAME_SESSIONS_DIR", str(tmp_path / "sessions"))
    client, pool = make_gateway(project_root)
    record = {"session_id": sid(), "player": "ada", "session_name": "s1", "version": 1,
              "status": "in_progress", "n_studies_committed": 1, "n_studies_total": 2,
              "session_log": {}, "interaction_log": []}
    with client:
        r = client.post(f"/s/{sid()}/api/game/session-record", json=record)
        assert pool.status()["players"] == 0
    assert r.status_code == 200 and r.json()["stored"] is True
    assert len(list((tmp_path / "sessions").glob("ada/*.json"))) == 1


# -- seats -----------------------------------------------------------------------

def test_server_full_when_memory_runs_out(project_root):
    client, _ = make_gateway(project_root, budget_mb=2500, reservation_mb=2000)
    a, b = sid(), sid()
    with client:
        assert load_study(client, a).status_code == 200
        full = load_study(client, b)
        assert full.status_code == 503 and full.json()["code"] == "SERVER_FULL"
        assert full.headers["cache-control"] == "no-store"
        assert load_study(client, a).status_code == 200, "a seated player can always load the next study"
        assert client.post(f"/s/{a}/gw/release").json() == {"released": True}
        assert load_study(client, b).status_code == 200


def test_reservation_follows_the_network_size(tmp_path):
    (tmp_path / "small.xiidm").write_bytes(b"x")
    big = tmp_path / "big.xiidm"
    with open(big, "wb") as f:
        f.truncate(20 * 1024 * 1024)
    capacity = Capacity(budget_mb=8000, headroom_mb=0, spare_mb=0, root=tmp_path)
    assert capacity.reservation_mb("small.xiidm") == 1800
    assert capacity.reservation_mb("big.xiidm") == 5300
    assert capacity.admits(1800, 5300, spares=0)
    assert not capacity.admits(1800 + 1800, 5300, spares=0)


def test_seats_left_depend_on_the_grid_and_count_your_own_seat(project_root, tmp_path):
    client, _ = make_gateway(project_root, budget_mb=5000, reservation_mb=1000, max_players=4)
    a, b = sid(), sid()
    with client:
        assert client.get(f"/s/{a}/gw/seats", params={"network_path": "n.xiidm"}).json() == {
            "players": 0, "seats_left": 4, "seated": False}, "max_players caps the memory's 5"
        load_study(client, a)
        assert client.get(f"/s/{b}/gw/seats").json() == {"players": 1, "seats_left": 3, "seated": False}
        assert client.get(f"/s/{a}/gw/seats").json()["seats_left"] == 4, "a's next study replaces its seat"
        assert client.get(f"/s/{a}/gw/seats").json()["seated"] is True


def test_max_players(project_root):
    client, _ = make_gateway(project_root, max_players=1)
    with client:
        assert load_study(client, sid()).status_code == 200
        assert load_study(client, sid()).json()["code"] == "SERVER_FULL"


def test_idle_seats_are_freed_and_heartbeats_keep_them(project_root):
    clock = Clock()
    client, pool = make_gateway(project_root, clock=clock)
    a, b = sid(), sid()
    with client:
        load_study(client, a)
        load_study(client, b)
        clock.now += 200
        assert client.post(f"/s/{a}/gw/heartbeat").json() == {"seated": True}
        clock.now += 200
        freed = client.portal.call(pool.sweep)
        assert freed == [b]
        assert client.get(f"/s/{a}/api/whoami").status_code == 200
        assert client.get(f"/s/{b}/api/whoami").json()["code"] == "SESSION_EXPIRED"
        assert client.post(f"/s/{b}/gw/heartbeat").json() == {"seated": False}


def test_a_dead_worker_ends_only_its_player(project_root):
    workers: list[FakeWorker] = []
    client, pool = make_gateway(project_root, workers=workers)
    a, b = sid(), sid()
    with client:
        load_study(client, a)
        load_study(client, b)
        wa = client.get(f"/s/{a}/api/whoami").json()["worker"]
        next(w for w in workers if w.id == wa).dead = True
        assert client.get(f"/s/{a}/api/whoami").json()["code"] == "SESSION_EXPIRED"
        assert client.get(f"/s/{b}/api/whoami").status_code == 200
        assert pool.status()["players"] == 1


def test_watchdog_stops_a_worker_over_its_memory(project_root):
    workers: list[FakeWorker] = []
    client, pool = make_gateway(project_root, workers=workers, reservation_mb=1000)
    a = sid()
    with client:
        load_study(client, a)
        wa = client.get(f"/s/{a}/api/whoami").json()["worker"]
        next(w for w in workers if w.id == wa).rss = 1600.0
        assert client.portal.call(pool.sweep) == [a]
        assert pool.status()["players"] == 0


def test_status_counts_players_and_memory(project_root):
    client, _ = make_gateway(project_root, budget_mb=10_000, reservation_mb=1500)
    with client:
        load_study(client, sid())
        status = client.get("/gw/status").json()
    assert status["players"] == 1
    assert status["memory_reserved_mb"] == 1500
    assert status["memory_available_mb"] == 8500


def test_a_worker_that_never_starts_frees_the_seat():
    async def scenario() -> None:
        pool = WorkerPool(lambda: FakeWorker(ready=False), Capacity(budget_mb=10_000, headroom_mb=0),
                          warm=0, ready_timeout_s=0.3)
        with pytest.raises(WorkerStartError):
            await pool.bind(sid(), "net.xiidm")
        assert pool.status()["players"] == 0
        await pool.stop_all()

    asyncio.run(scenario())


def test_server_full_is_raised_by_the_pool():
    async def scenario() -> None:
        pool = WorkerPool(FakeWorker, Capacity(budget_mb=1000, headroom_mb=0, spare_mb=0,
                                               fixed_reservation_mb=800), warm=0)
        await pool.bind(sid(), "net.xiidm")
        with pytest.raises(ServerFull):
            await pool.bind(sid(), "net.xiidm")
        await pool.stop_all()

    asyncio.run(scenario())


# -- real worker processes behind a live gateway ---------------------------------

def _free_socket() -> socket.socket:
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.bind(("127.0.0.1", 0))
    return sock


@pytest.fixture
def live_gateway(project_root, monkeypatch):
    import uvicorn

    monkeypatch.delenv("COSTUDY4GRID_SIMULATION_HELPERS")  # set by conftest: here, the gateway's own
    # A short directory: Unix socket paths are limited to ~108 bytes.
    run_dir = Path(tempfile.mkdtemp(prefix="cs4g-t-"))
    pool = WorkerPool(
        lambda: ProcessWorker(run_dir, REPO, python=sys.executable,
                              module="expert_backend.tests.gateway_stub_worker"),
        Capacity(budget_mb=100_000, headroom_mb=0, fixed_reservation_mb=1000), warm=1,
    )
    app = create_app(GatewaySettings(project_root=project_root, run_dir=run_dir, frontend_dist=None,
                                     housekeeping_s=3600), pool)
    sock = _free_socket()
    server = uvicorn.Server(uvicorn.Config(app, log_level="warning"))
    thread = threading.Thread(target=server.run, kwargs={"sockets": [sock]}, daemon=True)
    thread.start()
    deadline = time.time() + 20
    while not server.started and time.time() < deadline:
        time.sleep(0.05)
    try:
        yield f"http://127.0.0.1:{sock.getsockname()[1]}", pool
    finally:
        server.should_exit = True
        thread.join(30)
        sock.close()
        shutil.rmtree(run_dir, ignore_errors=True)


def test_live_streams_are_relayed_as_they_come(live_gateway):
    base, pool = live_gateway
    a, b = sid(), sid()
    with httpx.Client(base_url=base, timeout=60, trust_env=False) as c:
        assert c.post(f"/s/{a}/api/config", json={"network_path": "n.xiidm"}).status_code == 200
        assert c.post(f"/s/{b}/api/config", json={"network_path": "n.xiidm"}).status_code == 200
        wa, wb = c.get(f"/s/{a}/api/whoami").json(), c.get(f"/s/{b}/api/whoami").json()
        assert wa["pid"] != wb["pid"], "each player has their own process"
        assert wa["overflow_dir"] != wb["overflow_dir"], "and their own overflow-graph folder"
        assert wa["helpers"] == "0", "no other process out of their memory reservation"

        arrivals = []
        t0 = time.perf_counter()
        with c.stream("POST", f"/s/{a}/api/run-analysis-step2", json={}) as r:
            for line in r.iter_lines():
                if line:
                    arrivals.append((json.loads(line)["type"], time.perf_counter() - t0))
        assert [t for t, _ in arrivals] == ["pdf", "result"]
        assert arrivals[1][1] - arrivals[0][1] > 1.0, "the first event is not held back until the end"

        gz = c.get(f"/s/{a}/api/gzipped", headers={"accept-encoding": "gzip"})
        assert gz.headers["content-encoding"] == "gzip" and gz.text.startswith("<svg>")

        # A client that asks for no compression is not sent any.
        host, port = base.removeprefix("http://").split(":")
        conn = http.client.HTTPConnection(host, int(port), timeout=30)
        conn.putrequest("GET", f"/s/{a}/api/whoami", skip_accept_encoding=True)
        conn.endheaders()
        assert json.loads(conn.getresponse().read())["accept_encoding"] == "identity"
        conn.close()

        assert c.post(f"/s/{a}/gw/release").json() == {"released": True}
        deadline = time.time() + 20
        while time.time() < deadline:
            try:
                os.kill(wa["pid"], 0)
            except ProcessLookupError:
                break
            time.sleep(0.1)
        else:
            pytest.fail("a released worker's process is stopped")
        assert c.get(f"/s/{a}/api/whoami").status_code == 410
        assert c.get(f"/s/{b}/api/whoami").status_code == 200
