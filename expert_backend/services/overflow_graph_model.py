# Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
# This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
# If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
# you can obtain one at http://mozilla.org/MPL/2.0/.
# SPDX-License-Identifier: MPL-2.0

"""The overflow graph as data, for the Geo view drawn on the NAD.

The recommender's interactive HTML embeds the graph it draws
(``const MODEL = {nodes, edges, layers}``, every element with its graphviz
attributes). ``overflow_graph_payload`` turns it into the JSON the frontend
draws over the N-1 network diagram: nodes are voltage levels, edges are
lines (``line`` = the branch id the NAD draws), each with its report and the
flags the viewer's layers read; the layers keep their membership lists. A line
of a null-flow path lists, in ``reconnection_loops``, the open lines whose
reconnection makes that path a loop (alphaDeesp's tag, none before 0.3.6): a
click on it highlights that loop.
"""
from __future__ import annotations

import json
import math
import re
from typing import Any, Mapping

GRID_SOURCE = "__GRID_SOURCE__"

_MODEL_RE = re.compile(r"const MODEL = (\{.*?\});\s*\n", re.DOTALL)
_PERCENT_RE = re.compile(r"(\d+(?:\.\d+)?)\s*%")

_NODE_FLAGS = ("on_constrained_path", "in_red_loop", "in_evacuation_antenna", "is_hub")
_EDGE_FLAGS = (
    "on_constrained_path", "in_red_loop", "in_evacuation_antenna",
    "is_overload", "is_monitored", "is_extra_cut",
)


def overflow_graph_payload(html: str, names: Mapping[str, str] | None = None) -> dict | None:
    """``{nodes, edges, layers}`` of the overflow graph in ``html``, or
    ``None`` when it embeds no model."""
    match = _MODEL_RE.search(html)
    if not match:
        return None
    model = json.loads(match.group(1))
    names = names or {}

    nodes = []
    for node in model.get("nodes", []):
        node_id = node.get("name")
        if not node_id or node_id == GRID_SOURCE:
            continue
        attrs = node.get("attrs", {})
        nodes.append({
            "id": node_id,
            "name": names.get(node_id) or _label(attrs.get("label"), node_id),
            "prod_or_load": attrs.get("prod_or_load"),
            "value": _number(attrs.get("value")),
            **{flag: _flag(attrs.get(flag)) for flag in _NODE_FLAGS},
        })
    node_ids = {n["id"] for n in nodes}

    edges = []
    for edge in model.get("edges", []):
        attrs = edge.get("attrs", {})
        if edge.get("source") not in node_ids or edge.get("target") not in node_ids:
            continue
        if attrs.get("name") == GRID_SOURCE:
            continue
        before, after = _loadings(attrs.get("label"))
        edges.append({
            "id": edge["id"],
            "source": edge["source"],
            "target": edge["target"],
            "line": attrs.get("name"),
            "report": _number(attrs.get("capacity")),
            "color": str(attrs.get("color") or "").split(":", 1)[0].strip('"') or None,
            "style": attrs.get("style") or None,
            "loading_before": before,
            "loading_after": after,
            "reconnection_loops": str(attrs.get("reconnection_loops") or "").split(),
            **{flag: _flag(attrs.get(flag)) for flag in _EDGE_FLAGS},
        })
    edge_ids = {e["id"] for e in edges}

    layers = [
        {
            "key": layer.get("key"),
            "label": layer.get("label"),
            "section": layer.get("section"),
            "swatch": layer.get("swatch") or None,
            "nodes": [n for n in layer.get("nodes", []) if n in node_ids],
            "edges": [e for e in layer.get("edges", []) if e in edge_ids],
        }
        for layer in model.get("layers", [])
        if layer.get("key")
    ]
    return {"nodes": nodes, "edges": edges, "layers": layers}


def _label(raw: Any, node_id: str) -> str:
    label = str(raw or "").replace("\\n", " ").strip()
    return node_id if not label or label == "\\N" else label


def _loadings(label: Any) -> tuple[float | None, float | None]:
    """``before%`` / ``after%`` of an overload or low-margin line's label
    (``-533 <BR/> <B>108%</B> → 0%``)."""
    found = _PERCENT_RE.findall(str(label or ""))
    if len(found) < 2:
        return None, None
    return float(found[0]), float(found[1])


def _number(raw: Any) -> float | None:
    try:
        value = float(raw)
    except (TypeError, ValueError):
        return None
    return None if math.isnan(value) else value


def _flag(value: Any) -> bool:
    return value is True or (isinstance(value, str) and value.strip().lower() == "true")
