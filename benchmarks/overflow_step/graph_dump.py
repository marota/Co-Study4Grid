# Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
# This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
# If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
# you can obtain one at http://mozilla.org/MPL/2.0/.
# SPDX-License-Identifier: MPL-2.0

"""Everything the overflow-graph step hands over, written down so two versions can be compared.

``dump`` keeps the table of flow changes, the loadings after the cut, the graph
(nodes, edges, attributes, order), the constrained path, the hubs, the dispatch
path, the antennas and the model the viewer and the Geo view read. ``compare``
is exact, but for two things nobody reads: the drawing attributes of what is
not drawn, and the ids / positions ``dot`` computes.

``compare(…, solver_noise=True)`` leaves out what the load flow's last digits
decide: 1e-5 MW, and the direction of a line that carries nothing. On an RTE
grid an unrelated load flow run before is enough to change those.
"""
from __future__ import annotations

import json
import re
from typing import Any

import numpy as np

_LAYOUT = {"tail", "head", "_gvid", "pos", "lp", "xlp", "width", "height", "bb"}
_DRAWING = {"shape", "peripheries", "is_hub", "fontcolor", "fontsize", "margin", "penwidth", "label", "color"}


def _plain(v: Any) -> Any:
    if isinstance(v, dict):
        return {str(k): _plain(x) for k, x in v.items()}
    if isinstance(v, (set, frozenset)):
        return sorted((_plain(x) for x in v), key=str)
    if isinstance(v, (list, tuple, np.ndarray)):
        return [_plain(x) for x in v]
    if isinstance(v, np.generic):
        v = v.item()
    if isinstance(v, float):
        return None if v != v else round(v, 9)
    return v


def viewer_model(path: str | None) -> dict[str, Any] | None:
    if not path:
        return None
    with open(path, encoding="utf-8") as f:
        found = re.search(r"const MODEL = (\{.*?\});\s*\n", f.read(), re.S)
    return json.loads(found.group(1)) if found else None


def dump(context: Any, html_path: str | None) -> dict[str, Any]:
    g, structured = context["g_overflow"].g, context["g_distribution_graph"]
    table, simulator, path = context["df_of_g"], context.get("overflow_sim"), structured.constrained_path
    out = {
        "flows": {c: _plain(table[c].tolist()) for c in table.columns},
        "rho": _plain(simulator.obs_linecut.rho) if simulator is not None else None,
        "hubs": _plain(set(context["hubs"])),
        "nodes": [[str(n), {k: v for k, v in _plain(a).items() if k not in _DRAWING}] for n, a in g.nodes(data=True)],
        "edges": [[str(u), str(v), {k: x for k, x in _plain(a).items()
                                    if k in ("capacity", "name", "color") or (a["color"] != "gray" and k != "fontcolor")}]
                  for u, v, a in g.edges(data=True)],
        "constrained_path": _plain([path.amont_edges, path.constrained_edge, path.aval_edges]),
        "dispatch": _plain([set(x) for loops in (True, False) for x in structured.get_dispatch_edges_nodes(loops)]),
        "antennas": [_plain(a.to_dict()) for a in context.get("structural_antennas") or []],
    }
    model = viewer_model(html_path)
    if model:
        def drawn(attrs):
            return {k: v for k, v in sorted(attrs.items()) if k not in _LAYOUT}
        out["model_nodes"] = sorted(([n["name"], drawn(n["attrs"])] for n in model["nodes"]), key=str)
        out["model_edges"] = sorted(([e["source"], e["target"], drawn(e["attrs"])] for e in model["edges"]), key=str)
        out["model_layers"] = sorted(([x["key"], x["label"], len(x["edges"]), sorted(x["nodes"])]
                                      for x in model["layers"]), key=str)
    return json.loads(json.dumps(out))


def _without_noise(d: dict[str, Any], eps: float = 1e-5) -> dict[str, Any]:
    d, flows = dict(d), {k: list(v) for k, v in d["flows"].items()}
    still = [max(abs(a or 0), abs(b or 0)) < eps for a, b in zip(flows["init_flows"], flows["new_flows"])]
    idle = {n for n, s in zip(flows["line_name"], still) if s}
    for k in ("init_flows", "new_flows", "delta_flows"):
        flows[k] = [round(x or 0.0, 4) + 0.0 for x in flows[k]]
    for k in ("swapped", "new_flows_swapped", "idx_or", "idx_ex"):
        flows[k] = [None if s else x for x, s in zip(flows[k], still)]
    d["flows"] = flows
    d["rho"] = d["rho"] and [x and round(x, 6) for x in d["rho"]]

    def attrs(a):
        a = dict(a)
        if "value" in a:
            a["value"] = round(float(a["value"]), 4) + 0.0
        if float(a.get("capacity") or 0) == 0:
            a.update({k: str(a[k]).replace("-0", "0", 1) for k in ("capacity", "label") if k in a})
        return a

    def edge(u, v, a):
        a = attrs(a)
        if a.get("name") in idle:  # neither direction is right, and the arrow follows it
            u, v = sorted((u, v))
            a = {k: x for k, x in a.items() if k not in ("dir", "style", "arrowtail")}
        return [u, v, a]
    for k in ("nodes", "model_nodes"):
        d[k] = [[n, attrs(a)] for n, a in d.get(k, [])]
    for k in ("edges", "model_edges"):
        d[k] = sorted((edge(*e) for e in d.get(k, [])), key=str)
    return d


def compare(ref: dict[str, Any], new: dict[str, Any], solver_noise: bool = False) -> list[str]:
    """The differences in a few words each; empty when the two are the same."""
    if solver_noise:
        ref, new = _without_noise(ref), _without_noise(new)
    out = []
    for k, a in ref.items():
        b = new.get(k)
        if a == b:
            continue
        if k == "flows":
            out.append("flows: " + ", ".join(f"{c} ({sum(x != y for x, y in zip(a[c], b[c]))})" for c in a if a[c] != b[c]))
        elif isinstance(a, list) and isinstance(b, list):
            only = {str(x) for x in a} ^ {str(x) for x in b}
            out.append(f"{k}: {len(only)} different" if only else f"{k}: another order")
        else:
            out.append(k)
    return out
