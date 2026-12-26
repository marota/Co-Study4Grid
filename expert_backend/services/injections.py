# Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
# This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
# If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
# you can obtain one at http://mozilla.org/MPL/2.0/.
# SPDX-License-Identifier: MPL-2.0
# This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

"""Every injection of a network state as one table: generators, batteries, loads.

The *Injections* tables list it (``services/state_tables``), read from a
variant of the shared network (:func:`read_injections`) or, once at load, by
the Context tab's snapshot (:func:`injection_frame`). It imports neither, so
both can: what a generator's type is, or how a row reads, is theirs.

Powers read as an operator does: ``p``, ``target`` and the bounds are the
PRODUCTION of a generator or a battery (a unit that pumps, a battery that
charges: negative) and the CONSUMPTION of a load. IIDM's ``p`` is what the
injection draws from its bus instead, so a production is negative there.
"""
from __future__ import annotations

from typing import Any

import pandas as pd

#: Generator property naming the generation type (Convergence).
GENRE_PROPERTY = "genreCvg"
#: Generator property naming the fuel (powerplantmatching's types).
CARRIER_PROPERTY = "carrier"
#: Load property naming the country a fictitious load exchanges with.
NEIGHBOUR_PROPERTY = "neighbour"

#: ``kind``: ``generator``, ``battery``, ``load`` or ``exchange`` (a fictitious
#: load that stands for a neighbour the grid leaves out: ``p`` > 0 = export).
#: ``p`` is NaN where the state carries no flow; ``genre`` / ``carrier`` /
#: ``source`` tag a generator's type, ``load_type`` a load's.
COLUMNS = ["kind", "name", "vl", "p", "target", "min_p", "max_p", "connected",
           "genre", "source", "carrier", "load_type", "neighbour"]


def _column(df: pd.DataFrame, name: str, default: Any) -> pd.Series:
    return df[name] if name in df.columns else pd.Series(default, index=df.index)


def _text(df: pd.DataFrame, name: str) -> pd.Series:
    return _column(df, name, "").fillna("").astype(str)


def _numbers(df: pd.DataFrame, name: str) -> pd.Series:
    return pd.to_numeric(_column(df, name, float("nan")), errors="coerce").astype(float)


def _part(df: pd.DataFrame | None, kind: str) -> pd.DataFrame | None:
    """One equipment table in the shared columns; ``None`` when it is empty."""
    if df is None or not len(df.index):
        return None
    connected = _column(df, "connected", True).fillna(False).astype(bool)
    p = _numbers(df, "p").where(connected)
    if kind != "load":
        p = 0.0 - p  # not `-p`: a unit at rest would read -0.0
    part = pd.DataFrame({
        "kind": kind, "name": _text(df, "name"), "vl": _text(df, "voltage_level_id"),
        "p": p, "target": _numbers(df, "p0" if kind == "load" else "target_p"),
        "min_p": _numbers(df, "min_p"), "max_p": _numbers(df, "max_p"), "connected": connected,
        "genre": _text(df, GENRE_PROPERTY), "source": _text(df, "energy_source"),
        "carrier": _text(df, CARRIER_PROPERTY), "load_type": _text(df, "type"),
        "neighbour": _text(df, NEIGHBOUR_PROPERTY),
    })
    part.index = part.index.astype(str)
    if kind == "load":
        exchange = (part["load_type"] == "FICTITIOUS") & (part["neighbour"] != "")
        part["kind"] = part["kind"].mask(exchange, "exchange")
    return part


def injection_frame(generators: pd.DataFrame | None, loads: pd.DataFrame | None,
                    batteries: pd.DataFrame | None = None) -> pd.DataFrame:
    """The network's tables as one (:data:`COLUMNS`), indexed by element id —
    connected or not. Pass them with ``all_attributes=True``: the types and
    the neighbours are IIDM properties, extra columns."""
    parts = [p for p in (_part(generators, "generator"), _part(batteries, "battery"),
                         _part(loads, "load")) if p is not None]
    return pd.concat(parts)[COLUMNS] if parts else pd.DataFrame(columns=COLUMNS)


def _table(network: Any, getter: str) -> pd.DataFrame | None:
    """``network.<getter>()`` with its properties; ``None`` for a network (or
    a pypowsybl version) without such a table."""
    fetch = getattr(network, getter, None)
    if fetch is None:
        return None
    df = fetch(all_attributes=True)
    return df if isinstance(df, pd.DataFrame) else None


def read_batteries(network: Any) -> pd.DataFrame | None:
    """The network's batteries, for a caller that reads the other tables itself."""
    return _table(network, "get_batteries")


def read_injections(network: Any) -> pd.DataFrame:
    """:func:`injection_frame` of ``network``'s working variant."""
    return injection_frame(_table(network, "get_generators"), _table(network, "get_loads"),
                           read_batteries(network))
