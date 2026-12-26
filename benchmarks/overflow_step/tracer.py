# Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
# This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
# If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
# you can obtain one at http://mozilla.org/MPL/2.0/.
# SPDX-License-Identifier: MPL-2.0

"""Hierarchical wall-clock timers for ``bench_overflow_graph.py``.

Nothing in the libraries changes: each target is wrapped where it is looked
up, and its inclusive time is filed under whichever wrapped call was running.
Collector pauses are filed the same way: a generation-2 pause of ~0.2 s on
the European grid otherwise lands on whatever function happens to allocate.
"""
from __future__ import annotations

import functools
import gc
import importlib
import threading
import time
from typing import Any, Callable

RECO = "expert_op4grid_recommender"
GRAPHS = "alphaDeesp.core.graphs"

# (where it is looked up, label)
TARGETS = [
    (f"{RECO}.backends:PypowsyblBackend.check_simu_overloads", "check_simu_overloads"),
    (f"{RECO}.backends:PypowsyblBackend.switch_to_dc", "switch_to_dc"),
    (f"{RECO}.backends:PypowsyblBackend.build_overflow_graph", "build_overflow_graph"),
    (f"{RECO}.pipeline:_detect_structural_antennas", "detect_structural_antennas"),
    (f"{RECO}.pipeline:make_overflow_graph_visualization", "make_overflow_graph_visualization"),
    (f"{RECO}.pypowsybl_backend.overflow_analysis:OverflowSimulator.__init__", "OverflowSimulator.__init__"),
    (f"{RECO}.pypowsybl_backend.overflow_analysis:OverflowSimulator.compute_flow_changes_and_rho",
     "compute_flow_changes_and_rho"),
    (f"{RECO}.pypowsybl_backend.overflow_analysis:OverflowSimulator.solve_cut", "solve_cut"),
    (f"{RECO}.pypowsybl_backend.observation:PypowsyblObservation.__init__", "Observation.__init__"),
    (f"{RECO}.pypowsybl_backend.observation:PypowsyblObservation.sub_topology", "Observation.sub_topology"),
    (f"{RECO}.pypowsybl_backend.network_manager:NetworkManager.create_variant", "create_variant"),
    (f"{RECO}.pypowsybl_backend.network_manager:NetworkManager.remove_variant", "remove_variant"),
    (f"{RECO}.pypowsybl_backend.network_manager:NetworkManager.get_line_p1_array", "get_line_p1_array"),
    (f"{RECO}.pypowsybl_backend.network_manager:NetworkManager.get_line_currents_array", "get_line_currents_array"),
    (f"{RECO}.graph_analysis.visualization:get_zone_voltage_levels", "get_zone_voltage_levels"),
    (f"{RECO}.graph_analysis.visualization:get_zone_voltage_level_names", "get_zone_voltage_level_names"),
    ("pypowsybl.loadflow:run_ac", "loadflow.run_ac"),
    ("pypowsybl.loadflow:run_dc", "loadflow.run_dc"),
    ("pypowsybl.network:load", "network.load"),
    (f"{GRAPHS}.overflow_graph:OverFlowGraph.__init__", "OverFlowGraph.__init__"),
    (f"{GRAPHS}.overflow_graph:OverFlowGraph.keep_overloads_components", "keep_overloads_components"),
    (f"{GRAPHS}.overflow_graph:OverFlowGraph.collapse_red_loops", "collapse_red_loops"),
    (f"{GRAPHS}.overflow_graph:OverFlowGraph.highlight_significant_line_loading", "highlight_significant_line_loading"),
    (f"{GRAPHS}.overflow_graph:OverFlowGraph.plot", "OverFlowGraph.plot"),
    (f"{GRAPHS}.null_flow_graph:NullFlowGraphMixin.add_relevant_null_flow_lines_all_paths",
     "add_relevant_null_flow_lines_all_paths"),
    (f"{GRAPHS}.null_flow_graph:NullFlowGraphMixin.add_relevant_null_flow_lines", "add_relevant_null_flow_lines"),
    (f"{GRAPHS}.null_flow_graph:NullFlowGraphMixin._build_gray_components", "_build_gray_components"),
    (f"{GRAPHS}.null_flow_graph:NullFlowGraphMixin._detect_edges_for_target_path", "_detect_edges_for_target_path"),
    (f"{GRAPHS}.structured_overload_graph:Structured_Overload_Distribution_Graph.__init__", "StructuredGraph.__init__"),
    (f"{GRAPHS}.structured_overload_graph:Structured_Overload_Distribution_Graph._find_loops", "_find_loops"),
    (f"{GRAPHS}.structured_overload_graph:Structured_Overload_Distribution_Graph.get_hubs", "get_hubs"),
    (f"{GRAPHS}.structured_overload_graph:Structured_Overload_Distribution_Graph.get_dispatch_edges_nodes",
     "get_dispatch_edges_nodes"),
    ("alphaDeesp.core.printer:Printer.display_geo", "Printer.display_geo"),
    ("alphaDeesp.core.printer:execute_command", "dot"),
    ("alphaDeesp.core.printer:build_interactive_html", "build_interactive_html"),
    ("networkx:relabel_nodes", "networkx.relabel_nodes"),
]


class Node:
    """One label at one place of the call tree."""

    def __init__(self, name: str) -> None:
        self.name, self.t, self.n, self.gc = name, 0.0, 0, 0.0
        self.kids: dict[str, Node] = {}

    def child(self, name: str) -> "Node":
        return self.kids.setdefault(name, Node(name))

    def gc_total(self) -> float:
        return self.gc + sum(k.gc_total() for k in self.kids.values())

    def to_dict(self) -> dict[str, Any]:
        return {"name": self.name, "s": self.t, "calls": self.n, "gc_s": self.gc_total(),
                "children": [k.to_dict() for k in self.kids.values()]}


class Tracer:
    def __init__(self) -> None:
        self._local = threading.local()
        self._on = False
        self._gc0 = 0.0
        self.gc_s = 0.0
        gc.callbacks.append(self._on_gc)

    def _on_gc(self, phase: str, _info: dict[str, int]) -> None:
        if phase == "start":
            self._gc0 = time.perf_counter()
        elif self._on:
            pause = time.perf_counter() - self._gc0
            self.gc_s += pause
            stack = getattr(self._local, "stack", None)
            if stack:
                stack[-1].gc += pause

    def start(self) -> None:
        self.gc_s = 0.0
        self._local.stack = [Node("root")]
        self._on = True

    def stop(self) -> Node:
        self._on = False
        return self._local.stack[0]

    def _wrap(self, fn: Callable, label: str) -> Callable:
        @functools.wraps(fn)
        def timed(*args: Any, **kwargs: Any) -> Any:
            stack = getattr(self._local, "stack", None)
            if not self._on or not stack:
                return fn(*args, **kwargs)
            node = stack[-1].child(label)
            stack.append(node)
            t0 = time.perf_counter()
            try:
                return fn(*args, **kwargs)
            finally:
                node.t += time.perf_counter() - t0
                node.n += 1
                stack.pop()
        return timed

    def install(self) -> list[str]:
        """Wrap every target; return the ones this version of the libraries lacks."""
        missing = []
        for target, label in TARGETS:
            module, qualname = target.split(":")
            *path, name = qualname.split(".")
            try:
                owner: Any = importlib.import_module(module)
                for part in path:
                    owner = getattr(owner, part)
                fn = getattr(owner, name)
            except (ImportError, AttributeError):
                missing.append(target)
                continue
            raw = vars(owner).get(name)
            timed = self._wrap(raw.__func__ if isinstance(raw, staticmethod) else fn, label)
            setattr(owner, name, staticmethod(timed) if isinstance(raw, staticmethod) else timed)
        return missing


def tree_lines(node: Node, total: float, min_ms: float = 20.0, depth: int = 0) -> list[str]:
    """The tree as text, heaviest first; a parent's own time is the ``(self)`` line."""
    lines = []
    if depth:
        pause = node.gc_total() * 1000
        lines.append(f"{'  ' * depth}{node.name:<{58 - 2 * depth}}{node.t * 1000:8.0f} ms {100 * node.t / total:5.1f} %"
                     + (f"  x{node.n}" if node.n > 1 else "") + (f"  (collector {pause:.0f} ms)" if pause >= 5 else ""))
    for kid in sorted(node.kids.values(), key=lambda k: -k.t):
        if kid.t * 1000 >= min_ms:
            lines += tree_lines(kid, total, min_ms, depth + 1)
    own = node.t - sum(k.t for k in node.kids.values())
    if depth and node.kids and own * 1000 >= min_ms:
        lines.append(f"{'  ' * (depth + 1)}{'(self)':<{56 - 2 * depth}}{own * 1000:8.0f} ms {100 * own / total:5.1f} %")
    return lines
