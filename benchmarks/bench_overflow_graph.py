#!/usr/bin/env python3
# Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
# This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
# If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
# you can obtain one at http://mozilla.org/MPL/2.0/.
# SPDX-License-Identifier: MPL-2.0

"""Where the time of the "Overflow analysis" stage goes, and what is left to gain.

Drives the app's own path — ``POST /api/config``, step 1, then step 2 up to its
``pdf`` event, which is what ``overflow_graph_time`` measures — over the N-1
contingencies of a bundle, and prints the call tree of the stage: load flows,
graph building, rendering, collector pauses. Backs
``docs/performance/overflow-graph-step-audit-2026-12.md``. ::

    python benchmarks/bench_overflow_graph.py --grid eur                 # call tree, libraries as installed
    python benchmarks/bench_overflow_graph.py --grid eur --compare       # libraries vs prototypes, graph by graph

``--compare`` runs both versions in processes of their own over the same
contingencies, prints the two times and says whether the graphs are the same
(``overflow_step/graph_dump.py``). The first graph of a process pays what the
libraries cache afterwards — on the multi-player Space, each study starts a
process. ``--cpus 0,1`` pins it to two CPUs, as on that Space.

The bundle is copied to a temporary folder first: loading a study may rewrite
its action file. The European grid ships as a Git-LFS zip (``git lfs pull``).
Needs ``dot`` (graphviz).
"""
from __future__ import annotations

import argparse
import contextlib
import io
import json
import logging
import os
import shutil
import statistics
import subprocess
import sys
import tempfile
import time
import warnings
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
GRIDS = {
    "fr225": "data/pypsa_eur_fr225_400",
    "eur380": "data/pypsa_eur_eur380_400",
    "eur": "data/pypsa_eur_eur220_225_380_400",
    "tht": "data/rte7000_tht/grids/grid_e4e81e29",
    "mat": "data/rte_matpower/grids/grid_6be3a179",
}


def copy_bundle(folder: Path, target: Path) -> dict[str, str]:
    """The files of a study, copied; the paths ``POST /api/config`` takes."""
    networks = sorted(folder.glob("network.xiidm*"), key=lambda f: len(f.name))  # the file, else its .zip / .gz.b64
    if not networks:
        raise SystemExit(f"no network.xiidm in {folder}")
    if networks[0].stat().st_size < 1000:
        raise SystemExit(f"{networks[0]} is a Git-LFS pointer: run `git lfs pull` first")
    for name in (networks[0].name, "actions.json", "grid_layout.json"):
        shutil.copy(folder / name, target / name)
    return {"network_path": str(target / "network.xiidm"), "action_file_path": str(target / "actions.json"),
            "layout_path": str(target / "grid_layout.json")}


def contingencies(folder: Path, args: argparse.Namespace) -> list[str]:
    """``--contingencies``, else ``--n`` of the bundle's overloading ones, spread over the list."""
    if args.contingencies:
        return args.contingencies.split(",")
    own, game = folder / "n1_overload_contingencies.json", folder.parent.parent / "scenarios.json"
    if own.exists():
        ids = [c["tripped_line"] for c in json.loads(own.read_text())["contingencies"]]
    else:
        ids = [s["contingencyElementId"] for s in json.loads(game.read_text())["scenarios"] if s["gridId"] == folder.name]
    ids = list(dict.fromkeys(ids))
    return ids[::max(1, len(ids) // args.n)][:args.n]


def run(args: argparse.Namespace, folder: Path) -> list[dict[str, Any]]:
    """One process: every graph with its time, its call tree and, with ``--dump``, its content."""
    tmp = Path(tempfile.mkdtemp(prefix="bench_overflow_"))
    os.environ["COSTUDY4GRID_OVERFLOW_DIR"] = str(tmp / "graphs")
    if args.cpus:
        os.sched_setaffinity(0, {int(c) for c in args.cpus.split(",")})
    os.chdir(ROOT)
    sys.path[:0] = [str(ROOT), str(HERE)]
    logging.disable(logging.CRITICAL)
    warnings.simplefilter("ignore")
    quiet = contextlib.redirect_stdout(io.StringIO())  # the libraries print
    with quiet:
        from fastapi.testclient import TestClient

        from expert_backend.main import app
        from expert_backend.services.recommender_service import recommender_service
        from overflow_step import graph_dump, prototypes
        from overflow_step.tracer import Tracer, tree_lines
    prototypes.install(args.prototypes)
    tracer = Tracer()
    if not args.no_tree:
        for target in tracer.install():
            print(f"(not in this version: {target})")

    client = TestClient(app)
    bundled = json.loads((ROOT / "config.default.json").read_text())
    config = {**bundled, **copy_bundle(folder, tmp), "lines_monitoring_path": "", "model": "expert",
              "compute_overflow_graph": True}
    rows: list[dict[str, Any]] = []
    try:
        with quiet:
            client.post("/api/config", json=config).raise_for_status()
            client.get("/api/network-diagram").raise_for_status()  # as the UI: nothing left running behind
        for contingency in contingencies(folder, args):
            for _ in range(args.reps):
                with quiet:
                    step1 = client.post("/api/run-analysis-step1", json={"disconnected_elements": [contingency]}).json()
                overloads = step1.get("lines_overloaded")
                if not overloads:
                    print(f"{contingency}: no graph to build, {step1.get('detail') or 'no overload'}")
                    break
                with quiet:
                    recommender_service._last_step2_signature = None  # no reuse of the previous graph
                    stage = recommender_service.run_analysis_step2(overloads, all_overloads=overloads)
                    tracer.start()
                    t0 = time.perf_counter()
                    event = next(stage)
                    seconds = time.perf_counter() - t0
                    tree = tracer.stop()
                    stage.close()
                if event["type"] != "pdf":
                    print(f"{contingency}: {event}")
                    break
                context = recommender_service._last_step2_context
                kind = "antenna" if context.get("antenna_mode") else "DC" if context.get("use_dc") else "full"
                rows.append({"contingency": contingency, "kind": kind, "s": seconds, "first": not rows,
                             "collector_s": tracer.gc_s, "tree": tree.to_dict()})
                if args.dump:
                    rows[-1]["content"] = graph_dump.dump(context, event.get("pdf_path"))
                if not args.quiet:
                    print(f"\n{contingency} ({kind}{', first of the process' if rows[-1]['first'] else ''}): {seconds:.2f} s")
                    print("\n".join(tree_lines(tree, seconds, args.min_ms)), flush=True)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    if args.out:
        Path(args.out).write_text(json.dumps(rows))
    return rows


def compare(args: argparse.Namespace) -> None:
    """The libraries as installed, then with the prototypes: times, and whether the graphs are the same."""
    sys.path.insert(0, str(HERE))
    from overflow_step.graph_dump import compare as differences
    results = []
    with tempfile.TemporaryDirectory(prefix="bench_overflow_") as tmp:
        for i, names in enumerate(("", args.prototypes or "all")):
            out = Path(tmp) / f"{i}.json"
            command = [sys.executable, __file__, "--grid", args.grid, "--n", str(args.n), "--reps", str(args.reps),
                       "--contingencies", args.contingencies, "--cpus", args.cpus, "--prototypes", names,
                       "--out", str(out), "--dump", "--quiet", "--no-tree"]
            subprocess.run(command, check=True, env={**os.environ, "PYTHONHASHSEED": "0"})
            results.append(json.loads(out.read_text()))
    print(f"\n{'contingency':<36}{'kind':<9}{'libraries':>10}{'prototypes':>12}   graphs")
    ratios = []
    for ref, new in zip(*results):
        found = differences(ref["content"], new["content"])
        noise = found and not differences(ref["content"], new["content"], solver_noise=True)
        verdict = "same" if not found else "same but for the solver's last digits" if noise else "; ".join(found)
        ratios.append(ref["s"] / new["s"])
        print(f"{ref['contingency']:<36}{ref['kind']:<9}{ref['s']:>8.2f} s{new['s']:>10.2f} s   {verdict}"
              + ("   (first of the process)" if ref["first"] else ""))
    if ratios:
        print(f"median gain x{statistics.median(ratios):.1f}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--grid", default="fr225", help=f"{', '.join(GRIDS)}, or a bundle's folder")
    parser.add_argument("--contingencies", default="", help="comma-separated ids; default: --n of the bundle's own list")
    parser.add_argument("--n", type=int, default=4)
    parser.add_argument("--reps", type=int, default=1, help="graphs per contingency")
    parser.add_argument("--prototypes", default="", help="names from overflow_step/prototypes.py, or all")
    parser.add_argument("--compare", action="store_true", help="libraries as installed vs --prototypes (default: all)")
    parser.add_argument("--cpus", default="", help="pin the run, e.g. 0,1")
    parser.add_argument("--min-ms", type=float, default=20.0, help="shortest call shown in the tree")
    parser.add_argument("--no-tree", action="store_true", help="no timer around the calls: totals only")
    parser.add_argument("--quiet", action="store_true")
    parser.add_argument("--dump", action="store_true", help="add the content of each graph to --out")
    parser.add_argument("--out", type=lambda p: p and os.path.abspath(p), default="", help="JSON file with every measurement")
    args = parser.parse_args()
    if args.compare:
        compare(args)
        return
    rows = run(args, ROOT / GRIDS.get(args.grid, args.grid))
    if not args.quiet:
        print("\n" + "\n".join(f"{r['contingency']:<36}{r['kind']:<9}{r['s']:6.2f} s" for r in rows))
    sys.stdout.flush()
    os._exit(0)  # pypowsybl's native threads can hold the interpreter's exit


if __name__ == "__main__":
    main()
