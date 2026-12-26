# Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
# This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
# If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
# you can obtain one at http://mozilla.org/MPL/2.0/.
# SPDX-License-Identifier: MPL-2.0
# This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

"""State-table mixin for RecommenderService — the *Table* of the Network (N),
Contingency (N-1) and Remedial action tabs (and of an action card).

Positions the variants and reads them; the rows are built by
``services/state_tables``. The Context tab's tables come from its snapshot
instead (``state_tables/context_tables``): no variant, no lock.
"""
from __future__ import annotations

from typing import TYPE_CHECKING, Any, NamedTuple

from expert_backend.services.injections import read_injections
from expert_backend.services.service_lock import with_network_lock
from expert_backend.services.state_tables.branch_rows import build_branch_rows, read_branch_states
from expert_backend.services.state_tables.injection_rows import (
    OFF_VOLTAGE,
    UNKNOWN,
    InjectionState,
    build_injection_rows,
)
from expert_backend.services.state_tables.places import study_table_meta

if TYPE_CHECKING:
    from expert_backend.services._recommender_state import RecommenderState

    _Base = RecommenderState
else:
    _Base = object


class _Solved(NamedTuple):
    """A state of the study: where its variant is, and how its load flow ended."""

    network: Any
    variant_id: str
    convergence: dict[str, Any]


class StateTableMixin(_Base):
    """Mixin providing the tables of the study's states."""

    def _base_state(self, contingency: list[str]) -> _Solved:
        """The contingency state, or N without any element."""
        n = self._get_base_network()
        variant_id = self._get_contingency_variant(contingency)
        # Only reached for a variant whose status nothing kept: it re-runs the
        # load flow on the working variant, so it must be this one.
        original_variant = n.get_working_variant_id()
        n.set_working_variant(variant_id)
        try:
            converged, lf_status = self._lf_status_for_variant(n, variant_id, contingency)
        finally:
            n.set_working_variant(original_variant)
        return _Solved(n, variant_id, {"lf_converged": converged, "lf_status": lf_status,
                                       "non_convergence": None if converged else lf_status})

    def _action_state(self, action_id: str) -> _Solved:
        obs = self._require_action(action_id)[action_id]["observation"]
        convergence: dict[str, Any] = {}
        self._attach_convergence_from_obs(convergence, obs)
        return _Solved(obs._network_manager.network, obs._variant_id, convergence)

    def _read_state(self, state: _Solved, view: str) -> Any:
        """What ``view`` lists of ``state``; its network's variant is restored."""
        network = state.network
        original_variant = network.get_working_variant_id()
        network.set_working_variant(state.variant_id)
        try:
            if view == "flows":
                return read_branch_states(network, self._side_limits_for(network))
            return InjectionState(read_injections(network),
                                  OFF_VOLTAGE if state.convergence["lf_converged"] else UNKNOWN)
        finally:
            network.set_working_variant(original_variant)

    @with_network_lock
    def get_state_table(self, state: str, view: str, disconnected_elements: Any = None,
                        action_id: str | None = None) -> dict[str, Any]:
        """Every branch (``view`` ``flows``) or every injection
        (``injections``) of a state of the study — ``n``, ``contingency``
        (after ``disconnected_elements``) or ``action`` (after ``action_id``,
        on the contingency it was simulated on) — beside the state it is
        compared with (``reference``): N for the contingency, the contingency
        for an action, nothing for N."""
        contingency: list[str] = []
        reference: str | None = None
        if state == "action":
            contingency = list(self._last_disconnected_elements or [])
            solved, reference = self._action_state(str(action_id)), "contingency"
        elif state == "contingency":
            contingency = self._normalize_contingency_elements(disconnected_elements)
            solved, reference = self._base_state(contingency), "n"
        else:
            solved = self._base_state([])
        now = self._read_state(solved, view)
        before: Any = None
        if reference is not None:
            before = self._read_state(self._base_state(contingency if state == "action" else []), view)
        meta, mesh = study_table_meta()
        rows = (build_branch_rows(before, now, meta) if view == "flows"
                else build_injection_rows(before, now, meta))
        return {"state": state, "view": view, "reference": reference,
                "action_id": action_id if state == "action" else None,
                "contingency": contingency, "zone_mesh": mesh, "countries": meta.country_names,
                **solved.convergence, "rows": rows}
