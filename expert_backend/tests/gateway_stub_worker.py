# Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
# This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
# If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
# you can obtain one at http://mozilla.org/MPL/2.0/.
# SPDX-License-Identifier: MPL-2.0
"""A stand-in for a player's backend, for the gateway tests.

``make_stub_app(name)`` is served in process by the unit tests (through
``httpx.ASGITransport``); ``python -m expert_backend.tests.gateway_stub_worker
--uds <socket>`` serves it in its own process, the way the gateway starts a
real worker. Each answer names the worker, so the tests can tell which
process a request reached.
"""
from __future__ import annotations

import argparse
import asyncio
import gzip
import json
import os

from fastapi import Body, FastAPI, Request, Response
from fastapi.responses import StreamingResponse


def make_stub_app(name: str) -> FastAPI:
    app = FastAPI()
    state: dict = {"network": None}

    @app.get("/api/models")
    def models() -> dict:
        return {"models": [{"name": "expert"}], "worker": name}

    @app.post("/api/config")
    def config(body: dict = Body(...)) -> dict:
        state["network"] = body.get("network_path")
        return {"status": "success", "worker": name}

    @app.get("/api/whoami")
    def whoami(request: Request) -> dict:
        return {"worker": name, "network": state["network"], "pid": os.getpid(),
                "overflow_dir": os.environ.get("COSTUDY4GRID_OVERFLOW_DIR"),
                "helpers": os.environ.get("COSTUDY4GRID_SIMULATION_HELPERS"),
                "accept_encoding": request.headers.get("accept-encoding")}

    @app.get("/api/busy")
    def busy() -> Response:
        return Response(json.dumps({"detail": "busy", "code": "STUDY_BUSY"}), status_code=409,
                        media_type="application/json")

    @app.get("/api/gzipped")
    def gzipped() -> Response:
        return Response(gzip.compress(b"<svg>" + b"x" * 50_000 + b"</svg>"),
                        headers={"content-encoding": "gzip"}, media_type="image/svg+xml")

    @app.post("/api/run-analysis-step2")
    async def step2() -> StreamingResponse:
        async def events():
            yield json.dumps({"type": "pdf", "worker": name}) + "\n"
            await asyncio.sleep(1.5)
            yield json.dumps({"type": "result", "worker": name}) + "\n"
        return StreamingResponse(events(), media_type="application/x-ndjson")

    return app


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--uds", required=True)
    args = ap.parse_args()
    # Misbehaving workers, for the start / stop failure tests.
    mode = os.environ.get("CS4G_STUB_MODE", "")
    if mode == "exit":
        raise SystemExit(3)
    if mode == "ignore-term":
        import signal
        import time

        signal.signal(signal.SIGTERM, signal.SIG_IGN)
        ready = os.environ.get("CS4G_STUB_READY_FILE")
        if ready:  # tells the test SIGTERM is now ignored
            open(ready, "w").close()
        time.sleep(120)
        return
    import uvicorn

    uvicorn.run(make_stub_app(f"pid{os.getpid()}"), uds=args.uds, log_level="warning")


if __name__ == "__main__":
    main()
