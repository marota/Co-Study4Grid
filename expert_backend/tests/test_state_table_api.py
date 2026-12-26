# Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
# This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
# If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
# you can obtain one at http://mozilla.org/MPL/2.0/.
# SPDX-License-Identifier: MPL-2.0
# This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

"""``POST /api/state-table`` — the *Table* of each tab. Its rows:
``test_state_tables.py``."""
from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from fastapi.testclient import TestClient

from expert_backend import state_table_api
from expert_backend.services.diagram_mixin import ActionResultUnavailableError


@pytest.fixture
def services(monkeypatch):
    """The study's service and the Context tables, stubbed; a study loaded."""
    stub = SimpleNamespace(get_state_table=MagicMock(return_value={"rows": [{"id": "L1"}]}),
                           context_table=MagicMock(return_value={"rows": [{"id": "G1"}]}),
                           network=SimpleNamespace(network=object()))
    monkeypatch.setattr(state_table_api, "recommender_service", stub)
    monkeypatch.setattr(state_table_api, "context_table", stub.context_table)
    monkeypatch.setattr(state_table_api, "network_service", stub.network)
    return stub


@pytest.fixture
def post(services):
    from expert_backend.main import app
    client = TestClient(app)
    return lambda headers=None, **body: client.post("/api/state-table", json=body, headers=headers)


@pytest.mark.parametrize("body, call", [
    ({"state": "n"}, ("n", "flows", [], None)),
    ({"state": "n", "view": "injections"}, ("n", "injections", [], None)),
    ({"state": "contingency", "disconnected_elements": ["L1", "L2"]}, ("contingency", "flows", ["L1", "L2"], None)),
    ({"state": "action", "view": "injections", "action_id": "act_1"}, ("action", "injections", [], "act_1")),
])
def test_a_state_of_the_study(post, services, body, call):
    response = post(**body)
    assert response.status_code == 200 and response.json()["rows"] == [{"id": "L1"}]
    services.get_state_table.assert_called_once_with(*call)
    services.context_table.assert_not_called()


@pytest.mark.parametrize("body, view", [
    ({"state": "context"}, "injections"), ({"state": "context", "view": "consignations"}, "consignations")])
def test_the_situation_never_waits_for_the_study(post, services, body, view):
    """Read from the Context snapshot: no variant, so no network lock."""
    assert post(**body).json()["rows"] == [{"id": "G1"}]
    services.context_table.assert_called_once_with(view)
    services.get_state_table.assert_not_called()


@pytest.mark.parametrize("body, status, code", [
    ({"state": "context", "view": "flows"}, 400, "BAD_REQUEST"),
    ({"state": "n", "view": "consignations"}, 400, "BAD_REQUEST"),
    ({"state": "contingency"}, 400, "BAD_REQUEST"),
    ({"state": "action"}, 400, "BAD_REQUEST"),
    ({"state": "overflow"}, 422, "VALIDATION"),
    ({"state": "n", "view": "losses"}, 422, "VALIDATION"),
    ({}, 422, "VALIDATION"),
])
def test_a_table_that_does_not_exist(post, services, body, status, code):
    response = post(**body)
    assert (response.status_code, response.json()["code"]) == (status, code)
    services.get_state_table.assert_not_called()
    services.context_table.assert_not_called()


def test_no_study_loaded(post, services):
    services.network.network = None
    for body in ({"state": "n"}, {"state": "context"}):
        response = post(**body)
        assert (response.status_code, response.json()["code"]) == (404, "NOT_FOUND")
    # A network, but its snapshot not captured (or failed): no Context table.
    services.network.network = object()
    services.context_table.return_value = None
    assert post(state="context").status_code == 404
    assert post(state="n").status_code == 200


def test_an_action_without_a_simulated_state_is_tagged_for_the_client(post, services):
    services.get_state_table.side_effect = ActionResultUnavailableError("no obs")
    response = post(state="action", action_id="act_1")
    assert (response.status_code, response.json()["code"]) == (400, "ACTION_RESULT_UNAVAILABLE")


def test_a_large_table_is_gzipped(post, services):
    services.get_state_table.return_value = {"rows": [{"id": f"LINE_{n}", "p_after": 1.5} for n in range(2000)]}
    response = post(headers={"accept-encoding": "gzip"}, state="n")
    assert response.headers.get("content-encoding") == "gzip" and len(response.json()["rows"]) == 2000
