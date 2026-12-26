# Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
# This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
# If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
# you can obtain one at http://mozilla.org/MPL/2.0/.
# SPDX-License-Identifier: MPL-2.0
"""A player's backend: one ``expert_backend.main`` process behind a Unix socket.

Each worker gets its own overflow-graph folder (``COSTUDY4GRID_OVERFLOW_DIR``)
and runs locked down (``COSTUDY4GRID_LOCKDOWN=1``), and it raises its own
``oom_score_adj``. Under memory pressure the kernel then kills a worker (one
player's study), never the gateway.
"""
from __future__ import annotations

import asyncio
import logging
import os
import secrets
import shutil
import signal
import subprocess
import sys
from pathlib import Path

import httpx

logger = logging.getLogger(__name__)

READY_PATH = "/api/models"


class WorkerStartError(RuntimeError):
    """The worker process exited or never answered while starting."""


def _process_tree(pid: int) -> list[int]:
    out, todo = [], [pid]
    while todo:
        p = todo.pop()
        out.append(p)
        try:
            with open(f"/proc/{p}/task/{p}/children", encoding="utf-8") as f:
                todo.extend(int(c) for c in f.read().split())
        except OSError:
            continue
    return out


def process_rss_mb(pid: int) -> float | None:
    """RSS of ``pid`` and its children (graphviz ``dot``…), in MB; None off Linux."""
    total, seen = 0, False
    for p in _process_tree(pid):
        try:
            with open(f"/proc/{p}/status", encoding="utf-8") as f:
                for line in f:
                    if line.startswith("VmRSS:"):
                        total += int(line.split()[1])
                        seen = True
                        break
        except (OSError, ValueError):
            continue
    return total / 1024 if seen else None


class Worker:
    """What the pool needs from a worker; :class:`ProcessWorker` is the real one."""

    id: str
    client: httpx.AsyncClient

    def __init__(self) -> None:
        self.inflight = 0
        self._ready: asyncio.Task[None] | None = None

    async def wait_ready(self, timeout: float = 180.0) -> None:
        """Wait (once, shared by every caller) until the worker answers."""
        if self._ready is None:
            self._ready = asyncio.ensure_future(self._probe(timeout))
        await asyncio.shield(self._ready)

    async def _probe(self, timeout: float) -> None:
        loop = asyncio.get_running_loop()
        deadline = loop.time() + timeout
        while True:
            if not self.alive():
                raise WorkerStartError(f"worker {self.id} exited while starting")
            try:
                if (await self.client.get(READY_PATH)).status_code == 200:
                    return
            except httpx.TransportError:
                pass
            if loop.time() > deadline:
                raise WorkerStartError(f"worker {self.id} not ready after {timeout:.0f}s")
            await asyncio.sleep(0.2)

    def alive(self) -> bool:
        return True

    def rss_mb(self) -> float | None:
        return None

    async def stop(self) -> None:
        await self.client.aclose()


class ProcessWorker(Worker):
    """``python -m expert_backend.gateway.worker --uds <run_dir>/<id>.sock``.

    ``module`` swaps the worker program (the tests start a small stub app).
    """

    # How long a stopping worker gets after SIGTERM before SIGKILL.
    STOP_TIMEOUT_S = 15.0

    def __init__(self, run_dir: Path, cwd: Path, python: str = sys.executable,
                 module: str = "expert_backend.gateway.worker") -> None:
        super().__init__()
        self.id = secrets.token_hex(4)
        # Keep this path short: Unix socket paths are limited to ~108 bytes.
        self.socket = run_dir / f"{self.id}.sock"
        self.home = run_dir / self.id
        env = {
            **os.environ,
            "COSTUDY4GRID_LOCKDOWN": "1",
            "COSTUDY4GRID_OVERFLOW_DIR": str(self.home / "Overflow_Graph"),
            # The gateway serves the SPA; a worker never does.
            "COSTUDY4GRID_FRONTEND_DIST": str(self.home / "no-frontend"),
        }
        env.setdefault("MALLOC_ARENA_MAX", "2")
        env.setdefault("EXPERT_OP4GRID_REASSESSMENT_PARALLEL", "0")
        # A player is admitted on the memory of one process
        env.setdefault("COSTUDY4GRID_SIMULATION_HELPERS", "0")
        self.proc = subprocess.Popen(
            [python, "-m", module, "--uds", str(self.socket)],
            cwd=str(cwd), env=env, start_new_session=True,
        )
        self.client = httpx.AsyncClient(
            transport=httpx.AsyncHTTPTransport(uds=str(self.socket)),
            base_url="http://worker", timeout=httpx.Timeout(None, connect=10.0),
        )
        logger.info("worker %s started (pid %d)", self.id, self.proc.pid)

    @property
    def pid(self) -> int:
        return self.proc.pid

    def alive(self) -> bool:
        return self.proc.poll() is None

    def rss_mb(self) -> float | None:
        return process_rss_mb(self.proc.pid) if self.alive() else None

    async def stop(self) -> None:
        await self.client.aclose()
        if self.alive():
            try:
                os.killpg(self.proc.pid, signal.SIGTERM)
            except ProcessLookupError:
                pass
            try:
                await asyncio.to_thread(self.proc.wait, self.STOP_TIMEOUT_S)
            except subprocess.TimeoutExpired:
                try:
                    os.killpg(self.proc.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                await asyncio.to_thread(self.proc.wait)
        self.socket.unlink(missing_ok=True)
        shutil.rmtree(self.home, ignore_errors=True)
        logger.info("worker %s stopped", self.id)
