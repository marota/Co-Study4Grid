# Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
# This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
# If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
# you can obtain one at http://mozilla.org/MPL/2.0/.
# SPDX-License-Identifier: MPL-2.0
"""What a helper process runs (``main``, started by ``channel.Helper``).

It answers the questions of ``helpers.SimulationHelpers``, one at a time, until
its standard input closes: when the server stops, however it stops, so does it.
A question is ``(method of Study, pickled arguments)``, an answer ``(True, result)``
or ``(False, error message)``, both pickled.
"""
from __future__ import annotations

import logging
import os
import pickle
import signal
import sys
import warnings
from pathlib import Path
from types import SimpleNamespace
from typing import Any, BinaryIO

PROTOCOL = pickle.HIGHEST_PROTOCOL


def _answers() -> BinaryIO:
    """The standard output, kept for the answers: what the code or its native
    libraries print goes to the standard error, or nowhere."""
    answers = os.fdopen(os.dup(1), "wb")
    os.dup2(2, 1)
    sys.stdout = open(os.devnull, "w", encoding="utf-8")
    return answers


class Study:
    """The study of the server, loaded the way the server loaded it: the load
    flow of an action starts from the N-1 state, itself computed from the N
    state, so the same steps give the same result to the last bit."""

    def __init__(self) -> None:
        self._service: Any = None
        self._start: Any = None

    def load(self, settings: dict[str, Any]) -> None:
        from expert_backend.services.network_service import network_service
        from expert_backend.services.recommender_service import RecommenderService

        class Service(RecommenderService):
            def prefetch_base_nad_async(self) -> None:
                """No diagram is drawn here."""
                self._get_base_network()

        self._service = service = Service()
        # The actions come from the server: their file is left alone.
        service._dict_action = {}
        service._last_action_path = Path(settings["action_file_path"])
        network_service.load_network(settings["network_path"])
        service.update_config(SimpleNamespace(**settings))
        service._get_n_variant()

    def follow(self, contingency: list[str]) -> dict[str, Any]:
        """Solve the N-1 state the next actions start from, and return it."""
        from expert_backend.services.diagram.obs_prewarm import build_prewarmed_obs

        service = self._service
        network = service._get_base_network()
        base = network.get_working_variant_id()
        variant = service._get_contingency_variant(contingency)
        network.set_working_variant(variant)
        try:
            prewarmed = build_prewarmed_obs(
                cached_env_context=service._cached_env_context,
                get_simulation_env=service._get_simulation_env,
                variant_id=variant, disconnected_elements=contingency,
            )
        finally:
            network.set_working_variant(base)
        if prewarmed is None:
            raise RuntimeError("no simulation environment")
        self._start = prewarmed[0]
        return self._start.solved_state()

    def simulate(self, action: Any, fast_mode: bool) -> tuple[dict[str, Any], dict]:
        """The state after ``action``, and what ``simulate`` says of it."""
        after, _, _, info = self._start.simulate(action, fast_mode=fast_mode)
        return after.solved_state(), info


def serve(questions: BinaryIO, answers: BinaryIO, study: Any) -> None:
    """Answer until ``questions`` ends."""
    while True:
        try:
            method, arguments = pickle.load(questions)
        except EOFError:
            return
        # Whatever fails in there, both sides stay in step
        try:
            answer = pickle.dumps((True, getattr(study, method)(*pickle.loads(arguments))), PROTOCOL)
        except Exception as e:
            answer = pickle.dumps((False, f"{type(e).__name__}: {e}"), PROTOCOL)
        answers.write(answer)
        answers.flush()


def main() -> None:
    # Ctrl+C in the terminal is for the server, which closes the input
    signal.signal(signal.SIGINT, signal.SIG_IGN)
    answers = _answers()
    logging.basicConfig(level=logging.ERROR)
    warnings.simplefilter("ignore")
    try:
        serve(sys.stdin.buffer, answers, Study())
    except BrokenPipeError:
        pass  # the server is gone
