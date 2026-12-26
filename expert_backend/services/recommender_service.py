# Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
# This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
# If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
# you can obtain one at http://mozilla.org/MPL/2.0/.
# SPDX-License-Identifier: MPL-2.0
# This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

"""RecommenderService — main orchestrator for grid contingency analysis.

This module was refactored from a 3,100+ line monolith into focused
modules.  Business logic lives in mixin classes:

- DiagramMixin   (diagram_mixin.py)  — NAD/SLD generation, flow deltas
- AnalysisMixin  (analysis_mixin.py) — contingency analysis, action enrichment
- SimulationMixin(simulation_mixin.py) — manual simulation, superposition
- StateTableMixin (state_table_mixin.py) — the tabs' tables: every branch /
  every injection of N, N-1 or after an action
- ModelSelectionMixin (model_selection_mixin.py) — active recommender
  model + overflow-graph toggle (consumed by the pluggable-recommender
  registry in ``expert_backend/recommenders/``)

This file contains the core class definition, state management,
configuration, and network/environment lifecycle.
"""

import contextlib
import logging
import os
import threading
from collections.abc import Iterator
from pathlib import Path

import numpy as np

from expert_op4grid_recommender import config
from expert_op4grid_recommender.data_loader import load_actions, enrich_actions_lazy
from expert_op4grid_recommender.main import (
    Backend, run_analysis, run_analysis_step1, run_analysis_step2,
    run_analysis_step2_graph, run_analysis_step2_discovery,
)
from expert_op4grid_recommender.pypowsybl_backend.branch_switching import open_branches
from expert_op4grid_recommender.pypowsybl_backend.loop_flows import complete_loop_flows
from expert_op4grid_recommender.utils.make_env_utils import create_olf_rte_parameter
from expert_op4grid_recommender.utils.superposition import (
    compute_combined_pair_superposition,
    _identify_action_elements,
    get_virtual_line_flow,
)
from expert_op4grid_recommender.action_evaluation.classifier import ActionClassifier
from expert_op4grid_recommender.environment import load_interesting_lines

from expert_backend.services.sanitize import sanitize_for_json
from expert_backend.services.atomic_io import write_json_atomic
from expert_backend.services.paths import OVERFLOW_DIR
from expert_backend.services.diagram_mixin import DiagramMixin
from expert_backend.services.analysis_mixin import AnalysisMixin
from expert_backend.services.analysis.mw_start_scoring import read_pst_taps
from expert_backend.services.simulation_mixin import SimulationMixin
from expert_backend.services.model_selection_mixin import ModelSelectionMixin
from expert_backend.services.network_service import elements_with_permanent_limit
from expert_backend.services.parallel_simulation import SimulationHelpers
from expert_backend.services.service_lock import with_network_lock
from expert_backend.services.state_table_mixin import StateTableMixin
from expert_backend.services.study_gc import unfreeze_study

logger = logging.getLogger(__name__)

# Contingency variants kept alive on the shared Network beyond the N
# baseline. Each cached variant costs pypowsybl-side memory proportional
# to the grid; within a long operator session the set previously grew
# without bound (one per contingency ever viewed). Oldest-unused is
# evicted with `remove_variant` once the cap is exceeded — recreating an
# evicted contingency later just pays its AC load flow again.
MAX_CONTINGENCY_VARIANTS = 8


class RecommenderService(DiagramMixin, AnalysisMixin, SimulationMixin, StateTableMixin, ModelSelectionMixin):
    """Central service for grid contingency analysis and remedial action recommendation.

    Inherits domain logic from:
    - DiagramMixin:        diagram generation and flow analysis
    - AnalysisMixin:       contingency analysis and action enrichment
    - SimulationMixin:     manual action simulation and superposition
    - StateTableMixin:     the tables of N, N-1 and an action's state
    - ModelSelectionMixin: active recommender model + overflow-graph toggle
      (explicit composition — formerly grafted at import time by
      ``expert_backend/recommenders/_service_integration.py``)
    """

    def __init__(self):
        self._last_result = None
        self._is_running = False
        self._generator = None
        self._base_network = None
        self._simulation_env = None
        self._last_disconnected_elements: list[str] = []
        self._dict_action = None
        self._last_action_path = None  # action-dict reload gate (QW17: reset)
        self._n_state_currents = None  # lazy N-state currents (QW17: reset)
        self._analysis_context = None
        self._saved_computed_pairs = None
        # Phase 2 caches for faster manual action simulation
        self._cached_obs_n = None
        self._cached_obs_n_id = None
        self._cached_obs_n1 = None
        self._cached_obs_n1_id = None
        # Tuple of contingency element IDs that produced ``_cached_obs_n1``.
        # Lets ``run_analysis_step1`` validate the cache against the exact
        # element list before trusting it (defense-in-depth on top of the
        # variant-ID check).
        self._cached_obs_n1_elements: tuple[str, ...] | None = None
        # Pre-built SimulationEnvironment reused across contingency analyses
        self._cached_env_context = None
        # The processes that simulate actions beside this one
        self._simulation_helpers = SimulationHelpers()
        # N-state PST tap positions captured at network load time
        self._initial_pst_taps = None  # dict: pst_name -> {tap, low_tap, high_tap}
        # LF status cache keyed by variant id, N's included (populated when
        # `_get_n_variant` / `_get_contingency_variant` run the AC LF on a
        # fresh variant).
        # `get_n1_diagram` can read this instead of re-running AC LF
        # for the sole purpose of getting the status — saves ~600 ms
        # per N-1 diagram on the PyPSA-EUR France grid (cold path) and
        # ~1 s on the warm path (repeat views of same contingency).
        self._lf_status_by_variant = {}
        # Grid-layout DataFrame cache (populated by `DiagramMixin._load_layout`,
        # keyed by `(path, mtime)`) and its completion for the network's voltage
        # levels (`_load_layout_for`). Owned here so `reset()` can clear them when
        # a new study is loaded — otherwise a stale layout can leak across
        # studies that share the same layout filename / mtime, producing a
        # NAD whose `fixed_positions` reference the previous grid's substations.
        self._layout_cache = None
        self._completed_layout_cache = None
        # The current limits by side the Loading view divides each branch end by
        # (`DiagramMixin._side_limits_for`): read once per network object.
        self._side_limits_cache = None
        # Pre-fetched base NAD (populated by `prefetch_base_nad_async` during
        # `update_config`, consumed by `/api/network-diagram`). See
        # docs/performance/history/nad-prefetch.md.
        self._prefetched_base_nad = None       # dict result (see DiagramMixin.get_network_diagram)
        self._prefetched_base_nad_error = None  # Exception if the prefetch thread failed
        self._prefetched_base_nad_event = None  # threading.Event signalling completion
        self._prefetched_base_nad_thread = None # threading.Thread handle (join on reset)
        # The overflow HTML the current Step-2 run produced
        # (``{"hierarchical": path}``), reused when Step 2 re-runs on the
        # same selection. Cleared on reset() and at each fresh Step 2.
        self._overflow_layout_cache: dict[str, str] = {}
        # Enriched Step-2 context (populated by `AnalysisMixin.run_analysis_step2`
        # after `run_analysis_step2_graph` returns). Preserved so
        # `/api/regenerate-overflow-graph` can re-invoke graph generation
        # without redoing step1 setup or action discovery.
        self._last_step2_context = None
        # Signature of the inputs that produced ``_last_step2_context`` +
        # the cached overflow-graph HTML. When a re-run posts the same
        # signature, ``run_analysis_step2`` skips the OverFlowGraph
        # rebuild and jumps straight to action discovery — see the
        # comment on the fast path in ``analysis_mixin.run_analysis_step2``.
        self._last_step2_signature = None
        # Wall-clock for the most recent ``run_analysis_step1`` call so
        # ``run_analysis_step2`` can echo it in the result event next to
        # its own per-stage timings.
        self._last_step1_time: float | None = None
        # Pluggable-recommender selection (ModelSelectionMixin): active
        # model name + compute_overflow_graph toggle start at their
        # defaults so any code that pokes at the getters before
        # /api/config is called sees a consistent state.
        self._reset_model_settings()

        # --- Concurrency ownership (D3, 2026-07) — see services/service_lock.py ---
        # Re-entrant service lock serializing every entry point that
        # variant-switches the shared Network. NOT cleared on reset() —
        # the lock guards the reset itself.
        self._network_lock = threading.RLock()
        # Busy gate for study-level mutations (/api/config, step-1/2,
        # legacy analysis stream): non-blocking acquire → HTTP 409.
        # A plain Lock (not RLock) so a streaming mutation can release
        # from whatever threadpool thread finishes the stream.
        self._study_gate = threading.Lock()
        # Monotonic counter invalidating in-flight NAD-prefetch workers.
        # Bumped by reset() and by every new prefetch; a worker whose
        # captured generation is stale discards its result instead of
        # poisoning the next study's cache (replaces the join-based
        # drain, which would deadlock against the service lock).
        self._prefetch_generation = 0
        # LRU of contingency variant ids kept on the shared Network
        # (oldest first). See MAX_CONTINGENCY_VARIANTS.
        self._contingency_variant_lru: list[str] = []

    def reset(self) -> None:
        """Clear all cached analysis state. Called when loading a new study."""
        # The garbage collector sees the previous study again, to free it once
        # the fields below let go of it (`/api/config` froze it when loaded).
        unfreeze_study()
        self._simulation_helpers.stop()
        # Model selection goes back to the defaults FIRST — same ordering
        # as the rest of this method (state cleared before the caller
        # loads the next study's configuration).
        self._reset_model_settings()
        # Invalidate any in-flight NAD prefetch: a worker that finishes
        # after reset() re-checks this generation (under the service
        # lock) and discards its result instead of writing into the next
        # study's `_prefetched_base_nad` and serving stale SVG.
        self._prefetch_generation += 1
        # Drain any in-flight NAD prefetch thread BEFORE we tear down the
        # network it depends on (no-op join when the service lock is
        # active — lock ownership already excludes the worker, and the
        # generation bump above handles staleness).
        self._drain_pending_base_nad_prefetch()
        # Contingency variants die with the network we're about to drop.
        self._contingency_variant_lru = []

        self._last_result = None
        self._is_running = False
        self._generator = None
        self._base_network = None
        self._simulation_env = None
        self._last_disconnected_elements = []
        self._dict_action = None
        self._last_action_path = None
        self._analysis_context = None
        self._saved_computed_pairs = None
        self._n_state_currents = None
        # Phase 2 caches for faster manual action simulation
        self._cached_obs_n = None
        self._cached_obs_n_id = None
        self._cached_obs_n1 = None
        self._cached_obs_n1_id = None
        self._cached_obs_n1_elements = None
        self._cached_env_context = None
        self._initial_pst_taps = None
        self._lf_status_by_variant = {}
        # Layout caches: cleared so the next `_load_layout()` reads the new
        # grid's `grid_layout.json` — a `(path, mtime)` match (shared filename,
        # coarse mtime) would otherwise re-serve the previous grid's layout as
        # `fixed_positions`, referencing substation IDs from the wrong grid.
        self._layout_cache = None
        self._completed_layout_cache = None
        self._side_limits_cache = None

        self._prefetched_base_nad = None
        self._prefetched_base_nad_error = None
        self._prefetched_base_nad_event = None
        self._prefetched_base_nad_thread = None
        # A new study starts with no overflow file.
        self._overflow_layout_cache = {}
        self._last_step2_context = None
        self._last_step2_signature = None
        self._last_step1_time = None

    # ------------------------------------------------------------------
    # Concurrency ownership (D3, 2026-07) — see services/service_lock.py
    # ------------------------------------------------------------------

    @contextlib.contextmanager
    def network_lock(self) -> "Iterator[None]":
        """Hold the service network lock across a multi-call sequence.

        Used by the ``/api/config`` route to make the whole
        ``reset() → load_network() → update_config()`` sequence atomic
        with respect to every variant-switching entry point — without
        it, a diagram request could interleave between reset and reload
        and observe (or re-populate) torn state. Re-entrant, so the
        decorated methods called inside acquire the same lock for free.
        """
        with self._network_lock:
            yield

    def try_begin_study_mutation(self, label: str = "") -> bool:
        """Non-blocking claim of the study-mutation gate.

        Returns False when another study-level mutation (config load,
        step-1/step-2 analysis, legacy analysis stream) is in flight —
        the API layer maps that to HTTP 409 rather than silently
        queueing a second multi-second mutation behind the first.
        Call :meth:`end_study_mutation` in a ``finally`` when it
        returned True.
        """
        acquired = self._study_gate.acquire(blocking=False)
        if not acquired:
            logger.info("[study-gate] rejected %r: another study mutation in flight", label)
        return acquired

    def end_study_mutation(self) -> None:
        """Release the study-mutation gate (idempotent-safe: releasing an
        unheld plain Lock raises, so only call after a successful
        :meth:`try_begin_study_mutation`)."""
        try:
            self._study_gate.release()
        except RuntimeError:
            logger.warning("[study-gate] release without matching begin — ignored")

    # ------------------------------------------------------------------
    # Base-NAD prefetch (concurrent with update_config's env-setup phase)
    # ------------------------------------------------------------------

    def _drain_pending_base_nad_prefetch(self) -> None:
        """Ensure no NAD-prefetch worker is concurrently touching the Network.

        Two regimes:

        - **Service lock active** (normal `RecommenderService`): the
          worker takes the same `_network_lock` around its whole body,
          so a caller that holds the lock is ALREADY mutually excluded
          from the worker — and joining here would deadlock (the worker
          may be blocked on the very lock this thread holds; the old
          `join(timeout=60)` turned that into a 60 s stall). Staleness
          across `reset()` is handled by `_prefetch_generation` instead
          of by joining, so this is a no-op.
        - **No lock** (bare-mixin test hosts): fall back to the
          historical join so single-threaded tests keep their
          "prefetch finished before we proceed" guarantee.
        """
        if getattr(self, "_network_lock", None) is not None:
            return
        thread = self._prefetched_base_nad_thread
        if thread is not None and thread.is_alive():
            # join is safe here — the thread only calls pypowsybl and
            # returns; it has no other blocking I/O.
            thread.join(timeout=60)

    def prefetch_base_nad_async(self) -> None:
        """Kick off base-NAD generation in a background thread.

        Designed to be called from `update_config` just before the expensive
        `setup_environment_configs_pypowsybl()` step, so the two pieces of
        pypowsybl work overlap and the client's subsequent
        `/api/network-diagram` XHR becomes a near-instant cache hit.

        Thread-safety notes (D3, 2026-07):
          - `self._base_network` is pre-loaded in the calling thread *before*
            the worker starts (see below), so the worker never races on the
            lazy-init path of `_get_base_network()`.
          - The worker takes the service `_network_lock` around its whole
            body (when present), so its variant switching serializes with
            every other entry point — including the remainder of
            `update_config` (env setup shares the SAME Network instance
            since grid2op-shared-network.md, so the historical "runs in
            parallel with env setup" overlap was itself a latent race;
            the lock trades a slice of that overlap for correctness).
          - A worker that loses the `_prefetch_generation` race (a
            `reset()` or a newer prefetch superseded it) discards its
            work instead of writing into fresh prefetch state.
          - We swallow exceptions in the worker and surface them on the
            foreground call to `get_prefetched_base_nad()`; the foreground
            thread MUST NOT see a partially-populated cache.
        """
        import threading

        # Cancel any in-flight previous prefetch: bump the generation so
        # a superseded worker discards itself (the drain below is a
        # no-op join when the service lock is active — see its docstring).
        self._prefetch_generation = getattr(self, "_prefetch_generation", 0) + 1
        my_generation = self._prefetch_generation
        self._drain_pending_base_nad_prefetch()

        # Pre-warm the network cache in the main thread so the worker only
        # sees an O(1) attribute access — eliminates the lazy-init race.
        try:
            self._get_base_network()
        except Exception as e:
            # If we can't even load the network, don't spawn a worker that
            # will fail the same way — record the error directly and mark
            # the prefetch as already-completed.
            self._prefetched_base_nad = None
            self._prefetched_base_nad_error = e
            ev = threading.Event()
            ev.set()
            self._prefetched_base_nad_event = ev
            self._prefetched_base_nad_thread = None
            return

        event = threading.Event()
        self._prefetched_base_nad = None
        self._prefetched_base_nad_error = None
        self._prefetched_base_nad_event = event

        def _worker() -> None:
            lock = getattr(self, "_network_lock", None) or contextlib.nullcontext()
            try:
                with lock:
                    if getattr(self, "_prefetch_generation", my_generation) != my_generation:
                        # Superseded while we waited for the lock (reset()
                        # or a newer prefetch) — skip the compute entirely.
                        logger.info(
                            "[prefetch_base_nad_async] prefetch generation "
                            "superseded before compute; discarding worker."
                        )
                        return
                    diagram = self.get_network_diagram()
                    if getattr(self, "_prefetch_generation", my_generation) == my_generation:
                        self._prefetched_base_nad = diagram
                    else:
                        logger.info(
                            "[prefetch_base_nad_async] prefetch result stale "
                            "(generation changed mid-compute); discarded."
                        )
            except Exception as exc:  # noqa: BLE001 — any failure is surfaced to the caller
                logger.warning(f"[prefetch_base_nad_async] NAD prefetch failed: {exc}")
                self._prefetched_base_nad_error = exc
            finally:
                event.set()

        t = threading.Thread(target=_worker, name="NADPrefetch", daemon=True)
        self._prefetched_base_nad_thread = t
        t.start()

    def get_prefetched_base_nad(self, timeout=60):
        """Return the prefetched NAD if one was queued, else None.

        If the prefetch is still running, waits up to `timeout` seconds for
        it to finish. If the prefetch failed, re-raises the stored exception.
        Returns None when no prefetch was ever started (e.g. update_config
        was not called in this process, or a direct test bypasses it).
        """
        event = self._prefetched_base_nad_event
        if event is None:
            return None
        finished = event.wait(timeout=timeout)
        if not finished:
            # Prefetch is still running after `timeout`; fall back to fresh
            # compute in the caller. Leave the prefetch running — it will
            # complete eventually and its result will be discarded on the
            # next `reset()`.
            logger.warning(
                "[get_prefetched_base_nad] Prefetch did not complete within "
                f"{timeout}s; caller should fall back to fresh compute."
            )
            return None
        if self._prefetched_base_nad_error is not None:
            raise self._prefetched_base_nad_error
        return self._prefetched_base_nad

    def restore_analysis_context(self, lines_we_care_about, disconnected_elements=None, lines_overloaded=None, computed_pairs=None) -> None:
        """Restore analysis context from a saved session.

        This sets _analysis_context so that subsequent simulate_manual_action
        calls use the same monitored lines (lines_we_care_about) that were
        determined during the original analysis.  Without this, session reload
        falls back to _get_monitoring_parameters which may return a different
        set of lines and produce inconsistent max_rho values.
        """
        self._analysis_context = {
            "lines_we_care_about": list(lines_we_care_about) if lines_we_care_about else None,
        }
        if disconnected_elements:
            self._last_disconnected_elements = list(disconnected_elements)
        if lines_overloaded is not None:
            self._analysis_context["lines_overloaded"] = list(lines_overloaded)
        if computed_pairs is not None:
            self._saved_computed_pairs = computed_pairs
        logger.info(f"[restore_analysis_context] Restored context: "
              f"{len(lines_we_care_about) if lines_we_care_about else 0} monitored lines, "
              f"disconnected={list(disconnected_elements) if disconnected_elements else []}, "
              f"{len(lines_overloaded) if lines_overloaded else 0} overloaded lines, "
              f"{len(computed_pairs) if computed_pairs else 0} computed pairs")

    def get_saved_computed_pairs(self):
        """Return saved computed pairs from session restore, or None."""
        return self._saved_computed_pairs

    @with_network_lock
    def update_config(self, settings) -> None:
        # Capture the model selection FIRST so any downstream logging in
        # this method sees the resolved values (ModelSelectionMixin).
        self._apply_model_settings(settings)

        # Update the global config of the package
        path_obj = Path(settings.network_path)
        config.ENV_NAME = path_obj.name
        config.ENV_FOLDER = path_obj.parent
        config.ENV_PATH = path_obj
        
        config.ACTION_FILE_PATH = Path(settings.action_file_path)
        
        # Apply the new settings parameters
        config.MIN_LINE_RECONNECTIONS = settings.min_line_reconnections
        config.MIN_CLOSE_COUPLING = settings.min_close_coupling
        config.MIN_OPEN_COUPLING = settings.min_open_coupling
        config.MIN_LINE_DISCONNECTIONS = settings.min_line_disconnections
        config.N_PRIORITIZED_ACTIONS = settings.n_prioritized_actions
        if hasattr(settings, 'monitoring_factor'):
            config.MONITORING_FACTOR_THERMAL_LIMITS = settings.monitoring_factor
        if hasattr(settings, 'pre_existing_overload_threshold') and settings.pre_existing_overload_threshold is not None:
            config.PRE_EXISTING_OVERLOAD_WORSENING_THRESHOLD = settings.pre_existing_overload_threshold
        if hasattr(settings, 'ignore_reconnections') and settings.ignore_reconnections is not None:
            config.IGNORE_RECONNECTIONS = settings.ignore_reconnections
        if hasattr(settings, 'pypowsybl_fast_mode') and settings.pypowsybl_fast_mode is not None:
            config.PYPOWSYBL_FAST_MODE = settings.pypowsybl_fast_mode
        if hasattr(settings, 'min_pst') and settings.min_pst is not None:
            config.MIN_PST = settings.min_pst
        if hasattr(settings, 'min_load_shedding') and settings.min_load_shedding is not None:
            config.MIN_LOAD_SHEDDING = settings.min_load_shedding
        if hasattr(settings, 'min_renewable_curtailment_actions') and settings.min_renewable_curtailment_actions is not None:
            config.MIN_RENEWABLE_CURTAILMENT_ACTIONS = settings.min_renewable_curtailment_actions
        if hasattr(settings, 'min_redispatch') and settings.min_redispatch is not None:
            config.MIN_REDISPATCH = settings.min_redispatch
        if hasattr(settings, 'redispatch_default_delta_mw') and settings.redispatch_default_delta_mw is not None:
            config.REDISPATCH_DEFAULT_DELTA_MW = settings.redispatch_default_delta_mw
        # Recommender restriction: empty / missing → all families allowed.
        if hasattr(settings, 'allowed_action_types'):
            config.ALLOWED_ACTION_TYPES = list(settings.allowed_action_types or [])

        # New layout file path
        if hasattr(settings, 'layout_path') and settings.layout_path:
            config.LAYOUT_FILE_PATH = Path(settings.layout_path)
        else:
            config.LAYOUT_FILE_PATH = None

        # Force the requested global flags
        config.MAX_RHO_BOTH_EXTREMITIES = True
        
        # Handle lines monitoring optionally
        if hasattr(settings, 'lines_monitoring_path') and settings.lines_monitoring_path:
            if os.path.exists(settings.lines_monitoring_path):
                config.IGNORE_LINES_MONITORING = False
                config.LINES_MONITORING_FILE = Path(settings.lines_monitoring_path)
            else:
                config.IGNORE_LINES_MONITORING = True
                config.LINES_MONITORING_FILE = None
                config.MONITORED_LINES_COUNT = 0
                logger.warning(f"Ignoring lines monitoring (file path {settings.lines_monitoring_path} does not exist).")
        else:
            # No monitoring file specified by UI → monitor all lines.
            # The library's setup_environment_configs_pypowsybl will set
            # lines_we_care_about = all lines when IGNORE_LINES_MONITORING is True.
            config.IGNORE_LINES_MONITORING = True
            config.LINES_MONITORING_FILE = None
            config.MONITORED_LINES_COUNT = 0

        if not getattr(config, 'IGNORE_LINES_MONITORING', True):
            try:
                from expert_op4grid_recommender.data_loader import load_interesting_lines
                lines = list(load_interesting_lines(file_name=config.LINES_MONITORING_FILE))
                config.MONITORED_LINES_COUNT = len(lines)
                logger.info(f"Loaded lines monitoring file: {config.LINES_MONITORING_FILE} ({config.MONITORED_LINES_COUNT} lines)")
            except Exception as e:
                logger.warning(f"Failed to count lines in {config.LINES_MONITORING_FILE}: {e}")
                config.MONITORED_LINES_COUNT = -1

        # Kick off the base-NAD prefetch worker here — at the earliest point
        # where all the config globals the worker depends on are set
        # (ENV_PATH, LAYOUT_FILE_PATH, IGNORE_LINES_MONITORING, MONITORING_FACTOR_*).
        # It waits for the network lock, which this method holds: the rest of
        # the method works on the same Network, on its base state.
        self.prefetch_base_nad_async()

        # Load and cache the action dictionary immediately if path changed or not loaded
        new_action_path = Path(settings.action_file_path)
        if getattr(self, '_last_action_path', None) != new_action_path or self._dict_action is None:
            raw_dict_action = load_actions(config.ACTION_FILE_PATH)
            self._last_action_path = new_action_path

            # Auto-generate disco actions if none exist in the file
            has_disco = any(k.startswith("disco_") for k in raw_dict_action)
            if not has_disco:
                from expert_backend.services.network_service import network_service
                branches = network_service.get_disconnectable_elements()
                for branch in branches:
                    action_id = f"disco_{branch}"
                    raw_dict_action[action_id] = {
                        "description": f"Disconnection of line/transformer '{branch}'",
                        "description_unitaire": f"Ouverture de la ligne '{branch}'",
                        "content": {
                            "set_bus": {
                                "lines_or_id": {branch: -1},
                                "lines_ex_id": {branch: -1},
                            }
                        },
                    }
                logger.info(f"[RecommenderService] Auto-generated {len(branches)} disco_ actions")

                # Save the raw entries (without content) so the core analysis engine can read
                # them — atomically: other players' workers may be reading the same file.
                write_json_atomic(config.ACTION_FILE_PATH, raw_dict_action)

            # Wrap with LazyActionDict so 'content' is computed on demand from 'switches'
            from expert_backend.services.network_service import network_service
            self._dict_action = enrich_actions_lazy(raw_dict_action, network_service.network)
        else:
            logger.info("Action dictionary already loaded, skipping reload.")

        # Inject missing config parameter and redirect output
        config.DO_VISUALIZATION = getattr(settings, 'do_visualization', True)
        # Don't check all actions
        config.CHECK_ACTION_SIMULATION = False

        # Single shared overflow-graph anchor (QW17) so the writer + the
        # `/results/pdf/` serve agree regardless of CWD. See services/paths.py.
        config.SAVE_FOLDER_VISUALIZATION = OVERFLOW_DIR
        if not config.SAVE_FOLDER_VISUALIZATION.exists():
            config.SAVE_FOLDER_VISUALIZATION.mkdir(parents=True, exist_ok=True)

        # Switch the overflow-graph output from PDF to the interactive HTML
        # viewer shipped in expert_op4grid_recommender. The "Overflow
        # Analysis" tab in the React UI renders it via <iframe>. Legacy
        # sessions that still carry a .pdf on disk continue to load — see
        # the /api/load-session glob in main.py.
        config.VISUALIZATION_FORMAT = "html"
        logger.info("Overflow visualization format: %s", config.VISUALIZATION_FORMAT)

        # Disable the combined-action-pair simulation verification
        # (`VERIFY_SUPERPOSITION_MAX_RHO` upstream). When enabled, every
        # superposition pair is also simulated end-to-end just to log the
        # estimated-vs-simulated max-rho gap — it roughly doubles the
        # Step-2 runtime and is only useful when validating the
        # superposition approximation offline. Guarded with hasattr so
        # older recommender installs (before commit 1f980169) stay happy.
        if hasattr(config, "VERIFY_SUPERPOSITION_MAX_RHO"):
            config.VERIFY_SUPERPOSITION_MAX_RHO = False

        # Pre-build SimulationEnvironment so run_analysis_step1 can reuse it
        # (avoids ~4s network load + AC/DC LF + ~3.8s detect_non_reconnectable_lines on every call)
        #
        # We inject the already-loaded pypowsybl Network (`self._base_network`,
        # pre-warmed above by `prefetch_base_nad_async`) so the upstream
        # helper skips its own `pp.network.load()` call — saves ~1-5 s of
        # duplicate XML parse on large grids. Requires
        # expert_op4grid_recommender >= 0.2.0.post1 (the `network=` kwarg).
        # See docs/performance/history/grid2op-shared-network.md.
        try:
            from expert_op4grid_recommender.environment_pypowsybl import setup_environment_configs_pypowsybl
            # `skip_initial_obs=True`: we discard `_obs` below anyway, and
            # `_cached_env_context` does not store it. Upstream's
            # `env.get_obs()` call on large grids is ~3-5 s of pypowsybl
            # reads that we simply waste. When `run_analysis_step1` later
            # needs an observation, it calls `env.get_obs()` itself.
            # Requires expert_op4grid_recommender >= 0.2.0.post3.
            # See docs/performance/history/skip-initial-obs.md.
            env, _obs, env_path, chronic_name, custom_layout, _raw_dict, lines_non_reconnectable, lines_we_care_about = \
                setup_environment_configs_pypowsybl(
                    network=self._base_network,
                    skip_initial_obs=True,
                )
            self._cached_env_context = {
                'env': env,
                'path_chronic': env_path,
                'chronic_name': chronic_name,
                'custom_layout': custom_layout,
                'lines_non_reconnectable': lines_non_reconnectable,
                'lines_we_care_about': lines_we_care_about,
            }
            logger.info("[RecommenderService] SimulationEnvironment pre-built and cached.")
            self._simulation_helpers.open_study(settings, branches=len(env.name_line))
        except Exception as e:
            logger.warning(f"[RecommenderService] Warning: Failed to pre-build SimulationEnvironment: {e}")
            self._cached_env_context = None

    def _run_ac_with_fallback(self, network, params):
        import pypowsybl.loadflow as lf

        # Raise OpenLoadFlow's outer-loop iteration cap on the diagram / overload
        # path. create_olf_rte_parameter() (make_env_utils) inherits the stock
        # maxOuterLoopIterations=20; on the full French grid the
        # IncrementalTransformerVoltageControl outer loop needs ~40-50 iterations
        # to settle after a contingency, so slow-mode AC otherwise returns
        # MAX_ITERATION_REACHED / null flows (reproduced on P.SAOL31RONCI). Mirror
        # the lib analysis-path default of 100 (lib
        # docs/architecture/simulation-pipeline.md §3.6; see
        # docs/architecture/ronci-beon-reproducibility.md).
        provider = dict(params.provider_parameters)
        provider["maxOuterLoopIterations"] = "100"
        params.provider_parameters = provider

        converged = lf.ComponentStatus.CONVERGED
        results = None
        is_fast_mode = getattr(config, 'PYPOWSYBL_FAST_MODE', True)
        if is_fast_mode:
            fast_params = lf.Parameters.from_json(params.to_json())
            # Fast mode: keep transformer/shunt voltage control ON but run the
            # tap-changer regulation in AFTER_GENERATOR_VOLTAGE_CONTROL — same
            # branch currents as the default incremental outer loop at ~6-7x
            # fewer Newton iterations on the France grid (~4.6s → ~0.7s per LF,
            # <0.5% current delta on the constrained line). Mirrors the
            # recommender lib's NetworkManager.run_load_flow fast path. Slow
            # mode falls through to the incremental loop below (max fidelity).
            # (Previously fast mode disabled tap/shunt control, which changed
            # the currents.) fast_params inherits maxOuterLoopIterations=100
            # from `params` set just above.
            fast_provider = dict(fast_params.provider_parameters or {})
            fast_provider["transformerVoltageControlMode"] = "AFTER_GENERATOR_VOLTAGE_CONTROL"
            fast_params.provider_parameters = fast_provider
            try:
                results = lf.run_ac(network, parameters=fast_params)
            except Exception as e:
                logger.warning(f"Warning: Fast mode AC load flow failed ({e}). Retrying in slow mode...")

        if not results or results[0].status != converged:
            results = lf.run_ac(network, parameters=params)
        if results and results[0].status == converged:
            # A transformer short-circuited by a coupler, which gets no flow
            complete_loop_flows(network)
        return results

    def _get_base_network(self):
        """Return the base pypowsybl network, caching it on the service.

        **Mutualises `network_service.network`** when it is available, so the
        same .xiidm file is not re-parsed twice by pypowsybl. On large grids
        the XML parse alone is ~3-5 s — previously we paid it twice because
        `network_service` and `recommender_service` each called
        `pp.network.load()` on the same path.

        Sharing is safe:
          - `network_service` only READS the network (get_lines,
            get_voltage_levels, …), never switches variants.
          - `recommender_service` switches variants inside
            `_get_n_variant` / `_get_n1_variant` but always restores the
            original variant in a try/finally, so `network_service` reads
            see a consistent state.

        Falls back to `pp.network.load(config.ENV_PATH)` when
        `network_service.network` is None — preserves the behaviour for
        unit tests that construct a `RecommenderService` directly without
        going through `/api/config`.
        """
        if self._base_network is not None:
            return self._base_network

        # Prefer the Network instance already loaded by network_service.
        # See docstring for the safety argument.
        try:
            from expert_backend.services.network_service import network_service
            if network_service.network is not None:
                n = network_service.network
                # Convenience method not in pypowsybl API: return line IDs as a list.
                # Idempotent: re-attaching on an already-monkey-patched network
                # is a no-op since it's the same lambda shape.
                n.get_line_ids = lambda: n.get_lines().index.tolist()
                self._base_network = n
                # PST tap snapshot must still run (recommender-specific state).
                self._capture_initial_pst_taps(n)
                return self._base_network
        except Exception as e:
            # Fall through to the standalone load — don't let a network_service
            # import error break the recommender's own path.
            logger.warning(f"[_get_base_network] network_service unavailable, loading standalone: {e}")

        import pypowsybl as pp

        network_file = config.ENV_PATH
        if network_file.is_dir():
            files = [f for f in network_file.iterdir() if f.suffix.lower() in ['.xiidm', '.iidm', '.xml']]
            if files:
                network_file = files[0]
            else:
                # Also check in grid/ subfolder
                grid_folder = network_file / "grid"
                if grid_folder.is_dir():
                    files = [f for f in grid_folder.iterdir() if f.suffix.lower() in ['.xiidm', '.iidm', '.xml']]
                    if files:
                        network_file = files[0]

        if not network_file.exists():
            raise FileNotFoundError(f"Network file not found: {network_file}")

        n = pp.network.load(str(network_file))
        # Convenience method not in pypowsybl API: return line IDs as a list
        n.get_line_ids = lambda: n.get_lines().index.tolist()
        self._base_network = n

        # Capture N-state PST tap positions immediately after loading (before any simulation)
        self._capture_initial_pst_taps(n)

        return self._base_network

    def _capture_initial_pst_taps(self, network) -> None:
        """Snapshot all PST tap positions from the freshly-loaded network.

        Called once at network load time so the values are guaranteed to be
        the original N-state taps, unaffected by any subsequent simulation.
        """
        self._initial_pst_taps = read_pst_taps(network)
        if self._initial_pst_taps:
            logger.info(f"[_capture_initial_pst_taps] Captured {len(self._initial_pst_taps)} PST tap positions")

    def _get_n_variant(self):
        """Return the variant ID for the N state, creating and simulating it if necessary."""
        n = self._get_base_network()
        variant_id = "N_state_cached"
        if variant_id not in n.get_variant_ids():
            original_variant = n.get_working_variant_id()
            n.clone_variant(original_variant, variant_id)
            # Use try/finally so an exception during the AC load flow cannot
            # leave the shared Network stuck on `variant_id` — the base
            # Network is now shared with `network_service` and grid2op's
            # backend (see docs/performance/history/grid2op-shared-network.md) so leaving
            # it on an unexpected variant would silently corrupt reads
            # from those consumers.
            try:
                n.set_working_variant(variant_id)
                params = create_olf_rte_parameter()
                self._keep_lf_status(variant_id, self._run_ac_with_fallback(n, params))
            finally:
                n.set_working_variant(original_variant)
        return variant_id

    def _keep_lf_status(self, variant_id: str, results) -> None:
        """Remember how a variant's load flow ended (`_lf_status_by_variant`),
        so nothing re-runs it only to know (`_lf_status_for_variant`)."""
        try:
            converged = any(r.status.name == 'CONVERGED' for r in results)
            status_name = results[0].status.name if results else "UNKNOWN"
            self._lf_status_by_variant[variant_id] = {
                "converged": converged,
                "lf_status": status_name,
            }
        except Exception as e:
            logger.debug(f"Could not cache LF status for {variant_id}: {e}")

    def _apply_contingency_element(self, n, contingency: str) -> bool:
        """Disconnect ``contingency`` (a line or 2-winding transformer) on
        the current working variant of ``n``.

        ``pypowsybl.network.disconnect()`` returns ``False``, without
        raising, when one end has no breaker it may operate: a tap, a
        foreign substation, a breaker marked fictitious — common on the
        detailed RTE grids. The variant would stay identical to N, and the
        diagram would show no overload while the analysis finds some.

        The library then opens the ends that have a breaker or, when neither
        has one, the switches next to the branch: the same rule as the N-1
        state of the analysis.
        Returns True when the branch is out of service after the call; the
        failures are logged.
        """
        try:
            if n.disconnect(contingency):
                return True
        except Exception as e:
            logger.warning("n.disconnect(%s) raised: %s", contingency, e)
        # Lines first (most common case), then transformers.
        is_line = contingency in n.get_lines(attributes=[]).index
        if not is_line and contingency not in n.get_2_windings_transformers(attributes=[]).index:
            logger.warning(
                "Cannot disconnect %r: not found as line or 2-winding "
                "transformer.",
                contingency,
            )
            return False
        try:
            still_closed = open_branches(n, **{"lines" if is_line else "trafos": [contingency]})
        except Exception as e:
            logger.warning(
                "Opening %s failed: %s — contingency variant "
                "will not reflect the disconnection and overload detection "
                "will be wrong.",
                contingency, e,
            )
            return False
        if still_closed:
            logger.warning("%s has no switch to open it: the contingency variant keeps it in service.", contingency)
        return not still_closed

    @staticmethod
    def _normalize_contingency_elements(elements) -> list[str]:
        """Coerce caller-supplied contingency input into a clean list.

        Accepts ``None``, a single string (legacy single-element shape
        still used by a few internal call-sites), or any iterable of
        strings. Strips empties and preserves caller order — order
        matters for variant-id stability across calls in a single
        session.
        """
        if elements is None:
            return []
        if isinstance(elements, str):
            return [elements] if elements else []
        out: list[str] = []
        for e in elements:
            if e:
                out.append(str(e))
        return out

    @staticmethod
    def _contingency_variant_id(elements: list[str]) -> str:
        """Build a deterministic variant ID for a (possibly multi-element)
        contingency.  Order-sensitive on purpose so an N-2 with
        ``[A, B]`` and ``[B, A]`` share the same variant cache (we sort).
        """
        if not elements:
            return "contingency_state_none"
        safe = sorted(
            e.replace(" ", "_").replace("-", "_").replace("/", "_")
            for e in elements
        )
        joined = "__".join(safe)
        # Variant IDs end up in pypowsybl logs / error messages so we keep
        # them readable for short contingencies and fall back to a hash
        # only for very long lists (rare, but possible for N-K studies).
        if len(joined) > 120:
            import hashlib
            digest = hashlib.sha1("\x00".join(safe).encode("utf-8")).hexdigest()[:16]
            return f"contingency_state_{len(safe)}elts_{digest}"
        return f"contingency_state_{joined}"

    def _get_contingency_variant(self, elements):
        """Return the variant ID for the contingency state, creating and
        simulating it if necessary.

        ``elements`` may be a single string (legacy) or an iterable of
        element IDs.  Empty / None returns the N variant.

        Always clones from the N state variant (not the current working
        variant) to avoid inheriting modifications from prior action
        simulations.
        """
        norm = self._normalize_contingency_elements(elements)
        if not norm:
            return self._get_n_variant()

        n = self._get_base_network()
        variant_id = self._contingency_variant_id(norm)

        if variant_id not in n.get_variant_ids():
            original_variant = n.get_working_variant_id()
            # Clone from the clean N state — not the working variant, which
            # may have been left on a simulation variant with modified topology.
            n_variant_id = self._get_n_variant()
            n.clone_variant(n_variant_id, variant_id)
            try:
                n.set_working_variant(variant_id)
                for elt in norm:
                    self._apply_contingency_element(n, elt)
                params = create_olf_rte_parameter()
                self._keep_lf_status(variant_id, self._run_ac_with_fallback(n, params))
            finally:
                n.set_working_variant(original_variant)
        self._touch_contingency_variant(n, variant_id)
        return variant_id

    def _touch_contingency_variant(self, n, variant_id: str) -> None:
        """Mark ``variant_id`` most-recently-used and evict beyond the cap.

        Keeps the shared Network's variant set bounded to N + the last
        ``MAX_CONTINGENCY_VARIANTS`` contingency variants (D3, 2026-07).
        Eviction removes the pypowsybl variant AND its `_lf_status_by_variant`
        entry; a later request for an evicted contingency transparently
        re-clones and re-runs its load flow. The single-slot
        post-contingency obs cache (`_cached_obs_n1*`) is left untouched —
        the observation lives on the grid2op env's own variant and stays
        valid for its element list regardless of our variant's lifetime.

        Only variants created by `_get_contingency_variant` are managed
        here — never the N baseline, never the env/action variants owned
        by the simulation pipeline, never the throwaway SLD-preview
        variants (they remove themselves).
        """
        lru = getattr(self, "_contingency_variant_lru", None)
        if lru is None:
            return
        if variant_id in lru:
            lru.remove(variant_id)
        lru.append(variant_id)

        while len(lru) > MAX_CONTINGENCY_VARIANTS:
            evicted = None
            current = None
            try:
                current = n.get_working_variant_id()
            except Exception as e:
                logger.debug("variant LRU: cannot read working variant: %s", e)
            for candidate in lru:
                # Never evict the variant we're handing back, nor the one
                # the Network is currently positioned on.
                if candidate != variant_id and candidate != current:
                    evicted = candidate
                    break
            if evicted is None:
                break
            lru.remove(evicted)
            self._lf_status_by_variant.pop(evicted, None)
            try:
                n.remove_variant(evicted)
                logger.info("[variant-lru] evicted contingency variant %s "
                            "(cap %d)", evicted, MAX_CONTINGENCY_VARIANTS)
            except Exception as e:
                logger.warning("[variant-lru] remove_variant(%s) failed: %s", evicted, e)

    # ------------------------------------------------------------------
    # Variant-state guard for analyze/simulate entry points
    # ------------------------------------------------------------------

    def _ensure_n_state_ready(self) -> None:
        """Guarantee the shared pypowsybl Network is positioned on the N
        variant with no background work still touching it.

        Called at the entry of `run_analysis` and `run_analysis_step1`,
        which start from a fresh N state before computing the
        contingency. `simulate_manual_action` and `compute_superposition`
        use `_ensure_n1_state_ready(disconnected_element)` instead —
        they operate on top of an already-known contingency and the
        natural entry state is N-1.

        Steps:

        1. `_drain_pending_base_nad_prefetch()` — joins the NAD worker if
           still alive. After this, no other thread is mutating the Network.
        2. Resolve the N variant (creating it if this is the first call
           post-config) and set it as the working variant on the shared
           Network. Subsequent `env.get_obs()` / pypowsybl reads see the
           N state without races.

        Safe to call multiple times (idempotent) and safe to call before
        `_base_network` is populated — in that case the guard is a no-op
        and the caller's later `_get_base_network()` will raise its own
        clear error.
        """
        self._drain_pending_base_nad_prefetch()
        # If /api/config was never called (e.g. a test that bypasses it,
        # or an HTTP call before the first study is loaded), `_base_network`
        # is None and there is nothing meaningful to guard. Let the caller
        # produce its own error when it actually needs the network.
        if self._base_network is None and getattr(config, 'ENV_PATH', None) is None:
            return
        try:
            n = self._get_base_network()
            n_variant = self._get_n_variant()
            n.set_working_variant(n_variant)
        except Exception as e:
            # Don't swallow the caller's error if the network really isn't
            # loadable — log and let downstream code raise with a clearer
            # message.
            logger.warning(f"[_ensure_n_state_ready] Could not position N variant: {e}")

    def _ensure_contingency_state_ready(self, disconnected_elements) -> None:
        """Guarantee the shared pypowsybl Network is positioned on the
        contingency variant for ``disconnected_elements`` with no
        background work still touching it.

        Called at the entry of `simulate_manual_action` and
        `compute_superposition`, whose natural entry state is the
        contingency state: they simulate actions ON TOP of a
        contingency that is already the subject of the current
        analysis session.

        Same drain-then-position pattern as `_ensure_n_state_ready`,
        just with `_get_contingency_variant(disconnected_elements)` as
        the target.  Creating the variant on a cold cache triggers an
        AC load flow (~2-5 s on large grids) — that's a one-off cost
        amortised across every subsequent action simulation against
        this contingency.
        """
        self._drain_pending_base_nad_prefetch()
        if self._base_network is None and getattr(config, 'ENV_PATH', None) is None:
            return
        norm = self._normalize_contingency_elements(disconnected_elements)
        if not norm:
            # Nothing to position on — simulation endpoints do pass a
            # contingency; an empty list here means the caller
            # skipped the analysis flow entirely. Drain-only, no
            # variant assertion.
            return
        try:
            n = self._get_base_network()
            variant = self._get_contingency_variant(norm)
            n.set_working_variant(variant)
        except Exception as e:
            logger.warning(f"[_ensure_contingency_state_ready] Could not position "
                           f"contingency variant for {norm!r}: {e}")

    def _study_env(self):
        """The SimulationEnvironment built with the study (``update_config``),
        when one built now would answer the same; else ``None``.

        Both sit on the shared network, with the default load-flow parameters
        and the monitoring factor. They differ when the library read the
        limits from a file beside the grid, or while the study's one is in DC:
        the time of an overflow graph on a grid that the cut of the overloads
        breaks apart.
        """
        cached = self._cached_env_context or {}
        env = cached.get("env")
        nm = getattr(env, "network_manager", None)
        if nm is None or nm.network is not self._get_base_network():
            return None
        if env._use_dc or env._dc_escalation_pending or nm._default_dc:
            return None
        if env._threshold != getattr(config, "MONITORING_FACTOR_THERMAL_LIMITS", 0.95):
            return None
        folder = Path(cached.get("path_chronic") or "")
        if any((folder / name).exists() for name in ("thermal_limits.json", "limits.json")):
            return None
        return env

    def _get_simulation_env(self):
        """Return a SimulationEnvironment instance: the study's own when it
        serves (:meth:`_study_env`), else one built once — a pass over the
        whole network and a load flow, 0.4 to 0.7 s on a national grid."""
        if self._simulation_env is not None:
            return self._simulation_env
        study_env = self._study_env()
        if study_env is not None:
            return study_env

        from expert_op4grid_recommender.pypowsybl_backend.simulation_env import SimulationEnvironment
        
        n = self._get_base_network()
        monitoring_factor = getattr(config, 'MONITORING_FACTOR_THERMAL_LIMITS', 0.95)
        
        # Initialize SimulationEnvironment with the pre-loaded network
        self._simulation_env = SimulationEnvironment(
            network=n,
            threshold_thermal_limit=monitoring_factor
        )
        return self._simulation_env

    def _get_monitoring_parameters(self, obs) -> tuple:
        """Get monitoring parameters (lines_we_care_about, branches_with_limits)."""
        # 1. The branches with a permanent limit. The observation judges the
        # others against a placeholder (9999 A): their loading means nothing.
        try:
            branches_with_limits = elements_with_permanent_limit(obs._network_manager.network)
        except Exception:
            logger.exception("Branches with a permanent limit not identified: every branch kept")
            branches_with_limits = set(obs.name_line)

        # 2. Prefer using lines_we_care_about from active analysis context (respects user selection in Suggestions Feed)
        if self._analysis_context and "lines_we_care_about" in self._analysis_context:
            care = self._analysis_context["lines_we_care_about"]
            lines_we_care_about = list(care) if care is not None else list(obs.name_line)
            return lines_we_care_about, branches_with_limits

        # 3. Fallback to global config or full line list
        if not getattr(config, 'IGNORE_LINES_MONITORING', True) and getattr(config, 'LINES_MONITORING_FILE', None):
            try:
                lines_we_care_about = list(load_interesting_lines(file_name=config.LINES_MONITORING_FILE))
            except Exception as e:
                logger.warning(f"Failed to load lines_we_care_about from file: {e}")
                lines_we_care_about = list(obs.name_line)
        else:
            lines_we_care_about = list(obs.name_line)

        return lines_we_care_about, branches_with_limits


recommender_service = RecommenderService()
