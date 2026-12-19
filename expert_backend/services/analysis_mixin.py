# Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
# This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
# If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
# you can obtain one at http://mozilla.org/MPL/2.0/.
# SPDX-License-Identifier: MPL-2.0
# This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

"""Analysis mixin for RecommenderService.

Thin orchestrator around the four focused modules under
``services/analysis/``:

 - ``pdf_watcher``        — overflow PDF discovery
 - ``action_enrichment``  — per-action load / curtailment / PST details
 - ``mw_start_scoring``   — MW-at-start per action type
 - ``analysis_runner``    — legacy AC→DC worker + PDF polling

The mixin keeps the three public entry points (``run_analysis_step1``,
``run_analysis_step2``, ``run_analysis``) and the ``_enrich_actions``
iterator; everything else has been extracted to pure helpers that take
their dependencies as arguments (observations, network_service,
pst_tap_info callable).
"""

from collections.abc import Iterator
import logging
import os
import time

from expert_op4grid_recommender import config
from expert_op4grid_recommender.main import (
    Backend,
    run_analysis,  # re-exported for legacy @patch('…analysis_mixin.run_analysis')
    run_analysis_step1,
    run_analysis_step2_graph,
    run_analysis_step2_discovery,
)

# Re-exported so legacy tests can still patch
# ``expert_backend.services.analysis_mixin.get_virtual_line_flow``
# after the helpers were moved to ``analysis/mw_start_scoring``.
from expert_op4grid_recommender.utils.superposition import get_virtual_line_flow  # noqa: F401

from expert_backend.services.analysis.action_enrichment import (
    compute_curtailment_details,
    compute_load_shedding_details,
    compute_redispatch_details,
    compute_lines_overloaded_after,
    compute_lines_overloaded_after_rho,
    compute_loading_evolution,
    compute_pst_details,
    derive_non_convergence,
    extract_action_topology,
    is_renewable_gen,
    monitored_line_names,
    name_switches_in,
    scale_rho_series,
)
from expert_backend.services.analysis.analysis_runner import (
    derive_analysis_message,
    run_with_pdf_polling,
)
from expert_backend.services.analysis.combined_pairs import (
    augment_combined_actions_with_target_max_rho,
    slim_combined_actions_for_payload,
)
from expert_backend.services.analysis.mw_start_scoring import (
    classify_action_type,
    get_action_mw_start,
    get_pst_tap_start,
    is_na_action_type,
)
from expert_backend.services.analysis.overflow_cut import (
    add_to_suggestions,
    as_suggestion,
    ensure_disconnections,
    overflow_cut_action_id,
    overflow_cut_lines,
)
from expert_backend.services.analysis.pdf_watcher import find_latest_pdf
from typing import TYPE_CHECKING, Any

from expert_backend.services.antenna_aggregates import (
    antenna_aggregate_descriptions,
    antenna_aggregate_setpoints,
    is_antenna_aggregate_params,
)
from expert_backend.services.sanitize import sanitize_for_json
from expert_backend.services.service_lock import (
    with_network_lock,
    with_network_lock_stream,
)

logger = logging.getLogger(__name__)


def _upstream_step1_supports_prebuilt_obs() -> bool:
    """True when the installed ``expert_op4grid_recommender`` accepts the
    ``prebuilt_obs_simu_defaut`` kwarg on ``run_analysis_step1``.

    Older releases do not, so we keep working against them by skipping
    the kwarg when missing. Resolved lazily (and not cached) so a hot
    reload picks up an upgraded library without a restart.
    """
    try:
        import inspect
        return "prebuilt_obs_simu_defaut" in inspect.signature(run_analysis_step1).parameters
    except (TypeError, ValueError):
        return False


def _normalize_step1_outcome(outcome: Any) -> tuple[Any, Any]:
    """Normalise ``run_analysis_step1``'s return across recommender versions.

    Older ``expert_op4grid_recommender`` releases returned a
    ``(res_step1, context)`` 2-tuple where a non-``None`` ``res_step1`` meant
    "no actionable overload". Newer releases (the typed-pipeline refactor)
    return a **single** value instead: an ``AnalysisResult`` (the no-overload
    short-circuit) or an ``AnalysisContext`` (proceed to step 2). This
    normaliser accepts either shape and always returns the legacy
    ``(res_step1, context)`` pair so the rest of the wrapper is
    version-agnostic — the same tolerance pattern as
    ``_upstream_step1_supports_prebuilt_obs``.
    """
    # Legacy contract: an explicit (res_step1, context) tuple.
    if isinstance(outcome, tuple) and len(outcome) == 2:
        return outcome
    # Newer contract: a single AnalysisResult / AnalysisContext. Detect the
    # short-circuit result by type when the class is importable, else probe
    # structurally (a result exposes ``prioritized_actions`` and carries no
    # live observation, whereas a context always carries ``obs``).
    try:
        from expert_op4grid_recommender.main import AnalysisResult
        is_early_result = isinstance(outcome, AnalysisResult)
    except (ImportError, TypeError):
        is_early_result = (
            hasattr(outcome, "get")
            and "obs" not in outcome
            and outcome.get("prioritized_actions") is not None
        )
    if is_early_result:
        return outcome, None
    return None, outcome


if TYPE_CHECKING:
    from expert_backend.services._recommender_state import RecommenderState

    _Base = RecommenderState
else:
    _Base = object


class AnalysisMixin(_Base):
    """Mixin providing contingency analysis and action enrichment methods."""

    # ------------------------------------------------------------------
    # Dependency adapters — resolve the instance-level state that the
    # stateless helpers under ``services/analysis/`` need injected.
    # ------------------------------------------------------------------

    def _network_service(self):
        # Lazy import avoids circular dependency during module load.
        from expert_backend.services.network_service import network_service
        return network_service

    def _pst_tap_info_fn(self):
        """Return a callable pst_name → {'tap', 'low_tap', 'high_tap'} | None.

        Falls through to ``None`` when the simulation environment is
        not ready (tests bypassing ``update_config`` / setup errors).
        """
        try:
            env = self._get_simulation_env()
            nm = env.network_manager
        except Exception as e:
            logger.debug("Suppressed exception: %s", e)
            return None
        return nm.get_pst_tap_info

    def _obs_n1_from_context(self):
        """Return the N-1 observation captured by step1, or None."""
        if self._analysis_context and "obs_simu_defaut" in self._analysis_context:
            return self._analysis_context["obs_simu_defaut"]
        return None

    # ------------------------------------------------------------------
    # Per-action detail computations — instance wrappers so existing
    # tests that patch ``self._compute_*_details`` keep working.
    # ------------------------------------------------------------------

    def _compute_load_shedding_details(self, action_data, obs_n1=None):
        """Per-load shedding MW details (delegates to the stateless helper)."""
        return compute_load_shedding_details(
            action_data,
            obs_n1 if obs_n1 is not None else self._obs_n1_from_context(),
            self._network_service(),
        )

    def _compute_curtailment_details(self, action_data, obs_n1=None):
        """Per-generator curtailment MW details (delegates to the stateless helper)."""
        # Forward ``self._is_renewable_gen`` so tests that patch that
        # method on the instance keep working after the extraction.
        return compute_curtailment_details(
            action_data,
            obs_n1 if obs_n1 is not None else self._obs_n1_from_context(),
            self._network_service(),
            is_renewable_fn=lambda gen_name, obs: self._is_renewable_gen(gen_name, obs=obs),
        )

    def _compute_redispatch_details(self, action_data, obs_n1=None):
        """Per-generator redispatch MW details (delegates to the stateless helper)."""
        return compute_redispatch_details(
            action_data,
            obs_n1 if obs_n1 is not None else self._obs_n1_from_context(),
            self._network_service(),
        )

    def _compute_pst_details(self, action_data):
        """Per-PST tap details with current bounds and the N-state start tap
        (delegates to the stateless helper)."""
        return compute_pst_details(action_data, self._pst_tap_info_fn(), self._initial_pst_taps)

    def _is_renewable_gen(self, gen_name, obs=None) -> bool:
        """WIND / SOLAR generator check (delegates to the stateless helper)."""
        return is_renewable_gen(gen_name, obs, self._network_service())

    # ------------------------------------------------------------------
    # Action enrichment — iterates the discovery-engine output and
    # adds presentation-layer fields for the frontend.
    # ------------------------------------------------------------------

    def _enrich_actions(self, prioritized_actions_dict, lines_overloaded_names=None, action_scores=None):
        """Convert raw prioritized actions into an enriched, JSON-ready dict.

        Scales raw rho values by ``monitoring_factor``, backfills
        ``lines_overloaded_after`` when the discovery engine leaves it
        empty, extracts action topology, and attaches load
        shedding / curtailment / PST details when applicable.
        ``action_scores`` names the evacuation-antenna aggregates the
        library leaves without a description.
        """
        monitoring_factor = getattr(config, "MONITORING_FACTOR_THERMAL_LIMITS", 0.95)
        obs_n1 = self._obs_n1_from_context()
        monitored = monitored_line_names(obs_n1, self._get_monitoring_parameters)
        constraints = (self._analysis_context or {}).get("lines_overloaded_names_all") or lines_overloaded_names
        enriched_actions = {}
        for action_id, action_data in prioritized_actions_dict.items():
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
                    action_obj, action_id, self._dict_action
                )
                enriched["description_unitaire"] = name_switches_in(
                    enriched["description_unitaire"], enriched["action_topology"])

            load_shedding = self._compute_load_shedding_details(action_data)
            if load_shedding:
                enriched["load_shedding_details"] = load_shedding

            # Curtailment and redispatch are mutually exclusive families: both
            # encode ``set_gen_p`` but a ``redispatch_`` action targets a
            # dispatchable generator that curtailment would reject anyway. Skip
            # the curtailment pass for redispatch actions — it would otherwise
            # iterate the generator(s) and probe ``is_renewable_gen`` only to
            # return None.
            if action_id.startswith("redispatch_"):
                redispatch = self._compute_redispatch_details(action_data)
                if redispatch:
                    enriched["redispatch_details"] = redispatch
            else:
                curtailment = self._compute_curtailment_details(action_data)
                if curtailment:
                    enriched["curtailment_details"] = curtailment

            pst_details = self._compute_pst_details(action_data)
            if pst_details:
                enriched["pst_details"] = pst_details

            enriched_actions[action_id] = enriched
        return enriched_actions

    # ------------------------------------------------------------------
    # MW-at-start scoring — builds name→index lookups from the cached
    # obs_n1 once and delegates per-action math to mw_start_scoring.
    # ------------------------------------------------------------------

    def _compute_mw_start_for_scores(self, action_scores):
        """Add ``mw_start`` (and ``tap_start`` for PST) to each action-type entry."""
        if not action_scores:
            return action_scores
        obs_n1 = self._obs_n1_from_context()
        if obs_n1 is None:
            return action_scores

        line_idx = {name: i for i, name in enumerate(obs_n1.name_line)}
        load_idx = {name: i for i, name in enumerate(obs_n1.name_load)}
        gen_idx = {name: i for i, name in enumerate(obs_n1.name_gen)}

        pst_info_fn = self._pst_tap_info_fn()
        for action_type, type_data in action_scores.items():
            scores = type_data.get("scores", {})
            if not scores:
                continue
            is_pst = classify_action_type(action_type) == "pst"
            mw_start: dict = {}
            tap_start: dict | None = {} if is_pst else None
            params = type_data.get("params") or {}

            for action_id in scores:
                if is_na_action_type(action_type):
                    mw_start[action_id] = None
                    continue
                action_entry = self._dict_action.get(action_id) if self._dict_action else None
                if action_entry is None and is_antenna_aggregate_params(params.get(action_id)):
                    # Antenna aggregate: its generators are in the params, not in its id.
                    action_entry = {"content": {"set_gen_p": antenna_aggregate_setpoints(params[action_id])}}
                mw_start[action_id] = get_action_mw_start(
                    action_id, action_type, obs_n1, line_idx, load_idx, gen_idx, action_entry,
                    # Look up the module-level symbol at call time so tests
                    # patching ``analysis_mixin.get_virtual_line_flow`` take effect.
                    virtual_line_flow_fn=get_virtual_line_flow,
                )
                if is_pst:
                    tap_start[action_id] = get_pst_tap_start(
                        action_entry, self._initial_pst_taps, pst_info_fn
                    )

            type_data["mw_start"] = sanitize_for_json(mw_start)
            if tap_start is not None:
                type_data["tap_start"] = sanitize_for_json(tap_start)
        return action_scores

    def _get_pst_tap_start(self, action_id):
        """Public-style wrapper kept for tests that patch this method directly."""
        action_entry = self._dict_action.get(action_id) if self._dict_action else None
        return get_pst_tap_start(action_entry, self._initial_pst_taps, self._pst_tap_info_fn())

    def _get_action_mw_start(self, action_id, action_type, obs_n1, line_idx_map, load_idx_map, gen_idx_map):
        """Public-style wrapper kept for tests that patch this method directly."""
        action_entry = self._dict_action.get(action_id) if self._dict_action else None
        return get_action_mw_start(
            action_id, action_type, obs_n1, line_idx_map, load_idx_map, gen_idx_map, action_entry,
            virtual_line_flow_fn=get_virtual_line_flow,
        )

    def _mw_start_open_coupling(self, set_bus, obs_n1, line_idx_map, load_idx_map):
        """Legacy wrapper — tests call this directly against a service instance."""
        from expert_backend.services.analysis.mw_start_scoring import mw_start_open_coupling
        return mw_start_open_coupling(
            set_bus, obs_n1, line_idx_map, load_idx_map,
            virtual_line_flow_fn=get_virtual_line_flow,
        )

    def _mw_start_load_shedding(self, action_id, action_entry, obs_n1, load_idx_map):
        """Legacy wrapper — tests call this directly against a service instance."""
        from expert_backend.services.analysis.mw_start_scoring import mw_start_load_shedding
        return mw_start_load_shedding(action_id, action_entry, obs_n1, load_idx_map)

    def _mw_start_curtailment(self, action_id, action_entry, obs_n1, gen_idx_map):
        """Legacy wrapper — tests call this directly against a service instance."""
        from expert_backend.services.analysis.mw_start_scoring import mw_start_curtailment
        return mw_start_curtailment(action_id, action_entry, obs_n1, gen_idx_map)

    # ------------------------------------------------------------------
    # PDF helpers
    # ------------------------------------------------------------------

    def _get_latest_pdf_path(self, analysis_start_time=None):
        """Find the newest overflow PDF (delegates to ``pdf_watcher``)."""
        return find_latest_pdf(config.SAVE_FOLDER_VISUALIZATION, analysis_start_time)

    # ------------------------------------------------------------------
    # Public entry points — two-step + legacy single-step.
    # ------------------------------------------------------------------

    @with_network_lock
    def run_analysis_step1(self, disconnected_elements) -> dict:
        """Step 1 — contingency simulation + overload detection.

        ``disconnected_elements`` may be a single string (legacy) or a
        list of element IDs to disconnect simultaneously, enabling
        N-K (multi-element) contingency studies.
        """
        norm = self._normalize_contingency_elements(disconnected_elements)
        # Variant guard: drain the NAD prefetch + pin to N before grid2op
        # starts switching variants on the shared Network.
        # See docs/performance/history/grid2op-shared-network.md.
        self._ensure_n_state_ready()
        _t0 = time.time()
        # Re-use the post-contingency observation pre-warmed by
        # ``get_contingency_diagram`` if the cache key still matches the
        # contingency we are about to analyse. Saves a redundant AC load
        # flow (the heaviest step in the pipeline) on every analysis run.
        # Cache miss / mismatch falls back to the upstream
        # ``simulate_contingency_pypowsybl`` path inside ``run_analysis_step1``.
        # SAFETY GATE: the diagram path applies the contingency only —
        # NOT any maintenance reconnections. With the default
        # ``DO_RECO_MAINTENANCE=False`` the analysis path also skips
        # those reconnections (empty action), so the two states are
        # equivalent and the cache is safe to reuse. When the operator
        # opts into maintenance reconnections, fall back to the full
        # path so the analysis state matches the upstream contract.
        prebuilt_obs = None
        cont_variant = self._contingency_variant_id(list(norm))
        cache_safe = not getattr(config, "DO_RECO_MAINTENANCE", False)
        if (
            cache_safe
            and getattr(self, "_cached_obs_n1", None) is not None
            and getattr(self, "_cached_obs_n1_id", None) == cont_variant
            and getattr(self, "_cached_obs_n1_elements", None) == tuple(norm)
        ):
            prebuilt_obs = self._cached_obs_n1
            logger.info(
                "[Step 1] Re-using cached post-contingency obs for %s "
                "(skips contingency load-flow)", list(norm),
            )
        else:
            # One-line diagnostic so the operator can tell why the cache
            # wasn't reused. ``cache_safe`` is the maintenance-reconnect
            # gate; the rest report whether the prewarm key matches the
            # current contingency.
            cached_id = getattr(self, "_cached_obs_n1_id", None)
            cached_elements = getattr(self, "_cached_obs_n1_elements", None)
            logger.info(
                "[Step 1] post-contingency obs cache miss for %s "
                "(cache_safe=%s, have_obs=%s, expected_variant=%r, cached_variant=%r, "
                "cached_elements=%r)",
                list(norm), cache_safe,
                getattr(self, "_cached_obs_n1", None) is not None,
                cont_variant, cached_id, cached_elements,
            )
        try:
            step1_kwargs = {
                "analysis_date": config.DATE,
                "current_timestep": config.TIMESTEP,
                "current_lines_defaut": list(norm),
                "backend": Backend.PYPOWSYBL,
                "fast_mode": getattr(config, "PYPOWSYBL_FAST_MODE", True),
                "dict_action": self._dict_action,
                "prebuilt_env_context": self._cached_env_context,
            }
            # ``prebuilt_obs_simu_defaut`` is only on recent upstream
            # releases; gracefully fall back to the full path when the
            # installed library does not accept the kwarg. Saves the
            # operator from a synced-pull requirement.
            if prebuilt_obs is not None and _upstream_step1_supports_prebuilt_obs():
                step1_kwargs["prebuilt_obs_simu_defaut"] = prebuilt_obs
            elif prebuilt_obs is not None:
                logger.info(
                    "[Step 1] Cached obs available but the installed "
                    "expert_op4grid_recommender lacks ``prebuilt_obs_simu_defaut`` "
                    "support — falling back to the full contingency simulation."
                )
            res_step1, context = _normalize_step1_outcome(
                run_analysis_step1(**step1_kwargs)
            )
            self._last_disconnected_elements = list(norm)
            # Stash the wall-clock so step 2 can forward it to the result
            # event — the React UI shows the full breakdown including
            # this contingency-simulation slice.
            step1_time = time.time() - _t0
            self._last_step1_time = step1_time

            if res_step1 is not None:
                self._analysis_context = None
                return {
                    "lines_overloaded": res_step1.get("lines_overloaded_names", []),
                    "message": "No overloads detected or grid broken apart.",
                    "can_proceed": False,
                    "step1_time": step1_time,
                }

            self._analysis_context = context
            return {
                "lines_overloaded": context["lines_overloaded_names"],
                "message": f"Detected {len(context['lines_overloaded_names'])} overloads.",
                "can_proceed": True,
                "step1_time": step1_time,
            }
        except Exception:
            self._analysis_context = None
            raise

    # ------------------------------------------------------------------
    # Step-2 overflow-graph cache helpers — consumed by the (single,
    # model-aware) ``run_analysis_step2`` below. Kept as separate
    # methods so their unit tests can exercise the signature +
    # reuse-decision logic in isolation.
    # ------------------------------------------------------------------

    def _step2_graph_signature(
        self,
        selected_overloads,
        all_overloads,
        monitor_deselected,
        additional_lines_to_cut,
    ) -> tuple:
        """Input signature gating the Step-2 overflow-graph cache.

        When the operator re-runs the analysis against the same
        contingency + the same Step-2 inputs (selected overloads,
        monitor toggle, additional-lines picker), the OverFlowGraph and
        the HTML viewer it produces are byte-for-byte identical — only
        the recommender model (consumed by action discovery) may have
        changed. A matching signature lets ``run_analysis_step2`` skip
        ``_narrow_context_to_selected_overloads`` +
        ``run_analysis_step2_graph`` + the PDF mtime poll, so swapping
        only the model is near-instant.
        """
        return (
            tuple(self._last_disconnected_elements or []),
            tuple(sorted(selected_overloads or [])),
            tuple(sorted(all_overloads or [])),
            bool(monitor_deselected),
            tuple(sorted(additional_lines_to_cut or [])),
        )

    def _can_reuse_step2_graph(self, signature: tuple) -> bool:
        """True when the cached overflow graph still matches ``signature``.

        Requires the previous run to have stored the same signature,
        kept its enriched ``_last_step2_context``, and left the produced
        hierarchical HTML on disk.
        """
        cached_pdf = self._overflow_layout_cache.get("hierarchical")
        return (
            getattr(self, "_last_step2_signature", None) == signature
            and self._last_step2_context is not None
            and cached_pdf is not None
            and os.path.exists(cached_pdf)
        )

    def run_analysis_step2(
        self,
        selected_overloads: list[str],
        all_overloads: list[str] | None = None,
        monitor_deselected: bool = False,
        additional_lines_to_cut: list[str] | None = None,
    ) -> Iterator[Any]:
        """Step 2 — overflow graph + model-aware action discovery,
        streaming ``pdf`` then ``result`` NDJSON events.

        The recommender is built from the registry
        (``expert_backend.recommenders``) using the active model set by
        ``ModelSelectionMixin``. ``run_analysis_step2_graph`` runs when
        the chosen model REQUIRES the overflow graph
        (``requires_overflow_graph=True``), OR when the operator
        explicitly opted into computing it via
        ``compute_overflow_graph=True``. A model that declares it
        requires the graph cannot be skipped — the toggle is enforced
        server-side so that direct API calls cannot bypass the
        requirement either (mirrors the UI lock on the Settings →
        Recommender checkbox).

        ``additional_lines_to_cut`` is the operator-supplied set of extra
        line names (ExpertAgent's `additionalLinesToCut`/`ltc` semantic).
        They are routed to ``context["extra_lines_to_cut_ids"]`` (line
        indices) which the upstream library reads and forwards to
        ``OverFlowGraph(extra_lines_to_cut=…)`` so the simulation cuts
        them like overloads but the viewer keeps them out of the
        ``Overloads`` / ``Low margin lines`` layers (they show up
        under the dedicated ``Extra lines to prevent flow increase``
        layer instead).  Names also stay in ``lines_we_care_about`` so
        monitoring is not silently lost.

        No ``_ensure_*_state_ready`` guard here: step2 inherits the
        ``_analysis_context`` positioned by step1 (observations,
        monitored lines, …).  The NAD prefetch worker was already drained
        by step1 earlier in the same session.
        """
        # Lazy import: the registry package pulls in the concrete model
        # classes from ``expert_op4grid_recommender``, which mock-only
        # test environments don't ship. Importing here (not at module
        # top) keeps ``analysis_mixin`` importable everywhere and also
        # guarantees the built-in models are registered by the package
        # ``__init__`` before the lookup.
        from expert_backend.recommenders.registry import build_recommender

        if not self._analysis_context:
            raise ValueError("Analysis context not found. Run step 1 first.")

        try:
            recommender = build_recommender(self.get_active_model_name())
        except KeyError as exc:
            yield {"type": "error", "message": str(exc)}
            return

        # OR (not AND): a model that declares `requires_overflow_graph=True`
        # always runs the graph step, even if the client somehow sent
        # `compute_overflow_graph=False`. The operator opt-in flag only
        # affects models that don't intrinsically need the graph.
        needs_graph = (
            recommender.requires_overflow_graph
            or self.get_compute_overflow_graph()
        )

        # Overflow-graph fast path: the graph is model-INDEPENDENT — only
        # action discovery below consumes the recommender. So a re-run with
        # the same contingency + Step-2 inputs (selected overloads, monitor
        # toggle, additional-lines picker) but a different model reuses the
        # cached graph and skips `_narrow_context_to_selected_overloads` +
        # `run_analysis_step2_graph` + the PDF mtime poll entirely — see
        # `_step2_graph_signature` / `_can_reuse_step2_graph`.
        step2_signature = self._step2_graph_signature(
            selected_overloads, all_overloads, monitor_deselected, additional_lines_to_cut,
        )
        reuse_graph = needs_graph and self._can_reuse_step2_graph(step2_signature)

        # Per-stage timings (seconds), forwarded to the result event so
        # the frontend can display a per-stage breakdown next to
        # "Suggestions produced by …". ``overflow_graph_time`` covers
        # the full graph-building phase (narrow + library call + PDF
        # poll) and is ``None`` when the model does not consume the
        # overflow graph (no time was spent there); cached re-runs
        # report 0.0 so a model swap is distinguishable from a fresh
        # run. ``enrichment_time`` is the Co-Study4Grid post-process
        # that decorates the recommender output; ``step1_time`` is
        # carried from the previous step1 call via service state.
        overflow_graph_time: float | None = None
        action_prediction_time: float = 0.0
        assessment_time: float = 0.0
        enrichment_time: float = 0.0
        step1_time: float | None = getattr(self, "_last_step1_time", None)

        try:
            if reuse_graph:
                logger.info(
                    "[Step 2] model=%s reusing cached overflow graph (signature unchanged)",
                    recommender.name,
                )
                context = self._last_step2_context
                produced_pdf = self._overflow_layout_cache.get("hierarchical")
                overflow_graph_time = 0.0
                yield {"type": "pdf", "pdf_path": produced_pdf, "cached": True,
                       "overflow_graph_time": overflow_graph_time}
            else:
                # Time the entire graph-building phase: narrow + library
                # call + PDF poll. That matches what the operator perceives
                # as "the overflow graph appearing on screen".
                _graph_phase_t0 = time.time()
                context = self._narrow_context_to_selected_overloads(
                    self._analysis_context,
                    selected_overloads,
                    all_overloads,
                    monitor_deselected,
                    additional_lines_to_cut=additional_lines_to_cut,
                )
                analysis_start_time = time.time()
                # Fresh Step-2: drop the overflow file of a previous
                # contingency resolution. The library produces the
                # hierarchical layout (graphviz `dot`); the Geo view is drawn
                # by the frontend over the N-1 NAD (GET /api/overflow-graph).
                self._overflow_layout_cache = {}
                if needs_graph:
                    # Part 1: graph generation + HTML
                    context = run_analysis_step2_graph(context)
                    produced_pdf = self._get_latest_pdf_path(analysis_start_time)
                    overflow_graph_time = time.time() - _graph_phase_t0
                    if produced_pdf:
                        self._overflow_layout_cache["hierarchical"] = produced_pdf
                    self._last_step2_context = context
                    self._last_step2_signature = step2_signature
                    yield {"type": "pdf", "pdf_path": produced_pdf,
                           "overflow_graph_time": overflow_graph_time}
                else:
                    # Model does not consume the overflow graph: emit an empty
                    # `pdf` event so the frontend knows it should not wait for
                    # an overflow HTML to appear. No graph is cached, so clear
                    # the signature too — a later graph-requiring run must
                    # never false-hit on it.
                    self._last_step2_context = None
                    self._last_step2_signature = None
                    yield {"type": "pdf", "pdf_path": None}

            # Part 2: action discovery, dispatched through the active
            # recommender at the library boundary, then the
            # Co-Study4Grid enrichment post-process (see the
            # helpers below for the details).
            results, action_prediction_time, assessment_time = (
                self._run_step2_discovery(context, recommender)
            )
            self._last_result = self._with_earlier_simulations(results)

            enriched_actions, action_scores, enrichment_time = (
                self._enrich_step2_results(results, context)
            )
            # ... and among the suggestions.
            # The state the graph sketches, as a card among the suggestions:
            # one more load flow, counted with the enrichment.
            if needs_graph:
                _t_cut = time.time()
                add_to_suggestions(enriched_actions, *self._simulate_overflow_cut(context, enriched_actions))
                enrichment_time += time.time() - _t_cut

            logger.info(
                "[Step 2] model=%s yielding result event with %d enriched actions "
                "(step1=%.2fs, overflow_graph=%.2fs, prediction=%.2fs, "
                "assessment=%.2fs, enrichment=%.2fs)",
                recommender.name, len(enriched_actions),
                step1_time if step1_time is not None else -1.0,
                overflow_graph_time if overflow_graph_time is not None else -1.0,
                action_prediction_time, assessment_time, enrichment_time,
            )
            lines_we_care_about = context.get("lines_we_care_about")
            yield sanitize_for_json({
                "type": "result",
                "actions": enriched_actions,
                "action_scores": action_scores,
                "lines_overloaded": results["lines_overloaded_names"],
                "pre_existing_overloads": results.get("pre_existing_overloads", []),
                "combined_actions": results.get("combined_actions", {}),
                # Present only for the islanded-pocket (antenna) case: describes
                # the disconnected radial zone + its net direction so the UI can
                # flag that recommendations are injection-only. None otherwise.
                "antenna_meta": results.get("antenna_meta"),
                # Structural antennas detected off the constrained path
                # (evacuation / consumption), as plain JSON dicts — [] when
                # none or when the detection is disabled.
                "structural_antennas": results.get("structural_antennas") or [],
                "lines_we_care_about": list(lines_we_care_about) if lines_we_care_about is not None else None,
                "active_model": recommender.name,
                "compute_overflow_graph": needs_graph,
                "message": "Analysis completed",
                "dc_fallback": False,
                "step1_time": step1_time,
                "overflow_graph_time": overflow_graph_time,
                "action_prediction_time": action_prediction_time,
                "assessment_time": assessment_time,
                "enrichment_time": enrichment_time,
                # How the per-action reassessment was parallelised — lets the
                # client confirm serial vs parallel and on how many effective
                # cores ({"parallel": bool, "workers": int, "cores_available":
                # int, "n_actions": int}). None on older recommender releases.
                "reassessment_parallelism": results.get("reassessment_parallelism"),
            })
        except Exception as e:
            logger.exception("Backend Error in Analysis Resolution")
            yield {"type": "error", "message": f"Backend Error in Analysis Resolution: {str(e)}"}

    def _simulate_overflow_cut(self, context: dict, suggested: dict | None = None) -> tuple:
        """Simulate the disconnection of the lines the overflow graph cut
        (``analysis/overflow_cut.py``); ``(id, card)``, or ``(None, None)``.

        A manual action — the step-1 observations, the operator's overloads
        — registered in ``_last_result`` for the variant diagrams. Already
        ``suggested`` by the recommender, it is not simulated again: ``(id,
        None)``. Its combined id leaves the action dictionary again: the next
        discovery reads that dictionary, and must not take the cut for a
        candidate. A failure leaves the analysis without the card.
        """
        lines = overflow_cut_lines(context)
        action_id = overflow_cut_action_id(lines)
        if action_id is None:
            return None, None
        if suggested and action_id in suggested:
            return action_id, None
        already_known = self._dict_action is not None and action_id in self._dict_action
        try:
            ensure_disconnections(self._dict_action, lines, self._build_action_entry_from_topology)
            simulated = self.simulate_manual_action(
                action_id,
                self._last_disconnected_elements,
                lines_overloaded=list(context.get("lines_overloaded_names") or []),
            )
        except Exception:
            logger.exception("[Step 2] overflow analysis card %s could not be simulated", action_id)
            return None, None
        finally:
            if not already_known and "+" in action_id and self._dict_action is not None:
                self._dict_action.pop(action_id, None)
        return action_id, as_suggestion(simulated)

    def _run_step2_discovery(self, context: dict, recommender) -> tuple:
        """Dispatch action discovery through the active recommender.

        Goes through the upstream ``run_analysis_step2_discovery``
        wrapper (resolved as a module global at call time) so the test
        seam at
        ``@patch('expert_backend.services.analysis_mixin.run_analysis_step2_discovery')``
        keeps working. ``expert_op4grid_recommender >= 0.2.2.post1``
        surfaces per-stage timings (``prediction_time`` =
        ``recommender.recommend()``, ``assessment_time`` = re-simulation
        of the prioritized actions) in the returned dict; older releases
        get a fallback that surfaces the total as the prediction time.

        Returns ``(results, action_prediction_time, assessment_time)``.
        """
        params = {"n_prioritized_actions": config.N_PRIORITIZED_ACTIONS}
        _t_disc = time.time()
        results = run_analysis_step2_discovery(
            context, recommender=recommender, params=params,
        )
        total_disc_time = time.time() - _t_disc

        prediction_t = results.pop("prediction_time", None)
        assessment_t = results.pop("assessment_time", None)
        if prediction_t is not None and assessment_t is not None:
            return results, float(prediction_t), float(assessment_t)
        # Older upstream — surface the total as "prediction" and leave
        # "assessment" at 0 rather than fabricating a split.
        return results, total_disc_time, 0.0

    def _with_earlier_simulations(self, results: dict) -> dict:
        """The discovery ``results`` as ``_last_result``, plus the actions
        already simulated on the same contingency that they lack.

        The variant diagrams (NAD, SLD) read an action's observation from
        ``_last_result``, and the operator keeps the actions simulated
        before an analysis — a first guess, a suggestion starred in an
        earlier run. Replacing it outright left their SLD failing with
        "not found in last analysis result". Every entry records the
        contingency it was simulated on (``simulate_manual_action``, and
        here for the analysis' own), so the actions of another contingency
        still go; on a shared id the fresh result wins. The result event is
        built from ``results`` itself: nothing kept is suggested again.
        """
        contingency = list(self._last_disconnected_elements or [])
        fresh = results.get("prioritized_actions") or {}
        for entry in fresh.values():
            entry["contingency"] = contingency
        earlier = (self._last_result or {}).get("prioritized_actions") or {}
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

    def _enrich_step2_results(self, results: dict, context: dict) -> tuple:
        """Co-Study4Grid post-processing of the discovery output.

        Per-action detail enrichment, the combined-pair
        ``target_max_rho`` augmentation (scoped to the user-selected
        overloads so the operator sees the pair's effect on the
        contingency they're resolving even when linearisation noise puts
        the global max on an off-target line — a no-op for models that
        don't populate ``combined_actions``), the payload slimming that
        drops per-branch full-grid arrays the frontend never reads
        BEFORE they hit sanitize_for_json / the wire, and the MW-start
        score decoration.

        Returns ``(enriched_actions, action_scores, enrichment_time)``.
        """
        _t_enrich = time.time()
        enriched_actions = self._enrich_actions(
            results["prioritized_actions"],
            lines_overloaded_names=results.get("lines_overloaded_names"),
            action_scores=results.get("action_scores"),
        )
        # Never leak combined-action ids into the main actions feed —
        # those are estimations that live in `combined_actions`.
        enriched_actions = {aid: data for aid, data in enriched_actions.items() if "+" not in aid}
        _t_enrich_actions_done = time.time()

        self._augment_combined_actions_with_target_max_rho(results, context)
        slim_combined_actions_for_payload(results.get("combined_actions"))
        _t_augment_done = time.time()

        action_scores = self._compute_mw_start_for_scores(results.get("action_scores", {}))
        enrichment_time = time.time() - _t_enrich

        # Sub-phase split so a slow enrichment phase can be attributed to
        # the right contributor (per-action detail enrichment vs the
        # combined-pair target-max-rho pass vs the score MW-start pass).
        logger.info(
            "[Step 2] Enrichment breakdown: enrich_actions=%.3fs, "
            "augment_pairs=%.3fs, mw_start_scores=%.3fs (total=%.3fs)",
            _t_enrich_actions_done - _t_enrich,
            _t_augment_done - _t_enrich_actions_done,
            time.time() - _t_augment_done,
            enrichment_time,
        )
        return enriched_actions, action_scores, enrichment_time

    def _augment_combined_actions_with_target_max_rho(self, results: dict, context: dict) -> None:
        """Instance wrapper — delegates to the stateless helper in
        ``services/analysis/combined_pairs``. Kept as a method so tests
        that call ``svc._augment_combined_actions_with_target_max_rho``
        (and the step-2 generator) stay unchanged."""
        augment_combined_actions_with_target_max_rho(results, context)

    @staticmethod
    def _narrow_context_to_selected_overloads(
        context: dict,
        selected: list[str],
        all_overloads: list[str] | None,
        monitor_deselected: bool,
        additional_lines_to_cut: list[str] | None = None,
    ) -> dict:
        """Filter ``context`` in place to the operator-selected overload subset.

        Mutates and returns ``context`` — kept as a separate method so
        the step2 orchestrator stays readable.

        ``additional_lines_to_cut`` are operator-supplied lines that
        should be cut in the overflow-graph analysis like overloads but
        NOT classified as overloads in the viewer (ExpertAgent's
        ``additionalLinesToCut`` semantic). Names are mapped to
        ``obs_simu_defaut.name_line`` indices and exposed to the
        upstream library through ``context["extra_lines_to_cut_ids"]``
        — see ``Expert_op4grid_recommender`` ≥ 0.2.2 +
        ``ExpertOp4Grid``'s ``OverFlowGraph(extra_lines_to_cut=…)``
        which stamp ``is_extra_cut=True`` on those edges and skip
        them in ``is_overload`` / ``is_monitored``.
        Names are also kept in ``lines_we_care_about`` so monitoring
        stays aligned with the operator's selection.
        """
        all_names = context["lines_overloaded_names"]
        # Every N-1 overload, the deselected too: the action cards' constraints.
        context.setdefault("lines_overloaded_names_all", list(all_names))
        selected_indices = [i for i, name in enumerate(all_names) if name in selected]

        original_ids = context["lines_overloaded_ids"]
        new_ids = [original_ids[i] for i in selected_indices]
        context["lines_overloaded_ids"] = new_ids

        original_kept_raw = context.get("lines_overloaded_ids_kept")
        if original_kept_raw is None:
            # Antenna (islanded-pocket) mode: the island guard kept no
            # overloads for the standard overflow graph, so upstream
            # leaves ``lines_overloaded_ids_kept`` as None and drives a
            # synthetic downstream graph instead (``antenna_mode=True``;
            # ``run_analysis_step2_graph`` dispatches to the antenna path
            # before ever reading this key). Preserve None — narrowing the
            # operator's selection must not fabricate a kept-list.
            context["lines_overloaded_ids_kept"] = None
        else:
            original_kept = set(original_kept_raw)
            context["lines_overloaded_ids_kept"] = [idx for idx in new_ids if idx in original_kept]
        context["lines_overloaded_names"] = [all_names[i] for i in selected_indices]

        if not monitor_deselected and all_overloads:
            deselected = set(all_overloads) - set(selected)
            if deselected and context.get("lines_we_care_about") is not None:
                care = context["lines_we_care_about"]
                before = len(care)
                if isinstance(care, set):
                    context["lines_we_care_about"] = care - deselected
                elif isinstance(care, (list, tuple)):
                    context["lines_we_care_about"] = [n for n in care if n not in deselected]
                else:
                    context["lines_we_care_about"] = set(care) - deselected
                after = len(context["lines_we_care_about"])
                logger.info(
                    "[Step2] Excluded %d deselected overloads from monitoring: %s",
                    before - after, deselected,
                )
                logger.info("[Step2] lines_we_care_about: %d -> %d", before, after)
        else:
            logger.info(
                "[Step2] monitor_deselected=%s, all_overloads=%s -> NOT filtering lines_we_care_about",
                monitor_deselected, all_overloads,
            )

        # Always set the upstream extras channel — empty list when the
        # operator picked nothing — so the library reads a stable key.
        context["extra_lines_to_cut_ids"] = []

        if additional_lines_to_cut:
            obs_start = context.get("obs_simu_defaut")
            try:
                name_line = list(obs_start.name_line) if obs_start is not None else []
            except Exception as e:
                logger.warning("[Step2] additional_lines_to_cut: cannot read name_line (%s)", e)
                name_line = []
            name_to_idx = {name: i for i, name in enumerate(name_line)}

            existing_overloaded_ids = set(context["lines_overloaded_ids"])
            extra_ids: list[int] = []
            extra_names: list[str] = []
            unknown: list[str] = []
            seen_extra: set[int] = set()
            for name in additional_lines_to_cut:
                idx = name_to_idx.get(name)
                if idx is None:
                    unknown.append(name)
                    continue
                # If the operator picks something that is already a
                # selected overload, skip it — the line is already a
                # primary resolution target with full overload styling.
                if idx in existing_overloaded_ids or idx in seen_extra:
                    continue
                extra_ids.append(idx)
                extra_names.append(name)
                seen_extra.add(idx)

            if unknown:
                logger.warning(
                    "[Step2] additional_lines_to_cut: %d unknown line names skipped: %s",
                    len(unknown), unknown,
                )

            if extra_ids:
                context["extra_lines_to_cut_ids"] = extra_ids
                # Keep extras inside the monitoring scope; the deselect
                # filter above may have evicted them otherwise.
                care = context.get("lines_we_care_about")
                if care is not None:
                    if isinstance(care, set):
                        context["lines_we_care_about"] = care | set(extra_names)
                    elif isinstance(care, (list, tuple)):
                        merged = list(care)
                        for name in extra_names:
                            if name not in merged:
                                merged.append(name)
                        context["lines_we_care_about"] = merged
                    else:
                        context["lines_we_care_about"] = set(care) | set(extra_names)
                logger.info(
                    "[Step2] extra_lines_to_cut_ids: %d line(s) routed to upstream "
                    "(not classified as overloads): %s",
                    len(extra_names), extra_names,
                )

        return context

    @with_network_lock_stream
    def run_analysis(self, disconnected_elements) -> Iterator[Any]:
        """Legacy single-step analysis — streams ``pdf`` then ``result`` NDJSON events.

        Accepts a single element ID (legacy) or a list of element IDs
        for N-K contingencies.
        """
        norm = self._normalize_contingency_elements(disconnected_elements)
        # Variant guard — grid2op will switch variants on the shared
        # Network as soon as the worker kicks in.
        self._ensure_n_state_ready()

        save_folder = config.SAVE_FOLDER_VISUALIZATION

        final_payload: dict | None = None
        # Pass module-level ``run_analysis`` so tests patching
        # ``expert_backend.services.analysis_mixin.run_analysis`` remain
        # effective after the extraction.
        for event in run_with_pdf_polling(
            list(norm), save_folder, runner_fn=run_analysis
        ):
            if event.get("_final"):
                final_payload = event
                break
            yield event

        assert final_payload is not None, "analysis_runner did not yield a final payload"

        result = final_payload["result"]
        output = final_payload["output"]
        analysis_message = derive_analysis_message(
            final_payload["analysis_message"], output, result
        )
        dc_fallback_used = final_payload["dc_fallback_used"]
        latest_pdf = final_payload["latest_pdf"]

        self._last_result = result
        self._last_disconnected_elements = list(norm)

        if result is None:
            enriched_actions: dict = {}
            lines_overloaded: list = []
            action_scores: dict = {}
        else:
            lines_overloaded = result.get("lines_overloaded_names", [])
            prioritized = result.get("prioritized_actions", {})
            action_scores = sanitize_for_json(result.get("action_scores", {}))
            action_scores = self._compute_mw_start_for_scores(action_scores)
            enriched_actions = self._enrich_actions(
                prioritized, lines_overloaded_names=lines_overloaded, action_scores=action_scores
            )

        network_service = self._network_service()
        total_branches = len(network_service.get_disconnectable_elements())
        monitored_branches = len(network_service.get_monitored_elements())
        excluded_branches = total_branches - monitored_branches
        info_msg = (
            f"Note: {monitored_branches} out of {total_branches} lines monitored "
            f"({excluded_branches} without permanent limits)."
        )
        analysis_message = f"{analysis_message} {info_msg}" if analysis_message else info_msg

        combined_actions = result.get("combined_actions", {}) if result else {}
        for data in combined_actions.values():
            data["is_estimated"] = True
        combined_actions = sanitize_for_json(combined_actions)

        # Never leak combined-action ids into the main actions feed — estimates
        # belong in `combined_actions`.
        enriched_actions = {aid: data for aid, data in enriched_actions.items() if "+" not in aid}

        care = self._analysis_context.get("lines_we_care_about") if self._analysis_context else None
        yield sanitize_for_json({
            "type": "result",
            "pdf_path": str(latest_pdf) if latest_pdf else None,
            "actions": enriched_actions,
            "action_scores": action_scores,
            "lines_overloaded": lines_overloaded,
            "combined_actions": combined_actions,
            "structural_antennas": (result.get("structural_antennas") if result else None) or [],
            "lines_we_care_about": list(care) if care is not None else None,
            "message": analysis_message,
            "dc_fallback": dc_fallback_used,
        })
