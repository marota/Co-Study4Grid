# Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
# This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
# If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
# you can obtain one at http://mozilla.org/MPL/2.0/.
# SPDX-License-Identifier: MPL-2.0
"""The processes that simulate actions beside the server
(``services/parallel_simulation``): the order and the results stay the ones of
the server alone, whatever happens to a process."""
from __future__ import annotations

import io
import pickle
import shutil
import sys
import threading
import time
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock

import numpy as np
import pytest

from expert_backend.services.parallel_simulation import helper_count as count_module
from expert_backend.services.parallel_simulation import helpers as helpers_module
from expert_backend.services.parallel_simulation import solve_variants_in_background
from expert_backend.services.parallel_simulation.channel import Helper, HelperError
from expert_backend.services.parallel_simulation.helper_count import ENV, helper_count
from expert_backend.services.parallel_simulation.helper_process import serve
from expert_backend.services.parallel_simulation.helpers import SimulationHelpers

GB = 1024
DATA = Path(__file__).resolve().parents[2] / "data"
needs_the_library = pytest.mark.skipif(
    isinstance(sys.modules["pypowsybl"], MagicMock), reason="needs the real pypowsybl")


# --- The helpers and the server share the actions out -----------------------------


class FakeHelper:
    """What ``channel.Helper`` offers, without a process.

    An action is a number; ``behaviour`` says what a helper does with it.
    """

    behaviour: dict = {}
    made: list[FakeHelper] = []
    ready = threading.Event()

    def __init__(self):
        self.contingency = self.n_1 = None
        self.followed: list[list[str]] = []
        self.ended = threading.Event()
        FakeHelper.made.append(self)

    def start(self):
        pass

    def ask(self, method, *arguments):
        if method == "load":
            assert self.ready.wait(5)
            return None
        if method == "follow":
            self.followed.append(arguments[0])
            return _state(arguments[0])
        action, fast_mode = arguments
        assert fast_mode is True
        self.behaviour.get(action, lambda helper: None)(self)
        return {"rho": np.array([float(action)])}, {"exception": []}

    def end(self):
        self.ended.set()

    def close(self):
        self.end()
        return "exit code -9"


def _state(contingency) -> dict:
    """The N-1 state of a contingency."""
    return {"rho": np.array([len("".join(contingency)), np.nan]), "names": np.array(contingency, dtype=object)}


def _solved_elsewhere(start, action, state, fast_mode):
    assert state["rho"] == [action]
    return f"action {action}"


@pytest.fixture
def helpers(monkeypatch):
    """Two helpers, ready."""
    monkeypatch.setenv(ENV, "2")
    monkeypatch.setattr(helpers_module, "Helper", FakeHelper)
    monkeypatch.setattr(helpers_module, "SolvedElsewhere", _solved_elsewhere)
    monkeypatch.setattr(FakeHelper, "behaviour", {})
    monkeypatch.setattr(FakeHelper, "made", [])
    monkeypatch.setattr(FakeHelper, "ready", threading.Event())
    FakeHelper.ready.set()
    helpers = SimulationHelpers()
    helpers.open_study(SimpleNamespace(network_path="grid"), branches=5000)
    yield helpers
    FakeHelper.ready.set()
    helpers.stop()


class _Analysis:
    """What the library does with ``context["simulate_actions"]``."""

    def __init__(self, helpers, contingency=("LINE_A",), n_1=None):
        self.context = {"reassessment_parallelism": {"parallel": False, "workers": 1}}
        self.here: list[int] = []
        self.on_simulate_here = lambda action: None
        self.helpers = helpers
        self.start = SimpleNamespace(solved_state=lambda: n_1 or _state(contingency))
        helpers.take_part(self.context, list(contingency))

    def simulate_here(self, action):
        self.here.append(action)
        self.on_simulate_here(action)
        return f"action {action}", {"exception": []}

    def steps(self, n):
        return self.context["simulate_actions"](
            [(f"id {i}", i) for i in range(n)], self.simulate_here, self.start, True)

    def busy_until(self, condition):
        """The server stays on its first action until ``condition(job)``."""
        self.on_simulate_here = lambda action: action or _until(lambda: condition(self.helpers._job))

    def run(self, n=8):
        return [observation for observation, _ in self.steps(n)]


def _expected(n=8):
    return [f"action {i}" for i in range(n)]


def _until(condition, seconds=5):
    end = time.monotonic() + seconds
    while not condition():
        assert time.monotonic() < end
        time.sleep(0.005)


def _nothing_left(job):
    return not job.waiting and not job.held


def test_the_actions_come_back_in_order_whoever_simulates_them(helpers):
    there = set()
    FakeHelper.behaviour = {i: there.add for i in range(8)}
    analysis = _Analysis(helpers)
    analysis.busy_until(_nothing_left)

    assert analysis.run() == _expected()

    assert analysis.here == [0]  # the first card waits for no helper
    assert there and there <= set(FakeHelper.made)
    assert analysis.context["reassessment_parallelism"] == {"parallel": True, "workers": 1 + len(there)}


def test_the_server_does_not_wait_for_helpers_that_are_not_ready(helpers):
    FakeHelper.ready.clear()
    analysis = _Analysis(helpers)
    assert analysis.run() == _expected()
    assert analysis.here == list(range(8))
    assert analysis.context["reassessment_parallelism"] == {"parallel": False, "workers": 1}


def test_an_action_a_helper_cannot_do_is_simulated_by_the_server(helpers):
    def refuse(helper):
        raise HelperError("cannot be sent")
    FakeHelper.behaviour = {1: refuse}
    analysis = _Analysis(helpers)
    analysis.busy_until(_nothing_left)

    assert analysis.run() == _expected()

    assert analysis.here == [0, 1]
    assert not any(helper.ended.is_set() for helper in FakeHelper.made)  # both go on


def test_a_process_that_dies_gives_its_action_back(helpers):
    def die(helper):
        raise EOFError
    FakeHelper.behaviour = {1: die}
    analysis = _Analysis(helpers)
    analysis.busy_until(_nothing_left)

    assert analysis.run() == _expected()

    assert analysis.here == [0, 1]
    _until(lambda: sum(helper.ended.is_set() for helper in FakeHelper.made) == 1)
    # Memory ran out, maybe: no other process takes its place in this study
    helpers.follow(["LINE_B"])
    assert len(FakeHelper.made) == 2
    helpers.open_study(SimpleNamespace(), branches=5000)
    helpers.follow(["LINE_B"])
    assert len(FakeHelper.made) == 4


def test_a_process_that_does_not_answer_is_ended(helpers, monkeypatch):
    monkeypatch.setattr(helpers_module, "LOST_S", 0.05)
    answer = threading.Event()
    FakeHelper.behaviour = {1: lambda helper: answer.wait(5)}
    analysis = _Analysis(helpers)
    analysis.busy_until(lambda job: not job.waiting and list(job.held) == [1])

    assert analysis.run() == _expected()

    assert analysis.here == [0, 1]
    lost = [helper for helper in FakeHelper.made if helper.ended.is_set()]
    assert len(lost) == 1
    answer.set()  # too late: nobody waits for it any more
    assert _Analysis(helpers).run() == _expected()


def test_a_helper_in_another_n_1_state_is_left_aside(helpers):
    other = _state(["LINE_A"])
    other["rho"] = other["rho"] + 1e-3
    analysis = _Analysis(helpers, n_1=other)
    _until(lambda: all(helper.n_1 is not None for helper in FakeHelper.made))

    assert analysis.run() == _expected()
    assert analysis.here == list(range(8))

    # The last digits of a load flow are not another state
    other["rho"] = _state(["LINE_A"])["rho"] + 1e-9
    analysis = _Analysis(helpers, n_1=other)
    analysis.busy_until(_nothing_left)
    assert analysis.run() == _expected()
    assert analysis.here == [0]


@pytest.mark.parametrize("change", [
    lambda s: s.pop("names"),
    lambda s: s.update(rho=np.array([1.0])),
    lambda s: s.update(names=np.array(["LINE_B"], dtype=object)),
    lambda s: s.update(rho=np.array([6.0, 1.0])),
])
def test_what_makes_another_state(change):
    a, b = _state(["LINE_A"]), _state(["LINE_A"])
    assert helpers_module._same_state(a, b)
    change(b)
    assert not helpers_module._same_state(a, b)


def test_the_helpers_follow_the_contingency_on_screen(helpers):
    FakeHelper.ready.clear()
    helpers.follow(["LINE_A"])
    helpers.follow(["LINE_B"])
    FakeHelper.ready.set()  # loaded once the operator has moved on
    _until(lambda: all(helper.followed for helper in FakeHelper.made))
    helpers.follow(["LINE_C", "LINE_D"])
    _until(lambda: all(len(helper.followed) == 2 for helper in FakeHelper.made))
    assert [helper.followed for helper in FakeHelper.made] == [[["LINE_B"], ["LINE_C", "LINE_D"]]] * 2
    helpers.follow(["LINE_C", "LINE_D"])  # the same: nothing to solve
    helpers.follow([])
    assert _Analysis(helpers, ("LINE_C", "LINE_D")).run() == _expected()
    assert all(len(helper.followed) == 2 for helper in FakeHelper.made)


def test_an_analysis_that_stops_early_leaves_the_next_one_alone(helpers):
    steps = _Analysis(helpers).steps(8)
    assert next(steps)[0] == "action 0"
    steps.close()
    assert helpers._job is None
    assert _Analysis(helpers).run(5) == _expected(5)


def test_a_helper_without_work_gives_its_memory_back(helpers, monkeypatch):
    monkeypatch.setattr(helpers_module, "IDLE_S", 0.02)
    helpers.follow(["LINE_A"])
    _until(lambda: all(helper.ended.is_set() for helper in FakeHelper.made) and not helpers._helpers)
    assert len(FakeHelper.made) == 2
    monkeypatch.setattr(helpers_module, "IDLE_S", 60)
    assert _Analysis(helpers).run() == _expected()
    assert len(FakeHelper.made) == 4  # and another one starts for the next analysis


def test_the_end_of_the_study_ends_the_helpers(helpers):
    FakeHelper.behaviour = {1: lambda helper: helper.ended.wait(5)}
    analysis = _Analysis(helpers)
    threads = list(helpers._helpers.values())
    analysis.on_simulate_here = lambda action: action or (_until(lambda: 1 in helpers._job.held), helpers.stop())

    assert analysis.run() == _expected()  # what they held came back
    assert 1 in analysis.here

    assert all(helper.ended.is_set() for helper in FakeHelper.made)
    assert not any(thread.is_alive() for thread in threads)
    context = {}
    helpers.take_part(context, ["LINE_A"])
    assert context == {"simulate_actions": None}


# --- One process ----------------------------------------------------------------------


class _Study:
    def double(self, x):
        return 2 * x

    def not_sendable(self):
        return lambda: None


def _asked(*questions) -> list:
    answers = io.BytesIO()
    packed = b"".join(pickle.dumps((method, pickle.dumps(arguments))) for method, *arguments in questions)
    serve(io.BytesIO(packed), answers, _Study())
    answers.seek(0)
    return [pickle.load(answers) for _ in questions]


def test_a_process_answers_until_its_input_closes():
    (ok, result), (failed, unknown), (_, unsent), (still, last) = _asked(
        ("double", 2), ("triple", 2), ("not_sendable",), ("double", 3))
    assert (ok, result, still, last) == (True, 4, True, 6)
    assert not failed and unknown.startswith("AttributeError")
    assert "pickle" in unsent


@needs_the_library
def test_a_real_process_starts_answers_and_ends():
    helper = Helper()
    helper.start()
    try:
        with pytest.raises(HelperError, match="AttributeError"):
            helper.ask("nothing_of_the_kind")
        with pytest.raises(HelperError, match="cannot be sent"):
            helper.ask("simulate", lambda: None, True)
        with pytest.raises(HelperError, match="NoneType"):  # no study yet; in step after both
            helper.ask("simulate", 1, True)
    finally:
        how = helper.close()
    assert how.startswith("exit code")
    assert helper._process.returncode is not None
    assert helper.close() == ""
    with pytest.raises((OSError, ValueError)):
        helper.ask("simulate", 1, True)


def test_a_process_ended_before_it_starts_does_not_stay():
    helper = Helper()
    helper.end()
    helper.start()
    assert helper._process.wait(10) != 0
    helper.close()


@pytest.fixture
def small_grid(tmp_path, monkeypatch):
    """Loads the small test grid in a service; its files are copied, as a load may complete them."""
    from expert_backend.main import ConfigRequest
    from expert_backend.services.network_service import network_service
    from expert_backend.services.recommender_service import RecommenderService

    shutil.copytree(DATA / "bare_env_small_grid_test", tmp_path / "grid")
    actions = shutil.copy(DATA / "action_space" / "reduced_model_actions_test.json", tmp_path)
    settings = ConfigRequest(
        network_path=str(tmp_path / "grid"), action_file_path=str(actions),
        layout_path=str(tmp_path / "grid" / "grid_layout.json"), n_prioritized_actions=10,
        min_line_reconnections=2, min_close_coupling=3, min_open_coupling=2, min_line_disconnections=3,
    )
    service = RecommenderService()
    monkeypatch.setattr(network_service, "network", None)

    def load(helpers):
        monkeypatch.setenv(ENV, str(helpers))
        service.reset()
        network_service.load_network(settings.network_path)
        service.update_config(settings)
        return service
    yield load
    service.reset()


def _step_2(service, graph_in_dc=False) -> tuple[dict, dict]:
    """The result event without its times, and the state after each action."""
    service.get_contingency_diagram_patch(["P.SAOL31RONCI"])  # the screen, then the analysis
    overloads = service.run_analysis_step1(["P.SAOL31RONCI"])["lines_overloaded"]
    if graph_in_dc:  # the grid without the overloads "does not converge"
        service._analysis_context["backend"].check_simu_overloads = lambda *_, **__: (False, False)
    helpers = service._simulation_helpers._helpers
    _until(lambda: all(helper.n_1 is not None for helper in helpers), seconds=90)
    events = list(service.run_analysis_step2(overloads, overloads, stream_actions=True))
    assert not [event for event in events if event["type"] == "error"]
    actions = service._last_result["prioritized_actions"]
    return ({key: value for key, value in events[-1].items() if not key.endswith("_time")},
            {action_id: action["observation"] for action_id, action in actions.items()})


@needs_the_library
@pytest.mark.parametrize("graph_in_dc", [False, True])
def test_step_2_is_the_same_with_helpers(small_grid, graph_in_dc):
    alone, states_alone = _step_2(small_grid(helpers=0), graph_in_dc)
    assert alone.pop("reassessment_parallelism")["parallel"] is False

    service = small_grid(helpers=2)
    shared, states = _step_2(service, graph_in_dc)
    how = shared.pop("reassessment_parallelism")
    assert how["parallel"] and 2 <= how["workers"] <= 3

    assert len(alone["actions"]) >= 10  # not vacuous
    assert shared == alone
    assert states.keys() == states_alone.keys()
    for action_id, state in states.items():
        assert helpers_module._same_state(state.solved_state(), states_alone[action_id].solved_state())

    # The diagrams find every state on the server's network
    _until(lambda: all(getattr(state, "has_variant", True) for state in states.values()), seconds=30)
    variants = service._get_base_network().get_variant_ids()
    assert all(state._variant_id in variants for state in states.values())

    helpers = list(service._simulation_helpers._helpers)
    service.reset()
    assert [helper._process.poll() is not None for helper in helpers] == [True, True]


@needs_the_library
def test_an_action_simulated_after_a_graph_in_dc_has_a_loading(small_grid):
    """A DC state has no current: the study used to stay in one, and to show 0 %."""
    opening = ("disco_PYMONL61VOUGL", ["P.SAOL31RONCI"])
    service = small_grid(helpers=0)
    service.get_contingency_diagram_patch(["P.SAOL31RONCI"])
    service.run_analysis_step1(["P.SAOL31RONCI"])
    before = service.simulate_manual_action(*opening)

    result, _ = _step_2(service, graph_in_dc=True)

    assert service._last_step2_context["use_dc"]
    assert all(card["max_rho"] > 0.5 or card["non_convergence"] for card in result["actions"].values())
    after = service.simulate_manual_action(*opening)
    assert after["max_rho"] == before["max_rho"] > 0.5
    assert after["rho_before"] == before["rho_before"]


# --- How many ---------------------------------------------------------------------------


@pytest.fixture
def machine(monkeypatch):
    def of(cpus, memory_gb):
        monkeypatch.setattr(count_module, "_cpus", lambda: cpus)
        monkeypatch.setattr(count_module, "_memory_mb", lambda: memory_gb * GB)
    return of


@pytest.mark.parametrize("cpus, memory_gb, branches, expected", [
    (12, 64, 7853, 3),   # the European grid on a workstation
    (8, 16, 7853, 3),
    (8, 16, 11225, 2),   # the detailed French one holds more memory
    (8, 8, 7853, 1),
    (8, 8, 1990, 3),     # France 225/400 kV
    (4, 64, 7853, 2),
    (2, 64, 7853, 1),
    (1, 64, 7853, 0),
    (12, 4, 11225, 0),
    (12, 64, 153, 0),    # the small test grid: a simulation takes milliseconds
])
def test_the_number_follows_the_machine_and_the_grid(machine, cpus, memory_gb, branches, expected):
    machine(cpus, memory_gb)
    assert helper_count(branches, env={}) == expected
    assert helper_count(branches, env={ENV: "auto"}) == expected


def test_the_operator_can_choose(machine):
    machine(12, 64)
    assert helper_count(7853, env={ENV: "0"}) == 0
    assert helper_count(153, env={ENV: " 5 "}) == 5
    assert helper_count(7853, env={ENV: "many"}) == 3


def test_this_machine_can_be_read():
    assert count_module._cpus() >= 1
    assert count_module._memory_mb() > 256


# --- The variants, on the server's network --------------------------------------------------


class _Solved:
    """The library's ``SolvedElsewhere``."""

    def __init__(self, service, error=None):
        self.service, self.error, self.has_variant = service, error, False

    @property
    def _variant_id(self):
        assert self.service.locked
        if self.error:
            raise self.error
        self.has_variant = True
        return "variant"


class _Service:
    def __init__(self):
        self.locked = False
        self._last_result = None

    def network_lock(self):
        return self

    def __enter__(self):
        self.locked = True

    def __exit__(self, *_):
        self.locked = False


def test_the_missing_variants_are_solved_one_at_a_time():
    service = _Service()
    first, failing, last = _Solved(service), _Solved(service, RuntimeError("no")), _Solved(service)
    cards = {"a": first, "b": MagicMock(), "c": failing, "d": last}
    service._last_result = {"prioritized_actions": {k: {"observation": v} for k, v in cards.items()}}

    solve_variants_in_background(service).join(5)

    assert first.has_variant and last.has_variant and not failing.has_variant
    assert solve_variants_in_background(SimpleNamespace(_last_result=None)) is None
    failing.has_variant = True
    assert solve_variants_in_background(service) is None  # nothing left


def test_the_variants_of_a_replaced_analysis_are_left_out():
    service = _Service()
    kept, replaced = _Solved(service), _Solved(service)
    service._last_result = {"prioritized_actions": {"a": {"observation": kept}, "b": {"observation": replaced}}}
    service.__class__ = type("Busy", (_Service,), {"__enter__": lambda self: (
        setattr(self, "locked", True), self._last_result["prioritized_actions"].pop("b", None))})

    solve_variants_in_background(service).join(5)

    assert kept.has_variant and not replaced.has_variant
