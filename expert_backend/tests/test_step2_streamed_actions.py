# Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
# This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
# If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
# you can obtain one at http://mozilla.org/MPL/2.0/.
# SPDX-License-Identifier: MPL-2.0
"""Step 2 with ``stream_actions``: a card per action as it is assessed, and the
same ``result`` event as without."""
from __future__ import annotations

from collections import namedtuple
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest

pytest.importorskip("expert_op4grid_recommender.models.base")

from expert_backend.services.recommender_service import RecommenderService  # noqa: E402

MODULE = "expert_backend.services.analysis_mixin"
Step = namedtuple("Step", "action_id card done total")
SCORES = {"line_disconnection": {"scores": {"disco_A": 2.0, "disco_B": 1.0}}}
ARGS = {"selected_overloads": ["L1"], "all_overloads": ["L1"],
        "monitor_deselected": False, "additional_lines_to_cut": []}


def _entry(max_rho: float, description: str | None = "Ouverture") -> dict:
    return {"rho_before": [1.2], "rho_after": [max_rho], "max_rho": max_rho,
            "max_rho_line": "L1", "is_rho_reduction": True,
            "description_unitaire": description, "action": None, "observation": MagicMock()}


def _discovery(entries: dict) -> dict:
    return {"prioritized_actions": entries, "action_scores": SCORES,
            "lines_overloaded_names": ["L1"], "prediction_time": 0.1, "assessment_time": 0.2}


def _steps(entries: dict):
    """The library's generator: each action, then the discovery's results."""
    def run(context, recommender=None, params=None):
        for done, (action_id, card) in enumerate(entries.items(), 1):
            yield Step(action_id, card, done, len(entries))
        return _discovery(entries)
    return run


@pytest.fixture
def svc():
    service = RecommenderService()
    service._reset_model_settings()
    service._compute_overflow_graph = False
    service._last_disconnected_elements = ["LINE_C"]
    service._analysis_context = {
        "lines_overloaded_names": ["L1"], "lines_overloaded_ids": [0],
        "lines_overloaded_ids_kept": [0], "lines_we_care_about": None,
    }
    service._narrow_context_to_selected_overloads = MagicMock(side_effect=lambda ctx, *a, **k: ctx)
    service._augment_combined_actions_with_target_max_rho = MagicMock()
    service._compute_mw_start_for_scores = MagicMock(return_value={})
    service._obs_n1_from_context = MagicMock(return_value=None)
    recommender = MagicMock(requires_overflow_graph=False)
    recommender.name = "expert"
    with patch("expert_backend.recommenders.registry.build_recommender", return_value=recommender), \
         patch("expert_backend.services.analysis.action_cards.monitored_line_names", return_value=None):
        yield service


def _run(svc, entries: dict, stream: bool = True, library=True) -> list[dict]:
    with patch(f"{MODULE}.iter_analysis_step2_discovery", _steps(entries) if library else None), \
         patch(f"{MODULE}.run_analysis_step2_discovery", return_value=_discovery(entries)):
        return list(svc.run_analysis_step2(**ARGS, stream_actions=stream))


def _untimed(event: dict) -> dict:
    return {k: v for k, v in event.items() if not k.endswith("_time")}


def _of(events: list[dict], kind: str) -> list[dict]:
    return [e for e in events if e.get("type") == kind]


def test_a_card_per_action_then_the_same_result(svc):
    entries = {"disco_A": _entry(0.9), "disco_B": _entry(0.8)}
    plain = _run(svc, dict(entries), stream=False)
    svc._last_result = None
    streamed = _run(svc, dict(entries))

    assert _of(plain, "action") == []
    cards = _of(streamed, "action")
    assert [(e["action_id"], e["done"], e["total"]) for e in cards] == [("disco_A", 1, 2), ("disco_B", 2, 2)]
    assert all(e["lines_overloaded"] == ["L1"] and e["active_model"] == "expert" for e in cards)
    result, = _of(streamed, "result")
    assert _untimed(result) == _untimed(_of(plain, "result")[0])
    assert {e["action_id"]: e["action"] for e in cards} == result["actions"]


def test_a_card_on_screen_has_its_observation(svc):
    """A click on it asks for its diagram while the others are simulated."""
    entries = {"disco_A": _entry(0.9), "disco_B": _entry(0.8)}
    with patch(f"{MODULE}.iter_analysis_step2_discovery", _steps(entries)):
        stream = svc.run_analysis_step2(**ARGS, stream_actions=True)
        event = next(e for e in stream if e["type"] == "action")
        actions = svc._require_action(event["action_id"])
        assert actions["disco_A"]["observation"] is entries["disco_A"]["observation"]
        assert actions["disco_A"]["contingency"] == ["LINE_C"]
        assert "disco_B" not in actions
        # The operator cancels: what was assessed can still be opened.
        stream.close()
    assert svc._require_action("disco_A")


@pytest.mark.parametrize("stream", [True, False])
def test_the_network_is_reserved_up_to_each_event(svc, stream):
    """The graph and the actions are simulated on the study's own network. A
    diagram asked for meanwhile switches it to another variant: it waits for
    the next event, or the action is judged on that diagram's state."""
    svc._compute_overflow_graph = True
    entries = {"disco_A": _entry(0.9), "disco_B": _entry(0.8)}
    reserved = {}

    def spy(phase, result):
        def run(*args, **kwargs):
            reserved.setdefault(phase, []).append(svc._network_lock._is_owned())
            return result(*args, **kwargs)
        return run

    def steps(*args, **kwargs):
        actions = _steps(entries)(*args, **kwargs)
        while True:
            reserved.setdefault("action", []).append(svc._network_lock._is_owned())
            try:
                yield next(actions)
            except StopIteration as end:
                return end.value

    svc._get_latest_pdf_path = MagicMock(return_value=None)
    svc._simulate_overflow_cut = spy("cut", lambda *a: (None, None))
    with patch(f"{MODULE}.run_analysis_step2_graph", spy("graph", lambda context: context)), \
         patch(f"{MODULE}.iter_analysis_step2_discovery", steps), \
         patch(f"{MODULE}.run_analysis_step2_discovery", spy("action", lambda *a, **k: _discovery(entries))):
        for event in svc.run_analysis_step2(**ARGS, stream_actions=stream):
            assert event["type"] != "error", event
            assert not svc._network_lock._is_owned()

    # Streamed: each action, then the end of the discovery.
    assert reserved == {"graph": [True], "action": [True] * (3 if stream else 1), "cut": [True]}


def test_an_action_simulated_between_two_cards_is_kept(svc):
    entries = {"disco_A": _entry(0.9), "disco_B": _entry(0.8)}
    with patch(f"{MODULE}.iter_analysis_step2_discovery", _steps(entries)):
        for event in svc.run_analysis_step2(**ARGS, stream_actions=True):
            if event["type"] == "action" and event["done"] == 1:
                svc._last_result["prioritized_actions"]["mine"] = {**_entry(0.7), "contingency": ["LINE_C"]}
            if event["type"] == "result":
                assert set(event["actions"]) == {"disco_A", "disco_B"}
    assert svc._require_action("mine")


def test_a_combined_action_gets_no_card(svc):
    events = _run(svc, {"disco_A+disco_B": _entry(0.7), "disco_A": _entry(0.9)})
    assert [e["action_id"] for e in _of(events, "action")] == ["disco_A"]
    assert set(_of(events, "result")[0]["actions"]) == {"disco_A"}


def test_an_antenna_aggregate_is_described_by_the_result(svc):
    """Its description needs the scores of the whole analysis."""
    described = {"description_unitaire": "Antenne évacuée"}
    entries = {"antenna": _entry(0.9, description=None), "disco_A": _entry(0.8)}

    def descriptions(scores, action_id):
        return described if scores and action_id == "antenna" else {}

    with patch("expert_backend.services.analysis.step2_actions.antenna_aggregate_descriptions", descriptions), \
         patch("expert_backend.services.analysis.action_cards.antenna_aggregate_descriptions", descriptions):
        events = _run(svc, entries)
    assert _of(events, "action")[0]["action"]["description_unitaire"] == "No description available"
    result = _of(events, "result")[0]["actions"]
    assert result["antenna"]["description_unitaire"] == "Antenne évacuée"
    assert result["disco_A"]["description_unitaire"] == "Ouverture"


def test_a_recommender_without_the_steps_answers_as_before(svc):
    events = _run(svc, {"disco_A": _entry(0.9)}, library=False)
    assert _of(events, "action") == []
    assert set(_of(events, "result")[0]["actions"]) == {"disco_A"}


# ---------------------------------------------------------------------
# The study's environment, reused by the manual simulations
# ---------------------------------------------------------------------

@pytest.fixture
def study(tmp_path):
    service, network = RecommenderService(), object()
    env = SimpleNamespace(
        network_manager=SimpleNamespace(network=network, _default_dc=False),
        _use_dc=False, _dc_escalation_pending=False, _threshold=0.95)
    service._get_base_network = lambda: network
    service._cached_env_context = {"env": env, "path_chronic": str(tmp_path)}
    with patch("expert_backend.services.recommender_service.config") as config:
        config.MONITORING_FACTOR_THERMAL_LIMITS = 0.95
        yield service, env, tmp_path


def test_the_study_s_environment_serves(study):
    service, env, _ = study
    assert service._get_simulation_env() is env
    assert service._simulation_env is None, "re-checked at each call"


@pytest.mark.parametrize("change", [
    lambda env, folder: setattr(env, "_use_dc", True),
    lambda env, folder: setattr(env, "_dc_escalation_pending", True),
    lambda env, folder: setattr(env.network_manager, "_default_dc", True),
    lambda env, folder: setattr(env.network_manager, "network", object()),
    lambda env, folder: setattr(env, "_threshold", 1.0),
    lambda env, folder: (folder / "thermal_limits.json").write_text("{}"),
    lambda env, folder: (folder / "limits.json").write_text("{}"),
])
def test_an_environment_that_would_answer_otherwise_does_not(study, change):
    service, env, folder = study
    change(env, folder)
    assert service._study_env() is None


def test_no_study_no_environment():
    assert RecommenderService()._study_env() is None
