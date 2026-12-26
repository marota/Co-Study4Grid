// Copyright (c) 2025-2026, RTE (https://www.rte-france.com)
// This Source Code Form is subject to the terms of the Mozilla Public License, version 2.0.
// If a copy of the Mozilla Public License, version 2.0 was not distributed with this file,
// you can obtain one at http://mozilla.org/MPL/2.0/.
// SPDX-License-Identifier: MPL-2.0
// This file is part of Co-Study4Grid a Power Grid Study tool Assistant Interface to help solve contigencies for a grid state under study.

import { useMemo, useState } from 'react';
import type { Notice } from '../components/NoticesPanel';
import type { AnalysisResult, RecommenderDisplayConfig } from '../types';
import { contextUnavailableNotice } from './useContextMap';
import type { SettingsState } from './useSettings';

/**
 * The notices of the sidebar's "Notices" pill (`NoticesPanel`): the action
 * dictionary, the monitoring coverage, the recommender thresholds, the
 * additional lines of an analysis, a network without a situation map. Each
 * owns its dismissal, re-armed when a study is loaded; the monitoring one
 * keeps its own in the settings (it is reset when they are applied).
 */
export function useSidebarNotices({
  settings, result, pendingAnalysisResult, recommenderConfig, additionalLinesToCut, committedAdditionalLinesToCut,
  displayName, contextUnavailableReason,
}: {
  settings: SettingsState;
  result: AnalysisResult | null;
  pendingAnalysisResult: AnalysisResult | null;
  recommenderConfig: RecommenderDisplayConfig;
  additionalLinesToCut: Set<string>;
  committedAdditionalLinesToCut: Set<string>;
  displayName: (id: string) => string;
  /** Why the network has no Context tab. */
  contextUnavailableReason: string | null;
}): Notice[] {
  const {
    networkPath, actionPath, actionDictFileName, actionDictStats,
    showMonitoringWarning, setShowMonitoringWarning, monitoredLinesCount, totalLinesCount,
    monitoringFactor, preExistingOverloadThreshold, handleOpenSettings,
  } = settings;
  const [showActionDictNotice, setShowActionDictNotice] = useState(true);
  const [showRecommenderNotice, setShowRecommenderNotice] = useState(true);
  const [showContextNotice, setShowContextNotice] = useState(true);

  // Re-arm the notices whenever a fresh study is loaded.
  const [study, setStudy] = useState({ networkPath, actionPath });
  if (study.networkPath !== networkPath || study.actionPath !== actionPath) {
    setStudy({ networkPath, actionPath });
    setShowActionDictNotice(true);
    setShowRecommenderNotice(true);
    setShowContextNotice(true);
  }

  return useMemo(() => {
    const list: Notice[] = [];

    // Action-dictionary info — shown until the operator dismisses
    // it manually. The previous "auto-clear once an action has been
    // simulated" rule was removed: notices live in the discrete
    // sidebar pill that no longer overloads the main window
    // visually, so the operator should decide when each notice has
    // been read — not the lifecycle of the analysis.
    if (showActionDictNotice && actionDictFileName && actionDictStats) {
      list.push({
        id: 'action-dict',
        severity: 'info',
        title: 'Action dictionary',
        body: (
          <>
            <code style={{ fontFamily: 'monospace', padding: '0 4px' }}>{actionDictFileName}</code>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '4px' }}>
              <span>🔄 Reco: <strong>{actionDictStats.reco}</strong></span>
              <span>⛔ Disco: <strong>{actionDictStats.disco}</strong></span>
              <span>📐 PST: <strong>{actionDictStats.pst}</strong></span>
              <span>🔓 Open coupling: <strong>{actionDictStats.open_coupling}</strong></span>
              <span>🔒 Close coupling: <strong>{actionDictStats.close_coupling}</strong></span>
            </div>
          </>
        ),
        action: { label: 'Change in settings', onClick: () => handleOpenSettings('paths') },
        onDismiss: () => setShowActionDictNotice(false),
      });
    }

    // Monitoring coverage warning — surfaces the reduced monitoring
    // scope before the operator runs an analysis.
    if (showMonitoringWarning && totalLinesCount && totalLinesCount > 0) {
      const monitored = monitoredLinesCount || 0;
      list.push({
        id: 'monitoring-coverage',
        severity: 'warning',
        title: 'Monitoring coverage',
        body: (
          <>
            <strong>{monitored}</strong> of <strong>{totalLinesCount}</strong> lines monitored
            {' '}({totalLinesCount - monitored} without permanent limits). Monitoring factor:
            {' '}{Math.round((monitoringFactor || 0.95) * 100)}%, pre-existing overload threshold:
            {' '}{Math.round((preExistingOverloadThreshold || 0.02) * 100)}%.
          </>
        ),
        action: { label: 'Change in settings', onClick: () => handleOpenSettings('configurations') },
        onDismiss: () => setShowMonitoringWarning(false),
      });
    }

    // Recommender thresholds — shown until the operator dismisses
    // it manually. The previous "auto-hide once analysis kicks off"
    // rule was removed for consistency with the action-dict notice:
    // the sidebar pill is opt-in and doesn't compete for attention
    // with the main window, so the operator owns the dismiss
    // gesture.
    if (showRecommenderNotice) {
      list.push({
        id: 'recommender-thresholds',
        severity: 'info',
        title: 'Recommender thresholds',
        body: (
          <>
            <div>• Minimum actions: {recommenderConfig.minLineReconnections} reco, {recommenderConfig.minCloseCoupling} close, {recommenderConfig.minOpenCoupling} open, {recommenderConfig.minLineDisconnections} disco, {recommenderConfig.minPst} PST, {recommenderConfig.minLoadShedding} load shedding, {recommenderConfig.minRenewableCurtailmentActions} RC, {recommenderConfig.minRedispatch} redispatch</div>
            <div>• Maximum suggestions: {recommenderConfig.nPrioritizedActions}</div>
            <div>• Ignore reconnections: {recommenderConfig.ignoreReconnections ? 'Yes' : 'No'}</div>
          </>
        ),
        action: { label: 'Change in settings', onClick: () => handleOpenSettings('recommender') },
        onDismiss: () => setShowRecommenderNotice(false),
      });
    }

    // Additional "lines to prevent flow increase" — two complementary
    // notices, one per analysis lifecycle phase:
    //
    //   PRE-RUN  (no result yet, picker non-empty): warning that
    //     surfaces the EXTRA targets the next Analyze & Suggest run
    //     is about to pass to the recommender.
    //   POST-RUN (result present, committed snapshot non-empty):
    //     info that surfaces the EXTRA targets baked into the
    //     CURRENT result, so the operator never loses track of the
    //     hypothesis the recommendations were computed against —
    //     even if the picker has since been edited and a new run is
    //     pending. The committed snapshot is taken inside
    //     ``useAnalysis`` at the moment Step 2 was posted.
    if (additionalLinesToCut.size > 0 && !pendingAnalysisResult && !result) {
      const lines = Array.from(additionalLinesToCut);
      list.push({
        id: 'additional-lines-to-cut',
        severity: 'warning',
        title: 'Additional lines to prevent flow increase',
        body: (
          <>
            <div>
              The next Analyze &amp; Suggest run will treat{' '}
              <strong>{lines.length}</strong> extra line{lines.length === 1 ? '' : 's'} as
              {' '}targets to prevent flow increase on (simulated as disconnected, not rendered as overloads):
            </div>
            <div style={{ marginTop: 4, wordBreak: 'break-word' }}>
              {lines.map(displayName).join(', ')}
            </div>
          </>
        ),
      });
    }
    if (committedAdditionalLinesToCut.size > 0 && !!result) {
      const lines = Array.from(committedAdditionalLinesToCut);
      list.push({
        id: 'additional-lines-to-cut-committed',
        severity: 'info',
        title: 'Additional lines integrated in overflow analysis',
        body: (
          <>
            <div>
              <strong>{lines.length}</strong> additional line
              {lines.length === 1 ? '' : 's'} integrated in overflow
              analysis on which to prevent powerflow increase:
            </div>
            <div style={{ marginTop: 4, wordBreak: 'break-word' }}>
              {lines.map(displayName).join(', ')}
            </div>
          </>
        ),
      });
    }

    if (showContextNotice && contextUnavailableReason) {
      list.push(contextUnavailableNotice(contextUnavailableReason, () => setShowContextNotice(false)));
    }
    return list;
  }, [
    showContextNotice, contextUnavailableReason,
    showActionDictNotice, actionDictFileName, actionDictStats, result,
    showMonitoringWarning, setShowMonitoringWarning, monitoredLinesCount, totalLinesCount,
    monitoringFactor, preExistingOverloadThreshold,
    showRecommenderNotice, pendingAnalysisResult, recommenderConfig,
    handleOpenSettings,
    additionalLinesToCut, committedAdditionalLinesToCut, displayName,
  ]);
}
