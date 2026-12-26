# Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
# This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
# If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
# you can obtain one at http://mozilla.org/MPL/2.0/.
# SPDX-License-Identifier: MPL-2.0

"""What the overflow-graph step can still gain, as prototypes.

Each one monkeypatches the installed libraries; none is imported by the app.
``bench_overflow_graph.py --compare`` times them and checks that the graphs they
build are the same. See ``docs/performance/overflow-graph-step-audit-2026-12.md``;
the other gains it lists are in the libraries, from 0.3.6.post1.
"""
from __future__ import annotations

import html as html_escape
import json
import os

import networkx as nx


def no_layout() -> None:
    """No ``dot`` in the step: the viewer's model comes straight from the graph.

    The Geo view reads that model only. The Hierarchical view lays the graph
    out again from it when it is opened (``overflow_relayout``), as today.
    """
    import alphaDeesp.core.printer as printer
    from alphaDeesp.core.interactive_html.helpers import _normalize_attrs
    from alphaDeesp.core.interactive_html.layers import _build_layer_index
    from alphaDeesp.core.interactive_html.template import html_template

    def build(g, title):
        nodes = [{"name": str(n), "attrs": _normalize_attrs(
            {"name": str(n), "label": "\\N", **{k: str(v) for k, v in a.items()}})} for n, a in g.nodes(data=True)]
        adjacency: dict[str, list] = {n["name"]: [] for n in nodes}
        edges = []
        for i, (u, v, _k, a) in enumerate(g.edges(keys=True, data=True), 1):
            source, target, edge_id = str(u), str(v), f"edge{i}"
            attrs = _normalize_attrs({k: str(x) for k, x in a.items()})
            label = attrs.get("label", "")
            if label.startswith("<") and label.endswith(">"):
                attrs["label"] = label[1:-1].strip()  # as dot writes an HTML label in its JSON
            edges.append({"id": edge_id, "source": source, "target": target, "attrs": attrs})
            adjacency[source].append({"node": target, "edge": edge_id})
            adjacency[target].append({"node": source, "edge": edge_id})
        model = {"nodes": nodes, "edges": edges, "adjacency": adjacency, "layers": _build_layer_index(edges, nodes)}
        return (html_template().replace("__TITLE__", html_escape.escape(title)).replace("__SVG__", "<svg></svg>")
                .replace("__MODEL_JSON__", json.dumps(model)))

    def display_geo(self, g, custom_layout=None, rescale_factor=None, fontsize=None, node_thickness=3,
                    axial_symetry=False, save=False, name=None):
        _dot, pdf = self.create_namefile("geo", name=name, type="base")
        if fontsize is not None:
            nx.set_node_attributes(g, fontsize, "fontsize")
            nx.set_node_attributes(g, 0, "margin")
        nx.set_node_attributes(g, node_thickness, "penwidth")
        out = str(pdf)[:-len(".pdf")] + ".html"
        with open(out, "w", encoding="utf-8") as f:
            f.write(build(g, os.path.basename(out)))
    printer.Printer.display_geo = display_geo


PROTOTYPES = {"no_layout": no_layout}


def install(names: str) -> None:
    """Install a comma-separated list of prototypes, or ``all``."""
    for name in PROTOTYPES if names == "all" else [n for n in names.split(",") if n]:
        if name not in PROTOTYPES:
            raise SystemExit(f"no prototype {name!r}; there are {', '.join(PROTOTYPES)}")
        PROTOTYPES[name]()
