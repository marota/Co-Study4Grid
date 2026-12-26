# Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
# This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
# If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
# you can obtain one at http://mozilla.org/MPL/2.0/.
# SPDX-License-Identifier: MPL-2.0
# This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

"""The Context tab's tables: the situation as loaded, like its map.

Both come from the snapshot ``/api/config`` captured (``context_map/snapshot``),
never from a variant, so they need no network lock and wait behind no
diagram; the names and the current limits read beside it do not change with
the variant.
"""
from __future__ import annotations

from typing import Any

from expert_backend.services.context_map import context_map_service
from expert_backend.services.context_map.snapshot import NetworkSnapshot
from expert_backend.services.diagram.overloads import side_limits
from expert_backend.services.network_service import network_service
from expert_backend.services.state_tables.consignation_rows import build_consignation_rows
from expert_backend.services.state_tables.injection_rows import SET_POINT, InjectionState, build_injection_rows
from expert_backend.services.state_tables.places import TableMeta, study_table_meta


def _consignations(snap: NetworkSnapshot, meta: TableMeta) -> list[dict]:
    network = network_service.network
    limits = side_limits(network) if network is not None and not snap.consignations.empty else {}
    return build_consignation_rows(snap, meta, limits)


def context_table(view: str) -> dict[str, Any] | None:
    """The Context tab's ``injections`` or ``consignations`` table; ``None``
    before a study is loaded."""
    study = context_map_service.study()
    if study is None:
        return None
    _, snap = study
    meta, mesh = study_table_meta()
    rows = (_consignations(snap, meta) if view == "consignations"
            else build_injection_rows(None, InjectionState(snap.injections, SET_POINT), meta))
    return {"state": "context", "view": view, "reference": None, "action_id": None, "contingency": [],
            "zone_mesh": mesh, "countries": meta.country_names,
            "lf_converged": None, "lf_status": None, "non_convergence": None, "rows": rows}
