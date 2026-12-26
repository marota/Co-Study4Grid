# Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
# This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
# If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
# you can obtain one at http://mozilla.org/MPL/2.0/.
# SPDX-License-Identifier: MPL-2.0
"""The card of a prioritized action, from the recommender's own entry.

:func:`action_enricher` reads once what all the cards of an analysis share, so
that they can be built one by one while the actions are assessed
(``step2_actions.py``) or all at the end (``AnalysisMixin._enrich_actions``).
"""
from __future__ import annotations

from collections.abc import Callable
from typing import Any

from expert_op4grid_recommender import config

from expert_backend.services.analysis.action_enrichment import (
    compute_lines_overloaded_after,
    compute_lines_overloaded_after_rho,
    compute_loading_evolution,
    derive_non_convergence,
    extract_action_topology,
    monitored_line_names,
    name_switches_in,
    scale_rho_series,
)
from expert_backend.services.antenna_aggregates import antenna_aggregate_descriptions
from expert_backend.services.sanitize import sanitize_for_json


def action_enricher(
    service: Any, lines_overloaded_names: list[str] | None = None, action_scores: Any = None,
) -> Callable[[str, Any], dict]:
    """``enrich(action_id, action_data)``: the JSON-ready card of an action of
    ``service``'s analysis. The monitored lines — a pass over every limit of
    the grid — are read here, once.

    ``action_scores`` names the evacuation-antenna aggregates the library
    leaves without a description.
    """
    monitoring_factor = getattr(config, "MONITORING_FACTOR_THERMAL_LIMITS", 0.95)
    obs_n1 = service._obs_n1_from_context()
    monitored = monitored_line_names(obs_n1, service._get_monitoring_parameters)
    constraints = (service._analysis_context or {}).get("lines_overloaded_names_all") or lines_overloaded_names

    def enrich(action_id: str, action_data: Any) -> dict:
        rho_before_raw = action_data.get("rho_before")
        rho_after_raw = action_data.get("rho_after")
        max_rho_raw = action_data.get("max_rho")
        max_rho_line = action_data.get("max_rho_line", "")

        rho_before = scale_rho_series(rho_before_raw, monitoring_factor)
        rho_after = scale_rho_series(rho_after_raw, monitoring_factor)
        max_rho = (max_rho_raw * monitoring_factor) if max_rho_raw is not None else None

        non_convergence = derive_non_convergence(action_data)

        lines_overloaded_after = compute_lines_overloaded_after(
            action_data.get("lines_overloaded_after"),
            rho_after_raw,
            lines_overloaded_names,
            max_rho_raw,
            max_rho_line,
        )

        enriched = {
            "description_unitaire": (
                action_data.get("description_unitaire")
                or antenna_aggregate_descriptions(action_scores, action_id).get("description_unitaire")
                or "No description available"
            ),
            "rho_before": sanitize_for_json(rho_before),
            "rho_after": sanitize_for_json(rho_after),
            "max_rho": sanitize_for_json(max_rho),
            "max_rho_line": max_rho_line,
            "is_rho_reduction": bool(action_data.get("is_rho_reduction", False)),
            "non_convergence": non_convergence,
            "lines_overloaded_after": sanitize_for_json(lines_overloaded_after),
            "lines_overloaded_after_rho": sanitize_for_json(compute_lines_overloaded_after_rho(
                lines_overloaded_after, action_data.get("observation"), monitoring_factor)),
            "loading_evolution": sanitize_for_json(compute_loading_evolution(
                obs_n1, action_data.get("observation"), max_rho_line, monitoring_factor, monitored,
                constraints=constraints, overloaded_after=lines_overloaded_after)),
        }

        action_obj = action_data.get("action")
        if action_obj is not None:
            enriched["action_topology"] = extract_action_topology(
                action_obj, action_id, service._dict_action
            )
            enriched["description_unitaire"] = name_switches_in(
                enriched["description_unitaire"], enriched["action_topology"])

        load_shedding = service._compute_load_shedding_details(action_data)
        if load_shedding:
            enriched["load_shedding_details"] = load_shedding

        # Curtailment and redispatch are mutually exclusive families: both
        # encode ``set_gen_p`` but a ``redispatch_`` action targets a
        # dispatchable generator that curtailment would reject anyway. Skip
        # the curtailment pass for redispatch actions — it would otherwise
        # iterate the generator(s) and probe ``is_renewable_gen`` only to
        # return None.
        if action_id.startswith("redispatch_"):
            redispatch = service._compute_redispatch_details(action_data)
            if redispatch:
                enriched["redispatch_details"] = redispatch
        else:
            curtailment = service._compute_curtailment_details(action_data)
            if curtailment:
                enriched["curtailment_details"] = curtailment

        pst_details = service._compute_pst_details(action_data)
        if pst_details:
            enriched["pst_details"] = pst_details

        return enriched

    return enrich
