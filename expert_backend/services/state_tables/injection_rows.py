# Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
# This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
# If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
# you can obtain one at http://mozilla.org/MPL/2.0/.
# SPDX-License-Identifier: MPL-2.0
# This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

"""Every injection of a state — the *Injections* view of the tables.

Generators, batteries, loads and the exchanges a rebuilt situation models as
fixed loads, with their active power in the state and, beside it, in the
state it is compared with; their set point, their bounds, and where they are.

Conventions:

- the power reads as an operator does (``services/injections``): a
  production positive (negative while a unit pumps or a battery charges), a
  consumption positive, an export positive. Its change is the plain
  difference;
- a disconnected injection reads 0 MW;
- a connected injection WITHOUT a flow means something different in each
  state (:attr:`InjectionState.without_flow`). After a load flow, its bus is
  off voltage: the contingency (or the action) cut the pocket it was fed
  from, so it reads 0 MW and its change is the MW lost (``off_voltage``).
  After a load flow that did not converge nothing is known: no figure. In
  the situation as loaded, it reads its set point — as the Context map counts
  it, so both add up to the same totals — and says so (``at_set_point``).
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import numpy as np
import pandas as pd

from expert_backend.services.context_map.aggregate import network_filiere
from expert_backend.services.context_map.sites import MAX_PLAUSIBLE_PMAX_MW
from expert_backend.services.state_tables.places import TableMeta

#: What a connected injection without a flow is — see the module.
OFF_VOLTAGE = "off_voltage"
UNKNOWN = "unknown"
SET_POINT = "set_point"

#: IIDM ``loadType`` → the type a load reads.
LOAD_TYPES = {"FICTITIOUS": "load_fictitious", "AUXILIARY": "load_auxiliary"}


@dataclass
class InjectionState:
    """One state of every injection: ``services.injections.injection_frame``
    and what a connected one without a flow means in it."""

    frame: pd.DataFrame
    without_flow: str = OFF_VOLTAGE


def _reading(state: InjectionState) -> pd.DataFrame:
    """``p`` (MW, NaN when unknown), ``status`` and ``at_set_point``."""
    frame = state.frame
    connected = frame["connected"].astype(bool)
    silent = connected & frame["p"].isna()
    p = frame["p"].astype(float).where(connected, 0.0)
    status = pd.Series(np.where(connected, "connected", "disconnected"), index=frame.index, dtype=object)
    if state.without_flow == OFF_VOLTAGE:
        p, status = p.mask(silent, 0.0), status.mask(silent, OFF_VOLTAGE)
    elif state.without_flow == SET_POINT:
        p = p.mask(silent, frame["target"].astype(float))
    return pd.DataFrame({"p": p, "status": status,
                         "at_set_point": silent & (state.without_flow == SET_POINT)})


def _types(frame: pd.DataFrame, plant_types: dict[str, str]) -> tuple[pd.Series, pd.Series]:
    """``(type, estimated)``: a generator's type — the network's, else that
    of the plants matched onto it (estimated), else ``untyped`` — and what
    kind of load a load is."""
    kind = frame["kind"].astype(object)
    types = kind.mask(kind == "load", frame["load_type"].map(LOAD_TYPES).fillna("load"))
    generators = (kind == "generator").to_numpy()
    own = network_filiere(frame[generators])
    matched = pd.Series(own.index.map(plant_types.get), index=own.index, dtype=object)
    types.loc[generators] = own.where(own.notna(), matched).fillna("untyped")
    estimated = pd.Series(False, index=frame.index)
    estimated.loc[generators] = (own.isna() & matched.notna()).to_numpy()
    return types, estimated


def _bounds(frame: pd.DataFrame) -> tuple[pd.Series, pd.Series]:
    """``(p_min, p_max)`` without the placeholders some networks carry (RTE's
    foreign injections: ±30 000 MW)."""
    p_min, p_max = frame["min_p"].astype(float), frame["max_p"].astype(float)
    return p_min.where(p_min > -MAX_PLAUSIBLE_PMAX_MW), p_max.where(p_max < MAX_PLAUSIBLE_PMAX_MW)


def _figure(value: float | None, decimals: int = 6) -> float | None:
    """``value`` for the wire, MW to the W: a synthetic grid gives a thousand
    units one value, whose rounding would add up in a sum of the rows — to the
    kW, 0.4 MW off the Context map's total."""
    return None if value is None or value != value else round(float(value), decimals) + 0.0  # no -0.0


def build_injection_rows(before: InjectionState | None, after: InjectionState, meta: TableMeta) -> list[dict]:
    """One row per injection of ``after``, joined with ``before`` — see the
    module. Without a state to compare with, the ``before`` / ``delta``
    columns are ``None``. ``p_share``: the output in % of Pmax (none while
    pumping: Pmax bounds a production)."""
    frame = after.frame
    if not len(frame.index):
        return []
    now = _reading(after)
    then = _reading(before).reindex(frame.index) if before is not None else None
    types, estimated = _types(frame, meta.plant_types)
    p_min, p_max = _bounds(frame)
    share = (now["p"] / p_max * 100.0).where((p_max > 0) & (now["p"] >= 0))
    none = [None] * len(frame.index)
    delta = now["p"] - then["p"] if then is not None else none
    rows: list[dict[str, Any]] = []
    for iid, own_name, kind, type_, est, vl, p0, p1, dp, target, lo, hi, pct, s0, s1, at_set_point in zip(
        frame.index, frame["name"], frame["kind"], types, estimated, frame["vl"],
        then["p"] if then is not None else none, now["p"], delta, frame["target"], p_min, p_max, share,
        then["status"] if then is not None else none, now["status"], now["at_set_point"],
    ):
        rows.append({
            "id": iid,
            "name": meta.names.get(iid) or own_name or iid,
            "kind": kind, "type": type_, "type_estimated": bool(est),
            "vl": vl, **meta.place(vl),
            # A change to 0.1 MW: sharing the losses out, a load flow moves
            # every unit by some kW — an action on no injection reads 0.0.
            "p_before": _figure(p0), "p_after": _figure(p1), "p_delta": _figure(dp, 1),
            "target": _figure(target), "p_min": _figure(lo), "p_max": _figure(hi), "p_share": _figure(pct, 1),
            "at_set_point": bool(at_set_point),
            "status_before": s0 if isinstance(s0, str) else None, "status_after": s1,
        })
    return rows
