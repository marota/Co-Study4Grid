// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study. 

import { useState, useEffect, useCallback, useMemo, useRef, type Dispatch, type SetStateAction, type MutableRefObject } from 'react';
import type { ActionDetail, AnalysisResult, TabId } from '../types';
import { interactionLogger } from '../utils/interactionLogger';
import { parseNdjsonStream } from '../utils/ndjsonStream';
import { notifications, notifyError, notifyInfo } from '../utils/notifications';
import {
  mergeDisplayedSuggestions, settleDisplayedSuggestions, stampSuggestions, type AssessmentProgress,
} from '../utils/suggestionMerge';

/** An `action` event of step 2: an action was assessed. The `result` event
 *  carries its card again, possibly completed. */
interface ActionEvent {
  action_id: string;
  action: ActionDetail;
  done: number;
  total: number;
  lines_overloaded: string[];
  active_model: string;
}

/** The suggestions of the analysis under way. */
interface SuggestionRun {
  /** What "Show prioritized actions" displays now: the cards received so far,
   *  then the whole result. `null` when there is nothing to display. */
  latest: AnalysisResult | null;
  /** Set once displayed, the next cards joining them on their own: the
   *  selection at that time, and the actions on display before them. */
  displayed: { selectedActionIds: ReadonlySet<string>; before: Record<string, ActionDetail> } | null;
  markSuggested: (ids: string[]) => void;
}

const cancelledMessage = (run: SuggestionRun): string => (run.displayed
  ? `Analysis cancelled. Suggested actions kept: ${Object.keys(run.latest?.actions ?? {}).length}.`
  : 'Analysis cancelled.');

export interface AnalysisState {
  result: AnalysisResult | null;
  setResult: Dispatch<SetStateAction<AnalysisResult | null>>;
  pendingAnalysisResult: AnalysisResult | null;
  setPendingAnalysisResult: (v: AnalysisResult | null) => void;
  analysisLoading: boolean;
  setAnalysisLoading: (v: boolean) => void;
  /** The actions step 2 has assessed so far; `null` outside of a run. */
  assessment: AssessmentProgress | null;
  /** Raise an auto-dismissing info toast (`''` clears the info channel). */
  setInfoMessage: (v: string) => void;
  /** Raise a sticky error toast (`''` clears the error channel). */
  setError: (v: string) => void;

  // Analysis flow
  selectedOverloads: Set<string>;
  setSelectedOverloads: (v: Set<string>) => void;
  monitorDeselected: boolean;
  setMonitorDeselected: (v: boolean) => void;
  /**
   * Extra lines the operator wants the recommender to treat as
   * "lines to cut" beyond the detected overloads (ExpertAgent's
   * `additionalLinesToCut`/`ltc` semantics). Passed verbatim to
   * `/api/run-analysis-step2` and appended to the overflow-graph
   * target set on the backend.
   */
  additionalLinesToCut: Set<string>;
  setAdditionalLinesToCut: Dispatch<SetStateAction<Set<string>>>;
  handleToggleAdditionalLineToCut: (line: string) => void;
  /**
   * Snapshot of ``additionalLinesToCut`` taken at the moment
   * ``handleRunAnalysis`` posted Step 2. Drives the post-run
   * "Additional lines integrated in overflow analysis" notice so
   * the operator always sees the hypothesis BAKED INTO the
   * current ``result`` — even if they later toggle the picker
   * before re-running. Cleared on
   * ``clearContingencyState`` / ``resetAllState``.
   */
  committedAdditionalLinesToCut: Set<string>;
  setCommittedAdditionalLinesToCut: Dispatch<SetStateAction<Set<string>>>;

  // Ref to previous result for merge logic
  prevResultRef: MutableRefObject<AnalysisResult | null>;

  handleRunAnalysis: (
    selectedContingency: string[],
    clearContingencyState: () => void,
    setSuggestedByRecommenderIds: Dispatch<SetStateAction<Set<string>>>,
    setActiveTab?: (tab: TabId) => void
  ) => Promise<void>;
  handleDisplayPrioritizedActions: (selectedActionIds: Set<string>, setActiveTab?: (tab: TabId) => void) => void;
  handleToggleOverload: (overload: string) => void;
  /** Abort the in-flight analysis run (step 1 request, step 2 fetch, and
   *  the NDJSON stream). No-op when nothing is running. */
  cancelAnalysis: () => void;
  /** The contingency or the study changes: the run under way, if any, is no
   *  longer about what is on screen. Aborted without a word. */
  abandonAnalysis: () => void;
}

export function useAnalysis(): AnalysisState {
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const prevResultRef = useRef<AnalysisResult | null>(result);
  useEffect(() => { prevResultRef.current = result; }, [result]);

  const [pendingAnalysisResult, setPendingAnalysisResult] = useState<AnalysisResult | null>(null);
  const [analysisLoading, setAnalysisLoading] = useState(false);
  const [assessment, setAssessment] = useState<AssessmentProgress | null>(null);
  const runRef = useRef<SuggestionRun | null>(null);

  // Errors / info route through the shared notification store (D5) rather
  // than local `error` / `infoMessage` string state with a bespoke 3s
  // timer. These adapters keep the historical `(v: string) => void`
  // call-site contract: a message raises a toast; an empty string clears
  // that channel (the "reset before a run" gesture).
  const setError = useCallback((message: string) => {
    if (message) notifyError(message);
    else notifications.clearSeverity('error');
  }, []);
  const setInfoMessage = useCallback((message: string) => {
    if (message) {
      notifyInfo(message);
    } else {
      notifications.clearSeverity('info');
      notifications.clearSeverity('success');
    }
  }, []);

  // Analysis flow
  const [selectedOverloads, setSelectedOverloads] = useState<Set<string>>(new Set());
  const [monitorDeselected, setMonitorDeselected] = useState(false);
  const [additionalLinesToCut, setAdditionalLinesToCut] = useState<Set<string>>(new Set());
  // Snapshot of ``additionalLinesToCut`` at the moment Step 2 was
  // posted. Drives the post-run "Additional lines integrated…"
  // notice so the operator keeps sight of the hypothesis the
  // current ``result`` was computed against.
  const [committedAdditionalLinesToCut, setCommittedAdditionalLinesToCut] = useState<Set<string>>(new Set());

  // Cancellation (D5): the in-flight analysis run's AbortController, so a
  // visible Cancel can abort the step-1 request, the step-2 fetch, and the
  // NDJSON stream read. Null between runs.
  const abortRef = useRef<AbortController | null>(null);
  const cancelAnalysis = useCallback(() => {
    if (abortRef.current && !abortRef.current.signal.aborted) {
      interactionLogger.record('analysis_cancelled');
    }
    abortRef.current?.abort();
  }, []);
  const abandonAnalysis = useCallback(() => {
    runRef.current = null;
    abortRef.current?.abort();
  }, []);

  const handleRunAnalysis = useCallback(async (
    selectedContingency: string[],
    clearContingencyState: () => void,
    setSuggestedByRecommenderIds: (fn: (prev: Set<string>) => Set<string>) => void,
    setActiveTab?: (tab: TabId) => void
  ) => {
    if (!selectedContingency || selectedContingency.length === 0) return;
    clearContingencyState();
    setAnalysisLoading(true);
    setError('');
    setInfoMessage('');

    // Fresh AbortController for this run; `cancelAnalysis()` aborts it.
    const controller = new AbortController();
    abortRef.current = controller;
    const run: SuggestionRun = {
      latest: null,
      displayed: null,
      markSuggested: ids => setSuggestedByRecommenderIds(prev => new Set([...prev, ...ids])),
    };
    runRef.current = run;

    const step1CorrId = interactionLogger.record('analysis_step1_started', { element: selectedContingency.join('+') });
    const step1StartTs = new Date().toISOString();
    // Wall-clock from the "Analyze & Suggest" click until the result
    // event arrives (= "Display N prioritized actions" button appears).
    // Captures step1 + step2 backend stages + network round-trip +
    // NDJSON streaming overhead.
    const wallClockStart = performance.now();

    try {
      // Step 1: Detection
      const { api } = await import('../api');
      const res1 = await api.runAnalysisStep1(selectedContingency, controller.signal);
      interactionLogger.recordCompletion('analysis_step1_completed', step1CorrId, {
        element: selectedContingency.join('+'),
        overloads_found: res1.lines_overloaded || [],
        can_proceed: res1.can_proceed,
        message: res1.message ?? '',
      }, step1StartTs);
      if (!res1.can_proceed) {
        setError(res1.message || 'Analysis cannot proceed.');
        if (res1.message) setInfoMessage(res1.message);
        setAnalysisLoading(false);
        return;
      }

      const detected = res1.lines_overloaded || [];

      let primaryOverloads: string[] = [];
      if (detected.length > 0) {
        if (selectedOverloads.size > 0) {
          const stillRelevant = detected.filter(name => selectedOverloads.has(name));
          if (stillRelevant.length > 0) {
            primaryOverloads = stillRelevant;
          } else {
            setSelectedOverloads(new Set(detected));
            primaryOverloads = detected;
          }
        } else {
          setSelectedOverloads(new Set(detected));
          primaryOverloads = detected;
        }
      }

      const toResolve = primaryOverloads;

      if (detected.length === 0) {
        setInfoMessage(res1.message || "No overloads detected.");
        setAnalysisLoading(false);
        return;
      }

      // Step 2: Resolution
      // Replay contract (docs/features/interaction-logging.md):
      //   { element, selected_overloads, all_overloads, monitor_deselected,
      //     additional_lines_to_cut }
      const additionalLinesArr = Array.from(additionalLinesToCut);
      // Stamp the committed snapshot BEFORE the network call so the
      // post-run notice reflects exactly what the backend is about to
      // process (even if the user toggles the picker mid-stream).
      setCommittedAdditionalLinesToCut(new Set(additionalLinesArr));
      const step2CorrId = interactionLogger.record('analysis_step2_started', {
        element: selectedContingency.join('+'),
        selected_overloads: toResolve,
        all_overloads: detected,
        monitor_deselected: monitorDeselected,
        additional_lines_to_cut: additionalLinesArr,
      });
      const step2StartTs = new Date().toISOString();
      const response2 = await api.runAnalysisStep2Stream({
        selected_overloads: toResolve,
        all_overloads: detected,
        monitor_deselected: monitorDeselected,
        additional_lines_to_cut: additionalLinesArr,
      }, controller.signal);

      // Echoed into analysis_step2_completed.
      let step2PdfUrl: string | null = null;
      let step2Result: (Partial<AnalysisResult> & { action_ids: string[] }) | null = null;
      for await (const raw of parseNdjsonStream(response2, { signal: controller.signal })) {
        const event = raw as Partial<AnalysisResult> & { type?: string };
        if (event.type === 'pdf') {
          step2PdfUrl = event.pdf_url ?? null;
          setResult((p: AnalysisResult | null) => ({
            ...(p || {}),
            // The ``pdf`` event lands BEFORE the ``result`` event, so on a
            // first analysis `p` is null and the merged object would carry
            // no `actions` map at all — even though `AnalysisResult` declares
            // it required. Every consumer that reads `result.actions` without
            // a guard (the Game Mode snapshot effect, `buildChosenActionRecord`,
            // `buildSessionResult`) then crashes on this intermediate state.
            // Seed it so a partial result is always structurally valid.
            actions: p?.actions ?? {},
            pdf_url: event.pdf_url,
            pdf_path: event.pdf_path,
            // The overflow-graph build time is emitted on the
            // ``pdf`` event (before discovery + assessment finish)
            // so the iframe can display it below its title as soon
            // as the file is ready.
            ...(typeof event.overflow_graph_time === 'number'
                ? { overflow_graph_time: event.overflow_graph_time }
                : (event.overflow_graph_time === null
                    ? { overflow_graph_time: null }
                    : {})),
          } as AnalysisResult));
          if (setActiveTab) {
            setActiveTab('overflow');
          }
        } else if (event.type === 'action') {
          const step = raw as ActionEvent;
          const card = stampSuggestions(
            { [step.action_id]: step.action }, prevResultRef.current?.actions, step.active_model);
          const partial = {
            lines_overloaded: step.lines_overloaded,
            active_model: step.active_model,
            action_scores: {},
            combined_actions: {},
          };
          run.latest = { ...partial, actions: { ...run.latest?.actions, ...card } } as AnalysisResult;
          const { displayed } = run;
          if (displayed) {
            run.markSuggested([step.action_id]);
            setResult(prev => {
              const joined = mergeDisplayedSuggestions(
                prev, { ...partial, actions: card } as AnalysisResult, displayed.selectedActionIds);
              return { ...joined, actions: { ...prev?.actions, ...joined.actions } };
            });
          }
          setAssessment({
            done: step.done, total: step.total,
            ready: Object.keys(run.latest.actions).length, displayed: !!displayed,
          });
        } else if (event.type === 'result') {
          const { displayed } = run;
          const shown = run.latest?.actions ?? {};
          const actionsWithFlags = stampSuggestions(
            event.actions ?? {},
            displayed ? displayed.before : prevResultRef.current?.actions,
            event.active_model || 'expert');
          run.markSuggested(Object.keys(actionsWithFlags));
          step2Result = { ...event, action_ids: Object.keys(actionsWithFlags) };
          const wallClockTime = (performance.now() - wallClockStart) / 1000;
          const complete: AnalysisResult = {
            ...(event as AnalysisResult),
            actions: actionsWithFlags,
            wall_clock_time: wallClockTime,
          };
          run.latest = complete;
          if (displayed) {
            setResult(prev => settleDisplayedSuggestions(
              prev, complete, shown, displayed.before, displayed.selectedActionIds));
          } else {
            setPendingAnalysisResult(complete);
          }
          if (event.message) setInfoMessage(event.message);
        } else if (event.type === 'error') {
          setError('Analysis failed: ' + event.message);
        }
      }
      // The operator cancelled mid-stream: don't record a normal
      // completion — surface the cancellation instead.
      if (controller.signal.aborted) {
        if (runRef.current === run) setInfoMessage(cancelledMessage(run));
        return;
      }
      // Replay contract (docs/features/interaction-logging.md).
      interactionLogger.recordCompletion('analysis_step2_completed', step2CorrId, {
        n_actions: step2Result?.action_ids.length ?? 0,
        action_ids: step2Result?.action_ids ?? [],
        dc_fallback: step2Result?.dc_fallback ?? false,
        message: step2Result?.message ?? '',
        pdf_url: step2Result?.pdf_url ?? step2PdfUrl,
        active_model: step2Result?.active_model ?? null,
        compute_overflow_graph: step2Result?.compute_overflow_graph ?? null,
      }, step2StartTs);
    } catch (err: unknown) {
      // An abort (step-1 request / step-2 fetch) surfaces as a rejection;
      // it's a cancellation, not a failure.
      if (controller.signal.aborted) {
        if (runRef.current === run) setInfoMessage(cancelledMessage(run));
      } else {
        const message = err instanceof Error ? err.message : 'An error occurred during analysis.';
        setError(message);
      }
    } finally {
      setAnalysisLoading(false);
      // The cards that never made it to a result are gone, unless displayed.
      setAssessment(null);
      if (abortRef.current === controller) abortRef.current = null;
    }
  }, [selectedOverloads, monitorDeselected, additionalLinesToCut, setError, setInfoMessage]);

  const handleToggleAdditionalLineToCut = useCallback((line: string) => {
    if (!line) return;
    let willAdd = false;
    setAdditionalLinesToCut((prev: Set<string>) => {
      const next = new Set(prev);
      if (next.has(line)) {
        next.delete(line);
        willAdd = false;
      } else {
        next.add(line);
        willAdd = true;
      }
      return next;
    });
    interactionLogger.record('additional_line_to_cut_toggled', { line, selected: willAdd });
  }, []);

  const handleDisplayPrioritizedActions = useCallback((selectedActionIds: Set<string>, setActiveTab?: (tab: TabId) => void) => {
    // During the run, the cards received so far — read from the run itself:
    // one more may have come since this button was drawn.
    const run = assessment ? runRef.current : null;
    const incoming = pendingAnalysisResult ?? run?.latest;
    if (!incoming) return;
    // Replay contract (docs/features/interaction-logging.md): { n_actions: number }.
    interactionLogger.record('prioritized_actions_displayed', {
      n_actions: Object.keys(incoming.actions).length,
    });
    // Auto-switch to Overflow Analysis & Actions so the operator sees the
    // actions pinned on the network (its Geo view) right after pressing
    // the button.
    setActiveTab?.('overflow');
    if (run) {
      run.displayed = { selectedActionIds, before: prevResultRef.current?.actions ?? {} };
      run.markSuggested(Object.keys(incoming.actions));
      setAssessment(prev => prev && { ...prev, displayed: true });
    }
    setResult(prev => mergeDisplayedSuggestions(prev, incoming, selectedActionIds));
    setPendingAnalysisResult(null);
  }, [pendingAnalysisResult, assessment]);

  const handleToggleOverload = useCallback((overload: string) => {
    // Replay contract (docs/features/interaction-logging.md):
    //   { overload, selected }. `selected` is the state AFTER the toggle —
    //   true if the checkbox is now checked, false otherwise. Compute the
    //   next value from the current set BEFORE calling setSelectedOverloads
    //   so the logger doesn't double-fire under React StrictMode (the
    //   updater callback may run twice).
    const willSelect = !selectedOverloads.has(overload);
    interactionLogger.record('overload_toggled', { overload, selected: willSelect });
    setSelectedOverloads((prev: Set<string>) => {
      const next = new Set(prev);
      if (next.has(overload)) next.delete(overload);
      else next.add(overload);
      return next;
    });
  }, [selectedOverloads]);

  return useMemo(() => ({
    result, setResult,
    pendingAnalysisResult, setPendingAnalysisResult,
    analysisLoading, setAnalysisLoading,
    assessment,
    setInfoMessage,
    setError,
    selectedOverloads, setSelectedOverloads,
    monitorDeselected, setMonitorDeselected,
    additionalLinesToCut, setAdditionalLinesToCut,
    handleToggleAdditionalLineToCut,
    committedAdditionalLinesToCut, setCommittedAdditionalLinesToCut,
    prevResultRef,
    handleRunAnalysis,
    handleDisplayPrioritizedActions,
    handleToggleOverload,
    cancelAnalysis,
    abandonAnalysis,
  }), [
    result, pendingAnalysisResult, analysisLoading, assessment, setInfoMessage, setError,
    selectedOverloads, monitorDeselected, additionalLinesToCut,
    committedAdditionalLinesToCut,
    handleRunAnalysis, handleDisplayPrioritizedActions, handleToggleOverload,
    handleToggleAdditionalLineToCut, cancelAnalysis, abandonAnalysis,
  ]);
}
