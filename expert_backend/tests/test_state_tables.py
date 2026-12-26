# Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
# This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
# If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
# you can obtain one at http://mozilla.org/MPL/2.0/.
# SPDX-License-Identifier: MPL-2.0
# This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

"""The *Table* of each tab: its rows (``services/state_tables``,
``services/injections``) and the states they are read from
(``StateTableMixin``, ``context_tables``). The route:
``test_state_table_api.py``."""
from __future__ import annotations

from collections import Counter
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import numpy as np
import pandas as pd
import pytest

from expert_backend.services.context_map.aggregate import Zoning
from expert_backend.services.context_map.plants import PlantMatching
from expert_backend.services.context_map.service import ContextMapService
from expert_backend.services.diagram_mixin import DiagramMixin
from expert_backend.services.injections import COLUMNS, injection_frame, read_injections
from expert_backend.services.state_table_mixin import StateTableMixin
from expert_backend.services.state_tables import context_tables
from expert_backend.services.state_tables.branch_rows import BranchState, build_branch_rows, read_branch_states
from expert_backend.services.state_tables.consignation_rows import build_consignation_rows
from expert_backend.services.state_tables.injection_rows import (
    OFF_VOLTAGE,
    SET_POINT,
    UNKNOWN,
    InjectionState,
    build_injection_rows,
)
from expert_backend.services.state_tables.places import TableMeta, study_table_meta, zone_places
from expert_backend.tests.test_context_map import FakeNetwork, _gen, _line

NAN = float("nan")


def _state(**branches) -> BranchState:
    """``name=(kind, vl1, vl2, p1, status, loading)`` per branch."""
    state = BranchState()
    for bid, (kind, vl1, vl2, p1, status, loading) in branches.items():
        state.kind[bid], state.vl1[bid], state.vl2[bid] = kind, vl1, vl2
        state.p1[bid], state.status[bid] = p1, status
        if loading is not None:
            state.loading[bid] = loading
    return state


META = TableMeta(
    names={"L1": "LINE ONE"},
    vl_names={"VL_A": "ALPHA 400kV", "VL_B": "BETA 400kV"},
    nominal_kv={"VL_A": 400.0, "VL_B": 400.0, "VL_C": 225.0},
    vl_region={"VL_A": "Lyon"},
    vl_country={"VL_A": "FR", "VL_B": "CH"},
    country_names={"FR": "France", "CH": "Switzerland"},
)


class TestBuildBranchRows:
    def test_flows_loadings_and_their_changes(self):
        before = _state(L1=("line", "VL_A", "VL_B", 100.0, "closed", 80.0))
        after = _state(L1=("line", "VL_A", "VL_B", 130.04, "closed", 104.06))
        [row] = build_branch_rows(before, after, META)
        assert row["p_before"] == 100.0 and row["p_after"] == 130.0
        assert row["p_delta"] == 30.0
        assert row["loading_before"] == 80.0 and row["loading_after"] == 104.1
        assert row["loading_delta"] == 24.1

    def test_a_shrinking_flow_reads_negative_whatever_its_direction(self):
        """Terminal-aware, as the Impacts view: a flow from end 2 to end 1
        (negative p1) that shrinks changes by a negative amount."""
        before = _state(L1=("line", "VL_A", "VL_B", -200.0, "closed", None))
        after = _state(L1=("line", "VL_A", "VL_B", -150.0, "closed", None))
        [row] = build_branch_rows(before, after, META)
        assert row["p_before"] == -200.0 and row["p_after"] == -150.0
        assert row["p_delta"] == -50.0

    def test_a_reversed_flow_changes_by_the_sum_of_both(self):
        before = _state(L1=("line", "VL_A", "VL_B", 30.0, "closed", None))
        after = _state(L1=("line", "VL_A", "VL_B", -50.0, "closed", None))
        [row] = build_branch_rows(before, after, META)
        assert row["p_delta"] == 80.0

    def test_no_loading_without_a_limit_on_either_side(self):
        before = _state(L1=("line", "VL_A", "VL_B", 10.0, "closed", None))
        after = _state(L1=("line", "VL_A", "VL_B", 12.0, "closed", 40.0))
        [row] = build_branch_rows(before, after, META)
        assert row["loading_before"] is None and row["loading_after"] == 40.0
        assert row["loading_delta"] is None

    def test_ends_places_names_and_statuses(self):
        before = _state(L1=("line", "VL_A", "VL_B", 10.0, "closed", 10.0),
                        T1=("transformer", "VL_A", "VL_C", 5.0, "closed", 5.0))
        after = _state(L1=("line", "VL_A", "VL_B", 0.0, "open", 0.0),
                       T1=("transformer", "VL_A", "VL_C", 15.0, "half", 15.0))
        rows = {r["id"]: r for r in build_branch_rows(before, after, META)}
        line, trafo = rows["L1"], rows["T1"]
        assert line["name"] == "LINE ONE" and trafo["name"] == "T1"
        assert line["kind"] == "line" and trafo["kind"] == "transformer"
        assert (line["vl1_name"], line["vl2_name"]) == ("ALPHA 400kV", "BETA 400kV")
        assert trafo["vl2_name"] == "VL_C"  # no display name: the id
        assert (trafo["kv1"], trafo["kv2"]) == (400.0, 225.0)
        assert (line["region1"], line["region2"]) == ("Lyon", None)
        assert (line["country1"], line["country2"]) == ("FR", "CH")
        assert (line["status_before"], line["status_after"]) == ("closed", "open")
        assert trafo["status_after"] == "half"

    def test_a_branch_the_before_state_misses_reads_no_flow(self):
        before = _state()
        after = _state(L1=("line", "VL_A", "VL_B", 25.0, "closed", 30.0))
        [row] = build_branch_rows(before, after, META)
        assert row["p_before"] == 0.0 and row["p_delta"] == 25.0
        assert row["loading_before"] is None and row["status_before"] == "closed"

    def test_a_state_compared_with_nothing_has_its_own_figures_only(self):
        """The N table: same columns, the ``before`` and the changes empty."""
        [row] = build_branch_rows(None, _state(L1=("line", "VL_A", "VL_B", 25.0, "closed", 30.0)), META)
        assert (row["p_after"], row["loading_after"], row["status_after"]) == (25.0, 30.0, "closed")
        assert [row[k] for k in ("p_before", "p_delta", "loading_before", "loading_delta", "status_before")] == [None] * 5


def _frame(rows: dict[str, dict]) -> pd.DataFrame:
    return pd.DataFrame.from_dict(rows, orient="index")


class TestReadBranchStates:
    def test_reads_lines_and_transformers_with_their_loading(self):
        lines = _frame({
            "L1": {"voltage_level1_id": "VL_A", "voltage_level2_id": "VL_B", "p1": 50.0,
                   "connected1": True, "connected2": True, "i1": 500.0, "i2": 480.0},
            "L2": {"voltage_level1_id": "VL_A", "voltage_level2_id": "VL_B", "p1": np.nan,
                   "connected1": False, "connected2": True, "i1": np.nan, "i2": 3.0},
        })
        trafos = _frame({
            "T1": {"voltage_level1_id": "VL_A", "voltage_level2_id": "VL_C", "p1": -20.0,
                   "connected1": False, "connected2": False, "i1": np.nan, "i2": np.nan},
        })
        network = MagicMock()
        network.get_lines.side_effect = lambda attributes: lines[attributes]
        network.get_2_windings_transformers.side_effect = lambda attributes: trafos[attributes]
        limits = {"L1": {"ONE": 1000.0}, "T1": {"TWO": 100.0}}

        state = read_branch_states(network, limits)

        assert state.kind == {"L1": "line", "L2": "line", "T1": "transformer"}
        assert state.p1 == {"L1": 50.0, "L2": 0.0, "T1": -20.0}
        assert state.status == {"L1": "closed", "L2": "half", "T1": "open"}
        assert state.vl2["T1"] == "VL_C"
        # The larger end; a branch without a limit has none.
        assert state.loading == {"L1": 50.0, "T1": 0.0}


class _Net:
    """A network of DataFrames: ``get_<table>(attributes=…)`` returns its frame."""

    def __init__(self, **tables: pd.DataFrame) -> None:
        empty = pd.DataFrame(columns=["voltage_level1_id", "voltage_level2_id", "p1", "connected1", "connected2", "i1", "i2"])
        self.tables = {"lines": empty, "2_windings_transformers": empty, **tables}

    def __getattr__(self, getter: str):
        if not getter.startswith("get_") or getter[4:] not in self.tables:
            raise AttributeError(getter)
        frame = self.tables[getter[4:]]
        return lambda attributes=None, **_: frame if attributes is None else frame[[c for c in attributes if c in frame.columns]]


class TestEveryKindOfBranch:
    def test_phase_shifters_are_told_apart_from_transformers(self):
        trafos = _frame({
            "T1": {"voltage_level1_id": "A", "voltage_level2_id": "B", "p1": 10.0, "connected1": True, "connected2": True, "i1": 1.0, "i2": 1.0},
            "PST": {"voltage_level1_id": "A", "voltage_level2_id": "B", "p1": 20.0, "connected1": True, "connected2": True, "i1": 1.0, "i2": 1.0},
        })
        net = _Net(**{"2_windings_transformers": trafos}, phase_tap_changers=_frame({"PST": {"tap": 3}}))
        state = read_branch_states(net, {})
        assert state.kind == {"T1": "transformer", "PST": "pst"}

    def test_a_three_winding_transformer_is_one_row_its_most_loaded_leg(self):
        t3 = _frame({"T3": {
            "voltage_level1_id": "HV", "voltage_level2_id": "MV", "voltage_level3_id": "LV",
            "p1": 80.0, "i1": 100.0, "i2": 150.0, "i3": 10.0,
            "connected1": True, "connected2": True, "connected3": False,
        }})
        net = _Net(**{"3_windings_transformers": t3})
        state = read_branch_states(net, {"T3": {"ONE": 200.0, "TWO": 200.0, "THREE": 5.0}})
        assert state.kind["T3"] == "transformer3"
        assert (state.vl1["T3"], state.vl2["T3"], state.vl3["T3"]) == ("HV", "MV", "LV")
        assert state.loading["T3"] == 200.0  # leg 3: 10 A on a 5 A limit
        assert state.status["T3"] == "half"
        meta = TableMeta(vl_names={"LV": "LOW 63kV"}, nominal_kv={"HV": 400.0, "MV": 225.0, "LV": 63.0})
        [row] = build_branch_rows(state, state, meta)
        assert (row["kv1"], row["kv2"], row["kv3"], row["vl3_name"]) == (400.0, 225.0, 63.0, "LOW 63kV")

    def test_tie_lines_pair_their_dangling_lines_and_the_others_end_at_the_boundary(self):
        dl = _frame({
            "DL1": {"name": "", "voltage_level_id": "FR", "p": 300.0, "i": 400.0, "connected": True, "pairing_key": "X1", "ucte_xnode_code": "", "tie_line_id": "TL"},
            "DL2": {"name": "", "voltage_level_id": "DE", "p": -298.0, "i": 410.0, "connected": True, "pairing_key": "X1", "ucte_xnode_code": "", "tie_line_id": "TL"},
            "DL3": {"name": "FR_ES_.TDAR 6", "voltage_level_id": "FR", "p": -110.0, "i": 270.0, "connected": True, "pairing_key": "XES1", "ucte_xnode_code": "", "tie_line_id": ""},
        })
        ties = _frame({"TL": {"dangling_line1_id": "DL1", "dangling_line2_id": "DL2"}})
        net = _Net(dangling_lines=dl, tie_lines=ties)
        state = read_branch_states(net, {"DL2": {"": 500.0}, "DL3": {"ONE": 540.0}})
        assert state.kind == {"TL": "tie_line", "DL3": "dangling"}
        assert (state.vl1["TL"], state.vl2["TL"], state.p1["TL"]) == ("FR", "DE", 300.0)
        assert state.loading["TL"] == 82.0  # DL2: 410 / 500, DL1 without a limit
        assert state.loading["DL3"] == 50.0
        meta = TableMeta(nominal_kv={"FR": 225.0})
        rows = {r["id"]: r for r in build_branch_rows(state, state, meta)}
        boundary = rows["DL3"]
        assert boundary["name"] == "FR_ES_.TDAR 6"
        assert (boundary["vl2_name"], boundary["kv2"], boundary["country2"]) == ("Boundary XES1", 225.0, None)

    def test_hvdc_lines_run_between_their_converter_stations(self):
        hvdc = _frame({"H1": {"name": "IFA", "converter_station1_id": "CS1", "converter_station2_id": "CS2", "connected1": True, "connected2": True}})
        vsc = _frame({
            "CS1": {"voltage_level_id": "MANDA", "p": 950.0, "connected": True},
            "CS2": {"voltage_level_id": "SELLINDGE", "p": -930.0, "connected": True},
        })
        net = _Net(hvdc_lines=hvdc, vsc_converter_stations=vsc)
        state = read_branch_states(net, {})
        assert state.kind == {"H1": "hvdc"}
        assert (state.vl1["H1"], state.vl2["H1"], state.p1["H1"]) == ("MANDA", "SELLINDGE", 950.0)
        assert state.loading["H1"] is None and state.status["H1"] == "closed"
        [row] = build_branch_rows(state, state, TableMeta())
        assert row["name"] == "IFA"


class TestZonePlaces:
    def test_regions_on_the_region_mesh_and_countries_always(self):
        zoning = Zoning(mesh="region", home="FR",
                        vl_zone={"VL_A": "LYON", "VL_B": "CH", "VL_X": "?"},
                        zone_country={"LYON": "FR", "CH": "CH", "?": ""})
        region, country, names = zone_places(zoning, {"FR": "France"}.get)
        assert region == {"VL_A": "Lyon"}
        assert country == {"VL_A": "FR", "VL_B": "CH"}
        assert names == {"FR": "France", "CH": "CH"}

    def test_no_region_on_the_country_mesh(self):
        zoning = Zoning(mesh="country", home=None, vl_zone={"VL_A": "DE"}, zone_country={"DE": "DE"})
        region, country, _ = zone_places(zoning, lambda code: None)
        assert region == {} and country == {"VL_A": "DE"}


def _units(**units) -> pd.DataFrame:
    """Generators (or batteries) as pypowsybl gives them: ``p`` negative = producing."""
    return _frame({k: {"name": "", "voltage_level_id": "VL_A", "p": NAN, "target_p": NAN, "min_p": 0.0,
                       "max_p": NAN, "connected": True, "energy_source": "OTHER", **v} for k, v in units.items()})


def _loads(**loads) -> pd.DataFrame:
    return _frame({k: {"name": "", "voltage_level_id": "VL_A", "p": NAN, "p0": NAN, "connected": True,
                       "type": "UNDEFINED", **v} for k, v in loads.items()})


class TestInjectionFrame:
    def test_powers_read_as_an_operator_does(self):
        frame = injection_frame(
            _units(G={"p": -900.0, "target_p": 905.0}, PUMP={"p": 50.0, "target_p": -50.0}),
            _loads(L={"p": 80.0, "p0": 79.0}),
            _units(B={"p": -9.0, "target_p": 9.0, "min_p": -10.0, "max_p": 10.0}))
        assert frame["p"].to_dict() == {"G": 900.0, "PUMP": -50.0, "B": 9.0, "L": 80.0}
        assert frame["target"].to_dict() == {"G": 905.0, "PUMP": -50.0, "B": 9.0, "L": 79.0}
        assert frame["kind"].to_dict() == {"G": "generator", "PUMP": "generator", "B": "battery", "L": "load"}

    def test_an_exchange_is_a_fictitious_load_with_a_neighbour(self):
        frame = injection_frame(None, _loads(
            X={"type": "FICTITIOUS", "neighbour": "GB", "p": 1500.0},
            AUX={"type": "FICTITIOUS", "p": 2.0}, L={"neighbour": "", "p": 10.0}))
        assert frame["kind"].to_dict() == {"X": "exchange", "AUX": "load", "L": "load"}

    def test_a_disconnected_injection_has_no_flow_whatever_the_file_says(self):
        frame = injection_frame(_units(G={"p": -10.0, "target_p": 100.0, "connected": False}), None)
        assert np.isnan(frame.loc["G", "p"]) and not frame.loc["G", "connected"]

    def test_a_network_without_batteries_or_any_injection(self):
        network = SimpleNamespace(get_generators=lambda all_attributes: _units(G={"p": -5.0}),
                                  get_loads=lambda all_attributes: _loads().iloc[0:0])
        assert list(read_injections(network).index) == ["G"]  # no get_batteries: an older pypowsybl
        assert list(injection_frame(None, None).columns) == COLUMNS


def _injections(before: InjectionState | None, after: InjectionState, meta: TableMeta = META) -> dict[str, dict]:
    return {r["id"]: r for r in build_injection_rows(before, after, meta)}


class TestBuildInjectionRows:
    def test_figures_changes_and_places(self):
        def state(p):
            return InjectionState(injection_frame(
                _units(G={"p": -p, "target_p": 400.0, "min_p": 100.0, "max_p": 800.0, "energy_source": "NUCLEAR"}),
                None))
        row = _injections(state(400.0), state(500.0))["G"]
        assert (row["p_before"], row["p_after"], row["p_delta"]) == (400.0, 500.0, 100.0)
        assert (row["target"], row["p_min"], row["p_max"], row["p_share"]) == (400.0, 100.0, 800.0, 62.5)
        assert (row["vl"], row["vl_name"], row["kv"], row["region"], row["country"]) == ("VL_A", "ALPHA 400kV", 400.0, "Lyon", "FR")
        assert (row["type"], row["type_estimated"], row["status_after"]) == ("nuclear", False, "connected")

    def test_a_change_the_losses_explain_reads_none(self):
        """Sharing the losses out, a load flow moves every unit by some kW."""
        def state(**p):
            return InjectionState(injection_frame(_units(**{k: {"p": -v} for k, v in p.items()}), None))
        rows = _injections(state(MOVED=100.0, NOISE=250.013), state(MOVED=99.87, NOISE=250.0))
        assert {k: r["p_delta"] for k, r in rows.items()} == {"MOVED": -0.1, "NOISE": 0.0}
        assert str(rows["NOISE"]["p_delta"]) == "0.0"  # not "-0.0"

    def test_a_sum_of_the_rows_is_the_sum_of_the_powers(self):
        """A synthetic grid gives its units one value: rounded, it adds up."""
        frame = injection_frame(_units(**{f"G{i}": {"p": -12.345678} for i in range(1000)}), None)
        rows = _injections(None, InjectionState(frame))
        assert sum(r["p_after"] for r in rows.values()) == pytest.approx(12345.678, abs=1e-3)

    def test_types_come_from_the_network_then_from_the_matched_plants(self):
        frame = injection_frame(
            _units(TAGGED={"genreCvg": "EOLIEN", "energy_source": "OTHER"}, CARRIER={"carrier": "Natural Gas"},
                   MATCHED={}, NONE={}),
            _loads(L={}, F={"type": "FICTITIOUS"}, A={"type": "AUXILIARY"}, X={"type": "FICTITIOUS", "neighbour": "IT"}),
            _units(B={}))
        meta = TableMeta(plant_types={"MATCHED": "hydro", "TAGGED": "coal"})
        rows = _injections(None, InjectionState(frame), meta)
        assert {k: r["type"] for k, r in rows.items()} == {
            "TAGGED": "wind", "CARRIER": "gas", "MATCHED": "hydro", "NONE": "untyped", "B": "battery",
            "L": "load", "F": "load_fictitious", "A": "load_auxiliary", "X": "exchange"}
        assert [k for k, r in rows.items() if r["type_estimated"]] == ["MATCHED"]

    def test_an_injection_a_contingency_leaves_off_voltage_loses_its_power(self):
        """The load flow gives it no flow, though still connected at its set point."""
        before = InjectionState(injection_frame(_units(G={"p": -1300.0, "target_p": 1298.0}), None))
        after = InjectionState(injection_frame(_units(G={"p": NAN, "target_p": 1298.0}), None), OFF_VOLTAGE)
        row = _injections(before, after)["G"]
        assert (row["p_after"], row["p_delta"]) == (0.0, -1300.0)
        assert (row["status_before"], row["status_after"]) == ("connected", "off_voltage")

    def test_without_a_converged_load_flow_nothing_is_claimed(self):
        before = InjectionState(injection_frame(None, _loads(L={"p": 50.0, "p0": 50.0})))
        after = InjectionState(injection_frame(None, _loads(L={"p0": 50.0})), UNKNOWN)
        row = _injections(before, after)["L"]
        assert (row["p_before"], row["p_after"], row["p_delta"]) == (50.0, None, None)
        assert row["status_after"] == "connected" and row["at_set_point"] is False

    def test_the_situation_reads_a_set_point_where_the_file_has_no_flow(self):
        frame = injection_frame(_units(G={"target_p": 600.0, "max_p": 900.0}, OFF={"target_p": 200.0, "connected": False}),
                                _loads(L={"p": 20.0, "p0": 25.0}))
        rows = _injections(None, InjectionState(frame, SET_POINT))
        assert {k: (r["p_after"], r["at_set_point"]) for k, r in rows.items()} == {
            "G": (600.0, True), "OFF": (0.0, False), "L": (20.0, False)}
        assert rows["OFF"]["status_after"] == "disconnected" and rows["OFF"]["target"] == 200.0
        assert rows["G"]["p_before"] is None and rows["G"]["p_delta"] is None and rows["G"]["status_before"] is None

    def test_placeholder_bounds_are_no_bounds(self):
        frame = injection_frame(_units(
            ABROAD={"p": -10.0, "min_p": -30000.0, "max_p": 30000.0}, IDLE={"p": 0.0, "min_p": 0.0, "max_p": 0.0},
            PUMP={"p": 80.0, "min_p": -100.0, "max_p": 200.0}), None)
        rows = _injections(None, InjectionState(frame))
        assert [(r["p_min"], r["p_max"], r["p_share"]) for r in rows.values()] == [
            (None, None, None), (0.0, 0.0, None), (-100.0, 200.0, None)]

    def test_names_fall_back_on_the_network_then_on_the_id(self):
        frame = injection_frame(None, _loads(SHOWN={"name": "raw"}, OWN={"name": "ROSPEZ"}, BARE={}))
        rows = _injections(None, InjectionState(frame), TableMeta(names={"SHOWN": "Load 1 — ALPHA"}))
        assert [r["name"] for r in rows.values()] == ["Load 1 — ALPHA", "ROSPEZ", "BARE"]

    def test_an_injection_the_before_state_misses(self):
        rows = _injections(InjectionState(injection_frame(None, _loads(L={"p": 1.0}))),
                           InjectionState(injection_frame(None, _loads(L={"p": 1.0}, NEW={"p": 5.0}))))
        assert (rows["NEW"]["p_before"], rows["NEW"]["p_delta"], rows["NEW"]["status_before"]) == (None, None, None)

    def test_no_injection_at_all(self):
        assert build_injection_rows(None, InjectionState(injection_frame(None, None)), META) == []


class TestConsignationRows:
    """Two 400 kV circuits A — B (one consigned), a whole 225 kV corridor out,
    a transformer beside a line that shares its two substations."""

    @pytest.fixture
    def snapshot(self):
        def circuits(**rows):
            return pd.DataFrame.from_dict(rows, orient="index", columns=["name", "vl1", "vl2", "p1", "p2", "kind"])
        return SimpleNamespace(
            consignations=pd.DataFrame.from_dict({
                "AB1": {"vl1": "A4", "vl2": "B4", "voltage": "400 kV", "kind": "line"},
                "CD1": {"vl1": "C2", "vl2": "D2", "voltage": "225 kV", "kind": "line"},
                "TR": {"vl1": "A4", "vl2": "A2", "voltage": "400 kV", "kind": "transformer"},
            }, orient="index"),
            branches=circuits(
                AB1=["", "A4", "B4", NAN, NAN, "line"],
                AB2=["", "B4", "A4", -300.0, NAN, "line"],  # the other way round, open at one end
                AB3=["", "A4", "B4", NAN, NAN, "line"],  # out, but not consigned: carries nothing
                AB_LOW=["", "A2", "B2", 40.0, -40.0, "line"],  # the same substations at 225 kV
                AB_DC=["", "A4", "B4", 900.0, -900.0, "hvdc"],
                CD1=["", "C2", "D2", NAN, NAN, "line"],
                TR=["", "A4", "A2", NAN, NAN, "transformer"],
                TR2=["", "A4", "A2", 100.0, -100.0, "transformer"]),
            vl_substation={"A4": "A", "A2": "A", "B4": "B", "B2": "B", "C2": "C", "D2": "D"},
            vl_nominal={"A4": 400.0, "A2": 225.0, "B4": 380.0, "B2": 225.0, "C2": 225.0, "D2": 225.0},
            names={"AB1": "ALPHA — BETA (1)"})

    META = TableMeta(nominal_kv={"A4": 400.0, "A2": 225.0, "B4": 380.0, "C2": 225.0, "D2": 225.0},
                     vl_country={"A4": "FR", "B4": "BE"})

    def rows(self, snapshot, limits=None):
        return {r["id"]: r for r in build_consignation_rows(snapshot, self.META, limits or {})}

    def test_what_is_left_beside_a_consigned_circuit(self, snapshot):
        rows = self.rows(snapshot)
        assert {k: (r["circuits_in_service"], r["circuits"]) for k, r in rows.items()} == {
            "AB1": (1, 3), "CD1": (0, 1), "TR": (1, 2)}
        assert rows["AB1"]["name"] == "ALPHA — BETA (1)" and rows["CD1"]["name"] == "CD1"
        assert (rows["AB1"]["country1"], rows["AB1"]["country2"], rows["AB1"]["voltage"]) == ("FR", "BE", "400 kV")

    def test_what_it_could_carry_is_its_weaker_end(self, snapshot):
        rows = self.rows(snapshot, {"AB1": {"ONE": 1000.0, "TWO": 1000.0}, "TR": {"ONE": 600.0},
                                    "CD1": {"ONE": 3.4028234663852886e38, "TWO": 99999.0}})
        # 1000 A at 380 kV, the lower of the two ends.
        assert (rows["AB1"]["rating_mva"], rows["AB1"]["limit_a"]) == (658, 1000)
        assert (rows["TR"]["rating_mva"], rows["TR"]["limit_a"]) == (416, 600)
        assert (rows["CD1"]["rating_mva"], rows["CD1"]["limit_a"]) == (None, None)  # placeholders

    def test_a_grid_without_consignation(self):
        assert build_consignation_rows(SimpleNamespace(consignations=pd.DataFrame()), META, {}) == []


class _StateNetwork:
    """A network of variants: ``tables[variant]`` is what each state reads."""

    def __init__(self, home: str) -> None:
        self.home = self.variant = home
        self.reads: list[str] = []

    def get_working_variant_id(self) -> str:
        return self.variant

    def set_working_variant(self, variant: str) -> None:
        self.variant = variant


class _Service(StateTableMixin):
    """The collaborators the mixin finds on ``RecommenderService``."""

    _attach_convergence_from_obs = staticmethod(DiagramMixin._attach_convergence_from_obs)
    _side_limits_for = MagicMock(return_value={})

    def __init__(self) -> None:
        self.base, self.action = _StateNetwork("BASE_HOME"), _StateNetwork("ACTION_HOME")
        self._last_disconnected_elements = ["L_CONT"]
        self.converged = {"N_VAR": True, "N1_VAR": True}
        self._get_base_network = MagicMock(return_value=self.base)
        self._get_contingency_variant = MagicMock(side_effect=lambda elements: "N1_VAR" if elements else "N_VAR")
        self._normalize_contingency_elements = list
        self.obs = SimpleNamespace(_network_manager=SimpleNamespace(network=self.action),
                                   _variant_id="ACT_VAR", _last_info={})
        self._require_action = MagicMock(return_value={"act_1": {"observation": self.obs}})

    def _lf_status_for_variant(self, network, variant_id, elements):
        assert network.variant == variant_id  # it may re-run the load flow there
        ok = self.converged[variant_id]
        return ok, "CONVERGED" if ok else "MAX_ITERATION_REACHED"


FLOWS = {"N_VAR": 100.0, "N1_VAR": 120.0, "ACT_VAR": 90.0}


class TestGetStateTable:
    @pytest.fixture
    def service(self, monkeypatch):
        service = _Service()
        service.read = []

        def branches(network, limits):
            service.read.append(network.variant)
            return _state(L1=("line", "VL_A", "VL_B", FLOWS[network.variant], "closed", FLOWS[network.variant] / 2))

        def injections(network):
            service.read.append(network.variant)
            silent = network.variant == "N1_VAR"
            return injection_frame(None, _loads(L={"p": NAN if silent else 30.0, "p0": 30.0}))

        target = "expert_backend.services.state_table_mixin."
        monkeypatch.setattr(target + "read_branch_states", branches)
        monkeypatch.setattr(target + "read_injections", injections)
        monkeypatch.setattr(target + "study_table_meta", lambda: (META, "region"))
        return service

    def test_n_stands_alone(self, service):
        table = service.get_state_table("n", "flows")
        assert service.read == ["N_VAR"] and service.base.variant == "BASE_HOME"
        assert (table["state"], table["view"], table["reference"]) == ("n", "flows", None)
        assert table["contingency"] == [] and table["action_id"] is None
        assert (table["lf_converged"], table["lf_status"], table["non_convergence"]) == (True, "CONVERGED", None)
        [row] = table["rows"]
        assert (row["p_before"], row["p_after"], row["p_delta"]) == (None, 100.0, None)

    def test_the_contingency_is_read_beside_n(self, service):
        table = service.get_state_table("contingency", "flows", ["L_9"])
        assert service.read == ["N1_VAR", "N_VAR"] and service.base.variant == "BASE_HOME"
        assert (table["reference"], table["contingency"]) == ("n", ["L_9"])
        [row] = table["rows"]
        assert (row["p_before"], row["p_after"], row["p_delta"], row["loading_delta"]) == (100.0, 120.0, 20.0, 10.0)

    def test_an_action_is_read_beside_its_contingency(self, service):
        table = service.get_state_table("action", "flows", action_id="act_1")
        assert service.read == ["ACT_VAR", "N1_VAR"]
        service._get_contingency_variant.assert_called_once_with(["L_CONT"])
        assert (service.action.variant, service.base.variant) == ("ACTION_HOME", "BASE_HOME")
        assert (table["reference"], table["action_id"], table["contingency"]) == ("contingency", "act_1", ["L_CONT"])
        assert table["zone_mesh"] == "region" and table["countries"] == {"FR": "France", "CH": "Switzerland"}
        assert table["lf_converged"] is True
        [row] = table["rows"]
        assert (row["p_delta"], row["loading_delta"]) == (-30.0, -15.0)

    def test_injections_of_a_converged_contingency_are_off_voltage(self, service):
        [row] = service.get_state_table("contingency", "injections", ["L_9"])["rows"]
        assert (row["p_before"], row["p_after"], row["p_delta"], row["status_after"]) == (30.0, 0.0, -30.0, "off_voltage")

    def test_a_divergent_contingency_has_no_injection_figures(self, service):
        service.converged["N1_VAR"] = False
        table = service.get_state_table("contingency", "injections", ["L_9"])
        assert (table["lf_converged"], table["non_convergence"]) == (False, "MAX_ITERATION_REACHED")
        [row] = table["rows"]
        assert (row["p_before"], row["p_after"], row["p_delta"]) == (30.0, None, None)

    @pytest.mark.parametrize("asked", [("n", None, None), ("contingency", ["L_9"], None), ("action", None, "act_1")])
    def test_every_variant_is_restored_when_reading_fails(self, service, monkeypatch, asked):
        monkeypatch.setattr("expert_backend.services.state_table_mixin.read_branch_states",
                            MagicMock(side_effect=RuntimeError("boom")))
        state, elements, action = asked
        with pytest.raises(RuntimeError):
            service.get_state_table(state, "flows", elements, action)
        assert (service.action.variant, service.base.variant) == ("ACTION_HOME", "BASE_HOME")


@pytest.fixture
def situation() -> FakeNetwork:
    """Two French regions and Belgium: what the Context tab maps."""
    return FakeNetwork(
        substations={"LY": {"name": "Lyon", "country": "FR", "regionCvg": "LYON"},
                     "PA": {"name": "Paris", "country": "FR", "regionCvg": "PARIS"},
                     "BE": {"name": "Belgium", "country": "BE", "regionCvg": "BELGIQUE"}},
        vls={"V_LY": "LY", "V_PA": "PA", "V_BE": "BE"},
        lines={"L1": _line("V_LY", "V_PA", 500.0, -495.0)},
        generators={"G_NUC": _gen("V_LY", -1000.0, source="NUCLEAR", genre="NUCLEAIRE", max_p=1300.0),
                    "G_GAS": _gen("V_PA", NAN, target=400.0, source="THERMAL", genre="GAZ"),
                    "G_PUMP": _gen("V_PA", 50.0, source="HYDRO", genre="POMPAGE"),
                    "G_OFF": _gen("V_PA", NAN, target=300.0, source="HYDRO", connected=False),
                    "G_BE": _gen("V_BE", -70.0, source="THERMAL")},
        loads={"LD_LY": {"voltage_level_id": "V_LY", "p": 800.0, "p0": 790.0, "connected": True},
               "LD_PA": {"voltage_level_id": "V_PA", "p": NAN, "p0": 200.0, "connected": True}})


class TestContextTables:
    @pytest.fixture
    def context(self, monkeypatch, situation):
        service = ContextMapService()
        monkeypatch.setattr(context_tables, "context_map_service", service)
        monkeypatch.setattr("expert_backend.services.context_map.context_map_service", service)
        return service, situation

    def test_nothing_before_a_study(self, context):
        assert context_tables.context_table("injections") is None

    def test_the_injections_add_up_to_the_map(self, context):
        service, network = context
        service.capture(network)
        table = context_tables.context_table("injections")
        assert (table["state"], table["view"], table["reference"], table["zone_mesh"]) == ("context", "injections", None, "region")
        rows = {r["id"]: r for r in table["rows"]}
        assert rows["G_GAS"]["at_set_point"] and rows["G_OFF"]["status_after"] == "disconnected"
        home = [r for r in rows.values() if r["country"] == "FR"]
        produced = sum(max(r["p_after"], 0.0) for r in home if r["kind"] == "generator")
        consumed = sum(r["p_after"] for r in home if r["kind"] == "load") - sum(
            min(r["p_after"], 0.0) for r in home if r["kind"] == "generator")
        totals = service.get_map().payload["totals"]
        assert (produced, consumed) == (totals["production"], totals["consumption"]) == (1400.0, 1050.0)
        assert (rows["G_NUC"]["region"], rows["G_BE"]["region"], rows["G_BE"]["country"]) == ("Lyon", None, "BE")

    def test_every_injection_of_the_table_has_its_place_on_the_map(self, context):
        """A row marks its injection on the map: batteries too, which the map
        itself does not draw."""
        service, network = context
        network.get_batteries = lambda all_attributes: _units(
            B={"voltage_level_id": "V_LY", "p": -9.0, "target_p": 9.0, "name": "Storage"})
        service.capture(network)
        rows = context_tables.context_table("injections")["rows"]
        assert "B" in {r["id"] for r in rows}
        places = {e["id"]: e for e in service.elements([r["id"] for r in rows])}
        assert set(places) == {r["id"] for r in rows}
        assert (places["B"]["name"], places["B"]["kind"], places["B"]["zones"]) == ("Storage", "injection", ["LYON"])

    def test_the_consigned_circuits_with_their_limits(self, context, monkeypatch):
        service, network = context
        service.capture(network)
        service._snapshot.consignations = pd.DataFrame.from_dict(
            {"L1": {"vl1": "V_LY", "vl2": "V_PA", "voltage": "400 kV", "kind": "line"}}, orient="index")
        service._snapshot.vl_nominal = {"V_LY": 400.0, "V_PA": 400.0}
        monkeypatch.setattr(context_tables, "network_service", SimpleNamespace(network=network))
        monkeypatch.setattr(context_tables, "side_limits", lambda n: {"L1": {"ONE": 2000.0}})
        monkeypatch.setattr(context_tables, "study_table_meta",
                            lambda: (TableMeta(nominal_kv={"V_LY": 400.0, "V_PA": 400.0}), "region"))
        [row] = context_tables.context_table("consignations")["rows"]
        assert (row["id"], row["rating_mva"], row["limit_a"]) == ("L1", 1386, 2000)

    def test_the_limits_are_not_read_for_a_grid_without_consignation(self, context, monkeypatch):
        service, network = context
        service.capture(network)
        monkeypatch.setattr(context_tables, "side_limits", MagicMock(side_effect=AssertionError("read")))
        assert context_tables.context_table("consignations")["rows"] == []

    def test_untyped_generators_take_the_type_of_their_matched_plants(self, context):
        service, network = context
        service.capture(network)
        service._snapshot.plants = PlantMatching(expected={"G_X": {"wind": 12.0, "solar": 30.0}})
        meta, mesh = study_table_meta()
        assert meta.plant_types == {"G_X": "solar"} and mesh == "region"


def test_a_real_network_reads_every_injection_of_a_contingency():
    """pypowsybl end to end: the four-substation demo grid, a load cut off."""
    pn = pytest.importorskip("pypowsybl.network")
    if isinstance(pn, MagicMock):
        pytest.skip("pypowsybl is mocked")
    lf = pytest.importorskip("pypowsybl.loadflow")
    network = pn.create_four_substations_node_breaker_network()
    lf.run_ac(network)
    before = InjectionState(read_injections(network))
    kinds = Counter(before.frame["kind"])
    assert kinds["generator"] == len(network.get_generators()) and kinds["load"] == len(network.get_loads())
    network.update_loads(id="LD1", connected=False)
    lf.run_ac(network)
    rows = _injections(before, InjectionState(read_injections(network)), TableMeta())
    assert rows["LD1"]["p_before"] == pytest.approx(80.0) and rows["LD1"]["p_after"] == 0.0
    assert rows["LD1"]["status_after"] == "disconnected"
    produced = sum(r["p_after"] for r in rows.values() if r["kind"] == "generator")
    assert produced > 0  # operator's sign: IIDM's is negative
