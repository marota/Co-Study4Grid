# Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
# This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
# If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
# you can obtain one at http://mozilla.org/MPL/2.0/.
# SPDX-License-Identifier: MPL-2.0
"""The helper processes of the loaded study, and what they are given to do.

A thread per process has it do one thing at a time: load the study, solve the
N-1 state of the contingency the operator picks, simulate an action. The request
that needs the actions simulates some itself meanwhile: nothing waits for a
helper that is not ready, and one that fails only gives its action back.
"""
from __future__ import annotations

import atexit
import functools
import logging
import threading
import time
from collections import deque
from collections.abc import Callable, Generator
from typing import Any

import numpy as np

from expert_op4grid_recommender.pypowsybl_backend import SolvedElsewhere
from expert_backend.services.parallel_simulation.channel import Helper, HelperError
from expert_backend.services.parallel_simulation.helper_count import helper_count

logger = logging.getLogger(__name__)

# A helper with nothing to do for this long ends, to give its memory back.
IDLE_S = 600.0
# An action a helper has kept for this long, the server simulates itself.
LOST_S = 60.0
# Two processes solve the same N-1 state to the last bit. A detailed grid may
# move a current by 1e-9 A from one load flow to the next, in one process too.
SAME_STATE = 1e-6

Outcome = tuple[Any, dict]  # what ``observation.simulate`` gives: the state after, and its info


def _same_state(a: dict[str, Any], b: dict[str, Any]) -> bool:
    """Whether the observations of two processes hold the same state."""
    if a.keys() != b.keys():
        return False
    for name in a:
        x, y = np.asarray(a[name]), np.asarray(b[name])
        if x.shape != y.shape:
            return False
        if x.dtype.kind == "f" and y.dtype.kind == "f":
            if not np.allclose(x, y, rtol=0.0, atol=SAME_STATE, equal_nan=True):
                return False
        elif not np.array_equal(x, y):
            return False
    return True


class _Job:
    """The actions of one analysis, shared out between the server and the helpers."""

    def __init__(self, actions: list[tuple[str, Any]], start: Any, fast_mode: bool) -> None:
        self.actions = actions
        self.start = start
        self.fast_mode = fast_mode
        self.waiting = deque(range(len(actions)))
        self.given_back: deque[int] = deque()  # for the server only
        self.held: dict[int, Helper] = {}
        self.done: dict[int, Outcome] = {}
        self.by: dict[int, Helper] = {}  # who simulated what
        self._fits: dict[Helper, bool] = {}

    def fits(self, helper: Helper) -> bool:
        """Whether ``helper`` starts from the same N-1 state."""
        if helper not in self._fits:
            self._fits[helper] = helper.n_1 is not None and _same_state(self.start.solved_state(), helper.n_1)
            if helper.n_1 is not None and not self._fits[helper]:
                logger.warning("[helpers] not the N-1 state of the server: process left aside")
        return self._fits[helper]

    def take_back(self, helper: Helper | None = None) -> None:
        """Leave to the server the action ``helper`` holds, or those of them all."""
        for i in [i for i, holder in self.held.items() if helper in (None, holder)]:
            del self.held[i]
            self.given_back.append(i)


class SimulationHelpers:
    """They start with the first contingency of a study, and end with it or once idle."""

    def __init__(self) -> None:
        # Guards all of the below; the threads of the helpers wait on it.
        self._changed = threading.Condition()
        self._settings: Any = None
        self._count = 0
        self._helpers: dict[Helper, threading.Thread] = {}
        self._contingency: list[str] = []
        self._job: _Job | None = None

    # --- called by the server ---------------------------------------------------

    def open_study(self, settings: Any, branches: int) -> None:
        """A study is loaded: with the ``settings`` of ``update_config``, on a
        grid of ``branches`` lines and transformers."""
        self.stop()
        self._settings = settings
        self._count = helper_count(branches)
        if self._count:
            atexit.register(self.stop)  # Python must not end while a thread reads a pipe

    def stop(self) -> None:
        """End the helpers: the study is over, or the server."""
        with self._changed:
            helpers, self._helpers = self._helpers, {}
            self._count = 0
            if self._job is not None:
                self._job.take_back()
            self._changed.notify_all()
        for helper in helpers:
            helper.end()
        for thread in helpers.values():
            thread.join(timeout=5.0)

    def follow(self, contingency: list[str]) -> None:
        """Have the N-1 state of ``contingency`` solved in every helper, ready for its analysis."""
        with self._changed:
            if not self._count or not contingency:
                return
            self._contingency = list(contingency)
            for _ in range(self._count - len(self._helpers)):
                helper = Helper()
                thread = threading.Thread(target=self._work, args=(helper,), name="SimulationHelper", daemon=True)
                self._helpers[helper] = thread
                thread.start()
            self._changed.notify_all()

    def take_part(self, context: Any, contingency: list[str]) -> None:
        """Have the helpers simulate actions of the discovery about to run on ``context``."""
        self.follow(contingency)
        context["simulate_actions"] = functools.partial(self._simulate, context) if self._helpers else None

    def _simulate(
        self, context: Any, actions: list[tuple[str, Any]], simulate_here: Callable[[Any], Outcome],
        start: Any, fast_mode: bool,
    ) -> Generator[Outcome, None, None]:
        """``SimulateActions`` of the library: the outcome of each action, in their order."""
        job = _Job(actions, start, fast_mode)
        with self._changed:
            self._job = job
            mine = self._next_here(job)  # the first card does not wait for a helper
            self._changed.notify_all()
        try:
            for i in range(len(actions)):
                while i not in job.done:
                    if mine is None:
                        self._wait_for(job, i)
                    else:
                        job.done[mine] = simulate_here(actions[mine][1])
                    mine = self._next_here(job)
                yield job.done.pop(i)
        finally:
            with self._changed:
                if self._job is job:
                    self._job = None
        helpers = len(set(job.by.values()))
        context["reassessment_parallelism"].update(parallel=helpers > 0, workers=1 + helpers)
        logger.info("[helpers] %d of %d action(s) simulated by %d process(es)", len(job.by), len(actions), helpers)

    def _next_here(self, job: _Job) -> int | None:
        """The next action for the server."""
        with self._changed:
            actions = job.given_back or job.waiting
            return actions.popleft() if actions else None

    def _wait_for(self, job: _Job, i: int) -> None:
        """Wait for a helper to simulate action ``i``, or for something to do here."""
        with self._changed:
            if self._changed.wait_for(lambda: i in job.done or job.given_back or job.waiting, LOST_S):
                return
            helper = job.held[i]
            job.take_back(helper)
        logger.warning("[helpers] no answer for %.0f s: process ended", LOST_S)
        helper.end()

    # --- the thread of a helper ---------------------------------------------------

    def _work(self, helper: Helper) -> None:
        started = time.perf_counter()
        try:
            helper.start()
            helper.ask("load", _as_dict(self._settings))
            logger.info("[helpers] process ready in %.1f s", time.perf_counter() - started)
            while (task := self._next_task(helper)) is not None:
                if isinstance(task, list):
                    self._have_follow(helper, task)
                else:
                    self._have_simulate(helper, *task)
        except Exception as e:
            self._lost(helper, e)
        finally:
            helper.close()

    def _next_task(self, helper: Helper) -> list[str] | tuple[_Job, int] | None:
        """A contingency to follow or an action of a job, once there is one; None when it has to end."""
        def due() -> bool:
            if helper not in self._helpers or helper.contingency != self._contingency:
                return True
            return self._job is not None and bool(self._job.waiting) and self._job.fits(helper)

        with self._changed:
            if not self._changed.wait_for(due, IDLE_S):
                logger.info("[helpers] process ended: %.0f s without work", IDLE_S)
                self._helpers.pop(helper, None)
            if helper not in self._helpers:
                return None
            if helper.contingency != self._contingency:
                return self._contingency
            assert self._job is not None
            i = self._job.waiting.popleft()
            self._job.held[i] = helper
            return self._job, i

    def _have_follow(self, helper: Helper, contingency: list[str]) -> None:
        helper.contingency = contingency
        try:
            helper.n_1 = helper.ask("follow", contingency)
        except HelperError as e:
            helper.n_1 = None
            logger.warning("[helpers] N-1 state not solved: %s", e)

    def _have_simulate(self, helper: Helper, job: _Job, i: int) -> None:
        _, action = job.actions[i]
        outcome: Outcome | None = None
        try:
            state, info = helper.ask("simulate", action, job.fast_mode)
            outcome = SolvedElsewhere(job.start, action, state, job.fast_mode), info
        except HelperError as e:
            logger.warning("[helpers] action left to the server: %s", e)
        with self._changed:
            if job.held.pop(i, None) is None:
                return  # the server stopped waiting for it
            if outcome is None:
                job.given_back.append(i)
            else:
                job.done[i], job.by[i] = outcome, helper
            self._changed.notify_all()

    def _lost(self, helper: Helper, error: Exception) -> None:
        """The process ended by itself (out of memory…), or could not load the study:
        its action goes back to the server, and it is not replaced."""
        how = helper.close()
        with self._changed:
            if self._helpers.pop(helper, None) is None:
                return  # the server ended it
            self._count -= 1
            if self._job is not None:
                self._job.take_back(helper)
            self._changed.notify_all()
        logger.warning("[helpers] process lost, the others and the server go on: %s: %s (%s)",
                       type(error).__name__, error, how)


def _as_dict(settings: Any) -> dict[str, Any]:
    return settings.model_dump() if hasattr(settings, "model_dump") else dict(vars(settings))
