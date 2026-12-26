# Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
# This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
# If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
# you can obtain one at http://mozilla.org/MPL/2.0/.
# SPDX-License-Identifier: MPL-2.0

"""Tests for ``RecommenderService._apply_contingency_element``.

Regression guard. ``pypowsybl.network.disconnect()`` returns ``False``
without raising when an end of the branch has no breaker it may operate.
Two failures came from it, each time an N-1 variant identical to N and "no
overloads" everywhere, while the analysis found some:

- the return value was ignored: the ends that do have a breaker must be
  opened then;
- neither end has a breaker (13 branches of the small test grid, hundreds
  of the full RTE grids): the library's ``open_branches`` operates the
  switches next to the branch.
"""
from __future__ import annotations

import sys
from pathlib import Path
from unittest.mock import MagicMock

import pandas as pd
import pytest

from expert_backend.services.recommender_service import RecommenderService

SMALL_GRID = Path(__file__).resolve().parents[2] / "data" / "bare_env_small_grid_test" / "grid.xiidm"
ENDS = ["connected1", "connected2"]

# ``open_branches`` belongs to the recommender
needs_the_library = pytest.mark.skipif(
    isinstance(sys.modules["expert_op4grid_recommender"], MagicMock), reason="needs the real recommender")


def _make_net(disconnect_return, line_ids=("LINE_A",), tfo_ids=()):
    net = MagicMock(name="net")
    net.disconnect = MagicMock(return_value=disconnect_return)
    net.update_lines = MagicMock()
    net.update_2_windings_transformers = MagicMock()
    # Open at one end, once told to.
    ends = {"voltage_level1_id": "V1", "voltage_level2_id": "V2", "connected1": False, "connected2": True}
    net.get_lines = MagicMock(return_value=pd.DataFrame(ends, index=list(line_ids)))
    net.get_2_windings_transformers = MagicMock(
        return_value=pd.DataFrame(ends, index=list(tfo_ids))
    )
    return net


def test_disconnect_success_skips_fallback():
    service = RecommenderService()
    net = _make_net(disconnect_return=True)
    assert service._apply_contingency_element(net, "LINE_A") is True
    net.disconnect.assert_called_once_with("LINE_A")
    net.update_lines.assert_not_called()
    net.update_2_windings_transformers.assert_not_called()


@needs_the_library
def test_falls_back_to_update_lines_when_disconnect_returns_false():
    """Real-world regression: pypowsybl returned False silently for
    P.SAOL31RONCI on the bare_env_small_grid_test grid, leaving the
    N-1 variant identical to N and blanking the sidebar overloads +
    orange halos."""
    service = RecommenderService()
    net = _make_net(disconnect_return=False)
    assert service._apply_contingency_element(net, "LINE_A") is True
    net.update_lines.assert_called_once_with(
        id=["LINE_A"], connected1=[False], connected2=[False]
    )
    net.update_2_windings_transformers.assert_not_called()


@needs_the_library
def test_falls_back_to_update_2wt_for_transformer():
    service = RecommenderService()
    net = _make_net(disconnect_return=False, line_ids=(), tfo_ids=("TRAFO_1",))
    assert service._apply_contingency_element(net, "TRAFO_1") is True
    net.update_2_windings_transformers.assert_called_once_with(
        id=["TRAFO_1"], connected1=[False], connected2=[False]
    )
    net.update_lines.assert_not_called()


@needs_the_library
def test_disconnect_exception_also_triggers_fallback():
    service = RecommenderService()
    net = _make_net(disconnect_return=False)
    net.disconnect = MagicMock(side_effect=RuntimeError("boom"))
    assert service._apply_contingency_element(net, "LINE_A") is True
    net.update_lines.assert_called_once()


def test_returns_false_when_element_not_found():
    """Unknown equipment id — no fallback available; log + return
    False so the caller can surface the issue."""
    service = RecommenderService()
    net = _make_net(disconnect_return=False, line_ids=(), tfo_ids=())
    assert service._apply_contingency_element(net, "MYSTERY_X") is False
    net.update_lines.assert_not_called()
    net.update_2_windings_transformers.assert_not_called()


# --- On the real small grid -----------------------------------------------------


@pytest.fixture(scope="module")
def grid():
    pn = pytest.importorskip("pypowsybl.network")
    if isinstance(pn, MagicMock):
        pytest.skip("pypowsybl is mocked")
    return pn.load(str(SMALL_GRID))


def _ends(network):
    return pd.concat([network.get_lines(attributes=ENDS), network.get_2_windings_transformers(attributes=ENDS)])


def test_every_branch_in_service_can_be_the_contingency(grid):
    """Pypowsybl alone leaves 13 of them in service (11 before its 1.16)."""
    service = RecommenderService()
    before = _ends(grid)
    in_service = list(before.index[before["connected1"] & before["connected2"]])
    base = grid.get_working_variant_id()

    for branch in in_service:
        grid.clone_variant(base, "contingency", True)
        grid.set_working_variant("contingency")
        try:
            assert service._apply_contingency_element(grid, branch) is True
            after = _ends(grid)
        finally:
            grid.set_working_variant(base)
        assert not after.loc[branch].all(), branch
        assert after.drop(branch).equals(before.drop(branch)), branch


def test_the_diagram_and_the_analysis_open_the_same_ends(grid):
    """Two paths, one rule: the variant of the N-1 diagram and the N-1 state of
    the analysis (``NetworkManager.disconnect_line``)."""
    from expert_op4grid_recommender.pypowsybl_backend import NetworkManager

    service, nm = RecommenderService(), NetworkManager(network=grid)
    before = _ends(grid)
    differ = []
    for branch in before.index[before["connected1"] & before["connected2"]]:
        ends = []
        for take_out in (lambda b: service._apply_contingency_element(grid, b), nm.disconnect_line):
            grid.clone_variant(nm.base_variant_id, "contingency", True)
            grid.set_working_variant("contingency")
            take_out(branch)
            ends.append(tuple(_ends(grid).loc[branch]))
            grid.set_working_variant(nm.base_variant_id)
        if ends[0] != ends[1]:
            differ.append((branch, ends))
    assert differ == []
