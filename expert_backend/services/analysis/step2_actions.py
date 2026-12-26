# Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
# This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
# If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
# you can obtain one at http://mozilla.org/MPL/2.0/.
# SPDX-License-Identifier: MPL-2.0
"""The actions of an analysis' step 2, as they are simulated: their cards sent
one by one, and what the service's ``_last_result`` keeps of them.

``_last_result["prioritized_actions"]`` is where the variant diagrams (NAD,
SLD) read an action's observation. Every entry records the contingency it was
simulated on.
"""
from __future__ import annotations

import logging
import time
from collections.abc import Callable, Generator, Iterator
from typing import Any

from expert_backend.services.antenna_aggregates import antenna_aggregate_descriptions
from expert_backend.services.sanitize import sanitize_for_json

logger = logging.getLogger(__name__)


def with_earlier_simulations(
    results: dict, last_result: dict | None, contingency: list[str],
) -> dict:
    """The discovery ``results`` as ``_last_result``, plus the actions of
    ``last_result`` already simulated on the same ``contingency`` that they
    lack.

    The operator keeps the actions simulated before an analysis — a first
    guess, a suggestion starred in an earlier run. Replacing ``_last_result``
    outright left their SLD failing with "not found in last analysis result".
    The actions of another contingency still go; on a shared id the fresh
    result wins. The result event is built from ``results`` itself: nothing
    kept is suggested again.
    """
    fresh = results.get("prioritized_actions") or {}
    for entry in fresh.values():
        entry["contingency"] = contingency
    earlier = (last_result or {}).get("prioritized_actions") or {}
    kept = {
        action_id: entry for action_id, entry in earlier.items()
        if action_id not in fresh
        and entry.get("contingency") is not None
        and sorted(entry["contingency"]) == sorted(contingency)
    }
    if kept:
        logger.info("[Step 2] Kept %d action(s) simulated earlier on %s: %s",
                    len(kept), contingency, sorted(kept))
    return {**results, "prioritized_actions": {**fresh, **kept}}


def _with_assessed(last_result: dict | None, action_id: str, card: Any, contingency: list[str]) -> dict:
    """``last_result`` with one more simulated action."""
    card["contingency"] = contingency
    last = last_result or {}
    return {**last, "prioritized_actions": {**(last.get("prioritized_actions") or {}), action_id: card}}


def stream_assessed_actions(
    service: Any,
    steps: Iterator[Any],
    make_enricher: Callable[[], Callable[[str, Any], dict]],
    enriched: dict[str, dict],
    shared: dict[str, Any],
) -> Generator[dict, None, tuple[Any, float]]:
    """An ``action`` event per action of ``steps`` (the library's
    ``iter_analysis_step2_discovery``), as soon as it is assessed: its card,
    how many are done, and ``shared`` — what every card needs to be read
    before the ``result`` event. ``enriched`` collects the cards, for that
    event not to build them again.

    Each action joins ``_last_result`` before its event: its card is on screen
    while the others are still simulated, and a click on it asks for its
    diagram. The network lock is free at each event (``service_lock.py``).

    Returns ``(discovery results, time spent on the cards)``.
    """
    contingency = list(service._last_disconnected_elements or [])
    enrich = None
    enrichment_time = 0.0
    while True:
        try:
            step = next(steps)
        except StopIteration as end:
            return end.value, enrichment_time
        started = time.time()
        service._last_result = _with_assessed(
            service._last_result, step.action_id, step.card, contingency)
        enrich = enrich or make_enricher()
        card = enriched[step.action_id] = enrich(step.action_id, step.card)
        enrichment_time += time.time() - started
        # The combined actions are estimations, without a card of their own
        if "+" not in step.action_id:
            yield sanitize_for_json({
                "type": "action", "action_id": step.action_id, "action": card,
                "done": step.done, "total": step.total, **shared,
            })


def final_cards(streamed: dict[str, dict] | None, action_scores: Any) -> dict[str, dict]:
    """The ``streamed`` cards that the ``result`` event can carry as they are:
    all but the evacuation-antenna aggregates', whose description needs the
    scores of the whole analysis."""
    return {
        action_id: card for action_id, card in (streamed or {}).items()
        if not antenna_aggregate_descriptions(action_scores, action_id)
    }
