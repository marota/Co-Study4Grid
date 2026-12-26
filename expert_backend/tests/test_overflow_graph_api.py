# Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
# This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
# If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
# you can obtain one at http://mozilla.org/MPL/2.0/.
# SPDX-License-Identifier: MPL-2.0

"""The overflow graph as JSON (``GET /api/overflow-graph``) — the data the
Geo view draws over the N-1 network diagram."""
from __future__ import annotations

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from expert_backend.main import app
from expert_backend.services.overflow_graph_model import overflow_graph_payload

MODEL = {
    "nodes": [
        {"name": "VL_a", "attrs": {"label": "virtual_a 225kV", "prod_or_load": "load", "value": "-12.5",
                                   "on_constrained_path": "True", "is_hub": "False"}},
        {"name": "VL_b", "attrs": {"label": "\\N", "prod_or_load": "prod", "value": "40",
                                   "is_hub": "True", "in_red_loop": "True"}},
        {"name": "VL_c", "attrs": {"label": "Piquage A /\\nB 225kV"}},
        {"name": "__GRID_SOURCE__", "attrs": {}},
    ],
    "edges": [
        {"id": "edge1", "source": "VL_a", "target": "VL_b", "attrs": {
            "name": "line_ab", "capacity": "-533.0", "color": "black:yellow:black",
            "label": "-533 <BR/>  <B>108%</B>  → 0%", "is_overload": "True", "is_monitored": "True",
            "on_constrained_path": "True"}},
        {"id": "edge2", "source": "VL_b", "target": "VL_c", "attrs": {
            "name": "line_bc", "capacity": "29.0", "color": "coral", "label": "29", "style": "dashed",
            "reconnection_loops": "line_bc"}},
        {"id": "edge3", "source": "__GRID_SOURCE__", "target": "VL_a", "attrs": {"name": "__GRID_SOURCE__"}},
    ],
    "layers": [
        {"key": "semantic:is_overload", "label": "Overloads", "section": "Individual entities properties",
         "swatch": "overload", "nodes": ["VL_a", "VL_b"], "edges": ["edge1"]},
        {"key": "color:coral", "label": "Positive", "section": "Flow redispatch values",
         "swatch": "coral", "nodes": ["VL_b", "VL_c", "__GRID_SOURCE__"], "edges": ["edge2", "edge3"]},
    ],
}


def _html(model: dict = MODEL) -> str:
    return (
        "<!doctype html><html><body><svg></svg>"
        f"<script>\nconst MODEL = {json.dumps(model)};\n</script></body></html>"
    )


def test_nodes_are_voltage_levels_named_like_the_app() -> None:
    payload = overflow_graph_payload(_html(), {"VL_a": "Piquage GIEN / TABARDERIE 225kV"})
    nodes = {n["id"]: n for n in payload["nodes"]}
    assert set(nodes) == {"VL_a", "VL_b", "VL_c"}  # no grid source
    assert nodes["VL_a"]["name"] == "Piquage GIEN / TABARDERIE 225kV"
    assert nodes["VL_b"]["name"] == "VL_b"  # graphviz "\N" = the node's id
    assert nodes["VL_c"]["name"] == "Piquage A / B 225kV"
    assert nodes["VL_a"]["value"] == -12.5 and nodes["VL_a"]["prod_or_load"] == "load"
    assert nodes["VL_a"]["on_constrained_path"] is True
    assert nodes["VL_b"]["is_hub"] is True and nodes["VL_b"]["in_red_loop"] is True


def test_edges_are_lines_with_their_report_and_flags() -> None:
    edges = {e["id"]: e for e in overflow_graph_payload(_html())["edges"]}
    assert set(edges) == {"edge1", "edge2"}
    overload = edges["edge1"]
    assert overload["line"] == "line_ab" and overload["report"] == -533.0
    assert overload["color"] == "black"
    assert overload["is_overload"] is True and overload["is_monitored"] is True
    assert (overload["loading_before"], overload["loading_after"]) == (108.0, 0.0)
    plain = edges["edge2"]
    assert plain["color"] == "coral" and plain["style"] == "dashed"
    assert plain["loading_before"] is None and plain["is_overload"] is False


def test_lines_list_the_reconnection_loops_they_are_on() -> None:
    edges = {e["id"]: e for e in overflow_graph_payload(_html())["edges"]}
    assert edges["edge2"]["reconnection_loops"] == ["line_bc"]
    assert edges["edge1"]["reconnection_loops"] == []  # no tag (alphaDeesp < 0.3.6 tags none)
    model = json.loads(json.dumps(MODEL))
    model["edges"][0]["attrs"]["reconnection_loops"] = "line_bc line_xy"
    edges = {e["id"]: e for e in overflow_graph_payload(_html(model))["edges"]}
    assert edges["edge1"]["reconnection_loops"] == ["line_bc", "line_xy"]


def test_layers_keep_their_members() -> None:
    layers = {layer["key"]: layer for layer in overflow_graph_payload(_html())["layers"]}
    assert layers["semantic:is_overload"]["edges"] == ["edge1"]
    assert layers["color:coral"]["nodes"] == ["VL_b", "VL_c"]
    assert layers["color:coral"]["edges"] == ["edge2"]
    assert layers["color:coral"]["section"] == "Flow redispatch values"


def test_no_model_no_graph() -> None:
    assert overflow_graph_payload("<html><body></body></html>") is None


# ----------------------------------------------------------------------
# Route
# ----------------------------------------------------------------------

@pytest.fixture()
def overflow_dir(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> Path:
    import expert_backend.main as backend_main

    monkeypatch.setattr(backend_main, "_OVERFLOW_DIR", tmp_path)
    return tmp_path


def test_route_serves_the_graph_of_a_file(overflow_dir: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    import expert_backend.overflow_graph_api as api

    monkeypatch.setattr(api, "overflow_node_names", lambda _service: {"VL_a": "Rousson"})
    (overflow_dir / "Overflow_x.html").write_text(_html(), encoding="utf-8")
    response = TestClient(app).get("/api/overflow-graph", params={"file": "Overflow_x.html"})
    assert response.status_code == 200
    body = response.json()
    assert {n["id"]: n["name"] for n in body["nodes"]}["VL_a"] == "Rousson"
    assert len(body["edges"]) == 2


@pytest.mark.parametrize("name", ["missing.html", "../secret.html", "Overflow_x.pdf"])
def test_route_404s_outside_overflow_html(overflow_dir: Path, name: str) -> None:
    (overflow_dir / "Overflow_x.pdf").write_bytes(b"%PDF")
    (overflow_dir.parent / "secret.html").write_text(_html(), encoding="utf-8")
    response = TestClient(app).get("/api/overflow-graph", params={"file": name})
    assert response.status_code == 404


def test_route_404s_a_file_without_a_graph(overflow_dir: Path) -> None:
    (overflow_dir / "Overflow_empty.html").write_text("<html><body></body></html>", encoding="utf-8")
    response = TestClient(app).get("/api/overflow-graph", params={"file": "Overflow_empty.html"})
    assert response.status_code == 404
