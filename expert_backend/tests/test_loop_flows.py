# Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
# This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
# If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
# you can obtain one at http://mozilla.org/MPL/2.0/.
# SPDX-License-Identifier: MPL-2.0

"""The N and N-1 states show the current of a transformer looped on one node.

A closed coupler short-circuits the phase shifter it is in parallel with.
OpenLoadFlow leaves that phase shifter out and gives it no flow, which the
diagrams and the tables read as 0 %. The recommender's ``complete_loop_flows``
gives it its flow after each load flow; the ones the app runs itself, for the
N and N-1 diagrams, need it as well.
"""
from __future__ import annotations

import sys
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pandas as pd
import pytest

from expert_backend.services import recommender_service as module
from expert_backend.services.diagram.overloads import get_branch_loading
from expert_backend.services.recommender_service import RecommenderService

needs_the_library = pytest.mark.skipif(
    isinstance(sys.modules["pypowsybl"], MagicMock)
    or isinstance(sys.modules["expert_op4grid_recommender"], MagicMock),
    reason="needs the real pypowsybl and recommender")


@pytest.mark.parametrize("statuses, completed", [
    (["CONVERGED"], True),
    (["FAILED", "CONVERGED"], True),  # the slow mode, after the fast one
    (["FAILED", "FAILED"], False),
])
def test_the_flows_are_completed_once_the_load_flow_converged(statuses, completed):
    import pypowsybl.loadflow as lf

    results = [[SimpleNamespace(status=getattr(lf.ComponentStatus, status))] for status in statuses]
    network = MagicMock(name="network")
    with patch.object(lf, "run_ac", side_effect=results) as run_ac, \
            patch.object(module, "complete_loop_flows") as complete:
        got = RecommenderService()._run_ac_with_fallback(network, lf.Parameters())

    assert got is results[-1]
    assert run_ac.call_count == len(statuses)
    assert [call.args for call in complete.call_args_list] == [(network,)] * completed


def _short_circuited_phase_shifter():
    """A 6 degree phase shifter ``T`` of 6 ohms, its coupler closed; two lines to a load."""
    import pypowsybl.network as pn

    n = pn.create_empty()
    n.create_substations(id=["SA", "SB"])
    n.create_voltage_levels(id=["A", "B"], substation_id=["SA", "SB"],
                            topology_kind=["BUS_BREAKER"] * 2, nominal_v=[400.0] * 2)
    n.create_buses(id=["A1", "A2", "B1"], voltage_level_id=["A", "A", "B"])
    n.create_switches(id="COUPLER", voltage_level_id="A", bus1_id="A1", bus2_id="A2",
                      kind="BREAKER", open=False)
    n.create_lines(id=["L1", "L2"], voltage_level1_id=["A"] * 2, bus1_id=["A1", "A2"],
                   voltage_level2_id=["B"] * 2, bus2_id=["B1"] * 2, r=[0.4] * 2, x=[12.0] * 2,
                   g1=[0.0] * 2, b1=[0.0] * 2, g2=[0.0] * 2, b2=[0.0] * 2)
    n.create_2_windings_transformers(id="T", voltage_level1_id="A", bus1_id="A1",
                                     voltage_level2_id="A", bus2_id="A2", rated_u1=400.0,
                                     rated_u2=400.0, r=0.0, x=6.0, g=0.0, b=0.0)
    n.create_phase_tap_changers(
        pd.DataFrame.from_records(index="id", data=[
            dict(id="T", tap=0, low_tap=0, regulation_mode="CURRENT_LIMITER", target_deadband=0.0)]),
        pd.DataFrame.from_records(index="id", data=[
            dict(id="T", r=0.0, x=0.0, g=0.0, b=0.0, rho=1.0, alpha=6.0)]))
    n.create_operational_limits(pd.DataFrame.from_records(index="element_id", data=[
        dict(element_id="T", side=side, name="permanent_limit", type="CURRENT", value=2000.0,
             acceptable_duration=-1) for side in ("ONE", "TWO")]))
    n.create_generators(id="G", voltage_level_id="A", bus_id="A1", target_p=300.0, min_p=0.0,
                        max_p=1000.0, target_v=400.0, voltage_regulator_on=True)
    n.create_loads(id="D", voltage_level_id="B", bus_id="B1", p0=300.0, q0=20.0)
    return n


@needs_the_library
@pytest.mark.parametrize("contingency", [[], ["L1"]])
def test_a_short_circuited_phase_shifter_shows_its_overload(contingency):
    service = RecommenderService()
    network = service._base_network = _short_circuited_phase_shifter()

    network.set_working_variant(service._get_contingency_variant(contingency))

    # 400 kV / sqrt(3) x 2 sin(3 deg) / 6 ohms = 4 029 A
    assert get_branch_loading(network)["T"] == [pytest.approx(201.4, abs=0.1)] * 2
