# Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
# This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
# If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
# you can obtain one at http://mozilla.org/MPL/2.0/.
# SPDX-License-Identifier: MPL-2.0
# This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

"""The consigned circuits of a situation — the Context table's second view.

One row per 400 / 225 kV line or transformer the situation takes out
(``context_map/consignations``): its two ends, what it could carry — the
lower of its ends' permanent current limits, in MVA at their nominal voltage
— and what is left beside it: the circuits still in service between the same
two substations, in the same voltage class. None left, the whole corridor is
out.
"""
from __future__ import annotations

import math
from collections import Counter

from expert_backend.services.context_map.consignations import voltage_class
from expert_backend.services.context_map.snapshot import NetworkSnapshot
from expert_backend.services.state_tables.places import TableMeta

#: A current limit at or above this (A) is a file's way to say "none"
#: (99 999, or the largest float).
NO_LIMIT_A = 99_999.0

Corridor = tuple[bool, tuple[str, str], tuple[str, str]]


def _corridor(snap: NetworkSnapshot, vl1: str, vl2: str, kind: str) -> Corridor:
    """What two parallel circuits share: the substations they link and their
    voltage class (a transformer is no parallel of a line)."""
    a, b = sorted((snap.vl_substation.get(vl, vl), voltage_class(snap.vl_nominal.get(vl)) or "")
                  for vl in (vl1, vl2))
    return kind == "transformer", a, b


def _circuits(snap: NetworkSnapshot) -> tuple[Counter[Corridor], Counter[Corridor]]:
    """``(circuits, circuits in service)`` of every corridor. In service: not
    consigned, and an end carries a flow."""
    every: Counter[Corridor] = Counter()
    in_service: Counter[Corridor] = Counter()
    consigned = set(snap.consignations.index)
    b = snap.branches
    for bid, vl1, vl2, kind, runs in zip(b.index, b["vl1"], b["vl2"], b["kind"],
                                         b["p1"].notna() | b["p2"].notna()):
        if kind == "hvdc":
            continue
        corridor = _corridor(snap, str(vl1), str(vl2), kind)
        every[corridor] += 1
        if runs and bid not in consigned:
            in_service[corridor] += 1
    return every, in_service


def _rating(limits: dict[str, float], kv1: float | None, kv2: float | None) -> tuple[float | None, float | None]:
    """``(MVA, A)`` of the end that limits the circuit; ``(None, None)``
    without a limit."""
    ends = []
    for side, kv in (("ONE", kv1), ("TWO", kv2)):
        amps = limits.get(side) or limits.get("")
        if kv and amps and amps < NO_LIMIT_A:
            ends.append((round(math.sqrt(3.0) * kv * amps / 1000.0), round(amps)))
    if not ends:
        return None, None
    return min(ends)


def build_consignation_rows(snap: NetworkSnapshot, meta: TableMeta,
                            limits: dict[str, dict[str, float]]) -> list[dict]:
    """One row per consigned circuit, the highest voltage first — see the
    module. ``limits``: ``overloads.side_limits``."""
    if snap.consignations.empty:
        return []
    every, in_service = _circuits(snap)
    rows = []
    for bid, consigned in snap.consignations.iterrows():
        ends = meta.ends(consigned["vl1"], consigned["vl2"])
        corridor = _corridor(snap, consigned["vl1"], consigned["vl2"], consigned["kind"])
        rating_mva, limit_a = _rating(limits.get(str(bid), {}), ends["kv1"], ends["kv2"])
        rows.append({
            "id": str(bid),
            "name": meta.names.get(str(bid)) or snap.names.get(str(bid)) or str(bid),
            "kind": consigned["kind"], "voltage": consigned["voltage"], **ends,
            "rating_mva": rating_mva, "limit_a": limit_a,
            "circuits": every[corridor], "circuits_in_service": in_service[corridor],
        })
    return rows
