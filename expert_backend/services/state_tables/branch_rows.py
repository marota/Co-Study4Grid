# Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
# This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
# If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
# you can obtain one at http://mozilla.org/MPL/2.0/.
# SPDX-License-Identifier: MPL-2.0
# This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

"""Every branch of a state — the *Flows* view of the tables.

Every branch of the network — lines, 2-winding transformers (phase
shifters told apart), 3-winding transformers, tie lines, boundary
(dangling) lines and HVDC lines — with its active flow and its loading in
the state and, beside it, in the state it is compared with (N for the
contingency, the contingency for an action) and their changes; and where its
two ends are: voltage level, nominal voltage, region and country (the
Context tab's zoning).

Conventions, those of the diagrams:

- the flow is the active power at end 1, signed — positive when it runs
  from end 1 to end 2 (pypowsybl: power entering the branch at end 1);
- its change is the terminal-aware delta of the Impacts view
  (:func:`~expert_backend.services.diagram.deltas.terminal_aware_delta`):
  positive when the flow grows in its main direction, negative when it
  shrinks — a flow that reverses changes by the sum of both;
- the loading is the larger end's, in % of its permanent limit
  (:func:`~expert_backend.services.diagram.overloads.get_branch_loading`),
  ``None`` without a limit; its change is in percentage points.

The states are read by :func:`read_branch_states` and joined by
:func:`build_branch_rows`, pure: the mixin positions the variants.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

import numpy as np
import pandas as pd

from expert_backend.services.diagram.deltas import terminal_aware_delta
from expert_backend.services.diagram.overloads import get_branch_loading, max_loading, side_limits
from expert_backend.services.state_tables.places import TableMeta

_STATE_COLUMNS = ["voltage_level1_id", "voltage_level2_id", "p1", "connected1", "connected2"]
_SIDES = ("ONE", "TWO", "THREE")

#: The kinds of branch a row can be — every element that carries power
#: between two places of the grid.
BRANCH_KINDS = ("line", "transformer", "pst", "transformer3", "tie_line", "dangling", "hvdc")


@dataclass
class BranchState:
    """One state of every branch: ``{id: value}`` maps."""

    kind: dict[str, str] = field(default_factory=dict)
    vl1: dict[str, str] = field(default_factory=dict)
    vl2: dict[str, str] = field(default_factory=dict)
    #: A 3-winding transformer's third leg.
    vl3: dict[str, str] = field(default_factory=dict)
    p1: dict[str, float] = field(default_factory=dict)
    #: ``closed`` (every end connected), ``open`` (none) or ``half``.
    status: dict[str, str] = field(default_factory=dict)
    loading: dict[str, float | None] = field(default_factory=dict)
    #: The network's own name of the elements the display names leave out
    #: (boundary lines, HVDC lines).
    names: dict[str, str] = field(default_factory=dict)
    #: A boundary (dangling) line's far end: its pairing key / X-node.
    boundary: dict[str, str] = field(default_factory=dict)


def _status(*connected: Any) -> str:
    ends = sum(bool(c) for c in connected)
    return "closed" if ends == len(connected) else ("open" if ends == 0 else "half")


def _table(network: Any, getter: str, attributes: list[str] | None = None) -> pd.DataFrame | None:
    """``network.<getter>()`` — ``None`` when this network (or pypowsybl
    version) has no such table, or it is empty."""
    try:
        df = getattr(network, getter)(**({"attributes": attributes} if attributes else {}))
    except Exception:
        return None
    return df if isinstance(df, pd.DataFrame) and len(df.index) else None


def _column(df: pd.DataFrame, name: str, default: Any = None) -> pd.Series:
    return df[name] if name in df.columns else pd.Series(default, index=df.index)


def _numbers(df: pd.DataFrame, name: str) -> np.ndarray:
    return np.nan_to_num(pd.to_numeric(_column(df, name), errors="coerce").to_numpy(dtype=float), nan=0.0)


def _side_limit(sides: dict[str, float] | None, side: str) -> float | None:
    if not sides:
        return None
    return sides.get(side) or sides.get("") or (next(iter(sides.values())) if side == "ANY" else None)


def _loading(currents: list[float], limits: list[float | None]) -> float | None:
    """The larger end's loading, % of that end's limit; ``None`` without one."""
    ends = [abs(i) / lim * 100.0 for i, lim in zip(currents, limits) if lim]
    return round(max(ends), 1) if ends else None


def _add_two_ended(state: BranchState, df: pd.DataFrame | None, kind_of: Any) -> None:
    if df is None:
        return
    p1 = _numbers(df, "p1")
    for j, (bid, vl1, vl2, c1, c2) in enumerate(zip(
        df.index, df["voltage_level1_id"], df["voltage_level2_id"], df["connected1"], df["connected2"],
    )):
        bid = str(bid)
        state.kind[bid] = kind_of(bid)
        state.vl1[bid], state.vl2[bid] = str(vl1), str(vl2)
        state.p1[bid] = float(p1[j])
        state.status[bid] = _status(c1, c2)


def _add_three_winding(state: BranchState, network: Any, limits: dict) -> None:
    """A 3-winding transformer as one row: its first leg's end, its second's,
    and the third's as ``vl3``; the flow on leg 1, the most loaded leg."""
    df = _table(network, "get_3_windings_transformers")
    if df is None:
        return
    p1 = _numbers(df, "p1")
    currents = [_numbers(df, f"i{k}") for k in (1, 2, 3)]
    for j, bid in enumerate(df.index):
        bid = str(bid)
        state.kind[bid] = "transformer3"
        state.vl1[bid], state.vl2[bid], state.vl3[bid] = (str(_column(df, f"voltage_level{k}_id").iloc[j]) for k in (1, 2, 3))
        state.p1[bid] = float(p1[j])
        state.status[bid] = _status(*(_column(df, f"connected{k}", True).iloc[j] for k in (1, 2, 3)))
        state.loading[bid] = _loading([c[j] for c in currents], [_side_limit(limits.get(bid), s) for s in _SIDES])


def _add_boundary_lines(state: BranchState, network: Any, limits: dict) -> None:
    """Dangling lines: a tie line pairs two (one row, end 1 / end 2 at their
    voltage levels), an unpaired one ends at the boundary — an X-node, often
    the border with a neighbouring grid. The flow is at the network side."""
    dl = _table(network, "get_dangling_lines", ["name", "voltage_level_id", "p", "i", "connected",
                                                "pairing_key", "ucte_xnode_code", "tie_line_id"])
    if dl is None:
        return
    paired: set[str] = set()
    ties = _table(network, "get_tie_lines")
    if ties is not None:
        for tid, d1, d2 in zip(ties.index, _column(ties, "dangling_line1_id"), _column(ties, "dangling_line2_id")):
            if d1 not in dl.index or d2 not in dl.index:
                continue
            tid = str(tid)
            paired.update((d1, d2))
            a, b = dl.loc[d1], dl.loc[d2]
            state.kind[tid] = "tie_line"
            state.vl1[tid], state.vl2[tid] = str(a["voltage_level_id"]), str(b["voltage_level_id"])
            state.p1[tid] = float(np.nan_to_num(float(a["p"]), nan=0.0))
            state.status[tid] = _status(a["connected"], b["connected"])
            state.loading[tid] = _loading(
                [float(np.nan_to_num(float(a["i"]), nan=0.0)), float(np.nan_to_num(float(b["i"]), nan=0.0))],
                [_side_limit(limits.get(d1), "ANY"), _side_limit(limits.get(d2), "ANY")])
    for did, row in dl.iterrows():
        if did in paired or str(row.get("tie_line_id") or ""):
            continue
        did = str(did)
        state.kind[did] = "dangling"
        state.vl1[did], state.vl2[did] = str(row["voltage_level_id"]), ""
        state.p1[did] = float(np.nan_to_num(float(row["p"]), nan=0.0))
        state.status[did] = _status(row["connected"])
        current = float(np.nan_to_num(float(row["i"]), nan=0.0))
        state.loading[did] = _loading([current], [_side_limit(limits.get(did), "ANY")])
        state.names[did] = str(row.get("name") or "")
        state.boundary[did] = str(row.get("pairing_key") or row.get("ucte_xnode_code") or "")


def _add_hvdc(state: BranchState, network: Any) -> None:
    """HVDC lines between their converter stations (as the Context map
    reads them): a station's ``p`` is what it draws from the AC grid, so
    station 1's reads as the flow from end 1 to end 2. No current limit."""
    lines = _table(network, "get_hvdc_lines")
    if lines is None:
        return
    stations = [s for s in (_table(network, "get_vsc_converter_stations"),
                            _table(network, "get_lcc_converter_stations")) if s is not None]
    if not stations:
        return
    st = pd.concat(stations)
    for hid, row in lines.iterrows():
        cs1, cs2 = row.get("converter_station1_id"), row.get("converter_station2_id")
        if cs1 not in st.index or cs2 not in st.index:
            continue
        hid = str(hid)
        a, b = st.loc[cs1], st.loc[cs2]
        state.kind[hid] = "hvdc"
        state.vl1[hid], state.vl2[hid] = str(a["voltage_level_id"]), str(b["voltage_level_id"])
        state.p1[hid] = float(np.nan_to_num(float(a["p"]), nan=0.0))
        state.status[hid] = _status(row.get("connected1", a.get("connected", True)),
                                    row.get("connected2", b.get("connected", True)))
        state.loading[hid] = None
        state.names[hid] = str(row.get("name") or "")


def _phase_shifters(network: Any) -> set[str]:
    ptc = _table(network, "get_phase_tap_changers")
    return set() if ptc is None else {str(i) for i in ptc.index}


def read_branch_states(network: Any, limits: dict[str, dict[str, float]] | None = None) -> BranchState:
    """Every branch of ``network``'s working variant — lines, 2-winding
    transformers (phase shifters told apart), 3-winding transformers, tie
    lines, boundary (dangling) lines and HVDC lines: their ends, flow at
    end 1, connection and loading (``limits``: ``overloads.side_limits``)."""
    if limits is None:
        limits = side_limits(network)
    state = BranchState()
    _add_two_ended(state, _table(network, "get_lines", _STATE_COLUMNS), lambda bid: "line")
    pst = _phase_shifters(network)
    _add_two_ended(state, _table(network, "get_2_windings_transformers", _STATE_COLUMNS),
                   lambda bid: "pst" if bid in pst else "transformer")
    state.loading = {bid: max_loading(ends) for bid, ends in get_branch_loading(network, limits).items()}
    _add_three_winding(state, network, limits)
    _add_boundary_lines(state, network, limits)
    _add_hvdc(state, network)
    return state


def _rounded(value: float | None) -> float | None:
    return None if value is None else round(float(value), 1)


def _ends(after: BranchState, meta: TableMeta, bid: str) -> dict[str, Any]:
    """The row's end columns. A boundary line's end 2 is its X-node, at its
    end 1's voltage; a 3-winding transformer's third leg rides on end 2."""
    ends = meta.ends(after.vl1[bid], after.vl2[bid])
    if bid in after.boundary or after.kind[bid] == "dangling":
        point = after.boundary.get(bid)
        ends.update({"vl2_name": f"Boundary {point}" if point else "Boundary", "kv2": ends["kv1"]})
    if bid in after.vl3:
        end3 = meta.place(after.vl3[bid])
        ends.update({"vl3": after.vl3[bid], "vl3_name": end3["vl_name"], "kv3": end3["kv"]})
    return ends


def build_branch_rows(before: BranchState | None, after: BranchState, meta: TableMeta) -> list[dict]:
    """One row per branch of ``after``, joined with ``before`` — see the
    module for the conventions.

    Without a state to compare with (``before`` ``None``: the N table) the
    ``before`` and ``delta`` columns are ``None``. A branch the before state
    misses reads a flow of 0 and no loading there.
    """
    rows: list[dict] = []
    for bid, kind in after.kind.items():
        p_after, l_after = after.p1[bid], after.loading.get(bid)
        row = {
            "id": bid,
            "name": meta.names.get(bid) or after.names.get(bid) or bid,
            "kind": kind,
            **_ends(after, meta, bid),
            "p_before": None, "p_after": _rounded(p_after), "p_delta": None,
            "loading_before": None, "loading_after": _rounded(l_after), "loading_delta": None,
            "status_before": None, "status_after": after.status[bid],
        }
        if before is not None:
            p_before, l_before = before.p1.get(bid, 0.0), before.loading.get(bid)
            delta, _ = terminal_aware_delta(p_after, p_before)
            row.update({
                "p_before": _rounded(p_before), "p_delta": _rounded(delta),
                "loading_before": _rounded(l_before),
                "loading_delta": (_rounded(l_after - l_before)
                                  if l_before is not None and l_after is not None else None),
                "status_before": before.status.get(bid, "closed"),
            })
        rows.append(row)
    return rows
