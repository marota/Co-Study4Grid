# Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
# This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
# If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
# you can obtain one at http://mozilla.org/MPL/2.0/.
# SPDX-License-Identifier: MPL-2.0
# This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

"""State-table HTTP route — the *Table* of each tab.

Registered on the app via :func:`install_state_table_routes`, kept out of
``main.py`` for the module-size ceiling. Rows: ``services/state_tables``.
"""
from __future__ import annotations

import logging
from typing import Literal

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import Response
from pydantic import BaseModel

from expert_backend.services.api_errors import CODE_ACTION_RESULT_UNAVAILABLE, AppHTTPException
from expert_backend.services.diagram_mixin import ActionResultUnavailableError
from expert_backend.services.gzip_response import maybe_gzip_json
from expert_backend.services.network_service import network_service
from expert_backend.services.recommender_service import recommender_service
from expert_backend.services.state_tables.context_tables import context_table

logger = logging.getLogger(__name__)

_NO_STUDY_DETAIL = "No network loaded — load a study first."
#: The views each state has a table for, its first one the default.
STATE_VIEWS = {
    "context": ("injections", "consignations"),
    "n": ("flows", "injections"),
    "contingency": ("flows", "injections"),
    "action": ("flows", "injections"),
}


class StateTableRequest(BaseModel):
    state: Literal["context", "n", "contingency", "action"]
    #: The state's first view when left out.
    view: Literal["flows", "injections", "consignations"] | None = None
    #: The contingency, for the ``contingency`` state.
    disconnected_elements: list[str] = []
    #: The action, for the ``action`` state.
    action_id: str | None = None


def _checked_view(request: StateTableRequest) -> str:
    """The view asked for, once the request names an existing table."""
    views = STATE_VIEWS[request.state]
    view = request.view or views[0]
    if view not in views:
        raise HTTPException(status_code=400, detail=f"The {request.state} state has no {view} table.")
    if request.state == "contingency" and not request.disconnected_elements:
        raise HTTPException(status_code=400, detail="The contingency table needs its disconnected elements.")
    if request.state == "action" and not request.action_id:
        raise HTTPException(status_code=400, detail="The action table needs its action.")
    return view


def install_state_table_routes(app: FastAPI) -> None:
    """Register ``POST /api/state-table`` on ``app`` (call once at import)."""

    @app.post("/api/state-table")
    def get_state_table(request: StateTableRequest, http_request: Request) -> Response:
        """Every branch (``flows``) or every injection (``injections``) of a
        state — N, N-1 beside N, an action's beside N-1 — or, for the Context
        tab, the situation's ``injections`` and ``consignations``. Same
        ``ACTION_RESULT_UNAVAILABLE`` as the action diagram when the backend
        holds no simulated state for the action."""
        view = _checked_view(request)
        if network_service.network is None:
            raise HTTPException(status_code=404, detail=_NO_STUDY_DETAIL)
        if request.state == "context":
            table = context_table(view)
            if table is None:
                raise HTTPException(status_code=404, detail=_NO_STUDY_DETAIL)
            return maybe_gzip_json(table, http_request)
        try:
            table = recommender_service.get_state_table(
                request.state, view, request.disconnected_elements, request.action_id)
        except ActionResultUnavailableError as e:
            logger.info("state-table: %s", e)
            raise AppHTTPException(status_code=400, detail=str(e), code=CODE_ACTION_RESULT_UNAVAILABLE)
        return maybe_gzip_json(table, http_request)
